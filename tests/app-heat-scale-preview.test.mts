import test from 'node:test';
import assert from 'node:assert/strict';
import type { Bounds } from '../src/app/heatmap/gl.ts';
import type { HeatScale } from '../src/app/heatmap/scales.ts';
import {
  boundsCover, cachedForView, keepOnlyScale, nextScaleToWarm, pruneScaleCache, routeRasterAnswer, scaleViewKey,
  type CachedScaleMeta,
} from '../src/app/heatmap/scale-preview.ts';
import { closeMenus } from '../src/app/menu.ts';
import { installClassicSelects, openSelectMenu, setSelectPreview } from '../src/app/touch-select.ts';

const VIEW: Bounds = { t0: 1_000, t1: 2_000, p0: 100, p1: 200 };
/** Raster bounds with the pane's usual 20 % margin around VIEW. */
const COV: Bounds = { t0: 800, t1: 2_200, p0: 80, p1: 220 };
const BASE_INPUT = { ids: ['binance:BTCUSDT', 'coinbase:BTC-USD'], plotW: 1200, plotH: 800, smooth: true, coins: true, lit: 1 };
const VK = scaleViewKey(BASE_INPUT);

const entry = (scale: HeatScale, dataVersion = 1, bounds: Bounds = COV, viewKey = VK): CachedScaleMeta => ({
  scale, viewKey, bounds, dataVersion,
});

test('scaleViewKey and boundsCover match a view across small live-edge drift and reject view or parameter changes', () => {
  assert.equal(boundsCover(COV, VIEW), true);
  // Live edge moves forward inside the 20 % margin: still covered.
  assert.equal(boundsCover(COV, { t0: 1_050, t1: 2_050, p0: 100, p1: 200 }), true);
  // Panned past coverage edge or zoomed past the 0.55 threshold: no longer covered.
  assert.equal(boundsCover(COV, { t0: 1_300, t1: 2_300, p0: 100, p1: 200 }), false);
  assert.equal(boundsCover(COV, { t0: 1_200, t1: 1_800, p0: 100, p1: 200 }), false, 'time span < 0.55 of coverage');
  assert.equal(boundsCover(COV, { t0: 1_000, t1: 2_000, p0: 120, p1: 180 }), false, 'price span < 0.55 of coverage');
  assert.equal(boundsCover(null, VIEW), false);

  // Every raster parameter changes the view key.
  assert.notEqual(scaleViewKey({ ...BASE_INPUT, ids: ['binance:BTCUSDT'] }), VK);
  assert.notEqual(scaleViewKey({ ...BASE_INPUT, plotW: 1100 }), VK);
  assert.notEqual(scaleViewKey({ ...BASE_INPUT, plotH: 700 }), VK);
  assert.notEqual(scaleViewKey({ ...BASE_INPUT, smooth: false }), VK);
  assert.notEqual(scaleViewKey({ ...BASE_INPUT, coins: false }), VK);
  assert.notEqual(scaleViewKey({ ...BASE_INPUT, lit: 1.5 }), VK);

  const cache = new Map<HeatScale, CachedScaleMeta>([
    ['apart', entry('apart')],
    ['walls', entry('walls', 1, { t0: 0, t1: 500, p0: 80, p1: 220 })],
    ['classic', entry('classic', 1, COV, 'other-key')],
  ]);
  assert.ok(cachedForView(cache, 'apart', VK, VIEW));
  assert.equal(cachedForView(cache, 'walls', VK, VIEW), null, 'out-of-bounds entry does not serve');
  assert.equal(cachedForView(cache, 'classic', VK, VIEW), null, 'other viewKey does not serve');

  const removed = pruneScaleCache(cache, VK, VIEW);
  assert.deepEqual(removed.sort(), ['classic', 'walls']);
  assert.deepEqual([...cache.keys()], ['apart']);

  cache.set('classic', entry('classic'));
  cache.set('walls', entry('walls'));
  assert.deepEqual(keepOnlyScale(cache, 'apart').sort(), ['classic', 'walls']);
  assert.deepEqual([...cache.keys()], ['apart']);
  assert.deepEqual(keepOnlyScale(cache, null), ['apart']);
  assert.equal(cache.size, 0);
});

