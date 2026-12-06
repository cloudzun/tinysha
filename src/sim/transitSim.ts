import {
  HIGHWAYS,
  METRO_LINES,
  type Point2D,
  RAIL_TRACKS,
  TRAFFIC_LIGHTS,
} from '../world/hongqiaoMap';
import type { AircraftState } from '../data/provider';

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
}

export interface MetroTrain {
  id: string;
  lineId: string;
  lineName: string;
  color: string;
  progress: number;
  direction: 1 | -1;
  speed: number;
  x: number;
  y: number;
  heading: number;
}

export interface RoadVehicle {
  highwayIdx: number;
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
  x: number;
  y: number;
  minY: number;
  maxY: number;
  dir: 1 | -1;
  speedMs: number;
  heading: number;
}

export type TrafficLightPhase = 'NS_GREEN' | 'YELLOW' | 'EW_GREEN';

const HSR_SERVICES: { no: string; route: string; model: 'CR400AF' | 'CR400BF'; dir: 'NORTH' | 'SOUTH' }[] = [
  { no: 'G2', route: '上海虹桥 → 北京南', model: 'CR400BF', dir: 'NORTH' },
  { no: 'G12', route: '上海虹桥 → 北京南', model: 'CR400AF', dir: 'NORTH' },
  { no: 'G7008', route: '上海虹桥 → 南京南', model: 'CR400AF', dir: 'NORTH' },
  { no: 'G85', route: '上海虹桥 → 武汉', model: 'CR400BF', dir: 'NORTH' },
  { no: 'G1373', route: '上海虹桥 → 昆明南', model: 'CR400BF', dir: 'SOUTH' },
  { no: 'G7307', route: '上海虹桥 → 杭州东', model: 'CR400AF', dir: 'SOUTH' },
  { no: 'G7505', route: '上海虹桥 → 宁波', model: 'CR400AF', dir: 'SOUTH' },
  { no: 'G19', route: '北京南 → 上海虹桥', model: 'CR400BF', dir: 'SOUTH' },
  { no: 'G7312', route: '杭州东 → 上海虹桥', model: 'CR400AF', dir: 'NORTH' },
  { no: 'G7106', route: '苏州北 → 上海虹桥', model: 'CR400AF', dir: 'SOUTH' },
];

function samplePolyline(
  points: Point2D[],
  t: number,
): { x: number; y: number; heading: number } {
  const clamped = Math.max(0, Math.min(1, t));
  let totalLen = 0;
  const segLens: number[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const l = Math.hypot(points[i + 1].x - points[i].x, points[i + 1].y - points[i].y);
    segLens.push(l);
    totalLen += l;
  }
  let targetDist = clamped * totalLen;
  for (let i = 0; i < segLens.length; i++) {
    if (targetDist <= segLens[i] || i === segLens.length - 1) {
      const ratio = segLens[i] > 0 ? targetDist / segLens[i] : 0;
      const p0 = points[i];
      const p1 = points[i + 1];
      const x = p0.x + (p1.x - p0.x) * ratio;
      const y = p0.y + (p1.y - p0.y) * ratio;
      const heading = ((Math.atan2(p1.x - p0.x, p1.y - p0.y) * 180) / Math.PI + 360) % 360;
      return { x, y, heading };
    }
    targetDist -= segLens[i];
  }
  const p = points[points.length - 1];
  return { x: p.x, y: p.y, heading: 180 };
}

export class HongqiaoTransitSimulator {
  public hsrTrains: HsrTrain[] = [];
  public metroTrains: MetroTrain[] = [];
  public roadVehicles: RoadVehicle[] = [];
  public queueTaxis: QueueTaxi[] = [];
  public groundVehicles: GroundServiceVehicle[] = [];
  public trafficLightPhase: TrafficLightPhase = 'NS_GREEN';
  private lightTimerSec = 0;
  private nextHsrId = 1;
  private syncCooldownSec = 0;

  constructor() {
    this.seedHsr();
    this.seedMetro();
    this.seedRoads();
    this.seedTaxiQueue();
    this.seedGroundService();
  }

