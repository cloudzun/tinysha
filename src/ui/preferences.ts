import type { TimeOfDayMode } from '../render/theme';

export const PREFERENCES_STORAGE_KEY = 'tinysha_prefs_v1';

export interface UserPreferences {
  timeMode: TimeOfDayMode;
  showMetro: boolean;
  showRoads: boolean;
  showTransfers: boolean;
  showLabels: boolean;
  showWeatherFx: boolean;
  discoveredEggs: string[];
}

export interface UrlViewState {
  preset?: string;
  x?: number;
  y?: number;
  zoom?: number;
  timeMin?: number;
  speed?: number;
  timeMode?: TimeOfDayMode;
  metro?: boolean;
  roads?: boolean;
  transfers?: boolean;
  labels?: boolean;
}

const VALID_TIME_MODES = new Set<TimeOfDayMode>(['auto', 'day', 'sunset', 'night']);

function isValidTimeMode(value: unknown): value is TimeOfDayMode {
  return typeof value === 'string' && VALID_TIME_MODES.has(value as TimeOfDayMode);
}

/**
 * Load persisted user preferences from localStorage.
 * Safely falls back to `{}` in private browsing or restricted environments.
 */
export function loadPreferences(): Partial<UserPreferences> {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return {};
    const raw = window.localStorage.getItem(PREFERENCES_STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};

    const obj = parsed as Record<string, unknown>;
    const result: Partial<UserPreferences> = {};

    if (isValidTimeMode(obj.timeMode)) result.timeMode = obj.timeMode;
    if (typeof obj.showMetro === 'boolean') result.showMetro = obj.showMetro;
    if (typeof obj.showRoads === 'boolean') result.showRoads = obj.showRoads;
    if (typeof obj.showTransfers === 'boolean') result.showTransfers = obj.showTransfers;
    if (typeof obj.showLabels === 'boolean') result.showLabels = obj.showLabels;
    if (typeof obj.showWeatherFx === 'boolean') result.showWeatherFx = obj.showWeatherFx;
    if (Array.isArray(obj.discoveredEggs)) {
      result.discoveredEggs = obj.discoveredEggs.filter(
        (item): item is string => typeof item === 'string' && item.length > 0,
      );
    }

    return result;
  } catch {
    return {};
  }
}

/**
 * Persist user preferences to localStorage.
 * Silently ignores storage quota or private-mode security errors.
 */
export function savePreferences(prefs: UserPreferences): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage errors (private mode, quota exceeded, disabled storage)
  }
}

function parseBoolParam(raw: string | null): boolean | undefined {
  if (raw === null) return undefined;
  const normalized = raw.trim().toLowerCase();
  if (normalized === '1' || normalized === 'true' || normalized === 'yes' || normalized === 'on') {
    return true;
  }
  if (normalized === '0' || normalized === 'false' || normalized === 'no' || normalized === 'off') {
    return false;
  }
  return undefined;
}

function parseFiniteNumber(raw: string | null): number | undefined {
  if (raw === null || raw.trim() === '') return undefined;
  const n = Number(raw);
  return Number.isFinite(n) ? n : undefined;
}

function parseTimeParam(raw: string | null): number | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (/^\d{4}$/.test(trimmed)) {
    const hh = Number(trimmed.slice(0, 2));
    const mm = Number(trimmed.slice(2, 4));
    if (hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59) {
      return hh * 60 + mm;
    }
    return undefined;
  }
  const colonMatch = /^(\d{1,2}):(\d{2})$/.exec(trimmed);
  if (colonMatch) {
    const hh = Number(colonMatch[1]);
    const mm = Number(colonMatch[2]);
    if (hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59) {
      return hh * 60 + mm;
    }
    return undefined;
  }
  const num = Number(trimmed);
  if (Number.isFinite(num) && num >= 0 && num < 1440) {
    return Math.round(num);
  }
  return undefined;
}

function formatTimeParam(timeMin: number): string | null {
  if (!Number.isFinite(timeMin)) return null;
  const wrapped = ((Math.round(timeMin) % 1440) + 1440) % 1440;
  const hh = String(Math.floor(wrapped / 60)).padStart(2, '0');
  const mm = String(wrapped % 60).padStart(2, '0');
  return `${hh}${mm}`;
}

/**
 * Parse view & simulation state from `window.location.hash`
 * (e.g. `#preset=hsr&time=0830&speed=2&metro=1&roads=1`).
 */
