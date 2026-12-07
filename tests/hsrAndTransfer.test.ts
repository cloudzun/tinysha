import { describe, expect, it } from 'vitest';
import { AIRLINES } from '../src/data/airlines';
import {
  FALLBACK_AOH_TRAINS,
  matchesTrainCode,
  resolveHsrLivery,
  splitTrainCodes,
} from '../src/data/hsrTrains';
import { getMetroStationBoard } from '../src/data/metroSchedule';
import type { AircraftState } from '../src/data/provider';
import type { FidsFlightRow } from '../src/data/schedule';
import {
  findTransfersForAircraft,
  findTransfersForHsr,
  type TransferSuggestion,
} from '../src/data/transferHelper';
import type { HsrTrain } from '../src/sim/transitSim';

const VALID_RISK_LEVELS = new Set<TransferSuggestion['riskLevel']>(['GREEN', 'AMBER', 'ROSE']);

function assertValidTransferSuggestion(item: TransferSuggestion): void {
  expect(item.walkMin).toBeGreaterThan(0);
  expect(item.securityMin).toBeGreaterThan(0);
  expect(VALID_RISK_LEVELS.has(item.riskLevel)).toBe(true);
  expect(item.corridorPoints.length).toBeGreaterThanOrEqual(2);
  expect(item.routeSummary.trim().length).toBeGreaterThan(0);
}

describe('HSR train code utilities & livery resolution', () => {
  it('splits single and cross-line dual train codes cleanly', () => {
    expect(splitTrainCodes('G2')).toEqual(['G2']);
    expect(splitTrainCodes('G102/G103')).toEqual(['G102', 'G103']);
    expect(splitTrainCodes(' G102 / G103 ')).toEqual(['G102', 'G103']);
    expect(splitTrainCodes('')).toEqual([]);
  });

  it('matches exact and split cross-line train codes case-insensitively', () => {
    expect(matchesTrainCode('G102/G103', 'G102')).toBe(true);
    expect(matchesTrainCode('G102/G103', 'g103')).toBe(true);
    expect(matchesTrainCode('G102/G103', 'G102/G103')).toBe(true);
    expect(matchesTrainCode('G102/G103', 'G10')).toBe(false);
    expect(matchesTrainCode('G102/G103', '')).toBe(false);
    expect(matchesTrainCode('G2', 'g2')).toBe(true);
  });

  it('resolves distinct HSR liveries and double-nose coupler flag', () => {
    const afSmart = resolveHsrLivery('CR400AF-Z', ['CR400AF-Z-2214']);
    expect(afSmart.label).toContain('智能复兴号');
    expect(afSmart.hasDoubleNoseCoupler).toBe(false);

    const afStd = resolveHsrLivery('CR400AF', ['CR400AF-2041', 'CR400AF-2042']);
    expect(afStd.label).toContain('复兴号');
    expect(afStd.hasDoubleNoseCoupler).toBe(true);

    const bfSmart = resolveHsrLivery('CR400BF-Z', ['CR400BF-Z-5219']);
    expect(bfSmart.label).toContain('龙凤呈祥');

    const bfStd = resolveHsrLivery('CR400BF', ['CR400BF-5033']);
    expect(bfStd.label).toContain('金凤凰');

    const crh380b = resolveHsrLivery('CRH380BL', ['CRH380BL-3521']);
    expect(crh380b.label).toContain('和谐号');

    const crh380d = resolveHsrLivery('CRH380D', ['CRH380D-1501']);
    expect(crh380d.label).toBe('和谐号 · CRH380D');
  });
});

