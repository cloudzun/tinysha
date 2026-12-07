import osmHub from '../data/osm-hub-geometry.json';

export interface Point2D {
  x: number;
  y: number;
}

export const ARP_LAT = 31.1980;
export const ARP_LON = 121.3340;
const METERS_PER_DEG_LAT = 111132;
const METERS_PER_DEG_LON = 95120;

/** Convert WGS-84 (lat, lon) to local Hongqiao metric world coordinates (+x East, +y North). */
export function latLonToWorld(lat: number, lon: number): Point2D {
  return {
    x: (lon - ARP_LON) * METERS_PER_DEG_LON,
    y: (lat - ARP_LAT) * METERS_PER_DEG_LAT,
  };
}

/** Convert local Hongqiao metric world coordinates back to WGS-84 (lat, lon). */
export function worldToLatLon(x: number, y: number): { lat: number; lon: number } {
  return {
    lat: ARP_LAT + y / METERS_PER_DEG_LAT,
    lon: ARP_LON + x / METERS_PER_DEG_LON,
  };
}

export interface OsmBuildingPolygon {
  id: string;
  kind: 'terminal' | 'station' | 'canopy' | 'hub' | 'bus_station' | 'hangar' | 'tower' | 'fbo';
  name: string;
  areaM2: number;
  rings: Point2D[][];
  holes: Point2D[][];
}

type OsmBuildingKind = OsmBuildingPolygon['kind'];

export const OSM_BUILDINGS: OsmBuildingPolygon[] = osmHub.buildings.map((b) => ({
  id: b.id,
  kind: b.kind as OsmBuildingKind,
  name: b.name,
  areaM2: b.areaM2,
  rings: b.rings.map((ring) => ring.map(([lat, lon]) => latLonToWorld(lat, lon))),
  holes: ((b.holes ?? []) as number[][][]).map((hole) =>
    hole.map(([lat, lon]) => latLonToWorld(lat, lon)),
  ),
}));

export interface OsmRailSegment {
  id: string;
  kind: 'hsr_main' | 'hsr_platform' | 'hsr_yard';
  points: Point2D[];
}

export const OSM_RAIL_LINES: OsmRailSegment[] = osmHub.railLines.map((seg) => ({
  id: seg.id,
  kind: seg.kind as OsmRailSegment['kind'],
  points: seg.points.map(([lat, lon]) => latLonToWorld(lat, lon)),
}));

export interface OsmApronPolygon {
  id: string;
  points: Point2D[];
}

export const OSM_APRONS: OsmApronPolygon[] = (osmHub.aprons ?? []).map((ap) => ({
  id: ap.id,
  points: ap.points.map(([lat, lon]) => latLonToWorld(lat, lon)),
}));

export interface OsmTaxiwaySegment {
  id: string;
  ref: string;
  points: Point2D[];
}

export const OSM_TAXIWAYS: OsmTaxiwaySegment[] = (osmHub.taxiways ?? []).map((tw) => ({
  id: tw.id,
  ref: tw.ref ?? '',
  points: tw.points.map(([lat, lon]) => latLonToWorld(lat, lon)),
}));

export interface OsmRunwaySegment {
  id: string;
  ref: string;
  northEnd: Point2D;
  southEnd: Point2D;
}

export const OSM_RUNWAYS: OsmRunwaySegment[] = (osmHub.runways ?? [])
  .filter((rw) => rw.points.length >= 2)
  .map((rw) => {
    const a = latLonToWorld(rw.points[0][0], rw.points[0][1]);
    const b = latLonToWorld(rw.points[rw.points.length - 1][0], rw.points[rw.points.length - 1][1]);
    return {
      id: rw.id,
      ref: rw.ref ?? '',
      northEnd: a.y >= b.y ? a : b,
      southEnd: a.y >= b.y ? b : a,
    };
  });

export interface OsmStandSpec {
  ref: string;
  boardGate: string;
  terminal: 'T2' | 'T1' | 'FBO';
  isRemote: boolean;
  isIntl: boolean;
  nose: Point2D;
  gatePos?: Point2D;
  leadIn: Point2D[];
}

export const OSM_STANDS: OsmStandSpec[] = (osmHub.stands ?? []).map((st) => ({
  ref: st.ref,
  boardGate: st.boardGate ?? '',
  terminal: st.terminal as OsmStandSpec['terminal'],
  isRemote: Boolean(st.isRemote),
  isIntl: Boolean(st.isIntl),
  nose: latLonToWorld(st.nose[0], st.nose[1]),
  gatePos: st.gatePos ? latLonToWorld(st.gatePos[0], st.gatePos[1]) : undefined,
  leadIn: (st.leadIn ?? []).map(([lat, lon]) => latLonToWorld(lat, lon)),
}));

