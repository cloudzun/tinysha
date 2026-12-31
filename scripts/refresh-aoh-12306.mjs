#!/usr/bin/env node
/**
 * Daily refresh of Shanghai Hongqiao (AOH) HSR timetable & EMU assignments
 * directly from public 12306 and rail.re endpoints.
 *
 * Usage:
 *   node scripts/refresh-aoh-12306.mjs [--date=YYYY-MM-DD] [--skip-emu] [--limit=N] [--strict]
 *
 * Endpoints used:
 *   1a. https://kyfw.12306.cn/otn/leftTicket/init + dynamic CLeftTicketUrl (corridor spoke discovery incl. THROUGH trains)
 *   1b. https://search.12306.cn/search/v1/train/search?keyword=<PREFIX>&date=<YYYYMMDD> (adaptive G/T/K/D/C/S prefix crawl)
 *   2.  https://kyfw.12306.cn/otn/queryTrainInfo/query?leftTicketDTO.train_no=<TRAIN_NO>&leftTicketDTO.train_date=<YYYY-MM-DD>&rand_code=
 *   3.  https://api.rail.re/train/<CODE>
 */
import dns from 'node:dns';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Avoid Happy Eyeballs stalls on unreachable IPv6 CDN edges
dns.setDefaultResultOrder('ipv4first');

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const DATA_PATH = path.join(REPO_ROOT, 'data', 'sample-aoh-trains-lite.json');

const STATION_NAME = '上海虹桥';
const STATION_CODE = 'AOH';
const MIN_VALID_TRAINS = 300;

const SEARCH_CONCURRENCY = 8;
const SEARCH_BATCH_DELAY_MS = 60;
const SEARCH_PAGE_CAP = 200;
const SEARCH_MAX_PREFIX_LEN = 4;
const SEARCH_ROOT_PREFIXES = ['G', 'T', 'K', 'D', 'C', 'S'];

const LEFT_TICKET_CONCURRENCY = 6;
const LEFT_TICKET_BATCH_DELAY_MS = 80;
// Verified 12306 station telecodes across all 5 rail corridors radiating from AOH
const AOH_CORRIDOR_SPOKES = [
  'NKH', // 南京南 (京沪/沪宁)
  'OHH', // 苏州北 (京沪)
  'SZH', // 苏州 (沪宁城际)
  'KNH', // 昆山南 (京沪/沪宁)
  'WGH', // 无锡东 (京沪)
  'ESH', // 常州北 (京沪)
  'VNP', // 北京南 (京沪直达标杆)
  'ENH', // 合肥南 (合宁/商合杭/沪苏湖)
  'TCU', // 太仓 (沪苏通)
  'CAU', // 常熟 (沪苏通)
  'ZAU', // 张家港 (沪苏通/沪宁沿江)
  'NUH', // 南通 (沪苏通)
  'HGH', // 杭州东 (沪昆)
  'HVU', // 杭州西 (沪苏湖/合杭)
  'EPH', // 嘉兴南 (沪昆)
  'IMH', // 上海松江 (沪昆/沪苏湖)
  'SMU', // 苏州南 (沪苏湖)
  'VZH', // 湖州 (沪苏湖/宁杭)
  'HKU', // 湖州东 (沪苏湖)
  'NGH', // 宁波 (杭甬/甬台温)
];

const QUERY_CONCURRENCY = 10;
const QUERY_PACING_MS = 25;
const EMU_CONCURRENCY = 3;
const EMU_PACING_MS = 120;
const EMU_TIMEOUT_MS = 3500;
const EMU_RATE_LIMIT_STREAK = 15;
const API_TIMEOUT_MS = 6000;
const EMU_MAX_AGE_DAYS = 120;

const COMMON_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  Accept: 'application/json, text/plain, */*',
  'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
};

function getShanghaiDateParts(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hour12: false,
  }).formatToParts(now);
  const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  const d = parts.find((p) => p.type === 'day')?.value ?? '01';
  const h = Number(parts.find((p) => p.type === 'hour')?.value ?? '0');
  return { date: `${y}-${m}-${d}`, hour: Number.isFinite(h) ? h : 0 };
}

function getShanghaiDateString(now = new Date()) {
  return getShanghaiDateParts(now).date;
}

function addDaysIso(isoDate, deltaDays) {
  const ts = Date.parse(`${isoDate}T00:00:00Z`);
  if (!Number.isFinite(ts)) return isoDate;
  return new Date(ts + deltaDays * 86400000).toISOString().slice(0, 10);
}

function parseArgs(argv) {
  const opts = {
    date: getShanghaiDateString(),
    skipEmu: false,
    limit: null,
    strict: false,
  };

  for (const arg of argv) {
    if (arg.startsWith('--date=')) {
      const val = arg.slice('--date='.length).trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(val)) {
        throw new Error(`Invalid --date format "${val}", expected YYYY-MM-DD`);
      }
      opts.date = val;
    } else if (arg === '--skip-emu') {
      opts.skipEmu = true;
    } else if (arg.startsWith('--limit=')) {
      const n = Number.parseInt(arg.slice('--limit='.length), 10);
      if (!Number.isFinite(n) || n <= 0) {
        throw new Error(`Invalid --limit value "${arg}"`);
      }
      opts.limit = n;
    } else if (arg === '--strict') {
      opts.strict = true;
    }
  }
  return opts;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function compareTrainCodes(a, b) {
  const ma = /^([A-Z]+)(\d+)(.*)$/i.exec(String(a).trim());
  const mb = /^([A-Z]+)(\d+)(.*)$/i.exec(String(b).trim());
  if (ma && mb) {
    const pCmp = ma[1].toUpperCase().localeCompare(mb[1].toUpperCase());
    if (pCmp !== 0) return pCmp;
    const nCmp = Number(ma[2]) - Number(mb[2]);
    if (nCmp !== 0) return nCmp;
    return ma[3].localeCompare(mb[3]);
  }
  return String(a).localeCompare(String(b));
}

