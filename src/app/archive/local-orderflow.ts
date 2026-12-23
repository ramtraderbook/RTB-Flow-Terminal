import { localOrderflowArchiveUrl } from '../history-url.ts';
import type { DataSource } from '../source.ts';
import { ChartHistory, type ChartHistoryOptions } from './chart-history.ts';
import { orderflowArchiveManifestArrived, registerOrderflowArchive } from '../../rtb/archive/notice-coverage.ts'; // RTB: local order-flow archive notice metadata

export function attachLocalOrderflow(source: DataSource, coin: string, origin: string, search = '',
  options: Pick<ChartHistoryOptions, 'now' | 'fetch' | 'phone'> = {}): ChartHistory | null {
  const base = source.kind === 'server' ? localOrderflowArchiveUrl(coin, origin, search) : '';
  if (!base) return null;
  registerOrderflowArchive(source); // RTB: attach the order-flow coverage slot to this source for the legend notice.
  // RTB: observe the local manifest before ChartHistory consumes it so its provenance coverage reaches the legend.
  const fetchArchive = options.fetch ?? ((url: string, init?: RequestInit) => fetch(url, init)); // RTB: default fetch fallback
  const fetchWithNotice = async (url: string, init?: RequestInit): Promise<Response> => { // RTB: manifest observer wrapper
    const answer = await fetchArchive(url, init); // RTB: keep the archive answer untouched
    if (answer.ok && new URL(url, 'http://localhost').pathname.endsWith('/latest.json')) { // RTB: only the manifest
      try { orderflowArchiveManifestArrived(source, await answer.clone().json()); } catch { /* RTB: notice only; keep the archive answer */ }
    }
    return answer; // RTB: original response
  };
  return new ChartHistory(source, { ...options, local: true, base, fetch: fetchWithNotice }); // RTB: wire wrapped fetch
}
