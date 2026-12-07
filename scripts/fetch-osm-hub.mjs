#!/usr/bin/env node
/**
 * Fetch Hongqiao Hub geometry (airport terminals, HSR station, canopies, bus hubs,
 * hangars, towers, FBO, HSR rail lines, and transit POIs) from OpenStreetMap.
 *
 * Primary source : Overpass API mirrors (ODbL).
 * Secondary      : Official OSM API 0.6 `/map` endpoint for the same bbox.
 * Offline fallback: Merges existing `src/data/osm-airport-buildings.json` (if present)
 *                   with default grounded transit POIs when network is unavailable.
 *
 * Usage: node scripts/fetch-osm-hub.mjs
 * Output: src/data/osm-hub-geometry.json
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const OUT_PATH = path.join(REPO_ROOT, 'src', 'data', 'osm-hub-geometry.json');
const LEGACY_BUILDINGS_PATH = path.join(REPO_ROOT, 'src', 'data', 'osm-airport-buildings.json');

const BBOX = { south: 31.168, west: 121.298, north: 31.226, east: 121.362 };
const CORE = { south: 31.18, west: 121.309, north: 31.216, east: 121.35 };
const CANOPY_BOX = { south: 31.186, west: 121.31, north: 31.202, east: 121.319 };
const RAIL_BOX = { south: 31.17, west: 121.3, north: 31.224, east: 121.324 };
const AIRFIELD_BOX = { south: 31.176, west: 121.32, north: 31.216, east: 121.35 };

// Projection constants matching src/world/hongqiaoMap.ts
const ARP_LAT = 31.198;
const ARP_LON = 121.334;
const METERS_PER_DEG_LAT = 111132;
const METERS_PER_DEG_LON = 95120;

const OVERPASS_ENDPOINTS = [
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass-api.de/api/interpreter',
];

const OVERPASS_QUERY = `[out:json][timeout:180];
(
  way["aeroway"](31.168,121.298,31.226,121.362);
  relation["aeroway"](31.168,121.298,31.226,121.362);
  way["man_made"="tower"](31.168,121.298,31.226,121.362);
  way["building"](31.168,121.298,31.226,121.362);
  relation["building"](31.168,121.298,31.226,121.362);
  way["railway"="platform"](31.186,121.310,31.202,121.320);
  way["railway"="rail"](31.170,121.300,31.224,121.324);
  node["railway"="station"](31.180,121.305,31.210,121.355);
  node["station"="subway"](31.180,121.305,31.210,121.355);
  node["aeroway"="parking_position"](31.186,121.318,31.206,121.346);
  node["aeroway"="gate"](31.186,121.318,31.206,121.346);
  node["highway"="bus_stop"](31.180,121.305,31.210,121.355);
  node["public_transport"](31.180,121.305,31.210,121.355);
  node["amenity"="bus_station"](31.180,121.305,31.210,121.355);
);
out geom;`;

const NAME_RE = /虹桥|航站|候机|指廊|塔台|机库|站房|车站|交通中心|客运站|公务机|东航|VVIP|T1|T2/i;
const BUILDING_TYPES = new Set([
  'terminal',
  'train_station',
  'transportation',
  'hangar',
  'aerodrome',
  'public',
  'service',
  'roof',
  'yes',
]);

const DEFAULT_TRANSIT_POIS = {
  eastBusHub: [31.19597, 121.32161],
  westBusHub: [31.19599, 121.31335],
  t1BusStop: [31.19591, 121.34299],
  metroStationAoh: [31.19594, 121.31334],
  metroStationT2: [31.19632, 121.32078],
  metroStationT1: [31.19327, 121.34272],
};

function roundCoord(p) {
  return [Number(p[0].toFixed(6)), Number(p[1].toFixed(6))];
}

function toMeters([lat, lon]) {
  return [(lon - ARP_LON) * METERS_PER_DEG_LON, (lat - ARP_LAT) * METERS_PER_DEG_LAT];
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

/** Douglas-Peucker simplification in world-space meters. */
function simplifyDP(coords, toleranceMeters, closed = false) {
  if (coords.length <= (closed ? 4 : 2)) return coords;

  let working = coords;
  let wasClosed = false;
  if (closed) {
    const first = coords[0];
    const last = coords[coords.length - 1];
    if (Math.abs(first[0] - last[0]) < 1e-8 && Math.abs(first[1] - last[1]) < 1e-8) {
      working = coords.slice(0, -1);
      wasClosed = true;
    }
    if (working.length <= 3) return coords;
  }

  const pts = working.map(toMeters);
  const keep = new Uint8Array(working.length);
  keep[0] = 1;
  keep[working.length - 1] = 1;
  const tolSq = toleranceMeters * toleranceMeters;
  const stack = [[0, working.length - 1]];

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
  for (let i = 0; i < working.length; i++) {
    if (keep[i]) out.push(working[i]);
  }
  if (closed) {
    if (out.length < 3) return coords;
    if (wasClosed) out.push(out[0]);
  }
  return out;
}

