import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { FlowLink, type LinkScene } from '../src/app/panes/flow-link.ts';
import type { Print } from '../src/app/prints.ts';
import { FLOW_HOVER_MAX, FLOW_MORE_MAX, flowNote, isLiquidationOf, isOrderOf, pickOf, samePick, sideAt, type FlowLit, type FlowPick } from '../src/app/size-history/chart-link.ts';
import type { HistoryModel } from '../src/app/size-history/model.ts';
import type { Liquidation } from '../src/shared/liquidations.ts';

const H = 3_600_000, A = 'binance:BTCUSDT', B = 'okx:BTC-USDT-SWAP';
const part = (side: 1 | -1 | 0, ...values: number[]) => ({ side, values: Float64Array.from(values), sigma: new Float64Array(values.length), flag: new Uint8Array(values.length) });
const rows = [{ kind: 'liq', parts: [part(1, 5, 0), part(-1, 3, 4)] }, { kind: 'oi', parts: [part(0, 1, 1)] }, ...[0, 1, 2, 3, 4, 5].map(band => ({ kind: 'size', band, parts: [part(0, 7, -7)] }))] as unknown as HistoryModel['rows'];
const sides = [0, 1, 2, 3, 4, 5].map(band => ({ buy: [7, band === 5 ? 0 : 1, NaN], sell: [1, band === 5 ? 0 : 8, NaN] })) as unknown as HistoryModel['sides'], model = { rows, sides };
const print = (over: Partial<Print> = {}): Print => ({ id: A, t: 10 * H + 5, price: 50_000, usd: 60_000, side: 'buy', ...over }) as Print;
const pick = (row: number, held = false, side: FlowPick['side'] = null): FlowPick => pickOf(model, row, 0, 10 * H, H, side, [A, B], [B], held)!;

test('a size row\'s bar is its candle\'s orders of its sizes on its markets: the edges, the sides and the markets', () => {
  const p = pick(3);
  assert.deepEqual([p.kind, p.min, p.max], ['orders', 25_000, 100_000]);
  assert.ok(isOrderOf(p, print()) && isOrderOf(p, print({ usd: 25_000 })) && isOrderOf(p, print({ t: 10 * H, id: B })));
  assert.ok(!isOrderOf(p, print({ usd: 100_000 })) && !isOrderOf(p, print({ usd: 24_999 })), 'from its smallest size up to, not including, the next row\'s');
  assert.ok(!isOrderOf(p, print({ t: 11 * H })) && !isOrderOf(p, print({ t: 10 * H - 1 })), 'the candle\'s own: its end is the next one\'s start');
  assert.ok(!isOrderOf(p, print({ id: 'bybit:BTCUSDT' })), 'a market the row does not count lights nothing');
  assert.ok(!isOrderOf(pick(3, false, 'sell'), print()) && isOrderOf(pick(3, false, 'buy'), print()));
  assert.equal(pick(7).max, Infinity); assert.ok(isOrderOf(pick(7), print({ usd: 9e7 })));
  // Every order from the recording's smallest up is in exactly one row.
  for (const usd of [25_000, 99_999.99, 100_000, 499_999, 500_000, 999_999, 1_000_000, 4_999_999, 5_000_000]) assert.equal([2, 3, 4, 5, 6, 7].filter(r => isOrderOf(pick(r), print({ usd }))).length, 1, String(usd));
});

test('the liquidations\' bar is its candle\'s: shorts closed are forced buys (up), longs forced sales (down)', () => {
  const long: Liquidation = { t: 10 * H + 1, id: B, side: 'long', price: 1, usd: 10, reported: 1, kind: 'fill' }, short: Liquidation = { ...long, side: 'short' };
  assert.ok(isLiquidationOf(pick(0), long) && isLiquidationOf(pick(0), short));
  assert.ok(isLiquidationOf(pick(0, false, 'sell'), long) && !isLiquidationOf(pick(0, false, 'sell'), short) && isLiquidationOf(pick(0, false, 'buy'), short));
  assert.ok(!isLiquidationOf(pick(0), { ...long, id: A }), 'its own markets, not the size rows\'');
  assert.ok(!isOrderOf(pick(0), print()) && !isLiquidationOf(pick(3), long));
});

