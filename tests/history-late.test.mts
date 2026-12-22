import test from 'node:test';
import assert from 'node:assert/strict';
import { BookConnector, type TradeEvent } from '../src/shared/connector.ts';
import { Engine, type EngineStores, type OiReading } from '../src/shared/engine.ts';
import type { BrowserVenue } from '../src/shared/venues.ts';
import type { FootprintMinuteRow } from '../src/shared/footprint.ts';
import type { FlowMinuteRow } from '../src/shared/flow.ts';
import type { Print } from '../src/shared/prints.ts';
import type { Liquidation } from '../src/shared/liquidations.ts';
import type { AbsorptionGroup, AbsorptionMinute } from '../src/shared/absorption.ts';
import type { CoverageRow } from '../src/shared/coverage.ts';
import { openRecordings, type Recordings } from '../src/app/browser/idb.ts';
import { clipStretch } from '../src/shared/history-hour.ts';
import { heldOf, hoursToRead, importHistory, within, type HistoryColumn, type HistoryLatest, type HistoryRows, type ImportFound } from '../src/app/browser/history-import.ts';
import { printsFile } from './fixtures/hour-file.mts';

/**
 * Hours of the recorded history that come in after the page opened (browser/history-import.ts `ImportDone.rest`): the running engine takes
 * them (`Engine.lateColumns`, `lateRows`) and ends where an engine given every hour before it started ends, in everything the panes ask for.
 * Until 2026-12-16 an hour that had not come within five seconds stayed missing until the page was opened again.
 */

const MIN = 60_000, HOUR = 3_600_000;
const NAMES = ['binance', 'bybit'], IDS = NAMES.map(n => `${n}:BTCUSDT`);

/** A connector with no socket: the test says what it trades and quotes. */
class Fake extends BookConnector {
  readonly name: string; readonly symbol = 'BTCUSDT'; readonly quote = 'USDT'; readonly marketType = 'perpetual' as const;
  constructor(readonly id: string) { super(); this.name = id; }
  override start(): void { this.state = 'connecting'; }
  override stop(): void { this.state = 'stopped'; }
  protected url() { return 'ws://127.0.0.1:1'; }
  protected open() {}
  onMessage() {}
  book(mid: number, size: number) { this.replace(this.bids, [[mid - 10, size], [mid - 110, size * 2]]); this.replace(this.asks, [[mid + 10, size], [mid + 110, size * 3]]); this.touch(); }
  trade(t: Omit<TradeEvent, 'instrumentId' | 'notionalUsd'>) { this.onTrade({ instrumentId: this.instrumentId, ...t, notionalUsd: t.price * t.amount }); }
  oi(t: number, base: number) { this.onOi({ instrumentId: this.instrumentId, t, base }); }
  liquidated(t: number, price: number, amount: number) { this.onLiquidation({ instrumentId: this.instrumentId, t, side: t % 2 ? 'long' : 'short', price, amount, notionalUsd: price * amount, kind: 'fill' }); }
}

/** What an engine writes, kept as it writes it. */
function collected() {
  const columns: HistoryColumn[] = [], flow = new Map<string, FlowMinuteRow>(), footprint = new Map<string, FootprintMinuteRow>(), prints: Print[] = [], liquidations: Liquidation[] = [], oi = new Map<string, OiReading>();
  const coverage = new Map<string, CoverageRow>(), groups: AbsorptionGroup[] = [], minutes: AbsorptionMinute[] = [];
  const stores: EngineStores = {
    columns: { load: () => [], save: (inst, column, step) => { columns.push({ inst, step, column: structuredClone(column) }); }, prune() {} },
    flow: { load: () => [], save: rows => { for (const r of rows) flow.set(`${r.inst}|${r.t}`, structuredClone(r)); }, close() {} },
    footprint: { load: () => [], save: rows => { for (const r of rows) footprint.set(`${r.inst}|${r.t}`, structuredClone(r)); }, close() {} },
    prints: { load: () => [], save: rows => { prints.push(...rows.map(r => ({ ...r }))); }, close() {} },
    liquidations: { load: () => [], save: rows => { liquidations.push(...rows.map(r => ({ ...r }))); }, close() {} },
    oi: { load: () => [], save: rows => { for (const r of rows) oi.set(`${r.venue}|${r.t}`, { ...r }); }, close() {} },
    coverage: { load: () => [], save: rows => { for (const r of rows) coverage.set(`${r.inst}|${r.metric}|${r.from}`, structuredClone(r)); }, close() {} },
    absorption: { load: () => ({ groups: [], minutes: [] }), save: (g, m) => { groups.push(...structuredClone(g)); minutes.push(...m.map(x => ({ ...x }))); }, query: () => [], minutes: () => [], eachHour: async () => {}, close() {} },
  };
  return { stores, columns, rows: () => ({ flow: [...flow.values()], footprint: [...footprint.values()], prints, liquidations, oi: [...oi.values()], coverage: [...coverage.values()], absorption: groups, absorptionMinutes: minutes }) };
}

function open(clock: { now: number }, options: { stores?: EngineStores; deferred?: boolean; gridSteps?: ReadonlyMap<string, number> }) {
  const made = new Map<string, Fake>();
  const venues: BrowserVenue[] = NAMES.map(id => ({ id, name: id, kind: 'perp', recommended: true, listed: true, probe: { url: `https://${id}.example/ping` }, make: () => { const book = new Fake(id); made.set(id, book); return { book, feeds: [] }; } }));
  const engine = new Engine({ venues, now: () => clock.now, ping: async () => true, get: async () => { throw new Error('offline'); }, ...(options.stores ?? {}), deferred: options.deferred ?? false, ...(options.gridSteps ? { gridSteps: options.gridSteps } : {}) });
  engine.select(NAMES);
  for (const venue of made.values()) venue.state = 'live';
  return { engine, venues: [...made.values()] };
}
type Page = ReturnType<typeof open>;

