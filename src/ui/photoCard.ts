export interface PhotoCardMeta {
  simTimeStr: string;
  metarText: string;
  runwayFlowLabel: string;
  headline?: string;
  subline?: string;
}

/**
 * Format a timestamped export filename: `tinysha-ZSSS-YYYYMMDD-HHMMSS.png`.
 */
export function formatPhotoCardFilename(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const yyyy = now.getFullYear();
  const mm = pad(now.getMonth() + 1);
  const dd = pad(now.getDate());
  const hh = pad(now.getHours());
  const mi = pad(now.getMinutes());
  const ss = pad(now.getSeconds());
  return `tinysha-ZSSS-${yyyy}${mm}${dd}-${hh}${mi}${ss}.png`;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function truncateText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (maxWidth <= 0) return '';
  if (ctx.measureText(text).width <= maxWidth) return text;
  const ellipsis = '…';
  let end = text.length;
  while (end > 1 && ctx.measureText(text.slice(0, end) + ellipsis).width > maxWidth) {
    end--;
  }
  return text.slice(0, Math.max(1, end)) + ellipsis;
}

/**
 * Capture the current viewport canvas onto an offscreen canvas with an aviation-spotter
 * souvenir info bar overlay and trigger a PNG download.
 */
export function capturePhotoCard(sourceCanvas: HTMLCanvasElement, meta: PhotoCardMeta): boolean {
  try {
    if (typeof document === 'undefined' || !sourceCanvas) return false;
    const width = sourceCanvas.width;
    const height = sourceCanvas.height;
    if (width <= 0 || height <= 0) return false;

    const offscreen = document.createElement('canvas');
    offscreen.width = width;
    offscreen.height = height;
    const ctx = offscreen.getContext('2d');
    if (!ctx) return false;

    // 1. Copy current viewport canvas
    ctx.drawImage(sourceCanvas, 0, 0, width, height);

    // Responsive scale relative to a 1080p-ish reference
    const scale = Math.max(0.75, Math.min(2.2, Math.min(width / 1280, height / 720)));
    const pad = Math.round(22 * scale);

    // 2. Subtle bottom gradient vignette so the souvenir bar sits crisply
    const vignetteH = Math.round(170 * scale);
    const vignette = ctx.createLinearGradient(0, height - vignetteH, 0, height);
    vignette.addColorStop(0, 'rgba(11, 18, 32, 0)');
    vignette.addColorStop(1, 'rgba(11, 18, 32, 0.72)');
    ctx.fillStyle = vignette;
    ctx.fillRect(0, height - vignetteH, width, vignetteH);

    // 3. Subtle spotter viewfinder corner brackets
    const cornerLen = Math.round(18 * scale);
    ctx.save();
    ctx.strokeStyle = 'rgba(248, 250, 252, 0.32)';
    ctx.lineWidth = Math.max(1.5, 2 * scale);
    const inset = Math.round(14 * scale);
    const corners: [number, number, number, number][] = [
      [inset, inset, 1, 1],
      [width - inset, inset, -1, 1],
      [inset, height - inset, 1, -1],
      [width - inset, height - inset, -1, -1],
    ];
    for (const [cx, cy, dx, dy] of corners) {
      ctx.beginPath();
      ctx.moveTo(cx + dx * cornerLen, cy);
      ctx.lineTo(cx, cy);
      ctx.lineTo(cx, cy + dy * cornerLen);
      ctx.stroke();
    }
    ctx.restore();

    // 4. Bottom translucent dark souvenir info bar
    const barH = Math.round(92 * scale);
    const barX = pad;
    const barY = height - barH - pad;
    const barW = width - pad * 2;
    const barR = Math.round(14 * scale);

    ctx.save();
    drawRoundedRect(ctx, barX, barY, barW, barH, barR);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.84)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.32)';
    ctx.lineWidth = Math.max(1, 1.2 * scale);
    ctx.stroke();

    // Left accent stripe
    const stripeW = Math.max(3, Math.round(4 * scale));
    drawRoundedRect(
      ctx,
      barX + Math.round(12 * scale),
      barY + Math.round(16 * scale),
      stripeW,
      barH - Math.round(32 * scale),
      stripeW / 2,
    );
    ctx.fillStyle = '#38bdf8';
    ctx.fill();

    const sansFont = "'Inter', -apple-system, BlinkMacSystemFont, 'PingFang SC', 'Microsoft YaHei', sans-serif";
    const monoFont = "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";

    const innerLeft = barX + Math.round(28 * scale);
    const innerRight = barX + barW - Math.round(20 * scale);
    const rightColW = Math.min(Math.round(420 * scale), barW * 0.44);
    const leftMaxW = Math.max(80, barW - rightColW - Math.round(56 * scale));

    // Top-left brand line with live green dot
    const dotR = Math.round(4.5 * scale);
    const row1Y = barY + Math.round(28 * scale);
    ctx.beginPath();
    ctx.arc(innerLeft + dotR, row1Y - Math.round(4 * scale), dotR, 0, Math.PI * 2);
    ctx.fillStyle = '#22c55e';
    ctx.fill();

    ctx.fillStyle = '#f8fafc';
    ctx.font = `700 ${Math.round(15 * scale)}px ${sansFont}`;
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    const brandText = 'TINY SHA · ZSSS 上海虹桥综合枢纽';
    ctx.fillText(
      truncateText(ctx, brandText, leftMaxW - Math.round(16 * scale)),
      innerLeft + Math.round(16 * scale),
      row1Y,
    );

    // Bottom-left headline / subline (selected entity or air-rail sync shot tagline)
    const headline = (meta.headline || '空铁联运 · 实时微缩拍机纪念视景').trim();
    const subline = (meta.subline || 'SHANGHAI HONGQIAO INTERNATIONAL AIRPORT & RAIL HUB').trim();

    ctx.fillStyle = '#38bdf8';
    ctx.font = `600 ${Math.round(13.5 * scale)}px ${sansFont}`;
    ctx.fillText(truncateText(ctx, headline, leftMaxW), innerLeft, barY + Math.round(54 * scale));

    ctx.fillStyle = '#94a3b8';
    ctx.font = `500 ${Math.round(11 * scale)}px ${sansFont}`;
    ctx.fillText(truncateText(ctx, subline, leftMaxW), innerLeft, barY + Math.round(74 * scale));

    // Right column: Simulation clock, runway flow mode, live METAR
    ctx.textAlign = 'right';
    ctx.fillStyle = '#f8fafc';
    ctx.font = `700 ${Math.round(14 * scale)}px ${monoFont}`;
    const clockFlowText = `${meta.simTimeStr}  ·  ${meta.runwayFlowLabel}`;
    ctx.fillText(truncateText(ctx, clockFlowText, rightColW), innerRight, barY + Math.round(32 * scale));

    ctx.fillStyle = '#cbd5e1';
    ctx.font = `500 ${Math.round(11.5 * scale)}px ${monoFont}`;
    ctx.fillText(truncateText(ctx, meta.metarText, rightColW), innerRight, barY + Math.round(56 * scale));

    ctx.fillStyle = '#64748b';
    ctx.font = `500 ${Math.round(10 * scale)}px ${monoFont}`;
    ctx.fillText('SPOTTER CARD · ZSSS / AOH', innerRight, barY + Math.round(75 * scale));
    ctx.restore();

    // 5. Export PNG and trigger download
    const dataUrl = offscreen.toDataURL('image/png');
    if (!dataUrl || !dataUrl.startsWith('data:image/png')) return false;

    const link = document.createElement('a');
    link.download = formatPhotoCardFilename();
    link.href = dataUrl;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    link.remove();

    return true;
  } catch {
    return false;
  }
}
