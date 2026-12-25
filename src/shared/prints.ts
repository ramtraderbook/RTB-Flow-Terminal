import type { TradeLike } from './footprint.ts';
import { Loading } from './loading.ts';
import { PrintSums, type PrintSumsAnswer, type SummedPrint } from './print-sums.ts';

/**
 * One large market order (its fills added together, see `orders.ts`): the time of its first fill, the instrument, the taker's side, the
 * volume-weighted price, the USD notional, and for an order of several fills the lowest and highest price it reached and how many fills it
 * took. Prints recorded before orders were rebuilt carry none of the last three.
 */
export interface Print { t: number; id: string; side: 'buy' | 'sell'; price: number; usd: number; lo?: number; hi?: number; n?: number }
/** [time ms, instrument id, 'buy' | 'sell', price, USD notional] and, for an order of several fills, [..., lowest price, highest price, fills]. */
export type WirePrint = [number, string, 'buy' | 'sell', number, number] | [number, string, 'buy' | 'sell', number, number, number, number, number];
/** A print row as the stream takes it: a trade, or a rebuilt order with its span and fill count. */
export type PrintRow = TradeLike & { lo?: unknown; hi?: unknown; fills?: unknown };

/** Whose orders and how large a question is after, beside its smallest size: those under `max` dollars, of the instruments `ids` alone. */
export interface PrintsOnly { max: number; ids: readonly string[] }
const takes = (minUsd: number, only?: PrintsOnly): ((p: Print) => boolean) => {
  const ids = only && new Set(only.ids);
  return p => p.usd >= minUsd && (!only || p.usd < only.max && ids!.has(p.id));
};

/** Smallest trade kept. The browser raises its own floor when it draws or sounds; the server only has to keep what could matter. */
export const PRINT_FLOOR_USD = 25_000;
/** The most prints one answer carries (the largest of its window when more match). */
export const PRINTS_PER_ANSWER = 5_000;
const RETENTION_MS = 7 * 24 * 3_600_000;
/** Newest prints held in memory (older ones stay in SQLite). */
const MEMORY_MAX = 20_000;
const SEEN_MAX = 30_000;
const HOUR = 3_600_000;
/** How long `queryPaced` reads the store before it lets other work run (ms). */
const PACED_TURN_MS = 20;
/** The longest window `queryPaced` reads an hour at a time (the routes ask at most eight days); a longer one is read as `query` reads it. */
const PACED_MAX_MS = 9 * 24 * HOUR;
const immediate = (globalThis as { setImmediate?: (run: () => void) => unknown }).setImmediate;
const nextTurn = (): Promise<void> => new Promise<void>(resolve => { if (immediate) immediate(resolve); else setTimeout(resolve, 0); });
/** The order the largest prints are kept in (`largestPrints`): the larger first, and between equal sizes the newer. */
const largerFirst = (a: Print, b: Print): number => b.usd - a.usd || b.t - a.t;

/** The first index of `rows`, in time order, at or after `t`. */
function firstAt(rows: readonly { t: number }[], t: number): number {
  let lo = 0, hi = rows.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (rows[mid]!.t < t) lo = mid + 1; else hi = mid; }
  return lo;
}

/** Where large trades outlive the process (SQLite on the server, IndexedDB in the browser); loading is synchronous, saving may be queued. */
export interface PrintStore {
  /** The newest `limit` prints since `since`, oldest first. */
  load(since: number, limit: number): Print[];
  save(rows: Print[], expireBefore: number): void;
  /** Prints older than what memory holds, when the store can answer: the `limit` largest in [from, to) from `minUsd`, oldest first. `only`: the largest of those alone. */
  query?(from: number, to: number, minUsd: number, limit: number, only?: PrintsOnly): Print[];
  /**
   * Every print since `since` from `minUsd`, once, in the store's own order (the sums add up in it): what the whale sums are built from when
   * the stream starts, a row at a time (`PrintStream.loading`).
   */
  summed?(since: number, minUsd: number): Iterable<SummedPrint>;
  /** Every print in [from, to), once, in no set order: what the footprint's lists of large orders are filled from (see `FootprintRecorder.fillLists`). */
  eachIn?(from: number, to: number, take: (print: Print) => void): void;
  /** Delete those of the prints saved here (`save`) that `gone` picks; returns them (see `PrintStream.drop`). */
  drop?(gone: (print: Print) => boolean): Print[];
  /** Insert missing prints atomically with exact content deduplication; returns only prints SQLite accepted. */
  insertMissing?(rows: readonly Print[]): Print[];
  close(): void;
}