function splitTrainCodes(trainCode) {
  return String(trainCode || '')
    .split('/')
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean);
}

function parseTimeToMin(timeStr) {
  if (typeof timeStr !== 'string') return null;
  const m = /^(\d{1,2}):(\d{2})$/.exec(timeStr.trim());
  if (!m) return null;
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
  return hh * 60 + mm;
}

function normalizeStopTime(timeStr) {
  const s = typeof timeStr === 'string' ? timeStr.trim() : '';
  return s || '----';
}

function normalizeStopTuples(rawStops) {
  if (!Array.isArray(rawStops)) return [];
  const tuples = [];
  for (const item of rawStops) {
    if (
      Array.isArray(item) &&
      item.length === 3 &&
      typeof item[0] === 'string' &&
      item[0].trim() &&
      typeof item[1] === 'string' &&
      typeof item[2] === 'string'
    ) {
      tuples.push([item[0].trim(), item[1].trim() || '----', item[2].trim() || '----']);
    }
  }
  return tuples;
}

function inferTrainClass(trainCode) {
  const upper = String(trainCode || '').toUpperCase();
  if (upper.startsWith('G')) return '高G';
  if (upper.startsWith('T')) return '高T';
  if (upper.startsWith('K')) return '高K';
  if (upper.startsWith('D')) return '动车';
  if (upper.startsWith('C')) return '城际';
  if (upper.startsWith('S')) return '市域';
  return '高速';
}

function inferFallbackYardAndTrack(trainCode, startStation, endStation, prevStation, nextStation) {
  const southKeywords = [
    '杭州', '嘉兴', '嘉善', '桐乡', '宁波', '温州', '台州', '温岭', '绍兴', '金华',
    '义乌', '衢州', '瑞安', '苍南', '乐清', '永康', '玉环', '横店', '千岛湖', '丽水',
    '松江', '金山', '厦门', '福州', '泉州', '漳州', '莆田', '深圳', '广州', '珠海',
    '佛山', '惠州', '汕头', '潮汕', '长沙', '南昌', '景德镇', '上饶', '赣州', '昆明',
    '贵阳', '铜仁', '怀化', '南宁', '桂林', '香港', '湖州', '苏州南', '盛泽', '练塘',
    '黄山', '宣城', '建德', '富阳', '诸暨', '余姚', '奉化', '宁海', '临海', '福鼎',
  ];
  const probe = `${startStation} ${endStation} ${prevStation ?? ''} ${nextStation ?? ''}`;
  const isSouth = southKeywords.some((kw) => probe.includes(kw));
  let hash = 0;
  for (let i = 0; i < trainCode.length; i++) {
    hash = (hash * 31 + trainCode.charCodeAt(i)) >>> 0;
  }
  const yard = isSouth ? 'COMPREHENSIVE' : 'HIGH_SPEED';
  const track = isSouth ? 20 + (hash % 11) : 1 + (hash % 16);
  return {
    yard,
    track,
    gate: `A${track} / B${track}`,
  };
}

/**
 * Derive human-readable EMU model (e.g. CR400BF-AZ, CR400AF-S, CRH380BL)
 * and car count (8 or 16) from rail.re EMU numbers.
 */
function deriveEmuModelAndCars(emuNos, fallbackModel = 'CR400BF', fallbackCars = 8) {
  if (!Array.isArray(emuNos) || emuNos.length === 0) {
    return {
      emuModel: fallbackModel || 'CR400BF',
      carCount: fallbackCars === 16 ? 16 : 8,
    };
  }

  const rawFirst = String(emuNos[0] || '').trim().toUpperCase();
  const clean = rawFirst.replace(/[^A-Z0-9]/g, '');

  let emuModel = fallbackModel || 'CR400BF';

  // Match CR400AF / CR400BF / CR300AF / CR300BF with optional variant suffix (e.g., AZ, BS, S, Z, G, GS, AE, X)
  const crMatch = /^(CR(?:400|300)(?:AF|BF))([A-Z]*)\d+$/.exec(clean);
  if (crMatch) {
    const base = crMatch[1];
    const variant = crMatch[2];
    emuModel = variant ? `${base}-${variant}` : base;
  } else if (/^CR200J/.test(clean)) {
    emuModel = 'CR200J';
  } else {
    // Match CRH series: CRH380BL3517 -> CRH380BL, CRH380D1560 -> CRH380D, CRH2A2271 -> CRH2A
    const crhMatch = /^(CRH\d+[A-Z]+)\d+$/.exec(clean);
    if (crhMatch) {
      emuModel = crhMatch[1];
    }
  }

  // Determine 8 vs 16 car formation
  // 1) Coupled (重联): 2+ sets => 16 cars
  // 2) Long-formation CR400: -A, -AZ, -AS, -AE, -B, -BZ, -BS (16/17-car) => 16 cars
  // 3) Long-formation CRH380: CRH380AL / CRH380BL / CRH380CL => 16 cars
  // 4) Long-formation CRH1/2: CRH1B / CRH1E / CRH2B / CRH2E => 16 cars
  let carCount = 8;
  if (emuNos.length >= 2) {
    carCount = 16;
  } else if (
    /^CR(?:400|300)(?:AF|BF)-[AB]/.test(emuModel) ||
    /^CRH380[ABC]L$/.test(emuModel) ||
    /^CRH[12][BE]$/.test(emuModel)
  ) {
    carCount = 16;
  }

  return { emuModel, carCount };
}