function decodeEntities(s) {
  return s
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

function attrsOf(raw) {
  const out = {};
  for (const m of raw.matchAll(/([a-zA-Z_:][\w:.-]*)="([^"]*)"/g)) {
    out[m[1]] = decodeEntities(m[2]);
  }
  return out;
}

function parseOsmXml(xml) {
  const nodes = new Map();
  for (const m of xml.matchAll(/<node\s([^>]*?)>([\s\S]*?)<\/node>/g)) {
    const a = attrsOf(m[1]);
    const tags = {};
    for (const t of m[2].matchAll(/<tag\s([^>]*?)\/>/g)) {
      const at = attrsOf(t[1]);
      if (at.k) tags[at.k] = at.v ?? '';
    }
    if (a.id && a.lat && a.lon) {
      nodes.set(a.id, { id: a.id, lat: Number(a.lat), lon: Number(a.lon), tags });
    }
  }
  for (const m of xml.matchAll(/<node\s([^>]*?)\/>/g)) {
    const a = attrsOf(m[1]);
    if (a.id && a.lat && a.lon && !nodes.has(a.id)) {
      nodes.set(a.id, { id: a.id, lat: Number(a.lat), lon: Number(a.lon), tags: {} });
    }
  }

  const ways = new Map();
  for (const m of xml.matchAll(/<way\s([^>]*?)>([\s\S]*?)<\/way>/g)) {
    const a = attrsOf(m[1]);
    const tags = {};
    const refs = [];
    for (const t of m[2].matchAll(/<tag\s([^>]*?)\/>/g)) {
      const at = attrsOf(t[1]);
      if (at.k) tags[at.k] = at.v ?? '';
    }
    for (const n of m[2].matchAll(/<nd\s([^>]*?)\/>/g)) {
      const at = attrsOf(n[1]);
      if (at.ref) refs.push(at.ref);
    }
    if (a.id) {
      ways.set(a.id, {
        id: a.id,
        tags,
        refs,
        coords: refs
          .map((ref) => nodes.get(ref))
          .filter(Boolean)
          .map((n) => [n.lat, n.lon]),
      });
    }
  }

  const relations = new Map();
  for (const m of xml.matchAll(/<relation\s([^>]*?)>([\s\S]*?)<\/relation>/g)) {
    const a = attrsOf(m[1]);
    const tags = {};
    const members = [];
    for (const t of m[2].matchAll(/<tag\s([^>]*?)\/>/g)) {
      const at = attrsOf(t[1]);
      if (at.k) tags[at.k] = at.v ?? '';
    }
    for (const n of m[2].matchAll(/<member\s([^>]*?)\/>/g)) {
      const at = attrsOf(n[1]);
      if (at.type && at.ref) members.push({ type: at.type, ref: at.ref, role: at.role ?? '' });
    }
    if (a.id) relations.set(a.id, { id: a.id, tags, members });
  }
  return { nodes, ways, relations };
}

function normalizeOverpass(json) {
  const nodes = new Map();
  const ways = new Map();
  const relations = new Map();
  const coordsOfGeometry = (geometry) =>
    Array.isArray(geometry)
      ? geometry.filter((g) => g && typeof g.lat === 'number').map((g) => [g.lat, g.lon])
      : [];
  for (const el of json.elements ?? []) {
    if (el.type === 'node') {
      nodes.set(String(el.id), { id: String(el.id), lat: el.lat, lon: el.lon, tags: el.tags ?? {} });
    } else if (el.type === 'way') {
      const tags = el.tags ?? {};
      let coords = coordsOfGeometry(el.geometry);
      if (coords.length === 0 && Array.isArray(el.nodes)) {
        coords = el.nodes
          .map((ref) => nodes.get(String(ref)))
          .filter(Boolean)
          .map((n) => [n.lat, n.lon]);
      }
      ways.set(String(el.id), { id: String(el.id), tags, coords });
    } else if (el.type === 'relation') {
      const members = (el.members ?? []).map((m) => ({
        type: m.type,
        ref: String(m.ref),
        role: m.role ?? '',
        coords: coordsOfGeometry(m.geometry),
      }));
      relations.set(String(el.id), { id: String(el.id), tags: el.tags ?? {}, members });
    }
  }
  return { nodes, ways, relations };
}

