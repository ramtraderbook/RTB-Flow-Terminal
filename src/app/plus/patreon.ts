/**
 * Plus through Patreon (the tiers, `PLUS_TIERS`, contract of 2026-12-02). "Log in with Patreon" (the Plus panel, the presentation's access card,
 * the Plus page) sends the browser to the Plus Worker, `<PLUS_API>/patreon/start?return=<this address without its fragment>`, which sends it to
 * Patreon and back here with a one-time claim in the fragment (`#plus-claim=<code>`), or `#plus-patreon=denied` when the visitor said no
 * (`#plus-patreon=error` when the Worker could not finish). Always the Worker's own host (`PLUS_API`, plus.liquiditymapper.com, never a stand-in
 * named in the address): the Worker binds the login to this browser by a cookie of its own (HttpOnly, SameSite=Lax) that the start sets and the
 * callback and the claim require, so the claim is sent with this site's cookies (`claimPost`) to the same host, and lives 120 s.
 *
 * The attempt (the login-forcing defence, Sol, review 2026-12-02): the press makes a random nonce, keeps it with the time in this tab's
 * `sessionStorage` (`PATREON_STARTED`, for 15 minutes) and puts it in the return address as `?plus-login=<nonce>`. Where the marker cannot be
 * kept, the login does not start and says why. On the way back the page takes the fragment and the nonce out of the address at once
 * (`history.replaceState`: a reload, a bookmark or a copied address carries neither), as it loads and whenever a fragment of ours comes to a page
 * already open (`hashchange`). Only a way back whose nonce is the pending attempt's goes on, and uses the attempt up; any other (a link carrying
 * someone else's claim, a made-up "denied") is dropped and leaves the pending attempt alone. A login that comes back to a tab with no attempt of its
 * own (a phone's Patreon app opens a new tab) is dropped too, its claim never sent, but says that it did not finish (`strayReturn`, 2026-12-08:
 * a member saw nothing at all).
 *
 * What is left on purpose: a tab duplicated while its login is under way copies `sessionStorage`, and the Worker's cookie is the browser's, so
 * the copy may finish that login instead of the tab that started it. It is the same person in the same browser, and the alternative, a login
 * window opened by the press that hands the claim back to its opener, is not wanted (coordinator, 2026-12-02).
 *
 * The claim is then traded for a key and a pass (`POST <PLUS_API>/patreon/claim {code}`, the Worker's grant, or the contract's bare
 * `{key, pass, ent, exp}`), kept exactly as a key typed in is kept (`Plus.acceptIf`, once this tab's Plus database has settled). The Worker gives
 * one stable key per Patreon account, so every login, on every device, gives the same key. A claim whose pass is below Plus's level is kept
 * too and said ("no Plus tier on this Patreon account"): the Worker takes levels from the creator's member list, so that key renews to the
 * member's level once the list has them, and a later renewal may light Plus without a new login (Worker b0fbb90).
 *
 * What came of it is held for the tab's life (`patreonOutcome`) and said in place, where the visitor looks: the Plus panel, the access card,
 * the Plus page's section. Nothing opens by itself (the owner's rule: Plus is shown only on the visitor's own click); the toolbar's Plus lamp
 * lights when Plus comes on.
 */
import { el } from '../dom.ts';
import { t } from '../i18n.ts';
import { PLUS_API, issuerOriginOf, PLUS_CONTACT, PLUS_ENT, PRO_ENT, plusTiers } from './config.ts';
import { entNamed, entOf, errorOf, parsePass, plus, readGrant, type Plus, type Post } from './pass.ts';
import { withTimeout } from './request-timeout.ts';
import { cannotHere, offlineText, onText } from './key.ts';
import { tierStanding, type TierStanding } from './tiers.ts';
import { SITE_PLUS } from './present.ts';
import { ATTEMPT_PARAM, CLOCK_BACK_MS, PATREON_STARTED, STARTED_FOR_MS, readReturn, session, type PatreonReturn, type ReturnHost, type Session } from './patreon-return.ts';

export { ATTEMPT_PARAM, PATREON_STARTED, readReturn, restoreLongReturn, type PatreonReturn, type ReturnHost, type Session } from './patreon-return.ts';
/**
 * The page's address as Patreon's login comes back to it: without its fragment (the Worker drops one anyway), and with the attempt's nonce
 * where one is given.
 */
