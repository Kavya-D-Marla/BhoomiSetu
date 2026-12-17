/**
 * Synthetic GIS Data Types
 * Demarcated as DEMO DATA for testing and prototype purposes only
 */

export type LatLngPoint = { lat: number; lng: number };

export type ParcelRiskCategory = 'low' | 'medium' | 'high' | 'critical';

export type SurveyStatus = 'pending' | 'field_verified' | 'legally_notified' | 'acquired';

export type CompensationStatus = 'pending' | 'assessment' | 'draft_award' | 'confirmed' | 'paid';

export type AcquisitionStatus = 'not_started' | 'planning' | 'survey' | 'notification' | 'declaration' | 'award' | 'possession';

export type DelayStatus = 'on_track' | 'at_risk' | 'delayed' | 'severely_delayed';

export type ObjectionStatus = 'none' | 'open' | 'under_review' | 'resolved' | 'rejected';

export type LitigationStatus = 'none' | 'pending' | 'active_court' | 'settled' | 'withdrawn';

/**
 * Identification Attributes
 */
export interface SyntheticParcelIdentification {
  parcel_id: string;
  project_id: string;
  highway_id: string;
  section_id: string;
  state: string;
  district: string;
  village: string;
  survey_number: string;
}

/**
 * GIS Attributes
 */
export interface SyntheticParcelGIS {
  latitude: number;
  longitude: number;
  geometry: {
    type: 'Polygon' | 'MultiPolygon';
    coordinates: number[][][]; // [[[lng, lat], ...], ...]
  };
  parcel_area_sqm: number;
  parcel_area_acres: number;
  land_type: 'agricultural' | 'residential' | 'commercial' | 'forest' | 'government';
  corridor_distance_m: number; // Distance from centerline
}

/**
 * Land Acquisition Attributes
 */
export interface SyntheticParcelAcquisition {
  landowner_id: string;
  number_of_owners: number;
  survey_status: SurveyStatus;
  compensation_status: CompensationStatus;
  acquisition_status: AcquisitionStatus;
  initial_compensation_estimate?: number; // in INR
  final_compensation_amount?: number;
}

/**
 * Delay and Risk Attributes
 */
export interface SyntheticParcelRiskAndDelay {
  delay_status: DelayStatus;
  actual_delay_days: number;
  risk_score: number; // 0-100
  risk_category: ParcelRiskCategory;
  objection_status: ObjectionStatus;
  litigation_status: LitigationStatus;
  tax_ndp_status?: 'clear' | 'pending' | 'owed' | 'disputed';
  revenue_record_status?: 'matching' | 'mismatch' | 'missing' | 'pending_verification';
}

/**
 * Composite Parcel Record (Personified for export)
 */
export interface SyntheticParcelRecord {
  identification: SyntheticParcelIdentification;
  gis: SyntheticParcelGIS;
  acquisition: SyntheticParcelAcquisition;
  risk_delay: SyntheticParcelRiskAndDelay;

  // Metadata
  data_source: 'SYNTHETIC_DEMO';
  is_synthetic: true;
  generation_timestamp: string;
  random_seed: number | null;
}

/**
 * Generation Configuration
 */
export interface SyntheticParcelGenerationConfig {
  // Location
  state: string;
  district: string;
  village: string;

  // Project/corridor definition
  project_id: string;
  highway_id: string;
  section_id: string;
  corridor_center: { lat: number; lng: number };
  corridor_length_km: number;
  proposed_row_meters: number; // Right of Way width

  // Parcel configuration
  parcel_count: number;
  target_mean_area_sqm: number;
  parcel_variability: number; // 0-1 (0 = uniform, 1 = high variability)
  random_seed: number | null; // null for random generation

  // Risk simulation
  default_risk_level?: ParcelRiskCategory;
  risk_assortment: Partial<Record<ParcelRiskCategory, number>>; // Percentages per category
  risk_variability: number; // 0-1
}

/**
 * Corridor definition for synthetic generation
 */
export interface SyntheticCorridorDefinition {
  id: string;
  project_id: string;
  highway_id: string;
  section_id: string;
  state: string;
  district: string;
  corridor_center: { lat: number; lng: number };
  corridor_length_km: number;
  proposed_row_meters: number;
  corridor_type: 'linear_highway' | 'expressway' | 'state_highway' | 'municipal_road';
}

/**
 * Status and metadata
 */
export interface SyntheticGenerationStatus {
  is_running: boolean;
  progress: number; // 0-100
  message: string;
  total_parcels_generated: number;
  has_errors: boolean;
  error_message?: string;
}

export interface DataQualityReport {
  total_parcels_checked: number;
  issues_count: number;
  issues_by_severity: {
    high: number;
    medium: number;
    low: number;
  };
  issues_by_area: { [key: string]: number };
  issues: Array<{
    severity: 'high' | 'medium' | 'low';
    area: string;
    description: string;
  }>;
}

export interface DatasetStatistics {
  parcel_count: number;
  agricultural_parcel_count: number;
  agricultural_area_hectares: number;
  residential_parcel_count: number;
  residential_area_hectares: number;
  forest_parcel_count: number;
  forest_area_hectares: number;
  total_area_ha: number;
  average_area_ha: number;
  min_area_ha: number;
  max_area_ha: number;
  total_delay_days: number;
  average_delay_days: number;
  min_delay_days: number;
  max_delay_days: number;
  delay_distribution: {
    on_track: number;
    at_risk: number;
    delayed: number;
    severely_delayed: number;
  };
  risk_distribution: {
    low: number;
    medium: number;
    high: number;
    critical: number;
  };
  total_compensation_estimated: number;
  amm_per_lakh: number;
  avg_risk_score: number;
  avg_owners_per_parcel: number;
  avg_cpl_per_parcel: number;
  acquisition_status_breakdown: {
    not_started: number;
    planning: number;
    survey: number;
    notification: number;
  };
}

/**
 * Dataset Generation Result
 */
export interface SyntheticGisDatasetResult {
  metadata: {
    generation_date: string;
    random_seed: number | null;
    state: string;
    district: string;
    project_id: string;
    highway_id: string;
    section_id: string;
    total_parcels: number;
    is_synthetic: boolean;
    data_source: string;
    version: string;
    generation_timestamp?: string;
    file_size_bytes?: number;
  };
  config: {
    corridor_length_km: number;
    proposed_row_meters: number;
    parcel_count: number;
    target_mean_area_sqm: number;
    parcel_variability: number;
    risk_assortment: Partial<Record<ParcelRiskCategory, number>>;
    risk_variability: number;
    data_source?: string;
  };
  parcels: SyntheticParcelRecord[];
  statistics: DatasetStatistics;
  data_quality_report: DataQualityReport;
  data_dictionary: Record<string, any>;
  geojson?: unknown;
  geojson_filename?: string;
  csv?: string;
  csv_filename?: string;
  xlsx_blob?: Blob;
  xlsx_filename?: string;
  data_dictionary_filename?: string;
  data_quality_report_filename?: string;
}
