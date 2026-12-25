import type { Column, ColumnStore } from '../../shared/recorder.ts';
import { adaptFootprintStep, type FootprintMinuteRow, type FootprintStore } from '../../shared/footprint.ts';
import { largestPrints, type Print, type PrintStore } from '../../shared/prints.ts';
import type { FlowMinuteRow, FlowStore } from '../../shared/flow.ts';
import { fullerColumn, fullerFlowMinute, fullerFootprintMinute } from '../../shared/recording-merge.ts';
import { hoursOf, peakOf, type AbsorptionGroup, type AbsorptionMinute, type AbsorptionStore } from '../../shared/absorption.ts';
import { union, type CoverageRow, type CoverageStore } from '../../shared/coverage.ts';
import { clipStretch } from '../../shared/history-hour.ts';
import { largestLiquidations, liquidationKey, type Liquidation, type LiquidationStore } from '../../shared/liquidations.ts';
import type { EngineHolds, LateRows, OiReading, OiStore } from '../../shared/engine.ts';
import { clipCoverage, holdsTrades, ownsTime, planAbsorption, planCoverage, planFootprint, recordedFrom, tradeImport, type HistoryRows } from './history-import.ts';

/**
 * Recordings kept in this browser (IndexedDB): the same four stores the server keeps in SQLite. The recorders read everything they
 * need once at start (`load` is synchronous), so the database is read before the recorders are built (an engine that started without them
 * builds them again when they come: shared/engine.ts `attach`), and writes are queued and applied every half second or so, in short
 * transactions (`SLICE_MS`). A write that fails is let go and writing is tried again after a growing pause (the connection
 * opened again if the browser closed it), so a page open for days keeps saving; only a newer page taking the database over ends it.
 */

const VERSION = 6, WRITE_DELAY_MS = 500;
type Name = 'columns' | 'footprint' | 'prints' | 'flow' | 'absorption' | 'absorptionMinutes' | 'coverage' | 'liquidations' | 'oi';
const STORES: Name[] = ['columns', 'footprint', 'prints', 'flow', 'absorption', 'absorptionMinutes', 'coverage', 'liquidations', 'oi'];
/** Absorption groups read when the database opens: the recorder starts with these and reads the rest of its day back after (`AbsorptionRecorder.hydrate`). */
const ABSORPTION_MEMORY_MS = 2 * 3_600_000;
interface AbsorptionRow { inst: string; t0: number; side: 'buy' | 'sell'; price: number; peak: number; steps: AbsorptionGroup['steps'] }
interface AbsorptionMinuteRow { inst: string; t: number; n: number; mean: number; m2: number; floor: number }
/** `lt`/`ltN`: the Liquidity Tracker kept with the minute (`Column.lt`), absent in rows written before it was kept. */
interface ColumnRow { inst: string; t: number; step: number; n: number; bins: Int32Array; bid: Float32Array; ask: Float32Array; lt?: Float32Array; ltN?: number }
interface PrintRow extends Print { k: string }
interface LiquidationRow extends Liquidation { k: string }
/** An open-interest reading (shared/engine.ts `OiReading`): about one a minute for each of six venues, some 8,600 a day. */
type OiRow = OiReading;
/**
 * A stretch of the coverage record, with its end as `t` (the time index every store prunes by). Metric `history` (never handed to the
 * recorders) marks an hour of the recorded history read whole (`markImported`): an hour already taken is not read again.
 */
interface CoverRow extends Omit<CoverageRow, 'metric'> { metric: CoverageRow['metric'] | 'history'; t: number }
/**
 * The mark of an hour of the recorded history read whole is a coverage row of metric `history` whose instrument names the reader's version:
 * `v2` reads the footprint and absorption too, `v3` also the footprint minutes of kind 11 (f32 USD, no list). An hour an older page read
 * (instrument '') is read again once, for what that page passed over. An hour from `V3_FROM` on that a `v2` page read is read again once
 * too, whatever this page holds of it (`staleHours`): that page passed kind 11 over, and in the hour of the service's restart onto kind 11,
 * which holds both kinds, it also claimed the hour's trades from its kind-7 minutes, so the page would not want it by its coverage. A `v2`
 * mark before `V3_FROM` stands: the service wrote kind 11 only after this page was published.
 */
const IMPORTED = 'history', IMPORTED_INST = 'v3', HOUR = 3_600_000, MINUTE = 60_000;
/** The hour this page was built in (2026-11-12 22:00Z): the service's hours before it hold no footprint minute of kind 11. */
const V3_FROM = 1_794_520_800_000;
export const importedMark = (row: { inst: string; from: number }): boolean => row.inst === IMPORTED_INST || (row.inst === 'v2' && row.from < V3_FROM);
/** A mark a page from before kind 11 left on an hour that may hold it: the hour is read again (`staleHours`). */
export const staleMark = (row: { inst: string; from: number }): boolean => row.inst === 'v2' && row.from >= V3_FROM;

/** `name` is the coin's database (app/coin.ts recordingsName): each coin's recordings are kept and read apart. */
function openDatabase(name: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name, VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      // Version 2 added the flow store, version 3 the absorption stores, version 4 the coverage record, version 5 the liquidations, version 6
      // the open-interest readings: an older
      // database keeps what it has and gains only those.
      if (!db.objectStoreNames.contains('columns')) db.createObjectStore('columns', { keyPath: ['inst', 't'] }).createIndex('t', 't');
      if (!db.objectStoreNames.contains('footprint')) db.createObjectStore('footprint', { keyPath: ['inst', 't'] }).createIndex('t', 't');
      if (!db.objectStoreNames.contains('prints')) db.createObjectStore('prints', { keyPath: 'k' }).createIndex('t', 't');
      if (!db.objectStoreNames.contains('flow')) db.createObjectStore('flow', { keyPath: ['inst', 't'] }).createIndex('t', 't');
      if (!db.objectStoreNames.contains('absorption')) db.createObjectStore('absorption', { keyPath: ['inst', 't0', 'side', 'price'] }).createIndex('t', 't0');
      if (!db.objectStoreNames.contains('absorptionMinutes')) db.createObjectStore('absorptionMinutes', { keyPath: ['inst', 't'] }).createIndex('t', 't');
      if (!db.objectStoreNames.contains('coverage')) db.createObjectStore('coverage', { keyPath: ['inst', 'metric', 'from'] }).createIndex('t', 't');
      if (!db.objectStoreNames.contains('liquidations')) db.createObjectStore('liquidations', { keyPath: 'k' }).createIndex('t', 't');
      if (!db.objectStoreNames.contains('oi')) db.createObjectStore('oi', { keyPath: ['venue', 't'] }).createIndex('t', 't');
    };
    request.onsuccess = () => {
      const db = request.result;
      // A newer page that needs another version asks this one to let go; holding on would leave that page without recordings until this tab closes.
      db.onversionchange = () => db.close();
      resolve(db);
    };
    request.onerror = () => reject(request.error ?? new Error('IndexedDB could not be opened'));
    // An older page holds the database open at its version: the request waits, and succeeds once that page lets go (each page closes its
    // connection when asked, `onversionchange` above). Giving up here kept the recordings from this page even when it let go a moment later.
    request.onblocked = () => console.warn('the recordings wait for another tab of this page to let go of them');
  });
}