export function returnAddress(href: string, nonce?: string): string {
  const at = href.indexOf('#'), bare = at < 0 ? href : href.slice(0, at);
  if (!nonce) return bare;
  const url = new URL(bare);
  url.searchParams.set(ATTEMPT_PARAM, nonce);
  return url.href;
}
/** Where "Log in with Patreon" sends the browser: the Plus Worker's start, told where to come back (with the attempt's nonce). */
export const patreonStartUrl = (api: string, href: string, nonce?: string): string => startFor(api, returnAddress(href, nonce));
/** The Worker's start for a return address, with a local page's challenge where there is one (`localLogin`). */
const startFor = (api: string, address: string, challenge?: string): string =>
  `${api}/patreon/start?return=${encodeURIComponent(address)}${challenge ? `&challenge=${encodeURIComponent(challenge)}` : ''}`;
/**
 * Whether a page at `href` is on this computer as a Patreon login can come back to it (the Worker's `isLoopbackOrigin`): http on 127.0.0.1 or
 * localhost, on any port (the page's local server takes another where 8787 is in use; only 8787 counted until 2026-12-08). Its claim cannot
 * carry the Worker's cookie (a cross-site request, the cookie `SameSite=Lax`), so the login is bound by a secret this tab keeps instead: the
 * start sends its SHA-256 (`challenge`), the claim the secret (`verifier`).
 */
export function localLogin(href: string): boolean {
  try { const u = new URL(href); return u.protocol === 'http:' && (u.hostname === '127.0.0.1' || u.hostname === 'localhost'); } catch { return false; }
}
/**
 * A local login's verifier (the secret its claim proves the login by): 32 random bytes in base64url (43 characters, the Worker's shape).
 * Named apart from the Paddle seed, which only the gate sends (`plus-db.ts`; the source rule in app-plus-checkout-recovery.test.mts).
 */
function newVerifier(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return base64url(bytes);
}
const base64url = (bytes: Uint8Array): string => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
/** A verifier's challenge, as the Worker checks it: base64url(SHA-256(the verifier's text)). */
export async function challengeOf(verifier: string): Promise<string> {
  return base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
}
/** The longest return address the Worker takes (its `return` decoded, in characters). */
export const RETURN_MAX = 1_024;
/**
 * The return address of an attempt: this address with the nonce (`returnAddress`); where that would pass the Worker's limit, this page's path
 * alone with the nonce (else the site's root), and the address it leaves out (`back`: this one without its fragment) kept with the attempt, to
 * be put back in the address on the way back (Sol r2, P3-8: a long query had the Worker refuse the start after the attempt was kept).
 */
export function boundedReturn(href: string, nonce: string): { address: string; back: string | null } {
  const full = returnAddress(href, nonce);
  if (full.length <= RETURN_MAX) return { address: full, back: null };
  const url = new URL(href), path = returnAddress(`${url.origin}${url.pathname}`, nonce);
  return { address: path.length <= RETURN_MAX ? path : returnAddress(`${url.origin}/`, nonce), back: returnAddress(href) };
}

/** A new attempt's nonce: 16 random bytes in base64url. */
function newNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
/**
 * This tab started the login `attempt` (with `back`, the address its return left out: `boundedReturn`, and a local page's secret, `verifier`):
 * whether the marker was kept (read back as written); a browser that keeps nothing here starts none.
 */
function markStarted(store: Session | null, attempt: { at: number; nonce: string; back?: string; verifier?: string }): boolean {
  if (!store) return false;
  try { const text = JSON.stringify(attempt); store.setItem(PATREON_STARTED, text); return store.getItem(PATREON_STARTED) === text; } catch { return false; }
}
/**
 * Whether a way back carrying `nonce` is this tab's pending attempt (started within the last 15 minutes): then the attempt is used up, and what
 * it kept is given (the address to put back, or null; a local page's secret, or null). Any other way back (null) leaves a pending attempt
 * alone; one past its time, or a marker that is not an attempt, is let go.
 */
function attemptFor(store: Session | null, nonce: string | null, now: number): { back: string | null; verifier: string | null } | null {
  if (!store) return null;
  let mark: unknown;
  try { mark = JSON.parse(store.getItem(PATREON_STARTED) ?? 'null'); } catch { mark = undefined; }
  if (mark === null) return null;
  const o = mark && typeof mark === 'object' ? mark as { at?: unknown; nonce?: unknown; back?: unknown; verifier?: unknown } : null;
  const live = !!o && typeof o.at === 'number' && typeof o.nonce === 'string' && now - o.at >= -CLOCK_BACK_MS && now - o.at <= STARTED_FOR_MS;
  if (!live) { try { store.removeItem(PATREON_STARTED); } catch { /* it goes with the tab */ } return null; }
  if (!nonce || o.nonce !== nonce) return null;
  try { store.removeItem(PATREON_STARTED); } catch { return null; }
  return { back: typeof o.back === 'string' ? o.back : null, verifier: typeof o.verifier === 'string' ? o.verifier : null };
}

