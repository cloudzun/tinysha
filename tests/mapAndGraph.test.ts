import { describe, expect, it } from 'vitest';
import {
  ARP_LAT,
  ARP_LON,
  CAMERA_PRESETS,
  latLonToWorld,
  NECC_CLOVER,
  RUNWAYS,
  SPOTTER_SPOT_POS,
  worldToLatLon,
} from '../src/world/hongqiaoMap';
import {
  findTaxiPath,
  GATES,
  TAKEOFF_LINEUP_NODES,
  TAXI_ADJ,
  TAXI_NODES,
} from '../src/sim/taxiGraph';

function countRunwayLinkEdges(nodeIds: string[]): number {
  let count = 0;
  for (let i = 0; i < nodeIds.length - 1; i++) {
    const edges = TAXI_ADJ.get(nodeIds[i]) ?? [];
    const edge = edges.find((e) => e.to === nodeIds[i + 1]);
    if (edge?.isRunwayLink) count++;
  }
  return count;
}

describe('Hongqiao coordinate projection', () => {
  it('maps the ARP reference point to (0, 0) and back accurately', () => {
    const origin = latLonToWorld(ARP_LAT, ARP_LON);
    expect(origin.x).toBeCloseTo(0, 10);
    expect(origin.y).toBeCloseTo(0, 10);

    const roundTrip = worldToLatLon(0, 0);
    expect(Math.abs(roundTrip.lat - ARP_LAT)).toBeLessThan(1e-6);
    expect(Math.abs(roundTrip.lon - ARP_LON)).toBeLessThan(1e-6);
  });

  it('round-trips latLonToWorld and worldToLatLon within 1e-6 degrees', () => {
    const samples = [
      { lat: 31.1965, lon: 121.3315 }, // T2 apron
      { lat: 31.1942, lon: 121.3425 }, // T1 apron
      { lat: 31.1940, lon: 121.3160 }, // Hongqiao Railway Station
      { lat: 31.1904, lon: 121.3005 }, // NECC Four-Leaf Clover
      { lat: 31.2130, lon: 121.3355 }, // Runway north end
      { lat: 31.1825, lon: 121.3370 }, // Runway south end
    ];

    for (const pt of samples) {
      const world = latLonToWorld(pt.lat, pt.lon);
      const back = worldToLatLon(world.x, world.y);
      expect(Math.abs(back.lat - pt.lat)).toBeLessThan(1e-6);
      expect(Math.abs(back.lon - pt.lon)).toBeLessThan(1e-6);
    }
  });
});

describe('Hongqiao landmark geometry & camera presets', () => {
  it('defines valid SPOTTER_SPOT_POS south of East Runway and NECC_CLOVER four-leaf geometry', () => {
    expect(Number.isFinite(SPOTTER_SPOT_POS.x)).toBe(true);
    expect(Number.isFinite(SPOTTER_SPOT_POS.y)).toBe(true);
    expect(SPOTTER_SPOT_POS.y).toBeLessThan(RUNWAYS[0].southEnd.y);
    expect(Math.abs(SPOTTER_SPOT_POS.x - RUNWAYS[0].southEnd.x)).toBeLessThan(200);

    expect(Number.isFinite(NECC_CLOVER.center.x)).toBe(true);
    expect(Number.isFinite(NECC_CLOVER.center.y)).toBe(true);
    expect(NECC_CLOVER.center.x).toBeLessThan(-2000);
    expect(NECC_CLOVER.radius).toBeGreaterThan(0);
    expect(NECC_CLOVER.petalAngleDeg).toEqual([45, 135, 225, 315]);
    expect(NECC_CLOVER.label).toContain('国家会展中心');
  });

  it('defines unique, well-formed CAMERA_PRESETS covering key hub viewpoints', () => {
    expect(CAMERA_PRESETS.length).toBeGreaterThanOrEqual(7);
    const ids = CAMERA_PRESETS.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const requiredId of ['overview', 't2', 'runways', 't1', 'hsr', 'hub', 'fbo']) {
      expect(ids).toContain(requiredId);
    }
    for (const preset of CAMERA_PRESETS) {
      expect(preset.label.trim().length).toBeGreaterThan(0);
      expect(Number.isFinite(preset.x)).toBe(true);
      expect(Number.isFinite(preset.y)).toBe(true);
      expect(preset.zoom).toBeGreaterThan(0);
    }
  });
});

