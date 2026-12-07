import {
  OSM_BUILDINGS,
  OSM_STANDS,
  OSM_TAXIWAYS,
  type Point2D,
  projectOntoRunway,
  RUNWAYS,
  runwayPointFromEnd,
} from '../world/hongqiaoMap';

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
  boardGate?: string;
  terminal: 'T1' | 'T2' | 'FBO';
  nodeId: string;
  pushbackNodeId: string;
  x: number;
  y: number;
  nosePos?: Point2D;
  parkedHeading: number;
  isWidebodyCapable: boolean;
  isRemote?: boolean;
  isIntl?: boolean;
  wallAnchor?: Point2D;
}

export interface HoldShortBarSpec {
  x: number;
  y: number;
  /** Heading (deg) pointing perpendicular along taxiway toward the runway. */
  headingDeg: number;
  width: number;
  rwyId: string;
}

export const TAXI_NODES = new Map<string, TaxiNode>();
export const TAXI_ADJ = new Map<
  string,
  { to: string; dist: number; name?: string; isRunwayLink?: boolean }[]
>();
export const TAXI_SEGMENTS: { a: Point2D; b: Point2D; name?: string; isRunwayLink?: boolean }[] = [];
export const GATES: GateSpec[] = [];
export const HOLD_SHORT_BARS: HoldShortBarSpec[] = [];

function distPt(a: Point2D, b: Point2D): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

function projSeg(
  p: Point2D,
  a: Point2D,
  b: Point2D,
): { t: number; d: number; q: Point2D } {
  const vx = b.x - a.x;
  const vy = b.y - a.y;
  const l2 = vx * vx + vy * vy;
  if (l2 < 1e-6) return { t: 0, d: distPt(p, a), q: a };
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * vx + (p.y - a.y) * vy) / l2));
  const q = { x: a.x + t * vx, y: a.y + t * vy };
  return { t, d: distPt(p, q), q };
}

function segCross(
  a: Point2D,
  b: Point2D,
  c: Point2D,
  d: Point2D,
): { t: number; u: number; p: Point2D } | null {
  const rx = b.x - a.x;
  const ry = b.y - a.y;
  const sx = d.x - c.x;
  const sy = d.y - c.y;
  const denom = rx * sy - ry * sx;
  if (Math.abs(denom) < 1e-6) return null;
  const qpx = c.x - a.x;
  const qpy = c.y - a.y;
  const t = (qpx * sy - qpy * sx) / denom;
  const u = (qpx * ry - qpy * rx) / denom;
  if (t >= -0.001 && t <= 1.001 && u >= -0.001 && u <= 1.001) {
    const tc = Math.max(0, Math.min(1, t));
    const uc = Math.max(0, Math.min(1, u));
    return { t: tc, u: uc, p: { x: a.x + tc * rx, y: a.y + tc * ry } };
  }
  return null;
}

function nearestOnPolygon(p: Point2D, ring: Point2D[]): Point2D | undefined {
  if (ring.length < 2) return undefined;
  let bestD = Infinity;
  let bestQ: Point2D | undefined;
  for (let i = 0; i < ring.length - 1; i++) {
    const pr = projSeg(p, ring[i], ring[i + 1]);
    if (pr.d < bestD) {
      bestD = pr.d;
      bestQ = pr.q;
    }
  }
  return bestQ;
}

function addNodeInternal(
  id: string,
  x: number,
  y: number,
  kind: TaxiNode['kind'],
  label?: string,
): void {
  TAXI_NODES.set(id, { id, x, y, kind, label });
}