/**
 * A fragment of ours taken out of the address, whatever it says, with the attempt's nonce beside it (the rest of the address kept as it was,
 * the history entry replaced, not added); any other fragment (`#guide/…`) is left alone. What it said, and the nonce it came with. The new
 * address is built from the whole one, never from its path alone: a path beginning with "//" would name another host and be refused, leaving
 * the claim in the address (Sol r2, P3-7).
 */
function readBack(host: ReturnHost): { said: PatreonReturn; nonce: string | null } {
  const said = readReturn(host.location.hash);
  if (!said) return { said: null, nonce: null };
  const query = new URLSearchParams(host.location.search), nonce = query.get(ATTEMPT_PARAM);
  try {
    const url = new URL(host.location.href);
    url.hash = '';
    if (nonce !== null) { query.delete(ATTEMPT_PARAM); const rest = query.toString(); url.search = rest ? `?${rest}` : ''; }
    host.history.replaceState(host.history.state, '', url.href);
  } catch { /* the address keeps it; it is taken once all the same */ }
  return { said, nonce };
}
/** The address an attempt's return left out (`boundedReturn`), put back in place of the bare one it came back to: of this origin only. */
function putBack(host: ReturnHost, back: string): void {
  try {
    const to = new URL(back);
    if (to.origin === new URL(host.location.href).origin) host.history.replaceState(host.history.state, '', to.href);
  } catch { /* the bare address stands */ }
}
let taken = false, listening = false;
/** The return as the page loads, read once per page: null after the first call, and when nothing of ours is there. */
export function takeReturn(host: ReturnHost): PatreonReturn {
  if (taken) return null;
  taken = true;
  return readBack(host).said;
}
/** For tests: the next `takeReturn` reads the address again. */
export function resetReturnForTests(): void { taken = false; }

/** What a claim came to: being finished, Plus on (and whether the browser keeps it), no Plus tier on the account, the visitor's no, or why not. */
export type PatreonOutcome = { kind: 'claiming' } | { kind: 'ok'; kept: boolean } | { kind: 'none' } | { kind: 'denied' } | { kind: 'error'; text: string };

/**
 * The Worker's answer to a claim, checked as a gift key's grant is (`readGrant`: the pass, the paid end, whether it renews, the server's clock),
 * with the key it gives (shaped as a key typed in) and the level the pass itself carries: what every Plus check reads, never the answer's word
 * beside it. The contract's answer is `{key, pass, ent, exp}` alone: without a paid end the pass's own expiry stands in (Sol, P1).
 */
export interface Claimed { key: string; pass: string; ent: number; until: number; renews?: boolean; now?: number }
export function readClaim(raw: unknown): Claimed | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>, ends = parsePass(o.pass)?.exp;
  const grant = readGrant(raw) ?? (ends === undefined ? null : readGrant({ ...o, until: ends }));
  if (!grant?.key || /\s/.test(grant.key)) return null;
  return { key: grant.key, pass: grant.pass, ent: entOf(grant.pass), until: grant.until, ...(grant.renews !== undefined ? { renews: grant.renews } : {}), ...(grant.now !== undefined ? { now: grant.now } : {}) };
}
/**
 * The claim's request: as `webPost` (JSON, never cached, given up after 20 s) but with this site's cookies for the Plus server (`credentials:
 * 'include'`): the Worker's login cookie on plus.liquiditymapper.com binds the claim to the browser that started the login, and a request from
 * liquiditymapper.com is of the same site, so its SameSite=Lax cookie goes. Every other request to the Plus server stays without them.
 */
export const claimPost: Post = (url, body, given) => withTimeout(async signal => {
  const answer = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), cache: 'no-store', credentials: 'include', signal });
  let parsed: unknown = null;
  try { parsed = await answer.json(); } catch (error) { if (signal.aborted) throw signal.reason ?? error; /* an answer without a JSON body says enough with its status */ }
  const wait = Number(answer.headers.get('retry-after'));
  return { status: answer.status, body: parsed, ...(Number.isFinite(wait) && wait > 0 ? { retryAfter: wait } : {}) };
}, given);
/** The level the answer states (`ent`), for an answer without a key: 0 says the account has no Plus tier. */
const levelSaid = (body: unknown): number | null => { const e = body && typeof body === 'object' ? (body as { ent?: unknown }).ent : undefined; return typeof e === 'number' && Number.isFinite(e) ? e : null; };
const loginFailed = (): string => t('The Patreon login could not be finished. Log in again.');
/**
 * A claim the Worker no longer takes (403 `invalid_claim`: used, unknown, past its 120 s, or from another browser than the one that started
 * it), right after the way back: the login expired.
 */
