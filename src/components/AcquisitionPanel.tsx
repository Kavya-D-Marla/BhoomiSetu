import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Check, CheckCircle2, Mail, MessageSquareWarning, Send, ShieldCheck } from 'lucide-react';
import {
  STAGE_LABELS,
  type AcquisitionProject,
  type AcquisitionStage,
  type CommunicationRecord,
  type ObjectionRecord,
  type ParcelRecord,
  type RiskLevel,
} from '../types';
import { useAuth } from '../context/AuthContext';
import {
  approveSendCommunication,
  createCommunication,
  createObjection,
  listProjectCommunications,
  listProjectObjections,
  updateObjectionStatus,
  updateProjectAcquisitionStage,
} from '../services';

interface AcquisitionPanelProps {
  projects: AcquisitionProject[];
  selectedProjectId: string | null;
  onSelectProject: (projectId: string) => void;
  parcels: ParcelRecord[];
  onProjectsChanged: () => Promise<void>;
}

const OBJECTION_CATEGORY_LABELS: Record<ObjectionRecord['objectionCategory'], string> = {
  boundary: 'Survey Boundary Dispute',
  valuation: 'Land Valuation / Guidance Value',
  ownership: 'Ownership / Title Heirship',
  environmental: 'Environmental / Tree Compensation',
  statutory_sec15: 'Statutory Hearing Objection (Sec 15)',
};

const CHANNEL_LABELS: Record<CommunicationRecord['channel'], string> = {
  registered_post: 'Registered Post (RPAD)',
  gram_sabha_notice: 'Gram Sabha Public Notice',
  sms_advisory: 'SMS Advisory',
  email: 'Official Email Notice',
};

