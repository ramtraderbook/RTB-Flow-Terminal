/** Phone Pop-up glass Settings, desktop Waves Fine-tune fold, and compact bottom-sheet glass surfaces. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { FakeElement, FakeEvent, FakePage } from './fake-dom.mts';
import { GLASS_DEFAULTS, GLASS_OWN, SURFACE_GLASSES, tuned, type GlassSettings } from '../src/app/glass/surface.ts';
import { buildPopupGlass, hasCustomGlass, popupGlassTexts, type GlassStore } from '../src/app/toolbar.ts';
import { glassScrimPolygon, sheetGlassScrimActive } from '../src/app/sheet.ts';

function makeStore(initial: GlassSettings = { ...GLASS_DEFAULTS }): GlassStore {
  const state = { glass: { ...initial } };
  return {
    get state() { return state; },
    set(patch) {
      if (patch.glass) state.glass = { ...patch.glass };
    },
  };
}

/** Install `FakePage` plus a minimal `Option` constructor so `selectRow` works in Node tests. */
function installDom(): { page: FakePage; cleanup: () => void } {
  const page = new FakePage();
  const stopPage = page.install();
  const savedOption = Object.getOwnPropertyDescriptor(globalThis, 'Option');
  class FakeOption extends FakeElement {
    constructor(text = '', value = '') {
      super('OPTION');
      this.textContent = text;
      this.value = value;
    }
  }
  Object.defineProperty(globalThis, 'Option', { value: FakeOption, configurable: true, writable: true });
  return {
    page,
    cleanup() {
      if (savedOption) Object.defineProperty(globalThis, 'Option', savedOption);
      else delete (globalThis as Record<string, unknown>).Option;
      stopPage();
    },
  };
}

function moveRange(input: HTMLInputElement, value: number): void {
  input.value = String(value);
  input.oninput?.(new FakeEvent('input') as unknown as Event);
}

function chooseSelect(select: HTMLSelectElement, value: string): void {
  select.value = value;
  select.onchange?.(new FakeEvent('change') as unknown as Event);
}

test('phone Pop-up glass row writes store.state.glass, resets sliders on kind change, and toggles the reset key', () => {
  const { page, cleanup } = installDom();
  try {
    const store = makeStore();
    const texts = popupGlassTexts();
    const controls = buildPopupGlass(store, { layout: 'sheet' });
    page.body.append(controls.kindRow as unknown as FakeElement, controls.fold as unknown as FakeElement);

    const buttons = [...controls.kindRow.querySelectorAll<HTMLButtonElement>('.glass-kind')];
    assert.equal(buttons.length, SURFACE_GLASSES.length, 'renders all five glass kinds in one row');
    assert.deepEqual(buttons.map(b => b.dataset.glassKind), [...SURFACE_GLASSES]);
    assert.equal(buttons.find(b => b.dataset.glassKind === 'satin')?.classList.contains('on'), true);
    assert.equal(buttons.find(b => b.dataset.glassKind === 'satin')?.getAttribute('aria-pressed'), 'true');
    assert.equal(controls.fold.open, false, 'Fine-tune fold starts closed when no slider is moved');
    assert.equal(controls.resetRow.hidden, true, 'reset key stays hidden until a slider is moved');

    const sliders = [...controls.fold.querySelectorAll<HTMLInputElement>('input[type="range"]')];
    const outputs = [...controls.fold.querySelectorAll<HTMLOutputElement>('output')];
    assert.equal(sliders.length, 4);
    assert.equal(outputs.length, 4);

    // Moving each slider writes only that field, reveals the reset key, and tags the fold summary.
    moveRange(sliders[0]!, 82);
    assert.deepEqual(store.state.glass, { kind: 'satin', rim: 82, calm: null, frost: null, split: null });
    assert.equal(outputs[0]!.textContent, '82%');
    assert.equal(controls.resetRow.hidden, false);
    assert.equal(controls.fold.querySelector('.liq-sec-sum')?.textContent, texts.modified);

    moveRange(sliders[2]!, 0);
    assert.deepEqual(store.state.glass, { kind: 'satin', rim: 82, calm: null, frost: 0, split: null });
    assert.equal(outputs[2]!.textContent, '0%');
    assert.equal(hasCustomGlass(store.state.glass), true);

    // Picking another kind resets all four overrides to null and hides the reset key.
    const noteEl = controls.kindRow.querySelector('.glass-kind-note')!;
    for (const kind of SURFACE_GLASSES) {
      const btn = buttons.find(b => b.dataset.glassKind === kind)!;
      btn.click();
      assert.deepEqual(store.state.glass, { kind, rim: null, calm: null, frost: null, split: null });
      assert.equal(btn.classList.contains('on'), true);
      assert.equal(btn.getAttribute('aria-pressed'), 'true');
      assert.equal(noteEl.textContent, texts.notes[kind]);
      assert.equal(controls.resetRow.hidden, true);
      assert.equal(controls.fold.querySelector('.liq-sec-sum')?.textContent, '');
      const own = GLASS_OWN[kind];
      assert.deepEqual(sliders.map(s => Number(s.value)), [own.rim, own.calm, own.frost, own.split]);
      assert.deepEqual(outputs.map(o => o.textContent), [`${own.rim}%`, `${own.calm}%`, `${own.frost}%`, `${own.split}%`]);
    }

    // Moving a slider then clicking reset restores the active kind's own values.
    const smokedBtn = buttons.find(b => b.dataset.glassKind === 'smoked')!;
    smokedBtn.click();
    moveRange(sliders[3]!, 91);
    assert.equal((store.state.glass as GlassSettings).split, 91);
    assert.equal(controls.resetRow.hidden, false);
    controls.resetRow.querySelector<HTMLButtonElement>('button')!.click();
    assert.deepEqual(store.state.glass, { kind: 'smoked', rim: null, calm: null, frost: null, split: null });
    assert.equal(controls.resetRow.hidden, true);
    assert.equal(Number(sliders[3]!.value), GLASS_OWN.smoked.split);
  } finally {
    cleanup();
  }
});

