/** A finger on the strips under the Macro view's price: what it moves there, what it leaves alone, and how it leads a place right of today (macro/chart.ts). */
import assert from 'node:assert/strict';
import test from 'node:test';
import { FakeElement, FakeEvent, FakePage } from './fake-dom.mts';
import { DAY, type Days } from '../src/app/macro/candles.ts';
import { MacroChart, type ChartGuest, type ChartHost, type ChartStrip } from '../src/app/macro/chart.ts';
import { PALETTES } from '../src/app/theme.ts';

const N = 400, FROM = Date.UTC(2020, 0, 1), W = 360, H = 700, flat = (v: number): Float64Array => new Float64Array(N).fill(v), days: Days = { from: FROM, n: N, o: flat(100), h: flat(104), l: flat(97), c: flat(101), v: flat(1) };
const strip = (id: string): ChartStrip => ({ id, name: id, color: '#888', data: flat(1), log: false, place: flat(0.5), marks: [], since: 0, say: String });
type Hand = (type: 'pointerdown' | 'pointermove' | 'pointerup', x: number, y: number, kind?: { id?: number; mouse?: boolean }) => void;
/** A phone's chart with two strips and room for a year to come, and a hand on it; the guest writes down what it is told. */
async function chart(run: (c: MacroChart, hand: Hand, told: string[], takes: { all: boolean }) => void | Promise<void>): Promise<void> {
  const pg = new FakePage(), done = pg.install(), proto = FakeElement.prototype as unknown as Record<string, unknown>, g = globalThis as Record<string, unknown>, had = new Map(['ResizeObserver', 'Path2D', 'cancelAnimationFrame'].map(k => [k, g[k]])); let change = (): void => { /* once it is observed */ };
  const does: Record<string, unknown> = { measureText: (text: string) => ({ width: text.length * 6 }), createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }), getTransform: () => ({ a: 1, d: 1, e: 0, f: 0 }), createLinearGradient: () => ({ addColorStop() { /* one ink will do */ } }) };
  proto.getContext = () => new Proxy({}, { get: (_, k) => does[k as string] ?? (() => undefined), set: () => true });
  g.cancelAnimationFrame = (id: number) => { clearTimeout(id); }; g.Path2D = class { moveTo(): void { /* - */ } lineTo(): void { /* - */ } rect(): void { /* - */ } arc(): void { /* - */ } closePath(): void { /* - */ } addPath(): void { /* - */ } }; g.ResizeObserver = class { constructor(f: () => void) { change = f; } observe(): void { /* told by hand */ } };
  const told: string[] = [], takes = { all: false }, at = (x: number, y: number): string => `${Math.round(x)},${Math.round(y)}`;
  try {
    const c = new MacroChart({ palette: () => PALETTES.nightfall, title: () => 'BTC', candles: () => ({ kind: 'filled', ink: () => ({ body: '#fff', edge: '#fff', wick: '#fff' }) }), paintDrawings: () => [], paintEditing: () => { /* none */ } } as unknown as ChartHost), box = { left: 0, top: 0, right: W, bottom: H, width: W, height: H };
    for (const e of [c.root, c.over]) (e as unknown as { getBoundingClientRect(): object }).getBoundingClientRect = () => box;
    Object.assign(c.over, { setPointerCapture() { /* none to hold */ } });
    // A guest that answers a finger right of today, and nothing else.
    c.guest = { ahead: 365, edge: 0, behind() { /* - */ }, over() { /* - */ }, grab: (x, y, touch) => { const mine = takes.all && touch && c.regionAt(x, y) === 'strip'; if (mine) told.push('grab'); return mine; }, pull: (x, y) => { told.push(`pull ${at(x, y)}`); }, drop: () => { told.push('drop'); }, click: (x, y) => { told.push(`click ${at(x, y)}`); return true; }, cursor: () => '' } satisfies ChartGuest;
    c.days = days; c.strips = [strip('compass'), strip('together')]; change(); c.view.t0 = FROM; c.view.t1 = FROM + 600 * DAY; c.view.p0 = 40; c.view.p1 = 250; c.auto = true;
    const hand: Hand = (type, x, y, { id = 1, mouse = false } = {}) => { const e = new FakeEvent(type); Object.assign(e, { clientX: x, clientY: y, pointerId: id, pointerType: mouse ? 'mouse' : 'touch', button: 0, buttons: type === 'pointerup' ? 0 : 1, altKey: false }); (c.over as unknown as FakeElement).dispatchEvent(e); };
    await run(c, hand, told, takes); c.done();
  } finally { for (const [k, v] of had) if (v === undefined) delete g[k]; else g[k] = v; delete proto.getContext; done(); }
}
const stands = (c: MacroChart): string => [c.view.p0, c.view.p1, c.view.t0, c.view.t1, c.auto, ...c.strips.map((_, i) => c.stripTall(i))].join(' ');
/** The middle of a strip, and a day of the past or to come on the chart. */
const mid = (c: MacroChart, i: number): number => c.stripTop(i) + c.stripTall(i) / 2, on = (c: MacroChart, day: number): number => c.view.xOf(FROM + (day + 0.5) * DAY, c.plotW);

