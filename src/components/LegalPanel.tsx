import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Gavel, Plus, Scale, ShieldAlert } from 'lucide-react';
import type {
  AcquisitionProject,
  LegalCaseRecord,
  ParcelRecord,
} from '../types';
import { useAuth } from '../context/AuthContext';
import {
  createLegalCase,
  listProjectLegalCases,
  updateLegalCase,
} from '../services';

interface LegalPanelProps {
  projects: AcquisitionProject[];
  selectedProjectId: string | null;
  onSelectProject: (projectId: string) => void;
  parcels: ParcelRecord[];
}

const DISPUTE_LABELS: Record<LegalCaseRecord['disputeType'], string> = {
  title_conflict: 'Title / Ownership Conflict',
  compensation_reference: 'Compensation Reference (Sec 64)',
  stay_petition: 'Writ / Stay Petition',
  boundary_litigation: 'Boundary / Encroachment Litigation',
};

export function LegalPanel({
  projects,
  selectedProjectId,
  onSelectProject,
  parcels,
}: LegalPanelProps) {
  const { userProfile, can } = useAuth();
  const selectedProject = projects.find((p) => p.id === selectedProjectId) || null;

  const [cases, setCases] = useState<LegalCaseRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [caseNumber, setCaseNumber] = useState('');
  const [courtName, setCourtName] = useState('High Court of Karnataka, Bengaluru');
  const [disputeType, setDisputeType] = useState<LegalCaseRecord['disputeType']>('title_conflict');
  const [parcelId, setParcelId] = useState('');
  const [stayOrderActive, setStayOrderActive] = useState(false);
  const [clearanceStatus, setClearanceStatus] =
    useState<LegalCaseRecord['clearanceStatus']>('pending_review');
  const [summary, setSummary] = useState('');
  const [legalNotes, setLegalNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const canCreateLegal = can('legal', 'create');
  const canUpdateLegal = can('legal', 'update') || can('legal', 'approve');

  const loadCases = useCallback(async (projectId: string | null) => {
    if (!projectId) {
      setCases([]);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const rows = await listProjectLegalCases(projectId);
      setCases(rows);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load legal case records.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCases(selectedProjectId);
  }, [selectedProjectId, loadCases]);

  async function handleCreateCase(e: FormEvent) {
    e.preventDefault();
    if (!selectedProject || !userProfile || !canCreateLegal) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      await createLegalCase(
        selectedProject.id,
        {
          parcelId: parcelId || undefined,
          caseNumber,
          courtName,
          disputeType,
          stayOrderActive,
          clearanceStatus,
          summary,
          legalNotes,
          isSyntheticDemo: selectedProject.isSyntheticDemo,
        },
        userProfile,
      );
      setCaseNumber('');
      setParcelId('');
      setSummary('');
      setLegalNotes('');
      setStayOrderActive(false);
      setShowForm(false);
      await loadCases(selectedProject.id);
      setNotice('Legal case / dispute registered and audited.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to register legal case.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDecision(
    legalCase: LegalCaseRecord,
    nextClearance: LegalCaseRecord['clearanceStatus'],
    nextStay: boolean,
  ) {
    if (!selectedProject || !userProfile || !canUpdateLegal) return;
    setError(null);
    try {
      await updateLegalCase(
        selectedProject.id,
        legalCase,
        {
          stayOrderActive: nextStay,
          clearanceStatus: nextClearance,
          legalNotes: `Legal determination recorded by ${userProfile.displayName} (${userProfile.role}).`,
        },
        userProfile,
      );
      await loadCases(selectedProject.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update legal clearance.');
    }
  }

  const activeStays = cases.filter((c) => c.stayOrderActive).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-lg font-semibold text-slate-900">
            Court Cases, Stay Orders &amp; Legal Clearance
          </h2>
          <p className="text-sm text-slate-600">
            Register litigation, record active court stay orders, review ownership conflicts, and issue legal clearances.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <select
            aria-label="Select Corridor Project"
            value={selectedProjectId || ''}
            onChange={(e) => onSelectProject(e.target.value)}
            className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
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

          {selectedProject && canCreateLegal && (
            <button
              type="button"
              onClick={() => setShowForm((v) => !v)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-emerald-800 hover:bg-emerald-900 rounded-md"
            >
              <Plus className="w-4 h-4" />
              <span>{showForm ? 'Cancel' : 'Register Court Case'}</span>
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="p-3 bg-rose-50 border border-rose-200 rounded-md text-sm text-rose-800">
          {error}
        </div>
      )}

      {notice && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-md text-sm text-emerald-800">
          {notice}
        </div>
      )}

      {activeStays > 0 && (
        <div className="p-4 bg-rose-50 border border-rose-200 rounded-lg flex items-center gap-3 text-xs text-rose-900">
          <ShieldAlert className="w-5 h-5 text-rose-700 shrink-0" />
          <span>
            <strong>{activeStays} active court stay order(s)</strong> recorded for this corridor. Affected
            parcels cannot progress to final possession until stay orders are vacated.
          </span>
        </div>
      )}

      {showForm && selectedProject && (
        <form
          onSubmit={(e) => void handleCreateCase(e)}
          className="bg-white border border-slate-200 rounded-lg p-6 space-y-4"
        >
          <h3 className="font-display text-base font-semibold text-slate-900">
            Register Legal Dispute / Stay Order for {selectedProject.projectCode}
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Case / Writ Number</label>
              <input
                type="text"
                required
                minLength={2}
                placeholder="WP-2026-4418 (Synthetic)"
                value={caseNumber}
                onChange={(e) => setCaseNumber(e.target.value)}
                className="w-full px-3 py-2 font-mono border border-slate-300 rounded-md text-sm"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Court / Tribunal</label>
              <input
                type="text"
                required
                minLength={2}
                value={courtName}
                onChange={(e) => setCourtName(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Dispute Category</label>
              <select
                value={disputeType}
                onChange={(e) => setDisputeType(e.target.value as LegalCaseRecord['disputeType'])}
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-md text-sm"
              >
                {Object.entries(DISPUTE_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Linked Parcel (Optional)</label>
              <select
                value={parcelId}
                onChange={(e) => setParcelId(e.target.value)}
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-md text-sm"
              >
                <option value="">Corridor-wide dispute</option>
                {parcels.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.surveyNumber} ({p.village})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Initial Clearance Status</label>
              <select
                value={stayOrderActive ? 'blocked_by_stay' : clearanceStatus}
                disabled={stayOrderActive}
                onChange={(e) =>
                  setClearanceStatus(e.target.value as LegalCaseRecord['clearanceStatus'])
                }
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-md text-sm"
              >
                <option value="pending_review">Pending Legal Review</option>
                <option value="cleared">Cleared</option>
                <option value="blocked_by_stay">Blocked by Stay Order</option>
              </select>
            </div>
            <div className="flex items-center pt-5">
              <label className="inline-flex items-center gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={stayOrderActive}
                  onChange={(e) => setStayOrderActive(e.target.checked)}
                  className="rounded border-slate-300 text-rose-700"
                />
                <span>Active Court Stay Order</span>
              </label>
            </div>
            <div className="md:col-span-3">
              <label className="block font-medium text-slate-700 mb-1">Legal Case Summary</label>
              <textarea
                rows={2}
                required
                minLength={5}
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                placeholder="Summarize dispute pleadings, interim order directions, and affected survey numbers..."
                className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
              />
            </div>
            <div className="md:col-span-3">
              <label className="block font-medium text-slate-700 mb-1">Legal Officer Remarks (Optional)</label>
              <input
                type="text"
                value={legalNotes}
                onChange={(e) => setLegalNotes(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
              />
            </div>
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-xs font-medium text-white bg-emerald-800 hover:bg-emerald-900 rounded-md"
            >
              {saving ? 'Saving...' : 'Save Legal Record'}
            </button>
          </div>
        </form>
      )}

      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center gap-2">
          <Scale className="w-4 h-4 text-emerald-800" />
          <h3 className="font-display text-base font-semibold text-slate-900">
            Litigation &amp; Legal Clearance Ledger ({cases.length})
          </h3>
        </div>

        {loading ? (
          <div className="p-5 space-y-3">
            <div className="h-10 bg-slate-100 rounded animate-pulse" />
          </div>
        ) : cases.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            No court cases or legal disputes registered for this corridor.
          </div>
        ) : (
          <div className="divide-y divide-slate-200">
            {cases.map((c) => (
              <div key={c.id} className="p-4 flex flex-wrap items-center justify-between gap-4 text-xs">
                <div className="space-y-1 max-w-2xl">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-semibold text-slate-900">{c.caseNumber}</span>
                    <span className="text-slate-600">{c.courtName}</span>
                    <span className="text-slate-500">· {DISPUTE_LABELS[c.disputeType]}</span>
                    {c.stayOrderActive && (
                      <span className="font-semibold text-rose-700">· STAY ORDER ACTIVE</span>
                    )}
                  </div>
                  <p className="text-slate-700">{c.summary}</p>
                  {c.legalNotes && <p className="text-slate-500 font-mono">{c.legalNotes}</p>}
                </div>

                <div className="flex items-center gap-2">
                  <span
                    className={`font-medium capitalize mr-2 ${
                      c.clearanceStatus === 'cleared'
                        ? 'text-emerald-700'
                        : c.clearanceStatus === 'blocked_by_stay'
                          ? 'text-rose-700'
                          : 'text-amber-700'
                    }`}
                  >
                    {c.clearanceStatus.replace(/_/g, ' ')}
                  </span>
                  {canUpdateLegal && c.clearanceStatus !== 'cleared' && (
                    <button
                      type="button"
                      onClick={() => void handleDecision(c, 'cleared', false)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-white bg-emerald-800 hover:bg-emerald-900 rounded"
                    >
                      <Gavel className="w-3 h-3" />
                      <span>Grant Legal Clearance</span>
                    </button>
                  )}
                  {canUpdateLegal && !c.stayOrderActive && (
                    <button
                      type="button"
                      onClick={() => void handleDecision(c, 'blocked_by_stay', true)}
                      className="px-2.5 py-1 text-xs font-medium text-rose-700 border border-rose-200 hover:bg-rose-50 rounded"
                    >
                      Record Stay
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
