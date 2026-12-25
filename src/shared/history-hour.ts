import { COLUMN_MS, type Column } from './recorder.ts';
import type { FlowMinuteRow } from './flow.ts';
import type { Liquidation } from './liquidations.ts';
import type { Print } from './prints.ts';
import { coveredMs, union, type CoverageRow, type SeamTrade } from './coverage.ts';
import type { OiReading } from './engine.ts';
import { hyperliquidOneSide } from './oi-sides.ts';
import { SIZE_EDGES, STATS_VERSION, listFits, type FootprintMinuteRow, type StoredBin, type TradeStats } from './footprint.ts';
import { SAME_VOLUME } from './recording-merge.ts';
import type { AbsorptionGroup, AbsorptionMinute, AbsorptionStep } from './absorption.ts';

/**
 * Pure binary codec and planning helpers for `hlm-history` hour files (`m1/<hour>.bin`), shared between the browser's history import
 * (`app/browser/history-import.ts`) and the local server's SQLite self-healer (`server/v2/heal-worker.mts`, `server/v2/healer.mts`).
 * Zero DOM globals and zero imports outside `src/shared/`.
 */

/** The other recordings an hour file holds (hlm-history's rows.rs), as the stores keep them. */
export interface HistoryRows {
  flow: FlowMinuteRow[]; liquidations: Liquidation[]; oi: OiReading[]; prints: Print[]; coverage: CoverageRow[];
  footprint: FootprintMinuteRow[]; absorption: AbsorptionGroup[]; absorptionMinutes: AbsorptionMinute[];
  /** The hour of the file they came from (null: none). */
  hour: number | null;
  /** Over which of its trades were taken (`within`; not said: the whole hour): no more of the hour counts as recorded by them. */
  read?: { from: number; to: number };
}
export const noRows = (): HistoryRows => ({ flow: [], liquidations: [], oi: [], prints: [], coverage: [], footprint: [], absorption: [], absorptionMinutes: [], hour: null });
const finite = (...v: number[]): boolean => v.every(Number.isFinite);

export const HOUR_MS = 3_600_000;
/** An hour whose minutes the page already holds this share of, for every book the service records, is not read. */
const COVERED = 0.95;
/** A minute counts as held from this many samples (of twelve). */
const HELD_SAMPLES = 6;

/** One minute of one book, with the grid step it lies on. */
export interface HistoryColumn { inst: string; step: number; column: Column }
/**
 * What the service says it has: finished hours from `first` to `last` (null when none), the open hour, each book's grid step, and the
 * instruments whose trade side it records (`trades`: for a coin it records no books of, the only ones).
 */
export interface HistoryLatest {
  v: 1; coin: string; first: number | null; last: number | null; open: number | null; steps: Record<string, number>; trades?: string[]; tiles?: unknown;
  /** The open hour's closed pieces (hlm-history from 2026-11-11, `openHourParts`): `n` of them ready, cut every `ms` at the earliest. */
  pieces?: { v: 1; ms: number; n: number };
}

/**
 * The records that are nearly all of what an hour costs to hold (`hourWork`), each stamped with its own time right after its instrument id:
 * its large trades (5) and its footprint minutes (7, 11).
 */
const HEAVY_KINDS: ReadonlySet<number> = new Set([5, 7, 11]);
/** Its stretches of trade coverage, which say those trades are held: cut where they are. */
const TRADE_STRETCH = 6;

/**
 * An hour file's columns (layout in hlm-history's store.rs: a 16-byte header `HLMC`, version 1, the hour; then length-prefixed records), or
 * null for a file that is not one. A record cut short at the end (the open hour, read while it is written) ends the list; a record that is
 * whole but does not hold a sane minute (of this hour, bins ascending, amounts finite and not negative) is left out, the rest kept.
 * `tradesFrom`: its footprint minutes and large trades only from then on (`HEAVY_KINDS`, `tradesCut`), skipped before it unread, and its
 * stretches of trade coverage cut there as `within` cuts them; `Infinity` takes the hour light, its books and cheap records alone.
 */
export function decodeHour(buffer: ArrayBuffer, tradesFrom = -Infinity, strict = false): { hour: number; columns: HistoryColumn[]; rows: HistoryRows } | null {
  const view = new DataView(buffer), size = buffer.byteLength;
  if (size < 16 || view.getUint32(0, false) !== 0x484c4d43 || view.getUint16(4, true) !== 1) return null;
  const hour = Number(view.getBigInt64(8, true)), text = names(new TextDecoder()), columns: HistoryColumn[] = [], rows = noRows();
  // Where each large trade and footprint minute taken stood in the file (record offsets), for `fillListsFromPrints`.
  const printAt: number[] = [], footprintAt: number[] = [];
  let at = 16;
  for (; at + 4 <= size;) {
    const length = view.getUint32(at, true), end = at + 4 + length;
    // The smallest record is 31 bytes (kind, id length, a one-letter id, time, samples, step, count, tracker samples): a shorter length is
    // not a record boundary (a zero-filled tail after a crash), and nothing after it can be trusted.
    if (end > size || length < 31) {
      if (strict) return null;
      break;
    }
    const kind = view.getUint8(at + 4);
    if (kind === 1) { const column = record(view, buffer, text, at + 4, end, hour); if (column) columns.push(column); }
    else if (!(tradesFrom > -Infinity && HEAVY_KINDS.has(kind) && !(stampOf(view, at, end) >= tradesFrom))) {
      const prints = rows.prints.length, footprints = rows.footprint.length, stretches = rows.coverage.length;
      other(view, buffer, text, at + 4, end, rows);
      if (rows.prints.length > prints) printAt.push(at);
      if (rows.footprint.length > footprints) footprintAt.push(at);
      if (kind === TRADE_STRETCH && tradesFrom > -Infinity && rows.coverage.length > stretches) {
        const cut = clipStretch(rows.coverage.pop()!, tradesFrom, Infinity);
        if (cut) rows.coverage.push(cut);
      }
    }
    at = end;
  }
  if (strict && at !== size) return null;
  fillListsFromPrints(rows, printAt, footprintAt);
  rows.hour = hour;
  return { hour, columns, rows };
}

