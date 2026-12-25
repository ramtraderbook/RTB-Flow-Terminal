import { DAY, type Days } from './candles.ts';
import { isoDay } from './dates.ts';

/**
 * The files behind the Macro view, checked as they are read: a file that is not of its form is not drawn at all (null), never drawn wrong.
 *  - prices/COIN.json: every day of a coin, joined end to end from the sources named in it.
 *  - chain/ID.json: one daily on-chain series.
 *  - cost.bin: how many bitcoins last moved at each price, every Sunday since 2010 (all of them, and those that had not moved for five months).
 *  - left.bin: how many of the coins that last moved on each day were still there at each month's end.
 * Pure but for the unpacking, which the browser does; tests/macro-data.test.mts reads the real files.
 */

/** A source of a coin's prices and the day it begins. */
export interface Part { readonly name: string; readonly from: number }
export interface PriceFile { readonly coin: string; readonly days: Days; readonly parts: readonly Part[]; readonly decimals: number; /** Freak wicks cut back when the file was made: the day and what the print was. */ readonly cut: ReadonlyMap<number, { side: 'high' | 'low'; p: number }> }

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const numbers = (v: unknown): v is number[] => Array.isArray(v) && v.every(x => typeof x === 'number' && Number.isFinite(x));
/** A day written 2024-04-20, as its start in UTC; NaN for anything else. */
export function dayOf(text: unknown): number { if (typeof text !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(text)) return NaN; const t = Date.parse(`${text}T00:00:00Z`); return t % DAY === 0 ? t : NaN; }

/** A coin's file: each day's open from the close before it, its close from its open, and its wicks from its body, in the coin's smallest step. */
export function readPrices(raw: unknown): PriceFile | null {
  if (!isObject(raw) || raw.version !== 1 || typeof raw.coin !== 'string') return null;
  const from = dayOf(raw.from), decimals = raw.decimals, { o, h, l, c, v } = raw;
  if (!Number.isFinite(from) || typeof decimals !== 'number' || !Number.isInteger(decimals) || decimals < 0 || decimals > 10) return null;
  if (!numbers(o) || !numbers(h) || !numbers(l) || !numbers(c) || !numbers(v)) return null;
  const n = o.length; if (!n || [h, l, c, v].some(a => a.length !== n)) return null;
  const days: Days = { from, n, o: new Float64Array(n), h: new Float64Array(n), l: new Float64Array(n), c: new Float64Array(n), v: Float64Array.from(v) }, step = 10 ** decimals;
  let prev = 0;
  for (let i = 0; i < n; i++) {
    const open = prev + o[i]!, close = open + c[i]!, high = Math.max(open, close) + h[i]!, low = Math.min(open, close) - l[i]!;
    if (!(low > 0) || h[i]! < 0 || l[i]! < 0) return null;
    days.o[i] = open / step; days.c[i] = close / step; days.h[i] = high / step; days.l[i] = low / step; prev = close;
  }
  const parts: Part[] = [];
  if (Array.isArray(raw.sources)) for (const s of raw.sources) if (Array.isArray(s) && typeof s[0] === 'string' && Number.isFinite(dayOf(s[1]))) parts.push({ name: s[0], from: dayOf(s[1]) });
  const cut = new Map<number, { side: 'high' | 'low'; p: number }>();
  if (Array.isArray(raw.cut)) for (const s of raw.cut) if (Array.isArray(s) && Number.isFinite(dayOf(s[0])) && (s[1] === 'high' || s[1] === 'low') && typeof s[2] === 'number') cut.set((dayOf(s[0]) - from) / DAY, { side: s[1], p: s[2] });
  return { coin: raw.coin, days, parts, decimals, cut };
}