const midAt = (k: number): number => 60_000 + 40 * Math.round(5 * Math.sin(k / 400));
/** Both venues' trades of the second that ends at `t`, those before `from` left out. */
function traded({ venues }: Page, t: number, from = -Infinity): void {
  const k = Math.round(t / 1_000), mid = midAt(k);
  venues.forEach((venue, v) => {
    if ((k + v) % 2 === 0 && t - 700 >= from) venue.trade({ tradeId: `${venue.id}-${k}`, side: k % 3 ? 'buy' : 'sell', price: mid + 20 * (k % 7), amount: (k % 97 === 0 ? 2 : 0.01) * (1 + v), t: t - 700 });
    // A burst of fills at one price within ten milliseconds: an absorption group.
    if (k % 17 === v) for (let i = 0; i < 4; i++) if (t - 500 + i * 2 >= from) venue.trade({ tradeId: `${venue.id}-${k}b${i}`, side: v ? 'sell' : 'buy', price: mid + 20, amount: 0.2 + (k % 5) / 10, t: t - 500 + i * 2 });
  });
}
/** What both venues do in the second that ends at `t`: the same for every engine told of it. */
function second(page: Page, t: number): void {
  const k = Math.round(t / 1_000), mid = midAt(k), { engine, venues } = page;
  traded(page, t);
  venues.forEach((venue, v) => {
    if (k % 5 === 0) venue.book(mid + v * 4, 1 + (k % 50) / 10 + v);
    if (k % 31 === v) venue.liquidated(t - 300, mid, 0.05 + v);
    if (k % 20 === 0) venue.oi(t - 200, 80_000 + (k % 600) + 1_000 * v);
  });
  engine.step(t);
}

const withoutLists = (stats: NonNullable<FootprintMinuteRow['stats']>): NonNullable<FootprintMinuteRow['stats']> => { const { big: _big, ...rest } = stats; return rest; };

const START = Date.UTC(2026, 11, 16, 10), VISIT = START + 3 * HOUR + 20 * MIN + 30_000;
/** The books' price step, as the service names it in its latest.json: what a page picks by the price, too. */
const STEP = 10, grid = (step: number): ReadonlyMap<string, number> => new Map(IDS.map(id => [id, step]));
/** Three and a half hours recorded by the service on `step`, an hour at a time as its files hold them, oldest first. */
const recordedOn = (step: number) => {
  const clock = { now: START }, kept = collected(), recorder = open(clock, { stores: kept.stores, gridSteps: grid(step) });
  for (let t = START + 1_000; t <= VISIT + 10 * MIN; t += 1_000) { clock.now = t; second(recorder, t); }
  recorder.engine.stop();
  const rows = kept.rows(), hours: { hour: number; columns: HistoryColumn[]; rows: HistoryRows }[] = [];
  for (let hour = START; hour < VISIT; hour += HOUR) {
    const inside = (t: number): boolean => t >= hour && t < hour + HOUR;
    hours.push({ hour, columns: kept.columns.filter(c => inside(c.column.t)), rows: {
      // The second hour's footprint minutes came without their lists of large orders, as a service from before kept them: the trades beside them make them.
      hour, flow: rows.flow.filter(r => inside(r.t)), footprint: rows.footprint.filter(r => inside(r.t)).map(r => hour === START + HOUR && r.stats ? { ...r, stats: withoutLists(r.stats) } : r), prints: rows.prints.filter(r => inside(r.t)), liquidations: rows.liquidations.filter(r => inside(r.t)), oi: rows.oi.filter(r => inside(r.t)),
      // As the service writes them: every hour names the stretch by where the run began, hours before it too, and ends it at its own end.
      coverage: rows.coverage.flatMap(r => r.metric === 'trades' && r.from < hour + HOUR && r.to > hour ? [{ ...r, to: Math.min(r.to, hour + HOUR) }] : []),
      absorption: rows.absorption.filter(g => inside(g.t0)), absorptionMinutes: rows.absorptionMinutes.filter(m => inside(m.t)),
    } });
  }
  return hours;
};
const service = recordedOn(STEP);

// ---- The recordings over a stand-in for IndexedDB that keeps what is written ------------------------------------------------------------

