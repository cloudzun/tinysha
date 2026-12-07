import { formatMinHHMM, getShanghaiMinutesOfDay, type AohTrainLite } from './hsrTrains';
import type { MetroDirectionDeparture, MetroStationKey } from './metroSchedule';
import type { AircraftState } from './provider';
import type { FidsFlightRow } from './schedule';
import type { HsrTrain } from '../sim/transitSim';
import {
  METRO_STATIONS,
  TRANSFER_CORRIDORS,
  type Point2D,
} from '../world/hongqiaoMap';

export interface TransferSuggestion {
  kind: 'flight' | 'hsr' | 'metro';
  id: string;
  code: string;
  title: string;
  detail: string;
  tag: string;
  color: string;
  fidsRow?: FidsFlightRow;
  trainCode?: string;
  lineId?: string;
  walkMin: number;
  securityMin: number;
  bufferMin: number;
  riskLevel: 'GREEN' | 'AMBER' | 'ROSE';
  riskLabel: string;
  corridorPoints: { x: number; y: number }[];
  routeSummary: string;
}

const HSR_HALL_PT: Point2D = { x: -1690, y: -225 };
const T2_HALL_PT: Point2D = { x: -960, y: -220 };
const T1_HALL_PT: Point2D = { x: 835, y: -230 };
const FBO_HALL_PT: Point2D = { x: -720, y: -1320 };
const GTC_MID_PT: Point2D = { x: -1188, y: -223 };
const HSR_EAST_PT: Point2D = { x: -1520, y: -225 };

const METRO_AOH_PT: Point2D =
  METRO_STATIONS.find((s) => s.stationKey === '虹桥火车站')?.pos ?? { x: -1700, y: -225 };
const METRO_T2_PT: Point2D =
  METRO_STATIONS.find((s) => s.stationKey === '虹桥2号航站楼')?.pos ?? { x: -1240, y: -225 };
const METRO_T1_PT: Point2D =
  METRO_STATIONS.find((s) => s.stationKey === '虹桥1号航站楼')?.pos ?? { x: 854, y: -241 };

const HSR_T2_B1_PTS: Point2D[] =
  TRANSFER_CORRIDORS.find((c) => c.id === 'hsr-t2-b1')?.points ?? [
    METRO_AOH_PT,
    HSR_EAST_PT,
    GTC_MID_PT,
    { x: -995, y: -225 },
  ];

const T2_T1_LINK_PTS: Point2D[] =
  TRANSFER_CORRIDORS.find((c) => c.id === 't2-t1-link')?.points ?? [
    { x: -995, y: -225 },
    { x: -580, y: -305 },
    { x: -200, y: -360 },
    { x: 420, y: -345 },
    METRO_T1_PT,
  ];

const AIRPORT_LINK_PTS: Point2D[] =
  TRANSFER_CORRIDORS.find((c) => c.id === 'airport-link-pvg')?.points ?? [
    { x: -1240, y: -277 },
    { x: -1150, y: -820 },
    { x: -840, y: -1520 },
  ];

function cloneCleanPath(pts: Point2D[]): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  for (const p of pts) {
    const prev = out[out.length - 1];
    if (prev && Math.hypot(p.x - prev.x, p.y - prev.y) < 1) continue;
    out.push({ x: p.x, y: p.y });
  }
  return out;
}

function classifyTransferRisk(
  bufferMin: number,
  walkMin: number,
  securityMin: number,
  isMetro = false,
): { riskLevel: 'GREEN' | 'AMBER' | 'ROSE'; riskLabel: string } {
  const margin = bufferMin - (walkMin + securityMin);
  if (isMetro) {
    if (margin >= 4) return { riskLevel: 'GREEN', riskLabel: '充裕' };
    if (margin >= 0) return { riskLevel: 'AMBER', riskLabel: '紧凑' };
    return { riskLevel: 'ROSE', riskLabel: '紧张' };
  }
  if (margin >= 15) return { riskLevel: 'GREEN', riskLabel: '充裕' };
  if (margin >= 3) return { riskLevel: 'AMBER', riskLabel: '紧凑' };
  return { riskLevel: 'ROSE', riskLabel: '紧张' };
}

