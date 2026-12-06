import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const MCP_ENDPOINT = 'https://ai.variflight.com/servers/aviation/mcp';

const ALREADY_FETCHED = new Set([
  'SHA->PEK', 'SHA->PKX', 'SHA->CAN', 'SHA->SZX', 'SHA->TFU',
  'SHA->CKG', 'SHA->XIY', 'SHA->XMN', 'SHA->HND', 'SHA->HKG',
  'PEK->SHA', 'CAN->SHA', 'SZX->SHA', 'TFU->SHA',
]);

const MISSING_ARR = ['PKX', 'CKG', 'XIY', 'XMN', 'HND', 'HKG'];
const T1_INTL_BIDIR = ['GMP', 'TSA', 'MFM'];
const DOMESTIC_BIDIR = [
  'CTU', 'KMG', 'WUH', 'CSX', 'SYX', 'TAO', 'FOC', 'CGO', 'TSN', 'HAK',
  'URC', 'DLC', 'SHE', 'HRB', 'WNZ', 'KWE', 'NNG', 'TNA', 'SJW', 'TYN',
  'LHW', 'KHN', 'CGQ', 'ZUH', 'SWA', 'JJN', 'NGB', 'YNT', 'HET',
];

const CORRIDORS = [
  ...MISSING_ARR.map((dep) => ({ dep, arr: 'SHA', direction: 'ARR' })),
  ...T1_INTL_BIDIR.flatMap((code) => [
    { dep: 'SHA', arr: code, direction: 'DEP' },
    { dep: code, arr: 'SHA', direction: 'ARR' },
  ]),
  ...DOMESTIC_BIDIR.flatMap((code) => [
    { dep: 'SHA', arr: code, direction: 'DEP' },
    { dep: code, arr: 'SHA', direction: 'ARR' },
  ]),
];