const KEYS: Record<string, string[]> = { columns: ['inst', 't'], flow: ['inst', 't'], footprint: ['inst', 't'], prints: ['k'], liquidations: ['k'], oi: ['venue', 't'], coverage: ['inst', 'metric', 'from'], absorption: ['id', 'side', 'price', 't0'], absorptionMinutes: ['inst', 't'] };
class Range {
  constructor(readonly lower: unknown, readonly upper: unknown, readonly lowerOpen = false, readonly upperOpen = false) {}
  includes(key: unknown): boolean {
    const a = compare(key, this.lower), b = compare(key, this.upper);
    return (this.lower === undefined || (this.lowerOpen ? a > 0 : a >= 0)) && (this.upper === undefined || (this.upperOpen ? b < 0 : b <= 0));
  }
}
const compare = (a: unknown, b: unknown): number => {
  if (Array.isArray(a) && Array.isArray(b)) { for (let i = 0; i < Math.min(a.length, b.length); i++) { const c = compare(a[i], b[i]); if (c) return c; } return a.length - b.length; }
  return (a as number) < (b as number) ? -1 : (a as number) > (b as number) ? 1 : 0;
};
const keyRange = { bound: (a: unknown, b: unknown, lo = false, uo = false) => new Range(a, b, lo, uo), lowerBound: (a: unknown, o = false) => new Range(a, undefined, o), upperBound: (b: unknown, o = false) => new Range(undefined, b, false, o), only: (a: unknown) => new Range(a, a) };
type Row = Record<string, unknown>;
/** The stores by name, each row under the key the recordings give it. */
function database() {
  const stores = new Map<string, Map<string, Row>>(Object.keys(KEYS).map(name => [name, new Map<string, Row>()]));
  const request = <T,>(result: () => T) => {
    const r: { result?: T; error: null; onsuccess: (() => void) | null; onerror: (() => void) | null } = { error: null, onsuccess: null, onerror: null };
    setTimeout(() => { r.result = result(); r.onsuccess?.(); }, 0);
    return r;
  };
  const keyOf = (name: string, row: Row): string => JSON.stringify(KEYS[name]!.map(k => row[k]));
  const access = (name: string) => {
    const held = stores.get(name)!;
    const matching = (range: Range | undefined, key: (row: Row) => unknown): Row[] => [...held.values()].filter(row => range === undefined || range.includes(key(row)));
    const own = (row: Row): unknown => { const parts = KEYS[name]!.map(k => row[k]); return parts.length === 1 ? parts[0] : parts; };
    const cursor = (rows: () => Row[]) => {
      const r: { result?: unknown; onsuccess: (() => void) | null; onerror: null } = { onsuccess: null, onerror: null };
      let list: Row[] = [], i = 0;
      const give = (): void => { const row = list[i]; r.result = row ? { value: row, primaryKey: own(row), key: row.t, delete: () => { held.delete(keyOf(name, row)); return request(() => undefined); }, update: (next: Row) => { held.set(keyOf(name, next), structuredClone(next)); return request(() => undefined); }, continue: () => { i++; setTimeout(give, 0); } } : null; r.onsuccess?.(); };
      setTimeout(() => { list = rows(); give(); }, 0);
      return r;
    };
    return {
      put: (row: Row) => { held.set(keyOf(name, row), structuredClone(row)); return request(() => undefined); },
      get: (key: unknown) => request(() => { const row = held.get(JSON.stringify(Array.isArray(key) ? key : [key])); return row && structuredClone(row); }),
      delete: (key: unknown) => { if (key instanceof Range) for (const row of matching(key, own)) held.delete(keyOf(name, row)); else held.delete(JSON.stringify(Array.isArray(key) ? key : [key])); return request(() => undefined); },
      getAll: (range?: Range) => request(() => matching(range, own).map(row => structuredClone(row))),
      openCursor: (range?: Range) => cursor(() => matching(range, own)),
      index: (index: string) => ({
        getAll: (range?: Range) => request(() => matching(range, row => row[index === 't' || index === 'byTime' ? 't' : index] ?? row.t).sort((a, b) => (a.t as number) - (b.t as number)).map(row => structuredClone(row))),
        openCursor: (range?: Range) => cursor(() => matching(range, row => row.t)), openKeyCursor: (range?: Range) => cursor(() => matching(range, row => row.t)),
      }),
    };
  };
  const db = {
    objectStoreNames: { contains: () => true }, onversionchange: null, onclose: null, close() {},
    transaction: () => { const tx: { oncomplete: (() => void) | null; onerror: null; onabort: null; objectStore: typeof access; abort(): void; commit(): void } = { oncomplete: null, onerror: null, onabort: null, objectStore: access, abort() {}, commit() {} }; setTimeout(() => setTimeout(() => setTimeout(() => setTimeout(() => tx.oncomplete?.(), 0), 0), 0), 0); return tx; },
  };
  return { indexedDB: { open: () => request(() => db) }, stores };
}

// ---- One visit ----------------------------------------------------------------------------------------------------------------------------