function hsrToTerminalPlan(terminal: 'T1' | 'T2' | 'FBO'): {
  walkMin: number;
  securityMin: number;
  corridorPoints: { x: number; y: number }[];
  routeSummary: string;
} {
  if (terminal === 'T1') {
    return {
      walkMin: 22,
      securityMin: 35,
      corridorPoints: cloneCleanPath([HSR_HALL_PT, ...HSR_T2_B1_PTS, ...T2_T1_LINK_PTS, T1_HALL_PT]),
      routeSummary: '虹桥站 B1 换乘大厅 → 地铁 10 号线（2 站）→ T1 航站楼出发层',
    };
  }
  if (terminal === 'FBO') {
    return {
      walkMin: 18,
      securityMin: 20,
      corridorPoints: cloneCleanPath([
        HSR_HALL_PT,
        METRO_AOH_PT,
        HSR_EAST_PT,
        GTC_MID_PT,
        { x: -1150, y: -820 },
        FBO_HALL_PT,
      ]),
      routeSummary: '虹桥站东厅 → 东交通中心地面摆渡 → 虹桥公务机基地 FBO',
    };
  }
  return {
    walkMin: 12,
    securityMin: 35,
    corridorPoints: cloneCleanPath([HSR_HALL_PT, ...HSR_T2_B1_PTS, T2_HALL_PT]),
    routeSummary: '虹桥站到达层 → B1 东交通中心自动步道连廊 → T2 航站楼出发层',
  };
}

function terminalToHsrPlan(terminal: 'T1' | 'T2' | 'FBO'): {
  walkMin: number;
  securityMin: number;
  corridorPoints: { x: number; y: number }[];
  routeSummary: string;
} {
  if (terminal === 'T1') {
    return {
      walkMin: 22,
      securityMin: 15,
      corridorPoints: cloneCleanPath([
        T1_HALL_PT,
        ...[...T2_T1_LINK_PTS].reverse(),
        ...[...HSR_T2_B1_PTS].reverse(),
        HSR_HALL_PT,
      ]),
      routeSummary: 'T1 到达层 → 地铁 10 号线（2 站）→ 虹桥火车站 B1 换乘大厅',
    };
  }
  if (terminal === 'FBO') {
    return {
      walkMin: 18,
      securityMin: 15,
      corridorPoints: cloneCleanPath([
        FBO_HALL_PT,
        { x: -1150, y: -820 },
        GTC_MID_PT,
        HSR_EAST_PT,
        METRO_AOH_PT,
        HSR_HALL_PT,
      ]),
      routeSummary: '公务机基地 FBO → 地面摆渡 → 东交通中心连廊 → 虹桥站 B1 换乘大厅',
    };
  }
  return {
    walkMin: 12,
    securityMin: 15,
    corridorPoints: cloneCleanPath([T2_HALL_PT, ...[...HSR_T2_B1_PTS].reverse(), HSR_HALL_PT]),
    routeSummary: 'T2 到达层 → 东交通中心连廊 → 虹桥站 B1 换乘大厅',
  };
}

function parseClockMinutes(hhmm: string | undefined): number | null {
  if (!hhmm || !/^\d{2}:\d{2}/.test(hhmm)) return null;
  const [hh, mm] = hhmm.slice(0, 5).split(':').map(Number);
  if (!Number.isFinite(hh) || !Number.isFinite(mm)) return null;
  return hh * 60 + mm;
}

function forwardDiffMinutes(fromMin: number, toMin: number): number {
  let diff = toMin - fromMin;
  if (diff < -180) diff += 1440;
  return diff;
}

function computeMetroBufferMin(
  nextMin: number | null,
  walkMin: number,
  securityMin: number,
  headwayMin: number,
): number {
  const req = walkMin + securityMin;
  let b = nextMin ?? headwayMin;
  while (b < req + 2) {
    b += headwayMin;
  }
  return b;
}

