import test from 'node:test';
import assert from 'node:assert/strict';
import { candleMove, entryWords, groupWords, heldWords, inSpan, largestWords, pctOf, positionsSum, railBeats, railOf, selectionPriceMove, spanWords, verdict, whoClosedWords, type PositionsSum, type RangeSpan } from '../src/app/positions/range.ts';
import { setUnits } from '../src/app/units.ts';
import { GroupFlows, type WhoClosedResult } from '../src/app/group-flows.ts';
import { DayPrices } from '../src/app/positions/day-price.ts';
import { placeDots, placePicked, type BlockBar, type PositionsGroup } from '../src/app/positions/model.ts';
import type { PositionsDots } from '../src/app/positions/format.ts';
import { setTimeZone } from '../src/app/format.ts';
import { liveLife, parseLiveOrders, type LiveOrders, type LivePosition } from '../src/app/positions/live-orders.ts';
import { livedDay, parseLives } from '../src/app/positions/lives.ts';
import { Positions, type PositionsEnv } from '../src/app/positions/positions.ts';
import { PositionsPrefs } from '../src/app/positions/settings.ts';
import { PositionsSource } from '../src/app/positions/source.ts';
import type { LivesSource } from '../src/app/positions/lives-source.ts';
import { PositionsRange } from '../src/app/positions/range-card.ts';
import { startReplay, stopReplay } from '../src/app/replay/clock.ts';
import type { CandleRow } from '../src/app/types.ts';
import { FakeEvent, FakePage } from './fake-dom.mts';

const DAY = 86_400_000, HOUR = 3_600_000, D0 = Date.UTC(2026, 11, 5);
/** A day's dots: [hour, price, usd, side, group code, which of the eight groups]. */
function day(n: number, rows: [number, number, number, 1 | -1, number, number?][]): PositionsDots {
  const sorted = [...rows].sort((a, b) => a[0] - b[0]), dayStart = D0 + n * DAY, asOf = dayStart + DAY + 10 * 60_000;
  return { day: new Date(dayStart).toISOString().slice(0, 10), dayStart, anchor: { asOf, createdAt: asOf, fetchedAt: asOf }, n: sorted.length, skipped: 0,
    t: Float64Array.from(sorted, r => dayStart + r[0] * HOUR), price: Float64Array.from(sorted, r => r[1]), usd: Float64Array.from(sorted, r => r[2]), side: Int8Array.from(sorted, r => r[3]), group: Uint8Array.from(sorted, r => r[4]), band: Int8Array.from(sorted, r => r[5] ?? -1), banded: sorted.some(r => r[5] !== undefined) };
}
const bar = (start: number, o: Partial<BlockBar> = {}): BlockBar => ({ start, end: start + 6 * HOUR, day: '', provisional: false, long: { seen: 100, open: 30, usd: 0 }, short: { seen: 50, open: 5, usd: 0 }, unlabelled: 0, anchor: { asOf: start, createdAt: start, fetchedAt: start }, ...o });
const sum = (sets: PositionsDots[], span: Partial<RangeSpan> = {}, o: { group?: PositionsGroup; coins?: boolean; close?: (at: number) => number | null; bars?: BlockBar[]; minUsd?: number } = {}): PositionsSum =>
  positionsSum({ sets, bars: o.bars ?? [], group: o.group ?? 'all', coins: o.coins ?? false, closeOf: o.close ?? (() => 100), minUsd: o.minUsd ?? 0 }, { t0: D0, t1: D0 + DAY, p0: null, p1: null, ...span });

test('a selection counts the dots inside its time and its prices, of the chosen traders, its ends half open', () => {
  const d = day(0, [[1, 100, 10, 1, 1], [2, 110, 20, -1, 2], [6, 100, 40, 1, 3], [12, 90, 80, -1, 4]]);
  assert.deepEqual([sum([d]).long, sum([d]).short], [{ n: 2, value: 50 }, { n: 2, value: 100 }]);
  const box = sum([d], { t0: D0 + HOUR, t1: D0 + 6 * HOUR, p0: 100, p1: 110 });
  assert.deepEqual([box.n, box.long.value, box.held], [1, 10, null], 'the dot at 06:00 is after it, the one at 110 over it');
  assert.equal(sum([d], {}, { group: 'profitable' }).n, 1);
  assert.deepEqual(sum([d], {}, { group: 'profitable' }).losing, { long: 0, short: 20 }, 'both groups, whichever is shown');
  assert.ok(inSpan(d, 0, { t0: D0 + HOUR, t1: D0 + 2 * HOUR, p0: null, p1: null }) && !inSpan(d, 1, { t0: D0 + HOUR, t1: D0 + 2 * HOUR, p0: null, p1: null }));
});

test('one unit for the whole selection: coins at each day\'s own price, dollars where one day has none', () => {
  const sets = [day(0, [[1, 100, 1_000, 1, 1]]), day(1, [[1, 100, 1_000, -1, 1]])], span = { t1: D0 + 2 * DAY };
  const coins = sum(sets, span, { coins: true, close: at => at < D0 + 1.5 * DAY ? 100 : 50 });
  assert.deepEqual([coins.unit, coins.long.value, coins.short.value], ['coin', 10, 20]);
  const mixed = sum(sets, span, { coins: true, close: at => at < D0 + 1.5 * DAY ? 100 : null });
  assert.deepEqual([mixed.unit, mixed.long.value, mixed.short.value, mixed.entries!.long!.ahead], ['usd', 1_000, 1_000, null]);
});

test('the verdict names who leads by number and by value, under the page\'s one balance rule, and says when they disagree', () => {
  const of = (l: number[], s: number[]) => verdict(sum([day(0, [...l.map((v, i): [number, number, number, 1 | -1, number] => [i / 10, 100, v, 1, 1]), ...s.map((v, i): [number, number, number, 1 | -1, number] => [i / 10, 100, v, -1, 1])])]));
  assert.deepEqual(of([1, 1, 1], [1]), { text: 'Longs lead: 3.00× as many, 3.00× the value.', side: 1 });
  assert.deepEqual(of([1, 1, 1], [9]), { text: 'More longs (3.00×), but shorts hold more value (3.00×).', side: -1 });
  assert.deepEqual(of([1, 1, 1], [3]), { text: 'More longs (3.00×). By value, about even.', side: 0 });
  assert.deepEqual(of([1, 1], [4, 4]), { text: 'About as many longs as shorts, but shorts hold more value (4.00×).', side: -1 });
  assert.deepEqual(of([1], [1]), { text: 'Longs and shorts are about even.', side: 0 });
  assert.deepEqual(of([1, 2], []), { text: 'Only longs: 2 positions.', side: 1 });
  assert.equal(of([], [5]).text, 'One short.');
});

