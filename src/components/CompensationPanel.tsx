import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Check, Download, IndianRupee, Plus } from 'lucide-react';
import type {
  AcquisitionProject,
  CompensationRecord,
  ParcelRecord,
} from '../types';
import { useAuth } from '../context/AuthContext';
import {
  authorizeLocalReportExport,
  createCompensationRecord,
  listProjectCompensation,
  updateCompensationStatus,
} from '../services';

interface CompensationPanelProps {
  projects: AcquisitionProject[];
  selectedProjectId: string | null;
  onSelectProject: (projectId: string) => void;
  parcels: ParcelRecord[];
}

function triggerCsvDownload(filename: string, content: string) {
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function CompensationPanel({
  projects,
  selectedProjectId,
  onSelectProject,
  parcels,
}: CompensationPanelProps) {
  const { userProfile, permissions, can } = useAuth();
  const selectedProject = projects.find((p) => p.id === selectedProjectId) || null;

  const [records, setRecords] = useState<CompensationRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Assessment form state
  const [selectedParcelId, setSelectedParcelId] = useState('');
  const [surveyNumber, setSurveyNumber] = useState('');
  const [verifiedAreaSqM, setVerifiedAreaSqM] = useState('1250');
  const [guidanceValuePerSqM, setGuidanceValuePerSqM] = useState('1800');
  const [multiplier, setMultiplier] = useState('1.5');
  const [saving, setSaving] = useState(false);

  const canCreateComp = can('compensation', 'create');
  const canApproveComp = can('compensation', 'approve');
  const canUpdateComp = can('compensation', 'update');
  const canExportComp = can('compensation', 'export');

  const loadRecords = useCallback(async (projectId: string | null) => {
    if (!projectId) {
      setRecords([]);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const rows = await listProjectCompensation(projectId);
      setRecords(rows);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load compensation ledger.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadRecords(selectedProjectId);
  }, [selectedProjectId, loadRecords]);

  function handleParcelPick(parcelId: string) {
    setSelectedParcelId(parcelId);
    const matched = parcels.find((p) => p.id === parcelId);
    if (matched) {
      setSurveyNumber(matched.surveyNumber);
      setVerifiedAreaSqM(String(matched.verifiedMeasurementSqM ?? matched.affectedAreaSqM));
    }
  }

  const areaNum = Math.max(0, Number(verifiedAreaSqM) || 0);
  const rateNum = Math.max(0, Number(guidanceValuePerSqM) || 0);
  const multNum = Math.max(1, Number(multiplier) || 1);
  const assessedAmountInr = Math.round(areaNum * rateNum * multNum);
  const solatiumAndInterestInr = Math.round(assessedAmountInr * 1.0); // 100% statutory solatium under RFCTLARR 2013
  const totalAwardInr = assessedAmountInr + solatiumAndInterestInr;

  async function handleCreateRecord(e: FormEvent) {
    e.preventDefault();
    if (!selectedProject || !userProfile || !canCreateComp) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      await createCompensationRecord(
        selectedProject.id,
        {
          parcelId: selectedParcelId || undefined,
          surveyNumber,
          verifiedAreaSqM: areaNum,
          guidanceValuePerSqM: rateNum,
          assessedAmountInr,
          solatiumAndInterestInr,
          totalAwardInr,
          paymentStatus: 'pending_approval',
          isSyntheticDemo: selectedProject.isSyntheticDemo,
        },
        userProfile,
      );
      setSurveyNumber('');
      setSelectedParcelId('');
      setShowForm(false);
      await loadRecords(selectedProject.id);
      setNotice('Compensation assessment recorded and queued for payment approval.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to record compensation assessment.');
    } finally {
      setSaving(false);
    }
  }

  async function handlePaymentAction(
    rec: CompensationRecord,
    nextStatus: CompensationRecord['paymentStatus'],
  ) {
    if (!selectedProject || !userProfile || (!canApproveComp && !canUpdateComp)) return;
    setError(null);
    try {
      await updateCompensationStatus(
        selectedProject.id,
        rec,
        nextStatus,
        nextStatus === 'disputed'
          ? `Flagged as compensation dispute by ${userProfile.displayName}`
          : '',
        userProfile,
      );
      await loadRecords(selectedProject.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update compensation payment status.');
    }
  }

  async function handleExportFinancialReport() {
    if (!userProfile || !permissions || !selectedProject || !canExportComp) return;
    setError(null);
    try {
      const authRes = await authorizeLocalReportExport(userProfile, 'compensation', permissions);
      const header = [
        'ProjectCode',
        'SurveyNumber',
        'VerifiedAreaSqM',
        'GuidanceRateINR',
        'AssessedBaseINR',
        'SolatiumINR',
        'TotalAwardINR',
        'PaymentStatus',
        'AuthorizedByRole',
      ];
      const rows = records.map((r) =>
        [
          selectedProject.projectCode,
          r.surveyNumber,
          r.verifiedAreaSqM,
          r.guidanceValuePerSqM,
          r.assessedAmountInr,
          r.solatiumAndInterestInr,
          r.totalAwardInr,
          r.paymentStatus,
          authRes.authorizedByRole,
        ]
          .map((c) => `"${String(c).replace(/"/g, '""')}"`)
          .join(','),
      );
      triggerCsvDownload(
        `${selectedProject.projectCode.toLowerCase()}_compensation_report.csv`,
        [header.join(','), ...rows].join('\n'),
      );
      setNotice('Authorized financial compensation CSV report exported.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Financial report export denied.');
    }
  }

  const totalCommittedInr = records.reduce((acc, r) => acc + r.totalAwardInr, 0);
  const disbursedInr = records
    .filter((r) => r.paymentStatus === 'disbursed')
    .reduce((acc, r) => acc + r.totalAwardInr, 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-lg font-semibold text-slate-900">
            Compensation Assessments, Approvals &amp; Financial Ledger
          </h2>
          <p className="text-sm text-slate-600">
            Calculate statutory RFCTLARR awards from verified parcel measurements, approve payments, and track disputes.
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

          {selectedProject && canExportComp && records.length > 0 && (
            <button
              type="button"
              onClick={() => void handleExportFinancialReport()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-emerald-800 border border-emerald-200 hover:bg-emerald-50 rounded-md"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export Financial CSV</span>
            </button>
          )}

          {selectedProject && canCreateComp && (
            <button
              type="button"
              onClick={() => setShowForm((v) => !v)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-emerald-800 hover:bg-emerald-900 rounded-md"
            >
              <Plus className="w-4 h-4" />
              <span>{showForm ? 'Cancel' : 'New Assessment'}</span>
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

      {/* Financial KPI Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="text-xs font-medium text-slate-500">Assessed Compensation Records</div>
          <div className="font-mono text-2xl font-semibold text-slate-900 mt-1 tabular-nums">
            {records.length}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="text-xs font-medium text-slate-500">Total Assessed Award Liability</div>
          <div className="font-mono text-2xl font-semibold text-slate-900 mt-1 tabular-nums">
            ₹{totalCommittedInr.toLocaleString('en-IN')}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="text-xs font-medium text-slate-500">Disbursed Payments</div>
          <div className="font-mono text-2xl font-semibold text-emerald-800 mt-1 tabular-nums">
            ₹{disbursedInr.toLocaleString('en-IN')}
          </div>
        </div>
      </div>

      {showForm && selectedProject && (
        <form
          onSubmit={(e) => void handleCreateRecord(e)}
          className="bg-white border border-slate-200 rounded-lg p-6 space-y-4"
        >
          <h3 className="font-display text-base font-semibold text-slate-900">
            Record Compensation Assessment — {selectedProject.projectCode}
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4 text-xs">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Select Verified Parcel</label>
              <select
                value={selectedParcelId}
                onChange={(e) => handleParcelPick(e.target.value)}
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-md text-sm"
              >
                <option value="">Manual entry</option>
                {parcels.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.surveyNumber} ({p.verifiedMeasurementSqM ?? p.affectedAreaSqM} sq.m ·{' '}
                    {p.intersectionStatus})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Survey Number</label>
              <input
                type="text"
                required
                value={surveyNumber}
                onChange={(e) => setSurveyNumber(e.target.value)}
                placeholder="SYN-104/2A"
                className="w-full px-3 py-2 font-mono border border-slate-300 rounded-md text-sm"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Verified Area (sq.m)</label>
              <input
                type="number"
                min="1"
                step="0.1"
                required
                value={verifiedAreaSqM}
                onChange={(e) => setVerifiedAreaSqM(e.target.value)}
                className="w-full px-3 py-2 font-mono border border-slate-300 rounded-md text-sm"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Guidance Rate (₹/sq.m)</label>
              <input
                type="number"
                min="0"
                required
                value={guidanceValuePerSqM}
                onChange={(e) => setGuidanceValuePerSqM(e.target.value)}
                className="w-full px-3 py-2 font-mono border border-slate-300 rounded-md text-sm"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Rural/Urban Multiplier</label>
              <select
                value={multiplier}
                onChange={(e) => setMultiplier(e.target.value)}
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-md text-sm"
              >
                <option value="1.0">1.0x (Urban RoW)</option>
                <option value="1.5">1.5x (Semi-Urban)</option>
                <option value="2.0">2.0x (Rural Karnataka RFCTLARR)</option>
              </select>
            </div>
            <div className="md:col-span-3 p-3 bg-slate-50 border border-slate-200 rounded-md grid grid-cols-3 gap-4">
              <div>
                <span className="text-slate-500 block">Base Market Assessment</span>
                <span className="font-mono text-sm font-semibold text-slate-900">
                  ₹{assessedAmountInr.toLocaleString('en-IN')}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">100% Solatium &amp; Interest</span>
                <span className="font-mono text-sm font-semibold text-slate-900">
                  ₹{solatiumAndInterestInr.toLocaleString('en-IN')}
                </span>
              </div>
              <div>
                <span className="text-emerald-800 block">Total Statutory Award</span>
                <span className="font-mono text-sm font-bold text-emerald-900">
                  ₹{totalAwardInr.toLocaleString('en-IN')}
                </span>
              </div>
            </div>
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-xs font-medium text-white bg-emerald-800 hover:bg-emerald-900 rounded-md"
            >
              {saving ? 'Saving...' : 'Save Compensation Assessment'}
            </button>
          </div>
        </form>
      )}

      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center gap-2">
          <IndianRupee className="w-4 h-4 text-emerald-800" />
          <h3 className="font-display text-base font-semibold text-slate-900">
            Award &amp; Disbursement Register
          </h3>
        </div>

        {loading ? (
          <div className="p-5 space-y-3">
            <div className="h-10 bg-slate-100 rounded animate-pulse" />
          </div>
        ) : records.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            No compensation records assessed for this corridor yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <th className="py-2.5 px-4">Survey No.</th>
                  <th className="py-2.5 px-3 text-right">Verified Area</th>
                  <th className="py-2.5 px-3 text-right">Base + Solatium</th>
                  <th className="py-2.5 px-3 text-right">Total Award (INR)</th>
                  <th className="py-2.5 px-3">Payment Status</th>
                  <th className="py-2.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {records.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4 font-mono font-semibold text-slate-900">
                      {r.surveyNumber}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700">
                      {r.verifiedAreaSqM.toLocaleString()} sq.m
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-600">
                      ₹{r.assessedAmountInr.toLocaleString('en-IN')} + ₹
                      {r.solatiumAndInterestInr.toLocaleString('en-IN')}
                    </td>
                    <td className="py-3 px-3 text-right font-mono font-semibold tabular-nums text-slate-900">
                      ₹{r.totalAwardInr.toLocaleString('en-IN')}
                    </td>
                    <td className="py-3 px-3">
                      <span
                        className={`font-medium capitalize ${
                          r.paymentStatus === 'disbursed' || r.paymentStatus === 'approved'
                            ? 'text-emerald-700'
                            : r.paymentStatus === 'disputed'
                              ? 'text-rose-700'
                              : 'text-amber-700'
                        }`}
                      >
                        {r.paymentStatus.replace(/_/g, ' ')}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        {canApproveComp && r.paymentStatus === 'pending_approval' && (
                          <button
                            type="button"
                            onClick={() => void handlePaymentAction(r, 'approved')}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-white bg-emerald-800 hover:bg-emerald-900 rounded"
                          >
                            <Check className="w-3 h-3" />
                            <span>Approve</span>
                          </button>
                        )}
                        {canApproveComp && r.paymentStatus === 'approved' && (
                          <button
                            type="button"
                            onClick={() => void handlePaymentAction(r, 'disbursed')}
                            className="px-2.5 py-1 text-xs font-medium text-emerald-800 border border-emerald-200 hover:bg-emerald-50 rounded"
                          >
                            Mark Disbursed
                          </button>
                        )}
                        {(canUpdateComp || canApproveComp) &&
                          r.paymentStatus !== 'disbursed' &&
                          r.paymentStatus !== 'disputed' && (
                            <button
                              type="button"
                              onClick={() => void handlePaymentAction(r, 'disputed')}
                              className="px-2.5 py-1 text-xs font-medium text-rose-700 border border-rose-200 hover:bg-rose-50 rounded"
                            >
                              Flag Dispute
                            </button>
                          )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
