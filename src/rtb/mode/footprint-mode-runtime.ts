// RTB: runtime controller for Footprint mode (S8, S14): own localStorage key, our FP phone tab, map chip and panel helpers.
// No CSS is imported here so panels and tests can load this module in Node; the CSS lives in footprint-mode-ui.ts.
import type { Store, AppState } from '../../app/store.ts';
import type { Dock } from '../../app/dock.ts';
import type { HeatPane } from '../../app/panes/heat-pane.ts';
import { TIMEFRAMES } from '../../app/hub.ts';
import { layoutMode, onLayoutMode } from '../../app/device.ts';
import { pageNow } from '../../app/replay/clock.ts';
import { el } from '../../app/dom.ts';
import { t } from '../../app/i18n.ts';
import { ours } from '../ui/ours.ts';
import {
  FOOTPRINT_MODE_KEY, FOOTPRINT_MODE_TAB,
  defaultModeState, enter, heatFactor, leave, modeChangeAction, modeSnapshotOf, modeStateToJson, modeTabAction,
  readModeState, rememberModeRows, restoreAfterBoot, targetView, updateModeSettings, zoomTarget,
  type FootprintModeState, type ModePatch,
} from './footprint-mode.ts';

export interface FootprintModeDeps {
  store: Store;
  dock: Dock;
  heat: HeatPane;
  refreshPanel: () => void;
}

interface Runtime {
  deps: FootprintModeDeps;
  fpBtn: HTMLButtonElement | null;
  chip: HTMLElement | null;
  leaveBtn: HTMLButtonElement | null;
}

let runtime: Runtime | null = null;
let state: FootprintModeState = defaultModeState();
let loaded = false;

const storage = (): Storage | null => {
  try { return typeof window !== 'undefined' ? window.localStorage : null; } catch { return null; }
};
function ensureLoaded(): void {
  if (loaded) return;
  loaded = true;
  try {
    const raw = storage()?.getItem(FOOTPRINT_MODE_KEY);
    state = readModeState(raw ? JSON.parse(raw) as unknown : undefined);
  } catch { state = defaultModeState(); }
}
function saveState(): void {
  try { storage()?.setItem(FOOTPRINT_MODE_KEY, JSON.stringify(modeStateToJson(state))); } catch { /* storage unavailable: kept for this visit */ }
}
function applyPatch(store: Store, patch: ModePatch): void {
  const next: Partial<AppState> = {};
  if (patch.show) next.show = { ...store.state.show, ...patch.show };
  if (patch.barStats) next.barStats = [...patch.barStats];
  if (Object.keys(next).length) store.set(next);
}

const dprOf = (): number => typeof window !== 'undefined' && window.devicePixelRatio > 0 ? window.devicePixelRatio : 1;
const phonePortrait = (): boolean => layoutMode() === 'phone';

function placeInkOnFp(): void {
  const rt = runtime;
  if (!rt || !state.active || !rt.fpBtn) return;
  const on = rt.fpBtn;
  if (on.hidden || !on.offsetParent) return;
  const sideways = layoutMode() === 'phone-landscape';
  const at = `${sideways ? on.offsetTop : on.offsetLeft}px`, len = `${sideways ? on.offsetHeight : on.offsetWidth}px`;
  if (rt.deps.dock.ink.style.getPropertyValue('--ink-at') !== at) rt.deps.dock.ink.style.setProperty('--ink-at', at);
  if (rt.deps.dock.ink.style.getPropertyValue('--ink-len') !== len) rt.deps.dock.ink.style.setProperty('--ink-len', len);
  rt.deps.dock.ink.classList.remove('slide');
}

function showDockActive(): void {
  const rt = runtime;
  if (!rt || !state.active) return;
  if (rt.fpBtn) { rt.fpBtn.classList.add('on'); rt.fpBtn.setAttribute('aria-selected', 'true'); }
  const mapBtn = rt.deps.dock.root.querySelector<HTMLButtonElement>('button[data-tab="map"]');
  mapBtn?.classList.remove('on'); mapBtn?.setAttribute('aria-selected', 'false');
  placeInkOnFp();
}