export interface BusHubSpec {
  id: 'EAST_HUB' | 'WEST_HUB' | 'T1_STOP';
  name: string;
  shortLabel: string;
  pos: Point2D;
  markerPos: Point2D;
  color: string;
}

export interface MetroStationMarkerSpec {
  id: string;
  stationKey: '虹桥火车站' | '虹桥2号航站楼' | '虹桥1号航站楼';
  name: string;
  shortLabel: string;
  linesSummary: string;
  lineBadges: { label: string; color: string }[];
  pos: Point2D;
  markerPos: Point2D;
}

const POI_EAST_BUS = latLonToWorld(osmHub.transitPois.eastBusHub[0], osmHub.transitPois.eastBusHub[1]);
const POI_WEST_BUS = latLonToWorld(osmHub.transitPois.westBusHub[0], osmHub.transitPois.westBusHub[1]);
const POI_T1_BUS = latLonToWorld(osmHub.transitPois.t1BusStop[0], osmHub.transitPois.t1BusStop[1]);
const POI_METRO_AOH = latLonToWorld(osmHub.transitPois.metroStationAoh[0], osmHub.transitPois.metroStationAoh[1]);
const POI_METRO_T2 = latLonToWorld(osmHub.transitPois.metroStationT2[0], osmHub.transitPois.metroStationT2[1]);
const POI_METRO_T1 = latLonToWorld(osmHub.transitPois.metroStationT1[0], osmHub.transitPois.metroStationT1[1]);

export const BUS_HUBS: BusHubSpec[] = [
  {
    id: 'EAST_HUB',
    name: '虹桥东交通中心',
    shortLabel: '东交通中心公交',
    pos: POI_EAST_BUS,
    markerPos: { x: -1155, y: -305 },
    color: '#10B981',
  },
  {
    id: 'WEST_HUB',
    name: '虹桥西交通中心',
    shortLabel: '西交通中心公交',
    pos: POI_WEST_BUS,
    markerPos: { x: -2015, y: -145 },
    color: '#22C55E',
  },
  {
    id: 'T1_STOP',
    name: 'T1 航站楼公交站',
    shortLabel: 'T1公交站',
    pos: POI_T1_BUS,
    markerPos: POI_T1_BUS,
    color: '#34D399',
  },
];

export const METRO_STATIONS: MetroStationMarkerSpec[] = [
  {
    id: 'metro-st-aoh',
    stationKey: '虹桥火车站',
    name: '虹桥火车站地铁站',
    shortLabel: '虹桥火车站',
    linesSummary: '2/10/17',
    lineBadges: [
      { label: '2号线', color: '#97D700' },
      { label: '10号线', color: '#C1A7E2' },
      { label: '17号线', color: '#BC796F' },
    ],
    pos: POI_METRO_AOH,
    markerPos: { x: -1870, y: -265 },
  },
  {
    id: 'metro-st-t2',
    stationKey: '虹桥2号航站楼',
    name: '虹桥2号航站楼地铁站',
    shortLabel: 'T2地铁站',
    linesSummary: '2/10/市域',
    lineBadges: [
      { label: '2号线', color: '#97D700' },
      { label: '10号线', color: '#C1A7E2' },
      { label: '市域机场线', color: '#00A0E9' },
    ],
    pos: POI_METRO_T2,
    markerPos: { x: -1240, y: -150 },
  },
  {
    id: 'metro-st-t1',
    stationKey: '虹桥1号航站楼',
    name: '虹桥1号航站楼地铁站',
    shortLabel: 'T1地铁站',
    linesSummary: '10号线',
    lineBadges: [{ label: '10号线', color: '#C1A7E2' }],
    pos: POI_METRO_T1,
    markerPos: POI_METRO_T1,
  },
];

export interface RunwaySpec {
  id: string;
  northId: string;
  southId: string;
  northEnd: Point2D;
  southEnd: Point2D;
  width: number;
  surface: 'asphalt' | 'concrete';
  displacedNorth: number;
  displacedSouth: number;
  lengthLabel: string;
}

const osmRwy18L = OSM_RUNWAYS.find((r) => r.ref.includes('18L') || r.ref.includes('36R'));
const osmRwy18R = OSM_RUNWAYS.find((r) => r.ref.includes('18R') || r.ref.includes('36L'));

export const RUNWAYS: RunwaySpec[] = [
  {
    id: '18L/36R',
    northId: '18L',
    southId: '36R',
    northEnd: osmRwy18L?.northEnd ?? { x: 139.5, y: 1675.6 },
    southEnd: osmRwy18L?.southEnd ?? { x: 297.0, y: -1709.2 },
    width: 45,
    surface: 'asphalt',
    displacedNorth: 100,
    displacedSouth: 100,
    lengthLabel: '3400m × 45m',
  },
  {
    id: '18R/36L',
    northId: '18R',
    southId: '36L',
    northEnd: osmRwy18R?.northEnd ?? { x: -226.3, y: 1659.0 },
    southEnd: osmRwy18R?.southEnd ?? { x: -72.0, y: -1619.5 },
    width: 60,
    surface: 'concrete',
    displacedNorth: 120,
    displacedSouth: 120,
    lengthLabel: '3300m × 60m',
  },
];