const loginExpired = (): string => t('The Patreon login expired. Log in again.');
/** Said where the attempt's marker cannot be kept in this tab: the login would come back to a page that could not take it, so it does not start. */
const cannotStart = (): string => t('The login cannot start: this browser does not let the page keep data in this tab.');
/** The Worker could not check Patreon (503 `upstream`, Retry-After 300), for a claim or a renewal: any pass in force is kept meanwhile. */
const patreonDown = (): string => t('Patreon could not be checked just now. Try again in a few minutes.');
/** Where a Patreon login works: the Worker refused this page's origin (403 `forbidden_origin`), or the page is somewhere else. */
const onlySite = (): string => t('Patreon login works on liquiditymapper.com, or on a local copy opened at 127.0.0.1 or localhost.');
/** Said for a login that came back to a tab which had not started it (`strayReturn`). */
const loginElsewhere = (): string => t('The Patreon login did not finish in this tab. Log in again here.');
/**
 * A fault of this site's own (415 `unsupported_media_type`, 400 `wrong_host`: the claim was not sent as the Worker takes it, or not to its
 * own address): a login again would fail the same way. The Worker's `claim` field naming the right address is never followed.
 */
const siteFault = (): string => t('The Patreon login could not be finished because of a fault on this site. Write to {email}.', { email: PLUS_CONTACT });
/** The Worker has no Patreon login to offer just now (503 `patreon_not_configured`), for a claim or a renewal: no login again helps yet (Sol r3, P3-2). */
const unavailable = (): string => t('Logging in with Patreon is not available just now. Try again later. If it lasts, write to {email}.', { email: PLUS_CONTACT });
/** A claim lives this long after the Worker made it (on the way back), and a retry is sent only with this much of it left. */
const CLAIM_LIFE_MS = 120_000, CLAIM_MARGIN_MS = 10_000;

/** What `claimPatreon` may be given instead of the page's own: the server, its address (`PLUS_API` otherwise), the membership, who is told of payments settled, the wait. */
export interface ClaimDeps {
  post?: Post; api?: () => string;
  member?: Pick<Plus, 'acceptIf' | 'generation' | 'mode' | 'subscribe'> & Partial<Pick<Plus, 'capture'>>;
  /** The payments a key taken settled (the Plus page's records), as `activateKey` tells them. */
  settled?: (ids: readonly string[]) => void;
  /** How long a tab whose Plus database is still opening (or not ready) is waited for (ms). */
  wait?: number;
  /** The wait before the one retry the Worker's busy storage asks for (tests give their own). */
  pause?: (ms: number) => Promise<void>;
  /** The clock the claim's life is judged by (tests give their own). */
  now?: () => number;
  /** A local page's secret (`localLogin`), sent with the code: the Worker binds such a login by it instead of its cookie. */
  verifier?: string;
}
/** Whether this tab's Plus database is still on its way: opening, or not ready (marked, its open slower than the first wait: Sol, P2-4). */
const pending = (member: Pick<Plus, 'mode'>): boolean => member.mode === 'opening' || member.mode === 'notready';
/** This tab's Plus database settled (`pending` no more), or `wait` ms passed: a claim is taken by a tab that can keep it. */
function settledMode(member: Pick<Plus, 'mode' | 'subscribe'>, wait: number): Promise<void> {
  if (!pending(member)) return Promise.resolve();
  return new Promise(resolve => {
    let off = (): void => {}, timer: ReturnType<typeof setTimeout> | undefined;
    const done = (): void => { if (timer !== undefined) clearTimeout(timer); off(); resolve(); };
    off = member.subscribe(() => { if (!pending(member)) done(); });
    timer = setTimeout(done, wait);
  });
}
/**
 * Trade a claim for a key and a pass, as `activateKey` takes a key typed in: the membership captured when it is sent, the answer taken only for
 * that membership (`Plus.acceptIf`). Null where there is nothing to say (the membership changed meanwhile: another tab's key stands).
 */
