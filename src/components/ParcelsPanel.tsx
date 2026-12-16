import { useState, type FormEvent } from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, ClipboardCheck, Plus } from 'lucide-react';
import {
  INTERSECTION_STATUS_LABELS,
  type AcquisitionProject,
  type IntersectionStatus,
  type KarnatakaDistrictInfo,
  type LandType,
  type ParcelRecord,
} from '../types';
import { useAuth } from '../context/AuthContext';
import {
  createParcel,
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
}

export function ParcelsPanel({
  projects,
  districts,
  selectedProjectId,
  onSelectProject,
  parcels,
  loadingParcels,
  onParcelsChanged,
}: ParcelsPanelProps) {
  const { userProfile, can } = useAuth();
  const [showAddForm, setShowAddForm] = useState(false);

  const selectedProject = projects.find((p) => p.id === selectedProjectId) || null;
  const defaultDist = districts.find(
    (d) => d.name.toLowerCase() === selectedProject?.primaryDistrict.toLowerCase(),
  );

  const [surveyNumber, setSurveyNumber] = useState('');
  const [village, setVillage] = useState('');
  const [taluk, setTaluk] = useState('');
  const [district, setDistrict] = useState(selectedProject?.primaryDistrict || 'Mandya');
  const [landType, setLandType] = useState<LandType>('agricultural');
  const [totalAreaSqM, setTotalAreaSqM] = useState('4500');
  const [affectedAreaSqM, setAffectedAreaSqM] = useState('1250');
  const [lat, setLat] = useState(String(defaultDist?.centerLat ?? 12.5218));
  const [lng, setLng] = useState(String(defaultDist?.centerLng ?? 76.8951));
  const [saving, setSaving] = useState(false);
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

  const canAddParcel = can('parcels', 'create');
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

  async function handleAddParcel(e: FormEvent) {
    e.preventDefault();
    if (!selectedProject || !userProfile) return;
    setSaving(true);
    setError(null);
    try {
      await createParcel(
        selectedProject.id,
        {
          surveyNumber,
          village,
          taluk,
          district,
          landType,
          totalAreaSqM: Number(totalAreaSqM),
          affectedAreaSqM: Number(affectedAreaSqM),
          intersectionStatus: 'gis_candidate',
          lat: Number(lat),
          lng: Number(lng),
          isSyntheticDemo: selectedProject.isSyntheticDemo,
        },
        userProfile,
      );
      await onParcelsChanged();
      setShowAddForm(false);
      setSurveyNumber('');
      setVillage('');
      setTaluk('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save land parcel.');
    } finally {
      setSaving(false);
    }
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

          {canAddParcel && selectedProject && (
            <button
              type="button"
              onClick={() => setShowAddForm((v) => !v)}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-emerald-800 hover:bg-emerald-900 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>{showAddForm ? 'Cancel' : 'Add Candidate Parcel'}</span>
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="p-3 bg-rose-50 border border-rose-200 rounded-md text-sm text-rose-800 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {showAddForm && canAddParcel && selectedProject && (
        <form
          onSubmit={(e) => void handleAddParcel(e)}
          className="bg-white border border-slate-200 rounded-lg p-6 space-y-4"
        >
          <h3 className="font-display text-base font-semibold text-slate-900">
            Record GIS Candidate Parcel for {selectedProject.projectCode}
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label htmlFor="p-survey" className="block text-xs font-medium text-slate-700 mb-1">
                Survey Number
              </label>
              <input
                id="p-survey"
                type="text"
                required
                placeholder="SYN-112/4"
                value={surveyNumber}
                onChange={(e) => setSurveyNumber(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label htmlFor="p-village" className="block text-xs font-medium text-slate-700 mb-1">
                Village
              </label>
              <input
                id="p-village"
                type="text"
                required
                value={village}
                onChange={(e) => setVillage(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label htmlFor="p-taluk" className="block text-xs font-medium text-slate-700 mb-1">
                Taluk
              </label>
              <input
                id="p-taluk"
                type="text"
                required
                value={taluk}
                onChange={(e) => setTaluk(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label htmlFor="p-district" className="block text-xs font-medium text-slate-700 mb-1">
                District
              </label>
              <input
                id="p-district"
                type="text"
                required
                value={district}
                onChange={(e) => setDistrict(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label htmlFor="p-land" className="block text-xs font-medium text-slate-700 mb-1">
                Land Classification
              </label>
              <select
                id="p-land"
                value={landType}
                onChange={(e) => setLandType(e.target.value as LandType)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
              >
                <option value="agricultural">Agricultural</option>
                <option value="residential">Residential</option>
                <option value="commercial">Commercial</option>
                <option value="forest">Forest</option>
                <option value="government">Government</option>
              </select>
            </div>
            <div>
              <label htmlFor="p-tot" className="block text-xs font-medium text-slate-700 mb-1">
                Total Area (sq.m)
              </label>
              <input
                id="p-tot"
                type="number"
                min="1"
                required
                value={totalAreaSqM}
                onChange={(e) => setTotalAreaSqM(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label htmlFor="p-aff" className="block text-xs font-medium text-slate-700 mb-1">
                Affected Area (sq.m)
              </label>
              <input
                id="p-aff"
                type="number"
                min="0"
                required
                value={affectedAreaSqM}
                onChange={(e) => setAffectedAreaSqM(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="p-lat" className="block text-xs font-medium text-slate-700 mb-1">
                  Lat (11–19)
                </label>
                <input
                  id="p-lat"
                  type="number"
                  step="0.0001"
                  min="11"
                  max="19"
                  required
                  value={lat}
                  onChange={(e) => setLat(e.target.value)}
                  className="w-full px-2 py-2 text-sm font-mono border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label htmlFor="p-lng" className="block text-xs font-medium text-slate-700 mb-1">
                  Lng (73–79)
                </label>
                <input
                  id="p-lng"
                  type="number"
                  step="0.0001"
                  min="73"
                  max="79"
                  required
                  value={lng}
                  onChange={(e) => setLng(e.target.value)}
                  className="w-full px-2 py-2 text-sm font-mono border border-slate-300 rounded-md"
                />
              </div>
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-sm font-medium text-white bg-emerald-800 hover:bg-emerald-900 disabled:opacity-60 rounded-md"
            >
              {saving ? 'Recording...' : 'Save GIS Candidate Parcel'}
            </button>
          </div>
        </form>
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
          <div className="p-8 text-center space-y-2">
            <p className="text-sm font-medium text-slate-900">
              No land parcels recorded for {selectedProject.projectCode}
            </p>
            <p className="text-xs text-slate-500">
              Add GIS candidate parcels to track affected area and field verification.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                  <th className="py-3 px-4">Survey No.</th>
                  <th className="py-3 px-4">Village / Taluk / District</th>
                  <th className="py-3 px-4">Land Type</th>
                  <th className="py-3 px-4 text-right">Affected / Total (sq.m)</th>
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
                  return (
                    <tr key={parcel.id} className="hover:bg-slate-50">
                      <td className="py-3 px-4 font-mono text-xs font-semibold text-slate-900">
                        {parcel.surveyNumber}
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
                        {parcel.affectedAreaSqM.toLocaleString()} / {parcel.totalAreaSqM.toLocaleString()}{' '}
                        <span className="text-slate-500">({pct}%)</span>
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
