import { type Point2D, RUNWAYS } from '../world/hongqiaoMap';

export interface TaxiNode {
  id: string;
  x: number;
  y: number;
  kind: 'gate' | 'apron' | 'taxiway' | 'hold' | 'runway';
  label?: string;
}

export interface TaxiEdge {
  from: string;
  to: string;
  length: number;
  taxiwayName?: string;
}

export interface GateSpec {
  id: string;
  terminal: 'T1' | 'T2' | 'FBO';
  nodeId: string;
  pushbackNodeId: string;
  x: number;
  y: number;
  parkedHeading: number;
  isWidebodyCapable: boolean;
  isRemote?: boolean;
}

function rwy18LX(y: number): number {
  const r = RUNWAYS[0];
  const t = (r.northEnd.y - y) / (r.northEnd.y - r.southEnd.y);
  return r.northEnd.x + (r.southEnd.x - r.northEnd.x) * t;
}

function rwy18RX(y: number): number {
  const r = RUNWAYS[1];
  const t = (r.northEnd.y - y) / (r.northEnd.y - r.southEnd.y);
  return r.northEnd.x + (r.southEnd.x - r.northEnd.x) * t;
}

export const TAXI_NODES = new Map<string, TaxiNode>();
export const TAXI_ADJ = new Map<string, { to: string; dist: number; name?: string }[]>();
export const TAXI_SEGMENTS: { a: Point2D; b: Point2D; name?: string; isRunwayLink?: boolean }[] = [];
export const GATES: GateSpec[] = [];

function addNode(id: string, x: number, y: number, kind: TaxiNode['kind'], label?: string): void {
  TAXI_NODES.set(id, { id, x, y, kind, label });
  if (!TAXI_ADJ.has(id)) TAXI_ADJ.set(id, []);
}

function connect(aId: string, bId: string, name?: string, isRunwayLink = false): void {
  const a = TAXI_NODES.get(aId);
  const b = TAXI_NODES.get(bId);
  if (!a || !b) return;
  const dist = Math.hypot(b.x - a.x, b.y - a.y);
  TAXI_ADJ.get(aId)!.push({ to: bId, dist, name });
  TAXI_ADJ.get(bId)!.push({ to: aId, dist, name });
  TAXI_SEGMENTS.push({ a: { x: a.x, y: a.y }, b: { x: b.x, y: b.y }, name, isRunwayLink });
}

// Key Y-latitudes for Hongqiao taxiway spine
const Y_LEVELS = [1520, 1445, 1245, 1020, 650, 200, -250, -780, -1120, -1467, -1756, -1830];

// 1. Build parallel-tilted taxiway spines aligned to real runway azimuth (~2.5 deg):
//    T2L (rwy18RX - 245m), K (rwy18RX - 185m), H (rwy18RX - 105m),
//    R18R (18R/36L), C (center), R18L (18L/36R), A (rwy18LX + 165m)
for (const y of Y_LEVELS) {
  if (y <= 1280 && y >= -1500) {
    addNode(`K_${y}`, rwy18RX(y) - 185, y, 'taxiway', 'K');
    addNode(`H_${y}`, rwy18RX(y) - 105, y, 'taxiway', 'H');
  }
  if (y <= 1445 && y >= -1467) {
    addNode(`R18R_${y}`, rwy18RX(y), y, 'runway', '18R/36L');
  }
  if (y <= 1520 && y >= -1830) {
    const cx =
      (rwy18RX(Math.max(-1467, Math.min(1245, y))) +
        rwy18LX(Math.max(-1756, Math.min(1445, y)))) /
      2;
    addNode(`C_${y}`, cx, y, 'taxiway', 'C');
  }
  if (y <= 1445 && y >= -1756) {
    addNode(`R18L_${y}`, rwy18LX(y), y, 'runway', '18L/36R');
  }
  if (y <= 1520 && y >= -1830) {
    const lx = y > 1445 ? 19 : y < -1756 ? 171 : rwy18LX(y);
    addNode(`A_${y}`, lx + 165, y, 'taxiway', 'A');
  }
}

