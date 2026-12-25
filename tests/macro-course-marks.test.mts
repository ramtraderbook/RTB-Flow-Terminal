// The course's marks on charts of every size: days to be told apart can each be taken hold of by a finger, and whatever stands under the price has numbers to read it against.
import assert from 'node:assert/strict';
import test from 'node:test';
import { STRIP, TALL, beside, isLow, over, posts, runOf, type Room } from '../src/app/macro/course/marks.ts';
import type { Mark, Pick, Scene } from '../src/app/macro/course/types.ts';
import { answers, met, truth } from './course-walk.mts';
import { CHAPTERS } from '../src/app/macro/course/play.ts';

const T = await truth(), crowd = met(T, 12, 5);
/** The plots a question is met on, in px: a computer's, a small phone's, an upright one's and that of a phone on its side. */
const PLOTS = [[1134, 852], [900, 640], [340, 338], [313, 250], [272, 212], [470, 365]] as const, AXIS = 44;
interface Written { readonly text: string; readonly x: number; readonly y: number }
/** A chart that shows a scene, and keeps what is written on it. */
function room(w: number, h: number, s: Scene, written: Written[] = []): Room {
  const g = new Proxy({ globalAlpha: 1 } as Record<string | symbol, unknown>, { get: (o, k) => k in o ? o[k] : k === 'measureText' ? (text: string) => ({ width: text.length * 6.2 }) : k === 'fillText' ? (text: string, x: number, y: number) => { written.push({ text, x, y }); } : () => {} }) as unknown as CanvasRenderingContext2D;
  const p = new Proxy({}, { get: () => '#888' }) as Room['p'], foot = h * (1 - (s.marks?.some(isLow) ? s.tall ? TALL : STRIP : 0)), days = Array.from({ length: s.cut - Math.max(0, s.from) + 1 }, (_, i) => Math.max(0, s.from) + i), all = [...days.map(i => T.close(i)), ...(s.reach ?? [])];
  const lo = Math.log(Math.min(...all)), hi = Math.log(Math.max(...all)), x = (day: number): number => w * (day - s.from) / (s.to - s.from), y = (price: number): number => foot * (0.07 + 0.86 * (hi - Math.log(price)) / (hi - lo || 1));
  return { g, p, T, w, h, narrow: w < 480, x, y, foot, axisX: w, axisW: AXIS, last: s.cut, taken: [], sides: new Map(), moving: false, run: runOf(w, days.length, i => [x(days[i]!), y(T.close(days[i]!))]) };
}
// A path in the page is a browser's own.
(globalThis as { Path2D?: unknown }).Path2D ??= class { moveTo(): void { /* nothing is drawn */ } lineTo(): void { /* nor here */ } closePath(): void { /* nor here */ } };

test('each of several days can be taken hold of by itself, on the smallest phone too', () => {
  const how = new Set<string>(); let n = 0;
  for (const [key, places] of crowd) {
    const [ch, id] = key.split('.') as [string, string], q = CHAPTERS.find(c => c.id === ch)!.questions[id]!, c = places[0]!, k = q.control(c); if (k.do !== 'pick') continue; n++;
    for (const [w, h] of PLOTS) {
      const r = room(w, h, q.scene(c)), found = posts(r, k.of.map((q: Pick) => ({ day: q.day, words: q.words }))), of = found.heads; how.add(found.how); assert.equal(of.length, k.of.length);
      for (const [i, a] of of.entries()) { assert.ok(a.x >= 0 && a.x <= w && a.y >= 0 && a.y <= r.foot, `${key} on ${w} × ${h}: ${JSON.stringify(a)}`); for (const b of of.slice(i + 1)) assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= 44, `${key} on ${w} × ${h}: ${Math.round(Math.hypot(a.x - b.x, a.y - b.y))} px between two`); }
    }
  }
  assert.ok(n >= 3); assert.deepEqual([...how].sort(), ['numbers', 'plates', 'rings'], 'every way to tell days apart has been used');
});

test('whatever stands under the price has a scale beside it, and none of its numbers covers another', () => {
  let n = 0; const scenes = new Map<string, Scene>(), add = (key: string, s: Scene | undefined): void => { if (s?.marks?.some(isLow)) scenes.set(`${key} ${s.marks.filter(isLow).map(m => m.k).join()}`, s); };
  for (const [key, places] of crowd) { const [ch, id] = key.split('.') as [string, string], q = CHAPTERS.find(c => c.id === ch)!.questions[id]!; for (const c of places.slice(0, 3)) { add(key, q.scene(c)); for (const a of answers(q, c, 60)) { const v = q.judge(a, c); add(`${key} <${v.tag}>`, v.look); } } }
  for (const [key, s] of scenes) for (const [w, h] of PLOTS) {
    const written: Written[] = [], r = room(w, h, s, written), low = s.marks!.find(isLow) as Mark; beside(r, low, 1); const at = written.map(q => q.y).sort((a, b) => a - b); n++;
    assert.ok(at.length >= 2, `${key} on ${w} × ${h}: ${JSON.stringify(written)}`); assert.ok(at.every((y, i) => y > r.foot && y < h && (!i || y - at[i - 1]! >= 10)), `${key} on ${w} × ${h}: ${JSON.stringify(written)}`);
    // Stretches side by side: those that aren't read against the axis have their numbers on the chart, whole and in sight.
    if (low.k === 'bars' && low.parts && low.parts.length > 1) { const own: Written[] = []; over({ ...r, g: room(w, h, s, own).g }, low, 1); const sums = own.filter(q => /^[−$\d]/.test(q.text)); assert.ok(sums.length >= 2 * (low.parts.length - 1), key); for (const q of sums) assert.ok(q.x - q.text.length * 6.2 >= -1, `${key} on ${w} px: ${q.text} is cut off at ${Math.round(q.x - q.text.length * 6.2)}`); }
  }
  assert.ok(n > 40, String(n));
});
