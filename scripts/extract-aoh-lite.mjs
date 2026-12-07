#!/usr/bin/env node
/**
 * Extract a compact AOH train schedule for TinySHA from TinyAOH's full dataset.
 *
 * Usage: node scripts/extract-aoh-lite.mjs
 * Input:  ../tinyaoh/data/sample-aoh-trains.json
 * Output: data/sample-aoh-trains-lite.json
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const IN_PATH = path.resolve(REPO_ROOT, '..', 'tinyaoh', 'data', 'sample-aoh-trains.json');
const OUT_PATH = path.join(REPO_ROOT, 'data', 'sample-aoh-trains-lite.json');

function toLiteTrain(t) {
  const stops = Array.isArray(t.stops) ? t.stops : [];
  const aohIdx = stops.findIndex((s) => s?.isAoh === true || s?.stationName === '上海虹桥');
  const prevStation = aohIdx > 0 ? stops[aohIdx - 1]?.stationName : undefined;
  const nextStation = aohIdx >= 0 && aohIdx + 1 < stops.length ? stops[aohIdx + 1]?.stationName : undefined;

  const out = {
    trainCode: t.trainCode,
    trainClass: t.trainClass,
    startStation: t.startStation,
    endStation: t.endStation,
    role: t.role,
    aohArriveMin: t.aohArriveMin ?? null,
    aohDepartMin: t.aohDepartMin ?? null,
    yard: t.yard,
    track: t.assignedTrack ?? null,
    gate: t.gateLabel ?? null,
    emuModel: t.emuModel ?? null,
    carCount: t.carCount ?? null,
    emuNos: Array.isArray(t.emuNos) ? t.emuNos : [],
  };
  if (prevStation) out.prevStation = prevStation;
  if (nextStation) out.nextStation = nextStation;
  return out;
}

function main() {
  const raw = JSON.parse(fs.readFileSync(IN_PATH, 'utf8'));
  const trains = (raw.trains ?? []).map(toLiteTrain);
  const payload = {
    date: raw.date,
    stationCode: 'AOH',
    stationName: '上海虹桥',
    totalCount: trains.length,
    trains,
  };

  fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
  const json = JSON.stringify(payload);
  fs.writeFileSync(OUT_PATH, json);

  const bytes = Buffer.byteLength(json, 'utf8');
  console.log(`Wrote ${trains.length} trains to ${path.relative(REPO_ROOT, OUT_PATH)} (${bytes} bytes, ${(bytes / 1024).toFixed(1)} KB)`);
}

main();
