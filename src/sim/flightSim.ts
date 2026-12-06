import {
  AIRCRAFT_SPECS,
  AIRLINES,
  type AirlineDef,
  type SpecialLiveryCode,
} from '../data/airlines';
import type { RunwayFlow } from '../data/metar';
import type { AircraftState, FlightDataProvider } from '../data/provider';
import {
  formatShanghaiClockFromOffset,
  HONGQIAO_SCHEDULE,
  type FidsFlightRow,
  type ScheduledFlightSeed,
} from '../data/schedule';
import {
  mapVariFlightModel,
  type VariFlightLocation,
  type VariFlightRecord,
} from '../data/variflight';
import { latLonToWorld, RUNWAYS } from '../world/hongqiaoMap';
import { findTaxiPath, GATES, TAXI_NODES, type GateSpec, type TaxiNode } from './taxiGraph';

export interface DispatchLogEntry {
  id: string;
  timeStr: string;
  category: 'LAND' | 'TAKEOFF' | 'TAXI' | 'HSR' | 'C919';
  targetId: string;
  title: string;
  detail: string;
}

export interface SmokeParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  alpha: number;
  life: number;
  maxLife: number;
}

interface InternalAircraft extends AircraftState {
  routeQueue: TaxiNode[];
  targetGate: GateSpec;
  parkedDurationSec: number;
  elapsedParkedSec: number;
  pushbackTarget?: TaxiNode;
  hasEmittedTouchdown: boolean;
  taxiWaitSec?: number;
  deadlockBypassSec?: number;
  isInRunwayQueue?: boolean;
  holdShortEnteredSeq?: number;
}

function taxiPhasePriority(phase: AircraftState['phase']): number {
  switch (phase) {
    case 'TAKEOFF':
    case 'LINEUP':
    case 'HOLD_SHORT':
      return 3;
    case 'TAXI_OUT':
      return 2;
    case 'TAXI_IN':
      return 1;
    case 'PUSHBACK':
    default:
      return 0;
  }
}

function normAngle(deg: number): number {
  let a = deg % 360;
  if (a < 0) a += 360;
  return a;
}

function angleDiff(from: number, to: number): number {
  return ((to - from + 540) % 360) - 180;
}

function turnToward(current: number, target: number, maxRateDegSec: number, dt: number): number {
  const diff = angleDiff(current, target);
  const step = Math.sign(diff) * Math.min(Math.abs(diff), maxRateDegSec * dt);
  return normAngle(current + step);
}

function headingToPoint(x1: number, y1: number, x2: number, y2: number): number {
  return normAngle((Math.atan2(x2 - x1, y2 - y1) * 180) / Math.PI);
}

function findAirlineByIata(iata: string, fallbackName?: string): AirlineDef {
  const found = AIRLINES.find((a) => a.iata === iata);
  if (found) return found;
  const mu = AIRLINES[0];
  return {
    ...mu,
    iata,
    icao: iata,
    nameZh: fallbackName || iata,
    nameEn: fallbackName || iata,
  };
}

