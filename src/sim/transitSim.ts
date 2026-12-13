import {
  FALLBACK_AOH_TRAINS,
  formatMinHHMM,
  matchesTrainCode,
  type AohTrainLite,
} from '../data/hsrTrains';
import {
  getActiveMetroScheduledTrips,
  getMetroStationBoard,
  type MetroDirectionDeparture,
} from '../data/metroSchedule';
import {
  getActiveBusScheduledTrips,
  getBusBoardRows,
  type BusHubId,
} from '../data/busSchedule';
import type { AircraftState } from '../data/provider';
import {
  BUS_HUBS,
  HIGHWAYS,
  METRO_LINES,
  OSM_BUS_CORRIDORS,
  OSM_TRAFFIC_ROUTES,
  type Point2D,
  RAIL_TRACKS,
  TRAFFIC_LIGHTS,
} from '../world/hongqiaoMap';

export interface HsrTrain {
  id: string;
  trainNo: string;
  model: 'CR400AF' | 'CR400BF';
  route: string;
  trackIndex: number;
  platform: string;
  direction: 'NORTH' | 'SOUTH';
  progress: number; // 0..1 along track polyline
  speedKmh: number;
  status: 'ARRIVING' | 'BOARDING' | 'DEPARTING';
  dwellRemainingSec: number;
  x: number;
  y: number;
  heading: number;
  carCount: 8 | 16;
  emuModel: string;
  emuNos: string[];
  startStation: string;
  endStation: string;
  yard: 'HIGH_SPEED' | 'COMPREHENSIVE';
  gate: string;
  schedTimeStr: string;
  prevStation?: string;
  nextStation?: string;
  role: AohTrainLite['role'];
  arriveTimeStr: string;
  departTimeStr: string;
  directionLabel: string;
  stops?: [string, string, string][];
}

export interface MetroTrain {
  id: string;
  lineId: string;
  lineName: string;
  color: string;
  carCount: 4 | 6 | 8;
  trainTypeLabel: string;
  isSuburbanEmu: boolean;
  progress: number;
  direction: 1 | -1;
  speed: number;
  x: number;
  y: number;
  heading: number;
  terminus: string;
  nextMin: number | null;
  statusZh: string;
}

export interface HubBus {
  id: string;
  routeNo: string;
  hubId: BusHubId;
  hubName: string;
  bayLabel: string;
  terminus: string;
  fare: string;
  isNight: boolean;
  isAirportExpress: boolean;
  color: string;
  nextMin: number | null;
  statusZh: string;
  roadIdx: number;
  progress: number;
  dir: 1 | -1;
  speed: number;
  x: number;
  y: number;
  heading: number;
}

export interface RoadVehicle {
  routeIdx: number;
  elevated: boolean;
  oneway: boolean;
  progress: number;
  laneSign: 1 | -1;
  speed: number;
  color: string;
  x: number;
  y: number;
  heading: number;
}

export interface QueueTaxi {
  x: number;
  y: number;
  color: string;
}

export interface GroundServiceVehicle {
  id: string;
  kind: 'bus' | 'fuel' | 'baggage';
  terminalZone: 'T2' | 'T1';
  roadX: number;
  x: number;
  y: number;
  minY: number;
  maxY: number;
  dir: 1 | -1;
  speedMs: number;
  heading: number;
  serviceState: 'PATROL' | 'APPROACH' | 'SERVICING' | 'RETURN';
  serviceTimerSec: number;
  assignedAircraftId?: string;
  targetX?: number;
  targetY?: number;
}

export type TrafficLightPhase = 'NS_GREEN' | 'YELLOW' | 'EW_GREEN';

const PLATFORM_STOP_PROGRESS = 0.54;
const RUN_WINDOW_MIN = 2.5;
const ORIG_BOARD_LEAD_MIN = 10;
const TERM_DWELL_MIN = 6;
const SHANGHAI_OFFSET_MS = 8 * 60 * 60_000;

// North throat (progress = 0, y = +2350): Jinghu HSR, Huning Intercity, Husutong, Huning Yanjiang
const NORTH_ADJACENT_STATIONS = new Set<string>([
  '安亭北', '安亭西', '太仓', '太仓南', '常熟', '张家港', '南通', '南通西', '盐城',
  '昆山南', '阳澄湖', '苏州园区', '苏州', '苏州北', '无锡', '无锡东', '武进', '常州北',
  '镇江南', '南京南', '上海西', '上海', '花桥', '丹阳', '丹阳北', '戚墅堰', '惠山', '常州',
]);

// South throat (progress = 1, y = -2350): Hukun HSR, Husuhu HSR (including 苏州南/练塘/盛泽/湖州南浔/湖州东)
const SOUTH_ADJACENT_STATIONS = new Set<string>([
  '上海松江', '松江南', '练塘', '苏州南', '盛泽', '湖州南浔', '湖州东', '金山北',
  '嘉善南', '嘉兴南', '桐乡', '海宁西', '临平南', '杭州东', '杭州', '杭州西', '杭州南', '松江',
]);

// South fallback keywords MUST be checked before North so '苏州南' (沪苏湖) is never matched as '苏州' (北咽喉).
const SOUTH_CORRIDOR_KEYWORDS = [
  '苏州南', '练塘', '盛泽', '湖州', '南浔', '松江', '金山北', '嘉善', '嘉兴', '桐乡', '海宁', '临平',
  '杭州', '宁波', '温州', '台州', '金华', '义乌', '衢州', '上饶', '南昌', '长沙', '昆明', '贵阳',
  '广州', '深圳', '香港', '福州', '厦门', '绍兴', '黄山', '千岛湖', '苍南', '瑞安', '丽水', '温岭',
  '宁海', '玉环', '横店', '乐清', '永康', '江山', '兰溪', '赣州', '南宁', '湛江', '邵阳', '张家界',
  '湘潭', '武平', '宣城', '六盘水',
];

const NORTH_CORRIDOR_KEYWORDS = [
  '北京', '南京', '苏州', '无锡', '常州', '镇江', '徐州', '济南', '天津', '合肥', '蚌埠', '武汉',
  '汉口', '郑州', '西安', '太原', '青岛', '连云港', '盐城', '南通', '扬州', '泰州', '昆山', '宿迁',
  '淮安', '商丘', '石家庄', '太仓', '常熟', '张家港', '安亭', '阳澄湖', '武进', '丹阳', '江阴',
  '花桥', '戚墅堰', '惠山', '兰州', '银川', '西宁', '威海', '大连', '长春', '哈尔滨', '沈阳',
  '吉林', '丹东', '亳州', '界首', '焦作', '六安', '庐江', '安庆', '铜陵', '成都', '重庆', '沙坪坝',
  '泸州', '十堰',
];

