import {
  formatMinHHMM,
  getShanghaiMinutesOfDay,
  resolveHsrLivery,
  type AohTrainLite,
} from '../data/hsrTrains';
import type { AircraftState } from '../data/provider';
import type { HsrTrain } from '../sim/transitSim';
import { escapeAttr, escapeHtml } from './escapeHtml';
import type { HudActions, HudState } from './hud';

type HsrStopTuple = [string, string, string];

type AohTrainWithStops = AohTrainLite & {
  stops?: HsrStopTuple[];
};

type HsrTrainWithTimetable = HsrTrain & {
  role?: AohTrainLite['role'];
  arriveTimeStr?: string | null;
  departTimeStr?: string | null;
  directionLabel?: string | null;
  stops?: HsrStopTuple[];
};

type StopProgressState = 'passed' | 'current' | 'upcoming';

const SAFE_COLOR_RE = /^[#a-zA-Z0-9(),.%\s-]+$/;
const SAFE_TONES = new Set(['green', 'amber', 'cyan', 'rose', 'slate']);

function parseHHMM(timeStr: string | undefined | null): number | null {
  if (!timeStr) return null;
  const match = /^(\d{1,2}):(\d{2})$/.exec(timeStr.trim());
  if (!match) return null;
  const hh = Number(match[1]);
  const mm = Number(match[2]);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
  return hh * 60 + mm;
}

function formatStopDwell(arrive: string, depart: string, idx: number, total: number): string {
  const arrTrim = arrive.trim();
  const depTrim = depart.trim();
  if (arrTrim === '----' || (idx === 0 && parseHHMM(arrTrim) === null)) {
    return '始发';
  }
  if (depTrim === '----' || (idx === total - 1 && parseHHMM(depTrim) === null)) {
    return '终到';
  }
  const arrMin = parseHHMM(arrTrim);
  const depMin = parseHHMM(depTrim);
  if (arrMin !== null && depMin !== null) {
    let diff = depMin - arrMin;
    if (diff < 0) diff += 1440;
    return `${diff}分`;
  }
  return '--';
}

function resolveStopProgressStates(
  stops: HsrStopTuple[],
  hubIdx: number,
  simMin: number,
): StopProgressState[] {
  if (hubIdx >= 0) {
    return stops.map((_, idx) =>
      idx < hubIdx ? 'passed' : idx === hubIdx ? 'current' : 'upcoming',
    );
  }

  // Fallback when Shanghai Hongqiao is absent from stops: compare unwrapped stop timeline against simMin
  const unwrapped: { arr: number | null; dep: number | null }[] = [];
  let dayOffset = 0;
  let lastTime = -1;
  for (const [, arrStr, depStr] of stops) {
    let arr = parseHHMM(arrStr);
    if (arr !== null) {
      arr += dayOffset;
      if (lastTime >= 0 && arr < lastTime) {
        dayOffset += 1440;
        arr += 1440;
      }
      lastTime = arr;
    }
    let dep = parseHHMM(depStr);
    if (dep !== null) {
      dep += dayOffset;
      if (lastTime >= 0 && dep < lastTime) {
        dayOffset += 1440;
        dep += 1440;
      }
      lastTime = dep;
    }
    unwrapped.push({ arr, dep });
  }

  const firstMin = unwrapped[0]?.dep ?? unwrapped[0]?.arr ?? 0;
  const effectiveSim =
    lastTime >= 1440 && simMin < firstMin - 120 ? simMin + 1440 : simMin;

  return unwrapped.map(({ arr, dep }) => {
    const start = arr ?? dep;
    const end = dep ?? arr;
    if (end !== null && effectiveSim > end) return 'passed';
    if (start !== null && end !== null && effectiveSim >= start && effectiveSim <= end) {
      return 'current';
    }
    return 'upcoming';
  });
}

function sanitizeColor(color: string | undefined, fallback = '#38bdf8'): string {
  if (!color) return fallback;
  const trimmed = color.trim();
  return SAFE_COLOR_RE.test(trimmed) ? trimmed : fallback;
}

function sanitizeTone(tone: string | undefined, fallback = 'slate'): string {
  return tone && SAFE_TONES.has(tone) ? tone : fallback;
}

function sanitizeImageUrl(url: string | undefined): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (/^https?:\/\//i.test(trimmed) || trimmed.startsWith('/')) {
    return trimmed;
  }
  return null;
}

