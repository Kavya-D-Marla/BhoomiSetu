import { useEffect, useState } from 'react';
import { AlertTriangle, ShieldAlert, ShieldCheck } from 'lucide-react';
import { mlService } from '../services';
import type { Parcel, Project, RiskAssessment } from '../types';
import { DemoDataBadge } from './DemoDataBadge';

interface RiskAnalysisPanelProps {
  projects: Project[];
  selectedProjectId: string | null;
  onSelectProject: (projectId: string) => void;
  parcels: Parcel[];
}

export function RiskAnalysisPanel({
  projects,
  selectedProjectId,
  onSelectProject,
  parcels,
}: RiskAnalysisPanelProps) {
  const [assessment, setAssessment] = useState<RiskAssessment | null>(null);
  const [loading, setLoading] = useState(false);

  const selectedProject = projects.find((p) => p.id === selectedProjectId) || null;

  useEffect(() => {
    if (!selectedProject) {
      setAssessment(null);
      return;
    }
    setLoading(true);
    void mlService
      .getRiskAssessment(selectedProject.id)
      .then((res) => setAssessment(res.data))
      .finally(() => setLoading(false));
  }, [selectedProject]);

  const dimensions = assessment
    ? [
        { label: 'Survey & Boundary Risk', score: assessment.surveyRiskScore },
        { label: 'Legal & Court Stay Risk', score: assessment.legalRiskScore },
        { label: 'Landowner Objection Risk', score: assessment.objectionRiskScore },
        { label: 'Environmental / Forest Risk', score: assessment.environmentalRiskScore },
        { label: 'Compensation Valuation Risk', score: assessment.compensationRiskScore },
      ]
    : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-display text-lg font-semibold text-slate-900">
              Corridor Risk Analysis Dashboard
            </h2>
            <DemoDataBadge />
          </div>
          <p className="text-sm text-slate-600 mt-0.5">
            Multi-factor acquisition risk scoring across survey mismatches, legal stay orders, and landowner objections.
          </p>
        </div>

        <select
          aria-label="Select Corridor Project"
          value={selectedProjectId || ''}
          onChange={(e) => onSelectProject(e.target.value)}
          className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-emerald-700"
        >
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.projectCode} — {p.primaryDistrict}
            </option>
          ))}
        </select>
      </div>

      {loading || !assessment ? (
        <div className="bg-white border border-slate-200 rounded-lg p-6 text-sm text-slate-500">
          {loading ? 'Loading risk assessment...' : 'Select a corridor project to inspect risk breakdown.'}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-lg p-5">
              <div className="text-xs font-medium text-slate-500">Overall Risk Score (DEMO)</div>
              <div className="font-mono text-2xl font-bold text-slate-900 mt-1 tabular-nums">
                {assessment.overallRiskScore} / 100
              </div>
              <div className="text-xs font-semibold capitalize text-amber-700 mt-1">
                {assessment.riskLevel} Risk Corridor
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-5">
              <div className="text-xs font-medium text-slate-500">Active Court Stay Orders</div>
              <div className="font-mono text-2xl font-semibold text-rose-700 mt-1 tabular-nums">
                {assessment.activeStayOrders}
              </div>
              <div className="text-xs text-slate-500 mt-1">Possession blocked until vacated</div>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-5">
              <div className="text-xs font-medium text-slate-500">Boundary Mismatches</div>
              <div className="font-mono text-2xl font-semibold text-amber-700 mt-1 tabular-nums">
                {assessment.boundaryMismatches}
              </div>
              <div className="text-xs text-slate-500 mt-1">Across {parcels.length} parcels</div>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-5">
              <div className="text-xs font-medium text-slate-500">Open Objections</div>
              <div className="font-mono text-2xl font-semibold text-slate-900 mt-1 tabular-nums">
                {assessment.openObjections}
              </div>
              <div className="text-xs text-slate-500 mt-1">Awaiting statutory hearing</div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <section className="lg:col-span-7 bg-white border border-slate-200 rounded-lg p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-base font-semibold text-slate-900">
                  Risk Dimension Breakdown
                </h3>
                <DemoDataBadge compact />
              </div>

              <div className="space-y-4">
                {dimensions.map((d) => {
                  const barColor =
                    d.score >= 75
                      ? 'bg-rose-600'
                      : d.score >= 50
                        ? 'bg-amber-600'
                        : 'bg-emerald-700';
                  return (
                    <div key={d.label} className="space-y-1">
                      <div className="flex justify-between text-xs">
                        <span className="font-medium text-slate-800">{d.label}</span>
                        <span className="font-mono font-semibold text-slate-900 tabular-nums">
                          {d.score} / 100
                        </span>
                      </div>
                      <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                        <div className={`h-full rounded-full ${barColor}`} style={{ width: `${d.score}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            <section className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-6 space-y-4">
              <div className="flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-amber-700" />
                <h3 className="font-display text-base font-semibold text-slate-900">
                  Key Risk Findings &amp; Mitigation
                </h3>
              </div>

              <ul className="space-y-2 text-xs text-slate-700">
                {assessment.keyFindings.map((finding) => (
                  <li key={finding} className="flex items-start gap-2">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-700 shrink-0 mt-0.5" />
                    <span>{finding}</span>
                  </li>
                ))}
              </ul>

              <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-md space-y-1">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-900">
                  <ShieldCheck className="w-4 h-4" />
                  <span>Priority Mitigation Action</span>
                </div>
                <p className="text-xs text-emerald-800 leading-relaxed">
                  {assessment.mitigationPriority}
                </p>
              </div>
            </section>
          </div>
        </>
      )}
    </div>
  );
}
