import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Cpu,
  Database,
  Play,
  Plus,
  ShieldCheck,
  TrendingUp,
  Upload,
} from 'lucide-react';
import { CorridorProjectSelect, LiveBackendBadge } from '../../components/CorridorProjectSelect';
import { DemoDataBadge } from '../../components/DemoDataBadge';
import { HighwayMlDispatchCard } from '../../components/HighwayMlDispatchCard';
import { useAuth } from '../../context/AuthContext';
import { dispatchProjectToMlModel, listBackendProjects, mlService, uploadMlDatasetWorkbook } from '../../services';
import type {
  DelayPrediction,
  HighwayMlPredictionRecord,
  MlDatasetRecord,
  MlDelayAdvisoryResponse,
  MlServiceStatus,
  ModelEvaluationMetric,
  Parcel,
  Project,
  RiskLevel,
} from '../../types';

interface MlPredictionModuleProps {
  projects: Project[];
  selectedProjectId: string | null;
  onSelectProject: (projectId: string) => void;
  parcels: Parcel[];
}

type MlTab = 'predictions' | 'explainability' | 'evaluation' | 'datasets';

const RISK_BADGE_CLASSES: Record<RiskLevel, string> = {
  low: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  medium: 'bg-sky-50 text-sky-800 border-sky-200',
  high: 'bg-amber-50 text-amber-800 border-amber-200',
  critical: 'bg-rose-50 text-rose-800 border-rose-200',
};

