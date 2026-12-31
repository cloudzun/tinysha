import { describe, expect, it } from 'vitest';
import sampleAohTrainsJson from '../data/sample-aoh-trains-lite.json';
import sampleShaFlightsJson from '../data/sample-sha-flights.json';
import {
  getActiveBusScheduledTrips,
  getBusBoardRows,
  HONGQIAO_BUS_ROUTES,
  type BusHubId,
} from '../src/data/busSchedule';
import { getMetroStationBoard } from '../src/data/metroSchedule';
import {
  matchesTrainCode,
  resolveHsrLivery,
  splitTrainCodes,
  type AohTimetableSnapshot,
  type AohTrainLite,
} from '../src/data/hsrTrains';
import {
  HongqiaoTransitSimulator,
  resolveStationThroat,
  resolveTrainThroats,
} from '../src/sim/transitSim';
import type { VariFlightShaResponse } from '../src/data/variflight';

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

describe('Shanghai Metro & Suburban Airport Link 2026 schedules', () => {
  it('reflects Line 2 west extension (蟠祥路·国家会计学院) and Airport Link 05:45/22:55 schedule', () => {
    const board = getMetroStationBoard(new Date('2026-12-31T01:00:00.000Z')); // 09:00 Shanghai
    const line2West = board.find(
      (r) => r.lineId === 'line2' && r.station === '虹桥火车站' && r.terminus.includes('蟠祥路'),
    );
    expect(line2West).toBeDefined();
    expect(line2West?.firstTrain).toBe('06:07');

    const airportLinkOut = board.find(
      (r) => r.lineId === 'airport-link' && r.terminus === '浦东1号2号航站楼',
    );
    expect(airportLinkOut?.firstTrain).toBe('05:45');
    expect(airportLinkOut?.lastTrain).toBe('22:00');

    const airportLinkIn = board.find(
      (r) => r.lineId === 'airport-link' && r.terminus === '虹桥2号航站楼',
    );
    expect(airportLinkIn?.firstTrain).toBe('06:40');
    expect(airportLinkIn?.lastTrain).toBe('22:55');
  });
});

describe('Hongqiao bus hub expansion & road density cap', () => {
  it('covers 35 active unique bus routes across EAST_HUB, WEST_HUB, and T1_STOP (without discontinued 机场一线)', () => {
    expect(HONGQIAO_BUS_ROUTES.length).toBeGreaterThanOrEqual(35);
    expect(HONGQIAO_BUS_ROUTES.some((r) => r.routeNo === '机场一线')).toBe(false);

    const ids = HONGQIAO_BUS_ROUTES.map((r) => r.id);
    expect(new Set(ids).size).toBe(HONGQIAO_BUS_ROUTES.length);

    const counts: Record<BusHubId, number> = {
      EAST_HUB: 0,
      WEST_HUB: 0,
      T1_STOP: 0,
    };
    for (const route of HONGQIAO_BUS_ROUTES) {
      counts[route.hubId] += 1;
      expect(route.routeNo.trim().length).toBeGreaterThan(0);
      expect(route.terminus.trim().length).toBeGreaterThan(0);
      expect(route.headwayMin).toBeGreaterThan(0);
    }

    expect(counts.EAST_HUB).toBeGreaterThanOrEqual(8);
    expect(counts.WEST_HUB).toBeGreaterThanOrEqual(15);
    expect(counts.T1_STOP).toBeGreaterThanOrEqual(5);
  });

  it('returns full bus board rows and caps active scheduled bus trips to at most 16', () => {
    const peakTimes = [
      new Date('2026-12-07T00:00:00.000Z'), // 08:00 Shanghai
      new Date('2026-12-07T02:00:00.000Z'), // 10:00 Shanghai
      new Date('2026-12-07T06:00:00.000Z'), // 14:00 Shanghai
      new Date('2026-12-07T10:00:00.000Z'), // 18:00 Shanghai
    ];
    const corridorLengthsM = [2400, 2200, 2500, 2100, 2300];
    const pickRoadIdx = (hubId: BusHubId, routeIdx: number): number => {
      if (hubId === 'EAST_HUB') return routeIdx % 2;
      if (hubId === 'WEST_HUB') return 2 + (routeIdx % 2);
      return 4;
    };

    for (const ts of peakTimes) {
      const boardRows = getBusBoardRows(ts);
      expect(boardRows.length).toBe(HONGQIAO_BUS_ROUTES.length);

      const activeTrips = getActiveBusScheduledTrips(ts, corridorLengthsM, pickRoadIdx);
      expect(activeTrips.length).toBeGreaterThan(0);
      expect(activeTrips.length).toBeLessThanOrEqual(16);
    }

    // Overnight window also returns all routes on the board without exceeding road cap
    const overnight = new Date('2026-12-07T16:30:00.000Z'); // 00:30 Shanghai
    expect(getBusBoardRows(overnight).length).toBe(HONGQIAO_BUS_ROUTES.length);
    expect(getActiveBusScheduledTrips(overnight, corridorLengthsM, pickRoadIdx).length).toBeLessThanOrEqual(16);
  });
});

