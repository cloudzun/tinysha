import {
  AIRCRAFT_SPECS,
  AIRLINES,
  type AirlineDef,
  type SpecialLiveryCode,
} from '../data/airlines';
import type { RunwayFlow, WeatherCondition } from '../data/metar';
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
import {
  latLonToWorld,
  projectOntoRunway,
  RUNWAYS,
  runwayCenterAtY,
  runwayHeadingDeg,
  runwayPointFromEnd,
  type RunwaySpec,
} from '../world/hongqiaoMap';
import {
  findTaxiPath,
  GATES,
  RUNWAY_EXIT_NODE_IDS,
  TAKEOFF_LINEUP_NODES,
  TAXI_ADJ,
  TAXI_NODES,
  type GateSpec,
  type TaxiNode,
} from './taxiGraph';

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
  pushbackNextHeading?: number;
  assignedExitId?: string;
  lastWaypoint?: { x: number; y: number };
  hasEmittedTouchdown: boolean;
  hasEvaluatedStormGoAround?: boolean;
  landingRunwayIdx?: 0 | 1;
  taxiWaitSec?: number;
  deadlockBypassSec?: number;
  isInRunwayQueue?: boolean;
  holdShortEnteredSeq?: number;
}

function discoverRunwayExitsFor(rwy: RunwaySpec, dir: 'NORTH_36' | 'SOUTH_18'): string[] {
  const entries: { id: string; sAlongRoll: number }[] = [];
  for (const n of TAXI_NODES.values()) {
    if (n.kind !== 'runway') continue;
    const pr = projectOntoRunway(rwy, n);
    if (Math.abs(pr.lateral) > 4.0) continue;
    const adj = TAXI_ADJ.get(n.id) ?? [];
    const hasValidExitBranch = adj.some((e) => {
      if (e.isRunwayLink) return false;
      const to = TAXI_NODES.get(e.to);
      if (!to) return false;
      const dx = to.x - n.x;
      const dy = to.y - n.y;
      const len = Math.hypot(dx, dy) || 1;
      const forwardDot = dir === 'NORTH_36' ? dy / len : -dy / len;
      return forwardDot >= -0.18;
    });
    if (!hasValidExitBranch) continue;
    const sAlongRoll = dir === 'NORTH_36' ? pr.sFromSouth : pr.sFromNorth;
    if (sAlongRoll < 450) continue;
    entries.push({ id: n.id, sAlongRoll });
  }
  entries.sort((a, b) => a.sAlongRoll - b.sAlongRoll);
  return entries.map((e) => e.id);
}

const WEST_RUNWAY_EXIT_NODE_IDS = {
  NORTH_36: discoverRunwayExitsFor(RUNWAYS[1], 'NORTH_36'),
  SOUTH_18: discoverRunwayExitsFor(RUNWAYS[1], 'SOUTH_18'),
};

