import { AIRLINES } from './airlines';
import {
  ReadsbJsonAdapter,
  SAMPLE_READSB_SNAPSHOT,
  type AircraftState,
  type ReadsbRawAircraft,
} from './provider';
import { fetchShaVariFlight, type VariFlightRecord } from './variflight';

export type DataSourceMode = 'variflight' | 'sim' | 'readsb' | 'readsb_demo' | 'fr24';

export type ConnectionStatus = 'idle' | 'polling' | 'connected' | 'demo' | 'error';

export interface DataSourceConfig {
  mode: DataSourceMode;
  variflightKey: string;
  readsbUrl: string;
  readsbIntervalSec: number;
  fr24Token: string;
  fr24IntervalSec: number;
}

const STORAGE_KEY = 'tinysha_datasource_v2';
const SECRETS_STORAGE_KEY = 'tinysha_secrets_v1';

interface PersistedDataSourceConfig {
  mode: DataSourceMode;
  readsbUrl: string;
  readsbIntervalSec: number;
  fr24IntervalSec: number;
}

interface SessionDataSourceSecrets {
  variflightKey: string;
  fr24Token: string;
}

const DEFAULT_CONFIG: DataSourceConfig = {
  mode: 'variflight',
  variflightKey: '',
  readsbUrl: 'http://127.0.0.1:8080/data/aircraft.json',
  readsbIntervalSec: 2,
  fr24Token: '',
  fr24IntervalSec: 30,
};

export function loadDataSourceConfig(): DataSourceConfig {
  let parsedLocal: Partial<DataSourceConfig> = {};
  let hasLegacySecrets = false;

  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as unknown;
      if (parsed && typeof parsed === 'object') {
        parsedLocal = parsed as Partial<DataSourceConfig>;
        hasLegacySecrets =
          Object.prototype.hasOwnProperty.call(parsedLocal, 'variflightKey') ||
          Object.prototype.hasOwnProperty.call(parsedLocal, 'fr24Token');
      }
    }
  } catch {
    parsedLocal = {};
  }

  let parsedSecrets: Partial<SessionDataSourceSecrets> = {};
  try {
    const rawSecrets = sessionStorage.getItem(SECRETS_STORAGE_KEY);
    if (rawSecrets) {
      const parsed = JSON.parse(rawSecrets) as unknown;
      if (parsed && typeof parsed === 'object') {
        parsedSecrets = parsed as Partial<SessionDataSourceSecrets>;
      }
    }
  } catch {
    parsedSecrets = {};
  }

  const validModes: DataSourceMode[] = ['variflight', 'sim', 'readsb', 'readsb_demo', 'fr24'];
  const publicCfg: PersistedDataSourceConfig = {
    mode: parsedLocal.mode && validModes.includes(parsedLocal.mode) ? parsedLocal.mode : 'variflight',
    readsbUrl:
      typeof parsedLocal.readsbUrl === 'string' && parsedLocal.readsbUrl
        ? parsedLocal.readsbUrl
        : DEFAULT_CONFIG.readsbUrl,
    readsbIntervalSec:
      typeof parsedLocal.readsbIntervalSec === 'number'
        ? parsedLocal.readsbIntervalSec
        : DEFAULT_CONFIG.readsbIntervalSec,
    fr24IntervalSec:
      typeof parsedLocal.fr24IntervalSec === 'number'
        ? parsedLocal.fr24IntervalSec
        : DEFAULT_CONFIG.fr24IntervalSec,
  };

  const legacyVariflightKey =
    typeof parsedLocal.variflightKey === 'string' ? parsedLocal.variflightKey : '';
  const legacyFr24Token =
    typeof parsedLocal.fr24Token === 'string' ? parsedLocal.fr24Token : '';

  const variflightKey =
    (typeof parsedSecrets.variflightKey === 'string' && parsedSecrets.variflightKey) ||
    legacyVariflightKey;
  const fr24Token =
    (typeof parsedSecrets.fr24Token === 'string' && parsedSecrets.fr24Token) ||
    legacyFr24Token;

  if (hasLegacySecrets) {
    try {
      if (variflightKey || fr24Token) {
        const migratedSecrets: SessionDataSourceSecrets = { variflightKey, fr24Token };
        sessionStorage.setItem(SECRETS_STORAGE_KEY, JSON.stringify(migratedSecrets));
      }
    } catch {
      // ignore storage errors
    }
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(publicCfg));
    } catch {
      // ignore storage errors
    }
  }

  return {
    ...publicCfg,
    variflightKey,
    fr24Token,
  };
}

