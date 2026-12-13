/** Compact stop entry: [stationName, arriveHHMM, departHHMM] ("----" for start arrive / end depart). */
export type AohStopTuple = [string, string, string];

export interface AohTrainLite {
  trainCode: string;
  trainClass: string;
  startStation: string;
  endStation: string;
  role: 'ORIGINATING' | 'TERMINATING' | 'THROUGH';
  aohArriveMin: number | null;
  aohDepartMin: number | null;
  yard: 'HIGH_SPEED' | 'COMPREHENSIVE';
  track: number;
  gate: string;
  emuModel: string;
  carCount: 8 | 16;
  emuNos: string[];
  prevStation?: string;
  nextStation?: string;
  stops?: AohStopTuple[];
}

export interface AohTimetableSnapshot {
  date: string;
  stationCode: string;
  stationName: string;
  totalCount: number;
  trains: AohTrainLite[];
}

export interface HsrLiverySpec {
  label: string;
  body: string;
  roofTrim: string;
  stripe: string;
  secondaryStripe: string;
  nose: string;
  windowTrim: string;
  hasDoubleNoseCoupler: boolean;
}

export function resolveHsrLivery(
  emuModel: string,
  emuNos: string[] = [],
  fallbackModel: 'CR400AF' | 'CR400BF' = 'CR400BF',
): HsrLiverySpec {
  const sample = (emuNos[0] || emuModel || fallbackModel).toUpperCase();
  const model = (emuModel || fallbackModel).toUpperCase();
  const hasDoubleNoseCoupler = emuNos.length >= 2;

  if (sample.includes('CR400AF-Z') || sample.includes('CR400AF-S') || sample.includes('CR400AFX') || sample.includes('CR400AFZ') || model.includes('AF-Z')) {
    return {
      label: '智能复兴号 · 瑞龙智行',
      body: '#F1F5F9',
      roofTrim: '#CBD5E1',
      stripe: '#DC2626',
      secondaryStripe: '#EA580C',
      nose: '#991B1B',
      windowTrim: '#0F172A',
      hasDoubleNoseCoupler,
    };
  }
  if (model.startsWith('CR400AF') || sample.startsWith('CR400AF')) {
    return {
      label: '复兴号 · 飞龙',
      body: '#F8FAFC',
      roofTrim: '#E2E8F0',
      stripe: '#DC2626',
      secondaryStripe: '#991B1B',
      nose: '#B91C1C',
      windowTrim: '#0F172A',
      hasDoubleNoseCoupler,
    };
  }
  if (sample.includes('CR400BF-Z') || sample.includes('CR400BF-S') || sample.includes('CR400BFX') || sample.includes('CR400BFZ') || model.includes('BF-Z')) {
    return {
      label: '智能复兴号 · 龙凤呈祥',
      body: '#F5F0E6',
      roofTrim: '#D6D3D1',
      stripe: '#D97706',
      secondaryStripe: '#B91C1C',
      nose: '#92400E',
      windowTrim: '#1C1917',
      hasDoubleNoseCoupler,
    };
  }
  if (model.startsWith('CR400BF') || sample.startsWith('CR400BF')) {
    return {
      label: '复兴号 · 金凤凰',
      body: '#FAF7EE',
      roofTrim: '#E7E5E4',
      stripe: '#CA8A04',
      secondaryStripe: '#78350F',
      nose: '#A16207',
      windowTrim: '#292524',
      hasDoubleNoseCoupler,
    };
  }
  if (model.startsWith('CRH380B') || model.startsWith('CRH380C') || model.startsWith('CRH3C') || sample.startsWith('CRH380B') || sample.startsWith('CRH380C')) {
    return {
      label: `和谐号 · ${model}`,
      body: '#FFFFFF',
      roofTrim: '#E2E8F0',
      stripe: '#1D4ED8',
      secondaryStripe: '#1E3A8A',
      nose: '#FFFFFF',
      windowTrim: '#0F172A',
      hasDoubleNoseCoupler,
    };
  }
  if (model.startsWith('CRH380A') || sample.startsWith('CRH380A')) {
    return {
      label: `和谐号 · ${model}`,
      body: '#FFFFFF',
      roofTrim: '#F1F5F9',
      stripe: '#0284C7',
      secondaryStripe: '#0369A1',
      nose: '#E0F2FE',
      windowTrim: '#0F172A',
      hasDoubleNoseCoupler,
    };
  }
  if (model.startsWith('CRH380D') || sample.startsWith('CRH380D')) {
    return {
      label: '和谐号 · CRH380D',
      body: '#F8FAFC',
      roofTrim: '#CBD5E1',
      stripe: '#0369A1',
      secondaryStripe: '#38BDF8',
      nose: '#FFFFFF',
      windowTrim: '#1E293B',
      hasDoubleNoseCoupler,
    };
  }
  return {
    label: `和谐号 · ${model || 'CRH'}`,
    body: '#FFFFFF',
    roofTrim: '#E2E8F0',
    stripe: '#0EA5E9',
    secondaryStripe: '#1E3A8A',
    nose: '#F8FAFC',
    windowTrim: '#1E3A8A',
    hasDoubleNoseCoupler,
  };
}

