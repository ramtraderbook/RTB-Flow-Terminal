/** The screenshot tool on the Macro view: what can be taken there, by the chart's own layout, and where a picture's figures are from (macro/shot.ts, screenshot/targets.ts). */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { FakeElement, FakePage } from './fake-dom.mts';
import { DAY, type Days } from '../src/app/macro/candles.ts';
import { MacroChart, type ChartHost, type ChartPart, type ChartStrip } from '../src/app/macro/chart.ts';
import { CostMap } from '../src/app/macro/data.ts';
import { macroShot, type ShotPage } from '../src/app/macro/shot.ts';
import { creditLines } from '../src/app/screenshot/shapes.ts';
import { liveTargets, targetUnder } from '../src/app/screenshot/targets.ts';
import { PALETTES } from '../src/app/theme.ts';

type Box = { x: number; y: number; w: number; h: number };
const place = (node: unknown, x: number, y: number, w: number, h: number): void => { (node as { getBoundingClientRect(): object }).getBoundingClientRect = () => ({ left: x, top: y, right: x + w, bottom: y + h, width: w, height: h }); };

const N = 40, FROM = Date.UTC(2020, 0, 1), days: Days = { from: FROM, n: N, o: new Float64Array(N).fill(100), h: new Float64Array(N).fill(100), l: new Float64Array(N).fill(100), c: new Float64Array(N).fill(100), v: new Float64Array(N).fill(1) };
const strip = (id: string, name: string): ChartStrip => ({ id, name, color: '#888', data: new Float64Array(N).fill(1), log: false, place: new Float64Array(N).fill(0.5), marks: [], since: 0, say: String });
/** A chart of that size, with those strips under it and the coins' column or not. */
function chart(w: number, h: number, strips: readonly ChartStrip[], coins: boolean, run: (c: MacroChart, handles: () => number) => void): void {
  const pg = new FakePage(), done = pg.install(), proto = FakeElement.prototype as unknown as Record<string, unknown>, g = globalThis as Record<string, unknown>, had = new Map(['ResizeObserver', 'Path2D', 'cancelAnimationFrame'].map(k => [k, g[k]])), raf = globalThis.cancelAnimationFrame;
  let change = (): void => { /* once it is observed */ }, held = 0;
  const does: Record<string, unknown> = { measureText: (text: string) => ({ width: text.length * 6 }), createImageData: (iw: number, ih: number) => ({ data: new Uint8ClampedArray(iw * ih * 4) }), getTransform: () => ({ a: 1, d: 1, e: 0, f: 0 }), createLinearGradient: () => ({ addColorStop() { /* one ink will do */ } }) };
  proto.getContext = () => new Proxy({}, { get: (_, k) => does[k as string] ?? (() => undefined), set: () => true });
  g.cancelAnimationFrame = (id: number) => { clearTimeout(id); }; g.Path2D = class { moveTo(): void { /* - */ } lineTo(): void { /* - */ } rect(): void { /* - */ } arc(): void { /* - */ } closePath(): void { /* - */ } addPath(): void { /* - */ } }; g.ResizeObserver = class { constructor(f: () => void) { change = f; } observe(): void { /* told by hand */ } };
  try {
    const c = new MacroChart({ palette: () => PALETTES.nightfall, title: () => 'BTC', candles: () => ({ kind: 'filled', ink: () => ({ body: '#fff', edge: '#fff', wick: '#fff' }) }), paintDrawings: () => [], paintEditing: () => { held++; } } as unknown as ChartHost);
    for (const e of [c.root, c.over] as unknown[]) place(e, 42, 78, w, h);
    c.days = days; c.strips = strips; c.ladder = coins; if (coins) c.cost = new CostMap(FROM, 7 * DAY, 1, 41, 1, 20, Float64Array.of(0, 100), { all: new Uint16Array(41).fill(1), old: new Uint16Array(41) }, Float64Array.of(100)); change();
    run(c, () => held); c.done();
  } finally { for (const [k, v] of had) if (v === undefined) delete g[k]; else g[k] = v; globalThis.cancelAnimationFrame = raf; delete proto.getContext; done(); }
}
const of = (parts: readonly ChartPart[], is: ChartPart['is']): ChartPart[] => parts.filter(p => p.is === is);

