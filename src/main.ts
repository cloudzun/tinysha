import './style.css';
import { AirfieldSoundscape } from './audio/soundscape';
import { getBusBoardRows } from './data/busSchedule';
import {
  fetchAohTimetable,
  getHsrBoardRows,
  getShanghaiMinutesOfDay,
  type AohTrainLite,
} from './data/hsrTrains';
import { LiveSourceManager, loadDataSourceConfig } from './data/liveSources';
import {
  applyWeatherOverride,
  fetchZsssMetar,
  weatherLabelZh,
  type MetarData,
  type RunwayFlow,
  type WeatherOverride,
} from './data/metar';
import { getMetroStationBoard } from './data/metroSchedule';
import type { AircraftState } from './data/provider';
import type { FidsFlightRow } from './data/schedule';
import {
  findTransfersForAircraft,
  findTransfersForHsr,
  type TransferSuggestion,
} from './data/transferHelper';
import { fetchTailLocation, type VariFlightLocation } from './data/variflight';
import { HongqiaoMinimapRenderer } from './render/minimap';
import type { ActiveTransferOverlay } from './render/pathOverlay';
import { HongqiaoRenderer, type PickedEntity } from './render/renderer';
import type { TimeOfDayMode } from './render/theme';
import { HongqiaoFlightSimulator } from './sim/flightSim';
import { GATES } from './sim/taxiGraph';
import { HongqiaoTransitSimulator } from './sim/transitSim';
import { CommandPalette, type SearchItem } from './ui/commandPalette';
import { TinyShaHud, type HubTelemetrySnapshot } from './ui/hud';
import { capturePhotoCard } from './ui/photoCard';
import {
  loadPreferences,
  readUrlState,
  savePreferences,
  writeUrlState,
} from './ui/preferences';
import type { FlightHourBucket, HsrHourBucket } from './ui/telemetryPanel';
import {
  ARP_LAT,
  ARP_LON,
  BUS_HUBS,
  CAMERA_PRESETS,
  EASTER_EGGS,
  isOsmRoadsLoaded,
  loadOsmRoadsAsync,
  METRO_LINES,
  METRO_STATIONS,
} from './world/hongqiaoMap';

const canvas = document.getElementById('world-canvas') as HTMLCanvasElement;
const hudRoot = document.getElementById('hud-root') as HTMLElement;

const renderer = new HongqiaoRenderer(canvas);
const minimapRenderer = new HongqiaoMinimapRenderer();
const flightSim = new HongqiaoFlightSimulator('NORTH_36');
const transitSim = new HongqiaoTransitSimulator();
const soundscape = new AirfieldSoundscape();

// Load persisted preferences & URL hash overrides
const savedPrefs = loadPreferences();
const urlInit = readUrlState();
const validEggIds = new Set<string>(EASTER_EGGS.map((e) => e.id));

let rawMetar: MetarData | null = null;
let weatherOverride: WeatherOverride = 'LIVE';
let manualFlowOverride: RunwayFlow | null = null;
let timeMode: TimeOfDayMode = urlInit.timeMode ?? savedPrefs.timeMode ?? 'auto';
let simSpeed = urlInit.speed ?? 1;
let simClockMs = Date.now();
let isSimTimeCustom = false;
let isPaused = false;
let showMetro = urlInit.metro ?? savedPrefs.showMetro ?? true;
let showRoads = urlInit.roads ?? savedPrefs.showRoads ?? false;
let showTransfers = urlInit.transfers ?? savedPrefs.showTransfers ?? false;
let showLabels = urlInit.labels ?? savedPrefs.showLabels ?? true;
let showWeatherFx = savedPrefs.showWeatherFx ?? true;
let immersiveMode = false;
let activePreset = urlInit.preset ?? 'overview';
let simClockSec = 0;
let fidsCache: { key: string; rows: FidsFlightRow[] } | null = null;
let selectedEntityId: string | null = null;
let selectedType: PickedEntity['kind'] | null = null;
const discoveredEggs = new Set<string>(
  (savedPrefs.discoveredEggs ?? []).filter((id) => validEggIds.has(id)),
);
let activeTransfer: ActiveTransferOverlay | null = null;
let lastSyncShotBanner: { text: string; expiresAtMs: number } | null = null;
let lastTailGps: { aircraftId: string; loc: VariFlightLocation; distanceKm: number; onMap: boolean } | null = null;
let gpsLoadingId: string | null = null;
let hsrSnapshotDate = '';
let hsrTotalCount = transitSim.getHsrScheduleRecords().length;
let hsrScheduleMap = new Map<string, AohTrainLite>(
  transitSim.getHsrScheduleRecords().map((t) => [t.trainCode, t]),
);
let osmRoadsLoading = false;

// Apply initial URL camera state
if (urlInit.preset) {
  const preset = CAMERA_PRESETS.find((p) => p.id === urlInit.preset);
  if (preset) {
    renderer.setCameraTarget(preset.x, preset.y, preset.zoom, null);
  }
} else if (
  typeof urlInit.x === 'number' &&
  typeof urlInit.y === 'number'
) {
  activePreset = '';
  renderer.setCameraTarget(urlInit.x, urlInit.y, urlInit.zoom ?? renderer.camera.zoom, null);
}

function getEffectiveMetar(): MetarData | null {
  return applyWeatherOverride(rawMetar, weatherOverride);
}

function syncWeatherEffects(): void {
  const eff = getEffectiveMetar();
  if (!eff) return;
  flightSim.setWeatherCondition(eff.condition);
  soundscape.setWeather(eff.condition);
}

function persistPreferences(): void {
  savePreferences({
    timeMode,
    showMetro,
    showRoads,
    showTransfers,
    showLabels,
    showWeatherFx,
    discoveredEggs: Array.from(discoveredEggs),
  });
}

function syncUrlHash(): void {
  writeUrlState({
    preset: activePreset || undefined,
    x: activePreset ? undefined : renderer.camera.targetX,
    y: activePreset ? undefined : renderer.camera.targetY,
    zoom: activePreset ? undefined : renderer.camera.targetZoom,
    timeMin: isSimTimeCustom ? getShanghaiMinutesOfDay(getSimNowDate()) : undefined,
    speed: simSpeed,
    timeMode,
    metro: showMetro,
    roads: showRoads,
    transfers: showTransfers,
    labels: showLabels,
  });
}

async function ensureOsmRoadsLoaded(silent = false): Promise<void> {
  if (isOsmRoadsLoaded() || osmRoadsLoading) return;
  osmRoadsLoading = true;
  try {
    const firstLoaded = await loadOsmRoadsAsync();
    if (firstLoaded) {
      renderer.onOsmRoadsLoaded();
      transitSim.reloadRoadCorridors();
      if (!silent) {
        hud.showToast('🛣️ 已按需载入 1,318 条 OSM 虹桥高架与城市道路');
      }
    }
  } catch {
    if (!silent) {
      hud.showToast('⚠️ OSM 路网数据加载失败，已使用内置主干道');
    }
  } finally {
    osmRoadsLoading = false;
  }
}

function getSimNowDate(): Date {
  return new Date(simClockMs);
}