export interface HsrBoardRow {
  trainCode: string;
  trainClass: string;
  role: AohTrainLite['role'];
  routeLabel: string;
  startStation: string;
  endStation: string;
  arrivalStr: string;
  departStr: string;
  sortMin: number;
  yard: AohTrainLite['yard'];
  yardLabel: '高速场' | '综合场';
  track: number;
  gate: string;
  emuModel: string;
  carCount: 8 | 16;
  emuLabel: string;
  statusZh: string;
  statusTone: 'cyan' | 'green' | 'amber' | 'slate';
}

export const FALLBACK_AOH_TRAINS: AohTrainLite[] = [
  {
    trainCode: 'G2',
    trainClass: '复兴号标杆',
    startStation: '上海虹桥',
    endStation: '北京南',
    role: 'ORIGINATING',
    aohArriveMin: null,
    aohDepartMin: 420,
    yard: 'HIGH_SPEED',
    track: 2,
    gate: '2A/2B',
    emuModel: 'CR400AF-BZ',
    carCount: 16,
    emuNos: ['CR400AF-BZ-2258'],
    nextStation: '南京南',
    stops: [
      ['上海虹桥', '----', '07:00'],
      ['南京南', '08:00', '08:02'],
      ['济南西', '09:57', '09:59'],
      ['北京南', '11:28', '----'],
    ],
  },
  {
    trainCode: 'G85',
    trainClass: '高速动车组',
    startStation: '上海虹桥',
    endStation: '广州南',
    role: 'ORIGINATING',
    aohArriveMin: null,
    aohDepartMin: 480,
    yard: 'COMPREHENSIVE',
    track: 21,
    gate: '21A/21B',
    emuModel: 'CR400BF-A',
    carCount: 16,
    emuNos: ['CR400BF-A-5082'],
    nextStation: '杭州东',
    stops: [
      ['上海虹桥', '----', '08:00'],
      ['杭州东', '08:45', '08:48'],
      ['南昌西', '11:02', '11:05'],
      ['长沙南', '12:25', '12:29'],
      ['广州南', '14:49', '----'],
    ],
  },
  {
    trainCode: 'G1373',
    trainClass: '高速动车组',
    startStation: '上海虹桥',
    endStation: '昆明南',
    role: 'ORIGINATING',
    aohArriveMin: null,
    aohDepartMin: 535,
    yard: 'COMPREHENSIVE',
    track: 23,
    gate: '23A/23B',
    emuModel: 'CR400BF-Z',
    carCount: 8,
    emuNos: ['CR400BF-Z-5219'],
    nextStation: '嘉兴南',
    stops: [
      ['上海虹桥', '----', '08:55'],
      ['嘉兴南', '09:22', '09:24'],
      ['杭州东', '09:52', '09:56'],
      ['金华', '10:42', '10:44'],
      ['南昌西', '12:26', '12:30'],
      ['长沙南', '14:04', '14:08'],
      ['贵阳北', '17:20', '17:25'],
      ['昆明南', '19:38', '----'],
    ],
  },
  {
    trainCode: 'G7008',
    trainClass: '城际动车组',
    startStation: '南京南',
    endStation: '上海虹桥',
    role: 'TERMINATING',
    aohArriveMin: 572,
    aohDepartMin: null,
    yard: 'HIGH_SPEED',
    track: 6,
    gate: '6A/6B',
    emuModel: 'CR400BF',
    carCount: 8,
    emuNos: ['CR400BF-5033'],
    prevStation: '苏州北',
    stops: [
      ['南京南', '----', '08:15'],
      ['镇江南', '08:34', '08:36'],
      ['常州北', '08:53', '08:55'],
      ['无锡东', '09:07', '09:09'],
      ['苏州北', '09:18', '09:20'],
      ['上海虹桥', '09:32', '----'],
    ],
  },
  {
    trainCode: 'G10',
    trainClass: '复兴号标杆',
    startStation: '上海虹桥',
    endStation: '北京南',
    role: 'ORIGINATING',
    aohArriveMin: null,
    aohDepartMin: 600,
    yard: 'HIGH_SPEED',
    track: 3,
    gate: '3A/3B',
    emuModel: 'CR400BF-BS',
    carCount: 16,
    emuNos: ['CR400BF-BS-5261'],
    nextStation: '南京南',
    stops: [
      ['上海虹桥', '----', '10:00'],
      ['南京南', '11:00', '11:02'],
      ['济南西', '12:57', '12:59'],
      ['北京南', '14:28', '----'],
    ],
  },
  {
    trainCode: 'G12',
    trainClass: '复兴号标杆',
    startStation: '上海虹桥',
    endStation: '北京南',
    role: 'ORIGINATING',
    aohArriveMin: null,
    aohDepartMin: 660,
    yard: 'HIGH_SPEED',
    track: 5,
    gate: '5A/5B',
    emuModel: 'CR400AF-BS',
    carCount: 16,
    emuNos: ['CR400AF-BS-2276'],
    nextStation: '南京南',
  },
  {
    trainCode: 'G7106',
    trainClass: '城际动车组',
    startStation: '南京南',
    endStation: '上海虹桥',
    role: 'TERMINATING',
    aohArriveMin: 745,
    aohDepartMin: null,
    yard: 'HIGH_SPEED',
    track: 8,
    gate: '8A/8B',
    emuModel: 'CR400AF',
    carCount: 8,
    emuNos: ['CR400AF-2041'],
    prevStation: '昆山南',
  },
  {
    trainCode: 'G7307',
    trainClass: '高速动车组',
    startStation: '南京南',
    endStation: '杭州东',
    role: 'THROUGH',
    aohArriveMin: 810,
    aohDepartMin: 816,
    yard: 'COMPREHENSIVE',
    track: 22,
    gate: '22A/22B',
    emuModel: 'CRH380BL',
    carCount: 16,
    emuNos: ['CRH380BL-3521'],
    prevStation: '苏州北',
    nextStation: '嘉兴南',
    stops: [
      ['南京南', '----', '12:18'],
      ['常州北', '12:51', '12:53'],
      ['无锡东', '13:05', '13:07'],
      ['苏州北', '13:16', '13:18'],
      ['上海虹桥', '13:30', '13:36'],
      ['嘉兴南', '14:03', '14:05'],
      ['杭州东', '14:28', '----'],
    ],
  },
  {
    trainCode: 'G7505',
    trainClass: '高速动车组',
    startStation: '上海虹桥',
    endStation: '宁波',
    role: 'ORIGINATING',
    aohArriveMin: null,
    aohDepartMin: 870,
    yard: 'COMPREHENSIVE',
    track: 25,
    gate: '25A/25B',
    emuModel: 'CR400AF-Z',
    carCount: 8,
    emuNos: ['CR400AF-Z-2214'],
    nextStation: '杭州东',
  },
  {
    trainCode: 'G7312',
    trainClass: '高速动车组',
    startStation: '杭州东',
    endStation: '上海虹桥',
    role: 'TERMINATING',
    aohArriveMin: 915,
    aohDepartMin: null,
    yard: 'COMPREHENSIVE',
    track: 24,
    gate: '24A/24B',
    emuModel: 'CR400BF-A',
    carCount: 16,
    emuNos: ['CR400BF-A-5126'],
    prevStation: '松江南',
  },
  {
    trainCode: 'G7541',
    trainClass: '高速动车组',
    startStation: '上海虹桥',
    endStation: '温州南',
    role: 'ORIGINATING',
    aohArriveMin: null,
    aohDepartMin: 990,
    yard: 'COMPREHENSIVE',
    track: 27,
    gate: '27A/27B',
    emuModel: 'CRH380B',
    carCount: 8,
    emuNos: ['CRH380B-5710'],
    nextStation: '嘉善南',
  },
  {
    trainCode: 'G19',
    trainClass: '复兴号标杆',
    startStation: '北京南',
    endStation: '上海虹桥',
    role: 'TERMINATING',
    aohArriveMin: 1058,
    aohDepartMin: null,
    yard: 'HIGH_SPEED',
    track: 4,
    gate: '4A/4B',
    emuModel: 'CR400BF-BZ',
    carCount: 16,
    emuNos: ['CR400BF-BZ-5262'],
    prevStation: '南京南',
  },
];