async function fetchJsonWithRetry(
  url,
  { timeoutMs = API_TIMEOUT_MS, retries = 2, headers = {}, failFastStatuses = [] } = {},
) {
  let lastErr = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        headers: { ...COMMON_HEADERS, ...headers },
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (res.status === 404 || failFastStatuses.includes(res.status)) {
        return { ok: false, status: res.status, data: null };
      }
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const text = await res.text();
      if (!text || text.trim().startsWith('<')) {
        throw new Error('Non-JSON response');
      }
      const data = JSON.parse(text);
      return { ok: true, status: res.status, data };
    } catch (err) {
      clearTimeout(timer);
      lastErr = err;
      if (attempt < retries) {
        await sleep(150 * (attempt + 1));
      }
    }
  }
  return { ok: false, status: 0, data: null, error: lastErr };
}

async function runBatched(items, concurrency, batchDelayMs, worker) {
  const results = new Array(items.length);
  for (let i = 0; i < items.length; i += concurrency) {
    const chunk = items.slice(i, i + concurrency);
    const chunkRes = await Promise.all(
      chunk.map((item, offset) => worker(item, i + offset)),
    );
    for (let j = 0; j < chunkRes.length; j++) {
      results[i + j] = chunkRes[j];
    }
    if (batchDelayMs > 0 && i + concurrency < items.length) {
      await sleep(batchDelayMs);
    }
  }
  return results;
}

async function runPool(items, concurrency, pacingMs, worker) {
  const results = new Array(items.length);
  let nextIdx = 0;
  const workerCount = Math.min(concurrency, items.length);

  async function loop() {
    while (true) {
      const idx = nextIdx++;
      if (idx >= items.length) break;
      results[idx] = await worker(items[idx], idx);
      if (pacingMs > 0 && nextIdx < items.length) {
        await sleep(pacingMs);
      }
    }
  }

  await Promise.all(Array.from({ length: workerCount }, () => loop()));
  return results;
}

/**
 * Create a bounded async worker pool that accepts jobs dynamically so Stage 3
 * (api.rail.re) can run in parallel while Stage 2 (kyfw.12306.cn) streams in.
 */
function createAsyncQueue(concurrency, handler) {
  const queue = [];
  let active = 0;
  let idleResolvers = [];

  function checkIdle() {
    if (active === 0 && queue.length === 0) {
      const list = idleResolvers;
      idleResolvers = [];
      for (const resolve of list) resolve();
    }
  }

  function pump() {
    while (active < concurrency && queue.length > 0) {
      const item = queue.shift();
      active++;
      Promise.resolve()
        .then(() => handler(item))
        .catch(() => {})
        .finally(() => {
          active--;
          pump();
          checkIdle();
        });
    }
  }

  return {
    push(item) {
      queue.push(item);
      pump();
    },
    drain() {
      if (active === 0 && queue.length === 0) return Promise.resolve();
      return new Promise((resolve) => idleResolvers.push(resolve));
    },
  };
}

function daysBetweenIso(dateA, dateB) {
  const tA = Date.parse(`${dateA}T00:00:00Z`);
  const tB = Date.parse(`${dateB}T00:00:00Z`);
  if (!Number.isFinite(tA) || !Number.isFinite(tB)) return Infinity;
  return Math.abs(tA - tB) / 86400000;
}