describe('Air-Rail & Metro transfer recommendations', () => {
  // 2026-12-07 09:00 Asia/Shanghai (UTC+8) -> 540 min of day
  const morningShanghai = new Date('2026-12-07T01:00:00.000Z');
  const metroBoard = getMetroStationBoard(morningShanghai);

  const sampleAircraft: AircraftState = {
    id: 'ac-test-1',
    callsign: 'CES9191',
    flightNumber: 'MU9191',
    registration: 'B-919A',
    model: 'C919',
    airline: AIRLINES[0],
    originIata: 'PEK',
    originCity: '北京首都',
    destIata: 'SHA',
    destCity: '上海虹桥',
    gateId: '228',
    terminal: 'T2',
    phase: 'PARKED',
    x: -780,
    y: -120,
    heading: 270,
    altitudeFt: 0,
    speedKt: 0,
    speedMs: 0,
    isC919Special: true,
    runwayId: '36R',
    dwellProgress: 0.2,
    hasJetbridge: true,
    jetbridgeExtend: 1,
  };

  const sampleTrain: HsrTrain = {
    id: 'hsr-test-1',
    trainNo: 'G7008',
    model: 'CR400BF',
    route: '南京南 → 上海虹桥',
    trackIndex: 6,
    platform: '6站台',
    direction: 'SOUTH',
    progress: 0.5,
    speedKmh: 0,
    status: 'BOARDING',
    dwellRemainingSec: 120,
    x: -1700,
    y: -220,
    heading: 180,
    carCount: 8,
    emuModel: 'CR400BF',
    emuNos: ['CR400BF-5033'],
    startStation: '南京南',
    endStation: '上海虹桥',
    yard: 'HIGH_SPEED',
    gate: '6A/6B',
    schedTimeStr: '09:30',
  };

  const sampleFidsRows: FidsFlightRow[] = [
    {
      scheduleId: 'flt-dep-t2',
      flightNumber: 'MU5101',
      airlineIata: 'MU',
      airlineNameZh: '中国东方航空',
      tailAccent: '#C8102E',
      model: 'A320',
      registration: 'B-8231',
      direction: 'DEP',
      counterpartIata: 'PEK',
      counterpartCity: '北京首都',
      terminal: 'T2',
      gateId: '228',
      checkinZone: 'T2-B',
      schedTimeStr: '10:35',
      estTimeStr: '10:35',
      statusZh: '开放值机',
      statusTone: 'cyan',
    },
    {
      scheduleId: 'flt-dep-t1',
      flightNumber: '9C8901',
      airlineIata: '9C',
      airlineNameZh: '春秋航空',
      tailAccent: '#008C45',
      model: 'A320',
      registration: 'B-8881',
      direction: 'DEP',
      counterpartIata: 'XMN',
      counterpartCity: '厦门',
      terminal: 'T1',
      gateId: '109',
      checkinZone: 'T1-A',
      schedTimeStr: '11:05',
      estTimeStr: '11:05',
      statusZh: '计划准点',
      statusTone: 'slate',
    },
    {
      scheduleId: 'flt-dep-cancelled',
      flightNumber: 'CA1502',
      airlineIata: 'CA',
      airlineNameZh: '中国国际航空',
      tailAccent: '#C8102E',
      model: 'B777',
      registration: 'B-2035',
      direction: 'DEP',
      counterpartIata: 'PEK',
      counterpartCity: '北京首都',
      terminal: 'T2',
      gateId: '230',
      checkinZone: 'T2-C',
      schedTimeStr: '10:50',
      estTimeStr: '10:50',
      statusZh: '取消',
      statusTone: 'rose',
    },
    {
      scheduleId: 'flt-arr-ignored',
      flightNumber: 'FM9102',
      airlineIata: 'FM',
      airlineNameZh: '上海航空',
      tailAccent: '#C8102E',
      model: 'B737',
      registration: 'B-5123',
      direction: 'ARR',
      counterpartIata: 'CAN',
      counterpartCity: '广州',
      terminal: 'T2',
      gateId: '234',
      checkinZone: 'T2-D',
      schedTimeStr: '10:40',
      estTimeStr: '10:40',
      statusZh: '计划准点',
      statusTone: 'slate',
    },
  ];

  it('finds valid HSR and metro transfer suggestions for an arriving aircraft', () => {
    const suggestions = findTransfersForAircraft(
      sampleAircraft,
      FALLBACK_AOH_TRAINS,
      metroBoard,
      morningShanghai,
    );

    expect(suggestions.length).toBeGreaterThanOrEqual(2);
    expect(suggestions.some((s) => s.kind === 'hsr')).toBe(true);
    expect(suggestions.some((s) => s.kind === 'metro')).toBe(true);

    for (const s of suggestions) {
      assertValidTransferSuggestion(s);
    }

    // Also verify T1 terminal pathing works cleanly
    const t1Suggestions = findTransfersForAircraft(
      { ...sampleAircraft, terminal: 'T1', gateId: '109' },
      FALLBACK_AOH_TRAINS,
      metroBoard,
      morningShanghai,
    );
    expect(t1Suggestions.length).toBeGreaterThanOrEqual(2);
    for (const s of t1Suggestions) {
      assertValidTransferSuggestion(s);
    }
  });

  it('finds valid departure flight and metro transfers for an HSR train while excluding cancelled/ARR flights', () => {
    const suggestions = findTransfersForHsr(
      sampleTrain,
      sampleFidsRows,
      metroBoard,
      morningShanghai,
    );

    const flightTransfers = suggestions.filter((s) => s.kind === 'flight');
    const metroTransfers = suggestions.filter((s) => s.kind === 'metro');

    expect(flightTransfers.map((f) => f.code)).toEqual(['MU5101', '9C8901']);
    expect(flightTransfers.some((f) => f.code === 'CA1502')).toBe(false);
    expect(flightTransfers.some((f) => f.code === 'FM9102')).toBe(false);
    expect(metroTransfers.length).toBeGreaterThanOrEqual(1);

    for (const s of suggestions) {
      assertValidTransferSuggestion(s);
    }
  });
});