export function resolveStationThroat(
  stationName: string | undefined,
  fallbackYard?: AohTrainLite['yard'],
): 'NORTH' | 'SOUTH' | null {
  const trimmed = stationName?.trim();
  if (trimmed) {
    if (SOUTH_ADJACENT_STATIONS.has(trimmed)) return 'SOUTH';
    if (NORTH_ADJACENT_STATIONS.has(trimmed)) return 'NORTH';
    if (SOUTH_CORRIDOR_KEYWORDS.some((k) => trimmed.includes(k))) return 'SOUTH';
    if (NORTH_CORRIDOR_KEYWORDS.some((k) => trimmed.includes(k))) return 'NORTH';
  }
  if (fallbackYard === 'HIGH_SPEED') return 'NORTH';
  if (fallbackYard === 'COMPREHENSIVE') return 'SOUTH';
  return null;
}

export function resolveTrainThroats(rec: AohTrainLite): {
  arriveThroat: 'NORTH' | 'SOUTH' | null;
  departThroat: 'NORTH' | 'SOUTH' | null;
} {
  if (rec.role === 'ORIGINATING') {
    const departThroat =
      resolveStationThroat(rec.nextStation) ??
      resolveStationThroat(rec.endStation, rec.yard) ??
      (rec.yard === 'HIGH_SPEED' ? 'NORTH' : 'SOUTH');
    return { arriveThroat: null, departThroat };
  }
  if (rec.role === 'TERMINATING') {
    const arriveThroat =
      resolveStationThroat(rec.prevStation) ??
      resolveStationThroat(rec.startStation, rec.yard) ??
      (rec.yard === 'HIGH_SPEED' ? 'NORTH' : 'SOUTH');
    return { arriveThroat, departThroat: null };
  }

  let arriveThroat =
    resolveStationThroat(rec.prevStation) ?? resolveStationThroat(rec.startStation);
  let departThroat =
    resolveStationThroat(rec.nextStation) ?? resolveStationThroat(rec.endStation);

  if (!arriveThroat && departThroat) {
    arriveThroat = departThroat === 'NORTH' ? 'SOUTH' : 'NORTH';
  } else if (!departThroat && arriveThroat) {
    departThroat = arriveThroat === 'NORTH' ? 'SOUTH' : 'NORTH';
  } else if (!arriveThroat && !departThroat) {
    arriveThroat = rec.yard === 'HIGH_SPEED' ? 'NORTH' : 'SOUTH';
    departThroat = arriveThroat === 'NORTH' ? 'SOUTH' : 'NORTH';
  }

  return { arriveThroat, departThroat };
}

function buildHsrDirectionLabel(
  role: AohTrainLite['role'],
  arriveThroat: 'NORTH' | 'SOUTH' | null,
  departThroat: 'NORTH' | 'SOUTH' | null,
): string {
  if (role === 'ORIGINATING') {
    return departThroat === 'NORTH' ? '北上 · 经北咽喉发车' : '南下 · 经南咽喉发车';
  }
  if (role === 'TERMINATING') {
    return arriveThroat === 'NORTH' ? '北来终到 · 经北咽喉进站' : '南来终到 · 经南咽喉进站';
  }
  if (arriveThroat === 'SOUTH' && departThroat === 'NORTH') {
    return '南来北往 · 经停';
  }
  if (arriveThroat === 'NORTH' && departThroat === 'SOUTH') {
    return '北来南往 · 经停';
  }
  return arriveThroat === 'NORTH' ? '北咽喉折返 · 经停' : '南咽喉折返 · 经停';
}

function getShanghaiMinutesFloat(date: Date): number {
  const shifted = new Date(date.getTime() + SHANGHAI_OFFSET_MS);
  return (
    shifted.getUTCHours() * 60 +
    shifted.getUTCMinutes() +
    (shifted.getUTCSeconds() + shifted.getUTCMilliseconds() / 1000) / 60
  );
}

function signedMinuteDiff(targetMin: number, nowMinFloat: number): number {
  let diff = nowMinFloat - targetMin;
  while (diff > 720) diff -= 1440;
  while (diff < -720) diff += 1440;
  return diff;
}

interface HsrKinematics {
  status: HsrTrain['status'];
  progress: number;
  direction: 'NORTH' | 'SOUTH';
  speedKmh: number;
  dwellRemainingSec: number;
  arriveThroat: 'NORTH' | 'SOUTH' | null;
  departThroat: 'NORTH' | 'SOUTH' | null;
}

