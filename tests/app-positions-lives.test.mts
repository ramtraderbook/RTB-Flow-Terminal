/** Positions followed until they close (lives.ts), the orders told apart (live-orders.ts), their line (life-path.ts) and their words (life-words.ts). The figures are made up. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import type { InfoLine } from '../src/app/infobox.ts';
import { DAY_MS, DOT_GROUP, blockUsd, closedAt, countedUsd, placeOf, type Life, type PositionsDots } from '../src/app/positions/format.ts';
import { addWords, clipPath, lifePath, lifeRun, seenOf, runAt, traceOf, RUN_MS, RUN_WAIT_MS } from '../src/app/positions/life-path.ts';
import { besideRing, covered } from '../src/app/infobox.ts';
import { LIFE_STALE_MS, isStale, lastedText, lifeLines, orderLines } from '../src/app/positions/life-words.ts';
import { lifeWorth, lifeOf, livedDay, longerThan, parseLives, parseSince } from '../src/app/positions/lives.ts';
import { LIVES_DAYS, LivesReads, LivesSource, livesPreview, livesUrls } from '../src/app/positions/lives-source.ts';
import { LiveOrders, carriedOn, forgetGone, liveDots, liveLife, nearestWorth, parseLiveOrders, seenLast, seenTwice, type Found, type LiveOrder, type LivePosition } from '../src/app/positions/live-orders.ts';
import { BAND_GROUPS, dotShown, dotsFrom, placeDots, placePicked, type BlockBar, type PositionsGroup } from '../src/app/positions/model.ts';
import { inSpan, positionsSum, touches } from '../src/app/positions/range.ts';
import { membersIn } from '../src/app/positions/traces.ts';
import { Positions, type PositionsEnv } from '../src/app/positions/positions.ts';
import { PositionsLayer, type LitSpan } from '../src/app/positions/layer.ts';
import { paletteOf } from '../src/app/theme.ts';
import { PositionsPrefs } from '../src/app/positions/settings.ts';
import { minutePrice } from '../src/app/positions/minute-price.ts';
import type { PositionsSource } from '../src/app/positions/source.ts';
import { setTimeZone } from '../src/app/format.ts';
import { dotAt } from '../src/app/positions/hover.ts';
import type { Clicked } from '../src/app/positions/trader/card.ts';
import { FavouriteRings } from '../src/app/positions/trader/favourites.ts';
import { setUnits } from '../src/app/units.ts';

const DAY = Date.parse('2026-01-05T00:00:00Z'), MIN = 60_000, HOUR = 60 * MIN, M = DAY / MIN;
const ROW = ['id', 'openTimeMin', 'entryPrice', 'long', 'group', 'band', 'coins0', 'coins', 'most', 'entry', 'steps', 'lastMin', 'goneMin', 'endPrice'];
const GROUP = ['other', 'profitable', 'losing', 'unlabelled'];
type Row = [number, number, number, 0 | 1, number, number, number, number, number, number, unknown[], number, number | null, number | null];
/** Opened `at` minutes into the day. */
const row = (id: number, at: number, price: number, o: Partial<{ long: 0 | 1; group: number; band: number; coins0: number; coins: number; most: number; entry: number; steps: unknown[]; last: number; gone: number; end: number }> = {}): Row =>
  [id, M + at, price, o.long ?? 1, o.group ?? 1, o.band ?? 2, o.coins0 ?? 1, o.coins ?? 1, o.most ?? o.coins ?? 1, o.entry ?? price, o.steps ?? [], M + (o.last ?? 1439), o.gone === undefined ? null : M + o.gone, o.end ?? null];
const file = (rows: unknown[], asOf = DAY + DAY_MS): unknown => ({ v: 1, coin: 'BTC', day: '2026-01-05', asOf, floor: 10_000, group: GROUP, row: ROW, rows });
const since = (days: Record<string, unknown[]>, o: { asOf?: number; from?: number; tenths?: unknown } = {}): unknown => ({ v: 1, coin: 'BTC', asOf: o.asOf ?? DAY + 2 * DAY_MS, from: o.from ?? DAY + DAY_MS, floor: 10_000, group: GROUP, row: ROW, days, held: { n: 1_000, tenths: o.tenths ?? [1, 2, 4, 8, 16, 32, 64, 128, null] } });
/** A day's dots as its own file counts them: [minute, entry, usd, side]. */
function dots(rows: readonly [number, number, number, 1 | -1][], asOf = DAY + DAY_MS): PositionsDots {
  const n = rows.length;
  return {
    day: '2026-01-05', dayStart: DAY, anchor: { asOf, createdAt: asOf, fetchedAt: asOf }, n, skipped: 0, banded: true, t: Float64Array.from(rows, r => DAY + r[0] * MIN), price: Float64Array.from(rows, r => r[1]), usd: Float64Array.from(rows, r => r[2]),
    side: Int8Array.from(rows, r => r[3]), group: new Uint8Array(n).fill(DOT_GROUP.profitable), band: new Int8Array(n).fill(2),
  };
}
const texts = (lines: readonly InfoLine[]): string[] => lines.map(l => l.label ? `${l.label}: ${l.text}` : l.text);

test('a day of positions is read by the names of its fields, and a row that cannot be read is left out', () => {
  const steps = [[M + 60, 101, 2]];
  const read = parseLives(file([row(1, 10, 100, { steps, entry: 101, coins: 2 }), row(2, 20, 100, { gone: 90, last: 60, end: 99, long: 0 }), row(3, -5, 100), row(4, 30, -1), row(5, 30, 100, { gone: 20, last: 10, end: 99 }), row(6, 30, 100, { gone: 90, last: 60 }), row(7, 30, 100, { group: 9 }), row(8, 30, 100, { steps: [[M + 1, 101, 2]] })]))!;
  assert.equal(read.rows.n, 2, 'before its day, no price, closed before it opened, closed at no price, a group unknown, a step before it opened: none of them');
  const open = lifeOf(read.rows, 0, read.asOf), closed = lifeOf(read.rows, 1, read.asOf);
  assert.deepEqual([open.t, open.first, open.entry, open.side, open.coins, open.end, open.steps.map(s => [s.t, s.entry, s.coins])], [DAY + 10 * MIN, 100, 101, 1, 2, null, [[DAY + 60 * MIN, 101, 2]]]);
  assert.deepEqual([closed.side, closed.end], [-1, { from: DAY + 60 * MIN, to: DAY + 90 * MIN, price: 99 }]);
  for (const bad of [null, [], {}, { ...file([]) as object, v: 2 }, { ...file([]) as object, row: ROW.slice(1) }, { ...file([]) as object, day: '2026-13-40' }]) assert.equal(parseLives(bad), null);
  assert.equal(parseSince(file([])), null);
  const added = parseLives(file([row(1, 10, 100, { steps, gone: 90, last: 30, end: 99 }), row(2, 10, 100, { steps, gone: 50, last: 30, end: 99 })]))!;
  assert.deepEqual([added.rows.n, lifeOf(added.rows, 0, added.asOf).end?.from], [1, DAY + 60 * MIN], 'open at its last add; added to after it closed, it is no row');
});

test('what changed since goes over a day by the positions\' ids, and over a file it was told for alone', () => {
  const day = parseLives(file([row(1, 10, 100), row(2, 20, 200)]))!, over = parseSince(since({ '2026-01-05': [row(1, 10, 100, { gone: 1500, last: 1470, end: 110 })] }))!, d = dots([[10, 100, 100, 1], [20, 200, 200, 1]]);
  const lived = livedDay(d, day, over).drawn;
  assert.deepEqual([...lived.gone!], [1, 0]);
  assert.equal(lived.life!(0)!.end!.price, 110);
  assert.equal(lived.life!(1)!.asOf, over.asOf, 'an open one is known to the newer moment');
  const older = parseSince(since({ '2026-01-05': [row(1, 10, 100, { gone: 1500, last: 1470, end: 110 })] }, { from: DAY + 2 * DAY_MS }))!;
  assert.deepEqual([...livedDay(d, day, older).drawn.gone!], [0, 0], 'a file older than where the changes begin waits for its new one');
});

test('a day drawn holds its closed positions too, and what is counted stays the day\'s own dots, each where its circle stands', () => {
  // The first was added to (its dot stands at the average at the count), the second closed in the day, the third closed the day after, the fourth is not in the file yet.
  const rows = [row(1, 10, 100, { steps: [[M + 60, 103, 2]], entry: 103, coins: 2 }), row(2, 20, 100, { gone: 90, last: 60, end: 99 }), row(3, 30, 100, { gone: 1500, last: 1470, end: 120 })];
  const d = dots([[10, 103, 206, 1], [30, 100, 100, 1], [1439, 150, 150, 1]]), { drawn, counted } = livedDay(d, parseLives(file(rows, DAY + 1438 * MIN))!, null);
  assert.equal(drawn.n, 4);
  assert.deepEqual([...drawn.price].map(Math.round), [100, 100, 100, 150], 'each at the price it was first seen at');
  assert.deepEqual([...drawn.gone!], [0, 1, 1, 0]);
  assert.deepEqual([0, 1, 2, 3].map(i => countedUsd(drawn, i) || 0), [206, 0, 100, 150], 'closed in the day, it was never counted');
  assert.equal(drawn.life!(3), null, 'a dot the file does not know stands as it did');
  assert.equal(counted.n, 3);
  assert.deepEqual([...counted.usd], [206, 100, 150]);
  assert.deepEqual([0, 1, 2].map(i => Math.round(placeOf(counted, i))), [100, 100, 150]);
  assert.deepEqual([...counted.price], [103, 100, 150], 'its average entry is the day\'s still');
});

test('of several one check found in a minute, each counted one is the circle that held what it was worth, not the one whose entry stands a little nearer', () => {
  // One minute, side and group, their entries a few dollars apart: a large one beside a tiny one, the nearer entry the other's. Counted at 50,000 a coin.
  const rows = [row(1, 10, 50_000, { coins0: 0.01, coins: 0.01, most: 0.01 }), row(2, 10, 50_004, { coins0: 40, coins: 40, most: 40 }), row(3, 10, 50_400, { coins0: 2, coins: 2, most: 2 }), row(4, 30, 50_000, { coins: 3, most: 3 })];
  const d = dots([[10, 50_001, 2_000_000, 1], [10, 50_003, 500, 1], [10, 50_400, 100_000, 1], [30, 50_000, 150_000, 1]]);
  const { drawn, counted, circle } = livedDay(d, parseLives(file(rows))!, null);
  assert.deepEqual([...circle].map(k => drawn.lifeId![k]), [2, 1, 3, 4]);
  assert.deepEqual([0, 1, 2, 3].map(k => countedUsd(drawn, k)), [500, 2_000_000, 100_000, 150_000]);
  assert.deepEqual([0, 1].map(i => placeOf(counted, i)), [50_004, 50_000], 'and each is counted where its circle stands');
  // Cut to nearly nothing since: it is told by what it held at the count, as the day's own file has it.
  const cut = parseSince(since({ '2026-01-05': [row(2, 10, 50_004, { coins0: 40, coins: 0.01, most: 40 })] }))!, later = livedDay(d, parseLives(file(rows))!, cut);
  assert.deepEqual([...later.circle].map(k => later.drawn.lifeId![k]), [2, 1, 3, 4]);
  assert.equal(later.drawn.life!(1)!.coins, Math.fround(0.01));
  // A file that tells other sizes (of another check) takes none away: the nearest entries, as ever.
  const other = livedDay(d, parseLives(file(rows.map(r => (r as unknown[]).map((v, i) => (ROW[i] === 'coins' || ROW[i] === 'most' ? (v as number) * (1 + (r as number[])[0]!) : v)))))!, null);
  assert.deepEqual([...other.circle].map(k => other.drawn.lifeId![k]), [1, 2, 3, 4]);
});

test('a day\'s file written again later still tells which circle is which: by the entry it has now, and by sizes at a price no cut, no shared entry and no tiny one can shift', () => {
  // Two of one size: the first was added to so little that no step tells it, only the file's own average does.
  const drift = [row(1, 10, 50_000, { entry: 50_008 }), row(2, 10, 50_007)], ids = (d: PositionsDots, rows: unknown[], over: ReturnType<typeof parseSince> = null): number[] => { const { drawn, circle } = livedDay(d, parseLives(file(rows))!, over); return [...circle].map(k => k < 0 ? 0 : drawn.lifeId![k]!); };
  const two = dots([[10, 50_008, 50_000, 1], [10, 50_007, 50_000, 1]]);
  assert.deepEqual(ids(two, drift), [1, 2]);
  assert.deepEqual(ids(two, drift, parseSince(since({ '2026-01-05': [row(1, 10, 50_000, { steps: [[M + 1_500, 50_300, 2]], entry: 50_300, coins: 2 })] }))), [1, 2], 'added to since the file: by the file still');
  assert.deepEqual(ids(dots([[10, 50_000, 50_000, 1], [10, 50_100, 50_000, 1]]), [row(1, 10, 50_000, { steps: [[M + 1_500, 50_500, 3]], entry: 50_500, coins: 3 }), row(2, 10, 50_100, { steps: [[M + 1_500, 50_005, 7]], entry: 50_005, coins: 7 })]), [1, 2], 'both added to before the file was written again: by what the steps say of the count');
  // All of other sizes by now, and one no longer told: each goes by its entry, not by its turn.
  assert.deepEqual(ids(dots([[10, 50_000, 50_000, 1], [10, 50_100, 50_000, 1], [10, 50_200, 50_000, 1], ...[40, 41, 42].map((m): [number, number, number, 1] => [m, 50_000, 50_000, 1])]), [row(1, 10, 50_000, { coins: 3 }), row(3, 10, 50_200, { coins: 9 }), ...[40, 41, 42].map(m => row(m, m, 50_000))]), [1, 0, 3, 40, 41, 42]);
  // One minute's large and tiny one again, beside others that say what a coin was worth (50,000): most of them cut since, two of one entry, dust rounded to the dollar.
  const pair: unknown[] = [row(1, 10, 50_000, { coins: 0.01 }), row(2, 10, 50_004, { coins: 40 })], counted: [number, number, number, 1 | -1][] = [[10, 50_001, 2_000_000, 1], [10, 50_003, 500, 1]];
  const beside = (rows: unknown[], ds: [number, number, number, 1 | -1][]): number[] => ids(dots([...counted, ...ds]), [...pair, ...rows]).slice(0, 2);
  assert.deepEqual(beside([row(5, 40, 50_000), row(6, 40, 50_100), row(7, 40, 50_200, { coins: 100, most: 200 })], [[40, 50_000, 50_000, 1], [40, 50_100, 50_000, 1], [40, 50_200, 10_000_000, 1]]), [2, 1], 'a large one cut to half since');
  assert.deepEqual(beside([row(5, 40, 50_000), row(6, 50, 50_100, { coins: 7 }), row(7, 50, 50_100, { coins: 2 })], [[40, 50_000, 50_000, 1], [50, 50_100, 100_000, 1], [50, 50_100, 350_000, 1]]), [2, 1], 'two of one entry');
  assert.deepEqual(beside([row(5, 40, 50_000), row(6, 50, 50_100, { coins: 2 }), row(7, 50, 50_100, { coins: 0.5 })], [[40, 50_000, 50_000, 1], [50, 50_100, 100_000, 1]]), [2, 1], 'one of two in the file was not counted');
  assert.deepEqual(beside([row(5, 40, 50_000), ...[6, 7, 8].map(id => row(id, 50, 50_000 + id * 100, { coins: 0.00003 }))], [[40, 50_000, 50_000, 1], ...[6, 7, 8].map((id): [number, number, number, 1] => [50, 50_000 + id * 100, 1, 1])]), [2, 1], 'dust');
  // Whole dollars are no nearer than half of one: a small one is told by its size all the same, before another that has changed takes its circle.
  assert.deepEqual(ids(dots([[10, 50_000, 900, 1], [10, 50_003, 300, 1], [40, 50_000, 50_000, 1]]), [row(1, 10, 50_000, { coins: 0.006009 }), row(2, 10, 50_000, { coins: 0.5 }), row(3, 40, 50_000)]), [2, 1, 3]);
  // One added to since the count stood elsewhere by then: it goes by the entry and the size it had, not by those it has (here another's at the count).
  const later = (entry: number, coins: number): object => ({ steps: [[M + 1_500, entry, coins]], entry, coins }), priced: [number, number, number, 1 | -1] = [40, 50_000, 50_000, 1], one = row(9, 40, 50_000);
  assert.deepEqual(ids(dots([[10, 50_000, 100_000, 1], [10, 49_000, 50_000, 1], priced]), [row(1, 10, 49_000, later(50_000, 2)), row(2, 10, 50_000, { coins: 2 }), one]), [2, 1, 9]);
  assert.deepEqual(ids(dots([[10, 50_000, 100_000, 1], [10, 49_000, 50_000, 1], priced]), [row(1, 10, 49_000, later(50_000, 2)), row(2, 10, 50_000), one]), [2, 1, 9], 'the other cut to half since');
  assert.deepEqual(ids(dots([[10, 50_000, 100_000, 1], [10, 49_000, 50_000, 1], priced]), [row(1, 10, 50_000, { steps: [[M + 20, 49_000, 1], [M + 1_500, 49_500, 3]], entry: 49_500, coins: 3 }), row(2, 10, 50_000), one]), [2, 1, 9], 'nor by the entry it opened at');
  assert.deepEqual(ids(dots([...counted, priced]), [row(1, 10, 50_000, { coins0: 0.01, ...later(50_500, 5) }), row(2, 10, 50_004, { coins0: 40, ...later(50_600, 60) }), one]), [2, 1, 9], 'its size when it opened');
  assert.deepEqual(ids(dots([...counted, priced]), [row(1, 10, 49_000, { steps: [[M + 20, 50_000, 0.01], [M + 1_500, 50_500, 5]], entry: 50_500, coins: 5 }), row(2, 10, 49_500, { steps: [[M + 20, 50_004, 40], [M + 1_500, 50_600, 60]], entry: 50_600, coins: 60 }), one]), [2, 1, 9], 'its size at the last step before the count');
  // Entries between two dollars say the price too, and where nothing says it no size is judged: a dollar's worth takes no large one's circle.
  assert.deepEqual(ids(dots([...counted, [40, 50_000.1, 50_000, 1]]), [...pair, row(9, 40, 50_000.1)]), [2, 1, 9]);
  assert.deepEqual(ids(dots([[10, 50_001, 100_500, 1], [10, 50_004, 2, 1]]), [row(1, 10, 48_000, { steps: [[M + 12, 50_000, 2]], entry: 50_000, coins: 2 }), row(2, 10, 50_010, { coins: 0.00002 })]), [1, 2]);
  // One that has changed since, told before its neighbours: it takes none that is another's to the dollar, of its size or of none.
  assert.deepEqual(ids(dots([[10, 50_000, 50_000, 1], [10, 50_010, 50_000, 1], priced]), [row(1, 10, 50_000, { coins: 2 }), row(2, 10, 50_010), one]), [1, 2, 9]);
  assert.deepEqual(ids(dots([[10, 50_000, 50_000, 1], [10, 50_010, 50_000, 1], priced]), [row(2, 10, 50_010, { coins: 3 }), one]), [0, 2, 9], 'the first no longer told, the other of another size by now');
  // Of one entry and nearly of one size, each is its own.
  assert.deepEqual(ids(dots([[10, 50_000, 5_002_000, 1], [10, 50_000, 5_000_000, 1], [40, 50_000, 50_000, 1]]), [row(1, 10, 50_000, { coins: 100 }), row(2, 10, 50_000, { coins: 100.04 }), row(3, 40, 50_000)]), [2, 1, 3]);
});

test('a dot removed takes no other with it, and its size is what its circle shows', () => {
  const { drawn } = livedDay(dots([[10, 100, 100, 1], [20, 200, 200, -1]]), parseLives(file([row(1, 10, 100), row(2, 20, 200, { long: 0, coins: 5, most: 5 }), row(3, 30, 300, { gone: 90, last: 60, end: 99, most: 7, coins: 0 })]))!, null);
  const left = dotsFrom(drawn, 0, new Set([0]));
  assert.equal(left.n, 2);
  assert.deepEqual([...left.usd], [1_000, 2_100]);
  assert.equal(left.life!(0)!.first, 200, 'each dot keeps its own position');
  assert.equal(dotsFrom(drawn, 1_500).n, 1);
});

const ORDER = ['t', 'side', 'usd', 'price', 'did', 'long', 'band', 'position'], POSITION = ['id', 't', 'price', 'long', 'band', 'coins0', 'coins', 'most', 'entry', 'steps', 'until', 'end', 'endPrice'];
const T = DAY + 12 * HOUR;
const live = (o: { at?: number; orders?: unknown[]; positions?: unknown[]; day?: string; holes?: unknown; numbered?: boolean }): unknown => ({ v: 1, coin: 'BTC', at: o.at ?? T, since: DAY, floor: 25_000, holes: o.holes ?? [], ...(o.day ? { day: o.day } : {}), order: ORDER, orders: o.orders ?? [], position: o.numbered ? [...POSITION, 'life'] : POSITION, positions: o.positions ?? [] });
const position = (id: number, t: number, price: number, o: Partial<{ long: 0 | 1; band: number; coins: number; most: number; entry: number; steps: unknown[]; until: number; end: [number, number] | null; endPrice: number }> = {}): unknown[] =>
  [id, t, price, o.long ?? 1, o.band ?? 0, 1, o.coins ?? 1, o.most ?? Math.max(1, o.coins ?? 1), o.entry ?? price, o.steps ?? [], o.until ?? 0, o.end ?? null, o.endPrice ?? null];

