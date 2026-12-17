import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  Calendar,
  Download,
  Edit3,
  GitCompare,
  Layers,
  MapPin,
  Plus,
  Route,
  UserCheck,
} from 'lucide-react';
import {
  buildCorridorGeoJsonFeature,
  computeAlignmentLengthKm,
} from '../utils/corridorGeometry';
import {
  STAGE_LABELS,
  type AcquisitionProject,
  type AcquisitionStage,
  type AlignmentRecord,
  type CorridorGeometryRecord,
  type HighwayMlPredictionRecord,
  type KarnatakaDistrictInfo,
  type LatLngPoint,
  type ProjectType,
  type RiskLevel,
  type RoadConfigurationRecord,
  type UserProfile,
} from '../types';
import { useAuth } from '../context/AuthContext';
import {
  dispatchProjectToMlModel,
  getProjectRoadConfiguration,
  listOfficers,
  listProjectAlignments,
  listProjectCorridorGeometries,
  mlService,
  saveProjectAlignment,
  updateProjectDetails,
} from '../services';
import { CorridorPlannerMap } from './CorridorPlannerMap';
import { HighwayMlDispatchCard } from './HighwayMlDispatchCard';
import { RoadConfigForm } from './RoadConfigForm';

interface ProjectDetailsPanelProps {
  projects: AcquisitionProject[];
  districts: KarnatakaDistrictInfo[];
  selectedProjectId: string | null;
  onSelectProject: (projectId: string) => void;
  onBackToProjects: () => void;
  onOpenParcels: (projectId: string) => void;
  onProjectsChanged: () => Promise<void>;
}

function formatRecordDate(value: unknown): string {
  if (!value) return 'Not recorded';
  if (typeof value === 'string') {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime())
      ? value
      : parsed.toLocaleDateString('en-IN', {
          day: '2-digit',
          month: 'short',
          year: 'numeric',
        });
  }
  if (typeof value === 'object' && value !== null && 'toDate' in value) {
    const fn = (value as { toDate?: () => Date }).toDate;
    if (typeof fn === 'function') {
      return fn().toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      });
    }
  }
  return 'Recorded';
}