type HourFile = (typeof service)[number];
const same = async (): Promise<void> => {};
/** Rows without the key the recordings keep them under, which those read back at the opening still carry. */
const unkeyed = <T extends object>(rows: readonly T[]): T[] => rows.map(row => { const { k: _k, ...rest } = row as T & { k?: string }; return rest as T; });
/** The absorption groups, the largest first as answered, those of one size (and their order is not said) by time. */
async function absorbed(engine: Engine, from: number, to: number) {
  const answer = await engine.absorptionHistory(IDS, [0, 0], from, to, 1_000_000, from), key = (g: AbsorptionGroup): string => `${g.t0}|${g.id}|${g.side}`;
  return { ...answer, groups: [...answer.groups].sort((a, b) => key(a) < key(b) ? -1 : 1) };
}
/** What every pane asks of the engine over the day, as plain values. */
async function answers(engine: Engine, now: number): Promise<Record<string, unknown>> {
  const from = START, to = Math.floor(now / MIN) * MIN, list = (a: ArrayLike<number>): number[] => Array.from(a);
  const columns = (step: number) => engine.columns(IDS, from, to, step).instruments.map(s => [s.id, s.step, list(s.times), list(s.counts), list(s.bins), list(s.bid), list(s.ask), s.lt ? list(s.lt) : null]);
  return {
    minutes: columns(MIN), pairs: columns(2 * MIN), quarters: columns(15 * MIN),
    footprint: IDS.map(id => engine.footprint(id, 15 * MIN, from, to, 0, [50_000])), both: engine.footprint(IDS.join(','), HOUR, from, to, 100, [], undefined, true), sums: engine.footprint(IDS.join(','), HOUR, from, to, 100, [], undefined, false, true),
    flow: engine.flow(IDS, from, to).instruments.map(s => [s.id, s.t0, list(s.buy), list(s.sell)]),
    prints: unkeyed(engine.prints(from, to)), largest: unkeyed(engine.prints(from, to, 60_000)), printSums: engine.printSums(IDS, from, to, 100_000, MIN)?.rows, liquidations: unkeyed(engine.liquidations(from, to)),
    oi: await Promise.all(IDS.map(id => engine.oi(id, MIN, from, to))),
    trades: engine.coverage(IDS, 'trades', from, to).instruments, depth: engine.coverage(IDS, 'depth', from, to).instruments,
    absorption: await absorbed(engine, from, to),
    areas: engine.valueAreas(IDS, [{ from: START, to: START + HOUR }, { from: START + HOUR, to: START + 3 * HOUR }], 20, 0.7).windows,
    profile: engine.profile(IDS, from, to, 40).instruments, sizes: engine.sizes(IDS, [60, 240], []).windows,
    since: engine.bootstrap().recorded,
  };
}

/**
 * A visit at `at` whose import brings `before` (hours, oldest first) before the engine is given its recordings and the rest after, an
 * hour every few seconds, the newest first; the venues go on meanwhile, and the panes ask before each, so what the recorders keep for the next
 * question is there to go stale. `db`: what this browser holds already; `steps`: the service's price steps, where they were known as the page opened;
 * `pause`: the seconds before each late hour.
 */
async function visit(before: readonly HourFile[], after: readonly HourFile[], options: { db?: ReturnType<typeof database>; at?: number; steps?: ReadonlyMap<string, number> | undefined; pause?: number } = {}) {
  const { db = database(), at = VISIT, pause = 4 } = options, steps = 'steps' in options ? options.steps : grid(STEP);
  const realNow = Date.now, globals = globalThis as { indexedDB?: unknown; IDBKeyRange?: unknown }, realDb = globals.indexedDB, realRange = globals.IDBKeyRange, info = console.info;
  const clock = { now: at };
  Object.assign(globalThis, { indexedDB: db.indexedDB, IDBKeyRange: keyRange }); console.info = () => {}; Date.now = () => clock.now;
  try {
    const page = open(clock, { deferred: true }), minute = Math.floor(at / MIN) * MIN;
    const tick = (): void => { clock.now += 1_000; second(page, clock.now); };
    page.engine.step(at);
    const kept = await openRecordings('test', START - HOUR, () => true);
    // The venues send their last trades again as they connect, the first of them the end of an order: the recorded history holds them,
    // whenever its hour comes in.
    const burst = Math.floor((minute / 1_000 - 20) / 17) * 17_000;
    for (let t = burst; t <= minute; t += 1_000) traded(page, t, burst - 497);
    for (let i = 0; i < 3; i++) tick();
    // The import takes the minutes that have ended as it begins, a moment after the engine did.
    const cut = Math.floor(clock.now / MIN) * MIN;
    const columns = (file: HourFile): HistoryColumn[] => file.columns.filter(c => c.column.t < cut);
    // Each visit reads the files anew (the recorders keep the rows they are given, and fill them in).
    const read = (files: readonly HourFile[]): HourFile[] => structuredClone([...files]).reverse();
    for (const file of read(before)) { kept.importColumns(columns(file)); kept.importRows(within(file.rows, START - HOUR, cut)); }
    page.engine.attach(kept, steps, after.length > 0);
    for (const file of read(after)) {
      for (let i = 0; i < pause; i++) tick();
      await answers(page.engine, clock.now);
      for (const { inst, step, column } of page.engine.lateColumns(columns(file))) kept.columns.save(inst, column, step);
      await page.engine.lateRows(kept.lateRows(within(file.rows, START - HOUR, cut), page.engine.holds), same);
    }
    // Both kinds of visit are looked at on the same second.
    while (clock.now < at + 90_000 + 4_000 * pause) tick();
    const said = await answers(page.engine, clock.now);
    page.engine.stop(); await kept.flush(); await kept.flush();
    return { said, db };
  } finally { Object.assign(globalThis, { indexedDB: realDb, IDBKeyRange: realRange }); console.info = info; Date.now = realNow; }
}
/** Where two answers first differ (the answers of a day are too long to print), or null. */
function difference(a: unknown, b: unknown, at = ''): string | null {
  if (Object.is(a, b)) return null;
  if (typeof a === 'object' && typeof b === 'object' && a !== null && b !== null) {
    const left = a as Row, right = b as Row;
    for (const key of new Set([...Object.keys(left), ...Object.keys(right)])) { const found = difference(left[key], right[key], `${at}.${key}`); if (found) return found; }
    return null;
  }
  return `${at}: ${JSON.stringify(a)?.slice(0, 200)} against ${JSON.stringify(b)?.slice(0, 200)}`;
}
const stored = (stores: Map<string, Map<string, Row>>, name: string): Row[] => [...stores.get(name)!.entries()].sort((a, b) => a[0] < b[0] ? -1 : 1).map(([, row]) => row);

