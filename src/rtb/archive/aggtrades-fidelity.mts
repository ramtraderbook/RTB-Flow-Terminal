import type { FootprintMinuteRow } from '../../shared/footprint.ts';
import type { OrderflowDay } from '../orderflow/day.mts';
import { readOrderDay } from '../orderflow/publish.mts';
import { reconstructAggTradesDay } from './aggtrades-import.mts';
import { AGGTRADES_INSTRUMENT, utcDateOf } from './aggtrades-spec.ts';
import { assertSafeTempDirs, withReadOnlyRootsAsync } from './read-only-guard.mts';

/** One source's Binance-perpetual footprint totals for a UTC day. */
export interface FootprintTotals {
  buyUsd: number;
  sellUsd: number;
  totalUsd: number;
  /** Footprint minute rows for the instrument. */
  footprintRows: number;
  /** Price rows (bins) across those minutes. */
  priceRows: number;
  /** Distinct minutes covered. */
  minutes: number;
  /** First recorded grid step, or null when the instrument has no footprint rows. */
  step: number | null;
  firstMinute: number | null;
  lastMinute: number | null;
}

/** A minute's footprint totals for one instrument, with its UTC time. */
export interface FidelityMinuteValues {
  t: number;
  time: string;
  buyUsd: number;
  sellUsd: number;
  priceRows: number;
}

/** Two sources' totals over one scope and their symmetric relative difference. */
export interface FidelityRelativeTotals {
  aggTrades: number;
  terminal: number;
  /** |aggTrades - terminal| / max(|aggTrades|, |terminal|), 0 when both are 0. */
  relativeDifference: number;
}

/** One common minute's comparison, ranked by its worst side relative difference. */
export interface FidelityWorstMinute {
  t: number;
  time: string;
  aggTrades: { buyUsd: number; sellUsd: number };
  terminal: { buyUsd: number; sellUsd: number };
  buyRelativeDifference: number;
  sellRelativeDifference: number;
  /** max(buyRelativeDifference, sellRelativeDifference), used to rank the worst minutes. */
  relativeDifference: number;
}

/** Comparison restricted to minutes present on both sides, keeping each side's partial boundary minutes apart. */
export interface FidelityMinuteComparison {
  /** Minute starts present on both sides, boundary minutes included. */
  commonMinutes: number;
  /** Common minute starts compared: excludes each side's first and last recorded minute. */
  minutes: number;
  buyUsd: FidelityRelativeTotals;
  sellUsd: FidelityRelativeTotals;
  priceRows: { aggTrades: number; terminal: number };
  /** Share (0..1) of compared minutes whose buy and sell each match within 0.1 %. */
  matchedShare: number;
  /** Share (0..1) of compared minutes whose buy matches within 0.1 %. */
  buyMatchedShare: number;
  /** Share (0..1) of compared minutes whose sell matches within 0.1 %. */
  sellMatchedShare: number;
  /** Up to five worst compared minutes, worst relative difference first, then time. */
  worstMinutes: FidelityWorstMinute[];
  /** Each side's first and last recorded minute, reported apart because they can be partial. */
  boundaryMinutes: {
    aggTrades: { first: FidelityMinuteValues | null; last: FidelityMinuteValues | null };
    terminal: { first: FidelityMinuteValues | null; last: FidelityMinuteValues | null };
  };
  /** Boundary minute starts left out of the common-minute comparison. */
  excludedBoundaryMinutes: number[];
}

export interface FootprintFidelity {
  day: number;
  date: string;
  instrument: string;
  aggTrades: FootprintTotals;
  terminal: FootprintTotals;
  /** aggTrades minus Terminal for each total. */
  difference: Pick<FootprintTotals, 'buyUsd' | 'sellUsd' | 'totalUsd' | 'footprintRows' | 'priceRows' | 'minutes'>;
  /** Comparison over minutes present on both sides, with partial boundary minutes reported apart. */
  comparison: FidelityMinuteComparison;
}

/** Fraction (0..1) within which a common minute's buy and sell USD count as matching. */
export const FIDELITY_MATCH_TOLERANCE = 0.001;
/** Number of worst common minutes reported. */
export const FIDELITY_WORST_MINUTES = 5;