export function saveDataSourceConfig(cfg: DataSourceConfig): void {
  const publicCfg: PersistedDataSourceConfig = {
    mode: cfg.mode,
    readsbUrl: cfg.readsbUrl,
    readsbIntervalSec: cfg.readsbIntervalSec,
    fr24IntervalSec: cfg.fr24IntervalSec,
  };
  const secrets: SessionDataSourceSecrets = {
    variflightKey: cfg.variflightKey,
    fr24Token: cfg.fr24Token,
  };

  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(publicCfg));
  } catch {
    // ignore storage errors
  }

  try {
    if (secrets.variflightKey || secrets.fr24Token) {
      sessionStorage.setItem(SECRETS_STORAGE_KEY, JSON.stringify(secrets));
    } else {
      sessionStorage.removeItem(SECRETS_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export class LiveSourceManager {
  private config: DataSourceConfig;
  private adapter = new ReadsbJsonAdapter(AIRLINES[0]);
  private liveAircraft: AircraftState[] = [];
  private variFlightRecords: VariFlightRecord[] = [];
  private variFlightDate = '';
  private variFlightCached = false;
  private variFlightIsSample = false;
  private variFlightIsStale = false;
  private status: ConnectionStatus = 'idle';
  private statusMessage = '准备同步飞常准虹桥实况...';
  private pollTimer: number | null = null;
  private lastPollTime = '';
  private onVariFlightLoaded?: (
    records: VariFlightRecord[],
    cached: boolean,
    date: string,
    isSample: boolean,
  ) => void;

  constructor(
    initialConfig: DataSourceConfig,
    onVariFlightLoaded?: (
      records: VariFlightRecord[],
      cached: boolean,
      date: string,
      isSample: boolean,
    ) => void,
  ) {
    this.config = initialConfig;
    this.onVariFlightLoaded = onVariFlightLoaded;
    if (initialConfig.mode !== 'sim') {
      this.restartPolling();
    }
  }

  public getConfig(): DataSourceConfig {
    return this.config;
  }

  public getStatus(): {
    status: ConnectionStatus;
    message: string;
    lastPollTime: string;
    count: number;
    variFlightCount: number;
    variFlightDate: string;
    variFlightCached: boolean;
    variFlightIsSample: boolean;
    variFlightIsStale: boolean;
  } {
    return {
      status: this.status,
      message: this.statusMessage,
      lastPollTime: this.lastPollTime,
      count: this.liveAircraft.length,
      variFlightCount: this.variFlightRecords.length,
      variFlightDate: this.variFlightDate,
      variFlightCached: this.variFlightCached,
      variFlightIsSample: this.variFlightIsSample,
      variFlightIsStale: this.variFlightIsStale,
    };
  }

  public getAircraft(): AircraftState[] {
    return this.liveAircraft;
  }

  public isSimDriven(): boolean {
    return this.config.mode === 'sim' || this.config.mode === 'variflight';
  }

  public updateConfig(next: Partial<DataSourceConfig>): void {
    this.config = { ...this.config, ...next };
    saveDataSourceConfig(this.config);
    this.restartPolling();
  }

  public async refreshVariFlight(force = true): Promise<void> {
    this.status = 'polling';
    this.statusMessage = '正在拉取飞常准今日虹桥班次...';
    try {
      const res = await fetchShaVariFlight(force, this.config.variflightKey);
      this.variFlightRecords = res.flights;
      this.variFlightDate = res.date;
      this.variFlightCached = res.cached;
      this.variFlightIsSample = Boolean(res.isSampleFixture || res.source === 'sample');
      this.variFlightIsStale = Boolean(res.isStaleDate);
      this.status = this.variFlightIsSample ? 'demo' : 'connected';
      this.lastPollTime = new Date(res.fetchedAt).toLocaleTimeString('zh-CN', {
        timeZone: 'Asia/Shanghai',
        hour12: false,
      });
      this.statusMessage = this.variFlightIsSample
        ? `教学样本快照 (${res.date} · ${res.count}班 · ¥0 免Key)`
        : this.variFlightIsStale
          ? `非今日缓存快照 (${res.date} · ${res.count}班 · ¥0)`
          : res.cached
            ? `本地快照复用 (${res.date} · ${res.count}班 · ¥0)`
            : `今日刚同步 ${res.date} 实况 (${res.count}班)`;
      this.onVariFlightLoaded?.(res.flights, res.cached, res.date, this.variFlightIsSample);
    } catch (err) {
      this.status = 'error';
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('VARIFLIGHT_API_KEY')) {
        this.statusMessage = '未配置飞常准 Key，已自动运行本地离线仿真（可在 .env.local 配置）';
      } else {
        this.statusMessage = msg ? `${msg}（已运行本地仿真）` : '飞常准未连接，已运行本地离线仿真';
      }
    }
  }

  public stop(): void {
    if (this.pollTimer !== null) {
      window.clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  /** Extrapolate live ADS-B / FR24 positions smoothly between polls at 60fps. */
  public interpolate(dtSec: number): void {
    if (this.isSimDriven()) return;
    const dt = Math.min(dtSec, 0.08);
    for (const ac of this.liveAircraft) {
      if (ac.speedMs <= 0.5) continue;
      const rad = (ac.heading * Math.PI) / 180;
      ac.x += Math.sin(rad) * ac.speedMs * dt;
      ac.y += Math.cos(rad) * ac.speedMs * dt;
    }
  }

  private restartPolling(): void {
    this.stop();
    if (this.config.mode === 'sim') {
      this.liveAircraft = [];
      this.status = 'idle';
      this.statusMessage = '本地仿真模式运行中（离线班表）';
      return;
    }

    if (this.config.mode === 'variflight') {
      this.liveAircraft = [];
      void this.refreshVariFlight(false);
      return;
    }

    if (this.config.mode === 'readsb_demo') {
      this.liveAircraft = this.adapter.convert(SAMPLE_READSB_SNAPSHOT);
      this.status = 'demo';
      this.statusMessage = `已载入示例 ADS-B 快照 (${this.liveAircraft.length} 架)`;
      this.lastPollTime = new Date().toLocaleTimeString('zh-CN', {
        timeZone: 'Asia/Shanghai',
        hour12: false,
      });
      return;
    }

    void this.pollOnce();
    const sec = this.config.mode === 'readsb' ? this.config.readsbIntervalSec : this.config.fr24IntervalSec;
    this.pollTimer = window.setInterval(() => void this.pollOnce(), Math.max(1, sec) * 1000);
  }

  private async pollOnce(): Promise<void> {
    this.status = 'polling';
    if (this.config.mode === 'readsb') {
      try {
        const res = await fetch(`/api/readsb?url=${encodeURIComponent(this.config.readsbUrl)}`);
        const data = (await res.json()) as { aircraft?: ReadsbRawAircraft[]; error?: string };
        if (!res.ok || data.error) {
          throw new Error(data.error ?? `HTTP ${res.status}`);
        }
        const recs = Array.isArray(data.aircraft) ? data.aircraft : [];
        this.liveAircraft = this.adapter.convert(recs);
        this.status = 'connected';
        this.statusMessage = `已连接本地 readsb (${this.liveAircraft.length} 架在场)`;
        this.lastPollTime = new Date().toLocaleTimeString('zh-CN', {
          timeZone: 'Asia/Shanghai',
          hour12: false,
        });
      } catch (err) {
        this.status = 'error';
        this.statusMessage = err instanceof Error ? err.message : 'readsb 连接失败';
      }
      return;
    }

    if (this.config.mode === 'fr24') {
      try {
        const res = await fetch('/api/fr24', {
          headers: { 'x-fr24-token': this.config.fr24Token },
        });
        const json = (await res.json()) as { data?: Record<string, unknown>[]; error?: string };
        if (!res.ok || json.error) {
          throw new Error(json.error ?? `HTTP ${res.status}`);
        }
        const recs: ReadsbRawAircraft[] = (json.data ?? []).map((item) => ({
          hex: String(item.hex ?? item.fr24_id ?? Math.random().toString(36).slice(2, 8)),
          flight:
            typeof item.callsign === 'string'
              ? item.callsign
              : typeof item.flight === 'string'
                ? item.flight
                : undefined,
          r: typeof item.reg === 'string' ? item.reg : undefined,
          t: typeof item.type === 'string' ? item.type : undefined,
          lat: typeof item.lat === 'number' ? item.lat : undefined,
          lon: typeof item.lon === 'number' ? item.lon : undefined,
          alt_baro: typeof item.alt === 'number' ? item.alt : undefined,
          gs: typeof item.gspeed === 'number' ? item.gspeed : undefined,
          track: typeof item.track === 'number' ? item.track : undefined,
          origin: typeof item.orig_iata === 'string' ? item.orig_iata : undefined,
          dest: typeof item.dest_iata === 'string' ? item.dest_iata : undefined,
        }));
        this.liveAircraft = this.adapter.convert(recs);
        this.status = 'connected';
        this.statusMessage = `FR24 实时同步 (${this.liveAircraft.length} 架)`;
        this.lastPollTime = new Date().toLocaleTimeString('zh-CN', {
          timeZone: 'Asia/Shanghai',
          hour12: false,
        });
      } catch (err) {
        this.status = 'error';
        this.statusMessage = err instanceof Error ? err.message : 'FR24 请求失败';
      }
    }
  }
}
