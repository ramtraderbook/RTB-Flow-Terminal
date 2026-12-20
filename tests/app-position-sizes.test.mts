/** The circles by the size of their traders' accounts (Karl, 2026-12-16): the column the service writes since 2026-12-17, read in each file, and what it lights. The figures are made up. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { DAY_MS, NOT_TOLD, accountFrom, parseDots, type PositionsDots } from '../src/app/positions/format.ts';
import { livedDay, parseLives, parseSince } from '../src/app/positions/lives.ts';
import { liveDots, liveLife, parseLiveOrders, whoseOf, type LiveOrders } from '../src/app/positions/live-orders.ts';
import type { LivesSource } from '../src/app/positions/lives-source.ts';
import { SIZE_GROUPS, bandOf, dotShown, dotsFrom, halfOf, isGroup, sizeOf, type LitGroup } from '../src/app/positions/model.ts';
import { groupLabel, unreadWords } from '../src/app/positions/group-words.ts';
import { barSentence, legendSentence, legendTitle } from '../src/app/positions/legend.ts';
import { Positions, type PositionsEnv } from '../src/app/positions/positions.ts';
import { PositionsPrefs, readPositionsSettings } from '../src/app/positions/settings.ts';
import type { PositionsSource } from '../src/app/positions/source.ts';
import { flowBandOrder } from '../src/app/group-flows.ts';
import { traderName } from '../src/app/hl-sides.ts';
import { setTimeZone } from '../src/app/format.ts';
import type { LiveFlowPick } from '../src/app/live-flows.ts';

const DAY = Date.parse('2026-01-05T00:00:00Z'), MIN = 60_000, HOUR = 60 * MIN, M = DAY / MIN, anchor = { asOf: DAY + DAY_MS, createdAt: DAY + DAY_MS, fetchedAt: DAY + DAY_MS };
const DOT = ['openTimeMin', 'entryPrice', 'usd', 'side', 'group', 'band', 'accountSize'];
const LIFE = ['id', 'openTimeMin', 'entryPrice', 'long', 'group', 'band', 'coins0', 'coins', 'most', 'entry', 'steps', 'lastMin', 'goneMin', 'endPrice', 'accountSize'];
const POSITION = ['id', 't', 'price', 'long', 'band', 'coins0', 'coins', 'most', 'entry', 'steps', 'until', 'end', 'endPrice', 'life', 'accountSize'];
const ORDER = ['t', 'side', 'usd', 'price', 'did', 'long', 'band', 'position'];
const source = (path: string): string => fs.readFileSync(path, 'utf8').replace(/\r\n/g, '\n');
/** A day's dots, `[minute, usd, account]`, each longer than the first; `cut`: columns left off the end, as an older service wrote them. */
const dots = (rows: readonly [number, number, unknown][], cut = 0, day = DAY): PositionsDots => parseDots({ v: 1, coin: 'BTC', day: new Date(day).toISOString().slice(0, 10), anchor, row: DOT.slice(0, DOT.length - cut), rows: rows.map(([m, usd, account]) => [(day / MIN) + m, 100, usd, 'long', 'profitable', 2, account].slice(0, DOT.length - cut)) })!;
/** A position followed: opened `m` minutes in at 100, of `usd`. */
const life = (id: number, m: number, usd: number, account: unknown, cut = 0): unknown[] => [id, M + m, 100, 1, 1, 2, usd / 100, usd / 100, usd / 100, 100, [], M + 1439, null, null, account].slice(0, LIFE.length - cut);
const lives = (rows: unknown[], cut = 0): unknown => ({ v: 1, coin: 'BTC', day: '2026-01-05', asOf: DAY + DAY_MS, floor: 10_000, group: ['other', 'profitable', 'losing', 'unlabelled'], row: LIFE.slice(0, LIFE.length - cut), rows });
const live = (positions: unknown[], cut = 0): unknown => ({ v: 1, coin: 'BTC', at: DAY + HOUR, since: DAY, floor: 25_000, holes: [], order: ORDER, orders: [], position: POSITION.slice(0, POSITION.length - cut), positions });
const position = (id: number, m: number, account: unknown, cut = 0, numbered = 0): unknown[] => [id, DAY + m * MIN, 100, 1, 2, 1, 10, 10, 100, [], 0, null, null, numbered, account].slice(0, POSITION.length - cut);
const pickOf = (index: number): LiveFlowPick => ({ kind: 'band', split: 'size', key: flowBandOrder('size').find(b => b.index === index)!.key, index });

