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

export interface FootprintFidelity {
  day: number;
  date: string;
  instrument: string;
  aggTrades: FootprintTotals;
  terminal: FootprintTotals;
  /** aggTrades minus Terminal for each total. */
  difference: Pick<FootprintTotals, 'buyUsd' | 'sellUsd' | 'totalUsd' | 'footprintRows' | 'priceRows' | 'minutes'>;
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

/** Pure read-only comparison of two OrderflowDay footprint sections for one instrument and day. */
export function compareFootprintDays(reconstructed: OrderflowDay, terminal: OrderflowDay, instrument: string = AGGTRADES_INSTRUMENT): FootprintFidelity {
  if (reconstructed.day !== terminal.day) throw new Error('Fidelity comparison requires the same UTC day');
  const aggTrades = totalsOf(reconstructed.footprint, instrument);
  const recorded = totalsOf(terminal.footprint, instrument);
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
