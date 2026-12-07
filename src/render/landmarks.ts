import { latLonToWorld, type Point2D } from '../world/hongqiaoMap';
import {
  boundsIntersect,
  computePolylineBounds,
  type WorldBounds,
} from './staticGeometry';
import type { WorldPalette } from './theme';

export interface NeccCloverSpec {
  center: Point2D;
  outerRadius: number;
  plazaRadius: number;
  rotationDeg?: number;
  label?: string;
}

export interface CbdBlockSpec {
  id: string;
  name?: string;
  x: number;
  y: number;
  w: number;
  h: number;
  angleDeg?: number;
  heightTier?: 1 | 2 | 3;
}

export interface BrtStopSpec {
  id: string;
  name: string;
  pos: Point2D;
}

export interface BrtCorridorSpec {
  id: string;
  name: string;
  color: string;
  points: Point2D[];
  stops: BrtStopSpec[];
}

export interface LandmarksDataOverride {
  necc?: NeccCloverSpec;
  cbdBlocks?: CbdBlockSpec[];
  brtCorridor?: BrtCorridorSpec;
}

/** National Exhibition and Convention Center (Shanghai) "Four-Leaf Clover" at 31.1904° N, 121.3005° E. */
export const DEFAULT_NECC_CLOVER: NeccCloverSpec = {
  center: latLonToWorld(31.1904, 121.3005),
  outerRadius: 430,
  plazaRadius: 88,
  rotationDeg: 0,
  label: '国家会展中心 · 四叶草',
};

function makeCbdBlock(
  id: string,
  name: string,
  lat: number,
  lon: number,
  w: number,
  h: number,
  heightTier: 1 | 2 | 3 = 2,
  angleDeg = 0,
): CbdBlockSpec {
  const pos = latLonToWorld(lat, lon);
  return { id, name, x: pos.x, y: pos.y, w, h, angleDeg, heightTier };
}

/** Hongqiao CBD Core commercial blocks north, east & west of Hongqiao Railway Station. */
export const DEFAULT_CBD_BLOCKS: CbdBlockSpec[] = [
  // North-East Core (between rail corridor & Shenkun Rd, north of GTC)
  makeCbdBlock('cbd-ne-1', '虹桥商务区东核', 31.2005, 121.3193, 124, 74, 2),
  makeCbdBlock('cbd-ne-2', '万科中心南区', 31.2022, 121.3195, 132, 78, 3),
  makeCbdBlock('cbd-ne-3', '万科中心北区', 31.2040, 121.3192, 116, 88, 3),
  makeCbdBlock('cbd-ne-4', '绿谷广场南', 31.2058, 121.3196, 138, 82, 2),
  makeCbdBlock('cbd-ne-5', '绿谷广场北', 31.2076, 121.3194, 126, 86, 2),
  makeCbdBlock('cbd-ne-6', '申昆路西写字楼A', 31.2032, 121.3210, 86, 108, 2),
  makeCbdBlock('cbd-ne-7', '申昆路西写字楼B', 31.2054, 121.3211, 90, 92, 3),
  makeCbdBlock('cbd-ne-8', '申昆路西写字楼C', 31.2074, 121.3210, 88, 84, 1),

  // North-West Core (The Hub 虹桥天地 / Paradise Walk 虹桥天街 along Shenchang Rd)
  makeCbdBlock('cbd-nw-1', '虹桥天地购物中心', 31.1999, 121.3125, 136, 84, 3),
  makeCbdBlock('cbd-nw-2', '虹桥天地演艺中心', 31.2016, 121.3124, 144, 78, 3),
  makeCbdBlock('cbd-nw-3', '龙湖虹桥天街南', 31.2035, 121.3126, 132, 92, 2),
  makeCbdBlock('cbd-nw-4', '龙湖虹桥天街北', 31.2054, 121.3123, 138, 84, 2),
  makeCbdBlock('cbd-nw-5', '瑞安办公群', 31.2072, 121.3125, 122, 78, 1),

  // South Core (south of GTC & West Bus Station, flanking the southern rail approach)
  makeCbdBlock('cbd-se-1', '虹桥丽宝广场', 31.1932, 121.3194, 130, 78, 2),
  makeCbdBlock('cbd-se-2', '冠捷商业中心', 31.1912, 121.3195, 124, 84, 2),
  makeCbdBlock('cbd-se-3', '阿里中心南区', 31.1892, 121.3192, 132, 78, 1),
  makeCbdBlock('cbd-sw-1', '虹桥新天地南', 31.1930, 121.3124, 134, 82, 2),
  makeCbdBlock('cbd-sw-2', '申长南路商业体', 31.1908, 121.3125, 124, 88, 1),
];