function parseClockHhmm(str: string | undefined): number | null {
  if (!str || !/^\d{2}:\d{2}/.test(str)) return null;
  const [h, m] = str.slice(0, 5).split(':').map(Number);
  return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : null;
}

let cachedTelemetry: HubTelemetrySnapshot | null = null;
let cachedFlightHist: { version: string; data: FlightHourBucket[] } | null = null;
let cachedHsrHist: { count: number; data: HsrHourBucket[] } | null = null;

function getFlightHistogramCached(): FlightHourBucket[] {
  const version = `${flightSim.getFidsDataVersion()}:${Math.floor(simClockMs / 3_600_000)}`;
  if (!cachedFlightHist || cachedFlightHist.version !== version) {
    cachedFlightHist = {
      version,
      data: flightSim.getHourlyFlightHistogram(getSimNowDate()),
    };
  }
  return cachedFlightHist.data;
}

function getHsrHistogramCached(): HsrHourBucket[] {
  if (!cachedHsrHist || cachedHsrHist.count !== hsrTotalCount) {
    cachedHsrHist = {
      count: hsrTotalCount,
      data: transitSim.getHourlyHsrHistogram(),
    };
  }
  return cachedHsrHist.data;
}

function computeHubTelemetry(aircraft: AircraftState[]): HubTelemetrySnapshot {
  const now = getSimNowDate();
  const nowMin = getShanghaiMinutesOfDay(now);
  const fids = visibleFidsRows(false, true);
  let hourlyFlights = 0;
  for (const r of fids) {
    const m = parseClockHhmm(r.estTimeStr || r.schedTimeStr);
    if (m === null) continue;
    let diff = Math.abs(m - nowMin);
    if (diff > 720) diff = 1440 - diff;
    if (diff <= 30) hourlyFlights++;
  }
  if (hourlyFlights === 0) {
    hourlyFlights = aircraft.length;
  }

  let taxiQueueCount = 0;
  const occupiedGateIds = new Set<string>();
  for (const ac of aircraft) {
    if (
      ac.phase === 'TAXI_OUT' ||
      ac.phase === 'TAXI_IN' ||
      ac.phase === 'HOLD_SHORT' ||
      ac.phase === 'PUSHBACK'
    ) {
      taxiQueueCount++;
    }
    if (ac.phase === 'PARKED') {
      occupiedGateIds.add(ac.gateId);
    }
  }

  let t2Total = 0;
  let t2Occupied = 0;
  let t1Total = 0;
  let t1Occupied = 0;
  let remoteTotal = 0;
  let remoteOccupied = 0;
  for (const g of GATES) {
    const occ = occupiedGateIds.has(g.id);
    if (g.isRemote || g.terminal === 'FBO') {
      remoteTotal++;
      if (occ) remoteOccupied++;
    } else if (g.terminal === 'T2') {
      t2Total++;
      if (occ) t2Occupied++;
    } else {
      t1Total++;
      if (occ) t1Occupied++;
    }
  }

  let hsrNextHourCount = 0;
  for (const rec of transitSim.getHsrScheduleRecords()) {
    const m = rec.aohDepartMin ?? rec.aohArriveMin;
    if (m === null) continue;
    let diff = m - nowMin;
    if (diff < -180) diff += 1440;
    if (diff >= -5 && diff <= 55) hsrNextHourCount++;
  }

  const trackStates: HubTelemetrySnapshot['trackStates'] = Array.from({ length: 16 }, () => 'IDLE');
  const trackTrainNos: string[] = Array.from({ length: 16 }, () => '');
  for (const tr of transitSim.hsrTrains) {
    if (tr.trackIndex >= 0 && tr.trackIndex < 16) {
      if (tr.status === 'BOARDING' || trackStates[tr.trackIndex] === 'IDLE') {
        trackStates[tr.trackIndex] = tr.status;
        trackTrainNos[tr.trackIndex] = tr.trainNo;
      }
    }
  }

  cachedTelemetry = {
    hourlyFlights,
    taxiQueueCount,
    hsrNextHourCount,
    activeTransitCount: transitSim.metroTrains.length + transitSim.hubBuses.length,
    t2Occupied,
    t2Total,
    t1Occupied,
    t1Total,
    remoteOccupied,
    remoteTotal,
    runwayFlow: flightSim.getRunwayFlow(),
    trackStates,
    trackTrainNos,
  };
  return cachedTelemetry;
}

function setSimClockMinutes(targetMin: number | null): void {
  if (targetMin === null) {
    isSimTimeCustom = false;
    isPaused = false;
    simClockMs = Date.now();
  } else {
    const now = new Date();
    const curMin = getShanghaiMinutesOfDay(now);
    const diffMin = targetMin - curMin;
    simClockMs = now.getTime() + diffMin * 60_000;
    isSimTimeCustom = true;
  }
  const effective = getSimNowDate();
  flightSim.reseedForTime(isSimTimeCustom || isPaused ? effective : null);
  transitSim.syncToSimTime(isSimTimeCustom || isPaused ? effective : null, true);
  fidsCache = null;
  cachedTelemetry = null;
  syncUrlHash();
}

// Apply initial URL sim clock if present
if (typeof urlInit.timeMin === 'number') {
  const now = new Date();
  const curMin = getShanghaiMinutesOfDay(now);
  simClockMs = now.getTime() + (urlInit.timeMin - curMin) * 60_000;
  isSimTimeCustom = true;
  const effective = getSimNowDate();
  flightSim.reseedForTime(effective);
  transitSim.syncToSimTime(effective, true);
}

void fetchAohTimetable().then((snap) => {
  const effective = isSimTimeCustom || isPaused ? getSimNowDate() : undefined;
  transitSim.applyHsrTimetable(snap.trains, effective);
  hsrSnapshotDate = snap.date;
  hsrTotalCount = snap.totalCount;
  hsrScheduleMap = new Map(snap.trains.map((t) => [t.trainCode, t]));
  cachedHsrHist = null;
});

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

const liveSources = new LiveSourceManager(loadDataSourceConfig(), (records, cached, date, isSample) => {
  flightSim.applyVariFlightFlights(records, getSimNowDate());
  selectedEntityId = null;
  selectedType = null;
  renderer.camera.followEntityId = null;
  fidsCache = null;
  cachedFlightHist = null;
  hud.showToast(
    isSample
      ? `📚 已载入 ${date} 教学样本快照（${records.length} 班 · ¥0 免Key）`
      : `✈️ 已同步 ${date} 飞常准虹桥实况（${records.length} 班${cached ? ' · 本地缓存' : ''}）`,
  );
});

function activeAircraftList(): AircraftState[] {
  return liveSources.isSimDriven() ? flightSim.getAircraft() : liveSources.getAircraft();
}

