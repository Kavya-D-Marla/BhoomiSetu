import { DEMO_MODEL_EVALUATION_METRICS } from '../data/mockData';
import {
  createDemoSuccessResponse,
  createLiveSuccessResponse,
  type AcquisitionStage,
  type ApiResponse,
  type DelayPrediction,
  type Parcel,
  type HighwayMlFeatures,
  type HighwayMlPredictionRecord,
  type HighwayMlTriggerSource,
  type MlDatasetRecord,
  type MlDelayAdvisoryResponse,
  type MlServiceStatus,
  type ModelEvaluationMetric,
  type Officer,
  type ProjectType,
  type RiskAssessment,
  type RiskLevel,
} from '../types';
import {
  API_BASE_URL,
  apiJson,
  checkBackendHealth,
  getBackendDatasetSummary,
  getBackendProjectIds,
} from './apiClient';
import type { IMlPredictionService } from './contracts';
import { recordAuditLog } from './dataService';
import { generateDemoId, getMockStore, persistMockStore } from './mockStore';

interface BackendParcelAnalysis {
  parcel_id: string;
  project_id?: string | null;
  predicted_delay_days?: number | null;
  ml_delay_reasons: string[];
  is_delayed: boolean;
  ai_explanation: string;
  priority?: 'high' | 'medium' | 'low' | null;
}

interface BackendProjectAnalysisResponse {
  success: boolean;
  message?: string | null;
  analysis?: {
    project_id: string;
    total_unique_parcels: number;
    delayed_unique_parcels: number;
    non_delayed_unique_parcels: number;
    parcel_analyses: BackendParcelAnalysis[];
  } | null;
}

export interface BackendUploadResult {
  success: boolean;
  message: string;
  source_filename: string;
  total_records: number;
  status: string;
  selected_sheet: string;
}

function mapParcelAnalysisToPrediction(
  parcel: BackendParcelAnalysis,
  fallbackProjectId: string,
): DelayPrediction {
  const delayDays = Math.max(0, parcel.predicted_delay_days ?? 0);
  const predictedWeeks = Math.round((delayDays / 7) * 10) / 10;
  const riskClassification: RiskLevel = !parcel.is_delayed
    ? 'low'
    : parcel.priority === 'high' || delayDays >= 90
      ? 'high'
      : parcel.priority === 'medium' || delayDays >= 30
        ? 'medium'
        : 'low';

  return {
    id: `live_pred_${parcel.parcel_id}`,
    projectId: parcel.project_id || fallbackProjectId,
    parcelId: parcel.parcel_id,
    surveyNumber: parcel.parcel_id,
    village: undefined,
    provider: 'fastapi',
    isDemoData: false,
    modelName: 'Two-Stage Parcel Delay Model (FastAPI Backend)',
    predictedDelayWeeks: predictedWeeks,
    confidenceIntervalWeeks: [
      Math.max(0, Math.round((predictedWeeks - 1.5) * 10) / 10),
      Math.round((predictedWeeks + 2) * 10) / 10,
    ],
    confidenceScore: 0.8,
    riskClassification,
    primaryBottleneck: parcel.ml_delay_reasons[0] || parcel.ai_explanation,
    shapDrivers: parcel.ml_delay_reasons.map((reason) => ({
      feature: reason,
      impactWeeks: Math.max(1, Math.round((predictedWeeks / Math.max(1, parcel.ml_delay_reasons.length)) * 10) / 10),
      direction: 'increases_delay' as const,
      weightNote: `Reported ML delay indicator: ${reason}`,
    })),
    disclaimer:
      'Live prediction record loaded from FastAPI backend. Officer verification required before statutory actions.',
    generatedAt: new Date().toISOString(),
  };
}

export async function listBackendProjects(): Promise<string[]> {
  return getBackendProjectIds();
}

export async function uploadMlDatasetWorkbook(file: File): Promise<BackendUploadResult> {
  const formData = new FormData();
  formData.append('file', file);
  return apiJson<BackendUploadResult>(
    '/api/ai/dataset/upload',
    {
      method: 'POST',
      body: formData,
    },
    15000,
  );
}

/**
 * Module 1 – ML Prediction Service Adapter
 * Connects to the FastAPI backend (`VITE_AI_API_URL`, default http://127.0.0.1:8000)
 * when available, with automatic fallback to local mockStore for offline/demo projects.
 */
