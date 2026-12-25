import assert from 'node:assert/strict';
import test from 'node:test';
import { FakeElement, FakePage } from './fake-dom.mts';
import { startDevice } from '../src/app/device.ts';
import type { ChartLine, MacroChart } from '../src/app/macro/chart.ts';
import { Legend, type LegendHost, type LegendLine } from '../src/app/macro/legend.ts';
import { DETENT, Moves, pulledTo, samePlaces, withMultiple, type Moved } from '../src/app/macro/pull.ts';
import { MacroView } from '../src/app/macro/scale.ts';
import { changeText, macroPrice } from '../src/app/macro/dates.ts';

const near = (a: number, b: number, e = 1e-9): void => assert.ok(Math.abs(a - b) <= e * Math.max(1, Math.abs(b)), `${a} is not ${b}`);
const view = (scale: 'log' | 'linear'): MacroView => { const v = new MacroView({ t0: 0, t1: 1000, p0: 100, p1: 100_000 }); v.scale = scale; return v; };

test('a line\'s own place holds it until a hand has gone some way, and then it goes where the hand is, on both scales', () => {
  for (const scale of ['log', 'linear'] as const) {
    const v = view(scale), h = 600, from = scale === 'log' ? 3000 : 40_000, y = v.yOf(from, h), g = { from, by: 1, home: 1 };
    for (const d of [0, 1, -1, 3, -6, DETENT - 0.5, 0.5 - DETENT]) assert.equal(pulledTo(v, y + d, h, g), 1, `${scale}: ${d} px is a slip`);
    for (const d of [DETENT + 0.5, -DETENT - 0.5, 40, -90]) { const k = pulledTo(v, y + d, h, g); assert.notEqual(k, 1); near(v.yOf(from * k, h), y + d, 1e-6); }
  }
});

test('a line that was moved is caught again near its own place, and nowhere else', () => {
  const v = view('log'), h = 600, by = 5, from = 5 * 3000, own = v.yOf(3000, h), g = { from, by, home: 1 };
  assert.equal(pulledTo(v, own, h, g), 1); assert.equal(pulledTo(v, own + DETENT - 0.5, h, g), 1); assert.equal(pulledTo(v, own - DETENT + 0.5, h, g), 1);
  near(pulledTo(v, v.yOf(from, h), h, g), 5); assert.ok(pulledTo(v, own - DETENT - 0.5, h, g) > 1); assert.ok(pulledTo(v, own + DETENT + 0.5, h, g) < 1);
  // Taken by its tag or some way beside it: what counts is how far the hand went, not where on the line it took hold.
  const off = { from: v.pOf(v.yOf(from, h) - 4, h), by, home: 1 }; near(v.yOf(pulledTo(v, v.yOf(from, h) - 54, h, off), h) - v.yOf(5, h), -50, 1e-6);
});

test('a line drawn through today\'s price has its own place there', () => {
  const v = view('log'), h = 600, home = 23.64, from = 47_000, g = { from, by: home, home };
  assert.equal(pulledTo(v, v.yOf(from, h) + 5, h, g), home, 'exactly its own, not a number near it'); assert.notEqual(pulledTo(v, v.yOf(from, h) + 30, h, g), home);
});

test('no further than the plot reaches, wherever the hand goes', () => {
  const v = view('log'), h = 600, g = { from: 3000, by: 1, home: 1 }; near(3000 * pulledTo(v, -400, h, g), 100_000, 1e-6); near(3000 * pulledTo(v, 5000, h, g), 100, 1e-6);
});

test('a line in its own place is not among the multiples kept', () => {
  const by = { realized: 1.5, thermo: 16 };
  assert.deepEqual(withMultiple(by, 'realized', 2, 1), { realized: 2, thermo: 16 }); assert.deepEqual(withMultiple(by, 'realized', 1, 1), { thermo: 16 }); assert.deepEqual(withMultiple(by, 'thermo', 23.64, 23.64), { realized: 1.5 });
  assert.deepEqual(withMultiple({}, 'sma200w', 2, 1), { sma200w: 2 }); assert.deepEqual(withMultiple({}, 'sma200w', 1, 1), {}); assert.deepEqual(by, { realized: 1.5, thermo: 16 }, 'what was there is left as it was');
});