describe('User flight footprint dataset (sample-sha-flights.json)', () => {
  it('contains 853 flights with exactly 173 flown records and new cities DLU and LZH', () => {
    const dataset = sampleShaFlightsJson as unknown as VariFlightShaResponse;

    expect(dataset.count).toBe(853);
    expect(dataset.flights).toHaveLength(853);

    const flownFlights = dataset.flights.filter(
      (f) => typeof f.myFlownCount === 'number' && f.myFlownCount > 0,
    );
    expect(flownFlights).toHaveLength(173);
    for (const rec of flownFlights) {
      expect(typeof rec.myLastFlownDate).toBe('string');
      expect(rec.myLastFlownDate!.trim().length).toBeGreaterThan(0);
    }

    const dluFlights = dataset.flights.filter((f) => f.depCode === 'DLU' || f.arrCode === 'DLU');
    const lzhFlights = dataset.flights.filter((f) => f.depCode === 'LZH' || f.arrCode === 'LZH');
    expect(dluFlights.length).toBeGreaterThan(0);
    expect(lzhFlights.length).toBeGreaterThan(0);
    expect(dluFlights.some((f) => f.depCity.includes('大理') || f.arrCity.includes('大理'))).toBe(
      true,
    );
    expect(lzhFlights.some((f) => f.depCity.includes('柳州') || f.arrCity.includes('柳州'))).toBe(
      true,
    );
  });
});

describe('12306 daily refreshed HSR snapshot (sample-aoh-trains-lite.json)', () => {
  it('has >= 500 deduplicated trains with valid yard/track/gate and > 200 real emuNos', () => {
    const snapshot = sampleAohTrainsJson as unknown as AohTimetableSnapshot;

    expect(snapshot.totalCount).toBeGreaterThanOrEqual(500);
    expect(snapshot.trains).toHaveLength(snapshot.totalCount);

    const seenFullCodes = new Set<string>();
    const seenSplitCodes = new Set<string>();
    const validYards = new Set(['HIGH_SPEED', 'COMPREHENSIVE']);
    let withRealEmuCount = 0;

    for (const train of snapshot.trains) {
      expect(seenFullCodes.has(train.trainCode)).toBe(false);
      seenFullCodes.add(train.trainCode);

      const parts = splitTrainCodes(train.trainCode);
      expect(parts.length).toBeGreaterThanOrEqual(1);
      for (const part of parts) {
        expect(seenSplitCodes.has(part)).toBe(false);
        seenSplitCodes.add(part);
      }

      expect(validYards.has(train.yard)).toBe(true);
      expect(Number.isInteger(train.track)).toBe(true);
      expect(train.track).toBeGreaterThanOrEqual(1);
      expect(train.track).toBeLessThanOrEqual(30);
      expect(typeof train.gate).toBe('string');
      expect(train.gate.trim().length).toBeGreaterThan(0);

      if (Array.isArray(train.emuNos) && train.emuNos.length > 0) {
        withRealEmuCount += 1;
      }
    }

    expect(withRealEmuCount).toBeGreaterThan(200);
  });
});