function buildMetroTransfers(
  metroBoard: MetroDirectionDeparture[],
  station: MetroStationKey,
  originTerminal?: 'T1' | 'T2' | 'FBO',
): TransferSuggestion[] {
  const suggestions: TransferSuggestion[] = [];

  const linkRow =
    metroBoard.find((m) => m.lineId === 'airport-link' && m.operating && m.terminus.includes('浦东')) ??
    metroBoard.find((m) => m.lineId === 'airport-link' && m.operating);
  if (linkRow) {
    const isFromHsr = station === '虹桥火车站';
    const isFromT1 = originTerminal === 'T1' || station === '虹桥1号航站楼';
    const isFromFbo = originTerminal === 'FBO';
    const walkMin = isFromT1 ? 18 : isFromFbo ? 14 : isFromHsr ? 8 : 6;
    const securityMin = 3;
    const bufferMin = computeMetroBufferMin(linkRow.nextMin, walkMin, securityMin, 15);
    const risk = classifyTransferRisk(bufferMin, walkMin, securityMin, true);
    const corridorPoints = isFromHsr
      ? cloneCleanPath([HSR_HALL_PT, METRO_AOH_PT, HSR_EAST_PT, ...AIRPORT_LINK_PTS])
      : isFromT1
        ? cloneCleanPath([T1_HALL_PT, ...[...T2_T1_LINK_PTS].reverse(), GTC_MID_PT, ...AIRPORT_LINK_PTS])
        : isFromFbo
          ? cloneCleanPath([FBO_HALL_PT, { x: -1150, y: -820 }, ...AIRPORT_LINK_PTS])
          : cloneCleanPath([T2_HALL_PT, GTC_MID_PT, ...AIRPORT_LINK_PTS]);
    const routeSummary = isFromHsr
      ? '虹桥站到达层 → B1 东交通中心连廊 → 市域机场线虹桥2号航站楼站'
      : isFromT1
        ? 'T1 到达层 → 地铁 10 号线至 T2 → 市域机场线站厅（往浦东）'
        : isFromFbo
          ? '公务机基地 FBO → 地面摆渡 → 市域机场线虹桥2号航站楼站'
          : 'T2 到达层 → 东交通中心 B1 → 市域机场线虹桥2号航站楼站';

    suggestions.push({
      kind: 'metro',
      id: `tf-metro-${linkRow.lineId}-${linkRow.station}`,
      code: '市域机场线',
      title: `往${linkRow.terminus}`,
      detail: linkRow.nextMin !== null ? `约 ${linkRow.nextMin} 分发车 · 40分钟直达浦东` : '40分钟直达浦东 T1/T2',
      tag: '40分到浦东',
      color: linkRow.color,
      lineId: linkRow.lineId,
      walkMin,
      securityMin,
      bufferMin,
      riskLevel: risk.riskLevel,
      riskLabel: risk.riskLabel,
      corridorPoints,
      routeSummary,
    });
  }

  const cityMetro = metroBoard.find(
    (m) =>
      m.station === station &&
      (m.lineId === 'line2' || m.lineId === 'line10') &&
      m.operating,
  );
  if (cityMetro) {
    const isFromHsr = station === '虹桥火车站';
    const isFromT1 = originTerminal === 'T1' || station === '虹桥1号航站楼';
    const isFromFbo = originTerminal === 'FBO';
    const walkMin = isFromFbo ? 12 : isFromHsr ? 5 : isFromT1 ? 5 : 6;
    const securityMin = 3;
    const bufferMin = computeMetroBufferMin(cityMetro.nextMin, walkMin, securityMin, 5);
    const risk = classifyTransferRisk(bufferMin, walkMin, securityMin, true);
    const corridorPoints = isFromHsr
      ? cloneCleanPath([HSR_HALL_PT, METRO_AOH_PT])
      : isFromT1
        ? cloneCleanPath([T1_HALL_PT, METRO_T1_PT])
        : isFromFbo
          ? cloneCleanPath([FBO_HALL_PT, { x: -1150, y: -820 }, GTC_MID_PT, METRO_T2_PT])
          : cloneCleanPath([T2_HALL_PT, GTC_MID_PT, METRO_T2_PT]);
    const routeSummary = isFromHsr
      ? `虹桥站 B1 换乘大厅 → ${cityMetro.lineName}虹桥火车站站厅`
      : isFromT1
        ? `T1 到达层 → B1 地下通道 → ${cityMetro.lineName}虹桥1号航站楼站`
        : isFromFbo
          ? `公务机基地 FBO → 地面摆渡 → 东交通中心 → ${cityMetro.lineName}虹桥2号航站楼站`
          : `T2 到达层 → 东交通中心 B1 → ${cityMetro.lineName}虹桥2号航站楼站`;

    suggestions.push({
      kind: 'metro',
      id: `tf-metro-${cityMetro.lineId}-${cityMetro.station}`,
      code: cityMetro.lineName,
      title: `${cityMetro.station} · 往${cityMetro.terminus}`,
      detail:
        cityMetro.nextMin !== null
          ? `下一班 ${cityMetro.nextMin === 0 ? '即将进站' : `${cityMetro.nextMin} 分钟`}`
          : cityMetro.statusZh,
      tag: '地铁衔接',
      color: cityMetro.color,
      lineId: cityMetro.lineId,
      walkMin,
      securityMin,
      bufferMin,
      riskLevel: risk.riskLevel,
      riskLabel: risk.riskLabel,
      corridorPoints,
      routeSummary,
    });
  }

  return suggestions;
}

