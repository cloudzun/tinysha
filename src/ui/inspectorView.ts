import { getShanghaiMinutesOfDay, resolveHsrLivery } from '../data/hsrTrains';
import type { AircraftState } from '../data/provider';
import type { TransferSuggestion } from '../data/transferHelper';
import type { GroundServiceVehicle } from '../sim/transitSim';
import { escapeAttr, escapeHtml } from './escapeHtml';
import type { HudActions, HudState } from './hud';

const SAFE_COLOR_RE = /^[#a-zA-Z0-9(),.%\s-]+$/;
const SAFE_TONES = new Set(['green', 'amber', 'cyan', 'rose', 'slate']);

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
    case 'GO_AROUND':
      return '复飞拉起';
  }
}

function groundServiceKindLabel(kind: GroundServiceVehicle['kind']): string {
  switch (kind) {
    case 'bus':
      return '🚌 摆渡车';
    case 'fuel':
      return '⛽ 加油车';
    case 'baggage':
      return '🧳 行李牵引车';
  }
}

function groundServiceStateLabel(st: GroundServiceVehicle['serviceState']): string {
  switch (st) {
    case 'SERVICING':
      return '作业中';
    case 'APPROACH':
      return '驶近中';
    case 'RETURN':
      return '撤离中';
    case 'PATROL':
      return '待命';
  }
}

function resolveTurnaroundStageIndex(ac: AircraftState): number {
  const stage = ac.turnaroundStage ?? '';
  if (stage.includes('撤桥') || stage.includes('撤梯') || stage.includes('顶推')) return 4;
  if (stage.includes('登机')) return 3;
  if (stage.includes('加油') || stage.includes('配餐') || stage.includes('行李')) return 2;
  if (stage.includes('下机') || stage.includes('下客')) return 1;
  if (stage.includes('对接')) return 0;

  const p = ac.dwellProgress;
  if (p < 0.14) return 0;
  if (p < 0.32) return 1;
  if (p < 0.62) return 2;
  if (p < 0.88) return 3;
  return 4;
}

function renderTurnaroundSection(
  ac: AircraftState,
  services: GroundServiceVehicle[],
): string {
  if (ac.phase !== 'PARKED' || !ac.turnaroundStage) return '';

  const stageIdx = resolveTurnaroundStageIndex(ac);
  const pct = Math.max(0, Math.min(100, Math.round(ac.dwellProgress * 100)));
  const steps: { short: string; full: string }[] = [
    { short: ac.hasJetbridge ? '靠桥' : '客梯', full: ac.hasJetbridge ? '廊桥对接' : '客梯车对接' },
    { short: '下客', full: '旅客下机' },
    { short: '保障', full: '加油/配餐/行李保障' },
    { short: '登机', full: '旅客登机中' },
    { short: ac.hasJetbridge ? '撤桥' : '撤梯', full: ac.hasJetbridge ? '撤桥准备顶推' : '撤梯准备顶推' },
  ];

  const stepsHtml = steps
    .map((step, i) => {
      const cls = i < stageIdx ? 'done' : i === stageIdx ? 'active' : '';
      return `
        <div class="turnaround-step ${cls}" title="${escapeAttr(step.full)}">
          <span class="turnaround-step-bar"></span>
          <span class="turnaround-step-label">${escapeHtml(step.short)}</span>
        </div>
      `;
    })
    .join('');

  const chipsHtml =
    services.length > 0
      ? services
          .map((gv) => {
            const cls = gv.serviceState === 'SERVICING' ? 'servicing' : 'approaching';
            return `<span class="ground-service-chip ${cls}">${escapeHtml(groundServiceKindLabel(gv.kind))} · ${escapeHtml(groundServiceStateLabel(gv.serviceState))}</span>`;
          })
          .join('')
      : '<span class="ground-service-chip idle">机位保障待命</span>';

  return `
    <div class="turnaround-stage-box">
      <div class="turnaround-stage-header">
        <span>地勤过站 · <strong>${escapeHtml(ac.turnaroundStage)}</strong></span>
        <span class="mono muted">${pct}%</span>
      </div>
      <div class="turnaround-steps" role="list" aria-label="地勤过站五阶段进度">
        ${stepsHtml}
      </div>
      <div class="ground-service-chips">
        ${chipsHtml}
      </div>
    </div>
  `;
}

