import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { FakeElement, FakePage } from './fake-dom.mts';
import {
  GLASS_DEFAULTS, GLASS_OWN, SURFACE_GLASSES, lightOf, readGlass,
  type GlassSettings, type SurfaceGlass,
} from '../src/app/glass/surface.ts';
import { HAND_DEFAULTS } from '../src/app/glass/hand.ts';
import { DEFAULT_LOOK, resolveLook, type LookSnapshot } from '../src/app/look.ts';
import {
  CUSTOM_THEMES_KEY, exportThemes, importThemes, loadCustomThemes, mergeThemes,
  newTheme, readCustomTheme, registerCustomThemes, storeCustomThemes,
} from '../src/app/custom-themes.ts';
import { PALETTES, setCustomPalettes } from '../src/app/theme.ts';
import { resolveChrome } from '../src/app/chrome-profile.ts';
import { Store, initialState } from '../src/app/store.ts';
import { dismissToast } from '../src/app/toast.ts';
import { createLookPreview } from '../src/app/look-preview.ts';
import { previewPricePoint } from '../src/app/look-preview-map.ts';
import { createPreviewWaves, previewGlassParams, type PreviewGlassRect } from '../src/app/look-preview-waves.ts';
import { closeLookStudio, glassSwatchVars, isLookStudioOpen, openLookStudio } from '../src/app/look-studio.ts';
import { TAKE_MS, createStudioGlass, sheetOf } from '../src/app/studio-glass.ts';
import { LIFE_MS, createSheetWaves, ringAt } from '../src/app/glass/sheet-waves.ts';
import { feedTape, setOrderSink, sheetTakes } from '../src/app/glass/sheet-feed.ts';
import { STRIDE, type TapeRing } from '../src/app/tape/ring.ts';

interface RecordingCtx {
  ctx: CanvasRenderingContext2D;
  ops: string[];
  drawImageSources: unknown[];
}

function makeRecordingCtx(): RecordingCtx {
  const ops: string[] = [];
  const drawImageSources: unknown[] = [];
  const grad = { addColorStop: () => {} };
  const ctx = {
    fillStyle: '',
    strokeStyle: '',
    shadowColor: '',
    shadowBlur: 0,
    font: '',
    textAlign: 'start',
    textBaseline: 'alphabetic',
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    imageSmoothingEnabled: true,
    lineWidth: 1,
    lineJoin: 'miter',
    lineCap: 'butt',
    setTransform: () => { ops.push('setTransform'); },
    getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
    scale: () => { ops.push('scale'); },
    translate: () => { ops.push('translate'); },
    clearRect: () => { ops.push('clearRect'); },
    fillRect: () => { ops.push('fillRect'); },
    rect: () => { ops.push('rect'); },
    roundRect: () => { ops.push('roundRect'); },
    clip: () => { ops.push('clip'); },
    beginPath: () => { ops.push('beginPath'); },
    moveTo: () => { ops.push('moveTo'); },
    lineTo: () => { ops.push('lineTo'); },
    closePath: () => { ops.push('closePath'); },
    fill: () => { ops.push('fill'); },
    stroke: () => { ops.push('stroke'); },
    arc: () => { ops.push('arc'); },
    setLineDash: () => { ops.push('setLineDash'); },
    createLinearGradient: () => { ops.push('linearGrad'); return grad; },
    createRadialGradient: () => { ops.push('radialGrad'); return grad; },
    createPattern: () => { ops.push('createPattern'); return {} as CanvasPattern; },
    fillText: (text: string) => { ops.push(`text:${text}`); },
    drawImage: (src: unknown) => { ops.push('drawImage'); drawImageSources.push(src); },
    save: () => { ops.push('save'); },
    restore: () => { ops.push('restore'); },
  } as unknown as CanvasRenderingContext2D;
  return { ctx, ops, drawImageSources };
}

interface StudioHarness {
  pg: FakePage;
  fns: EventTarget;
  storageMap: Map<string, string>;
  flushRaf: (now?: number) => void;
  ctxOf: (canvas: FakeElement) => RecordingCtx | undefined;
  teardown: () => void;
}

