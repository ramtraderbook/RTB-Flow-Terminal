// RTB: runtime controller for Footprint mode (S8, S14): own localStorage key with an owning page, our FP phone tab, map chip and panel helpers.
// No CSS is imported here so panels and tests can load this module in Node; the CSS lives in footprint-mode-ui.ts.
import type { Store, AppState } from '../../app/store.ts';
import type { Dock } from '../../app/dock.ts';
import type { HeatPane } from '../../app/panes/heat-pane.ts';
import { LayoutActions } from '../../app/layouts/actions.ts';
import { TIMEFRAMES } from '../../app/hub.ts';
import { layoutMode, onLayoutMode } from '../../app/device.ts';
import { pageNow } from '../../app/replay/clock.ts';
import { currentCoin } from '../../app/coin.ts';
import { el } from '../../app/dom.ts';
import { t } from '../../app/i18n.ts';
import { ours } from '../ui/ours.ts';
import {
  FOOTPRINT_MODE_KEY, FOOTPRINT_MODE_TAB, MIN_MODE_PLOT_W, MODE_HEARTBEAT_MS, MODE_OWNER_STALE_MS,
  defaultModeState, enter, fitPriceRange, heatFactor, leave, modeChangeAction, modeSnapshotOf, modeStateToJson, modeTabAction,
  readModeState, rememberModeRows, restoreAfterBoot, sameSnapshotPlace, targetView, updateModeSettings, zoomTarget,
  type BoundsView, type CandleFit, type FootprintModeState, type HeatBehind, type ModePlace, type ModeSnapshot,
} from './footprint-mode.ts';

export interface FootprintModeDeps {
  store: Store;
  dock: Dock;
  heat: HeatPane;
  refreshPanel: () => void;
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
  setSettings(patch: Partial<Pick<FootprintModeState, 'heatBehind' | 'candles' | 'showStats'>>): void;
  destroy(): void;
}

interface Runtime {
  deps: FootprintModeDeps;
  fpBtn: HTMLButtonElement | null;
  chip: HTMLElement | null;
  leaveBtn: HTMLButtonElement | null;
}

interface PartialModePatch { show?: Partial<{ footprint: boolean; stats: boolean }>; barStats?: string[] }
interface SettingsPatch { heatBehind?: HeatBehind; candles?: CandleFit; showStats?: boolean; rows?: string[] }
interface LayoutSetKeys { footprint: boolean; stats: boolean; barStats: boolean }

const PAGE_KEY = 'hlm-footprint-mode-page';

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

function readSettingsFromRaw(raw: Record<string, unknown> | null): Pick<FootprintModeState, 'heatBehind' | 'candles' | 'showStats' | 'rows'> {
  const s = readModeState(raw ?? undefined);
  return { heatBehind: s.heatBehind, candles: s.candles, showStats: s.showStats, rows: [...s.rows] };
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
  return { footprint, stats, barStats };
}