test('phone Pop-up glass row follows external store changes and skips an actively dragged slider', () => {
  const { page, cleanup } = installDom();
  try {
    const store = makeStore();
    const texts = popupGlassTexts();
    const controls = buildPopupGlass(store, { layout: 'sheet' });
    page.body.append(controls.kindRow as unknown as FakeElement, controls.fold as unknown as FakeElement);

    // External update (e.g. Design Studio or synced store change) updates buttons, note, sliders, reset, and opens the fold.
    store.set({ glass: { kind: 'fluted', rim: 77, calm: null, frost: 35, split: null } });
    controls.follow();

    const flutedBtn = controls.kindRow.querySelector<HTMLButtonElement>('[data-glass-kind="fluted"]')!;
    const satinBtn = controls.kindRow.querySelector<HTMLButtonElement>('[data-glass-kind="satin"]')!;
    assert.equal(flutedBtn.classList.contains('on'), true);
    assert.equal(flutedBtn.getAttribute('aria-pressed'), 'true');
    assert.equal(satinBtn.classList.contains('on'), false);
    assert.equal(satinBtn.getAttribute('aria-pressed'), 'false');
    assert.equal(controls.kindRow.querySelector('.glass-kind-note')?.textContent, texts.notes.fluted);
    assert.equal(controls.resetRow.hidden, false);
    assert.equal(controls.fold.open, true, 'external override opens a previously closed fold');

    const sliders = [...controls.fold.querySelectorAll<HTMLInputElement>('input[type="range"]')];
    const outputs = [...controls.fold.querySelectorAll<HTMLOutputElement>('output')];
    const expected = tuned(store.state.glass);
    assert.deepEqual(sliders.map(s => Number(s.value)), [expected.rim, expected.calm, expected.frost, expected.split]);
    assert.deepEqual(outputs.map(o => o.textContent), [`${expected.rim}%`, `${expected.calm}%`, `${expected.frost}%`, `${expected.split}%`]);

    // While a slider is held, `follow()` leaves it alone so 4 Hz sync does not fight the finger.
    sliders[0]!.dispatchEvent(new FakeEvent('pointerdown') as unknown as Event);
    store.set({ glass: { ...store.state.glass, rim: 15, frost: 60 } });
    controls.follow();
    assert.equal(Number(sliders[0]!.value), 77, 'held slider keeps its position');
    assert.equal(Number(sliders[2]!.value), 60, 'unheld slider still follows store');

    sliders[0]!.dispatchEvent(new FakeEvent('pointerup') as unknown as Event);
    controls.follow();
    assert.equal(Number(sliders[0]!.value), 15, 'released slider catches up on next follow');
  } finally {
    cleanup();
  }
});