function installStudioHarness(withShadow = false): StudioHarness {
  const pg = new FakePage();
  const baseTeardown = pg.install();
  const fns = new EventTarget();
  const storageMap = new Map<string, string>();
  const scheduled = new Map<number, FrameRequestCallback>();
  let nextRaf = 0;

  const origWindow = globalThis.window;
  const origMatchMedia = globalThis.matchMedia;
  const origRaf = globalThis.requestAnimationFrame;
  const origCancelRaf = globalThis.cancelAnimationFrame;
  const origGcs = globalThis.getComputedStyle;
  const origPerf = globalThis.performance;
  const origCreate = document.createElement;
  const origRo = globalThis.ResizeObserver;
  const proto = FakeElement.prototype as unknown as Record<string, unknown>;
  const origGetRootNode = proto.getRootNode;
  const origGetContext = proto.getContext;
  const origAttachShadow = proto.attachShadow;

  const patchEl = (node: FakeElement): FakeElement => {
    const st = node.style as Record<string, unknown>;
    if (typeof st.removeProperty !== 'function') {
      Object.defineProperty(st, 'removeProperty', {
        value(this: Record<string, string>, name: string) { delete this[name]; return ''; },
        configurable: true,
      });
    }
    return node;
  };
  patchEl(pg.html);
  patchEl(pg.body);

  Object.assign(window, {
    innerWidth: 1280,
    innerHeight: 800,
    devicePixelRatio: 1,
    addEventListener: fns.addEventListener.bind(fns),
    removeEventListener: fns.removeEventListener.bind(fns),
    localStorage: {
      get length() { return storageMap.size; },
      key: (i: number) => [...storageMap.keys()][i] ?? null,
      getItem: (k: string) => storageMap.get(k) ?? null,
      setItem: (k: string, v: string) => { storageMap.set(k, v); },
      removeItem: (k: string) => { storageMap.delete(k); },
      clear: () => { storageMap.clear(); },
    },
  });
  const fineMm = (q: string) => ({ matches: !q.includes('coarse') && !q.includes('reduce'), addEventListener() {}, removeEventListener() {} });
  (window as unknown as { matchMedia: typeof fineMm }).matchMedia = fineMm;
  (globalThis as unknown as { matchMedia: typeof fineMm }).matchMedia = fineMm;
  Object.assign(globalThis, {
    requestAnimationFrame: (fn: FrameRequestCallback) => { scheduled.set(++nextRaf, fn); return nextRaf; },
    cancelAnimationFrame: (id: number) => { scheduled.delete(id); },
    getComputedStyle: () => ({ getPropertyValue: () => '', borderLeftWidth: '1', borderRightWidth: '1' }),
    performance: { now: () => 1000 },
  });
  class FakeResizeObserver {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  }
  globalThis.ResizeObserver = FakeResizeObserver as unknown as typeof ResizeObserver;

  proto.getRootNode = () => document;
  proto.offsetHeight = 28;
  proto.offsetWidth = 80;
  proto.clientWidth = 78;
  proto.getContext = function getContext(this: FakeElement, kind: string) {
    if (kind !== '2d') return null;
    const holder = this as unknown as { __rec?: RecordingCtx };
    if (!holder.__rec) holder.__rec = makeRecordingCtx();
    return holder.__rec.ctx;
  };
  if (withShadow) {
    proto.attachShadow = function attachShadow(this: FakeElement, init: { mode: string }) {
      const sr = patchEl(new FakeElement('#SHADOW-ROOT'));
      (sr as unknown as { mode: string; host: FakeElement }).mode = init.mode;
      (sr as unknown as { mode: string; host: FakeElement }).host = this;
      (this as unknown as { shadowRoot: FakeElement }).shadowRoot = sr;
      return sr;
    };
  }
  document.createElement = ((tag: string) => {
    const n = patchEl(new FakeElement(tag.toUpperCase()));
    if (tag.toLowerCase() === 'canvas') {
      (n as unknown as { width: number; height: number }).width = 0;
      (n as unknown as { width: number; height: number }).height = 0;
    }
    return n;
  }) as unknown as typeof document.createElement;

  return {
    pg,
    fns,
    storageMap,
    flushRaf: (now = 1016) => {
      for (const [id, fn] of [...scheduled]) { scheduled.delete(id); fn(now); }
    },
    ctxOf: (canvas: FakeElement) => (canvas as unknown as { __rec?: RecordingCtx }).__rec,
    teardown: () => {
      closeLookStudio();
      dismissToast();
      setCustomPalettes({});
      document.createElement = origCreate;
      if (origGetRootNode === undefined) delete proto.getRootNode; else proto.getRootNode = origGetRootNode;
      if (origGetContext === undefined) delete proto.getContext; else proto.getContext = origGetContext;
      if (origAttachShadow === undefined) delete proto.attachShadow; else proto.attachShadow = origAttachShadow;
      delete proto.offsetHeight;
      delete proto.offsetWidth;
      delete proto.clientWidth;
      if (origRo === undefined) delete (globalThis as Record<string, unknown>).ResizeObserver;
      else globalThis.ResizeObserver = origRo;
      globalThis.requestAnimationFrame = origRaf;
      globalThis.cancelAnimationFrame = origCancelRaf;
      globalThis.getComputedStyle = origGcs;
      globalThis.performance = origPerf;
      globalThis.matchMedia = origMatchMedia;
      globalThis.window = origWindow;
      baseTeardown();
    },
  };
}

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; };
}