/** `work`, or `late` once it has taken `ms` (the timer goes with the work). */
const withTimeout = <T>(work: Promise<T>, ms: number, late: Error): Promise<T> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([work, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(late), ms); })]).finally(() => clearTimeout(timer));
};
/** How long the database may take to open: a tab that never lets go of it would otherwise keep this page without recordings and without a word. */
const OPEN_TIMEOUT_MS = 10_000;
/** After a failed write the next waits twice as long each time, up to this. */
const RETRY_MAX_MS = 60_000;
/**
 * How long a write issues its requests before that slice is committed and the rest waits for the next task. The worker that writes runs
 * the live feeds too: the recorded history read in made batches of thousands of requests, each holding the book and the flow still for
 * most of a second (2026-11-03).
 */
const SLICE_MS = 8;
/** At most this many rows are put by one queued write (`SLICE_MS` can cut only between writes). */
const PUTS_PER_WRITE = 250;

/**
 * What becomes of the writing: `failed` after a write that did not go through (`fatal`: a newer page took the database over, and this one
 * writes no more), `recovered` when a write goes through again after failures.
 */
export interface RecordingEvents { failed?: (error: unknown, fatal: boolean) => void; recovered?: () => void }

/**
 * Every row of a store whose time is at or after `since` (and before `before`), oldest first: one request for all of them. A cursor walked
 * them one round trip a row, and a day of the default venues' minutes read that way outlasted the time the page gave the recordings to open,
 * so the page started with none and saved none (2026-10-19).
 */
function readSince<T>(db: IDBDatabase, name: Name, since: number, before = Infinity): Promise<T[]> {
  if (!(before > since)) return Promise.resolve([]);
  return new Promise((resolve, reject) => {
    const range = Number.isFinite(before) ? IDBKeyRange.bound(since, before, false, true) : IDBKeyRange.lowerBound(since);
    const request = db.transaction(name, 'readonly').objectStore(name).index('t').getAll(range);
    request.onsuccess = () => resolve(request.result as T[]);
    request.onerror = () => reject(request.error);
  });
}

/**
 * The newest of the map's minutes, read before anything else (`openRecordings`): those from `since` on, handed to `take` as the columns'
 * `load` hands them, oldest first. The browser answers the requests one after another (a day of the default books: 3.1 s, the map's last
 * three hours 0.1-0.2 s, 2026-11-07), so the page can draw the hours it opens on while the rest of the day is read back.
 */
export interface RecordingsHead { since: number; take: (columns: StoredColumn[]) => void }
/** A minute of a book as the recorders take it (`ColumnStore.load`). */
export interface StoredColumn { instrumentId: string; step: number; column: Column }
/**
 * How much of its recordings a phone or a tablet reads back (app/history-window.ts `HISTORY_WORK`): nothing from before `from` (the start of
 * the hours it reads of the recorded history), and of its footprint minutes and large trades, which are nearly all of what they cost to hold,
 * only the newest minutes that fit `work` once the time since its newest one is set aside (`readNewest`); its books and the rest from `from`.
 */
export interface ReadLimit { from: number; work: number }

/** An hour of footprint minutes and large trades, and the work they are (footprint rows and trades, as `HISTORY_WORK` counts it). */
interface HourRead { footprint: FootprintMinuteRow[]; prints: PrintRow[]; work: number }
/**
 * The footprint minutes and large trades from the newest back to `since`, newest first, while they fit what is left of `work`: oldest first,
 * with where they begin (`since` when every minute fit, the start of the oldest minute that fit when one did not, the end of its hour when not
 * even the newest minute of the hour that passed the share did) and the work they are. The minutes since the newest one stored are the
 * recorded history's to bring (`importHistory`, newest first), so their work, at the rate of the hour that holds it, is set aside first: what a
 * page stored before never takes the place of the newest minutes. Read an hour at a time; the hour that would pass the share keeps its newest
 * minutes that fit, the newest hour too (2026-12-04: a page that came back within ten minutes read its newest hour whatever it cost, and on
 * 2026-12-03 an hour held up to twice a phone's share; a phone that the browser ended reloads within seconds, so it read it at every reload).
 */
export async function readNewest(db: IDBDatabase, since: number, work: number, now: number): Promise<{ from: number; work: number; footprint: FootprintMinuteRow[]; prints: PrintRow[] }> {
  const hours: HourRead[] = [];
  let spent = 0, from = since, budget = work, found = false;
  for (let hour = Math.floor(now / HOUR) * HOUR, newest = true; hour + HOUR > since; hour -= HOUR, newest = false) {
    // The newest hour reaches on past now: a minute stamped a little ahead by a clock that runs fast is in it.
    const lo = Math.max(hour, since), hi = newest ? Infinity : hour + HOUR;
    const [footprint, prints] = await Promise.all([readSince<FootprintMinuteRow>(db, 'footprint', lo, hi), readSince<PrintRow>(db, 'prints', lo, hi)]);
    let cost = prints.length, last = -Infinity;
    for (const row of footprint) { cost += row.bins.length; if (row.t > last) last = row.t; }
    for (const row of prints) if (row.t > last) last = row.t;
    if (!cost) continue;
    if (!found) {
      found = true;
      const end = Math.floor(last / MINUTE) * MINUTE + MINUTE, gap = Math.max(0, now - end), held = Math.max(MINUTE, Math.min(HOUR, end - lo));
      budget = work - (gap / held) * cost;
    }
    if (spent + cost > budget) {
      const cut = newestMinutes(footprint, prints, budget - spent);
      if (cut.work > 0) {
        hours.push({ footprint: footprint.filter(row => row.t >= cut.from), prints: prints.filter(row => row.t >= cut.from), work: cut.work });
        spent += cut.work; from = cut.from;
      } else from = hour + HOUR;
      break;
    }
    spent += cost;
    hours.push({ footprint, prints, work: cost });
  }
  hours.reverse();
  return { from, work: spent, footprint: hours.flatMap(h => h.footprint), prints: hours.flatMap(h => h.prints) };
}

/** Where an hour's newest minutes that fit `left` begin, from the newest back (`readNewest`), and their work; `from` Infinity when none fits. */
function newestMinutes(footprint: readonly FootprintMinuteRow[], prints: readonly PrintRow[], left: number): { from: number; work: number } {
  const byMinute = new Map<number, number>();
  const add = (t: number, work: number): void => { const minute = Math.floor(t / MINUTE) * MINUTE; byMinute.set(minute, (byMinute.get(minute) ?? 0) + work); };
  for (const row of footprint) add(row.t, row.bins.length);
  for (const row of prints) add(row.t, 1);
  let taken = 0, from = Infinity;
  for (const minute of [...byMinute.keys()].sort((a, b) => b - a)) {
    const work = byMinute.get(minute)!;
    if (taken + work > left) break;
    taken += work; from = minute;
  }
  return { from, work: taken };
}

