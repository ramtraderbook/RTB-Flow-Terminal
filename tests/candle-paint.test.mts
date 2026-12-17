import test from 'node:test';
import assert from 'node:assert/strict';
import { CandleBatch, type BatchInk, type CandleKind, type CandleLook } from '../src/app/candle-paint.ts';
import { candleShape } from '../src/app/candle-shape.ts';

type Rect = [x: number, y: number, w: number, h: number];
class FakePath { rects: Rect[] = []; rect(x: number, y: number, w: number, h: number): void { this.rects.push([x, y, w, h]); } }
(globalThis as { Path2D?: unknown }).Path2D = FakePath;

const ink = (name: string, rim = 1, sheer = false): BatchInk => ({ body: `${name}-body`, border: `${name}-border`, wick: `${name}-wick`, tint: `${name}-tint`, rim, sheer });
const LOOK: CandleLook = { halo: 'halo', edge: 1, tint: 0 };

/** What a batch fills: each call's colour, strength and rectangles, and the transform it was under. */
function painted(batch: CandleBatch, look = LOOK) {
  const fills: { color: string; alpha: number; rule: string; rects: Rect[] }[] = [], rings: Rect[] = []; let transform: number[] = [];
  const ctx = { globalAlpha: 1, fillStyle: '', strokeStyle: '', lineWidth: 1, shadowColor: '', shadowBlur: 0, save() { /* nothing to keep */ }, restore() { /* nothing to put back */ }, setTransform(...m: number[]) { transform = m; },
    fill(path: FakePath, rule = 'nonzero') { fills.push({ color: this.fillStyle, alpha: this.globalAlpha, rule, rects: path.rects }); }, strokeRect(...r: Rect) { rings.push(r); } };
  batch.paint(ctx as unknown as CanvasRenderingContext2D, look);
  return { fills, rings, transform, of: (color: string): Rect[] => fills.find(f => f.color === color)?.rects ?? [] };
}

test('every edge of every kind of candle is a whole device pixel, its wick in the middle of its body', () => {
  for (const ratio of [1, 1.25, 1.5, 2, 2.625, 3]) for (const slot of [34.1, 14, 8.3, 5.46, 4.2, 3.1]) for (const kind of ['filled', 'outline', 'bare', 'bars'] as CandleKind[]) {
    const shape = candleShape(slot, ratio), batch = new CandleBatch(kind, shape, 96.4, 500), up = ink('up');
    for (let i = 0; i < 40; i++) batch.add(i * slot + 3.337, 100.21 + i, 160.77 + i, 141.49 + i, 119.03 + i, up);
    const { fills, transform, of } = painted(batch), at = `${kind}, ${slot} px at ${ratio}`;
    assert.deepEqual(transform, [1, 0, 0, 1, 0, 0], 'drawn in device pixels');
    for (const f of fills) for (const r of f.rects) assert.ok(r.every(Number.isInteger), `${f.color} ${r.join(' ')}: ${at}`);
    if (kind === 'bars') continue;
    const bodies = kind === 'filled' ? of('up-body') : of('up-border').filter(r => r[2] === shape.body), wicks = of('up-wick');
    assert.equal(bodies.length, 40, at);
    for (const [x, , w] of bodies) { assert.equal(w, shape.body); assert.ok(wicks.some(([wx, , ww]) => ww === shape.wick && 2 * wx + ww === 2 * x + w), `a wick in the middle: ${at}`); }
  }
});

test('a frame of candles is one halo and three calls a colour, however many there are', () => {
  const batch = new CandleBatch('filled', candleShape(12, 1), 0, 500), up = ink('up'), down = ink('down');
  for (let i = 0; i < 300; i++) batch.add(i * 12, 100, 200, i % 2 ? 120 : 180, i % 2 ? 180 : 120, i % 2 ? down : up);
  const { fills } = painted(batch);
  assert.deepEqual(fills.map(f => f.color), ['halo', 'up-wick', 'up-body', 'up-border', 'down-wick', 'down-body', 'down-border']);
  assert.deepEqual(fills.map(f => f.rule), ['nonzero', 'nonzero', 'nonzero', 'evenodd', 'nonzero', 'nonzero', 'evenodd']);
});