test('Design Studio Glass tab: every glass listed whatever Waves is, hover preview, click staging, sliders, Hold to compare, Close, Apply, and Reset', () => {
  const h = installStudioHarness(false);
  try {
    const anchor = document.createElement('button');
    document.body.append(anchor);
    const state = initialState();
    state.theme = 'nightfall';
    state.themePicked = true;
    state.look = { ...DEFAULT_LOOK };
    state.material = 'solid';
    state.glass = { ...GLASS_DEFAULTS };
    const store = new Store(state);
    let appliedCount = 0;

    const open = () => openLookStudio(anchor, store, {
      onApplied: () => { appliedCount++; },
      onEditCustomTheme: () => {},
      onCustomizeBar: () => {},
    });

    // 1. Opens in Waves = Solid: the Glass tab lists all five glasses, none worn; picking one switches Waves on with it.
    open();
    const glassTab = () => h.pg.body.querySelector('.ls-tab[data-tab="glass"]')!;
    const glassPane = () => h.pg.body.querySelector('.ls-pane-glass')!;
    const tileOf = (kind: SurfaceGlass) => h.pg.body.querySelector(`.ls-glass-tile[data-glass-kind="${kind}"]`)!;
    const wavesBtns = () => h.pg.body.querySelectorAll('.ls-pane-glass .ls-seg button');
    assert.equal(glassPane().hidden, true, 'the Studio opens on Style');
    glassTab().click();
    assert.equal(glassPane().hidden, false, 'the Glass tab opens while Waves is Solid');
    assert.equal(glassTab().getAttribute('aria-selected'), 'true');
    assert.equal(h.pg.body.querySelector('.ls-pane-style')!.hidden, true);
    assert.equal(h.pg.body.querySelector('.ls-mini-panel')!.hidden, false, 'the miniature opens a pop-up on the Glass tab');
    for (const kind of SURFACE_GLASSES) assert.equal(tileOf(kind).getAttribute('aria-pressed'), 'false', `${kind} is not worn while Waves is Solid`);

    // Hovering a glass shows it in the miniature though Waves is Solid; leaving puts Solid back.
    (tileOf('smoked') as unknown as FakeElement & { onpointerenter?: (e: { pointerType: string }) => void }).onpointerenter?.({ pointerType: 'mouse' });
    h.flushRaf();
    assert.equal(h.pg.body.querySelector('.ls-mini-waves')!.hidden, false, 'a hovered glass is seen as glass');
    assert.equal(h.pg.body.querySelector('.ls-mini-waves')!.dataset.glassKind, 'smoked');
    (h.pg.body.querySelector('.ls-glass-tiles')! as unknown as FakeElement & { onpointerleave?: () => void }).onpointerleave?.();
    h.flushRaf();
    assert.equal(h.pg.body.querySelector('.ls-mini-waves')!.hidden, true, 'leaving returns to Solid');
    assert.equal(h.pg.body.querySelector('.ls-dirty-pip')!.dataset.dirty, '0');

    wavesBtns()[1]!.click();
    const tiles = h.pg.body.querySelectorAll('.ls-glass-tile');
    assert.deepEqual(tiles.map(t => t.dataset.glassKind), [...SURFACE_GLASSES], 'renders all five Pop-up glass kinds');
    assert.equal(h.pg.body.querySelector('.ls-glass-tiles')!.querySelectorAll('canvas').length, 0, 'swatches are pure CSS, never five canvases');
    for (const kind of SURFACE_GLASSES) {
      const tile = h.pg.body.querySelector(`.ls-glass-tile[data-glass-kind="${kind}"]`)!;
      const swatch = tile.querySelector('.ls-glass-swatch')!;
      const expected = glassSwatchVars(kind, true);
      for (const [k, v] of Object.entries(expected)) {
        assert.equal(swatch.style[k], v, `${kind} swatch sets ${k} from lightOf`);
      }
    }
    assert.equal(tileOf('satin').getAttribute('aria-pressed'), 'true', 'Satin is the glass Waves starts with');
    wavesBtns()[0]!.click();
    assert.equal(tileOf('satin').getAttribute('aria-pressed'), 'false');
    tileOf('fluted').click();
    assert.equal(wavesBtns()[1]!.getAttribute('aria-pressed'), 'true', 'picking a glass switches Waves on');
    assert.equal(h.pg.body.querySelectorAll('.ls-glass-tune .ls-glass-slider').length, 4, 'the four sliders are in sight, not folded');

    // 2. Close without Apply writes nothing to store.state.glass or store.state.material.
    h.pg.body.querySelector('.ls-glass-tile[data-glass-kind="frosted"]')!.click();
    closeLookStudio();
    assert.equal(isLookStudioOpen(), false);
    assert.equal(store.state.material, 'solid', 'Close without Apply leaves material untouched');
    assert.deepEqual(store.state.glass, GLASS_DEFAULTS, 'Close without Apply leaves store.state.glass untouched');
    assert.equal(appliedCount, 0);

    // 3. Re-open with Waves already Glass so glass-only edits test isDirty, hover preview, staging, Fine-tune, and Compare!
    store.set({ material: 'glass', glass: { ...GLASS_DEFAULTS } });
    open();
    const dirtyPip = h.pg.body.querySelector('.ls-dirty-pip')!;
    const compareBtn = h.pg.body.querySelector('.ls-compare-btn')! as unknown as FakeElement & {
      disabled: boolean;
      onpointerdown?: (e: { pointerType: string; button: number; pointerId: number }) => void;
      onpointerup?: (e: { pointerType: string }) => void;
    };
    const captionState = h.pg.body.querySelector('.ls-caption-state')!;
    const captionName = h.pg.body.querySelector('.ls-caption-name')!;
    const wavesCanvas = h.pg.body.querySelector('.ls-mini-waves')!;
    const floatingPanel = h.pg.body.querySelector('.ls-mini-panel')!;
    assert.equal(dirtyPip.dataset.dirty, '0', 'starts clean');
    assert.equal(compareBtn.disabled, true, 'Hold to compare starts disabled when clean');
    assert.equal(floatingPanel.hidden, true, 'App mode starts unobstructed on the Style tab');
    glassTab().click();
    assert.equal(floatingPanel.hidden, false, 'the Glass tab surfaces the floating panel over the map');

    // Hovering Frosted previews in miniature and surfaces floating panel without dirtying or mutating store.
    const glassTilesWrap = h.pg.body.querySelector('.ls-glass-tiles')! as unknown as FakeElement & { onpointerleave?: () => void };
    const frostedTile = h.pg.body.querySelector('.ls-glass-tile[data-glass-kind="frosted"]')! as unknown as FakeElement & {
      onpointerenter?: (e: { pointerType: string }) => void;
    };
    frostedTile.onpointerenter?.({ pointerType: 'mouse' });
    h.flushRaf();
    assert.equal(wavesCanvas.dataset.glassKind, 'frosted', 'hovering Frosted previews Frosted in miniature');
    assert.ok(captionName.textContent.includes('Frosted'), 'caption reflects hovered Frosted kind');
    assert.equal(dirtyPip.dataset.dirty, '0', 'hover preview never marks Studio dirty');
    assert.equal(store.state.glass.kind, 'satin', 'hover preview never mutates store.state.glass');

    glassTilesWrap.onpointerleave?.();
    h.flushRaf();
    assert.equal(wavesCanvas.dataset.glassKind, 'satin', 'leaving Pop-up glass restores staged Satin');

    // Clicking Fluted stages it, counts toward isDirty, enables Compare, and keeps panel preview surfaced.
    const flutedTile = h.pg.body.querySelector('.ls-glass-tile[data-glass-kind="fluted"]')!;
    flutedTile.click();
    assert.equal(flutedTile.getAttribute('aria-pressed'), 'true', 'clicking Fluted stages it');
    assert.equal(wavesCanvas.dataset.glassKind, 'fluted', 'miniature updates immediately to Fluted');
    assert.equal(floatingPanel.hidden, false, 'clicking Pop-up glass keeps floating panel visible for Compare');
    assert.equal(dirtyPip.dataset.dirty, '1', 'isDirty counts Pop-up glass-only changes');
    assert.equal(compareBtn.disabled, false, 'glass-only edit enables Hold to compare');
    assert.equal(store.state.glass.kind, 'satin', 'staging never writes store before Apply');

    // The sliders start at Fluted's own values, the way back hidden until one is moved.
    const glassResetBtn = h.pg.body.querySelector('.ls-glass-reset')!;
    assert.equal(glassResetBtn.hidden, true, 'Back to this glass\'s own values stays hidden with no overrides');

    const sliderOf = (key: 'rim' | 'calm' | 'frost' | 'split') =>
      h.pg.body.querySelector(`.ls-glass-slider[data-glass-slider="${key}"]`)! as unknown as FakeElement & {
        value: string;
        oninput?: () => void;
      };
    assert.equal(sliderOf('rim').value, String(GLASS_OWN.fluted.rim));
    assert.equal(sliderOf('calm').value, String(GLASS_OWN.fluted.calm));
    assert.equal(sliderOf('frost').value, String(GLASS_OWN.fluted.frost));
    assert.equal(sliderOf('split').value, String(GLASS_OWN.fluted.split));

    // Adjust frost & rim sliders -> marks Fine-tune modified and shows Back-to-own button.
    const frostSlider = sliderOf('frost');
    frostSlider.value = '88';
    frostSlider.oninput?.();
    const rimSlider = sliderOf('rim');
    rimSlider.value = '40';
    rimSlider.oninput?.();
    assert.equal(glassTab().dataset.modified, '1', 'a moved slider lights the Glass tab\'s dot');
    assert.equal(glassResetBtn.hidden, false, 'Back to this glass\'s own values appears when overridden');

    // Hold to compare flips miniature & caption back to original Satin without mutating staged Fluted overrides.
    compareBtn.onpointerdown?.({ pointerType: 'mouse', button: 0, pointerId: 1 });
    assert.equal(captionState.dataset.comparing, '1', 'Hold to compare shows Original state');
    assert.ok(captionName.textContent.includes('Satin'), 'Hold to compare displays original Satin in caption');
    assert.equal(wavesCanvas.dataset.glassKind, 'satin', 'Hold to compare flips miniature to original Satin');
    assert.equal(floatingPanel.hidden, false, 'floating panel stays visible during Hold to compare');
    compareBtn.onpointerup?.({ pointerType: 'mouse' });
    assert.equal(captionState.dataset.comparing, '0', 'releasing Hold to compare restores draft');
    assert.equal(wavesCanvas.dataset.glassKind, 'fluted', 'releasing Hold to compare restores staged Fluted');
    assert.equal(frostSlider.value, '88', 'Hold to compare preserves staged Fine-tune overrides');
    assert.equal(rimSlider.value, '40');

    // Back to this glass's own values clears overrides while keeping Fluted staged.
    glassResetBtn.click();
    assert.equal(glassTab().dataset.modified, '0', 'Back to own clears the dot');
    assert.equal(glassResetBtn.hidden, true, 'Back to own hides once overrides are cleared');
    assert.equal(frostSlider.value, String(GLASS_OWN.fluted.frost), 'frost returns to Fluted default');
    assert.equal(rimSlider.value, String(GLASS_OWN.fluted.rim), 'rim returns to Fluted default');
    assert.equal(flutedTile.getAttribute('aria-pressed'), 'true', 'Fluted stays selected');

    // Stage a calm override and Apply -> atomically commits store.state.glass.
    const calmSlider = sliderOf('calm');
    calmSlider.value = '90';
    calmSlider.oninput?.();
    h.pg.body.querySelector('.ls-apply-btn')!.click();
    assert.equal(isLookStudioOpen(), false, 'Apply closes Studio');
    assert.equal(appliedCount, 1, 'onApplied fires once');
    assert.deepEqual(store.state.glass, { kind: 'fluted', rim: null, calm: 90, frost: null, split: null }, 'Apply writes staged glass to store.state.glass');

    // 4. Re-open, stage Smoked, press Escape (Close without Apply) -> store.state.glass unchanged.
    open();
    assert.equal(h.pg.body.querySelector('.ls-glass-tile[data-glass-kind="fluted"]')!.getAttribute('aria-pressed'), 'true');
    assert.equal(glassTab().dataset.modified, '1');
    h.pg.body.querySelector('.ls-glass-tile[data-glass-kind="smoked"]')!.click();
    h.pg.key('Escape');
    assert.equal(isLookStudioOpen(), false, 'Escape closes Studio');
    assert.deepEqual(store.state.glass, { kind: 'fluted', rim: null, calm: 90, frost: null, split: null }, 'Escape discards staged glass');

    // 5. Re-open and click Reset -> returns Waves to Solid and Pop-up glass to Satin (GLASS_DEFAULTS), then Apply commits it.
    open();
    h.pg.body.querySelector('.ls-reset-btn')!.click();
    assert.equal(wavesBtns()[0]!.getAttribute('aria-pressed'), 'true', 'Reset switches Waves back to Solid');
    assert.equal(tileOf('satin').getAttribute('aria-pressed'), 'false', 'no glass is worn on Solid');
    assert.equal(glassTab().dataset.modified, '0', 'Reset clears the sliders');
    h.pg.body.querySelector('.ls-apply-btn')!.click();
    assert.equal(store.state.material, 'solid', 'Apply after Reset writes Solid');
    assert.deepEqual(store.state.glass, GLASS_DEFAULTS, 'Apply after Reset writes default Satin glass');
  } finally {
    h.teardown();
  }
});

