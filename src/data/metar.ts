export type RunwayFlow = 'NORTH_36' | 'SOUTH_18';

export type WeatherCondition = 'CLEAR' | 'CLOUDY' | 'MIST' | 'RAIN' | 'STORM';

export type WeatherOverride = 'LIVE' | WeatherCondition;

export interface MetarData {
  source: 'live' | 'fallback';
  fetchedAt: string;
  icaoId: string;
  temp: number;
  dewp: number;
  wdir: number;
  wspdKt: number;
  wspdMps: number;
  visibLabel: string;
  altimHpa: number;
  cover: string;
  rawOb: string;
  condition: WeatherCondition;
  recommendedFlow: RunwayFlow;
}

export function parseCondition(rawOb: string, cover: string): WeatherCondition {
  const upper = rawOb.toUpperCase();
  // Only the observation body describes current weather: BECMG/TEMPO/NOSIG/RMK
  // are trend/remark groups (e.g. "BECMG TL1110 ... TSRA") and must not be read
  // as present weather, otherwise a sunny day renders as a thunderstorm.
  const trendIdx = upper.search(/\b(?:BECMG|TEMPO|NOSIG|RMK)\b/);
  const observed = trendIdx >= 0 ? upper.slice(0, trendIdx) : upper;
  if (/\bTS|\bVCTS|\+RA/.test(observed)) return 'STORM';
  if (/\bRA|\bDZ|\bSHRA|-RA/.test(observed)) return 'RAIN';
  if (/\bFG|\bBR|\bHZ/.test(observed)) return 'MIST';
  if (cover === 'BKN' || cover === 'OVC') return 'CLOUDY';
  return 'CLEAR';
}

export function applyWeatherOverride(
  base: MetarData | null,
  override: WeatherOverride,
): MetarData | null {
  if (override === 'LIVE' || !base) return base;

  const cleanRaw = base.rawOb.replace(/\s*\[SANDBOX [A-Z]+\]$/, '');
  const next: MetarData = {
    ...base,
    condition: override,
    rawOb: `${cleanRaw} [SANDBOX ${override}]`,
  };

  switch (override) {
    case 'STORM':
      next.wspdMps = Math.max(base.wspdMps, 14);
      next.wspdKt = Math.max(base.wspdKt, 27);
      next.visibLabel = '2.5 km';
      next.cover = 'OVC';
      break;
    case 'RAIN':
      next.wspdMps = Math.max(base.wspdMps, 7);
      next.wspdKt = Math.max(base.wspdKt, 14);
      next.visibLabel = '4.0 km';
      next.cover = 'OVC';
      break;
    case 'MIST':
      next.wspdMps = Math.max(1, Math.min(base.wspdMps, 3));
      next.wspdKt = Math.max(2, Math.min(base.wspdKt, 6));
      next.visibLabel = '800 m';
      next.cover = 'BKN';
      break;
    case 'CLOUDY':
      next.visibLabel = '8.0 km';
      next.cover = 'BKN';
      break;
    case 'CLEAR':
      next.visibLabel = '10km+';
      next.cover = 'CAVOK';
      break;
  }

  return next;
}

export function computeFlowFromWind(wdir: number): RunwayFlow {
  if (!Number.isFinite(wdir) || wdir <= 0) return 'NORTH_36';
  return wdir > 90 && wdir < 270 ? 'SOUTH_18' : 'NORTH_36';
}

export function weatherLabelZh(cond: WeatherCondition): string {
  switch (cond) {
    case 'STORM':
      return '雷雨';
    case 'RAIN':
      return '小雨';
    case 'MIST':
      return '轻雾/低能见度';
    case 'CLOUDY':
      return '多云';
    default:
      return '晴朗 CAVOK';
  }
}

export async function fetchZsssMetar(): Promise<MetarData> {
  const fallback: MetarData = {
    source: 'fallback',
    fetchedAt: new Date().toISOString(),
    icaoId: 'ZSSS',
    temp: 21,
    dewp: 14,
    wdir: 30,
    wspdKt: 6,
    wspdMps: 3,
    visibLabel: '10km+',
    altimHpa: 1016,
    cover: 'CAVOK',
    rawOb: 'METAR ZSSS 060400Z 03003MPS 340V080 CAVOK 21/14 Q1016 NOSIG',
    condition: 'CLEAR',
    recommendedFlow: 'NORTH_36',
  };

  try {
    const res = await fetch('/api/metar');
    if (!res.ok) return fallback;
    const json = (await res.json()) as {
      source?: 'live' | 'fallback';
      fetchedAt?: string;
      metar?: Record<string, unknown>;
    };
    const m = json.metar;
    if (!m) return fallback;

    const rawOb = typeof m.rawOb === 'string' ? m.rawOb : fallback.rawOb;
    const cover = typeof m.cover === 'string' ? m.cover : 'CAVOK';
    const wdir = typeof m.wdir === 'number' ? m.wdir : 30;
    const wspdKt = typeof m.wspd === 'number' ? m.wspd : 6;
    const temp = typeof m.temp === 'number' ? m.temp : 21;
    const dewp = typeof m.dewp === 'number' ? m.dewp : 14;
    const altimHpa = typeof m.altim === 'number' ? Math.round(m.altim) : 1016;
    const visib = m.visib !== undefined ? String(m.visib) : '6+';

    return {
      source: json.source === 'live' ? 'live' : 'fallback',
      fetchedAt: json.fetchedAt ?? new Date().toISOString(),
      icaoId: 'ZSSS',
      temp,
      dewp,
      wdir,
      wspdKt,
      wspdMps: Math.max(1, Math.round(wspdKt * 0.51444)),
      visibLabel: visib === '6+' ? '10km+' : `${visib} SM`,
      altimHpa,
      cover,
      rawOb,
      condition: parseCondition(rawOb, cover),
      recommendedFlow: computeFlowFromWind(wdir),
    };
  } catch {
    return fallback;
  }
}