/** Symmetric relative difference in [0, 1], and 0 when both values are 0. */
export function relativeDifference(aggTrades: number, terminal: number): number {
  const scale = Math.max(Math.abs(aggTrades), Math.abs(terminal));
  return scale === 0 ? 0 : Math.abs(aggTrades - terminal) / scale;
}

function totalsOf(rows: readonly FootprintMinuteRow[], instrument: string): FootprintTotals {
  const selected = rows.filter(row => row.inst === instrument).sort((a, b) => a.t - b.t);
  let buyUsd = 0, sellUsd = 0, priceRows = 0, step: number | null = null;
  let minutes = 0, lastMinute: number | null = null, firstMinute: number | null = null, newestMinute: number | null = null;
  for (const row of selected) {
    if (step === null) step = row.step;
    for (const bin of row.bins) {
      buyUsd += bin[1] ?? 0;
      sellUsd += bin[2] ?? 0;
      priceRows++;
    }
    if (row.t !== lastMinute) {
      minutes++;
      lastMinute = row.t;
      if (firstMinute === null || row.t < firstMinute) firstMinute = row.t;
      if (newestMinute === null || row.t > newestMinute) newestMinute = row.t;
    }
  }
  return { buyUsd, sellUsd, totalUsd: buyUsd + sellUsd, footprintRows: selected.length, priceRows, minutes, step, firstMinute, lastMinute: newestMinute };
}

interface MinuteTotals {
  t: number;
  buyUsd: number;
  sellUsd: number;
  priceRows: number;
}

function minutesOf(rows: readonly FootprintMinuteRow[], instrument: string): Map<number, MinuteTotals> {
  const out = new Map<number, MinuteTotals>();
  for (const row of rows) {
    if (row.inst !== instrument) continue;
    let minute = out.get(row.t);
    if (!minute) { minute = { t: row.t, buyUsd: 0, sellUsd: 0, priceRows: 0 }; out.set(row.t, minute); }
    for (const bin of row.bins) {
      minute.buyUsd += bin[1] ?? 0;
      minute.sellUsd += bin[2] ?? 0;
      minute.priceRows++;
    }
  }
  return out;
}

function minuteValues(minute: MinuteTotals | undefined): FidelityMinuteValues | null {
  if (!minute) return null;
  return { t: minute.t, time: new Date(minute.t).toISOString(), buyUsd: minute.buyUsd, sellUsd: minute.sellUsd, priceRows: minute.priceRows };
}

function compareMinutes(aggTrades: Map<number, MinuteTotals>, terminal: Map<number, MinuteTotals>): FidelityMinuteComparison {
  const aggTimes = [...aggTrades.keys()].sort((a, b) => a - b);
  const terminalTimes = [...terminal.keys()].sort((a, b) => a - b);
  const boundaryOf = (times: readonly number[], minutes: Map<number, MinuteTotals>) => ({
    first: minuteValues(minutes.get(times[0]!)),
    last: minuteValues(minutes.get(times[times.length - 1]!)),
  });
  const boundaryMinutes = {
    aggTrades: boundaryOf(aggTimes, aggTrades),
    terminal: boundaryOf(terminalTimes, terminal),
  };
  const boundary = new Set<number>();
  for (const times of [aggTimes, terminalTimes]) {
    if (!times.length) continue;
    boundary.add(times[0]!);
    boundary.add(times[times.length - 1]!);
  }
  const common = aggTimes.filter(t => terminal.has(t));
  const compared = common.filter(t => !boundary.has(t));
  let aggBuy = 0, aggSell = 0, terminalBuy = 0, terminalSell = 0;
  let aggPriceRows = 0, terminalPriceRows = 0;
  let matched = 0, buyMatched = 0, sellMatched = 0;
  const worst: FidelityWorstMinute[] = [];
  for (const t of compared) {
    const agg = aggTrades.get(t)!, term = terminal.get(t)!;
    aggBuy += agg.buyUsd;
    aggSell += agg.sellUsd;
    terminalBuy += term.buyUsd;
    terminalSell += term.sellUsd;
    aggPriceRows += agg.priceRows;
    terminalPriceRows += term.priceRows;
    const buyRelativeDifference = relativeDifference(agg.buyUsd, term.buyUsd);
    const sellRelativeDifference = relativeDifference(agg.sellUsd, term.sellUsd);
    const buyOk = buyRelativeDifference <= FIDELITY_MATCH_TOLERANCE;
    const sellOk = sellRelativeDifference <= FIDELITY_MATCH_TOLERANCE;
    if (buyOk) buyMatched++;
    if (sellOk) sellMatched++;
    if (buyOk && sellOk) matched++;
    worst.push({
      t, time: new Date(t).toISOString(),
      aggTrades: { buyUsd: agg.buyUsd, sellUsd: agg.sellUsd },
      terminal: { buyUsd: term.buyUsd, sellUsd: term.sellUsd },
      buyRelativeDifference, sellRelativeDifference,
      relativeDifference: Math.max(buyRelativeDifference, sellRelativeDifference),
    });
  }
  worst.sort((a, b) => b.relativeDifference - a.relativeDifference || a.t - b.t);
  const share = (count: number): number => compared.length === 0 ? 0 : count / compared.length;
  return {
    commonMinutes: common.length,
    minutes: compared.length,
    buyUsd: { aggTrades: aggBuy, terminal: terminalBuy, relativeDifference: relativeDifference(aggBuy, terminalBuy) },
    sellUsd: { aggTrades: aggSell, terminal: terminalSell, relativeDifference: relativeDifference(aggSell, terminalSell) },
    priceRows: { aggTrades: aggPriceRows, terminal: terminalPriceRows },
    matchedShare: share(matched),
    buyMatchedShare: share(buyMatched),
    sellMatchedShare: share(sellMatched),
    worstMinutes: worst.slice(0, FIDELITY_WORST_MINUTES),
    boundaryMinutes,
    excludedBoundaryMinutes: [...boundary].filter(t => aggTrades.has(t) && terminal.has(t)).sort((a, b) => a - b),
  };
}