test('custom themes round-trip optional glass cleanly, preserve old saves without glass, and apply glass when picked in Design Studio', () => {
  const h = installStudioHarness(false);
  try {
    const copyWord = (s: string) => `${s} copy`;

    // 1. Theme without glass: absent stays absent through JSON, export/import, and storage.
    const legacy = newTheme('daylight', [], copyWord, 10, rng(1), {
      look: { ...DEFAULT_LOOK, design: 'linear' },
      material: 'solid',
    })!;
    assert.equal('glass' in legacy, false, 'theme without glass omits glass property');
    const legacyRound = readCustomTheme(JSON.parse(JSON.stringify(legacy)))!;
    assert.equal('glass' in legacyRound, false, 'readCustomTheme keeps absent glass absent');
    assert.deepEqual(legacyRound, legacy);
    const legacyFile = importThemes(exportThemes([legacy]));
    assert.ok('themes' in legacyFile);
    assert.equal('glass' in legacyFile.themes[0]!, false, 'export/import preserves absence of glass on old themes');

    // Old version-1 export lacking any glass key reads identically.
    const oldExport = JSON.stringify({
      format: 'liquiditymapperfast-themes',
      version: 1,
      themes: [{ name: 'Vintage', frame: 'editor', base: 'dark', colors: legacy.colors, material: 'glass' }],
    });
    const oldRead = importThemes(oldExport);
    assert.ok('themes' in oldRead);
    assert.equal(oldRead.themes[0]!.material, 'glass');
    assert.equal(oldRead.themes[0]!.glass, undefined);
    assert.equal('glass' in oldRead.themes[0]!, false);

    // 2. Theme with glass: round-trips kind + slider overrides byte-for-byte through export/import/merge/storage.
    const customGlass: GlassSettings = { kind: 'fluted', rim: 84, calm: null, frost: 60, split: 35 };
    const withGlass = newTheme('nightfall', [legacy], copyWord, 20, rng(2), {
      look: { ...DEFAULT_LOOK, design: 'frosted', fps: 'scope' },
      material: 'glass',
      glass: customGlass,
    })!;
    assert.deepEqual(withGlass.glass, customGlass);
    assert.deepEqual(readCustomTheme(JSON.parse(JSON.stringify(withGlass)))?.glass, customGlass);

    const exported = exportThemes([legacy, withGlass]);
    const imported = importThemes(exported);
    assert.ok('themes' in imported);
    const impLegacy = imported.themes.find(t => t.name === legacy.name)!;
    const impGlass = imported.themes.find(t => t.name === withGlass.name)!;
    assert.equal('glass' in impLegacy, false, 'exported list keeps glass absent on non-glass theme');
    assert.deepEqual(impGlass.glass, customGlass, 'exported list round-trips custom glass');
    const merged = mergeThemes([legacy], imported.themes, rng(3));
    assert.deepEqual(merged.list.find(t => t.name === withGlass.name)?.glass, customGlass, 'mergeThemes retains glass');

    // 3. Untrusted / malformed glass in theme files is sanitized via readGlass; empty/non-object glass stays absent.
    const sanitized = readCustomTheme({
      id: 'custom-safe1234',
      name: 'Sanitized',
      colors: withGlass.colors,
      glass: { kind: 'invalid', rim: 180, calm: -9, frost: 'bad', split: 42.6 },
    })!;
    assert.deepEqual(sanitized.glass, { kind: 'satin', rim: 100, calm: 0, frost: null, split: 43 }, 'malformed fields sanitize via readGlass');
    for (const emptyRaw of [{}, null, 'smoked', ['fluted'], 42]) {
      const th = readCustomTheme({ id: 'custom-empty123', name: 'Empty', colors: withGlass.colors, glass: emptyRaw })!;
      assert.equal(th.glass, undefined, `non-populated glass (${JSON.stringify(emptyRaw)}) stays absent`);
      assert.equal('glass' in th, false);
    }

    // 4. Design Studio `More themes` previews on hover, puts on glass when picked, and saves updated glass on Apply.
    const smokedGlass: GlassSettings = { kind: 'smoked', rim: 92, calm: null, frost: 20, split: null };
    const smokedTheme = newTheme('midnight', [legacy], s => `${s} Smoked`, 30, rng(4), {
      look: { ...DEFAULT_LOOK, design: 'linear' },
      material: 'glass',
      glass: smokedGlass,
    })!;
    assert.equal(storeCustomThemes([legacy, smokedTheme]), true);
    registerCustomThemes([legacy, smokedTheme]);

    const anchor = document.createElement('button');
    document.body.append(anchor);
    const state = initialState();
    state.theme = legacy.id;
    state.themePicked = true;
    state.look = { ...legacy.look! };
    state.material = 'solid';
    state.glass = { ...GLASS_DEFAULTS };
    const store = new Store(state);

    openLookStudio(anchor, store, { onApplied: () => {}, onEditCustomTheme: () => {} });
    const wavesCanvas = h.pg.body.querySelector('.ls-mini-waves')!;

    // Open More themes -> hover smokedTheme previews smoked glass without mutating store -> click puts it on!
    h.pg.body.querySelector('.ls-theme-more')!.click();
    const smokedItem = h.pg.body.querySelectorAll('.menu-item').find(el => el.dataset.id === smokedTheme.id)! as unknown as FakeElement & {
      onfocus?: () => void;
    };
    smokedItem.onfocus?.();
    h.flushRaf();
    assert.equal(wavesCanvas.dataset.glassKind, 'smoked', 'hovering a custom theme in More themes previews its pop-up glass');
    assert.deepEqual(store.state.glass, GLASS_DEFAULTS, 'hovering custom theme never mutates store');

    smokedItem.click();
    assert.equal(h.pg.body.querySelector('.ls-glass-block')!.hidden, false, 'selecting glass custom theme reveals Pop-up glass');
    assert.equal(h.pg.body.querySelector('.ls-glass-tile[data-glass-kind="smoked"]')!.getAttribute('aria-pressed'), 'true', 'picking theme puts on its glass kind');
    assert.equal(h.pg.body.querySelector('.ls-glass-slider[data-glass-slider="rim"]')!.value, '92', 'picking theme puts on its slider overrides');

    // Edit Pop-up glass to Frosted with frost = 80 and Apply -> saved onto store AND persisted/exported on smokedTheme!
    h.pg.body.querySelector('.ls-glass-tile[data-glass-kind="frosted"]')!.click();
    const frostSlider = h.pg.body.querySelector('.ls-glass-slider[data-glass-slider="frost"]')! as unknown as FakeElement & {
      value: string;
      oninput?: () => void;
    };
    frostSlider.value = '80';
    frostSlider.oninput?.();
    h.pg.body.querySelector('.ls-apply-btn')!.click();

    const expectedSaved: GlassSettings = { kind: 'frosted', rim: null, calm: null, frost: 80, split: null };
    assert.deepEqual(store.state.glass, expectedSaved, 'Apply commits updated glass to store');
    const savedList = loadCustomThemes();
    assert.equal(h.storageMap.has(CUSTOM_THEMES_KEY), true);
    const reRead = importThemes(exportThemes(savedList));
    assert.ok('themes' in reRead);
    assert.deepEqual(reRead.themes.find(t => t.name === smokedTheme.name)?.glass, expectedSaved, 'Apply saves and exports updated glass on custom theme');
  } finally {
    h.teardown();
  }
});