test('a bar with nothing in it is no bar to light: nothing was missed, so nothing is said', () => {
  assert.equal(pickOf(model, 7, 1, 11 * H, H, null, [A], [B], false)!.kind, 'empty'); assert.equal(pickOf(model, 6, 1, 11 * H, H, null, [A], [B], false)!.kind, 'orders');
  assert.equal(pickOf(model, 0, 1, 11 * H, H, 'buy', [A], [B], false)!.kind, 'empty', 'no short was liquidated there, though longs were'); assert.equal(pickOf(model, 0, 1, 11 * H, H, 'sell', [A], [B], false)!.kind, 'liquidations');
  assert.equal(pickOf({ rows, sides: [0, 1, 2, 3, 4, 5].map(() => ({ buy: [0], sell: [4] })) as unknown as HistoryModel['sides'] }, 5, 0, 10 * H, H, 'buy', [A], [B], false)!.kind, 'empty', 'the Buys of a candle that only sold');
  assert.deepEqual([null, 'buy', 'sell'].map(s => pickOf(model, 1, 0, 10 * H, H, s as FlowPick['side'], [A], [B], false)!.kind), ['oi', 'empty', 'empty']); assert.equal(pickOf(model, 1, 2, 12 * H, H, null, [A], [B], false)!.kind, 'empty', 'no reading of open interest');
  assert.equal(pickOf(model, 6, 2, 12 * H, H, null, [A], [B], false)!.kind, 'empty', 'a candle not recorded has no bar'); assert.equal(pickOf(model, 0, 2, 12 * H, H, null, [A], [B], false)!.kind, 'empty');
  assert.equal(flowNote(pickOf(model, 7, 1, 11 * H, H, null, [A], [B], false)!, { shown: 0, of: null, more: false, away: false, hidden: null, state: 'ready' }), '');
});

test('the side pointed at is asked for only where the row draws both', () => {
  assert.equal(sideAt({ rows }, 0, 0, true), 'buy'); assert.equal(sideAt({ rows }, 0, 0, false), 'sell');
  assert.equal(sideAt({ rows }, 0, 1, true), null, 'only longs were liquidated there: either half is that bar');
  assert.equal(sideAt({ rows }, 3, 0, true), null, 'a net bar is of both sides');
});

test('two bars are one only when everything they light is the same', () => {
  assert.ok(samePick(pick(3), pick(3)) && samePick(null, null) && !samePick(pick(3), null) && !samePick(pick(3), pick(4)) && !samePick(pick(3), pick(3, true)) && !samePick(pick(0, false, 'buy'), pick(0)));
  assert.ok(!samePick(pick(3), { ...pick(3), ids: [A] }));
});

/** A map of one pixel to a minute, its bubbles the orders from $100K up, and a clock the test moves. */
function map() {
  const said: (FlowLit & { pick: FlowPick | null })[] = [], at = { now: 1000, redraws: 0, still: false, asks: [] as boolean[], gone: 0, /** The wall clock: every candle here has ended unless a test says otherwise. */ clock: 100 * H, wakes: [] as number[], largest: 0, away: false };
  let answer: { prints: Print[]; whole: boolean; floor: number } | null = null, settle: ((ok: boolean) => void)[] = [];
  const link = new FlowLink({
    read: (_from, _to, _min, whole) => { at.asks.push(whole); return new Promise((resolve, reject) => { settle.push(ok => { if (ok) resolve(answer!); else reject(new Error('no answer')); }); }); },
    coin: () => 'BTC', redraw: () => { at.redraws++; }, again: ms => { if (ms !== undefined) at.wakes.push(ms); }, told: (pick, lit) => { said.push({ ...lit, pick }); }, still: () => at.still, now: () => at.now, clock: () => at.clock,
  });
  let held: Print[] = [print({ t: 10 * H + 1, usd: 200_000 }), print({ t: 10 * H + 2, usd: 150_000, side: 'sell' }), print({ t: 10 * H + 3, usd: 60_000 }), print({ t: 12 * H, usd: 300_000 })];
  const place = (p: { t: number; usd: number }) => ({ x: p.t / 60_000, y: 100, r: Math.sqrt(p.usd) / 50 });
  const rest = () => held.filter(o => o.usd >= 100_000).map(o => ({ ...place(o), print: o }));
  let off: FlowLit['hidden'] = null, drawn = rest(), least = 0, floor = 0, edge: number | null = null;
  const scene = (p: FlowPick | null): LinkScene => ({ pick: p, drawn: q => q.kind === 'orders' ? drawn : [], held: q => q.kind === 'orders' ? held : [], allows: (_, o) => o.usd >= least, rule: () => String(least), place: (_, o, largest) => { at.gone++; at.largest = largest; return at.away && o.usd >= 1e6 ? null : place(o); }, hidden: () => off, floor: () => floor, within: () => edge ?? floor, row: () => { throw new Error('a bar is no row'); }, placed: () => ({ marks: [], of: 0, within: 0 }) });
  return { link, at, said, /** The book holds every order from this size up, its window's answer having been cut there; none is known to be there with Trades off, where the stream alone fills it. */ filled: (usd: number) => { floor = usd; }, bare: () => { floor = Infinity; drawn = []; }, /** The candle reaches out of the window, which holds every order from this size up. */ edge: (usd: number) => { floor = Infinity; edge = usd; }, find: (p: FlowPick | null) => { link.find(scene(p)); }, hide: (why: FlowLit['hidden']) => { off = why; }, from: (usd: number) => { least = usd; }, hold: (prints: Print[]) => { held = prints; drawn = rest(); },
    answers: async (prints: Print[], whole = true, ok = true) => { answer = { prints, whole, floor: whole ? 0 : Math.min(...prints.map(p => p.usd)) }; for (const done of settle) done(ok); settle = []; await new Promise(r => setTimeout(r, 0)); } };
}