test('nextScaleToWarm respects phone, Sides, busy and drawn-first gates, and warms only what is not cached', () => {
  const cache = new Map<HeatScale, CachedScaleMeta>([['apart', entry('apart', 2)]]);
  const base = {
    phone: false, style: 'size' as const, warming: true, busy: false, drawnNeedsRaster: false,
    committed: 'apart' as HeatScale, preview: null as HeatScale | null,
    viewKey: VK, view: VIEW, dataVersion: 2, cache,
  };

  // Gated cases return null.
  assert.equal(nextScaleToWarm({ ...base, phone: true }), null, 'nothing warmed on a phone');
  assert.equal(nextScaleToWarm({ ...base, style: 'sides' }), null, 'nothing warmed under Sides');
  assert.equal(nextScaleToWarm({ ...base, warming: false }), null, 'nothing warmed when panel is closed / idle');
  assert.equal(nextScaleToWarm({ ...base, busy: true }), null, 'nothing warmed while a raster is in flight');
  assert.equal(nextScaleToWarm({ ...base, drawnNeedsRaster: true }), null, 'active view raster runs before warming');

  // Uncached scales warmed in order (skipping drawn 'apart').
  assert.equal(nextScaleToWarm(base), 'classic');
  cache.set('classic', entry('classic', 1)); // cached, older dataVersion
  assert.equal(nextScaleToWarm(base), 'walls', 'the missing scale is warmed');
  cache.set('walls', entry('walls', 2));
  assert.equal(nextScaleToWarm(base), null, 'a scale cached a few columns ago is not warmed again: the cadence refreshes it once drawn');
  cache.set('classic', entry('classic', 2));
  assert.equal(nextScaleToWarm(base), null, 'all three cached: done');

  // While previewing a cached scale, skip the previewed scale and warm any other missing scale.
  cache.delete('classic');
  assert.equal(nextScaleToWarm({ ...base, preview: 'walls' }), 'classic');
  cache.set('classic', entry('classic', 2));
  assert.equal(nextScaleToWarm({ ...base, preview: 'walls' }), null);
});