function readApiKey() {
  if (process.env.VARIFLIGHT_API_KEY?.trim()) {
    return process.env.VARIFLIGHT_API_KEY.trim();
  }
  const envPath = path.join(ROOT_DIR, '.env.local');
  if (fs.existsSync(envPath)) {
    const content = fs.readFileSync(envPath, 'utf-8');
    for (const line of content.split(/\r?\n/)) {
      const m = /^\s*VARIFLIGHT_API_KEY\s*=\s*(.+?)\s*$/.exec(line);
      if (m && m[1]) return m[1].replace(/^['"]|['"]$/g, '');
    }
  }
  return '';
}

function parsePythonLiteral(src) {
  let i = 0;
  const len = src.length;
  function skipWs() {
    while (i < len && /\s/.test(src[i])) i++;
  }
  function parseValue() {
    skipWs();
    if (i >= len) throw new Error('Unexpected end');
    const ch = src[i];
    if (ch === '{') return parseDict();
    if (ch === '[') return parseList();
    if (ch === "'" || ch === '"') return parseString();
    if (ch === '-' || (ch >= '0' && ch <= '9')) return parseNumber();
    if (src.startsWith('True', i)) { i += 4; return true; }
    if (src.startsWith('False', i)) { i += 5; return false; }
    if (src.startsWith('None', i)) { i += 4; return null; }
    throw new Error(`Unexpected token at ${i}: ${src.slice(i, i + 24)}`);
  }
  function parseString() {
    const quote = src[i++];
    let out = '';
    while (i < len) {
      const c = src[i++];
      if (c === quote) return out;
      if (c === '\\' && i < len) {
        const esc = src[i++];
        if (esc === 'n') out += '\n';
        else if (esc === 'r') out += '\r';
        else if (esc === 't') out += '\t';
        else if (esc === 'u' && i + 4 <= len) {
          out += String.fromCharCode(parseInt(src.slice(i, i + 4), 16));
          i += 4;
        } else if (esc === 'x' && i + 2 <= len) {
          out += String.fromCharCode(parseInt(src.slice(i, i + 2), 16));
          i += 2;
        } else {
          out += esc;
        }
      } else {
        out += c;
      }
    }
    return out;
  }
  function parseNumber() {
    const start = i;
    if (src[i] === '-') i++;
    while (i < len && /[0-9.]/.test(src[i])) i++;
    if (i < len && (src[i] === 'e' || src[i] === 'E')) {
      i++;
      if (src[i] === '+' || src[i] === '-') i++;
      while (i < len && /[0-9]/.test(src[i])) i++;
    }
    return Number(src.slice(start, i));
  }
  function parseList() {
    i++;
    const arr = [];
    skipWs();
    if (src[i] === ']') { i++; return arr; }
    while (i < len) {
      arr.push(parseValue());
      skipWs();
      if (src[i] === ',') {
        i++;
        skipWs();
        if (src[i] === ']') { i++; return arr; }
      } else if (src[i] === ']') {
        i++;
        return arr;
      } else {
        throw new Error(`Expected , or ] at ${i}`);
      }
    }
    return arr;
  }
  function parseDict() {
    i++;
    const obj = {};
    skipWs();
    if (src[i] === '}') { i++; return obj; }
    while (i < len) {
      skipWs();
      const key = String(parseValue());
      skipWs();
      if (src[i] !== ':') throw new Error(`Expected : at ${i}`);
      i++;
      obj[key] = parseValue();
      skipWs();
      if (src[i] === ',') {
        i++;
        skipWs();
        if (src[i] === '}') { i++; return obj; }
      } else if (src[i] === '}') {
        i++;
        return obj;
      } else {
        throw new Error(`Expected , or } at ${i}`);
      }
    }
    return obj;
  }
  return parseValue();
}

function formatChineseReg(raw) {
  const clean = raw.trim().toUpperCase();
  if (/^B[0-9A-Z]{4}$/.test(clean)) return `B-${clean.slice(1)}`;
  return clean || '--';
}

function normalizeFlightItem(raw, direction) {
  if (String(raw.ShareFlag ?? '0') === '1') return null;
  const flightNumber = String(raw.FlightNo ?? '').trim();
  if (!flightNumber) return null;

  const rawAnum = String(raw.AircraftNumber ?? '').trim().toUpperCase();
  const registration = formatChineseReg(rawAnum);
  const airlineIata = flightNumber.slice(0, 2);

  const depCode = String(raw.FlightDepcode ?? '');
  const arrCode = String(raw.FlightArrcode ?? '');
  const termRaw =
    direction === 'DEP'
      ? String(raw.FlightHTerminal ?? raw.FlightTerminal ?? 'T2')
      : String(raw.FlightTerminal ?? raw.FlightHTerminal ?? 'T2');
  const terminal = termRaw.toUpperCase().includes('T1') ? 'T1' : 'T2';

  const bridgeStr = direction === 'DEP' ? String(raw.bridge ?? '') : String(raw.arr_bridge ?? '');
  const isRemoteBridge = bridgeStr.includes('远机位');

  const planTime =
    direction === 'DEP'
      ? String(raw.FlightDeptimePlanDate ?? '')
      : String(raw.FlightArrtimePlanDate ?? '');
  const estTime =
    direction === 'DEP'
      ? String(raw.VeryZhunReadyDeptimeDate || raw.FlightDeptimeReadyDate || planTime)
      : String(raw.VeryZhunReadyArrtimeDate || raw.FlightArrtimeReadyDate || planTime);
  const actualTime =
    direction === 'DEP'
      ? String(raw.FlightDeptimeDate ?? '')
      : String(raw.FlightArrtimeDate ?? '');

  const standGate =
    direction === 'DEP' ? String(raw.DepStandGate ?? '') : String(raw.ArrStandGate ?? '');
  const ageNum = typeof raw.FlightYear === 'number' ? raw.FlightYear : undefined;

  return {
    flightNumber,
    airlineName: String(raw.FlightCompany ?? airlineIata),
    airlineIata,
    ftype: String(raw.ftype ?? 'A320'),
    genericModel: String(raw.generic ?? raw.ftype ?? ''),
    registration,
    rawAnum,
    direction,
    depCode,
    arrCode,
    depCity: String(raw.FlightDep ?? depCode),
    arrCity: String(raw.FlightArr ?? arrCode),
    depAirport: String(raw.FlightDepAirport ?? depCode),
    arrAirport: String(raw.FlightArrAirport ?? arrCode),
    terminal,
    boardGate: String(raw.BoardGate ?? '').trim(),
    standGate: standGate.trim(),
    checkinTable: String(raw.CheckinTable ?? '').trim(),
    isRemoteBridge,
    planTime,
    estTime,
    actualTime,
    outgateTime: String(raw.FlightOutgateTime ?? ''),
    ingateTime: String(raw.FlightIngateTime ?? ''),
    flightState: String(raw.FlightState ?? '计划'),
    boardState: String(raw.BoardState ?? '').trim(),
    delayReason: String(raw.DelayReason ?? '').trim(),
    ontimeRate: String(raw.OntimeRate ?? '').trim(),
    aircraftAge: ageNum,
  };
}

async function callSearch(apiKey, dep, arr, date) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 14_000);
  try {
    const res = await fetch(MCP_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        'X-API-Key': apiKey,
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: Math.floor(Math.random() * 1e6),
        method: 'tools/call',
        params: {
          name: 'searchFlightsByDepArr',
          arguments: { dep, arr, date, detail: 'full' },
        },
      }),
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    if (json.error?.message) throw new Error(json.error.message);
    const text = json.result?.content?.[0]?.text ?? '';
    if (json.result?.isError) throw new Error(text || 'MCP error');
    const idx = text.indexOf('{');
    if (idx === -1) throw new Error(`Unexpected text: ${text.slice(0, 120)}`);
    return parsePythonLiteral(text.slice(idx));
  } finally {
    clearTimeout(timer);
  }
}

