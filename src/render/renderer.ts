import type { MetarData, RunwayFlow } from '../data/metar';
import type { AircraftState } from '../data/provider';
import type { SmokeParticle } from '../sim/flightSim';
import { GATES, TAXI_SEGMENTS } from '../sim/taxiGraph';
import type { HongqiaoTransitSimulator, HsrTrain } from '../sim/transitSim';
import {
  APRONS,
  BUILDINGS,
  EASTER_EGGS,
  GTC_SKYLIGHTS,
  HIGHWAYS,
  METRO_LINES,
  RAIL_TRACKS,
  RUNWAYS,
  SKYBRIDGES,
  TRAFFIC_LIGHTS,
  type EasterEggLandmark,
  type Point2D,
} from '../world/hongqiaoMap';
import { drawAircraft, drawPushbackTug } from './liveries';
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
  showMetro: boolean;
  showLabels: boolean;
  showWeatherFx: boolean;
  selectedEntityId: string | null;
  discoveredEggs: Set<string>;
  runwayFlow: RunwayFlow;
  metar: MetarData | null;
}

export type PickedEntity =
  | { kind: 'aircraft'; aircraft: AircraftState }
  | { kind: 'hsr'; train: HsrTrain }
  | { kind: 'egg'; egg: EasterEggLandmark };

interface RainDrop {
  x: number;
  y: number;
  len: number;
  spd: number;
}