test('up and down in a strip a finger reads it row by row: neither the prices nor the days move, however far it goes', () => chart((c, hand) => {
  for (const auto of [true, false]) for (const way of [-1, 1]) {
    c.auto = auto; const x = on(c, 200), y = mid(c, 1), was = stands(c); hand('pointerdown', x, y); for (let k = 1; k <= 12; k++) hand('pointermove', x + k % 3, y + way * 9 * k);
    assert.equal(stands(c), was); assert.equal(c.pointer?.touch, true, 'the row under it is told of'); hand('pointerup', x, y + way * 108); assert.equal(stands(c), was);
  }
}));

test('along a strip it moves through the days, and what it strays up or down is not taken for the prices', () => chart((c, hand) => {
  c.auto = false; const x = on(c, 250), y = mid(c, 1), { t0, p0, p1 } = c.view; hand('pointerdown', x, y); for (let k = 1; k <= 10; k++) hand('pointermove', x + 9 * k, y - 7 * k); hand('pointerup', x + 90, y - 70);
  assert.ok(c.view.t0 < t0, 'the days moved'); assert.deepEqual([c.view.p0, c.view.p1], [p0, p1]);
  // A mouse that drags a strip does the same; on the prices themselves both hands move them as ever.
  const was = c.view.t0; hand('pointerdown', x, y, { mouse: true }); for (let k = 1; k <= 10; k++) hand('pointermove', x + 4 * k, y - 9 * k, { mouse: true }); hand('pointerup', x + 40, y - 90, { mouse: true }); assert.ok(c.view.t0 < was); assert.deepEqual([c.view.p0, c.view.p1], [p0, p1]);
  hand('pointerdown', x, 200); for (let k = 1; k <= 10; k++) hand('pointermove', x, 200 + 8 * k); hand('pointerup', x, 280); assert.ok(c.view.p1 > p1);
}));

test('right of today a finger leads the guest’s place about, kept inside the strip and right of today however far it strays', () => chart((c, hand, told, takes) => {
  takes.all = true; const x = on(c, N + 80), y = mid(c, 0), was = stands(c), top = c.stripTop(0), foot = top + c.stripTall(0); hand('pointerdown', x, y); assert.deepEqual(told.splice(0), ['grab'], 'nothing is put yet: a second finger may come');
  hand('pointermove', x + 12, y - 6); assert.deepEqual(told.splice(0), [`pull ${Math.round(x + 12)},${Math.round(y - 6)}`]);
  // Far up into the prices and back to a day that is over: the height stays in the strip, the day the first to come.
  hand('pointermove', on(c, 40), 60); const [px, py] = told.splice(0)[0]!.slice(5).split(',').map(Number) as [number, number]; assert.ok(py >= top && py <= foot, `${py}`); assert.equal(px, Math.round(on(c, N)));
  hand('pointermove', W + 40, H); const [qx, qy] = told.splice(0)[0]!.slice(5).split(',').map(Number) as [number, number]; assert.ok(qx < c.plotW && qy <= foot, `${qx},${qy}`);
  hand('pointerup', x, y); assert.deepEqual(told, ['drop'], 'let go where it was led, not pressed anew'); assert.equal(stands(c), was);
}));

test('resting there shows it at once, a tap is a tap, and a second finger takes both for the zoom', async () => chart(async (c, hand, told, takes) => {
  takes.all = true; const x = on(c, N + 80), y = mid(c, 0); hand('pointerdown', x, y); await new Promise(go => setTimeout(go, 280)); assert.deepEqual(told.splice(0), ['grab', `pull ${Math.round(x)},${Math.round(y)}`]); hand('pointerup', x, y); assert.deepEqual(told.splice(0), ['drop']);
  hand('pointerdown', x, y); hand('pointerup', x, y); assert.deepEqual(told.splice(0), ['grab', 'drop', `click ${Math.round(x)},${Math.round(y)}`]);
  hand('pointerdown', x, y); hand('pointerdown', x - 90, y, { id: 2 }); assert.ok(told.includes('drop')); told.length = 0; const span = c.view.t1 - c.view.t0; hand('pointermove', x - 150, y, { id: 2 }); assert.ok(c.view.t1 - c.view.t0 < span, 'zoomed in'); assert.ok(!told.some(w => w.startsWith('pull')));
  hand('pointerup', x - 150, y, { id: 2 }); hand('pointerup', x, y);
}));

test('the edge between two strips is a finger’s from a little beside it over the days there are, and right on it over those to come', () => chart((c, hand, _told, takes) => {
  takes.all = true; const pulled: string[] = []; c.onTall = (id, share) => { pulled.push(`${id} ${share === null ? 'none' : 'to'}`); }; const edge = c.stripTop(1);
  const pull = (x: number, off: number): boolean => { pulled.length = 0; hand('pointerdown', x, edge + off); for (let k = 1; k <= 5; k++) hand('pointermove', x, edge + off - 8 * k); hand('pointerup', x, edge + off - 40); return pulled.length > 0; };
  assert.deepEqual([pull(on(c, 200), 9), pull(on(c, N + 80), 9), pull(on(c, N + 80), 2)], [true, false, true]);
}));

test('beside a strip the price axis has nothing to stretch: a finger there moves nothing', () => chart((c, hand) => {
  const was = stands(c), x = W - 14, y = mid(c, 1); hand('pointerdown', x, y); for (let k = 1; k <= 8; k++) hand('pointermove', x, y + 8 * k); hand('pointerup', x, y + 64); assert.equal(stands(c), was);
  hand('pointerdown', x, 200); for (let k = 1; k <= 8; k++) hand('pointermove', x, 200 + 8 * k); hand('pointerup', x, 264); assert.notEqual(stands(c), was, 'beside the prices it stretches them');
}));
