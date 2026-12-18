import { useState, type FormEvent } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  Compass,
  MapPin,
  Sparkles,
} from 'lucide-react';
import {
  INTERSECTION_STATUS_LABELS,
  type AcquisitionProject,
  type IntersectionStatus,
  type KarnatakaDistrictInfo,
  type ParcelRecord,
} from '../types';
import { useAuth } from '../context/AuthContext';
import {
  dispatchProjectToMlModel,
  updateParcelStatus,
  verifyParcelFieldMeasurements,
} from '../services';
import { KarnatakaMap } from './KarnatakaMap';

interface ParcelsPanelProps {
  projects: AcquisitionProject[];
  districts: KarnatakaDistrictInfo[];
  selectedProjectId: string | null;
  onSelectProject: (projectId: string) => void;
  parcels: ParcelRecord[];
  loadingParcels: boolean;
  onParcelsChanged: () => Promise<void>;
  onNavigateToGis?: (tab?: 'corridor' | 'road_division' | 'synthetic_generator' | 'map') => void;
}

export function ParcelsPanel({
  projects,
  districts,
  selectedProjectId,
  onSelectProject,
  parcels,
  loadingParcels,
  onParcelsChanged,
  onNavigateToGis,
}: ParcelsPanelProps) {
  const { userProfile, can } = useAuth();

  const selectedProject = projects.find((p) => p.id === selectedProjectId) || null;

  const [error, setError] = useState<string | null>(null);
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  // Field verification & boundary mismatch editor
  const [verifyingParcel, setVerifyingParcel] = useState<ParcelRecord | null>(null);
  const [verifiedSqM, setVerifiedSqM] = useState('');
  const [mismatchFlag, setMismatchFlag] = useState(false);
  const [surveyNotes, setSurveyNotes] = useState('');
  const [verifyTargetStatus, setVerifyTargetStatus] =
    useState<IntersectionStatus>('field_verified');
  const [savingVerify, setSavingVerify] = useState(false);

  const canVerifySurvey = can('parcels', 'verify') || can('parcels', 'update');
  const canUpdateAcquisition = can('acquisition', 'update');

  function openSurveyVerifier(parcel: ParcelRecord) {
    setVerifyingParcel(parcel);
    setVerifiedSqM(String(parcel.verifiedMeasurementSqM ?? parcel.affectedAreaSqM));
    setMismatchFlag(Boolean(parcel.boundaryMismatchFlag));
    setSurveyNotes(parcel.surveyVerificationNotes || '');
    setVerifyTargetStatus(
      parcel.intersectionStatus === 'gis_candidate' ? 'field_verified' : parcel.intersectionStatus,
    );
    setError(null);
  }

  async function handleSubmitSurveyVerification(e: FormEvent) {
    e.preventDefault();
    if (!selectedProject || !userProfile || !verifyingParcel) return;
    setSavingVerify(true);
    setError(null);
    try {
      await verifyParcelFieldMeasurements(
        selectedProject.id,
        verifyingParcel,
        {
          verifiedMeasurementSqM: Number(verifiedSqM),
          boundaryMismatchFlag: mismatchFlag,
          surveyVerificationNotes: surveyNotes,
          intersectionStatus: verifyTargetStatus,
        },
        userProfile,
      );
      await dispatchProjectToMlModel(selectedProject.id, 'corridor_generate');
      await onParcelsChanged();
      setVerifyingParcel(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save field verification.');
    } finally {
      setSavingVerify(false);
    }
  }

  async function handleAdvanceStatus(parcel: ParcelRecord, nextStatus: IntersectionStatus) {
    if (!selectedProject || !userProfile) return;
    setUpdatingId(parcel.id);
    setError(null);
    try {
      await updateParcelStatus(
        selectedProject.id,
        parcel.id,
        parcel.affectedAreaSqM,
        nextStatus,
        userProfile,
        parcel.intersectionStatus,
      );
      await dispatchProjectToMlModel(selectedProject.id, 'corridor_generate');
      await onParcelsChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update parcel status.');
    } finally {
      setUpdatingId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-lg font-semibold text-slate-900">
            GIS Parcel Registry &amp; Field Verification
          </h2>
          <p className="text-sm text-slate-600">
            Inspect corridor-intersecting parcels, update field-verified measurements, and flag boundary
            mismatches. Spatial intersections remain candidates until field-verified and legally notified.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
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

          {onNavigateToGis && selectedProject && (
            <button
              type="button"
              onClick={() => onNavigateToGis('road_division')}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-emerald-800 hover:bg-emerald-900 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer shadow-xs"
            >
              <Compass className="w-4 h-4" />
              <span>Corridor Division in GIS</span>
            </button>
          )}
        </div>
      </div>

      <div className="bg-gradient-to-r from-emerald-50 via-teal-50 to-blue-50 border border-emerald-200 rounded-xl p-4 flex flex-col md:flex-row items-start md:items-center justify-between gap-4 shadow-xs">
        <div className="flex items-start gap-3">
          <div className="p-2.5 bg-emerald-700 text-white rounded-lg shadow-xs shrink-0 mt-0.5 md:mt-0">
            <Sparkles className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-bold text-slate-900">
                Automated Road Corridor Parcel Division
              </h3>
              <span className="px-2 py-0.5 text-[10px] font-semibold bg-emerald-100 text-emerald-800 rounded-full border border-emerald-300">
                Zero Manual Data Entry
              </span>
            </div>
            <p className="text-xs text-slate-600 mt-1 max-w-2xl leading-relaxed">
              Parcels are automatically divided along the road alignment from start to end with sequential parcel numbers (<span className="font-mono font-semibold text-emerald-800">PCL-001</span>, <span className="font-mono font-semibold text-emerald-800">PCL-002</span>, ...), precise polygon areas (m², ha, acres), and all 21 ML predictive features without manual data entry.
            </p>
          </div>
        </div>
        {onNavigateToGis && (
          <button
            type="button"
            onClick={() => onNavigateToGis('road_division')}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-emerald-800 hover:bg-emerald-900 rounded-lg shadow-xs transition-colors shrink-0 whitespace-nowrap cursor-pointer"
          >
            <Compass className="w-4 h-4" />
            <span>Open GIS Alignment &amp; Generator</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {error && (
        <div className="p-3 bg-rose-50 border border-rose-200 rounded-md text-sm text-rose-800 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {verifyingParcel && canVerifySurvey && selectedProject && (
        <form
          onSubmit={(e) => void handleSubmitSurveyVerification(e)}
          className="bg-white border border-emerald-200 rounded-lg p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200">
            <div>
              <h3 className="font-display text-base font-semibold text-slate-900">
                Field Survey Verification &amp; Boundary Check — Sy. {verifyingParcel.surveyNumber}
              </h3>
              <p className="text-xs text-slate-500">
                {verifyingParcel.village}, {verifyingParcel.taluk} · Total Recorded Area:{' '}
                <span className="font-mono">{verifyingParcel.totalAreaSqM.toLocaleString()} sq.m</span>
              </p>
            </div>
            <button
              type="button"
              onClick={() => setVerifyingParcel(null)}
              className="text-xs text-slate-500 hover:text-slate-800"
            >
              Close
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label htmlFor="pv-sqm" className="block text-xs font-medium text-slate-700 mb-1">
                Verified Affected Measurement (sq.m)
              </label>
              <input
                id="pv-sqm"
                type="number"
                min="0"
                max={verifyingParcel.totalAreaSqM}
                required
                value={verifiedSqM}
                onChange={(e) => setVerifiedSqM(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
              />
            </div>

            <div>
              <label htmlFor="pv-status" className="block text-xs font-medium text-slate-700 mb-1">
                Verification Outcome Status
              </label>
              <select
                id="pv-status"
                value={verifyTargetStatus}
                onChange={(e) => setVerifyTargetStatus(e.target.value as IntersectionStatus)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
              >
                <option value="field_verified">Field Survey Verified</option>
                <option value="gis_candidate">Hold as GIS Candidate (Mismatch / Re-Survey)</option>
              </select>
            </div>

            <div className="flex items-end pb-1">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-amber-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={mismatchFlag}
                  onChange={(e) => setMismatchFlag(e.target.checked)}
                  className="rounded border-slate-300 text-amber-700 focus:ring-amber-600"
                />
                <span>Flag Boundary / Village Map Mismatch</span>
              </label>
            </div>

            <div className="md:col-span-3">
              <label htmlFor="pv-notes" className="block text-xs font-medium text-slate-700 mb-1">
                Surveyor Field Observations &amp; Sketch Reference
              </label>
              <textarea
                id="pv-notes"
                rows={2}
                maxLength={400}
                placeholder="Note phodi/tippan alignment differences, encroached bounds, or joint measurement verification remarks..."
                value={surveyNotes}
                onChange={(e) => setSurveyNotes(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setVerifyingParcel(null)}
              className="px-3.5 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-md hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingVerify}
              className="px-4 py-2 text-xs font-medium text-white bg-emerald-800 hover:bg-emerald-900 disabled:opacity-60 rounded-md"
            >
              {savingVerify ? 'Saving Field Record...' : 'Save Field Verification'}
            </button>
          </div>
        </form>
      )}

      <KarnatakaMap
        projects={projects}
        parcels={parcels}
        districts={districts}
        selectedProjectId={selectedProjectId}
        onSelectProject={onSelectProject}
        heightClass="h-[360px]"
      />

      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        {loadingParcels ? (
          <div className="p-6 space-y-3">
            <div className="h-10 bg-slate-100 rounded animate-pulse" />
            <div className="h-10 bg-slate-100 rounded animate-pulse" />
          </div>
        ) : !selectedProject ? (
          <div className="p-8 text-center text-sm text-slate-500">
            Select or create a corridor project to view parcel records.
          </div>
        ) : parcels.length === 0 ? (
          <div className="p-8 text-center space-y-3">
            <div className="inline-flex p-3 bg-emerald-50 text-emerald-700 rounded-full border border-emerald-200">
              <MapPin className="w-6 h-6" />
            </div>
            <p className="text-sm font-medium text-slate-900">
              No land parcels recorded for {selectedProject.projectCode}
            </p>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Parcels are generated automatically from the road corridor geometry from start to end without manual form entry.
            </p>
            {onNavigateToGis && (
              <button
                type="button"
                onClick={() => onNavigateToGis('road_division')}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-emerald-800 hover:bg-emerald-900 rounded-md shadow-xs transition-colors cursor-pointer"
              >
                <Compass className="w-4 h-4" />
                <span>Generate Corridor Parcels in GIS</span>
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                  <th className="py-3 px-4">Parcel / Survey No.</th>
                  <th className="py-3 px-4">Village / Taluk / District</th>
                  <th className="py-3 px-4">Land Type</th>
                  <th className="py-3 px-4 text-right">Affected / Total Area</th>
                  <th className="py-3 px-4">Verification &amp; Survey Flags</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {parcels.map((parcel) => {
                  const pct =
                    parcel.totalAreaSqM > 0
                      ? ((parcel.affectedAreaSqM / parcel.totalAreaSqM) * 100).toFixed(1)
                      : '0.0';
                  const ha = parcel.areaHectares ?? (parcel.affectedAreaSqM / 10000);
                  const acres = parcel.areaAcres ?? (parcel.affectedAreaSqM / 4046.8564224);
                  return (
                    <tr key={parcel.id} className="hover:bg-slate-50">
                      <td className="py-3 px-4 font-mono text-xs font-semibold text-slate-900">
                        {parcel.parcelNumber ? (
                          <div className="inline-block px-2 py-0.5 rounded text-[11px] font-mono font-bold bg-blue-50 text-blue-700 border border-blue-200 mb-1">
                            {parcel.parcelNumber}
                          </div>
                        ) : null}
                        <div>{parcel.surveyNumber}</div>
                        {parcel.isSyntheticDemo && (
                          <div className="font-sans font-normal text-amber-700 mt-0.5">Synthetic</div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-700">
                        <div className="font-medium text-slate-900">{parcel.village}</div>
                        <div className="text-slate-500">
                          {parcel.taluk} · {parcel.district}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs capitalize text-slate-700">{parcel.landType}</td>
                      <td className="py-3 px-4 text-right font-mono text-xs text-slate-900 tabular-nums">
                        <div>
                          {parcel.affectedAreaSqM.toLocaleString()} / {parcel.totalAreaSqM.toLocaleString()} sq.m{' '}
                          <span className="text-slate-500">({pct}%)</span>
                        </div>
                        <div className="text-[11px] text-slate-500 font-sans mt-0.5">
                          {ha.toFixed(2)} ha · {acres.toFixed(2)} acres
                        </div>
                        {parcel.verifiedMeasurementSqM !== undefined && (
                          <div className="text-emerald-800 font-sans text-[11px] mt-0.5">
                            Field verified: {parcel.verifiedMeasurementSqM.toLocaleString()} sq.m
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-xs space-y-1">
                        <div
                          className={`font-medium ${
                            parcel.intersectionStatus === 'acquired'
                              ? 'text-emerald-700'
                              : parcel.intersectionStatus === 'legally_notified'
                                ? 'text-sky-700'
                                : parcel.intersectionStatus === 'field_verified'
                                  ? 'text-amber-700'
                                  : 'text-slate-700'
                          }`}
                        >
                          {INTERSECTION_STATUS_LABELS[parcel.intersectionStatus]}
                        </div>
                        {parcel.boundaryMismatchFlag && (
                          <div className="inline-flex items-center gap-1 text-rose-700 font-medium">
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                            <span>Boundary mismatch flagged</span>
                          </div>
                        )}
                        {parcel.surveyVerificationNotes && (
                          <div className="text-slate-500 max-w-xs truncate">
                            {parcel.surveyVerificationNotes}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex flex-wrap items-center justify-end gap-2">
                          {canVerifySurvey && parcel.intersectionStatus !== 'acquired' && (
                            <button
                              type="button"
                              onClick={() => openSurveyVerifier(parcel)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-emerald-800 border border-emerald-200 hover:bg-emerald-50 rounded whitespace-nowrap shrink-0"
                            >
                              <ClipboardCheck className="w-3.5 h-3.5" />
                              <span>Field Check</span>
                            </button>
                          )}
                          {canVerifySurvey && parcel.intersectionStatus === 'gis_candidate' && (
                            <button
                              type="button"
                              disabled={updatingId === parcel.id}
                              onClick={() => void handleAdvanceStatus(parcel, 'field_verified')}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-white bg-emerald-800 hover:bg-emerald-900 rounded whitespace-nowrap shrink-0"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>Mark Verified</span>
                            </button>
                          )}
                          {canUpdateAcquisition && parcel.intersectionStatus === 'field_verified' && (
                            <button
                              type="button"
                              disabled={updatingId === parcel.id}
                              onClick={() => void handleAdvanceStatus(parcel, 'legally_notified')}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-sky-800 border border-sky-200 hover:bg-sky-50 rounded whitespace-nowrap shrink-0"
                            >
                              <span>Mark Legally Notified</span>
                            </button>
                          )}
                          {parcel.intersectionStatus === 'legally_notified' && (
                            <span className="text-xs text-slate-400">Awaiting Award</span>
                          )}
                          {parcel.intersectionStatus === 'acquired' && (
                            <span className="text-xs text-emerald-700 font-medium">Completed</span>
                          )}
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
