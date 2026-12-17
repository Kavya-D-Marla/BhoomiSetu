/**
 * Road Corridor and Parcel Division Types
 *
 * Facilitates mapping road corridors from start to end points
 * and dividing Right-of-Way (RoW) buffers into contiguous cadastral parcels.
 * DEMO DATA ONLY - for academic civil engineering & GIS simulation.
 */

import type { LatLngPoint, ParcelRiskCategory, AcquisitionStatus, DelayStatus } from './syntheticGIS';
import type { HighwayMlFeatures, LandType } from '../../../types/models';

export type { LatLngPoint };

export interface RoadTerminalPoint {
  lat: number;
  lng: number;
  label: string;
  chainageKm: number;
  district?: string;
  state?: string;
}

export interface MilestoneMarker {
  chainageKm: number;
  label: string;
  point: LatLngPoint;
}

export interface RoadCorridorPreset {
  id: string;
  name: string;
  highwayNumber: string;
  state: string;
  district: string;
  description: string;
  startPoint: RoadTerminalPoint;
  endPoint: RoadTerminalPoint;
  waypoints: LatLngPoint[];
  defaultRowMeters: number;
  defaultParcelSpacingMeters: number;
  intermediateVillages: string[];
}

export type ParcelSide = 'LHS' | 'RHS';

export interface DividedCorridorParcel {
  id: string;
  parcelNumber: string; // e.g. "PCL-001", "PCL-002"
  parcelId: string;
  projectId?: string;
  highwayId?: string;
  surveyNumber: string;
  village: string;
  district: string;
  state: string;
  side: ParcelSide;
  chainageStartKm: number;
  chainageEndKm: number;
  chainageStartFormatted: string; // e.g. "Ch 2+400"
  chainageEndFormatted: string;   // e.g. "Ch 2+650"
  frontageMeters: number;         // Length along centerline
  depthMeters: number;            // Distance from centerline to RoW limit
  areaSqM: number;
  areaAcres: number;
  areaHectares: number;
  landType: LandType;
  acquisitionStatus: AcquisitionStatus;
  riskCategory: ParcelRiskCategory;
  riskScore: number;              // 0 - 100
  delayStatus: DelayStatus;
  delayDays: number;
  numberOfOwners: number;
  primaryOwnerName: string;
  estimatedCompensationINR: number; // In Indian Rupees
  litigationStatus: 'none' | 'pending' | 'active_court' | 'settled';
  boundaryMismatch: boolean;
  // GeoJSON coordinate ring [[[lng, lat], ...]]
  geoJsonPolygon: number[][][];
  // Direct Leaflet lat-lng points [[lat, lng], ...]
  leafletCoordinates: [number, number][];
  centroid: LatLngPoint;
  mlFeatures?: HighwayMlFeatures;
}

export interface RoadParcelDivisionResult {
  corridorName: string;
  highwayNumber: string;
  state: string;
  district: string;
  startPoint: RoadTerminalPoint;
  endPoint: RoadTerminalPoint;
  alignmentPoints: LatLngPoint[];
  milestones: MilestoneMarker[];
  totalLengthKm: number;
  proposedRowMeters: number;
  leftOffsetMeters: number;
  rightOffsetMeters: number;
  corridorBufferPolygon: LatLngPoint[];
  bufferAreaSqM: number;
  bufferAreaHectares: number;
  bufferAreaAcres: number;
  parcels: DividedCorridorParcel[];
  lhsParcelsCount: number;
  rhsParcelsCount: number;
  totalParcelsCount: number;
  totalCompensationINR: number;
  criticalRiskCount: number;
  highRiskCount: number;
  mediumRiskCount: number;
  lowRiskCount: number;
  totalLandownersCount: number;
  generationTimestamp: string;
}

export interface RoadDivisionConfig {
  presetId?: string;
  projectId?: string;
  highwayId?: string;
  corridorName: string;
  highwayNumber: string;
  state: string;
  district: string;
  startPoint: RoadTerminalPoint;
  endPoint: RoadTerminalPoint;
  waypoints: LatLngPoint[];
  /** Uses the saved project geometry verbatim when supplied. */
  alignmentPoints?: LatLngPoint[];
  /** Supports the saved project's asymmetric proposed RoW geometry. */
  leftOffsetMeters?: number;
  rightOffsetMeters?: number;
  proposedRowMeters: number;
  parcelSpacingMeters: number; // e.g. 100m, 150m, 250m
  sidesToDivide: 'both' | 'lhs_only' | 'rhs_only';
  boundaryJitter: boolean;     // Add natural cadastral boundary variance
  randomSeed?: number;
}