test('a file of live orders is read by the names of its fields; a position found closed by a look has no price there, and one whose close cannot be read is none', () => {
  const read = parseLiveOrders(live({ orders: [[T, 1, 50_000, 100, 0, 1, 0, 7], [T, 2, 50_000, 100, 0, 1, 0, 7], [T, -1, 50_000, 100, 9, 1, 0, 0]], positions: [position(7, T, 100), position(8, T, 100, { end: [T + 1, T + 2], endPrice: 99 }), position(9, T, 100, { end: [T + 1, T + 2] }), position(10, T, 100, { end: [T + 1, T + 2], endPrice: -1 }), position(11, T, 100, { end: [5, T] })] }))!;
  assert.deepEqual(read.orders.map(o => [o.did, o.long, o.band, o.position]), [['opened', true, 0, 7]]);
  assert.deepEqual(read.positions.map(p => [p.id, p.end && [p.end.from - T, p.end.to - T, p.end.price]]), [[7, null], [8, [1, 2, 99]], [9, [1, 2, null]]]);
  const one = (end: [number, number], endPrice?: number): LivePosition | undefined => parseLiveOrders(live({ positions: [position(1, T, 100, { steps: [[T + 15 * MIN, 96, 2]], entry: 96, end, ...(endPrice ? { endPrice } : {}) })] }))!.positions[0], added = (end: [number, number], price?: number): unknown => one(end, price)?.end;
  assert.deepEqual(added([T + MIN, T + 21 * MIN]), { from: T + 15 * MIN, to: T + 21 * MIN, price: null }, 'open at its last add');
  // What is said to have been added after it closed is not of it; one moment without a price is when it was looked at; with one, when it closed.
  assert.deepEqual([one([T + MIN, T + 14 * MIN])!.steps.length, one([T + MIN, T + 14 * MIN])!.entry, added([T + MIN, T + 14 * MIN])], [0, 100, { from: T + MIN, to: T + 14 * MIN, price: null }]);
  assert.deepEqual(added([T + 20 * MIN, T + 20 * MIN]), { from: T + 15 * MIN, to: T + 20 * MIN, price: null });
  assert.deepEqual(added([T + 20 * MIN, T + 20 * MIN], 99), { from: T + 20 * MIN, to: T + 20 * MIN, price: 99 });
  assert.equal(one([T - 2 * MIN, T - MIN]), undefined, 'closed before it opened: no row');
  // A line never goes back in time, whatever a file says.
  assert.deepEqual(parseLiveOrders(live({ positions: [position(1, T, 100, { steps: [[T + 2 * MIN, 101, 2], [T + MIN, 102, 3], [T + 3 * MIN, 103, 4]], entry: 103, coins: 4 })] }))!.positions[0]!.steps.map(s => (s.t - T) / MIN), [2, 3]);
  for (const bad of [null, {}, { ...live({}) as object, v: 3 }, { ...live({}) as object, order: ORDER.slice(1) }]) assert.equal(parseLiveOrders(bad), null);
  // One transaction of several traders says how many; without the count it is no order.
  const several = { ...live({ orders: [[T, -1, 4_600_000, 100, 5, 0, -1, 0, 31], [T, 1, 50_000, 100, 5, 1, -1, 0, 1], [T, 1, 50_000, 100, 0, 1, 2, 0, 1]] }) as object, order: [...ORDER, 'traders'] };
  assert.deepEqual(parseLiveOrders(several)!.orders.map(o => [o.did, o.usd, o.traders]), [['several', 4_600_000, 31], ['opened', 50_000, 1]]);
});

test('a position read from the trades and the dot a check found for it are one circle', () => {
  const p = parseLiveOrders(live({ positions: [position(1, T, 100, { band: 2, entry: 101, steps: [[T + MIN, 101, 2]], coins: 2 }), position(2, T, 100, { band: 2, until: T + HOUR }), position(3, T, 250, { band: 2 })] }))!.positions;
  const check = dots([[12 * 60 + 8, 101, 202, 1], [12 * 60 + 9, 101, 202, -1], [12 * 60 + 10, 100, 100, 1], [12 * 60 + 90, 250, 250, 1]], T + 2 * HOUR), { gives, later } = seenTwice(p, [check], q => q.until || T + 3 * HOUR);
  assert.deepEqual([...gives.get(check)!].sort(), [[0, 1], [2, 2]], 'the same side and one of its average entries: the check\'s circle gives way to the trades\' own');
  assert.deepEqual([...later].map(([id, at]) => [id, at.dots === check, at.i]), [[2, true, 2]], 'one no longer followed here: how it went on is the check\'s to tell');
  const drawn = liveDots(p, { at: T + HOUR, checkedTo: () => T + 2 * HOUR, counted: new Map([[1, 202], [2, 100]]), lifeOf: q => q.id === 2 ? seenLast(q, check, 2, null) : liveLife(q, T + HOUR) })!;
  assert.equal(drawn.n, 3, 'each one circle: the third was found too late to be the same');
  assert.deepEqual([...drawn.t], [T, T, T]);
  assert.deepEqual([...drawn.price], [100, 100, 250], 'where the trade stands, whoever tells how it went on');
  assert.deepEqual([...drawn.gone!], [0, 0, 0], 'a check still found the second open');
  assert.equal(isStale(drawn.life!(1)!, T + 2 * HOUR + MIN), true, 'and nothing is known of it since');
  assert.equal(countedUsd(drawn, 0), 202, 'its part of the day\'s count goes with it');
  assert.ok(!(countedUsd(drawn, 2) > 0), 'no check has counted the other');
});

test('a block of the day under way lights what opened since its count, and no closed position, nor one of a day already counted', () => {
  const p = parseLiveOrders(live({ positions: [position(1, T, 100), position(2, T, 100, { coins: 2 }), position(3, T, 100, { until: T + MIN }), position(4, T, 100, { end: [T + MIN, T + MIN], endPrice: 101 }), position(5, T - DAY_MS, 100)] }))!.positions;
  const drawn = liveDots(p, { at: T + HOUR, counting: DAY, checkedTo: () => T + HOUR, counted: new Map([[1, 202]]), lifeOf: q => liveLife(q, T + HOUR) })!, at = (id: number): number => p.findIndex(q => q.id === id);
  assert.equal(blockUsd(drawn, at(1)), 202, 'counted: worth what the count says');
  assert.equal(blockUsd(drawn, at(2)), drawn.usd[at(2)], 'opened since: worth what it is now, so a block pointed at lights it');
  for (const id of [3, 4, 5]) assert.ok(Number.isNaN(blockUsd(drawn, at(id))), `${id}: not known to be open, closed, or of a day whose count is done`);
  const kept = dotsFrom(drawn, drawn.usd[at(2)]!);
  assert.equal(kept.n, 1, 'the smallest size shown leaves the others out');
  assert.deepEqual([...kept.newer!], [1], 'and the one kept is still told as opened since');
  const only = liveDots([p[at(2)]!], { at: T + HOUR, counting: DAY, checkedTo: () => T + HOUR, counted: new Map(), lifeOf: q => liveLife(q, T + HOUR) })!, plot = { t0: T - HOUR, t1: T + HOUR, p0: 50, p1: 150, pw: 800, ph: 400 };
  assert.equal(dotAt([only], plot, 'all', 400, 200, 1, { from: DAY, to: DAY + DAY_MS, counted: true })?.i, 0, 'a block pointed at finds it');
  assert.equal(dotAt([only], plot, 'all', 400, 200, 1, { from: DAY, to: DAY + DAY_MS, counted: true, lo: 0, hi: 1e9 }), null, 'a row of sizes, which counts what the count holds, does not');
});

test('a position a check found before the day was counted is opened since, not closed; one of the next day is of no block of this one', () => {
  const p = parseLiveOrders(live({ positions: [position(1, T, 100, { until: T + MIN }), position(2, T, 100), position(3, T + DAY_MS, 100)] }))!.positions, at = (id: number): number => p.findIndex(q => q.id === id);
  const o = { at: T + DAY_MS + HOUR, counting: DAY, checkedTo: () => T + DAY_MS + HOUR, counted: new Map<number, number>(), lifeOf: (q: LivePosition) => liveLife(q, T + DAY_MS + HOUR) };
  const found = liveDots(p, { ...o, confirmed: new Set([1, 2]) })!;
  assert.deepEqual([found.gone![at(1)], found.gone![at(2)]], [0, 0], 'found by a check: not drawn closed for want of a count');
  assert.equal(found.newer![at(2)], 1, 'found, open, and in no count yet: it lights with its block');
  assert.equal(blockUsd(found, at(2)), found.usd[at(2)]);
  assert.equal(found.newer![at(3)], 0, 'opened the next day: none of this day\'s blocks');
  assert.equal(liveDots(p, o)!.gone![at(1)], 1, 'no check found it, and one came since: closed');
  const stalled = liveDots(p, { ...o, confirmed: new Set([1, 2]), lifeOf: q => liveLife(q, T + HOUR) })!;
  assert.equal(stalled.newer![at(2)], 0, 'the trades stopped before the last check: that check may count it, or it closed since; not told as opened since');
});

test('a dot of a day that is not followed tells its size in dollars of the check, and an entry moved since the trades stopped is a step of the line', () => {
  const p = parseLiveOrders(live({ positions: [position(1, T, 100, { coins: 2, until: T + MIN })] }))!.positions[0]!, d = dots([[12 * 60 + 8, 90, 330, 1]], T + HOUR);
  const then = seenLast(p, d, 0, 110);
  assert.deepEqual([then.coins, then.entry, then.most], [3, 90, 3], '$330 at 110 each');
  assert.deepEqual(then.steps.map(s => [(s.t - T) / MIN, s.entry, s.coins]), [[8, 90, 3]]);
  assert.deepEqual(lifePath(then, { t: T + HOUR, price: 110, now: false }).points.map(q => q.p), [100, 100, 90, 90, 110], 'what it had made is measured from the entry the box names');
  assert.deepEqual(seenLast(p, dots([[12 * 60 + 8, 100, 220, 1]], T + HOUR), 0, 110).steps, [], 'the same entry: no step');
  // Added to at 12:30 under the trades' eyes, which told of it to 13:00, and again before the check of 14:00: never a step back in time.
  const again = parseLiveOrders(live({ positions: [position(1, T, 100, { coins: 2, entry: 95, steps: [[T + 30 * MIN, 95, 2]] })] }))!.positions[0]!, at = (known: number, asOf: number): number[] => seenLast(again, dots([[12 * 60 + 8, 90, 330, 1]], asOf), 0, 110, known).steps.map(s => (s.t - T) / MIN);
  assert.deepEqual([at(T + HOUR, T + 2 * HOUR), at(T + 10 * MIN, T + 2 * HOUR), at(T + 3 * HOUR, T + 2 * HOUR)], [[30, 60], [30, 30], [30, 120]]);
});

test('a position found closed by a look is drawn closed, at the price of the chart then; until that is known its line ends level and its box names no price', () => {
  setUnits('coin'); setTimeZone('utc');
  try {
    const shut = life({ t: T - 5 * HOUR, first: 100, entry: 100, coins0: 2, coins: 2, most: 2, exact: true, end: { from: T, to: T + 20 * MIN, price: null } }), say = (price: number | null): string[] => texts(lifeLines(shut, { now: T + HOUR, price, trader: '', held: null }));
    assert.deepEqual(say(98), ['▲ Long · 2 BTC · closed', 'Price move: ≈ 2.0% against it', 'Held for: 5 h 10 min', 'Closed between: Jan 5 12:00 and 12:20', 'Average entry: 100 · price then 98']);
    assert.deepEqual(say(null), ['▲ Long · 2 BTC · closed', 'Held for: 5 h 10 min', 'Closed between: Jan 5 12:00 and 12:20', 'Average entry: 100']);
    assert.deepEqual([98, null].map(price => { const path = lifePath(shut, { t: T + HOUR, price, now: false }); return [path.end, path.points.at(-1)]; }), [['closed', { t: T + 10 * MIN, p: 98 }], ['known', { t: T + 10 * MIN, p: 100 }]], 'no cross at its entry while the price is being read');
    // Some time within five hours is neither a moment nor a price: no cross in the middle of them, and no figure made of it.
    const lost: Life = { ...shut, end: { from: T, to: T + 5 * HOUR, price: 98 } }, path = lifePath(lost, { t: T + 6 * HOUR, price: 98, now: false });
    assert.deepEqual(texts(lifeLines(lost, { now: T + 6 * HOUR, price: 98, trader: '', held: null })), ['▲ Long · 2 BTC · closed', 'Closed between: Jan 5 12:00 and 17:00', 'Average entry: 100']);
    assert.deepEqual([path.end, path.points.at(-1)], ['known', { t: T, p: 100 }], 'to where it was last open');
  } finally { setUnits('usd'); setTimeZone('local'); }
});

test('a position whose group, or whose largest size, comes a moment later is drawn again', async () => {
  let now = T;
  const answers: Record<string, unknown> = {}, orders = new LiveOrders(reads(answers, { now: () => now })), told = async (o: Parameters<typeof position>[3]): Promise<number> => {
    now += 11_000; answers['positions-live.json'] = live({ at: now, positions: [position(1, T - MIN, 100, o)] }); orders.want(T - HOUR, now); await wait(); return orders.version;
  };
  const first = await told({ band: -1 });
  assert.equal(orders.positions[0]!.band, -1);
  assert.equal(await told({ band: 2 }), first + 1);
  assert.equal(orders.positions[0]!.band, 2);
  assert.equal(await told({ band: 2 }), first + 1);
  assert.equal(await told({ band: 2, most: 5 }), first + 2);
});

const wait = async (): Promise<void> => { for (let i = 0; i < 8; i++) await Promise.resolve(); await new Promise(r => setTimeout(r, 0)); };
/** The stand-in on this computer: what `answers` hold, by the file's name. */
function reads(answers: Record<string, unknown>, o: { now: () => number; asked?: string[]; listed?: { lives: readonly string[]; today: string | null } | null | (() => { lives: readonly string[]; today: string | null }); pass?: string | null; refused?: string[] }): LivesReads {
  return new LivesReads({
    pass: () => o.pass === undefined ? 'a-pass' : o.pass, urls: () => livesUrls('https://levels.test/v1/btc/liquidations.json'), listed: () => o.listed === undefined ? { lives: ['2026-01-05'], today: null } : typeof o.listed === 'function' ? o.listed() : o.listed, now: o.now, refused: pass => { o.refused?.push(pass); },
    fetch: url => { const name = url.replace('https://levels.test/v1/plus/btc/', ''); o.asked?.push(name); const body = answers[name]; return Promise.resolve(body === 403 ? { status: 403, body: { error: 'plus_required' } } : body === undefined ? { status: 404, body: null } : { status: 200, body }); },
  });
}

test('only the days in view that the service lists are asked for; a service without them is asked nothing', async () => {
  const asked: string[] = [], now = DAY + 2 * DAY_MS, answers = { 'positions-lives/2026-01-05.json': file([row(1, 10, 100)]), 'positions-lives-since.json': since({}) };
  const source = new LivesSource(reads(answers, { now: () => now, asked })), d = dots([[10, 100, 100, 1]]);
  assert.equal(source.of(d), null);
  source.want(DAY - 3 * DAY_MS, now); await wait();
  assert.deepEqual(asked.sort(), ['positions-lives-since.json', 'positions-lives/2026-01-05.json']);
  assert.ok(source.version > 0);
  assert.equal(source.of(d)!.drawn.n, 1);
  assert.equal(source.of(d), source.of(d), 'worked out once');
  assert.equal(longerThan(source.held, 9 * MIN), 4);
  source.want(DAY - 3 * DAY_MS, now); await wait();
  assert.equal(asked.length, 2, 'held, and not asked for again');
  let told = 0; const stop = source.listen(() => { told++; });
  source.want(DAY - (LIVES_DAYS + 3) * DAY_MS, now);
  assert.equal(source.of(d), null, 'a view too wide draws its dots as they were');
  assert.equal(told, 0, 'nobody is told in the middle of a drawing');
  await Promise.resolve();
  assert.equal(told, 1, 'the panel beside the map is told after it');
  source.want(DAY - (LIVES_DAYS + 3) * DAY_MS, now); await Promise.resolve();
  assert.equal(told, 1, 'once: another drawing as wide says nothing'); stop();
  const none: string[] = [], old = reads(answers, { now: () => now, asked: none, listed: null }), plain = new LivesSource(old), orders = new LiveOrders(old);
  plain.want(DAY, now); orders.want(DAY, now); await wait();
  assert.deepEqual(none, []);
});

test('a refused pass asks for nothing more', async () => {
  const asked: string[] = [], refused: string[] = [], r = reads({ 'positions-lives-since.json': 403, 'positions-lives/2026-01-05.json': 403 }, { now: () => DAY + DAY_MS, asked, refused }), source = new LivesSource(r);
  source.want(DAY, DAY + DAY_MS); await wait();
  const n = asked.length;
  source.want(DAY, DAY + DAY_MS); await wait();
  assert.equal(asked.length, n);
  assert.ok(refused.length >= 1 && refused.every(p => p === 'a-pass'));
});

const trade = (t: number, usd: number): { t: number; side: 'buy' | 'sell'; usd: number; price: number } => ({ t, side: 'buy', usd, price: 100 });
test('a trade finds its order by its moment, side and worth, and one only just made waits for it', async () => {
  let now = T;
  const answers: Record<string, unknown> = { 'positions-live.json': live({ at: T - 1_000, orders: [[T - 5_000, 1, 50_000, 100, 0, 1, 0, 7], [T - 5_000, 1, 90_000, 100, 3, 0, 6, 0]], positions: [position(7, T - 5_000, 100)] }) }, orders = new LiveOrders(reads(answers, { now: () => now }));
  assert.equal(orders.waits(trade(T, 90_000)), false, 'nothing is told apart yet');
  orders.want(T - HOUR, T + MIN); await wait();
  assert.equal(orders.labelOf({ t: T - 5_000, side: 'buy', usd: 50_010, price: 100 })?.did, 'opened');
  assert.equal(orders.labelOf({ t: T - 5_000, side: 'buy', usd: 90_000, price: 100 })?.did, 'closed');
  assert.equal(orders.labelOf({ t: T - 5_000, side: 'buy', usd: 70_000, price: 100 }), null, 'of no such worth');
  assert.equal(orders.labelOf({ t: T - 5_000, side: 'buy', usd: 90_000, price: 100.1 }), null, 'of that worth at another price: another order of the block');
  assert.equal(orders.labelOf({ t: T - 5_000, side: 'sell', usd: 50_000, price: 100 }), null);
  assert.equal(orders.waits(trade(T - 2_000, 90_000)), true);
  assert.equal(orders.waits(trade(T - 5_000, 50_000)), false, 'told already');
  assert.equal(orders.waits(trade(T - 2_000, 24_000)), false, 'too small to be told apart');
  assert.equal(orders.waits(trade(T - 60_000, 90_000)), false, 'too long ago');
  const young = new LiveOrders(reads({ 'positions-live.json': { ...live({ at: T - 1_000 }) as object, since: T - 1_500 } }, { now: () => now }));
  young.want(T - HOUR, T + MIN); await wait();
  assert.deepEqual([young.waits(trade(T - 1_200, 90_000)), young.waits(trade(T - 2_000, 90_000))], [true, false], 'of before anything was told apart');
  const again = new LiveOrders(reads({ 'positions-live.json': live({ at: T - 1_000, holes: [[0, T - 1_500]] }) }, { now: () => now }));
  again.want(T - HOUR, T + MIN); await wait();
  assert.deepEqual([again.waits(trade(T - 1_200, 90_000)), again.waits(trade(T - 2_000, 90_000))], [true, false], 'nor of before it started again, its earlier days still told');
  const version = orders.version;
  now += 11_000; answers['positions-live.json'] = live({ at: T + 10_000, orders: [[T - 5_000, 1, 50_000, 100, 0, 1, 0, 7], [T - 5_000, 1, 90_000, 100, 3, 0, 6, 0]], positions: [position(7, T - 5_000, 100)] });
  orders.want(T - HOUR, now); await wait();
  assert.equal(orders.version, version, 'a file that says nothing new draws nothing again');
  assert.equal(orders.at, T + 10_000);
  now += 11_000; answers['positions-live.json'] = live({ at: T + 20_000, positions: [position(7, T - 5_000, 100, { end: [T + 12_000, T + 12_000], endPrice: 105 })] });
  orders.want(T - HOUR, now); await wait();
  assert.equal(orders.version, version + 1);
  assert.equal(orders.positionOf(7)?.end?.price, 105);
  now += 120_000;
  assert.equal(orders.waits(trade(now - 1_000, 90_000)), false, 'the file has stopped moving: no label is promised');
});

test('the stand-in for the files is another server of this computer, on a page of this computer, and nothing else', () => {
  assert.equal(livesPreview('?lives=http://127.0.0.1:8793', '127.0.0.1')?.since, 'http://127.0.0.1:8793/positions-lives-since.json');
  assert.equal(livesPreview('?lives=http://127.0.0.1:8793/', 'localhost')?.liveDay('2026-01-05'), 'http://127.0.0.1:8793/positions-live/2026-01-05.json');
  assert.equal(livesPreview('?lives=http://127.0.0.1:8793', 'liquiditymapper.com'), null);
  for (const url of ['https://example.com', 'http://example.com:8793', 'http://127.0.0.1.example.com', 'javascript:alert(1)', '']) assert.equal(livesPreview(`?lives=${encodeURIComponent(url)}`, '127.0.0.1'), null, url);
  assert.equal(livesPreview('', '127.0.0.1'), null);
});

const life = (o: Partial<Life> = {}): Life => ({ t: DAY, first: 100, entry: 100, side: 1, coins0: 1, coins: 1, most: 1, steps: [], end: null, exact: false, asOf: T, ...o });