test('hours that come in after the page opened end up where they would be had they come before it: every pane\'s answers, and the recordings kept', async () => {
  assert.equal(service.length, 4);
  for (const hour of service) assert.ok(hour.columns.length > 30 && hour.rows.footprint.length > 30 && hour.rows.prints.length > 0 && hour.rows.absorption.length > 0 && hour.rows.liquidations.length > 0 && hour.rows.oi.length > 0 && hour.rows.coverage.length > 0, 'the service recorded every kind');
  const whole = await visit(service, []);
  assert.deepEqual(Object.values(whole.said.since as Record<string, { first: number }>).map(r => r.first), [START, START]);
  const kept = new Map(Object.keys(KEYS).map(name => [name, structuredClone(stored(whole.db.stores, name))]));
  const back = await visit([], [], { db: whole.db });
  for (const [name, before, after] of [['two hours late', service.slice(2), service.slice(0, 2)], ['a hole in the middle', [service[0]!, service[3]!], service.slice(1, 3)], ['every hour late', [], service]] as const) {
    const late = await visit(before, after);
    for (const key of Object.keys(whole.said)) assert.equal(difference(late.said[key], whole.said[key]), null, `${name}: ${key}`);
    for (const store of Object.keys(KEYS)) if (store !== 'coverage') assert.equal(difference(stored(late.db.stores, store), kept.get(store)), null, `${name}: the ${store} kept`);
    // The stretches may be cut at other hours: what the next visit answers from them is the same.
    const next = await visit([], [], { db: late.db });
    for (const key of Object.keys(back.said)) assert.equal(difference(next.said[key], back.said[key]), null, `${name}, the next visit: ${key}`);
  }
});

/**
 * The service's files as it would have written them had it seen a little otherwise than the page from `from` on (it does: its fills reach it
 * over other connections): every order a millisecond later, twice the volume, and an open-interest reading taken earlier in its minute.
 */
const otherwise = (files: readonly HourFile[], from: number): HourFile[] => structuredClone([...files]).map(({ hour, columns, rows }) => ({ hour, columns, rows: {
  ...rows, prints: rows.prints.map(p => p.t >= from ? { ...p, t: p.t + 1 } : p),
  footprint: rows.footprint.map(r => r.t + MIN > from ? { ...r, bins: r.bins.map(([bin, buy, sell, ...counts]) => [bin, 2 * buy, 2 * sell, ...counts] as typeof r.bins[number]) } : r),
  oi: rows.oi.map(r => r.t + MIN > from ? { ...r, base: r.base + 5_000, at: r.t + 1_000 } : r),
} }));
const agree = (late: Awaited<ReturnType<typeof visit>>, early: Awaited<ReturnType<typeof visit>>, name: string): void => {
  for (const key of Object.keys(early.said)) assert.equal(difference(late.said[key], early.said[key]), null, `${name}: ${key}`);
};

test('a page opened two seconds before a minute ends records the end of a minute the service has whole: its file, late, counts nothing twice', async () => {
  // A minute whose last second holds a large order (`traded`).
  let end = START + 3 * HOUR + 20 * MIN;
  while ((end / 1_000) % 17 > 1) end -= MIN;
  const at = end - 2_000;
  agree(await visit([], service, { at }), await visit(service, [], { at }), 'the seam');
  // Where the two saw it otherwise the page's own seconds stay its own: no order of them twice, and the minute's open interest its last reading.
  const other = otherwise(service, at), late = await visit([], other, { at }), early = await visit(other, [], { at });
  const seam = (said: Record<string, unknown>): number => (said.prints as Print[]).filter(p => p.t >= at && p.t < end).length;
  assert.ok(seam(early.said) > 0); assert.equal(seam(late.said), seam(early.said));
  assert.equal(difference(late.said.oi, early.said.oi), null);
});

test('a page closed while its hours were still coming in reads the rest at the next visit, whenever they come, and ends as if they had come first', async () => {
  const first = async () => (await visit([service[3]!], [service[1]!])).db, at = VISIT + 8 * MIN, files = otherwise(service, VISIT + 30_000);
  for (const [name, before, after] of [['all of the rest late', [], files], ['the open hour in time', [files[3]!], files.slice(0, 3)]] as const) {
    agree(await visit(before, after, { db: await first(), at }), await visit(files, [], { db: await first(), at }), name);
  }
});

/** The hours of `files` a page reads at `at` over what `db` holds already, chosen as it chooses them (`hoursToRead`). */
async function wanted(db: ReturnType<typeof database>, files: readonly HourFile[], at: number): Promise<HourFile[]> {
  const globals = globalThis as { indexedDB?: unknown; IDBKeyRange?: unknown }, realDb = globals.indexedDB, realRange = globals.IDBKeyRange, info = console.info;
  Object.assign(globalThis, { indexedDB: db.indexedDB, IDBKeyRange: keyRange }); console.info = () => {};
  try {
    const kept = await openRecordings('test', START - HOUR, () => false), hours = files.map(f => f.hour);
    const latest: HistoryLatest = { v: 1, coin: 'BTC', first: hours[0]!, last: hours[hours.length - 2]!, open: hours[hours.length - 1]!, steps: Object.fromEntries(IDS.map(id => [id, STEP])), trades: IDS };
    const hoursRead = new Set(hoursToRead(latest, heldOf(kept.columns.load(START - HOUR), kept.heldCoverage(), kept.importedHours(), kept.staleHours()), START - HOUR, at));
    return files.filter(f => hoursRead.has(f.hour));
  } finally { Object.assign(globalThis, { indexedDB: realDb, IDBKeyRange: realRange }); console.info = info; }
}
/** The seconds of each minute of the day whose trades count as recorded, market by market. */
const secondsOf = (said: Record<string, unknown>): number[][] => (said.trades as { seconds: number[] }[]).map(i => i.seconds);