  private seedHsr(): void {
    const usedTracks = new Set<number>();
    for (let i = 0; i < 9; i++) {
      const svc = HSR_SERVICES[i % HSR_SERVICES.length];
      let trackIdx = (i * 2) % RAIL_TRACKS.length;
      while (usedTracks.has(trackIdx)) trackIdx = (trackIdx + 1) % RAIL_TRACKS.length;
      usedTracks.add(trackIdx);

      const progress = i < 4 ? 0.45 + (i % 3) * 0.04 : Math.random();
      const status: HsrTrain['status'] =
        i < 4 ? 'BOARDING' : progress < 0.46 ? 'ARRIVING' : 'DEPARTING';

      const track = RAIL_TRACKS[trackIdx];
      const sampled = samplePolyline(track.points, progress);

      this.hsrTrains.push({
        id: `hsr-${this.nextHsrId++}`,
        trainNo: svc.no,
        model: svc.model,
        route: svc.route,
        trackIndex: trackIdx,
        platform: `${trackIdx + 1}站台`,
        direction: svc.dir,
        progress,
        speedKmh: status === 'BOARDING' ? 0 : 120,
        status,
        dwellRemainingSec: status === 'BOARDING' ? 6 + Math.random() * 12 : 0,
        x: sampled.x,
        y: sampled.y,
        heading: svc.dir === 'SOUTH' ? sampled.heading : (sampled.heading + 180) % 360,
      });
    }
  }

  private seedMetro(): void {
    for (const line of METRO_LINES) {
      for (const dir of [1, -1] as const) {
        const p = Math.random();
        const s = samplePolyline(line.path, p);
        this.metroTrains.push({
          id: `metro-${line.id}-${dir}`,
          lineId: line.id,
          lineName: line.name,
          color: line.color,
          progress: p,
          direction: dir,
          speed: line.isAirportLink ? 0.042 : 0.028,
          x: s.x,
          y: s.y,
          heading: dir === 1 ? s.heading : (s.heading + 180) % 360,
        });
      }
    }
  }