function renderAtcActionRow(ac: AircraftState): string {
  const buttons: string[] = [];
  if (ac.awaitingTakeoffClearance) {
    buttons.push(
      '<button type="button" class="atc-action-btn primary" id="btn-atc-clear-takeoff">✈️ 允许进跑道起飞</button>',
    );
  }
  if (ac.phase === 'APPROACH') {
    buttons.push(
      '<button type="button" class="atc-action-btn warn" id="btn-atc-go-around">🔄 指令复飞</button>',
    );
  }
  if (ac.phase === 'PARKED') {
    buttons.push(
      '<button type="button" class="atc-action-btn" id="btn-atc-pushback">🚜 提前顶推</button>',
    );
  }
  if (buttons.length === 0) return '';
  return `<div class="atc-action-row">${buttons.join('')}</div>`;
}

export function renderTransferSection(
  suggestions: TransferSuggestion[],
  showTransfers: boolean,
  activeTransferId?: string | null,
): string {
  const listHtml =
    suggestions.length > 0
      ? suggestions
          .map((tf) => {
            const riskCls =
              tf.riskLevel === 'GREEN' ? 'green' : tf.riskLevel === 'AMBER' ? 'amber' : 'rose';
            const isActive = Boolean(activeTransferId) && activeTransferId === tf.id;
            return `
              <div
                class="transfer-chip${isActive ? ' active' : ''}"
                role="button"
                tabindex="0"
                data-transfer-id="${escapeAttr(tf.id)}"
              >
                <div style="min-width:0;flex:1;">
                  <div style="font-size:11.5px;font-weight:700;display:flex;align-items:center;gap:5px;flex-wrap:wrap;">
                    <span style="display:inline-block;width:7px;height:7px;border-radius:50%;background:${sanitizeColor(tf.color)};flex-shrink:0;"></span>
                    <span>${escapeHtml(tf.code)}</span>
                    <span class="muted" style="font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(tf.title)}</span>
                    <span class="risk-badge ${riskCls}">${escapeHtml(tf.riskLabel)}</span>
                  </div>
                  <div class="muted" style="font-size:10px;margin-top:2px;">${escapeHtml(tf.detail)}</div>
                  <div class="muted" style="font-size:10px;margin-top:2px;">
                    步行约 ${escapeHtml(tf.walkMin)} 分 · 建议预留 ${escapeHtml(tf.securityMin)} 分
                  </div>
                  <div class="muted" style="font-size:9.5px;margin-top:2px;line-height:1.35;">
                    ${escapeHtml(tf.routeSummary)}
                  </div>
                </div>
                <div style="display:flex;flex-direction:column;align-items:flex-end;gap:4px;flex-shrink:0;">
                  <span class="badge badge-taxi">${escapeHtml(tf.tag)}</span>
                  <button
                    type="button"
                    class="transfer-route-btn${isActive ? ' active' : ''}"
                    data-transfer-route-id="${escapeAttr(tf.id)}"
                    title="在地图上高亮该换乘路径并放出旅客动线"
                  >${isActive ? '模拟中' : '路线模拟'}</button>
                </div>
              </div>
            `;
          })
          .join('')
      : '<div class="muted" style="font-size:10.5px;">当前时段暂无近距可衔接班次</div>';

  return `
    <div class="transfer-section">
      <div class="transfer-header">
        <span>空铁轨换乘衔接推荐</span>
        <div style="display:flex;align-items:center;gap:4px;">
          ${activeTransferId ? '<button type="button" class="icon-btn" id="btn-clear-transfer-highlight">清除高亮</button>' : ''}
          <button type="button" class="icon-btn" id="btn-insp-transfers">${showTransfers ? '隐藏通廊' : '显示换乘通廊'}</button>
        </div>
      </div>
      <div class="transfer-list">${listHtml}</div>
    </div>
  `;
}

export class InspectorView {
  private readonly container: HTMLElement;
  private readonly actions: HudActions;
  private readonly onOpenHubBoardFiltered: (tab: 'metro' | 'bus', filterValue: string) => void;

  private lastSignature = '';
  private currentAircraft: AircraftState | null = null;
  private currentFollowTargetId: string | null = null;
  private currentTransfersById = new Map<string, TransferSuggestion>();
  private currentMetroStationKey: string | null = null;
  private currentBusHubId: string | null = null;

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