/** Structured clone keeps a typed array's whole buffer, so a view onto a larger one is copied out first. */
const own = <A extends Int32Array | Float32Array>(array: A): A => array.byteLength === array.buffer.byteLength ? array : array.slice() as A;
/** A stored minute as the recorders take it, its tracker with it when it was kept. */
const storedColumn = (row: ColumnRow): StoredColumn => ({ instrumentId: row.inst, step: row.step, column: {
  t: row.t, n: row.n, bins: row.bins, bid: row.bid, ask: row.ask, ...(row.lt instanceof Float32Array && (row.ltN ?? 0) > 0 ? { lt: row.lt, ltN: row.ltN! } : {}) } satisfies Column });

export interface Recordings {
  columns: ColumnStore; footprint: FootprintStore; prints: PrintStore; flow: FlowStore; absorption: AbsorptionStore; coverage: CoverageStore; liquidations: LiquidationStore; oi: OiStore;
  /**
   * Where what was read back begins (the retention's start, or where a phone's or tablet's share stopped it: `ReadLimit`), and the work it
   * holds (footprint rows and large trades, counted only when bounded): the recorded history is read from there, within what is left.
   */
  readFrom: number; work: number;
  /**
   * The stretches of trade coverage stored from the start of the hours read, whole: where the recorded history need not be read again for its
   * trades (`heldOf`). A phone's share may have left their trades unread before `readFrom`; they are stored all the same, and that is a choice
   * of what to hold, not a hole for the history to fill.
   */
  heldCoverage(): CoverageRow[];
  /**
   * Adds minutes recorded elsewhere (the recorded history, app/browser/history-import.ts) before the recorders start: each joins what `load`
   * hands them, in place of a thinner copy of the same minute, and is stored as this tab's own recordings are. Returns how many it took.
   */
  importColumns(columns: readonly { inst: string; step: number; column: Column }[]): number;
  /**
   * The same for the other recordings: a flow minute joins second by second where it is the fuller copy, a liquidation or an open-interest
   * reading the page does not hold is added, a large trade only outside the stretches this page recorded itself (where its own are the ones
   * to keep: an order rebuilt from the same fills elsewhere may differ in its price), an absorption minute (with its groups) only where this
   * page did not record the whole minute itself, a footprint minute except where the page recorded the whole minute and already held it when
   * it opened; the service's stretches of trade coverage join the page's own for the instruments whose footprint minutes were taken (see
   * `importRows`).
   */
  importRows(rows: HistoryRows): number;
  /**
   * Rows of an hour that came in once the engine was running (history-import.ts): judged as `importRows` judges them, with what the engine
   * holds (`held`) where the rows read back have been handed over, and stored. What was taken is returned for the engine (`Engine.lateRows`).
   */
  lateRows(rows: HistoryRows, held: EngineHolds): LateRows;
  /** The hours of the recorded history read whole (kept as the coverage record is, so they go with it), and marking more. */
  importedHours(): number[];
  /** Hours a page from before kind 11 marked as read that may hold it, to be read again whatever this page holds (see `staleMark`). */
  staleHours(): number[];
  /** `since`: `writeEpoch()` before the import; the hours are marked only when every write since went through. */
  markImported(hours: readonly number[], since: number): Promise<void>;
  writeEpoch(): number;
  /** Apply what is queued now instead of at the next half second. */
  flush(): Promise<void>;
  close(): void;
}

/**
 * The stretches of coverage stored, as the recorders take them: from `from` (where what was read back begins: before it the page holds none
 * of the trades a stretch says were recorded), a stretch that began earlier cut there and without its first seam trade, which it no longer holds.
 */
export const coverageFrom = (rows: readonly CoverRow[], from: number): CoverageRow[] => rows.flatMap(({ t: _t, ...row }) => {
  if (row.metric === IMPORTED) return [];
  if (row.from >= from) return [row as CoverageRow];
  const { first: _first, ...cut } = row as CoverageRow;
  return row.to > from ? [{ ...cut, from }] : [];
});

/**
 * Open the database, read what is still inside the retention window, and return stores for the recorders. `canWrite` says whether this
 * tab is the one allowed to write (only one tab records, so two open pages do not write the same minutes twice). `head`: the map's newest
 * minutes are read first, on their own, and handed over before the rest is read (see `RecordingsHead`).
 */
