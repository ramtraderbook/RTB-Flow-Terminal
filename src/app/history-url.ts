import { resolveConfiguredUrl, resolveLoopbackUrl, resolveSameOriginBase } from './env-url.ts';
import { RECORDED_COINS } from './recorded-coins.ts';
export { RECORDED_COINS } from './recorded-coins.ts';

/** Default public history base (overridable at build time via `VITE_HISTORY_BASE`, or `''`/`off` for exchange-only builds). */
export const DEFAULT_HISTORY_BASE = 'https://history.liquiditymapper.com/v1';

/**
 * Where the recorded history is read (the history recorder behind a Cloudflare tunnel, 2026-11-02; on this site's own domain since 2026-11-22):
 * the address of the coin's folder, with `latest.json` and one file per hour under it. Empty means no service: the page records what it sees
 * from the moment it opens, as it always did.
 */
export const HISTORY_BASE = resolveConfiguredUrl(
  typeof import.meta.env === 'object' ? import.meta.env.VITE_HISTORY_BASE : undefined,
  DEFAULT_HISTORY_BASE,
  { stripTrailingSlash: true },
);

/**
 * Whether the public address serves the other coins' folders: the tunnel's route passes every coin's folder since 2026-11-02
 * (hlm-history docs/DEPLOY.md). `false` sends the other coins back to a local stand-in only.
 */
export const OTHER_COINS_SERVED = true;
const RECORDED = new Set(RECORDED_COINS);

/** Server pages use the guarded same-origin route, never the public browser history or its URL overrides. */
export function localDepthArchiveUrl(coin: string, origin: string, search = ''): string {
  return coin === 'BTC' && new URLSearchParams(search).get('history') !== 'off'
    ? resolveSameOriginBase('/rtb-archive/btc', origin) : '';
}

/** The local order-flow archive is a different dataset on the same guarded server route. */
export function localOrderflowArchiveUrl(coin: string, origin: string, search = ''): string {
  return coin === 'BTC' && new URLSearchParams(search).get('history') !== 'off'
    ? resolveSameOriginBase('/rtb-archive/orderflow/btc', origin) : '';
}

/**
 * The history address for a coin in use, or '' when there is none: a local service may stand in while testing (`?history=http://127.0.0.1:8791/v1`,
 * or one coin's folder there, `.../v1/btc`, which names the same service), and `?history=off` turns it off.
 */
export function historyUrl(coin: string, search: string = typeof location === 'undefined' ? '' : location.search): string {
  if (!RECORDED.has(coin)) return '';
  const folder = `/${coin.toLowerCase()}`;
  const asked = new URLSearchParams(search).get('history');
  if (asked === 'off') return '';
  const local = resolveLoopbackUrl(asked, { stripTrailingSlash: true });
  if (local) return local.replace(/(\/v1)\/[^/]+$/, '$1') + folder;
  // No service configured (HISTORY_BASE ''), or one that does not serve this coin yet: off, unless a local one stands in above.
  return HISTORY_BASE && (coin === 'BTC' || OTHER_COINS_SERVED) ? HISTORY_BASE + folder : '';
}