/** How a file's names are read: `decode` the bytes of a name, the same string for the same bytes (`names`). */
interface Names { decode(bytes: Uint8Array): string }
/**
 * Instrument ids read once each: a file names the same few dozen instruments over and over (every large trade carries its venue's, 88,000 of
 * them in an hour of 2026-12-03), and a string decoded for each record was kept with every row taken.
 */
function names(text: TextDecoder): Names {
  const seen = new Map<string, string>();
  return {
    decode(bytes: Uint8Array): string {
      const key = String.fromCharCode.apply(null, bytes as unknown as number[]);
      let name = seen.get(key);
      if (name === undefined) { name = text.decode(bytes); seen.set(key, name); }
      return name;
    },
  };
}

/** The time a heavy record stands at (`HEAVY_KINDS`: right after its instrument id), or NaN where the record is too short to say. */
function stampOf(view: DataView, at: number, end: number): number {
  const idLength = view.getUint8(at + 5), p = at + 6 + idLength;
  return p + 8 <= end ? Number(view.getBigInt64(p, true)) : NaN;
}

/** The work one record is (`hourWork`): a large trade one, a footprint minute its rows (after its time and step, its count of rows). */
function workOf(view: DataView, at: number, end: number, kind: number): number {
  if (kind === 5) return 1;
  const p = at + 6 + view.getUint8(at + 5);
  return (kind === 7 || kind === 11) && p + 20 <= end ? view.getUint32(p + 16, true) : 0;
}

/**
 * The work an hour file brings, counted as `HISTORY_WORK` counts it (app/history-window.ts): its footprint rows and its large trades, from the
 * records' own headers, without reading them. A record cut short ends the count, as it ends `decodeHour`.
 */
export function hourWork(buffer: ArrayBuffer): number {
  const view = new DataView(buffer), size = buffer.byteLength;
  if (size < 16 || view.getUint32(0, false) !== 0x484c4d43 || view.getUint16(4, true) !== 1) return 0;
  let work = 0;
  for (let at = 16; at + 4 <= size;) {
    const length = view.getUint32(at, true), end = at + 4 + length;
    if (end > size || length < 31) break;
    const kind = view.getUint8(at + 4);
    if (HEAVY_KINDS.has(kind)) work += workOf(view, at, end, kind);
    at = end;
  }
  return work;
}

/**
 * Where an hour's footprint minutes and large trades should start for a device with `left` of its share (`HISTORY_WORK`) to spend, weighed
 * from the records' headers (`hourWork`) and only over what the import keeps of the hour (`[since, before)`, as `within` cuts it): the newest
 * minutes that fit, from the newest back. `from` is `-Infinity` when the whole hour fits, the start of the oldest minute that fit when it does
 * not, and `Infinity` when not even its newest minute does; `work` what is taken from `from` on.
 */
export function tradesCut(buffer: ArrayBuffer, since: number, before: number, left: number): { from: number; work: number } {
  const view = new DataView(buffer), size = buffer.byteLength;
  if (size < 16 || view.getUint32(0, false) !== 0x484c4d43 || view.getUint16(4, true) !== 1) return { from: -Infinity, work: 0 };
  const byMinute = new Map<number, number>();
  let whole = 0;
  for (let at = 16; at + 4 <= size;) {
    const length = view.getUint32(at, true), end = at + 4 + length;
    if (end > size || length < 31) break;
    const kind = view.getUint8(at + 4);
    if (HEAVY_KINDS.has(kind)) {
      const t = stampOf(view, at, end), work = workOf(view, at, end, kind);
      if (t >= since && t < before && work > 0) {
        const minute = Math.floor(t / COLUMN_MS) * COLUMN_MS;
        byMinute.set(minute, (byMinute.get(minute) ?? 0) + work);
        whole += work;
      }
    }
    at = end;
  }
  if (whole <= left) return { from: -Infinity, work: whole };
  let taken = 0, from = Infinity;
  for (const minute of [...byMinute.keys()].sort((a, b) => b - a)) {
    const work = byMinute.get(minute)!;
    if (taken + work > left) break;
    taken += work; from = minute;
  }
  return { from, work: taken };
}

/** The open hour's pieces as this page reads them: version 1, cut every ten minutes, at most five closed (`openHourParts`). */
const PIECE_MS = 600_000, PIECES_MAX = 5;