test('the chart says its rooms: the price, the coins\' column with the prices beside it, every strip by its name, and all of it with the dates', () => chart(1558, 797, [strip('mvrvz', 'MVRV Z-score'), strip('rsiw', 'Weekly RSI')], true, c => {
  const parts = c.parts(), [price] = of(parts, 'price'), [cost] = of(parts, 'cost'), [all] = of(parts, 'all'), under = of(parts, 'strip'); assert.equal(parts.length, 5);
  assert.deepEqual(price, { is: 'price', name: '', x: 0, y: 0, w: 1558, h: c.plotH }); assert.deepEqual(cost, { is: 'cost', name: 'Coins’ cost', x: c.plotW, y: 0, w: 1558 - c.plotW, h: c.plotH }); assert.ok(cost!.w > c.axisW);
  assert.deepEqual(under.map(s => s.name), ['MVRV Z-score', 'Weekly RSI']);
  // One under the other without a gap, the whole width, and the dates under the last.
  assert.equal(under[0]!.y, price!.h); assert.equal(under[1]!.y, under[0]!.y + under[0]!.h); for (const s of under) { assert.equal(s.x, 0); assert.equal(s.w, 1558); assert.ok(s.h > 40); } assert.ok(under[1]!.y + under[1]!.h < 797);
  assert.deepEqual(all, { is: 'all', name: '', x: 0, y: 0, w: 1558, h: 797 });
}));

test('without a strip the price has the dates to itself and is all there is; a phone\'s stripe of coins is no part of its own', () => {
  chart(1558, 797, [], false, c => { assert.deepEqual(c.parts(), [{ is: 'price', name: '', x: 0, y: 0, w: 1558, h: 797 }]); });
  chart(390, 753, [strip('mvrvz', 'MVRV Z-score')], true, c => { assert.ok(c.striped); assert.deepEqual(c.parts().map(p => p.is), ['price', 'strip', 'all']); });
});

test('a drawing\'s handles are off the chart while a picture is taken, and back after it', () => chart(1000, 600, [], false, (c, handles) => {
  const before = handles(); c.bare(true); assert.equal(handles(), before, 'none while it is bare'); c.bare(false); assert.equal(handles(), before + 1);
}));

/** The view as the tool asks it: a chart at 42, 78 with these rooms, and the line of sources where it stands in the legend. */
function view(parts: ChartPart[], more: Partial<ShotPage> = {}, note: Box = { x: 54, y: 156, w: 380, h: 14 }): { shot: ReturnType<typeof macroShot>; bare: boolean[] } {
  const root = new FakeElement('DIV'), line = new FakeElement('DIV'), bare: boolean[] = []; place(root, 42, 78, 1558, 797); place(line, note.x, note.y, note.w, note.h);
  return { bare, shot: macroShot({ chart: { root: root as unknown as HTMLDivElement, parts: () => parts, bare: (on: boolean) => { bare.push(on); } }, folded: () => null, course: () => null, note: line as unknown as HTMLElement, said: () => ['BTC · in full', 'BTC · short'], ...more }) };
}
const PARTS: ChartPart[] = [{ is: 'price', name: '', x: 0, y: 0, w: 1558, h: 591 }, { is: 'cost', name: 'Coins’ cost', x: 1342, y: 0, w: 216, h: 591 }, { is: 'strip', name: 'Compass', x: 0, y: 591, w: 1558, h: 92 }, { is: 'strip', name: 'All signals', x: 0, y: 683, w: 1558, h: 92 }, { is: 'all', name: '', x: 0, y: 0, w: 1558, h: 797 }];

test('each part is offered where it stands on the page, by its name; the pointer takes the smallest under it, the dates all of the chart', () => {
  const { shot } = view(PARTS), targets = shot.targets(), under = (x: number, y: number): string | undefined => targetUnder(targets, { x, y })?.label;
  assert.deepEqual(targets.map(q => q.label), ['Click to take the chart', 'Click to take Coins’ cost', 'Click to take Compass', 'Click to take All signals', 'Click to take the chart with its panels']);
  assert.deepEqual(targets[2]!.rect, { x: 42, y: 78 + 591, w: 1558, h: 92 });
  assert.equal(under(500, 300), 'Click to take the chart'); assert.equal(under(1500, 300), 'Click to take Coins’ cost'); assert.equal(under(500, 700), 'Click to take Compass'); assert.equal(under(500, 800), 'Click to take All signals'); assert.equal(under(500, 870), 'Click to take the chart with its panels'); assert.equal(under(500, 30), undefined, 'the bar is the tool\'s own: the whole page');
  // What is too thin to point at is no target.
  assert.equal(view([{ is: 'strip', name: 'Thin', x: 0, y: 0, w: 1558, h: 18 }]).shot.targets().length, 0);
});

test('the course\'s panel is one of them while it is open, and the cycles laid over one another stand in the chart\'s place', () => {
  const panel = new FakeElement('SECTION'), fold = new FakeElement('DIV'); place(panel, 1200, 0, 400, 875); place(fold, 42, 78, 1558, 797);
  const course = view(PARTS.slice(0, 1), { course: () => panel as unknown as HTMLElement }).shot.targets(); assert.deepEqual(course.map(q => q.label), ['Click to take the chart', 'Click to take Course']); assert.deepEqual(course[1]!.rect, { x: 1200, y: 0, w: 400, h: 875 });
  const folded = view(PARTS, { folded: () => fold as unknown as HTMLElement }).shot; assert.deepEqual(folded.targets().map(q => q.label), ['Click to take the chart']); assert.deepEqual(folded.credit({ x: 42, y: 78, w: 1558, h: 797 }), ['BTC · in full', 'BTC · short'], 'the legend is not there to say it');
});

