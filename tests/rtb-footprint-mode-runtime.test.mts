import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { startDevice, layoutMode } from '../src/app/device.ts';
import type { Store, AppState } from '../src/app/store.ts';
import { Store as RealStore, initialState, readSettings } from '../src/app/store.ts';
import { DEFAULT_TAB, DOCK_TABS as REAL_DOCK_TABS, keepOldTab, moreFor, tabsFor, type Dock } from '../src/app/dock.ts';
import { backedKey, collectItems, readBackup, backupFile } from '../src/app/backup.ts';
import { liveShare } from '../src/app/liq-split.ts';
import type { HeatPane } from '../src/app/panes/heat-pane.ts';
import { LayoutActions } from '../src/app/layouts/actions.ts';
import { PRESETS } from '../src/app/layouts/presets.ts';
import { useClocks } from '../src/app/replay/clock.ts';
import {
  AUTO_WIDTH_MARGIN_PX, defaultModeState, enter, modeSnapshotOf, modeStateToJson, readModeState,
  MIN_MODE_PLOT_W, MODE_HEARTBEAT_MS, MODE_OWNER_STALE_MS, targetView, updateModeSettings, zoomTarget, type FootprintModeState, type ModeSnapshot,
} from '../src/rtb/mode/footprint-mode.ts';
import { numberSlotWidth } from '../src/app/footprint/number-size.ts';
import { SIGNAL_END_PIECE_PX } from '../src/app/footprint/signal-settings.ts';
import { footprintModeHeat, footprintModeLiveFollow, resetFootprintModeLiveFollow, setFootprintModeHeat } from '../src/rtb/mode/footprint-mode-lod.ts';
import { modeHeatStrength } from '../src/rtb/mode/footprint-mode-heat.ts';
import { paletteOf } from '../src/app/theme.ts';
import {
  applyFootprintNumberSize, attachFootprintMode, getFootprintModeState, restoreModeAfterBoot, setFootprintModeSettings, toggleFootprintMode,
  createFootprintModeRuntime, type FootprintModeEnv,
} from '../src/rtb/mode/footprint-mode-runtime.ts';

interface FakeView { t0: number; t1: number; p0: number; p1: number }
interface FakeState {
  show: { footprint: boolean; stats: boolean; [key: string]: unknown };
  liquidations: { on: boolean; near?: boolean };
  barStats: string[];
  timeframe: string;
  followLive: boolean;
  marketId: string;
  [key: string]: unknown;
}
type ModeListener = (state: FakeState, changed: Set<string>) => void;

