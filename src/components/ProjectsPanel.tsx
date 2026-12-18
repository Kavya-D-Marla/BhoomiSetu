import { useEffect, useState, type FormEvent } from 'react';
import { Calculator, ExternalLink, FolderPlus, MapPin, RefreshCw, Search } from 'lucide-react';
import {
  STAGE_LABELS,
  type AcquisitionProject,
  type AcquisitionStage,
  type KarnatakaDistrictInfo,
  type ProjectType,
  type RiskLevel,
  type RowMetricsResult,
  type UserProfile,
} from '../types';
import { useAuth } from '../context/AuthContext';
import { createProject, gisService, listOfficers } from '../services';

interface ProjectsPanelProps {
  projects: AcquisitionProject[];
  districts: KarnatakaDistrictInfo[];
  loading: boolean;
  selectedProjectId: string | null;
  onSelectProject: (projectId: string) => void;
  onProjectsChanged: () => Promise<void>;
  onOpenParcelsForProject: (projectId: string) => void;
  onOpenProjectDetails: (projectId: string) => void;
}

function generateProjectCode(district: string): string {
  const cleanDist = district.replace(/[^A-Za-z]/g, '').toUpperCase().slice(0, 3) || 'KA';
  const year = new Date().getFullYear();
  const suffix = Math.random().toString(36).substring(2, 6).toUpperCase();
  return `BS-${cleanDist}-${year}-${suffix}`;
}