test('the line goes along the entry, steps where adding moved it, and ends at the price: now, or where it closed', () => {
  const open = lifePath(life({ entry: 104, steps: [{ t: DAY + HOUR, entry: 104, coins: 2 }] }), { t: T, price: 110, now: true });
  assert.deepEqual(open.points.map(p => [(p.t - DAY) / HOUR, p.p]), [[0, 100], [1, 100], [1, 104], [12, 104], [12, 110]]);
  assert.deepEqual([open.adds, open.end], [[2], 'open']);
  const closed = lifePath(life({ end: { from: DAY + 4.5 * HOUR, to: DAY + 5.5 * HOUR, price: 95 } }), { t: T, price: 110, now: true });
  assert.deepEqual(closed.points.map(p => [(p.t - DAY) / HOUR, p.p]), [[0, 100], [5, 100], [5, 95]], 'the middle between the two checks');
  assert.equal(closed.end, 'closed');
  assert.deepEqual(lifePath(life(), { t: T, price: null, now: true }).points.map(p => p.p), [100, 100], 'no price yet: level to now');
  assert.equal(lifePath(life(), { t: T, price: 101, now: false }).end, 'known');
});

test('a line is cut at the plot\'s edge, told as gone on, and drawn by its length', () => {
  assert.deepEqual(clipPath([[0, 0], [10, 0], [10, 5]], 0, 8), { px: [[0, 0], [8, 0]], cut: true, from: 0 });
  assert.deepEqual(clipPath([[0, 0], [10, 0]], 0, 10), { px: [[0, 0], [10, 0]], cut: false, from: 0 });
  assert.deepEqual(clipPath([[-90, 0], [-50, 0], [-50, 4], [10, 4], [10, 9]], 0, 20), { px: [[0, 4], [10, 4], [10, 9]], cut: false, from: 2 }, 'one that began before the view comes in at its edge, on its own level');
  assert.deepEqual(clipPath([[-90, 0], [-50, 0]], 0, 20), { px: [[0, 0]], cut: false, from: 1 });
  assert.deepEqual(traceOf([[0, 0], [10, 0], [10, 10]], 0.75), { px: [[0, 0], [10, 0], [10, 5]], reached: 2 });
  assert.equal(traceOf([[0, 0], [10, 0], [10, 10]], 1).reached, 3);
  const run = lifeRun(lifePath(life(), { t: T, price: 110, now: true }), { x: 0, y: 100, r: 5, ink: '#000' }, t => (t - DAY) / HOUR * 10, p => 200 - p, 1_000, 400);
  assert.deepEqual(run.px, [[7, 100], [120, 100], [120, 90]], 'from the circle\'s rim');
  assert.equal(run.cut, false);
  assert.equal(lifeRun(lifePath(life(), { t: T, price: 110, now: true }), { x: 0, y: 100, r: 5, ink: '#000' }, t => (t - DAY) / HOUR * 10, p => 200 - p, 60, 400).cut, true);
  // Opened long before the view: what is in view is drawn at once, not after the stretch that is not, and its adds keep their places.
  const old = lifeRun(lifePath(life({ entry: 98, steps: [{ t: DAY + HOUR, entry: 104, coins: 2 }, { t: DAY + 11 * HOUR, entry: 98, coins: 3 }] }), { t: T, price: 110, now: true }), { x: -10_000, y: 100, r: 5, ink: '#000' }, t => (t - DAY) / HOUR * 1_000 - 10_900, p => 200 - p, 2_000, 400);
  assert.deepEqual([old.px, old.adds], [[[0, 96], [100, 96], [100, 102], [1_100, 102], [1_100, 90]], [2]]);
  const level = lifeRun(lifePath(life({ first: 101, entry: 101 }), { t: T, price: 110, now: true }), { x: 0, y: 100, r: 5, ink: '#000' }, t => (t - DAY) / HOUR * 10, p => 200 - p, 1_000, 400);
  assert.deepEqual(level.px[0]![1], level.px[1]![1], 'the first stretch is level, though the bubble stands a little off the entry');
  assert.equal(runAt(RUN_WAIT_MS, false), 0);
  assert.equal(runAt(RUN_WAIT_MS + RUN_MS, false), 1);
  assert.equal(runAt(0, true), 1, 'with reduced motion it is there at once');
});

test('how long something lasted, in two units at most', () => {
  assert.deepEqual([40_000, 12 * MIN, 4 * HOUR + 50 * MIN, 5 * HOUR, 39 * HOUR, 48 * HOUR, 12 * DAY_MS].map(lastedText), ['40 s', '12 min', '4 h 50 min', '5 h', '1 d 15 h', '2 days', '12 days']);
});

test('the box of a position says what it made, how long it was held, its entry and its trader, and nothing of its account', () => {
  setUnits('coin'); setTimeZone('utc');
  try {
    const held = [1, 2, 4, 8, 16, 32, 64, 128, 256];
    const open = lifeLines(life({ t: T - 39 * HOUR, first: 47_477, entry: 47_598, coins0: 0.971, coins: 1.24, most: 1.24, steps: [{ t: T - 30 * HOUR, entry: 47_598, coins: 1.24 }] }), { now: T, price: 48_120, trader: 'Made $10K–$100K', held });
    assert.deepEqual(texts(open), ['▲ Long · 1.24 BTC · still open', 'Profit now: ≈ +$647 · +1.1%', 'Open for: 1 d 15 h · longer than 9 in 10', 'Average entry: 47,598 · first 47,477', 'Size: started at 0.971 BTC, added once', 'Trader: Made $10K–$100K']);
    const closed = lifeLines(life({ t: T - 5 * HOUR, side: -1, first: 47_935, entry: 47_935, coins0: 2.1, coins: 0, most: 2.1, end: { from: T, to: T + 27 * MIN, price: 47_569 } }), { now: T + DAY_MS, price: 47_569, trader: 'Lost $1M or more', held });
    assert.deepEqual(texts(closed), ['▼ Short · 2.1 BTC · closed', 'Price move: ≈ +0.8% in its favour', 'Held for: 5 h 14 min', 'Closed between: Jan 5 12:00 and 12:27', 'Average entry: 47,935 · price then 47,569', 'Trader: Lost $1M or more']);
    assert.ok(!texts(closed).some(l => /\$\d/.test(l.replace(/Trader.*/, ''))), 'never dollars made: how it was closed is not known');
    const stale = life({ asOf: T - 3 * HOUR, first: 100, entry: 100 });
    assert.ok(isStale(stale, T) && !isStale(life(), T));
    assert.ok(texts(lifeLines(stale, { now: T, price: 99, trader: '', held }))[0]!.endsWith('open then'));
    assert.ok(texts(lifeLines(stale, { now: T, price: 99, trader: '', held })).some(l => l.startsWith('Loss then: ≈ −$1 · −1.0%')));
    for (const lines of [open, closed]) assert.ok(!/wallet|account|leverage|liquidation/i.test(texts(lines).join()), 'nothing of its account');
  } finally { setUnits('usd'); setTimeZone('local'); }
});

test('the box of a trade says what its order did to which side, its trader, and what becomes of its circle', () => {
  setUnits('coin'); setTimeZone('utc');
  const order: LiveOrder = { t: T, side: 1, usd: 650_000, price: 47_656, did: 'opened', long: true, band: 0, position: 7, traders: 1 };
  const at = { now: T + 14_000, unchecked: true, circle: true, venue: 'hyperliquid:BTC-PERP' }, done = { ...at, unchecked: false };
  try {
    assert.deepEqual(texts(orderLines(order, at)), ['▲ Opened a long · 13.6 BTC', 'Trader: Made $1M+', 'Opened: 14 s ago · at 47,656', 'Next check: confirms it']);
    const closes = orderLines({ ...order, did: 'closed', long: false }, done);
    assert.deepEqual([closes[0]!.text, closes[0]!.color], ['▲ Closed a short · 13.6 BTC', 'below'], 'a short bought back: the buying side\'s colour');
    assert.ok(texts(closes).includes('Its circle: ends here'));
    assert.ok(!texts(orderLines({ ...order, did: 'closed', long: false, position: 0 }, { ...done, circle: false })).some(l => l.startsWith('Its circle')), 'a position with no circle here');
    assert.equal(orderLines({ ...order, side: -1, did: 'closed', long: true }, done)[0]!.color, 'above');
  } finally { setUnits('usd'); setTimeZone('local'); }
});

test('the box of a circle whose line runs on from it goes where it covers neither the line nor the circle, never over the map\'s buttons', () => {
  const bounds = { x0: 0, y0: 40, x1: 1_000, y1: 600 }, box = { w: 300, h: 120 };
  const clear = (at: { x: number; y: number }, line: [number, number][]): boolean => line.every(([x, y], i) => {
    if (!i) return true;
    const [a, b] = line[i - 1]!;
    for (let k = 0; k <= 200; k++) { const px = a + (x - a) * k / 200, py = b + (y - b) * k / 200; if (px > at.x && px < at.x + box.w && py > at.y && py < at.y + box.h) return false; }
    return true;
  });
  const down: [number, number][] = [[400, 300], [700, 300], [700, 450]], up: [number, number][] = [[400, 300], [500, 300], [500, 200], [900, 200]];
  assert.deepEqual(besideRing({ x: 400, y: 300, r: 10, over: true }, box, bounds, down), { x: 404, y: 156 }, 'over it: the line goes down');
  const under = besideRing({ x: 400, y: 300, r: 10, over: true }, box, bounds, up);
  assert.ok(under.y > 300 && clear(under, up), 'the line steps up through where the box would stand: under it');
  const high: [number, number][] = [[400, 60], [700, 60], [700, 450]], beside = besideRing({ x: 400, y: 60, r: 10, over: true }, box, bounds, high);
  assert.ok(beside.y >= bounds.y0 && clear(beside, high), 'no room over it: clear of the line all the same');
  const right = besideRing({ x: 900, y: 300, r: 10, over: true }, box, bounds, [[900, 300], [980, 300]]);
  assert.ok(right.x + box.w <= bounds.x1, 'kept in the plot');
  const stepped: [number, number][] = [[418, 300], [700, 300], [700, 297], [900, 297], [900, 450]], off = besideRing({ x: 400, y: 300, r: 10, over: true }, box, bounds, stepped);
  assert.ok(297 - 13 - 6 - 2 >= off.y + box.h || off.y > 300, `clear of the word by its step: ${JSON.stringify(off)}`);
  // Right under the legend, its line down through where the box would stand under it: past the line's far end, off the legend's keys.
  const short: [number, number][] = [[240, 260], [375, 260], [375, 400]], legend = { right: 700, bottom: 180 }, past = besideRing({ x: 240, y: 260, r: 10, over: true }, box, bounds, short, legend);
  assert.ok(past.y >= legend.bottom && clear(past, short), 'off the legend and off the line');
  assert.deepEqual(besideRing({ x: 400, y: 300, r: 10, over: true }, box, bounds, down, { right: 300, bottom: 180 }), { x: 404, y: 156 }, 'a legend that ends before the box changes nothing');
});

test('a closed position against its trader says so in words alone, and one that closed where it stood says no side', () => {
  const said = (price: number): string => texts(lifeLines(life({ t: T, first: 100, entry: 100, coins0: 1, coins: 0, most: 1, end: { from: T + HOUR, to: T + HOUR, price } }), { now: T + DAY_MS, price: null, trader: '', held: null }))[1]!;
  assert.equal(said(99), 'Price move: ≈ 1.0% against it');
  assert.equal(said(101), 'Price move: ≈ +1.0% in its favour');
  assert.equal(said(100), 'Price move: ≈ 0.0%');
});

test('a label that comes in draws the positions the trades told again and not the days: a hitch every few seconds with weeks of circles in view', () => {
  const day = dots([[10, 50, 60_000, 1], [12 * 60 + 8, 100, 100, 1], [12 * 60 + 30, 70, 80_000, -1]]), orders = { version: 1, at: T + HOUR, positions: [] as readonly LivePosition[], listen: () => () => {}, want: () => {}, labelOf: () => null, positionOf: () => null, knownTo: () => Infinity, lifeOf: (p: LivePosition) => liveLife(p, T + HOUR) };
  const told = (...rows: unknown[]): readonly LivePosition[] => parseLiveOrders(live({ positions: rows }))!.positions;
  const source = { version: 1, days: () => [{ totals: { day: '2026-01-05', blocks: [] }, dots: day }], today: null, listen: () => () => {}, want: () => {} };
  const env = { tiers: () => true, service: () => true, phone: () => false, ent: () => 10, coin: () => 'BTC', replay: () => false };
  const positions = new Positions(env as unknown as PositionsEnv, new PositionsPrefs({ getItem: () => null, setItem: () => {} } as unknown as Storage), source as unknown as PositionsSource, null, orders as unknown as LiveOrders);
  positions.prefs.set({ group: 'all' });
  const drawn: { days: string | number; n: number; fresh: string | number | null; told: number }[] = [];
  Object.defineProperty(positions, 'drawn', { get: () => true });
  positions.layer.prepare = () => {}; positions.layer.paint = (_, o) => { drawn.push({ days: o.version, n: o.sets.reduce((a, d) => a + d.n, 0), fresh: o.fresh?.version ?? null, told: o.fresh?.sets.reduce((a, d) => a + d.n, 0) ?? 0 }); };
  const draw = (): (typeof drawn)[number] => { positions.paintOnMap({} as CanvasRenderingContext2D, { t0: DAY, t1: DAY + DAY_MS, p0: 0, p1: 1_000 }, 800, 400, 1); return drawn.at(-1)!; };
  const none = draw();
  assert.deepEqual([none.n, none.told, none.fresh], [3, 0, null]);
  orders.positions = told(position(1, T + 3 * HOUR, 300)); orders.version++;
  const one = draw();
  assert.deepEqual([one.n, one.told, one.days], [3, 1, none.days], 'a position no check has found: the days as they were');
  orders.positions = told(position(1, T + 3 * HOUR, 300), position(2, T, 100, { band: 2 })); orders.version++;
  const found = draw();
  assert.deepEqual([found.n, found.told], [2, 2], 'one a check found too: its dot gives way');
  assert.notEqual(found.days, one.days, 'the day it is taken from is drawn again');
  orders.positions = told(position(1, T + 3 * HOUR, 300), position(2, T, 100, { band: 2, coins: 3 }), position(3, T + 4 * HOUR, 400)); orders.version++;
  const more = draw();
  assert.deepEqual([more.n, more.told, more.days], [2, 3, found.days], 'and not again while the same dots give way');
  assert.notEqual(more.fresh, found.fresh);
});

test('which of two orders of one block a trade is: by worth and price, and neither where they cannot be told apart', () => {
  const o = (usd: number, price: number, more: Partial<LiveOrder> = {}): LiveOrder => ({ t: T, side: 1, usd, price, did: 'opened', long: true, band: 1, position: 1, traders: 1, ...more });
  const nearest = (...a: Parameters<typeof nearestWorth>): LiveOrder | null => { const found = nearestWorth(...a); assert.notEqual(found, 'unsure'); return found as LiveOrder | null; };
  assert.equal(nearest([o(50_000, 100), o(50_010, 100.1, { position: 2 })], 50_008, 100.1)?.position, 2, 'the nearest price, of one worth');
  assert.equal(nearestWorth([o(50_000, 100), o(50_000, 100, { position: 2, band: 6 })], 50_000, 100), 'unsure', 'equal orders of two traders');
  assert.equal(nearest([o(50_000, 100, { did: 'closed', position: 0 }), o(50_000, 100, { did: 'closed', position: 0 })], 50_000, 100)?.did, 'closed', 'two that say the same');
  assert.equal(nearest([o(50_000, 100), o(50_000, 100, { position: 2 }), o(49_990, 100, { position: 3 })], 49_990, 100)?.position, 3);
});

test('a service that says which circle of the checks a position is, is taken at its word alone', () => {
  const told = (rows: [unknown[], number][]): LivePosition[] => parseLiveOrders({ ...live({ positions: rows.map(([r, life]) => [...r, life]) }) as object, position: [...POSITION, 'life'] })!.positions;
  // Rows 11 to 13: the first of another price, size and group than the position said to be it (added to since), the second just like the one no check has seen.
  const day = livedDay(dots([]), parseLives(file([row(11, 12 * 60 + 8, 140, { coins: 9, most: 9 }), row(12, 12 * 60 + 8, 100), row(13, 12 * 60 + 9, 100, { long: 0 })]))!, null).drawn;
  const p = told([[position(1, T, 100, { band: 6, coins: 9 }), 11], [position(2, T, 100), 0], [position(3, T, 100, { long: 0, until: T + HOUR }), 13], [position(4, T, 100, { band: 2 }), 99]]), next = DAY + DAY_MS;
  assert.deepEqual(p.map(q => q.life), [11, 0, 13, 99]);
  const { gives, later } = seenTwice(p, [day], q => q.until || Infinity), at = [...day.lifeId!].indexOf(11);
  assert.deepEqual([...gives].map(([d, m]) => [d === day, [...m].map(([i, id]) => [day.lifeId![i], id])]), [[true, [[11, 1], [13, 3]]]], 'by its number, never by its looks; one whose circle is not held yet stands alone');
  assert.deepEqual([...later.keys()], day.anchor.asOf > T + HOUR ? [3] : []);
  // The day's file of followed positions is still to come, or its dots are of a later check than that: those without a number are paired by their looks, so nothing shows twice meanwhile.
  const plain = dots([[12 * 60 + 8, 100, 100, 1]]), paired = (d: PositionsDots): (number | undefined)[] => [...seenTwice(p, [d]).gives.get(d) ?? []].flat();
  assert.deepEqual(paired(plain), [0, 4], 'the one a check has seen, never the one none has');
  assert.deepEqual(paired({ ...plain, lifeId: Float64Array.of(0) }), [0, 4]);
  assert.deepEqual(paired({ ...plain, lifeId: Float64Array.of(12) }), [], 'another\'s number: another position');
  assert.equal(livedDay(dots([], next), parseLives(file([], next))!, parseSince(since({}, { asOf: next + 3 * HOUR, from: DAY + 10 * MIN }))!).drawn.checked, next + 3 * HOUR, 'the last check that followed them');
  const left = dotsFrom(day, 0, new Set([at]));
  assert.deepEqual([...left.lifeId!], [12, 13], 'each circle keeps its number');
});

test('where the service does not say, two circles are never one by price alone: the size, the group and the moment it closed speak too, and no circle is given twice', () => {
  const at = 12 * 60 + 10, check = (rows: Parameters<typeof dots>[0], o: { coins?: number[]; band?: number[] } = {}): PositionsDots => {
    const d = dots(rows), coins = o.coins;
    return { ...d, band: Int8Array.from(o.band ?? rows.map(() => 2)), ...(coins ? { life: (i: number) => life({ t: d.t[i]!, coins0: coins[i]!, coins: coins[i]! }) } : {}) };
  };
  const of = (rows: unknown[], d: PositionsDots): { gives: (readonly [number, number])[]; later: number } => { const s = seenTwice(parseLiveOrders(live({ positions: rows }))!.positions, [d], () => Infinity); return { gives: [...s.gives.get(d) ?? []], later: s.later.size }; };
  // A round price: the one of the same size, though another stands before it.
  assert.deepEqual(of([position(1, T, 100, { band: 2, coins: 3 })], check([[at, 100, 900, 1], [at, 100, 300, 1]], { coins: [9, 3] })).gives, [[1, 1]]);
  assert.deepEqual(of([position(1, T, 100, { band: 2, coins: 3 })], check([[at, 100, 900, 1]], { coins: [9] })).gives, [], 'more than it ever held');
  assert.deepEqual(of([position(1, T, 100, { band: 6 })], check([[at, 100, 100, 1]])).gives, [], 'a trader far from its group');
  assert.deepEqual(of([position(1, T, 100, { band: 3 })], check([[at, 100, 100, 1]])).gives, [[0, 1]], 'one group apart: the two are read at different moments');
  assert.deepEqual(of([position(1, T, 100, { band: 2, end: [T + 2 * MIN, T + 2 * MIN], endPrice: 101 })], check([[at, 100, 100, 1]])).gives, [], 'closed before that check');
  // Added to by less than a step before the check found it: its size says so.
  assert.deepEqual(of([position(1, T, 100, { band: 2, coins: 2 })], check([[at, 100.02, 200, 1]], { coins: [2] })).gives, [[0, 1]]);
  assert.deepEqual(of([position(1, T, 100, { band: 2, coins: 2 })], check([[at, 100.02, 130, 1]], { coins: [1.3] })).gives, [], 'near in price alone');
  // Two at one price, one of them no longer followed here: the check's stands for one of them.
  const two = of([position(1, T, 100, { band: 2, until: T + MIN }), position(2, T + 1_000, 100, { band: 2 })], check([[at, 100, 100, 1]]));
  assert.equal(two.gives.length, 1, 'one circle of a check stands for one position');
});

test('a position no longer followed here says so at once, and one no check found since is drawn as closed', () => {
  const p = parseLiveOrders(live({ positions: [position(1, T, 100, { until: T + 2 * MIN }), position(2, T, 100)] }))!.positions, lifeOf = (q: LivePosition): Life => liveLife(q, T + HOUR);
  assert.equal(isStale(lifeOf(p[0]!), T + 3 * MIN), true, 'nothing is known after that');
  assert.equal(isStale(lifeOf(p[1]!), T + HOUR + MIN), false);
  assert.equal(isStale(lifeOf(p[1]!), T + HOUR + 11 * MIN), true, 'what the trades tell is read again within minutes');
  const drawn = (checkedTo: number, counted = new Map<number, number>(), of = p): number[] => [...liveDots(of, { at: T + HOUR, checkedTo: () => checkedTo, counted, lifeOf })!.gone!];
  assert.deepEqual(drawn(T + MIN), [0, 0], 'no check since');
  assert.deepEqual(drawn(T + 30 * MIN), [1, 0], 'a check since has not found it');
  assert.deepEqual(drawn(T + 30 * MIN, new Map([[1, 100]])), [0, 0], 'a check has found it: what that day\'s file says is still to come');
  assert.deepEqual(drawn(T + 30 * MIN, undefined, p.map(q => ({ ...q, life: 5 }))), [0, 0], 'nor where the service says that one has');
});

