export type MetroLineId = 'line2' | 'line10' | 'line17' | 'airport-link';

export type MetroStationKey = '虹桥火车站' | '虹桥2号航站楼' | '虹桥1号航站楼';

export interface MetroDirectionDeparture {
  lineId: MetroLineId;
  lineName: string;
  color: string;
  station: MetroStationKey;
  directionLabel: string;
  terminus: string;
  firstTrain: string;
  lastTrain: string;
  headwayMin: number;
  periodLabel: string;
  operating: boolean;
  nextMin: number | null;
  secondMin: number | null;
  statusZh: string;
}

export interface MetroLineSummary {
  id: MetroLineId;
  name: string;
  shortName: string;
  color: string;
  isAirportLink?: boolean;
}

export const METRO_LINE_SUMMARIES: MetroLineSummary[] = [
  {
    id: 'line2',
    name: '轨道交通2号线',
    shortName: '2号线',
    color: '#85C441',
  },
  {
    id: 'line10',
    name: '轨道交通10号线',
    shortName: '10号线',
    color: '#C5A3CD',
  },
  {
    id: 'line17',
    name: '轨道交通17号线',
    shortName: '17号线',
    color: '#C09B7A',
  },
  {
    id: 'airport-link',
    name: '市域机场线',
    shortName: '机场线',
    color: '#1E88A8',
    isAirportLink: true,
  },
];

interface MetroServiceSpec {
  lineId: MetroLineId;
  station: MetroStationKey;
  directionLabel: string;
  terminus: string;
  firstTrain: string;
  lastTrain: string;
  phaseOffsetMin: number;
  isTerminatingStop?: boolean;
}

const METRO_SERVICES: MetroServiceSpec[] = [
  // Line 2: 虹桥火车站 & 虹桥2号航站楼 (2025-11-01 西延伸至蟠祥路·国家会计学院后时刻表)
  {
    lineId: 'line2',
    station: '虹桥火车站',
    directionLabel: '往浦东1号2号航站楼',
    terminus: '浦东1号2号航站楼',
    firstTrain: '05:31',
    lastTrain: '22:03',
    phaseOffsetMin: 0,
  },
  {
    lineId: 'line2',
    station: '虹桥火车站',
    directionLabel: '往蟠祥路·国家会计学院',
    terminus: '蟠祥路·国家会计学院',
    firstTrain: '06:07',
    lastTrain: '24:00',
    phaseOffsetMin: 1,
  },
  {
    lineId: 'line2',
    station: '虹桥2号航站楼',
    directionLabel: '往浦东1号2号航站楼',
    terminus: '浦东1号2号航站楼',
    firstTrain: '05:33',
    lastTrain: '22:05',
    phaseOffsetMin: 2,
  },
  {
    lineId: 'line2',
    station: '虹桥2号航站楼',
    directionLabel: '往蟠祥路·国家会计学院',
    terminus: '蟠祥路·国家会计学院',
    firstTrain: '06:05',
    lastTrain: '23:58',
    phaseOffsetMin: 2,
  },

  // Line 10: 虹桥火车站, 虹桥2号航站楼, 虹桥1号航站楼 (常规首末班，不含夜间定点加班车)
  {
    lineId: 'line10',
    station: '虹桥火车站',
    directionLabel: '往基隆路 / 新江湾城',
    terminus: '基隆路',
    firstTrain: '05:55',
    lastTrain: '22:00',
    phaseOffsetMin: 0,
  },
  {
    lineId: 'line10',
    station: '虹桥火车站',
    directionLabel: '往虹桥火车站(终到清客)',
    terminus: '虹桥火车站',
    firstTrain: '06:20',
    lastTrain: '23:30',
    phaseOffsetMin: 1,
    isTerminatingStop: true,
  },
  {
    lineId: 'line10',
    station: '虹桥2号航站楼',
    directionLabel: '往基隆路 / 新江湾城',
    terminus: '基隆路',
    firstTrain: '05:56',
    lastTrain: '22:01',
    phaseOffsetMin: 2,
  },
  {
    lineId: 'line10',
    station: '虹桥2号航站楼',
    directionLabel: '往虹桥火车站',
    terminus: '虹桥火车站',
    firstTrain: '06:18',
    lastTrain: '23:28',
    phaseOffsetMin: 1,
  },
  {
    lineId: 'line10',
    station: '虹桥1号航站楼',
    directionLabel: '往基隆路 / 新江湾城',
    terminus: '基隆路',
    firstTrain: '06:00',
    lastTrain: '22:05',
    phaseOffsetMin: 3,
  },
  {
    lineId: 'line10',
    station: '虹桥1号航站楼',
    directionLabel: '往虹桥火车站',
    terminus: '虹桥火车站',
    firstTrain: '06:15',
    lastTrain: '23:25',
    phaseOffsetMin: 2,
  },

  // Line 17: 虹桥火车站
  {
    lineId: 'line17',
    station: '虹桥火车站',
    directionLabel: '往东方绿舟 / 西岑',
    terminus: '西岑',
    firstTrain: '06:00',
    lastTrain: '23:00',
    phaseOffsetMin: 1,
  },
  {
    lineId: 'line17',
    station: '虹桥火车站',
    directionLabel: '往虹桥火车站(折返清客)',
    terminus: '虹桥火车站',
    firstTrain: '06:15',
    lastTrain: '23:15',
    phaseOffsetMin: 3,
    isTerminatingStop: true,
  },

  // Suburban Airport Link (市域机场线): 虹桥2号航站楼 (2026-04-01 新版运行图，全天多运营30分钟)
  {
    lineId: 'airport-link',
    station: '虹桥2号航站楼',
    directionLabel: '往浦东1号2号航站楼',
    terminus: '浦东1号2号航站楼',
    firstTrain: '05:45',
    lastTrain: '22:00',
    phaseOffsetMin: 0,
  },
  {
    lineId: 'airport-link',
    station: '虹桥2号航站楼',
    directionLabel: '往虹桥2号航站楼(终到站)',
    terminus: '虹桥2号航站楼',
    firstTrain: '06:40',
    lastTrain: '22:55',
    phaseOffsetMin: 7,
    isTerminatingStop: true,
  },
];

