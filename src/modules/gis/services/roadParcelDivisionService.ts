/**
 * Road Corridor & Parcel Division Service
 *
 * Implements mathematical algorithms for:
 * 1. Interpolating smooth road alignment polylines between Start (Ch 0+000) and End terminals.
 * 2. Computing chainage stationing (e.g. Ch 0+000 to Ch 25+400).
 * 3. Generating asymmetric or symmetric Right-of-Way (RoW) buffer boundary polygons.
 * 4. Subdividing the corridor into contiguous Left-Hand Side (LHS) and Right-Hand Side (RHS) parcels.
 * 5. Assigning realistic agricultural/residential land types, risk scores, delay categories, and compensation estimates.
 *
 * DEMO DATA ONLY - for academic civil engineering & GIS planning.
 */

import type {
  LatLngPoint,
  RoadDivisionConfig,
  RoadParcelDivisionResult,
  DividedCorridorParcel,
  MilestoneMarker,
  ParcelSide,
} from '../types/roadCorridor';
import type { ParcelRiskCategory, AcquisitionStatus, DelayStatus } from '../types/syntheticGIS';
import type { HighwayMlFeatures, LandType } from '../../../types/models';

/**
 * Simple Seeded PRNG for reproducible simulation
 */
class CorridorPrng {
  private seed: number;

  constructor(seed?: number) {
    this.seed = seed ?? Date.now();
  }

  private next(): number {
    this.seed = (this.seed * 9301 + 49297) % 233280;
    return this.seed / 233280;
  }

  uniform(): number {
    return this.next();
  }

  uniformRange(min: number, max: number): number {
    return min + this.uniform() * (max - min);
  }

  int(min: number, max: number): number {
    return Math.floor(this.uniform() * (max - min + 1)) + min;
  }

