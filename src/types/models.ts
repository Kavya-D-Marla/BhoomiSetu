import {
  DEFAULT_ROLE_PERMISSIONS,
  REQUESTABLE_ROLES,
  USER_ROLES,
  hasModulePermission,
  normalizeUserRole,
  roleToSlug,
  sanitizeRoleMatrixForRole,
  type ModulePermissionSet,
  type PermissionAction,
  type RbacModule,
  type RolePermissionMatrix,
  type UserRole,
} from './rbac';

export {
  DEFAULT_ROLE_PERMISSIONS,
  REQUESTABLE_ROLES,
  USER_ROLES,
  hasModulePermission,
  normalizeUserRole,
  roleToSlug,
  sanitizeRoleMatrixForRole,
  type ModulePermissionSet,
  type PermissionAction,
  type RbacModule,
  type RolePermissionMatrix,
  type UserRole,
};

export type UserStatus = 'active' | 'pending' | 'suspended';
export type RoleApprovalStatus = 'pending' | 'approved' | 'rejected';
export type ProjectType = 'new_road' | 'highway_expansion';

export type AcquisitionStage =
  | 'planning'
  | 'notification_4_1'
  | 'survey_verification'
  | 'declaration_6_1'
  | 'award_compensation'
  | 'possession_complete';

export type RiskLevel = 'low' | 'medium' | 'high' | 'critical';

export type LandType =
  | 'agricultural'
  | 'residential'
  | 'commercial'
  | 'industrial'
  | 'mixed'
  | 'forest'
  | 'government';

export type IntersectionStatus =
  | 'gis_candidate'
  | 'field_verified'
  | 'legally_notified'
  | 'acquired';

export type ExpansionDirection = 'left' | 'right' | 'both' | 'custom';
export type LaneCount = 2 | 4 | 6 | 8;

export interface LatLngPoint {
  lat: number;
  lng: number;
}

export interface RoleCapabilityMatrix {
  role: UserRole;
  summary: string;
  canManageUsers: boolean;
  canCreateProjects: boolean;
  canEditProjects: boolean;
  canVerifySurvey: boolean;
  canUpdateAcquisition: boolean;
  canManageLegal: boolean;
  canManageCompensation: boolean;
  canManageAiAnalytics: boolean;
  canApproveOfficialComms: boolean;
  isReadOnly: boolean;
}

export function buildCapabilitiesFromPermissions(
  role: UserRole,
  matrix: RolePermissionMatrix,
): RoleCapabilityMatrix {
  const isReadOnly = role === 'Auditor / Read-Only Officer';
  return {
    role,
    summary: '',
    canManageUsers: matrix.role_management.update || matrix.role_management.approve,
    canCreateProjects: matrix.projects.create,
    canEditProjects: matrix.projects.update,
    canVerifySurvey: matrix.parcels.verify || matrix.parcels.update,
    canUpdateAcquisition: matrix.acquisition.update || matrix.acquisition.approve,
    canManageLegal: matrix.legal.create || matrix.legal.update || matrix.legal.approve,
    canManageCompensation:
      matrix.compensation.create || matrix.compensation.update || matrix.compensation.approve,
    canManageAiAnalytics: matrix.ai_analytics.create || matrix.ai_analytics.update,
    canApproveOfficialComms: matrix.acquisition.sendNotifications || matrix.acquisition.approve,
    isReadOnly,
  };
}

/**
 * Core Officer / User Profile contract
 */
export interface Officer {
  uid: string;
  displayName: string;
  email?: string;
  phone?: string;
  officeLocation?: string;
  role: UserRole;
  designation: string;
  assignedDistrict: string;
  assignedDistricts?: string[];
  assignedProjects?: string[];
  wideAccess?: boolean;
  status: UserStatus;
  roleApprovalStatus?: RoleApprovalStatus;
  lastLoginAt?: string;
  createdAt?: string;
  updatedAt?: string;
}

export type UserProfile = Officer;
export type OfficerDirectoryEntry = Officer;

export interface UserPrivateInfo {
  uid: string;
  email: string;
  phone?: string;
  officeLocation?: string;
  updatedAt?: string;
}