function resolveSelectedEntity(): PickedEntity | null {
  if (!selectedEntityId || !selectedType) return null;
  if (selectedType === 'aircraft') {
    const ac = activeAircraftList().find((a) => a.id === selectedEntityId);
    return ac ? { kind: 'aircraft', aircraft: ac } : null;
  }
  if (selectedType === 'hsr') {
    const tr = transitSim.hsrTrains.find((t) => t.id === selectedEntityId);
    return tr ? { kind: 'hsr', train: tr } : null;
  }
  if (selectedType === 'metro') {
    const m = transitSim.metroTrains.find((t) => t.id === selectedEntityId);
    return m ? { kind: 'metro', train: m } : null;
  }
  if (selectedType === 'bus') {
    const b = transitSim.hubBuses.find((bus) => bus.id === selectedEntityId);
    return b ? { kind: 'bus', bus: b } : null;
  }
  if (selectedType === 'metro_station') {
    const st = METRO_STATIONS.find((s) => s.id === selectedEntityId);
    return st ? { kind: 'metro_station', station: st } : null;
  }
  if (selectedType === 'bus_station') {
    const hub = BUS_HUBS.find((h) => h.id === selectedEntityId);
    return hub ? { kind: 'bus_station', hub } : null;
  }
  if (selectedType === 'egg') {
    const egg = EASTER_EGGS.find((e) => e.id === selectedEntityId);
    return egg ? { kind: 'egg', egg } : null;
  }
  return null;
}

function discoverEgg(eggId: string, label: string): void {
  if (!discoveredEggs.has(eggId)) {
    discoveredEggs.add(eggId);
    persistPreferences();
    soundscape.playChime();
    hud.showToast(`✨ 解锁虹桥彩蛋 (${discoveredEggs.size}/${EASTER_EGGS.length})：${label}`);
  }
}

function focusAircraft(ac: AircraftState): void {
  selectedEntityId = ac.id;
  selectedType = 'aircraft';
  renderer.setCameraTarget(ac.x, ac.y, Math.max(renderer.camera.zoom, 0.78), ac.id);
  if (ac.isC919Special) discoverEgg('c919-hero', '国产大飞机 C919 专属航班');
  if (ac.terminal === 'FBO') discoverEgg('fbo-base', '虹桥公务机基地 FBO');
}

function focusHsrByCode(trainCode: string): void {
  const train = transitSim.dispatchHsrTrain(trainCode);
  if (train) {
    selectedEntityId = train.id;
    selectedType = 'hsr';
    renderer.setCameraTarget(train.x, train.y, Math.max(renderer.camera.zoom, 0.72), train.id);
    hud.showToast(`🚄 已定位 ${train.trainNo} 次（${train.platform} · ${train.carCount}编组）`);
  } else {
    hud.showToast(`暂未调度到车次 ${trainCode}`);
  }
}

function focusMetroLine(lineId: string): void {
  showMetro = true;
  persistPreferences();
  const train = transitSim.focusMetroLine(lineId);
  if (train) {
    selectedEntityId = train.id;
    selectedType = 'metro';
    renderer.setCameraTarget(train.x, train.y, Math.max(renderer.camera.zoom, 0.62), train.id);
    if (lineId === 'airport-link') {
      discoverEgg('airport-link', '上海机场联络线');
    }
    hud.showToast(`🚇 已开启地下透视并追踪 ${train.lineName}`);
  } else {
    hud.showToast(`当前线路暂无在线列车`);
  }
}

function focusBusRoute(routeId: string): void {
  showRoads = true;
  persistPreferences();
  void ensureOsmRoadsLoaded(true);
  const bus = transitSim.focusBusRoute(routeId);
  if (bus) {
    selectedEntityId = bus.id;
    selectedType = 'bus';
    renderer.setCameraTarget(bus.x, bus.y, Math.max(renderer.camera.zoom, 0.78), bus.id);
    hud.showToast(`🚌 已开启路网并定位 ${bus.routeNo}（${bus.hubName}）`);
  } else {
    hud.showToast(`当前时段该线路暂无在线班车`);
  }
}

function focusFidsRow(row: FidsFlightRow): void {
  if (!liveSources.isSimDriven()) {
    const match = activeAircraftList().find((a) => a.flightNumber === row.flightNumber);
    if (match) {
      focusAircraft(match);
    } else {
      hud.showToast(`当前实时数据源未包含 ${row.flightNumber}`);
    }
    return;
  }
  const ac = flightSim.dispatchScheduledFlight(row.scheduleId);
  if (ac) {
    focusAircraft(ac);
  } else {
    hud.showToast(`机位繁忙，${row.flightNumber} 正在排队等待放行`);
  }
}

function handleHighlightTransfer(tf: TransferSuggestion | null): void {
  if (!tf) {
    activeTransfer = null;
    hud.showToast('已清除空铁换乘路线模拟');
    return;
  }
  if (activeTransfer?.id === tf.id) {
    activeTransfer = null;
    hud.showToast('已关闭当前换乘路线模拟');
    return;
  }
  activeTransfer = {
    id: tf.id,
    title: `${tf.code} · ${tf.title}`,
    routeSummary: tf.routeSummary,
    walkMin: tf.walkMin,
    riskLevel: tf.riskLevel,
    riskLabel: tf.riskLabel,
    color: tf.color,
    points: tf.corridorPoints,
  };
  if (tf.corridorPoints.length >= 2) {
    const mid = tf.corridorPoints[Math.floor(tf.corridorPoints.length / 2)];
    activePreset = '';
    renderer.setCameraTarget(mid.x, mid.y, Math.max(renderer.camera.zoom, 0.56), null);
  }
  hud.showToast(
    `🚶 换乘路线模拟：${tf.routeSummary}（步行约${tf.walkMin}分 · ${tf.riskLabel}）`,
  );
}

function handleCapturePhoto(): void {
  const eff = getEffectiveMetar();
  const simTimeStr = `${getSimNowDate().toLocaleTimeString('zh-CN', {
    timeZone: 'Asia/Shanghai',
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })} CST`;
  const flowLabel =
    flightSim.getRunwayFlow() === 'NORTH_36'
      ? flightSim.isSingleRunwayMode()
        ? '36L 单跑道混合起降'
        : '向北运行 · 36L起 / 36R落'
      : flightSim.isSingleRunwayMode()
        ? '18R 单跑道混合起降'
        : '向南运行 · 18R起 / 18L落';
  const metarText = eff
    ? `${eff.temp}°C · ${weatherLabelZh(eff.condition)} · 风${String(eff.wdir).padStart(3, '0')}° ${eff.wspdMps}m/s · Q${eff.altimHpa}`
    : 'ZSSS 虹桥实时气象';

  let headline: string | undefined;
  let subline: string | undefined;
  const sel = resolveSelectedEntity();
  if (lastSyncShotBanner && Date.now() < lastSyncShotBanner.expiresAtMs) {
    headline = lastSyncShotBanner.text;
    subline = '虹桥空铁联运经典瞬间';
  } else if (sel?.kind === 'aircraft') {
    headline = `${sel.aircraft.flightNumber} · ${sel.aircraft.model} (${sel.aircraft.registration})`;
    subline = `${sel.aircraft.originCity} → ${sel.aircraft.destCity} · ${sel.aircraft.terminal}-${sel.aircraft.gateId}`;
  } else if (sel?.kind === 'hsr') {
    headline = `${sel.train.trainNo} 次 · ${sel.train.emuModel} (${sel.train.carCount}编组)`;
    subline = `${sel.train.route} · ${sel.train.platform}`;
  } else if (activeTransfer) {
    headline = `空铁换乘路线 · ${activeTransfer.title}`;
    subline = `${activeTransfer.routeSummary} · 步行约 ${activeTransfer.walkMin} 分`;
  }

  const ok = capturePhotoCard(canvas, {
    simTimeStr,
    metarText,
    runwayFlowLabel: flowLabel,
    headline,
    subline,
  });
  hud.showToast(ok ? '📷 虹桥拍机纪念卡 PNG 已保存下载' : '⚠️ 导出纪念卡失败，请重试');
}

