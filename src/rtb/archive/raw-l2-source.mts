import { gridStepFor } from '../../shared/grid.ts';
import type { HistoryColumn } from '../../shared/history-hour.ts';
import type { SideLevels, ValuedBook } from '../../shared/levels.ts';
import { LIQUIDATION_FLOOR_USD, type LiquidatedSide, type Liquidation } from '../../shared/liquidations.ts';
import { COLUMN_MS, DepthRecorder, MIN_BIN_USD, SAMPLE_MS, STALE_MS, type Column } from '../../shared/recorder.ts';
import { emptyOrderDay, type OrderflowDay } from '../orderflow/day.mts';
import { DAY_MS } from './build-tiles.mts';

import { CRYPTOHFT_PROVENANCE } from './depth-sources.mts';

export const RAW_L2_BOOK = 'binance:BTCUSDT';
export const RAW_L2_PROVENANCE = CRYPTOHFT_PROVENANCE;
export const RAW_L2_LIQUIDATIONS_PROVENANCE = 'CryptoHFT via RTB Flow Data (liquidations)';

export interface LevelArrays {
  prices: Float64Array | readonly number[];
  qtys: Float64Array | readonly number[];
}

export const levels = (pairs: readonly (readonly [number, number])[]): LevelArrays => ({
  prices: Float64Array.from(pairs, p => p[0]),
  qtys: Float64Array.from(pairs, p => p[1]),
});

export interface RawCheckpoint {
  t: number;
  lastU: number;
  bids: LevelArrays;
  asks: LevelArrays;
}

export interface RawDiff {
  t: number;
  U: number;
  u: number;
  pu: number;
  bids: LevelArrays;
  asks: LevelArrays;
}

export interface DeclaredGap { from: number; to: number }

export interface RawLiquidationRow {
  t: number;
  price: number;
  quantity: number;
  side: string;
}

export interface RawMinuteDiagnostics {
  samples: number;
  bidSum: number;
  askSum: number;
  bestBidMinBin: number;
  bestBidMaxBin: number;
  bestBidLastBin: number;
  bestAskMinBin: number;
  bestAskMaxBin: number;
  bestAskLastBin: number;
}

class BookSide {
  readonly prices = new Map<number, number>();
  readonly bins = new Map<number, number>();
  readonly counts = new Map<number, number>();
  #step: number | null = null;

  get size(): number { return this.prices.size; }

  setStep(step: number): void {
    this.#step = step;
    this.#rebuild();
  }

