import type { AircraftModelCode, SpecialLiveryCode } from './airlines';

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

export interface VariFlightShaResponse {
  source: 'variflight' | 'sample';
  date: string;
  fetchedAt: string;
  cached: boolean;
  isStaleDate?: boolean;
  isSampleFixture?: boolean;
  count: number;
  flights: VariFlightRecord[];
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

export function mapVariFlightModel(
  ftype: string,
  generic: string,
  reg: string,
): { model: AircraftModelCode; specialLivery?: SpecialLiveryCode; isC919: boolean; specialNote?: string } {
  const f = ftype.toUpperCase();
  const g = generic.toUpperCase();
  const r = reg.toUpperCase();

  let model: AircraftModelCode = 'A320';
  if (f.includes('919') || g.includes('C919') || r.startsWith('B-919') || r.startsWith('B919')) {
    model = 'C919';
  } else if (f.includes('ARJ') || f.includes('909') || g.includes('ARJ21') || g.includes('C909')) {
    model = 'C909';
  } else if (f.startsWith('GLF') || g.includes('GULFSTREAM') || f.includes('G650')) {
    model = 'G650';
  } else if (f.startsWith('77') || f.startsWith('B77') || g.includes('777')) {
    model = 'B777';
  } else if (f.startsWith('35') || f.startsWith('A35') || g.includes('A350')) {
    model = 'A350';
  } else if (f.startsWith('78') || f.startsWith('B78') || g.includes('787')) {
    model = 'B787';
  } else if (f.startsWith('33') || f.startsWith('A33') || g.includes('A330')) {
    model = 'A330';
  } else if (
    f.startsWith('73') ||
    f.startsWith('B73') ||
    f.startsWith('B38') ||
    f.startsWith('B39') ||
    g.includes('737')
  ) {
    model = 'B737';
  }

  let specialLivery: SpecialLiveryCode | undefined;
  let specialNote: string | undefined;
  const isC919 = model === 'C919';

  if (isC919) {
    specialLivery = 'C919_FIRST';
    specialNote = r === 'B-919A' ? '全球首架商业运营 C919' : '国产大飞机 C919 今日实飞航班';
  } else if (r === 'B-2002') {
    specialLivery = 'MU_CIIE';
    specialNote = '东航·进博号主题彩绘';
  } else if (r === 'B-6507') {
    specialLivery = 'MU_DISNEY';
    specialNote = '东航·上海迪士尼主题彩绘';
  } else if (r === 'B-209R') {
    specialLivery = 'HO_PEONY';
    specialNote = '吉祥航空·梦旅生花彩绘';
  }

  return { model, specialLivery, isC919, specialNote };
}

export async function fetchShaVariFlight(
  force = false,
  customKey = '',
): Promise<VariFlightShaResponse> {
  const url = force ? '/api/variflight/sha?force=1' : '/api/variflight/sha';
  const headers: Record<string, string> = {};
  if (customKey.trim()) headers['x-variflight-key'] = customKey.trim();

  let res: Response | null = null;
  try {
    res = await fetch(url, { headers });
  } catch {
    res = null;
  }

  const contentType = (res?.headers.get('content-type') ?? '').toLowerCase();
  const isJson = contentType.includes('application/json');

  if (res && isJson) {
    const data = (await res.json()) as VariFlightShaResponse & { error?: string };
    if (!res.ok || data.error) {
      throw new Error(data.error ?? `HTTP ${res.status}`);
    }
    return data;
  }

  // Static deployment fallback (e.g. Cloudflare Pages without local Vite API proxy)
  if (force) {
    throw new Error(
      '在线演示版已内置 777 班免费教学快照；如需联网拉取今日实况，请克隆仓库到本地并在 .env.local 配置自己的 VARIFLIGHT_API_KEY',
    );
  }

  const staticRes = await fetch('./data/sample-sha-flights.json');
  if (!staticRes.ok) {
    throw new Error(`HTTP ${staticRes.status}`);
  }
  const sample = (await staticRes.json()) as Partial<VariFlightShaResponse> & {
    flights?: VariFlightRecord[];
  };
  const flights = Array.isArray(sample.flights) ? sample.flights : [];
  return {
    source: 'sample',
    date: typeof sample.date === 'string' ? sample.date : '2026-12-06',
    fetchedAt: typeof sample.fetchedAt === 'string' ? sample.fetchedAt : new Date().toISOString(),
    cached: true,
    isSampleFixture: true,
    count: flights.length,
    flights,
  };
}

export async function fetchTailLocation(
  anum: string,
  customKey = '',
): Promise<VariFlightLocation> {
  const headers: Record<string, string> = {};
  if (customKey.trim()) headers['x-variflight-key'] = customKey.trim();

  const res = await fetch(
    `/api/variflight/location?anum=${encodeURIComponent(anum)}`,
    { headers },
  );
  const contentType = (res.headers.get('content-type') ?? '').toLowerCase();
  if (!contentType.includes('application/json')) {
    throw new Error(
      '在线演示版未启用实时尾号雷达代理（保护 API 额度），请在本地环境中配置 VARIFLIGHT_API_KEY 后使用',
    );
  }
  const data = (await res.json()) as VariFlightLocation & { error?: string };
  if (!res.ok || data.error) {
    throw new Error(data.error ?? `HTTP ${res.status}`);
  }
  return data;
}