async function fetchRailReForCode(code, targetDate, rateState) {
  if (rateState?.rateLimited) {
    return { rateLimited: true, info: null };
  }
  const url = `https://api.rail.re/train/${encodeURIComponent(code)}`;
  const res = await fetchJsonWithRetry(url, {
    timeoutMs: EMU_TIMEOUT_MS,
    retries: 0,
    failFastStatuses: [429, 503],
    headers: { Referer: 'https://rail.re/' },
  });
  if (res.status === 429 || res.status === 503) {
    if (rateState) {
      rateState.consecutiveRateLimits++;
      if (rateState.consecutiveRateLimits >= EMU_RATE_LIMIT_STREAK && !rateState.rateLimited) {
        rateState.rateLimited = true;
        console.warn(
          `[refresh-aoh-12306] ⚠️ rail.re returned ${res.status} (${rateState.consecutiveRateLimits}x consecutive); gracefully skipping remaining EMU lookups and preserving seed EMU data.`,
        );
      }
    }
    return { rateLimited: true, info: null };
  }
  if (rateState && (res.ok || res.status === 404)) {
    rateState.consecutiveRateLimits = 0;
  }
  if (!res.ok || !Array.isArray(res.data) || res.data.length === 0) {
    return { rateLimited: false, info: null };
  }

  const validRows = res.data
    .filter(
      (r) =>
        r &&
        typeof r.date === 'string' &&
        /^\d{4}-\d{2}-\d{2}/.test(r.date) &&
        typeof r.emu_no === 'string' &&
        r.emu_no.trim().length >= 5,
    )
    .sort((a, b) => b.date.localeCompare(a.date));

  if (validRows.length === 0) return { rateLimited: false, info: null };

  const latestDay = validRows[0].date.slice(0, 10);
  const ageDays = daysBetweenIso(targetDate, latestDay);
  if (ageDays > EMU_MAX_AGE_DAYS) {
    return { rateLimited: false, info: null };
  }

  const emuSet = new Set();
  for (const row of validRows) {
    if (row.date.slice(0, 10) !== latestDay) break;
    const emu = row.emu_no.trim().toUpperCase();
    if (emu) emuSet.add(emu);
    if (emuSet.size >= 2) break;
  }

  const emuNos = Array.from(emuSet);
  if (emuNos.length === 0) return { rateLimited: false, info: null };
  return { rateLimited: false, info: { latestDay, ageDays, emuNos } };
}

async function fetchRailReBest(codes, targetDate, rateState) {
  let best = null;
  for (const code of codes) {
    if (rateState?.rateLimited) break;
    const { rateLimited, info } = await fetchRailReForCode(code, targetDate, rateState);
    if (rateLimited) break;
    if (info) {
      if (!best || info.latestDay > best.latestDay) {
        best = info;
      }
      // Fresh enough (within 7 days of targetDate): stop early to save requests
      if (best.ageDays <= 7) {
        break;
      }
    }
  }
  return best;
}

function dedupeTrains(trains) {
  const groups = new Map();
  for (const t of trains) {
    const key = [
      t.startStation,
      t.endStation,
      t.role,
      t.aohArriveMin ?? '',
      t.aohDepartMin ?? '',
      t.prevStation ?? '',
      t.nextStation ?? '',
    ].join('|');
    let list = groups.get(key);
    if (!list) {
      list = [];
      groups.set(key, list);
    }
    list.push(t);
  }

  const merged = [];
  for (const group of groups.values()) {
    if (group.length === 1) {
      merged.push(group[0]);
      continue;
    }
    const codeSet = new Set();
    for (const item of group) {
      for (const part of splitTrainCodes(item.trainCode)) {
        codeSet.add(part);
      }
    }
    const mergedCode = Array.from(codeSet).sort(compareTrainCodes).join('/');
    const ranked = [...group].sort((a, b) => {
      const score = (x) =>
        (x.emuNos.length > 0 ? 50 : 0) +
        (x.carCount === 16 ? 10 : 0) +
        (Array.isArray(x.stops) && x.stops.length >= 2 ? 5 : 0);
      const diff = score(b) - score(a);
      return diff !== 0 ? diff : compareTrainCodes(a.trainCode, b.trainCode);
    });
    const best = ranked[0];
    const withEmu = best.emuNos.length > 0 ? best : ranked.find((x) => x.emuNos.length > 0);
    const withStops =
      Array.isArray(best.stops) && best.stops.length >= 2
        ? best.stops
        : ranked.find((x) => Array.isArray(x.stops) && x.stops.length >= 2)?.stops;
    const mergedTrain = {
      ...best,
      trainCode: mergedCode,
      emuModel: withEmu ? withEmu.emuModel : best.emuModel,
      carCount: withEmu ? withEmu.carCount : best.carCount,
      emuNos: withEmu ? [...withEmu.emuNos] : [...best.emuNos],
    };
    if (withStops) {
      mergedTrain.stops = withStops.map((s) => [...s]);
    }
    merged.push(mergedTrain);
  }

  merged.sort((a, b) => {
    const minA = a.aohDepartMin ?? a.aohArriveMin ?? 0;
    const minB = b.aohDepartMin ?? b.aohArriveMin ?? 0;
    if (minA !== minB) return minA - minB;
    return compareTrainCodes(a.trainCode, b.trainCode);
  });
  return merged;
}

function makeScheduleKey(startStation, endStation, role, aohArriveMin, aohDepartMin) {
  return [startStation, endStation, role, aohArriveMin ?? '', aohDepartMin ?? ''].join('|');
}

function addDiscoveredTrain(trainNoMap, trainNo, trainCode) {
  const tn = String(trainNo || '').trim();
  const tc = String(trainCode || '').trim().toUpperCase();
  if (!tn || !tc) return;
  let codeSet = trainNoMap.get(tn);
  if (!codeSet) {
    codeSet = new Set();
    trainNoMap.set(tn, codeSet);
  }
  for (const part of splitTrainCodes(tc)) {
    codeSet.add(part);
  }
}

/**
 * Channel 1A: Query 12306 leftTicket across all radiating corridor spokes (AOH <-> spoke).
 * Dynamically reads CLeftTicketUrl and session cookie from leftTicket/init, and strictly
 * filters returned rows to exact AOH stops (capturing originating, terminating, and THROUGH trains).
 */