export async function claimPatreon(code: string, deps: ClaimDeps = {}): Promise<PatreonOutcome | null> {
  const member = deps.member ?? plus(), clock = deps.now ?? Date.now, wentBack = clock();
  await settledMode(member, deps.wait ?? 10_000);
  const began = member.capture ? member.capture() : member.generation();
  const generation = typeof began === 'number' ? began : await began;
  if (generation === null) return { kind: 'error', text: cannotHere() };
  const body = deps.verifier ? { code, verifier: deps.verifier } : { code };
  // The address the claim goes to is the issuer its pass is bound to (`Plus.acceptIf`): never stored under another one.
  const issuer = deps.api?.() ?? PLUS_API;
  const ask = async (): Promise<Awaited<ReturnType<Post>> | null> => { try { return await (deps.post ?? claimPost)(`${issuer}/patreon/claim`, body); } catch { return null; } };
  let answer = await ask();
  // The Worker's storage was busy (503 `storage`, Retry-After 5): asked once more after the wait it named, at most 10 s.
  // The Worker's storage was busy (503 `storage`): asked once more after the wait it named (Retry-After, 60 s from the Worker), if the claim
  // still lives then; a wait the claim would not outlive ends here (Sol r3, P3-1).
  if (answer?.status === 503 && errorOf(answer.body) === 'storage') {
    const wait = Math.max(1, answer.retryAfter ?? 5) * 1_000;
    if (clock() - wentBack + wait <= CLAIM_LIFE_MS - CLAIM_MARGIN_MS) {
      await (deps.pause ?? (ms => new Promise<void>(resolve => { setTimeout(resolve, ms); })))(wait);
      answer = await ask();
    }
  }
  if (!answer || answer.status !== 200) {
    const error = errorOf(answer?.body);
    if (answer?.status === 429) return { kind: 'error', text: answer.retryAfter ? t('Too many tries. Try again in {n} min.', { n: Math.max(1, Math.ceil(answer.retryAfter / 60)) }) : t('Too many tries. Try again later.') };
    if (answer?.status === 403 && error === 'invalid_claim') return { kind: 'error', text: loginExpired() };
    if (answer?.status === 503 && error === 'upstream') return { kind: 'error', text: patreonDown() };
    if (answer?.status === 503 && error === 'patreon_not_configured') return { kind: 'error', text: unavailable() };
    if (answer?.status === 403 && error === 'forbidden_origin') return { kind: 'error', text: onlySite() };
    if ((answer?.status === 415 && error === 'unsupported_media_type') || (answer?.status === 400 && error === 'wrong_host')) return { kind: 'error', text: siteFault() };
    return { kind: 'error', text: loginFailed() };
  }
  const claimed = readClaim(answer.body);
  if (!claimed) return levelSaid(answer.body) === 0 ? { kind: 'none' } : { kind: 'error', text: loginFailed() };
  // The payments waiting when it was sent are settled with it, as with a key typed in (none in plain mode).
  const settle = typeof generation === 'number' ? [] : [...generation.waiting];
  // Held in this tab should the browser not keep it (plain mode: until another tab changes the key; IDB mode: the overlay). A key below Plus's
  // level is kept as well: it renews to the member's level once the Worker's member list has them.
  const kept = await member.acceptIf(generation, { key: claimed.key, pass: claimed.pass, until: claimed.until, ...(claimed.renews !== undefined ? { renews: claimed.renews } : {}), ...(claimed.now !== undefined ? { now: claimed.now } : {}) }, settle, issuerOriginOf(issuer), true);
  if (kept === 'refused') return { kind: 'error', text: cannotHere() };
  if (kept === 'stale') return null;
  if (kept === 'kept') deps.settled?.(settle);
  return claimed.ent < PLUS_ENT ? { kind: 'none' } : { kind: 'ok', kept: kept === 'kept' };
}

let outcome: PatreonOutcome | null = null;
const listeners = new Set<() => void>();
/** What this tab's last Patreon login came to, or null (none, or nothing to say). */
export const patreonOutcome = (): PatreonOutcome | null => outcome;
/** Told whenever that changes (the panel, the access card and the Plus page draw it again). */
export function onPatreon(listener: () => void): () => void { listeners.add(listener); return () => { listeners.delete(listener); }; }
function setOutcome(next: PatreonOutcome | null): void { outcome = next; for (const listener of [...listeners]) listener(); }
/** For tests: no login in this tab. */
export function resetPatreonForTests(): void { outcome = null; taken = false; }

/** What the way back may be given instead of the page's own: the address, this tab's storage and the clock, beside the claim's. */
export type WayBackDeps = ClaimDeps & { host?: ReturnHost; session?: Session | null; now?: () => number };
/** A nonce as `newNonce` makes them. */
const NONCE = /^[A-Za-z0-9_-]{22}$/;
/**
 * Whether a way back that is no attempt of this tab's looks like a login that ended up in the wrong tab: a claim or the Worker's failure (a no
 * needs no word), with a nonce of ours, while no attempt is pending here. It gets a word and nothing more: its claim is never sent, since a link
 * someone made can look the same (the login-forcing defence).
 */
