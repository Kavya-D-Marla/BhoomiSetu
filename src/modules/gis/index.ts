// Main module
export { GisModule, type GisTab } from './GisModule';

// TypeScript types
export type {
  SyntheticParcelRecord,
  SyntheticParcelGenerationConfig,
  SyntheticCorridorDefinition,
  SyntheticGisDatasetResult,
  SyntheticParcelIdentification,
  SyntheticParcelGIS,
  SyntheticParcelAcquisition,
  SyntheticParcelRiskAndDelay,
} from './types/syntheticGIS';

// Services
export { generateSyntheticParcels } from './services/syntheticParcelGenerator';
export {
  generateSyntheticGISDataset,
  exportToCSV,
  exportToGeoJSON,
  generateMarkdownReport,
} from './services/syntheticGISDatasetGenerator';

// Components
export { SyntheticParcelGeneratorPanel } from './components/SyntheticParcelGeneratorPanel';
export { RoadCorridorParcelMap } from './components/RoadCorridorParcelMap';
export { AdditionalLandParcelMap } from './components/AdditionalLandParcelMap';

// Road Corridor & Parcel Division
export * from './types/roadCorridor';
export { ROAD_CORRIDOR_PRESETS } from './services/roadCorridorPresets';
export { generateRoadParcelDivision } from './services/roadParcelDivisionService';
