// The coins' column on a phone: a stripe as wide as those beside the map, its colour as strong as the coins are many, its two shares upright beside it, and a finger that finds it.
import assert from 'node:assert/strict';
import test from 'node:test';
import { FakeElement, FakeEvent, FakePage } from './fake-dom.mts';
import { DAY, type Days } from '../src/app/macro/candles.ts';
import { MacroChart, type ChartGuest, type ChartHost } from '../src/app/macro/chart.ts';
import { CostMap } from '../src/app/macro/data.ts';
import { PALETTES } from '../src/app/theme.ts';

/** What was painted: a filled box or words, with the ink they had and whether they stand upright. */
interface Mark { x: number; y: number; w: number; h: number; ink: string; alpha: number; text: string; turned: boolean }
/** Something to draw on that writes down what is drawn. Letters are six wide. */
function sheet(marks: Mark[]): object {
  let now = { fillStyle: '' as unknown, globalAlpha: 1, x: 0, y: 0, turned: false }; const kept: (typeof now)[] = [];
  const put = (m: Partial<Mark>): void => { marks.push({ x: 0, y: 0, w: 0, h: 0, ink: String(now.fillStyle), alpha: now.globalAlpha, text: '', turned: now.turned, ...m }); };
  const does: Record<string, unknown> = {
    save: () => { kept.push({ ...now }); }, restore: () => { now = kept.pop() ?? now; }, translate: (x: number, y: number) => { now.x += x; now.y += y; }, rotate: () => { now.turned = true; }, setTransform: () => { now.x = now.y = 0; now.turned = false; },
    fillRect: (x: number, y: number, w: number, h: number) => { put({ x: x + now.x, y: y + now.y, w, h }); }, fillText: (text: string, x: number, y: number) => { put({ x: x + now.x, y: y + now.y, text }); }, measureText: (text: string) => ({ width: text.length * 6 }),
    createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }), createLinearGradient: () => ({ addColorStop() { /* one ink will do */ } }), getTransform: () => ({ a: 1, d: 1, e: 0, f: 0 }),
  };
  return new Proxy({}, { get: (_, k) => k === 'fillStyle' ? now.fillStyle : k === 'globalAlpha' ? now.globalAlpha : does[k as string] ?? (() => undefined), set: (_, k, v: unknown) => { if (k === 'fillStyle') now.fillStyle = v; if (k === 'globalAlpha') now.globalAlpha = v as number; return true; } });
}

/** An outline nobody looks at. */
class Outline { moveTo(): void { /* - */ } lineTo(): void { /* - */ } rect(): void { /* - */ } arc(): void { /* - */ } closePath(): void { /* - */ } addPath(): void { /* - */ } }

const N = 400, FROM = Date.UTC(2020, 0, 1), PER = 20, ROWS = 41, CLOSE = 103;
const days: Days = { from: FROM, n: N, o: new Float64Array(N).fill(CLOSE), h: new Float64Array(N).fill(CLOSE), l: new Float64Array(N).fill(CLOSE), c: new Float64Array(N).fill(CLOSE), v: new Float64Array(N).fill(1) };
/** Coins at every price from $10 to $1,000, twenty steps a decade: as many at each, and nine times as many at step `many`. */
function coins(many: number): CostMap {
  const amount = Float64Array.from([0, 100, 900]), all = new Uint16Array(ROWS).fill(1); all[many] = 2;
  return new CostMap(FROM, 7 * DAY, 1, ROWS, 1, PER, amount, { all, old: new Uint16Array(ROWS) }, Float64Array.of(CLOSE));
}
/** A chart of that size over those coins, on a page that writes down what it draws. */
function chart(w: number, h: number, run: (c: MacroChart, marks: Mark[], pg: FakePage) => void, many = 5): void {
  const pg = new FakePage(), done = pg.install(), proto = FakeElement.prototype as unknown as Record<string, unknown>, had = proto.getContext, marks: Mark[] = [], raf = globalThis.cancelAnimationFrame; let change = (): void => { /* once it is observed */ };
  proto.getContext = () => sheet(marks); globalThis.cancelAnimationFrame = id => { clearTimeout(id); }; const g = globalThis as Record<string, unknown>, sized = g.ResizeObserver, path = g.Path2D; g.Path2D = Outline; g.ResizeObserver = class { constructor(f: () => void) { change = f; } observe(): void { /* told by hand */ } };
  try {
    const host = { palette: () => PALETTES.nightfall, title: () => 'BTC', candles: () => ({ kind: 'filled', ink: () => ({ body: '#fff', edge: '#fff', wick: '#fff' }) }), paintDrawings: () => [], paintEditing: () => { /* none */ } } as unknown as ChartHost, c = new MacroChart(host), box = { left: 0, top: 0, right: w, bottom: h, width: w, height: h };
    for (const e of [c.root, c.over]) (e as unknown as { getBoundingClientRect(): object }).getBoundingClientRect = () => box;
    Object.assign(c.over, { setPointerCapture() { /* none to hold */ } }); c.days = days; c.cost = coins(many); c.ladder = true; change(); c.view.t0 = FROM; c.view.t1 = FROM + 420 * DAY; c.view.p0 = 8; c.view.p1 = 1300; c.auto = false; marks.length = 0;
    run(c, marks, pg); c.done();
  } finally { globalThis.cancelAnimationFrame = raf; if (path === undefined) delete g.Path2D; else g.Path2D = path; if (sized === undefined) delete g.ResizeObserver; else g.ResizeObserver = sized; if (had === undefined) delete proto.getContext; else proto.getContext = had; done(); }
}
/** The stripe's own boxes, from the lowest price up: those a colour of the coins, not the line at the price. */
const steps = (c: MacroChart, marks: readonly Mark[]): Mark[] => marks.filter(m => !m.text && m.x === c.plotW + 1 && m.w === c.ladderW - 1 - (c.guest?.edge ?? 0) && m.ink.startsWith('rgb(')).sort((a, b) => b.y - a.y);
const reddish = (m: Mark): boolean => { const [r, g] = m.ink.match(/\d+/g)!.map(Number) as [number, number]; return r > g; };
const guest = { ahead: 0, edge: 9, behind() { /* nothing */ }, over() { /* nothing */ }, grab: () => false, pull() { /* nothing */ }, drop() { /* nothing */ }, click: () => false, cursor: () => '' } satisfies ChartGuest;