function buildSearchItems(): SearchItem[] {
  const items: SearchItem[] = [];
  const seenFlights = new Set<string>();

  // 1. Active & Scheduled Flights
  for (const ac of activeAircraftList()) {
    seenFlights.add(ac.flightNumber);
    items.push({
      id: `ac-${ac.id}`,
      kind: 'flight',
      badge: ac.flightNumber,
      badgeColor: ac.isC919Special ? '#F59E0B' : '#38BDF8',
      title: `${ac.flightNumber} · ${ac.originCity} → ${ac.destCity}`,
      subtitle: `${ac.model} (${ac.registration}) · ${ac.terminal}-${ac.gateId} · 在场运行中`,
      keywords: `${ac.flightNumber} ${ac.registration} ${ac.model} ${ac.originCity} ${ac.destCity} ${ac.originIata} ${ac.destIata} ${ac.terminal} ${ac.gateId} ${ac.airline.nameZh}`,
      onSelect: () => focusAircraft(ac),
    });
  }

  for (const row of visibleFidsRows(false, true)) {
    if (seenFlights.has(row.flightNumber)) continue;
    items.push({
      id: `fids-${row.scheduleId}`,
      kind: 'flight',
      badge: row.flightNumber,
      badgeColor: row.direction === 'DEP' ? '#0EA5E9' : '#10B981',
      title: `${row.flightNumber} · ${row.direction === 'DEP' ? `虹桥 → ${row.counterpartCity}` : `${row.counterpartCity} → 虹桥`}`,
      subtitle: `${row.model} · ${row.terminal}-${row.boardGate || row.gateId} · ${row.estTimeStr || row.schedTimeStr} · ${row.statusZh}`,
      keywords: `${row.flightNumber} ${row.registration} ${row.model} ${row.counterpartCity} ${row.counterpartIata} ${row.terminal} ${row.gateId} ${row.boardGate ?? ''} ${row.specialLabel ?? ''}`,
      onSelect: () => focusFidsRow(row),
    });
  }

  // 2. HSR Trains (620 catalog)
  for (const rec of transitSim.getHsrScheduleRecords()) {
    items.push({
      id: `hsr-${rec.trainCode}`,
      kind: 'hsr',
      badge: rec.trainCode,
      badgeColor: '#EF4444',
      title: `${rec.trainCode} · ${rec.startStation} → ${rec.endStation}`,
      subtitle: `${rec.emuModel} (${rec.carCount}编) · ${rec.track}股道 · 检票口 ${rec.gate}`,
      keywords: `${rec.trainCode} ${rec.startStation} ${rec.endStation} ${rec.emuModel} ${rec.emuNos.join(' ')} ${rec.gate} ${rec.track}股道 ${rec.prevStation ?? ''} ${rec.nextStation ?? ''}`,
      onSelect: () => focusHsrByCode(rec.trainCode),
    });
  }

  // 3. Metro Lines & Stations
  for (const line of METRO_LINES) {
    items.push({
      id: `metro-line-${line.id}`,
      kind: 'metro',
      badge: line.name,
      badgeColor: line.color,
      title: `${line.name} · 追踪在线列车`,
      subtitle: line.isAirportLink ? '4节市域C型动车 · 40分钟直达浦东机场' : '上海地铁 · 地下 X 光透视追踪',
      keywords: `${line.name} ${line.id} 地铁 市域 轨道 浦东`,
      onSelect: () => focusMetroLine(line.id),
    });
  }
  for (const st of METRO_STATIONS) {
    const badgeLabels = st.lineBadges.map((b) => b.label).join(' / ');
    items.push({
      id: `metro-st-${st.id}`,
      kind: 'metro_station',
      badge: st.shortLabel,
      badgeColor: st.lineBadges[0]?.color ?? '#10B981',
      title: `${st.name}（地铁/市域站）`,
      subtitle: `换乘线路：${st.linesSummary} · 打开实时站台时刻表`,
      keywords: `${st.name} ${st.shortLabel} ${st.linesSummary} ${badgeLabels} 地铁站`,
      onSelect: () => {
        selectedEntityId = st.id;
        selectedType = 'metro_station';
        renderer.setCameraTarget(st.markerPos.x, st.markerPos.y, Math.max(renderer.camera.zoom, 0.56), null);
        if (st.linesSummary.includes('市域') || st.linesSummary.includes('机场')) {
          discoverEgg('airport-link', '上海机场联络线');
        }
      },
    });
  }

  // 4. Bus Hubs & Routes
  for (const hub of BUS_HUBS) {
    items.push({
      id: `bus-hub-${hub.id}`,
      kind: 'bus_station',
      badge: hub.shortLabel,
      badgeColor: '#0EA5E9',
      title: `${hub.name}（公交场站）`,
      subtitle: '点击打开公交专线实时发车时刻表',
      keywords: `${hub.name} ${hub.shortLabel} 公交 枢纽 交通中心`,
      onSelect: () => {
        selectedEntityId = hub.id;
        selectedType = 'bus_station';
        renderer.setCameraTarget(hub.markerPos.x, hub.markerPos.y, Math.max(renderer.camera.zoom, 0.56), null);
      },
    });
  }
  for (const row of getBusBoardRows(getSimNowDate())) {
    items.push({
      id: `bus-rt-${row.id}`,
      kind: 'bus',
      badge: row.routeNo,
      badgeColor: row.color,
      title: `${row.routeNo} · 往 ${row.terminus}`,
      subtitle: `${row.hubName} (${row.bayLabel}) · ${row.fare} · ${row.statusZh}`,
      keywords: `${row.routeNo} ${row.terminus} ${row.hubName} ${row.keyStops} 公交`,
      onSelect: () => focusBusRoute(row.id),
    });
  }

  // 5. Easter Eggs & Camera Presets
  for (const egg of EASTER_EGGS) {
    items.push({
      id: `egg-${egg.id}`,
      kind: 'egg',
      badge: '彩蛋',
      badgeColor: '#F59E0B',
      title: egg.title,
      subtitle: egg.subtitle,
      keywords: `${egg.title} ${egg.subtitle} ${egg.description} 彩蛋 地标 四叶草`,
      onSelect: () => {
        selectedEntityId = egg.id;
        selectedType = 'egg';
        renderer.setCameraTarget(egg.pos.x, egg.pos.y, egg.id === 'necc-clover' ? 0.52 : 1.0, null);
        discoverEgg(egg.id, egg.title);
      },
    });
  }
  for (const preset of CAMERA_PRESETS) {
    items.push({
      id: `preset-${preset.id}`,
      kind: 'preset',
      badge: '视角',
      badgeColor: '#6366F1',
      title: `飞镜至「${preset.label}」视角`,
      subtitle: `快速切换虹桥枢纽预设观察机位`,
      keywords: `${preset.label} ${preset.id} 视角 机位 镜头`,
      onSelect: () => {
        activePreset = preset.id;
        renderer.setCameraTarget(preset.x, preset.y, preset.zoom, null);
        syncUrlHash();
      },
    });
  }

  return items;
}

