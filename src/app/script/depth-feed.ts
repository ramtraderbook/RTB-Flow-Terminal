import type { Hub } from '../hub.ts';
import type { AppState } from '../store.ts';
import type { ColumnSet } from '../../shared/columns.ts';
import { BROWSER_RETENTION_MS, COLUMN_MS, RETENTION_MS } from '../../shared/recorder.ts';
import { settledBefore } from '../column-holds.ts';
import { marketInfo, type MarketInfo } from './inputs.ts';
import { TIMEFRAMES } from '../../shared/series.ts';
import { binsKept, keptWindows, type DepthBook, type DepthMessage, type DepthTag, type Window } from './depth.ts';

/**
 * The page's side of the scripts' order book (`depth.ts`): the recorded windows at the chart's timeframe of every book the heat map adds up
 * (the live books, `state.levels`), over the candles' span as far back as the source keeps them (at most the newest `MAX_WINDOWS`), read
 * from the source (its columns at a step of the timeframe, each window's book at its close: one window a candle; a source from before that
 * answers each one averaged over it, `closeMode`) and kept up to date: a book that appears
 * is read whole, one gone for a few seconds is dropped, candles loaded further back are read when they come, and the windows that can still
 * change (from the source's settle mark at the last read on: the candle under way, and the last ones until they settle) are read again every
 * 30 s and as each candle starts. One read at a time for the timeframe on screen; a read for one left behind stops at its next answer, and
 * the new one does not wait for it. What was held for the last few timeframes is kept for a return, here and in the worker, so a switch back
 * has its depth at once and sends nothing.
 *
 * Each timeframe's depth (an era) has its own revision, from one counter, so no revision is ever used twice. Every change is a message
 * (`DepthMessage`) that says the revision it builds on; `deliver` posts a host what its worker lacks of the timeframe on screen: the
 * messages since the revision it has, when they are all still kept, else everything (a worker started since, one far behind, a timeframe
 * it never had).
 */

/** How often the windows that can still change are read again, and how long a book may be gone before it is dropped (venues reconnect). */
const REFRESH_MS = 30_000, DROP_AFTER_MS = 5_000;
/**
 * In a book's first two minutes, while it holds no window, it (only it) is asked again this often: a page that has just started recording
 * (the browser's source), or a venue just switched on, has nothing for it at first, and waiting the full refresh left the bands without it
 * for half a minute. A book its source never records costs a small question every 3 s for those two minutes.
 */
const UNANSWERED_REFRESH_MS = 3_000, UNANSWERED_FOR_MS = 120_000;
/**
 * How long a failed read waits before it is tried again (a server that errors is not asked on every run), and how long an answer is waited
 * for before the read counts as failed (a request that never ends would otherwise hold every later read of the timeframe; a busy server took
 * 100 s for one on 2026-10-29).
 */
const RETRY_MS = 5_000, READ_TIMEOUT_MS = 150_000;
/**
 * How many messages are kept for a host a few behind, and how many bins they may hold together (about 24 MB, on top of the windows held:
 * a message carries a copy of its own, and it goes once 32 more changes came or the timeframe changed): one further behind gets everything,
 * and a message larger than that alone is not kept (a read's chunks are sized to stay well under it).
 */
const LOG = 32, LOG_BINS = 2_000_000;
/**
 * Windows a read asks for at once, the newest first so the bands start at the chart's right edge and fill in back in time: a few at first,
 * so the first answer comes at once, then four times as many each time, but no more than about `CHUNK_BINS` bins of all the books together
 * by what the last answer held a window (a quiet server merges a hundred windows of a dozen books in about 0.1 s; 2026-10-29).
 */
const FIRST_CHUNK = 24, MAX_CHUNK = 384, CHUNK_BINS = 1_000_000;
/** How many of the newest candles have their depth read: a window holds about 200 bins a book (2026-10-29), so 24 books take some 58 MB. */
export const MAX_WINDOWS = 1_000;
/**
 * How many other timeframes' depth is kept for a return, and how many bins all of them may hold together: about 48 MB on a server's source,
 * 12 MB in a browser's, which may be a phone's (its own recording, a day of a dozen books or so, also holds much less).
 */
