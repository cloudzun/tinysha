import { describe, expect, it } from 'vitest';
import sampleAohTrainsJson from '../data/sample-aoh-trains-lite.json';
import sampleShaFlightsJson from '../data/sample-sha-flights.json';
import {
  getActiveBusScheduledTrips,
  getBusBoardRows,
  HONGQIAO_BUS_ROUTES,
  type BusHubId,
} from '../src/data/busSchedule';
import {
  matchesTrainCode,
  resolveHsrLivery,
  splitTrainCodes,
  type AohTimetableSnapshot,
} from '../src/data/hsrTrains';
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

describe('Hongqiao bus hub expansion & road density cap', () => {
  it('covers at least 36 unique bus routes across EAST_HUB, WEST_HUB, and T1_STOP', () => {
    expect(HONGQIAO_BUS_ROUTES.length).toBeGreaterThanOrEqual(36);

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