const commandPalette = new CommandPalette(document.body, buildSearchItems);

const hud = new TinyShaHud(
  hudRoot,
  {
    onPreset: (presetId) => {
      const preset = CAMERA_PRESETS.find((p) => p.id === presetId);
      if (!preset) return;
      activePreset = presetId;
      renderer.setCameraTarget(preset.x, preset.y, preset.zoom, null);
      if (presetId === 'fbo') discoverEgg('fbo-base', '虹桥公务机基地 FBO');
      syncUrlHash();
    },
    onTimeMode: (mode) => {
      timeMode = mode;
      persistPreferences();
      syncUrlHash();
    },
    onSpeed: (spd) => {
      simSpeed = spd;
      if (isPaused) isPaused = false;
      syncUrlHash();
    },
    onSetSimMinutes: (minutes) => {
      setSimClockMinutes(minutes);
      if (minutes === null) {
        hud.showToast('⏱ 已同步上海实时北京时间');
      } else {
        const hh = String(Math.floor(minutes / 60)).padStart(2, '0');
        const mm = String(minutes % 60).padStart(2, '0');
        hud.showToast(`⏱ 仿真时钟切换至 ${hh}:${mm} CST`);
      }
    },
    onTogglePause: () => {
      isPaused = !isPaused;
      hud.showToast(isPaused ? '⏸ 仿真已暂停（按 Space 继续）' : '▶ 仿真已恢复运行');
    },
    onToggleMetro: () => {
      showMetro = !showMetro;
      persistPreferences();
      syncUrlHash();
    },
    onToggleRoads: () => {
      showRoads = !showRoads;
      persistPreferences();
      syncUrlHash();
      if (showRoads) {
        void ensureOsmRoadsLoaded(false);
        hud.showToast('🛣️ 已显示城市公路、高架与枢纽公交图层');
      } else {
        hud.showToast('已隐藏城市公路路网图层');
      }
    },
    onToggleTransfers: () => {
      showTransfers = !showTransfers;
      persistPreferences();
      syncUrlHash();
      hud.showToast(showTransfers ? '🚶 已开启空铁轨换乘通廊指示' : '已隐藏换乘通廊');
    },
    onToggleLabels: () => {
      showLabels = !showLabels;
      persistPreferences();
      syncUrlHash();
    },
    onToggleWeather: () => {
      showWeatherFx = !showWeatherFx;
      persistPreferences();
    },
    onToggleSound: () => {
      const on = soundscape.toggle();
      if (on) {
        const eff = getEffectiveMetar();
        if (eff) soundscape.setWeather(eff.condition);
        soundscape.playChime();
      }
    },
    onToggleImmersive: () => {
      immersiveMode = !immersiveMode;
    },
    onOpenSearch: () => {
      commandPalette.toggle();
    },
    onCapturePhoto: () => {
      handleCapturePhoto();
    },
    onWeatherOverride: (override) => {
      weatherOverride = override;
      syncWeatherEffects();
      hud.showToast(
        override === 'LIVE'
          ? '🌦 已恢复 ZSSS 实时 METAR 气象'
          : `🧪 天气沙盒切换至：${weatherLabelZh(override)}`,
      );
    },
    onToggleManualAtc: () => {
      const next = !flightSim.isManualAtcMode();
      flightSim.setManualAtcMode(next);
      hud.showToast(
        next
          ? '🎛 已开启 Mini ATC 手动起飞放行模式（请在调度台或详情卡核准放行）'
          : '已恢复塔台自动起飞放行',
      );
    },
    onToggleSingleRunway: () => {
      const next = !flightSim.isSingleRunwayMode();
      flightSim.setSingleRunwayMode(next);
      hud.showToast(
        next
          ? '🚧 已开启单跑道混合起降演练（东跑道关闭，西跑道统一起降）'
          : '✈️ 已恢复双跑道独立平行运行',
      );
    },
    onGrantTakeoffClearance: (aircraftId) => {
      const ok = flightSim.grantTakeoffClearance(aircraftId);
      if (ok) {
        soundscape.playChime(0.75);
        hud.showToast('✅ 已核准起飞放行，航班正在进入跑道对正');
      } else {
        hud.showToast('当前跑道净空未就绪，暂无法立即放行');
      }
    },
    onTriggerGoAround: (aircraftId) => {
      const ok = flightSim.triggerGoAround(aircraftId);
      if (ok) {
        hud.showToast('🔄 已指令该进近航班复飞拉起（GO-AROUND）');
      }
    },
    onExpeditePushback: (aircraftId) => {
      const ok = flightSim.expeditePushback(aircraftId);
      if (ok) {
        hud.showToast('🚜 已指令地勤加速过站并提前顶推');
      }
    },
    onHighlightTransfer: (suggestion) => {
      handleHighlightTransfer(suggestion);
    },
    onGetGroundServices: (aircraftId) => transitSim.getActiveServicesForAircraft(aircraftId),
    onMinimapJump: (wx, wy) => {
      activePreset = '';
      renderer.camera.followEntityId = null;
      renderer.setCameraTarget(wx, wy, Math.max(renderer.camera.zoom, 0.42), null);
      syncUrlHash();
    },
    onToggleFlow: () => {
      const next: RunwayFlow = flightSim.getRunwayFlow() === 'NORTH_36' ? 'SOUTH_18' : 'NORTH_36';
      manualFlowOverride = next;
      flightSim.setRunwayFlow(next);
    },
    onSelectTarget: (targetId) => {
      const ac = activeAircraftList().find((a) => a.id === targetId);
      if (ac) {
        focusAircraft(ac);
        return;
      }
      const tr = transitSim.hsrTrains.find((t) => t.id === targetId);
      if (tr) {
        selectedEntityId = tr.id;
        selectedType = 'hsr';
        renderer.setCameraTarget(tr.x, tr.y, Math.max(renderer.camera.zoom, 0.72), tr.id);
        return;
      }
      const mt = transitSim.metroTrains.find((m) => m.id === targetId);
      if (mt) {
        showMetro = true;
        selectedEntityId = mt.id;
        selectedType = 'metro';
        renderer.setCameraTarget(mt.x, mt.y, Math.max(renderer.camera.zoom, 0.62), mt.id);
        return;
      }
      const bs = transitSim.hubBuses.find((b) => b.id === targetId);
      if (bs) {
        showRoads = true;
        void ensureOsmRoadsLoaded(true);
        selectedEntityId = bs.id;
        selectedType = 'bus';
        renderer.setCameraTarget(bs.x, bs.y, Math.max(renderer.camera.zoom, 0.78), bs.id);
      }
    },
    onSelectFidsFlight: (row) => focusFidsRow(row),
    onFidsOpen: () => visibleFidsRows(true),
    onSelectHsrTrain: (trainCode) => focusHsrByCode(trainCode),
    onSelectMetroLine: (lineId) => focusMetroLine(lineId),
    onSelectBusRoute: (routeId) => focusBusRoute(routeId),
    onGetHsrRows: () => getHsrBoardRows(transitSim.getHsrScheduleRecords(), getSimNowDate()),
    onGetHsrScheduleMap: () => hsrScheduleMap,
    onGetMetroRows: () => getMetroStationBoard(getSimNowDate()),
    onGetBusRows: () => getBusBoardRows(getSimNowDate()),
    onGetTransfersForHsr: (train) =>
      findTransfersForHsr(
        train,
        visibleFidsRows(false, true),
        getMetroStationBoard(getSimNowDate()),
        getSimNowDate(),
      ),
    onGetTransfersForAircraft: (ac) =>
      findTransfersForAircraft(
        ac,
        transitSim.getHsrScheduleRecords(),
        getMetroStationBoard(getSimNowDate()),
        getSimNowDate(),
      ),
    onToggleFollow: (entityId) => {
      if (renderer.camera.followEntityId === entityId) {
        renderer.camera.followEntityId = null;
      } else {
        renderer.camera.followEntityId = entityId;
      }
    },
    onCloseInspector: () => {
      selectedEntityId = null;
      selectedType = null;
      renderer.camera.followEntityId = null;
    },
    onFocusEgg: (eggId) => {
      const egg = EASTER_EGGS.find((e) => e.id === eggId);
      if (!egg) return;
      if (egg.id === 'c919-hero') {
        const c919 = activeAircraftList().find((a) => a.isC919Special);
        if (c919) {
          focusAircraft(c919);
          return;
        }
      }
      selectedEntityId = egg.id;
      selectedType = 'egg';
      renderer.setCameraTarget(
        egg.pos.x,
        egg.pos.y,
        egg.id === 'necc-clover' ? 0.52 : 1.05,
        null,
      );
      discoverEgg(egg.id, egg.title);
    },
    onUpdateDataSource: (next) => {
      const prevMode = liveSources.getConfig().mode;
      liveSources.updateConfig(next);
      selectedEntityId = null;
      selectedType = null;
      renderer.camera.followEntityId = null;
      const mode = liveSources.getConfig().mode;
      if (mode === 'sim') {
        if (prevMode === 'variflight') flightSim.clearVariFlightFlights();
        hud.showToast('已切换为本地仿真模式（纯离线班表）');
      } else if (mode === 'variflight') {
        hud.showToast('正在同步飞常准今日虹桥实况...');
      } else if (mode === 'readsb_demo') {
        hud.showToast('已载入示例 ADS-B 快照（ReadsbJsonAdapter）');
      } else if (mode === 'readsb') {
        hud.showToast('正在连接本地 RTL-SDR readsb 接口...');
      } else {
        hud.showToast('已切换到 Flightradar24 实时数据源');
      }
    },
    onRefreshVariFlight: () => {
      const ok = window.confirm(
        '将调用飞常准 14 条核心干线接口同步今日最新虹桥班次，预计消耗约 ¥7.00（700 积分）。确认同步吗？',
      );
      if (ok) {
        void liveSources.refreshVariFlight(true);
      }
    },
    onQueryTailGps: async (ac) => {
      if (!ac.rawAnum || gpsLoadingId === ac.id) return;
      gpsLoadingId = ac.id;
      try {
        const loc = await fetchTailLocation(ac.rawAnum, liveSources.getConfig().variflightKey);
        const distanceKm = haversineKm(ARP_LAT, ARP_LON, loc.lat, loc.lng);
        const onMap = flightSim.pinAircraftToRealGps(ac.id, loc);
        lastTailGps = { aircraftId: ac.id, loc, distanceKm, onMap };
        if (onMap) {
          renderer.setCameraTarget(ac.x, ac.y, Math.max(renderer.camera.zoom, 0.85), ac.id);
          hud.showToast(`📡 ${ac.registration} 已按实时 ADS-B 坐标定位在虹桥机场内`);
        } else {
          hud.showToast(
            `📡 ${ac.registration} 当前距虹桥 ${distanceKm.toFixed(1)} km (${loc.dep}→${loc.arr})`,
          );
        }
      } catch (err) {
        hud.showToast(err instanceof Error ? err.message : '实时 GPS 查询失败');
      } finally {
        gpsLoadingId = null;
      }
    },
  },
  {
    metar: getEffectiveMetar(),
    weatherOverride,
    runwayFlow: flightSim.getRunwayFlow(),
    timeMode,
    simSpeed,
    simNowDate: getSimNowDate(),
    isSimTimeCustom,
    isPaused,
    showMetro,
    showRoads,
    showTransfers,
    showLabels,
    showWeatherFx,
    soundEnabled: false,
    immersiveMode,
    activePreset,
    discoveredEggs,
    selected: null,
    followEntityId: null,
    dispatchLogs: flightSim.getDispatchLogs(),
    aircraftCount: activeAircraftList().length,
    hsrCount: transitSim.hsrTrains.length,
    metroCount: transitSim.metroTrains.length,
    busCount: transitSim.hubBuses.length,
    hsrSnapshotDate,
    hsrTotalCount,
    fidsRows: [],
    hasVariFlightSchedule: flightSim.hasVariFlightSchedule(),
    lastTailGps,
    gpsLoadingId,
    dataSourceConfig: liveSources.getConfig(),
    dataSourceStatus: liveSources.getStatus(),
    telemetry: computeHubTelemetry(activeAircraftList()),
    manualAtcMode: flightSim.isManualAtcMode(),
    singleRunwayMode: flightSim.isSingleRunwayMode(),
    awaitingClearanceFlights: [],
    activeTransferId: null,
    flightHistogram: getFlightHistogramCached(),
    hsrHistogram: getHsrHistogramCached(),
  },
);