test('the largest are the fewest that hold half the value; the rail draws them at their true widths and never cuts one at the half', () => {
  const rows = [70, 10, 10, 5, 5].map((v, i): [number, number, number, 1 | -1, number] => [i, 100, v, i ? -1 : 1, 1]), one = sum([day(0, rows)]);
  assert.deepEqual([one.largest!.positions.length, one.largest!.share], [1, 0.7]);
  assert.equal(largestWords(one), 'The largest of 5 positions holds 70% of the value.');
  assert.deepEqual(railOf(one), { pieces: [{ at: one.largest!.positions[0], share: 0.7 }], more: null, rest: 1 - 0.7 });
  const many = sum([day(0, Array.from({ length: 100 }, (_, i): [number, number, number, 1 | -1, number] => [i / 10, 100, 10, 1, 1]))]), rail = railOf(many)!;
  assert.equal(many.largest!.positions.length, 50);
  assert.equal(rail.pieces.length, 0, 'a hundredth of 380 px is under the 5 px a piece must have');
  assert.equal(rail.more!.n, 50);
  assert.equal(sum([day(0, rows.slice(0, 3))]).largest, null);
  const wide = railOf(many, 3_800)!;
  assert.deepEqual([wide.pieces.length, wide.more!.n], [15, 35]);
  assert.ok(Math.abs(wide.pieces.reduce((s, p) => s + p.share, 0) + wide.more!.share + wide.rest - 1) < 1e-9);
});

test('the rail\'s beats rise from 0, the largest with the longest, and all begin within the time they have', () => {
  const beats = railBeats([0.2, 0.1, 0.05, ...Array.from({ length: 12 }, () => 0.02)], true);
  assert.equal(beats[0], 0);
  assert.ok(beats.every((b, i) => !i || b > beats[i - 1]!) && beats[beats.length - 1]! < 1_200);
  assert.ok(beats[1]! - beats[0]! > beats[5]! - beats[4]!);
});

test('the average entry is weighted by value, with the share of the value on the good side of each position\'s own day\'s close', () => {
  const s = sum([day(0, [[1, 90, 300, 1, 1], [2, 120, 100, 1, 1], [3, 130, 100, -1, 2]])]);
  assert.deepEqual(s.entries!.long, { average: 97.5, ahead: 0.75 });
  assert.deepEqual(s.entries!.short, { average: 130, ahead: 1 });
  assert.deepEqual(entryWords(s, 1), { average: 'Longs\' average entry 98', share: '75% of the value below the day\'s close' });
  assert.equal(entryWords(sum([day(0, [[1, 90, 1, 1, 1]])]), -1), null);
  assert.equal(s.entries!.close, 100);
  assert.equal(sum([day(0, [[1, 90, 1, 1, 1]]), day(1, [[1, 90, 1, 1, 1]])], { t1: D0 + 2 * DAY }).entries!.close, null, 'two days have two closes');
  const total = s.entries!.rows.reduce((x, r) => x + r.long + r.short, 0);
  assert.equal(total, 500);
});

test('held is said for whole blocks at every price alone, today\'s unfinished one among them', () => {
  const bars = [bar(D0), bar(D0 + 6 * HOUR), bar(D0 + 12 * HOUR, { provisional: true, anchor: { asOf: D0 + 13 * HOUR, createdAt: 0, fetchedAt: 0 } })];
  const two = sum([], { t1: D0 + 12 * HOUR }, { bars });
  assert.deepEqual(two.held!.long, { open: 60, seen: 200, known: true });
  assert.equal(heldWords(two.held!.long, 1), 'Longs: 60 of 200 (30%)');
  assert.equal(sum([], { t0: D0 + HOUR, t1: D0 + 12 * HOUR }, { bars }).held, null);
  assert.equal(sum([], { t1: D0 + 12 * HOUR, p0: 1, p1: 2 }, { bars }).held, null);
  assert.equal(sum([], { t1: D0 + 12 * HOUR }, { bars, minUsd: 100_000 }).held, null, 'nor with a smallest size set: the blocks count every size');
  assert.equal(sum([], { t0: D0 + 12 * HOUR, t1: D0 + 18 * HOUR }, { bars }).today, D0 + 13 * HOUR);
  const late = sum([], { t1: D0 + 6 * HOUR }, { bars: [bar(D0, { long: { seen: 100, open: 30, usd: 0, late: 10 } })] });
  assert.equal(heldWords(late.held!.long, 1), 'Longs: 30 of 100', 'no share where a fifth were first seen too late');
});