test('a picture says where its figures are from: the legend does where it is whole in it, else a line at the foot; a picture without the chart needs none', () => {
  const { shot, bare } = view(PARTS), said = ['BTC · in full', 'BTC · short'];
  assert.deepEqual(shot.credit({ x: 42, y: 78, w: 1558, h: 591 }), [], 'the price has its legend'); assert.deepEqual(shot.credit({ x: 0, y: 0, w: 1600, h: 900 }), []);
  assert.deepEqual(shot.credit({ x: 42, y: 669, w: 1558, h: 92 }), said, 'a strip has not'); assert.deepEqual(shot.credit({ x: 200, y: 100, w: 600, h: 400 }), said, 'nor has a part that cuts the line');
  assert.deepEqual(shot.credit({ x: 0, y: 0, w: 1600, h: 70 }), [], 'the bar has no figures of the chart');
  assert.deepEqual(view(PARTS, {}, { x: 0, y: 0, w: 0, h: 0 }).shot.credit({ x: 42, y: 78, w: 1558, h: 591 }), said, 'a legend that is away says nothing');
  shot.begin(); shot.end(); assert.deepEqual(bare, [true, false]);
});

test('the line is the fullest that fits, else broken at its dots, else none', () => {
  const wide = (s: string): number => s.length * 6, texts = ['BTC · Dec 24, 2026 · Prices: Binance, Bitstamp', 'BTC · Dec 24, 2026 · Binance · Bitstamp'];
  assert.deepEqual(creditLines(texts, 400, wide), [texts[0]]); assert.deepEqual(creditLines(texts, 250, wide), [texts[1]]); assert.deepEqual(creditLines(texts, 130, wide), ['BTC · Dec 24, 2026', 'Binance · Bitstamp']);
  assert.deepEqual(creditLines(texts, 60, wide), [], 'a word that does not fit'); assert.deepEqual(creditLines([], 400, wide), []);
});

test('the live view\'s targets are its panes, as they were: by their names, any other pane too, none covered by a maximized one, none of Macro\'s', () => {
  const pg = new FakePage(), done = pg.install();
  try {
    const main = new FakeElement('MAIN'), at = (cls: string, box: Box, into = main): FakeElement => { const n = new FakeElement('SECTION'); n.className = cls; place(n, box.x, box.y, box.w, box.h); into.append(n); return n; }, macro = new FakeElement('SECTION'); macro.className = 'macro';
    at('pane heat', { x: 0, y: 80, w: 1200, h: 600 }); at('pane depth', { x: 0, y: 680, w: 1200, h: 90 }); at('pane bars', { x: 0, y: 770, w: 1200, h: 90 }).hidden = true; at('pane ladder', { x: 1200, y: 80, w: 300, h: 800 }); at('pane sizes', { x: 1500, y: 80, w: 100, h: 800 });
    const chartOf = at('mc-chart', { x: 42, y: 78, w: 1558, h: 797 }, macro); pg.body.append(main, macro); const labels = (): string[] => liveTargets(document).map(q => q.label); assert.ok(chartOf);
    assert.deepEqual(labels(), ['Click to take the chart', 'Click to take Depth', 'Click to take the order book', 'Click to take this pane']);
    main.classList.add('has-max'); main.children[1] instanceof FakeElement && main.children[1].classList.add('maxed'); assert.deepEqual(labels(), ['Click to take Depth']);
  } finally { done(); }
  const editor = readFileSync('src/app/screenshot/editor.ts', 'utf8'); assert.match(editor, /\.\.\.\(view \? view\.targets\(\) : liveTargets\(\)\), \{ rect: \{ x: 0, y: 0, w: W, h: H \}, label: t\('Click to take the whole page'\) \}\]/, 'one view\'s or the other\'s, and always the whole page');
});

test('what a picture leaves out has no pane of the page\'s glass in it either, and the key works while the course has the chart', () => {
  const editor = readFileSync('src/app/screenshot/editor.ts', 'utf8'), glass = readFileSync('src/app/glass/ui-glass.ts', 'utf8'), course = readFileSync('src/app/macro/course/run.ts', 'utf8');
  assert.match(glass, /if \(picture && node\.closest\('\[data-no-capture\]'\)\) continue;/); assert.match(editor, /setTakingPicture\(true\); view\?\.begin\(\);/); assert.equal(editor.split('setTakingPicture(false); view?.end();').length, 3, 'when it closes and when it could not open');
  assert.match(course, /action\.kind === 'screenshot'/);
});
