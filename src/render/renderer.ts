import { AIRCRAFT_SPECS } from '../data/airlines';
import type { MetarData, RunwayFlow } from '../data/metar';
import { resolveHsrLivery } from '../data/hsrTrains';
import type { AircraftState } from '../data/provider';
import type { SmokeParticle } from '../sim/flightSim';
import { GATES, HOLD_SHORT_BARS, TAXI_SEGMENTS } from '../sim/taxiGraph';
import type {
  HongqiaoTransitSimulator,
  HsrTrain,
  HubBus,
  MetroTrain,
} from '../sim/transitSim';
import {
  APRONS,
  BUS_HUBS,
  EASTER_EGGS,
  HIGHWAYS,
  METRO_LINES,
  METRO_STATIONS,
  NECC_CLOVER,
  OSM_APRONS,
  OSM_ROAD_LABELS,
  OSM_ROADS,
  RAIL_TRACKS,
  RUNWAYS,
  TRAFFIC_LIGHTS,
  TRANSFER_CORRIDORS,
  type BusHubSpec,
  type EasterEggLandmark,
  type MetroStationMarkerSpec,
  type Point2D,
} from '../world/hongqiaoMap';
import type { RoadVehicle } from '../sim/transitSim';
import { drawSurroundingLandmarks } from './landmarks';
import { drawAircraft, drawPushbackTug } from './liveries';
import {
  drawActiveTransferRoute,
  drawSelectedEntityPath,
  type ActiveTransferOverlay,
} from './pathOverlay';
import {
  boundsIntersect,
  getCachedCanopies,
  getCachedSolidBuildings,
  getIndexedRailLines,
  getIndexedTaxiways,
  getRoadBuckets,
  rebuildRoadBuckets,
  strokeVisibleRoads,
  type WorldBounds,
} from './staticGeometry';
import { resolvePalette, type TimeOfDayMode, type WorldPalette } from './theme';

export interface CameraState {
  x: number;
  y: number;
  zoom: number;
  targetX: number;
  targetY: number;
  targetZoom: number;
  followEntityId: string | null;
}

export interface RenderOptions {
  timeMode: TimeOfDayMode;
  simNowDate?: Date;
  showMetro: boolean;
  showRoads: boolean;
  showTransfers: boolean;
  showLabels: boolean;
  showWeatherFx: boolean;
  selectedEntityId: string | null;
  discoveredEggs: Set<string>;
  runwayFlow: RunwayFlow;
  metar: MetarData | null;
  activeTransfer?: ActiveTransferOverlay | null;
  singleRunwayMode?: boolean;
}

export type PickedEntity =
  | { kind: 'aircraft'; aircraft: AircraftState }
  | { kind: 'hsr'; train: HsrTrain }
  | { kind: 'metro'; train: MetroTrain }
  | { kind: 'bus'; bus: HubBus }
  | { kind: 'metro_station'; station: MetroStationMarkerSpec }
  | { kind: 'bus_station'; hub: BusHubSpec }
  | { kind: 'egg'; egg: EasterEggLandmark };

interface RainDrop {
  x: number;
  y: number;
  len: number;
  spd: number;
}

function getPolylineMidpoint(points: Point2D[]): Point2D {
  if (points.length <= 1) return points[0] ?? { x: 0, y: 0 };
  let total = 0;
  for (let i = 0; i < points.length - 1; i++) {
    total += Math.hypot(points[i + 1].x - points[i].x, points[i + 1].y - points[i].y);
  }
  const half = total * 0.5;
  let acc = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const seg = Math.hypot(points[i + 1].x - points[i].x, points[i + 1].y - points[i].y);
    if (acc + seg >= half && seg > 1e-6) {
      const t = (half - acc) / seg;
      return {
        x: points[i].x + (points[i + 1].x - points[i].x) * t,
        y: points[i].y + (points[i + 1].y - points[i].y) * t,
      };
    }
    acc += seg;
  }
  return points[Math.floor(points.length / 2)];
}