test('the words of the groups, the time and a small share', () => {
  assert.deepEqual([groupWords('+PnL', { long: 1, short: 3 }), groupWords('−PnL', { long: 1, short: 1 }), groupWords('+PnL', { long: 0, short: 0 }), groupWords('+PnL', { long: 2, short: 0 })], ['+PnL · shorts lead 3.00×', '−PnL · about even', '+PnL · none here', '+PnL · only longs']);
  assert.match(spanWords(sum([day(0, [[1, 100, 1, 1, 1]])])), /^First seen .* · still open at the day's end$/);
  assert.deepEqual([pctOf(0.004), pctOf(0), pctOf(0.514)], ['<1%', '0%', '51%']);
});

test('only the dots asked for are placed: a day\'s dots and a dot\'s place in them', () => {
  const sets = [day(0, [[1, 100, 10, 1, 1], [2, 100, 20, -1, 2]]), day(1, [[1, 100, 30, 1, 1]])];
  const placed = placeDots(sets, { t0: D0, t1: D0 + 2 * DAY, p0: 90, p1: 110, pw: 200, ph: 100 }, { margin: 0, group: 'all', only: (d, i) => d === sets[0] && i === 1 });
  assert.deepEqual([placed.n, placed.side[0]], [1, -1]);
});

test('a snapshot\'s price is read once, along its candle, and tried again a minute after a failure', async () => {
  let now = D0 + DAY, reads = 0, fails = true, told = 0;
  let market = 'BTC';
  const at = D0 + 10 * 60_000, prices = new DayPrices(() => market, async (_market, from) => { reads++; if (fails) throw new Error('no'); return [[from, 100, 110, 90, 130, 1, 1]]; }, () => { told++; }, () => now);
  assert.equal(prices.at(at), null);
  await new Promise(r => setTimeout(r, 0));
  assert.equal(prices.at(at), null); assert.equal(reads, 1);
  now += 61_000; fails = false;
  assert.equal(prices.at(at), null);
  await new Promise(r => setTimeout(r, 0));
  assert.deepEqual([prices.at(at), reads, told], [105, 2, 2], 'told when a read settles, also one that failed');
  market = 'ETH';
  assert.equal(prices.at(at), null, 'another coin\'s is another price');
});


test('half a year of snapshots is read in three goes of hours and told of once; a candle under way ends now', async () => {
  const reads: [number, number][] = [];
  let told = 0;
  const now = D0 + 30 * 60_000, prices = new DayPrices(() => 'BTC', async (_m, from, to) => {
    reads.push([from, to]);
    const out: number[][] = [];
    for (let t = from; t < to; t += HOUR) out.push([t, 100, 0, 0, 160, 1, 1]);
    return out;
  }, () => { told++; }, () => now);
  const moments = Array.from({ length: 184 }, (_, k) => D0 - k * DAY + 15 * 60_000);
  assert.ok(moments.every(at => prices.at(at) === null) && prices.busy);
  await new Promise(r => setTimeout(r, 0));
  assert.deepEqual([reads.length, told, prices.busy], [3, 1, false]);
  assert.deepEqual([prices.at(moments[0]!), prices.at(moments[183]!)], [130, 115], 'half of the half hour gone, a quarter of a whole hour');
});

test('many positions are summed up as a plain sort would', () => {
  let seed = 7;
  const next = (): number => { seed = Math.imul(seed, 1103515245) + 12345 >>> 0; return (seed >>> 8) / 2 ** 24; };
  const rows = Array.from({ length: 4_000 }, (): [number, number, number, 1 | -1, number] => [next() * 24, Math.round(90_000 + next() * 20_000), next() < 0.1 ? 500 : Math.round(Math.exp(next() * 12)), next() < 0.5 ? 1 : -1, 1]);
  const d = day(0, rows), s = sum([d]), all = Array.from({ length: d.n }, (_, i) => ({ i, value: d.usd[i]!, price: d.price[i]! })), total = all.reduce((a, x) => a + x.value, 0);
  const want: number[] = [];
  let run = 0;
  for (const x of [...all].sort((a, b) => b.value - a.value || a.i - b.i)) { want.push(x.i); run += x.value; if (run >= total / 2) break; }
  assert.deepEqual(s.largest!.positions.map(p => p.i), want);
  const byPrice = [...all].sort((a, b) => a.price - b.price), at = (share: number): number => { let r = 0; for (const x of byPrice) { r += x.value; if (r >= total * share) return x.price; } return 0; };
  const lo = at(0.02), hi = at(0.98), pad = Math.max((hi - lo) * 0.04, (lo + hi) / 2 * 0.0003), drawn = s.entries!.rows;
  assert.ok(Math.abs(drawn[0]!.lo - (lo - pad)) < 1e-6 && Math.abs(drawn[6]!.hi - (hi + pad)) < 1e-6);
});

test('the largest lit are placed one by one, as the map places them', () => {
  const d = day(0, [[1, 100, 10, 1, 1], [2, 105, 20, -1, 2]]), m = { t0: D0, t1: D0 + DAY, p0: 90, p1: 110, pw: 240, ph: 100 };
  const one = placePicked([{ dots: d, i: 1 }], m, 0), all = placeDots([d], m, { margin: 0, group: 'all', only: (_d, i) => i === 1 });
  assert.deepEqual([one.n, one.x[0], one.y[0], one.r[0], one.side[0]], [1, all.x[0], all.y[0], all.r[0], all.side[0]]);
});

test('circles named one by one lie over one another as on the map: those closed since behind, faint, the small over the large', () => {
  const d: PositionsDots = { ...day(0, [[1, 100, 2_000_000, 1, 1], [2, 105, 20_000, -1, 2], [3, 101, 1_000_000, 1, 1], [4, 102, 5_000_000, 1, 1]]), gone: Uint8Array.of(0, 0, 1, 1) }, m = { t0: D0, t1: D0 + DAY, p0: 90, p1: 110, pw: 240, ph: 100 };
  const named = placePicked([0, 1, 2, 3].map(i => ({ dots: d, i })), m, 0), map = placeDots([d], m, { margin: 0, group: 'all' });
  assert.deepEqual([[...named.gone], [...named.x], [...named.r]], [[...map.gone], [...map.x], [...map.r]]);
  assert.deepEqual([...named.gone], [1, 1, 0, 0]);
});

test('whoClosedWords formats drops and rises, bold from 2x, omits usual when unknown, and gives the covered span', () => {
  const mk = (over: Partial<WhoClosedResult> = {}): WhoClosedResult => ({
    side: 'long', move: -0.015, total: 78_000_000, totalCoin: 780, from: D0, to: D0 + 4 * HOUR,
    top: [
      { key: 'pnl8', closed: 35_000_000, closedCoin: 350, pace: 8_750_000, usualPace: 2_083_333, times: 4.2 },
      { key: 'pnl9', closed: 17_500_000, closedCoin: 175, pace: 4_375_000, usualPace: 3_000_000, times: 1.46 },
      { key: 'pnl12', closed: 10_000_000, closedCoin: 100, pace: 2_500_000, usualPace: null, times: null },
    ],
    bands: [],
    ...over,
  });
  const drop = whoClosedWords(mk(), false);
  assert.equal(drop.heading, 'Who closed during this drop');
  assert.equal(drop.tag, '');
  assert.equal(whoClosedWords(mk(), false, true).tag, 'All prices', 'a box says its closes are every price\'s');
  assert.equal(drop.total, '$78M of longs closed, by choice or by force');
  assert.equal(drop.tone, 'sell');
  assert.ok(drop.span.length > 0, 'always states the covered span even when matching the selection');
  assert.deepEqual(drop.rows.map(r => [r.share, r.size, r.usual, r.bold]), [
    [35 / 78, '$35M', '4.2× usual', true],
    [17.5 / 78, '$17.5M', '1.5× usual', false],
    [10 / 78, '$10M', '', false],
  ]);

  const rise = whoClosedWords(mk({ side: 'short', move: 0.012, from: D0 - 15 * 60_000 }), false);
  assert.equal(rise.heading, 'Who closed during this rise');
  assert.equal(rise.total, '$78M of shorts closed, by choice or by force');
  assert.equal(rise.tone, 'buy');
  assert.ok(rise.span.length > 0);

  setUnits('coin');
  try {
    const inCoin = whoClosedWords(mk(), true);
    assert.equal(inCoin.total, '780 BTC of longs closed, by choice or by force');
    assert.equal(inCoin.rows[0]!.size, '350 BTC');
  } finally { setUnits('usd'); }
});

test('candleMove and selectionPriceMove read open-to-close return synchronously and return null when unreadable', () => {
  // Candles an eighth of an hour long (a selection under eight of them is left to the Range's own price): 100,000 to 100,150 over two hours, then to 100,600 by three.
  const TF = HOUR / 8, at = (k: number): number => k <= 16 ? 100_000 + 150 * k / 16 : 100_150 + 450 * (k - 16) / 8;
  const candles: CandleRow[] = Array.from({ length: 24 }, (_, k) => [D0 + k * TF, at(k), at(k + 1) + 5, at(k) - 5, at(k + 1), 10]);
  const after = D0 + 5 * HOUR;
  // Calm 2h selection: 100,000 -> 100,150 = 0.15% (< 0.3%).
  const calm = candleMove(D0, D0 + 2 * HOUR, candles, TF, after);
  assert.ok(calm !== null && Math.abs(calm - 0.0015) < 1e-9);
  // Larger 3h selection: 100,000 -> 100,600 = 0.60% (>= 0.3%).
  const big = candleMove(D0, D0 + 3 * HOUR, candles, TF, after);
  assert.ok(big !== null && Math.abs(big - 0.006) < 1e-9);
  // Resolved Range price takes precedence when present.
  assert.ok(Math.abs(selectionPriceMove({ t0: D0, t1: D0 + 2 * HOUR }, { open: 100_000, close: 99_500 }, [], TF, after)! - 0.005) < 1e-9);
  // Unreadable: empty candles, a selection of few candles, or ends outside held candles.
  assert.equal(candleMove(D0, D0 + 2 * HOUR, [], TF, after), null);
  assert.equal(candleMove(D0, D0 + 30 * 60_000, candles, TF, after), null);
  assert.equal(candleMove(D0 - HOUR, D0 + 2 * HOUR, candles, TF, after), null);
  assert.equal(candleMove(D0, D0 + 4 * HOUR, candles, TF, after), null);
  // Live open candle at the selection's end uses its live close.
  const liveMove = candleMove(D0, D0 + 3 * HOUR, candles, TF, D0 + 3 * HOUR - 2 * 60_000);
  assert.ok(liveMove !== null && Math.abs(liveMove - 0.006) < 1e-9);
});

test('PositionsRange skips who-closed asks and loading placeholder when candle move < 0.3%, > 14 days, or in replay', () => {
  const LEVELS = 'https://levels.liquiditymapper.com/v1/btc/liquidations.json';
  const page = new FakePage();
  const uninstall = page.install();
  try {
    let replay = false, move: number | null = 0.001;
    const asked: string[] = [];
    const pendingFetch = (url: string): Promise<{ status: number; body: unknown }> => {
      asked.push(url);
      return new Promise(() => {}); // stays loading to verify loading placeholder behaviour
    };
    const mkCard = (): { card: PositionsRange; flows: GroupFlows } => {
      const flows = new GroupFlows(pendingFetch, () => 'v1.member.sig', () => LEVELS);
      const positions = new Positions(
        { tiers: () => true, service: () => true, phone: () => false, ent: () => 10, coin: () => 'BTC', replay: () => replay },
        new PositionsPrefs({ getItem: () => JSON.stringify({ v: 1, on: true, group: 'profitable', table: true, groupsSplit: 'pnl' }), setItem: () => {} }),
        new PositionsSource({ pass: () => null, urls: () => null }),
      );
      const prices = new DayPrices(() => '', async () => [], () => {});
      return { card: new PositionsRange(positions, prices, flows, () => move), flows };
    };
    const end = Math.floor(Date.now() / HOUR) * HOUR - 2 * HOUR;
    const sel = { t0: end - 4 * HOUR, t1: end, p0: null, p1: null, live: false, draft: false };

    // Known move < 0.3%: asks nothing and renders no loading placeholder.
    const a = mkCard();
    a.card.lines(sel);
    assert.equal(asked.length, 0);
    assert.equal(a.card.root.querySelector('.pr-wc-loading'), null);

    // Known move >= 0.3%: asks day files + rollup and shows loading placeholder.
    move = 0.005;
    const b = mkCard();
    b.card.lines(sel);
    assert.ok(asked.length > 0);
    assert.ok(b.card.root.querySelector('.pr-wc-loading') !== null);

    // Unreadable move (null): falls back to asking and showing loading placeholder.
    asked.length = 0; move = null;
    const c = mkCard();
    c.card.lines(sel);
    assert.ok(asked.length > 0);
    assert.ok(c.card.root.querySelector('.pr-wc-loading') !== null);

    // Selection > 14 days: asks nothing and renders no section even with a big move.
    asked.length = 0; move = 0.02;
    const d = mkCard();
    d.card.lines({ ...sel, t0: end - 15 * DAY, t1: end });
    assert.equal(asked.length, 0);
    assert.equal(d.card.root.querySelector('.pr-wc'), null);

    // Replay (env.replay or replay clock): absent and asks nothing.
    asked.length = 0; replay = true; move = 0.02;
    const e = mkCard();
    assert.deepEqual(e.card.lines(sel), []);
    assert.equal(asked.length, 0);
    assert.equal(e.card.root.querySelector('.pr-wc'), null);

    replay = false; asked.length = 0;
    startReplay(end);
    try {
      const f = mkCard();
      f.card.lines(sel);
      assert.equal(asked.length, 0);
      assert.equal(f.card.root.querySelector('.pr-wc'), null);
    } finally { stopReplay(); }
  } finally { uninstall(); }
});

test('the largest are lit where their circles stand once the day\'s lives come in, and the panel is not made again by another day\'s', () => {
  const page = new FakePage(), uninstall = page.install();
  try {
    // One long of most of the value: first seen at 90,000, its average entry 91,500 at the day's count.
    const small = Array.from({ length: 11 }, (_, k): [number, number, number, 1 | -1, number] => [8 + k, 91_000, 100_000, k % 2 ? 1 : -1, 1]);
    const set = day(0, [[7, 91_500, 5_000_000, 1, 1], ...small]), counted = { ...set, place: Float32Array.from(set.price, (price, i) => i ? price : 90_000) };
    for (const prices of [{ p0: null, p1: null }, { p0: 89_500, p1: 92_000 }]) {
      const source = { version: 1, index: null, today: null, load: () => 'ready', days: () => [{ totals: { day: set.day, blocks: [] }, dots: set }], listen: () => () => {}, want: () => {} };
      const lives = { version: 1, held: null, of: (): unknown => null, want: () => {}, listen: () => () => {} };
      const positions = new Positions({ tiers: () => true, service: () => true, phone: () => false, ent: () => 10, coin: () => 'BTC', replay: () => false },
        new PositionsPrefs({ getItem: () => JSON.stringify({ v: 1, on: true, group: 'profitable', table: true, groupsSplit: 'pnl' }), setItem: () => {} }), source as unknown as PositionsSource, lives as unknown as LivesSource);
      Object.defineProperty(positions, 'drawn', { get: () => true }); Object.defineProperty(positions, 'banded', { get: () => false }); positions.days = () => [];
      let at: number | null = null, when: number | null = null;
      positions.setPick = next => { at = next?.one?.price ?? null; when = next?.one?.t ?? null; };
      const card = new PositionsRange(positions, new DayPrices(() => '', async () => [], () => {})), sel = { t0: D0, t1: D0 + DAY, ...prices, live: false, draft: false };
      const rail = (): HTMLElement => card.root.querySelector('.pr-rail')!, lit = (): number | null => { rail().children[0]!.dispatchEvent(new FakeEvent('pointerover', { bubbles: true }) as unknown as Event); return at; };
      card.lines(sel);
      assert.equal(lit(), 91_500);
      lives.of = () => ({ drawn: counted, counted }); lives.version++;
      card.lines(sel);
      assert.equal(lit(), 90_000, prices.p0 === null ? 'at every price' : 'a box');
      // One that never added stays at its price, and moves to the minute it opened in.
      const opened = { ...counted, t: Float64Array.from(counted.t, (t, i) => i ? t : t - 13 * 60_000) };
      lives.of = () => ({ drawn: opened, counted: opened }); lives.version++;
      card.lines(sel);
      lit();
      assert.equal(when, opened.t[0], 'lit at the minute its circle stands at now');
      const held = rail();
      lives.version++;
      card.lines(sel);
      assert.equal(rail(), held, 'another day\'s lives: nothing under the pointer is made again');
    }
  } finally { uninstall(); }
});

test('today\'s figures count the positions read from the trades since its count, at their average entry now, and say how many (Karl, 2026-12-20)', () => {
  const counted = day(0, [[10, 100, 1_000, 1, 1], [11, 102, 1_000, -1, 1]]), at = D0 + 13 * HOUR;
  const today = bar(D0 + 12 * HOUR, { provisional: true, anchor: { asOf: at, createdAt: at, fetchedAt: at } });
  const entries = [125, 135, 140], coins = [4, 5, 6];
  const fresh: PositionsDots = { ...day(0, [[14, 120, 500, 1, 1], [15, 130, 675, -1, 1], [16, 140, 840, 1, 1]]), live: true, newer: Uint8Array.of(1, 1, 0),
    life: i => ({ t: 0, first: 0, entry: entries[i]!, side: 1, coins0: coins[i]!, coins: coins[i]!, most: coins[i]!, steps: [], end: null, exact: true, asOf: at }) };
  const of = (span: Partial<RangeSpan>, bars: BlockBar[], unit = false): PositionsSum =>
    positionsSum({ sets: [counted], bars, group: 'all', coins: unit, closeOf: () => 100, minUsd: 0, newer: { dots: fresh, floor: 25_000 } }, { t0: D0, t1: D0 + DAY, p0: null, p1: null, ...span });
  const s = of({}, [today]);
  assert.deepEqual([s.n, s.long, s.short, s.newer], [4, { n: 2, value: 1_500 }, { n: 2, value: 1_675 }, { n: 2, floor: 25_000 }], 'the third is not newer: a count has it or it closed');
  assert.ok(Math.abs(s.entries!.long!.average - (100 * 1_000 + 125 * 500) / 1_500) < 0.01, 'at the entry now, not where its circle stands');
  assert.deepEqual([of({}, [today], true).long.value, of({}, [today], true).unit], [10 + 4, 'coin'], 'in coins: what the trades say it holds');
  assert.deepEqual([of({ p0: 115, p1: 125 }, [today]).n, of({ p0: 115, p1: 125 }, [today]).newer], [1, { n: 1, floor: 25_000 }], 'a box picks a circle by where it stands');
  const past = of({}, []);
  assert.deepEqual([past.n, past.newer], [2, null], 'a day whose count is its end: nothing since it');
});

test('Range does not double-count a position when the check arrives before the updated trade file, including openings counted after nominal asOf', () => {
  const MIN = 60_000, asOf = D0 + 12 * HOUR, createdAt = D0 + 12 * HOUR + 5 * MIN;
  const rawPos = ['id', 't', 'price', 'long', 'band', 'coins0', 'coins', 'most', 'entry', 'steps', 'until', 'end', 'endPrice', 'life'];
  const mkLive = (at: number, rows: unknown[][]): LivePosition[] => parseLiveOrders({ v: 1, coin: 'BTC', at, since: D0, floor: 25_000, holes: [], order: ['t', 'side', 'usd', 'price', 'did', 'long', 'band', 'position'], orders: [], position: rawPos, positions: rows })!.positions;
  const dot = (min: number, price: number, usd: number, anchor: { asOf: number; createdAt: number; fetchedAt: number }): PositionsDots => ({
    day: '2026-12-05', dayStart: D0, anchor, n: 1, skipped: 0, banded: true,
    t: Float64Array.of(D0 + min * MIN), price: Float64Array.of(price), usd: Float64Array.of(usd), side: Int8Array.of(1), group: Uint8Array.of(1), band: Int8Array.of(2),
  });
  const mkTotals = (anchor: { asOf: number; createdAt: number; fetchedAt: number }) => ({
    day: '2026-12-05', dayStart: D0, anchor,
    blocks: [{ start: D0 + 6 * HOUR, long: { all: { open: 1, usd: 100_000, seen: 1, unlabelled: 0 }, profitable: { open: 1, usd: 100_000, seen: 1, unlabelled: 0 }, losing: { open: 0, usd: 0, seen: 0, unlabelled: 0 }, bands: null, sizes: null, sizeUnknown: 0 }, short: { all: { open: 0, usd: 0, seen: 0, unlabelled: 0 }, profitable: { open: 0, usd: 0, seen: 0, unlabelled: 0 }, losing: { open: 0, usd: 0, seen: 0, unlabelled: 0 }, bands: null, sizes: null, sizeUnknown: 0 } }],
  });
  // Count-first arrival order: 11:55 long in 12:00 check arrives while live file at 12:01 still has life: 0.
  const anchor1 = { asOf, createdAt: asOf, fetchedAt: asOf };
  const check1 = dot(11 * 60 + 55, 100_000, 100_000, anchor1);
  const lived1 = livedDay(check1, parseLives({ v: 1, coin: 'BTC', day: '2026-12-05', asOf, floor: 10_000, group: ['other', 'profitable', 'losing', 'unlabelled'], row: ['id', 'openTimeMin', 'entryPrice', 'long', 'group', 'band', 'coins0', 'coins', 'most', 'entry', 'steps', 'lastMin', 'goneMin', 'endPrice'], rows: [[7, D0 / MIN + 11 * 60 + 55, 100_000, 1, 1, 2, 1, 1, 1, 100_000, [], D0 / MIN + 12 * 60, null, null]] })!, null);
  const orders = { version: 1, at: asOf + MIN, positions: mkLive(asOf + MIN, [[1, asOf - 5 * MIN, 100_000, 1, 2, 1, 1, 1, 100_000, [], 0, null, null, 0]]), listen: () => () => {}, want: () => {}, labelOf: () => null, positionOf: () => null, knownTo: (p: LivePosition) => p.at, lifeOf: (p: LivePosition) => liveLife(p, p.at), floor: 25_000 };
  const source = { version: 1, index: null, today: { totals: mkTotals(anchor1), dots: check1 }, load: () => 'ready', days: () => [], listen: () => () => {}, want: () => {} };
  const lives = { version: 1, held: null, of: (d: PositionsDots) => d === check1 ? lived1 : null, want: () => {}, listen: () => () => {}, waits: () => false };
  const positions = new Positions({ tiers: () => true, service: () => true, phone: () => false, ent: () => 10, coin: () => 'BTC', replay: () => false } as PositionsEnv, new PositionsPrefs({ getItem: () => null, setItem: () => {} } as unknown as Storage), source as unknown as PositionsSource, lives as unknown as LivesSource, orders as unknown as LiveOrders);
  Object.defineProperty(positions, 'drawn', { get: () => true });
  positions.prefs.set({ group: 'all', minUsd: 0 });
  const run = (): PositionsSum => {
    const liveSet = positions.drawnSets().find(d => d.live) ?? null;
    return positionsSum({ sets: positions.sets(), bars: positions.days().flatMap(d => d.bars), group: 'all', coins: false, closeOf: () => 100_000, minUsd: 0, newer: liveSet ? { dots: liveSet, floor: 25_000 } : null }, { t0: D0 + 11 * HOUR, t1: D0 + 13 * HOUR, p0: 95_000, p1: 105_000 });
  };
  assert.deepEqual([run().n, run().newer?.n], [1, 0], 'count-first arrival with life: 0 never counts the 11:55 long twice');
  // Once the updated trade file arrives with life: 7, transition keeps count at 1.
  orders.at = asOf + 2 * MIN;
  orders.positions = mkLive(asOf + 2 * MIN, [[1, asOf - 5 * MIN, 100_000, 1, 2, 1, 1, 1, 100_000, [], 0, null, null, 7]]);
  orders.version++;
  assert.deepEqual([run().n, run().newer?.n], [1, 0], 'live-to-check transition keeps one long');
  // Row already counted after nominal asOf (11:59) through createdAt (12:05), plus a distinct 12:06 opening.
  const anchor2 = { asOf: asOf - MIN, createdAt, fetchedAt: createdAt };
  const check2 = dot(12 * 60 + 2, 100_000, 100_000, anchor2);
  source.today = { totals: mkTotals(anchor2), dots: check2 }; source.version++;
  orders.at = createdAt + 2 * MIN;
  orders.positions = mkLive(createdAt + 2 * MIN, [
    [2, asOf + MIN, 100_000, 1, 2, 1, 1, 1, 100_000, [], 0, null, null, 0],
    [3, createdAt + MIN, 101_000, 1, 2, 1, 1, 1, 101_000, [], 0, null, null, 0],
  ]);
  orders.version++;
  assert.deepEqual([run().n, run().newer?.n], [2, 1], '12:01 covered through createdAt is not doubled; 12:06 after createdAt is counted');
});

test('entry share compares live additions against today\'s displayed snapshot price and withholds until that price arrives', async () => {
  const at = D0 + 12 * HOUR, liveAt = D0 + 13 * HOUR;
  const counted = { ...day(0, [[10, 85_000, 100_000, 1, 1]]), anchor: { asOf: at, createdAt: at, fetchedAt: at } };
  const today = bar(D0 + 12 * HOUR, { provisional: true, anchor: { asOf: at, createdAt: at, fetchedAt: at } });
  const fresh: PositionsDots = {
    ...day(0, [[13, 100_000, 100_000, 1, 1]]), anchor: { asOf: liveAt, createdAt: liveAt, fetchedAt: liveAt }, live: true, newer: Uint8Array.of(1),
    life: () => ({ t: D0 + 13 * HOUR, first: 100_000, entry: 100_000, side: 1, coins0: 1, coins: 1, most: 1, steps: [], end: null, exact: true, asOf: liveAt }),
  };
  // Box contains only the new $100,000 long; snapshot price is $90,000 while live-time price is $110,000.
  const box = { t0: D0 + 12.5 * HOUR, t1: D0 + 14 * HOUR, p0: 95_000, p1: 105_000 };
  const s = positionsSum({ sets: [counted], bars: [today], group: 'all', coins: false, closeOf: t => t === at ? 90_000 : 110_000, minUsd: 0, newer: { dots: fresh, floor: 25_000 } }, box);
  assert.deepEqual([s.entries!.close, s.entries!.long!.ahead], [90_000, 0], '100k long is above the $90k snapshot, not below $110k');
  // Snapshot price pending while live price is known: withhold share rather than showing 0%.
  const pending = positionsSum({ sets: [counted], bars: [today], group: 'all', coins: false, closeOf: t => t === at ? null : 110_000, minUsd: 0, newer: { dots: fresh, floor: 25_000 } }, box);
  assert.equal(pending.entries!.long!.ahead, null);
  // Card invalidates once the delayed snapshot price arrives.
  const page = new FakePage(), uninstall = page.install();
  try {
    let resolveCandles!: (rows: number[][]) => void;
    const prices = new DayPrices(() => 'BTC', () => new Promise<number[][]>(r => { resolveCandles = r; }), () => {}, () => liveAt + HOUR);
    const livePos = parseLiveOrders({ v: 1, coin: 'BTC', at: liveAt, since: D0, floor: 25_000, holes: [], order: ['t', 'side', 'usd', 'price', 'did', 'long', 'band', 'position'], orders: [], position: ['id', 't', 'price', 'long', 'band', 'coins0', 'coins', 'most', 'entry', 'steps', 'until', 'end', 'endPrice', 'life'], positions: [[1, D0 + 13 * HOUR, 100_000, 1, 2, 1, 1, 1, 100_000, [], 0, null, null, 0]] })!.positions;
    const orders = { version: 1, at: liveAt, positions: livePos, listen: () => () => {}, want: () => {}, labelOf: () => null, positionOf: () => null, knownTo: () => liveAt, lifeOf: (p: LivePosition) => liveLife(p, liveAt), floor: 25_000 };
    const source = { version: 1, index: null, today: { totals: { day: '2026-12-05', dayStart: D0, anchor: counted.anchor, blocks: [] }, dots: counted }, load: () => 'ready', days: () => [], listen: () => () => {}, want: () => {} };
    const positions = new Positions({ tiers: () => true, service: () => true, phone: () => false, ent: () => 10, coin: () => 'BTC', replay: () => false } as PositionsEnv, new PositionsPrefs({ getItem: () => null, setItem: () => {} } as unknown as Storage), source as unknown as PositionsSource, null, orders as unknown as LiveOrders);
    Object.defineProperty(positions, 'drawn', { get: () => true });
    positions.prefs.set({ group: 'all', minUsd: 0 });
    positions.days = () => [{ day: '2026-12-05', dayStart: D0, bars: [today], provisional: true, unlabelled: 0, unread: false }];
    const card = new PositionsRange(positions, prices), sel = { ...box, live: false, draft: false };
    card.lines(sel);
    assert.ok(!(card.root.textContent ?? '').includes('below the latest snapshot'), 'share withheld while snapshot price is pending');
    await new Promise(r => setTimeout(r, 0));
    resolveCandles([[at, 90_000, 90_000, 90_000, 90_000, 1, 1]]);
    await new Promise(r => setTimeout(r, 0));
    card.lines(sel);
    assert.ok((card.root.textContent ?? '').includes('Latest snapshot ≈90,000') && (card.root.textContent ?? '').includes('0% of the value below the latest snapshot'), (card.root.textContent ?? ''));
  } finally { uninstall(); }
});

test('drawn-circle note counts the true intersection of drawn circles and summary rows, including zero in both non-empty and empty summaries', () => {
  const MIN = 60_000, M = D0 / MIN, asOf = D0 + 12 * HOUR;
  const page = new FakePage(), uninstall = page.install();
  try {
    // Position A ($60K at check, reduced to $40K live -> filtered out from drawn under $50K filter) + two $100K positions closed before check.
    const check: PositionsDots = { ...day(0, [[10, 100, 60_000, 1, 1]]), anchor: { asOf, createdAt: asOf, fetchedAt: asOf } };
    const lifeFile = parseLives({ v: 1, coin: 'BTC', day: '2026-12-05', asOf, floor: 10_000, group: ['other', 'profitable', 'losing', 'unlabelled'], row: ['id', 'openTimeMin', 'entryPrice', 'long', 'group', 'band', 'coins0', 'coins', 'most', 'entry', 'steps', 'lastMin', 'goneMin', 'endPrice'], rows: [
      [1, M + 10 * 60, 100, 1, 1, 2, 600, 600, 600, 100, [], M + 12 * 60, null, null],
      [2, M + 10 * 60 + 5, 100, 1, 1, 2, 1_000, 0, 1_000, 100, [], M + 10 * 60 + 20, M + 10 * 60 + 30, 102],
      [3, M + 10 * 60 + 10, 100, 1, 1, 2, 1_000, 0, 1_000, 100, [], M + 10 * 60 + 20, M + 10 * 60 + 30, 102],
    ] })!;
    const lived = livedDay(check, lifeFile, null);
    const livePos = parseLiveOrders({ v: 1, coin: 'BTC', at: asOf + MIN, since: D0, floor: 25_000, holes: [], order: ['t', 'side', 'usd', 'price', 'did', 'long', 'band', 'position'], orders: [], position: ['id', 't', 'price', 'long', 'band', 'coins0', 'coins', 'most', 'entry', 'steps', 'until', 'end', 'endPrice', 'life'], positions: [[1, D0 + 10 * HOUR, 100, 1, 2, 600, 400, 600, 100, [], 0, null, null, 1]] })!.positions;
    const orders = { version: 1, at: asOf + MIN, positions: livePos, listen: () => () => {}, want: () => {}, labelOf: () => null, positionOf: () => null, knownTo: () => asOf + MIN, lifeOf: (p: LivePosition) => liveLife(p, asOf + MIN), floor: 25_000 };
    const source = { version: 1, index: null, today: { totals: { day: '2026-12-05', dayStart: D0, anchor: check.anchor, blocks: [] }, dots: check }, load: () => 'ready', days: () => [], listen: () => () => {}, want: () => {} };
    const lives = { version: 1, held: null, of: (d: PositionsDots) => d === check ? lived : null, want: () => {}, listen: () => () => {}, waits: () => false };
    const positions = new Positions({ tiers: () => true, service: () => true, phone: () => false, ent: () => 10, coin: () => 'BTC', replay: () => false } as PositionsEnv, new PositionsPrefs({ getItem: () => null, setItem: () => {} } as unknown as Storage), source as unknown as PositionsSource, lives as unknown as LivesSource, orders as unknown as LiveOrders);
    Object.defineProperty(positions, 'drawn', { get: () => true });
    positions.prefs.set({ group: 'all', minUsd: 50_000 });
    positions.days = () => [{ day: '2026-12-05', dayStart: D0, bars: [bar(D0 + 6 * HOUR, { provisional: true, anchor: check.anchor })], provisional: true, unlabelled: 0, unread: false }];
    const card = new PositionsRange(positions, new DayPrices(() => '', async () => [], () => {}));
    const sel = { t0: D0 + 9 * HOUR, t1: D0 + 11 * HOUR, p0: 90, p1: 110, live: false, draft: false };
    card.lines(sel);
    assert.ok((card.root.textContent ?? '').includes('0 of the 2 circles drawn here are counted.'), (card.root.textContent ?? ''));
    // Raise minUsd above Position A's check value ($60K) so summary is empty (s.n === 0), while the two $100K closed circles remain drawn.
    positions.prefs.set({ group: 'all', minUsd: 80_000 });
    card.lines(sel);
    assert.ok((card.root.textContent ?? '').includes('0 of the 2 circles drawn here are counted.'), (card.root.textContent ?? ''));
  } finally { uninstall(); }
});

test('a live set with zero contributors clamps averages to today\'s count, shows the coverage note, and names the count time in provisional empty states with a size filter', () => {
  const MIN = 60_000, M = D0 / MIN, asOf = D0 + 12 * HOUR, liveAt = D0 + 13 * HOUR;
  const page = new FakePage(), uninstall = page.install();
  setTimeZone('utc');
  try {
    const check: PositionsDots = { ...day(0, [[11, 100, 100_000, 1, 1]]), anchor: { asOf, createdAt: asOf, fetchedAt: asOf } };
    const lifeFile = parseLives({ v: 1, coin: 'BTC', day: '2026-12-05', asOf, floor: 10_000, group: ['other', 'profitable', 'losing', 'unlabelled'], row: ['id', 'openTimeMin', 'entryPrice', 'long', 'group', 'band', 'coins0', 'coins', 'most', 'entry', 'steps', 'lastMin', 'goneMin', 'endPrice'], rows: [
      [1, M + 11 * 60, 100, 1, 1, 2, 1_000, 1_000, 1_000, 100, [], M + 12 * 60, null, null],
      [2, M + 11 * 60 + 5, 200, 1, 1, 2, 1_000, 0, 1_000, 200, [], M + 11 * 60 + 20, M + 11 * 60 + 30, 202],
    ] })!;
    const lived = livedDay(check, lifeFile, null);
    // Live position opened after 12:00, outside the box's price bounds [90, 110].
    const livePos = parseLiveOrders({ v: 1, coin: 'BTC', at: liveAt, since: D0, floor: 25_000, holes: [], order: ['t', 'side', 'usd', 'price', 'did', 'long', 'band', 'position'], orders: [], position: ['id', 't', 'price', 'long', 'band', 'coins0', 'coins', 'most', 'entry', 'steps', 'until', 'end', 'endPrice', 'life'], positions: [[9, D0 + 12.5 * HOUR, 500, 1, 2, 100, 100, 100, 500, [], 0, null, null, 0]] })!.positions;
    const orders = { version: 1, at: liveAt, positions: livePos, listen: () => () => {}, want: () => {}, labelOf: () => null, positionOf: () => null, knownTo: () => liveAt, lifeOf: (p: LivePosition) => liveLife(p, liveAt), floor: 25_000 };
    const source = { version: 1, index: null, today: { totals: { day: '2026-12-05', dayStart: D0, anchor: check.anchor, blocks: [] }, dots: check }, load: () => 'ready', days: () => [], listen: () => () => {}, want: () => {} };
    const lives = { version: 1, held: null, of: (d: PositionsDots) => d === check ? lived : null, want: () => {}, listen: () => () => {}, waits: () => false };
    const positions = new Positions({ tiers: () => true, service: () => true, phone: () => false, ent: () => 10, coin: () => 'BTC', replay: () => false } as PositionsEnv, new PositionsPrefs({ getItem: () => null, setItem: () => {} } as unknown as Storage), source as unknown as PositionsSource, lives as unknown as LivesSource, orders as unknown as LiveOrders);
    Object.defineProperty(positions, 'drawn', { get: () => true });
    positions.prefs.set({ group: 'all', minUsd: 0 });
    positions.days = () => [{ day: '2026-12-05', dayStart: D0, bars: [bar(D0 + 12 * HOUR, { provisional: true, anchor: check.anchor })], provisional: true, unlabelled: 0, unread: false }];
    let avgT1: number | null = null;
    positions.setAverages = a => { avgT1 = a?.t1 ?? null; };
    const card = new PositionsRange(positions, new DayPrices(() => '', async () => [], () => {}));
    card.lines({ t0: D0 + 11 * HOUR, t1: D0 + 13 * HOUR, p0: 90, p1: 110, live: false, draft: false });
    assert.equal(avgT1, asOf, 'average line stops at today\'s count when no live row contributed');
    assert.ok((card.root.textContent ?? '').includes('Positions opened after 12:00 are not in these figures yet.'), (card.root.textContent ?? ''));
    // Box holding only the followed closed circle at 200 with a positive size filter names 12:00, not "the day's end".
    positions.prefs.set({ group: 'all', minUsd: 50_000 });
    card.lines({ t0: D0 + 11 * HOUR, t1: D0 + 13 * HOUR, p0: 190, p1: 210, live: false, draft: false });
    assert.ok((card.root.textContent ?? '').includes('No position of $50K or larger from here was still open at 12:00.'), (card.root.textContent ?? ''));
  } finally { setTimeZone('local'); uninstall(); }
});

test('hovering an entry row or side bar lights included live circles at their drawn coordinates using current entry for bin membership', () => {
  const asOf = D0 + 12 * HOUR, liveAt = D0 + 14 * HOUR;
  const page = new FakePage(), uninstall = page.install();
  const g = globalThis as { Path2D?: unknown }, prevPath = g.Path2D;
  g.Path2D = class { moveTo(): void {} lineTo(): void {} arc(): void {} };
  try {
    const emptyCheck: PositionsDots = { ...day(0, []), anchor: { asOf, createdAt: asOf, fetchedAt: asOf } };
    // Opened at 13:00 at price 120, added to average entry 125 (worth $50K now).
    const livePos = parseLiveOrders({ v: 1, coin: 'BTC', at: liveAt, since: D0, floor: 25_000, holes: [], order: ['t', 'side', 'usd', 'price', 'did', 'long', 'band', 'position'], orders: [], position: ['id', 't', 'price', 'long', 'band', 'coins0', 'coins', 'most', 'entry', 'steps', 'until', 'end', 'endPrice', 'life'], positions: [[1, D0 + 13 * HOUR, 120, 1, 2, 200, 400, 400, 125, [[D0 + 13.5 * HOUR, 125, 400]], 0, null, null, 0]] })!.positions;
    const orders = { version: 1, at: liveAt, positions: livePos, listen: () => () => {}, want: () => {}, labelOf: () => null, positionOf: () => null, knownTo: () => liveAt, lifeOf: (p: LivePosition) => liveLife(p, liveAt), floor: 25_000 };
    const source = { version: 1, index: null, today: { totals: { day: '2026-12-05', dayStart: D0, anchor: emptyCheck.anchor, blocks: [] }, dots: emptyCheck }, load: () => 'ready', days: () => [], listen: () => () => {}, want: () => {} };
    const positions = new Positions({ tiers: () => true, service: () => true, phone: () => false, ent: () => 10, coin: () => 'BTC', replay: () => false } as PositionsEnv, new PositionsPrefs({ getItem: () => null, setItem: () => {} } as unknown as Storage), source as unknown as PositionsSource, null, orders as unknown as LiveOrders);
    Object.defineProperty(positions, 'drawn', { get: () => true });
    positions.prefs.set({ group: 'all', minUsd: 0 });
    positions.days = () => [{ day: '2026-12-05', dayStart: D0, bars: [bar(D0 + 12 * HOUR, { provisional: true, anchor: emptyCheck.anchor })], provisional: true, unlabelled: 0, unread: false }];
    const spots: { sets: readonly PositionsDots[]; only?: (d: PositionsDots, i: number) => boolean; span: { t0: number; t1: number } }[] = [];
    positions.layer.spot = (_, o) => { if (o.pick.only) spots.push({ sets: o.sets, only: o.pick.only, span: o.pick.span }); };
    const ctx = new Proxy({}, { get: (_, k) => k === 'measureText' ? () => ({ width: 20 }) : () => {}, set: () => true }) as unknown as CanvasRenderingContext2D;
    const view = { t0: D0 + 12 * HOUR, t1: D0 + 16 * HOUR, p0: 100, p1: 140 }, sel = { t0: D0 + 12 * HOUR, t1: D0 + 15 * HOUR, p0: 115, p1: 130, live: false, draft: false };
    const card = new PositionsRange(positions, new DayPrices(() => '', async () => [], () => {}));
    card.lines(sel);
    const checkLit = (target: HTMLElement, what: string): void => {
      spots.length = 0;
      target.dispatchEvent(new FakeEvent('pointerenter') as unknown as Event);
      positions.paintOver(ctx, view, 400, 400, 1);
      assert.equal(spots.length, 1, what);
      const placed = placeDots(spots[0]!.sets, { ...view, pw: 400, ph: 400 }, { margin: 0, group: 'all', from: spots[0]!.span.t0, to: spots[0]!.span.t1, only: spots[0]!.only });
      assert.equal(placed.n, 1, `${what}: live circle is lit`);
      assert.deepEqual([Math.round(placed.x[0]!), Math.round(placed.y[0]!)], [100, 200], `${what}: placed at drawn coordinates (13:00, 120)`);
      target.dispatchEvent(new FakeEvent('pointerleave') as unknown as Event);
    };
    const longBar = card.root.querySelector('.pr-split .pr-bar i.buy') as HTMLElement;
    const entryRow = [...card.root.querySelectorAll('.pr-entry')].find(r => (r as HTMLElement).style['--l' as keyof CSSStyleDeclaration] !== '0.00%') as HTMLElement;
    checkLit(longBar, 'long side bar');
    checkLit(entryRow, 'entry bin at 125');
  } finally { g.Path2D = prevPath; uninstall(); }
});

test('Range enforces the current size floor on live additions and qualifies the live note with last-seen time when stale', () => {
  const MIN = 60_000, asOf = D0 + 12 * HOUR, liveAt = asOf + 5 * MIN;
  const page = new FakePage(), uninstall = page.install(), realNow = Date.now;
  setTimeZone('utc');
  try {
    let now = asOf + 7 * MIN;
    Date.now = () => now;
    const emptyCheck: PositionsDots = { ...day(0, []), anchor: { asOf, createdAt: asOf, fetchedAt: asOf } };
    // Position 1 reached $50K then reduced to $10K (under $25K floor); Position 2 is currently $30K (at or above $25K floor).
    const livePos = parseLiveOrders({ v: 1, coin: 'BTC', at: liveAt, since: D0, floor: 25_000, holes: [], order: ['t', 'side', 'usd', 'price', 'did', 'long', 'band', 'position'], orders: [], position: ['id', 't', 'price', 'long', 'band', 'coins0', 'coins', 'most', 'entry', 'steps', 'until', 'end', 'endPrice', 'life'], positions: [
      [1, asOf + MIN, 100, 1, 2, 500, 100, 500, 100, [], 0, null, null, 0],
      [2, asOf + 2 * MIN, 100, 1, 2, 300, 300, 300, 100, [], 0, null, null, 0],
    ] })!.positions;
    const orders = { version: 1, at: liveAt, positions: livePos, listen: () => () => {}, want: () => {}, labelOf: () => null, positionOf: () => null, knownTo: () => liveAt, lifeOf: (p: LivePosition) => liveLife(p, liveAt), floor: 25_000 };
    const source = { version: 1, index: null, today: { totals: { day: '2026-12-05', dayStart: D0, anchor: emptyCheck.anchor, blocks: [] }, dots: emptyCheck }, load: () => 'ready', days: () => [], listen: () => () => {}, want: () => {} };
    const positions = new Positions({ tiers: () => true, service: () => true, phone: () => false, ent: () => 10, coin: () => 'BTC', replay: () => false } as PositionsEnv, new PositionsPrefs({ getItem: () => null, setItem: () => {} } as unknown as Storage), source as unknown as PositionsSource, null, orders as unknown as LiveOrders);
    Object.defineProperty(positions, 'drawn', { get: () => true });
    positions.prefs.set({ group: 'all', minUsd: 0 });
    positions.days = () => [{ day: '2026-12-05', dayStart: D0, bars: [bar(D0 + 12 * HOUR, { provisional: true, anchor: emptyCheck.anchor })], provisional: true, unlabelled: 0, unread: false }];
    const card = new PositionsRange(positions, new DayPrices(() => '', async () => [], () => {}));
    const sel = { t0: D0 + 11 * HOUR, t1: D0 + 13 * HOUR, p0: 90, p1: 110, live: false, draft: false };
    card.lines(sel);
    assert.ok((card.root.textContent ?? '').includes('With 1 position opened since 12:00 and open now, of $25K and up, read from the trades.'), (card.root.textContent ?? ''));
    assert.ok((card.root.textContent ?? '').includes('1 of the 2 circles drawn here are counted.'), (card.root.textContent ?? ''));
    // Feed pauses past EXACT_STALE_MS (10 min): at 12:20 the note qualifies with 12:05 instead of "open now".
    now = asOf + 20 * MIN;
    card.lines(sel);
    assert.ok((card.root.textContent ?? '').includes('With 1 position opened since 12:00 and last seen open at 12:05, of $25K and up, read from the trades.'), (card.root.textContent ?? ''));
  } finally { Date.now = realNow; setTimeZone('local'); uninstall(); }
});
