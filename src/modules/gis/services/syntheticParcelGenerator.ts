/**
 * Synthetic Parcel Generator
 *
 * Generates synthetic GIS parcel data for testing and prototype purposes.
 * DEMO DATA ONLY - NOT official government cadastral boundaries.
 *
 * Features:
 * - Generates synthetic road corridors across India
 * - Automatically subdivides corridor areas into parcel polygons
 * - Assigns structured attributes to each parcel
 * - Reproducible generation using random seeds
 */

import type {
  LatLngPoint,
  SyntheticParcelRecord,
  SyntheticParcelGenerationConfig,
  SyntheticCorridorDefinition,
  ParcelRiskCategory,
} from '../types/syntheticGIS';
import { computeAlignmentLengthKm } from '../../../utils/corridorGeometry';

/**
 * Simple PRNG (Pseudo-Random Number Generator) for reproducible results
 */
class Prng {
  private seed: number;

  constructor(seed?: number) {
    this.seed = seed ?? Date.now();
  }

  private next(): number {
    this.seed = (this.seed * 9301 + 49297) % 233280;
    return this.seed / 233280;
  }

  // Uniform distribution [0, 1)
  uniform(): number {
    return this.next();
  }

  // Uniform distribution [min, max)
  uniformRange(min: number, max: number): number {
    return min + this.uniform() * (max - min);
  }

  // Integer distribution [min, max] inclusive
  int(min: number, max: number): number {
    return Math.floor(this.uniform() * (max - min + 1)) + min;
  }

