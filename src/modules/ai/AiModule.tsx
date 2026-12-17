import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  FileSearch,
  Lightbulb,
  Send,
  Sparkles,
} from 'lucide-react';
import { CorridorProjectSelect, LiveBackendBadge } from '../../components/CorridorProjectSelect';
import { DemoDataBadge } from '../../components/DemoDataBadge';
import { aiService, listBackendProjects, listProjectDocuments } from '../../services';
import type {
  AIAnalysisResult,
  Document,
  Parcel,
  Project,
} from '../../types';

interface AiModuleProps {
  projects: Project[];
  selectedProjectId: string | null;
  onSelectProject: (projectId: string) => void;
  parcels: Parcel[];
}

type AiTab = 'assistant' | 'document_ocr' | 'recommendations';

const SAMPLE_QUERIES = [
  'Why is project delayed and what are the delay reasons?',
  'Dataset statistics and total delayed parcels',
  'What actions do you recommend for this project?',
];

export function AiModule({
  projects,
  selectedProjectId,
  onSelectProject,
  parcels,
}: AiModuleProps) {
  const [activeTab, setActiveTab] = useState<AiTab>('assistant');
  const [statusNotice, setStatusNotice] = useState('');
  const [serviceConfigured, setServiceConfigured] = useState(false);
  const [backendProjectIds, setBackendProjectIds] = useState<string[]>([]);
  const [liveProjectId, setLiveProjectId] = useState<string | null>(null);
  const [documents, setDocuments] = useState<Document[]>([]);
  const [selectedDocId, setSelectedDocId] = useState('');
  const [queryText, setQueryText] = useState(SAMPLE_QUERIES[0]);
  const [nlResult, setNlResult] = useState<AIAnalysisResult | null>(null);
  const [docResult, setDocResult] = useState<AIAnalysisResult | null>(null);
  const [recommendations, setRecommendations] = useState<AIAnalysisResult['recommendations']>([]);
  const [runningQuery, setRunningQuery] = useState(false);
  const [runningOcr, setRunningOcr] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const activeProjectId =
    liveProjectId && backendProjectIds.includes(liveProjectId)
      ? liveProjectId
      : selectedProjectId;
  const selectedProject = projects.find((p) => p.id === activeProjectId) || null;
  const isLiveProject = Boolean(
    serviceConfigured && activeProjectId && backendProjectIds.includes(activeProjectId),
  );

  const loadAiWorkspace = useCallback(async () => {
    setError(null);
    try {
      const [svc, backendIds] = await Promise.all([
        aiService.getStatus(),
        listBackendProjects(),
      ]);
      setStatusNotice(svc.notice);
      setServiceConfigured(svc.configured);
      setBackendProjectIds(backendIds);

      const resolvedProjectId =
        liveProjectId && backendIds.includes(liveProjectId)
          ? liveProjectId
          : !liveProjectId && backendIds.length > 0
            ? backendIds[0]
            : selectedProjectId;

      if (resolvedProjectId && !liveProjectId && backendIds.includes(resolvedProjectId)) {
        setLiveProjectId(resolvedProjectId);
      }

      if (resolvedProjectId) {
        const isMockProject = projects.some((p) => p.id === resolvedProjectId);
        const [docs, recs] = await Promise.all([
          isMockProject ? listProjectDocuments(resolvedProjectId) : Promise.resolve([]),
          aiService.getProjectRecommendations(resolvedProjectId),
        ]);
        setDocuments(docs);
        setSelectedDocId(docs[0]?.id || '');
        setRecommendations(recs.data || []);
      } else {
        setDocuments([]);
        setSelectedDocId('');
        setRecommendations([]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load AI module.');
    }
  }, [liveProjectId, projects, selectedProjectId]);

  useEffect(() => {
    void loadAiWorkspace();
    setNlResult(null);
    setDocResult(null);
  }, [loadAiWorkspace]);

  function handleProjectSelection(nextId: string) {
    if (backendProjectIds.includes(nextId)) {
      setLiveProjectId(nextId);
      return;
    }
    setLiveProjectId(null);
    onSelectProject(nextId);
  }

  async function handleRunQuery(e?: FormEvent, customPrompt?: string) {
    if (e) e.preventDefault();
    if (!activeProjectId) return;
    const text = (customPrompt ?? queryText).trim();
    if (text.length < 3) return;
    setRunningQuery(true);
    setError(null);
    try {
      const res = await aiService.runNaturalLanguageQuery(activeProjectId, text);
      setNlResult(res.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Natural language query failed.');
    } finally {
      setRunningQuery(false);
    }
  }

  async function handleAnalyzeDocument() {
    if (!selectedProject) return;
    const docItem = documents.find((d) => d.id === selectedDocId);
    if (!docItem) return;
    setRunningOcr(true);
    setError(null);
    try {
      const linkedParcel = parcels.find((p) => p.id === docItem.parcelId) || null;
      const res = await aiService.analyzeDocument(selectedProject.id, docItem, linkedParcel);
      setDocResult(res.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Document intelligence simulation failed.');
    } finally {
      setRunningOcr(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-display text-lg font-semibold text-slate-900">
              AI Assistant, Document Intelligence &amp; Verification Support
            </h2>
            {isLiveProject ? (
              <LiveBackendBadge label="LIVE FASTAPI · AI SERVICE" />
            ) : (
              <DemoDataBadge label="DEMO DATA · SIMULATED AI" />
            )}
          </div>
          <p className="text-sm text-slate-600 mt-0.5">
            Module 3 (<span className="font-mono text-xs">feature/ai</span>): Natural language corridor
            queries, OCR extraction display, verification checks, and recommendations.
          </p>
        </div>

        <CorridorProjectSelect
          projects={projects}
          backendProjectIds={backendProjectIds}
          value={activeProjectId || ''}
          onChange={handleProjectSelection}
        />
      </div>

      {isLiveProject ? (
        <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-lg flex items-start gap-3">
          <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
          <div className="text-xs text-emerald-950 leading-relaxed">
            <span className="font-semibold">LIVE AI SERVICE ({activeProjectId}): </span>
            {statusNotice}
          </div>
        </div>
      ) : (
        <div className="p-4 bg-amber-50 border border-amber-200 rounded-lg flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
          <div className="text-xs text-amber-900 leading-relaxed">
            <span className="font-semibold">DEMO DATA NOTICE: </span>
            {statusNotice ||
              'AI responses, OCR extractions, and recommendations are simulated locally for UI integration. Human officer sign-off is always required.'}
          </div>
        </div>
      )}

      {error && (
        <div className="p-3 bg-rose-50 border border-rose-200 rounded-md text-sm text-rose-800">
          {error}
        </div>
      )}

      {/* Sub-tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-2">
        {[
          { id: 'assistant', label: 'AI Assistant & NL Query', icon: Bot },
          { id: 'document_ocr', label: 'Document Intelligence & OCR', icon: FileSearch },
          { id: 'recommendations', label: 'AI Recommendations', icon: Lightbulb },
        ].map((tab) => {
          const Icon = tab.icon;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id as AiTab)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors ${
                activeTab === tab.id
                  ? 'bg-emerald-800 text-white'
                  : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {activeTab === 'assistant' && (
        <section className="bg-white border border-slate-200 rounded-lg p-6 space-y-5">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-emerald-800" />
            <h3 className="font-display text-base font-semibold text-slate-900">
              Natural Language Corridor Query Interface
            </h3>
            <DemoDataBadge compact />
          </div>

          <div className="flex flex-wrap gap-2">
            {SAMPLE_QUERIES.map((sample) => (
              <button
                key={sample}
                type="button"
                onClick={() => {
                  setQueryText(sample);
                  void handleRunQuery(undefined, sample);
                }}
                className="px-2.5 py-1 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-md"
              >
                {sample}
              </button>
            ))}
          </div>

          <form onSubmit={(e) => void handleRunQuery(e)} className="flex flex-wrap gap-2">
            <input
              type="text"
              value={queryText}
              onChange={(e) => setQueryText(e.target.value)}
              placeholder="Ask about delay risks, pending documents, court stays, or parcel mismatches..."
              className="flex-1 min-w-[260px] px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-emerald-700"
            />
            <button
              type="submit"
              disabled={!activeProjectId || runningQuery}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-emerald-800 hover:bg-emerald-900 disabled:opacity-50 rounded-md"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{runningQuery ? 'Querying...' : 'Run Query'}</span>
            </button>
          </form>

          {nlResult && (
            <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-900">
                  {nlResult.isDemoData ? 'Simulated Assistant Response' : 'FastAPI AI Assistant Response'}
                </span>
                {nlResult.isDemoData ? <DemoDataBadge compact /> : <LiveBackendBadge compact />}
              </div>
              <p className="text-sm text-slate-800 leading-relaxed">{nlResult.summary}</p>
              {nlResult.verificationChecks.map((chk) => (
                <div key={chk.checkName} className="text-xs text-slate-600 flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                  <span>{chk.detail}</span>
                </div>
              ))}
              <p className="text-[11px] text-slate-500">{nlResult.disclaimer}</p>
            </div>
          )}
        </section>
      )}

      {activeTab === 'document_ocr' && (
        <section className="bg-white border border-slate-200 rounded-lg p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200">
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-display text-base font-semibold text-slate-900">
                  Document Intelligence, OCR Preview &amp; Verification Assistance
                </h3>
                <DemoDataBadge compact />
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Select a corridor document to inspect simulated OCR extraction and parcel cross-checks.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Select Project Document"
                value={selectedDocId}
                onChange={(e) => setSelectedDocId(e.target.value)}
                className="px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
              >
                {documents.length === 0 ? (
                  <option value="">No documents registered</option>
                ) : (
                  documents.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.referenceNumber} — {d.title}
                    </option>
                  ))
                )}
              </select>
              <button
                type="button"
                disabled={!selectedDocId || runningOcr}
                onClick={() => void handleAnalyzeDocument()}
                className="px-3.5 py-1.5 text-xs font-medium text-white bg-emerald-800 hover:bg-emerald-900 disabled:opacity-50 rounded-md"
              >
                {runningOcr ? 'Analyzing...' : 'Inspect OCR & Verify'}
              </button>
            </div>
          </div>

          {docResult ? (
            <div className="space-y-4">
              <div className="p-3.5 bg-slate-900 text-slate-100 rounded-md font-mono text-xs leading-relaxed">
                {docResult.summary}
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                      <th className="py-2 px-3">Extracted Field</th>
                      <th className="py-2 px-3">OCR Value (DEMO)</th>
                      <th className="py-2 px-3">Registry Value</th>
                      <th className="py-2 px-3 text-right">Confidence</th>
                      <th className="py-2 px-3 text-right">Match Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {docResult.ocrFields.map((f) => (
                      <tr key={f.field}>
                        <td className="py-2.5 px-3 font-medium text-slate-900">{f.field}</td>
                        <td className="py-2.5 px-3 font-mono text-slate-700">{f.extractedValue}</td>
                        <td className="py-2.5 px-3 font-mono text-slate-700">{f.registryValue}</td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                          {Math.round(f.confidence * 100)}%
                        </td>
                        <td className="py-2.5 px-3 text-right font-medium">
                          <span className={f.matchesRegistry ? 'text-emerald-700' : 'text-amber-700'}>
                            {f.matchesRegistry ? 'Matches' : 'Mismatch / Review'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="space-y-2">
                <div className="text-xs font-semibold text-slate-700">
                  Document Verification Assistance Checklist
                </div>
                {docResult.verificationChecks.map((chk) => (
                  <div
                    key={chk.checkName}
                    className="p-3 bg-slate-50 border border-slate-200 rounded-md flex items-start justify-between gap-3 text-xs"
                  >
                    <div>
                      <div className="font-medium text-slate-900">{chk.checkName}</div>
                      <div className="text-slate-600 mt-0.5">{chk.detail}</div>
                    </div>
                    <span
                      className={`font-mono uppercase shrink-0 ${
                        chk.status === 'passed'
                          ? 'text-emerald-700'
                          : chk.status === 'requires_officer_review'
                            ? 'text-rose-700'
                            : 'text-amber-700'
                      }`}
                    >
                      {chk.status.replace(/_/g, ' ')}
                    </span>
                  </div>
                ))}
              </div>
              <p className="text-xs text-slate-500">{docResult.disclaimer}</p>
            </div>
          ) : (
            <p className="text-xs text-slate-500">
              Select a registered document above and click <strong>Inspect OCR &amp; Verify</strong> to
              preview extracted RTC/Sketch/Court text and verification assistance checks.
            </p>
          )}
        </section>
      )}

      {activeTab === 'recommendations' && (
        <section className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-200">
            <div className="flex items-center gap-2">
              <Lightbulb className="w-4 h-4 text-emerald-800" />
              <h3 className="font-display text-base font-semibold text-slate-900">
                AI-Generated Corridor Action Recommendations
              </h3>
              {isLiveProject ? <LiveBackendBadge compact /> : <DemoDataBadge compact />}
            </div>
          </div>

          <div className="space-y-3">
            {recommendations.map((rec) => (
              <div
                key={rec.id}
                className="p-4 border border-slate-200 rounded-lg flex flex-wrap items-start justify-between gap-3"
              >
                <div className="space-y-1 max-w-3xl">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span
                      className={`px-2 py-0.5 rounded font-semibold uppercase ${
                        rec.priority === 'high'
                          ? 'bg-rose-50 text-rose-800 border border-rose-200'
                          : rec.priority === 'medium'
                            ? 'bg-amber-50 text-amber-800 border border-amber-200'
                            : 'bg-slate-100 text-slate-700 border border-slate-200'
                      }`}
                    >
                      {rec.priority} priority
                    </span>
                    <span className="font-mono text-slate-500 uppercase">{rec.category}</span>
                  </div>
                  <div className="text-sm font-semibold text-slate-900">{rec.title}</div>
                  <p className="text-xs text-slate-600 leading-relaxed">{rec.rationale}</p>
                </div>
                {rec.humanApprovalRequired && (
                  <span className="text-[11px] font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded">
                    Human Officer Approval Required
                  </span>
                )}
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
