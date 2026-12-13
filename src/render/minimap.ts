import type { AircraftState } from '../data/provider';
import type { HongqiaoTransitSimulator } from '../sim/transitSim';
import {
  METRO_LINES,
  NECC_CLOVER,
  OSM_BUILDINGS,
  OSM_ROADS,
  RUNWAYS,
} from '../world/hongqiaoMap';

export interface MinimapViewportBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

const WORLD_MIN_X = -2450;
const WORLD_MAX_X = 1350;
const WORLD_MIN_Y = -2050;
const WORLD_MAX_Y = 1950;
const WORLD_W = WORLD_MAX_X - WORLD_MIN_X;
const WORLD_H = WORLD_MAX_Y - WORLD_MIN_Y;

export class HongqiaoMinimapRenderer {
  public render(
    canvas: HTMLCanvasElement,
    aircraft: AircraftState[],
    transit: HongqiaoTransitSimulator,
    viewport: MinimapViewportBounds,
    opts: {
      showMetro: boolean;
      showRoads: boolean;
      selectedEntityId: string | null;
    },
  ): void {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    const toPx = (wx: number, wy: number): { x: number; y: number } => ({
      x: ((wx - WORLD_MIN_X) / WORLD_W) * w,
      y: ((WORLD_MAX_Y - wy) / WORLD_H) * h,
    });

    ctx.fillStyle = '#09111E';
    ctx.fillRect(0, 0, w, h);

    // Subtle grid
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.1)';
    ctx.lineWidth = 0.6;
    ctx.beginPath();
    for (let i = 1; i < 4; i++) {
      ctx.moveTo((w * i) / 4, 0);
      ctx.lineTo((w * i) / 4, h);
    }
    for (let j = 1; j < 3; j++) {
      ctx.moveTo(0, (h * j) / 3);
      ctx.lineTo(w, (h * j) / 3);
    }
    ctx.stroke();

    // West-edge subtle NECC "Four-Leaf Clover" landmark indicator
    const cloverY = Math.max(12, Math.min(h - 12, toPx(WORLD_MIN_X, NECC_CLOVER.center.y).y));
    const cloverX = 7.5;
    ctx.save();
    ctx.fillStyle = 'rgba(186, 230, 253, 0.22)';
    ctx.beginPath();
    ctx.arc(cloverX, cloverY, 5.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = 'rgba(186, 230, 253, 0.85)';
    for (const [dx, dy] of [
      [-1.7, -1.7],
      [1.7, -1.7],
      [-1.7, 1.7],
      [1.7, 1.7],
    ]) {
      ctx.beginPath();
      ctx.arc(cloverX + dx, cloverY + dy, 1.35, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.font = '600 7px sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(186, 230, 253, 0.68)';
    ctx.fillText('四叶草', cloverX + 6.5, cloverY + 0.5);
    ctx.restore();

    // Major OSM building silhouettes
    ctx.fillStyle = 'rgba(148, 163, 184, 0.25)';
    for (const b of OSM_BUILDINGS) {
      if (b.kind !== 'terminal' && b.kind !== 'station' && b.kind !== 'hub') continue;
      if (b.rings.length === 0) continue;
      ctx.beginPath();
      for (const ring of b.rings) {
        ring.forEach((pt, idx) => {
          const p = toPx(pt.x, pt.y);
          if (idx === 0) ctx.moveTo(p.x, p.y);
          else ctx.lineTo(p.x, p.y);
        });
        ctx.closePath();
      }
      ctx.fill();
    }

    // Elevated expressways & arterials (when road layer is active)
    if (opts.showRoads) {
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.36)';
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      for (const r of OSM_ROADS) {
        if (r.cls !== 'motorway' && r.cls !== 'trunk') continue;
        r.points.forEach((pt, idx) => {
          const p = toPx(pt.x, pt.y);
          if (idx === 0) ctx.moveTo(p.x, p.y);
          else ctx.lineTo(p.x, p.y);
        });
      }
      ctx.stroke();
    }

    // Runways
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.55)';
    ctx.lineWidth = 2.6;
    for (const rwy of RUNWAYS) {
      const a = toPx(rwy.northEnd.x, rwy.northEnd.y);
      const b = toPx(rwy.southEnd.x, rwy.southEnd.y);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }

    // Metro lines
    if (opts.showMetro) {
      ctx.lineWidth = 1.1;
      ctx.globalAlpha = 0.72;
      for (const line of METRO_LINES) {
        ctx.strokeStyle = line.color;
        ctx.beginPath();
        line.path.forEach((pt, idx) => {
          const p = toPx(pt.x, pt.y);
          if (idx === 0) ctx.moveTo(p.x, p.y);
          else ctx.lineTo(p.x, p.y);
        });
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }

    // Live HSR dots
    for (const tr of transit.hsrTrains) {
      const p = toPx(tr.x, tr.y);
      ctx.fillStyle = tr.id === opts.selectedEntityId ? '#FACC15' : '#F87171';
      ctx.fillRect(p.x - 1.5, p.y - 2.5, 3, 5);
    }

    // Live Metro dots
    if (opts.showMetro) {
      for (const m of transit.metroTrains) {
        const p = toPx(m.x, m.y);
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(p.x, p.y, 2.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = m.color;
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    }

    // Live Aircraft dots
    for (const ac of aircraft) {
      const p = toPx(ac.x, ac.y);
      const isSelected = ac.id === opts.selectedEntityId;
      ctx.fillStyle = isSelected
        ? '#FACC15'
        : ac.isC919Special
          ? '#F59E0B'
          : '#38BDF8';
      ctx.beginPath();
      ctx.arc(p.x, p.y, isSelected ? 3.2 : 2.1, 0, Math.PI * 2);
      ctx.fill();
    }

    // Camera viewport box
    const tl = toPx(viewport.minX, viewport.maxY);
    const br = toPx(viewport.maxX, viewport.minY);
    const vx = Math.max(1, tl.x);
    const vy = Math.max(1, tl.y);
    const vw = Math.max(8, Math.min(w - vx - 1, br.x - vx));
    const vh = Math.max(8, Math.min(h - vy - 1, br.y - vy));
    ctx.fillStyle = 'rgba(56, 189, 248, 0.12)';
    ctx.strokeStyle = '#38BDF8';
    ctx.lineWidth = 1.4;
    ctx.fillRect(vx, vy, vw, vh);
    ctx.strokeRect(vx, vy, vw, vh);
  }

  public clientToWorld(
    canvas: HTMLCanvasElement,
    clientX: number,
    clientY: number,
  ): { x: number; y: number } {
    const rect = canvas.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    const ny = Math.max(0, Math.min(1, (clientY - rect.top) / Math.max(1, rect.height)));
    return {
      x: WORLD_MIN_X + nx * WORLD_W,
      y: WORLD_MAX_Y - ny * WORLD_H,
    };
  }
}