describe('findTaxiPath', () => {
  it('finds valid contiguous paths from T2 and T1 gates to takeoff lineup nodes', () => {
    const t2Gate = GATES.find((g) => g.terminal === 'T2');
    const t1Gate = GATES.find((g) => g.terminal === 'T1');
    expect(t2Gate).toBeDefined();
    expect(t1Gate).toBeDefined();
    expect(TAXI_NODES.has(TAKEOFF_LINEUP_NODES.NORTH_36)).toBe(true);
    expect(TAXI_NODES.has(TAKEOFF_LINEUP_NODES.SOUTH_18)).toBe(true);

    const routes = [
      { start: t2Gate!.pushbackNodeId, end: TAKEOFF_LINEUP_NODES.NORTH_36 },
      { start: t2Gate!.pushbackNodeId, end: TAKEOFF_LINEUP_NODES.SOUTH_18 },
      { start: t1Gate!.pushbackNodeId, end: TAKEOFF_LINEUP_NODES.NORTH_36 },
      { start: t1Gate!.pushbackNodeId, end: TAKEOFF_LINEUP_NODES.SOUTH_18 },
    ];

    for (const { start, end } of routes) {
      const path = findTaxiPath(start, end, true);
      expect(path.length).toBeGreaterThanOrEqual(2);
      expect(path[0].id).toBe(start);
      expect(path[path.length - 1].id).toBe(end);

      for (let i = 0; i < path.length - 1; i++) {
        const neighbors = TAXI_ADJ.get(path[i].id) ?? [];
        expect(neighbors.some((e) => e.to === path[i + 1].id)).toBe(true);
      }
    }
  });

  it('penalizes longitudinal runway travel when avoidRunways is true', () => {
    const t2Gates = GATES.filter((g) => g.terminal === 'T2').sort((a, b) => a.y - b.y);
    expect(t2Gates.length).toBeGreaterThanOrEqual(2);

    const southT2Gate = t2Gates[0];
    const northT2Gate = t2Gates[t2Gates.length - 1];

    const safePath = findTaxiPath(
      northT2Gate.pushbackNodeId,
      TAKEOFF_LINEUP_NODES.NORTH_36,
      true,
    );
    const unrestrictedPath = findTaxiPath(
      northT2Gate.pushbackNodeId,
      TAKEOFF_LINEUP_NODES.NORTH_36,
      false,
    );

    expect(safePath.length).toBeGreaterThanOrEqual(2);
    expect(unrestrictedPath.length).toBeGreaterThanOrEqual(2);

    const safeRunwayLinks = countRunwayLinkEdges(safePath.map((n) => n.id));
    const unrestrictedRunwayLinks = countRunwayLinkEdges(unrestrictedPath.map((n) => n.id));
    expect(safeRunwayLinks).toBe(0);
    expect(safeRunwayLinks).toBeLessThanOrEqual(unrestrictedRunwayLinks);

    // Apron-to-apron route on T2 side with avoidRunways=true should never touch runway nodes
    const apronPath = findTaxiPath(southT2Gate.pushbackNodeId, northT2Gate.pushbackNodeId, true);
    expect(apronPath.length).toBeGreaterThanOrEqual(2);
    expect(apronPath.some((n) => n.kind === 'runway')).toBe(false);
  });

  it('returns an empty array for invalid node IDs and single-element array for identical valid node', () => {
    const validId = TAKEOFF_LINEUP_NODES.NORTH_36;
    expect(findTaxiPath('non-existent-start', validId)).toEqual([]);
    expect(findTaxiPath(validId, 'non-existent-end')).toEqual([]);
    expect(findTaxiPath('missing-a', 'missing-b')).toEqual([]);

    const sameNodePath = findTaxiPath(validId, validId);
    expect(sameNodePath).toHaveLength(1);
    expect(sameNodePath[0].id).toBe(validId);
  });
});