const BRT_STOP_SHENKUN_HUB = latLonToWorld(31.1807, 121.3219);
const BRT_STOP_WUBAO = latLonToWorld(31.1808, 121.3275);
const BRT_STOP_HANGXIN = latLonToWorld(31.1809, 121.3340);
const BRT_STOP_HANGDONG = latLonToWorld(31.1811, 121.3405);
const BRT_STOP_WAIHUAN = latLonToWorld(31.1813, 121.3462);
const BRT_STOP_HONGJING = latLonToWorld(31.1815, 121.3515);

/** Shanghai Route 71 Medium-Capacity BRT corridor along Shenkun Rd & Yan'an West Rd East. */
export const DEFAULT_BRT71_CORRIDOR: BrtCorridorSpec = {
  id: 'brt-71',
  name: '71路中运量专道',
  color: '#EF4444',
  points: [
    latLonToWorld(31.1912, 121.3219),
    latLonToWorld(31.1855, 121.3219),
    BRT_STOP_SHENKUN_HUB,
    BRT_STOP_WUBAO,
    BRT_STOP_HANGXIN,
    BRT_STOP_HANGDONG,
    BRT_STOP_WAIHUAN,
    BRT_STOP_HONGJING,
  ],
  stops: [
    { id: 'brt71-shenkun', name: '申昆路枢纽站', pos: BRT_STOP_SHENKUN_HUB },
    { id: 'brt71-wubao', name: '吴宝路站', pos: BRT_STOP_WUBAO },
    { id: 'brt71-hangxin', name: '航新路站', pos: BRT_STOP_HANGXIN },
    { id: 'brt71-hangdong', name: '航东路站', pos: BRT_STOP_HANGDONG },
    { id: 'brt71-waihuan', name: '外环路站', pos: BRT_STOP_WAIHUAN },
    { id: 'brt71-hongjing', name: '虹井路站', pos: BRT_STOP_HONGJING },
  ],
};

function traceCloverPetal(
  ctx: CanvasRenderingContext2D,
  innerR: number,
  outerR: number,
  halfSpanAngleRad: number,
): void {
  // Trace one symmetric clover petal centered along +X axis in rotated local coordinates.
  const midR = innerR + (outerR - innerR) * 0.62;
  const maxHalfW = Math.sin(halfSpanAngleRad) * outerR * 0.72;
  const baseHalfW = Math.sin(halfSpanAngleRad * 0.76) * innerR;
  const tipHalfW = maxHalfW * 0.42;

  ctx.beginPath();
  ctx.moveTo(innerR, -baseHalfW);
  ctx.bezierCurveTo(
    midR * 0.78,
    -maxHalfW * 1.04,
    outerR * 0.98,
    -maxHalfW * 0.96,
    outerR,
    -tipHalfW,
  );
  // Gently notched clover-leaf apex (mirrors NECC twin-hall leaf crown)
  ctx.quadraticCurveTo(outerR * 1.04, 0, outerR, tipHalfW);
  ctx.bezierCurveTo(
    outerR * 0.98,
    maxHalfW * 0.96,
    midR * 0.78,
    maxHalfW * 1.04,
    innerR,
    baseHalfW,
  );
  ctx.closePath();
}