/**
 * The open hour as the service also serves it (2026-11-11): its closed pieces, each cached for hours by every cache, then the tail written
 * since the last of them, which alone changes every few seconds. Each is the hour's 16-byte header and a run of whole records; joined in
 * order (`joinParts`) they are the hour as written so far, byte for byte what `m1/<open>.bin` answers. Names, inside the hour: piece k is
 * open + k * 600000, the tail after k pieces open + k * 600000 + 1. Null when `latest.json` names no piece (none closed yet, or a service
 * from before) or names them in a way this page does not read: the page then reads the whole hour, at most six requests either way.
 */
export function openHourParts(latest: Pick<HistoryLatest, 'open' | 'pieces'>): number[] | null {
  const { open, pieces } = latest;
  if (typeof open !== 'number' || !Number.isSafeInteger(open) || open % HOUR_MS !== 0) return null;
  if (!pieces || typeof pieces !== 'object' || pieces.v !== 1 || pieces.ms !== PIECE_MS) return null;
  const k = pieces.n;
  if (typeof k !== 'number' || !Number.isSafeInteger(k) || k < 1 || k > PIECES_MAX) return null;
  const names: number[] = [];
  for (let i = 1; i <= k; i++) names.push(open + i * PIECE_MS);
  names.push(open + k * PIECE_MS + 1);
  return names;
}

/**
 * Parts of one hour joined into one hour file: the first part's header, then every part's records in order. Null unless each part is a file
 * of `hour` (its header) whose records are whole up to its very end: the service cuts pieces and ends the tail between records, so a part
 * that does not end on one was not sent whole, and a piece cut inside a record would make the next part's first record unreadable.
 */
export function joinParts(parts: readonly ArrayBuffer[], hour: number): ArrayBuffer | null {
  if (!parts.length) return null;
  let total = 16;
  for (const part of parts) {
    const view = new DataView(part), size = part.byteLength;
    if (size < 16 || view.getUint32(0, false) !== 0x484c4d43 || view.getUint16(4, true) !== 1 || Number(view.getBigInt64(8, true)) !== hour) return null;
    let at = 16;
    while (at + 4 <= size) { const length = view.getUint32(at, true); if (length < 31 || at + 4 + length > size) break; at += 4 + length; }
    if (at !== size) return null;
    total += size - 16;
  }
  const out = new Uint8Array(total);
  out.set(new Uint8Array(parts[0]!, 0, 16), 0);
  let at = 16;
  for (const part of parts) { out.set(new Uint8Array(part, 16), at); at += part.byteLength - 16; }
  return out.buffer;
}

/**
 * Whether these last parts of the open hour, joined, hold all that was written of the minutes from `since` on: a flow minute two before it
 * stands in them, which was written before `since` began. A piece's name does not say it: a quiet coin's is cut later than it is named.
 */
export function reachesBack(joined: ArrayBuffer, since: number): boolean {
  const view = new DataView(joined);
  for (let at = 16, end = at; at + 4 <= joined.byteLength; at = end) {
    end = at + 4 + view.getUint32(at, true);
    if (view.getUint8(at + 4) === 2 && stampOf(view, at, end) <= since - 2 * COLUMN_MS) return true;
  }
  return false;
}

/**
 * A record of another kind (rows.rs): 2 a flow minute, 3 a liquidation, 4 and 10 an open-interest reading, 5 a large trade, 6 a stretch of
 * trade coverage, 7 and 11 a footprint minute, 8 an absorption candidate group, 9 an absorption minute, into `rows` when it is whole and sane;
 * a kind this page does not know is passed over. An open-interest reading is kept on one side of every contract and marked so: kind 10 is
 * written so, kind 4 (until 2026-11-04) holds each venue's figure as this page read it then, Hyperliquid's on both sides (halved here once:
 * `shared/oi-sides.ts`).
 */
