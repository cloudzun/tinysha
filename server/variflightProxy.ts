import fs from 'node:fs';
import path from 'node:path';

export interface VariFlightRecord {
  flightNumber: string;
  airlineName: string;
  airlineIata: string;
  ftype: string;
  genericModel: string;
  registration: string;
  rawAnum: string;
  direction: 'DEP' | 'ARR';
  depCode: string;
  arrCode: string;
  depCity: string;
  arrCity: string;
  depAirport: string;
  arrAirport: string;
  terminal: 'T1' | 'T2';
  boardGate: string;
  standGate: string;
  checkinTable: string;
  isRemoteBridge: boolean;
  planTime: string;
  estTime: string;
  actualTime: string;
  outgateTime: string;
  ingateTime: string;
  flightState: string;
  boardState: string;
  delayReason: string;
  ontimeRate: string;
  aircraftAge?: number;
  myFlownCount?: number;
  myLastFlownDate?: string;
}

export interface VariFlightLocation {
  anum: string;
  fnum: string;
  lat: number;
  lng: number;
  angle: number;
  speedKmh: number;
  heightM: number;
  dep: string;
  arr: string;
  updatetime: number;
  pic?: string;
}

interface DiskCachePayload {
  source: 'variflight' | 'sample';
  date: string;
  fetchedAt: string;
  count: number;
  flights: VariFlightRecord[];
}

const MCP_ENDPOINT = 'https://ai.variflight.com/servers/aviation/mcp';
const LOCATION_CACHE_TTL_MS = 30 * 1000;
const MAX_LOCATION_CACHE = 200;

const locationCache = new Map<string, { ts: number; data: VariFlightLocation }>();

function pruneLocationCache(now = Date.now()): void {
  for (const [key, entry] of locationCache) {
    if (now - entry.ts >= LOCATION_CACHE_TTL_MS) {
      locationCache.delete(key);
    }
  }
  while (locationCache.size >= MAX_LOCATION_CACHE) {
    let oldestKey: string | undefined;
    let oldestTs = Infinity;
    for (const [key, entry] of locationCache) {
      if (entry.ts < oldestTs) {
        oldestTs = entry.ts;
        oldestKey = key;
      }
    }
    if (oldestKey === undefined) break;
    locationCache.delete(oldestKey);
  }
}