test('the eight by account size are named as the lanes are, and can be chosen in the pane as well', () => {
  for (const { key, index } of flowBandOrder('size')) assert.equal(groupLabel(SIZE_GROUPS[index]!), traderName(key), 'the files\' order is the lanes\' order');
  SIZE_GROUPS.forEach((group, i) => { assert.equal(sizeOf(group), i); assert.equal(bandOf(group), -1); assert.equal(halfOf(group), 'all', 'it has traders of both halves'); assert.ok(isGroup(group)); });
  for (const group of ['all', 'profitable', 'pnl:3'] as LitGroup[]) assert.equal(sizeOf(group), -1);
  assert.equal(readPositionsSettings(JSON.stringify({ v: 1, group: 'size:3' })).group, 'size:3');
});

test('a dot\'s account size: one of the eight, none of them, or not known; a file that tells it of no dot does not tell it', () => {
  assert.deepEqual([0, 7, -1, null, undefined, 8, -2, 2.5, '3', NaN].map(accountFrom), [0, 7, -1, NOT_TOLD, NOT_TOLD, NOT_TOLD, NOT_TOLD, NOT_TOLD, NOT_TOLD, NOT_TOLD]);
  // Out of order in the file: each keeps its own.
  const d = dots([[9, 900, 7], [1, 100, 0], [5, 500, -1], [3, 300, null]]);
  assert.deepEqual([[...d.usd], [...d.account!]], [[100, 300, 500, 900], [0, NOT_TOLD, -1, 7]]);
  assert.deepEqual([...dotsFrom(d, 400).account!], [-1, 7], 'cut to the sizes shown');
  assert.deepEqual([...dotsFrom(d, 0, { has: (i: number) => i === 0 } as never).account!], [NOT_TOLD, -1, 7]);
  for (const older of [dots([[1, 100, 0]], 1), dots([[1, 100, 0]], 2), dots([[1, 100, null], [2, 100, null]])]) { assert.equal(older.account, undefined); assert.equal(dotsFrom(older, 0).account, undefined); for (const g of SIZE_GROUPS) assert.ok(!dotShown(older, 0, g)); }
  const own = (of: PositionsDots): unknown[] => [[...of.t], [...of.price], [...of.usd], [...of.side], [...of.group]];
  assert.deepEqual(own(dots([[1, 100, 4], [2, 50, 1]])), own(dots([[1, 100, 4], [2, 50, 1]], 2)), 'nothing else is read differently');
});

test('a position followed: its own file\'s size, else its dot\'s; a change that does not tell it takes nothing back, and one only told of later is learnt', () => {
  const day = dots([[10, 1_000, 3], [20, 2_000, null], [30, 3_000, 5]]), file = parseLives(lives([life(1, 10, 1_000, 6), life(2, 20, 2_000, 4), life(3, 30, 3_000, null), life(4, 40, 4_000, null)]))!;
  const drawn = livedDay(day, file, null).drawn, sizes = (of: PositionsDots): unknown => Object.fromEntries([...of.usd].map((usd, i) => [usd, of.account?.[i]]));
  assert.deepEqual(sizes(drawn), { 1000: 6, 2000: 4, 3000: 5, 4000: NOT_TOLD });
  const since = (account: unknown): PositionsDots => livedDay(day, file, parseSince({ ...(lives([]) as object), day: undefined, from: DAY, held: { n: 1, tenths: Array.from({ length: 9 }, () => null) }, days: { '2026-01-05': [life(1, 10, 1_000, account), life(4, 40, 4_000, 2)] } })).drawn;
  assert.deepEqual([sizes(since(null)), sizes(since(-1))], [{ 1000: 6, 2000: 4, 3000: 5, 4000: 2 }, { 1000: -1, 2000: 4, 3000: 5, 4000: 2 }]);
  // Files of before: the positions as ever, and no size told.
  const older = livedDay(dots([[10, 1_000, 0], [20, 2_000, 0]], 1), parseLives(lives([life(1, 10, 1_000, 0, 1), life(2, 20, 2_000, 0, 1)], 1))!, null).drawn;
  assert.deepEqual([older.n, older.account], [2, undefined]);
  // A new file beside old dots, and the other way round.
  assert.deepEqual([...livedDay(dots([[10, 1_000, 0]], 1), parseLives(lives([life(1, 10, 1_000, 6)]))!, null).drawn.account!], [6]);
  assert.deepEqual([...livedDay(dots([[10, 1_000, 6]]), parseLives(lives([life(1, 10, 1_000, 0, 1)], 1))!, null).drawn.account!], [6]);
});