async function main() {
  if (CORRIDORS.length !== 70) {
    throw new Error(`Expected 70 corridors, got ${CORRIDORS.length}`);
  }
  const seenCorridors = new Set();
  for (const c of CORRIDORS) {
    const key = `${c.dep}->${c.arr}`;
    if (ALREADY_FETCHED.has(key)) throw new Error(`Overlap with already fetched corridor: ${key}`);
    if (seenCorridors.has(key)) throw new Error(`Duplicate corridor: ${key}`);
    seenCorridors.add(key);
  }

  const apiKey = readApiKey();
  if (!apiKey) throw new Error('Missing VARIFLIGHT_API_KEY in .env.local');

  const cachePath = path.join(ROOT_DIR, '.cache', 'variflight-sha-2026-12-06.json');
  const samplePath = path.join(ROOT_DIR, 'data', 'sample-sha-flights.json');
  const existing = JSON.parse(fs.readFileSync(cachePath, 'utf-8'));
  const dateStr = existing.date || '2026-12-06';

  const mergedMap = new Map();
  for (const f of existing.flights) {
    mergedMap.set(`${f.direction}:${f.flightNumber}:${f.planTime}`, f);
  }
  const beforeCount = mergedMap.size;

  let attempted = 0;
  let succeeded = 0;
  let errors = [];
  let abortedForQuota = false;

  for (let i = 0; i < CORRIDORS.length; i += 5) {
    if (abortedForQuota) break;
    const batch = CORRIDORS.slice(i, i + 5);
    attempted += batch.length;
    const results = await Promise.allSettled(
      batch.map(async (c) => {
        const parsed = await callSearch(apiKey, c.dep, c.arr, dateStr);
        return { c, parsed };
      }),
    );

    for (const r of results) {
      if (r.status === 'rejected') {
        const msg = r.reason instanceof Error ? r.reason.message : String(r.reason);
        errors.push(msg);
        if (/余额|quota|insufficient|credit|402|403/i.test(msg)) {
          abortedForQuota = true;
        }
        continue;
      }
      const { c, parsed } = r.value;
      if (parsed?.data?.error) {
        errors.push(`${c.dep}->${c.arr}: ${parsed.data.error}`);
        continue;
      }
      succeeded++;
      const list = Array.isArray(parsed.data) ? parsed.data : [];
      for (const raw of list) {
        if (!raw || typeof raw !== 'object') continue;
        const norm = normalizeFlightItem(raw, c.direction);
        if (!norm) continue;
        mergedMap.set(`${norm.direction}:${norm.flightNumber}:${norm.planTime}`, norm);
      }
    }
    console.log(
      `Batch ${Math.floor(i / 5) + 1}/${Math.ceil(CORRIDORS.length / 5)} done | total unique flights: ${mergedMap.size}`,
    );
  }

  const allFlights = [...mergedMap.values()].sort((a, b) => a.planTime.localeCompare(b.planTime));
  const fetchedAt = new Date().toISOString();

  fs.mkdirSync(path.dirname(cachePath), { recursive: true });
  fs.writeFileSync(
    cachePath,
    JSON.stringify(
      {
        source: 'variflight',
        date: dateStr,
        fetchedAt,
        count: allFlights.length,
        flights: allFlights,
      },
      null,
      2,
    ),
    'utf-8',
  );

  fs.mkdirSync(path.dirname(samplePath), { recursive: true });
  fs.writeFileSync(
    samplePath,
    JSON.stringify(
      {
        source: 'sample',
        notice: '仅供课堂教学与离线实验使用的静态历史快照（2026-12-06），禁止商业二次分发',
        date: dateStr,
        fetchedAt,
        count: allFlights.length,
        flights: allFlights,
      },
      null,
      2,
    ),
    'utf-8',
  );

  const depCount = allFlights.filter((f) => f.direction === 'DEP').length;
  const arrCount = allFlights.filter((f) => f.direction === 'ARR').length;
  const t1Count = allFlights.filter((f) => f.terminal === 'T1').length;
  const t2Count = allFlights.filter((f) => f.terminal === 'T2').length;
  const c919Count = allFlights.filter(
    (f) => f.ftype.includes('919') || f.registration.startsWith('B-919'),
  ).length;
  const c909Count = allFlights.filter(
    (f) => f.ftype.includes('ARJ') || f.ftype.includes('909'),
  ).length;
  const intlCounts = ['HND', 'GMP', 'TSA', 'HKG', 'MFM'].map((code) => ({
    code,
    count: allFlights.filter((f) => f.depCode === code || f.arrCode === code).length,
  }));

  console.log('\n=== ENRICHMENT SUMMARY ===');
  console.log(`Corridors attempted: ${attempted}, succeeded: ${succeeded}, errors: ${errors.length}`);
  console.log(`Flights before: ${beforeCount} -> after: ${allFlights.length}`);
  console.log(`DEP: ${depCount}, ARR: ${arrCount} | T1: ${t1Count}, T2: ${t2Count}`);
  console.log(`C919: ${c919Count}, C909: ${c909Count}`);
  console.log(`T1 Intl/Regional: ${intlCounts.map((x) => `${x.code}=${x.count}`).join(', ')}`);
  if (errors.length > 0) console.log('Errors:', errors.slice(0, 10));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