export function ProjectsPanel({
  projects,
  districts,
  loading,
  selectedProjectId,
  onSelectProject,
  onProjectsChanged,
  onOpenParcelsForProject,
  onOpenProjectDetails,
}: ProjectsPanelProps) {
  const { userProfile, can } = useAuth();
  const [searchTerm, setSearchTerm] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | ProjectType>('all');
  const [showCreateForm, setShowCreateForm] = useState(false);

  const [officers, setOfficers] = useState<UserProfile[]>([]);

  // Create form state
  const [projectCode, setProjectCode] = useState(() => generateProjectCode('Tumakuru'));
  const [title, setTitle] = useState('');
  const [projectType, setProjectType] = useState<ProjectType>('highway_expansion');
  const [stateName, setStateName] = useState('Karnataka');
  const [primaryDistrict, setPrimaryDistrict] = useState('Tumakuru');
  const [districtsCoveredCount, setDistrictsCoveredCount] = useState('1');
  const [taluk, setTaluk] = useState('');
  const [village, setVillage] = useState('');
  const [corridorName, setCorridorName] = useState('');
  const [highwayNumber, setHighwayNumber] = useState('NH-48');
  const [description, setDescription] = useState('');
  const [targetCompletionDate, setTargetCompletionDate] = useState('');
  const [plannedDurationDays, setPlannedDurationDays] = useState('365');
  const [responsibleOfficerUid, setResponsibleOfficerUid] = useState('');
  const [totalLengthKm, setTotalLengthKm] = useState('12.5');
  const [existingRowMeters, setExistingRowMeters] = useState('30');
  const [proposedRowMeters, setProposedRowMeters] = useState('60');
  const [acquisitionStage, setAcquisitionStage] = useState<AcquisitionStage>('planning');
  const [riskLevel, setRiskLevel] = useState<RiskLevel>('medium');
  const [isSyntheticDemo, setIsSyntheticDemo] = useState(true);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Server-backed RoW corridor calculator state
  const [calcResult, setCalcResult] = useState<RowMetricsResult | null>(null);
  const [calcLoading, setCalcLoading] = useState(false);
  const [calcError, setCalcError] = useState<string | null>(null);

  const canCreate = can('projects', 'create');
  const isAdmin = userProfile?.role === 'System Administrator';

  useEffect(() => {
    if (!userProfile || !canCreate) return;
    setResponsibleOfficerUid((prev) => prev || userProfile.uid);
    let cancelled = false;
    void listOfficers(isAdmin)
      .then((rows) => {
        if (!cancelled) {
          setOfficers(rows.filter((o) => o.status === 'active'));
        }
      })
      .catch(() => {
        if (!cancelled && userProfile) {
          setOfficers([userProfile]);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [userProfile, canCreate, isAdmin]);

  const filteredProjects = projects.filter((p) => {
    const matchesType = typeFilter === 'all' || p.projectType === typeFilter;
    const q = searchTerm.trim().toLowerCase();
    const matchesQuery =
      q.length === 0 ||
      p.projectCode.toLowerCase().includes(q) ||
      p.title.toLowerCase().includes(q) ||
      p.primaryDistrict.toLowerCase().includes(q) ||
      (p.taluk || '').toLowerCase().includes(q) ||
      p.highwayNumber.toLowerCase().includes(q);
    return matchesType && matchesQuery;
  });

  async function handleComputeRow() {
    setCalcLoading(true);
    setCalcError(null);
    try {
      const res = await gisService.computeRowMetrics({
        projectType,
        totalLengthKm: Number(totalLengthKm),
        existingRowMeters: projectType === 'new_road' ? 0 : Number(existingRowMeters),
        proposedRowMeters: Number(proposedRowMeters),
      });
      setCalcResult(res);
    } catch (err) {
      setCalcError(err instanceof Error ? err.message : 'Unable to compute RoW corridor metrics.');
    } finally {
      setCalcLoading(false);
    }
  }

  function handleDistrictChange(newDistrict: string) {
    setPrimaryDistrict(newDistrict);
    if (!projectCode || projectCode.startsWith('BS-')) {
      setProjectCode(generateProjectCode(newDistrict));
    }
  }

  async function handleCreateSubmit(e: FormEvent) {
    e.preventDefault();
    if (!userProfile) return;
    setSaving(true);
    setFormError(null);

    const matchedOfficer =
      officers.find((o) => o.uid === responsibleOfficerUid) || userProfile;

    try {
      const newId = await createProject(
        {
          projectCode: projectCode || generateProjectCode(primaryDistrict),
          title,
          projectType,
          state: stateName || 'Karnataka',
          corridorName,
          highwayNumber,
          primaryDistrict,
          districtsCoveredCount: Number(districtsCoveredCount) || 1,
          taluk,
          village,
          description,
          targetCompletionDate,
          plannedDurationDays: Number(plannedDurationDays) || undefined,
          responsibleOfficerUid: matchedOfficer.uid,
          responsibleOfficerName: matchedOfficer.displayName,
          totalLengthKm: Number(totalLengthKm),
          existingRowMeters: projectType === 'new_road' ? 0 : Number(existingRowMeters),
          proposedRowMeters: Number(proposedRowMeters),
          acquisitionStage,
          riskLevel,
          isSyntheticDemo,
        },
        userProfile,
      );
      await onProjectsChanged();
      onSelectProject(newId);
      setShowCreateForm(false);
      setProjectCode(generateProjectCode(primaryDistrict));
      setTitle('');
      setDistrictsCoveredCount('1');
      setCorridorName('');
      setTaluk('');
      setVillage('');
      setDescription('');
      setTargetCompletionDate('');
      setPlannedDurationDays('365');
      onOpenProjectDetails(newId);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to create project.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-lg font-semibold text-slate-900">
            Road &amp; Highway Corridor Registry
          </h2>
          <p className="text-sm text-slate-600">
            Create corridor projects, configure Right-of-Way profiles, and launch GIS alignment planning in Karnataka.
          </p>
        </div>

        {canCreate && (
          <button
            type="button"
            onClick={() => {
              if (!showCreateForm) {
                setProjectCode(generateProjectCode(primaryDistrict));
              }
              setShowCreateForm((v) => !v);
            }}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-emerald-800 hover:bg-emerald-900 rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            <FolderPlus className="w-4 h-4" />
            <span>{showCreateForm ? 'Close Form' : 'New Corridor Project'}</span>
          </button>
        )}
      </div>

      {showCreateForm && canCreate && (
        <form
          onSubmit={(e) => void handleCreateSubmit(e)}
          className="bg-white border border-slate-200 rounded-lg p-6 space-y-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200">
            <div>
              <h3 className="font-display text-base font-semibold text-slate-900">
                New Corridor Project Registration
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                After saving, you will be taken directly to the GIS alignment &amp; corridor generator workspace.
              </p>
            </div>
            <span className="text-xs text-slate-500">
              Saved to Local Demo Store
            </span>
          </div>

          {formError && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-md text-sm text-rose-800">
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label htmlFor="proj-code" className="block text-xs font-medium text-slate-700 mb-1">
                Project ID (Auto-Generated)
              </label>
              <div className="flex gap-1.5">
                <input
                  id="proj-code"
                  type="text"
                  required
                  value={projectCode}
                  onChange={(e) => setProjectCode(e.target.value.toUpperCase())}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-emerald-700"
                />
                <button
                  type="button"
                  title="Generate new Project ID"
                  onClick={() => setProjectCode(generateProjectCode(primaryDistrict))}
                  className="px-2.5 py-2 text-slate-600 border border-slate-300 hover:bg-slate-50 rounded-md shrink-0"
                >
                  <RefreshCw className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="md:col-span-2">
              <label htmlFor="proj-title" className="block text-xs font-medium text-slate-700 mb-1">
                Project Name
              </label>
              <input
                id="proj-title"
                type="text"
                required
                placeholder="Tumakuru–Sira NH-48 Six-Lane Widening"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-emerald-700"
              />
            </div>

            <div>
              <label htmlFor="proj-type" className="block text-xs font-medium text-slate-700 mb-1">
                Project Type
              </label>
              <select
                id="proj-type"
                value={projectType}
                onChange={(e) => setProjectType(e.target.value as ProjectType)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-emerald-700"
              >
                <option value="highway_expansion">Existing Highway Expansion</option>
                <option value="new_road">New Road Alignment</option>
              </select>
            </div>

            <div>
              <label htmlFor="proj-state" className="block text-xs font-medium text-slate-700 mb-1">
                State
              </label>
              <input
                id="proj-state"
                type="text"
                required
                value={stateName}
                onChange={(e) => setStateName(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-emerald-700"
              />
            </div>

            <div>
              <label htmlFor="proj-dist" className="block text-xs font-medium text-slate-700 mb-1">
                District
              </label>
              <select
                id="proj-dist"
                value={primaryDistrict}
                onChange={(e) => handleDistrictChange(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-emerald-700"
              >
                {(districts.length > 0
                  ? districts.map((d) => d.name)
                  : ['Bengaluru Urban', 'Mysuru', 'Mandya', 'Tumakuru', 'Dharwad', 'Hassan', 'Belagavi']
                ).map((dName) => (
                  <option key={dName} value={dName}>
                    {dName}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="proj-taluk" className="block text-xs font-medium text-slate-700 mb-1">
                Taluk
              </label>
              <input
                id="proj-taluk"
                type="text"
                placeholder="e.g. Sira / Srirangapatna"
                value={taluk}
                onChange={(e) => setTaluk(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-emerald-700"
              />
            </div>

            <div>
              <label htmlFor="proj-village" className="block text-xs font-medium text-slate-700 mb-1">
                Primary Village / Node
              </label>
              <input
                id="proj-village"
                type="text"
                placeholder="e.g. Kallambella"
                value={village}
                onChange={(e) => setVillage(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-emerald-700"
              />
            </div>

            <div>
              <label htmlFor="proj-hwy" className="block text-xs font-medium text-slate-700 mb-1">
                Highway Number / Project Reference
              </label>
              <input
                id="proj-hwy"
                type="text"
                required
                placeholder="NH-48 / SH-17"
                value={highwayNumber}
                onChange={(e) => setHighwayNumber(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-emerald-700"
              />
            </div>

            <div className="md:col-span-2">
              <label htmlFor="proj-corridor" className="block text-xs font-medium text-slate-700 mb-1">
                Corridor Stretch Name
              </label>
              <input
                id="proj-corridor"
                type="text"
                required
                placeholder="Km 75.000 to Km 87.500 Bypass Stretch"
                value={corridorName}
                onChange={(e) => setCorridorName(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-emerald-700"
              />
            </div>

            <div>
              <label htmlFor="proj-target-date" className="block text-xs font-medium text-slate-700 mb-1">
                Target Completion Date
              </label>
              <input
                id="proj-target-date"
                type="date"
                value={targetCompletionDate}
                onChange={(e) => setTargetCompletionDate(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-emerald-700"
              />
            </div>

            <div>
              <label htmlFor="proj-districts-count" className="block text-xs font-medium text-slate-700 mb-1">
                Districts Covered Count
              </label>
              <input
                id="proj-districts-count"
                type="number"
                min="1"
                max="31"
                value={districtsCoveredCount}
                onChange={(e) => setDistrictsCoveredCount(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-emerald-700"
              />
            </div>

            <div>
              <label htmlFor="proj-planned-days" className="block text-xs font-medium text-slate-700 mb-1">
                Planned Duration (Days)
              </label>
              <input
                id="proj-planned-days"
                type="number"
                min="1"
                max="3650"
                value={plannedDurationDays}
                onChange={(e) => setPlannedDurationDays(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-emerald-700"
              />
            </div>

            <div>
              <label htmlFor="proj-officer" className="block text-xs font-medium text-slate-700 mb-1">
                Responsible Officer
              </label>
              <select
                id="proj-officer"
                value={responsibleOfficerUid}
                onChange={(e) => setResponsibleOfficerUid(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-emerald-700"
              >
                {(officers.length > 0 ? officers : userProfile ? [userProfile] : []).map((off) => (
                  <option key={off.uid} value={off.uid}>
                    {off.displayName} ({off.role})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="proj-len" className="block text-xs font-medium text-slate-700 mb-1">
                Initial Corridor Length (km)
              </label>
              <input
                id="proj-len"
                type="number"
                step="0.1"
                min="0.1"
                max="2000"
                required
                value={totalLengthKm}
                onChange={(e) => setTotalLengthKm(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-emerald-700"
              />
            </div>

            <div>
              <label htmlFor="proj-ex-row" className="block text-xs font-medium text-slate-700 mb-1">
                Existing RoW Width (m)
              </label>
              <input
                id="proj-ex-row"
                type="number"
                step="0.5"
                min="0"
                max="200"
                disabled={projectType === 'new_road'}
                value={projectType === 'new_road' ? '0' : existingRowMeters}
                onChange={(e) => setExistingRowMeters(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md disabled:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-700"
              />
            </div>

            <div>
              <label htmlFor="proj-prop-row" className="block text-xs font-medium text-slate-700 mb-1">
                Proposed RoW Width (m)
              </label>
              <input
                id="proj-prop-row"
                type="number"
                step="0.5"
                min="1"
                max="250"
                required
                value={proposedRowMeters}
                onChange={(e) => setProposedRowMeters(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-emerald-700"
              />
            </div>

            <div>
              <label htmlFor="proj-stage" className="block text-xs font-medium text-slate-700 mb-1">
                Initial Acquisition Stage
              </label>
              <select
                id="proj-stage"
                value={acquisitionStage}
                onChange={(e) => setAcquisitionStage(e.target.value as AcquisitionStage)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-emerald-700"
              >
                {Object.entries(STAGE_LABELS).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="proj-risk" className="block text-xs font-medium text-slate-700 mb-1">
                Preliminary Risk Rating
              </label>
              <select
                id="proj-risk"
                value={riskLevel}
                onChange={(e) => setRiskLevel(e.target.value as RiskLevel)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-emerald-700"
              >
                <option value="low">Low Risk</option>
                <option value="medium">Medium Risk</option>
                <option value="high">High Risk</option>
                <option value="critical">Critical Risk</option>
              </select>
            </div>

            <div className="md:col-span-3">
              <label htmlFor="proj-desc" className="block text-xs font-medium text-slate-700 mb-1">
                Project Description &amp; Engineering Scope
              </label>
              <textarea
                id="proj-desc"
                rows={2}
                maxLength={1000}
                placeholder="Outline widening scope, bypass alignment objectives, grade-separator locations, or environmental constraints..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-emerald-700"
              />
            </div>

            <div className="md:col-span-3 flex items-center">
              <label className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isSyntheticDemo}
                  onChange={(e) => setIsSyntheticDemo(e.target.checked)}
                  className="rounded border-slate-300 text-emerald-800 focus:ring-emerald-700"
                />
                <span>Mark as Synthetic Academic Record (recommended for demonstration testing)</span>
              </label>
            </div>
          </div>

          <div className="pt-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-4">
            <button
              type="button"
              onClick={() => void handleComputeRow()}
              disabled={calcLoading}
              className="inline-flex items-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 border border-slate-300 hover:bg-slate-50 rounded-md transition-colors"
            >
              <Calculator className="w-4 h-4" />
              <span>{calcLoading ? 'Calculating...' : 'Estimate Preliminary RoW Footprint'}</span>
            </button>

            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-sm font-medium text-white bg-emerald-800 hover:bg-emerald-900 disabled:opacity-60 rounded-md transition-colors"
            >
              {saving ? 'Saving Project...' : 'Save & Plan GIS Corridor'}
            </button>
          </div>

          {calcError && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-md text-xs text-rose-800">
              {calcError}
            </div>
          )}

          {calcResult && (
            <div className="p-4 bg-slate-50 border border-slate-200 rounded-md space-y-2">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
                <div>
                  <span className="text-slate-500 block">Additional RoW Width</span>
                  <span className="font-mono text-sm font-semibold text-slate-900">
                    {calcResult.additionalWidthMeters} m
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Total Corridor Footprint</span>
                  <span className="font-mono text-sm font-semibold text-slate-900">
                    {calcResult.corridorFootprintHectares} ha
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Additional Acquisition</span>
                  <span className="font-mono text-sm font-semibold text-slate-900">
                    {calcResult.additionalAcquisitionHectares} ha
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Equivalent Acres</span>
                  <span className="font-mono text-sm font-semibold text-slate-900">
                    {calcResult.additionalAcquisitionAcres} ac
                  </span>
                </div>
              </div>
              <p className="text-xs text-slate-500">{calcResult.disclaimer}</p>
            </div>
          )}
        </form>
      )}

      {/* Search and filter bar */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="relative flex-1 min-w-[220px] max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search by project ID, highway, district, or taluk..."
            className="w-full pl-9 pr-3 py-1.5 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-emerald-700"
          />
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md">
          {(
            [
              { key: 'all', label: 'All Corridors' },
              { key: 'new_road', label: 'New Road' },
              { key: 'highway_expansion', label: 'Highway Expansion' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setTypeFilter(tab.key)}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                typeFilter === tab.key
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            <div className="h-10 bg-slate-100 rounded animate-pulse" />
            <div className="h-10 bg-slate-100 rounded animate-pulse" />
            <div className="h-10 bg-slate-100 rounded animate-pulse" />
          </div>
        ) : filteredProjects.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <p className="text-sm font-medium text-slate-900">No road or highway projects match your filter</p>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Create a new corridor project or ask an Administrator to initialize the synthetic Karnataka
              demonstration dataset in Roles &amp; Access.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                  <th className="py-3 px-4">Code &amp; Corridor</th>
                  <th className="py-3 px-4">District / Highway</th>
                  <th className="py-3 px-4 text-right">Length</th>
                  <th className="py-3 px-4 text-right">RoW (m)</th>
                  <th className="py-3 px-4">Stage &amp; Risk</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {filteredProjects.map((proj) => {
                  const isSelected = proj.id === selectedProjectId;
                  return (
                    <tr
                      key={proj.id}
                      onClick={() => onSelectProject(proj.id)}
                      className={`cursor-pointer transition-colors ${
                        isSelected ? 'bg-emerald-50/60' : 'hover:bg-slate-50'
                      }`}
                    >
                      <td className="py-3 px-4">
                        <div className="font-mono text-xs font-semibold text-slate-900">
                          {proj.projectCode}
                          {proj.isSyntheticDemo && (
                            <span className="font-sans font-normal text-amber-700 ml-2">
                              · Synthetic Demo
                            </span>
                          )}
                        </div>
                        <div className="text-sm font-medium text-slate-900 mt-0.5">{proj.title}</div>
                        <div className="text-xs text-slate-500">
                          {proj.projectType === 'new_road' ? 'New Road Alignment' : 'Highway Expansion'} ·{' '}
                          {proj.corridorName}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-700">
                        <div className="font-medium text-slate-900">
                          {proj.primaryDistrict}
                          {proj.taluk ? `, ${proj.taluk}` : ''}
                        </div>
                        <div className="font-mono text-slate-500 mt-0.5">{proj.highwayNumber}</div>
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-xs text-slate-900">
                        {proj.totalLengthKm.toFixed(2)} km
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-xs text-slate-900">
                        {proj.existingRowMeters} → {proj.proposedRowMeters}
                      </td>
                      <td className="py-3 px-4 text-xs">
                        <div className="text-slate-800">{STAGE_LABELS[proj.acquisitionStage]}</div>
                        <div
                          className={`mt-0.5 font-medium capitalize ${
                            proj.riskLevel === 'critical'
                              ? 'text-rose-700'
                              : proj.riskLevel === 'high'
                                ? 'text-amber-700'
                                : 'text-emerald-700'
                          }`}
                        >
                          {proj.riskLevel} Risk
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onSelectProject(proj.id);
                              onOpenProjectDetails(proj.id);
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-emerald-800 hover:bg-emerald-900 rounded transition-colors whitespace-nowrap shrink-0"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                            <span>Details &amp; GIS</span>
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onSelectProject(proj.id);
                              onOpenParcelsForProject(proj.id);
                            }}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 hover:bg-slate-50 rounded transition-colors whitespace-nowrap shrink-0"
                          >
                            <MapPin className="w-3.5 h-3.5" />
                            <span>Parcels</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