if (showRoads) {
  void ensureOsmRoadsLoaded(true);
}

// Spatialized Web Audio callbacks
flightSim.setCallbacks({
  onTakeoff: (ac) => {
    const gain = soundscape.computeSpatialGain(
      ac.x,
      ac.y,
      renderer.camera.x,
      renderer.camera.y,
      renderer.camera.zoom,
    );
    if (gain > 0) soundscape.playTakeoffWhoosh(gain);
  },
  onTouchdown: (ac) => {
    const gain = soundscape.computeSpatialGain(
      ac.x,
      ac.y,
      renderer.camera.x,
      renderer.camera.y,
      renderer.camera.zoom,
    );
    if (gain > 0) soundscape.playTouchdown(gain);
  },
  onGoAround: (ac) => {
    const gain = soundscape.computeSpatialGain(
      ac.x,
      ac.y,
      renderer.camera.x,
      renderer.camera.y,
      renderer.camera.zoom,
    );
    if (gain > 0) soundscape.playGoAround(gain);
    hud.showToast(`⚠️ ${ac.flightNumber} 执行复飞（GO-AROUND）正在拉起爬升`);
  },
});

transitSim.setCallbacks({
  onHsrDepart: (train) => {
    const gain = soundscape.computeSpatialGain(
      train.x,
      train.y,
      renderer.camera.x,
      renderer.camera.y,
      renderer.camera.zoom,
    );
    if (gain > 0) soundscape.playHsrDepart(gain);
  },
});

