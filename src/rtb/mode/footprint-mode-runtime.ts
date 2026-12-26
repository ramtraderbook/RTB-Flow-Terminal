// RTB: runtime controller for Footprint mode (S8, S14): own localStorage key with an owning page, our FP phone tab, map chip and panel helpers.
// No CSS is imported here so panels and tests can load this module in Node; the CSS lives in footprint-mode-ui.ts.
import type { Store, AppState } from '../../app/store.ts';
import type { Dock } from '../../app/dock.ts';
import type { HeatPane } from '../../app/panes/heat-pane.ts';
import { LayoutActions } from '../../app/layouts/actions.ts';
import { TIMEFRAMES } from '../../app/hub.ts';
import type { StatOptions } from '../../app/stat-options.ts';
import { compactBar, isCoarse, layoutMode, onLayoutMode } from '../../app/device.ts';
import { pageNow } from '../../app/replay/clock.ts';
import { currentCoin } from '../../app/coin.ts';
import { el } from '../../app/dom.ts';
import { setTip } from '../../app/tip.ts';
import { t } from '../../app/i18n.ts';
import { paletteOf } from '../../app/theme.ts';
import { ours } from '../ui/ours.ts';
import { resetFootprintModeLiveFollow, setFootprintModeHeat } from './footprint-mode-lod.ts';
import { modeHeatStrength } from './footprint-mode-heat.ts';
import { PHONE_STATS_SHARE, holdBarStatsRowsResize, phoneStatsPaneHeight, statsPaneHeight } from './footprint-mode-stats.ts';
import { numberMinRowPx, numberSizeSetting, readNumberSize } from '../../app/footprint/number-size.ts';
import { statsShown } from '../../app/panes/bar-stats.ts'; // RTB: the phone table's rows for its height
import {
  FOOTPRINT_MODE_KEY, FOOTPRINT_MODE_PAGE_KEY, FOOTPRINT_MODE_TAB, MIN_MODE_PLOT_W, MODE_HEARTBEAT_MS, MODE_OWNER_STALE_MS,
  defaultModeState, enter, fitPriceRange, heatFactor, leave, modeChangeAction, modeSnapshotOf, modeStateToJson, modeTabAction,
  readModeState, rememberModeRows, restoreAfterBoot, sameSnapshotPlace, targetView, updateModeSettings, zoomTarget, MODE_SIGNAL_KEYS, modeSignalsPatch,
  type BoundsView, type CandleFit, type FootprintModeState, type HeatBehind, type ModeFootprintPatch, type ModeLayer, type ModeNumberSize, type ModePlace, type ModeRunsPatch, type ModeSignalsPatch, type ModeSnapshot,
} from './footprint-mode.ts';

export interface FootprintModeDeps {
  store: Store;
  dock: Dock;
  heat: HeatPane;
  refreshPanel: () => void;
  /** RTB: the page's Layout; holds Bar stats' temporary height while the mode shows it. */
  layout?: { setTemporaryHeight(id: string, height: number | null): void };
}

export interface FootprintModeEnv {
  storage?: Storage | null;
  session?: Storage | null;
  now?: () => number;
  pageId?: string;
}

export interface FootprintModeController {
  state(): Readonly<FootprintModeState>;
  active(): boolean;
  enter(): void;
  leave(): void;
  toggle(): void;
  setSettings(patch: Partial<Pick<FootprintModeState, 'heatBehind' | 'candles' | 'showStats' | 'candleLevels' | 'zonesPoc' | 'signals' | 'numberSize'>>): void;
  destroy(): void;
}

interface Runtime {
  deps: FootprintModeDeps;
  fpBtn: HTMLButtonElement | null;
  fpTool: HTMLButtonElement | null;
  fpBar: HTMLButtonElement | null;
  toolsObserver: MutationObserver | null;
  observedTools: HTMLElement | null;
  barObserver: MutationObserver | null;
  observedToolbar: HTMLElement | null;
  rootObserver: MutationObserver | null;
}

type PartialModePatch = { show?: Partial<{ footprint: boolean; stats: boolean; bubbles: boolean }>; liquidations?: Partial<{ on: boolean }>; barStats?: string[]; footprint?: ModeFootprintPatch; runs?: ModeRunsPatch; signals?: ModeSignalsPatch; layer?: ModeLayer };
interface SettingsPatch { heatBehind?: HeatBehind; candles?: CandleFit; showStats?: boolean; rows?: string[]; candleLevels?: boolean; zonesPoc?: boolean; signals?: boolean; numberSize?: ModeNumberSize }
interface LayoutSetKeys { footprint: boolean; stats: boolean; barStats: boolean; footprintSettings: boolean; layer: boolean; bubbles: boolean; liquidations: boolean }
const activeOwners = new WeakMap<object, { active: () => boolean; setNumberSize: (size: ModeNumberSize) => void }>();

const PAGE_KEY = FOOTPRINT_MODE_PAGE_KEY;

// ---- shared settings and ownership in the one localStorage key ------------------------------------------------