export class HongqiaoRenderer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  public camera: CameraState;
  private rainDrops: RainDrop[] = [];
  private clouds: { x: number; y: number; r: number; alpha: number }[] = [];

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

  public pickEntityAtScreenPos(
    screenX: number,
    screenY: number,
    aircraft: AircraftState[],
    transit: HongqiaoTransitSimulator,
  ): PickedEntity | null {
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

    // 2. Check HSR trains
    for (const train of transit.hsrTrains) {
      const dx = Math.abs(train.x - w.x);
      const dy = Math.abs(train.y - w.y);
      if (dx < Math.max(20, 18 / this.camera.zoom) && dy < 115) {
        return { kind: 'hsr', train };
      }
    }

    // 3. Check Easter Eggs
    for (const egg of EASTER_EGGS) {
      if (Math.hypot(egg.pos.x - w.x, egg.pos.y - w.y) < Math.max(egg.radius, pickRadius)) {
        return { kind: 'egg', egg };
      }
    }

    return null;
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

    // Smooth camera follow & damping
    if (this.camera.followEntityId) {
      const ac = aircraft.find((a) => a.id === this.camera.followEntityId);
      const tr = transit.hsrTrains.find((t) => t.id === this.camera.followEntityId);
      if (ac) {
        this.camera.targetX = ac.x;
        this.camera.targetY = ac.y;
      } else if (tr) {
        this.camera.targetX = tr.x;
        this.camera.targetY = tr.y;
      } else {
        this.camera.followEntityId = null;
      }
    }

    const damp = 1 - Math.exp(-9 * Math.min(dtSec, 0.05));
    this.camera.x += (this.camera.targetX - this.camera.x) * damp;
    this.camera.y += (this.camera.targetY - this.camera.y) * damp;
    this.camera.zoom += (this.camera.targetZoom - this.camera.zoom) * damp;

    const palette = resolvePalette(opts.timeMode);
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

    // 2. Underground Metro & Airport Link X-Ray
    if (opts.showMetro) {
      this.drawMetroLayer(ctx, transit, palette);
    }

    // 3. Aprons & Taxiways
    this.drawApronsAndTaxiways(ctx, palette);

    // 4. Runways & approach lighting
    this.drawRunways(ctx, palette, opts.runwayFlow, timeSec);

    // 5. Highways, cars & T2 taxi queue
    this.drawHighwaysAndTraffic(ctx, transit, palette);

    // 6. Rail tracks & Fuxing HSR trains
    this.drawRailAndTrains(ctx, transit, palette, opts.selectedEntityId);

    // 7. Terminal & Station buildings with 2.5D shadows
    this.drawBuildings(ctx, palette, timeSec);

    // 8. Jetbridges, ground service vehicles & particles
    this.drawJetbridgesAndParticles(ctx, aircraft, particles, transit, palette);

    // 9. Ground Aircraft (below airborne) + pushback tugs
    const groundPlanes = aircraft.filter((a) => a.phase !== 'APPROACH' && a.phase !== 'CLIMB_OUT');
    const airPlanes = aircraft.filter((a) => a.phase === 'APPROACH' || a.phase === 'CLIMB_OUT');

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

    // 10. Easter Egg spotter flashes & beacons
    this.drawEasterEggDetails(ctx, aircraft, opts.discoveredEggs, timeSec);

    // 11. Airborne Aircraft (above terminals)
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

    // 12. Drifting clouds / mist in world space
    if (opts.showWeatherFx) {
      this.drawWorldWeather(ctx, dtSec, opts.metar, palette);
    }

    ctx.restore(); // exit world transform

    // 13. Screen-space floating labels (sharp crisp typography!)
    if (opts.showLabels) {
      this.drawScreenLabels(ctx, aircraft, transit, palette, opts);
    }

    // 14. Screen-space atmospheric tint & rain streaks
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
    // Airport airfield rectangle
    ctx.fillStyle = palette.turfBg;
    ctx.fillRect(-940, -1900, 1850, 3550);

    // Mowed grass stripes
    ctx.fillStyle = palette.turfStripe;
    for (let y = -1880; y < 1620; y += 120) {
      ctx.fillRect(-940, y, 1850, 56);
    }

    // Hongqiao Hub urban plaza west of T2
    ctx.fillStyle = palette.isDark ? '#141D2D' : '#DCE2E9';
    ctx.fillRect(-2080, -1000, 1080, 1650);
  }

  private drawMetroLayer(
    ctx: CanvasRenderingContext2D,
    transit: HongqiaoTransitSimulator,
    palette: WorldPalette,
  ): void {
    ctx.save();
    for (const line of METRO_LINES) {
      // Soft X-ray outer glow
      ctx.strokeStyle = line.color;
      ctx.globalAlpha = palette.isDark ? 0.32 : 0.25;
      ctx.lineWidth = line.isAirportLink ? 24 : 18;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      line.path.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.stroke();

      // Dashed underground alignment core
      ctx.globalAlpha = 0.85;
      ctx.lineWidth = 4;
      ctx.setLineDash([14, 10]);
      ctx.beginPath();
      line.path.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.stroke();
      ctx.setLineDash([]);

      // Station rings
      for (const st of line.stations) {
        ctx.fillStyle = '#FFFFFF';
        ctx.strokeStyle = line.color;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(st.pos.x, st.pos.y, 12, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }

    // Moving metro trains
    for (const m of transit.metroTrains) {
      ctx.save();
      ctx.translate(m.x, m.y);
      ctx.scale(1, -1);
      ctx.rotate((m.heading * Math.PI) / 180);
      ctx.fillStyle = m.color;
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 1.5;
      ctx.fillRect(-5, -24, 10, 48);
      ctx.strokeRect(-5, -24, 10, 48);
      ctx.restore();
    }
    ctx.restore();
  }

  private drawApronsAndTaxiways(ctx: CanvasRenderingContext2D, palette: WorldPalette): void {
    // Apron slabs
    for (const apron of APRONS) {
      ctx.fillStyle = palette.apronBg;
      ctx.beginPath();
      apron.points.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.closePath();
      ctx.fill();
    }

    // Taxiway asphalt widths
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = palette.taxiwayBg;
    ctx.lineWidth = 28;
    ctx.beginPath();
    for (const seg of TAXI_SEGMENTS) {
      if (seg.isRunwayLink) continue;
      ctx.moveTo(seg.a.x, seg.a.y);
      ctx.lineTo(seg.b.x, seg.b.y);
    }
    ctx.stroke();

    // Runway link stubs
    ctx.lineWidth = 24;
    ctx.beginPath();
    for (const seg of TAXI_SEGMENTS) {
      if (!seg.isRunwayLink) continue;
      ctx.moveTo(seg.a.x, seg.a.y);
      ctx.lineTo(seg.b.x, seg.b.y);
    }
    ctx.stroke();

    // Yellow taxi centerlines
    ctx.strokeStyle = palette.taxiLine;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (const seg of TAXI_SEGMENTS) {
      ctx.moveTo(seg.a.x, seg.a.y);
      ctx.lineTo(seg.b.x, seg.b.y);
    }
    ctx.stroke();

    // Gate parking stand T-marks
    ctx.strokeStyle = palette.isDark ? '#F59E0B' : '#FEF08A';
    ctx.lineWidth = 1.8;
    for (const g of GATES) {
      const dir = g.parkedHeading === 270 ? -1 : 1;
      ctx.beginPath();
      ctx.moveTo(g.x - dir * 16, g.y);
      ctx.lineTo(g.x + dir * 18, g.y);
      ctx.moveTo(g.x + dir * 18, g.y - 9);
      ctx.lineTo(g.x + dir * 18, g.y + 9);
      ctx.stroke();
    }
  }

  private drawRunways(
    ctx: CanvasRenderingContext2D,
    palette: WorldPalette,
    flow: RunwayFlow,
    timeSec: number,
  ): void {
    for (const rwy of RUNWAYS) {
      const dx = rwy.southEnd.x - rwy.northEnd.x;
      const dy = rwy.southEnd.y - rwy.northEnd.y;
      const len = Math.hypot(dx, dy);
      const midX = (rwy.northEnd.x + rwy.southEnd.x) / 2;
      const midY = (rwy.northEnd.y + rwy.southEnd.y) / 2;
      const angle = Math.atan2(dx, -dy);

      ctx.save();
      ctx.translate(midX, midY);
      ctx.rotate(angle);

      // Runway pavement
      ctx.fillStyle = rwy.surface === 'asphalt' ? palette.runwayAsphalt : palette.runwayConcrete;
      ctx.fillRect(-rwy.width / 2, -len / 2, rwy.width, len);

      // Edge lines
      ctx.strokeStyle = palette.runwayMarking;
      ctx.lineWidth = 1.4;
      ctx.strokeRect(-rwy.width / 2 + 2, -len / 2 + 4, rwy.width - 4, len - 8);

      // Centerline dashes
      ctx.strokeStyle = palette.runwayMarking;
      ctx.lineWidth = 2.2;
      ctx.setLineDash([34, 24]);
      ctx.beginPath();
      ctx.moveTo(0, -len / 2 + 120);
      ctx.lineTo(0, len / 2 - 120);
      ctx.stroke();
      ctx.setLineDash([]);

      // Piano-key thresholds (North & South)
      ctx.fillStyle = palette.runwayMarking;
      const stripes = 8;
      const stripeW = (rwy.width - 10) / (stripes * 1.8);
      for (const endSign of [-1, 1]) {
        const baseY = endSign === -1 ? -len / 2 + 20 : len / 2 - 58;
        for (let s = 0; s < stripes; s++) {
          const sx = -rwy.width / 2 + 6 + s * stripeW * 1.8;
          ctx.fillRect(sx, baseY, stripeW, 38);
        }
      }

      // Displaced threshold arrows (300m on 18R/36L)
      if (rwy.displacedNorth > 150) {
        ctx.fillStyle = 'rgba(255,255,255,0.6)';
        for (const offset of [-len / 2 + 95, -len / 2 + 185, len / 2 - 95, len / 2 - 185]) {
          ctx.fillRect(-2, offset - 12, 4, 24);
        }
      }

      // Night runway edge lights & PAPI
      if (palette.isDark) {
        ctx.fillStyle = '#FEF08A';
        for (let y = -len / 2 + 40; y <= len / 2 - 40; y += 65) {
          ctx.fillRect(-rwy.width / 2 - 1.5, y, 2.5, 2.5);
          ctx.fillRect(rwy.width / 2 - 1, y, 2.5, 2.5);
        }

        // Approach rabbit strobe on active landing runway (18L/36R)
        if (rwy.id === '18L/36R') {
          const approachSide = flow === 'NORTH_36' ? -1 : 1; // -1 is South in flipped Y
          const rabbitStep = Math.floor(timeSec * 12) % 10;
          for (let k = 0; k < 10; k++) {
            const ly = approachSide * (len / 2 + 40 + (9 - k) * 45);
            ctx.fillStyle = k === rabbitStep ? '#FFFFFF' : 'rgba(254, 240, 138, 0.35)';
            ctx.beginPath();
            ctx.arc(0, ly, k === rabbitStep ? 4.5 : 2.2, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }

      // Runway numbers painted on asphalt
      ctx.save();
      ctx.scale(1, -1); // flip back for text readability
      ctx.fillStyle = palette.runwayMarking;
      ctx.font = 'bold 20px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(rwy.northId, 0, -len / 2 + 88);
      ctx.fillText(rwy.southId, 0, len / 2 - 74);
      ctx.restore();

      ctx.restore();
    }
  }

  private drawHighwaysAndTraffic(
    ctx: CanvasRenderingContext2D,
    transit: HongqiaoTransitSimulator,
    palette: WorldPalette,
  ): void {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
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

      ctx.strokeStyle = 'rgba(253, 224, 71, 0.55)';
      ctx.lineWidth = 1.2;
      ctx.setLineDash([12, 12]);
      ctx.beginPath();
      hw.points.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Highway vehicles
    for (const car of transit.roadVehicles) {
      ctx.save();
      ctx.translate(car.x, car.y);
      ctx.scale(1, -1);
      ctx.rotate((car.heading * Math.PI) / 180);
      ctx.fillStyle = car.color;
      ctx.fillRect(-3.2, -5.5, 6.4, 11);
      if (palette.isDark) {
        ctx.fillStyle = 'rgba(254, 240, 138, 0.75)';
        ctx.fillRect(-2.4, -7.5, 1.8, 2);
        ctx.fillRect(0.6, -7.5, 1.8, 2);
        ctx.fillStyle = 'rgba(239, 68, 68, 0.8)';
        ctx.fillRect(-2.4, 5.5, 1.8, 1.8);
        ctx.fillRect(0.6, 5.5, 1.8, 1.8);
      }
      ctx.restore();
    }

    // T2 Taxi queue bay
    ctx.fillStyle = palette.isDark ? '#1E293B' : '#CBD5E1';
    ctx.fillRect(-1125, -730, 62, 180);
    for (const taxi of transit.queueTaxis) {
      ctx.fillStyle = taxi.color;
      ctx.fillRect(taxi.x - 3.2, taxi.y - 5.2, 6.4, 10.4);
    }

    // Surface traffic lights along Shenkun Rd
    const lightColor =
      transit.trafficLightPhase === 'NS_GREEN'
        ? '#22C55E'
        : transit.trafficLightPhase === 'YELLOW'
          ? '#FACC15'
          : '#EF4444';
    for (const tl of TRAFFIC_LIGHTS) {
      ctx.fillStyle = '#0F172A';
      ctx.fillRect(tl.x - 14, tl.y - 4, 28, 8);
      ctx.fillStyle = lightColor;
      ctx.beginPath();
      ctx.arc(tl.x - 8, tl.y, 3.2, 0, Math.PI * 2);
      ctx.arc(tl.x + 8, tl.y, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawRailAndTrains(
    ctx: CanvasRenderingContext2D,
    transit: HongqiaoTransitSimulator,
    palette: WorldPalette,
    selectedId: string | null,
  ): void {
    // Rail corridor bed
    ctx.fillStyle = palette.railBed;
    ctx.fillRect(-1935, -780, 465, 1120);

    // 12 Rail tracks
    ctx.strokeStyle = palette.isDark ? '#475569' : '#64748B';
    ctx.lineWidth = 2.6;
    for (const track of RAIL_TRACKS) {
      ctx.beginPath();
      track.points.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.stroke();
    }

    // Articulated 8-car Fuxing HSR trains
    for (const train of transit.hsrTrains) {
      ctx.save();
      ctx.translate(train.x, train.y);
      ctx.scale(1, -1);
      ctx.rotate((train.heading * Math.PI) / 180);

      const isSelected = train.id === selectedId;
      const carCount = 8;
      const carLen = 22;
      const gap = 2.5;
      const totalLen = carCount * (carLen + gap);
      const startY = -totalLen / 2;

      if (isSelected) {
        ctx.strokeStyle = '#F59E0B';
        ctx.lineWidth = 2.5;
        ctx.strokeRect(-11, startY - 6, 22, totalLen + 12);
      }

      const stripeColor = train.model === 'CR400AF' ? '#DC2626' : '#D97706';
      for (let c = 0; c < carCount; c++) {
        const cy = startY + c * (carLen + gap);
        ctx.fillStyle = '#F8FAFC';
        ctx.strokeStyle = 'rgba(15, 23, 42, 0.35)';
        ctx.lineWidth = 0.7;
        ctx.fillRect(-5.5, cy, 11, carLen);
        ctx.strokeRect(-5.5, cy, 11, carLen);

        // Iconic Fuxing crimson / golden stripe
        ctx.fillStyle = stripeColor;
        ctx.fillRect(-1.4, cy + 1, 2.8, carLen - 2);
      }

      // Nose cone & lights
      ctx.fillStyle = stripeColor;
      ctx.beginPath();
      ctx.arc(0, startY, 5.2, Math.PI, 0);
      ctx.fill();

      if (palette.isDark && train.status !== 'BOARDING') {
        const headGrad = ctx.createLinearGradient(0, startY, 0, startY - 70);
        headGrad.addColorStop(0, 'rgba(254, 249, 195, 0.48)');
        headGrad.addColorStop(1, 'rgba(254, 249, 195, 0)');
        ctx.fillStyle = headGrad;
        ctx.beginPath();
        ctx.moveTo(-4, startY);
        ctx.lineTo(-18, startY - 70);
        ctx.lineTo(18, startY - 70);
        ctx.lineTo(4, startY);
        ctx.closePath();
        ctx.fill();
      }

      ctx.restore();
    }
  }

  private drawBuildings(
    ctx: CanvasRenderingContext2D,
    palette: WorldPalette,
    timeSec: number,
  ): void {
    for (const b of BUILDINGS) {
      const sh = 14 * b.heightFactor;

      // Drop shadow (SE)
      ctx.fillStyle = palette.buildingShadow;
      ctx.beginPath();
      b.points.forEach((p, idx) =>
        idx === 0 ? ctx.moveTo(p.x + sh, p.y - sh) : ctx.lineTo(p.x + sh, p.y - sh),
      );
      ctx.closePath();
      ctx.fill();

      // Main roof polygon
      if (b.kind === 'station') {
        ctx.fillStyle = palette.stationRoof;
        ctx.globalAlpha = 0.84; // semi-translucent so platforms subtly peek through
      } else if (b.kind === 'hub') {
        ctx.fillStyle = palette.hubRoof;
      } else if (b.kind === 'service') {
        ctx.fillStyle = palette.isDark ? '#2B3B52' : '#DDE5EF';
      } else if (b.kind === 'tower') {
        ctx.fillStyle = palette.isDark ? '#334155' : '#FFFFFF';
      } else {
        ctx.fillStyle = palette.terminalRoof;
      }

      ctx.strokeStyle = palette.isDark ? 'rgba(148, 163, 184, 0.35)' : 'rgba(15, 23, 42, 0.2)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      b.points.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.stroke();

      // Architectural roof ribbing
      if (b.kind === 'station') {
        ctx.strokeStyle = palette.stationRib;
        ctx.lineWidth = 2.4;
        for (let y = -650; y <= 210; y += 34) {
          ctx.beginPath();
          ctx.moveTo(-1935, y);
          ctx.lineTo(-1445, y);
          ctx.stroke();
        }
      } else if (b.id === 't2-main') {
        ctx.strokeStyle = palette.terminalRib;
        ctx.lineWidth = 2;
        for (let y = -720; y <= 280; y += 45) {
          ctx.beginPath();
          ctx.moveTo(-1015, y);
          ctx.lineTo(-840, y);
          ctx.stroke();
        }
      } else if (b.kind === 'tower') {
        const cx = (b.points[0].x + b.points[2].x) / 2;
        const cy = (b.points[0].y + b.points[2].y) / 2;
        ctx.fillStyle = palette.isDark ? '#38BDF8' : '#0EA5E9';
        ctx.beginPath();
        ctx.arc(cx, cy, 12, 0, Math.PI * 2);
        ctx.fill();
        // Rotating radar bar
        const ang = timeSec * 1.9;
        ctx.strokeStyle = '#FACC15';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx + Math.cos(ang) * 16, cy + Math.sin(ang) * 16);
        ctx.stroke();
      } else if (b.kind === 'hub') {
        // GTC glass skylight panels
        ctx.fillStyle = palette.isDark ? 'rgba(56, 189, 248, 0.16)' : 'rgba(186, 230, 253, 0.55)';
        ctx.strokeStyle = palette.terminalRib;
        ctx.lineWidth = 1.2;
        for (const sk of GTC_SKYLIGHTS) {
          ctx.fillRect(sk.x, sk.y, sk.w, sk.h);
          ctx.strokeRect(sk.x, sk.y, sk.w, sk.h);
        }
      }
    }

    // Covered pedestrian skybridges linking Hongqiao Railway Station <-> GTC <-> T2
    ctx.strokeStyle = palette.isDark ? '#475569' : '#CBD5E1';
    ctx.lineWidth = 14;
    ctx.beginPath();
    for (const sb of SKYBRIDGES) {
      ctx.moveTo(sb.from.x, sb.from.y);
      ctx.lineTo(sb.to.x, sb.to.y);
    }
    ctx.stroke();
  }

  private drawJetbridgesAndParticles(
    ctx: CanvasRenderingContext2D,
    aircraft: AircraftState[],
    particles: SmokeParticle[],
    transit: HongqiaoTransitSimulator,
    palette: WorldPalette,
  ): void {
    // Animated extending/retracting jetbridges & parked ground equipment
    for (const ac of aircraft) {
      if (ac.phase !== 'PARKED' || !ac.hasJetbridge || ac.jetbridgeExtend <= 0.02) continue;
      const isT2 = ac.terminal === 'T2';
      const wallX = ac.x + (isT2 ? -42 : 42);
      const doorX = ac.x + (isT2 ? -8 : 8);
      const tipX = wallX + (doorX - wallX) * ac.jetbridgeExtend;
      const wallY = ac.y + 10;
      const tipY = ac.y + 10 - 6 * ac.jetbridgeExtend;

      ctx.strokeStyle = palette.isDark ? '#94A3B8' : '#475569';
      ctx.lineWidth = 5.5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(wallX, wallY);
      ctx.lineTo(tipX, tipY);
      ctx.stroke();

      // Rotunda & cab head
      ctx.fillStyle = palette.isDark ? '#CBD5E1' : '#334155';
      ctx.beginPath();
      ctx.arc(wallX, wallY, 3.8, 0, Math.PI * 2);
      ctx.arc(tipX, tipY, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Moving apron ground service vehicles (shuttle buses, fuel tankers, baggage tractors)
    for (const gv of transit.groundVehicles) {
      ctx.save();
      ctx.translate(gv.x, gv.y);
      ctx.scale(1, -1);
      ctx.rotate((gv.heading * Math.PI) / 180);

      if (gv.kind === 'bus') {
        // Apron shuttle bus (blue/white)
        ctx.fillStyle = '#0284C7';
        ctx.fillRect(-3.4, -8, 6.8, 16);
        ctx.fillStyle = '#E0F2FE';
        ctx.fillRect(-2.6, -6, 5.2, 4);
      } else if (gv.kind === 'fuel') {
        // Fuel tanker (red cab + silver tank)
        ctx.fillStyle = '#DC2626';
        ctx.fillRect(-2.6, -7, 5.2, 4.5);
        ctx.fillStyle = '#E2E8F0';
        ctx.fillRect(-2.8, -2, 5.6, 9);
      } else {
        // Yellow baggage tractor + 2 towed carts
        ctx.fillStyle = '#FACC15';
        ctx.fillRect(-2.2, -5, 4.4, 5.5);
        ctx.fillStyle = '#94A3B8';
        ctx.fillRect(-2, 2, 4, 4.5);
        ctx.fillRect(-2, 8, 4, 4.5);
      }
      ctx.restore();
    }

    // Touchdown tire smoke puffs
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
    // Spotters near 36R threshold with camera flashes when an aircraft is low nearby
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

    // Subtle collectible rings on Easter Egg landmarks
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

    const cloudScale = cond === 'MIST' ? 1.8 : cond === 'CLOUDY' || cond === 'RAIN' || cond === 'STORM' ? 1.35 : 0.75;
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

    // Cheap 1-pass label collision rejection: keep labels readable on busy aprons
    // by dropping a tag when its pill would overlap one already drawn.
    const placed: { x: number; y: number; w: number; h: number }[] = [];
    const tryPill = (
      cx: number,
      cy: number,
      text: string,
      bg: string,
      border: string,
      fg: string,
    ): boolean => {
      const w = ctx.measureText(text).width + 14;
      const rect = { x: cx - w / 2, y: cy - 9, w, h: 18 };
      for (const p of placed) {
        if (rect.x < p.x + p.w + 2 && p.x < rect.x + rect.w + 2 && rect.y < p.y + p.h + 2 && p.y < rect.y + rect.h + 2) {
          return false;
        }
      }
      placed.push(rect);
      this.drawPill(ctx, cx, cy, text, bg, border, fg);
      return true;
    };

    // Aircraft tags first (selected/special liveries win collisions), then HSR,
    // then landmark labels are drawn last so they never squeeze out live entities.
    // Aircraft tags (always show special liveries, selected, and active moving planes when zoomed reasonably)
    const tagPriority = (ac: AircraftState): number =>
      ac.id === opts.selectedEntityId ? 0 : ac.isC919Special || ac.specialLivery ? 1 : 2;
    const tagOrder = [...aircraft].sort((a, b) => tagPriority(a) - tagPriority(b));
    for (const ac of tagOrder) {
      const isSpecial = ac.isC919Special || Boolean(ac.specialLivery);
      if (ac.phase === 'PARKED' && !isSpecial && ac.id !== opts.selectedEntityId && this.camera.zoom < 0.65) {
        continue;
      }
      const sp = this.worldToScreen(ac.x, ac.y);
      const badgeSuffix =
        ac.isC919Special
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
      const tag = isSpecial ? `★ ${ac.flightNumber} ${badgeSuffix}` : `${ac.flightNumber} · ${ac.model}`;
      const bg =
        ac.id === opts.selectedEntityId
          ? 'rgba(14, 165, 233, 0.94)'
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
      const fg = isSpecial || ac.id === opts.selectedEntityId ? '#FFFFFF' : palette.labelText;
      tryPill(sp.x, sp.y - 20, tag, bg, palette.pillBorder, fg);
    }

    // HSR train tags when zoomed in or selected
    if (this.camera.zoom > 0.42) {
      for (const tr of transit.hsrTrains) {
        if (tr.id !== opts.selectedEntityId && this.camera.zoom < 0.55 && tr.status === 'BOARDING') continue;
        const sp = this.worldToScreen(tr.x, tr.y);
        const label = `${tr.trainNo} ${tr.speedKmh > 0 ? Math.round(tr.speedKmh) + 'km/h' : tr.platform}`;
        tryPill(
          sp.x,
          sp.y - 18,
          label,
          tr.model === 'CR400AF' ? 'rgba(220, 38, 38, 0.88)' : 'rgba(217, 119, 6, 0.88)',
          'rgba(255,255,255,0.2)',
          '#FFFFFF',
        );
      }
    }

    // Landmark labels last: lowest priority for collision rejection
    const landmarks = [
      { label: '上海虹桥站 · 12站台', x: -1690, y: -220 },
      { label: '虹桥 T2 航站楼', x: -925, y: -220 },
      { label: '虹桥 T1 航站楼', x: 785, y: -200 },
      { label: '公务机基地 FBO', x: -900, y: -1310 },
      { label: '36L / 18R', x: -275, y: 1310 },
      { label: '36R / 18L', x: 19, y: 1510 },
    ];
    for (const lm of landmarks) {
      const sp = this.worldToScreen(lm.x, lm.y);
      tryPill(sp.x, sp.y, lm.label, palette.pillBg, palette.pillBorder, palette.labelText);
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
