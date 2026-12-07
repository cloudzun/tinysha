import type { BusBoardRow, BusHubId } from '../data/busSchedule';
import { getShanghaiMinutesOfDay, type AohTrainLite, type HsrBoardRow } from '../data/hsrTrains';
import type { ConnectionStatus, DataSourceConfig, DataSourceMode } from '../data/liveSources';
import {
  weatherLabelZh,
  type MetarData,
  type RunwayFlow,
  type WeatherOverride,
} from '../data/metar';
import type { MetroDirectionDeparture, MetroStationKey } from '../data/metroSchedule';
import type { AircraftState } from '../data/provider';
import type { FidsFlightRow } from '../data/schedule';
import type { TransferSuggestion } from '../data/transferHelper';
import type { VariFlightLocation } from '../data/variflight';
import type { PickedEntity } from '../render/renderer';
import type { TimeOfDayMode } from '../render/theme';
import type { DispatchLogEntry } from '../sim/flightSim';
import type { GroundServiceVehicle, HsrTrain } from '../sim/transitSim';
import { CAMERA_PRESETS, EASTER_EGGS } from '../world/hongqiaoMap';
import { escapeAttr, escapeHtml } from './escapeHtml';
import { InspectorView } from './inspectorView';
import {
  renderTelemetryHtml,
  type FlightHourBucket,
  type HsrHourBucket,
  type TelemetryRenderData,
} from './telemetryPanel';

export type HubBoardTab = 'flight' | 'hsr' | 'metro' | 'bus';

export interface HubTelemetrySnapshot {
  hourlyFlights: number;
  taxiQueueCount: number;
  hsrNextHourCount: number;
  activeTransitCount: number;
  t2Occupied: number;
  t2Total: number;
  t1Occupied: number;
  t1Total: number;
  remoteOccupied: number;
  remoteTotal: number;
  runwayFlow: RunwayFlow;
  trackStates: ('IDLE' | 'ARRIVING' | 'BOARDING' | 'DEPARTING')[];
  trackTrainNos: string[];
}

export interface HudActions {
  onPreset: (presetId: string) => void;
  onTimeMode: (mode: TimeOfDayMode) => void;
  onSpeed: (speed: number) => void;
  onSetSimMinutes: (minutes: number | null) => void;
  onTogglePause: () => void;
  onToggleMetro: () => void;
  onToggleRoads: () => void;
  onToggleTransfers: () => void;
  onToggleLabels: () => void;
  onToggleWeather: () => void;
  onToggleSound: () => void;
  onToggleImmersive: () => void;
  onMinimapJump: (worldX: number, worldY: number) => void;
  onToggleFlow: () => void;
  onSelectTarget: (targetId: string) => void;
  onSelectFidsFlight: (row: FidsFlightRow) => void;
  onFidsOpen: () => FidsFlightRow[];
  onSelectHsrTrain: (trainCode: string) => void;
  onSelectMetroLine: (lineId: string) => void;
  onSelectBusRoute: (routeId: string) => void;
  onGetHsrRows: () => HsrBoardRow[];
  onGetHsrScheduleMap?: () => Map<string, AohTrainLite>;
  onGetMetroRows: () => MetroDirectionDeparture[];
  onGetBusRows: () => BusBoardRow[];
  onGetTransfersForHsr: (train: HsrTrain) => TransferSuggestion[];
  onGetTransfersForAircraft: (ac: AircraftState) => TransferSuggestion[];
  onToggleFollow: (entityId: string) => void;
  onCloseInspector: () => void;
  onFocusEgg: (eggId: string) => void;
  onUpdateDataSource: (next: Partial<DataSourceConfig>) => void;
  onRefreshVariFlight: () => void;
  onQueryTailGps: (ac: AircraftState) => void;
  onOpenSearch?: () => void;
  onCapturePhoto?: () => void;
  onWeatherOverride?: (override: WeatherOverride) => void;
  onToggleManualAtc?: () => void;
  onToggleSingleRunway?: () => void;
  onGrantTakeoffClearance?: (aircraftId: string) => void;
  onTriggerGoAround?: (aircraftId: string) => void;
  onExpeditePushback?: (aircraftId: string) => void;
  onHighlightTransfer?: (suggestion: TransferSuggestion | null) => void;
  onGetGroundServices?: (aircraftId: string) => GroundServiceVehicle[];
}

export interface HudState {
  metar: MetarData | null;
  runwayFlow: RunwayFlow;
  timeMode: TimeOfDayMode;
  simSpeed: number;
  simNowDate: Date;
  isSimTimeCustom: boolean;
  isPaused: boolean;
  showMetro: boolean;
  showRoads: boolean;
  showTransfers: boolean;
  showLabels: boolean;
  showWeatherFx: boolean;
  soundEnabled: boolean;
  immersiveMode: boolean;
  activePreset: string;
  discoveredEggs: Set<string>;
  selected: PickedEntity | null;
  followEntityId: string | null;
  dispatchLogs: DispatchLogEntry[];
  aircraftCount: number;
  hsrCount: number;
  metroCount: number;
  busCount: number;
  hsrSnapshotDate: string;
  hsrTotalCount: number;
  fidsRows: FidsFlightRow[];
  hasVariFlightSchedule: boolean;
  lastTailGps: { aircraftId: string; loc: VariFlightLocation; distanceKm: number; onMap: boolean } | null;
  gpsLoadingId: string | null;
  dataSourceConfig: DataSourceConfig;
  dataSourceStatus: {
    status: ConnectionStatus;
    message: string;
    lastPollTime: string;
    count: number;
    variFlightCount: number;
    variFlightDate: string;
    variFlightCached: boolean;
    variFlightIsSample: boolean;
    variFlightIsStale: boolean;
  };
  telemetry: HubTelemetrySnapshot;
  weatherOverride?: WeatherOverride;
  manualAtcMode?: boolean;
  singleRunwayMode?: boolean;
  awaitingClearanceFlights?: { id: string; flightNumber: string; runwayId?: string; gateId: string }[];
  activeTransferId?: string | null;
  flightHistogram?: FlightHourBucket[];
  hsrHistogram?: HsrHourBucket[];
}

