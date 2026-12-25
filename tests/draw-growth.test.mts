import test from 'node:test';
import assert from 'node:assert/strict';
import { channelPaths, countsGrowth, deltaOf, strokesOf, type Pt } from '../src/app/draw/geometry.ts';
import { linePrice } from '../src/app/draw/alerts.ts';
import { exportText, moved, newDrawing, readDoc, versionOf, type Anchor, type Drawing } from '../src/app/draw/model.ts';
import { DrawController, type DrawHost } from '../src/app/draw/controller.ts';
import { browserStore } from '../src/app/draw/storage.ts';
import { DRAW_DEFAULTS } from '../src/app/draw/settings.ts';
import { book } from '../src/app/draw/kit/book.ts';
import { kit } from '../src/app/draw/kit/hook.ts';
import { DAY } from '../src/app/macro/candles.ts';
import { daysOf, plotOf, walk, when } from './kit-help.mts';

/** Lines straight in growth beside lines straight in dollars, on either scale; the controller with the toolbox's tools; two views on one storage. */
const days = daysOf(walk(1200, 11)), log = plotOf(days, true), linear = plotOf(days, false), near = (a: number, b: number, by: number, what = ''): void => { assert.ok(Math.abs(a - b) <= by, `${what} ${a} is not ${b}`); };
const line = (ruler: 'growth' | undefined, a: Anchor, b: Anchor): Drawing => ({ ...newDrawing('trend', [a, b], when(1100)), extendRight: false, ...(ruler ? { ruler } : {}) });
// The page fetches the toolbox when it is first needed; here it is given at once.
kit.book = book;
const A: Anchor = { t: when(100), p: 300 }, B: Anchor = { t: when(900), p: 1200 }, HALF = when(500);
/** The height of a drawing's strokes at a moment, as a price. */
const priceAt = (d: Drawing, pr: typeof log, t: number): number => { const x = pr.x(t), s = strokesOf(d, pr).find(q => q.a.x <= x + 1e-6 && q.b.x >= x - 1e-6 && q.b.x > q.a.x)!; return pr.p(s.a.y + (s.b.y - s.a.y) * (x - s.a.x) / (s.b.x - s.a.x)); };

test('a line of growth is one straight stroke where the scale counts growth and bends elsewhere, and a line of dollars the other way round', () => {
  assert.ok(countsGrowth(log) && !countsGrowth(linear)); const g = line('growth', A, B), d = line(undefined, A, B);
  assert.equal(strokesOf(g, log).length, 1); assert.ok(strokesOf(g, linear).length > 20); assert.equal(strokesOf(d, linear).length, 1); assert.ok(strokesOf(d, log).length > 20);
  for (const pr of [log, linear]) { near(priceAt(g, pr, HALF), 600, 1.5, 'halfway in growth'); near(priceAt(d, pr, HALF), 750, 1.5, 'halfway in dollars'); }
  near(linePrice(g, HALF), 600, 1e-6); near(linePrice(d, HALF), 750, 1e-6); near(linePrice(line('growth', B, A), HALF), 600, 1e-6, 'placed right to left');
});

test('a channel keeps its width in growth on both scales', () => {
  const c: Drawing = { ...newDrawing('channel', [A, B, { t: when(100), p: 450 }], when(1100)), ruler: 'growth' };
  for (const pr of [log, linear]) { const q = channelPaths(c, pr), ratio = (i: number): number => { const at = (pts: readonly Pt[]): number => pr.p(pts[Math.round(i * (pts.length - 1))]!.y); return at(q.parallel) / at(q.base); }; for (const i of [0, 1]) near(ratio(i), 1.5, 0.01, 'the parallel stands half as high again'); }
});

test('moved on a scale of growth a drawing keeps its shape: every price by the same multiple', () => {
  const by = deltaOf(log, { x: 200, y: 400 }, { x: 260, y: 300 }), was = line('growth', A, B), now = moved(was, by.dt, by.dp, by.k); assert.equal(by.dp, 0); assert.ok(by.k > 1); near(now.points[1]!.p / now.points[0]!.p, 4, 1e-9);
  const px = (d: Drawing): Pt[] => d.points.map(q => ({ x: log.x(q.t), y: log.y(q.p) })), a = px(was), b = px(now); a.forEach((q, i) => { near(b[i]!.x - q.x, 60, 1e-6); near(b[i]!.y - q.y, -100, 1e-6); });
  const dollars = deltaOf(linear, { x: 0, y: 400 }, { x: 0, y: 300 }); assert.equal(dollars.k, 1); assert.ok(dollars.dp > 0);
});

test('a document with a line of growth says so in its version, and comes back with it', () => {
  const coins = { BTC: [line('growth', A, B), line(undefined, A, B)] }; assert.equal(versionOf(coins), 4); assert.equal(versionOf({ BTC: [coins.BTC[1]!] }), 1);
  const back = readDoc(JSON.parse(exportText({ version: versionOf(coins), coins })))!; assert.deepEqual(back.coins.BTC!.map(d => d.ruler), ['growth', undefined]); assert.deepEqual(back.coins.BTC![0]!.points, [A, B]);
});