test('a page opened again reads the hours before those it holds, and counts them recorded: no hole where the two meet', async () => {
  // Closed when only its newest hours had been stored (a day takes the browser minutes to write), and opened again eight minutes later.
  const at = VISIT + 8 * MIN, newest = async () => (await visit(service.slice(2), [])).db, whole = await visit(service, [], { at });
  const missing = await wanted(await newest(), service, at);
  assert.deepEqual(missing.map(f => f.hour), [START, START + HOUR, START + 3 * HOUR], 'the third hour is held, and not read again');
  const full = secondsOf(whole.said).map(list => list.slice(1, 3 * 60));
  assert.ok(full.every(list => list.every(s => s === 60)), 'a first visit counts every minute of the three hours');
  for (const [name, before, after] of [['in time', missing, []], ['late', [], missing]] as const) {
    const again = await visit(before, after, { db: await newest(), at });
    assert.deepEqual(secondsOf(again.said).map(list => list.slice(1, 3 * 60)), full, name);
    // Kept as well: the visit after it has nothing of those hours left to read.
    assert.deepEqual((await wanted(again.db, service, at + 2 * MIN)).map(f => f.hour), [], `${name}: nothing is read a third time`);
    assert.deepEqual(secondsOf((await visit([], [], { db: again.db, at: at + 2 * MIN })).said).map(list => list.slice(1, 3 * 60)), full, `${name}, the visit after`);
  }
});

test('joining the hours before those held claims nothing nobody recorded: a gap in a held hour stays one, and so does what a phone\'s share left out', async () => {
  // The service lost the first market's trades for two minutes of the third hour, which the page holds from its first visit.
  const gap = START + 2 * HOUR + 30 * MIN, at = VISIT + 8 * MIN;
  const files = structuredClone([...service]).map(f => ({ ...f, rows: { ...f.rows, coverage: f.rows.coverage.flatMap(r => r.inst !== IDS[0] ? [r] : [clipStretch(r, -Infinity, gap), clipStretch(r, gap + 2 * MIN, Infinity)].filter(x => x !== null)) } }));
  const db = (await visit(files.slice(2), [])).db, missing = await wanted(db, files, at);
  assert.deepEqual(missing.map(f => f.hour), [START, START + HOUR, START + 3 * HOUR]);
  const [first, second] = secondsOf((await visit(missing, [], { db, at })).said).map(list => list.slice(1, 3 * 60).flatMap((s, i) => s === 60 ? [] : [i + 1]));
  assert.deepEqual([first, second], [[150, 151], []]);
  // A phone whose share ran out twenty minutes before the end of the second hour: the newer hours' stretches reach back over the rest of it.
  const cut = START + HOUR + 40 * MIN, short = structuredClone([...service]).map(f => f.hour > START + HOUR ? f : { ...f, rows: { ...f.rows,
    footprint: f.rows.footprint.filter(r => r.t >= cut), prints: f.rows.prints.filter(p => p.t >= cut), coverage: f.rows.coverage.flatMap(r => clipStretch(r, cut, Infinity) ?? []) } });
  for (const list of secondsOf((await visit(short, [], { at })).said)) assert.deepEqual([list.slice(0, 100).some(s => s > 0), list.slice(100, 3 * 60).every(s => s === 60)], [false, true]);
});

test('the service\'s price steps come late with its hours: the page\'s minutes since it opened go onto its step, and no hour is turned away', async () => {
  const coarse = recordedOn(20), pause = 130;
  const early = await visit(coarse, [], { steps: grid(20), pause }), late = await visit([], coarse, { steps: undefined, pause });
  const steps = (said: Record<string, unknown>): unknown[] => (said.minutes as unknown[][]).map(book => book[1]);
  assert.deepEqual([steps(late.said), steps(early.said)], [[20, 20], [20, 20]]);
  // The tracker of the page's own first minutes was measured on the step it had then.
  for (const key of ['minutes', 'pairs', 'quarters']) for (const { said } of [late, early]) said[key] = (said[key] as unknown[][]).map(book => book.slice(0, -1));
  agree(late, early, 'a coarser step');
  // The other way round, the page keeps its own and what comes in is put on it.
  const fine = await visit([], service, { steps: grid(20) });
  assert.deepEqual(steps(fine.said), [20, 20]);
  for (const [, , times] of fine.said.minutes as [string, number, number[]][]) assert.equal(times.filter(t => t < VISIT - 30_000).length, 200, 'every minute of it');
});

// ---- What the import reads on behind the page ---------------------------------------------------------------------------------------------