// Intermediate K node north of China Eastern Hangar for FBO south exit
addNode('K_-1380', rwy18RX(-1380) - 185, -1380, 'taxiway', 'K');

// Intermediate runway exit nodes for realistic angled rapid-exit geometry
addNode('R18L_200', rwy18LX(200), 200, 'runway', '18L/36R');
addNode('R18L_-250', rwy18LX(-250), -250, 'runway', '18L/36R');

// Connect vertical spines
function connectChain(prefix: string, ys: number[], name: string, isRunwayLink = false): void {
  for (let i = 0; i < ys.length - 1; i++) {
    const a = `${prefix}_${ys[i]}`;
    const b = `${prefix}_${ys[i + 1]}`;
    if (TAXI_NODES.has(a) && TAXI_NODES.has(b)) {
      connect(a, b, name, isRunwayLink);
    }
  }
}

const kSpineYs = [1245, 1020, 650, 200, -250, -780, -1120, -1380, -1467];
const hSpineYs = [1245, 1020, 650, 200, -250, -780, -1120, -1467];
connectChain('K', kSpineYs, 'K');
connectChain('H', hSpineYs, 'H');
connectChain('R18R', [1245, 1020, 650, 200, -250, -780, -1120, -1467], '18R/36L', true);
connectChain('C', Y_LEVELS, 'C');
connectChain('R18L', [1445, 1245, 1020, 650, 200, -250, -780, -1120, -1467, -1756], '18L/36R', true);
connectChain('A', Y_LEVELS, 'A');

// Crossovers between K <-> H
for (const y of hSpineYs) {
  connect(`K_${y}`, `H_${y}`, 'H-K');
}

// Crossovers between H <-> R18R <-> C <-> R18L <-> A
for (const y of [1245, 650, 200, -250, -780, -1467]) {
  connect(`H_${y}`, `R18R_${y}`, 'E', true);
  connect(`R18R_${y}`, `C_${y}`, 'E', true);
}
for (const y of [1445, 650, 200, -250, -780, -1467, -1756]) {
  connect(`C_${y}`, `R18L_${y}`, 'D', true);
  connect(`R18L_${y}`, `A_${y}`, 'D', true);
}

// Angled rapid-exit taxiway links (~30 deg) matching Hongqiao A1-A4 / B8 / C4 geometry
connect('R18L_650', 'C_1020', 'A1', true);
connect('R18L_200', 'C_650', 'A2', true);
connect('R18L_-250', 'C_-780', 'A3', true);
connect('R18L_-780', 'C_-1120', 'A4', true);
connect('R18R_650', 'H_1020', 'C1', true);
connect('R18R_-780', 'H_-1120', 'C4', true);

// North & South Perimeter bypasses (avoiding runways completely when needed)
connect('K_1245', 'C_1520', 'N-Bypass');
connect('H_1245', 'C_1520', 'N-Bypass');
connect('C_1520', 'A_1520', 'N-Bypass');

connect('K_-1467', 'C_-1830', 'S-Bypass');
connect('H_-1467', 'C_-1830', 'S-Bypass');
connect('C_-1830', 'A_-1830', 'S-Bypass');

// 2. T2 Apron Lane (tilted parallel to 18R/36L & K, cleanly east of T2 finger tips -555)
const t2LaneYs = [
  1020, 890, 765,
  590, 480, 370, 265,
  -25, -100, -175, -250, -325,
  -575, -675, -775, -875, -975,
];
for (const y of t2LaneYs) {
  addNode(`T2L_${y}`, rwy18RX(y) - 245, y, 'apron', 'T2-Apron');
}
for (let i = 0; i < t2LaneYs.length - 1; i++) {
  connect(`T2L_${t2LaneYs[i]}`, `T2L_${t2LaneYs[i + 1]}`, 'T2-Apron');
}