  #rebuild(): void {
    this.bins.clear(); this.counts.clear();
    const step = this.#step;
    if (step === null) return;
    for (const [price, qty] of this.prices) {
      if (!(qty > 0)) continue;
      const bin = Math.floor(price / step);
      this.bins.set(bin, (this.bins.get(bin) ?? 0) + qty * price);
      this.counts.set(bin, (this.counts.get(bin) ?? 0) + 1);
    }
  }

  replace(data: LevelArrays): void {
    const { prices, qtys } = data;
    if (prices.length !== qtys.length) throw new Error('Invalid raw L2 checkpoint level arrays');
    this.prices.clear();
    for (let i = 0; i < prices.length; i++) {
      const price = prices[i]!, qty = qtys[i]!;
      if (!Number.isFinite(price) || !(price > 0) || !Number.isFinite(qty) || qty < 0) throw new Error('Invalid raw L2 checkpoint level');
      if (qty > 0) this.prices.set(price, qty);
      else this.prices.delete(price);
    }
    if (this.#step !== null) this.#rebuild();
  }

  applyDiff(data: LevelArrays): void {
    const { prices, qtys } = data;
    if (prices.length !== qtys.length) throw new Error('Invalid raw L2 diff level arrays');
    const step = this.#step;
    for (let i = 0; i < prices.length; i++) {
      const price = prices[i]!, qty = qtys[i]!;
      if (!Number.isFinite(price) || !(price > 0) || !Number.isFinite(qty) || qty < 0) throw new Error('Invalid raw L2 diff level');
      const next = qty > 0 ? qty : 0, old = this.prices.get(price) ?? 0;
      if (old === next) continue;
      if (next === 0) this.prices.delete(price);
      else this.prices.set(price, next);
      if (step === null) continue;
      const bin = Math.floor(price / step);
      let usd = this.bins.get(bin) ?? 0, count = this.counts.get(bin) ?? 0;
      if (old > 0 && next === 0) { count--; usd -= old * price; }
      else if (old === 0 && next > 0) { count++; usd += next * price; }
      else usd += (next - old) * price;
      if (count <= 0) { this.bins.delete(bin); this.counts.delete(bin); }
      else { this.bins.set(bin, usd); this.counts.set(bin, count); }
    }
  }

  reference(direction: 'max' | 'min'): number | null {
    let pick: number | null = null;
    for (const price of this.prices.keys()) {
      if (!(price > 0)) continue;
      if (pick === null || (direction === 'max' ? price > pick : price < pick)) pick = price;
    }
    return pick;
  }

  levels(): SideLevels {
    const step = this.#step;
    if (step === null || this.bins.size === 0) { const empty = new Float64Array(0); return { lo: empty, hi: empty, usd: empty }; }
    const lo = new Float64Array(this.bins.size), usd = new Float64Array(this.bins.size);
    let n = 0;
    for (const [bin, value] of this.bins) {
      if (!(value > 0)) continue;
      lo[n] = (bin + 0.5) * step; usd[n] = value; n++;
    }
    const prices = n === lo.length ? lo : lo.subarray(0, n);
    const amounts = n === usd.length ? usd : usd.subarray(0, n);
    return { lo: prices, hi: prices, usd: amounts };
  }

  totalsAndExtreme(direction: 'max' | 'min'): { usd: number; extremeBin: number } {
    let usd = 0, extremeBin = direction === 'max' ? -Infinity : Infinity;
    for (const [bin, value] of this.bins) {
      if (!(value > 0)) continue;
      usd += value;
      if (direction === 'max' ? bin > extremeBin : bin < extremeBin) extremeBin = bin;
    }
    return { usd, extremeBin };
  }
}

export class RawL2Reconstructor {
  readonly stats = {
    samples: 0,
    skippedDeclared: 0,
    skippedSequence: 0,
    skippedNoBook: 0,
    skippedEmpty: 0,
    skippedStale: 0,
    sequenceGapSpans: [] as { from: number; to: number }[],
    declaredGapSpans: [] as DeclaredGap[],
    skippedDeclaredMinutes: new Set<number>(),
    skippedSequenceMinutes: new Set<number>(),
  };
  readonly minuteDiagnostics = new Map<number, RawMinuteDiagnostics>();

  readonly #day: number;
  readonly #end: number;
  readonly #declared: readonly DeclaredGap[];
  readonly #bids = new BookSide();
  readonly #asks = new BookSide();
  #nextSample: number;
  #checkpoint: { t: number; lastU: number } | null = null;
  #step: number | null = null;
  #prevU: number | null = null;
  #strictU: boolean | null = null;
  #gap = false;
  #gapOpen: number | null = null;
  #recorder: DepthRecorder | null = null;
  #lastEventT = -Infinity;
  #lastUpdateT = -Infinity;
  #lastCheckpointKey = '';
  #lastDiffKey = '';
  #finished = false;