function shanghaiDate(hh: number, mm: number, ss = 0): Date {
  // Shanghai is UTC+8; build ISO timestamp cleanly for 2026-12-13
  const ms = Date.UTC(2026, 11, 13, hh - 8, mm, ss);
  return new Date(ms);
}

describe('HSR throat resolution & schedule-driven physics engine', () => {
  it('maps adjacent stations accurately to NORTH and SOUTH throats (including Husuhu 苏州南 -> SOUTH)', () => {
    // Husuhu / Hukun South throat
    expect(resolveStationThroat('苏州南')).toBe('SOUTH');
    expect(resolveStationThroat('练塘')).toBe('SOUTH');
    expect(resolveStationThroat('上海松江')).toBe('SOUTH');
    expect(resolveStationThroat('盛泽')).toBe('SOUTH');
    expect(resolveStationThroat('湖州南浔')).toBe('SOUTH');
    expect(resolveStationThroat('湖州东')).toBe('SOUTH');
    expect(resolveStationThroat('嘉兴南')).toBe('SOUTH');
    expect(resolveStationThroat('杭州东')).toBe('SOUTH');
    // Fallback keyword protection: 苏州南站 must still resolve SOUTH, not NORTH
    expect(resolveStationThroat('苏州南站')).toBe('SOUTH');

    // Jinghu / Huning / Husutong North throat
    expect(resolveStationThroat('苏州北')).toBe('NORTH');
    expect(resolveStationThroat('苏州')).toBe('NORTH');
    expect(resolveStationThroat('苏州园区')).toBe('NORTH');
    expect(resolveStationThroat('常熟')).toBe('NORTH');
    expect(resolveStationThroat('太仓')).toBe('NORTH');
    expect(resolveStationThroat('昆山南')).toBe('NORTH');
    expect(resolveStationThroat('南京南')).toBe('NORTH');
    expect(resolveStationThroat('无锡东')).toBe('NORTH');

    // Yard fallback when unknown
    expect(resolveStationThroat('未知站')).toBeNull();
    expect(resolveStationThroat('未知站', 'HIGH_SPEED')).toBe('NORTH');
    expect(resolveStationThroat('未知站', 'COMPREHENSIVE')).toBe('SOUTH');
  });

  it('resolves train arriveThroat/departThroat by role and adjacent stations', () => {
    const origNorth: AohTrainLite = {
      trainCode: 'G2',
      trainClass: '高速',
      startStation: '上海虹桥',
      endStation: '北京南',
      role: 'ORIGINATING',
      aohArriveMin: null,
      aohDepartMin: 420,
      yard: 'HIGH_SPEED',
      track: 2,
      gate: 'A2 / B2',
      emuModel: 'CR400AF-BZ',
      carCount: 16,
      emuNos: ['CR400AF-BZ-2258'],
      nextStation: '苏州北',
    };
    expect(resolveTrainThroats(origNorth)).toEqual({
      arriveThroat: null,
      departThroat: 'NORTH',
    });

    // Husuhu train originating to Nanjing South via 苏州南 must depart SOUTH throat
    const origHusuhu: AohTrainLite = {
      ...origNorth,
      trainCode: 'C3602',
      endStation: '南京南',
      yard: 'COMPREHENSIVE',
      track: 24,
      nextStation: '苏州南',
    };
    expect(resolveTrainThroats(origHusuhu)).toEqual({
      arriveThroat: null,
      departThroat: 'SOUTH',
    });

    const termNorth: AohTrainLite = {
      trainCode: 'G1',
      trainClass: '高速',
      startStation: '北京南',
      endStation: '上海虹桥',
      role: 'TERMINATING',
      aohArriveMin: 600,
      aohDepartMin: null,
      yard: 'HIGH_SPEED',
      track: 5,
      gate: 'A5 / B5',
      emuModel: 'CR400BF-BZ',
      carCount: 16,
      emuNos: ['CR400BF-BZ-5262'],
      prevStation: '南京南',
    };
    expect(resolveTrainThroats(termNorth)).toEqual({
      arriveThroat: 'NORTH',
      departThroat: null,
    });

    const throughSN: AohTrainLite = {
      trainCode: 'G3144/G3145',
      trainClass: '高速',
      startStation: '上海松江',
      endStation: '太原南',
      role: 'THROUGH',
      aohArriveMin: 420,
      aohDepartMin: 434,
      yard: 'COMPREHENSIVE',
      track: 26,
      gate: 'A26 / B26',
      emuModel: 'CR400BF-A',
      carCount: 16,
      emuNos: ['CR400BFA5089'],
      prevStation: '上海松江',
      nextStation: '常熟',
    };
    expect(resolveTrainThroats(throughSN)).toEqual({
      arriveThroat: 'SOUTH',
      departThroat: 'NORTH',
    });
  });

  it('drives ORIGINATING trains deterministically from boarding to northward departure and fires depart callback', () => {
    const sim = new HongqiaoTransitSimulator();
    const departedCodes: string[] = [];
    sim.setCallbacks({ onHsrDepart: (t) => departedCodes.push(t.trainNo) });

    const g2: AohTrainLite = {
      trainCode: 'G2',
      trainClass: '高速',
      startStation: '上海虹桥',
      endStation: '北京南',
      role: 'ORIGINATING',
      aohArriveMin: null,
      aohDepartMin: 420, // 07:00
      yard: 'HIGH_SPEED',
      track: 2,
      gate: 'A2 / B2',
      emuModel: 'CR400AF-BZ',
      carCount: 16,
      emuNos: ['CR400AF-BZ-2258'],
      nextStation: '南京南',
    };

    // 15 min before departure: not yet at platform
    sim.applyHsrTimetable([g2], shanghaiDate(6, 45, 0));
    expect(sim.hsrTrains).toHaveLength(0);

    // 5 min before departure (06:55): BOARDING at platform facing NORTH
    sim.update(0.05, [], shanghaiDate(6, 55, 0));
    expect(sim.hsrTrains).toHaveLength(1);
    const boarding = sim.hsrTrains[0];
    expect(boarding.id).toBe('hsr-G2');
    expect(boarding.status).toBe('BOARDING');
    expect(boarding.direction).toBe('NORTH');
    expect(boarding.progress).toBeCloseTo(0.54, 4);
    expect(boarding.speedKmh).toBe(0);
    expect(boarding.arriveTimeStr).toBe('始发');
    expect(boarding.departTimeStr).toBe('07:00');
    expect(boarding.directionLabel).toContain('北上');
    const platformY = boarding.y;

    // 1 min after departure (07:01): DEPARTING northward (progress < 0.54, y increases)
    sim.update(0.05, [], shanghaiDate(7, 1, 0));
    expect(departedCodes).toEqual(['G2']);
    expect(sim.hsrTrains).toHaveLength(1);
    const dep1 = sim.hsrTrains[0];
    expect(dep1.status).toBe('DEPARTING');
    expect(dep1.direction).toBe('NORTH');
    expect(dep1.progress).toBeLessThan(0.54);
    expect(dep1.y).toBeGreaterThan(platformY);
    expect(dep1.speedKmh).toBeGreaterThan(0);

    // 2 min after departure (07:02): further north (y increases even more)
    sim.update(0.05, [], shanghaiDate(7, 2, 0));
    expect(sim.hsrTrains).toHaveLength(1);
    const dep2 = sim.hsrTrains[0];
    expect(dep2.status).toBe('DEPARTING');
    expect(dep2.progress).toBeLessThan(dep1.progress);
    expect(dep2.y).toBeGreaterThan(dep1.y);

    // 3 min after departure (07:03): exited viewport cleanly
    sim.update(0.05, [], shanghaiDate(7, 3, 0));
    expect(sim.hsrTrains).toHaveLength(0);
  });

  it('drives TERMINATING trains into platform, dwells, and despawns without ever departing through the station', () => {
    const sim = new HongqiaoTransitSimulator();
    const g1: AohTrainLite = {
      trainCode: 'G1',
      trainClass: '高速',
      startStation: '北京南',
      endStation: '上海虹桥',
      role: 'TERMINATING',
      aohArriveMin: 600, // 10:00
      aohDepartMin: null,
      yard: 'HIGH_SPEED',
      track: 5,
      gate: 'A5 / B5',
      emuModel: 'CR400BF-BZ',
      carCount: 16,
      emuNos: ['CR400BF-BZ-5262'],
      prevStation: '南京南',
    };

    // 1 min before arrival (09:59): ARRIVING from NORTH throat (progress < 0.54, heading SOUTH)
    sim.applyHsrTimetable([g1], shanghaiDate(9, 59, 0));
    expect(sim.hsrTrains).toHaveLength(1);
    const arr = sim.hsrTrains[0];
    expect(arr.status).toBe('ARRIVING');
    expect(arr.direction).toBe('SOUTH');
    expect(arr.progress).toBeLessThan(0.54);
    expect(arr.speedKmh).toBeGreaterThan(0);
    expect(arr.arriveTimeStr).toBe('10:00');
    expect(arr.departTimeStr).toBe('终到');
    expect(arr.directionLabel).toContain('北来终到');

    // 2 min after arrival (10:02): BOARDING/alighting at platform
    sim.update(0.05, [], shanghaiDate(10, 2, 0));
    expect(sim.hsrTrains).toHaveLength(1);
    const dwell = sim.hsrTrains[0];
    expect(dwell.status).toBe('BOARDING');
    expect(dwell.progress).toBeCloseTo(0.54, 4);
    expect(dwell.speedKmh).toBe(0);
    expect(dwell.direction).toBe('SOUTH');

    // Sweep every 30s from 09:57 to 10:15: NEVER departs or crosses south of platform
    for (let sec = -180; sec <= 900; sec += 30) {
      const totalSec = 10 * 3600 + sec;
      const hh = Math.floor(totalSec / 3600);
      const mm = Math.floor((totalSec % 3600) / 60);
      const ss = totalSec % 60;
      sim.update(0.05, [], shanghaiDate(hh, mm, ss));
      for (const tr of sim.hsrTrains) {
        expect(tr.status).not.toBe('DEPARTING');
        expect(tr.progress).toBeLessThanOrEqual(0.54 + 1e-6);
      }
    }

    // 10 min after arrival (10:10): cleanly despawned
    sim.update(0.05, [], shanghaiDate(10, 10, 0));
    expect(sim.hsrTrains).toHaveLength(0);
  });

  it('drives THROUGH trains from SOUTH throat -> platform dwell -> NORTH throat', () => {
    const sim = new HongqiaoTransitSimulator();
    const throughTrain: AohTrainLite = {
      trainCode: 'G3144/G3145',
      trainClass: '高速',
      startStation: '上海松江',
      endStation: '太原南',
      role: 'THROUGH',
      aohArriveMin: 420, // 07:00
      aohDepartMin: 434, // 07:14
      yard: 'COMPREHENSIVE',
      track: 26,
      gate: 'A26 / B26',
      emuModel: 'CR400BF-A',
      carCount: 16,
      emuNos: ['CR400BFA5089'],
      prevStation: '上海松江',
      nextStation: '常熟',
    };

    // 06:59 -> arriving from South throat (progress > 0.54, moving NORTH)
    sim.applyHsrTimetable([throughTrain], shanghaiDate(6, 59, 0));
    expect(sim.hsrTrains).toHaveLength(1);
    expect(sim.hsrTrains[0].status).toBe('ARRIVING');
    expect(sim.hsrTrains[0].progress).toBeGreaterThan(0.54);
    expect(sim.hsrTrains[0].direction).toBe('NORTH');
    expect(sim.hsrTrains[0].directionLabel).toBe('南来北往 · 经停');

    // 07:06 -> dwelling at platform
    sim.update(0.05, [], shanghaiDate(7, 6, 0));
    expect(sim.hsrTrains).toHaveLength(1);
    expect(sim.hsrTrains[0].status).toBe('BOARDING');
    expect(sim.hsrTrains[0].progress).toBeCloseTo(0.54, 4);
    expect(sim.hsrTrains[0].speedKmh).toBe(0);
    expect(sim.hsrTrains[0].direction).toBe('NORTH');

    // 07:15 -> departing via North throat (progress < 0.54, moving NORTH)
    sim.update(0.05, [], shanghaiDate(7, 15, 0));
    expect(sim.hsrTrains).toHaveLength(1);
    expect(sim.hsrTrains[0].status).toBe('DEPARTING');
    expect(sim.hsrTrains[0].progress).toBeLessThan(0.54);
    expect(sim.hsrTrains[0].direction).toBe('NORTH');
    expect(sim.hsrTrains[0].speedKmh).toBeGreaterThan(0);

    // 07:18 -> exited cleanly
    sim.update(0.05, [], shanghaiDate(7, 18, 0));
    expect(sim.hsrTrains).toHaveLength(0);
  });

  it('keeps train id and trackIndex stable across frames even as other trains enter and exit the same track', () => {
    const sim = new HongqiaoTransitSimulator();
    const base: Omit<AohTrainLite, 'trainCode' | 'aohDepartMin'> = {
      trainClass: '高速',
      startStation: '上海虹桥',
      endStation: '北京南',
      role: 'ORIGINATING',
      aohArriveMin: null,
      yard: 'HIGH_SPEED',
      track: 2,
      gate: 'A2 / B2',
      emuModel: 'CR400BF',
      carCount: 8,
      emuNos: [],
      nextStation: '苏州北',
    };
    const trains: AohTrainLite[] = [
      { ...base, trainCode: 'G100', aohDepartMin: 480 }, // 08:00 (active 07:50..08:02:30)
      { ...base, trainCode: 'G102', aohDepartMin: 484 }, // 08:04 (active 07:54..08:06:30)
      { ...base, trainCode: 'G104', aohDepartMin: 488 }, // 08:08 (active 07:58..08:10:30)
    ];

    // 07:55: G100 and G102 both active on preferred track 2 -> assigned distinct visual tracks
    sim.applyHsrTimetable(trains, shanghaiDate(7, 55, 0));
    expect(sim.hsrTrains).toHaveLength(2);
    const g102Init = sim.hsrTrains.find((t) => t.trainNo === 'G102')!;
    const g100Init = sim.hsrTrains.find((t) => t.trainNo === 'G100')!;
    expect(g102Init.id).toBe('hsr-G102');
    expect(g102Init.trackIndex).not.toBe(g100Init.trackIndex);

    // 07:59: G104 enters -> all 3 have unique tracks, G100 and G102 keep exact same id & trackIndex
    sim.update(0.05, [], shanghaiDate(7, 59, 0));
    expect(sim.hsrTrains).toHaveLength(3);
    expect(new Set(sim.hsrTrains.map((t) => t.trackIndex)).size).toBe(3);
    const g102Mid = sim.hsrTrains.find((t) => t.trainNo === 'G102')!;
    expect(g102Mid.id).toBe(g102Init.id);
    expect(g102Mid.trackIndex).toBe(g102Init.trackIndex);

    // 08:04: G100 has departed -> G102 STILL keeps its assigned trackIndex without jumping
    sim.update(0.05, [], shanghaiDate(8, 4, 30));
    const g102After = sim.hsrTrains.find((t) => t.trainNo === 'G102')!;
    expect(g102After.id).toBe(g102Init.id);
    expect(g102After.trackIndex).toBe(g102Init.trackIndex);
  });
});