  // Shuffle array
  shuffle<T>(array: T[]): T[] {
    const arr = [...array];
    for (let i = arr.length - 1; i > 0; i--) {
      const j = this.int(0, i);
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }
}

/**
 * Generate a synthetic road corridor within geographic bounds
 */
export function generateSyntheticCorridor(
  corridorDef: SyntheticCorridorDefinition,
  randomSeed?: number,
): {
  centerline: LatLngPoint[];
  corridorGeometry: LatLngPoint[];
  lengthKm: number;
  leftOffsetMeters: number;
  rightOffsetMeters: number;
  areaSqM: number;
} {
  const prng = new Prng(randomSeed ?? Date.now());

  const { corridor_center, corridor_length_km, proposed_row_meters } = corridorDef;
  const { lat, lng } = corridor_center;
  const metersPerDegLat = 111320;
  const metersPerDegLng = 111320 * Math.cos((lat * Math.PI) / 180);

  // Convert corridor length and RoW width into lat/lng degree spans
  const lengthDegLat = (corridor_length_km * 1000) / metersPerDegLat;
  const lengthDegLng = (corridor_length_km * 1000) / metersPerDegLng;
  const rowDegLat = (proposed_row_meters * 2) / metersPerDegLat;
  const rowDegLng = (proposed_row_meters * 2) / metersPerDegLng;

  const deltaLat = Math.max(lengthDegLat * 0.7, rowDegLat * 2, 0.02);
  const deltaLng = Math.max(lengthDegLng * 0.7, rowDegLng * 2, 0.02);

  const minLat = Math.max(8.0, lat - deltaLat / 2);
  const maxLat = Math.min(37.0, lat + deltaLat / 2);
  const minLng = Math.max(68.0, lng - deltaLng / 2);
  const maxLng = Math.min(97.5, lng + deltaLng / 2);

  const geospatialWidthLat = maxLat - minLat || 0.02;
  const geospatialWidthLng = maxLng - minLng || 0.02;

  // Generate centerline (s-curve with natural variations)
  const segments = 5 + prng.int(0, 3);
  const centerline: LatLngPoint[] = [];

  for (let i = 0; i < segments; i++) {
    const progressStart = i / segments;
    const progressEnd = (i + 1) / segments;
    const progressMid = (progressStart + progressEnd) / 2;

    const latStart = minLat + progressStart * geospatialWidthLat;
    const latEnd = minLat + progressEnd * geospatialWidthLat;
    const lngStart = minLng + progressStart * geospatialWidthLng;
    const lngEnd = minLng + progressEnd * geospatialWidthLng;

    const perpDisplacement = (prng.uniform() - 0.5) * 0.12;
    const midLat = minLat + progressMid * geospatialWidthLat + perpDisplacement * geospatialWidthLng;
    const midLng = minLng + progressMid * geospatialWidthLng - perpDisplacement * geospatialWidthLat;

    centerline.push({
      lat: Number(latStart.toFixed(6)),
      lng: Number(lngStart.toFixed(6)),
    });
    centerline.push({
      lat: Number(midLat.toFixed(6)),
      lng: Number(midLng.toFixed(6)),
    });

    if (i === segments - 1) {
      centerline.push({
        lat: Number(latEnd.toFixed(6)),
        lng: Number(lngEnd.toFixed(6)),
      });
    }
  }

  // Reflect if returning shorter way
  if (prng.uniform() > 0.5) {
    centerline.reverse();
  }

  const lengthKm = computeAlignmentLengthKm(centerline);
  const halfRow = proposed_row_meters / 2;

  // Generate corridor polygon (symmetric offsets for simplicity)
  const leftOffsetMeters = halfRow;
  const rightOffsetMeters = halfRow;

  // Simple offset generation using parallel polyline approach
  const corridorPoints = generateCorridorFromCenterline(
    centerline,
    leftOffsetMeters,
    rightOffsetMeters,
    prng,
  );

  const corridorGeometry = corridorPoints;
  const areaSqM = calculatePolygonArea(corridorGeometry);

  return {
    centerline,
    corridorGeometry,
    lengthKm,
    leftOffsetMeters,
    rightOffsetMeters,
    areaSqM,
  };
}

/**
 * Generate corridor geometry from centerline with lateral offsets
 */
function generateCorridorFromCenterline(
  centerline: LatLngPoint[],
  leftOffsetMeters: number,
  rightOffsetMeters: number,
  prng: Prng,
): LatLngPoint[] {
  if (centerline.length < 2) {
    return centerline;
  }

  // Simplify centerline to reduce vertices
  const simplified: LatLngPoint[] = [];
  const segmentLengthThreshold = 0.005; // ~500m in degrees approx

  simplified.push(centerline[0]);
  for (let i = 1; i < centerline.length; i++) {
    const last = simplified[simplified.length - 1];
    const curr = centerline[i];
    const distDeg = Math.hypot(curr.lat - last.lat, curr.lng - last.lng);

    if (distDeg > segmentLengthThreshold) {
      simplified.push(curr);
    }
  }

  // Ensure end point is included
  const lastCenterPt = centerline[centerline.length - 1];
  const lastSimplePt = simplified[simplified.length - 1];
  if (lastSimplePt.lat !== lastCenterPt.lat || lastSimplePt.lng !== lastCenterPt.lng) {
    simplified.push(lastCenterPt);
  }

  if (simplified.length < 2) {
    return centerline;
  }

  // Generate right boundary (positive offset)
  const rightBoundary = generateOffsetLine(simplified, -rightOffsetMeters, prng);

  // Generate left boundary (negative offset)
  const leftBoundary = generateOffsetLine(simplified, leftOffsetMeters, prng);

  // Combine into polygon ring (closed ring)
  const corridorPolygon = [...rightBoundary, ...[...leftBoundary].reverse(), rightBoundary[0]];

  return corridorPolygon;
}

/**
 * Generate offset line parallel to a polyline
 */
function generateOffsetLine(
  points: LatLngPoint[],
  offsetMeters: number,
  prng: Prng,
): LatLngPoint[] {
  if (points.length === 0) return [];

  const refLat = points.reduce((sum, p) => sum + p.lat, 0) / points.length;
  const refLng = points.reduce((sum, p) => sum + p.lng, 0) / points.length;
  const metersPerDegLat = 111320;
  const metersPerDegLng = 111320 * Math.cos((refLat * Math.PI) / 180);

  const toXY = (p: LatLngPoint) => ({
    x: (p.lng - refLng) * metersPerDegLng,
    y: (p.lat - refLat) * metersPerDegLat,
  });

  const toLatLng = (xy: { x: number; y: number }) => ({
    lat: Number((refLat + xy.y / metersPerDegLat).toFixed(6)),
    lng: Number((refLng + xy.x / metersPerDegLng).toFixed(6)),
  });

  // Transform to XY
  const xyPoints = points.map(toXY);

  // Calculate normals and offsets
  const offsets: { x: number; y: number }[] = [];

  for (let i = 0; i < xyPoints.length; i++) {
    const curr = xyPoints[i];
    const prev = xyPoints[i - 1] ?? curr;
    const next = xyPoints[i + 1] ?? curr;

    const dx1 = curr.x - prev.x;
    const dy1 = curr.y - prev.y;
    const len1 = Math.hypot(dx1, dy1) || 1;

    const dx2 = next.x - curr.x;
    const dy2 = next.y - curr.y;
    const len2 = Math.hypot(dx2, dy2) || 1;

    // Average normal
    const nx = (-dy1 / len1 - dy2 / len2) / 2;
    const ny = (dx1 / len1 + dx2 / len2) / 2;
    const nLen = Math.hypot(nx, ny);

    if (nLen > 0) {
      offsets.push({
        x: curr.x + (nx / nLen) * offsetMeters,
        y: curr.y + (ny / nLen) * offsetMeters,
      });
    } else {
      offsets.push(curr);
    }
  }

  // Add some natural wobble to offsets
  for (let i = 0; i < offsets.length; i++) {
    if (prng.uniform() > 0.7) {
      const wobble = prng.uniformRange(-0.5, 0.5);
      offsets[i].x += wobble;
    }
  }

  const result = offsets.map(toLatLng);

  return result;
}

/**
 * Calculate polygon area in square meters (Cartesian Shoelace formula)
 */
function calculatePolygonArea(points: LatLngPoint[]): number {
  if (points.length < 3) return 0;
  const refLat = points[0].lat;
  const metersPerDegLat = 111320;
  const metersPerDegLng = 111320 * Math.cos((refLat * Math.PI) / 180);

  let twiceArea = 0;
  for (let i = 0; i < points.length; i++) {
    const j = (i + 1) % points.length;
    const xi = points[i].lng * metersPerDegLng;
    const yi = points[i].lat * metersPerDegLat;
    const xj = points[j].lng * metersPerDegLng;
    const yj = points[j].lat * metersPerDegLat;
    twiceArea += xi * yj - xj * yi;
  }

  return Math.abs(twiceArea / 2);
}

/**
 * Helper to compute distance in meters from a point to a polyline
 */
function distanceToPolylineMeters(point: LatLngPoint, polyline: LatLngPoint[]): number {
  if (polyline.length === 0) return 0;
  if (polyline.length === 1) {
    const latDiff = (point.lat - polyline[0].lat) * 111320;
    const lngDiff = (point.lng - polyline[0].lng) * 111320 * Math.cos((point.lat * Math.PI) / 180);
    return Math.hypot(latDiff, lngDiff);
  }

  let minDist = Infinity;
  const pLat = point.lat;
  const pLng = point.lng;
  const cosLat = Math.cos((pLat * Math.PI) / 180);

  for (let i = 0; i < polyline.length - 1; i++) {
    const a = polyline[i];
    const b = polyline[i + 1];

    const ax = a.lng * 111320 * cosLat;
    const ay = a.lat * 111320;
    const bx = b.lng * 111320 * cosLat;
    const by = b.lat * 111320;
    const px = pLng * 111320 * cosLat;
    const py = pLat * 111320;

    const dx = bx - ax;
    const dy = by - ay;
    const segLenSq = dx * dx + dy * dy;

    let dist: number;
    if (segLenSq === 0) {
      dist = Math.hypot(px - ax, py - ay);
    } else {
      const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / segLenSq));
      const projX = ax + t * dx;
      const projY = ay + t * dy;
      dist = Math.hypot(px - projX, py - projY);
    }
    if (dist < minDist) minDist = dist;
  }
  return Number(minDist.toFixed(2));
}

