import { describe, expect, it, vi } from 'vitest';
import type { VariFlightRecord } from '../src/data/variflight';
import { HongqiaoFlightSimulator } from '../src/sim/flightSim';

function createVariFlightRecord(overrides: Partial<VariFlightRecord> = {}): VariFlightRecord {
  return {
    flightNumber: 'MU5101',
    airlineName: '中国东方航空股份有限公司',
    airlineIata: 'MU',
    ftype: 'A333',
    genericModel: 'Airbus A330-343',
    registration: 'B-5374',
    rawAnum: 'B5374',
    direction: 'DEP',
    depCode: 'SHA',
    arrCode: 'PEK',
    depCity: '上海',
    arrCity: '北京',
    depAirport: '上海虹桥',
    arrAirport: '北京首都',
    terminal: 'T2',
    boardGate: '33',
    standGate: '233',
    checkinTable: 'C01-C14',
    isRemoteBridge: false,
    planTime: '2026-12-07 10:15:00',
    estTime: '2026-12-07 10:15:00',
    actualTime: '',
    outgateTime: '',
    ingateTime: '',
    flightState: '计划',
    boardState: '',
    delayReason: '',
    ontimeRate: '95%',
    aircraftAge: 6.5,
    ...overrides,
  };
}

describe('HongqiaoFlightSimulator', () => {
  it('seeds a realistic initial fleet with parked gates and active movements', () => {
    const sim = new HongqiaoFlightSimulator('NORTH_36');
    const fleet = sim.getAircraft();

    expect(fleet.length).toBeGreaterThanOrEqual(12);
    expect(fleet.length).toBeLessThanOrEqual(20);

    const parked = fleet.filter((a) => a.phase === 'PARKED');
    expect(parked.length).toBeGreaterThanOrEqual(10);

    const parkedGateIds = parked.map((a) => a.gateId);
    expect(new Set(parkedGateIds).size).toBe(parkedGateIds.length);
    for (const ac of parked) {
      expect(ac.gateId.length).toBeGreaterThan(0);
    }

    expect(fleet.some((a) => a.phase === 'APPROACH')).toBe(true);
    expect(fleet.some((a) => a.phase === 'TAXI_OUT')).toBe(true);
    expect(fleet.some((a) => a.phase === 'TAKEOFF')).toBe(true);
  });

  it('supports setSimNow and reseedForTime updating FIDS clock and data version', () => {
    const sim = new HongqiaoFlightSimulator('NORTH_36');
    const initialVersion = sim.getFidsDataVersion();
    const t1 = new Date('2026-12-07T00:00:00.000Z'); // 08:00 Shanghai
    const t2 = new Date('2026-12-07T06:00:00.000Z'); // 14:00 Shanghai

    sim.setSimNow(t1);
    sim.reseedForTime(t1);
    const v1 = sim.getFidsDataVersion();
    expect(v1).toBeGreaterThan(initialVersion);
    const rowsT1 = sim.getFidsRows();

    sim.reseedForTime(t2);
    const v2 = sim.getFidsDataVersion();
    expect(v2).toBeGreaterThan(v1);
    const rowsT2 = sim.getFidsRows();

    expect(rowsT1.length).toBeGreaterThan(0);
    expect(rowsT2.length).toBe(rowsT1.length);
    expect(rowsT2[0].schedTimeStr).not.toBe(rowsT1[0].schedTimeStr);
  });

  it('advances automated approach, landing, taxi, and takeoff state machines without manual ATC', () => {
    const sim = new HongqiaoFlightSimulator('NORTH_36');
    const onTouchdown = vi.fn();
    const onTakeoff = vi.fn();
    sim.setCallbacks({ onTouchdown, onTakeoff });

    const initialApproach = sim.getAircraft().find((a) => a.phase === 'APPROACH');
    const initialTakeoff = sim.getAircraft().find((a) => a.phase === 'TAKEOFF');
    const initialTaxiOut = sim.getAircraft().find((a) => a.phase === 'TAXI_OUT');
    expect(initialApproach).toBeDefined();
    expect(initialTakeoff).toBeDefined();
    expect(initialTaxiOut).toBeDefined();

    const approachId = initialApproach!.id;
    const takeoffId = initialTakeoff!.id;

    let initialTakeoffClimbed = false;
    let approachLandedAndTaxied = false;

    for (let i = 0; i < 3000; i++) {
      sim.update(0.1);

      const tk = sim.getAircraft().find((a) => a.id === takeoffId);
      if (!tk || tk.phase === 'CLIMB_OUT') {
        initialTakeoffClimbed = true;
      }

      const app = sim.getAircraft().find((a) => a.id === approachId);
      if (app && (app.phase === 'TAXI_IN' || app.phase === 'PARKED')) {
        approachLandedAndTaxied = true;
      }

      if (
        initialTakeoffClimbed &&
        approachLandedAndTaxied &&
        onTouchdown.mock.calls.length > 0 &&
        onTakeoff.mock.calls.length > 0
      ) {
        break;
      }
    }

    expect(initialTakeoffClimbed).toBe(true);
    expect(approachLandedAndTaxied).toBe(true);
    expect(onTouchdown).toHaveBeenCalled();
    expect(onTakeoff).toHaveBeenCalled();
  });

  it('passes myFlownCount and myLastFlownDate through applyVariFlightFlights and getFidsRows', () => {
    const sim = new HongqiaoFlightSimulator('NORTH_36');
    const refNow = new Date('2026-12-07T02:00:00.000Z'); // 10:00 Shanghai

    const records: VariFlightRecord[] = [
      createVariFlightRecord({
        flightNumber: 'MU5101',
        registration: 'B-5374',
        rawAnum: 'B5374',
        direction: 'DEP',
        depCode: 'SHA',
        arrCode: 'PEK',
        depCity: '上海',
        arrCity: '北京',
        boardGate: '33',
        standGate: '233',
        planTime: '2026-12-07 10:20:00',
        estTime: '2026-12-07 10:20:00',
        myFlownCount: 4,
        myLastFlownDate: '2025-11-22',
      }),
      createVariFlightRecord({
        flightNumber: 'FM9236',
        airlineName: '上海航空有限公司',
        airlineIata: 'FM',
        ftype: 'B738',
        genericModel: 'Boeing 737-89P',
        registration: 'B-1768',
        rawAnum: 'B1768',
        direction: 'ARR',
        depCode: 'DLU',
        arrCode: 'SHA',
        depCity: '大理',
        arrCity: '上海',
        boardGate: '48',
        standGate: '248',
        planTime: '2026-12-07 10:06:00',
        estTime: '2026-12-07 10:06:00',
        myFlownCount: 1,
        myLastFlownDate: '2024-05-03',
      }),
      createVariFlightRecord({
        flightNumber: 'HO1251',
        airlineName: '上海吉祥航空股份有限公司',
        airlineIata: 'HO',
        ftype: 'A320',
        genericModel: 'Airbus A320-214',
        registration: 'B-6717',
        rawAnum: 'B6717',
        direction: 'DEP',
        depCode: 'SHA',
        arrCode: 'SZX',
        depCity: '上海',
        arrCity: '深圳',
        boardGate: '60',
        standGate: '260',
        planTime: '2026-12-07 10:30:00',
        estTime: '2026-12-07 10:30:00',
      }),
    ];

    sim.applyVariFlightFlights(records, refNow);

    const fleet = sim.getAircraft();
    const depAc = fleet.find((a) => a.flightNumber === 'MU5101');
    const arrAc = fleet.find((a) => a.flightNumber === 'FM9236');
    const unflownAc = fleet.find((a) => a.flightNumber === 'HO1251');

    expect(depAc).toBeDefined();
    expect(depAc!.myFlownCount).toBe(4);
    expect(depAc!.myLastFlownDate).toBe('2025-11-22');

    expect(arrAc).toBeDefined();
    expect(arrAc!.myFlownCount).toBe(1);
    expect(arrAc!.myLastFlownDate).toBe('2024-05-03');

    expect(unflownAc).toBeDefined();
    expect(unflownAc!.myFlownCount).toBeUndefined();
    expect(unflownAc!.myLastFlownDate).toBeUndefined();

    const rows = sim.getFidsRows(refNow);
    const depRow = rows.find((r) => r.flightNumber === 'MU5101');
    const arrRow = rows.find((r) => r.flightNumber === 'FM9236');
    const unflownRow = rows.find((r) => r.flightNumber === 'HO1251');

    expect(depRow).toBeDefined();
    expect(depRow!.myFlownCount).toBe(4);
    expect(depRow!.myLastFlownDate).toBe('2025-11-22');

    expect(arrRow).toBeDefined();
    expect(arrRow!.myFlownCount).toBe(1);
    expect(arrRow!.myLastFlownDate).toBe('2024-05-03');

    expect(unflownRow).toBeDefined();
    expect(unflownRow!.myFlownCount).toBeUndefined();
    expect(unflownRow!.myLastFlownDate).toBeUndefined();
  });

  it('returns a 24-hour flight histogram covering hours 0..23 with positive total flights', () => {
    const sim = new HongqiaoFlightSimulator('NORTH_36');
    const histogram = sim.getHourlyFlightHistogram(new Date('2026-12-07T04:00:00.000Z'));

    expect(histogram).toHaveLength(24);
    expect(histogram.map((b) => b.hour)).toEqual(Array.from({ length: 24 }, (_, h) => h));

    let total = 0;
    for (const bucket of histogram) {
      expect(bucket.dep).toBeGreaterThanOrEqual(0);
      expect(bucket.arr).toBeGreaterThanOrEqual(0);
      total += bucket.dep + bucket.arr;
    }
    expect(total).toBeGreaterThan(0);
  });
});
