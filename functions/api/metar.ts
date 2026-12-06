const FALLBACK_METAR = {
  icaoId: 'ZSSS',
  name: 'Shanghai/Hongqiao Intl, SH, CN',
  temp: 21,
  dewp: 14,
  wdir: 30,
  wspd: 6,
  visib: '6+',
  altim: 1016,
  cover: 'FEW',
  clouds: [{ cover: 'FEW', base: 3000 }],
  rawOb: 'METAR ZSSS 060400Z 03003MPS 340V080 CAVOK 21/14 Q1016 NOSIG',
};

export async function onRequestGet(): Promise<Response> {
  const fetchedAt = new Date().toISOString();

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const upstream = await fetch(
      'https://aviationweather.gov/api/data/metar?ids=ZSSS&format=json',
      {
        headers: { 'User-Agent': 'TinySHA/1.0' },
        signal: controller.signal,
      },
    );
    clearTimeout(timer);

    if (!upstream.ok) {
      throw new Error(`HTTP ${upstream.status}`);
    }

    const data = (await upstream.json()) as unknown;
    const record = Array.isArray(data) && data.length > 0 ? data[0] : null;
    if (!record || typeof record !== 'object') {
      throw new Error('Empty METAR payload');
    }

    return new Response(
      JSON.stringify({
        source: 'live',
        fetchedAt,
        metar: record,
      }),
      {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'public, s-maxage=300, max-age=180',
        },
      },
    );
  } catch {
    return new Response(
      JSON.stringify({
        source: 'fallback',
        fetchedAt,
        metar: {
          ...FALLBACK_METAR,
          reportTime: fetchedAt,
        },
      }),
      {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'public, max-age=60',
        },
      },
    );
  }
}