function evaluateHsrKinematics(rec: AohTrainLite, nowMinFloat: number): HsrKinematics | null {
  const { arriveThroat, departThroat } = resolveTrainThroats(rec);
  const P = PLATFORM_STOP_PROGRESS;

  const evalOriginating = (depMin: number, depThroat: 'NORTH' | 'SOUTH'): HsrKinematics | null => {
    const diff = signedMinuteDiff(depMin, nowMinFloat);
    if (diff >= -ORIG_BOARD_LEAD_MIN && diff < 0) {
      return {
        status: 'BOARDING',
        progress: P,
        direction: depThroat,
        speedKmh: 0,
        dwellRemainingSec: Math.max(0, Math.round(-diff * 60)),
        arriveThroat: null,
        departThroat: depThroat,
      };
    }
    if (diff >= 0 && diff <= RUN_WINDOW_MIN) {
      const u = diff / RUN_WINDOW_MIN;
      const frac = u * u;
      const progress = depThroat === 'NORTH' ? P * (1 - frac) : P + (1 - P) * frac;
      return {
        status: 'DEPARTING',
        progress,
        direction: depThroat,
        speedKmh: Math.round(Math.min(240, 20 + u * 210)),
        dwellRemainingSec: 0,
        arriveThroat: null,
        departThroat: depThroat,
      };
    }
    return null;
  };

  const evalTerminating = (arrMin: number, arrThroat: 'NORTH' | 'SOUTH'): HsrKinematics | null => {
    const diff = signedMinuteDiff(arrMin, nowMinFloat);
    const inDirection: 'NORTH' | 'SOUTH' = arrThroat === 'NORTH' ? 'SOUTH' : 'NORTH';
    if (diff >= -RUN_WINDOW_MIN && diff < 0) {
      const u = (diff + RUN_WINDOW_MIN) / RUN_WINDOW_MIN;
      const frac = 1 - (1 - u) * (1 - u);
      const progress = arrThroat === 'NORTH' ? frac * P : 1 - frac * (1 - P);
      return {
        status: 'ARRIVING',
        progress,
        direction: inDirection,
        speedKmh: Math.round(Math.max(12, (1 - u) * 185)),
        dwellRemainingSec: 0,
        arriveThroat: arrThroat,
        departThroat: null,
      };
    }
    if (diff >= 0 && diff <= TERM_DWELL_MIN) {
      return {
        status: 'BOARDING',
        progress: P,
        direction: inDirection,
        speedKmh: 0,
        dwellRemainingSec: Math.max(0, Math.round((TERM_DWELL_MIN - diff) * 60)),
        arriveThroat: arrThroat,
        departThroat: null,
      };
    }
    return null;
  };

  if (rec.role === 'ORIGINATING') {
    if (rec.aohDepartMin === null || !departThroat) return null;
    return evalOriginating(rec.aohDepartMin, departThroat);
  }

  if (rec.role === 'TERMINATING') {
    if (rec.aohArriveMin === null || !arriveThroat) return null;
    return evalTerminating(rec.aohArriveMin, arriveThroat);
  }

  // THROUGH
  const arrMin = rec.aohArriveMin;
  const depMin = rec.aohDepartMin;
  if (arrMin === null && depMin === null) return null;
  if (arrMin === null && depMin !== null && departThroat) {
    return evalOriginating(depMin, departThroat);
  }
  if (depMin === null && arrMin !== null && arriveThroat) {
    return evalTerminating(arrMin, arriveThroat);
  }
  if (arrMin === null || depMin === null || !arriveThroat || !departThroat) return null;

  let dwellMin = depMin - arrMin;
  if (dwellMin < 0) dwellMin += 1440;
  const diffFromA = signedMinuteDiff(arrMin, nowMinFloat);

  if (diffFromA >= -RUN_WINDOW_MIN && diffFromA < 0) {
    const u = (diffFromA + RUN_WINDOW_MIN) / RUN_WINDOW_MIN;
    const frac = 1 - (1 - u) * (1 - u);
    const progress = arriveThroat === 'NORTH' ? frac * P : 1 - frac * (1 - P);
    const inDirection: 'NORTH' | 'SOUTH' = arriveThroat === 'NORTH' ? 'SOUTH' : 'NORTH';
    return {
      status: 'ARRIVING',
      progress,
      direction: inDirection,
      speedKmh: Math.round(Math.max(12, (1 - u) * 185)),
      dwellRemainingSec: 0,
      arriveThroat,
      departThroat,
    };
  }

  if (diffFromA >= 0 && diffFromA < dwellMin) {
    return {
      status: 'BOARDING',
      progress: P,
      direction: departThroat,
      speedKmh: 0,
      dwellRemainingSec: Math.max(0, Math.round((dwellMin - diffFromA) * 60)),
      arriveThroat,
      departThroat,
    };
  }

  if (diffFromA >= dwellMin && diffFromA <= dwellMin + RUN_WINDOW_MIN) {
    const u = (diffFromA - dwellMin) / RUN_WINDOW_MIN;
    const frac = u * u;
    const progress = departThroat === 'NORTH' ? P * (1 - frac) : P + (1 - P) * frac;
    return {
      status: 'DEPARTING',
      progress,
      direction: departThroat,
      speedKmh: Math.round(Math.min(240, 20 + u * 210)),
      dwellRemainingSec: 0,
      arriveThroat,
      departThroat,
    };
  }

  return null;
}

function mapTrackToIndex(yard: AohTrainLite['yard'], track: number): number {
  if (yard === 'COMPREHENSIVE') {
    const clamped = Math.max(20, Math.min(30, track));
    return Math.max(0, Math.min(5, Math.round(((30 - clamped) / 10) * 5)));
  }
  const clamped = Math.max(1, Math.min(19, track));
  return Math.max(6, Math.min(15, 6 + Math.round(((19 - clamped) / 18) * 9)));
}

function buildBusCorridors(): Point2D[][] {
  const eastN = OSM_BUS_CORRIDORS.EAST_HUB_N;
  const eastS = OSM_BUS_CORRIDORS.EAST_HUB_S;
  const westN = OSM_BUS_CORRIDORS.WEST_HUB_N;
  const westS = OSM_BUS_CORRIDORS.WEST_HUB_S;
  const t1N = OSM_BUS_CORRIDORS.T1_STOP_N;
  const t1S = OSM_BUS_CORRIDORS.T1_STOP_S;

  if (
    eastN?.length >= 2 &&
    eastS?.length >= 2 &&
    westN?.length >= 2 &&
    westS?.length >= 2 &&
    t1N?.length >= 2 &&
    t1S?.length >= 2
  ) {
    return [eastN, eastS, westN, westS, t1N, t1S];
  }

  const east = BUS_HUBS.find((h) => h.id === 'EAST_HUB')?.pos ?? { x: -1188, y: -223 };
  const west = BUS_HUBS.find((h) => h.id === 'WEST_HUB')?.pos ?? { x: -1961, y: -227 };
  const t1 = BUS_HUBS.find((h) => h.id === 'T1_STOP')?.pos ?? { x: 854, y: -241 };
  const songzeW = HIGHWAYS[0].points[1];
  const songzeC = HIGHWAYS[0].points[2];
  const songzeE = HIGHWAYS[0].points[3];
  const jiaminN = HIGHWAYS[1].points[0];
  const jiaminS = HIGHWAYS[1].points[3];
  const yananC = HIGHWAYS[2].points[2];
  const s20N = HIGHWAYS[3].points[0];
  const s20S = HIGHWAYS[3].points[3];

  return [
    [east, { x: -1150, y: -220 }, songzeW],
    [east, { x: -1150, y: -220 }, yananC],
    [west, jiaminN, songzeC],
    [west, jiaminS],
    [t1, s20N, songzeE],
    [t1, s20S],
  ];
}

interface ActiveTrafficRoute {
  points: Point2D[];
  lengthM: number;
  elevated: boolean;
  oneway: boolean;
}

interface PolylineCacheEntry {
  cumLens: number[];
  totalLen: number;
}

const PolylineCache = new WeakMap<Point2D[], PolylineCacheEntry>();

function getPolylineCache(points: Point2D[]): PolylineCacheEntry {
  let entry = PolylineCache.get(points);
  if (entry) return entry;
  const n = points.length;
  const cumLens = new Array<number>(Math.max(1, n));
  cumLens[0] = 0;
  let totalLen = 0;
  for (let i = 0; i < n - 1; i++) {
    totalLen += Math.hypot(points[i + 1].x - points[i].x, points[i + 1].y - points[i].y);
    cumLens[i + 1] = totalLen;
  }
  entry = { cumLens, totalLen };
  PolylineCache.set(points, entry);
  return entry;
}

function buildActiveTrafficRoutes(): ActiveTrafficRoute[] {
  const raw =
    OSM_TRAFFIC_ROUTES.length > 0
      ? OSM_TRAFFIC_ROUTES.map((r) => ({
          points: r.points,
          elevated: r.elevated,
          oneway: r.oneway,
        }))
      : HIGHWAYS.map((hw) => ({
          points: hw.points,
          elevated: true,
          oneway: false,
        }));
  return raw.map((r) => ({
    ...r,
    lengthM: Math.max(300, getPolylineCache(r.points).totalLen),
  }));
}