export const mlService: IMlPredictionService = {
  async getStatus(): Promise<MlServiceStatus> {
    const healthy = await checkBackendHealth();
    if (healthy) {
      const summary = await getBackendDatasetSummary();
      if (summary?.success) {
        return {
          provider: 'fastapi',
          configured: true,
          isDemonstrationMock: false,
          modelAccuracyClaimed: false,
          notice: `LIVE ML BACKEND (${API_BASE_URL}): Loaded ${summary.stats.unique_parcels} unique parcels (${summary.stats.delayed_unique_parcels} delayed) from ${summary.source_filename || 'uploaded workbook'}.`,
        };
      }
      return {
        provider: 'fastapi',
        configured: false,
        isDemonstrationMock: true,
        modelAccuracyClaimed: false,
        notice: `FASTAPI BACKEND ONLINE (${API_BASE_URL}): Upload delayed_landowners_predicted.xlsx to /api/ai/dataset/upload to view live predictions (showing local demo placeholders meanwhile).`,
      };
    }

    const mlApiBaseUrl = import.meta.env.VITE_ML_API_BASE_URL?.trim();
    if (mlApiBaseUrl) {
      return {
        provider: 'fastapi',
        configured: true,
        isDemonstrationMock: false,
        modelAccuracyClaimed: false,
        notice: `Connected to FastAPI ML service at ${mlApiBaseUrl}.`,
      };
    }
    return {
      provider: 'demo_mock',
      configured: false,
      isDemonstrationMock: true,
      modelAccuracyClaimed: false,
      notice:
        'AI backend unavailable. Predictions use demo data when live inference is unavailable.',
    };
  },

  async getProjectPredictions(projectId: string): Promise<ApiResponse<DelayPrediction[]>> {
    try {
      const summary = await getBackendDatasetSummary();
      if (summary?.success) {
        const res = await apiJson<BackendProjectAnalysisResponse>(
          `/api/ai/analysis/project/${encodeURIComponent(projectId)}`,
          { method: 'POST' },
          8000,
        );
        if (res.success && res.analysis?.parcel_analyses?.length) {
          const rows = res.analysis.parcel_analyses.map((p) =>
            mapParcelAnalysisToPrediction(p, projectId),
          );
          return createLiveSuccessResponse(
            rows,
            `LIVE ML PREDICTIONS: Loaded ${rows.length} parcel record(s) for ${projectId} from ${API_BASE_URL}.`,
          );
        }
      }
    } catch {
      // Fall back cleanly to local demo predictions if offline or projectId is local-only.
    }

    const store = getMockStore();
    const rows = store.delayPredictions
      .filter((p) => p.projectId === projectId)
      .map((p) => ({ ...p, isDemoData: true }));

    // Synthesize demo predictions for any newly added parcels without an explicit mock entry
    const projectParcels = store.parcels.filter((par) => par.projectId === projectId);
    for (const parcel of projectParcels) {
      if (!rows.some((r) => r.parcelId === parcel.id)) {
        const baseWeeks =
          parcel.landType === 'forest'
            ? 28
            : parcel.boundaryMismatchFlag
              ? 15
              : parcel.intersectionStatus === 'acquired'
                ? 1
                : 8;
        const riskClassification: RiskLevel =
          baseWeeks >= 20 ? 'critical' : baseWeeks >= 12 ? 'high' : baseWeeks >= 6 ? 'medium' : 'low';
        rows.push({
          id: `pred_${parcel.id}`,
          projectId,
          parcelId: parcel.id,
          surveyNumber: parcel.surveyNumber,
          village: parcel.village,
          provider: 'demo_mock',
          isDemoData: true,
          modelName: 'XGBoost-Delay-v0 (DEMO SIMULATION)',
          predictedDelayWeeks: baseWeeks,
          confidenceIntervalWeeks: [Math.max(1, baseWeeks - 3), baseWeeks + 5],
          confidenceScore: 0.75,
          riskClassification,
          primaryBottleneck: parcel.boundaryMismatchFlag
            ? 'Survey boundary mismatch pending field reconciliation'
            : `Standard ${parcel.landType} parcel workflow`,
          shapDrivers: [
            {
              feature: `Land Type (${parcel.landType})`,
              impactWeeks: parcel.landType === 'forest' ? 10.5 : 3.2,
              direction: 'increases_delay',
              weightNote: `Land classification impact for ${parcel.landType} parcel`,
            },
            {
              feature: 'Boundary Mismatch Status',
              impactWeeks: parcel.boundaryMismatchFlag ? 5.4 : -1.5,
              direction: parcel.boundaryMismatchFlag ? 'increases_delay' : 'reduces_delay',
              weightNote: parcel.boundaryMismatchFlag
                ? 'Mismatch flagged in survey verification'
                : 'No boundary mismatch reported',
            },
          ],
          disclaimer:
            'DEMO DATA: Simulated delay prediction generated locally for frontend testing. Not an actual ML model prediction.',
          generatedAt: new Date().toISOString(),
        });
      }
    }

    return createDemoSuccessResponse(
      rows,
      'DEMO DATA: Parcel-wise delay predictions are simulated placeholders.',
    );
  },

  async getRiskAssessment(projectId: string): Promise<ApiResponse<RiskAssessment | null>> {
    const store = getMockStore();
    const existing = store.riskAssessments.find((r) => r.projectId === projectId);
    if (existing) {
      return createDemoSuccessResponse(
        { ...existing, isDemoData: true },
        'DEMO DATA: Corridor risk assessment is simulated.',
      );
    }

    const project = store.projects.find((p) => p.id === projectId);
    if (!project) {
      return createDemoSuccessResponse(null);
    }

    const parcels = store.parcels.filter((p) => p.projectId === projectId);
    const mismatches = parcels.filter((p) => p.boundaryMismatchFlag).length;
    const openObjs = store.objections.filter(
      (o) => o.projectId === projectId && (o.status === 'open' || o.status === 'under_review'),
    ).length;
    const activeStays = store.legalCases.filter(
      (l) => l.projectId === projectId && l.stayOrderActive,
    ).length;

    const scoreMap: Record<RiskLevel, number> = {
      low: 28,
      medium: 52,
      high: 74,
      critical: 90,
    };

    return createDemoSuccessResponse(
      {
        id: `risk_${projectId}`,
        projectId,
        overallRiskScore: scoreMap[project.riskLevel],
        riskLevel: project.riskLevel,
        surveyRiskScore: Math.min(95, 30 + mismatches * 20),
        legalRiskScore: Math.min(95, 25 + activeStays * 35),
        objectionRiskScore: Math.min(95, 20 + openObjs * 22),
        environmentalRiskScore: parcels.some((p) => p.landType === 'forest') ? 85 : 22,
        compensationRiskScore: 45,
        activeStayOrders: activeStays,
        openObjections: openObjs,
        boundaryMismatches: mismatches,
        keyFindings: [
          `${parcels.length} parcel(s) registered in corridor scope; ${mismatches} boundary mismatch(es).`,
          `${activeStays} active court stay order(s) and ${openObjs} unresolved objection(s).`,
        ],
        mitigationPriority:
          activeStays > 0
            ? 'Prioritize stay vacation legal filings and compliance affidavits.'
            : 'Complete field survey verification for remaining GIS candidate parcels.',
        isDemoData: true,
        assessedAt: new Date().toISOString(),
      },
      'DEMO DATA: Computed dynamically from local mock records.',
    );
  },

  async getModelEvaluations(): Promise<ApiResponse<ModelEvaluationMetric[]>> {
    return createDemoSuccessResponse(
      DEMO_MODEL_EVALUATION_METRICS.map((m) => ({ ...m, isDemoData: true })),
      'DEMO DATA: Placeholder model evaluation benchmark metrics.',
    );
  },

  async evaluateDelayAdvisory(payload: {
    projectId?: string;
    projectType: ProjectType;
    totalLengthKm: number;
    proposedRowMeters: number;
    parcelCount: number;
    riskLevel: RiskLevel;
    acquisitionStage: AcquisitionStage;
  }): Promise<MlDelayAdvisoryResponse> {
    const riskWeeks: Record<RiskLevel, number> = {
      low: 6,
      medium: 12,
      high: 20,
      critical: 32,
    };
    const bandMap: Record<RiskLevel, MlDelayAdvisoryResponse['qualitativeRiskBand']> = {
      low: 'low',
      medium: 'moderate',
      high: 'elevated',
      critical: 'elevated',
    };

    return {
      provider: 'demo_mock',
      isDemonstrationMock: true,
      isDemoData: true,
      modelAccuracyClaimed: false,
      notice:
        'DEMO DATA: Simulated delay advisory returned by local mock adapter (FastAPI ML service not connected).',
      predictedDelayWeeks: riskWeeks[payload.riskLevel],
      qualitativeRiskBand: bandMap[payload.riskLevel],
      contributingFactors: [
        {
          factor: 'Corridor Classification & RoW Width',
          weightNote: `${payload.projectType === 'new_road' ? 'New alignment' : 'Highway expansion'} · ${payload.proposedRowMeters} m proposed RoW across ${payload.totalLengthKm} km`,
        },
        {
          factor: 'Current Acquisition Stage',
          weightNote: `Stage "${payload.acquisitionStage}" recorded; statutory notice and hearing windows affect timeline`,
        },
        {
          factor: 'Recorded Parcel Sample',
          weightNote: `${payload.parcelCount} parcel(s) registered in local demo store`,
        },
      ],
      disclaimer:
        'DEMO DATA ONLY: This is a mock advisory output for UI prototyping. No real ML inference or model accuracy is claimed.',
    };
  },

  async predictHighwayDelay(
    projectId: string,
    projectCode: string,
    features: HighwayMlFeatures,
    triggerSource: HighwayMlTriggerSource,
    parcels?: Parcel[],
  ): Promise<ApiResponse<HighwayMlPredictionRecord>> {
    const store = getMockStore();
    const mlApiBaseUrl = import.meta.env.VITE_ML_API_BASE_URL?.trim().replace(/\/$/, '');
    const sentAt = new Date().toISOString();

    // Keep the optional external highway model's aggregate contract intact.
    const rows = mlApiBaseUrl ? [] : (parcels ?? []).flatMap(p => {
      const f = p.mlFeatures;
      if (!f || f.total_parcels !== 1) return [];
      return [{
        district: p.district,
        land_area_acres: f.total_land_area_acres,
        land_type: p.landType[0].toUpperCase() + p.landType.slice(1),
        number_of_owners: f.total_landowners,
        ownership_record_issue: f.ownership_record_issue_count,
        compensation_dispute: f.compensation_dispute_count,
        alignment_or_boundary_objection: f.alignment_objection_count,
        pending_objections_at_prediction: f.pending_objections_at_prediction,
        pending_court_cases_at_prediction: f.pending_court_cases_at_prediction,
        elapsed_days_at_prediction: f.elapsed_days_at_prediction,
        survey_status_at_prediction: f.survey_completed_by_prediction ? 'Completed' : 'Pending',
        compensation_status_at_prediction: f.compensation_completed_by_prediction ? 'Completed' : 'Pending',
        planned_duration_days: f.planned_duration_days,
      }];
    });
    if (mlApiBaseUrl || rows.length) {
      const endpointUrl = mlApiBaseUrl ? `${mlApiBaseUrl}/predict` : `${API_BASE_URL}/api/ml/parcels`;
      try {
        const response = await fetch(endpointUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(mlApiBaseUrl ? features : rows),
        });
        if (!response.ok) {
          throw new Error(`ML API responded with HTTP ${response.status}`);
        }
        const raw = (await response.json()) as Record<string, unknown>;
        const predictedDelayDays =
          typeof raw.predicted_delay_days === 'number'
            ? Math.max(0, Math.round(raw.predicted_delay_days))
            : typeof raw.actual_delay_days === 'number'
              ? Math.max(0, Math.round(raw.actual_delay_days))
              : null;
        const delayStatus: HighwayMlPredictionRecord['delayStatus'] =
          raw.delay_status === 'Delayed' || raw.delay_status === 'On Time'
            ? raw.delay_status
            : predictedDelayDays !== null
              ? predictedDelayDays > 0
                ? 'Delayed'
                : 'On Time'
              : 'Not Evaluated';

        const record: HighwayMlPredictionRecord = {
          id: generateDemoId('hml'),
          projectId,
          projectCode,
          triggerSource,
          provider: 'fastapi',
          isDemoData: false,
          features: { ...features },
          predictedDelayDays,
          delayStatus,
          confidenceScore:
            typeof raw.confidence === 'number'
              ? raw.confidence
              : typeof raw.confidence_score === 'number'
                ? raw.confidence_score
                : undefined,
          endpointUrl,
          notice: rows.length
            ? `Maximum parcel delay across ${rows.length} of ${parcels?.length} parcels. ${raw.delayed_count} predicted delayed. Uses generated GIS attributes.`
            : `Sent 21 highway features to ML model at ${endpointUrl}.`,
          sentAt,
        };
        store.highwayMlPredictions = [
          record,
          ...store.highwayMlPredictions.filter((r) => r.projectId !== projectId),
        ];
        persistMockStore();
        return {
          success: true,
          data: record,
          error: null,
          meta: {
            mode: 'live_api',
            isDemoData: false,
            requestId: record.id,
            timestamp: sentAt,
            notice: record.notice,
          },
        };
      } catch (err) {
        const fallbackMsg = err instanceof Error ? err.message : 'ML API request failed';
        const simulated = buildSimulatedHighwayPrediction(
          projectId,
          projectCode,
          features,
          triggerSource,
          sentAt,
          `FastAPI endpoint (${endpointUrl}) unreachable (${fallbackMsg}); saved 21-feature payload with local demo fallback.`,
        );
        store.highwayMlPredictions = [
          simulated,
          ...store.highwayMlPredictions.filter((r) => r.projectId !== projectId),
        ];
        persistMockStore();
        return createDemoSuccessResponse(simulated, simulated.notice);
      }
    }

    const simulated = buildSimulatedHighwayPrediction(
      projectId,
      projectCode,
      features,
      triggerSource,
      sentAt,
      'DEMO DATA: Dispatched 21 highway features to local ML adapter (set VITE_ML_API_BASE_URL to send to FastAPI).',
    );
    store.highwayMlPredictions = [
      simulated,
      ...store.highwayMlPredictions.filter((r) => r.projectId !== projectId),
    ];
    persistMockStore();
    return createDemoSuccessResponse(simulated, simulated.notice);
  },

  async getLatestHighwayPrediction(projectId: string): Promise<HighwayMlPredictionRecord | null> {
    const found = getMockStore().highwayMlPredictions.find((r) => r.projectId === projectId);
    return found ? { ...found, features: { ...found.features } } : null;
  },

  async listDatasets(): Promise<MlDatasetRecord[]> {
    return getMockStore().mlDatasets.map((d) => ({ ...d }));
  },

  async createDataset(
    input: {
      name: string;
      sourceType: MlDatasetRecord['sourceType'];
      districtScope: string;
      recordCount: number;
      isSyntheticDemo: boolean;
    },
    actor: Officer,
  ): Promise<MlDatasetRecord> {
    const cleanName = input.name.trim().slice(0, 140);
    if (cleanName.length < 3 || input.recordCount < 1) {
      throw new Error('Dataset name (>=3 chars) and positive record count are required.');
    }

    const store = getMockStore();
    const nowIso = new Date().toISOString();
    const record: MlDatasetRecord = {
      id: generateDemoId('ds'),
      name: cleanName,
      sourceType: input.sourceType,
      districtScope: input.districtScope.trim().slice(0, 100),
      recordCount: input.recordCount,
      validationStatus: 'pending_validation',
      isSyntheticDemo: input.isSyntheticDemo,
      createdBy: actor.uid,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    store.mlDatasets.unshift(record);
    persistMockStore();

    await recordAuditLog(
      actor,
      'ML_DATASET_REGISTERED',
      `mlDatasets/${record.id}`,
      `Registered dataset "${record.name}" (${record.recordCount} rows).`,
    );

    return { ...record };
  },

  async evaluateDataset(
    dataset: MlDatasetRecord,
    nextStatus: MlDatasetRecord['validationStatus'],
    actor: Officer,
  ): Promise<MlDatasetRecord> {
    const store = getMockStore();
    const target = store.mlDatasets.find((d) => d.id === dataset.id);
    if (!target) throw new Error('Dataset not found.');

    target.validationStatus = nextStatus;
    target.lastEvaluatedSummary = `DEMO DATA: ${nextStatus.toUpperCase()} locally across ${dataset.recordCount} rows (connect FastAPI ML service for real training/evaluation).`;
    target.updatedAt = new Date().toISOString();
    persistMockStore();

    await recordAuditLog(
      actor,
      'ML_DATASET_EVALUATED',
      `mlDatasets/${dataset.id}`,
      `Updated dataset "${dataset.name}" status to ${nextStatus}.`,
    );

    return { ...target };
  },
};

function buildSimulatedHighwayPrediction(
  projectId: string,
  projectCode: string,
  features: HighwayMlFeatures,
  triggerSource: HighwayMlTriggerSource,
  sentAt: string,
  notice: string,
): HighwayMlPredictionRecord {
  const riskPressure =
    features.ownership_record_issue_count * 4 +
    features.compensation_dispute_count * 6 +
    features.alignment_objection_count * 3 +
    features.pending_objections_at_prediction * 4 +
    features.pending_court_cases_at_prediction * 12 +
    (features.districts_covered_count - 1) * 5 +
    (100 - features.survey_progress_pct_at_prediction) * 0.2 +
    (100 - features.compensation_progress_pct_at_prediction) * 0.25;

  const isDelayed = riskPressure >= 35;
  const predictedDelayDays = isDelayed ? Math.max(7, Math.round(riskPressure * 1.4)) : 0;

  return {
    id: generateDemoId('hml'),
    projectId,
    projectCode,
    triggerSource,
    provider: 'demo_mock',
    isDemoData: true,
    features: { ...features },
    predictedDelayDays,
    delayStatus: isDelayed ? 'Delayed' : 'On Time',
    confidenceScore: 0.78,
    notice,
    sentAt,
  };
}
