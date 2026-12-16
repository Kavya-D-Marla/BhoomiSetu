import { useEffect, useState } from 'react';
import { Activity, Download, Server } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  authorizeLocalReportExport,
  getArchitectureStatus,
  listAuditLogs,
} from '../services';
import type { ArchitectureStatus, AuditLogEntry } from '../types';
import { DemoDataBadge } from './DemoDataBadge';

function formatAuditTimestamp(val: unknown): string {
  if (!val) return 'Pending timestamp';
  if (typeof val === 'string') {
    const parsed = new Date(val);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed.toLocaleString('en-IN', {
        dateStyle: 'medium',
        timeStyle: 'short',
      });
    }
  }
  return 'Recorded';
}

function triggerFileDownload(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export function ArchitectureAuditPanel() {
  const { currentUser, userProfile, permissions, can } = useAuth();
  const [archStatus, setArchStatus] = useState<ArchitectureStatus | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [exportNote, setExportNote] = useState<string | null>(null);

  const canReadAllAuditLogs =
    userProfile?.role === 'System Administrator' ||
    userProfile?.role === 'Auditor / Read-Only Officer';
  const canExportAudit = can('audit_reports', 'export');

  useEffect(() => {
    if (!currentUser || !userProfile) return;
    let active = true;
    setLoading(true);
    setError(null);

    Promise.all([
      getArchitectureStatus(),
      listAuditLogs(currentUser.uid, Boolean(canReadAllAuditLogs)),
    ])
      .then(([status, logs]) => {
        if (!active) return;
        setArchStatus(status);
        setAuditLogs(logs);
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof Error ? err.message : 'Unable to load architecture and audit logs.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [currentUser, userProfile, canReadAllAuditLogs]);

  async function handleExport(format: 'csv' | 'json') {
    if (!userProfile || !permissions || !canExportAudit) return;
    setExporting(true);
    setError(null);
    setExportNote(null);
    try {
      const authRes = await authorizeLocalReportExport(userProfile, 'audit_reports', permissions);
      const stamp = new Date().toISOString().slice(0, 10);
      if (format === 'json') {
        const payload = JSON.stringify(
          {
            exportedAt: authRes.exportedAt,
            authorizedByRole: authRes.authorizedByRole,
            authorizedByUid: authRes.authorizedByUid,
            isDemoData: true,
            records: auditLogs,
          },
          null,
          2,
        );
        triggerFileDownload(`bhoomisetu_audit_logs_${stamp}.json`, payload, 'application/json');
      } else {
        const header = [
          'Timestamp',
          'OfficerName',
          'OfficerUid',
          'Role',
          'Action',
          'TargetRecord',
          'PreviousValue',
          'NewValue',
          'Summary',
        ];
        const rows = auditLogs.map((log) =>
          [
            formatAuditTimestamp(log.createdAt),
            log.actorName || '',
            log.actorUid,
            log.actorRole,
            log.action,
            log.targetPath,
            log.previousValue || '',
            log.newValue || '',
            log.summary,
          ]
            .map((cell) => `"${String(cell).replace(/"/g, '""')}"`)
            .join(','),
        );
        triggerFileDownload(
          `bhoomisetu_audit_logs_${stamp}.csv`,
          [header.join(','), ...rows].join('\n'),
          'text/csv;charset=utf-8;',
        );
      }
      setExportNote(`Exported ${format.toUpperCase()} audit trail (${authRes.authorizedByRole}).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to export audit logs.');
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="font-display text-lg font-semibold text-slate-900">
              System Architecture &amp; Immutable Operational Audit Trail
            </h2>
            <DemoDataBadge compact />
          </div>
          <p className="text-sm text-slate-600">
            Frontend adapter readiness, append-only local audit logs with before/after states, and authorized exports.
          </p>
        </div>
      </div>

      {error && (
        <div className="p-3 bg-rose-50 border border-rose-200 rounded-md text-sm text-rose-800">
          {error}
        </div>
      )}

      {exportNote && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-md text-sm text-emerald-800">
          {exportNote}
        </div>
      )}

      <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Server className="w-4 h-4 text-emerald-800" />
          <h3 className="font-display text-base font-semibold text-slate-900">
            Frontend Service Adapter Readiness
          </h3>
        </div>

        {loading || !archStatus ? (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="h-16 bg-slate-100 rounded animate-pulse" />
            <div className="h-16 bg-slate-100 rounded animate-pulse" />
            <div className="h-16 bg-slate-100 rounded animate-pulse" />
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-4 text-xs">
              {[
                { label: 'Local Demo Auth', ok: archStatus.services.localDemoAuth, note: 'Active (No Backend)' },
                { label: 'Browser Mock Store', ok: archStatus.services.localMockStore, note: 'Active (localStorage)' },
                { label: 'Document Metadata', ok: archStatus.services.documentMockStorage, note: 'Demo Mode' },
                {
                  label: 'GIS Module Adapter',
                  ok: archStatus.services.postgisSpatialEngine,
                  note: archStatus.services.postgisSpatialEngine ? 'PostGIS Live' : 'Demo Mock (feature/gis)',
                },
                {
                  label: 'ML Prediction Adapter',
                  ok: archStatus.services.fastApiMlService,
                  note: archStatus.services.fastApiMlService ? 'FastAPI Live' : 'Demo Mock (feature/ml-prediction)',
                },
                {
                  label: 'AI Intelligence Adapter',
                  ok: archStatus.services.aiAssistantAdapter,
                  note: archStatus.services.aiAssistantAdapter ? 'LLM Live' : 'Demo Mock (feature/ai)',
                },
              ].map((item) => (
                <div key={item.label} className="p-3 border border-slate-200 rounded-md bg-slate-50">
                  <div className="font-medium text-slate-900">{item.label}</div>
                  <div className={`mt-1 font-medium ${item.ok ? 'text-emerald-700' : 'text-amber-700'}`}>
                    {item.note}
                  </div>
                </div>
              ))}
            </div>
            <p className="text-xs text-slate-500">
              Current Stage: {archStatus.phase}. Audit logs are append-only in the local demo store.
            </p>
          </>
        )}
      </section>

      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Activity className="w-4 h-4 text-emerald-800" />
            <h3 className="font-display text-base font-semibold text-slate-900">
              Immutable Audit Logs ({auditLogs.length})
            </h3>
          </div>

          {canExportAudit && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={exporting || auditLogs.length === 0}
                onClick={() => void handleExport('csv')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-emerald-800 border border-emerald-200 hover:bg-emerald-50 disabled:opacity-50 rounded-md"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export CSV</span>
              </button>
              <button
                type="button"
                disabled={exporting || auditLogs.length === 0}
                onClick={() => void handleExport('json')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 hover:bg-slate-50 disabled:opacity-50 rounded-md"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export JSON</span>
              </button>
            </div>
          )}
        </div>

        {loading ? (
          <div className="p-5 space-y-3">
            <div className="h-10 bg-slate-100 rounded animate-pulse" />
            <div className="h-10 bg-slate-100 rounded animate-pulse" />
          </div>
        ) : auditLogs.length === 0 ? (
          <div className="p-6 text-sm text-slate-500">
            No audit events recorded for your scope yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <th className="py-2.5 px-4">Timestamp</th>
                  <th className="py-2.5 px-3">Officer &amp; Role</th>
                  <th className="py-2.5 px-3">Action</th>
                  <th className="py-2.5 px-3">Target Record</th>
                  <th className="py-2.5 px-3">Previous Value</th>
                  <th className="py-2.5 px-3">New Value</th>
                  <th className="py-2.5 px-4">Summary</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {auditLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50 align-top">
                    <td className="py-2.5 px-4 text-slate-600 whitespace-nowrap">
                      {formatAuditTimestamp(log.createdAt)}
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="font-medium text-slate-900">{log.actorName || log.actorUid}</div>
                      <div className="text-slate-500">{log.actorRole}</div>
                    </td>
                    <td className="py-2.5 px-3 font-mono font-medium text-slate-900">{log.action}</td>
                    <td className="py-2.5 px-3 font-mono text-slate-500">{log.targetPath}</td>
                    <td className="py-2.5 px-3 font-mono text-slate-500 max-w-[160px] break-words">
                      {log.previousValue || '—'}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-slate-700 max-w-[160px] break-words">
                      {log.newValue || '—'}
                    </td>
                    <td className="py-2.5 px-4 text-slate-700">{log.summary}</td>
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
