import type {
  AIAnalysisResult,
  AcquisitionStage,
  ApiResponse,
  ArchitectureStatus,
  Corridor,
  CorridorGenerationResponse,
  DelayPrediction,
  Document,
  DocumentCategory,
  ExpansionDirection,
  GISAnalysisResult,
  GisServiceStatus,
  HighwayMlFeatures,
  HighwayMlPredictionRecord,
  HighwayMlTriggerSource,
  KarnatakaDistrictInfo,
  LandType,
  Landowner,
  LaneCount,
  LatLngPoint,
  LocationSearchResult,
  MlDatasetRecord,
  MlDelayAdvisoryResponse,
  MlServiceStatus,
  ModelEvaluationMetric,
  Officer,
  Parcel,
  Project,
  ProjectType,
  RiskAssessment,
  RiskHeatmapPoint,
  RiskLevel,
  RoadAlignment,
  RoadConfigurationRecord,
  RowMetricsResult,
} from '../types';

/**
 * Module 1 – ML Prediction Service Contract
 * Implementers on `feature/ml-prediction` can swap `mlService` with a FastAPI client
 * without modifying React UI components.
 */
export interface IMlPredictionService {
  getStatus(): Promise<MlServiceStatus>;
  getProjectPredictions(projectId: string): Promise<ApiResponse<DelayPrediction[]>>;
  getRiskAssessment(projectId: string): Promise<ApiResponse<RiskAssessment | null>>;
  getModelEvaluations(): Promise<ApiResponse<ModelEvaluationMetric[]>>;
  evaluateDelayAdvisory(payload: {
    projectId?: string;
    projectType: ProjectType;
    totalLengthKm: number;
    proposedRowMeters: number;
    parcelCount: number;
    riskLevel: RiskLevel;
    acquisitionStage: AcquisitionStage;
  }): Promise<MlDelayAdvisoryResponse>;
  predictHighwayDelay(
    projectId: string,
    projectCode: string,
    features: HighwayMlFeatures,
    triggerSource: HighwayMlTriggerSource,
    parcels?: Parcel[],
  ): Promise<ApiResponse<HighwayMlPredictionRecord>>;
  getLatestHighwayPrediction(projectId: string): Promise<HighwayMlPredictionRecord | null>;
  listDatasets(): Promise<MlDatasetRecord[]>;
  createDataset(
    input: {
      name: string;
      sourceType: MlDatasetRecord['sourceType'];
      districtScope: string;
      recordCount: number;
      isSyntheticDemo: boolean;
    },
    actor: Officer,
  ): Promise<MlDatasetRecord>;
  evaluateDataset(
    dataset: MlDatasetRecord,
    nextStatus: MlDatasetRecord['validationStatus'],
    actor: Officer,
  ): Promise<MlDatasetRecord>;
}

/**
 * Module 2 – GIS Service Contract
 * Implementers on `feature/gis` can swap `gisService` with a PostGIS / GeoServer client
 * without modifying React UI components.
 */
export interface IGisService {
  getStatus(): Promise<GisServiceStatus>;
  getKarnatakaDistricts(): Promise<KarnatakaDistrictInfo[]>;
  searchKarnatakaLocations(
    query: string,
  ): Promise<{ results: LocationSearchResult[]; provider: string }>;
  computeRowMetrics(payload: {
    projectType: ProjectType;
    totalLengthKm: number;
    existingRowMeters: number;
    proposedRowMeters: number;
  }): Promise<RowMetricsResult>;
  generateCorridorGeometry(payload: {
    projectId?: string;
    projectType: ProjectType;
    points: LatLngPoint[];
    existingRowMeters: number;
    proposedRowMeters: number;
    expansionDirection: ExpansionDirection;
    customLeftMeters?: number;
    customRightMeters?: number;
  }): Promise<CorridorGenerationResponse>;
  analyzeCorridor(payload: {
    projectId: string;
    projectType: ProjectType;
    totalLengthKm: number;
    existingRowMeters: number;
    proposedRowMeters: number;
    parcels: Parcel[];
  }): Promise<ApiResponse<GISAnalysisResult>>;
  getRiskHeatmapPoints(projectId?: string): Promise<ApiResponse<RiskHeatmapPoint[]>>;
}

