// Right of today in All signals: what is read there stands on the scale as a number, and while a hand is on the place a line runs back across all the days at its height.
import assert from 'node:assert/strict';
import test from 'node:test';
import { DAY, type Days } from '../src/app/macro/candles.ts';
import type { Pointer, StripRoom } from '../src/app/macro/chart.ts';
import { paintLevel } from '../src/app/macro/ahead-paint.ts';
import { MacroView } from '../src/app/macro/scale.ts';
import { TOGETHER } from '../src/app/macro/together.ts';
import { PALETTES } from '../src/app/theme.ts';

(globalThis as { window?: unknown }).window ??= globalThis; (globalThis as { Path2D?: unknown }).Path2D ??= class { moveTo(): void { /* - */ } lineTo(): void { /* - */ } closePath(): void { /* - */ } };
const { AllStrip } = await import('../src/app/macro/together-strip.ts');
interface Drawn { readonly lines: { x0: number; y0: number; x1: number; y1: number; dashed: boolean }[]; readonly words: { text: string; x: number; y: number }[]; readonly boxes: { x: number; y: number; w: number; h: number }[] }
/** Something to draw on that writes down its level lines, its words (letters six wide) and its boxes. */
function sheet(): { readonly ctx: CanvasRenderingContext2D; readonly drawn: Drawn } {
  const drawn: Drawn = { lines: [], words: [], boxes: [] }; let from: [number, number] = [0, 0], to: [number, number] = [0, 0], dash = 0;
  const does: Record<string, unknown> = {
    beginPath: () => { from = to = [0, 0]; }, moveTo: (x: number, y: number) => { from = [x, y]; }, lineTo: (x: number, y: number) => { to = [x, y]; }, setLineDash: (d: number[]) => { dash = d.length; },
    stroke: (path?: unknown) => { if (!path) drawn.lines.push({ x0: from[0], y0: from[1], x1: to[0], y1: to[1], dashed: dash > 0 }); }, fillText: (text: string, x: number, y: number) => { drawn.words.push({ text, x, y }); },
    fillRect: (x: number, y: number, w: number, h: number) => { drawn.boxes.push({ x, y, w, h }); }, measureText: (text: string) => ({ width: text.length * 6 }), createLinearGradient: () => ({ addColorStop() { /* one ink will do */ } }), getTransform: () => ({ a: 1 }),
  };
  return { ctx: new Proxy({}, { get: (_, k) => does[k as string] ?? (() => undefined), set: () => true }) as CanvasRenderingContext2D, drawn };
}

const N = 1000, FROM = Date.UTC(2020, 0, 1), flat = (v: number): Float64Array => new Float64Array(N).fill(v), days: Days = { from: FROM, n: N, o: flat(1), h: flat(1), l: flat(1), c: flat(1), v: flat(1) };
/** 1000 days and 250 to come on 1000 pixels, in a strip so low that it shows the reading alone. */
const room: StripRoom = { top: 400, h: 78, plotW: 1000, axisX: 1000, w: 1060, view: new MacroView({ t0: FROM, t1: FROM + 1250 * DAY, p0: 1, p1: 2 }), days, p: PALETTES.nightfall, narrow: false };
function stand(read: number, handed: boolean) {
  const way = { days: 200, hold: 0, read: (d: number) => 0.4 + (read - 0.4) * d / 200, place: () => 0.5 }, past = Float64Array.from({ length: N }, (_, i) => i < 100 ? 0.1 : i < 150 ? 0.9 : 0.4), to = { at: FROM + 1200 * DAY, price: 2, by: TOGETHER };
  const page = { day: N - 1, votes: { read: past, low: past, high: past }, ahead: { rows: { way, to }, handed, supposed: to, all: { read, votes: [read, read, read, read] } }, allOn: () => ({ day: N - 1, read: 0.4, place: 0.5, votes: [0.4, 0.4, 0.4, 0.4], ends: { low: 0.05, high: 0.95 } }), placeOf: () => null, wear() { /* nothing worn */ }, chart: { invalidateOver() { /* - */ } } };
  const strip = new AllStrip(page as never), at = (d: number): number => room.view.xOf(FROM + d * DAY, 1000), q: Pointer = { x: at(1199.5), y: 420, region: 'strip', touch: false, alt: false }; return { strip, q, at };
}

for (const [read, says] of [[0.17, '17'], [0.95, '95'], [1, '100']] as const) test(`a place that would read ${says} says so on the scale, with a line back across every day`, () => {
  const { strip, q } = stand(read, true), { ctx, drawn } = sheet(); strip.follow(ctx, room, q);
  const l = strip.level(room, q)!, said = drawn.words.filter(w => w.text === says && w.x > 900); assert.equal(l.v, read); assert.equal(l.say(l.v), says); assert.equal(said.length, 1, 'its number, once'); assert.ok(Math.abs(said[0]!.y - l.y) < 9, 'at its height');
  const across = drawn.lines.filter(s => s.dashed && s.x0 === 0 && s.x1 > 980 && s.y0 === s.y1 && Math.abs(s.y0 - l.y) <= 1); assert.equal(across.length, 1, 'one line from the first day to the scale');
  // On its ground nothing of the scale's own figures is left to peep out.
  const own = drawn.boxes.find(b => b.x === 1001 && b.h === 16)!; for (const v of [0, 0.5, 1]) { const y = Math.max(409, Math.min(471, 400 + 25 + (1 - v) * 43)); if (Math.abs(y - l.y) < 14) assert.ok(drawn.boxes.some(b => b.x === 1001 && b.h === 12 && Math.abs(b.y + 6 - y) < 3) && own, `${v}`); }
});
test('a place that is only kept shows its number, and no line lies over the chart', () => {
  const { strip, q } = stand(0.17, false), { ctx, drawn } = sheet(); strip.follow(ctx, room, null); assert.ok(drawn.words.some(w => w.text === '17' && w.x > 900)); assert.ok(!drawn.lines.some(s => s.dashed && s.x0 === 0 && s.x1 > 900)); assert.equal(strip.level(room, q), null);
});
test('on the days there are the line is the pointer’s own, as before', () => {
  const { strip, q, at } = stand(0.17, false), { ctx } = sheet(); strip.follow(ctx, room, null); const l = strip.level(room, { ...q, x: at(500), y: 440 })!; assert.equal(l.ring, undefined); assert.equal(l.y, 440); assert.ok(l.v > 0 && l.v < 1);
});
test('the days counted on either side of the line stand beside the figure; with a hand right of today they never cover the plot', () => {
  const { strip, q } = stand(0.95, true), { ctx } = sheet(); strip.follow(ctx, room, null); const l = strip.level(room, q)!, wide = { ...room, axisX: 1150, w: 1210 };
  const counted = (at: typeof l, pane: StripRoom, keys = 0): number[] => { const s = sheet(); paintLevel(s.ctx, room.p, at, { above: 3, below: 997, side: 'above', ran: null }, { ...pane, free: false, keys }); return s.drawn.words.filter(w => w.text.includes('·')).map(w => w.x); };
  assert.equal(l.beside, true); assert.deepEqual(counted(l, wide), [1008, 1008]); assert.deepEqual(counted(l, room), [], 'no column beside: the line and its figure alone');
  const { ring, beside, ...past } = l; assert.ok(ring && beside); assert.deepEqual(counted(past, room, 90), [904, 904], 'on the days there are: at the plot’s end, before the strip’s keys');
});