function joinRings(coordinateLists) {
  const pending = coordinateLists.filter((list) => list.length >= 2).map((list) => [...list]);
  const key = (p) => `${p[0].toFixed(7)},${p[1].toFixed(7)}`;
  const rings = [];
  while (pending.length > 0) {
    let current = pending.shift();
    let grew = true;
    while (grew) {
      grew = false;
      const head = key(current[0]);
      const tail = key(current[current.length - 1]);
      if (head === tail && current.length > 3) break;
      for (let i = 0; i < pending.length; i++) {
        const candidate = pending[i];
        const cHead = key(candidate[0]);
        const cTail = key(candidate[candidate.length - 1]);
        if (cTail === head) {
          current = [...candidate.slice(0, -1), ...current];
        } else if (cHead === head) {
          current = [...candidate.slice(1).reverse(), ...current];
        } else if (cHead === tail) {
          current = [...current, ...candidate.slice(1)];
        } else if (cTail === tail) {
          current = [...current, ...candidate.slice(0, -1).reverse()];
        } else {
          continue;
        }
        pending.splice(i, 1);
        grew = true;
        break;
      }
    }
    if (current.length >= 4) rings.push(current);
  }
  return rings;
}

function polygonsOf(el, ways) {
  const out = [];
  if (el.coords) {
    if (el.coords.length >= 4) out.push({ outer: el.coords, inner: [] });
    return out;
  }
  const outerLists = el.members
    .filter((m) => m.type === 'way' && m.role !== 'inner')
    .map((m) => (m.coords && m.coords.length > 1 ? m.coords : ways.get(m.ref)?.coords ?? []));
  const innerLists = el.members
    .filter((m) => m.type === 'way' && m.role === 'inner')
    .map((m) => (m.coords && m.coords.length > 1 ? m.coords : ways.get(m.ref)?.coords ?? []));
  const outerRings = joinRings(outerLists);
  const innerRings = joinRings(innerLists);
  for (const outer of outerRings) {
    if (outer.length >= 4) out.push({ outer, inner: innerRings.filter((r) => r.length >= 4) });
  }
  return out;
}

function areaM2(ring) {
  if (ring.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < ring.length; i++) {
    const [lat1, lon1] = ring[i];
    const [lat2, lon2] = ring[(i + 1) % ring.length];
    sum += (lon2 - lon1) * METERS_PER_DEG_LON * (lat1 + lat2) * METERS_PER_DEG_LAT;
  }
  return Math.abs(sum / 2);
}

function bboxOf(ring) {
  let south = 90;
  let west = 180;
  let north = -90;
  let east = -180;
  for (const [lat, lon] of ring) {
    south = Math.min(south, lat);
    west = Math.min(west, lon);
    north = Math.max(north, lat);
    east = Math.max(east, lon);
  }
  return { south, west, north, east };
}

function centroidOf(ring) {
  if (!ring.length) return [0, 0];
  let latSum = 0;
  let lonSum = 0;
  const n = ring.length > 1 && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1]
    ? ring.length - 1
    : ring.length;
  for (let i = 0; i < n; i++) {
    latSum += ring[i][0];
    lonSum += ring[i][1];
  }
  return [latSum / n, lonSum / n];
}

function inBox([lat, lon], box) {
  return lat >= box.south && lat <= box.north && lon >= box.west && lon <= box.east;
}