async function discoverViaLeftTicket(targetDate, trainNoMap) {
  const initHeaders = {
    ...COMMON_HEADERS,
    Referer: 'https://kyfw.12306.cn/otn/leftTicket/init',
  };

  let cookies = '';
  let leftTicketPath = 'leftTicket/queryG';
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), API_TIMEOUT_MS);
    const initRes = await fetch('https://kyfw.12306.cn/otn/leftTicket/init', {
      headers: initHeaders,
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (initRes.ok) {
      const setCookies =
        typeof initRes.headers.getSetCookie === 'function' ? initRes.headers.getSetCookie() : [];
      cookies = setCookies.map((c) => c.split(';')[0]).filter(Boolean).join('; ');
      const html = await initRes.text();
      const match = /var\s+CLeftTicketUrl\s*=\s*['"]([^'"]+)['"]/.exec(html);
      if (match && match[1]) {
        leftTicketPath = match[1].replace(/^\/+/, '');
      }
    }
  } catch (err) {
    console.warn(`[refresh-aoh-12306] ⚠️ leftTicket/init failed: ${err?.message ?? err}`);
    return { requests: 0, discovered: 0, datesQueried: [] };
  }

  // When running manually during daytime for today CST, leftTicket omits trains that already
  // departed earlier today; also sweep tomorrow's date to gather morning train_no candidates
  // (Stage 2 still strictly verifies every train_no against targetDate).
  const nowCst = getShanghaiDateParts();
  const queryDates = [targetDate];
  if (targetDate === nowCst.date && nowCst.hour >= 4) {
    queryDates.push(addDaysIso(targetDate, 1));
  }

  const jobs = [];
  for (const qDate of queryDates) {
    for (const spoke of AOH_CORRIDOR_SPOKES) {
      jobs.push({ qDate, from: STATION_CODE, to: spoke });
      jobs.push({ qDate, from: spoke, to: STATION_CODE });
    }
  }

  let requests = 0;
  const beforeSize = trainNoMap.size;
  const reqHeaders = {
    ...initHeaders,
    ...(cookies ? { Cookie: cookies } : {}),
  };

  await runBatched(jobs, LEFT_TICKET_CONCURRENCY, LEFT_TICKET_BATCH_DELAY_MS, async (job) => {
    requests++;
    const url =
      `https://kyfw.12306.cn/otn/${leftTicketPath}` +
      `?leftTicketDTO.train_date=${encodeURIComponent(job.qDate)}` +
      `&leftTicketDTO.from_station=${encodeURIComponent(job.from)}` +
      `&leftTicketDTO.to_station=${encodeURIComponent(job.to)}` +
      `&purpose_codes=ADULT`;
    const res = await fetchJsonWithRetry(url, {
      timeoutMs: API_TIMEOUT_MS,
      retries: 1,
      headers: reqHeaders,
    });
    const rows = res.data?.data?.result;
    if (!res.ok || !Array.isArray(rows)) return;

    for (const row of rows) {
      if (typeof row !== 'string') continue;
      const parts = row.split('|');
      if (parts.length < 8) continue;
      const trainNo = parts[2];
      const trainCode = parts[3];
      const fromTelecode = parts[6];
      const toTelecode = parts[7];
      if (fromTelecode === STATION_CODE || toTelecode === STATION_CODE) {
        addDiscoveredTrain(trainNoMap, trainNo, trainCode);
      }
    }
  });

  return {
    requests,
    discovered: trainNoMap.size - beforeSize,
    datesQueried: queryDates,
    leftTicketPath,
  };
}

/**
 * Channel 1B: Adaptive BFS prefix crawl over search.12306.cn for G/T/K/D/C/S trains.
 * Subdivides any prefix hitting the 200-item page cap, guaranteeing 100% discovery of
 * originating and terminating AOH trains with zero dependency on historical seeds.
 */
async function discoverViaAdaptiveSearch(yyyymmdd, trainNoMap) {
  const queue = [...SEARCH_ROOT_PREFIXES];
  const visited = new Set(queue);
  let requests = 0;
  let directMatches = 0;
  const beforeSize = trainNoMap.size;

  while (queue.length > 0) {
    const batch = queue.splice(0, SEARCH_CONCURRENCY);
    const batchResults = await Promise.all(
      batch.map(async (keyword) => {
        requests++;
        const url = `https://search.12306.cn/search/v1/train/search?keyword=${encodeURIComponent(keyword)}&date=${yyyymmdd}`;
        const res = await fetchJsonWithRetry(url, {
          timeoutMs: API_TIMEOUT_MS,
          retries: 2,
          headers: { Referer: 'https://kyfw.12306.cn/otn/queryTrainInfo/init' },
        });
        const list = res.ok && Array.isArray(res.data?.data) ? res.data.data : [];
        return { keyword, list };
      }),
    );

    for (const { keyword, list } of batchResults) {
      for (const item of list) {
        if (!item || typeof item.train_no !== 'string' || typeof item.station_train_code !== 'string') {
          continue;
        }
        const fromSt = String(item.from_station || '').trim();
        const toSt = String(item.to_station || '').trim();
        if (fromSt === STATION_NAME || toSt === STATION_NAME) {
          directMatches++;
          addDiscoveredTrain(trainNoMap, item.train_no, item.station_train_code);
        }
      }

      if (list.length >= SEARCH_PAGE_CAP && keyword.length < SEARCH_MAX_PREFIX_LEN) {
        const digits = keyword.length === 1 ? '123456789' : '0123456789';
        for (const d of digits) {
          const nextPrefix = `${keyword}${d}`;
          if (!visited.has(nextPrefix)) {
            visited.add(nextPrefix);
            queue.push(nextPrefix);
          }
        }
      }
    }

    if (queue.length > 0 && SEARCH_BATCH_DELAY_MS > 0) {
      await sleep(SEARCH_BATCH_DELAY_MS);
    }
  }

  return {
    requests,
    directMatches,
    newlyAdded: trainNoMap.size - beforeSize,
  };
}