/** One daily series: value `i` is that of the day `from + i`. */
export interface ChainSeries { readonly id: string; readonly from: number; readonly data: Float64Array }
export function readChain(raw: unknown): ChainSeries | null {
  if (!isObject(raw) || raw.version !== 1 || typeof raw.id !== 'string' || !Array.isArray(raw.data) || !raw.data.length) return null;
  const from = dayOf(raw.from); if (!Number.isFinite(from)) return null;
  return { id: raw.id, from, data: Float64Array.from(raw.data, v => typeof v === 'number' && Number.isFinite(v) ? v : NaN) };
}
/** Bitview's own answer for one series by the day (its day 0 is 1 January 2009), from the day it begins at. */
export function readBitview(raw: unknown, id: string): ChainSeries | null {
  if (!isObject(raw) || raw.index !== 'day1' || typeof raw.start !== 'number' || !Number.isInteger(raw.start) || raw.start < 0 || !Array.isArray(raw.data)) return null;
  return { id, from: Date.UTC(2009, 0, 1) + raw.start * DAY, data: Float64Array.from(raw.data, v => typeof v === 'number' && Number.isFinite(v) ? v : NaN) };
}
/** A series with a newer answer laid over its end: days both have take the newer value (the last day held was still under way), a gap is left empty. */
export function joined(a: ChainSeries, b: ChainSeries): ChainSeries {
  const at = Math.round((b.from - a.from) / DAY), n = Math.max(a.data.length, at + b.data.length);
  if (at < 0 || !b.data.length || n > a.data.length + 4000) return a;
  const data = new Float64Array(n).fill(NaN); data.set(a.data); b.data.forEach((v, i) => { if (Number.isFinite(v)) data[at + i] = v; });
  return { id: a.id, from: a.from, data };
}
/** A series laid on the coin's own days: NaN on the days it does not know. */
export function onDays(s: ChainSeries, days: Pick<Days, 'from' | 'n'>): Float64Array {
  const out = new Float64Array(days.n).fill(NaN), at = Math.round((days.from - s.from) / DAY);
  for (let i = Math.max(0, -at); i < days.n && i + at < s.data.length; i++) out[i] = s.data[i + at]!;
  return out;
}

/** How amounts are packed: 0 is none, and `steps` equal steps of the logarithm from `from` coins up, spanning `span`. */
interface Amounts { from: number; steps: number; span: number }
function readAmounts(raw: unknown): Float64Array | null {
  if (!isObject(raw)) return null;
  const { from, steps, span } = raw;
  if (typeof from !== 'number' || typeof steps !== 'number' || typeof span !== 'number' || !(from > 0) || !Number.isInteger(steps) || steps < 1 || steps > 65_000 || !(span > 0)) return null;
  const a: Amounts = { from, steps, span };
  return Float64Array.from({ length: steps + 2 }, (_, k) => k === 0 ? 0 : a.from * Math.exp((k - 1) / a.steps * a.span));
}