function strayReturn(said: NonNullable<PatreonReturn>, nonce: string | null, store: Session | null): boolean {
  if (said.kind !== 'claim' && said.kind !== 'failed') return false;
  if (nonce === null || !NONCE.test(nonce)) return false;
  try { return (store?.getItem(PATREON_STARTED) ?? null) === null; } catch { return true; }
}
/**
 * A way back from Patreon, as the page loads or when a fragment of ours comes to a page already open: the fragment and the nonce taken out of
 * the address at once, then, only where its nonce is this tab's pending attempt (`attemptFor`), what it says done: the claim traded for a key,
 * or the visitor's no or the Worker's failure said. Anything else is dropped, with a word only for a stray return (`strayReturn`). The promise
 * ends when the claim is answered.
 */
export function takeWayBack(host: ReturnHost, deps: WayBackDeps = {}): Promise<void> {
  const { said, nonce } = readBack(host);
  if (!said) return Promise.resolve();
  const store = deps.session === undefined ? session() : deps.session, attempt = attemptFor(store, nonce, (deps.now ?? Date.now)());
  if (!attempt) { if (strayReturn(said, nonce, store) && outcome?.kind !== 'claiming') setOutcome({ kind: 'error', text: loginElsewhere() }); return Promise.resolve(); }
  if (attempt.back !== null) putBack(host, attempt.back);
  if (said.kind === 'denied') { setOutcome({ kind: 'denied' }); return Promise.resolve(); }
  if (said.kind === 'failed' || said.kind === 'bad') { setOutcome({ kind: 'error', text: loginFailed() }); return Promise.resolve(); }
  setOutcome({ kind: 'claiming' });
  return claimPatreon(said.code, attempt.verifier ? { ...deps, verifier: attempt.verifier } : deps).then(next => { setOutcome(next); }, () => { setOutcome({ kind: 'error', text: loginFailed() }); });
}
/**
 * The page loaded (main.ts, the Plus page): under the tiers the way back from Patreon is read once (`takeWayBack`), and from then on a fragment
 * of ours that comes to the open page (`hashchange`) is taken out of the address the same way. What came of it waits for the
 * visitor to look (`patreonOutcome`), and `after` is called when something did (main.ts says a login that failed). Off the tiers nothing is read and the address is left as it is.
 */
export function takePatreonReturn(deps: WayBackDeps = {}, after: () => void = () => {}): Promise<void> {
  if (!plusTiers()) return Promise.resolve();
  const host = deps.host ?? (typeof location === 'undefined' || typeof history === 'undefined' ? null : { location, history });
  if (!host) return Promise.resolve();
  // Only where it came to something new: another fragment (the guide's) does not say an old failure again.
  const take = (): Promise<void> => { const was = outcome; return takeWayBack(host, deps).then(() => { if (outcome !== was) after(); }); };
  if (!listening && !deps.host && typeof addEventListener === 'function') { listening = true; addEventListener('hashchange', () => { void take(); }); }
  if (taken) return Promise.resolve();
  taken = true;
  return take();
}

/**
 * "Log in with Patreon": a new attempt (its nonce) kept in this tab (`PATREON_STARTED`), then to the Worker's start with the nonce in the
 * return address. On a page on this computer (`localLogin`) the attempt keeps a new verifier too, and the start carries its challenge
 * (`challengeOf`, made before the browser goes: the claim will need the verifier). Where the attempt cannot be kept the login does not start,
 * and that is said where the press was made. Only ever on the visitor's own press. Whether it went.
 */
export function startPatreon(go: (url: string) => void = url => { location.assign(url); }, href: string = location.href, api: string = PLUS_API, store: Session | null = session(), now: number = Date.now(), nonce: string = newNonce(),
  verifier: string | null = localLogin(href) ? newVerifier() : null): boolean {
  setOutcome(null);
  const { address, back } = boundedReturn(href, nonce);
  if (!markStarted(store, { at: now, nonce, ...(back === null ? {} : { back }), ...(verifier === null ? {} : { verifier }) })) { setOutcome({ kind: 'error', text: cannotStart() }); return false; }
  if (verifier === null) { go(startFor(api, address)); return true; }
  // A page on this computer: off once its challenge is made (the digest answers asynchronously; a page there always has it).
  void challengeOf(verifier).then(challenge => { go(startFor(api, address, challenge)); }, () => { setOutcome({ kind: 'error', text: loginFailed() }); });
  return true;
}