function updateVisuals(): void {
  const rt = runtime;
  if (!rt) return;
  const { heat, dock } = rt.deps;
  const factor = state.active ? heatFactor(state) : 1;
  if (factor === 1) heat.root.style.removeProperty('--rtb-footprint-heat');
  else heat.root.style.setProperty('--rtb-footprint-heat', String(factor));
  heat.root.classList.toggle('rtb-fp-active', state.active);
  if (rt.chip) rt.chip.hidden = !state.active;
  if (rt.fpBtn) {
    rt.fpBtn.classList.toggle('on', state.active);
    rt.fpBtn.setAttribute('aria-selected', String(state.active));
  }
  const mapBtn = dock.root.querySelector<HTMLButtonElement>('button[data-tab="map"]');
  if (state.active) showDockActive();
  else if (dock.tab === 'map') {
    if (isPhoneLayout() && typeof dock.show === 'function') dock.show('map');
    else { mapBtn?.classList.add('on'); mapBtn?.setAttribute('aria-selected', 'true'); }
  }
}

function refitMode(): void {
  const rt = runtime;
  if (!rt || !state.active) return;
  const { store, heat } = rt.deps;
  const tfMs = TIMEFRAMES[store.state.timeframe] ?? 3_600_000;
  const target = zoomTarget({ plotW: heat.plotW, tfMs, setting: state.candles, phonePortrait: phonePortrait(), dpr: dprOf() });
  const follow = store.state.followLive;
  const next = targetView(heat.view, follow, pageNow(), target.spanMs);
  heat.setModeView(next.view, follow, next.liveMargin);
}

function enterMode(showMap: boolean): void {
  const rt = runtime;
  if (!rt || state.active) return;
  ensureLoaded();
  const { store, heat, dock } = rt.deps;
  const now = pageNow();
  const snapshot = modeSnapshotOf(store.state, heat.view, store.state.followLive, now);
  const tfMs = TIMEFRAMES[store.state.timeframe] ?? 3_600_000;
  const entered = enter(state, snapshot, { plotW: heat.plotW, tfMs, phonePortrait: phonePortrait(), dpr: dprOf() });
  if (!entered.patch || !entered.zoom) return;
  if (showMap && typeof dock.show === 'function' && dock.tab !== 'map') dock.show('map');
  state = entered.state;
  // The snapshot is written before the patch: a reload inside the mode restores it first and stays outside.
  saveState();
  applyPatch(store, entered.patch);
  const view = targetView(snapshot.view, snapshot.follow, now, entered.zoom.spanMs);
  heat.setModeView(view.view, snapshot.follow, view.liveMargin);
  updateVisuals();
  rt.deps.refreshPanel();
}

function leaveMode(options: { showMap?: boolean; restoreView?: boolean } = {}): void {
  const rt = runtime;
  if (!rt || !state.active) return;
  ensureLoaded();
  const { store, heat, dock } = rt.deps;
  const now = pageNow();
  const left = leave(state, now);
  if (!left.patch || !left.view) return;
  applyPatch(store, left.patch);
  if (options.restoreView !== false) heat.setModeView(left.view, left.follow, left.liveMargin);
  state = left.state;
  updateVisuals();
  saveState();
  if (options.showMap && typeof dock.show === 'function' && isPhoneLayout() && dock.tab !== 'map') dock.show('map');
  rt.deps.refreshPanel();
}

const isPhoneLayout = (): boolean => layoutMode() !== 'desktop';

/** What the Footprint panel reads: the current mode state. */
export function getFootprintModeState(): Readonly<FootprintModeState> {
  ensureLoaded();
  return state;
}

/** Whether the mode is active now. */
export function isFootprintModeActive(): boolean {
  ensureLoaded();
  return state.active;
}

/** Enter or leave the mode from the panel's button. */
export function toggleFootprintMode(): void {
  ensureLoaded();
  if (!runtime) return;
  if (state.active) leaveMode({ showMap: isPhoneLayout(), restoreView: true });
  else enterMode(isPhoneLayout());
}

/** Leave the mode (used by the chip and panel helpers). */
export function leaveFootprintMode(): void {
  leaveMode({ showMap: isPhoneLayout(), restoreView: true });
}

