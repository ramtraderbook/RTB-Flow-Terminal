// The hundred dots of Horizon's card and of the guide (macro/horizon-dots.ts): as many stand inside a range on every day as its record says, and where they stand is where the lines are. Every number here is made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import { AIMS, EXAMPLE, countIn, dayAt, dayIn, daysOn, paintDots, partIn, priceAt, spotsOn, swarm, type Inside } from '../src/app/macro/horizon-dots.ts';
import { FAR, LINES, insideOn, pricesOn, type Fan, type HorizonRecord } from '../src/app/macro/horizon-file.ts';
import { SCENES } from '../src/app/guide/figures.ts';

const record: HorizonRecord = { from: 0, to: 1, wide: 90, narrow: 60, rows: [{ days: 20, wide: 96, narrow: 70 }, { days: 100, wide: 86, narrow: 58 }, { days: 730, wide: 40, narrow: 20 }] };
const held = (n: number): Inside => ({ wide: insideOn(record, 'wide', n), narrow: insideOn(record, 'narrow', n) }), aims = (): Inside => AIMS;
const near = (a: number, b: number): void => { assert.ok(Math.abs(a / b - 1) < 1e-9, `${a} beside ${b}`); };
/** A range that leans up, and the same without its outer lines. */
const LEAN: Fan = { close: 500, lines: Object.fromEntries(([['p10', -0.3], ['p25', -0.1], ['p50', 0.1], ['p75', 0.4], ['p90', 0.8]] as const).map(([k, v]) => [k, Array.from({ length: 146 }, (_, i) => 500 * Math.exp(v * (i + 1) / 146))])) }, THIN: Fan = { close: 500, lines: { p25: LEAN.lines.p25!, p50: LEAN.lines.p50!, p75: LEAN.lines.p75! } };

/** A surface that measures six px a letter and keeps what is written on it and where its dots stand. */
function surface(): { g: CanvasRenderingContext2D; texts: { text: string; left: number; right: number; y: number }[]; dots: { x: number; y: number }[] } {
  const texts: { text: string; left: number; right: number; y: number }[] = [], dots: { x: number; y: number }[] = [], set: Record<string, unknown> = { textAlign: 'left' };
  const g = new Proxy(set, { get: (o, k: string) => k === 'measureText' ? (s: string) => ({ width: s.length * 6 }) : k === 'fillText' ? (text: string, x: number, y: number) => { const w = text.length * 6, left = o.textAlign === 'center' ? x - w / 2 : o.textAlign === 'right' ? x - w : x; texts.push({ text, left, right: left + w, y }); } : k === 'arc' ? (x: number, y: number) => { dots.push({ x, y }); } : k in o ? o[k] : () => undefined, set: (o, k: string, v) => { o[k] = v; return true; } });
  return { g: g as unknown as CanvasRenderingContext2D, texts, dots };
}
const ink = { text: '#000', muted: '#777', bg: '#fff', dark: false };

test('on every day as many are inside the two ranges as were measured, or as they aim at', () => {
  for (const inside of [held, aims]) for (let n = 1; n <= FAR; n++) { const q = spotsOn(n, inside(n)), want = inside(n); assert.equal(q.length, 100); assert.equal(countIn(q, 'wide'), Math.round(want.wide), `outer range, day ${n}`); if (want.narrow < want.wide - 1) assert.equal(countIn(q, 'narrow'), Math.round(want.narrow), `inner range, day ${n}`); }
  assert.deepEqual(spotsOn(77, held(77)), spotsOn(77, held(77)), 'the same way every time');
});
test('they wander: no dot leaps from one day to the next, and none goes farther out than the picture has room for', () => {
  let leap = 0, far = 0; for (const inside of [held, aims]) { let was = spotsOn(1, inside(1)); for (let n = 1.5; n <= FAR; n += 0.5) { const q = spotsOn(n, inside(n)); if (n > 10) leap = Math.max(leap, ...q.map((v, i) => Math.abs(v - was[i]!))); far = Math.max(far, ...q.map(Math.abs)); was = q; } } assert.ok(leap < 0.35, `${leap}`); assert.ok(far <= 3.3 + 1e-9, `${far}`);
  // Each side of the middle has its share of them.
  for (const n of [30, 182, 365, 730]) { const up = spotsOn(n, AIMS).filter(v => v > 0).length; assert.ok(up >= 35 && up <= 65, `${up} above on day ${n}`); }
});
test('a place among the lines is a price on them: the middle at 0, the inner edges at 1, the outer ones at 2, and on in the same steps', () => {
  const p = pricesOn(LEAN, 200)!; for (const [q, k] of [[0, 'p50'], [1, 'p75'], [-1, 'p25'], [2, 'p90'], [-2, 'p10']] as const) near(priceAt(p, q), p[k]!); assert.ok(priceAt(p, 1.5) > p.p75! && priceAt(p, 1.5) < p.p90!); assert.ok(priceAt(p, 3) > p.p90! && priceAt(p, -3) < p.p10!);
  const thin = pricesOn(THIN, 200)!; near(priceAt(thin, 1), thin.p75!); assert.ok(priceAt(thin, 2) > thin.p75!, 'without the outer lines it goes on past the inner ones');
});
test('the example opens evenly to both sides, and its lines never touch', () => {
  for (const n of [5, 90, 365, 730]) { const p = pricesOn(EXAMPLE, n)!; for (let i = 1; i < LINES.length; i++) assert.ok(p[LINES[i]!]! > p[LINES[i - 1]!]!); near(p.p10! * p.p90!, 1e4); near(p.p25! * p.p75!, 1e4); near(p.p50!, 100); }
});
test('side by side none lies on another, as far as there is room', () => {
  const y = Array.from({ length: 60 }, (_, i) => (i * 37) % 90), dx = swarm(y, 6, 40); for (let i = 0; i < y.length; i++) { assert.ok(Math.abs(dx[i]!) <= 40); for (let j = 0; j < i; j++) assert.ok(Math.hypot(dx[i]! - dx[j]!, y[i]! - y[j]!) >= 6 - 1e-9, `${i} on ${j}`); }
  assert.ok(swarm([0, 50, 100], 6, 40).every(v => v === 0), 'where there is room each stands on the day itself');
});
test('the way goes on to the last day, slowly past each day that was measured', () => {
  const stops = [20, 100, 730], at = Array.from({ length: 1001 }, (_, i) => dayAt(i / 1000, stops)); assert.equal(at[0], 0); assert.equal(at.at(-1), FAR); assert.ok(at.every((v, i) => !i || v >= at[i - 1]!)); assert.equal(dayAt(-1, stops), 0); assert.equal(dayAt(2, stops), FAR); assert.equal(dayAt(1, stops, 365), 365); assert.ok(at.every((_, i) => dayAt(i / 1000, stops, 365) <= 365));
  const pace = (day: number): number => { const i = at.findIndex(v => v >= day); return at[Math.min(1000, i + 5)]! - at[Math.max(0, i - 5)]!; }; assert.ok(pace(20) < pace(60) / 4 && pace(100) < pace(230) / 4, `${[20, 60, 100, 230].map(pace)}`);
});
test('the days have the names people call them by', () => { assert.deepEqual([1, 29, 30, 89, 90, 181, 182, 365, 400, 547, 729, 730].map(daysOn), ['1 day', '29 days', '1 month', '2 months', '3 months', '5 months', 'Half a year', 'A year', '13 months', '18 months', '2 years', '2 years']); });