function connectInternal(
  aId: string,
  bId: string,
  name?: string,
  isRunwayLink = false,
): void {
  if (aId === bId) return;
  const a = TAXI_NODES.get(aId);
  const b = TAXI_NODES.get(bId);
  if (!a || !b) return;
  const d = distPt(a, b);
  if (d < 0.2) return;

  const listA = TAXI_ADJ.get(aId) ?? [];
  if (!listA.some((e) => e.to === bId)) {
    listA.push({ to: bId, dist: d, name, isRunwayLink });
    TAXI_ADJ.set(aId, listA);
  }
  const listB = TAXI_ADJ.get(bId) ?? [];
  if (!listB.some((e) => e.to === aId)) {
    listB.push({ to: aId, dist: d, name, isRunwayLink });
    TAXI_ADJ.set(bId, listB);
  }
  TAXI_SEGMENTS.push({ a: { x: a.x, y: a.y }, b: { x: b.x, y: b.y }, name, isRunwayLink });
}

interface RawSegment {
  kind: 'taxiway' | 'runway';
  rwyIdx: number; // -1 for taxiways, 0 for 18L/36R, 1 for 18R/36L
  ref: string;
  a: Point2D;
  b: Point2D;
  splits: { t: number; p: Point2D }[];
}

function buildOsmGraph(): void {
  const segs: RawSegment[] = [];

  for (const tw of OSM_TAXIWAYS) {
    for (let i = 0; i < tw.points.length - 1; i++) {
      segs.push({
        kind: 'taxiway',
        rwyIdx: -1,
        ref: tw.ref,
        a: tw.points[i],
        b: tw.points[i + 1],
        splits: [],
      });
    }
  }

  RUNWAYS.forEach((rwy, rwyIdx) => {
    const L = distPt(rwy.northEnd, rwy.southEnd);
    const nSteps = Math.max(1, Math.ceil(L / 60));
    let prev = rwy.northEnd;
    for (let k = 1; k <= nSteps; k++) {
      const f = k / nSteps;
      const cur = {
        x: rwy.northEnd.x + (rwy.southEnd.x - rwy.northEnd.x) * f,
        y: rwy.northEnd.y + (rwy.southEnd.y - rwy.northEnd.y) * f,
      };
      segs.push({
        kind: 'runway',
        rwyIdx,
        ref: rwy.id,
        a: prev,
        b: cur,
        splits: [],
      });
      prev = cur;
    }
  });

  // Split segment-segment crossings and <3.5m T-junction snaps
  for (let i = 0; i < segs.length; i++) {
    const s1 = segs[i];
    for (let j = i + 1; j < segs.length; j++) {
      const s2 = segs[j];
      const cr = segCross(s1.a, s1.b, s2.a, s2.b);
      if (cr) {
        if (cr.t > 0.01 && cr.t < 0.99) s1.splits.push({ t: cr.t, p: cr.p });
        if (cr.u > 0.01 && cr.u < 0.99) s2.splits.push({ t: cr.u, p: cr.p });
      }
      for (const pt of [s1.a, s1.b]) {
        const pr = projSeg(pt, s2.a, s2.b);
        if (pr.d < 3.5 && pr.t > 0.02 && pr.t < 0.98) {
          s2.splits.push({ t: pr.t, p: pt });
        }
      }
      for (const pt of [s2.a, s2.b]) {
        const pr = projSeg(pt, s1.a, s1.b);
        if (pr.d < 3.5 && pr.t > 0.02 && pr.t < 0.98) {
          s1.splits.push({ t: pr.t, p: pt });
        }
      }
    }
  }

  interface TempNode {
    x: number;
    y: number;
    onRwy0: boolean;
    onRwy1: boolean;
    refs: string[];
  }
  const tempNodes: TempNode[] = [];
  const tempEdges: { u: number; v: number; ref: string; isRunwaySeg: boolean }[] = [];

  const snapNode = (p: Point2D, rwyIdx: number, ref: string): number => {
    for (let i = 0; i < tempNodes.length; i++) {
      if (distPt(tempNodes[i], p) < 3.5) {
        if (rwyIdx === 0) tempNodes[i].onRwy0 = true;
        if (rwyIdx === 1) tempNodes[i].onRwy1 = true;
        if (ref && !tempNodes[i].refs.includes(ref)) tempNodes[i].refs.push(ref);
        return i;
      }
    }
    tempNodes.push({
      x: Math.round(p.x * 10) / 10,
      y: Math.round(p.y * 10) / 10,
      onRwy0: rwyIdx === 0,
      onRwy1: rwyIdx === 1,
      refs: ref ? [ref] : [],
    });
    return tempNodes.length - 1;
  };

  for (const s of segs) {
    const pts = [
      { t: 0, p: s.a },
      ...s.splits.sort((a, b) => a.t - b.t),
      { t: 1, p: s.b },
    ];
    let prevIdx = snapNode(pts[0].p, s.rwyIdx, s.ref);
    for (let k = 1; k < pts.length; k++) {
      const curIdx = snapNode(pts[k].p, s.rwyIdx, s.ref);
      if (prevIdx !== curIdx) {
        tempEdges.push({
          u: prevIdx,
          v: curIdx,
          ref: s.ref,
          isRunwaySeg: s.kind === 'runway',
        });
      }
      prevIdx = curIdx;
    }
  }

  // Keep only the largest connected component
  const tempAdj = new Map<number, number[]>();
  for (const e of tempEdges) {
    const lu = tempAdj.get(e.u) ?? [];
    lu.push(e.v);
    tempAdj.set(e.u, lu);
    const lv = tempAdj.get(e.v) ?? [];
    lv.push(e.u);
    tempAdj.set(e.v, lv);
  }

  const visited = new Set<number>();
  let mainComp: number[] = [];
  for (let i = 0; i < tempNodes.length; i++) {
    if (visited.has(i)) continue;
    const queue = [i];
    visited.add(i);
    const comp: number[] = [];
    while (queue.length > 0) {
      const u = queue.shift()!;
      comp.push(u);
      for (const v of tempAdj.get(u) ?? []) {
        if (!visited.has(v)) {
          visited.add(v);
          queue.push(v);
        }
      }
    }
    if (comp.length > mainComp.length) mainComp = comp;
  }

  const mainSet = new Set(mainComp);
  const idMap = new Map<number, string>();
  for (const idx of mainComp) {
    const n = tempNodes[idx];
    const id = `osm_${idx}`;
    idMap.set(idx, id);
    const onRunway = n.onRwy0 || n.onRwy1;
    const kind: TaxiNode['kind'] = onRunway
      ? 'runway'
      : n.refs.some((r) => /^(M|Y|L0|L1)/.test(r))
        ? 'apron'
        : 'taxiway';
    addNodeInternal(id, n.x, n.y, kind, n.refs[0]);
  }

  for (const e of tempEdges) {
    if (!mainSet.has(e.u) || !mainSet.has(e.v)) continue;
    const aId = idMap.get(e.u)!;
    const bId = idMap.get(e.v)!;
    connectInternal(aId, bId, e.ref || undefined, e.isRunwaySeg);
  }
}

