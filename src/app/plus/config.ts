import { isLoopbackHost, resolveLoopbackUrl } from '../env-url.ts';
import { PRO_NAME } from './name.ts';

/**
 * Plus, the paid tier (2026-11): what the page has to know about it. The page stays free and open source; Plus pays for the servers behind
 * it and opens what they store. What is free and what is Plus is decided by the server (the levels service, which checks each pass itself;
 * the `HyperLiquidMap_Plus` Worker only signs the passes): the page only knows the rule so that it can say it, and never asks for what it
 * would be refused.
 */

export const DAY_MS = 86_400_000;
/** The liquidation levels' history is free for today and this many UTC days before it; what is older is Plus. */
export const FREE_DAYS = 7;
/** The first moment whose liquidation history is free at `now`: the start of the UTC day `FREE_DAYS` before today's (the server's rule). */
export const freeFrom = (now: number): number => Math.floor(now / DAY_MS) * DAY_MS - FREE_DAYS * DAY_MS;

/** Where passes are given and renewed (the Worker's own address; on this site's own domain since 2026-11-22, plus.hiverust.dev answering too). */
export const PLUS_API = 'https://plus.liquiditymapper.com/v1';

/**
 * Paddle's side of the checkout (Paddle is the seller of record): the client-side token and the price ids are public by design. While the
 * token or the monthly price is empty Plus is not on sale, and the pages say so instead of offering a checkout. `usd` is each price before
 * tax, written on the Plus page (the checkout shows the buyer's own currency and tax); the monthly one is written there before the sale
 * opens too, so the page says what Plus will cost (Karl, 2026-11-20: $10 a month; the yearly price is still open); `portal` is Paddle's
 * page where a subscriber ends the subscription or changes the card.
 */
export interface PlusPrice { readonly id: string; readonly usd: number }
export const PADDLE: { readonly environment: 'sandbox' | 'production'; readonly token: string; readonly portal: string; readonly monthly: PlusPrice; readonly yearly: PlusPrice } = {
  environment: 'sandbox', token: '', portal: '', monthly: { id: '', usd: 10 }, yearly: { id: '', usd: 0 },
};
/**
 * Plus is free (owner's decision, 2026-11-24, after Paddle refused the account for good): every visitor reads what Plus opens (stops, take
 * profits, the whole history, the trader groups) from the levels service without a pass (its `plus_free` gate serves them publicly), and the
 * Plus button is not shown. Set it back to false, with the server's gate, when a seller is in place: everything Plus was is still here. Since
 * 2026-12-01 the Plus page says "Free for now" while this holds, and the terms, privacy and refund pages and the guide's Plus section say Plus
 * is free with no seller named: bring their text for a sale back from the history (5c4952a1) with it.
 */
export const PLUS_FREE: boolean = true;
/** What the page sends as the pass while Plus is free: none (an empty pass sends no `Authorization` header and asks for no data link). */
export const FREE_PASS = '';
let freeOverride: boolean | null = null;
/** Whether Plus is free now: `PLUS_FREE`, unless a test of Plus as it was sold says otherwise (`setPlusFreeForTests`). */
export const plusFree = (): boolean => freeOverride ?? PLUS_FREE;
/** For tests of the membership: false runs the page as when Plus was sold, null goes back to `PLUS_FREE`. */
export function setPlusFreeForTests(free: boolean | null): void { freeOverride = free; }
/**
 * The tiers (owner's go-ahead, 2026-12-02): Plus is $10 a month through Patreon, opened by logging in with Patreon (`patreon.ts`) instead of a
 * key typed in. The set made free on 11-24 stays free; what Plus opens is decided by the level its pass carries (`ent`, `plusEnt`): trader
 * groups side by side in the liquidation column (`liq-view.ts` `compareLocked`), the Depth pane's history older than the free days
 * (`tiers.ts`) and the PnL positions (`positions/switch.ts`). On since the launch, flipped with the levels service's `plus_tiers` and the
 * Worker's Patreon routes; it counts only while Plus is free (`plusTiers`). Set back to false, the app's words go back to "Free for now",
 * but the terms, privacy and refund pages, the guide and the README describe Patreon: roll back by reverting the launch, not this line alone.
 */