export function phaseLabelZh(ac: AircraftState): string {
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
  }
}

export class InspectorView {
  private readonly container: HTMLElement;
  private readonly actions: HudActions;
  private readonly onOpenHubBoardFiltered: (tab: 'metro' | 'bus', filterValue: string) => void;

  private lastSignature = '';
  private currentAircraft: AircraftState | null = null;
  private currentFollowTargetId: string | null = null;
  private currentMetroStationKey: string | null = null;
  private currentBusHubId: string | null = null;
  private lastHsrTrainId: string | null = null;
  private lastHsrStopsCount = 0;

  constructor(
    container: HTMLElement,
    actions: HudActions,
    onOpenHubBoardFiltered: (tab: 'metro' | 'bus', filterValue: string) => void,
  ) {
    this.container = container;
    this.actions = actions;
    this.onOpenHubBoardFiltered = onOpenHubBoardFiltered;
    this.bindDelegatedEvents();
  }

  private bindDelegatedEvents(): void {
    this.container.addEventListener('click', (e) => {
      const target = e.target as HTMLElement;

      if (target.closest('#btn-close-insp')) {
        this.actions.onCloseInspector();
        return;
      }
      if (target.closest('#btn-follow')) {
        if (this.currentFollowTargetId) {
          this.actions.onToggleFollow(this.currentFollowTargetId);
        }
        return;
      }
      if (target.closest('#btn-tail-gps')) {
        if (this.currentAircraft) {
          this.actions.onQueryTailGps(this.currentAircraft);
        }
        return;
      }

      const metroRow = target.closest<HTMLElement>('[data-st-metro-line]');
      if (metroRow?.dataset.stMetroLine) {
        this.actions.onSelectMetroLine(metroRow.dataset.stMetroLine);
        return;
      }
      if (target.closest('#btn-open-metro-fids')) {
        if (this.currentMetroStationKey) {
          this.onOpenHubBoardFiltered('metro', this.currentMetroStationKey);
        }
        return;
      }

      const busRow = target.closest<HTMLElement>('[data-st-bus-route]');
      if (busRow?.dataset.stBusRoute) {
        this.actions.onSelectBusRoute(busRow.dataset.stBusRoute);
        return;
      }
      if (target.closest('#btn-open-bus-fids')) {
        if (this.currentBusHubId) {
          this.onOpenHubBoardFiltered('bus', this.currentBusHubId);
        }
      }
    });
  }