const SAFE_COLOR_RE = /^[#a-zA-Z0-9(),.%\s-]+$/;
const SAFE_TONES = new Set(['green', 'amber', 'cyan', 'rose', 'slate']);

const WEATHER_SANDBOX_OPTIONS: { mode: WeatherOverride; label: string }[] = [
  { mode: 'LIVE', label: '实况 (LIVE)' },
  { mode: 'CLEAR', label: '晴朗 (CLEAR)' },
  { mode: 'MIST', label: '轻雾 (MIST)' },
  { mode: 'RAIN', label: '小雨 (RAIN)' },
  { mode: 'STORM', label: '雷暴 (STORM)' },
];

function sanitizeColor(color: string | undefined, fallback = '#38bdf8'): string {
  if (!color) return fallback;
  const trimmed = color.trim();
  return SAFE_COLOR_RE.test(trimmed) ? trimmed : fallback;
}

function sanitizeTone(tone: string | undefined, fallback = 'slate'): string {
  return tone && SAFE_TONES.has(tone) ? tone : fallback;
}

function getShanghaiHourInt(date: Date = new Date()): number {
  const hh = date.toLocaleTimeString('en-GB', {
    timeZone: 'Asia/Shanghai',
    hour12: false,
    hour: '2-digit',
  });
  return Number(hh) || 0;
}

export class TinyShaHud {
  private root: HTMLElement;
  private actions: HudActions;
  private topBarEl!: HTMLElement;
  private clockBtnEl!: HTMLButtonElement;
  private statsEl!: HTMLElement;
  private sourceBadgeEl!: HTMLElement;
  private metarBtnEl!: HTMLButtonElement;
  private metarPopoverEl!: HTMLElement;
  private clockPopoverEl!: HTMLElement;
  private telemetryPopoverEl!: HTMLElement;
  private eggPopoverEl!: HTMLElement;
  private eggCountEl!: HTMLElement;
  private fidsPanelEl!: HTMLElement;
  private fidsTitleEl!: HTMLElement;
  private fidsHintEl!: HTMLElement;
  private fidsSearchEl!: HTMLInputElement;
  private hubBoardBodyEl!: HTMLElement;
  private dsPanelEl!: HTMLElement;
  private dsStatusEl!: HTMLElement;
  private atcClearanceHostEl!: HTMLElement;
  private dispatchListEl!: HTMLElement;
  private dispatchCardBodyEl!: HTMLElement;
  private inspectorContainerEl!: HTMLElement;
  private inspectorView!: InspectorView;
  private minimapCardEl!: HTMLElement;
  private minimapBodyEl!: HTMLElement;
  private minimapCanvasEl!: HTMLCanvasElement;
  private exitImmersiveBtnEl!: HTMLButtonElement;
  private toastEl!: HTMLElement;

  private dispatchCollapsed = false;
  private minimapCollapsed = false;
  private metarPopoverOpen = false;
  private clockPopoverOpen = false;
  private telemetryPopoverOpen = false;
  private eggPopoverOpen = false;
  private fidsOpen = false;
  private dsOpen = false;

  private activeHubTab: HubBoardTab = 'flight';
  private fidsDirFilter: 'ALL' | 'DEP' | 'ARR' = 'ALL';
  private fidsTermFilter: 'ALL' | 'T2' | 'T1' | 'FBO' = 'ALL';
  private hsrRoleFilter: 'ALL' | 'ORIGINATING' | 'TERMINATING' | 'THROUGH' = 'ALL';
  private hsrYardFilter: 'ALL' | 'HIGH_SPEED' | 'COMPREHENSIVE' = 'ALL';
  private metroStationFilter: 'ALL' | MetroStationKey = 'ALL';
  private busHubFilter: 'ALL' | BusHubId = 'ALL';
  private fidsSearchQuery = '';

  private lastState: HudState | null = null;
  private lastFidsRows: FidsFlightRow[] = [];
  private lastBoardRenderMs = 0;
  private lastClockSignature = '';
  private lastTelemetrySignature = '';
  private lastMetarSignature = '';
  private lastEggSignature = '';
  private lastDispatchSignature = '';
  private lastStateMeta = {
    hasVariFlightSchedule: false,
    variFlightDate: '',
    variFlightCount: 0,
    variFlightIsSample: false,
    variFlightIsStale: false,
    hsrSnapshotDate: '',
    hsrTotalCount: 0,
  };

  private toastTimer: number | null = null;

  public getMinimapCanvas(): HTMLCanvasElement | null {
    return this.minimapCollapsed ? null : this.minimapCanvasEl;
  }

  public isMinimapCollapsed(): boolean {
    return this.minimapCollapsed;
  }

  public isTelemetryOpen(): boolean {
    return this.telemetryPopoverOpen;
  }

  constructor(root: HTMLElement, actions: HudActions, initial: HudState) {
    this.root = root;
    this.actions = actions;
    this.buildDom(initial);
    this.update(initial);
  }

  private buildDom(initial: HudState): void {
    this.root.innerHTML = `
      <div class="hud-top-bar">
        <div class="hud-top-left">
          <div class="pill">
            <span class="brand-dot"></span>
            <span class="brand-title">TINY SHA · 虹桥</span>
            <span class="source-badge" id="hud-source-badge">飞常准</span>
            <button class="icon-btn mono clock-btn" id="btn-clock" title="点击调节仿真时钟与早晚高峰时段">--:--:-- CST</button>
            <span class="mono muted" id="hud-stats">0机 · 0高铁 · 0铁 · 0交</span>
          </div>
          <button class="btn-pill" id="btn-metar" title="查看 ZSSS 实时气象、天气沙盒并切换跑道运行方向">
            ZSSS 加载中...
          </button>
        </div>

        <div class="hud-top-right">
          <div class="pill-group" id="preset-group">
            ${CAMERA_PRESETS.map(
              (p) =>
                `<button class="btn ${p.id === initial.activePreset ? 'active' : ''}" data-preset="${escapeAttr(p.id)}">${escapeHtml(p.label)}</button>`,
            ).join('')}
          </div>
          <div class="pill-group" id="time-group">
            <button class="btn active" data-time="auto">实时</button>
            <button class="btn" data-time="day">白天</button>
            <button class="btn" data-time="sunset">黄昏</button>
            <button class="btn" data-time="night">夜景</button>
          </div>
          <div class="pill-group" id="speed-group">
            <button class="btn active" data-speed="1">1×</button>
            <button class="btn" data-speed="2">2×</button>
            <button class="btn" data-speed="4">4×</button>
          </div>
          <button class="btn-pill" id="btn-search" title="快捷搜索航班、高铁、轨交、公交与地标 (⌘K / Ctrl+K)">搜索 ⌘K</button>
          <button class="btn-pill" id="btn-fids">枢纽大屏</button>
          <button class="btn-pill" id="btn-telemetry">态势</button>
          <button class="btn-pill" id="btn-ds">数据源</button>
          <button class="btn-pill ${initial.showMetro ? 'active' : ''}" id="btn-metro">地铁</button>
          <button class="btn-pill ${initial.showRoads ? 'active' : ''}" id="btn-roads" title="显示或隐藏城市路网、高架与枢纽公交图层 (快捷键 R)">路网</button>
          <button class="btn-pill ${initial.showTransfers ? 'active' : ''}" id="btn-transfers">换乘</button>
          <button class="btn-pill ${initial.showLabels ? 'active' : ''}" id="btn-labels">标签</button>
          <button class="btn-pill ${initial.showWeatherFx ? 'active' : ''}" id="btn-weather">天气</button>
          <button class="btn-pill" id="btn-sound">音效:关</button>
          <button class="btn-pill" id="btn-eggs">彩蛋 <span id="egg-count">0</span>/${EASTER_EGGS.length}</button>
          <button class="btn-pill" id="btn-photo" title="拍摄虹桥枢纽明信片留念">留念</button>
          <button class="btn-pill" id="btn-immersive" title="沉浸观景模式 (快捷键 H)">沉浸</button>
        </div>
      </div>

      <button class="btn-pill immersive-restore hidden" id="btn-exit-immersive">👁 沉浸观景 · 按 H 恢复界面</button>

      <div class="card popover hidden" id="metar-popover"></div>
      <div class="card popover clock-popover hidden" id="clock-popover"></div>
      <div class="card popover telemetry-popover hidden" id="telemetry-popover"></div>
      <div class="card popover hidden" id="egg-popover" style="left:auto;right:14px;"></div>

      <div class="card fids-panel hidden" id="fids-panel">
        <div class="card-header" style="margin-bottom:0;">
          <div class="card-title" id="fids-title">上海虹桥综合交通枢纽 · 多式联运大屏</div>
          <button class="icon-btn" id="btn-close-fids">✕</button>
        </div>

        <div class="hub-tabs" id="hub-tab-group">
          <button class="hub-tab active" data-hub-tab="flight">✈️ 航班 FIDS</button>
          <button class="hub-tab" data-hub-tab="hsr">🚄 虹桥高铁</button>
          <button class="hub-tab" data-hub-tab="metro">🚇 地铁/市域线</button>
          <button class="hub-tab" data-hub-tab="bus">🚌 枢纽公交</button>
        </div>

        <div class="fids-controls" id="hub-controls-bar">
          <div class="hub-filter-set" id="filter-set-flight">
            <div class="pill-group" id="fids-dir-group">
              <button class="btn active" data-fids-dir="ALL">全部</button>
              <button class="btn" data-fids-dir="DEP">出港</button>
              <button class="btn" data-fids-dir="ARR">进港</button>
            </div>
            <div class="pill-group" id="fids-term-group">
              <button class="btn active" data-fids-term="ALL">全区</button>
              <button class="btn" data-fids-term="T2">T2</button>
              <button class="btn" data-fids-term="T1">T1</button>
              <button class="btn" data-fids-term="FBO">FBO</button>
            </div>
          </div>

          <div class="hub-filter-set hidden" id="filter-set-hsr">
            <div class="pill-group" id="hsr-role-group">
              <button class="btn active" data-hsr-role="ALL">全部</button>
              <button class="btn" data-hsr-role="ORIGINATING">始发</button>
              <button class="btn" data-hsr-role="TERMINATING">终到</button>
              <button class="btn" data-hsr-role="THROUGH">过路</button>
            </div>
            <div class="pill-group" id="hsr-yard-group">
              <button class="btn active" data-hsr-yard="ALL">全场</button>
              <button class="btn" data-hsr-yard="HIGH_SPEED">高速场</button>
              <button class="btn" data-hsr-yard="COMPREHENSIVE">综合场</button>
            </div>
          </div>

          <div class="hub-filter-set hidden" id="filter-set-metro">
            <div class="pill-group" id="metro-station-group">
              <button class="btn active" data-metro-station="ALL">全部车站</button>
              <button class="btn" data-metro-station="虹桥火车站">虹桥火车站</button>
              <button class="btn" data-metro-station="虹桥2号航站楼">虹桥2号航站楼</button>
              <button class="btn" data-metro-station="虹桥1号航站楼">虹桥1号航站楼</button>
            </div>
          </div>

          <div class="hub-filter-set hidden" id="filter-set-bus">
            <div class="pill-group" id="bus-hub-group">
              <button class="btn active" data-bus-hub="ALL">全部枢纽</button>
              <button class="btn" data-bus-hub="EAST_HUB">东交通中心(T2)</button>
              <button class="btn" data-bus-hub="WEST_HUB">西交通中心(火车站)</button>
              <button class="btn" data-bus-hub="T1_STOP">T1公交站</button>
            </div>
          </div>

          <input class="fids-input" id="fids-search" type="text" placeholder="搜索航班 / 城市 / 机型 / 登机口..." />
        </div>

        <div class="muted" id="fids-hint" style="font-size:10.5px;margin:0 0 2px 2px;"></div>
        <div class="fids-table-wrap" id="hub-board-body"></div>
      </div>

      <div class="card ds-panel hidden" id="ds-panel">
        <div class="card-header" style="margin-bottom:0;">
          <div class="card-title">实时数据源配置</div>
          <button class="icon-btn" id="btn-close-ds">✕</button>
        </div>
        <div class="muted" id="ds-status-line" style="font-size:11px;"></div>

        <div class="ds-option" data-ds-card="variflight">
          <div class="ds-row">
            <strong>飞常准实况 (VariFlight · SHA)</strong>
            <div style="display:flex;gap:4px;">
              <button class="icon-btn" id="btn-vf-refresh">手动同步今日 (约¥7)</button>
              <button class="btn active" id="btn-ds-vf">启用</button>
            </div>
          </div>
          <input class="fids-input" id="input-vf-key" type="password" value="${escapeAttr(initial.dataSourceConfig.variflightKey)}" placeholder="已从服务端 .env.local 加载 Key（可留空）" />
          <div class="muted" style="font-size:10.5px;">策略 B（14条核心干线）：默认永久复用本地快照（¥0 扣费），仅手动点击「手动同步今日」并确认后才请求外部 API。</div>
        </div>

        <div class="ds-option" data-ds-card="sim">
          <div class="ds-row">
            <strong>本地仿真模式（纯离线模拟）</strong>
            <button class="btn" id="btn-ds-sim">启用</button>
          </div>
          <div class="muted" style="font-size:11px;">零调用费用，按校对后的虹桥纯离线班表 + ZSSS 实况气象演绎起降。</div>
        </div>

        <div class="ds-option" data-ds-card="readsb">
          <div class="ds-row">
            <strong>本地 RTL-SDR (readsb / dump1090)</strong>
            <div style="display:flex;gap:4px;">
              <button class="icon-btn" id="btn-ds-demo">示例 ADS-B</button>
              <button class="btn" id="btn-ds-readsb">连接</button>
            </div>
          </div>
          <input class="fids-input" id="input-readsb-url" type="text" value="${escapeAttr(initial.dataSourceConfig.readsbUrl)}" placeholder="http://127.0.0.1:8080/data/aircraft.json" />
        </div>

        <div class="ds-option" data-ds-card="fr24">
          <div class="ds-row">
            <strong>Flightradar24 商业 API（可选）</strong>
            <button class="btn" id="btn-ds-fr24">启用</button>
          </div>
          <input class="fids-input" id="input-fr24-token" type="password" value="${escapeAttr(initial.dataSourceConfig.fr24Token)}" placeholder="填入 FR24 API Token (Bearer)..." />
        </div>
      </div>

      <div class="hud-bottom-left">
        <div class="card">
          <div class="card-header">
            <div class="card-title">虚拟调度台 · ZSSS</div>
            <button class="icon-btn" id="btn-toggle-dispatch">收起</button>
          </div>
          <div id="dispatch-body">
            <div id="atc-clearance-host"></div>
            <div class="dispatch-list" id="dispatch-list"></div>
          </div>
        </div>
      </div>

      <div class="hud-bottom-right">
        <div id="inspector-container" style="width:100%;"></div>
        <div class="card minimap-card" id="minimap-card">
          <div class="card-header" style="margin-bottom:6px;">
            <div class="card-title" style="font-size:11.5px;">虹桥总览雷达</div>
            <button class="icon-btn" id="btn-toggle-minimap">收起</button>
          </div>
          <div id="minimap-body">
            <canvas id="minimap-canvas" width="220" height="132"></canvas>
          </div>
        </div>
      </div>
      <div class="toast hidden" id="hud-toast"></div>
    `;

    this.topBarEl = this.root.querySelector('.hud-top-bar')!;
    this.clockBtnEl = this.root.querySelector('#btn-clock')!;
    this.statsEl = this.root.querySelector('#hud-stats')!;
    this.sourceBadgeEl = this.root.querySelector('#hud-source-badge')!;
    this.metarBtnEl = this.root.querySelector('#btn-metar')!;
    this.metarPopoverEl = this.root.querySelector('#metar-popover')!;
    this.clockPopoverEl = this.root.querySelector('#clock-popover')!;
    this.telemetryPopoverEl = this.root.querySelector('#telemetry-popover')!;
    this.eggPopoverEl = this.root.querySelector('#egg-popover')!;
    this.eggCountEl = this.root.querySelector('#egg-count')!;
    this.fidsPanelEl = this.root.querySelector('#fids-panel')!;
    this.fidsTitleEl = this.root.querySelector('#fids-title')!;
    this.fidsHintEl = this.root.querySelector('#fids-hint')!;
    this.fidsSearchEl = this.root.querySelector('#fids-search')!;
    this.hubBoardBodyEl = this.root.querySelector('#hub-board-body')!;
    this.dsPanelEl = this.root.querySelector('#ds-panel')!;
    this.dsStatusEl = this.root.querySelector('#ds-status-line')!;
    this.atcClearanceHostEl = this.root.querySelector('#atc-clearance-host')!;
    this.dispatchListEl = this.root.querySelector('#dispatch-list')!;
    this.dispatchCardBodyEl = this.root.querySelector('#dispatch-body')!;
    this.inspectorContainerEl = this.root.querySelector('#inspector-container')!;
    this.minimapCardEl = this.root.querySelector('#minimap-card')!;
    this.minimapBodyEl = this.root.querySelector('#minimap-body')!;
    this.minimapCanvasEl = this.root.querySelector('#minimap-canvas')!;
    this.exitImmersiveBtnEl = this.root.querySelector('#btn-exit-immersive')!;
    this.toastEl = this.root.querySelector('#hud-toast')!;

    this.inspectorView = new InspectorView(
      this.inspectorContainerEl,
      this.actions,
      (tab, filterValue) => this.openHubBoardFiltered(tab, filterValue),
    );

    this.bindTopControls();
    this.bindPopoverDelegation();
    this.bindHubBoardControls();
    this.bindDataSourceControls();
    this.bindMinimapControls();

    this.syncTopBarOffset();
    if (typeof ResizeObserver !== 'undefined') {
      new ResizeObserver(() => this.syncTopBarOffset()).observe(this.topBarEl);
    }
    window.addEventListener('resize', () => this.syncTopBarOffset());
  }

  private syncTopBarOffset(): void {
    const rect = this.topBarEl.getBoundingClientRect();
    if (rect.height > 0) {
      const nextTop = Math.ceil(rect.bottom + 8);
      this.root.style.setProperty('--hud-top-offset', `${nextTop}px`);
    }
  }

  private closeAllPopovers(): void {
    this.metarPopoverOpen = false;
    this.clockPopoverOpen = false;
    this.telemetryPopoverOpen = false;
    this.eggPopoverOpen = false;
    this.fidsOpen = false;
    this.dsOpen = false;
    this.metarPopoverEl.classList.add('hidden');
    this.clockPopoverEl.classList.add('hidden');
    this.telemetryPopoverEl.classList.add('hidden');
    this.eggPopoverEl.classList.add('hidden');
    this.fidsPanelEl.classList.add('hidden');
    this.dsPanelEl.classList.add('hidden');
  }

  public openHubBoardFiltered(tab: 'metro' | 'bus', filterValue: string): void {
    this.closeAllPopovers();
    this.fidsOpen = true;
    this.fidsPanelEl.classList.remove('hidden');
    this.fidsSearchQuery = '';
    this.fidsSearchEl.value = '';
    if (tab === 'metro') {
      this.metroStationFilter = filterValue as 'ALL' | MetroStationKey;
      this.root.querySelectorAll<HTMLButtonElement>('[data-metro-station]').forEach((b) => {
        b.classList.toggle('active', b.dataset.metroStation === this.metroStationFilter);
      });
    } else {
      this.busHubFilter = filterValue as 'ALL' | BusHubId;
      this.root.querySelectorAll<HTMLButtonElement>('[data-bus-hub]').forEach((b) => {
        b.classList.toggle('active', b.dataset.busHub === this.busHubFilter);
      });
    }
    this.switchHubTab(tab);
  }

  private bindTopControls(): void {
    this.root.querySelector('#preset-group')!.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-preset]');
      if (btn?.dataset.preset) this.actions.onPreset(btn.dataset.preset);
    });

    this.root.querySelector('#time-group')!.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-time]');
      if (btn?.dataset.time) this.actions.onTimeMode(btn.dataset.time as TimeOfDayMode);
    });

    this.root.querySelector('#speed-group')!.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-speed]');
      if (btn?.dataset.speed) this.actions.onSpeed(Number(btn.dataset.speed));
    });

    this.root.querySelector('#btn-search')!.addEventListener('click', () => {
      this.actions.onOpenSearch?.();
    });
    this.root.querySelector('#btn-photo')!.addEventListener('click', () => {
      this.actions.onCapturePhoto?.();
    });
    this.root.querySelector('#btn-metro')!.addEventListener('click', () => this.actions.onToggleMetro());
    this.root.querySelector('#btn-roads')!.addEventListener('click', () => this.actions.onToggleRoads());
    this.root.querySelector('#btn-transfers')!.addEventListener('click', () => this.actions.onToggleTransfers());
    this.root.querySelector('#btn-labels')!.addEventListener('click', () => this.actions.onToggleLabels());
    this.root.querySelector('#btn-weather')!.addEventListener('click', () => this.actions.onToggleWeather());
    this.root.querySelector('#btn-sound')!.addEventListener('click', () => this.actions.onToggleSound());
    this.root.querySelector('#btn-immersive')!.addEventListener('click', () => this.actions.onToggleImmersive());
    this.exitImmersiveBtnEl.addEventListener('click', () => this.actions.onToggleImmersive());

    this.clockBtnEl.addEventListener('click', () => {
      const next = !this.clockPopoverOpen;
      this.closeAllPopovers();
      this.clockPopoverOpen = next;
      this.clockPopoverEl.classList.toggle('hidden', !next);
      this.lastClockSignature = '';
      if (next && this.lastState) {
        this.renderClockPopover(this.lastState);
      }
    });

    this.root.querySelector('#btn-telemetry')!.addEventListener('click', () => {
      const next = !this.telemetryPopoverOpen;
      this.closeAllPopovers();
      this.telemetryPopoverOpen = next;
      this.telemetryPopoverEl.classList.toggle('hidden', !next);
      this.lastTelemetrySignature = '';
      if (next && this.lastState) {
        this.renderTelemetryPopover(this.lastState);
      }
    });

    this.metarBtnEl.addEventListener('click', () => {
      const next = !this.metarPopoverOpen;
      this.closeAllPopovers();
      this.metarPopoverOpen = next;
      this.metarPopoverEl.classList.toggle('hidden', !next);
      this.lastMetarSignature = '';
      if (next && this.lastState) {
        this.renderMetarPopover(this.lastState);
      }
    });

    this.root.querySelector('#btn-eggs')!.addEventListener('click', () => {
      const next = !this.eggPopoverOpen;
      this.closeAllPopovers();
      this.eggPopoverOpen = next;
      this.eggPopoverEl.classList.toggle('hidden', !next);
      this.lastEggSignature = '';
      if (next && this.lastState) {
        this.renderEggPopover(this.lastState);
      }
    });

    this.root.querySelector('#btn-fids')!.addEventListener('click', () => {
      const next = !this.fidsOpen;
      this.closeAllPopovers();
      this.fidsOpen = next;
      this.fidsPanelEl.classList.toggle('hidden', !next);
      if (next) {
        this.lastFidsRows = this.actions.onFidsOpen();
        this.renderActiveHubTab(true);
      }
    });
    this.root.querySelector('#btn-close-fids')!.addEventListener('click', () => {
      this.fidsOpen = false;
      this.fidsPanelEl.classList.add('hidden');
    });

    this.root.querySelector('#btn-ds')!.addEventListener('click', () => {
      const next = !this.dsOpen;
      this.closeAllPopovers();
      this.dsOpen = next;
      this.dsPanelEl.classList.toggle('hidden', !next);
    });
    this.root.querySelector('#btn-close-ds')!.addEventListener('click', () => {
      this.dsOpen = false;
      this.dsPanelEl.classList.add('hidden');
    });

    const toggleDispatchBtn = this.root.querySelector<HTMLButtonElement>('#btn-toggle-dispatch')!;
    toggleDispatchBtn.addEventListener('click', () => {
      this.dispatchCollapsed = !this.dispatchCollapsed;
      this.dispatchCardBodyEl.classList.toggle('hidden', this.dispatchCollapsed);
      toggleDispatchBtn.textContent = this.dispatchCollapsed ? '展开' : '收起';
    });
  }

  private bindPopoverDelegation(): void {
    this.metarPopoverEl.addEventListener('click', (e) => {
      const target = e.target as HTMLElement;
      if (target.closest('#btn-switch-flow')) {
        this.actions.onToggleFlow();
        return;
      }
      const wxBtn = target.closest<HTMLButtonElement>('[data-weather-override]');
      if (wxBtn?.dataset.weatherOverride) {
        this.actions.onWeatherOverride?.(wxBtn.dataset.weatherOverride as WeatherOverride);
      }
    });

    this.eggPopoverEl.addEventListener('click', (e) => {
      const el = (e.target as HTMLElement).closest<HTMLElement>('[data-egg]');
      if (el?.dataset.egg) {
        this.actions.onFocusEgg(el.dataset.egg);
        this.eggPopoverOpen = false;
        this.eggPopoverEl.classList.add('hidden');
      }
    });

    this.clockPopoverEl.addEventListener('click', (e) => {
      const target = e.target as HTMLElement;
      if (target.closest('#btn-clock-pause')) {
        this.actions.onTogglePause();
        return;
      }
      const presetBtn = target.closest<HTMLButtonElement>('[data-sim-preset]');
      if (presetBtn?.dataset.simPreset) {
        const val = presetBtn.dataset.simPreset;
        this.actions.onSetSimMinutes(val === 'live' ? null : Number(val));
      }
    });

    this.clockPopoverEl.addEventListener('input', (e) => {
      const target = e.target as HTMLElement;
      if (target.id === 'sim-time-slider') {
        this.actions.onSetSimMinutes(Number((target as HTMLInputElement).value));
      }
    });

    this.telemetryPopoverEl.addEventListener('click', (e) => {
      const target = e.target as HTMLElement;
      const tideBtn = target.closest<HTMLButtonElement>('[data-tide-hour]');
      if (tideBtn?.dataset.tideHour !== undefined) {
        const hour = Number(tideBtn.dataset.tideHour);
        if (Number.isFinite(hour)) {
          this.actions.onSetSimMinutes(hour * 60);
        }
        return;
      }
      if (target.closest('#btn-toggle-atc-mode')) {
        this.actions.onToggleManualAtc?.();
        return;
      }
      if (target.closest('#btn-toggle-single-rwy')) {
        this.actions.onToggleSingleRunway?.();
      }
    });

    this.dispatchCardBodyEl.addEventListener('click', (e) => {
      const target = e.target as HTMLElement;
      const clearBtn = target.closest<HTMLButtonElement>('[data-atc-clear-id]');
      if (clearBtn?.dataset.atcClearId) {
        e.stopPropagation();
        this.actions.onGrantTakeoffClearance?.(clearBtn.dataset.atcClearId);
        return;
      }
      const row = target.closest<HTMLElement>('[data-target]');
      if (row?.dataset.target) {
        this.actions.onSelectTarget(row.dataset.target);
      }
    });
  }

  private bindMinimapControls(): void {
    const toggleBtn = this.root.querySelector<HTMLButtonElement>('#btn-toggle-minimap')!;
    toggleBtn.addEventListener('click', () => {
      this.minimapCollapsed = !this.minimapCollapsed;
      this.minimapBodyEl.classList.toggle('hidden', this.minimapCollapsed);
      toggleBtn.textContent = this.minimapCollapsed ? '展开' : '收起';
      this.minimapCardEl.style.width = this.minimapCollapsed ? '140px' : '244px';
    });

    let dragging = false;
    const jumpFromEvent = (e: PointerEvent) => {
      const rect = this.minimapCanvasEl.getBoundingClientRect();
      const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
      const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height)));
      const wx = -2450 + nx * 3800;
      const wy = 1950 - ny * 4000;
      this.actions.onMinimapJump(wx, wy);
    };

    this.minimapCanvasEl.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      dragging = true;
      this.minimapCanvasEl.setPointerCapture(e.pointerId);
      jumpFromEvent(e);
    });
    this.minimapCanvasEl.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      e.stopPropagation();
      jumpFromEvent(e);
    });
    this.minimapCanvasEl.addEventListener('pointerup', (e) => {
      if (!dragging) return;
      e.stopPropagation();
      dragging = false;
      this.minimapCanvasEl.releasePointerCapture(e.pointerId);
    });
  }

  private bindHubBoardControls(): void {
    this.root.querySelector('#hub-tab-group')!.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-hub-tab]');
      if (!btn?.dataset.hubTab) return;
      this.switchHubTab(btn.dataset.hubTab as HubBoardTab);
    });

    this.root.querySelector('#fids-dir-group')!.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-fids-dir]');
      if (!btn?.dataset.fidsDir) return;
      this.fidsDirFilter = btn.dataset.fidsDir as 'ALL' | 'DEP' | 'ARR';
      this.root.querySelectorAll<HTMLButtonElement>('[data-fids-dir]').forEach((b) => {
        b.classList.toggle('active', b.dataset.fidsDir === this.fidsDirFilter);
      });
      this.renderActiveHubTab(true);
    });

    this.root.querySelector('#fids-term-group')!.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-fids-term]');
      if (!btn?.dataset.fidsTerm) return;
      this.fidsTermFilter = btn.dataset.fidsTerm as 'ALL' | 'T2' | 'T1' | 'FBO';
      this.root.querySelectorAll<HTMLButtonElement>('[data-fids-term]').forEach((b) => {
        b.classList.toggle('active', b.dataset.fidsTerm === this.fidsTermFilter);
      });
      this.renderActiveHubTab(true);
    });

    this.root.querySelector('#hsr-role-group')!.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-hsr-role]');
      if (!btn?.dataset.hsrRole) return;
      this.hsrRoleFilter = btn.dataset.hsrRole as 'ALL' | 'ORIGINATING' | 'TERMINATING' | 'THROUGH';
      this.root.querySelectorAll<HTMLButtonElement>('[data-hsr-role]').forEach((b) => {
        b.classList.toggle('active', b.dataset.hsrRole === this.hsrRoleFilter);
      });
      this.renderActiveHubTab(true);
    });

    this.root.querySelector('#hsr-yard-group')!.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-hsr-yard]');
      if (!btn?.dataset.hsrYard) return;
      this.hsrYardFilter = btn.dataset.hsrYard as 'ALL' | 'HIGH_SPEED' | 'COMPREHENSIVE';
      this.root.querySelectorAll<HTMLButtonElement>('[data-hsr-yard]').forEach((b) => {
        b.classList.toggle('active', b.dataset.hsrYard === this.hsrYardFilter);
      });
      this.renderActiveHubTab(true);
    });

    this.root.querySelector('#metro-station-group')!.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-metro-station]');
      if (!btn?.dataset.metroStation) return;
      this.metroStationFilter = btn.dataset.metroStation as 'ALL' | MetroStationKey;
      this.root.querySelectorAll<HTMLButtonElement>('[data-metro-station]').forEach((b) => {
        b.classList.toggle('active', b.dataset.metroStation === this.metroStationFilter);
      });
      this.renderActiveHubTab(true);
    });

    this.root.querySelector('#bus-hub-group')!.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-bus-hub]');
      if (!btn?.dataset.busHub) return;
      this.busHubFilter = btn.dataset.busHub as 'ALL' | BusHubId;
      this.root.querySelectorAll<HTMLButtonElement>('[data-bus-hub]').forEach((b) => {
        b.classList.toggle('active', b.dataset.busHub === this.busHubFilter);
      });
      this.renderActiveHubTab(true);
    });

    // Keep #fids-search outside dynamic lists so input focus is never lost!
    this.fidsSearchEl.addEventListener('input', () => {
      this.fidsSearchQuery = this.fidsSearchEl.value.trim().toLowerCase();
      this.renderActiveHubTab(true);
    });

    // Single delegated listener for all 4 hub board tabs
    this.hubBoardBodyEl.addEventListener('click', (e) => {
      const target = e.target as HTMLElement;
      const flightRow = target.closest<HTMLElement>('[data-schedule-id]');
      if (flightRow?.dataset.scheduleId) {
        const sid = flightRow.dataset.scheduleId;
        const found = this.lastFidsRows.find((r) => r.scheduleId === sid);
        if (found) {
          this.actions.onSelectFidsFlight(found);
          this.fidsOpen = false;
          this.fidsPanelEl.classList.add('hidden');
        }
        return;
      }

      const hsrRow = target.closest<HTMLElement>('[data-train-code]');
      if (hsrRow?.dataset.trainCode) {
        this.actions.onSelectHsrTrain(hsrRow.dataset.trainCode);
        this.fidsOpen = false;
        this.fidsPanelEl.classList.add('hidden');
        return;
      }

      const metroCard = target.closest<HTMLElement>('[data-metro-line]');
      if (metroCard?.dataset.metroLine) {
        this.actions.onSelectMetroLine(metroCard.dataset.metroLine);
        this.fidsOpen = false;
        this.fidsPanelEl.classList.add('hidden');
        return;
      }

      const busRow = target.closest<HTMLElement>('[data-bus-route]');
      if (busRow?.dataset.busRoute) {
        this.actions.onSelectBusRoute(busRow.dataset.busRoute);
        this.fidsOpen = false;
        this.fidsPanelEl.classList.add('hidden');
      }
    });
  }

  private bindDataSourceControls(): void {
    const vfInput = this.root.querySelector<HTMLInputElement>('#input-vf-key')!;
    const readsbInput = this.root.querySelector<HTMLInputElement>('#input-readsb-url')!;
    const fr24Input = this.root.querySelector<HTMLInputElement>('#input-fr24-token')!;

    this.root.querySelector('#btn-ds-vf')!.addEventListener('click', () => {
      this.actions.onUpdateDataSource({
        mode: 'variflight',
        variflightKey: vfInput.value.trim(),
      });
    });
    this.root.querySelector('#btn-vf-refresh')!.addEventListener('click', () => {
      this.actions.onRefreshVariFlight();
    });
    this.root.querySelector('#btn-ds-sim')!.addEventListener('click', () => {
      this.actions.onUpdateDataSource({ mode: 'sim' });
    });
    this.root.querySelector('#btn-ds-demo')!.addEventListener('click', () => {
      this.actions.onUpdateDataSource({ mode: 'readsb_demo' });
    });
    this.root.querySelector('#btn-ds-readsb')!.addEventListener('click', () => {
      this.actions.onUpdateDataSource({
        mode: 'readsb',
        readsbUrl: readsbInput.value.trim(),
      });
    });
    this.root.querySelector('#btn-ds-fr24')!.addEventListener('click', () => {
      this.actions.onUpdateDataSource({
        mode: 'fr24',
        fr24Token: fr24Input.value.trim(),
      });
    });
  }

  private switchHubTab(tab: HubBoardTab): void {
    this.activeHubTab = tab;
    this.root.querySelectorAll<HTMLButtonElement>('[data-hub-tab]').forEach((b) => {
      b.classList.toggle('active', b.dataset.hubTab === tab);
    });
    this.root.querySelector('#filter-set-flight')!.classList.toggle('hidden', tab !== 'flight');
    this.root.querySelector('#filter-set-hsr')!.classList.toggle('hidden', tab !== 'hsr');
    this.root.querySelector('#filter-set-metro')!.classList.toggle('hidden', tab !== 'metro');
    this.root.querySelector('#filter-set-bus')!.classList.toggle('hidden', tab !== 'bus');

    const placeholders: Record<HubBoardTab, string> = {
      flight: '搜索航班 / 城市 / 机型 / 登机口...',
      hsr: '搜索车次 / 车站 / 车型 / 检票口...',
      metro: '搜索线路 / 方向 / 车站...',
      bus: '搜索公交线路 / 终点站 / 途径站...',
    };
    this.fidsSearchEl.placeholder = placeholders[tab];
    this.hubBoardBodyEl.scrollTop = 0;

    if (tab === 'flight') {
      this.lastFidsRows = this.actions.onFidsOpen();
    }
    this.updateBoardTitle();
    this.renderActiveHubTab(true);
  }

  private updateBoardTitle(): void {
    const m = this.lastStateMeta;
    if (this.activeHubTab === 'flight') {
      this.fidsTitleEl.textContent = m.hasVariFlightSchedule
        ? m.variFlightIsSample
          ? `上海虹桥国际机场 · 进出港航显大屏 (教学样本 ${m.variFlightDate} · ${m.variFlightCount}班)`
          : m.variFlightIsStale
            ? `上海虹桥国际机场 · 进出港航显大屏 (缓存 ${m.variFlightDate} · ${m.variFlightCount}班)`
            : `上海虹桥国际机场 · 今日真实进出港航显 (${m.variFlightDate} · ${m.variFlightCount}班)`
        : '上海虹桥国际机场 · 进出港航显大屏 (本地仿真班表)';
    } else if (this.activeHubTab === 'hsr') {
      const dateStr = m.hsrSnapshotDate || '今日';
      const cntStr = m.hsrTotalCount > 0 ? ` · ${m.hsrTotalCount}趟` : '';
      this.fidsTitleEl.textContent = `上海虹桥站 · 高铁动车组运行大屏 (${dateStr}${cntStr})`;
    } else if (this.activeHubTab === 'metro') {
      this.fidsTitleEl.textContent = '虹桥枢纽 · 轨道交通与市域机场线实时发车看板';
    } else {
      this.fidsTitleEl.textContent = '虹桥枢纽 · 东/西交通中心及 T1 公交专线发车大屏';
    }
  }

  public isFidsOpen(): boolean {
    return this.fidsOpen;
  }

  public showToast(message: string): void {
    this.toastEl.textContent = message;
    this.toastEl.classList.remove('hidden');
    if (this.toastTimer) window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      this.toastEl.classList.add('hidden');
    }, 3600);
  }

  private renderActiveHubTab(resetScroll = false): void {
    const prevScroll = resetScroll ? 0 : this.hubBoardBodyEl.scrollTop;
    this.lastBoardRenderMs = performance.now();

    if (this.activeHubTab === 'flight') {
      this.renderFlightTab();
    } else if (this.activeHubTab === 'hsr') {
      this.renderHsrTab();
    } else if (this.activeHubTab === 'metro') {
      this.renderMetroTab();
    } else {
      this.renderBusTab();
    }

    if (!resetScroll) {
      this.hubBoardBodyEl.scrollTop = prevScroll;
    }
  }

  private renderFlightTab(): void {
    const q = this.fidsSearchQuery;
    const filtered = this.lastFidsRows.filter((r) => {
      if (this.fidsDirFilter !== 'ALL' && r.direction !== this.fidsDirFilter) return false;
      if (this.fidsTermFilter !== 'ALL' && r.terminal !== this.fidsTermFilter) return false;
      if (!q) return true;
      return (
        r.flightNumber.toLowerCase().includes(q) ||
        r.counterpartCity.toLowerCase().includes(q) ||
        r.counterpartIata.toLowerCase().includes(q) ||
        r.model.toLowerCase().includes(q) ||
        r.gateId.toLowerCase().includes(q) ||
        r.registration.toLowerCase().includes(q) ||
        (r.specialLabel ?? '').toLowerCase().includes(q)
      );
    });

    this.fidsHintEl.textContent =
      filtered.length > 120
        ? `显示前 120 / 共 ${filtered.length} 班（全量 ${this.lastFidsRows.length} 班 · 点击行定位飞机）`
        : `显示 ${filtered.length} / 共 ${this.lastFidsRows.length} 班 · 点击行定位飞机`;

    const tbodyHtml = filtered
      .slice(0, 120)
      .map((r) => {
        const dirBadge =
          r.direction === 'DEP'
            ? '<span class="fids-status cyan">出港</span>'
            : '<span class="fids-status green">进港</span>';
        const routeStr =
          r.direction === 'DEP'
            ? `虹桥 → ${r.counterpartCity} (${r.counterpartIata})`
            : `${r.counterpartCity} (${r.counterpartIata}) → 虹桥`;
        const special = r.specialLabel
          ? `<span class="badge badge-c919" style="margin-left:4px;">${escapeHtml(r.specialLabel)}</span>`
          : '';
        const gateText = r.boardGate
          ? `${r.terminal} · ${r.boardGate}口`
          : `${r.terminal}-${r.gateId}`;
        const subCheckin =
          r.checkinZone && r.checkinZone !== '--'
            ? `<div class="muted" style="font-size:10px;">${escapeHtml(r.checkinZone)}</div>`
            : '';
        return `
          <tr class="fids-row" data-schedule-id="${escapeAttr(r.scheduleId)}">
            <td>${dirBadge}</td>
            <td class="mono" style="font-weight:700;">
              <span style="display:inline-block;width:7px;height:7px;border-radius:50%;background:${sanitizeColor(r.tailAccent)};margin-right:4px;"></span>
              ${escapeHtml(r.flightNumber)}${special}
              <div class="muted" style="font-size:10px;">${escapeHtml(r.registration)}</div>
            </td>
            <td>${escapeHtml(routeStr)}</td>
            <td class="mono">${escapeHtml(r.model)}</td>
            <td class="mono">${escapeHtml(gateText)}${subCheckin}</td>
            <td class="mono">${escapeHtml(r.schedTimeStr)}${r.estTimeStr !== r.schedTimeStr ? ` <span style="color:#fb7185;">(${escapeHtml(r.estTimeStr)})</span>` : ''}</td>
            <td><span class="fids-status ${sanitizeTone(r.statusTone)}">${escapeHtml(r.statusZh)}</span></td>
          </tr>
        `;
      })
      .join('');

    this.hubBoardBodyEl.innerHTML = `
      <table class="fids-table">
        <thead>
          <tr>
            <th>方向</th>
            <th>航班号</th>
            <th>航线</th>
            <th>机型</th>
            <th>航站/登机口</th>
            <th>计划/预计</th>
            <th>状态</th>
          </tr>
        </thead>
        <tbody>${tbodyHtml}</tbody>
      </table>
    `;
  }

  private renderHsrTab(): void {
    const allRows = this.actions.onGetHsrRows();
    const metaMap = this.actions.onGetHsrScheduleMap?.();
    const q = this.fidsSearchQuery;

    const filtered = allRows.filter((r) => {
      if (this.hsrRoleFilter !== 'ALL' && r.role !== this.hsrRoleFilter) return false;
      if (this.hsrYardFilter !== 'ALL' && r.yard !== this.hsrYardFilter) return false;
      if (!q) return true;
      const meta = metaMap?.get(r.trainCode);
      const emuJoined = meta?.emuNos?.join(' ').toLowerCase() ?? '';
      const prevNext = `${meta?.prevStation ?? ''} ${meta?.nextStation ?? ''}`.toLowerCase();
      return (
        r.trainCode.toLowerCase().includes(q) ||
        r.startStation.toLowerCase().includes(q) ||
        r.endStation.toLowerCase().includes(q) ||
        r.emuModel.toLowerCase().includes(q) ||
        r.gate.toLowerCase().includes(q) ||
        r.yardLabel.toLowerCase().includes(q) ||
        emuJoined.includes(q) ||
        prevNext.includes(q)
      );
    });

    this.fidsHintEl.textContent =
      filtered.length > 140
        ? `显示前 140 / 共 ${filtered.length} 趟（全天 ${allRows.length} 趟 · 点击车次立即发车并定位）`
        : `显示 ${filtered.length} / 共 ${allRows.length} 趟 · 点击车次立即发车并定位`;

    const tbodyHtml = filtered
      .slice(0, 140)
      .map((r) => {
        const meta = metaMap?.get(r.trainCode);
        const carBadge = `<span class="badge ${r.carCount === 16 ? 'badge-c919' : 'badge-hsr'}" style="margin-left:4px;">${escapeHtml(r.carCount)}编</span>`;
        const emuNoLine = meta?.emuNos?.length
          ? `<div class="muted" style="font-size:10px;">${escapeHtml(meta.emuNos.join(' + '))}</div>`
          : '';
        const prevNextParts: string[] = [];
        if (meta?.prevStation) prevNextParts.push(`前站 ${meta.prevStation}`);
        if (meta?.nextStation) prevNextParts.push(`下站 ${meta.nextStation}`);
        const prevNextLine = prevNextParts.length
          ? `<div class="muted" style="font-size:10px;">${escapeHtml(prevNextParts.join(' · '))}</div>`
          : '';
        const timeStr =
          r.role === 'THROUGH'
            ? `${r.arrivalStr} / ${r.departStr}`
            : r.role === 'TERMINATING'
              ? `到 ${r.arrivalStr}`
              : `发 ${r.departStr}`;

        const isDualCode = r.trainCode.includes('/');
        return `
          <tr class="fids-row" data-train-code="${escapeAttr(r.trainCode)}">
            <td class="mono" style="font-weight:700;white-space:nowrap;">
              <span>${escapeHtml(r.trainCode)}</span>${carBadge}
              <div class="muted" style="font-size:10px;">${escapeHtml(r.trainClass)}${isDualCode ? ' · 跨线双车次' : ''}</div>
            </td>
            <td class="mono">
              ${escapeHtml(r.emuModel)}
              ${emuNoLine}
            </td>
            <td>
              <div style="font-weight:600;">${escapeHtml(r.routeLabel)}</div>
              ${prevNextLine}
            </td>
            <td class="mono">
              ${escapeHtml(r.yardLabel)} · ${escapeHtml(r.track)}股道
              <div class="muted" style="font-size:10px;">检票口 ${escapeHtml(r.gate)}</div>
            </td>
            <td class="mono">${escapeHtml(timeStr)}</td>
            <td><span class="fids-status ${sanitizeTone(r.statusTone)}">${escapeHtml(r.statusZh)}</span></td>
          </tr>
        `;
      })
      .join('');

    this.hubBoardBodyEl.innerHTML = `
      <table class="fids-table">
        <thead>
          <tr>
            <th>车次</th>
            <th>车型 / 车号</th>
            <th>始发 - 终到</th>
            <th>场别 / 检票口 / 股道</th>
            <th>到/发时刻</th>
            <th>状态</th>
          </tr>
        </thead>
        <tbody>${tbodyHtml}</tbody>
      </table>
    `;
  }

  private renderMetroTab(): void {
    const allRows = this.actions.onGetMetroRows();
    const q = this.fidsSearchQuery;

    const filtered = allRows.filter((r) => {
      if (this.metroStationFilter !== 'ALL' && r.station !== this.metroStationFilter) return false;
      if (!q) return true;
      return (
        r.lineName.toLowerCase().includes(q) ||
        r.station.toLowerCase().includes(q) ||
        r.directionLabel.toLowerCase().includes(q) ||
        r.terminus.toLowerCase().includes(q)
      );
    });

    this.fidsHintEl.textContent = `显示 ${filtered.length} 条站台发车方向 · 点击任意线路开启地下透视并追踪列车`;

    const cardsHtml = filtered
      .map((r) => {
        const countdownHtml =
          r.operating && r.nextMin !== null
            ? `<div class="metro-countdown">
                <span class="metro-next">下一班 <strong>${escapeHtml(r.nextMin === 0 ? '即将进站' : `${r.nextMin}分`)}</strong></span>
                ${r.secondMin !== null ? `<span class="muted"> · 再下班 <strong>${escapeHtml(r.secondMin)}分</strong></span>` : ''}
              </div>`
            : `<div class="metro-countdown muted">${escapeHtml(r.statusZh)}</div>`;

        const metroStock =
          r.lineId === 'line2'
            ? '8节A型'
            : r.lineId === 'line10'
              ? '6节A型全自动'
              : r.lineId === 'line17'
                ? '6节A型'
                : '4节市域C型动车';

        const safeColor = sanitizeColor(r.color);
        return `
          <div class="metro-card" data-metro-line="${escapeAttr(r.lineId)}" style="border-left:4px solid ${safeColor};">
            <div class="metro-card-top">
              <div style="display:flex;align-items:center;gap:6px;">
                <span class="metro-line-badge" style="background:${safeColor};">${escapeHtml(r.lineName)}</span>
                <span style="font-weight:700;font-size:12px;">${escapeHtml(r.station)}</span>
                <span class="badge badge-taxi">${escapeHtml(metroStock)}</span>
              </div>
              <span class="fids-status ${r.operating ? 'cyan' : 'slate'}">${escapeHtml(r.periodLabel)}</span>
            </div>
            <div style="font-size:12px;font-weight:600;margin-top:4px;">往 ${escapeHtml(r.terminus)} 方向</div>
            <div class="muted" style="font-size:10.5px;">${escapeHtml(r.directionLabel)}</div>
            <div class="metro-card-bottom">
              <span class="mono muted" style="font-size:10.5px;">首 ${escapeHtml(r.firstTrain)} · 末 ${escapeHtml(r.lastTrain)} · 约${escapeHtml(r.headwayMin)}分/班</span>
              ${countdownHtml}
            </div>
          </div>
        `;
      })
      .join('');

    this.hubBoardBodyEl.innerHTML = `<div class="metro-card-grid">${cardsHtml}</div>`;
  }

  private renderBusTab(): void {
    const allRows = this.actions.onGetBusRows();
    const q = this.fidsSearchQuery;
    const hour = getShanghaiHourInt(this.lastState?.simNowDate);
    const isLateNight = hour >= 23 || hour < 5;

    const filtered = allRows.filter((r) => {
      if (this.busHubFilter !== 'ALL' && r.hubId !== this.busHubFilter) return false;
      if (!q) return true;
      return (
        r.routeNo.toLowerCase().includes(q) ||
        r.hubName.toLowerCase().includes(q) ||
        r.origin.toLowerCase().includes(q) ||
        r.terminus.toLowerCase().includes(q) ||
        r.keyStops.toLowerCase().includes(q) ||
        r.bayLabel.toLowerCase().includes(q)
      );
    });

    this.fidsHintEl.textContent = isLateNight
      ? `🌙 夜间 23:00 后夜宵专线优先高亮 · 共 ${filtered.length} 条枢纽线路（点击定位车辆）`
      : `显示 ${filtered.length} / 共 ${allRows.length} 条枢纽公交 · 点击线路定位运行车辆`;

    const tbodyHtml = filtered
      .map((r) => {
        const nightCls = r.isNight && isLateNight ? ' bus-night-row' : '';
        const badges = [
          r.isNight ? '<span class="badge badge-c919" style="margin-left:4px;">🌙 夜宵</span>' : '',
          r.isAirportExpress
            ? '<span class="badge badge-takeoff" style="margin-left:4px;">✈️ 机场专线</span>'
            : '',
        ].join('');

        return `
          <tr class="fids-row${nightCls}" data-bus-route="${escapeAttr(r.id)}">
            <td style="font-weight:700;">
              <span style="display:inline-block;width:7px;height:7px;border-radius:50%;background:${sanitizeColor(r.color)};margin-right:4px;"></span>
              ${escapeHtml(r.routeNo)}${badges}
            </td>
            <td>
              <div style="font-weight:600;">${escapeHtml(r.origin)} → ${escapeHtml(r.terminus)}</div>
              <div class="muted" style="font-size:10px;">${escapeHtml(r.hubName)} · ${escapeHtml(r.bayLabel)} · 经 ${escapeHtml(r.keyStops)}</div>
            </td>
            <td class="mono">${escapeHtml(r.fare)}</td>
            <td class="mono">${escapeHtml(r.firstTrain)} - ${escapeHtml(r.lastTrain)}</td>
            <td><span class="fids-status ${sanitizeTone(r.statusTone)}">${escapeHtml(r.statusZh)}</span></td>
          </tr>
        `;
      })
      .join('');

    this.hubBoardBodyEl.innerHTML = `
      <table class="fids-table">
        <thead>
          <tr>
            <th>线路</th>
            <th>起讫站 & 站台</th>
            <th>票价</th>
            <th>首末班</th>
            <th>下一班发车 / 状态</th>
          </tr>
        </thead>
        <tbody>${tbodyHtml}</tbody>
      </table>
    `;
  }

  public update(state: HudState): void {
    this.lastState = state;
    this.root.classList.toggle('hud-immersive', state.immersiveMode);
    this.exitImmersiveBtnEl.classList.toggle('hidden', !state.immersiveMode);

    const timeStr = state.simNowDate.toLocaleTimeString('zh-CN', {
      timeZone: 'Asia/Shanghai',
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    this.clockBtnEl.textContent = state.isPaused
      ? `⏸ ${timeStr.slice(0, 5)} 暂停`
      : state.isSimTimeCustom
        ? `⏱ ${timeStr.slice(0, 5)} 模拟`
        : `${timeStr} CST`;
    this.clockBtnEl.classList.toggle('sim-active', state.isSimTimeCustom && !state.isPaused);
    this.clockBtnEl.classList.toggle('paused', state.isPaused);

    this.statsEl.textContent = `${state.aircraftCount}机 · ${state.hsrCount}高铁 · ${state.metroCount}铁 · ${state.busCount}交`;

    const mode: DataSourceMode = state.dataSourceConfig.mode;
    const isVfLoaded = mode === 'variflight' && state.hasVariFlightSchedule;
    const isVfSample = isVfLoaded && state.dataSourceStatus.variFlightIsSample;
    const isVfStale = isVfLoaded && !isVfSample && state.dataSourceStatus.variFlightIsStale;
    this.sourceBadgeEl.textContent = isVfSample
      ? `教学样本(${state.dataSourceStatus.variFlightCount}班)`
      : isVfStale
        ? `缓存样本(${state.dataSourceStatus.variFlightDate})`
        : isVfLoaded
          ? `飞常准实况(${state.dataSourceStatus.variFlightCount}班)`
          : mode === 'variflight'
            ? state.dataSourceStatus.status === 'error'
              ? '离线仿真'
              : '同步飞常准...'
            : mode === 'sim'
              ? '本地仿真'
              : mode === 'readsb_demo'
                ? 'ADS-B示例'
                : mode === 'readsb'
                  ? 'RTL-SDR'
                  : 'FR24';
    this.sourceBadgeEl.className = `source-badge ${
      mode === 'readsb_demo' || isVfSample || isVfStale
        ? 'demo'
        : (isVfLoaded && !isVfSample) || mode === 'readsb' || mode === 'fr24'
          ? 'live'
          : ''
    }`;

    this.lastStateMeta = {
      hasVariFlightSchedule: state.hasVariFlightSchedule,
      variFlightDate: state.dataSourceStatus.variFlightDate,
      variFlightCount: state.dataSourceStatus.variFlightCount,
      variFlightIsSample: isVfSample,
      variFlightIsStale: isVfStale,
      hsrSnapshotDate: state.hsrSnapshotDate,
      hsrTotalCount: state.hsrTotalCount,
    };
    this.updateBoardTitle();

    this.dsStatusEl.textContent = `状态：${state.dataSourceStatus.message}${
      state.dataSourceStatus.lastPollTime ? ` · 更新于 ${state.dataSourceStatus.lastPollTime}` : ''
    }`;

    this.root.querySelectorAll<HTMLElement>('[data-ds-card]').forEach((card) => {
      const k = card.dataset.dsCard;
      const isAct =
        (k === 'variflight' && mode === 'variflight') ||
        (k === 'sim' && mode === 'sim') ||
        (k === 'readsb' && (mode === 'readsb' || mode === 'readsb_demo')) ||
        (k === 'fr24' && mode === 'fr24');
      card.classList.toggle('active', isAct);
    });
    this.root.querySelector('#btn-ds-vf')!.classList.toggle('active', mode === 'variflight');
    this.root.querySelector('#btn-ds-sim')!.classList.toggle('active', mode === 'sim');
    this.root.querySelector('#btn-ds-readsb')!.classList.toggle('active', mode === 'readsb');
    this.root.querySelector('#btn-ds-fr24')!.classList.toggle('active', mode === 'fr24');

    const m = state.metar;
    const flowStr = state.singleRunwayMode
      ? state.runwayFlow === 'NORTH_36'
        ? '36L 混合'
        : '18R 混合'
      : state.runwayFlow === 'NORTH_36'
        ? '36L起 / 36R落'
        : '18R起 / 18L落';
    if (m) {
      const overrideTag =
        state.weatherOverride && state.weatherOverride !== 'LIVE'
          ? ` [${weatherLabelZh(m.condition).slice(0, 2)}沙盒]`
          : '';
      this.metarBtnEl.textContent = `ZSSS ${m.temp}°C · 风${String(m.wdir).padStart(3, '0')}° ${m.wspdMps}m/s · ${flowStr}${overrideTag}`;
    }

    this.root.querySelectorAll<HTMLButtonElement>('[data-preset]').forEach((b) => {
      b.classList.toggle('active', b.dataset.preset === state.activePreset);
    });
    this.root.querySelectorAll<HTMLButtonElement>('[data-time]').forEach((b) => {
      b.classList.toggle('active', b.dataset.time === state.timeMode);
    });
    this.root.querySelectorAll<HTMLButtonElement>('[data-speed]').forEach((b) => {
      b.classList.toggle('active', Number(b.dataset.speed) === state.simSpeed);
    });

    this.root.querySelector('#btn-fids')!.classList.toggle('active', this.fidsOpen);
    this.root.querySelector('#btn-telemetry')!.classList.toggle('active', this.telemetryPopoverOpen);
    this.root.querySelector('#btn-ds')!.classList.toggle('active', this.dsOpen);
    this.root.querySelector('#btn-metro')!.classList.toggle('active', state.showMetro);
    this.root.querySelector('#btn-roads')!.classList.toggle('active', state.showRoads);
    this.root.querySelector('#btn-transfers')!.classList.toggle('active', state.showTransfers);
    this.root.querySelector('#btn-labels')!.classList.toggle('active', state.showLabels);
    this.root.querySelector('#btn-weather')!.classList.toggle('active', state.showWeatherFx);
    const soundBtn = this.root.querySelector<HTMLButtonElement>('#btn-sound')!;
    soundBtn.classList.toggle('active', state.soundEnabled);
    soundBtn.textContent = state.soundEnabled ? '音效:开' : '音效:关';

    this.eggCountEl.textContent = String(state.discoveredEggs.size);

    this.renderMetarPopover(state);
    this.renderClockPopover(state);
    this.renderTelemetryPopover(state);
    this.renderEggPopover(state);

    const rowsChanged = state.fidsRows !== this.lastFidsRows;
    this.lastFidsRows = state.fidsRows;
    if (this.fidsOpen) {
      if (this.activeHubTab === 'flight' && rowsChanged) {
        this.renderActiveHubTab(false);
      } else if (
        this.activeHubTab !== 'flight' &&
        performance.now() - this.lastBoardRenderMs >= 3000
      ) {
        this.renderActiveHubTab(false);
      }
    }

    this.renderDispatchDesk(state);
    this.inspectorView.render(state);
  }

  private renderMetarPopover(state: HudState): void {
    if (!this.metarPopoverOpen) return;
    const m = state.metar;
    const currentOverride: WeatherOverride = state.weatherOverride ?? 'LIVE';
    const singleRwy = Boolean(state.singleRunwayMode);
    const sig = m
      ? `${m.source}:${m.rawOb}:${m.condition}:${m.temp}:${m.dewp}:${m.wdir}:${m.wspdMps}:${m.visibLabel}:${m.altimHpa}:${state.runwayFlow}:${singleRwy}:${currentOverride}`
      : `loading:${state.runwayFlow}:${singleRwy}:${currentOverride}`;
    if (sig === this.lastMetarSignature) return;
    this.lastMetarSignature = sig;

    const flowStr = singleRwy
      ? state.runwayFlow === 'NORTH_36'
        ? '36L 混合运行'
        : '18R 混合运行'
      : state.runwayFlow === 'NORTH_36'
        ? '36L起 / 36R落'
        : '18R起 / 18L落';

    const sandboxHtml = `
      <div class="weather-sandbox-section" style="margin-top:10px;">
        <div class="muted" style="font-size:10.5px;margin-bottom:5px;">天气沙盒演练（实时切换能见度/雨雪/雷暴）</div>
        <div class="weather-sandbox-bar">
          ${WEATHER_SANDBOX_OPTIONS.map(
            (opt) =>
              `<button type="button" class="btn weather-sandbox-btn${currentOverride === opt.mode ? ' active' : ''}" data-weather-override="${escapeAttr(opt.mode)}">${escapeHtml(opt.label)}</button>`,
          ).join('')}
        </div>
      </div>
    `;

    if (!m) {
      this.metarPopoverEl.innerHTML = `
        <div class="card-header">
          <div class="card-title">ZSSS 虹桥实时气象</div>
          <button type="button" class="icon-btn" id="btn-switch-flow">切换流向</button>
        </div>
        <div class="muted" style="font-size:11px;">ZSSS METAR 气象报文加载中...</div>
        ${sandboxHtml}
      `;
      return;
    }

    const srcLabel =
      currentOverride !== 'LIVE' ? '沙盒覆盖' : m.source === 'live' ? '实况' : '兜底';

    this.metarPopoverEl.innerHTML = `
      <div class="card-header">
        <div class="card-title">ZSSS 虹桥实时气象 (${escapeHtml(srcLabel)})</div>
        <button type="button" class="icon-btn" id="btn-switch-flow">切换流向</button>
      </div>
      <div class="mono muted" style="font-size:11px;word-break:break-all;margin-bottom:8px;">${escapeHtml(m.rawOb)}</div>
      <div class="grid-2">
        <div class="kv"><div class="kv-label">天气状况</div><div class="kv-val">${escapeHtml(weatherLabelZh(m.condition))}</div></div>
        <div class="kv"><div class="kv-label">能见度 / 修正海压</div><div class="kv-val">${escapeHtml(m.visibLabel)} · Q${escapeHtml(m.altimHpa)}</div></div>
        <div class="kv"><div class="kv-label">温度 / 露点</div><div class="kv-val">${escapeHtml(m.temp)}°C / ${escapeHtml(m.dewp)}°C</div></div>
        <div class="kv"><div class="kv-label">当前跑道模式</div><div class="kv-val">${escapeHtml(flowStr)}</div></div>
      </div>
      ${sandboxHtml}
    `;
  }

  private renderEggPopover(state: HudState): void {
    if (!this.eggPopoverOpen) return;
    const discoveredList = Array.from(state.discoveredEggs).sort().join(',');
    const sig = `${state.discoveredEggs.size}:${discoveredList}`;
    if (sig === this.lastEggSignature) return;
    this.lastEggSignature = sig;

    this.eggPopoverEl.innerHTML = `
      <div class="card-header">
        <div class="card-title">虹桥彩蛋图鉴 (${escapeHtml(state.discoveredEggs.size)}/${escapeHtml(EASTER_EGGS.length)})</div>
      </div>
      <div class="dispatch-list" style="max-height:240px;">
        ${EASTER_EGGS.map((egg) => {
          const ok = state.discoveredEggs.has(egg.id);
          return `
            <div class="dispatch-item" data-egg="${escapeAttr(egg.id)}">
              <div style="display:flex;justify-content:space-between;align-items:center;">
                <span style="font-weight:600;font-size:12px;">${ok ? '✅' : '🧭'} ${escapeHtml(egg.title)}</span>
                <span class="muted" style="font-size:10px;">点击定位</span>
              </div>
              <div class="muted" style="font-size:11px;">${escapeHtml(egg.subtitle)}</div>
            </div>
          `;
        }).join('')}
      </div>
    `;
  }

  private renderDispatchDesk(state: HudState): void {
    const manualAtc = Boolean(state.manualAtcMode);
    const awaiting = manualAtc ? (state.awaitingClearanceFlights ?? []) : [];
    const logs = state.dispatchLogs.slice(0, 12);

    const awaitingSig = awaiting
      .map((ac) => `${ac.id}:${ac.flightNumber}:${ac.runwayId ?? ''}:${ac.gateId}`)
      .join('|');
    const logsSig = logs.map((l) => `${l.id}:${l.timeStr}`).join('|');
    const sig = `${manualAtc}:${awaitingSig}::${logsSig}`;
    if (sig === this.lastDispatchSignature) return;
    this.lastDispatchSignature = sig;

    if (awaiting.length > 0) {
      this.atcClearanceHostEl.innerHTML = `
        <div class="atc-clearance-banner">
          <div class="atc-clearance-header">
            <span>🛫 待起飞放行 (${escapeHtml(awaiting.length)})</span>
            <span class="mono" style="font-size:10px;opacity:0.85;">手动 ATC</span>
          </div>
          <div class="atc-clearance-list">
            ${awaiting
              .map(
                (ac) => `
              <div class="atc-clearance-item" data-target="${escapeAttr(ac.id)}">
                <div class="atc-clearance-meta">
                  <strong class="mono">${escapeHtml(ac.flightNumber)}</strong>
                  <span class="muted mono" style="font-size:10px;">${escapeHtml(ac.runwayId ? `RWY ${ac.runwayId}` : ac.gateId)}</span>
                </div>
                <button type="button" class="atc-clear-btn" data-atc-clear-id="${escapeAttr(ac.id)}">放行</button>
              </div>
            `,
              )
              .join('')}
          </div>
        </div>
      `;
    } else {
      this.atcClearanceHostEl.innerHTML = '';
    }

    this.dispatchListEl.innerHTML = logs
      .map((log) => {
        const badgeCls =
          log.category === 'C919'
            ? 'badge-c919'
            : log.category === 'LAND'
              ? 'badge-land'
              : log.category === 'TAKEOFF'
                ? 'badge-takeoff'
                : log.category === 'HSR'
                  ? 'badge-hsr'
                  : 'badge-taxi';
        return `
          <div class="dispatch-item" data-target="${escapeAttr(log.targetId)}">
            <div class="dispatch-meta">
              <span class="badge ${badgeCls}">${escapeHtml(log.category)}</span>
              <span class="mono">${escapeHtml(log.timeStr)}</span>
            </div>
            <div style="font-size:11.5px;font-weight:600;">${escapeHtml(log.title)}</div>
            <div class="muted" style="font-size:10.5px;">${escapeHtml(log.detail)}</div>
          </div>
        `;
      })
      .join('');
  }

  private renderClockPopover(state: HudState): void {
    if (!this.clockPopoverOpen) return;
    const simMin = getShanghaiMinutesOfDay(state.simNowDate);
    const rounded5 = Math.floor(simMin / 5) * 5;
    const hh = String(Math.floor(simMin / 60)).padStart(2, '0');
    const mm = String(simMin % 60).padStart(2, '0');
    const sig = `${rounded5}:${state.isSimTimeCustom}:${state.isPaused}`;
    if (sig === this.lastClockSignature) return;
    this.lastClockSignature = sig;

    const presets: { label: string; min: number | null }[] = [
      { label: '07:30 早高峰', min: 7 * 60 + 30 },
      { label: '12:30 午间', min: 12 * 60 + 30 },
      { label: '18:30 晚高峰', min: 18 * 60 + 30 },
      { label: '22:00 夜航', min: 22 * 60 },
      { label: '同步实时', min: null },
    ];

    this.clockPopoverEl.innerHTML = `
      <div class="card-header" style="margin-bottom:4px;">
        <div class="card-title">仿真时钟漫游 · ${escapeHtml(hh)}:${escapeHtml(mm)} CST</div>
        <button type="button" class="icon-btn" id="btn-clock-pause">${state.isPaused ? '▶ 继续 (Space)' : '⏸ 暂停 (Space)'}</button>
      </div>
      <div class="muted" style="font-size:10.5px;">拖动滑块或选择时段，联动切换天色光影与真实时刻表航班/高铁潮汐。</div>
      <input type="range" min="0" max="1435" step="5" value="${escapeAttr(rounded5)}" class="time-slider" id="sim-time-slider" />
      <div class="time-presets">
        ${presets
          .map((p) => {
            const isAct =
              p.min === null
                ? !state.isSimTimeCustom
                : state.isSimTimeCustom && Math.abs(simMin - p.min) <= 10;
            return `<button type="button" class="btn ${isAct ? 'active' : ''}" data-sim-preset="${p.min === null ? 'live' : escapeAttr(p.min)}">${escapeHtml(p.label)}</button>`;
          })
          .join('')}
      </div>
    `;
  }

  private renderTelemetryPopover(state: HudState): void {
    if (!this.telemetryPopoverOpen) return;
    const t = state.telemetry;
    const currentHour = getShanghaiHourInt(state.simNowDate);
    const manualAtcMode = Boolean(state.manualAtcMode);
    const singleRunwayMode = Boolean(state.singleRunwayMode);
    const flightHistogram = state.flightHistogram ?? [];
    const hsrHistogram = state.hsrHistogram ?? [];

    const fltHistSig = flightHistogram.map((b) => `${b.hour}:${b.dep}/${b.arr}`).join(',');
    const hsrHistSig = hsrHistogram.map((b) => `${b.hour}:${b.count}`).join(',');
    const sig = `${t.hourlyFlights}:${t.taxiQueueCount}:${t.hsrNextHourCount}:${t.activeTransitCount}:${t.t2Occupied}:${t.t1Occupied}:${t.remoteOccupied}:${t.runwayFlow}:${t.trackStates.join('')}:${t.trackTrainNos.join(',')}:${currentHour}:${manualAtcMode}:${singleRunwayMode}:${fltHistSig}:${hsrHistSig}`;
    if (sig === this.lastTelemetrySignature) return;
    this.lastTelemetrySignature = sig;

    const renderData: TelemetryRenderData = {
      ...t,
      flightHistogram,
      hsrHistogram,
      currentHour,
      manualAtcMode,
      singleRunwayMode,
    };

    this.telemetryPopoverEl.innerHTML = renderTelemetryHtml(renderData);
  }
}
