import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import {
  fetchAircraftRealtimeLocation,
  fetchHongqiaoLiveFlights,
  resolveVariFlightApiKey,
} from './server/variflightProxy';

interface CachedMetar {
  timestamp: number;
  payload: Record<string, unknown>;
}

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
  reportTime: new Date().toISOString(),
};

function isAllowedLocalHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  if (h === 'localhost' || h === '127.0.0.1' || h === '::1' || h === '[::1]') {
    return true;
  }
  if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(h)) return true;
  if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(h)) return true;
  const m172 = /^172\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/.exec(h);
  if (m172) {
    const second = Number(m172[1]);
    return second >= 16 && second <= 31;
  }
  return false;
}

function serveStaticDataJson(
  server: { middlewares: { use: (route: string, fn: (req: unknown, res: { statusCode: number; setHeader: (k: string, v: string) => void; end: (body?: string) => void }) => void) => void } },
  routePath: string,
  filePath: string,
): void {
  server.middlewares.use(routePath, (_req, res) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    try {
      if (!fs.existsSync(filePath)) {
        res.statusCode = 404;
        res.end(JSON.stringify({ error: `Missing static data file: ${path.basename(filePath)}` }));
        return;
      }
      const content = fs.readFileSync(filePath, 'utf-8');
      res.statusCode = 200;
      res.end(content);
    } catch (err) {
      res.statusCode = 500;
      res.end(
        JSON.stringify({
          error: err instanceof Error ? err.message : `Failed to read ${path.basename(filePath)}`,
        }),
      );
    }
  });
}

interface RateLimitRequest {
  headers?: Record<string, string | string[] | undefined>;
  socket?: { remoteAddress?: string };
}

interface RateLimitResponse {
  statusCode: number;
  setHeader: (name: string, value: string) => void;
  end: (body?: string) => void;
}

const RATE_LIMIT_WINDOW_MS = 60 * 1000;
const MAX_RATE_LIMIT_IPS = 1000;

function getClientIp(req: RateLimitRequest): string {
  const xff = req.headers?.['x-forwarded-for'];
  const rawXff = Array.isArray(xff) ? xff[0] : xff;
  if (typeof rawXff === 'string' && rawXff.trim()) {
    const first = rawXff.split(',')[0]?.trim();
    if (first) return first;
  }
  return req.socket?.remoteAddress || 'unknown';
}

function createRateLimiter(maxRequests: number, windowMs: number) {
  const hits = new Map<string, number[]>();

  return (req: RateLimitRequest, res: RateLimitResponse): boolean => {
    const now = Date.now();
    const cutoff = now - windowMs;
    const ip = getClientIp(req);

    if (hits.size > MAX_RATE_LIMIT_IPS) {
      for (const [key, timestamps] of hits) {
        const recent = timestamps.filter((ts) => ts > cutoff);
        if (recent.length === 0) {
          hits.delete(key);
        } else {
          hits.set(key, recent);
        }
      }
    }

    const existing = hits.get(ip);
    const recent = existing ? existing.filter((ts) => ts > cutoff) : [];

    if (recent.length >= maxRequests) {
      hits.set(ip, recent);
      const retryAfterMs = Math.max(1000, recent[0] + windowMs - now);
      const retryAfterSec = Math.ceil(retryAfterMs / 1000);
      res.statusCode = 429;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Retry-After', String(retryAfterSec));
      res.end(JSON.stringify({ error: '请求过于频繁，请稍后再试' }));
      return false;
    }

    recent.push(now);
    hits.set(ip, recent);
    return true;
  };
}

