import {
  OSM_BUILDINGS,
  OSM_RAIL_LINES,
  OSM_ROADS,
  OSM_TAXIWAYS,
  type OsmBuildingPolygon,
  type OsmRailSegment,
  type OsmRoadWay,
  type OsmTaxiwaySegment,
  type Point2D,
} from '../world/hongqiaoMap';

export interface WorldBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface CachedBuilding {
  building: OsmBuildingPolygon;
  bounds: WorldBounds;
  cx: number;
  cy: number;
  fillPath: Path2D;
  shadowPath: Path2D;
  isCanopy: boolean;
}

export interface IndexedRoad {
  road: OsmRoadWay;
  bounds: WorldBounds;
}

export interface RoadBuckets {
  tunnel: IndexedRoad[];
  gTertiary: IndexedRoad[];
  gSecondary: IndexedRoad[];
  gPrimary: IndexedRoad[];
  ramps: IndexedRoad[];
  trunk: IndexedRoad[];
  motorway: IndexedRoad[];
}

export interface IndexedTaxiway {
  taxiway: OsmTaxiwaySegment;
  bounds: WorldBounds;
  midPoint: Point2D;
}

export interface IndexedRailLine {
  rail: OsmRailSegment;
  bounds: WorldBounds;
}

/** Fast axis-aligned bounding box intersection test with optional world-meter margin. */
export function boundsIntersect(a: WorldBounds, b: WorldBounds, margin = 0): boolean {
  return (
    a.maxX >= b.minX - margin &&
    a.minX <= b.maxX + margin &&
    a.maxY >= b.minY - margin &&
    a.minY <= b.maxY + margin
  );
}

/** Compute tight AABB for a polyline of world points. */
export function computePolylineBounds(points: Point2D[]): WorldBounds {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  return { minX, maxX, minY, maxY };
}

/** Compute tight AABB + centroid for polygon rings. */
function computeRingsBounds(rings: Point2D[][]): WorldBounds & { cx: number; cy: number } {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let r = 0; r < rings.length; r++) {
    const ring = rings[r];
    for (let i = 0; i < ring.length; i++) {
      const p = ring[i];
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
  }
  return {
    minX,
    maxX,
    minY,
    maxY,
    cx: (minX + maxX) * 0.5,
    cy: (minY + maxY) * 0.5,
  };
}

function getBuildingShadowOffset(kind: OsmBuildingPolygon['kind']): number {
  switch (kind) {
    case 'tower':
      return 18;
    case 'station':
      return 15;
    case 'terminal':
      return 13;
    case 'hangar':
      return 11;
    default:
      return 9;
  }
}

function buildRingsPath2D(
  rings: Point2D[][],
  holes: Point2D[][],
  offsetX = 0,
  offsetY = 0,
): Path2D {
  const path = new Path2D();
  for (let r = 0; r < rings.length; r++) {
    const ring = rings[r];
    if (ring.length === 0) continue;
    path.moveTo(ring[0].x + offsetX, ring[0].y + offsetY);
    for (let i = 1; i < ring.length; i++) {
      path.lineTo(ring[i].x + offsetX, ring[i].y + offsetY);
    }
    path.closePath();
  }
  for (let h = 0; h < holes.length; h++) {
    const hole = holes[h];
    if (hole.length === 0) continue;
    path.moveTo(hole[0].x + offsetX, hole[0].y + offsetY);
    for (let i = 1; i < hole.length; i++) {
      path.lineTo(hole[i].x + offsetX, hole[i].y + offsetY);
    }
    path.closePath();
  }
  return path;
}

let cachedSolidBuildings: CachedBuilding[] | null = null;
let cachedCanopies: CachedBuilding[] | null = null;
let cachedBuildingSourceLen = -1;

function ensureBuildingCaches(): void {
  if (
    cachedSolidBuildings !== null &&
    cachedCanopies !== null &&
    cachedBuildingSourceLen === OSM_BUILDINGS.length
  ) {
    return;
  }

  const solids: CachedBuilding[] = [];
  const canopies: CachedBuilding[] = [];

  for (let i = 0; i < OSM_BUILDINGS.length; i++) {
    const b = OSM_BUILDINGS[i];
    if (b.rings.length === 0) continue;

    const { minX, maxX, minY, maxY, cx, cy } = computeRingsBounds(b.rings);
    if (!Number.isFinite(minX)) continue;

    const isCanopy = b.kind === 'canopy';
    const sh = getBuildingShadowOffset(b.kind);
    const fillPath = buildRingsPath2D(b.rings, b.holes, 0, 0);
    // Directional SE drop shadow in world space (+x East, +y North => +sh East, -sh South)
    const shadowPath = isCanopy
      ? fillPath
      : buildRingsPath2D(b.rings, b.holes, sh, -sh);

    const entry: CachedBuilding = {
      building: b,
      bounds: { minX, maxX, minY, maxY },
      cx,
      cy,
      fillPath,
      shadowPath,
      isCanopy,
    };

    if (isCanopy) {
      canopies.push(entry);
    } else {
      solids.push(entry);
    }
  }

  cachedSolidBuildings = solids;
  cachedCanopies = canopies;
  cachedBuildingSourceLen = OSM_BUILDINGS.length;
}