test('a bar pointed at lights its own among the marks drawn, and the others step back over a tenth of a second', () => {
  const m = map();
  m.find(null); assert.equal(m.link.back, 0); assert.equal(m.at.redraws, 0, 'at rest the map is not drawn again');
  m.find(pick(4)); // $100K to $500K
  assert.deepEqual(m.link.marks.map(o => o.print!.usd), [200_000, 150_000]);
  assert.equal(m.link.back, 0); m.at.now += 55; assert.ok(m.link.back > 0.5 && m.link.back < 1); m.at.now += 55; assert.equal(m.link.back, 1);
  assert.deepEqual([m.said.at(-1)!.shown, m.said.at(-1)!.of, m.at.asks], [2, null, []], 'nothing is read for a bar whose orders the page holds');
  // To the next bar the others stay back, and the map is not drawn for it.
  m.find(pick(4)); m.at.redraws = 0;
  m.find(pickOf(model, 4, 0, 12 * H, H, null, [A], [B], false)); m.find(pickOf(model, 4, 0, 12 * H, H, null, [A], [B], false));
  assert.deepEqual([m.link.marks.map(o => o.print!.usd), m.link.back, m.at.redraws], [[300_000], 1, 0]);
});

test('a bar whose orders are too small to be drawn at rest lights the largest of those the page holds', () => {
  const m = map(); m.find(pick(3)); // $25K to $100K: the map at rest draws none of them
  assert.deepEqual([m.link.marks.map(o => o.print!.usd), m.at.asks], [[60_000], []]);
  m.hold(Array.from({ length: 200 }, (_, i) => print({ t: 10 * H + i, usd: 30_000 + i }))); m.find(pick(3));
  assert.equal(m.link.marks.length, FLOW_HOVER_MAX); assert.ok(m.link.marks.every(o => o.print!.usd >= 30_200 - FLOW_HOVER_MAX));
});

test('a bar of which the page holds no order is asked for once the pointer rests on it, its largest in one question', async () => {
  const m = map(), bar = pick(6); m.filled(6e6);
  m.find(bar); assert.deepEqual([m.at.asks, m.said.at(-1)!.state], [[], 'reading']);
  m.at.now += 200; m.find(pick(5)); m.at.now += 200; m.find(bar); assert.deepEqual(m.at.asks, [], 'a pointer passing over bars asks for none');
  m.at.now += 310; m.find(bar); m.find(bar); assert.deepEqual(m.at.asks, [false], 'one question, not the whole candle');
  await m.answers([print({ t: 10 * H + 7, usd: 2e6 })], false); m.find(bar);
  assert.deepEqual([m.link.marks.map(o => o.print!.usd), m.said.at(-1)!.shown, m.said.at(-1)!.of], [[2e6], 1, null]);
  m.find(null); m.find(pick(6)); m.at.now += 400; m.find(pick(6)); assert.deepEqual(m.at.asks, [false], 'kept');
  // Clicked, the whole candle is read all the same.
  m.find(pick(6, true)); assert.deepEqual(m.at.asks, [false, true]);
  // A day-long candle is never read for a pointer, only for a click.
  const day = { ...pick(6), from: 0, to: 24 * H }; m.hold([]); m.find(day); m.at.now += 900; m.find(day); assert.deepEqual([m.at.asks.length, m.said.at(-1)!.state], [2, 'part']);
  // A book that holds every order of that size answers alone: there are none.
  const full = map(); full.find(pick(6)); full.at.now += 400; full.find(pick(6)); assert.deepEqual([full.at.asks, full.said.at(-1)!.state, full.said.at(-1)!.more], [[], 'ready', false]);
});

test('where the book\'s answer was cut above a bar\'s size, the few it has are said to be the largest, and a pointer that rests there reads the others', async () => {
  const m = map(), bar = pick(4); m.filled(160_000); m.find(bar);
  assert.deepEqual([m.link.marks.map(o => o.print!.usd), m.said.at(-1)!.more], [[200_000], true], 'the $150K one the stream brought is not all there is of its size');
  m.hold(Array.from({ length: 5 }, (_, i) => print({ t: 10 * H + i, usd: 170_000 + i }))); m.find(bar); assert.equal(flowNote(bar, m.said.at(-1)!), 'The largest 5 are lit on the chart · click to keep');
  m.at.now += 310; m.find(bar); assert.deepEqual(m.at.asks, [false]);
  await m.answers([...Array.from({ length: 5 }, (_, i) => print({ t: 10 * H + i, usd: 170_000 + i })), print({ t: 10 * H + 9, usd: 101_000 })]); m.find(bar);
  assert.deepEqual([m.link.marks.length, flowNote(bar, m.said.at(-1)!)], [6, '6 orders lit on the chart · click to keep'], 'read whole');
  // Enough of its largest are known: none is asked for.
  const many = map(); many.filled(160_000); many.hold(Array.from({ length: 90 }, (_, i) => print({ t: 10 * H + i, usd: 170_000 + i }))); many.find(bar); many.at.now += 400; many.find(bar); assert.deepEqual([many.link.marks.length, many.at.asks], [90, []]);
});