function normalizeBoardGate(raw?: string): string {
  if (!raw) return '';
  const clean = raw.trim().toUpperCase();
  const m = /^T(\d)$/.exec(clean);
  return m ? `T0${m[1]}` : clean;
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

function shanghaiTimeStr(date: Date = new Date()): string {
  return date.toLocaleTimeString('zh-CN', {
    timeZone: 'Asia/Shanghai',
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function shanghaiTodayYmd(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const m = parts.find((p) => p.type === 'month')?.value ?? '12';
  const d = parts.find((p) => p.type === 'day')?.value ?? '06';
  return `${y}-${m}-${d}`;
}

function parseShanghaiDateMs(dtStr: string, refDate: Date = new Date()): number | null {
  if (!dtStr || dtStr.length < 16) return null;
  const timeMatch = /\b(\d{2}:\d{2}(?::\d{2})?)/.exec(dtStr);
  if (!timeMatch) return null;
  const timePart = timeMatch[1].length === 5 ? `${timeMatch[1]}:00` : timeMatch[1];
  const iso = `${shanghaiTodayYmd(refDate)}T${timePart}+08:00`;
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
    case 'GO_AROUND':
      return { statusZh: '复飞拉起', tone: 'rose' };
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
  private weatherCondition: WeatherCondition = 'CLEAR';
  private manualAtcMode = false;
  private singleRunwayMode = false;
  private clearedForTakeoffIds = new Set<string>();
  private simElapsedSec = 0;
  private lastTakeoffSec = -999;
  private nextId = 1;
  private holdSeq = 0;
  private spawnCooldown = 0;
  private scheduleCursor = 0;
  private sessionStartMs = Date.now();
  private simNowDate: Date | null = null;

  private currentNowDate(): Date {
    return this.simNowDate ?? new Date();
  }

  public setSimNow(nowDate: Date | null): void {
    this.simNowDate = nowDate;
  }

  public reseedForTime(nowDate: Date | null): void {
    this.simNowDate = nowDate;
    this.sessionStartMs = (nowDate ?? new Date()).getTime();
    if (this.liveVariFlightRecords.length > 0) {
      this.applyVariFlightFlights(this.liveVariFlightRecords, this.currentNowDate());
    } else {
      this.bumpFidsDataVersion();
    }
  }

  private liveVariFlightRecords: VariFlightRecord[] = [];
  private liveRecordById = new Map<string, VariFlightRecord>();
  private fidsDataVersion = 0;

  private onDispatchCallback?: (entry: DispatchLogEntry) => void;
  private onTakeoffCallback?: (ac: AircraftState) => void;
  private onTouchdownCallback?: (ac: AircraftState) => void;
  private onGoAroundCallback?: (ac: AircraftState) => void;

  constructor(initialFlow: RunwayFlow = 'NORTH_36') {
    this.flow = initialFlow;
    this.seedInitialState();
  }

  public setCallbacks(opts: {
    onDispatch?: (entry: DispatchLogEntry) => void;
    onTakeoff?: (ac: AircraftState) => void;
    onTouchdown?: (ac: AircraftState) => void;
    onGoAround?: (ac: AircraftState) => void;
  }): void {
    this.onDispatchCallback = opts.onDispatch;
    this.onTakeoffCallback = opts.onTakeoff;
    this.onTouchdownCallback = opts.onTouchdown;
    this.onGoAroundCallback = opts.onGoAround;
  }

  public setWeatherCondition(cond: WeatherCondition): void {
    this.weatherCondition = cond;
  }

  public getWeatherCondition(): WeatherCondition {
    return this.weatherCondition;
  }

  private getApproachSpawnScale(): number {
    let scale = 1.0;
    if (this.weatherCondition === 'STORM') scale = 1.5;
    else if (this.weatherCondition === 'MIST') scale = 1.35;
    else if (this.weatherCondition === 'RAIN') scale = 1.15;
    if (this.singleRunwayMode) scale *= 1.25;
    return scale;
  }

  private getMinTakeoffGapSec(): number {
    if (this.weatherCondition === 'STORM') return 14;
    if (this.weatherCondition === 'MIST') return 11;
    if (this.weatherCondition === 'RAIN') return 8;
    return 5;
  }

  public setManualAtcMode(enabled: boolean): void {
    if (this.manualAtcMode === enabled) return;
    this.manualAtcMode = enabled;
    if (!enabled) {
      this.clearedForTakeoffIds.clear();
      for (const ac of this.aircraft) {
        ac.awaitingTakeoffClearance = false;
      }
      this.pushLog(
        'TAXI',
        'tower',
        'Mini ATC 切换为自动放行模式',
        '已自动解除跑道外等待限制，恢复常规自动放行',
      );
      this.promoteNextHoldShort(this.takeoffRunwayNodes());
    } else {
      this.pushLog(
        'TAXI',
        'tower',
        'Mini ATC 手动放行模式已开启',
        '跑道外排首离场航班需手动下达起飞许可后方可进跑道',
      );
      this.promoteNextHoldShort(this.takeoffRunwayNodes());
    }
  }

  public isManualAtcMode(): boolean {
    return this.manualAtcMode;
  }

  public grantTakeoffClearance(aircraftId: string): boolean {
    const ac = this.aircraft.find((a) => a.id === aircraftId);
    if (!ac || ac.phase !== 'HOLD_SHORT') return false;
    this.clearedForTakeoffIds.add(ac.id);
    ac.awaitingTakeoffClearance = false;
    const tkSpec = this.takeoffRunwayNodes();
    this.pushLog(
      ac.isC919Special ? 'C919' : 'TAKEOFF',
      ac.id,
      `塔台核准 ${ac.flightNumber} 进跑道 ${tkSpec.rwyLabel} 起飞`,
      `Cleared for takeoff RWY ${tkSpec.rwyLabel} · ${ac.destIata === 'TBA' ? '过站待放行' : `飞往 ${ac.destCity} (${ac.destIata})`}`,
    );
    this.promoteNextHoldShort(tkSpec);
    return true;
  }

  public setSingleRunwayMode(enabled: boolean): void {
    if (this.singleRunwayMode === enabled) return;
    this.singleRunwayMode = enabled;
    const rwyLabel = this.flow === 'NORTH_36' ? '36L' : '18R';
    if (enabled) {
      this.pushLog(
        'TAXI',
        'tower',
        `单跑道演练模式已开启（起降共用西跑道 ${rwyLabel}）`,
        '东跑道 18L/36R 暂停使用 · 实施起降互斥净空保护',
      );
    } else {
      this.pushLog(
        'TAXI',
        'tower',
        `恢复双跑道独立平行运行`,
        this.flow === 'NORTH_36' ? '36L 起飞 / 36R 降落' : '18R 起飞 / 18L 降落',
      );
    }
  }

  public isSingleRunwayMode(): boolean {
    return this.singleRunwayMode;
  }

  private enterGoAround(ac: InternalAircraft, reason: string): boolean {
    if (ac.phase !== 'APPROACH') return false;
    const acLandSpec = this.landingRunwaySpec(ac.landingRunwayIdx ?? 0);
    ac.phase = 'GO_AROUND';
    ac.goAroundCount = (ac.goAroundCount ?? 0) + 1;
    ac.hasEvaluatedStormGoAround = true;
    ac.heading = acLandSpec.heading;
    ac.altitudeFt = Math.max(ac.altitudeFt, 220);
    ac.speedMs = Math.max(ac.speedMs, AIRCRAFT_SPECS[ac.model].approachSpeedMs * 1.08);
    ac.speedKt = Math.round(ac.speedMs * 1.9438);
    ac.runwayId = acLandSpec.rwyLabel;
    this.pushLog(
      ac.isC919Special ? 'C919' : 'LAND',
      ac.id,
      `${ac.flightNumber} 执行复飞 GO-AROUND (${acLandSpec.rwyLabel})`,
      `${reason} · 第 ${ac.goAroundCount} 次复飞，拉起爬升至 2800ft`,
    );
    this.onGoAroundCallback?.(ac);
    return true;
  }

  public triggerGoAround(aircraftId: string): boolean {
    const ac = this.aircraft.find((a) => a.id === aircraftId);
    if (!ac || ac.phase !== 'APPROACH') return false;
    return this.enterGoAround(ac, '塔台指令复飞');
  }

  public expeditePushback(aircraftId: string): boolean {
    const ac = this.aircraft.find((a) => a.id === aircraftId);
    if (!ac || ac.phase !== 'PARKED') return false;
    ac.elapsedParkedSec = Math.max(ac.elapsedParkedSec, ac.parkedDurationSec - 0.3);
    ac.dwellProgress = Math.min(0.99, ac.elapsedParkedSec / Math.max(1, ac.parkedDurationSec));
    ac.jetbridgeExtend = Math.min(ac.jetbridgeExtend, 0.2);
    ac.turnaroundStage = ac.hasJetbridge ? '撤桥准备顶推' : '撤梯准备顶推';
    this.pushLog(
      ac.isC919Special ? 'C919' : 'TAXI',
      ac.id,
      `${ac.flightNumber} 加速完成过站，申请顶推`,
      `机位 ${ac.terminal}-${ac.gateId} · 即将撤离推出滑行`,
    );
    return true;
  }

  public getHourlyFlightHistogram(
    nowDate?: Date,
  ): { hour: number; dep: number; arr: number }[] {
    const buckets = Array.from({ length: 24 }, (_, hour) => ({ hour, dep: 0, arr: 0 }));

    if (this.liveVariFlightRecords.length > 0) {
      for (const rec of this.liveVariFlightRecords) {
        if (rec.flightState.includes('取消')) continue;
        const planHhmm = hhmmFromStr(rec.planTime);
        const eff = planHhmm !== '--:--' ? planHhmm : hhmmFromStr(rec.estTime);
        if (eff === '--:--') continue;
        const hour = Number(eff.slice(0, 2));
        if (!Number.isInteger(hour) || hour < 0 || hour > 23) continue;
        if (rec.direction === 'DEP') {
          buckets[hour].dep += 1;
        } else {
          buckets[hour].arr += 1;
        }
      }
      return buckets;
    }

    const baseMs = nowDate ? nowDate.getTime() : this.sessionStartMs;
    for (const seed of HONGQIAO_SCHEDULE) {
      const hhmm = formatShanghaiClockFromOffset(baseMs, seed.offsetMin);
      const hour = Number(hhmm.slice(0, 2));
      if (!Number.isInteger(hour) || hour < 0 || hour > 23) continue;
      if (seed.direction === 'DEP') {
        buckets[hour].dep += 1;
      } else {
        buckets[hour].arr += 1;
      }
    }
    return buckets;
  }

  public setRunwayFlow(flow: RunwayFlow): void {
    if (this.flow !== flow) {
      this.flow = flow;
      this.pushLog(
        'TAXI',
        'tower',
        `跑道运行模式切换为 ${
          this.singleRunwayMode
            ? flow === 'NORTH_36'
              ? '向北单跑道 (36L起降)'
              : '向南单跑道 (18R起降)'
            : flow === 'NORTH_36'
              ? '向北 (36L起 / 36R落)'
              : '向南 (18R起 / 18L落)'
        }`,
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
    this.clearedForTakeoffIds.clear();
    this.lastTakeoffSec = -999;
    this.aircraft = [];
    this.particles = [];
    this.dispatchLogs = [];
    this.bumpFidsDataVersion();
    this.seedInitialState();
  }

  public applyVariFlightFlights(
    records: VariFlightRecord[],
    nowDate: Date = this.currentNowDate(),
  ): void {
    this.liveVariFlightRecords = records;
    this.liveRecordById.clear();
    this.clearedForTakeoffIds.clear();
    this.lastTakeoffSec = -999;
    this.aircraft = [];
    this.particles = [];
    this.dispatchLogs = [];
    this.bumpFidsDataVersion();

    const nowMs = nowDate.getTime();
    const withTime = records.map((rec, idx) => {
      const sid = `vf-${rec.direction}-${rec.flightNumber}-${idx}`;
      this.liveRecordById.set(sid, rec);
      const tMs =
        parseShanghaiDateMs(rec.estTime, nowDate) ??
        parseShanghaiDateMs(rec.planTime, nowDate) ??
        nowMs;
      const diffMin = (tMs - nowMs) / 60_000;
      return { sid, rec, diffMin };
    });

    // Prioritize flights happening right around target Shanghai time
    const activeCandidates = [...withTime]
      .filter((x) => {
        if (x.rec.flightState.includes('取消')) return false;
        if (x.rec.direction === 'DEP') {
          return x.diffMin >= -6 && x.diffMin <= 75;
        }
        return x.diffMin >= -28 && x.diffMin <= 15;
      })
      .sort((a, b) => Math.abs(a.diffMin) - Math.abs(b.diffMin));

    if (activeCandidates.length < 8) {
      const seen = new Set(activeCandidates.map((x) => x.sid));
      const nearestFallback = [...withTime]
        .filter((x) => !x.rec.flightState.includes('取消') && !seen.has(x.sid))
        .sort((a, b) => Math.abs(a.diffMin) - Math.abs(b.diffMin));
      for (const item of nearestFallback) {
        if (activeCandidates.length >= 10) break;
        activeCandidates.push(item);
      }
    }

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
        const cPt = runwayCenterAtY(RUNWAYS[1], lineupNode.y);
        ac.x = cPt.x;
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
          ac.lastWaypoint = { x: startNode.x, y: startNode.y };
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

    for (const ac of this.aircraft) {
      this.syncAircraftOverlayState(ac, tk);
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
      timeStr: shanghaiTimeStr(this.currentNowDate()),
      category,
      targetId,
      title,
      detail,
    };
    this.dispatchLogs.unshift(entry);
    if (this.dispatchLogs.length > 26) this.dispatchLogs.pop();
    this.onDispatchCallback?.(entry);
  }

  private pickWellSpacedGate(candidates: GateSpec[]): GateSpec | null {
    if (candidates.length === 0) return null;
    const occupiedGates = this.aircraft.map((a) => a.targetGate);
    const wellSpaced = candidates.filter(
      (g) => !occupiedGates.some((og) => Math.hypot(og.x - g.x, og.y - g.y) < 55),
    );
    const pool = wellSpaced.length > 0 ? wellSpaced : candidates;
    let best = pool[0];
    let bestMinDist = -1;
    for (const cand of pool) {
      let minDist = Infinity;
      for (const og of occupiedGates) {
        const d = Math.hypot(og.x - cand.x, og.y - cand.y);
        if (d < minDist) minDist = d;
      }
      if (minDist > bestMinDist) {
        bestMinDist = minDist;
        best = cand;
      }
    }
    return best;
  }

  private allocateGateForVariFlight(rec: VariFlightRecord): GateSpec | null {
    const occupied = new Set(this.aircraft.map((a) => a.gateId));
    if (rec.standGate) {
      const exact = GATES.find((g) => g.id === rec.standGate && !occupied.has(g.id));
      if (exact) return exact;
    }

    const normBg = normalizeBoardGate(rec.boardGate);
    if (normBg) {
      const byBoard = GATES.find(
        (g) => g.boardGate === normBg && g.terminal === rec.terminal && !occupied.has(g.id),
      );
      if (byBoard) return byBoard;
    }

    const mapped = mapVariFlightModel(rec.ftype, rec.genericModel, rec.registration);
    const isWide = AIRCRAFT_SPECS[mapped.model].isWidebody;

    if (rec.isRemoteBridge && (rec.terminal === 'T2' || rec.terminal === 'T1')) {
      const remotes = GATES.filter(
        (g) => g.terminal === rec.terminal && g.isRemote && !occupied.has(g.id),
      );
      const pickedRemote = this.pickWellSpacedGate(remotes);
      if (pickedRemote) return pickedRemote;
    }

    const sameTerm = GATES.filter(
      (g) =>
        g.terminal === rec.terminal &&
        !g.isRemote &&
        !occupied.has(g.id) &&
        (!isWide || g.isWidebodyCapable),
    );
    const pickedContact = this.pickWellSpacedGate(sameTerm);
    if (pickedContact) return pickedContact;

    const fallback = GATES.filter((g) => g.terminal === rec.terminal && !occupied.has(g.id));
    return this.pickWellSpacedGate(fallback);
  }

  /**
   * A live arrival that turns around keeps operating as the same tail's next
   * scheduled departure. Look that leg up so the info card never shows SHA→SHA.
   */
  private findNextLiveDeparture(ac: InternalAircraft): VariFlightRecord | null {
    const tail = ac.registration.trim().toUpperCase();
    if (!tail) return null;
    const arrRec = ac.scheduleId ? this.liveRecordById.get(ac.scheduleId) : undefined;
    const nowRef = this.currentNowDate();
    const arrMs = arrRec ? parseShanghaiDateMs(arrRec.planTime, nowRef) : null;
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
      const ms = parseShanghaiDateMs(rec.planTime, nowRef);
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
      boardGate: rec.boardGate || gate.boardGate,
      standGate: rec.standGate || gate.id,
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
    const startY = nearFinal
      ? landSpec.touchdownY + (landSpec.startApproachY - landSpec.touchdownY) * 0.45
      : landSpec.startApproachY;
    const startX = runwayCenterAtY(landSpec.runway, startY).x;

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
    ac.landingRunwayIdx = landSpec.runwayIdx;
    ac.hasJetbridge = false;
    ac.jetbridgeExtend = 0;

    this.syncAircraftOverlayState(ac, this.takeoffRunwayNodes());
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
    const picked = this.pickWellSpacedGate(sameTerminal);
    if (picked) return picked;

    const fallbackTerminal = GATES.filter((g) => g.terminal === seed.terminal && !occupied.has(g.id));
    return this.pickWellSpacedGate(fallbackTerminal);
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
      boardGate: gate.boardGate,
      standGate: gate.id,
      isDelayed: (seed.delayMin ?? 0) > 0,
      routeQueue: [],
      targetGate: gate,
      parkedDurationSec: parkedDur,
      elapsedParkedSec: elapsed,
      hasEmittedTouchdown: false,
    };
  }

  private takeoffRunwayNodes(): { lineupId: string; endId: string; heading: number; rwyLabel: string } {
    const rwy = RUNWAYS[1];
    if (this.flow === 'NORTH_36') {
      return {
        lineupId: TAKEOFF_LINEUP_NODES.NORTH_36,
        endId: TAKEOFF_LINEUP_NODES.SOUTH_18,
        heading: runwayHeadingDeg(rwy, 'north'),
        rwyLabel: '36L',
      };
    }
    return {
      lineupId: TAKEOFF_LINEUP_NODES.SOUTH_18,
      endId: TAKEOFF_LINEUP_NODES.NORTH_36,
      heading: runwayHeadingDeg(rwy, 'south'),
      rwyLabel: '18R',
    };
  }

  private landingRunwaySpec(forcedRunwayIdx?: 0 | 1): {
    runway: RunwaySpec;
    runwayIdx: 0 | 1;
    touchdownX: number;
    touchdownY: number;
    startApproachX: number;
    startApproachY: number;
    exitNodeIds: string[];
    heading: number;
    rwyLabel: string;
  } {
    const runwayIdx: 0 | 1 = forcedRunwayIdx ?? (this.singleRunwayMode ? 1 : 0);
    const rwy = RUNWAYS[runwayIdx];
    const isWest = runwayIdx === 1;
    if (this.flow === 'NORTH_36') {
      const td = runwayPointFromEnd(rwy, 'south', 360);
      const app = runwayCenterAtY(rwy, -4400);
      const exits =
        isWest && WEST_RUNWAY_EXIT_NODE_IDS.NORTH_36.length > 0
          ? WEST_RUNWAY_EXIT_NODE_IDS.NORTH_36
          : RUNWAY_EXIT_NODE_IDS.NORTH_36;
      return {
        runway: rwy,
        runwayIdx,
        touchdownX: td.x,
        touchdownY: td.y,
        startApproachX: app.x,
        startApproachY: app.y,
        exitNodeIds: exits,
        heading: runwayHeadingDeg(rwy, 'north'),
        rwyLabel: isWest ? '36L' : '36R',
      };
    }
    const td = runwayPointFromEnd(rwy, 'north', 360);
    const app = runwayCenterAtY(rwy, 4200);
    const exits =
      isWest && WEST_RUNWAY_EXIT_NODE_IDS.SOUTH_18.length > 0
        ? WEST_RUNWAY_EXIT_NODE_IDS.SOUTH_18
        : RUNWAY_EXIT_NODE_IDS.SOUTH_18;
    return {
      runway: rwy,
      runwayIdx,
      touchdownX: td.x,
      touchdownY: td.y,
      startApproachX: app.x,
      startApproachY: app.y,
      exitNodeIds: exits,
      heading: runwayHeadingDeg(rwy, 'south'),
      rwyLabel: isWest ? '18R' : '18L',
    };
  }

  private computeTurnaroundStage(ac: InternalAircraft): string | undefined {
    if (ac.phase !== 'PARKED') return undefined;
    const p = ac.dwellProgress;
    if (p < 0.14) return ac.hasJetbridge ? '廊桥对接' : '客梯车对接';
    if (p < 0.32) return '旅客下机';
    if (p < 0.62) return '加油配餐与行李保障';
    if (p < 0.88) return '旅客登机中';
    return ac.hasJetbridge ? '撤桥准备顶推' : '撤梯准备顶推';
  }

  private syncAircraftOverlayState(
    ac: InternalAircraft,
    tkSpec: { lineupId: string; heading: number },
  ): void {
    ac.turnaroundStage = this.computeTurnaroundStage(ac);
    switch (ac.phase) {
      case 'PARKED':
        ac.plannedRoute = [];
        break;
      case 'TAXI_IN':
      case 'TAXI_OUT':
      case 'HOLD_SHORT':
      case 'LINEUP': {
        const pts: { x: number; y: number }[] = [{ x: ac.x, y: ac.y }];
        for (const node of ac.routeQueue) {
          pts.push({ x: node.x, y: node.y });
        }
        if (pts.length === 1 && (ac.phase === 'HOLD_SHORT' || ac.phase === 'LINEUP')) {
          const lineupNode = TAXI_NODES.get(tkSpec.lineupId);
          if (lineupNode) pts.push({ x: lineupNode.x, y: lineupNode.y });
        }
        ac.plannedRoute = pts;
        break;
      }
      case 'PUSHBACK':
        ac.plannedRoute = ac.pushbackTarget
          ? [
              { x: ac.x, y: ac.y },
              { x: ac.pushbackTarget.x, y: ac.pushbackTarget.y },
            ]
          : [];
        break;
      case 'APPROACH': {
        const acLandSpec = this.landingRunwaySpec(ac.landingRunwayIdx ?? 0);
        ac.plannedRoute = [
          { x: ac.x, y: ac.y },
          { x: acLandSpec.touchdownX, y: acLandSpec.touchdownY },
        ];
        break;
      }
      case 'LANDING_ROLL': {
        const exitNode = ac.assignedExitId ? TAXI_NODES.get(ac.assignedExitId) : undefined;
        if (exitNode) {
          ac.plannedRoute = [
            { x: ac.x, y: ac.y },
            { x: exitNode.x, y: exitNode.y },
          ];
        } else {
          const rad = (ac.heading * Math.PI) / 180;
          ac.plannedRoute = [
            { x: ac.x, y: ac.y },
            { x: ac.x + Math.sin(rad) * 420, y: ac.y + Math.cos(rad) * 420 },
          ];
        }
        break;
      }
      case 'GO_AROUND': {
        const rad = (ac.heading * Math.PI) / 180;
        ac.plannedRoute = [
          { x: ac.x, y: ac.y },
          { x: ac.x + Math.sin(rad) * 1400, y: ac.y + Math.cos(rad) * 1400 },
        ];
        break;
      }
      case 'TAKEOFF':
      case 'CLIMB_OUT': {
        const rad = (tkSpec.heading * Math.PI) / 180;
        ac.plannedRoute = [
          { x: ac.x, y: ac.y },
          { x: ac.x + Math.sin(rad) * 1200, y: ac.y + Math.cos(rad) * 1200 },
        ];
        break;
      }
    }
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
        ac.lastWaypoint = { x: startNode.x, y: startNode.y };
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
      const cPt = runwayCenterAtY(RUNWAYS[1], lineupNode.y);
      ac.x = cPt.x;
      ac.y = lineupNode.y;
      ac.heading = tk.heading;
      ac.speedMs = 18;
      ac.speedKt = 35;
      ac.hasJetbridge = false;
      ac.jetbridgeExtend = 0;
      this.aircraft.push(ac);
    }
    for (const ac of this.aircraft) {
      this.syncAircraftOverlayState(ac, tk);
    }
    this.scheduleCursor = 17;
  }

  private spawnArrival(nearFinal = false, forcedSeed?: ScheduledFlightSeed): InternalAircraft | null {
    // If real VariFlight schedule is active, spawn real upcoming ARR or DEP instead of dummy seed
    if (!forcedSeed && this.liveVariFlightRecords.length > 0) {
      const nowDate = this.currentNowDate();
      const nowMs = nowDate.getTime();
      const activeIds = new Set(this.aircraft.map((a) => a.scheduleId));
      let bestArr: { sid: string; rec: VariFlightRecord; score: number } | null = null;
      for (const [sid, rec] of this.liveRecordById.entries()) {
        if (rec.direction !== 'ARR' || activeIds.has(sid) || rec.flightState.includes('取消')) continue;
        const ms =
          parseShanghaiDateMs(rec.estTime, nowDate) ??
          parseShanghaiDateMs(rec.planTime, nowDate) ??
          nowMs;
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
    const startY = nearFinal
      ? landSpec.touchdownY + (landSpec.startApproachY - landSpec.touchdownY) * 0.45
      : landSpec.startApproachY;
    const startX = runwayCenterAtY(landSpec.runway, startY).x;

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
    ac.landingRunwayIdx = landSpec.runwayIdx;
    ac.hasJetbridge = false;
    ac.jetbridgeExtend = 0;

    this.syncAircraftOverlayState(ac, this.takeoffRunwayNodes());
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

  public getFidsRows(nowDate: Date = this.currentNowDate()): FidsFlightRow[] {
    const activeBySchedule = new Map<string, InternalAircraft>();
    for (const ac of this.aircraft) {
      if (ac.scheduleId) activeBySchedule.set(ac.scheduleId, ac);
    }

    if (this.liveVariFlightRecords.length > 0) {
      const nowMs = nowDate.getTime();
      const rows: { row: FidsFlightRow; sortScore: number }[] = [];

      for (const [sid, rec] of this.liveRecordById.entries()) {
        const airline = findAirlineByIata(rec.airlineIata, rec.airlineName);
        const mapped = mapVariFlightModel(rec.ftype, rec.genericModel, rec.registration);
        const live = activeBySchedule.get(sid);
        const st = variFlightStatusTone(rec.flightState, rec.boardState);

        const planMs = parseShanghaiDateMs(rec.planTime, nowDate) ?? nowMs;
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

  private isOnTakeoffRunway(ac: InternalAircraft, halfWidthM = 46): boolean {
    const pr = projectOntoRunway(RUNWAYS[1], ac);
    return pr.sFromNorth >= -15 && pr.sFromSouth >= -15 && Math.abs(pr.lateral) < halfWidthM;
  }

  private trafficBlockKind(self: InternalAircraft, minGapM: number): 'none' | 'hold_queue' | 'taxi' {
    const rad = (self.heading * Math.PI) / 180;
    const fx = Math.sin(rad);
    const fy = Math.cos(rad);
    const pSelf = this.isOnTakeoffRunway(self, 52) ? 3 : taxiPhasePriority(self.phase);

    for (const other of this.aircraft) {
      if (other.id === self.id) continue;
      if (
        other.phase === 'APPROACH' ||
        other.phase === 'GO_AROUND' ||
        other.phase === 'CLIMB_OUT' ||
        other.phase === 'PARKED'
      ) {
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

      // Emergency close-range merge guard so converging junctions stay >42m apart
      if (dist < 42 && headingDot > 0.25) {
        const oFx = Math.sin(otherRad);
        const oFy = Math.cos(otherRad);
        const otherForwardDot = (-dx * oFx + -dy * oFy) / dist;
        const clearlyBehind = forwardDot > otherForwardDot + 0.05;
        const symmetricTieLose = Math.abs(forwardDot - otherForwardDot) <= 0.05 && self.id > other.id;
        if (forwardDot > 0.18 && (clearlyBehind || symmetricTieLose)) {
          return otherIsRunwayQueue ? 'hold_queue' : 'taxi';
        }
      }

      // Opposite-direction meeting on 22m wide taxiways uses starboard shoulder passing (see stepAlongTaxiQueue)
      if (headingDot < -0.45 && !otherIsRunwayQueue && other.phase !== 'HOLD_SHORT' && other.phase !== 'LINEUP' && other.phase !== 'TAKEOFF' && other.phase !== 'LANDING_ROLL') {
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

  private hasPlaneDeadAhead(self: InternalAircraft, maxDistM: number): boolean {
    const rad = (self.heading * Math.PI) / 180;
    const fx = Math.sin(rad);
    const fy = Math.cos(rad);
    for (const other of this.aircraft) {
      if (other.id === self.id) continue;
      if (
        other.phase === 'APPROACH' ||
        other.phase === 'GO_AROUND' ||
        other.phase === 'CLIMB_OUT' ||
        other.phase === 'PARKED'
      ) {
        continue;
      }
      const dx = other.x - self.x;
      const dy = other.y - self.y;
      const dist = Math.hypot(dx, dy);
      if (dist > maxDistM || dist < 1) continue;
      const forwardDot = (dx * fx + dy * fy) / dist;
      const otherRad = (other.heading * Math.PI) / 180;
      const headingDot = fx * Math.sin(otherRad) + fy * Math.cos(otherRad);
      if (headingDot > 0.68 && forwardDot > 0.8) return true;
    }
    return false;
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
      if (this.hasPlaneDeadAhead(ac, 48)) {
        ac.isInRunwayQueue = true;
        return 0;
      }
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
      if (!this.hasPlaneDeadAhead(ac, 54)) {
        ac.taxiWaitSec = (ac.taxiWaitSec ?? 0) + dt;
        if (ac.taxiWaitSec >= 6) {
          ac.deadlockBypassSec = 3.5;
          ac.taxiWaitSec = 0;
          return Math.min(baseTaxiSpeedMs * 0.85, 8);
        }
      } else {
        // Following same-lane traffic ahead (treat as queue wait if stopped behind a queue)
        ac.isInRunwayQueue = true;
        ac.taxiWaitSec = 0;
      }
      return 0;
    }

    ac.isInRunwayQueue = false;
    ac.taxiWaitSec = 0;
    return Math.min(baseTaxiSpeedMs, distToWaypoint < 50 ? 6.5 : baseTaxiSpeedMs);
  }

  private promoteNextHoldShort(tkSpec: { lineupId: string; heading: number }): void {
    for (const ac of this.aircraft) {
      ac.awaitingTakeoffClearance = false;
    }

    let earliest: InternalAircraft | null = null;
    let earliestCleared: InternalAircraft | null = null;
    for (const ac of this.aircraft) {
      if (ac.phase !== 'HOLD_SHORT') continue;
      if (
        !earliest ||
        (ac.holdShortEnteredSeq ?? Infinity) < (earliest.holdShortEnteredSeq ?? Infinity)
      ) {
        earliest = ac;
      }
      if (
        this.clearedForTakeoffIds.has(ac.id) &&
        (!earliestCleared ||
          (ac.holdShortEnteredSeq ?? Infinity) <
            (earliestCleared.holdShortEnteredSeq ?? Infinity))
      ) {
        earliestCleared = ac;
      }
    }
    if (!earliest) return;

    const target = this.manualAtcMode ? earliestCleared : earliest;
    if (this.manualAtcMode && !target) {
      earliest.awaitingTakeoffClearance = true;
      return;
    }
    if (!target) return;

    if (this.isTakeoffRunwayOccupied('')) return;
    if (
      this.aircraft.some(
        (o) => o.phase === 'TAXI_OUT' && this.isOnTakeoffRunway(o, 56),
      )
    ) {
      return;
    }

    const lineupNode = TAXI_NODES.get(tkSpec.lineupId);
    if (!lineupNode) return;
    this.clearedForTakeoffIds.delete(target.id);
    target.awaitingTakeoffClearance = false;
    target.phase = 'LINEUP';
    target.isInRunwayQueue = false;
    target.taxiWaitSec = 0;
    target.deadlockBypassSec = 0;
    if (
      target.routeQueue.length === 0 ||
      target.routeQueue[target.routeQueue.length - 1].id !== lineupNode.id
    ) {
      target.routeQueue = [lineupNode];
    }
    this.syncAircraftOverlayState(target, tkSpec);
  }

  /**
   * Steer taxiing aircraft smoothly along exact OSM taxiway / Stand-* segments
   * with corner speed reduction, crisp turning rate, and straight-leg centerline damping.
   */
  private stepAlongTaxiQueue(
    ac: InternalAircraft,
    baseTaxiSpeedMs: number,
    dt: number,
    arriveDist = 7.5,
  ): boolean {
    if (ac.routeQueue.length === 0) return true;
    const target = ac.routeQueue[0];
    const dx = target.x - ac.x;
    const dy = target.y - ac.y;
    const dist = Math.hypot(dx, dy);
    const isFinal = ac.routeQueue.length === 1;
    const popDist = isFinal ? Math.min(4.5, arriveDist) : arriveDist;

    let passedSegment = false;
    if (ac.lastWaypoint && dist < 16) {
      const segDx = target.x - ac.lastWaypoint.x;
      const segDy = target.y - ac.lastWaypoint.y;
      if (dx * segDx + dy * segDy <= 0) passedSegment = true;
    }

    if (dist < popDist || passedSegment) {
      ac.lastWaypoint = { x: target.x, y: target.y };
      ac.routeQueue.shift();
      return ac.routeQueue.length === 0;
    }

    // Adjust aim point to starboard shoulder (+5.2m) when meeting an opposing taxi aircraft
    let shoulderRightM = 0;
    const fx = Math.sin((ac.heading * Math.PI) / 180);
    const fy = Math.cos((ac.heading * Math.PI) / 180);
    for (const other of this.aircraft) {
      if (other.id === ac.id) continue;
      if (other.phase !== 'TAXI_IN' && other.phase !== 'TAXI_OUT') continue;
      const odx = other.x - ac.x;
      const ody = other.y - ac.y;
      const od = Math.hypot(odx, ody);
      if (od > 78 || od < 0.5) continue;
      const oRad = (other.heading * Math.PI) / 180;
      const hDot = fx * Math.sin(oRad) + fy * Math.cos(oRad);
      const fDot = (odx * fx + ody * fy) / od;
      if (hDot < -0.4 && fDot > -0.35) {
        shoulderRightM = 8.2;
        break;
      }
    }

    let aimX = target.x;
    let aimY = target.y;
    if (shoulderRightM > 0) {
      const look = Math.min(dist, 16);
      aimX = ac.x + (dx / Math.max(1, dist)) * look + fy * shoulderRightM;
      aimY = ac.y + (dy / Math.max(1, dist)) * look - fx * shoulderRightM;
    }

    const targetHdg = headingToPoint(ac.x, ac.y, aimX, aimY);
    const turnAngle = Math.abs(angleDiff(ac.heading, targetHdg));

    let nextTurnAngle = 0;
    if (dist < 32 && ac.routeQueue.length > 1) {
      const next = ac.routeQueue[1];
      const nextHdg = headingToPoint(target.x, target.y, next.x, next.y);
      nextTurnAngle = Math.abs(angleDiff(targetHdg, nextHdg));
    }
    const peakTurn = Math.max(turnAngle, nextTurnAngle);
    const cornerCap = peakTurn > 42 ? 5.2 : peakTurn > 18 ? 7.8 : baseTaxiSpeedMs;

    const desiredSpeed = this.resolveTaxiDesiredSpeed(
      ac,
      Math.min(baseTaxiSpeedMs, cornerCap),
      dist,
      dt,
    );
    ac.speedMs += (desiredSpeed - ac.speedMs) * Math.min(1, dt * (desiredSpeed === 0 ? 15 : 5));
    ac.speedKt = Math.round(ac.speedMs * 1.9438);
    ac.heading = turnToward(ac.heading, targetHdg, 95, dt);
    ac.x += Math.sin((ac.heading * Math.PI) / 180) * ac.speedMs * dt;
    ac.y += Math.cos((ac.heading * Math.PI) / 180) * ac.speedMs * dt;

    if ((turnAngle < 16 || shoulderRightM > 0) && ac.lastWaypoint && desiredSpeed > 0.5) {
      const sx = target.x - ac.lastWaypoint.x;
      const sy = target.y - ac.lastWaypoint.y;
      const sl = Math.hypot(sx, sy);
      if (sl > 4) {
        const t = Math.max(0, Math.min(1, ((ac.x - ac.lastWaypoint.x) * sx + (ac.y - ac.lastWaypoint.y) * sy) / (sl * sl)));
        const rightX = sy / sl;
        const rightY = -sx / sl;
        const qx = ac.lastWaypoint.x + sx * t + rightX * shoulderRightM;
        const qy = ac.lastWaypoint.y + sy * t + rightY * shoulderRightM;
        const ex = qx - ac.x;
        const ey = qy - ac.y;
        const eLen = Math.hypot(ex, ey);
        if (eLen > 0.05) {
          const blend = Math.min(1, dt * (shoulderRightM > 0 ? 9 : 5));
          ac.x += ex * blend;
          ac.y += ey * blend;
        }
      }
    }
    return false;
  }

  private isTakeoffRunwayOccupied(excludeId: string, forTakeoffRoll = false): boolean {
    if (forTakeoffRoll && this.simElapsedSec - this.lastTakeoffSec < this.getMinTakeoffGapSec()) {
      return true;
    }
    const rwy = RUNWAYS[1];
    const westLandSpec = this.landingRunwaySpec(1);
    for (const other of this.aircraft) {
      if (other.id === excludeId) continue;
      if (other.phase === 'LINEUP') return true;
      if (other.phase === 'TAKEOFF') {
        if (forTakeoffRoll) return true;
        // Real ATC "Line up and wait": allow next departure to enter LINEUP once preceding takeoff is >800m downrange
        const pr = projectOntoRunway(rwy, other);
        const sTraveled = this.flow === 'NORTH_36' ? pr.sFromSouth : pr.sFromNorth;
        if (sTraveled < 800 || other.speedKt < 72) return true;
        continue;
      }
      if (other.phase === 'LANDING_ROLL' && (other.landingRunwayIdx === 1 || this.isOnTakeoffRunway(other, 48))) {
        return true;
      }
      if (other.phase === 'APPROACH' && other.landingRunwayIdx === 1) {
        const distToTd = Math.hypot(westLandSpec.touchdownX - other.x, westLandSpec.touchdownY - other.y);
        if (distToTd < (forTakeoffRoll ? 2200 : 1650)) {
          return true;
        }
      }
      if ((other.phase === 'TAXI_IN' || other.phase === 'TAXI_OUT') && this.isOnTakeoffRunway(other, 46)) {
        return true;
      }
    }
    return false;
  }

  private isWestRunwayBlockedForLanding(excludeId: string): boolean {
    for (const other of this.aircraft) {
      if (other.id === excludeId) continue;
      if (other.phase === 'LINEUP' || other.phase === 'TAKEOFF') return true;
      if (other.phase === 'LANDING_ROLL' && (other.landingRunwayIdx === 1 || this.isOnTakeoffRunway(other, 48))) {
        return true;
      }
      if ((other.phase === 'TAXI_IN' || other.phase === 'TAXI_OUT') && this.isOnTakeoffRunway(other, 48)) {
        return true;
      }
    }
    return false;
  }

  public update(dtSec: number): void {
    const dt = Math.min(dtSec, 0.1);
    this.simElapsedSec += dt;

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
      (a) => a.phase === 'APPROACH' || a.phase === 'LANDING_ROLL' || a.phase === 'GO_AROUND',
    ).length;
    const maxActiveApproaches = this.singleRunwayMode ? 1 : 2;
    if (this.spawnCooldown <= 0 && activeApproaches < maxActiveApproaches && this.aircraft.length < 20) {
      this.spawnArrival(false);
      this.spawnCooldown = (14 + Math.random() * 10) * this.getApproachSpawnScale();
    }

    const tkSpec = this.takeoffRunwayNodes();

    for (let i = this.aircraft.length - 1; i >= 0; i--) {
      const ac = this.aircraft[i];
      const spec = AIRCRAFT_SPECS[ac.model];
      let removed = false;

      switch (ac.phase) {
        case 'APPROACH': {
          const acLandSpec = this.landingRunwaySpec(ac.landingRunwayIdx ?? 0);
          const dx = acLandSpec.touchdownX - ac.x;
          const dy = acLandSpec.touchdownY - ac.y;
          const dist = Math.hypot(dx, dy);

          // Single-runway mutual exclusion guard before touchdown
          if (
            acLandSpec.runwayIdx === 1 &&
            dist >= 320 &&
            dist <= 720 &&
            this.isWestRunwayBlockedForLanding(ac.id)
          ) {
            this.enterGoAround(ac, '单跑道净空未满足，指令复飞');
            break;
          }

          // Storm weather automatic windshear go-around (at most once per aircraft)
          if (
            dist >= 350 &&
            dist <= 650 &&
            this.weatherCondition === 'STORM' &&
            !ac.hasEvaluatedStormGoAround &&
            (ac.goAroundCount ?? 0) === 0
          ) {
            ac.hasEvaluatedStormGoAround = true;
            if (Math.random() < 0.28) {
              this.enterGoAround(ac, '雷雨风切变自动复飞');
              break;
            }
          }

          const lookY =
            this.flow === 'NORTH_36'
              ? Math.min(acLandSpec.touchdownY, ac.y + 320)
              : Math.max(acLandSpec.touchdownY, ac.y - 320);
          const aimPt = runwayCenterAtY(acLandSpec.runway, lookY);
          const targetHdg =
            dist < 450 ? acLandSpec.heading : headingToPoint(ac.x, ac.y, aimPt.x, aimPt.y);
          ac.heading = turnToward(ac.heading, targetHdg, 35, dt);
          ac.speedMs = spec.approachSpeedMs * (dist < 400 ? 0.88 : 1);
          ac.speedKt = Math.round(ac.speedMs * 1.9438);
          ac.altitudeFt = Math.max(0, Math.round(dist * 0.22));
          ac.x += Math.sin((ac.heading * Math.PI) / 180) * ac.speedMs * dt;
          ac.y += Math.cos((ac.heading * Math.PI) / 180) * ac.speedMs * dt;

          // Extended centerline localizer tracking
          const clPt = runwayCenterAtY(acLandSpec.runway, ac.y);
          ac.x += (clPt.x - ac.x) * Math.min(1, dt * 6);

          const passedTd =
            this.flow === 'NORTH_36'
              ? ac.y >= acLandSpec.touchdownY
              : ac.y <= acLandSpec.touchdownY;
          if (dist < 28 || passedTd) {
            ac.phase = 'LANDING_ROLL';
            ac.altitudeFt = 0;
            ac.heading = acLandSpec.heading;
            ac.x = runwayCenterAtY(acLandSpec.runway, ac.y).x;
            ac.assignedExitId = undefined;
            if (!ac.hasEmittedTouchdown) {
              ac.hasEmittedTouchdown = true;
              this.emitTouchdownSmoke(ac.x, ac.y);
              this.onTouchdownCallback?.(ac);
            }
          }
          break;
        }

        case 'GO_AROUND': {
          const acLandSpec = this.landingRunwaySpec(ac.landingRunwayIdx ?? 0);
          ac.speedMs = Math.min(108, ac.speedMs + 5.5 * dt);
          ac.speedKt = Math.round(ac.speedMs * 1.9438);
          ac.altitudeFt = Math.min(2800, ac.altitudeFt + 380 * dt);
          ac.heading = turnToward(ac.heading, acLandSpec.heading, 40, dt);
          ac.x += Math.sin((ac.heading * Math.PI) / 180) * ac.speedMs * dt;
          ac.y += Math.cos((ac.heading * Math.PI) / 180) * ac.speedMs * dt;
          const cl = runwayCenterAtY(acLandSpec.runway, ac.y);
          ac.x += (cl.x - ac.x) * Math.min(1, dt * 4);

          if (Math.abs(ac.y) > 4500 || Math.abs(ac.x) > 4200) {
            const retryLandSpec = this.landingRunwaySpec();
            const startY = retryLandSpec.startApproachY;
            const startX = runwayCenterAtY(retryLandSpec.runway, startY).x;
            const distToTd = Math.hypot(
              retryLandSpec.touchdownX - startX,
              retryLandSpec.touchdownY - startY,
            );
            ac.phase = 'APPROACH';
            ac.landingRunwayIdx = retryLandSpec.runwayIdx;
            ac.runwayId = retryLandSpec.rwyLabel;
            ac.x = startX;
            ac.y = startY;
            ac.heading = headingToPoint(
              startX,
              startY,
              retryLandSpec.touchdownX,
              retryLandSpec.touchdownY,
            );
            ac.altitudeFt = Math.round(distToTd * 0.22);
            ac.speedMs = spec.approachSpeedMs;
            ac.speedKt = Math.round(spec.approachSpeedMs * 1.9438);
            ac.hasEmittedTouchdown = false;
            ac.hasEvaluatedStormGoAround = true;
            this.pushLog(
              ac.isC919Special ? 'C919' : 'LAND',
              ac.id,
              `${ac.flightNumber} 复飞后重新建立五边进近 ${retryLandSpec.rwyLabel}`,
              `第 ${ac.goAroundCount ?? 1} 次复飞重进近 · 目标停机位 ${ac.terminal}-${ac.gateId}`,
            );
          }
          break;
        }

        case 'LANDING_ROLL': {
          const acLandSpec = this.landingRunwaySpec(ac.landingRunwayIdx ?? 0);
          ac.speedMs = Math.max(13, ac.speedMs - 4.0 * dt);
          ac.speedKt = Math.round(ac.speedMs * 1.9438);
          ac.heading = acLandSpec.heading;
          ac.x += Math.sin((ac.heading * Math.PI) / 180) * ac.speedMs * dt;
          ac.y += Math.cos((ac.heading * Math.PI) / 180) * ac.speedMs * dt;
          ac.x = runwayCenterAtY(acLandSpec.runway, ac.y).x;

          const passedMid = this.flow === 'NORTH_36' ? ac.y > -200 : ac.y < 200;
          if (!ac.assignedExitId && (passedMid || ac.speedMs < 32)) {
            const aheadExits: { id: string; deltaS: number; estTaxilen: number }[] = [];
            for (const eid of acLandSpec.exitNodeIds) {
              const en = TAXI_NODES.get(eid);
              if (!en) continue;
              const deltaS = this.flow === 'NORTH_36' ? en.y - ac.y : ac.y - en.y;
              if (deltaS < 180 || deltaS > 2500) continue;
              const estTaxilen = Math.hypot(
                ac.targetGate.x - en.x,
                ac.targetGate.y - en.y,
              );
              aheadExits.push({ id: eid, deltaS, estTaxilen });
            }
            const rapidPool = aheadExits.filter((e) => e.deltaS >= 220 && e.deltaS <= 1650);
            const pool = rapidPool.length > 0 ? rapidPool : aheadExits;
            pool.sort((a, b) => a.deltaS * 0.45 + a.estTaxilen - (b.deltaS * 0.45 + b.estTaxilen));
            for (const cand of pool.slice(0, 4)) {
              if (findTaxiPath(cand.id, ac.targetGate.nodeId, true).length >= 2) {
                ac.assignedExitId = cand.id;
                break;
              }
            }
          }

          const chosenExit = ac.assignedExitId ? TAXI_NODES.get(ac.assignedExitId) : undefined;
          const reachedExit = chosenExit
            ? this.flow === 'NORTH_36'
              ? ac.y >= chosenExit.y - 12
              : ac.y <= chosenExit.y + 12
            : this.flow === 'NORTH_36'
              ? ac.y > 1400
              : ac.y < -1500;

          if (reachedExit) {
            const exitId =
              chosenExit?.id ?? acLandSpec.exitNodeIds[acLandSpec.exitNodeIds.length - 1];
            const exitNode = TAXI_NODES.get(exitId);
            const path = findTaxiPath(exitId, ac.targetGate.nodeId, true);
            ac.routeQueue = path.length > 1 ? path.slice(1) : path;
            ac.lastWaypoint = exitNode ? { x: exitNode.x, y: exitNode.y } : { x: ac.x, y: ac.y };
            ac.assignedExitId = undefined;
            ac.phase = 'TAXI_IN';
          }
          break;
        }

        case 'TAXI_IN': {
          const arrived = this.stepAlongTaxiQueue(ac, spec.taxiSpeedMs, dt, 6.5);
          if (arrived) {
            ac.phase = 'PARKED';
            ac.x = ac.targetGate.x;
            ac.y = ac.targetGate.y;
            ac.heading = ac.targetGate.parkedHeading;
            ac.speedMs = 0;
            ac.speedKt = 0;
            ac.taxiWaitSec = 0;
            ac.deadlockBypassSec = 0;
            ac.lastWaypoint = undefined;
            ac.hasJetbridge = !ac.targetGate.isRemote;
            ac.jetbridgeExtend = 0;
            ac.elapsedParkedSec = 0;
            ac.dwellProgress = 0;
            this.pushLog(
              ac.isC919Special ? 'C919' : 'TAXI',
              ac.id,
              `${ac.flightNumber} 滑入 ${ac.terminal}-${ac.gateId}${ac.targetGate.boardGate ? ` (${ac.targetGate.boardGate}口)` : ''} ${ac.hasJetbridge ? '廊桥对接' : '远机位'}`,
              `旅客下机 · 地面勤务保障中`,
            );
          }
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
            const pushPath = ac.pushbackTarget
              ? findTaxiPath(ac.pushbackTarget.id, tkSpec.lineupId, true)
              : [];
            ac.pushbackNextHeading =
              pushPath.length > 1
                ? headingToPoint(pushPath[0].x, pushPath[0].y, pushPath[1].x, pushPath[1].y)
                : this.flow === 'NORTH_36'
                  ? 0
                  : 180;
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
          // Hold pushback momentarily if another moving ground aircraft is directly behind pushNode
          const pushBlocked = this.aircraft.some((other) => {
            if (other.id === ac.id) return false;
            if (
              other.phase === 'PARKED' ||
              other.phase === 'APPROACH' ||
              other.phase === 'GO_AROUND' ||
              other.phase === 'CLIMB_OUT'
            ) {
              return false;
            }
            const dPush = Math.hypot(other.x - pushNode.x, other.y - pushNode.y);
            const dSelf = Math.hypot(other.x - ac.x, other.y - ac.y);
            return dPush < 42 || dSelf < 36;
          });
          if (pushBlocked) {
            ac.speedMs = 0;
            ac.speedKt = 0;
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

          const desiredHeading =
            ac.pushbackNextHeading ?? (this.flow === 'NORTH_36' ? 0 : 180);
          ac.heading = turnToward(ac.heading, desiredHeading, 42, dt);

          if (dist < 4.5) {
            const path = findTaxiPath(pushNode.id, tkSpec.lineupId, true);
            ac.x = pushNode.x;
            ac.y = pushNode.y;
            ac.lastWaypoint = { x: pushNode.x, y: pushNode.y };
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

          const lineupNode = TAXI_NODES.get(tkSpec.lineupId);
          const prRwy1 = projectOntoRunway(RUNWAYS[1], ac);
          const mustHoldForAtc = this.manualAtcMode && !this.clearedForTakeoffIds.has(ac.id);
          const hasHoldOrRunwayTraffic =
            mustHoldForAtc ||
            this.isTakeoffRunwayOccupied(ac.id) ||
            this.aircraft.some(
              (o) =>
                o.id !== ac.id &&
                lineupNode !== undefined &&
                ((o.phase === 'HOLD_SHORT' &&
                  Math.hypot(o.x - lineupNode.x, o.y - lineupNode.y) < 120) ||
                  (o.phase === 'TAXI_OUT' &&
                    Math.abs(projectOntoRunway(RUNWAYS[1], o).lateral) < 56 &&
                    Math.abs(o.y - lineupNode.y) < 120)),
            );
          if (
            ac.routeQueue.length <= 5 &&
            lineupNode &&
            Math.abs(prRwy1.lateral) >= 56 &&
            Math.abs(prRwy1.lateral) < 92 &&
            Math.abs(ac.y - lineupNode.y) < 160 &&
            hasHoldOrRunwayTraffic
          ) {
            ac.phase = 'HOLD_SHORT';
            ac.holdShortEnteredSeq = ++this.holdSeq;
            ac.isInRunwayQueue = true;
            ac.speedMs = 0;
            ac.speedKt = 0;
            ac.taxiWaitSec = 0;
            ac.deadlockBypassSec = 0;
            break;
          }

          const reachedLineup = this.stepAlongTaxiQueue(ac, spec.taxiSpeedMs, dt, 7.5);
          if (reachedLineup && lineupNode) {
            if (mustHoldForAtc) {
              ac.phase = 'HOLD_SHORT';
              ac.holdShortEnteredSeq = ++this.holdSeq;
              ac.isInRunwayQueue = true;
              ac.speedMs = 0;
              ac.speedKt = 0;
              ac.routeQueue = [lineupNode];
            } else {
              // Once already at threshold lineup node, complete LINEUP rather than parking HOLD_SHORT on the runway
              ac.phase = 'LINEUP';
              ac.isInRunwayQueue = false;
              ac.taxiWaitSec = 0;
              ac.deadlockBypassSec = 0;
              ac.routeQueue = [lineupNode];
            }
          }
          break;
        }

        case 'HOLD_SHORT': {
          ac.speedMs = 0;
          ac.speedKt = 0;
          ac.isInRunwayQueue = true;
          break;
        }

        case 'LINEUP': {
          if (ac.routeQueue.length > 1) {
            this.stepAlongTaxiQueue(ac, 9.5, dt, 6.5);
            break;
          }
          const lineupNode = ac.routeQueue[0] ?? TAXI_NODES.get(tkSpec.lineupId)!;
          const dx = lineupNode.x - ac.x;
          const dy = lineupNode.y - ac.y;
          const dist = Math.hypot(dx, dy);
          if (dist > 5) {
            ac.speedMs = 9.5;
            ac.speedKt = 18;
            const hdg = headingToPoint(ac.x, ac.y, lineupNode.x, lineupNode.y);
            ac.heading = turnToward(ac.heading, hdg, 120, dt);
            ac.x += Math.sin((ac.heading * Math.PI) / 180) * ac.speedMs * dt;
            ac.y += Math.cos((ac.heading * Math.PI) / 180) * ac.speedMs * dt;
          } else {
            ac.speedMs = Math.max(0, ac.speedMs - 6 * dt);
            ac.speedKt = Math.round(ac.speedMs * 1.9438);
            const cPt = runwayCenterAtY(RUNWAYS[1], ac.y);
            ac.x += (cPt.x - ac.x) * Math.min(1, dt * 10);
            ac.heading = turnToward(ac.heading, tkSpec.heading, 120, dt);
            const latErr = Math.abs(projectOntoRunway(RUNWAYS[1], ac).lateral);
            if (
              Math.abs(angleDiff(ac.heading, tkSpec.heading)) < 1.0 &&
              latErr < 0.8 &&
              !this.isTakeoffRunwayOccupied(ac.id, true)
            ) {
              ac.x = cPt.x;
              ac.heading = tkSpec.heading;
              ac.lastWaypoint = undefined;
              ac.routeQueue = [];
              ac.awaitingTakeoffClearance = false;
              this.clearedForTakeoffIds.delete(ac.id);
              this.lastTakeoffSec = this.simElapsedSec;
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
          ac.heading = tkSpec.heading;
          ac.x += Math.sin((ac.heading * Math.PI) / 180) * ac.speedMs * dt;
          ac.y += Math.cos((ac.heading * Math.PI) / 180) * ac.speedMs * dt;
          ac.x = runwayCenterAtY(RUNWAYS[1], ac.y).x;

          if (ac.speedMs >= spec.rotateSpeedMs) {
            ac.phase = 'CLIMB_OUT';
          }
          break;
        }

        case 'CLIMB_OUT': {
          ac.speedMs = Math.min(115, ac.speedMs + 2.5 * dt);
          ac.speedKt = Math.round(ac.speedMs * 1.9438);
          ac.altitudeFt += 42 * dt * 10;
          ac.heading = tkSpec.heading;
          ac.x += Math.sin((ac.heading * Math.PI) / 180) * ac.speedMs * dt;
          ac.y += Math.cos((ac.heading * Math.PI) / 180) * ac.speedMs * dt;
          const cl = runwayCenterAtY(RUNWAYS[1], ac.y);
          ac.x += (cl.x - ac.x) * Math.min(1, dt * 6);

          if (Math.abs(ac.y) > 4600 || Math.abs(ac.x) > 4200) {
            this.clearedForTakeoffIds.delete(ac.id);
            this.aircraft.splice(i, 1);
            removed = true;
          }
          break;
        }
      }

      if (!removed) {
        this.syncAircraftOverlayState(ac, tkSpec);
      }
    }

    this.promoteNextHoldShort(tkSpec);
  }
}
