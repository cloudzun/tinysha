import { formatMinHHMM, getShanghaiMinutesOfDay, type AohTrainLite } from './hsrTrains';
import type { MetroDirectionDeparture, MetroStationKey } from './metroSchedule';
import type { AircraftState } from './provider';
import type { FidsFlightRow } from './schedule';
import type { HsrTrain } from '../sim/transitSim';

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

function buildMetroTransfers(
  metroBoard: MetroDirectionDeparture[],
  station: MetroStationKey,
): TransferSuggestion[] {
  const suggestions: TransferSuggestion[] = [];

  const linkRow =
    metroBoard.find((m) => m.lineId === 'airport-link' && m.operating && m.terminus.includes('浦东')) ??
    metroBoard.find((m) => m.lineId === 'airport-link' && m.operating);
  if (linkRow) {
    suggestions.push({
      kind: 'metro',
      id: `tf-metro-${linkRow.lineId}-${linkRow.station}`,
      code: '市域机场线',
      title: `往${linkRow.terminus}`,
      detail: linkRow.nextMin !== null ? `约 ${linkRow.nextMin} 分发车 · 40分钟直达浦东` : '40分钟直达浦东 T1/T2',
      tag: '40分到浦东',
      color: linkRow.color,
      lineId: linkRow.lineId,
    });
  }

  const cityMetro = metroBoard.find(
    (m) =>
      m.station === station &&
      (m.lineId === 'line2' || m.lineId === 'line10') &&
      m.operating,
  );
  if (cityMetro) {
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

  for (const rec of hsrCatalog) {
    if (rec.role !== 'ORIGINATING' && rec.role !== 'THROUGH') continue;
    const depMin = rec.aohDepartMin;
    if (depMin === null) continue;
    const diff = forwardDiffMinutes(refMin, depMin);
    if (diff < 35 || diff > 140) continue;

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
      },
    });
  }

  hsrMatches.sort((a, b) => a.diff - b.diff);
  const pickedHsr = hsrMatches.slice(0, 2).map((x) => x.item);
  const station: MetroStationKey =
    ac.terminal === 'T1' ? '虹桥1号航站楼' : '虹桥2号航站楼';
  const pickedMetro = buildMetroTransfers(metroBoard, station);
  return [...pickedHsr, ...pickedMetro];
}
