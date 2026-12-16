import type { Liquidation } from '../../shared/liquidations.ts';
import type { Print } from '../../shared/prints.ts';

/**
 * The files of the older history on the chart (Plus): what the history recorder's `src/chart.rs` writes, read here. A file holds a stretch of
 * time of one set, a block an hour; a block holds the markets' names and columns of numbers. Pure: nothing here asks for anything.
 */

const MINUTE = 60_000, HOUR = 3_600_000;

/** One hour of a set: the markets it names by place, and its columns, little endian. */
export interface ChartBlock { hour: number; names: string[]; columns: ArrayBuffer[] }

/** A file's blocks by hour; throws on bytes that are not a whole file that starts at `start`. */
export function readChartFile(buffer: ArrayBuffer, start: number): Map<number, ChartBlock> {
  const view = new DataView(buffer), bytes = new Uint8Array(buffer), wrong = (): never => { throw new Error('not a file of the chart history'); };
  if (buffer.byteLength < 16 || view.getUint32(0) !== 0x484c4d58 || view.getUint16(4, true) !== 1 || Number(view.getBigInt64(8, true)) !== start) wrong();
  const out = new Map<number, ChartBlock>();
  let at = 16;
  while (at < buffer.byteLength) {
    if (at + 4 > buffer.byteLength) wrong();
    const end = at + 4 + view.getUint32(at, true);
    if (end > buffer.byteLength) wrong();
    let p = at + 4;
    const need = (n: number): number => { if (p + n > end) wrong(); const from = p; p += n; return from; };
    const hour = Number(view.getBigInt64(need(8), true)), names: string[] = [], columns: ArrayBuffer[] = [];
    for (let n = view.getUint8(need(1)); n > 0; n--) { const len = view.getUint8(need(1)), from = need(len); names.push(String.fromCharCode(...bytes.subarray(from, from + len))); }
    for (let n = view.getUint8(need(1)); n > 0; n--) {
      const width = view.getUint8(need(1)), count = view.getUint32(need(4), true), from = need(width * count), col = new Uint8Array(width * count);
      if (![1, 2, 4, 8].includes(width)) wrong();
      for (let k = 0, i = from; k < width; k++) for (let j = k; j < col.length; j += width) col[j] = bytes[i++]!;
      columns.push(col.buffer);
    }
    out.set(hour, { hour, names, columns });
    at = end;
  }
  return out;
}

const f32 = (b: ChartBlock, k: number): Float32Array => new Float32Array(b.columns[k]!);
const f64 = (b: ChartBlock, k: number): Float64Array => new Float64Array(b.columns[k]!);
const u32 = (b: ChartBlock, k: number): Uint32Array => new Uint32Array(b.columns[k]!);
/** Whether bit `i` of the `k`th u64 of a column (read as u32 pairs) is set. */
const bit = (masks: Uint32Array, k: number, i: number): boolean => ((masks[2 * k + (i >> 5)]! >>> (i & 31)) & 1) === 1;

/** A block's markets by place, as the page names those asked for; undefined for one not asked for. */
export type NameOf = (archived: string) => string | undefined;

// ---- Flow -----------------------------------------------------------------------------------------------------------------------------

/** Calls `each` for every minute of flow held in [from, to). */
export function eachFlowMinute(b: ChartBlock, nameOf: NameOf, from: number, to: number, each: (id: string, t: number, buy: number, sell: number, px: number) => void): void {
  const masks = u32(b, 0), buy = f32(b, 1), sell = f32(b, 2), px = f32(b, 3);
  for (let k = 0, i = 0; k < b.names.length; k++) {
    const id = nameOf(b.names[k]!);
    for (let m = 0; m < 60; m++) {
      if (!bit(masks, k, m)) continue;
      const t = b.hour + m * MINUTE;
      if (id !== undefined && t >= from && t < to) each(id, t, buy[i]!, sell[i]!, px[i]!);
      i++;
    }
  }
}

// ---- Bars -----------------------------------------------------------------------------------------------------------------------------