test('a border as faint as its ink says, and a wick that takes the body\'s colour beside the footprint\'s rows', () => {
  const faint = new CandleBatch('filled', candleShape(12, 1), 0, 500); faint.add(50, 100, 200, 120, 180, ink('up', 0.25));
  assert.equal(painted(faint).fills.find(f => f.color === 'up-border')?.alpha, 0.25);
  const none = new CandleBatch('filled', candleShape(12, 1), 0, 500); none.add(50, 100, 200, 120, 180, ink('up', 0));
  assert.equal(painted(none).of('up-border').length, 0, 'none is not drawn at all');
  const beside = new CandleBatch('filled', candleShape(80, 1, 16), 0, 500); beside.add(50, 100, 200, 120, 180, ink('up'));
  const { fills } = painted(beside, { halo: 'halo', edge: 0.15, tint: 1 }), strength = (color: string) => fills.find(f => f.color === color)?.alpha;
  assert.deepEqual([strength('halo'), strength('up-wick'), strength('up-tint'), strength('up-body'), strength('up-border')], [0.15, 0.15, 1, 1, 0.15]);
});

test('an unchanged price is a line as thick as the wick, inside the candle\'s range; the same price is the same pixel in every candle', () => {
  const shape = candleShape(14, 2), batch = new CandleBatch('filled', shape, 0, 500), up = ink('up');
  batch.add(20, 100, 120, 100, 100, up); batch.add(34, 100, 120, 120, 120, up); batch.add(48, 90.3, 130, 110.2, 110.2, up); batch.add(62, 77, 77, 77, 77, up);
  const bodies = painted(batch).of('up-body');
  assert.deepEqual(bodies.map(r => r[3]), [shape.wick, shape.wick, shape.wick, shape.wick]);
  assert.equal(bodies[0]![1], 200, 'at the high: down from it'); assert.equal(bodies[1]![1] + bodies[1]![3], 240, 'at the low: up from it');
  const level = new CandleBatch('filled', shape, 0, 500);
  for (let i = 0; i < 10; i++) level.add(i * 14, 60, 190, 150.26, 80 + i, up);
  assert.equal(new Set(painted(level).of('up-body').map(([, y, , h]) => y + h)).size, 1);
});

test('an OHLC bar is a stem with a tick to either side, as long as each other and no thicker, none past the high or the low', () => {
  const shape = candleShape(12, 2), batch = new CandleBatch('bars', shape, 0, 500);
  batch.add(40, 100, 160, 100, 160, ink('up'));
  const [stem, open, close] = painted(batch).of('up-body'), side = (shape.body - shape.wick) / 2;
  assert.deepEqual([stem![1], stem![3]], [200, 120]);
  assert.deepEqual([open![0] + open![2], open![2], open![3]], [stem![0], side, shape.wick]); assert.deepEqual([close![0], close![2], close![3]], [stem![0] + shape.wick, side, shape.wick]);
  assert.equal(open![1], 200); assert.equal(close![1] + close![3], 320);
});

test('an outline keeps its middle clear, its halo too; prices far off the plot are cut off just outside it', () => {
  const shape = candleShape(30, 1), outline = new CandleBatch('outline', shape, 0, 500); outline.add(50, 100, 300, 120, 280, ink('up'));
  const { of } = painted(outline), hole = of('halo').find(r => r[2] < 0)!;
  assert.equal(-hole[2], shape.body - 2 * (shape.line + shape.halo), 'a rectangle wound the other way');
  const bare = new CandleBatch('bare', shape, 0, 500); bare.add(50, 100, 300, 120, 280, ink('up'));
  assert.equal(painted(bare).of('halo').length, 0, 'under the live trades there is no halo');
  const far = new CandleBatch('filled', shape, 0, 500); far.add(50, -1e7, 1e7, 120, 1e7, ink('up'));
  const off = painted(far);
  assert.deepEqual([...off.of('up-wick'), ...off.of('up-body')].map(r => [r[1], r[3]]), [[-40, 580], [120, 420]]);
});