function other(view: DataView, buffer: ArrayBuffer, text: Names, from: number, end: number, rows: HistoryRows): void {
  const kind = view.getUint8(from), idLength = view.getUint8(from + 1);
  let p = from + 2;
  if (!idLength || p + idLength > end) return;
  const id = text.decode(new Uint8Array(buffer, p, idLength)); p += idLength;
  const has = (n: number): boolean => p + n <= end;
  const i64 = (): number => { const v = Number(view.getBigInt64(p, true)); p += 8; return v; };
  const f64 = (): number => { const v = view.getFloat64(p, true); p += 8; return v; };
  const u8 = (): number => view.getUint8(p++);
  const f32s = (): Float32Array => { const v = new Float32Array(buffer.slice(p, p + 240)); p += 240; return v; };
  if (kind === 2 && has(8 + 720)) {
    const t = i64(), buy = f32s(), sell = f32s(), px = f32s();
    const sane = (a: Float32Array): boolean => a.every(v => v >= 0 && Number.isFinite(v));
    if (t % COLUMN_MS === 0 && sane(buy) && sane(sell) && sane(px)) rows.flow.push({ inst: id, t, buy, sell, px });
  } else if (kind === 3 && has(34)) {
    const t = i64(), long = u8() === 1, price = f64(), usd = f64(), reported = f64(), bankruptcy = u8() === 1;
    if (finite(t, price, usd, reported) && price > 0 && usd > 0 && reported > 0) rows.liquidations.push({ t, id, side: long ? 'long' : 'short', price, usd, reported, kind: bankruptcy ? 'bankruptcy' : 'fill' });
  } else if ((kind === 4 || kind === 10) && has(33)) {
    const t = i64(), at = i64(), coins = f64(), quoted = u8() === 1, usd = f64();
    const half = kind === 4 && id === 'hyperliquid', base = half ? hyperliquidOneSide(coins) : coins, quote = half ? hyperliquidOneSide(usd) : usd;
    if (finite(t, at, base) && base > 0 && t % COLUMN_MS === 0 && (!quoted || (quote > 0 && Number.isFinite(quote)))) rows.oi.push({ venue: id, t, at, base, ...(quoted ? { quote } : {}), sides: 1 });
  } else if (kind === 5 && has(46)) {
    const t = i64(), buy = u8() === 1, price = f64(), usd = f64(), span = u8() === 1, lo = f64(), hi = f64(), n = view.getUint32(p, true);
    if (finite(t, price, usd) && price > 0 && usd > 0 && (!span || (lo > 0 && hi >= lo && Number.isFinite(hi) && n > 0))) rows.prints.push({ t, id, side: buy ? 'buy' : 'sell', price, usd, ...(span ? { lo, hi, n } : {}) });
  } else if (kind === 6 && has(17)) {
    const fromT = i64(), to = i64(), recovered = u8() === 1, seams: (SeamTrade | null)[] = [];
    for (let k = 0; k < 2; k++) {
      if (!has(2)) return;
      const present = u8() === 1, length = u8();
      if (!has(length + 8)) return;
      const seamId = text.decode(new Uint8Array(buffer, p, length)); p += length;
      const t = i64();
      seams.push(present && seamId && Number.isFinite(t) ? { id: seamId, t } : null);
    }
    if (finite(fromT, to) && to > fromT) rows.coverage.push({ inst: id, metric: 'trades', from: fromT, to, kind: recovered ? 'recovered' : 'live', ...(seams[0] ? { first: seams[0] } : {}), ...(seams[1] ? { last: seams[1] } : {}) });
  } else if ((kind === 7 || kind === 11) && has(20)) {
    const footprint = footprintMinute(view, p, end, id, kind === 11);
    if (footprint) rows.footprint.push(footprint);
  } else if (kind === 8 && has(21)) {
    const t0 = i64(), buy = u8() === 1, price = f64(), count = view.getUint32(p, true); p += 4;
    if (!count || !has(count * 36) || !(price > 0) || !Number.isFinite(price) || !Number.isFinite(t0)) return;
    const steps: AbsorptionStep[] = [];
    for (let k = 0; k < count; k++) {
      const credit = f64(), usd = f64(), fills = view.getUint32(p, true); p += 4;
      const first = i64(), last = i64();
      // Credits fall from step to step, USD and fills add up (`stepsOf`).
      const prev = steps[k - 1];
      if (!finite(credit, usd, first, last) || !(credit > 0) || !(usd > 0) || !(fills > 0) || last < first || (prev && !(credit < prev[0] && usd >= prev[1] && fills > prev[2]))) return;
      steps.push([credit, usd, fills, first, last]);
    }
    rows.absorption.push({ id, side: buy ? 'buy' : 'sell', price, t0, steps });
  } else if (kind === 9 && has(36)) {
    const t = i64(), n = view.getUint32(p, true); p += 4;
    const mean = f64(), m2 = f64(), floor = f64();
    if (t % COLUMN_MS === 0 && finite(mean, m2, floor) && mean >= 0 && m2 >= 0 && floor >= 0) rows.absorptionMinutes.push({ id, t, n, mean, m2, floor });
  }
}

/**
 * A footprint minute (rows.rs): i64 t, f64 step, u32 rows, each row i32 bin, buy USD, sell USD, u32 buy orders, u32 sell orders; then u8
 * statistics present and, when they are, u32 buy orders, u32 sell orders, f64 buy USD and f64 sell USD per size bucket. Kind 7 (until
 * 2026-11) holds each row's USD as f64 and ends the statistics with u32 large orders and f64 each (signed: a buy positive); kind 11 (`f32`)
 * holds each row's USD as f32 and no list, which `fillListsFromPrints` rebuilds. The service's minutes always count orders by price, so
 * every row has five numbers. Null when it is not a whole, sane minute.
 */
function footprintMinute(view: DataView, from: number, end: number, inst: string, f32: boolean): FootprintMinuteRow | null {
  let p = from;
  const has = (n: number): boolean => p + n <= end;
  const f64 = (): number => { const v = view.getFloat64(p, true); p += 8; return v; };
  const usd = f32 ? (): number => { const v = view.getFloat32(p, true); p += 4; return v; } : f64;
  const u32 = (): number => { const v = view.getUint32(p, true); p += 4; return v; };
  const t = Number(view.getBigInt64(p, true)); p += 8;
  const step = f64(), count = u32();
  if (t % COLUMN_MS !== 0 || !(step > 0) || !Number.isFinite(step) || !has(count * (f32 ? 20 : 28) + 1)) return null;
  const bins: StoredBin[] = [], seen = new Set<number>();
  for (let k = 0; k < count; k++) {
    const bin = view.getInt32(p, true); p += 4;
    const buy = usd(), sell = usd(), buyN = u32(), sellN = u32();
    if (seen.has(bin) || !finite(buy, sell) || buy < 0 || sell < 0 || !(buy + sell > 0)) return null;
    seen.add(bin); bins.push([bin, buy, sell, buyN, sellN]);
  }
  let stats: TradeStats | null = null;
  if (view.getUint8(p++) === 1) {
    const n = SIZE_EDGES.length;
    if (!has(8 + 16 * n + (f32 ? 0 : 4))) return null;
    const buyN = u32(), sellN = u32(), buy = Array.from({ length: n }, f64), sell = Array.from({ length: n }, f64);
    if (![...buy, ...sell].every(v => Number.isFinite(v) && v >= 0)) return null;
    if (f32) stats = { buyN, sellN, buy, sell, v: STATS_VERSION };
    else {
      const bigs = u32();
      if (!has(8 * bigs)) return null;
      const big = Array.from({ length: bigs }, f64);
      if (!big.every(v => Number.isFinite(v) && v !== 0)) return null;
      stats = { buyN, sellN, buy, sell, v: STATS_VERSION, big };
    }
  }
  return p === end ? { inst, t, step, bins, stats } : null;
}