const OPEN = Date.UTC(2026, 11, 16, 12), DAY = [4, 3, 2, 1, 0].map(k => OPEN - k * HOUR), NOW = OPEN + 30 * MIN;
const no = (status: number) => ({ ok: false, status, json: async () => null as unknown, arrayBuffer: async () => new ArrayBuffer(0) });
/** The service over a slow line: each of `hours` (the last one open) an hour file of ten trades a minute that takes `ms`, or comes when a promise does; `refuse` says which answer an hour gets instead. */
function slowService(ms: (hour: number) => number | Promise<void>, refuse: (hour: number, asked: number) => number | null = () => null, hours: readonly number[] = DAY) {
  const asked: number[] = [], low: boolean[] = [], beside: number[] = [];
  let inFlight = 0, most = 0, manifest = (): number => 200;
  const latest: HistoryLatest = { v: 1, coin: 'BTC', first: hours[0]!, last: hours[hours.length - 2]!, open: OPEN, steps: { 'binance:BTCUSDT': 10 }, trades: ['binance:BTCUSDT'] };
  const fetcher = async (url: string, init: { signal: AbortSignal; priority?: 'low' }) => {
    if (url.endsWith('/latest.json')) { const status = manifest(); return status === 200 ? { ok: true, status, json: async () => latest as unknown, arrayBuffer: async () => new ArrayBuffer(0) } : no(status); }
    const hour = Number(url.slice(url.lastIndexOf('/') + 1, -4));
    asked.push(hour); low.push(init.priority === 'low'); beside.push(++inFlight); most = Math.max(most, inFlight);
    const takes = ms(hour);
    await (typeof takes === 'number' ? new Promise(resolve => setTimeout(resolve, takes)) : takes);
    inFlight--;
    const status = refuse(hour, asked.filter(h => h === hour).length);
    return status ? no(status) : { ok: true, status: 200, headers: { get: (n: string) => n === 'cache-control' ? hour === OPEN ? 'max-age=30' : 'immutable' : null }, json: async () => null as unknown, arrayBuffer: async () => printsFile(hour, 600, 6_000) };
  };
  return { fetcher, asked, low, beside, most: () => most, manifest: (fn: () => number) => { manifest = fn; } };
}
/** A promise that comes when it is let: files held back until the page has opened, however late a busy computer runs its clocks. */
function gate() { let open!: () => void; const shut = new Promise<void>(resolve => { open = resolve; }); return { shut, open }; }
/** An import over it: what had come when the page opened (`onOpen`), what came after, and which hours it said so of. */
async function imported(service: ReturnType<typeof slowService>, options: Partial<Parameters<typeof importHistory>[0]> = {}, onOpen = (): void => {}) {
  const taken: { hour: number; late: boolean; prints: number; cover: number[] }[] = [], landed: [number, boolean][] = [], found: ImportFound[] = [];
  let opened = false;
  const started = performance.now();
  const done = await importHistory({
    url: 'https://h.test/v1/btc', held: heldOf([]), add: c => c.length, since: DAY[0]!, now: NOW, budgetMs: 5_000, retryMs: [20, 60, 120], fetcher: service.fetcher,
    addRows: rows => { taken.push({ hour: rows.hour!, late: opened, prints: rows.prints.length, cover: rows.coverage.map(r => r.from) }); return rows.prints.length; },
    landed: (hour, sealed) => landed.push([hour, sealed]), foundLate: f => found.push(f), ...options,
  });
  opened = true;
  const waited = performance.now() - started, before = taken.map(t => t.hour);
  onOpen();
  return { done, waited, before, taken, landed, found, end: await done.rest };
}

test('a slow line: the page opens at the budget on the hours that are in, and every other hour is read behind it', async () => {
  // The two busiest hours are the largest files: until 2026-12-16 they were the ones cut off, and stayed missing.
  const line = gate(), service = slowService(hour => hour === DAY[1] || hour === DAY[2] ? line.shut : 1);
  const { done, waited, before, taken, landed, end } = await imported(service, { budgetMs: 1_000 }, line.open);
  assert.ok(waited >= 990, `the page opened at the budget (${Math.round(waited)} ms), while the line still held two files`);
  assert.deepEqual([...before].sort((a, b) => a - b), [DAY[0], DAY[3], DAY[4]]);
  assert.deepEqual([done.hours, done.waiting, done.failed, done.error], [3, 2, 0, undefined]);
  assert.deepEqual([...done.read].sort((a, b) => a - b), [DAY[0], DAY[3]], 'the sealed hours that are in need not be read again');
  assert.deepEqual(taken.map(t => t.hour).sort((a, b) => a - b), DAY, 'every hour of the day in the end, each once');
  assert.deepEqual(taken.filter(t => t.late).map(t => t.hour).sort((a, b) => a - b), [DAY[1], DAY[2]]);
  assert.deepEqual([...landed].sort((a, b) => a[0] - b[0]), [[DAY[1], true], [DAY[2], true]], 'and said so, hour by hour');
  assert.deepEqual([end!.hours, end!.failed], [5, 0]);
});

test('a line so slow that nothing is in by the budget: the rest comes newest first, four at a time and at the lowest priority', async () => {
  const hours = Array.from({ length: 20 }, (_, i) => OPEN - (19 - i) * HOUR), line = gate();
  let opened = false;
  const service = slowService(() => opened ? 20 : line.shut, undefined, hours);
  const { done, end } = await imported(service, { budgetMs: 200, since: hours[0]! }, () => { opened = true; line.open(); });
  assert.deepEqual([done.hours, done.waiting, end!.hours, end!.failed], [0, 20, 20, 0]);
  assert.deepEqual(service.asked, [...hours].reverse(), 'newest first');
  assert.deepEqual(service.low, hours.map((_, i) => i >= 8), 'eight before the page opened, the rest at the lowest priority');
  assert.ok(Math.max(...service.beside.slice(12)) <= 4, `once those eight are in, four at a time (${service.beside.join(' ')})`);
});

