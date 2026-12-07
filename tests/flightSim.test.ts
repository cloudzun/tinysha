import { describe, expect, it, vi } from 'vitest';
import { HongqiaoFlightSimulator } from '../src/sim/flightSim';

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

  it('handles triggerGoAround with callback, climb, and safe recovery back to APPROACH', () => {
    const sim = new HongqiaoFlightSimulator('NORTH_36');
    const onGoAround = vi.fn();
    sim.setCallbacks({ onGoAround });

    const approaching = sim.getAircraft().find((a) => a.phase === 'APPROACH');
    const parked = sim.getAircraft().find((a) => a.phase === 'PARKED');
    expect(approaching).toBeDefined();
    expect(parked).toBeDefined();

    // Non-approaching aircraft should reject go-around
    expect(sim.triggerGoAround(parked!.id)).toBe(false);

    // Approaching aircraft enters GO_AROUND
    const targetId = approaching!.id;
    expect(sim.triggerGoAround(targetId)).toBe(true);
    expect(approaching!.phase).toBe('GO_AROUND');
    expect(approaching!.goAroundCount).toBe(1);
    expect(onGoAround).toHaveBeenCalledTimes(1);
    expect(onGoAround).toHaveBeenCalledWith(expect.objectContaining({ id: targetId }));

    const initialAlt = approaching!.altitudeFt;
    // Step 4 seconds and confirm climb
    for (let i = 0; i < 40; i++) {
      sim.update(0.1);
    }
    const climbed = sim.getAircraft().find((a) => a.id === targetId);
    expect(climbed).toBeDefined();
    expect(climbed!.phase).toBe('GO_AROUND');
    expect(climbed!.altitudeFt).toBeGreaterThan(initialAlt);

    // Continue stepping until it exits pattern boundary and re-establishes APPROACH
    let recoveredToApproach = false;
    for (let i = 0; i < 1200; i++) {
      sim.update(0.1);
      const cur = sim.getAircraft().find((a) => a.id === targetId);
      if (cur && cur.phase === 'APPROACH') {
        recoveredToApproach = true;
        break;
      }
    }
    expect(recoveredToApproach).toBe(true);
  });

  it('holds departures at HOLD_SHORT under manual ATC mode until grantTakeoffClearance is issued', () => {
    const sim = new HongqiaoFlightSimulator('NORTH_36');
    expect(sim.isManualAtcMode()).toBe(false);
    sim.setManualAtcMode(true);
    expect(sim.isManualAtcMode()).toBe(true);

    // Advance simulation until a taxiing departure reaches HOLD_SHORT and awaits clearance
    let holdAc = sim.getAircraft().find((a) => a.phase === 'HOLD_SHORT');
    for (let i = 0; i < 3500 && !holdAc; i++) {
      sim.update(0.1);
      holdAc = sim.getAircraft().find((a) => a.phase === 'HOLD_SHORT');
    }
    expect(holdAc).toBeDefined();

    const holdId = holdAc!.id;
    // Step several more seconds: must remain at HOLD_SHORT waiting for manual clearance
    for (let i = 0; i < 50; i++) {
      sim.update(0.1);
    }
    const stillWaiting = sim.getAircraft().find((a) => a.id === holdId);
    expect(stillWaiting).toBeDefined();
    expect(stillWaiting!.phase).toBe('HOLD_SHORT');
    expect(stillWaiting!.awaitingTakeoffClearance).toBe(true);

    // Non-HOLD_SHORT aircraft should return false
    const parked = sim.getAircraft().find((a) => a.phase === 'PARKED');
    if (parked) {
      expect(sim.grantTakeoffClearance(parked.id)).toBe(false);
    }

    // Issue manual takeoff clearance and verify release into LINEUP / TAKEOFF
    expect(sim.grantTakeoffClearance(holdId)).toBe(true);
    let released = false;
    for (let i = 0; i < 400; i++) {
      const cur = sim.getAircraft().find((a) => a.id === holdId);
      if (!cur || cur.phase === 'LINEUP' || cur.phase === 'TAKEOFF' || cur.phase === 'CLIMB_OUT') {
        released = true;
        break;
      }
      sim.update(0.1);
    }
    expect(released).toBe(true);
  });

  it('toggles single-runway mode and logs dispatch events', () => {
    const sim = new HongqiaoFlightSimulator('NORTH_36');
    expect(sim.isSingleRunwayMode()).toBe(false);

    const beforeCount = sim.getDispatchLogs().length;
    sim.setSingleRunwayMode(true);
    expect(sim.isSingleRunwayMode()).toBe(true);
    expect(sim.getDispatchLogs().length).toBeGreaterThan(beforeCount);
    expect(sim.getDispatchLogs()[0].title).toContain('单跑道');

    sim.setSingleRunwayMode(false);
    expect(sim.isSingleRunwayMode()).toBe(false);
    expect(sim.getDispatchLogs()[0].title).toContain('双跑道');
  });

  it('expedites turnaround and pushback for a PARKED aircraft', () => {
    const sim = new HongqiaoFlightSimulator('NORTH_36');
    const parked = sim.getAircraft().find((a) => a.phase === 'PARKED');
    const taxiing = sim.getAircraft().find((a) => a.phase === 'TAXI_OUT');
    expect(parked).toBeDefined();
    expect(taxiing).toBeDefined();

    expect(sim.expeditePushback(taxiing!.id)).toBe(false);
    expect(sim.expeditePushback(parked!.id)).toBe(true);
    expect(parked!.dwellProgress).toBeGreaterThanOrEqual(0.95);

    // Advancing 1 second should finish turnaround and start PUSHBACK
    for (let i = 0; i < 10; i++) {
      sim.update(0.1);
    }
    expect(parked!.phase).toBe('PUSHBACK');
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