buildOsmGraph();

/**
 * Split the closest non-runway OSM apron segment (or snap to existing node)
 * so every stand lead-in stub connects smoothly right onto the visible yellow taxilane.
 */
function ensureApronAttachNode(target: Point2D, desiredRefPrefix?: RegExp): string {
  // First try an exact/very close existing non-runway node (< 14m)
  let bestNodeId = '';
  let bestNodeDist = Infinity;
  for (const node of TAXI_NODES.values()) {
    if (node.kind === 'runway' || node.kind === 'gate') continue;
    if (desiredRefPrefix && node.label && !desiredRefPrefix.test(node.label)) continue;
    const d = distPt(node, target);
    if (d < bestNodeDist) {
      bestNodeDist = d;
      bestNodeId = node.id;
    }
  }
  if (bestNodeDist < 12 && bestNodeId) {
    return bestNodeId;
  }

  // Otherwise split closest taxiway/apron edge so aircraft turn cleanly at 90° off the taxilane
  let bestEdge: { u: string; v: string; q: Point2D; d: number; name?: string } | null = null;
  for (const [uId, edges] of TAXI_ADJ.entries()) {
    const u = TAXI_NODES.get(uId)!;
    if (u.kind === 'runway' || u.kind === 'gate') continue;
    for (const edge of edges) {
      if (edge.isRunwayLink) continue;
      if (uId >= edge.to) continue;
      const v = TAXI_NODES.get(edge.to)!;
      if (v.kind === 'runway' || v.kind === 'gate') continue;
      if (desiredRefPrefix && edge.name && !desiredRefPrefix.test(edge.name)) continue;
      const pr = projSeg(target, u, v);
      if (!bestEdge || pr.d < bestEdge.d) {
        bestEdge = { u: uId, v: edge.to, q: pr.q, d: pr.d, name: edge.name };
      }
    }
  }

  if (bestEdge && bestEdge.d < 160) {
    const u = TAXI_NODES.get(bestEdge.u)!;
    const v = TAXI_NODES.get(bestEdge.v)!;
    if (distPt(bestEdge.q, u) < 10) return u.id;
    if (distPt(bestEdge.q, v) < 10) return v.id;

    const splitId = `apron_split_${TAXI_NODES.size}`;
    addNodeInternal(splitId, bestEdge.q.x, bestEdge.q.y, 'apron', bestEdge.name);

    // Replace u <-> v with u <-> splitId <-> v
    const adjU = TAXI_ADJ.get(bestEdge.u);
    if (adjU) {
      TAXI_ADJ.set(
        bestEdge.u,
        adjU.filter((e) => e.to !== bestEdge!.v),
      );
    }
    const adjV = TAXI_ADJ.get(bestEdge.v);
    if (adjV) {
      TAXI_ADJ.set(
        bestEdge.v,
        adjV.filter((e) => e.to !== bestEdge!.u),
      );
    }
    connectInternal(bestEdge.u, splitId, bestEdge.name, false);
    connectInternal(splitId, bestEdge.v, bestEdge.name, false);
    return splitId;
  }

  // Fallback without desiredRefPrefix filter
  if (desiredRefPrefix) return ensureApronAttachNode(target);
  return bestNodeId;
}

