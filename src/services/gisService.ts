import { KARNATAKA_DISTRICTS, KARNATAKA_TOWNS_CATALOG } from '../data/karnatakaCatalog';
import {
  createDemoSuccessResponse,
  type ApiResponse,
  type CorridorGenerationResponse,
  type ExpansionDirection,
  type GISAnalysisResult,
  type GisServiceStatus,
  type KarnatakaDistrictInfo,
  type LatLngPoint,
  type LocationSearchResult,
  type Parcel,
  type ProjectType,
  type RiskHeatmapPoint,
  type RowMetricsResult,
} from '../types';
import {
  computeAlignmentLengthKm,
  computeAsymmetricOffsets,
  generateCorridorPolygon,
} from '../utils/corridorGeometry';
import type { IGisService } from './contracts';
import { getMockStore } from './mockStore';

/**
 * Module 2 – GIS Service Adapter (LOCAL GEOMETRY + DEMO MOCK IMPLEMENTATION)
 * Branch owner: `feature/gis`
 *
 * Replace `analyzeCorridor`, `searchKarnatakaLocations`, and `getRiskHeatmapPoints`
 * with PostGIS / GeoServer / QGIS Server API calls without changing UI components.
 */
export const gisService: IGisService = {
  async getStatus(): Promise<GisServiceStatus> {
    return {
      provider: 'demo_mock',
      configured: false,
      isDemonstrationMock: true,
      notice:
        'DEMO DATA MODE: PostgreSQL/PostGIS spatial engine is not connected. Running client-side corridor geometry and mock spatial overlays.',
    };
  },

  async getKarnatakaDistricts(): Promise<KarnatakaDistrictInfo[]> {
    return KARNATAKA_DISTRICTS.map((d) => ({ ...d }));
  },

  async searchKarnatakaLocations(
    query: string,
  ): Promise<{ results: LocationSearchResult[]; provider: string }> {
    const clean = query.trim().toLowerCase();
    if (clean.length < 2) {
      return { results: [], provider: 'karnataka_catalog' };
    }
    const matches = KARNATAKA_TOWNS_CATALOG.filter(
      (loc) =>
        loc.name.toLowerCase().includes(clean) || loc.displayName.toLowerCase().includes(clean),
    ).slice(0, 8);

    return {
      results: matches,
      provider: 'karnataka_catalog_local',
    };
  },

  async computeRowMetrics(payload: {
    projectType: ProjectType;
    totalLengthKm: number;
    existingRowMeters: number;
    proposedRowMeters: number;
  }): Promise<RowMetricsResult> {
    const lengthKm = Number(payload.totalLengthKm);
    const existingRow = payload.projectType === 'new_road' ? 0 : Number(payload.existingRowMeters);
    const proposedRow = Number(payload.proposedRowMeters);

    if (!Number.isFinite(lengthKm) || lengthKm <= 0 || lengthKm > 2000) {
      throw new Error('totalLengthKm must be between 0.1 and 2000.');
    }
    if (!Number.isFinite(proposedRow) || proposedRow < 1 || proposedRow > 250) {
      throw new Error('proposedRowMeters must be between 1 and 250.');
    }
    if (payload.projectType === 'highway_expansion' && proposedRow < existingRow) {
      throw new Error('For highway expansion, proposedRowMeters cannot be less than existingRowMeters.');
    }

    const additionalWidthMeters = Math.max(0, Number((proposedRow - existingRow).toFixed(2)));
    const corridorFootprintHectares = Number(((lengthKm * 1000 * proposedRow) / 10000).toFixed(2));
    const additionalAcquisitionHectares = Number(
      ((lengthKm * 1000 * additionalWidthMeters) / 10000).toFixed(2),
    );
    const additionalAcquisitionAcres = Number(
      (additionalAcquisitionHectares * 2.47105).toFixed(2),
    );

    return {
      additionalWidthMeters,
      corridorFootprintHectares,
      additionalAcquisitionHectares,
      additionalAcquisitionAcres,
      disclaimer:
        'DEMO / PRELIMINARY ESTIMATE: Client-side RoW envelope estimate only. Does not represent legally verified acquisition area.',
    };
  },

  async generateCorridorGeometry(payload: {
    projectId?: string;
    projectType: ProjectType;
    points: LatLngPoint[];
    existingRowMeters: number;
    proposedRowMeters: number;
    expansionDirection: ExpansionDirection;
    customLeftMeters?: number;
    customRightMeters?: number;
  }): Promise<CorridorGenerationResponse> {
    const existingRow = payload.projectType === 'new_road' ? 0 : Number(payload.existingRowMeters);
    const proposedRow = Number(payload.proposedRowMeters);
    const lengthKm = computeAlignmentLengthKm(payload.points);
    if (lengthKm <= 0) {
      throw new Error('Alignment length must be greater than 0 km.');
    }

    const { leftOffsetMeters, rightOffsetMeters } = computeAsymmetricOffsets({
      projectType: payload.projectType,
      existingRowMeters: existingRow,
      proposedRowMeters: proposedRow,
      expansionDirection: payload.expansionDirection,
      customLeftMeters: payload.customLeftMeters,
      customRightMeters: payload.customRightMeters,
    });

    const effectiveProposedRow = Number((leftOffsetMeters + rightOffsetMeters).toFixed(2));
    const proposedPoly = generateCorridorPolygon(
      payload.points,
      leftOffsetMeters,
      rightOffsetMeters,
    );

    let existingPolygonRing: LatLngPoint[] | undefined;
    let existingAreaSqM = 0;
    if (payload.projectType === 'highway_expansion' && existingRow > 0) {
      const existingPoly = generateCorridorPolygon(
        payload.points,
        existingRow / 2,
        existingRow / 2,
      );
      existingPolygonRing = existingPoly.polygonRing;
      existingAreaSqM = existingPoly.areaSqM;
    }

    const proposedAreaSqM = proposedPoly.areaSqM;
    const additionalLandSqM = Math.max(0, Number((proposedAreaSqM - existingAreaSqM).toFixed(2)));
    const proposedAreaHectares = Number((proposedAreaSqM / 10000).toFixed(2));
    const existingAreaHectares = Number((existingAreaSqM / 10000).toFixed(2));
    const additionalLandHectares = Number((additionalLandSqM / 10000).toFixed(2));
    const additionalLandAcres = Number((additionalLandHectares * 2.47105).toFixed(2));

    return {
      lengthKm,
      leftOffsetMeters,
      rightOffsetMeters,
      existingRowMeters: existingRow,
      proposedRowMeters: effectiveProposedRow,
      proposedAreaSqM,
      proposedAreaHectares,
      existingAreaSqM,
      existingAreaHectares,
      additionalLandSqM,
      additionalLandHectares,
      additionalLandAcres,
      polygonRing: proposedPoly.polygonRing,
      existingPolygonRing,
      isDemonstrationOutput: true,
      notice: 'DEMO GEOMETRY: Corridor polygon computed client-side (PostGIS not configured).',
      disclaimer:
        'Preliminary planning corridor polygon only. Does not constitute legally confirmed land acquisition or cadastral survey boundary.',
    };
  },

  async analyzeCorridor(payload: {
    projectId: string;
    projectType: ProjectType;
    totalLengthKm: number;
    existingRowMeters: number;
    proposedRowMeters: number;
    parcels: Parcel[];
  }): Promise<ApiResponse<GISAnalysisResult>> {
    const effectiveExisting =
      payload.projectType === 'new_road' ? 0 : payload.existingRowMeters;
    const additionalWidth = Math.max(0, payload.proposedRowMeters - effectiveExisting);
    const bufferAreaHectares = Number(
      ((payload.totalLengthKm * 1000 * payload.proposedRowMeters) / 10000).toFixed(2),
    );
    const additionalLandHectares = Number(
      ((payload.totalLengthKm * 1000 * additionalWidth) / 10000).toFixed(2),
    );
    const additionalLandAcres = Number((additionalLandHectares * 2.47105).toFixed(2));
    const boundaryMismatchCount = payload.parcels.filter((p) => p.boundaryMismatchFlag).length;

    const heatmapHotspots: RiskHeatmapPoint[] = payload.parcels.map((p) => {
      const score = p.riskScore ?? (p.boundaryMismatchFlag ? 75 : 40);
      return {
        id: `heat_${p.id}`,
        label: `${p.surveyNumber} (${p.village})`,
        lat: p.lat,
        lng: p.lng,
        intensity: Number((score / 100).toFixed(2)),
        riskLevel: score >= 85 ? 'critical' : score >= 65 ? 'high' : score >= 45 ? 'medium' : 'low',
        reason:
          p.surveyVerificationNotes ||
          `${p.landType} parcel · ${p.affectedAreaSqM} sq.m affected (${p.intersectionStatus})`,
      };
    });

    return createDemoSuccessResponse(
      {
        projectId: payload.projectId,
        provider: 'demo_mock',
        isDemoData: true,
        isDemonstrationMock: true,
        notice:
          'DEMO DATA: Showing simulated GIS corridor metrics and candidate parcel hotspots (PostGIS not configured).',
        bufferAreaHectares,
        additionalLandHectares,
        additionalLandAcres,
        intersectingCandidateCount: payload.parcels.length,
        boundaryMismatchCount,
        heatmapHotspots,
        legalWarning:
          'GIS spatial intersection identifies candidate parcels only and never represents legally confirmed land acquisition.',
        analyzedAt: new Date().toISOString(),
      },
      'DEMO DATA: Spatial analysis executed using client-side mock GIS adapter.',
    );
  },

  async getRiskHeatmapPoints(projectId?: string): Promise<ApiResponse<RiskHeatmapPoint[]>> {
    const store = getMockStore();
    const parcels = projectId
      ? store.parcels.filter((p) => p.projectId === projectId)
      : store.parcels;

    const points: RiskHeatmapPoint[] = parcels.map((p) => {
      const score = p.riskScore ?? (p.boundaryMismatchFlag ? 75 : 42);
      return {
        id: `hm_${p.id}`,
        label: `Sy. ${p.surveyNumber} — ${p.village}`,
        lat: p.lat,
        lng: p.lng,
        intensity: Number((score / 100).toFixed(2)),
        riskLevel: score >= 85 ? 'critical' : score >= 65 ? 'high' : score >= 45 ? 'medium' : 'low',
        reason:
          p.surveyVerificationNotes ||
          `${p.landType} holding · ${p.affectedAreaSqM.toLocaleString()} sq.m affected`,
      };
    });

    return createDemoSuccessResponse(points, 'DEMO DATA: GIS risk heatmap overlay points.');
  },
};