/** Pure read-only comparison of two OrderflowDay footprint sections for one instrument and day. */
export function compareFootprintDays(reconstructed: OrderflowDay, terminal: OrderflowDay, instrument: string = AGGTRADES_INSTRUMENT): FootprintFidelity {
  if (reconstructed.day !== terminal.day) throw new Error('Fidelity comparison requires the same UTC day');
  const aggTrades = totalsOf(reconstructed.footprint, instrument);
  const recorded = totalsOf(terminal.footprint, instrument);
  const comparison = compareMinutes(minutesOf(reconstructed.footprint, instrument), minutesOf(terminal.footprint, instrument));
  return {
    day: reconstructed.day, date: utcDateOf(reconstructed.day), instrument,
    aggTrades, terminal: recorded,
    difference: {
      buyUsd: aggTrades.buyUsd - recorded.buyUsd,
      sellUsd: aggTrades.sellUsd - recorded.sellUsd,
      totalUsd: aggTrades.totalUsd - recorded.totalUsd,
      footprintRows: aggTrades.footprintRows - recorded.footprintRows,
      priceRows: aggTrades.priceRows - recorded.priceRows,
      minutes: aggTrades.minutes - recorded.minutes,
    },
    comparison,
  };
}

export interface FidelityOptions {
  python: string;
  aggTradesDir: string;
  day: number;
  /** Existing order-flow archive root containing the Terminal-recorded day; only read. */
  terminalArchiveRoot: string;
  instrument?: string;
  timeoutMs?: number;
}

/**
 * Rebuild one UTC day from RTB Flow Data aggTrades and compare its Binance-perpetual footprint with the same day's
 * Terminal-recorded footprint in an existing order-flow archive. Reads both sources only; writes no archive or log.
 */
export async function compareAggTradesDayToArchive(options: FidelityOptions): Promise<FootprintFidelity> {
  const instrument = options.instrument ?? AGGTRADES_INSTRUMENT;
  const roots = [options.aggTradesDir, options.terminalArchiveRoot];
  assertSafeTempDirs(roots);
  return withReadOnlyRootsAsync(roots, async () => {
    const reconstructed = await reconstructAggTradesDay({
      python: options.python, aggTradesDir: options.aggTradesDir, day: options.day,
      ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
    });
    const terminal = readOrderDay(options.terminalArchiveRoot, options.day);
    if (!terminal) throw new Error(`Terminal order-flow archive has no readable day for ${utcDateOf(options.day)}`);
    return compareFootprintDays(reconstructed.day, terminal, instrument);
  });
}
