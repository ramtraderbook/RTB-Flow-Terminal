import assert from 'node:assert/strict';
import test from 'node:test';
import { FakeElement, FakePage } from './fake-dom.mts';
import { BACKS, FACES, GAUGE_LOOK, HIGH, KINDS, LIGHTS, LOW, type GaugeLook } from '../src/app/macro/meter.ts';
import { MacroChart, type ChartHost } from '../src/app/macro/chart.ts';
import type { MacroPage } from '../src/app/macro/page.ts';
import { MacroStore } from '../src/app/macro/state.ts';
import { MacroStudio, specimen } from '../src/app/macro/studio.ts';
import { paintAt } from '../src/app/pixel-ratio.ts';
import { PALETTES, type Palette } from '../src/app/theme.ts';

type Key = FakeElement & { onpointerenter?: (e: { pointerType: string }) => void; onpointerleave?: () => void; onfocus?: () => void; onblur?: (e: { relatedTarget: unknown }) => void };

/** A page of the Macro view as far as its part of the Studio asks for one, and what was done to it. */
function open(kept: Partial<GaugeLook> = {}): { studio: MacroStudio; root: FakeElement; key: (row: string, value: string) => Key; row: (row: string) => Key; page: MacroPage; seen: { looks: (GaugeLook | null)[]; mirrored: Palette[]; fits: number; catalogue: number; chosen: boolean[]; said: (string | null)[] } } {
  const seen = { looks: [] as (GaugeLook | null)[], mirrored: [] as Palette[], fits: 0, catalogue: 0, chosen: [] as boolean[], said: [] as (string | null)[] }, settings = new MacroStore(); settings.set({ gauge: { ...GAUGE_LOOK, ...kept } });
  const page = {
    settings, coin: 'BTC', palette: PALETTES.nightfall, compass: { offered: false }, replaying: false, drawing: { out: false }, bar: { root: document.createElement('div'), fit: () => { seen.fits++; } },
    spanNow: () => 'all', reading: () => ({ place: 0.5, early: false, ready: true }), allOn: () => null, tryLook: (look: GaugeLook | null) => { seen.looks.push(look); }, showCatalogue: () => { seen.catalogue++; }, candlesIn: () => null, mirror: (_: unknown, p: Palette) => { seen.mirrored.push(p); },
  } as unknown as MacroPage;
  const studio = new MacroStudio(page), root = studio.build({ changed: chosen => { seen.chosen.push(chosen); }, say: words => { seen.said.push(words); } }) as unknown as FakeElement;
  const row = (name: string): Key => root.querySelectorAll('div').find(d => d.dataset.gauge === name)! as Key;
  return { studio, root, page, seen, row, key: (name, value) => row(name).querySelectorAll('button').find(b => (b.dataset.kind ?? b.dataset.light ?? b.dataset.value) === value)! as Key };
}
/** A page without a browser: what is painted goes nowhere. */
function withPage(run: () => void): void {
  const pg = new FakePage(), done = pg.install(), proto = FakeElement.prototype as unknown as Record<string, unknown>, had = proto.getContext; proto.getContext = () => new Proxy({}, { get: (_, k) => (k === 'then' ? undefined : () => ({})), set: () => true });
  const raf = globalThis.cancelAnimationFrame; globalThis.cancelAnimationFrame = id => { clearTimeout(id); };
  try { run(); } finally { globalThis.cancelAnimationFrame = raf; if (had === undefined) delete proto.getContext; else proto.getContext = had; done(); }
}
const pressed = (box: FakeElement): string[] => box.querySelectorAll('button').filter(b => b.getAttribute('aria-pressed') === 'true').map(b => b.textContent);

test('every way a gauge can look has a key of its own, with a name, and the ones kept are pressed', () => withPage(() => {
  const { row, root, studio, seen } = open();
  for (const [name, all] of [['kind', KINDS], ['light', LIGHTS], ['face', FACES], ['back', BACKS]] as const) {
    const keys = row(name).querySelectorAll('button'), words = keys.map(b => b.textContent); assert.equal(keys.length, all.length, name); assert.equal(new Set(words).size, all.length, `${name}: ${words}`); assert.ok(words.every(w => w.length > 0)); assert.equal(pressed(row(name)).length, 1);
  }
  assert.deepEqual(['kind', 'light', 'face', 'back'].flatMap(r => pressed(row(r))), ['Meter', 'Amber', 'Theme', '4 weeks']);
  // Every type shows itself, not its name alone.
  for (const b of row('kind').querySelectorAll('button')) assert.equal(b.querySelectorAll('svg').length, 1); assert.equal(root.querySelector('.ls-glass-reset')!.hidden, true); assert.ok(!studio.dirty() && !studio.modified()); assert.deepEqual(seen.looks.at(-1), GAUGE_LOOK);
}));

