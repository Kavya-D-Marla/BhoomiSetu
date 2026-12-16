export interface LatLngPoint {
  lat: number;
  lng: number;
}

export type ExpansionDirection = 'left' | 'right' | 'both' | 'custom';

const EARTH_RADIUS_M = 6371000;

function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function haversineDistanceMeters(a: LatLngPoint, b: LatLngPoint): number {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * EARTH_RADIUS_M * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

export function computeAlignmentLengthKm(points: LatLngPoint[]): number {
  if (points.length < 2) return 0;
  let totalM = 0;
  for (let i = 0; i < points.length - 1; i++) {
    totalM += haversineDistanceMeters(points[i], points[i + 1]);
  }
  return Number((totalM / 1000).toFixed(3));
}

export function computeAsymmetricOffsets(params: {
  projectType: 'new_road' | 'highway_expansion';
  existingRowMeters: number;
  proposedRowMeters: number;
  expansionDirection: ExpansionDirection;
  customLeftMeters?: number;
  customRightMeters?: number;
}): { leftOffsetMeters: number; rightOffsetMeters: number } {
  const {
    projectType,
    existingRowMeters,
    proposedRowMeters,
    expansionDirection,
    customLeftMeters,
    customRightMeters,
  } = params;

  const effectiveExisting = projectType === 'new_road' ? 0 : Math.max(0, existingRowMeters);

  if (expansionDirection === 'custom') {
    const left = Math.max(0, Number(customLeftMeters ?? proposedRowMeters / 2));
    const right = Math.max(0, Number(customRightMeters ?? proposedRowMeters / 2));
    return {
      leftOffsetMeters: Number(left.toFixed(2)),
      rightOffsetMeters: Number(right.toFixed(2)),
    };
  }

  if (expansionDirection === 'left' && projectType === 'highway_expansion') {
    const right = effectiveExisting / 2;
    const left = Math.max(right, proposedRowMeters - right);
    return {
      leftOffsetMeters: Number(left.toFixed(2)),
      rightOffsetMeters: Number(right.toFixed(2)),
    };
  }

  if (expansionDirection === 'right' && projectType === 'highway_expansion') {
    const left = effectiveExisting / 2;
    const right = Math.max(left, proposedRowMeters - left);
    return {
      leftOffsetMeters: Number(left.toFixed(2)),
      rightOffsetMeters: Number(right.toFixed(2)),
    };
  }

  const half = proposedRowMeters / 2;
  return {
    leftOffsetMeters: Number(half.toFixed(2)),
    rightOffsetMeters: Number(half.toFixed(2)),
  };
}

interface XYPoint {
  x: number;
  y: number;
}

export function generateCorridorPolygon(
  points: LatLngPoint[],
  leftOffsetMeters: number,
  rightOffsetMeters: number,
): {
  polygonRing: LatLngPoint[];
  leftBoundary: LatLngPoint[];
  rightBoundary: LatLngPoint[];
  areaSqM: number;
} {
  if (points.length < 2) {
    throw new Error('At least 2 alignment points are required to generate a corridor polygon.');
  }

  const refLat = points.reduce((sum, p) => sum + p.lat, 0) / points.length;
  const refLng = points.reduce((sum, p) => sum + p.lng, 0) / points.length;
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

  const xyPoints: XYPoint[] = [];
  for (const pt of points) {
    const xy = toXY(pt);
    const prev = xyPoints[xyPoints.length - 1];
    if (!prev || Math.hypot(xy.x - prev.x, xy.y - prev.y) > 0.5) {
      xyPoints.push(xy);
    }
  }

  if (xyPoints.length < 2) {
    throw new Error('Alignment points must be spatially distinct.');
  }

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
    let miterScale = 1;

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
        const dot = nx * n1.x + ny * n1.y;
        miterScale = dot > 0.4 ? Math.min(2.5, 1 / dot) : 1;
      }
    }

    leftXY.push({
      x: xyPoints[i].x + nx * leftOffsetMeters * miterScale,
      y: xyPoints[i].y + ny * leftOffsetMeters * miterScale,
    });
    rightXY.push({
      x: xyPoints[i].x - nx * rightOffsetMeters * miterScale,
      y: xyPoints[i].y - ny * rightOffsetMeters * miterScale,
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

export function buildAlignmentGeoJsonFeature(
  projectId: string,
  projectCode: string,
  points: LatLngPoint[],
  lengthKm: number,
) {
  return {
    type: 'Feature' as const,
    properties: {
      projectId,
      projectCode,
      lengthKm,
      coordinateSystem: 'EPSG:4326',
    },
    geometry: {
      type: 'LineString' as const,
      coordinates: points.map((p) => [p.lng, p.lat] as [number, number]),
    },
  };
}

export function buildCorridorGeoJsonFeature(
  projectId: string,
  projectCode: string,
  polygonRing: LatLngPoint[],
  areaHectares: number,
) {
  return {
    type: 'Feature' as const,
    properties: {
      projectId,
      projectCode,
      areaHectares,
      coordinateSystem: 'EPSG:4326',
    },
    geometry: {
      type: 'Polygon' as const,
      coordinates: [polygonRing.map((p) => [p.lng, p.lat] as [number, number])],
    },
  };
}
