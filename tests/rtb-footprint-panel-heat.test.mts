import test from 'node:test';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import type { Store } from '../src/app/store.ts';
import type { Dock } from '../src/app/dock.ts';
import type { HeatPane } from '../src/app/panes/heat-pane.ts';
import { footprintModeRows } from '../src/app/footprint/mode-panel.ts';
import { attachFootprintMode, leaveFootprintMode, toggleFootprintMode } from '../src/rtb/mode/footprint-mode-runtime.ts';
import { footprintModeHeat } from '../src/rtb/mode/footprint-mode-lod.ts';
import { modeHeatStrength } from '../src/rtb/mode/footprint-mode-heat.ts';
import { paletteOf } from '../src/app/theme.ts';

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
class FakeOption {
  textContent: string;
  value: string;
  constructor(text: string, value: string) { this.textContent = text; this.value = value; }
}
class FakeElement {
  children: (FakeElement | FakeOption | string)[] = [];
  parent: FakeElement | null = null;
  dataset: Record<string, string> = {};
  style = new FakeStyle();
  attrs = new Map<string, string>();
  className = '';
  hidden = false;
  textContent = '';
  type = '';
  value = '';
  checked = false;
  width = 0;
  height = 0;
  draws: { alpha: number; src: unknown }[] = [];
  ctx2d: { globalAlpha: number; clearRect(): void; drawImage(src: unknown, x?: number, y?: number): void } | null = null;
  onclick: (() => void) | null = null;
  onchange: (() => void) | null = null;
  readonly classList = new FakeClassList(this);
  #listeners = new Map<string, Set<(event: unknown) => void>>();
  readonly tagName: string;
  constructor(tagName: string) { this.tagName = tagName.toUpperCase(); }
  get parentElement(): FakeElement | null { return this.parent; }
  get isConnected(): boolean { let cur: FakeElement | null = this; while (cur) { if (cur.tagName === 'HTML') return true; cur = cur.parent; } return false; }
  setAttribute(name: string, value: string): void { this.attrs.set(name, String(value)); if (name === 'class') this.className = String(value); }
  getAttribute(name: string): string | null { return name === 'class' ? this.className || null : this.attrs.get(name) ?? null; }
  removeAttribute(name: string): void { this.attrs.delete(name); }
  append(...nodes: (FakeElement | FakeOption | string)[]): void { for (const n of nodes) { if (n instanceof FakeElement) n.parent = this; this.children.push(n); } }
  prepend(node: FakeElement): void { node.parent = this; this.children.unshift(node); }
  after(node: FakeElement): void { if (!this.parent) return; node.remove(); node.parent = this.parent; this.parent.children.splice(this.parent.children.indexOf(this) + 1, 0, node); }
  before(node: FakeElement): void { if (!this.parent) return; node.remove(); node.parent = this.parent; this.parent.children.splice(this.parent.children.indexOf(this), 0, node); }
  remove(): void { if (!this.parent) return; const i = this.parent.children.indexOf(this); if (i >= 0) this.parent.children.splice(i, 1); this.parent = null; }
  insertAdjacentHTML(): void { /* not parsed */ }
  getContext(kind: string): { globalAlpha: number; clearRect(): void; drawImage(src: unknown, x?: number, y?: number): void } | null {
    if (kind !== '2d') return null;
    if (!this.ctx2d) {
      const self = this;
      this.ctx2d = { globalAlpha: 1, clearRect() { /* no pixels */ }, drawImage(src: unknown) { self.draws.push({ alpha: this.globalAlpha, src }); } };
    }
    return this.ctx2d;
  }
  addEventListener(type: string, fn: (event: unknown) => void): void { let set = this.#listeners.get(type); if (!set) this.#listeners.set(type, set = new Set()); set.add(fn); }
  removeEventListener(type: string, fn: (event: unknown) => void): void { this.#listeners.get(type)?.delete(fn); }
  focus(): void { /* no focus ring needed */ }
  blur(): void { /* no focus ring needed */ }
  all(): FakeElement[] { const out: FakeElement[] = []; const walk = (el: FakeElement): void => { for (const c of el.children) if (c instanceof FakeElement) { out.push(c); walk(c); } }; walk(this); return out; }
  matches(selector: string): boolean {
    const s = selector.trim();
    const buttonTab = /^button\[data-tab(?:="([^"]+)")?\]$/.exec(s);
    if (buttonTab) return this.tagName === 'BUTTON' && !!this.dataset.tab && (buttonTab[1] === undefined || this.dataset.tab === buttonTab[1]);
    if (s.startsWith('.')) return this.classList.contains(s.slice(1));
    return this.tagName === s.toUpperCase();
  }
  querySelector(selector: string): FakeElement | null { return this.all().find(el => el.matches(selector)) ?? null; }
  querySelectorAll(selector: string): FakeElement[] { return this.all().filter(el => el.matches(selector)); }
}

class FakeStore {
  readonly state: Record<string, unknown>;
  #listeners = new Set<(state: Record<string, unknown>, changed: Set<string>) => void>();
  constructor() {
    this.state = {
      show: { footprint: false, stats: false }, barStats: ['delta'], timeframe: '15m', followLive: false,
      marketId: 'binance:BTCUSDT:perp', seriesInstrument: 'binance:BTCUSDT:perp', layer: 'liquidity', theme: 'daylight', footprint: {},
    };
  }
  subscribe(fn: (state: Record<string, unknown>, changed: Set<string>) => void): () => void { this.#listeners.add(fn); return () => { this.#listeners.delete(fn); }; }
  set(patch: Record<string, unknown>): void {
    const changed = new Set<string>();
    for (const [k, v] of Object.entries(patch)) {
      if (v === undefined) continue;
      if (k === 'show') this.state.show = { ...(this.state.show as Record<string, unknown>), ...(v as Record<string, unknown>) };
      else this.state[k] = v;
      changed.add(k);
    }
    for (const fn of [...this.#listeners]) fn(this.state, changed);
  }
}

class FakeHeat {
  root = new FakeElement('section');
  tools = new FakeElement('div');
  layout = new FakeElement('button');
  heatCanvas = new FakeElement('canvas');
  gl = { canvas: this.heatCanvas };
  plotW = 1200;
  plotH = 600;
  view = { t0: 1_700_000_000_000, t1: 1_700_003_600_000, p0: 100, p1: 120 };
  invalidates = 0;
  constructor() {
    this.tools.className = 'map-tools';
    this.layout.className = 'map-layout';
    this.heatCanvas.className = 'heat';
    this.tools.append(this.layout);
    this.root.append(this.tools, this.heatCanvas);
  }
  invalidate(): void { this.invalidates++; }
  fit(): void { /* no layout */ }
  setModeView(view: { t0: number; t1: number; p0: number; p1: number }): void { this.view = { ...view }; }
}
class FakeDock {
  root = new FakeElement('nav');
  ink = new FakeElement('i');
  tab = 'map';
  onChange: (tab: string) => void = () => {};
  show(): void { /* not used */ }
  select(): void { /* not used */ }
  constructor() { const map = new FakeElement('button'); map.dataset.tab = 'map'; this.root.append(map, this.ink); }
}

function storage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() { return data.size; }, clear() { data.clear(); },
    getItem(k: string) { return data.has(k) ? data.get(k)! : null; },
    key(i: number) { return [...data.keys()][i] ?? null; },
    removeItem(k: string) { data.delete(k); }, setItem(k: string, v: string) { data.set(k, String(v)); },
  };
}
function findSelect(node: FakeElement): FakeElement {
  const found = node.querySelector('select');
  assert.ok(found, 'the mode panel row has a select');
  return found;
}
/** The strength the heat canvas actually shows: our class must be on it and its root carries the mode factor. */
function canvasHeatStrength(root: FakeElement, canvas: FakeElement): number {
  const css = fs.readFileSync('src/rtb/mode/footprint-mode.css', 'utf8');
  assert.ok(css.includes('.pane.heat.rtb-fp-active .rtb-fp-heat-canvas { opacity: var(--rtb-fp-heat, 1); }'), 'the applied CSS dims exactly the marked canvas by the root factor');
  assert.ok(canvas.classList.contains('rtb-fp-heat-canvas'), 'the heat canvas is the one our CSS dims');
  const raw = root.style.getPropertyValue('--rtb-fp-heat');
  assert.ok(raw !== '', 'the map root carries the current mode heat factor for the marked canvas');
  return Number(raw);
}

test('F: changing Heat behind through the panel select changes the heat canvas strength at once for every choice', () => {
  const html = new FakeElement('html'), body = new FakeElement('body');
  html.append(body);
  const doc = {
    documentElement: html, body, activeElement: null as FakeElement | null,
    createElement: (tag: string) => new FakeElement(tag),
    querySelector: (selector: string) => body.querySelector(selector),
  };
  const win = { innerWidth: 1400, innerHeight: 900, devicePixelRatio: 1, localStorage: storage(), sessionStorage: storage(), addEventListener() { /* none */ }, removeEventListener() { /* none */ } };
  const names = ['window', 'document', 'Option'] as const;
  const saved = names.map(k => Object.getOwnPropertyDescriptor(globalThis, k));
  const put = (name: string, value: unknown): void => { Object.defineProperty(globalThis, name, { value, configurable: true, writable: true }); };
  put('window', win); put('document', doc); put('Option', FakeOption);
  try {
    const store = new FakeStore(), heat = new FakeHeat(), dock = new FakeDock();
    attachFootprintMode({ store: store as unknown as Store, dock: dock as unknown as Dock, heat: heat as unknown as HeatPane, refreshPanel: () => {} });
    toggleFootprintMode();
    const palette = paletteOf('daylight');
    const expected = {
      off: 0,
      faint: modeHeatStrength(palette, 'faint'),
      soft: modeHeatStrength(palette, 'soft'),
      medium: modeHeatStrength(palette, 'medium'),
    };
    // The default is Soft, and the canvas shows it before any panel interaction.
    const before = canvasHeatStrength(heat.root, heat.heatCanvas);
    assert.ok(Math.abs(before - expected.soft) < 1e-9, `default canvas strength is Soft (${before} vs ${expected.soft})`);
    const rows = footprintModeRows();
    const heatSelect = findSelect(rows[2] as unknown as FakeElement);
    assert.equal(heatSelect.value, 'soft', 'the panel select starts on the active choice');
    const seen = [before];
    for (const choice of ['off', 'faint', 'medium', 'soft'] as const) {
      const invalidates = heat.invalidates;
      heatSelect.value = choice;
      assert.ok(heatSelect.onchange, 'the select has its change handler');
      heatSelect.onchange!();
      const strength = canvasHeatStrength(heat.root, heat.heatCanvas);
      assert.ok(Math.abs(strength - expected[choice]) < 1e-9, `panel choice ${choice} changes the marked heat canvas strength to ${expected[choice]} (got ${strength})`);
      assert.ok(Math.abs((footprintModeHeat() ?? NaN) - expected[choice]) < 1e-9, `the heat frame factor follows ${choice}`);
      assert.ok(heat.invalidates > invalidates, `changing to ${choice} redraws the map`);
      seen.push(strength);
      if (choice !== 'soft') assert.notEqual(strength, seen[seen.length - 2], `changing to ${choice} changes the canvas strength from the choice before`);
    }
    assert.deepEqual([...seen].sort((a, b) => a - b), [expected.off, expected.faint, expected.medium, expected.soft, expected.soft].sort((a, b) => a - b));
  } finally {
    leaveFootprintMode();
    const names = ['window', 'document', 'Option'] as const;
    names.forEach((name, i) => { const d = saved[i]; if (d) Object.defineProperty(globalThis, name, d); else delete (globalThis as unknown as Record<string, unknown>)[name]; });
  }
});