test('routeRasterAnswer routes warm, preview, late and committed answers without moving the committed Classic baseline', () => {
  const current = {
    coins: true, style: 'size' as const, committed: 'apart' as HeatScale, preview: null as HeatScale | null,
    drawnScale: 'apart' as HeatScale | null, viewKey: VK, view: VIEW, allowCacheOther: true,
  };

  // Wrong units dropped completely.
  assert.deepEqual(
    routeRasterAnswer({ scale: 'apart', purpose: 'draw', coins: false, viewKey: VK, bounds: COV }, current),
    { cache: false, draw: false, updateCommittedBaseline: false },
  );

  // Under Sides: Classic draw runs as usual; warm and non-Classic answers are ignored and never cached.
  assert.deepEqual(
    routeRasterAnswer({ scale: 'classic', purpose: 'draw', coins: true, viewKey: VK, bounds: COV }, { ...current, style: 'sides' }),
    { cache: false, draw: true, updateCommittedBaseline: true },
  );
  assert.deepEqual(
    routeRasterAnswer({ scale: 'walls', purpose: 'warm', coins: true, viewKey: VK, bounds: COV }, { ...current, style: 'sides' }),
    { cache: false, draw: false, updateCommittedBaseline: false },
  );
  assert.deepEqual(
    routeRasterAnswer({ scale: 'apart', purpose: 'draw', coins: true, viewKey: VK, bounds: COV }, { ...current, style: 'sides' }),
    { cache: false, draw: false, updateCommittedBaseline: false },
  );

  // Warm answer while not previewing: cached, never drawn, never touches committed baseline.
  assert.deepEqual(
    routeRasterAnswer({ scale: 'walls', purpose: 'warm', coins: true, viewKey: VK, bounds: COV }, current),
    { cache: true, draw: false, updateCommittedBaseline: false },
  );
  // Warm answer landing after panel closed (`allowCacheOther: false`): neither cached nor drawn.
  assert.deepEqual(
    routeRasterAnswer({ scale: 'walls', purpose: 'warm', coins: true, viewKey: VK, bounds: COV }, { ...current, allowCacheOther: false }),
    { cache: false, draw: false, updateCommittedBaseline: false },
  );
  // Warm answer landing for a scale the user started previewing meanwhile: cached and drawn, without touching committed baseline.
  assert.deepEqual(
    routeRasterAnswer({ scale: 'walls', purpose: 'warm', coins: true, viewKey: VK, bounds: COV }, { ...current, preview: 'walls' }),
    { cache: true, draw: true, updateCommittedBaseline: false },
  );
  // Warm answer landing for a scale the user committed while it was in flight (and not drawn yet): drawn as committed.
  assert.deepEqual(
    routeRasterAnswer({ scale: 'walls', purpose: 'warm', coins: true, viewKey: VK, bounds: COV }, { ...current, committed: 'walls', drawnScale: 'apart' }),
    { cache: true, draw: true, updateCommittedBaseline: true },
  );

  // Preview draw answer matching hovered row: drawn without moving committed baseline; stale view dropped.
  assert.deepEqual(
    routeRasterAnswer({ scale: 'classic', purpose: 'draw', coins: true, viewKey: VK, bounds: COV }, { ...current, preview: 'classic' }),
    { cache: true, draw: true, updateCommittedBaseline: false },
  );
  assert.deepEqual(
    routeRasterAnswer({ scale: 'classic', purpose: 'draw', coins: true, viewKey: 'old', bounds: COV }, { ...current, preview: 'classic' }),
    { cache: false, draw: false, updateCommittedBaseline: false },
  );

  // Late preview answer after pointer moved to another row: never drawn, cached for later hover.
  assert.deepEqual(
    routeRasterAnswer({ scale: 'walls', purpose: 'draw', coins: true, viewKey: VK, bounds: COV }, { ...current, preview: 'classic' }),
    { cache: true, draw: false, updateCommittedBaseline: false },
  );
  // Late preview answer after leaving the menu (`preview: null`, committed still `'apart'`): never drawn.
  assert.deepEqual(
    routeRasterAnswer({ scale: 'walls', purpose: 'draw', coins: true, viewKey: VK, bounds: COV }, current),
    { cache: true, draw: false, updateCommittedBaseline: false },
  );
  assert.deepEqual(
    routeRasterAnswer({ scale: 'walls', purpose: 'draw', coins: true, viewKey: VK, bounds: COV }, { ...current, allowCacheOther: false }),
    { cache: false, draw: false, updateCommittedBaseline: false },
  );

  // Committed draw answer: drawn and updates baseline; cached only if bounds still cover current view.
  assert.deepEqual(
    routeRasterAnswer({ scale: 'apart', purpose: 'draw', coins: true, viewKey: VK, bounds: COV }, current),
    { cache: true, draw: true, updateCommittedBaseline: true },
  );
  assert.deepEqual(
    routeRasterAnswer({ scale: 'apart', purpose: 'draw', coins: true, viewKey: VK, bounds: { t0: 0, t1: 500, p0: 80, p1: 220 } }, current),
    { cache: false, draw: true, updateCommittedBaseline: true },
  );
});

