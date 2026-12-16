import { AskError, timeOf, type Args } from '../../server/v2/mcp-ask.mts';
import { instrumentsOf } from '../server/mcp-inputs.mts';

export const MIN = 60_000, DAY = 1440 * MIN, HOUR = 60 * MIN;
export const COLUMNS = {
  candles: ['open', 'high', 'low', 'close', 'volume_usd', 'price_basis'],
  footprint: ['price_lo', 'price_hi', 'buy_usd', 'sell_usd', 'delta_usd'],
  flow: ['buy_usd', 'sell_usd', 'delta_usd', 'last_price'],
  prints: ['side', 'price', 'usd', 'lo', 'hi', 'fills'],
  liquidations: ['side', 'price', 'usd', 'reported_price', 'kind'],
  absorptions: ['side', 'price', 'peak_usd', 'steps_json'],
  oi: ['interval_ms', 'open_base', 'high_base', 'low_base', 'close_base', 'close_quote'],
  depth: ['window_minutes', 'price_lo', 'price_hi', 'bid_usd', 'ask_usd', 'samples'],
} as const;
export type Dataset = keyof typeof COLUMNS;
export type Cell = string | number | null | undefined;
export interface Sample {
  t: number; id: string; minutes: number; step?: number; basis?: string;
  rows: Iterable<readonly Cell[]>;
}
export type LiveRows = (dataset: Dataset, ids: readonly string[], from: number, to: number, price?: PriceWindow) => AsyncIterable<Sample>;
export interface ExportData {
  repo: string;
  now(): number;
  keepMs: number;
  archives?: { orderflow?: string; heatmap?: string };
  markets(dataset: Dataset): string[];
  live: LiveRows;
}
export interface PriceWindow { lo: number; hi: number; step: number }
export interface ExportQuestion {
  dataset: Dataset; from: number; to: number; ids: string[]; gzip: boolean; price?: PriceWindow;
}
export const datasetOf = (value: unknown): value is Dataset => typeof value === 'string' && Object.hasOwn(COLUMNS, value);
export const minute = (t: number): number => Math.floor(t / MIN) * MIN;
const positive = (n: unknown): n is number => typeof n === 'number' && n > 0 && n <= 1e12;
const KEYS = new Set(['dataset', 'from', 'to', 'instrument', 'instruments', 'gzip', 'price_from', 'price_to', 'price_step']);

export function exportQuestion(args: Args, clock: number, markets: string[]): ExportQuestion {
  if (Object.keys(args).some(key => !KEYS.has(key))) throw new AskError('unknown CSV export argument');
  const { dataset, gzip = false, price_from: lo, price_to: hi, price_step: step } = args;
  if (!datasetOf(dataset)) throw new AskError('unknown CSV dataset');
  if (typeof gzip !== 'boolean') throw new AskError('gzip must be a boolean');
  const exportTime = (value: unknown, name: string) => {
    if (typeof value === 'string' && !/^(?:\d+|\d{4}-\d{2}-\d{2}|\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2}))$/i.test(value.trim())) {
      throw new AskError(`${name} must be a UTC date, ISO time with a zone, or epoch milliseconds`);
    }
    return timeOf(typeof value === 'string' ? value.trim() : value, name);
  };
  const a = exportTime(args.from, 'from'), b = exportTime(args.to, 'to'), days = dataset === 'depth' ? 31 : 365;
  if (a === null || b === null || a < 0 || b > 253402300799999 || b <= a) throw new AskError('from and to must define an increasing UTC range');
  if (b - a > days * DAY) throw new AskError(`the CSV window must not exceed ${days} days`);
  const from = Math.ceil(a / MIN) * MIN, to = minute(Math.min(clock, b));
  if (to <= from) throw new AskError('the CSV window must contain a whole closed minute');
  let price: PriceWindow | undefined;
  if (dataset === 'depth') {
    if (!positive(lo) || !positive(hi) || !positive(step) || lo >= hi || Math.ceil((hi - lo) / step) > 4096) {
      throw new AskError('depth requires a positive price window and step with at most 4096 bins');
    }
    price = { lo, hi, step };
  } else if (lo !== undefined || hi !== undefined || step !== undefined) throw new AskError('price windows apply to depth only');
  return { dataset, gzip, from, to, ids: instrumentsOf(args, [...new Set(markets)], 'CSV data'), price };
}