let layoutReads = 0;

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
  writes = 0;
  setProperty(name: string, value: string): void { this.writes++; this.#values.set(name, value); }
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
  clientHeight = 0;
  width = 0;
  height = 0;
  textContent = '';
  type = '';
  readonly classList = new FakeClassList(this);
  #listeners = new Map<string, Set<(event: unknown) => void>>();
  readonly tagName: string;
  constructor(tagName: string) { this.tagName = tagName.toUpperCase(); }
  get parentElement(): FakeElement | null { return this.parent; }
  get isConnected(): boolean { let cur: FakeElement | null = this; while (cur) { if (cur.tagName === 'HTML') return true; cur = cur.parent; } return false; }
  getBoundingClientRect(): { left: number; top: number; right: number; bottom: number; width: number; height: number } {
    const h = this.height || this.offsetHeight || this.clientHeight;
    return { left: 0, top: 0, right: this.width, bottom: h, width: this.width, height: h };
  }
  get offsetParent(): FakeElement | null { layoutReads++; return this.hidden ? null : this.parent; }
  get offsetLeft(): number { layoutReads++; return this.parent ? this.parent.indexOfChild(this) * 40 : 0; }
  get offsetTop(): number { layoutReads++; return this.parent ? this.parent.indexOfChild(this) * 40 : 0; }
  get offsetWidth(): number { layoutReads++; return 40; }
  get offsetHeight(): number { layoutReads++; return 40; }
  indexOfChild(child: FakeElement): number { return this.children.filter(c => c instanceof FakeElement).indexOf(child); }
  setAttribute(name: string, value: string): void { this.attrs.set(name, String(value)); if (name === 'class') this.className = String(value); }
  getAttribute(name: string): string | null { return name === 'class' ? this.className || null : this.attrs.get(name) ?? null; }
  removeAttribute(name: string): void { this.attrs.delete(name); }
  append(...nodes: (FakeElement | FakeText | string)[]): void {
    for (const node of nodes) {
      const child = typeof node === 'string' ? new FakeText(node) : node;
      if (child instanceof FakeElement) child.parent = this;
      this.children.push(child);
    }
  }
  prepend(node: FakeElement): void {
    node.parent = this; this.children.unshift(node);
  }
  after(node: FakeElement): void {
    if (!this.parent) return;
    const i = this.parent.children.indexOf(this);
    if (i < 0) return;
    if (node.parent) node.remove();
    node.parent = this.parent;
    this.parent.children.splice(i + 1, 0, node);
  }
  before(node: FakeElement): void {
    if (!this.parent) return;
    const i = this.parent.children.indexOf(this);
    if (i < 0) return;
    if (node.parent) node.remove();
    node.parent = this.parent;
    this.parent.children.splice(i, 0, node);
  }
  remove(): void {
    if (!this.parent) return;
    const i = this.parent.children.indexOf(this);
    if (i >= 0) this.parent.children.splice(i, 1);
    this.parent = null;
    const doc = (globalThis as unknown as { document?: { activeElement?: FakeElement | null } }).document;
    if (doc && doc.activeElement === this) doc.activeElement = null;
  }
  focus(): void {
    const doc = (globalThis as unknown as { document?: { activeElement?: FakeElement | null } }).document;
    if (doc) doc.activeElement = this;
    for (const fn of [...(this.#listeners.get('focus') ?? [])]) fn({});
  }
  blur(): void {
    const doc = (globalThis as unknown as { document?: { activeElement?: FakeElement | null } }).document;
    if (doc && doc.activeElement === this) doc.activeElement = null;
    for (const fn of [...(this.#listeners.get('blur') ?? [])]) fn({});
  }
  insertAdjacentHTML(): void { /* the SVG is not parsed in this fake */ }
  addEventListener(type: string, fn: (event: unknown) => void): void {
    let set = this.#listeners.get(type);
    if (!set) this.#listeners.set(type, set = new Set());
    set.add(fn);
  }
  removeEventListener(type: string, fn: (event: unknown) => void): void { this.#listeners.get(type)?.delete(fn); }
  click(): void {
    const event = { target: this, preventDefault() {}, stopPropagation() {} };
    for (const fn of [...(this.#listeners.get('click') ?? [])]) fn(event);
  }
  dispatch(type: string, event: unknown = {}): void {
    for (const fn of [...(this.#listeners.get(type) ?? [])]) fn(event);
  }
  all(): FakeElement[] {
    const out: FakeElement[] = [];
    const walk = (el: FakeElement): void => {
      for (const child of el.children) if (child instanceof FakeElement) { out.push(child); walk(child); }
    };
    walk(this);
    return out;
  }
  querySelector(selector: string): FakeElement | null {
    const s = selector.trim();
    const match = /^button\[data-tab="([^"]+)"\]$/.exec(s);
    if (match) return this.all().find(el => el.tagName === 'BUTTON' && el.dataset.tab === match[1]) ?? null;
    const cls = /^\.([\w-]+)$/.exec(s);
    if (cls) return this.all().find(el => el.classList.contains(cls[1]!)) ?? null;
    return null;
  }
  matchesSelector(selector: string): boolean {
    const match = /^button\[data-tab(?:="([^"]+)")?\]$/.exec(selector.trim());
    if (!match || this.tagName !== 'BUTTON' || !this.dataset.tab) return false;
    return match[1] === undefined || this.dataset.tab === match[1];
  }
  closest(selector: string): FakeElement | null {
    let cur: FakeElement | null = this;
    while (cur) { if (cur.matchesSelector(selector)) return cur; cur = cur.parent; }
    return null;
  }
  querySelectorAll(selector: string): FakeElement[] {
    return this.all().filter(el => el.matchesSelector(selector));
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
  tools = new FakeElement('div');
  layout = new FakeElement('button');
  heatCanvas = new FakeElement('canvas');
  dustCanvas = new FakeElement('canvas');
  gl = { canvas: this.heatCanvas };
  plotW = 412;
  plotH = 540;
  view: FakeView = { t0: 1_700_000_000_000, t1: 1_700_003_600_000, p0: 100, p1: 120 };
  modeCalls: { view: FakeView; follow: boolean; liveMargin: number }[] = [];
  fitCalls = 0;
  invalidates = 0;
  constructor() {
    this.tools.className = 'map-tools';
    this.layout.className = 'map-layout';
    this.heatCanvas.className = 'heat';
    this.dustCanvas.className = 'dust';
    this.tools.append(this.layout);
    this.root.append(this.tools, this.heatCanvas, this.dustCanvas);
  }
  invalidate(): void { this.invalidates++; }
  fit(): void { this.fitCalls++; }
  setModeView(view: FakeView, follow: boolean, liveMargin: number): void {
    this.modeCalls.push({ view: { ...view }, follow, liveMargin });
    this.view = { ...view };
  }
}

const DOCK_TABS = ['map', 'liq', 'flow', 'book', 'depth', 'oi', 'delta', 'ls', 'stats', 'script', 'candle'];
class FakeDock {
  root = new FakeElement('nav');
  ink = new FakeElement('i');
  tab = 'map';
  savedTab: string | null = null;
  onChange: (tab: string) => void = () => {};
  #buttons = new Map<string, FakeElement>();
  constructor() {
    for (const tab of DOCK_TABS) {
      const button = new FakeElement('button');
      button.dataset.tab = tab;
      button.setAttribute('role', 'tab');
      this.root.append(button);
      this.#buttons.set(tab, button);
    }
    this.root.append(this.ink);
    this.#moveInk();
  }
  button(tab: string): FakeElement | null { return this.#buttons.get(tab) ?? null; }
  show(tab: string): void { this.#apply(tab); }
  select(tab: string): void { this.savedTab = tab; this.#apply(tab); }
  setTabAvailable(tab: string, available: boolean): void {
    const b = this.#buttons.get(tab); if (b) b.hidden = !available;
  }
  #apply(tab: string): void {
    const changed = tab !== this.tab;
    this.tab = tab;
    for (const [id, button] of this.#buttons) {
      const on = id === tab;
      button.classList.toggle('on', on);
      button.setAttribute('aria-selected', String(on));
    }
    this.#moveInk();
    if (changed) this.onChange(tab);
  }
  #moveInk(): void {
    const button = this.#buttons.get(this.tab);
    if (!button || button.hidden || !button.offsetParent) return;
    const sideways = layoutMode() === 'phone-landscape';
    this.ink.style.setProperty('--ink-at', `${sideways ? button.offsetTop : button.offsetLeft}px`);
    this.ink.style.setProperty('--ink-len', `${sideways ? button.offsetHeight : button.offsetWidth}px`);
  }
}

interface FakeStorage extends Storage {
  data: Map<string, string>;
}
function makeStorage(): FakeStorage {
  const data = new Map<string, string>();
  return {
    data,
    get length() { return data.size; },
    clear() { data.clear(); },
    getItem(key: string) { return data.has(key) ? data.get(key)! : null; },
    key(index: number) { return [...data.keys()][index] ?? null; },
    removeItem(key: string) { data.delete(key); },
    setItem(key: string, value: string) { data.set(key, String(value)); },
  };
}

class FakeResizeObserver {
  static instances: FakeResizeObserver[] = [];
  elements: FakeElement[] = [];
  constructor(private readonly cb: () => void) { FakeResizeObserver.instances.push(this); }
  observe(el: FakeElement): void { this.elements.push(el); }
  disconnect(): void { this.elements = []; }
  trigger(): void { if (this.elements.length) this.cb(); }
}
function triggerResize(target?: FakeElement): void {
  for (const observer of [...FakeResizeObserver.instances]) {
    if (observer.elements.length && (!target || observer.elements.includes(target))) observer.trigger();
  }
}
class FakeMutationObserver {
  static instances: FakeMutationObserver[] = [];
  elements: FakeElement[] = [];
  constructor(private readonly cb: () => void) { FakeMutationObserver.instances.push(this); }
  observe(el: FakeElement): void { this.elements.push(el); }
  disconnect(): void { this.elements = []; }
  trigger(): void { this.cb(); }
}
function triggerMutation(target: FakeElement): void {
  for (const observer of [...FakeMutationObserver.instances]) if (observer.elements.includes(target)) observer.trigger();
}
let rafQueue = new Map<number, () => void>();
let rafSeq = 0;
function flushRaf(): void {
  for (let guard = 0; guard < 20 && rafQueue.size; guard++) {
    const q = [...rafQueue.entries()];
    rafQueue = new Map();
    for (const [, fn] of q) fn();
  }
}

function installFakes(options: { width?: number; height?: number; dpr?: number; coarse?: boolean } = {}): {
  html: FakeElement; storage: FakeStorage; session: FakeStorage; restore: () => void; width: number; height: number; intervals: Map<number, { fn: () => void; ms: number }>;
} {
  layoutReads = 0;
  const width = options.width ?? 390, height = options.height ?? 844, dpr = options.dpr ?? 2, coarse = options.coarse ?? false;
  const html = new FakeElement('html');
  const body = new FakeElement('body');
  html.append(body);
  const storage = makeStorage(), session = makeStorage();
  const fakeDocument = {
    documentElement: html, body, activeElement: null as FakeElement | null,
    createElement: (tag: string) => new FakeElement(tag),
    addEventListener() { /* none */ }, removeEventListener() { /* none */ },
    querySelector(selector: string): FakeElement | null {
      const parts = selector.trim().split(/\s+/), last = parts[parts.length - 1]!, match = (el: FakeElement, part: string): boolean => part.startsWith('.') ? el.classList.contains(part.slice(1)) : el.tagName.toLowerCase() === part.toLowerCase();
      for (const el of body.all()) {
        if (!match(el, last!)) continue;
        let cur = el.parent, idx = parts.length - 2;
        while (idx >= 0 && cur) { if (match(cur, parts[idx]!)) idx--; cur = cur.parent; }
        if (idx < 0) return el;
      }
      return null;
    },
  };
  const intervals = new Map<number, { fn: () => void; ms: number }>(); let intervalSeq = 0;
  const fakeWindow = {
    innerWidth: width, innerHeight: height, devicePixelRatio: dpr,
    localStorage: storage, sessionStorage: session,
    addEventListener() { /* none */ }, removeEventListener() { /* none */ },
    setTimeout: (fn: () => void, ms?: number) => { const t = setTimeout(fn, ms ?? 0); t.unref?.(); return t as unknown as number; },
    clearTimeout: (id: number) => clearTimeout(id),
    setInterval: (fn: () => void, ms?: number) => { const id = ++intervalSeq; intervals.set(id, { fn, ms: ms ?? 0 }); return id; },
    clearInterval: (id: number) => { intervals.delete(id); },
  };
  const fakeScreen = { orientation: { type: width > height ? 'landscape-primary' : 'portrait-primary', addEventListener() { /* none */ }, removeEventListener() { /* none */ } } };
  const fakeMatchMedia = () => ({ matches: coarse, addEventListener() { /* none */ }, removeEventListener() { /* none */ } });
  FakeResizeObserver.instances = []; FakeMutationObserver.instances = [];
  rafQueue = new Map(); rafSeq = 0;
  const names = ['window', 'document', 'matchMedia', 'screen', 'innerWidth', 'innerHeight', 'ResizeObserver', 'MutationObserver', 'requestAnimationFrame', 'cancelAnimationFrame', 'Element'] as const;
  const saved = names.map(name => Object.getOwnPropertyDescriptor(globalThis, name));
  const put = (name: string, value: unknown): void => { Object.defineProperty(globalThis, name, { value, configurable: true, writable: true }); };
  put('window', fakeWindow); put('document', fakeDocument); put('matchMedia', fakeMatchMedia); put('screen', fakeScreen);
  put('innerWidth', width); put('innerHeight', height);
  put('ResizeObserver', FakeResizeObserver); put('MutationObserver', FakeMutationObserver);
  put('requestAnimationFrame', (fn: (t: number) => void) => { const id = ++rafSeq; rafQueue.set(id, () => fn(0)); return id; });
  put('cancelAnimationFrame', (id: number) => { rafQueue.delete(id); });
  put('Element', FakeElement);
  startDevice();
  return {
    html, storage, session, width, height, intervals,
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
  show: { footprint: false, stats: false, bubbles: true }, barStats: ['vol'], timeframe: '1h', followLive: false, marketId: 'binance:BTCUSDT:perp',
  layer: 'liquidity', theme: 'daylight', footprint: {}, liquidations: { on: true },
  ...patch,
  ...(patch.show ? { show: { ...{ footprint: false, stats: false, bubbles: true }, ...patch.show } } : {}),
});


const VIEW = { t0: 1_700_000_000_000, t1: 1_700_003_600_000, p0: 100, p1: 120 };
const PLACE = { coin: 'BTC', marketId: 'binance:BTCUSDT:perp' };
const AT = 1_700_000_000_000;

interface SetupOptions {
  width?: number; height?: number; dense?: boolean; initial?: Partial<FakeState>;
  storage?: FakeStorage; session?: FakeStorage; now?: () => number; pageId?: string; keepFakes?: ReturnType<typeof installFakes>;
  compactDom?: boolean;
}
function setup(options: SetupOptions = {}): {
  fakes: ReturnType<typeof installFakes>; store: FakeStore; heat: FakeHeat; dock: FakeDock;
  controller: ReturnType<typeof createFootprintModeRuntime>; panels: () => number;
} {
  const fakes = options.keepFakes ?? installFakes({
    ...(options.width !== undefined ? { width: options.width } : {}),
    ...(options.height !== undefined ? { height: options.height } : {}),
    ...(options.dense ? { coarse: true } : {}),
  });
  const store = fakeStore(options.initial);
  const heat = new FakeHeat();
  const dock = new FakeDock();
  if (options.compactDom) {
    heat.tools.remove();
    const toolbar = new FakeElement('div'); toolbar.className = 'toolbar';
    const bar = new FakeElement('div'); bar.className = 'tb-bar';
    const spacer = new FakeElement('div'); spacer.className = 'spacer';
    bar.append(spacer); toolbar.append(bar); (globalThis.document as unknown as { body: FakeElement }).body.append(toolbar);
  }
  let panels = 0;
  const env: FootprintModeEnv = {
    storage: options.storage ?? fakes.storage,
    session: options.session ?? fakes.session,
    now: options.now ?? (() => AT),
    pageId: options.pageId ?? 'page-A',
  };
  const controller = createFootprintModeRuntime({
    store: store as unknown as Store, dock: dock as unknown as Dock, heat: heat as unknown as HeatPane,
    refreshPanel: () => { panels++; },
  }, env);
  return { fakes, store, heat, dock, controller, panels: () => panels };
}

const loadedSnapshot = (snapshot: ModeSnapshot): FootprintModeState => {
  const entered = enter(defaultModeState(), snapshot, { plotW: 412, tfMs: 300_000, phonePortrait: true, dpr: 2 });
  return readModeState(JSON.parse(JSON.stringify(modeStateToJson(entered.state))) as unknown);
};

test('phone FP entering writes mode markers and leaving removes them; statistics marker follows the setting', () => {
  const { html, restore } = installFakes();
  try {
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
    assert.equal(html.dataset.rtbFpSizes, undefined, 'sizes marker absent until Flow history shows');
    store.set({ show: { ...store.state.show, sizes: true } });
    assert.equal(html.dataset.rtbFpSizes, 'on', 'sizes marker present when Flow history also shows');
    store.set({ show: { ...store.state.show, sizes: false } });
    assert.equal(html.dataset.rtbFpSizes, undefined);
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
    assert.equal(dock.button('map')!.classList.contains('on'), false, 'Map is not left lit while Stats is open');
  } finally { restore(); }
});

test('entering from a covering phone tab waits for the map\'s first real width, never framing from 1 px', () => {
  const env = setup();
  try {
    const { fakes, store, heat, dock, controller } = env;
    dock.select('flow');
    heat.plotW = 1;
    controller.toggle();
    assert.equal(controller.active(), true, 'entering switches to Map');
    assert.equal(dock.tab, 'map');
    assert.equal(store.state.show.footprint, true);
    assert.equal(heat.modeCalls.length, 0, 'no zoom target was computed from the hidden 1 px map');
    assert.ok(MIN_MODE_PLOT_W >= 120, 'the minimum plot width is one readable footprint candle');

    heat.plotW = 308;
    triggerResize(heat.root);
    flushRaf();
    assert.equal(heat.modeCalls.length, 1, 'the zoom applies once the map has a real width');
    const tf = 3_600_000;
    const expectedSpan = heat.modeCalls[0]!.view.t1 - heat.modeCalls[0]!.view.t0;
    assert.ok(expectedSpan > tf && expectedSpan < 2 * tf, 'Auto fits readable Medium numbers at 308 px');
    assert.ok(308 / (expectedSpan / tf) >= numberSlotWidth('medium') - 1e-6, 'slot is safely above the Medium readable width');

    // Later layout triggers do not re-apply a first fit a second time.
    triggerResize(heat.root);
    flushRaf();
    assert.equal(heat.modeCalls.length, 1);
    assert.equal(fakes.html.dataset.rtbFp, 'on');
  } finally { env.fakes.restore(); }
});

test('U: entering turns Trades and chart liquidations off; in-mode switches stay on leaving, restore untouched values, and are off again next entry', () => {
  for (const [bubbles, liquidations] of [[true, true], [false, true], [true, false]] as const) {
    const env = setup({ width: 1400, height: 900, initial: { show: { footprint: false, stats: false, bubbles }, liquidations: { on: liquidations } } });
    try {
      const { store, controller } = env;
      assert.equal(store.state.show.bubbles, bubbles);
      assert.equal(store.state.liquidations.on, liquidations);
      controller.toggle();
      assert.equal(controller.active(), true);
      assert.equal(store.state.show.bubbles, false, 'Trades off in mode');
      assert.equal(store.state.liquidations.on, false, 'chart liquidations off in mode');
      assert.equal(controller.state().snapshot?.bubbles, bubbles);
      assert.equal(controller.state().snapshot?.liquidations, liquidations);
      assert.equal(store.state.show.footprint, true);
      assert.equal(store.state.layer, 'liquidity');
      // The person switches Trades on inside the mode: stays on there, map state (and lamps) follow it.
      store.set({ show: { ...store.state.show, bubbles: true } });
      assert.equal(controller.active(), true, 'in-mode switch does not leave');
      assert.equal(store.state.show.bubbles, true, 'Trades switch stays on for the stay');
      assert.equal(store.state.liquidations.on, false, 'other switch remains off');
      controller.leave();
      assert.equal(store.state.show.bubbles, true, 'touched switch keeps the in-mode choice on leaving');
      assert.equal(store.state.liquidations.on, liquidations, 'untouched switch restored to what the person had');
      // Entering again turns both off again (in-mode choice is not remembered for the next entry).
      controller.toggle();
      assert.equal(store.state.show.bubbles, false);
      assert.equal(store.state.liquidations.on, false);
      controller.leave();
      assert.equal(store.state.show.bubbles, true, 'the second stay restores the value it started with');
      assert.equal(store.state.liquidations.on, liquidations);
    } finally { env.fakes.restore(); }
  }
  // In-mode Liquidations switch: stays on for the stay, overrides the snapshot on leaving, and is off again next entry.
  const liqEnv = setup({ width: 1400, height: 900, initial: { show: { footprint: false, stats: false, bubbles: true }, liquidations: { on: false } } });
  try {
    const { store, controller } = liqEnv;
    controller.toggle();
    assert.equal(store.state.show.bubbles, false);
    assert.equal(store.state.liquidations.on, false);
    store.set({ liquidations: { ...store.state.liquidations, on: true } });
    assert.equal(controller.active(), true, 'in-mode Liquidations switch does not leave');
    assert.equal(store.state.liquidations.on, true, 'Liquidations switch stays on for the stay');
    assert.equal(store.state.show.bubbles, false, 'untouched Trades stays off');
    controller.leave();
    assert.equal(store.state.liquidations.on, true, 'touched Liquidations switch keeps the in-mode choice on leaving');
    assert.equal(store.state.show.bubbles, true, 'untouched Trades restored');
    controller.toggle();
    assert.equal(store.state.liquidations.on, false, 'entering switches Liquidations off again, not remembered');
    assert.equal(store.state.show.bubbles, false);
    controller.leave();
    assert.equal(store.state.liquidations.on, true, 'second stay restores the value it started with');
    assert.equal(store.state.show.bubbles, true);
  } finally { liqEnv.fakes.restore(); }
  // Turning one on then off again inside the mode leaves it at the mode-applied value, so leaving restores the snapshot.
  const env = setup({ width: 1400, height: 900, initial: { show: { footprint: false, stats: false, bubbles: true }, liquidations: { on: true } } });
  try {
    const { store, controller } = env;
    controller.toggle();
    store.set({ show: { ...store.state.show, bubbles: true } });
    store.set({ show: { ...store.state.show, bubbles: false } });
    controller.leave();
    assert.equal(store.state.show.bubbles, true, 'back at the mode value: snapshot restored');
    assert.equal(store.state.liquidations.on, true);
  } finally { env.fakes.restore(); }
});

test('U: every exit route restores Trades and chart liquidations: FP tool, panel, phone tab, footprint-off and saved layout explicit values', async () => {
  // Desktop FP corner tool.
  const desktop = setup({ width: 1400, height: 900 });
  try {
    const { heat, store, controller } = desktop;
    const tool = heat.root.all().find(el => el.classList.contains('rtb-fp-tool'))!;
    tool.click();
    assert.equal(controller.active(), true);
    assert.equal(store.state.show.bubbles, false);
    assert.equal(store.state.liquidations.on, false);
    tool.click();
    assert.equal(controller.active(), false);
    assert.equal(store.state.show.bubbles, true, 'FP tool leave restores Trades');
    assert.equal(store.state.liquidations.on, true, 'FP tool leave restores chart liquidations');
  } finally { desktop.fakes.restore(); }
  // Panel route (controller toggle is the panel button's action).
  const panel = setup({ width: 1400, height: 900 });
  try {
    panel.controller.toggle();
    assert.equal(panel.store.state.show.bubbles, false);
    panel.controller.toggle();
    assert.equal(panel.store.state.show.bubbles, true);
    assert.equal(panel.store.state.liquidations.on, true);
  } finally { panel.fakes.restore(); }
  // Phone FP tab click.
  const phone = setup({ width: 390, height: 844 });
  try {
    const { dock, store, controller } = phone;
    const tab = dock.root.all().find(el => el.dataset.tab === 'fp')!;
    assert.ok(tab, 'FP tab exists');
    tab.click();
    assert.equal(controller.active(), true);
    assert.equal(store.state.show.bubbles, false);
    assert.equal(store.state.liquidations.on, false);
    tab.click();
    assert.equal(controller.active(), false);
    assert.equal(store.state.show.bubbles, true, 'FP tab leave restores Trades');
    assert.equal(store.state.liquidations.on, true, 'FP tab leave restores chart liquidations');
  } finally { phone.fakes.restore(); }
  // Switching footprint off inside the mode.
  const off = setup({ width: 1400, height: 900 });
  try {
    off.controller.toggle();
    off.store.set({ show: { ...off.store.state.show, footprint: false } });
    assert.equal(off.controller.active(), false);
    assert.equal(off.store.state.show.bubbles, true);
    assert.equal(off.store.state.liquidations.on, true);
  } finally { off.fakes.restore(); }
  // Saved layout: its explicit values win over the snapshot.
  const fakes = installFakes({ width: 1400, height: 900 });
  try {
    const store = new RealStore(initialState(false, false));
    store.set({ show: { ...store.state.show, footprint: false, stats: false, bubbles: false }, liquidations: { ...store.state.liquidations, on: false }, barStats: ['vol'] });
    await Promise.resolve();
    const heat = new FakeHeat(), dock = new FakeDock();
    const controller = createFootprintModeRuntime({ store, dock: dock as unknown as Dock, heat: heat as unknown as HeatPane, refreshPanel: () => {} }, { storage: fakes.storage, session: fakes.session, now: () => AT, pageId: 'layout-U' });
    controller.toggle();
    assert.equal(store.state.show.bubbles, false);
    assert.equal(store.state.liquidations.on, false);
    const actions = new LayoutActions(store, {
      arrangement: () => ({ order: ['heat', 'bars'], heights: {}, sideW: 420, flowW: 300 }), apply: () => {},
      defaults: () => ({ order: ['heat', 'bars'], heights: {}, sideW: 420, flowW: 300 }), swapSides: () => {}, env: () => ({ width: 1400, height: 900 }),
    });
    const layoutSettings = readSettings({ show: { footprint: false, stats: true, bubbles: true }, liquidations: { ...store.state.liquidations, on: true }, barStats: ['oi', 'vol'] });
    actions.applySaved({ name: 'U layout', savedAt: AT, settings: layoutSettings, panes: { order: ['heat', 'bars'], heights: {}, sideW: 420, flowW: 300 } });
    await Promise.resolve(); await Promise.resolve();
    assert.equal(controller.active(), false);
    assert.equal(store.state.show.bubbles, true, 'layout explicit Trades on stands');
    assert.equal(store.state.liquidations.on, true, 'layout explicit liquidations on stands');
    controller.destroy();
  } finally { fakes.restore(); }
});

test('U: reload inside the mode and boot restore give the switches back (and keep a boot-time edit); coin change restores switches too', () => {
  const snapshot = modeSnapshotOf({ show: { footprint: true, stats: true, bubbles: true }, liquidations: { on: true }, barStats: ['vol'] }, VIEW, false, AT, PLACE);
  const entered = enter(defaultModeState(), snapshot, { plotW: 412, tfMs: 300_000, phonePortrait: false, dpr: 1 });
  const loaded = readModeState(JSON.parse(JSON.stringify(modeStateToJson(entered.state))));
  assert.equal(loaded.active, true);
  const store = fakeStore({ show: { footprint: true, stats: true, bubbles: false }, liquidations: { on: false }, barStats: ['delta', 'cvd', 'vol'] });
  const heat = new FakeHeat();
  const restored = restoreModeAfterBoot({ store: store as unknown as Store, heat: heat as unknown as HeatPane }, loaded, AT + 1000, PLACE);
  assert.equal(restored.active, false);
  assert.equal(store.state.show.bubbles, true, 'boot restore gives Trades back from the snapshot');
  assert.equal(store.state.liquidations.on, true, 'boot restore gives chart liquidations back from the snapshot');
  // Coin change: switches restore, stored view does not apply to another coin.
  const ethStore = fakeStore({ show: { footprint: true, stats: true, bubbles: false }, liquidations: { on: false }, barStats: ['delta', 'cvd', 'vol'] });
  const ethHeat = new FakeHeat();
  restoreModeAfterBoot({ store: ethStore as unknown as Store, heat: ethHeat as unknown as HeatPane }, loaded, AT + 1000, { coin: 'ETH', marketId: PLACE.marketId });
  assert.equal(ethStore.state.show.bubbles, true);
  assert.equal(ethStore.state.liquidations.on, true);
  assert.equal(ethHeat.modeCalls.length, 0, 'coin change does not apply the old view');
  // A switch the person already turned on before boot restore stands.
  const edited = fakeStore({ show: { footprint: true, stats: true, bubbles: true }, liquidations: { on: false }, barStats: ['delta', 'cvd', 'vol'] });
  restoreModeAfterBoot({ store: edited as unknown as Store, heat: new FakeHeat() as unknown as HeatPane }, loaded, AT + 1000, PLACE);
  assert.equal(edited.state.show.bubbles, true, 'boot-time Trades edit kept');
  assert.equal(edited.state.liquidations.on, true, 'other switch restored');
  // Older stored snapshot without these fields leaves the switches as they are.
  const raw = JSON.parse(JSON.stringify(modeStateToJson(entered.state))) as Record<string, unknown>;
  const snapRaw = raw.snapshot as Record<string, unknown>;
  delete snapRaw.bubbles; delete snapRaw.liquidations;
  const oldLoaded = readModeState(raw);
  const oldStore = fakeStore({ show: { footprint: true, stats: true, bubbles: false }, liquidations: { on: true }, barStats: ['delta', 'cvd', 'vol'] });
  restoreModeAfterBoot({ store: oldStore as unknown as Store, heat: new FakeHeat() as unknown as HeatPane }, oldLoaded, AT + 1000, PLACE);
  assert.equal(oldStore.state.show.bubbles, false, 'old snapshot does not invent a Trades value');
  assert.equal(oldStore.state.liquidations.on, true, 'old snapshot does not invent a liquidations value');
});

test('leaving through Flow, Liq, Book or Stats hands the dock ink back, unmarks FP and keeps Stats coherent', () => {
  for (const tab of ['flow', 'liq', 'book', 'stats'] as const) {
    const env = setup();
    try {
      const { store, dock, controller } = env;
      controller.toggle();
      assert.equal(controller.active(), true);
      assert.equal(dock.button('map')!.classList.contains('on'), false);
      const fp = dock.root.querySelector('button[data-tab="fp"]')!;
      assert.ok(fp, 'FP tab exists');
      assert.equal(fp.classList.contains('on'), true, 'FP tab marked active');

      dock.select(tab);
      assert.equal(controller.active(), false, `leaving through ${tab} leaves the mode`);
      assert.equal(dock.tab, tab);
      assert.equal(dock.savedTab, tab, `the tapped saved tab stays ${tab}`);
      assert.equal(fp.classList.contains('on'), false, 'FP button is not marked active');
      assert.equal(dock.ink.style.getPropertyValue('--ink-at'), `${dock.button(tab)!.offsetLeft}px`, `ink is on ${tab}, not FP`);
      assert.equal(dock.ink.style.getPropertyValue('--ink-len'), `${dock.button(tab)!.offsetWidth}px`);
      assert.equal(store.state.show.footprint, false);
      assert.deepEqual(store.state.barStats, ['vol'], 'outside rows are restored');
      if (tab === 'stats') {
        assert.equal(store.state.show.stats, true, 'tapping Stats leaves statistics on');
        assert.equal(dock.button('stats')!.hidden, false, 'Stats tab stays available under the finger');
      } else {
        assert.equal(store.state.show.stats, false);
      }
    } finally { env.fakes.restore(); }
  }
});

test('leaving by the chip or panel hands ink back to the active dock tab and restores the map button', () => {
  const env = setup();
  try {
    const { store, dock, controller } = env;
    controller.toggle();
    assert.equal(controller.active(), true);
    controller.leave();
    assert.equal(controller.active(), false);
    assert.equal(dock.tab, 'map');
    assert.equal(dock.button('map')!.classList.contains('on'), true);
    assert.equal(dock.ink.style.getPropertyValue('--ink-at'), `${dock.button('map')!.offsetLeft}px`);
    assert.equal(store.state.show.footprint, false);
  } finally { env.fakes.restore(); }
});

test('stored active session belongs to its page: another live page does not consume it, own reload and stale leftovers restore, settings stay shared', () => {
  const fakes = installFakes();
  try {
    let now = AT;
    const clock = () => now;
    const a = setup({ keepFakes: fakes, storage: fakes.storage, session: fakes.session, pageId: 'page-A', now: clock });
    a.controller.toggle();
    assert.equal(a.controller.active(), true);
    const rawAfterEnter = JSON.parse(fakes.storage.getItem('hlm-footprint-mode-v1')!) as Record<string, unknown>;
    assert.equal(rawAfterEnter.active, true);
    assert.equal(rawAfterEnter.owner, 'page-A');
    assert.equal(typeof rawAfterEnter.beat, 'number');

    // Page B opens while A is alive and recent: B loads settings only, never clears or restores A's snapshot.
    const b = setup({ keepFakes: fakes, storage: fakes.storage, session: fakes.session, pageId: 'page-B', now: clock, initial: { show: { footprint: false, stats: false }, barStats: ['oi'] } });
    assert.equal(b.controller.active(), false, 'B ignores another live page\'s active state');
    const rawForB = JSON.parse(fakes.storage.getItem('hlm-footprint-mode-v1')!) as Record<string, unknown>;
    assert.equal(rawForB.active, true);
    assert.equal(rawForB.owner, 'page-A');
    assert.ok(rawForB.snapshot, 'A snapshot is untouched');
    // B changes a shared setting: A's active session/snapshot stays intact, B's setting is shared.
    b.controller.setSettings({ heatBehind: 'medium' });
    const rawAfterB = JSON.parse(fakes.storage.getItem('hlm-footprint-mode-v1')!) as Record<string, unknown>;
    assert.equal(rawAfterB.heatBehind, 'medium');
    assert.equal(rawAfterB.active, true);
    assert.equal(rawAfterB.owner, 'page-A');
    assert.ok(rawAfterB.snapshot, 'snapshot still held after B settings change');

    // A reloads (same page id): its own stored active session restores the snapshot and clears active.
    const a2 = setup({ keepFakes: fakes, storage: fakes.storage, session: fakes.session, pageId: 'page-A', now: clock, initial: { show: { footprint: true, stats: true }, barStats: ['delta', 'cvd', 'vol'], followLive: false } });
    assert.equal(a2.controller.active(), false, 'a reload starts outside');
    assert.equal(a2.store.state.show.footprint, false);
    assert.deepEqual(a2.store.state.barStats, ['vol'], 'outside rows from A snapshot restored');
    const rawReloaded = JSON.parse(fakes.storage.getItem('hlm-footprint-mode-v1')!) as Record<string, unknown>;
    assert.equal(rawReloaded.active, false, 'own reload consumed its snapshot');

    // A crashed page's leftover (owner differs, heartbeat stale) is taken and restores; while fresh it is ignored.
    a2.controller.toggle();
    assert.equal(a2.controller.active(), true);
    const staleNow = now + MODE_OWNER_STALE_MS + 1;
    now = staleNow - 2;
    const liveC = setup({ keepFakes: fakes, storage: fakes.storage, session: fakes.session, pageId: 'page-C', now: clock, initial: { show: { footprint: false, stats: false }, barStats: ['oi'] } });
    assert.equal(liveC.controller.active(), false, 'fresh owner is not taken');
    now = staleNow;
    const crashedC = setup({ keepFakes: fakes, storage: fakes.storage, session: fakes.session, pageId: 'page-C', now: clock, initial: { show: { footprint: true, stats: true }, barStats: ['delta', 'cvd', 'vol'] } });
    assert.equal(crashedC.controller.active(), false, 'stale owner is restored outside the mode');
    assert.equal(crashedC.store.state.show.footprint, false);
    assert.deepEqual(crashedC.store.state.barStats, ['vol'], 'crashed snapshot rows restored');
    const rawCrashed = JSON.parse(fakes.storage.getItem('hlm-footprint-mode-v1')!) as Record<string, unknown>;
    assert.equal(rawCrashed.active, false, 'crashed leftover is consumed');
  } finally { fakes.restore(); }
});

test('a layout applied inside the mode leaves it without restoring keys the layout set and does not remember its rows', async () => {
  const fakes = installFakes({ width: 1400, height: 900 });
  try {
    const store = new RealStore(initialState(false, false));
    store.set({ show: { ...store.state.show, footprint: false, stats: false }, barStats: ['vol'] });
    await Promise.resolve();
    const heat = new FakeHeat();
    const dock = new FakeDock();
    const controller = createFootprintModeRuntime({
      store, dock: dock as unknown as Dock, heat: heat as unknown as HeatPane, refreshPanel: () => {},
    }, { storage: fakes.storage, session: fakes.session, now: () => AT, pageId: 'layout-A' });
    controller.toggle();
    assert.equal(controller.active(), true);
    assert.equal(store.state.show.footprint, true);
    assert.equal(store.state.show.stats, true);
    assert.deepEqual(store.state.barStats, ['delta', 'cvd', 'vol']);

    const actions = new LayoutActions(store, {
      arrangement: () => ({ order: ['heat', 'bars'], heights: {}, sideW: 420, flowW: 300 }),
      apply: () => {},
      defaults: () => ({ order: ['heat', 'bars'], heights: {}, sideW: 420, flowW: 300 }),
      swapSides: () => {},
      env: () => ({ width: 1400, height: 900 }),
    });
    const layoutSettings = readSettings({ show: { footprint: false, stats: true }, barStats: ['oi', 'vol'] });
    actions.applySaved({ name: 'Layout test', savedAt: AT, settings: layoutSettings, panes: { order: ['heat', 'bars'], heights: {}, sideW: 420, flowW: 300 } });
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(controller.active(), false, 'applying a layout leaves the mode');
    assert.equal(store.state.show.footprint, false, 'the layout footprint switch stands');
    assert.equal(store.state.show.stats, true, 'the layout stats switch stands');
    assert.deepEqual(store.state.barStats, ['oi', 'vol'], 'the layout rows stand');
    assert.deepEqual(controller.state().rows, ['delta', 'cvd', 'vol'], 'the layout rows are not remembered as the mode rows');

    // A ready-made preset applied inside the mode leaves it too, keeping the preset's pane switches.
    controller.toggle();
    assert.equal(controller.active(), true);
    assert.equal(store.state.show.stats, true);
    const mapOnly = PRESETS.find(preset => preset.id === 'map')!;
    actions.applyPreset(mapOnly);
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(controller.active(), false, 'applying a preset leaves the mode');
    assert.equal(store.state.show.stats, false, 'the preset stats switch stands');
    assert.deepEqual(store.state.barStats, ['oi', 'vol'], 'the preset did not set rows, so leaving restores the snapshot rows');
    controller.destroy();
  } finally { fakes.restore(); }
});

test('a marketId change on the same coin stays in the mode and keeps the view; a timeframe change refits', () => {
  const env = setup();
  try {
    const { store, heat, controller } = env;
    controller.toggle();
    const calls = heat.modeCalls.length, view = { ...heat.view };
    store.set({ marketId: 'binance:BTCUSDT:spot' });
    assert.equal(controller.active(), true, 'same-coin market switch stays');
    assert.equal(heat.modeCalls.length, calls, 'market switch does not refit');
    assert.deepEqual(heat.view, view, 'the mode view is kept');
    assert.equal(controller.state().snapshot?.marketId, 'binance:BTCUSDT:perp');
    store.set({ timeframe: '15m' });
    assert.equal(controller.active(), true);
    assert.equal(heat.modeCalls.length, calls + 1, 'timeframe change refits');
  } finally { env.fakes.restore(); }
});

test('the fit wrapper refits only while the mode view is applied, never after leaving or a rejected boot restore', () => {
  const env = setup();
  try {
    const { heat, controller, store } = env;
    controller.toggle();
    const base = heat.modeCalls.length;
    heat.fit();
    assert.equal(heat.modeCalls.length, base + 1, 'recentring while active keeps the mode zoom');
    controller.leave();
    const afterLeave = heat.modeCalls.length;
    heat.fit();
    assert.equal(heat.modeCalls.length, afterLeave, 'no mode zoom is re-applied after leaving');
    assert.equal(controller.active(), false);

    // A boot restore on another coin/market never applies the stored view; a fit after it must not either.
    const snapshot = modeSnapshotOf({ show: { footprint: true, stats: true }, barStats: ['vol'] }, VIEW, true, AT, PLACE);
    const loaded = loadedSnapshot(snapshot);
    const store2 = fakeStore({ show: { footprint: true, stats: true }, barStats: ['delta', 'cvd', 'vol'], followLive: true });
    const heat2 = new FakeHeat();
    const restored = restoreModeAfterBoot({ store: store2 as unknown as Store, heat: heat2 as unknown as HeatPane }, loaded, AT + 3_600_000, { coin: 'BTC', marketId: 'binance:BTCUSDT:spot' });
    assert.equal(restored.active, false);
    assert.equal(heat2.modeCalls.length, 0, 'different market does not apply the stored view');
    void store;
  } finally { env.fakes.restore(); }
});

test('boot restore only overwrites keys still equal to what the mode applied', () => {
  const fakes = installFakes();
  try {
    const snapshot = modeSnapshotOf({ show: { footprint: true, stats: false }, barStats: ['oi'] }, VIEW, false, AT, PLACE);
    const loaded = loadedSnapshot(snapshot);
    const raw = JSON.parse(JSON.stringify(modeStateToJson(loaded))) as Record<string, unknown>;
    raw.owner = 'boot-A'; raw.beat = AT;
    fakes.storage.setItem('hlm-footprint-mode-v1', JSON.stringify(raw));
    // During boot the person already switched footprint off and changed rows; stats still has the mode value.
    const env = setup({ keepFakes: fakes, now: () => AT + 1000, pageId: 'boot-A', initial: { show: { footprint: false, stats: true }, barStats: ['delta', 'cvd', 'vol', 'oi'], followLive: false } });
    assert.equal(env.controller.active(), false, 'boot restore stays outside');
    assert.equal(env.store.state.show.footprint, false, 'the person\'s boot footprint change is kept');
    assert.equal(env.store.state.show.stats, false, 'stats still as the mode left it is restored to the snapshot');
    assert.deepEqual(env.store.state.barStats, ['delta', 'cvd', 'vol', 'oi'], 'the person\'s boot rows are kept');
    assert.equal(env.heat.modeCalls.length, 1, 'same coin and market still applies the stored view');
  } finally { fakes.restore(); }
});

test('switching the footprint off inside the mode leaves the mode, keeps footprint off and restores the rest', () => {
  const env = setup({ initial: { show: { footprint: false, stats: false }, barStats: ['vol'] } });
  try {
    const { store, heat, controller } = env;
    controller.toggle();
    assert.equal(controller.active(), true);
    assert.equal(store.state.show.footprint, true);
    const calls = heat.modeCalls.length;
    store.set({ show: { ...store.state.show, footprint: false } });
    assert.equal(controller.active(), false, 'footprint off leaves the mode');
    assert.equal(store.state.show.footprint, false, 'the person\'s footprint off stands');
    assert.equal(store.state.show.stats, false, 'other switches restored from snapshot');
    assert.deepEqual(store.state.barStats, ['vol'], 'outside rows restored');
    assert.equal(heat.modeCalls.length, calls + 1, 'view restored on leaving');
  } finally { env.fakes.restore(); }
});

test('store ticks do not touch the dock ink; a desktop layout touches it never', () => {
  const phone = setup();
  try {
    const { store, controller, dock, heat } = phone;
    controller.toggle();
    assert.equal(controller.active(), true);
    layoutReads = 0; dock.ink.style.writes = 0;
    store.set({ mark: { price: 123 } });
    store.set({ hover: { t: AT } });
    store.set({ levels: null });
    assert.equal(layoutReads, 0, 'unrelated store changes read no layout');
    assert.equal(dock.ink.style.writes, 0, 'unrelated store changes write no ink');
    // Changing one of the mode's own settings does not read or rewrite the dock ink either.
    controller.setSettings({ heatBehind: 'medium' });
    assert.equal(layoutReads, 0, 'mode settings change reads no dock layout');
    assert.equal(dock.ink.style.writes, 0, 'mode settings change writes no ink');
    // Needed changes still work: timeframe refits only the heat pane.
    store.set({ timeframe: '15m' });
    assert.equal(heat.modeCalls.length, 2);
    // Dock size change places ink again.
    triggerResize(dock.root);
    assert.ok(layoutReads > 0, 'dock resize places the ink');
    // FP tab click is not needed to verify; leave cleans up.
    controller.leave();
  } finally { phone.fakes.restore(); }

  const desktop = setup({ width: 1400, height: 900 });
  try {
    const { store, controller } = desktop;
    layoutReads = 0; desktop.dock.ink.style.writes = 0;
    controller.toggle();
    assert.equal(controller.active(), true);
    assert.equal(layoutReads, 0, 'desktop layout reads no dock offsets');
    assert.equal(desktop.dock.ink.style.writes, 0, 'desktop layout writes no dock ink');
    store.set({ mark: { price: 123 } });
    triggerResize(desktop.dock.root);
    store.set({ timeframe: '15m' });
    controller.leave();
    assert.equal(layoutReads, 0, 'desktop never touches the hidden dock');
    assert.equal(desktop.dock.ink.style.writes, 0);
  } finally { desktop.fakes.restore(); }
});

test('the FP corner tool enters and leaves on desktop, with tooltip and pressed state, and is not duplicated on phone layouts', () => {
  const phone = setup();
  try {
    phone.controller.toggle();
    assert.equal(phone.controller.active(), true);
    assert.equal(phone.heat.root.all().find(el => el.classList.contains('rtb-fp-tool')), undefined, 'no FP map tool on a phone: the FP tab is the entry');
    phone.controller.leave();
  } finally { phone.fakes.restore(); }

  const desktop = setup({ width: 1400, height: 900 });
  try {
    const tool = desktop.heat.root.all().find(el => el.classList.contains('rtb-fp-tool'));
    assert.ok(tool, 'FP tool is placed among the map corner tools on a computer');
    assert.equal(tool.parentElement, desktop.heat.tools, 'inside .map-tools');
    assert.equal(tool.dataset.state, 'off');
    assert.equal(tool.getAttribute('aria-pressed'), 'false');
    assert.equal(tool.getAttribute('aria-label'), 'Footprint mode');
    assert.equal(tool.dataset.tip, 'Footprint mode: the footprint first, the heat map faint behind');
    tool.click();
    assert.equal(desktop.controller.active(), true, 'pressing FP enters the mode');
    assert.equal(tool.dataset.state, 'on', 'pressed state follows the mode');
    assert.equal(tool.getAttribute('aria-pressed'), 'true');
    assert.equal(tool.getAttribute('aria-label'), 'Footprint mode', 'accessible name stays stable');
    assert.equal(tool.dataset.tip, 'Leave footprint mode');
    assert.equal(desktop.heat.root.all().filter(el => el.classList.contains('rtb-fp-tool')).length, 1, 'never duplicated');
    tool.click();
    assert.equal(desktop.controller.active(), false, 'pressing FP again leaves the mode');
    assert.equal(tool.dataset.state, 'off');
    assert.equal(tool.getAttribute('aria-pressed'), 'false');
    assert.equal(tool.dataset.tip, 'Footprint mode: the footprint first, the heat map faint behind');
    // Rebuilding the corner tools while FP holds focus reattaches it and keeps focus.
    tool.click();
    tool.focus();
    tool.remove();
    triggerMutation(desktop.heat.tools);
    const back = desktop.heat.root.all().find(el => el.classList.contains('rtb-fp-tool'))!;
    assert.ok(back);
    assert.equal(globalThis.document ? (globalThis.document as unknown as { activeElement: unknown }).activeElement : null, back, 'focus survives the corner tools rebuild');
  } finally { desktop.fakes.restore(); }
});

test('N: clearing toolFocus when the corner FP button is removed for good prevents focus being stolen when tools return', () => {
  const env = setup({ width: 1400, height: 900 });
  try {
    const { heat } = env;
    const tool = heat.root.all().find(el => el.classList.contains('rtb-fp-tool'))!;
    assert.ok(tool, 'corner FP tool exists');
    tool.focus();
    const doc = globalThis.document as unknown as { activeElement: unknown };
    assert.equal(doc.activeElement, tool);
    const tools = heat.root.all().find(el => el.classList.contains('map-tools'))!;
    tools.remove();
    triggerMutation(heat.root);
    assert.ok(!tool.isConnected, 'tool removed while corner tools are gone');
    heat.root.append(tools);
    triggerMutation(heat.root);
    const back = heat.root.all().find(el => el.classList.contains('rtb-fp-tool'))!;
    assert.ok(back && back.parent === tools, 'tool remounted into returned corner tools');
    assert.notEqual(doc.activeElement, back, 'focus is not taken back after the control was removed for good');
  } finally { env.fakes.restore(); }
});

test('O: taps, Range drags and hold-and-slide never flag manual follow; real map and Bar stats pans are respected; recentre resets', () => {
  const env = setup({ width: 1400, height: 900, initial: { followLive: true } });
  try {
    const { heat } = env;
    env.controller.toggle();
    setFootprintModeHeat(0.34);
    assert.equal(env.store.state.followLive, true, 'following live');
    const tf = 300_000, NOW = 1_700_000_000_000, PW = 322, plot = { plotW: PW, tfMs: tf, setting: 'auto' as const, phonePortrait: false, dpr: 1, numberSize: 'medium' as const };
    const entryAt = (now0: number) => {
      const z = zoomTarget(plot);
      const tv = targetView({ t0: now0 - z.spanMs, t1: now0, p0: 100, p1: 120 }, true, now0, z.spanMs, tf);
      return { view: { t0: tv.view.t0, t1: tv.view.t1 }, margin: tv.liveMargin, span: z.spanMs };
    };
    for (const fraction of [0.05, 0.9]) for (const gesture of ['tap', 'range', 'hold-slide'] as const) {
      const start = Math.floor(NOW / tf) * tf, now0 = start + tf * fraction;
      const e = entryAt(now0), v = { ...e.view };
      resetFootprintModeLiveFollow();
      footprintModeLiveFollow(v, now0, tf, false, e.margin);
      heat.root.dispatch('pointerdown', { pointerId: 7, clientX: 10, clientY: 10 });
      const dx = gesture === 'range' ? 9 : gesture === 'hold-slide' ? 18 : 5;
      heat.root.dispatch('pointermove', { pointerId: 7, clientX: 10 + dx, clientY: 10 });
      if (gesture !== 'hold-slide') heat.root.dispatch('pointerup', { pointerId: 7 });
      else heat.root.dispatch('pointermove', { pointerId: 7, clientX: 28, clientY: 10 });
      const t = now0 + 250, up = t + e.margin - v.t1; v.t0 += up; v.t1 += up;
      footprintModeLiveFollow(v, t, tf, false, e.margin);
      const cStart = Math.floor(t / tf) * tf, cEnd = cStart + tf;
      assert.ok(v.t0 <= cStart + 1e-6 && v.t1 >= cEnd - 1e-6, `${gesture} at ${fraction}: live candle whole (${v.t0}..${v.t1} vs ${cStart}..${cEnd})`);
      assert.ok(Math.abs(v.t1 - (cEnd + tf * 0.04)) < 1e-6, `${gesture} at ${fraction}: no jump, fresh right edge`);
      if (gesture === 'hold-slide') heat.root.dispatch('pointerup', { pointerId: 7 });
    }
    // 20 px pans on the map and on Bar stats (both update the map's live margin): respected, never snapped back.
    for (const where of ['map', 'Bar stats'] as const) {
      const e = entryAt(NOW), v = { ...e.view };
      resetFootprintModeLiveFollow();
      footprintModeLiveFollow(v, NOW, tf, false, e.margin);
      const panMs = 20 / PW * e.span, pannedAt = NOW + 100;
      v.t0 -= panMs; v.t1 -= panMs;
      const ownMargin = v.t1 - pannedAt;
      const t = pannedAt + 250, up = t + ownMargin - v.t1;
      v.t0 += up; v.t1 += up;
      const expected = v.t1;
      footprintModeLiveFollow(v, t, tf, false, ownMargin);
      assert.ok(Math.abs(v.t1 - expected) < 1e-6, `${where} pan keeps the person's own margin`);
      assert.equal(env.store.state.followLive, true, `${where} pan stays following`);
      const end = (Math.floor(t / tf) + 1) * tf;
      assert.ok(Math.abs(v.t1 - (end + tf * 0.04)) > 1, `${where} pan was not snapped back to the mode edge`);
      const again = v.t1; footprintModeLiveFollow(v, t + 250, tf, false, ownMargin);
      assert.ok(v.t1 >= again, `${where} pan stays respected on later frames`);
      heat.fit();
      const fresh = { t0: v.t0, t1: v.t1 };
      footprintModeLiveFollow(fresh, t + 250, tf, false, ownMargin);
      const freshEnd = (Math.floor((t + 250) / tf) + 1) * tf;
      assert.ok(Math.abs(fresh.t1 - (freshEnd + tf * 0.04)) < 1e-6, 'recentre resets suppression');
    }
  } finally { env.fakes.restore(); setFootprintModeHeat(null); resetFootprintModeLiveFollow(); }
});

test('changing Heat behind redraws the map and applies the mode heat factor; leaving clears it', () => {
  const env = setup({ width: 1400, height: 900 });
  try {
    assert.equal(footprintModeHeat(), null, 'outside the mode the heat frame is untouched');
    env.controller.toggle();
    const soft = modeHeatStrength(paletteOf('daylight'), 'soft');
    assert.ok(Math.abs((footprintModeHeat() ?? -1) - soft) < 1e-9, 'soft by default');
    const before = env.heat.invalidates;
    env.controller.setSettings({ heatBehind: 'medium' });
    assert.equal(footprintModeHeat(), modeHeatStrength(paletteOf('daylight'), 'medium'));
    assert.ok(env.heat.invalidates > before, 'changing Heat behind invalidates the map');
    const mid = env.heat.invalidates;
    env.controller.setSettings({ heatBehind: 'off' });
    assert.equal(footprintModeHeat(), 0);
    env.controller.setSettings({ heatBehind: 'faint' });
    assert.ok(Math.abs((footprintModeHeat() ?? -1) - modeHeatStrength(paletteOf('daylight'), 'faint')) < 1e-9);
    assert.ok(env.heat.invalidates > mid, 'setting Heat behind off invalidates the map');
    env.controller.leave();
    assert.equal(footprintModeHeat(), null, 'leaving clears the mode factor so drawing matches before');
  } finally { env.fakes.restore(); }
});

test('entering applies the mode candle levels and number size; leaving restores the person\'s values and keeps an edit made inside', () => {
  const env = setup({ width: 1400, height: 900, initial: { footprint: { candlePoc: false, candleValue: false } } });
  try {
    const { store, controller } = env;
    const fp = (): Record<string, unknown> => store.state.footprint as Record<string, unknown>;
    controller.toggle();
    assert.equal(fp().candlePoc, true);
    assert.equal(fp().candleValue, true);
    assert.equal(fp().numberSize, 'medium');
    controller.leave();
    assert.equal(fp().candlePoc, false);
    assert.equal(fp().candleValue, false);
    assert.equal(Object.prototype.hasOwnProperty.call(fp(), 'numberSize'), false, 'Normal is the absence of the setting');
    // A person's own edit inside the mode stands when leaving.
    store.set({ footprint: { ...fp(), candlePoc: true, candleValue: true, numberSize: 'large' } });
    controller.toggle();
    assert.equal(fp().numberSize, 'medium', 'entering applies the mode number size');
    store.set({ footprint: { ...fp(), candlePoc: false, numberSize: 'large' } });
    controller.leave();
    assert.equal(fp().candlePoc, false, 'an edit inside the mode is not overwritten');
    assert.equal(fp().numberSize, 'large');
    assert.equal(fp().candleValue, true, 'untouched candle value is restored to the snapshot');
  } finally { env.fakes.restore(); }
});

test('S19: entering switches stacked imbalance zones and untouched POC on; leaving restores each, keeps an in-mode switch change, and the mode switch controls both', () => {
  const cases = [
    { zones: false, nakedPoc: false }, { zones: true, nakedPoc: false },
    { zones: false, nakedPoc: true }, { zones: true, nakedPoc: true },
  ] as const;
  for (const before of cases) {
    const env = setup({ width: 1400, height: 900, initial: { footprint: { ...before } } });
    try {
      const { store, controller } = env;
      const fp = (): Record<string, unknown> => store.state.footprint as Record<string, unknown>;
      controller.toggle();
      assert.equal(controller.active(), true);
      assert.equal(fp().zones, true, 'entering switches stacked imbalance zones on');
      assert.equal(fp().nakedPoc, true, 'entering switches untouched points of control on');
      assert.equal((controller.state().snapshot as unknown as Record<string, unknown>).zones, before.zones);
      assert.equal((controller.state().snapshot as unknown as Record<string, unknown>).nakedPoc, before.nakedPoc);
      controller.leave();
      assert.equal(fp().zones, before.zones, 'leaving gives zones back as the person had them');
      assert.equal(fp().nakedPoc, before.nakedPoc, 'leaving gives untouched POC back as the person had them');
    } finally { env.fakes.restore(); }
  }

  // Inside the mode the Footprint settings can switch either layer off: its change stands on leaving and the untouched one is restored.
  for (const which of ['zones', 'nakedPoc'] as const) {
    const env = setup({ width: 1400, height: 900, initial: { footprint: { zones: false, nakedPoc: true } } });
    try {
      const { store, controller } = env;
      const fp = (): Record<string, unknown> => store.state.footprint as Record<string, unknown>;
      controller.toggle();
      assert.equal(fp().zones, true);
      assert.equal(fp().nakedPoc, true);
      // Exactly what the Footprint panel's switch does: set the whole footprint object with one field changed.
      store.set({ footprint: { ...fp(), [which]: false } });
      assert.equal(controller.active(), true, 'an in-mode layer switch does not leave the mode');
      assert.equal(fp()[which], false, 'the switched-off layer stays off in the mode');
      controller.leave();
      assert.equal(fp()[which], false, 'the layer switched off inside the mode stays off on leaving');
      assert.equal(fp()[which === 'zones' ? 'nakedPoc' : 'zones'], which === 'zones' ? true : false, 'the untouched layer returns to the snapshot');
    } finally { env.fakes.restore(); }
  }

  // Turning one off then back on inside the mode returns it to the mode value, so leaving restores the snapshot.
  const env = setup({ width: 1400, height: 900, initial: { footprint: { zones: true, nakedPoc: false } } });
  try {
    const { store, controller } = env;
    const fp = (): Record<string, unknown> => store.state.footprint as Record<string, unknown>;
    controller.toggle();
    store.set({ footprint: { ...fp(), zones: false } });
    store.set({ footprint: { ...fp(), zones: true } });
    controller.leave();
    assert.equal(fp().zones, true, 'back at the mode value: snapshot restored');
    assert.equal(fp().nakedPoc, false, 'untouched layer restored from snapshot');
  } finally { env.fakes.restore(); }

  // The mode's remembered switch (on by default) applies both while active, persists, and is off outside the mode.
  const setting = setup({ width: 1400, height: 900, initial: { footprint: { zones: false, nakedPoc: true } } });
  try {
    const { store, controller, fakes } = setting;
    const fp = (): Record<string, unknown> => store.state.footprint as Record<string, unknown>;
    const setMode = (patch: Record<string, unknown>): void => {
      controller.setSettings(patch as unknown as Parameters<typeof controller.setSettings>[0]);
    };
    assert.equal((controller.state() as unknown as Record<string, unknown>).zonesPoc, true, 'on by default');
    setMode({ zonesPoc: false });
    assert.equal((controller.state() as unknown as Record<string, unknown>).zonesPoc, false);
    assert.equal(fp().zones, false, 'changing the mode switch outside the mode leaves the person\'s settings alone');
    assert.equal(fp().nakedPoc, true);
    assert.equal((JSON.parse(fakes.storage.getItem('hlm-footprint-mode-v1') ?? '{}') as Record<string, unknown>).zonesPoc, false, 'the mode switch is kept in storage');
    controller.toggle();
    assert.equal(fp().zones, false, 'with the mode switch off, entering switches zones off');
    assert.equal(fp().nakedPoc, false, 'with the mode switch off, entering switches untouched POC off');
    setMode({ zonesPoc: true });
    assert.equal(fp().zones, true, 'switching the mode switch on inside the mode applies zones at once');
    assert.equal(fp().nakedPoc, true, 'switching the mode switch on inside the mode applies untouched POC at once');
    controller.leave();
    assert.equal(fp().zones, false, 'leaving restores the person\'s zones');
    assert.equal(fp().nakedPoc, true, 'leaving restores the person\'s untouched POC');
    controller.toggle();
    assert.equal(fp().zones, true, 'the mode switch remembered on applies zones');
    assert.equal(fp().nakedPoc, true);
    controller.leave();
    assert.equal(fp().zones, false);
    assert.equal(fp().nakedPoc, true);
  } finally { setting.fakes.restore(); }
});

test('S19: a saved layout\'s explicit zones and untouched POC win on leaving; a layout without footprint settings restores the snapshot', async () => {
  const fakes = installFakes({ width: 1400, height: 900 });
  try {
    const store = new RealStore(initialState(false, false));
    store.set({ show: { ...store.state.show, footprint: false, stats: false }, footprint: { ...store.state.footprint, zones: false, nakedPoc: true } });
    await Promise.resolve();
    const heat = new FakeHeat(), dock = new FakeDock();
    const controller = createFootprintModeRuntime({ store, dock: dock as unknown as Dock, heat: heat as unknown as HeatPane, refreshPanel: () => {} }, { storage: fakes.storage, session: fakes.session, now: () => AT, pageId: 'zones-layout' });
    controller.toggle();
    assert.equal(store.state.footprint.zones, true);
    assert.equal(store.state.footprint.nakedPoc, true);
    const actions = new LayoutActions(store, {
      arrangement: () => ({ order: ['heat', 'bars'], heights: {}, sideW: 420, flowW: 300 }), apply: () => {},
      defaults: () => ({ order: ['heat', 'bars'], heights: {}, sideW: 420, flowW: 300 }), swapSides: () => {}, env: () => ({ width: 1400, height: 900 }),
    });
    actions.applySaved({
      name: 'Explicit zones', savedAt: AT, panes: { order: ['heat', 'bars'], heights: {}, sideW: 420, flowW: 300 },
      settings: readSettings({ show: { footprint: true }, footprint: { zones: true, nakedPoc: false } }),
    });
    await Promise.resolve(); await Promise.resolve();
    assert.equal(controller.active(), false, 'applying a layout leaves the mode');
    assert.equal(store.state.footprint.zones, true, 'explicit layout zones (even equal to the mode value) stand');
    assert.equal(store.state.footprint.nakedPoc, false, 'explicit layout untouched POC stands');
    controller.destroy();
  } finally { fakes.restore(); }

  const fakes2 = installFakes({ width: 1400, height: 900 });
  try {
    const store = new RealStore(initialState(false, false));
    store.set({ show: { ...store.state.show, footprint: false, stats: false }, footprint: { ...store.state.footprint, zones: false, nakedPoc: true } });
    await Promise.resolve();
    const heat = new FakeHeat(), dock = new FakeDock();
    const controller = createFootprintModeRuntime({ store, dock: dock as unknown as Dock, heat: heat as unknown as HeatPane, refreshPanel: () => {} }, { storage: fakes2.storage, session: fakes2.session, now: () => AT, pageId: 'zones-layout-2' });
    controller.toggle();
    assert.equal(store.state.footprint.zones, true);
    assert.equal(store.state.footprint.nakedPoc, true);
    const actions = new LayoutActions(store, {
      arrangement: () => ({ order: ['heat', 'bars'], heights: {}, sideW: 420, flowW: 300 }), apply: () => {},
      defaults: () => ({ order: ['heat', 'bars'], heights: {}, sideW: 420, flowW: 300 }), swapSides: () => {}, env: () => ({ width: 1400, height: 900 }),
    });
    actions.applySaved({
      name: 'Panes only', savedAt: AT, panes: { order: ['heat', 'bars'], heights: {}, sideW: 420, flowW: 300 },
      settings: { show: { footprint: true } } as never,
    });
    await Promise.resolve(); await Promise.resolve();
    assert.equal(controller.active(), false);
    assert.equal(store.state.footprint.zones, false, 'a layout without footprint settings restores snapshot zones');
    assert.equal(store.state.footprint.nakedPoc, true, 'a layout without footprint settings restores snapshot untouched POC');
    controller.destroy();
  } finally { fakes2.restore(); }
});

test('S19: boot restore and coin change give the switches back (keeping a boot-time edit); reload in the mode restores from storage; old snapshots leave them alone', () => {
  const snapshot = modeSnapshotOf({
    show: { footprint: false, stats: true }, barStats: ['vol'], footprint: { zones: true, nakedPoc: false },
  } as unknown as Parameters<typeof modeSnapshotOf>[0], VIEW, true, AT, PLACE);
  const loaded = loadedSnapshot(snapshot);
  const now = AT + 3_600_000;

  const sameStore = fakeStore({ show: { footprint: true, stats: true }, barStats: ['delta', 'cvd', 'vol'], footprint: { zones: true, nakedPoc: true } });
  const sameHeat = new FakeHeat();
  restoreModeAfterBoot({ store: sameStore as unknown as Store, heat: sameHeat as unknown as HeatPane }, loaded, now, PLACE);
  assert.equal(sameStore.state.show.footprint, false);
  assert.equal((sameStore.state.footprint as Record<string, unknown>).zones, true, 'boot restore gives zones back from the snapshot');
  assert.equal((sameStore.state.footprint as Record<string, unknown>).nakedPoc, false, 'boot restore gives untouched POC back from the snapshot');
  assert.equal(sameHeat.modeCalls.length, 1, 'same coin and market applies the stored view');

  for (const place of [{ coin: 'ETH', marketId: PLACE.marketId }, { coin: PLACE.coin, marketId: 'binance:ETHUSDT:perp' }]) {
    const store = fakeStore({ show: { footprint: true, stats: true }, barStats: ['delta', 'cvd', 'vol'], footprint: { zones: true, nakedPoc: true } });
    const heat = new FakeHeat();
    restoreModeAfterBoot({ store: store as unknown as Store, heat: heat as unknown as HeatPane }, loaded, now, place);
    assert.equal((store.state.footprint as Record<string, unknown>).zones, true, 'coin/market change restores zones switches too');
    assert.equal((store.state.footprint as Record<string, unknown>).nakedPoc, false);
    assert.equal(heat.modeCalls.length, 0, 'another coin or market never applies the stored view');
  }

  // A switch the person changed before boot restore stands; the other is restored.
  const edited = fakeStore({ show: { footprint: true, stats: true }, barStats: ['delta', 'cvd', 'vol'], footprint: { zones: false, nakedPoc: true } });
  restoreModeAfterBoot({ store: edited as unknown as Store, heat: new FakeHeat() as unknown as HeatPane }, loaded, now, PLACE);
  assert.equal((edited.state.footprint as Record<string, unknown>).zones, false, 'boot-time zones edit kept');
  assert.equal((edited.state.footprint as Record<string, unknown>).nakedPoc, false, 'untouched POC still restored');

  // Older stored snapshot without these fields leaves them as they are.
  const raw = JSON.parse(JSON.stringify(modeStateToJson(loaded))) as Record<string, unknown>;
  const snapRaw = raw.snapshot as Record<string, unknown>;
  delete snapRaw.zones; delete snapRaw.nakedPoc;
  const oldLoaded = readModeState(raw);
  const oldStore = fakeStore({ show: { footprint: true, stats: true }, barStats: ['delta', 'cvd', 'vol'], footprint: { zones: true, nakedPoc: true } });
  restoreModeAfterBoot({ store: oldStore as unknown as Store, heat: new FakeHeat() as unknown as HeatPane }, oldLoaded, now, PLACE);
  assert.equal((oldStore.state.footprint as Record<string, unknown>).zones, true, 'old snapshot leaves zones as it is');
  assert.equal((oldStore.state.footprint as Record<string, unknown>).nakedPoc, true, 'old snapshot leaves untouched POC as it is');

  // Reload inside the mode through the runtime: the stored snapshot restores zones and untouched POC and stays outside.
  const fakes = installFakes({ width: 1400, height: 900 });
  try {
    const entered = enter(defaultModeState(), snapshot, { plotW: 1400, tfMs: 3_600_000, phonePortrait: false, dpr: 1 });
    const rawMode = JSON.parse(JSON.stringify(modeStateToJson(entered.state))) as Record<string, unknown>;
    rawMode.owner = 'page-reload'; rawMode.beat = AT;
    fakes.storage.setItem('hlm-footprint-mode-v1', JSON.stringify(rawMode));
    const reloaded = setup({
      keepFakes: fakes, storage: fakes.storage, session: fakes.session, now: () => AT, pageId: 'page-reload',
      initial: {
        show: { footprint: true, stats: true, bubbles: false }, liquidations: { on: false }, barStats: ['delta', 'cvd', 'vol'],
        footprint: { zones: true, nakedPoc: true },
      },
    });
    assert.equal(reloaded.controller.active(), false, 'a reload inside the mode starts outside');
    assert.equal((reloaded.store.state.footprint as Record<string, unknown>).zones, true);
    assert.equal((reloaded.store.state.footprint as Record<string, unknown>).nakedPoc, false, 'the snapshot untouched POC is restored on reload');
  } finally { fakes.restore(); }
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


// ---- T5/T14: only the FP tab looks active while in the mode, and the dock's own mark is restored on leave ----------------

class DomDock {
  root = new FakeElement('nav');
  ink = new FakeElement('i');
  tab = 'map';
  savedTab: string | null = null;
  onChange: (tab: string) => void = () => {};
  #buttons = new Map<string, FakeElement>();
  #wanted = 'map';
  constructor() {
    for (const tab of DOCK_TABS) {
      const button = new FakeElement('button');
      button.dataset.tab = tab;
      button.setAttribute('role', 'tab');
      this.root.append(button);
      this.#buttons.set(tab, button);
    }
    this.root.append(this.ink);
    // Like Dock's own constructor: its ResizeObserver was made before our runtime's, and moves the mark under its own tab.
    new FakeResizeObserver(() => this.#moveInk()).observe(this.root);
    this.#apply('map');
  }
  button(tab: string): FakeElement | null { return this.#buttons.get(tab) ?? this.root.querySelector(`button[data-tab="${tab}"]`); }
  tabs(): FakeElement[] { return this.root.querySelectorAll('button[data-tab]'); }
  show(tab: string): void { this.#wanted = tab; this.#apply(tab); }
  sync(): void { this.#apply(this.#wanted); }
  select(tab: string): void { const next = tab === this.tab && tab !== 'map' ? 'map' : tab; this.savedTab = next; this.#wanted = next; this.#apply(next); }
  #apply(tab: string): void {
    const changed = tab !== this.tab;
    this.tab = tab;
    for (const [id, button] of this.#buttons) {
      const on = id === tab;
      button.classList.toggle('on', on);
      button.setAttribute('aria-selected', String(on));
    }
    this.#moveInk();
    if (changed) this.onChange(tab);
  }
  #moveInk(): void {
    const button = this.#buttons.get(this.tab);
    if (!button || button.hidden || !button.offsetParent) return;
    const sideways = layoutMode() === 'phone-landscape';
    this.ink.style.setProperty('--ink-at', `${sideways ? button.offsetTop : button.offsetLeft}px`);
    this.ink.style.setProperty('--ink-len', `${sideways ? button.offsetHeight : button.offsetWidth}px`);
  }
}

function setupDom(options: { width?: number; height?: number; dense?: boolean; initial?: Partial<FakeState> } = {}): {
  fakes: ReturnType<typeof installFakes>; store: FakeStore; heat: FakeHeat; dock: DomDock;
  controller: ReturnType<typeof createFootprintModeRuntime>;
} {
  const fakes = installFakes({
    ...(options.width !== undefined ? { width: options.width } : { width: 412 }),
    ...(options.height !== undefined ? { height: options.height } : { height: 915 }),
    ...(options.dense ? { coarse: true } : {}),
  });
  const store = fakeStore(options.initial);
  const heat = new FakeHeat();
  const dock = new DomDock();
  // The page's own layout subscriber (main.ts) runs dock.sync on show changes; it is registered before our runtime.
  store.subscribe((_state, changed) => { if (changed.has('show')) dock.sync(); });
  const controller = createFootprintModeRuntime({
    store: store as unknown as Store, dock: dock as unknown as Dock, heat: heat as unknown as HeatPane, refreshPanel: () => {},
  }, { storage: fakes.storage, session: fakes.session, now: () => AT, pageId: 'dom-A' });
  return { fakes, store, heat, dock, controller };
}

const activeTabs = (dock: DomDock): string[] => dock.tabs().filter(b => b.classList.contains('on')).map(b => b.dataset.tab!);
const trueAria = (dock: DomDock): string[] => dock.tabs().filter(b => b.getAttribute('aria-selected') === 'true' || b.getAttribute('aria-pressed') === 'true').map(b => b.dataset.tab!);
const inkAt = (dock: DomDock, tab: string): string => `${layoutMode() === 'phone-landscape' ? dock.button(tab)!.offsetTop : dock.button(tab)!.offsetLeft}px`;

test('inside the mode only the FP tab is active and the mark stays on FP through dock.sync, a store show change and a resize', () => {
  const env = setupDom();
  try {
    const { dock, store, controller, fakes } = env;
    controller.toggle();
    assert.equal(controller.active(), true);
    const fp = dock.button('fp')!;
    assert.deepEqual(activeTabs(dock), ['fp'], 'exactly one dock tab looks active');
    assert.deepEqual(trueAria(dock), ['fp'], 'aria-selected / aria-pressed are true on FP alone');
    assert.equal(fp.getAttribute('aria-pressed'), 'true');
    assert.equal(dock.button('map')!.getAttribute('aria-selected'), 'false');
    assert.equal(dock.ink.style.getPropertyValue('--ink-at'), inkAt(dock, 'fp'));
    assert.equal(dock.ink.style.getPropertyValue('--ink-len'), `${fp.offsetWidth}px`);

    // The page's layout runs dock.sync after store changes: it must not bring the Map tab back.
    dock.sync();
    assert.deepEqual(activeTabs(dock), ['fp']);
    assert.deepEqual(trueAria(dock), ['fp']);
    store.set({ show: { ...store.state.show, depth: true } });
    assert.deepEqual(activeTabs(dock), ['fp']);
    assert.equal(dock.ink.style.getPropertyValue('--ink-at'), inkAt(dock, 'fp'));

    // The dock's own ResizeObserver moved its mark under Map first; ours runs after and keeps it on FP.
    triggerResize(dock.root);
    assert.equal(dock.ink.style.getPropertyValue('--ink-at'), inkAt(dock, 'fp'), 'mark is under FP after the dock resizes');
    assert.deepEqual(activeTabs(dock), ['fp']);
    assert.equal(fakes.html.dataset.rtbFp, 'on');
    controller.leave();
  } finally { env.fakes.restore(); }
});

test('leaving by each route restores exactly the dock\'s own active tab and mark', () => {
  const routes: { name: string; leave: (env: ReturnType<typeof setupDom>) => void; expected: string }[] = [
    { name: 'chip/panel leave', leave: env => env.controller.leave(), expected: 'map' },
    { name: 'FP tab click', leave: env => env.dock.button('fp')!.click(), expected: 'map' },
    { name: 'Map tab', leave: env => env.dock.select('map'), expected: 'map' },
    { name: 'Flow tab', leave: env => env.dock.select('flow'), expected: 'flow' },
    { name: 'Stats tab', leave: env => env.dock.select('stats'), expected: 'stats' },
    { name: 'footprint switched off', leave: env => env.store.set({ show: { ...env.store.state.show, footprint: false } }), expected: 'map' },
  ];
  for (const route of routes) {
    const env = setupDom();
    try {
      env.controller.toggle();
      assert.equal(env.controller.active(), true);
      route.leave(env);
      assert.equal(env.controller.active(), false, `${route.name}: leaves the mode`);
      assert.deepEqual(activeTabs(env.dock), [route.expected], `${route.name}: only the dock's own tab is active`);
      assert.deepEqual(trueAria(env.dock), [route.expected], `${route.name}: aria matches`);
      assert.equal(env.dock.ink.style.getPropertyValue('--ink-at'), inkAt(env.dock, route.expected), `${route.name}: mark on ${route.expected}`);
      assert.equal(env.dock.button('fp')!.classList.contains('on'), false);
      assert.equal(env.dock.button('fp')!.getAttribute('aria-pressed'), 'false');
    } finally { env.fakes.restore(); }
  }
});

test('landscape uses the rail axis for the FP mark and keeps the single active tab', () => {
  const env = setupDom({ width: 844, height: 390, dense: true });
  try {
    assert.equal(layoutMode(), 'phone-landscape');
    env.controller.toggle();
    assert.deepEqual(activeTabs(env.dock), ['fp']);
    assert.equal(env.dock.ink.style.getPropertyValue('--ink-at'), inkAt(env.dock, 'fp'));
    assert.equal(env.dock.ink.style.getPropertyValue('--ink-len'), `${env.dock.button('fp')!.offsetHeight}px`);
    triggerResize(env.dock.root);
    assert.equal(env.dock.ink.style.getPropertyValue('--ink-at'), inkAt(env.dock, 'fp'));
    env.dock.select('flow');
    assert.deepEqual(activeTabs(env.dock), ['flow']);
  } finally { env.fakes.restore(); }
});

// ---- T5/T14: the mode fits the price axis to the candles of the new window --------------------------------

const TF = 3_600_000;
const candle = (t: number, low: number, high: number): [number, number, number, number, number, number] => [(t), low, high, low, high, 1];

function priceSetup(initial: Partial<FakeState> = {}): ReturnType<typeof setup> {
  return setup({ initial: { seriesInstrument: 'binance:BTCUSDT:perp', candlesTimeframe: '1h', footprint: { grouping: 'auto' }, ...initial } });
}

test('entering fits the price axis to the candles of the target time window and keeps the fitted span while following', () => {
  const env = priceSetup();
  try {
    const { store, heat, controller } = env;
    const center = AT + 30 * 60_000;
    // Target span for Auto at 412 px is about 3.4 h around the snapshot center; candles inside and extreme ones outside.
    store.set({ candles: [
      candle(center - 5 * TF, 1, 2),
      candle(center - 1 * TF, 105, 110),
      candle(center, 108, 120),
      candle(center + TF, 105, 118),
      candle(center + 5 * TF, 1, 2),
    ] });
    controller.toggle();
    assert.equal(controller.active(), true);
    assert.equal(heat.modeCalls.length, 1);
    const call = heat.modeCalls[0]!;
    const span = call.view.t1 - call.view.t0;
    assert.ok(Math.abs(span - 412 / (numberSlotWidth('medium', SIGNAL_END_PIECE_PX) + AUTO_WIDTH_MARGIN_PX) * TF) < 1, 'time zoom fits Medium numbers');
    const pad = (120 - 105) * 0.15;
    assert.ok(Math.abs(call.view.p0 - (105 - pad)) < 1e-6, `p0 ${call.view.p0}`);
    assert.ok(Math.abs(call.view.p1 - (120 + pad)) < 1e-6, `p1 ${call.view.p1}`);
    assert.equal(call.follow, false);
    // Leaving restores the snapshot p0/p1 exactly.
    controller.leave();
    const last = heat.modeCalls[heat.modeCalls.length - 1]!;
    assert.equal(last.view.p0, 100);
    assert.equal(last.view.p1, 120);
  } finally { env.fakes.restore(); }

  // Follow live: the target window ends at now + margin; the fitted price span is passed with follow true.
  useClocks(() => 0, () => AT);
  const follow = priceSetup({ followLive: true });
  try {
    const { store, heat, controller } = follow;
    store.set({ candles: [
      candle(AT, 200, 210),
      candle(AT + TF, 205, 220),
      candle(AT + 2 * TF, 210, 225),
      candle(AT + 3 * TF, 215, 230),
    ] });
    controller.toggle();
    const call = heat.modeCalls[0]!;
    assert.equal(call.follow, true);
    assert.ok(call.view.t1 > AT, 'the window follows the live edge');
    const allCandles = store.state.candles as [number, number, number, number, number, number][];
    const inView = allCandles.filter(c => c[0] + TF > call.view.t0 && c[0] < call.view.t1);
    assert.ok(inView.length > 0, 'candles in the live window');
    const lo = Math.min(...inView.map(c => c[3])), hi = Math.max(...inView.map(c => c[2])), pad = (hi - lo) * 0.15;
    assert.ok(Math.abs(call.view.p0 - (lo - pad)) < 1e-6 && Math.abs(call.view.p1 - (hi + pad)) < 1e-6, 'span from the candles still in view');
    assert.ok(Math.abs((call.view.p1 - call.view.p0) - (hi - lo) * 1.3) < 1e-6, 'the span is our fitted span');
    controller.leave();
    assert.equal(heat.modeCalls[heat.modeCalls.length - 1]!.view.p0, 100);
    assert.equal(heat.modeCalls[heat.modeCalls.length - 1]!.view.p1, 120);
  } finally { follow.fakes.restore(); useClocks(() => performance.now(), () => Date.now()); }
});

test('a borrowed reference series or no candle in the window gets the time zoom only, never a price fit', () => {
  const borrowed = priceSetup({ seriesInstrument: 'binance:BTCUSDT:spot' });
  try {
    borrowed.store.set({ candles: [candle(AT, 105, 120)] });
    borrowed.controller.toggle();
    const call = borrowed.heat.modeCalls[0]!;
    assert.equal(call.view.p0, 100);
    assert.equal(call.view.p1, 120);
    const calls = borrowed.heat.modeCalls.length;
    borrowed.store.set({ candles: [candle(AT, 105, 130), candle(AT + TF, 106, 140)] });
    assert.equal(borrowed.heat.modeCalls.length, calls, 'a borrowed series never fits the price later');
    borrowed.controller.leave();
  } finally { borrowed.fakes.restore(); }

  const empty = priceSetup();
  try {
    empty.store.set({ candles: [candle(AT + 20 * TF, 1, 2)] });
    empty.controller.toggle();
    const call = empty.heat.modeCalls[0]!;
    assert.equal(call.view.p0, 100, 'no candle in the target window: price stays as it was');
    assert.equal(call.view.p1, 120);
    empty.controller.leave();
  } finally { empty.fakes.restore(); }
});

test('late candles fit the price once, not on every tick, and a timeframe change refits both axes', () => {
  const env = priceSetup({ candles: [] });
  try {
    const { store, heat, controller } = env;
    controller.toggle();
    assert.equal(controller.active(), true);
    const entered = heat.modeCalls[0]!;
    assert.equal(entered.view.p0, 100, 'no candles yet: time only');
    assert.equal(entered.view.p1, 120);
    const calls = heat.modeCalls.length;

    store.set({ candles: [candle(AT, 105, 110), candle(AT + TF, 108, 120)] });
    assert.equal(heat.modeCalls.length, calls + 1, 'first own candles fit the price once');
    const fitted = heat.modeCalls[heat.modeCalls.length - 1]!;
    const pad = (120 - 105) * 0.15;
    assert.ok(Math.abs(fitted.view.p0 - (105 - pad)) < 1e-6 && Math.abs(fitted.view.p1 - (120 + pad)) < 1e-6);
    assert.equal(fitted.view.t0, entered.view.t0, 'time window kept on the late price fit');
    assert.equal(fitted.view.t1, entered.view.t1);

    store.set({ candles: [candle(AT, 90, 130), candle(AT + TF, 90, 130)] });
    assert.equal(heat.modeCalls.length, calls + 1, 'later live ticks never refit the price');

    // A timeframe change refits the time zoom; the candles still belong to the old timeframe until the new ones arrive.
    store.set({ timeframe: '15m' });
    const timeRefit = heat.modeCalls[heat.modeCalls.length - 1]!;
    assert.ok(Math.abs((timeRefit.view.t1 - timeRefit.view.t0) - 412 / (numberSlotWidth('medium', SIGNAL_END_PIECE_PX) + AUTO_WIDTH_MARGIN_PX) * 900_000) < 1, 'new timeframe span');
    assert.equal(heat.modeCalls.length, calls + 2);
    store.set({ candles: [candle(AT, 200, 210), candle(AT + 900_000, 205, 220)], candlesTimeframe: '15m' });
    const priceRefit = heat.modeCalls[heat.modeCalls.length - 1]!;
    const pad2 = (220 - 200) * 0.15;
    assert.ok(Math.abs(priceRefit.view.p0 - (200 - pad2)) < 1e-6 && Math.abs(priceRefit.view.p1 - (220 + pad2)) < 1e-6, 'price fits the new timeframe candles');
    const after = heat.modeCalls.length;
    store.set({ candles: [candle(AT, 1, 2), candle(AT + 900_000, 1, 2)] });
    assert.equal(heat.modeCalls.length, after, 'the refit is one shot too');

    // Candles of the wrong timeframe at entering wait for the right ones (one shot).
    controller.leave();
  } finally { env.fakes.restore(); }

  const mismatch = priceSetup({ candles: [candle(AT, 105, 110)], candlesTimeframe: '5m', timeframe: '1h' });
  try {
    mismatch.store.set({ candlesTimeframe: '5m' });
    mismatch.controller.toggle();
    assert.equal(mismatch.heat.modeCalls[0]!.view.p0, 100, 'candles of another timeframe are not used');
    const calls = mismatch.heat.modeCalls.length;
    mismatch.store.set({ candles: [candle(AT, 105, 115)], candlesTimeframe: '1h' });
    assert.equal(mismatch.heat.modeCalls.length, calls + 1, 'then the right timeframe fits once');
    const pad = (115 - 105) * 0.15;
    const call = mismatch.heat.modeCalls[mismatch.heat.modeCalls.length - 1]!;
    assert.ok(Math.abs(call.view.p0 - (105 - pad)) < 1e-6 && Math.abs(call.view.p1 - (115 + pad)) < 1e-6);
    mismatch.store.set({ candles: [candle(AT, 80, 160)] });
    assert.equal(mismatch.heat.modeCalls.length, calls + 1, 'no further price fits');
    mismatch.controller.leave();
  } finally { mismatch.fakes.restore(); }
});

// ---- T15 rework (items 2,3,4,5,9,12) ---------------------------------------------------------------------------------------

test('2: a layout applied inside the mode keeps its explicit candle levels and number size even when equal to the mode', async () => {
  const fakes = installFakes({ width: 1400, height: 900 });
  try {
    const store = new RealStore(initialState(false, false));
    store.set({ show: { ...store.state.show, footprint: false, stats: false }, footprint: { ...store.state.footprint, candlePoc: false, candleValue: false } });
    await Promise.resolve();
    const heat = new FakeHeat(), dock = new FakeDock();
    const controller = createFootprintModeRuntime({ store, dock: dock as unknown as Dock, heat: heat as unknown as HeatPane, refreshPanel: () => {} }, { storage: fakes.storage, session: fakes.session, now: () => AT, pageId: 'layout-reg' });
    controller.toggle();
    assert.equal(controller.active(), true);
    assert.equal(store.state.footprint.candlePoc, true);
    assert.equal(store.state.footprint.candleValue, true);
    assert.equal(store.state.footprint.numberSize, 'medium');
    const actions = new LayoutActions(store, {
      arrangement: () => ({ order: ['heat', 'bars'], heights: {}, sideW: 420, flowW: 300 }), apply: () => {},
      defaults: () => ({ order: ['heat', 'bars'], heights: {}, sideW: 420, flowW: 300 }), swapSides: () => {}, env: () => ({ width: 1400, height: 900 }),
    });
    actions.applySaved({
      name: 'Explicit footprint', savedAt: AT, panes: { order: ['heat', 'bars'], heights: {}, sideW: 420, flowW: 300 },
      settings: readSettings({ show: { footprint: true }, footprint: { candlePoc: true, candleValue: true, numberSize: 'medium' } }),
    });
    await Promise.resolve(); await Promise.resolve();
    assert.equal(controller.active(), false);
    assert.equal(store.state.footprint.candlePoc, true, 'layout explicit candlePoc stands');
    assert.equal(store.state.footprint.candleValue, true, 'layout explicit candleValue stands');
    assert.equal(store.state.footprint.numberSize, 'medium', 'layout explicit numberSize stands');
    controller.destroy();
  } finally { fakes.restore(); }
});

test('3: on a wide touch tablet (desktop layout, compact toolbar) a visible FP* toolbar control enters and leaves', () => {
  const env = setup({ width: 1180, height: 820, dense: true, compactDom: true });
  try {
    assert.equal(layoutMode(), 'desktop');
    const doc = globalThis.document as unknown as { querySelector: (s: string) => FakeElement | null; activeElement: FakeElement | null };
    const bar = doc.querySelector('.toolbar .tb-bar');
    assert.ok(bar, 'compact toolbar exists');
    const fpBar = () => doc.querySelector('.toolbar .tb-bar')!.all().find(el => el.classList.contains('rtb-fp-bar'));
    const button = fpBar();
    assert.ok(button, 'FP control is mounted in the compact toolbar');
    assert.equal(button!.textContent, 'FP*', 'shows its visible FP* label');
    assert.equal(button!.getAttribute('aria-label'), 'Footprint mode', 'stable accessible name');
    assert.equal(button!.getAttribute('aria-pressed'), 'false');
    button!.click();
    assert.equal(env.controller.active(), true);
    assert.equal(button!.getAttribute('aria-pressed'), 'true');
    assert.equal(button!.getAttribute('aria-label'), 'Footprint mode', 'accessible name stays stable');
    assert.equal(button!.dataset.state, 'on');
    // Rebuild the compact bar while the FP key holds focus: it comes back focused.
    button!.focus();
    assert.equal(doc.activeElement, button);
    const toolbar = doc.querySelector('.toolbar')!;
    const nextBar = new FakeElement('div'); nextBar.className = 'tb-bar';
    const spacer = new FakeElement('div'); spacer.className = 'spacer'; nextBar.append(spacer);
    bar!.remove(); toolbar.append(nextBar);
    triggerMutation(toolbar);
    const again = fpBar();
    assert.ok(again, 'FP control reattached after toolbar rebuild');
    assert.equal(doc.activeElement, again, 'focus survives the rebuild');
    assert.equal(again!.dataset.state, 'on', 'pressed state survives the rebuild');
    again!.click();
    assert.equal(env.controller.active(), false);
  } finally { env.fakes.restore(); }
  const phone = setup({ width: 390, height: 844 });
  try {
    const doc = globalThis.document as unknown as { querySelector: (s: string) => FakeElement | null };
    assert.equal(doc.querySelector('.rtb-fp-bar'), null, 'no duplicated toolbar control on a phone');
  } finally { phone.fakes.restore(); }
});

test('4: entering selects the liquidity layer and leaving restores the person layer unless changed inside', async () => {
  const env = setup({ width: 1400, height: 900, initial: { layer: 'liquidation' } });
  try {
    const { store, controller } = env;
    controller.toggle();
    assert.equal(store.state.layer, 'liquidity', 'mode shows resting-order heat');
    controller.leave();
    assert.equal(store.state.layer, 'liquidation', 'person layer restored');
    controller.toggle();
    assert.equal(store.state.layer, 'liquidity');
    store.set({ layer: 'liquidation' });
    controller.leave();
    assert.equal(store.state.layer, 'liquidation', 'a change made inside the mode stands');
  } finally { env.fakes.restore(); }
  const fakes = installFakes({ width: 1400, height: 900 });
  try {
    const store = new RealStore(initialState(false, false));
    store.set({ layer: 'liquidation', show: { ...store.state.show, footprint: false, stats: false } });
    const heat = new FakeHeat(), dock = new FakeDock();
    const controller = createFootprintModeRuntime({ store, dock: dock as unknown as Dock, heat: heat as unknown as HeatPane, refreshPanel: () => {} }, { storage: fakes.storage, session: fakes.session, now: () => AT, pageId: 'layer-layout' });
    controller.toggle();
    assert.equal(store.state.layer, 'liquidity');
    const actions = new LayoutActions(store, {
      arrangement: () => ({ order: ['heat', 'bars'], heights: {}, sideW: 420, flowW: 300 }), apply: () => {},
      defaults: () => ({ order: ['heat', 'bars'], heights: {}, sideW: 420, flowW: 300 }), swapSides: () => {}, env: () => ({ width: 1400, height: 900 }),
    });
    actions.applySaved({ name: 'Liquidity layout', savedAt: AT, panes: { order: ['heat', 'bars'], heights: {}, sideW: 420, flowW: 300 }, settings: readSettings({ layer: 'liquidity', show: { footprint: true } }) });
    await Promise.resolve(); await Promise.resolve();
    assert.equal(controller.active(), false);
    assert.equal(store.state.layer, 'liquidity', 'a layout layer stands even when equal to the mode value');
    controller.destroy();
  } finally { fakes.restore(); }
});

test('5: entering and following live leaves room for the whole slot of the candle under way', () => {
  const TF = 3_600_000, now = 1_700_000_000_000, start = Math.floor(now / TF) * TF;
  useClocks(() => 0, () => now);
  const env = setup({ width: 1400, height: 900, initial: { followLive: true } });
  try {
    env.controller.toggle();
    const call = env.heat.modeCalls[0]!;
    assert.ok(call.view.t1 >= start + TF - 1e-6, `right edge covers the live candle slot (${call.view.t1 - (start + TF)})`);
    assert.ok(call.view.t0 <= start + 1e-6, 'left edge keeps the candle start');
    // While following live later in the same candle, the mode helper sets the right edge fresh from the candle slot.
    setFootprintModeHeat(1);
    resetFootprintModeLiveFollow();
    const view = { t0: call.view.t0, t1: call.view.t1 };
    const nextNow = start + TF * 0.5;
    view.t1 = nextNow + 0.05 * TF;
    footprintModeLiveFollow(view, nextNow, TF, false);
    assert.ok(view.t1 >= start + TF - 1e-6, 'corrected view covers the whole slot');
    assert.ok(Math.abs(view.t1 - (start + TF + TF * 0.04)) < 1e-6, 'right edge is the fresh candle end plus pad');
    const src = fs.readFileSync('src/app/panes/heat-pane.ts', 'utf8');
    assert.equal((src.match(/footprintModeLiveFollow\(/g) ?? []).length, 1, 'one marked follow hook in heat-pane');
  } finally { env.fakes.restore(); useClocks(() => performance.now(), () => Date.now()); setFootprintModeHeat(null); }
});

test('9: the ordinary Number size control inside the mode edits the mode preference, never leaking outside', () => {
  const env = setup({ width: 1400, height: 900, initial: { footprint: {} } });
  try {
    const { store, controller } = env;
    const fp = (): Record<string, unknown> => store.state.footprint as Record<string, unknown>;
    assert.equal(applyFootprintNumberSize(store as unknown as Store, 'large'), false, 'outside the mode it edits the person setting');
    assert.equal(fp().numberSize, 'large');
    assert.equal(controller.state().numberSize, 'medium', 'mode preference untouched outside');
    applyFootprintNumberSize(store as unknown as Store, 'normal');
    assert.equal(Object.prototype.hasOwnProperty.call(fp(), 'numberSize'), false);
    controller.toggle();
    assert.equal(fp().numberSize, 'medium');
    assert.equal(applyFootprintNumberSize(store as unknown as Store, 'large'), true, 'inside the mode it edits the mode preference');
    assert.equal(controller.state().numberSize, 'large');
    assert.equal(fp().numberSize, 'large');
    controller.leave();
    assert.equal(Object.prototype.hasOwnProperty.call(fp(), 'numberSize'), false, 'outside setting restored, not leaked');
    controller.toggle();
    assert.equal(fp().numberSize, 'large', 'mode preference kept for the next entry');
  } finally { env.fakes.restore(); }
});

test('1: changing theme while in the mode updates the derived heat strength at once', () => {
  const env = setup({ width: 1400, height: 900, initial: { theme: 'daylight' } });
  try {
    env.controller.toggle();
    const day = modeHeatStrength(paletteOf('daylight'), 'soft');
    assert.ok(Math.abs((footprintModeHeat() ?? -1) - day) < 1e-9, 'daylight strength applied');
    assert.equal(env.heat.root.style.getPropertyValue('--rtb-fp-heat'), String(day));
    env.store.set({ theme: 'bluemode' });
    const blue = modeHeatStrength(paletteOf('bluemode'), 'soft');
    assert.ok(blue !== day, 'blue-tinted theme needs its own derived strength');
    assert.ok(Math.abs((footprintModeHeat() ?? -1) - blue) < 1e-9, 'theme change updates strength at once');
    assert.equal(env.heat.root.style.getPropertyValue('--rtb-fp-heat'), String(blue));
    env.controller.leave();
    assert.equal(env.heat.root.style.getPropertyValue('--rtb-fp-heat'), '', 'leaving clears the mode heat variable');
  } finally { env.fakes.restore(); }
});

test('A: exactly the heat canvas is marked for the mode opacity even with .map-tools first, and after a canvas fallback replacement', () => {
  const env = setup({ width: 1400, height: 900 });
  try {
    const root = env.heat.root;
    assert.equal(root.children[0], env.heat.tools, 'map-tools is first child, before the heat canvas');
    const canvases = root.all().filter(el => el.tagName === 'CANVAS');
    assert.ok(canvases.length >= 2, 'heat and dust canvases exist');
    assert.ok(env.heat.heatCanvas.classList.contains('rtb-fp-heat-canvas'));
    assert.equal(canvases.filter(c => c.classList.contains('rtb-fp-heat-canvas')).length, 1, 'exactly one canvas marked');
    for (const c of canvases) if (c !== env.heat.heatCanvas) assert.equal(c.classList.contains('rtb-fp-heat-canvas'), false, 'other canvases are not marked');
    env.controller.toggle();
    assert.equal(root.style.getPropertyValue('--rtb-fp-heat'), String(modeHeatStrength(paletteOf('daylight'), 'soft')));
    const nonHeat = [...canvases].filter(c => c !== env.heat.heatCanvas);
    for (const c of nonHeat) assert.equal(c.classList.contains('rtb-fp-heat-canvas'), false, 'no mode opacity class on other canvases');
    // WebGL -> 2D fallback replaces the canvas node; the runtime re-marks the new heat canvas.
    const replacement = new FakeElement('canvas'); replacement.className = 'fallback';
    env.heat.heatCanvas.remove(); root.append(replacement);
    env.heat.gl.canvas = replacement; env.heat.heatCanvas = replacement;
    triggerMutation(root);
    const marked = root.all().filter(el => el.classList.contains('rtb-fp-heat-canvas'));
    assert.deepEqual(marked, [replacement], 'replacement heat canvas is the one marked');
    for (const c of root.all().filter(el => el.tagName === 'CANVAS' && el !== replacement)) assert.equal(c.classList.contains('rtb-fp-heat-canvas'), false);
    env.controller.leave();
  } finally { env.fakes.restore(); }
  const css = fs.readFileSync('src/rtb/mode/footprint-mode.css', 'utf8');
  assert.match(css, /\.pane\.heat\.rtb-fp-active \.rtb-fp-heat-canvas \{ opacity: var\(--rtb-fp-heat, 1\); \}/);
  assert.ok(!css.includes('canvas:first-child'), 'no child-order selector');
  assert.ok(!css.includes(':has('), 'no :has() selector');
});

test('T: a panes-only layout in the mode restores the person\'s switches after normalization drops false (signals, zones, candle levels, number size)', async () => {
  const beforeFootprint = {
    ...readSettings({}).footprint, signalExhaustion: true, signalUnusual: false, signalOrders: true, signalPocPath: true,
    candlePoc: true, candleValue: false, zones: false, nakedPoc: true, numberSize: 'large' as const,
  };
  const before = readSettings({ footprint: beforeFootprint }).footprint;
  const expected = (fp: unknown): Record<string, unknown> => {
    const s = readSettings({ footprint: fp }).footprint as unknown as Record<string, unknown>;
    return {
      signalExhaustion: s.signalExhaustion === true, signalUnusual: s.signalUnusual === true,
      signalOrders: s.signalOrders === true, signalPocPath: s.signalPocPath === true,
      candlePoc: s.candlePoc === true, candleValue: s.candleValue === true, zones: s.zones === true, nakedPoc: s.nakedPoc === true,
      numberSize: s.numberSize ?? 'normal',
    };
  };
  const want = { signalExhaustion: true, signalUnusual: false, signalOrders: true, signalPocPath: true, candlePoc: true, candleValue: false, zones: false, nakedPoc: true, numberSize: 'large' };
  assert.deepEqual(expected(before), want, 'normalized snapshot before entering');
  const fakes = installFakes({ width: 1400, height: 900 });
  try {
    const store = new RealStore(initialState(false, false));
    store.set({ show: { ...store.state.show, footprint: false, stats: false }, footprint: before });
    await Promise.resolve();
    const heat = new FakeHeat(), dock = new FakeDock();
    const controller = createFootprintModeRuntime({ store, dock: dock as unknown as Dock, heat: heat as unknown as HeatPane, refreshPanel: () => {} }, { storage: fakes.storage, session: fakes.session, now: () => AT, pageId: 't-layout-restore' });
    controller.setSettings({ signals: false, candleLevels: false, zonesPoc: false, numberSize: 'normal' });
    controller.toggle();
    assert.equal(controller.active(), true);
    const entered = expected(store.state.footprint);
    assert.equal(entered.signalOrders, false, 'mode signals off applied (raw false drops to absent)');
    assert.equal(entered.candlePoc, false); assert.equal(entered.zones, false); assert.equal(entered.numberSize, 'normal');
    const actions = new LayoutActions(store, {
      arrangement: () => ({ order: ['heat', 'bars'], heights: {}, sideW: 420, flowW: 300 }), apply: () => {},
      defaults: () => ({ order: ['heat', 'bars'], heights: {}, sideW: 420, flowW: 300 }), swapSides: () => {}, env: () => ({ width: 1400, height: 900 }),
    });
    actions.applySaved({ name: 'Panes only restore', savedAt: AT, panes: { order: ['heat', 'bars'], heights: {}, sideW: 420, flowW: 300 }, settings: { show: { footprint: true } } as never });
    await Promise.resolve(); await Promise.resolve();
    assert.equal(controller.active(), false, 'panes-only layout leaves the mode');
    assert.deepEqual(expected(store.state.footprint), want, 'every switch and number size returns from the snapshot');
    controller.destroy();
  } finally { fakes.restore(); }

  // Reload inside the mode follows the same normalized comparison on boot restore.
  const snapshot = modeSnapshotOf({ show: { footprint: true, stats: true }, barStats: ['vol'], footprint: before } as unknown as Parameters<typeof modeSnapshotOf>[0], VIEW, true, AT, PLACE);
  const entered = enter(updateModeSettings(defaultModeState(), { signals: false, candleLevels: false, zonesPoc: false, numberSize: 'normal' }), snapshot, { plotW: 1400, tfMs: 3_600_000, phonePortrait: false, dpr: 1 });
  const loaded = readModeState(JSON.parse(JSON.stringify(modeStateToJson(entered.state))) as unknown);
  const modeApplied = { ...before, signalExhaustion: undefined, signalUnusual: undefined, signalOrders: undefined, signalPocPath: undefined, candlePoc: false, candleValue: false, zones: false, nakedPoc: false };
  delete (modeApplied as Record<string, unknown>).numberSize;
  const store = fakeStore({ show: { footprint: true, stats: true, bubbles: false }, liquidations: { on: false }, barStats: ['delta', 'cvd', 'vol'], footprint: modeApplied });
  restoreModeAfterBoot({ store: store as unknown as Store, heat: new FakeHeat() as unknown as HeatPane }, loaded, AT + 1000, PLACE);
  assert.deepEqual(expected(store.state.footprint), want, 'boot restore gives the normalized switches and number size back');
});


// ---- Upstream merge: new dock (More, order, default, returning), Macro rest, Skiron layer and liquidations near ----------

test('new dock: FP tab mounts after Map before the other views, More stays, default unchanged, FP not under More, its entry needs no switch, returning keeps the saved tab', () => {
  const fakes = installFakes();
  try {
    // A saved tab from before (flow) is kept; show switches default-like for the dock.
    const storage = fakes.storage; storage.setItem('hlm-dock-tab-v4', 'flow');
    const store = new FakeStore({
      show: { footprint: false, stats: false, bubbles: true, cvd: true, book: true, depth: false, oi: false, delta: false, ls: false, script: false, liq: false, tape: false, profile: true },
      barStats: ['vol'], timeframe: '1h', followLive: false, marketId: 'binance:BTCUSDT:perp', layer: 'liquidity', theme: 'daylight', footprint: {}, liquidations: { on: true, near: true },
    });
    const heat = new FakeHeat();
    const buttons = new Map<string, FakeElement>();
    class NewDock {
      root = new FakeElement('nav'); ink = new FakeElement('i'); tab = 'map'; savedTab: string | null = null;
      onChange: (tab: string) => void = () => {}; #wanted = 'flow'; #show: Record<string, unknown> = {};
      readonly more = new FakeElement('button');
      constructor() {
        this.more.className = 'dock-more'; this.more.dataset.more = '1';
        for (const spec of REAL_DOCK_TABS) { const b = new FakeElement('button'); b.dataset.tab = spec.id; b.setAttribute('role', 'tab'); this.root.append(b); buttons.set(spec.id, b); }
        this.root.append(this.more, this.ink);
        this.sync(store.state.show as unknown as Record<string, unknown>);
      }
      button(tab: string): FakeElement | null { return buttons.get(tab) ?? null; }
      show(tab: string): void { this.#wanted = tab; this.#apply(tab); }
      select(tab: string): void { const next = tab === this.tab && tab !== 'map' ? 'map' : tab; this.savedTab = next; storage.setItem('hlm-dock-tab-v4', next); this.#wanted = next; this.#apply(next); }
      sync(show: Record<string, unknown>): void {
        this.#show = show;
        const own = new Set(tabsFor(show as never)); const more = new Set(moreFor(show as never));
        for (const [id, b] of buttons) b.hidden = !own.has(id as never);
        this.more.hidden = !more.size;
        const wanted = own.has(this.#wanted as never) || more.has(this.#wanted as never) ? this.#wanted : DEFAULT_TAB;
        this.#apply(wanted);
      }
      #apply(tab: string): void {
        const changed = tab !== this.tab; this.tab = tab;
        for (const [id, b] of buttons) { const on = id === tab; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); }
        this.#moveInk(); if (changed) this.onChange(tab);
      }
      #moveInk(): void {
        const own = buttons.get(this.tab)!, fromMore = !own || own.hidden, on = fromMore ? this.more : own;
        if (!on || on.hidden || !on.offsetParent) return;
        this.ink.style.setProperty('--ink-at', `${on.offsetLeft}px`); this.ink.style.setProperty('--ink-len', `${on.offsetWidth}px`);
      }
    }
    const dock = new NewDock();
    store.subscribe((_s, changed) => { if (changed.has('show')) dock.sync(store.state.show as unknown as Record<string, unknown>); });
    const controller = createFootprintModeRuntime({ store: store as unknown as Store, dock: dock as unknown as Dock, heat: heat as unknown as HeatPane, refreshPanel: () => {} },
      { storage: fakes.storage, session: fakes.session, now: () => AT, pageId: 'new-dock' });
    assert.equal(DEFAULT_TAB, 'map');
    assert.equal(REAL_DOCK_TABS.some(t => (t.id as string) === 'fp'), false, 'FP is our own tab, not an upstream DockTab');
    assert.equal((moreFor(store.state.show as never) as string[]).includes('fp'), false, 'never under More');
    const tabs = dock.root.all().filter(el => el.dataset.tab !== undefined).map(el => el.dataset.tab!);
    assert.equal(tabs[0], 'map');
    assert.equal(tabs[1], 'fp', 'FP comes right after Map');
    assert.ok(tabs.indexOf('flow') > tabs.indexOf('fp'), 'and before the other views');
    const fp = dock.root.querySelector('button[data-tab="fp"]')!;
    assert.ok(fp && !fp.hidden, 'FP entry has no pane switch and is visible with the footprint off');
    assert.equal(dock.root.children[dock.root.children.indexOf(dock.more) - 1] !== dock.ink, true);
    assert.equal(dock.root.children.indexOf(dock.more), dock.root.children.indexOf(dock.ink) - 1, 'More stays the last key before the ink');
    assert.equal(dock.tab, 'flow', 'the saved tab is opened, not reset by our tab');
    storage.setItem('hlm-dock-tab-v4', 'flow');
    fp.click();
    assert.equal(controller.active(), true);
    assert.equal(fp.classList.contains('on'), true);
    assert.equal(dock.tab, 'map', 'entering keeps the dock on Map');
    assert.equal(storage.getItem('hlm-dock-tab-v4'), 'flow', 'entering never overwrites the saved tab');
    // Leaving to a tab under More puts the mark on More, not on the hidden tab button or FP.
    dock.select('oi');
    assert.equal(controller.active(), false);
    assert.equal(dock.tab, 'oi');
    assert.equal(dock.root.children.indexOf(dock.more) >= 0, true);
    assert.equal(dock.ink.style.getPropertyValue('--ink-at'), `${dock.more.offsetLeft}px`, 'the ink follows More for a More tab');
    assert.equal(dock.ink.style.getPropertyValue('--ink-len'), `${dock.more.offsetWidth}px`);
    assert.equal(storage.getItem('hlm-dock-tab-v4'), 'oi');
    // Returning: what was saved is still what a phone opens on; keepOldTab still reads the Tape flag.
    const old: Record<string, string> = { 'hlm-dock-tab-v4': 'candle' };
    assert.equal(keepOldTab({ getItem: k => old[k] ?? null, setItem: (k, v) => { old[k] = v; } }, true, true), true);
    controller.destroy();
  } finally { fakes.restore(); }
});

test('Macro view: the mode, its tab and observers rest while Macro shows and come back on return; mode stays active; panel/footprint alerts keep running', () => {
  const env = setupDom();
  try {
    const { dock, store, controller, heat, fakes } = env;
    controller.toggle();
    const fp = dock.button('fp')!;
    assert.equal(controller.active(), true);
    assert.equal(heat.modeCalls.length, 1);
    // Macro enters as ViewSwitch does: dataset then changed -> dock.onChange.
    (fakes.html.dataset as Record<string, string>).view = 'macro';
    dock.onChange('map');
    assert.equal(controller.active(), true, 'the mode is kept while Macro shows');
    assert.equal(fp.classList.contains('on'), true, 'the tab keeps its state for the return');
    layoutReads = 0; dock.ink.style.writes = 0; const invalidates = heat.invalidates, calls = heat.modeCalls.length;
    const paletteBefore = heat.root.style.getPropertyValue('--rtb-fp-heat');
    triggerResize(heat.root); triggerResize(dock.root);
    store.set({ theme: 'terminal' });
    assert.ok(layoutReads <= 3, `our dock observer rests while Macro shows (only the dock's own resize read: ${layoutReads})`);
    assert.equal(heat.invalidates, invalidates, 'no map redraw asked while Macro shows');
    assert.equal(heat.modeCalls.length, calls, 'no view refit while Macro shows');
    assert.equal(heat.root.style.getPropertyValue('--rtb-fp-heat'), paletteBefore);
    // Back to Live: the runtime wakes and catches up with the theme and the mark.
    delete (fakes.html.dataset as Record<string, string>).view;
    dock.onChange('map');
    assert.equal(controller.active(), true);
    assert.equal(heat.invalidates > invalidates, true, 'the map is asked to draw again on return');
    assert.equal(heat.root.style.getPropertyValue('--rtb-fp-heat'), String(modeHeatStrength(paletteOf('terminal'), 'soft')), 'the changed theme is picked up');
    assert.equal(dock.ink.style.getPropertyValue('--ink-at'), inkAt(dock, 'fp'), 'the mark is back on FP');
    triggerResize(dock.root);
    assert.equal(dock.ink.style.getPropertyValue('--ink-at'), inkAt(dock, 'fp'));
    // Footprint alerts keep running while Macro shows, as upstream's panel alerts and Argus do.
    const main = fs.readFileSync('src/app/main.ts', 'utf8');
    const canRun = main.split('\n').find(line => line.includes('canRun:')) ?? '';
    assert.ok(!canRun.includes('inMacro'), 'footprint alerts do not stop for Macro');
    assert.match(canRun, /canRun: \(\) => store\.state\.sounds\.on \|\| alerts\.out\?\.sends\('footprint'\) === true/);
    controller.leave();
  } finally { env.fakes.restore(); }
});

test('Skiron layer is restored after the mode, and the liquidations zoomed-in-only setting is left alone', () => {
  const env = setup({ width: 1400, height: 900, initial: { layer: 'skiron', liquidations: { on: true, near: false } } });
  try {
    const { store, controller } = env;
    controller.toggle();
    assert.equal(store.state.layer, 'liquidity', 'the mode shows resting-order heat');
    assert.equal(store.state.liquidations.on, false, 'chart liquidation marks off in the mode');
    assert.equal(store.state.liquidations.near, false, 'the near setting is not touched');
    controller.leave();
    assert.equal(store.state.layer, 'skiron', 'the person Skiron layer comes back');
    assert.equal(store.state.liquidations.on, true);
    assert.equal(store.state.liquidations.near, false);
  } finally { env.fakes.restore(); }
});

test('My data carries our mode settings key in a whole backup and restore', () => {
  assert.equal(backedKey('hlm-footprint-mode-v1'), true);
  const items: Record<string, string> = { 'hlm-app-v2': '{}', 'hlm-footprint-mode-v1': '{"heatBehind":"faint","active":false,"snapshot":null}' };
  const storage = { length: Object.keys(items).length, key: (i: number) => Object.keys(items)[i] ?? null, getItem: (k: string) => items[k] ?? null };
  assert.equal(collectItems(storage)['hlm-footprint-mode-v1'], items['hlm-footprint-mode-v1']);
  const file = backupFile(items, AT);
  const read = readBackup(file);
  assert.ok('items' in read && read.items['hlm-footprint-mode-v1'] === items['hlm-footprint-mode-v1']);
});

test('the mode live margin keeps at least the map liveShare room (new phone lanes and margins)', () => {
  const env = setup({ width: 390, height: 844, initial: { followLive: true } });
  try {
    const { heat, controller } = env;
    heat.plotW = 322;
    const share = liveShare(3, 322, true);
    (heat as unknown as { modeLiveShare: () => number }).modeLiveShare = () => share;
    controller.toggle();
    assert.equal(controller.active(), true);
    const call = heat.modeCalls[0]!;
    const span = call.view.t1 - call.view.t0;
    assert.ok(call.liveMargin >= span * share - 1e-6, `liveMargin ${call.liveMargin} keeps room for the lanes (${span * share})`);
    assert.equal(call.view.t1 - call.view.t0, span);
    controller.leave();
  } finally { env.fakes.restore(); }
});


test('2: the saved BTC liquidation/skiron layer survives entering, leaving, a reload in the mode and a coin change in it', async () => {
  const fakes = installFakes({ width: 1400, height: 900 });
  const flush = async (n = 8): Promise<void> => { for (let i = 0; i < n; i++) await Promise.resolve(); };
  const savedLayer = (): unknown => (JSON.parse(fakes.storage.getItem('hlm-app-v2') ?? '{}') as { layer?: unknown }).layer;
  const runtime = (store: RealStore, pageId: string) => createFootprintModeRuntime({ store, dock: new FakeDock() as unknown as Dock, heat: new FakeHeat() as unknown as HeatPane, refreshPanel: () => {} }, { storage: fakes.storage, session: fakes.session, now: () => AT, pageId });
  try {
    // BTC: Liquidation heat map chosen, then the mode entered and left.
    const btc = new RealStore(initialState(false, false), true);
    btc.set({ layer: 'liquidation' }); await flush();
    assert.equal(savedLayer(), 'liquidation');
    const c1 = runtime(btc, 'layer-A');
    c1.toggle(); await flush();
    assert.equal(c1.active(), true);
    assert.equal(savedLayer(), 'liquidation', 'entering the mode keeps the saved liquidation choice');
    c1.leave(); await flush();
    assert.equal(savedLayer(), 'liquidation', 'leaving keeps the saved liquidation choice');
    assert.equal(btc.state.layer, 'liquidation');
    c1.toggle(); await flush();
    assert.equal(savedLayer(), 'liquidation', 'active again');
    c1.destroy();
    // Reload inside the mode (same page id/session): the next page restores outside and keeps the saved choice.
    const reloaded = new RealStore(initialState(false, false), true);
    await flush();
    assert.equal(savedLayer(), 'liquidation');
    const c2 = runtime(reloaded, 'layer-A'); await flush();
    assert.equal(c2.active(), false, 'reload inside the mode restores outside');
    assert.equal(savedLayer(), 'liquidation', 'saved liquidation survives a reload inside the mode');
    assert.equal(reloaded.state.layer, 'liquidation');
    // Coin change in the mode (ETH has no liquidation heat map; the Store maps the drawn layer to liquidity).
    c2.toggle(); await flush();
    assert.equal(c2.active(), true);
    c2.destroy();
    const eth = new RealStore(initialState(false, false), false);
    await flush();
    assert.equal(eth.state.layer, 'liquidity', 'ETH draws liquidity');
    const c3 = runtime(eth, 'layer-A'); await flush();
    assert.equal(c3.active(), false);
    assert.equal(savedLayer(), 'liquidation', 'saved liquidation survives a coin change inside the mode');
    c3.destroy();

    // Skiron while its pass is still loading (not offered yet): the saved skiron survives enter/leave/reload/coin change.
    btc.set({ layer: 'skiron' }); await flush();
    assert.equal(savedLayer(), 'skiron');
    assert.equal(btc.state.layer, 'liquidity');
    const c4 = runtime(btc, 'layer-B');
    c4.toggle(); await flush();
    assert.equal(c4.active(), true);
    assert.equal(savedLayer(), 'skiron', 'entering keeps saved skiron while its pass is loading');
    c4.leave(); await flush();
    assert.equal(savedLayer(), 'skiron', 'leaving keeps saved skiron');
    c4.toggle(); await flush();
    assert.equal(savedLayer(), 'skiron');
    c4.destroy();
    const skReload = new RealStore(initialState(false, false), true);
    await flush();
    const c5 = runtime(skReload, 'layer-B'); await flush();
    assert.equal(c5.active(), false);
    assert.equal(savedLayer(), 'skiron', 'saved skiron survives a reload inside the mode');
    assert.equal(skReload.state.layer, 'liquidity');
    c5.toggle(); await flush(); c5.destroy();
    const skEth = new RealStore(initialState(false, false), false);
    await flush();
    const c6 = runtime(skEth, 'layer-B'); await flush();
    assert.equal(c6.active(), false);
    assert.equal(savedLayer(), 'skiron', 'saved skiron survives a coin change inside the mode');
    c6.destroy();
  } finally { fakes.restore(); }
});

test('6: opening straight in Macro and Macro failing back to Live clears resting and mounts the FP* entry', () => {
  const fakes = installFakes({ width: 1400, height: 900 });
  try {
    (fakes.html.dataset as Record<string, string>).view = 'macro';
    const store = fakeStore();
    const heat = new FakeHeat(), dock = new FakeDock();
    const controller = createFootprintModeRuntime({ store: store as unknown as Store, dock: dock as unknown as Dock, heat: heat as unknown as HeatPane, refreshPanel: () => {} },
      { storage: fakes.storage, session: fakes.session, now: () => AT, pageId: 'macro-fail' });
    assert.equal(heat.root.all().find(el => el.classList.contains('rtb-fp-tool')), undefined, 'no FP* mounted while the page starts in Macro');
    delete (fakes.html.dataset as Record<string, string>).view;
    triggerMutation(fakes.html);
    const tool = heat.root.all().find(el => el.classList.contains('rtb-fp-tool'));
    assert.ok(tool, 'FP* mounts when Macro falls back to Live without a dock.onChange call');
    assert.equal(tool!.dataset.state, 'off');
    controller.destroy();
  } finally { fakes.restore(); }
});

test('7: phone-landscape mode hides the Stats tab so the six remaining tabs fit the rail without scrolling', () => {
  const css = fs.readFileSync('src/rtb/mode/footprint-mode.css', 'utf8');
  assert.match(css, /html\[data-rtb-fp\]\[data-layout="phone-landscape"\] \.dock \.dock-tab\[data-tab="stats"\] \{ display: none; \}/);
  assert.ok(6 * 56 <= 343, 'Map, FP, Liq, Flow, Book and More at upstream 56 px fit the 343 px rail');
});

test('8: the mode heartbeat keeps beating while Macro rests it', async () => {
  let now = AT;
  const env = setup({ width: 390, height: 844, now: () => now });
  try {
    const { controller, dock, fakes } = env;
    const beat = (): unknown => (JSON.parse(fakes.storage.getItem('hlm-footprint-mode-v1') ?? '{}') as { beat?: unknown }).beat;
    controller.toggle(); await Promise.resolve();
    assert.equal(beat(), AT);
    assert.equal(fakes.intervals.size, 1, 'heartbeat running in the mode');
    (fakes.html.dataset as Record<string, string>).view = 'macro';
    dock.onChange('map');
    assert.equal(fakes.intervals.size, 1, 'heartbeat keeps running while Macro shows');
    now = AT + MODE_HEARTBEAT_MS;
    for (const timer of fakes.intervals.values()) timer.fn();
    assert.equal(beat(), AT + MODE_HEARTBEAT_MS, 'heartbeat wrote the owner beat while resting in Macro');
    delete (fakes.html.dataset as Record<string, string>).view;
    dock.onChange('map');
    controller.leave();
    controller.destroy();
    assert.equal(fakes.intervals.size, 0, 'leaving the mode stops the heartbeat');
  } finally { env.fakes.restore(); }
});


test('B: an Skiron offer while the mode holds the temporary layer changes nothing drawn; saved Skiron returns on leaving; without the mode it behaves as upstream', async () => {
  const fakes = installFakes({ width: 1400, height: 900 });
  const flush = async (n = 8): Promise<void> => { for (let i = 0; i < n; i++) await Promise.resolve(); };
  const savedLayer = (): unknown => (JSON.parse(fakes.storage.getItem('hlm-app-v2') ?? '{}') as { layer?: unknown }).layer;
  const runtime = (store: RealStore) => createFootprintModeRuntime({ store, dock: new FakeDock() as unknown as Dock, heat: new FakeHeat() as unknown as HeatPane, refreshPanel: () => {} }, { storage: fakes.storage, session: fakes.session, now: () => AT, pageId: 'skiron-offer' });
  try {
    const btc = new RealStore(initialState(false, false), true);
    btc.set({ layer: 'skiron' }); await flush();
    assert.equal(savedLayer(), 'skiron');
    assert.equal(btc.state.layer, 'liquidity');
    const c = runtime(btc);
    c.toggle(); await flush();
    assert.equal(c.active(), true);
    assert.equal(savedLayer(), 'skiron');
    assert.equal(btc.state.layer, 'liquidity');
    btc.offerSkiron(true); await flush();
    assert.equal(btc.state.layer, 'liquidity', 'the offer does not draw Skiron behind the footprint while the mode holds the layer');
    assert.equal(savedLayer(), 'skiron', 'saved Skiron stays');
    c.leave(); await flush();
    assert.equal(savedLayer(), 'skiron', 'saved Skiron stays after leaving');
    assert.equal(btc.state.layer, 'skiron', 'saved Skiron comes back on leaving');
    c.destroy();

    // A page that never uses the mode behaves exactly as upstream's offerSkiron.
    const plain = new RealStore(initialState(false, false), true);
    plain.set({ layer: 'skiron' }); await flush();
    assert.equal(plain.state.layer, 'liquidity');
    plain.offerSkiron(true); await flush();
    assert.equal(plain.state.layer, 'skiron');
  } finally { fakes.restore(); }
});

test('D: phone-landscape keeps More fixed at the rail end when Stats is an own tab', () => {
  const css = fs.readFileSync('src/rtb/mode/footprint-mode.css', 'utf8');
  assert.match(css, /html\[data-layout="phone-landscape"\] \.dock \.dock-more \{ position: sticky; bottom: 0; z-index: 2; background: var\(--panel\); \}/);
});
