import L from 'leaflet';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Flame, Layers, Map as MapIcon, Play, Route } from 'lucide-react';
import { DemoDataBadge } from '../../components/DemoDataBadge';
import { KarnatakaMap } from '../../components/KarnatakaMap';
import {
  gisService,
  listProjectCorridorGeometries,
} from '../../services';
import type {
  Corridor,
  GISAnalysisResult,
  GisServiceStatus,
  KarnatakaDistrictInfo,
  Parcel,
  Project,
  RiskHeatmapPoint,
} from '../../types';

interface GisModuleProps {
  projects: Project[];
  districts: KarnatakaDistrictInfo[];
  selectedProjectId: string | null;
  onSelectProject: (projectId: string) => void;
  parcels: Parcel[];
  onOpenProjectDetails: (projectId: string) => void;
  onOpenParcels: (projectId: string) => void;
}

type GisTab = 'map' | 'corridor' | 'heatmap';

export function GisModule({
  projects,
  districts,
  selectedProjectId,
  onSelectProject,
  parcels,
  onOpenProjectDetails,
  onOpenParcels,
}: GisModuleProps) {
  const [activeTab, setActiveTab] = useState<GisTab>('map');
  const [status, setStatus] = useState<GisServiceStatus | null>(null);
  const [corridors, setCorridors] = useState<Corridor[]>([]);
  const [analysis, setAnalysis] = useState<GISAnalysisResult | null>(null);
  const [heatmapPoints, setHeatmapPoints] = useState<RiskHeatmapPoint[]>([]);
  const [runningAnalysis, setRunningAnalysis] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const heatmapContainerRef = useRef<HTMLDivElement | null>(null);
  const heatmapMapRef = useRef<L.Map | null>(null);
  const heatmapLayerRef = useRef<L.LayerGroup | null>(null);

  const selectedProject = projects.find((p) => p.id === selectedProjectId) || null;
  const activeCorridor = corridors[0] || null;

  const loadGisData = useCallback(async () => {
    setError(null);
    try {
      const [svcStatus, hmRes] = await Promise.all([
        gisService.getStatus(),
        gisService.getRiskHeatmapPoints(selectedProject?.id),
      ]);
      setStatus(svcStatus);
      setHeatmapPoints(hmRes.data || []);

      if (selectedProject) {
        const corrRows = await listProjectCorridorGeometries(selectedProject.id);
        setCorridors(corrRows);
      } else {
        setCorridors([]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load GIS module data.');
    }
  }, [selectedProject]);

  useEffect(() => {
    void loadGisData();
    setAnalysis(null);
  }, [loadGisData]);

  async function handleRunCorridorAnalysis() {
    if (!selectedProject) return;
    setRunningAnalysis(true);
    setError(null);
    try {
      const res = await gisService.analyzeCorridor({
        projectId: selectedProject.id,
        projectType: selectedProject.projectType,
        totalLengthKm: selectedProject.totalLengthKm,
        existingRowMeters: selectedProject.existingRowMeters,
        proposedRowMeters: selectedProject.proposedRowMeters,
        parcels,
      });
      setAnalysis(res.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'GIS corridor analysis failed.');
    } finally {
      setRunningAnalysis(false);
    }
  }

  // Render Leaflet Risk Heatmap layer when heatmap tab is active
  useEffect(() => {
    if (activeTab !== 'heatmap') {
      if (heatmapMapRef.current) {
        heatmapMapRef.current.remove();
        heatmapMapRef.current = null;
        heatmapLayerRef.current = null;
      }
      return;
    }
    if (!heatmapContainerRef.current) return;

    if (!heatmapMapRef.current) {
      const map = L.map(heatmapContainerRef.current, {
        center: [13.5, 76.2],
        zoom: 7,
        minZoom: 6,
        maxZoom: 18,
      });
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; OpenStreetMap contributors',
      }).addTo(map);
      heatmapMapRef.current = map;
      heatmapLayerRef.current = L.layerGroup().addTo(map);
    }

    const map = heatmapMapRef.current;
    const group = heatmapLayerRef.current;
    if (!map || !group) return;

    group.clearLayers();
    if (heatmapPoints.length > 0) {
      const boundsPts: [number, number][] = [];
      heatmapPoints.forEach((pt) => {
        const fillColor =
          pt.riskLevel === 'critical'
            ? '#be123c'
            : pt.riskLevel === 'high'
              ? '#d97706'
              : pt.riskLevel === 'medium'
                ? '#0284c7'
                : '#059669';

        L.circle([pt.lat, pt.lng], {
          radius: 1400 + pt.intensity * 2600,
          color: fillColor,
          weight: 1.5,
          fillColor,
          fillOpacity: 0.25 + pt.intensity * 0.35,
        })
          .bindPopup(
            `<div style="font-size:12px;"><strong>${pt.label}</strong><br/>Risk: ${pt.riskLevel.toUpperCase()} (${Math.round(pt.intensity * 100)}%)<br/>${pt.reason}</div>`,
          )
          .addTo(group);
        boundsPts.push([pt.lat, pt.lng]);
      });
      map.fitBounds(L.latLngBounds(boundsPts).pad(0.35), { maxZoom: 12 });
    }
  }, [activeTab, heatmapPoints]);

  const totalParcelAreaSqM = parcels.reduce((acc, p) => acc + p.totalAreaSqM, 0);
  const totalAffectedSqM = parcels.reduce((acc, p) => acc + p.affectedAreaSqM, 0);
  const affectedHectares = Number((totalAffectedSqM / 10000).toFixed(2));
  const affectedAcres = Number((affectedHectares * 2.47105).toFixed(2));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-display text-lg font-semibold text-slate-900">
              GIS Corridor Planning, Parcel Visualization &amp; Risk Heatmap
            </h2>
            <DemoDataBadge label="DEMO DATA · LOCAL GIS" />
          </div>
          <p className="text-sm text-slate-600 mt-0.5">
            Module 2 (<span className="font-mono text-xs">feature/gis</span>): Interactive Karnataka map,
            road alignment &amp; RoW corridor footprint, affected land metrics, and spatial risk overlay.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Select Corridor Project"
            value={selectedProjectId || ''}
            onChange={(e) => onSelectProject(e.target.value)}
            className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-emerald-700"
          >
            {projects.length === 0 ? (
              <option value="">No projects available</option>
            ) : (
              projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.projectCode} — {p.primaryDistrict}
                </option>
              ))
            )}
          </select>

          {selectedProject && (
            <button
              type="button"
              onClick={() => onOpenProjectDetails(selectedProject.id)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-emerald-800 hover:bg-emerald-900 rounded-md"
            >
              <Route className="w-3.5 h-3.5" />
              <span>Edit Alignment &amp; RoW</span>
            </button>
          )}
        </div>
      </div>

      {status && (
        <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-700">
          <span className="font-semibold text-slate-900">GIS Provider Status: </span>
          {status.notice}
        </div>
      )}

      {error && (
        <div className="p-3 bg-rose-50 border border-rose-200 rounded-md text-sm text-rose-800">
          {error}
        </div>
      )}

      {/* Affected Land Area Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="text-xs font-medium text-slate-500">Intersecting Parcels</div>
          <div className="font-mono text-2xl font-semibold text-slate-900 mt-1 tabular-nums">
            {parcels.length}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            {parcels.filter((p) => p.boundaryMismatchFlag).length} boundary mismatch(es)
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="text-xs font-medium text-slate-500">Affected Parcel Land</div>
          <div className="font-mono text-2xl font-semibold text-emerald-800 mt-1 tabular-nums">
            {affectedHectares} ha
          </div>
          <div className="text-xs text-slate-500 mt-1 tabular-nums">
            {totalAffectedSqM.toLocaleString()} sq.m · {affectedAcres} acres
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="text-xs font-medium text-slate-500">Total Holding Extent</div>
          <div className="font-mono text-2xl font-semibold text-slate-900 mt-1 tabular-nums">
            {(totalParcelAreaSqM / 10000).toFixed(2)} ha
          </div>
          <div className="text-xs text-slate-500 mt-1 tabular-nums">
            {totalParcelAreaSqM.toLocaleString()} sq.m recorded
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="text-xs font-medium text-slate-500">Corridor Additional RoW</div>
          <div className="font-mono text-2xl font-semibold text-slate-900 mt-1 tabular-nums">
            {activeCorridor ? `${activeCorridor.additionalLandHectares} ha` : '—'}
          </div>
          <div className="text-xs text-slate-500 mt-1 tabular-nums">
            {activeCorridor
              ? `${activeCorridor.leftOffsetMeters}m L / ${activeCorridor.rightOffsetMeters}m R`
              : 'Generate corridor in Alignment UI'}
          </div>
        </div>
      </div>

      {/* Sub-tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-2">
        {[
          { id: 'map', label: 'Interactive Map & Parcels', icon: MapIcon },
          { id: 'corridor', label: 'Corridor Spatial Analysis', icon: Layers },
          { id: 'heatmap', label: 'GIS Risk Heatmap', icon: Flame },
        ].map((tab) => {
          const Icon = tab.icon;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id as GisTab)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors ${
                activeTab === tab.id
                  ? 'bg-emerald-800 text-white'
                  : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {activeTab === 'map' && (
        <div className="space-y-4">
          <KarnatakaMap
            projects={projects}
            parcels={parcels}
            districts={districts}
            selectedProjectId={selectedProjectId}
            onSelectProject={onSelectProject}
            heightClass="h-[460px]"
          />

          <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200 rounded-lg p-4 text-xs">
            <span className="text-slate-600">
              Need to draw road centerlines, drag vertices, or configure asymmetric RoW buffers?
            </span>
            <div className="flex items-center gap-2">
              {selectedProject && (
                <>
                  <button
                    type="button"
                    onClick={() => onOpenParcels(selectedProject.id)}
                    className="px-3 py-1.5 font-medium text-slate-700 border border-slate-300 hover:bg-slate-50 rounded-md"
                  >
                    Open Parcel Registry
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenProjectDetails(selectedProject.id)}
                    className="px-3 py-1.5 font-medium text-white bg-emerald-800 hover:bg-emerald-900 rounded-md"
                  >
                    Open Road Alignment Editor
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {activeTab === 'corridor' && (
        <section className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-display text-base font-semibold text-slate-900">
                  Spatial GIS Buffer &amp; Affected Area Analysis
                </h3>
                <DemoDataBadge compact />
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Computes corridor buffer area and additional land requirement via{' '}
                <span className="font-mono">gisService.analyzeCorridor</span>.
              </p>
            </div>
            <button
              type="button"
              disabled={!selectedProject || runningAnalysis}
              onClick={() => void handleRunCorridorAnalysis()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-emerald-800 hover:bg-emerald-900 disabled:opacity-50 rounded-md"
            >
              <Play className="w-3.5 h-3.5" />
              <span>{runningAnalysis ? 'Running...' : 'Run Corridor Analysis'}</span>
            </button>
          </div>

          {!selectedProject ? (
            <p className="text-xs text-slate-500">Select a corridor project first.</p>
          ) : analysis ? (
            <div className="space-y-3 pt-3 border-t border-slate-200">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div className="p-3 bg-slate-50 border border-slate-200 rounded">
                  <span className="text-slate-500 block">Corridor Buffer</span>
                  <span className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
                    {analysis.bufferAreaHectares} ha
                  </span>
                </div>
                <div className="p-3 bg-slate-50 border border-slate-200 rounded">
                  <span className="text-slate-500 block">Additional RoW Land</span>
                  <span className="font-mono text-sm font-semibold text-emerald-800 tabular-nums">
                    {analysis.additionalLandHectares} ha ({analysis.additionalLandAcres} ac)
                  </span>
                </div>
                <div className="p-3 bg-slate-50 border border-slate-200 rounded">
                  <span className="text-slate-500 block">Candidate Parcels</span>
                  <span className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
                    {analysis.intersectingCandidateCount}
                  </span>
                </div>
                <div className="p-3 bg-slate-50 border border-slate-200 rounded">
                  <span className="text-slate-500 block">Boundary Mismatches</span>
                  <span className="font-mono text-sm font-semibold text-amber-700 tabular-nums">
                    {analysis.boundaryMismatchCount}
                  </span>
                </div>
              </div>
              <p className="text-xs text-slate-600">{analysis.notice}</p>
              <p className="text-xs font-medium text-slate-500">{analysis.legalWarning}</p>
            </div>
          ) : (
            <p className="text-xs text-slate-500">
              Click <strong>Run Corridor Analysis</strong> to compute buffer footprint metrics for{' '}
              <span className="font-mono">{selectedProject.projectCode}</span>.
            </p>
          )}
        </section>
      )}

      {activeTab === 'heatmap' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Flame className="w-4 h-4 text-rose-700" />
                <h3 className="font-display text-sm font-semibold text-slate-900">
                  Spatial Acquisition &amp; Litigation Risk Heatmap
                </h3>
                <DemoDataBadge compact />
              </div>
              <span className="text-xs text-slate-500">
                Intensity radius weighted by boundary mismatch, forest/commercial class &amp; dispute score
              </span>
            </div>
            <div
              ref={heatmapContainerRef}
              className="w-full h-[420px] bg-slate-100"
              aria-label="GIS Risk Heatmap"
            />
          </div>

          <div className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-200">
            {heatmapPoints.map((pt) => (
              <div key={pt.id} className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div>
                  <div className="font-medium text-slate-900">{pt.label}</div>
                  <div className="text-slate-600 mt-0.5">{pt.reason}</div>
                </div>
                <span
                  className={`font-mono font-semibold uppercase ${
                    pt.riskLevel === 'critical'
                      ? 'text-rose-700'
                      : pt.riskLevel === 'high'
                        ? 'text-amber-700'
                        : 'text-emerald-700'
                  }`}
                >
                  {pt.riskLevel} ({Math.round(pt.intensity * 100)}%)
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