test('a position read from the trades: the size its file tells, the check\'s word over it, and none where neither does', () => {
  const read = (rows: unknown[], cut = 0) => parseLiveOrders(live(rows, cut))!.positions, [a, b, c] = read([position(1, 1, 3), position(2, 2, null), position(3, 3, -1)]);
  assert.deepEqual([a!.account, b!.account, c!.account, read([position(1, 1, 3, 1)], 1)[0]!.account], [3, undefined, -1, undefined]);
  const found = (account?: number) => ({ t: DAY, group: 1, band: 2, ...(account === undefined ? {} : { account }) });
  assert.deepEqual([whoseOf(a!, undefined), whoseOf(a!, found(5)), whoseOf(a!, found()), whoseOf(a!, found(NOT_TOLD)), whoseOf(b!, undefined), whoseOf(b!, found(0)), whoseOf(a!, { t: DAY, group: 3, band: -1, account: 6 })].map(w => w.account), [3, 5, 3, 3, NOT_TOLD, 0, 6]);
  const set = (p: typeof a[], told = new Map<number, ReturnType<typeof found>>()) => liveDots(p as never, { at: DAY + HOUR, checkedTo: () => 0, counted: new Map(), told, lifeOf: q => liveLife(q, DAY + HOUR) })!;
  assert.deepEqual([...set([a, b, c]).account!], [3, NOT_TOLD, -1]); assert.deepEqual([...set([a, b, c], new Map([[2, found(7)]])).account!], [3, 7, -1]);
  assert.equal(set([b]).account, undefined, 'a file that says it of none');
});

/** Two days: the first's file tells the sizes (one dot's not known), the second's is an older service's. */
function pane(o: { waits?: (day: string) => boolean; live?: LiveOrders | null; days?: PositionsDots[] } = {}) {
  const days = o.days ?? [dots([[60, 100, 0], [120, 200, 3], [180, 300, 3], [240, 400, -1], [300, 500, null]]), dots([[60, 600, 0], [120, 700, 3]], 1, DAY + DAY_MS)];
  const files = { version: 1, days: () => days.map(d => ({ totals: { day: d.day, blocks: [] }, dots: d })), today: null, listen: () => () => {}, want: () => {} };
  const followed = { version: 1, of: () => null, waits: o.waits ?? (() => false), want: () => {}, listen: () => () => {}, held: null };
  const env = { tiers: () => true, service: () => true, phone: () => false, ent: () => 10, coin: () => 'BTC', replay: () => false, price: () => 110 };
  const positions = new Positions(env as unknown as PositionsEnv, new PositionsPrefs({ getItem: () => null, setItem: () => {} } as unknown as Storage), files as unknown as PositionsSource, followed as unknown as LivesSource, o.live ?? null);
  Object.defineProperty(positions, 'drawn', { get: () => true });
  positions.prefs.set({ group: 'profitable', minUsd: 0 });
  const painted: Record<string, unknown>[] = [], said: string[] = [], ctx = { font: '', measureText: (s: string) => { said.push(s); return { width: s.length * 5 }; }, save: () => {}, restore: () => {} } as unknown as CanvasRenderingContext2D;
  positions.layer.prepare = () => {}; positions.layer.paint = (_ctx, args) => { painted.push(args as never); };
  let room = 4_000;
  const view = (t0: number, t1: number) => ({ t0, t1, p0: 50, p1: 150 });
  const draw = (t0 = DAY, t1 = DAY + DAY_MS): { group: unknown; active: unknown; said: string } => { said.length = 0; positions.paintOnMap(ctx, view(t0, t1), 800, 400, 1); positions.legend(ctx, room++); return { ...(painted.at(-1) as { group: unknown; active: unknown }), said: said.join(' ') }; };
  const say = (pick: LiveFlowPick | null, bar?: { from: number; to: number }): boolean => positions.circles.say(bar ? null : pick && { pick }, bar && pick ? { pick, bar, held: true, own: bar } : null, positions);
  return { positions, draw, say, view };
}

test('a row of Account size pointed at lights every circle of its group, over everyone\'s dimmed, and lets go with the pointer', () => {
  setTimeZone('utc');
  const { positions, draw, say, view } = pane();
  assert.deepEqual([draw().group, draw().active], ['profitable', null], 'at rest');
  // Each group's circles are the file's own, counted apart; with those in none and those not known they are all of them.
  const file = [[0, 100], [3, 200], [3, 300], [-1, 400], [NOT_TOLD, 500]]; let sum = 0;
  for (const [i, group] of SIZE_GROUPS.entries()) {
    say(pickOf(i)); const { group: ground, active } = draw(), set = positions.drawnSets()[0]!, lit = Array.from({ length: set.n }, (_, k) => k).filter(k => dotShown(set, k, positions.circles.group!)).map(k => set.usd[k]!);
    const own = file.filter(([size]) => size === i).map(([, usd]) => usd);
    assert.deepEqual([positions.circles.group, lit], [group, own]); sum += lit.length;
    // One with no circle in view leaves the map as at rest: never a chart dimmed with nothing lit on it.
    assert.deepEqual([ground, active], own.length ? ['all', { from: -Infinity, to: Infinity, group, over: true }] : ['profitable', null], group);
  }
  assert.equal(sum + file.filter(([size]) => size! < 0).length, positions.drawnSets()[0]!.n);
  // The pointer finds one of the group's lit, and another dimmed behind it.
  say(pickOf(3)); draw();
  const at = (minute: number): boolean | null => positions.dotAt(minute / 1440 * 800, 200, view(DAY, DAY + DAY_MS), 800, 400, false)?.lit ?? null;
  assert.deepEqual([at(120), at(180), at(60), at(700)], [true, true, false, null]);
  say(null); assert.equal(positions.circles.group, null); assert.deepEqual([draw().group, draw().active, at(120)], ['profitable', null, false], 'as before');
});