/** Whether this page runs in another page's frame, where the trip to Patreon could not come back (the Worker refuses a framed start). */
function framed(): boolean {
  if (typeof window === 'undefined') return false;
  try { return window.top !== window.self; } catch { return true; }
}
/** The site's own origins, the only top-level ones whose return address the Worker takes for a login (CONTRACT.md, compared exactly). */
export const LOGIN_ORIGINS: readonly string[] = ['https://liquiditymapper.com', 'https://www.liquiditymapper.com'];
const pageOrigin = (): string => typeof location === 'undefined' ? '' : location.origin;
/**
 * Whether a login can start from this page: at top level, on the site's own origin or on this computer (`localLogin`, whose login a secret of
 * this tab binds: 2026-12-03; before, a page served from this computer started a login whose claim always failed, and said so). A copy served
 * from anywhere else (another computer, a tunnel) would send a return address the Worker refuses (Sol r4 and r5,
 * P3), and a framed page could not come back.
 */
export function loginHere(o: { framed?: boolean; origin?: string; hostname?: string } = {}): boolean {
  if (o.framed ?? framed()) return false;
  const origin = o.origin ?? pageOrigin();
  return LOGIN_ORIGINS.includes(origin) || localLogin(origin);
}
/**
 * "Log in with Patreon" pressed: where the login cannot start or come back (a framed page, a copy served from another origin), the Plus page
 * opens at top level on the site, in a new tab, where it can (Sol r3, P3-2; r5, P3); else the login starts here (`startPatreon`). Only ever on
 * the visitor's own press.
 */
export function pressLogin(o: { framed?: boolean; origin?: string; hostname?: string; open?: (url: string) => void; start?: () => void } = {}): 'opened' | 'started' {
  if (!loginHere(o)) { (o.open ?? (url => { window.open(url, '_blank', 'noopener'); }))(SITE_PLUS); return 'opened'; }
  (o.start ?? (() => { startPatreon(); }))();
  return 'started';
}

/** What the login says and offers. */
export interface PatreonView {
  /** Where the membership stands under the tiers: its tone and words, or null (no key: nothing to say). */
  status: { tone: 'ok' | 'checking' | 'error' | 'plain'; text: string } | null;
  /** What this tab's last login came to (being finished, cancelled, no Plus tier, why not), or null. */
  said: { tone: 'checking' | 'error' | 'plain'; text: string } | null;
  /**
   * Whether "Log in with Patreon" is offered: whenever no pass of Plus's level is in force and no login is being finished, an old key being
   * checked or failing to renew included (Sol, P2-5).
   */
  login: boolean;
  /**
   * Said beside the login, or null: on a page that can start none (`loginHere`: another computer's copy, a tunnel), where a Patreon login works;
   * a press there opens liquiditymapper.com (Sol r2, P3-9).
   */
  note: string | null;
}
/**
 * The login's view from where the membership stands (`tierStanding`: a key whose pass has no Plus level reads as no Plus) and the last login.
 * No date is said: Patreon does not tell how long a member has paid for, and the Worker's paid end is only the pass's (a day at most), so
 * "until tomorrow" would read as Plus ending tomorrow. A membership this browser could not keep (`unstored`) says it holds in this tab only;
 * a page that can start no login (`elsewhere`) says where it works.
 */