test('miniature glass renderer parameters equal lightOf for all five kinds, slider overrides, and bar isolation across dark and light themes', () => {
  const h = installStudioHarness(true);
  try {
    // 1. Pure parameter bridge: panel rects match lightOf('panel', ...), bar/wall rects match lightOf('bar', ...).
    const samples: GlassSettings[] = [
      ...SURFACE_GLASSES.map((kind): GlassSettings => ({ kind, rim: null, calm: null, frost: null, split: null })),
      { kind: 'fluted', rim: 35, calm: 95, frost: 85, split: 15 },
      { kind: 'clear', rim: 0, calm: 100, frost: 40, split: 0 },
      { kind: 'smoked', rim: 100, calm: 0, frost: 100, split: 100 },
    ];
    for (const dark of [true, false]) {
      for (const g of samples) {
        assert.deepEqual(previewGlassParams('panel', g, dark), lightOf('panel', g, dark, 0), `panel ${g.kind} dark=${dark}`);
        assert.deepEqual(previewGlassParams('bar', g, dark), lightOf('bar', g, dark, 0), `bar ${g.kind} dark=${dark}`);
        assert.deepEqual(previewGlassParams('wall', g, dark), lightOf('bar', g, dark, 0), `wall ${g.kind} dark=${dark}`);
      }
    }

    // 2. Live miniature controller (`createLookPreview`): exact `lightOf` match on both dark & light themes, 0 map repaints on glass edits!
    const preview = createLookPreview({ sheets: null, css: '', tokenResetCss: '' });
    h.pg.body.append(preview.host as unknown as FakeElement);
    const hostEl = preview.host as unknown as FakeElement & { shadowRoot?: FakeElement };
    const scope = hostEl.shadowRoot!.querySelector('.ls-mini-scope')!;
    const mapCanvas = scope.querySelector('.ls-mini-map-canvas')!;
    const wavesCanvas = scope.querySelector('.ls-mini-waves')!;

    for (const themeId of ['nightfall', 'daylight'] as const) {
      const dark = PALETTES[themeId]!.dark;
      const snap: LookSnapshot = { theme: themeId, themePicked: true, look: { ...DEFAULT_LOOK } };
      preview.update(snap, 'glass');
      preview.setMode('panel');
      const drawsAfterTheme = Number(mapCanvas.dataset.draws);

      for (const g of samples) {
        preview.setGlass(g);
        assert.deepEqual(preview.glassLights.panel, lightOf('panel', g, dark, 0), `${themeId}/panel: lightOf exact match for ${g.kind}`);
        assert.deepEqual(preview.glassLights.bar, lightOf('bar', g, dark, 0), `${themeId}/bar: bars stay invariant for ${g.kind}`);
        assert.equal(wavesCanvas.dataset.glassKind, g.kind);
      }

      // States & menu mode also draws menu + card as panel rects with exact `lightOf('panel', ...)`.
      preview.setMode('states');
      const custom: GlassSettings = { kind: 'frosted', rim: 62, calm: 48, frost: 74, split: 30 };
      preview.setGlass(custom);
      assert.deepEqual(preview.glassLights.panel, lightOf('panel', custom, dark, 0), `${themeId}/states: lightOf exact match`);
      assert.equal(Number(mapCanvas.dataset.draws), drawsAfterTheme, `${themeId}: changing Pop-up glass triggers 0 map repaints`);
    }
    preview.destroy();

    // 3. Frost draws from the miniature's own map canvas when frost > 0 and skips frost when Clear (frost === 0).
    const waves = createPreviewWaves();
    const fakeMap = document.createElement('canvas');
    (fakeMap as unknown as { width: number; height: number }).width = 480;
    (fakeMap as unknown as { width: number; height: number }).height = 360;
    const p = PALETTES.nightfall!;
    const chrome = resolveChrome(p, resolveLook(p, DEFAULT_LOOK), 'glass');
    const rects: PreviewGlassRect[] = [
      { x: 0, y: 0, w: 768, h: 48, kind: 'bar', radius: 0 },
      { x: 240, y: 56, w: 240, h: 184, kind: 'panel', radius: 6 },
    ];
    const mapRect = { x: 155, y: 48, w: 480, h: 360 };

    waves.draw({ now: 1000, width: 768, height: 450, dpr: 1, mapRect, rects, palette: p, chrome, reducedMotion: false, glass: readGlass({ kind: 'clear' }), mapCanvas: fakeMap, mapRevision: 'nightfall|480|360|1' });
    const ctxRec = h.ctxOf(waves.canvas as unknown as FakeElement)!;
    assert.deepEqual(waves.lastPanelLight, lightOf('panel', readGlass({ kind: 'clear' }), true, 0));
    assert.equal(ctxRec.ops.filter(op => op === 'drawImage').length, 0, 'Clear glass (frost=0) does not draw blurred frost over the panel');

    ctxRec.ops.length = 0;
    waves.draw({ now: 1016, width: 768, height: 450, dpr: 1, mapRect, rects, palette: p, chrome, reducedMotion: false, glass: readGlass({ kind: 'frosted' }), mapCanvas: fakeMap, mapRevision: 'nightfall|480|360|1' });
    assert.deepEqual(waves.lastPanelLight, lightOf('panel', readGlass({ kind: 'frosted' }), true, 0));
    assert.ok(ctxRec.ops.includes('drawImage'), 'Frosted glass composites blurred frost from the miniature map canvas');

    ctxRec.ops.length = 0;
    waves.draw({ now: 1032, width: 768, height: 450, dpr: 1, mapRect, rects, palette: p, chrome, reducedMotion: false, glass: readGlass({ kind: 'fluted' }), mapCanvas: fakeMap, mapRevision: 'nightfall|480|360|1' });
    assert.deepEqual(waves.lastPanelLight, lightOf('panel', readGlass({ kind: 'fluted' }), true, 0));
    assert.ok(ctxRec.ops.filter(op => op === 'drawImage').length > 10, 'Fluted glass bends blurred frost slice by slice across vertical reeds');
    assert.ok(ctxRec.ops.includes('createPattern'), 'Fluted glass renders cached vertical reed relief pattern');
  } finally {
    h.teardown();
  }
});