function kindOf(tags, center) {
  const name = tags.name ?? '';
  if (/公务机|VVIP|FBO/i.test(name)) return 'fbo';
  if (/虹桥2号航站楼站|交通中心|GTC/i.test(name)) return 'hub';
  if (tags.amenity === 'bus_station' || /客运站/i.test(name)) return 'bus_station';
  if (tags.aeroway === 'hangar' || tags.building === 'hangar' || /机库/i.test(name)) return 'hangar';
  if (tags.aeroway === 'control_tower' || tags.man_made === 'tower' || /塔台/i.test(name)) return 'tower';
  if (
    center &&
    inBox(center, CANOPY_BOX) &&
    (tags.building === 'roof' || (tags.railway === 'platform' && tags.subway !== 'yes' && tags.layer !== '-2'))
  ) {
    return 'canopy';
  }
  if (tags.railway === 'station' || tags.building === 'train_station' || /火车站|站房|虹桥站/i.test(name)) {
    return 'station';
  }
  if (tags.aeroway === 'terminal' || /航站楼|候机楼/i.test(name)) return 'terminal';
  if (tags.building === 'transportation' || tags.aeroway === 'jet_bridge' || /指廊|廊桥/i.test(name)) {
    return 'terminal';
  }
  return 'other';
}

function collectBuildings({ ways, relations }) {
  const candidates = [];
  const consider = (el, id) => {
    const t = el.tags;
    const isBuilding =
      Boolean(t.building) ||
      Boolean(t.aeroway) ||
      t.man_made === 'tower' ||
      (t.railway === 'platform' && t.subway !== 'yes' && t.layer !== '-2');
    if (!isBuilding) return;
    if (t.aeroway && !t.building && t.man_made !== 'tower') return; // skip taxiways, parking_position, runways
    candidates.push({ el, id, tags: t });
  };

  for (const way of ways.values()) consider(way, `way/${way.id}`);
  for (const rel of relations.values()) consider(rel, `relation/${rel.id}`);

  const buildings = [];
  for (const c of candidates) {
    const polys = polygonsOf(c.el, ways);
    for (const poly of polys) {
      const center = centroidOf(poly.outer);
      const kind = kindOf(c.tags, center);
      if (kind === 'other') continue;

      const bb = bboxOf(poly.outer);
      const insideCore =
        bb.south >= CORE.south - 0.002 &&
        bb.north <= CORE.north + 0.002 &&
        bb.west >= CORE.west - 0.002 &&
        bb.east <= CORE.east + 0.002;
      const airportTagged = Boolean(c.tags.aeroway) || c.tags.man_made === 'tower' || kind !== 'other';
      const area = areaM2(poly.outer);

      if (!insideCore && !airportTagged) continue;
      if (area < 120 || area > 400000) continue;
      if (!airportTagged && !NAME_RE.test(c.tags.name ?? '') && area < 1200) continue;
      if (c.tags.building && !BUILDING_TYPES.has(c.tags.building) && !airportTagged && area < 2500) continue;

      const outerSimple = simplifyDP(poly.outer, 1.5, true).map(roundCoord);
      const innerSimple = poly.inner
        .map((r) => simplifyDP(r, 1.5, true).map(roundCoord))
        .filter((r) => r.length >= 4);

      buildings.push({
        id: `${c.id}${polys.length > 1 ? `-${buildings.length}` : ''}`,
        kind,
        name: c.tags.name ?? c.tags['name:zh'] ?? (kind === 'canopy' && c.tags.ref ? `站台${c.tags.ref}` : ''),
        areaM2: Math.round(area),
        rings: [outerSimple],
        holes: innerSimple,
      });
    }
  }

  buildings.sort((a, b) => b.areaM2 - a.areaM2);
  return buildings;
}

/** Liang-Barsky segment clipping against [south..north, west..east]. */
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

function railKindOf(tags, coords) {
  const name = tags.name ?? tags['name:zh'] ?? '';
  if (tags.service === 'siding') {
    const center = centroidOf(coords);
    const inStationPlatforms =
      center[0] >= 31.192 && center[0] <= 31.1995 && center[1] >= 121.313 && center[1] <= 121.321;
    if (/上海虹桥站.*道/.test(name) || Boolean(tags['railway:track_ref']) || inStationPlatforms) {
      return 'hsr_platform';
    }
    return 'hsr_yard';
  }
  if (tags.service === 'yard' || tags.service === 'spur' || tags.service === 'crossover') {
    return 'hsr_yard';
  }
  return 'hsr_main';
}

function collectRailLines({ ways }) {
  const railLines = [];
  for (const way of ways.values()) {
    const t = way.tags;
    if (t.railway !== 'rail') continue;
    if (t.tunnel === 'yes') continue;
    if (way.coords.length < 2) continue;
    if (!way.coords.some((c) => inBox(c, RAIL_BOX))) continue;

    const pieces = clipPolylineToBox(way.coords, RAIL_BOX);
    pieces.forEach((piece, idx) => {
      const simplified = simplifyDP(piece, 3.0, false).map(roundCoord);
      if (simplified.length < 2) return;
      railLines.push({
        id: pieces.length > 1 ? `way/${way.id}-${idx}` : `way/${way.id}`,
        kind: railKindOf(t, simplified),
        points: simplified,
      });
    });
  }
  return railLines;
}