test('it says how many are inside against what the range aims at, and its words never lie on one another', () => {
  for (const w of [240, 360, 446, 700]) for (const n of [0, 1, 20, 33, 100, 190, 240, 365, 560, 730]) {
    const { g, texts, dots } = surface(), many = paintDots(g, w, 190, LEAN, n, held, [20, 100, 730], record.wide, ink), said = (s: string): boolean => texts.some(q => q.text === s); assert.equal(many, Math.round(held(n).wide), `${n}`); assert.ok(said(`${many} of 100 inside`) && said('aims for 90')); assert.equal(dots.length, 100);
    assert.ok(dots.every(d => d.x > 0 && d.x < w && d.y > 0 && d.y < 190 - 15), `all in the picture at ${w} px on day ${n}`); assert.ok(texts.every(q => q.left >= -1 && q.right <= w + 1), `${w} px, day ${n}: ${JSON.stringify(texts.filter(q => q.left < -1 || q.right > w + 1))}`);
    const foot = texts.filter(q => q.y > 175); for (const a of foot) for (const b of foot) if (a !== b) assert.ok(a.right <= b.left || b.right <= a.left, `${a.text} on ${b.text} at ${w} px`); assert.ok(n === 0 ? said('Today') : said(daysOn(n)));
  }
});
test('with little to go on the inner range stands alone, and it is what they are counted in', () => {
  for (const n of [1, 100, 365, 730]) {
    const { g, texts, dots } = surface(), many = paintDots(g, 446, 190, THIN, n, held, [100], record.narrow, ink); assert.ok(!texts.some(q => q.text === 'Outer range') && texts.some(q => q.text === 'Inner range')); assert.equal(many, Math.round(held(n).narrow)); assert.ok(texts.some(q => q.text === 'aims for 60'));
    assert.ok(dots.every(d => d.x > 0 && d.x < 446 && d.y > 0 && d.y < 190 - 15), `those far outside it are in the picture too on day ${n}`);
  }
});
test('the pointer finds its parts', () => {
  const part = (x: number, y: number): string | null => partIn(x, y, 600, 240, EXAMPLE), mid = 116; assert.equal(part(40, 20), 'count'); assert.equal(part(400, mid), 'narrow'); assert.equal(part(492, 66), 'wide'); assert.equal(part(400, 14), 'out'); assert.equal(part(400, 236), null); assert.equal(part(5, mid), null);
  assert.equal(dayIn(0, 600, 240, EXAMPLE), 0); assert.equal(dayIn(900, 600, 240, EXAMPLE), FAR); assert.ok(Math.abs(dayIn(300, 600, 240, EXAMPLE) - 365) < 24);
});
test('the guide’s picture shows the same hundred at every width, and says what each part is', () => {
  const scene = SCENES['macro-horizon'], th = { bg: '#fff', panel: '#fff', text: '#000', muted: '#777', line: '#ddd', bid: '#00f', ask: '#f60', ui: '#26f', plus: '#83f', dark: false, lut: new Uint8Array(1024) };
  for (const w of [280, 420, 760]) for (const u of [0, 0.1, 0.45, 0.8, 1]) { const { g, texts, dots } = surface(); scene.draw(g, w, scene.height, u, th, null); assert.equal(dots.length, 100); assert.ok(texts.some(q => q.text === 'aims for 80')); if (u > 0) assert.ok(texts.some(q => q.text === '80 of 100 inside'), `${w} px at ${u}`); }
  const at = (x: number, y: number): string => scene.describe!(700, scene.height, x, y) ?? ''; assert.match(at(40, 60), /^How many/); assert.match(at(500, 160), /^The inner range/); assert.match(at(500, 110), /^The outer range/); assert.match(at(500, 58), /^Outside/); assert.equal(at(500, 286), '');
});