class Kept { m = new Map<string, string>(); get length(): number { return this.m.size; } key(i: number): string | null { return [...this.m.keys()][i] ?? null; } getItem(k: string): string | null { return this.m.get(k) ?? null; } setItem(k: string, v: string): void { this.m.set(k, v); } removeItem(k: string): void { this.m.delete(k); } clear(): void { this.m.clear(); } }
(globalThis as { window?: unknown }).window ??= { addEventListener() {} };
/** A controller on the log plot of the made-up history, magnet off, new lines in growth. */
function board(storage: Kept = new Kept(), drawnAt: number | null = null) {
  const host = {
    view: { t0: log.t(0), t1: log.t(log.w), p0: log.p(log.h), p1: log.p(0), xOf: (t: number) => log.x(t), yOf: (p: number) => log.y(p), tOf: (x: number) => log.t(x), pOf: (y: number) => log.p(y) },
    plotW: () => log.w, plotH: () => log.h, candleAt: () => null, closesOnly: () => false, wallsAt: () => [], restingAt: () => null, mark: () => 500, coin: () => 'BTC', now: () => when(1199), replaying: () => false,
    settings: () => ({ ...DRAW_DEFAULTS, magnet: 'off' as const }), reveal: () => {}, disarmOthers: () => {}, focus: () => {}, inspect: () => {}, alert: () => Promise.resolve(true), redraw: () => {}, ruler: () => 'growth' as const, drawnAt: () => drawnAt,
  } as unknown as DrawHost;
  return new DrawController(host, browserStore(storage as unknown as Storage));
}
const press = (key: string, more = {}) => ({ key, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, target: null, defaultPrevented: false, ...more });
const click = (d: DrawController, x: number, y: number): boolean => d.click({ x, y }, false, false);

test('a tool of as many points as one likes ends with the last point clicked twice, or Enter; Backspace takes a point back', () => {
  const d = board(); d.arm('kit', { tool: 'path' }); assert.ok(d.most > d.least);
  for (const [x, y] of [[100, 300], [200, 200], [300, 350]] as const) click(d, x, y); assert.equal(d.draft?.points.length, 3); assert.ok(d.key(press('Backspace'), false)); assert.equal(d.draft?.points.length, 2);
  click(d, 420, 260); click(d, 421, 260); assert.equal(d.list().length, 1); assert.equal(d.list()[0]!.points.length, 3); assert.equal(d.tool, null); assert.equal(d.selected, d.list()[0]!.id);
  d.arm('kit', { tool: 'path' }); click(d, 100, 300); assert.equal(d.key(press('Enter'), false), false, 'one point is not a path'); click(d, 200, 200); assert.ok(d.key(press('Enter'), false)); assert.equal(d.list().length, 2);
  assert.ok(d.undo()); assert.equal(d.list().length, 1); assert.ok(d.redo()); assert.equal(d.list().length, 2);
});

test('a pen draws while it is held: the stroke is one drawing and one step', () => {
  const d = board(); d.arm('kit', { tool: 'brush' }); assert.ok(d.pen); assert.ok(d.down({ x: 100, y: 300 }, false));
  for (let i = 1; i <= 60; i++) d.move({ x: 100 + i * 4, y: 300 + 40 * Math.sin(i / 6) }, false, false); assert.ok(d.up()); assert.equal(d.list().length, 1); const n = d.list()[0]!.points.length; assert.ok(n >= 8 && n < 61, `${n} points kept of 61`); assert.ok(d.undo()); assert.equal(d.list().length, 0);
  d.arm('kit', { tool: 'brush' }); d.down({ x: 100, y: 300 }, false); d.move({ x: 180, y: 300 }, false, false); d.cancelPointer(); assert.equal(d.list().length, 0, 'a stroke the browser took away leaves nothing');
});

test('a tool placed for the person is one step, on the ruler of the chart and dated the day it is drawn on', () => {
  const d = board(new Kept(), when(800)); assert.ok(d.place('trend', {}, [A, B])); const got = d.list()[0]!; assert.equal(got.ruler, 'growth'); assert.equal(got.created, when(800)); assert.equal(d.selected, got.id); assert.ok(d.undo()); assert.equal(d.list().length, 0);
  assert.ok(d.place('level', {}, [A])); assert.equal(d.list()[0]!.ruler, undefined, 'a price has no slope to be straight in');
});

test('the two views hold the same drawings: what one draws the other shows at once, and each takes back only its own', () => {
  const storage = new Kept(), live = board(storage), macro = board(storage); live.arm('level'); click(live, 300, 200); assert.equal(macro.list().length, 1);
  macro.arm('kit', { tool: 'fibo' }); click(macro, 200, 500); click(macro, 600, 100); assert.equal(live.list().length, 2); assert.equal(live.list()[1]!.tool, 'fibo'); assert.equal(live.canUndo, false, 'its steps no longer fit what is kept'); assert.ok(macro.undo()); assert.equal(live.list().length, 1);
  assert.equal(JSON.parse(storage.getItem('hlm-drawings-v1')!).version, 1, 'back to a form every page reads'); void DAY;
});
