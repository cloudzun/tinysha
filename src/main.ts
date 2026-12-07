import './style.css';
import { AirfieldSoundscape } from './audio/soundscape';
import { getBusBoardRows } from './data/busSchedule';
import { fetchAohTimetable, getHsrBoardRows, getShanghaiMinutesOfDay, type AohTrainLite } from './data/hsrTrains';
import { LiveSourceManager, loadDataSourceConfig } from './data/liveSources';
import { fetchZsssMetar, type MetarData, type RunwayFlow } from './data/metar';
import { getMetroStationBoard } from './data/metroSchedule';
import type { AircraftState } from './data/provider';
import type { FidsFlightRow } from './data/schedule';
import { findTransfersForAircraft, findTransfersForHsr } from './data/transferHelper';
import { fetchTailLocation, type VariFlightLocation } from './data/variflight';
import { HongqiaoMinimapRenderer } from './render/minimap';
import { HongqiaoRenderer, type PickedEntity } from './render/renderer';
import type { TimeOfDayMode } from './render/theme';
import { HongqiaoFlightSimulator } from './sim/flightSim';
import { GATES } from './sim/taxiGraph';
import { HongqiaoTransitSimulator } from './sim/transitSim';
import { TinyShaHud, type HubTelemetrySnapshot } from './ui/hud';
import { ARP_LAT, ARP_LON, BUS_HUBS, CAMERA_PRESETS, EASTER_EGGS, METRO_STATIONS } from './world/hongqiaoMap';

const canvas = document.getElementById('world-canvas') as HTMLCanvasElement;
const hudRoot = document.getElementById('hud-root') as HTMLElement;

const renderer = new HongqiaoRenderer(canvas);
const minimapRenderer = new HongqiaoMinimapRenderer();
const flightSim = new HongqiaoFlightSimulator('NORTH_36');
const transitSim = new HongqiaoTransitSimulator();
const soundscape = new AirfieldSoundscape();

let metar: MetarData | null = null;
let manualFlowOverride: RunwayFlow | null = null;
let timeMode: TimeOfDayMode = 'auto';
let simSpeed = 1;
let simClockMs = Date.now();
let isSimTimeCustom = false;
let isPaused = false;
let showMetro = true;
let showRoads = false;
let showTransfers = false;
let showLabels = true;
let showWeatherFx = true;
let immersiveMode = false;
let activePreset = 'overview';
let simClockSec = 0;
let fidsCache: { key: string; rows: FidsFlightRow[] } | null = null;
let selectedEntityId: string | null = null;
let selectedType: PickedEntity['kind'] | null = null;
const discoveredEggs = new Set<string>();
let lastTailGps: { aircraftId: string; loc: VariFlightLocation; distanceKm: number; onMap: boolean } | null = null;
let gpsLoadingId: string | null = null;
let hsrSnapshotDate = '';
let hsrTotalCount = transitSim.getHsrScheduleRecords().length;
let hsrScheduleMap = new Map<string, AohTrainLite>(
  transitSim.getHsrScheduleRecords().map((t) => [t.trainCode, t]),
);

function getSimNowDate(): Date {
  return new Date(simClockMs);
}

function parseClockHhmm(str: string | undefined): number | null {
  if (!str || !/^\d{2}:\d{2}/.test(str)) return null;
  const [h, m] = str.slice(0, 5).split(':').map(Number);
  return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : null;
}