/** Exact compass heading (deg, 0=N, 90=E) along a runway facing 'north' (36R/36L) or 'south' (18L/18R). */
export function runwayHeadingDeg(rwy: RunwaySpec, dir: 'north' | 'south'): number {
  const dx = dir === 'north' ? rwy.northEnd.x - rwy.southEnd.x : rwy.southEnd.x - rwy.northEnd.x;
  const dy = dir === 'north' ? rwy.northEnd.y - rwy.southEnd.y : rwy.southEnd.y - rwy.northEnd.y;
  return ((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360;
}

/** Point on the true (unclamped extended) runway centerline at world y. */
export function runwayCenterAtY(rwy: RunwaySpec, y: number): Point2D {
  const dy = rwy.northEnd.y - rwy.southEnd.y;
  const t = Math.abs(dy) > 1e-6 ? (y - rwy.southEnd.y) / dy : 0;
  return {
    x: rwy.southEnd.x + (rwy.northEnd.x - rwy.southEnd.x) * t,
    y,
  };
}

/** Point distMeters inward from 'north' or 'south' threshold end (negative extends past the end). */
export function runwayPointFromEnd(
  rwy: RunwaySpec,
  end: 'north' | 'south',
  distMeters: number,
): Point2D {
  const from = end === 'north' ? rwy.northEnd : rwy.southEnd;
  const to = end === 'north' ? rwy.southEnd : rwy.northEnd;
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const len = Math.hypot(dx, dy) || 1;
  return {
    x: from.x + (dx / len) * distMeters,
    y: from.y + (dy / len) * distMeters,
  };
}

/** Project a world coordinate onto a runway's true centerline axis. */
export function projectOntoRunway(
  rwy: RunwaySpec,
  p: Point2D,
): { sFromNorth: number; sFromSouth: number; lateral: number; length: number; closest: Point2D } {
  const vx = rwy.southEnd.x - rwy.northEnd.x;
  const vy = rwy.southEnd.y - rwy.northEnd.y;
  const length = Math.hypot(vx, vy) || 1;
  const ux = vx / length;
  const uy = vy / length;
  const dx = p.x - rwy.northEnd.x;
  const dy = p.y - rwy.northEnd.y;
  const sFromNorth = dx * ux + dy * uy;
  const sFromSouth = length - sFromNorth;
  // Signed lateral offset perpendicular to north->south axis
  const lateral = dx * -uy + dy * ux;
  return {
    sFromNorth,
    sFromSouth,
    lateral,
    length,
    closest: {
      x: rwy.northEnd.x + ux * sFromNorth,
      y: rwy.northEnd.y + uy * sFromNorth,
    },
  };
}

export interface ApronPolygon {
  id: string;
  points: Point2D[];
  surface: 'concrete' | 'asphalt';
}

export const APRONS: ApronPolygon[] = [
  {
    id: 't2-apron',
    surface: 'concrete',
    points: [
      { x: -1010, y: 740 },
      { x: -445, y: 740 },
      { x: -445, y: -1150 },
      { x: -980, y: -1150 },
      { x: -980, y: -470 },
      { x: -910, y: -370 },
      { x: -910, y: 120 },
      { x: -1010, y: 220 },
    ],
  },
  {
    id: 't2-remote-north',
    surface: 'concrete',
    points: [
      { x: -960, y: 1180 },
      { x: -445, y: 1180 },
      { x: -445, y: 740 },
      { x: -960, y: 740 },
    ],
  },
  {
    id: 't1-apron',
    surface: 'concrete',
    points: [
      { x: 340, y: 480 },
      { x: 675, y: 480 },
      { x: 695, y: -620 },
      { x: 340, y: -620 },
    ],
  },
  {
    id: 'east-fbo-apron',
    surface: 'concrete',
    points: [
      { x: 350, y: -620 },
      { x: 745, y: -620 },
      { x: 745, y: -1120 },
      { x: 350, y: -1120 },
    ],
  },
  {
    id: 'east-hangar-apron',
    surface: 'concrete',
    points: [
      { x: 340, y: 1340 },
      { x: 1080, y: 1340 },
      { x: 1080, y: 660 },
      { x: 340, y: 660 },
    ],
  },
  {
    id: 'fbo-apron',
    surface: 'concrete',
    points: [
      { x: -880, y: -1160 },
      { x: -550, y: -1160 },
      { x: -550, y: -1418 },
      { x: -880, y: -1418 },
    ],
  },
];

export interface BuildingFootprint {
  id: string;
  label: string;
  kind: 'terminal' | 'station' | 'hub' | 'tower' | 'service';
  points: Point2D[];
  heightFactor: number;
}

export const BUILDINGS: BuildingFootprint[] = [
  // Terminal 2 Main Building (aligned to OSM relation/21913345)
  {
    id: 't2-main',
    label: 'T2 航站楼',
    kind: 'terminal',
    heightFactor: 1.0,
    points: [
      { x: -1255, y: -119 },
      { x: -1060, y: -110 },
      { x: -1006, y: -50 },
      { x: -1016, y: 199 },
      { x: -998, y: 367 },
      { x: -867, y: 104 },
      { x: -582, y: 118 },
      { x: -580, y: 80 },
      { x: -895, y: -13 },
      { x: -879, y: -357 },
      { x: -557, y: -420 },
      { x: -555, y: -457 },
      { x: -841, y: -471 },
      { x: -953, y: -594 },
      { x: -954, y: -745 },
      { x: -1008, y: -491 },
      { x: -1013, y: -312 },
      { x: -1248, y: -285 },
    ],
  },
  // Hongqiao Transportation Center / Airport Link Hub (aligned to OSM way/449054625)
  {
    id: 'gtc-hub',
    label: '虹桥交通中心',
    kind: 'hub',
    heightFactor: 0.65,
    points: [
      { x: -1487, y: -121 },
      { x: -1250, y: -121 },
      { x: -1250, y: -292 },
      { x: -1487, y: -292 },
    ],
  },
  // Shanghai Hongqiao Railway Station Main Canopy (aligned to OSM canopies & way/70364443)
  {
    id: 'rail-station',
    label: '上海虹桥站',
    kind: 'station',
    heightFactor: 1.15,
    points: [
      { x: -1883, y: 29 },
      { x: -1510, y: 29 },
      { x: -1502, y: -475 },
      { x: -1877, y: -475 },
    ],
  },
  // Terminal 1 Building (aligned to OSM way/93184730)
  {
    id: 't1-a',
    label: 'T1 航站楼',
    kind: 'terminal',
    heightFactor: 0.85,
    points: [
      { x: 674, y: -20 },
      { x: 1010, y: -20 },
      { x: 990, y: -444 },
      { x: 674, y: -444 },
    ],
  },
  // Historic & Main ATC Tower near T1
  {
    id: 't1-tower',
    label: '虹桥塔台',
    kind: 'tower',
    heightFactor: 1.5,
    points: [
      { x: 540, y: 420 },
      { x: 590, y: 420 },
      { x: 590, y: 370 },
      { x: 540, y: 370 },
    ],
  },
  // West ATC Tower
  {
    id: 'west-tower',
    label: '西塔台',
    kind: 'tower',
    heightFactor: 1.4,
    points: [
      { x: -120, y: 20 },
      { x: -80, y: 20 },
      { x: -80, y: -20 },
      { x: -120, y: -20 },
    ],
  },
  // China Eastern Hangar near FBO (aligned to OSM way/327613444)
  {
    id: 'fbo-hangar',
    label: '东航机库 / 公务机',
    kind: 'service',
    heightFactor: 0.75,
    points: [
      { x: -647, y: -1420 },
      { x: -549, y: -1420 },
      { x: -549, y: -1573 },
      { x: -647, y: -1573 },
    ],
  },
];

export const GTC_SKYLIGHTS: { x: number; y: number; w: number; h: number }[] = [
  { x: -1450, y: -165, w: 165, h: 32 },
  { x: -1450, y: -215, w: 165, h: 32 },
  { x: -1450, y: -265, w: 165, h: 32 },
];

export const SKYBRIDGES: { from: Point2D; to: Point2D }[] = [
  { from: { x: -1505, y: -165 }, to: { x: -1485, y: -165 } },
  { from: { x: -1505, y: -245 }, to: { x: -1485, y: -245 } },
  { from: { x: -1255, y: -165 }, to: { x: -1235, y: -165 } },
  { from: { x: -1255, y: -245 }, to: { x: -1235, y: -245 } },
];

export const TRAFFIC_LIGHTS: Point2D[] = [
  { x: -1150, y: 320 },
  { x: -1150, y: -560 },
];

export type OsmRoadClass = 'motorway' | 'trunk' | 'ramp' | 'primary' | 'secondary' | 'tertiary';

export interface OsmRoadWay {
  id: string;
  cls: OsmRoadClass;
  layer: number;
  oneway: boolean;
  name: string;
  points: Point2D[];
}

export interface OsmTrafficRoute {
  id: string;
  name: string;
  cls: OsmRoadClass;
  elevated: boolean;
  oneway: boolean;
  points: Point2D[];
}

export interface OsmRoadLabel {
  name: string;
  pos: Point2D;
  elevated: boolean;
}

interface OsmRoadsJsonPayload {
  roads?: {
    id: string;
    cls: string;
    layer?: number;
    oneway?: boolean;
    name?: string;
    points: [number, number][];
  }[];
  trafficRoutes?: {
    id: string;
    name: string;
    cls: string;
    elevated?: boolean;
    oneway?: boolean;
    points: [number, number][];
  }[];
  labels?: {
    name: string;
    pos: [number, number];
    elevated?: boolean;
  }[];
  busCorridors?: Record<string, [number, number][]>;
  signals?: [number, number][];
}

export const OSM_ROADS: OsmRoadWay[] = [];

export const OSM_TRAFFIC_ROUTES: OsmTrafficRoute[] = [];

export const OSM_ROAD_LABELS: OsmRoadLabel[] = [];

export const OSM_BUS_CORRIDORS: Record<string, Point2D[]> = {};

let osmRoadsLoaded = false;
let osmRoadsLoadPromise: Promise<boolean> | null = null;

/** Returns whether the 211 KB OSM road network chunk has been loaded and projected into world coordinates. */
export function isOsmRoadsLoaded(): boolean {
  return osmRoadsLoaded;
}

/**
 * Dynamically load and project `osm-roads.json` on demand (deduplicating concurrent calls).
 * Populates `OSM_ROADS`, `OSM_TRAFFIC_ROUTES`, `OSM_ROAD_LABELS`, `OSM_BUS_CORRIDORS`, and `TRAFFIC_LIGHTS` in place.
 * Resolves to `true` on initial load completion, or `false` if already loaded.
 */
export async function loadOsmRoadsAsync(): Promise<boolean> {
  if (osmRoadsLoaded) return false;
  if (osmRoadsLoadPromise) return osmRoadsLoadPromise;

  osmRoadsLoadPromise = (async () => {
    try {
      const mod = await import('../data/osm-roads.json');
      const raw = (mod.default ?? mod) as unknown as OsmRoadsJsonPayload;

      if (osmRoadsLoaded) return false;

      if (Array.isArray(raw.roads)) {
        for (const r of raw.roads) {
          OSM_ROADS.push({
            id: r.id,
            cls: r.cls as OsmRoadClass,
            layer: Number(r.layer ?? 0),
            oneway: Boolean(r.oneway),
            name: r.name ?? '',
            points: r.points.map(([lat, lon]) => latLonToWorld(lat, lon)),
          });
        }
      }

      if (Array.isArray(raw.trafficRoutes)) {
        for (const tr of raw.trafficRoutes) {
          OSM_TRAFFIC_ROUTES.push({
            id: tr.id,
            name: tr.name,
            cls: tr.cls as OsmRoadClass,
            elevated: Boolean(tr.elevated),
            oneway: Boolean(tr.oneway),
            points: tr.points.map(([lat, lon]) => latLonToWorld(lat, lon)),
          });
        }
      }

      if (Array.isArray(raw.labels)) {
        for (const lb of raw.labels) {
          OSM_ROAD_LABELS.push({
            name: lb.name,
            pos: latLonToWorld(lb.pos[0], lb.pos[1]),
            elevated: Boolean(lb.elevated),
          });
        }
      }

      if (raw.busCorridors && typeof raw.busCorridors === 'object') {
        for (const [key, pts] of Object.entries(raw.busCorridors)) {
          OSM_BUS_CORRIDORS[key] = pts.map(([lat, lon]) => latLonToWorld(lat, lon));
        }
      }

      if (Array.isArray(raw.signals) && raw.signals.length > 0) {
        TRAFFIC_LIGHTS.splice(
          0,
          TRAFFIC_LIGHTS.length,
          ...raw.signals.map(([lat, lon]) => latLonToWorld(lat, lon)),
        );
      }

      osmRoadsLoaded = true;
      return true;
    } finally {
      osmRoadsLoadPromise = null;
    }
  })();

  return osmRoadsLoadPromise;
}

export interface MetroLineSpec {
  id: string;
  name: string;
  color: string;
  isAirportLink?: boolean;
  path: Point2D[];
  stations: { name: string; pos: Point2D }[];
}

export const METRO_LINES: MetroLineSpec[] = [
  {
    id: 'line2',
    name: '地铁 2 号线',
    color: '#97D700',
    path: [
      { x: -2950, y: -230 },
      POI_METRO_AOH,
      POI_METRO_T2,
      { x: -200, y: -185 },
      { x: 1650, y: -140 },
    ],
    stations: [
      { name: '虹桥火车站', pos: POI_METRO_AOH },
      { name: '虹桥2号航站楼', pos: POI_METRO_T2 },
    ],
  },
  {
    id: 'line10',
    name: '地铁 10 号线',
    color: '#C1A7E2',
    path: [
      { x: -2950, y: -258 },
      { x: POI_METRO_AOH.x, y: POI_METRO_AOH.y - 26 },
      { x: POI_METRO_T2.x, y: POI_METRO_T2.y - 26 },
      { x: -200, y: -360 },
      POI_METRO_T1,
      { x: 1650, y: -490 },
    ],
    stations: [
      { name: '虹桥火车站', pos: { x: POI_METRO_AOH.x, y: POI_METRO_AOH.y - 26 } },
      { name: '虹桥2号航站楼', pos: { x: POI_METRO_T2.x, y: POI_METRO_T2.y - 26 } },
      { name: '虹桥1号航站楼', pos: POI_METRO_T1 },
    ],
  },
  {
    id: 'line17',
    name: '地铁 17 号线',
    color: '#BC796F',
    path: [
      { x: -2950, y: 95 },
      { x: -2450, y: -55 },
      { x: POI_METRO_AOH.x, y: POI_METRO_AOH.y + 26 },
    ],
    stations: [
      { name: '虹桥火车站', pos: { x: POI_METRO_AOH.x, y: POI_METRO_AOH.y + 26 } },
    ],
  },
  {
    id: 'airport-link',
    name: '市域机场线',
    color: '#00A0E9',
    isAirportLink: true,
    path: [
      { x: -1460, y: 520 },
      { x: -1360, y: -60 },
      { x: POI_METRO_T2.x, y: POI_METRO_T2.y - 52 },
      { x: -1150, y: -820 },
      { x: -840, y: -1520 },
      { x: -260, y: -2060 },
      { x: 650, y: -2320 },
      { x: 1650, y: -2420 },
    ],
    stations: [
      { name: '虹桥2号航站楼站（市域铁）', pos: { x: POI_METRO_T2.x, y: POI_METRO_T2.y - 52 } },
    ],
  },
];

export interface TransferCorridorSpec {
  id: string;
  name: string;
  walkLabel: string;
  color: string;
  points: Point2D[];
  labelPos: Point2D;
}

export const TRANSFER_CORRIDORS: TransferCorridorSpec[] = [
  {
    id: 'hsr-t2-b1',
    name: 'B1 空铁换乘通廊（虹桥站 ↔ T2）',
    walkLabel: '步行 10–15 分 · 自动步道',
    color: '#10B981',
    points: [
      POI_METRO_AOH,
      { x: -1520, y: -225 },
      { x: -1188, y: -223 },
      { x: -995, y: -225 },
    ],
    labelPos: { x: -1355, y: -175 },
  },
  {
    id: 'west-hub-hsr',
    name: '西交通中心 ↔ 虹桥站',
    walkLabel: '步行 4 分',
    color: '#38BDF8',
    points: [
      { x: -1961, y: -227 },
      POI_METRO_AOH,
    ],
    labelPos: { x: -1830, y: -185 },
  },
  {
    id: 't2-t1-link',
    name: 'T2 ↔ T1 免费摆渡 / 10号线',
    walkLabel: '10号线 4分 / 摆渡 15分',
    color: '#C084FC',
    points: [
      { x: -995, y: -225 },
      { x: -580, y: -305 },
      { x: -200, y: -360 },
      { x: 420, y: -345 },
      { x: 854, y: -241 },
    ],
    labelPos: { x: -80, y: -400 },
  },
  {
    id: 'airport-link-pvg',
    name: '市域机场线（虹桥 ↔ 浦东）',
    walkLabel: '40 分钟直达浦东 T1/T2',
    color: '#00A0E9',
    points: [
      { x: -1240, y: -277 },
      { x: -1150, y: -820 },
      { x: -840, y: -1520 },
    ],
    labelPos: { x: -1020, y: -960 },
  },
];

export interface HighwaySpec {
  id: string;
  name: string;
  width: number;
  points: Point2D[];
  twoWay: boolean;
}

export const HIGHWAYS: HighwaySpec[] = [
  {
    id: 'songze',
    name: '崧泽高架',
    width: 34,
    twoWay: true,
    points: [
      { x: -2950, y: 1580 },
      { x: -1850, y: 1520 },
      { x: -750, y: 1540 },
      { x: 650, y: 1620 },
      { x: 1650, y: 1660 },
    ],
  },
  {
    id: 'jiamin',
    name: '嘉闵高架',
    width: 34,
    twoWay: true,
    points: [
      { x: -2280, y: 2200 },
      { x: -2260, y: 400 },
      { x: -2240, y: -1100 },
      { x: -2220, y: -2350 },
    ],
  },
  {
    id: 'g50-yanan',
    name: '延安/沪渝高架',
    width: 36,
    twoWay: true,
    points: [
      { x: -2950, y: -1950 },
      { x: -1400, y: -1930 },
      { x: 150, y: -1960 },
      { x: 1650, y: -1880 },
    ],
  },
  {
    id: 's20-outer',
    name: 'S20 外环高速',
    width: 36,
    twoWay: true,
    points: [
      { x: 1180, y: 2200 },
      { x: 1160, y: 200 },
      { x: 1140, y: -1200 },
      { x: 1130, y: -2350 },
    ],
  },
  {
    id: 'shenkun',
    name: '申昆路 / 虹翔路',
    width: 22,
    twoWay: true,
    points: [
      { x: -1150, y: 1500 },
      { x: -1150, y: 380 },
      { x: -1150, y: -900 },
      { x: -1150, y: -1920 },
    ],
  },
];

export interface RailTrackSpec {
  index: number;
  xOffset: number;
  points: Point2D[];
  direction: 'north' | 'south' | 'both';
}

export const RAIL_TRACKS: RailTrackSpec[] = Array.from({ length: 16 }, (_, idx) => {
  const t = idx / 15;
  const xNorthPlatform = -1855 + t * 320;
  const xSouthPlatform = -1835 + t * 320;
  return {
    index: idx + 1,
    xOffset: (xNorthPlatform + xSouthPlatform) * 0.5,
    direction: idx < 8 ? 'north' : 'south',
    points: [
      { x: -1945 + t * 90, y: 2350 },
      { x: -1795 + t * 75, y: 1880 },
      { x: -1765 + t * 85, y: 1250 },
      { x: -1815 + t * 185, y: 580 },
      { x: xNorthPlatform, y: 20 },
      { x: xSouthPlatform, y: -460 },
      { x: -1745 + t * 165, y: -950 },
      { x: -1645 + t * 90, y: -1500 },
      { x: -1625 + t * 85, y: -2050 },
      { x: -1650 + t * 125, y: -2350 },
    ],
  };
});

export interface CloverHallSpec {
  center: Point2D;
  radius: number;
  petalAngleDeg: number[];
  label: string;
}

/**
 * National Exhibition and Convention Center (Shanghai "Four-Leaf Clover"),
 * ~1.5 km west of Shanghai Hongqiao Railway Station (31.1904° N, 121.3005° E).
 */
export const NECC_CLOVER: CloverHallSpec = {
  center: latLonToWorld(31.1904, 121.3005),
  radius: 255,
  petalAngleDeg: [45, 135, 225, 315],
  label: '国家会展中心（四叶草）',
};

/**
 * Representative building footprints in the Hongqiao CBD Core Area
 * (Shenchang Rd / Suhong Rd / Zhouhong Rd / Shenhong Rd, west of Hongqiao Station).
 * Coordinates `(x, y)` denote block centers in world meters; `w`, `h` are dimensions in meters.
 */
export const CBD_BLOCKS: {
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  angleDeg?: number;
}[] = [
  { name: '虹桥天地', x: -2220, y: -260, w: 170, h: 120, angleDeg: -4 },
  { name: '虹桥天地南区', x: -2230, y: -475, w: 165, h: 115, angleDeg: -4 },
  { name: '虹桥万科中心', x: -2210, y: 120, w: 175, h: 130, angleDeg: -4 },
  { name: '龙湖虹桥天街', x: -2510, y: -430, w: 210, h: 155, angleDeg: -4 },
  { name: '虹桥绿谷', x: -2520, y: -150, w: 205, h: 145, angleDeg: -4 },
  { name: '虹桥汇', x: -2490, y: 155, w: 185, h: 135, angleDeg: -4 },
  { name: '虹桥正荣中心', x: -2360, y: 455, w: 180, h: 125, angleDeg: -3 },
  { name: '虹桥协信中心', x: -2140, y: 540, w: 165, h: 130, angleDeg: -3 },
  { name: '虹桥新地中心', x: -2380, y: -735, w: 185, h: 120, angleDeg: -4 },
];

/** Shanghai Bus 71 Medium-Capacity BRT dedicated corridor (Yan'an W Rd / Huqingping Hwy / Shenkun Rd Hub). */
export const BRT71_CORRIDOR: { name: string; points: Point2D[] } = {
  name: '71 路中运量专用道（延安西路 — 申昆路枢纽）',
  points: [
    { x: 1960, y: -1160 },
    { x: 1620, y: -1460 },
    { x: 1180, y: -1690 },
    { x: 520, y: -1990 },
    { x: -180, y: -2110 },
    { x: -860, y: -2140 },
    { x: -1020, y: -1860 },
    { x: -1185, y: -1440 },
    { x: -1245, y: -960 },
    { x: -1260, y: -460 },
    { x: -1275, y: -180 },
  ],
};

export interface EasterEggLandmark {
  id:
    | 'spotters'
    | 'old-tower'
    | 'taxi-queue'
    | 'c919-hero'
    | 'fbo-base'
    | 'necc-clover'
    | 'sync-shot'
    | 'airport-link';
  title: string;
  subtitle: string;
  description: string;
  pos: Point2D;
  radius: number;
}

export const EASTER_EGGS: EasterEggLandmark[] = [
  {
    id: 'spotters',
    title: '空港一路观机坪',
    subtitle: '虹桥经典拍机点 · Runway Spotters',
    description:
      '东跑道（18L/36R）南端外侧的传奇拍机点！每当航班五边低空掠过准备接地时，地面上的摄影师们都会举起长焦镜头疯狂连拍（注意看镜头闪光）。',
    pos: { x: 325, y: -1830 },
    radius: 55,
  },
  {
    id: 'old-tower',
    title: '虹桥老塔台',
    subtitle: 'T1 航站楼旁的历史地标',
    description:
      '守护虹桥东侧航站楼与东跑道数十年的老塔台，见证了虹桥从军民合用小机场成长为长三角门户枢纽。如今西塔台协同指挥双跑道独立平行运行。',
    pos: { x: 565, y: 395 },
    radius: 50,
  },
  {
    id: 'taxi-queue',
    title: 'T2 出租车蓄车长龙',
    subtitle: '虹桥枢纽经典风景线',
    description:
      '大众薄荷绿、强生明黄、锦江深蓝……上海三大经典出租车在 T2 到达层外排队候客，与旁边的高铁客流无缝衔接。',
    pos: { x: -1095, y: -640 },
    radius: 65,
  },
  {
    id: 'c919-hero',
    title: '国产大飞机 C919 专属航班',
    subtitle: '东航全球首架 B-919A · MU9191',
    description:
      '上海虹桥是中国商飞 C919 商业运营的摇篮！东航 MU9191 每日从这里飞往北京大兴、成都天府与西安。在场内找到并点击正在运行中的 C919 即可点亮。',
    pos: { x: -780, y: -100 },
    radius: 55,
  },
  {
    id: 'fbo-base',
    title: '虹桥公务机基地 FBO',
    subtitle: 'T2 南侧高端公务机坪',
    description:
      '中国内地最繁忙的公务机运营基地之一！湾流 G650ER、庞巴迪环球快车等公务机停靠于此，拥有独立候机楼与机库。',
    pos: { x: -765, y: -1320 },
    radius: 60,
  },
  {
    id: 'necc-clover',
    title: '国家会展中心 · 四叶草',
    subtitle: '进博会主会场 · 虹桥西侧标志性地标',
    description:
      '中国国际进口博览会永久主会场！标志性的“四叶草”四叶展馆坐落于虹桥火车站正西侧约 1.5 公里，经由地铁 2 号线及地下通廊与虹桥综合交通枢纽直线相连。',
    pos: { x: NECC_CLOVER.center.x, y: NECC_CLOVER.center.y },
    radius: 180,
  },
  {
    id: 'sync-shot',
    title: '空铁同框黄金机位',
    subtitle: '双跑道起降 × 复兴号高铁同屏交汇',
    description:
      '上海虹桥独一无二的交通奇观！当东/西跑道航班进近接地或离场拉起的同时，CR400AF 复兴号动车组正高速驶出虹桥站咽喉区，触发空铁同框瞬间即可自动解锁。',
    pos: { x: -940, y: 620 },
    radius: 70,
  },
  {
    id: 'airport-link',
    title: '上海机场联络线',
    subtitle: '市域 C 型动车 · 40 分钟直达浦东国际机场',
    description:
      '连接上海虹桥与浦东两大国际航空枢纽的高速市域铁路！市域 C 型动车组以最高 160 km/h 疾驰，约 40 分钟即可跨城直达浦东国际机场。点击市域机场线或对应车站解锁。',
    pos: { x: POI_METRO_T2.x, y: POI_METRO_T2.y - 52 },
    radius: 65,
  },
];

export interface CameraPreset {
  id: string;
  label: string;
  x: number;
  y: number;
  zoom: number;
}

export const CAMERA_PRESETS: CameraPreset[] = [
  { id: 'overview', label: '全景', x: -450, y: -150, zoom: 0.34 },
  { id: 't2', label: 'T2', x: -780, y: -180, zoom: 0.72 },
  { id: 'runways', label: '双跑道', x: 35, y: -20, zoom: 0.45 },
  { id: 't1', label: 'T1', x: 750, y: -230, zoom: 0.78 },
  { id: 'hsr', label: '虹桥站', x: -1690, y: -220, zoom: 0.65 },
  { id: 'hub', label: '综合枢纽', x: -1450, y: -210, zoom: 0.56 },
  { id: 'fbo', label: '公务机', x: -720, y: -1320, zoom: 0.88 },
];
