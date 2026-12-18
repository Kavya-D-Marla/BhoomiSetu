import { useCallback, useEffect, useState } from 'react';
import { Map as MapIcon, Route, Sliders, Sparkles } from 'lucide-react';
import { KarnatakaMap } from '../../components/KarnatakaMap';
import { AdditionalLandParcelMap } from './components/AdditionalLandParcelMap';
import { RoadCorridorParcelMap } from './components/RoadCorridorParcelMap';
import { SyntheticParcelGeneratorPanel } from './components/SyntheticParcelGeneratorPanel';
import { listProjectAlignments, listProjectCorridorGeometries } from '../../services';
import type { Corridor, RoadAlignment, KarnatakaDistrictInfo, Parcel, Project } from '../../types';

interface GisModuleProps {
  projects: Project[];
  districts: KarnatakaDistrictInfo[];
  selectedProjectId: string | null;
  onSelectProject: (projectId: string) => void;
  parcels: Parcel[];
  onOpenProjectDetails: (projectId: string) => void;
  onOpenParcels: (projectId: string) => void;
  onParcelsSaved?: (savedProjectId?: string) => void;
  onProjectsChanged?: () => Promise<void> | void;
  initialTab?: GisTab;
}

export type GisTab = 'corridor' | 'road_division' | 'synthetic_generator' | 'map';

export function GisModule({
  projects,
  districts,
  selectedProjectId,
  onSelectProject,
  parcels,
  onOpenProjectDetails,
  onOpenParcels,
  onParcelsSaved,
  onProjectsChanged,
  initialTab,
}: GisModuleProps) {
  const [activeTab, setActiveTab] = useState<GisTab>(initialTab || 'corridor');

  useEffect(() => {
    if (initialTab) {
      setActiveTab(initialTab);
    }
  }, [initialTab]);
  const [corridors, setCorridors] = useState<Corridor[]>([]);
  const [alignments, setAlignments] = useState<RoadAlignment[]>([]);
  const [error, setError] = useState<string | null>(null);

  const selectedProject = projects.find((project) => project.id === selectedProjectId) || null;
  const projectParcels = parcels.filter((parcel) => parcel.projectId === selectedProjectId);
  const activeCorridor = corridors.find((corridor) => corridor.projectId === selectedProjectId) || null;
  const activeAlignment =
    (activeCorridor && alignments.find((alignment) => alignment.id === activeCorridor.alignmentId)) ||
    alignments.find((alignment) => alignment.projectId === selectedProjectId) ||
    null;

  const loadProjectMapData = useCallback(async () => {
    setError(null);
    if (!selectedProject) {
      setAlignments([]);
      setCorridors([]);
      return;
    }
    try {
      const [alignmentRows, corridorRows] = await Promise.all([
        listProjectAlignments(selectedProject.id),
        listProjectCorridorGeometries(selectedProject.id),
      ]);
      setAlignments(alignmentRows.filter((alignment) => alignment.projectId === selectedProject.id));
      setCorridors(corridorRows.filter((corridor) => corridor.projectId === selectedProject.id));
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Unable to load saved project map data.');
    }
  }, [selectedProject]);

  useEffect(() => {
    void loadProjectMapData();
  }, [loadProjectMapData]);

  const totalParcelAreaSqM = projectParcels.reduce((sum, parcel) => sum + parcel.totalAreaSqM, 0);
  const totalAffectedSqM = projectParcels.reduce((sum, parcel) => sum + parcel.affectedAreaSqM, 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-lg font-semibold text-slate-900">GIS Project Map</h2>
          <p className="mt-0.5 text-sm text-slate-600">
            Saved road alignment, saved right-of-way geometry, and available project parcel coordinates.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Select Corridor Project"
            value={selectedProjectId || ''}
            onChange={(event) => onSelectProject(event.target.value)}
            className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-700"
          >
            {projects.length === 0 ? <option value="">No projects available</option> : projects.map((project) => (
              <option key={project.id} value={project.id}>{project.projectCode} — {project.primaryDistrict}</option>
            ))}
          </select>
          {selectedProject && (
            <button
              type="button"
              onClick={() => onOpenProjectDetails(selectedProject.id)}
              className="inline-flex items-center gap-1.5 rounded-md bg-emerald-800 px-3.5 py-2 text-xs font-medium text-white hover:bg-emerald-900"
            >
              <Route className="h-3.5 w-3.5" /> Edit Alignment &amp; RoW
            </button>
          )}
        </div>
      </div>

      {error && <div role="alert" className="rounded-md border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</div>}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="text-xs font-medium text-slate-500">Project parcel records</div>
          <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-slate-900">{projectParcels.length}</div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="text-xs font-medium text-slate-500">Recorded affected area</div>
          <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-slate-900">{(totalAffectedSqM / 10000).toFixed(2)} ha</div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="text-xs font-medium text-slate-500">Recorded parcel holding area</div>
          <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-slate-900">{(totalParcelAreaSqM / 10000).toFixed(2)} ha</div>
        </div>
      </div>

      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-2">
        {([
          { id: 'corridor', label: 'Selected Project Highway Map', icon: Route },
          { id: 'road_division', label: 'Road Corridor & Parcel Division', icon: Sliders },
          { id: 'synthetic_generator', label: 'Synthetic Cadastral Generator', icon: Sparkles },
          { id: 'map', label: 'Karnataka Project Map', icon: MapIcon },
        ] as const).map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setActiveTab(id)}
            aria-pressed={activeTab === id}
            className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors ${activeTab === id ? 'bg-emerald-800 text-white' : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'}`}
          >
            <Icon className="h-3.5 w-3.5" /> {label}
          </button>
        ))}
      </div>

      {activeTab === 'corridor' && selectedProject && (
        <div className="space-y-4">
          <AdditionalLandParcelMap
            project={selectedProject}
            alignment={activeAlignment}
            corridor={activeCorridor}
            parcels={projectParcels}
          />
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white p-4 text-xs">
            <span className="text-slate-600">Parcel registry and alignment editing tools.</span>
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => onOpenParcels(selectedProject.id)} className="rounded-md border border-slate-300 px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50">Open Parcel Registry</button>
              <button type="button" onClick={() => onOpenProjectDetails(selectedProject.id)} className="rounded-md bg-emerald-800 px-3 py-1.5 font-medium text-white hover:bg-emerald-900">Open Road Alignment Editor</button>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'corridor' && !selectedProject && <p className="text-sm text-slate-500">Select a project to view its saved highway map.</p>}

      {activeTab === 'road_division' && (
        <RoadCorridorParcelMap
          projects={projects}
          activeProjectId={selectedProjectId}
          onSelectProject={onSelectProject}
          onProjectsChanged={onProjectsChanged}
          onParcelsSaved={(savedProjectId) => {
            void loadProjectMapData();
            onParcelsSaved?.(savedProjectId);
          }}
        />
      )}

      {activeTab === 'synthetic_generator' && (
        <SyntheticParcelGeneratorPanel
          mapCenter={activeAlignment?.points[0] || (selectedProject ? { lat: 15.317, lng: 75.713 } : undefined)}
          onParcelGenerated={() => {
            if (onParcelsSaved) onParcelsSaved();
          }}
        />
      )}

      {activeTab === 'map' && (
        <KarnatakaMap
          projects={projects}
          parcels={parcels}
          districts={districts}
          selectedProjectId={selectedProjectId}
          onSelectProject={onSelectProject}
          heightClass="h-[460px]"
        />
      )}
    </div>
  );
}
