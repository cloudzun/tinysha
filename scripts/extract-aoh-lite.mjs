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

function compareTrainCodes(a, b) {
  const ma = /^([A-Z]+)(\d+)(.*)$/i.exec(a.trim());
  const mb = /^([A-Z]+)(\d+)(.*)$/i.exec(b.trim());
  if (ma && mb) {
    const pCmp = ma[1].toUpperCase().localeCompare(mb[1].toUpperCase());
    if (pCmp !== 0) return pCmp;
    const nCmp = Number(ma[2]) - Number(mb[2]);
    if (nCmp !== 0) return nCmp;
    return ma[3].localeCompare(mb[3]);
  }
  return a.localeCompare(b);
}

function getAohContext(t) {
  const stops = Array.isArray(t.stops) ? t.stops : [];
  const aohIdx = stops.findIndex((s) => s?.isAoh === true || s?.stationName === '上海虹桥');
  const prevStation = aohIdx > 0 ? stops[aohIdx - 1]?.stationName : undefined;
  const nextStation = aohIdx >= 0 && aohIdx + 1 < stops.length ? stops[aohIdx + 1]?.stationName : undefined;
  return { prevStation, nextStation };
}

function toLiteTrain(t, overrideTrainCode) {
  const { prevStation, nextStation } = getAohContext(t);

  const out = {
    trainCode: overrideTrainCode ?? t.trainCode,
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

function scoreRawTrain(t) {
  let score = 0;
  if (t.emuSource === 'rail.re') score += 100;
  if (Array.isArray(t.emuNos) && t.emuNos.length > 0) score += 50;
  if (t.carCount === 16) score += 10;
  if (typeof t.trainNo12306 === 'string' && typeof t.trainCode === 'string' && t.trainNo12306.includes(t.trainCode)) {
    score += 5;
  }
  return score;
}

function mergeRawGroup(group) {
  const codeSet = new Set();
  for (const item of group) {
    if (typeof item.trainCode !== 'string') continue;
    for (const part of item.trainCode.split('/')) {
      const trimmed = part.trim();
      if (trimmed) codeSet.add(trimmed);
    }
  }
  const sortedCodes = Array.from(codeSet).sort(compareTrainCodes);
  const mergedCode = sortedCodes.join('/');

  const ranked = [...group].sort((a, b) => {
    const scoreDiff = scoreRawTrain(b) - scoreRawTrain(a);
    if (scoreDiff !== 0) return scoreDiff;
    return compareTrainCodes(String(a.trainCode ?? ''), String(b.trainCode ?? ''));
  });

  const best = ranked[0];
  const out = toLiteTrain(best, mergedCode);

  if (!Array.isArray(out.emuNos) || out.emuNos.length === 0) {
    const withEmu = ranked.find((item) => Array.isArray(item.emuNos) && item.emuNos.length > 0);
    if (withEmu) {
      out.emuModel = withEmu.emuModel ?? out.emuModel;
      out.carCount = withEmu.carCount ?? out.carCount;
      out.emuNos = [...withEmu.emuNos];
    }
  }

  return out;
}

function main() {
  const raw = JSON.parse(fs.readFileSync(IN_PATH, 'utf8'));
  const rawTrains = Array.isArray(raw.trains) ? raw.trains : [];

  const groups = new Map();
  for (const t of rawTrains) {
    const { prevStation, nextStation } = getAohContext(t);
    const key =
      typeof t.trainNo12306 === 'string' && t.trainNo12306.trim()
        ? `id:${t.trainNo12306.trim()}`
        : `fb:${t.startStation}|${t.endStation}|${t.role}|${t.aohArriveMin ?? ''}|${t.aohDepartMin ?? ''}|${prevStation ?? ''}|${nextStation ?? ''}`;
    let list = groups.get(key);
    if (!list) {
      list = [];
      groups.set(key, list);
    }
    list.push(t);
  }

  const trains = Array.from(groups.values())
    .map(mergeRawGroup)
    .sort((a, b) => {
      const minA = a.aohDepartMin ?? a.aohArriveMin ?? 0;
      const minB = b.aohDepartMin ?? b.aohArriveMin ?? 0;
      if (minA !== minB) return minA - minB;
      return compareTrainCodes(a.trainCode, b.trainCode);
    });

  const dualCodeCount = trains.filter((t) => t.trainCode.includes('/')).length;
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
  console.log(
    `Merged ${rawTrains.length} raw -> ${trains.length} unique trains (${dualCodeCount} dual-code) in ${path.relative(REPO_ROOT, OUT_PATH)} (${bytes} bytes, ${(bytes / 1024).toFixed(1)} KB)`,
  );
}

main();