  public render(state: HudState): void {
    const selected = state.selected;
    if (!selected) {
      this.currentAircraft = null;
      this.currentFollowTargetId = null;
      this.currentMetroStationKey = null;
      this.currentBusHubId = null;
      if (this.lastSignature !== '') {
        this.lastSignature = '';
        this.container.innerHTML = '';
      }
      return;
    }

    if (selected.kind === 'aircraft') {
      const ac = selected.aircraft;
      this.currentAircraft = ac;
      this.currentFollowTargetId = ac.id;
      this.currentMetroStationKey = null;
      this.currentBusHubId = null;

      const isFollowing = state.followEntityId === ac.id;
      const gpsMatch = state.lastTailGps?.aircraftId === ac.id ? state.lastTailGps : null;
      const isLoadingGps = state.gpsLoadingId === ac.id;
      const hdgDeg = ((Math.round(ac.heading) % 360) + 360) % 360;
      const hdgStr = `${String(hdgDeg).padStart(3, '0')}°`;

      const sig = `ac:${ac.id}:${ac.phase}:${ac.altitudeFt}:${ac.speedKt}:${hdgDeg}:${ac.runwayId}:${isFollowing}:${isLoadingGps}:${ac.liveGpsUpdatedAt ?? ''}:${ac.myFlownCount ?? 0}:${ac.myLastFlownDate ?? ''}`;
      if (sig === this.lastSignature) return;
      this.lastSignature = sig;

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

      const callsignHtml =
        ac.callsign && ac.callsign !== ac.flightNumber
          ? `<span class="muted mono" style="font-size:11px;font-weight:500;">${escapeHtml(ac.callsign)}</span>`
          : '';

      const flownBar =
        ac.myFlownCount && ac.myFlownCount > 0
          ? `<div class="flown-footprint-bar">✦ 我的飞行足迹 · 曾乘坐 <strong>${escapeHtml(ac.myFlownCount)}</strong> 次${ac.myLastFlownDate ? ` · 最近 ${escapeHtml(ac.myLastFlownDate)}` : ''}</div>`
          : '';

      const gateDisp = ac.boardGate
        ? `${ac.terminal} · ${ac.boardGate}口 (${ac.standGate || ac.gateId}位)`
        : `${ac.terminal}-${ac.gateId}`;

      const metaParts: string[] = [];
      if (ac.genericModel) metaParts.push(ac.genericModel);
      if (ac.aircraftAge !== undefined) metaParts.push(`机龄${ac.aircraftAge}年`);
      if (ac.ontimeRate) metaParts.push(`准点率 ${ac.ontimeRate}`);

      const safePicUrl = gpsMatch ? sanitizeImageUrl(gpsMatch.loc.pic) : null;
      const gpsBlock = gpsMatch
        ? `<div class="kv" style="grid-column:1/-1;margin-top:2px;">
            <div class="kv-label">飞常准实时 ADS-B 位置 (${escapeHtml(gpsMatch.loc.anum)} · ${escapeHtml(ac.liveGpsUpdatedAt ?? '')})</div>
            <div class="kv-val mono" style="font-size:11px;">
              ${escapeHtml(gpsMatch.loc.lat.toFixed(4))}°N, ${escapeHtml(gpsMatch.loc.lng.toFixed(4))}°E · 距虹桥 ${escapeHtml(gpsMatch.distanceKm.toFixed(1))} km · ${gpsMatch.onMap ? '已在机场画面定位' : '当前位于航路外场'}
            </div>
            ${safePicUrl ? `<img src="${escapeAttr(safePicUrl)}" alt="${escapeAttr(ac.registration)}" style="margin-top:6px;width:100%;max-height:92px;object-fit:cover;border-radius:6px;" />` : ''}
          </div>`
        : '';

      this.container.innerHTML = `
        <div class="card">
          <div class="card-header">
            <div class="card-title" style="flex-wrap:wrap;">
              <span style="display:inline-block;width:10px;height:10px;border-radius:3px;background:${sanitizeColor(ac.airline.tailAccent)};"></span>
              <span>${escapeHtml(ac.flightNumber)}</span>
              ${callsignHtml}
              <span>· ${escapeHtml(ac.airline.nameZh)}</span>
              ${liveryBadge}
            </div>
            <div style="display:flex;gap:4px;">
              <button type="button" class="icon-btn" id="btn-follow">${isFollowing ? '取消跟随' : '跟随视角'}</button>
              <button type="button" class="icon-btn" id="btn-close-insp">✕</button>
            </div>
          </div>
          ${flownBar}
          <div class="muted" style="font-size:11px;margin-bottom:4px;">
            ${escapeHtml(ac.originCity)} (${escapeHtml(ac.originIata)}) → ${escapeHtml(ac.destCity)} (${escapeHtml(ac.destIata)})${ac.checkinZone ? ` · ${escapeHtml(ac.checkinZone)}` : ''}
          </div>
          ${metaParts.length > 0 ? `<div class="muted" style="font-size:10.5px;margin-bottom:4px;">${escapeHtml(metaParts.join(' · '))}</div>` : ''}
          ${ac.delayReason ? `<div style="font-size:11px;color:#fb7185;margin-bottom:4px;">⚠ ${escapeHtml(ac.delayReason)}</div>` : ''}
          ${ac.specialNote ? `<div style="font-size:11px;color:#fbbf24;margin-bottom:6px;">★ ${escapeHtml(ac.specialNote)}</div>` : ''}
          <div class="grid-2">
            <div class="kv"><div class="kv-label">机型 / 注册号</div><div class="kv-val mono">${escapeHtml(ac.model)} · ${escapeHtml(ac.registration)}</div></div>
            <div class="kv"><div class="kv-label">当前状态</div><div class="kv-val">${escapeHtml(phaseLabelZh(ac))}</div></div>
            <div class="kv"><div class="kv-label">航站楼 / 登机口</div><div class="kv-val mono">${escapeHtml(gateDisp)}</div></div>
            <div class="kv"><div class="kv-label">跑道</div><div class="kv-val mono">${escapeHtml(ac.runwayId || '--')}</div></div>
            <div class="kv"><div class="kv-label">高度 / 速度</div><div class="kv-val mono">${escapeHtml(ac.altitudeFt)} ft · ${escapeHtml(ac.speedKt)} kt</div></div>
            <div class="kv"><div class="kv-label">航向</div><div class="kv-val mono">${escapeHtml(hdgStr)}</div></div>
            ${gpsBlock}
          </div>
          ${
            ac.rawAnum
              ? `<div style="margin-top:8px;display:flex;justify-content:flex-end;">
                  <button type="button" class="icon-btn" id="btn-tail-gps" ${isLoadingGps ? 'disabled' : ''}>
                    ${isLoadingGps ? '查询实时位置中...' : '📡 查实时位置'}
                  </button>
                </div>`
              : ''
          }
        </div>
      `;
      return;
    }

    if (selected.kind === 'hsr') {
      const tr = selected.train as HsrTrainWithTimetable;
      this.currentAircraft = null;
      this.currentFollowTargetId = tr.id;
      this.currentMetroStationKey = null;
      this.currentBusHubId = null;

      const scheduleRec = this.actions.onGetHsrScheduleMap?.().get(tr.trainNo) as
        | AohTrainWithStops
        | undefined;
      const stops =
        Array.isArray(tr.stops) && tr.stops.length >= 2
          ? tr.stops
          : Array.isArray(scheduleRec?.stops) && scheduleRec.stops.length >= 2
            ? scheduleRec.stops
            : undefined;
      const stopsLen = stops?.length ?? 0;

      const role: AohTrainLite['role'] =
        tr.role ??
        scheduleRec?.role ??
        (tr.startStation === '上海虹桥'
          ? 'ORIGINATING'
          : tr.endStation === '上海虹桥'
            ? 'TERMINATING'
            : 'THROUGH');

      const directionText =
        tr.directionLabel ||
        (role === 'ORIGINATING'
          ? tr.direction === 'NORTH'
            ? '北上 · 经北咽喉发车'
            : '南下 · 经南咽喉发车'
          : role === 'TERMINATING'
            ? tr.direction === 'SOUTH'
              ? '北来终到 · 经北咽喉进站'
              : '南来终到 · 经南咽喉进站'
            : tr.direction === 'NORTH'
              ? '北上经停 · 经南咽喉进 / 北咽喉出'
              : '南下经停 · 经北咽喉进 / 南咽喉出');

      const simMin = getShanghaiMinutesOfDay(state.simNowDate);
      const isFollowing = state.followEntityId === tr.id;
      const sig = `hsr:${tr.id}:${tr.trainNo}:${tr.status}:${Math.round(tr.speedKmh)}:${isFollowing}:${role}:${directionText}:${Math.floor(simMin)}:${stopsLen}`;
      if (sig === this.lastSignature) return;
      this.lastSignature = sig;

      const roleBadge =
        role === 'ORIGINATING'
          ? '<span class="badge badge-takeoff">始发</span>'
          : role === 'TERMINATING'
            ? '<span class="badge badge-land">终到</span>'
            : '<span class="badge badge-c919">经停</span>';

      const stLabel =
        tr.status === 'BOARDING'
          ? role === 'TERMINATING'
            ? '终到站台下客'
            : role === 'ORIGINATING'
              ? '站台检票待发'
              : '站台停靠上下客'
          : tr.status === 'ARRIVING'
            ? '进站减速'
            : '准点发车出站';

      const yardLabel = tr.yard === 'COMPREHENSIVE' ? '综合场' : '高速场';
      const emuLabel = tr.emuModel || tr.model;
      const livery = resolveHsrLivery(tr.emuModel, tr.emuNos, tr.model);
      const coupledSuffix =
        tr.carCount === 16
          ? livery.hasDoubleNoseCoupler
            ? ' · 8+8重联'
            : ' · 长编16节'
          : ' · 单组8节';
      const emuNosStr = tr.emuNos?.length ? tr.emuNos.join(' + ') : '';
      const prevStation = tr.prevStation ?? scheduleRec?.prevStation;
      const nextStation = tr.nextStation ?? scheduleRec?.nextStation;
      const subStationParts: string[] = [];
      if (prevStation) subStationParts.push(`前站 ${prevStation}`);
      if (nextStation) subStationParts.push(`下站 ${nextStation}`);
      const dualBadge = tr.trainNo.includes('/') ? '<span class="badge badge-taxi">双车次</span>' : '';
      const routeText =
        tr.startStation && tr.endStation ? `${tr.startStation} → ${tr.endStation}` : tr.route;

      let hubIdx = -1;
      if (stops) {
        hubIdx = stops.findIndex(([station]) => station.trim() === '上海虹桥');
        if (hubIdx < 0) {
          hubIdx = stops.findIndex(([station]) => station.includes('上海虹桥'));
        }
      }
      const hubStop = hubIdx >= 0 && stops ? stops[hubIdx] : undefined;

      const arriveTime =
        (tr.arriveTimeStr && tr.arriveTimeStr !== '----' && tr.arriveTimeStr !== '--:--'
          ? tr.arriveTimeStr
          : null) ??
        (scheduleRec?.aohArriveMin != null ? formatMinHHMM(scheduleRec.aohArriveMin) : null) ??
        (hubStop && hubStop[1] !== '----' ? hubStop[1] : null) ??
        (role === 'TERMINATING' && tr.schedTimeStr ? tr.schedTimeStr : null) ??
        '--:--';

      const departTime =
        (tr.departTimeStr && tr.departTimeStr !== '----' && tr.departTimeStr !== '--:--'
          ? tr.departTimeStr
          : null) ??
        (scheduleRec?.aohDepartMin != null ? formatMinHHMM(scheduleRec.aohDepartMin) : null) ??
        (hubStop && hubStop[2] !== '----' ? hubStop[2] : null) ??
        (role === 'ORIGINATING' && tr.schedTimeStr ? tr.schedTimeStr : null) ??
        '--:--';

      const hongqiaoTimeText =
        role === 'ORIGINATING'
          ? `发 ${departTime}`
          : role === 'TERMINATING'
            ? `到 ${arriveTime}`
            : `到 ${arriveTime} / 发 ${departTime}`;

      let timetableHtml = '';
      if (stops && stops.length >= 2) {
        const progressStates = resolveStopProgressStates(stops, hubIdx, Math.floor(simMin));
        const simTimeStr = formatMinHHMM(Math.floor(simMin));
        const rowsHtml = stops
          .map(([station, arrStr, depStr], idx) => {
            const rowState = progressStates[idx] ?? 'upcoming';
            const seqStr = String(idx + 1).padStart(2, '0');
            const isHub = idx === hubIdx;
            const dwellStr = formatStopDwell(arrStr, depStr, idx, stops.length);
            return `
              <tr class="hsr-tt-row ${rowState}">
                <td class="mono">${escapeHtml(seqStr)}</td>
                <td>
                  <span class="hsr-tt-station">
                    <span class="hsr-tt-station-name">${escapeHtml(station)}</span>
                    ${isHub ? '<span class="hsr-hub-pill">本枢纽</span>' : ''}
                  </span>
                </td>
                <td class="mono">${escapeHtml(arrStr)}</td>
                <td class="mono">${escapeHtml(depStr)}</td>
                <td class="mono">${escapeHtml(dwellStr)}</td>
              </tr>
            `;
          })
          .join('');

        timetableHtml = `
          <div class="hsr-timetable-section">
            <div class="hsr-timetable-header">
              <span>全程经停时刻表（共 ${escapeHtml(stops.length)} 站）</span>
              <span class="muted mono" style="font-size:10px;">${escapeHtml(simTimeStr)}</span>
            </div>
            <div class="hsr-timetable-wrap">
              <table class="hsr-tt-table">
                <thead>
                  <tr>
                    <th>站序</th>
                    <th>车站</th>
                    <th>到点</th>
                    <th>开点</th>
                    <th>停留</th>
                  </tr>
                </thead>
                <tbody>${rowsHtml}</tbody>
              </table>
            </div>
          </div>
        `;
      }

      const prevWrap = this.container.querySelector<HTMLElement>('.hsr-timetable-wrap');
      const preserveScrollTop =
        prevWrap && this.lastHsrTrainId === tr.id && this.lastHsrStopsCount === stopsLen
          ? prevWrap.scrollTop
          : null;

      this.container.innerHTML = `
        <div class="card">
          <div class="card-header">
            <div class="card-title" style="flex-wrap:wrap;">
              <span style="display:inline-block;width:10px;height:10px;border-radius:3px;background:${sanitizeColor(livery.stripe)};border:1px solid ${sanitizeColor(livery.nose)};"></span>
              <span class="badge badge-hsr">${escapeHtml(emuLabel)}</span>
              <span class="badge ${tr.carCount === 16 ? 'badge-c919' : 'badge-taxi'}">${escapeHtml(tr.carCount)}编组</span>
              ${roleBadge}
              ${dualBadge}
              <span>${escapeHtml(tr.trainNo)} 次</span>
            </div>
            <div style="display:flex;gap:4px;">
              <button type="button" class="icon-btn" id="btn-follow">${isFollowing ? '取消跟随' : '跟随视角'}</button>
              <button type="button" class="icon-btn" id="btn-close-insp">✕</button>
            </div>
          </div>
          <div style="font-size:12px;font-weight:600;margin-bottom:2px;">${escapeHtml(routeText)}</div>
          <div style="font-size:10.5px;color:${sanitizeColor(livery.stripe)};font-weight:600;margin-bottom:4px;">${escapeHtml(livery.label)}${escapeHtml(coupledSuffix)}</div>
          ${directionText ? `<div class="hsr-direction-line">${escapeHtml(directionText)}</div>` : ''}
          ${subStationParts.length ? `<div class="muted" style="font-size:10.5px;margin-bottom:4px;">${escapeHtml(subStationParts.join(' · '))}</div>` : ''}
          ${emuNosStr ? `<div class="muted mono" style="font-size:10.5px;margin-bottom:6px;">车号: ${escapeHtml(emuNosStr)}</div>` : ''}
          <div class="grid-2">
            <div class="kv"><div class="kv-label">场别 / 站台 / 检票</div><div class="kv-val mono">${escapeHtml(yardLabel)} · ${escapeHtml(tr.platform)} (${escapeHtml(tr.gate)})</div></div>
            <div class="kv"><div class="kv-label">运行速度</div><div class="kv-val mono">${escapeHtml(Math.round(tr.speedKmh))} km/h</div></div>
            <div class="kv"><div class="kv-label">当前状态</div><div class="kv-val">${escapeHtml(stLabel)}</div></div>
            <div class="kv"><div class="kv-label">虹桥时刻</div><div class="kv-val mono">${escapeHtml(hongqiaoTimeText)}</div></div>
          </div>
          ${timetableHtml}
        </div>
      `;

      this.lastHsrTrainId = tr.id;
      this.lastHsrStopsCount = stopsLen;
      const nextWrap = this.container.querySelector<HTMLElement>('.hsr-timetable-wrap');
      if (nextWrap) {
        if (preserveScrollTop !== null) {
          nextWrap.scrollTop = preserveScrollTop;
        } else {
          const currentRow = nextWrap.querySelector<HTMLElement>('.hsr-tt-row.current');
          if (currentRow) {
            nextWrap.scrollTop = Math.max(
              0,
              currentRow.offsetTop - nextWrap.clientHeight / 2 + currentRow.offsetHeight / 2,
            );
          }
        }
      }
      return;
    }

    if (selected.kind === 'metro') {
      const m = selected.train;
      this.currentAircraft = null;
      this.currentFollowTargetId = m.id;
      this.currentMetroStationKey = null;
      this.currentBusHubId = null;

      const isFollowing = state.followEntityId === m.id;
      const sig = `metro:${m.id}:${m.nextMin}:${m.statusZh}:${isFollowing}`;
      if (sig === this.lastSignature) return;
      this.lastSignature = sig;

      const countdownStr =
        m.nextMin !== null ? (m.nextMin === 0 ? '即将进站' : `${m.nextMin} 分钟`) : '--';

      this.container.innerHTML = `
        <div class="card">
          <div class="card-header">
            <div class="card-title">
              <span class="metro-line-badge" style="background:${sanitizeColor(m.color)};">${escapeHtml(m.lineName)}</span>
              <span class="badge ${m.isSuburbanEmu ? 'badge-takeoff' : 'badge-taxi'}">${escapeHtml(m.trainTypeLabel || `${m.carCount}节编组`)}</span>
            </div>
            <div style="display:flex;gap:4px;">
              <button type="button" class="icon-btn" id="btn-follow">${isFollowing ? '取消跟随' : '跟随视角'}</button>
              <button type="button" class="icon-btn" id="btn-close-insp">✕</button>
            </div>
          </div>
          <div style="font-size:12px;font-weight:600;margin-bottom:6px;">往 ${escapeHtml(m.terminus)} 方向 · ${escapeHtml(m.carCount)}节车厢编组</div>
          <div class="grid-2">
            <div class="kv"><div class="kv-label">下一班倒计时</div><div class="kv-val mono">${escapeHtml(countdownStr)}</div></div>
            <div class="kv"><div class="kv-label">运营状态</div><div class="kv-val">${escapeHtml(m.statusZh)}</div></div>
          </div>
        </div>
      `;
      return;
    }

    if (selected.kind === 'bus') {
      const b = selected.bus;
      this.currentAircraft = null;
      this.currentFollowTargetId = b.id;
      this.currentMetroStationKey = null;
      this.currentBusHubId = null;

      const isFollowing = state.followEntityId === b.id;
      const sig = `bus:${b.id}:${b.nextMin}:${b.statusZh}:${isFollowing}`;
      if (sig === this.lastSignature) return;
      this.lastSignature = sig;

      const badge = b.isNight
        ? '<span class="badge badge-c919">🌙 夜宵</span>'
        : b.isAirportExpress
          ? '<span class="badge badge-takeoff">✈️ 机场专线</span>'
          : '<span class="badge badge-land">枢纽公交</span>';

      this.container.innerHTML = `
        <div class="card">
          <div class="card-header">
            <div class="card-title">
              <span style="display:inline-block;width:10px;height:10px;border-radius:3px;background:${sanitizeColor(b.color)};"></span>
              <span>${escapeHtml(b.routeNo)}</span>
              ${badge}
            </div>
            <div style="display:flex;gap:4px;">
              <button type="button" class="icon-btn" id="btn-follow">${isFollowing ? '取消跟随' : '跟随视角'}</button>
              <button type="button" class="icon-btn" id="btn-close-insp">✕</button>
            </div>
          </div>
          <div style="font-size:12px;font-weight:600;margin-bottom:4px;">${escapeHtml(b.hubName)} → ${escapeHtml(b.terminus)}</div>
          <div class="muted" style="font-size:11px;margin-bottom:6px;">候车站台：${escapeHtml(b.bayLabel)}</div>
          <div class="grid-2">
            <div class="kv"><div class="kv-label">票价</div><div class="kv-val mono">${escapeHtml(b.fare)}</div></div>
            <div class="kv"><div class="kv-label">下一班 / 状态</div><div class="kv-val">${escapeHtml(b.statusZh)}</div></div>
          </div>
        </div>
      `;
      return;
    }

    if (selected.kind === 'metro_station') {
      const st = selected.station;
      this.currentAircraft = null;
      this.currentFollowTargetId = null;
      this.currentMetroStationKey = st.stationKey;
      this.currentBusHubId = null;

      const simMin = getShanghaiMinutesOfDay(state.simNowDate);
      const sig = `metro_st:${st.id}:${simMin}:${state.isPaused}`;
      if (sig === this.lastSignature) return;
      this.lastSignature = sig;

      const rows = this.actions.onGetMetroRows().filter((r) => r.station === st.stationKey);
      const badgesHtml = st.lineBadges
        .map(
          (b) =>
            `<span class="metro-line-badge" style="background:${sanitizeColor(b.color)};font-size:10px;padding:1px 6px;">${escapeHtml(b.label)}</span>`,
        )
        .join('');
      const periodText = rows[0]?.periodLabel ?? '运营时段';
      const hhmm = `${String(Math.floor(simMin / 60)).padStart(2, '0')}:${String(simMin % 60).padStart(2, '0')}`;

      this.container.innerHTML = `
        <div class="card">
          <div class="card-header">
            <div class="card-title" style="flex-wrap:wrap;">
              <span>🚇 ${escapeHtml(st.name)}</span>
              ${badgesHtml}
            </div>
            <button type="button" class="icon-btn" id="btn-close-insp">✕</button>
          </div>
          <div class="muted" style="font-size:11px;">上海时间 ${escapeHtml(hhmm)} · ${escapeHtml(periodText)} · 点击任意方向追踪列车</div>
          <div class="station-timetable-list">
            ${rows
              .map(
                (r) => `
              <button type="button" class="station-tt-row" data-st-metro-line="${escapeAttr(r.lineId)}">
                <div style="min-width:0;">
                  <div style="font-size:11.5px;font-weight:700;display:flex;align-items:center;gap:5px;">
                    <span class="metro-line-badge" style="background:${sanitizeColor(r.color)};font-size:10px;padding:1px 6px;">${escapeHtml(r.lineName)}</span>
                    <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(r.directionLabel)}</span>
                  </div>
                  <div class="muted" style="font-size:10px;margin-top:2px;">首 ${escapeHtml(r.firstTrain)} · 末 ${escapeHtml(r.lastTrain)} · 间隔 ${escapeHtml(r.headwayMin)} 分</div>
                </div>
                <div style="text-align:right;flex-shrink:0;">
                  <div class="mono" style="font-size:11.5px;font-weight:700;color:${r.operating ? '#38BDF8' : '#94A3B8'};">
                    ${escapeHtml(r.operating ? (r.nextMin === 0 ? '即将进站' : `${r.nextMin} 分钟`) : r.statusZh)}
                  </div>
                  ${r.operating && r.secondMin !== null ? `<div class="muted mono" style="font-size:9.5px;">下下班 ${escapeHtml(r.secondMin)} 分</div>` : ''}
                </div>
              </button>
            `,
              )
              .join('')}
          </div>
          <div style="margin-top:8px;display:flex;justify-content:flex-end;">
            <button type="button" class="icon-btn" id="btn-open-metro-fids">在枢纽大屏查看完整时刻表</button>
          </div>
        </div>
      `;
      return;
    }