test('it takes the room of a stripe on a phone, that of bars on anything wider, and none without coins', () => {
  for (const w of [320, 360, 412, 559]) chart(w, 700, c => { assert.ok(c.striped && c.narrow); assert.equal(c.ladderW, 16); assert.equal(c.plotW, w - c.axisW - 16); c.guest = guest; assert.equal(c.ladderW, 25, 'a guest\'s own edge stays beside it'); c.ladder = false; assert.equal(c.ladderW, 0); assert.ok(!c.striped); });
  for (const w of [560, 844, 1600]) chart(w, 700, c => { assert.ok(!c.striped && !c.narrow); assert.equal(c.ladderW, Math.min(150, Math.round(w * 0.2))); c.cost = null; assert.equal(c.ladderW, 0); });
});

test('from the lowest price to the highest there is no hole in it, and the price parts profit from loss', () => {
  for (const [low, high, least] of [[8, 1300, 30], [85, 125, 3], [98, 106, 1]] as const) chart(412, 700, (c, marks) => {
    c.view.p0 = low; c.view.p1 = high; c.still(); const at = c.view.yOf(CLOSE, c.plotH), all = steps(c, marks); assert.ok(all.length > least, `${all.length}`);
    // Close up it is filled to its ends, though no price step may have its middle in sight.
    if (least < 30) { assert.ok(all[0]!.y + all[0]!.h >= c.plotH); assert.ok(all.at(-1)!.y <= 0.7); }
    for (let i = 1; i < all.length; i++) { const hole = all[i - 1]!.y - (all[i]!.y + all[i]!.h); assert.ok(hole > -0.01 && hole < 0.7, `${hole} at ${i}`); }
    for (const m of all) if (reddish(m)) assert.ok(m.y + m.h <= at + 0.01, 'a loss lies over the price'); else assert.ok(m.y >= at - 0.01, 'a profit lies under it');
    assert.ok(all.some(reddish) && all.some(m => !reddish(m))); assert.ok(marks.some(m => m.x === c.plotW && Math.abs(m.y - at) <= 1 && m.h === 1.5 && m.ink === PALETTES.nightfall.text), 'and a line stands at the price');
  });
});

test('the more coins last moved at a price, the stronger its colour', () => {
  for (const [many, loss] of [[5, false], [30, true]] as const) chart(412, 700, (c, marks) => {
    c.still(); const want = c.view.yOf(c.cost!.price(many), c.plotH), all = steps(c, marks), most = all.find(m => m.y <= want && m.y + m.h >= want)!, rest = all.filter(m => m !== most && reddish(m) === loss);
    assert.equal(reddish(most), loss); assert.ok(rest.length > 10); for (const m of rest) assert.ok(m.alpha < most.alpha - 0.2, `${m.alpha} and ${most.alpha}`);
  }, many);
});