export function patreonView(m: { standing: TierStanding; why: string; unverified: boolean; unstored?: boolean; elsewhere?: boolean; levelled?: boolean; upstream?: boolean; unavailable?: boolean; pro?: boolean }, last: PatreonOutcome | null): PatreonView {
  // A member who joined a moment ago is not in the Worker's member list yet: a login again makes it look once more (coordinator, 2026-12-02).
  const noTier = t('No Plus tier on this Patreon account. Joined just now? Log in again in a minute.');
  // Below Plus's level: a Patreon login's key (its pass names a level: the member list does not hold a Plus tier for it yet), or a gift key's.
  const status: PatreonView['status'] = m.standing === 'on' ? { tone: 'ok', text: m.pro ? (m.unstored ? t('Pro is on in this tab only.') : t('Pro is on in this browser.')) : m.unstored ? t('Plus is on in this tab only.') : onText(null) }
    : m.standing === 'below' ? { tone: 'plain', text: m.levelled ? noTier : t('Your key no longer opens Plus.') }
      : m.standing === 'ended' ? { tone: 'plain', text: m.why === 'membership_ended' ? t('Your Patreon membership no longer includes Plus.') : t('Plus has ended in this browser. Everything free stays.') }
        : m.standing === 'checking' ? (m.unverified ? { tone: 'error', text: m.upstream ? patreonDown() : m.unavailable ? unavailable() : offlineText() } : { tone: 'checking', text: t('Checking Plus with the server…') })
          : null;
  const told: PatreonView['said'] = last?.kind === 'claiming' ? { tone: 'checking', text: t('Logging in with Patreon…') }
    : last?.kind === 'none' ? { tone: 'plain', text: noTier }
      : last?.kind === 'denied' ? { tone: 'plain', text: t('Patreon login cancelled.') }
        : last?.kind === 'error' ? { tone: 'error', text: last.text } : null;
  // Said once: a login's "no Plus tier" beside a key that says the same.
  const said = told && status && told.text === status.text ? null : told;
  const login = m.standing !== 'on' && last?.kind !== 'claiming';
  return { status, said, login, note: login && m.elsewhere === true ? onlySite() : null };
}
/** Where this browser stands under the tiers now: its membership and the level of its pass. */
export const patreonStanding = (member: Pick<Plus, 'state' | 'pass'> = plus()): TierStanding => tierStanding(member.state, entOf(member.pass()));
/**
 * The login's view for this browser now (the membership's fields a test's stand-in lacks read as none). Plus is on in this tab only where the
 * membership in force now could not be stored (`Plus.unstored`: the database's overlay, or a login's held unsaved in plain mode), never from
 * what a past login said: a Try again that stored it says so at once (Sol r2, P3-4). On a page that can start no
 * login (its origin; a frame on the site says nothing) the login says where it works.
 */
export function patreonNow(member: Pick<Plus, 'state' | 'pass'> & Partial<Pick<Plus, 'why' | 'unverified' | 'unstored' | 'unverifiedWhy'>> = plus(), origin: string = pageOrigin()): PatreonView {
  const pass = member.pass(), unverified = member.unverified ?? false, standing = tierStanding(member.state, entOf(pass));
  // A grant of Plus's level in force (from this tab or another) supersedes what an earlier login said ("No Plus tier", cancelled, failed):
  // that is let go, without a word to the listeners, as the surfaces are drawn now (Sol r3, P3-3).
  if (standing === 'on' && outcome !== null && outcome.kind !== 'claiming') outcome = null;
  return patreonView({ standing, why: member.why ?? '', unverified, unstored: member.unstored === true, elsewhere: origin !== '' && !loginHere({ framed: false, origin }),
    levelled: entNamed(pass), pro: entOf(pass) >= PRO_ENT, upstream: unverified && member.unverifiedWhy === 'upstream', unavailable: unverified && member.unverifiedWhy === 'not_configured' }, outcome);
}

/** What a login that just came back and left Plus off has to say (it failed, or the account has no Plus tier), or null (it worked, or the visitor cancelled it). */
export function loginTrouble(view: () => PatreonView = patreonNow): string | null {
  if (outcome?.kind !== 'error' && outcome?.kind !== 'none') return null;
  const v = view();
  return v.login ? v.said?.text ?? v.status?.text ?? null : null;
}

/**
 * The login drawn from its view: the standing and what the last login came to, each a status line, and "Log in with Patreon" (its `data-focus`
 * lets a panel drawn again give the keyboard back to it; `id` does the same on the Plus page). No key field, no price.
 */
export function patreonBox(view: PatreonView, o: { start?: () => void; id?: string } = {}): HTMLElement {
  const line = (p: { tone: string; text: string }, cls: string): HTMLElement => el('p', { class: `${cls} ${p.tone}`, role: 'status' },
    ...(p.tone === 'checking' ? [el('span', { class: 'spin', ariaHidden: 'true' })] : p.tone === 'plain' ? [] : [el('span', { class: 'pt-mark', ariaHidden: 'true' })]),
    el('span', { textContent: p.text }));
  const parts: HTMLElement[] = [];
  if (view.status) parts.push(line(view.status, 'pt-status'));
  if (view.said) parts.push(line(view.said, 'pt-said'));
  if (view.login) {
    const go = el('button', { type: 'button', class: 'pt-login', textContent: t('Log in with Patreon'), onclick: () => { (o.start ?? (() => { pressLogin(); }))(); } });
    go.dataset.focus = 'pt-login';
    if (o.id) go.id = o.id;
    parts.push(go);
    if (view.note) parts.push(el('p', { class: 'pt-note', textContent: view.note }));
  }
  return el('div', { class: 'pt-box' }, ...parts);
}