function collectAprons({ ways, relations }) {
  const aprons = [];
  const candidates = [];
  for (const w of ways.values()) {
    if (w.tags.aeroway === 'apron' && w.coords.length >= 4) candidates.push({ el: w, id: `way/${w.id}` });
  }
  for (const r of relations.values()) {
    if (r.tags.aeroway === 'apron') candidates.push({ el: r, id: `relation/${r.id}` });
  }
  for (const c of candidates) {
    const polys = polygonsOf(c.el, ways);
    for (const poly of polys) {
      const simplified = simplifyDP(poly.outer, 2.0, true).map(roundCoord);
      if (simplified.length >= 4) {
        aprons.push({ id: c.id, points: simplified });
      }
    }
  }
  return aprons;
}

function collectTaxiways({ ways }) {
  const taxiways = [];
  for (const way of ways.values()) {
    if (way.tags.aeroway !== 'taxiway') continue;
    if (way.coords.length < 2) continue;
    if (!way.coords.some((c) => inBox(c, AIRFIELD_BOX))) continue;
    const pieces = clipPolylineToBox(way.coords, AIRFIELD_BOX);
    pieces.forEach((piece, idx) => {
      const simplified = simplifyDP(piece, 2.0, false).map(roundCoord);
      if (simplified.length < 2) return;
      taxiways.push({
        id: pieces.length > 1 ? `way/${way.id}-${idx}` : `way/${way.id}`,
        ref: way.tags.ref ?? '',
        points: simplified,
      });
    });
  }
  return taxiways;
}

function collectRunways({ ways }) {
  const runways = [];
  for (const way of ways.values()) {
    if (way.tags.aeroway !== 'runway') continue;
    if (way.coords.length < 2) continue;
    if (!way.coords.some((c) => inBox(c, AIRFIELD_BOX))) continue;
    const pieces = clipPolylineToBox(way.coords, AIRFIELD_BOX);
    pieces.forEach((piece, idx) => {
      const simplified = simplifyDP(piece, 1.0, false).map(roundCoord);
      if (simplified.length < 2) return;
      runways.push({
        id: pieces.length > 1 ? `way/${way.id}-${idx}` : `way/${way.id}`,
        ref: way.tags.ref ?? '',
        points: simplified,
      });
    });
  }
  return runways;
}

