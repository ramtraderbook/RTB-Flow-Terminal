import { registerLocalArchive } from '../../rtb/archive/notice-coverage.ts'; // RTB: only the local archive supplies notice metadata.
import { localDepthArchiveUrl } from '../history-url.ts';
import type { DataSource } from '../source.ts';
import { TileGapHealer, type TileGapHealerOptions } from './tile-healer.ts';

/** Fixed relative route for server pages. Hosted history and query overrides remain browser-source features. */
export function attachLocalDepthArchive(source: DataSource, coin: string, origin: string, search = '',
  options: Pick<TileGapHealerOptions, 'now' | 'spawn' | 'fetch'> = {}): TileGapHealer | null {
  const base = source.kind === 'server' ? localDepthArchiveUrl(coin, origin, search) : '';
  if (!base) return null;
  return registerLocalArchive(source, new TileGapHealer(source, { ...options, base, useManifestBooks: true, sameOriginOnly: true, exactTileResolution: true })); // RTB: associate the existing healer with the legend.
}