/** Exact content key used for crash-safe print deduplication during historical backfill. */
export const printContentKey = (p: Pick<Print, 'id' | 't' | 'side' | 'price' | 'usd' | 'lo' | 'hi' | 'n'>): string =>
  `${p.id}|${p.t}|${p.side}|${p.price}|${p.usd}|${p.lo ?? ''}|${p.hi ?? ''}|${p.n ?? ''}`;

/**
 * The `limit` largest of `prints` (in time order), oldest first; the newest win a tie. A window holds far more orders than an answer carries
 * (BTC records 3,000 to 5,000 an hour from $25,000), and the map draws only the largest in view: keeping the newest instead would show the
 * last forty minutes of a day and nothing before them.
 */
export function largestPrints(prints: readonly Print[], limit: number): Print[] {
  if (prints.length <= limit) return [...prints];
  const kept = new Set([...prints].sort(largerFirst).slice(0, limit));
  return prints.filter(p => kept.has(p));
}

export const toWire = (p: Print): WirePrint => p.n !== undefined && p.n > 1 && p.lo !== undefined && p.hi !== undefined ? [p.t, p.id, p.side, p.price, p.usd, p.lo, p.hi, p.n] : [p.t, p.id, p.side, p.price, p.usd];

/** The span and fill count of a row, when it is an order of several fills whose span holds its price; otherwise nothing (a single fill). */
export function spanOf(row: { price: number; lo?: unknown; hi?: unknown; fills?: unknown }): { lo: number; hi: number; n: number } | null {
  const lo = Number(row.lo), hi = Number(row.hi), n = Number(row.fills);
  if (!Number.isInteger(n) || n < 2 || !(lo > 0) || !(hi >= lo) || row.price < lo * (1 - 1e-9) || row.price > hi * (1 + 1e-9)) return null;
  return { lo, hi, n };
}

/**
 * Large trades across all venues, deduplicated by venue trade id, kept for a week so a reload still shows the bubbles and the browser
 * can sound new ones as they arrive. Nothing here decides what is interesting beyond the size floor.
 */
export class PrintStream {
  readonly #recent: Print[] = [];
  readonly #seen = new Map<string, Set<string>>();
  /** Prints loaded from disk by their content, so a trade the feed repeats after a restart is not counted twice. */
  readonly #stored = new Set<string>();
  readonly #fresh: Print[] = [];
  readonly #store: PrintStore | null;
  readonly #retentionMs: number;
  #unsaved: Print[] = [];

  /** The smallest order kept (PRINT_FLOOR_USD; smaller for a coin that trades less than BTC). */
  readonly floorUsd: number;
  /** Whale VWAP sums of the prints held (see print-sums.ts), fed as they arrive and expired with them. */
  readonly sums: PrintSums;
  /**
   * What is left of the store's prints to add to the sums at the start: null when they come from memory; done once the constructor has added
   * them, unless it was told to `defer` (the server adds them in turns, `server/v2/start.mts`). Nothing else is taken until they are added.
   */
  readonly loading: Loading<SummedPrint> | null;