export function resolveVariFlightApiKey(rootDir: string, headerOverride?: string): string {
  if (headerOverride && headerOverride.trim()) {
    return headerOverride.trim();
  }
  if (process.env.VARIFLIGHT_API_KEY && process.env.VARIFLIGHT_API_KEY.trim()) {
    return process.env.VARIFLIGHT_API_KEY.trim();
  }
  const envPath = path.join(rootDir, '.env.local');
  if (fs.existsSync(envPath)) {
    const content = fs.readFileSync(envPath, 'utf-8');
    for (const line of content.split(/\r?\n/)) {
      const m = /^\s*VARIFLIGHT_API_KEY\s*=\s*(.+?)\s*$/.exec(line);
      if (m && m[1]) {
        return m[1].replace(/^['"]|['"]$/g, '');
      }
    }
  }
  return '';
}

/**
 * Clean recursive-descent parser for Python literal dicts/lists returned in
 * VariFlight MCP text blocks (supports single/double quoted strings, numbers,
 * True/False/None, arrays, and dicts without eval).
 */
export function parsePythonLiteral(src: string): unknown {
  let i = 0;
  const len = src.length;

  function skipWs(): void {
    while (i < len && /\s/.test(src[i])) i++;
  }

  function parseValue(): unknown {
    skipWs();
    if (i >= len) throw new Error('Unexpected end of Python literal');
    const ch = src[i];
    if (ch === '{') return parseDict();
    if (ch === '[') return parseList();
    if (ch === "'" || ch === '"') return parseString();
    if (ch === '-' || (ch >= '0' && ch <= '9')) return parseNumber();
    if (src.startsWith('True', i)) {
      i += 4;
      return true;
    }
    if (src.startsWith('False', i)) {
      i += 5;
      return false;
    }
    if (src.startsWith('None', i)) {
      i += 4;
      return null;
    }
    throw new Error(`Unexpected token at ${i}: ${src.slice(i, i + 24)}`);
  }

  function parseString(): string {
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

  function parseNumber(): number {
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

  function parseList(): unknown[] {
    i++; // '['
    const arr: unknown[] = [];
    skipWs();
    if (src[i] === ']') {
      i++;
      return arr;
    }
    while (i < len) {
      arr.push(parseValue());
      skipWs();
      if (src[i] === ',') {
        i++;
        skipWs();
        if (src[i] === ']') {
          i++;
          return arr;
        }
      } else if (src[i] === ']') {
        i++;
        return arr;
      } else {
        throw new Error(`Expected , or ] at ${i}`);
      }
    }
    return arr;
  }

  function parseDict(): Record<string, unknown> {
    i++; // '{'
    const obj: Record<string, unknown> = {};
    skipWs();
    if (src[i] === '}') {
      i++;
      return obj;
    }
    while (i < len) {
      skipWs();
      const key = String(parseValue());
      skipWs();
      if (src[i] !== ':') throw new Error(`Expected : at ${i}`);
      i++;
      const val = parseValue();
      obj[key] = val;
      skipWs();
      if (src[i] === ',') {
        i++;
        skipWs();
        if (src[i] === '}') {
          i++;
          return obj;
        }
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

async function callVariFlightTool(
  apiKey: string,
  toolName: string,
  argsObj: Record<string, unknown>,
): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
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
        id: Date.now(),
        method: 'tools/call',
        params: {
          name: toolName,
          arguments: argsObj,
        },
      }),
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`VariFlight HTTP ${res.status}`);
    }
    const json = (await res.json()) as {
      result?: { content?: { type: string; text?: string }[]; isError?: boolean };
      error?: { message?: string };
    };
    if (json.error?.message) throw new Error(json.error.message);
    const text = json.result?.content?.[0]?.text ?? '';
    if (json.result?.isError) throw new Error(text || 'VariFlight tool error');
    return text;
  } finally {
    clearTimeout(timer);
  }
}

function parseToolPayload(text: string): Record<string, unknown> {
  const idx = text.indexOf('{');
  if (idx === -1) {
    throw new Error(`Unexpected VariFlight response: ${text.slice(0, 120)}`);
  }
  const parsed = parsePythonLiteral(text.slice(idx));
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Parsed payload is not an object');
  }
  return parsed as Record<string, unknown>;
}

function shanghaiTodayStr(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const m = parts.find((p) => p.type === 'month')?.value ?? '12';
  const d = parts.find((p) => p.type === 'day')?.value ?? '06';
  return `${y}-${m}-${d}`;
}

function formatChineseReg(raw: string): string {
  const clean = raw.trim().toUpperCase();
  if (/^B[0-9A-Z]{4}$/.test(clean)) {
    return `B-${clean.slice(1)}`;
  }
  return clean || '--';
}

function normalizeFlightItem(
  raw: Record<string, unknown>,
  direction: 'DEP' | 'ARR',
): VariFlightRecord | null {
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
  const terminal: 'T1' | 'T2' = termRaw.toUpperCase().includes('T1') ? 'T1' : 'T2';

  const bridgeStr =
    direction === 'DEP' ? String(raw.bridge ?? '') : String(raw.arr_bridge ?? '');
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
    direction === 'DEP'
      ? String(raw.DepStandGate ?? '')
      : String(raw.ArrStandGate ?? '');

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

const SHA_CORRIDORS: { dep: string; arr: string; direction: 'DEP' | 'ARR' }[] = [
  // Core SHA departures
  { dep: 'SHA', arr: 'PEK', direction: 'DEP' },
  { dep: 'SHA', arr: 'PKX', direction: 'DEP' },
  { dep: 'SHA', arr: 'CAN', direction: 'DEP' },
  { dep: 'SHA', arr: 'SZX', direction: 'DEP' },
  { dep: 'SHA', arr: 'TFU', direction: 'DEP' },
  { dep: 'SHA', arr: 'CKG', direction: 'DEP' },
  { dep: 'SHA', arr: 'XIY', direction: 'DEP' },
  { dep: 'SHA', arr: 'XMN', direction: 'DEP' },
  { dep: 'SHA', arr: 'HND', direction: 'DEP' },
  { dep: 'SHA', arr: 'HKG', direction: 'DEP' },
  // Core SHA arrivals
  { dep: 'PEK', arr: 'SHA', direction: 'ARR' },
  { dep: 'CAN', arr: 'SHA', direction: 'ARR' },
  { dep: 'SZX', arr: 'SHA', direction: 'ARR' },
  { dep: 'TFU', arr: 'SHA', direction: 'ARR' },
];

export async function fetchHongqiaoLiveFlights(
  rootDir: string,
  apiKey: string,
  forceRefresh = false,
): Promise<DiskCachePayload & { cached: boolean; isStaleDate: boolean; isSampleFixture: boolean }> {
  const dateStr = shanghaiTodayStr();
  const cacheDir = path.join(rootDir, '.cache');
  const cacheFile = path.join(cacheDir, `variflight-sha-${dateStr}.json`);
  const sampleFile = path.join(rootDir, 'data', 'sample-sha-flights.json');

  // Strategy B: 1) Check .cache/ first, 2) fall back to bundled data/sample-sha-flights.json (¥0, zero-key)
  if (!forceRefresh) {
    if (fs.existsSync(cacheDir)) {
      const candidates: string[] = [];
      if (fs.existsSync(cacheFile)) {
        candidates.push(cacheFile);
      } else {
        const files = fs
          .readdirSync(cacheDir)
          .filter((f) => /^variflight-sha-\d{4}-\d{2}-\d{2}\.json$/.test(f))
          .sort()
          .reverse();
        for (const f of files) {
          candidates.push(path.join(cacheDir, f));
        }
      }

      for (const file of candidates) {
        try {
          const saved = JSON.parse(fs.readFileSync(file, 'utf-8')) as DiskCachePayload;
          if (Array.isArray(saved.flights) && saved.flights.length > 0) {
            return {
              ...saved,
              cached: true,
              isStaleDate: saved.date !== dateStr,
              isSampleFixture: false,
            };
          }
        } catch {
          // try next snapshot
        }
      }
    }

    if (fs.existsSync(sampleFile)) {
      try {
        const sample = JSON.parse(fs.readFileSync(sampleFile, 'utf-8')) as DiskCachePayload;
        if (Array.isArray(sample.flights) && sample.flights.length > 0) {
          return {
            ...sample,
            source: 'sample',
            cached: true,
            isStaleDate: sample.date !== dateStr,
            isSampleFixture: true,
          };
        }
      } catch {
        // fall through to live fetch if sample unreadable
      }
    }
  }

  if (!apiKey.trim()) {
    throw new Error('未配置 VARIFLIGHT_API_KEY，请在 .env.local 配置自己的 Key 后再同步今日最新实况');
  }

  const allFlights: VariFlightRecord[] = [];
  const seenKey = new Set<string>();

  // Controlled concurrency of 4 corridors at a time
  for (let i = 0; i < SHA_CORRIDORS.length; i += 4) {
    const batch = SHA_CORRIDORS.slice(i, i + 4);
    const results = await Promise.allSettled(
      batch.map(async (c) => {
        const text = await callVariFlightTool(apiKey, 'searchFlightsByDepArr', {
          dep: c.dep,
          arr: c.arr,
          date: dateStr,
          detail: 'full',
        });
        const payload = parseToolPayload(text);
        const rawList = Array.isArray(payload.data) ? payload.data : [];
        return { rawList, direction: c.direction };
      }),
    );

    for (const r of results) {
      if (r.status !== 'fulfilled') continue;
      for (const item of r.value.rawList) {
        if (!item || typeof item !== 'object') continue;
        const norm = normalizeFlightItem(item as Record<string, unknown>, r.value.direction);
        if (!norm) continue;
        const dedup = `${norm.direction}:${norm.flightNumber}:${norm.planTime}`;
        if (seenKey.has(dedup)) continue;
        seenKey.add(dedup);
        allFlights.push(norm);
      }
    }
  }

  if (allFlights.length === 0) {
    // Fall back to stale cache if available
    if (fs.existsSync(cacheFile)) {
      const stale = JSON.parse(fs.readFileSync(cacheFile, 'utf-8')) as DiskCachePayload;
      return { ...stale, cached: true, isStaleDate: stale.date !== dateStr, isSampleFixture: false };
    }
    throw new Error('未能从飞常准获取到今日虹桥航班数据');
  }

  allFlights.sort((a, b) => a.planTime.localeCompare(b.planTime));

  const payload: DiskCachePayload = {
    source: 'variflight',
    date: dateStr,
    fetchedAt: new Date().toISOString(),
    count: allFlights.length,
    flights: allFlights,
  };

  fs.mkdirSync(cacheDir, { recursive: true });
  fs.writeFileSync(cacheFile, JSON.stringify(payload, null, 2), 'utf8');

  return { ...payload, cached: false, isStaleDate: false, isSampleFixture: false };
}

export async function fetchAircraftRealtimeLocation(
  apiKey: string,
  rawAnumInput: string,
): Promise<VariFlightLocation> {
  const anum = rawAnumInput.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  if (!anum || anum.length < 4) {
    throw new Error('无效的飞机注册号');
  }

  const cached = locationCache.get(anum);
  if (cached) {
    if (Date.now() - cached.ts < LOCATION_CACHE_TTL_MS) {
      return cached.data;
    }
    locationCache.delete(anum);
  }

  const text = await callVariFlightTool(apiKey, 'getRealtimeLocationByAnum', { anum });
  const parsed = parseToolPayload(text);
  const data = parsed.data as Record<string, unknown> | undefined;
  if (!data || typeof data !== 'object' || !data.position) {
    throw new Error(`未查询到 ${anum} 的实时 ADS-B 位置`);
  }
  const pos = data.position as { lat?: number; lng?: number };
  if (typeof pos.lat !== 'number' || typeof pos.lng !== 'number') {
    throw new Error(`${anum} 当前无有效经纬度坐标`);
  }

  const loc: VariFlightLocation = {
    anum: String(data.anum ?? anum),
    fnum: String(data.fnum ?? ''),
    lat: pos.lat,
    lng: pos.lng,
    angle: typeof data.angle === 'number' ? data.angle : 0,
    speedKmh: typeof data.speed === 'number' ? Math.round(data.speed) : 0,
    heightM: typeof data.height === 'number' ? Math.round(data.height) : 0,
    dep: String(data.dep ?? ''),
    arr: String(data.arr ?? ''),
    updatetime: typeof data.updatetime === 'number' ? data.updatetime : Math.floor(Date.now() / 1000),
    pic: typeof data.pic === 'string' ? data.pic : undefined,
  };

  const now = Date.now();
  locationCache.delete(anum);
  pruneLocationCache(now);
  locationCache.set(anum, { ts: now, data: loc });
  return loc;
}