test('a position is known to its own file\'s moment, and to the last half hour\'s where that would hold any change', async () => {
  let now = T;
  const tail = (at: number, rows: unknown[] = []): unknown => live({ at, positions: rows }), day = (at: number, rows: unknown[]): unknown => live({ at, day: '2026-01-05', positions: rows });
  const answers: Record<string, unknown> = { 'positions-live.json': tail(T - 1_000), 'positions-live/2026-01-05.json': day(T - 5 * MIN, [position(1, T - 3 * HOUR, 100), position(2, T - 2 * HOUR, 100)]) }, orders = new LiveOrders(reads(answers, { now: () => now }));
  const look = async (t1 = now): Promise<void> => { orders.want(DAY, t1); await wait(); orders.want(DAY, t1); await wait(); };
  await look();
  const one = orders.positionOf(1)!, version = orders.version;
  assert.equal(orders.knownTo(one), T - 1_000, 'not in the last half hour, which began before its file was written: unchanged in it');
  now = T + HOUR; answers['positions-live.json'] = tail(now - 1_000);
  orders.want(DAY, now); // the day's file is asked for again too, and is the same
  await wait();
  assert.equal(orders.knownTo(one), T - 5 * MIN, 'the two do not meet: known to its own file alone');
  now += 5 * MIN; answers['positions-live/2026-01-05.json'] = day(now - 1_000, [position(1, T - 3 * HOUR, 100), position(2, T - 2 * HOUR, 100)]);
  orders.want(DAY, T - HOUR); await wait();
  assert.equal(orders.knownTo(one), now - 1_000, 'scrolled back: the day\'s file goes on telling');
  assert.equal(orders.version, version + 2, 'drawn again as what had gone stale is known again, though nothing moved');
  now += 5 * MIN; answers['positions-live/2026-01-05.json'] = day(now - 1_000, [position(1, T - 3 * HOUR, 100), position(2, T - 2 * HOUR, 100)]);
  orders.want(DAY, T - HOUR); await wait();
  assert.equal(orders.version, version + 2, 'and not with every reading');
  // Scrolled away for eleven minutes, and the file that comes is two minutes old itself, eight after the one before: what was drawn as no longer known is known again.
  now += 10 * MIN; answers['positions-live/2026-01-05.json'] = day(now - 2 * MIN, [position(1, T - 3 * HOUR, 100), position(2, T - 2 * HOUR, 100)]);
  orders.want(DAY, T - HOUR); await wait();
  assert.equal(orders.version, version + 3);
  now += 5 * MIN; answers['positions-live/2026-01-05.json'] = day(now - 20 * MIN, []);
  orders.want(DAY, T - HOUR); await wait();
  assert.ok(orders.positionOf(1), 'an older file of another edge never takes the place of a newer one');
  orders.want(DAY - (LIVES_DAYS + 3) * DAY_MS, now);
  assert.deepEqual([orders.positions.length, orders.positionOf(1), orders.labelOf({ t: T, side: 'buy', usd: 1, price: 1 })], [0, null, null], 'a view too wide holds none: all its circles are of one kind');
});

test('ten days back from now are eleven of the calendar: each is read once, and none is let go for another', async () => {
  const now = DAY + 12 * DAY_MS + 5 * HOUR, asked: string[] = [], names = Array.from({ length: 13 }, (_, i) => new Date(DAY + i * DAY_MS).toISOString().slice(0, 10));
  const answers: Record<string, unknown> = { 'positions-live.json': live({ at: now - 1_000 }), ...Object.fromEntries(names.map((d, i) => [`positions-live/${d}.json`, live({ at: now - 1_000, day: d, positions: [position(i + 1, DAY + i * DAY_MS + HOUR, 100)] })])) };
  const orders = new LiveOrders(reads(answers, { now: () => now, asked }));
  for (let i = 0; i < 30; i++) { orders.want(now - 20 * DAY_MS, now); await wait(); }
  assert.equal(asked.filter(a => a.startsWith('positions-live/')).length, 11);
  assert.equal(orders.positions.length, 11);
});

test('a new day takes the place of the one out of view, never of one in it', async () => {
  let now = DAY + 13 * DAY_MS - MIN;
  const asked: string[] = [], names = Array.from({ length: 15 }, (_, i) => new Date(DAY + i * DAY_MS).toISOString().slice(0, 10));
  const answers: Record<string, unknown> = { 'positions-live.json': live({ at: now - 1_000 }), ...Object.fromEntries(names.map(d => [`positions-live/${d}.json`, live({ at: now - 1_000, day: d })])) };
  const orders = new LiveOrders(reads(answers, { now: () => now, asked })), look = async (times: number): Promise<string[]> => { asked.length = 0; for (let i = 0; i < times; i++) { orders.want(now - 20 * DAY_MS, now); await wait(); } return asked.filter(a => a.startsWith('positions-live/')); };
  assert.equal((await look(30)).length, 11);
  now += 2 * MIN; // midnight has passed
  assert.deepEqual(await look(30), [`positions-live/${names[13]}.json`], 'the new day alone is read');
});

test('a day that makes room while another is read again takes its circles with it, though that other says nothing new', async () => {
  let now = DAY + 13 * DAY_MS - MIN;
  const names = Array.from({ length: 14 }, (_, i) => new Date(DAY + i * DAY_MS).toISOString().slice(0, 10)), day = (d: string): unknown => live({ at: now - 1_000, day: d, positions: d === names[2] ? [position(1, DAY + 2 * DAY_MS + HOUR, 100)] : [] });
  const answers: Record<string, unknown> = {}, put = (): void => { answers['positions-live.json'] = live({ at: now - 1_000 }); for (const d of names.slice(0, 13)) answers[`positions-live/${d}.json`] = day(d); };
  const orders = new LiveOrders(reads(answers, { now: () => now })), look = async (): Promise<void> => { for (let i = 0; i < 30; i++) { orders.want(now - 20 * DAY_MS, now); await wait(); } };
  put(); await look();
  assert.equal(orders.positions.length, 1);
  now += 2 * MIN; await look(); // the new day is not there yet: it holds a place
  assert.equal(orders.positions.length, 1);
  const was = orders.version, heard: boolean[] = [];
  orders.listen(said => { heard.push(said); });
  now += 4 * MIN; put(); await look();
  assert.deepEqual([orders.positions.length, orders.version > was, heard.includes(true)], [0, true, true]);
});

test('where the checks know of a later moment, a position is theirs to tell from there on, opened as the trades told it', () => {
  const closedSince = (asOf: number): PositionsDots => livedDay(dots([]), parseLives(file([row(5, 12 * 60 + 8, 104, { coins: 2, most: 2, gone: 13 * 60, last: 12 * 60 + 30, end: 90 })], asOf))!, null).drawn;
  const told = (o: Parameters<typeof position>[3]): LivePosition => parseLiveOrders({ ...live({ positions: [[...position(1, T, 100, o), 5]] }) as object, position: [...POSITION, 'life'] })!.positions[0]!;
  const p = told({ entry: 102, steps: [[T + MIN, 102, 2]], coins: 2 }), later = closedSince(T + 2 * HOUR);
  const since = (q: LivePosition, knownTo: number): number[] => { const s = seenTwice([q], [later], () => knownTo); return [s.gives.get(later)?.size ?? 0, s.later.size]; };
  assert.deepEqual(since(p, T + 3 * HOUR), [1, 0], 'the trades know better: still open');
  assert.deepEqual(since(p, T + HOUR), [1, 1], 'the trades\' files stopped: closed since, and still one circle');
  assert.deepEqual(since({ ...p, until: T + 3 * HOUR }, T + 3 * HOUR), [1, 0], 'followed to later than that check');
  assert.deepEqual(since(told({ end: [T + HOUR, T + HOUR], endPrice: 99 }), T), [1, 0], 'its close was seen');
  const whole = carriedOn({ ...p, until: T + 5 * MIN }, later.life!(0)!);
  assert.deepEqual([whole.t, whole.first, whole.coins0, whole.end?.price], [T, 100, 1, 90]);
  assert.deepEqual(whole.steps.map(s => [(s.t - T) / MIN, s.entry]), [[1, 102], [8, 104]], 'what was added while it was not followed, at the check that found it');
  const from = carriedOn({ ...p, until: T + HOUR }, later.life!(0)!);
  assert.deepEqual([from.entry, ...from.steps.map(s => [(s.t - T) / MIN, s.entry])], [104, [1, 102], [8, 104]], 'nor does its line stay behind its entry where the trades missed that');
  // Added to just before the trades stopped: the next check tells of the same add, at its own moment and a rounding apart. One add, not two; what comes after it is another.
  const found = { ...later.life!(0)!, t: T + 2 * MIN, first: 100, steps: [{ t: T + 30 * MIN, entry: Math.fround(102.004), coins: 2 }, { t: T + 60 * MIN, entry: 105, coins: 3 }], entry: 105 };
  assert.deepEqual(carriedOn({ ...p, until: T + 20 * MIN }, found).steps.map(s => [(s.t - T) / MIN, s.entry]), [[1, 102], [60, 105]]);
  // Seen at 12:05, added to at 12:10 and 12:22, followed to 12:23, found closed at 12:35: open until 12:23, at the entry the trades told last.
  const seen = told({ entry: 94, steps: [[T + 10 * MIN, 96, 2], [T + 22 * MIN, 94, 3]], coins: 3, until: T + 23 * MIN }), gone: Life = { ...later.life!(0)!, t: T + 5 * MIN, first: 100, entry: 100, coins: 1, most: 1, steps: [], end: { from: T + 5 * MIN, to: T + 35 * MIN, price: 97 } };
  const on = carriedOn(seen, gone), line = lifePath(on, { t: T + HOUR, price: null, now: false });
  assert.deepEqual([on.entry, on.most, (on.end!.from - T) / MIN, (on.end!.to - T) / MIN], [94, 3, 23, 35]);
  assert.deepEqual([line.adds.length, line.points.at(-1)], [2, { t: T + 29 * MIN, p: 97 }]);
  assert.ok(texts(lifeLines(on, { now: T + HOUR, price: null, trader: '', held: null }))[1]!.includes('in its favour'), 'as its line goes');
  assert.equal(carriedOn(seen, { ...gone, entry: 95, end: { ...gone.end!, from: T + 30 * MIN } }).entry, 95, 'seen open since: the check\'s own');
  // Its close was missed here and it was followed to 12:40, when a check had it gone at 12:35: closed between that check and the one before, or the last add in between; never at 12:35 sharp.
  const missed = (o: Parameters<typeof position>[3], end: { from: number; to: number; price: number } = gone.end as { from: number; to: number; price: number }): unknown[] => { const c = carriedOn(told({ ...o, until: T + 40 * MIN }), { ...gone, end }); return [c.entry, (c.end!.from - T) / MIN, (c.end!.to - T) / MIN, c.steps.length]; };
  assert.deepEqual(missed({}), [100, 5, 35, 0]);
  assert.deepEqual(missed({ entry: 94, steps: [[T + 10 * MIN, 96, 2], [T + 22 * MIN, 94, 3]], coins: 3 }), [94, 22, 35, 2]);
  assert.deepEqual(missed({ entry: 94, steps: [[T + 10 * MIN, 96, 2], [T + 36 * MIN, 94, 3]], coins: 3 }), [96, 10, 35, 1], 'what came after that check is not of it');
  // An add the trades missed while they told of it: the line goes where the entry does, at the check that found it or their own last add after that.
  const checked = (o: Parameters<typeof position>[3], l: Partial<Life>): unknown[] => { const c = carriedOn(told({ ...o, until: T + 40 * MIN }), { ...gone, steps: [{ t: T + 20 * MIN, entry: 90, coins: 4 }], entry: 90, ...l }); return [c.entry, ...c.steps.map(s => [(s.t - T) / MIN, s.entry])]; };
  const late = { end: { from: T + 50 * MIN, to: T + 80 * MIN, price: 97 } };
  assert.deepEqual([checked({}, late), checked({}, { end: null })], [[90, [20, 90]], [90, [20, 90]]]);
  assert.deepEqual(checked({ entry: 96, steps: [[T + 22 * MIN, 96, 2]] }, late), [90, [22, 96], [22, 90]]);
  assert.deepEqual(checked({}, { end: { from: T + 30 * MIN, to: T + 35 * MIN, price: 97 } }), [90, [20, 90]], 'and where they missed its close too');
  assert.equal(carriedOn(told({ until: T + 40 * MIN }), { ...gone, steps: [], end: { from: T - 2 * MIN, to: T + 30 * MIN, price: 97 } }).end!.from, T, 'a check\'s moment is told a little early: never closed before it opened');
  assert.equal(closedAt(carriedOn(told({ until: T + 4 * HOUR }), { ...gone, end: { from: T + 5 * MIN, to: T + 3 * HOUR, price: 97 } })), null, 'and where hours lie between them, no moment is made up');
});

test('the legend and the pointer go by what is in view and what is chosen, not by what was held a moment ago', () => {
  const first = dots([[60, 100, 100, 1]]), second: PositionsDots = { ...dots([[60, 100, 100, 1]]), day: '2026-01-06', dayStart: DAY + DAY_MS, t: Float64Array.from([DAY + DAY_MS + HOUR]) };
  const kept = livedDay(first, parseLives(file([row(1, 60, 100)]))!, null), source = { version: 1, days: () => [first, second].map(d => ({ totals: { day: d.day, blocks: [] }, dots: d })), today: null, listen: () => () => {}, want: () => {} };
  const env = { tiers: () => true, service: () => true, phone: () => false, ent: () => 10, coin: () => 'BTC', replay: () => false };
  const positions = new Positions(env as unknown as PositionsEnv, new PositionsPrefs({ getItem: () => null, setItem: () => {} } as unknown as Storage), source as unknown as PositionsSource, { version: 1, of: (d: PositionsDots) => d === first ? kept : null, want: () => {}, listen: () => () => {}, held: null } as unknown as LivesSource);
  Object.defineProperty(positions, 'drawn', { get: () => true });
  positions.prefs.set({ group: 'profitable' });
  positions.layer.prepare = () => {}; positions.layer.paint = () => {};
  const said: string[] = [], ctx = { font: '', measureText: (s: string) => { said.push(s); return { width: s.length * 5 }; }, save: () => {}, restore: () => {} } as unknown as CanvasRenderingContext2D;
  const title = (t0: number): string => { said.length = 0; positions.paintOnMap(ctx, { t0, t1: t0 + DAY_MS, p0: 0, p1: 200 }, 800, 400, 1); positions.legend(ctx, 400 + said.length + Math.round(t0 / DAY_MS) % 7); return said.join(' '); };
  assert.match(title(DAY), /where they were opened/);
  assert.match(title(DAY + DAY_MS), /at average entry price/, 'a day whose positions were not followed, though one held was');
  // One of the eight chosen and the same one read in Market orders: the rest of its half stands dimmed behind it, and is gone with the reading.
  Object.defineProperty(positions, 'banded', { get: () => true });
  positions.prefs.set({ group: BAND_GROUPS[2]! });
  const view = { t0: DAY, t1: DAY + DAY_MS, p0: 0, p1: 200 }, at = (): boolean | null => positions.dotAt(800 / 24, 200, view, 800, 400, false)?.lit ?? null;
  const own = positions.group;
  assert.equal(at(), false);
  Object.defineProperty(positions.circles, 'group', { get: () => own, configurable: true });
  assert.equal(at(), true, 'lit now, at the very same place');
});

test('a closed position is worth the same in its circle as in its box', () => {
  const { drawn } = livedDay(dots([]), parseLives(file([row(1, 10, 100, { steps: [[M + 20, 90, 2]], entry: 90, coins: 0, most: 2, gone: 90, last: 60, end: 99 })]))!, null);
  assert.equal(drawn.usd[0], 180);
  assert.equal(lifeWorth(liveLife(parseLiveOrders(live({ positions: [position(1, T, 100, { coins: 2, entry: 90, end: [T, T], endPrice: 99 })] }))!.positions[0]!, T)), 180);
});

test('a file of a service that stopped promises no label', async () => {
  const orders = new LiveOrders(reads({ 'positions-live.json': live({ at: T - 3 * HOUR }) }, { now: () => T }));
  orders.want(T - HOUR, T); await wait();
  assert.equal(orders.since, DAY);
  assert.equal(orders.waits(trade(T - 1_000, 90_000)), false);
});

test('what changed since is never put back by an older copy of it from another edge', async () => {
  let now = DAY + 2 * DAY_MS;
  const answers: Record<string, unknown> = { 'positions-lives/2026-01-05.json': file([row(1, 10, 100)]), 'positions-lives-since.json': since({ '2026-01-05': [row(1, 10, 100, { gone: 2 * 1_440, last: 2 * 1_440 - 30, end: 90 })] }, { asOf: DAY + 2 * DAY_MS }) };
  const source = new LivesSource(reads(answers, { now: () => now })), d = dots([[10, 100, 100, 1]]), closed = (): number => source.of(d)!.drawn.gone![0]!;
  source.want(DAY, now); await wait(); source.of(d); source.want(DAY, now); await wait();
  assert.equal(closed(), 1);
  now += 5 * MIN; answers['positions-lives-since.json'] = since({}, { asOf: DAY + 2 * DAY_MS - 30 * MIN });
  source.want(DAY, now); await wait();
  assert.equal(closed(), 1, 'it stays closed');
});

test('a day whose positions have all closed is read once: the service writes its file no more', async () => {
  let now = DAY + 2 * DAY_MS;
  const asked: string[] = [], shut = row(1, 10, 100, { gone: 60, last: 30, end: 90 }), of = async (rows: unknown[]): Promise<number> => {
    asked.length = 0; now = DAY + 2 * DAY_MS;
    const answers: Record<string, unknown> = { 'positions-lives/2026-01-05.json': file(rows), 'positions-lives-since.json': since({}, { asOf: now }) }, source = new LivesSource(reads(answers, { now: () => now, asked }));
    source.want(DAY, now); await wait();
    for (let i = 0; i < 4; i++) { now += 20 * MIN; answers['positions-lives-since.json'] = since({}, { asOf: now, from: DAY + DAY_MS + HOUR }); source.want(DAY, now); await wait(); }
    return asked.filter(a => a === 'positions-lives/2026-01-05.json').length;
  };
  assert.equal(await of([shut]), 1);
  assert.equal(await of([shut, ['no row']]), 1, 'nor for a row that is none');
  assert.ok(await of([shut, row(2, 20, 100)]) > 1, 'one still open: its file is to be written again');
});

test('the day under way: its file says it all, what changed in the days before is not put over it, and once it has ended its own file is read', async () => {
  let now = DAY + 20 * HOUR;
  const asked: string[] = [], today = '2026-01-05', answers: Record<string, unknown> = {
    'positions-lives-today.json': file([row(1, 10, 100)], DAY + 19 * HOUR), 'positions-lives-since.json': since({}, { asOf: DAY + 19.5 * HOUR, from: DAY + 10 * MIN }),
  };
  let listed: { lives: string[]; today: string | null } = { lives: [], today };
  const source = new LivesSource(reads(answers, { now: () => now, asked, listed: () => listed })), d = dots([[10, 100, 100, 1], [19 * 60 + 25, 101, 100, 1]], DAY + 19.5 * HOUR);
  source.want(DAY, now); await wait();
  const drawn = source.of(d)!.drawn;
  assert.equal(drawn.n, 2, 'one opened after its file stands as its dot does');
  assert.equal(drawn.life!(0)!.asOf, DAY + 19 * HOUR, 'known to its own file\'s moment');
  assert.equal(drawn.life!(1), null);
  now += 40_000; asked.length = 0;
  source.want(DAY, now); await wait();
  assert.deepEqual(asked, ['positions-lives-today.json'], 'its dots are of a later check: that check\'s file is asked for within half a minute');
  source.want(DAY, now + 10_000); await wait();
  assert.equal(asked.length, 1, 'and no more often than that');
  answers['positions-lives-today.json'] = file([row(1, 10, 100)], DAY + 19.5 * HOUR); now += 40_000;
  source.want(DAY, now); await wait();
  now += 40_000; source.of(d); source.want(DAY, now); await wait();
  assert.equal(asked.length, 2, 'the two are of one check: every five minutes again');
  now += 5 * MIN; asked.length = 0;
  source.want(DAY, now); await wait();
  now += 5 * MIN;
  source.want(DAY, now); await wait();
  assert.equal(asked.filter(a => a.endsWith('positions-lives-today.json')).length, 2, 'every five minutes, the same again or not');
  now = DAY + DAY_MS + 20 * MIN; listed = { lives: [today], today: '2026-01-06' }; asked.length = 0;
  answers['positions-lives/2026-01-05.json'] = file([row(1, 10, 100), row(2, 19 * 60 + 25, 101), row(3, 23 * 60 + 40, 102)], DAY + DAY_MS + 10 * MIN);
  source.want(DAY, now); await wait();
  assert.ok(asked.some(a => a.endsWith('positions-lives/2026-01-05.json')), 'its own file, whatever the changes say');
  assert.equal(source.of(d)!.drawn.n, 3);
});