export interface RolePermissionRecord {
  id: string;
  role: UserRole;
  permissions: RolePermissionMatrix;
  updatedBy?: string;
  updatedAt?: string;
}

export interface RoleRequest {
  id: string;
  uid: string;
  requesterName: string;
  requestedRole: Exclude<UserRole, 'System Administrator'>;
  district: string;
  justification: string;
  status: 'pending' | 'approved' | 'rejected';
  reviewedBy?: string;
  createdAt?: string;
  updatedAt?: string;
}

/**
 * Core Project contract
 */
export interface Project {
  id: string;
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
  visibility: 'department' | 'restricted';
  isSyntheticDemo: boolean;
  ownerId: string;
  createdAt?: string;
  updatedAt?: string;
}

export type AcquisitionProject = Project;

/**
 * Core Landowner contract
 */
export interface Landowner {
  id: string;
  projectId: string;
  parcelId: string;
  surveyNumber: string;
  fullName: string;
  khataNumber: string;
  contactChannel: 'registered_post' | 'gram_sabha_notice' | 'sms_advisory' | 'email';
  ownershipSharePercent: number;
  consentStatus: 'pending' | 'consented' | 'objected' | 'litigation';
  kycVerified: boolean;
  isSyntheticDemo: boolean;
}

/**
 * Core Parcel contract
 */
export interface Parcel {
  id: string;
  projectId: string;
  parcelNumber?: string;
  highwayId?: string;
  areaHectares?: number;
  areaAcres?: number;
  mlFeatures?: HighwayMlFeatures;
  surveyNumber: string;
  village: string;
  taluk: string;
  district: string;
  landType: LandType;
  totalAreaSqM: number;
  affectedAreaSqM: number;
  intersectionStatus: IntersectionStatus;
  boundaryMismatchFlag?: boolean;
  surveyVerificationNotes?: string;
  verifiedMeasurementSqM?: number;
  landownerId?: string;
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
  lat: number;
  lng: number;
  isSyntheticDemo: boolean;
  createdBy: string;
  createdAt?: string;
  updatedAt?: string;
}

export type ParcelRecord = Parcel;

/**
 * Core RoadAlignment contract
 */
export interface RoadAlignment {
  id: string;
  projectId: string;
  district?: string;
  name: string;
  points: LatLngPoint[];
  lengthKm: number;
  visibility: 'department' | 'restricted';
  isSyntheticDemo: boolean;
  createdBy: string;
  createdAt?: string;
  updatedAt?: string;
}

export type AlignmentRecord = RoadAlignment;

export interface RoadConfigurationRecord {
  id: string;
  projectId: string;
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
  visibility: 'department' | 'restricted';
  updatedBy: string;
  createdAt?: string;
  updatedAt?: string;
}

/**
 * Core Corridor contract
 */
export interface Corridor {
  id: string;
  projectId: string;
  district?: string;
  alignmentId: string;
  roadConfigId: string;
  expansionDirection: ExpansionDirection;
  leftOffsetMeters: number;
  rightOffsetMeters: number;
  existingRowMeters: number;
  proposedRowMeters: number;
  alignmentLengthKm: number;
  proposedAreaSqM: number;
  proposedAreaHectares: number;
  existingAreaSqM: number;
  existingAreaHectares: number;
  additionalLandSqM: number;
  additionalLandHectares: number;
  additionalLandAcres: number;
  polygonRing: LatLngPoint[];
  existingPolygonRing?: LatLngPoint[];
  isDemonstrationOutput: boolean;
  visibility: 'department' | 'restricted';
  createdBy: string;
  createdAt?: string;
  updatedAt?: string;
}

export type CorridorGeometryRecord = Corridor;

export interface LocationSearchResult {
  name: string;
  displayName: string;
  lat: number;
  lng: number;
  source: 'karnataka_catalog' | 'osm_nominatim' | 'india_catalog';
}

export interface RiskHeatmapPoint {
  id: string;
  label: string;
  lat: number;
  lng: number;
  intensity: number; // 0 to 1
  riskLevel: RiskLevel;
  reason: string;
}