/** Earlier copies of a minute each copy's runs start after (a file holds one copy a flush, two a minute, more only after restarts). */
const EARLIER_COPIES = 8;

/**
 * The lists of large orders a footprint minute of kind 11 leaves out, rebuilt from the large trades (kind 5) of the same file: the list holds
 * every order from the second size bucket's edge up, which is the coin's floor for a large trade too, and the service writes both from the
 * same orders at the same times (2026-11-12: 56,386 minutes of 92 hours, all 21 coins, rebuilt exactly). A list is taken only where it adds
 * up to the minute's sums by size (`listFits`, as `FootprintRecorder.fillLists` checks); a minute where it does not (a trade written into
 * the next hour's file) keeps no list, and the engine fills it from every large trade it holds once the import is in (shared/engine.ts).
 */
export function fillListsFromPrints(rows: Pick<HistoryRows, 'footprint' | 'prints'>, printAt: readonly number[], footprintAt: readonly number[]): void {
  if (!rows.footprint.some(row => row.stats && row.stats.big === undefined)) return;
  const found = new Map<string, { value: number; at: number }[]>();
  rows.prints.forEach((print, i) => {
    const key = `${print.id}|${Math.floor(print.t / COLUMN_MS) * COLUMN_MS}`, entry = { value: print.side === 'buy' ? print.usd : -print.usd, at: printAt[i]! }, list = found.get(key);
    if (list) list.push(entry); else found.set(key, [entry]);
  });
  const placed = printAt.length === rows.prints.length && footprintAt.length === rows.footprint.length;
  const earlier = new Map<string, number[]>();
  rows.footprint.forEach((row, i) => {
    const key = `${row.inst}|${row.t}`, at = footprintAt[i]!, stats = row.stats;
    let copies = earlier.get(key);
    if (!copies) earlier.set(key, copies = []);
    const since = copies.slice(-EARLIER_COPIES).reverse();
    copies.push(at);
    if (!stats || stats.big !== undefined) return;
    const trades = found.get(key) ?? [];
    let picks: (readonly { value: number; at: number }[])[] = [trades];
    if (placed && trades.length) { const before = trades.filter(p => p.at < at); picks = [before, ...since.map(after => before.filter(p => p.at > after)), trades]; }
    for (const pick of picks) {
      const list = pick.map(p => p.value);
      if (listFits(list, stats)) { stats.big = list; return; }
    }
  });
}

/** One record of an hour file, or null when it is not a column of this hour that can be shown. */
function record(view: DataView, buffer: ArrayBuffer, text: Names, from: number, end: number, hour: number): HistoryColumn | null {
  let p = from;
  if (view.getUint8(p) !== 1) return null;
  const idLength = view.getUint8(p + 1); p += 2;
  if (!idLength || p + idLength + 28 > end) return null;
  const inst = text.decode(new Uint8Array(buffer, p, idLength)); p += idLength;
  const t = Number(view.getBigInt64(p, true)), n = view.getUint32(p + 8, true), step = view.getFloat64(p + 12, true), count = view.getUint32(p + 20, true); p += 24;
  if (p + count * 12 + 4 > end) return null;
  const bins = new Int32Array(buffer.slice(p, p + count * 4)), bid = new Float32Array(buffer.slice(p + count * 4, p + count * 8)), ask = new Float32Array(buffer.slice(p + count * 8, p + count * 12));
  p += count * 12;
  const ltN = view.getUint32(p, true); p += 4;
  const lt = ltN > 0 && p + 128 <= end ? new Float32Array(buffer.slice(p, p + 128)) : null;
  if (lt) p += 128;
  if (p !== end || !(step > 0) || !Number.isFinite(step) || t < hour || t >= hour + HOUR_MS || t % COLUMN_MS !== 0 || n < 1 || n > 13) return null;
  for (let i = 0; i < count; i++) {
    if (i && !(bins[i]! > bins[i - 1]!)) return null;
    if (!(bid[i]! >= 0) || !(ask[i]! >= 0) || !Number.isFinite(bid[i]!) || !Number.isFinite(ask[i]!)) return null;
  }
  if (lt && !lt.every(Number.isFinite)) return null;
  return { inst, step, column: { t, n, bins, bid, ask, ...(lt ? { lt, ltN } : {}) } };
}

/**
 * What the page holds before an import: each book's step and samples a minute, its own trade coverage, the hours read whole before
 * (`imported`), and hours read again whatever it holds (`again`: hours a page from before kind 11 read, app/browser/idb.ts `staleHours`).
 */
