import type { HubTelemetrySnapshot } from './hud';
import { escapeAttr, escapeHtml } from './escapeHtml';

export interface FlightHourBucket {
  hour: number;
  dep: number;
  arr: number;
}

export interface HsrHourBucket {
  hour: number;
  count: number;
}

export interface TelemetryRenderData extends HubTelemetrySnapshot {
  flightHistogram: FlightHourBucket[];
  hsrHistogram: HsrHourBucket[];
  currentHour: number;
  manualAtcMode: boolean;
  singleRunwayMode: boolean;
}

function clampPct(occupied: number, total: number): number {
  if (total <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((occupied / total) * 100)));
}

function barHeightPct(value: number, maxVal: number): number {
  if (value <= 0 || maxVal <= 0) return 0;
  return Math.max(6, Math.min(100, Math.round((value / maxVal) * 100)));
}

/**
 * Render the AOC hub telemetry popover HTML including KPIs, stand occupancy bars,
 * 24-hour aviation/HSR tide histogram, 16-track heatmap, and Mini ATC drill toggles.
 */
export function renderTelemetryHtml(data: TelemetryRenderData): string {
  const isNorth = data.runwayFlow === 'NORTH_36';
  const flowBadge = data.singleRunwayMode
    ? isNorth
      ? '36L 混合'
      : '18R 混合'
    : isNorth
      ? 'NORTH 36'
      : 'SOUTH 18';
  const flowDesc = data.singleRunwayMode
    ? isNorth
      ? '单跑道混合演练 · 36L 起降共用'
      : '单跑道混合演练 · 18R 起降共用'
    : isNorth
      ? '向北运行 · 36L起飞 / 36R降落'
      : '向南运行 · 18R起飞 / 18L降落';

  const flightByHour = new Map<number, FlightHourBucket>();
  for (const b of data.flightHistogram) {
    flightByHour.set(b.hour, b);
  }
  const hsrByHour = new Map<number, number>();
  for (const b of data.hsrHistogram) {
    hsrByHour.set(b.hour, b.count);
  }

  let peakVal = 1;
  const hourlySlots: { hour: number; dep: number; arr: number; flights: number; hsr: number }[] = [];
  for (let h = 0; h < 24; h++) {
    const f = flightByHour.get(h);
    const dep = f?.dep ?? 0;
    const arr = f?.arr ?? 0;
    const flights = dep + arr;
    const hsr = hsrByHour.get(h) ?? 0;
    if (flights > peakVal) peakVal = flights;
    if (hsr > peakVal) peakVal = hsr;
    hourlySlots.push({ hour: h, dep, arr, flights, hsr });
  }

  const currentHour = ((Math.floor(data.currentHour) % 24) + 24) % 24;

  const tideColsHtml = hourlySlots
    .map((slot) => {
      const hh = String(slot.hour).padStart(2, '0');
      const isCurrent = slot.hour === currentHour;
      const flightPct = barHeightPct(slot.flights, peakVal);
      const hsrPct = barHeightPct(slot.hsr, peakVal);
      const tooltip = `${hh}:00–${hh}:59 · 航班 ${slot.flights}班（出${slot.dep}/进${slot.arr}）· 高铁 ${slot.hsr}趟 · 点击跳转至 ${hh}:00`;
      return `
        <button
          type="button"
          class="tide-col${isCurrent ? ' current' : ''}"
          data-tide-hour="${slot.hour}"
          title="${escapeAttr(tooltip)}"
          aria-label="${escapeAttr(tooltip)}"
        >
          <span class="tide-bars">
            <span class="tide-bar tide-bar-flight" style="height:${flightPct}%"></span>
            <span class="tide-bar tide-bar-hsr" style="height:${hsrPct}%"></span>
          </span>
        </button>
      `;
    })
    .join('');

  const trackCellsHtml = data.trackStates
    .map((st, idx) => {
      const cls =
        st === 'BOARDING'
          ? 'boarding'
          : st === 'ARRIVING'
            ? 'arriving'
            : st === 'DEPARTING'
              ? 'departing'
              : '';
      const trainNo = data.trackTrainNos[idx];
      const title = trainNo ? `${idx + 1}道 · ${trainNo}` : `${idx + 1}道 空闲`;
      return `<div class="track-cell ${cls}" title="${escapeAttr(title)}">${idx + 1}</div>`;
    })
    .join('');

  return `
    <div class="card-header" style="margin-bottom:6px;">
      <div class="card-title">虹桥枢纽 AOC 运行态势</div>
      <span class="badge ${data.singleRunwayMode ? 'badge-c919' : 'badge-takeoff'}">${escapeHtml(flowBadge)}</span>
    </div>
    <div class="muted" style="font-size:10.5px;margin-bottom:8px;">${escapeHtml(flowDesc)}</div>

    <div class="grid-2" style="margin-top:0;margin-bottom:10px;">
      <div class="kv"><div class="kv-label">本小时计划起降</div><div class="kv-val mono">${escapeHtml(data.hourlyFlights)} 班</div></div>
      <div class="kv"><div class="kv-label">滑行/等待队列</div><div class="kv-val mono">${escapeHtml(data.taxiQueueCount)} 架</div></div>
      <div class="kv"><div class="kv-label">未来1h高铁开行</div><div class="kv-val mono">${escapeHtml(data.hsrNextHourCount)} 趟</div></div>
      <div class="kv"><div class="kv-label">在线轨道/接驳</div><div class="kv-val mono">${escapeHtml(data.activeTransitCount)} 车组</div></div>
    </div>

    <div class="occ-row"><span>T2 廊桥机位占用</span><span class="mono">${escapeHtml(data.t2Occupied)} / ${escapeHtml(data.t2Total)}</span></div>
    <div class="occ-bar"><div class="occ-fill" style="width:${clampPct(data.t2Occupied, data.t2Total)}%"></div></div>
    <div class="occ-row"><span>T1 廊桥机位占用</span><span class="mono">${escapeHtml(data.t1Occupied)} / ${escapeHtml(data.t1Total)}</span></div>
    <div class="occ-bar"><div class="occ-fill" style="width:${clampPct(data.t1Occupied, data.t1Total)}%"></div></div>
    <div class="occ-row"><span>远机位 / 公务机坪</span><span class="mono">${escapeHtml(data.remoteOccupied)} / ${escapeHtml(data.remoteTotal)}</span></div>
    <div class="occ-bar"><div class="occ-fill amber" style="width:${clampPct(data.remoteOccupied, data.remoteTotal)}%"></div></div>

    <div class="tide-section">
      <div class="tide-header">
        <span>24h 枢纽潮汐峰谷（点击柱子跳转时段）</span>
        <span class="tide-legend">
          <span class="tide-dot flight"></span>航班
          <span class="tide-dot hsr"></span>高铁
        </span>
      </div>
      <div class="tide-chart" role="group" aria-label="24小时航班与高铁潮汐柱状图">
        ${tideColsHtml}
      </div>
      <div class="tide-axis mono muted">
        <span>00</span><span>06</span><span>12</span><span>18</span><span>23h</span>
      </div>
    </div>

    <div style="font-size:11px;font-weight:600;margin-top:8px;">虹桥站 16 股道实时占用（绿停靠 · 蓝进站 · 橙出站）</div>
    <div class="track-heat-grid">
      ${trackCellsHtml}
    </div>

    <div class="atc-drill-section">
      <div class="atc-drill-title">Mini ATC 调度演练</div>
      <div class="atc-drill-controls">
        <button
          type="button"
          class="atc-toggle-btn${data.manualAtcMode ? ' active' : ''}"
          id="btn-toggle-atc-mode"
          aria-pressed="${data.manualAtcMode ? 'true' : 'false'}"
        >
          <span>🛫 手动起飞放行</span>
          <span class="mono atc-state-tag">${data.manualAtcMode ? '开启' : '关闭'}</span>
        </button>
        <button
          type="button"
          class="atc-toggle-btn${data.singleRunwayMode ? ' active' : ''}"
          id="btn-toggle-single-rwy"
          aria-pressed="${data.singleRunwayMode ? 'true' : 'false'}"
        >
          <span>🛬 单跑道混合演练</span>
          <span class="mono atc-state-tag">${data.singleRunwayMode ? '开启' : '关闭'}</span>
        </button>
      </div>
    </div>
  `;
}