test('two arrangements are the same where every line and strip stands at the same place', () => {
  const at: Moved = { by: { a: 2, b: 3 }, tall: { c: 0.4 } };
  assert.ok(samePlaces(at, { by: { b: 3, a: 2 }, tall: { c: 0.4 } }));
  const others: Moved[] = [{ by: { a: 2 }, tall: { c: 0.4 } }, { by: { a: 2, b: 4 }, tall: { c: 0.4 } }, { by: { a: 2, d: 3 }, tall: { c: 0.4 } }, { by: { a: 2, b: 3 }, tall: {} }, { by: { a: 2, b: 3 }, tall: { c: 0.5 } }];
  for (const other of others) assert.ok(!samePlaces(at, other) && !samePlaces(other, at), JSON.stringify(other));
});

test('undo takes back the moves in the order they were made, each only while the drawings are as they were then', () => {
  const m = new Moves<object>(), a = {}, b = {}, first: Moved = { by: {}, tall: {} }, second: Moved = { by: { realized: 2 }, tall: {} };
  assert.equal(m.back([]), null); m.add(first, []); m.add(second, [a]);
  // A drawing was made since: that goes first.
  assert.equal(m.next([a, b]), null); assert.equal(m.back([a, b]), null); assert.equal(m.back([{}]), null, 'the same drawing changed is another one'); assert.equal(m.back([b, a]), null);
  assert.equal(m.next([a]), second); assert.equal(m.next([a]), second, 'asking takes nothing back'); assert.equal(m.back([a]), second);
  assert.equal(m.back([a]), null, 'made before that drawing was: the drawing is taken back first'); assert.equal(m.back([]), first); assert.equal(m.back([]), null);
  // The list it was given may change later.
  const list = [a]; m.add(first, list); list.push(b); assert.equal(m.back([a]), first);
  for (let i = 0; i < 60; i++) m.add({ by: { realized: i }, tall: {} }, []); const back: number[] = []; for (let was = m.back([]); was; was = m.back([])) back.push(was.by['realized']!); assert.deepEqual(back, Array.from({ length: 40 }, (_, i) => 59 - i), 'the last forty, the newest first');
});

/** The legend over a chart of a few days, and what was asked of the page. */
function legend(run: (say: (lines: LegendLine[], moved: boolean) => void, root: FakeElement, asked: string[], line: (id: string, by: number, home?: number) => LegendLine, chart: MacroChart, l: Legend) => void): void {
  const pg = new FakePage(), done = pg.install();
  try {
    const n = 5, c = Float64Array.from({ length: n }, (_, i) => 100 + i), asked: string[] = [], tell = (what: string) => (...a: unknown[]): void => { asked.push([what, ...a.filter(x => typeof x === 'string')].join(' ')); };
    const bars = { n, grain: 'day', t: Float64Array.from({ length: n }, (_, i) => i * 864e5), end: Float64Array.from({ length: n }, (_, i) => (i + 1) * 864e5), o: c, h: c, l: c, c };
    const chart = { days: { from: 0, n, o: c, h: c, l: c, c, v: c }, pointer: null, flat: 0, unit: 1, bars: () => bars, barUnder: () => null } as unknown as MacroChart;
    const host = { coin: () => 'BTC', title: () => 'BTC', about: tell('about'), remove: tell('remove'), measure: tell('measure'), multiple: tell('multiple'), home: tell('home'), reset: tell('reset'), measuring: () => '', light: () => {}, sources: () => 'Binance', asOf: () => null } as unknown as LegendHost;
    const l = new Legend(chart, host), root = l.root as unknown as FakeElement;
    const line = (id: string, by: number, home = 1): LegendLine => ({ id, name: `Line ${id}`, short: id, by, moved: by !== home, early: false, lines: [{ id, name: id, color: '#abc', width: 1, dashed: false, data: c, by, home, since: 0 } as ChartLine] });
    run((lines, moved) => l.say(lines, n - 1, moved), root, asked, line, chart, l);
  } finally { done(); }
}
const keys = (root: FakeElement, cls: string): FakeElement[] => root.querySelectorAll('button').filter(b => b.classList.contains(cls));

test('a line off its own place says so beside its name, with the key that puts it back; the others do not', () => legend((say, root, asked, line) => {
  say([line('a', 1), line('b', 1.5), line('c', 23.64, 23.64)], true);
  const rows = root.querySelectorAll('div').filter(d => d.classList.contains('mc-line')); assert.deepEqual(rows.map(r => r.classList.contains('moved')), [false, true, false]);
  assert.deepEqual(keys(root, 'mc-by').map(b => b.textContent), ['×1', '×1.5', '×23.6']); assert.deepEqual(keys(root, 'mc-home').map(b => b.hidden), [true, false, true], 'one drawn at a multiple by itself is in its own place');
  const home = keys(root, 'mc-home')[1]!; assert.match(home.getAttribute('aria-label') ?? (home as unknown as { ariaLabel: string }).ariaLabel, /Line b/); (home as unknown as { onclick(): void }).onclick(); assert.deepEqual(asked, ['home b']);
  say([line('a', 1), line('b', 1), line('c', 23.64, 23.64)], false); assert.deepEqual(keys(root, 'mc-home').map(b => b.hidden), [true, true, true]); assert.ok(!rows.some(r => r.classList.contains('moved')));
}));

