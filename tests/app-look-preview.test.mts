import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { FakeElement, FakePage } from './fake-dom.mts';
import {
  BACKLIGHT_STYLES, CAP_STYLES, DEFAULT_LOOK, DESIGN_IDS, FINISH_STYLES, FOCUS_STYLES, FPS_STYLES,
  LED_GLOW_STYLES, LED_STYLES, type LookSnapshot,
} from '../src/app/look.ts';
import { PALETTES, THEME_ORDER, setCustomPalettes } from '../src/app/theme.ts';
import {
  PREVIEW_BUBBLES, PREVIEW_CANDLES, PREVIEW_MARK_PRICE, PREVIEW_WALLS,
  SAMPLE_SCENE, createPreviewMap, previewPricePoint, previewRampCss,
} from '../src/app/look-preview-map.ts';
import { createLookPreview } from '../src/app/look-preview.ts';
import type { MiniLive } from '../src/app/look-scene.ts';
import { rewritePreviewSelector } from '../src/app/look-studio.ts';

interface StubCtxResult {
  ctx: CanvasRenderingContext2D;
  ops: string[];
}

function makeRecordingCtx(): StubCtxResult {
  const ops: string[] = [];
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
    lineWidth: 1,
    lineJoin: 'miter',
    lineCap: 'butt',
    setTransform: () => { ops.push('setTransform'); },
    getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
    scale: () => { ops.push('scale'); },
    clearRect: () => { ops.push('clearRect'); },
    fillRect: () => { ops.push('fillRect'); },
    rect: () => { ops.push('rect'); },
    roundRect: () => { ops.push('roundRect'); },
    beginPath: () => { ops.push('beginPath'); },
    moveTo: () => { ops.push('moveTo'); },
    lineTo: () => { ops.push('lineTo'); },
    closePath: () => { ops.push('closePath'); },
    fill: () => { ops.push('fill'); },
    stroke: () => { ops.push('stroke'); },
    arc: () => { ops.push('arc'); },
    setLineDash: () => { ops.push('setLineDash'); },
    createLinearGradient: () => { ops.push('grad'); return grad; },
    fillText: (text: string) => { ops.push(`text:${text}`); },
    drawImage: () => { ops.push('drawImage'); },
    save: () => { ops.push('save'); },
    restore: () => { ops.push('restore'); },
  } as unknown as CanvasRenderingContext2D;
  return { ctx, ops };
}

interface CanvasTestHarness {
  pg: FakePage;
  canvasCount: () => number;
  resetCanvasCount: () => void;
  setContextMode: (mode: 'record' | 'null') => void;
  flushRaf: (now: number) => number;
  pendingRafCount: () => number;
  resizeObserverDisconnected: () => boolean;
  setWindowDpr: (dpr: number) => void;
  teardown: () => void;
}

function installPreviewHarness(): CanvasTestHarness {
  const pg = new FakePage();
  const baseTeardown = pg.install();
  const proto = FakeElement.prototype as unknown as Record<string, unknown>;
  const origCreate = document.createElement;
  const origRaf = globalThis.requestAnimationFrame;
  const origCancelRaf = globalThis.cancelAnimationFrame;
  const origRo = globalThis.ResizeObserver;
  const origGetContext = proto.getContext;
  const origAttachShadow = proto.attachShadow;
  const origRemoveProp = (FakeElement.prototype as unknown as { style?: Record<string, unknown> });
  void origRemoveProp;

  let createdCanvases = 0;
  let contextMode: 'record' | 'null' = 'record';
  let nextRafId = 1;
  const rafQueue = new Map<number, (now: number) => void>();
  let roDisconnected = false;

  // Ensure style.removeProperty exists on FakeElement style objects (used by applyThemeToElement for bevel cleanup).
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

  // Support open ShadowRoot on FakeElement for nested-ShadowRoot verification.
  proto.attachShadow = function attachShadow(this: FakeElement, init: { mode: string }) {
    const sr = patchEl(new FakeElement('#SHADOW-ROOT'));
    (sr as unknown as { mode: string; host: FakeElement }).mode = init.mode;
    (sr as unknown as { mode: string; host: FakeElement }).host = this;
    (this as unknown as { shadowRoot: FakeElement }).shadowRoot = sr;
    return sr;
  };

  proto.getContext = function getContext(this: FakeElement, kind: string) {
    if (kind !== '2d' || contextMode === 'null') return null;
    const holder = this as unknown as { __ctx?: CanvasRenderingContext2D };
    if (!holder.__ctx) holder.__ctx = makeRecordingCtx().ctx;
    return holder.__ctx;
  };

  document.createElement = ((tag: string) => {
    const node = patchEl(origCreate.call(document, tag) as unknown as FakeElement);
    if (tag.toLowerCase() === 'canvas') {
      createdCanvases++;
      (node as unknown as { width: number; height: number }).width = 0;
      (node as unknown as { width: number; height: number }).height = 0;
    }
    return node as unknown as HTMLElement;
  }) as typeof document.createElement;

  const win = globalThis.window as unknown as { devicePixelRatio?: number };
  win.devicePixelRatio = 1;

  globalThis.requestAnimationFrame = ((fn: (now: number) => void): number => {
    const id = nextRafId++;
    rafQueue.set(id, fn);
    return id;
  }) as typeof requestAnimationFrame;

  globalThis.cancelAnimationFrame = ((id: number): void => {
    rafQueue.delete(id);
  }) as typeof cancelAnimationFrame;

  class FakeResizeObserver {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void { roDisconnected = true; }
  }
  globalThis.ResizeObserver = FakeResizeObserver as unknown as typeof ResizeObserver;

  return {
    pg,
    canvasCount: () => createdCanvases,
    resetCanvasCount: () => { createdCanvases = 0; },
    setContextMode: mode => { contextMode = mode; },
    flushRaf: (now: number) => {
      const batch = [...rafQueue.entries()];
      rafQueue.clear();
      for (const [, fn] of batch) fn(now);
      return batch.length;
    },
    pendingRafCount: () => rafQueue.size,
    resizeObserverDisconnected: () => roDisconnected,
    setWindowDpr: dpr => { win.devicePixelRatio = dpr; },
    teardown: () => {
      document.createElement = origCreate;
      globalThis.requestAnimationFrame = origRaf;
      globalThis.cancelAnimationFrame = origCancelRaf;
      if (origRo === undefined) delete (globalThis as Record<string, unknown>).ResizeObserver;
      else globalThis.ResizeObserver = origRo;
      if (origGetContext === undefined) delete proto.getContext; else proto.getContext = origGetContext;
      if (origAttachShadow === undefined) delete proto.attachShadow; else proto.attachShadow = origAttachShadow;
      setCustomPalettes({});
      baseTeardown();
    },
  };
}