export const PLUS_TIERS: boolean = true;
let tiersOverride: boolean | null = null;
/** Whether the tiers are in force: `PLUS_TIERS` while Plus is free (the old Paddle states have none), unless a test says otherwise. */
export const plusTiers = (): boolean => plusFree() && (tiersOverride ?? PLUS_TIERS);
/** For tests of the tiers: true or false runs the page so, null goes back to `PLUS_TIERS`. */
export function setPlusTiersForTests(tiers: boolean | null): void { tiersOverride = tiers; }
/** Whether the toolbar holds the Plus button: while Plus is sold, and again under the tiers (it opens its panel on a click only). */
export const plusPlaced = (): boolean => !plusFree() || plusTiers();
/** The level (`ent`) a pass needs for Plus: 0 none, 10 the $10 tier, 100 the $100 tier and the owner. Every wave-1 route needs this. */
export const PLUS_ENT = 10;
/** The level of Pro, the plan above Plus. */
export const PRO_ENT = 100;
/**
 * The level that opens Horizon (macro/horizon-view.ts). 100: the plan above Plus alone, and nobody else reads a word of it on the page; 10: Plus,
 * which then says so. The levels service holds the same (`horizon_to_plus`), so the two change together.
 */
const HORIZON_ENT: number = 100;
let horizonOverride: number | null = null;
export const horizonEnt = (): number => horizonOverride ?? HORIZON_ENT;
/** Whether Horizon is among what Plus opens, and so named to everybody. */
export const horizonInPlus = (): boolean => horizonEnt() <= PLUS_ENT;
/** For tests of both: a level, or null for `HORIZON_ENT` again. */
export function setHorizonEntForTests(ent: number | null): void { horizonOverride = ent; }
/** Where the oldest of what Plus opens on the chart begins: BTC's liquidation levels, 25 March 2026. */
export const PLUS_LEVELS_FROM = Date.UTC(2026, 2, 25);
/**
 * Plus through Patreon (the tiers): the membership page where it is joined, its monthly price in dollars, and the higher tier that includes it
 * (Karl, 2026-12-02: Plus is $10 a month through Patreon, included in the $100 tier; that one's name is Pro since 2026-12-24). Patreon takes the payments.
 */
export const PATREON = { join: 'https://www.patreon.com/c/KarlNiebuhr/membership', monthlyUsd: 10, tier: PRO_NAME, tierUsd: 100 } as const;
export const plusOnSale = (): boolean => PADDLE.token !== '' && PADDLE.monthly.id !== '';
/**
 * Whether the receipt form (the email and the invoice number bring Plus back) is offered while the checkout is closed. Set it to true when the
 * sale opens, so that a buyer whose browser lost its key can still come back if the checkout is ever closed again (a test fails while Plus is
 * on sale and this is false).
 */
export const PLUS_RESTORE: boolean = false;
/** Whether the Plus page offers the receipt form: while Plus is on sale, and whenever `PLUS_RESTORE` says so. */
export const offersReceipt = (restore: boolean = PLUS_RESTORE, onSale: () => boolean = plusOnSale): boolean => restore || onSale();
/** How many keys a subscription holds at most (the server's limit): a newer one replaces the oldest, and no more are given within a day. */
export const PLUS_KEYS = 5;
/** Where a buyer writes about the page itself (billing questions go to Paddle, the seller of record). */
export const PLUS_CONTACT = 'support@liquiditymapper.com';

/** The page that sells Plus and restores it on another device, beside the app (the only page with a form or another site's script). */
export const PLUS_PAGE = 'plus/';
/** The pages a seller owes its buyers, beside the app. */
export const LEGAL = { terms: 'terms/', privacy: 'privacy/', refunds: 'refunds/' } as const;