test('glassSwatchVars mirrors lightOf signatures and Studio CSS honors no backdrop-filter over map, Bevel, Textmode, and reduced motion', () => {
  for (const dark of [true, false]) {
    const vars = Object.fromEntries(SURFACE_GLASSES.map(k => [k, glassSwatchVars(k, dark)])) as Record<SurfaceGlass, Readonly<Record<string, string>>>;
    assert.equal(vars.clear['--gs-ring'], '1', 'Clear swatch shows inner ring');
    assert.equal(vars.clear['--gs-frost'], '0.000', 'Clear swatch has zero frost');
    assert.equal(vars.satin['--gs-ring'], '0', 'Satin swatch suppresses inner ring');
    assert.ok(Number(vars.frosted['--gs-frost']) > Number(vars.satin['--gs-frost']), 'Frosted swatch has stronger frost than Satin');
    assert.ok(Number(vars.smoked['--gs-smoke']) > 0, `Smoked swatch darkens tint (dark=${dark})`);
    assert.ok(Number(vars.smoked['--gs-cap']) < Number(vars.satin['--gs-cap']), 'Smoked swatch is quietest inside');
    assert.ok(Number(vars.smoked['--gs-rim']) > Number(vars.satin['--gs-rim']), 'Smoked swatch has crispest rim');
    assert.notEqual(vars.fluted['--gs-rib-w'], '0px', 'Fluted swatch carries non-zero vertical reed width');
    assert.ok(Number(vars.fluted['--gs-rib-a']) > 0, 'Fluted swatch carries visible reed shading');
    for (const nonFluted of ['clear', 'satin', 'frosted', 'smoked'] as const) {
      assert.equal(vars[nonFluted]['--gs-rib-w'], '0px', `${nonFluted} swatch has zero reeds`);
      assert.equal(vars[nonFluted]['--gs-rib-a'], '0', `${nonFluted} swatch hides reed layer`);
    }
  }

  const previewCss = fs.readFileSync('src/app/chrome/studio-preview.css', 'utf8');
  const glassSection = previewCss.slice(previewCss.indexOf(':root.ls-mini-scope[data-ls-glass="1"]'));
  assert.ok(!glassSection.includes('backdrop-filter: blur('), 'Waves miniature never uses backdrop-filter blur over the map');
  assert.ok(glassSection.includes('backdrop-filter: none;'), 'Waves miniature explicitly clears backdrop-filter over the map');

  const studioCss = fs.readFileSync('src/app/chrome/studio.css', 'utf8');
  assert.doesNotMatch(studioCss, /:where\([^)]*::/, 'studio.css keeps pseudo-elements outside :where()');
  assert.ok(studioCss.includes(':where([data-frame="bevel"]) .look-studio .ls-glass-swatch'), 'studio.css gives Bevel crisp solid swatches');
  assert.ok(studioCss.includes(':where([data-frame="textmode"]) .look-studio .ls-glass-swatch'), 'studio.css gives Textmode crisp solid swatches');
  assert.ok(studioCss.includes('@media (prefers-reduced-motion: reduce)'), 'studio.css honours prefers-reduced-motion');
});