const SHANGHAI_OFFSET_MS = 8 * 60 * 60_000;

function getShanghaiExactMinutes(date: Date): number {
  const shifted = new Date(date.getTime() + SHANGHAI_OFFSET_MS);
  return (
    shifted.getUTCHours() * 60 +
    shifted.getUTCMinutes() +
    shifted.getUTCSeconds() / 60
  );
}

function parseHHMM(hhmm: string): number {
  const [hStr, mStr] = hhmm.split(':');
  return Number(hStr) * 60 + Number(mStr);
}

function resolveHeadwayAndPeriod(
  lineId: MetroLineId,
  nowMin: number,
  operating: boolean,
): { headwayMin: number; periodLabel: string } {
  if (lineId === 'airport-link') {
    return {
      headwayMin: 15,
      periodLabel: operating ? '全日固定间隔' : '停运时段',
    };
  }

  const isMorningPeak = nowMin >= 450 && nowMin < 570; // 07:30 - 09:30
  const isEveningPeak = nowMin >= 1020 && nowMin < 1170; // 17:00 - 19:30
  const isNight = nowMin >= 1290 || nowMin < 360; // 21:30 - 06:00

  let periodLabel = '平峰';
  if (!operating) {
    periodLabel = '停运时段';
  } else if (isMorningPeak) {
    periodLabel = '早高峰';
  } else if (isEveningPeak) {
    periodLabel = '晚高峰';
  } else if (isNight) {
    periodLabel = '夜间低谷';
  }

  if (lineId === 'line17') {
    const headwayMin = isMorningPeak || isEveningPeak ? 4 : 7;
    return { headwayMin, periodLabel };
  }

  // Line 2 & Line 10
  if (isMorningPeak || isEveningPeak) {
    return { headwayMin: 3, periodLabel };
  }
  if (isNight) {
    return { headwayMin: 8, periodLabel };
  }
  return { headwayMin: 5, periodLabel };
}

