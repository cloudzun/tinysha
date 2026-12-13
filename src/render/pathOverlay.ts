import type { AircraftState } from '../data/provider';
import type { HongqiaoTransitSimulator } from '../sim/transitSim';
import {
  BUS_HUBS,
  HIGHWAYS,
  METRO_LINES,
  OSM_BUS_CORRIDORS,
  projectOntoRunway,
  RAIL_TRACKS,
  RUNWAYS,
  runwayPointFromEnd,
  type Point2D,
  type RunwaySpec,
} from '../world/hongqiaoMap';
import type { WorldPalette } from './theme';

const TAXI_GUIDANCE_PHASES = new Set<string>([
  'TAXI_IN',
  'TAXI_OUT',
  'PUSHBACK',
  'HOLD_SHORT',
  'LINEUP',
]);

let cachedBusCorridors: Point2D[][] | null = null;
let cachedBusCorridorKeyCount = -1;

function getBusCorridors(): Point2D[][] {
  const keyCount = Object.keys(OSM_BUS_CORRIDORS).length;
  if (cachedBusCorridors !== null && cachedBusCorridorKeyCount === keyCount) {
    return cachedBusCorridors;
  }

  const eastN = OSM_BUS_CORRIDORS.EAST_HUB_N;
  const eastS = OSM_BUS_CORRIDORS.EAST_HUB_S;
  const westN = OSM_BUS_CORRIDORS.WEST_HUB_N;
  const westS = OSM_BUS_CORRIDORS.WEST_HUB_S;
  const t1N = OSM_BUS_CORRIDORS.T1_STOP_N;
  const t1S = OSM_BUS_CORRIDORS.T1_STOP_S;

  if (
    eastN?.length >= 2 &&
    eastS?.length >= 2 &&
    westN?.length >= 2 &&
    westS?.length >= 2 &&
    t1N?.length >= 2 &&
    t1S?.length >= 2
  ) {
    cachedBusCorridors = [eastN, eastS, westN, westS, t1N, t1S];
    cachedBusCorridorKeyCount = keyCount;
    return cachedBusCorridors;
  }

  const east = BUS_HUBS.find((h) => h.id === 'EAST_HUB')?.pos ?? { x: -1188, y: -223 };
  const west = BUS_HUBS.find((h) => h.id === 'WEST_HUB')?.pos ?? { x: -1961, y: -227 };
  const t1 = BUS_HUBS.find((h) => h.id === 'T1_STOP')?.pos ?? { x: 854, y: -241 };
  const songzeW = HIGHWAYS[0].points[1];
  const songzeC = HIGHWAYS[0].points[2];
  const songzeE = HIGHWAYS[0].points[3];
  const jiaminN = HIGHWAYS[1].points[0];
  const jiaminS = HIGHWAYS[1].points[3];
  const yananC = HIGHWAYS[2].points[2];
  const s20N = HIGHWAYS[3].points[0];
  const s20S = HIGHWAYS[3].points[3];

  cachedBusCorridors = [
    [east, { x: -1150, y: -220 }, songzeW],
    [east, { x: -1150, y: -220 }, yananC],
    [west, jiaminN, songzeC],
    [west, jiaminS],
    [t1, s20N, songzeE],
    [t1, s20S],
  ];
  cachedBusCorridorKeyCount = keyCount;
  return cachedBusCorridors;
}

function worldSize(screenPx: number, zoom: number, minWorld: number, maxWorld: number): number {
  const safeZoom = Math.max(0.16, zoom);
  return Math.max(minWorld, Math.min(maxWorld, screenPx / safeZoom));
}

function tracePolyline(ctx: CanvasRenderingContext2D, points: Point2D[]): void {
  if (points.length < 2) return;
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i++) {
    ctx.lineTo(points[i].x, points[i].y);
  }
}

function computePolylineMetrics(points: Point2D[]): { totalLen: number; segLens: number[] } {
  const segLens: number[] = [];
  let totalLen = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const len = Math.hypot(points[i + 1].x - points[i].x, points[i + 1].y - points[i].y);
    segLens.push(len);
    totalLen += len;
  }
  return { totalLen, segLens };
}