/** Minimal DOM harness to exercise `openSelectMenu`, `setSelectPreview` and `installClassicSelects` in Node. */
function withFakeDom(run: (env: {
  doc: FakeDoc;
  makeSelect: (options: readonly [value: string, text: string][], selectedIndex: number) => FakeEl;
  menus: () => FakeEl[];
}) => void): void {
  const prev = {
    document: (globalThis as { document?: unknown }).document,
    window: (globalThis as { window?: unknown }).window,
    getComputedStyle: (globalThis as { getComputedStyle?: unknown }).getComputedStyle,
    Element: (globalThis as { Element?: unknown }).Element,
  };
  const doc = new FakeDoc();
  const winListeners = new Map<string, Set<(...a: unknown[]) => void>>();
  const fakeWindow = {
    innerWidth: 1440,
    innerHeight: 900,
    addEventListener(type: string, fn: (...a: unknown[]) => void) {
      let set = winListeners.get(type); if (!set) { set = new Set(); winListeners.set(type, set); }
      set.add(fn);
    },
    removeEventListener(type: string, fn: (...a: unknown[]) => void) { winListeners.get(type)?.delete(fn); },
  };
  (globalThis as { document?: unknown }).document = doc;
  (globalThis as { window?: unknown }).window = fakeWindow;
  (globalThis as { getComputedStyle?: unknown }).getComputedStyle = () => ({ getPropertyValue: () => '4' });
  (globalThis as { Element?: unknown }).Element = FakeEl;
  const makeSelect = (opts: readonly [value: string, text: string][], selectedIndex: number): FakeEl => {
    const sel = doc.createElement('select');
    sel.options = opts.map(([value, text]) => ({ value, text, disabled: false }));
    sel.selectedIndex = selectedIndex;
    sel.setAttribute('aria-label', 'Colour scale');
    doc.body.append(sel);
    return sel;
  };
  const menus = (): FakeEl[] => doc.body.children.filter(c => c.classList.contains('menu'));
  try {
    run({ doc, makeSelect, menus });
  } finally {
    closeMenus();
    for (const [k, v] of Object.entries(prev)) {
      if (v === undefined) delete (globalThis as Record<string, unknown>)[k];
      else (globalThis as Record<string, unknown>)[k] = v;
    }
  }
}