/**
 * Generate parcel candidates for a corridor area
 */
export function generateParcelCandidates(
  corridor: {
    corridorGeometry: LatLngPoint[];
    areaSqM: number;
    corridor_length_km: number;
  },
  config: SyntheticParcelGenerationConfig,
  randomSeed?: number,
): Array<{
  candidate: LatLngPoint[];
  area_sqm: number;
  distance_to_centerline_m: number;
}> {
  const prng = new Prng(randomSeed ?? Date.now());

  const { corridorGeometry } = corridor;
  const { parcel_count, target_mean_area_sqm, parcel_variability } = config;

  if (corridorGeometry.length === 0) return [];

  // Calculate corridor bounding box
  const latMin = Math.min(...corridorGeometry.map((p) => p.lat));
  const latMax = Math.max(...corridorGeometry.map((p) => p.lat));
  const lngMin = Math.min(...corridorGeometry.map((p) => p.lng));
  const lngMax = Math.max(...corridorGeometry.map((p) => p.lng));

  const refLat = (latMin + latMax) / 2;
  const metersPerDegLat = 111320;
  const metersPerDegLng = 111320 * Math.cos((refLat * Math.PI) / 180);

  const spanLat = latMax - latMin || 0.02;
  const spanLng = lngMax - lngMin || 0.02;

  // Irregular polygon shapes relative to center
  const corners = [
    [[0, -0.5], [-0.4, 0], [-0.5, 0.5], [0.5, 0.5], [0.4, -0.3]],
    [[-0.5, -0.5], [-0.3, 0], [-0.5, 0.5], [0.5, 0.4], [0.3, -0.6]],
    [[0, -0.5], [0.4, 0.1], [0.2, 0.5], [-0.4, 0.4], [-0.6, -0.2]],
    [[-0.4, -0.6], [0.2, -0.5], [0.5, 0.3], [0, 0.5], [-0.6, 0]],
  ];

  const candidates: Array<{
    candidate: LatLngPoint[];
    area_sqm: number;
    distance_to_centerline_m: number;
  }> = [];

  const maxAttempts = parcel_count * 5;

  for (let attempt = 0; attempt < maxAttempts && candidates.length < parcel_count; attempt++) {
    // Target area in square meters
    const areaVaried = Math.max(
      100,
      target_mean_area_sqm * (1 + (prng.uniform() - 0.5) * parcel_variability),
    );
    const sideMeters = Math.sqrt(areaVaried);

    const parcelLatSpan = sideMeters / metersPerDegLat;
    const parcelLngSpan = sideMeters / metersPerDegLng;

    const centerLat = latMin + prng.uniform() * spanLat;
    const centerLng = lngMin + prng.uniform() * spanLng;

    const baseShape = corners[prng.int(0, corners.length - 1)];

    const parcelPoints: LatLngPoint[] = baseShape.map(([x, y]) => ({
      lat: Number((centerLat + y * parcelLatSpan).toFixed(6)),
      lng: Number((centerLng + x * parcelLngSpan).toFixed(6)),
    }));
    // Close polygon ring
    parcelPoints.push({ ...parcelPoints[0] });

    const areaSqm = Number(calculatePolygonArea(parcelPoints).toFixed(2));
    const distToCenterline = Number(prng.uniformRange(0, config.proposed_row_meters * 3).toFixed(2));

    candidates.push({
      candidate: parcelPoints,
      area_sqm: areaSqm,
      distance_to_centerline_m: distToCenterline,
    });
  }

  return candidates;
}