// Pan, Click & Multi-Touch Pinch-to-Zoom Canvas Interactions
const activePointers = new Map<number, { x: number; y: number }>();
let isDragging = false;
let dragStartX = 0;
let dragStartY = 0;
let dragMoved = false;
let wasPinching = false;
let lastPinchDist = 0;
let lastPinchMidX = 0;
let lastPinchMidY = 0;

function getPinchGeometry(): { dist: number; midX: number; midY: number } | null {
  if (activePointers.size < 2) return null;
  const iter = activePointers.values();
  const a = iter.next().value;
  const b = iter.next().value;
  if (!a || !b) return null;
  return {
    dist: Math.max(10, Math.hypot(b.x - a.x, b.y - a.y)),
    midX: (a.x + b.x) * 0.5,
    midY: (a.y + b.y) * 0.5,
  };
}

canvas.addEventListener('pointerdown', (e) => {
  activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  canvas.setPointerCapture(e.pointerId);

  if (activePointers.size === 1) {
    isDragging = true;
    dragMoved = false;
    wasPinching = false;
    dragStartX = e.clientX;
    dragStartY = e.clientY;
  } else if (activePointers.size === 2) {
    isDragging = false;
    dragMoved = true;
    wasPinching = true;
    const pinch = getPinchGeometry();
    if (pinch) {
      lastPinchDist = pinch.dist;
      lastPinchMidX = pinch.midX;
      lastPinchMidY = pinch.midY;
    }
  }
});

canvas.addEventListener('pointermove', (e) => {
  if (activePointers.has(e.pointerId)) {
    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  }

  // Two-finger pinch zoom & pan on touch devices
  if (activePointers.size >= 2) {
    const pinch = getPinchGeometry();
    if (pinch && lastPinchDist > 0) {
      const rect = canvas.getBoundingClientRect();
      const dx = pinch.midX - lastPinchMidX;
      const dy = pinch.midY - lastPinchMidY;
      if (Math.abs(dx) > 0.2 || Math.abs(dy) > 0.2) {
        activePreset = '';
        renderer.panByScreenDelta(dx, dy);
      }
      const ratio = pinch.dist / lastPinchDist;
      if (Number.isFinite(ratio) && ratio > 0.5 && ratio < 2.0 && Math.abs(ratio - 1) > 0.004) {
        activePreset = '';
        renderer.zoomAtScreenPos(ratio, pinch.midX - rect.left, pinch.midY - rect.top);
      }
      lastPinchDist = pinch.dist;
      lastPinchMidX = pinch.midX;
      lastPinchMidY = pinch.midY;
    }
    return;
  }

  if (!isDragging) {
    const rect = canvas.getBoundingClientRect();
    canvas.style.cursor = renderer.isHoveringInteractiveStation(
      e.clientX - rect.left,
      e.clientY - rect.top,
    )
      ? 'pointer'
      : 'grab';
    return;
  }
  const dx = e.clientX - dragStartX;
  const dy = e.clientY - dragStartY;
  if (Math.hypot(dx, dy) > 4) dragMoved = true;
  if (dragMoved) {
    activePreset = '';
    renderer.panByScreenDelta(dx, dy);
    dragStartX = e.clientX;
    dragStartY = e.clientY;
  }
});

function handlePointerEnd(e: PointerEvent): void {
  activePointers.delete(e.pointerId);
  try {
    canvas.releasePointerCapture(e.pointerId);
  } catch {
    // ignore if pointer capture already released
  }

  if (activePointers.size === 1) {
    // Transition cleanly from 2-finger pinch back to 1-finger drag
    const remaining = activePointers.values().next().value;
    if (remaining) {
      isDragging = true;
      dragMoved = true;
      dragStartX = remaining.x;
      dragStartY = remaining.y;
    }
    lastPinchDist = 0;
    return;
  }

  if (activePointers.size === 0) {
    const shouldPick = isDragging && !dragMoved && !wasPinching && e.type === 'pointerup';
    isDragging = false;
    lastPinchDist = 0;
    if (dragMoved || wasPinching) {
      syncUrlHash();
    }
    wasPinching = false;

    if (shouldPick) {
      const rect = canvas.getBoundingClientRect();
      const picked = renderer.pickEntityAtScreenPos(
        e.clientX - rect.left,
        e.clientY - rect.top,
        activeAircraftList(),
        transitSim,
        showMetro,
        showRoads,
      );
      if (picked) {
        if (picked.kind === 'aircraft') {
          selectedEntityId = picked.aircraft.id;
          selectedType = 'aircraft';
          if (picked.aircraft.isC919Special) {
            discoverEgg('c919-hero', '国产大飞机 C919 专属航班');
          }
          if (picked.aircraft.terminal === 'FBO') {
            discoverEgg('fbo-base', '虹桥公务机基地 FBO');
          }
        } else if (picked.kind === 'hsr') {
          selectedEntityId = picked.train.id;
          selectedType = 'hsr';
        } else if (picked.kind === 'metro') {
          selectedEntityId = picked.train.id;
          selectedType = 'metro';
          if (picked.train.lineId === 'airport-link') {
            discoverEgg('airport-link', '上海机场联络线');
          }
        } else if (picked.kind === 'bus') {
          selectedEntityId = picked.bus.id;
          selectedType = 'bus';
        } else if (picked.kind === 'metro_station') {
          selectedEntityId = picked.station.id;
          selectedType = 'metro_station';
          renderer.setCameraTarget(
            picked.station.markerPos.x,
            picked.station.markerPos.y,
            Math.max(renderer.camera.zoom, 0.56),
            null,
          );
          if (
            picked.station.linesSummary.includes('市域') ||
            picked.station.linesSummary.includes('机场')
          ) {
            discoverEgg('airport-link', '上海机场联络线');
          }
          hud.showToast(`🚇 已打开 ${picked.station.name} 时刻表`);
        } else if (picked.kind === 'bus_station') {
          selectedEntityId = picked.hub.id;
          selectedType = 'bus_station';
          renderer.setCameraTarget(
            picked.hub.markerPos.x,
            picked.hub.markerPos.y,
            Math.max(renderer.camera.zoom, 0.56),
            null,
          );
          hud.showToast(`🚌 已打开 ${picked.hub.name} 公交时刻表`);
        } else {
          selectedEntityId = picked.egg.id;
          selectedType = 'egg';
          discoverEgg(picked.egg.id, picked.egg.title);
        }
      } else {
        selectedEntityId = null;
        selectedType = null;
        renderer.camera.followEntityId = null;
      }
    }
  }
}

canvas.addEventListener('pointerup', handlePointerEnd);
canvas.addEventListener('pointercancel', handlePointerEnd);

canvas.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    const rect = canvas.getBoundingClientRect();
    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    activePreset = '';
    renderer.zoomAtScreenPos(factor, e.clientX - rect.left, e.clientY - rect.top);
    syncUrlHash();
  },
  { passive: false },
);