/** Change the mode's own settings (heat behind, candles across, statistics under the candles). */
export function setFootprintModeSettings(patch: Partial<Pick<FootprintModeState, 'heatBehind' | 'candles' | 'showStats'>>): void {
  ensureLoaded();
  const before = state;
  state = updateModeSettings(state, patch);
  saveState();
  const rt = runtime;
  if (!rt) return;
  if (state.active) {
    if (patch.heatBehind !== undefined) updateVisuals();
    if (patch.candles !== undefined && state.candles !== before.candles) refitMode();
    if (patch.showStats !== undefined && state.showStats !== before.showStats) {
      applyPatch(rt.deps.store, { show: { footprint: true, stats: state.showStats }, ...(state.showStats ? { barStats: [...state.rows] } : {}) });
    }
  }
}

/** Install the runtime, the phone FP tab, the map chip and the hooks. Called once by main.ts after the map and dock exist. */
export function attachFootprintMode(deps: FootprintModeDeps): void {
  if (runtime) return;
  ensureLoaded();
  const { dock, heat, store } = deps;

  // Our FP tab: a button of our own in the phone's dock right after Map, never an upstream DockTab and never saved.
  const fpBtn = el('button', { type: 'button', class: 'dock-tab rtb-fp-tab', role: 'tab', tip: t('The map zoomed for readable footprint candles, with the statistics under the chart.') });
  fpBtn.dataset.tab = FOOTPRINT_MODE_TAB;
  fpBtn.setAttribute('aria-selected', 'false');
  fpBtn.insertAdjacentHTML('afterbegin', '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="3.4" height="14" rx=".6" fill="currentColor" fill-opacity=".35"/><path d="M9.5 7h10M9.5 11h7M9.5 15h11M9.5 19h5" stroke-width="2"/></svg>');
  fpBtn.append(el('span', { textContent: ours('FP') }));
  const mapButton = dock.root.querySelector<HTMLButtonElement>('button[data-tab="map"]');
  if (mapButton) mapButton.after(fpBtn); else dock.root.prepend(fpBtn);

  // The chip at the top of the map while the mode is active: one press leaves.
  const chip = el('div', { class: 'rtb-fp-chip', role: 'status', hidden: true });
  const leaveBtn = el('button', {
    type: 'button', class: 'rtb-fp-chip-leave', textContent: ours(t('Leave')),
    tip: t('Zoom stays free in the mode. Leaving restores the zoom, the heatmap, the Footprint switch and the Bar stats rows you had.'),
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

  // Any other dock tab change leaves the mode; outer map changes while active keep the ink under FP.
  const originalOnChange = dock.onChange;
  dock.onChange = tab => {
    originalOnChange(tab);
    if (!state.active) return;
    if (tab !== 'map') leaveMode({ showMap: false, restoreView: true });
    else showDockActive();
  };

  // User row picks inside the mode update only the mode's remembered rows; timeframe refits; a coin change leaves.
  store.subscribe((current, changed) => {
    if (!runtime) return;
    if (changed.has('barStats') && state.active) {
      const next = rememberModeRows(state, current.barStats);
      if (next !== state) { state = next; saveState(); }
    }
    if (changed.has('timeframe') && modeChangeAction('timeframe', state.active) === 'refit') refitMode();
    if (changed.has('marketId') && modeChangeAction('market', state.active) === 'leave') leaveMode({ showMap: false, restoreView: false });
    if (state.active) showDockActive();
  });

  // Recentring or reframing while active keeps the readable footprint zoom.
  const originalFit = heat.fit.bind(heat);
  heat.fit = () => { originalFit(); if (state.active) refitMode(); };

  onLayoutMode(() => updateVisuals());
  if (typeof ResizeObserver === 'function') new ResizeObserver(() => { if (state.active) requestAnimationFrame(() => placeInkOnFp()); }).observe(dock.root);

  // A reload inside the mode restores the snapshot first and stays outside.
  if (state.active && state.snapshot) {
    const restored = restoreAfterBoot(state, pageNow());
    if (restored.patch && restored.view) {
      applyPatch(store, restored.patch);
      heat.setModeView(restored.view, restored.follow, restored.liveMargin);
    }
    state = restored.state;
    saveState();
  }
  updateVisuals();
}