test('Pointer ripples: Rings first, sliders only for them, seen before it is chosen, kept by Apply alone, and Off leaves Waves as it is', () => {
  const h = installStudioHarness(false);
  try {
    const anchor = document.createElement('button');
    const store = new Store(initialState());
    store.set({ material: 'solid', hand: { ...HAND_DEFAULTS } });
    const open = (): void => openLookStudio(anchor, store, { onEditCustomTheme() {}, onApplied() {} });
    const btn = (s: string): FakeElement => h.pg.body.querySelector(`.ls-hand-seg button[data-hand="${s}"]`)!;
    const tune = (): FakeElement => h.pg.body.querySelector('.ls-hand-block .ls-glass-tune-body')!, dirty = (): string | undefined => h.pg.body.querySelector('.ls-dirty-pip')!.dataset.dirty;
    open();
    assert.deepEqual(h.pg.body.querySelectorAll('.ls-hand-seg button').map(b => b.dataset.hand), ['rings', 'wake', 'off']);
    btn('off').click(); assert.equal(dirty(), '1'); assert.equal(tune().hidden, true);
    assert.equal(h.pg.body.querySelector('.ls-waves-desc')!.hidden, false);
    btn('rings').click(); assert.equal(tune().hidden, false); assert.equal(btn('rings').getAttribute('aria-pressed'), 'true', 'rings asked for are glass asked for');
    const reach = h.pg.body.querySelector('[data-hand-slider="reach"]')! as unknown as FakeElement & { oninput(): void };
    reach.value = '80'; reach.oninput();
    closeLookStudio(); assert.deepEqual(store.state.hand, HAND_DEFAULTS, 'Close keeps nothing'); assert.equal(store.state.material, 'solid');
    open(); btn('wake').click(); h.pg.body.querySelectorAll('button').find(b => b.textContent === 'Apply')!.click();
    assert.equal(store.state.hand.style, 'wake'); assert.equal(store.state.material, 'glass');
  } finally { closeLookStudio(); h.teardown(); }
});

test('the miniature\'s waves start at the price and at the flow rows\' ends, and the pointer lays its own only where it is', () => {
  const h = installStudioHarness(false);
  try {
    const arcsAt = (elapsed: number, flowEnds: readonly { x: number; y: number; buy: boolean }[], touch?: { x: number; y: number }): Set<string> => {
      const waves = createPreviewWaves();
      const rec = makeRecordingCtx(), seen = new Set<string>();
      (rec.ctx as unknown as { arc: (x: number, y: number, r: number) => void }).arc = (x, y) => { seen.add(`${Math.round(x)},${Math.round(y)}`); };
      (waves.canvas as unknown as { getContext: () => unknown }).getContext = () => rec.ctx;
      waves.resetClock(0);
      if (touch) waves.hand.press(touch.x, touch.y, elapsed);
      waves.draw({
        now: elapsed, width: 768, height: 450, dpr: 1, mapRect: { x: 155, y: 48, w: 480, h: 360 }, rects: [],
        palette: PALETTES.nightfall!, chrome: resolveChrome(PALETTES.nightfall!, resolveLook(PALETTES.nightfall!, DEFAULT_LOOK), 'glass'), reducedMotion: false, flowEnds,
      });
      return seen;
    };
    const p = previewPricePoint(480, 360), price = `${Math.round(155 + p.x)},${Math.round(48 + p.y)}`;
    const ends = Array.from({ length: 9 }, (_, i) => ({ x: 90 + i, y: 100 + i * 18, buy: i % 3 !== 0 }));
    const allowed = new Set([price, ...ends.map(e => `${e.x},${e.y}`)]), all = new Set<string>();
    for (let at = 0; at < 20_000; at += 420) for (const c of arcsAt(at, ends)) { assert.ok(allowed.has(c), `a wave started at ${c}, where nothing trades`); all.add(c); }
    assert.equal(all.size, allowed.size, 'the price and every flow row, by venue and by size, takes its turn');
    assert.deepEqual([...arcsAt(600, [])], [price], 'without flow rows they all start at the price');
    assert.ok(arcsAt(600, ends, { x: 400, y: 20 }).has('400,20'), 'the pointer lays a ring where it is');
  } finally {
    h.teardown();
  }
});

test('the sheet behind the Studio: every glass keeps the page recognisable, each slider moves its own share one way', () => {
  const own = (kind: SurfaceGlass): GlassSettings => ({ kind, rim: null, calm: null, frost: null, split: null });
  for (const dark of [true, false]) {
    for (const kind of SURFACE_GLASSES) {
      const s = sheetOf(own(kind), dark);
      assert.equal(s.clear, kind === 'clear', 'only Clear shows the page itself');
      assert.equal(s.ribs, kind === 'fluted');
      if (kind !== 'clear') assert.ok(s.picture >= 0.24 && s.picture <= 0.85, `${kind} shows the page, and never all of it (${s.picture})`);
      if (kind !== 'clear') assert.ok(sheetOf({ ...own(kind), frost: 0 }, dark).picture > 0.2, `${kind} without Frost is no flat wall`);
      let last = sheetOf({ kind, rim: 0, calm: 100, frost: 0, split: 0 }, dark);
      for (const v of [25, 50, 75, 100]) {
        const next = sheetOf({ kind, rim: v, calm: 100 - v, frost: v, split: v }, dark);
        for (const k of ['picture', 'rim', 'inside', 'split'] as const) assert.ok(next[k] > last[k] && next[k] <= 1, `${kind} ${k} grows with its slider`);
        last = next;
      }
    }
    assert.equal(sheetOf(own('clear'), dark).picture, 0, 'Clear at rest draws no picture');
    assert.ok(sheetOf(own('smoked'), dark).dark > sheetOf(own('satin'), dark).dark, 'Smoked is the darkest');
  }
});

test('the sheet follows the glass on trial, goes with Solid and on a narrow screen, and leaves nothing running', () => {
  const h = installStudioHarness(false);
  const timers = new Map<number, number>(), origSet = globalThis.setTimeout, origClear = globalThis.clearTimeout;
  let id = 0;
  globalThis.setTimeout = ((_fn: () => void, ms: number) => { timers.set(++id, ms); return id; }) as unknown as typeof setTimeout;
  globalThis.clearTimeout = ((n: number) => { timers.delete(n); }) as unknown as typeof clearTimeout;
  try {
    const backdrop = document.createElement('div');
    document.body.append(backdrop);
    const sheet = createStudioGlass(backdrop, { bg: '#101418', dark: true, bid: '#22cc88', ask: '#ee5566' }), fake = backdrop as unknown as FakeElement;
    const satin: GlassSettings = { ...GLASS_DEFAULTS };
    sheet.place(false);
    sheet.show('solid', satin);
    assert.equal(fake.dataset.glass, undefined, 'Solid is the plain dim');
    assert.equal(timers.size, 0, 'and takes no picture');
    sheet.show('glass', satin);
    assert.equal(fake.dataset.glass, 'matte');
    assert.deepEqual([...timers.values()], [TAKE_MS], 'one picture waits, a fixed time away');
    const before = fake.style['--sg-picture'];
    sheet.show('glass', { ...satin, frost: 90 });
    assert.ok(Number(fake.style['--sg-picture']) > Number(before), 'a slider shows at once');
    assert.equal(timers.size, 1, 'and never doubles the clock');
    sheet.show('glass', { ...satin, kind: 'fluted' });
    assert.equal(fake.dataset.ribs, '1');
    sheet.show('glass', { ...satin, kind: 'clear' });
    assert.equal(fake.dataset.glass, 'clear');
    assert.equal(timers.size, 0, 'Clear shows the page itself, so no picture is taken');
    sheet.show('glass', satin);
    sheet.place(true);
    assert.equal(fake.dataset.glass, undefined, 'a Studio that covers the screen has nothing behind it');
    assert.equal(timers.size, 0);
    sheet.place(false);
    assert.equal(fake.dataset.glass, 'matte');
    sheet.destroy();
    assert.equal(timers.size, 0, 'closed, nothing is left running');
  } finally {
    globalThis.setTimeout = origSet; globalThis.clearTimeout = origClear;
    h.teardown();
  }
});