/**
 * Module 3 – AI Service Contract
 * Implementers on `feature/ai` can swap `aiService` with an LLM / OCR / Document AI backend
 * without modifying React UI components.
 */
export interface IAiService {
  getStatus(): Promise<{
    provider: 'llm_api' | 'demo_mock';
    configured: boolean;
    isDemoData: boolean;
    notice: string;
  }>;
  analyzeDocument(
    projectId: string,
    document: Document,
    linkedParcel?: Parcel | null,
  ): Promise<ApiResponse<AIAnalysisResult>>;
  runNaturalLanguageQuery(
    projectId: string,
    queryText: string,
  ): Promise<ApiResponse<AIAnalysisResult>>;
  getProjectRecommendations(
    projectId: string,
  ): Promise<ApiResponse<AIAnalysisResult['recommendations']>>;
}

export type CreateProjectInput = {
  projectCode: string;
  title: string;
  projectType: ProjectType;
  state?: string;
  corridorName: string;
  highwayNumber: string;
  primaryDistrict: string;
  districtsCoveredCount?: number;
  taluk?: string;
  village?: string;
  description?: string;
  acquisitionStartDate?: string;
  targetCompletionDate?: string;
  plannedDurationDays?: number;
  responsibleOfficerUid?: string;
  responsibleOfficerName?: string;
  totalLengthKm: number;
  existingRowMeters: number;
  proposedRowMeters: number;
  acquisitionStage: AcquisitionStage;
  riskLevel: RiskLevel;
  isSyntheticDemo: boolean;
};

export type CreateParcelInput = {
  parcelNumber?: string;
  highwayId?: string;
  areaHectares?: number;
  areaAcres?: number;
  mlFeatures?: HighwayMlFeatures;
  boundaryMismatchFlag?: boolean;
  surveyVerificationNotes?: string;
  verifiedMeasurementSqM?: number;
  surveyNumber: string;
  village: string;
  taluk: string;
  district: string;
  landType: LandType;
  totalAreaSqM: number;
  affectedAreaSqM: number;
  intersectionStatus: Parcel['intersectionStatus'];
  lat: number;
  lng: number;
  isSyntheticDemo: boolean;
  landownerName?: string;
  riskScore?: number;
  polygonRing?: LatLngPoint[];
  chainageStartM?: number;
  chainageEndM?: number;
  corridorSide?: 'LHS' | 'RHS' | 'CENTER';
  estimatedCompensationINR?: number;
  delayDays?: number;
  delayStatus?: string;
  riskCategory?: string;
};

export type CreateDocumentInput = {
  parcelId?: string;
  title: string;
  documentType: DocumentCategory;
  referenceNumber: string;
  isSyntheticDemo: boolean;
};

export type SaveRoadConfigInput = {
  district?: string;
  lanes: LaneCount;
  laneWidthMeters: number;
  medianWidthMeters: number;
  shoulderWidthMeters: number;
  serviceRoadWidthMeters: number;
  drainageRequired: boolean;
  drainageWidthMeters: number;
  existingRowMeters: number;
  proposedRowMeters: number;
  expansionDirection: ExpansionDirection;
  leftOffsetMeters: number;
  rightOffsetMeters: number;
};

export type SaveCorridorInput = Omit<Corridor, 'id' | 'visibility' | 'createdBy' | 'createdAt' | 'updatedAt'>;

export interface ICoreArchitectureProvider {
  getArchitectureStatus(): Promise<ArchitectureStatus>;
  listLandowners(projectId: string): Promise<Landowner[]>;
  listAllParcels(): Promise<Parcel[]>;
  listAllProjectsUnscoped(): Promise<Project[]>;
}