export function AcquisitionPanel({
  projects,
  selectedProjectId,
  onSelectProject,
  parcels,
  onProjectsChanged,
}: AcquisitionPanelProps) {
  const { userProfile, can } = useAuth();
  const selectedProject = projects.find((p) => p.id === selectedProjectId) || null;

  const [objections, setObjections] = useState<ObjectionRecord[]>([]);
  const [communications, setCommunications] = useState<CommunicationRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Stage progression state
  const [nextStage, setNextStage] = useState<AcquisitionStage>('planning');
  const [nextRisk, setNextRisk] = useState<RiskLevel>('medium');
  const [savingStage, setSavingStage] = useState(false);

  // Objection form
  const [showObjForm, setShowObjForm] = useState(false);
  const [objLandowner, setObjLandowner] = useState('');
  const [objParcelId, setObjParcelId] = useState('');
  const [objCategory, setObjCategory] = useState<ObjectionRecord['objectionCategory']>('boundary');
  const [objSummary, setObjSummary] = useState('');
  const [savingObj, setSavingObj] = useState(false);

  // Communication form
  const [showCommForm, setShowCommForm] = useState(false);
  const [commRecipient, setCommRecipient] = useState('');
  const [commParcelId, setCommParcelId] = useState('');
  const [commChannel, setCommChannel] = useState<CommunicationRecord['channel']>('registered_post');
  const [commSubject, setCommSubject] = useState('');
  const [commBody, setCommBody] = useState('');
  const [savingComm, setSavingComm] = useState(false);
  const [sendingCommId, setSendingCommId] = useState<string | null>(null);

  const canCreateAcq = can('acquisition', 'create');
  const canUpdateAcq = can('acquisition', 'update');
  const canApproveAcq = can('acquisition', 'approve');
  const canSendComms = can('acquisition', 'sendNotifications');

  const loadData = useCallback(async (projectId: string | null) => {
    if (!projectId) {
      setObjections([]);
      setCommunications([]);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [objRows, commRows] = await Promise.all([
        listProjectObjections(projectId),
        listProjectCommunications(projectId),
      ]);
      setObjections(objRows);
      setCommunications(commRows);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load acquisition workflow records.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData(selectedProjectId);
  }, [selectedProjectId, loadData]);

  useEffect(() => {
    if (selectedProject) {
      setNextStage(selectedProject.acquisitionStage);
      setNextRisk(selectedProject.riskLevel);
    }
  }, [selectedProject]);

  async function handleUpdateStage(e: FormEvent) {
    e.preventDefault();
    if (!selectedProject || !userProfile || !canUpdateAcq) return;
    setSavingStage(true);
    setError(null);
    setNotice(null);
    try {
      await updateProjectAcquisitionStage(selectedProject, nextStage, nextRisk, userProfile);
      await onProjectsChanged();
      setNotice(`Updated acquisition stage to ${STAGE_LABELS[nextStage]}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update acquisition stage.');
    } finally {
      setSavingStage(false);
    }
  }

  async function handleCreateObjection(e: FormEvent) {
    e.preventDefault();
    if (!selectedProject || !userProfile || !canCreateAcq) return;
    setSavingObj(true);
    setError(null);
    setNotice(null);
    try {
      await createObjection(
        selectedProject.id,
        {
          parcelId: objParcelId || undefined,
          landownerName: objLandowner,
          objectionCategory: objCategory,
          summary: objSummary,
          isSyntheticDemo: selectedProject.isSyntheticDemo,
        },
        userProfile,
      );
      setObjLandowner('');
      setObjParcelId('');
      setObjSummary('');
      setShowObjForm(false);
      await loadData(selectedProject.id);
      setNotice('Recorded landowner objection and logged audit trail.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to record objection.');
    } finally {
      setSavingObj(false);
    }
  }

  async function handleResolveObjection(
    obj: ObjectionRecord,
    status: ObjectionRecord['status'],
  ) {
    if (!selectedProject || !userProfile || (!canApproveAcq && !canUpdateAcq)) return;
    setError(null);
    try {
      await updateObjectionStatus(
        selectedProject.id,
        obj,
        status,
        `Reviewed by ${userProfile.displayName} (${userProfile.role})`,
        userProfile,
      );
      await loadData(selectedProject.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update objection status.');
    }
  }

  async function handleCreateCommunication(e: FormEvent) {
    e.preventDefault();
    if (!selectedProject || !userProfile || !canCreateAcq) return;
    setSavingComm(true);
    setError(null);
    setNotice(null);
    try {
      await createCommunication(
        selectedProject.id,
        {
          parcelId: commParcelId || undefined,
          recipientName: commRecipient,
          channel: commChannel,
          subject: commSubject,
          messageBody: commBody,
          isSyntheticDemo: selectedProject.isSyntheticDemo,
        },
        userProfile,
      );
      setCommRecipient('');
      setCommParcelId('');
      setCommSubject('');
      setCommBody('');
      setShowCommForm(false);
      await loadData(selectedProject.id);
      setNotice('Communication draft saved. Human officer approval is required before dispatch.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create communication draft.');
    } finally {
      setSavingComm(false);
    }
  }

  async function handleApproveAndSend(comm: CommunicationRecord) {
    if (!selectedProject || !userProfile || !canSendComms) return;
    setSendingCommId(comm.id);
    setError(null);
    setNotice(null);
    try {
      await approveSendCommunication(selectedProject.id, comm, userProfile);
      await loadData(selectedProject.id);
      setNotice(`Official notice to ${comm.recipientName} approved and marked sent (Demo Mode).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to authorize notice dispatch.');
    } finally {
      setSendingCommId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-lg font-semibold text-slate-900">
            Acquisition Stages, Landowner Objections &amp; Official Communications
          </h2>
          <p className="text-sm text-slate-600">
            Track statutory land acquisition stages, resolve landowner objections, and enforce human-approved notices.
          </p>
        </div>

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

      {selectedProject && (
        <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h3 className="font-display text-base font-semibold text-slate-900">
                Statutory Acquisition Stage Progression — {selectedProject.projectCode}
              </h3>
              <p className="text-xs text-slate-500">
                Current Stage: <strong className="text-slate-800">{STAGE_LABELS[selectedProject.acquisitionStage]}</strong> ·
                Possession parcels acquired:{' '}
                <span className="font-mono font-semibold">
                  {parcels.filter((p) => p.intersectionStatus === 'acquired').length} / {parcels.length}
                </span>
              </p>
            </div>

            {canUpdateAcq && (
              <form onSubmit={(e) => void handleUpdateStage(e)} className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Acquisition Stage"
                  value={nextStage}
                  onChange={(e) => setNextStage(e.target.value as AcquisitionStage)}
                  className="px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
                >
                  {Object.entries(STAGE_LABELS).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Corridor Risk Level"
                  value={nextRisk}
                  onChange={(e) => setNextRisk(e.target.value as RiskLevel)}
                  className="px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
                >
                  <option value="low">Low Risk</option>
                  <option value="medium">Medium Risk</option>
                  <option value="high">High Risk</option>
                  <option value="critical">Critical Risk</option>
                </select>
                <button
                  type="submit"
                  disabled={savingStage}
                  className="px-3.5 py-1.5 text-xs font-medium text-white bg-emerald-800 hover:bg-emerald-900 disabled:opacity-50 rounded-md"
                >
                  {savingStage ? 'Updating...' : 'Update Stage'}
                </button>
              </form>
            )}
          </div>
        </section>
      )}

      {/* Objections Section */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <MessageSquareWarning className="w-4 h-4 text-emerald-800" />
            <h3 className="font-display text-base font-semibold text-slate-900">
              Landowner Objections ({objections.length})
            </h3>
          </div>
          {selectedProject && canCreateAcq && (
            <button
              type="button"
              onClick={() => setShowObjForm((v) => !v)}
              className="px-3 py-1.5 text-xs font-medium text-white bg-emerald-800 hover:bg-emerald-900 rounded-md"
            >
              {showObjForm ? 'Cancel' : 'Record Objection'}
            </button>
          )}
        </div>

        {showObjForm && selectedProject && (
          <form onSubmit={(e) => void handleCreateObjection(e)} className="p-5 bg-slate-50 border-b border-slate-200 space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Landowner / Claimant Name</label>
                <input
                  type="text"
                  required
                  minLength={2}
                  value={objLandowner}
                  onChange={(e) => setObjLandowner(e.target.value)}
                  placeholder="e.g. Basavaraju K (Synthetic)"
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Objection Category</label>
                <select
                  value={objCategory}
                  onChange={(e) => setObjCategory(e.target.value as ObjectionRecord['objectionCategory'])}
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-md"
                >
                  {Object.entries(OBJECTION_CATEGORY_LABELS).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Linked Survey Parcel (Optional)</label>
                <select
                  value={objParcelId}
                  onChange={(e) => setObjParcelId(e.target.value)}
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-md"
                >
                  <option value="">Corridor-wide objection</option>
                  {parcels.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.surveyNumber} ({p.village})
                    </option>
                  ))}
                </select>
              </div>
              <div className="md:col-span-3">
                <label className="block font-medium text-slate-700 mb-1">Objection Summary</label>
                <textarea
                  rows={2}
                  required
                  minLength={5}
                  value={objSummary}
                  onChange={(e) => setObjSummary(e.target.value)}
                  placeholder="Describe claimant objection grounds and requested verification..."
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-md"
                />
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={savingObj}
                className="px-4 py-1.5 text-xs font-medium text-white bg-emerald-800 hover:bg-emerald-900 rounded-md"
              >
                {savingObj ? 'Saving...' : 'Save Objection'}
              </button>
            </div>
          </form>
        )}

        {loading ? (
          <div className="p-5 space-y-3">
            <div className="h-10 bg-slate-100 rounded animate-pulse" />
          </div>
        ) : objections.length === 0 ? (
          <div className="p-6 text-xs text-slate-500">
            No landowner objections recorded for this corridor.
          </div>
        ) : (
          <div className="divide-y divide-slate-200">
            {objections.map((obj) => (
              <div key={obj.id} className="p-4 flex flex-wrap items-center justify-between gap-4 text-xs">
                <div className="space-y-1 max-w-2xl">
                  <div className="font-medium text-slate-900">
                    {obj.landownerName} ·{' '}
                    <span className="text-slate-600 font-normal">
                      {OBJECTION_CATEGORY_LABELS[obj.objectionCategory]}
                    </span>
                  </div>
                  <p className="text-slate-700">{obj.summary}</p>
                  {obj.resolutionNotes && (
                    <p className="text-slate-500 font-mono">Note: {obj.resolutionNotes}</p>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <span
                    className={`font-medium capitalize mr-2 ${
                      obj.status === 'resolved'
                        ? 'text-emerald-700'
                        : obj.status === 'rejected'
                          ? 'text-rose-700'
                          : 'text-amber-700'
                    }`}
                  >
                    {obj.status.replace('_', ' ')}
                  </span>
                  {(canApproveAcq || canUpdateAcq) &&
                    (obj.status === 'open' || obj.status === 'under_review') && (
                      <>
                        <button
                          type="button"
                          onClick={() => void handleResolveObjection(obj, 'resolved')}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-white bg-emerald-800 hover:bg-emerald-900 rounded"
                        >
                          <Check className="w-3 h-3" />
                          <span>Resolve</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleResolveObjection(obj, 'rejected')}
                          className="px-2.5 py-1 text-xs font-medium text-rose-700 border border-rose-200 hover:bg-rose-50 rounded"
                        >
                          Reject
                        </button>
                      </>
                    )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Official Landowner Communications */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Mail className="w-4 h-4 text-emerald-800" />
            <div>
              <h3 className="font-display text-base font-semibold text-slate-900">
                Official Landowner Communications ({communications.length})
              </h3>
              <p className="text-xs text-slate-500">
                Draft notices require explicit authorized officer approval before transmission.
              </p>
            </div>
          </div>
          {selectedProject && canCreateAcq && (
            <button
              type="button"
              onClick={() => setShowCommForm((v) => !v)}
              className="px-3 py-1.5 text-xs font-medium text-white bg-emerald-800 hover:bg-emerald-900 rounded-md"
            >
              {showCommForm ? 'Cancel' : 'Draft Official Notice'}
            </button>
          )}
        </div>

        {showCommForm && selectedProject && (
          <form onSubmit={(e) => void handleCreateCommunication(e)} className="p-5 bg-slate-50 border-b border-slate-200 space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Recipient Name</label>
                <input
                  type="text"
                  required
                  minLength={2}
                  value={commRecipient}
                  onChange={(e) => setCommRecipient(e.target.value)}
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Dispatch Channel</label>
                <select
                  value={commChannel}
                  onChange={(e) => setCommChannel(e.target.value as CommunicationRecord['channel'])}
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-md"
                >
                  {Object.entries(CHANNEL_LABELS).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Linked Parcel (Optional)</label>
                <select
                  value={commParcelId}
                  onChange={(e) => setCommParcelId(e.target.value)}
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-md"
                >
                  <option value="">General notice</option>
                  {parcels.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.surveyNumber} ({p.village})
                    </option>
                  ))}
                </select>
              </div>
              <div className="md:col-span-3">
                <label className="block font-medium text-slate-700 mb-1">Subject</label>
                <input
                  type="text"
                  required
                  minLength={3}
                  value={commSubject}
                  onChange={(e) => setCommSubject(e.target.value)}
                  placeholder="Section 11(1) Joint Survey Measurement Intimation"
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-md"
                />
              </div>
              <div className="md:col-span-3">
                <label className="block font-medium text-slate-700 mb-1">Official Notice Text</label>
                <textarea
                  rows={3}
                  required
                  minLength={5}
                  value={commBody}
                  onChange={(e) => setCommBody(e.target.value)}
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-md"
                />
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={savingComm}
                className="px-4 py-1.5 text-xs font-medium text-white bg-emerald-800 hover:bg-emerald-900 rounded-md"
              >
                {savingComm ? 'Saving Draft...' : 'Save Draft (Pending Approval)'}
              </button>
            </div>
          </form>
        )}

        {communications.length === 0 ? (
          <div className="p-6 text-xs text-slate-500">
            No landowner notices prepared for this corridor yet.
          </div>
        ) : (
          <div className="divide-y divide-slate-200">
            {communications.map((comm) => (
              <div key={comm.id} className="p-4 flex flex-wrap items-center justify-between gap-4 text-xs">
                <div className="space-y-1 max-w-2xl">
                  <div className="font-medium text-slate-900">
                    {comm.subject}{' '}
                    <span className="text-slate-500 font-normal">
                      · To: {comm.recipientName} ({CHANNEL_LABELS[comm.channel]})
                    </span>
                  </div>
                  <p className="text-slate-600">{comm.messageBody}</p>
                </div>

                <div>
                  {comm.status === 'approved_sent' ? (
                    <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Approved &amp; Sent</span>
                    </span>
                  ) : canSendComms ? (
                    <button
                      type="button"
                      disabled={sendingCommId === comm.id}
                      onClick={() => void handleApproveAndSend(comm)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-emerald-800 hover:bg-emerald-900 disabled:opacity-50 rounded"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>{sendingCommId === comm.id ? 'Authorizing...' : 'Approve & Send'}</span>
                    </button>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-amber-700 font-medium">
                      <ShieldCheck className="w-3.5 h-3.5" />
                      <span>Draft (Awaiting Authorized Officer)</span>
                    </span>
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
