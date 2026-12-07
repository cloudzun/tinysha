import type { BusBoardRow, BusHubId } from '../data/busSchedule';
import { getShanghaiMinutesOfDay, resolveHsrLivery, type AohTrainLite, type HsrBoardRow } from '../data/hsrTrains';
import type { ConnectionStatus, DataSourceConfig, DataSourceMode } from '../data/liveSources';
import { weatherLabelZh, type MetarData, type RunwayFlow } from '../data/metar';
import type { MetroDirectionDeparture, MetroStationKey } from '../data/metroSchedule';
import type { AircraftState } from '../data/provider';
import type { FidsFlightRow } from '../data/schedule';
import type { TransferSuggestion } from '../data/transferHelper';
import type { VariFlightLocation } from '../data/variflight';
import type { PickedEntity } from '../render/renderer';
import type { TimeOfDayMode } from '../render/theme';
import type { DispatchLogEntry } from '../sim/flightSim';
import type { HsrTrain } from '../sim/transitSim';
import { CAMERA_PRESETS, EASTER_EGGS } from '../world/hongqiaoMap';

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
}

function phaseLabelZh(ac: AircraftState): string {
  switch (ac.phase) {
    case 'APPROACH':
      return '五边进近';
    case 'LANDING_ROLL':
      return '落地滑跑';
    case 'TAXI_IN':
      return '滑行入位';
    case 'PARKED':
      return ac.hasJetbridge ? '停靠廊桥' : '远机位停靠';
    case 'PUSHBACK':
      return '牵引车顶推';
    case 'TAXI_OUT':
      return '滑向跑道';
    case 'HOLD_SHORT':
      return '跑道外等待';
    case 'LINEUP':
      return '进入跑道对正';
    case 'TAKEOFF':
      return '加速起飞';
    case 'CLIMB_OUT':
      return '离场爬升';
    case 'GO_AROUND':
      return '复飞拉起';
  }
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
  private dispatchListEl!: HTMLElement;
  private dispatchCardBodyEl!: HTMLElement;
  private inspectorContainerEl!: HTMLElement;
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

  public getMinimapCanvas(): HTMLCanvasElement | null {
    return this.minimapCollapsed ? null : this.minimapCanvasEl;
  }

  public isMinimapCollapsed(): boolean {
    return this.minimapCollapsed;
  }
  private lastFidsRows: FidsFlightRow[] = [];
  private lastBoardRenderMs = 0;
  private lastInspectorSignature = '';
  private lastClockSignature = '';
  private lastTelemetrySignature = '';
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
          <button class="btn-pill" id="btn-metar" title="查看 ZSSS 实时气象并切换跑道运行方向">
            ZSSS 加载中...
          </button>
        </div>

        <div class="hud-top-right">
          <div class="pill-group" id="preset-group">
            ${CAMERA_PRESETS.map(
              (p) =>
                `<button class="btn ${p.id === initial.activePreset ? 'active' : ''}" data-preset="${p.id}">${p.label}</button>`,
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
          <input class="fids-input" id="input-vf-key" type="password" value="${initial.dataSourceConfig.variflightKey}" placeholder="已从服务端 .env.local 加载 Key（可留空）" />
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
          <input class="fids-input" id="input-readsb-url" type="text" value="${initial.dataSourceConfig.readsbUrl}" placeholder="http://127.0.0.1:8080/data/aircraft.json" />
        </div>

        <div class="ds-option" data-ds-card="fr24">
          <div class="ds-row">
            <strong>Flightradar24 商业 API（可选）</strong>
            <button class="btn" id="btn-ds-fr24">启用</button>
          </div>
          <input class="fids-input" id="input-fr24-token" type="password" value="${initial.dataSourceConfig.fr24Token}" placeholder="填入 FR24 API Token (Bearer)..." />
        </div>
      </div>

      <div class="hud-bottom-left">
        <div class="card">
          <div class="card-header">
            <div class="card-title">虚拟调度台 · ZSSS</div>
            <button class="icon-btn" id="btn-toggle-dispatch">收起</button>
          </div>
          <div id="dispatch-body">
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
    this.dispatchListEl = this.root.querySelector('#dispatch-list')!;
    this.dispatchCardBodyEl = this.root.querySelector('#dispatch-body')!;
    this.inspectorContainerEl = this.root.querySelector('#inspector-container')!;
    this.minimapCardEl = this.root.querySelector('#minimap-card')!;
    this.minimapBodyEl = this.root.querySelector('#minimap-body')!;
    this.minimapCanvasEl = this.root.querySelector('#minimap-canvas')!;
    this.exitImmersiveBtnEl = this.root.querySelector('#btn-exit-immersive')!;
    this.toastEl = this.root.querySelector('#hud-toast')!;

    this.bindTopControls();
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
    });

    this.root.querySelector('#btn-telemetry')!.addEventListener('click', () => {
      const next = !this.telemetryPopoverOpen;
      this.closeAllPopovers();
      this.telemetryPopoverOpen = next;
      this.telemetryPopoverEl.classList.toggle('hidden', !next);
      this.lastTelemetrySignature = '';
    });

    this.metarBtnEl.addEventListener('click', () => {
      const next = !this.metarPopoverOpen;
      this.closeAllPopovers();
      this.metarPopoverOpen = next;
      this.metarPopoverEl.classList.toggle('hidden', !next);
    });

    this.root.querySelector('#btn-eggs')!.addEventListener('click', () => {
      const next = !this.eggPopoverOpen;
      this.closeAllPopovers();
      this.eggPopoverOpen = next;
      this.eggPopoverEl.classList.toggle('hidden', !next);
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
          ? `<span class="badge badge-c919" style="margin-left:4px;">${r.specialLabel}</span>`
          : '';
        const gateText = r.boardGate
          ? `${r.terminal} · ${r.boardGate}口`
          : `${r.terminal}-${r.gateId}`;
        const subCheckin =
          r.checkinZone && r.checkinZone !== '--'
            ? `<div class="muted" style="font-size:10px;">${r.checkinZone}</div>`
            : '';
        return `
          <tr class="fids-row" data-schedule-id="${r.scheduleId}">
            <td>${dirBadge}</td>
            <td class="mono" style="font-weight:700;">
              <span style="display:inline-block;width:7px;height:7px;border-radius:50%;background:${r.tailAccent};margin-right:4px;"></span>
              ${r.flightNumber}${special}
              <div class="muted" style="font-size:10px;">${r.registration}</div>
            </td>
            <td>${routeStr}</td>
            <td class="mono">${r.model}</td>
            <td class="mono">${gateText}${subCheckin}</td>
            <td class="mono">${r.schedTimeStr}${r.estTimeStr !== r.schedTimeStr ? ` <span style="color:#fb7185;">(${r.estTimeStr})</span>` : ''}</td>
            <td><span class="fids-status ${r.statusTone}">${r.statusZh}</span></td>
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

    this.hubBoardBodyEl.querySelectorAll<HTMLElement>('[data-schedule-id]').forEach((rowEl) => {
      rowEl.addEventListener('click', () => {
        const sid = rowEl.dataset.scheduleId;
        const found = this.lastFidsRows.find((r) => r.scheduleId === sid);
        if (found) {
          this.actions.onSelectFidsFlight(found);
          this.fidsOpen = false;
          this.fidsPanelEl.classList.add('hidden');
        }
      });
    });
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
        const carBadge = `<span class="badge ${r.carCount === 16 ? 'badge-c919' : 'badge-hsr'}" style="margin-left:4px;">${r.carCount}编</span>`;
        const emuNoLine = meta?.emuNos?.length
          ? `<div class="muted" style="font-size:10px;">${meta.emuNos.join(' + ')}</div>`
          : '';
        const prevNextParts: string[] = [];
        if (meta?.prevStation) prevNextParts.push(`前站 ${meta.prevStation}`);
        if (meta?.nextStation) prevNextParts.push(`下站 ${meta.nextStation}`);
        const prevNextLine = prevNextParts.length
          ? `<div class="muted" style="font-size:10px;">${prevNextParts.join(' · ')}</div>`
          : '';
        const timeStr =
          r.role === 'THROUGH'
            ? `${r.arrivalStr} / ${r.departStr}`
            : r.role === 'TERMINATING'
              ? `到 ${r.arrivalStr}`
              : `发 ${r.departStr}`;

        const isDualCode = r.trainCode.includes('/');
        return `
          <tr class="fids-row" data-train-code="${r.trainCode}">
            <td class="mono" style="font-weight:700;white-space:nowrap;">
              <span>${r.trainCode}</span>${carBadge}
              <div class="muted" style="font-size:10px;">${r.trainClass}${isDualCode ? ' · 跨线双车次' : ''}</div>
            </td>
            <td class="mono">
              ${r.emuModel}
              ${emuNoLine}
            </td>
            <td>
              <div style="font-weight:600;">${r.routeLabel}</div>
              ${prevNextLine}
            </td>
            <td class="mono">
              ${r.yardLabel} · ${r.track}股道
              <div class="muted" style="font-size:10px;">检票口 ${r.gate}</div>
            </td>
            <td class="mono">${timeStr}</td>
            <td><span class="fids-status ${r.statusTone}">${r.statusZh}</span></td>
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

    this.hubBoardBodyEl.querySelectorAll<HTMLElement>('[data-train-code]').forEach((rowEl) => {
      rowEl.addEventListener('click', () => {
        const code = rowEl.dataset.trainCode;
        if (code) {
          this.actions.onSelectHsrTrain(code);
          this.fidsOpen = false;
          this.fidsPanelEl.classList.add('hidden');
        }
      });
    });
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
                <span class="metro-next">下一班 <strong>${r.nextMin === 0 ? '即将进站' : `${r.nextMin}分`}</strong></span>
                ${r.secondMin !== null ? `<span class="muted"> · 再下班 <strong>${r.secondMin}分</strong></span>` : ''}
              </div>`
            : `<div class="metro-countdown muted">${r.statusZh}</div>`;

        const metroStock =
        r.lineId === 'line2'
          ? '8节A型'
          : r.lineId === 'line10'
            ? '6节A型全自动'
            : r.lineId === 'line17'
              ? '6节A型'
              : '4节市域C型动车';

      return `
          <div class="metro-card" data-metro-line="${r.lineId}" style="border-left:4px solid ${r.color};">
            <div class="metro-card-top">
              <div style="display:flex;align-items:center;gap:6px;">
                <span class="metro-line-badge" style="background:${r.color};">${r.lineName}</span>
                <span style="font-weight:700;font-size:12px;">${r.station}</span>
                <span class="badge badge-taxi">${metroStock}</span>
              </div>
              <span class="fids-status ${r.operating ? 'cyan' : 'slate'}">${r.periodLabel}</span>
            </div>
            <div style="font-size:12px;font-weight:600;margin-top:4px;">往 ${r.terminus} 方向</div>
            <div class="muted" style="font-size:10.5px;">${r.directionLabel}</div>
            <div class="metro-card-bottom">
              <span class="mono muted" style="font-size:10.5px;">首 ${r.firstTrain} · 末 ${r.lastTrain} · 约${r.headwayMin}分/班</span>
              ${countdownHtml}
            </div>
          </div>
        `;
      })
      .join('');

    this.hubBoardBodyEl.innerHTML = `<div class="metro-card-grid">${cardsHtml}</div>`;

    this.hubBoardBodyEl.querySelectorAll<HTMLElement>('[data-metro-line]').forEach((cardEl) => {
      cardEl.addEventListener('click', () => {
        const lineId = cardEl.dataset.metroLine;
        if (lineId) {
          this.actions.onSelectMetroLine(lineId);
          this.fidsOpen = false;
          this.fidsPanelEl.classList.add('hidden');
        }
      });
    });
  }

  private renderBusTab(): void {
    const allRows = this.actions.onGetBusRows();
    const q = this.fidsSearchQuery;
    const hour = getShanghaiHourInt();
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
          <tr class="fids-row${nightCls}" data-bus-route="${r.id}">
            <td style="font-weight:700;">
              <span style="display:inline-block;width:7px;height:7px;border-radius:50%;background:${r.color};margin-right:4px;"></span>
              ${r.routeNo}${badges}
            </td>
            <td>
              <div style="font-weight:600;">${r.origin} → ${r.terminus}</div>
              <div class="muted" style="font-size:10px;">${r.hubName} · ${r.bayLabel} · 经 ${r.keyStops}</div>
            </td>
            <td class="mono">${r.fare}</td>
            <td class="mono">${r.firstTrain} - ${r.lastTrain}</td>
            <td><span class="fids-status ${r.statusTone}">${r.statusZh}</span></td>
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

    this.hubBoardBodyEl.querySelectorAll<HTMLElement>('[data-bus-route]').forEach((rowEl) => {
      rowEl.addEventListener('click', () => {
        const routeId = rowEl.dataset.busRoute;
        if (routeId) {
          this.actions.onSelectBusRoute(routeId);
          this.fidsOpen = false;
          this.fidsPanelEl.classList.add('hidden');
        }
      });
    });
  }

  public update(state: HudState): void {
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
    const flowStr = state.runwayFlow === 'NORTH_36' ? '36L起 / 36R落' : '18R起 / 18L落';
    if (m) {
      this.metarBtnEl.textContent = `ZSSS ${m.temp}°C · 风${String(m.wdir).padStart(3, '0')}° ${m.wspdMps}m/s · ${flowStr}`;
      this.metarPopoverEl.innerHTML = `
        <div class="card-header">
          <div class="card-title">ZSSS 虹桥实时气象 (${m.source === 'live' ? '实况' : '兜底'})</div>
          <button class="icon-btn" id="btn-switch-flow">切换流向</button>
        </div>
        <div class="mono muted" style="font-size:11px;word-break:break-all;margin-bottom:8px;">${m.rawOb}</div>
        <div class="grid-2">
          <div class="kv"><div class="kv-label">天气状况</div><div class="kv-val">${weatherLabelZh(m.condition)}</div></div>
          <div class="kv"><div class="kv-label">能见度 / 修正海压</div><div class="kv-val">${m.visibLabel} · Q${m.altimHpa}</div></div>
          <div class="kv"><div class="kv-label">温度 / 露点</div><div class="kv-val">${m.temp}°C / ${m.dewp}°C</div></div>
          <div class="kv"><div class="kv-label">当前跑道模式</div><div class="kv-val">${flowStr}</div></div>
        </div>
      `;
      this.metarPopoverEl.querySelector('#btn-switch-flow')?.addEventListener('click', () => {
        this.actions.onToggleFlow();
      });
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

    this.renderClockPopover(state);
    this.renderTelemetryPopover(state);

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

    this.eggCountEl.textContent = String(state.discoveredEggs.size);
    this.eggPopoverEl.innerHTML = `
      <div class="card-header">
        <div class="card-title">虹桥彩蛋图鉴 (${state.discoveredEggs.size}/${EASTER_EGGS.length})</div>
      </div>
      <div class="dispatch-list" style="max-height:240px;">
        ${EASTER_EGGS.map((egg) => {
          const ok = state.discoveredEggs.has(egg.id);
          return `
            <div class="dispatch-item" data-egg="${egg.id}">
              <div style="display:flex;justify-content:space-between;align-items:center;">
                <span style="font-weight:600;font-size:12px;">${ok ? '✅' : '🧭'} ${egg.title}</span>
                <span class="muted" style="font-size:10px;">点击定位</span>
              </div>
              <div class="muted" style="font-size:11px;">${egg.subtitle}</div>
            </div>
          `;
        }).join('')}
      </div>
    `;
    this.eggPopoverEl.querySelectorAll<HTMLElement>('[data-egg]').forEach((el) => {
      el.addEventListener('click', () => {
        if (el.dataset.egg) {
          this.actions.onFocusEgg(el.dataset.egg);
          this.eggPopoverOpen = false;
          this.eggPopoverEl.classList.add('hidden');
        }
      });
    });

    this.dispatchListEl.innerHTML = state.dispatchLogs
      .slice(0, 12)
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
          <div class="dispatch-item" data-target="${log.targetId}">
            <div class="dispatch-meta">
              <span class="badge ${badgeCls}">${log.category}</span>
              <span class="mono">${log.timeStr}</span>
            </div>
            <div style="font-size:11.5px;font-weight:600;">${log.title}</div>
            <div class="muted" style="font-size:10.5px;">${log.detail}</div>
          </div>
        `;
      })
      .join('');

    this.dispatchListEl.querySelectorAll<HTMLElement>('[data-target]').forEach((el) => {
      el.addEventListener('click', () => {
        if (el.dataset.target) this.actions.onSelectTarget(el.dataset.target);
      });
    });

    this.renderInspector(state);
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
        <div class="card-title">仿真时钟漫游 · ${hh}:${mm} CST</div>
        <button class="icon-btn" id="btn-clock-pause">${state.isPaused ? '▶ 继续 (Space)' : '⏸ 暂停 (Space)'}</button>
      </div>
      <div class="muted" style="font-size:10.5px;">拖动滑块或选择时段，联动切换天色光影与真实时刻表航班/高铁潮汐。</div>
      <input type="range" min="0" max="1435" step="5" value="${rounded5}" class="time-slider" id="sim-time-slider" />
      <div class="time-presets">
        ${presets
          .map((p) => {
            const isAct = p.min === null ? !state.isSimTimeCustom : state.isSimTimeCustom && Math.abs(simMin - p.min) <= 10;
            return `<button class="btn ${isAct ? 'active' : ''}" data-sim-preset="${p.min === null ? 'live' : p.min}">${p.label}</button>`;
          })
          .join('')}
      </div>
    `;

    this.clockPopoverEl.querySelector('#btn-clock-pause')?.addEventListener('click', () => {
      this.actions.onTogglePause();
    });
    const slider = this.clockPopoverEl.querySelector<HTMLInputElement>('#sim-time-slider');
    slider?.addEventListener('input', () => {
      this.actions.onSetSimMinutes(Number(slider.value));
    });
    this.clockPopoverEl.querySelectorAll<HTMLButtonElement>('[data-sim-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const val = btn.dataset.simPreset;
        this.actions.onSetSimMinutes(val === 'live' ? null : Number(val));
      });
    });
  }

  private renderTelemetryPopover(state: HudState): void {
    if (!this.telemetryPopoverOpen) return;
    const t = state.telemetry;
    const sig = `${t.hourlyFlights}:${t.taxiQueueCount}:${t.hsrNextHourCount}:${t.t2Occupied}:${t.t1Occupied}:${t.remoteOccupied}:${t.runwayFlow}:${t.trackStates.join('')}`;
    if (sig === this.lastTelemetrySignature) return;
    this.lastTelemetrySignature = sig;

    const pct = (occ: number, tot: number) => (tot > 0 ? Math.min(100, Math.round((occ / tot) * 100)) : 0);
    const flowDesc = t.runwayFlow === 'NORTH_36' ? '向北运行 · 36L起飞 / 36R降落' : '向南运行 · 18R起飞 / 18L降落';

    this.telemetryPopoverEl.innerHTML = `
      <div class="card-header" style="margin-bottom:6px;">
        <div class="card-title">虹桥枢纽 AOC 运行态势</div>
        <span class="badge badge-takeoff">${t.runwayFlow === 'NORTH_36' ? 'NORTH 36' : 'SOUTH 18'}</span>
      </div>
      <div class="muted" style="font-size:10.5px;margin-bottom:8px;">${flowDesc}</div>
      <div class="grid-2" style="margin-top:0;margin-bottom:10px;">
        <div class="kv"><div class="kv-label">本小时计划起降</div><div class="kv-val mono">${t.hourlyFlights} 班</div></div>
        <div class="kv"><div class="kv-label">滑行/等待队列</div><div class="kv-val mono">${t.taxiQueueCount} 架</div></div>
        <div class="kv"><div class="kv-label">未来1h高铁开行</div><div class="kv-val mono">${t.hsrNextHourCount} 趟</div></div>
        <div class="kv"><div class="kv-label">在线轨道/接驳</div><div class="kv-val mono">${t.activeTransitCount} 车组</div></div>
      </div>
      <div class="occ-row"><span>T2 廊桥机位占用</span><span class="mono">${t.t2Occupied} / ${t.t2Total}</span></div>
      <div class="occ-bar"><div class="occ-fill" style="width:${pct(t.t2Occupied, t.t2Total)}%"></div></div>
      <div class="occ-row"><span>T1 廊桥机位占用</span><span class="mono">${t.t1Occupied} / ${t.t1Total}</span></div>
      <div class="occ-bar"><div class="occ-fill" style="width:${pct(t.t1Occupied, t.t1Total)}%"></div></div>
      <div class="occ-row"><span>远机位 / 公务机坪</span><span class="mono">${t.remoteOccupied} / ${t.remoteTotal}</span></div>
      <div class="occ-bar"><div class="occ-fill amber" style="width:${pct(t.remoteOccupied, t.remoteTotal)}%"></div></div>
      <div style="font-size:11px;font-weight:600;margin-top:8px;">虹桥站 16 股道实时占用（绿停靠 · 蓝进站 · 橙出站）</div>
      <div class="track-heat-grid">
        ${t.trackStates
          .map((st, idx) => {
            const cls =
              st === 'BOARDING' ? 'boarding' : st === 'ARRIVING' ? 'arriving' : st === 'DEPARTING' ? 'departing' : '';
            const title = t.trackTrainNos[idx] ? `${idx + 1}道 · ${t.trackTrainNos[idx]}` : `${idx + 1}道 空闲`;
            return `<div class="track-cell ${cls}" title="${title}">${idx + 1}</div>`;
          })
          .join('')}
      </div>
    `;
  }

  private renderTransferBlock(suggestions: TransferSuggestion[], showTransfers: boolean): { html: string; bind: (root: HTMLElement) => void } {
    const html = `
      <div class="transfer-section">
        <div class="transfer-header">
          <span>空铁轨换乘衔接推荐</span>
          <button class="icon-btn" id="btn-insp-transfers">${showTransfers ? '隐藏通廊' : '显示换乘通廊'}</button>
        </div>
        <div class="transfer-list">
          ${
            suggestions.length > 0
              ? suggestions
                  .map(
                    (s) => `
                  <button class="transfer-chip" data-transfer-id="${s.id}">
                    <div style="min-width:0;">
                      <div style="font-size:11.5px;font-weight:700;display:flex;align-items:center;gap:5px;">
                        <span style="display:inline-block;width:7px;height:7px;border-radius:50%;background:${s.color};flex-shrink:0;"></span>
                        <span>${s.code}</span>
                        <span class="muted" style="font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${s.title}</span>
                      </div>
                      <div class="muted" style="font-size:10px;margin-top:1px;">${s.detail}</div>
                    </div>
                    <span class="badge badge-taxi" style="flex-shrink:0;">${s.tag}</span>
                  </button>
                `,
                  )
                  .join('')
              : '<div class="muted" style="font-size:10.5px;">当前时段暂无近距可衔接班次</div>'
          }
        </div>
      </div>
    `;

    const bind = (container: HTMLElement) => {
      container.querySelector('#btn-insp-transfers')?.addEventListener('click', () => {
        this.actions.onToggleTransfers();
      });
      const byId = new Map(suggestions.map((s) => [s.id, s]));
      container.querySelectorAll<HTMLElement>('[data-transfer-id]').forEach((el) => {
        el.addEventListener('click', () => {
          const item = byId.get(el.dataset.transferId || '');
          if (!item) return;
          if (item.kind === 'flight' && item.fidsRow) {
            this.actions.onSelectFidsFlight(item.fidsRow);
          } else if (item.kind === 'hsr' && item.trainCode) {
            this.actions.onSelectHsrTrain(item.trainCode);
          } else if (item.kind === 'metro' && item.lineId) {
            this.actions.onSelectMetroLine(item.lineId);
          }
        });
      });
    };

    return { html, bind };
  }

  private renderInspector(state: HudState): void {
    const selected = state.selected;
    if (!selected) {
      if (this.lastInspectorSignature !== '') {
        this.lastInspectorSignature = '';
        this.inspectorContainerEl.innerHTML = '';
      }
      return;
    }

    if (selected.kind === 'aircraft') {
      const ac = selected.aircraft;
      const isFollowing = state.followEntityId === ac.id;
      const gpsMatch = state.lastTailGps?.aircraftId === ac.id ? state.lastTailGps : null;
      const isLoadingGps = state.gpsLoadingId === ac.id;
      const simMinBucket = Math.floor(getShanghaiMinutesOfDay(state.simNowDate) / 5);
      const sig = `ac:${ac.id}:${ac.phase}:${ac.altitudeFt}:${ac.speedKt}:${isFollowing}:${isLoadingGps}:${ac.liveGpsUpdatedAt ?? ''}:${state.showTransfers}:${simMinBucket}`;
      if (sig === this.lastInspectorSignature) return;
      this.lastInspectorSignature = sig;
      const transfers = this.actions.onGetTransfersForAircraft(ac);
      const tfBlock = this.renderTransferBlock(transfers, state.showTransfers);

      const liveryBadge = ac.isC919Special
        ? '<span class="badge badge-c919">C919</span>'
        : ac.specialLivery === 'MU_CIIE'
          ? '<span class="badge badge-c919">进博号</span>'
          : ac.specialLivery === 'MU_DISNEY'
            ? '<span class="badge badge-takeoff">迪士尼</span>'
            : ac.specialLivery === 'HO_PEONY'
              ? '<span class="badge badge-hsr">牡丹彩绘</span>'
              : ac.terminal === 'FBO'
                ? '<span class="badge badge-c919">公务机</span>'
                : '';

      const gateDisp = ac.boardGate
        ? `${ac.terminal} · ${ac.boardGate}口 (${ac.standGate || ac.gateId}位)`
        : `${ac.terminal}-${ac.gateId}`;
      const ageStr = ac.aircraftAge !== undefined ? ` · 机龄${ac.aircraftAge}年` : '';
      const gpsBlock = gpsMatch
        ? `<div class="kv" style="grid-column:1/-1;margin-top:2px;">
            <div class="kv-label">飞常准实时 ADS-B 位置 (${gpsMatch.loc.anum} · ${ac.liveGpsUpdatedAt})</div>
            <div class="kv-val mono" style="font-size:11px;">
              ${gpsMatch.loc.lat.toFixed(4)}°N, ${gpsMatch.loc.lng.toFixed(4)}°E · 距虹桥 ${gpsMatch.distanceKm.toFixed(1)} km · ${gpsMatch.onMap ? '已在机场画面定位' : '当前位于航路外场'}
            </div>
            ${gpsMatch.loc.pic ? `<img src="${gpsMatch.loc.pic}" alt="${ac.registration}" style="margin-top:6px;width:100%;max-height:92px;object-fit:cover;border-radius:6px;" />` : ''}
          </div>`
        : '';

      this.inspectorContainerEl.innerHTML = `
        <div class="card">
          <div class="card-header">
            <div class="card-title">
              <span style="display:inline-block;width:10px;height:10px;border-radius:3px;background:${ac.airline.tailAccent};"></span>
              <span>${ac.flightNumber} · ${ac.airline.nameZh}</span>
              ${liveryBadge}
            </div>
            <div style="display:flex;gap:4px;">
              <button class="icon-btn" id="btn-follow">${isFollowing ? '取消追踪' : '追踪镜头'}</button>
              <button class="icon-btn" id="btn-close-insp">✕</button>
            </div>
          </div>
          <div class="muted" style="font-size:11px;margin-bottom:4px;">
            ${ac.originCity} (${ac.originIata}) → ${ac.destCity} (${ac.destIata})${ac.checkinZone ? ` · ${ac.checkinZone}` : ''}
          </div>
          ${ac.genericModel ? `<div class="muted" style="font-size:10.5px;margin-bottom:4px;">${ac.genericModel}${ageStr}${ac.ontimeRate ? ` · 准点率 ${ac.ontimeRate}` : ''}</div>` : ''}
          ${ac.delayReason ? `<div style="font-size:11px;color:#fb7185;margin-bottom:4px;">⚠ ${ac.delayReason}</div>` : ''}
          ${ac.specialNote ? `<div style="font-size:11px;color:#fbbf24;margin-bottom:6px;">★ ${ac.specialNote}</div>` : ''}
          <div class="grid-2">
            <div class="kv"><div class="kv-label">机型 / 注册号</div><div class="kv-val mono">${ac.model} · ${ac.registration}</div></div>
            <div class="kv"><div class="kv-label">当前状态</div><div class="kv-val">${phaseLabelZh(ac)}</div></div>
            <div class="kv"><div class="kv-label">登机口 / 机位</div><div class="kv-val mono">${gateDisp}</div></div>
            <div class="kv"><div class="kv-label">高度 / 地速</div><div class="kv-val mono">${ac.altitudeFt} ft · ${ac.speedKt} kt</div></div>
            ${gpsBlock}
          </div>
          ${
            ac.rawAnum
              ? `<div style="margin-top:8px;display:flex;justify-content:flex-end;">
                  <button class="icon-btn" id="btn-tail-gps" ${isLoadingGps ? 'disabled' : ''}>
                    ${isLoadingGps ? '查询实时 GPS 中...' : '📡 查实时 GPS 位置与实拍图'}
                  </button>
                </div>`
              : ''
          }
          ${tfBlock.html}
        </div>
      `;
      tfBlock.bind(this.inspectorContainerEl);
      this.inspectorContainerEl.querySelector('#btn-follow')?.addEventListener('click', () => {
        this.actions.onToggleFollow(ac.id);
      });
      this.inspectorContainerEl.querySelector('#btn-tail-gps')?.addEventListener('click', () => {
        this.actions.onQueryTailGps(ac);
      });
    } else if (selected.kind === 'hsr') {
      const tr = selected.train;
      const isFollowing = state.followEntityId === tr.id;
      const simMinBucket = Math.floor(getShanghaiMinutesOfDay(state.simNowDate) / 5);
      const sig = `hsr:${tr.id}:${tr.trainNo}:${tr.status}:${Math.round(tr.speedKmh)}:${isFollowing}:${state.showTransfers}:${simMinBucket}`;
      if (sig === this.lastInspectorSignature) return;
      this.lastInspectorSignature = sig;
      const transfers = this.actions.onGetTransfersForHsr(tr);
      const tfBlock = this.renderTransferBlock(transfers, state.showTransfers);

      const stLabel =
        tr.status === 'BOARDING'
          ? '站台停靠上下客'
          : tr.status === 'ARRIVING'
            ? '进站减速'
            : '出站加速';
      const yardLabel = tr.yard === 'COMPREHENSIVE' ? '综合场' : '高速场';
      const emuLabel = tr.emuModel || tr.model;
      const livery = resolveHsrLivery(tr.emuModel, tr.emuNos, tr.model);
      const coupledSuffix = tr.carCount === 16 ? (livery.hasDoubleNoseCoupler ? ' · 8+8重联' : ' · 长编16节') : ' · 单组8节';
      const emuNosStr = tr.emuNos?.length ? tr.emuNos.join(' + ') : '';
      const subStationParts: string[] = [];
      if (tr.prevStation) subStationParts.push(`前站 ${tr.prevStation}`);
      if (tr.nextStation) subStationParts.push(`下站 ${tr.nextStation}`);

      const dualBadge = tr.trainNo.includes('/') ? '<span class="badge badge-taxi">双车次</span>' : '';

      this.inspectorContainerEl.innerHTML = `
        <div class="card">
          <div class="card-header">
            <div class="card-title">
              <span style="display:inline-block;width:10px;height:10px;border-radius:3px;background:${livery.stripe};border:1px solid ${livery.nose};"></span>
              <span class="badge badge-hsr">${emuLabel}</span>
              <span class="badge ${tr.carCount === 16 ? 'badge-c919' : 'badge-taxi'}">${tr.carCount}编组</span>
              ${dualBadge}
              <span>${tr.trainNo} 次</span>
            </div>
            <div style="display:flex;gap:4px;">
              <button class="icon-btn" id="btn-follow">${isFollowing ? '取消追踪' : '追踪镜头'}</button>
              <button class="icon-btn" id="btn-close-insp">✕</button>
            </div>
          </div>
          <div style="font-size:12px;font-weight:600;margin-bottom:2px;">${tr.startStation && tr.endStation ? `${tr.startStation} → ${tr.endStation}` : tr.route}</div>
          <div style="font-size:10.5px;color:${livery.stripe};font-weight:600;margin-bottom:4px;">${livery.label}${coupledSuffix}</div>
          ${subStationParts.length ? `<div class="muted" style="font-size:10.5px;margin-bottom:4px;">${subStationParts.join(' · ')}</div>` : ''}
          ${emuNosStr ? `<div class="muted mono" style="font-size:10.5px;margin-bottom:6px;">车号: ${emuNosStr}</div>` : ''}
          <div class="grid-2">
            <div class="kv"><div class="kv-label">场别 / 站台 / 检票</div><div class="kv-val mono">${yardLabel} · ${tr.platform} (${tr.gate})</div></div>
            <div class="kv"><div class="kv-label">运行速度</div><div class="kv-val mono">${Math.round(tr.speedKmh)} km/h</div></div>
            <div class="kv"><div class="kv-label">当前状态</div><div class="kv-val">${stLabel}</div></div>
            <div class="kv"><div class="kv-label">时刻 / 编组</div><div class="kv-val mono">${tr.schedTimeStr || '--:--'} · ${tr.carCount}节</div></div>
          </div>
          ${tfBlock.html}
        </div>
      `;
      tfBlock.bind(this.inspectorContainerEl);
      this.inspectorContainerEl.querySelector('#btn-follow')?.addEventListener('click', () => {
        this.actions.onToggleFollow(tr.id);
      });
    } else if (selected.kind === 'metro') {
      const m = selected.train;
      const isFollowing = state.followEntityId === m.id;
      const sig = `metro:${m.id}:${m.nextMin}:${m.statusZh}:${isFollowing}`;
      if (sig === this.lastInspectorSignature) return;
      this.lastInspectorSignature = sig;

      this.inspectorContainerEl.innerHTML = `
        <div class="card">
          <div class="card-header">
            <div class="card-title">
              <span class="metro-line-badge" style="background:${m.color};">${m.lineName}</span>
              <span class="badge ${m.isSuburbanEmu ? 'badge-takeoff' : 'badge-taxi'}">${m.trainTypeLabel || `${m.carCount}节编组`}</span>
            </div>
            <div style="display:flex;gap:4px;">
              <button class="icon-btn" id="btn-follow">${isFollowing ? '取消追踪' : '追踪镜头'}</button>
              <button class="icon-btn" id="btn-close-insp">✕</button>
            </div>
          </div>
          <div style="font-size:12px;font-weight:600;margin-bottom:6px;">往 ${m.terminus} 方向 · ${m.carCount}节车厢编组</div>
          <div class="grid-2">
            <div class="kv"><div class="kv-label">下一班倒计时</div><div class="kv-val mono">${m.nextMin !== null ? (m.nextMin === 0 ? '即将进站' : `${m.nextMin} 分钟`) : '--'}</div></div>
            <div class="kv"><div class="kv-label">运营状态</div><div class="kv-val">${m.statusZh}</div></div>
          </div>
        </div>
      `;
      this.inspectorContainerEl.querySelector('#btn-follow')?.addEventListener('click', () => {
        this.actions.onToggleFollow(m.id);
      });
    } else if (selected.kind === 'bus') {
      const b = selected.bus;
      const isFollowing = state.followEntityId === b.id;
      const sig = `bus:${b.id}:${b.nextMin}:${b.statusZh}:${isFollowing}`;
      if (sig === this.lastInspectorSignature) return;
      this.lastInspectorSignature = sig;

      const badge = b.isNight
        ? '<span class="badge badge-c919">🌙 夜宵</span>'
        : b.isAirportExpress
          ? '<span class="badge badge-takeoff">✈️ 机场专线</span>'
          : '<span class="badge badge-land">枢纽公交</span>';

      this.inspectorContainerEl.innerHTML = `
        <div class="card">
          <div class="card-header">
            <div class="card-title">
              <span style="display:inline-block;width:10px;height:10px;border-radius:3px;background:${b.color};"></span>
              <span>${b.routeNo}</span>
              ${badge}
            </div>
            <div style="display:flex;gap:4px;">
              <button class="icon-btn" id="btn-follow">${isFollowing ? '取消追踪' : '追踪镜头'}</button>
              <button class="icon-btn" id="btn-close-insp">✕</button>
            </div>
          </div>
          <div style="font-size:12px;font-weight:600;margin-bottom:4px;">${b.hubName} → ${b.terminus}</div>
          <div class="muted" style="font-size:11px;margin-bottom:6px;">候车站台：${b.bayLabel}</div>
          <div class="grid-2">
            <div class="kv"><div class="kv-label">票价</div><div class="kv-val mono">${b.fare}</div></div>
            <div class="kv"><div class="kv-label">下一班 / 状态</div><div class="kv-val">${b.statusZh}</div></div>
          </div>
        </div>
      `;
      this.inspectorContainerEl.querySelector('#btn-follow')?.addEventListener('click', () => {
        this.actions.onToggleFollow(b.id);
      });
    } else if (selected.kind === 'metro_station') {
      const st = selected.station;
      const simMin = getShanghaiMinutesOfDay(state.simNowDate);
      const sig = `metro_st:${st.id}:${simMin}:${state.isPaused}`;
      if (sig === this.lastInspectorSignature) return;
      this.lastInspectorSignature = sig;

      const rows = this.actions.onGetMetroRows().filter((r) => r.station === st.stationKey);
      const badgesHtml = st.lineBadges
        .map((b) => `<span class="metro-line-badge" style="background:${b.color};font-size:10px;padding:1px 6px;">${b.label}</span>`)
        .join('');
      const periodText = rows[0]?.periodLabel ?? '运营时段';
      const hhmm = `${String(Math.floor(simMin / 60)).padStart(2, '0')}:${String(simMin % 60).padStart(2, '0')}`;

      this.inspectorContainerEl.innerHTML = `
        <div class="card">
          <div class="card-header">
            <div class="card-title" style="flex-wrap:wrap;">
              <span>🚇 ${st.name}</span>
              ${badgesHtml}
            </div>
            <button class="icon-btn" id="btn-close-insp">✕</button>
          </div>
          <div class="muted" style="font-size:11px;">上海时间 ${hhmm} · ${periodText} · 点击任意方向追踪列车</div>
          <div class="station-timetable-list">
            ${rows
              .map(
                (r) => `
              <button class="station-tt-row" data-st-metro-line="${r.lineId}">
                <div style="min-width:0;">
                  <div style="font-size:11.5px;font-weight:700;display:flex;align-items:center;gap:5px;">
                    <span class="metro-line-badge" style="background:${r.color};font-size:10px;padding:1px 6px;">${r.lineName}</span>
                    <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${r.directionLabel}</span>
                  </div>
                  <div class="muted" style="font-size:10px;margin-top:2px;">首 ${r.firstTrain} · 末 ${r.lastTrain} · 间隔 ${r.headwayMin} 分</div>
                </div>
                <div style="text-align:right;flex-shrink:0;">
                  <div class="mono" style="font-size:11.5px;font-weight:700;color:${r.operating ? '#38BDF8' : '#94A3B8'};">
                    ${r.operating ? (r.nextMin === 0 ? '即将进站' : `${r.nextMin} 分钟`) : r.statusZh}
                  </div>
                  ${r.operating && r.secondMin !== null ? `<div class="muted mono" style="font-size:9.5px;">下下班 ${r.secondMin} 分</div>` : ''}
                </div>
              </button>
            `,
              )
              .join('')}
          </div>
          <div style="margin-top:8px;display:flex;justify-content:flex-end;">
            <button class="icon-btn" id="btn-open-metro-fids">在枢纽大屏查看完整时刻表</button>
          </div>
        </div>
      `;

      this.inspectorContainerEl.querySelectorAll<HTMLElement>('[data-st-metro-line]').forEach((el) => {
        el.addEventListener('click', () => {
          if (el.dataset.stMetroLine) this.actions.onSelectMetroLine(el.dataset.stMetroLine);
        });
      });
      this.inspectorContainerEl.querySelector('#btn-open-metro-fids')?.addEventListener('click', () => {
        this.openHubBoardFiltered('metro', st.stationKey);
      });
    } else if (selected.kind === 'bus_station') {
      const hub = selected.hub;
      const simMin = getShanghaiMinutesOfDay(state.simNowDate);
      const sig = `bus_st:${hub.id}:${simMin}:${state.isPaused}`;
      if (sig === this.lastInspectorSignature) return;
      this.lastInspectorSignature = sig;

      const rows = this.actions.onGetBusRows().filter((r) => r.hubId === hub.id);
      const opCount = rows.filter((r) => r.operating).length;
      const hhmm = `${String(Math.floor(simMin / 60)).padStart(2, '0')}:${String(simMin % 60).padStart(2, '0')}`;

      this.inspectorContainerEl.innerHTML = `
        <div class="card">
          <div class="card-header">
            <div class="card-title">
              <span style="display:inline-block;width:10px;height:10px;border-radius:3px;background:${hub.color};"></span>
              <span>🚌 ${hub.name}</span>
            </div>
            <button class="icon-btn" id="btn-close-insp">✕</button>
          </div>
          <div class="muted" style="font-size:11px;">上海时间 ${hhmm} · 共 ${rows.length} 条线路（${opCount} 条运营中）· 点击发车并开启路网</div>
          <div class="station-timetable-list">
            ${rows
              .map(
                (r) => `
              <button class="station-tt-row" data-st-bus-route="${r.id}">
                <div style="min-width:0;">
                  <div style="font-size:11.5px;font-weight:700;display:flex;align-items:center;gap:5px;">
                    <span style="display:inline-block;width:7px;height:7px;border-radius:50%;background:${r.color};flex-shrink:0;"></span>
                    <span>${r.routeNo}</span>
                    <span class="muted" style="font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">往 ${r.terminus}</span>
                  </div>
                  <div class="muted" style="font-size:10px;margin-top:2px;">${r.bayLabel} · 首${r.firstTrain} 末${r.lastTrain} · 间隔${r.headwayMin}分 · ${r.fare}</div>
                </div>
                <span class="fids-status ${r.statusTone}" style="flex-shrink:0;">${r.statusZh}</span>
              </button>
            `,
              )
              .join('')}
          </div>
          <div style="margin-top:8px;display:flex;justify-content:flex-end;">
            <button class="icon-btn" id="btn-open-bus-fids">在枢纽大屏查看完整时刻表</button>
          </div>
        </div>
      `;

      this.inspectorContainerEl.querySelectorAll<HTMLElement>('[data-st-bus-route]').forEach((el) => {
        el.addEventListener('click', () => {
          if (el.dataset.stBusRoute) this.actions.onSelectBusRoute(el.dataset.stBusRoute);
        });
      });
      this.inspectorContainerEl.querySelector('#btn-open-bus-fids')?.addEventListener('click', () => {
        this.openHubBoardFiltered('bus', hub.id);
      });
    } else {
      const egg = selected.egg;
      const sig = `egg:${egg.id}`;
      if (sig === this.lastInspectorSignature) return;
      this.lastInspectorSignature = sig;

      this.inspectorContainerEl.innerHTML = `
        <div class="card">
          <div class="card-header">
            <div class="card-title">✨ 彩蛋发现 · ${egg.title}</div>
            <button class="icon-btn" id="btn-close-insp">✕</button>
          </div>
          <div style="font-size:11px;color:#fbbf24;margin-bottom:6px;">${egg.subtitle}</div>
          <div style="font-size:12px;line-height:1.5;color:#cbd5e1;">${egg.description}</div>
        </div>
      `;
    }

    this.inspectorContainerEl.querySelector('#btn-close-insp')?.addEventListener('click', () => {
      this.actions.onCloseInspector();
    });
  }
}