export function readUrlState(): UrlViewState {
  try {
    if (typeof window === 'undefined' || !window.location) return {};
    const hash = window.location.hash.replace(/^#/, '').trim();
    if (!hash) return {};

    const params = new URLSearchParams(hash);
    const state: UrlViewState = {};

    const preset = params.get('preset')?.trim();
    if (preset) state.preset = preset;

    const x = parseFiniteNumber(params.get('x'));
    if (x !== undefined) state.x = x;

    const y = parseFiniteNumber(params.get('y'));
    if (y !== undefined) state.y = y;

    const zoom = parseFiniteNumber(params.get('zoom'));
    if (zoom !== undefined && zoom > 0) state.zoom = zoom;

    const timeMin = parseTimeParam(params.get('time') ?? params.get('timeMin'));
    if (timeMin !== undefined) state.timeMin = timeMin;

    const speed = parseFiniteNumber(params.get('speed'));
    if (speed !== undefined && speed > 0) state.speed = speed;

    const rawTimeMode = params.get('timeMode') ?? params.get('mode');
    if (isValidTimeMode(rawTimeMode)) state.timeMode = rawTimeMode;

    const metro = parseBoolParam(params.get('metro'));
    if (metro !== undefined) state.metro = metro;

    const roads = parseBoolParam(params.get('roads'));
    if (roads !== undefined) state.roads = roads;

    const transfers = parseBoolParam(params.get('transfers'));
    if (transfers !== undefined) state.transfers = transfers;

    const labels = parseBoolParam(params.get('labels'));
    if (labels !== undefined) state.labels = labels;

    return state;
  } catch {
    return {};
  }
}

const URL_WRITE_THROTTLE_MS = 220;
let lastUrlWriteMs = 0;
let lastWrittenHash = '';
let pendingHash: string | null = null;
let pendingTimer: ReturnType<typeof setTimeout> | null = null;

function serializeUrlState(state: UrlViewState): string {
  const params = new URLSearchParams();

  if (state.preset) {
    params.set('preset', state.preset);
  }
  if (state.x !== undefined && Number.isFinite(state.x)) {
    params.set('x', String(Math.round(state.x)));
  }
  if (state.y !== undefined && Number.isFinite(state.y)) {
    params.set('y', String(Math.round(state.y)));
  }
  if (state.zoom !== undefined && Number.isFinite(state.zoom) && state.zoom > 0) {
    params.set('zoom', Number(state.zoom.toFixed(2)).toString());
  }
  if (state.timeMin !== undefined) {
    const formatted = formatTimeParam(state.timeMin);
    if (formatted) params.set('time', formatted);
  }
  if (state.speed !== undefined && Number.isFinite(state.speed) && state.speed > 0) {
    params.set('speed', String(state.speed));
  }
  if (state.timeMode && isValidTimeMode(state.timeMode)) {
    params.set('timeMode', state.timeMode);
  }
  if (typeof state.metro === 'boolean') {
    params.set('metro', state.metro ? '1' : '0');
  }
  if (typeof state.roads === 'boolean') {
    params.set('roads', state.roads ? '1' : '0');
  }
  if (typeof state.transfers === 'boolean') {
    params.set('transfers', state.transfers ? '1' : '0');
  }
  if (typeof state.labels === 'boolean') {
    params.set('labels', state.labels ? '1' : '0');
  }

  const query = params.toString();
  return query ? `#${query}` : '';
}

function commitHash(nextHash: string): void {
  try {
    if (typeof window === 'undefined' || !window.history || !window.location) return;
    if (nextHash === lastWrittenHash && window.location.hash === nextHash) return;
    const base = `${window.location.pathname}${window.location.search}`;
    window.history.replaceState(null, '', `${base}${nextHash}`);
    lastWrittenHash = nextHash;
    lastUrlWriteMs = Date.now();
  } catch {
    // Ignore history API errors in sandboxed iframes or restricted contexts
  }
}

/**
 * Silently sync view state to `window.location.hash` via `history.replaceState`
 * without polluting the browser back stack. Throttled to stay smooth during camera pan/zoom.
 */
export function writeUrlState(state: UrlViewState): void {
  try {
    if (typeof window === 'undefined' || !window.history || !window.location) return;
    const nextHash = serializeUrlState(state);
    if (nextHash === lastWrittenHash && window.location.hash === nextHash) {
      return;
    }

    const now = Date.now();
    const elapsed = now - lastUrlWriteMs;
    if (elapsed >= URL_WRITE_THROTTLE_MS) {
      if (pendingTimer !== null) {
        clearTimeout(pendingTimer);
        pendingTimer = null;
      }
      pendingHash = null;
      commitHash(nextHash);
    } else {
      pendingHash = nextHash;
      if (pendingTimer === null) {
        pendingTimer = setTimeout(() => {
          pendingTimer = null;
          if (pendingHash !== null) {
            const toCommit = pendingHash;
            pendingHash = null;
            commitHash(toCommit);
          }
        }, URL_WRITE_THROTTLE_MS - elapsed);
      }
    }
  } catch {
    // Ignore restricted environment errors
  }
}