const KEPT_ERAS = 3, KEPT_BINS = 4_000_000, KEPT_BINS_BROWSER = 1_000_000;

/**
 * One book: its windows, its grid (0 while it has answered nothing), whether they are its books at the candles' close (else averages: a source
 * from before), how far back it has been read (windows from there on are held), and when it was first asked for.
 */
interface Held { info: MarketInfo; step: number; close: boolean; windows: Map<number, Window>; readFrom: number; bornAt: number }
/** What is held for one timeframe. */
interface Era {
  books: Map<string, Held>;
  /** Books dropped while a read may still answer for them: that answer does not bring them back (one listed again is read anew). */
  dropped: Set<string>;
  /** Where the windows kept begin: older ones are let go, in the worker too (`keepFrom`). */
  keepFrom: number;
  /** The windows from here on may still have changed (they had not settled when last read); when they were last read, and the candle then. */
  settledTo: number; tailAt: number; forming: number;
  /** When the books that hold nothing yet were last asked again (`UNANSWERED_REFRESH_MS`). */
  reaskAt: number;
  /** Its revision, and the changes a host a few behind may lack (none while the timeframe is not on screen: it does not change then). */
  revision: number; log: DepthMessage[];
}
const newEra = (revision: number): Era => ({ books: new Map(), dropped: new Set(), keepFrom: -Infinity, settledTo: Infinity, tailAt: 0, forming: 0, reaskAt: 0, revision, log: [] });
/** The bins an era keeps alive (its windows' copies, each once: `binsKept`). */
const binsOf = (era: Era): number => { const seen = new Set<ArrayBufferLike>(); let n = 0; for (const h of era.books.values()) n += binsKept(h.windows.values(), seen); return n; };
const binsIn = (msg: DepthMessage): number => { let n = 0; for (const b of msg.books) n += b.bins.length; return n; };
/** What a host's worker was last sent: which worker, and the revision of each timeframe it holds. */
interface Sent { generation: number; revisions: Map<string, number> }
/**
 * Whether a book's answer is its book at each window's close (`at`, the minute each window is of, a minute inside its window: true), or its
 * averages (no `at`, a source from before: false); null where `at` says neither, which is no answer.
 */
export function closeMode(set: ColumnSet, tf: number): boolean | null {
  const at = set.at;
  if (at === undefined) return false;
  if (!Array.isArray(at) || at.length !== set.times.length) return null;
  for (let i = 0; i < at.length; i++) {
    const m = at[i]!, t = set.times[i]!;
    if (!Number.isSafeInteger(m) || m % COLUMN_MS !== 0 || m < t || m >= t + Math.max(tf, COLUMN_MS)) return null;
  }
  return true;
}

/** What `deliver` posts to: a script host (`host.ts ScriptHost`). `transfer` lists buffers the message alone holds, handed over rather than copied. */
export interface DepthPort { readonly generation: number; post(message: DepthMessage, transfer?: ArrayBuffer[]): void }

export class DepthFeed {
  #key = '';
  /** The one revision counter of every era. */
  #counter = 0;
  #era = newEra(0);
  /** Other timeframes' eras, the one left longest ago first. */
  readonly #kept = new Map<string, Era>();
  /** Books held that the page no longer lists, since when. */
  readonly #gone = new Map<string, number>();
  readonly #sent = new WeakMap<DepthPort, Sent>();
  /** The read under way, and when a failed one may be tried again (on the clock `sync` is given). */
  #reading: { key: string } | null = null;
  #retryAt = 0;

  constructor(private hub: Hub, private changed: () => void, private readTimeoutMs = READ_TIMEOUT_MS) {}