test('sizes in one box compare as the coins do, and what rounds to nothing has no sign', () => {
  setUnits('usd'); setTimeZone('utc');
  const lines = (o: Partial<Life>, price = 60_000): string[] => texts(lifeLines(life({ first: 50_000, entry: 50_000, ...o }), { now: T, price, trader: '', held: null }));
  try {
    const less = lines({ coins0: 1, coins: 0.9, most: 1 });
    assert.ok(less[0]!.startsWith('▲ Long · $45K'), less[0]);
    assert.ok(less.includes('Size: started at $50K, since reduced'));
    const closed = lines({ coins0: 1, coins: 0, most: 1.5, end: { from: T - HOUR, to: T - HOUR, price: 40_000 } });
    assert.ok(closed[0]!.startsWith('▲ Long · $75K · closed') && closed.includes('Size: started at $50K, at most $75K'), closed.join());
    assert.ok(lines({ coins0: 1, coins: 1.5, most: 1.5 }).includes('Size: started at $50K, added to since'), 'added at the same price: no step, and nothing taken off');
    const back = { coins0: 1, coins: 1, most: 1, steps: [{ t: T - HOUR, entry: 49_000, coins: 1 }], entry: 49_000 };
    assert.ok(lines(back).includes('Size: reduced, then added to again'), 'added to, and no larger than it began');
    assert.ok(lines({ ...back, coins: 1.2, most: 1.2, steps: [{ t: T - HOUR, entry: 49_000, coins: 1.2 }] }).includes('Size: started at $49K, added once'));
    assert.ok(lines({ ...back, coins: 5, most: 5 }).includes('Size: started at $49K, added once'), 'larger than it began by adds at its own price');
    assert.ok(lines({ ...back, end: { from: T - 5 * HOUR, to: T - HOUR, price: 40_000 } }).includes('Average entry: 49,000 · first 50,000'), 'no price then to say: the one its circle stands at');
    assert.ok(lines({ coins: 1 }, 50_010).includes('Profit now: ≈ +$10 · 0.0%'));
    assert.ok(lines({ coins: 0.001 }, 49_600).includes('Loss now: ≈ $0 · −0.8%'), '40 cents');
    assert.ok(lines({ coins: 0.001 }, 49_990).includes('Profit now: ≈ $0 · 0.0%'));
    assert.ok(lines({ coins: 0.001 }, 49_990).some(l => l.endsWith('≈ $0 · 0.0%')));
  } finally { setUnits('usd'); setTimeZone('local'); }
});

test('the word by an add stands clear of the line, the circle, the edges and the word before, or not at all', () => {
  const ring = { x: 100, y: 200, r: 10 }, at = (px: [number, number][], adds: number[]): { x: number; y: number }[] => addWords(px, adds, ring, 36, 1_000, 400);
  const up: [number, number][] = [[112, 200], [300, 200], [300, 150], [500, 150]];
  assert.deepEqual(at(up, [2]), [{ x: 300, y: 137 }], 'over a step up');
  assert.deepEqual(at([[112, 200], [300, 200], [300, 250], [500, 250]], [2]), [{ x: 300, y: 263 }], 'under a step down');
  const close: [number, number][] = [[112, 200], [300, 200], [300, 150], [312, 150], [312, 60], [500, 60]], words = at(close, [2, 4]);
  assert.equal(words.length, 2);
  for (const w of words) assert.equal(covered(close, w.x - 18, w.y - 6, 36, 12, 0), 0, 'never across the line');
  assert.ok(at([[112, 200], [118, 200], [118, 190], [140, 190]], [2]).every(w => Math.hypot(Math.max(w.x - 18, Math.min(100, w.x + 18)) - 100, Math.max(w.y - 6, Math.min(200, w.y + 6)) - 200) > 12), 'clear of the circle');
  // On a bubble of its own (the trade that added), past its rim; another's bubble is never written over.
  const on = (bubbles: { x: number; y: number; r: number }[]): { x: number; y: number }[] => addWords(up, [2], ring, 36, 1_000, 400, bubbles);
  assert.deepEqual(on([{ x: 300, y: 150, r: 20 }]), [{ x: 300, y: 120 }]);
  const past = on([{ x: 300, y: 130, r: 12 }])[0]!;
  assert.ok(Math.hypot(Math.max(past.x - 18, Math.min(300, past.x + 18)) - 300, Math.max(past.y - 6, Math.min(130, past.y + 6)) - 130) >= 12, JSON.stringify(past));
  assert.deepEqual(at([[10, 6], [12, 6], [12, 3], [14, 3], [14, 8], [16, 8]], [2]), [], 'no room: the dot alone');
});

test('a line that ended before the view draws nothing at its edge, and what lies over or under the plot takes none of its time', () => {
  const xOf = (t: number): number => (t - DAY) / HOUR * 10, yOf = (p: number): number => 200 - p, ring = { x: -12, y: 100, r: 20, ink: '#000' };
  const gone = lifeRun(lifePath(life({ t: DAY - 1.2 * HOUR, end: { from: DAY - 0.5 * HOUR, to: DAY - 0.3 * HOUR, price: 90 } }), { t: T, price: 90, now: false }), ring, xOf, yOf, 1_000, 400);
  assert.deepEqual([gone.px, gone.cut], [[], false]);
  // Opened 2,000 px under the plot, level there for 600 px, then up into it.
  const deep = [[0, 2_400], [600, 2_400], [600, 300]] as const, seen = seenOf(deep, 400);
  assert.deepEqual([Math.round(seen.length), seen.to], [100, 1]);
  assert.ok(Math.abs(seen.from - 2_600 / 2_700) < 1e-9);
  assert.deepEqual(seenOf([[0, 100], [50, 100], [50, 300]], 400), { from: 0, to: 1, length: 250 });
  assert.equal(seenOf([[0, -50], [50, -50]], 400).length, 0);
});

test('a circle at the plot\'s right edge, or opened past it, has an arrow for a line', () => {
  for (const x of [991, 995, 999, 1_004]) {
    const run = lifeRun(lifePath(life(), { t: T, price: 110, now: true }), { x, y: 100, r: 20, ink: '#000' }, t => x + (t - DAY) / HOUR * 10, p => 200 - p, 1_000, 400);
    assert.deepEqual([run.px.length >= 1, run.cut], [true, true], String(x));
    assert.ok(run.px.every(([a]) => a <= 1_000));
  }
});

test('whatever happens to a position, and whoever saw how much of it, its line runs forward and nothing is told that was not so', () => {
  let seed = 7;
  const rnd = (): number => { seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648; return seed / 2_147_483_648; };
  const close = (a: number, b: number): boolean => Math.abs(a / b - 1) < 3e-4, seen = { closed: 0, wide: 0, exact: 0, missed: 0, steps: 0, dot: 0 };
  for (let n = 0; n < 20_000; n++) {
    // What happened: opened, added to up to four times, each at a price that moves its entry, and maybe closed.
    const t = T + Math.floor(rnd() * 30 * MIN), end = rnd() < 0.7 ? t + 1_000 + Math.floor(rnd() ** 2 * 6 * HOUR) : Infinity, adds: { t: number; entry: number; coins: number }[] = [];
    for (let i = 0, at = t; i < Math.floor(rnd() * 5); i++) { at += 1_000 + Math.floor(rnd() ** 2 * 2 * HOUR); if (at < end) adds.push({ t: at, entry: 80 + Math.round(rnd() * 400) / 10, coins: 2 + i }); }
    const by = (at: number): { entry: number; coins: number } => adds.filter(a => a.t <= at).at(-1) ?? { entry: 100, coins: 1 };
    // The trades told of it up to a moment; its close as it traded, or between two looks, or not at all.
    const until = t + Math.floor(rnd() * 5 * HOUR), missed = end <= until && rnd() < 0.5, lost = rnd() < 0.2 ? Math.floor(rnd() * 4) : -1, steps = adds.filter((a, i) => a.t <= until && i !== lost), as = steps.at(-1) ?? { entry: 100, coins: 1 };
    let shut: [number, number] | null = null, price: number | undefined;
    if (end <= until) { if (!missed) { shut = [end, end]; price = 99; } else if (rnd() < 0.6) shut = [Math.max(t, end - Math.floor(rnd() * 3 * HOUR)), until]; }
    if (shut && shut[0] === shut[1] && price === undefined) continue;
    const told = parseLiveOrders(live({ at: until, positions: [position(1, t, 100, { coins: as.coins, entry: as.entry, steps: steps.map(s => [s.t, s.entry, s.coins]), end: shut, ...(price ? { endPrice: price } : { until }) })] }))!.positions[0]!;
    // A check every half hour, some of them left out.
    const checks = Array.from({ length: 24 }, (_, i) => T + i * 30 * MIN + 4 * MIN).filter(() => rnd() < 0.8), open = checks.filter(c => c >= t && c < end), first = open[0], gone = checks.find(c => c >= end && first !== undefined);
    const lives: { life: Life; what: string }[] = [{ life: liveLife(told, until), what: 'told' }];
    if (first !== undefined) {
      const m = (at: number): number => Math.round((at - DAY) / MIN), moved: unknown[] = [];
      let was = by(first);
      for (const c of open) { const now = by(c); if (now !== was && now.entry !== was.entry) moved.push([M + m(c), now.entry, now.coins]); was = now; }
      const from = by(first), day = parseLives(file([row(5, m(first), from.entry, { coins0: from.coins, coins: was.coins, entry: was.entry, steps: moved, last: m(open.at(-1)!), ...(gone ? { gone: m(gone), end: 98 } : {}) })]))!;
      // Where the checks know of a later moment than the trades do.
      if (!told.end && (gone ?? open.at(-1)!) > until) lives.push({ life: carriedOn(told, lifeOf(day.rows, 0, checks.at(-1)!)), what: 'carried on' });
      if (!told.end && !gone && open.at(-1)! > until) { const at = open.at(-1)!, d = dots([[m(first), by(at).entry, by(at).coins * 90, 1]], at); lives.push({ life: seenLast(told, d, 0, 90), what: 'its dot' }); seen.dot++; }
      if (!told.end && missed && gone && gone <= until) { lives.push({ life: carriedOn(told, lifeOf(day.rows, 0, checks.at(-1)!)), what: 'missed' }); seen.missed++; }
    }
    for (const { life, what } of lives) {
      const say = `${n} ${what} ${JSON.stringify({ t, end, adds, until, life })}`, shutAt = closedAt(life), last = life.steps.at(-1), knownTo = life.end ? life.end.from : life.asOf;
      for (const [i, s] of life.steps.entries()) assert.ok(s.t >= (life.steps[i - 1]?.t ?? life.t) && s.t <= knownTo, `steps run forward, up to where it was last open: ${say}`);
      assert.ok(close(life.entry, last?.entry ?? life.first), `its entry is its last step's: ${say}`);
      if (life.end) {
        // (A close the trades missed, and told it open after, is found by the check after that: no one can know better.)
        assert.ok((life.end.from <= end + MIN || missed && what === 'carried on') && end <= life.end.to + MIN, `closed within what is told: ${say}`);
        assert.ok(life.end.from < life.end.to || life.end.price !== null && life.end.to === end, `a moment alone is when it closed: ${say}`);
      } else if (what !== 'told' || !missed) assert.ok(knownTo < end, `open then: ${say}`);
      const lines = texts(lifeLines(life, { now: T + 13 * HOUR, price: 97, trader: '', held: null })), path = lifePath(life, { t: life.asOf, price: 97, now: false }), wide = life.end !== null && life.end.to - life.end.from > 90 * MIN;
      assert.equal(lines.some(l => l.startsWith('Held for') || l.startsWith('Price move')), life.end !== null && !wide, say);
      assert.equal(path.end, life.end && !wide ? 'closed' : 'known', say);
      assert.equal(shutAt === null, !life.end || wide, say);
      for (const [i, p] of path.points.entries()) assert.ok(p.t >= (path.points[i - 1]?.t ?? life.t) && p.t <= (life.end?.to ?? life.asOf), `the line runs forward: ${say}`);
      if (!life.end && (lost < 0 || what !== 'told')) assert.ok(close(life.entry, by(life.asOf).entry), `the entry of then: ${say}`);
      if (life.end) { seen.closed++; if (wide) seen.wide++; if (life.end.from === life.end.to) seen.exact++; } seen.steps += life.steps.length;
    }
  }
  for (const [what, n] of Object.entries(seen)) assert.ok(n > 300, `${what}: ${n}`);
});

test('a counted position stands where its circle does, also where the trades saw it open first: a box counts the circles in it, a block the checks\'', async () => {
  let now = T + 4 * HOUR;
  const answers: Record<string, unknown> = {}, orders = new LiveOrders(reads(answers, { now: () => now }));
  // Two of one minute and price, told apart by their lives' numbers alone: the trades saw the larger open 18 minutes before the check, and a lower price.
  const day = dots([[12 * 60 + 18, 101, 500, 1], [12 * 60 + 18, 101, 9_000, 1], [12 * 60 + 40, 103, 300, -1]], T + 2 * HOUR);
  const lived = livedDay(day, parseLives(file([row(21, 12 * 60 + 18, 101, { coins: 5, most: 5 }), row(22, 12 * 60 + 18, 101.04, { coins: 90, most: 90 }), row(23, 12 * 60 + 40, 103, { long: 0, coins: 3, most: 3 }), row(24, 12 * 60 + 2, 101, { last: 12 * 60 + 40, gone: 12 * 60 + 50, end: 101 })], T + 2 * HOUR))!, null);
  assert.deepEqual([lived.drawn.n, ...[...lived.circle].map(k => lived.drawn.lifeId![k])], [4, 21, 22, 23], 'each counted dot knows its circle, one closed by then among them');
  const source = { version: 1, days: () => [], today: { totals: { day: day.day, blocks: [] }, dots: day }, listen: () => () => {}, want: () => {} }, lives = { version: 1, of: (d: PositionsDots): unknown => d === day ? lived : null, want: () => {}, listen: () => () => {}, held: null };
  const env = { tiers: () => true, service: () => true, phone: () => false, ent: () => 10, coin: () => 'BTC', replay: () => false, price: () => 110 };
  const positions = new Positions(env as unknown as PositionsEnv, new PositionsPrefs({ getItem: () => null, setItem: () => {} } as unknown as Storage), source as unknown as PositionsSource, lives as unknown as LivesSource, orders);
  Object.defineProperty(positions, 'drawn', { get: () => true });
  positions.prefs.set({ group: 'all', minUsd: 0 });
  const box = (t0: number, t1: number, p0: number | null = 90, p1: number | null = 110): number[] => { const s = positionsSum({ sets: positions.sets(), bars: [], group: 'all', coins: false, closeOf: () => 100 }, { t0, t1, p0, p1 }); return [s.long.n, s.long.value, s.short.n]; };
  const at = T + 18 * MIN, inBox = (t0: number, t1: number): number => membersIn(positions.drawnSets(), { t0, t1, p0: 90, p1: 110 }, 'all').filter(m => countedUsd(m.dots, m.i) >= 0).length;
  assert.deepEqual([box(at, at + HOUR), inBox(at, at + HOUR)], [[2, 9_500, 1], 3], 'before the trades tell of it');
  const told = (o: object = {}): unknown => { const body = live({ at: now, positions: [position(1, T, 100.1, { band: 4, coins: 90, ...o })] }) as { position: string[]; positions: unknown[][] }; body.position = [...body.position, 'life']; body.positions[0]!.push(22); return body; };
  answers['positions-live.json'] = told(); orders.want(T - HOUR, now); await wait();
  assert.deepEqual([box(at, at + HOUR), inBox(at, at + HOUR)], [[1, 500, 1], 2], 'a box beside its circle does not count it');
  assert.deepEqual([box(T - MIN, T + MIN), inBox(T - MIN, T + MIN)], [[1, 9_000, 0], 1], 'a box over it does');
  assert.equal(membersIn(positions.drawnSets(), { t0: T - MIN, t1: T + MIN, p0: 90, p1: 110 }, 'profitable').length, 1, 'of the traders the count has it in');
  assert.deepEqual(box(T - MIN, T + MIN, 100.5, 110), [0, 0, 0], 'at the price its circle stands at, not the check\'s');
  assert.deepEqual([box(at, at + HOUR, null, null), box(T - MIN, T + MIN, null, null)], [[2, 9_500, 1], [0, 0, 0]], 'a stretch of the pane counts as its blocks do, by the check');
  // Lit, it is on its circle, whichever of the two picked it.
  const set = positions.sets()[0]!, i = [...set.usd].indexOf(9_000), of = (t0: number, p: number | null): boolean => inSpan(set, i, { t0, t1: t0 + MIN, p0: p && 90, p1: p && 110 });
  assert.equal(placeOf(set, i), 100.1, 'to the cent, as its circle');
  assert.deepEqual([of(T, 1), of(at, 1), of(T, null), of(at, null)], [true, false, false, true], 'lit by the count it is of');
  const plot = { t0: T - HOUR, t1: T + HOUR, p0: 90, p1: 110, pw: 120, ph: 100 };
  assert.deepEqual([...placePicked([{ dots: set, i }], plot, 0).x], [60]);
  for (const span of [{ from: T - MIN, to: T + MIN }, { from: at, to: at + HOUR }]) assert.deepEqual([...placeDots([set], plot, { margin: 0, group: 'all', ...span, only: (_, k) => k === i }).x], [60]);
  assert.equal(placeDots([set], plot, { margin: 0, group: 'all', from: T - HOUR, to: T - MIN, only: (_, k) => k === i }).n, 0);
  // Cut to the sizes shown, each keeps its moment.
  positions.prefs.set({ group: 'all', minUsd: 1_000 });
  assert.deepEqual([positions.sets()[0]!.n, positions.sets()[0]!.when![0]], [1, T]);
  positions.prefs.set({ group: 'all', minUsd: 0 });
  // The trades' file comes every few seconds: while none moves the set is the very same, so the panel does no work.
  const kept = positions.sets()[0], circles = positions.circlesKey;
  now += 30_000; answers['positions-live.json'] = told({ most: 95 }); orders.want(T - HOUR, now); await wait();
  assert.deepEqual([orders.positions[0]!.most, positions.circlesKey === circles, positions.sets()[0] === kept], [95, false, true]);
});

test('once a check found a position its circle is of the check\'s group, as every count is; where that does not tell, the trades\' stands', () => {
  const p = parseLiveOrders(live({ positions: [position(1, T, 100, { band: 4 }), position(2, T, 100, { band: 4 }), position(3, T, 100, { band: 1 }), position(4, T, 100, { band: 4 }), position(5, T, 100), position(6, T, 100, { band: 6 })] }))!.positions;
  const check = ([[DOT_GROUP.profitable, 3], [DOT_GROUP.profitable, -1], [DOT_GROUP.profitable, -1], [DOT_GROUP.unlabelled, -1], [DOT_GROUP.losing, 7]] as const).map(([group, band], i): [number, Found] => [i + 1, { t: T + HOUR, group, band }]);
  const of = (told?: ReadonlyMap<number, Found>): number[][] => { const d = liveDots(p, { at: T, checkedTo: () => 0, counted: new Map(), ...(told ? { told } : {}), lifeOf: q => liveLife(q, T) })!; return [...d.group].map((g, i) => [g, d.band[i]!]); };
  const { profitable, losing } = DOT_GROUP;
  assert.deepEqual(of(new Map(check)),
    [[profitable, 3], [profitable, -1], [profitable, 1], [losing, 4], [losing, 7], [losing, 6]], 'its eighth too; the half alone, with the trades\' eighth where it is of that half; not told; told by the check first; not found yet');
  assert.deepEqual(of()[0], [losing, 4]);
});

test('a block lights, and finds under the pointer, the circles its count has: one the trades saw open before the block began, not one a later block counts', () => {
  const p = parseLiveOrders(live({ positions: [position(3, T - 30 * MIN, 100), position(1, T - 10 * MIN, 100), position(2, T + 10 * MIN, 100)] }))!.positions, edge = { from: T, to: T + 6 * HOUR }, before = { from: T - 6 * HOUR, to: T };
  // The first was found by a check after the block began, the second is in no count yet, the third was found and counted before it.
  const set = liveDots(p, { at: T + HOUR, counting: DAY, checkedTo: () => 0, counted: new Map([[1, 900], [3, 700]]), told: new Map([[1, { t: T + 5 * MIN, group: DOT_GROUP.profitable, band: 2 }], [3, { t: T - 20 * MIN, group: DOT_GROUP.profitable, band: 2 }]]), lifeOf: q => liveLife(q, T + HOUR) })!;
  const plot = { t0: T - HOUR, t1: T + HOUR, p0: 90, p1: 110, pw: 120, ph: 100 }, lit = (span: { from: number; to: number }, counted: boolean, d = set): number[] => [...placeDots([d], plot, { margin: 0, group: 'all', ...span, ...(counted ? { counted } : {}) }).x].sort((a, b) => a - b);
  assert.deepEqual([lit(edge, true), lit(before, true)], [[50, 70], [30]], 'each where it stands');
  assert.deepEqual([lit(edge, false), lit(before, false)], [[70], [30, 50]], 'a bar of Market orders goes by when they opened');
  assert.deepEqual(lit(edge, true, dotsFrom(set, 0.5, { has: i => i === 0 })), [50, 70], 'cut to some of them, each keeps its check');
  assert.deepEqual(lit({ from: T, to: T + HOUR }, true, liveDots(p, { at: T, checkedTo: () => 0, counted: new Map([[1, 900]]), lifeOf: q => liveLife(q, T) })!), [70]);
  assert.equal([...placeDots([set], { ...plot, t0: T - 5 * MIN }, { margin: 0, group: 'all', ...edge, counted: true }).x].length, 1, 'out of the view it is not placed');
  const at = (x: number, span: { from: number; to: number }, o: object = { counted: true }): number | null => dotAt([set], plot, 'all', x, 50, 1, { ...span, ...o })?.i ?? null;
  assert.deepEqual([at(50, edge), at(50, before), at(70, edge), at(30, before), at(30, edge)], [1, null, 2, 0, null]);
  assert.deepEqual([at(50, edge, {}), at(50, before, {})], [null, 1]);
});