export function getMetroStationBoard(
  nowDate: Date = new Date(),
): MetroDirectionDeparture[] {
  const nowExactMin = getShanghaiExactMinutes(nowDate);
  const nowMin = Math.floor(nowExactMin);

  const summaryMap = new Map<MetroLineId, MetroLineSummary>(
    METRO_LINE_SUMMARIES.map((line) => [line.id, line]),
  );

  return METRO_SERVICES.map((spec) => {
    const summary = summaryMap.get(spec.lineId)!;
    const firstMin = parseHHMM(spec.firstTrain);
    const lastMin = parseHHMM(spec.lastTrain);
    const operating = nowExactMin >= firstMin && nowExactMin <= lastMin;

    const { headwayMin, periodLabel } = resolveHeadwayAndPeriod(
      spec.lineId,
      nowMin,
      operating,
    );

    if (!operating) {
      const statusZh = nowExactMin < firstMin ? '首班车未发' : '今日已停运';
      return {
        lineId: spec.lineId,
        lineName: summary.shortName,
        color: summary.color,
        station: spec.station,
        directionLabel: spec.directionLabel,
        terminus: spec.terminus,
        firstTrain: spec.firstTrain,
        lastTrain: spec.lastTrain,
        headwayMin,
        periodLabel,
        operating: false,
        nextMin: null,
        secondMin: null,
        statusZh,
      };
    }

    const phase = spec.phaseOffsetMin % headwayMin;
    const step = Math.max(
      0,
      Math.ceil((nowExactMin - firstMin - phase) / headwayMin),
    );
    let nextDepart = firstMin + phase + step * headwayMin;
    if (nextDepart > lastMin) {
      nextDepart = lastMin;
    }

    const nextMin = Math.max(0, Math.floor(nextDepart - nowExactMin));
    const secondDepart = nextDepart + headwayMin;
    const secondMin =
      secondDepart <= lastMin ? nextMin + headwayMin : null;

    let statusZh: string;
    if (spec.isTerminatingStop) {
      statusZh =
        nextMin === 0 ? '正在进站清客' : `约 ${nextMin} 分进站清客`;
    } else if (nextMin === 0) {
      statusZh = '即将进站';
    } else if (secondMin === null) {
      statusZh = `末班车 · ${nextMin} 分`;
    } else {
      statusZh = `${nextMin} 分钟后发车`;
    }

    return {
      lineId: spec.lineId,
      lineName: summary.shortName,
      color: summary.color,
      station: spec.station,
      directionLabel: spec.directionLabel,
      terminus: spec.terminus,
      firstTrain: spec.firstTrain,
      lastTrain: spec.lastTrain,
      headwayMin,
      periodLabel,
      operating: true,
      nextMin,
      secondMin,
      statusZh,
    };
  });
}

export interface ActiveMetroTrip {
  tripKey: string;
  lineId: MetroLineId;
  direction: 1 | -1;
  progress: number;
  terminus: string;
  headwayMin: number;
  nextMin: number | null;
  statusZh: string;
  isDwelling: boolean;
}

const LINE_TERMINUS_META: {
  lineId: MetroLineId;
  direction: 1 | -1;
  station: MetroStationKey;
  terminusHint: string;
  stopFractions: number[];
}[] = [
  { lineId: 'line2', direction: 1, station: '虹桥火车站', terminusHint: '浦东', stopFractions: [0.22, 0.42] },
  { lineId: 'line2', direction: -1, station: '虹桥2号航站楼', terminusHint: '蟠祥路', stopFractions: [0.58, 0.78] },
  { lineId: 'line10', direction: 1, station: '虹桥火车站', terminusHint: '基隆路', stopFractions: [0.22, 0.42, 0.74] },
  { lineId: 'line10', direction: -1, station: '虹桥2号航站楼', terminusHint: '虹桥火车站', stopFractions: [0.26, 0.58, 0.78] },
  { lineId: 'line17', direction: 1, station: '虹桥火车站', terminusHint: '虹桥火车站', stopFractions: [0.92] },
  { lineId: 'line17', direction: -1, station: '虹桥火车站', terminusHint: '西岑', stopFractions: [0.08] },
  { lineId: 'airport-link', direction: 1, station: '虹桥2号航站楼', terminusHint: '浦东', stopFractions: [0.36] },
  { lineId: 'airport-link', direction: -1, station: '虹桥2号航站楼', terminusHint: '虹桥', stopFractions: [0.64] },
];