export interface Held { steps: Map<string, number>; samples: Map<string, number>; trades: Map<string, { from: number; to: number }[]>; imported: Set<number>; again: Set<number> }
export function heldOf(rows: Iterable<{ instrumentId: string; step: number; column: { t: number; n: number } }>, coverage: Iterable<Pick<CoverageRow, 'inst' | 'metric' | 'from' | 'to'>> = [], imported: Iterable<number> = [], again: Iterable<number> = []): Held {
  const steps = new Map<string, number>(), oldest = new Map<string, number>(), samples = new Map<string, number>(), trades = new Map<string, { from: number; to: number }[]>();
  for (const { instrumentId, step, column } of rows) {
    samples.set(`${instrumentId}|${column.t}`, column.n);
    if (!(column.t >= (oldest.get(instrumentId) ?? Infinity))) { oldest.set(instrumentId, column.t); steps.set(instrumentId, step); }
  }
  for (const { inst, metric, from, to } of coverage) {
    if (metric !== 'trades' || !(to > from)) continue;
    let list = trades.get(inst); if (!list) trades.set(inst, list = []);
    list.push({ from, to });
  }
  return { steps, samples, trades, imported: new Set(imported), again: new Set(again) };
}

/**
 * The columns of `incoming` worth adding: inside [since, before), on the grid step the page keeps for the book (its own when it holds the
 * book, otherwise the service's current one, `steps`: an older hour on a step the service has since left is not taken), and fuller than the
 * page's own copy of the minute (more samples), the fullest copy of a minute the service sent twice.
 */
export function planImport(held: Held, incoming: readonly HistoryColumn[], since: number, before: number, steps: Readonly<Record<string, number>>): HistoryColumn[] {
  const chosen = new Map<string, HistoryColumn>();
  for (const c of incoming) {
    const t = c.column.t;
    if (t < since || t >= before) continue;
    const step = held.steps.get(c.inst) ?? steps[c.inst];
    if (step === undefined || c.step !== step) continue;
    const key = `${c.inst}|${t}`;
    if ((held.samples.get(key) ?? 0) >= c.column.n) continue;
    const other = chosen.get(key);
    if (!other || c.column.n > other.column.n) chosen.set(key, c);
  }
  return [...chosen.values()];
}

/** Whether [from, to) of a market's trades is held well enough not to be read again, by its stretches of trade coverage. */
export const holdsTrades = (stretches: readonly { from: number; to: number }[], from: number, to: number): boolean => coveredMs(union(stretches, from, to), from, to) >= COVERED * (to - from);

/**
 * The hours worth reading: inside the retention, held by the service, and not already held by the page for every book it records, or for
 * every instrument whose trades it records (the page's own trade coverage: a page that held the books while a trade socket was down still
 * lacks that hour's trade side).
 */
export function hoursToRead(latest: HistoryLatest, held: Held, since: number, now: number): number[] {
  const out: number[] = [], books = Object.keys(latest.steps);
  const trades = Array.isArray(latest.trades) ? latest.trades.filter((id): id is string => typeof id === 'string' && id.length > 0).slice(0, 64) : [];
  if (!books.length && !trades.length) return out;
  const hourOrNull = (v: unknown): number | null => typeof v === 'number' && Number.isSafeInteger(v) && v % HOUR_MS === 0 ? v : null;
  const first = hourOrNull(latest.first), last = hourOrNull(latest.last), open = hourOrNull(latest.open);
  const from = Math.max(Math.floor(since / HOUR_MS) * HOUR_MS, first ?? -Infinity), to = Math.min(Math.floor(now / HOUR_MS) * HOUR_MS, Math.max(last ?? -Infinity, open ?? -Infinity));
  const wanted = (hour: number): boolean => {
    const start = Math.ceil(Math.max(hour, since) / COLUMN_MS) * COLUMN_MS, end = Math.min(now, hour + HOUR_MS);
    const minutes = Math.max(0, Math.floor((end - start) / COLUMN_MS));
    if (!minutes) return false;
    return books.some(inst => {
      let have = 0;
      for (let t = start; t < end; t += COLUMN_MS) if ((held.samples.get(`${inst}|${t}`) ?? 0) >= HELD_SAMPLES) have++;
      return have < COVERED * minutes;
    }) || trades.some(inst => !holdsTrades(held.trades.get(inst) ?? [], start, end));
  };
  if (Number.isFinite(from) && Number.isFinite(to)) for (let h = from; h <= to && out.length <= 25; h += HOUR_MS) if (!held.imported.has(h) && (held.again.has(h) || wanted(h))) out.push(h);
  return out;
}

export interface TradeImport { own: Map<string, { from: number; to: number }[]>; steps: Map<string, number> }
export function tradeImport(coverage: Iterable<{ inst: string; metric: string; from: number; to: number }>, footprint: Iterable<Pick<FootprintMinuteRow, 'inst' | 'step'>>): TradeImport {
  const own = new Map<string, { from: number; to: number }[]>(), steps = new Map<string, number>();
  for (const row of coverage) if (row.metric === 'trades' && row.to > row.from) { let list = own.get(row.inst); if (!list) own.set(row.inst, list = []); list.push({ from: row.from, to: row.to }); }
  for (const row of footprint) steps.set(row.inst, row.step);
  return { own, steps };
}
export const ownsTime = (state: TradeImport, id: string, t: number): boolean => (state.own.get(id) ?? []).some(s => t >= s.from && t < s.to);
export const ownsMinute = (state: TradeImport, id: string, t: number): boolean => coveredMs(union(state.own.get(id) ?? [], t, t + COLUMN_MS), t, t + COLUMN_MS) >= COLUMN_MS;
export const footprintVolume = (row: Pick<FootprintMinuteRow, 'bins'>): number => { let sum = 0; for (const bin of row.bins) sum += bin[1] + bin[2]; return sum; };