test('the map lights that circle for the block that counts it, and for that one alone', () => {
  const g = globalThis as unknown as { document?: unknown; ImageData?: unknown }, held = [g.document, g.ImageData], blank = (): CanvasRenderingContext2D => new Proxy({}, { get: () => () => {}, set: () => true }) as CanvasRenderingContext2D;
  g.document = { createElement: () => ({ width: 0, height: 0, getContext: blank }) }; g.ImageData = class { constructor(readonly data: Uint8ClampedArray, readonly width: number, readonly height: number) {} };
  try {
    const p = parseLiveOrders(live({ positions: [position(1, T - 10 * MIN, 100)] }))!.positions, found = { t: T + 5 * MIN, group: DOT_GROUP.profitable, band: 2 };
    const set = liveDots(p, { at: T + HOUR, checkedTo: () => 0, counted: new Map([[1, 900]]), told: new Map([[1, found]]), lifeOf: q => liveLife(q, T + HOUR) })!, layer = new PositionsLayer();
    layer.scriptOnly = true;
    const lit = (active: LitSpan): boolean => { layer.paint(blank(), { view: { t0: T - HOUR, t1: T + HOUR, p0: 90, p1: 110 }, pw: 240, ph: 100, palette: paletteOf('light'), dpr: 1, sets: [], group: 'all', version: 1, fresh: { sets: [set], version: 1 }, active }); return layer.lit; };
    const next = { from: T, to: T + 6 * HOUR }, before = { from: T - 6 * HOUR, to: T };
    assert.deepEqual([lit(next), lit(before)], [true, false]);
    assert.deepEqual([lit({ ...next, lo: 500, hi: 1_000 }), lit({ ...before, lo: 500, hi: 1_000 })], [true, false], 'its row of sizes too');
    assert.deepEqual([lit({ ...next, group: 'all' }), lit({ ...before, group: 'all' })], [false, true], 'a lane of Market orders goes by when it opened');
  } finally { [g.document, g.ImageData] = held; }
});

test('a position the service numbers stays of the group a check told once that check no longer lists it, its circle as its bubble\'s ring and box; a pair by likeness holds while it stands', async () => {
  let now = T + MIN, life = 0;
  const answers: Record<string, unknown> = {}, orders = new LiveOrders(reads(answers, { now: () => now })), days: { totals: object; dots: PositionsDots }[] = [], source = { version: 1, days: () => days, today: null, listen: () => () => {}, want: () => {} }, totals = { day: '2026-01-05', blocks: [{ long: { bands: [] }, short: { bands: [] } }] };
  const env = { tiers: () => true, service: () => true, phone: () => false, ent: () => 10, coin: () => 'BTC', replay: () => false, price: () => 110 };
  const positions = new Positions(env as unknown as PositionsEnv, new PositionsPrefs({ getItem: () => null, setItem: () => {} } as unknown as Storage), source as unknown as PositionsSource, null, orders);
  Object.defineProperty(positions, 'drawn', { get: () => true });
  const view = { t0: T - HOUR, t1: T + HOUR, p0: 50, p1: 150 }, real = Date.now, open = { id: 'hyperliquid:BTC-PERP', t: T, side: 'buy', usd: 300_000, price: 100 } as never, add = { id: 'hyperliquid:BTC-PERP', t: T + 30_000, side: 'buy', usd: 330_000, price: 110 } as never;
  const tell = async (): Promise<void> => { now += 11_000; answers['positions-live.json'] = live({ at: now, orders: [[T, 1, 300_000, 100, 0, 1, 4, 7], [T + 30_000, 1, 330_000, 110, 1, 1, 4, 7]], positions: [[...position(7, T, 100, { band: 4, coins: 3_000 }), ...(life ? [life] : [])]], ...(life ? { numbered: true } : {}) }); orders.want(T - HOUR, now); await wait(); };
  const shown = (group: PositionsGroup): unknown[] => {
    positions.prefs.set({ group, minUsd: 0 });
    const circle = positions.drawnSets().some(d => d.live && dotShown(d, 0, group)), b = positions.bubble(add, 600, 200, 8, view, 1_000, 400);
    return [circle, positions.ringOf(open) !== null, !!b && typeof b === 'object' && !!b.line];
  };
  const trader = (): string | undefined => { const b = positions.bubble(open, 600, 200, 8, view, 1_000, 400); return b && typeof b === 'object' ? texts(b.lines).find(l => l.startsWith('Trader')) : undefined; };
  Date.now = () => now;
  try {
    await tell();
    assert.deepEqual([shown('profitable'), shown('losing')], [[false, false, false], [true, true, true]], 'before a check found it, by the trades');
    const check = { ...dots([[12 * 60 + 8, 100, 300_000, 1]], T), band: Int8Array.of(3) };
    days.push({ totals, dots: check }); source.version++;
    const plus = [[true, true, true], [false, false, false], [true, true, true], [false, false, false], [true, true, true]], minus = [plus[1], plus[0], plus[1], plus[0], plus[0]], all = (): unknown[] => [shown('profitable'), shown('losing'), shown('pnl:3'), shown('pnl:4'), shown('all')];
    assert.deepEqual(all(), plus, 'found, by its looks');
    // The same check, read anew with its price known: the dot was a stranger's of another size. Nor does a day gone keep a guess.
    days[0]!.dots = { ...check, usd: Float64Array.of(900) }; source.version++;
    assert.deepEqual(all(), minus, 'undone');
    days[0]!.dots = check; source.version++; assert.deepEqual(all(), plus);
    days.length = 0; source.version++; assert.deepEqual(all(), minus);
    // The service says which is which: that stands, whatever the day lists later, or a dot just like it of other traders.
    days.push({ totals, dots: { ...check, lifeId: Float64Array.of(7), checked: T } }); source.version++; life = 7; await tell();
    assert.deepEqual(all(), plus, 'by its number');
    days[0]!.dots = { ...dots([], T), checked: T }; source.version++; assert.deepEqual(all(), plus, 'no longer listed');
    days[0]!.dots = { ...check, group: Uint8Array.of(DOT_GROUP.losing), band: Int8Array.of(5) }; source.version++; assert.deepEqual(all(), plus, 'one just like it');
    // The check tells the half alone: its box says so.
    const numbered = { ...check, lifeId: Float64Array.of(7), checked: T };
    days[0]!.dots = { ...numbered, band: Int8Array.of(-1) }; source.version++;
    const half = trader();
    days[0]!.dots = numbered; source.version++;
    assert.deepEqual([half?.includes('+PnL'), trader() !== half, trader()?.startsWith('Trader: ')], [true, true, true]);
  } finally { Date.now = real; }
});

test('what the checks told is let go of positions no longer held alone, and of none while a wide view holds none', () => {
  const all = parseLiveOrders(live({ positions: [position(2, T, 100), position(3, T, 100)] }))!.positions, held = (): Map<number, Found> => new Map([1, 2, 3].map(id => [id, { t: T, group: DOT_GROUP.profitable, band: 3 }]));
  const left = (positions: readonly LivePosition[], most: number): number[] => { const of = held(); forgetGone(of, positions, most); return [...of.keys()]; };
  assert.deepEqual([left(all, 2), left(all, 3), left([], 2)], [[2, 3], [1, 2, 3], [1, 2, 3]]);
});

test('a box just past midnight holds the circle of one its day\'s last check found, that check\'s clock a little behind; a price on the box\'s edge is on one side of it for the circle and the count alike', () => {
  const day = dots([[24 * 60 - 2, 100, 900, 1]], DAY + DAY_MS), set: PositionsDots = { ...day, when: Float64Array.of(DAY + DAY_MS + MIN), place: Float64Array.of(99_999.999) };
  const n = (t0: number, t1: number, p0 = 90_000, p1 = 110_000): number => positionsSum({ sets: [set], bars: [], group: 'all', coins: false, closeOf: () => 100 }, { t0, t1, p0, p1 }).n;
  const next = DAY + DAY_MS;
  assert.deepEqual([n(next, next + HOUR), n(next - HOUR, next), n(next + 6 * MIN, next + HOUR)], [1, 0, 0]);
  assert.deepEqual([n(next, next + HOUR, 90_000, 100_000), n(next, next + HOUR, 100_000, 110_000)], [1, 0]);
  // One the day's count has and its followed positions' file, of an earlier check, not yet.
  const lived = livedDay(dots([[720, 99_999.999, 100, 1]], T + HOUR), parseLives(file([], T - HOUR))!, null);
  assert.deepEqual([placeOf(lived.counted, 0), placeOf(lived.drawn, lived.circle[0]!)], [99_999.999, 99_999.999]);
});

test('near midnight a box holds the circle the trades saw open before it, though the next day\'s check counted it', () => {
  const late = dots([[10, 101, 900, 1], [30, 100, 100, -1]], DAY + 5 * HOUR), next: PositionsDots = { ...late, when: Float64Array.of(DAY - 5 * MIN, DAY + 30 * MIN), place: Float64Array.of(100, 100) }, before: PositionsDots = { ...dots([]), day: '2026-01-04', dayStart: DAY - DAY_MS };
  const sum = (t0: number, t1: number, p: [number, number] | null, sets = [before, next], closeOf: (at: number) => number | null = () => 100) => positionsSum({ sets, bars: [], group: 'all', coins: true, closeOf }, { t0, t1, p0: p?.[0] ?? null, p1: p?.[1] ?? null });
  const night = sum(DAY - HOUR, DAY, [90, 110]);
  assert.deepEqual([night.long.n, night.long.value, night.days], [1, 9, 1], 'its value is of the day that counted it; the days are those the box touches');
  assert.deepEqual([sum(DAY, DAY + HOUR, [90, 110]).long.n, sum(DAY, DAY + HOUR, [90, 110]).short.n], [0, 1]);
  assert.deepEqual([sum(DAY - HOUR, DAY, null).n, sum(DAY, DAY + HOUR, null).n], [0, 2], 'the blocks go by the check');
  assert.equal(sum(DAY - HOUR, DAY, [90, 110], [before, next], at => at === late.anchor.asOf ? null : 100).unit, 'usd', 'one unit: the price of the day that counted it is asked for too');
  assert.deepEqual([touches(next, { t0: DAY - 3 * HOUR, t1: DAY - 2 * HOUR, p0: 90, p1: 110 }), touches(next, { t0: DAY - HOUR, t1: DAY, p0: 105, p1: 110 }), touches(next, { t0: DAY - HOUR, t1: DAY, p0: 90, p1: 110 })], [false, false, true], 'a day with none in the box has no part in it');
});

test('today\'s check found a position before the day\'s count did: it is opened since, and a block of today counts it; one that check found closed is not', async () => {
  const now = T + 2 * HOUR, answers: Record<string, unknown> = {}, orders = new LiveOrders(reads(answers, { now: () => now }));
  // The followed positions' file came first: its circle has no value of the count yet.
  const day = { ...dots([[12 * 60 + 8, 100, 220, 1]], T + HOUR), dayUsd: Float64Array.of(NaN), gone: Uint8Array.of(0) };
  const source = { version: 1, days: () => [], today: { totals: { day: day.day, blocks: [] }, dots: day as PositionsDots }, listen: () => () => {}, want: () => {} };
  const env = { tiers: () => true, service: () => true, phone: () => false, ent: () => 10, coin: () => 'BTC', replay: () => false, price: () => 110 };
  const positions = new Positions(env as unknown as PositionsEnv, new PositionsPrefs({ getItem: () => null, setItem: () => {} } as unknown as Storage), source as unknown as PositionsSource, null, orders);
  Object.defineProperty(positions, 'drawn', { get: () => true });
  positions.prefs.set({ group: 'all', minUsd: 0 });
  positions.priceAt = () => 110;
  answers['positions-live.json'] = live({ at: now, positions: [position(1, T, 100, { band: 2, coins: 2 })] }); orders.want(T - HOUR, now); await wait();
  const block = { start: DAY + 12 * HOUR, end: DAY + 18 * HOUR, day: day.day, provisional: true, long: { seen: 1, open: 0, usd: 0 }, short: { seen: 0, open: 0, usd: 0 }, unlabelled: 0, anchor: day.anchor } as BlockBar;
  const fresh = (): PositionsDots => positions.drawnSets().find(d => d.live)!;
  assert.deepEqual([fresh().newer![0], fresh().gone![0]], [1, 0], 'found, open, not counted yet: opened since, and not closed');
  assert.deepEqual(positions.withNewer(block).newer, { long: 1, short: 0, floor: 25_000 }, 'its block says so');
  day.gone[0] = 1; source.version++;
  assert.equal(fresh().newer![0], 0, 'closed by the check: none of a block\'s');
  assert.equal(positions.withNewer(block).newer, undefined);
});

test('the trades stopped before today\'s count: what they told open is held back; known past it again, it is opened since again, though no position changed', async () => {
  let now = T + 3 * HOUR - 6_000;
  const answers: Record<string, unknown> = {}, orders = new LiveOrders(reads(answers, { now: () => now }));
  // Today's count came at T + 3 h, after the trades' file of six seconds before; its circle is another trader's.
  const day = { ...dots([[12 * 60 + 8, 100, 220, 1]], T + 3 * HOUR), dayUsd: Float64Array.of(220), gone: Uint8Array.of(0) };
  const source = { version: 1, days: () => [], today: { totals: { day: day.day, blocks: [] }, dots: day as PositionsDots }, listen: () => () => {}, want: () => {} };
  const env = { tiers: () => true, service: () => true, phone: () => false, ent: () => 10, coin: () => 'BTC', replay: () => false, price: () => 110 };
  const positions = new Positions(env as unknown as PositionsEnv, new PositionsPrefs({ getItem: () => null, setItem: () => {} } as unknown as Storage), source as unknown as PositionsSource, null, orders);
  Object.defineProperty(positions, 'drawn', { get: () => true });
  positions.prefs.set({ group: 'all', minUsd: 0 });
  positions.priceAt = () => 110;
  answers['positions-live.json'] = live({ at: now, positions: [position(9, T + 30 * MIN, 104, { band: 2, coins: 2 })] }); orders.want(T - HOUR, now); await wait();
  const fresh = (): PositionsDots => positions.drawnSets().find(d => d.live)!;
  assert.equal(fresh().newer![0], 0, 'the count may have it, or it closed before it');
  // A past day's file read just after the count holds a newer moment than it: this position's own trades are still known to before it.
  const own = Object.getOwnPropertyDescriptor(LiveOrders.prototype, 'at')!.get!;
  Object.defineProperty(orders, 'at', { configurable: true, get: () => Math.max(T + 3 * HOUR + 1_000, own.call(orders) as number) });
  assert.equal(fresh().newer![0], 0, 'its own trades still end before the count');
  const key = positions.circlesKey, version = orders.version;
  let told = 0;
  positions.listen(() => { told++; });
  now += 11_000; answers['positions-live.json'] = live({ at: now, positions: [position(9, T + 30 * MIN, 104, { band: 2, coins: 2 })] }); orders.want(T - HOUR, now); await wait();
  assert.equal(orders.version, version, 'the same positions: the trades\' file changes none of them');
  assert.equal(fresh().newer![0], 1, 'told open after the count, which did not have it: opened since');
  assert.equal(told, 1, 'the map and the pane are told, though the file said nothing new');
  assert.notEqual(positions.circlesKey, key, 'and the circles a pane reads have changed');
});

test('near midnight the day\'s count, not the next day\'s check, decides what the trades told before it', () => {
  const p = [parseLiveOrders(live({ at: DAY + 23 * HOUR + 10 * MIN, positions: [position(4, DAY + 23 * HOUR, 100, { coins: 2 })] }))!.positions[0]!];
  const o = { at: DAY + 23 * HOUR + 10 * MIN, counting: DAY, checkedTo: () => 0, counted: new Map<number, number>(), lifeOf: (q: LivePosition) => liveLife(q, DAY + 23 * HOUR + 10 * MIN) };
  assert.equal(liveDots(p, { ...o, countedTo: DAY + 23 * HOUR + 30 * MIN })!.newer![0], 0, 'counted after the trades stopped: held back, though no next day is here to check it');
  assert.equal(liveDots(p, { ...o, countedTo: DAY + 23 * HOUR + 5 * MIN })!.newer![0], 1, 'told open after the count: opened since');
});