/** Whether the page itself is served from this computer (a developer's own server): `hostname` as `location.hostname` gives it. */
export const loopbackPage = (hostname: string): boolean => hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]';
/**
 * Whether a stand-in named in the page's address (`?plus=`, `?levels=`) is used on a page served from `hostname`: off the tiers on any page, as
 * before; under them only on a page served from this computer, so a link to liquiditymapper.com can never send a pass or a Patreon key to
 * another service (Sol r2, P2-2).
 */
export const standInsAllowed = (hostname: string): boolean => !plusTiers() || loopbackPage(hostname);
/** The page's own host, as `location.hostname` gives it ('' outside a page). */
export const pageHost = (): string => typeof location === 'undefined' ? '' : location.hostname;

let read: { search: string; allowed: boolean; url: string } | null = null;

/**
 * The address in use: a local stand-in may answer while testing (`?plus=http://127.0.0.1:8799/v1`), as for the levels file
 * (`liq-url.ts`), where the page allows one (`standInsAllowed`). Read again only when the page's address changes.
 */
export function plusApi(search: string = typeof location === 'undefined' ? '' : location.search, hostname: string = pageHost()): string {
  const allowed = standInsAllowed(hostname);
  if (read?.search !== search || read.allowed !== allowed) read = { search, allowed, url: allowed ? urlFrom(search) : PLUS_API };
  return read.url;
}

function urlFrom(search: string): string {
  const asked = new URLSearchParams(search).get('plus');
  return resolveLoopbackUrl(asked, { stripTrailingSlash: true }) ?? PLUS_API;
}

/** Normalized `http:` / `https:` origin of `raw` without userinfo, or `''` when malformed. */
export function issuerOriginOf(raw: string): string {
  let u: URL;
  try { u = new URL(raw); } catch { return ''; }
  if ((u.protocol !== 'https:' && u.protocol !== 'http:') || u.username !== '' || u.password !== '') return '';
  return u.origin;
}

/** Whether `raw` is a valid `http:` / `https:` URL pointing at loopback (`localhost`, `127.0.0.1`, `[::1]`). */
export function isLoopbackOrigin(raw: string): boolean {
  let u: URL;
  try { u = new URL(raw); } catch { return false; }
  return (u.protocol === 'https:' || u.protocol === 'http:') && u.username === '' && u.password === '' && isLoopbackHost(u.hostname);
}

/**
 * Scope a local storage key, IndexedDB name, or `BroadcastChannel` name by loopback issuer origin so a local
 * `?plus=` stand-in never reads, renews, or overwrites a stored first-party membership (or another local port's).
 */
export function plusStorageName(base: string, apiUrl: string = plusApi()): string {
  const origin = issuerOriginOf(apiUrl);
  return origin && isLoopbackOrigin(origin) ? `${base}@${origin}` : base;
}

const passIssuers = new Map<string, string>();
const MAX_BOUND_PASSES = 512;

/**
 * Bind `pass` in memory to the issuer origin that produced or stored it so the bearer token cannot be replayed
 * against a different `?plus=` issuer or unpaired levels origin within the same runtime. First binding wins.
 */
export function bindPassIssuer(pass: string, apiUrl: string): void {
  const origin = issuerOriginOf(apiUrl);
  if (!pass || !origin || passIssuers.has(pass)) return;
  if (passIssuers.size >= MAX_BOUND_PASSES) {
    const oldest = passIssuers.keys().next().value;
    if (oldest !== undefined) passIssuers.delete(oldest);
  }
  passIssuers.set(pass, origin);
}

/** The issuer origin previously bound to `pass`, or `null` when not recorded by `Plus`. */
export const boundPassIssuer = (pass: string): string | null => passIssuers.get(pass) ?? null;

/** The presentation's section about the Macro view's Compass (present.ts): its locked dial there opens the sheet at it. */
export const COMPASS_SECTION = 'px-f-compass';
/** Pro's sections (present.ts `proFeatures`). */
export const PRO_SECTIONS = { skiron: 'px-f-skiron', argus: 'px-f-argus', stripe: 'px-f-stripe', data: 'px-f-data' } as const;
/** The presentation's section about Horizon (present.ts), as above. */
export const HORIZON_SECTION = 'px-f-horizon';