test('a candle that reaches out of what the map was filled for lights its bubbles there, never as the largest of it', async () => {
  const m = map(), day = { ...pick(4), from: 0, to: 24 * H }; m.edge(100_000); m.find(day);
  assert.deepEqual([m.link.marks.map(o => o.print!.usd), flowNote(day, m.said.at(-1)!)], [[200_000, 150_000, 300_000], '3 orders lit on the chart · click to keep']);
  m.edge(250_000); m.find(day); assert.deepEqual(m.link.marks.map(o => o.print!.usd), [300_000]);
  // Clicked, and read from $260K up: those under it are still of the part on the map alone. Read further down than any of them, they are the largest.
  for (const [least, said] of [[260_000, '4 orders lit on the chart'], [140_000, 'The largest 4 are lit on the chart.'], [160_000, '4 orders lit on the chart']] as const) {
    const n = map(), held = { ...pick(4, true), from: 0, to: 24 * H }; n.edge(100_000); n.find(held); await n.answers([print({ t: 10 * H + 9, usd: least })], false); n.find(held);
    assert.deepEqual([n.said.at(-1)!.state, flowNote(held, n.said.at(-1)!)], ['part', said], String(least));
  }
});

test('a frame that moves only the pointer works nothing out, with a bar clicked too', async () => {
  const m = map(), bar = pick(3, true);
  m.find(bar); await m.answers(Array.from({ length: 5000 }, (_, i) => print({ t: 10 * H + 1000 + i, usd: 30_000 + i }))); m.find(bar);
  const marks = m.link.marks; m.at.gone = 0;
  for (let i = 0; i < 50; i++) { m.at.now += 16; m.find(bar); }
  assert.equal(m.at.gone, 0); assert.equal(m.link.marks, marks);
  // Another load of the window that holds as many is another list.
  m.hold([print({ t: 10 * H + 1, usd: 99_000 }), print({ t: 10 * H + 2, usd: 99_001 }), print({ t: 10 * H + 3, usd: 99_002 }), print({ t: 12 * H, usd: 300_000 })]); m.find(bar);
  assert.deepEqual(m.link.marks.slice(0, 3).map(o => o.print!.usd), [99_002, 99_001, 99_000]);
});

test('orders the settings leave out are neither lit nor counted, also those after the reading', async () => {
  const m = map(), bar = pick(3, true); m.find(bar);
  await m.answers([print({ t: 10 * H + 1, usd: 90_000 }), print({ t: 10 * H + 2, usd: 40_000 })]);
  m.hold([print({ t: 10 * H + 1, usd: 90_000 }), print({ t: 10 * H + 5, usd: 45_000 }), print({ t: 10 * H + 6, usd: 95_000 })]);
  m.find(bar); assert.deepEqual([m.link.marks.length, m.said.at(-1)!.of], [4, 4], 'two read, two since');
  m.from(80_000); m.find(bar); assert.deepEqual([m.link.marks.map(o => o.print!.usd), m.said.at(-1)!.of], [[95_000, 90_000], 2]);
});

test('a reading that fails says so, a bar clicked keeps what the page holds, and it is tried again a while later', async () => {
  const m = map(), bar = pick(3, true); m.find(bar); await m.answers([], true, false); m.find(bar);
  assert.deepEqual([m.said.at(-1)!.state, m.said.at(-1)!.shown, m.said.at(-1)!.of], ['failed', 1, null]);
  assert.match(flowNote(bar, m.said.at(-1)!), /could not be read/, 'also with one of its orders lit');
  m.at.now += 14_000; m.find(bar); assert.equal(m.at.asks.length, 1); assert.equal(m.at.wakes.at(-1), 1_000, 'woken when it is time');
  m.at.now += 1_000; m.find(bar); assert.equal(m.at.asks.length, 2); assert.equal(m.said.at(-1)!.state, 'reading');
});

test('a pointer that rests is woken again where its timer comes a hair early, rather than left reading for ever', () => {
  const m = map(), bar = pick(6); m.filled(6e6); m.find(bar); assert.equal(m.at.wakes.at(-1), 300);
  m.at.now += 299.4; m.find(bar); assert.deepEqual([m.at.asks, m.at.wakes.at(-1)], [[], 1]);
  m.at.now += 1; m.find(bar); assert.deepEqual(m.at.asks, [false]);
});