function shanghaiTimeStr(): string {
  return new Date().toLocaleTimeString('zh-CN', {
    timeZone: 'Asia/Shanghai',
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function shanghaiTodayYmd(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const m = parts.find((p) => p.type === 'month')?.value ?? '12';
  const d = parts.find((p) => p.type === 'day')?.value ?? '06';
  return `${y}-${m}-${d}`;
}

function parseShanghaiDateMs(dtStr: string): number | null {
  if (!dtStr || dtStr.length < 16) return null;
  const timeMatch = /\b(\d{2}:\d{2}(?::\d{2})?)/.exec(dtStr);
  if (!timeMatch) return null;
  const timePart = timeMatch[1].length === 5 ? `${timeMatch[1]}:00` : timeMatch[1];
  const iso = `${shanghaiTodayYmd()}T${timePart}+08:00`;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

function hhmmFromStr(dtStr: string): string {
  const m = /\b(\d{2}:\d{2})/.exec(dtStr);
  return m ? m[1] : '--:--';
}

function variFlightStatusTone(state: string, boardState: string): {
  label: string;
  tone: FidsFlightRow['statusTone'];
} {
  const combined = `${boardState} ${state}`;
  if (combined.includes('取消')) return { label: '取消', tone: 'rose' };
  if (combined.includes('延误') || combined.includes('备降')) {
    return { label: boardState || state, tone: 'rose' };
  }
  if (combined.includes('催促')) return { label: boardState || '催促登机', tone: 'amber' };
  if (combined.includes('正在登机') || combined.includes('登机')) {
    return { label: boardState || state, tone: 'green' };
  }
  if (combined.includes('起飞') || combined.includes('滑行') || combined.includes('推出')) {
    return { label: state, tone: 'cyan' };
  }
  if (combined.includes('到达') || combined.includes('落地')) {
    return { label: state, tone: 'green' };
  }
  return { label: boardState || state || '计划', tone: 'slate' };
}

function phaseToFidsStatus(ac: AircraftState): {
  statusZh: string;
  tone: FidsFlightRow['statusTone'];
} {
  switch (ac.phase) {
    case 'APPROACH':
      return { statusZh: '正在进近', tone: 'cyan' };
    case 'LANDING_ROLL':
      return { statusZh: '已落地', tone: 'green' };
    case 'TAXI_IN':
      return { statusZh: '滑行入位', tone: 'green' };
    case 'PARKED':
      if (ac.dwellProgress > 0.72) return { statusZh: '催促登机', tone: 'amber' };
      if (ac.dwellProgress > 0.35) return { statusZh: '正在登机', tone: 'green' };
      return { statusZh: ac.hasJetbridge ? '停靠廊桥' : '停靠远机位', tone: 'slate' };
    case 'PUSHBACK':
      return { statusZh: '推出开车', tone: 'amber' };
    case 'TAXI_OUT':
    case 'HOLD_SHORT':
      return { statusZh: '滑向跑道', tone: 'amber' };
    case 'LINEUP':
    case 'TAKEOFF':
      return { statusZh: '正在起飞', tone: 'cyan' };
    case 'CLIMB_OUT':
      return { statusZh: '已起飞', tone: 'green' };
  }
}

export class HongqiaoFlightSimulator implements FlightDataProvider {
  public readonly mode = 'simulation' as const;
  private aircraft: InternalAircraft[] = [];
  private particles: SmokeParticle[] = [];
  private dispatchLogs: DispatchLogEntry[] = [];
  private flow: RunwayFlow = 'NORTH_36';
  private nextId = 1;
  private holdSeq = 0;
  private spawnCooldown = 0;
  private scheduleCursor = 0;
  private readonly sessionStartMs = Date.now();

  private liveVariFlightRecords: VariFlightRecord[] = [];
  private liveRecordById = new Map<string, VariFlightRecord>();
  private fidsDataVersion = 0;

  private onDispatchCallback?: (entry: DispatchLogEntry) => void;
  private onTakeoffCallback?: (ac: AircraftState) => void;
  private onTouchdownCallback?: (ac: AircraftState) => void;

  constructor(initialFlow: RunwayFlow = 'NORTH_36') {
    this.flow = initialFlow;
    this.seedInitialState();
  }

  public setCallbacks(opts: {
    onDispatch?: (entry: DispatchLogEntry) => void;
    onTakeoff?: (ac: AircraftState) => void;
    onTouchdown?: (ac: AircraftState) => void;
  }): void {
    this.onDispatchCallback = opts.onDispatch;
    this.onTakeoffCallback = opts.onTakeoff;
    this.onTouchdownCallback = opts.onTouchdown;
  }

  public setRunwayFlow(flow: RunwayFlow): void {
    if (this.flow !== flow) {
      this.flow = flow;
      this.pushLog(
        'TAXI',
        'tower',
        `跑道运行模式切换为 ${flow === 'NORTH_36' ? '向北 (36L起 / 36R落)' : '向南 (18R起 / 18L落)'}`,
        '依据 ZSSS 实时风向自动调整',
      );
    }
  }

  public getRunwayFlow(): RunwayFlow {
    return this.flow;
  }

  public getAircraft(): AircraftState[] {
    return this.aircraft;
  }

  public getParticles(): SmokeParticle[] {
    return this.particles;
  }

  public getDispatchLogs(): DispatchLogEntry[] {
    return this.dispatchLogs;
  }

  public hasVariFlightSchedule(): boolean {
    return this.liveVariFlightRecords.length > 0;
  }

  /** Bumped whenever the FIDS source data changes, used to memoise getFidsRows(). */
  public getFidsDataVersion(): number {
    return this.fidsDataVersion;
  }

  private bumpFidsDataVersion(): void {
    this.fidsDataVersion += 1;
  }

  public clearVariFlightFlights(): void {
    this.liveVariFlightRecords = [];
    this.liveRecordById.clear();
    this.aircraft = [];
    this.particles = [];
    this.dispatchLogs = [];
    this.bumpFidsDataVersion();
    this.seedInitialState();
  }

  public applyVariFlightFlights(records: VariFlightRecord[]): void {
    this.liveVariFlightRecords = records;
    this.liveRecordById.clear();
    this.aircraft = [];
    this.particles = [];
    this.dispatchLogs = [];
    this.bumpFidsDataVersion();

    const nowMs = Date.now();
    const withTime = records.map((rec, idx) => {
      const sid = `vf-${rec.direction}-${rec.flightNumber}-${idx}`;
      this.liveRecordById.set(sid, rec);
      const tMs =
        parseShanghaiDateMs(rec.estTime) ??
        parseShanghaiDateMs(rec.planTime) ??
        nowMs;
      const diffMin = (tMs - nowMs) / 60_000;
      return { sid, rec, diffMin };
    });

    // Prioritize flights happening right around current Shanghai time
    const activeCandidates = [...withTime]
      .filter((x) => {
        if (x.rec.flightState.includes('取消')) return false;
        if (x.rec.direction === 'DEP') {
          return x.diffMin >= -6 && x.diffMin <= 75;
        }
        return x.diffMin >= -28 && x.diffMin <= 15;
      })
      .sort((a, b) => Math.abs(a.diffMin) - Math.abs(b.diffMin));

    // Also keep at least 1 C919 from today's list if any is within ±180 min
    const c919Near = withTime.find(
      (x) =>
        (x.rec.ftype.includes('919') || x.rec.registration.startsWith('B-919')) &&
        Math.abs(x.diffMin) < 180,
    );
    if (c919Near && !activeCandidates.some((c) => c.sid === c919Near.sid)) {
      activeCandidates.unshift(c919Near);
    }

    const tk = this.takeoffRunwayNodes();
    let seededTakeoff = false;
    let seededApproach = false;
    let taxiCount = 0;

    for (const item of activeCandidates) {
      if (this.aircraft.length >= 20) break;
      const { sid, rec, diffMin } = item;
      const gate = this.allocateGateForVariFlight(rec);
      if (!gate) continue;

      if (rec.direction === 'ARR') {
        if (!seededApproach && diffMin > -2 && diffMin <= 14) {
          this.spawnVariFlightArrival(sid, rec, gate, true);
          seededApproach = true;
          continue;
        }
        const ac = this.buildAircraftFromVariFlight(sid, rec, gate, 'PARKED');
        ac.elapsedParkedSec = Math.min(ac.parkedDurationSec * 0.65, Math.max(0, -diffMin) * 2);
        ac.dwellProgress = ac.elapsedParkedSec / ac.parkedDurationSec;
        this.aircraft.push(ac);
        continue;
      }

      // DEP
      if (!seededTakeoff && diffMin >= -4 && diffMin <= 1.5) {
        const lineupNode = TAXI_NODES.get(tk.lineupId)!;
        const ac = this.buildAircraftFromVariFlight(sid, rec, gate, 'TAKEOFF');
        ac.x = lineupNode.x;
        ac.y = lineupNode.y;
        ac.heading = tk.heading;
        ac.speedMs = 18;
        ac.speedKt = 35;
        ac.hasJetbridge = false;
        ac.jetbridgeExtend = 0;
        this.aircraft.push(ac);
        seededTakeoff = true;
        this.pushLog(
          ac.isC919Special ? 'C919' : 'TAKEOFF',
          ac.id,
          `${ac.flightNumber} 正在 ${tk.rwyLabel} 起飞`,
          `${ac.originCity} → ${ac.destCity} · ${ac.genericModel || ac.model}`,
        );
      } else if (taxiCount < 2 && diffMin > 1.5 && diffMin <= 10) {
        const path = findTaxiPath(gate.pushbackNodeId, tk.lineupId, true);
        if (path.length > 2) {
          const startIdx = Math.min(2, path.length - 1);
          const startNode = path[startIdx];
          const nextNode = path[Math.min(startIdx + 1, path.length - 1)];
          const ac = this.buildAircraftFromVariFlight(sid, rec, gate, 'TAXI_OUT');
          ac.x = startNode.x;
          ac.y = startNode.y;
          ac.heading = headingToPoint(startNode.x, startNode.y, nextNode.x, nextNode.y);
          ac.speedMs = 9.5;
          ac.speedKt = 18;
          ac.hasJetbridge = false;
          ac.jetbridgeExtend = 0;
          ac.routeQueue = path.slice(startIdx + 1);
          this.aircraft.push(ac);
          taxiCount++;
          continue;
        }
      } else {
        const ac = this.buildAircraftFromVariFlight(sid, rec, gate, 'PARKED');
        ac.parkedDurationSec = Math.max(18, Math.min(48, Math.max(12, diffMin) * 1.1));
        ac.elapsedParkedSec = Math.max(2, ac.parkedDurationSec * (diffMin < 15 ? 0.65 : 0.25));
        ac.dwellProgress = ac.elapsedParkedSec / ac.parkedDurationSec;
        this.aircraft.push(ac);
      }
    }

    this.pushLog(
      'TAXI',
      'tower',
      `飞常准实况同步完成（今日 ${records.length} 班）`,
      `已按上海实时时钟调度当前时段 ${this.aircraft.length} 架在场航班`,
    );
  }

  public pinAircraftToRealGps(aircraftId: string, loc: VariFlightLocation): boolean {
    const ac = this.aircraft.find((a) => a.id === aircraftId);
    if (!ac) return false;
    ac.livePicUrl = loc.pic;
    ac.liveGpsUpdatedAt = new Date(loc.updatetime * 1000).toLocaleTimeString('zh-CN', {
      timeZone: 'Asia/Shanghai',
      hour12: false,
    });

    const w = latLonToWorld(loc.lat, loc.lng);
    if (Math.abs(w.x) <= 8000 && Math.abs(w.y) <= 8000) {
      ac.x = w.x;
      ac.y = w.y;
      ac.heading = loc.angle;
      ac.speedMs = loc.speedKmh / 3.6;
      ac.speedKt = Math.round(loc.speedKmh * 0.539957);
      ac.altitudeFt = Math.round(loc.heightM * 3.28084);
      if (loc.heightM > 20) {
        ac.phase = ac.originIata === 'SHA' ? 'CLIMB_OUT' : 'APPROACH';
      } else if (loc.speedKmh > 60) {
        ac.phase = 'TAKEOFF';
      } else if (loc.speedKmh > 3) {
        ac.phase = 'TAXI_OUT';
      } else {
        ac.phase = 'PARKED';
      }
      return true;
    }
    return false;
  }

  private pushLog(
    category: DispatchLogEntry['category'],
    targetId: string,
    title: string,
    detail: string,
  ): void {
    const entry: DispatchLogEntry = {
      id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timeStr: shanghaiTimeStr(),
      category,
      targetId,
      title,
      detail,
    };
    this.dispatchLogs.unshift(entry);
    if (this.dispatchLogs.length > 26) this.dispatchLogs.pop();
    this.onDispatchCallback?.(entry);
  }

  private allocateGateForVariFlight(rec: VariFlightRecord): GateSpec | null {
    const occupied = new Set(this.aircraft.map((a) => a.gateId));
    if (rec.standGate) {
      const exact = GATES.find((g) => g.id === rec.standGate && !occupied.has(g.id));
      if (exact) return exact;
    }

    const mapped = mapVariFlightModel(rec.ftype, rec.genericModel, rec.registration);
    const isWide = AIRCRAFT_SPECS[mapped.model].isWidebody;

    if (rec.isRemoteBridge && rec.terminal === 'T2') {
      const remote = GATES.find((g) => g.terminal === 'T2' && g.isRemote && !occupied.has(g.id));
      if (remote) return remote;
    }

    const sameTerm = GATES.filter(
      (g) => g.terminal === rec.terminal && !occupied.has(g.id) && (!isWide || g.isWidebodyCapable),
    );
    if (sameTerm.length > 0) return sameTerm[0];

    const fallback = GATES.filter((g) => g.terminal === rec.terminal && !occupied.has(g.id));
    return fallback[0] ?? null;
  }

  /**
   * A live arrival that turns around keeps operating as the same tail's next
   * scheduled departure. Look that leg up so the info card never shows SHA→SHA.
   */
  private findNextLiveDeparture(ac: InternalAircraft): VariFlightRecord | null {
    const tail = ac.registration.trim().toUpperCase();
    if (!tail) return null;
    const arrRec = ac.scheduleId ? this.liveRecordById.get(ac.scheduleId) : undefined;
    const arrMs = arrRec ? parseShanghaiDateMs(arrRec.planTime) : null;
    // Without a usable arrival timestamp, any DEP would be a guess: stay on TBA.
    if (arrMs === null) return null;
    const activeIds = new Set(
      this.aircraft.map((a) => a.scheduleId).filter((sid): sid is string => Boolean(sid)),
    );
    let best: { rec: VariFlightRecord; ms: number } | null = null;
    for (const [sid, rec] of this.liveRecordById.entries()) {
      if (rec.direction !== 'DEP') continue;
      if (rec.registration.trim().toUpperCase() !== tail) continue;
      // Already airborne/arrived, or already spawned as its own aircraft: not a turnaround leg
      if (activeIds.has(sid)) continue;
      if (/取消|起飞|已飞|到达|落地/.test(`${rec.flightState} ${rec.boardState}`)) continue;
      const ms = parseShanghaiDateMs(rec.planTime);
      if (ms === null || ms < arrMs) continue;
      if (!best || ms < best.ms) best = { rec, ms };
    }
    return best?.rec ?? null;
  }

  private buildAircraftFromVariFlight(
    scheduleId: string,
    rec: VariFlightRecord,
    gate: GateSpec,
    phase: AircraftState['phase'],
  ): InternalAircraft {
    const airline = findAirlineByIata(rec.airlineIata, rec.airlineName);
    const mapped = mapVariFlightModel(rec.ftype, rec.genericModel, rec.registration);
    const numPart = rec.flightNumber.replace(/^[A-Z0-9]{2}/, '');
    const callsign = `${airline.icao}${numPart}`;
    const isDep = rec.direction === 'DEP';
    const parkedDur = 24 + Math.random() * 20;

    return {
      id: `ac-${this.nextId++}`,
      callsign,
      flightNumber: rec.flightNumber,
      registration: rec.registration,
      rawAnum: rec.rawAnum,
      model: mapped.model,
      airline,
      originIata: rec.depCode,
      originCity: rec.depCity,
      destIata: rec.arrCode,
      destCity: rec.arrCity,
      gateId: gate.id,
      terminal: gate.terminal,
      phase,
      x: gate.x,
      y: gate.y,
      heading: gate.parkedHeading,
      altitudeFt: 0,
      speedKt: 0,
      speedMs: 0,
      isC919Special: mapped.isC919,
      specialLivery: mapped.specialLivery,
      specialNote: mapped.specialNote,
      runwayId: this.flow === 'NORTH_36' ? '36L' : '18R',
      dwellProgress: 0.3,
      hasJetbridge: !rec.isRemoteBridge && !gate.isRemote,
      jetbridgeExtend: phase === 'PARKED' && !rec.isRemoteBridge && !gate.isRemote ? 1 : 0,
      scheduleId,
      checkinZone: rec.checkinTable
        ? `${rec.terminal}-${rec.checkinTable}`
        : isDep
          ? `${rec.terminal}值机`
          : `${rec.terminal}到达`,
      boardGate: rec.boardGate || undefined,
      standGate: rec.standGate || undefined,
      ontimeRate: rec.ontimeRate || undefined,
      aircraftAge: rec.aircraftAge,
      delayReason: rec.delayReason || undefined,
      genericModel: rec.genericModel || undefined,
      isLiveVariFlight: true,
      isDelayed: rec.flightState.includes('延误') || rec.boardState.includes('延误'),
      routeQueue: [],
      targetGate: gate,
      parkedDurationSec: parkedDur,
      elapsedParkedSec: 0,
      hasEmittedTouchdown: false,
    };
  }

  private spawnVariFlightArrival(
    scheduleId: string,
    rec: VariFlightRecord,
    gate: GateSpec,
    nearFinal = false,
  ): InternalAircraft {
    const landSpec = this.landingRunwaySpec();
    const startX = nearFinal
      ? (landSpec.startApproachX + landSpec.touchdownX) * 0.45
      : landSpec.startApproachX;
    const startY = nearFinal
      ? (landSpec.startApproachY + landSpec.touchdownY) * 0.45
      : landSpec.startApproachY;

    const ac = this.buildAircraftFromVariFlight(scheduleId, rec, gate, 'APPROACH');
    const spec = AIRCRAFT_SPECS[ac.model];
    const dist = Math.hypot(landSpec.touchdownX - startX, landSpec.touchdownY - startY);

    ac.x = startX;
    ac.y = startY;
    ac.heading = headingToPoint(startX, startY, landSpec.touchdownX, landSpec.touchdownY);
    ac.altitudeFt = Math.round(dist * 0.22);
    ac.speedMs = spec.approachSpeedMs;
    ac.speedKt = Math.round(spec.approachSpeedMs * 1.9438);
    ac.runwayId = landSpec.rwyLabel;
    ac.hasJetbridge = false;
    ac.jetbridgeExtend = 0;

    this.aircraft.push(ac);
    this.pushLog(
      ac.isC919Special ? 'C919' : 'LAND',
      ac.id,
      `${ac.flightNumber} (${ac.model}) 五边进近 ${landSpec.rwyLabel}`,
      `${ac.originCity} (${ac.originIata}) → 上海虹桥 ${rec.standGate || gate.id}`,
    );
    return ac;
  }

  private allocateGateForSeed(seed: ScheduledFlightSeed): GateSpec | null {
    const occupied = new Set(this.aircraft.map((a) => a.gateId));
    const preferred = GATES.find((g) => g.id === seed.preferredGate && !occupied.has(g.id));
    if (preferred) return preferred;

    const isWide = AIRCRAFT_SPECS[seed.model].isWidebody;
    const sameTerminal = GATES.filter(
      (g) => g.terminal === seed.terminal && !occupied.has(g.id) && (!isWide || g.isWidebodyCapable),
    );
    if (sameTerminal.length > 0) return sameTerminal[0];

    const fallbackTerminal = GATES.filter((g) => g.terminal === seed.terminal && !occupied.has(g.id));
    return fallbackTerminal[0] ?? null;
  }

  private nextScheduleSeed(direction?: 'ARR' | 'DEP'): ScheduledFlightSeed {
    const activeScheduleIds = new Set(this.aircraft.map((a) => a.scheduleId));
    for (let k = 0; k < HONGQIAO_SCHEDULE.length; k++) {
      const idx = (this.scheduleCursor + k) % HONGQIAO_SCHEDULE.length;
      const candidate = HONGQIAO_SCHEDULE[idx];
      if (activeScheduleIds.has(candidate.scheduleId)) continue;
      if (direction && candidate.direction !== direction) continue;
      this.scheduleCursor = (idx + 1) % HONGQIAO_SCHEDULE.length;
      return candidate;
    }
    const fallback = HONGQIAO_SCHEDULE[this.scheduleCursor % HONGQIAO_SCHEDULE.length];
    this.scheduleCursor = (this.scheduleCursor + 1) % HONGQIAO_SCHEDULE.length;
    return fallback;
  }

  private buildAircraftFromSeed(
    seed: ScheduledFlightSeed,
    gate: GateSpec,
    phase: AircraftState['phase'],
  ): InternalAircraft {
    const airline = findAirlineByIata(seed.airlineIata);
    const callsignNum = seed.flightNumber.replace(/^[A-Z0-9]{2}/, '');
    const callsign = `${airline.icao}${callsignNum}`;
    const isC919 = seed.model === 'C919';
    const isDep = seed.direction === 'DEP';
    const parkedDur = 22 + Math.random() * 24;
    const elapsed = phase === 'PARKED' ? Math.random() * (parkedDur * 0.78) : 0;

    return {
      id: `ac-${this.nextId++}`,
      callsign,
      flightNumber: seed.flightNumber,
      registration: seed.registration,
      rawAnum: seed.registration.replace('-', ''),
      model: seed.model,
      airline,
      originIata: isDep ? 'SHA' : seed.counterpartIata,
      originCity: isDep ? '上海虹桥' : seed.counterpartCity,
      destIata: isDep ? seed.counterpartIata : 'SHA',
      destCity: isDep ? seed.counterpartCity : '上海虹桥',
      gateId: gate.id,
      terminal: gate.terminal,
      phase,
      x: gate.x,
      y: gate.y,
      heading: gate.parkedHeading,
      altitudeFt: 0,
      speedKt: 0,
      speedMs: 0,
      isC919Special: isC919,
      specialLivery: seed.specialLivery as SpecialLiveryCode | undefined,
      specialNote: seed.specialNote,
      runwayId: this.flow === 'NORTH_36' ? '36L' : '18R',
      dwellProgress: elapsed / parkedDur,
      hasJetbridge: !gate.isRemote,
      jetbridgeExtend: phase === 'PARKED' && !gate.isRemote ? 1 : 0,
      scheduleId: seed.scheduleId,
      checkinZone: seed.checkinZone,
      isDelayed: (seed.delayMin ?? 0) > 0,
      routeQueue: [],
      targetGate: gate,
      parkedDurationSec: parkedDur,
      elapsedParkedSec: elapsed,
      hasEmittedTouchdown: false,
    };
  }

  private takeoffRunwayNodes(): { lineupId: string; endId: string; heading: number; rwyLabel: string } {
    if (this.flow === 'NORTH_36') {
      return { lineupId: 'R18R_-1467', endId: 'R18R_1245', heading: 357.6, rwyLabel: '36L' };
    }
    return { lineupId: 'R18R_1245', endId: 'R18R_-1467', heading: 177.6, rwyLabel: '18R' };
  }

  private landingRunwaySpec(): {
    touchdownX: number;
    touchdownY: number;
    startApproachX: number;
    startApproachY: number;
    exitNodeIds: string[];
    heading: number;
    rwyLabel: string;
  } {
    const eastRwy = RUNWAYS[0];
    if (this.flow === 'NORTH_36') {
      return {
        touchdownX: eastRwy.southEnd.x - 8,
        touchdownY: eastRwy.southEnd.y + 320,
        startApproachX: eastRwy.southEnd.x + 110,
        startApproachY: -4400,
        exitNodeIds: ['R18L_200', 'R18L_650', 'R18L_1445'],
        heading: 357.3,
        rwyLabel: '36R',
      };
    }
    return {
      touchdownX: eastRwy.northEnd.x + 8,
      touchdownY: eastRwy.northEnd.y - 320,
      startApproachX: eastRwy.northEnd.x - 110,
      startApproachY: 4200,
      exitNodeIds: ['R18L_-250', 'R18L_-780', 'R18L_-1756'],
      heading: 177.3,
      rwyLabel: '18L',
    };
  }

  private seedInitialState(): void {
    for (let i = 0; i < 12; i++) {
      const seed = HONGQIAO_SCHEDULE[i];
      const gate = this.allocateGateForSeed(seed);
      if (!gate) continue;
      const ac = this.buildAircraftFromSeed(seed, gate, 'PARKED');
      if (seed.scheduleId === 'sha-01') {
        ac.elapsedParkedSec = ac.parkedDurationSec * 0.72;
        ac.dwellProgress = 0.72;
        this.pushLog(
          'C919',
          ac.id,
          `${ac.flightNumber} (${ac.registration}) 停靠 ${ac.terminal}-${gate.id}`,
          `国产大飞机 C919 · 即将推开飞往${ac.destCity}`,
        );
      }
      this.aircraft.push(ac);
    }

    const tk = this.takeoffRunwayNodes();
    for (const idx of [16, 14]) {
      const seed = HONGQIAO_SCHEDULE[idx];
      const gate = this.allocateGateForSeed(seed);
      if (!gate) continue;
      const path = findTaxiPath(gate.pushbackNodeId, tk.lineupId, true);
      if (path.length > 2) {
        const startIdx = Math.min(2, path.length - 1);
        const startNode = path[startIdx];
        const nextNode = path[Math.min(startIdx + 1, path.length - 1)];
        const ac = this.buildAircraftFromSeed(seed, gate, 'TAXI_OUT');
        ac.x = startNode.x;
        ac.y = startNode.y;
        ac.heading = headingToPoint(startNode.x, startNode.y, nextNode.x, nextNode.y);
        ac.speedMs = 9.5;
        ac.speedKt = 18;
        ac.hasJetbridge = false;
        ac.jetbridgeExtend = 0;
        ac.routeQueue = path.slice(startIdx + 1);
        this.aircraft.push(ac);
      }
    }

    this.spawnArrival(true, HONGQIAO_SCHEDULE[9]);

    const takeoffSeed = HONGQIAO_SCHEDULE[6];
    const takeoffGate = this.allocateGateForSeed(takeoffSeed);
    if (takeoffGate) {
      const lineupNode = TAXI_NODES.get(tk.lineupId)!;
      const ac = this.buildAircraftFromSeed(takeoffSeed, takeoffGate, 'TAKEOFF');
      ac.x = lineupNode.x;
      ac.y = lineupNode.y;
      ac.heading = tk.heading;
      ac.speedMs = 18;
      ac.speedKt = 35;
      ac.hasJetbridge = false;
      ac.jetbridgeExtend = 0;
      this.aircraft.push(ac);
    }
    this.scheduleCursor = 17;
  }

  private spawnArrival(nearFinal = false, forcedSeed?: ScheduledFlightSeed): InternalAircraft | null {
    // If real VariFlight schedule is active, spawn real upcoming ARR or DEP instead of dummy seed
    if (!forcedSeed && this.liveVariFlightRecords.length > 0) {
      const nowMs = Date.now();
      const activeIds = new Set(this.aircraft.map((a) => a.scheduleId));
      let bestArr: { sid: string; rec: VariFlightRecord; score: number } | null = null;
      for (const [sid, rec] of this.liveRecordById.entries()) {
        if (rec.direction !== 'ARR' || activeIds.has(sid) || rec.flightState.includes('取消')) continue;
        const ms = parseShanghaiDateMs(rec.estTime) ?? parseShanghaiDateMs(rec.planTime) ?? nowMs;
        const score = Math.abs((ms - nowMs) / 60_000);
        if (!bestArr || score < bestArr.score) bestArr = { sid, rec, score };
      }
      if (bestArr) {
        const gate = this.allocateGateForVariFlight(bestArr.rec);
        if (gate) {
          return this.spawnVariFlightArrival(bestArr.sid, bestArr.rec, gate, nearFinal);
        }
      }
      return null;
    }

    const hasC919 = this.aircraft.some((a) => a.isC919Special);
    const seed =
      forcedSeed ??
      (!hasC919 ? HONGQIAO_SCHEDULE[0] : this.nextScheduleSeed('ARR'));
    const gate = this.allocateGateForSeed(seed);
    if (!gate) return null;

    const landSpec = this.landingRunwaySpec();
    const startX = nearFinal
      ? (landSpec.startApproachX + landSpec.touchdownX) * 0.45
      : landSpec.startApproachX;
    const startY = nearFinal
      ? (landSpec.startApproachY + landSpec.touchdownY) * 0.45
      : landSpec.startApproachY;

    const spec = AIRCRAFT_SPECS[seed.model];
    const dist = Math.hypot(landSpec.touchdownX - startX, landSpec.touchdownY - startY);

    const ac = this.buildAircraftFromSeed(seed, gate, 'APPROACH');
    ac.originIata = seed.counterpartIata;
    ac.originCity = seed.counterpartCity;
    ac.destIata = 'SHA';
    ac.destCity = '上海虹桥';
    ac.x = startX;
    ac.y = startY;
    ac.heading = headingToPoint(startX, startY, landSpec.touchdownX, landSpec.touchdownY);
    ac.altitudeFt = Math.round(dist * 0.22);
    ac.speedMs = spec.approachSpeedMs;
    ac.speedKt = Math.round(spec.approachSpeedMs * 1.9438);
    ac.runwayId = landSpec.rwyLabel;
    ac.hasJetbridge = false;
    ac.jetbridgeExtend = 0;

    this.aircraft.push(ac);
    this.pushLog(
      ac.isC919Special ? 'C919' : 'LAND',
      ac.id,
      `${ac.flightNumber} (${ac.model}) 五边进近 ${landSpec.rwyLabel}`,
      `${ac.originCity} (${ac.originIata}) → 上海虹桥 ${gate.terminal}-${gate.id}`,
    );
    return ac;
  }

  /**
   * Used by the FIDS board when clicking an upcoming scheduled row that is not
   * currently spawned on the airfield.
   */
  public dispatchScheduledFlight(scheduleId: string): AircraftState | null {
    const existing = this.aircraft.find((a) => a.scheduleId === scheduleId);
    if (existing) return existing;

    const vfRec = this.liveRecordById.get(scheduleId);
    if (vfRec) {
      const gate = this.allocateGateForVariFlight(vfRec);
      if (!gate) return null;
      if (vfRec.direction === 'ARR') {
        return this.spawnVariFlightArrival(scheduleId, vfRec, gate, true);
      }
      const ac = this.buildAircraftFromVariFlight(scheduleId, vfRec, gate, 'PARKED');
      ac.elapsedParkedSec = ac.parkedDurationSec * 0.85;
      ac.dwellProgress = 0.85;
      this.aircraft.push(ac);
      this.pushLog(
        ac.isC919Special ? 'C919' : 'TAXI',
        ac.id,
        `${ac.flightNumber} (${ac.model}) 准备自 ${gate.terminal}-${gate.id} 推出`,
        `目的地：${ac.destCity} (${ac.destIata})`,
      );
      return ac;
    }

    const seed = HONGQIAO_SCHEDULE.find((s) => s.scheduleId === scheduleId);
    if (!seed) return null;

    if (seed.direction === 'ARR') {
      return this.spawnArrival(true, seed);
    }

    const gate = this.allocateGateForSeed(seed);
    if (!gate) return null;
    const ac = this.buildAircraftFromSeed(seed, gate, 'PARKED');
    ac.elapsedParkedSec = ac.parkedDurationSec * 0.85;
    ac.dwellProgress = 0.85;
    this.aircraft.push(ac);
    this.pushLog(
      ac.isC919Special ? 'C919' : 'TAXI',
      ac.id,
      `${ac.flightNumber} (${ac.model}) 准备自 ${gate.terminal}-${gate.id} 推出`,
      `目的地：${ac.destCity} (${ac.destIata})`,
    );
    return ac;
  }

  public getFidsRows(): FidsFlightRow[] {
    const activeBySchedule = new Map<string, InternalAircraft>();
    for (const ac of this.aircraft) {
      if (ac.scheduleId) activeBySchedule.set(ac.scheduleId, ac);
    }

    if (this.liveVariFlightRecords.length > 0) {
      const nowMs = Date.now();
      const rows: { row: FidsFlightRow; sortScore: number }[] = [];

      for (const [sid, rec] of this.liveRecordById.entries()) {
        const airline = findAirlineByIata(rec.airlineIata, rec.airlineName);
        const mapped = mapVariFlightModel(rec.ftype, rec.genericModel, rec.registration);
        const live = activeBySchedule.get(sid);
        const st = variFlightStatusTone(rec.flightState, rec.boardState);

        const planMs = parseShanghaiDateMs(rec.planTime) ?? nowMs;
        const diffMin = (planMs - nowMs) / 60_000;
        const sortScore = live ? -10_000 + Math.abs(diffMin) : Math.abs(diffMin);

        rows.push({
          sortScore,
          row: {
            scheduleId: sid,
            flightNumber: rec.flightNumber,
            airlineIata: rec.airlineIata,
            airlineNameZh: rec.airlineName || airline.nameZh,
            tailAccent: airline.tailAccent,
            model: mapped.model,
            registration: rec.registration,
            rawAnum: rec.rawAnum,
            direction: rec.direction,
            counterpartIata: rec.direction === 'DEP' ? rec.arrCode : rec.depCode,
            counterpartCity: rec.direction === 'DEP' ? rec.arrCity : rec.depCity,
            terminal: rec.terminal,
            gateId: rec.boardGate || rec.standGate || live?.gateId || '--',
            boardGate: rec.boardGate || undefined,
            standGate: rec.standGate || undefined,
            checkinZone: rec.checkinTable ? `${rec.terminal}-${rec.checkinTable}` : '--',
            schedTimeStr: hhmmFromStr(rec.planTime),
            estTimeStr: hhmmFromStr(rec.estTime || rec.planTime),
            statusZh: live && !rec.flightState.includes('延误') ? `${st.label}` : st.label,
            statusTone: st.tone,
            aircraftId: live?.id,
            specialLabel:
              mapped.model === 'C919'
                ? 'C919'
                : mapped.specialLivery === 'MU_CIIE'
                  ? '进博号'
                  : mapped.specialLivery === 'MU_DISNEY'
                    ? '迪士尼'
                    : mapped.specialLivery === 'HO_PEONY'
                      ? '彩绘787'
                      : undefined,
            ontimeRate: rec.ontimeRate || undefined,
            aircraftAge: rec.aircraftAge,
            delayReason: rec.delayReason || undefined,
            isRemoteBridge: rec.isRemoteBridge,
            genericModel: rec.genericModel || undefined,
          },
        });
      }

      rows.sort((a, b) => a.sortScore - b.sortScore);
      return rows.map((x) => x.row);
    }

    return HONGQIAO_SCHEDULE.map((seed) => {
      const airline = findAirlineByIata(seed.airlineIata);
      const schedTimeStr = formatShanghaiClockFromOffset(this.sessionStartMs, seed.offsetMin);
      const estTimeStr = formatShanghaiClockFromOffset(
        this.sessionStartMs,
        seed.offsetMin + (seed.delayMin ?? 0),
      );
      const live = activeBySchedule.get(seed.scheduleId);

      let statusZh = '计划准点';
      let statusTone: FidsFlightRow['statusTone'] = 'slate';
      let gateId = seed.preferredGate;

      if (live) {
        const st = phaseToFidsStatus(live);
        statusZh = st.statusZh;
        statusTone = st.tone;
        gateId = live.gateId;
      } else if (seed.offsetMin < 0) {
        statusZh = seed.direction === 'DEP' ? '已起飞' : '已到达';
        statusTone = 'slate';
      } else if ((seed.delayMin ?? 0) > 0) {
        statusZh = `预计延误+${seed.delayMin}m`;
        statusTone = 'rose';
      } else if (seed.offsetMin <= 15) {
        statusZh = seed.direction === 'DEP' ? '开放值机' : '航路飞来';
        statusTone = 'cyan';
      }

      return {
        scheduleId: seed.scheduleId,
        flightNumber: seed.flightNumber,
        airlineIata: seed.airlineIata,
        airlineNameZh: airline.nameZh,
        tailAccent: airline.tailAccent,
        model: seed.model,
        registration: seed.registration,
        rawAnum: seed.registration.replace('-', ''),
        direction: seed.direction,
        counterpartIata: seed.counterpartIata,
        counterpartCity: seed.counterpartCity,
        terminal: seed.terminal,
        gateId,
        checkinZone: seed.checkinZone,
        schedTimeStr,
        estTimeStr,
        statusZh,
        statusTone,
        aircraftId: live?.id,
        specialLabel:
          seed.model === 'C919'
            ? 'C919'
            : seed.specialLivery === 'MU_CIIE'
              ? '进博号'
              : seed.specialLivery === 'MU_DISNEY'
                ? '迪士尼'
                : seed.specialLivery === 'HO_PEONY'
                  ? '彩绘787'
                  : seed.terminal === 'FBO'
                    ? '公务机'
                    : undefined,
      };
    });
  }

  private emitTouchdownSmoke(x: number, y: number): void {
    for (let i = 0; i < 10; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 2 + Math.random() * 6;
      this.particles.push({
        x: x + (Math.random() - 0.5) * 8,
        y: y + (Math.random() - 0.5) * 8,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        radius: 4 + Math.random() * 6,
        alpha: 0.65,
        life: 0,
        maxLife: 1.4 + Math.random() * 0.8,
      });
    }
  }

  private takeoffRunwayCenterX(y: number): number {
    const rwy = RUNWAYS[1];
    const t = (rwy.northEnd.y - y) / (rwy.northEnd.y - rwy.southEnd.y);
    return rwy.northEnd.x + (rwy.southEnd.x - rwy.northEnd.x) * t;
  }

  private isOnTakeoffRunway(ac: InternalAircraft, halfWidthM = 46): boolean {
    return (
      ac.y >= -1500 &&
      ac.y <= 1280 &&
      Math.abs(ac.x - this.takeoffRunwayCenterX(ac.y)) < halfWidthM
    );
  }

  private trafficBlockKind(self: InternalAircraft, minGapM: number): 'none' | 'hold_queue' | 'taxi' {
    const rad = (self.heading * Math.PI) / 180;
    const fx = Math.sin(rad);
    const fy = Math.cos(rad);
    const pSelf = this.isOnTakeoffRunway(self, 52) ? 3 : taxiPhasePriority(self.phase);

    for (const other of this.aircraft) {
      if (other.id === self.id) continue;
      if (other.phase === 'APPROACH' || other.phase === 'CLIMB_OUT' || other.phase === 'PARKED') {
        continue;
      }

      const dx = other.x - self.x;
      const dy = other.y - self.y;
      const dist = Math.hypot(dx, dy);
      if (dist > minGapM || dist < 1) continue;

      const forwardDot = (dx * fx + dy * fy) / dist;
      const otherRad = (other.heading * Math.PI) / 180;
      const headingDot = fx * Math.sin(otherRad) + fy * Math.cos(otherRad);
      const otherIsRunwayQueue =
        self.phase === 'TAXI_OUT' &&
        (other.phase === 'HOLD_SHORT' ||
          other.phase === 'LINEUP' ||
          other.phase === 'TAKEOFF' ||
          other.isInRunwayQueue === true);

      // Same-direction car-following within a tight lane cone (~±38 deg)
      if (headingDot > 0.65) {
        if (forwardDot > 0.78) {
          return otherIsRunwayQueue ? 'hold_queue' : 'taxi';
        }
        continue;
      }

      // Crossing / T-junction / head-on conflict arbitration
      if (dist > 76 || forwardDot <= 0.55) continue;

      if (
        other.phase === 'HOLD_SHORT' ||
        other.phase === 'LINEUP' ||
        other.phase === 'TAKEOFF' ||
        other.phase === 'LANDING_ROLL' ||
        other.phase === 'PUSHBACK'
      ) {
        if (dist < 68 && forwardDot > 0.72) {
          return otherIsRunwayQueue ? 'hold_queue' : 'taxi';
        }
        continue;
      }

      if (otherIsRunwayQueue && dist < 68 && forwardDot > 0.72) {
        return 'hold_queue';
      }

      const pOther = this.isOnTakeoffRunway(other, 52) ? 3 : taxiPhasePriority(other.phase);
      const selfHasRightOfWay = pSelf > pOther || (pSelf === pOther && self.id < other.id);
      if (!selfHasRightOfWay) {
        return 'taxi';
      }
    }
    return 'none';
  }

  private resolveTaxiDesiredSpeed(
    ac: InternalAircraft,
    baseTaxiSpeedMs: number,
    distToWaypoint: number,
    dt: number,
  ): number {
    if ((ac.deadlockBypassSec ?? 0) > 0) {
      ac.deadlockBypassSec = Math.max(0, (ac.deadlockBypassSec ?? 0) - dt);
      ac.taxiWaitSec = 0;
      ac.isInRunwayQueue = false;
      return Math.min(baseTaxiSpeedMs * 0.85, 8);
    }

    const blockKind = this.trafficBlockKind(ac, 82);
    if (blockKind === 'hold_queue') {
      ac.isInRunwayQueue = true;
      ac.taxiWaitSec = 0;
      return 0;
    }

    if (blockKind === 'taxi') {
      ac.isInRunwayQueue = false;
      ac.taxiWaitSec = (ac.taxiWaitSec ?? 0) + dt;
      if (ac.taxiWaitSec >= 6) {
        ac.deadlockBypassSec = 3.5;
        ac.taxiWaitSec = 0;
        return Math.min(baseTaxiSpeedMs * 0.85, 8);
      }
      return 0;
    }

    ac.isInRunwayQueue = false;
    ac.taxiWaitSec = 0;
    return Math.min(baseTaxiSpeedMs, distToWaypoint < 50 ? 6.5 : baseTaxiSpeedMs);
  }

  private promoteNextHoldShort(tkSpec: { lineupId: string }): void {
    if (this.isTakeoffRunwayOccupied('')) return;
    let earliest: InternalAircraft | null = null;
    for (const ac of this.aircraft) {
      if (ac.phase !== 'HOLD_SHORT') continue;
      if (
        !earliest ||
        (ac.holdShortEnteredSeq ?? Infinity) < (earliest.holdShortEnteredSeq ?? Infinity)
      ) {
        earliest = ac;
      }
    }
    if (!earliest) return;
    const lineupNode = TAXI_NODES.get(tkSpec.lineupId);
    if (!lineupNode) return;
    earliest.phase = 'LINEUP';
    earliest.isInRunwayQueue = false;
    earliest.taxiWaitSec = 0;
    earliest.deadlockBypassSec = 0;
    earliest.routeQueue = [lineupNode];
  }

  private isTakeoffRunwayOccupied(excludeId: string): boolean {
    for (const other of this.aircraft) {
      if (other.id === excludeId) continue;
      if (other.phase === 'LINEUP' || other.phase === 'TAKEOFF') return true;
      if ((other.phase === 'TAXI_IN' || other.phase === 'TAXI_OUT') && this.isOnTakeoffRunway(other, 46)) {
        return true;
      }
    }
    return false;
  }

  public update(dtSec: number): void {
    const dt = Math.min(dtSec, 0.1);

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        this.particles.splice(i, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.radius += 7 * dt;
      p.alpha = 0.6 * (1 - p.life / p.maxLife);
    }

    this.spawnCooldown -= dt;
    const activeApproaches = this.aircraft.filter(
      (a) => a.phase === 'APPROACH' || a.phase === 'LANDING_ROLL',
    ).length;
    if (this.spawnCooldown <= 0 && activeApproaches < 2 && this.aircraft.length < 20) {
      this.spawnArrival(false);
      this.spawnCooldown = 14 + Math.random() * 10;
    }

    const landSpec = this.landingRunwaySpec();
    const tkSpec = this.takeoffRunwayNodes();

    for (let i = this.aircraft.length - 1; i >= 0; i--) {
      const ac = this.aircraft[i];
      const spec = AIRCRAFT_SPECS[ac.model];

      switch (ac.phase) {
        case 'APPROACH': {
          const dx = landSpec.touchdownX - ac.x;
          const dy = landSpec.touchdownY - ac.y;
          const dist = Math.hypot(dx, dy);
          const targetHdg = headingToPoint(ac.x, ac.y, landSpec.touchdownX, landSpec.touchdownY);
          ac.heading = turnToward(ac.heading, targetHdg, 25, dt);
          ac.speedMs = spec.approachSpeedMs * (dist < 400 ? 0.88 : 1);
          ac.speedKt = Math.round(ac.speedMs * 1.9438);
          ac.altitudeFt = Math.max(0, Math.round(dist * 0.22));
          ac.x += Math.sin((ac.heading * Math.PI) / 180) * ac.speedMs * dt;
          ac.y += Math.cos((ac.heading * Math.PI) / 180) * ac.speedMs * dt;

          if (dist < 35) {
            ac.phase = 'LANDING_ROLL';
            ac.altitudeFt = 0;
            ac.heading = landSpec.heading;
            if (!ac.hasEmittedTouchdown) {
              ac.hasEmittedTouchdown = true;
              this.emitTouchdownSmoke(ac.x, ac.y);
              this.onTouchdownCallback?.(ac);
            }
          }
          break;
        }

        case 'LANDING_ROLL': {
          ac.speedMs = Math.max(14, ac.speedMs - 3.6 * dt);
          ac.speedKt = Math.round(ac.speedMs * 1.9438);
          ac.x += Math.sin((ac.heading * Math.PI) / 180) * ac.speedMs * dt;
          ac.y += Math.cos((ac.heading * Math.PI) / 180) * ac.speedMs * dt;

          const readyToExit =
            (this.flow === 'NORTH_36' && ac.y > 160 && ac.speedMs < 24) ||
            (this.flow === 'SOUTH_18' && ac.y < -200 && ac.speedMs < 24) ||
            (this.flow === 'NORTH_36' && ac.y > 1250) ||
            (this.flow === 'SOUTH_18' && ac.y < -1550);

          if (readyToExit) {
            let bestExitId = landSpec.exitNodeIds[landSpec.exitNodeIds.length - 1];
            let bestDist = Infinity;
            for (const eid of landSpec.exitNodeIds) {
              const en = TAXI_NODES.get(eid);
              if (!en) continue;
              const d = Math.hypot(en.x - ac.x, en.y - ac.y);
              if (d < bestDist) {
                bestDist = d;
                bestExitId = eid;
              }
            }
            const path = findTaxiPath(bestExitId, ac.targetGate.nodeId, true);
            ac.routeQueue = path;
            ac.phase = 'TAXI_IN';
          }
          break;
        }

        case 'TAXI_IN': {
          if (ac.routeQueue.length === 0) {
            ac.phase = 'PARKED';
            ac.x = ac.targetGate.x;
            ac.y = ac.targetGate.y;
            ac.heading = ac.targetGate.parkedHeading;
            ac.speedMs = 0;
            ac.speedKt = 0;
            ac.taxiWaitSec = 0;
            ac.deadlockBypassSec = 0;
            ac.hasJetbridge = !ac.targetGate.isRemote;
            ac.jetbridgeExtend = 0;
            ac.elapsedParkedSec = 0;
            ac.dwellProgress = 0;
            this.pushLog(
              ac.isC919Special ? 'C919' : 'TAXI',
              ac.id,
              `${ac.flightNumber} 滑入 ${ac.terminal}-${ac.gateId} ${ac.hasJetbridge ? '廊桥对接' : '停机坪'}`,
              `旅客下机 · 地面勤务保障中`,
            );
            break;
          }

          const target = ac.routeQueue[0];
          const dx = target.x - ac.x;
          const dy = target.y - ac.y;
          const dist = Math.hypot(dx, dy);

          if (dist < 16) {
            ac.routeQueue.shift();
            break;
          }

          const desiredSpeed = this.resolveTaxiDesiredSpeed(ac, spec.taxiSpeedMs, dist, dt);
          ac.speedMs += (desiredSpeed - ac.speedMs) * Math.min(1, dt * 4);
          ac.speedKt = Math.round(ac.speedMs * 1.9438);
          const targetHdg = headingToPoint(ac.x, ac.y, target.x, target.y);
          ac.heading = turnToward(ac.heading, targetHdg, 45, dt);
          ac.x += Math.sin((ac.heading * Math.PI) / 180) * ac.speedMs * dt;
          ac.y += Math.cos((ac.heading * Math.PI) / 180) * ac.speedMs * dt;
          break;
        }

        case 'PARKED': {
          ac.elapsedParkedSec += dt;
          ac.dwellProgress = Math.min(1, ac.elapsedParkedSec / ac.parkedDurationSec);

          if (ac.hasJetbridge) {
            const rem = ac.parkedDurationSec - ac.elapsedParkedSec;
            if (rem <= 3) {
              ac.jetbridgeExtend = Math.max(0, rem / 3);
            } else if (ac.elapsedParkedSec < 2.5) {
              ac.jetbridgeExtend = Math.min(1, ac.elapsedParkedSec / 2.5);
            } else {
              ac.jetbridgeExtend = 1;
            }
          } else {
            ac.jetbridgeExtend = 0;
          }

          if (ac.elapsedParkedSec >= ac.parkedDurationSec) {
            if (!ac.isLiveVariFlight && ac.destIata === 'SHA') {
              const nextDest =
                ac.airline.destinations[Math.floor(Math.random() * ac.airline.destinations.length)];
              ac.originIata = 'SHA';
              ac.originCity = '上海虹桥';
              ac.destIata = nextDest.iata;
              ac.destCity = nextDest.city;
              if (!ac.specialLivery) {
                const num = Math.floor(510 + Math.random() * 8800);
                ac.flightNumber = `${ac.airline.iata}${num}`;
                ac.callsign = `${ac.airline.icao}${num}`;
              }
            } else if (ac.isLiveVariFlight && ac.destIata === 'SHA') {
              // Real arrival turned around: it now operates the same tail's next DEP
              ac.originIata = 'SHA';
              ac.originCity = '上海虹桥';
              const nextDep = this.findNextLiveDeparture(ac);
              if (nextDep) {
                ac.destIata = nextDep.arrCode || 'TBA';
                ac.destCity = nextDep.arrCity || '过站/待放行';
                ac.flightNumber = nextDep.flightNumber;
                const nextNum = nextDep.flightNumber.replace(/^[A-Z0-9]{2}/, '');
                ac.callsign = `${findAirlineByIata(nextDep.airlineIata).icao}${nextNum}`;
              } else {
                ac.destIata = 'TBA';
                ac.destCity = '过站/待放行';
              }
            }
            ac.hasJetbridge = false;
            ac.jetbridgeExtend = 0;
            ac.phase = 'PUSHBACK';
            ac.pushbackTarget = TAXI_NODES.get(ac.targetGate.pushbackNodeId);
            this.pushLog(
              ac.isC919Special ? 'C919' : 'TAXI',
              ac.id,
              `${ac.flightNumber} 牵引车从 ${ac.terminal}-${ac.gateId} 顶推`,
              ac.destIata === 'TBA' ? '过站待放行' : `目的地：${ac.destCity} (${ac.destIata})`,
            );
          }
          break;
        }

        case 'PUSHBACK': {
          const pushNode = ac.pushbackTarget;
          if (!pushNode) {
            ac.phase = 'TAXI_OUT';
            break;
          }
          const dx = pushNode.x - ac.x;
          const dy = pushNode.y - ac.y;
          const dist = Math.hypot(dx, dy);
          ac.speedMs = 3.2;
          ac.speedKt = 6;
          const step = Math.min(dist, ac.speedMs * dt);
          ac.x += (dx / Math.max(1, dist)) * step;
          ac.y += (dy / Math.max(1, dist)) * step;

          const desiredHeading = this.flow === 'NORTH_36' ? 0 : 180;
          ac.heading = turnToward(ac.heading, desiredHeading, 24, dt);

          if (dist < 10) {
            const path = findTaxiPath(pushNode.id, tkSpec.lineupId, true);
            ac.routeQueue = path.slice(1);
            ac.runwayId = tkSpec.rwyLabel;
            ac.phase = 'TAXI_OUT';
          }
          break;
        }

        case 'TAXI_OUT': {
          if (ac.routeQueue.length === 0) {
            ac.phase = 'HOLD_SHORT';
            ac.holdShortEnteredSeq = ++this.holdSeq;
            ac.isInRunwayQueue = true;
            ac.speedMs = 0;
            ac.speedKt = 0;
            ac.taxiWaitSec = 0;
            ac.deadlockBypassSec = 0;
            break;
          }
          const target = ac.routeQueue[0];
          const dx = target.x - ac.x;
          const dy = target.y - ac.y;
          const dist = Math.hypot(dx, dy);

          if (ac.routeQueue.length === 1 && dist < 85 && this.isTakeoffRunwayOccupied(ac.id)) {
            ac.phase = 'HOLD_SHORT';
            ac.holdShortEnteredSeq = ++this.holdSeq;
            ac.isInRunwayQueue = true;
            ac.speedMs = 0;
            ac.speedKt = 0;
            ac.taxiWaitSec = 0;
            ac.deadlockBypassSec = 0;
            break;
          }

          if (dist < 18) {
            ac.routeQueue.shift();
            break;
          }

          const desiredSpeed = this.resolveTaxiDesiredSpeed(ac, spec.taxiSpeedMs, dist, dt);
          ac.speedMs += (desiredSpeed - ac.speedMs) * Math.min(1, dt * 4);
          ac.speedKt = Math.round(ac.speedMs * 1.9438);
          const targetHdg = headingToPoint(ac.x, ac.y, target.x, target.y);
          ac.heading = turnToward(ac.heading, targetHdg, 45, dt);
          ac.x += Math.sin((ac.heading * Math.PI) / 180) * ac.speedMs * dt;
          ac.y += Math.cos((ac.heading * Math.PI) / 180) * ac.speedMs * dt;
          break;
        }

        case 'HOLD_SHORT': {
          ac.speedMs = 0;
          ac.speedKt = 0;
          ac.isInRunwayQueue = true;
          break;
        }

        case 'LINEUP': {
          const lineupNode = ac.routeQueue[0] ?? TAXI_NODES.get(tkSpec.lineupId)!;
          const dx = lineupNode.x - ac.x;
          const dy = lineupNode.y - ac.y;
          const dist = Math.hypot(dx, dy);
          if (dist > 14) {
            ac.speedMs = 7;
            ac.speedKt = 14;
            const hdg = headingToPoint(ac.x, ac.y, lineupNode.x, lineupNode.y);
            ac.heading = turnToward(ac.heading, hdg, 55, dt);
            ac.x += Math.sin((ac.heading * Math.PI) / 180) * ac.speedMs * dt;
            ac.y += Math.cos((ac.heading * Math.PI) / 180) * ac.speedMs * dt;
          } else {
            ac.heading = turnToward(ac.heading, tkSpec.heading, 75, dt);
            if (Math.abs(angleDiff(ac.heading, tkSpec.heading)) < 4) {
              ac.heading = tkSpec.heading;
              ac.phase = 'TAKEOFF';
              this.onTakeoffCallback?.(ac);
              this.pushLog(
                ac.isC919Special ? 'C919' : 'TAKEOFF',
                ac.id,
                `${ac.flightNumber} 跑道 ${tkSpec.rwyLabel} 离场起飞`,
                `${ac.model} (${ac.registration}) ${
                  ac.destIata === 'TBA' ? '过站待放行' : `飞往 ${ac.destCity} ${ac.destIata}`
                }`,
              );
            }
          }
          break;
        }

        case 'TAKEOFF': {
          ac.speedMs = Math.min(spec.rotateSpeedMs + 8, ac.speedMs + spec.takeoffAccelMs2 * 1.45 * dt);
          ac.speedKt = Math.round(ac.speedMs * 1.9438);
          ac.x += Math.sin((ac.heading * Math.PI) / 180) * ac.speedMs * dt;
          ac.y += Math.cos((ac.heading * Math.PI) / 180) * ac.speedMs * dt;

          if (ac.speedMs >= spec.rotateSpeedMs) {
            ac.phase = 'CLIMB_OUT';
          }
          break;
        }

        case 'CLIMB_OUT': {
          ac.speedMs = Math.min(115, ac.speedMs + 2.5 * dt);
          ac.speedKt = Math.round(ac.speedMs * 1.9438);
          ac.altitudeFt += 42 * dt * 10;
          ac.x += Math.sin((ac.heading * Math.PI) / 180) * ac.speedMs * dt;
          ac.y += Math.cos((ac.heading * Math.PI) / 180) * ac.speedMs * dt;

          if (Math.abs(ac.y) > 4600 || Math.abs(ac.x) > 4200) {
            this.aircraft.splice(i, 1);
          }
          break;
        }
      }
    }

    this.promoteNextHoldShort(tkSpec);
  }
}