const t2Building = OSM_BUILDINGS.find((b) => b.name.includes('2号航站楼') || b.id === 'way/70364442');
const t1Building = OSM_BUILDINGS.find((b) => b.name.includes('1号航站楼') || b.id === 'way/93184730');
const t2Ring = t2Building?.rings[0] ?? [];
const t1Ring = t1Building?.rings[0] ?? [];

const WIDEBODY_STANDS = new Set([
  '228', '229', '230', '233', '234', '237', '238', '240',
  '246', '248', '250',
  '257', '258', '259', '260', '263', '264', '267', '268', '270',
  '214', '216', '281', '283',
  '109', '110', '111', '114', '115', '120', '121', '318', '320',
]);

function ptInRing(p: Point2D, ring: Point2D[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i].x;
    const yi = ring[i].y;
    const xj = ring[j].x;
    const yj = ring[j].y;
    if ((yi > p.y) !== (yj > p.y) && p.x < ((xj - xi) * (p.y - yi)) / (yj - yi || 1e-9) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

for (const st of OSM_STANDS) {
  const ring = st.terminal === 'T2' ? t2Ring : st.terminal === 'T1' ? t1Ring : [];
  const wallAnchor =
    !st.isRemote && ring.length > 1
      ? nearestOnPolygon(st.gatePos ?? st.nose, ring)
      : undefined;

  // Derive exact parked heading from final OSM lead-in segment entering st.nose
  let parkedHeading = 270;
  if (st.leadIn.length >= 2) {
    const pPre = st.leadIn[st.leadIn.length - 2];
    const pLast = st.leadIn[st.leadIn.length - 1];
    if (distPt(pPre, pLast) > 0.5) {
      parkedHeading = ((Math.atan2(pLast.x - pPre.x, pLast.y - pPre.y) * 180) / Math.PI + 360) % 360;
    }
  } else if (wallAnchor && distPt(st.nose, wallAnchor) > 1) {
    parkedHeading =
      ((Math.atan2(wallAnchor.x - st.nose.x, wallAnchor.y - st.nose.y) * 180) / Math.PI + 360) % 360;
  }

  const rad = (parkedHeading * Math.PI) / 180;
  const fx = Math.sin(rad);
  const fy = Math.cos(rad);

  // Back aircraft fuselage center ~19m behind nosewheel stop, maintaining >=32m wall clearance
  let backDist = 19;
  let gx = st.nose.x - fx * backDist;
  let gy = st.nose.y - fy * backDist;
  while (
    backDist < 36 &&
    ((wallAnchor && distPt({ x: gx, y: gy }, wallAnchor) < 32) ||
      (ring.length > 2 && ptInRing({ x: gx, y: gy }, ring)))
  ) {
    backDist += 2;
    gx = st.nose.x - fx * backDist;
    gy = st.nose.y - fy * backDist;
  }

  const attachPt = st.leadIn[0] ?? { x: gx - fx * 35, y: gy - fy * 35 };
  const pushNodeId = ensureApronAttachNode(attachPt);

  // Build intermediate curved lead-in nodes between attachPt and gate center
  let prevId = pushNodeId;
  let prevPt: Point2D = TAXI_NODES.get(pushNodeId) ?? attachPt;
  for (let i = 0; i < st.leadIn.length - 1; i++) {
    const pt = st.leadIn[i];
    if (distPt(prevPt, pt) < 12) continue;
    if (distPt(pt, { x: gx, y: gy }) < 12) continue;
    // Skip any point already past gate center along forward heading
    if ((pt.x - gx) * fx + (pt.y - gy) * fy > 2) continue;
    const midId = `lead_${st.ref}_${i}`;
    addNodeInternal(midId, pt.x, pt.y, 'apron', `Stand-${st.ref}`);
    connectInternal(prevId, midId, `Stand-${st.ref}`, false);
    prevId = midId;
    prevPt = pt;
  }

  const gateNodeId = `G_${st.ref}`;
  addNodeInternal(gateNodeId, gx, gy, 'gate', st.ref);
  connectInternal(prevId, gateNodeId, `Stand-${st.ref}`, false);

  // Visual-only final yellow lead-in strip reaching nosewheel stop mark at st.nose
  if (distPt({ x: gx, y: gy }, st.nose) > 1) {
    TAXI_SEGMENTS.push({
      a: { x: gx, y: gy },
      b: { x: st.nose.x, y: st.nose.y },
      name: `Stand-${st.ref}`,
      isRunwayLink: false,
    });
  }

  GATES.push({
    id: st.ref,
    boardGate: st.boardGate || undefined,
    terminal: st.terminal,
    nodeId: gateNodeId,
    pushbackNodeId: pushNodeId,
    x: gx,
    y: gy,
    nosePos: st.nose,
    parkedHeading,
    isWidebodyCapable: WIDEBODY_STANDS.has(st.ref),
    isRemote: st.isRemote,
    isIntl: st.isIntl,
    wallAnchor,
  });
}

// Discover closest real OSM runway nodes for 36L / 18R takeoff lineup and 36R / 18L rapid exits
function findClosestRunwayNode(rwyIdx: number, target: Point2D): string {
  const rwy = RUNWAYS[rwyIdx];
  let bestId = '';
  let bestScore = Infinity;
  for (const n of TAXI_NODES.values()) {
    if (n.kind !== 'runway') continue;
    const pr = projectOntoRunway(rwy, n);
    if (Math.abs(pr.lateral) > 4.0) continue;
    const deg = TAXI_ADJ.get(n.id)?.length ?? 0;
    const d = distPt(n, target) - (deg >= 3 ? 25 : 0);
    if (d < bestScore) {
      bestScore = d;
      bestId = n.id;
    }
  }
  return bestId;
}

const rwy18R = RUNWAYS[1];
const rwy18L = RUNWAYS[0];

// South lineup for 36L (~54m from south end at H7/connector) & North lineup for 18R (~57m from north end)
const lineup36LTarget = runwayPointFromEnd(rwy18R, 'south', 55);
const lineup18RTarget = runwayPointFromEnd(rwy18R, 'north', 57);

export const TAKEOFF_LINEUP_NODES = {
  NORTH_36: findClosestRunwayNode(1, lineup36LTarget),
  SOUTH_18: findClosestRunwayNode(1, lineup18RTarget),
};

// Discover real rapid/end exits along East Runway 18L/36R (junction degree >= 3)
// whose non-runway exit arm leads forward or 90° relative to landing rollout direction.
function discoverRunwayExits(dir: 'NORTH_36' | 'SOUTH_18'): string[] {
  const entries: { id: string; sAlongRoll: number }[] = [];
  for (const n of TAXI_NODES.values()) {
    if (n.kind !== 'runway') continue;
    const pr = projectOntoRunway(rwy18L, n);
    if (Math.abs(pr.lateral) > 4.0) continue;
    const adj = TAXI_ADJ.get(n.id) ?? [];
    const hasValidExitBranch = adj.some((e) => {
      if (e.isRunwayLink) return false;
      const to = TAXI_NODES.get(e.to);
      if (!to) return false;
      const dx = to.x - n.x;
      const dy = to.y - n.y;
      const len = Math.hypot(dx, dy) || 1;
      const forwardDot = dir === 'NORTH_36' ? dy / len : -dy / len;
      return forwardDot >= -0.18;
    });
    if (!hasValidExitBranch) continue;
    const sAlongRoll = dir === 'NORTH_36' ? pr.sFromSouth : pr.sFromNorth;
    if (sAlongRoll < 450) continue;
    entries.push({ id: n.id, sAlongRoll });
  }
  entries.sort((a, b) => a.sAlongRoll - b.sAlongRoll);
  return entries.map((e) => e.id);
}

export const RUNWAY_EXIT_NODE_IDS = {
  NORTH_36: discoverRunwayExits('NORTH_36'),
  SOUTH_18: discoverRunwayExits('SOUTH_18'),
};

// Real Hold-Short Points ~78m west/outside of 18R/36L on feeder taxiways + ICAO Pattern A hold-short bars on all entry feeders
function computeHoldShortPoint(lineupId: string, side: 'west' | 'east', fallback: Point2D): Point2D {
  const lineupNode = TAXI_NODES.get(lineupId);
  if (!lineupNode) return fallback;
  // Find nearby non-runway taxiway node 65..120m from runway centerline
  let best: Point2D | null = null;
  let bestErr = Infinity;
  for (const n of TAXI_NODES.values()) {
    if (n.kind === 'runway' || n.kind === 'gate') continue;
    const dx = n.x - lineupNode.x;
    const dy = n.y - lineupNode.y;
    if (Math.abs(dy) > 120) continue;
    if (side === 'west' && dx > -40) continue;
    if (side === 'east' && dx < 40) continue;
    const pr = projectOntoRunway(rwy18R, n);
    const err = Math.abs(Math.abs(pr.lateral) - 78) + Math.abs(dy) * 0.4;
    if (err < bestErr) {
      bestErr = err;
      best = { x: n.x, y: n.y };
    }
  }
  return best ?? fallback;
}

export const HOLD_SHORT_POINTS = {
  NORTH_36: computeHoldShortPoint(TAKEOFF_LINEUP_NODES.NORTH_36, 'west', { x: -155, y: -1575 }),
  SOUTH_18: computeHoldShortPoint(TAKEOFF_LINEUP_NODES.SOUTH_18, 'west', { x: -305, y: 1610 }),
};

function populateHoldShortBars(): void {
  const seenKeys = new Set<string>();
  for (const rwy of RUNWAYS) {
    for (const [uId, edges] of TAXI_ADJ.entries()) {
      const rwyNode = TAXI_NODES.get(uId);
      if (!rwyNode || rwyNode.kind !== 'runway') continue;
      const prNode = projectOntoRunway(rwy, rwyNode);
      if (Math.abs(prNode.lateral) > 4.0) continue;

      for (const edge of edges) {
        if (edge.isRunwayLink) continue;
        const twNode = TAXI_NODES.get(edge.to);
        if (!twNode || twNode.kind === 'runway') continue;

        // Place bar ~74m laterally from centerline along outgoing connector (or walk one hop if segment shorter)
        let a: Point2D = rwyNode;
        let b: Point2D = twNode;
        let prB = projectOntoRunway(rwy, b);
        if (Math.abs(prB.lateral) < 74) {
          const nextEdges = TAXI_ADJ.get(twNode.id) ?? [];
          let extended = false;
          for (const ne of nextEdges) {
            const c = TAXI_NODES.get(ne.to);
            if (!c || c.id === rwyNode.id || c.kind === 'runway') continue;
            const prC = projectOntoRunway(rwy, c);
            if (Math.abs(prC.lateral) > Math.abs(prB.lateral)) {
              a = b;
              b = c;
              prB = prC;
              extended = true;
              break;
            }
          }
          if (!extended) continue;
        }

        const prA = projectOntoRunway(rwy, a);
        const latA = Math.abs(prA.lateral);
        const latB = Math.abs(prB.lateral);
        const targetLat = rwy.width * 0.5 + 34; // 64m for 60m rwy, 56.5m for 45m rwy
        if (latB <= latA || latA > targetLat || latB < targetLat) continue;
        const frac = (targetLat - latA) / (latB - latA);
        const hx = a.x + (b.x - a.x) * frac;
        const hy = a.y + (b.y - a.y) * frac;

        const key = `${Math.round(hx / 18)},${Math.round(hy / 18)}`;
        if (seenKeys.has(key)) continue;
        seenKeys.add(key);

        // Heading points from taxiway toward runway (a - b)
        const hdg = ((Math.atan2(a.x - b.x, a.y - b.y) * 180) / Math.PI + 360) % 360;
        HOLD_SHORT_BARS.push({
          x: hx,
          y: hy,
          headingDeg: hdg,
          width: 26,
          rwyId: rwy.id,
        });
      }
    }
  }
}

populateHoldShortBars();

/**
 * Shortest-path turn-penalized Dijkstra between two graph node IDs.
 * Penalizes driving down active runways longitudinally (allows perpendicular single-node
 * cross-runway intersections) and adds smooth cornering preference so aircraft follow
 * high-speed sweeping curves instead of hairpin reversals.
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
  if (!TAXI_NODES.has(startId) || !TAXI_NODES.has(endId)) return [];

  interface QueueState {
    key: string;
    nodeId: string;
    prevNodeId: string | null;
    cost: number;
  }

  const dist = new Map<string, number>();
  const back = new Map<string, string | null>();
  const stateNode = new Map<string, string>();
  const visited = new Set<string>();

  const startKey = `${startId}|`;
  dist.set(startKey, 0);
  back.set(startKey, null);
  stateNode.set(startKey, startId);
  const queue: QueueState[] = [{ key: startKey, nodeId: startId, prevNodeId: null, cost: 0 }];
  const pushHeap = (item: QueueState): void => {
    let idx = queue.length;
    queue.push(item);
    while (idx > 0) {
      const p = (idx - 1) >> 1;
      if (queue[p].cost <= item.cost) break;
      queue[idx] = queue[p];
      idx = p;
    }
    queue[idx] = item;
  };
  const popHeap = (): QueueState => {
    const top = queue[0];
    const last = queue.pop()!;
    if (queue.length > 0) {
      let idx = 0;
      const n = queue.length;
      while (true) {
        const l = idx * 2 + 1;
        const r = l + 1;
        let smallest = idx;
        if (l < n && queue[l].cost < last.cost) smallest = l;
        if (r < n && queue[r].cost < (smallest === idx ? last.cost : queue[smallest].cost)) smallest = r;
        if (smallest === idx) break;
        queue[idx] = queue[smallest];
        idx = smallest;
      }
      queue[idx] = last;
    }
    return top;
  };

  let goalKey: string | null = null;
  let guard = 0;

  while (queue.length > 0 && guard++ < 15000) {
    const cur = popHeap();
    if (visited.has(cur.key)) continue;
    visited.add(cur.key);

    if (cur.nodeId === endId) {
      goalKey = cur.key;
      break;
    }

    const uNode = TAXI_NODES.get(cur.nodeId);
    const pNode = cur.prevNodeId ? TAXI_NODES.get(cur.prevNodeId) : null;
    if (!uNode) continue;

    let inUx = 0;
    let inUy = 0;
    if (pNode) {
      const il = distPt(pNode, uNode);
      if (il > 0.5) {
        inUx = (uNode.x - pNode.x) / il;
        inUy = (uNode.y - pNode.y) / il;
      }
    }

    const neighbors = TAXI_ADJ.get(cur.nodeId) ?? [];
    for (const edge of neighbors) {
      const vNode = TAXI_NODES.get(edge.to);
      if (!vNode) continue;

      // Never route THROUGH another gate node as an intermediate hop
      if (vNode.kind === 'gate' && edge.to !== endId) continue;

      let stepCost = edge.dist;
      if (avoidRunways) {
        if (edge.isRunwayLink && cur.nodeId !== startId) {
          stepCost *= 40;
        } else if (vNode.kind === 'runway' && edge.to !== endId && cur.nodeId !== startId) {
          // Slight preference to stay off runways unless cross-taxiing (H4/H5/H6/H7)
          stepCost += 45;
        }
      }

      // Smooth turn penalty along taxiway fillets
      let turnPenalty = 0;
      if (pNode && edge.dist > 0.5 && (inUx !== 0 || inUy !== 0)) {
        const outUx = (vNode.x - uNode.x) / edge.dist;
        const outUy = (vNode.y - uNode.y) / edge.dist;
        const dot = inUx * outUx + inUy * outUy;
        if (edge.to === cur.prevNodeId || dot < -0.35) {
          turnPenalty = 240; // Avoid U-turns / acute backtracking
        } else if (dot < 0.25) {
          turnPenalty = 35; // Gently prefer sweeping fillet over sharp >75° kink
        }
      }

      const nextCost = cur.cost + stepCost + turnPenalty;
      const nextKey = `${edge.to}|${cur.nodeId}`;
      if (nextCost < (dist.get(nextKey) ?? Infinity)) {
        dist.set(nextKey, nextCost);
        back.set(nextKey, cur.key);
        stateNode.set(nextKey, edge.to);
        pushHeap({ key: nextKey, nodeId: edge.to, prevNodeId: cur.nodeId, cost: nextCost });
      }
    }
  }

  if (!goalKey) return [];
  const path: TaxiNode[] = [];
  let trace: string | null = goalKey;
  while (trace) {
    const nId = stateNode.get(trace);
    const node = nId ? TAXI_NODES.get(nId) : undefined;
    if (node) path.unshift(node);
    trace = back.get(trace) ?? null;
  }
  return path.length > 0 && path[0].id === startId ? path : [];
}
