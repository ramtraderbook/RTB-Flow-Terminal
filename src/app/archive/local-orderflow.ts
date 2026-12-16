import { localOrderflowArchiveUrl } from '../history-url.ts';
import type { DataSource } from '../source.ts';
import { ChartHistory, type ChartHistoryOptions } from './chart-history.ts';

export function attachLocalOrderflow(source: DataSource, coin: string, origin: string, search = '',
  options: Pick<ChartHistoryOptions, 'now' | 'fetch' | 'phone'> = {}): ChartHistory | null {
  const base = source.kind === 'server' ? localOrderflowArchiveUrl(coin, origin, search) : '';
  return base ? new ChartHistory(source, { ...options, local: true, base }) : null;
}