/**
 * Whether `next` is a fuller copy of a footprint minute than `kept`: more volume, or as much and more of its market orders counted.
 */
export function fullerFootprint(kept: Pick<FootprintMinuteRow, 'bins' | 'stats'>, next: Pick<FootprintMinuteRow, 'bins' | 'stats'>): boolean {
  const a = footprintVolume(kept), b = footprintVolume(next);
  if (Math.abs(b - a) > SAME_VOLUME * Math.max(a, b)) return b > a;
  const orders = (row: Pick<FootprintMinuteRow, 'bins' | 'stats'>): [number, number] => {
    let onRows = 0; for (const bin of row.bins) onRows += (bin[3] ?? 0) + (bin[4] ?? 0);
    return [row.stats ? row.stats.buyN + row.stats.sellN : -1, onRows];
  };
  const [x0, x1] = orders(kept), [y0, y1] = orders(next);
  return y0 !== x0 ? y0 > x0 : y1 > x1;
}

export function planFootprint(state: TradeImport, rows: readonly FootprintMinuteRow[], held: (key: string) => FootprintMinuteRow | undefined, heldAtOpen: (key: string) => boolean = key => held(key) !== undefined): FootprintMinuteRow[] {
  const chosen = new Map<string, FootprintMinuteRow>();
  for (const row of rows) {
    const step = state.steps.get(row.inst) ?? row.step, key = `${row.inst}|${row.t}`;
    if (row.step !== step || (heldAtOpen(key) && ownsMinute(state, row.inst, row.t))) continue;
    const have = chosen.get(key) ?? held(key);
    if (have && !fullerFootprint(have, row)) continue;
    state.steps.set(row.inst, step);
    chosen.set(key, row);
  }
  return [...chosen.values()];
}

export function planAbsorption(state: TradeImport, minutes: readonly AbsorptionMinute[], groups: readonly AbsorptionGroup[]): Map<string, { minute: AbsorptionMinute; groups: AbsorptionGroup[] }> {
  const out = new Map<string, { minute: AbsorptionMinute; groups: AbsorptionGroup[] }>();
  for (const m of minutes) if (!ownsMinute(state, m.id, m.t)) out.set(`${m.id}|${m.t}`, { minute: m, groups: [] });
  for (const g of groups) out.get(`${g.id}|${Math.floor(g.t0 / COLUMN_MS) * COLUMN_MS}`)?.groups.push(g);
  return out;
}

export function planCoverage(state: TradeImport, rows: Pick<HistoryRows, 'coverage' | 'footprint'>): CoverageRow[] {
  if (!rows.footprint.length) return [];
  const fileSteps = new Map(rows.footprint.map(row => [row.inst, row.step]));
  return rows.coverage.filter(row => { const step = fileSteps.get(row.inst); return step === undefined || step === state.steps.get(row.inst); });
}

/**
 * Where one file's record of each market begins, for the markets it holds footprint minutes of on the page's step (`steps`): the first whole
 * minute in the file's hour of the stretch that recorded the market's first footprint minute, so an hour begins with its first minute and a
 * market that traded late in it counts from where it was listened to. Where no stretch holds that minute whole, the run that wrote it began
 * inside it, and the record begins with the minute after. Only the file's own stretches say so: they are cut where the page left the file's
 * older part out (`decodeHour`), while a newer file names a long stretch by a start this page may hold nothing of.
 */
export function recordedFrom(rows: Pick<HistoryRows, 'hour' | 'footprint' | 'coverage'>, steps: ReadonlyMap<string, number>): Map<string, number> {
  const first = new Map<string, number>(), out = new Map<string, number>();
  for (const { inst, t, step } of rows.footprint) if (step === steps.get(inst) && !(t >= (first.get(inst) ?? Infinity))) first.set(inst, t);
  for (const [inst, t] of first) out.set(inst, t + COLUMN_MS);
  for (const { inst, metric, from, to } of rows.coverage) {
    const t = first.get(inst);
    if (metric === 'trades' && t !== undefined && from <= t && to >= t + COLUMN_MS) out.set(inst, Math.min(out.get(inst)!, Math.max(rows.hour ?? t, Math.ceil(from / COLUMN_MS) * COLUMN_MS)));
  }
  return out;
}

/** The stretches over the hours the page holds of each market (`holds`), from where its record begins (`start`): a seam stays with the part it is in. */
export function clipCoverage(rows: readonly CoverageRow[], holds: (hour: number, inst: string) => boolean, start: (inst: string) => number | undefined): CoverageRow[] {
  const out: CoverageRow[] = [];
  for (const row of rows) {
    const first = start(row.inst);
    if (first === undefined) continue;
    const begin = Math.max(row.from, first);
    for (let hour = Math.floor(begin / HOUR_MS) * HOUR_MS; hour < row.to;) {
      if (!holds(hour, row.inst)) { hour += HOUR_MS; continue; }
      let end = hour + HOUR_MS;
      while (end < row.to && holds(end, row.inst)) end += HOUR_MS;
      const from = Math.max(begin, hour), to = Math.min(row.to, end);
      if (!(to > from)) { hour = end; continue; }
      const inside = (seam: SeamTrade | undefined): seam is SeamTrade => seam !== undefined && seam.t >= from && seam.t < to;
      out.push({ inst: row.inst, metric: row.metric, from, to, kind: row.kind, ...(inside(row.first) ? { first: row.first } : {}), ...(inside(row.last) ? { last: row.last } : {}) });
      hour = end;
    }
  }
  return out;
}

