import test from 'node:test';
import assert from 'node:assert/strict';
import type { Dock } from '../src/app/dock.ts';
import type { HeatPane } from '../src/app/panes/heat-pane.ts';
import { Store, initialState, readSettings, type AppState, type Settings } from '../src/app/store.ts';
import { Layout, type LayoutPane } from '../src/app/layout.ts';
import { LayoutActions } from '../src/app/layouts/actions.ts';
import { tableHeight } from '../src/app/panes/bar-stats.ts';
import { createFootprintModeRuntime, type FootprintModeController } from '../src/rtb/mode/footprint-mode-runtime.ts';
import { resizeBarStatsPaneOnRows, sizeBarStatsPaneAtBoot } from '../src/rtb/mode/footprint-mode-stats.ts';

const AT = 1_700_000_000_000;
const tick = async (n = 4): Promise<void> => { for (let i = 0; i < n; i++) await Promise.resolve(); };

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
  constructor(private readonly el: FakeElement) {}
  get flex(): string { return this.#values.get('flex') ?? ''; }
  set flex(value: string) {
    this.#values.set('flex', value);
    const m = /^0\s+0\s+(\d+(?:\.\d+)?)px$/.exec(value);
    if (m) this.el.height = Number(m[1]);
  }
  setProperty(name: string, value: string): void {
    if (name === 'flex') this.flex = value; else this.#values.set(name, String(value));
  }
  removeProperty(name: string): void {
    if (name === 'flex') { this.#values.delete(name); this.el.height = 0; } else this.#values.delete(name);
  }
  getPropertyValue(name: string): string { return this.#values.get(name) ?? ''; }
}

class FakeElement {
  children: FakeElement[] = [];
  parent: FakeElement | null = null;
  dataset: Record<string, string> = {};
  style = new FakeStyle(this);
  className = '';
  id = '';
  hidden = false;
  height = 0;
  width = 0;
  clientHeight = 0;
  clientWidth = 0;
  textContent = '';
  tabIndex = 0;
  attrs = new Map<string, string>();
  readonly classList = new FakeClassList(this);
  #listeners = new Map<string, Set<(event: unknown) => void>>();
  readonly tagName: string;
  constructor(tagName: string) { this.tagName = tagName.toUpperCase(); }
  get parentElement(): FakeElement | null { return this.parent; }
  get childrenCount(): number { return this.children.length; }
  get isConnected(): boolean { let cur: FakeElement | null = this; while (cur) { if (cur.tagName === 'HTML') return true; cur = cur.parent; } return false; }
  getBoundingClientRect(): { left: number; top: number; right: number; bottom: number; width: number; height: number } {
    return { left: 0, top: 0, right: this.width, bottom: this.height, width: this.width, height: this.height };
  }
  append(...nodes: (FakeElement | string)[]): void {
    for (const node of nodes) {
      if (typeof node === 'string') continue;
      if (node.parent) node.remove();
      node.parent = this; this.children.push(node);
    }
  }
  prepend(...nodes: (FakeElement | string)[]): void {
    const els = nodes.filter((n): n is FakeElement => typeof n !== 'string');
    for (const node of els) if (node.parent) node.remove();
    for (let i = els.length - 1; i >= 0; i--) { els[i]!.parent = this; this.children.unshift(els[i]!); }
  }
  insertBefore(node: FakeElement, ref: FakeElement | null): void {
    if (node.parent) node.remove();
    const i = ref ? this.children.indexOf(ref) : -1;
    node.parent = this;
    if (i < 0) this.children.push(node); else this.children.splice(i, 0, node);
  }
  replaceChildren(...nodes: FakeElement[]): void {
    for (const c of this.children) c.parent = null;
    this.children = [];
    this.append(...nodes);
  }
  remove(): void {
    if (!this.parent) return;
    const i = this.parent.children.indexOf(this);
    if (i >= 0) this.parent.children.splice(i, 1);
    this.parent = null;
  }
  after(node: FakeElement): void {
    if (!this.parent) return;
    if (node.parent) node.remove();
    const i = this.parent.children.indexOf(this);
    node.parent = this.parent; this.parent.children.splice(i + 1, 0, node);
  }
  before(node: FakeElement): void {
    if (!this.parent) return;
    if (node.parent) node.remove();
    const i = this.parent.children.indexOf(this);
    node.parent = this.parent; this.parent.children.splice(i, 0, node);
  }
  addEventListener(type: string, fn: (event: unknown) => void): void {
    let set = this.#listeners.get(type);
    if (!set) this.#listeners.set(type, set = new Set());
    set.add(fn);
  }
  removeEventListener(type: string, fn: (event: unknown) => void): void { this.#listeners.get(type)?.delete(fn); }
  dispatch(type: string, event: Record<string, unknown> = {}): void {
    const evt = { target: this, preventDefault() {}, stopPropagation() {}, ...event };
    for (const fn of [...(this.#listeners.get(type) ?? [])]) fn(evt);
  }
  click(): void { this.dispatch('click'); }
  insertAdjacentHTML(): void { /* the SVG is not parsed in this fake */ }
  setAttribute(name: string, value: string): void {
    this.attrs.set(name, String(value));
    if (name === 'class') this.className = String(value);
    if (name === 'id') this.id = String(value);
  }
  getAttribute(name: string): string | null { return name === 'class' ? this.className || null : this.attrs.get(name) ?? null; }
  removeAttribute(name: string): void { this.attrs.delete(name); }
  setPointerCapture(): void { /* none */ }
  releasePointerCapture(): void { /* none */ }
  focus(): void { /* none */ }
  blur(): void { /* none */ }
  all(): FakeElement[] {
    const out: FakeElement[] = [];
    const walk = (el: FakeElement): void => { for (const child of el.children) { out.push(child); walk(child); } };
    walk(this);
    return out;
  }
  querySelector(selector: string): FakeElement | null { return this.all().find(el => matches(el, selector)) ?? null; }
  querySelectorAll(selector: string): FakeElement[] { return this.all().filter(el => matches(el, selector)); }
}

function matches(el: FakeElement, raw: string): boolean {
  const selector = raw.trim();
  const buttonTab = /^button\[data-tab(?:="([^"]+)")?\]$/.exec(selector);
  if (buttonTab) return el.tagName === 'BUTTON' && el.dataset.tab !== undefined && (buttonTab[1] === undefined || el.dataset.tab === buttonTab[1]);
  if (selector.startsWith('.')) return el.classList.contains(selector.slice(1));
  if (/^[a-zA-Z]+$/.test(selector)) return el.tagName === selector.toUpperCase();
  return false;
}

interface FakeStorage extends Storage { data: Map<string, string> }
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

interface Env {
  storage: FakeStorage; session: FakeStorage;
  document: { documentElement: FakeElement; body: FakeElement; activeElement: FakeElement | null; createElement(tag: string): FakeElement; querySelector(selector: string): FakeElement | null; addEventListener(): void; removeEventListener(): void };
  restore: () => void;
}
interface FakeWindowLike {
  innerWidth: number; innerHeight: number; devicePixelRatio: number; localStorage: FakeStorage; sessionStorage: FakeStorage;
  addEventListener(): void; removeEventListener(): void;
  setTimeout(fn: () => void, ms?: number): number; clearTimeout(id: number): void;
  setInterval(fn: () => void, ms?: number): number; clearInterval(id: number): void;
}
function makeEnv(shared: { storage?: FakeStorage; session?: FakeStorage } = {}): Env {
  const storage = shared.storage ?? makeStorage(), session = shared.session ?? makeStorage();
  const html = new FakeElement('html'), body = new FakeElement('body');
  html.append(body);
  const document = {
    documentElement: html, body, activeElement: null as FakeElement | null,
    createElement: (tag: string) => new FakeElement(tag),
    querySelector: (_selector: string): FakeElement | null => null,
    addEventListener() { /* none */ }, removeEventListener() { /* none */ },
  };
  const win: FakeWindowLike = {
    innerWidth: 1366, innerHeight: 768, devicePixelRatio: 1, localStorage: storage, sessionStorage: session,
    addEventListener() { /* none */ }, removeEventListener() { /* none */ },
    setTimeout(fn: () => void, ms?: number) { const t = setTimeout(fn, ms ?? 0); t.unref?.(); return t as unknown as number; },
    clearTimeout(id: number) { clearTimeout(id); },
    setInterval() { return 0; }, clearInterval() { /* none */ },
  };
  const names = ['window', 'document', 'matchMedia', 'requestAnimationFrame', 'cancelAnimationFrame', 'getComputedStyle'] as const;
  const saved = names.map(name => Object.getOwnPropertyDescriptor(globalThis, name));
  const put = (name: string, value: unknown): void => { Object.defineProperty(globalThis, name, { value, configurable: true, writable: true }); };
  put('window', win);
  put('document', document);
  put('matchMedia', () => ({ matches: false, addEventListener() { /* none */ }, removeEventListener() { /* none */ } }));
  let raf = 0;
  put('requestAnimationFrame', (_fn: () => void) => ++raf);
  put('cancelAnimationFrame', () => { /* none */ });
  put('getComputedStyle', (el: FakeElement) => ({ minHeight: el.tagName === 'SECTION' ? '240px' : '0px', getPropertyValue: (name: string) => name === '--rail-w' ? '22px' : '' }));
  return {
    storage, session, document,
    restore: () => {
      for (let i = names.length - 1; i >= 0; i--) {
        const d = saved[i];
        if (d) Object.defineProperty(globalThis, names[i]!, d); else delete (globalThis as unknown as Record<string, unknown>)[names[i]!];
      }
    },
  };
}

class FakeHeat {
  root: FakeElement;
  plotW = 412; plotH = 540;
  view = { t0: AT, t1: AT + 3_600_000, p0: 100, p1: 120 };
  gl: { canvas: FakeElement };
  invalidates = 0; fitCalls = 0;
  constructor(root: FakeElement) { this.root = root; this.gl = { canvas: new FakeElement('canvas') }; }
  invalidate(): void { this.invalidates++; }
  fit(): void { this.fitCalls++; }
  setModeView(view: typeof this.view, _follow: boolean, _margin: number): void { this.view = { ...view }; }
}

class FakeDock {
  root = new FakeElement('nav');
  ink = new FakeElement('i');
  tab = 'map';
  onChange: (tab: string) => void = () => {};
  #buttons = new Map<string, FakeElement>();
  constructor() {
    for (const tab of ['map', 'liq', 'flow', 'book', 'depth', 'oi', 'delta', 'ls', 'stats', 'script', 'candle']) {
      const button = new FakeElement('button'); button.dataset.tab = tab; this.root.append(button); this.#buttons.set(tab, button);
    }
    this.root.append(this.ink);
  }
  show(tab: string): void { this.#apply(tab); }
  select(tab: string): void { this.#apply(tab); }
  sync(): void { /* none */ }
  #apply(tab: string): void {
    const changed = tab !== this.tab; this.tab = tab;
    for (const [id, button] of this.#buttons) {
      const on = id === tab;
      button.classList.toggle('on', on);
      button.setAttribute('aria-selected', String(on));
    }
    if (changed) this.onChange(tab);
  }
}

interface AppOptions {
  width?: number; height?: number; columnPx?: number; headerPx?: number;
  ownHeights?: Record<string, number>; rows?: string[]; openPanes?: string[];
  show?: Partial<AppState['show']>; readSaved?: boolean; pageId?: string;
}

interface BaseApp {
  env: Env; main: FakeElement; chart: FakeElement; layout: Layout; store: Store; heat: FakeHeat; dock: FakeDock;
  roots: Record<string, FakeElement>;
  start: () => FootprintModeController;
  teardown: () => void;
}

const PANE_DEFS: readonly { id: string; height?: number; min?: number }[] = [
  { id: 'heat', min: 240 }, { id: 'bars', height: 84, min: 56 }, { id: 'sizes', height: 280, min: 150 },
  { id: 'depth', height: 132, min: 70 }, { id: 'oi', height: 150, min: 60 }, { id: 'delta', height: 150, min: 60 },
  { id: 'ls', height: 120, min: 60 }, { id: 'funding', height: 140, min: 70 }, { id: 'lt', height: 128, min: 70 },
  { id: 'script', height: 220, min: 60 },
];

function savedArrangement(env: Env): { heights?: Record<string, number>; order?: string[]; dock?: Record<string, unknown> } {
  try { return JSON.parse(env.storage.getItem('hlm-layout-v3') ?? '{}') as { heights?: Record<string, number>; order?: string[]; dock?: Record<string, unknown> }; }
  catch { return {}; }
}
function savedHeight(env: Env, id: string): number | undefined { return savedArrangement(env).heights?.[id]; }
function paneHeight(base: BaseApp, id: string): number { return base.roots[id]!.getBoundingClientRect().height; }

function buildBase(env: Env, options: AppOptions = {}): BaseApp {
  const width = options.width ?? 1366, height = options.height ?? 768, columnPx = options.columnPx ?? 700, headerPx = options.headerPx ?? 26;
  const doc = env.document;
  const oldMain = doc.querySelector('.rtb-test-main');
  if (oldMain) oldMain.remove();
  const main = new FakeElement('main'); main.className = 'rtb-test-main';
  const chart = new FakeElement('div'); chart.className = 'chart-col'; chart.clientHeight = columnPx; chart.height = columnPx; chart.width = 900;
  const left = new FakeElement('div'); left.className = 'side left'; left.width = width * 0.19;
  const right = new FakeElement('div'); right.className = 'side right'; right.width = width * 0.19;
  main.append(left, chart, right);
  doc.body.append(main);

  const roots: Record<string, FakeElement> = {};
  const panes: LayoutPane[] = [];
  const open = new Set(options.openPanes ?? []);
  for (const def of PANE_DEFS) {
    const root = new FakeElement('section');
    root.className = def.id === 'heat' ? 'pane heat' : `pane ${def.id}`;
    root.hidden = !(def.id === 'heat' || def.id === 'bars' || open.has(def.id));
    if (def.id === 'bars') {
      const head = new FakeElement('div'); head.className = 'pane-head'; head.height = headerPx; head.clientHeight = headerPx;
      root.append(head);
    }
    roots[def.id] = root;
    panes.push({ id: def.id, root: root as unknown as HTMLElement, ...(def.height !== undefined ? { height: def.height } : {}), ...(def.min !== undefined ? { min: def.min } : {}) });
  }
  if (options.ownHeights) {
    const prior = savedArrangement(env);
    env.storage.setItem('hlm-layout-v3', JSON.stringify({ ...prior, heights: { ...(prior.heights ?? {}), ...options.ownHeights } }));
  }
  const layout = new Layout(main as unknown as HTMLElement, chart as unknown as HTMLElement, { left: left as unknown as HTMLElement, right: right as unknown as HTMLElement }, panes, []);

  const state = initialState(false, false);
  if (!options.readSaved) {
    state.show = { ...state.show, stats: true, ...options.show };
    state.barStats = [...(options.rows ?? ['vol', 'delta'])];
  }
  const store = new Store(state);
  const heat = new FakeHeat(roots.heat!);
  const dock = new FakeDock();
  doc.body.append(dock.root);

  let tableShape = `${store.state.barStats.join(',')}|${store.state.barStatOptions.grouped}|${store.state.barStatOptions.folded.join(',')}`;
  const unsubRows = store.subscribe(current => {
    const shape = `${current.barStats.join(',')}|${current.barStatOptions.grouped}|${current.barStatOptions.folded.join(',')}`;
    if (shape !== tableShape) { tableShape = shape; resizeBarStatsPaneOnRows(layout, current); }
  });

  return {
    env, main, chart, layout, store, heat, dock, roots,
    start: () => {
      const pageId = options.pageId ?? 'page-A';
      // Mimic the runtime's own page id being kept in this tab's sessionStorage (a reload keeps it; a new tab starts without one).
      if (!env.session.getItem('hlm-footprint-mode-page')) env.session.setItem('hlm-footprint-mode-page', pageId);
      return createFootprintModeRuntime({
        store, dock: dock as unknown as Dock, heat: heat as unknown as HeatPane, refreshPanel: () => {}, layout,
      } as unknown as Parameters<typeof createFootprintModeRuntime>[0], {
        storage: env.storage, session: env.session, now: () => AT, pageId,
      });
    },
    teardown: () => { unsubRows(); main.remove(); dock.root.remove(); },
  };
}

test('T (a): own 220 px with outside rows vol/delta stays at least header+84 inside and comes back 220 on screen and saved', async () => {
  const env = makeEnv();
  try {
    const app = buildBase(env, { width: 1366, height: 768, columnPx: 700, headerPx: 26, ownHeights: { bars: 220 }, rows: ['vol', 'delta'] });
    const controller = app.start();
    try {
      assert.equal(paneHeight(app, 'bars'), 220);
      controller.toggle();
      await tick();
      assert.ok(paneHeight(app, 'bars') >= 26 + 84, `inside ${paneHeight(app, 'bars')} >= header+84`);
      assert.equal(savedHeight(env, 'bars'), 220, 'own saved height untouched inside the mode');
      controller.toggle();
      await tick();
      assert.equal(paneHeight(app, 'bars'), 220, '220 on screen after leaving');
      assert.equal(savedHeight(env, 'bars'), 220, '220 saved after leaving');
    } finally { controller.destroy(); app.teardown(); }
  } finally { env.restore(); }
});

test('T (b): own 90 px, side column dragged inside the mode, keeps 90 saved and restores 90 on screen', async () => {
  const env = makeEnv();
  try {
    const app = buildBase(env, { width: 1366, height: 768, columnPx: 700, ownHeights: { bars: 90 }, rows: ['vol', 'delta'] });
    const controller = app.start();
    try {
      controller.toggle();
      await tick();
      assert.ok(paneHeight(app, 'bars') >= 26 + 84, 'inside mode grows for rows');
      // Drag the left side column splitter: Layout persists the arrangement while the mode holds bars taller.
      const splitters = app.main.all().filter(el => el.classList.contains('splitter') && el.classList.contains('v'));
      assert.ok(splitters.length >= 1, 'side splitter exists');
      const splitter = splitters[0]!;
      splitter.dispatch('pointerdown', { button: 0, pointerId: 1, clientX: 100, clientY: 100 });
      splitter.dispatch('pointermove', { pointerId: 1, clientX: 130, clientY: 100 });
      splitter.dispatch('pointerup', { pointerId: 1, clientX: 130, clientY: 100 });
      await tick();
      assert.equal(savedHeight(env, 'bars'), 90, 'side-column drag keeps own bars height saved');
      controller.toggle();
      await tick();
      assert.equal(paneHeight(app, 'bars'), 90, 'own 90 on screen after leaving');
      assert.equal(savedHeight(env, 'bars'), 90, 'own 90 saved after leaving');
    } finally { controller.destroy(); app.teardown(); }
  } finally { env.restore(); }
});

test('T (c): Depth, Open interest and Liquidity Tracker open: no overflow, and Bar stats extra height gives way first', async () => {
  // Tight column: outside heights are already fitted (71/112/127/108); inside the mode nobody else gives way.
  {
    const env = makeEnv();
    try {
      const app = buildBase(env, { width: 1366, height: 768, columnPx: 684, ownHeights: { bars: 84 }, openPanes: ['depth', 'oi', 'lt'], rows: ['vol', 'delta'] });
      const controller = app.start();
      try {
        const outside = { bars: paneHeight(app, 'bars'), depth: paneHeight(app, 'depth'), oi: paneHeight(app, 'oi'), lt: paneHeight(app, 'lt') };
        assert.equal(outside.bars, 71, 'normal fit shrank Bar stats to 71 px before the mode');
        controller.toggle();
        await tick();
        const inside = { bars: paneHeight(app, 'bars'), depth: paneHeight(app, 'depth'), oi: paneHeight(app, 'oi'), lt: paneHeight(app, 'lt') };
        assert.deepEqual(inside, outside, 'the mode extra gives way, no other pane shrinks further');
        const bottom = app.roots.bars!.getBoundingClientRect().bottom;
        assert.ok(bottom <= app.chart.clientHeight + 0.5, 'no pane below the column bottom');
        assert.ok(inside.bars + inside.depth + inside.oi + inside.lt + 4 * 6 <= app.chart.clientHeight, 'column fits with its splitters');
      } finally { controller.destroy(); app.teardown(); }
    } finally { env.restore(); }
  }
  // Room for the own heights but not for the extra: others keep their own heights, only Bar stats' extra is cut.
  {
    const env = makeEnv();
    try {
      const app = buildBase(env, { width: 1366, height: 768, columnPx: 764, ownHeights: { bars: 84 }, openPanes: ['depth', 'oi', 'lt'], rows: ['vol', 'delta'] });
      const controller = app.start();
      try {
        const outside = { bars: paneHeight(app, 'bars'), depth: paneHeight(app, 'depth'), oi: paneHeight(app, 'oi'), lt: paneHeight(app, 'lt') };
        assert.deepEqual(outside, { bars: 84, depth: 132, oi: 150, lt: 128 });
        controller.toggle();
        await tick();
        const inside = { bars: paneHeight(app, 'bars'), depth: paneHeight(app, 'depth'), oi: paneHeight(app, 'oi'), lt: paneHeight(app, 'lt') };
        assert.equal(inside.depth, 132, 'Depth unchanged');
        assert.equal(inside.oi, 150, 'Open interest unchanged');
        assert.equal(inside.lt, 128, 'Liquidity Tracker unchanged');
        assert.ok(inside.bars >= 84 && inside.bars < 26 + 84, `Bar stats extra cut first: ${inside.bars}`);
        assert.ok(inside.bars + inside.depth + inside.oi + inside.lt + 4 * 6 <= app.chart.clientHeight, 'column fits');
      } finally { controller.destroy(); app.teardown(); }
    } finally { env.restore(); }
  }
});

test('T (d): a height dragged inside the mode is respected inside and never leaks, own height returns outside', async () => {
  const env = makeEnv();
  try {
    const app = buildBase(env, { width: 1366, height: 768, columnPx: 800, ownHeights: { bars: 90 }, rows: ['vol', 'delta'] });
    const controller = app.start();
    try {
      controller.toggle();
      await tick();
      assert.ok(paneHeight(app, 'bars') >= 26 + 84);
      const hSplitter = app.chart.all().find(el => el.classList.contains('splitter') && el.classList.contains('h'))!;
      assert.ok(hSplitter, 'splitter between map and Bar stats');
      hSplitter.dispatch('pointerdown', { button: 0, pointerId: 2, clientX: 100, clientY: 100 });
      hSplitter.dispatch('pointermove', { pointerId: 2, clientX: 100, clientY: 20 });
      hSplitter.dispatch('pointerup', { pointerId: 2, clientX: 100, clientY: 20 });
      await tick();
      const dragged = paneHeight(app, 'bars');
      assert.ok(dragged > 26 + 84, `dragged taller inside: ${dragged}`);
      assert.equal(savedHeight(env, 'bars'), 90, 'drag never saved');
      // A settings change that asks for a new mode height keeps the dragged height for this stay.
      app.store.set({ barStatOptions: { ...app.store.state.barStatOptions, grouped: true } });
      await tick();
      assert.equal(paneHeight(app, 'bars'), dragged, 'dragged height holds for the stay');
      assert.equal(savedHeight(env, 'bars'), 90);
      controller.toggle();
      await tick();
      assert.equal(paneHeight(app, 'bars'), 90, 'own 90 on screen after leaving');
      assert.equal(savedHeight(env, 'bars'), 90, 'own 90 saved after leaving');
    } finally { controller.destroy(); app.teardown(); }
  } finally { env.restore(); }
});

test('T (e): a saved layout applied inside the mode has its own height and it is never overwritten by the restore', async () => {
  const env = makeEnv();
  try {
    const app = buildBase(env, { width: 1366, height: 768, columnPx: 800, ownHeights: { bars: 90 }, rows: ['vol', 'delta'] });
    const controller = app.start();
    try {
      controller.toggle();
      await tick();
      const actions = new LayoutActions(app.store, {
        arrangement: () => app.layout.arrangement(), apply: a => app.layout.apply(a), defaults: () => app.layout.defaults(),
        swapSides: () => app.layout.swapSides(), env: () => ({ width: 1366, height: 768 }),
      });
      const settings = { show: { ...app.store.state.show, stats: true } } as Partial<Settings>;
      actions.applySaved({ name: 'Tall bars', savedAt: AT, settings, panes: { order: ['heat', 'bars'], heights: { bars: 170 }, sideW: 420, flowW: 300 } });
      await tick(6);
      assert.equal(controller.active(), false, 'layout apply left the mode');
      assert.equal(paneHeight(app, 'bars'), 170, 'layout height wins on screen');
      assert.equal(savedHeight(env, 'bars'), 170, 'layout height stays saved');
    } finally { controller.destroy(); app.teardown(); }
  } finally { env.restore(); }
});

test('T (f): reload inside the mode restores the person\'s own height on screen and saved (boot restore and boot sizing keep it)', async () => {
  const env = makeEnv();
  try {
    const first = buildBase(env, { width: 1366, height: 768, columnPx: 700, ownHeights: { bars: 220 }, rows: ['vol', 'delta'] });
    const c1 = first.start();
    c1.toggle();
    await tick(6);
    assert.equal(savedHeight(env, 'bars'), 220);
    const storedMode = JSON.parse(env.storage.getItem('hlm-footprint-mode-v1') ?? '{}');
    assert.equal(storedMode.active, true, 'mode stored active for reload');
    assert.equal(storedMode.owner, 'page-A');
    assert.equal(env.session.getItem('hlm-footprint-mode-page'), 'page-A');
    // The heartbeat of a live owning tab is recent in wall-clock time (the runtime test clock is fixed at AT).
    env.storage.setItem('hlm-footprint-mode-v1', JSON.stringify({ ...storedMode, beat: Date.now() }));
    c1.destroy(); first.teardown();

    const second = buildBase(env, { width: 1366, height: 768, columnPx: 700, readSaved: true, pageId: 'page-A' });
    try {
      assert.equal(paneHeight(second, 'bars'), 220, 'Layout read own 220 after reload');
      sizeBarStatsPaneAtBoot(second.layout, second.store.state); // main.ts boot line 1358
      assert.equal(paneHeight(second, 'bars'), 220, 'boot sizing kept the person\'s height while the mode restores');
      assert.equal(savedHeight(env, 'bars'), 220);
      const c2 = second.start();
      try {
        await tick(6);
        assert.equal(c2.active(), false, 'boot restore ended outside the mode');
        assert.deepEqual(second.store.state.barStats, ['vol', 'delta'], 'outside rows restored');
        assert.equal(paneHeight(second, 'bars'), 220, 'own 220 on screen after boot restore');
        assert.equal(savedHeight(env, 'bars'), 220, 'own 220 saved after boot restore');
      } finally { c2.destroy(); }
    } finally { second.teardown(); }
  } finally { env.restore(); }
});

test('T (i): a second tab (another live owner) sizes Bar stats at boot instead of skipping because the mode is active elsewhere', async () => {
  const env = makeEnv();
  try {
    const first = buildBase(env, { width: 1366, height: 768, columnPx: 700, ownHeights: { bars: 220 }, rows: ['vol', 'delta'] });
    const c1 = first.start();
    c1.toggle();
    await tick(6);
    const storedMode = JSON.parse(env.storage.getItem('hlm-footprint-mode-v1') ?? '{}');
    assert.equal(storedMode.active, true);
    assert.equal(storedMode.owner, 'page-A');
    env.storage.setItem('hlm-footprint-mode-v1', JSON.stringify({ ...storedMode, beat: Date.now() }));

    // A second tab has the shared localStorage but its own sessionStorage (no page id yet): it is not the owner.
    const env2 = makeEnv({ storage: env.storage });
    const second = buildBase(env2, { width: 1366, height: 768, columnPx: 700, readSaved: true, pageId: 'page-B' });
    try {
      assert.equal(paneHeight(second, 'bars'), 220, 'layout reads the shared saved height first');
      sizeBarStatsPaneAtBoot(second.layout, second.store.state);
      const expected = tableHeight(second.store.state.barStats, second.store.state.barStatOptions);
      assert.equal(paneHeight(second, 'bars'), expected, 'second tab sizes Bar stats for its rows like before the mode existed');
      assert.equal(savedHeight(env, 'bars'), expected, 'and saves that boot size');
    } finally { second.teardown(); env2.restore(); }
    c1.destroy(); first.teardown();
  } finally { env.restore(); }
});

test('T (g): outside the mode Layout and the row-change wiring behave exactly as before', async () => {
  const env = makeEnv();
  try {
    const app = buildBase(env, { width: 1366, height: 768, columnPx: 800, ownHeights: { bars: 200 }, rows: ['vol', 'delta'] });
    try {
      assert.equal(paneHeight(app, 'bars'), 200, 'saved own height laid out as before');
      // Changing rows outside resizes and saves the pane as before.
      app.store.set({ barStats: ['delta', 'cvd', 'vol'] });
      await tick();
      assert.equal(paneHeight(app, 'bars'), 84, 'row change sets tableHeight as before');
      assert.equal(savedHeight(env, 'bars'), 84, 'row change saves it as before');
      app.layout.setPaneHeight('bars', 140);
      assert.equal(paneHeight(app, 'bars'), 140);
      assert.equal(savedHeight(env, 'bars'), 140);
      // Boot sizing outside the mode still runs as before.
      sizeBarStatsPaneAtBoot(app.layout, app.store.state);
      assert.equal(paneHeight(app, 'bars'), 84);
      assert.equal(savedHeight(env, 'bars'), 84);
      // A saved layout applies its heights as before.
      app.layout.apply({ order: ['heat', 'bars'], heights: { bars: 150 }, sideW: 420, flowW: 300 });
      assert.equal(paneHeight(app, 'bars'), 150);
      assert.equal(savedHeight(env, 'bars'), 150);
    } finally { app.teardown(); }
  } finally { env.restore(); }
});

test('T (h): the mode sizes Bar stats for 1, 3 and 10 rows, saving and restoring the person\'s own height', async () => {
  const ten = ['vol', 'delta', 'cvd', 'oiChange', 'poc', 'range', 'closePos', 'effort', 'liq', 'liqNet'];
  for (const rows of [['delta'], ['delta', 'cvd', 'vol'], ten] as readonly string[][]) {
    const env = makeEnv();
    try {
      const app = buildBase(env, { width: 1366, height: 768, columnPx: 900, ownHeights: { bars: 84 }, rows: ['vol', 'delta'] });
      const controller = app.start();
      try {
        controller.toggle();
        await tick();
        app.store.set({ barStats: [...rows] });
        await tick();
        const need = 26 + tableHeight(rows, app.store.state.barStatOptions);
        assert.ok(paneHeight(app, 'bars') >= need, `${rows.length} rows: ${paneHeight(app, 'bars')} >= ${need}`);
        assert.equal(savedHeight(env, 'bars'), 84, `${rows.length} rows: own 84 saved`);
        controller.toggle();
        await tick();
        assert.equal(paneHeight(app, 'bars'), 84, `${rows.length} rows: own 84 back on screen`);
        assert.equal(savedHeight(env, 'bars'), 84, `${rows.length} rows: own 84 saved after leaving`);
      } finally { controller.destroy(); app.teardown(); }
    } finally { env.restore(); }
  }
});