  constructor(store: PrintStore | null = null, protected now: () => number = Date.now, retentionMs: number = RETENTION_MS, floorUsd: number = PRINT_FLOOR_USD, defer = false) {
    this.#store = store; this.#retentionMs = retentionMs; this.floorUsd = floorUsd;
    this.sums = new PrintSums(floorUsd / PRINT_FLOOR_USD);
    if (store) for (const row of store.load(now() - retentionMs, MEMORY_MAX)) { this.#recent.push(row); this.#stored.add(`${row.id}|${row.t}|${row.price}|${row.usd}`); }
    // The sums are built once from everything the store keeps (memory holds only the newest), or from memory when the store cannot walk its rows.
    this.loading = store?.summed ? new Loading(store.summed(now() - retentionMs, this.sums.bands[0]!), print => this.sums.add(print)) : null;
    if (!this.loading) for (const print of this.#recent) this.sums.add(print);
    else if (!defer) this.loading.finish();
  }

  /**
   * Take market orders (or single trades); returns the prints that are new and large enough, oldest first. With `fresh` false (orders
   * recovered from a venue's history) they are kept and asked for like any other, but never handed on as new (`takeFresh`): no bubble
   * appears for them as it arrives and no sound plays.
   */
  ingest(trades: Iterable<PrintRow>, fresh = true): Print[] {
    const added: Print[] = [];
    for (const trade of trades) {
      const id = String(trade.instrumentId ?? ''), key = String(trade.tradeId ?? '');
      const price = Number(trade.price), usd = Number(trade.notionalUsd ?? Number(trade.amount) * price);
      const t = Number(trade.sourceTimestamp ?? trade.receivedAt);
      const side = String(trade.side).toLowerCase();
      if (!id || !key || !(price > 0) || !(usd >= this.floorUsd) || !Number.isFinite(t) || (side !== 'buy' && side !== 'sell')) continue;
      let seen = this.#seen.get(id); if (!seen) { seen = new Set(); this.#seen.set(id, seen); }
      if (seen.has(key)) continue;
      seen.add(key);
      if (seen.size > SEEN_MAX) { const keep = [...seen].slice(-SEEN_MAX / 3); seen.clear(); for (const k of keep) seen.add(k); }
      if (this.#stored.has(`${id}|${t}|${price}|${usd}`)) continue;
      const span = spanOf({ price, lo: trade.lo, hi: trade.hi, fills: trade.fills });
      const print: Print = { t, id, side, price, usd, ...(span ? { lo: span.lo, hi: span.hi, n: span.n } : {}) };
      added.push(print); this.#unsaved.push(print);
    }
    added.sort((a, b) => a.t - b.t);
    for (const print of added) { this.#recent.push(print); if (fresh) this.#fresh.push(print); this.sums.add(print); }
    // Feeds interleave, so keep memory ordered by time (appends are almost always in order already).
    const before = this.#recent[this.#recent.length - added.length - 1];
    if (added.length && before && before.t > added[0]!.t) this.#recent.sort((a, b) => a.t - b.t);
    if (this.#recent.length > MEMORY_MAX) this.#recent.splice(0, this.#recent.length - MEMORY_MAX);
    return added;
  }

  /** Prints added since the last call, for broadcasting. */
  takeFresh(): Print[] { return this.#fresh.splice(0); }

  /**
   * Backfill missing settled prints: persists via transactional `insertMissing` first (preserving distinct same-millisecond orders while
   * deduplicating retries), updates `PrintSums` strictly ONCE for committed prints, inserts into `#recent` only at or after `#recent[0].t`
   * (respecting the disk/RAM query split), and NEVER touches `#fresh` (no live bubble flashes or sounds).
   */
  heal(prints: readonly Print[]): number {
    if (!prints.length) return 0;
    const now = this.now(), open = Math.floor(now / 60_000) * 60_000;
    const safeCutoff = now - this.#retentionMs + 2 * HOUR;
    const unsaved = new Map<string, number>();
    for (const p of this.#unsaved) { const k = printContentKey(p); unsaved.set(k, (unsaved.get(k) ?? 0) + 1); }
    const candidates: Print[] = [];
    for (const p of prints) {
      if (!p.id || !Number.isFinite(p.t) || !(p.price > 0) || !(p.usd >= this.floorUsd) || (p.side !== 'buy' && p.side !== 'sell')) continue;
      if (p.t < safeCutoff || p.t >= open) continue;
      const k = printContentKey(p), have = unsaved.get(k) ?? 0;
      if (have > 0) { unsaved.set(k, have - 1); continue; }
      const span = spanOf({ price: p.price, lo: p.lo, hi: p.hi, fills: p.n });
      candidates.push({ t: p.t, id: p.id, side: p.side, price: p.price, usd: p.usd, ...(span ? { lo: span.lo, hi: span.hi, n: span.n } : {}) });
    }
    if (!candidates.length) return 0;
    candidates.sort((a, b) => a.t - b.t);

    let committed: Print[];
    if (this.#store) {
      if (!this.#store.insertMissing) return 0;
      committed = this.#store.insertMissing(candidates);
    } else {
      const mem = new Map<string, number>();
      for (const p of this.#recent) { const k = printContentKey(p); mem.set(k, (mem.get(k) ?? 0) + 1); }
      committed = [];
      for (const p of candidates) {
        const k = printContentKey(p), have = mem.get(k) ?? 0;
        if (have > 0) { mem.set(k, have - 1); continue; }
        committed.push(p);
      }
    }
    if (!committed.length) return 0;

    let addedToRecent = false;
    const memStart = this.#store ? (this.#recent.length > 0 ? this.#recent[0]!.t : Infinity) : -Infinity;
    for (const p of committed) {
      this.sums.add(p);
      if (p.t >= memStart) { this.#recent.push(p); addedToRecent = true; }
    }
    if (addedToRecent) {
      this.#recent.sort((a, b) => a.t - b.t);
      if (this.#recent.length > MEMORY_MAX) this.#recent.splice(0, this.#recent.length - MEMORY_MAX);
    }
    return committed.length;
  }

  /** How many prints it holds in memory. */
  get rowsHeld(): number { return this.#recent.length; }

  /**
   * Prints recorded elsewhere that came in while this stream runs, in its store already (`DepthRecorder.adopt`): their sums are added, and
   * those of the stretch memory answers for (from its oldest print on) join it. None is handed on as new. How many it took.
   */
  adopt(prints: readonly Print[]): number {
    const from = this.#recent[0]?.t ?? Infinity, cutoff = this.now() - this.#retentionMs, held = new Set<string>();
    const key = (p: Print): string => `${p.id}|${p.t}|${p.price}|${p.usd}`;
    if (prints.some(p => p.t >= from)) for (const p of this.#recent) held.add(key(p));
    let taken = 0, recent = false;
    for (const p of prints) {
      if (p.t < cutoff || !(p.usd >= this.floorUsd) || held.has(key(p))) continue;
      this.sums.add(p); taken++;
      if (p.t >= from) { held.add(key(p)); this.#recent.push(p); recent = true; }
    }
    if (recent) {
      this.#recent.sort((a, b) => a.t - b.t);
      if (this.#recent.length > MEMORY_MAX) this.#recent.splice(0, this.#recent.length - MEMORY_MAX);
    }
    return taken;
  }

  /** Forget the prints this stream took itself (not those adopted) that `gone` picks, in memory, store and sums: a better copy is about to be adopted. */
  drop(gone: (print: Print) => boolean): void {
    const key = (p: Print): string => `${p.id}|${p.t}|${p.price}|${p.usd}`;
    const dropped = new Map([...this.#store?.drop?.(gone) ?? [], ...this.#unsaved.filter(gone)].map(p => [key(p), p]));
    if (!dropped.size) return;
    for (const list of [this.#recent, this.#unsaved, this.#fresh]) { const kept = list.filter(p => !dropped.has(key(p))); list.length = 0; for (const p of kept) list.push(p); }
    for (const p of dropped.values()) this.sums.remove(p);
  }

  /** Prints in [from, to) of at least `minUsd`, oldest first, or `only` some of them; when more than `limit` match, the largest `limit` (see `largestPrints`). */
  query(from: number, to: number, minUsd = this.floorUsd, limit = PRINTS_PER_ANSWER, only?: PrintsOnly): Print[] {
    const out: Print[] = [];
    const memoryStart = this.#recent[0]?.t ?? Infinity;
    if (this.#store?.query && from <= memoryStart) {
      // The store is asked through the millisecond memory begins at: prints share milliseconds, and the ones memory dropped from it
      // are not in memory. Subtract the multiset held in memory at `memoryStart` so distinct identical orders straddling the seam are kept.
      const kept = new Map<string, number>();
      for (const p of this.#recent) {
        if (p.t > memoryStart) break;
        const k = printContentKey(p);
        kept.set(k, (kept.get(k) ?? 0) + 1);
      }
      for (const p of this.#store.query(from, Math.min(to, memoryStart + 1), minUsd, limit, only)) {
        if (p.t === memoryStart) {
          const k = printContentKey(p), have = kept.get(k) ?? 0;
          if (have > 0) { kept.set(k, have - 1); continue; }
        }
        out.push(p);
      }
    }
    // Memory is in time order (`ingest` keeps it so, `flush` cuts from the front), so the window is found by a binary search: walked whole
    // at every question, a week asked a quarter of an hour at a time (the AI door's reads, 672 questions) walked 20,000 prints for each,
    // 0.24 s on a recorder a few hours old instead of 9 ms (2026-12-04).
    const asked = takes(minUsd, only);
    for (let i = firstAt(this.#recent, from); i < this.#recent.length && this.#recent[i]!.t < to; i++) if (asked(this.#recent[i]!)) out.push(this.#recent[i]!);
    return largestPrints(out, limit);
  }

  /**
   * Every print from `minUsd` in the `ms` from each of `starts` (no two of them overlap), in no set order: some of a stretch of days from everywhere in it,
   * in one pass over the store where that hands them all over, and not one for each.
   */
  queryAt(starts: readonly number[], ms: number, minUsd = this.floorUsd): Print[] {
    const at = [...starts].sort((a, b) => a - b), from = at[0];
    if (from === undefined) return [];
    const end = at[at.length - 1]! + ms, memoryStart = this.#recent[0]?.t ?? Infinity, out: Print[] = [];
    if (!this.#store?.eachIn) return at.flatMap(t => this.query(t, t + ms, minUsd));
    const take = (p: Print): void => {
      if (!(p.usd >= minUsd)) return;
      let lo = 0, hi = at.length;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (at[mid]! <= p.t) lo = mid + 1; else hi = mid; }
      if (lo && p.t < at[lo - 1]! + ms) out.push(p);
    };
    if (from < memoryStart) this.#store.eachIn(from, Math.min(end, memoryStart), take);
    for (let i = firstAt(this.#recent, from); i < this.#recent.length && this.#recent[i]!.t < end; i++) take(this.#recent[i]!);
    return out;
  }

  /**
   * `query`'s answer, with the store read an hour at a time and other work let run between turns (`pause`): eight days of a busy store read in
   * one go held a server's loop 2 s, and every answer it owed waited (2026-12-05). Memory's part is taken first, as `query` takes it, so prints
   * memory lets go of while the store reads are neither lost nor counted twice. The hours are read newest first, each from the smallest print
   * of the `limit` largest found so far once there are that many (no smaller one can be kept), so most hours hand over few rows. Between
   * prints of the same size and time, the one kept at the limit may be another.
   */
  async queryPaced(from: number, to: number, minUsd = this.floorUsd, limit = PRINTS_PER_ANSWER, pause: () => Promise<void> = nextTurn, only?: PrintsOnly): Promise<Print[]> {
    const entered = performance.now(), store = this.#store, memoryStart = this.#recent[0]?.t ?? Infinity, end = Math.min(to, memoryStart + 1);
    if (!store?.query || from > memoryStart || !(end - from <= PACED_MAX_MS) || !(limit >= 1)) return this.query(from, to, minUsd, limit, only);
    const kept = new Map<string, number>(), recent: Print[] = [];
    for (const p of this.#recent) {
      if (p.t > memoryStart) break;
      const k = printContentKey(p);
      kept.set(k, (kept.get(k) ?? 0) + 1);
    }
    const asked = takes(minUsd, only);
    for (const p of this.#recent) if (p.t >= from && p.t < to && asked(p)) recent.push(p);
    // Each stored print's place in the store's answers (an hour's in time order, then the hour before): prints of one time keep it.
    const order = new Map<Print, number>();
    // No stored print smaller than the `limit` largest memory holds of the window can be kept: the floor starts there when memory has that many.
    let stored: Print[] = [], floor = recent.length >= limit ? Math.max(minUsd, recent.map(p => p.usd).sort((a, b) => b - a)[limit - 1]!) : minUsd, turn = entered;
    for (let hourEnd = end; hourEnd > from;) {
      const hourFrom = Math.max(from, (Math.ceil(hourEnd / HOUR) - 1) * HOUR);
      for (const p of store.query(hourFrom, hourEnd, floor, limit, only)) {
        if (p.t === memoryStart) {
          const k = printContentKey(p), have = kept.get(k) ?? 0;
          if (have > 0) { kept.set(k, have - 1); continue; }
        }
        order.set(p, order.size); stored.push(p);
      }
      // Cut once twice as many are held, so the hours do not each sort what is held; the prints let go leave `order` too.
      if (stored.length >= 2 * limit) {
        stored.sort(largerFirst);
        for (let i = limit; i < stored.length; i++) order.delete(stored[i]!);
        stored.length = limit; floor = Math.max(minUsd, stored[limit - 1]!.usd);
      }
      hourEnd = hourFrom;
      if (hourEnd > from && performance.now() - turn > PACED_TURN_MS) { await pause(); turn = performance.now(); }
    }
    return largestPrints([...stored.sort((a, b) => a.t - b.t || order.get(a)! - order.get(b)!), ...recent], limit);
  }

  /**
   * Every print in [from, to), each once: from the store when it can walk a stretch (it holds the whole retention), else from memory (the
   * newest MEMORY_MAX). Prints not yet written are in memory, so a stretch reaching into them is walked there too.
   */
  eachIn(from: number, to: number, take: (print: Print) => void): void {
    const firstUnsaved = this.#unsaved.reduce((a, p) => Math.min(a, p.t), Infinity), store = this.#store;
    if (store?.eachIn) {
      const seen = new Set<string>();
      store.eachIn(from, to, p => { seen.add(`${p.id}|${p.t}|${p.price}|${p.usd}`); take(p); });
      if (to > firstUnsaved) for (const p of this.#unsaved) if (p.t >= from && p.t < to && !seen.has(`${p.id}|${p.t}|${p.price}|${p.usd}`)) take(p);
      return;
    }
    for (const p of this.#recent) if (p.t >= from && p.t < to) take(p);
  }

  /** The whale sums of `ids` in [from, to) from the size band at `minUsd` up, in steps of `stepMs` (null for a size that is not a band's edge). */
  printSums(ids: readonly string[], from: number, to: number, minUsd: number, stepMs: number): PrintSumsAnswer | null { return this.sums.query(ids, from, to, minUsd, stepMs); }

  /** Write what has not been saved and drop expired rows, from memory as well as from the store. */
  flush(): void {
    const cutoff = this.now() - this.#retentionMs;
    this.sums.expire(cutoff);
    let expired = 0; while (expired < this.#recent.length && this.#recent[expired]!.t < cutoff) expired++;
    if (expired) this.#recent.splice(0, expired);
    const store = this.#store; if (!store) { this.#unsaved = []; return; }
    store.save(this.#unsaved, cutoff); this.#unsaved = [];
  }
  close(): void { this.flush(); this.#store?.close(); }
}