export function findTransfersForHsr(
  train: HsrTrain,
  fidsRows: FidsFlightRow[],
  metroBoard: MetroDirectionDeparture[],
  nowDate: Date = new Date(),
): TransferSuggestion[] {
  const refMin =
    parseClockMinutes(train.schedTimeStr) ?? getShanghaiMinutesOfDay(nowDate);
  const flightMatches: { diff: number; item: TransferSuggestion }[] = [];

  for (const row of fidsRows) {
    if (row.direction !== 'DEP') continue;
    if (row.statusZh.includes('取消') || row.statusZh.includes('已起飞')) continue;
    const depMin =
      parseClockMinutes(row.estTimeStr) ?? parseClockMinutes(row.schedTimeStr);
    if (depMin === null) continue;
    const diff = forwardDiffMinutes(refMin, depMin);
    if (diff < 45 || diff > 160) continue;

    const plan = hsrToTerminalPlan(row.terminal);
    const risk = classifyTransferRisk(diff, plan.walkMin, plan.securityMin, false);

    flightMatches.push({
      diff,
      item: {
        kind: 'flight',
        id: `tf-flt-${row.scheduleId}`,
        code: row.flightNumber,
        title: `飞往 ${row.counterpartCity} (${row.counterpartIata})`,
        detail: `${row.terminal} · ${row.estTimeStr || row.schedTimeStr} 起飞 · 预留 ${diff} 分`,
        tag: row.terminal,
        color: row.terminal === 'T2' ? '#38BDF8' : row.terminal === 'T1' ? '#6366F1' : '#F59E0B',
        fidsRow: row,
        walkMin: plan.walkMin,
        securityMin: plan.securityMin,
        bufferMin: diff,
        riskLevel: risk.riskLevel,
        riskLabel: risk.riskLabel,
        corridorPoints: plan.corridorPoints,
        routeSummary: plan.routeSummary,
      },
    });
  }

  flightMatches.sort((a, b) => a.diff - b.diff);
  const pickedFlights = flightMatches.slice(0, 2).map((x) => x.item);
  const pickedMetro = buildMetroTransfers(metroBoard, '虹桥火车站');
  return [...pickedFlights, ...pickedMetro];
}

export function findTransfersForAircraft(
  ac: AircraftState,
  hsrCatalog: AohTrainLite[],
  metroBoard: MetroDirectionDeparture[],
  nowDate: Date = new Date(),
): TransferSuggestion[] {
  const refMin = getShanghaiMinutesOfDay(nowDate);
  const hsrMatches: { diff: number; item: TransferSuggestion }[] = [];
  const plan = terminalToHsrPlan(ac.terminal);

  for (const rec of hsrCatalog) {
    if (rec.role !== 'ORIGINATING' && rec.role !== 'THROUGH') continue;
    const depMin = rec.aohDepartMin;
    if (depMin === null) continue;
    const diff = forwardDiffMinutes(refMin, depMin);
    if (diff < 35 || diff > 140) continue;

    const risk = classifyTransferRisk(diff, plan.walkMin, plan.securityMin, false);

    hsrMatches.push({
      diff,
      item: {
        kind: 'hsr',
        id: `tf-hsr-${rec.trainCode}`,
        code: rec.trainCode,
        title: `往 ${rec.endStation}`,
        detail: `${formatMinHHMM(depMin)} 发车 · ${rec.track}站台 · 预留 ${diff} 分`,
        tag: `${rec.carCount}编`,
        color: '#EF4444',
        trainCode: rec.trainCode,
        walkMin: plan.walkMin,
        securityMin: plan.securityMin,
        bufferMin: diff,
        riskLevel: risk.riskLevel,
        riskLabel: risk.riskLabel,
        corridorPoints: plan.corridorPoints,
        routeSummary: plan.routeSummary,
      },
    });
  }

  hsrMatches.sort((a, b) => a.diff - b.diff);
  const pickedHsr = hsrMatches.slice(0, 2).map((x) => x.item);
  const station: MetroStationKey =
    ac.terminal === 'T1' ? '虹桥1号航站楼' : '虹桥2号航站楼';
  const pickedMetro = buildMetroTransfers(metroBoard, station, ac.terminal);
  return [...pickedHsr, ...pickedMetro];
}