const METRO_LINE_LENGTHS: Record<string, number> = Object.fromEntries(
  METRO_LINES.map((line) => [line.id, Math.max(400, getPolylineCache(line.path).totalLen)]),
);

const CAR_COLORS = ['#F8FAFC', '#CBD5E1', '#1E293B', '#2DD4BF', '#FACC15', '#38BDF8'];

function pickRoadIdxForHub(hubId: BusHubId, routeIdx: number): number {
  if (hubId === 'EAST_HUB') return routeIdx % 2 === 0 ? 0 : 1;
  if (hubId === 'WEST_HUB') return routeIdx % 2 === 0 ? 2 : 3;
  return routeIdx % 2 === 0 ? 4 : 5;
}

function samplePolyline(
  points: Point2D[],
  t: number,
): { x: number; y: number; heading: number } {
  if (points.length === 0) return { x: 0, y: 0, heading: 180 };
  if (points.length === 1) return { x: points[0].x, y: points[0].y, heading: 180 };

  const clamped = Math.max(0, Math.min(1, t));
  const { cumLens, totalLen } = getPolylineCache(points);
  if (totalLen <= 1e-6) {
    return { x: points[0].x, y: points[0].y, heading: 180 };
  }

  const targetDist = clamped * totalLen;
  let lo = 0;
  let hi = points.length - 2;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (cumLens[mid + 1] < targetDist) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }

  const segStart = cumLens[lo];
  const segLen = cumLens[lo + 1] - segStart;
  const ratio = segLen > 1e-9 ? (targetDist - segStart) / segLen : 0;
  const p0 = points[lo];
  const p1 = points[lo + 1];
  const x = p0.x + (p1.x - p0.x) * ratio;
  const y = p0.y + (p1.y - p0.y) * ratio;
  const heading = ((Math.atan2(p1.x - p0.x, p1.y - p0.y) * 180) / Math.PI + 360) % 360;
  return { x, y, heading };
}

export class HongqiaoTransitSimulator {
  public hsrTrains: HsrTrain[] = [];
  public metroTrains: MetroTrain[] = [];
  public hubBuses: HubBus[] = [];
  public roadVehicles: RoadVehicle[] = [];
  public queueTaxis: QueueTaxi[] = [];
  public groundVehicles: GroundServiceVehicle[] = [];
  public trafficLightPhase: TrafficLightPhase = 'NS_GREEN';
  private lightTimerSec = 0;
  private syncCooldownSec = 0;
  private hsrCatalog: AohTrainLite[] = [...FALLBACK_AOH_TRAINS];
  private hsrTrackAssignments = new Map<string, number>();
  private prevHsrStatus = new Map<string, HsrTrain['status']>();
  private boardSyncAccumSec = 0;
  private simNowDate: Date | null = null;
  private dispatchedMetroTrips: MetroTrain[] = [];
  private dispatchedBusTrips: HubBus[] = [];
  private manualDispatchSeq = 1;
  private busCorridors: Point2D[][] = [];
  private busCorridorLengths: number[] = [];
  private activeTrafficRoutes: ActiveTrafficRoute[] = [];
  private onHsrDepartCallback?: (train: HsrTrain) => void;

  private currentNowDate(): Date {
    return this.simNowDate ?? new Date();
  }

  private refreshRoadGeometry(): void {
    this.busCorridors = buildBusCorridors();
    this.busCorridorLengths = this.busCorridors.map((pts) =>
      Math.max(400, getPolylineCache(pts).totalLen),
    );
    this.activeTrafficRoutes = buildActiveTrafficRoutes();
  }

  public setCallbacks(opts: { onHsrDepart?: (train: HsrTrain) => void }): void {
    this.onHsrDepartCallback = opts.onHsrDepart;
  }

  public reloadRoadCorridors(): void {
    this.refreshRoadGeometry();
    this.roadVehicles = [];
    this.seedRoads();

    for (const b of this.dispatchedBusTrips) {
      const corridor = this.busCorridors[b.roadIdx];
      const len = this.busCorridorLengths[b.roadIdx];
      if (!corridor || !len) continue;
      b.speed = (b.isAirportExpress ? 17.5 : 12.5) / len;
      const s = samplePolyline(corridor, Math.max(0, Math.min(1, b.progress)));
      const rad = (s.heading * Math.PI) / 180;
      const laneOffset = b.dir * 2.2;
      b.x = s.x + Math.cos(rad) * laneOffset;
      b.y = s.y - Math.sin(rad) * laneOffset;
      b.heading = b.dir === 1 ? s.heading : (s.heading + 180) % 360;
    }
    this.syncScheduledBuses(this.currentNowDate(), 0);
  }

  public getHourlyHsrHistogram(): { hour: number; count: number }[] {
    const buckets = Array.from({ length: 24 }, (_, hour) => ({ hour, count: 0 }));
    for (const rec of this.hsrCatalog) {
      const refMin = rec.aohDepartMin ?? rec.aohArriveMin;
      if (refMin === null || !Number.isFinite(refMin)) continue;
      const normMin = ((Math.floor(refMin) % 1440) + 1440) % 1440;
      const hour = Math.floor(normMin / 60);
      if (hour >= 0 && hour < 24) {
        buckets[hour].count += 1;
      }
    }
    return buckets;
  }

  public syncToSimTime(nowDate: Date | null, reseedHsr = false): void {
    this.simNowDate = nowDate;
    this.dispatchedMetroTrips = [];
    this.dispatchedBusTrips = [];
    const effective = this.currentNowDate();
    this.syncScheduledMetro(effective);
    this.syncScheduledBuses(effective);
    if (reseedHsr && this.hsrCatalog.length > 0) {
      this.syncScheduledHsr(effective, false);
    }
  }

  constructor() {
    this.refreshRoadGeometry();
    this.applyHsrTimetable(FALLBACK_AOH_TRAINS);
    const now = this.currentNowDate();
    this.syncScheduledMetro(now);
    this.syncScheduledBuses(now);
    this.seedRoads();
    this.seedTaxiQueue();
    this.seedGroundService();
  }

  public getHsrScheduleRecords(): AohTrainLite[] {
    return this.hsrCatalog;
  }

  public applyHsrTimetable(trains: AohTrainLite[], nowDate: Date = this.currentNowDate()): void {
    const catalog = trains.length > 0 ? trains : FALLBACK_AOH_TRAINS;
    this.hsrCatalog = catalog;
    this.syncScheduledHsr(nowDate, false);
  }