  private activateTransferTarget(id: string | undefined): void {
    if (!id) return;
    const item = this.currentTransfersById.get(id);
    if (!item) return;
    if (item.kind === 'flight' && item.fidsRow) {
      this.actions.onSelectFidsFlight(item.fidsRow);
    } else if (item.kind === 'hsr' && item.trainCode) {
      this.actions.onSelectHsrTrain(item.trainCode);
    } else if (item.kind === 'metro' && item.lineId) {
      this.actions.onSelectMetroLine(item.lineId);
    }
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
      if (target.closest('#btn-atc-clear-takeoff')) {
        if (this.currentAircraft) {
          this.actions.onGrantTakeoffClearance?.(this.currentAircraft.id);
        }
        return;
      }
      if (target.closest('#btn-atc-go-around')) {
        if (this.currentAircraft) {
          this.actions.onTriggerGoAround?.(this.currentAircraft.id);
        }
        return;
      }
      if (target.closest('#btn-atc-pushback')) {
        if (this.currentAircraft) {
          this.actions.onExpeditePushback?.(this.currentAircraft.id);
        }
        return;
      }
      if (target.closest('#btn-clear-transfer-highlight')) {
        this.actions.onHighlightTransfer?.(null);
        return;
      }
      if (target.closest('#btn-insp-transfers')) {
        this.actions.onToggleTransfers();
        return;
      }

      const routeBtn = target.closest<HTMLElement>('[data-transfer-route-id]');
      if (routeBtn) {
        e.stopPropagation();
        const item = this.currentTransfersById.get(routeBtn.dataset.transferRouteId || '');
        if (item) {
          this.actions.onHighlightTransfer?.(item);
        }
        return;
      }

      const transferChip = target.closest<HTMLElement>('[data-transfer-id]');
      if (transferChip) {
        this.activateTransferTarget(transferChip.dataset.transferId);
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

    this.container.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const target = e.target as HTMLElement;
      if (target.matches('[data-transfer-id]')) {
        e.preventDefault();
        this.activateTransferTarget(target.dataset.transferId);
      }
    });
  }

  public render(state: HudState): void {
    const selected = state.selected;
    if (!selected) {
      this.currentAircraft = null;
      this.currentFollowTargetId = null;
      this.currentTransfersById.clear();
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
      const simMinBucket = Math.floor(getShanghaiMinutesOfDay(state.simNowDate) / 5);
      const services =
        ac.phase === 'PARKED' ? (this.actions.onGetGroundServices?.(ac.id) ?? []) : [];
      const serviceSig = services.map((gv) => `${gv.id}:${gv.serviceState}`).join(',');
      const dwellBucket = ac.phase === 'PARKED' ? Math.round(ac.dwellProgress * 20) : 0;
      const activeTransferId = state.activeTransferId ?? null;

      const sig = `ac:${ac.id}:${ac.phase}:${ac.altitudeFt}:${ac.speedKt}:${isFollowing}:${isLoadingGps}:${ac.liveGpsUpdatedAt ?? ''}:${state.showTransfers}:${simMinBucket}:${ac.turnaroundStage ?? ''}:${dwellBucket}:${Boolean(ac.awaitingTakeoffClearance)}:${ac.goAroundCount ?? 0}:${serviceSig}:${activeTransferId ?? ''}`;
      if (sig === this.lastSignature) return;
      this.lastSignature = sig;

      const transfers = this.actions.onGetTransfersForAircraft(ac);
      this.currentTransfersById = new Map(transfers.map((t) => [t.id, t]));
      const tfHtml = renderTransferSection(transfers, state.showTransfers, activeTransferId);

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

      const goAroundBadge =
        ac.goAroundCount && ac.goAroundCount > 0
          ? `<span class="badge badge-hsr" title="复飞次数">复飞 ×${escapeHtml(ac.goAroundCount)}</span>`
          : '';

      const gateDisp = ac.boardGate
        ? `${ac.terminal} · ${ac.boardGate}口 (${ac.standGate || ac.gateId}位)`
        : `${ac.terminal}-${ac.gateId}`;
      const ageStr = ac.aircraftAge !== undefined ? ` · 机龄${ac.aircraftAge}年` : '';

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

      const turnaroundHtml = renderTurnaroundSection(ac, services);
      const atcActionsHtml = renderAtcActionRow(ac);

      this.container.innerHTML = `
        <div class="card">
          <div class="card-header">
            <div class="card-title" style="flex-wrap:wrap;">
              <span style="display:inline-block;width:10px;height:10px;border-radius:3px;background:${sanitizeColor(ac.airline.tailAccent)};"></span>
              <span>${escapeHtml(ac.flightNumber)} · ${escapeHtml(ac.airline.nameZh)}</span>
              ${liveryBadge}
              ${goAroundBadge}
            </div>
            <div style="display:flex;gap:4px;">
              <button type="button" class="icon-btn" id="btn-follow">${isFollowing ? '取消追踪' : '追踪镜头'}</button>
              <button type="button" class="icon-btn" id="btn-close-insp">✕</button>
            </div>
          </div>
          <div class="muted" style="font-size:11px;margin-bottom:4px;">
            ${escapeHtml(ac.originCity)} (${escapeHtml(ac.originIata)}) → ${escapeHtml(ac.destCity)} (${escapeHtml(ac.destIata)})${ac.checkinZone ? ` · ${escapeHtml(ac.checkinZone)}` : ''}
          </div>
          ${ac.genericModel ? `<div class="muted" style="font-size:10.5px;margin-bottom:4px;">${escapeHtml(ac.genericModel)}${escapeHtml(ageStr)}${ac.ontimeRate ? ` · 准点率 ${escapeHtml(ac.ontimeRate)}` : ''}</div>` : ''}
          ${ac.delayReason ? `<div style="font-size:11px;color:#fb7185;margin-bottom:4px;">⚠ ${escapeHtml(ac.delayReason)}</div>` : ''}
          ${ac.specialNote ? `<div style="font-size:11px;color:#fbbf24;margin-bottom:6px;">★ ${escapeHtml(ac.specialNote)}</div>` : ''}
          <div class="grid-2">
            <div class="kv"><div class="kv-label">机型 / 注册号</div><div class="kv-val mono">${escapeHtml(ac.model)} · ${escapeHtml(ac.registration)}</div></div>
            <div class="kv"><div class="kv-label">当前状态</div><div class="kv-val">${escapeHtml(phaseLabelZh(ac))}</div></div>
            <div class="kv"><div class="kv-label">登机口 / 机位</div><div class="kv-val mono">${escapeHtml(gateDisp)}</div></div>
            <div class="kv"><div class="kv-label">高度 / 地速</div><div class="kv-val mono">${escapeHtml(ac.altitudeFt)} ft · ${escapeHtml(ac.speedKt)} kt</div></div>
            ${gpsBlock}
          </div>
          ${turnaroundHtml}
          ${atcActionsHtml}
          ${
            ac.rawAnum
              ? `<div style="margin-top:8px;display:flex;justify-content:flex-end;">
                  <button type="button" class="icon-btn" id="btn-tail-gps" ${isLoadingGps ? 'disabled' : ''}>
                    ${isLoadingGps ? '查询实时 GPS 中...' : '📡 查实时 GPS 位置与实拍图'}
                  </button>
                </div>`
              : ''
          }
          ${tfHtml}
        </div>
      `;
      return;
    }

    if (selected.kind === 'hsr') {
      const tr = selected.train;
      this.currentAircraft = null;
      this.currentFollowTargetId = tr.id;
      this.currentMetroStationKey = null;
      this.currentBusHubId = null;

      const isFollowing = state.followEntityId === tr.id;
      const simMinBucket = Math.floor(getShanghaiMinutesOfDay(state.simNowDate) / 5);
      const activeTransferId = state.activeTransferId ?? null;
      const sig = `hsr:${tr.id}:${tr.trainNo}:${tr.status}:${Math.round(tr.speedKmh)}:${isFollowing}:${state.showTransfers}:${simMinBucket}:${activeTransferId ?? ''}`;
      if (sig === this.lastSignature) return;
      this.lastSignature = sig;

      const transfers = this.actions.onGetTransfersForHsr(tr);
      this.currentTransfersById = new Map(transfers.map((t) => [t.id, t]));
      const tfHtml = renderTransferSection(transfers, state.showTransfers, activeTransferId);

      const stLabel =
        tr.status === 'BOARDING'
          ? '站台停靠上下客'
          : tr.status === 'ARRIVING'
            ? '进站减速'
            : '出站加速';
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
      const subStationParts: string[] = [];
      if (tr.prevStation) subStationParts.push(`前站 ${tr.prevStation}`);
      if (tr.nextStation) subStationParts.push(`下站 ${tr.nextStation}`);
      const dualBadge = tr.trainNo.includes('/') ? '<span class="badge badge-taxi">双车次</span>' : '';
      const routeText =
        tr.startStation && tr.endStation ? `${tr.startStation} → ${tr.endStation}` : tr.route;

      this.container.innerHTML = `
        <div class="card">
          <div class="card-header">
            <div class="card-title" style="flex-wrap:wrap;">
              <span style="display:inline-block;width:10px;height:10px;border-radius:3px;background:${sanitizeColor(livery.stripe)};border:1px solid ${sanitizeColor(livery.nose)};"></span>
              <span class="badge badge-hsr">${escapeHtml(emuLabel)}</span>
              <span class="badge ${tr.carCount === 16 ? 'badge-c919' : 'badge-taxi'}">${escapeHtml(tr.carCount)}编组</span>
              ${dualBadge}
              <span>${escapeHtml(tr.trainNo)} 次</span>
            </div>
            <div style="display:flex;gap:4px;">
              <button type="button" class="icon-btn" id="btn-follow">${isFollowing ? '取消追踪' : '追踪镜头'}</button>
              <button type="button" class="icon-btn" id="btn-close-insp">✕</button>
            </div>
          </div>
          <div style="font-size:12px;font-weight:600;margin-bottom:2px;">${escapeHtml(routeText)}</div>
          <div style="font-size:10.5px;color:${sanitizeColor(livery.stripe)};font-weight:600;margin-bottom:4px;">${escapeHtml(livery.label)}${escapeHtml(coupledSuffix)}</div>
          ${subStationParts.length ? `<div class="muted" style="font-size:10.5px;margin-bottom:4px;">${escapeHtml(subStationParts.join(' · '))}</div>` : ''}
          ${emuNosStr ? `<div class="muted mono" style="font-size:10.5px;margin-bottom:6px;">车号: ${escapeHtml(emuNosStr)}</div>` : ''}
          <div class="grid-2">
            <div class="kv"><div class="kv-label">场别 / 站台 / 检票</div><div class="kv-val mono">${escapeHtml(yardLabel)} · ${escapeHtml(tr.platform)} (${escapeHtml(tr.gate)})</div></div>
            <div class="kv"><div class="kv-label">运行速度</div><div class="kv-val mono">${escapeHtml(Math.round(tr.speedKmh))} km/h</div></div>
            <div class="kv"><div class="kv-label">当前状态</div><div class="kv-val">${escapeHtml(stLabel)}</div></div>
            <div class="kv"><div class="kv-label">时刻 / 编组</div><div class="kv-val mono">${escapeHtml(tr.schedTimeStr || '--:--')} · ${escapeHtml(tr.carCount)}节</div></div>
          </div>
          ${tfHtml}
        </div>
      `;
      return;
    }

    if (selected.kind === 'metro') {
      const m = selected.train;
      this.currentAircraft = null;
      this.currentFollowTargetId = m.id;
      this.currentTransfersById.clear();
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
              <button type="button" class="icon-btn" id="btn-follow">${isFollowing ? '取消追踪' : '追踪镜头'}</button>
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
      this.currentTransfersById.clear();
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
              <button type="button" class="icon-btn" id="btn-follow">${isFollowing ? '取消追踪' : '追踪镜头'}</button>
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
      this.currentTransfersById.clear();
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

    if (selected.kind === 'bus_station') {
      const hub = selected.hub;
      this.currentAircraft = null;
      this.currentFollowTargetId = null;
      this.currentTransfersById.clear();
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
      return;
    }

    const egg = selected.egg;
    this.currentAircraft = null;
    this.currentFollowTargetId = null;
    this.currentTransfersById.clear();
    this.currentMetroStationKey = null;
    this.currentBusHubId = null;

    const sig = `egg:${egg.id}`;
    if (sig === this.lastSignature) return;
    this.lastSignature = sig;

    this.container.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div class="card-title">✨ 彩蛋发现 · ${escapeHtml(egg.title)}</div>
          <button type="button" class="icon-btn" id="btn-close-insp">✕</button>
        </div>
        <div style="font-size:11px;color:#fbbf24;margin-bottom:6px;">${escapeHtml(egg.subtitle)}</div>
        <div style="font-size:12px;line-height:1.5;color:#cbd5e1;">${escapeHtml(egg.description)}</div>
      </div>
    `;
  }
}