function layoutKeysOfPreset(def: unknown): LayoutSetKeys {
  const overlays = isObject(def) && isObject(def.overlays) ? def.overlays : null;
  const footprint = !!overlays && typeof overlays.footprint === 'boolean';
  // Every preset names the Bar stats pane switch (`bars` in STRIP_PANES) and never the rows.
  return { footprint, stats: true, barStats: false };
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
  let destroyed = false;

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
    state = { ...state, heatBehind: s.heatBehind, candles: s.candles, showStats: s.showStats, rows: s.rows };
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
    };
    state = { ...state, ...next };
    const out: Record<string, unknown> = {
      heatBehind: next.heatBehind, candles: next.candles, showStats: next.showStats, rows: [...next.rows],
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

  function applyPatch(patch: PartialModePatch): void {
    const next: Partial<AppState> = {};
    if (patch.show && Object.keys(patch.show).length) next.show = { ...store.state.show, ...patch.show };
    if (patch.barStats) next.barStats = [...patch.barStats];
    if (Object.keys(next).length) store.set(next);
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
    if (!runtime || !state.active || !isPhoneLayout() || !runtime.fpBtn) return;
    placeInk(runtime.fpBtn);
    if (runtime.fpBtn.classList.contains('on')) inkOnFp = true;
  }
  function restoreInkToDockTab(): void {
    if (!runtime || !isPhoneLayout()) return;
    const active = dock.tab;
    const button = dock.root.querySelector<HTMLButtonElement>(`button[data-tab="${active}"]`);
    placeInk(button);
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
    if (!runtime || !state.active || !isPhoneLayout()) return;
    markTabs(true);
    inkOnFp = true;
    if (placeInkNow) placeInkOnFp();
  }

  function updateVisuals(placeInkNow = true): void {
    const rt = runtime;
    if (!rt) return;
    const factor = state.active ? heatFactor(state) : 1;
    if (factor === 1) heat.root.style.removeProperty('--rtb-footprint-heat');
    else heat.root.style.setProperty('--rtb-footprint-heat', String(factor));
    heat.root.classList.toggle('rtb-fp-active', state.active);
    // Our phone stylesheet keys the Bar stats pane under the map on these markers, written only while the mode is active.
    if (typeof document !== 'undefined' && document.documentElement) {
      if (state.active) document.documentElement.dataset.rtbFp = 'on';
      else delete document.documentElement.dataset.rtbFp;
      if (state.active && state.showStats) document.documentElement.dataset.rtbFpStats = 'on';
      else delete document.documentElement.dataset.rtbFpStats;
    }
    if (rt.chip) rt.chip.hidden = !state.active || layoutMode() !== 'desktop';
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
    return fitPriceRange({
      candles: s.candles, tfMs: currentTfMs(), view, plotH: plotHeight(),
      ...(s.footprint ? { grouping: s.footprint.grouping } : {}),
    });
  }
  /** The time view with its price span fitted to the candles of that window when the chart's own candles are held. */
  function fittedView(view: BoundsView): BoundsView {
    const fit = ownCandlesReady() ? priceFitFor(view) : null;
    return fit ? { ...view, p0: fit.p0, p1: fit.p1 } : { ...view };
  }

  function refitMode(): void {
    if (!state.active) return;
    if (!plotReady()) { pendingFit = true; schedulePendingFit(); return; }
    pendingFit = false;
    const tfMs = currentTfMs();
    const target = zoomTarget({ plotW: heat.plotW, tfMs, setting: state.candles, phonePortrait: layoutMode() === 'phone', dpr: dprOf() });
    const follow = store.state.followLive;
    const next = targetView(heat.view, follow, pageNow(), target.spanMs);
    heat.setModeView(fittedView(next.view), follow, next.liveMargin);
    viewApplied = true;
    modeLiveMargin = next.liveMargin;
    // One shot when the chart's own candles for this timeframe arrive; a borrowed series never fits the price.
    priceFitPending = store.state.seriesInstrument === store.state.marketId && !ownCandlesReady();
  }

  /** The late one-shot price fit: the first own candles of the current timeframe that arrive after a time-only entry or refit. */
  function tryLatePriceFit(): void {
    if (!state.active || !viewApplied || !priceFitPending) return;
    const s = store.state;
    if (s.seriesInstrument !== s.marketId) { priceFitPending = false; return; }
    if (!ownCandlesReady()) return;
    priceFitPending = false;
    const fit = priceFitFor(heat.view);
    if (!fit) return;
    heat.setModeView({ t0: heat.view.t0, t1: heat.view.t1, p0: fit.p0, p1: fit.p1 }, s.followLive, modeLiveMargin);
  }

  function schedulePendingFit(): void {
    if (pendingRaf || !pendingFit) return;
    if (typeof requestAnimationFrame === 'function') {
      pendingRaf = requestAnimationFrame(() => {
        pendingRaf = 0;
        tryPendingFit();
        if (pendingFit && state.active && !destroyed) schedulePendingFit();
      });
    }
  }
  function tryPendingFit(): void {
    if (!pendingFit || !state.active) return;
    if (!plotReady()) return;
    pendingFit = false;
    refitMode();
  }

  function enterMode(showMap: boolean): void {
    if (!runtime || state.active) return;
    syncSettingsFromStorage();
    const now = pageNow();
    const snapshot = modeSnapshotOf(store.state, heat.view, store.state.followLive, now, { coin: currentCoin().coin, marketId: store.state.marketId });
    const ready = plotReady();
    const entered = enter(state, snapshot, {
      plotW: ready ? heat.plotW : MIN_MODE_PLOT_W,
      tfMs: currentTfMs(),
      phonePortrait: layoutMode() === 'phone',
      dpr: dprOf(),
    });
    if (!entered.patch || !entered.zoom) return;
    if (showMap && typeof dock.show === 'function' && dock.tab !== 'map') dock.show('map');
    state = entered.state;
    // The snapshot is written before the patch: a reload inside the mode restores it first and stays outside.
    persist();
    applyPatch(entered.patch);
    if (ready) {
      const view = targetView(snapshot.view, snapshot.follow, now, entered.zoom.spanMs);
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
    const showPatch: Partial<{ footprint: boolean; stats: boolean }> = {};
    if (!drop.footprint && !options.keepFootprintOff) showPatch.footprint = left.patch.show.footprint;
    if (!drop.stats) showPatch.stats = options.keepStats ? true : left.patch.show.stats;
    const patch: PartialModePatch = {};
    if (showPatch.footprint !== undefined || showPatch.stats !== undefined) patch.show = showPatch;
    if (!drop.barStats && left.patch.barStats) patch.barStats = [...left.patch.barStats];
    // State goes inactive before the store patch so no subscriber sees the old active session.
    state = left.state;
    const restoreView = options.restoreView !== false && viewApplied;
    viewApplied = false;
    pendingFit = false;
    priceFitPending = false;
    modeLiveMargin = 0;
    if (pendingRaf && typeof cancelAnimationFrame === 'function') { cancelAnimationFrame(pendingRaf); pendingRaf = 0; }
    stopHeartbeat();
    applyPatch(patch);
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

  function setSettings(patch: Partial<Pick<FootprintModeState, 'heatBehind' | 'candles' | 'showStats'>>): void {
    const before = state;
    state = updateModeSettings(state, patch);
    const settingsPatch: SettingsPatch = {};
    if (patch.heatBehind !== undefined) settingsPatch.heatBehind = state.heatBehind;
    if (patch.candles !== undefined) settingsPatch.candles = state.candles;
    if (patch.showStats !== undefined) settingsPatch.showStats = state.showStats;
    persist(settingsPatch);
    const rt = runtime;
    if (!rt) return;
    if (state.active) {
      if (patch.heatBehind !== undefined) updateVisuals(false);
      if (patch.candles !== undefined && state.candles !== before.candles) refitMode();
      if (patch.showStats !== undefined && state.showStats !== before.showStats) {
        applyPatch({ show: { footprint: true, stats: state.showStats }, ...(state.showStats ? { barStats: [...state.rows] } : {}) });
        updateVisuals(false);
      }
    }
  }

  function toggle(): void {
    if (state.active) leaveMode({ showMap: isPhoneLayout(), restoreView: true });
    else enterMode(isPhoneLayout());
  }

  // Build our DOM before hooks and visuals.
  const fpBtn = el('button', { type: 'button', class: 'dock-tab rtb-fp-tab', role: 'tab', tip: t('The map fitted to readable footprint candles on both axes, with the statistics under the chart.') });
  fpBtn.dataset.tab = FOOTPRINT_MODE_TAB;
  fpBtn.setAttribute('aria-selected', 'false');
  fpBtn.insertAdjacentHTML('afterbegin', '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="3.4" height="14" rx=".6" fill="currentColor" fill-opacity=".35"/><path d="M9.5 7h10M9.5 11h7M9.5 15h11M9.5 19h5" stroke-width="2"/></svg>');
  fpBtn.append(el('span', { textContent: ours('FP') }));
  const mapButton = dock.root.querySelector<HTMLButtonElement>('button[data-tab="map"]');
  if (mapButton) mapButton.after(fpBtn); else dock.root.prepend(fpBtn);

  const chip = el('div', { class: 'rtb-fp-chip', role: 'status', hidden: true });
  const leaveBtn = el('button', {
    type: 'button', class: 'rtb-fp-chip-leave', textContent: ours(t('Leave')),
    tip: t('Zoom stays free in the mode. Leaving restores the zoom and price axis, the heatmap, the Footprint switch and the Bar stats rows you had.'),
  });
  chip.append(
    el('span', { class: 'rtb-fp-chip-name', textContent: ours(t('Footprint mode')) }),
    el('span', { class: 'rtb-fp-chip-sep', ariaHidden: 'true', textContent: '·' }),
    leaveBtn,
  );
  heat.root.append(chip);

  runtime = { deps, fpBtn, chip, leaveBtn };

  fpBtn.addEventListener('click', event => {
    event.preventDefault();
    event.stopPropagation();
    const action = modeTabAction(FOOTPRINT_MODE_TAB, state.active);
    if (action.leave) leaveMode({ showMap: action.showMap, restoreView: true });
    else if (action.enter) enterMode(action.showMap);
  });
  leaveBtn.addEventListener('click', () => leaveMode({ showMap: isPhoneLayout(), restoreView: true }));

  // Tapping Map while FP is active leaves the mode before the Map button's own handler runs (the dock tab is already Map).
  dock.root.addEventListener('click', event => {
    if (!state.active) return;
    const target = event.target instanceof Element ? event.target.closest<HTMLElement>('button[data-tab]') : null;
    const tab = target?.dataset.tab ?? '';
    const action = modeTabAction(tab, true);
    if (action.leave && tab === 'map') leaveMode({ showMap: false, restoreView: true });
  }, true);

  // Any other dock tab change leaves the mode; a Map change while active keeps the ink under FP.
  const originalOnChange = dock.onChange;
  dock.onChange = tab => {
    originalOnChange(tab);
    if (!state.active) return;
    if (tab !== 'map') leaveMode({ showMap: false, restoreView: true, keepStats: tab === 'stats' });
    else showDockActive();
  };

  // The dock marks its own tabs and ink from several places (sync on layout, show/select, its own ResizeObserver and layout listener).
  // Wrap the methods so our single-active-tab mark and FP ink are placed after the dock's own, never before.
  const originalShow = dock.show.bind(dock);
  dock.show = tab => {
    originalShow(tab);
    if (!state.active || !isPhoneLayout()) return;
    if (dock.tab !== 'map') leaveMode({ showMap: false, restoreView: true, keepStats: tab === 'stats' });
    else showDockActive();
  };
  const originalSelect = dock.select.bind(dock);
  dock.select = tab => {
    originalSelect(tab);
    if (!state.active || !isPhoneLayout()) return;
    leaveMode({ showMap: false, restoreView: true, keepStats: tab === 'stats' });
  };
  const originalSync = typeof dock.sync === 'function' ? dock.sync.bind(dock) : null;
  if (originalSync) {
    dock.sync = show => {
      originalSync(show);
      if (!state.active || !isPhoneLayout()) return;
      if (dock.tab !== 'map') leaveMode({ showMap: false, restoreView: true });
      else showDockActive();
    };
  }

  // A recentring or reframing while active keeps the readable footprint zoom; it does nothing once the mode is left or not applied.
  const originalFit = heat.fit.bind(heat);
  heat.fit = () => {
    originalFit();
    if (state.active && viewApplied && !pendingFit) refitMode();
  };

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
    if (state.active) {
      if (changed.has('show') && !current.show.footprint) {
        leaveMode({ showMap: false, restoreView: true, keepFootprintOff: true });
        return;
      }
      if (changed.has('barStats')) {
        const next = rememberModeRows(state, current.barStats);
        if (next !== state) { state = next; persist({ rows: state.rows }); }
      }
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
    }
  });

  const offLayoutMode = onLayoutMode(() => { updateVisuals(); if (pendingFit) tryPendingFit(); });

  let plotObserver: ResizeObserver | null = null;
  let dockObserver: ResizeObserver | null = null;
  if (typeof ResizeObserver === 'function') {
    plotObserver = new ResizeObserver(() => { if (pendingFit) tryPendingFit(); });
    plotObserver.observe(heat.root);
    dockObserver = new ResizeObserver(() => { if (state.active && isPhoneLayout()) placeInkOnFp(); });
    dockObserver.observe(dock.root);
  }

  const onStorage = (event: StorageEvent): void => {
    if (event.key !== null && event.key !== FOOTPRINT_MODE_KEY) return;
    const before = { heatBehind: state.heatBehind, candles: state.candles, showStats: state.showStats };
    const rowsBefore = state.rows.join('\u0000');
    syncSettingsFromStorage();
    if (!runtime || destroyed) return;
    if (state.rows.join('\u0000') !== rowsBefore) { /* rows applied by the next enter or panel redraw */ }
    if (state.active && state.heatBehind !== before.heatBehind) updateVisuals(false);
    if (state.active && state.candles !== before.candles) refitMode();
    if (state.active && state.showStats !== before.showStats) updateVisuals(false);
  };
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') window.addEventListener('storage', onStorage);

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

/** Change the mode's own settings (heat behind, candles across, statistics under the candles). */
export function setFootprintModeSettings(patch: Partial<Pick<FootprintModeState, 'heatBehind' | 'candles' | 'showStats'>>): void {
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
    const show: Partial<{ footprint: boolean; stats: boolean }> = {};
    if (current.show.footprint === expectedFootprint) show.footprint = restored.patch.show.footprint;
    if (current.show.stats === expectedStats) show.stats = restored.patch.show.stats;
    const sameRows = current.barStats.length === expectedRows.length && current.barStats.every((row, i) => row === expectedRows[i]);
    const patch: PartialModePatch = {};
    if (show.footprint !== undefined || show.stats !== undefined) patch.show = show;
    if (sameRows && restored.patch.barStats) patch.barStats = [...restored.patch.barStats];
    if (patch.show || patch.barStats) {
      const next: Partial<AppState> = {};
      if (patch.show && Object.keys(patch.show).length) next.show = { ...current.show, ...patch.show };
      if (patch.barStats) next.barStats = [...patch.barStats];
      if (Object.keys(next).length) deps.store.set(next);
    }
    if (restored.view && samePlace) deps.heat.setModeView(restored.view, restored.follow, restored.liveMargin);
  }
  return restored.state;
}