function visibleFidsRows(force = false, allowBackground = false): FidsFlightRow[] {
  if (!force && !allowBackground && !hud.isFidsOpen()) return fidsCache?.rows ?? [];
  const key = `${Math.floor(simClockSec)}:${flightSim.getFidsDataVersion()}:${Math.floor(simClockMs / 60000)}`;
  if (!force && fidsCache && fidsCache.key === key) return fidsCache.rows;
  const rows = flightSim.getFidsRows(getSimNowDate());
  fidsCache = { key, rows };
  return rows;
}

window.addEventListener('keydown', (e) => {
  // Global Cmd/Ctrl + K Command Palette shortcut
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    commandPalette.toggle();
    return;
  }
  if (commandPalette.isOpen()) return;

  const tag = (e.target as HTMLElement | null)?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

  if (e.code === 'KeyH') {
    immersiveMode = !immersiveMode;
  } else if (e.code === 'Space') {
    e.preventDefault();
    isPaused = !isPaused;
    hud.showToast(isPaused ? '⏸ 仿真已暂停（按 Space 继续）' : '▶ 仿真已恢复运行');
  } else if (e.code === 'KeyM') {
    showMetro = !showMetro;
    persistPreferences();
    syncUrlHash();
  } else if (e.code === 'KeyR') {
    showRoads = !showRoads;
    persistPreferences();
    syncUrlHash();
    if (showRoads) void ensureOsmRoadsLoaded(false);
  } else if (e.code === 'KeyT') {
    showTransfers = !showTransfers;
    persistPreferences();
    syncUrlHash();
  } else if (e.code === 'KeyL') {
    showLabels = !showLabels;
    persistPreferences();
    syncUrlHash();
  } else if (e.code.startsWith('Digit')) {
    const idx = Number(e.code.slice(5)) - 1;
    const preset = CAMERA_PRESETS[idx];
    if (preset) {
      activePreset = preset.id;
      renderer.setCameraTarget(preset.x, preset.y, preset.zoom, null);
      syncUrlHash();
    }
  }
});

// Background tab visibility protection
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    soundscape.setPaused(true);
  } else {
    lastTime = performance.now();
    soundscape.setPaused(false);
  }
});

async function refreshMetar(): Promise<void> {
  rawMetar = await fetchZsssMetar();
  if (!manualFlowOverride) {
    flightSim.setRunwayFlow(rawMetar.recommendedFlow);
  }
  syncWeatherEffects();
}
void refreshMetar();
window.setInterval(() => void refreshMetar(), 5 * 60 * 1000);

let lastTime = performance.now();
let hudAccum = 0;

function tick(now: number): void {
  const realDt = Math.min(0.05, Math.max(0, (now - lastTime) / 1000));
  lastTime = now;
  const simDt = isPaused ? 0 : realDt * simSpeed;
  simClockSec += simDt;
  if (!isPaused) {
    if (!isSimTimeCustom && simSpeed === 1) {
      simClockMs = Date.now();
    } else {
      simClockMs += simDt * 1000;
    }
  }
  const simNowDate = getSimNowDate();

  // Keep flightSim internal clock continuously synchronized with simClockMs
  flightSim.setSimNow(isSimTimeCustom || isPaused || simSpeed !== 1 ? simNowDate : null);

  if (!isPaused) {
    if (liveSources.isSimDriven()) {
      flightSim.update(simDt);
    } else {
      liveSources.interpolate(realDt);
    }
  }

  const aircraft = activeAircraftList();
  const transitRes = isPaused ? {} : transitSim.update(simDt, aircraft, simNowDate);
  if (transitRes.syncShot) {
    const { train, plane } = transitRes.syncShot;
    const text = `🚄✈️ 空铁同框！${plane.flightNumber} 与 ${train.trainNo} 同屏交汇`;
    lastSyncShotBanner = { text, expiresAtMs: Date.now() + 15_000 };
    hud.showToast(text);
    discoverEgg('sync-shot', '空铁同框黄金机位');
  }

  const effMetar = getEffectiveMetar();
  const singleRunwayMode = flightSim.isSingleRunwayMode();

  renderer.render(
    realDt,
    now / 1000,
    aircraft,
    liveSources.isSimDriven() ? flightSim.getParticles() : [],
    transitSim,
    {
      timeMode,
      simNowDate,
      showMetro,
      showRoads,
      showTransfers,
      showLabels,
      showWeatherFx,
      selectedEntityId,
      discoveredEggs,
      runwayFlow: flightSim.getRunwayFlow(),
      metar: effMetar,
      activeTransfer,
      singleRunwayMode,
    },
  );

  hudAccum += realDt;
  if (hudAccum >= 0.25) {
    hudAccum = 0;
    const minimapCanvas = hud.getMinimapCanvas();
    if (!immersiveMode && minimapCanvas) {
      minimapRenderer.render(
        minimapCanvas,
        aircraft,
        transitSim,
        renderer.getWorldViewportBounds(),
        { showMetro, showRoads, showTransfers, selectedEntityId, activeTransfer },
      );
    }

    const telemetryOpen = hud.isTelemetryOpen();
    const telemetry =
      telemetryOpen || !cachedTelemetry ? computeHubTelemetry(aircraft) : cachedTelemetry;
    const manualAtcMode = flightSim.isManualAtcMode();
    const awaitingClearanceFlights = manualAtcMode
      ? aircraft
          .filter((a) => a.awaitingTakeoffClearance)
          .map((a) => ({
            id: a.id,
            flightNumber: a.flightNumber,
            runwayId: a.runwayId,
            gateId: a.gateId,
          }))
      : [];

    hud.update({
      metar: effMetar,
      weatherOverride,
      runwayFlow: flightSim.getRunwayFlow(),
      timeMode,
      simSpeed,
      simNowDate,
      isSimTimeCustom,
      isPaused,
      showMetro,
      showRoads,
      showTransfers,
      showLabels,
      showWeatherFx,
      soundEnabled: soundscape.isEnabled(),
      immersiveMode,
      activePreset,
      discoveredEggs,
      selected: resolveSelectedEntity(),
      followEntityId: renderer.camera.followEntityId,
      dispatchLogs: flightSim.getDispatchLogs(),
      aircraftCount: aircraft.length,
      hsrCount: transitSim.hsrTrains.length,
      metroCount: transitSim.metroTrains.length,
      busCount: transitSim.hubBuses.length,
      hsrSnapshotDate,
      hsrTotalCount,
      fidsRows: visibleFidsRows(),
      hasVariFlightSchedule: flightSim.hasVariFlightSchedule(),
      lastTailGps,
      gpsLoadingId,
      dataSourceConfig: liveSources.getConfig(),
      dataSourceStatus: liveSources.getStatus(),
      telemetry,
      manualAtcMode,
      singleRunwayMode,
      awaitingClearanceFlights,
      activeTransferId: activeTransfer?.id ?? null,
      flightHistogram: telemetryOpen ? getFlightHistogramCached() : cachedFlightHist?.data,
      hsrHistogram: telemetryOpen ? getHsrHistogramCached() : cachedHsrHist?.data,
    });
  }

  requestAnimationFrame(tick);
}

requestAnimationFrame(tick);