test('a reading that failed wakes no one once its time has passed, and is asked again by a pointer that rests', async () => {
  const m = map(), tried = pick(3, true); m.find(tried); await m.answers([], true, false); m.find(tried); // a bar with one of its orders in the page's book
  m.at.now += 20_000; m.at.wakes.length = 0; const over = pick(3); for (let i = 0; i < 20; i++) { m.at.now += 16; m.find(over); }
  assert.deepEqual([m.at.wakes, m.at.asks.length, m.said.at(-1)!.state], [[], 1, 'ready'], 'one lit is enough for a pointer');
  // A day's candle, which only a click reads: the failure is forgotten, and nothing spins.
  m.hold([]); m.filled(Infinity); const day = { ...pick(6, true), from: 0, to: 24 * H }; m.find(day); await m.answers([], true, false); m.find(day);
  m.at.now += 16_000; m.at.wakes.length = 0; const dayOver = { ...day, held: false }; m.find(dayOver); m.at.now += 16; m.find(dayOver); assert.deepEqual([m.at.wakes, m.said.at(-1)!.state], [[], 'part']);
  const hour = pick(6, true); m.find(hour); await m.answers([], true, false); m.find(hour); m.at.now += 16_000; m.at.wakes.length = 0;
  const rests = pick(6), asked = m.at.asks.length; m.find(rests); m.at.now += 100; m.find(rests); assert.deepEqual(m.at.wakes, [300, 200], 'the rest of the rest, not a millisecond at a time');
  m.at.now += 200; m.find(rests); assert.equal(m.at.asks.length, asked + 1);
});

test('a live candle clicked is read once, also when clicked again before the answer, and a pointer is content with it', async () => {
  const m = map(); m.at.clock = 10.2 * H; m.hold([]); m.find(pick(6, true)); m.find(pick(6)); const bar = pick(6, true); m.find(bar);
  await m.answers([print({ t: 10 * H + 1, usd: 2e6 })]); m.find(bar); assert.deepEqual([m.at.asks, m.said.at(-1)!.of], [[true], 1]);
  m.find(pick(6, false, 'sell')); m.at.now += 400; m.find(pick(6, false, 'sell')); m.find(bar); assert.deepEqual([m.at.asks, m.said.at(-1)!.of], [[true], 1], 'its Sells pointed at in the table: none, and the whole reading stays');
});

test('a candle read while it was under way is read again at another time, or once it has ended', async () => {
  const m = map(); m.at.clock = 10.2 * H; const bar = pick(3, true); m.hold([]);
  m.find(bar); await m.answers([print({ t: 10 * H + 1 })]); m.find(bar); assert.equal(m.said.at(-1)!.of, 1);
  m.hold([print({ t: 10 * H + 9 * 60_000 })]); m.at.clock = 10.5 * H; m.find(bar);
  assert.deepEqual([m.at.asks.length, m.said.at(-1)!.of], [1, 2], 'held, the stream\'s orders are added to it');
  m.find(null); m.find(pick(3, true)); assert.equal(m.at.asks.length, 2, 'clicked again later, the minutes between may hold orders the page let go of');
  await m.answers([print({ t: 10 * H + 1 }), print({ t: 10 * H + 9 * 60_000 }), print({ t: 10.4 * H })]);
  const again = pick(3, true); m.find(again); await m.answers([print({ t: 10 * H + 1 }), print({ t: 10 * H + 9 * 60_000 }), print({ t: 10.4 * H })]); m.find(again); assert.equal(m.said.at(-1)!.of, 3);
  const asked = m.at.asks.length; m.at.clock = 11 * H; m.find(again); assert.equal(m.at.asks.length, asked + 1, 'and once as it ends'); assert.equal(m.link.marks.length, 3, 'what was lit stays meanwhile');
  await m.answers([print({ t: 10 * H + 1 })]); m.find(again); m.find(pick(3, true)); m.find(again); assert.equal(m.at.asks.length, asked + 1, 'then kept for good');
});

test('an order is counted once, and one that comes late with an older stamp is counted too', async () => {
  const m = map(), bar = pick(3, true), read = [print({ t: 10 * H + 100 }), print({ t: 10 * H + 500, usd: 70_000 })]; m.hold([]);
  m.find(bar); await m.answers(read); m.find(bar); assert.equal(m.said.at(-1)!.of, 2);
  m.hold([read[1]!, print({ t: 10 * H + 500, usd: 71_000, id: B }), print({ t: 10 * H + 50, usd: 72_000, id: B })].sort((a, b) => a.t - b.t)); m.find(bar);
  assert.deepEqual([m.said.at(-1)!.of, m.link.marks.length], [4, 4]);
});