  private syncScheduledHsr(nowDate: Date = this.currentNowDate(), emitEvents = false): void {
    const nowMinFloat = getShanghaiMinutesFloat(nowDate);
    const activeEntries: { id: string; rec: AohTrainLite; kin: HsrKinematics }[] = [];
    const seenIds = new Set<string>();

    for (const rec of this.hsrCatalog) {
      const id = `hsr-${rec.trainCode}`;
      if (seenIds.has(id)) continue;
      const kin = evaluateHsrKinematics(rec, nowMinFloat);
      if (!kin) continue;
      seenIds.add(id);
      activeEntries.push({ id, rec, kin });
    }

    // Deterministic order so track allocation stays reproducible across runs
    activeEntries.sort((a, b) => a.rec.trainCode.localeCompare(b.rec.trainCode));

    // Release visual tracks for trains that have exited the station window
    for (const id of [...this.hsrTrackAssignments.keys()]) {
      if (!seenIds.has(id)) {
        this.hsrTrackAssignments.delete(id);
      }
    }

    const usedTracks = new Set<number>();
    const assignedInFrame = new Set<string>();

    // Pass 1: preserve already-assigned tracks for continuing active trains (prevents track jumping)
    for (const entry of activeEntries) {
      const existingTrack = this.hsrTrackAssignments.get(entry.id);
      if (existingTrack !== undefined && !usedTracks.has(existingTrack)) {
        usedTracks.add(existingTrack);
        assignedInFrame.add(entry.id);
      }
    }

    // Pass 2: assign preferred or nearest free visual track for newly active trains
    for (const entry of activeEntries) {
      if (assignedInFrame.has(entry.id)) continue;
      let trackIdx = mapTrackToIndex(entry.rec.yard, entry.rec.track);
      if (usedTracks.has(trackIdx)) {
        for (let offset = 1; offset < RAIL_TRACKS.length; offset++) {
          const right = trackIdx + offset;
          if (right < RAIL_TRACKS.length && !usedTracks.has(right)) {
            trackIdx = right;
            break;
          }
          const left = trackIdx - offset;
          if (left >= 0 && !usedTracks.has(left)) {
            trackIdx = left;
            break;
          }
        }
      }
      usedTracks.add(trackIdx);
      this.hsrTrackAssignments.set(entry.id, trackIdx);
    }

    const nextTrains: HsrTrain[] = [];
    const nextStatusMap = new Map<string, HsrTrain['status']>();

    for (const entry of activeEntries) {
      const trackIdx =
        this.hsrTrackAssignments.get(entry.id) ??
        mapTrackToIndex(entry.rec.yard, entry.rec.track);
      const train = this.buildHsrTrain(entry.rec, trackIdx, entry.kin);
      nextTrains.push(train);
      nextStatusMap.set(train.id, train.status);

      if (emitEvents) {
        const prevStatus = this.prevHsrStatus.get(train.id);
        if (prevStatus === 'BOARDING' && train.status === 'DEPARTING') {
          this.onHsrDepartCallback?.(train);
        }
      }
    }

    this.hsrTrains = nextTrains;
    this.prevHsrStatus = nextStatusMap;
  }

  public dispatchHsrTrain(trainCode: string): HsrTrain | null {
    const existing = this.hsrTrains.find((t) => matchesTrainCode(t.trainNo, trainCode));
    if (existing) return existing;

    const rec = this.hsrCatalog.find((t) => matchesTrainCode(t.trainCode, trainCode));
    if (!rec) return null;

    const { arriveThroat, departThroat } = resolveTrainThroats(rec);
    const direction: 'NORTH' | 'SOUTH' =
      departThroat ?? (arriveThroat === 'NORTH' ? 'SOUTH' : 'NORTH');
    const trackIdx = mapTrackToIndex(rec.yard, rec.track);
    const spawned = this.buildHsrTrain(rec, trackIdx, {
      status: 'BOARDING',
      progress: PLATFORM_STOP_PROGRESS,
      direction,
      speedKmh: 0,
      dwellRemainingSec: 120,
      arriveThroat,
      departThroat,
    });
    this.hsrTrains.push(spawned);
    return spawned;
  }

  private buildHsrTrain(
    rec: AohTrainLite,
    trackIndex: number,
    kin: HsrKinematics,
  ): HsrTrain {
    const clampedProgress = Math.max(0, Math.min(1, kin.progress));
    const track = RAIL_TRACKS[trackIndex];
    const sampled = samplePolyline(track.points, clampedProgress);
    const model: 'CR400AF' | 'CR400BF' = rec.emuModel.includes('AF') ? 'CR400AF' : 'CR400BF';
    const arriveTimeStr =
      rec.role === 'ORIGINATING' ? '始发' : formatMinHHMM(rec.aohArriveMin);
    const departTimeStr =
      rec.role === 'TERMINATING' ? '终到' : formatMinHHMM(rec.aohDepartMin);

    return {
      id: `hsr-${rec.trainCode}`,
      trainNo: rec.trainCode,
      model,
      route: `${rec.startStation} → ${rec.endStation}`,
      trackIndex,
      platform: `${rec.track}站台`,
      direction: kin.direction,
      progress: clampedProgress,
      speedKmh: kin.speedKmh,
      status: kin.status,
      dwellRemainingSec: kin.dwellRemainingSec,
      x: sampled.x,
      y: sampled.y,
      heading: kin.direction === 'SOUTH' ? sampled.heading : (sampled.heading + 180) % 360,
      carCount: rec.carCount,
      emuModel: rec.emuModel,
      emuNos: rec.emuNos,
      startStation: rec.startStation,
      endStation: rec.endStation,
      yard: rec.yard,
      gate: rec.gate,
      schedTimeStr: formatMinHHMM(rec.aohDepartMin ?? rec.aohArriveMin),
      prevStation: rec.prevStation,
      nextStation: rec.nextStation,
      role: rec.role,
      arriveTimeStr,
      departTimeStr,
      directionLabel: buildHsrDirectionLabel(rec.role, kin.arriveThroat, kin.departThroat),
      stops: rec.stops,
    };
  }

  private resolveMetroBoardMatch(
    board: MetroDirectionDeparture[],
    lineId: string,
    direction: 1 | -1,
  ): MetroDirectionDeparture | undefined {
    const matches = board.filter((b) => b.lineId === lineId);
    if (matches.length === 0) return undefined;
    if (direction === 1) {
      return matches.find((b) => !b.directionLabel.includes('终到') && !b.directionLabel.includes('折返')) ?? matches[0];
    }
    return matches[matches.length - 1];
  }

  private metroRollingStock(lineId: string): {
    carCount: 4 | 6 | 8;
    trainTypeLabel: string;
    isSuburbanEmu: boolean;
  } {
    switch (lineId) {
      case 'line2':
        return { carCount: 8, trainTypeLabel: '8节A型地铁', isSuburbanEmu: false };
      case 'line10':
        return { carCount: 6, trainTypeLabel: '6节A型全自动无人驾驶', isSuburbanEmu: false };
      case 'line17':
        return { carCount: 6, trainTypeLabel: '6节A型地铁', isSuburbanEmu: false };
      case 'airport-link':
      default:
        return { carCount: 4, trainTypeLabel: '4节市域C型动车组 (160km/h)', isSuburbanEmu: true };
    }
  }