  constructor({ day, declaredGaps = [] }: { day: number; declaredGaps?: readonly DeclaredGap[] }) {
    if (!Number.isSafeInteger(day) || day < 0 || day % DAY_MS !== 0 || day > 8.64e15 - DAY_MS) throw new Error('Raw L2 day must be a UTC midnight');
    this.#day = day; this.#end = day + DAY_MS; this.#nextSample = day;
    this.#declared = [...declaredGaps].sort((a, b) => a.from - b.from);
    this.stats.declaredGapSpans = [...this.#declared];
  }

  pushCheckpoint(checkpoint: RawCheckpoint): void {
    const key = `${checkpoint.t}:${checkpoint.lastU}`;
    if (key === this.#lastCheckpointKey) return;
    this.#checkOrder(checkpoint.t);
    this.#lastCheckpointKey = key;
    this.#advanceBefore(checkpoint.t);
    if (this.#gap && this.#gapOpen !== null) {
      this.stats.sequenceGapSpans.push({ from: this.#gapOpen, to: checkpoint.t });
      this.#gapOpen = null;
    }
    this.#gap = false;
    this.#checkpoint = { t: checkpoint.t, lastU: checkpoint.lastU };
    this.#lastUpdateT = checkpoint.t;
    this.#prevU = checkpoint.lastU >= 0 ? checkpoint.lastU : null;
    this.#bids.replace(checkpoint.bids);
    this.#asks.replace(checkpoint.asks);
  }

  pushDiff(diff: RawDiff): void {
    const key = `${diff.t}:${diff.U}:${diff.u}:${diff.pu}`;
    if (key === this.#lastDiffKey) return;
    this.#checkOrder(diff.t);
    this.#lastDiffKey = key;
    this.#advanceBefore(diff.t);
    const cp = this.#checkpoint;
    if (!cp) return;
    if (cp.lastU >= 0) { if (diff.u <= cp.lastU) return; }
    else if (diff.t <= cp.t) return;
    const previous = this.#prevU;
    let broken = diff.U > diff.u;
    if (previous !== null) {
      if (diff.pu === -1 || diff.pu !== previous || diff.u < previous) broken = true;
      else {
        // CryptoHFT futures shards continue by `pu`; only a stream that starts exactly at prev_u+1 uses the Binance spot U/u bridge guard.
        if (this.#strictU === null) this.#strictU = diff.U === previous + 1 && previous + 1 <= diff.u;
        if (this.#strictU && !(diff.U <= previous + 1 && previous + 1 <= diff.u)) { broken = true; this.#strictU = false; }
      }
    }
    if (broken && !this.#gap) { this.#gap = true; this.#gapOpen = diff.t; }
    this.#bids.applyDiff(diff.bids);
    this.#asks.applyDiff(diff.asks);
    this.#lastUpdateT = diff.t;
    this.#prevU = diff.u;
  }

  finish(): HistoryColumn[] {
    if (this.#finished) return this.#rows();
    this.#finished = true;
    this.#advanceBefore(this.#end);
    if (this.#gap && this.#gapOpen !== null) {
      this.stats.sequenceGapSpans.push({ from: this.#gapOpen, to: this.#end });
      this.#gapOpen = null;
    }
    if (this.#recorder) this.#recorder.sample([], this.#end);
    return this.#rows();
  }

  #rows(): HistoryColumn[] {
    const recorder = this.#recorder, step = this.#step;
    if (!recorder || step === null) return [];
    const list: readonly Column[] = recorder.columns.get(RAW_L2_BOOK) ?? [];
    return list.map(column => ({ inst: RAW_L2_BOOK, step, column }));
  }

  #checkOrder(t: number): void {
    if (!Number.isSafeInteger(t) || t < this.#lastEventT) throw new Error('Raw L2 events must be ordered by time');
    this.#lastEventT = t;
  }

  #advanceBefore(limit: number): void {
    const bound = Math.min(limit, this.#end);
    while (this.#nextSample < bound) {
      this.#takeSample(this.#nextSample);
      this.#nextSample += SAMPLE_MS;
    }
  }

  #declaredGapAt(t: number, checkpointT: number): boolean {
    if (!this.#declared.length) return false;
    let lo = 0, hi = this.#declared.length - 1, index = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (this.#declared[mid]!.from <= t) { index = mid; lo = mid + 1; }
      else hi = mid - 1;
    }
    if (index < 0) return false;
    const end = this.#declared[index]!.to;
    return t < end || (checkpointT >= 0 && checkpointT < end);
  }

  #takeSample(t: number): void {
    const minute = Math.floor(t / COLUMN_MS) * COLUMN_MS;
    const cp = this.#checkpoint;
    if (!cp) { this.stats.skippedNoBook++; return; }
    if (this.#declaredGapAt(t, cp.t)) { this.stats.skippedDeclared++; this.stats.skippedDeclaredMinutes.add(minute); return; }
    if (this.#gap) { this.stats.skippedSequence++; this.stats.skippedSequenceMinutes.add(minute); return; }
    if (t - this.#lastUpdateT > STALE_MS) { this.stats.skippedStale++; return; }
    if (this.#step === null) {
      const reference = this.#bids.reference('max') ?? this.#asks.reference('min');
      if (reference === null || !Number.isFinite(reference) || !(reference > 0)) { this.stats.skippedEmpty++; return; }
      this.#step = gridStepFor(reference);
      this.#bids.setStep(this.#step);
      this.#asks.setStep(this.#step);
      this.#recorder = new DepthRecorder({ minBinUsd: MIN_BIN_USD, steps: new Map([[RAW_L2_BOOK, this.#step]]) });
    }
    if (this.#bids.size === 0 && this.#asks.size === 0) { this.stats.skippedEmpty++; return; }
    this.#recordDiagnostics(t);
    const book: ValuedBook = {
      instrumentId: RAW_L2_BOOK, venue: 'binance', timestamp: this.#lastUpdateT, coarse: false,
      bids: this.#bids.levels(), asks: this.#asks.levels(),
    };
    this.#recorder!.sample([book], t);
    this.stats.samples++;
  }

  #recordDiagnostics(t: number): void {
    const bid = this.#bids.totalsAndExtreme('max'), ask = this.#asks.totalsAndExtreme('min');
    const minute = Math.floor(t / COLUMN_MS) * COLUMN_MS;
    let row = this.minuteDiagnostics.get(minute);
    if (!row) {
      row = { samples: 0, bidSum: 0, askSum: 0, bestBidMinBin: Infinity, bestBidMaxBin: -Infinity,
        bestBidLastBin: NaN, bestAskMinBin: Infinity, bestAskMaxBin: -Infinity, bestAskLastBin: NaN };
      this.minuteDiagnostics.set(minute, row);
    }
    row.samples++; row.bidSum += bid.usd; row.askSum += ask.usd;
    if (Number.isFinite(bid.extremeBin)) {
      row.bestBidMinBin = Math.min(row.bestBidMinBin, bid.extremeBin);
      row.bestBidMaxBin = Math.max(row.bestBidMaxBin, bid.extremeBin);
      row.bestBidLastBin = bid.extremeBin;
    }
    if (Number.isFinite(ask.extremeBin)) {
      row.bestAskMinBin = Math.min(row.bestAskMinBin, ask.extremeBin);
      row.bestAskMaxBin = Math.max(row.bestAskMaxBin, ask.extremeBin);
      row.bestAskLastBin = ask.extremeBin;
    }
  }
}

export function buildLiquidationDay(day: number, rows: readonly RawLiquidationRow[], provenance = RAW_L2_LIQUIDATIONS_PROVENANCE): OrderflowDay {
  if (!Number.isSafeInteger(day) || day < 0 || day % DAY_MS !== 0 || day > 8.64e15 - DAY_MS) throw new Error('Raw liquidation day must be a UTC midnight');
  const out = emptyOrderDay(day, provenance);
  const mapped: { l: Liquidation; index: number }[] = [];
  rows.forEach((row, index) => {
    const { t, price, quantity, side } = row;
    if (!Number.isSafeInteger(t) || t < day || t >= day + DAY_MS) throw new Error('Raw liquidation row outside its UTC day');
    if (!Number.isFinite(price) || !(price > 0) || !Number.isFinite(quantity) || !(quantity > 0)) throw new Error('Invalid raw liquidation price or quantity');
    let positionSide: LiquidatedSide;
    if (side === 'SELL') positionSide = 'long';
    else if (side === 'BUY') positionSide = 'short';
    else throw new Error(`Invalid raw liquidation side: ${String(side)}`);
    const usd = price * quantity;
    if (!Number.isFinite(usd)) throw new Error('Raw liquidation USD overflow');
    if (usd < LIQUIDATION_FLOOR_USD) return;
    mapped.push({ index, l: { t, id: RAW_L2_BOOK, side: positionSide, price, usd, reported: price, kind: 'fill' } });
  });
  mapped.sort((a, b) => a.l.t - b.l.t || a.index - b.index);
  out.liquidations = mapped.map(row => row.l);
  return out;
}