function collectStands({ nodes, ways }) {
  const parkNodeByRef = new Map();
  const gateNodeByRef = new Map();
  for (const n of nodes.values()) {
    const t = n.tags ?? {};
    if (t.aeroway === 'parking_position' && t.ref) {
      parkNodeByRef.set(String(t.ref).trim(), [n.lat, n.lon]);
    } else if (t.aeroway === 'gate' && t.ref) {
      gateNodeByRef.set(String(t.ref).trim(), [n.lat, n.lon]);
    }
  }

  const distM = (a, b) => {
    const [ax, ay] = toMeters(a);
    const [bx, by] = toMeters(b);
    return Math.hypot(bx - ax, by - ay);
  };

  const leadInByRef = new Map();
  for (const w of ways.values()) {
    if (w.tags?.aeroway !== 'parking_position' || !w.coords || w.coords.length < 2) continue;
    let ref = (w.tags.ref ?? '').trim();
    if (!ref && Array.isArray(w.refs)) {
      for (const nid of w.refs) {
        const pn = nodes.get(nid);
        if (pn?.tags?.aeroway === 'parking_position' && pn.tags?.ref) {
          ref = String(pn.tags.ref).trim();
          break;
        }
      }
    }
    if (!ref) {
      const c0 = w.coords[0];
      const c1 = w.coords[w.coords.length - 1];
      let bestDist = 4.0;
      for (const [pRef, pCoord] of parkNodeByRef.entries()) {
        const d = Math.min(distM(c0, pCoord), distM(c1, pCoord));
        if (d < bestDist) {
          bestDist = d;
          ref = pRef;
        }
      }
    }
    if (!ref) continue;
    const nose = parkNodeByRef.get(ref);
    let ordered = [...w.coords];
    if (nose && distM(ordered[0], nose) < distM(ordered[ordered.length - 1], nose)) {
      ordered.reverse();
    }
    leadInByRef.set(ref, simplifyDP(ordered, 1.5, false).map(roundCoord));
  }

  const stands = [];
  const pushStand = ({ ref, boardGate, terminal, isRemote, isIntl, osmGateRef }) => {
    let nose = parkNodeByRef.get(ref);
    const gatePos = osmGateRef ? gateNodeByRef.get(osmGateRef) : undefined;
    if (!nose && gatePos) {
      // Fallback for T2 central stands (247/249) lacking an OSM parking_position node
      nose = roundCoord([
        gatePos[0] + 15 / METERS_PER_DEG_LAT,
        gatePos[1] + 16 / METERS_PER_DEG_LON,
      ]);
    }
    if (!nose) return;
    const rawLeadIn = leadInByRef.get(ref);
    const leadIn =
      rawLeadIn && rawLeadIn.length >= 2
        ? rawLeadIn
        : [roundCoord([nose[0], nose[1] + 45 / METERS_PER_DEG_LON]), roundCoord(nose)];
    stands.push({
      ref,
      boardGate,
      terminal,
      isRemote: Boolean(isRemote),
      isIntl: Boolean(isIntl),
      nose: roundCoord(nose),
      ...(gatePos ? { gatePos: roundCoord(gatePos) } : {}),
      leadIn,
    });
  };

  // T2 Contact Stands (45): 221-240 -> gates 21-40, 246-250 -> gates 46-50, 256-275 -> gates 56-75
  for (let i = 21; i <= 40; i++) {
    pushStand({
      ref: String(200 + i),
      boardGate: String(i),
      terminal: 'T2',
      isRemote: false,
      isIntl: false,
      osmGateRef: String(i),
    });
  }
  for (let i = 46; i <= 50; i++) {
    pushStand({
      ref: String(200 + i),
      boardGate: String(i),
      terminal: 'T2',
      isRemote: false,
      isIntl: false,
      osmGateRef: String(i),
    });
  }
  for (let i = 56; i <= 75; i++) {
    pushStand({
      ref: String(200 + i),
      boardGate: String(i),
      terminal: 'T2',
      isRemote: false,
      isIntl: false,
      osmGateRef: String(i),
    });
  }

  // T1 Contact Stands (13): International T01-T15 (blue) & Domestic T20-T27 (green)
  const t1Specs = [
    ['101', 'T01', true, '2'],
    ['102', 'T02', true, '3'],
    ['109', 'T09', true, '4'],
    ['110', 'T10', true, '5'],
    ['111', 'T11', true, '6'],
    ['112', 'T12', true, '8'],
    ['113', 'T13', true, '9'],
    ['114', 'T14', true, '10'],
    ['115', 'T15', true, '11'],
    ['120', 'T20', false, '12'],
    ['121', 'T21', false, '14'],
    ['126', 'T26', false, '15'],
    ['127', 'T27', false, '16'],
  ];
  for (const [ref, boardGate, isIntl, osmGateRef] of t1Specs) {
    pushStand({ ref, boardGate, terminal: 'T1', isRemote: false, isIntl, osmGateRef });
  }

  // Representative Real Remote & FBO Stands (12)
  for (const ref of ['214', '216', '281', '283']) {
    pushStand({ ref, boardGate: '', terminal: 'T2', isRemote: true, isIntl: false });
  }
  for (const ref of ['318', '320', '338', '340']) {
    pushStand({ ref, boardGate: '', terminal: 'T1', isRemote: true, isIntl: false });
  }
  for (const ref of ['510', '511', '517', '521']) {
    pushStand({ ref, boardGate: '', terminal: 'FBO', isRemote: true, isIntl: false });
  }

  return stands;
}

function meanPoint(points, fallback) {
  if (!points.length) return fallback;
  let lat = 0;
  let lon = 0;
  for (const p of points) {
    lat += p[0];
    lon += p[1];
  }
  return roundCoord([lat / points.length, lon / points.length]);
}