/** A price row of a bar: bought, sold, and each market's part as [bought, sold]. */
export interface OlderRow { buy: number; sell: number; parts: Map<string, [number, number]> }
/** A bar being added up from the files. `rows` by the row's number on the bars' row height. */
export interface OlderBar {
  t: number; buy: number; sell: number; buyCoin: number; sellCoin: number; minutes: number; buyN: number; sellN: number;
  /** Bought by size (eight), then sold. */
  sizes: Float64Array;
  /** Every market's every minute had its statistics. */
  complete: boolean; rows: Map<number, OlderRow>;
}
export type OlderBars = Map<number, OlderBar>;

const barAt = (bars: OlderBars, t: number): OlderBar => {
  let bar = bars.get(t);
  if (!bar) { bar = { t, buy: 0, sell: 0, buyCoin: 0, sellCoin: 0, minutes: 0, buyN: 0, sellN: 0, sizes: new Float64Array(16), complete: true, rows: new Map() }; bars.set(t, bar); }
  return bar;
};

/** Adds an hour's totals over [from, to) to bars of `tfMs`. `unit`: the minutes one entry covers (1 in `cbars`, 15 in `cwide`). */
export function addTotals(
  bars: OlderBars,
  b: ChartBlock,
  unit: number,
  nameOf: NameOf,
  from: number,
  to: number,
  tfMs: number,
  include?: (id: string, t: number) => boolean,
  countMinute?: (t: number) => boolean,
): void {
  const masks = u32(b, 0), withStats = u32(b, 1), buy = f32(b, 2), sell = f32(b, 3), buyAt = f32(b, 4), sellAt = f32(b, 5), buyN = u32(b, 6), sellN = u32(b, 7);
  const sizes = Array.from({ length: 16 }, (_, k) => f32(b, 8 + k)), seen = new Uint8Array(60);
  let i = 0;
  for (let k = 0; k < b.names.length; k++) {
    const id = nameOf(b.names[k]!);
    for (let u = 0; u < 60; u += unit) {
      let held = false;
      for (let m = u; m < u + unit && !held; m++) held = bit(masks, k, m);
      if (!held) continue;
      const at = i++, t = b.hour + u * MINUTE;
      if (id === undefined || t < from || t >= to || (include && !include(id, t))) continue;
      const bar = barAt(bars, Math.floor(t / tfMs) * tfMs);
      bar.buy += buy[at]!; bar.sell += sell[at]!; bar.buyN += buyN[at]!; bar.sellN += sellN[at]!;
      if (buyAt[at]! > 0) bar.buyCoin += buy[at]! / buyAt[at]!;
      if (sellAt[at]! > 0) bar.sellCoin += sell[at]! / sellAt[at]!;
      for (let s = 0; s < 16; s++) bar.sizes[s]! += sizes[s]![at]!;
      for (let m = u; m < u + unit; m++) if (bit(masks, k, m)) { seen[m] = 1; if (!bit(withStats, k, m)) bar.complete = false; }
    }
  }
  for (let m = 0; m < 60; m++) if (seen[m]) { const t = b.hour + m * MINUTE; if (!countMinute || countMinute(t)) barAt(bars, Math.floor(t / tfMs) * tfMs).minutes++; }
}

/** Adds an hour's price rows over [from, to) to bars of `tfMs`, on rows of `step`: a file's row is shared out by how much of each it covers. */
export function addRows(
  bars: OlderBars,
  b: ChartBlock,
  unit: number,
  nameOf: NameOf,
  from: number,
  to: number,
  tfMs: number,
  step: number,
  include?: (id: string, t: number) => boolean,
): void {
  const height = f64(b, 0)[0]!, masks = u32(b, 1), counts = new Uint16Array(b.columns[2]!), bins = new Int32Array(b.columns[3]!), buy = f32(b, 4), sell = f32(b, 5);
  const size = height / step;
  let c = 0, i = 0;
  for (let k = 0; k < b.names.length; k++) {
    const id = nameOf(b.names[k]!);
    for (let u = 0; u < 60 / unit; u++) {
      if (!bit(masks, k, u)) continue;
      const n = counts[c++]!, t = b.hour + u * unit * MINUTE;
      if (id === undefined || t < from || t >= to || (include && !include(id, t))) { i += n; continue; }
      const rows = barAt(bars, Math.floor(t / tfMs) * tfMs).rows;
      for (let bin = 0, end = i + n; i < end; i++) {
        bin += bins[i]!;
        const low = bin * size, high = low + size;
        for (let row = Math.floor(low + 1e-6); row < high - 1e-6; row++) { const part = Math.min(1, (Math.min(high, row + 1) - Math.max(low, row)) / size); addRow(rows, row, id, buy[i]! * part, sell[i]! * part); }
      }
    }
  }
}