test('clicking another bar lights none until it is read: the last one\'s would pass for its own', async () => {
  const m = map(); m.find(pick(4)); m.at.now += 200; const bar = pick(6, true); m.find(bar);
  assert.deepEqual([m.link.marks.length, m.link.back, m.said.at(-1)!.state], [0, 1, 'reading']);
  m.at.now += 5_000; m.find(bar); assert.equal(m.link.back, 1, 'the others wait for it');
  await m.answers([]); m.find(bar); assert.deepEqual([m.link.marks.length, m.link.back], [0, 1], 'nor do the last one\'s come back'); m.at.now += 140; m.find(bar); assert.equal(m.link.marks.length, 0); m.at.now += 120; m.find(bar); assert.equal(m.link.back, 0, 'and come forward where there was none');
});

test('two liquidations of one moment, price and amount are two', () => {
  const m = map(), l = (side: 'long' | 'short', reported: number): Liquidation => ({ t: 10 * H + 1, id: B, side, price: 50_000, usd: 9_000, reported, kind: 'bankruptcy' }) as Liquidation, all = [l('long', 1), l('long', 2), l('short', 1)];
  m.link.find({ pick: pick(0, true), drawn: () => [], held: () => all, allows: () => true, rule: () => '', place: () => ({ x: 1, y: 1, r: 4 }), hidden: () => null, floor: () => 0, within: () => 0, row: () => { throw new Error('a bar is no row'); }, placed: () => ({ marks: [], of: 0, within: 0 }) });
  assert.deepEqual([m.link.marks.length, m.said.at(-1)!.of], [3, 3]);
});

test('a bar\'s marks are sized against its own largest, and those out of view are not called lit', async () => {
  const m = map(), bar = pick(6, true); m.find(bar); m.at.away = true;
  await m.answers([print({ usd: 4e6 }), print({ usd: 1e6, t: 10 * H + 9 })]); m.find(bar); assert.equal(m.at.largest, 4e6); assert.deepEqual([m.link.marks.length, m.said.at(-1)!.away], [0, true]);
});

test('a bar with nothing to light fades nothing, and a passing one does not make the chart blink', () => {
  const m = map();
  m.find(pick(6)); assert.deepEqual([m.link.marks.length, m.link.back, m.said.at(-1)!.shown], [0, 0, 0]);
  m.at.now += 500; m.find(pick(6)); assert.equal(m.link.back, 0);
  m.find(pick(4)); m.at.now += 200; m.find(pick(4)); assert.equal(m.link.back, 1);
  m.find(pick(6)); m.at.now += 60; m.find(pick(6)); assert.equal(m.link.back, 1, 'still back while the pointer passes');
  assert.equal(m.link.marks.length, 2, 'the last bar\'s stay until the others come forward');
  m.at.now += 80; m.find(pick(6)); m.at.now += 200; m.find(pick(6)); assert.deepEqual([m.link.back, m.link.marks.length], [0, 0]);
  m.find(pick(4)); m.at.now += 200; m.find(null); m.at.now += 140; m.find(null); m.at.now += 200; m.find(null); assert.deepEqual([m.link.back, m.link.marks.length], [0, 0], 'and when the pointer leaves');
});

test('with reduced motion the step is at once', () => {
  const m = map(); m.at.still = true;
  m.find(pick(4)); assert.equal(m.link.back, 1); m.find(null); assert.equal(m.link.back, 0);
});

test('a bar clicked is read whole, once, and lights what the map leaves out too, the largest first and counted', async () => {
  const m = map(), bar = pick(3, true);
  m.find(bar); assert.equal(m.said.at(-1)!.state, 'reading'); assert.equal(m.link.marks.length, 1, 'what the page holds already is lit meanwhile');
  const more = Array.from({ length: 150 }, (_, i) => print({ t: 10 * H + 1000 + i, usd: 30_000 + i }));
  await m.answers([...more, print({ t: 10 * H + 3, usd: 60_000 }), print({ t: 10 * H + 9, usd: 400_000 })]);
  m.find(bar); m.find(bar);
  assert.deepEqual(m.at.asks, [true]); assert.equal(m.link.marks.length, FLOW_MORE_MAX); assert.deepEqual([m.said.at(-1)!.shown, m.said.at(-1)!.of, m.said.at(-1)!.state], [FLOW_MORE_MAX, 151, 'ready'], 'the one held already is counted once, another row\'s not at all');
  assert.ok(m.link.marks.every(o => o.print!.usd >= 30_031), 'the largest');
  assert.equal(m.link.at(m.link.marks[0]!.x, 100)?.print?.usd !== undefined, true, 'a mark it adds answers the pointer');
  m.find(null); m.find(bar); assert.equal(m.at.asks.length, 1, 'kept');
});

test('the liquidations\' layer switched off or a setting that leaves them out: nothing is lit, read or faded', () => {
  const m = map(); m.hide('off'); m.find(pick(4, true)); assert.deepEqual([m.link.marks.length, m.link.back, m.at.asks, m.said.at(-1)!.hidden], [0, 0, [], 'off']);
});