test('a stick, no wider than its wick, is one mark from the high to the low; with a wick colour of its own it keeps the two', () => {
  for (const ratio of [1, 2]) {
    const shape = candleShape(2.2 / ratio, ratio), batch = new CandleBatch('filled', shape, 0, 500); assert.equal(shape.body, shape.wick);
    const one = (name: string): BatchInk => ({ ...ink(name), wick: `${name}-body` });
    batch.add(50, 100, 200, 120, 180, one('up')); batch.add(60, 150, 150, 150, 150, one('down'));
    const { fills } = painted(batch), of = (color: string): Rect[] => fills.filter(f => f.color === color).flatMap(f => f.rects); // the wicks' too: one colour
    assert.deepEqual(of('up-body').map(r => [r[2], r[1], r[1] + r[3]]), [[shape.wick, 100 * ratio, 200 * ratio]]);
    assert.equal(of('down-body')[0]![3], shape.wick, 'an unchanged price still shows'); assert.equal(fills.find(f => f.color === 'halo')!.rects.length, 2);
    assert.ok(!fills.some(f => f.color.endsWith('-border') && f.rects.length > 0), 'no room for a border');
    const chosen = new CandleBatch('filled', shape, 0, 500); chosen.add(50, 100, 200, 120, 180, ink('up'));
    assert.deepEqual([painted(chosen).of('up-wick'), painted(chosen).of('up-body')].map(r => r.map(([, y, , h]) => [y, y + h])), [[[100 * ratio, 200 * ratio]], [[120 * ratio, 180 * ratio]]]);
  }
});

test('an outline closes into a solid body where fewer than two pixels would stay open inside', () => {
  for (const [ratio, slot, open] of [[1, 8, 3], [1, 5.46, 0], [2, 5.46, 2], [2, 3.5, 0], [3, 5.46, 3], [3, 3, 0]] as const) for (const kind of ['outline', 'bare'] as CandleKind[]) {
    const shape = candleShape(slot, ratio), batch = new CandleBatch(kind, shape, 0, 500); batch.add(50, 100, 300, 120, 280, ink('up'));
    const [outer, inner] = painted(batch).of('up-border'); assert.equal(outer![2], shape.body); assert.equal(inner?.[2] ?? 0, open, `${slot} px at ${ratio}`);
  }
});

test('a wick stops at a body that can be seen through: a script\'s colour shows no stripe down its middle', () => {
  for (const kind of ['filled', 'outline', 'bare'] as CandleKind[]) {
    const batch = new CandleBatch(kind, candleShape(30, 2), 0, 500); batch.add(50, 100, 300, 120, 280, ink('up', 1, true));
    assert.deepEqual(painted(batch).of('up-wick').map(([, y, , h]) => [y, y + h]), [[200, 240], [560, 600]], kind);
  }
});

test('the ring of an unusual candle goes round its body, in its colour', () => {
  for (const ratio of [1, 2]) {
    const shape = candleShape(14, ratio), batch = new CandleBatch('filled', shape, 0, 500); batch.add(50, 100, 200, 120, 180, ink('up'), 'red'); batch.add(64, 100, 200, 120, 180, ink('up'));
    const { rings, of } = painted(batch); assert.equal(rings.length, 1);
    const [x, y, w, h] = rings[0]!, [bx, by, bw, bh] = of('up-body')[0]!;
    assert.equal(x + w / 2, bx + bw / 2); assert.equal(y + h / 2, by + bh / 2); assert.ok(x < bx && y < by);
  }
});