test('what is pointed at is tried at once and gone when the pointer leaves; only a press chooses', () => withPage(() => {
  const { studio, seen, key, row, root } = open(), half = key('kind', 'half'), green = key('light', 'green');
  half.onpointerenter!({ pointerType: 'mouse' }); assert.deepEqual(seen.looks.at(-1), { ...GAUGE_LOOK, kind: 'half' }); assert.ok(!studio.dirty()); assert.equal(seen.chosen.at(-1), false); assert.match(seen.said.at(-1)!, /^Half dial — /); assert.deepEqual(pressed(row('kind')), ['Meter']); assert.equal(half.classList.contains('on'), true);
  row('kind').onpointerleave!(); assert.deepEqual(seen.looks.at(-1), GAUGE_LOOK); assert.equal(seen.said.at(-1), null); assert.equal(half.classList.contains('on'), false);
  // A finger has nothing to point with: it presses.
  const n = seen.looks.length; half.onpointerenter!({ pointerType: 'touch' }); assert.equal(seen.looks.length, n);
  // The keyboard tries what it comes to, and goes on to the next key of the row without the old look between.
  green.onfocus!(); assert.equal(seen.looks.at(-1)!.light, 'green'); const cyan = key('light', 'cyan'), m = seen.looks.length; green.onblur!({ relatedTarget: cyan }); assert.equal(seen.looks.length, m); green.onblur!({ relatedTarget: null }); assert.deepEqual(seen.looks.at(-1), GAUGE_LOOK);
  half.click(); assert.ok(studio.dirty() && studio.modified()); assert.equal(seen.chosen.at(-1), true); assert.deepEqual(pressed(row('kind')), ['Half dial']);
  // On top of what is chosen the next is tried.
  green.onpointerenter!({ pointerType: 'mouse' }); assert.deepEqual(seen.looks.at(-1), { ...GAUGE_LOOK, kind: 'half', light: 'green' }); row('light').onpointerleave!(); assert.deepEqual(seen.looks.at(-1), { ...GAUGE_LOOK, kind: 'half' });
  const again = root.querySelector('.ls-glass-reset')!; assert.equal(again.hidden, false); again.click(); assert.ok(!studio.dirty() && !studio.modified()); assert.equal(again.hidden, true); assert.deepEqual(seen.looks.at(-1), GAUGE_LOOK);
}));

test('it is kept only where the Studio closes with it; else the bar has what it had', () => withPage(() => {
  const own = { kind: 'scale', light: 'cyan', face: 'black', back: 7 } as const;
  for (const keep of [false, true]) {
    const { studio, seen, key, page } = open(own); assert.ok(!studio.dirty() && studio.modified()); assert.equal(seen.fits, 0); key('face', 'paper').click(); key('back', '365').click(); assert.ok(studio.dirty());
    studio.close(keep); assert.deepEqual(page.settings.state.gauge, keep ? { ...own, face: 'paper', back: 365 } : own); assert.equal(seen.looks.at(-1), null, 'nothing is on trial any more'); assert.equal(seen.fits, 1, 'and the bar takes the room its gauges need');
  }
}));

test('held to compare it shows what is kept, whatever is chosen or pointed at, and gives that back', () => withPage(() => {
  const { studio, seen, key } = open(); key('kind', 'lights').click(); key('light', 'two').onpointerenter!({ pointerType: 'mouse' }); studio.compare(true); assert.deepEqual(seen.looks.at(-1), GAUGE_LOOK); assert.ok(studio.dirty());
  const n = seen.looks.length; studio.compare(true); assert.equal(seen.looks.length, n); studio.compare(false); assert.deepEqual(seen.looks.at(-1), { ...GAUGE_LOOK, kind: 'lights', light: 'two' });
  studio.reset(); assert.deepEqual(seen.looks.at(-1), GAUGE_LOOK); assert.ok(!studio.dirty());
}));