/**
 * Core GISAnalysisResult contract (Module 2 - GIS)
 */
export interface GISAnalysisResult {
  projectId: string;
  provider: 'postgis' | 'demo_mock';
  isDemoData: boolean;
  isDemonstrationMock: boolean;
  notice: string;
  bufferAreaHectares: number;
  additionalLandHectares: number;
  additionalLandAcres: number;
  intersectingCandidateCount: number;
  boundaryMismatchCount: number;
  heatmapHotspots: RiskHeatmapPoint[];
  legalWarning: string;
  analyzedAt: string;
}

export type GisCorridorAnalysisResponse = GISAnalysisResult;

export interface GisServiceStatus {
  provider: 'postgis' | 'demo_mock';
  configured: boolean;
  isDemonstrationMock: boolean;
  notice: string;
}

export interface ShapFeatureDriver {
  feature: string;
  impactWeeks: number;
  direction: 'increases_delay' | 'reduces_delay';
  weightNote: string;
}

/**
 * Core DelayPrediction contract (Module 1 - ML Prediction)
 */
export interface DelayPrediction {
  id: string;
  projectId: string;
  parcelId?: string;
  surveyNumber?: string;
  village?: string;
  provider: 'fastapi' | 'demo_mock';
  isDemoData: boolean;
  modelName: string;
  predictedDelayWeeks: number;
  confidenceIntervalWeeks: [number, number];
  confidenceScore: number; // 0..1
  riskClassification: RiskLevel;
  primaryBottleneck: string;
  shapDrivers: ShapFeatureDriver[];
  disclaimer: string;
  generatedAt: string;
}

export interface ModelEvaluationMetric {
  modelName: string;
  datasetScope: string;
  maeWeeks: number;
  rmseWeeks: number;
  r2Score: number;
  f1RiskClassification: number;
  isDemoData: boolean;
  note: string;
}

export interface MlServiceStatus {
  provider: 'fastapi' | 'demo_mock';
  configured: boolean;
  isDemonstrationMock: boolean;
  modelAccuracyClaimed: boolean;
  notice: string;
}

export interface MlDelayAdvisoryResponse {
  provider: 'fastapi' | 'demo_mock';
  isDemonstrationMock: boolean;
  isDemoData: boolean;
  modelAccuracyClaimed: boolean;
  notice: string;
  predictedDelayWeeks: number | null;
  qualitativeRiskBand: 'low' | 'moderate' | 'elevated' | 'not_evaluated';
  contributingFactors: { factor: string; weightNote: string }[];
  disclaimer: string;
}

/**
 * Exact 21-feature highway-level input payload expected by the ML delay model.
 */
export interface HighwayMlFeatures {
  districts_covered_count: number;
  primary_district: string;
  total_land_area_acres: number;
  total_parcels: number;
  total_landowners: number;
  agricultural_pct: number;
  residential_pct: number;
  commercial_pct: number;
  industrial_pct: number;
  mixed_pct: number;
  ownership_record_issue_count: number;
  compensation_dispute_count: number;
  alignment_objection_count: number;
  pending_objections_at_prediction: number;
  pending_court_cases_at_prediction: number;
  elapsed_days_at_prediction: number;
  survey_progress_pct_at_prediction: number;
  survey_completed_by_prediction: 0 | 1;
  compensation_progress_pct_at_prediction: number;
  compensation_completed_by_prediction: 0 | 1;
  planned_duration_days: number;
}

export type HighwayMlTriggerSource = 'alignment_save' | 'corridor_generate' | 'manual';

export interface HighwayMlPredictionRecord {
  id: string;
  projectId: string;
  projectCode: string;
  triggerSource: HighwayMlTriggerSource;
  provider: 'fastapi' | 'demo_mock';
  isDemoData: boolean;
  features: HighwayMlFeatures;
  predictedDelayDays: number | null;
  delayStatus: 'Delayed' | 'On Time' | 'Not Evaluated';
  confidenceScore?: number;
  endpointUrl?: string;
  notice: string;
  sentAt: string;
}

/**
 * Core RiskAssessment contract
 */