  private syncScheduledMetro(nowDate: Date = this.currentNowDate(), dtSec = 0): void {
    const trips = getActiveMetroScheduledTrips(nowDate, METRO_LINE_LENGTHS);
    const nextList: MetroTrain[] = [];

    for (const trip of trips) {
      const line = METRO_LINES.find((l) => l.id === trip.lineId);
      if (!line) continue;
      const stock = this.metroRollingStock(line.id);
      const s = samplePolyline(line.path, trip.progress);
      nextList.push({
        id: trip.tripKey,
        lineId: line.id,
        lineName: line.name,
        color: line.color,
        carCount: stock.carCount,
        trainTypeLabel: stock.trainTypeLabel,
        isSuburbanEmu: stock.isSuburbanEmu,
        progress: trip.progress,
        direction: trip.direction,
        speed: trip.isDwelling ? 0 : (line.isAirportLink ? 32 : 20) / (METRO_LINE_LENGTHS[line.id] ?? 3200),
        x: s.x,
        y: s.y,
        heading: trip.direction === 1 ? s.heading : (s.heading + 180) % 360,
        terminus: trip.terminus,
        nextMin: trip.nextMin,
        statusZh: trip.statusZh,
      });
    }

    // Advance one-shot manually dispatched metro trains & despawn cleanly at exit boundary
    const survivingDispatched: MetroTrain[] = [];
    for (const m of this.dispatchedMetroTrips) {
      m.progress += m.direction * m.speed * dtSec;
      if (m.progress < -0.01 || m.progress > 1.01) continue;
      const line = METRO_LINES.find((l) => l.id === m.lineId);
      if (!line) continue;
      const s = samplePolyline(line.path, m.progress);
      m.x = s.x;
      m.y = s.y;
      m.heading = m.direction === 1 ? s.heading : (s.heading + 180) % 360;
      survivingDispatched.push(m);
      nextList.push(m);
    }
    this.dispatchedMetroTrips = survivingDispatched;
    this.metroTrains = nextList;
  }

  private syncScheduledBuses(nowDate: Date = this.currentNowDate(), dtSec = 0): void {
    const trips = getActiveBusScheduledTrips(nowDate, this.busCorridorLengths, pickRoadIdxForHub);
    const nextList: HubBus[] = [];

    for (const trip of trips) {
      const corridor = this.busCorridors[trip.roadIdx];
      if (!corridor) continue;
      const s = samplePolyline(corridor, trip.progress);
      const rad = (s.heading * Math.PI) / 180;
      const laneOffset = trip.dir * 2.2;
      nextList.push({
        id: trip.tripKey,
        routeNo: trip.routeNo,
        hubId: trip.hubId,
        hubName: trip.hubName,
        bayLabel: trip.bayLabel,
        terminus: trip.terminus,
        fare: trip.fare,
        isNight: trip.isNight,
        isAirportExpress: trip.isAirportExpress,
        color: trip.color,
        nextMin: trip.nextMin,
        statusZh: trip.statusZh,
        roadIdx: trip.roadIdx,
        progress: trip.progress,
        dir: trip.dir,
        speed: (trip.isAirportExpress ? 17.5 : 12.5) / this.busCorridorLengths[trip.roadIdx],
        x: s.x + Math.cos(rad) * laneOffset,
        y: s.y - Math.sin(rad) * laneOffset,
        heading: trip.dir === 1 ? s.heading : (s.heading + 180) % 360,
      });
    }

    // Advance one-shot manually dispatched buses & despawn cleanly at exit boundary
    const survivingDispatched: HubBus[] = [];
    for (const b of this.dispatchedBusTrips) {
      b.progress += b.dir * b.speed * dtSec;
      if (b.progress < -0.01 || b.progress > 1.01) continue;
      const corridor = this.busCorridors[b.roadIdx];
      if (!corridor) continue;
      const s = samplePolyline(corridor, b.progress);
      const rad = (s.heading * Math.PI) / 180;
      const laneOffset = b.dir * 2.2;
      b.x = s.x + Math.cos(rad) * laneOffset;
      b.y = s.y - Math.sin(rad) * laneOffset;
      b.heading = b.dir === 1 ? s.heading : (s.heading + 180) % 360;
      survivingDispatched.push(b);
      nextList.push(b);
    }
    this.dispatchedBusTrips = survivingDispatched;
    this.hubBuses = nextList;
  }

  public focusMetroLine(lineId: string): MetroTrain | null {
    const candidates = this.metroTrains.filter((m) => m.lineId === lineId);
    if (candidates.length > 0) {
      return candidates.find((m) => m.direction === 1) ?? candidates[0];
    }
    const line = METRO_LINES.find((l) => l.id === lineId);
    if (!line) return null;
    const stock = this.metroRollingStock(line.id);
    const board = getMetroStationBoard(this.currentNowDate());
    const info = this.resolveMetroBoardMatch(board, line.id, 1);
    const p = 0.08;
    const s = samplePolyline(line.path, p);
    const spawned: MetroTrain = {
      id: `metro-disp-${line.id}-${this.manualDispatchSeq++}`,
      lineId: line.id,
      lineName: line.name,
      color: line.color,
      carCount: stock.carCount,
      trainTypeLabel: stock.trainTypeLabel,
      isSuburbanEmu: stock.isSuburbanEmu,
      progress: p,
      direction: 1,
      speed: (line.isAirportLink ? 32 : 20) / (METRO_LINE_LENGTHS[line.id] ?? 3200),
      x: s.x,
      y: s.y,
      heading: s.heading,
      terminus: info?.terminus ?? line.name,
      nextMin: info?.nextMin ?? null,
      statusZh: info?.operating ? info.statusZh : '加班区间/临时调度',
    };
    this.dispatchedMetroTrips.push(spawned);
    this.metroTrains.push(spawned);
    return spawned;
  }

  public focusBusRoute(routeId: string): HubBus | null {
    const existing = this.hubBuses.find((b) => b.id === routeId || b.routeNo === routeId);
    if (existing) return existing;

    const rows = getBusBoardRows(this.currentNowDate());
    const rowIdx = rows.findIndex((r) => r.id === routeId || r.routeNo === routeId);
    if (rowIdx < 0) return null;
    const row = rows[rowIdx];
    const roadIdx = pickRoadIdxForHub(row.hubId, rowIdx);
    const corridor = this.busCorridors[roadIdx];
    if (!corridor) return null;
    const p = 0.02;
    const s = samplePolyline(corridor, p);
    const rad = (s.heading * Math.PI) / 180;
    const spawned: HubBus = {
      id: `bus-disp-${row.id}-${this.manualDispatchSeq++}`,
      routeNo: row.routeNo,
      hubId: row.hubId,
      hubName: row.hubName,
      bayLabel: row.bayLabel,
      terminus: row.terminus,
      fare: row.fare,
      isNight: row.isNight,
      isAirportExpress: row.isAirportExpress,
      color: row.color,
      nextMin: row.nextMin,
      statusZh: row.operating ? `发往 ${row.terminus}` : '机动调度发车',
      roadIdx,
      progress: p,
      dir: 1,
      speed: (row.isAirportExpress ? 17.5 : 12.5) / this.busCorridorLengths[roadIdx],
      x: s.x + Math.cos(rad) * 2.2,
      y: s.y - Math.sin(rad) * 2.2,
      heading: s.heading,
    };
    this.dispatchedBusTrips.push(spawned);
    this.hubBuses.push(spawned);
    return spawned;
  }