test('the line of a year needs no faint mark, and says so', () => withPage(() => {
  const { key, row, studio } = open(), backs = row('back').parentElement!, mini = studio.mini.root as unknown as FakeElement; assert.equal(backs.classList.contains('idle'), false); key('kind', 'year').click(); assert.equal(backs.classList.contains('idle'), true); assert.equal(backs.querySelector('.ls-anat-val')!.textContent, 'Shown by the line');
  assert.equal(mini.querySelector('.mc-mini-card')!.querySelector('p')!.textContent, 'The line: its last twelve months'); key('kind', 'half').click(); key('back', '0').click(); assert.equal(mini.querySelector('.mc-mini-card')!.querySelector('p')!.hidden, true);
}));

test('the small picture is the view itself: its bar, its chart in the colours on trial, and a gauge at each of its three states', () => withPage(() => {
  const { studio, seen, key } = open(), { mini } = studio, root = mini.root as unknown as FakeElement & { inert: boolean }, three = (): string[] => root.querySelector('.mc-three')!.querySelectorAll('svg').map(g => `${g.dataset.kind ?? ''}|${g.dataset.end}|${g.dataset.lit ?? ''}`);
  assert.equal(root.inert, true, 'nothing on it answers'); assert.equal(root.getAttribute('aria-hidden'), 'true'); assert.ok(root.querySelectorAll('.mc-inst').length > 5); assert.deepEqual(three().map(s => s.split('|').slice(1)), [['low', 'amber'], ['', ''], ['high', 'amber']]);
  key('light', 'two').click(); assert.deepEqual(three().map(s => s.split('|')[2]), ['cyan', '', 'amber']);
  mini.wear(PALETTES.nightfall); mini.wear(PALETTES.nightfall); assert.equal(seen.mirrored.length, 1, 'a design in the same colours draws no chart'); mini.wear(PALETTES.daylight); assert.deepEqual(seen.mirrored.map(p => p.dark), [true, false]);
  assert.ok(mini.glass.bar && mini.glass.panel && mini.glass.map); mini.focus(true); assert.equal(root.querySelectorAll('.ls-sim-focus').length, 1); mini.focus(false); assert.equal(root.querySelectorAll('.ls-sim-focus').length, 0);
  // A picture of the page is drawn at another size by every chart on it; one that is gone has no part in that.
  const chart = mini.glass.map.parentElement!, box = chart.getBoundingClientRect.bind(chart); let sized = 0; chart.getBoundingClientRect = () => { sized++; return box(); };
  document.body.append(mini.root); paintAt(2); assert.ok(sized > 0); mini.destroy(); sized = 0; paintAt(null); assert.equal(sized, 0); assert.equal((mini.root as unknown as FakeElement).isConnected, false);
}));

test('its foot leads to the instruments themselves', () => withPage(() => { const { studio, seen } = open(), { more } = studio; assert.ok(more.label !== more.applies && more.tip); more.run(); assert.equal(seen.catalogue, 1); }));

test('the readings it shows are made up, one at each state, with a past inside the scale that the faint mark can stand on', () => {
  assert.ok(specimen('low')(0).place <= LOW && specimen('high')(0).place >= HIGH); const mid = specimen('mid')(0).place; assert.ok(mid > 0.3 && mid < 0.7);
  for (const at of ['low', 'mid', 'high'] as const) for (let back = 0; back <= 365; back++) { const r = specimen(at)(back); assert.ok(r.ready && !r.early && r.place > 0 && r.place < 1, `${at} ${back}`); if (back === 28 || back === 365) assert.ok(Math.abs(r.place - specimen(at)(0).place) > 0.08, `${at} ${back}`); }
});

test('a chart that changes its size says so, once it knows the new one: the keys of its strips stand on it', () => withPage(() => {
  const g = globalThis as Record<string, unknown>, had = g.ResizeObserver; let change = (): void => {}; g.ResizeObserver = class { constructor(f: () => void) { change = f; } observe(): void { /* told by hand */ } };
  try {
    const chart = new MacroChart({ palette: () => PALETTES.nightfall } as unknown as ChartHost), seen: number[] = []; chart.onView = () => { seen.push(chart.width, chart.height); };
    for (const [width, height] of [[1200, 700], [900, 1400]] as const) { (chart.root as unknown as { getBoundingClientRect(): object }).getBoundingClientRect = () => ({ left: 0, top: 0, right: width, bottom: height, width, height }); change(); }
    assert.deepEqual(seen, [1200, 700, 900, 1400]); chart.done();
  } finally { if (had === undefined) delete g.ResizeObserver; else g.ResizeObserver = had; }
}));
