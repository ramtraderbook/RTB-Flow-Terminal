import test from 'node:test';
import assert from 'node:assert/strict';
import { startDevice } from '../src/app/device.ts';
import type { Store } from '../src/app/store.ts';
import type { Dock } from '../src/app/dock.ts';
import type { HeatPane } from '../src/app/panes/heat-pane.ts';
import {
  defaultModeState, enter, modeSnapshotOf, modeStateToJson, readModeState,
  type FootprintModeState, type ModeSnapshot,
} from '../src/rtb/mode/footprint-mode.ts';
import {
  attachFootprintMode, getFootprintModeState, restoreModeAfterBoot, setFootprintModeSettings, toggleFootprintMode,
} from '../src/rtb/mode/footprint-mode-runtime.ts';

interface FakeView { t0: number; t1: number; p0: number; p1: number }
interface FakeState { show: { footprint: boolean; stats: boolean; [key: string]: unknown }; barStats: string[]; timeframe: string; followLive: boolean; marketId: string }
type ModeListener = (state: FakeState, changed: Set<string>) => void;

class FakeClassList {
  constructor(private readonly el: FakeElement) {}
  #set(): Set<string> { return new Set(this.el.className.split(/\s+/).filter(Boolean)); }
  add(...names: string[]): void { const s = this.#set(); for (const n of names) s.add(n); this.el.className = [...s].join(' '); }
  remove(...names: string[]): void { const s = this.#set(); for (const n of names) s.delete(n); this.el.className = [...s].join(' '); }
  contains(name: string): boolean { return this.#set().has(name); }
  toggle(name: string, on?: boolean): boolean { const want = on ?? !this.contains(name); if (want) this.add(name); else this.remove(name); return want; }
}

class FakeStyle {
  #values = new Map<string, string>();
  setProperty(name: string, value: string): void { this.#values.set(name, value); }
  removeProperty(name: string): void { this.#values.delete(name); }
  getPropertyValue(name: string): string { return this.#values.get(name) ?? ''; }
}

class FakeText {
  constructor(public textContent: string) {}
}

class FakeElement {
  children: (FakeElement | FakeText)[] = [];
  parent: FakeElement | null = null;
  dataset: Record<string, string> = {};
  style = new FakeStyle();
  attrs = new Map<string, string>();
  className = '';
  hidden = false;
  textContent = '';
  type = '';
  offsetParent: unknown = null;
  readonly classList = new FakeClassList(this);
  #listeners = new Map<string, Set<(event: unknown) => void>>();
  readonly tagName: string;
  constructor(tagName: string) { this.tagName = tagName.toUpperCase(); }
  setAttribute(name: string, value: string): void { this.attrs.set(name, String(value)); if (name === 'class') this.className = String(value); }
  getAttribute(name: string): string | null { return name === 'class' ? this.className || null : this.attrs.get(name) ?? null; }
  removeAttribute(name: string): void { this.attrs.delete(name); }
  append(...nodes: (FakeElement | FakeText | string)[]): void {
    for (const node of nodes) {
      const child = typeof node === 'string' ? new FakeText(node) : node;
      if (child instanceof FakeElement) { child.parent = this; }
      this.children.push(child);
    }
  }
  after(node: FakeElement): void {
    if (!this.parent) return;
    const i = this.parent.children.indexOf(this);
    if (i < 0) return;
    node.parent = this.parent;
    this.parent.children.splice(i + 1, 0, node);
  }
  insertAdjacentHTML(): void { /* the SVG is not parsed in this fake */ }
  addEventListener(type: string, fn: (event: unknown) => void): void {
    let set = this.#listeners.get(type);
    if (!set) this.#listeners.set(type, set = new Set());
    set.add(fn);
  }
  removeEventListener(type: string, fn: (event: unknown) => void): void { this.#listeners.get(type)?.delete(fn); }
  all(): FakeElement[] {
    const out: FakeElement[] = [];
    const walk = (el: FakeElement): void => {
      for (const child of el.children) if (child instanceof FakeElement) { out.push(child); walk(child); }
    };
    walk(this);
    return out;
  }
  querySelector(selector: string): FakeElement | null {
    const match = /^button\[data-tab="([^"]+)"\]$/.exec(selector.trim());
    if (!match) return null;
    return this.all().find(el => el.tagName === 'BUTTON' && el.dataset.tab === match[1]) ?? null;
  }
}

class FakeStore {
  readonly state: FakeState;
  #listeners = new Set<ModeListener>();
  constructor(state: FakeState) { this.state = state; }
  subscribe(listener: ModeListener): () => void { this.#listeners.add(listener); return () => { this.#listeners.delete(listener); }; }
  set(patch: Record<string, unknown>): void {
    const changed = new Set<string>();
    for (const [key, value] of Object.entries(patch)) {
      if (value === undefined) continue;
      if (key === 'show') this.state.show = { ...this.state.show, ...(value as Record<string, unknown>) };
      else (this.state as unknown as Record<string, unknown>)[key] = value;
      changed.add(key);
    }
    for (const listener of [...this.#listeners]) listener(this.state, changed);
  }
}

class FakeHeat {
  root = new FakeElement('section');
  plotW = 412;
  view: FakeView = { t0: 1_700_000_000_000, t1: 1_700_003_600_000, p0: 100, p1: 120 };
  modeCalls: { view: FakeView; follow: boolean; liveMargin: number }[] = [];
  fit(): void { /* no-op */ }
  setModeView(view: FakeView, follow: boolean, liveMargin: number): void {
    this.modeCalls.push({ view: { ...view }, follow, liveMargin });
    this.view = { ...view };
  }
}

class FakeDock {
  root = new FakeElement('nav');
  ink = new FakeElement('i');
  readonly mapBtn = new FakeElement('button');
  tab = 'map';
  onChange: (tab: string) => void = () => {};
  constructor() { this.mapBtn.dataset.tab = 'map'; this.root.append(this.mapBtn, this.ink); }
  show(tab: string): void { this.#apply(tab); }
  select(tab: string): void { this.#apply(tab); }
  #apply(tab: string): void {
    const changed = tab !== this.tab;
    this.tab = tab;
    this.mapBtn.classList.toggle('on', tab === 'map');
    this.mapBtn.setAttribute('aria-selected', String(tab === 'map'));
    if (changed) this.onChange(tab);
  }
}

function installFakes(): { html: FakeElement; restore: () => void } {
  const html = new FakeElement('html');
  const storage = new Map<string, string>();
  const fakeDocument = {
    documentElement: html,
    createElement: (tag: string) => new FakeElement(tag),
    addEventListener() { /* none */ },
    removeEventListener() { /* none */ },
    querySelector: () => null,
  };
  const fakeWindow = {
    innerWidth: 390, innerHeight: 844,
    localStorage: {
      getItem: (key: string) => storage.has(key) ? storage.get(key)! : null,
      setItem: (key: string, value: string) => { storage.set(key, String(value)); },
      removeItem: (key: string) => { storage.delete(key); },
    },
    addEventListener() { /* none */ },
    removeEventListener() { /* none */ },
    setTimeout, clearTimeout,
  };
  const fakeScreen = { orientation: { type: 'portrait-primary', addEventListener() { /* none */ }, removeEventListener() { /* none */ } } };
  const fakeMatchMedia = () => ({ matches: false, addEventListener() { /* none */ }, removeEventListener() { /* none */ } });
  const names = ['window', 'document', 'matchMedia', 'screen', 'innerWidth', 'innerHeight'] as const;
  const saved = names.map(name => Object.getOwnPropertyDescriptor(globalThis, name));
  const put = (name: string, value: unknown): void => { Object.defineProperty(globalThis, name, { value, configurable: true, writable: true }); };
  put('window', fakeWindow); put('document', fakeDocument); put('matchMedia', fakeMatchMedia); put('screen', fakeScreen);
  put('innerWidth', 390); put('innerHeight', 844);
  return {
    html,
    restore: () => {
      names.forEach((name, i) => {
        const d = saved[i];
        if (d) Object.defineProperty(globalThis, name, d);
        else delete (globalThis as unknown as Record<string, unknown>)[name];
      });
    },
  };
}

const fakeStore = (patch: Partial<FakeState> = {}): FakeStore => new FakeStore({
  show: { footprint: false, stats: false }, barStats: ['vol'], timeframe: '1h', followLive: false, marketId: 'binance:BTCUSDT:perp',
  ...patch,
  ...(patch.show ? { show: { ...{ footprint: false, stats: false }, ...patch.show } } : {}),
});

const VIEW = { t0: 1_700_000_000_000, t1: 1_700_003_600_000, p0: 100, p1: 120 };
const PLACE = { coin: 'BTC', marketId: 'binance:BTCUSDT:perp' };
const AT = 1_700_000_000_000;

const loadedSnapshot = (snapshot: ModeSnapshot): FootprintModeState => {
  const entered = enter(defaultModeState(), snapshot, { plotW: 412, tfMs: 300_000, phonePortrait: true, dpr: 2 });
  return readModeState(JSON.parse(JSON.stringify(modeStateToJson(entered.state))) as unknown);
};

test('phone FP entering writes mode markers and leaving removes them; statistics marker follows the setting', () => {
  const { html, restore } = installFakes();
  try {
    startDevice();
    const store = fakeStore();
    const heat = new FakeHeat();
    const dock = new FakeDock();
    let panels = 0;
    attachFootprintMode({
      store: store as unknown as Store,
      dock: dock as unknown as Dock,
      heat: heat as unknown as HeatPane,
      refreshPanel: () => { panels++; },
    });

    assert.equal(getFootprintModeState().active, false);
    assert.equal(html.dataset.rtbFp, undefined);
    assert.equal(html.dataset.rtbFpStats, undefined);

    toggleFootprintMode();
    assert.equal(getFootprintModeState().active, true);
    assert.equal(html.dataset.rtbFp, 'on');
    assert.equal(html.dataset.rtbFpStats, 'on');
    assert.equal(store.state.show.footprint, true);
    assert.equal(store.state.show.stats, true);
    assert.deepEqual(store.state.barStats, ['delta', 'cvd', 'vol']);
    assert.equal(heat.modeCalls.length, 1);
    assert.equal(dock.tab, 'map');
    assert.equal(panels, 1);

    toggleFootprintMode();
    assert.equal(getFootprintModeState().active, false);
    assert.equal('rtbFp' in html.dataset, false);
    assert.equal('rtbFpStats' in html.dataset, false);
    assert.equal(store.state.show.footprint, false);
    assert.equal(store.state.show.stats, false);
    assert.deepEqual(store.state.barStats, ['vol']);
    assert.equal(heat.modeCalls.length, 2);
    assert.equal(panels, 2);

    setFootprintModeSettings({ showStats: false });
    toggleFootprintMode();
    assert.equal(getFootprintModeState().active, true);
    assert.equal(html.dataset.rtbFp, 'on');
    assert.equal('rtbFpStats' in html.dataset, false, 'with statistics off the stats marker is absent');
    assert.equal(store.state.show.stats, false);
    toggleFootprintMode();
    assert.equal('rtbFp' in html.dataset, false);

    // Back on: tapping the Stats tab in the mode leaves it, keeps statistics on and does not lit Map.
    setFootprintModeSettings({ showStats: true });
    toggleFootprintMode();
    assert.equal(getFootprintModeState().active, true);
    assert.equal(html.dataset.rtbFpStats, 'on');
    dock.select('stats');
    assert.equal(getFootprintModeState().active, false);
    assert.equal(dock.tab, 'stats');
    assert.equal(store.state.show.stats, true, 'the Stats tab tapped stays on outside the mode');
    assert.equal(store.state.show.footprint, false, 'the snapshot footprint switch is restored');
    assert.deepEqual(store.state.barStats, ['vol'], 'the outside Bar stats rows are restored');
    assert.equal('rtbFp' in html.dataset, false);
    assert.equal('rtbFpStats' in html.dataset, false);
    assert.equal(dock.mapBtn.classList.contains('on'), false, 'Map is not left lit while Stats is open');
  } finally { restore(); }
});

test('boot restore applies the stored view only on the same coin and market, restoring switches and ending outside the mode', () => {
  const snapshot = modeSnapshotOf(
    { show: { footprint: false, stats: true }, barStats: ['vol'] }, VIEW, true, AT, PLACE,
  );
  const loaded = loadedSnapshot(snapshot);
  const now = AT + 3_600_000;

  const sameStore = fakeStore({ show: { footprint: true, stats: true }, barStats: ['delta', 'cvd', 'vol'], followLive: true }), sameHeat = new FakeHeat();
  const same = restoreModeAfterBoot({ store: sameStore as unknown as Store, heat: sameHeat as unknown as HeatPane }, loaded, now, PLACE);
  assert.equal(same.active, false);
  assert.equal(same.snapshot, null);
  assert.equal(sameStore.state.show.footprint, false);
  assert.equal(sameStore.state.show.stats, true);
  assert.deepEqual(sameStore.state.barStats, ['vol']);
  assert.equal(sameHeat.modeCalls.length, 1, 'same coin and market applies the stored view');
  assert.deepEqual(sameHeat.modeCalls[0]!.view, { t0: VIEW.t0 + 3_600_000, t1: VIEW.t1 + 3_600_000, p0: VIEW.p0, p1: VIEW.p1 });

  for (const place of [{ coin: 'ETH', marketId: PLACE.marketId }, { coin: PLACE.coin, marketId: 'binance:ETHUSDT:perp' }]) {
    const store = fakeStore({ show: { footprint: true, stats: true }, barStats: ['delta', 'cvd', 'vol'], followLive: true }), heat = new FakeHeat();
    const state = restoreModeAfterBoot({ store: store as unknown as Store, heat: heat as unknown as HeatPane }, loaded, now, place);
    assert.equal(state.active, false);
    assert.equal(state.snapshot, null);
    assert.equal(store.state.show.footprint, false);
    assert.equal(store.state.show.stats, true);
    assert.deepEqual(store.state.barStats, ['vol']);
    assert.equal(heat.modeCalls.length, 0, 'another coin or market never applies the stored view');
  }
});