  private seedRoads(): void {
    for (let rIdx = 0; rIdx < this.activeTrafficRoutes.length; rIdx++) {
      const route = this.activeTrafficRoutes[rIdx];
      const count = Math.max(2, Math.min(6, Math.round(route.lengthM / 900) + (route.elevated ? 1 : 0)));
      const baseMs = route.elevated ? 20 : 12.5;
      for (let i = 0; i < count; i++) {
        const laneSign: 1 | -1 = route.oneway ? 1 : i % 2 === 0 ? 1 : -1;
        const p = (i / count + Math.random() * 0.14) % 1;
        const s = samplePolyline(route.points, p);
        const speedMs = baseMs + Math.random() * (route.elevated ? 6 : 4);
        this.roadVehicles.push({
          routeIdx: rIdx,
          elevated: route.elevated,
          oneway: route.oneway,
          progress: p,
          laneSign,
          speed: speedMs / route.lengthM,
          color: CAR_COLORS[Math.floor(Math.random() * CAR_COLORS.length)],
          x: s.x,
          y: s.y,
          heading: laneSign === 1 ? s.heading : (s.heading + 180) % 360,
        });
      }
    }
  }

  private seedTaxiQueue(): void {
    // Shanghai iconic taxis: DaZhong turquoise, QiangSheng yellow, JinJiang blue, Haibo deep blue
    const taxiColors = ['#14B8A6', '#FACC15', '#0284C7', '#14B8A6', '#FACC15', '#2563EB'];
    for (let row = 0; row < 3; row++) {
      for (let col = 0; col < 9; col++) {
        this.queueTaxis.push({
          x: -1108 + row * 14,
          y: -575 - col * 16,
          color: taxiColors[(row * 9 + col) % taxiColors.length],
        });
      }
    }
  }

  private seedGroundService(): void {
    // T2 apron service corridor (x = -560/-550) serving remote stands, T2 bays & FBO
    const t2Services: { kind: GroundServiceVehicle['kind']; y: number; minY: number; maxY: number; dir: 1 | -1; spd: number }[] = [
      { kind: 'bus', y: 900, minY: 180, maxY: 1050, dir: -1, spd: 8.5 },
      { kind: 'bus', y: -420, minY: -1380, maxY: 220, dir: 1, spd: 8.0 },
      { kind: 'fuel', y: 310, minY: -980, maxY: 1020, dir: 1, spd: 6.8 },
      { kind: 'fuel', y: -680, minY: -1350, maxY: 320, dir: -1, spd: 6.8 },
      { kind: 'baggage', y: -150, minY: -1020, maxY: 680, dir: -1, spd: 6.2 },
      { kind: 'baggage', y: 510, minY: -350, maxY: 1000, dir: 1, spd: 6.4 },
    ];
    t2Services.forEach((s, idx) => {
      const roadX = -560 + (idx % 2) * 10;
      this.groundVehicles.push({
        id: `gs-t2-${idx}`,
        kind: s.kind,
        terminalZone: 'T2',
        roadX,
        x: roadX,
        y: s.y,
        minY: s.minY,
        maxY: s.maxY,
        dir: s.dir,
        speedMs: s.spd,
        heading: s.dir === 1 ? 0 : 180,
        serviceState: 'PATROL',
        serviceTimerSec: 0,
      });
    });

    // T1 apron service corridor (x = +650/+658, west of OSM 1号航站楼 minX = 673.5)
    this.groundVehicles.push(
      {
        id: 'gs-t1-0',
        kind: 'bus',
        terminalZone: 'T1',
        roadX: 650,
        x: 650,
        y: 120,
        minY: -590,
        maxY: 270,
        dir: -1,
        speedMs: 7.5,
        heading: 180,
        serviceState: 'PATROL',
        serviceTimerSec: 0,
      },
      {
        id: 'gs-t1-1',
        kind: 'fuel',
        terminalZone: 'T1',
        roadX: 658,
        x: 658,
        y: -380,
        minY: -590,
        maxY: 270,
        dir: 1,
        speedMs: 6.4,
        heading: 0,
        serviceState: 'PATROL',
        serviceTimerSec: 0,
      },
      {
        id: 'gs-t1-2',
        kind: 'baggage',
        terminalZone: 'T1',
        roadX: 652,
        x: 652,
        y: -120,
        minY: -590,
        maxY: 270,
        dir: -1,
        speedMs: 6.2,
        heading: 180,
        serviceState: 'PATROL',
        serviceTimerSec: 0,
      },
    );
  }