function collectTransitPois({ nodes, ways }) {
  const eastBusPts = [];
  const westBusPts = [];
  const t1BusPts = [];
  const metroAohPts = [];
  const metroT2Pts = [];
  const metroT1Pts = [];

  for (const n of nodes.values()) {
    const t = n.tags;
    if (!t || !Object.keys(t).length) continue;
    const name = t.name ?? '';
    const pt = [n.lat, n.lon];

    if (name.includes('虹桥东交通中心') && inBox(pt, { south: 31.194, west: 121.32, north: 31.198, east: 121.324 })) {
      eastBusPts.push(pt);
    }
    if (name.includes('虹桥西交通中心') && inBox(pt, { south: 31.193, west: 121.312, north: 31.198, east: 121.315 })) {
      westBusPts.push(pt);
    }
    if (
      name.includes('虹桥机场1号航站楼') &&
      (t.bus === 'yes' || t.highway === 'bus_stop') &&
      inBox(pt, { south: 31.194, west: 121.341, north: 31.198, east: 121.345 })
    ) {
      t1BusPts.push(pt);
    }
    if (
      name.includes('虹桥火车站') &&
      (t.station === 'subway' || t.railway === 'station') &&
      inBox(pt, { south: 31.194, west: 121.311, north: 31.198, east: 121.316 })
    ) {
      metroAohPts.push(pt);
    }
    if (
      name.includes('虹桥2号航站楼') &&
      (t.station === 'subway' || t.subway === 'yes') &&
      inBox(pt, { south: 31.194, west: 121.318, north: 31.198, east: 121.323 })
    ) {
      metroT2Pts.push(pt);
    }
    if (
      name.includes('虹桥1号航站楼') &&
      (t.station === 'subway' || t.railway === 'station') &&
      inBox(pt, { south: 31.191, west: 121.341, north: 31.195, east: 121.345 })
    ) {
      metroT1Pts.push(pt);
    }
  }

  // Prefer the Shanghai Hongqiao Long-Distance Bus Terminal building centroid for westBusHub if present
  let westBusCenter = null;
  for (const w of ways.values()) {
    if ((w.tags.name ?? '').includes('上海虹桥客运站') && w.coords.length >= 3) {
      westBusCenter = roundCoord(centroidOf(w.coords));
      break;
    }
  }

  return {
    eastBusHub: meanPoint(eastBusPts, DEFAULT_TRANSIT_POIS.eastBusHub),
    westBusHub: westBusCenter ?? meanPoint(westBusPts, DEFAULT_TRANSIT_POIS.westBusHub),
    t1BusStop: meanPoint(t1BusPts, DEFAULT_TRANSIT_POIS.t1BusStop),
    metroStationAoh: meanPoint(metroAohPts, DEFAULT_TRANSIT_POIS.metroStationAoh),
    metroStationT2: meanPoint(metroT2Pts, DEFAULT_TRANSIT_POIS.metroStationT2),
    metroStationT1: meanPoint(metroT1Pts, DEFAULT_TRANSIT_POIS.metroStationT1),
  };
}

async function tryOverpass() {
  for (const url of OVERPASS_ENDPOINTS) {
    const started = Date.now();
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'User-Agent': 'TinySHA/1.0 (offline airport hub geometry fetch)',
        },
        body: 'data=' + encodeURIComponent(OVERPASS_QUERY),
        signal: AbortSignal.timeout(120000),
      });
      const text = await res.text();
      if (!res.ok || !text.trim().startsWith('{')) {
        console.warn(`  ${url} -> HTTP ${res.status}, skipped (${Date.now() - started}ms)`);
        continue;
      }
      const json = JSON.parse(text);
      console.log(`  ${url} -> ${json.elements?.length ?? 0} elements in ${Date.now() - started}ms`);
      return normalizeOverpass(json);
    } catch (err) {
      console.warn(`  ${url} -> ${err instanceof Error ? err.message : err}`);
    }
  }
  return null;
}

async function fetchOsmApi() {
  const { south, west, north, east } = BBOX;
  const url = `https://api.openstreetmap.org/api/0.6/map?bbox=${west},${south},${east},${north}`;
  console.log('  Falling back to the official OSM API /map endpoint (Overpass unavailable).');
  const started = Date.now();
  const res = await fetch(url, {
    headers: { 'User-Agent': 'TinySHA/1.0 (offline airport hub geometry fetch)' },
    signal: AbortSignal.timeout(180000),
  });
  if (!res.ok) throw new Error(`OSM API HTTP ${res.status}`);
  const xml = await res.text();
  console.log(`  OSM API -> ${(xml.length / 1024 / 1024).toFixed(1)} MB in ${Date.now() - started}ms`);
  return parseOsmXml(xml);
}