function computeHubTelemetry(aircraft: AircraftState[]): HubTelemetrySnapshot {
  const now = getSimNowDate();
  const nowMin = getShanghaiMinutesOfDay(now);
  const fids = flightSim.getFidsRows(now);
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
    if (ac.phase === 'TAXI_OUT' || ac.phase === 'TAXI_IN' || ac.phase === 'HOLD_SHORT' || ac.phase === 'PUSHBACK') {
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

  return {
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
}

void fetchAohTimetable().then((snap) => {
  const effective = isSimTimeCustom || isPaused ? getSimNowDate() : undefined;
  transitSim.applyHsrTimetable(snap.trains, effective);
  hsrSnapshotDate = snap.date;
  hsrTotalCount = snap.totalCount;
  hsrScheduleMap = new Map(snap.trains.map((t) => [t.trainCode, t]));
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
  hud.showToast(
    isSample
      ? `📚 已载入 ${date} 教学样本快照（${records.length} 班 · ¥0 免Key）`
      : `✈️ 已同步 ${date} 飞常准虹桥实况（${records.length} 班${cached ? ' · 本地缓存' : ''}）`,
  );
});

function activeAircraftList(): AircraftState[] {
  return liveSources.isSimDriven()
    ? flightSim.getAircraft()
    : liveSources.getAircraft();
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

const hud = new TinyShaHud(
  hudRoot,
  {
    onPreset: (presetId) => {
      const preset = CAMERA_PRESETS.find((p) => p.id === presetId);
      if (!preset) return;
      activePreset = presetId;
      renderer.setCameraTarget(preset.x, preset.y, preset.zoom, null);
      if (presetId === 'fbo') discoverEgg('fbo-base', '虹桥公务机基地 FBO');
    },
    onTimeMode: (mode) => {
      timeMode = mode;
    },
    onSpeed: (spd) => {
      simSpeed = spd;
      if (isPaused) isPaused = false;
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
    },
    onToggleRoads: () => {
      showRoads = !showRoads;
      hud.showToast(showRoads ? '🛣️ 已显示城市公路、高架与枢纽公交图层' : '已隐藏城市公路路网图层');
    },
    onToggleTransfers: () => {
      showTransfers = !showTransfers;
      hud.showToast(showTransfers ? '🚶 已开启空铁轨换乘通廊指示' : '已隐藏换乘通廊');
    },
    onToggleLabels: () => {
      showLabels = !showLabels;
    },
    onToggleWeather: () => {
      showWeatherFx = !showWeatherFx;
    },
    onToggleSound: () => {
      const on = soundscape.toggle();
      if (on) soundscape.playChime();
    },
    onToggleImmersive: () => {
      immersiveMode = !immersiveMode;
    },
    onMinimapJump: (wx, wy) => {
      activePreset = '';
      renderer.camera.followEntityId = null;
      renderer.setCameraTarget(wx, wy, Math.max(renderer.camera.zoom, 0.42), null);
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
        selectedEntityId = bs.id;
        selectedType = 'bus';
        renderer.setCameraTarget(bs.x, bs.y, Math.max(renderer.camera.zoom, 0.78), bs.id);
      }
    },
    onSelectFidsFlight: (row) => {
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
    },
    onFidsOpen: () => visibleFidsRows(true),
    onSelectHsrTrain: (trainCode) => {
      const train = transitSim.dispatchHsrTrain(trainCode);
      if (train) {
        selectedEntityId = train.id;
        selectedType = 'hsr';
        renderer.setCameraTarget(train.x, train.y, Math.max(renderer.camera.zoom, 0.72), train.id);
        hud.showToast(`🚄 已定位 ${train.trainNo} 次（${train.platform} · ${train.carCount}编组）`);
      } else {
        hud.showToast(`暂未调度到车次 ${trainCode}`);
      }
    },
    onSelectMetroLine: (lineId) => {
      showMetro = true;
      const train = transitSim.focusMetroLine(lineId);
      if (train) {
        selectedEntityId = train.id;
        selectedType = 'metro';
        renderer.setCameraTarget(train.x, train.y, Math.max(renderer.camera.zoom, 0.62), train.id);
        hud.showToast(`🚇 已开启地下透视并追踪 ${train.lineName}`);
      } else {
        hud.showToast(`当前线路暂无在线列车`);
      }
    },
    onSelectBusRoute: (routeId) => {
      showRoads = true;
      const bus = transitSim.focusBusRoute(routeId);
      if (bus) {
        selectedEntityId = bus.id;
        selectedType = 'bus';
        renderer.setCameraTarget(bus.x, bus.y, Math.max(renderer.camera.zoom, 0.78), bus.id);
        hud.showToast(`🚌 已开启路网并定位 ${bus.routeNo}（${bus.hubName}）`);
      } else {
        hud.showToast(`当前时段该线路暂无在线班车`);
      }
    },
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
      renderer.setCameraTarget(egg.pos.x, egg.pos.y, 1.05, null);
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
    metar,
    runwayFlow: flightSim.getRunwayFlow(),
    timeMode,
    simSpeed,
    simNowDate: new Date(),
    isSimTimeCustom: false,
    isPaused: false,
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
  },
);

flightSim.setCallbacks({
  onTakeoff: () => {
    if (renderer.camera.zoom > 0.4) soundscape.playTakeoffWhoosh();
  },
});

// Pan & Zoom Canvas Interactions
let isDragging = false;
let dragStartX = 0;
let dragStartY = 0;
let dragMoved = false;

canvas.addEventListener('pointerdown', (e) => {
  isDragging = true;
  dragMoved = false;
  dragStartX = e.clientX;
  dragStartY = e.clientY;
  canvas.setPointerCapture(e.pointerId);
});

canvas.addEventListener('pointermove', (e) => {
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

canvas.addEventListener('pointerup', (e) => {
  if (!isDragging) return;
  isDragging = false;
  canvas.releasePointerCapture(e.pointerId);

  if (!dragMoved) {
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
});

canvas.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    const rect = canvas.getBoundingClientRect();
    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    renderer.zoomAtScreenPos(factor, e.clientX - rect.left, e.clientY - rect.top);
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
  } else if (e.code === 'KeyR') {
    showRoads = !showRoads;
  } else if (e.code === 'KeyT') {
    showTransfers = !showTransfers;
  } else if (e.code === 'KeyL') {
    showLabels = !showLabels;
  } else if (e.code.startsWith('Digit')) {
    const idx = Number(e.code.slice(5)) - 1;
    const preset = CAMERA_PRESETS[idx];
    if (preset) {
      activePreset = preset.id;
      renderer.setCameraTarget(preset.x, preset.y, preset.zoom, null);
    }
  }
});

async function refreshMetar(): Promise<void> {
  metar = await fetchZsssMetar();
  if (!manualFlowOverride) {
    flightSim.setRunwayFlow(metar.recommendedFlow);
  }
}
void refreshMetar();
window.setInterval(() => void refreshMetar(), 5 * 60 * 1000);

let lastTime = performance.now();
let hudAccum = 0;

function tick(now: number): void {
  const realDt = Math.min(0.05, (now - lastTime) / 1000);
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
    hud.showToast(`🚄✈️ 空铁同框！${plane.flightNumber} 与 ${train.trainNo} 同屏交汇`);
  }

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
      metar,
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
        { showMetro, showRoads, showTransfers, selectedEntityId },
      );
    }

    hud.update({
      metar,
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
      telemetry: computeHubTelemetry(aircraft),
    });
  }

  requestAnimationFrame(tick);
}

requestAnimationFrame(tick);
