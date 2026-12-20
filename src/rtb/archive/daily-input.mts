import { compressArchiveDay, inflateArchiveDay, MAX_INFLATED_DAY_BYTES } from './input-limits.mts';
import type { HistoryColumn } from '../../shared/history-hour.ts';
import { LT_LENGTH } from '../../shared/lt-sample.ts';
import { COLUMN_MS } from '../../shared/recorder.ts';
import { DAY_MS } from './build-tiles.mts';

// RTD1 inside gzip: UTC midnight (i64), book count (u16), then UTF-8 id + u16 minute count per book.
// A minute is minute-of-day (u16), sample count (u16), native step (f64), bin count (u32),
// tracker sample count (u16), and exact little-endian arrays: i32 bins, f32 bid, f32 ask, optional f32 tracker.
const MAGIC = 'RTD1', HEADER = 14, MINUTE_HEADER = 18;
const UTF8 = new TextDecoder('utf-8', { fatal: true });

function checkDay(day: number): void {
  if (!Number.isSafeInteger(day) || day < 0 || day % DAY_MS !== 0 || day > 8.64e15 - DAY_MS) throw new Error('Invalid archive UTC day');
}

function checkMinute(day: number, row: HistoryColumn): void {
  const { step, column: c } = row;
  if (!Number.isSafeInteger(c.t) || c.t < day || c.t >= day + DAY_MS || c.t % COLUMN_MS !== 0 ||
    !Number.isInteger(c.n) || c.n < 1 || c.n > 12 || !Number.isFinite(step) || step <= 0 ||
    c.bid.length !== c.bins.length || c.ask.length !== c.bins.length ||
    (c.lt ? c.lt.length !== LT_LENGTH || !Number.isInteger(c.ltN) || c.ltN! < 1 || c.ltN! > c.n : !!c.ltN)) {
    throw new Error(`Invalid archive minute ${row.inst} @ ${c.t}`);
  }
}

export function encodeDay(day: number, rows: readonly HistoryColumn[]): Buffer {
  checkDay(day);
  const ordered = [...rows].sort((a, b) => a.inst < b.inst ? -1 : a.inst > b.inst ? 1 : a.column.t - b.column.t);
  const books: { id: Buffer; start: number; count: number }[] = [];
  let length = HEADER;
  for (let i = 0; i < ordered.length; i++) {
    const row = ordered[i]!, c = row.column, prior = ordered[i - 1];
    checkMinute(day, row);
    if (row.inst !== prior?.inst) {
      const id = Buffer.from(row.inst, 'utf8');
      if (!id.length || id.length > 255 || UTF8.decode(id) !== row.inst) throw new Error('Invalid archive instrument id');
      books.push({ id, start: i, count: 0 }); length += 3 + id.length;
    } else if (c.t === prior.column.t) throw new Error(`Duplicate archive minute ${row.inst} @ ${c.t}`);
    books.at(-1)!.count++;
    length += MINUTE_HEADER + 12 * c.bins.length + (c.lt ? 4 * LT_LENGTH : 0);
  }
  if (books.length > 65535 || length > MAX_INFLATED_DAY_BYTES) throw new Error('Archive day too large');
  const bytes = Buffer.allocUnsafe(length);
  bytes.write(MAGIC, 0, 'ascii'); bytes.writeBigInt64LE(BigInt(day), 4); bytes.writeUInt16LE(books.length, 12);
  let at = HEADER;
  for (const { id, start, count } of books) {
    at = bytes.writeUInt8(id.length, at); at += id.copy(bytes, at); at = bytes.writeUInt16LE(count, at);
    for (let i = start; i < start + count; i++) {
      const { step, column: c } = ordered[i]!;
      at = bytes.writeUInt16LE((c.t - day) / COLUMN_MS, at); at = bytes.writeUInt16LE(c.n, at);
      at = bytes.writeDoubleLE(step, at); at = bytes.writeUInt32LE(c.bins.length, at); at = bytes.writeUInt16LE(c.ltN ?? 0, at);
      for (const bin of c.bins) at = bytes.writeInt32LE(bin, at);
      for (const side of c.lt ? [c.bid, c.ask, c.lt] : [c.bid, c.ask]) for (const usd of side) at = bytes.writeFloatLE(usd, at);
    }
  }
  return compressArchiveDay(bytes);
}

export function decodeDay(gzip: Uint8Array): { day: number; rows: HistoryColumn[] } {
  return parseDepthDay(inflateArchiveDay(gzip));
}

export function parseDepthDay(bytes: Buffer, slice?: { ids: ReadonlySet<string>; from: number; to: number }, booksOut?: Set<string>): { day: number; rows: HistoryColumn[] } {
  if (bytes.length < HEADER || bytes.toString('ascii', 0, 4) !== MAGIC) throw new Error('Not an RTD1 archive day');
  const day = Number(bytes.readBigInt64LE(4));
  checkDay(day);
  const rows: HistoryColumn[] = [], books = bytes.readUInt16LE(12);
  let at = HEADER, priorBook = '';
  const floats = (count: number): Float32Array => Float32Array.from({ length: count }, () => { const v = bytes.readFloatLE(at); at += 4; return v; });
  for (let b = 0; b < books; b++) {
    const length = bytes.readUInt8(at++);
    if (!length || at + length + 2 > bytes.length) throw new Error('Truncated archive book');
    const inst = UTF8.decode(bytes.subarray(at, at + length)); at += length;
    if (inst <= priorBook) throw new Error('Archive books not ordered');
    priorBook = inst;
    booksOut?.add(inst);
    const count = bytes.readUInt16LE(at); at += 2;
    let last = -Infinity;
    for (let i = 0; i < count; i++) {
      const t = day + bytes.readUInt16LE(at) * COLUMN_MS, n = bytes.readUInt16LE(at + 2), step = bytes.readDoubleLE(at + 4);
      const size = bytes.readUInt32LE(at + 12), ltN = bytes.readUInt16LE(at + 16);
      at += MINUTE_HEADER;
      const end = at + 12 * size + (ltN ? 4 * LT_LENGTH : 0);
      if (t <= last || t >= day + DAY_MS || end > bytes.length || n < 1 || n > 12 || ltN > n || !Number.isFinite(step) || step <= 0) throw new Error('Invalid archive minute bounds');
      last = t;
      if (slice && (!slice.ids.has(inst) || t < slice.from || t >= slice.to)) { at = end; continue; }
      const bins = Int32Array.from({ length: size }, () => { const v = bytes.readInt32LE(at); at += 4; return v; });
      const column = { t, n, bins, bid: floats(size), ask: floats(size), ...(ltN ? { ltN, lt: floats(LT_LENGTH) } : {}) };
      const row = { inst, step, column };
      checkMinute(day, row);
      rows.push(row);
    }
  }
  if (at !== bytes.length) throw new Error('Trailing bytes in archive day');
  return { day, rows };
}