// Link T2 Apron Lane to Taxiway K
connect('T2L_1020', 'K_1020', 'T2-N');
connect('T2L_590', 'K_650', 'T2-N2');
connect('T2L_265', 'K_200', 'T2-C1');
connect('T2L_-250', 'K_-250', 'T2-C2');
connect('T2L_-775', 'K_-780', 'T2-S1');
connect('T2L_-975', 'K_-1120', 'T2-S2');

interface GateDefSeed {
  id: string;
  y: number;
  laneY: number;
  x: number;
  wide: boolean;
  remote?: boolean;
}

const T2_GATE_SEEDS: GateDefSeed[] = [
  // North remote stands (y = 760..1040)
  { id: '251', y: 1020, laneY: 1020, x: -760, wide: false, remote: true },
  { id: '252', y: 890, laneY: 890, x: -760, wide: false, remote: true },
  { id: '253', y: 765, laneY: 765, x: -760, wide: true, remote: true },
  // North bay (y = 260..600, north of OSM north finger y=80..118, east of x=-990)
  { id: '201', y: 590, laneY: 590, x: -780, wide: false },
  { id: '202', y: 480, laneY: 480, x: -780, wide: false },
  { id: '203', y: 370, laneY: 370, x: -780, wide: true },
  { id: '204', y: 265, laneY: 265, x: -780, wide: false },
  // Center bay (y = -20..-330, between north/south fingers, east of recessed wall x=-895..-879)
  { id: '205', y: -25, laneY: -25, x: -780, wide: true },
  { id: '206', y: -100, laneY: -100, x: -780, wide: true },
  { id: '207', y: -175, laneY: -175, x: -780, wide: false },
  { id: '208', y: -250, laneY: -250, x: -780, wide: true },
  { id: '209', y: -325, laneY: -325, x: -780, wide: false },
  // South bay (y = -570..-980, south of OSM south finger y=-457..-420, east of x=-954)
  { id: '210', y: -575, laneY: -575, x: -780, wide: true },
  { id: '211', y: -675, laneY: -675, x: -780, wide: false },
  { id: '212', y: -775, laneY: -775, x: -780, wide: true },
  { id: '213', y: -875, laneY: -875, x: -780, wide: false },
  { id: '214', y: -975, laneY: -975, x: -780, wide: false },
];

for (const g of T2_GATE_SEEDS) {
  const nodeId = `G_${g.id}`;
  const pushId = `T2L_${g.laneY}`;
  addNode(nodeId, g.x, g.y, 'gate', g.id);
  connect(nodeId, pushId, `Stand-${g.id}`);
  GATES.push({
    id: g.id,
    terminal: 'T2',
    nodeId,
    pushbackNodeId: pushId,
    x: g.x,
    y: g.y,
    parkedHeading: 270, // Nose facing West into T2
    isWidebodyCapable: g.wide,
    isRemote: g.remote,
  });
}

// 3. T1 Apron Lane (tilted parallel to 18L/36R) & T1 Gates (west of OSM 1号航站楼 minX = 673.5)
const t1LaneYs = [250, 140, 30, -80, -230, -350, -470, -580];
for (const y of t1LaneYs) {
  addNode(`T1L_${y}`, rwy18LX(y) + 425, y, 'apron', 'T1-Apron');
}
for (let i = 0; i < t1LaneYs.length - 1; i++) {
  connect(`T1L_${t1LaneYs[i]}`, `T1L_${t1LaneYs[i + 1]}`, 'T1-Apron');
}
connect('T1L_250', 'A_200', 'T1-N');
connect('T1L_-230', 'A_-250', 'T1-C');
connect('T1L_-580', 'A_-780', 'T1-S');

const T1_GATE_SEEDS: GateDefSeed[] = [
  { id: '101', y: 250, laneY: 250, x: 620, wide: false },
  { id: '102', y: 140, laneY: 140, x: 620, wide: true },
  { id: '103', y: 30, laneY: 30, x: 620, wide: false },
  { id: '104', y: -80, laneY: -80, x: 620, wide: true },
  { id: '105', y: -230, laneY: -230, x: 625, wide: true },
  { id: '106', y: -350, laneY: -350, x: 625, wide: false },
  { id: '107', y: -470, laneY: -470, x: 620, wide: false },
  { id: '108', y: -580, laneY: -580, x: 615, wide: true },
];

