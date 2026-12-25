import { BookConnector, type TradeEvent } from '../../src/shared/connector.ts';
import { Engine, type EngineOptions, type EngineStores, type OiReading } from '../../src/shared/engine.ts';
import type { BrowserVenue } from '../../src/shared/venues.ts';
import type { FootprintMinuteRow } from '../../src/shared/footprint.ts';
import type { FlowMinuteRow } from '../../src/shared/flow.ts';
import type { Print } from '../../src/shared/prints.ts';
import type { Liquidation } from '../../src/shared/liquidations.ts';
import type { AbsorptionGroup, AbsorptionMinute } from '../../src/shared/absorption.ts';
import type { CoverageRow } from '../../src/shared/coverage.ts';
import type { HistoryColumn, HistoryRows } from '../../src/app/browser/history-import.ts';

/**
 * A few hours of two made-up venues, second by second the same for every engine told of them, as a service records them and as a page's
 * recordings hold them (over a stand-in for IndexedDB), and everything the panes ask an engine for: for the tests that compare a page given
 * its hours late with one that had them all along.
 */

export const MIN = 60_000, HOUR = 3_600_000;
export const NAMES = ['binance', 'bybit'], IDS = NAMES.map(n => `${n}:BTCUSDT`);

/** A connector with no socket: the test says what it trades and quotes. */
export class Fake extends BookConnector {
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
export function collected() {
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

export function open(clock: { now: number }, options: { stores?: EngineStores; deferred?: boolean; gridSteps?: ReadonlyMap<string, number>; historyFetch?: EngineOptions['historyFetch'] }) {
  const made = new Map<string, Fake>();
  const venues: BrowserVenue[] = NAMES.map(id => ({ id, name: id, kind: 'perp', recommended: true, listed: true, probe: { url: `https://${id}.example/ping` }, make: () => { const book = new Fake(id); made.set(id, book); return { book, feeds: [] }; } }));
  const engine = new Engine({ venues, now: () => clock.now, ping: async () => true, get: async () => { throw new Error('offline'); }, ...(options.stores ?? {}), deferred: options.deferred ?? false, ...(options.gridSteps ? { gridSteps: options.gridSteps } : {}), ...(options.historyFetch ? { historyFetch: options.historyFetch } : {}) });
  engine.select(NAMES);
  for (const venue of made.values()) venue.state = 'live';
  return { engine, venues: [...made.values()] };
}
export type Page = ReturnType<typeof open>;

export const midAt = (k: number): number => 60_000 + 40 * Math.round(5 * Math.sin(k / 400));
/** Both venues' trades of the second that ends at `t`, those before `from` left out. */
export function traded({ venues }: { venues: readonly Pick<Fake, 'id' | 'trade'>[] }, t: number, from = -Infinity): void {
  const k = Math.round(t / 1_000), mid = midAt(k);
  venues.forEach((venue, v) => {
    if ((k + v) % 2 === 0 && t - 700 >= from) venue.trade({ tradeId: `${venue.id}-${k}`, side: k % 3 ? 'buy' : 'sell', price: mid + 20 * (k % 7), amount: (k % 97 === 0 ? 2 : 0.01) * (1 + v), t: t - 700 });
    // A burst of fills at one price within ten milliseconds: an absorption group.
    if (k % 17 === v) for (let i = 0; i < 4; i++) if (t - 500 + i * 2 >= from) venue.trade({ tradeId: `${venue.id}-${k}b${i}`, side: v ? 'sell' : 'buy', price: mid + 20, amount: 0.2 + (k % 5) / 10, t: t - 500 + i * 2 });
  });
}
/** What both venues do in the second that ends at `t`: the same for every engine told of it. */
export function second(page: Page, t: number): void {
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

export const START = Date.UTC(2026, 11, 16, 10), VISIT = START + 3 * HOUR + 20 * MIN + 30_000;
/** The books' price step, as the service names it in its latest.json: what a page picks by the price, too. */
export const STEP = 10, grid = (step: number): ReadonlyMap<string, number> => new Map(IDS.map(id => [id, step]));
/** The hours up to `until` (three and a half of them) recorded by the service on `step`, an hour at a time as its files hold them, oldest first. */
export const recordedOn = (step: number, until = VISIT, listless: number | null = START + HOUR) => {
  const clock = { now: START }, kept = collected(), recorder = open(clock, { stores: kept.stores, gridSteps: grid(step) });
  for (let t = START + 1_000; t <= until + 10 * MIN; t += 1_000) { clock.now = t; second(recorder, t); }
  recorder.engine.stop();
  const rows = kept.rows(), hours: { hour: number; columns: HistoryColumn[]; rows: HistoryRows }[] = [];
  for (let hour = START; hour < until; hour += HOUR) {
    const inside = (t: number): boolean => t >= hour && t < hour + HOUR;
    hours.push({ hour, columns: kept.columns.filter(c => inside(c.column.t)), rows: {
      // The second hour's (`listless`) footprint minutes came without their lists of large orders, as a service from before kept them: the trades beside them make them.
      hour, flow: rows.flow.filter(r => inside(r.t)), footprint: rows.footprint.filter(r => inside(r.t)).map(r => hour === listless && r.stats ? { ...r, stats: withoutLists(r.stats) } : r), prints: rows.prints.filter(r => inside(r.t)), liquidations: rows.liquidations.filter(r => inside(r.t)), oi: rows.oi.filter(r => inside(r.t)),
      // As the service writes them: every hour names the stretch by where the run began, hours before it too, and ends it at its own end.
      coverage: rows.coverage.flatMap(r => r.metric === 'trades' && r.from < hour + HOUR && r.to > hour ? [{ ...r, to: Math.min(r.to, hour + HOUR) }] : []),
      absorption: rows.absorption.filter(g => inside(g.t0)), absorptionMinutes: rows.absorptionMinutes.filter(m => inside(m.t)),
    } });
  }
  return hours;
};
// ---- The recordings over a stand-in for IndexedDB that keeps what is written ------------------------------------------------------------

export const KEYS: Record<string, string[]> = { columns: ['inst', 't'], flow: ['inst', 't'], footprint: ['inst', 't'], prints: ['k'], liquidations: ['k'], oi: ['venue', 't'], coverage: ['inst', 'metric', 'from'], absorption: ['id', 'side', 'price', 't0'], absorptionMinutes: ['inst', 't'] };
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
export const keyRange = { bound: (a: unknown, b: unknown, lo = false, uo = false) => new Range(a, b, lo, uo), lowerBound: (a: unknown, o = false) => new Range(a, undefined, o), upperBound: (b: unknown, o = false) => new Range(undefined, b, false, o), only: (a: unknown) => new Range(a, a) };
export type Row = Record<string, unknown>;
/** The stores by name, each row under the key the recordings give it. */
export function database() {
  const stores = new Map<string, Map<string, Row>>(Object.keys(KEYS).map(name => [name, new Map<string, Row>()]));
  const request = <T,>(result: () => T) => {
    const r: { result?: T; error: null; onsuccess: (() => void) | null; onerror: (() => void) | null } = { error: null, onsuccess: null, onerror: null };
    setImmediate(() => { r.result = result(); r.onsuccess?.(); });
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
      const give = (): void => { const row = list[i]; r.result = row ? { value: row, primaryKey: own(row), key: row.t, delete: () => { held.delete(keyOf(name, row)); return request(() => undefined); }, update: (next: Row) => { held.set(keyOf(name, next), structuredClone(next)); return request(() => undefined); }, continue: () => { i++; setImmediate(give); } } : null; r.onsuccess?.(); };
      setImmediate(() => { list = rows(); give(); });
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
    transaction: () => { const tx: { oncomplete: (() => void) | null; onerror: null; onabort: null; objectStore: typeof access; abort(): void; commit(): void } = { oncomplete: null, onerror: null, onabort: null, objectStore: access, abort() {}, commit() {} }; setImmediate(() => setImmediate(() => setImmediate(() => setImmediate(() => tx.oncomplete?.())))); return tx; },
  };
  return { indexedDB: { open: () => request(() => db) }, stores };
}

/** Rows without the key the recordings keep them under, which those read back at the opening still carry. */
export const unkeyed = <T extends object>(rows: readonly T[]): T[] => rows.map(row => { const { k: _k, ...rest } = row as T & { k?: string }; return rest as T; });
/** The absorption groups, the largest first as answered, those of one size (and their order is not said) by time. */
export async function absorbed(engine: Engine, from: number, to: number) {
  const answer = await engine.absorptionHistory(IDS, [0, 0], from, to, 1_000_000, from), key = (g: AbsorptionGroup): string => `${g.t0}|${g.id}|${g.side}`;
  return { ...answer, groups: [...answer.groups].sort((a, b) => key(a) < key(b) ? -1 : 1) };
}
/** What every pane asks of the engine over the day, as plain values. */
export async function answers(engine: Engine, now: number): Promise<Record<string, unknown>> {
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

/** Where two answers first differ (the answers of a day are too long to print), or null; `close`: sums added up in another order may end a digit apart. */
export function difference(a: unknown, b: unknown, close = false, at = ''): string | null {
  if (Object.is(a, b) || (close && typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) <= 1e-12 * Math.abs(a))) return null;
  if (typeof a === 'object' && typeof b === 'object' && a !== null && b !== null) {
    const left = a as Row, right = b as Row;
    for (const key of new Set([...Object.keys(left), ...Object.keys(right)])) { const found = difference(left[key], right[key], close, `${at}.${key}`); if (found) return found; }
    return null;
  }
  return `${at}: ${JSON.stringify(a)?.slice(0, 200)} against ${JSON.stringify(b)?.slice(0, 200)}`;
}