  private seedRoads(): void {
    const carColors = ['#F8FAFC', '#CBD5E1', '#1E293B', '#2DD4BF', '#FACC15', '#38BDF8'];
    for (let hIdx = 0; hIdx < HIGHWAYS.length; hIdx++) {
      const count = 14;
      for (let i = 0; i < count; i++) {
        const laneSign: 1 | -1 = i % 2 === 0 ? 1 : -1;
        const p = Math.random();
        const s = samplePolyline(HIGHWAYS[hIdx].points, p);
        this.roadVehicles.push({
          highwayIdx: hIdx,
          progress: p,
          laneSign,
          speed: 0.015 + Math.random() * 0.012,
          color: carColors[Math.floor(Math.random() * carColors.length)],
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
    // T2 apron service corridor (x = -795) serving remote stands, T2 piers & FBO
    const t2Services: { kind: GroundServiceVehicle['kind']; y: number; minY: number; maxY: number; dir: 1 | -1; spd: number }[] = [
      { kind: 'bus', y: 900, minY: 180, maxY: 1120, dir: -1, spd: 8.5 },
      { kind: 'bus', y: -420, minY: -1380, maxY: 220, dir: 1, spd: 8.0 },
      { kind: 'fuel', y: 310, minY: -980, maxY: 1080, dir: 1, spd: 6.8 },
      { kind: 'baggage', y: -150, minY: -1020, maxY: 680, dir: -1, spd: 6.2 },
      { kind: 'baggage', y: 510, minY: -350, maxY: 1040, dir: 1, spd: 6.4 },
    ];
    t2Services.forEach((s, idx) => {
      this.groundVehicles.push({
        id: `gs-t2-${idx}`,
        kind: s.kind,
        x: -796 + (idx % 2) * 12,
        y: s.y,
        minY: s.minY,
        maxY: s.maxY,
        dir: s.dir,
        speedMs: s.spd,
        heading: s.dir === 1 ? 0 : 180,
      });
    });

    // T1 apron service corridor (x = +675)
    this.groundVehicles.push(
      {
        id: 'gs-t1-0',
        kind: 'bus',
        x: 675,
        y: 120,
        minY: -590,
        maxY: 270,
        dir: -1,
        speedMs: 7.5,
        heading: 180,
      },
      {
        id: 'gs-t1-1',
        kind: 'fuel',
        x: 685,
        y: -380,
        minY: -590,
        maxY: 270,
        dir: 1,
        speedMs: 6.4,
        heading: 0,
      },
    );
  }

  public update(dtSec: number, aircraft: AircraftState[]): { syncShot?: { train: HsrTrain; plane: AircraftState } } {
    const dt = Math.min(dtSec, 0.1);
    if (this.syncCooldownSec > 0) this.syncCooldownSec -= dt;

    // 1. Update HSR trains (station platform lies around progress 0.44..0.56)
    for (const train of this.hsrTrains) {
      const track = RAIL_TRACKS[train.trackIndex];
      const travelSign = train.direction === 'NORTH' ? -1 : 1; // points go North(0) -> South(1)

      if (train.status === 'BOARDING') {
        train.speedKmh = 0;
        train.dwellRemainingSec -= dt;
        if (train.dwellRemainingSec <= 0) {
          train.status = 'DEPARTING';
        }
      } else {
        const distFromStation = Math.abs(train.progress - 0.5);
        const targetKmh =
          train.status === 'ARRIVING'
            ? Math.max(25, Math.min(180, distFromStation * 700))
            : Math.min(250, 30 + distFromStation * 680);
        train.speedKmh += (targetKmh - train.speedKmh) * Math.min(1, dt * 2.5);
        const speedNorm = (train.speedKmh / 3.6) / 4700; // track ~4700m long
        train.progress += travelSign * speedNorm * dt;

        if (train.status === 'ARRIVING' && Math.abs(train.progress - 0.5) < 0.015) {
          train.status = 'BOARDING';
          train.progress = 0.5;
          train.speedKmh = 0;
          train.dwellRemainingSec = 8 + Math.random() * 14;
        } else if (train.progress < -0.05 || train.progress > 1.05) {
          // Respawn next service on this track
          const svc = HSR_SERVICES[Math.floor(Math.random() * HSR_SERVICES.length)];
          train.trainNo = svc.no;
          train.route = svc.route;
          train.model = svc.model;
          train.direction = svc.dir;
          train.status = 'ARRIVING';
          train.progress = svc.dir === 'NORTH' ? 1.02 : -0.02;
          train.speedKmh = 160;
        }
      }

      const sampled = samplePolyline(track.points, Math.max(0, Math.min(1, train.progress)));
      train.x = sampled.x;
      train.y = sampled.y;
      train.heading = train.direction === 'SOUTH' ? sampled.heading : (sampled.heading + 180) % 360;
    }

    // 2. Update Metro & Airport Link trains
    for (const m of this.metroTrains) {
      const line = METRO_LINES.find((l) => l.id === m.lineId)!;
      m.progress += m.direction * m.speed * dt;
      if (m.progress > 1) {
        m.progress = 1;
        m.direction = -1;
      } else if (m.progress < 0) {
        m.progress = 0;
        m.direction = 1;
      }
      const s = samplePolyline(line.path, m.progress);
      m.x = s.x;
      m.y = s.y;
      m.heading = m.direction === 1 ? s.heading : (s.heading + 180) % 360;
    }

    // 3. Traffic light cycle & Highway traffic
    this.lightTimerSec = (this.lightTimerSec + dt) % 14;
    this.trafficLightPhase =
      this.lightTimerSec < 7
        ? 'NS_GREEN'
        : this.lightTimerSec < 9
          ? 'YELLOW'
          : 'EW_GREEN';

    for (const car of this.roadVehicles) {
      const hw = HIGHWAYS[car.highwayIdx];
      let paused = false;
      if (hw.id === 'shenkun' && this.trafficLightPhase !== 'NS_GREEN') {
        for (const tl of TRAFFIC_LIGHTS) {
          if (Math.hypot(car.x - tl.x, car.y - tl.y) < 65) {
            paused = true;
            break;
          }
        }
      }
      if (!paused) {
        car.progress += car.laneSign * car.speed * dt;
        if (car.progress > 1) car.progress = 0;
        if (car.progress < 0) car.progress = 1;
      }
      const s = samplePolyline(hw.points, car.progress);
      const rad = (s.heading * Math.PI) / 180;
      const rightX = Math.cos(rad);
      const rightY = -Math.sin(rad);
      const offset = car.laneSign * (hw.width * 0.24);
      car.x = s.x + rightX * offset;
      car.y = s.y + rightY * offset;
      car.heading = car.laneSign === 1 ? s.heading : (s.heading + 180) % 360;
    }

    // 3b. Ground service vehicles (shuttle buses, fuel trucks, baggage carts)
    for (const gv of this.groundVehicles) {
      gv.y += gv.dir * gv.speedMs * dt;
      if (gv.y >= gv.maxY) {
        gv.y = gv.maxY;
        gv.dir = -1;
      } else if (gv.y <= gv.minY) {
        gv.y = gv.minY;
        gv.dir = 1;
      }
      gv.heading = gv.dir === 1 ? 0 : 180;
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