function tinyShaProxyPlugin(): Plugin {
  let cache: CachedMetar | null = null;
  const CACHE_TTL_MS = 5 * 60 * 1000;
  const rootDir = process.cwd();

  const metarLimiter = createRateLimiter(30, RATE_LIMIT_WINDOW_MS);
  const variflightShaLimiter = createRateLimiter(20, RATE_LIMIT_WINDOW_MS);
  const variflightLocationLimiter = createRateLimiter(30, RATE_LIMIT_WINDOW_MS);
  const readsbLimiter = createRateLimiter(60, RATE_LIMIT_WINDOW_MS);
  const fr24Limiter = createRateLimiter(20, RATE_LIMIT_WINDOW_MS);

  return {
    name: 'tinysha-api-proxies',
    configureServer(server) {
      // 0. Static sample JSON snapshots in dev
      serveStaticDataJson(
        server,
        '/data/sample-aoh-trains-lite.json',
        path.join(rootDir, 'data', 'sample-aoh-trains-lite.json'),
      );
      serveStaticDataJson(
        server,
        '/data/sample-sha-flights.json',
        path.join(rootDir, 'data', 'sample-sha-flights.json'),
      );

      // 1. Live ZSSS METAR proxy
      server.middlewares.use('/api/metar', async (req, res) => {
        if (!metarLimiter(req, res)) return;

        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');

        const now = Date.now();
        if (cache && now - cache.timestamp < CACHE_TTL_MS) {
          res.end(JSON.stringify(cache.payload));
          return;
        }

        try {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 5000);
          const response = await fetch(
            'https://aviationweather.gov/api/data/metar?ids=ZSSS&format=json',
            {
              headers: { 'User-Agent': 'TinySHA/1.0' },
              signal: controller.signal,
            },
          );
          clearTimeout(timer);

          if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
          }

          const data = (await response.json()) as unknown;
          const record = Array.isArray(data) && data.length > 0 ? data[0] : null;
          if (!record || typeof record !== 'object') {
            throw new Error('Empty METAR array');
          }

          const payload = {
            source: 'live',
            fetchedAt: new Date().toISOString(),
            metar: record,
          };
          cache = { timestamp: now, payload };
          res.end(JSON.stringify(payload));
        } catch {
          const payload = {
            source: 'fallback',
            fetchedAt: new Date().toISOString(),
            metar: {
              ...FALLBACK_METAR,
              reportTime: new Date().toISOString(),
            },
          };
          res.end(JSON.stringify(payload));
        }
      });

      // 2. VariFlight AI Open Platform: SHA real-time schedule & status (20-min disk cache)
      server.middlewares.use('/api/variflight/sha', async (req, res) => {
        if (!variflightShaLimiter(req, res)) return;

        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');

        try {
          const reqUrl = new URL(req.url ?? '', 'http://localhost');
          const force = reqUrl.searchParams.get('force') === '1';
          const headerKey =
            typeof req.headers['x-variflight-key'] === 'string'
              ? req.headers['x-variflight-key']
              : undefined;
          const apiKey = resolveVariFlightApiKey(rootDir, headerKey);
          if (force && !apiKey) {
            res.statusCode = 400;
            res.end(
              JSON.stringify({
                error: '未配置 VARIFLIGHT_API_KEY，请在 .env.local 配置自己的 Key 后再同步今日最新实况',
              }),
            );
            return;
          }

          const result = await fetchHongqiaoLiveFlights(rootDir, apiKey, force);
          res.end(JSON.stringify(result));
        } catch (err) {
          res.statusCode = 502;
          res.end(
            JSON.stringify({
              error: err instanceof Error ? err.message : '飞常准接口请求失败',
            }),
          );
        }
      });

      // 3. VariFlight AI Open Platform: Real-time aircraft GPS by tail number (30s cache)
      server.middlewares.use('/api/variflight/location', async (req, res) => {
        if (!variflightLocationLimiter(req, res)) return;

        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');

        try {
          const reqUrl = new URL(req.url ?? '', 'http://localhost');
          const anum = reqUrl.searchParams.get('anum') ?? '';
          const headerKey =
            typeof req.headers['x-variflight-key'] === 'string'
              ? req.headers['x-variflight-key']
              : undefined;
          const apiKey = resolveVariFlightApiKey(rootDir, headerKey);
          if (!apiKey) {
            res.statusCode = 400;
            res.end(JSON.stringify({ error: '未配置 VARIFLIGHT_API_KEY' }));
            return;
          }

          const loc = await fetchAircraftRealtimeLocation(apiKey, anum);
          res.end(JSON.stringify(loc));
        } catch (err) {
          res.statusCode = 502;
          res.end(
            JSON.stringify({
              error: err instanceof Error ? err.message : '实时位置查询失败',
            }),
          );
        }
      });

      // 4. Local RTL-SDR readsb / dump1090 proxy (LAN & localhost only)
      server.middlewares.use('/api/readsb', async (req, res) => {
        if (!readsbLimiter(req, res)) return;

        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');

        try {
          const reqUrl = new URL(req.url ?? '', 'http://localhost');
          const targetRaw = reqUrl.searchParams.get('url') ?? '';
          const parsed = new URL(targetRaw);
          if (parsed.protocol !== 'http:' || !isAllowedLocalHost(parsed.hostname)) {
            res.statusCode = 403;
            res.end(JSON.stringify({ error: '仅允许访问本机或局域网内的 readsb/dump1090 地址' }));
            return;
          }

          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 4000);
          const upstream = await fetch(parsed.toString(), { signal: controller.signal });
          clearTimeout(timer);

          if (!upstream.ok) {
            res.statusCode = upstream.status;
            res.end(JSON.stringify({ error: `readsb 上游返回 HTTP ${upstream.status}` }));
            return;
          }
          const json = (await upstream.json()) as Record<string, unknown>;
          res.end(JSON.stringify(json));
        } catch (err) {
          res.statusCode = 502;
          res.end(
            JSON.stringify({
              error: err instanceof Error ? err.message : '无法连接本地 readsb 接口',
            }),
          );
        }
      });

      // 5. Flightradar24 Commercial API proxy (requires user's own API token)
      server.middlewares.use('/api/fr24', async (req, res) => {
        if (!fr24Limiter(req, res)) return;

        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');

        const token = req.headers['x-fr24-token'];
        if (typeof token !== 'string' || !token.trim()) {
          res.statusCode = 400;
          res.end(JSON.stringify({ error: '请先在数据源面板中填写 Flightradar24 API Token' }));
          return;
        }

        try {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 6000);
          const upstream = await fetch(
            'https://fr24api.flightradar24.com/api/live/flight-positions/full?bounds=31.45,30.95,121.05,121.65',
            {
              headers: {
                Authorization: `Bearer ${token.trim()}`,
                Accept: 'application/json',
                'Accept-Version': 'v1',
              },
              signal: controller.signal,
            },
          );
          clearTimeout(timer);

          if (!upstream.ok) {
            res.statusCode = upstream.status;
            res.end(JSON.stringify({ error: `FR24 API 返回 HTTP ${upstream.status}` }));
            return;
          }
          const data = (await upstream.json()) as { data?: Record<string, unknown>[] };
          res.end(JSON.stringify({ data: Array.isArray(data.data) ? data.data : [] }));
        } catch (err) {
          res.statusCode = 502;
          res.end(
            JSON.stringify({
              error: err instanceof Error ? err.message : 'FR24 API 请求失败',
            }),
          );
        }
      });
    },
    closeBundle() {
      const destDir = path.join(rootDir, 'dist', 'data');
      for (const filename of ['sample-sha-flights.json', 'sample-aoh-trains-lite.json']) {
        const srcFile = path.join(rootDir, 'data', filename);
        if (fs.existsSync(srcFile)) {
          fs.mkdirSync(destDir, { recursive: true });
          fs.copyFileSync(srcFile, path.join(destDir, filename));
        }
      }
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [tinyShaProxyPlugin()],
  build: {
    chunkSizeWarningLimit: 600,
  },
});