test('the open Studio dresses the page behind it: hover, Hold to compare, Solid, then Escape gives the focus back', () => {
  const h = installStudioHarness(false);
  try {
    const anchor = document.createElement('button');
    document.body.append(anchor);
    const state = initialState();
    state.theme = 'nightfall'; state.themePicked = true; state.material = 'glass'; state.glass = { ...GLASS_DEFAULTS };
    const store = new Store(state);
    openLookStudio(anchor, store, { onApplied: () => {}, onEditCustomTheme: () => {} });
    const backdrop = h.pg.body.querySelector('.look-studio-backdrop')!;
    const tile = (kind: SurfaceGlass) => h.pg.body.querySelector(`.ls-glass-tile[data-glass-kind="${kind}"]`)! as unknown as FakeElement & { onpointerenter?: (e: { pointerType: string }) => void };
    assert.equal(backdrop.dataset.glass, 'matte', 'opens in the glass that is on');
    tile('fluted').onpointerenter?.({ pointerType: 'mouse' });
    h.flushRaf();
    assert.equal(backdrop.dataset.ribs, '1', 'a glass pointed at shows behind');
    tile('clear').click();
    assert.equal(backdrop.dataset.glass, 'clear');
    const compare = h.pg.body.querySelector('.ls-compare-btn')! as unknown as FakeElement & { onpointerdown?: (e: object) => void };
    compare.onpointerdown?.({ pointerType: 'mouse', button: 0, pointerId: 1, preventDefault() {}, currentTarget: compare });
    h.flushRaf();
    assert.equal(backdrop.dataset.glass, 'matte', 'Hold to compare shows the glass one came with');
    h.fns.dispatchEvent(new Event('pointerup'));
    h.flushRaf();
    h.pg.body.querySelectorAll('.ls-pane-glass .ls-seg button')[0]!.click();
    assert.equal(backdrop.dataset.glass, undefined, 'Solid is the plain dim');
    h.pg.key('Escape');
    assert.equal(isLookStudioOpen(), false);
    assert.equal(document.activeElement, anchor, 'the keyboard goes back to the button that opened it');
    assert.equal(store.state.material, 'glass', 'and nothing was applied');
  } finally {
    h.teardown();
  }
  const css = fs.readFileSync('src/app/chrome/studio.css', 'utf8');
  assert.doesNotMatch(css.slice(css.indexOf('.look-studio-backdrop'), css.indexOf('.look-studio {')), /backdrop-filter\s*:|blur\(/, 'the sheet is never a live blur');
});

test('a ring behind the Studio grows, thins and is gone at the end of its life, and crosses a larger screen in the same time', () => {
  const ring = { x: 0, y: 0, amp: 1, side: 0 as const, at: 1_000 };
  assert.equal(ringAt(ring, 1_000, 1080).amp, 0, 'it comes up from nothing');
  let last = ringAt(ring, 1_100, 1080);
  for (let t = 1_300; t < 1_000 + LIFE_MS; t += 200) {
    const next = ringAt(ring, t, 1080);
    assert.ok(next.reach > last.reach && next.width > last.width && next.amp < last.amp && next.amp > 0, `at ${t}`);
    last = next;
  }
  assert.equal(ringAt(ring, 1_000 + LIFE_MS, 1080).amp, 0);
  assert.equal(ringAt(ring, 2_000, 2160).reach, 2 * ringAt(ring, 2_000, 1080).reach);
  assert.ok(ringAt({ ...ring, amp: 1.3 }, 2_000, 1080).width > ringAt({ ...ring, amp: 0.6 }, 2_000, 1080).width, 'a larger order, a longer wave');
  const h = installStudioHarness(false);
  try {
    assert.equal(createSheetWaves(document.createElement('canvas'), { dark: true, buy: [0, 1, 0], sell: [1, 0, 0] }, { studio: () => ({ x: 0, y: 0, w: 1, h: 1 }), gain: () => 1, changed: () => {} }), null, 'no WebGL2: no waves, and the calm sheet stays');
  } finally { h.teardown(); }
});

test('the sheet is fed each large order once, only while it takes them', () => {
  const h = installStudioHarness(false);
  try {
    const data = new Float32Array(8 * STRIDE), ring = { data, written: 0, first: 0, capacity: 8, t0: 0, p0: 100 } as unknown as { -readonly [K in keyof TapeRing]: TapeRing[K] };
    const add = (price: number, usd: number): void => { data.set([ring.written, price, usd, 0, 0, 0], (ring.written % 8) * STRIDE); ring.written++; };
    const spot = (price: number): { x: number; y: number } | null => price > 150 ? null : { x: price, y: 1 }, got: [number, number, number][] = [];
    add(1, 90_000);
    feedTape(ring as TapeRing, spot, 50_000);
    assert.equal(sheetTakes(), false);
    setOrderSink((x, _y, usd, _min, side) => { got.push([x, usd, side]); });
    assert.equal(sheetTakes(), true);
    add(2, 60_000); add(3, -70_000); add(4, 10_000); add(99, 80_000);
    feedTape(ring as TapeRing, spot, 50_000);
    feedTape(ring as TapeRing, spot, 50_000);
    assert.deepEqual(got, [[102, 60_000, 0], [103, -70_000, 1]], 'nothing from before it opened, nothing small, nothing off the map, nothing twice');
    setOrderSink(null);
    add(5, 60_000);
    feedTape(ring as TapeRing, spot, 50_000);
    assert.equal(got.length, 2);
  } finally { setOrderSink(null); h.teardown(); }
});