test('look-preview-map generates deterministic BTC dataset, caches max 2 scenes for instant A/B flips, caps DPR at 2, and invalidates on palette/resize', () => {
  const h = installPreviewHarness();
  try {
    assert.equal(PREVIEW_CANDLES.length, 48, '48 deterministic BTC candles');
    assert.equal(PREVIEW_WALLS.length, 7, '7 deterministic liquidity walls');
    assert.ok(PREVIEW_BUBBLES.length >= 6, 'sparse trade bubbles');
    assert.equal(PREVIEW_CANDLES[PREVIEW_CANDLES.length - 1]!.c, PREVIEW_MARK_PRICE, 'final candle anchors on live mark price');
    assert.match(previewRampCss(true), /^linear-gradient\(90deg,/, 'dark ramp gradient built from ramp.ts');
    assert.match(previewRampCss(false), /^linear-gradient\(90deg,/, 'light ramp gradient built from ramp.ts');
    assert.notEqual(previewRampCss(true), previewRampCss(false), 'dark and light ramps differ');

    const map = createPreviewMap();
    assert.equal(map.drawCount, 0);
    assert.equal(map.cacheSize, 0);

    // 1. First paint on dark theme misses cache and paints once.
    assert.equal(map.render('dark', 480, 340, 1), true);
    assert.equal(map.drawCount, 1);
    assert.equal(map.blitCount, 1);
    assert.equal(map.cacheSize, 1);

    // 2. Same theme + size + DPR is an exact no-op (zero paint, zero blit).
    assert.equal(map.render('dark', 480, 340, 1), false);
    assert.equal(map.drawCount, 1);
    assert.equal(map.blitCount, 1);

    // 3. Hold-to-Compare A/B flip between dark and daylight uses the 2-entry cache with ZERO repaints on return!
    assert.equal(map.render('daylight', 480, 340, 1), true);
    assert.equal(map.drawCount, 2);
    assert.equal(map.blitCount, 2);
    assert.equal(map.cacheSize, 2);

    assert.equal(map.render('dark', 480, 340, 1), false, 'returning to dark hits 2-entry cache');
    assert.equal(map.drawCount, 2, 'zero chart repaint on A/B release');
    assert.equal(map.blitCount, 3, 'instant blit from cached offscreen scene');

    assert.equal(map.render('daylight', 480, 340, 1), false, 'second hold hits 2-entry cache');
    assert.equal(map.drawCount, 2);
    assert.equal(map.blitCount, 4);

    // 4. Third distinct theme evicts LRU entry, keeping cacheSize strictly <= 2.
    assert.equal(map.render('amber', 480, 340, 1), true);
    assert.equal(map.drawCount, 3);
    assert.equal(map.cacheSize, 2);

    // 5. DPR is capped at 2 (dpr=2 and dpr=3 share identical cache key).
    assert.equal(map.render('amber', 480, 340, 2), true);
    const drawsAtDpr2 = map.drawCount;
    assert.equal(map.render('amber', 480, 340, 3), false, 'dpr=3 clamps to 2 and hits cache');
    assert.equal(map.drawCount, drawsAtDpr2);

    // 6. Resize invalidates cache key and repaints at new dimensions.
    assert.equal(map.render('amber', 520, 360, 2), true);
    assert.equal(map.drawCount, drawsAtDpr2 + 1);

    // 7. Custom theme palette revision invalidates via themeKey().
    const customA = { ...PALETTES.dark!, label: 'My Theme', bg: '#10141c' };
    setCustomPalettes({ 'custom-1': customA });
    assert.equal(map.render('custom-1', 520, 360, 1), true);
    const beforeCustomEdit = map.drawCount;
    assert.equal(map.render('custom-1', 520, 360, 1), false);
    setCustomPalettes({ 'custom-1': { ...customA, bg: '#1a1020' } });
    assert.equal(map.render('custom-1', 520, 360, 1), true, 'editing custom theme bumps themeKey and repaints');
    assert.equal(map.drawCount, beforeCustomEdit + 1);

    // 8. Every single one of the 26 built-in themes renders cleanly without error.
    for (const tid of THEME_ORDER) {
      map.render(tid, 460, 320, 1);
      assert.ok(map.cacheSize <= 2, `${tid}: cache never exceeds 2 entries`);
    }

    // 9. Price-axis ticks overlapping the live mark-price pill (78,500 desktop, 78,000 compact) are suppressed cleanly.
    const directDesktop = makeRecordingCtx();
    const deskCanvas = { width: 0, height: 0, getContext: () => directDesktop.ctx } as unknown as HTMLCanvasElement;
    // Disable drawImage on this stub so paintScene writes directly into directDesktop.ops for exact text inspection.
    (directDesktop.ctx as unknown as { drawImage?: unknown }).drawImage = undefined;
    createPreviewMap(deskCanvas).render('nightfall', 480, 340, 1);
    assert.ok(directDesktop.ops.includes('text:78,423'), 'desktop paints live mark price pill');
    assert.ok(!directDesktop.ops.includes('text:78,500'), 'desktop suppresses 78,500 tick colliding with 78,423 pill');
    assert.ok(directDesktop.ops.includes('text:80,000') && directDesktop.ops.includes('text:76,500'), 'desktop keeps clear price ticks');

    const directCompact = makeRecordingCtx();
    const mobCanvas = { width: 0, height: 0, getContext: () => directCompact.ctx } as unknown as HTMLCanvasElement;
    (directCompact.ctx as unknown as { drawImage?: unknown }).drawImage = undefined;
    createPreviewMap(mobCanvas).render('mocha', 340, 116, 1);
    assert.ok(directCompact.ops.includes('text:78,423'), 'compact paints live mark price pill');
    assert.ok(!directCompact.ops.includes('text:78,000'), 'compact suppresses 78,000 tick colliding with 78,423 pill');
    assert.ok(directCompact.ops.includes('text:79,000'), 'compact keeps clear price ticks');

    map.clearCache();
    assert.equal(map.cacheSize, 0);
  } finally {
    h.teardown();
  }
});

test('look-preview-map and createLookPreview are 100% safe when 2D canvas context is null', () => {
  const h = installPreviewHarness();
  try {
    h.setContextMode('null');

    const map = createPreviewMap();
    assert.equal(map.render('dark', 480, 340, 1), false);
    assert.equal(map.drawCount, 0);

    const preview = createLookPreview({ sheets: null, css: '', tokenResetCss: ':host { --bv-raised: initial; }' });
    h.pg.body.append(preview.host as unknown as FakeElement);
    preview.update({ theme: 'nightfall', themePicked: true, look: { ...DEFAULT_LOOK } }, 'solid');
    preview.setMode('panel');
    preview.setMode('states');
    preview.setMode('app');
    preview.setCompact(true);
    preview.resize();
    assert.equal(h.pendingRafCount(), 0, 'null FPS 2D context never schedules an animation loop');
    preview.destroy();
  } finally {
    h.teardown();
  }
});

test('createLookPreview isolates candidate ShadowRoot and performs ZERO chart repaints on design, LED, glow, finish, focus, cap, Waves, backlight, and mode changes', () => {
  const h = installPreviewHarness();
  try {
    const preview = createLookPreview({
      sheets: null,
      css: '.toolbar { display: flex; }',
      tokenResetCss: ':host { --bv-raised: initial; }',
    });
    h.pg.body.append(preview.host as unknown as FakeElement);

    const hostEl = preview.host as unknown as FakeElement & { shadowRoot?: FakeElement };
    assert.ok(hostEl.shadowRoot, 'preview mounts an isolated open ShadowRoot');
    const styleNode = hostEl.shadowRoot.querySelector('style');
    assert.ok(styleNode, 'falls back to <style> when adoptedStyleSheets is unavailable');
    assert.ok(styleNode.textContent.includes('position: relative !important;'), 'enforces local containing block on :host (never fixed fullscreen)');

    const scope = hostEl.shadowRoot.querySelector('.ls-mini-scope')!;
    assert.ok(scope, 'renders <ls-scope class="ls-scope ls-mini-scope look-studio-mini"> inside candidate ShadowRoot');
    assert.equal(scope.dataset.layout, 'desktop');
    assert.equal(scope.dataset.miniMode, 'app');
    assert.equal(scope.dataset.miniCompact, '0');

    // Every mock button and input inside the miniature stays outside the Studio keyboard tab order.
    const buttons = scope.querySelectorAll('button');
    assert.ok(buttons.length >= 20, `expected real cockpit controls (${buttons.length})`);
    for (const btn of buttons) assert.equal(btn.tabIndex, -1, 'mock cockpit button stays out of tab order');
    const numInput = scope.querySelector('input[type="number"]')!;
    assert.ok(numInput && numInput.readOnly && numInput.tabIndex === -1, 'mock numeric field is readOnly and non-tabbable');

    // Initial render paints chart once and leaves documentElement untouched.
    const baseSnap: LookSnapshot = { theme: 'nightfall', themePicked: true, look: { ...DEFAULT_LOOK } };
    preview.update(baseSnap, 'solid');
    assert.equal(h.pg.html.dataset.design, undefined, 'documentElement is never mutated by miniature preview');
    assert.equal(h.pg.html.dataset.themeId, undefined, 'documentElement theme is never mutated by miniature preview');
    assert.equal(scope.dataset.themeId, 'nightfall');
    assert.equal(scope.dataset.design, 'machined');
    assert.equal(scope.dataset.lsGlass, undefined);

    const mapCanvas = scope.querySelector('.ls-mini-map-canvas')!;
    assert.equal(mapCanvas.dataset.draws, '1', 'initial theme triggers 1 chart paint');
    assert.equal(mapCanvas.dataset.blits, '1');

    // Hover ALL 14 designs, ALL LED styles, LED glow, finishes, focus styles, caps, backlights, FPS modes, Waves solid/glass, and all 3 preview modes!
    for (const design of DESIGN_IDS) {
      preview.update({ ...baseSnap, look: { ...DEFAULT_LOOK, design } }, 'solid');
    }
    for (const led of LED_STYLES) {
      preview.update({ ...baseSnap, look: { ...DEFAULT_LOOK, led } }, 'solid');
    }
    for (const ledGlow of LED_GLOW_STYLES) {
      preview.update({ ...baseSnap, look: { ...DEFAULT_LOOK, ledGlow } }, 'solid');
    }
    for (const finish of FINISH_STYLES) {
      preview.update({ ...baseSnap, look: { ...DEFAULT_LOOK, finish } }, 'solid');
    }
    for (const focus of FOCUS_STYLES) {
      preview.update({ ...baseSnap, look: { ...DEFAULT_LOOK, focus } }, 'solid');
    }
    for (const cap of CAP_STYLES) {
      preview.update({ ...baseSnap, look: { ...DEFAULT_LOOK, cap } }, 'solid');
    }
    for (const backlight of BACKLIGHT_STYLES) {
      preview.update({ ...baseSnap, look: { ...DEFAULT_LOOK, backlight } }, 'solid');
    }
    for (const fps of FPS_STYLES) {
      preview.update({ ...baseSnap, look: { ...DEFAULT_LOOK, fps } }, 'solid');
    }
    const wavesCanvas = scope.querySelector('.ls-mini-waves')!;
    assert.ok(wavesCanvas, 'mounts dedicated live Waves & Glass Refraction canvas');
    assert.equal(wavesCanvas.hidden, true, 'Waves canvas stays hidden in Solid mode');

    preview.update(baseSnap, 'glass');
    assert.equal(scope.dataset.lsGlass, '1', 'Waves Glass sets local data-ls-glass="1" on candidate scope');
    assert.equal(wavesCanvas.hidden, false, 'Waves Glass reveals live Waves & Glass Refraction canvas');
    const framesAtGlassOpen = Number(wavesCanvas.dataset.frames);
    assert.ok(framesAtGlassOpen >= 1, `Waves Glass renders immediate Frame 0 waves (${framesAtGlassOpen})`);
    h.flushRaf(16);
    assert.ok(Number(wavesCanvas.dataset.frames) > framesAtGlassOpen, 'Waves Glass animates live refraction ripples on rAF');

    preview.update(baseSnap, 'solid');
    assert.equal(scope.dataset.lsGlass, undefined, 'Waves Solid clears local data-ls-glass');
    assert.equal(wavesCanvas.hidden, true, 'Waves Solid immediately hides Waves canvas');
    const framesAfterSolid = Number(wavesCanvas.dataset.frames);
    h.flushRaf(32);
    assert.equal(Number(wavesCanvas.dataset.frames), framesAfterSolid, 'Waves Solid performs zero wave frame renders on rAF');

    const price = previewPricePoint(480, 340);
    assert.ok(price.x > 300 && price.x < 480 && price.y > 0 && price.y < 340, 'the price waves start at the last candle, inside the plot');

    // Switch across all 3 overlay modes (`app` -> `panel` -> `states` -> `app`) and verify active split-cfg `.open` + overlay visibility.
    const hoverCard = scope.querySelector('.ls-mini-hovercard')!;
    const floatingPanel = scope.querySelector('.ls-mini-panel')!;
    const statesOverlay = scope.querySelector('.ls-mini-states')!;
    const openCfgCount = (): number => scope.querySelectorAll('.split-cfg.open').length;

    assert.equal(hoverCard.hidden, false);
    assert.equal(floatingPanel.hidden, true);
    assert.equal(statesOverlay.hidden, true);
    assert.equal(openCfgCount(), 0);

    preview.setMode('panel');
    assert.equal(scope.dataset.miniMode, 'panel');
    assert.equal(hoverCard.hidden, true);
    assert.equal(floatingPanel.hidden, false);
    assert.equal(statesOverlay.hidden, true);
    assert.equal(openCfgCount(), 1, 'Panel mode marks Liq levels settings cap .open');

    preview.setMode('states');
    assert.equal(scope.dataset.miniMode, 'states');
    assert.equal(hoverCard.hidden, true);
    assert.equal(floatingPanel.hidden, true);
    assert.equal(statesOverlay.hidden, false);
    assert.equal(openCfgCount(), 0);

    preview.setMode('app');
    assert.equal(hoverCard.hidden, false);
    assert.equal(floatingPanel.hidden, true);
    assert.equal(statesOverlay.hidden, true);

    // CRITICAL INVARIANT: ZERO chart redraws across ALL non-palette changes above!
    assert.equal(mapCanvas.dataset.draws, '1', '0 chart redraws across all design/anatomy/Waves/mode changes');
    assert.equal(mapCanvas.dataset.blits, '1', '0 redundant blits across all non-palette changes');

    // Changing palette triggers repaint once, and flipping back for Hold-to-Compare hits the 2-entry cache with 0 repaint!
    preview.update({ theme: 'daylight', themePicked: true, look: { ...DEFAULT_LOOK } }, 'solid');
    assert.equal(mapCanvas.dataset.draws, '2', 'palette change triggers chart paint');
    assert.equal(mapCanvas.dataset.blits, '2');

    preview.update(baseSnap, 'solid');
    assert.equal(mapCanvas.dataset.draws, '2', 'Hold-to-Compare flip back hits cache (0 chart repaint)');
    assert.equal(mapCanvas.dataset.blits, '3', 'cached scene blitted cleanly');

    preview.destroy();
  } finally {
    h.teardown();
  }
});

test('createLookPreview allocates 7-segment LED sprites lazily ONLY in segment mode, handles compact recomposition, syncDocumentMeta, and clean destroy()', () => {
  const h = installPreviewHarness();
  try {
    const preview = createLookPreview({
      sheets: null,
      css: '',
      tokenResetCss: '',
      initialCompact: false,
    });
    h.pg.body.append(preview.host as unknown as FakeElement);
    const hostEl = preview.host as unknown as FakeElement & { shadowRoot?: FakeElement };
    const scope = hostEl.shadowRoot!.querySelector('.ls-mini-scope')!;

    // Update in default stream mode and run several animation frames: zero 7-segment sprite canvases created!
    preview.update({ theme: 'dark', themePicked: true, look: { ...DEFAULT_LOOK, fps: 'stream' } }, 'solid');
    h.resetCanvasCount();
    h.flushRaf(16);
    h.flushRaf(32);
    assert.equal(h.canvasCount(), 0, 'stream mode allocates zero 7-segment sprite canvases');

    // Switch to scope mode and tick: still zero 7-segment sprite canvases!
    preview.update({ theme: 'dark', themePicked: true, look: { ...DEFAULT_LOOK, fps: 'scope' } }, 'solid');
    h.flushRaf(48);
    h.flushRaf(64);
    assert.equal(h.canvasCount(), 0, 'scope mode allocates zero 7-segment sprite canvases');

    // Switch to 7-segment mode and tick: sprites allocate lazily on demand!
    preview.update({ theme: 'dark', themePicked: true, look: { ...DEFAULT_LOOK, fps: 'segment' } }, 'solid');
    h.flushRaf(80);
    assert.ok(h.canvasCount() > 10, `segment mode lazily allocates 7-segment LED sprites (${h.canvasCount()} canvases)`);

    // Compact recomposition toggles data-mini-compact without ever using CSS transform: scale().
    const previewCss = fs.readFileSync('src/app/chrome/studio-preview.css', 'utf8');
    assert.doesNotMatch(previewCss, /transform\s*:\s*scale\(/, 'compact recomposition never shrinks miniature via transform: scale()');

    // Without the page's chart the miniature says it is a sample, on a desktop as on a phone, with no lamp.
    assert.equal(scope.querySelector('.ls-mini-status .status-conn'), null, 'a sample wears no live lamp');
    assert.equal(scope.querySelector('.ls-mini-status .ls-mini-sample')?.textContent, 'Sample data');

    preview.setCompact(true);
    assert.equal(scope.dataset.miniCompact, '1');
    assert.equal(scope.querySelector('.ls-mini-status .status-conn'), null, 'compact phone miniature removes live status-conn lamp');
    const sampleBadge = scope.querySelector('.ls-mini-status .ls-mini-sample')!;
    assert.ok(sampleBadge, 'compact phone miniature shows Sample data disclosure');
    assert.equal(sampleBadge.textContent, 'Sample data');
    assert.equal(sampleBadge.dataset.state, undefined);
    const mapCanvas = scope.querySelector('.ls-mini-map-canvas')!;
    const drawsAfterCompact = Number(mapCanvas.dataset.draws);
    assert.ok(drawsAfterCompact >= 2, 'switching desktop -> compact dimensions repaints canvas crisply');

    // Also verify initialCompact: true starts directly with Sample data disclosure and no live lamp.
    const initialPhone = createLookPreview({ sheets: null, css: '', tokenResetCss: '', initialCompact: true });
    h.pg.body.append(initialPhone.host as unknown as FakeElement);
    const phoneScope = (initialPhone.host as unknown as FakeElement & { shadowRoot?: FakeElement }).shadowRoot!.querySelector('.ls-mini-scope')!;
    assert.equal(phoneScope.querySelector('.ls-mini-status .status-conn'), null);
    assert.equal(phoneScope.querySelector('.ls-mini-status .ls-mini-sample')?.textContent, 'Sample data');
    initialPhone.setCompact(false);
    assert.equal(phoneScope.querySelector('.ls-mini-status .status-conn'), null, 'nor once it is wide');
    initialPhone.destroy();

    // syncDocumentMeta copies lang/dir only and keeps desktop cockpit rules active (never leaks data-bar="compact").
    const htmlEl = h.pg.html as unknown as HTMLElement;
    const scopeEl = scope as unknown as HTMLElement;
    htmlEl.lang = 'de';
    htmlEl.dir = 'rtl';
    h.pg.html.dataset.bar = 'compact';
    h.pg.html.dataset.layout = 'phone';
    preview.syncDocumentMeta(htmlEl);
    assert.equal(scopeEl.lang, 'de');
    assert.equal(scopeEl.dir, 'rtl');
    assert.equal(scope.dataset.layout, 'desktop', 'keeps desktop layout rules inside nested miniature');
    assert.equal(scope.dataset.bar, undefined, 'never copies data-bar="compact" onto candidate scope');

    // Clean destroy() cancels rAF, disconnects ResizeObserver, removes host, and makes subsequent calls safe no-ops.
    assert.ok(h.pendingRafCount() > 0, 'FPS animation loop running before destroy');
    preview.destroy();
    assert.equal(h.pendingRafCount(), 0, 'destroy() cancels pending FPS rAF');
    assert.equal(h.resizeObserverDisconnected(), true, 'destroy() disconnects ResizeObserver');
    assert.equal(hostEl.isConnected, false, 'destroy() detaches preview host from DOM');

    preview.update({ theme: 'amber', themePicked: true, look: { ...DEFAULT_LOOK, design: 'vellum' } }, 'glass');
    preview.setMode('states');
    preview.setCompact(false);
    preview.resize();
    assert.equal(h.pendingRafCount(), 0, 'post-destroy calls do not reschedule rAF');
  } finally {
    h.teardown();
  }
});

test('createLookPreview live focus preview toggles .ls-sim-focus across App/Panel/States with zero chart repaints, and rewritten candidate ShadowRoot CSS matches ring, dashed, and brackets', () => {
  const h = installPreviewHarness();
  try {
    const chromeCss = fs.readFileSync('src/app/chrome.css', 'utf8');
    // Verify real chrome.css data-focus selectors rewrite cleanly to target candidate ShadowRoot `.ls-scope` & `.look-studio .ls-sim-focus`.
    for (const style of ['ring', 'dashed', 'brackets'] as const) {
      const simSel = `:root[data-focus="${style}"][data-finish] .look-studio .ls-sim-focus`;
      assert.ok(chromeCss.includes(simSel), `chrome.css defines ${simSel}`);
      assert.equal(
        rewritePreviewSelector(simSel),
        `.ls-scope[data-focus="${style}"][data-finish] .look-studio .ls-sim-focus`,
        `${style}: rewrites :root to candidate ShadowRoot .ls-scope`,
      );
    }

    // Verify visual craft: Ring (2px solid), Dashed (2px dashed), Brackets (genuine 4-corner reticle L-brackets, not muddy full-box inset border).
    const ringIdx = chromeCss.indexOf(':root[data-focus="ring"][data-finish] .look-studio .ls-sim-focus');
    const ringBlock = chromeCss.slice(ringIdx, chromeCss.indexOf('}', ringIdx));
    assert.ok(ringBlock.includes('outline: 2px solid var(--ui);') && ringBlock.includes('outline-offset: 1px;'), 'Ring renders crisp 2px solid outer ring');

    const dashedIdx = chromeCss.indexOf(':root[data-focus="dashed"][data-finish] .look-studio .ls-sim-focus');
    const dashedBlock = chromeCss.slice(dashedIdx, chromeCss.indexOf('}', dashedIdx));
    assert.ok(dashedBlock.includes('outline: 2px dashed var(--ui);') && dashedBlock.includes('outline-offset: 1px;'), 'Dashed renders crisp 2px dashed outer frame');

    const bracketsIdx = chromeCss.indexOf(':root[data-focus="brackets"][data-finish] .look-studio .ls-sim-focus');
    const bracketsBlock = chromeCss.slice(bracketsIdx, chromeCss.indexOf('}', bracketsIdx));
    assert.ok(bracketsBlock.includes('outline: 2px solid transparent;'), 'Brackets drops continuous outer border while keeping forced-colors outline');
    assert.equal(bracketsBlock.split('linear-gradient(var(--fb-ink), var(--fb-ink))').length - 1, 8, 'Brackets draws 8 distinct L-shaped corner arms');
    assert.ok(bracketsBlock.includes('background-repeat: no-repeat;') && bracketsBlock.includes('background-attachment: scroll;'), 'Brackets resets repeat and Bevel fixed attachment');
    assert.ok(!bracketsBlock.includes('inset 2px 2px 0 -1px'), 'Brackets no longer uses muddy full-box inset border');

    const preview = createLookPreview({
      sheets: null,
      css: chromeCss.replace(/:root(?![\w-])/g, '.ls-scope'),
      tokenResetCss: ':host { --fb-ink: initial; --fb-in: initial; }',
    });
    h.pg.body.append(preview.host as unknown as FakeElement);
    const hostEl = preview.host as unknown as FakeElement & { shadowRoot?: FakeElement };
    const scope = hostEl.shadowRoot!.querySelector('.ls-mini-scope')!;
    const shell = scope.querySelector('.look-studio.ls-mini-shell')!;
    assert.ok(scope.classList.contains('ls-scope') && shell.classList.contains('look-studio'), 'candidate DOM matches rewritten .ls-scope .look-studio .ls-sim-focus selector chain');

    const baseSnap: LookSnapshot = { theme: 'nightfall', themePicked: true, look: { ...DEFAULT_LOOK } };
    preview.update(baseSnap, 'solid');
    const mapCanvas = scope.querySelector('.ls-mini-map-canvas')!;
    assert.equal(mapCanvas.dataset.draws, '1');

    const appTarget = () => scope.querySelector('.ls-mini-bar .split .led-btn.ls-sim-focus');
    const panelTarget = () => scope.querySelector('.ls-mini-panel input[type="number"].ls-sim-focus');
    const statesTarget = () => scope.querySelector('.ls-states-row button.ls-sim-focus');

    // Starts clean in App/Panel while States & menu always preserves its permanent Focused specimen.
    assert.equal(scope.dataset.miniFocus, '0');
    assert.equal(appTarget(), null, 'App miniature starts uncluttered without stuck focus indicator');
    assert.equal(panelTarget(), null, 'Panel preview starts uncluttered without stuck focus indicator');
    assert.ok(statesTarget() !== null, 'States & menu permanently keeps Focused specimen');

    // Enabling live focus preview lights up Liq levels in App mode with zero chart repaints.
    preview.setFocusPreview(true);
    assert.equal(scope.dataset.miniFocus, '1');
    assert.ok(appTarget() !== null, 'App mode applies .ls-sim-focus to Liq levels cockpit key');
    assert.equal(panelTarget(), null, 'Panel target stays off while in App mode');

    // Switching to Panel mode moves live .ls-sim-focus onto Threshold input on desktop, and onto always-visible row-2 Mode button in compact phone layout!
    const panelCompactTarget = () => scope.querySelector('.ls-mini-panel .ls-mini-panel-seg button.ls-sim-focus');
    preview.setMode('panel');
    assert.equal(appTarget(), null, 'toolbar key releases .ls-sim-focus in Panel mode');
    assert.ok(panelTarget() !== null, 'desktop Panel mode applies .ls-sim-focus to floating panel Threshold input');
    assert.equal(panelCompactTarget(), null, 'desktop Panel mode leaves Mode button unfocused');

    preview.setCompact(true);
    assert.equal(panelTarget(), null, 'compact phone Panel mode moves focus off clipped row-3 Threshold input');
    assert.ok(panelCompactTarget() !== null, 'compact phone Panel mode highlights always-visible row-2 Spot button');
    preview.setCompact(false);
    assert.ok(panelTarget() !== null && panelCompactTarget() === null, 'restoring desktop Panel mode restores Threshold input target');

    // Switching to States & menu clears App/Panel targets and relies on permanent Focused specimen.
    preview.setMode('states');
    assert.equal(appTarget(), null);
    assert.equal(panelTarget(), null);
    assert.equal(panelCompactTarget(), null);
    assert.ok(statesTarget() !== null, 'States & menu keeps Focused specimen active');

    // Switching back to App restores Liq levels focus target cleanly.
    preview.setMode('app');
    assert.ok(appTarget() !== null, 'returning to App restores Liq levels .ls-sim-focus');

    // Every design × every focus override updates candidate scope `data-focus` cleanly with 0 chart repaints (excluding compact resize above).
    const drawsBeforeMatrix = Number(mapCanvas.dataset.draws);
    for (const design of DESIGN_IDS) {
      for (const focus of FOCUS_STYLES) {
        preview.update({ ...baseSnap, look: { ...DEFAULT_LOOK, design, focus } }, 'solid');
        if (focus !== 'auto') assert.equal(scope.dataset.focus, focus, `${design}/${focus}: candidate scope sets data-focus=${focus}`);
        assert.ok(['ring', 'dashed', 'brackets'].includes(scope.dataset.focus ?? ''), `${design}/${focus}: resolved data-focus is valid`);
      }
    }
    assert.equal(Number(mapCanvas.dataset.draws), drawsBeforeMatrix, '0 chart redraws across all 17 designs × 4 focus modes');

    // Turning focus preview off restores uncluttered App/Panel while keeping States specimen intact.
    preview.setFocusPreview(false);
    assert.equal(scope.dataset.miniFocus, '0');
    assert.equal(appTarget(), null);
    assert.equal(panelTarget(), null);
    assert.equal(panelCompactTarget(), null);
    assert.ok(statesTarget() !== null);

    preview.destroy();
  } finally {
    h.teardown();
  }
});

test('the miniature shows the page\'s own chart and figures, follows them, and keeps the last when the page has none', () => {
  const h = installPreviewHarness();
  const realSet = window.setInterval, realClear = window.clearInterval;
  let tick: (() => void) | null = null, cleared = false;
  window.setInterval = ((fn: () => void) => { tick = fn; return 7; }) as unknown as typeof window.setInterval;
  window.clearInterval = ((id: number) => { if (id === 7) cleared = true; }) as unknown as typeof window.clearInterval;
  try {
    let price = 2_400, version = 0, gone = false;
    const live = (): MiniLive | null => gone ? null : {
      scene: { ...SAMPLE_SCENE, version: ++version, p0: 2_000, p1: 3_000, price, candles: [{ t: 40, o: 2_390, h: 2_420, l: 2_380, c: price }], lines: [], vwaps: [], bubbles: [], liq: null, book: [] },
      figures: {
        symbol: 'ETHUSDT', coin: 'ETH', timeframe: '1h', connection: { text: 'live', live: true }, venues: '31/33', ramp: { lo: '$10K', hi: '$1M' }, price: String(price),
        book: { asks: [{ price: '2,401', size: '5', width: 40 }], bids: [{ price: '2,400', size: '9', width: 100 }], spread: '0.1bp' },
        depth: { bids: '$3M', asks: '$2M', top: { venue: 'Bybit', share: '31%' } },
        flow: { buyShare: 0.25, net: '−$2M', rising: false, volume: '$4M', venues: [{ label: 'Bybit', share: -1, value: '−$2M' }], sizes: [] },
      },
    };
    const preview = createLookPreview({ sheets: null, css: '', tokenResetCss: '', live });
    h.pg.body.append(preview.host as unknown as FakeElement);
    const scope = (preview.host as unknown as FakeElement & { shadowRoot?: FakeElement }).shadowRoot!.querySelector('.ls-mini-scope')!;
    preview.update({ theme: 'nightfall', themePicked: true, look: { ...DEFAULT_LOOK } }, 'solid');
    const words = (sel: string): string => scope.querySelector(sel)!.textContent;
    assert.equal(words('.ls-mini-hud-sym'), 'ETHUSDT'); assert.equal(words('.coin-btn'), 'ETH'); assert.equal(words('.ls-mini-spread-px'), '2400');
    assert.equal(scope.querySelector('.ls-mini-status .status-conn')?.dataset.state, 'live');
    assert.equal(scope.querySelector('.ls-mini-sample'), null, 'real figures are not called a sample');
    assert.doesNotMatch(scope.textContent, /78,4|4\.8M|84\.2M|14\.8M|BTC/, 'nothing of the sample is left');
    assert.equal(scope.querySelector('.ls-mini-flow-sizes')!.style.display, 'none', 'a split the page does not have is not shown');
    const canvas = scope.querySelector('.ls-mini-map-canvas')!, draws = Number(canvas.dataset.draws);
    price = 2_500; tick!();
    assert.equal(words('.ls-mini-spread-px'), '2500'); assert.equal(Number(canvas.dataset.draws), draws + 1, 'new data paints once');
    preview.update({ theme: 'nightfall', themePicked: true, look: { ...DEFAULT_LOOK, design: DESIGN_IDS.find(id => id !== DEFAULT_LOOK.design)! } }, 'solid');
    assert.equal(Number(canvas.dataset.draws), draws + 1, 'a design still paints nothing');
    gone = true; tick!();
    assert.equal(words('.ls-mini-spread-px'), '2500', 'the last known stays');
    preview.destroy();
    assert.ok(cleared, 'the refresh ends with the Studio');
  } finally {
    window.setInterval = realSet; window.clearInterval = realClear;
    h.teardown();
  }
});