export function ProjectDetailsPanel({
  projects,
  districts,
  selectedProjectId,
  onSelectProject,
  onBackToProjects,
  onOpenParcels,
  onProjectsChanged,
}: ProjectDetailsPanelProps) {
  const { userProfile, can } = useAuth();
  const project = projects.find((p) => p.id === selectedProjectId) || projects[0] || null;

  const isAdmin = userProfile?.role === 'System Administrator';
  const canEditMetadata = can('projects', 'update') || can('projects', 'create');
  const canPlanCorridor =
    (userProfile?.role === 'System Administrator' ||
      userProfile?.role === 'Project Planning Officer') &&
    (can('projects', 'create') || can('projects', 'update'));

  const [alignments, setAlignments] = useState<AlignmentRecord[]>([]);
  const [roadConfig, setRoadConfig] = useState<RoadConfigurationRecord | null>(null);
  const [corridors, setCorridors] = useState<CorridorGeometryRecord[]>([]);
  const [officers, setOfficers] = useState<UserProfile[]>([]);

  const [loadingGis, setLoadingGis] = useState(false);
  const [gisError, setGisError] = useState<string | null>(null);

  // Editable alignment state
  const [activeAlignmentId, setActiveAlignmentId] = useState<string | undefined>(undefined);
  const [alignmentName, setAlignmentName] = useState('Primary Centerline Alignment');
  const [draftPoints, setDraftPoints] = useState<LatLngPoint[]>([]);
  const [savedSnapshotJson, setSavedSnapshotJson] = useState('[]');
  const [savingAlignment, setSavingAlignment] = useState(false);
  const [showCorridorGeoJson, setShowCorridorGeoJson] = useState(false);
  const [latestMlPrediction, setLatestMlPrediction] = useState<HighwayMlPredictionRecord | null>(null);
  const [dispatchingMl, setDispatchingMl] = useState(false);

  // Metadata edit drawer
  const [editingMeta, setEditingMeta] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editType, setEditType] = useState<ProjectType>('highway_expansion');
  const [editState, setEditState] = useState('Karnataka');
  const [editDistrict, setEditDistrict] = useState('');
  const [editDistrictsCovered, setEditDistrictsCovered] = useState('1');
  const [editTaluk, setEditTaluk] = useState('');
  const [editVillage, setEditVillage] = useState('');
  const [editHighway, setEditHighway] = useState('');
  const [editCorridor, setEditCorridor] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editTargetDate, setEditTargetDate] = useState('');
  const [editPlannedDays, setEditPlannedDays] = useState('365');
  const [editOfficerUid, setEditOfficerUid] = useState('');
  const [editStage, setEditStage] = useState<AcquisitionStage>('planning');
  const [editRisk, setEditRisk] = useState<RiskLevel>('medium');
  const [savingMeta, setSavingMeta] = useState(false);
  const [metaError, setMetaError] = useState<string | null>(null);

  const loadCorridorData = useCallback(
    async (preferredAlignmentId?: string) => {
      if (!project) return;
      setLoadingGis(true);
      setGisError(null);
      try {
        const [alignRows, configRow, corridorRows, mlPred] = await Promise.all([
          listProjectAlignments(project.id),
          getProjectRoadConfiguration(project.id),
          listProjectCorridorGeometries(project.id),
          mlService.getLatestHighwayPrediction(project.id),
        ]);
        setAlignments(alignRows);
        setRoadConfig(configRow);
        setCorridors(corridorRows);
        setLatestMlPrediction(mlPred);

        if (alignRows.length > 0) {
          const target =
            (preferredAlignmentId && alignRows.find((a) => a.id === preferredAlignmentId)) ||
            alignRows[0];
          setActiveAlignmentId(target.id);
          setAlignmentName(target.name);
          setDraftPoints(target.points);
          setSavedSnapshotJson(JSON.stringify(target.points));
        } else {
          setActiveAlignmentId(undefined);
          setAlignmentName(`${project.projectCode} Primary Centerline`);
          setDraftPoints([]);
          setSavedSnapshotJson('[]');
        }
      } catch (err) {
        setGisError(err instanceof Error ? err.message : 'Unable to load project GIS records.');
      } finally {
        setLoadingGis(false);
      }
    },
    [project, userProfile, isAdmin],
  );

  useEffect(() => {
    void loadCorridorData();
  }, [loadCorridorData]);

  useEffect(() => {
    if (!canEditMetadata) return;
    let cancelled = false;
    void listOfficers(isAdmin)
      .then((rows) => {
        if (!cancelled) {
          setOfficers(rows.filter((o) => o.status === 'active'));
        }
      })
      .catch(() => {
        // Non-blocking fallback
      });
    return () => {
      cancelled = true;
    };
  }, [canEditMetadata, isAdmin]);

  const districtCenter = useMemo<LatLngPoint>(() => {
    if (!project) return { lat: 14.75, lng: 76.15 };
    const matched = districts.find(
      (d) => d.name.toLowerCase() === project.primaryDistrict.toLowerCase(),
    );
    return matched
      ? { lat: matched.centerLat, lng: matched.centerLng }
      : { lat: 12.9716, lng: 77.5946 };
  }, [project, districts]);

  const activeCorridor = corridors[0] || null;
  const hasUnsavedAlignment = JSON.stringify(draftPoints) !== savedSnapshotJson;

  function handleSelectSavedAlignment(align: AlignmentRecord) {
    setActiveAlignmentId(align.id);
    setAlignmentName(align.name);
    setDraftPoints(align.points);
    setSavedSnapshotJson(JSON.stringify(align.points));
  }

  function handleStartAlternativeAlignment() {
    if (!project) return;
    const altNumber = alignments.length + 1;
    setActiveAlignmentId(undefined);
    setAlignmentName(`${project.projectCode} Alternative ${altNumber}`);
    setDraftPoints([]);
    setSavedSnapshotJson('[]');
  }

  function openMetaEditor() {
    if (!project) return;
    setEditTitle(project.title);
    setEditType(project.projectType);
    setEditState(project.state || 'Karnataka');
    setEditDistrict(project.primaryDistrict);
    setEditDistrictsCovered(String(project.districtsCoveredCount ?? 1));
    setEditTaluk(project.taluk || '');
    setEditVillage(project.village || '');
    setEditHighway(project.highwayNumber);
    setEditCorridor(project.corridorName);
    setEditDesc(project.description || '');
    setEditTargetDate(project.targetCompletionDate || '');
    setEditPlannedDays(String(project.plannedDurationDays ?? 365));
    setEditOfficerUid(project.responsibleOfficerUid || userProfile?.uid || '');
    setEditStage(project.acquisitionStage);
    setEditRisk(project.riskLevel);
    setMetaError(null);
    setEditingMeta(true);
  }

  async function handleSaveMetadata(e: FormEvent) {
    e.preventDefault();
    if (!project || !userProfile) return;
    setSavingMeta(true);
    setMetaError(null);

    const officer = officers.find((o) => o.uid === editOfficerUid);

    try {
      await updateProjectDetails(
        project.id,
        {
          title: editTitle,
          projectType: editType,
          state: editState,
          corridorName: editCorridor,
          highwayNumber: editHighway,
          primaryDistrict: editDistrict,
          districtsCoveredCount: Number(editDistrictsCovered) || 1,
          taluk: editTaluk,
          village: editVillage,
          description: editDesc,
          targetCompletionDate: editTargetDate,
          plannedDurationDays: Number(editPlannedDays) || undefined,
          responsibleOfficerUid: officer?.uid || project.responsibleOfficerUid,
          responsibleOfficerName:
            officer?.displayName || project.responsibleOfficerName || userProfile.displayName,
          totalLengthKm: project.totalLengthKm,
          existingRowMeters: editType === 'new_road' ? 0 : project.existingRowMeters,
          proposedRowMeters: project.proposedRowMeters,
          acquisitionStage: editStage,
          riskLevel: editRisk,
        },
        userProfile,
      );
      await onProjectsChanged();
      setEditingMeta(false);
    } catch (err) {
      setMetaError(err instanceof Error ? err.message : 'Unable to update project metadata.');
    } finally {
      setSavingMeta(false);
    }
  }

  async function handleSaveAlignment() {
    if (!project || !userProfile) return;
    setSavingAlignment(true);
    setGisError(null);
    try {
      const result = await saveProjectAlignment(
        project.id,
        {
          alignmentId: activeAlignmentId,
          district: project.primaryDistrict,
          name: alignmentName || `${project.projectCode} Centerline`,
          points: draftPoints,
          isSyntheticDemo: project.isSyntheticDemo,
        },
        userProfile,
      );
      setActiveAlignmentId(result.id);
      setSavedSnapshotJson(JSON.stringify(draftPoints));
      const mlRes = await dispatchProjectToMlModel(project.id, 'alignment_save');
      if (mlRes.data) {
        setLatestMlPrediction(mlRes.data);
      }
      await Promise.all([onProjectsChanged(), loadCorridorData(result.id)]);
    } catch (err) {
      setGisError(err instanceof Error ? err.message : 'Unable to save road alignment.');
    } finally {
      setSavingAlignment(false);
    }
  }

  async function handleManualMlSync() {
    if (!project) return;
    setDispatchingMl(true);
    setGisError(null);
    try {
      const mlRes = await dispatchProjectToMlModel(project.id, 'manual');
      if (mlRes.data) {
        setLatestMlPrediction(mlRes.data);
      }
    } catch (err) {
      setGisError(err instanceof Error ? err.message : 'Unable to dispatch 21 highway features to ML model.');
    } finally {
      setDispatchingMl(false);
    }
  }

  function handleDownloadCorridorGeoJson() {
    if (!project || !activeCorridor) return;
    const feature = buildCorridorGeoJsonFeature(
      project.id,
      project.projectCode,
      activeCorridor.polygonRing,
      activeCorridor.proposedAreaHectares,
    );
    const blob = new Blob([JSON.stringify(feature, null, 2)], { type: 'application/geo+json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${project.projectCode.toLowerCase()}_corridor.geojson`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  if (!project) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-10 text-center space-y-3">
        <p className="text-sm font-medium text-slate-900">No corridor project selected</p>
        <p className="text-xs text-slate-500">
          Register a corridor project first to configure GIS alignment and Right-of-Way geometry.
        </p>
        <button
          type="button"
          onClick={onBackToProjects}
          className="px-4 py-2 text-xs font-medium text-white bg-emerald-800 hover:bg-emerald-900 rounded-md"
        >
          Go to Corridor Projects
        </button>
      </div>
    );
  }

  const displayedLengthKm =
    draftPoints.length >= 2
      ? computeAlignmentLengthKm(draftPoints)
      : alignments[0]?.lengthKm || project.totalLengthKm;

  const additionalRowMeters = Math.max(0, project.proposedRowMeters - project.existingRowMeters);

  return (
    <div className="space-y-6">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBackToProjects}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>All Projects</span>
          </button>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-xs font-semibold text-emerald-800">
                {project.projectCode}
              </span>
              {project.isSyntheticDemo && (
                <span className="text-xs font-medium text-amber-700">· Synthetic Demo</span>
              )}
            </div>
            <h2 className="font-display text-xl font-bold text-slate-900 truncate">
              {project.title}
            </h2>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Switch Active Corridor Project"
            value={project.id}
            onChange={(e) => onSelectProject(e.target.value)}
            className="px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-emerald-700"
          >
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.projectCode} · {p.primaryDistrict}
              </option>
            ))}
          </select>

          {canEditMetadata && !editingMeta && (
            <button
              type="button"
              onClick={openMetaEditor}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md"
            >
              <Edit3 className="w-3.5 h-3.5" />
              <span>Edit Metadata</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => onOpenParcels(project.id)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-emerald-800 hover:bg-emerald-900 rounded-md"
          >
            <MapPin className="w-3.5 h-3.5" />
            <span>Inspect Parcels</span>
          </button>
        </div>
      </div>

      {/* Project Summary Card */}
      <section className="bg-white border border-slate-200 rounded-lg p-6 space-y-5">
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-4 pb-5 border-b border-slate-200">
          <div>
            <span className="text-xs text-slate-500 block">Project Type</span>
            <span className="text-sm font-semibold text-slate-900">
              {project.projectType === 'new_road' ? 'New Road Alignment' : 'Highway Expansion'}
            </span>
          </div>
          <div>
            <span className="text-xs text-slate-500 block">Jurisdiction</span>
            <span className="text-sm font-semibold text-slate-900">
              {project.primaryDistrict}, {project.state || 'Karnataka'}
            </span>
            {(project.taluk || project.village) && (
              <span className="text-xs text-slate-500 block">
                {[project.taluk, project.village].filter(Boolean).join(' · ')}
              </span>
            )}
          </div>
          <div>
            <span className="text-xs text-slate-500 block">Highway / Corridor</span>
            <span className="font-mono text-sm font-semibold text-slate-900">
              {project.highwayNumber}
            </span>
            <span className="text-xs text-slate-500 block truncate">{project.corridorName}</span>
          </div>
          <div>
            <span className="text-xs text-slate-500 block">Alignment Length</span>
            <span className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
              {displayedLengthKm.toFixed(3)} km
            </span>
            <span className="text-xs text-slate-500 block">
              {draftPoints.length > 0
                ? `${draftPoints.length} vertices`
                : 'Estimated corridor length'}
            </span>
          </div>
          <div>
            <span className="text-xs text-slate-500 block">Existing → Proposed RoW</span>
            <span className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
              {project.existingRowMeters}m → {project.proposedRowMeters}m
            </span>
            <span className="text-xs text-slate-500 block">
              {roadConfig ? `${roadConfig.lanes} lanes · ${roadConfig.expansionDirection}` : 'Default cross-section'}
            </span>
          </div>
          <div>
            <span className="text-xs text-slate-500 block">Stage &amp; Risk</span>
            <span className="text-xs font-semibold text-slate-900 block">
              {STAGE_LABELS[project.acquisitionStage]}
            </span>
            <span
              className={`text-xs font-semibold capitalize ${
                project.riskLevel === 'critical'
                  ? 'text-rose-700'
                  : project.riskLevel === 'high'
                    ? 'text-amber-700'
                    : 'text-emerald-700'
              }`}
            >
              {project.riskLevel} Risk
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 text-xs text-slate-600">
          <div className="flex flex-wrap items-center gap-6">
            <span className="inline-flex items-center gap-1.5">
              <UserCheck className="w-3.5 h-3.5 text-slate-400" />
              <span>
                Responsible Officer:{' '}
                <strong className="text-slate-900">
                  {project.responsibleOfficerName || 'Assigned Planning Officer'}
                </strong>
              </span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-slate-400" />
              <span>
                Created: <strong className="text-slate-900">{formatRecordDate(project.createdAt)}</strong>
              </span>
            </span>
            {project.targetCompletionDate && (
              <span className="inline-flex items-center gap-1.5">
                <Route className="w-3.5 h-3.5 text-slate-400" />
                <span>
                  Target Completion:{' '}
                  <strong className="text-slate-900">{formatRecordDate(project.targetCompletionDate)}</strong>
                </span>
              </span>
            )}
          </div>
        </div>

        {project.description && (
          <p className="text-sm text-slate-700 bg-slate-50 border border-slate-200 rounded-md p-3">
            {project.description}
          </p>
        )}

        {editingMeta && canEditMetadata && (
          <form
            onSubmit={(e) => void handleSaveMetadata(e)}
            className="pt-4 border-t border-slate-200 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h4 className="font-display text-sm font-semibold text-slate-900">
                Update Project Information
              </h4>
              <button
                type="button"
                onClick={() => setEditingMeta(false)}
                className="text-xs text-slate-500 hover:text-slate-800"
              >
                Cancel
              </button>
            </div>
            {metaError && (
              <div className="p-2.5 bg-rose-50 border border-rose-200 rounded text-xs text-rose-800">
                {metaError}
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div className="sm:col-span-2">
                <label className="block font-medium text-slate-700 mb-1">Project Name</label>
                <input
                  type="text"
                  required
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className="w-full px-3 py-1.5 border border-slate-300 rounded-md text-sm"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Project Type</label>
                <select
                  value={editType}
                  disabled={!canPlanCorridor}
                  onChange={(e) => setEditType(e.target.value as ProjectType)}
                  className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-md text-sm disabled:bg-slate-100"
                >
                  <option value="highway_expansion">Existing Highway Expansion</option>
                  <option value="new_road">New Road Alignment</option>
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">State</label>
                <input
                  type="text"
                  disabled={!canPlanCorridor}
                  value={editState}
                  onChange={(e) => setEditState(e.target.value)}
                  className="w-full px-3 py-1.5 border border-slate-300 rounded-md text-sm disabled:bg-slate-100"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">District</label>
                <select
                  value={editDistrict}
                  disabled={!canPlanCorridor}
                  onChange={(e) => setEditDistrict(e.target.value)}
                  className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-md text-sm disabled:bg-slate-100"
                >
                  {districts.map((d) => (
                    <option key={d.name} value={d.name}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Taluk</label>
                <input
                  type="text"
                  disabled={!canPlanCorridor}
                  value={editTaluk}
                  onChange={(e) => setEditTaluk(e.target.value)}
                  className="w-full px-3 py-1.5 border border-slate-300 rounded-md text-sm disabled:bg-slate-100"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Village</label>
                <input
                  type="text"
                  disabled={!canPlanCorridor}
                  value={editVillage}
                  onChange={(e) => setEditVillage(e.target.value)}
                  className="w-full px-3 py-1.5 border border-slate-300 rounded-md text-sm disabled:bg-slate-100"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Highway / Reference</label>
                <input
                  type="text"
                  required
                  disabled={!canPlanCorridor}
                  value={editHighway}
                  onChange={(e) => setEditHighway(e.target.value)}
                  className="w-full px-3 py-1.5 font-mono border border-slate-300 rounded-md text-sm disabled:bg-slate-100"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Target Completion</label>
                <input
                  type="date"
                  value={editTargetDate}
                  onChange={(e) => setEditTargetDate(e.target.value)}
                  className="w-full px-3 py-1.5 border border-slate-300 rounded-md text-sm"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Districts Covered</label>
                <input
                  type="number"
                  min="1"
                  max="31"
                  value={editDistrictsCovered}
                  onChange={(e) => setEditDistrictsCovered(e.target.value)}
                  className="w-full px-3 py-1.5 font-mono border border-slate-300 rounded-md text-sm"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Planned Duration (Days)</label>
                <input
                  type="number"
                  min="1"
                  max="3650"
                  value={editPlannedDays}
                  onChange={(e) => setEditPlannedDays(e.target.value)}
                  className="w-full px-3 py-1.5 font-mono border border-slate-300 rounded-md text-sm"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-medium text-slate-700 mb-1">Corridor Stretch Name</label>
                <input
                  type="text"
                  required
                  value={editCorridor}
                  onChange={(e) => setEditCorridor(e.target.value)}
                  className="w-full px-3 py-1.5 border border-slate-300 rounded-md text-sm"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Responsible Officer</label>
                <select
                  value={editOfficerUid}
                  disabled={!canPlanCorridor}
                  onChange={(e) => setEditOfficerUid(e.target.value)}
                  className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-md text-sm disabled:bg-slate-100"
                >
                  {officers.map((off) => (
                    <option key={off.uid} value={off.uid}>
                      {off.displayName} ({off.role})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Project Status / Stage</label>
                <select
                  value={editStage}
                  onChange={(e) => setEditStage(e.target.value as AcquisitionStage)}
                  className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-md text-sm"
                >
                  {Object.entries(STAGE_LABELS).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Risk Level</label>
                <select
                  value={editRisk}
                  onChange={(e) => setEditRisk(e.target.value as RiskLevel)}
                  className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-md text-sm"
                >
                  <option value="low">Low</option>
                  <option value="medium">Medium</option>
                  <option value="high">High</option>
                  <option value="critical">Critical</option>
                </select>
              </div>
              <div className="sm:col-span-3">
                <label className="block font-medium text-slate-700 mb-1">Description</label>
                <textarea
                  rows={2}
                  value={editDesc}
                  onChange={(e) => setEditDesc(e.target.value)}
                  className="w-full px-3 py-1.5 border border-slate-300 rounded-md text-sm"
                />
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={savingMeta}
                className="px-4 py-1.5 text-xs font-medium text-white bg-emerald-800 hover:bg-emerald-900 disabled:opacity-50 rounded-md"
              >
                {savingMeta ? 'Saving Changes...' : 'Save Project Metadata'}
              </button>
            </div>
          </form>
        )}
      </section>

      {gisError && (
        <div className="p-3 bg-rose-50 border border-rose-200 rounded-md text-sm text-rose-800">
          {gisError}
        </div>
      )}

      {loadingGis ? (
        <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-3">
          <div className="h-8 bg-slate-100 rounded animate-pulse w-1/3" />
          <div className="h-64 bg-slate-100 rounded animate-pulse" />
        </div>
      ) : (
        <>
          {/* Alternative Alignment Comparison & Selector */}
          <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <GitCompare className="w-4 h-4 text-emerald-800" />
                <div>
                  <h3 className="font-display text-sm font-semibold text-slate-900">
                    Alternative Alignment Comparison ({alignments.length} saved)
                  </h3>
                  <p className="text-xs text-slate-500">
                    Compare route lengths and estimated additional land requirements across primary and alternative alignments.
                  </p>
                </div>
              </div>

              {canPlanCorridor && (
                <button
                  type="button"
                  onClick={handleStartAlternativeAlignment}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-emerald-800 border border-emerald-200 hover:bg-emerald-50 rounded-md"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>New Alternative Alignment</span>
                </button>
              )}
            </div>

            {alignments.length === 0 ? (
              <div className="text-xs text-slate-500 p-3 bg-slate-50 border border-slate-200 rounded">
                No saved alignments yet. Plot centerline points on the map below and click Save Alignment.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 font-medium">
                      <th className="py-2 px-3">Alignment Name</th>
                      <th className="py-2 px-3 text-right">Vertices</th>
                      <th className="py-2 px-3 text-right">Length (km)</th>
                      <th className="py-2 px-3 text-right">Est. Proposed Footprint (ha)</th>
                      <th className="py-2 px-3 text-right">Est. Additional RoW (ha)</th>
                      <th className="py-2 px-3 text-right">Map Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {alignments.map((align) => {
                      const estProposedHa = Number(
                        ((align.lengthKm * 1000 * project.proposedRowMeters) / 10000).toFixed(2),
                      );
                      const estAdditionalHa = Number(
                        ((align.lengthKm * 1000 * additionalRowMeters) / 10000).toFixed(2),
                      );
                      const isActive = align.id === activeAlignmentId;
                      return (
                        <tr key={align.id} className={isActive ? 'bg-emerald-50/50' : 'hover:bg-slate-50'}>
                          <td className="py-2.5 px-3 font-medium text-slate-900">
                            {align.name}
                            {isActive && (
                              <span className="ml-2 text-[11px] font-semibold text-emerald-800">
                                (Active on Map)
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                            {align.points.length}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold">
                            {align.lengthKm.toFixed(3)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                            {estProposedHa.toFixed(2)} ha
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-emerald-800 font-medium">
                            {estAdditionalHa.toFixed(2)} ha
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            <button
                              type="button"
                              onClick={() => handleSelectSavedAlignment(align)}
                              className={`px-2.5 py-1 rounded font-medium ${
                                isActive
                                  ? 'bg-emerald-800 text-white'
                                  : 'border border-slate-300 text-slate-700 hover:bg-slate-100'
                              }`}
                            >
                              {isActive ? 'Selected' : 'Load on Map'}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Interactive GIS Road Alignment Map */}
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-base font-semibold text-slate-900">
                  Interactive GIS Road Alignment &amp; Corridor Overlay
                </h3>
                <p className="text-xs text-slate-500">
                  {canPlanCorridor
                    ? 'Search Karnataka locations, draw centerline points, drag vertices to adjust geometry, and save alignment GeoJSON.'
                    : 'Read-only view of project road centerline and generated Right-of-Way corridor polygon.'}
                </p>
              </div>
            </div>

            <CorridorPlannerMap
              key={project.id}
              projectId={project.id}
              projectCode={project.projectCode}
              initialCenter={districtCenter}
              alignmentName={alignmentName}
              onAlignmentNameChange={setAlignmentName}
              points={draftPoints}
              onPointsChange={setDraftPoints}
              proposedPolygonRing={activeCorridor?.polygonRing}
              existingPolygonRing={activeCorridor?.existingPolygonRing}
              canEdit={canPlanCorridor}
              savingAlignment={savingAlignment}
              onSaveAlignment={handleSaveAlignment}
              hasUnsavedAlignment={hasUnsavedAlignment}
            />
          </section>

          {/* Road Configuration & Corridor Generator */}
          <RoadConfigForm
            key={`${project.id}-${roadConfig?.id || 'default'}`}
            project={project}
            initialConfig={roadConfig}
            alignmentId={activeAlignmentId || null}
            alignmentPoints={draftPoints}
            canEdit={canPlanCorridor}
            onConfigSaved={async () => {
              await Promise.all([onProjectsChanged(), loadCorridorData(activeAlignmentId)]);
            }}
            onCorridorGenerated={async () => {
              await Promise.all([onProjectsChanged(), loadCorridorData(activeAlignmentId)]);
            }}
          />

          {/* Generated Corridor Geometry Metrics & Export */}
          <section className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200">
              <div className="flex items-center gap-2">
                <Layers className="w-4 h-4 text-emerald-800" />
                <h3 className="font-display text-base font-semibold text-slate-900">
                  Corridor Polygon Geometry &amp; Additional Land Requirement
                </h3>
              </div>

              {activeCorridor && (
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setShowCorridorGeoJson((v) => !v)}
                    className="text-xs font-medium text-slate-700 hover:underline"
                  >
                    {showCorridorGeoJson ? 'Hide Corridor GeoJSON' : 'Inspect Corridor GeoJSON'}
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadCorridorGeoJson}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-emerald-800 border border-emerald-200 hover:bg-emerald-50 rounded-md"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Export Corridor .geojson</span>
                  </button>
                </div>
              )}
            </div>

            {!activeCorridor ? (
              <div className="p-6 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-md">
                No corridor polygon has been generated yet. Save a road alignment above and click{' '}
                <strong>Generate Corridor Polygon</strong> in the cross-section form.
              </div>
            ) : (
              <div className="space-y-4">
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4 text-xs">
                  <div className="p-3 bg-slate-50 border border-slate-200 rounded-md">
                    <span className="text-slate-500 block">Alignment Length</span>
                    <span className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
                      {activeCorridor.alignmentLengthKm.toFixed(3)} km
                    </span>
                  </div>
                  <div className="p-3 bg-slate-50 border border-slate-200 rounded-md">
                    <span className="text-slate-500 block">Asymmetric Offsets (L / R)</span>
                    <span className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
                      {activeCorridor.leftOffsetMeters}m / {activeCorridor.rightOffsetMeters}m
                    </span>
                  </div>
                  <div className="p-3 bg-slate-50 border border-slate-200 rounded-md">
                    <span className="text-slate-500 block">Proposed Corridor Area</span>
                    <span className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
                      {activeCorridor.proposedAreaHectares.toFixed(2)} ha
                    </span>
                    <span className="font-mono text-xs text-slate-500 block tabular-nums">
                      {activeCorridor.proposedAreaSqM.toLocaleString()} sq.m
                    </span>
                  </div>
                  <div className="p-3 bg-slate-50 border border-slate-200 rounded-md">
                    <span className="text-slate-500 block">Existing RoW Footprint</span>
                    <span className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
                      {activeCorridor.existingAreaHectares.toFixed(2)} ha
                    </span>
                    <span className="font-mono text-xs text-slate-500 block tabular-nums">
                      {activeCorridor.existingRowMeters} m existing width
                    </span>
                  </div>
                  <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-md">
                    <span className="text-emerald-900 block">Additional Land Required</span>
                    <span className="font-mono text-sm font-semibold text-emerald-900 tabular-nums">
                      {activeCorridor.additionalLandHectares.toFixed(2)} ha
                    </span>
                    <span className="font-mono text-xs text-emerald-800 block tabular-nums">
                      {activeCorridor.additionalLandAcres.toFixed(2)} acres
                    </span>
                  </div>
                  <div className="p-3 bg-slate-50 border border-slate-200 rounded-md">
                    <span className="text-slate-500 block">Polygon Vertices</span>
                    <span className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
                      {activeCorridor.polygonRing.length} pts
                    </span>
                    <span className="text-xs text-slate-500 block capitalize">
                      {activeCorridor.expansionDirection} mode
                    </span>
                  </div>
                </div>

                <div className="p-3 bg-slate-50 border border-slate-200 rounded-md text-xs text-slate-600">
                  {activeCorridor.isDemonstrationOutput
                    ? 'Demonstration GIS output: Corridor polygon computed via client-side geometry adapter (PostgreSQL/PostGIS spatial database not configured). Planning footprint only—does not constitute legally verified land acquisition.'
                    : 'Corridor polygon computed via spatial adapter. Planning footprint only—does not constitute legally verified land acquisition.'}
                </div>

                {showCorridorGeoJson && (
                  <pre className="p-3 bg-slate-900 text-slate-100 rounded-md text-xs font-mono overflow-x-auto max-h-60">
                    {JSON.stringify(
                      buildCorridorGeoJsonFeature(
                        project.id,
                        project.projectCode,
                        activeCorridor.polygonRing,
                        activeCorridor.proposedAreaHectares,
                      ),
                      null,
                      2,
                    )}
                  </pre>
                )}
              </div>
            )}
          </section>

          <HighwayMlDispatchCard
            record={latestMlPrediction}
            dispatching={dispatchingMl}
            onManualSync={handleManualMlSync}
          />
        </>
      )}
    </div>
  );
}
