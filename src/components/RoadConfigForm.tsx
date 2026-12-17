import { useMemo, useState, type FormEvent } from 'react';
import { Compass, Layers, Save } from 'lucide-react';
import { computeAsymmetricOffsets } from '../utils/corridorGeometry';
import type {
  AcquisitionProject,
  ExpansionDirection,
  LaneCount,
  LatLngPoint,
  RoadConfigurationRecord,
} from '../types';
import { useAuth } from '../context/AuthContext';
import {
  dispatchProjectToMlModel,
  gisService,
  saveCorridorGeometry,
  saveRoadConfiguration,
} from '../services';

interface RoadConfigFormProps {
  project: AcquisitionProject;
  initialConfig: RoadConfigurationRecord | null;
  alignmentId: string | null;
  alignmentPoints: LatLngPoint[];
  canEdit: boolean;
  onConfigSaved: () => Promise<void>;
  onCorridorGenerated: () => Promise<void>;
}

export function RoadConfigForm({
  project,
  initialConfig,
  alignmentId,
  alignmentPoints,
  canEdit,
  onConfigSaved,
  onCorridorGenerated,
}: RoadConfigFormProps) {
  const { userProfile } = useAuth();

  const [lanes, setLanes] = useState<LaneCount>(initialConfig?.lanes ?? 4);
  const [laneWidthMeters, setLaneWidthMeters] = useState(
    String(initialConfig?.laneWidthMeters ?? 3.5),
  );
  const [medianWidthMeters, setMedianWidthMeters] = useState(
    String(initialConfig?.medianWidthMeters ?? 4.5),
  );
  const [shoulderWidthMeters, setShoulderWidthMeters] = useState(
    String(initialConfig?.shoulderWidthMeters ?? 2.5),
  );
  const [serviceRoadWidthMeters, setServiceRoadWidthMeters] = useState(
    String(initialConfig?.serviceRoadWidthMeters ?? (project.projectType === 'highway_expansion' ? 7.0 : 0)),
  );
  const [drainageRequired, setDrainageRequired] = useState(
    initialConfig?.drainageRequired ?? true,
  );
  const [drainageWidthMeters, setDrainageWidthMeters] = useState(
    String(initialConfig?.drainageWidthMeters ?? 2.0),
  );
  const [existingRowMeters, setExistingRowMeters] = useState(
    String(initialConfig?.existingRowMeters ?? project.existingRowMeters),
  );
  const [proposedRowMeters, setProposedRowMeters] = useState(
    String(initialConfig?.proposedRowMeters ?? project.proposedRowMeters),
  );
  const [expansionDirection, setExpansionDirection] = useState<ExpansionDirection>(
    initialConfig?.expansionDirection ?? 'both',
  );
  const [customLeftMeters, setCustomLeftMeters] = useState(
    String(initialConfig?.leftOffsetMeters ?? project.proposedRowMeters / 2),
  );
  const [customRightMeters, setCustomRightMeters] = useState(
    String(initialConfig?.rightOffsetMeters ?? project.proposedRowMeters / 2),
  );

  const [savingConfig, setSavingConfig] = useState(false);
  const [generatingCorridor, setGeneratingCorridor] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const structuralSumMeters = useMemo(() => {
    const lw = Number(laneWidthMeters) || 0;
    const mw = Number(medianWidthMeters) || 0;
    const sw = Number(shoulderWidthMeters) || 0;
    const sr = Number(serviceRoadWidthMeters) || 0;
    const dw = drainageRequired ? Number(drainageWidthMeters) || 0 : 0;
    return Number((lanes * lw + mw + 2 * sw + 2 * sr + 2 * dw).toFixed(2));
  }, [
    lanes,
    laneWidthMeters,
    medianWidthMeters,
    shoulderWidthMeters,
    serviceRoadWidthMeters,
    drainageRequired,
    drainageWidthMeters,
  ]);

  const effectiveOffsets = useMemo(() => {
    const existingVal = project.projectType === 'new_road' ? 0 : Number(existingRowMeters) || 0;
    const proposedVal = Number(proposedRowMeters) || 1;
    return computeAsymmetricOffsets({
      projectType: project.projectType,
      existingRowMeters: existingVal,
      proposedRowMeters: proposedVal,
      expansionDirection,
      customLeftMeters: Number(customLeftMeters),
      customRightMeters: Number(customRightMeters),
    });
  }, [
    project.projectType,
    existingRowMeters,
    proposedRowMeters,
    expansionDirection,
    customLeftMeters,
    customRightMeters,
  ]);

  async function persistConfiguration(): Promise<string> {
    if (!userProfile) {
      throw new Error('Officer profile required.');
    }

    const existingVal = project.projectType === 'new_road' ? 0 : Number(existingRowMeters);
    const proposedVal =
      expansionDirection === 'custom'
        ? Number((effectiveOffsets.leftOffsetMeters + effectiveOffsets.rightOffsetMeters).toFixed(2))
        : Number(proposedRowMeters);

    if (!Number.isFinite(proposedVal) || proposedVal < 1 || proposedVal > 250) {
      throw new Error('Proposed Right-of-Way width must be between 1 and 250 meters.');
    }
    if (
      project.projectType === 'highway_expansion' &&
      expansionDirection !== 'custom' &&
      proposedVal < existingVal
    ) {
      throw new Error('Proposed RoW width cannot be less than Existing RoW width.');
    }

    return saveRoadConfiguration(
      project.id,
      {
        district: project.primaryDistrict,
        lanes,
        laneWidthMeters: Number(laneWidthMeters),
        medianWidthMeters: Number(medianWidthMeters),
        shoulderWidthMeters: Number(shoulderWidthMeters),
        serviceRoadWidthMeters: Number(serviceRoadWidthMeters),
        drainageRequired,
        drainageWidthMeters: drainageRequired ? Number(drainageWidthMeters) : 0,
        existingRowMeters: existingVal,
        proposedRowMeters: proposedVal,
        expansionDirection,
        leftOffsetMeters: effectiveOffsets.leftOffsetMeters,
        rightOffsetMeters: effectiveOffsets.rightOffsetMeters,
      },
      userProfile,
    );
  }

  async function handleSaveConfig(e: FormEvent) {
    e.preventDefault();
    setSavingConfig(true);
    setError(null);
    setNotice(null);
    try {
      await persistConfiguration();
      await onConfigSaved();
      setNotice('Road cross-section & Right-of-Way configuration saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save road configuration.');
    } finally {
      setSavingConfig(false);
    }
  }

  async function handleGenerateCorridor() {
    if (!userProfile) return;
    if (!alignmentId || alignmentPoints.length < 2) {
      setError('Save a road alignment with at least 2 map points before generating the corridor polygon.');
      return;
    }

    setGeneratingCorridor(true);
    setError(null);
    setNotice(null);

    try {
      const roadConfigId = await persistConfiguration();
      await onConfigSaved();

      const existingVal = project.projectType === 'new_road' ? 0 : Number(existingRowMeters);
      const proposedVal =
        expansionDirection === 'custom'
          ? Number((effectiveOffsets.leftOffsetMeters + effectiveOffsets.rightOffsetMeters).toFixed(2))
          : Number(proposedRowMeters);

      const generated = await gisService.generateCorridorGeometry({
        projectId: project.id,
        projectType: project.projectType,
        points: alignmentPoints,
        existingRowMeters: existingVal,
        proposedRowMeters: proposedVal,
        expansionDirection,
        customLeftMeters: expansionDirection === 'custom' ? Number(customLeftMeters) : undefined,
        customRightMeters: expansionDirection === 'custom' ? Number(customRightMeters) : undefined,
      });

      await saveCorridorGeometry(
        {
          projectId: project.id,
          district: project.primaryDistrict,
          alignmentId,
          roadConfigId,
          expansionDirection,
          leftOffsetMeters: generated.leftOffsetMeters,
          rightOffsetMeters: generated.rightOffsetMeters,
          existingRowMeters: generated.existingRowMeters,
          proposedRowMeters: generated.proposedRowMeters,
          alignmentLengthKm: generated.lengthKm,
          proposedAreaSqM: generated.proposedAreaSqM,
          proposedAreaHectares: generated.proposedAreaHectares,
          existingAreaSqM: generated.existingAreaSqM,
          existingAreaHectares: generated.existingAreaHectares,
          additionalLandSqM: generated.additionalLandSqM,
          additionalLandHectares: generated.additionalLandHectares,
          additionalLandAcres: generated.additionalLandAcres,
          polygonRing: generated.polygonRing,
          existingPolygonRing: generated.existingPolygonRing,
          isDemonstrationOutput: generated.isDemonstrationOutput,
        },
        userProfile,
      );

      const mlRes = await dispatchProjectToMlModel(project.id, 'corridor_generate');
      await onCorridorGenerated();
      const mlSummary = mlRes.data
        ? ` Sent 21 highway features to ML model (${mlRes.data.delayStatus}: ${mlRes.data.predictedDelayDays ?? 0} days).`
        : '';
      setNotice(
        `Corridor polygon saved: ${generated.proposedAreaHectares} ha total proposed footprint (${generated.additionalLandHectares} ha additional land required).${mlSummary}`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate corridor polygon.');
    } finally {
      setGeneratingCorridor(false);
    }
  }

  return (
    <form
      onSubmit={(e) => void handleSaveConfig(e)}
      className="bg-white border border-slate-200 rounded-lg p-6 space-y-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200">
        <div>
          <h3 className="font-display text-base font-semibold text-slate-900">
            Road Cross-Section &amp; Asymmetric Right-of-Way Configuration
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Proposed RoW width is configured independently from lane count to accommodate terrain, utility ducts, and service roads.
          </p>
        </div>
        <span className="font-mono text-xs text-slate-600">
          Structural Reference: {structuralSumMeters} m
        </span>
      </div>

      {error && (
        <div className="p-3 bg-rose-50 border border-rose-200 rounded-md text-xs text-rose-800">
          {error}
        </div>
      )}
      {notice && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-md text-xs text-emerald-900">
          {notice}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div>
          <label htmlFor="rc-lanes" className="block text-xs font-medium text-slate-700 mb-1">
            Number of Lanes
          </label>
          <select
            id="rc-lanes"
            disabled={!canEdit}
            value={lanes}
            onChange={(e) => setLanes(Number(e.target.value) as LaneCount)}
            className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-md disabled:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-700"
          >
            <option value={2}>2 Lanes</option>
            <option value={4}>4 Lanes</option>
            <option value={6}>6 Lanes</option>
            <option value={8}>8 Lanes</option>
          </select>
        </div>

        <div>
          <label htmlFor="rc-lane-w" className="block text-xs font-medium text-slate-700 mb-1">
            Lane Width (m)
          </label>
          <input
            id="rc-lane-w"
            type="number"
            step="0.1"
            min="2.5"
            max="5.0"
            disabled={!canEdit}
            value={laneWidthMeters}
            onChange={(e) => setLaneWidthMeters(e.target.value)}
            className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md disabled:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-700"
          />
        </div>

        <div>
          <label htmlFor="rc-median-w" className="block text-xs font-medium text-slate-700 mb-1">
            Median Width (m)
          </label>
          <input
            id="rc-median-w"
            type="number"
            step="0.5"
            min="0"
            max="30"
            disabled={!canEdit}
            value={medianWidthMeters}
            onChange={(e) => setMedianWidthMeters(e.target.value)}
            className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md disabled:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-700"
          />
        </div>

        <div>
          <label htmlFor="rc-shoulder-w" className="block text-xs font-medium text-slate-700 mb-1">
            Shoulder Width per Side (m)
          </label>
          <input
            id="rc-shoulder-w"
            type="number"
            step="0.5"
            min="0"
            max="15"
            disabled={!canEdit}
            value={shoulderWidthMeters}
            onChange={(e) => setShoulderWidthMeters(e.target.value)}
            className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md disabled:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-700"
          />
        </div>

        <div>
          <label htmlFor="rc-service-w" className="block text-xs font-medium text-slate-700 mb-1">
            Service Road Width per Side (m)
          </label>
          <input
            id="rc-service-w"
            type="number"
            step="0.5"
            min="0"
            max="30"
            disabled={!canEdit}
            value={serviceRoadWidthMeters}
            onChange={(e) => setServiceRoadWidthMeters(e.target.value)}
            className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md disabled:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-700"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">
            Stormwater Drainage
          </label>
          <div className="flex items-center gap-2">
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 py-2">
              <input
                type="checkbox"
                disabled={!canEdit}
                checked={drainageRequired}
                onChange={(e) => setDrainageRequired(e.target.checked)}
                className="rounded border-slate-300 text-emerald-800 focus:ring-emerald-700"
              />
              <span>Required</span>
            </label>
            {drainageRequired && (
              <input
                type="number"
                step="0.25"
                min="0.5"
                max="15"
                aria-label="Drainage Width (m)"
                disabled={!canEdit}
                value={drainageWidthMeters}
                onChange={(e) => setDrainageWidthMeters(e.target.value)}
                className="w-24 px-2.5 py-2 text-sm font-mono border border-slate-300 rounded-md disabled:bg-slate-100"
              />
            )}
          </div>
        </div>

        <div>
          <label htmlFor="rc-ex-row" className="block text-xs font-medium text-slate-700 mb-1">
            Existing RoW Width (m)
          </label>
          <input
            id="rc-ex-row"
            type="number"
            step="0.5"
            min="0"
            max="200"
            disabled={!canEdit || project.projectType === 'new_road'}
            value={project.projectType === 'new_road' ? '0' : existingRowMeters}
            onChange={(e) => setExistingRowMeters(e.target.value)}
            className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md disabled:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-700"
          />
        </div>

        <div>
          <label htmlFor="rc-prop-row" className="block text-xs font-medium text-slate-700 mb-1">
            Proposed Right-of-Way Width (m)
          </label>
          <input
            id="rc-prop-row"
            type="number"
            step="0.5"
            min="1"
            max="250"
            disabled={!canEdit || expansionDirection === 'custom'}
            value={
              expansionDirection === 'custom'
                ? (effectiveOffsets.leftOffsetMeters + effectiveOffsets.rightOffsetMeters).toFixed(2)
                : proposedRowMeters
            }
            onChange={(e) => setProposedRowMeters(e.target.value)}
            className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md disabled:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-700"
          />
        </div>
      </div>

      {/* Expansion Direction & Asymmetric Offsets */}
      <div className="p-4 bg-slate-50 border border-slate-200 rounded-md space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800">
            <Compass className="w-4 h-4 text-emerald-800" />
            <span>Expansion / Corridor Offset Direction</span>
          </div>
          <span className="font-mono text-xs text-slate-700">
            Left: {effectiveOffsets.leftOffsetMeters} m · Right: {effectiveOffsets.rightOffsetMeters} m
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {(
            [
              { key: 'both', label: 'Both Sides (Symmetric)' },
              { key: 'left', label: 'Left Side Widening' },
              { key: 'right', label: 'Right Side Widening' },
              { key: 'custom', label: 'Custom Asymmetric' },
            ] as const
          ).map((opt) => (
            <button
              key={opt.key}
              type="button"
              disabled={!canEdit}
              onClick={() => setExpansionDirection(opt.key)}
              className={`px-3 py-2 text-xs font-medium rounded-md border text-left transition-colors ${
                expansionDirection === opt.key
                  ? 'bg-emerald-800 text-white border-emerald-800'
                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
              } disabled:opacity-60`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        {expansionDirection === 'custom' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
            <div>
              <label htmlFor="rc-left-off" className="block text-xs font-medium text-slate-700 mb-1">
                Left Offset from Centerline (m)
              </label>
              <input
                id="rc-left-off"
                type="number"
                step="0.5"
                min="0"
                max="200"
                disabled={!canEdit}
                value={customLeftMeters}
                onChange={(e) => setCustomLeftMeters(e.target.value)}
                className="w-full px-3 py-1.5 text-sm font-mono bg-white border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label htmlFor="rc-right-off" className="block text-xs font-medium text-slate-700 mb-1">
                Right Offset from Centerline (m)
              </label>
              <input
                id="rc-right-off"
                type="number"
                step="0.5"
                min="0"
                max="200"
                disabled={!canEdit}
                value={customRightMeters}
                onChange={(e) => setCustomRightMeters(e.target.value)}
                className="w-full px-3 py-1.5 text-sm font-mono bg-white border border-slate-300 rounded-md"
              />
            </div>
          </div>
        )}
      </div>

      {canEdit && (
        <div className="flex flex-wrap items-center justify-end gap-3 pt-2 border-t border-slate-200">
          <button
            type="submit"
            disabled={savingConfig || generatingCorridor}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 hover:bg-slate-50 disabled:opacity-50 rounded-md transition-colors"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{savingConfig ? 'Saving Config...' : 'Save Road Configuration'}</span>
          </button>

          <button
            type="button"
            disabled={generatingCorridor || savingConfig || alignmentPoints.length < 2}
            onClick={() => void handleGenerateCorridor()}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-emerald-800 hover:bg-emerald-900 disabled:opacity-50 rounded-md transition-colors"
          >
            <Layers className="w-3.5 h-3.5" />
            <span>
              {generatingCorridor ? 'Generating Corridor...' : 'Generate Corridor Polygon'}
            </span>
          </button>
        </div>
      )}
    </form>
  );
}