/**
 * Main function: Generate synthetic parcels from corridor configuration
 */
export function generateSyntheticParcels(
  config: SyntheticParcelGenerationConfig,
  randomSeed?: number,
): SyntheticParcelRecord[] {
  const prng = new Prng(randomSeed ?? Date.now());

  // 1. Generate corridor
  const corridor: SyntheticCorridorDefinition = {
    id: `corr_${config.project_id}_${prng.int(10000, 99999)}`,
    project_id: config.project_id,
    highway_id: config.highway_id,
    section_id: config.section_id,
    state: config.state,
    district: config.district,
    corridor_center: config.corridor_center,
    corridor_length_km: config.corridor_length_km,
    proposed_row_meters: config.proposed_row_meters,
    corridor_type: 'linear_highway' as const,
  };

  const corridorResult = generateSyntheticCorridor(corridor, config.random_seed ?? randomSeed);

  // 2. Generate parcel candidates
  const parcelCandidates = generateParcelCandidates(
    {
      corridorGeometry: corridorResult.corridorGeometry,
      areaSqM: corridorResult.areaSqM,
      corridor_length_km: corridorResult.lengthKm,
    },
    config,
    config.random_seed ? Number(config.random_seed) : undefined,
  );

  // 3. Parcels within our target count limit (or use all available)
  const parcelsToGenerate = Math.min(parcelCandidates.length, config.parcel_count);

  const parcels: SyntheticParcelRecord[] = [];
  const village = config.village && config.village.trim() !== '' ? config.village : 'Synthetic Village';

  for (let i = 0; i < parcelsToGenerate; i++) {
    const candidate = parcelCandidates[i];

    // Generate identifier
    const surveyNumber = `SY-${config.section_id}-${prng.int(1000, 9999)}`;

    // Calculate parcel center
    const uniquePoints = candidate.candidate.length > 1 &&
      candidate.candidate[0].lat === candidate.candidate[candidate.candidate.length - 1].lat &&
      candidate.candidate[0].lng === candidate.candidate[candidate.candidate.length - 1].lng
        ? candidate.candidate.slice(0, -1)
        : candidate.candidate;

    const parcelCenterLat =
      uniquePoints.reduce((sum, p) => sum + p.lat, 0) / uniquePoints.length;
    const parcelCenterLng =
      uniquePoints.reduce((sum, p) => sum + p.lng, 0) / uniquePoints.length;

    const distToCenterline = distanceToPolylineMeters(
      { lat: parcelCenterLat, lng: parcelCenterLng },
      corridorResult.centerline,
    );

    // Assign attributes based on risk configuration
    const riskRatios: Record<ParcelRiskCategory, number> = {
      low: config.risk_assortment?.low ?? 0.5,
      medium: config.risk_assortment?.medium ?? 0.3,
      high: config.risk_assortment?.high ?? 0.15,
      critical: config.risk_assortment?.critical ?? 0.05,
    };

    // Single-roll cumulative sampling for risk category
    const roll = prng.uniform();
    let selectedRisk: ParcelRiskCategory = 'low';
    let cumulative = 0;
    const riskOrder: ParcelRiskCategory[] = ['low', 'medium', 'high', 'critical'];
    for (const risk of riskOrder) {
      cumulative += riskRatios[risk] ?? 0;
      if (roll <= cumulative) {
        selectedRisk = risk;
        break;
      }
    }

    // Generate risk score
    const baseRiskScores: Record<ParcelRiskCategory, number> = {
      low: 30,
      medium: 55,
      high: 75,
      critical: 92,
    };
    const baseRiskScore = baseRiskScores[selectedRisk];
    const riskScore = Number(
      Math.min(100, Math.max(0, baseRiskScore + (prng.uniformRange(-15, 15) * (1 - config.risk_variability)))).toFixed(2)
    );

    // Assign acquisition and delay statuses
    const acquisitionStatus =
      riskScore > 80 ? 'not_started' : riskScore > 60 ? 'planning' : riskScore > 40 ? 'survey' : 'notification';
    const delayStatus =
      riskScore < 40 ? 'on_track' : riskScore < 65 ? 'at_risk' : riskScore < 85 ? 'delayed' : 'severely_delayed';
    const delayDays = Number(
      prng.int(0, riskScore > 60 ? 180 : riskScore > 30 ? 60 : 30).toFixed(0),
    );
    const taxNdpStatus = prng.uniform() > 0.8 ? 'owed' : prng.uniform() > 0.15 ? 'clear' : 'pending';

    const parcel: SyntheticParcelRecord = {
      identification: {
        parcel_id: `parcel_${prng.int(10000000, 99999999)}`,
        project_id: config.project_id,
        highway_id: config.highway_id,
        section_id: config.section_id,
        state: config.state,
        district: config.district,
        village: village,
        survey_number: surveyNumber,
      },
      gis: {
        latitude: Number(parcelCenterLat.toFixed(6)),
        longitude: Number(parcelCenterLng.toFixed(6)),
        geometry: {
          type: 'Polygon' as const,
          coordinates: [candidate.candidate.map((p) => [p.lng, p.lat] as [number, number])],
        },
        parcel_area_sqm: candidate.area_sqm,
        parcel_area_acres: Number((candidate.area_sqm / 4046.86).toFixed(4)),
        land_type: prng.uniformRange(0, 1) > 0.6 ? 'agricultural' : prng.uniformRange(0, 1) > 0.3 ? 'residential' : 'forest',
        corridor_distance_m: distToCenterline,
      },
      acquisition: {
        landowner_id: `owner_${prng.int(100000, 999999)}`,
        number_of_owners: prng.int(1, 4),
        survey_status: prng.uniform() > 0.7 ? 'field_verified' : 'pending',
        compensation_status: prng.uniform() > 0.5 ? 'assessment' : prng.uniform() > 0.3 ? 'draft_award' : 'pending',
        acquisition_status: acquisitionStatus,
        initial_compensation_estimate: Math.round(prng.uniformRange(0.5, 5) * 1000000), // INR in lakhs
      },
      risk_delay: {
        delay_status: delayStatus,
        actual_delay_days: delayDays,
        risk_score: riskScore,
        risk_category: selectedRisk,
        objection_status: prng.uniform() > 0.7 ? 'open' : prng.uniform() > 0.85 ? 'resolved' : 'none',
        litigation_status: prng.uniform() > 0.85 ? 'active_court' : prng.uniform() > 0.7 ? 'pending' : 'none',
        tax_ndp_status: taxNdpStatus,
        revenue_record_status: prng.uniform() > 0.3 ? 'matching' : 'mismatch',
      },
      data_source: 'SYNTHETIC_DEMO',
      is_synthetic: true,
      generation_timestamp: new Date().toISOString(),
      random_seed: config.random_seed ?? (randomSeed !== undefined ? randomSeed : null),
    };

    parcels.push(parcel);
  }

  return parcels;
}