test('with Trades off a bar lights its orders all the same, its largest once the pointer rests there: never the few the stream happened to bring', async () => {
  const m = map(), bar = pick(4); m.bare(); m.find(bar);
  assert.deepEqual([m.link.marks.length, m.link.back, m.at.asks, m.said.at(-1)!.hidden, m.said.at(-1)!.state], [0, 0, [], null, 'reading']);
  m.at.now += 200; m.find(pick(3)); m.at.now += 200; m.find(bar); assert.deepEqual(m.at.asks, [], 'a pointer passing over bars asks for none');
  m.at.now += 310; m.find(bar); m.find(bar); assert.deepEqual(m.at.asks, [false]);
  await m.answers(Array.from({ length: 90 }, (_, i) => print({ t: 10 * H + 100 + i, usd: 110_000 + i })), false); m.find(bar);
  assert.deepEqual([m.link.marks.length, m.link.marks[0]!.print!.usd, m.link.marks.at(-1)!.print!.usd], [FLOW_HOVER_MAX, 200_000, 110_032], 'with what the stream brought since');
  m.at.now += 900; m.find(bar); assert.deepEqual(m.at.asks, [false], 'once');
  m.find(null); m.at.now += 140; m.find(null); m.at.now += 200; m.find(null); assert.deepEqual([m.link.marks.length, m.link.back], [0, 0], 'and they go with the pointer');
  // An answer that larger orders filled holds none of the bar's own: those the stream brought of it are not its largest.
  const full = map(), small = pick(3); full.bare(); full.find(small); full.at.now += 310; full.find(small); await full.answers(Array.from({ length: 90 }, (_, i) => print({ t: 10 * H + 100 + i, usd: 110_000 + i })), false); full.find(small);
  assert.deepEqual([full.link.marks.length, flowNote(small, full.said.at(-1)!)], [0, 'None of these are drawn on the chart: click to show them.']);
  // A candle only a click reads says so, whatever the stream brought of it.
  const day = { ...pick(4), from: 0, to: 24 * H }; m.find(day); m.at.now += 900; m.find(day); assert.deepEqual([m.link.marks.length, m.at.asks.length, flowNote(day, m.said.at(-1)!)], [0, 1, 'None of these are drawn on the chart: click to show them.']);
});

test('with Trades off a candle read before it had any lights what the stream brings since; one that could not be read does not', async () => {
  for (const ok of [true, false]) {
    const m = map(), bar = pick(3, true); m.bare(); m.hold([]); m.at.clock = 10 * H + 30 * 60_000; m.find(bar); await m.answers([], true, ok); m.find(bar); assert.equal(m.link.marks.length, 0);
    m.hold([print({ t: 10 * H + 31 * 60_000 })]); m.bare(); m.find(bar); assert.deepEqual([m.link.marks.length, m.said.at(-1)!.of], ok ? [1, 1] : [0, null]);
  }
});

test('the header says what is lit, or why nothing is', () => {
  const lit = (over: Partial<FlowLit> = {}): FlowLit => ({ shown: 0, of: null, more: false, away: false, hidden: null, state: 'ready', ...over });
  assert.match(flowNote(pick(2), lit()), /under \$25K are not recorded one by one/);
  assert.match(flowNote(pick(1), lit()), /Open interest has no marks/);
  assert.match(flowNote(pick(0), lit({ hidden: 'off' })), /^Liquidations is off/); assert.match(flowNote(pick(0), lit({ hidden: 'settings' })), /^The Liquidations settings/);
  assert.equal(flowNote(pick(4), lit({ shown: 1 })), '1 order lit on the chart · click to keep'); assert.equal(flowNote(pick(0), lit({ shown: 3 })), '3 liquidations lit on the chart · click to keep');
  assert.equal(flowNote(pick(4), lit({ shown: FLOW_HOVER_MAX })), 'The largest 60 are lit on the chart · click to keep', 'a bar with more than are lit');
  assert.equal(flowNote(pick(4), lit({ shown: 2 }), false), '2 orders lit on the chart', 'a finger\'s tap is not a click to keep');
  assert.match(flowNote(pick(4), lit({ state: 'part' })), /click to show them/); assert.match(flowNote(pick(4), lit()), /None of these are in view/); assert.match(flowNote(pick(4), lit({ state: 'reading' })), /^Reading/);
  assert.match(flowNote(pick(4, true), lit({ state: 'reading', shown: 2 })), /^Reading/); assert.match(flowNote(pick(4, true), lit({ state: 'failed' })), /could not be read/);
  assert.equal(flowNote(pick(4, true), lit({ shown: 120, of: 148 })), 'The largest 120 of 148 are lit on the chart.'); assert.equal(flowNote(pick(4, true), lit({ shown: 9, of: 9 })), '9 orders lit on the chart');
  assert.equal(flowNote(pick(4, true), lit({ shown: 120, of: 400, state: 'part' })), 'The largest 120 are lit on the chart.');
  assert.equal(flowNote(pick(4, true), lit({ shown: 10, of: 500, away: true })), '10 orders lit on the chart', 'the ten in view, not the ten largest');
  assert.equal(flowNote(pick(4, true), lit({ shown: 1, state: 'part' })), '1 order lit on the chart'); assert.equal(flowNote(pick(4), lit({ state: 'part' }), false), '', 'a tap reads no long candle, and says nothing it does not know');
});