/**
 * The rows of [since, before): the minute under way is the page's own (its trades arrive live), and a stretch of coverage is cut at it.
 * `tradesFrom`: where the footprint minutes and large trades begin that the file was decoded with (`decodeHour`).
 */
export function within(rows: HistoryRows, since: number, before: number, tradesFrom = -Infinity): HistoryRows {
  const inside = (t: number): boolean => t >= since && t < before;
  return {
    flow: rows.flow.filter(r => inside(r.t)), liquidations: rows.liquidations.filter(r => inside(r.t)), oi: rows.oi.filter(r => inside(r.t)), prints: rows.prints.filter(r => inside(r.t)),
    footprint: rows.footprint.filter(r => inside(r.t)), absorptionMinutes: rows.absorptionMinutes.filter(r => inside(r.t)),
    absorption: rows.absorption.filter(r => inside(Math.floor(r.t0 / COLUMN_MS) * COLUMN_MS)), hour: rows.hour,
    coverage: rows.coverage.flatMap(r => clipStretch(r, since, before) ?? []), read: { from: Math.max(since, tradesFrom), to: before },
  };
}

/** A stretch of coverage cut to `[since, before)`, keeping a seam inside it; null where nothing of it is left. */
export function clipStretch(r: CoverageRow, since: number, before: number): CoverageRow | null {
  if (!(r.to > since && r.from < before)) return null;
  const from = Math.max(r.from, since), to = Math.min(r.to, before), { first, last, ...rest } = r;
  return { ...rest, from, to, ...(first && first.t >= from && first.t < to ? { first } : {}), ...(last && last.t >= from && last.t < to ? { last } : {}) };
}

/** At most this many bins of the target grid one source bin is shared among: grids differ by a 1-2-5 step or two, never by thousands. */
export const MAX_REBIN_RATIO = 1_000;
/** At most this many bins a rebinned column/window has. */
export const MAX_REBIN_BINS = 200_000;

/**
 * A depth column/window recorded on another grid, projected onto `step` via bounded USD-conserving price overlap:
 * each source bin's USD is shared across the target bins its price interval overlaps, in proportion to overlap.
 * Bounded for any input: grids too far apart, or a result exceeding `MAX_REBIN_BINS`, return an empty column.
 */
export function rebin(c: { bins: Int32Array; bid: Float32Array; ask: Float32Array; step: number }, step: number): { bins: Int32Array; bid: Float32Array; ask: Float32Array } {
  const s0 = c.step, ratio = s0 / step, n = c.bins.length;
  if (!(Number.isFinite(ratio) && ratio > 0 && ratio <= MAX_REBIN_RATIO && 1 / ratio <= MAX_REBIN_RATIO)) return noBins();
  let at = scratch(Math.min(MAX_REBIN_BINS + 1, n * (Math.ceil(ratio) + 1)));
  let count = 0;
  for (let i = 0; i < n; i++) {
    const lo = c.bins[i]! * s0, hi = lo + s0, b = c.bid[i]!, a = c.ask[i]!;
    const first = Math.floor(lo / step), last = Math.ceil(hi / step) - 1;
    if (!(Number.isFinite(first) && Number.isFinite(last)) || last - first > MAX_REBIN_RATIO + 1) return noBins();
    for (let k = first; k <= last; k++) {
      const share = (Math.min(hi, (k + 1) * step) - Math.max(lo, k * step)) / s0;
      if (!(share > 1e-12)) continue;
      let j = count - 1;
      while (j >= 0 && at.bins[j]! > k) j--;
      if (j >= 0 && at.bins[j] === k) { at.bid[j]! += b * share; at.ask[j]! += a * share; continue; }
      if (j !== count - 1) continue;
      if (count >= at.bins.length) at = scratch(at.bins.length * 2, at, count);
      at.bins[count] = k; at.bid[count] = b * share; at.ask[count] = a * share; count++;
    }
    if (count > MAX_REBIN_BINS) return noBins();
  }
  return { bins: at.bins.slice(0, count), bid: Float32Array.from(at.bid.subarray(0, count)), ask: Float32Array.from(at.ask.subarray(0, count)) };
}

interface Scratch { bins: Int32Array; bid: Float64Array; ask: Float64Array }
const noBins = (): { bins: Int32Array; bid: Float32Array; ask: Float32Array } => ({ bins: new Int32Array(0), bid: new Float32Array(0), ask: new Float32Array(0) });
let heldScratch: Scratch = { bins: new Int32Array(0), bid: new Float64Array(0), ask: new Float64Array(0) };
function scratch(size: number, from?: Scratch, count = 0): Scratch {
  if (heldScratch.bins.length < size) {
    const next: Scratch = { bins: new Int32Array(size), bid: new Float64Array(size), ask: new Float64Array(size) };
    if (from) { next.bins.set(from.bins.subarray(0, count)); next.bid.set(from.bid.subarray(0, count)); next.ask.set(from.ask.subarray(0, count)); }
    heldScratch = next;
  }
  return heldScratch;
}