class FakeClassList {
  readonly #set = new Set<string>();
  setFrom(name: string): void { this.#set.clear(); for (const part of name.split(/\s+/)) if (part) this.#set.add(part); }
  add(...names: string[]): void { for (const n of names) if (n) this.#set.add(n); }
  remove(...names: string[]): void { for (const n of names) this.#set.delete(n); }
  contains(name: string): boolean { return this.#set.has(name); }
  toggle(name: string, force?: boolean): boolean {
    const on = force ?? !this.#set.has(name);
    if (on) this.#set.add(name); else this.#set.delete(name);
    return on;
  }
}

class FakeEl {
  readonly tagName: string;
  readonly classList = new FakeClassList();
  readonly dataset: Record<string, string> = {};
  readonly style: Record<string, string> = {};
  readonly #attrs = new Map<string, string>();
  readonly #listeners = new Map<string, Set<(e: unknown) => void>>();
  readonly children: FakeEl[] = [];
  parent: FakeEl | null = null;
  textContent = '';
  disabled = false;
  multiple = false;
  size = 1;
  offsetWidth = 200;
  offsetHeight = 28;
  selectedIndex = 0;
  options: { value: string; text: string; disabled: boolean }[] = [];
  onpointerenter: (() => void) | null = null;
  onpointerleave: (() => void) | null = null;
  onfocus: (() => void) | null = null;
  onclick: (() => void) | null = null;
  constructor(private readonly doc: FakeDoc, tag: string) { this.tagName = tag.toUpperCase(); }
  get className(): string { return ''; }
  set className(name: string) { this.classList.setFrom(name); }
  get value(): string { return this.options[this.selectedIndex]?.value ?? ''; }
  get isConnected(): boolean { let cur: FakeEl | null = this; while (cur) { if (cur === this.doc.body) return true; cur = cur.parent; } return false; }
  setAttribute(name: string, value: string): void { this.#attrs.set(name, value); }
  getAttribute(name: string): string | null { return this.#attrs.get(name) ?? null; }
  append(...items: (FakeEl | string)[]): void {
    for (const item of items) {
      if (typeof item === 'string') { this.textContent += item; continue; }
      item.remove();
      item.parent = this;
      this.children.push(item);
    }
  }
  before(item: FakeEl): void {
    if (!this.parent) return;
    item.remove();
    const i = this.parent.children.indexOf(this);
    item.parent = this.parent;
    this.parent.children.splice(Math.max(0, i), 0, item);
  }
  remove(): void {
    if (!this.parent) return;
    const i = this.parent.children.indexOf(this);
    if (i >= 0) this.parent.children.splice(i, 1);
    this.parent = null;
  }
  contains(node: unknown): boolean {
    let cur = node as FakeEl | null;
    while (cur) { if (cur === this) return true; cur = cur.parent; }
    return false;
  }
  closest(selector: string): FakeEl | null {
    let cur: FakeEl | null = this;
    while (cur) {
      if (selector === 'select' && cur.tagName === 'SELECT') return cur;
      if (selector === 'dialog' && cur.tagName === 'DIALOG') return cur;
      if (selector === '.menu' && cur.classList.contains('menu')) return cur;
      cur = cur.parent;
    }
    return null;
  }
  querySelector(): FakeEl | null { return null; }
  getBoundingClientRect(): { left: number; top: number; right: number; bottom: number; width: number; height: number } {
    return { left: 20, top: 40, right: 220, bottom: 68, width: 200, height: 28 };
  }
  focus(): void { this.doc.activeElement = this; this.onfocus?.(); }
  scrollIntoView(): void {}
  addEventListener(type: string, fn: (e: unknown) => void): void {
    let set = this.#listeners.get(type); if (!set) { set = new Set(); this.#listeners.set(type, set); }
    set.add(fn);
  }
  removeEventListener(type: string, fn: (e: unknown) => void): void { this.#listeners.get(type)?.delete(fn); }
  dispatchEvent(event: Event): boolean {
    for (const fn of [...(this.#listeners.get(event.type) ?? [])]) fn(event);
    return true;
  }
}

class FakeDoc {
  readonly documentElement: FakeEl;
  readonly body: FakeEl;
  activeElement: FakeEl | null = null;
  readonly #listeners = new Map<string, Set<(e: unknown) => void>>();
  constructor() {
    this.documentElement = new FakeEl(this, 'html');
    this.body = new FakeEl(this, 'body');
  }
  createElement(tag: string): FakeEl { return new FakeEl(this, tag); }
  querySelectorAll(): FakeEl[] { return []; }
  addEventListener(type: string, fn: (e: unknown) => void): void {
    let set = this.#listeners.get(type); if (!set) { set = new Set(); this.#listeners.set(type, set); }
    set.add(fn);
  }
  removeEventListener(type: string, fn: (e: unknown) => void): void { this.#listeners.get(type)?.delete(fn); }
  emit(type: string, event: unknown): void { for (const fn of [...(this.#listeners.get(type) ?? [])]) fn(event); }
}

test('openSelectMenu calls registered preview with option values and null, and installClassicSelects opens preview lists in every frame', () => {
  withFakeDom(({ doc, makeSelect, menus }) => {
    const opts: [string, string][] = [['classic', 'Classic'], ['apart', 'Spot and perps apart'], ['walls', 'Walls']];
    const select = makeSelect(opts, 1);
    const seen: (string | null)[] = [];
    const events: string[] = [];
    select.addEventListener('input', () => events.push('input'));
    select.addEventListener('change', () => events.push('change'));
    setSelectPreview(select as unknown as HTMLSelectElement, value => seen.push(value));

    // Open menu: initial focus previews the chosen option's value (not its index).
    const m1 = openSelectMenu(select as unknown as HTMLSelectElement, true);
    assert.deepEqual(seen, ['apart']);
    const root1 = menus()[0]!;
    const rows1 = root1.children.filter(c => c.tagName === 'BUTTON');
    assert.equal(rows1.length, 3);

    // Hovering rows previews each option's value; leaving the menu sends null.
    rows1[0]!.onpointerenter?.();
    rows1[2]!.onpointerenter?.();
    root1.onpointerleave?.();
    // Focusing row 0 again, then closing without choosing sends null.
    rows1[0]!.onpointerenter?.();
    m1.close();
    assert.deepEqual(seen, ['apart', 'classic', 'walls', null, 'classic', null]);
    assert.equal(select.selectedIndex, 1);
    assert.deepEqual(events, []);

    // Choosing a different row commits it via input + change and does NOT call preview(null) afterwards.
    seen.length = 0;
    openSelectMenu(select as unknown as HTMLSelectElement, true);
    const rows2 = menus()[0]!.children.filter(c => c.tagName === 'BUTTON');
    rows2[2]!.onpointerenter?.();
    rows2[2]!.onclick?.();
    assert.equal(select.selectedIndex, 2);
    assert.equal(select.value, 'walls');
    assert.deepEqual(events, ['input', 'change']);
    assert.equal(seen.at(-1), 'walls', 'choosing leaves the previewed scale committed without a restore null');

    // Hovering another row then clicking the already-selected row ends the preview with null (no change event fires).
    seen.length = 0;
    events.length = 0;
    openSelectMenu(select as unknown as HTMLSelectElement, true);
    const rows3 = menus()[0]!.children.filter(c => c.tagName === 'BUTTON');
    rows3[0]!.onpointerenter?.();
    rows3[2]!.onclick?.();
    assert.deepEqual(events, []);
    assert.equal(seen.at(-1), null, 're-selecting the current option restores / clears preview');

    // In a non-Classic-95 frame (`editor`), installClassicSelects opens the page list for preview-registered selects only.
    doc.documentElement.dataset.frame = 'editor';
    doc.documentElement.dataset.bar = 'full';
    const plain = makeSelect([['auto', 'Auto'], ['off', 'Off']], 0);
    const stop = installClassicSelects(doc as unknown as Document);
    try {
      const fireMouse = (target: FakeEl): { defaultPrevented: boolean } => {
        const ev = { button: 0, target, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
        doc.emit('mousedown', ev);
        return ev;
      };
      const fireKey = (target: FakeEl, key: string, altKey = false): { defaultPrevented: boolean } => {
        const ev = { target, key, altKey, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
        doc.emit('keydown', ev);
        return ev;
      };

      // Plain select keeps the native dropdown in non-bevel frames.
      assert.equal(fireMouse(plain).defaultPrevented, false);
      assert.equal(menus().length, 0);

      // Registered preview select opens `.menu.list`, and a second click on the box closes it with preview(null).
      seen.length = 0;
      assert.equal(fireMouse(select).defaultPrevented, true);
      assert.equal(menus().length, 1);
      assert.ok(menus()[0]!.classList.contains('list'));
      assert.equal(select.classList.contains('open'), true);
      assert.equal(fireMouse(select).defaultPrevented, true);
      assert.equal(menus().length, 0);
      assert.equal(seen.at(-1), null);

      // Arrow keys alone do not hijack native stepping; F4 and Alt+ArrowDown open the page list.
      assert.equal(fireKey(select, 'ArrowDown', false).defaultPrevented, false);
      assert.equal(menus().length, 0);
      assert.equal(fireKey(select, 'F4', false).defaultPrevented, true);
      assert.equal(menus().length, 1);
      closeMenus();
      assert.equal(fireKey(select, 'ArrowDown', true).defaultPrevented, true);
      assert.equal(menus().length, 1);
      closeMenus();
    } finally {
      stop();
    }
  });
});