test('a bar of it clicked narrows to that bar\'s own, and one without any leaves the group lit', () => {
  const { positions, draw, say } = pane(), bar = (h: number) => ({ from: DAY + h * HOUR, to: DAY + (h + 1) * HOUR });
  say(pickOf(3)); assert.notEqual(draw().active, null);
  say(pickOf(3), bar(2)); assert.equal(draw().active, null, 'the rest of the group dimmed with the map');
  say(pickOf(3), bar(7)); assert.deepEqual(draw().active, { from: -Infinity, to: Infinity, group: 'size:3', over: true });
  say(pickOf(0), bar(2)); assert.notEqual(draw().active, null, 'another group\'s circle is not its own');
  assert.equal(positions.circles.group, 'size:0');
});

test('the legend and the pane say what is not told: days whose files have no sizes, circles without one, and none at all', () => {
  setTimeZone('utc');
  const { positions, draw, say } = pane();
  say(pickOf(3)); const first = draw().said;
  assert.match(first, new RegExp(groupLabel('size:3').replace(/[$+]/g, '\\$&'))); assert.match(first, /1 circle in view has no account size on record\./); assert.doesNotMatch(first, /No account sizes/);
  assert.deepEqual(positions.unreadDays('size:3', DAY, DAY + 2 * DAY_MS), [DAY + DAY_MS]); assert.deepEqual(positions.unreadDays('size:3', DAY, DAY + DAY_MS), []);
  assert.match(draw(DAY, DAY + 2 * DAY_MS).said, /No account sizes on record for Jan 6\. 1 circle in view has no account size on record\./, 'the day without them is named, its circles not counted one by one');
  // The second day alone: no group by account size lights anything there, and the others do as ever.
  draw(DAY + DAY_MS, DAY + 2 * DAY_MS); assert.equal(positions.sized, false);
  say(pickOf(3)); assert.equal(positions.circles.group, null); assert.deepEqual([draw(DAY + DAY_MS, DAY + 2 * DAY_MS).group, draw(DAY + DAY_MS, DAY + 2 * DAY_MS).active], ['profitable', null], 'the map stays as it is');
  say({ kind: 'preset', group: 'losing' }); assert.equal(positions.circles.group, 'losing');
  // While a day's file is on its way nothing is said to be missing; nor before any day is here.
  const waiting = pane({ waits: () => true }); waiting.draw(DAY + DAY_MS, DAY + 2 * DAY_MS);
  assert.deepEqual([waiting.positions.sized, waiting.positions.unreadDays('size:3', DAY, DAY + 2 * DAY_MS)], [true, []]); assert.equal(pane({ days: [] }).positions.sized, true);
  assert.equal(unreadWords([DAY], 'size'), 'No account sizes on record for Jan 5.'); assert.equal(unreadWords([], 'size'), '');
  assert.equal(barSentence({ checks: { first: DAY, last: DAY }, n: 0, shown: 0, unread: DAY, split: 'size' }), 'No account sizes on record for Jan 5.');
  const name = groupLabel('size:3'), size = `${name}: by the size of the trader's account on Hyperliquid when the position was first seen.`;
  assert.equal(legendSentence('size:3'), size); assert.equal(legendSentence('size:3', false, true), `${size} Faint: closed since. Point at a circle to follow its position.`);
  assert.equal(legendSentence('size:3', true), 'These are positions still open, not the market orders in the pane.');
  for (const followed of [false, true]) assert.ok(legendTitle('size:3', followed).startsWith(name));
});

test('Market orders draws no strip along the chart\'s foot any more; the Groups pop-up keeps its own', () => {
  const pane = source('src/app/panes/positions-pane.ts'), positions = source('src/app/positions/positions.ts'), panel = source('src/app/positions/groups-panel.ts');
  assert.doesNotMatch(pane, /Strip\(|GroupStrip|QUARTER_MS/); assert.equal(positions.split('paintGroupStrip(').length, 2); assert.match(positions, /if \(this\.#strip\) paintGroupStrip\(ctx, this\.#strip,/);
  assert.match(panel, /stripBarsOf\(/); assert.match(panel, /\.setStrip\(/);
});