/** Lazily initialized precomputed Path2D & AABB cache for solid OSM buildings. */
export function getCachedSolidBuildings(): CachedBuilding[] {
  ensureBuildingCaches();
  return cachedSolidBuildings!;
}

/** Lazily initialized precomputed Path2D & AABB cache for translucent platform canopies. */
export function getCachedCanopies(): CachedBuilding[] {
  ensureBuildingCaches();
  return cachedCanopies!;
}

let cachedRoadBuckets: RoadBuckets | null = null;
let cachedRoadSourceLen = -1;

/** Rebuild road buckets and per-road AABBs (call after async osm-roads.json hydration). */
export function rebuildRoadBuckets(roads: OsmRoadWay[] = OSM_ROADS): RoadBuckets {
  const tunnel: IndexedRoad[] = [];
  const gTertiary: IndexedRoad[] = [];
  const gSecondary: IndexedRoad[] = [];
  const gPrimary: IndexedRoad[] = [];
  const ramps: IndexedRoad[] = [];
  const trunk: IndexedRoad[] = [];
  const motorway: IndexedRoad[] = [];

  for (let i = 0; i < roads.length; i++) {
    const r = roads[i];
    if (r.points.length < 2) continue;
    const item: IndexedRoad = {
      road: r,
      bounds: computePolylineBounds(r.points),
    };

    if (r.layer < 0) {
      tunnel.push(item);
    } else if (r.layer >= 1 || r.cls === 'motorway') {
      if (r.cls === 'ramp') ramps.push(item);
      else if (r.cls === 'motorway') motorway.push(item);
      else trunk.push(item);
    } else if (r.cls === 'primary') {
      gPrimary.push(item);
    } else if (r.cls === 'secondary') {
      gSecondary.push(item);
    } else {
      gTertiary.push(item);
    }
  }

  cachedRoadBuckets = {
    tunnel,
    gTertiary,
    gSecondary,
    gPrimary,
    ramps,
    trunk,
    motorway,
  };
  cachedRoadSourceLen = roads.length;
  return cachedRoadBuckets;
}

/** Lazily fetch cached road buckets; auto-rebuilds if OSM_ROADS has been populated. */
export function getRoadBuckets(): RoadBuckets {
  if (cachedRoadBuckets === null || cachedRoadSourceLen !== OSM_ROADS.length) {
    return rebuildRoadBuckets(OSM_ROADS);
  }
  return cachedRoadBuckets;
}

/** Batch-stroke only the roads whose AABBs intersect the current world viewport. */
export function strokeVisibleRoads(
  ctx: CanvasRenderingContext2D,
  list: IndexedRoad[],
  viewport: WorldBounds,
  margin = 30,
): void {
  if (list.length === 0) return;
  let hasVisible = false;
  ctx.beginPath();
  for (let i = 0; i < list.length; i++) {
    const item = list[i];
    if (!boundsIntersect(item.bounds, viewport, margin)) continue;
    const pts = item.road.points;
    if (pts.length < 2) continue;
    hasVisible = true;
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let j = 1; j < pts.length; j++) {
      ctx.lineTo(pts[j].x, pts[j].y);
    }
  }
  if (hasVisible) {
    ctx.stroke();
  }
}

let cachedTaxiways: IndexedTaxiway[] | null = null;
let cachedTaxiwaySourceLen = -1;

/** Lazily initialized AABB-indexed OSM taxiway segments for viewport culling. */
export function getIndexedTaxiways(): IndexedTaxiway[] {
  if (cachedTaxiways !== null && cachedTaxiwaySourceLen === OSM_TAXIWAYS.length) {
    return cachedTaxiways;
  }

  const out: IndexedTaxiway[] = [];
  for (let i = 0; i < OSM_TAXIWAYS.length; i++) {
    const tw = OSM_TAXIWAYS[i];
    if (tw.points.length < 2) continue;
    const midPoint = tw.points[Math.floor(tw.points.length * 0.5)];
    out.push({
      taxiway: tw,
      bounds: computePolylineBounds(tw.points),
      midPoint,
    });
  }

  cachedTaxiways = out;
  cachedTaxiwaySourceLen = OSM_TAXIWAYS.length;
  return out;
}

let cachedRailLines: IndexedRailLine[] | null = null;
let cachedRailSourceLen = -1;

/** Lazily initialized AABB-indexed OSM rail segments for viewport culling. */
export function getIndexedRailLines(): IndexedRailLine[] {
  if (cachedRailLines !== null && cachedRailSourceLen === OSM_RAIL_LINES.length) {
    return cachedRailLines;
  }

  const out: IndexedRailLine[] = [];
  for (let i = 0; i < OSM_RAIL_LINES.length; i++) {
    const rail = OSM_RAIL_LINES[i];
    if (rail.points.length < 2) continue;
    out.push({
      rail,
      bounds: computePolylineBounds(rail.points),
    });
  }

  cachedRailLines = out;
  cachedRailSourceLen = OSM_RAIL_LINES.length;
  return out;
}