/** Adds one market's dollars to a row. */
export function addRow(rows: Map<number, OlderRow>, row: number, id: string | null, buy: number, sell: number): void {
  let cell = rows.get(row); if (!cell) { cell = { buy: 0, sell: 0, parts: new Map() }; rows.set(row, cell); }
  cell.buy += buy; cell.sell += sell;
  if (id === null) return;
  const part = cell.parts.get(id);
  if (part) { part[0] += buy; part[1] += sell; } else cell.parts.set(id, [buy, sell]);
}

// ---- Events ---------------------------------------------------------------------------------------------------------------------------

/** The large trades of an hour in [from, to) from `min` dollars up. */
export function printsIn(b: ChartBlock, nameOf: NameOf, from: number, to: number, min: number, out: Print[] | ((print: Print) => void)): void {
  const take = typeof out === 'function' ? out : (print: Print) => out.push(print);
  const t = u32(b, 1), who = new Uint8Array(b.columns[2]!), price = f64(b, 3), usd = f64(b, 4), n = u32(b, 5), lo = f32(b, 6), hi = f32(b, 7);
  for (let i = 0; i < t.length; i++) {
    const at = b.hour + t[i]!, id = nameOf(b.names[who[i]! >> 1] ?? '');
    if (id === undefined || at < from || at >= to || usd[i]! < min) continue;
    take({ t: at, id, side: who[i]! & 1 ? 'buy' : 'sell', price: price[i]!, usd: usd[i]!, ...(n[i]! > 0 ? { lo: Math.min(lo[i]!, price[i]!), hi: Math.max(hi[i]!, price[i]!), n: n[i]! } : {}) });
  }
}

/** The size from which an hour's file holds every one of its large trades: it keeps the hour's largest. */
export function printsFloor(b: ChartBlock, legacyCap?: number): number {
  const stored = f32(b, 0)[0];
  if (stored !== undefined) return stored;
  if (legacyCap === undefined) return 0;
  const sizes = f64(b, 4);
  if (sizes.length < legacyCap) return 0;
  let smallest = Infinity;
  for (const size of sizes) smallest = Math.min(smallest, size);
  // A full file without a floor can have omitted orders tied with its smallest.
  return smallest + smallest * Number.EPSILON;
}

/** The liquidations of an hour in [from, to) from `min` dollars up. */
export function liquidationsIn(b: ChartBlock, nameOf: NameOf, from: number, to: number, min: number, out: Liquidation[]): void {
  const t = u32(b, 0), who = new Uint8Array(b.columns[1]!), price = f64(b, 2), usd = f64(b, 3), reported = f64(b, 4);
  for (let i = 0; i < t.length; i++) {
    const at = b.hour + t[i]!, id = nameOf(b.names[who[i]! >> 2] ?? '');
    if (id === undefined || at < from || at >= to || usd[i]! < min) continue;
    out.push({ t: at, id, side: who[i]! & 2 ? 'long' : 'short', price: price[i]!, usd: usd[i]!, reported: reported[i]!, kind: who[i]! & 1 ? 'bankruptcy' : 'fill' });
  }
}

/** The starts of the files of `span` that meet [from, to). */
export function fileStarts(span: number, from: number, to: number): number[] {
  const out: number[] = [];
  for (let s = Math.floor(from / span) * span; s < to; s += span) out.push(s);
  return out;
}
export { HOUR as CHART_HOUR };