let fallbackPageSeq = 0;
function newPageId(): string {
  try {
    const c = globalThis.crypto as Crypto | undefined;
    if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  } catch { /* fall back below */ }
  fallbackPageSeq++;
  return `p${Date.now().toString(36)}-${fallbackPageSeq}-${Math.random().toString(36).slice(2, 10)}`;
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const finiteNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function readRaw(storage: Storage | null): Record<string, unknown> | null {
  try {
    const text = storage?.getItem(FOOTPRINT_MODE_KEY);
    if (!text) return null;
    const raw: unknown = JSON.parse(text);
    return isObject(raw) ? raw : null;
  } catch { return null; }
}

function rawOwner(raw: Record<string, unknown> | null): string {
  return raw && typeof raw.owner === 'string' ? raw.owner : '';
}
function rawBeat(raw: Record<string, unknown> | null): number {
  return raw && finiteNumber(raw.beat) ? raw.beat : 0;
}
function ownerIsLive(owner: string, beat: number, pageId: string, now: number): boolean {
  return owner !== '' && owner !== pageId && finiteNumber(beat) && now - beat < MODE_OWNER_STALE_MS;
}

function readSettingsFromRaw(raw: Record<string, unknown> | null): Pick<FootprintModeState, 'heatBehind' | 'candles' | 'showStats' | 'rows' | 'candleLevels' | 'zonesPoc' | 'signals' | 'numberSize'> {
  const s = readModeState(raw ?? undefined);
  return { heatBehind: s.heatBehind, candles: s.candles, showStats: s.showStats, rows: [...s.rows], candleLevels: s.candleLevels, zonesPoc: s.zonesPoc, signals: s.signals, numberSize: s.numberSize };
}

function cloneSnapshot(snapshot: ModeSnapshot): ModeSnapshot {
  return { ...snapshot, barStats: [...snapshot.barStats], view: { ...snapshot.view } };
}

// ---- layout apply interception (no upstream edit): LayoutActions methods are wrapped once ----------------

const layoutListeners = new WeakMap<object, Set<(keys: LayoutSetKeys) => void>>();
let layoutPatched = false;

function layoutKeysOfSaved(layout: unknown): LayoutSetKeys {
  const settings = isObject(layout) && isObject(layout.settings) ? layout.settings : null;
  const show = settings && isObject(settings.show) ? settings.show : null;
  const footprint = !!show && typeof show.footprint === 'boolean';
  // A layout from before Bar stats had its own switch derives show.stats from show.footprint (store.ts `readSettings`).
  const stats = !!show && (typeof show.stats === 'boolean' || typeof show.footprint === 'boolean');
  const barStats = !!settings && Object.prototype.hasOwnProperty.call(settings, 'barStats');
  // A saved layout carrying footprint settings replaces the whole footprint object, including its explicit candle levels and number size.
  const footprintSettings = !!settings && isObject(settings.footprint);
  const layer = !!settings && Object.prototype.hasOwnProperty.call(settings, 'layer');
  const bubbles = !!show && typeof show.bubbles === 'boolean';
  const liq = !!settings && isObject(settings.liquidations) ? settings.liquidations : null;
  const liquidations = !!liq && typeof liq.on === 'boolean';
  return { footprint, stats, barStats, footprintSettings, layer, bubbles, liquidations };
}

function layoutKeysOfPreset(def: unknown): LayoutSetKeys {
  const overlays = isObject(def) && isObject(def.overlays) ? def.overlays : null;
  const footprint = !!overlays && typeof overlays.footprint === 'boolean';
  const bubbles = !!overlays && typeof overlays.bubbles === 'boolean';
  // Every preset names the Bar stats pane switch (`bars` in STRIP_PANES) and never the rows, the layer or liquidations.
  return { footprint, stats: true, barStats: false, footprintSettings: false, layer: false, bubbles, liquidations: false };
}

function notifyLayoutAppliers(store: object, keys: LayoutSetKeys): void {
  const listeners = layoutListeners.get(store);
  if (!listeners) return;
  for (const listener of [...listeners]) listener(keys);
}

function patchLayoutActions(): void {
  if (layoutPatched) return;
  layoutPatched = true;
  const raw = LayoutActions.prototype as unknown as {
    applySaved: (this: LayoutActions, layout: unknown) => void;
    applyPreset: (this: LayoutActions, def: unknown) => void;
  };
  const originalSaved = raw.applySaved;
  raw.applySaved = function (this: LayoutActions, layout: unknown): void {
    originalSaved.call(this, layout);
    notifyLayoutAppliers(this.store, layoutKeysOfSaved(layout));
  };
  const originalPreset = raw.applyPreset;
  raw.applyPreset = function (this: LayoutActions, def: unknown): void {
    originalPreset.call(this, def);
    notifyLayoutAppliers(this.store, layoutKeysOfPreset(def));
  };
}

function onLayoutApplied(store: object, listener: (keys: LayoutSetKeys) => void): () => void {
  let listeners = layoutListeners.get(store);
  if (!listeners) { listeners = new Set(); layoutListeners.set(store, listeners); }
  listeners.add(listener);
  return () => { listeners?.delete(listener); };
}

// ---- runtime instance ---------------------------------------------------------------------------------------

function storageOf(env: FootprintModeEnv): Storage | null {
  if (env.storage !== undefined) return env.storage;
  try { return typeof window !== 'undefined' ? window.localStorage : null; } catch { return null; }
}
function sessionOf(env: FootprintModeEnv): Storage | null {
  if (env.session !== undefined) return env.session;
  try { return typeof window !== 'undefined' ? window.sessionStorage : null; } catch { return null; }
}
function pageIdOf(env: FootprintModeEnv): string {
  if (typeof env.pageId === 'string' && env.pageId) return env.pageId;
  const session = sessionOf(env);
  try {
    const kept = session?.getItem(PAGE_KEY);
    if (kept) return kept;
    const made = newPageId();
    session?.setItem(PAGE_KEY, made);
    return made;
  } catch { return newPageId(); }
}

const dprOf = (): number => typeof window !== 'undefined' && window.devicePixelRatio > 0 ? window.devicePixelRatio : 1;
const isPhoneLayout = (): boolean => layoutMode() !== 'desktop';

/** Install one runtime controller (and, through `attachFootprintMode`, the page's singleton). */
export function createFootprintModeRuntime(deps: FootprintModeDeps, env: FootprintModeEnv = {}): FootprintModeController {
  const { store, dock, heat } = deps;
  const storage = storageOf(env);
  const nowClock = env.now ?? (() => Date.now());
  const myPageId = pageIdOf(env);

  let state: FootprintModeState = defaultModeState();
  let runtime: Runtime | null = null;
  let viewApplied = false;
  let pendingFit = false;
  let priceFitPending = false;
  let modeLiveMargin = 0;
  let pendingRaf = 0;
  let heartbeat = 0;
  let inkOnFp = false;
  let appliedHeat: number | null = null;
  let toolFocus = false, barFocus = false;
  let destroyed = false;
  /** RTB: Macro view resting: while it shows our tab, timers and observers rest and wake when the Live view returns. */
  const inMacroView = (): boolean => { try { return typeof document !== 'undefined' && document.documentElement?.dataset?.view === 'macro'; } catch { return false; } };
  let resting = inMacroView();
  const isResting = (): boolean => resting || inMacroView();
  /** RTB: measure the Bar stats pane header and column while the mode holds its temporary height (Layout owns the height). */
  let statsColumnObserver: ResizeObserver | null = null;
  let statsObservedColumn: HTMLElement | null = null;
  let statsObservedArea: HTMLElement | null = null;
  let statsHeightHeld = false;
  const statsChildren = (node: HTMLElement | null): HTMLElement[] => node && node.children ? Array.from(node.children) as HTMLElement[] : [];
  const statsHeaderPx = (head: HTMLElement | null): number => {
    if (head) {
      try {
        const rect = head.getBoundingClientRect?.();
        if (rect && rect.height > 0) return rect.height;
      } catch { /* fall through */ }
      const h = (head as unknown as { offsetHeight?: number }).offsetHeight;
      if (typeof h === 'number' && h > 0) return h;
    }
    return isCoarse() ? 42 : 26;
  };
  /** RTB: the sum of a pane's visible `.pane-head` rows (a phone has its plate and row as two, one hidden). */
  const statsHeaderSumPx = (root: HTMLElement | null): number => {
    if (root) {
      let total = 0;
      for (const child of statsChildren(root)) {
        if (!child.classList?.contains('pane-head')) continue;
        let h = 0;
        try { const rect = child.getBoundingClientRect?.(); if (rect && rect.height > 0) h = rect.height; } catch { /* fall through */ }
        if (!(h > 0)) { const off = (child as unknown as { offsetHeight?: number }).offsetHeight; if (typeof off === 'number' && off > 0) h = off; }
        total += h;
      }
      if (total > 0) return total;
    }
    return statsHeaderPx(null);
  };
  /** RTB: the CSS height the mode gives a phone's Bar stats pane so its rows are whole (the map keeps its 140 px minimum). */
  let phoneStatsHeld = false;
  const clearPhoneStatsHeight = (): void => {
    if (!phoneStatsHeld) return;
    phoneStatsHeld = false;
    try { if (typeof document !== 'undefined' && document.documentElement?.style) document.documentElement.style.removeProperty('--rtb-fp-bars-h'); } catch { /* no document */ }
  };
  const holdPhoneStatsHeight = (need: number): void => {
    try {
      if (typeof document === 'undefined' || !document.documentElement?.style) return;
      const css = `${Math.max(0, Math.round(need))}px`;
      if (document.documentElement.style.getPropertyValue('--rtb-fp-bars-h') !== css) document.documentElement.style.setProperty('--rtb-fp-bars-h', css);
      phoneStatsHeld = true;
    } catch { /* no document */ }
  };
  const statsColumnPx = (column: HTMLElement | null): number => {
    if (!column) return 0;
    try {
      const rect = column.getBoundingClientRect?.();
      if (rect && rect.height > 0) return rect.height;
    } catch { /* fall through */ }
    const h = (column as unknown as { clientHeight?: number }).clientHeight;
    return typeof h === 'number' && h > 0 ? h : 0;
  };
  const findStatsPane = (): { root: HTMLElement | null; head: HTMLElement | null; column: HTMLElement } | null => {
    const column = (heat.root as unknown as { parentElement?: HTMLElement | null }).parentElement;
    if (!column) return null;
    const root = statsChildren(column).find(c => c.classList?.contains('pane') && c.classList?.contains('bars')) ?? null;
    const head = root ? statsChildren(root).find(c => c.classList?.contains('pane-head')) ?? null : null;
    return { root, head, column };
  };
  /** RTB: the laid-out flex column the phone's panes share: the nearest ancestor with a height (`.chart-col` is display: contents on a phone). */
  const statsAreaEl = (root: HTMLElement | null): HTMLElement | null => {
    let el = root?.parentElement ?? null;
    while (el) {
      try { const rect = el.getBoundingClientRect?.(); if (rect && rect.height > 0) return el; } catch { /* fall through */ }
      el = el.parentElement ?? null;
    }
    return null;
  };
  const observeStatsColumn = (column: HTMLElement, root: HTMLElement | null = null): void => {
    if (typeof ResizeObserver !== 'function') return;
    const area = statsAreaEl(root);
    if (statsObservedColumn === column && statsObservedArea === area) return;
    statsColumnObserver?.disconnect();
    statsColumnObserver = new ResizeObserver(() => { if (state.active && !destroyed && !isResting()) syncStatsPane(); });
    statsColumnObserver.observe(column);
    if (area) statsColumnObserver.observe(area);
    statsObservedColumn = column; statsObservedArea = area;
  };
  function syncStatsPane(): void {
    const layout = deps.layout;
    if (!layout || isResting()) return;
    const phone = layoutMode() !== 'desktop';
    // RTB: in the mode the footprint's figures come first. On a phone the pane takes the height its rows need, capped to the side's share
    // of the stack (sideways the former 38 %, upright 9116d6a3's 30 %) rounded down to whole rows; the rest scroll with the sign.
    if (phone) {
      if (statsHeightHeld) { statsHeightHeld = false; layout.setTemporaryHeight('bars', null); }
      const active = state.active && state.showStats && store.state.show.stats === true;
      if (!active) { clearPhoneStatsHeight(); return; }
      const found = findStatsPane();
      if (found) observeStatsColumn(found.column, found.root);
      const header = statsHeaderSumPx(found?.root ?? null);
      const statOptions: Pick<StatOptions, 'grouped' | 'folded'> = (store.state.barStatOptions as StatOptions | undefined) ?? { grouped: false, folded: [] };
      const area = statsAreaEl(found?.root ?? null), areaPx = area ? statsColumnPx(area) : 0;
      const share = layoutMode() === 'phone-landscape' ? PHONE_STATS_SHARE.sideways : PHONE_STATS_SHARE.upright;
      holdPhoneStatsHeight(phoneStatsPaneHeight(header, statsShown(store.state), statOptions, { areaPx, share }));
      return;
    }
    clearPhoneStatsHeight();
    const active = state.active && state.showStats && store.state.show.stats === true;
    if (!active) {
      if (statsHeightHeld) { statsHeightHeld = false; layout.setTemporaryHeight('bars', null); }
      return;
    }
    const found = findStatsPane();
    if (found) observeStatsColumn(found.column, found.root);
    const header = statsHeaderSumPx(found?.root ?? null);
    const column = statsColumnPx(found?.column ?? null);
    const statOptions: Pick<StatOptions, 'grouped' | 'folded'> = (store.state.barStatOptions as StatOptions | undefined) ?? { grouped: false, folded: [] };
    layout.setTemporaryHeight('bars', statsPaneHeight(header, store.state.barStats, statOptions, column));
    statsHeightHeld = true;
  }

  // Load the stored state; only our own page id (a reload) or a crashed/stale owner's leftover may be restored.
  const initialRaw = readRaw(storage);
  {
    const loaded = readModeState(initialRaw ?? undefined);
    const owner = rawOwner(initialRaw), beat = rawBeat(initialRaw);
    if (loaded.active && loaded.snapshot && owner !== '' && owner !== myPageId && ownerIsLive(owner, beat, myPageId, nowClock())) {
      // Another live page owns the active session and its snapshot: share settings, never consume or clear it.
      state = { ...loaded, active: false, snapshot: null };
    } else {
      state = loaded;
    }
  }

  function syncSettingsFromStorage(): void {
    const raw = readRaw(storage);
    if (!raw) return;
    const s = readSettingsFromRaw(raw);
    state = { ...state, heatBehind: s.heatBehind, candles: s.candles, showStats: s.showStats, rows: s.rows, candleLevels: s.candleLevels, zonesPoc: s.zonesPoc, signals: s.signals, numberSize: s.numberSize };
  }

  /** Write our settings (only those in `patch`, merging the rest from storage) and our active session (or preserve another page's). */
  function persist(patch?: SettingsPatch, options: { clearActive?: boolean } = {}): void {
    const current = readRaw(storage);
    const base = readSettingsFromRaw(current);
    const next = {
      heatBehind: patch?.heatBehind ?? base.heatBehind,
      candles: patch?.candles ?? base.candles,
      showStats: patch?.showStats ?? base.showStats,
      rows: patch?.rows ? [...patch.rows] : [...base.rows],
      candleLevels: patch?.candleLevels ?? base.candleLevels,
      zonesPoc: patch?.zonesPoc ?? base.zonesPoc,
      signals: patch?.signals ?? base.signals,
      numberSize: patch?.numberSize ?? base.numberSize,
    };
    state = { ...state, ...next };
    const out: Record<string, unknown> = {
      heatBehind: next.heatBehind, candles: next.candles, showStats: next.showStats, rows: [...next.rows],
      candleLevels: next.candleLevels, zonesPoc: next.zonesPoc, signals: next.signals, numberSize: next.numberSize,
      active: false, snapshot: null,
    };
    if (state.active && !options.clearActive) {
      const snap = state.snapshot;
      out.active = true;
      out.snapshot = snap ? cloneSnapshot(snap) : null;
      out.owner = myPageId;
      out.beat = nowClock();
    } else if (!options.clearActive) {
      const prev = readModeState(current ?? undefined);
      const prevOwner = rawOwner(current);
      if (prev.active && prev.snapshot && prevOwner && prevOwner !== myPageId) {
        out.active = true;
        out.snapshot = cloneSnapshot(prev.snapshot);
        out.owner = prevOwner;
        out.beat = rawBeat(current);
      }
    }
    try { storage?.setItem(FOOTPRINT_MODE_KEY, JSON.stringify(out)); } catch { /* storage unavailable: kept for this visit */ }
  }

  function startHeartbeat(): void {
    if (heartbeat) return;
    if (typeof window === 'undefined' || typeof window.setInterval !== 'function') return;
    heartbeat = window.setInterval(() => { if (state.active && !destroyed) persist(); }, MODE_HEARTBEAT_MS);
  }
  function stopHeartbeat(): void {
    if (!heartbeat) return;
    try { window.clearInterval(heartbeat); } catch { /* no timer */ }
    heartbeat = 0;
  }

  function footprintPatchOf(patch: ModeFootprintPatch): Record<string, unknown> {
    const next = { ...(store.state.footprint as unknown as Record<string, unknown>) };
    if (patch.candlePoc !== undefined) next.candlePoc = patch.candlePoc;
    if (patch.candleValue !== undefined) next.candleValue = patch.candleValue;
    if ('numberSize' in patch) {
      if (patch.numberSize === null || patch.numberSize === undefined) delete next.numberSize;
      else next.numberSize = patch.numberSize;
    }
    return next;
  }
  function applyPatch(patch: PartialModePatch, temporaryLayer = false): void {
    const next: Partial<AppState> = {};
    if (patch.show && Object.keys(patch.show).length) next.show = { ...store.state.show, ...patch.show };
    if (patch.liquidations && Object.keys(patch.liquidations).length) next.liquidations = { ...store.state.liquidations, ...patch.liquidations };
    if (patch.barStats) next.barStats = [...patch.barStats];
    if ((patch.footprint && Object.keys(patch.footprint).length) || (patch.runs && Object.keys(patch.runs).length) || (patch.signals && Object.keys(patch.signals).length)) {
      const fp = footprintPatchOf(patch.footprint ?? {});
      if (patch.runs) {
        if (patch.runs.zones !== undefined) fp.zones = patch.runs.zones;
        if (patch.runs.nakedPoc !== undefined) fp.nakedPoc = patch.runs.nakedPoc;
      }
      if (patch.signals) for (const key of MODE_SIGNAL_KEYS) if (patch.signals[key] !== undefined) fp[key] = patch.signals[key];
      next.footprint = fp as unknown as AppState['footprint'];
    }
    if (patch.layer !== undefined) {
      const drawLayer = (store as unknown as { rtbDrawLayer?: (layer: ModeLayer) => void }).rtbDrawLayer;
      if (temporaryLayer && typeof drawLayer === 'function') drawLayer.call(store, patch.layer);
      else next.layer = patch.layer;
    }
    if (Object.keys(next).length) store.set(next);
  }

  /** RTB: patch the mode's rows with the row-change resize held until the store's subscribers have run. */
  function applyModePatch(patch: PartialModePatch, temporaryLayer = false): void {
    const release = holdBarStatsRowsResize();
    applyPatch(patch, temporaryLayer);
    queueMicrotask(release);
  }

  function plotReady(): boolean {
    const w = heat.plotW;
    return finiteNumber(w) && w >= MIN_MODE_PLOT_W;
  }

  function inkValues(button: HTMLElement): { at: string; len: string } {
    const sideways = layoutMode() === 'phone-landscape';
    return {
      at: `${sideways ? button.offsetTop : button.offsetLeft}px`,
      len: `${sideways ? button.offsetHeight : button.offsetWidth}px`,
    };
  }
  function placeInk(button: HTMLElement | null): void {
    if (!runtime || !button || button.hidden || !button.offsetParent || !isPhoneLayout()) return;
    const ink = runtime.deps.dock.ink;
    const { at, len } = inkValues(button);
    if (ink.style.getPropertyValue('--ink-at') !== at || ink.style.getPropertyValue('--ink-len') !== len) {
      ink.style.setProperty('--ink-at', at);
      ink.style.setProperty('--ink-len', len);
      ink.classList.remove('slide');
    }
  }
  function placeInkOnFp(): void {
    if (!runtime || !state.active || !isPhoneLayout() || isResting() || !runtime.fpBtn) return;
    placeInk(runtime.fpBtn);
    if (runtime.fpBtn.classList.contains('on')) inkOnFp = true;
  }
  function restoreInkToDockTab(): void {
    if (!runtime || !isPhoneLayout() || isResting()) return;
    const active = dock.tab;
    // RTB: upstream's new dock gives a pane under More no visible bar button; its mark sits on the More key then.
    const buttons = tabButtons().filter(button => String(button.dataset.tab) === active && String(button.dataset.tab) !== FOOTPRINT_MODE_TAB && !button.hidden);
    const root = dock.root as unknown as { querySelector?: (selector: string) => HTMLElement | null };
    const more = buttons[0] ?? (typeof root.querySelector === 'function' ? root.querySelector('.dock-more') : null);
    placeInk(more);
  }

  /** Every dock tab button (our FP button included), whether the root is a real DOM or a minimal test double. */
  function tabButtons(): HTMLButtonElement[] {
    const root = dock.root as unknown as {
      querySelectorAll?: (selector: string) => ArrayLike<HTMLButtonElement>;
      children?: ArrayLike<unknown>;
    };
    if (typeof root.querySelectorAll === 'function') return Array.from(root.querySelectorAll('button[data-tab]'));
    const out: HTMLButtonElement[] = [];
    const walk = (el: { tagName?: string; dataset?: Record<string, string>; children?: ArrayLike<unknown> }): void => {
      for (const child of Array.from(el.children ?? [])) {
        const node = child as { tagName?: string; dataset?: Record<string, string>; children?: ArrayLike<unknown> };
        if (node.tagName === 'BUTTON' && node.dataset?.tab) out.push(node as unknown as HTMLButtonElement);
        if (node.children) walk(node);
      }
    };
    walk(root);
    return out;
  }

  /**
   * The single-active-tab rule (S8, T14): while the mode is active only our FP tab is styled and announced as active; once it is left
   * the dock's own tab is the only active one. Runs after every dock operation that marks a tab (its #apply, sync, resize observer).
   */
  function markTabs(activeFp: boolean): void {
    const fp = runtime?.fpBtn ?? null;
    for (const button of tabButtons()) {
      const isFp = button === fp || button.dataset.tab === FOOTPRINT_MODE_TAB;
      const on = isFp ? activeFp : !activeFp && button.dataset.tab === dock.tab;
      button.classList.toggle('on', on);
      button.setAttribute('aria-selected', String(on));
      if (isFp) button.setAttribute('aria-pressed', String(activeFp));
      else if (button.getAttribute('aria-pressed') !== null) button.setAttribute('aria-pressed', 'false');
    }
  }

  function showDockActive(placeInkNow = true): void {
    if (!runtime || !state.active || !isPhoneLayout() || isResting()) return;
    markTabs(true);
    inkOnFp = true;
    if (placeInkNow) placeInkOnFp();
  }

  function toolTip(active: boolean): string {
    return active ? t('Leave footprint mode') : t('Footprint mode: the footprint first, the heat map faint behind');
  }
  function updateMapTool(): void {
    const rt = runtime, tool = rt?.fpTool;
    if (!rt || !tool) return;
    const active = state.active, tip = toolTip(active), next = active ? 'on' : 'off';
    if (tool.dataset.state !== next) tool.dataset.state = next;
    tool.setAttribute('aria-pressed', String(active));
    if (tool.dataset.tip !== tip) setTip(tool, tip);
    // Stable accessible name: aria-pressed carries the state, never the name.
    if (tool.getAttribute('aria-label') !== t('Footprint mode')) tool.setAttribute('aria-label', t('Footprint mode'));
  }
  function updateBarTool(): void {
    const rt = runtime, bar = rt?.fpBar;
    if (!rt || !bar) return;
    const active = state.active, tip = toolTip(active), next = active ? 'on' : 'off';
    if (bar.dataset.state !== next) bar.dataset.state = next;
    bar.setAttribute('aria-pressed', String(active));
    if (bar.dataset.tip !== tip) setTip(bar, tip);
    if (bar.getAttribute('aria-label') !== t('Footprint mode')) bar.setAttribute('aria-label', t('Footprint mode'));
  }

  /** On a desktop compact bar (a wide touch tablet) the map corner tools are removed: mount our own FP* key in the toolbar. */
  function ensureBarControl(): void {
    const rt = runtime, barBtn = rt?.fpBar;
    if (!rt || !barBtn || isResting()) return;
    const doc = typeof document !== 'undefined' ? document : null;
    const bar = doc?.querySelector<HTMLElement>('.toolbar .tb-bar') ?? null;
    if (!bar) {
      if (barBtn.parentElement) barBtn.remove();
      if (rt.observedToolbar !== null) { rt.barObserver?.disconnect(); rt.barObserver = null; rt.observedToolbar = null; }
      return;
    }
    // RTB: upstream's compact bar keeps its spacer inside .tb-row.tb-main; mount FP in that row beside it (or the bar itself in a minimal DOM).
    const spacer = bar.querySelector<HTMLElement>('.spacer');
    if (spacer && spacer.parentElement) {
      if (barBtn.parentElement !== spacer.parentElement || barBtn.nextElementSibling !== spacer) spacer.before(barBtn);
    } else if (barBtn.parentElement !== bar) bar.append(barBtn);
    updateBarTool();
    if (barFocus && doc && doc.activeElement !== barBtn) barBtn.focus();
    const toolbar = bar.parentElement ?? bar;
    if (rt.observedToolbar !== toolbar && typeof MutationObserver === 'function') {
      rt.barObserver?.disconnect();
      const observer = new MutationObserver(() => { if (runtime?.fpBar) ensureMapTool(); });
      observer.observe(toolbar, { childList: true });
      rt.barObserver = observer;
      rt.observedToolbar = toolbar;
    }
  }

  /** Put the FP control where a person can see it without covering map text: corner tools (desktop) or compact toolbar. */
  function ensureMapTool(): void {
    const rt = runtime, tool = rt?.fpTool, bar = rt?.fpBar;
    if (!rt || !tool || !bar || isResting()) return;
    if (isPhoneLayout()) {
      if (tool.parentElement) tool.remove();
      toolFocus = false;
      if (bar.parentElement) bar.remove();
      if (rt.observedTools !== null) { rt.toolsObserver?.disconnect(); rt.toolsObserver = null; rt.observedTools = null; }
      if (rt.observedToolbar !== null) { rt.barObserver?.disconnect(); rt.barObserver = null; rt.observedToolbar = null; }
      return;
    }
    const tools = heat.root.querySelector<HTMLElement>('.map-tools');
    if (compactBar() || !tools) {
      if (tool.parentElement) tool.remove();
      toolFocus = false;
      if (rt.observedTools !== null) { rt.toolsObserver?.disconnect(); rt.toolsObserver = null; rt.observedTools = null; }
      ensureBarControl();
      return;
    }
    if (bar.parentElement) bar.remove();
    if (rt.observedToolbar !== null) { rt.barObserver?.disconnect(); rt.barObserver = null; rt.observedToolbar = null; }
    if (tool.parentElement !== tools) {
      const layout = tools.querySelector<HTMLElement>('.map-layout');
      if (layout && layout.parentElement === tools) layout.after(tool);
      else tools.prepend(tool);
    }
    updateMapTool();
    if (toolFocus && typeof document !== 'undefined' && document.activeElement !== tool) tool.focus();
    if (rt.observedTools !== tools && typeof MutationObserver === 'function') {
      rt.toolsObserver?.disconnect();
      const observer = new MutationObserver(() => { if (runtime?.fpTool) ensureMapTool(); });
      observer.observe(tools, { childList: true });
      rt.toolsObserver = observer;
      rt.observedTools = tools;
    }
  }

  /** Mark the heat renderer's current canvas (WebGL or its 2D fallback) with our class; called here and on DOM replacement. */
  function markHeatCanvas(): void {
    const rt = runtime;
    if (!rt) return;
    const gl = (rt.deps.heat as unknown as { gl?: { canvas?: HTMLElement } }).gl;
    const canvas = gl?.canvas;
    if (canvas && typeof canvas.classList !== 'undefined' && !canvas.classList.contains('rtb-fp-heat-canvas')) canvas.classList.add('rtb-fp-heat-canvas');
  }

  function updateVisuals(placeInkNow = true): void {
    const rt = runtime;
    if (!rt || isResting()) return;
    const nextHeat = state.active ? modeHeatStrength(paletteOf(store.state.theme), state.heatBehind) : null, heatChanged = nextHeat !== appliedHeat;
    appliedHeat = nextHeat;
    setFootprintModeHeat(nextHeat);
    if (state.active && nextHeat !== null) {
      const css = String(nextHeat);
      if (heat.root.style.getPropertyValue('--rtb-fp-heat') !== css) heat.root.style.setProperty('--rtb-fp-heat', css);
    } else if (heat.root.style.getPropertyValue('--rtb-fp-heat') !== '') heat.root.style.removeProperty('--rtb-fp-heat');
    if (heatChanged) heat.invalidate();
    markHeatCanvas();
    heat.root.classList.toggle('rtb-fp-active', state.active);
    // Our phone stylesheet keys the Bar stats pane under the map on these markers, written only while the mode is active.
    if (typeof document !== 'undefined' && document.documentElement) {
      if (state.active) document.documentElement.dataset.rtbFp = 'on';
      else delete document.documentElement.dataset.rtbFp;
      if (state.active && state.showStats) document.documentElement.dataset.rtbFpStats = 'on';
      else delete document.documentElement.dataset.rtbFpStats;
      const showSizes = (store.state.show as unknown as Record<string, unknown>).sizes === true;
      if (state.active && state.showStats && showSizes) document.documentElement.dataset.rtbFpSizes = 'on';
      else delete document.documentElement.dataset.rtbFpSizes;
    }
    updateMapTool();
    ensureMapTool();
    syncStatsPane();
    const phone = isPhoneLayout();
    if (!phone) {
      // Desktop: the dock is not laid out; never read offsets or touch its ink.
      if (rt.fpBtn) {
        rt.fpBtn.classList.remove('on');
        rt.fpBtn.setAttribute('aria-selected', 'false');
        rt.fpBtn.setAttribute('aria-pressed', 'false');
      }
      inkOnFp = false;
      return;
    }
    markTabs(state.active);
    if (state.active) {
      if (placeInkNow) placeInkOnFp();
      else inkOnFp = true;
    } else {
      if (placeInkNow && inkOnFp) restoreInkToDockTab();
      inkOnFp = false;
    }
  }

  /** RTB: Macro view entered or left: rest everything per-frame while it shows and sync everything again on return. */
  function syncResting(): void {
    const next = inMacroView();
    if (next === resting) return;
    resting = next;
    if (resting) {
      if (pendingRaf && typeof cancelAnimationFrame === 'function') { cancelAnimationFrame(pendingRaf); pendingRaf = 0; }
      return;
    }
    updateVisuals(true);
    if (state.active) { startHeartbeat(); if (pendingFit) schedulePendingFit(); }
  }

  function currentTfMs(): number { return TIMEFRAMES[store.state.timeframe] ?? 3_600_000; }

  function plotHeight(): number {
    const h = (heat as unknown as { plotH?: number }).plotH;
    return finiteNumber(h) && h > 0 ? h : 0;
  }
  /** Own candles of the chart market for the current timeframe are held (not empty, not another timeframe's, not a reference series). */
  function ownCandlesReady(): boolean {
    const s = store.state;
    if (s.seriesInstrument !== s.marketId) return false;
    if (!Array.isArray(s.candles) || s.candles.length === 0) return false;
    const tf = s.candlesTimeframe;
    return typeof tf !== 'string' || tf === '' || tf === s.timeframe;
  }
  function priceFitFor(view: BoundsView): { p0: number; p1: number } | null {
    const s = store.state;
    if (s.seriesInstrument !== s.marketId) return null;
    const size = state.numberSize;
    return fitPriceRange({
      candles: s.candles, tfMs: currentTfMs(), view, plotH: plotHeight(),
      ...(s.footprint ? { grouping: s.footprint.grouping } : {}),
      ...(size !== 'normal' ? { minRowPx: numberMinRowPx(size) } : {}),
    });
  }
  /** The time view with its price span fitted to the candles of that window when the chart's own candles are held. */
  function fittedView(view: BoundsView): BoundsView {
    const fit = ownCandlesReady() ? priceFitFor(view) : null;
    return fit ? { ...view, p0: fit.p0, p1: fit.p1 } : { ...view };
  }

  /** RTB: upstream's liveShare floor (lanes of levels right of the live edge), when the pane exposes it. */
  function modeLiveShare(): number {
    const h = heat as unknown as { modeLiveShare?: () => number };
    try { const v = h.modeLiveShare?.(); return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0; } catch { return 0; }
  }
  /** RTB: the price tag's overhang into the plot (CSS px), so the mode's live view keeps the live candle clear of it (phone details S1/S2). */
  function modeLiveRoomPx(): number {
    const h = heat as unknown as { modeLiveRoomPx?: () => number };
    try { const v = h.modeLiveRoomPx?.(); return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0; } catch { return 0; }
  }

  function refitMode(): void {
    if (!state.active) return;
    if (isResting()) { pendingFit = true; return; }
    if (!plotReady()) { pendingFit = true; schedulePendingFit(); return; }
    pendingFit = false;
    const tfMs = currentTfMs();
    const target = zoomTarget({ plotW: heat.plotW, tfMs, setting: state.candles, phonePortrait: layoutMode() === 'phone', dpr: dprOf(), numberSize: state.numberSize, signals: state.signals });
    const follow = store.state.followLive;
    resetFootprintModeLiveFollow(follow);
    const next = targetView(heat.view, follow, pageNow(), target.spanMs, currentTfMs(), modeLiveShare(), modeLiveRoomPx(), heat.plotW);
    heat.setModeView(fittedView(next.view), follow, next.liveMargin);
    viewApplied = true;
    modeLiveMargin = next.liveMargin;
    // One shot when the chart's own candles for this timeframe arrive; a borrowed series never fits the price.
    priceFitPending = store.state.seriesInstrument === store.state.marketId && !ownCandlesReady();
  }

  /** The late one-shot price fit: the first own candles of the current timeframe that arrive after a time-only entry or refit. */
  function tryLatePriceFit(): void {
    if (isResting() || !state.active || !viewApplied || !priceFitPending) return;
    const s = store.state;
    if (s.seriesInstrument !== s.marketId) { priceFitPending = false; return; }
    if (!ownCandlesReady()) return;
    priceFitPending = false;
    const fit = priceFitFor(heat.view);
    if (!fit) return;
    heat.setModeView({ t0: heat.view.t0, t1: heat.view.t1, p0: fit.p0, p1: fit.p1 }, s.followLive, modeLiveMargin);
  }

  function schedulePendingFit(): void {
    if (pendingRaf || !pendingFit || isResting()) return;
    if (typeof requestAnimationFrame === 'function') {
      pendingRaf = requestAnimationFrame(() => {
        pendingRaf = 0;
        tryPendingFit();
        if (pendingFit && state.active && !destroyed) schedulePendingFit();
      });
    }
  }
  function tryPendingFit(): void {
    if (!pendingFit || !state.active || isResting()) return;
    if (!plotReady()) return;
    pendingFit = false;
    refitMode();
  }

  function enterMode(showMap: boolean): void {
    if (!runtime || state.active) return;
    syncSettingsFromStorage();
    const now = pageNow();
    const snapshot = modeSnapshotOf(store.state, heat.view, store.state.followLive, now, { coin: currentCoin().coin, marketId: store.state.marketId });
    // RTB: the snapshot keeps the person's saved layer choice, not the coin's drawn stand-in (ETH, or Skiron while its pass loads).
    const savedLayer = (store as unknown as { rtbLayerChoice?: () => string }).rtbLayerChoice?.();
    if (savedLayer === 'liquidity' || savedLayer === 'liquidation' || savedLayer === 'skiron') snapshot.layer = savedLayer;
    const ready = plotReady();
    const entered = enter(state, snapshot, {
      plotW: ready ? heat.plotW : MIN_MODE_PLOT_W,
      tfMs: currentTfMs(),
      phonePortrait: layoutMode() === 'phone',
      dpr: dprOf(),
      numberSize: state.numberSize,
    });
    if (!entered.patch || !entered.zoom) return;
    if (showMap && typeof dock.show === 'function' && dock.tab !== 'map') dock.show('map');
    state = entered.state;
    resetFootprintModeLiveFollow(snapshot.follow);
    // The snapshot is written before the patch: a reload inside the mode restores it first and stays outside.
    persist();
    applyModePatch(entered.patch, true);
    if (ready) {
      const view = targetView(snapshot.view, snapshot.follow, now, entered.zoom.spanMs, currentTfMs(), modeLiveShare(), modeLiveRoomPx(), heat.plotW);
      heat.setModeView(fittedView(view.view), snapshot.follow, view.liveMargin);
      viewApplied = true;
      pendingFit = false;
      modeLiveMargin = view.liveMargin;
      priceFitPending = store.state.seriesInstrument === store.state.marketId && !ownCandlesReady();
    } else {
      viewApplied = false;
      pendingFit = true;
      priceFitPending = false;
      schedulePendingFit();
    }
    updateVisuals();
    startHeartbeat();
    runtime.deps.refreshPanel();
  }

  function leaveMode(options: {
    showMap?: boolean; restoreView?: boolean; keepStats?: boolean; keepFootprintOff?: boolean;
    drop?: Partial<LayoutSetKeys>;
  } = {}): void {
    const rt = runtime;
    if (!rt || !state.active) return;
    const now = pageNow();
    const left = leave(state, now);
    if (!left.patch || !left.view) return;
    const drop = options.drop ?? {};
    const activeState = state;
    const showPatch: Partial<{ footprint: boolean; stats: boolean; bubbles: boolean }> = {};
    if (!drop.footprint && !options.keepFootprintOff) showPatch.footprint = left.patch.show.footprint;
    if (!drop.stats) showPatch.stats = options.keepStats ? true : left.patch.show.stats;
    if (!drop.bubbles && left.patch.show.bubbles !== undefined && store.state.show.bubbles === false) showPatch.bubbles = left.patch.show.bubbles;
    const patch: PartialModePatch = {};
    if (showPatch.footprint !== undefined || showPatch.stats !== undefined || showPatch.bubbles !== undefined) patch.show = showPatch;
    if (!drop.liquidations && left.patch.liquidations && store.state.liquidations.on === false) patch.liquidations = { on: left.patch.liquidations.on };
    if (!drop.barStats && left.patch.barStats) patch.barStats = [...left.patch.barStats];
    // Restore only the footprint keys still equal to what the mode applied; a person's own edit inside the mode stands.
    // A layout carrying footprint settings names them explicitly and stands even when equal to the mode's values.
    if (!drop.footprintSettings && left.patch.footprint) {
      const cur = store.state.footprint as unknown as Record<string, unknown> | undefined;
      const fp: ModeFootprintPatch = {};
      // readFootprint drops explicit false for the signal switches, so compare the normalized boolean with what the mode applied.
      if (left.patch.footprint.candlePoc !== undefined && (cur?.candlePoc === true) === activeState.candleLevels) fp.candlePoc = left.patch.footprint.candlePoc;
      if (left.patch.footprint.candleValue !== undefined && (cur?.candleValue === true) === activeState.candleLevels) fp.candleValue = left.patch.footprint.candleValue;
      if ('numberSize' in left.patch.footprint) {
        const applied = numberSizeSetting(activeState.numberSize) ?? null;
        const current = numberSizeSetting(readNumberSize(cur?.numberSize)) ?? null;
        if (current === applied) fp.numberSize = left.patch.footprint.numberSize;
      }
      if (Object.keys(fp).length) patch.footprint = fp;
    }
    if (!drop.footprintSettings && left.patch.runs) {
      const cur = store.state.footprint as unknown as Record<string, unknown> | undefined;
      const runs: ModeRunsPatch = {};
      if (left.patch.runs.zones !== undefined && (cur?.zones === true) === activeState.zonesPoc) runs.zones = left.patch.runs.zones;
      if (left.patch.runs.nakedPoc !== undefined && (cur?.nakedPoc === true) === activeState.zonesPoc) runs.nakedPoc = left.patch.runs.nakedPoc;
      if (Object.keys(runs).length) patch.runs = runs;
    }
    if (!drop.footprintSettings && left.patch.signals) {
      const cur = store.state.footprint as unknown as Record<string, unknown> | undefined;
      const sig: ModeSignalsPatch = {};
      for (const key of MODE_SIGNAL_KEYS) {
        if (left.patch.signals[key] !== undefined && (cur?.[key] === true) === activeState.signals) sig[key] = left.patch.signals[key];
      }
      if (Object.keys(sig).length) patch.signals = sig;
    }
    if (!drop.layer && left.patch.layer !== undefined && store.state.layer === 'liquidity') patch.layer = left.patch.layer;
    // State goes inactive before the store patch so no subscriber sees the old active session.
    state = left.state;
    const restoreView = options.restoreView !== false && viewApplied;
    viewApplied = false;
    pendingFit = false;
    priceFitPending = false;
    modeLiveMargin = 0;
    if (pendingRaf && typeof cancelAnimationFrame === 'function') { cancelAnimationFrame(pendingRaf); pendingRaf = 0; }
    stopHeartbeat();
    applyModePatch(patch);
    resetFootprintModeLiveFollow();
    if (restoreView) heat.setModeView(left.view, left.follow, left.liveMargin);
    updateVisuals();
    persist();
    if (options.showMap && typeof dock.show === 'function' && isPhoneLayout() && dock.tab !== 'map') dock.show('map');
    rt.deps.refreshPanel();
  }

  /** A layout applied inside the mode leaves it at once, without putting back the snapshot keys the layout set. */
  function finishLayoutApply(keys: LayoutSetKeys): void {
    if (!state.active) return;
    leaveMode({ showMap: false, restoreView: true, drop: keys });
  }

  function setSettings(patch: Partial<Pick<FootprintModeState, 'heatBehind' | 'candles' | 'showStats' | 'candleLevels' | 'zonesPoc' | 'signals' | 'numberSize'>>): void {
    const before = state;
    state = updateModeSettings(state, patch);
    const settingsPatch: SettingsPatch = {};
    if (patch.heatBehind !== undefined) settingsPatch.heatBehind = state.heatBehind;
    if (patch.candles !== undefined) settingsPatch.candles = state.candles;
    if (patch.showStats !== undefined) settingsPatch.showStats = state.showStats;
    if (patch.candleLevels !== undefined) settingsPatch.candleLevels = state.candleLevels;
    if (patch.zonesPoc !== undefined) settingsPatch.zonesPoc = state.zonesPoc;
    if (patch.signals !== undefined) settingsPatch.signals = state.signals;
    if (patch.numberSize !== undefined) settingsPatch.numberSize = state.numberSize;
    persist(settingsPatch);
    const rt = runtime;
    if (!rt) return;
    if (state.active) {
      if (patch.heatBehind !== undefined) updateVisuals(false);
      if (patch.candles !== undefined && state.candles !== before.candles) refitMode();
      if (patch.numberSize !== undefined && state.numberSize !== before.numberSize) {
        applyModePatch({ footprint: { numberSize: numberSizeSetting(state.numberSize) ?? null } });
        refitMode();
      }
      if (patch.candleLevels !== undefined && state.candleLevels !== before.candleLevels) {
        applyModePatch({ footprint: { candlePoc: state.candleLevels, candleValue: state.candleLevels } });
      }
      if (patch.zonesPoc !== undefined && state.zonesPoc !== before.zonesPoc) {
        applyModePatch({ runs: { zones: state.zonesPoc, nakedPoc: state.zonesPoc } });
      }
      if (patch.signals !== undefined && state.signals !== before.signals) {
        applyModePatch({ signals: modeSignalsPatch(state.signals) });
        refitMode();
      }
      if (patch.showStats !== undefined && state.showStats !== before.showStats) {
        applyModePatch({ show: { footprint: true, stats: state.showStats }, ...(state.showStats ? { barStats: [...state.rows] } : {}) });
        updateVisuals(false);
      }
    }
  }

  function toggle(): void {
    if (state.active) leaveMode({ showMap: isPhoneLayout(), restoreView: true });
    else enterMode(isPhoneLayout());
  }

  // Build our DOM before hooks and visuals.
  const FP_ICON = '<svg class="rtb-fp-glyph" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="3.4" height="14" rx=".6" fill="currentColor" fill-opacity=".35"/><path d="M9.5 7h10M9.5 11h7M9.5 15h11M9.5 19h5" stroke-width="2"/></svg>';
  const fpBtn = el('button', { type: 'button', class: 'dock-tab rtb-fp-tab', role: 'tab', tip: t('The map fitted to readable footprint candles on both axes, with the statistics under the chart.') });
  fpBtn.dataset.tab = FOOTPRINT_MODE_TAB;
  fpBtn.setAttribute('aria-selected', 'false');
  fpBtn.insertAdjacentHTML('afterbegin', FP_ICON.replace(' class="rtb-fp-glyph"', ''));
  fpBtn.append(el('span', { textContent: ours('FP') }));
  const mapButton = dock.root.querySelector<HTMLButtonElement>('button[data-tab="map"]');
  if (mapButton) mapButton.after(fpBtn); else dock.root.prepend(fpBtn);

  const fpTool = el('button', {
    type: 'button', class: 'rtb-fp-tool',
    tip: t('Footprint mode: the footprint first, the heat map faint behind'),
  });
  fpTool.setAttribute('aria-pressed', 'false');
  fpTool.setAttribute('aria-label', t('Footprint mode'));
  fpTool.dataset.state = 'off';
  fpTool.insertAdjacentHTML('afterbegin', FP_ICON);
  fpTool.append(el('span', { class: 'rtb-fp-label', textContent: ours('FP') }));
  const fpBar = el('button', { type: 'button', class: 'rtb-fp-bar', textContent: ours('FP') });
  fpBar.setAttribute('aria-pressed', 'false');
  fpBar.setAttribute('aria-label', t('Footprint mode'));
  fpBar.dataset.state = 'off';
  setTip(fpBar, t('Footprint mode: the footprint first, the heat map faint behind'));

  runtime = { deps, fpBtn, fpTool, fpBar, toolsObserver: null, observedTools: null, barObserver: null, observedToolbar: null, rootObserver: null };

  fpTool.addEventListener('focus', () => { toolFocus = true; });
  fpTool.addEventListener('blur', () => { if (fpTool.isConnected) toolFocus = false; });
  fpBar.addEventListener('focus', () => { barFocus = true; });
  fpBar.addEventListener('blur', () => { if (fpBar.isConnected) barFocus = false; });
  fpTool.addEventListener('click', event => {
    event.preventDefault(); event.stopPropagation();
    if (state.active) leaveMode({ showMap: false, restoreView: true });
    else enterMode(false);
  });
  fpBar.addEventListener('click', event => {
    event.preventDefault(); event.stopPropagation();
    if (state.active) leaveMode({ showMap: false, restoreView: true });
    else enterMode(false);
  });
  fpBtn.addEventListener('click', event => {
    event.preventDefault();
    event.stopPropagation();
    const action = modeTabAction(FOOTPRINT_MODE_TAB, state.active);
    if (action.leave) leaveMode({ showMap: action.showMap, restoreView: true });
    else if (action.enter) enterMode(action.showMap);
  });

  if (typeof MutationObserver === 'function') {
    const rootObserver = new MutationObserver(() => { if (runtime && !isResting()) { markHeatCanvas(); ensureMapTool(); } });
    rootObserver.observe(heat.root, { childList: true });
    runtime.rootObserver = rootObserver;
  }

  // Tapping Map while FP is active leaves the mode before the Map button's own handler runs (the dock tab is already Map).
  dock.root.addEventListener('click', event => {
    if (!state.active || isResting()) return;
    const target = event.target instanceof Element ? event.target.closest<HTMLElement>('button[data-tab]') : null;
    const tab = target?.dataset.tab ?? '';
    const action = modeTabAction(tab, true);
    if (action.leave && tab === 'map') leaveMode({ showMap: false, restoreView: true });
  }, true);

  // Any other dock tab change leaves the mode; a Map change while active keeps the ink under FP.
  const originalOnChange = dock.onChange;
  dock.onChange = tab => {
    syncResting();
    originalOnChange(tab);
    if (resting || !state.active) return;
    if (tab !== 'map') leaveMode({ showMap: false, restoreView: true, keepStats: tab === 'stats' });
    else showDockActive();
  };

  // The dock marks its own tabs and ink from several places (sync on layout, show/select, its own ResizeObserver and layout listener).
  // Wrap the methods so our single-active-tab mark and FP ink are placed after the dock's own, never before.
  const originalShow = dock.show.bind(dock);
  dock.show = tab => {
    originalShow(tab);
    if (resting || !state.active || !isPhoneLayout()) return;
    if (dock.tab !== 'map') leaveMode({ showMap: false, restoreView: true, keepStats: tab === 'stats' });
    else showDockActive();
  };
  const originalSelect = dock.select.bind(dock);
  dock.select = tab => {
    originalSelect(tab);
    if (resting || !state.active || !isPhoneLayout()) return;
    leaveMode({ showMap: false, restoreView: true, keepStats: tab === 'stats' });
  };
  const originalSync = typeof dock.sync === 'function' ? dock.sync.bind(dock) : null;
  if (originalSync) {
    dock.sync = show => {
      originalSync(show);
      if (resting || !state.active || !isPhoneLayout()) return;
      if (dock.tab !== 'map') leaveMode({ showMap: false, restoreView: true });
      else showDockActive();
    };
  }

  // A recentring or reframing while active keeps the readable footprint zoom; it does nothing once the mode is left or not applied.
  const originalFit = heat.fit.bind(heat);
  heat.fit = () => {
    resetFootprintModeLiveFollow();
    originalFit();
    if (state.active && viewApplied && !pendingFit) refitMode();
  };
  if (typeof heat.jumpToNow === 'function') {
    const originalJump = heat.jumpToNow.bind(heat);
    heat.jumpToNow = () => { resetFootprintModeLiveFollow(); originalJump(); };
  }

  // Layout applies leave the mode first without restoring over what the layout set.
  patchLayoutActions();
  const unregisterLayout = onLayoutApplied(store, keys => finishLayoutApply(keys));

  // Boot restore runs before the store subscription so restoring outside rows is never remembered as the mode's rows.
  if (state.active && state.snapshot) {
    const restored = restoreModeAfterBoot(deps, state, pageNow(), { coin: currentCoin().coin, marketId: store.state.marketId });
    state = restored;
    persist(undefined, { clearActive: true });
  }

  const unsubscribe = store.subscribe((current, changed) => {
    if (destroyed) return;
    // RTB: while Macro shows the mode rests; a footprint-off change still leaves it cleanly for when Live returns.
    if (isResting()) {
      if (state.active && changed.has('show') && !current.show.footprint) leaveMode({ showMap: false, restoreView: true, keepFootprintOff: true });
      return;
    }
    if (changed.has('theme')) updateVisuals(false);
    if (state.active) {
      if (changed.has('show') && !current.show.footprint) {
        leaveMode({ showMap: false, restoreView: true, keepFootprintOff: true });
        return;
      }
      if (changed.has('barStats')) {
        const next = rememberModeRows(state, current.barStats);
        if (next !== state) { state = next; persist({ rows: state.rows }); }
      }
      if (changed.has('show')) updateVisuals(false);
      if (changed.has('marketId')) {
        // A market change on the same coin (marketId) stays in the mode and keeps the view: no late fit is applied afterwards.
        priceFitPending = false;
      }
      if (changed.has('timeframe') && modeChangeAction('timeframe', true) === 'refit') {
        if (viewApplied || pendingFit) refitMode();
      } else if (priceFitPending && viewApplied
        && (changed.has('candles') || changed.has('candlesTimeframe') || changed.has('seriesInstrument') || changed.has('timeframe'))) {
        tryLatePriceFit();
      }
          if (changed.has('show') || changed.has('barStats') || changed.has('barStatOptions')) syncStatsPane();
    }
    else syncStatsPane();
  });

  const offLayoutMode = onLayoutMode(() => { if (isResting()) return; updateVisuals(); if (pendingFit) tryPendingFit(); });

  // RTB: any data-view change (including Macro failing back to Live without dock.onChange) clears or sets resting.
  let viewObserver: MutationObserver | null = null;
  if (typeof MutationObserver === 'function' && typeof document !== 'undefined' && document.documentElement) {
    viewObserver = new MutationObserver(() => { if (runtime && !destroyed) syncResting(); });
    viewObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-view'] });
  }
  let plotObserver: ResizeObserver | null = null;
  let dockObserver: ResizeObserver | null = null;
  if (typeof ResizeObserver === 'function') {
    plotObserver = new ResizeObserver(() => { if (pendingFit && !isResting()) tryPendingFit(); });
    plotObserver.observe(heat.root);
    dockObserver = new ResizeObserver(() => { if (state.active && isPhoneLayout() && !isResting()) placeInkOnFp(); });
    dockObserver.observe(dock.root);
  }

  const onStorage = (event: StorageEvent): void => {
    if (event.key !== null && event.key !== FOOTPRINT_MODE_KEY) return;
    const before = { heatBehind: state.heatBehind, candles: state.candles, showStats: state.showStats, candleLevels: state.candleLevels, zonesPoc: state.zonesPoc, signals: state.signals, numberSize: state.numberSize };
    const rowsBefore = state.rows.join('\u0000');
    syncSettingsFromStorage();
    if (!runtime || destroyed || isResting()) return;
    if (state.rows.join('\u0000') !== rowsBefore) { /* rows applied by the next enter or panel redraw */ }
    if (state.active && state.heatBehind !== before.heatBehind) updateVisuals(false);
    if (state.active && state.candles !== before.candles) refitMode();
    if (state.active && state.showStats !== before.showStats) updateVisuals(false);
    if (state.active && state.numberSize !== before.numberSize) { applyModePatch({ footprint: { numberSize: numberSizeSetting(state.numberSize) ?? null } }); refitMode(); }
    if (state.active && state.candleLevels !== before.candleLevels) applyModePatch({ footprint: { candlePoc: state.candleLevels, candleValue: state.candleLevels } });
    if (state.active && state.zonesPoc !== before.zonesPoc) applyModePatch({ runs: { zones: state.zonesPoc, nakedPoc: state.zonesPoc } });
    if (state.active && state.signals !== before.signals) { applyModePatch({ signals: modeSignalsPatch(state.signals) }); refitMode(); }
  };
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') window.addEventListener('storage', onStorage);

  activeOwners.set(store, { active: () => state.active, setNumberSize: size => setSettings({ numberSize: size }) });
  updateVisuals();
  return {
    state: () => state,
    active: () => state.active,
    enter: () => enterMode(isPhoneLayout()),
    leave: () => leaveMode({ showMap: isPhoneLayout(), restoreView: true }),
    toggle,
    setSettings,
    destroy: () => {
      destroyed = true;
      unsubscribe();
      unregisterLayout();
      offLayoutMode();
      stopHeartbeat();
      plotObserver?.disconnect();
      dockObserver?.disconnect();
      statsColumnObserver?.disconnect();
      clearPhoneStatsHeight();
      viewObserver?.disconnect(); viewObserver = null;
      runtime?.toolsObserver?.disconnect();
      runtime?.barObserver?.disconnect();
      runtime?.rootObserver?.disconnect();
      activeOwners.delete(store);
      appliedHeat = null;
      setFootprintModeHeat(null);
      if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') window.removeEventListener('storage', onStorage);
      if (pendingRaf && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(pendingRaf);
      runtime = null;
    },
  };
}

// ---- singleton bound to the page (panel and main use these) -------------------------------------------------

let singleton: FootprintModeController | null = null;

function attachOnce(deps: FootprintModeDeps): FootprintModeController {
  if (singleton) return singleton;
  singleton = createFootprintModeRuntime(deps);
  return singleton;
}

/** What the Footprint panel reads: the current mode state. */
export function getFootprintModeState(): Readonly<FootprintModeState> {
  if (!singleton) {
    // Before attach (should not happen in the page), read our own stored settings without consuming another page's session.
    const storage = storageOf({});
    const raw = readRaw(storage);
    const loaded = readModeState(raw ?? undefined);
    return { ...loaded, active: false, snapshot: null };
  }
  return singleton.state();
}

/** Whether the mode is active now. */
export function isFootprintModeActive(): boolean {
  if (!singleton) return false;
  return singleton.active();
}

/** Enter or leave the mode from the panel's button. */
export function toggleFootprintMode(): void {
  if (!singleton) return;
  singleton.toggle();
}

/** Leave the mode (used by the chip and panel helpers). */
export function leaveFootprintMode(): void {
  if (!singleton) return;
  singleton.leave();
}

/** Change the mode's own settings (heat behind, candles across, zones and untouched POC, statistics under the candles). */
export function setFootprintModeSettings(patch: Partial<Pick<FootprintModeState, 'heatBehind' | 'candles' | 'showStats' | 'candleLevels' | 'zonesPoc' | 'signals' | 'numberSize'>>): void {
  if (!singleton) return;
  singleton.setSettings(patch);
}

/** Install the page's runtime, the phone FP tab, the map chip and the hooks. Called once by main.ts after the map and dock exist. */
export function attachFootprintMode(deps: FootprintModeDeps): void {
  attachOnce(deps);
}

/**
 * Put back what a reload inside the mode left (the snapshot's switches and outside rows) and stay outside the mode. A key the person
 * changed since boot (its value is no longer the one the mode applied) is left as the person has it. The stored view is applied only where
 * the snapshot was taken on the same coin and market.
 */
export function restoreModeAfterBoot(deps: Pick<FootprintModeDeps, 'store' | 'heat'>, loaded: FootprintModeState, now: number, place: ModePlace): FootprintModeState {
  if (!loaded.active || !loaded.snapshot) return loaded;
  const samePlace = sameSnapshotPlace(loaded.snapshot, place);
  const restored = restoreAfterBoot(loaded, now);
  if (restored.patch) {
    const current = deps.store.state;
    const snap = loaded.snapshot;
    const expectedFootprint = true;
    const expectedStats = loaded.showStats ? true : snap.stats;
    const expectedRows = loaded.showStats ? loaded.rows : snap.barStats;
    const show: Partial<{ footprint: boolean; stats: boolean; bubbles: boolean }> = {};
    if (current.show.footprint === expectedFootprint) show.footprint = restored.patch.show.footprint;
    if (current.show.stats === expectedStats) show.stats = restored.patch.show.stats;
    if (snap.bubbles !== undefined && current.show.bubbles === false && restored.patch.show.bubbles !== undefined) show.bubbles = restored.patch.show.bubbles;
    const sameRows = current.barStats.length === expectedRows.length && current.barStats.every((row, i) => row === expectedRows[i]);
    const patch: PartialModePatch = {};
    if (show.footprint !== undefined || show.stats !== undefined || show.bubbles !== undefined) patch.show = show;
    if (snap.liquidations !== undefined && current.liquidations.on === false && restored.patch.liquidations) patch.liquidations = { on: restored.patch.liquidations.on };
    if (sameRows && restored.patch.barStats) patch.barStats = [...restored.patch.barStats];
    if (restored.patch.layer !== undefined && current.layer === 'liquidity') patch.layer = restored.patch.layer;
    if (restored.patch.footprint) {
      const cur = current.footprint as unknown as Record<string, unknown> | undefined;
      const fp: ModeFootprintPatch = {};
      // Compare normalized booleans: readFootprint drops explicit false signal switches.
      if (restored.patch.footprint.candlePoc !== undefined && (cur?.candlePoc === true) === loaded.candleLevels) fp.candlePoc = restored.patch.footprint.candlePoc;
      if (restored.patch.footprint.candleValue !== undefined && (cur?.candleValue === true) === loaded.candleLevels) fp.candleValue = restored.patch.footprint.candleValue;
      if ('numberSize' in restored.patch.footprint) {
        const applied = numberSizeSetting(loaded.numberSize) ?? null;
        const current = numberSizeSetting(readNumberSize(cur?.numberSize)) ?? null;
        if (current === applied) fp.numberSize = restored.patch.footprint.numberSize;
      }
      if (Object.keys(fp).length) patch.footprint = fp;
    }
    if (restored.patch.runs) {
      const cur = current.footprint as unknown as Record<string, unknown> | undefined;
      const runs: ModeRunsPatch = {};
      if (restored.patch.runs.zones !== undefined && (cur?.zones === true) === loaded.zonesPoc) runs.zones = restored.patch.runs.zones;
      if (restored.patch.runs.nakedPoc !== undefined && (cur?.nakedPoc === true) === loaded.zonesPoc) runs.nakedPoc = restored.patch.runs.nakedPoc;
      if (Object.keys(runs).length) patch.runs = runs;
    }
    if (restored.patch.signals) {
      const cur = current.footprint as unknown as Record<string, unknown> | undefined;
      const sig: ModeSignalsPatch = {};
      for (const key of MODE_SIGNAL_KEYS) if (restored.patch.signals[key] !== undefined && (cur?.[key] === true) === loaded.signals) sig[key] = restored.patch.signals[key];
      if (Object.keys(sig).length) patch.signals = sig;
    }
    if (patch.show || patch.liquidations || patch.barStats || patch.footprint || patch.runs || patch.signals || patch.layer !== undefined) {
      const next: Partial<AppState> = {};
      if (patch.show && Object.keys(patch.show).length) next.show = { ...current.show, ...patch.show };
      if (patch.liquidations) next.liquidations = { ...current.liquidations, ...patch.liquidations };
      if (patch.barStats) next.barStats = [...patch.barStats];
      if (patch.layer !== undefined) next.layer = patch.layer;
      if (patch.footprint || patch.runs || patch.signals) {
        const nextFp = { ...(current.footprint as unknown as Record<string, unknown>) };
        if (patch.footprint) {
          if (patch.footprint.candlePoc !== undefined) nextFp.candlePoc = patch.footprint.candlePoc;
          if (patch.footprint.candleValue !== undefined) nextFp.candleValue = patch.footprint.candleValue;
          if ('numberSize' in patch.footprint) {
            if (patch.footprint.numberSize === null || patch.footprint.numberSize === undefined) delete nextFp.numberSize;
            else nextFp.numberSize = patch.footprint.numberSize;
          }
        }
        if (patch.runs) {
          if (patch.runs.zones !== undefined) nextFp.zones = patch.runs.zones;
          if (patch.runs.nakedPoc !== undefined) nextFp.nakedPoc = patch.runs.nakedPoc;
        }
        if (patch.signals) for (const key of MODE_SIGNAL_KEYS) if (patch.signals[key] !== undefined) nextFp[key] = patch.signals[key];
        next.footprint = nextFp as unknown as AppState['footprint'];
      }
      if (Object.keys(next).length) {
        const release = holdBarStatsRowsResize();
        deps.store.set(next);
        queueMicrotask(release);
      }
    }
    if (restored.view && samePlace) { resetFootprintModeLiveFollow(); deps.heat.setModeView(restored.view, restored.follow, restored.liveMargin); }
  }
  return restored.state;
}

/** The Footprint panel's Number size control: inside the mode it edits the mode's own preference; outside it edits the person's setting. */
export function applyFootprintNumberSize(store: Store, value: unknown): boolean {
  const next: ModeNumberSize = value === 'medium' || value === 'large' ? value : 'normal';
  const owner = activeOwners.get(store);
  if (owner?.active()) { owner.setNumberSize(next); return true; }
  const { numberSize: _old, ...rest } = store.state.footprint as unknown as Record<string, unknown>;
  store.set({ footprint: next === 'medium' || next === 'large' ? { ...rest, numberSize: next } : rest } as unknown as Partial<AppState>);
  return false;
}