const SHANGHAI_OFFSET_MS = 8 * 60 * 60_000;

function getShanghaiDateString(date: Date = new Date()): string {
  const shifted = new Date(date.getTime() + SHANGHAI_OFFSET_MS);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const d = String(shifted.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getShanghaiMinutesOfDay(date: Date = new Date()): number {
  const shifted = new Date(date.getTime() + SHANGHAI_OFFSET_MS);
  return shifted.getUTCHours() * 60 + shifted.getUTCMinutes();
}

export function formatMinHHMM(min: number | null): string {
  if (min === null || !Number.isFinite(min)) return '--:--';
  const normalized = ((Math.floor(min) % 1440) + 1440) % 1440;
  const hh = String(Math.floor(normalized / 60)).padStart(2, '0');
  const mm = String(normalized % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

function isValidStopTuple(raw: unknown): raw is AohStopTuple {
  return (
    Array.isArray(raw) &&
    raw.length === 3 &&
    typeof raw[0] === 'string' &&
    raw[0].trim().length > 0 &&
    typeof raw[1] === 'string' &&
    typeof raw[2] === 'string'
  );
}

function normalizeStops(rawStops: unknown): AohStopTuple[] | undefined {
  if (!Array.isArray(rawStops) || rawStops.length === 0) return undefined;
  if (!rawStops.every(isValidStopTuple)) return undefined;
  return rawStops.map((s) => [s[0].trim(), s[1].trim() || '----', s[2].trim() || '----']);
}

function isValidTrainLite(raw: unknown): raw is AohTrainLite {
  if (!raw || typeof raw !== 'object') return false;
  const t = raw as Record<string, unknown>;
  const validRole =
    t.role === 'ORIGINATING' || t.role === 'TERMINATING' || t.role === 'THROUGH';
  const validYard = t.yard === 'HIGH_SPEED' || t.yard === 'COMPREHENSIVE';
  const validCars = t.carCount === 8 || t.carCount === 16;
  const validArr = t.aohArriveMin === null || typeof t.aohArriveMin === 'number';
  const validDep = t.aohDepartMin === null || typeof t.aohDepartMin === 'number';
  const validStops =
    t.stops === undefined ||
    (Array.isArray(t.stops) && t.stops.every(isValidStopTuple));
  return (
    typeof t.trainCode === 'string' &&
    typeof t.trainClass === 'string' &&
    typeof t.startStation === 'string' &&
    typeof t.endStation === 'string' &&
    validRole &&
    validArr &&
    validDep &&
    validYard &&
    typeof t.track === 'number' &&
    typeof t.gate === 'string' &&
    typeof t.emuModel === 'string' &&
    validCars &&
    Array.isArray(t.emuNos) &&
    validStops
  );
}

function buildFallbackSnapshot(): AohTimetableSnapshot {
  return {
    date: getShanghaiDateString(),
    stationCode: 'AOH',
    stationName: '上海虹桥',
    totalCount: FALLBACK_AOH_TRAINS.length,
    trains: FALLBACK_AOH_TRAINS,
  };
}

export function compareTrainCodes(a: string, b: string): number {
  const ma = /^([A-Z]+)(\d+)(.*)$/i.exec(a.trim());
  const mb = /^([A-Z]+)(\d+)(.*)$/i.exec(b.trim());
  if (ma && mb) {
    const pCmp = ma[1].toUpperCase().localeCompare(mb[1].toUpperCase());
    if (pCmp !== 0) return pCmp;
    const nCmp = Number(ma[2]) - Number(mb[2]);
    if (nCmp !== 0) return nCmp;
    return ma[3].localeCompare(mb[3]);
  }
  return a.localeCompare(b);
}

export function splitTrainCodes(trainCode: string): string[] {
  return trainCode
    .split('/')
    .map((s) => s.trim())
    .filter(Boolean);
}

export function matchesTrainCode(trainCode: string, query: string): boolean {
  const q = query.trim().toUpperCase();
  if (!q) return false;
  if (trainCode.trim().toUpperCase() === q) return true;
  return splitTrainCodes(trainCode).some((part) => part.toUpperCase() === q);
}

export function dedupeAohTrains(trains: AohTrainLite[]): AohTrainLite[] {
  const groups = new Map<string, AohTrainLite[]>();
  for (const t of trains) {
    const key = [
      t.startStation,
      t.endStation,
      t.role,
      t.aohArriveMin ?? '',
      t.aohDepartMin ?? '',
      t.prevStation ?? '',
      t.nextStation ?? '',
    ].join('|');
    let list = groups.get(key);
    if (!list) {
      list = [];
      groups.set(key, list);
    }
    list.push(t);
  }

  const merged: AohTrainLite[] = [];
  for (const group of groups.values()) {
    if (group.length === 1) {
      merged.push(group[0]);
      continue;
    }

    const codeSet = new Set<string>();
    for (const item of group) {
      for (const part of splitTrainCodes(item.trainCode)) {
        codeSet.add(part);
      }
    }
    const mergedCode = Array.from(codeSet).sort(compareTrainCodes).join('/');
    const ranked = [...group].sort((a, b) => {
      const score = (x: AohTrainLite): number =>
        (x.emuNos.length > 0 ? 50 : 0) +
        (x.carCount === 16 ? 10 : 0) +
        (x.stops && x.stops.length >= 2 ? 5 : 0);
      const diff = score(b) - score(a);
      return diff !== 0 ? diff : compareTrainCodes(a.trainCode, b.trainCode);
    });
    const best = ranked[0];
    const withEmu = best.emuNos.length > 0 ? best : ranked.find((x) => x.emuNos.length > 0);
    const withStops =
      best.stops && best.stops.length >= 2
        ? best.stops
        : ranked.find((x) => x.stops && x.stops.length >= 2)?.stops;
    merged.push({
      ...best,
      trainCode: mergedCode,
      emuModel: withEmu ? withEmu.emuModel : best.emuModel,
      carCount: withEmu ? withEmu.carCount : best.carCount,
      emuNos: withEmu ? [...withEmu.emuNos] : [...best.emuNos],
      ...(withStops ? { stops: withStops.map((s) => [...s] as AohStopTuple) } : {}),
    });
  }

  merged.sort((a, b) => {
    const minA = a.aohDepartMin ?? a.aohArriveMin ?? 0;
    const minB = b.aohDepartMin ?? b.aohArriveMin ?? 0;
    if (minA !== minB) return minA - minB;
    return compareTrainCodes(a.trainCode, b.trainCode);
  });
  return merged;
}

export async function fetchAohTimetable(): Promise<AohTimetableSnapshot> {
  try {
    const res = await fetch('./data/sample-aoh-trains-lite.json');
    if (!res.ok) return buildFallbackSnapshot();
    const json = (await res.json()) as unknown;

    let rawTrains: unknown[] | null = null;
    let date = getShanghaiDateString();
    let stationCode = 'AOH';
    let stationName = '上海虹桥';

    if (Array.isArray(json)) {
      rawTrains = json;
    } else if (json && typeof json === 'object') {
      const obj = json as Record<string, unknown>;
      if (Array.isArray(obj.trains)) {
        rawTrains = obj.trains;
      }
      if (typeof obj.date === 'string' && obj.date) date = obj.date;
      if (typeof obj.stationCode === 'string' && obj.stationCode) stationCode = obj.stationCode;
      if (typeof obj.stationName === 'string' && obj.stationName) stationName = obj.stationName;
    }

    if (!rawTrains) return buildFallbackSnapshot();
    const validTrains: AohTrainLite[] = [];
    for (const raw of rawTrains) {
      if (!raw || typeof raw !== 'object') continue;
      const rec = raw as Record<string, unknown>;
      const stops = normalizeStops(rec.stops);
      const candidate =
        rec.stops === undefined
          ? rec
          : stops
            ? { ...rec, stops }
            : (() => {
                const { stops: _ignored, ...rest } = rec;
                return rest;
              })();
      if (isValidTrainLite(candidate)) {
        validTrains.push(candidate);
      }
    }
    if (validTrains.length === 0) return buildFallbackSnapshot();

    const deduped = dedupeAohTrains(validTrains);
    return {
      date,
      stationCode,
      stationName,
      totalCount: deduped.length,
      trains: deduped,
    };
  } catch {
    return buildFallbackSnapshot();
  }
}

function computeTrainStatus(
  train: AohTrainLite,
  nowMin: number,
): { statusZh: string; statusTone: HsrBoardRow['statusTone']; isActiveOrUpcoming: boolean } {
  const arr = train.aohArriveMin;
  const dep = train.aohDepartMin;

  if (arr !== null && dep !== null) {
    if (nowMin >= arr && nowMin <= dep) {
      return { statusZh: '停靠站台', statusTone: 'green', isActiveOrUpcoming: true };
    }
    if (nowMin < arr && arr - nowMin <= 15) {
      return { statusZh: '即将进站', statusTone: 'cyan', isActiveOrUpcoming: true };
    }
    if (nowMin > dep) {
      return { statusZh: '已发车', statusTone: 'slate', isActiveOrUpcoming: false };
    }
    return { statusZh: '计划正点', statusTone: 'cyan', isActiveOrUpcoming: true };
  }

  if (dep !== null) {
    if (nowMin > dep) {
      return { statusZh: '已发车', statusTone: 'slate', isActiveOrUpcoming: false };
    }
    if (dep - nowMin <= 15) {
      return { statusZh: '检票/候车', statusTone: 'amber', isActiveOrUpcoming: true };
    }
    return { statusZh: '计划正点', statusTone: 'cyan', isActiveOrUpcoming: true };
  }

  if (arr !== null) {
    if (nowMin > arr) {
      return { statusZh: '已到达', statusTone: 'slate', isActiveOrUpcoming: false };
    }
    if (arr - nowMin <= 15) {
      return { statusZh: '即将进站', statusTone: 'cyan', isActiveOrUpcoming: true };
    }
    return { statusZh: '计划正点', statusTone: 'cyan', isActiveOrUpcoming: true };
  }

  return { statusZh: '计划正点', statusTone: 'slate', isActiveOrUpcoming: false };
}

export function getHsrBoardRows(
  trains: AohTrainLite[],
  nowDate: Date = new Date(),
): HsrBoardRow[] {
  const nowMin = getShanghaiMinutesOfDay(nowDate);

  const enriched = trains.map((t) => {
    const sortMin = t.aohDepartMin ?? t.aohArriveMin ?? 0;
    const { statusZh, statusTone, isActiveOrUpcoming } = computeTrainStatus(t, nowMin);
    const row: HsrBoardRow = {
      trainCode: t.trainCode,
      trainClass: t.trainClass,
      role: t.role,
      routeLabel: `${t.startStation} → ${t.endStation}`,
      startStation: t.startStation,
      endStation: t.endStation,
      arrivalStr: formatMinHHMM(t.aohArriveMin),
      departStr: formatMinHHMM(t.aohDepartMin),
      sortMin,
      yard: t.yard,
      yardLabel: t.yard === 'HIGH_SPEED' ? '高速场' : '综合场',
      track: t.track,
      gate: t.gate,
      emuModel: t.emuModel,
      carCount: t.carCount,
      emuLabel: `${t.emuModel} · ${t.carCount}编组`,
      statusZh,
      statusTone,
    };
    return { row, isActiveOrUpcoming };
  });

  enriched.sort((a, b) => {
    if (a.isActiveOrUpcoming !== b.isActiveOrUpcoming) {
      return a.isActiveOrUpcoming ? -1 : 1;
    }
    if (a.isActiveOrUpcoming) {
      return a.row.sortMin - b.row.sortMin;
    }
    // Past trains: most recently departed/arrived first
    return b.row.sortMin - a.row.sortMin;
  });

  return enriched.map((item) => item.row);
}
