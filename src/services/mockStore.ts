import {
  DEMO_OFFICERS,
  INITIAL_ALIGNMENTS,
  INITIAL_AUDIT_LOGS,
  INITIAL_COMMUNICATIONS,
  INITIAL_COMPENSATION,
  INITIAL_CORRIDORS,
  INITIAL_DELAY_PREDICTIONS,
  INITIAL_DOCUMENTS,
  INITIAL_LANDOWNERS,
  INITIAL_LEGAL_CASES,
  INITIAL_ML_DATASETS,
  INITIAL_OBJECTIONS,
  INITIAL_PARCELS,
  INITIAL_PROJECTS,
  INITIAL_RISK_ASSESSMENTS,
  INITIAL_ROAD_CONFIGS,
  INITIAL_ROLE_PERMISSIONS,
  INITIAL_ROLE_REQUESTS,
} from '../data/mockData';
import type {
  AuditLogEntry,
  CommunicationRecord,
  CompensationRecord,
  Corridor,
  DelayPrediction,
  Document,
  HighwayMlPredictionRecord,
  Landowner,
  LegalCaseRecord,
  MlDatasetRecord,
  ObjectionRecord,
  Officer,
  Parcel,
  Project,
  RiskAssessment,
  RoadAlignment,
  RoadConfigurationRecord,
  RolePermissionRecord,
  RoleRequest,
} from '../types';

export interface MockStoreState {
  version: number;
  demoSeeded: boolean;
  officers: Officer[];
  rolePermissions: RolePermissionRecord[];
  roleRequests: RoleRequest[];
  projects: Project[];
  alignments: RoadAlignment[];
  roadConfigs: RoadConfigurationRecord[];
  corridors: Corridor[];
  parcels: Parcel[];
  landowners: Landowner[];
  documents: Document[];
  objections: ObjectionRecord[];
  communications: CommunicationRecord[];
  legalCases: LegalCaseRecord[];
  compensationRecords: CompensationRecord[];
  mlDatasets: MlDatasetRecord[];
  delayPredictions: DelayPrediction[];
  highwayMlPredictions: HighwayMlPredictionRecord[];
  riskAssessments: RiskAssessment[];
  auditLogs: AuditLogEntry[];
}

const STORAGE_KEY = 'bhoomisetu_frontend_demo_store_v1';
const STORE_VERSION = 1;

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export function createInitialStoreState(): MockStoreState {
  return {
    version: STORE_VERSION,
    demoSeeded: true,
    officers: clone(DEMO_OFFICERS),
    rolePermissions: clone(INITIAL_ROLE_PERMISSIONS),
    roleRequests: clone(INITIAL_ROLE_REQUESTS),
    projects: clone(INITIAL_PROJECTS),
    alignments: clone(INITIAL_ALIGNMENTS),
    roadConfigs: clone(INITIAL_ROAD_CONFIGS),
    corridors: clone(INITIAL_CORRIDORS),
    parcels: clone(INITIAL_PARCELS),
    landowners: clone(INITIAL_LANDOWNERS),
    documents: clone(INITIAL_DOCUMENTS),
    objections: clone(INITIAL_OBJECTIONS),
    communications: clone(INITIAL_COMMUNICATIONS),
    legalCases: clone(INITIAL_LEGAL_CASES),
    compensationRecords: clone(INITIAL_COMPENSATION),
    mlDatasets: clone(INITIAL_ML_DATASETS),
    delayPredictions: clone(INITIAL_DELAY_PREDICTIONS),
    highwayMlPredictions: [],
    riskAssessments: clone(INITIAL_RISK_ASSESSMENTS),
    auditLogs: clone(INITIAL_AUDIT_LOGS),
  };
}

let memoryStore: MockStoreState | null = null;

export function getMockStore(): MockStoreState {
  if (memoryStore) {
    return memoryStore;
  }

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<MockStoreState>;
      if (parsed && parsed.version === STORE_VERSION && Array.isArray(parsed.projects)) {
        memoryStore = {
          ...createInitialStoreState(),
          ...parsed,
        };
        return memoryStore;
      }
    }
  } catch {
    // Fallback to fresh in-memory state if localStorage is unavailable
  }

  memoryStore = createInitialStoreState();
  persistMockStore();
  return memoryStore;
}

export function persistMockStore(): void {
  if (!memoryStore) return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(memoryStore));
  } catch {
    // Ignore storage quota errors in restricted browser environments
  }
}

export function resetMockStore(): MockStoreState {
  memoryStore = createInitialStoreState();
  persistMockStore();
  return memoryStore;
}

export function generateDemoId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}
