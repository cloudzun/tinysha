#!/usr/bin/env node
/**
 * Fetch authentic multi-level urban roads, elevated expressways, interchange ramps,
 * ground intersections, and graph-routed bus/traffic corridors around Shanghai Hongqiao Hub
 * from OpenStreetMap (ODbL).
 *
 * Usage: node scripts/fetch-osm-roads.mjs
 * Output: src/data/osm-roads.json
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const HUB_GEOM_PATH = path.join(REPO_ROOT, 'src', 'data', 'osm-hub-geometry.json');
const OUT_PATH = path.join(REPO_ROOT, 'src', 'data', 'osm-roads.json');

const ROAD_BOX = { south: 31.174, west: 121.298, north: 31.222, east: 121.358 };
const CORE_BOX = { south: 31.182, west: 121.304, north: 31.214, east: 121.352 };

const ARP_LAT = 31.198;
const ARP_LON = 121.334;
const METERS_PER_DEG_LAT = 111132;
const METERS_PER_DEG_LON = 95120;

const OVERPASS_ENDPOINTS = [
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass-api.de/api/interpreter',
  'https://overpass.osm.ch/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

const OVERPASS_QUERY = `[out:json][timeout:90];
(
  way["highway"~"^(motorway|motorway_link|trunk|trunk_link|primary|primary_link|secondary|secondary_link|tertiary|tertiary_link)$"](31.174,121.298,31.222,121.358);
  way["highway"="service"]["service"!="parking_aisle"](31.192,121.310,31.200,121.324);
  way["highway"="service"]["service"!="parking_aisle"](31.193,121.340,31.199,121.346);
);
out geom;`;

function round5(p) {
  return [Number(p[0].toFixed(5)), Number(p[1].toFixed(5))];
}

function toMeters([lat, lon]) {
  return [(lon - ARP_LON) * METERS_PER_DEG_LON, (lat - ARP_LAT) * METERS_PER_DEG_LAT];
}

function distM(a, b) {
  const [ax, ay] = toMeters(a);
  const [bx, by] = toMeters(b);
  return Math.hypot(bx - ax, by - ay);
}

function polylineLengthM(pts) {
  let len = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    len += distM(pts[i], pts[i + 1]);
  }
  return len;
}

function maxSegmentGapM(pts) {
  let m = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const d = distM(pts[i], pts[i + 1]);
    if (d > m) m = d;
  }
  return m;
}

function distPtSegSq(p, a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  if (dx === 0 && dy === 0) {
    const px = p[0] - a[0];
    const py = p[1] - a[1];
    return px * px + py * py;
  }
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy)));
  const projX = a[0] + t * dx;
  const projY = a[1] + t * dy;
  const ex = p[0] - projX;
  const ey = p[1] - projY;
  return ex * ex + ey * ey;
}

function simplifyDP(coords, toleranceMeters) {
  if (coords.length <= 2) return coords;
  const pts = coords.map(toMeters);
  const keep = new Uint8Array(coords.length);
  keep[0] = 1;
  keep[coords.length - 1] = 1;
  const tolSq = toleranceMeters * toleranceMeters;
  const stack = [[0, coords.length - 1]];

  while (stack.length > 0) {
    const [start, end] = stack.pop();
    let maxDist = 0;
    let maxIdx = -1;
    for (let i = start + 1; i < end; i++) {
      const d = distPtSegSq(pts[i], pts[start], pts[end]);
      if (d > maxDist) {
        maxDist = d;
        maxIdx = i;
      }
    }
    if (maxDist > tolSq && maxIdx !== -1) {
      keep[maxIdx] = 1;
      stack.push([start, maxIdx], [maxIdx, end]);
    }
  }

  const out = [];
  for (let i = 0; i < coords.length; i++) {
    if (keep[i]) out.push(coords[i]);
  }
  return out;
}

function clipSegmentToBox(p1, p2, box) {
  const x0 = p1[1], y0 = p1[0];
  const dx = p2[1] - x0, dy = p2[0] - y0;
  let t0 = 0, t1 = 1;
  const checks = [
    [-dx, x0 - box.west],
    [dx, box.east - x0],
    [-dy, y0 - box.south],
    [dy, box.north - y0],
  ];
  for (const [p, q] of checks) {
    if (p === 0) {
      if (q < 0) return null;
    } else {
      const r = q / p;
      if (p < 0) {
        if (r > t1) return null;
        if (r > t0) t0 = r;
      } else {
        if (r < t0) return null;
        if (r < t1) t1 = r;
      }
    }
  }
  return [
    [y0 + t0 * dy, x0 + t0 * dx],
    [y0 + t1 * dy, x0 + t1 * dx],
  ];
}

function clipPolylineToBox(coords, box) {
  const pieces = [];
  let current = [];
  for (let i = 0; i < coords.length - 1; i++) {
    const seg = clipSegmentToBox(coords[i], coords[i + 1], box);
    if (!seg) {
      if (current.length >= 2) pieces.push(current);
      current = [];
      continue;
    }
    if (current.length === 0) {
      current.push(seg[0], seg[1]);
    } else {
      const prev = current[current.length - 1];
      if (Math.abs(prev[0] - seg[0][0]) < 1e-7 && Math.abs(prev[1] - seg[0][1]) < 1e-7) {
        current.push(seg[1]);
      } else {
        if (current.length >= 2) pieces.push(current);
        current = [seg[0], seg[1]];
      }
    }
  }
  if (current.length >= 2) pieces.push(current);
  return pieces;
}

function inBox([lat, lon], box) {
  return lat >= box.south && lat <= box.north && lon >= box.west && lon <= box.east;
}

function classifyRoad(tags) {
  const hw = tags.highway || '';
  if (hw === 'motorway') return 'motorway';
  if (hw === 'trunk') return 'trunk';
  if (hw === 'motorway_link' || hw === 'trunk_link') return 'ramp';
  if (hw === 'primary' || hw === 'primary_link') return 'primary';
  if (hw === 'secondary' || hw === 'secondary_link') return 'secondary';
  if (hw === 'tertiary' || hw === 'tertiary_link') return 'tertiary';
  return 'service';
}

function resolveLayer(tags, cls, name) {
  if (tags.tunnel === 'yes') return -1;
  const parsed = Number(tags.layer);
  if (Number.isFinite(parsed)) {
    if (parsed < 0) return -1;
    if (parsed >= 2) return 2;
    if (parsed >= 1) return 1;
  }
  if (tags.bridge === 'yes') return 1;
  if (cls === 'motorway') return 1;
  if (cls === 'trunk' && /高架|高速|viaduct/i.test(name)) return 1;
  return 0;
}

function resolveOnewayDir(tags, cls) {
  const ow = String(tags.oneway || '').toLowerCase();
  if (ow === '-1' || ow === 'reverse') return -1;
  if (ow === 'yes' || ow === '1' || ow === 'true') return 1;
  if (ow === 'no') return 0;
  if (cls === 'motorway' || cls === 'ramp') return 1;
  return 0;
}

async function fetchOverpassJson() {
  let lastErr = null;
  for (const ep of OVERPASS_ENDPOINTS) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 75000);
      const res = await fetch(ep, {
        method: 'POST',
        headers: {
          'User-Agent': 'TinySHA/1.0',
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: 'data=' + encodeURIComponent(OVERPASS_QUERY),
        signal: controller.signal,
      });
      clearTimeout(timer);
      const txt = await res.text();
      if (!res.ok || !txt.trim().startsWith('{')) {
        throw new Error(`HTTP ${res.status} (${txt.slice(0, 80).replace(/\s+/g, ' ')})`);
      }
      const json = JSON.parse(txt);
      if (Array.isArray(json.elements) && json.elements.length > 0) {
        console.log(`Fetched ${json.elements.length} OSM road ways from ${ep}`);
        return json.elements;
      }
      throw new Error('Empty elements');
    } catch (err) {
      lastErr = err;
      console.warn(`Mirror failed (${ep}): ${err.message}`);
    }
  }
  throw new Error(`All Overpass mirrors failed: ${lastErr?.message}`);
}

class MinHeap {
  constructor() {
    this.items = [];
  }
  get size() {
    return this.items.length;
  }
  push(node) {
    this.items.push(node);
    let i = this.items.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.items[p].cost <= this.items[i].cost) break;
      const tmp = this.items[p];
      this.items[p] = this.items[i];
      this.items[i] = tmp;
      i = p;
    }
  }
  pop() {
    const top = this.items[0];
    const last = this.items.pop();
    if (this.items.length > 0 && last) {
      this.items[0] = last;
      let i = 0;
      const n = this.items.length;
      while (true) {
        let s = i;
        const l = i * 2 + 1;
        const r = l + 1;
        if (l < n && this.items[l].cost < this.items[s].cost) s = l;
        if (r < n && this.items[r].cost < this.items[s].cost) s = r;
        if (s === i) break;
        const tmp = this.items[s];
        this.items[s] = this.items[i];
        this.items[i] = tmp;
        i = s;
      }
    }
    return top;
  }
}

function buildRoadGraph(rawWays) {
  const nodes = new Map(); // id -> { id, coord, clsSet: Set, names: Set, layer }
  const spatialBuckets = new Map();
  const adj = new Map(); // id -> Edge[]

  const getOrCreateNode = (osmId, coord) => {
    const key = `n:${osmId}`;
    if (!nodes.has(key)) {
      nodes.set(key, { id: key, coord, clsSet: new Set(), names: new Set(), layers: new Set() });
      adj.set(key, []);
      const [mx, my] = toMeters(coord);
      const bx = Math.round(mx / 3);
      const by = Math.round(my / 3);
      const bKey = `${bx},${by}`;
      if (!spatialBuckets.has(bKey)) spatialBuckets.set(bKey, []);
      spatialBuckets.get(bKey).push(key);
    }
    return key;
  };

  for (const w of rawWays) {
    const nIds = w.nodes || [];
    const geom = w.geometry || [];
    if (nIds.length < 2 || nIds.length !== geom.length) continue;

    let prevKey = null;
    for (let i = 0; i < nIds.length; i++) {
      const coord = [geom[i].lat, geom[i].lon];
      const curKey = getOrCreateNode(nIds[i], coord);
      const node = nodes.get(curKey);
      node.clsSet.add(w.cls);
      node.layers.add(w.layer);
      if (w.name) node.names.add(w.name);

      if (prevKey && prevKey !== curKey) {
        const prevCoord = nodes.get(prevKey).coord;
        const len = distM(prevCoord, coord);
        if (len > 0.1) {
          const addEdge = (u, v, isReverse) => {
            adj.get(u).push({
              to: v,
              len,
              cls: w.cls,
              layer: w.layer,
              name: w.name,
              isReverse,
            });
          };
          if (w.onewayDir === 1) {
            addEdge(prevKey, curKey, false);
            addEdge(curKey, prevKey, true);
          } else if (w.onewayDir === -1) {
            addEdge(curKey, prevKey, false);
            addEdge(prevKey, curKey, true);
          } else {
            addEdge(prevKey, curKey, false);
            addEdge(curKey, prevKey, false);
          }
        }
      }
      prevKey = curKey;
    }
  }

  // Snap nearly coincident endpoints within 2.5m (e.g., OSM ways split without shared node ID)
  for (const node of nodes.values()) {
    if (adj.get(node.id).length > 2) continue;
    const [mx, my] = toMeters(node.coord);
    const bx = Math.round(mx / 3);
    const by = Math.round(my / 3);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const list = spatialBuckets.get(`${bx + dx},${by + dy}`);
        if (!list) continue;
        for (const otherId of list) {
          if (otherId === node.id) continue;
          const other = nodes.get(otherId);
          const d = distM(node.coord, other.coord);
          if (d <= 2.5) {
            adj.get(node.id).push({ to: otherId, len: Math.max(0.5, d), cls: 'primary', layer: 0, name: '', isReverse: false });
          }
        }
      }
    }
  }

  return { nodes, adj };
}

function findNearestNodes(graph, targetCoord, predicate, count = 8, maxRadiusM = 600) {
  const hits = [];
  for (const node of graph.nodes.values()) {
    if (predicate && !predicate(node)) continue;
    const d = distM(targetCoord, node.coord);
    if (d <= maxRadiusM) hits.push({ id: node.id, d });
  }
  hits.sort((a, b) => a.d - b.d);
  return hits.slice(0, count).map((h) => h.id);
}

function shortestPath(graph, startIds, goalIds, options = {}) {
  const {
    allowReverse = false,
    reversePenalty = 4.0,
    preferGround = false,
    avoidTunnel = true,
    avoidServiceAfterM = 280,
    preferredClasses = null,
    bannedClasses = null,
  } = options;

  const goalSet = new Set(goalIds);
  if (startIds.length === 0 || goalSet.size === 0) return null;

  const distMap = new Map();
  const prevMap = new Map();
  const heap = new MinHeap();

  for (const s of startIds) {
    distMap.set(s, 0);
    heap.push({ id: s, cost: 0, rawDist: 0 });
  }

  let reachedGoal = null;
  while (heap.size > 0) {
    const cur = heap.pop();
    if (cur.cost > (distMap.get(cur.id) ?? Infinity)) continue;
    if (goalSet.has(cur.id)) {
      reachedGoal = cur.id;
      break;
    }

    for (const edge of graph.adj.get(cur.id) || []) {
      if (edge.isReverse && !allowReverse) continue;
      if (bannedClasses && bannedClasses.has(edge.cls)) continue;
      let weight = edge.len;
      if (edge.isReverse) weight *= reversePenalty;
      if (avoidTunnel && edge.layer < 0) weight *= 6.0;
      if (preferGround && edge.layer >= 1) weight *= 2.2;
      if (edge.cls === 'service' && cur.rawDist > avoidServiceAfterM) weight *= 5.0;
      if (preferredClasses && preferredClasses.has(edge.cls)) weight *= 0.88;

      const nextCost = cur.cost + weight;
      if (nextCost < (distMap.get(edge.to) ?? Infinity)) {
        distMap.set(edge.to, nextCost);
        prevMap.set(edge.to, cur.id);
        heap.push({ id: edge.to, cost: nextCost, rawDist: cur.rawDist + edge.len });
      }
    }
  }

  if (!reachedGoal) return null;
  const pathIds = [];
  let step = reachedGoal;
  while (step !== undefined) {
    pathIds.push(step);
    step = prevMap.get(step);
  }
  pathIds.reverse();
  const coords = pathIds.map((id) => graph.nodes.get(id).coord);
  return {
    pathIds,
    coords,
    lengthM: polylineLengthM(coords),
    maxGapM: maxSegmentGapM(coords),
  };
}

function routeWithFallback(graph, startIds, goalIds, opts = {}) {
  let res = shortestPath(graph, startIds, goalIds, { ...opts, allowReverse: false });
  if (res && res.lengthM >= 400) return res;
  res = shortestPath(graph, startIds, goalIds, { ...opts, allowReverse: true, reversePenalty: 3.5 });
  return res;
}

function dedupeNearbyCoords(coords) {
  const out = [];
  for (const c of coords) {
    if (out.length === 0 || distM(out[out.length - 1], c) > 1.2) {
      out.push(c);
    }
  }
  return out;
}

function buildNamedTrafficRoute(graph, spec) {
  const hasName = (n) => spec.matchNames.some((kw) => Array.from(n.names).some((nm) => nm.includes(kw)));
  const starts = findNearestNodes(graph, spec.start, (n) => hasName(n) || !spec.strictName, 12, 550);
  const goals = findNearestNodes(graph, spec.end, (n) => hasName(n) || !spec.strictName, 12, 550);

  // Build subgraph preference strongly favoring matching road names & elevation
  const distMap = new Map();
  const prevMap = new Map();
  const heap = new MinHeap();
  const goalSet = new Set(goals);
  for (const s of starts) {
    distMap.set(s, 0);
    heap.push({ id: s, cost: 0 });
  }
  let reached = null;
  while (heap.size > 0) {
    const cur = heap.pop();
    if (cur.cost > (distMap.get(cur.id) ?? Infinity)) continue;
    if (goalSet.has(cur.id)) {
      reached = cur.id;
      break;
    }
    for (const edge of graph.adj.get(cur.id) || []) {
      if (spec.elevatedOnly && edge.layer < 1 && !edge.name.includes('高架')) continue;
      if (edge.cls === 'service') continue;
      let w = edge.len;
      const matches = spec.matchNames.some((kw) => edge.name.includes(kw));
      if (!matches) w *= 4.5;
      if (edge.isReverse) w *= spec.oneway ? 25 : 2.8;
      if (spec.elevated && edge.layer < 1) w *= 3.0;
      if (!spec.elevated && edge.layer >= 1) w *= 3.5;
      if (edge.layer < 0) w *= 5.0;
      const nc = cur.cost + w;
      if (nc < (distMap.get(edge.to) ?? Infinity)) {
        distMap.set(edge.to, nc);
        prevMap.set(edge.to, cur.id);
        heap.push({ id: edge.to, cost: nc });
      }
    }
  }
  if (!reached) return null;
  const ids = [];
  for (let p = reached; p !== undefined; p = prevMap.get(p)) ids.push(p);
  ids.reverse();
  const rawPts = dedupeNearbyCoords(ids.map((id) => graph.nodes.get(id).coord));
  const simplified = simplifyDP(rawPts, 2.2).map(round5);
  const len = polylineLengthM(simplified);
  if (simplified.length < 2 || len < 500) return null;
  return {
    id: spec.id,
    name: spec.label,
    cls: spec.cls,
    elevated: spec.elevated,
    oneway: spec.oneway,
    points: simplified,
  };
}

function collectLabels(roads) {
  const priorityNames = [
    '嘉闵高架路',
    '崧泽高架路',
    '建虹高架路',
    '虹渝高架路',
    '扬虹高架',
    '外环高速',
    '延安西路',
    '沪青平公路',
    '申贵路',
    '申虹路',
    '申昆路',
    '申长路',
    '申滨路',
    '苏虹路',
    '润虹路',
    '友乐路',
    '迎宾一路',
    '空港一路',
    '天山西路',
    '仙霞西路',
    '七莘路',
    '北翟路',
  ];

  const byBaseName = new Map();
  for (const r of roads) {
    if (!r.name || !r.points.length) continue;
    const mid = r.points[Math.floor(r.points.length / 2)];
    if (!inBox(mid, CORE_BOX)) continue;
    if (r.layer < 0) continue;
    const len = polylineLengthM(r.points);
    const list = byBaseName.get(r.name) || [];
    list.push({ road: r, mid, len });
    byBaseName.set(r.name, list);
  }

  const placed = [];
  const tryPlace = (name) => {
    for (const [key, list] of byBaseName.entries()) {
      if (!key.includes(name)) continue;
      list.sort((a, b) => b.len - a.len);
      for (const item of list) {
        if (placed.every((p) => distM(p.pos, item.mid) >= 340)) {
          placed.push({
            name: key,
            pos: round5(item.mid),
            elevated: item.road.layer >= 1,
          });
          return true;
        }
      }
    }
    return false;
  };

  for (const target of priorityNames) {
    tryPlace(target);
  }
  return placed;
}

function collectSignals(graph) {
  const candidates = [];
  for (const node of graph.nodes.values()) {
    if (!inBox(node.coord, { south: 31.186, west: 121.306, north: 31.209, east: 121.350 })) continue;
    if (node.layers.has(1) || node.layers.has(2)) continue;
    if (!node.layers.has(0)) continue;
    const namedRoads = Array.from(node.names).filter(
      (nm) => !/高架|高速/.test(nm) && (node.clsSet.has('primary') || node.clsSet.has('secondary') || node.clsSet.has('tertiary')),
    );
    if (namedRoads.length < 2) continue;
    const degree = (graph.adj.get(node.id) || []).filter((e) => !e.isReverse).length;
    if (degree < 3) continue;
    candidates.push({ coord: node.coord, score: namedRoads.length * 10 + degree });
  }
  candidates.sort((a, b) => b.score - a.score);
  const chosen = [];
  for (const c of candidates) {
    if (chosen.length >= 6) break;
    if (chosen.every((p) => distM(p, c.coord) >= 280)) {
      chosen.push(round5(c.coord));
    }
  }
  return chosen;
}

async function main() {
  const hubGeom = JSON.parse(fs.readFileSync(HUB_GEOM_PATH, 'utf8'));
  const pois = hubGeom.transitPois;
  const elements = await fetchOverpassJson();

  const rawWays = [];
  const roads = [];
  const clsCounts = {};

  for (const el of elements) {
    if (el.type !== 'way' || !Array.isArray(el.geometry) || el.geometry.length < 2) continue;
    const t = el.tags || {};
    const cls = classifyRoad(t);
    const name = (t.name || t['name:zh'] || t.ref || '').trim();
    const layer = resolveLayer(t, cls, name);
    const onewayDir = resolveOnewayDir(t, cls);
    const coords = el.geometry.map((g) => [g.lat, g.lon]);

    rawWays.push({
      id: el.id,
      cls,
      layer,
      onewayDir,
      name,
      nodes: el.nodes || [],
      geometry: el.geometry,
    });

    if (cls === 'service') continue;
    // Skip deeply buried airfield cross-runway tunnels (outside road surface clutter)
    if (layer < 0 && coords.some((c) => c[1] > 121.324 && c[1] < 121.341 && c[0] > 31.182 && c[0] < 31.213)) {
      continue;
    }

    const tol = cls === 'motorway' || cls === 'trunk' || cls === 'ramp' ? 2.0 : 3.0;
    const pieces = clipPolylineToBox(coords, ROAD_BOX);
    pieces.forEach((piece, idx) => {
      const simplified = simplifyDP(piece, tol).map(round5);
      if (simplified.length < 2) return;
      if (cls === 'tertiary' && !name && polylineLengthM(simplified) < 35) return;

      clsCounts[cls] = (clsCounts[cls] || 0) + 1;
      const obj = {
        id: pieces.length > 1 ? `way/${el.id}-${idx}` : `way/${el.id}`,
        cls,
        layer,
        points: simplified,
      };
      if (onewayDir !== 0) obj.oneway = true;
      if (name) obj.name = name;
      roads.push(obj);
    });
  }

  const graph = buildRoadGraph(rawWays);

  // Route 6 real bus corridors on OSM graph from actual transit POIs
  const busSpecs = [
    {
      key: 'EAST_HUB_N',
      origin: pois.eastBusHub,
      startFilter: (n) => n.layers.has(0) || n.layers.has(-1),
      dest: [31.214, 121.322],
      destFilter: (n) => n.layers.has(0) && (n.clsSet.has('primary') || n.clsSet.has('secondary') || n.clsSet.has('tertiary')),
      opts: { preferGround: true, avoidTunnel: false, avoidServiceAfterM: 320 },
    },
    {
      key: 'EAST_HUB_S',
      origin: pois.eastBusHub,
      startFilter: (n) => n.layers.has(0) || n.layers.has(-1),
      dest: [31.178, 121.323],
      destFilter: (n) => n.layers.has(0) && (n.clsSet.has('primary') || n.clsSet.has('secondary') || n.clsSet.has('tertiary')),
      opts: { preferGround: true, avoidTunnel: false, avoidServiceAfterM: 320 },
    },
    {
      key: 'WEST_HUB_N',
      origin: pois.westBusHub,
      startFilter: (n) => n.layers.has(0) && (Array.from(n.names).some((nm) => nm.includes('申贵路')) || n.clsSet.has('secondary') || n.clsSet.has('tertiary')),
      dest: [31.215, 121.309],
      destFilter: (n) => n.layers.has(0) && (n.clsSet.has('primary') || n.clsSet.has('secondary')),
      opts: { preferGround: true, avoidTunnel: true, preferredClasses: new Set(['secondary', 'tertiary', 'primary']) },
    },
    {
      key: 'WEST_HUB_S',
      origin: pois.westBusHub,
      startFilter: (n) => n.layers.has(0) && (Array.from(n.names).some((nm) => nm.includes('申贵路')) || n.clsSet.has('secondary') || n.clsSet.has('tertiary')),
      dest: [31.178, 121.310],
      destFilter: (n) => n.layers.has(0) && (n.clsSet.has('primary') || n.clsSet.has('secondary')),
      opts: { preferGround: true, avoidTunnel: true, preferredClasses: new Set(['secondary', 'tertiary', 'primary']) },
    },
    {
      key: 'T1_STOP_N',
      origin: pois.t1BusStop,
      startFilter: (n) => n.layers.has(0) && !n.clsSet.has('motorway'),
      dest: [31.212, 121.347],
      destFilter: (n) => n.layers.has(0) && (n.clsSet.has('primary') || n.clsSet.has('secondary')),
      opts: { preferGround: true, avoidTunnel: true },
    },
    {
      key: 'T1_STOP_S',
      origin: pois.t1BusStop,
      startFilter: (n) => n.layers.has(0) && !n.clsSet.has('motorway'),
      dest: [31.182, 121.351],
      destFilter: (n) => n.layers.has(0) && (n.clsSet.has('primary') || n.clsSet.has('secondary') || n.clsSet.has('tertiary')),
      opts: { preferGround: true, avoidTunnel: true },
    },
  ];

  const busCorridors = {};
  for (const spec of busSpecs) {
    const startIds = findNearestNodes(graph, spec.origin, spec.startFilter, 8, 350);
    const goalIds = findNearestNodes(graph, spec.dest, spec.destFilter, 10, 800);
    const res = routeWithFallback(graph, startIds, goalIds, spec.opts);
    if (!res) {
      throw new Error(`Failed to route bus corridor ${spec.key}`);
    }
    const viaNames = new Set();
    for (let i = 0; i < res.pathIds.length - 1; i++) {
      const u = res.pathIds[i];
      const v = res.pathIds[i + 1];
      const edge = (graph.adj.get(u) || []).find((e) => e.to === v);
      if (edge?.name) viaNames.add(edge.name);
    }
    const simplified = simplifyDP(dedupeNearbyCoords(res.coords), 2.0).map(round5);
    busCorridors[spec.key] = simplified;
    console.log(
      `Bus corridor ${spec.key}: ${simplified.length} pts, ${Math.round(polylineLengthM(simplified))}m, rawMaxGap=${Math.round(res.maxGapM)}m, roads=[${Array.from(viaNames).slice(0, 6).join(' -> ')}]`,
    );
  }

  // Named continuous traffic routes along real OSM elevated expressways & surface arterials
  const routeSpecs = [
    { id: 'jiamin-nb', label: '嘉闵高架路 (北向)', cls: 'motorway', elevated: true, oneway: true, matchNames: ['嘉闵高架'], start: [31.175, 121.310], end: [31.221, 121.307] },
    { id: 'jiamin-sb', label: '嘉闵高架路 (南向)', cls: 'motorway', elevated: true, oneway: true, matchNames: ['嘉闵高架'], start: [31.221, 121.307], end: [31.175, 121.310] },
    { id: 'songze-eb', label: '崧泽高架路 (东向)', cls: 'trunk', elevated: true, oneway: true, matchNames: ['崧泽高架', '扬虹高架'], start: [31.213, 121.299], end: [31.212, 121.326] },
    { id: 'songze-wb', label: '崧泽高架路 (西向)', cls: 'trunk', elevated: true, oneway: true, matchNames: ['崧泽高架', '扬虹高架'], start: [31.212, 121.326], end: [31.213, 121.299] },
    { id: 'jianhong-eb', label: '建虹高架路 (入枢纽)', cls: 'trunk', elevated: true, oneway: true, matchNames: ['建虹高架'], start: [31.196, 121.303], end: [31.196, 121.322] },
    { id: 'jianhong-wb', label: '建虹高架路 (出枢纽)', cls: 'trunk', elevated: true, oneway: true, matchNames: ['建虹高架'], start: [31.196, 121.322], end: [31.196, 121.303] },
    { id: 'hongyu-nb', label: '虹渝高架路 (入枢纽)', cls: 'trunk', elevated: true, oneway: true, matchNames: ['虹渝高架'], start: [31.180, 121.322], end: [31.195, 121.322] },
    { id: 's20-nb', label: 'S20 外环高速 (北向)', cls: 'motorway', elevated: true, oneway: true, matchNames: ['外环'], start: [31.175, 121.346], end: [31.221, 121.346] },
    { id: 's20-sb', label: 'S20 外环高速 (南向)', cls: 'motorway', elevated: true, oneway: true, matchNames: ['外环'], start: [31.221, 121.346], end: [31.175, 121.346] },
    { id: 'yanan-eb', label: '延安西路高架 / G50', cls: 'trunk', elevated: true, oneway: true, matchNames: ['延安', '沪渝'], start: [31.178, 121.318], end: [31.184, 121.356] },
    { id: 'shengui-art', label: '申贵路 (西交通)', cls: 'tertiary', elevated: false, oneway: false, matchNames: ['申贵路'], start: [31.201, 121.312], end: [31.190, 121.313] },
    { id: 'shenhong-art', label: '申虹路', cls: 'secondary', elevated: false, oneway: false, matchNames: ['申虹路'], start: [31.213, 121.315], end: [31.190, 121.315] },
    { id: 'shenkun-art', label: '申昆路', cls: 'primary', elevated: false, oneway: false, matchNames: ['申昆路'], start: [31.214, 121.322], end: [31.177, 121.323] },
    { id: 'shenchang-art', label: '申长路', cls: 'secondary', elevated: false, oneway: false, matchNames: ['申长路'], start: [31.212, 121.310], end: [31.188, 121.311] },
    { id: 'shenbin-art', label: '申滨路 / 申滨南路', cls: 'secondary', elevated: false, oneway: false, matchNames: ['申滨'], start: [31.212, 121.307], end: [31.182, 121.308] },
    { id: 'qishen-art', label: '七莘路', cls: 'primary', elevated: false, oneway: false, matchNames: ['七莘路'], start: [31.190, 121.323], end: [31.175, 121.326] },
    { id: 'youle-art', label: '友乐路 (T1外侧)', cls: 'secondary', elevated: false, oneway: false, matchNames: ['友乐路', '迎宾'], start: [31.204, 121.344], end: [31.185, 121.345] },
    { id: 'tianshan-art', label: '天山西路', cls: 'primary', elevated: false, oneway: false, matchNames: ['天山西路'], start: [31.213, 121.302], end: [31.215, 121.356] },
    { id: 'xianxia-art', label: '仙霞西路', cls: 'secondary', elevated: false, oneway: false, matchNames: ['仙霞西路'], start: [31.207, 121.343], end: [31.209, 121.357] },
    { id: 'huqingping-art', label: '沪青平公路 / 延安路', cls: 'primary', elevated: false, oneway: false, matchNames: ['沪青平公路', '延安西路'], start: [31.177, 121.300], end: [31.183, 121.356] },
  ];

  const trafficRoutes = [];
  for (const spec of routeSpecs) {
    const built = buildNamedTrafficRoute(graph, spec);
    if (built) trafficRoutes.push(built);
  }

  const labels = collectLabels(roads);
  const signals = collectSignals(graph);

  const payload = {
    source: 'OpenStreetMap (ODbL)',
    bbox: ROAD_BOX,
    roads,
    busCorridors,
    trafficRoutes,
    labels,
    signals,
  };

  fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
  const json = JSON.stringify(payload);
  fs.writeFileSync(OUT_PATH, json);

  const elevatedWays = roads.filter((r) => r.layer >= 1).length;
  console.log(
    `Wrote ${roads.length} road segments (${elevatedWays} elevated, ${trafficRoutes.length} traffic routes, ${labels.length} labels, ${signals.length} signals) to ${path.relative(REPO_ROOT, OUT_PATH)} (${(Buffer.byteLength(json, 'utf8') / 1024).toFixed(1)} KB)`,
  );
  console.log('Class breakdown:', clsCounts);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