function samplePolylineAtDistance(
  points: Point2D[],
  segLens: number[],
  distance: number,
): Point2D {
  if (points.length === 0) return { x: 0, y: 0 };
  if (points.length === 1 || segLens.length === 0) return points[0];

  let rem = Math.max(0, distance);
  for (let i = 0; i < segLens.length; i++) {
    const segLen = segLens[i];
    if (rem <= segLen || i === segLens.length - 1) {
      const ratio = segLen > 1e-6 ? Math.min(1, rem / segLen) : 0;
      const a = points[i];
      const b = points[i + 1];
      return {
        x: a.x + (b.x - a.x) * ratio,
        y: a.y + (b.y - a.y) * ratio,
      };
    }
    rem -= segLen;
  }
  return points[points.length - 1];
}

function drawPulsingTargetRing(
  ctx: CanvasRenderingContext2D,
  pos: Point2D,
  color: string,
  zoom: number,
  timeSec: number,
  phaseOffset = 0,
): void {
  const cycle = (timeSec * 0.95 + phaseOffset) % 1;
  const baseR = worldSize(5.5, zoom, 6, 18);
  const pulseR = baseR + cycle * worldSize(13, zoom, 12, 34);
  const lineW = worldSize(1.8, zoom, 1.4, 4.2);

  ctx.save();

  // Expanding pulse wave
  ctx.strokeStyle = color;
  ctx.globalAlpha = (1 - cycle) * 0.78;
  ctx.lineWidth = lineW;
  ctx.beginPath();
  ctx.arc(pos.x, pos.y, pulseR, 0, Math.PI * 2);
  ctx.stroke();

  // Steady outer target halo
  ctx.globalAlpha = 0.28;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(pos.x, pos.y, baseR * 1.45, 0, Math.PI * 2);
  ctx.fill();

  // Crisp beacon ring + bright core
  ctx.globalAlpha = 1;
  ctx.fillStyle = '#0F172A';
  ctx.beginPath();
  ctx.arc(pos.x, pos.y, baseR * 0.95, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#FFFFFF';
  ctx.strokeStyle = color;
  ctx.lineWidth = lineW * 1.15;
  ctx.beginPath();
  ctx.arc(pos.x, pos.y, baseR * 0.68, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.restore();
}

function drawGlowingDashedCorridor(
  ctx: CanvasRenderingContext2D,
  points: Point2D[],
  color: string,
  palette: WorldPalette,
  zoom: number,
  timeSec: number,
  flowSign: 1 | -1 = 1,
  flowSpeed = 38,
): void {
  if (points.length < 2) return;

  const glowW = worldSize(8.5, zoom, 8, 22);
  const coreW = worldSize(2.6, zoom, 2.2, 6.2);
  const dashOn = worldSize(8, zoom, 9, 22);
  const dashOff = worldSize(6, zoom, 7, 16);

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Subtle dark contrast backing in bright daytime for readability over concrete/roofs
  if (!palette.isDark) {
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.24)';
    ctx.lineWidth = glowW * 0.78;
    tracePolyline(ctx, points);
    ctx.stroke();
  }

  // Soft colored outer glow
  ctx.strokeStyle = color;
  ctx.globalAlpha = palette.isDark ? 0.3 : 0.26;
  ctx.lineWidth = glowW;
  tracePolyline(ctx, points);
  ctx.stroke();

  // Animated flowing dashed guidance core
  ctx.strokeStyle = color;
  ctx.globalAlpha = 0.96;
  ctx.lineWidth = coreW;
  ctx.setLineDash([dashOn, dashOff]);
  ctx.lineDashOffset = -flowSign * timeSec * flowSpeed;
  tracePolyline(ctx, points);
  ctx.stroke();

  // Thin bright inner sheen along the same dashes
  ctx.strokeStyle = '#FFFFFF';
  ctx.globalAlpha = palette.isDark ? 0.55 : 0.45;
  ctx.lineWidth = Math.max(0.9, coreW * 0.34);
  tracePolyline(ctx, points);
  ctx.stroke();

  ctx.setLineDash([]);
  ctx.restore();
}

function resolveApproachRunway(ac: AircraftState): {
  runway: RunwaySpec;
  landingEnd: 'north' | 'south';
} {
  let runway: RunwaySpec | undefined;
  if (ac.runwayId) {
    const idUpper = ac.runwayId.toUpperCase();
    runway = RUNWAYS.find(
      (r) =>
        idUpper.includes(r.northId) ||
        idUpper.includes(r.southId) ||
        idUpper === r.id,
    );
  }
  if (!runway) {
    let bestDist = Infinity;
    for (const r of RUNWAYS) {
      const proj = projectOntoRunway(r, { x: ac.x, y: ac.y });
      if (Math.abs(proj.lateral) < bestDist) {
        bestDist = Math.abs(proj.lateral);
        runway = r;
      }
    }
  }
  const resolved = runway ?? RUNWAYS[0];
  const normHeading = ((ac.heading % 360) + 360) % 360;
  const headingNorth = normHeading < 90 || normHeading > 270;
  const landingEnd: 'north' | 'south' = ac.runwayId.includes('36')
    ? 'south'
    : ac.runwayId.includes('18')
      ? 'north'
      : headingNorth
        ? 'south'
        : 'north';
  return { runway: resolved, landingEnd };
}

function drawAircraftApproachGuide(
  ctx: CanvasRenderingContext2D,
  ac: AircraftState,
  palette: WorldPalette,
  zoom: number,
  timeSec: number,
): void {
  const { runway, landingEnd } = resolveApproachRunway(ac);
  const displaced =
    landingEnd === 'south' ? runway.displacedSouth : runway.displacedNorth;
  const thresholdPt = runwayPointFromEnd(runway, landingEnd, displaced);
  const touchdownPt = runwayPointFromEnd(runway, landingEnd, displaced + 300);
  const rolloutRefPt = runwayPointFromEnd(runway, landingEnd, displaced + 680);

  const acPt: Point2D = { x: ac.x, y: ac.y };
  const ilsColor = palette.isDark ? '#2DD4BF' : '#10B981';

  // 1. Primary ILS glideslope guidance from aircraft to aiming / touchdown zone
  drawGlowingDashedCorridor(ctx, [acPt, thresholdPt, touchdownPt], ilsColor, palette, zoom, timeSec, 1, 48);

  // 2. Subtle centerline extension past touchdown along runway
  ctx.save();
  ctx.strokeStyle = ilsColor;
  ctx.globalAlpha = 0.42;
  ctx.lineWidth = worldSize(1.8, zoom, 1.6, 3.8);
  ctx.setLineDash([8, 8]);
  ctx.beginPath();
  ctx.moveTo(touchdownPt.x, touchdownPt.y);
  ctx.lineTo(rolloutRefPt.x, rolloutRefPt.y);
  ctx.stroke();
  ctx.setLineDash([]);

  // 3. Localizer range gate cross-ticks every ~320m along final approach
  const dx = touchdownPt.x - acPt.x;
  const dy = touchdownPt.y - acPt.y;
  const dist = Math.hypot(dx, dy);
  if (dist > 260) {
    const ux = dx / dist;
    const uy = dy / dist;
    const px = -uy;
    const py = ux;
    const halfTick = worldSize(6, zoom, 10, 26);

    ctx.strokeStyle = palette.isDark
      ? 'rgba(94, 234, 212, 0.72)'
      : 'rgba(16, 185, 129, 0.78)';
    ctx.globalAlpha = 0.82;
    ctx.lineWidth = worldSize(1.5, zoom, 1.4, 3.4);
    ctx.beginPath();
    for (let d = 320; d < dist - 140; d += 320) {
      const gx = touchdownPt.x - ux * d;
      const gy = touchdownPt.y - uy * d;
      ctx.moveTo(gx - px * halfTick, gy - py * halfTick);
      ctx.lineTo(gx + px * halfTick, gy + py * halfTick);
    }
    ctx.stroke();
  }
  ctx.restore();

  // 4. Pulsing touchdown target ring
  drawPulsingTargetRing(ctx, touchdownPt, ilsColor, zoom, timeSec, 0.25);
}

/**
 * Draw active path guidance for the currently selected entity (aircraft, HSR train,
 * metro train, or hub bus) in world coordinates (+x East, +y North).
 */
export function drawSelectedEntityPath(
  ctx: CanvasRenderingContext2D,
  selectedId: string | null,
  aircraft: AircraftState[],
  transit: HongqiaoTransitSimulator,
  palette: WorldPalette,
  zoom: number,
  timeSec: number,
): void {
  if (!selectedId) return;

  // 1. Selected Aircraft
  const ac = aircraft.find((a) => a.id === selectedId);
  if (ac) {
    if (ac.phase === 'APPROACH') {
      drawAircraftApproachGuide(ctx, ac, palette, zoom, timeSec);
      return;
    }

    const plannedRoute = ac.plannedRoute;
    if (
      plannedRoute &&
      plannedRoute.length >= 2 &&
      TAXI_GUIDANCE_PHASES.has(ac.phase)
    ) {
      const first = plannedRoute[0];
      const distToFirst = Math.hypot(first.x - ac.x, first.y - ac.y);
      const pts: Point2D[] =
        distToFirst > 6 ? [{ x: ac.x, y: ac.y }, ...plannedRoute] : plannedRoute;

      const isWaiting = ac.phase === 'HOLD_SHORT' || ac.speedMs < 0.8;
      const color = isWaiting ? '#F59E0B' : '#38BDF8';

      drawGlowingDashedCorridor(
        ctx,
        pts,
        color,
        palette,
        zoom,
        timeSec,
        1,
        isWaiting ? 18 : 36,
      );

      // Subtle intermediate turn node markers when zoomed in
      if (zoom >= 0.45 && pts.length > 2) {
        const dotR = worldSize(2.0, zoom, 2.0, 4.5);
        ctx.save();
        ctx.fillStyle = color;
        ctx.globalAlpha = 0.72;
        for (let i = 1; i < pts.length - 1; i++) {
          ctx.beginPath();
          ctx.arc(pts[i].x, pts[i].y, dotR, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      const targetPt = pts[pts.length - 1];
      drawPulsingTargetRing(ctx, targetPt, color, zoom, timeSec, 0.15);
    }
    return;
  }

  // 2. Selected HSR Train -> highlight its assigned track polyline
  const hsr = transit.hsrTrains.find((t) => t.id === selectedId);
  if (hsr) {
    const track = RAIL_TRACKS[hsr.trackIndex];
    if (track && track.points.length >= 2) {
      // RAIL_TRACKS points run North (index 0) -> South (last index)
      const flowSign: 1 | -1 = hsr.direction === 'SOUTH' ? 1 : -1;
      const color = '#F59E0B';
      drawGlowingDashedCorridor(ctx, track.points, color, palette, zoom, timeSec, flowSign, 44);

      const { totalLen, segLens } = computePolylineMetrics(track.points);
      const platformStopPt = samplePolylineAtDistance(track.points, segLens, totalLen * 0.54);
      drawPulsingTargetRing(ctx, platformStopPt, color, zoom, timeSec, 0.3);
    }
    return;
  }

  // 3. Selected Metro / Airport Link Train -> highlight its metro line path
  const metro = transit.metroTrains.find((m) => m.id === selectedId);
  if (metro) {
    const line = METRO_LINES.find((l) => l.id === metro.lineId);
    if (line && line.path.length >= 2) {
      drawGlowingDashedCorridor(
        ctx,
        line.path,
        metro.color,
        palette,
        zoom,
        timeSec,
        metro.direction,
        40,
      );
      for (let i = 0; i < line.stations.length; i++) {
        drawPulsingTargetRing(ctx, line.stations[i].pos, metro.color, zoom, timeSec, i * 0.28);
      }
    }
    return;
  }

  // 4. Selected Hub Bus -> highlight its active bus corridor
  const bus = transit.hubBuses.find((b) => b.id === selectedId);
  if (bus) {
    const corridors = getBusCorridors();
    const corridor = corridors[bus.roadIdx];
    if (corridor && corridor.length >= 2) {
      const busColor = bus.color || '#10B981';
      drawGlowingDashedCorridor(ctx, corridor, busColor, palette, zoom, timeSec, bus.dir, 32);

      const hub = BUS_HUBS.find((h) => h.id === bus.hubId);
      if (hub) {
        drawPulsingTargetRing(ctx, hub.pos, busColor, zoom, timeSec, 0.4);
      }
    }
  }
}