test('Fine-tune fold open/closed state behaves identically on desktop panel and phone sheet', () => {
  const { page, cleanup } = installDom();
  try {
    for (const layout of ['panel', 'sheet'] as const) {
      // 1. Default glass (all overrides null): starts closed.
      const sDefault = makeStore();
      let toggles = 0;
      const cDefault = buildPopupGlass(sDefault, { layout, onToggle: () => { toggles++; } });
      page.body.append(cDefault.kindRow as unknown as FakeElement, cDefault.fold as unknown as FakeElement);
      assert.equal(cDefault.fold.open, false, `${layout}: starts closed with default sliders`);
      assert.equal(cDefault.resetRow.hidden, true);

      // 2. Manual open stays open across repeated follow() calls with null overrides.
      cDefault.fold.open = true;
      cDefault.follow();
      assert.equal(cDefault.fold.open, true, `${layout}: stays open when opened manually`);

      // 3. External override appearing while closed opens the fold and notifies onToggle.
      cDefault.fold.open = false;
      sDefault.set({ glass: { ...sDefault.state.glass, calm: 40 } });
      cDefault.follow();
      assert.equal(cDefault.fold.open, true, `${layout}: opens when an external override appears`);
      assert.equal(toggles, 1, `${layout}: calls onToggle so desktop panel repositions`);

      // 4. Manual close while customized is respected by subsequent follow() calls.
      cDefault.fold.open = false;
      cDefault.follow();
      assert.equal(cDefault.fold.open, false, `${layout}: does not force-reopen after user closes it`);

      // 5. Opening with an explicit 0 override starts open (0 is custom, not null).
      const sZero = makeStore({ kind: 'clear', rim: null, calm: null, frost: null, split: 0 });
      const cZero = buildPopupGlass(sZero, { layout });
      assert.equal(cZero.fold.open, true, `${layout}: starts open when any override (including 0) is set`);
      assert.equal(cZero.resetRow.hidden, false);

      // 6. Desktop kind select writes store and resets overrides to null.
      if (layout === 'panel') {
        const select = cZero.kindRow.querySelector<HTMLSelectElement>('select')!;
        chooseSelect(select, 'frosted');
        assert.deepEqual(sZero.state.glass, { kind: 'frosted', rim: null, calm: null, frost: null, split: null });
        assert.equal(cZero.resetRow.hidden, true);
        assert.equal(cZero.kindRow.querySelector('.desc')?.textContent, popupGlassTexts().notes.frosted);
      }
    }
  } finally {
    cleanup();
  }
});