export interface RiskAssessment {
  id: string;
  projectId: string;
  overallRiskScore: number; // 0..100
  riskLevel: RiskLevel;
  surveyRiskScore: number;
  legalRiskScore: number;
  objectionRiskScore: number;
  environmentalRiskScore: number;
  compensationRiskScore: number;
  activeStayOrders: number;
  openObjections: number;
  boundaryMismatches: number;
  keyFindings: string[];
  mitigationPriority: string;
  isDemoData: boolean;
  assessedAt: string;
}

export type DocumentCategory =
  | 'rtc_pahani'
  | 'mutation_register'
  | 'survey_sketch'
  | 'notification_draft'
  | 'owner_consent'
  | 'court_order'
  | 'other';

export type DocumentVerificationStatus = 'pending_verification' | 'verified' | 'rejected';

/**
 * Core Document contract
 */
export interface Document {
  id: string;
  projectId: string;
  parcelId?: string;
  title: string;
  documentType: DocumentCategory;
  referenceNumber: string;
  storagePath?: string;
  fileName?: string;
  fileSizeBytes?: number;
  mimeType?: string;
  verificationStatus: DocumentVerificationStatus;
  verifiedBy?: string;
  ocrExtractedText?: string;
  ocrConfidence?: number;
  isSyntheticDemo: boolean;
  uploadedBy: string;
  createdAt?: string;
  updatedAt?: string;
}

export type ProjectDocumentRecord = Document;

export interface OcrExtractionField {
  field: string;
  extractedValue: string;
  registryValue: string;
  matchesRegistry: boolean;
  confidence: number;
}

export interface DocumentVerificationCheck {
  checkName: string;
  status: 'passed' | 'warning' | 'requires_officer_review';
  detail: string;
}

/**
 * Core AIAnalysisResult contract (Module 3 - AI)
 */
export interface AIAnalysisResult {
  id: string;
  projectId: string;
  documentId?: string;
  queryText: string;
  summary: string;
  ocrFields: OcrExtractionField[];
  verificationChecks: DocumentVerificationCheck[];
  recommendations: {
    id: string;
    priority: 'high' | 'medium' | 'low';
    category: 'survey' | 'legal' | 'compensation' | 'stakeholder';
    title: string;
    rationale: string;
    humanApprovalRequired: boolean;
  }[];
  isDemoData: boolean;
  disclaimer: string;
  generatedAt: string;
}