/** A packed file: the length of its header, the header in plain JSON, then the numbers (the low bytes of all, then the high ones), deflated. */
export async function unpack(file: ArrayBuffer): Promise<{ head: Record<string, unknown>; cells: Uint16Array } | null> {
  if (file.byteLength < 8) return null;
  const size = new DataView(file).getUint32(0, true); if (size < 2 || size > 1_000_000 || 4 + size >= file.byteLength) return null;
  let head: unknown; try { head = JSON.parse(new TextDecoder().decode(new Uint8Array(file, 4, size))); } catch { return null; }
  if (!isObject(head) || head.version !== 1) return null;
  const bytes = new Uint8Array(await new Response(new Response(new Uint8Array(file, 4 + size)).body!.pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
  if (bytes.length % 2) return null;
  const n = bytes.length / 2, cells = new Uint16Array(n);
  for (let i = 0; i < n; i++) cells[i] = bytes[i]! | bytes[n + i]! << 8;
  return { head, cells };
}

export type Holders = 'all' | 'old';
/**
 * What the coins there are last cost: one column a week, one row a price step (`per` steps to a tenfold, evenly on a log scale), each cell the
 * coins that last moved at that price and had not moved since. A move is not a sale: coins sent to one's own next wallet count as moved. The coins
 * mined before Bitcoin had a price and never moved since (`free`, some 1.6 million) have no place on it, but are coins there are, and in profit.
 */
export class CostMap {
  readonly #sets: Readonly<Record<Holders, Uint16Array>>; readonly #amount: Float64Array;
  constructor(readonly from: number, readonly every: number, readonly cols: number, readonly rows: number, readonly low: number, readonly per: number, amount: Float64Array, sets: Readonly<Record<Holders, Uint16Array>>, readonly close: Float64Array, /** When the last column was taken, where it is of a day after the file’s own (NaN: it is one of them). */ readonly tip = NaN, /** By column, the coins that never had a price. */ private readonly free: Readonly<Record<Holders, Float64Array>> | null = null) { this.#sets = sets; this.#amount = amount; }
  /** When column `i` was taken: the end of that day. */
  time(i: number): number { return this.from + i * this.every + DAY; }
  /** The newest column taken by `t`, or -1 before the first. */
  columnAt(t: number): number { if (t >= this.tip) return this.cols - 1; return Math.max(-1, Math.min(this.cols - (this.tip ? 2 : 1), Math.floor((t - this.from - DAY) / this.every))); }
  /** The middle price of row `r`, and the row a price falls in (it may lie outside the map). */
  price(r: number): number { return 10 ** (this.low + r / this.per); }
  row(p: number): number { return Math.round((Math.log10(p) - this.low) * this.per); }
  /** The row of a price step that is named by its lower edge, as Bitview names them. */
  rowFrom(edge: number): number { return Math.round((Math.log10(edge) - this.low) * this.per + 0.5); }
  /** How much of row `r` lies under the price `p`: 1 all of it, 0 none, between them for the row the price is in. */
  under(r: number, p: number): number { return Math.max(0, Math.min(1, (Math.log10(p) - this.low) * this.per - r + 0.5)); }
  code(col: number, row: number, who: Holders = 'all'): number { return this.#sets[who][col * this.rows + row]!; }
  coins(col: number, row: number, who: Holders = 'all'): number { return this.#amount[this.#sets[who][col * this.rows + row]!]!; }
  /** The coins of a column that never had a price: in profit at any. */
  freeAt(col: number, who: Holders = 'all'): number { return this.free?.[who][col] ?? 0; }
  /** A whole column's coins by row. */
  column(col: number, who: Holders = 'all'): Float64Array { const out = new Float64Array(this.rows); for (let r = 0; r < this.rows; r++) out[r] = this.coins(col, r, who); return out; }
  /** A newer column added (Bitview's own answer for a day after the last one held, taken at `at`), as a new map. */
  with(column: Float64Array, old: Float64Array | null, close: number, at = this.time(this.cols), free: { all: number; old: number | null } | null = null): CostMap {
    const add = (a: Uint16Array, c: Float64Array): Uint16Array => { const b = new Uint16Array(a.length + this.rows); b.set(a); for (let r = 0; r < this.rows; r++) b[a.length + r] = this.#codeOf(c[r]!); return b; };
    const last = new Float64Array(this.cols + 1); last.set(this.close); last[this.cols] = close; const longer = (who: Holders, v: number | null | undefined): Float64Array => { const b = new Float64Array(this.cols + 1); b.set(this.free![who]); b[this.cols] = v ?? this.freeAt(this.cols - 1, who); return b; };
    return new CostMap(this.from, this.every, this.cols + 1, this.rows, this.low, this.per, this.#amount, { all: add(this.#sets.all, column), old: old ? add(this.#sets.old, old) : new Uint16Array([...this.#sets.old, ...this.#sets.old.subarray(this.#sets.old.length - this.rows)]) }, last, at, this.free && { all: longer('all', free?.all), old: longer('old', free?.old) });
  }
  #codeOf(v: number): number {
    if (!(v >= this.#amount[1]!)) return 0;
    let lo = 1, hi = this.#amount.length - 1; while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (this.#amount[mid]! <= v) lo = mid; else hi = mid - 1; }
    return lo;
  }
}

export async function readCost(file: ArrayBuffer): Promise<CostMap | null> {
  const got = await unpack(file); if (!got) return null;
  const { head: h, cells } = got, from = dayOf(h.from), amount = readAmounts(h.amount), { days, cols, rows, low, per, close } = h;
  if (!Number.isFinite(from) || !amount || typeof days !== 'number' || typeof cols !== 'number' || typeof rows !== 'number' || typeof low !== 'number' || typeof per !== 'number' || !numbers(close)) return null;
  if (!(days >= 1) || !(cols >= 1) || !(rows >= 1) || !(per >= 1) || cells.length !== cols * rows * 2 || close.length !== cols) return null;
  // Each column was written as its difference from the one before it.
  const size = cols * rows, sum = (a: Uint16Array): boolean => { for (let i = rows; i < size; i++) a[i]! += a[i - rows]!; return a.every(k => k < amount.length); };
  const all = cells.slice(0, size), old = cells.slice(size);
  const f = h.free, free = isObject(f) && numbers(f.all) && numbers(f.old) && f.all.length === cols && f.old.length === cols ? { all: Float64Array.from(f.all), old: Float64Array.from(f.old) } : null;
  return sum(all) && sum(old) ? new CostMap(from, days * DAY, cols, rows, low, per, amount, { all, old }, Float64Array.from(close), NaN, free) : null;
}

/**
 * What is left of each day: `left(d, m)` of the coins that last moved on day `d` were still there at the `m`-th date. It answers what no price chart
 * can: how much of what changed hands at an earlier visit to a price is still in place, and which days' coins the ones that moved lately came from.
 */
export class LeftTable {
  readonly #cells: Uint16Array; readonly #starts: Int32Array; readonly #firstAt: Int32Array; readonly #amount: Float64Array;
  /** `at`: the day each date is (its end), as places in the days counted from `from`. */
  constructor(readonly from: number, readonly days: number, readonly at: Int32Array, readonly supply: Float64Array, amount: Float64Array, cells: Uint16Array, starts: Int32Array, firstAt: Int32Array) { this.#cells = cells; this.#starts = starts; this.#firstAt = firstAt; this.#amount = amount; }
  get dates(): number { return this.at.length; }
  /** When the `m`-th date was taken: the end of that day. */
  time(m: number): number { return this.from + (this.at[m]! + 1) * DAY; }
  /** The newest date taken by `t`, or -1. */
  dateAt(t: number): number { let m = this.at.length - 1; while (m >= 0 && this.time(m) > t) m--; return m; }
  left(d: number, m: number): number { const first = this.#firstAt[d]!; return m < first ? 0 : this.#amount[this.#cells[this.#starts[d]! + m - first]!]!; }
  /** The first date that knows day `d`. */
  since(d: number): number { return this.#firstAt[d]!; }
}

export async function readLeft(file: ArrayBuffer): Promise<LeftTable | null> {
  const got = await unpack(file); if (!got) return null;
  const { head: h, cells } = got, from = dayOf(h.from), amount = readAmounts(h.amount);
  if (!Number.isFinite(from) || !amount || typeof h.days !== 'number' || !Number.isInteger(h.days) || h.days < 1 || h.days > 40_000 || !Array.isArray(h.at) || !numbers(h.supply) || h.supply.length !== h.at.length) return null;
  const at = Int32Array.from(h.at, d => Math.round((dayOf(d) - from) / DAY)), n = h.days;
  if (at.some((d, i) => !(d >= 0) || (i > 0 && d <= at[i - 1]!))) return null;
  const starts = new Int32Array(n), firstAt = new Int32Array(n); let k = 0, m = 0;
  for (let d = 0; d < n; d++) {
    while (m < at.length && at[m]! < d) m++;
    starts[d] = k; firstAt[d] = m;
    for (let i = m; i < at.length; i++, k++) if (i > m) cells[k]! += cells[k - 1]!;
  }
  if (k !== cells.length || cells.some(c => c >= amount.length)) return null;
  return new LeftTable(from, n, at, Float64Array.from(h.supply), amount, cells, starts, firstAt);
}

/**
 * The other way: how scripts/macro-files.mts writes these files, beside the readers so that both say one form. Each writer gives back, to the byte, a file
 * its reader read. The page needs none of it, and the build leaves it out.
 */
/** What a chain file keeps of a number: five digits. */
export const chainNumber = (v: unknown): number => typeof v === 'number' && Number.isFinite(v) ? Number(v.toPrecision(5)) : NaN;

export function writeChain(s: ChainSeries): string {
  return JSON.stringify({ version: 1, id: s.id, from: isoDay(s.from), data: Array.from(s.data, v => Number.isFinite(v) ? chainNumber(v) : null) });
}
export function writePrices(f: PriceFile): string {
  const { days, decimals } = f, whole = (v: number): number => Math.round(v * 10 ** decimals), o: number[] = [], h: number[] = [], l: number[] = [], c: number[] = [], v: number[] = [];
  for (let i = 0, prev = 0; i < days.n; i++) {
    const open = whole(days.o[i]!), high = whole(days.h[i]!), low = whole(days.l[i]!), close = whole(days.c[i]!);
    o.push(open - prev); h.push(high - Math.max(open, close)); l.push(Math.min(open, close) - low); c.push(close - open); v.push(Number(days.v[i]!.toPrecision(3))); prev = close;
  }
  const cut = [...f.cut].map(([i, x]) => [isoDay(days.from + i * DAY), x.side, x.p]);
  return JSON.stringify({ version: 1, coin: f.coin, from: isoDay(days.from), decimals, sources: f.parts.map(p => [p.name, isoDay(p.from)]), ...(cut.length ? { cut } : {}), o, h, l, c, v });
}

/** `unpack` the other way round. `deflate` is the writer's own, as the browser has none that is as thorough. */
export type Deflate = (raw: Uint8Array) => Uint8Array;
export function pack(head: Record<string, unknown>, cells: ArrayLike<number>, deflate: Deflate): Uint8Array {
  const n = cells.length, raw = new Uint8Array(n * 2), text = new TextEncoder().encode(JSON.stringify(head));
  for (let i = 0; i < n; i++) { raw[i] = cells[i]! & 255; raw[n + i] = cells[i]! >> 8 & 255; }
  const small = deflate(raw), out = new Uint8Array(4 + text.length + small.length);
  new DataView(out.buffer).setUint32(0, text.length, true); out.set(text, 4); out.set(small, 4 + text.length);
  return out;
}
/** The amounts both packed files are written in, from half a coin to sixteen million, and the nearest step to an amount: 0 under half a coin. */
const AMOUNTS: Amounts = { from: 0.5, steps: 4094, span: Math.log(16e6 / 0.5) };
export const stepOf = (coins: number): number => coins < AMOUNTS.from ? 0 : 1 + Math.round(AMOUNTS.steps * Math.log(coins / AMOUNTS.from) / AMOUNTS.span);

/** One Sunday of cost.bin: every row's coins as steps, for either set of holders, the coins that never had a price, and the day's close. */
export interface CostWeek { readonly all: Uint16Array; readonly old: Uint16Array; readonly free: Readonly<Record<Holders, number>>; readonly close: number }
/** The map's rows: a hundred to a tenfold, `low` the middle of the first (Bitview names a step by its lower edge, 10^-1.40 there). */
export const COST_ROWS = { rows: 670, low: -1.395, per: 100 } as const;
export function weeksOf(map: CostMap): CostWeek[] {
  const column = (i: number, who: Holders): Uint16Array => Uint16Array.from({ length: map.rows }, (_, r) => map.code(i, r, who));
  return Array.from({ length: map.cols }, (_, i) => ({ all: column(i, 'all'), old: column(i, 'old'), free: { all: map.freeAt(i), old: map.freeAt(i, 'old') }, close: map.close[i]! }));
}
export function writeCost(from: number, weeks: readonly CostWeek[], deflate: Deflate): Uint8Array {
  const { rows, low, per } = COST_ROWS, sets: Holders[] = ['all', 'old'], cells = new Int32Array(weeks.length * rows * 2); let k = 0;
  for (const who of sets) weeks.forEach((w, i) => { for (let r = 0; r < rows; r++) cells[k++] = w[who][r]! - (i ? weeks[i - 1]![who][r]! : 0); });
  const free = { all: weeks.map(w => w.free.all), old: weeks.map(w => w.free.old) };
  return pack({ version: 1, from: isoDay(from), days: 7, cols: weeks.length, rows, low, per, amount: AMOUNTS, sets, free, close: weeks.map(w => w.close) }, cells, deflate);
}

/** One date of left.bin: the day at whose end it was taken, the coins there were, and what was left of every day until then, as steps. */
export interface LeftDate { readonly day: number; readonly supply: number; readonly left: Uint16Array }
export function datesOf(t: LeftTable): LeftDate[] {
  return Array.from(t.at, (at, m) => ({ day: t.from + at * DAY, supply: t.supply[m]!, left: Uint16Array.from({ length: at + 1 }, (_, d) => stepOf(t.left(d, m))) }));
}
export function writeLeft(from: number, dates: readonly LeftDate[], deflate: Deflate): Uint8Array {
  const days = dates[dates.length - 1]!.left.length, cells: number[] = [];
  for (let d = 0; d < days; d++) { let prev = 0; for (const x of dates) if (d < x.left.length) { cells.push(x.left[d]! - prev); prev = x.left[d]!; } }
  return pack({ version: 1, from: isoDay(from), days, at: dates.map(x => isoDay(x.day)), supply: dates.map(x => Math.round(x.supply)), amount: AMOUNTS }, cells, deflate);
}