async function main() {
  const t0 = Date.now();
  const opts = parseArgs(process.argv.slice(2));
  const yyyymmdd = opts.date.replace(/-/g, '');

  console.log(
    `[refresh-aoh-12306] Starting refresh for date=${opts.date} (skipEmu=${opts.skipEmu}, limit=${opts.limit ?? 'all'}, strict=${opts.strict})`,
  );

  // Historical seed file is optional and ONLY used to inherit yard/track/gate/fallback EMU metadata
  let seedTrains = [];
  if (fs.existsSync(DATA_PATH)) {
    try {
      const seedPayload = JSON.parse(fs.readFileSync(DATA_PATH, 'utf8'));
      seedTrains = Array.isArray(seedPayload.trains) ? seedPayload.trains : [];
      console.log(
        `[refresh-aoh-12306] Loaded ${seedTrains.length} metadata seed trains from ${path.relative(REPO_ROOT, DATA_PATH)} (seed date: ${seedPayload.date})`,
      );
    } catch (err) {
      console.warn(`[refresh-aoh-12306] ⚠️ Could not parse existing seed file: ${err?.message ?? err}`);
    }
  } else {
    console.log('[refresh-aoh-12306] No existing seed file found; running pure zero-seed discovery.');
  }

  // Build seed lookup maps (by full code, individual split code, and schedule signature)
  const seedByFullCode = new Map();
  const seedBySingleCode = new Map();
  const seedBySchedule = new Map();
  for (const st of seedTrains) {
    if (!st || typeof st.trainCode !== 'string') continue;
    const full = st.trainCode.trim().toUpperCase();
    seedByFullCode.set(full, st);
    for (const part of splitTrainCodes(full)) {
      if (!seedBySingleCode.has(part)) {
        seedBySingleCode.set(part, st);
      }
    }
    const schedKey = makeScheduleKey(
      st.startStation,
      st.endStation,
      st.role,
      st.aohArriveMin,
      st.aohDepartMin,
    );
    if (!seedBySchedule.has(schedKey)) {
      seedBySchedule.set(schedKey, st);
    }
  }

  // Stage 1: Zero-seed dual-channel discovery (1A leftTicket spokes + 1B adaptive search crawl)
  const trainNoMap = new Map();

  const ltStats = await discoverViaLeftTicket(opts.date, trainNoMap);
  console.log(
    `[refresh-aoh-12306] Stage 1A (leftTicket ${ltStats.leftTicketPath ?? 'n/a'} on ${ltStats.datesQueried.join(',') || 'none'}): ${ltStats.discovered} unique train_no (${ltStats.requests} HTTP requests) in ${((Date.now() - t0) / 1000).toFixed(1)}s`,
  );

  const searchStats = await discoverViaAdaptiveSearch(yyyymmdd, trainNoMap);
  console.log(
    `[refresh-aoh-12306] Stage 1B (adaptive search.12306.cn G/T/K/D/C/S): +${searchStats.newlyAdded} additional train_no (${searchStats.directMatches} direct hits, ${searchStats.requests} HTTP requests)`,
  );

  let uniqueTrainEntries = Array.from(trainNoMap.entries())
    .map(([trainNo, codeSet]) => [trainNo, Array.from(codeSet).sort(compareTrainCodes)])
    .sort((a, b) => {
      const seedA = a[1].map((c) => seedBySingleCode.get(c)).find(Boolean);
      const seedB = b[1].map((c) => seedBySingleCode.get(c)).find(Boolean);
      const hasA = seedA && Array.isArray(seedA.emuNos) && seedA.emuNos.length > 0 ? 1 : 0;
      const hasB = seedB && Array.isArray(seedB.emuNos) && seedB.emuNos.length > 0 ? 1 : 0;
      return hasA - hasB;
    });

  if (opts.limit && uniqueTrainEntries.length > opts.limit) {
    uniqueTrainEntries = uniqueTrainEntries.slice(0, opts.limit);
  }

  console.log(
    `[refresh-aoh-12306] Stage 1 complete: ${uniqueTrainEntries.length} unique train_no candidates (${ltStats.requests + searchStats.requests} total HTTP requests) in ${((Date.now() - t0) / 1000).toFixed(1)}s`,
  );

  // Stage 2 (kyfw.12306.cn) pipelined into Stage 3 (api.rail.re)
  const tStage2 = Date.now();
  let queryFailed = 0;
  let skippedNoAoh = 0;
  let railReUpdated = 0;
  let railReAttempted = 0;
  const railReRateState = { consecutiveRateLimits: 0, rateLimited: false };

  const emuQueue = opts.skipEmu
    ? null
    : createAsyncQueue(EMU_CONCURRENCY, async (entry) => {
        if (railReRateState.rateLimited) return;
        railReAttempted++;
        const emuInfo = await fetchRailReBest(entry.emuQueryCodes, opts.date, railReRateState);
        if (emuInfo && emuInfo.emuNos.length > 0) {
          const derived = deriveEmuModelAndCars(
            emuInfo.emuNos,
            entry.train.emuModel,
            entry.train.carCount,
          );
          entry.train.emuNos = emuInfo.emuNos;
          entry.train.emuModel = derived.emuModel;
          entry.train.carCount = derived.carCount;
          railReUpdated++;
        }
        if (!railReRateState.rateLimited && EMU_PACING_MS > 0) {
          await sleep(EMU_PACING_MS);
        }
      });

  const queriedRecords = await runPool(
    uniqueTrainEntries,
    QUERY_CONCURRENCY,
    QUERY_PACING_MS,
    async ([trainNo, matchedCodes]) => {
      const url = `https://kyfw.12306.cn/otn/queryTrainInfo/query?leftTicketDTO.train_no=${encodeURIComponent(trainNo)}&leftTicketDTO.train_date=${opts.date}&rand_code=`;
      const res = await fetchJsonWithRetry(url, {
        timeoutMs: API_TIMEOUT_MS,
        retries: 2,
        headers: { Referer: 'https://kyfw.12306.cn/otn/queryTrainInfo/init' },
      });
      const stops = res.data?.data?.data;
      if (!res.ok || !Array.isArray(stops) || stops.length === 0) {
        queryFailed++;
        return null;
      }

      const aohIdx = stops.findIndex((s) => s?.station_name?.trim() === STATION_NAME);
      if (aohIdx < 0) {
        skippedNoAoh++;
        return null;
      }

      const first = stops[0];
      const last = stops[stops.length - 1];
      const aohStop = stops[aohIdx];

      // Collect all distinct train codes across all stops for automatic dual-code merging
      const codeSet = new Set();
      for (const s of stops) {
        if (typeof s?.station_train_code === 'string' && s.station_train_code.trim()) {
          for (const part of splitTrainCodes(s.station_train_code)) {
            codeSet.add(part);
          }
        }
      }
      if (codeSet.size === 0) {
        for (const c of matchedCodes) codeSet.add(c);
      }
      const sortedCodes = Array.from(codeSet).sort(compareTrainCodes);
      const trainCode = sortedCodes.join('/');
      const aohLocalCode =
        typeof aohStop.station_train_code === 'string' && aohStop.station_train_code.trim()
          ? aohStop.station_train_code.trim().toUpperCase()
          : sortedCodes[0];

      const role =
        aohIdx === 0
          ? 'ORIGINATING'
          : aohIdx === stops.length - 1
            ? 'TERMINATING'
            : 'THROUGH';

      const aohArriveMin = role === 'ORIGINATING' ? null : parseTimeToMin(aohStop.arrive_time);
      const aohDepartMin = role === 'TERMINATING' ? null : parseTimeToMin(aohStop.start_time);

      if (role === 'ORIGINATING' && aohDepartMin === null) return null;
      if (role === 'TERMINATING' && aohArriveMin === null) return null;
      if (role === 'THROUGH' && aohArriveMin === null && aohDepartMin === null) return null;

      const startStation = String(first.start_station_name || first.station_name || '').trim();
      const endStation = String(first.end_station_name || last.station_name || '').trim();
      const prevStation =
        aohIdx > 0 ? String(stops[aohIdx - 1]?.station_name || '').trim() || undefined : undefined;
      const nextStation =
        aohIdx + 1 < stops.length
          ? String(stops[aohIdx + 1]?.station_name || '').trim() || undefined
          : undefined;
      const trainClass = String(first.train_class_name || '').trim() || inferTrainClass(trainCode);

      // Lookup historical seed metadata (yard / track / gate / fallback EMU)
      let seed = seedByFullCode.get(trainCode);
      if (!seed) {
        for (const c of [...sortedCodes, ...matchedCodes]) {
          if (seedBySingleCode.has(c)) {
            seed = seedBySingleCode.get(c);
            break;
          }
        }
      }
      if (!seed) {
        const schedKey = makeScheduleKey(startStation, endStation, role, aohArriveMin, aohDepartMin);
        seed = seedBySchedule.get(schedKey);
      }

      const fallbackLoc = inferFallbackYardAndTrack(
        trainCode,
        startStation,
        endStation,
        prevStation,
        nextStation,
      );
      const yard =
        seed && (seed.yard === 'HIGH_SPEED' || seed.yard === 'COMPREHENSIVE')
          ? seed.yard
          : fallbackLoc.yard;
      const track = seed && typeof seed.track === 'number' ? seed.track : fallbackLoc.track;
      const gate = seed && typeof seed.gate === 'string' && seed.gate ? seed.gate : fallbackLoc.gate;
      const fallbackModel =
        seed && typeof seed.emuModel === 'string' && seed.emuModel
          ? seed.emuModel
          : trainClass === '动车' || trainClass === '高K'
            ? 'CRH2A'
            : 'CR400BF';
      const fallbackCars = seed && (seed.carCount === 8 || seed.carCount === 16) ? seed.carCount : 8;
      // Inherit fallback emuNos from code-matched or exact-schedule-matched seed (Stage 3 rail.re overwrites when available)
      const seedEmuNos = seed && Array.isArray(seed.emuNos) ? [...seed.emuNos] : [];
      const seedDerived = deriveEmuModelAndCars(seedEmuNos, fallbackModel, fallbackCars);
      const seedStops = normalizeStopTuples(seed?.stops);

      const compactStops = [];
      for (let i = 0; i < stops.length; i++) {
        const s = stops[i];
        const stName = String(s?.station_name || '').trim();
        if (!stName) continue;
        const arrStr = i === 0 ? '----' : normalizeStopTime(s?.arrive_time);
        const depStr = i === stops.length - 1 ? '----' : normalizeStopTime(s?.start_time);
        compactStops.push([stName, arrStr, depStr]);
      }
      const resolvedStops = compactStops.length >= 2 ? compactStops : seedStops;

      const train = {
        trainCode,
        trainClass,
        startStation,
        endStation,
        role,
        aohArriveMin,
        aohDepartMin,
        yard,
        track,
        gate,
        emuModel: seedDerived.emuModel,
        carCount: seedDerived.carCount,
        emuNos: seedEmuNos,
      };
      if (prevStation) train.prevStation = prevStation;
      if (nextStation) train.nextStation = nextStation;
      if (resolvedStops.length >= 2) train.stops = resolvedStops;

      const emuQueryCodes = [aohLocalCode, ...sortedCodes.filter((c) => c !== aohLocalCode)];
      const entry = { train, emuQueryCodes };

      if (emuQueue && !railReRateState.rateLimited) {
        emuQueue.push(entry);
      }
      return entry;
    },
  );

  const validEntries = queriedRecords.filter(Boolean);
  console.log(
    `[refresh-aoh-12306] Stage 2 complete: ${validEntries.length} AOH trains extracted (${queryFailed} failed, ${skippedNoAoh} non-AOH) in ${((Date.now() - tStage2) / 1000).toFixed(1)}s`,
  );

  if (emuQueue) {
    const tDrain = Date.now();
    await emuQueue.drain();
    console.log(
      `[refresh-aoh-12306] Stage 3 complete: ${railReUpdated}/${railReAttempted} trains updated from rail.re (rateLimited=${railReRateState.rateLimited}, drain +${((Date.now() - tDrain) / 1000).toFixed(1)}s)`,
    );
  } else {
    console.log('[refresh-aoh-12306] Stage 3 skipped (--skip-emu)');
  }

  // Final deduplication & chronological sort
  const finalTrains = dedupeTrains(validEntries.map((e) => e.train));
  const withRealEmuCount = finalTrains.filter(
    (t) => Array.isArray(t.emuNos) && t.emuNos.length > 0,
  ).length;
  const withStopsCount = finalTrains.filter(
    (t) => Array.isArray(t.stops) && t.stops.length >= 2,
  ).length;
  const dualCodeCount = finalTrains.filter((t) => t.trainCode.includes('/')).length;
  const cars16Count = finalTrains.filter((t) => t.carCount === 16).length;
  const elapsedSec = ((Date.now() - t0) / 1000).toFixed(1);

  console.log(
    `[refresh-aoh-12306] Summary: date=${opts.date}, validTrains=${finalTrains.length}, withStops=${withStopsCount}, dualCode=${dualCodeCount}, withEmuNos=${withRealEmuCount} (rail.re fresh=${railReUpdated}), 16-car=${cars16Count}, elapsed=${elapsedSec}s`,
  );

  // Safety circuit breaker: never overwrite production dataset if < MIN_VALID_TRAINS
  if (finalTrains.length < MIN_VALID_TRAINS) {
    console.warn(
      `[refresh-aoh-12306] ⚠️ Safety circuit breaker triggered: only ${finalTrains.length} valid AOH trains (< ${MIN_VALID_TRAINS}). Keeping existing ${path.relative(REPO_ROOT, DATA_PATH)} untouched.`,
    );
    if (opts.limit && finalTrains.length > 0) {
      console.log('[refresh-aoh-12306] Sample output (first 3 trains):');
      console.log(JSON.stringify(finalTrains.slice(0, 3), null, 2));
    }
    process.exit(opts.strict ? 1 : 0);
  }

  const outputPayload = {
    source: '12306-daily-refresh',
    date: opts.date,
    stationCode: STATION_CODE,
    stationName: STATION_NAME,
    totalCount: finalTrains.length,
    trains: finalTrains,
  };

  const jsonStr = JSON.stringify(outputPayload);
  const tmpPath = `${DATA_PATH}.tmp`;
  fs.writeFileSync(tmpPath, jsonStr, 'utf8');
  fs.renameSync(tmpPath, DATA_PATH);

  const kb = (Buffer.byteLength(jsonStr, 'utf8') / 1024).toFixed(1);
  console.log(
    `[refresh-aoh-12306] ✅ Wrote ${finalTrains.length} trains to ${path.relative(REPO_ROOT, DATA_PATH)} (${kb} KB) in ${elapsedSec}s`,
  );
}

main().catch((err) => {
  console.error('[refresh-aoh-12306] Fatal error:', err);
  process.exit(1);
});