export interface ObjectionRecord {
  id: string;
  projectId: string;
  parcelId?: string;
  landownerName: string;
  objectionCategory: 'boundary' | 'valuation' | 'ownership' | 'environmental' | 'statutory_sec15';
  summary: string;
  status: 'open' | 'under_review' | 'resolved' | 'rejected';
  resolutionNotes?: string;
  reviewedBy?: string;
  isSyntheticDemo: boolean;
  createdBy: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface CommunicationRecord {
  id: string;
  projectId: string;
  parcelId?: string;
  recipientName: string;
  channel: 'registered_post' | 'gram_sabha_notice' | 'sms_advisory' | 'email';
  subject: string;
  messageBody: string;
  status: 'draft' | 'approved_sent';
  approvedBy?: string;
  isSyntheticDemo: boolean;
  createdBy: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface LegalCaseRecord {
  id: string;
  projectId: string;
  parcelId?: string;
  caseNumber: string;
  courtName: string;
  disputeType: 'title_conflict' | 'compensation_reference' | 'stay_petition' | 'boundary_litigation';
  stayOrderActive: boolean;
  clearanceStatus: 'pending_review' | 'cleared' | 'blocked_by_stay';
  summary: string;
  legalNotes?: string;
  decidedBy?: string;
  isSyntheticDemo: boolean;
  createdBy: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface CompensationRecord {
  id: string;
  projectId: string;
  parcelId?: string;
  surveyNumber: string;
  verifiedAreaSqM: number;
  guidanceValuePerSqM: number;
  assessedAmountInr: number;
  solatiumAndInterestInr: number;
  totalAwardInr: number;
  paymentStatus: 'assessed' | 'pending_approval' | 'approved' | 'disbursed' | 'disputed';
  disputeNote?: string;
  approvedBy?: string;
  isSyntheticDemo: boolean;
  createdBy: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface MlDatasetRecord {
  id: string;
  name: string;
  sourceType: 'approved_corridor_extract' | 'synthetic_academic';
  districtScope: string;
  recordCount: number;
  validationStatus: 'pending_validation' | 'validated' | 'preprocessed';
  lastEvaluatedSummary?: string;
  isSyntheticDemo: boolean;
  createdBy: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface AuditLogEntry {
  id: string;
  actorUid: string;
  actorName?: string;
  actorRole: string;
  action: string;
  targetPath: string;
  summary: string;
  previousValue?: string;
  newValue?: string;
  createdAt?: string;
}

export interface KarnatakaDistrictInfo {
  name: string;
  division: 'Bengaluru' | 'Mysuru' | 'Belagavi' | 'Kalaburagi';
  centerLat: number;
  centerLng: number;
}

export interface ArchitectureStatus {
  phase: string;
  services: {
    localDemoAuth: boolean;
    localMockStore: boolean;
    documentMockStorage: boolean;
    postgisSpatialEngine: boolean;
    fastApiMlService: boolean;
    aiAssistantAdapter: boolean;
  };
  modes: {
    gisProvider: 'postgis' | 'demo_mock';
    mlProvider: 'fastapi' | 'demo_mock';
    aiProvider: 'llm_api' | 'demo_mock';
  };
  mlAccuracyClaimed: boolean;
}

export interface RowMetricsResult {
  additionalWidthMeters: number;
  corridorFootprintHectares: number;
  additionalAcquisitionHectares: number;
  additionalAcquisitionAcres: number;
  disclaimer: string;
}

export interface CorridorGenerationResponse {
  lengthKm: number;
  leftOffsetMeters: number;
  rightOffsetMeters: number;
  existingRowMeters: number;
  proposedRowMeters: number;
  proposedAreaSqM: number;
  proposedAreaHectares: number;
  existingAreaSqM: number;
  existingAreaHectares: number;
  additionalLandSqM: number;
  additionalLandHectares: number;
  additionalLandAcres: number;
  polygonRing: LatLngPoint[];
  existingPolygonRing?: LatLngPoint[];
  isDemonstrationOutput: boolean;
  notice: string;
  disclaimer: string;
}

export const DOCUMENT_TYPE_LABELS: Record<DocumentCategory, string> = {
  rtc_pahani: 'RTC / Pahani Extract',
  mutation_register: 'Mutation Register (MR)',
  survey_sketch: 'Tippan / Survey Sketch',
  notification_draft: 'Acquisition Notification Draft',
  owner_consent: 'Landowner Consent / Objection',
  court_order: 'Court / Legal Order',
  other: 'Supporting Engineering Record',
};

export const FIELD_BOUNDS = {
  projectCodePattern: /^[A-Z0-9_\-]+$/,
  idPattern: /^[a-zA-Z0-9_\-]+$/,
  maxTitleLength: 160,
  maxCodeLength: 40,
  maxNameLength: 100,
  maxDistrictLength: 80,
  maxJustificationLength: 500,
  karnatakaLatMin: 11.0,
  karnatakaLatMax: 19.0,
  karnatakaLngMin: 73.0,
  karnatakaLngMax: 79.0,
  indiaLatMin: 6.5,
  indiaLatMax: 37.5,
  indiaLngMin: 68.0,
  indiaLngMax: 97.5,
};

export const STAGE_LABELS: Record<AcquisitionStage, string> = {
  planning: '01. Alignment & RoW Planning',
  notification_4_1: '02. Preliminary Notification (Sec 11 / 4(1))',
  survey_verification: '03. Joint Measurement & Survey',
  declaration_6_1: '04. Final Declaration (Sec 19 / 6(1))',
  award_compensation: '05. Award & Compensation',
  possession_complete: '06. Possession & Handover',
};

export const INTERSECTION_STATUS_LABELS: Record<IntersectionStatus, string> = {
  gis_candidate: 'GIS Candidate (Unverified)',
  field_verified: 'Field Survey Verified',
  legally_notified: 'Legally Notified',
  acquired: 'Legally Acquired',
};