test('the panes are wired to what they are made of: Flow history to the trades, Market orders to the groups\' positions', () => {
  const read = (p: string): string => readFileSync(new URL(`../../../${p}`, import.meta.url), 'utf8'), main = read('src/app/main.ts'), heat = read('src/app/panes/heat-pane.ts');
  // A row of the flow column pointed at goes before a bar of Flow history, held or not: the one lighter is given one pick.
  assert.match(main, /heat\.flowPick = \(\) => column\?\.pick \?\? sizes\.pick;/); assert.match(main, /heat\.paneBar = \(\) => \{ if \(column\?\.pick\) return column\.bar \?\? positions\?\.bar \?\? null; const bar = sizes\.pick, other = positions\?\.bar \?\? null;/);
  assert.match(main, /const row = pick\?\.row \? pick : null; sizes\.said\(row \? null : pick, lit\); if \(row\) column\?\.said\(row, lit\); \};\r?\n  heat\.onRowLit = on => \{ if \(column\) column\.rowLit = on; positions\?\.hush\(on\); \};/); assert.match(heat, /this\.#link\.find\(\{[^]{0,4000}\}\);\r?\n    this\.onRowLit\?\.\(this\.#link\.row\);/);
  assert.match(main, /sizes\.onHold = \(\) => \{ positionsPane\?\.letGo\(\); \};/); assert.match(main, /pane\.onHold = \(\) => \{ sizes\.letGo\(\); \};/);
  assert.match(heat, /#dimOf\(state: AppState\): number \{ return Math\.min\(this\.#back, 1 - \(1 - STEP_BACK\) \* \(this\.#linkFades\(state\) \? this\.#link\.back : 0\)\); \}/); assert.match(heat, /const back = this\.#dim = this\.#dimOf\(state\);/);
  // From liquidations to orders with Trades off, and back, the others stop stepping back, or start: the map is drawn again for it.
  assert.match(heat, /if \(Math\.abs\(this\.#dimOf\(state\) - this\.#dim\) > 0\.001\) this\.invalidate\(\);/);
  // What steps back is for what is lit, not for a bar pointed at that has none, or is still being read.
  const find = heat.indexOf('    this.#link.find({'); assert.ok(find > 0 && heat.indexOf('const lit = this.#link.of ?? bar;\n    if (lit) this.#linkForced = of(lit);') > find); assert.equal(heat.split('this.#linkForced = ').length, 2);
  // A row: its own stretch alone, whatever was read of it, by the recording's clock; and its box keeps what it says as the window moves on.
  assert.match(heat, /until: Math\.min\(until, pick\.to\), r: /); assert.match(heat, /\|\$\{pick\.to\}`, w: pw, h: ph,/); assert.match(heat, /revision: \(\) => `\$\{currentCoin\(\)\.coin\}\|\$\{this\.hub\.printsRevision\}`,\s+now: \(\) => performance\.now\(\), clock: \(\) => this\.hub\.sourceNow\(\),/);
  assert.match(read('src/app/panes/cvd-pane.ts'), /if \(!pick\?\.row \|\| pick\.row\.key !== this\.#pointed\?\.row\?\.key\) this\.#lit = null;/);
  assert.match(read('src/app/panes/cvd-pane.ts'), /if \(!hover\.touch && !isPhone\(\)\) \{ plain = lines; lines = \[\.\.\.lines, \.\.\.lit\.map\(.*\{ text: t\('Point at a row below/, 'a phone\'s column lights none, so its box does not say so');
  // Its stretch is shaded for as long as marks of the column are on the map, and where the map shows more than it: by more than the second between two drawings of the column.
  assert.match(read('src/app/panes/cvd-pane.ts'), /slack = Math\.max\(2_000, 0\.005 \* \(t1 - t0\)\);[^\n]*\n    return at && this\.rowLit && \(at\.start > t0 \+ slack \|\| at\.end < Math\.min\(t1, pageNow\(\)\) - slack\) \? /);
  // A bar's orders are drawn whatever the Trades button says: off, its smallest order, its side.
  const link = heat.slice(heat.indexOf('  #paintLink('), heat.indexOf('  #paintPaneBar('));
  assert.match(heat, /#linkFades\(state: AppState\): boolean \{ return this\.#linkForced \|\| state\.show\.bubbles; \}/); assert.match(link, /if \(!of\(pick\)\) return null;/);
  assert.match(link, /allows: \(_, item\) => shown\(item\.id\) && \(isPrint\(item\) \|\| !liquidationHidden\(item, l\)\),/); assert.doesNotMatch(link, /show\.bubbles|bubbleHidden|s\.minUsd|s\.side/);
});