test('desktop Waves panel orders Waves, Strength, Pop-up glass, Fine-tune fold and shares the builder with Settings', () => {
  const toolbar = fs.readFileSync('src/app/toolbar.ts', 'utf8');
  const buildWaves = toolbar.slice(toolbar.indexOf('  #buildWaves('), toolbar.indexOf('  #buildTrades('));
  assert.match(buildWaves, /buildPopupGlass\(this\.store, \{ layout: 'panel'/);
  const appendIdx = buildWaves.indexOf('body.append(');
  const appendSlice = buildWaves.slice(appendIdx, buildWaves.indexOf(');', appendIdx));
  const order = ['wavesRow', 'strengthRow', 'popupGlass.kindRow', 'popupGlass.fold'].map(name => appendSlice.indexOf(name));
  assert.ok(order.every(i => i >= 0), 'all four rows present in #buildWaves body.append');
  assert.ok(order[0]! < order[1]! && order[1]! < order[2]! && order[2]! < order[3]!, 'row order is Waves -> Strength -> Pop-up glass -> Fine-tune fold');
  assert.match(toolbar, /buildPopupGlass\(this\.store, \{ layout: 'sheet' \}\)/, 'phone Settings reuses the same builder');
  assert.match(toolbar, /this\.#wavesPanelFollow\?\.\(\);\s*this\.#wavesSheetFollow\?\.\(\);/, 'sync updates both open panel and open sheet');
});

test('all Pop-up glass and Fine-tune texts are short (<= 70 chars) and Clear uses pop-up glass context', () => {
  const texts = popupGlassTexts();
  const all: [string, string][] = [
    ['label', texts.label],
    ['fineTune', texts.fineTune],
    ['modified', texts.modified],
    ['reset', texts.reset],
    ['resetTip', texts.resetTip],
    ...SURFACE_GLASSES.map(k => [`kind.${k}`, texts.kinds[k]] as [string, string]),
    ...SURFACE_GLASSES.map(k => [`note.${k}`, texts.notes[k]] as [string, string]),
    ...texts.sliders.flatMap(s => [[`slider.${s.key}.name`, s.name], [`slider.${s.key}.tip`, s.tip]] as [string, string][]),
  ];
  for (const [id, text] of all) {
    assert.ok(text.trim().length > 0, `${id} is non-empty`);
    assert.ok(text.length <= 70, `${id} ("${text}") is ${text.length} chars, expected <= 70`);
  }
  assert.equal(texts.kinds.clear, 'Clear');
  const toolbar = fs.readFileSync('src/app/toolbar.ts', 'utf8');
  assert.match(toolbar, /tc\('Clear', 'pop-up glass'\)/, 'disambiguates Clear from verb "Clear" in translations');
});

test('sheet glass scrim cutout polygon and guards respect frames, motion, stacking, and full-screen Liq', () => {
  assert.equal(glassScrimPolygon({ left: 0, top: 200, right: 0, width: 0, height: 300 }, 8), '');
  const rounded = glassScrimPolygon({ left: 0, top: 240, right: 360, width: 360, height: 500 }, 10);
  assert.match(rounded, /^polygon\(0 0, 100% 0, 100% 100%, 360px 100%, 360px 250px,/);
  assert.doesNotMatch(rounded, /evenodd/, 'uses a single non-self-intersecting polygon with no bridge seam');
  const square = glassScrimPolygon({ left: 100, top: 120, right: 740, width: 640, height: 280 }, 0);
  assert.equal(square, 'polygon(0 0, 100% 0, 100% 100%, 740px 100%, 740px 120px, 100px 120px, 100px 100%, 0 100%)');

  const { page, cleanup } = installDom();
  try {
    const sheet = new FakeElement('DIV');
    sheet.className = 'sheet in';
    page.body.append(sheet);
    page.html.dataset.material = 'glass';

    assert.equal(sheetGlassScrimActive(sheet as unknown as HTMLElement, false), false, 'inactive on desktop bar');
    assert.equal(sheetGlassScrimActive(sheet as unknown as HTMLElement, true), true, 'active on settled compact glass sheet');

    sheet.classList.add('sheet-moving');
    assert.equal(sheetGlassScrimActive(sheet as unknown as HTMLElement, true), false, 'inactive while moving');
    sheet.classList.remove('sheet-moving');

    sheet.classList.add('sheet-stacked');
    assert.equal(sheetGlassScrimActive(sheet as unknown as HTMLElement, true), false, 'inactive when stacked over another sheet');
    sheet.classList.remove('sheet-stacked');

    sheet.classList.remove('in');
    assert.equal(sheetGlassScrimActive(sheet as unknown as HTMLElement, true), false, 'inactive before .sheet slides in');
    sheet.classList.add('in');

    page.html.dataset.frame = 'bevel';
    assert.equal(sheetGlassScrimActive(sheet as unknown as HTMLElement, true), false, 'inactive in Classic 95 (bevel)');
    page.html.dataset.frame = 'textmode';
    assert.equal(sheetGlassScrimActive(sheet as unknown as HTMLElement, true), false, 'inactive in Text mode');
    delete page.html.dataset.frame;

    page.html.dataset.full = '1';
    assert.equal(sheetGlassScrimActive(sheet as unknown as HTMLElement, true), false, 'inactive in full-screen Liq');
    delete page.html.dataset.full;

    page.html.dataset.material = 'solid';
    assert.equal(sheetGlassScrimActive(sheet as unknown as HTMLElement, true), false, 'inactive when Waves is off');
  } finally {
    cleanup();
  }
});

test('mobile.css enforces 44 px glass keys, top-edge-only matte glass, solid bevel/textmode, reduced motion, and untouched Liq border', () => {
  const css = fs.readFileSync('src/app/mobile.css', 'utf8');
  // Five glass kinds at >= 44 px, wrapping cleanly at 360 px.
  assert.match(css, /\.sheet \.glass-kinds \{[^}]*flex-wrap: wrap;/);
  assert.match(css, /\.sheet \.glass-kinds \.glass-kind \{[^}]*min-width: 96px;[^}]*min-height: var\(--tap, 44px\);/);
  // Top-edge-only 4 px border light with matte fill and zero backdrop-filter.
  assert.match(css, /background: linear-gradient\(var\(--gm-surface, var\(--panel\)\), var\(--gm-surface, var\(--panel\)\)\) 0 4px \/ 100% calc\(100% - 4px\) no-repeat transparent;/);
  assert.match(css, /backdrop-filter: none;/);
  // Classic 95 (bevel) and Text mode stay solid and crisp under glass (both sheets and textmode dock).
  assert.match(css, /\[data-bar="compact"\]\[data-material="glass"\]\[data-frame="bevel"\] body >/);
  assert.match(css, /\[data-bar="compact"\]\[data-material="glass"\]\[data-frame="textmode"\] body >/);
  assert.match(css, /\[data-layout\^="phone"\]\[data-material="glass"\]\[data-frame="textmode"\] \.dock/);
  // Reduced motion turns off the Fine-tune fold chevron transition.
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{[^}]*\.sheet \.glass-tune > summary::before/);
  // Liq tab glass rim and full-screen z-index remain untouched.
  assert.match(css, /^\.liq-body\.rimmed \{ border: 3px solid var\(--face\); \}$/m);
  assert.match(css, /^html\[data-full\] \.ui-glass \{ z-index: 53; \}$/m);
});