    const hub = selected.hub;
    this.currentAircraft = null;
    this.currentFollowTargetId = null;
    this.currentMetroStationKey = null;
    this.currentBusHubId = hub.id;

    const simMin = getShanghaiMinutesOfDay(state.simNowDate);
    const sig = `bus_st:${hub.id}:${simMin}:${state.isPaused}`;
    if (sig === this.lastSignature) return;
    this.lastSignature = sig;

    const rows = this.actions.onGetBusRows().filter((r) => r.hubId === hub.id);
    const opCount = rows.filter((r) => r.operating).length;
    const hhmm = `${String(Math.floor(simMin / 60)).padStart(2, '0')}:${String(simMin % 60).padStart(2, '0')}`;

    this.container.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div class="card-title">
            <span style="display:inline-block;width:10px;height:10px;border-radius:3px;background:${sanitizeColor(hub.color)};"></span>
            <span>🚌 ${escapeHtml(hub.name)}</span>
          </div>
          <button type="button" class="icon-btn" id="btn-close-insp">✕</button>
        </div>
        <div class="muted" style="font-size:11px;">上海时间 ${escapeHtml(hhmm)} · 共 ${escapeHtml(rows.length)} 条线路（${escapeHtml(opCount)} 条运营中）· 点击发车并开启路网</div>
        <div class="station-timetable-list">
          ${rows
            .map(
              (r) => `
            <button type="button" class="station-tt-row" data-st-bus-route="${escapeAttr(r.id)}">
              <div style="min-width:0;">
                <div style="font-size:11.5px;font-weight:700;display:flex;align-items:center;gap:5px;">
                  <span style="display:inline-block;width:7px;height:7px;border-radius:50%;background:${sanitizeColor(r.color)};flex-shrink:0;"></span>
                  <span>${escapeHtml(r.routeNo)}</span>
                  <span class="muted" style="font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">往 ${escapeHtml(r.terminus)}</span>
                </div>
                <div class="muted" style="font-size:10px;margin-top:2px;">${escapeHtml(r.bayLabel)} · 首${escapeHtml(r.firstTrain)} 末${escapeHtml(r.lastTrain)} · 间隔${escapeHtml(r.headwayMin)}分 · ${escapeHtml(r.fare)}</div>
              </div>
              <span class="fids-status ${sanitizeTone(r.statusTone)}" style="flex-shrink:0;">${escapeHtml(r.statusZh)}</span>
            </button>
          `,
            )
            .join('')}
        </div>
        <div style="margin-top:8px;display:flex;justify-content:flex-end;">
          <button type="button" class="icon-btn" id="btn-open-bus-fids">在枢纽大屏查看完整时刻表</button>
        </div>
      </div>
    `;
  }
}
