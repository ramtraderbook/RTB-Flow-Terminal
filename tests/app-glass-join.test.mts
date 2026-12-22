/** Integration tests for compact bottom sheets in UiGlass, theme-editor glass persistence, and WebGL failure/off-state safety. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { FakeElement, FakeEvent, FakePage } from './fake-dom.mts';
import {
  GLASS_DEFAULTS,
  SURFACE_GLASSES,
  lightOf,
  panelOrderStrength,
  type GlassSettings,
} from '../src/app/glass/surface.ts';
import {
  SURFACE_TABLE,
  SURFACES,
  UiGlass,
  isBottomSheet,
  placeSheetSpark,
  sheetGlassLive,
  sheetGlassSettings,
} from '../src/app/glass/ui-glass.ts';
import { sheetGlassScrimActive } from '../src/app/sheet.ts';
import { startDevice } from '../src/app/device.ts';
import { PALETTES, setCustomPalettes } from '../src/app/theme.ts';
import { Store, initialState } from '../src/app/store.ts';
import { exportThemes, importThemes, loadCustomThemes, newTheme, registerCustomThemes, storeCustomThemes } from '../src/app/custom-themes.ts';
import { buildThemeEditor, newThemeEditorState } from '../src/app/theme-editor.ts';
import { dismissToast } from '../src/app/toast.ts';

interface DrawnSurfaceCall {
  readonly rect: readonly [number, number, number, number];
  readonly topRimOnly: number;
  readonly frost: number;
}

interface FakeGlState {
  readonly gl: WebGL2RenderingContext;
  readonly draws: DrawnSurfaceCall[];
  lost: boolean;
  deletedTextures: number;
  deletedFbos: number;
}

function makeFakeGl(options: { linkOk?: boolean } = {}): FakeGlState {
  const linkOk = options.linkOk ?? true;
  const draws: DrawnSurfaceCall[] = [];
  let progSeq = 0;
  let mainProg: unknown = null;
  let currentProg: unknown = null;
  const uniforms = new Map<string, unknown>();
  const state: FakeGlState = {
    gl: null as unknown as WebGL2RenderingContext,
    draws,
    lost: false,
    deletedTextures: 0,
    deletedFbos: 0,
  };

  const gl = {
    VERTEX_SHADER: 35633,
    FRAGMENT_SHADER: 35632,
    LINK_STATUS: 35714,
    COMPILE_STATUS: 35713,
    TEXTURE_2D: 3553,
    TEXTURE_MIN_FILTER: 10241,
    TEXTURE_MAG_FILTER: 10240,
    LINEAR: 9729,
    TEXTURE_WRAP_S: 10242,
    TEXTURE_WRAP_T: 10243,
    CLAMP_TO_EDGE: 33071,
    RGBA8: 32856,
    RGBA: 6408,
    UNSIGNED_BYTE: 5121,
    FRAMEBUFFER: 36160,
    COLOR_ATTACHMENT0: 36064,
    FRAMEBUFFER_COMPLETE: 36053,
    TEXTURE0: 33984,
    TEXTURE3: 33987,
    TEXTURE4: 33988,
    TEXTURE5: 33989,
    UNPACK_FLIP_Y_WEBGL: 37440,
    SCISSOR_TEST: 3089,
    BLEND: 3042,
    COLOR_BUFFER_BIT: 16384,
    ONE: 1,
    ONE_MINUS_SRC_ALPHA: 771,
    TRIANGLES: 4,
    getExtension: () => null,
    createShader: () => ({}),
    shaderSource: () => {},
    compileShader: () => {},
    createProgram: () => {
      const p = { id: ++progSeq };
      if (progSeq === 1) mainProg = p;
      return p;
    },
    attachShader: () => {},
    linkProgram: () => {},
    getProgramParameter: (_p: unknown, pname: number) => (pname === 35714 ? linkOk : true),
    getShaderParameter: () => true,
    getShaderInfoLog: () => '',
    getProgramInfoLog: () => (linkOk ? '' : 'shader link error'),
    getUniformLocation: (_p: unknown, name: string) => ({ name }),
    createTexture: () => ({}),
    deleteTexture: () => { state.deletedTextures++; },
    bindTexture: () => {},
    texParameteri: () => {},
    texImage2D: () => {},
    createFramebuffer: () => ({}),
    deleteFramebuffer: () => { state.deletedFbos++; },
    bindFramebuffer: () => {},
    framebufferTexture2D: () => {},
    checkFramebufferStatus: () => 36053,
    activeTexture: () => {},
    pixelStorei: () => {},
    useProgram: (p: unknown) => { currentProg = p; },
    viewport: () => {},
    disable: () => {},
    enable: () => {},
    blendFunc: () => {},
    scissor: () => {},
    clearColor: () => {},
    clear: () => {},
    uniform1i: (loc: { name: string } | null, v: number) => { if (loc) uniforms.set(loc.name, v); },
    uniform1f: (loc: { name: string } | null, v: number) => { if (loc) uniforms.set(loc.name, v); },
    uniform2f: (loc: { name: string } | null, a: number, b: number) => { if (loc) uniforms.set(loc.name, [a, b]); },
    uniform3fv: (loc: { name: string } | null, v: unknown) => { if (loc) uniforms.set(loc.name, v); },
    uniform4f: (loc: { name: string } | null, a: number, b: number, c: number, d: number) => {
      if (loc) uniforms.set(loc.name, [a, b, c, d]);
    },
    uniform4fv: (loc: { name: string } | null, v: unknown) => { if (loc) uniforms.set(loc.name, v); },
    drawArrays: () => {
      if (currentProg === mainProg) {
        const rect = (uniforms.get('rect') as [number, number, number, number] | undefined) ?? [0, 0, 0, 0];
        const surf = (uniforms.get('surfParams') as [number, number, number, number] | undefined) ?? [0, 0, 0, 0];
        const topRimOnly = Number(uniforms.get('topRimOnly') ?? 0);
        draws.push({ rect: [rect[0], rect[1], rect[2], rect[3]], topRimOnly, frost: surf[0] });
      }
    },
    isContextLost: () => state.lost,
  } as unknown as WebGL2RenderingContext;

  (state as { gl: WebGL2RenderingContext }).gl = gl;
  return state;
}

interface GlassHarness {
  readonly pg: FakePage;
  readonly storage: Map<string, string>;
  readonly activeTimeouts: Set<number>;
  readonly activeIntervals: Set<number>;
  readonly observerDisconnects: () => number;
  readonly exportedBlobs: Blob[];
  setGlFactory: (fn: () => WebGL2RenderingContext | null) => void;
  setViewport: (w: number, h: number, coarse: boolean) => void;
  flushRaf: (now?: number) => void;
  teardown: () => void;
}

function installGlassHarness(): GlassHarness {
  const pg = new FakePage();
  const baseTeardown = pg.install();
  const winEvents = new EventTarget();
  const storage = new Map<string, string>();
  const activeTimeouts = new Set<number>();
  const activeIntervals = new Set<number>();
  const rafs = new Map<number, FrameRequestCallback>();
  const exportedBlobs: Blob[] = [];
  let nextTimer = 1;
  let nextRaf = 1;
  let disconnects = 0;
  let coarseMode = false;
  let viewW = 1280;
  let viewH = 800;
  let glFactory: () => WebGL2RenderingContext | null = () => null;

  const saved = new Map<string, PropertyDescriptor | undefined>();
  const putGlobal = (name: string, value: unknown): void => {
    saved.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  };

  const fakeSetTimeout = ((_fn: () => void, _ms?: number): number => {
    const id = nextTimer++;
    activeTimeouts.add(id);
    return id;
  }) as unknown as typeof setTimeout;
  const fakeClearTimeout = ((id: number): void => { activeTimeouts.delete(id); }) as unknown as typeof clearTimeout;
  const fakeSetInterval = ((_fn: () => void, _ms?: number): number => {
    const id = nextTimer++;
    activeIntervals.add(id);
    return id;
  }) as unknown as typeof setInterval;
  const fakeClearInterval = ((id: number): void => { activeIntervals.delete(id); }) as unknown as typeof clearInterval;

  const mm = (query: string) => ({
    matches: query.includes('coarse') ? coarseMode : false,
    addEventListener() {},
    removeEventListener() {},
  });

  Object.assign(window, {
    innerWidth: viewW,
    innerHeight: viewH,
    devicePixelRatio: 1,
    setTimeout: fakeSetTimeout,
    clearTimeout: fakeClearTimeout,
    setInterval: fakeSetInterval,
    clearInterval: fakeClearInterval,
    addEventListener: winEvents.addEventListener.bind(winEvents),
    removeEventListener: winEvents.removeEventListener.bind(winEvents),
    matchMedia: mm,
    localStorage: {
      get length() { return storage.size; },
      key: (i: number) => [...storage.keys()][i] ?? null,
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => { storage.set(k, v); },
      removeItem: (k: string) => { storage.delete(k); },
      clear: () => { storage.clear(); },
    },
  });

  class FakeMutationObserver {
    observe(): void {}
    disconnect(): void { disconnects++; }
    takeRecords(): MutationRecord[] { return []; }
  }
  class FakeOption extends FakeElement {
    constructor(text = '', value = '') {
      super('OPTION');
      this.textContent = text;
      this.value = value;
    }
  }

  putGlobal('setTimeout', fakeSetTimeout);
  putGlobal('clearTimeout', fakeClearTimeout);
  putGlobal('setInterval', fakeSetInterval);
  putGlobal('clearInterval', fakeClearInterval);
  putGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => { const id = nextRaf++; rafs.set(id, fn); return id; });
  putGlobal('cancelAnimationFrame', (id: number) => { rafs.delete(id); });
  putGlobal('MutationObserver', FakeMutationObserver);
  putGlobal('Option', FakeOption);
  putGlobal('matchMedia', mm);
  putGlobal('performance', { now: () => 2000 });
  putGlobal('screen', { orientation: { addEventListener() {}, removeEventListener() {} } });
  putGlobal('innerWidth', viewW);
  putGlobal('innerHeight', viewH);

  const origCreateObjectURL = URL.createObjectURL;
  const origRevokeObjectURL = URL.revokeObjectURL;
  URL.createObjectURL = ((obj: Blob) => {
    exportedBlobs.push(obj);
    return `blob:test-${exportedBlobs.length}`;
  }) as typeof URL.createObjectURL;
  URL.revokeObjectURL = (() => {}) as typeof URL.revokeObjectURL;

  const proto = FakeElement.prototype as unknown as Record<string, unknown>;
  const origGetContext = proto.getContext;
  proto.getContext = function getContext(this: FakeElement, kind: string) {
    if (kind === 'webgl2') return glFactory();
    if (kind === '2d') return { fillStyle: '', fillRect() {}, drawImage() {} };
    return null;
  };

  const origCreate = document.createElement;
  document.createElement = ((tag: string) => {
    const node = origCreate.call(document, tag) as unknown as FakeElement;
    if (tag.toLowerCase() === 'canvas') {
      (node as unknown as { width: number; height: number }).width = 0;
      (node as unknown as { width: number; height: number }).height = 0;
    }
    return node as unknown as HTMLElement;
  }) as typeof document.createElement;

  const setViewport = (w: number, h: number, coarse: boolean): void => {
    viewW = w;
    viewH = h;
    coarseMode = coarse;
    (window as unknown as { innerWidth: number; innerHeight: number }).innerWidth = w;
    (window as unknown as { innerWidth: number; innerHeight: number }).innerHeight = h;
    Object.defineProperty(globalThis, 'innerWidth', { value: w, configurable: true, writable: true });
    Object.defineProperty(globalThis, 'innerHeight', { value: h, configurable: true, writable: true });
    startDevice();
  };
  setViewport(1280, 800, false);

  return {
    pg,
    storage,
    activeTimeouts,
    activeIntervals,
    observerDisconnects: () => disconnects,
    exportedBlobs,
    setGlFactory: fn => { glFactory = fn; },
    setViewport,
    flushRaf: (now = 2016) => {
      for (const [id, fn] of [...rafs]) { rafs.delete(id); fn(now); }
    },
    teardown: () => {
      // Restore desktop layout mode in device.ts before restoring globals.
      setViewport(1280, 800, false);
      dismissToast();
      setCustomPalettes({});
      URL.createObjectURL = origCreateObjectURL;
      URL.revokeObjectURL = origRevokeObjectURL;
      document.createElement = origCreate;
      if (origGetContext === undefined) delete proto.getContext; else proto.getContext = origGetContext;
      for (const [name, desc] of saved) {
        if (desc) Object.defineProperty(globalThis, name, desc);
        else delete (globalThis as Record<string, unknown>)[name];
      }
      baseTeardown();
    },
  };
}

function setBox(node: FakeElement, x: number, y: number, w: number, h: number): void {
  node.getBoundingClientRect = () => ({ left: x, top: y, right: x + w, bottom: y + h, width: w, height: h });
}

test('compact bottom sheets: SURFACE_TABLE, settled eligibility, top-edge-only sparks, frost 0 default, and CSS solid fallbacks', () => {
  const sheetEntry = SURFACE_TABLE.find(e => e.selector === '.sheet');
  assert.deepEqual(sheetEntry, { selector: '.sheet', role: 'live' }, '.sheet is registered as live in SURFACE_TABLE');
  assert.deepEqual(SURFACE_TABLE.find(e => e.selector === '.lv-sheet'), { selector: '.lv-sheet', role: 'plain' }, '.lv-sheet stays plain');

  const sheetIdx = SURFACES.findIndex(([sel]) => sel === '.sheet');
  const panelIdx = SURFACES.findIndex(([sel]) => sel === '.panel');
  assert.ok(sheetIdx >= 0 && panelIdx > sheetIdx, 'SURFACES includes .sheet below .panel in stacking order');

  // Frost stays 0 on bottom sheets unless the person explicitly moved the Frost slider.
  for (const kind of SURFACE_GLASSES) {
    const def: GlassSettings = { kind, rim: null, calm: null, frost: null, split: null };
    const eff = sheetGlassSettings(def);
    assert.equal(eff.frost, 0, `${kind} with frost=null resolves to frost=0 on bottom sheet`);
    assert.equal(lightOf('panel', eff, true, 0).frost, 0, `${kind} dark sheet produces 0 shader frost`);
    assert.equal(lightOf('panel', eff, false, 0).frost, 0, `${kind} light sheet produces 0 shader frost`);
    const explicit: GlassSettings = { ...def, frost: 60 };
    assert.equal(sheetGlassSettings(explicit).frost, 60, `${kind} preserves explicit Frost slider override`);
    assert.ok(lightOf('panel', sheetGlassSettings(explicit), true, 0).frost > 0);
  }
  assert.equal(sheetGlassSettings({ ...GLASS_DEFAULTS, frost: 0 }).frost, 0);

  // Sparks land strictly along the TOP edge (v = 0) at order x, with size-only strength.
  const box = { x: 20, y: 300, w: 360, h: 500 };
  const mid = placeSheetSpark(box, { x: 200, y: 780 }, 250_000, 25_000)!;
  assert.ok(mid);
  assert.equal(mid.v, 0, 'bottom sheet spark sits on top edge even when order y is near bottom');
  assert.equal(mid.u, 0.5, 'u tracks order x along the top edge');
  assert.equal(mid.strength, panelOrderStrength(250_000, 25_000));
  assert.equal(placeSheetSpark(box, { x: -50, y: 400 }, 250_000, 25_000)?.u, 0, 'clamps left of sheet to u=0');
  assert.equal(placeSheetSpark(box, { x: 999, y: 400 }, 250_000, 25_000)?.u, 1, 'clamps right of sheet to u=1');
  assert.equal(placeSheetSpark(box, { x: 200, y: 400 }, 10_000, 25_000), null, 'below threshold returns null');

  // Settled eligibility rules in compact vs desktop mode.
  const h = installGlassHarness();
  try {
    h.pg.html.dataset.material = 'glass';
    const sheet = new FakeElement('DIV');
    sheet.className = 'sheet in';
    const sheetBody = new FakeElement('DIV');
    sheetBody.className = 'sheet-body';
    sheet.append(sheetBody);
    h.pg.body.append(sheet);

    assert.equal(isBottomSheet(sheet as unknown as Element, false), false, 'desktop never treats .sheet as bottom sheet');
    assert.equal(sheetGlassLive(sheet as unknown as HTMLElement, false), false);
    assert.equal(sheetGlassLive(sheet as unknown as HTMLElement, true), true, 'settled compact .sheet.in is live');

    sheet.classList.remove('in');
    assert.equal(sheetGlassLive(sheet as unknown as HTMLElement, true), false, 'unsettled .sheet without .in is left out');
    sheet.classList.add('in');

    sheet.classList.add('sheet-moving');
    assert.equal(sheetGlassLive(sheet as unknown as HTMLElement, true), false, 'moving .sheet is left out');
    sheet.classList.remove('sheet-moving');

    sheet.classList.add('sheet-stacked');
    assert.equal(sheetGlassLive(sheet as unknown as HTMLElement, true), false, 'stacked .sheet is left out');
    sheet.classList.remove('sheet-stacked');

    sheetBody.classList.add('sliding');
    assert.equal(sheetGlassLive(sheet as unknown as HTMLElement, true), false, '.sheet with .sliding inside is left out');
    assert.equal(sheetGlassScrimActive(sheet as unknown as HTMLElement, true), false, 'scrim cutout also disables during .sliding');
    sheetBody.classList.remove('sliding');

    h.pg.html.dataset.frame = 'bevel';
    assert.equal(sheetGlassLive(sheet as unknown as HTMLElement, true), false, 'bevel frame excludes bottom sheet');
    h.pg.html.dataset.frame = 'textmode';
    assert.equal(sheetGlassLive(sheet as unknown as HTMLElement, true), false, 'textmode frame excludes bottom sheet');
    delete h.pg.html.dataset.frame;

    h.pg.html.dataset.full = '1';
    assert.equal(sheetGlassLive(sheet as unknown as HTMLElement, true), false, 'html[data-full] excludes bottom sheet');
    delete h.pg.html.dataset.full;

    // Compact .panel and .menu behave as bottom sheets (excluding Design Studio inline hosts).
    const panel = new FakeElement('DIV'); panel.className = 'panel'; h.pg.body.append(panel);
    const menu = new FakeElement('DIV'); menu.className = 'menu'; h.pg.body.append(menu);
    const studioPanel = new FakeElement('DIV'); studioPanel.className = 'panel look-studio'; h.pg.body.append(studioPanel);
    const inlinePanel = new FakeElement('DIV'); inlinePanel.className = 'panel ls-inline-panel'; h.pg.body.append(inlinePanel);
    const inlineMenu = new FakeElement('DIV'); inlineMenu.className = 'menu ls-inline-menu'; h.pg.body.append(inlineMenu);

    assert.equal(sheetGlassLive(panel as unknown as HTMLElement, true), true);
    assert.equal(sheetGlassLive(menu as unknown as HTMLElement, true), true);
    panel.classList.add('sheet-moving');
    assert.equal(sheetGlassLive(panel as unknown as HTMLElement, true), false);
    panel.classList.remove('sheet-moving');
    menu.classList.add('sheet-stacked');
    assert.equal(sheetGlassLive(menu as unknown as HTMLElement, true), false);
    assert.equal(sheetGlassLive(studioPanel as unknown as HTMLElement, true), false);
    assert.equal(sheetGlassLive(inlinePanel as unknown as HTMLElement, true), false);
    assert.equal(sheetGlassLive(inlineMenu as unknown as HTMLElement, true), false);

    // mobile.css keeps stacked .sheet and compact :has(.sliding) pop-ups solid matte so no transparent top strip leaks.
    const mobileCss = fs.readFileSync('src/app/mobile.css', 'utf8');
    assert.match(mobileCss, /\.sheet:is\(:not\(\.in\), \.sheet-moving, \.sheet-stacked\)/);
    assert.match(mobileCss, /:is\(\.panel:not\(\.look-studio, \.ls-inline-panel\), \.menu:not\(\.ls-inline-menu\)\):has\(\.sliding\)/);
  } finally {
    h.teardown();
  }
});

test('UiGlass draws settled compact bottom sheets with topRimOnly=1, frost=0 by default, and skips unsettled or sliding sheets', () => {
  const h = installGlassHarness();
  try {
    h.setViewport(390, 844, true);
    const fakeGl = makeFakeGl({ linkOk: true });
    h.setGlFactory(() => fakeGl.gl);

    const sheet = new FakeElement('DIV');
    sheet.className = 'sheet sheet-moving';
    const sheetBody = new FakeElement('DIV');
    sheetBody.className = 'sheet-body';
    sheet.append(sheetBody);
    setBox(sheet, 0, 300, 390, 544);
    h.pg.body.append(sheet);

    const fakeMap = document.createElement('canvas');
    (fakeMap as unknown as { width: number; height: number }).width = 390;
    (fakeMap as unknown as { width: number; height: number }).height = 500;
    let backdropReads = 0;

    const glass = new UiGlass(() => null, () => null);
    glass.setPalette(PALETTES.nightfall!);
    glass.setGlass({ kind: 'frosted', rim: null, calm: null, frost: null, split: null });
    glass.backdrop = () => { backdropReads++; return { canvas: fakeMap, box: { x: 0, y: 40, w: 390, h: 500 } }; };

    // 1. Unsettled .sheet (missing .in and carrying .sheet-moving) is omitted from canvas draw calls.
    glass.setOn(true);
    h.flushRaf(2016);
    assert.equal(glass.showing, true);
    assert.equal(fakeGl.draws.length, 0, 'unsettled .sheet is not drawn');
    assert.equal(backdropReads, 0, 'no frost backdrop work for unsettled sheet');

    // 2. Settled .sheet.in is drawn with topRimOnly=1, frost=0 (default), zero backdrop reads, and no glass-over/glass-rimmed.
    sheet.classList.add('in');
    sheet.classList.remove('sheet-moving');
    glass.moved();
    h.flushRaf(2040);
    assert.equal(fakeGl.draws.length, 1, 'settled .sheet is drawn as one live piece');
    assert.deepEqual(fakeGl.draws[0]!.rect, [0, 300, 390, 544]);
    assert.equal(fakeGl.draws[0]!.topRimOnly, 1, 'bottom sheet sets topRimOnly=1');
    assert.equal(fakeGl.draws[0]!.frost, 0, 'bottom sheet uses frost=0 when Frost slider is untouched');
    assert.equal(backdropReads, 0, 'frost=0 sheet performs zero frost backdrop copies');
    assert.equal(sheet.classList.contains('glass-over'), false);
    assert.equal(sheet.classList.contains('glass-rimmed'), false);

    // 3. Holding a slider (.sliding inside .sheet-body) removes the sheet from the canvas immediately.
    fakeGl.draws.length = 0;
    sheetBody.classList.add('sliding');
    glass.moved();
    h.flushRaf(2080);
    assert.equal(fakeGl.draws.length, 0, 'sheet with .sliding inside is omitted from canvas');

    // 4. Releasing .sliding and explicitly moving the Frost slider enables frost on the sheet.
    sheetBody.classList.remove('sliding');
    glass.setGlass({ kind: 'frosted', rim: null, calm: null, frost: 65, split: null });
    glass.moved();
    h.flushRaf(2120);
    assert.equal(fakeGl.draws.length, 1);
    assert.equal(fakeGl.draws[0]!.topRimOnly, 1);
    assert.ok(fakeGl.draws[0]!.frost > 0, 'explicit Frost slider value reaches bottom sheet shader');
    assert.ok(backdropReads >= 1, 'explicit Frost slider reads backdrop');

    glass.setOn(false);
  } finally {
    h.teardown();
  }
});

test('theme-editor carries glass in livePresentation (Copy, Duplicate, Export) and applies glass on Import', async () => {
  const h = installGlassHarness();
  try {
    const state = initialState();
    state.theme = 'nightfall';
    state.themePicked = true;
    state.material = 'glass';
    state.glass = { kind: 'fluted', rim: 84, calm: 30, frost: 65, split: null };
    const store = new Store(state);
    const body = document.createElement('div');
    document.body.append(body);
    const ui = newThemeEditorState();
    const redraw = (): void => {
      body.replaceChildren();
      buildThemeEditor(store, body, redraw, ui);
    };
    redraw();

    // 1. Copy built-in theme carries live glass alongside look and material.
    const copyBtn = body.querySelector<HTMLButtonElement>('.session-add button')!;
    copyBtn.click();
    const copied = loadCustomThemes()[0]!;
    assert.ok(copied, 'created custom copy');
    assert.equal(copied.material, 'glass');
    assert.deepEqual(copied.glass, { kind: 'fluted', rim: 84, calm: 30, frost: 65, split: null });

    // 2. Updating live store.state.glass is carried by Export, Export all, and Duplicate via livePresentation().
    const updatedGlass: GlassSettings = { kind: 'smoked', rim: 90, calm: null, frost: 20, split: 45 };
    store.set({ glass: updatedGlass });
    redraw();
    const toolButtons = [...body.querySelectorAll<HTMLButtonElement>('.layout-tools button')];
    const exportBtn = toolButtons.find(b => b.textContent === 'Export')!;
    const exportAllBtn = toolButtons.find(b => b.textContent === 'Export all')!;
    const duplicateBtn = toolButtons.find(b => b.textContent === 'Duplicate')!;

    exportBtn.click();
    exportAllBtn.click();
    assert.equal(h.exportedBlobs.length, 2);
    for (const blob of h.exportedBlobs) {
      const parsed = importThemes(await blob.text());
      assert.ok('themes' in parsed);
      assert.equal(parsed.themes[0]!.material, 'glass');
      assert.deepEqual(parsed.themes[0]!.glass, updatedGlass, 'export carries live glass from store');
    }

    duplicateBtn.click();
    const listAfterDup = loadCustomThemes();
    assert.equal(listAfterDup.length, 2);
    assert.deepEqual(listAfterDup[1]!.glass, updatedGlass, 'Duplicate carries live glass from store');

    // 3. Import applies bundled glass (and material) onto store.state.glass.
    const importedGlass: GlassSettings = { kind: 'frosted', rim: 55, calm: 40, frost: 80, split: 25 };
    const incoming = newTheme('midnight', [], s => `${s} Imported`, 50, () => 0.42, {
      material: 'glass',
      glass: importedGlass,
    })!;
    const fileText = exportThemes([incoming]);
    store.set({ material: 'solid', glass: { ...GLASS_DEFAULTS } });
    redraw();

    const fileInput = body.querySelector<HTMLInputElement>('input[type="file"]')! as unknown as FakeElement & {
      files?: { size: number; text: () => Promise<string> }[];
      onchange?: () => void;
    };
    fileInput.files = [{ size: fileText.length, text: async () => fileText }];
    fileInput.onchange?.();
    await new Promise(resolve => globalThis.queueMicrotask(() => resolve(undefined)));
    await new Promise(resolve => globalThis.queueMicrotask(() => resolve(undefined)));

    assert.equal(store.state.material, 'glass', 'Import applies theme material');
    assert.deepEqual(store.state.glass, importedGlass, 'Import applies theme glass');

    // 4. Importing a legacy theme without glass leaves store.state.glass untouched.
    const legacyOnly = newTheme('dark', [], s => `${s} Legacy`, 60, () => 0.21, { material: 'solid' })!;
    assert.equal('glass' in legacyOnly, false);
    const legacyText = exportThemes([legacyOnly]);
    const fileInput2 = body.querySelector<HTMLInputElement>('input[type="file"]')! as unknown as FakeElement & {
      files?: { size: number; text: () => Promise<string> }[];
      onchange?: () => void;
    };
    fileInput2.files = [{ size: legacyText.length, text: async () => legacyText }];
    fileInput2.onchange?.();
    await new Promise(resolve => globalThis.queueMicrotask(() => resolve(undefined)));
    await new Promise(resolve => globalThis.queueMicrotask(() => resolve(undefined)));

    assert.equal(store.state.material, 'solid');
    assert.deepEqual(store.state.glass, importedGlass, 'Import without glass does not clobber existing glass');
    assert.equal(storeCustomThemes([]), true);
    registerCustomThemes([]);
  } finally {
    h.teardown();
  }
});

test('UiGlass failure safety: missing WebGL2, shader failure, context loss, and turning Waves off leave everything solid and leak-free', () => {
  const h = installGlassHarness();
  try {
    const toolbar = new FakeElement('DIV');
    toolbar.className = 'toolbar';
    setBox(toolbar, 0, 0, 1280, 48);
    const panel = new FakeElement('DIV');
    panel.className = 'panel';
    setBox(panel, 200, 30, 320, 260); // overlaps toolbar so desktop marks it glass-over + glass-rimmed
    const studioModal = new FakeElement('DIV');
    studioModal.className = 'panel look-studio glass-over';
    setBox(studioModal, 100, 100, 900, 600);
    h.pg.body.append(toolbar, panel, studioModal);

    // 1. Missing WebGL2: stays solid and clears any stale data-material / data-glass.
    h.pg.html.dataset.material = 'glass';
    h.pg.html.dataset.glass = 'frosted';
    h.setGlFactory(() => null);
    const noGl = new UiGlass(() => null, () => null);
    noGl.setPalette(PALETTES.nightfall!);
    noGl.setOn(true);
    assert.equal(noGl.on, false);
    assert.equal(noGl.showing, false);
    assert.equal(h.pg.html.dataset.material, 'solid');
    assert.equal(h.pg.html.dataset.glass, undefined);
    assert.equal(panel.classList.contains('glass-over'), false);
    assert.equal(panel.classList.contains('glass-rimmed'), false);
    assert.equal(noGl.canvas.isConnected, false);

    // 2. Shader link failure: falls back to solid, removes canvas, stops timers and observers.
    const brokenGl = makeFakeGl({ linkOk: false });
    h.setGlFactory(() => brokenGl.gl);
    const brokenGlass = new UiGlass(() => null, () => null);
    brokenGlass.setPalette(PALETTES.nightfall!);
    brokenGlass.setOn(true);
    h.flushRaf(2016);
    assert.equal(brokenGlass.on, false);
    assert.equal(brokenGlass.showing, false);
    assert.equal(h.pg.html.dataset.material, 'solid');
    assert.equal(h.pg.html.dataset.glass, undefined);
    assert.equal(brokenGlass.canvas.isConnected, false);
    assert.equal(h.activeIntervals.size, 0, 'broken shader cleans up poll interval');
    assert.equal(h.activeTimeouts.size, 0, 'broken shader leaves no frost timer');

    // 3. Working WebGL2 with open rimmed frosted pop-up -> context loss -> restore -> turning Waves off.
    const liveGl = makeFakeGl({ linkOk: true });
    h.setGlFactory(() => liveGl.gl);
    const fakeMap = document.createElement('canvas');
    (fakeMap as unknown as { width: number; height: number }).width = 960;
    (fakeMap as unknown as { width: number; height: number }).height = 600;

    const glass = new UiGlass(() => null, () => null);
    glass.setPalette(PALETTES.nightfall!);
    glass.setGlass({ kind: 'frosted', rim: null, calm: null, frost: null, split: null });
    glass.backdrop = () => ({ canvas: fakeMap, box: { x: 0, y: 48, w: 960, h: 600 } });
    glass.setOn(true);
    h.flushRaf(2050);

    assert.equal(glass.showing, true);
    assert.equal(h.pg.html.dataset.material, 'glass');
    assert.equal(h.pg.html.dataset.glass, 'frosted');
    assert.equal(panel.classList.contains('glass-over'), true, 'panel overlapping bar gets glass-over');
    assert.equal(panel.classList.contains('glass-rimmed'), true, 'panel overlapping bar gets glass-rimmed');
    assert.equal(h.activeTimeouts.size, 1, 'idle frosted panel arms frost refresh timer');
    assert.equal(h.activeIntervals.size, 1, 'live glass runs layout poll interval');

    // WebGL context lost: returns every surface to solid, clears data-glass, strips classes, stops frost timer & poll.
    liveGl.lost = true;
    const lostEv = new FakeEvent('webglcontextlost');
    (glass.canvas as unknown as FakeElement).dispatchEvent(lostEv);
    assert.equal(lostEv.defaultPrevented, true, 'preventDefault allows browser to restore context');
    assert.equal(glass.showing, false);
    assert.equal(h.pg.html.dataset.material, 'solid', 'context loss turns html[data-material] solid');
    assert.equal(h.pg.html.dataset.glass, undefined, 'context loss removes html[data-glass]');
    assert.equal(panel.classList.contains('glass-over'), false, 'context loss removes glass-over');
    assert.equal(panel.classList.contains('glass-rimmed'), false, 'context loss removes glass-rimmed');
    assert.equal(studioModal.classList.contains('glass-over'), true, 'Design Studio keeps its own glass-over class');
    assert.equal(h.activeTimeouts.size, 0, 'context loss clears frost timer');
    assert.equal(h.activeIntervals.size, 0, 'context loss stops layout poll interval');

    // Context restored: rebuilds cleanly and restores glass attributes, classes, and timers.
    const restoredGl = makeFakeGl({ linkOk: true });
    h.setGlFactory(() => restoredGl.gl);
    (glass.canvas as unknown as FakeElement).dispatchEvent(new FakeEvent('webglcontextrestored'));
    h.flushRaf(2100);
    assert.equal(glass.showing, true);
    assert.equal(h.pg.html.dataset.material, 'glass');
    assert.equal(h.pg.html.dataset.glass, 'frosted');
    assert.equal(panel.classList.contains('glass-over'), true);
    assert.equal(panel.classList.contains('glass-rimmed'), true);
    assert.equal(h.activeTimeouts.size, 1);
    assert.equal(h.activeIntervals.size, 1);

    // Turning Waves off with an open frosted pop-up leaves no glass-over, glass-rimmed, frost timer, poll, or GPU frost targets.
    const disconnectsBefore = h.observerDisconnects();
    glass.setOn(false);
    assert.equal(glass.on, false);
    assert.equal(glass.showing, false);
    assert.equal(glass.canvas.isConnected, false);
    assert.equal(h.pg.html.dataset.material, 'solid');
    assert.equal(h.pg.html.dataset.glass, undefined);
    assert.equal(panel.classList.contains('glass-over'), false, 'turning Waves off clears glass-over');
    assert.equal(panel.classList.contains('glass-rimmed'), false, 'turning Waves off clears glass-rimmed');
    assert.equal(studioModal.classList.contains('glass-over'), true, 'Design Studio keeps its own glass-over class');
    assert.equal(h.activeTimeouts.size, 0, 'turning Waves off clears frost timer');
    assert.equal(h.activeIntervals.size, 0, 'turning Waves off clears layout poll interval');
    assert.ok(h.observerDisconnects() >= disconnectsBefore + 2, 'disconnects both MutationObservers on off');
    assert.equal(restoredGl.deletedTextures, 2, 'frees both ping-pong frost textures on off');
    assert.equal(restoredGl.deletedFbos, 2, 'frees both ping-pong frost FBOs on off');
  } finally {
    h.teardown();
  }
});