  /**
   * The recording has more of the windows before `to` than it answered (hours of the recorded history that came in late): they are read again
   * from there back, the newest first as ever, and used as held until then.
   */
  again(to: number): void {
    this.#late++;
    for (const [key, era] of [[this.#key, this.#era] as const, ...this.#kept]) {
      const tf = TIMEFRAMES[key]; if (!tf) continue;
      for (const held of era.books.values()) held.readFrom = Math.max(held.readFrom, Math.ceil(to / tf) * tf);
    }
  }
  /** Counts the times that happened: an answer asked for before one does not count as having read those windows. */
  #late = 0;

  /** The revision a run reads, for the timeframe it is for; null while nothing has been asked. */
  get tag(): DepthTag | null { return this.#key ? { key: this.#key, revision: this.#era.revision } : null; }

  /** The bins the page's depth keeps alive in its windows, every timeframe's together (each copy once), for diagnostics and tests. */
  get binsKept(): number { const seen = new Set<ArrayBufferLike>(); let n = 0; for (const era of [this.#era, ...this.#kept.values()]) for (const h of era.books.values()) n += binsKept(h.windows.values(), seen); return n; }

  /**
   * Keep the order book of the candles starting at `starts` (oldest first) for the timeframe on screen, starting what is due to be read; the
   * tag a run reads now.
   */
  sync(state: AppState, starts: Float64Array, tf: number, now = Date.now()): DepthTag | null {
    if (!starts.length) return this.tag;
    const key = state.timeframe;
    if (key !== this.#key) this.#switch(key);
    const era = this.#era, ids = state.levels?.books.map(b => b.id) ?? [];
    const listed = new Set(ids), drop: string[] = [];
    for (const id of listed) era.dropped.delete(id);
    for (const id of era.books.keys()) {
      if (listed.has(id)) { this.#gone.delete(id); continue; }
      const since = this.#gone.get(id);
      if (since === undefined) this.#gone.set(id, now); else if (now - since >= DROP_AFTER_MS) drop.push(id);
    }
    const retention = this.hub.source.kind === 'browser' ? BROWSER_RETENTION_MS : RETENTION_MS;
    const forming = Math.floor(now / tf) * tf, from = Math.max(starts[0]!, Math.floor((now - retention) / tf) * tf, forming - (MAX_WINDOWS - 1) * tf);
    // Windows older than the candles (as the series moves on) are let go, here and in the worker; candles loaded further back are kept.
    const keepFrom = from - tf;
    if (keepFrom < era.keepFrom) era.keepFrom = keepFrom;
    if (drop.length || keepFrom > era.keepFrom + tf * 8) {
      for (const id of drop) { era.books.delete(id); era.dropped.add(id); this.#gone.delete(id); }
      if (keepFrom > era.keepFrom) {
        era.keepFrom = keepFrom;
        for (const h of era.books.values()) { for (const t of [...h.windows.keys()]) if (t < keepFrom) h.windows.delete(t); h.readFrom = Math.max(h.readFrom, keepFrom); }
      }
      this.#change(era, key, { books: [], drop, keepFrom: era.keepFrom });
    }
    if (this.#reading?.key === key || now < this.#retryAt) return this.tag;
    // The books not read as far back as the candles (new ones: not at all), those read least far first; then the windows that can still change.
    let top = -Infinity;
    for (const id of ids) { const r = era.books.get(id)?.readFrom ?? Infinity; if (r > from && r > top) top = r; }
    if (top > -Infinity) {
      const group = ids.filter(id => (era.books.get(id)?.readFrom ?? Infinity) === top);
      if (!era.books.size) { era.settledTo = Math.min(settledBefore(now, tf), forming); era.tailAt = now; era.forming = forming; era.reaskAt = now; }
      void this.#read(key, era, state, group, from, Math.min(top, forming + tf), tf, true, now);
    } else if (era.books.size && (now - era.tailAt >= REFRESH_MS || forming !== era.forming)) {
      const since = Math.max(from, era.settledTo);
      era.settledTo = Math.min(settledBefore(now, tf), forming); era.tailAt = now; era.forming = forming;
      void this.#read(key, era, state, [...era.books.keys()], since, forming + tf, tf, false, now).then(ok => { if (!ok) era.settledTo = Math.min(era.settledTo, since); });
    } else if (now - era.reaskAt >= UNANSWERED_REFRESH_MS) {
      // The books that hold no window yet, first asked for between a few seconds and two minutes ago, over the windows that can still have
      // changed: what they recorded since.
      const unanswered = ids.filter(id => { const h = era.books.get(id); return !!h && !h.windows.size && now - h.bornAt >= UNANSWERED_REFRESH_MS && now - h.bornAt < UNANSWERED_FOR_MS; });
      if (unanswered.length) { era.reaskAt = now; void this.#read(key, era, state, unanswered, Math.max(from, era.settledTo), forming + tf, tf, false, now); }
    }
    return this.tag;
  }

  /** Post `port` what its worker lacks of the timeframe on screen: the changes since the revision it has, or everything. */
  deliver(port: DepthPort): void {
    if (!this.#key) return;
    const era = this.#era;
    let sent = this.#sent.get(port);
    if (!sent || sent.generation !== port.generation) { sent = { generation: port.generation, revisions: new Map() }; this.#sent.set(port, sent); }
    const seen = sent.revisions.get(this.#key);
    if (seen !== era.revision) {
      const since = seen === undefined ? [] : era.log.filter(m => m.revision > seen);
      if (since.length && since[0]!.prev === seen && since[since.length - 1]!.revision === era.revision) for (const m of since) port.post(m);
      else { const whole = this.#whole(); port.post(whole, buffersOf(whole)); }
    }
    // A post may have started the worker: what is recorded is for the one that has it now.
    if (sent.generation !== port.generation) { sent.generation = port.generation; sent.revisions.clear(); }
    sent.revisions.set(this.#key, era.revision);
  }

  /** The next delivery to `port` sends everything (its worker said it did not hold what a run was told of). */
  forget(port: DepthPort): void { this.#sent.delete(port); }

  /** The timeframes whose depth the page keeps: a worker lets go of the others. */
  #keys(): string[] { return [this.#key, ...this.#kept.keys()]; }

  /**
   * Another timeframe: what was held for this one is kept for a return (the few left most recently, as far as `KEPT_BINS` allows), and the
   * new one's, when kept, comes back, at the revision it had (a worker that holds it then needs nothing).
   */
  #switch(key: string): void {
    if (this.#key) { const old = this.#era; old.log = []; if (old.books.size) this.#kept.set(this.#key, old); }
    this.#era = this.#kept.get(key) ?? newEra(++this.#counter);
    this.#kept.delete(key);
    let bins = 0;
    for (const era of this.#kept.values()) bins += binsOf(era);
    for (const [k, era] of this.#kept) {
      if (this.#kept.size <= KEPT_ERAS && bins <= (this.hub.source.kind === 'browser' ? KEPT_BINS_BROWSER : KEPT_BINS)) break;
      bins -= binsOf(era); this.#kept.delete(k);
    }
    this.#key = key; this.#gone.clear();
  }

  /** One change of the era on screen, as the message hosts are sent: it builds on the era's revision and gives it the next one. */
  #change(era: Era, key: string, change: Pick<DepthMessage, 'books' | 'drop' | 'keepFrom'>): void {
    const msg: DepthMessage = { t: 'depth', key, revision: ++this.#counter, prev: era.revision, reset: false, ...change, keys: this.#keys() };
    era.revision = msg.revision;
    const size = binsIn(msg);
    if (size > LOG_BINS) { era.log = []; return; }
    era.log.push(msg);
    let bins = 0;
    for (const m of era.log) bins += binsIn(m);
    while (era.log.length > 1 && (era.log.length > LOG || bins > LOG_BINS)) bins -= binsIn(era.log.shift()!);
  }

  /** Everything held of the era on screen, as one message that starts the worker's depth of it again (its arrays its own: they are handed over). */
  #whole(): DepthMessage {
    const books: DepthBook[] = [];
    for (const [id, h] of this.#era.books) {
      if (!(h.step > 0)) continue;
      const times = [...h.windows.keys()].sort((a, b) => a - b), counts = times.map(t => h.windows.get(t)!.bins.length);
      const total = counts.reduce((s, n) => s + n, 0), bins = new Int32Array(total), bid = new Float32Array(total), ask = new Float32Array(total);
      let at = 0;
      for (const t of times) { const w = h.windows.get(t)!; bins.set(w.bins, at); bid.set(w.bid, at); ask.set(w.ask, at); at += w.bins.length; }
      books.push({ id, info: h.info, step: h.step, close: h.close, from: -Infinity, to: Infinity, times, counts, bins, bid, ask });
    }
    return { t: 'depth', key: this.#key, revision: this.#era.revision, prev: -1, reset: true, books, drop: [], keepFrom: this.#era.keepFrom, keys: this.#keys() };
  }

  /**
   * Read `ids`' windows over [from, to) at step `tf`, the newest first: `FIRST_CHUNK` windows, then more each time (see `CHUNK_BINS`), every
   * book in one question (a source splits it into requests of a dozen and asks them at once). Each answer is a message of its own, which
   * replaces exactly the windows it was asked for; a book asked for is held from then on, answered or not (one with nothing recorded is not
   * asked for again on every run), unless it was dropped meanwhile. A read `back` (books not read as far back as the candles) moves each
   * book's `readFrom` back with every answer that joins the windows it holds (no further than those kept), so one that stops (another
   * timeframe, a failure, windows let go meanwhile) goes on from there the next time. The page keeps each book's windows as `keptWindows`
   * copies them and the message a copy of the book's answer, so no answer's buffer, which holds every book asked for, outlives what is kept
   * of it. Whether every answer came.
   */
  async #read(key: string, era: Era, state: AppState, ids: string[], from: number, to: number, tf: number, back: boolean, now: number): Promise<boolean> {
    if (!(to > from)) return true;
    const mine = { key }, asked = new Set(ids), started = Date.now();
    // Books found on another grid during this read: read again whole by the next one, so no later answer of this one counts them as read.
    const regridded = new Set<string>();
    this.#reading = mine;
    let ok = false;
    try {
      for (let end = to, chunk = FIRST_CHUNK; end > from;) {
        const start = Math.max(from, end - chunk * tf), known = this.#late;
        let sets: ColumnSet[], timer: ReturnType<typeof setTimeout> | undefined;
        try {
          const late = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), this.readTimeoutMs); });
          sets = (await Promise.race([this.hub.source.columns(ids, start, end, tf, true), late])).instruments;
          // A book whose answer says neither closes nor averages fails the read: never taken as either, its windows kept.
          if (sets.some(set => asked.has(set.id) && closeMode(set, tf) === null)) throw new Error('malformed answer');
        } catch {
          // Tried again after the wait, counted from when it failed (a timeout fails long after the read began).
          if (this.#reading === mine) this.#retryAt = now + (Date.now() - started) + RETRY_MS;
          return false;
        } finally { clearTimeout(timer); }
        // A read started since (for another timeframe, or this one again after it), or another timeframe on screen: this one stops here.
        if (this.#reading !== mine || key !== this.#key) return false;
        const books: DepthBook[] = [], answered = new Set<string>();
        let bins = 0;
        for (const set of sets) {
          if (!asked.has(set.id) || era.dropped.has(set.id) || !(set.step > 0) || answered.has(set.id)) continue;
          answered.add(set.id);
          let held = era.books.get(set.id);
          const close = closeMode(set, tf) === true;
          // A book recorded on another grid than the one held (a source started again): what was held of it is of the old grid, and goes, and
          // it is read again whole, on the new one; so does one whose windows changed from averages to closes (a server updated under the
          // page), never held as a mix of the two. One that had answered nothing has no grid yet: its first answer is not another grid.
          const regrid = !!held && (held.step !== set.step || (held.step > 0 && held.close !== close)), anew = regrid && held!.step > 0;
          if (!held || regrid) { held = { info: marketInfo(state.markets, set.id), step: set.step, close, windows: new Map(), readFrom: anew ? Infinity : held?.readFrom ?? Infinity, bornAt: held?.bornAt ?? now }; era.books.set(set.id, held); }
          // The market's description as the page knows it now (the markets may have been listed after the book's first answer).
          else held.info = marketInfo(state.markets, set.id);
          if (anew) regridded.add(set.id);
          const [a, b] = regrid ? [-Infinity, Infinity] : [start, end];
          for (const t of [...held.windows.keys()]) if (t >= a && t < b) held.windows.delete(t);
          for (const [t, w] of keptWindows(set.times, set.counts, set.bins, set.bid, set.ask, t => t >= start && t < end && t >= era.keepFrom)) held.windows.set(t, w);
          bins += set.bins.length;
          // The message holds a copy of the book's answer of its own (the answer's buffer holds every book asked for).
          books.push({ id: set.id, info: held.info, step: set.step, close, from: a, to: b, times: set.times, counts: set.counts, bins: set.bins.slice(), bid: set.bid.slice(), ask: set.ask.slice() });
        }
        for (const id of ids) {
          if (era.dropped.has(id)) continue;
          let held = era.books.get(id);
          if (!held) { held = { info: marketInfo(state.markets, id), step: 0, close: false, windows: new Map(), readFrom: Infinity, bornAt: now }; era.books.set(id, held); }
          // The windows from `start` on are held only where this answer joins those held before it (a read under way while old windows were
          // let go, or past a gap, leaves the windows below it to the next read).
          if (back && known === this.#late && !regridded.has(id) && end >= Math.min(held.readFrom, to)) held.readFrom = Math.min(held.readFrom, Math.max(start, era.keepFrom));
          // A book held and asked for that answered nothing has no windows over [start, end) any more.
          if (answered.has(id) || !held.windows.size) continue;
          for (const t of [...held.windows.keys()]) if (t >= start && t < end) held.windows.delete(t);
          books.push({ id, info: held.info, step: held.step, close: held.close, from: start, to: end, times: [], counts: [], bins: new Int32Array(0), bid: new Float32Array(0), ask: new Float32Array(0) });
        }
        if (books.length) { this.#change(era, key, { books, drop: [] , keepFrom: era.keepFrom }); this.changed(); }
        // The next chunk: four times as many windows, within what the bins a window of this answer allow.
        const windows = Math.max(1, Math.round((end - start) / tf)), perWindow = bins / windows;
        chunk = Math.max(FIRST_CHUNK, Math.min(MAX_CHUNK, chunk * 4, perWindow > 0 ? Math.floor(CHUNK_BINS / perWindow) : MAX_CHUNK));
        end = start;
      }
      ok = true;
      return true;
    } finally {
      // What is left to read after a read back (another group of books, candles loaded meanwhile) is looked for at the next run, now rather than
      // at the pane's refresh; a read of the last windows that changed nothing asks for no run (each change asked for one already).
      if (this.#reading === mine) { this.#reading = null; if (ok && back) this.changed(); }
    }
  }
}

/** The buffers of a message's arrays, each once (a whole message's are its own). */
function buffersOf(msg: DepthMessage): ArrayBuffer[] {
  const out = new Set<ArrayBuffer>();
  for (const b of msg.books) for (const a of [b.bins, b.bid, b.ask]) if (a.buffer instanceof ArrayBuffer) out.add(a.buffer);
  return [...out];
}