export class HongqiaoRenderer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  public camera: CameraState;
  private rainDrops: RainDrop[] = [];
  private clouds: { x: number; y: number; r: number; alpha: number }[] = [];
  private stationPillHits: { x: number; y: number; w: number; h: number; entity: PickedEntity }[] = [];

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('2D canvas context unavailable');
    this.ctx = context;
    this.camera = {
      x: -450,
      y: -120,
      zoom: 0.34,
      targetX: -450,
      targetY: -120,
      targetZoom: 0.34,
      followEntityId: null,
    };

    for (let i = 0; i < 120; i++) {
      this.rainDrops.push({
        x: Math.random(),
        y: Math.random(),
        len: 14 + Math.random() * 18,
        spd: 1.1 + Math.random() * 0.9,
      });
    }
    for (let i = 0; i < 14; i++) {
      this.clouds.push({
        x: -2600 + Math.random() * 4400,
        y: -2200 + Math.random() * 4400,
        r: 220 + Math.random() * 340,
        alpha: 0.08 + Math.random() * 0.08,
      });
    }
  }

  public setCameraTarget(x: number, y: number, zoom?: number, followId: string | null = null): void {
    this.camera.targetX = x;
    this.camera.targetY = y;
    if (zoom !== undefined) this.camera.targetZoom = Math.max(0.16, Math.min(2.4, zoom));
    this.camera.followEntityId = followId;
  }

  public panByScreenDelta(dxPx: number, dyPx: number): void {
    this.camera.followEntityId = null;
    this.camera.targetX -= dxPx / this.camera.zoom;
    this.camera.targetY += dyPx / this.camera.zoom;
    this.camera.x = this.camera.targetX;
    this.camera.y = this.camera.targetY;
  }

  public zoomAtScreenPos(factor: number, screenX: number, screenY: number): void {
    const rect = this.canvas.getBoundingClientRect();
    const wxBefore = this.camera.x + (screenX - rect.width / 2) / this.camera.zoom;
    const wyBefore = this.camera.y - (screenY - rect.height / 2) / this.camera.zoom;
    const nextZoom = Math.max(0.16, Math.min(2.4, this.camera.targetZoom * factor));
    this.camera.targetZoom = nextZoom;
    this.camera.zoom = nextZoom;
    this.camera.targetX = wxBefore - (screenX - rect.width / 2) / nextZoom;
    this.camera.targetY = wyBefore + (screenY - rect.height / 2) / nextZoom;
    this.camera.x = this.camera.targetX;
    this.camera.y = this.camera.targetY;
  }

  public screenToWorld(screenX: number, screenY: number): Point2D {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: this.camera.x + (screenX - rect.width / 2) / this.camera.zoom,
      y: this.camera.y - (screenY - rect.height / 2) / this.camera.zoom,
    };
  }

  public worldToScreen(wx: number, wy: number): Point2D {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: rect.width / 2 + (wx - this.camera.x) * this.camera.zoom,
      y: rect.height / 2 - (wy - this.camera.y) * this.camera.zoom,
    };
  }

  public isHoveringInteractiveStation(screenX: number, screenY: number): boolean {
    for (const hit of this.stationPillHits) {
      if (
        screenX >= hit.x &&
        screenX <= hit.x + hit.w &&
        screenY >= hit.y &&
        screenY <= hit.y + hit.h
      ) {
        return true;
      }
    }
    const w = this.screenToWorld(screenX, screenY);
    const pinR = Math.max(24, 18 / this.camera.zoom);
    for (const st of METRO_STATIONS) {
      if (Math.hypot(st.markerPos.x - w.x, st.markerPos.y - w.y) < pinR) return true;
    }
    for (const hub of BUS_HUBS) {
      if (Math.hypot(hub.markerPos.x - w.x, hub.markerPos.y - w.y) < pinR) return true;
    }
    return false;
  }

  public pickEntityAtScreenPos(
    screenX: number,
    screenY: number,
    aircraft: AircraftState[],
    transit: HongqiaoTransitSimulator,
    showMetro = true,
    showRoads = false,
  ): PickedEntity | null {
    // 0. Exact click on any Metro / Bus station label pill
    for (const hit of this.stationPillHits) {
      if (
        screenX >= hit.x &&
        screenX <= hit.x + hit.w &&
        screenY >= hit.y &&
        screenY <= hit.y + hit.h
      ) {
        return hit.entity;
      }
    }

    const w = this.screenToWorld(screenX, screenY);
    const pickRadius = Math.max(26, 22 / this.camera.zoom);

    // 1. Check airborne & ground aircraft (closest first)
    let bestAc: AircraftState | null = null;
    let bestAcDist = pickRadius;
    for (const ac of aircraft) {
      const d = Math.hypot(ac.x - w.x, ac.y - w.y);
      if (d < bestAcDist) {
        bestAcDist = d;
        bestAc = ac;
      }
    }
    if (bestAc) return { kind: 'aircraft', aircraft: bestAc };

    // 1b. Check Metro & Bus station map pins (always interactive)
    const pinRadius = Math.max(24, 18 / this.camera.zoom);
    for (const st of METRO_STATIONS) {
      if (Math.hypot(st.markerPos.x - w.x, st.markerPos.y - w.y) < pinRadius) {
        return { kind: 'metro_station', station: st };
      }
    }
    for (const hub of BUS_HUBS) {
      if (Math.hypot(hub.markerPos.x - w.x, hub.markerPos.y - w.y) < pinRadius) {
        return { kind: 'bus_station', hub };
      }
    }

    // 2. Check HSR trains (oriented 8-car / 16-car bounding check)
    for (const train of transit.hsrTrains) {
      const carCount = train.carCount === 16 ? 16 : 8;
      const halfLen = (carCount * 23.2) / 2 + 12;
      const rad = (train.heading * Math.PI) / 180;
      const vx = w.x - train.x;
      const vy = w.y - train.y;
      const along = vx * Math.sin(rad) + vy * Math.cos(rad);
      const perp = vx * Math.cos(rad) - vy * Math.sin(rad);
      if (Math.abs(perp) < Math.max(16, 14 / this.camera.zoom) && Math.abs(along) < halfLen) {
        return { kind: 'hsr', train };
      }
    }

    // 3. Check Hub Buses (when road layer is visible)
    if (showRoads) {
      let bestBus: HubBus | null = null;
      let bestBusDist = Math.max(18, 16 / this.camera.zoom);
      for (const bus of transit.hubBuses) {
        const d = Math.hypot(bus.x - w.x, bus.y - w.y);
        if (d < bestBusDist) {
          bestBusDist = d;
          bestBus = bus;
        }
      }
      if (bestBus) return { kind: 'bus', bus: bestBus };
    }

    // 4. Check Metro trains (when underground X-ray layer is visible)
    if (showMetro) {
      let bestMetro: MetroTrain | null = null;
      let bestMetroDist = Math.max(24, 18 / this.camera.zoom);
      for (const m of transit.metroTrains) {
        const d = Math.hypot(m.x - w.x, m.y - w.y);
        if (d < bestMetroDist) {
          bestMetroDist = d;
          bestMetro = m;
        }
      }
      if (bestMetro) return { kind: 'metro', train: bestMetro };
    }

    // 5. Check Easter Eggs
    for (const egg of EASTER_EGGS) {
      if (Math.hypot(egg.pos.x - w.x, egg.pos.y - w.y) < Math.max(egg.radius, pickRadius)) {
        return { kind: 'egg', egg };
      }
    }

    return null;
  }

  public onOsmRoadsLoaded(): void {
    rebuildRoadBuckets();
  }

  public getWorldViewportBounds(): { minX: number; maxX: number; minY: number; maxY: number } {
    const rect = this.canvas.getBoundingClientRect();
    const halfW = (rect.width * 0.5) / this.camera.zoom;
    const halfH = (rect.height * 0.5) / this.camera.zoom;
    return {
      minX: this.camera.x - halfW,
      maxX: this.camera.x + halfW,
      minY: this.camera.y - halfH,
      maxY: this.camera.y + halfH,
    };
  }

  public render(
    dtSec: number,
    timeSec: number,
    aircraft: AircraftState[],
    particles: SmokeParticle[],
    transit: HongqiaoTransitSimulator,
    opts: RenderOptions,
  ): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = this.canvas.getBoundingClientRect();
    const targetW = Math.max(1, Math.round(rect.width * dpr));
    const targetH = Math.max(1, Math.round(rect.height * dpr));
    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }

    // Smooth camera follow & damping across all entity types
    if (this.camera.followEntityId) {
      const id = this.camera.followEntityId;
      const ac = aircraft.find((a) => a.id === id);
      const tr = ac ? undefined : transit.hsrTrains.find((t) => t.id === id);
      const mt = ac || tr ? undefined : transit.metroTrains.find((m) => m.id === id);
      const bs = ac || tr || mt ? undefined : transit.hubBuses.find((b) => b.id === id);
      const target = ac ?? tr ?? mt ?? bs;
      if (target) {
        this.camera.targetX = target.x;
        this.camera.targetY = target.y;
      } else {
        this.camera.followEntityId = null;
      }
    }

    const damp = 1 - Math.exp(-9 * Math.min(dtSec, 0.05));
    this.camera.x += (this.camera.targetX - this.camera.x) * damp;
    this.camera.y += (this.camera.targetY - this.camera.y) * damp;
    this.camera.zoom += (this.camera.targetZoom - this.camera.zoom) * damp;

    const viewport = this.getWorldViewportBounds();
    const cond = opts.metar?.condition;
    const isLowVis = cond === 'MIST' || cond === 'STORM' || cond === 'RAIN';
    const singleRunwayMode = Boolean(opts.singleRunwayMode);

    const palette = resolvePalette(opts.timeMode, opts.simNowDate);
    const ctx = this.ctx;
    ctx.save();
    ctx.scale(dpr, dpr);

    // Clear background
    ctx.fillStyle = palette.landBg;
    ctx.fillRect(0, 0, rect.width, rect.height);

    // Apply World Camera Transform (+x East, +y North => invert Y)
    ctx.save();
    ctx.translate(rect.width / 2, rect.height / 2);
    ctx.scale(this.camera.zoom, -this.camera.zoom);
    ctx.translate(-this.camera.x, -this.camera.y);

    // 1. Airfield turf & subtle urban blocks
    this.drawLandAndTurf(ctx, palette);

    // 1b. Surrounding Hongqiao metropolitan landmarks (NECC Clover, CBD Core, BRT 71 corridor)
    drawSurroundingLandmarks(ctx, palette, viewport, this.camera.zoom, timeSec);

    // 2. Subtle underground Metro tunnel bed beneath aprons/buildings
    if (opts.showMetro) {
      this.drawMetroTunnelBed(ctx, palette);
    }

    // 3. Aprons & Taxiways (viewport-culled + low-visibility centerline lighting)
    this.drawApronsAndTaxiways(ctx, palette, viewport, timeSec, aircraft, isLowVis);

    // 4. Runways, low-visibility approach/centerline lighting & single-runway drill markings
    this.drawRunways(ctx, palette, opts.runwayFlow, timeSec, isLowVis, singleRunwayMode);

    // 5. Urban road network, elevated expressways, road traffic, T2 taxi queue & Hub Buses
    if (opts.showRoads) {
      this.drawHighwaysAndTraffic(ctx, transit, palette, viewport, opts.selectedEntityId);
    }

    // 6. Real OSM Rail Network & 8/16-car HSR trains
    this.drawRailAndTrains(ctx, transit, palette, viewport, opts.selectedEntityId);

    // 7. Solid OSM Buildings (terminals, waiting hall, GTC, bus station, hangars, FBO, towers)
    this.drawSolidBuildings(ctx, palette, viewport, timeSec);

    // 8. Translucent Platform Canopies (rendered AFTER trains so 16 tracks & CR400 sets shine underneath)
    this.drawPlatformCanopies(ctx, palette, viewport);

    // 8a. X-Ray Metro Overlay & High-Contrast Trains (above station/terminal roofs so moving trains are crystal clear)
    if (opts.showMetro) {
      this.drawMetroXRayAndTrains(ctx, transit, palette, opts.selectedEntityId, timeSec);
    }

    // 8b. Inter-modal Transfer Walkway Corridors
    if (opts.showTransfers) {
      this.drawTransferCorridors(ctx, palette, timeSec);
    }

    // 8c. Always-visible Metro & Bus Station Pins
    this.drawStationMarkers(ctx, opts.selectedEntityId, timeSec);

    // 9. Jetbridges, ground service vehicles & particles
    this.drawJetbridgesAndParticles(ctx, aircraft, particles, transit, palette);

    // 9b. Active selected entity path guidance & interactive air-rail transfer route overlay
    drawSelectedEntityPath(
      ctx,
      opts.selectedEntityId,
      aircraft,
      transit,
      palette,
      this.camera.zoom,
      timeSec,
    );
    drawActiveTransferRoute(
      ctx,
      opts.activeTransfer ?? null,
      palette,
      this.camera.zoom,
      timeSec,
    );

    // 10. Ground Aircraft (below airborne) + pushback tugs
    const groundPlanes = aircraft.filter(
      (a) => a.phase !== 'APPROACH' && a.phase !== 'CLIMB_OUT' && a.phase !== 'GO_AROUND',
    );
    const airPlanes = aircraft.filter(
      (a) => a.phase === 'APPROACH' || a.phase === 'CLIMB_OUT' || a.phase === 'GO_AROUND',
    );

    for (const ac of groundPlanes) {
      drawPushbackTug(ctx, ac, timeSec);
      drawAircraft(
        ctx,
        ac,
        this.camera.zoom,
        palette.isDark,
        ac.id === opts.selectedEntityId,
        timeSec,
      );
    }

    // 11. Easter Egg spotter flashes & beacons
    this.drawEasterEggDetails(ctx, aircraft, opts.discoveredEggs, timeSec);

    // 12. Airborne Aircraft (above terminals, including GO_AROUND)
    for (const ac of airPlanes) {
      drawAircraft(
        ctx,
        ac,
        this.camera.zoom,
        palette.isDark,
        ac.id === opts.selectedEntityId,
        timeSec,
      );
    }

    // 13. Drifting clouds / mist in world space
    if (opts.showWeatherFx) {
      this.drawWorldWeather(ctx, dtSec, opts.metar, palette);
    }

    ctx.restore(); // exit world transform

    // 14. Screen-space floating labels (sharp crisp typography!)
    if (opts.showLabels) {
      this.drawScreenLabels(ctx, aircraft, transit, palette, opts);
    }

    // 15. Screen-space atmospheric tint & rain streaks
    if (palette.ambientTint !== 'rgba(255, 255, 255, 0)') {
      ctx.fillStyle = palette.ambientTint;
      ctx.fillRect(0, 0, rect.width, rect.height);
    }
    if (
      opts.showWeatherFx &&
      opts.metar &&
      (opts.metar.condition === 'RAIN' || opts.metar.condition === 'STORM')
    ) {
      this.drawScreenRain(ctx, rect.width, rect.height, dtSec, opts.metar.condition === 'STORM');
    }

    ctx.restore();
  }

  private drawLandAndTurf(ctx: CanvasRenderingContext2D, palette: WorldPalette): void {
    ctx.fillStyle = palette.turfBg;
    ctx.fillRect(-940, -1900, 1850, 3550);

    ctx.fillStyle = palette.turfStripe;
    for (let y = -1880; y < 1620; y += 120) {
      ctx.fillRect(-940, y, 1850, 56);
    }

    ctx.fillStyle = palette.isDark ? '#141D2D' : '#DCE2E9';
    ctx.fillRect(-2080, -1000, 1080, 1650);
  }

  private drawMetroTunnelBed(ctx: CanvasRenderingContext2D, palette: WorldPalette): void {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const line of METRO_LINES) {
      ctx.strokeStyle = palette.isDark ? 'rgba(2, 6, 23, 0.72)' : 'rgba(15, 23, 42, 0.16)';
      ctx.lineWidth = line.isAirportLink ? 20 : 16;
      ctx.beginPath();
      line.path.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawMetroXRayAndTrains(
    ctx: CanvasRenderingContext2D,
    transit: HongqiaoTransitSimulator,
    palette: WorldPalette,
    selectedId: string | null,
    timeSec: number,
  ): void {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    for (const line of METRO_LINES) {
      const trainsOnLine = transit.metroTrains.filter((m) => m.lineId === line.id);

      // Dark translucent X-Ray tunnel sleeve above roofs so track stays crisp over bright terminals
      ctx.globalAlpha = 1;
      ctx.strokeStyle = palette.isDark ? 'rgba(2, 6, 23, 0.76)' : 'rgba(15, 23, 42, 0.56)';
      ctx.lineWidth = line.isAirportLink ? 16 : 13;
      ctx.beginPath();
      line.path.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.stroke();

      // Subtle line-color outer trim (kept low alpha so white/silver trains contrast strongly)
      ctx.strokeStyle = line.color;
      ctx.globalAlpha = 0.48;
      ctx.lineWidth = line.isAirportLink ? 10 : 8;
      ctx.beginPath();
      line.path.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.stroke();

      // Dark inner rail bed + fine silver rail spine
      ctx.globalAlpha = 1;
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.82)';
      ctx.lineWidth = line.isAirportLink ? 6.6 : 5.4;
      ctx.beginPath();
      line.path.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.stroke();

      ctx.strokeStyle = 'rgba(226, 232, 240, 0.42)';
      ctx.lineWidth = 1.0;
      ctx.beginPath();
      line.path.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.stroke();

      for (const st of line.stations) {
        const approaching = trainsOnLine.some((m) => Math.hypot(m.x - st.pos.x, m.y - st.pos.y) < 75);
        if (approaching) {
          const phase = (timeSec * 1.4) % 1;
          ctx.strokeStyle = line.color;
          ctx.globalAlpha = (1 - phase) * 0.7;
          ctx.lineWidth = 2.4;
          ctx.beginPath();
          ctx.arc(st.pos.x, st.pos.y, 12 + phase * 11, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
        ctx.fillStyle = '#0F172A';
        ctx.beginPath();
        ctx.arc(st.pos.x, st.pos.y, 11.5, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#FFFFFF';
        ctx.strokeStyle = line.color;
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.arc(st.pos.x, st.pos.y, 9.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }

    // High-contrast articulated white/silver metro & Suburban Airport Link EMUs
    for (const m of transit.metroTrains) {
      ctx.save();
      ctx.translate(m.x, m.y);
      ctx.scale(1, -1);
      ctx.rotate((m.heading * Math.PI) / 180);

      const cars = m.carCount || (m.isSuburbanEmu ? 4 : 6);
      const carLen = m.isSuburbanEmu ? 14.5 : 11.5;
      const carHalfW = m.isSuburbanEmu ? 4.0 : 3.6;
      const gap = 1.4;
      const totalLen = cars * (carLen + gap) - gap;
      const startY = -totalLen / 2;
      const endY = startY + totalLen;

      // Trailing flow wake (+Y tail) + Headlight cone (-Y nose)
      const trailGrad = ctx.createLinearGradient(0, endY, 0, endY + 28);
      trailGrad.addColorStop(0, 'rgba(248, 250, 252, 0.45)');
      trailGrad.addColorStop(1, 'rgba(248, 250, 252, 0)');
      ctx.fillStyle = trailGrad;
      ctx.fillRect(-carHalfW * 0.72, endY, carHalfW * 1.44, 28);

      const beamLen = palette.isDark ? 42 : 30;
      const headGrad = ctx.createLinearGradient(0, startY - 1, 0, startY - beamLen);
      headGrad.addColorStop(0, 'rgba(254, 249, 195, 0.62)');
      headGrad.addColorStop(1, 'rgba(254, 249, 195, 0)');
      ctx.fillStyle = headGrad;
      ctx.beginPath();
      ctx.moveTo(-carHalfW * 0.65, startY - 1);
      ctx.lineTo(-carHalfW * 2.5, startY - beamLen);
      ctx.lineTo(carHalfW * 2.5, startY - beamLen);
      ctx.lineTo(carHalfW * 0.65, startY - 1);
      ctx.closePath();
      ctx.fill();

      if (m.id === selectedId) {
        ctx.strokeStyle = '#FACC15';
        ctx.lineWidth = Math.max(2.0, 2.8 / this.camera.zoom);
        ctx.strokeRect(-carHalfW - 4.5, startY - 6, (carHalfW + 4.5) * 2, totalLen + 12);
      } else if (this.camera.zoom < 0.65) {
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.78)';
        ctx.lineWidth = 2.0 / Math.max(0.28, this.camera.zoom);
        ctx.strokeRect(-carHalfW - 1.2, startY - 2, (carHalfW + 1.2) * 2, totalLen + 4);
      }

      // Inter-car articulation spine
      ctx.fillStyle = '#0F172A';
      ctx.fillRect(-2.4, startY + 2, 4.8, totalLen - 4);

      for (let c = 0; c < cars; c++) {
        const cy = startY + c * (carLen + gap);
        ctx.fillStyle = '#FFFFFF';
        ctx.strokeStyle = '#0F172A';
        ctx.lineWidth = 1.05;
        ctx.fillRect(-carHalfW, cy, carHalfW * 2, carLen);
        ctx.strokeRect(-carHalfW, cy, carHalfW * 2, carLen);

        // Twin flank line-color waist ribbons
        ctx.fillStyle = m.color;
        ctx.fillRect(-carHalfW + 0.35, cy + 0.7, 1.35, carLen - 1.4);
        ctx.fillRect(carHalfW - 1.7, cy + 0.7, 1.35, carLen - 1.4);

        if (m.isSuburbanEmu) {
          ctx.fillStyle = '#0072CE';
          ctx.fillRect(-0.8, cy + 1.0, 1.6, carLen - 2.0);
        } else {
          // A-type roof AC pods
          ctx.fillStyle = '#CBD5E1';
          ctx.fillRect(-1.4, cy + carLen * 0.28, 2.8, carLen * 0.44);
        }
      }

      if (m.isSuburbanEmu) {
        ctx.fillStyle = '#0072CE';
        ctx.beginPath();
        ctx.arc(0, startY, carHalfW, Math.PI, 0);
        ctx.fill();
        ctx.fillStyle = '#00A0E9';
        ctx.beginPath();
        ctx.arc(0, endY, carHalfW - 0.2, 0, Math.PI);
        ctx.fill();
        ctx.fillStyle = '#0F172A';
        ctx.fillRect(-2.4, startY - 1.6, 4.8, 2.1);
      } else {
        ctx.fillStyle = m.color;
        ctx.fillRect(-carHalfW, startY - 2.0, carHalfW * 2, 2.2);
        ctx.fillStyle = '#0F172A';
        ctx.fillRect(-carHalfW + 0.8, startY - 1.3, carHalfW * 2 - 1.6, 1.6);
      }

      // Headlights & tail lamps
      ctx.fillStyle = '#FEF08A';
      ctx.fillRect(-carHalfW + 0.6, startY - 2.7, 1.6, 1.2);
      ctx.fillRect(carHalfW - 2.2, startY - 2.7, 1.6, 1.2);
      ctx.fillStyle = '#EF4444';
      ctx.fillRect(-carHalfW + 0.6, endY + 0.4, 1.6, 1.2);
      ctx.fillRect(carHalfW - 2.2, endY + 0.4, 1.6, 1.2);

      ctx.restore();
    }
    ctx.restore();
  }

  private drawTransferCorridors(
    ctx: CanvasRenderingContext2D,
    palette: WorldPalette,
    timeSec: number,
  ): void {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const corr of TRANSFER_CORRIDORS) {
      ctx.strokeStyle = corr.color;
      ctx.globalAlpha = palette.isDark ? 0.28 : 0.24;
      ctx.lineWidth = 16;
      ctx.setLineDash([]);
      ctx.beginPath();
      corr.points.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.stroke();

      ctx.globalAlpha = 0.95;
      ctx.lineWidth = 3.5;
      ctx.setLineDash([10, 8]);
      ctx.lineDashOffset = -timeSec * 28;
      ctx.beginPath();
      corr.points.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.stroke();
      ctx.setLineDash([]);

      for (const endPt of [corr.points[0], corr.points[corr.points.length - 1]]) {
        ctx.fillStyle = '#FFFFFF';
        ctx.strokeStyle = corr.color;
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.arc(endPt.x, endPt.y, 6.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  private drawStationMarkers(
    ctx: CanvasRenderingContext2D,
    selectedId: string | null,
    timeSec: number,
  ): void {
    const pinR = Math.max(9.5, Math.min(16, 6.8 / Math.max(0.28, this.camera.zoom)));
    const pulse = 0.5 + 0.5 * Math.sin(timeSec * 4.5);

    for (const st of METRO_STATIONS) {
      const isSel = st.id === selectedId;
      ctx.save();
      if (Math.hypot(st.markerPos.x - st.pos.x, st.markerPos.y - st.pos.y) > 4) {
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.72)';
        ctx.lineWidth = 1.6;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.moveTo(st.pos.x, st.pos.y);
        ctx.lineTo(st.markerPos.x, st.markerPos.y);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      ctx.translate(st.markerPos.x, st.markerPos.y);
      ctx.scale(1, -1);

      if (isSel) {
        ctx.strokeStyle = '#FACC15';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.arc(0, 0, pinR + 4 + pulse * 3, 0, Math.PI * 2);
        ctx.stroke();
      }

      ctx.fillStyle = '#0F172A';
      ctx.strokeStyle = isSel ? '#FACC15' : '#38BDF8';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(0, 0, pinR, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#FFFFFF';
      ctx.font = `800 ${Math.round(pinR * 1.05)}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('M', 0, 0.5);

      const dotStart = -((st.lineBadges.length - 1) * 5.2) / 2;
      st.lineBadges.forEach((b, idx) => {
        ctx.fillStyle = b.color;
        ctx.strokeStyle = '#0F172A';
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        ctx.arc(dotStart + idx * 5.2, pinR + 4.2, 2.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      });
      ctx.restore();
    }

    for (const hub of BUS_HUBS) {
      const isSel = hub.id === selectedId;
      ctx.save();
      if (Math.hypot(hub.markerPos.x - hub.pos.x, hub.markerPos.y - hub.pos.y) > 4) {
        ctx.strokeStyle = 'rgba(16, 185, 129, 0.72)';
        ctx.lineWidth = 1.6;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.moveTo(hub.pos.x, hub.pos.y);
        ctx.lineTo(hub.markerPos.x, hub.markerPos.y);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      ctx.translate(hub.markerPos.x, hub.markerPos.y);
      ctx.scale(1, -1);

      if (isSel) {
        ctx.strokeStyle = '#FACC15';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.roundRect(-pinR - 4 - pulse * 2, -pinR - 4 - pulse * 2, (pinR + 4 + pulse * 2) * 2, (pinR + 4 + pulse * 2) * 2, 7);
        ctx.stroke();
      }

      ctx.fillStyle = '#065F46';
      ctx.strokeStyle = isSel ? '#FACC15' : '#34D399';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.roundRect(-pinR, -pinR, pinR * 2, pinR * 2, 5);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#FFFFFF';
      ctx.font = `800 ${Math.round(pinR * 1.0)}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('B', 0, 0.5);
      ctx.restore();
    }
  }

  private drawApronsAndTaxiways(
    ctx: CanvasRenderingContext2D,
    palette: WorldPalette,
    viewport: WorldBounds,
    timeSec: number,
    aircraft: AircraftState[],
    isLowVis: boolean,
  ): void {
    // 1. Apron slabs (base + exact OSM aprons)
    for (const apron of APRONS) {
      ctx.fillStyle = palette.apronBg;
      ctx.beginPath();
      apron.points.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.closePath();
      ctx.fill();
    }
    for (const apron of OSM_APRONS) {
      ctx.fillStyle = palette.apronBg;
      ctx.beginPath();
      apron.points.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.closePath();
      ctx.fill();
    }

    // 2. Real OSM Airport Taxiways (viewport-culled parallel corridors, curved fillets & A1-A4 rapid exits)
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const indexedTaxiways = getIndexedTaxiways();

    if (indexedTaxiways.length > 0) {
      const visibleTaxiways = indexedTaxiways.filter((item) =>
        boundsIntersect(item.bounds, viewport, 120),
      );
      if (visibleTaxiways.length > 0) {
        ctx.strokeStyle = palette.taxiwayBg;
        ctx.lineWidth = 22;
        ctx.beginPath();
        for (const item of visibleTaxiways) {
          const pts = item.taxiway.points;
          ctx.moveTo(pts[0].x, pts[0].y);
          for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
        }
        ctx.stroke();

        ctx.strokeStyle = palette.taxiLine;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        for (const item of visibleTaxiways) {
          const pts = item.taxiway.points;
          ctx.moveTo(pts[0].x, pts[0].y);
          for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
        }
        ctx.stroke();

        // ICAO green taxiway centerline guidance lights (lit at night & boosted in low visibility)
        if (palette.isDark || isLowVis) {
          ctx.save();
          ctx.lineCap = 'round';
          ctx.setLineDash([0.5, 26]);
          // Soft green LED halo
          ctx.strokeStyle = isLowVis
            ? 'rgba(74, 222, 128, 0.44)'
            : 'rgba(74, 222, 128, 0.24)';
          ctx.lineWidth = isLowVis ? 6.8 : 4.2;
          ctx.beginPath();
          for (const item of visibleTaxiways) {
            const pts = item.taxiway.points;
            ctx.moveTo(pts[0].x, pts[0].y);
            for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
          }
          ctx.stroke();

          // Bright emerald centerline lamp core
          ctx.strokeStyle = isLowVis ? '#86EFAC' : '#4ADE80';
          ctx.lineWidth = isLowVis ? 2.7 : 1.9;
          ctx.beginPath();
          for (const item of visibleTaxiways) {
            const pts = item.taxiway.points;
            ctx.moveTo(pts[0].x, pts[0].y);
            for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
          }
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.restore();
        }
      }
    } else {
      ctx.strokeStyle = palette.taxiwayBg;
      ctx.lineWidth = 26;
      ctx.beginPath();
      for (const seg of TAXI_SEGMENTS) {
        ctx.moveTo(seg.a.x, seg.a.y);
        ctx.lineTo(seg.b.x, seg.b.y);
      }
      ctx.stroke();
    }

    // 3. Subtle gate stand lead-in yellow markings + T-stop bars
    ctx.strokeStyle = palette.taxiLine;
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    for (const seg of TAXI_SEGMENTS) {
      if (!seg.name?.startsWith('Stand-')) continue;
      ctx.moveTo(seg.a.x, seg.a.y);
      ctx.lineTo(seg.b.x, seg.b.y);
    }
    ctx.stroke();

    const occupiedGateIds = new Set(
      aircraft.filter((a) => a.phase === 'PARKED').map((a) => a.gateId),
    );
    for (const g of GATES) {
      const rad = (g.parkedHeading * Math.PI) / 180;
      const isOccupied = occupiedGateIds.has(g.id);
      const halfBoxW = g.isWidebodyCapable ? 21 : 17;

      ctx.save();
      ctx.translate(g.x, g.y);
      ctx.scale(1, -1);
      ctx.rotate(rad);

      // Stand Equipment Restraint Area (ERA) safety box at close/medium zoom
      if (this.camera.zoom >= 0.45) {
        ctx.strokeStyle = palette.isDark
          ? 'rgba(248, 113, 113, 0.42)'
          : 'rgba(220, 38, 38, 0.45)';
        ctx.lineWidth = 1.0;
        ctx.setLineDash([4, 3]);
        ctx.strokeRect(-halfBoxW, -23, halfBoxW * 2, 47);
        ctx.setLineDash([]);
      }

      // Nosewheel lead-in yellow centerline + multi-aircraft T-stop bars (-Y is nose forward)
      ctx.strokeStyle = palette.isDark ? '#F59E0B' : '#FEF08A';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(0, 22);
      ctx.lineTo(0, -19);
      ctx.moveTo(-6, -19);
      ctx.lineTo(6, -19);
      ctx.moveTo(-3.5, -14);
      ctx.lineTo(3.5, -14);
      ctx.stroke();

      // SafeDock VDGS indicator unit ahead of nosewheel stop bar
      if (this.camera.zoom >= 0.48) {
        ctx.fillStyle = '#0F172A';
        ctx.fillRect(-3.4, -26, 6.8, 3.0);
        ctx.fillStyle = isOccupied ? '#10B981' : '#F59E0B';
        ctx.fillRect(-2.2, -25.2, 4.4, 1.3);
      }

      // Crisp upright apron stand number placard (e.g. 233, 120, 511)
      if (this.camera.zoom >= 0.44) {
        ctx.save();
        ctx.translate(0, 27.8);
        ctx.rotate(-rad);
        ctx.fillStyle = palette.isDark ? 'rgba(15, 23, 42, 0.85)' : 'rgba(15, 23, 42, 0.72)';
        ctx.fillRect(-8.5, -4.2, 17, 8.4);
        ctx.fillStyle = '#FACC15';
        ctx.font = 'bold 6.8px monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(g.id, 0, 0);
        ctx.restore();
      }

      ctx.restore();
    }

    // 3b. ICAO Pattern A Hold-Short Bars + Alternating Amber Runway Guard ("Wig-Wag") Lights
    const wigPhase = Math.floor(timeSec * 2) % 2;
    for (const bar of HOLD_SHORT_BARS) {
      const barRad = (bar.headingDeg * Math.PI) / 180;
      const halfW = bar.width * 0.5;
      ctx.save();
      ctx.translate(bar.x, bar.y);
      ctx.scale(1, -1);
      ctx.rotate(barRad);

      // Two solid yellow bars on holding (taxiway, +Y) side
      ctx.strokeStyle = palette.isDark ? '#F59E0B' : '#FACC15';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(-halfW, 1.8);
      ctx.lineTo(halfW, 1.8);
      ctx.moveTo(-halfW, 3.8);
      ctx.lineTo(halfW, 3.8);
      ctx.stroke();

      // Two dashed yellow bars on runway (-Y) side
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(-halfW, -0.4);
      ctx.lineTo(halfW, -0.4);
      ctx.moveTo(-halfW, -2.4);
      ctx.lineTo(halfW, -2.4);
      ctx.stroke();
      ctx.setLineDash([]);

      // Alternating amber runway guard lights on both edges of hold bar
      if (this.camera.zoom >= 0.35 || isLowVis) {
        for (const sideIdx of [0, 1]) {
          const lx = sideIdx === 0 ? -halfW - 2.6 : halfW + 2.6;
          const isLit = sideIdx === wigPhase;
          ctx.fillStyle = '#1E293B';
          ctx.fillRect(lx - 1.8, -1.8, 3.6, 3.6);
          if (isLit && isLowVis) {
            ctx.fillStyle = 'rgba(251, 191, 36, 0.42)';
            ctx.beginPath();
            ctx.arc(lx, 0, 4.8, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.fillStyle = isLit
            ? '#FBBF24'
            : palette.isDark
              ? 'rgba(120, 53, 15, 0.55)'
              : 'rgba(180, 83, 9, 0.35)';
          ctx.beginPath();
          ctx.arc(lx, 0, isLit ? (isLowVis ? 2.6 : 2.1) : 1.3, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      ctx.restore();
    }

    // 4. Crisp taxiway ref labels at medium/close zoom (viewport-culled)
    if (this.camera.zoom >= 0.38 && indexedTaxiways.length > 0) {
      const seenLabels = new Set<string>();
      ctx.save();
      ctx.font = 'bold 13px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const item of indexedTaxiways) {
        const ref = item.taxiway.ref;
        if (!ref || seenLabels.has(ref)) continue;
        if (!boundsIntersect(item.bounds, viewport, 120)) continue;
        seenLabels.add(ref);
        const mid = item.midPoint;
        ctx.save();
        ctx.translate(mid.x, mid.y);
        ctx.scale(1, -1);
        ctx.fillStyle = palette.isDark ? 'rgba(15, 23, 42, 0.85)' : 'rgba(255, 255, 255, 0.85)';
        ctx.fillRect(-13, -8, 26, 16);
        ctx.fillStyle = '#D97706';
        ctx.fillText(ref, 0, 0);
        ctx.restore();
      }
      ctx.restore();
    }
  }

  private drawRunways(
    ctx: CanvasRenderingContext2D,
    palette: WorldPalette,
    flow: RunwayFlow,
    timeSec: number,
    isLowVis: boolean,
    singleRunwayMode: boolean,
  ): void {
    const eastRunwayId = RUNWAYS[0]?.id ?? '18L/36R';
    const westRunwayId = RUNWAYS[1]?.id ?? '18R/36L';

    for (const rwy of RUNWAYS) {
      const dx = rwy.southEnd.x - rwy.northEnd.x;
      const dy = rwy.southEnd.y - rwy.northEnd.y;
      const len = Math.hypot(dx, dy);
      const midX = (rwy.northEnd.x + rwy.southEnd.x) / 2;
      const midY = (rwy.northEnd.y + rwy.southEnd.y) / 2;
      const angle = Math.atan2(dx, -dy);
      const isClosedEast = singleRunwayMode && rwy.id === eastRunwayId;
      const isActiveLanding = singleRunwayMode
        ? rwy.id === westRunwayId
        : rwy.id === eastRunwayId;

      ctx.save();
      ctx.translate(midX, midY);
      ctx.rotate(angle);

      ctx.fillStyle = rwy.surface === 'asphalt' ? palette.runwayAsphalt : palette.runwayConcrete;
      ctx.fillRect(-rwy.width / 2, -len / 2, rwy.width, len);

      ctx.strokeStyle = palette.runwayMarking;
      ctx.lineWidth = 1.4;
      ctx.strokeRect(-rwy.width / 2 + 2, -len / 2 + 4, rwy.width - 4, len - 8);

      ctx.strokeStyle = palette.runwayMarking;
      ctx.lineWidth = 2.2;
      ctx.setLineDash([34, 24]);
      ctx.beginPath();
      ctx.moveTo(0, -len / 2 + rwy.displacedSouth + 125);
      ctx.lineTo(0, len / 2 - rwy.displacedNorth - 125);
      ctx.stroke();
      ctx.setLineDash([]);

      // ICAO Threshold Piano Keys, Displaced Chevrons, 3-2-1 TDZ & Aiming Points
      // In unflipped local runway coords: y=-len/2 is South end, y=+len/2 is North end
      const thrSouthY = -len / 2 + rwy.displacedSouth;
      const thrNorthY = len / 2 - rwy.displacedNorth;
      const stripes = rwy.width >= 55 ? 10 : 8;
      const stripeW = (rwy.width - 10) / (stripes * 1.8);

      // Displaced-threshold chevrons (pointing toward threshold bar)
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
      ctx.lineWidth = 1.8;
      for (const endCfg of [
        { dir: 1, startY: -len / 2 + 12, endY: thrSouthY - 8 },
        { dir: -1, startY: len / 2 - 12, endY: thrNorthY + 8 },
      ]) {
        const span = Math.abs(endCfg.endY - endCfg.startY);
        if (span < 35) continue;
        ctx.beginPath();
        for (let s = 20; s < span - 12; s += 34) {
          const cy = endCfg.startY + endCfg.dir * s;
          ctx.moveTo(-7, cy - endCfg.dir * 8);
          ctx.lineTo(0, cy);
          ctx.lineTo(7, cy - endCfg.dir * 8);
        }
        ctx.stroke();
      }

      // Threshold bar + Piano Keys + Aiming Point + 3-2-1 TDZ pairs at both ends
      ctx.fillStyle = palette.runwayMarking;
      for (const endCfg of [
        { dir: 1, thrY: thrSouthY },
        { dir: -1, thrY: thrNorthY },
      ]) {
        const { dir, thrY } = endCfg;
        ctx.fillRect(-rwy.width / 2 + 2, dir === 1 ? thrY - 2 : thrY - 1, rwy.width - 4, 3);
        const keyBase = dir === 1 ? thrY + 6 : thrY - 44;
        for (let s = 0; s < stripes; s++) {
          const sx = -rwy.width / 2 + 6 + s * stripeW * 1.8;
          ctx.fillRect(sx, keyBase, stripeW, 38);
        }

        // TDZ Bar Pairs at 150m (3 bars), 450m (2 bars), 600m (1 bar)
        for (const tdz of [
          { d: 150, count: 3 },
          { d: 450, count: 2 },
          { d: 600, count: 1 },
        ]) {
          const ty = thrY + dir * tdz.d - 11;
          for (const side of [-1, 1]) {
            for (let b = 0; b < tdz.count; b++) {
              const bx = side * (6.5 + b * 3.6) - 1.1;
              ctx.fillRect(bx, ty, 2.2, 22);
            }
          }
        }

        // ICAO Aiming Point wide white blocks at 300m past threshold
        const aimY = thrY + dir * 300 - 22;
        ctx.fillRect(-14, aimY, 6, 44);
        ctx.fillRect(8, aimY, 6, 44);
      }

      // 4-light PAPI units (2 White outboard, 2 Red inboard = on 3.0° glidepath) on active landing runway
      if (isActiveLanding) {
        const isNorthFlow = flow === 'NORTH_36';
        const papiY = isNorthFlow ? thrSouthY + 300 : thrNorthY - 300;
        const innerX = isNorthFlow ? -rwy.width / 2 - 11 : rwy.width / 2 + 11;
        const stepX = isNorthFlow ? -5.5 : 5.5;
        for (let idx = 0; idx < 4; idx++) {
          const lx = innerX + idx * stepX;
          const isRed = idx < 2;
          ctx.fillStyle = '#0F172A';
          ctx.fillRect(lx - 2.3, papiY - 2.3, 4.6, 4.6);
          if (isLowVis || palette.isDark) {
            ctx.fillStyle = isRed
              ? 'rgba(239, 68, 68, 0.38)'
              : 'rgba(255, 255, 255, 0.36)';
            ctx.beginPath();
            ctx.arc(lx, papiY, isLowVis ? 4.4 : 3.2, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.fillStyle = isRed ? '#EF4444' : '#FFFFFF';
          ctx.beginPath();
          ctx.arc(lx, papiY, isLowVis ? 2.2 : 1.8, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Runway Edge, Centerline, Threshold & Approach Lighting (always active at night OR daytime MIST/RAIN/STORM)
      if (!isClosedEast && (palette.isDark || isLowVis)) {
        const edgeGlowR = isLowVis ? 4.6 : 3.0;
        const edgeCoreSize = isLowVis ? 3.2 : 2.5;

        // Runway edge lights
        if (isLowVis) {
          ctx.fillStyle = 'rgba(254, 240, 138, 0.32)';
          for (let y = -len / 2 + 40; y <= len / 2 - 40; y += 65) {
            ctx.beginPath();
            ctx.arc(-rwy.width / 2 - 0.2, y + 1.2, edgeGlowR, 0, Math.PI * 2);
            ctx.arc(rwy.width / 2 + 0.2, y + 1.2, edgeGlowR, 0, Math.PI * 2);
            ctx.fill();
          }
        }
        ctx.fillStyle = isLowVis ? '#FEF9C3' : '#FEF08A';
        for (let y = -len / 2 + 40; y <= len / 2 - 40; y += 65) {
          ctx.fillRect(-rwy.width / 2 - 1.6, y, edgeCoreSize, edgeCoreSize);
          ctx.fillRect(rwy.width / 2 - 1.2, y, edgeCoreSize, edgeCoreSize);
        }

        // Runway centerline lights (ICAO embedded white/warm-white LEDs, boosted in low visibility)
        if (isLowVis) {
          ctx.fillStyle = 'rgba(255, 255, 255, 0.34)';
          for (let y = thrSouthY + 35; y <= thrNorthY - 35; y += 55) {
            ctx.beginPath();
            ctx.arc(0, y, 4.2, 0, Math.PI * 2);
            ctx.fill();
          }
        }
        ctx.fillStyle = isLowVis ? '#FFFFFF' : 'rgba(254, 249, 195, 0.85)';
        for (let y = thrSouthY + 35; y <= thrNorthY - 35; y += 55) {
          ctx.beginPath();
          ctx.arc(0, y, isLowVis ? 2.1 : 1.35, 0, Math.PI * 2);
          ctx.fill();
        }

        // Active landing runway threshold green bar + ALS approach barrettes + sequenced flashing "rabbit"
        if (isActiveLanding) {
          const approachSide = flow === 'NORTH_36' ? -1 : 1;
          const activeThrY = flow === 'NORTH_36' ? thrSouthY : thrNorthY;

          // Green threshold light row
          ctx.fillStyle = isLowVis ? '#4ADE80' : '#22C55E';
          for (let lx = -rwy.width / 2 + 4; lx <= rwy.width / 2 - 4; lx += 7) {
            ctx.beginPath();
            ctx.arc(lx, activeThrY, isLowVis ? 2.3 : 1.7, 0, Math.PI * 2);
            ctx.fill();
          }

          // 300m approach decision crossbar (especially vivid in low visibility)
          const crossY = approachSide * (len / 2 + 300);
          ctx.strokeStyle = isLowVis
            ? 'rgba(255, 255, 255, 0.85)'
            : 'rgba(254, 240, 138, 0.55)';
          ctx.lineWidth = isLowVis ? 3.2 : 2.0;
          ctx.beginPath();
          ctx.moveTo(-22, crossY);
          ctx.lineTo(22, crossY);
          ctx.stroke();

          // Approach centerline light bars + sequenced flashing rabbit strobe
          const rabbitStep = Math.floor(timeSec * 12) % 10;
          for (let k = 0; k < 10; k++) {
            const ly = approachSide * (len / 2 + 40 + (9 - k) * 45);
            const isRabbit = k === rabbitStep;

            if (isLowVis || isRabbit) {
              ctx.fillStyle = isRabbit
                ? isLowVis
                  ? 'rgba(255, 255, 255, 0.55)'
                  : 'rgba(255, 255, 255, 0.35)'
                : 'rgba(254, 240, 138, 0.34)';
              ctx.beginPath();
              ctx.arc(0, ly, isRabbit ? (isLowVis ? 11.5 : 8.0) : 5.4, 0, Math.PI * 2);
              ctx.fill();
            }

            ctx.fillStyle = isRabbit
              ? '#FFFFFF'
              : isLowVis
                ? 'rgba(254, 240, 138, 0.92)'
                : 'rgba(254, 240, 138, 0.42)';
            ctx.beginPath();
            ctx.arc(0, ly, isRabbit ? (isLowVis ? 5.6 : 4.5) : isLowVis ? 3.1 : 2.2, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }

      // Runway designators rotated upright in camera view (remember scale(1,-1) mirrors local Y!)
      ctx.save();
      ctx.scale(1, -1);
      ctx.fillStyle = palette.runwayMarking;
      ctx.font = 'bold 20px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(rwy.northId, 0, -(thrNorthY - 76));
      ctx.fillText(rwy.southId, 0, -(thrSouthY + 76));
      ctx.restore();

      // Single-runway drill: ICAO closed-runway aviation yellow "X" markings at east runway (RUNWAYS[0]) N/S entrances
      if (isClosedEast) {
        ctx.save();
        ctx.lineCap = 'square';
        const xHalfW = Math.min(18, rwy.width * 0.4);
        const xHalfH = 34;
        const closedCentersY = [thrSouthY + 62, 0, thrNorthY - 62];
        for (const cy of closedCentersY) {
          // Dark high-contrast outline
          ctx.strokeStyle = 'rgba(15, 23, 42, 0.9)';
          ctx.lineWidth = 11.5;
          ctx.beginPath();
          ctx.moveTo(-xHalfW, cy - xHalfH);
          ctx.lineTo(xHalfW, cy + xHalfH);
          ctx.moveTo(xHalfW, cy - xHalfH);
          ctx.lineTo(-xHalfW, cy + xHalfH);
          ctx.stroke();

          // ICAO Aviation Yellow X fill
          ctx.strokeStyle = '#FACC15';
          ctx.lineWidth = 7.2;
          ctx.beginPath();
          ctx.moveTo(-xHalfW, cy - xHalfH);
          ctx.lineTo(xHalfW, cy + xHalfH);
          ctx.moveTo(xHalfW, cy - xHalfH);
          ctx.lineTo(-xHalfW, cy + xHalfH);
          ctx.stroke();
        }
        ctx.restore();
      }

      ctx.restore();
    }
  }

  private drawRoadCar(
    ctx: CanvasRenderingContext2D,
    car: RoadVehicle,
    isDark: boolean,
  ): void {
    ctx.save();
    ctx.translate(car.x, car.y);
    ctx.scale(1, -1);
    ctx.rotate((car.heading * Math.PI) / 180);
    ctx.fillStyle = car.color;
    ctx.fillRect(-3.0, -5.2, 6.0, 10.4);
    if (isDark) {
      ctx.fillStyle = 'rgba(254, 240, 138, 0.8)';
      ctx.fillRect(-2.3, -7.2, 1.7, 2.0);
      ctx.fillRect(0.6, -7.2, 1.7, 2.0);
      ctx.fillStyle = 'rgba(239, 68, 68, 0.85)';
      ctx.fillRect(-2.3, 5.2, 1.7, 1.8);
      ctx.fillRect(0.6, 5.2, 1.7, 1.8);
    }
    ctx.restore();
  }

  private drawHighwaysAndTraffic(
    ctx: CanvasRenderingContext2D,
    transit: HongqiaoTransitSimulator,
    palette: WorldPalette,
    viewport: WorldBounds,
    selectedId: string | null,
  ): void {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const hasOsmRoads = OSM_ROADS.length > 0;
    const roadBuckets = hasOsmRoads ? getRoadBuckets() : null;
    const groundDeck = palette.isDark ? '#1D293B' : '#8E9BAE';
    const groundCurb = palette.isDark ? '#334155' : '#64748B';

    if (roadBuckets) {
      // Pass 1: Underground / sunken tunnel links
      ctx.save();
      ctx.strokeStyle = palette.isDark ? 'rgba(15, 23, 42, 0.72)' : 'rgba(71, 85, 105, 0.32)';
      ctx.lineWidth = 8.5;
      ctx.setLineDash([8, 6]);
      strokeVisibleRoads(ctx, roadBuckets.tunnel, viewport, 80);
      ctx.setLineDash([]);
      ctx.restore();

      // Pass 2: Ground urban arterial network (tertiary -> secondary -> primary)
      const groundGroups = [
        { list: roadBuckets.gTertiary, width: 7.5, dash: false },
        { list: roadBuckets.gSecondary, width: 10.5, dash: true },
        { list: roadBuckets.gPrimary, width: 13.5, dash: true },
      ];
      for (const grp of groundGroups) {
        ctx.strokeStyle = groundCurb;
        ctx.lineWidth = grp.width + 2.4;
        strokeVisibleRoads(ctx, grp.list, viewport, 80);

        ctx.strokeStyle = groundDeck;
        ctx.lineWidth = grp.width;
        strokeVisibleRoads(ctx, grp.list, viewport, 80);

        if (grp.dash) {
          ctx.strokeStyle = palette.isDark ? 'rgba(226, 232, 240, 0.25)' : 'rgba(255, 255, 255, 0.45)';
          ctx.lineWidth = 0.9;
          ctx.setLineDash([9, 9]);
          strokeVisibleRoads(ctx, grp.list, viewport, 80);
          ctx.setLineDash([]);
        }
      }
    } else {
      for (const hw of HIGHWAYS) {
        ctx.strokeStyle = palette.highwayEdge;
        ctx.lineWidth = hw.width + 4;
        ctx.beginPath();
        hw.points.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
        ctx.stroke();

        ctx.strokeStyle = palette.highwayBg;
        ctx.lineWidth = hw.width;
        ctx.beginPath();
        hw.points.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
        ctx.stroke();
      }
    }

    // Pass 3: Ground vehicles
    for (const car of transit.roadVehicles) {
      if (!car.elevated) this.drawRoadCar(ctx, car, palette.isDark);
    }

    // Bus Hub Terminal Pads (东交通中心 / 西交通中心 / T1公交站)
    for (const hub of BUS_HUBS) {
      ctx.save();
      ctx.translate(hub.pos.x, hub.pos.y);
      ctx.fillStyle = palette.isDark ? 'rgba(15, 23, 42, 0.85)' : 'rgba(241, 245, 249, 0.9)';
      ctx.strokeStyle = hub.color;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.roundRect(-26, -15, 52, 30, 6);
      ctx.fill();
      ctx.stroke();

      ctx.strokeStyle = palette.isDark ? 'rgba(255, 255, 255, 0.2)' : 'rgba(15, 23, 42, 0.16)';
      ctx.lineWidth = 1.2;
      for (let bx = -14; bx <= 14; bx += 14) {
        ctx.beginPath();
        ctx.moveTo(bx, -10);
        ctx.lineTo(bx, 10);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Hub Buses (scale(1,-1) BEFORE rotate!)
    for (const bus of transit.hubBuses) {
      ctx.save();
      ctx.translate(bus.x, bus.y);
      ctx.scale(1, -1);
      ctx.rotate((bus.heading * Math.PI) / 180);

      const isSelected = bus.id === selectedId;
      const halfW = 4.2;
      const halfL = bus.isAirportExpress ? 12 : 10;

      if (isSelected) {
        ctx.strokeStyle = '#38BDF8';
        ctx.lineWidth = Math.max(1.5, 2.2 / this.camera.zoom);
        ctx.strokeRect(-halfW - 3.5, -halfL - 3.5, (halfW + 3.5) * 2, (halfL + 3.5) * 2);
      }

      // Drop shadow
      ctx.fillStyle = palette.isDark ? 'rgba(0, 0, 0, 0.45)' : 'rgba(15, 23, 42, 0.22)';
      ctx.fillRect(-halfW + 1.5, -halfL + 1.5, halfW * 2, halfL * 2);

      // Coach body
      ctx.fillStyle = bus.isNight ? '#1E293B' : '#F8FAFC';
      ctx.strokeStyle = bus.color;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.roundRect(-halfW, -halfL, halfW * 2, halfL * 2, 2);
      ctx.fill();
      ctx.stroke();

      // Route stripe
      ctx.fillStyle = bus.color;
      ctx.fillRect(-halfW + 0.8, -halfL + 3.4, halfW * 2 - 1.6, halfL * 1.45);

      // Windshield (-Y is front)
      ctx.fillStyle = '#0F172A';
      ctx.fillRect(-halfW + 1.0, -halfL + 0.8, halfW * 2 - 2.0, 2.4);

      // Roof AC pods
      ctx.fillStyle = bus.isNight ? '#475569' : '#CBD5E1';
      ctx.fillRect(-2.1, -3.5, 4.2, 3.6);
      ctx.fillRect(-2.1, 2.4, 4.2, 3.6);

      // Headlights & beam
      if (palette.isDark || bus.isNight) {
        const beam = ctx.createLinearGradient(0, -halfL, 0, -halfL - 24);
        beam.addColorStop(0, 'rgba(254, 240, 138, 0.5)');
        beam.addColorStop(1, 'rgba(254, 240, 138, 0)');
        ctx.fillStyle = beam;
        ctx.beginPath();
        ctx.moveTo(-halfW + 0.8, -halfL);
        ctx.lineTo(-halfW - 4, -halfL - 24);
        ctx.lineTo(halfW + 4, -halfL - 24);
        ctx.lineTo(halfW - 0.8, -halfL);
        ctx.closePath();
        ctx.fill();
      }
      ctx.fillStyle = '#FEF08A';
      ctx.fillRect(-halfW + 0.8, -halfL - 0.8, 1.8, 1.2);
      ctx.fillRect(halfW - 2.6, -halfL - 0.8, 1.8, 1.2);

      ctx.fillStyle = '#EF4444';
      ctx.fillRect(-halfW + 0.8, halfL - 0.4, 1.8, 1.1);
      ctx.fillRect(halfW - 2.6, halfL - 0.4, 1.8, 1.1);

      ctx.restore();
    }

    // T2 Taxi queue bay
    ctx.fillStyle = palette.isDark ? '#1E293B' : '#CBD5E1';
    ctx.fillRect(-1125, -730, 62, 180);
    for (const taxi of transit.queueTaxis) {
      ctx.fillStyle = taxi.color;
      ctx.fillRect(taxi.x - 3.2, taxi.y - 5.2, 6.4, 10.4);
    }

    // Real ground intersection traffic signals
    const lightColor =
      transit.trafficLightPhase === 'NS_GREEN'
        ? '#22C55E'
        : transit.trafficLightPhase === 'YELLOW'
          ? '#FACC15'
          : '#EF4444';
    for (const tl of TRAFFIC_LIGHTS) {
      ctx.fillStyle = '#0F172A';
      ctx.beginPath();
      ctx.roundRect(tl.x - 10, tl.y - 4, 20, 8, 3);
      ctx.fill();
      ctx.fillStyle = lightColor;
      ctx.beginPath();
      ctx.arc(tl.x - 5, tl.y, 2.5, 0, Math.PI * 2);
      ctx.arc(tl.x + 5, tl.y, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Pass 4: Elevated Interchange Ramps & Expressways (with SE viaduct drop shadow)
    if (roadBuckets) {
      const elevatedGroups = [
        { list: roadBuckets.ramps, width: 9.5, dash: false },
        { list: roadBuckets.trunk, width: 15, dash: true },
        { list: roadBuckets.motorway, width: 17.5, dash: true },
      ];
      for (const grp of elevatedGroups) {
        if (grp.list.length === 0) continue;
        // Drop shadow
        ctx.save();
        ctx.translate(5, -5);
        ctx.strokeStyle = palette.isDark ? 'rgba(0, 0, 0, 0.56)' : 'rgba(15, 23, 42, 0.28)';
        ctx.lineWidth = grp.width + 4.5;
        strokeVisibleRoads(ctx, grp.list, viewport, 80);
        ctx.restore();

        // Viaduct concrete parapet edge
        ctx.strokeStyle = palette.highwayEdge;
        ctx.lineWidth = grp.width + 3.2;
        strokeVisibleRoads(ctx, grp.list, viewport, 80);

        // Viaduct asphalt deck
        ctx.strokeStyle = palette.highwayBg;
        ctx.lineWidth = grp.width;
        strokeVisibleRoads(ctx, grp.list, viewport, 80);

        // Center divider / lane dash
        if (grp.dash) {
          ctx.strokeStyle = 'rgba(253, 224, 71, 0.52)';
          ctx.lineWidth = 1.1;
          ctx.setLineDash([12, 12]);
          strokeVisibleRoads(ctx, grp.list, viewport, 80);
          ctx.setLineDash([]);
        }
      }
    }

    // Pass 5: Elevated Expressway Vehicles on top of viaduct decks
    for (const car of transit.roadVehicles) {
      if (car.elevated) this.drawRoadCar(ctx, car, palette.isDark);
    }

    ctx.restore();
  }

  private drawRailAndTrains(
    ctx: CanvasRenderingContext2D,
    transit: HongqiaoTransitSimulator,
    palette: WorldPalette,
    viewport: WorldBounds,
    selectedId: string | null,
  ): void {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const visibleRails = getIndexedRailLines().filter((item) =>
      boundsIntersect(item.bounds, viewport, 120),
    );

    // 1. Real OSM Rail Corridor Ballast Bed (viewport-culled)
    ctx.strokeStyle = palette.railBed;
    for (const item of visibleRails) {
      const rail = item.rail;
      if (rail.kind === 'hsr_yard') continue;
      ctx.lineWidth = rail.kind === 'hsr_main' ? 10 : 8;
      ctx.beginPath();
      rail.points.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.stroke();
    }

    // 2. Station Platform Strips along RAIL_TRACKS
    ctx.strokeStyle = palette.isDark ? 'rgba(71, 85, 105, 0.35)' : 'rgba(148, 163, 184, 0.38)';
    ctx.lineWidth = 6;
    for (const track of RAIL_TRACKS) {
      ctx.beginPath();
      track.points.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.stroke();
    }

    // 3. Real OSM Rail Steel Tracks (yard -> platform -> main, viewport-culled)
    const yardRails = visibleRails.filter((item) => item.rail.kind === 'hsr_yard');
    const platformRails = visibleRails.filter((item) => item.rail.kind === 'hsr_platform');
    const mainRails = visibleRails.filter((item) => item.rail.kind === 'hsr_main');

    ctx.strokeStyle = palette.isDark ? '#475569' : '#64748B';
    ctx.lineWidth = 1.0;
    for (const item of yardRails) {
      const pts = item.rail.points;
      ctx.beginPath();
      pts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.stroke();
    }

    ctx.strokeStyle = palette.isDark ? '#64748B' : '#475569';
    ctx.lineWidth = 1.6;
    for (const item of platformRails) {
      const pts = item.rail.points;
      ctx.beginPath();
      pts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.stroke();
    }

    ctx.strokeStyle = palette.isDark ? '#94A3B8' : '#334155';
    ctx.lineWidth = 2.4;
    for (const item of mainRails) {
      const pts = item.rail.points;
      ctx.beginPath();
      pts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.stroke();
    }

    // Track center rail sheen on main lines
    ctx.strokeStyle = palette.isDark ? 'rgba(226, 232, 240, 0.35)' : 'rgba(255, 255, 255, 0.45)';
    ctx.lineWidth = 0.7;
    for (const item of mainRails) {
      const pts = item.rail.points;
      ctx.beginPath();
      pts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.stroke();
    }

    // 4. Articulated 8-car & 16-car HSR Trains (scale(1,-1) BEFORE rotate!)
    for (const train of transit.hsrTrains) {
      ctx.save();
      ctx.translate(train.x, train.y);
      ctx.scale(1, -1);
      ctx.rotate((train.heading * Math.PI) / 180);

      const isSelected = train.id === selectedId;
      const carCount = train.carCount === 16 ? 16 : 8;
      const carLen = 21;
      const gap = 2.2;
      const totalLen = carCount * (carLen + gap) - gap;
      const startY = -totalLen / 2;
      const endY = startY + totalLen;
      const livery = resolveHsrLivery(train.emuModel, train.emuNos, train.model);

      if (isSelected) {
        ctx.strokeStyle = '#F59E0B';
        ctx.lineWidth = Math.max(2, 2.5 / this.camera.zoom);
        ctx.strokeRect(-11, startY - 8, 22, totalLen + 16);
      }

      // Coupler gangways along the consist
      ctx.fillStyle = '#334155';
      ctx.fillRect(-3.6, startY + 2, 7.2, totalLen - 4);

      for (let c = 0; c < carCount; c++) {
        const cy = startY + c * (carLen + gap);
        ctx.fillStyle = livery.body;
        ctx.strokeStyle = 'rgba(15, 23, 42, 0.38)';
        ctx.lineWidth = 0.7;
        ctx.fillRect(-5.4, cy, 10.8, carLen);
        ctx.strokeRect(-5.4, cy, 10.8, carLen);

        // Twin flank livery waist stripes & dark window trim
        ctx.fillStyle = livery.stripe;
        ctx.fillRect(-5.1, cy + 0.8, 1.5, carLen - 1.6);
        ctx.fillRect(3.6, cy + 0.8, 1.5, carLen - 1.6);

        ctx.fillStyle = livery.windowTrim;
        ctx.fillRect(-3.4, cy + 1.4, 0.7, carLen - 2.8);
        ctx.fillRect(2.7, cy + 1.4, 0.7, carLen - 2.8);

        // Roof spine & secondary stripe
        ctx.fillStyle = livery.roofTrim;
        ctx.fillRect(-2.2, cy + 1.2, 4.4, carLen - 2.4);
        ctx.fillStyle = livery.secondaryStripe;
        ctx.fillRect(-0.85, cy + 0.8, 1.7, carLen - 1.6);

        // Diamond pantograph wireframes on power cars
        const hasPantograph = c === 1 || c === 6 || (carCount === 16 && (c === 9 || c === 14));
        if (hasPantograph) {
          ctx.strokeStyle = '#0F172A';
          ctx.lineWidth = 0.85;
          const py = cy + carLen * 0.5;
          ctx.beginPath();
          ctx.moveTo(0, py - 3.6);
          ctx.lineTo(3.2, py);
          ctx.lineTo(0, py + 3.6);
          ctx.lineTo(-3.2, py);
          ctx.closePath();
          ctx.stroke();
        }

        // Distinguish 8+8 coupled double-nose seam vs continuous 16-car consist
        if (carCount === 16 && c === 7) {
          ctx.fillStyle = livery.hasDoubleNoseCoupler ? livery.nose : '#475569';
          ctx.fillRect(-4.6, cy + carLen - 0.6, 9.2, gap + 1.2);
          if (livery.hasDoubleNoseCoupler) {
            ctx.fillStyle = '#0F172A';
            ctx.fillRect(-3.0, cy + carLen - 0.1, 6.0, 1.0);
          }
        }
      }

      // Front aerodynamic nose cone (-Y is forward) & rear tail nose (+Y)
      ctx.fillStyle = livery.nose;
      ctx.beginPath();
      ctx.arc(0, startY, 5.2, Math.PI, 0);
      ctx.fill();

      ctx.fillStyle = livery.nose;
      ctx.beginPath();
      ctx.arc(0, endY, 5.0, 0, Math.PI);
      ctx.fill();

      // Nose livery accent
      ctx.fillStyle = livery.stripe;
      ctx.fillRect(-1.1, startY - 4.6, 2.2, 4.6);

      // Windshield on front cab
      ctx.fillStyle = '#0F172A';
      ctx.fillRect(-3.2, startY - 1.8, 6.4, 2.6);

      // Tail marker lamps
      ctx.fillStyle = '#EF4444';
      ctx.fillRect(-3.5, endY + 1.5, 1.8, 1.5);
      ctx.fillRect(1.7, endY + 1.5, 1.8, 1.5);

      // Headlight cone when moving / arriving / departing
      if (train.status !== 'BOARDING') {
        const beamLen = palette.isDark ? 78 : 38;
        const headAlpha = palette.isDark ? 0.52 : 0.25;
        const headGrad = ctx.createLinearGradient(0, startY, 0, startY - beamLen);
        headGrad.addColorStop(0, `rgba(254, 249, 195, ${headAlpha})`);
        headGrad.addColorStop(1, 'rgba(254, 249, 195, 0)');
        ctx.fillStyle = headGrad;
        ctx.beginPath();
        ctx.moveTo(-3.8, startY - 2);
        ctx.lineTo(-18, startY - beamLen);
        ctx.lineTo(18, startY - beamLen);
        ctx.lineTo(3.8, startY - 2);
        ctx.closePath();
        ctx.fill();
      }

      ctx.restore();
    }
    ctx.restore();
  }

  private drawSolidBuildings(
    ctx: CanvasRenderingContext2D,
    palette: WorldPalette,
    viewport: WorldBounds,
    timeSec: number,
  ): void {
    const solidBuildings = getCachedSolidBuildings();
    for (const cb of solidBuildings) {
      if (!boundsIntersect(cb.bounds, viewport, 120)) continue;
      const b = cb.building;

      // Directional SE Drop Shadow (precomputed Path2D with evenodd holes support)
      ctx.fillStyle = palette.buildingShadow;
      ctx.fill(cb.shadowPath, 'evenodd');

      // Architectural roof fill
      let fill = palette.terminalRoof;
      let alpha = 1;
      if (b.kind === 'station') {
        fill = palette.stationRoof;
        alpha = 0.88;
      } else if (b.kind === 'hub') {
        fill = palette.hubRoof;
      } else if (b.kind === 'bus_station') {
        fill = palette.isDark ? '#273549' : '#DCE5F0';
      } else if (b.kind === 'hangar') {
        fill = palette.isDark ? '#2B3B52' : '#D5DEE9';
      } else if (b.kind === 'fbo') {
        fill = palette.isDark ? '#323E54' : '#EDE6DC';
      } else if (b.kind === 'tower') {
        fill = palette.isDark ? '#334155' : '#FFFFFF';
      }

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = fill;
      ctx.fill(cb.fillPath, 'evenodd');
      ctx.globalAlpha = 1;

      // Clipped structural skylight / truss ribbing inside cached footprint
      const { bounds, cx, cy } = cb;
      const spanX = bounds.maxX - bounds.minX;
      const spanY = bounds.maxY - bounds.minY;

      if (
        b.kind === 'terminal' ||
        b.kind === 'station' ||
        b.kind === 'hub' ||
        b.kind === 'bus_station' ||
        b.kind === 'hangar'
      ) {
        ctx.save();
        ctx.clip(cb.fillPath, 'evenodd');

        if (b.kind === 'hub') {
          ctx.fillStyle = palette.isDark
            ? 'rgba(56, 189, 248, 0.14)'
            : 'rgba(186, 230, 253, 0.42)';
          ctx.fillRect(bounds.minX, bounds.minY, spanX, spanY);
        }

        ctx.strokeStyle =
          b.kind === 'station' ? palette.stationRib : palette.terminalRib;
        ctx.lineWidth = b.kind === 'station' ? 2.2 : 1.6;
        const step = b.kind === 'hangar' ? 18 : 34;
        ctx.beginPath();
        if (spanX > spanY) {
          for (let x = bounds.minX + step; x < bounds.maxX; x += step) {
            ctx.moveTo(x, bounds.minY);
            ctx.lineTo(x, bounds.maxY);
          }
        } else {
          for (let y = bounds.minY + step; y < bounds.maxY; y += step) {
            ctx.moveTo(bounds.minX, y);
            ctx.lineTo(bounds.maxX, y);
          }
        }
        ctx.stroke();

        // Terminal glass skylight band
        if (b.kind === 'terminal' && b.areaM2 > 40000) {
          ctx.fillStyle = palette.isDark
            ? 'rgba(56, 189, 248, 0.11)'
            : 'rgba(186, 230, 253, 0.35)';
          ctx.fillRect(cx - spanX * 0.25, cy - spanY * 0.32, spanX * 0.5, spanY * 0.64);
        }
        ctx.restore();
      }

      // Crisp architectural outline
      ctx.strokeStyle =
        b.kind === 'fbo'
          ? 'rgba(217, 119, 6, 0.55)'
          : palette.isDark
            ? 'rgba(148, 163, 184, 0.4)'
            : 'rgba(15, 23, 42, 0.22)';
      ctx.lineWidth = b.kind === 'fbo' ? 1.8 : 1.5;
      ctx.stroke(cb.fillPath);

      // Tower spire & radar sweep
      if (b.kind === 'tower') {
        ctx.fillStyle = palette.isDark ? '#38BDF8' : '#0EA5E9';
        ctx.beginPath();
        ctx.arc(cx, cy, 11, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = palette.isDark ? 'rgba(56, 189, 248, 0.55)' : 'rgba(14, 165, 233, 0.45)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(cx, cy, 16, 0, Math.PI * 2);
        ctx.stroke();

        const ang = timeSec * 1.9;
        ctx.strokeStyle = '#FACC15';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx + Math.cos(ang) * 16, cy + Math.sin(ang) * 16);
        ctx.stroke();
      }

      ctx.restore();
    }
  }

  private drawPlatformCanopies(
    ctx: CanvasRenderingContext2D,
    palette: WorldPalette,
    viewport: WorldBounds,
  ): void {
    const canopies = getCachedCanopies();
    for (const cb of canopies) {
      if (!boundsIntersect(cb.bounds, viewport, 120)) continue;
      const b = cb.building;

      ctx.save();
      // Semi-transparent glass canopy (~0.40 opacity) so 16 tracks & CR400 trains shine through
      ctx.fillStyle = palette.isDark
        ? 'rgba(56, 189, 248, 0.16)'
        : 'rgba(226, 232, 240, 0.42)';
      ctx.fill(cb.fillPath, 'evenodd');

      // Clipped steel arched roof ribs
      const { bounds } = cb;
      const spanX = bounds.maxX - bounds.minX;
      const spanY = bounds.maxY - bounds.minY;

      ctx.save();
      ctx.clip(cb.fillPath, 'evenodd');

      ctx.strokeStyle = palette.isDark
        ? 'rgba(148, 163, 184, 0.28)'
        : 'rgba(100, 116, 139, 0.34)';
      ctx.lineWidth = 1.4;
      const step = b.areaM2 > 20000 ? 32 : 24;
      ctx.beginPath();
      if (spanX > spanY) {
        for (let x = bounds.minX + step; x < bounds.maxX; x += step) {
          ctx.moveTo(x, bounds.minY);
          ctx.lineTo(x, bounds.maxY);
        }
      } else {
        for (let y = bounds.minY + step; y < bounds.maxY; y += step) {
          ctx.moveTo(bounds.minX, y);
          ctx.lineTo(bounds.maxX, y);
        }
      }
      ctx.stroke();
      ctx.restore();

      ctx.strokeStyle = palette.isDark
        ? 'rgba(125, 211, 252, 0.34)'
        : 'rgba(71, 85, 105, 0.34)';
      ctx.lineWidth = 1.0;
      ctx.stroke(cb.fillPath);

      ctx.restore();
    }
  }

  private drawBridgeSpan(
    ctx: CanvasRenderingContext2D,
    anchor: Point2D,
    target: Point2D,
    extendRatio: number,
    isDark: boolean,
  ): void {
    const dx = target.x - anchor.x;
    const dy = target.y - anchor.y;
    const tipX = anchor.x + dx * extendRatio;
    const tipY = anchor.y + dy * extendRatio;

    // Steel structural casing
    ctx.strokeStyle = isDark ? '#64748B' : '#334155';
    ctx.lineWidth = 4.8;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(anchor.x, anchor.y);
    ctx.lineTo(tipX, tipY);
    ctx.stroke();

    // Inner glazed walkway roof highlight
    ctx.strokeStyle = isDark ? '#CBD5E1' : '#94A3B8';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(anchor.x, anchor.y);
    ctx.lineTo(tipX, tipY);
    ctx.stroke();

    // Articulated bogie wheel carriage at ~72% of active span
    const bogieRatio = Math.max(0.28, extendRatio * 0.72);
    const bx = anchor.x + dx * bogieRatio;
    const by = anchor.y + dy * bogieRatio;
    const len = Math.hypot(dx, dy) || 1;
    const perpX = (-dy / len) * 3.4;
    const perpY = (dx / len) * 3.4;
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(bx - perpX, by - perpY);
    ctx.lineTo(bx + perpX, by + perpY);
    ctx.stroke();

    // Wall rotunda hub + accordion cab seal at tip
    ctx.fillStyle = isDark ? '#94A3B8' : '#475569';
    ctx.beginPath();
    ctx.arc(anchor.x, anchor.y, 3.6, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#1E293B';
    ctx.beginPath();
    ctx.arc(tipX, tipY, 2.9, 0, Math.PI * 2);
    ctx.fill();
  }

  private drawJetbridgesAndParticles(
    ctx: CanvasRenderingContext2D,
    aircraft: AircraftState[],
    particles: SmokeParticle[],
    transit: HongqiaoTransitSimulator,
    palette: WorldPalette,
  ): void {
    const parkedByGate = new Map<string, AircraftState>();
    for (const ac of aircraft) {
      if (ac.phase === 'PARKED') parkedByGate.set(ac.gateId, ac);
    }

    for (const g of GATES) {
      if (g.isRemote || !g.wallAnchor) continue;
      const ac = parkedByGate.get(g.id);
      const rad = (g.parkedHeading * Math.PI) / 180;
      const fwdX = Math.sin(rad);
      const fwdY = Math.cos(rad);
      const leftX = -Math.cos(rad);
      const leftY = Math.sin(rad);

      // Permanent retracted standby bridge resting outside OSM terminal wall toward stand
      const dirX = g.x - g.wallAnchor.x;
      const dirY = g.y - g.wallAnchor.y;
      const dirLen = Math.hypot(dirX, dirY) || 1;
      const retLen = Math.min(15, dirLen * 0.35);
      const retractedTarget = {
        x: g.wallAnchor.x + (dirX / dirLen) * retLen,
        y: g.wallAnchor.y + (dirY / dirLen) * retLen,
      };

      if (ac && ac.hasJetbridge && ac.jetbridgeExtend > 0.02) {
        const spec = AIRCRAFT_SPECS[ac.model];
        const halfLen = spec.lengthM * 0.52;
        const doorLat = (spec.isWidebody ? 3.2 : 2.15) + 0.9;
        const l1Door: Point2D = {
          x: ac.x + fwdX * (halfLen * 0.68) + leftX * doorLat,
          y: ac.y + fwdY * (halfLen * 0.68) + leftY * doorLat,
        };
        const ext = 0.25 + 0.75 * ac.jetbridgeExtend;
        this.drawBridgeSpan(ctx, g.wallAnchor, l1Door, ext, palette.isDark);

        // Dual jetbridge (L2 door) for widebody aircraft, tangent along terminal wall
        if (spec.isWidebody) {
          let tanX = -dirY / dirLen;
          let tanY = dirX / dirLen;
          if (tanX * leftX + tanY * leftY < 0) {
            tanX = -tanX;
            tanY = -tanY;
          }
          const anchor2: Point2D = {
            x: g.wallAnchor.x + tanX * 5.5,
            y: g.wallAnchor.y + tanY * 5.5,
          };
          const l2Door: Point2D = {
            x: ac.x + fwdX * (halfLen * 0.24) + leftX * doorLat,
            y: ac.y + fwdY * (halfLen * 0.24) + leftY * doorLat,
          };
          this.drawBridgeSpan(ctx, anchor2, l2Door, ext, palette.isDark);
        }
      } else {
        this.drawBridgeSpan(ctx, g.wallAnchor, retractedTarget, 1, palette.isDark);
      }

      // Official AVINEX boarding gate badge inside terminal roof edge (green=domestic/T2, blue=T1 intl)
      if (this.camera.zoom >= 0.48 && g.boardGate) {
        const badgeX = g.wallAnchor.x - (dirX / dirLen) * 5.2;
        const badgeY = g.wallAnchor.y - (dirY / dirLen) * 5.2;
        const radius = g.boardGate.length > 2 ? 5.6 : 4.8;
        ctx.save();
        ctx.translate(badgeX, badgeY);
        ctx.scale(1, -1);
        ctx.fillStyle = g.isIntl ? '#1D4ED8' : '#15803D';
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 0.9;
        ctx.beginPath();
        ctx.arc(0, 0, radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#FFFFFF';
        ctx.font = `bold ${g.boardGate.length > 2 ? 4.6 : 5.2}px sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(g.boardGate, 0, 0.2);
        ctx.restore();
      }
    }

    for (const gv of transit.groundVehicles) {
      ctx.save();
      ctx.translate(gv.x, gv.y);
      ctx.scale(1, -1);
      ctx.rotate((gv.heading * Math.PI) / 180);

      if (gv.kind === 'bus') {
        ctx.fillStyle = '#0284C7';
        ctx.fillRect(-3.4, -8, 6.8, 16);
        ctx.fillStyle = '#E0F2FE';
        ctx.fillRect(-2.6, -6, 5.2, 4);
      } else if (gv.kind === 'fuel') {
        ctx.fillStyle = '#DC2626';
        ctx.fillRect(-2.6, -7, 5.2, 4.5);
        ctx.fillStyle = '#E2E8F0';
        ctx.fillRect(-2.8, -2, 5.6, 9);
      } else {
        ctx.fillStyle = '#FACC15';
        ctx.fillRect(-2.2, -5, 4.4, 5.5);
        ctx.fillStyle = '#94A3B8';
        ctx.fillRect(-2, 2, 4, 4.5);
        ctx.fillRect(-2, 8, 4, 4.5);
      }
      if (gv.serviceState === 'SERVICING') {
        ctx.fillStyle = '#F59E0B';
        ctx.beginPath();
        ctx.arc(0, -1, 1.7, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    for (const p of particles) {
      ctx.fillStyle = `rgba(241, 245, 249, ${p.alpha.toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private drawEasterEggDetails(
    ctx: CanvasRenderingContext2D,
    aircraft: AircraftState[],
    discovered: Set<string>,
    timeSec: number,
  ): void {
    const spotterEgg = EASTER_EGGS[0];
    const planeLowNearSpotters = aircraft.some(
      (a) =>
        (a.phase === 'APPROACH' || a.phase === 'LANDING_ROLL' || a.phase === 'TAKEOFF') &&
        Math.hypot(a.x - spotterEgg.pos.x, a.y - spotterEgg.pos.y) < 550,
    );

    ctx.fillStyle = '#334155';
    ctx.fillRect(spotterEgg.pos.x - 18, spotterEgg.pos.y - 10, 36, 20);
    for (let i = 0; i < 4; i++) {
      const sx = spotterEgg.pos.x - 11 + i * 7;
      const sy = spotterEgg.pos.y;
      ctx.fillStyle = i % 2 === 0 ? '#F97316' : '#38BDF8';
      ctx.beginPath();
      ctx.arc(sx, sy, 2.5, 0, Math.PI * 2);
      ctx.fill();

      if (planeLowNearSpotters && Math.sin(timeSec * 16 + i * 2.1) > 0.72) {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
        ctx.beginPath();
        ctx.arc(sx - 3, sy + 3, 5.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    for (const egg of EASTER_EGGS) {
      const isFound = discovered.has(egg.id);
      ctx.strokeStyle = isFound ? 'rgba(34, 197, 94, 0.55)' : 'rgba(245, 158, 11, 0.65)';
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 5]);
      ctx.beginPath();
      ctx.arc(egg.pos.x, egg.pos.y, 26 + Math.sin(timeSec * 2.4) * 2.5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  private drawWorldWeather(
    ctx: CanvasRenderingContext2D,
    dtSec: number,
    metar: MetarData | null,
    palette: WorldPalette,
  ): void {
    const cond = metar?.condition ?? 'CLEAR';
    const windRad = (((metar?.wdir ?? 30) + 180) * Math.PI) / 180;
    const speed = Math.max(8, (metar?.wspdMps ?? 3) * 6);
    const vx = Math.sin(windRad) * speed;
    const vy = Math.cos(windRad) * speed;

    const cloudScale =
      cond === 'MIST' ? 1.8 : cond === 'CLOUDY' || cond === 'RAIN' || cond === 'STORM' ? 1.35 : 0.75;
    for (const c of this.clouds) {
      c.x += vx * dtSec;
      c.y += vy * dtSec;
      if (c.x > 2200) c.x = -2600;
      if (c.x < -2600) c.x = 2200;
      if (c.y > 2400) c.y = -2400;
      if (c.y < -2400) c.y = 2400;

      const alpha = Math.min(0.32, c.alpha * cloudScale);
      const grad = ctx.createRadialGradient(c.x, c.y, 10, c.x, c.y, c.r);
      const rgb = palette.isDark ? '148, 163, 184' : '255, 255, 255';
      grad.addColorStop(0, `rgba(${rgb}, ${alpha.toFixed(3)})`);
      grad.addColorStop(1, `rgba(${rgb}, 0)`);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(c.x, c.y, c.r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private drawScreenRain(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    dtSec: number,
    heavy: boolean,
  ): void {
    ctx.save();
    ctx.strokeStyle = heavy ? 'rgba(186, 230, 253, 0.35)' : 'rgba(186, 230, 253, 0.22)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    for (const r of this.rainDrops) {
      r.y += r.spd * dtSec * (heavy ? 1.45 : 0.95);
      r.x -= 0.12 * dtSec;
      if (r.y > 1) {
        r.y = 0;
        r.x = Math.random();
      }
      if (r.x < 0) r.x = 1;
      const px = r.x * w;
      const py = r.y * h;
      ctx.moveTo(px, py);
      ctx.lineTo(px - 4, py + r.len);
    }
    ctx.stroke();
    ctx.restore();
  }

  private drawScreenLabels(
    ctx: CanvasRenderingContext2D,
    aircraft: AircraftState[],
    transit: HongqiaoTransitSimulator,
    palette: WorldPalette,
    opts: RenderOptions,
  ): void {
    ctx.save();
    ctx.font = '600 11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.textBaseline = 'middle';

    this.stationPillHits = [];
    const placed: { x: number; y: number; w: number; h: number }[] = [];
    const tryPill = (
      cx: number,
      cy: number,
      text: string,
      bg: string,
      border: string,
      fg: string,
    ): { x: number; y: number; w: number; h: number } | null => {
      const w = ctx.measureText(text).width + 14;
      const rect = { x: cx - w / 2, y: cy - 9, w, h: 18 };
      for (const p of placed) {
        if (
          rect.x < p.x + p.w + 2 &&
          p.x < rect.x + rect.w + 2 &&
          rect.y < p.y + p.h + 2 &&
          p.y < rect.y + rect.h + 2
        ) {
          return null;
        }
      }
      placed.push(rect);
      this.drawPill(ctx, cx, cy, text, bg, border, fg);
      return rect;
    };

    // 1. Aircraft tags (selected, GO_AROUND & special liveries win collisions)
    const tagPriority = (ac: AircraftState): number =>
      ac.id === opts.selectedEntityId
        ? 0
        : ac.phase === 'GO_AROUND'
          ? 1
          : ac.isC919Special || ac.specialLivery
            ? 2
            : 3;
    const tagOrder = [...aircraft].sort((a, b) => tagPriority(a) - tagPriority(b));
    for (const ac of tagOrder) {
      const isSpecial = ac.isC919Special || Boolean(ac.specialLivery);
      const isGoAround = ac.phase === 'GO_AROUND';
      if (ac.phase === 'PARKED' && !isSpecial && ac.id !== opts.selectedEntityId && this.camera.zoom < 0.65) {
        continue;
      }
      const sp = this.worldToScreen(ac.x, ac.y);
      const badgeSuffix = ac.isC919Special
        ? 'C919'
        : ac.specialLivery === 'MU_CIIE'
          ? '进博号'
          : ac.specialLivery === 'MU_DISNEY'
            ? '迪士尼'
            : ac.specialLivery === 'HO_PEONY'
              ? '牡丹彩绘'
              : ac.specialLivery === 'BIZJET'
                ? 'G650'
                : ac.model;
      const tag = isGoAround
        ? `⚠ ${ac.flightNumber} 复飞`
        : isSpecial
          ? `★ ${ac.flightNumber} ${badgeSuffix}`
          : `${ac.flightNumber} · ${ac.model}`;
      const bg =
        ac.id === opts.selectedEntityId
          ? 'rgba(14, 165, 233, 0.94)'
          : isGoAround
            ? 'rgba(244, 63, 94, 0.94)'
            : ac.specialLivery === 'MU_CIIE'
              ? 'rgba(219, 39, 119, 0.9)'
              : ac.specialLivery === 'MU_DISNEY'
                ? 'rgba(139, 92, 246, 0.9)'
                : ac.specialLivery === 'HO_PEONY'
                  ? 'rgba(157, 23, 77, 0.9)'
                  : ac.specialLivery === 'BIZJET'
                    ? 'rgba(15, 23, 42, 0.9)'
                    : ac.isC919Special
                      ? 'rgba(245, 158, 11, 0.92)'
                      : palette.pillBg;
      const fg = isGoAround || isSpecial || ac.id === opts.selectedEntityId ? '#FFFFFF' : palette.labelText;
      const border = isGoAround ? '#FDA4AF' : palette.pillBorder;
      tryPill(sp.x, sp.y - 20, tag, bg, border, fg);
    }

    // 2. HSR train tags (selected train gets collision priority)
    if (this.camera.zoom > 0.42 || opts.selectedEntityId) {
      const hsrOrder = [...transit.hsrTrains].sort((a, b) =>
        a.id === opts.selectedEntityId ? -1 : b.id === opts.selectedEntityId ? 1 : 0,
      );
      for (const tr of hsrOrder) {
        const isSel = tr.id === opts.selectedEntityId;
        if (!isSel && (this.camera.zoom <= 0.42 || (this.camera.zoom < 0.55 && tr.status === 'BOARDING'))) {
          continue;
        }
        const sp = this.worldToScreen(tr.x, tr.y);
        const carTag = tr.carCount === 16 ? '16编' : '8编';
        const label = `${tr.trainNo} · ${carTag} ${tr.speedKmh > 0 ? `${Math.round(tr.speedKmh)}km/h` : tr.platform}`;
        const livery = resolveHsrLivery(tr.emuModel, tr.emuNos, tr.model);
        tryPill(
          sp.x,
          sp.y - 18,
          label,
          isSel ? 'rgba(245, 158, 11, 0.94)' : livery.stripe,
          'rgba(255,255,255,0.22)',
          '#FFFFFF',
        );
      }
    }

    // 3. Hub Bus tags (only when road layer is visible)
    if (opts.showRoads) {
      for (const bus of transit.hubBuses) {
        const isSel = bus.id === opts.selectedEntityId;
        if (!isSel && this.camera.zoom < 0.62) continue;
        const sp = this.worldToScreen(bus.x, bus.y);
        const label = `${bus.routeNo} → ${bus.terminus}`;
        tryPill(
          sp.x,
          sp.y - 16,
          label,
          isSel ? 'rgba(14, 165, 233, 0.94)' : bus.color,
          'rgba(255,255,255,0.22)',
          '#FFFFFF',
        );
      }
    }

    // 4. Metro train tags when visible & selected or zoomed in
    if (opts.showMetro) {
      for (const m of transit.metroTrains) {
        const isSel = m.id === opts.selectedEntityId;
        if (!isSel && this.camera.zoom < 0.52) continue;
        const sp = this.worldToScreen(m.x, m.y);
        const label = `${m.lineName} 往${m.terminus}`;
        tryPill(
          sp.x,
          sp.y - 16,
          label,
          isSel ? 'rgba(245, 158, 11, 0.94)' : 'rgba(15, 23, 42, 0.9)',
          m.color,
          '#FFFFFF',
        );
      }
    }

    // 4a. Active interactive air-rail transfer summary badge at route midpoint
    const activeTr = opts.activeTransfer;
    if (activeTr && activeTr.points.length >= 2) {
      const mid = getPolylineMidpoint(activeTr.points);
      const sp = this.worldToScreen(mid.x, mid.y);
      const riskBg =
        activeTr.riskLevel === 'ROSE'
          ? 'rgba(136, 19, 55, 0.95)'
          : activeTr.riskLevel === 'AMBER'
            ? 'rgba(120, 53, 15, 0.95)'
            : 'rgba(6, 78, 59, 0.95)';
      const riskBorder =
        activeTr.riskLevel === 'ROSE'
          ? '#F43F5E'
          : activeTr.riskLevel === 'AMBER'
            ? '#F59E0B'
            : '#22C55E';
      tryPill(
        sp.x,
        sp.y - 16,
        `🚶 ${activeTr.routeSummary} · 约${activeTr.walkMin}分 (${activeTr.riskLabel})`,
        riskBg,
        riskBorder,
        '#FFFFFF',
      );
    }

    // 4b. Transfer Corridor tags
    if (opts.showTransfers) {
      for (const corr of TRANSFER_CORRIDORS) {
        const sp = this.worldToScreen(corr.labelPos.x, corr.labelPos.y);
        tryPill(
          sp.x,
          sp.y,
          `🚶 ${corr.name} · ${corr.walkLabel}`,
          'rgba(15, 23, 42, 0.9)',
          corr.color,
          '#F8FAFC',
        );
      }
    }

    // 4c. Clickable Metro & Bus Station Labels (drawn before generic landmarks so always clickable)
    for (const st of METRO_STATIONS) {
      const isSel = st.id === opts.selectedEntityId;
      const sp = this.worldToScreen(st.markerPos.x, st.markerPos.y);
      const text = `🚇 ${st.shortLabel} · ${st.linesSummary}`;
      const hitRect = tryPill(
        sp.x,
        sp.y - 20,
        text,
        isSel ? 'rgba(245, 158, 11, 0.96)' : 'rgba(15, 23, 42, 0.92)',
        isSel ? '#FDE68A' : '#38BDF8',
        '#FFFFFF',
      );
      if (hitRect) {
        this.stationPillHits.push({ ...hitRect, entity: { kind: 'metro_station', station: st } });
      }
    }

    for (const hub of BUS_HUBS) {
      const isSel = hub.id === opts.selectedEntityId;
      const sp = this.worldToScreen(hub.markerPos.x, hub.markerPos.y);
      const text = `🚌 ${hub.shortLabel}`;
      const hitRect = tryPill(
        sp.x,
        sp.y + 20,
        text,
        isSel ? 'rgba(245, 158, 11, 0.96)' : 'rgba(6, 78, 59, 0.92)',
        isSel ? '#FDE68A' : hub.color,
        '#FFFFFF',
      );
      if (hitRect) {
        this.stationPillHits.push({ ...hitRect, entity: { kind: 'bus_station', hub } });
      }
    }

    // 5. Landmark labels last (including distant NECC Four-Leaf Clover)
    const landmarks = [
      { label: '上海虹桥站 · 16站台30线', x: -1710, y: -220 },
      { label: '虹桥 T2 航站楼', x: -925, y: -220 },
      { label: '虹桥 T1 航站楼', x: 785, y: -200 },
      { label: '公务机基地 FBO', x: -760, y: -1310 },
      { label: '国家会展中心 · 四叶草', x: NECC_CLOVER.center.x, y: NECC_CLOVER.center.y },
      { label: '36L / 18R', x: -275, y: 1310 },
      {
        label: opts.singleRunwayMode ? '36R / 18L · 单跑道演练关闭' : '36R / 18L',
        x: 19,
        y: 1510,
      },
    ];
    for (const lm of landmarks) {
      const sp = this.worldToScreen(lm.x, lm.y);
      tryPill(sp.x, sp.y, lm.label, palette.pillBg, palette.pillBorder, palette.labelText);
    }

    // 6. Road network name badges
    if (opts.showRoads && this.camera.zoom >= 0.42) {
      for (const rl of OSM_ROAD_LABELS) {
        const sp = this.worldToScreen(rl.pos.x, rl.pos.y);
        tryPill(
          sp.x,
          sp.y,
          rl.name,
          palette.isDark ? 'rgba(15, 23, 42, 0.8)' : 'rgba(248, 250, 252, 0.85)',
          rl.elevated ? 'rgba(245, 158, 11, 0.55)' : 'rgba(148, 163, 184, 0.45)',
          palette.isDark ? '#CBD5E1' : '#334155',
        );
      }
    }

    ctx.restore();
  }

  private drawPill(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    text: string,
    bg: string,
    border: string,
    fg: string,
  ): void {
    const padX = 7;
    const h = 18;
    const w = ctx.measureText(text).width + padX * 2;
    const x = cx - w / 2;
    const y = cy - h / 2;

    ctx.fillStyle = bg;
    ctx.strokeStyle = border;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 5);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = fg;
    ctx.textAlign = 'center';
    ctx.fillText(text, cx, cy + 0.5);
  }
}