test('an hour that fails is asked for again behind the page, and given up in the end; one the service does not have is asked for twice', async () => {
  const flaky = slowService(() => 5, (hour, asked) => hour === DAY[2] && asked <= 2 ? 503 : null), first = await imported(flaky, { budgetMs: 5_000 });
  assert.ok(first.waited < 1_000, 'the page does not wait for the pauses between the tries');
  assert.deepEqual([first.done.hours, first.done.waiting], [4, 1]);
  assert.deepEqual(first.landed, [[DAY[2], true]]);
  assert.deepEqual([first.end!.hours, first.end!.failed], [5, 0]);

  const down = slowService(() => 5, hour => hour === DAY[2] ? 503 : hour === DAY[1] ? 404 : null), second = await imported(down);
  assert.deepEqual([second.end!.hours, second.end!.failed], [3, 2]);
  assert.equal(down.asked.filter(h => h === DAY[2]).length, 4, 'the first time and after each of the three pauses');
  assert.equal(down.asked.filter(h => h === DAY[1]).length, 2);
  assert.deepEqual(second.landed, []);
});

test('a latest.json that fails as the page opens is asked for again: its hours, and what else it says, come behind the page', async () => {
  const service = slowService(() => 5); let asked = 0;
  service.manifest(() => ++asked < 3 ? 503 : 200);
  const { done, found, taken, end } = await imported(service);
  assert.equal(done.error, 'latest.json: HTTP 503');
  assert.ok(done.rest); assert.equal(done.steps, undefined);
  assert.deepEqual(found.map(f => f.steps), [{ 'binance:BTCUSDT': 10 }]);
  assert.equal(taken.filter(t => t.late).length, 5);
  assert.deepEqual([end!.hours, end!.error], [5, undefined]);
});

test('a phone reads no more than its share behind the page either, one file at a time, and an hour cut claims no record before its cut', async () => {
  const quick = await imported(slowService(() => 1), { work: 1_000, budgetMs: 5_000 });
  const service = slowService(() => 60), slow = await imported(service, { work: 1_000, budgetMs: 80 });
  assert.equal(service.most(), 1);
  assert.deepEqual(service.asked, [...DAY].reverse(), 'newest first');
  assert.equal(quick.done.rest, undefined); assert.ok(slow.done.hours <= 1 && slow.end!.hours === 5);
  assert.deepEqual(slow.taken.map(({ hour, prints, cover }) => [hour, prints, cover]), quick.taken.map(({ hour, prints, cover }) => [hour, prints, cover]), 'the same cut, however late the hours come');
  // Ten trades a minute: 300 of the open hour and 600 of the one before; the third keeps its last ten minutes, and the older two none.
  assert.deepEqual(slow.taken.map(t => [t.prints, t.cover]), [[300, [OPEN]], [600, [DAY[3]]], [100, [DAY[2]! + 50 * MIN]], [0, []], [0, []]]);
  // An hour that fails waits its turn: the share is the newest hours', never an older hour's that happened to come.
  const flaky = slowService(() => 5, (hour, asked) => hour === DAY[3] && asked === 1 ? 503 : null), again = await imported(flaky, { work: 1_000 });
  assert.deepEqual(again.taken.map(t => [t.hour, t.prints]), quick.taken.map(t => [t.hour, t.prints]));
});

test('deferStart holds m1 hour downloads while archive tiles are present until released, and is ignored when latest.json has no tiles', async () => {
  const noTiles = slowService(() => 5);
  const g1 = gate();
  // No `tiles` in latest.json: deferStart must NOT block m1 import at all.
  const r1 = await imported(noTiles, { budgetMs: 5_000, deferStart: g1.shut });
  assert.equal(r1.done.hours, 5, 'without tiles, m1 starts immediately without waiting on deferStart');

  // With `tiles` in latest.json: m1 waits for deferStart so visible tiles use the shared CDN pipe uncontested.
  const askedWithTiles: number[] = [];
  const latestWithTiles: HistoryLatest = {
    v: 1, coin: 'BTC', first: DAY[0]!, last: DAY[3]!, open: OPEN,
    steps: { 'binance:BTCUSDT': 10 }, trades: ['binance:BTCUSDT'],
    tiles: { v: 1, levels: [2, 8], packSpan: 32_768, through: OPEN, first: DAY[0]! - 10 * 24 * HOUR },
  };
  const fetcher: Parameters<typeof importHistory>[0]['fetcher'] = async (url, _init) => {
    if (url.endsWith('/latest.json')) return { ok: true, status: 200, json: async () => latestWithTiles as unknown, arrayBuffer: async () => new ArrayBuffer(0) };
    const hour = Number(url.slice(url.lastIndexOf('/') + 1, -4));
    askedWithTiles.push(hour);
    return { ok: true, status: 200, headers: { get: (n: string) => n === 'cache-control' ? 'immutable' : null }, json: async () => null as unknown, arrayBuffer: async () => printsFile(hour, 60, 6_000) };
  };
  const g2 = gate();
  const pending = importHistory({ url: 'https://h.test/v1/btc', held: heldOf([]), add: c => c.length, since: DAY[0]!, now: NOW, budgetMs: 5_000, fetcher, deferStart: g2.shut });
  await new Promise(resolve => setTimeout(resolve, 40));
  assert.equal(askedWithTiles.length, 0, 'zero m1 hour requests while deferStart holds');
  g2.open();
  const done = await pending;
  assert.equal(done.hours, 5, 'all m1 hours import once deferStart releases');
});