  shuffle<T>(array: T[]): T[] {
    const arr = [...array];
    for (let i = arr.length - 1; i > 0; i--) {
      const j = this.int(0, i);
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }
}

const EARTH_RADIUS_M = 6371000;

function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

function haversineDistanceMeters(a: LatLngPoint, b: LatLngPoint): number {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * EARTH_RADIUS_M * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

function computeAlignmentLengthKm(points: LatLngPoint[]): number {
  if (points.length < 2) return 0;
  let totalM = 0;
  for (let i = 0; i < points.length - 1; i++) {
    totalM += haversineDistanceMeters(points[i], points[i + 1]);
  }
  return Number((totalM / 1000).toFixed(3));
}

function formatChainage(meters: number): string {
  const roundedMeters = Math.max(0, Math.round(meters));
  const km = Math.floor(roundedMeters / 1000);
  const rem = roundedMeters % 1000;
  const remStr = String(rem).padStart(3, '0');
  return `Ch ${km}+${remStr}`;
}

/**
 * Generate complete centerline alignment including start point, intermediate waypoints, and end point.
 */
function buildCompleteCenterline(
  start: LatLngPoint,
  end: LatLngPoint,
  waypoints: LatLngPoint[],
  prng: CorridorPrng,
): LatLngPoint[] {
  const rawPoints = [start, ...waypoints, end];
  const smoothed: LatLngPoint[] = [];

  // Add interpolated sub-segments to make the road curve naturally
  for (let i = 0; i < rawPoints.length - 1; i++) {
    const p1 = rawPoints[i];
    const p2 = rawPoints[i + 1];
    smoothed.push(p1);

    const distM = haversineDistanceMeters(p1, p2);
    const steps = Math.max(1, Math.floor(distM / 300)); // Every ~300m add an interpolation node

    for (let s = 1; s < steps; s++) {
      const frac = s / steps;
      // Add minor geographic wobble for realistic road bending
      const wobbleLat = (prng.uniform() - 0.5) * 0.0008 * Math.sin(frac * Math.PI);
      const wobbleLng = (prng.uniform() - 0.5) * 0.0008 * Math.cos(frac * Math.PI);

      smoothed.push({
        lat: Number((p1.lat + frac * (p2.lat - p1.lat) + wobbleLat).toFixed(6)),
        lng: Number((p1.lng + frac * (p2.lng - p1.lng) + wobbleLng).toFixed(6)),
      });
    }
  }
  smoothed.push(end);
  return smoothed;
}

interface XYPoint {
  x: number;
  y: number;
}

/**
 * Generate Corridor Buffer Polygon and parallel boundaries from centerline.
 */
function generateCorridorFootprint(
  centerline: LatLngPoint[],
  rowMeters: number,
  leftOffsetMeters = rowMeters / 2,
  rightOffsetMeters = rowMeters / 2,
): {
  polygonRing: LatLngPoint[];
  leftBoundary: LatLngPoint[];
  rightBoundary: LatLngPoint[];
  areaSqM: number;
} {
  if (centerline.length < 2) {
    throw new Error('Centerline must have at least 2 points.');
  }

  const refLat = centerline[0].lat;
  const refLng = centerline[0].lng;
  const metersPerDegLat = 111320;
  const metersPerDegLng = 111320 * Math.cos(toRad(refLat));

  const toXY = (p: LatLngPoint): XYPoint => ({
    x: (p.lng - refLng) * metersPerDegLng,
    y: (p.lat - refLat) * metersPerDegLat,
  });

  const toLatLng = (xy: XYPoint): LatLngPoint => ({
    lat: Number((refLat + xy.y / metersPerDegLat).toFixed(6)),
    lng: Number((refLng + xy.x / metersPerDegLng).toFixed(6)),
  });

  const xyPoints = centerline.map(toXY);

  const segNormals: XYPoint[] = [];
  for (let i = 0; i < xyPoints.length - 1; i++) {
    const dx = xyPoints[i + 1].x - xyPoints[i].x;
    const dy = xyPoints[i + 1].y - xyPoints[i].y;
    const len = Math.hypot(dx, dy) || 1;
    segNormals.push({ x: -dy / len, y: dx / len });
  }

  const leftXY: XYPoint[] = [];
  const rightXY: XYPoint[] = [];

  for (let i = 0; i < xyPoints.length; i++) {
    let nx: number;
    let ny: number;

    if (i === 0) {
      nx = segNormals[0].x;
      ny = segNormals[0].y;
    } else if (i === xyPoints.length - 1) {
      nx = segNormals[segNormals.length - 1].x;
      ny = segNormals[segNormals.length - 1].y;
    } else {
      const n1 = segNormals[i - 1];
      const n2 = segNormals[i];
      const bx = n1.x + n2.x;
      const by = n1.y + n2.y;
      const bLen = Math.hypot(bx, by);
      if (bLen < 0.01) {
        nx = n1.x;
        ny = n1.y;
      } else {
        nx = bx / bLen;
        ny = by / bLen;
      }
    }

    leftXY.push({
      x: xyPoints[i].x + nx * leftOffsetMeters,
      y: xyPoints[i].y + ny * leftOffsetMeters,
    });
    rightXY.push({
      x: xyPoints[i].x - nx * rightOffsetMeters,
      y: xyPoints[i].y - ny * rightOffsetMeters,
    });
  }

  const ringXY = [...leftXY, ...[...rightXY].reverse()];
  let twiceArea = 0;
  for (let i = 0; i < ringXY.length; i++) {
    const j = (i + 1) % ringXY.length;
    twiceArea += ringXY[i].x * ringXY[j].y - ringXY[j].x * ringXY[i].y;
  }
  const areaSqM = Number((Math.abs(twiceArea) / 2).toFixed(2));

  const leftBoundary = leftXY.map(toLatLng);
  const rightBoundary = rightXY.map(toLatLng);
  const polygonRing = [...leftBoundary, ...[...rightBoundary].reverse(), leftBoundary[0]];

  return {
    polygonRing,
    leftBoundary,
    rightBoundary,
    areaSqM,
  };
}

/**
 * Subdivide corridor into contiguous Left-Hand Side (LHS) and Right-Hand Side (RHS) parcels along chainage.
 */
export function generateRoadParcelDivision(config: RoadDivisionConfig): RoadParcelDivisionResult {
  const prng = new CorridorPrng(config.randomSeed ?? Date.now());
  const {
    corridorName,
    highwayNumber,
    state,
    district,
    startPoint,
    endPoint,
    waypoints,
    alignmentPoints: savedAlignmentPoints,
    leftOffsetMeters: configuredLeftOffset,
    rightOffsetMeters: configuredRightOffset,
    proposedRowMeters,
    parcelSpacingMeters,
    sidesToDivide,
    boundaryJitter,
  } = config;

  // 1. Use the saved project alignment exactly when supplied; presets retain their smoothed demo geometry.
  const alignmentPoints =
    savedAlignmentPoints && savedAlignmentPoints.length >= 2
      ? savedAlignmentPoints.map((point) => ({ ...point }))
      : buildCompleteCenterline(startPoint, endPoint, waypoints, prng);
  const totalLengthKm = computeAlignmentLengthKm(alignmentPoints);
  const totalLengthMeters = totalLengthKm * 1000;
  const leftOffsetMeters = configuredLeftOffset ?? proposedRowMeters / 2;
  const rightOffsetMeters = configuredRightOffset ?? proposedRowMeters / 2;

  // 2. Compute the proposed RoW footprint, including asymmetric expansion where configured.
  const footprint = generateCorridorFootprint(
    alignmentPoints,
    proposedRowMeters,
    leftOffsetMeters,
    rightOffsetMeters,
  );

  // 3. Generate Milestones (every ~5 km or ¼ of length)
  const milestoneCount = Math.max(3, Math.min(8, Math.round(totalLengthKm / 5)));
  const milestones: MilestoneMarker[] = [];
  for (let i = 0; i <= milestoneCount; i++) {
    const frac = i / milestoneCount;
    const targetDistM = frac * totalLengthMeters;
    const matchedPt = getPointAtChainage(alignmentPoints, targetDistM, totalLengthMeters);

    milestones.push({
      chainageKm: Number((targetDistM / 1000).toFixed(2)),
      label: formatChainage(targetDistM),
      point: matchedPt,
    });
  }

  // 4. Slice Parcels along Chainage Intervals (LHS and RHS)
  const parcels: DividedCorridorParcel[] = [];
  const spacingM = Math.max(50, parcelSpacingMeters);
  const parcelDepthM = Math.max(leftOffsetMeters, rightOffsetMeters) * prng.uniformRange(1.8, 3.2); // Cadastral depth beyond RoW

  let currentDistM = 0;
  let parcelSeq = 101;

  const villagesList = [
    'Rampur Shivar',
    'Khedgaon',
    'Vadgaon Rural',
    'Pimpri Gramin',
    'Kasba North',
    'Sultanpur',
    'Malegaon Khurd',
    'Devipur',
    'Chandanagar',
    'Sonapur Shivar',
  ];

  while (currentDistM < totalLengthMeters - 10) {
    const nextDistM = Math.min(totalLengthMeters, currentDistM + spacingM + prng.uniformRange(-20, 20));
    const chStartM = currentDistM;
    const chEndM = nextDistM;
    const frontage = chEndM - chStartM;

    // Find centerline segment corresponding to this chainage interval
    const segStartPt = getPointAtChainage(alignmentPoints, chStartM, totalLengthMeters);
    const segEndPt = getPointAtChainage(alignmentPoints, chEndM, totalLengthMeters);

    // Determine sides to generate
    const sides: ParcelSide[] = [];
    if (sidesToDivide === 'both' || sidesToDivide === 'lhs_only') sides.push('LHS');
    if (sidesToDivide === 'both' || sidesToDivide === 'rhs_only') sides.push('RHS');

    for (const side of sides) {
      const isLHS = side === 'LHS';
      const parcelPolygon = buildParcelPolygon(
        segStartPt,
        segEndPt,
        isLHS ? leftOffsetMeters : rightOffsetMeters,
        parcelDepthM,
        isLHS,
        boundaryJitter ? prng : undefined,
      );

      const areaSqM = Number(calculatePolygonArea(parcelPolygon).toFixed(2));
      const areaAcres = Number((areaSqM / 4046.8564224).toFixed(4));
      const areaHectares = Number((areaSqM / 10000).toFixed(4));

      // Risk & Acquisition Attributes
      const riskRoll = prng.uniform();
      const riskCategory: ParcelRiskCategory =
        riskRoll > 0.88 ? 'critical' : riskRoll > 0.65 ? 'high' : riskRoll > 0.35 ? 'medium' : 'low';

      const baseScores: Record<ParcelRiskCategory, number> = {
        low: 25,
        medium: 52,
        high: 78,
        critical: 93,
      };
      const riskScore = Number(Math.min(100, Math.max(5, baseScores[riskCategory] + prng.uniformRange(-8, 8))).toFixed(1));

      const acquisitionStatus: AcquisitionStatus =
        riskScore > 80 ? 'not_started' : riskScore > 60 ? 'planning' : riskScore > 40 ? 'survey' : 'notification';

      const delayStatus: DelayStatus =
        riskScore < 40 ? 'on_track' : riskScore < 65 ? 'at_risk' : riskScore < 85 ? 'delayed' : 'severely_delayed';

      const delayDays = Math.round(prng.uniformRange(0, riskScore > 75 ? 210 : 60));
      const landTypeRoll = prng.uniform();
      const landType: LandType =
        landTypeRoll > 0.55
          ? 'agricultural'
          : landTypeRoll > 0.3
          ? 'residential'
          : landTypeRoll > 0.15
          ? 'commercial'
          : landTypeRoll > 0.06
          ? 'industrial'
          : 'mixed';
      const surveyNumber = `SY-${highwayNumber.replace(/[^a-zA-Z0-9]/g, '')}-${parcelSeq}`;
      const villageName = villagesList[parcelSeq % villagesList.length];

      // Compensation estimate in INR (e.g. ₹1,800 to ₹8,500 per sq.m depending on land type and location)
      const ratePerSqM =
        landType === 'commercial'
          ? 8500
          : landType === 'industrial'
          ? 6200
          : landType === 'residential'
          ? 4500
          : landType === 'mixed'
          ? 3200
          : 1800;
      const estimatedCompensationINR = Math.round(areaSqM * ratePerSqM * prng.uniformRange(0.85, 1.25));

      // Calculate true centroid from parcel quad vertices (offset on LHS/RHS, not on road centerline)
      const quadVertices = parcelPolygon.slice(0, 4);
      const centroidLat = Number(
        (quadVertices.reduce((sum, p) => sum + p.lat, 0) / quadVertices.length).toFixed(6),
      );
      const centroidLng = Number(
        (quadVertices.reduce((sum, p) => sum + p.lng, 0) / quadVertices.length).toFixed(6),
      );

      const parcelNumber = `PCL-${String(parcels.length + 1).padStart(3, '0')}`;
      const numberOfOwners = prng.int(1, 4);
      const isBoundaryMismatch = riskScore > 70 && prng.uniform() > 0.6;
      const litigationStatus: 'none' | 'pending' | 'active_court' =
        riskScore > 85 ? 'active_court' : riskScore > 65 ? 'pending' : 'none';

      // 21-feature Highway ML vector automatically calculated for this parcel
      const mlFeatures: HighwayMlFeatures = {
        districts_covered_count: 1,
        primary_district: district,
        total_land_area_acres: areaAcres,
        total_parcels: 1,
        total_landowners: numberOfOwners,
        agricultural_pct: landType === 'agricultural' ? 1.0 : 0.0,
        residential_pct: landType === 'residential' ? 1.0 : 0.0,
        commercial_pct: landType === 'commercial' ? 1.0 : 0.0,
        industrial_pct: landType === 'industrial' ? 1.0 : 0.0,
        mixed_pct: landType === 'mixed' ? 1.0 : 0.0,
        ownership_record_issue_count: isBoundaryMismatch ? 1 : 0,
        compensation_dispute_count: litigationStatus !== 'none' ? 1 : 0,
        alignment_objection_count: riskScore > 75 ? 1 : 0,
        pending_objections_at_prediction: riskScore > 60 ? (riskScore > 80 ? 2 : 1) : 0,
        pending_court_cases_at_prediction: litigationStatus === 'active_court' ? 1 : 0,
        elapsed_days_at_prediction: Math.round(30 + (chStartM / Math.max(1, totalLengthMeters)) * 240),
        survey_progress_pct_at_prediction:
          acquisitionStatus === 'not_started'
            ? 15
            : acquisitionStatus === 'planning'
            ? 35
            : acquisitionStatus === 'survey'
            ? 70
            : 100,
        survey_completed_by_prediction: acquisitionStatus === 'notification' ? 1 : 0,
        compensation_progress_pct_at_prediction: acquisitionStatus === 'notification' ? 65 : 20,
        compensation_completed_by_prediction: 0,
        planned_duration_days: Math.max(180, Math.round(365 + totalLengthMeters / 100)),
      };

      parcels.push({
        id: `parcel_${highwayNumber}_${parcelSeq}_${side.toLowerCase()}`,
        parcelNumber,
        parcelId: `PID-${highwayNumber}-${parcelSeq}`,
        projectId: config.projectId,
        highwayId: config.highwayId,
        surveyNumber,
        village: villageName,
        district,
        state,
        side,
        chainageStartKm: Number((chStartM / 1000).toFixed(3)),
        chainageEndKm: Number((chEndM / 1000).toFixed(3)),
        chainageStartFormatted: formatChainage(chStartM),
        chainageEndFormatted: formatChainage(chEndM),
        frontageMeters: Number(frontage.toFixed(1)),
        depthMeters: Number(parcelDepthM.toFixed(1)),
        areaSqM,
        areaAcres,
        areaHectares,
        landType,
        acquisitionStatus,
        riskCategory,
        riskScore,
        delayStatus,
        delayDays,
        numberOfOwners,
        primaryOwnerName: `Landowner #${prng.int(1000, 9999)}`,
        estimatedCompensationINR,
        litigationStatus,
        boundaryMismatch: isBoundaryMismatch,
        geoJsonPolygon: [parcelPolygon.map((p) => [p.lng, p.lat])],
        leafletCoordinates: parcelPolygon.map((p) => [p.lat, p.lng]),
        centroid: { lat: centroidLat, lng: centroidLng },
        mlFeatures,
      });

      parcelSeq++;
    }

    currentDistM = nextDistM;
  }

  // Summary statistics
  const lhsParcelsCount = parcels.filter((p) => p.side === 'LHS').length;
  const rhsParcelsCount = parcels.filter((p) => p.side === 'RHS').length;
  const totalCompensationINR = parcels.reduce((acc, p) => acc + p.estimatedCompensationINR, 0);
  const criticalRiskCount = parcels.filter((p) => p.riskCategory === 'critical').length;
  const highRiskCount = parcels.filter((p) => p.riskCategory === 'high').length;
  const mediumRiskCount = parcels.filter((p) => p.riskCategory === 'medium').length;
  const lowRiskCount = parcels.filter((p) => p.riskCategory === 'low').length;
  const totalLandownersCount = parcels.reduce((acc, p) => acc + p.numberOfOwners, 0);

  return {
    corridorName,
    highwayNumber,
    state,
    district,
    startPoint,
    endPoint,
    alignmentPoints,
    milestones,
    totalLengthKm,
    proposedRowMeters,
    leftOffsetMeters,
    rightOffsetMeters,
    corridorBufferPolygon: footprint.polygonRing,
    bufferAreaSqM: footprint.areaSqM,
    bufferAreaHectares: Number((footprint.areaSqM / 10000).toFixed(2)),
    bufferAreaAcres: Number((footprint.areaSqM / 4046.8564224).toFixed(2)),
    parcels,
    lhsParcelsCount,
    rhsParcelsCount,
    totalParcelsCount: parcels.length,
    totalCompensationINR,
    criticalRiskCount,
    highRiskCount,
    mediumRiskCount,
    lowRiskCount,
    totalLandownersCount,
    generationTimestamp: new Date().toISOString(),
  };
}

/**
 * Helper to get LatLng point at specific chainage distance along alignment
 */
function getPointAtChainage(alignment: LatLngPoint[], targetM: number, totalM: number): LatLngPoint {
  if (targetM <= 0) return alignment[0];
  if (targetM >= totalM) return alignment[alignment.length - 1];

  let accumulatedM = 0;
  for (let i = 0; i < alignment.length - 1; i++) {
    const p1 = alignment[i];
    const p2 = alignment[i + 1];
    const segM = haversineDistanceMeters(p1, p2);

    if (accumulatedM + segM >= targetM) {
      const localRem = targetM - accumulatedM;
      const frac = segM > 0 ? localRem / segM : 0;
      return {
        lat: p1.lat + frac * (p2.lat - p1.lat),
        lng: p1.lng + frac * (p2.lng - p1.lng),
      };
    }
    accumulatedM += segM;
  }
  return alignment[alignment.length - 1];
}

/**
 * Construct parcel polygon quad from start and end chainage segment points
 */
function buildParcelPolygon(
  pStart: LatLngPoint,
  pEnd: LatLngPoint,
  innerOffsetM: number,
  depthM: number,
  isLHS: boolean,
  prng?: CorridorPrng,
): LatLngPoint[] {
  const refLat = (pStart.lat + pEnd.lat) / 2;
  const refLng = (pStart.lng + pEnd.lng) / 2;
  const metersPerDegLat = 111320;
  const metersPerDegLng = 111320 * Math.cos(toRad(refLat));

  const toXY = (p: LatLngPoint): XYPoint => ({
    x: (p.lng - refLng) * metersPerDegLng,
    y: (p.lat - refLat) * metersPerDegLat,
  });

  const toLatLng = (xy: XYPoint): LatLngPoint => ({
    lat: Number((refLat + xy.y / metersPerDegLat).toFixed(6)),
    lng: Number((refLng + xy.x / metersPerDegLng).toFixed(6)),
  });

  const sXY = toXY(pStart);
  const eXY = toXY(pEnd);

  const dx = eXY.x - sXY.x;
  const dy = eXY.y - sXY.y;
  const len = Math.hypot(dx, dy) || 1;

  // Direction normal vector
  let nx = -dy / len;
  let ny = dx / len;

  if (!isLHS) {
    nx = -nx;
    ny = -ny;
  }

  const innerDist = innerOffsetM;
  const outerDist = innerOffsetM + depthM;

  const innerStart = { x: sXY.x + nx * innerDist, y: sXY.y + ny * innerDist };
  const innerEnd = { x: eXY.x + nx * innerDist, y: eXY.y + ny * innerDist };
  const outerEnd = { x: eXY.x + nx * outerDist, y: eXY.y + ny * outerDist };
  const outerStart = { x: sXY.x + nx * outerDist, y: sXY.y + ny * outerDist };

  // Optional jitter for cadastral reality
  if (prng) {
    outerStart.x += prng.uniformRange(-2, 2);
    outerStart.y += prng.uniformRange(-2, 2);
    outerEnd.x += prng.uniformRange(-2, 2);
    outerEnd.y += prng.uniformRange(-2, 2);
  }

  return [
    toLatLng(innerStart),
    toLatLng(innerEnd),
    toLatLng(outerEnd),
    toLatLng(outerStart),
    toLatLng(innerStart),
  ];
}

function calculatePolygonArea(points: LatLngPoint[]): number {
  if (points.length < 3) return 0;
  const refLat = points[0].lat;
  const metersPerDegLat = 111320;
  const metersPerDegLng = 111320 * Math.cos(toRad(refLat));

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