test('its two shares stand upright beside it; a low chart has room for the larger; bars say theirs across, with the amount in BTC', () => {
  const said = (marks: readonly Mark[]): Mark[] => marks.filter(m => / at a loss$| in profit$/.test(m.text)), side = (m: Mark): string => m.text.replace(/^.*%\s/u, '');
  chart(412, 700, (c, marks) => { c.still(); const two = said(marks); assert.deepEqual(two.map(m => m.turned), [true, true]); assert.deepEqual(two.map(m => side(m)), ['at a loss', 'in profit']); for (const m of two) assert.ok(m.x > c.plotW - 17 && m.x < c.plotW, `${m.x}`); assert.ok(two[0]!.y < two[1]!.y - 80); });
  chart(412, 170, (c, marks) => { c.still(); assert.deepEqual(said(marks).map(side), ['in profit']); }); chart(412, 170, (c, marks) => { c.still(); assert.deepEqual(said(marks).map(side), ['at a loss']); }, 30);
  chart(1200, 700, (c, marks) => { c.still(); assert.deepEqual(said(marks).map(m => m.turned), [false, false]); assert.equal(marks.filter(m => /^[\d.,]+[KM]? BTC$/.test(m.text)).length, 2); });
});

test('a finger finds it from a little beside it, a mouse only on it, and neither takes a strip or the dates for it', () => chart(412, 700, c => {
  const left = c.plotW, axis = 412 - c.axisW; assert.equal(axis - left, 16);
  for (const x of [left - 6, left, axis - 1, axis + 3]) assert.equal(c.regionAt(x, 200, true), 'ladder', `${x}`); assert.equal(c.regionAt(left - 7, 200, true), 'plot'); assert.equal(c.regionAt(axis + 4, 200, true), 'axis');
  assert.deepEqual([left - 1, left, axis - 1, axis].map(x => c.regionAt(x, 200)), ['plot', 'ladder', 'ladder', 'axis']); assert.equal(c.regionAt(left + 4, 699, true), 'foot');
  c.ladder = false; assert.equal(c.regionAt(412 - c.axisW - 3, 200, true), 'plot', 'nothing to find where it is off');
}));

test('a tap on it tells of that price until the next touch, wherever that is; a pull along it is a band of prices', () => chart(412, 700, (c, _marks, pg) => {
  const told: (number | null)[] = [], bands: [number, number, boolean][] = []; c.onPrice = p => { told.push(p); }; c.onBand = (lo, hi, done) => { bands.push([lo, hi, done]); };
  const hand = (type: string, x: number, y: number): void => { const e = new FakeEvent(type); Object.assign(e, { clientX: x, clientY: y, pointerId: 7, pointerType: 'touch', button: 0, buttons: type === 'pointerup' ? 0 : 1, altKey: false }); (c.over as unknown as FakeElement).dispatchEvent(e); }, x = c.plotW + 8;
  // The page hears of a touch before the chart does.
  const next = (): void => { for (const f of [...(pg.listeners.get('pointerdown') ?? [])]) { pg.listeners.get('pointerdown')!.delete(f); f(new FakeEvent('pointerdown')); } };
  hand('pointerdown', x, 200); hand('pointerup', x, 200); hand('pointerleave', x, 200); assert.equal(told.length, 1); assert.ok(Math.abs(told[0]! / c.view.pOf(200, c.plotH) - 1) < 1e-9); assert.equal(c.pointer?.region, 'ladder', 'it stays when the finger is gone');
  next(); assert.equal(told.at(-1), null); assert.equal(c.pointer, null); assert.equal(pg.listeners.get('pointerdown')?.size ?? 0, 0, 'and nothing listens on');
  const n = told.length; hand('pointerdown', x, 200); for (const y of [215, 240, 260]) hand('pointermove', x, y); hand('pointerup', x, 260); hand('pointerleave', x, 260); assert.equal(told.at(-1), null, 'a band says what it holds by itself'); assert.ok(told.length > n);
  const [lo, hi, done] = bands.at(-1)!; assert.ok(done); assert.ok(Math.abs(lo / c.view.pOf(260, c.plotH) - 1) < 0.01 && Math.abs(hi / c.view.pOf(200, c.plotH) - 1) < 0.01);
}));

test('the view that is left takes what was told of a price with it', () => chart(412, 700, c => {
  let price: number | null = null; c.onPrice = p => { price = p; }; const e = new FakeEvent('pointerdown'); Object.assign(e, { clientX: c.plotW + 8, clientY: 300, pointerId: 1, pointerType: 'touch', button: 0, buttons: 1, altKey: false });
  (c.over as unknown as FakeElement).dispatchEvent(e); assert.ok(price !== null); c.letGo(); assert.equal(price, null); assert.equal(c.pointer, null);
}));