  public update(dtSec: number, aircraft: AircraftState[], nowDate?: Date): { syncShot?: { train: HsrTrain; plane: AircraftState } } {
    if (nowDate !== undefined) {
      this.simNowDate = nowDate;
    }
    const dt = Math.min(dtSec, 0.1);
    if (this.syncCooldownSec > 0) this.syncCooldownSec -= dt;

    this.boardSyncAccumSec += dt;
    if (this.boardSyncAccumSec >= 5) {
      this.boardSyncAccumSec = 0;
    }

    // 1. Schedule-driven HSR trains (deterministic by Shanghai sim clock, platform stop at 0.54)
    this.syncScheduledHsr(this.currentNowDate(), true);

    // 2. Schedule-driven Metro & Airport Link trains + despawn cleanly at exit boundary
    this.syncScheduledMetro(this.currentNowDate(), dt);

    // 3. Traffic light cycle & Highway traffic (despawn at exit boundary & spawn fresh vehicle at entrance)
    this.lightTimerSec = (this.lightTimerSec + dt) % 14;
    this.trafficLightPhase =
      this.lightTimerSec < 7
        ? 'NS_GREEN'
        : this.lightTimerSec < 9
          ? 'YELLOW'
          : 'EW_GREEN';

    for (const car of this.roadVehicles) {
      const route = this.activeTrafficRoutes[car.routeIdx];
      if (!route) continue;
      let paused = false;
      if (!car.elevated && this.trafficLightPhase !== 'NS_GREEN') {
        for (const tl of TRAFFIC_LIGHTS) {
          if (Math.hypot(car.x - tl.x, car.y - tl.y) < 42) {
            paused = true;
            break;
          }
        }
      }
      if (!paused) {
        car.progress += car.laneSign * car.speed * dt;
        if (car.progress > 1) {
          // Despawn at exit boundary and spawn a fresh vehicle at the opposite entrance
          car.progress = 0;
          car.color = CAR_COLORS[Math.floor(Math.random() * CAR_COLORS.length)];
          const baseMs = route.elevated ? 20 : 12.5;
          car.speed = (baseMs + Math.random() * (route.elevated ? 6 : 4)) / route.lengthM;
        } else if (car.progress < 0) {
          car.progress = 1;
          car.color = CAR_COLORS[Math.floor(Math.random() * CAR_COLORS.length)];
          const baseMs = route.elevated ? 20 : 12.5;
          car.speed = (baseMs + Math.random() * (route.elevated ? 6 : 4)) / route.lengthM;
        }
      }
      const s = samplePolyline(route.points, car.progress);
      const rad = (s.heading * Math.PI) / 180;
      const rightX = Math.cos(rad);
      const rightY = -Math.sin(rad);
      const offset = car.oneway ? 0 : car.laneSign * (car.elevated ? 3.8 : 2.8);
      car.x = s.x + rightX * offset;
      car.y = s.y + rightY * offset;
      car.heading = car.laneSign === 1 ? s.heading : (s.heading + 180) % 360;
    }

    // 3a. Schedule-driven Hub Buses along real OSM corridors (despawn at exit boundary, never bounce)
    this.syncScheduledBuses(this.currentNowDate(), dt);

    // 3b. Ground service vehicles linked to real PARKED aircraft (shuttle buses, fuel trucks, baggage carts)
    const acById = new Map(aircraft.map((a) => [a.id, a]));
    const claimedKeys = new Set<string>();
    for (const gv of this.groundVehicles) {
      if (gv.assignedAircraftId && gv.serviceState !== 'RETURN') {
        claimedKeys.add(`${gv.kind}:${gv.assignedAircraftId}`);
      }
    }

    for (const gv of this.groundVehicles) {
      if (gv.serviceState === 'SERVICING') {
        const ac = gv.assignedAircraftId ? acById.get(gv.assignedAircraftId) : undefined;
        gv.serviceTimerSec -= dt;
        if (!ac || ac.phase !== 'PARKED' || gv.serviceTimerSec <= 0) {
          gv.serviceState = 'RETURN';
          gv.assignedAircraftId = undefined;
        }
        continue;
      }

      if (gv.serviceState === 'RETURN') {
        const dx = gv.roadX - gv.x;
        if (Math.abs(dx) <= 2.5) {
          gv.x = gv.roadX;
          gv.serviceState = 'PATROL';
          gv.heading = gv.dir === 1 ? 0 : 180;
        } else {
          const step = Math.min(Math.abs(dx), gv.speedMs * 1.15 * dt);
          gv.x += Math.sign(dx) * step;
          gv.heading = dx >= 0 ? 90 : 270;
        }
        continue;
      }

      if (gv.serviceState === 'APPROACH') {
        const ac = gv.assignedAircraftId ? acById.get(gv.assignedAircraftId) : undefined;
        if (!ac || ac.phase !== 'PARKED' || gv.targetX === undefined || gv.targetY === undefined) {
          gv.serviceState = 'RETURN';
          gv.assignedAircraftId = undefined;
          continue;
        }
        const dy = gv.targetY - gv.y;
        const dx = gv.targetX - gv.x;
        // Move along apron service road until aligned in Y, then pull straight onto stand
        if (Math.abs(dy) > 4 && Math.abs(gv.x - gv.roadX) < 4) {
          const step = Math.min(Math.abs(dy), gv.speedMs * 1.2 * dt);
          gv.y += Math.sign(dy) * step;
          gv.heading = dy >= 0 ? 0 : 180;
        } else if (Math.abs(dx) > 3 || Math.abs(dy) > 3) {
          const dist = Math.hypot(dx, dy);
          const step = Math.min(dist, gv.speedMs * 1.1 * dt);
          gv.x += (dx / dist) * step;
          gv.y += (dy / dist) * step;
          gv.heading = ((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360;
        } else {
          gv.x = gv.targetX;
          gv.y = gv.targetY;
          gv.serviceState = 'SERVICING';
          gv.serviceTimerSec = 14 + Math.random() * 10;
          gv.heading = ac.heading;
        }
        continue;
      }

      // PATROL along apron service corridor & pick up a nearby PARKED stand
      gv.y += gv.dir * gv.speedMs * dt;
      if (gv.y >= gv.maxY) {
        gv.y = gv.maxY;
        gv.dir = -1;
      } else if (gv.y <= gv.minY) {
        gv.y = gv.minY;
        gv.dir = 1;
      }
      gv.heading = gv.dir === 1 ? 0 : 180;

      const candidate = aircraft.find((ac) => {
        if (ac.phase !== 'PARKED') return false;
        const acZone = ac.x < 0 ? 'T2' : 'T1';
        if (acZone !== gv.terminalZone) return false;
        if (claimedKeys.has(`${gv.kind}:${ac.id}`)) return false;
        if (gv.kind === 'bus' && ac.hasJetbridge) return false;
        return Math.abs(ac.y - gv.y) < 320 && Math.abs(ac.x - gv.roadX) < 380;
      });
      if (candidate) {
        const rad = (candidate.heading * Math.PI) / 180;
        const fwdX = Math.sin(rad);
        const fwdY = Math.cos(rad);
        const rightX = Math.cos(rad);
        const rightY = -Math.sin(rad);
        const off =
          gv.kind === 'fuel'
            ? { f: -2, r: 12 }
            : gv.kind === 'baggage'
              ? { f: -11, r: -11 }
              : { f: 11, r: -12 };
        gv.assignedAircraftId = candidate.id;
        gv.targetX = candidate.x + fwdX * off.f + rightX * off.r;
        gv.targetY = Math.max(gv.minY, Math.min(gv.maxY, candidate.y + fwdY * off.f + rightY * off.r));
        gv.serviceState = 'APPROACH';
        claimedKeys.add(`${gv.kind}:${candidate.id}`);
      }
    }

    // 4. Sync Detector (空铁同框): aircraft taking off / landing crossing main hub latitude while HSR moves fast
    if (this.syncCooldownSec <= 0) {
      const flyingPlane = aircraft.find(
        (a) =>
          (a.phase === 'TAKEOFF' || a.phase === 'CLIMB_OUT' || a.phase === 'APPROACH') &&
          a.y > -700 &&
          a.y < 300,
      );
      const fastTrain = this.hsrTrains.find(
        (t) => t.status !== 'BOARDING' && t.speedKmh > 65 && t.y > -900 && t.y < 500,
      );
      if (flyingPlane && fastTrain) {
        this.syncCooldownSec = 45;
        return { syncShot: { train: fastTrain, plane: flyingPlane } };
      }
    }

    return {};
  }
}