function buildOfflineFallback() {
  if (fs.existsSync(LEGACY_BUILDINGS_PATH)) {
    const legacy = JSON.parse(fs.readFileSync(LEGACY_BUILDINGS_PATH, 'utf8'));
    const buildings = (legacy.buildings ?? []).map((b) => {
      const name = b.name ?? '';
      let kind = b.kind;
      if (/公务机|VVIP|FBO/i.test(name)) kind = 'fbo';
      else if (/虹桥2号航站楼站|交通中心|GTC/i.test(name)) kind = 'hub';
      else if (/客运站/i.test(name)) kind = 'bus_station';
      return {
        id: b.id,
        kind,
        name,
        areaM2: Math.round(areaM2(b.rings?.[0] ?? [])),
        rings: (b.rings ?? []).map((r) => simplifyDP(r, 1.5, true).map(roundCoord)),
        holes: (b.holes ?? []).map((r) => simplifyDP(r, 1.5, true).map(roundCoord)),
      };
    });
    return {
      source: 'Fallback from legacy osm-airport-buildings.json (live OSM unavailable)',
      buildings,
      railLines: [],
      transitPois: DEFAULT_TRANSIT_POIS,
    };
  }
  if (fs.existsSync(OUT_PATH)) {
    const existing = JSON.parse(fs.readFileSync(OUT_PATH, 'utf8'));
    return {
      source: existing.source,
      buildings: existing.buildings ?? [],
      railLines: existing.railLines ?? [],
      aprons: existing.aprons ?? [],
      taxiways: existing.taxiways ?? [],
      runways: existing.runways ?? [],
      stands: existing.stands ?? [],
      transitPois: existing.transitPois ?? DEFAULT_TRANSIT_POIS,
    };
  }
  return null;
}

async function main() {
  console.log('Fetching OSM Hongqiao Hub geometry...');
  let source = 'OpenStreetMap via Overpass API';
  let dataset = await tryOverpass();
  if (!dataset) {
    try {
      source = 'OpenStreetMap via OSM API 0.6 /map';
      dataset = await fetchOsmApi();
    } catch (err) {
      console.warn(`  OSM API failed: ${err instanceof Error ? err.message : err}`);
    }
  }

  let buildings;
  let railLines;
  let aprons = [];
  let taxiways = [];
  let runways = [];
  let stands = [];
  let transitPois;

  if (dataset) {
    buildings = collectBuildings(dataset);
    railLines = collectRailLines(dataset);
    aprons = collectAprons(dataset);
    taxiways = collectTaxiways(dataset);
    runways = collectRunways(dataset);
    stands = collectStands(dataset);
    transitPois = collectTransitPois(dataset);
  } else {
    const fb = buildOfflineFallback();
    if (!fb) throw new Error('All live OSM endpoints failed and no local fallback exists.');
    console.warn('  Using offline fallback geometry.');
    source = fb.source;
    buildings = fb.buildings;
    railLines = fb.railLines;
    aprons = fb.aprons ?? [];
    taxiways = fb.taxiways ?? [];
    runways = fb.runways ?? [];
    stands = fb.stands ?? [];
    transitPois = fb.transitPois;
  }

  const payload = {
    source,
    license: 'ODbL 1.0 — © OpenStreetMap contributors',
    fetchedAt: new Date().toISOString(),
    bbox: BBOX,
    buildings,
    railLines,
    aprons,
    taxiways,
    runways,
    stands,
    transitPois,
  };

  fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
  const json = JSON.stringify(payload);
  fs.writeFileSync(OUT_PATH, json);

  const bytes = Buffer.byteLength(json, 'utf8');
  const byKind = buildings.reduce((acc, b) => ((acc[b.kind] = (acc[b.kind] ?? 0) + 1), acc), {});
  const railByKind = railLines.reduce((acc, r) => ((acc[r.kind] = (acc[r.kind] ?? 0) + 1), acc), {});
  console.log(`Wrote ${path.relative(REPO_ROOT, OUT_PATH)} (${bytes} bytes, ${(bytes / 1024).toFixed(1)} KB)`);
  console.log(`Buildings (${buildings.length}):`, byKind);
  console.log(`Rail lines (${railLines.length}):`, railByKind);
  console.log(`Aprons: ${aprons.length}, Taxiways: ${taxiways.length}, Runways: ${runways.length}, Stands: ${stands.length}`);
  console.log('Transit POIs:', transitPois);
}

main().catch((err) => {
  console.error('FETCH FAILED:', err);
  process.exitCode = 1;
});