export async function openRecordings(name: string, since: number, canWrite: () => boolean, events: RecordingEvents = {}, head?: RecordingsHead, limit?: ReadLimit): Promise<Recordings> {
  // Only the opening is timed: reading a day back takes as long as it takes (it is what the page is for), and a page that gave up on it
  // started with nothing and saved nothing.
  let db = await withTimeout(openDatabase(name), OPEN_TIMEOUT_MS, new Error(`opening the recordings took longer than ${OPEN_TIMEOUT_MS} ms`));
  /** The connection was closed under this page (by the browser, or for a newer page): it is opened again before the next write. */
  let lost = false;
  const watch = (connection: IDBDatabase): void => { connection.onclose = () => { lost = true; }; };
  watch(db);
  const absorptionSince = Math.max(since, Date.now() - ABSORPTION_MEMORY_MS), started = performance.now();
  // The map's newest minutes first and alone: the browser answers the requests one after another, so asked beside the rest they would come
  // last. Handed over, then the rest of the day (one transaction for all of it was slower, 2026-11-07).
  const cut = head ? Math.max(since, head.since) : Infinity, headRows = head ? await readSince<ColumnRow>(db, 'columns', cut) : [];
  if (head) {
    console.info(`recordings: the map's newest ${headRows.length} minutes read back in ${Math.round(performance.now() - started)} ms`);
    try { head.take(headRows.map(storedColumn)); } catch (error) { console.warn('the newest recordings could not be handed over:', error); }
  }
  // A phone or a tablet: its recordings from the start of the hours it reads (`opensFrom`), its footprint and large trades only from where its
  // share stopped them (`from`, newest first).
  const opensFrom = limit ? Math.max(since, limit.from) : since;
  const newest = limit ? await readNewest(db, opensFrom, limit.work, Date.now()) : null, from = newest?.from ?? since;
  const [olderRows, footprintRows, printRows, flowRows, absorptionRows, absorptionMinuteRows, coverRows, liquidationRows, oiRows] = await Promise.all([readSince<ColumnRow>(db, 'columns', opensFrom, cut),
    newest ? newest.footprint : readSince<FootprintMinuteRow>(db, 'footprint', since), newest ? newest.prints : readSince<PrintRow>(db, 'prints', since), readSince<FlowMinuteRow>(db, 'flow', opensFrom),
    readSince<AbsorptionRow>(db, 'absorption', Math.max(opensFrom, absorptionSince)), readSince<AbsorptionMinuteRow>(db, 'absorptionMinutes', Math.max(opensFrom, absorptionSince)), readSince<CoverRow>(db, 'coverage', opensFrom), readSince<LiquidationRow>(db, 'liquidations', opensFrom), readSince<OiRow>(db, 'oi', opensFrom)]);
  // Oldest first, as one request would have read them; the newest minutes from where the rest begins (hours read that start inside them).
  const columnRows = headRows.length ? olderRows.concat(opensFrom > cut ? headRows.filter(row => row.t >= opensFrom) : headRows) : olderRows;
  console.info(`recordings read back in ${Math.round(performance.now() - started)} ms: ${columnRows.length} map minutes, ${footprintRows.length} footprint minutes, ${printRows.length} trades, ${liquidationRows.length} liquidations, ${oiRows.length} open-interest readings`);
  let queue: { stores: readonly Name[]; run: (tx: IDBTransaction) => void }[] = [], timer: ReturnType<typeof setTimeout> | null = null, failed = false, closed = false, failures = 0;
  // Counts every write let go (not this tab's to make, or a batch that failed): a mark that an hour was imported is kept only when nothing
  // was let go while it was imported (`markImported`). `writing` is the batch in flight.
  let epoch = 0, writing: Promise<void> = Promise.resolve();
  const schedule = (): void => { if (!timer) timer = setTimeout(() => { void write(); }, failures ? Math.min(RETRY_MAX_MS, WRITE_DELAY_MS * 2 ** failures) : WRITE_DELAY_MS); };

  const prune = (tx: IDBTransaction, name: Name, before: number): void => {
    const store = tx.objectStore(name), request = store.index('t').openKeyCursor(IDBKeyRange.upperBound(before, true));
    request.onsuccess = () => { const cursor = request.result; if (cursor) { store.delete(cursor.primaryKey); cursor.continue(); } };
  };
  const write = (): Promise<void> => { const run = writing.then(writeNow); writing = run; return run; };
  /** A batch is written a slice at a time (`SLICE_MS`), each slice locking only the store(s) its ops touch. */
  const writeNow = async (): Promise<void> => {
    timer = null;
    const ops = queue; queue = [];
    if (!ops.length || failed || closed) return;
    try {
      if (lost) {
        try { db = await withTimeout(openDatabase(name), OPEN_TIMEOUT_MS, new Error(`opening the recordings again took longer than ${OPEN_TIMEOUT_MS} ms`)); }
        catch (error) {
          // A newer page has moved the database to its version: that page records now, and this one lets go for good.
          if (error instanceof DOMException && error.name === 'VersionError') { failed = true; events.failed?.(error, true); return; }
          throw error;
        }
        lost = false; watch(db);
      }
      for (let at = 0; at < ops.length;) {
        const stores = ops[at]!.stores;
        const tx = db.transaction(stores, 'readwrite'), started = performance.now();
        do { ops[at++]!.run(tx); } while (at < ops.length && performance.now() - started < SLICE_MS && ops[at]!.stores.every(s => stores.includes(s)));
        await new Promise<void>((resolve, reject) => { tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error); });
      }
      if (failures) { failures = 0; events.recovered?.(); }
    } catch (error) {
      // The batch is let go (what it held stays on screen, and a minute that changes again is written again) and writing goes on after a
      // pause that grows. One failed write used to end saving for the session, so a page left open for days could reload to nothing.
      if (error instanceof DOMException && error.name === 'InvalidStateError') lost = true;
      failures++; epoch++;
      events.failed?.(error, false);
      if (queue.length) schedule();
    }
  };
  /**
   * Store `row` under `key` unless the row already there is the fuller one. Another tab may have been writing the same minutes (this one
   * took over when it closed), and this tab's copy of a minute it joined part-way through is thinner than what was stored: a plain put would
   * replace the whole with its tail. The read and the write are one transaction, so two writers cannot interleave.
   */
  const putFuller = <Row>(tx: IDBTransaction, name: Name, key: IDBValidKey, row: Row, fuller: (kept: Row | undefined, next: Row) => Row | null): void => {
    const store = tx.objectStore(name), request = store.get(key);
    request.onsuccess = () => { const chosen = fuller(request.result as Row | undefined, row); if (chosen) store.put(chosen); };
  };
  const enqueue = (stores: readonly Name[], run: (tx: IDBTransaction) => void): void => {
    if (failed || closed || !canWrite()) { epoch++; return; }
    queue.push({ stores, run });
    schedule();
  };

  const columns: ColumnStore = {
    load: () => columnRows.map(storedColumn),
    save: (instrumentId, column, step) => enqueue(['columns'], tx => {
      const row = { inst: instrumentId, t: column.t, step, n: column.n, bins: own(column.bins), bid: own(column.bid), ask: own(column.ask),
        ...(column.lt && (column.ltN ?? 0) > 0 ? { lt: own(column.lt), ltN: column.ltN! } : {}) } satisfies ColumnRow;
      // The fuller copy wins; if it has no tracker (a tab on an older page) the other copy's tracker stays with the minute.
      putFuller<ColumnRow>(tx, 'columns', [instrumentId, column.t], row, (kept, next) => {
        const fuller = fullerColumn(kept, next), winner = fuller ?? kept!, loser = fuller ? kept : next;
        return !winner.lt && loser?.lt && (loser.ltN ?? 0) > 0 ? { ...winner, lt: loser.lt, ltN: loser.ltN! } : fuller;
      });
    }),
    prune: before => enqueue(['columns'], tx => prune(tx, 'columns', before)),
  };
  /**
   * The footprint minutes handed to the recorder, once, each let go as it is handed over: the recorder holds them as its own from there, and a
   * copy kept here as well held every row twice (2026-12-04: a third of the history's memory on a phone).
   */
  function* handOver(): Generator<FootprintMinuteRow> {
    const rows = footprintRows as (FootprintMinuteRow | undefined)[];
    for (let i = 0; i < rows.length; i++) { const row = rows[i]; rows[i] = undefined; if (row) yield row; }
    rows.length = 0; footprintAt.clear(); footprintAtOpen.clear();
  }
  const footprint: FootprintStore = {
    load: () => handOver(),
    save: (rows, expireBefore) => enqueue(['footprint'], tx => { for (const row of rows) putFuller<FootprintMinuteRow>(tx, 'footprint', [row.inst, row.t], row, fullerFootprintMinute); prune(tx, 'footprint', expireBefore); }),
    close: () => {},
  };
  // Every print still inside the retention window, by its key. The print stream keeps only the newest 20,000 in memory (that is all `load`
  // hands it), so a window further back than that is answered from here: the rows are in this worker already, read when the database opened.
  const printKey = (row: Print): string => `${row.id}|${row.t}|${row.price}|${row.usd}`;
  const everyPrint = new Map<string, PrintRow>(printRows.map(row => [row.k, row]));
  /** Those of them this page heard itself since it opened. */
  const heardPrints = new Set<string>();
  /** Trades kept: each one object and one key, held here and written as they are. */
  const keepPrints = (rows: readonly PrintRow[], expireBefore: number): void => {
    for (const row of rows) everyPrint.set(row.k, row);
    for (const [key, row] of everyPrint) if (row.t < expireBefore) { everyPrint.delete(key); heardPrints.delete(key); }
    // A few hundred to a write: an hour of the recorded history brings thousands, and a write is cut into slices only between them.
    for (let i = 0; i < rows.length; i += PUTS_PER_WRITE) {
      const part = rows.slice(i, i + PUTS_PER_WRITE);
      enqueue(['prints'], tx => { const store = tx.objectStore('prints'); for (const row of part) store.put(row); });
    }
    enqueue(['prints'], tx => prune(tx, 'prints', expireBefore));
  };
  const prints: PrintStore = {
    // The newest, once: the stream holds them from there, and the list (the same rows as `everyPrint`) is let go.
    load: (_since, limit) => { const newest = printRows.sort((a, b) => a.t - b.t).slice(-limit); printRows.length = 0; return newest; },
    *summed(since: number, minUsd: number) { for (const row of everyPrint.values()) if (row.t >= since && row.usd >= minUsd) yield { t: row.t, id: row.id, side: row.side, price: row.price, usd: row.usd }; },
    eachIn: (from, to, take) => { for (const row of everyPrint.values()) if (row.t >= from && row.t < to) take({ t: row.t, id: row.id, side: row.side, price: row.price, usd: row.usd }); },
    query: (from, to, minUsd, limit, only) => {
      const out: Print[] = [], ids = only && new Set(only.ids);
      for (const row of everyPrint.values()) if (row.t >= from && row.t < to && row.usd >= minUsd && !(only && (row.usd >= only.max || !ids!.has(row.id)))) out.push({ t: row.t, id: row.id, side: row.side, price: row.price, usd: row.usd, ...(row.n !== undefined && row.lo !== undefined && row.hi !== undefined ? { lo: row.lo, hi: row.hi, n: row.n } : {}) });
      out.sort((a, b) => a.t - b.t);
      // The largest `limit` are kept when more match, as the stream's contract says.
      return largestPrints(out, limit);
    },
    save: (rows, expireBefore) => { const kept = rows.map(row => ({ ...row, k: printKey(row) })); for (const { k } of kept) heardPrints.add(k); keepPrints(kept, expireBefore); },
    drop: gone => {
      const out = [...heardPrints].flatMap(k => everyPrint.get(k) ?? []).filter(gone);
      for (const { k } of out) { everyPrint.delete(k); heardPrints.delete(k); }
      if (out.length) enqueue(['prints'], tx => { const store = tx.objectStore('prints'); for (const row of out) store.delete(row.k); });
      return out;
    },
    close: () => {},
  };
  const flow: FlowStore = {
    load: () => flowRows,
    save: (rows, expireBefore) => enqueue(['flow'], tx => {
      for (const row of rows) putFuller<FlowMinuteRow>(tx, 'flow', [row.inst, row.t], { inst: row.inst, t: row.t, buy: own(row.buy), sell: own(row.sell), ...(row.px ? { px: own(row.px) } : {}) }, fullerFlowMinute);
      prune(tx, 'flow', expireBefore);
    }),
    close: () => {},
  };
  // Absorption: the recorder opens with the last two hours and reads the rest of its day back in the background; until then older groups
  // and minutes are read when the page asks for them. Either way an hour of the time index at a time, one request each. A cursor walked them one round trip a row: a day of 100,000 groups took 1.9 s that way, 0.9 s in one
  // request (Chromium, 2026-10-19), and an hour holds at most the per-minute cap's 600 groups an instrument, so no request holds a day.
  const toGroup = (row: AbsorptionRow): AbsorptionGroup => ({ id: row.inst, side: row.side, price: row.price, t0: row.t0, steps: row.steps });
  const toMinute = (row: AbsorptionMinuteRow): AbsorptionMinute => ({ id: row.inst, t: row.t, n: row.n, mean: row.mean, m2: row.m2, floor: row.floor });
  /** The ranges of [from, to) an hour at a time, from the retention's start on; a range reaching past the next hour (or open) is read in one. */
  const hourRanges = (from: number, to: number): IDBKeyRange[] => {
    const out: IDBKeyRange[] = [], start = Math.max(from, since), end = Math.min(to, Date.now() + 3_600_000);
    for (const hour of hoursOf(start, end)) out.push(IDBKeyRange.bound(hour.from, hour.to, false, true));
    const rest = Math.max(start, end);
    if (to > rest) out.push(IDBKeyRange.bound(rest, Number.isFinite(to) ? to : Number.MAX_SAFE_INTEGER, false, true));
    return out;
  };
  /** Each range's rows, with the range's own bounds [lo, hi). */
  const readHours = async <Row>(name: Name, from: number, to: number, take: (rows: Row[], lo: number, hi: number) => void): Promise<void> => {
    for (const range of hourRanges(from, to)) take(await new Promise<Row[]>((resolve, reject) => {
      const request = db.transaction(name, 'readonly').objectStore(name).index('t').getAll(range);
      request.onsuccess = () => resolve(request.result as Row[]);
      request.onerror = () => reject(request.error);
    }), range.lower as number, range.upper as number);
  };
  /**
   * Absorption minutes taken from the recorded history, with their groups (`inst|minute`), kept for the session: the recorder reads what is
   * older than its first two hours back from the store (`eachHour`, `query`, `minutes`), and a tab that may not write never stores them.
   * Every read lays them over what the store answers: the store's rows of such a minute (the page's own part of it, or the same rows once
   * written) give way to them.
   */
  const overlay = new Map<string, { minute: AbsorptionMinute; groups: AbsorptionGroup[] }>();
  const minuteKey = (inst: string, t: number): string => `${inst}|${Math.floor(t / MINUTE) * MINUTE}`;
  const groupRow = (g: AbsorptionGroup): AbsorptionRow => ({ inst: g.id, t0: g.t0, side: g.side, price: g.price, peak: peakOf(g), steps: g.steps });
  const minuteRow = (m: AbsorptionMinute): AbsorptionMinuteRow => ({ inst: m.id, t: m.t, n: m.n, mean: m.mean, m2: m.m2, floor: m.floor });
  const overlaid = (groups: readonly AbsorptionRow[], from: number, to: number, minutes: readonly AbsorptionMinuteRow[] = []): { groups: AbsorptionRow[]; minutes: AbsorptionMinuteRow[] } => {
    if (!overlay.size) return { groups: [...groups], minutes: [...minutes] };
    const outGroups = groups.filter(row => !overlay.has(minuteKey(row.inst, row.t0))), outMinutes = minutes.filter(row => !overlay.has(minuteKey(row.inst, row.t)));
    for (const { minute, groups: list } of overlay.values()) {
      if (minute.t >= from && minute.t < to) outMinutes.push(minuteRow(minute));
      for (const g of list) if (g.t0 >= from && g.t0 < to) outGroups.push(groupRow(g));
    }
    return { groups: outGroups, minutes: outMinutes };
  };
  const absorption: AbsorptionStore = {
    load: () => ({ groups: absorptionRows.map(toGroup), minutes: absorptionMinuteRows.map(toMinute) }),
    save: (groups, minutes, expireBefore) => enqueue(['absorption', 'absorptionMinutes'], tx => {
      const store = tx.objectStore('absorption'), perMinute = tx.objectStore('absorptionMinutes');
      for (const g of groups) store.put({ inst: g.id, t0: g.t0, side: g.side, price: g.price, peak: peakOf(g), steps: g.steps } satisfies AbsorptionRow);
      for (const m of minutes) perMinute.put({ inst: m.id, t: m.t, n: m.n, mean: m.mean, m2: m.m2, floor: m.floor } satisfies AbsorptionMinuteRow);
      prune(tx, 'absorption', expireBefore); prune(tx, 'absorptionMinutes', expireBefore);
    }),
    query: async (ids, mins, from, to, limit) => {
      const min = new Map(ids.map((id, i) => [id, mins[i] ?? Infinity])), byId = new Map<string, AbsorptionRow[]>();
      const take = (row: AbsorptionRow): void => { if (row.peak >= (min.get(row.inst) ?? Infinity)) { let list = byId.get(row.inst); if (!list) { list = []; byId.set(row.inst, list); } list.push(row); } };
      await readHours<AbsorptionRow>('absorption', from, to, (rows, lo, hi) => { for (const row of overlaid(rows, lo, hi).groups) take(row); });
      return [...byId.values()].flatMap(list => list.sort((a, b) => b.peak - a.peak).slice(0, limit).map(toGroup));
    },
    minutes: async (ids, from, to) => {
      const wanted = new Set(ids), out: AbsorptionMinute[] = [];
      await readHours<AbsorptionMinuteRow>('absorptionMinutes', from, to, (rows, lo, hi) => { for (const row of overlaid([], lo, hi, rows).minutes) if (wanted.has(row.inst)) out.push(toMinute(row)); });
      return out;
    },
    // The column's read, and the recorder's reading its day back (`ids` null): each hour's groups and minutes in one transaction, so they are
    // of one moment of the store.
    eachHour: async (ids, mins, from, to, take) => {
      const min = ids ? new Map(ids.map((id, i) => [id, mins[i] ?? Infinity])) : null;
      const passes = (inst: string, value: number): boolean => !min || value >= (min.get(inst) ?? Infinity);
      for (const range of hourRanges(from, to)) {
        const [rows, minuteRows] = await new Promise<[AbsorptionRow[], AbsorptionMinuteRow[]]>((resolve, reject) => {
          const tx = db.transaction(['absorption', 'absorptionMinutes'], 'readonly');
          const groups = tx.objectStore('absorption').index('t').getAll(range), minutes = tx.objectStore('absorptionMinutes').index('t').getAll(range);
          tx.oncomplete = () => resolve([groups.result as AbsorptionRow[], minutes.result as AbsorptionMinuteRow[]]);
          const failed = (): void => reject(tx.error ?? new Error('the absorption read was aborted'));
          tx.onerror = failed; tx.onabort = failed;
        });
        const groups: AbsorptionGroup[] = [], minutes: AbsorptionMinute[] = [], held = overlaid(rows, range.lower as number, range.upper as number, minuteRows);
        for (const row of held.groups) if (passes(row.inst, row.peak)) groups.push(toGroup(row));
        for (const row of held.minutes) if (passes(row.inst, row.floor)) minutes.push(toMinute(row));
        take(groups, minutes);
      }
    },
    close: () => {},
  };
  // The coverage record: a stretch is written again as it grows (its start is its key), cut at the minute still open (shared/coverage.ts).
  const coverage: CoverageStore = {
    // A stretch read back is cut where what was read back begins (`readFrom`): before it the page holds none of the trades it says were recorded.
    load: () => coverageFrom(coverRows, from),
    save: (rows, expireBefore) => enqueue(['coverage'], tx => { const store = tx.objectStore('coverage'); for (const row of rows) store.put({ ...row, t: row.to } satisfies CoverRow); prune(tx, 'coverage', expireBefore); }),
    close: () => {},
  };
  // Liquidations, kept as the prints are: every one inside the retention, by the content it is known by (shared/liquidations.ts). They are
  // few (BTC on the server: 900 to 3,500 a day across the venues, 2026-10-12 to 19), so a day of them is a small part of what is kept.
  const toLiquidation = ({ k: _k, ...row }: LiquidationRow): Liquidation => row;
  const everyLiquidation = new Map<string, LiquidationRow>(liquidationRows.map(row => [row.k, row]));
  /** Liquidations kept: each one object and one key, held here and written as they are. */
  const keepLiquidations = (rows: readonly LiquidationRow[], expireBefore: number): void => {
    for (const row of rows) everyLiquidation.set(row.k, row);
    for (const [key, row] of everyLiquidation) if (row.t < expireBefore) everyLiquidation.delete(key);
    enqueue(['liquidations'], tx => { const store = tx.objectStore('liquidations'); for (const row of rows) store.put(row); prune(tx, 'liquidations', expireBefore); });
  };
  const liquidations: LiquidationStore = {
    // The newest, once, as the trades' (`prints.load`).
    load: (_since, limit) => { const newest = liquidationRows.sort((a, b) => a.t - b.t).slice(-limit).map(toLiquidation); liquidationRows.length = 0; return newest; },
    query: (from, to, minUsd, limit) => {
      const out: Liquidation[] = [];
      for (const row of everyLiquidation.values()) if (row.t >= from && row.t < to && row.usd >= minUsd) out.push(toLiquidation(row));
      out.sort((a, b) => a.t - b.t);
      return largestLiquidations(out, limit);
    },
    save: (rows, expireBefore) => keepLiquidations(rows.map(row => ({ ...row, k: liquidationKey(row) })), expireBefore),
    close: () => {},
  };
  // Open-interest readings, one a venue a minute: read at start, each new one written as it comes.
  const oi: OiStore = {
    load: () => oiRows,
    save: (rows, expireBefore) => enqueue(['oi'], tx => { const store = tx.objectStore('oi'); for (const row of rows) store.put({ ...row } satisfies OiRow); prune(tx, 'oi', expireBefore); }),
    close: () => {},
  };
  // What the import of the trade side judges by (history-import.ts `TradeImport`): taken now, before anything is imported, from the stretches
  // as they are handed over (`readFrom` cuts them: before it this page holds none of its own trades, so the service's are the ones to take).
  const trade = tradeImport(coverageFrom(coverRows, from), footprintRows);
  /**
   * The hours of each market's trades these recordings held as they opened, by the rule an hour is left unread for (`hoursToRead`), of all
   * that is stored (`heldCoverage`): no file of theirs comes in this import.
   */
  const heldHours = new Map([...tradeImport(coverageFrom(coverRows, -Infinity), []).own].map(([inst, stretches]) => {
    const hours = new Set<number>(), now = Date.now();
    for (let hour = Math.floor(since / HOUR) * HOUR; hour < now; hour += HOUR) if (holdsTrades(stretches, hour, hour + HOUR)) hours.add(hour);
    return [inst, hours] as const;
  }));
  /**
   * The hours read in this visit, those of them whose file held footprint minutes, where each market's record begins in them
   * (`recordedFrom`), and the service's stretches waiting to join the page's coverage. `tradesRead`: over what the hours' trades were taken
   * (`HistoryRows.read`). An hour read while it was under way was taken up to that minute, and a file read later names its stretch over the
   * whole of it: without this, what a page slept through would count as recorded before it was read, and be passed over as held.
   */
  const hoursRead = new Set<number>(), footprintHours = new Set<number>(), recordStart = new Map<string, number>(), pendingCover: CoverageRow[] = [], tradesRead: { from: number; to: number }[] = [];
  const footprintAt = new Map<string, number>();
  footprintRows.forEach((row, i) => footprintAt.set(`${row.inst}|${row.t}`, i));
  // Persistent index maps across imported hours so cold-start history import stays O(H) instead of rebuilding Maps over up to 16k rows per hour.
  const columnAt = new Map<string, number>();
  columnRows.forEach((row, i) => columnAt.set(`${row.inst}|${row.t}`, i));
  const flowAt = new Map<string, number>();
  flowRows.forEach((row, i) => flowAt.set(`${row.inst}|${row.t}`, i));
  const oiAt = new Map<string, number>();
  oiRows.forEach((row, i) => oiAt.set(`${row.venue}|${row.t}`, i));
  const absorptionMinuteAt = new Map<string, number>();
  absorptionMinuteRows.forEach((row, i) => absorptionMinuteAt.set(`${row.inst}|${row.t}`, i));
  const coverAt = new Map<string, number>();
  coverRows.forEach((row, i) => coverAt.set(`${row.inst}|${row.metric}|${row.from}`, i));
  // The minutes it held as it opened, as `trade` is taken (`planFootprint` `heldAtOpen`).
  const footprintAtOpen = new Set(footprintAt.keys());
  // Minutes recorded elsewhere join the rows `load` hands the recorder (a thinner copy of the same minute is replaced) and are stored like
  // the recorder's own (by the tab that writes; another tab shows them and stores nothing, as it does with what it records).
  const importColumns = (incoming: readonly { inst: string; step: number; column: Column }[]): number => {
    let taken = 0;
    for (const { inst, step, column } of incoming) {
      const key = `${inst}|${column.t}`, i = columnAt.get(key), kept = i === undefined ? undefined : columnRows[i];
      const row = { inst, t: column.t, step, n: column.n, bins: own(column.bins), bid: own(column.bid), ask: own(column.ask), ...(column.lt && (column.ltN ?? 0) > 0 ? { lt: own(column.lt), ltN: column.ltN! } : {}) } satisfies ColumnRow;
      if (kept && (kept.step !== step || !fullerColumn(kept, row) || kept.n === row.n)) continue;
      if (i === undefined) { columnAt.set(key, columnRows.length); columnRows.push(row); } else columnRows[i] = row;
      columns.save(inst, column, step);
      taken++;
    }
    return taken;
  };
  /** The file's footprint step for each market whose minutes are held on another (`onEngineStep`). */
  const fileStep = new Map<string, number>();
  /**
   * The footprint minutes of a market the recordings held nothing of, on the step the running engine holds it on: it chose one by the price
   * as it started, while the service keeps the step it began with. At the opening such a market takes the service's.
   */
  const onEngineStep = (rows: readonly FootprintMinuteRow[], held: EngineHolds): FootprintMinuteRow[] => rows.flatMap(row => {
    if (!trade.steps.has(row.inst)) {
      const step = held.footprintStep(row.inst, row.step);
      if (step !== undefined) { trade.steps.set(row.inst, step); if (step !== row.step) fileStep.set(row.inst, row.step); }
    }
    if (fileStep.get(row.inst) !== row.step) return [row];
    const fitted = adaptFootprintStep(row, trade.steps.get(row.inst)!);
    return fitted ? [fitted] : [];
  });
  /**
   * The recorded history's rows into the recordings: what they took. Before the engine has them (`engine` null) they join the rows its
   * recorders load; after, they are stored, and the engine takes them from here and keeps the fuller copy of what it holds already.
   */
  const joinRows = (rows: HistoryRows, engine: EngineHolds | null): LateRows => {
    const incoming = engine ? { ...rows, footprint: onEngineStep(rows.footprint, engine) } : rows;
    // A minute recorded whole since the page opened stays as it is: a page that slept reads its hour again, the minutes it was awake for too.
    const others = <T extends { t: number }>(list: readonly T[], idOf: (row: T) => string): T[] => engine ? list.filter(row => !engine.recordedMinute(idOf(row), row.t)) : [...list];
    const lateFootprint = others(incoming.footprint, row => row.inst), lateAbsorption = others(incoming.absorptionMinutes, m => m.id);
    // Flow: second by second, the fuller copy (as two tabs' copies of a minute are merged).
    const newFlow: FlowMinuteRow[] = engine ? others(incoming.flow, row => row.inst) : [];
    if (!engine) {
      for (const row of incoming.flow) {
        const key = `${row.inst}|${row.t}`, i = flowAt.get(key), merged = fullerFlowMinute(i === undefined ? undefined : flowRows[i], row);
        if (!merged) continue;
        if (i === undefined) { flowAt.set(key, flowRows.length); flowRows.push(merged); } else flowRows[i] = merged;
        newFlow.push(merged);
      }
    }
    const keptFlow = engine ? newFlow : incoming.flow;
    if (keptFlow.length) flow.save(keptFlow, since);
    // Liquidations and open-interest readings the page does not hold (a liquidation is known by the venue's own facts).
    const newLiquidations: LiquidationRow[] = [];
    for (const row of incoming.liquidations) {
      const k = liquidationKey(row);
      if (everyLiquidation.has(k)) continue;
      const kept = { ...row, k };
      everyLiquidation.set(k, kept); newLiquidations.push(kept);
      if (!engine) liquidationRows.push(kept);
    }
    if (newLiquidations.length) keepLiquidations(newLiquidations, since);
    // An open-interest minute keeps its newest reading (the minute's last, as the recorders keep it): the service's when it was read later.
    const newOi: OiRow[] = [];
    for (const row of incoming.oi) {
      const key = `${row.venue}|${row.t}`, i = oiAt.get(key);
      if (i === undefined) { oiAt.set(key, oiRows.length); oiRows.push(row); newOi.push(row); }
      else if ((row.at ?? 0) > (oiRows[i]!.at ?? 0)) { oiRows[i] = row; newOi.push(row); }
    }
    // Once the engine runs it writes this minute's readings too: the store keeps the newer.
    if (newOi.length && !engine) oi.save(newOi, since);
    else if (newOi.length) enqueue(['oi'], tx => { for (const row of newOi) putFuller<OiRow>(tx, 'oi', [row.venue, row.t], row, (kept, next) => !kept || (next.at ?? 0) > (kept.at ?? 0) ? next : null); });
    // The part of its hour this file's trades were taken for.
    const tradesOf = incoming.hour !== null && incoming.footprint.length ? { from: Math.max(incoming.hour, incoming.read?.from ?? incoming.hour), to: Math.min(incoming.hour + HOUR, incoming.read?.to ?? Infinity) } : null;
    // Large trades only where this page did not record the trades itself.
    const ownPrint = (row: Print): boolean => ownsTime(trade, row.id, row.t) || engine?.recorded(row.id, row.t) === true;
    // What it heard elsewhere can be a piece: a venue sends its last trades again as the page connects, from the middle of an order on. Where
    // the hour recorded the trades, such a piece goes first, or it would stand beside the whole order. What another file brought stays: an
    // order of an hour's last moments can be in the hour after's.
    if (engine && tradesOf) {
      const stretches = incoming.coverage.flatMap(row => row.metric === 'trades' ? clipStretch(row, tradesOf.from, tradesOf.to) ?? [] : []), whole = new Set(incoming.prints.map(printKey));
      engine.dropPrints(p => stretches.some(s => p.t >= s.from && p.t < s.to && p.id === s.inst) && !whole.has(printKey(p)) && !ownPrint(p));
    }
    const newPrints: PrintRow[] = [];
    for (const row of incoming.prints) {
      if (ownPrint(row)) continue;
      const k = printKey(row);
      if (everyPrint.has(k)) continue;
      const kept = { ...row, k };
      everyPrint.set(k, kept); newPrints.push(kept);
      if (!engine) printRows.push(kept);
    }
    if (newPrints.length) keepPrints(newPrints, since);
    // Footprint minutes on its step, the fuller copy, except a minute this page recorded whole and already held when it opened
    // (`planFootprint`).
    const newFootprint = engine
      ? planFootprint(trade, lateFootprint, () => undefined, key => { const at = key.lastIndexOf('|'); return engine.holdsFootprint(key.slice(0, at), Number(key.slice(at + 1))); })
      : planFootprint(trade, incoming.footprint, key => { const i = footprintAt.get(key); return i === undefined ? undefined : footprintRows[i]; }, key => footprintAtOpen.has(key));
    if (!engine) for (const row of newFootprint) {
      const key = `${row.inst}|${row.t}`, i = footprintAt.get(key);
      if (i === undefined) { footprintAt.set(key, footprintRows.length); footprintRows.push(row); } else footprintRows[i] = row;
    }
    if (newFootprint.length) footprint.save(newFootprint, since);
    // Absorption minutes where this page did not record the whole minute, with their groups (`planAbsorption`). The page's own groups of
    // such a minute, found in a part of it, go first: no group is counted twice.
    const absorbed = planAbsorption(trade, lateAbsorption, incoming.absorption);
    if (absorbed.size) {
      // What the recorder opens with (the last two hours) is changed the same way; the older part is laid over the store (`overlay`).
      if (!engine) {
        const keptGroups = absorptionRows.filter(row => !absorbed.has(minuteKey(row.inst, row.t0)));
        absorptionRows.length = 0; absorptionRows.push(...keptGroups);
      }
      for (const [key, { minute, groups }] of absorbed) {
        // Every one is laid over the store too: the recorder's own cut (two hours before it starts, a moment after this) can leave a
        // minute of the opening arrays out, and a tab that may not write keeps no copy in the store.
        overlay.set(key, { minute, groups });
        // A minute that reaches past the opening cut goes into the arrays too: the recorder answers its later part from memory.
        if (engine || minute.t + MINUTE <= absorptionSince) continue;
        const i = absorptionMinuteAt.get(key);
        if (i === undefined) { absorptionMinuteAt.set(key, absorptionMinuteRows.length); absorptionMinuteRows.push(minuteRow(minute)); } else absorptionMinuteRows[i] = minuteRow(minute);
        for (const g of groups) absorptionRows.push(groupRow(g));
      }
      enqueue(['absorption', 'absorptionMinutes'], tx => {
        const store = tx.objectStore('absorption'), perMinute = tx.objectStore('absorptionMinutes');
        for (const { minute, groups } of absorbed.values()) {
          perMinute.put(minuteRow(minute));
          // The minute's groups go in once the page's own are deleted: a cursor still walking the minute would delete them too.
          const request = store.index('t').openCursor(IDBKeyRange.bound(minute.t, minute.t + MINUTE, false, true));
          request.onsuccess = () => {
            const cursor = request.result;
            if (cursor) { if ((cursor.value as AbsorptionRow).inst === minute.id) cursor.delete(); cursor.continue(); return; }
            for (const g of groups) store.put(groupRow(g));
          };
        }
      });
    }
    // The service's stretches of trade coverage join the page's own where its footprint minutes were taken (`planCoverage`), only over the
    // hours read in this import (`clipCoverage`). A stretch is written again as it grows (its start is its key): the longest copy stays.
    if (incoming.hour !== null) { hoursRead.add(incoming.hour); if (incoming.footprint.length) footprintHours.add(incoming.hour); }
    if (tradesOf) tradesRead.push(tradesOf);
    for (const [inst, t] of recordedFrom(incoming, trade.steps)) recordStart.set(inst, Math.min(t, recordStart.get(inst) ?? Infinity));
    pendingCover.push(...planCoverage(trade, incoming));
    // An hour counts when its own file held footprint minutes and the page has the hour after it too (a minute's rows can be written into the
    // next hour): read in this import, marked read by an earlier one, held by these recordings as they opened, or not over yet. An hour they
    // held is never read again, so without it the hour before every block held would count as not recorded, at this visit and every next.
    const known = new Set([...hoursRead, ...importedHours()]), now = Date.now();
    const holds = (hour: number, inst: string): boolean => footprintHours.has(hour) && (known.has(hour + HOUR) || hour + 2 * HOUR > now || heldHours.get(inst)?.has(hour + HOUR) === true);
    const newCover: CoverRow[] = [];
    const taken = union(tradesRead, -Infinity, Infinity);
    for (const row of clipCoverage(pendingCover, holds, inst => recordStart.get(inst)).flatMap(whole => taken.flatMap(([from, to]) => clipStretch(whole, from, to) ?? []))) {
      const key = `${row.inst}|${row.metric}|${row.from}`, i = coverAt.get(key);
      if (i !== undefined && coverRows[i]!.to >= row.to) continue;
      const stored: CoverRow = { ...row, t: row.to };
      if (i === undefined) { coverAt.set(key, coverRows.length); coverRows.push(stored); } else coverRows[i] = stored;
      newCover.push(stored);
    }
    if (newCover.length) enqueue(['coverage'], tx => { const store = tx.objectStore('coverage'); for (const row of newCover) store.put(row); });
    return { flow: newFlow, liquidations: newLiquidations, oi: newOi, prints: newPrints, footprint: newFootprint, absorption: [...absorbed.values()], coverage: coverageFrom(newCover, -Infinity) };
  };
  const importRows = (incoming: HistoryRows): number => Object.values(joinRows(incoming, null)).reduce((sum, rows: readonly unknown[]) => sum + rows.length, 0);
  const importedHours = (): number[] => coverRows.filter(row => row.metric === IMPORTED && importedMark(row)).map(row => row.from);
  const staleHours = (): number[] => coverRows.filter(row => row.metric === IMPORTED && staleMark(row)).map(row => row.from);
  // Written once what the import queued has been written (or let go), and only when nothing was let go since `since` (`writeEpoch()`
  // before the import): a mark without its rows would keep the hour from being read again.
  const markImported = async (hours: readonly number[], since: number): Promise<void> => {
    if (timer) { clearTimeout(timer); timer = null; }
    await write();
    if (epoch !== since || failed || closed || !canWrite()) return;
    const held = new Set(importedHours()), rows = hours.filter(h => !held.has(h)).map(h => ({ inst: IMPORTED_INST, metric: IMPORTED, from: h, to: h + HOUR, kind: 'live' as const, t: h + HOUR }) satisfies CoverRow);
    if (!rows.length) return;
    enqueue(['coverage'], tx => { const store = tx.objectStore('coverage'); for (const row of rows) store.put(row); });
    await write();
    if (epoch === since) for (const row of rows) { coverAt.set(`${row.inst}|${row.metric}|${row.from}`, coverRows.length); coverRows.push(row); }
  };
  return {
    columns, footprint, prints, flow, absorption, coverage, liquidations, oi, readFrom: from, work: newest?.work ?? 0, heldCoverage: () => coverageFrom(coverRows, -Infinity), importColumns, importRows, lateRows: joinRows, importedHours, staleHours, markImported, writeEpoch: () => epoch,
    flush() { if (timer) clearTimeout(timer); return write(); },
    close() { if (timer) clearTimeout(timer); void write().finally(() => { closed = true; db.close(); }); },
  };
}