for (const g of T1_GATE_SEEDS) {
  const nodeId = `G_${g.id}`;
  const pushId = `T1L_${g.laneY}`;
  addNode(nodeId, g.x, g.y, 'gate', g.id);
  connect(nodeId, pushId, `Stand-${g.id}`);
  GATES.push({
    id: g.id,
    terminal: 'T1',
    nodeId,
    pushbackNodeId: pushId,
    x: g.x,
    y: g.y,
    parkedHeading: 90, // Nose facing East into T1
    isWidebodyCapable: g.wide,
  });
}

// 4. Hongqiao Business Aviation Base (FBO) Apron & Stands (south of T2, clear of OSM towers & MU hangar)
const fboLaneYs = [-1240, -1320, -1400];
for (const y of fboLaneYs) {
  addNode(`FBOL_${y}`, -675, y, 'apron', 'FBO-Apron');
}
connect('FBOL_-1240', 'FBOL_-1320', 'FBO-Apron');
connect('FBOL_-1320', 'FBOL_-1400', 'FBO-Apron');
connect('T2L_-975', 'FBOL_-1240', 'FBO-Link');
connect('FBOL_-1240', 'K_-1120', 'FBO-N');
connect('FBOL_-1400', 'K_-1380', 'FBO-S');

for (let i = 0; i < fboLaneYs.length; i++) {
  const y = fboLaneYs[i];
  const id = `FBO${i + 1}`;
  const nodeId = `G_${id}`;
  const pushId = `FBOL_${y}`;
  addNode(nodeId, -765, y, 'gate', id);
  connect(nodeId, pushId, `Stand-${id}`);
  GATES.push({
    id,
    terminal: 'FBO',
    nodeId,
    pushbackNodeId: pushId,
    x: -765,
    y,
    parkedHeading: 270,
    isWidebodyCapable: false,
    isRemote: true,
  });
}

/**
 * Shortest-path Dijkstra between two graph node IDs.
 * Optionally penalizes runway nodes so taxiing traffic routes via parallel taxiways
 * instead of driving down active runways.
 */
export function findTaxiPath(
  startId: string,
  endId: string,
  avoidRunways = true,
): TaxiNode[] {
  if (startId === endId) {
    const n = TAXI_NODES.get(startId);
    return n ? [n] : [];
  }

  const dist = new Map<string, number>();
  const prev = new Map<string, string>();
  const visited = new Set<string>();
  const queue: string[] = [startId];
  dist.set(startId, 0);

  while (queue.length > 0) {
    let bestIdx = 0;
    let bestD = dist.get(queue[0]) ?? Infinity;
    for (let i = 1; i < queue.length; i++) {
      const d = dist.get(queue[i]) ?? Infinity;
      if (d < bestD) {
        bestD = d;
        bestIdx = i;
      }
    }
    const u = queue.splice(bestIdx, 1)[0];
    if (visited.has(u)) continue;
    visited.add(u);
    if (u === endId) break;

    const neighbors = TAXI_ADJ.get(u) ?? [];
    for (const edge of neighbors) {
      if (visited.has(edge.to)) continue;
      const toNode = TAXI_NODES.get(edge.to);
      if (!toNode) continue;

      let penalty = 1;
      if (avoidRunways && toNode.kind === 'runway' && edge.to !== endId && edge.to !== startId) {
        penalty = 8;
      }
      const alt = bestD + edge.dist * penalty;
      if (alt < (dist.get(edge.to) ?? Infinity)) {
        dist.set(edge.to, alt);
        prev.set(edge.to, u);
        queue.push(edge.to);
      }
    }
  }

  const path: TaxiNode[] = [];
  let cur: string | undefined = endId;
  while (cur) {
    const node = TAXI_NODES.get(cur);
    if (node) path.unshift(node);
    if (cur === startId) break;
    cur = prev.get(cur);
  }
  return path.length > 0 && path[0].id === startId ? path : [];
}