test('while another coin is on its way the legend says nothing of the one before it', () => legend((say, root, _asked, line, chart) => {
  const said = (): string => ['mc-candle', 'mc-lines', 'mc-note', 'mc-reset'].filter(c => { const e = root.querySelector(`.${c}`)!; return !e.hidden && e.textContent !== ''; }).join(' '), held = chart.days;
  say([line('a', 2)], true); assert.equal(said(), 'mc-candle mc-lines mc-note mc-reset'); chart.days = { ...held, n: 0 }; say([line('a', 2)], true); assert.equal(said(), ''); chart.days = held; say([line('a', 1)], false); assert.equal(said(), 'mc-candle mc-lines mc-note');
}));

test('the legend takes the room it is given, and else what its style lets it have', () => legend((_say, root, _asked, _line, _chart, l) => {
  l.fit(318); assert.equal(root.style.maxWidth, '318px'); l.fit(0); assert.equal(root.style.maxWidth, '');
}));

test('the key that resets the chart is there while something is off its place, a line or not, and only then', () => legend((say, root, asked, line) => {
  const reset = keys(root, 'mc-reset')[0]!; assert.equal(reset.textContent, 'Reset the chart'); assert.equal(reset.hidden, true, 'not before anything was moved');
  say([line('a', 1)], false); assert.equal(reset.hidden, true); say([line('a', 2)], true); assert.equal(reset.hidden, false); say([], true); assert.equal(reset.hidden, false, 'a strip or the prices were moved');
  (reset as unknown as { onclick(): void }).onclick(); assert.deepEqual(asked, ['reset']); say([], false); assert.equal(reset.hidden, true);
}));

test('on a phone the legend names the day the gauges are read on, then what the candle that holds it has changed', () => {
  // A month's candle of the first ninety days, and the pointer on one of its days.
  legend((_say, root, _asked, _line, chart, l) => {
    // A phone's screen, for as long as this test runs.
    const g = globalThis as Record<string, unknown>, media = (q: string): object => ({ matches: q.includes('coarse'), addEventListener() { /* - */ }, removeEventListener() { /* - */ } }), w = g['window'] as Record<string, unknown>;
    const put: Record<string, unknown> = { innerWidth: 390, innerHeight: 844, screen: {}, matchMedia: media }, had = Object.keys(put).map(k => [k, g[k]] as const); Object.assign(g, put); w['matchMedia'] = media; w['addEventListener'] ??= () => { /* - */ };
    try {
      startDevice(); const days = chart.days, months = { n: 2, grain: 'month', t: Float64Array.from([0, 31 * 864e5]), end: Float64Array.from([31 * 864e5, 59 * 864e5]), o: [100, 200], h: [220, 260], l: [90, 180], c: [200, 250] }, c = chart as unknown as Record<string, unknown>;
      c['bars'] = () => months; c['closeOn'] = (d: number) => days.c[d]; const said = (): string => (root.querySelector('.mc-candle')!.children as FakeElement[]).map(e => e.textContent.trim()).filter(Boolean).join(' · ');
      l.say([], 3, false); assert.equal(said(), `Jan 4, 1970 · ${macroPrice(103)} · Month${changeText(0.25)}`, 'the day and its own price, not the month\'s name and close');
      c['pointer'] = { x: 5, y: 5, region: 'plot' }; c['barUnder'] = () => ({ bars: months, i: 0, x: 5 }); l.say([], 2, false); const bare = (v: number): string => macroPrice(v).slice(1);
      assert.equal(said(), `Jan 3, 1970 · ${macroPrice(102)} · Month${changeText(1)} · O${bare(100)}H${bare(220)}L${bare(90)}C${bare(200)}`);
    } finally { g['innerWidth'] = 1600; g['innerHeight'] = 900; g['matchMedia'] = w['matchMedia'] = () => ({ matches: false, addEventListener() { /* - */ } }); startDevice(); for (const [k, v] of had) if (v === undefined) delete g[k]; else g[k] = v; }
  });
});