export function MlPredictionModule({
  projects,
  selectedProjectId,
  onSelectProject,
  parcels,
}: MlPredictionModuleProps) {
  const { userProfile, can } = useAuth();
  const [activeTab, setActiveTab] = useState<MlTab>('predictions');
  const [status, setStatus] = useState<MlServiceStatus | null>(null);
  const [predictions, setPredictions] = useState<DelayPrediction[]>([]);
  const [selectedPredictionId, setSelectedPredictionId] = useState<string | null>(null);
  const [advisory, setAdvisory] = useState<MlDelayAdvisoryResponse | null>(null);
  const [latestHighwayPred, setLatestHighwayPred] = useState<HighwayMlPredictionRecord | null>(null);
  const [syncingHighwayMl, setSyncingHighwayMl] = useState(false);
  const [evaluations, setEvaluations] = useState<ModelEvaluationMetric[]>([]);
  const [datasets, setDatasets] = useState<MlDatasetRecord[]>([]);
  const [riskFilter, setRiskFilter] = useState<'all' | RiskLevel>('all');

  const [loading, setLoading] = useState(true);
  const [runningAdvisory, setRunningAdvisory] = useState(false);
  const [evaluatingDatasetId, setEvaluatingDatasetId] = useState<string | null>(null);
  const [showDatasetForm, setShowDatasetForm] = useState(false);
  const [dsName, setDsName] = useState('');
  const [dsSourceType, setDsSourceType] =
    useState<MlDatasetRecord['sourceType']>('synthetic_academic');
  const [dsDistrictScope, setDsDistrictScope] = useState('Mandya / Mysuru Corridor');
  const [dsRecordCount, setDsRecordCount] = useState('250');
  const [dsSynthetic, setDsSynthetic] = useState(true);
  const [savingDs, setSavingDs] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [backendProjectIds, setBackendProjectIds] = useState<string[]>([]);
  const [liveProjectId, setLiveProjectId] = useState<string | null>(null);
  const [uploadingWorkbook, setUploadingWorkbook] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const activeProjectId =
    liveProjectId && backendProjectIds.includes(liveProjectId)
      ? liveProjectId
      : selectedProjectId;
  const selectedProject = projects.find((p) => p.id === activeProjectId) || null;
  const isLiveProject = Boolean(
    status?.configured && activeProjectId && backendProjectIds.includes(activeProjectId),
  );
  const canCreateDataset = can('ai_analytics', 'create');
  const canEvaluateDataset = can('ai_analytics', 'verify') || can('ai_analytics', 'update');

  const loadModuleData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [svcStatus, evalRes, dsRows, backendIds] = await Promise.all([
        mlService.getStatus(),
        mlService.getModelEvaluations(),
        mlService.listDatasets(),
        listBackendProjects(),
      ]);
      setStatus(svcStatus);
      setEvaluations(evalRes.data || []);
      setDatasets(dsRows);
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
        const [predRes, highwayPred] = await Promise.all([
          mlService.getProjectPredictions(resolvedProjectId),
          mlService.getLatestHighwayPrediction(resolvedProjectId),
        ]);
        const predList = predRes.data || [];
        setPredictions(predList);
        setSelectedPredictionId(predList[0]?.id ?? null);
        setLatestHighwayPred(highwayPred);
      } else {
        setPredictions([]);
        setSelectedPredictionId(null);
        setLatestHighwayPred(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load ML prediction workspace.');
    } finally {
      setLoading(false);
    }
  }, [liveProjectId, selectedProjectId]);

  useEffect(() => {
    void loadModuleData();
    setAdvisory(null);
  }, [loadModuleData]);

  function handleProjectSelection(nextId: string) {
    if (backendProjectIds.includes(nextId)) {
      setLiveProjectId(nextId);
      return;
    }
    setLiveProjectId(null);
    onSelectProject(nextId);
  }

  async function handleWorkbookUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingWorkbook(true);
    setError(null);
    setNotice(null);
    try {
      const res = await uploadMlDatasetWorkbook(file);
      const updatedIds = await listBackendProjects();
      setBackendProjectIds(updatedIds);
      if (updatedIds.length > 0) {
        setLiveProjectId(updatedIds[0]);
      }
      setNotice(
        `${res.message} Loaded sheet "${res.selected_sheet}" (${res.total_records} rows) into FastAPI.`,
      );
      await loadModuleData();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Failed to upload .xlsx workbook to FastAPI backend (ensure uvicorn is running on port 8000).',
      );
    } finally {
      setUploadingWorkbook(false);
    }
  }

  async function handleRunAdvisory() {
    if (!activeProjectId) return;
    setRunningAdvisory(true);
    setError(null);
    try {
      const res = await mlService.evaluateDelayAdvisory({
        projectId: activeProjectId,
        projectType: selectedProject?.projectType || 'highway_expansion',
        totalLengthKm: selectedProject?.totalLengthKm || 25,
        proposedRowMeters: selectedProject?.proposedRowMeters || 45,
        parcelCount: predictions.length || parcels.length,
        riskLevel: selectedProject?.riskLevel || 'high',
        acquisitionStage: selectedProject?.acquisitionStage || 'award_compensation',
      });
      setAdvisory(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delay advisory check failed.');
    } finally {
      setRunningAdvisory(false);
    }
  }

  async function handleSyncHighwayFeatures() {
    if (!selectedProject) return;
    setSyncingHighwayMl(true);
    setError(null);
    try {
      const res = await dispatchProjectToMlModel(selectedProject.id, 'manual');
      if (res.data) {
        setLatestHighwayPred(res.data);
      }
      setNotice('Dispatched 21 highway-level features to ML model.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to dispatch 21 highway features.');
    } finally {
      setSyncingHighwayMl(false);
    }
  }

  async function handleCreateDataset(e: FormEvent) {
    e.preventDefault();
    if (!userProfile) return;
    setSavingDs(true);
    setError(null);
    setNotice(null);
    try {
      await mlService.createDataset(
        {
          name: dsName,
          sourceType: dsSourceType,
          districtScope: dsDistrictScope,
          recordCount: Number(dsRecordCount),
          isSyntheticDemo: dsSourceType === 'synthetic_academic' ? true : dsSynthetic,
        },
        userProfile,
      );
      setDsName('');
      setShowDatasetForm(false);
      setNotice('Dataset registered in local demo store for preprocessing.');
      setDatasets(await mlService.listDatasets());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to register dataset.');
    } finally {
      setSavingDs(false);
    }
  }

  async function handleEvaluateDataset(
    dataset: MlDatasetRecord,
    nextStatus: MlDatasetRecord['validationStatus'],
  ) {
    if (!userProfile) return;
    setEvaluatingDatasetId(dataset.id);
    setError(null);
    setNotice(null);
    try {
      await mlService.evaluateDataset(dataset, nextStatus, userProfile);
      setNotice(`Dataset "${dataset.name}" marked as ${nextStatus} (DEMO simulation).`);
      setDatasets(await mlService.listDatasets());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Dataset evaluation failed.');
    } finally {
      setEvaluatingDatasetId(null);
    }
  }

  const filteredPredictions = predictions.filter(
    (p) => riskFilter === 'all' || p.riskClassification === riskFilter,
  );
  const selectedPrediction =
    predictions.find((p) => p.id === selectedPredictionId) || predictions[0] || null;

  const avgDelayWeeks =
    predictions.length > 0
      ? Number(
          (
            predictions.reduce((acc, p) => acc + p.predictedDelayWeeks, 0) / predictions.length
          ).toFixed(1),
        )
      : 0;
  const highCriticalCount = predictions.filter(
    (p) => p.riskClassification === 'high' || p.riskClassification === 'critical',
  ).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-display text-lg font-semibold text-slate-900">
              ML Delay Prediction &amp; Explainability Workbench
            </h2>
            {isLiveProject ? (
              <LiveBackendBadge label="LIVE FASTAPI · PARCEL ML" />
            ) : (
              <DemoDataBadge label="DEMO DATA · SIMULATED ML" />
            )}
          </div>
          <p className="text-sm text-slate-600 mt-0.5">
            Module 1 (<span className="font-mono text-xs">feature/ml-prediction</span>): Parcel-wise delay
            forecasts, risk classification, SHAP feature attribution, and model evaluation.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx"
            onChange={(e) => void handleWorkbookUpload(e)}
            className="hidden"
          />
          <button
            type="button"
            disabled={uploadingWorkbook}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-emerald-900 bg-emerald-50 border border-emerald-300 hover:bg-emerald-100 disabled:opacity-50 rounded-md"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>{uploadingWorkbook ? 'Uploading...' : 'Upload .xlsx to FastAPI'}</span>
          </button>

          <CorridorProjectSelect
            projects={projects}
            backendProjectIds={backendProjectIds}
            value={activeProjectId || ''}
            onChange={handleProjectSelection}
          />
        </div>
      </div>

      {isLiveProject ? (
        <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-lg flex items-start gap-3">
          <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
          <div className="text-xs text-emerald-950 space-y-1 leading-relaxed">
            <div className="font-semibold">
              LIVE FASTAPI DATA — Showing Uploaded Parcel Predictions ({activeProjectId})
            </div>
            <p>{status?.notice}</p>
          </div>
        </div>
      ) : (
        <div className="p-4 bg-amber-50 border border-amber-200 rounded-lg flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
          <div className="text-xs text-amber-900 space-y-1 leading-relaxed">
            <div className="font-semibold">
              DEMO DATA NOTICE — Placeholder ML Outputs Only
            </div>
            <p>
              {status?.notice ||
                'Displayed delay durations, confidence scores, and SHAP attributions are synthetic demonstration placeholders until the Python FastAPI ML service is connected.'}
            </p>
          </div>
        </div>
      )}

      <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg flex items-start gap-2.5 text-xs text-slate-700">
        <ShieldCheck className="w-4 h-4 text-emerald-800 shrink-0 mt-0.5" />
        <div>
          <span className="font-semibold text-slate-900">RBAC Data Isolation: </span>
          ML Prediction views are decoupled from official legal, title, and compensation disbursement mutations.
        </div>
      </div>

      {error && (
        <div className="p-3 bg-rose-50 border border-rose-200 rounded-md text-sm text-rose-800">
          {error}
        </div>
      )}
      {notice && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-md text-sm text-emerald-900">
          {notice}
        </div>
      )}

      {/* Summary KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">Scored Parcels</span>
            {isLiveProject ? <LiveBackendBadge compact /> : <DemoDataBadge compact />}
          </div>
          <div className="font-mono text-2xl font-semibold text-slate-900 mt-1 tabular-nums">
            {loading ? '—' : predictions.length}
          </div>
          <div className="text-xs text-slate-500 mt-1">In selected corridor</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">
              {isLiveProject ? 'Avg. Predicted Delay' : 'Avg. Simulated Delay'}
            </span>
            {isLiveProject ? <LiveBackendBadge compact /> : <DemoDataBadge compact />}
          </div>
          <div className="font-mono text-2xl font-semibold text-amber-700 mt-1 tabular-nums">
            {loading ? '—' : `${avgDelayWeeks} wks`}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            {isLiveProject ? 'Computed from FastAPI parcel delays' : 'Placeholder mock average'}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">High / Critical Risk</span>
            {isLiveProject ? <LiveBackendBadge compact /> : <DemoDataBadge compact />}
          </div>
          <div className="font-mono text-2xl font-semibold text-rose-700 mt-1 tabular-nums">
            {loading ? '—' : highCriticalCount}
          </div>
          <div className="text-xs text-slate-500 mt-1">Parcels needing mitigation</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="text-xs font-medium text-slate-500">Registered Datasets</div>
          <div className="font-mono text-2xl font-semibold text-slate-900 mt-1 tabular-nums">
            {loading ? '—' : datasets.length}
          </div>
          <div className="text-xs text-slate-500 mt-1">Validation &amp; preprocessing queue</div>
        </div>
      </div>

      {/* Sub-tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-2">
        {[
          { id: 'predictions', label: 'Parcel Delay Predictions' },
          { id: 'explainability', label: 'Explainable Prediction (SHAP)' },
          { id: 'evaluation', label: 'Model Evaluation' },
          { id: 'datasets', label: 'Dataset Registry' },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id as MlTab)}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors ${
              activeTab === tab.id
                ? 'bg-emerald-800 text-white'
                : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {activeTab === 'predictions' && (
        <div className="space-y-6">
          <HighwayMlDispatchCard
            record={latestHighwayPred}
            dispatching={syncingHighwayMl}
            onManualSync={selectedProject ? handleSyncHighwayFeatures : undefined}
          />

          {/* Corridor Delay Advisory Trigger */}
          <section className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <Cpu className="w-4 h-4 text-emerald-800" />
                  <h3 className="font-display text-base font-semibold text-slate-900">
                    Corridor-Level Delay Advisory Check
                  </h3>
                  <DemoDataBadge compact />
                </div>
                <p className="text-xs text-slate-500">
                  Adapter mode: <span className="font-mono font-medium">demo_mock</span> (swap in{' '}
                  <span className="font-mono">src/services/mlService.ts</span>)
                </p>
              </div>
              <button
                type="button"
                disabled={!activeProjectId || runningAdvisory}
                onClick={() => void handleRunAdvisory()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-emerald-800 hover:bg-emerald-900 disabled:opacity-50 rounded-md"
              >
                <Play className="w-3.5 h-3.5" />
                <span>{runningAdvisory ? 'Simulating...' : 'Run Corridor Advisory'}</span>
              </button>
            </div>

            {advisory && activeProjectId && (
              <div className="pt-3 border-t border-slate-200 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <div className="p-3 bg-slate-50 border border-slate-200 rounded">
                    <span className="text-slate-500 block">Simulated Corridor Delay</span>
                    <span className="font-mono text-sm font-semibold text-slate-900">
                      {advisory.predictedDelayWeeks !== null
                        ? `${advisory.predictedDelayWeeks} weeks (DEMO)`
                        : 'Not evaluated'}
                    </span>
                  </div>
                  <div className="p-3 bg-slate-50 border border-slate-200 rounded">
                    <span className="text-slate-500 block">Qualitative Risk Band</span>
                    <span className="font-mono text-sm font-semibold text-amber-800 capitalize">
                      {advisory.qualitativeRiskBand}
                    </span>
                  </div>
                  <div className="p-3 bg-slate-50 border border-slate-200 rounded">
                    <span className="text-slate-500 block">Model Accuracy Claimed</span>
                    <span className="font-mono text-sm font-semibold text-slate-900">
                      None (Demo Mode)
                    </span>
                  </div>
                </div>
                <div className="divide-y divide-slate-200 border border-slate-200 rounded">
                  {advisory.contributingFactors.map((f) => (
                    <div key={f.factor} className="p-2.5 text-xs">
                      <div className="font-medium text-slate-900">{f.factor}</div>
                      <div className="text-slate-600 mt-0.5">{f.weightNote}</div>
                    </div>
                  ))}
                </div>
                <p className="text-xs text-slate-500">{advisory.disclaimer}</p>
              </div>
            )}
          </section>

          {/* Parcel-Wise Predictions Table */}
          <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-emerald-800" />
                <h3 className="font-display text-base font-semibold text-slate-900">
                  Parcel-Wise Delay Predictions ({filteredPredictions.length})
                </h3>
                <DemoDataBadge compact />
              </div>

              <select
                aria-label="Filter predictions by risk classification"
                value={riskFilter}
                onChange={(e) => setRiskFilter(e.target.value as 'all' | RiskLevel)}
                className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
              >
                <option value="all">All Risk Classifications</option>
                <option value="low">Low Risk</option>
                <option value="medium">Medium Risk</option>
                <option value="high">High Risk</option>
                <option value="critical">Critical Risk</option>
              </select>
            </div>

            {filteredPredictions.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                No parcel predictions match the selected corridor and risk filter.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-medium">
                      <th className="py-2.5 px-4">Survey No. &amp; Village</th>
                      <th className="py-2.5 px-3 text-right">Predicted Delay (DEMO)</th>
                      <th className="py-2.5 px-3 text-right">90% Interval</th>
                      <th className="py-2.5 px-3">Risk Class</th>
                      <th className="py-2.5 px-3">Primary Bottleneck</th>
                      <th className="py-2.5 px-4 text-right">Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {filteredPredictions.map((pred) => (
                      <tr
                        key={pred.id}
                        className={
                          pred.id === selectedPrediction?.id ? 'bg-emerald-50/50' : 'hover:bg-slate-50'
                        }
                      >
                        <td className="py-3 px-4">
                          <div className="font-mono font-semibold text-slate-900">
                            {pred.surveyNumber || pred.parcelId || 'Corridor'}
                          </div>
                          <div className="text-slate-500">{pred.village || 'Corridor Scope'}</div>
                        </td>
                        <td className="py-3 px-3 text-right font-mono font-semibold text-slate-900 tabular-nums">
                          {pred.predictedDelayWeeks} wks
                        </td>
                        <td className="py-3 px-3 text-right font-mono text-slate-600 tabular-nums">
                          [{pred.confidenceIntervalWeeks[0]}–{pred.confidenceIntervalWeeks[1]} wks]
                        </td>
                        <td className="py-3 px-3">
                          <span
                            className={`inline-block px-2 py-0.5 rounded border font-medium capitalize ${
                              RISK_BADGE_CLASSES[pred.riskClassification]
                            }`}
                          >
                            {pred.riskClassification}
                          </span>
                        </td>
                        <td className="py-3 px-3 text-slate-700 max-w-xs">{pred.primaryBottleneck}</td>
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedPredictionId(pred.id);
                              setActiveTab('explainability');
                            }}
                            className="px-2.5 py-1 font-medium text-emerald-800 border border-emerald-200 hover:bg-emerald-50 rounded"
                          >
                            Inspect SHAP
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      {activeTab === 'explainability' && (
        <section className="bg-white border border-slate-200 rounded-lg p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200">
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-display text-base font-semibold text-slate-900">
                  Explainable Prediction Result Details (SHAP Drivers)
                </h3>
                <DemoDataBadge compact />
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Feature-level week contributions explaining simulated delay risk for individual parcels.
              </p>
            </div>

            {predictions.length > 0 && (
              <select
                aria-label="Select Parcel Prediction"
                value={selectedPrediction?.id || ''}
                onChange={(e) => setSelectedPredictionId(e.target.value)}
                className="px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
              >
                {predictions.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.surveyNumber || p.id} — {p.predictedDelayWeeks} wks ({p.riskClassification})
                  </option>
                ))}
              </select>
            )}
          </div>

          {!selectedPrediction ? (
            <p className="text-sm text-slate-500">No prediction selected.</p>
          ) : (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
                <div className="p-3 bg-slate-50 border border-slate-200 rounded">
                  <span className="text-slate-500 block">Survey Parcel</span>
                  <span className="font-mono font-semibold text-slate-900">
                    {selectedPrediction.surveyNumber || 'Corridor'} ({selectedPrediction.village})
                  </span>
                </div>
                <div className="p-3 bg-slate-50 border border-slate-200 rounded">
                  <span className="text-slate-500 block">Predicted Delay (DEMO)</span>
                  <span className="font-mono font-semibold text-slate-900">
                    {selectedPrediction.predictedDelayWeeks} weeks
                  </span>
                </div>
                <div className="p-3 bg-slate-50 border border-slate-200 rounded">
                  <span className="text-slate-500 block">Simulated Confidence</span>
                  <span className="font-mono font-semibold text-slate-900">
                    {Math.round(selectedPrediction.confidenceScore * 100)}%
                  </span>
                </div>
                <div className="p-3 bg-slate-50 border border-slate-200 rounded">
                  <span className="text-slate-500 block">Model Identifier</span>
                  <span className="font-mono font-semibold text-slate-900">
                    {selectedPrediction.modelName}
                  </span>
                </div>
              </div>

              <div className="space-y-3">
                <div className="text-xs font-semibold text-slate-700">
                  SHAP Feature Impact Breakdown (Weeks)
                </div>
                {selectedPrediction.shapDrivers.map((drv) => {
                  const pct = Math.min(100, Math.round((Math.abs(drv.impactWeeks) / 15) * 100));
                  const isPositive = drv.direction === 'increases_delay';
                  return (
                    <div
                      key={drv.feature}
                      className="p-3 border border-slate-200 rounded-md space-y-1.5"
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-slate-900">{drv.feature}</span>
                        <span
                          className={`font-mono font-semibold ${
                            isPositive ? 'text-rose-700' : 'text-emerald-700'
                          }`}
                        >
                          {isPositive ? '+' : ''}
                          {drv.impactWeeks.toFixed(1)} wks
                        </span>
                      </div>
                      <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            isPositive ? 'bg-rose-600' : 'bg-emerald-700'
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <div className="text-xs text-slate-600">{drv.weightNote}</div>
                    </div>
                  );
                })}
              </div>

              <p className="text-xs text-slate-500">{selectedPrediction.disclaimer}</p>
            </div>
          )}
        </section>
      )}

      {activeTab === 'evaluation' && (
        <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-emerald-800" />
              <h3 className="font-display text-base font-semibold text-slate-900">
                Model Evaluation &amp; Benchmark Comparison
              </h3>
              <DemoDataBadge compact />
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-medium">
                  <th className="py-2.5 px-4">Candidate Model</th>
                  <th className="py-2.5 px-3">Evaluation Scope</th>
                  <th className="py-2.5 px-3 text-right">MAE (wks)</th>
                  <th className="py-2.5 px-3 text-right">RMSE (wks)</th>
                  <th className="py-2.5 px-3 text-right">R²</th>
                  <th className="py-2.5 px-3 text-right">Risk F1</th>
                  <th className="py-2.5 px-4">Status Note</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {evaluations.map((m) => (
                  <tr key={m.modelName} className="hover:bg-slate-50">
                    <td className="py-3 px-4 font-medium text-slate-900">{m.modelName}</td>
                    <td className="py-3 px-3 text-slate-600">{m.datasetScope}</td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">{m.maeWeeks}</td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">{m.rmseWeeks}</td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">{m.r2Score}</td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">
                      {m.f1RiskClassification}
                    </td>
                    <td className="py-3 px-4 text-slate-500">{m.note}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {activeTab === 'datasets' && (
        <section className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4 pb-3 border-b border-slate-200">
            <div className="flex items-center gap-2">
              <Database className="w-4 h-4 text-emerald-800" />
              <div>
                <h3 className="font-display text-base font-semibold text-slate-900">
                  Dataset Registry, Validation &amp; Pipeline Monitoring
                </h3>
                <p className="text-xs text-slate-500">
                  Register approved corridor extracts or synthetic academic datasets for preprocessing validation.
                </p>
              </div>
            </div>

            {canCreateDataset && (
              <button
                type="button"
                onClick={() => setShowDatasetForm((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-emerald-800 hover:bg-emerald-900 rounded-md"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{showDatasetForm ? 'Cancel' : 'Import Dataset'}</span>
              </button>
            )}
          </div>

          {showDatasetForm && canCreateDataset && (
            <form
              onSubmit={(e) => void handleCreateDataset(e)}
              className="p-4 bg-slate-50 border border-slate-200 rounded-md space-y-4"
            >
              <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
                <div className="md:col-span-2">
                  <label className="block font-medium text-slate-700 mb-1">Dataset Name</label>
                  <input
                    type="text"
                    required
                    minLength={3}
                    maxLength={140}
                    placeholder="Synthetic Mandya–Mysuru Parcel Feature Matrix v2"
                    value={dsName}
                    onChange={(e) => setDsName(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Source Classification</label>
                  <select
                    value={dsSourceType}
                    onChange={(e) =>
                      setDsSourceType(e.target.value as MlDatasetRecord['sourceType'])
                    }
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
                  >
                    <option value="synthetic_academic">Synthetic Academic Dataset</option>
                    <option value="approved_corridor_extract">Approved Corridor Extract</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Record Count</label>
                  <input
                    type="number"
                    min={1}
                    max={1000000}
                    required
                    value={dsRecordCount}
                    onChange={(e) => setDsRecordCount(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-md"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="block font-medium text-slate-700 mb-1">District Scope</label>
                  <input
                    type="text"
                    required
                    value={dsDistrictScope}
                    onChange={(e) => setDsDistrictScope(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
                  />
                </div>
                <div className="md:col-span-2 flex items-end pb-2">
                  <label className="inline-flex items-center gap-2 text-slate-700">
                    <input
                      type="checkbox"
                      checked={dsSourceType === 'synthetic_academic' ? true : dsSynthetic}
                      disabled={dsSourceType === 'synthetic_academic'}
                      onChange={(e) => setDsSynthetic(e.target.checked)}
                      className="rounded border-slate-300 text-emerald-800"
                    />
                    <span>Label clearly as Synthetic / Academic Demonstration Data</span>
                  </label>
                </div>
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={savingDs}
                  className="px-4 py-2 text-xs font-medium text-white bg-emerald-800 hover:bg-emerald-900 rounded-md"
                >
                  {savingDs ? 'Registering...' : 'Save Dataset Record'}
                </button>
              </div>
            </form>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 font-medium">
                  <th className="py-2.5 px-3">Dataset Name</th>
                  <th className="py-2.5 px-3">Source &amp; Scope</th>
                  <th className="py-2.5 px-3 text-right">Rows</th>
                  <th className="py-2.5 px-3">Pipeline Status</th>
                  <th className="py-2.5 px-3">Evaluation Summary</th>
                  <th className="py-2.5 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {datasets.map((ds) => (
                  <tr key={ds.id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-3 font-medium text-slate-900">
                      {ds.name}
                      {ds.isSyntheticDemo && (
                        <span className="ml-2 text-amber-700 font-normal">· Synthetic</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-slate-600">
                      <div>
                        {ds.sourceType === 'synthetic_academic'
                          ? 'Synthetic Academic'
                          : 'Approved Corridor Extract'}
                      </div>
                      <div className="text-[11px] text-slate-500">{ds.districtScope}</div>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {ds.recordCount.toLocaleString()}
                    </td>
                    <td className="py-2.5 px-3 font-medium capitalize">
                      {ds.validationStatus.replace(/_/g, ' ')}
                    </td>
                    <td className="py-2.5 px-3 text-slate-600 max-w-xs">
                      {ds.lastEvaluatedSummary || 'Awaiting local preprocessing check'}
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      {canEvaluateDataset ? (
                        <div className="inline-flex items-center gap-1.5">
                          {ds.validationStatus === 'pending_validation' && (
                            <button
                              type="button"
                              disabled={evaluatingDatasetId === ds.id}
                              onClick={() => void handleEvaluateDataset(ds, 'validated')}
                              className="px-2.5 py-1 font-medium text-sky-800 border border-sky-200 hover:bg-sky-50 rounded"
                            >
                              Validate
                            </button>
                          )}
                          {ds.validationStatus !== 'preprocessed' && (
                            <button
                              type="button"
                              disabled={evaluatingDatasetId === ds.id}
                              onClick={() => void handleEvaluateDataset(ds, 'preprocessed')}
                              className="px-2.5 py-1 font-medium text-white bg-emerald-800 hover:bg-emerald-900 rounded"
                            >
                              Preprocess
                            </button>
                          )}
                        </div>
                      ) : (
                        <span className="text-slate-400">Read-only</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