function drawNeccClover(
  ctx: CanvasRenderingContext2D,
  spec: NeccCloverSpec,
  palette: WorldPalette,
  viewport: WorldBounds,
  zoom: number,
  timeSec: number,
): void {
  const { center, outerRadius, plazaRadius } = spec;
  const siteExtent = outerRadius * 1.18;
  const bounds: WorldBounds = {
    minX: center.x - siteExtent,
    maxX: center.x + siteExtent,
    minY: center.y - siteExtent,
    maxY: center.y + siteExtent,
  };
  if (!boundsIntersect(bounds, viewport, 90)) return;

  const baseRot = ((spec.rotationDeg ?? 0) * Math.PI) / 180;
  const leafAngles = [
    Math.PI * 0.25,
    Math.PI * 0.75,
    Math.PI * 1.25,
    Math.PI * 1.75,
  ];
  const innerR = plazaRadius * 1.05;
  const isSunset = palette.modeName === 'sunset';
  const shimmer = 0.5 + 0.5 * Math.sin(timeSec * 1.4);

  ctx.save();
  ctx.translate(center.x, center.y);
  if (baseRot !== 0) ctx.rotate(baseRot);

  // 1. Landscaped exhibition campus base & axial entrance boulevards
  ctx.fillStyle = palette.isDark
    ? 'rgba(15, 25, 42, 0.72)'
    : isSunset
      ? 'rgba(196, 183, 174, 0.52)'
      : 'rgba(208, 222, 206, 0.58)';
  ctx.strokeStyle = palette.isDark
    ? 'rgba(71, 85, 105, 0.35)'
    : 'rgba(100, 116, 139, 0.24)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(-siteExtent, -siteExtent, siteExtent * 2, siteExtent * 2, 95);
  ctx.fill();
  ctx.stroke();

  // Four cardinal entrance avenues (N, S, E, W)
  ctx.strokeStyle = palette.isDark
    ? 'rgba(51, 65, 85, 0.55)'
    : 'rgba(148, 163, 184, 0.38)';
  ctx.lineWidth = 22;
  ctx.beginPath();
  ctx.moveTo(-siteExtent + 16, 0);
  ctx.lineTo(siteExtent - 16, 0);
  ctx.moveTo(0, -siteExtent + 16);
  ctx.lineTo(0, siteExtent - 16);
  ctx.stroke();

  // 2. Night ambient architectural floodlight halo behind the four-leaf roof
  if (palette.isDark) {
    const halo = ctx.createRadialGradient(0, 0, plazaRadius * 0.5, 0, 0, outerRadius * 1.12);
    halo.addColorStop(0, `rgba(125, 211, 252, ${(0.16 + shimmer * 0.05).toFixed(3)})`);
    halo.addColorStop(0.55, 'rgba(56, 189, 248, 0.09)');
    halo.addColorStop(1, 'rgba(56, 189, 248, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(0, 0, outerRadius * 1.12, 0, Math.PI * 2);
    ctx.fill();
  }

  // 3. Directional SE drop shadow (+14 East, -14 South in world coordinates)
  ctx.save();
  ctx.translate(14, -14);
  ctx.fillStyle = palette.buildingShadow;
  for (let i = 0; i < leafAngles.length; i++) {
    ctx.save();
    ctx.rotate(leafAngles[i]);
    traceCloverPetal(ctx, innerR, outerRadius, 0.62);
    ctx.fill();
    ctx.restore();
  }
  ctx.beginPath();
  ctx.arc(0, 0, plazaRadius * 1.38, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // 4. Outer elevated ring concourse linking all 4 exhibition leaves
  ctx.strokeStyle = palette.isDark ? '#334864' : isSunset ? '#E2CCC2' : '#DCE4EE';
  ctx.lineWidth = 24;
  ctx.beginPath();
  ctx.arc(0, 0, plazaRadius * 1.48, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = palette.isDark
    ? 'rgba(186, 230, 253, 0.35)'
    : 'rgba(100, 116, 139, 0.35)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(0, 0, plazaRadius * 1.48 + 12, 0, Math.PI * 2);
  ctx.stroke();

  // 5. Four iconic silver-white / night-lit symmetric clover leaf roofs
  const leafFill = palette.isDark
    ? '#22344E'
    : isSunset
      ? '#F4E2D9'
      : '#F1F5F9';
  const leafRib = palette.isDark
    ? 'rgba(148, 187, 224, 0.28)'
    : isSunset
      ? 'rgba(180, 140, 126, 0.38)'
      : 'rgba(148, 163, 184, 0.45)';
  const leafOutline = palette.isDark
    ? `rgba(186, 230, 253, ${(0.52 + shimmer * 0.18).toFixed(3)})`
    : 'rgba(51, 65, 85, 0.32)';

  for (let i = 0; i < leafAngles.length; i++) {
    ctx.save();
    ctx.rotate(leafAngles[i]);

    // Main metallic petal fill
    traceCloverPetal(ctx, innerR, outerRadius, 0.62);
    ctx.fillStyle = leafFill;
    ctx.fill();

    // Clipped architectural skylight truss ribs & twin-hall spine
    ctx.save();
    traceCloverPetal(ctx, innerR, outerRadius, 0.62);
    ctx.clip();

    // Subtle metallic roof sheen gradient
    const sheen = ctx.createLinearGradient(innerR, -outerRadius * 0.4, outerRadius, outerRadius * 0.4);
    if (palette.isDark) {
      sheen.addColorStop(0, 'rgba(125, 211, 252, 0.14)');
      sheen.addColorStop(0.5, 'rgba(226, 232, 240, 0.06)');
      sheen.addColorStop(1, 'rgba(56, 189, 248, 0.16)');
    } else {
      sheen.addColorStop(0, 'rgba(255, 255, 255, 0.65)');
      sheen.addColorStop(0.55, 'rgba(226, 232, 240, 0.12)');
      sheen.addColorStop(1, 'rgba(255, 255, 255, 0.48)');
    }
    ctx.fillStyle = sheen;
    ctx.fillRect(innerR - 10, -outerRadius, outerRadius + 30, outerRadius * 2);

    // Transverse steel ribs across each exhibition hall leaf
    ctx.strokeStyle = leafRib;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (let r = innerR + 36; r < outerRadius - 12; r += 34) {
      ctx.moveTo(r, -outerRadius * 0.6);
      ctx.lineTo(r, outerRadius * 0.6);
    }
    ctx.stroke();

    // Central radial glass skylight spine splitting the two exhibition halls in each leaf
    ctx.strokeStyle = palette.isDark
      ? 'rgba(186, 230, 253, 0.48)'
      : 'rgba(148, 163, 184, 0.65)';
    ctx.lineWidth = 5.5;
    ctx.beginPath();
    ctx.moveTo(innerR, 0);
    ctx.lineTo(outerRadius - 8, 0);
    ctx.stroke();

    ctx.restore();

    // Crisp outer rim (acts as silver highlight in day / floodlight contour at night)
    traceCloverPetal(ctx, innerR, outerRadius, 0.62);
    ctx.strokeStyle = leafOutline;
    ctx.lineWidth = palette.isDark ? 2.6 : 1.8;
    ctx.stroke();

    ctx.restore();
  }

  // 6. Central Circular Commercial Plaza
  ctx.fillStyle = palette.isDark ? '#162338' : isSunset ? '#E7D4CA' : '#E2E8F0';
  ctx.strokeStyle = palette.isDark
    ? 'rgba(186, 230, 253, 0.62)'
    : 'rgba(71, 85, 105, 0.36)';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.arc(0, 0, plazaRadius, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Inner courtyard ring & garden core
  ctx.fillStyle = palette.isDark ? '#12263A' : '#CFE0CB';
  ctx.beginPath();
  ctx.arc(0, 0, plazaRadius * 0.56, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = palette.isDark
    ? `rgba(125, 211, 252, ${(0.55 + shimmer * 0.25).toFixed(3)})`
    : '#F8FAFC';
  ctx.strokeStyle = palette.isDark ? '#38BDF8' : '#94A3B8';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.arc(0, 0, plazaRadius * 0.24, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Subtle architectural landmark label at overview/medium zoom (upright via scale(1, -1))
  if (spec.label && zoom >= 0.16 && zoom <= 0.9) {
    ctx.save();
    ctx.translate(0, -siteExtent - 28);
    ctx.scale(1, -1);
    const fontSize = Math.max(22, Math.min(44, 13 / Math.max(0.18, zoom)));
    ctx.font = `700 ${Math.round(fontSize)}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = palette.isDark
      ? 'rgba(226, 232, 240, 0.78)'
      : 'rgba(30, 41, 59, 0.72)';
    ctx.fillText(spec.label, 0, 0);
    ctx.restore();
  }

  ctx.restore();
}

function drawCbdBlocks(
  ctx: CanvasRenderingContext2D,
  blocks: CbdBlockSpec[],
  palette: WorldPalette,
  viewport: WorldBounds,
  timeSec: number,
): void {
  if (blocks.length === 0) return;

  const isSunset = palette.modeName === 'sunset';
  const warmBreath = 0.85 + 0.15 * Math.sin(timeSec * 0.9);

  ctx.save();
  for (let i = 0; i < blocks.length; i++) {
    const blk = blocks[i];
    const halfDiag = Math.hypot(blk.w, blk.h) * 0.5 + 18;
    const bounds: WorldBounds = {
      minX: blk.x - halfDiag,
      maxX: blk.x + halfDiag,
      minY: blk.y - halfDiag,
      maxY: blk.y + halfDiag,
    };
    if (!boundsIntersect(bounds, viewport, 24)) continue;

    const tier = blk.heightTier ?? 2;
    const sh = 5 + tier * 2.5;
    const hw = blk.w * 0.5;
    const hh = blk.h * 0.5;

    ctx.save();
    ctx.translate(blk.x, blk.y);
    if (blk.angleDeg) {
      ctx.rotate((blk.angleDeg * Math.PI) / 180);
    }

    // SE drop shadow
    ctx.fillStyle = palette.buildingShadow;
    ctx.beginPath();
    ctx.roundRect(-hw + sh, -hh - sh, blk.w, blk.h, 6);
    ctx.fill();

    // Main commercial massing silhouette
    ctx.fillStyle = palette.isDark
      ? tier === 3
        ? '#1C293E'
        : tier === 2
          ? '#182436'
          : '#152031'
      : isSunset
        ? tier === 3
          ? '#DFCCC4'
          : '#D6C4BC'
        : tier === 3
          ? '#D6DFE8'
          : '#DCE4EC';
    ctx.beginPath();
    ctx.roundRect(-hw, -hh, blk.w, blk.h, 5);
    ctx.fill();

    // Recessed rooftop architectural courtyard / skylight detail
    const insetX = blk.w * 0.16;
    const insetY = blk.h * 0.22;
    ctx.fillStyle = palette.isDark
      ? 'rgba(15, 23, 42, 0.52)'
      : 'rgba(148, 163, 184, 0.22)';
    ctx.fillRect(-hw + insetX, -hh + insetY, blk.w - insetX * 2, blk.h - insetY * 2);

    // Subtle roof grid line
    ctx.strokeStyle = palette.isDark
      ? 'rgba(148, 163, 184, 0.14)'
      : 'rgba(100, 116, 139, 0.18)';
    ctx.lineWidth = 1.0;
    ctx.beginPath();
    ctx.moveTo(-hw + 8, 0);
    ctx.lineTo(hw - 8, 0);
    ctx.stroke();

    // Perimeter architectural edge (faint warm-white building contour glow at night)
    if (palette.isDark) {
      const rimAlpha = (tier === 3 ? 0.34 : tier === 2 ? 0.25 : 0.18) * warmBreath;
      ctx.strokeStyle = `rgba(254, 243, 199, ${rimAlpha.toFixed(3)})`;
      ctx.lineWidth = tier === 3 ? 1.8 : 1.3;
      ctx.beginPath();
      ctx.roundRect(-hw, -hh, blk.w, blk.h, 5);
      ctx.stroke();

      // Tiny warm penthouse beacon accent on taller CBD towers
      if (tier === 3) {
        ctx.fillStyle = 'rgba(253, 230, 138, 0.32)';
        ctx.fillRect(-hw + insetX + 4, -hh + insetY + 4, (blk.w - insetX * 2) * 0.35, 3);
      }
    } else {
      ctx.strokeStyle = 'rgba(71, 85, 105, 0.24)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.roundRect(-hw, -hh, blk.w, blk.h, 5);
      ctx.stroke();
    }

    ctx.restore();
  }
  ctx.restore();
}

function drawBrt71Corridor(
  ctx: CanvasRenderingContext2D,
  corridor: BrtCorridorSpec,
  palette: WorldPalette,
  viewport: WorldBounds,
  zoom: number,
): void {
  if (corridor.points.length < 2) return;
  const bounds = computePolylineBounds(corridor.points);
  if (!boundsIntersect(bounds, viewport, 100)) return;

  // Crisp & prominent when zoom >= 0.35; subtle reference corridor below 0.35
  const isDetailed = zoom >= 0.35;
  const visibility = isDetailed ? 1.0 : 0.45;
  const baseColor = palette.isDark ? '#FB7185' : corridor.color || '#EF4444';

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // 1. Soft red dedicated BRT lane casing
  ctx.strokeStyle = palette.isDark
    ? `rgba(244, 63, 94, ${(0.22 * visibility).toFixed(3)})`
    : `rgba(239, 68, 68, ${(0.18 * visibility).toFixed(3)})`;
  ctx.lineWidth = isDetailed ? 13 : 9;
  ctx.beginPath();
  ctx.moveTo(corridor.points[0].x, corridor.points[0].y);
  for (let i = 1; i < corridor.points.length; i++) {
    ctx.lineTo(corridor.points[i].x, corridor.points[i].y);
  }
  ctx.stroke();

  // 2. Crisp dashed red BRT exclusive lane line
  ctx.strokeStyle = baseColor;
  ctx.globalAlpha = isDetailed ? 0.88 : 0.42;
  ctx.lineWidth = isDetailed ? Math.max(2.6, Math.min(5.2, 2.0 / Math.max(0.35, zoom))) : 2.2;
  ctx.setLineDash([14, 10]);
  ctx.beginPath();
  ctx.moveTo(corridor.points[0].x, corridor.points[0].y);
  for (let i = 1; i < corridor.points.length; i++) {
    ctx.lineTo(corridor.points[i].x, corridor.points[i].y);
  }
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.globalAlpha = 1;

  // 3. BRT 71 median island station markers (clearly visible when zoom >= 0.35)
  if (isDetailed) {
    const stopR = Math.max(5.5, Math.min(10, 4.6 / Math.max(0.35, zoom)));
    for (let i = 0; i < corridor.stops.length; i++) {
      const stop = corridor.stops[i];
      const stopBounds: WorldBounds = {
        minX: stop.pos.x - 40,
        maxX: stop.pos.x + 40,
        minY: stop.pos.y - 40,
        maxY: stop.pos.y + 40,
      };
      if (!boundsIntersect(stopBounds, viewport, 40)) continue;

      // Median island platform pill
      ctx.fillStyle = palette.isDark ? 'rgba(15, 23, 42, 0.9)' : 'rgba(255, 255, 255, 0.94)';
      ctx.strokeStyle = baseColor;
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.roundRect(stop.pos.x - stopR * 1.9, stop.pos.y - stopR * 0.95, stopR * 3.8, stopR * 1.9, stopR * 0.9);
      ctx.fill();
      ctx.stroke();

      // Inner red indicator core
      ctx.fillStyle = baseColor;
      ctx.beginPath();
      ctx.arc(stop.pos.x, stop.pos.y, stopR * 0.45, 0, Math.PI * 2);
      ctx.fill();

      // Upright station micro-badge when zoomed in slightly further
      if (zoom >= 0.42) {
        ctx.save();
        ctx.translate(stop.pos.x, stop.pos.y - stopR * 1.9 - 9);
        ctx.scale(1, -1);
        const fontPx = Math.max(10, Math.min(16, 8.5 / zoom));
        ctx.font = `700 ${Math.round(fontPx)}px sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const label = `71 · ${stop.name}`;
        const textW = ctx.measureText(label).width + 10;
        const boxH = fontPx + 6;
        ctx.fillStyle = palette.isDark
          ? 'rgba(15, 23, 42, 0.86)'
          : 'rgba(255, 255, 255, 0.9)';
        ctx.strokeStyle = baseColor;
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.roundRect(-textW * 0.5, -boxH * 0.5, textW, boxH, 4);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = palette.isDark ? '#FDA4AF' : '#B91C1C';
        ctx.fillText(label, 0, 0.5);
        ctx.restore();
      }
    }
  }

  ctx.restore();
}

/**
 * Draw surrounding Hongqiao metropolitan landmarks in world coordinates (+x East, +y North):
 * 1. National Exhibition and Convention Center ("Four-Leaf Clover")
 * 2. Hongqiao CBD Core commercial blocks
 * 3. Route 71 Medium-Capacity BRT dedicated corridor & stops
 */
export function drawSurroundingLandmarks(
  ctx: CanvasRenderingContext2D,
  palette: WorldPalette,
  viewport: WorldBounds,
  zoom: number,
  timeSec: number,
  override?: LandmarksDataOverride,
): void {
  const necc = override?.necc ?? DEFAULT_NECC_CLOVER;
  const cbdBlocks = override?.cbdBlocks ?? DEFAULT_CBD_BLOCKS;
  const brtCorridor = override?.brtCorridor ?? DEFAULT_BRT71_CORRIDOR;

  drawCbdBlocks(ctx, cbdBlocks, palette, viewport, timeSec);
  drawNeccClover(ctx, necc, palette, viewport, zoom, timeSec);
  drawBrt71Corridor(ctx, brtCorridor, palette, viewport, zoom);
}