test('the pane is told by the trades and the checks themselves, never from the map\'s hook its own drawing calls', () => {
  assert.match(fs.readFileSync('src/app/main.ts', 'utf8'), /positions\.listen\(\(\) => \{ heat\.invalidate\(\); \}\)/);
  assert.match(fs.readFileSync('src/app/main.ts', 'utf8'), /positions\.lives\?\.listen\(again\);/, 'the Range panel follows a day\'s lives for every selection, not a box alone');
  const pane = fs.readFileSync('src/app/panes/positions-pane.ts', 'utf8');
  assert.match(pane, /positions\.lives\?\.listen\(told\); positions\.live\?\.listen\(told\);/);
  assert.match(pane, /if \(!positions\.paneShown \|\| this\.#inFlowView\) return; const key = positions\.circlesKey;/);
});

test('a circle and the dot of a day not followed are one by the dollars of then, also once that price has come; one no longer followed is closed only where a check that would have found it has been', async () => {
  let now = T + 20 * HOUR;
  const answers: Record<string, unknown> = {}, orders = new LiveOrders(reads(answers, { now: () => now })), days: { totals: { day: string; blocks: never[] }; dots: PositionsDots }[] = [], source = { version: 1, days: () => days, today: null, listen: () => () => {}, want: () => {} };
  const env = { tiers: () => true, service: () => true, phone: () => false, ent: () => 10, coin: () => 'BTC', replay: () => false, price: () => 110 };
  const positions = new Positions(env as unknown as PositionsEnv, new PositionsPrefs({ getItem: () => null, setItem: () => {} } as unknown as Storage), source as unknown as PositionsSource, null, orders);
  Object.defineProperty(positions, 'drawn', { get: () => true });
  positions.prefs.set({ group: 'all', minUsd: 0 });
  const drawn = (): number => positions.drawnSets().reduce((n, d) => n + d.n, 0), gone = (): number[] => [...positions.drawnSets().find(d => d.live)!.gone!];
  const tell = async (rows: unknown[]): Promise<void> => { now += 11_000; answers['positions-live.json'] = live({ at: now, positions: rows }); orders.want(T - HOUR, now); await wait(); };
  const hold = (...sets: PositionsDots[]): void => { days.splice(0, days.length, ...sets.map(d => ({ totals: { day: d.day, blocks: [] }, dots: d }))); source.version++; };
  // $220 at 110: two coins bought at 100.
  hold(dots([[12 * 60 + 8, 100, 220, 1]], T + 6 * HOUR));
  await tell([position(1, T, 100, { band: 2, coins: 2 })]);
  const asked: number[] = [];
  positions.priceAt = at => { asked.push(at); return null; };
  source.version++;
  const layered = (): unknown => { let of: unknown; Object.assign(positions.layer, { prepare: () => {}, paint: (_: unknown, o: { fresh: { version: unknown } }) => { of = o.fresh.version; } }); positions.paintOnMap({} as never, { t0: T - HOUR, t1: T + HOUR, p0: 50, p1: 150 }, 800, 400, 1); return of; }, before = layered();
  assert.deepEqual([drawn(), asked[0]], [2, T + 6 * HOUR], 'not yet known to be one');
  assert.equal(layered(), before);
  positions.priceAt = () => 110;
  assert.equal(drawn(), 1);
  assert.notEqual(layered(), before, 'and the circles are painted again');
  // Followed to 14:00.
  const stopped = position(2, T, 100, { coins: 2, until: T + 2 * HOUR }), late = position(3, DAY + DAY_MS - 20 * MIN, 100, { coins: 2, until: DAY + DAY_MS - 10 * MIN }), next = { ...dots([], DAY + DAY_MS + 3 * HOUR), day: '2026-01-06', dayStart: DAY + DAY_MS };
  await tell([stopped, late]);
  hold(next);
  assert.deepEqual(gone(), [0, 0], 'the day it opened on is not here');
  hold(dots([], T + 5 * HOUR));
  assert.deepEqual(gone(), [1, 0]);
  hold({ ...dots([], T + 5 * HOUR), checked: T + HOUR });
  assert.deepEqual(gone(), [0, 0], 'its positions were followed to before then');
  hold(dots([], DAY + DAY_MS - MIN));
  assert.deepEqual(gone(), [1, 0], 'the last check of its day came too soon for one of shortly before midnight');
  hold(dots([], DAY + DAY_MS - MIN), next);
  assert.deepEqual(gone(), [1, 1], 'the next day\'s first did not find it either');
  // Followed past the count that closed its day: the checks since are the next day's.
  await tell([position(4, DAY + DAY_MS - 20 * MIN, 100, { coins: 2, until: DAY + DAY_MS + 15 * MIN })]);
  const counted = dots([], DAY + DAY_MS + 8 * MIN);
  hold(counted, { ...next, anchor: { ...next.anchor, asOf: DAY + DAY_MS + 10 * MIN } });
  assert.deepEqual(gone(), [0]);
  hold(counted, next);
  assert.deepEqual(gone(), [1]);
});

test('where a line ends, the price is the minute\'s: an hour\'s candle passes far off it', () => {
  // The hour goes from 100 to 90, up to 130 in between.
  const bars = Array.from({ length: 60 }, (_, i) => [T + i * MIN, i === 20 ? 120 : 110, 0, 0, i === 20 ? 130 : 110, 1, 1]).filter((_, i) => i !== 40), hourly = (at: number): number => 100 - 10 * (at - T) / HOUR, asked: number[][] = [];
  const price = (at: number, span: typeof bars | null | false = bars, now = T + DAY_MS): number | null => minutePrice(at, (from, to) => { asked.push([from - T, to - T]); return span; }, hourly, now);
  assert.deepEqual([price(T + 20 * MIN + 30_000), price(T + 20 * MIN), asked[0]], [125, 120, [0, HOUR]]);
  assert.equal(price(T + 20 * MIN + 15_000, bars, T + 20 * MIN + 30_000), 125, 'a minute under way ends now');
  assert.deepEqual([price(T + 30 * MIN, null), price(T + 30 * MIN, false), price(T + 40 * MIN), price(T + 30 * MIN, [])], [null, 95, hourly(T + 40 * MIN), 95], 'being read; not to be had, or nobody traded then: the hour\'s');
});

test('a trade\'s bubble: what it did until a check finds its position, then that position\'s own box; a circle not drawn is neither ringed nor pointed to', async () => {
  let now = T + MIN;
  const check = dots([[12 * 60 + 8, 100, 300_000, 1]], T), answers: Record<string, unknown> = {}, orders = new LiveOrders(reads(answers, { now: () => now }));
  const days: { totals: { day: string; blocks: never[] }; dots: PositionsDots }[] = [], source = { version: 1, days: () => days, today: null, listen: () => () => {}, want: () => {} };
  const env = { tiers: () => true, service: () => true, phone: () => false, ent: () => 10, coin: () => 'BTC', replay: () => false, price: () => 110, bubbles: (): { x: number; y: number; r: number; print?: never }[] => [] };
  const positions = new Positions(env as unknown as PositionsEnv, new PositionsPrefs({ getItem: () => null, setItem: () => {} } as unknown as Storage), source as unknown as PositionsSource, null, orders);
  let asked = 0;
  Object.defineProperty(positions, 'drawn', { get: () => { asked++; return true; } });
  positions.prefs.set({ group: 'profitable' });
  const view = { t0: T - HOUR, t1: T + HOUR, p0: 50, p1: 150 }, real = Date.now;
  const open = { id: 'hyperliquid:BTC-PERP', t: T, side: 'buy', usd: 300_000, price: 100 } as never, shut = { id: 'hyperliquid:BTC-PERP', t: T + 30_000, side: 'sell', usd: 330_000, price: 110 } as never;
  const told = async (band: number, rows: unknown[], more: unknown[] = []): Promise<void> => { now += 11_000; answers['positions-live.json'] = live({ at: now, orders: [[T, 1, 300_000, 100, 0, 1, band, 7], ...more], positions: rows }); orders.want(T - HOUR, now); await wait(); };
  const say = (print: never, at = 600): string[] => { const b = positions.bubble(print, at, 200, 8, view, 1_000, 400); return b && typeof b === 'object' ? texts(b.lines) : [String(b)]; };
  const of = (band: number, o: Parameters<typeof position>[3] = {}): unknown[] => position(7, T, 100, { band, coins: 3_000, ...o });
  Date.now = () => now;
  try {
    await told(2, [of(2)]);
    assert.equal(say(open).at(-1), 'Next check: confirms it');
    assert.ok(positions.ringOf(open) && positions.knows(open));
    const rings = positions.rings()!; asked = 0;
    for (let k = 0; k < 100; k++) assert.ok(rings(open));
    assert.equal(asked, 0, 'whether circles are drawn reads the pass: once a drawing, not once a bubble');
    days.push({ totals: { day: '2026-01-05', blocks: [] }, dots: check }); source.version++;
    assert.match(say(open)[0]!, /^▲ Long · .* · still open$/, 'a check has found it: the position\'s own box');
    assert.ok(positions.ringOf(open), 'ringed for as long as it is open');
    await told(2, [of(2, { coins: 0, end: [T + 30_000, T + 30_000], endPrice: 110 })], [[T + 30_000, -1, 330_000, 110, 3, 1, 2, 7]]);
    assert.match(say(open)[0]!, /· closed$/);
    assert.equal(positions.ringOf(open), null);
    assert.equal(say(shut).at(-1), 'Its circle: ends here');
    // Its end is known only as some moment before that order, or around it: the line ends there, not at this bubble.
    for (const end of [[T + 1_000, T + 30_000], [T + 29_500, T + 30_500]] as [number, number][]) {
      await told(2, [of(2, { coins: 0, end })], [[T + 30_000, -1, 330_000, 110, 3, 1, 2, 7]]);
      assert.ok(say(shut)[0]!.includes('Closed a long') && !say(shut).some(l => l.startsWith('Its circle')), say(shut).join());
    }
    // Found closed by a look, some moment in two minutes: the price then is the minute's, never the hour's.
    positions.priceAt = () => 90; positions.priceThen = at => at === T + 60_000 ? 120 : null;
    await told(2, [of(2, { coins: 0, end: [T, T + 2 * MIN] })]);
    assert.ok(say(open).includes('Average entry: 100 · price then 120') && say(open).includes('Price move: ≈ +20.0% in its favour'), say(open).join());
    positions.priceAt = () => null;
    await told(2, [of(2, { coins: 0, end: [T + 30_000, T + 30_000], endPrice: 110 })], [[T + 30_000, -1, 330_000, 110, 3, 1, 2, 7]]);
    positions.prefs.set({ group: 'losing' });
    assert.ok(!say(shut).some(l => l.startsWith('Its circle')), 'its circle is not among those shown');
    const b = positions.bubble(shut, 600, 200, 8, view, 1_000, 400);
    assert.ok(b && typeof b === 'object' && !b.line && !b.moving, 'and nothing is drawn from where it would stand');
    assert.match(say(open)[0]!, /· closed$/, 'from the bubble that opened it the line still runs: the bubble is there');
    positions.prefs.set({ group: 'profitable', minUsd: 1_000_000 });
    assert.ok(!say(shut).some(l => l.startsWith('Its circle')), 'smaller than the smallest shown');
    positions.prefs.set({ group: 'profitable', minUsd: 0 });
    // No longer followed here: known to the moment a check last found it, in the one circle where it opened; smaller since than the smallest shown, not ringed and not drawn.
    await told(2, [of(2, { until: T - 20_000 })], [[T + 30_000, 1, 330_000, 110, 1, 1, 2, 7]]);
    const add = { id: 'hyperliquid:BTC-PERP', t: T + 30_000, side: 'buy', usd: 330_000, price: 110 } as never, line = (v = view): [number, number] | undefined => { const b = positions.bubble(add, 608, 160, 8, v, 1_000, 400); return b && typeof b === 'object' ? b.line?.[0] as [number, number] | undefined : undefined; };
    assert.match(say(open)[0]!, /· open then$/);
    positions.priceThen = () => 120;
    assert.match(say(open)[1]!, /^Profit then: .*\+20\.0%$/);
    assert.equal(positions.drawnSets().reduce((n, d) => n + d.n, 0), 1, 'one circle for it');
    assert.ok(line() && line()![0] < 500 + 30, 'what was added to it runs from where it opened, never from where a check found it');
    positions.prefs.set({ group: 'profitable', minUsd: 400_000 });
    assert.deepEqual([line(), positions.drawnSets().reduce((n, d) => n + d.n, 0)], [undefined, 0]);
    positions.prefs.set({ group: 'profitable', minUsd: 0 });
    // A check of a moment ago found a third of it left: that is what its ring, its circle and its box go by.
    const left = livedDay(dots([]), parseLives(file([row(5, 12 * 60 + 8, 100, { coins0: 3_000, coins: 1_000, most: 3_000 })], now))!, null).drawn;
    days[0]!.dots = left; source.version++;
    assert.match(say(open)[0]!, /· still open$/);
    assert.ok(positions.ringOf(open));
    const near = { ...view, t0: T - 100_000, t1: T + 100_000 }, own = line(near)![0];
    env.bubbles = () => [{ x: 500, y: 203, r: 22, print: open }];
    assert.deepEqual([line(near)![0], own < 526], [528, true], 'round the bubble that opened it, a rounding away');
    env.bubbles = () => [{ x: 500, y: 203, r: 22, print: { ...(open as object), id: 'binance:BTCUSDT' } as never }, { x: 500, y: 203, r: 22, print: add }];
    assert.equal(line(near)![0], own, 'never round another that stands there');
    env.bubbles = () => [];
    positions.prefs.set({ group: 'profitable', minUsd: 200_000 });
    assert.deepEqual([positions.ringOf(open), positions.drawnSets().reduce((n, d) => n + d.n, 0)], [null, 0], 'under the smallest shown');
    positions.prefs.set({ group: 'profitable', minUsd: 0 });
    days.length = 0; source.version++;
    assert.match(say(open)[0]!, /· open then$/, 'no check has it: known to the moment it was followed to');
  } finally { Date.now = real; }
});

test('a position known from the checks alone stays open through a check cycle and one missed, and past that is said of its last check', () => {
  // A check's positions are some 35 minutes old when made and reach the page 5 to 15 minutes later, half an hour apart: 40 to 75 minutes old in a cycle.
  const asOf = DAY + 20 * HOUR, life: Life = { t: DAY + 6 * HOUR, first: 90_500, entry: 90_500, side: 1, coins0: 1, coins: 1, most: 1, steps: [], end: null, exact: false, asOf };
  for (const late of [40, 59, 61, 75, 105]) assert.equal(isStale(life, asOf + late * MIN), false, `${late} min after its check`);
  assert.equal(isStale(life, asOf + LIFE_STALE_MS + MIN), true, 'past the limit it is said of its last check');
  assert.equal(isStale({ ...life, stopped: true }, asOf + MIN), true, 'one no longer followed is so at once');
  assert.equal(isStale({ ...life, exact: true }, asOf + 11 * MIN), true, 'what the trades tell is read again within minutes');
});

test('a box\'s lines are made again as soon as a close\'s price they lacked comes in, within the same second', () => {
  const real = Date.now;
  try {
    Date.now = () => DAY + 2 * DAY_MS + 30_000;
    const day = dots([[60, 100, 100, 1]]), lived = livedDay(day, parseLives(file([row(1, 60, 100, { gone: 90, last: 60, end: 99 })]))!, null);
    // Closed as the trades told it, its price not yet known (a day file always carries its close's).
    const kept = { ...lived, drawn: { ...lived.drawn, life: (k: number) => { const l = lived.drawn.life!(k); return l && { ...l, end: { ...l.end!, price: null } }; } } };
    const source = { version: 1, days: () => [{ totals: { day: day.day, blocks: [] }, dots: day }], today: null, listen: () => () => {}, want: () => {} };
    const env = { tiers: () => true, service: () => true, phone: () => false, ent: () => 10, coin: () => 'BTC', replay: () => false, price: () => 0 };
    const positions = new Positions(env as unknown as PositionsEnv, new PositionsPrefs({ getItem: () => null, setItem: () => {} } as unknown as Storage), source as unknown as PositionsSource, { version: 1, of: (d: PositionsDots) => d === day ? kept : null, want: () => {}, listen: () => () => {}, held: null } as unknown as LivesSource);
    Object.defineProperty(positions, 'drawn', { get: () => true });
    positions.prefs.set({ group: 'profitable', minUsd: 0 });
    let close: number | null = null;
    positions.priceThen = () => close;
    positions.setTraces({ t0: DAY, t1: DAY + 2 * HOUR, p0: 0, p1: 1_000 });
    assert.deepEqual([positions.traces()!.sum.unpriced, positions.traces()!.traces[0]!.fixed], [1, false], 'its close\'s price still being read');
    close = 104;
    const area = positions.traces()!;
    assert.deepEqual([area.sum.unpriced, area.traces[0]!.price, area.traces[0]!.fixed], [0, 104, true]);
    Date.now = () => DAY + 2 * DAY_MS + 99_000;
    assert.equal(positions.traces(), area, 'every line fixed: kept, whatever the second');
  } finally { Date.now = real; }
});

test('in an area whose lines are drawn the circle lit answers the pointer, not a smaller one dimmed outside it', () => {
  const day = dots([[60, 500, 2_000_000, 1], [55, 500, 10_000, 1]].sort((a, b) => a[0]! - b[0]!) as never), lived = livedDay(day, parseLives(file([row(1, 60, 500, { coins0: 4_000, coins: 4_000 }), row(2, 55, 500, { coins0: 20, coins: 20 })]))!, null);
  const source = { version: 1, days: () => [{ totals: { day: day.day, blocks: [] }, dots: day }], today: null, listen: () => () => {}, want: () => {} }, lives = { version: 1, of: (d: PositionsDots): unknown => d === day ? lived : null, want: () => {}, listen: () => () => {}, held: null };
  const env = { tiers: () => true, service: () => true, phone: () => false, ent: () => 10, coin: () => 'BTC', replay: () => false, price: () => 501 };
  const positions = new Positions(env as unknown as PositionsEnv, new PositionsPrefs({ getItem: () => null, setItem: () => {} } as unknown as Storage), source as unknown as PositionsSource, lives as unknown as LivesSource);
  Object.defineProperty(positions, 'drawn', { get: () => true });
  positions.prefs.set({ group: 'profitable', minUsd: 0 });
  // A minute a pixel: the large one stands at 60, the small one at 55, and the pointer on 56.
  const view = { t0: DAY, t1: DAY + 1_000 * MIN, p0: 0, p1: 1_000 }, at = (): [number, boolean] | null => { const hit = positions.dotAt(56, 200, view, 1_000, 400, false); return hit && [hit.dots.usd[hit.i]!, hit.lit]; };
  assert.deepEqual(at(), [10_000, false], 'no area: the small one, drawn over the large');
  positions.setTraces({ t0: DAY + 58 * MIN, t1: DAY + 2 * HOUR, p0: 400, p1: 600 });
  assert.deepEqual(at(), [2_000_000, true]);
  positions.hush(true); assert.deepEqual(at(), [10_000, false], 'a flow row has its orders lit: the area lights none of its circles');
  positions.hush(false); assert.deepEqual(at(), [2_000_000, true]);
  positions.setTraces({ t0: DAY + 50 * MIN, t1: DAY + 58 * MIN, p0: 400, p1: 600 });
  assert.deepEqual(at(), [10_000, true], 'another area, the same place');
  positions.setTraces({ t0: DAY + 50 * MIN, t1: DAY + 2 * HOUR, p0: 400, p1: 500 });
  assert.deepEqual(at(), [10_000, false], 'an area below them holds neither');
});

test('a box with no line to draw leaves the map to what the pane lights; one that draws its lines takes it', () => {
  const day = dots([[60, 100, 100, 1]]), lived = livedDay(day, parseLives(file([row(1, 60, 100)]))!, null);
  const source = { version: 1, days: () => [{ totals: { day: day.day, blocks: [] }, dots: day }], today: null, listen: () => () => {}, want: () => {} }, lives = { version: 1, of: (d: PositionsDots): unknown => d === day ? lived : null, want: () => {}, listen: () => () => {}, held: null };
  const env = { tiers: () => true, service: () => true, phone: () => false, ent: () => 10, coin: () => 'BTC', replay: () => false, price: () => 101 };
  const positions = new Positions(env as unknown as PositionsEnv, new PositionsPrefs({ getItem: () => null, setItem: () => {} } as unknown as Storage), source as unknown as PositionsSource, lives as unknown as LivesSource);
  Object.defineProperty(positions, 'drawn', { get: () => true }); Object.defineProperty(positions, 'banded', { get: () => false });
  positions.prefs.set({ group: 'profitable', minUsd: 0 });
  let active: unknown = null;
  positions.layer.prepare = () => true as never; positions.layer.paint = ((_: unknown, o: { active: unknown }) => { active = o.active; }) as never;
  const view = { t0: DAY, t1: DAY + DAY_MS, p0: 0, p1: 1_000 }, block = { from: DAY, to: DAY + 4 * HOUR }, bar = { from: DAY, to: DAY + HOUR };
  const lit = (): [boolean, boolean] => { positions.paintOnMap({} as CanvasRenderingContext2D, view, 600, 100, 1); return [active !== null, positions.bar !== null]; };
  positions.setActive(block as never); positions.light({ pick: null, bar });
  assert.deepEqual(lit(), [true, true], 'no box');
  positions.setTraces({ t0: DAY, t1: DAY + 2 * HOUR, p0: 0, p1: 1_000 });
  assert.equal(positions.traces()!.traces.length, 1);
  assert.deepEqual(lit(), [false, false], 'its line is drawn: the pane lights nothing under it');
  positions.light(null); // the pane holds nothing: the map is drawn again for the box's lines alone
  // A row of the flow column with its orders lit: the one veil of the box lies over its lines, with none of its circles lit, and back.
  const told: string[] = [], g = globalThis as { Path2D?: unknown }, path = g.Path2D;
  let redraws = 0; positions.listen(() => { redraws++; });
  g.Path2D = class { moveTo(): void {} lineTo(): void {} arc(): void {} };
  positions.layer.spot = (_, o) => { told.push(`veil ${o.pick.items!.length}`); };
  const ctx = new Proxy({}, { get: (_, k) => k === 'measureText' ? () => ({ width: 20 }) : k === 'clip' ? () => { if (told.at(-1) !== 'lines') told.push('lines'); } : () => {}, set: () => true }) as unknown as CanvasRenderingContext2D;
  const over = (): string[] => { told.length = 0; positions.paintOver(ctx, view, 600, 100, 1); return [...told]; };
  try {
    assert.deepEqual(over(), ['veil 1', 'lines']);
    positions.hush(true); assert.equal(redraws, 1, 'the map is drawn again for it, with no group lit in the pane');
    assert.deepEqual(over(), ['lines', 'veil 0']);
    positions.hush(true); assert.equal(redraws, 1, 'said in every frame, drawn once');
    positions.hush(false); assert.equal(redraws, 2); assert.deepEqual(over(), ['veil 1', 'lines']);
  } finally { g.Path2D = path; }
  positions.light({ pick: null, bar });
  positions.setTraces({ t0: DAY, t1: DAY + 2 * HOUR, p0: 5_000, p1: 6_000 });
  assert.deepEqual([positions.tracing, ...lit()], [true, true, true], 'a box with no circle in it');
  positions.setTraces({ t0: DAY, t1: DAY + 2 * HOUR, p0: 0, p1: 1_000 });
  lives.of = () => null; lives.version++;
  assert.deepEqual([positions.tracing, ...lit()], [true, true, true], 'a view too wide for the lines: the panel is still told when they come back');
});

test('a circle read from the trades that a check found by its number is that check\'s row: it opens the trader card, keyed by the day whose file holds the row', () => {
  const NEXT = DAY + DAY_MS;
  const check1: PositionsDots = { ...dots([[12 * 60 + 8, 100, 100, 1]]), lifeId: Float64Array.of(41) };
  const later = dots([[24 * 60 + 5, 300, 300, 1]], DAY + 2 * DAY_MS), check2: PositionsDots = { ...later, day: '2026-01-06', dayStart: NEXT, lifeId: Float64Array.of(52) };
  const big = { coins: 1_000 };
  const told = parseLiveOrders(live({ numbered: true, positions: [[...position(1, T, 100, big), 41], [...position(3, T + 6 * HOUR, 500, big), 0], [...position(2, NEXT - 10 * MIN, 300, big), 52]] }))!.positions;
  const orders = { version: 1, at: NEXT + HOUR, positions: told, listen: () => () => {}, want: () => {}, labelOf: () => null, positionOf: () => null, knownTo: () => Infinity, lifeOf: (p: LivePosition) => liveLife(p, NEXT + HOUR), floor: 25_000 };
  const source = { version: 1, days: () => [{ totals: { day: '2026-01-05', blocks: [] }, dots: check1 }, { totals: { day: '2026-01-06', blocks: [] }, dots: check2 }], today: null, listen: () => () => {}, want: () => {} };
  const env = { tiers: () => true, service: () => true, phone: () => false, ent: () => 10, coin: () => 'BTC', replay: () => false };
  const positions = new Positions(env as unknown as PositionsEnv, new PositionsPrefs({ getItem: () => null, setItem: () => {} } as unknown as Storage), source as unknown as PositionsSource, null, orders as unknown as LiveOrders);
  positions.prefs.set({ group: 'all' });
  Object.defineProperty(positions, 'drawn', { get: () => true });
  const fresh = positions.drawnSets().find(d => d.live)!;
  const row = (t: number): [number, number] => { const i = [...fresh.t].indexOf(t); return [fresh.lifeId![i]!, fresh.lifeDay![i]!]; };
  assert.deepEqual(row(T), [41, DAY]);
  assert.deepEqual(row(NEXT - 10 * MIN), [52, NEXT], 'opened before midnight, found after it: the next day\'s file');
  assert.deepEqual(row(T + 6 * HOUR), [0, 0], 'no check found it: no row');
  const view = { t0: DAY, t1: DAY + 2 * DAY_MS, p0: 0, p1: 1_000 }, pw = 800, ph = 400, got: unknown[] = [];
  positions.onTrader = c => { got.push(c.key); return true; };
  const click = (t: number, price: number): boolean => positions.click((t - view.t0) / (view.t1 - view.t0) * pw, (view.p1 - price) / (view.p1 - view.p0) * ph, view, pw, ph, false, { left: 0, top: 0 });
  assert.equal(click(NEXT - 10 * MIN, 300), true);
  assert.equal(click(T, 100), true);
  assert.equal(click(T + 6 * HOUR, 500), false, 'one with no row opens nothing');
  assert.deepEqual(got, [{ day: '2026-01-06', id: 52 }, { day: '2026-01-05', id: 41 }]);
});

test('a reused row id across midnight never opens another trader\'s card: time filters earlier rows and ambiguous pairs are declined', () => {
  const NEXT = DAY + DAY_MS, big = { coins: 1_000 };
  const make = (aliceMin: number): { fresh: PositionsDots; clicked: unknown[]; ok: boolean } => {
    const check1: PositionsDots = { ...dots([[aliceMin, 100, 100_000, 1]]), lifeId: Float64Array.of(1) };
    const later = dots([[24 * 60 + 5, 300, 300_000, 1]], DAY + 2 * DAY_MS), check2: PositionsDots = { ...later, day: '2026-01-06', dayStart: NEXT, lifeId: Float64Array.of(1) };
    const told = parseLiveOrders(live({ numbered: true, positions: [[...position(2, NEXT + 2 * MIN, 300, big), 1]] }))!.positions;
    const orders = { version: 1, at: NEXT + HOUR, positions: told, listen: () => () => {}, want: () => {}, labelOf: () => null, positionOf: () => null, knownTo: () => Infinity, lifeOf: (p: LivePosition) => liveLife(p, NEXT + HOUR), floor: 25_000 };
    const source = { version: 1, days: () => [{ totals: { day: '2026-01-05', blocks: [] }, dots: check1 }, { totals: { day: '2026-01-06', blocks: [] }, dots: check2 }], today: null, listen: () => () => {}, want: () => {} };
    const env = { tiers: () => true, service: () => true, phone: () => false, ent: () => 10, coin: () => 'BTC', replay: () => false };
    const positions = new Positions(env as unknown as PositionsEnv, new PositionsPrefs({ getItem: () => null, setItem: () => {} } as unknown as Storage), source as unknown as PositionsSource, null, orders as unknown as LiveOrders);
    positions.prefs.set({ group: 'all' });
    Object.defineProperty(positions, 'drawn', { get: () => true });
    const view = { t0: DAY, t1: DAY + 2 * DAY_MS, p0: 0, p1: 1_000 }, pw = 800, ph = 400, clicked: unknown[] = [];
    positions.onTrader = c => { clicked.push(c.key); return true; };
    const ok = positions.click((NEXT + 2 * MIN - view.t0) / (view.t1 - view.t0) * pw, (view.p1 - 300) / (view.p1 - view.p0) * ph, view, pw, ph, false, { left: 0, top: 0 });
    return { fresh: positions.drawnSets().find(d => d.live)!, clicked, ok };
  };
  // Alice opened at 08:00 yesterday (outside Bob's 5-min window): Bob at 00:02 uniquely resolves to today's ID 1.
  const separate = make(8 * 60);
  assert.deepEqual([separate.ok, separate.clicked, separate.fresh.lifeId![0], separate.fresh.lifeDay![0]], [true, [{ day: '2026-01-06', id: 1 }], 1, NEXT]);
  // Alice opened at 23:58 yesterday (inside Bob's 5-min window on the same side): ambiguous -> declined instead of opening Alice.
  const ambiguous = make(23 * 60 + 58);
  assert.deepEqual([ambiguous.ok, ambiguous.clicked, ambiguous.fresh.lifeId![0], ambiguous.fresh.lifeDay![0]], [false, [], 0, 0]);
});

test('a legacy likeness match never overwrites an exact numeric match, and a view ending at midnight requests the next day for an unmatched cross-midnight row', () => {
  const NEXT = DAY + DAY_MS, big = { coins: 1_000 };
  // 1) Legacy (life: null) candidate close to row 52 cannot steal row 52 from the numbered live position.
  const check: PositionsDots = { ...dots([[12 * 60 + 8, 100, 100_000, 1]]), lifeId: Float64Array.of(52) };
  const numbered = parseLiveOrders(live({ numbered: true, positions: [[...position(1, T, 100, { band: 2, coins: 1_000 }), 52]] }))!.positions[0]!;
  const legacy = parseLiveOrders(live({ positions: [position(2, T + 5_000, 100, { band: 2, coins: 1_000 })] }))!.positions[0]!;
  const { gives } = seenTwice([numbered, legacy], [check], () => Infinity, () => 100);
  assert.equal(gives.get(check)?.get(0), 1, 'exact numeric match stays assigned to the numbered position');
  // 2) View ending at midnight with a 23:58 live position (life: 52) widens source/lives want into the next UTC day.
  const check1: PositionsDots = { ...dots([[12 * 60 + 8, 100, 100_000, 1]]), lifeId: Float64Array.of(41) };
  const later = dots([[24 * 60 + 5, 300, 300_000, 1]], DAY + 2 * DAY_MS), check2: PositionsDots = { ...later, day: '2026-01-06', dayStart: NEXT, lifeId: Float64Array.of(52) };
  const told = parseLiveOrders(live({ numbered: true, positions: [[...position(2, NEXT - 2 * MIN, 300, big), 52]] }))!.positions;
  const orders = { version: 1, at: NEXT + HOUR, positions: told, listen: () => () => {}, want: () => {}, labelOf: () => null, positionOf: () => null, knownTo: () => Infinity, lifeOf: (p: LivePosition) => liveLife(p, NEXT + HOUR), floor: 25_000 };
  const loaded: { totals: { day: string; blocks: never[] }; dots: PositionsDots }[] = [{ totals: { day: '2026-01-05', blocks: [] }, dots: check1 }];
  const askedSource: [number, number][] = [], askedLives: [number, number][] = [];
  const source = { version: 1, days: () => loaded, today: null, listen: () => () => {}, want: (t0: number, t1: number) => { askedSource.push([t0, t1]); } };
  const lives = { version: 1, held: null, of: () => null, want: (t0: number, t1: number) => { askedLives.push([t0, t1]); }, listen: () => () => {}, waits: () => false };
  const env = { tiers: () => true, service: () => true, phone: () => false, ent: () => 10, coin: () => 'BTC', replay: () => false };
  const positions = new Positions(env as unknown as PositionsEnv, new PositionsPrefs({ getItem: () => null, setItem: () => {} } as unknown as Storage), source as unknown as PositionsSource, lives as unknown as LivesSource, orders as unknown as LiveOrders);
  positions.prefs.set({ group: 'all' });
  Object.defineProperty(positions, 'drawn', { get: () => true });
  positions.layer.prepare = () => {}; positions.layer.paint = () => {};
  const view = { t0: DAY, t1: NEXT, p0: 0, p1: 1_000 };
  positions.paintOnMap({} as CanvasRenderingContext2D, view, 800, 400, 1);
  assert.ok(askedSource[0]![1] > NEXT && askedLives[0]![1] > NEXT, 'both loaders request the next UTC day past midnight');
  loaded.push({ totals: { day: '2026-01-06', blocks: [] }, dots: check2 }); source.version++;
  const got: unknown[] = [];
  positions.onTrader = c => { got.push(c.key); return true; };
  assert.equal(positions.click((NEXT - 2 * MIN - view.t0) / (view.t1 - view.t0) * 800, (view.p1 - 300) / (view.p1 - view.p0) * 400, view, 800, 400, false, { left: 0, top: 0 }), true);
  assert.deepEqual(got, [{ day: '2026-01-06', id: 52 }]);
});

test('after dotsFrom drops a smaller live row, the surviving cross-midnight circle\'s click, favourite star, and trader ring all use the check file\'s UTC day', () => {
  const NEXT = DAY + DAY_MS, big = { coins: 1_000 };
  const check1: PositionsDots = { ...dots([[12 * 60 + 8, 100, 100_000, 1]]), lifeId: Float64Array.of(41) };
  const later = dots([[24 * 60 + 5, 300, 300_000, 1]], DAY + 2 * DAY_MS), check2: PositionsDots = { ...later, day: '2026-01-06', dayStart: NEXT, lifeId: Float64Array.of(52) };
  // Row 0 ($100K) is dropped by minUsd = $150K; Row 1 ($300K, opened 23:50, found 00:05 next day) survives remapped to index 0; Row 2 ($500K, life: 0) survives at index 1.
  const told = parseLiveOrders(live({ numbered: true, positions: [[...position(1, T, 100, big), 41], [...position(3, T + 6 * HOUR, 500, big), 0], [...position(2, NEXT - 10 * MIN, 300, big), 52]] }))!.positions;
  const orders = { version: 1, at: NEXT + HOUR, positions: told, listen: () => () => {}, want: () => {}, labelOf: () => null, positionOf: () => null, knownTo: () => Infinity, lifeOf: (p: LivePosition) => liveLife(p, NEXT + HOUR), floor: 25_000 };
  const source = { version: 1, days: () => [{ totals: { day: '2026-01-05', blocks: [] }, dots: check1 }, { totals: { day: '2026-01-06', blocks: [] }, dots: check2 }], today: null, listen: () => () => {}, want: () => {} };
  const env = { tiers: () => true, service: () => true, phone: () => false, ent: () => 10, coin: () => 'BTC', replay: () => false };
  const positions = new Positions(env as unknown as PositionsEnv, new PositionsPrefs({ getItem: () => null, setItem: () => {} } as unknown as Storage), source as unknown as PositionsSource, null, orders as unknown as LiveOrders);
  positions.prefs.set({ group: 'all', minUsd: 150_000 });
  Object.defineProperty(positions, 'drawn', { get: () => true });
  const fresh = positions.drawnSets().find(d => d.live)!;
  assert.equal(fresh.n, 2, 'dotsFrom dropped the $100K row');
  const idx = [...fresh.t].indexOf(NEXT - 10 * MIN);
  assert.deepEqual([fresh.lifeId![idx], fresh.lifeDay![idx], fresh.life!(idx)!.first], [52, NEXT, 300]);
  const view = { t0: DAY, t1: DAY + 2 * DAY_MS, p0: 0, p1: 1_000 }, pw = 800, ph = 400, got: unknown[] = [];
  positions.onTrader = c => { got.push(c.key); return true; };
  const cx = (NEXT - 10 * MIN - view.t0) / (view.t1 - view.t0) * pw, cy = (view.p1 - 300) / (view.p1 - view.p0) * ph;
  assert.equal(positions.click(cx, cy, view, pw, ph, false, { left: 0, top: 0 }), true);
  assert.deepEqual(got, [{ day: '2026-01-06', id: 52 }]);
  const stars: [number, number][] = [], rings: { x: number; y: number; lw: number }[] = [];
  let lineWidth = 1;
  const ctx = new Proxy({}, {
    get: (_, k) => k === 'moveTo' ? (x: number, y: number) => { stars.push([x, y]); } : k === 'arc' ? (x: number, y: number) => { rings.push({ x, y, lw: lineWidth }); } : () => {},
    set: (_, k, v) => { if (k === 'lineWidth') lineWidth = v as number; return true; },
  }) as unknown as CanvasRenderingContext2D;
  // Wrong day ('2026-01-05') draws neither star nor ring; check file's day ('2026-01-06') draws both on the remapped circle.
  positions.setFavouriteRings({ key: 'wrong', byDay: new Map([['2026-01-05', new Set([52])]]) } as unknown as Parameters<typeof positions.setFavouriteRings>[0]);
  positions.setTraderRings({ keys: new Set(['2026-01-05|52']), selected: '2026-01-05|52', only: false });
  positions.paintOver(ctx, view, pw, ph, 1);
  assert.deepEqual([stars.length, rings.length], [0, 0]);
  positions.setFavouriteRings({ key: 'right', byDay: new Map([['2026-01-06', new Set([52])]]) } as unknown as Parameters<typeof positions.setFavouriteRings>[0]);
  positions.setTraderRings({ keys: new Set(['2026-01-06|52']), selected: '2026-01-06|52', only: false });
  positions.paintOver(ctx, view, pw, ph, 1);
  assert.equal(stars.length, 1, 'favourite star drawn for 2026-01-06');
  assert.equal(rings.length, 1, 'trader ring drawn for 2026-01-06');
  assert.ok(Math.abs(rings[0]!.x - cx) < 1 && Math.abs(rings[0]!.y - cy) < 1 && rings[0]!.lw === 2, 'selected ring sits on the surviving circle');
});

test('parseLiveOrders reads per-file wallet addresses, validates lowercase hex, tolerates old files, and bumps version when an address appears', async () => {
  const WA = `0x${'ab'.repeat(20)}`, WB = `0x${'cd'.repeat(20)}`;
  const body = {
    ...(live({ positions: [] }) as Record<string, unknown>),
    wallets: [WA, `0x${'AB'.repeat(20)}`, '0x1234', 42, WB],
    position: [...POSITION, 'life', 'accountSize', 'wallet'],
    positions: [
      [...position(1, T, 100), 0, null, 0],
      [...position(2, T + MIN, 100), 0, null, 0],
      [...position(3, T + 2 * MIN, 100), 0, null, 1],
      [...position(4, T + 3 * MIN, 100), 0, null, 2],
      [...position(5, T + 4 * MIN, 100), 0, null, 3],
      [...position(6, T + 5 * MIN, 100), 0, null, 4],
      [...position(7, T + 6 * MIN, 100), 0, null, null],
      [...position(8, T + 7 * MIN, 100), 0, null, -1],
      [...position(9, T + 8 * MIN, 100), 0, null, 99],
      [...position(10, T + 9 * MIN, 100), 0, null, 1.5],
      [...position(11, T + 10 * MIN, 100), 0, null, '0'],
    ],
  };
  const parsed = parseLiveOrders(body)!;
  assert.deepEqual(
    parsed.positions.map(p => [p.id, p.address]),
    [[1, WA], [2, WA], [3, null], [4, null], [5, null], [6, WB], [7, null], [8, null], [9, null], [10, null], [11, null]],
    'only lowercase 0x + 40 hex at a valid integer index is accepted',
  );
  // Old file with neither wallets table nor wallet column parses cleanly with null addresses.
  const old = parseLiveOrders(live({ positions: [position(1, T, 100)] }))!;
  assert.equal(old.positions[0]!.address, null);
  // Missing wallets array with a wallet column is tolerated without crashing.
  const noTable = parseLiveOrders({ ...body, wallets: undefined })!;
  assert.ok(noTable.positions.every(p => p.address === null));

  // A position whose address arrives later (e.g. recovered after restart) bumps LiveOrders.version.
  let now = T;
  const answers: Record<string, unknown> = {}, orders = new LiveOrders(reads(answers, { now: () => now }));
  const feed = async (wallets: string[], idx: number | null): Promise<number> => {
    now += 11_000;
    answers['positions-live.json'] = {
      ...(live({ at: now, positions: [] }) as Record<string, unknown>),
      wallets,
      position: [...POSITION, 'life', 'accountSize', 'wallet'],
      positions: [[...position(1, T - MIN, 100), 0, null, idx]],
    };
    orders.want(T - HOUR, now);
    await wait();
    return orders.version;
  };
  const v1 = await feed([], null);
  assert.equal(orders.positions[0]!.address, null);
  const v2 = await feed([WA], 0);
  assert.equal(v2, v1 + 1);
  assert.equal(orders.positions[0]!.address, WA);
  assert.equal(await feed([WA], 0), v2, 'unchanged address does not bump version');
});

test('live circles with no check row open the card by address, and trader rings, Only this trader, and favourite stars match them by exact address after minUsd filtering', () => {
  const WA = `0x${'ab'.repeat(20)}`, WB = `0x${'cd'.repeat(20)}`;
  const check1: PositionsDots = { ...dots([[12 * 60 + 8, 700, 700_000, 1]]), lifeId: Float64Array.of(41) };
  const told = parseLiveOrders({
    ...(live({ at: T + 10 * HOUR, positions: [] }) as Record<string, unknown>),
    wallets: [WA, WB],
    position: [...POSITION, 'life', 'accountSize', 'wallet'],
    positions: [
      // In time order, as LiveOrders hands them over (the hit test reads them by time).
      // id 6 ($700K, WA, paired to check row 41) -> survives at index 0.
      [...position(6, T, 700, { coins: 1_000 }), 41, null, 0],
      // id 1 ($100K) dropped by minUsd = 150_000 to verify freshIds alignment after dotsFrom.
      [...position(1, T + HOUR, 100, { coins: 1_000 }), 0, null, 0],
      // id 2 ($300K, WA, life 0, open) -> survives at index 1.
      [...position(2, T + 2 * HOUR, 300, { coins: 1_000 }), 0, null, 0],
      // id 3 ($400K, WA, life 0, closed) -> survives at index 2.
      [...position(3, T + 3 * HOUR, 400, { coins: 1_000, end: [T + 3 * HOUR + 5 * MIN, T + 3 * HOUR + 5 * MIN], endPrice: 410 }), 0, null, 0],
      // id 4 ($300K, WB, life 0, open; same entry & size as id 2 to verify no price/size guessing) -> survives at index 3.
      [...position(4, T + 4 * HOUR, 300, { coins: 1_000 }), 0, null, 1],
      // id 5 ($500K, no address, life 0) -> survives at index 4.
      [...position(5, T + 5 * HOUR, 500, { coins: 1_000 }), 0, null, null],
    ],
  })!.positions;
  const orders = { version: 1, at: T + 10 * HOUR, positions: told, listen: () => () => {}, want: () => {}, labelOf: () => null, positionOf: (id: number) => told.find(p => p.id === id) ?? null, knownTo: () => T + 10 * HOUR, lifeOf: (p: LivePosition) => liveLife(p, T + 10 * HOUR), floor: 25_000 };
  const source = { version: 1, days: () => [{ totals: { day: '2026-01-05', blocks: [] }, dots: check1 }], today: null, listen: () => () => {}, want: () => {} };
  const env = { tiers: () => true, service: () => true, phone: () => false, ent: () => 10, coin: () => 'BTC', replay: () => false };
  const positions = new Positions(env as unknown as PositionsEnv, new PositionsPrefs({ getItem: () => null, setItem: () => {} } as unknown as Storage), source as unknown as PositionsSource, null, orders as unknown as LiveOrders);
  positions.prefs.set({ group: 'all', minUsd: 150_000 });
  Object.defineProperty(positions, 'drawn', { get: () => true });

  const view = { t0: DAY, t1: DAY + DAY_MS, p0: 0, p1: 1_000 }, pw = 800, ph = 400;
  const xy = (t: number, price: number): [number, number] => [(t - view.t0) / (view.t1 - view.t0) * pw, (view.p1 - price) / (view.p1 - view.p0) * ph];
  const clicks: Clicked[] = [];
  positions.onTrader = c => { clicks.push(c); return true; };

  // Live circle with life 0 and address opens by address with live id.
  assert.equal(positions.click(...xy(T + 2 * HOUR, 300), view, pw, ph, false, { left: 0, top: 0 }), true);
  assert.deepEqual(clicks[0]!.live, { id: 2, address: WA });
  assert.equal(clicks[0]!.key.id, 0);
  // Old live circle with no address opens nothing.
  assert.equal(positions.click(...xy(T + 5 * HOUR, 500), view, pw, ph, false, { left: 0, top: 0 }), false);
  // Live circle paired to a check row keeps its check-row key (no live fallback).
  assert.equal(positions.click(...xy(T, 700), view, pw, ph, false, { left: 0, top: 0 }), true);
  assert.deepEqual(clicks[1]!.key, { day: '2026-01-05', id: 41 });
  assert.equal(clicks[1]!.live, undefined);

  // Trader rings & Only this trader recognise WA's live circles by exact address, never WB's or unaddressed ones.
  let spotOnly: ((d: PositionsDots, i: number) => boolean) | undefined;
  positions.layer.spot = (_, o) => { spotOnly = o.pick.only; };
  const rings: { x: number; y: number; lw: number }[] = [], starPaths: { filled: boolean; count: number }[] = [];
  let lineWidth = 1, pathMoves = 0;
  const ctx = new Proxy({}, {
    get: (_, k) => k === 'beginPath' ? () => { pathMoves = 0; }
      : k === 'moveTo' ? () => { pathMoves++; }
      : k === 'fill' ? () => { if (pathMoves > 0) starPaths.push({ filled: true, count: pathMoves }); }
      : k === 'stroke' ? () => { if (pathMoves > 0 && lineWidth === 1.25) starPaths.push({ filled: false, count: pathMoves }); }
      : k === 'arc' ? (x: number, y: number) => { rings.push({ x, y, lw: lineWidth }); }
      : () => {},
    set: (_, k, v) => { if (k === 'lineWidth') lineWidth = v as number; return true; },
  }) as unknown as CanvasRenderingContext2D;

  positions.setTraderRings({ keys: new Set(['2026-01-05|41', 'live:2']), selected: 'live:2', only: true, address: WA });
  positions.paintOver(ctx, view, pw, ph, 1);
  const fresh = positions.drawnSets().find(d => d.live)!;
  assert.ok(spotOnly, 'Only this trader invoked layer.spot');
  const idxOf = (t: number): number => [...fresh.t].indexOf(t);
  assert.deepEqual(
    [T, T + 2 * HOUR, T + 3 * HOUR, T + 4 * HOUR, T + 5 * HOUR].map(t => spotOnly!(fresh, idxOf(t))),
    [true, true, true, false, false],
    'WA circles kept bright (incl. life 0), WB (same entry/size) and null-address dimmed',
  );
  assert.equal(rings.length, 3, 'all three WA circles ringed');
  const [x2, y2] = xy(T + 2 * HOUR, 300);
  const selRing = rings.find(r => r.lw === 2)!;
  assert.ok(Math.abs(selRing.x - x2) < 1 && Math.abs(selRing.y - y2) < 1, 'live:2 carries the strong selected ring');

  // Favourite stars: a starred wallet with zero checked rows still stars its live circles (open filled, closed outlined).
  rings.length = 0; starPaths.length = 0;
  positions.setTraderRings(null);
  const fav = new FavouriteRings(new Map([[WA, { address: WA, lives: [], total: 0, days: new Map(), more: [], unread: [] }]]));
  assert.equal(fav.byDay.size, 0);
  assert.ok(fav.addresses.has(WA));
  positions.setFavouriteRings(fav);
  positions.paintOver(ctx, view, pw, ph, 1);
  assert.deepEqual(starPaths, [{ filled: false, count: 1 }, { filled: true, count: 2 }], '1 closed outline star (id 3) and 2 open filled stars (ids 2 & 6), none on WB or null');
});
