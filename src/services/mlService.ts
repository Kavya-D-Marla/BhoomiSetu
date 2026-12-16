import { DEMO_MODEL_EVALUATION_METRICS } from '../data/mockData';
import {
  createDemoSuccessResponse,
  type AcquisitionStage,
  type ApiResponse,
  type DelayPrediction,
  type MlDatasetRecord,
  type MlDelayAdvisoryResponse,
  type MlServiceStatus,
  type ModelEvaluationMetric,
  type Officer,
  type ProjectType,
  type RiskAssessment,
  type RiskLevel,
} from '../types';
import type { IMlPredictionService } from './contracts';
import { recordAuditLog } from './dataService';
import { generateDemoId, getMockStore, persistMockStore } from './mockStore';

/**
 * Module 1 – ML Prediction Service Adapter (DEMO MOCK IMPLEMENTATION)
 * Branch owner: `feature/ml-prediction`
 *
 * Replace these methods with FastAPI / scikit-learn / XGBoost REST calls
 * without changing any React components in `src/modules/ml-prediction`.
 */
export const mlService: IMlPredictionService = {
  async getStatus(): Promise<MlServiceStatus> {
    return {
      provider: 'demo_mock',
      configured: false,
      isDemonstrationMock: true,
      modelAccuracyClaimed: false,
      notice:
        'DEMO DATA MODE: Python FastAPI ML service is not connected. Displaying simulated parcel delay predictions and placeholder SHAP attributions for frontend development.',
    };
  },

  async getProjectPredictions(projectId: string): Promise<ApiResponse<DelayPrediction[]>> {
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
