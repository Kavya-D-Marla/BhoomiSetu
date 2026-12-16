import { useEffect, useState } from 'react';
import { BarChart3, Download, FileSpreadsheet } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  authorizeLocalReportExport,
  listAllParcels,
  listProjectCompensation,
} from '../services';
import {
  INTERSECTION_STATUS_LABELS,
  STAGE_LABELS,
  type CompensationRecord,
  type Parcel,
  type Project,
} from '../types';
import { DemoDataBadge } from './DemoDataBadge';

interface ReportsAnalyticsPanelProps {
  projects: Project[];
}

function downloadFile(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function ReportsAnalyticsPanel({ projects }: ReportsAnalyticsPanelProps) {
  const { userProfile, permissions, can } = useAuth();
  const [allParcels, setAllParcels] = useState<Parcel[]>([]);
  const [allComp, setAllComp] = useState<CompensationRecord[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const canExport = can('audit_reports', 'export');

  useEffect(() => {
    void (async () => {
      const parcels = await listAllParcels();
      setAllParcels(parcels);
      const compLists = await Promise.all(projects.map((p) => listProjectCompensation(p.id)));
      setAllComp(compLists.flat());
    })();
  }, [projects]);

  async function handleExportProjectsCsv() {
    if (!userProfile || !permissions) return;
    setError(null);
    setNotice(null);
    try {
      await authorizeLocalReportExport(userProfile, 'audit_reports', permissions);
      const headers = [
        'ProjectCode',
        'Title',
        'District',
        'Highway',
        'LengthKm',
        'ProposedRowMeters',
        'Stage',
        'RiskLevel',
      ];
      const rows = projects.map((p) =>
        [
          p.projectCode,
          p.title,
          p.primaryDistrict,
          p.highwayNumber,
          p.totalLengthKm,
          p.proposedRowMeters,
          STAGE_LABELS[p.acquisitionStage],
          p.riskLevel,
        ]
          .map((c) => `"${String(c).replace(/"/g, '""')}"`)
          .join(','),
      );
      downloadFile(
        `bhoomisetu_corridors_${new Date().toISOString().slice(0, 10)}.csv`,
        [headers.join(','), ...rows].join('\n'),
        'text/csv;charset=utf-8;',
      );
      setNotice('Exported corridor summary CSV report (Demo Mode).');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to export report.');
    }
  }

  async function handleExportParcelsJson() {
    if (!userProfile || !permissions) return;
    setError(null);
    setNotice(null);
    try {
      const auth = await authorizeLocalReportExport(userProfile, 'audit_reports', permissions);
      downloadFile(
        `bhoomisetu_parcels_${new Date().toISOString().slice(0, 10)}.json`,
        JSON.stringify(
          {
            exportedAt: auth.exportedAt,
            authorizedByRole: auth.authorizedByRole,
            isDemoData: true,
            parcels: allParcels,
          },
          null,
          2,
        ),
        'application/json',
      );
      setNotice('Exported parcel analytics JSON report (Demo Mode).');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to export JSON report.');
    }
  }

  const totalAffectedHa = Number(
    (allParcels.reduce((acc, p) => acc + p.affectedAreaSqM, 0) / 10000).toFixed(2),
  );
  const totalLiability = allComp.reduce((acc, c) => acc + c.totalAwardInr, 0);

  const stageCounts = Object.entries(STAGE_LABELS).map(([stageKey, label]) => ({
    label,
    count: projects.filter((p) => p.acquisitionStage === stageKey).length,
  }));

  const parcelStatusCounts = Object.entries(INTERSECTION_STATUS_LABELS).map(([key, label]) => ({
    label,
    count: allParcels.filter((p) => p.intersectionStatus === key).length,
  }));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-display text-lg font-semibold text-slate-900">
              Reports &amp; Corridor Analytics
            </h2>
            <DemoDataBadge />
          </div>
          <p className="text-sm text-slate-600 mt-0.5">
            Department-wide acquisition stage distribution, parcel verification funnel, and authorized report exports.
          </p>
        </div>

        {canExport && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleExportProjectsCsv()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-emerald-800 hover:bg-emerald-900 rounded-md"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Export Corridors CSV</span>
            </button>
            <button
              type="button"
              onClick={() => void handleExportParcelsJson()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 border border-slate-300 hover:bg-slate-50 rounded-md"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export Parcels JSON</span>
            </button>
          </div>
        )}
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

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="text-xs font-medium text-slate-500">Total Scoped Corridors</div>
          <div className="font-mono text-2xl font-semibold text-slate-900 mt-1 tabular-nums">
            {projects.length}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="text-xs font-medium text-slate-500">Total Affected Parcel Area</div>
          <div className="font-mono text-2xl font-semibold text-slate-900 mt-1 tabular-nums">
            {totalAffectedHa} ha
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="text-xs font-medium text-slate-500">Assessed Compensation Total</div>
          <div className="font-mono text-2xl font-semibold text-emerald-800 mt-1 tabular-nums">
            ₹{totalLiability.toLocaleString('en-IN')}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
          <div className="flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-emerald-800" />
            <h3 className="font-display text-base font-semibold text-slate-900">
              Corridors by Statutory Stage
            </h3>
          </div>
          <div className="space-y-3">
            {stageCounts.map((item) => {
              const pct = projects.length > 0 ? Math.round((item.count / projects.length) * 100) : 0;
              return (
                <div key={item.label} className="space-y-1 text-xs">
                  <div className="flex justify-between">
                    <span className="text-slate-700">{item.label}</span>
                    <span className="font-mono font-semibold text-slate-900">{item.count}</span>
                  </div>
                  <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                    <div className="h-full bg-emerald-700 rounded-full" style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <section className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
          <div className="flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-emerald-800" />
            <h3 className="font-display text-base font-semibold text-slate-900">
              Parcel Verification Funnel
            </h3>
          </div>
          <div className="space-y-3">
            {parcelStatusCounts.map((item) => {
              const pct =
                allParcels.length > 0 ? Math.round((item.count / allParcels.length) * 100) : 0;
              return (
                <div key={item.label} className="space-y-1 text-xs">
                  <div className="flex justify-between">
                    <span className="text-slate-700">{item.label}</span>
                    <span className="font-mono font-semibold text-slate-900">{item.count}</span>
                  </div>
                  <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                    <div className="h-full bg-sky-700 rounded-full" style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
}