function mapMetroAgeToProgress(
  ageMin: number,
  runMin: number,
  dwellMin: number,
  stopFractions: number[],
): { progress: number; isDwelling: boolean } | null {
  let cursorMin = 0;
  let prevFrac = 0;
  for (const sf of stopFractions) {
    const legMin = (sf - prevFrac) * runMin;
    if (ageMin <= cursorMin + legMin) {
      const t = legMin > 0 ? (ageMin - cursorMin) / legMin : 1;
      return { progress: prevFrac + (sf - prevFrac) * Math.max(0, Math.min(1, t)), isDwelling: false };
    }
    cursorMin += legMin;
    if (ageMin <= cursorMin + dwellMin) {
      return { progress: sf, isDwelling: true };
    }
    cursorMin += dwellMin;
    prevFrac = sf;
  }
  const tailMin = (1 - prevFrac) * runMin;
  if (ageMin <= cursorMin + tailMin) {
    const t = tailMin > 0 ? (ageMin - cursorMin) / tailMin : 1;
    return { progress: prevFrac + (1 - prevFrac) * Math.max(0, Math.min(1, t)), isDwelling: false };
  }
  return null;
}

export function getActiveMetroScheduledTrips(
  nowDate: Date,
  lineLengthById: Record<string, number>,
): ActiveMetroTrip[] {
  const nowExactMin = getShanghaiExactMinutes(nowDate);
  const nowMin = Math.floor(nowExactMin);
  const trips: ActiveMetroTrip[] = [];

  for (const meta of LINE_TERMINUS_META) {
    const spec =
      METRO_SERVICES.find(
        (s) =>
          s.lineId === meta.lineId &&
          s.station === meta.station &&
          s.terminus.includes(meta.terminusHint),
      ) ??
      METRO_SERVICES.find((s) => s.lineId === meta.lineId && (meta.direction === 1 ? !s.isTerminatingStop : Boolean(s.isTerminatingStop)));
    if (!spec) continue;

    const firstMin = parseHHMM(spec.firstTrain);
    const lastMin = parseHHMM(spec.lastTrain);
    const operating = nowExactMin >= firstMin && nowExactMin <= lastMin;
    const { headwayMin } = resolveHeadwayAndPeriod(meta.lineId, nowMin, operating);

    const lineLenM = lineLengthById[meta.lineId] ?? 3200;
    const speedMs = meta.lineId === 'airport-link' ? 32 : 20;
    const runMin = lineLenM / speedMs / 60;
    const dwellMin = 0.2;
    const totalDurationMin = runMin + meta.stopFractions.length * dwellMin;

    const phase = spec.phaseOffsetMin % headwayMin;
    const minK = Math.max(0, Math.floor((nowExactMin - totalDurationMin - firstMin - phase) / headwayMin));
    const maxK = Math.floor((Math.min(nowExactMin, lastMin) - firstMin - phase) / headwayMin);

    const nextStep = Math.max(0, Math.ceil((nowExactMin - firstMin - phase) / headwayMin));
    const nextDep = Math.min(lastMin, firstMin + phase + nextStep * headwayMin);
    const nextMin = operating ? Math.max(0, Math.floor(nextDep - nowExactMin)) : null;

    for (let k = minK; k <= maxK; k++) {
      const depMin = firstMin + phase + k * headwayMin;
      if (depMin < firstMin || depMin > lastMin) continue;
      const ageMin = nowExactMin - depMin;
      if (ageMin < 0 || ageMin > totalDurationMin) continue;

      const mapped = mapMetroAgeToProgress(ageMin, runMin, dwellMin, meta.stopFractions);
      if (!mapped) continue;

      const progress = meta.direction === 1 ? mapped.progress : 1 - mapped.progress;
      trips.push({
        tripKey: `metro-${meta.lineId}-${meta.direction}-${Math.round(depMin)}`,
        lineId: meta.lineId,
        direction: meta.direction,
        progress: Math.max(0, Math.min(1, progress)),
        terminus: spec.terminus,
        headwayMin,
        nextMin,
        statusZh: mapped.isDwelling ? '停靠站台上下客' : `正点运营 · 每${headwayMin}分`,
        isDwelling: mapped.isDwelling,
      });
    }
  }

  return trips;
}
