// The tiers (contract of 2026-12-02, page lane): `PLUS_TIERS` beside `PLUS_FREE`, Plus judged by the level its pass carries (`ent`), Patreon's
// login in place of the key box, the comparison lock on the splits of traders, the Depth history before the free days locked again (Addendum
// A), and nothing of Plus opening by itself. One test for each row of the switch table, then the parts.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { DAY_MS, PLUS_API, PLUS_ENT, PLUS_FREE, PLUS_TIERS, freeFrom, horizonEnt, loopbackPage, plusApi, plusOnSale, plusPlaced, plusTiers, setPlusFreeForTests, setPlusTiersForTests, standInsAllowed } from '../src/app/plus/config.ts';
import { PLUS_GEN_STORE, PLUS_STORE, Plus, entOf, plus, plusEnt, type Post } from '../src/app/plus/pass.ts';
import { DEPTH_HISTORY_ACCESS, depthHistoryPass, plusLit, tierStanding } from '../src/app/plus/tiers.ts';
import { ATTEMPT_PARAM, PATREON_STARTED, RETURN_MAX, boundedReturn, claimPatreon, claimPost, patreonBox, patreonNow, patreonOutcome, patreonStartUrl, patreonView, pressLogin, readClaim, readReturn, resetPatreonForTests, restoreLongReturn, returnAddress, startPatreon, takePatreonReturn, takeReturn, takeWayBack, type ReturnHost, type Session } from '../src/app/plus/patreon.ts';
import { LOGIN_ORIGINS, challengeOf, localLogin, loginHere, loginTrouble } from '../src/app/plus/patreon.ts';
import { createHash } from 'node:crypto';
import { createStatusPop, plusButtonAction, popView, type PopUi } from '../src/app/plus/panel.ts';
import { closeSheet, openSheet } from '../src/app/plus/sheet.ts';
import { LiqPane } from '../src/app/panes/liq-pane.ts';
import { Store, initialState } from '../src/app/store.ts';
import { LIQ_LEVELS_URL, liqLevelsUrl, readLiqLevels, type LiqLevelSettings } from '../src/app/liq-url.ts';
import { chosenSplit, compareLocked, depthView, liveDepthView, liveSplit, liveView, lockedChoice, lockedNote } from '../src/app/liq-view.ts';
import { chipState, lockedCell, phoneColumns, phoneSplit, pressWhat, pressWho } from '../src/app/liq-chips.ts';
import { createLevelsControl, pressGroup, pressSplit, type LevelsModel } from '../src/app/levels-control.ts';
import { LIQ_REFUSED, LiqHistory, dayText, isRefusal } from '../src/app/liq-history.ts';
import { DataLink, withLink } from '../src/app/plus/link.ts';
import { DepthRangeSummary, depthHeldKey, type DepthPaneHeld } from '../src/app/range/depth-lines.ts';
import { depthUnderSplit } from '../src/app/liq-words.ts';
import { FakeElement, FakePage } from './fake-dom.mts';
import { buildConnectAi } from '../src/app/ai-connect/panel.ts';
import { API, HOUR, KEY_A, NOW, browser, grantOf, slowPost, until } from './plus-browser-double.mts';
import { PlusDb, readSeed } from '../src/app/plus/plus-db.ts';

const b64url = (text: string): string => Buffer.from(text, 'utf8').toString('base64url');
/** A pass of the Worker's shape, with a level (`ent`) or without one (a gift's). */
const passWith = (sub: string, exp: number, ent?: unknown): string => `v1.${b64url(JSON.stringify(ent === undefined ? { sub, exp } : { sub, exp, ent }))}.c2lnbmF0dXJl`;
/** A key of the Worker's shape for a Patreon account: `patreon_<digits>.<43 base64url characters>`. */
const PATREON_KEY = `patreon_4821193.${'k'.repeat(43)}`;
/** The Worker's answer to a claim, a gift grant's fields and more (`{key, pass, ent, exp, until, paidUntil, status, now, renews}`). */
const claimed = (ent: number, exp: number, now = Date.now(), paidUntil = exp): Record<string, unknown> => ({ key: PATREON_KEY, pass: passWith('patreon:4821193:0', exp, ent), ent, exp, until: exp, paidUntil, status: 'patreon', now, renews: false });
/** The nonce of the attempt the tests start. */
const NONCE = 'n0nce-of-this-attempt_0123';
/** A tab's `sessionStorage`, holding the login it started at `at` with `nonce` (null: none). */
function tab(at: number | null, nonce = NONCE): Session & { data: Map<string, string> } {
  const data = new Map<string, string>(at === null ? [] : [[PATREON_STARTED, JSON.stringify({ at, nonce })]]);
  return { data, getItem: k => data.get(k) ?? null, setItem: (k, v) => { data.set(k, v); }, removeItem: k => { data.delete(k); } };
}
/** The page's shared membership holding a pass of level `ent` (undefined: a gift key's pass, which has none), for a day. */
function holding(ent: number | undefined): void {
  plus().accept({ key: ent === undefined ? KEY_A : PATREON_KEY, pass: passWith(ent === undefined ? 'gift_aaaa' : 'patreon:1:0', Date.now() + 23 * HOUR, ent), until: 0 });
}
const none = (): void => { plus().forget(); };
const choice = (s: Partial<LiqLevelSettings>): LiqLevelSettings => readLiqLevels({ liq: true, stops: false, takes: false, ...s });
const GROUPS = choice({ split: 'groups' }), PNL = choice({ split: 'pnl' }), COHORTS = choice({ split: 'cohorts' }), KINDS = choice({ stops: true, split: 'kinds' });
/** The site's origin, as the tests' addresses carry it. */
const SITE = 'https://liquiditymapper.com';
/** An address and history that remember what was done to them (the whole address, `href`, moves with each replacement). */
function host(hash: string, pathname = '/', search = '?coin=ETH'): ReturnHost & { replaced: string[]; location: { pathname: string } } {
  const replaced: string[] = [];
  const location = { hash, pathname, search, get href(): string { return `${SITE}${this.pathname}${this.search}${this.hash}`; } };
  const h = { replaced, location, history: { state: null as unknown, replaceState(_s: unknown, _t: string, url?: string | URL | null) {
    replaced.push(String(url));
    const to = new URL(String(url), location.href);
    location.hash = to.hash; location.pathname = to.pathname; location.search = to.search;
  } } };
  return h;
}
/** The way back as the Worker sends it: the fragment, and the attempt's nonce in the return address's query (`?coin=ETH&plus-login=…`). */
const back = (hash: string, nonce: string | null = NONCE): ReturnType<typeof host> => host(hash, '/', `?coin=ETH${nonce === null ? '' : `&${ATTEMPT_PARAM}=${nonce}`}`);
const reset = (): void => { setPlusTiersForTests(null); setPlusFreeForTests(null); none(); resetPatreonForTests(); };

test('the shipped switches since the launch: PLUS_FREE and PLUS_TIERS both true (the tiers in force, never on sale)', () => {
  reset();
  assert.equal(PLUS_FREE, true); assert.equal(PLUS_TIERS, true, 'the tiers are on since the launch');
  assert.equal(plusTiers(), true); assert.equal(plusPlaced(), true, 'the Plus button'); assert.equal(plusOnSale(), false);
  reset();
});

test('the switch table, PLUS_FREE true and PLUS_TIERS false (the page before the launch): unchanged from 8bb51c43', async () => {
  reset(); setPlusTiersForTests(false);
  assert.equal(PLUS_FREE, true);
  assert.equal(plusTiers(), false); assert.equal(plusPlaced(), false, 'no Plus button'); assert.equal(plusOnSale(), false);
  for (const ent of [undefined, 0, 10]) {
    if (ent === undefined) none(); else holding(ent);
    assert.equal(compareLocked(), false, 'nothing locked whatever the pass');
    assert.equal(liveSplit(PNL)?.split, 'pnl'); assert.equal(liveSplit(GROUPS)?.split, 'groups'); assert.equal(liveSplit(COHORTS)?.split, 'cohorts');
    assert.equal(lockedNote(PNL), null);
    assert.equal(depthHistoryPass(Date.now()), '', 'the Depth history asked with no pass: the server serves it all');
  }
  none();
  assert.equal(DEPTH_HISTORY_ACCESS.onSale?.(), false); assert.equal(DEPTH_HISTORY_ACCESS.windowed?.(), false);
  assert.equal(plusButtonAction('none'), 'sheet'); assert.equal(plusButtonAction('on'), 'status');
  // The way back from Patreon is not read, and the address is left as it is.
  const h = host('#plus-claim=abcdefghijklmnopqrstuvwxyz');
  await takePatreonReturn({ host: h, post: async () => { throw new Error('not asked'); } });
  assert.deepEqual(h.replaced, []); assert.equal(h.location.hash, '#plus-claim=abcdefghijklmnopqrstuvwxyz'); assert.equal(patreonOutcome(), null);
  reset();
});

test('the switch table, PLUS_TIERS true with no pass (ent 0): the Plus button is placed, the comparison is locked, the old Depth days closed', () => {
  reset(); setPlusTiersForTests(true);
  assert.equal(plusTiers(), true); assert.equal(plusPlaced(), true); assert.equal(plusOnSale(), false, 'never on sale: the Paddle rows stay off');
  assert.equal(plusEnt(), 0); assert.equal(compareLocked(), true); assert.equal(plusLit(), false);
  for (const s of [GROUPS, PNL, COHORTS]) assert.equal(liveSplit(s), null, `${s.split}: not split`);
  assert.equal(liveSplit(KINDS)?.split, 'kinds', 'liquidations beside stops stay free');
  assert.equal(liveView(choice({ group: 'losing' })).group, 'losing', 'a single group stays free');
  assert.equal(plusButtonAction(plus().state), 'sheet', 'no key: the presentation');
  assert.equal(depthHistoryPass(Date.now()), null, 'no pass: the days before the free ones are closed');
  assert.equal(DEPTH_HISTORY_ACCESS.onSale?.(), true); assert.equal(DEPTH_HISTORY_ACCESS.windowed?.(), true);
  reset();
});

test('the switch table, PLUS_TIERS true with a pass of level 10 and of level 100: everything open, the Depth history read with the pass', () => {
  for (const ent of [10, 100]) {
    reset(); setPlusTiersForTests(true); holding(ent);
    assert.equal(plusEnt(), ent); assert.ok(plusEnt() >= PLUS_ENT);
    assert.equal(compareLocked(), false, `ent ${ent}`); assert.equal(plusLit(), true);
    assert.equal(liveSplit(PNL)?.split, 'pnl'); assert.equal(liveSplit(GROUPS)?.split, 'groups'); assert.equal(liveSplit(COHORTS)?.split, 'cohorts');
    assert.equal(lockedNote(PNL), null);
    assert.equal(depthHistoryPass(Date.now()), plus().pass(), 'the pass goes with the older days (or the link it opens)');
    assert.equal(tierStanding(plus().state, plusEnt()), 'on');
    assert.equal(plusButtonAction(plus().state), 'status');
  }
  reset();
});

test('the switch table, PLUS_TIERS true with a gift key whose pass has no ent: it reads as no Plus', () => {
  reset(); setPlusTiersForTests(true); holding(undefined);
  assert.equal(plus().state, 'on', 'the pass itself is good'); assert.equal(plusEnt(), 0, 'but it carries no level');
  assert.equal(compareLocked(), true); assert.equal(plusLit(), false); assert.equal(depthHistoryPass(Date.now()), null);
  assert.equal(tierStanding(plus().state, plusEnt()), 'below');
  assert.equal(plusButtonAction(plus().state), 'sheet', 'a key that opens nothing: the presentation, whose foot holds the login and its Remove');
  const view = popView({ state: 'on', until: null, key: KEY_A, unverified: false, ent: 0 }, { mode: 'idle', revealed: null, removed: false }, true);
  assert.equal(view.key, null, 'no key shown'); assert.equal(view.entry, false, 'no key field'); assert.equal(view.patreon, true);
  assert.deepEqual(patreonView({ standing: 'below', why: '', unverified: false }, null), { status: { tone: 'plain', text: 'Your key no longer opens Plus.' }, said: null, login: true, note: null });
  reset();
});

test('the switch table, PLUS_FREE false: the old Paddle states, never tiered and never on sale', () => {
  reset(); setPlusFreeForTests(false); setPlusTiersForTests(true);
  assert.equal(plusTiers(), false, 'the tiers count only while Plus is free'); assert.equal(plusPlaced(), true, 'the Plus button, as while Plus was sold');
  assert.equal(plusOnSale(), false); assert.equal(compareLocked(), false);
  assert.equal(depthHistoryPass(Date.now()), null, 'the membership\'s own pass, none here');
  reset();
});

test('plusEnt is the level of the good pass in force, 0 without one; a level that is not a whole number above 0 reads as 0', () => {
  const exp = Date.now() + 23 * HOUR;
  assert.equal(entOf(passWith('a', exp, 10)), 10); assert.equal(entOf(passWith('a', exp, 100)), 100);
  for (const bad of [undefined, 0, -10, 1.5, '10', null, Number.NaN]) assert.equal(entOf(passWith('a', exp, bad)), 0, String(bad));
  assert.equal(entOf('not a pass'), 0); assert.equal(entOf(null), 0);
  const m = new Plus(null, async () => { throw new Error('not asked'); }, () => Date.now(), () => 'https://plus.liquiditymapper.com/v1');
  assert.equal(plusEnt(undefined, m), 0, 'no membership');
  m.accept({ key: PATREON_KEY, pass: passWith('patreon:1:0', exp, 10), until: 0 });
  assert.equal(plusEnt(undefined, m), 10);
  assert.equal(plusEnt(exp + HOUR, m), 0, 'a pass that ran out counts for nothing');
  assert.equal(m.until, null, 'no paid end written');
});

test('the return from Patreon is read once, taken out of the address at once, and only a fragment of ours is', () => {
  assert.deepEqual(readReturn('#plus-claim=abcdefghijklmnop_-12'), { kind: 'claim', code: 'abcdefghijklmnop_-12' });
  assert.deepEqual(readReturn('#plus-patreon=denied'), { kind: 'denied' });
  assert.deepEqual(readReturn('#plus-claim=short'), { kind: 'bad' }); assert.deepEqual(readReturn('#plus-claim=a b c d e f g h i j k'), { kind: 'bad' });
  assert.deepEqual(readReturn('#plus-patreon=other'), { kind: 'bad' });
  assert.equal(readReturn('#guide/mirror'), null); assert.equal(readReturn(''), null);
  resetPatreonForTests();
  const h = host('#plus-claim=abcdefghijklmnopqrstuvwxyz', '/plus/', '?levels=x');
  assert.deepEqual(takeReturn(h), { kind: 'claim', code: 'abcdefghijklmnopqrstuvwxyz' });
  assert.deepEqual(h.replaced, [`${SITE}/plus/?levels=x`], 'replaced (not pushed), the path and query kept, the fragment gone');
  assert.equal(takeReturn(host('#plus-claim=abcdefghijklmnopqrstuvwxyz')), null, 'once a page');
  resetPatreonForTests();
  const g = host('#guide/mirror');
  assert.equal(takeReturn(g), null); assert.deepEqual(g.replaced, [], 'another fragment is left alone');
  resetPatreonForTests();
});

test('"Log in with Patreon" goes to the Worker\'s start with this address, no fragment and the attempt\'s nonce, and only when pressed', () => {
  assert.equal(returnAddress('https://liquiditymapper.com/?coin=ETH#guide/mirror'), 'https://liquiditymapper.com/?coin=ETH');
  assert.equal(returnAddress('https://liquiditymapper.com/?coin=ETH#x', NONCE), `https://liquiditymapper.com/?coin=ETH&plus-login=${NONCE}`);
  assert.equal(patreonStartUrl('https://plus.liquiditymapper.com/v1', 'https://liquiditymapper.com/plus/#x'), 'https://plus.liquiditymapper.com/v1/patreon/start?return=https%3A%2F%2Fliquiditymapper.com%2Fplus%2F');
  const went: string[] = [], store = tab(null);
  assert.equal(startPatreon(url => { went.push(url); }, 'https://liquiditymapper.com/?coin=SOL#plus-patreon=denied', 'https://plus.liquiditymapper.com/v1', store, 5_000, NONCE), true);
  assert.deepEqual(went, [`https://plus.liquiditymapper.com/v1/patreon/start?return=https%3A%2F%2Fliquiditymapper.com%2F%3Fcoin%3DSOL%26plus-login%3D${NONCE}`]);
  assert.deepEqual(JSON.parse(store.data.get(PATREON_STARTED)!), { at: 5_000, nonce: NONCE });
  // A new attempt makes a nonce of its own (16 random bytes), and on the site no secret.
  const fresh = tab(null);
  startPatreon(() => {}, 'https://liquiditymapper.com/', undefined, fresh);
  assert.match((JSON.parse(fresh.data.get(PATREON_STARTED)!) as { nonce: string }).nonce, /^[A-Za-z0-9_-]{22}$/);
  assert.equal((JSON.parse(fresh.data.get(PATREON_STARTED)!) as { verifier?: string }).verifier, undefined);
});

test('on this computer (127.0.0.1, localhost, any port) a login keeps a secret in the tab and sends its SHA-256 with the start; anywhere else does not', async () => {
  const secret = 'S'.repeat(43), challenge = createHash('sha256').update(secret).digest('base64url');
  assert.equal(await challengeOf(secret), challenge, 'the Worker\'s challenge: base64url(SHA-256(the secret))');
  for (const page of ['http://127.0.0.1:8787/?coin=SOL#plus-patreon=denied', 'http://localhost:8787/plus/', 'http://127.0.0.1:8788/', 'http://localhost:5173/', 'http://localhost/']) {
    assert.equal(localLogin(page), true, page);
    const store = tab(null);
    const went = new Promise<string>(resolve => { assert.equal(startPatreon(resolve, page, 'https://plus.liquiditymapper.com/v1', store, 5_000, NONCE, secret), true); });
    assert.deepEqual(JSON.parse(store.data.get(PATREON_STARTED)!), { at: 5_000, nonce: NONCE, verifier: secret }, 'kept before the browser goes');
    const url = new URL(await went);
    assert.equal(url.searchParams.get('challenge'), challenge, page);
    assert.equal(url.searchParams.get('return'), `${page.split('#')[0]!}${page.includes('?') ? '&' : '?'}plus-login=${NONCE}`);
  }
  // Made by default on a page there (32 random bytes), never on the site, another computer, or this one over https or by another name.
  const made = tab(null);
  await new Promise<void>(resolve => { startPatreon(() => { resolve(); }, 'http://127.0.0.1:8787/', 'https://plus.liquiditymapper.com/v1', made, 5_000, NONCE); });
  assert.match((JSON.parse(made.data.get(PATREON_STARTED)!) as { verifier: string }).verifier, /^[A-Za-z0-9_-]{43}$/);
  for (const page of ['https://localhost:8787/', 'http://192.168.1.5:8787/', 'http://localhost.evil.example:8787/', 'http://127.0.0.1.evil.example/', 'http://[::1]:8787/', 'https://liquiditymapper.com/']) {
    assert.equal(localLogin(page), false, page);
    const store = tab(null), sent: string[] = [];
    startPatreon(url => { sent.push(url); }, page, 'https://plus.liquiditymapper.com/v1', store, 5_000, NONCE);
    assert.equal(sent.length, 1, `${page}: off at once`); assert.equal(new URL(sent[0]!).searchParams.get('challenge'), null, page);
    assert.equal((JSON.parse(store.data.get(PATREON_STARTED)!) as { verifier?: string }).verifier, undefined, page);
  }
});

test('a local login\'s way back sends the tab\'s secret with the code; one without a secret sends the code alone', async () => {
  reset(); setPlusTiersForTests(true);
  const exp = Date.now() + 23 * HOUR, code = 'abcdefghijklmnopqrstuvwxyz', secret = 'S'.repeat(43);
  const local = plain(() => ({ status: 200, body: claimed(10, exp) }));
  const store = tab(null);
  store.data.set(PATREON_STARTED, JSON.stringify({ at: Date.now(), nonce: NONCE, verifier: secret }));
  await takeWayBack(back(`#plus-claim=${code}`), { member: local.m, post: local.post, session: store, api: () => 'https://plus.liquiditymapper.com/v1' });
  assert.deepEqual(local.asked, [{ url: 'https://plus.liquiditymapper.com/v1/patreon/claim', body: { code, verifier: secret } }]);
  assert.equal(store.data.has(PATREON_STARTED), false, 'the attempt is used up with its secret');
  assert.deepEqual(patreonOutcome(), { kind: 'ok', kept: true });
  reset(); setPlusTiersForTests(true);
  const site = plain(() => ({ status: 200, body: claimed(10, exp) }));
  await takeWayBack(back(`#plus-claim=${code}`), { member: site.m, post: site.post, session: tab(Date.now()), api: () => 'https://plus.liquiditymapper.com/v1' });
  assert.deepEqual(site.asked, [{ url: 'https://plus.liquiditymapper.com/v1/patreon/claim', body: { code } }]);
  reset();
});

test('where this tab cannot keep the attempt, the login does not start and says why in place (Sol, P2-4)', () => {
  reset(); setPlusTiersForTests(true);
  const refusing: Session = { getItem: () => null, setItem: () => { throw new DOMException('full', 'QuotaExceededError'); }, removeItem: () => {} };
  const forgetting: Session = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
  for (const store of [refusing, forgetting, null]) {
    const went: string[] = [];
    assert.equal(startPatreon(url => { went.push(url); }, 'https://liquiditymapper.com/', undefined, store, Date.now(), NONCE), false);
    assert.deepEqual(went, [], 'not sent to Patreon');
    assert.deepEqual(patreonOutcome(), { kind: 'error', text: 'The login cannot start: this browser does not let the page keep data in this tab.' });
    assert.equal(patreonView({ standing: 'none', why: '', unverified: false }, patreonOutcome()).said?.text, 'The login cannot start: this browser does not let the page keep data in this tab.');
  }
  reset();
});

/** A membership in plain mode (no database) over memory, and a Worker that answers the claim. */
function plain(answer: (url: string, body: unknown) => { status: number; body: unknown; retryAfter?: number } | null): { m: Plus; asked: { url: string; body: unknown }[]; post: Post } {
  const data = new Map<string, string>(), asked: { url: string; body: unknown }[] = [];
  const post: Post = async (url, body) => { asked.push({ url, body }); const a = answer(url, body); if (!a) throw new TypeError('Failed to fetch'); return a; };
  const m = new Plus({ getItem: k => data.get(k) ?? null, setItem: (k, v) => { data.set(k, v); }, removeItem: k => { data.delete(k); } }, post, () => Date.now(), () => 'https://plus.liquiditymapper.com/v1');
  return { m, asked, post };
}

test('a claim is POSTed once and kept exactly as a key typed in; no Plus tier, a refusal, a rate limit and no answer are each said', async () => {
  const exp = Date.now() + 23 * HOUR, code = 'abcdefghijklmnopqrstuvwxyz', paid = Date.now() + 30 * 24 * HOUR;
  const ok = plain(() => ({ status: 200, body: claimed(10, exp, Date.now(), paid) }));
  assert.deepEqual(await claimPatreon(code, { member: ok.m, post: ok.post, api: () => 'https://plus.liquiditymapper.com/v1' }), { kind: 'ok', kept: true });
  assert.deepEqual(ok.asked, [{ url: 'https://plus.liquiditymapper.com/v1/patreon/claim', body: { code } }]);
  assert.equal(ok.m.key, PATREON_KEY); assert.equal(ok.m.state, 'on'); assert.equal(plusEnt(undefined, ok.m), 10);
  assert.equal(ok.m.until, paid, 'kept as a gift grant is: the paid end it names'); assert.equal(ok.m.renews, false);
  const SERVER_NOW = 1_800_000_000_000;
  assert.deepEqual(readClaim(claimed(10, exp, SERVER_NOW)), { key: PATREON_KEY, pass: passWith('patreon:4821193:0', exp, 10), ent: 10, until: exp, renews: false, now: SERVER_NOW });
  assert.equal(readClaim({ ...claimed(10, exp), key: 'patreon_1 has spaces' }), null);
  assert.equal(readClaim({ ...claimed(10, exp), ent: 100 })?.ent, 10, 'the level is the pass\'s own, never the answer\'s word beside it');
  // The contract's answer alone, {key, pass, ent, exp}: the pass's own expiry stands in for the paid end (Sol, P1).
  const bare = { key: PATREON_KEY, pass: passWith('patreon:4821193:0', exp, 10), ent: 10, exp };
  assert.deepEqual(readClaim(bare), { key: PATREON_KEY, pass: bare.pass, ent: 10, until: exp });
  const four = plain(() => ({ status: 200, body: bare }));
  assert.deepEqual(await claimPatreon(code, { member: four.m, post: four.post }), { kind: 'ok', kept: true });
  assert.equal(four.m.key, PATREON_KEY); assert.equal(plusEnt(undefined, four.m), 10);
  assert.equal(readClaim({ key: PATREON_KEY, pass: 'not a pass', ent: 10, exp }), null, 'no pass, no grant');
  // A pass carrying more claims than the page reads (the Worker's `lim`) is read all the same.
  assert.equal(entOf(`v1.${b64url(JSON.stringify({ sub: 'patreon:1:0', exp, ent: 10, lim: exp + 48 * HOUR, env: 'live' }))}.c2ln`), 10);
  const hundred = plain(() => ({ status: 200, body: claimed(100, exp) }));
  assert.equal((await claimPatreon(code, { member: hundred.m, post: hundred.post }))?.kind, 'ok');
  // The Worker's storage busy: asked once more after the wait it named, then said.
  const waits: number[] = [];
  let busy = 1;
  const retried = plain(() => busy-- > 0 ? { status: 503, body: { error: 'storage' }, retryAfter: 5 } : { status: 200, body: claimed(10, exp) });
  assert.equal((await claimPatreon(code, { member: retried.m, post: retried.post, pause: async ms => { waits.push(ms); } }))?.kind, 'ok');
  assert.deepEqual(waits, [5_000]); assert.equal(retried.asked.length, 2);
  const stuck = plain(() => ({ status: 503, body: { error: 'storage' }, retryAfter: 5 }));
  assert.deepEqual(await claimPatreon(code, { member: stuck.m, post: stuck.post, pause: async () => {} }), { kind: 'error', text: 'The Patreon login could not be finished. Log in again.' });
  assert.equal(stuck.asked.length, 2, 'once more, not in a circle');
  // A level of 0 (Worker b0fbb90, levels from the creator's member list): the key is kept and the login says no Plus tier; it renews to the
  // member's level once the list has them, so a later renewal lights Plus without a new login.
  const soon = Date.now() + 2 * HOUR;
  const zero = plain(url => url.endsWith('/pass/renew') ? { status: 200, body: claimed(10, Date.now() + 23 * HOUR) } : { status: 200, body: claimed(0, soon) });
  zero.m.accept(grantOf(KEY_A, exp));
  assert.deepEqual(await claimPatreon(code, { member: zero.m, post: zero.post }), { kind: 'none' });
  assert.equal(zero.m.key, PATREON_KEY, 'the Patreon key is kept'); assert.equal(plusEnt(undefined, zero.m), 0);
  assert.deepEqual(patreonNow(zero.m).status, { tone: 'plain', text: 'No Plus tier on this Patreon account. Joined just now? Log in again in a minute.' }, 'its pass names a level: not "no longer"; a member who just joined logs in again');
  assert.equal(patreonNow(zero.m).said, null, 'said once, not twice');
  assert.equal(patreonNow(zero.m).login, true, 'the login stays offered (another account, or a payment the list has now)');
  zero.m.pass();
  await until(() => plusEnt(undefined, zero.m) === 10);
  assert.equal(zero.m.key, PATREON_KEY); assert.equal(patreonNow(zero.m).status?.text, 'Plus is on in this browser.', 'lit by a renewal, no new login');
  // A gift key's pass names no level: it no longer opens Plus.
  const gift = plain(() => null);
  gift.m.accept(grantOf(KEY_A, exp));
  assert.deepEqual(patreonNow(gift.m).status, { tone: 'plain', text: 'Your key no longer opens Plus.' });
  // An answer with no key keeps nothing (the key held before stays).
  const keyless = plain(() => ({ status: 200, body: { ent: 0 } }));
  keyless.m.accept(grantOf(KEY_A, exp));
  assert.deepEqual(await claimPatreon(code, { member: keyless.m, post: keyless.post }), { kind: 'none' });
  assert.equal(keyless.m.key, KEY_A, 'the key held before stays');
  const failed = 'The Patreon login could not be finished. Log in again.', down = 'Patreon could not be checked just now. Try again in a few minutes.';
  const fault = 'The Patreon login could not be finished because of a fault on this site. Write to support@liquiditymapper.com.';
  for (const [answer, said] of [[{ status: 403, body: { error: 'invalid_claim' } }, 'The Patreon login expired. Log in again.'], [{ status: 400, body: { error: 'bad_request' } }, failed], [{ status: 503, body: { error: 'patreon_not_configured' } }, 'Logging in with Patreon is not available just now. Try again later. If it lasts, write to support@liquiditymapper.com.'], [null, failed],
    [{ status: 200, body: { key: 'short', pass: 'x' } }, failed], [{ status: 429, body: null, retryAfter: 120 }, 'Too many tries. Try again in 2 min.'], [{ status: 429, body: null }, 'Too many tries. Try again later.'],
    // The Worker of b0fbb90: Patreon not checked (asked again only by the visitor, in a few minutes), an origin it refuses, and the faults of a
    // claim not sent as it takes them; `wrong_host`'s `claim` address is never followed.
    [{ status: 503, body: { error: 'upstream' }, retryAfter: 300 }, down], [{ status: 403, body: { error: 'forbidden_origin' } }, 'Patreon login works on liquiditymapper.com, or on a local copy opened at 127.0.0.1 or localhost.'],
    [{ status: 415, body: { error: 'unsupported_media_type' } }, fault], [{ status: 400, body: { error: 'wrong_host', claim: 'https://evil.example/v1/patreon/claim' } }, fault]] as const) {
    const f = plain(() => answer);
    assert.deepEqual(await claimPatreon(code, { member: f.m, post: f.post, pause: async () => {} }), { kind: 'error', text: said });
    assert.equal(f.m.key, null, 'nothing kept');
    assert.equal(f.asked.length, 1, 'asked once');
    assert.ok(f.asked.every(a => a.url === `${PLUS_API}/patreon/claim`), 'never another address');
  }
  // Patreon not checked keeps the membership in force.
  const kept = plain(() => ({ status: 503, body: { error: 'upstream' }, retryAfter: 300 }));
  kept.m.accept({ key: PATREON_KEY, pass: passWith('patreon:4821193:0', exp, 10), until: 0 });
  assert.deepEqual(await claimPatreon(code, { member: kept.m, post: kept.post }), { kind: 'error', text: down });
  assert.equal(kept.m.key, PATREON_KEY); assert.equal(plusEnt(undefined, kept.m), 10);
});

test('a renewal the Worker answers 503 upstream (Patreon not checked) keeps the pass, asks again after its wait, and says why once the pass runs out (Worker b0fbb90)', async () => {
  reset(); setPlusTiersForTests(true);
  const { m, asked } = plain(() => ({ status: 503, body: { error: 'upstream' }, retryAfter: 300 }));
  m.accept({ key: PATREON_KEY, pass: passWith('patreon:1:0', Date.now() + 2 * HOUR, 10), until: 0 });
  m.pass();
  await until(() => m.unverified);
  assert.equal(m.state, 'on', 'the pass is kept'); assert.equal(plusEnt(undefined, m), 10);
  assert.equal(m.unverifiedWhy, 'upstream');
  assert.deepEqual(patreonNow(m).status, { tone: 'ok', text: 'Plus is on in this browser.' }, 'Plus counts while its pass does');
  m.pass();
  assert.equal(asked.length, 1, 'not asked again before the wait it named');
  // Once the pass has run out with Patreon still not checked: said so, not as a connection to check.
  assert.deepEqual(patreonView({ standing: 'checking', why: '', unverified: true, upstream: true }, null).status, { tone: 'error', text: 'Patreon could not be checked just now. Try again in a few minutes.' });
  assert.deepEqual(patreonView({ standing: 'checking', why: '', unverified: true }, null).status, { tone: 'error', text: 'Couldn\'t verify Plus. Check your connection.' });
  // A server not reached says nothing of Patreon.
  const away = plain(() => null);
  away.m.accept({ key: PATREON_KEY, pass: passWith('patreon:1:0', Date.now() + 2 * HOUR, 10), until: 0 });
  away.m.pass();
  await until(() => away.m.unverified);
  assert.equal(away.m.unverifiedWhy, '');
  reset();
});

test('a claim waits for this tab\'s Plus database, then is kept through it (IDB mode) like a key typed in', async () => {
  const b = browser(), exp = NOW + 23 * HOUR;
  const t = b.open();
  assert.equal(t.mode, 'opening', 'the claim comes while the database still opens');
  const out = await claimPatreon('abcdefghijklmnopqrstuvwxyz', { member: t, api: () => API, post: async () => ({ status: 200, body: claimed(10, exp, NOW) }) });
  assert.deepEqual(out, { kind: 'ok', kept: true });
  assert.equal(t.mode, 'idb'); assert.equal(t.key, PATREON_KEY); assert.equal(b.mirrorKey(), PATREON_KEY);
});

test('a renewal answering 403 membership_ended ends Plus here and says so, in plain mode and through the database (under the tiers)', async () => {
  reset(); setPlusTiersForTests(true);
  try {
    // Plain mode: a pass near its end is renewed when asked for.
    const ended = plain(() => ({ status: 403, body: { error: 'membership_ended' } }));
    ended.m.accept({ key: PATREON_KEY, pass: passWith('patreon:1:0', Date.now() + 2 * HOUR, 10), until: 0 });
    ended.m.pass();
    await until(() => ended.m.state === 'ended');
    assert.equal(ended.m.why, 'membership_ended'); assert.equal(plusEnt(undefined, ended.m), 0);
    assert.deepEqual(patreonView({ standing: tierStanding(ended.m.state, 0), why: ended.m.why, unverified: false }, null),
      { status: { tone: 'plain', text: 'Your Patreon membership no longer includes Plus.' }, said: null, login: true, note: null });
    assert.equal(popView({ state: 'ended', until: null, key: PATREON_KEY, unverified: false, ent: 0 }, { mode: 'idle', revealed: null, removed: false }, true).patreon, true);
    // A Patreon key revoked or replaced (403 `replaced`, or `not_active` with that status): ended too, and the login is offered again.
    for (const body of [{ error: 'replaced' }, { error: 'not_active', status: 'replaced' }]) {
      const replaced = plain(() => ({ status: 403, body }));
      replaced.m.accept({ key: PATREON_KEY, pass: passWith('patreon:1:0', Date.now() + 2 * HOUR, 10), until: 0 });
      replaced.m.pass();
      await until(() => replaced.m.state === 'ended');
      assert.equal(replaced.m.why, 'replaced');
    }
    assert.equal(patreonView({ standing: 'ended', why: 'replaced', unverified: false }, null).login, true);
    // A busy or unconfigured Worker (503 `busy`, `patreon_not_configured`) keeps the pass and asks again later.
    for (const error of ['busy', 'patreon_not_configured']) {
      const busyRenew = plain(() => ({ status: 503, body: { error }, retryAfter: 30 }));
      busyRenew.m.accept({ key: PATREON_KEY, pass: passWith('patreon:1:0', Date.now() + 2 * HOUR, 10), until: 0 });
      busyRenew.m.pass();
      await until(() => busyRenew.m.unverified);
      assert.equal(busyRenew.m.state, 'on'); assert.equal(plusEnt(undefined, busyRenew.m), 10);
    }
    // Another 403 (a firewall's page) still says nothing about the membership.
    const wall = plain(() => ({ status: 403, body: null }));
    wall.m.accept({ key: PATREON_KEY, pass: passWith('patreon:1:0', Date.now() + 2 * HOUR, 10), until: 0 });
    wall.m.pass();
    await until(() => wall.m.unverified);
    assert.notEqual(wall.m.state, 'ended');
    // IDB mode: the renewal's write goes through the database (`renewed`).
    const b = browser(), a = b.open();
    await until(() => a.mode === 'idb');
    await readSeed(new PlusDb(b.idb.factory));
    const cap = await a.capture();
    assert.ok(cap !== null && typeof cap !== 'number');
    assert.equal(await a.acceptIf(cap, { key: PATREON_KEY, pass: passWith('patreon:1:0', NOW + 2 * HOUR, 10), until: 0 }), 'kept');
    const server = slowPost(), x = b.open({ post: server.post });
    await until(() => x.mode === 'idb' && x.key === PATREON_KEY);
    x.pass();
    await until(() => server.asked.length === 1);
    server.asked[0]!.answer({ status: 403, body: { error: 'membership_ended' } });
    await until(() => x.state === 'ended');
    assert.equal(x.why, 'membership_ended');
  } finally { reset(); }
});

test('off the tiers a renewal behaves as at 8bb51c43: membership_ended and a bare replaced keep the pass, unverified; not_active ends it (Sol, P2-2)', async () => {
  reset(); setPlusTiersForTests(false);
  assert.equal(plusTiers(), false);
  for (const error of ['membership_ended', 'replaced']) {
    const kept = plain(() => ({ status: 403, body: { error } })), pass = passWith('gift_aaaa', Date.now() + 2 * HOUR);
    kept.m.accept({ key: KEY_A, pass, until: 0 });
    kept.m.pass();
    await until(() => kept.m.unverified);
    assert.equal(kept.m.state, 'on', `${error}: not ended`); assert.equal(kept.m.pass(), pass, `${error}: the pass stays`); assert.equal(kept.m.why, '');
  }
  const ends = plain(() => ({ status: 403, body: { error: 'not_active', status: 'canceled' } }));
  ends.m.accept({ key: KEY_A, pass: passWith('gift_aaaa', Date.now() + 2 * HOUR), until: 0 });
  ends.m.pass();
  await until(() => ends.m.state === 'ended');
  assert.equal(ends.m.why, 'canceled');
  // Through the database too (`renewed`).
  const b = browser(), a = b.open();
  await until(() => a.mode === 'idb');
  await readSeed(new PlusDb(b.idb.factory));
  const cap = await a.capture();
  assert.ok(cap !== null && typeof cap !== 'number');
  const pass = passWith('gift_aaaa', NOW + 2 * HOUR);
  assert.equal(await a.acceptIf(cap, { key: KEY_A, pass, until: 0 }), 'kept');
  const server = slowPost(), x = b.open({ post: server.post });
  await until(() => x.mode === 'idb' && x.key === KEY_A);
  x.pass();
  await until(() => server.asked.length === 1);
  server.asked[0]!.answer({ status: 403, body: { error: 'membership_ended' } });
  await until(() => x.unverified);
  assert.equal(x.state, 'on'); assert.equal(x.pass(), pass, 'the pass stays');
});

test('the way back from Patreon under the tiers: the fragment and the nonce taken out before the claim is sent, the outcome held, nothing opened', async () => {
  reset(); setPlusTiersForTests(true);
  const exp = Date.now() + 23 * HOUR, h = back('#plus-claim=abcdefghijklmnopqrstuvwxyz'), started = tab(Date.now() - 60_000);
  const { m, post } = plain((_url, body) => {
    assert.equal(h.location.hash, '', 'the address no longer carries the claim when it is sent');
    assert.deepEqual(body, { code: 'abcdefghijklmnopqrstuvwxyz' });
    return { status: 200, body: claimed(10, exp) };
  });
  const done = takePatreonReturn({ host: h, member: m, post, session: started });
  assert.deepEqual(patreonOutcome(), { kind: 'claiming' }, 'said as being finished meanwhile');
  assert.deepEqual(h.replaced, [`${SITE}/?coin=ETH`], 'the fragment and the nonce gone, the rest of the address kept');
  assert.equal(started.data.has(PATREON_STARTED), false, 'the attempt is used up');
  await done;
  assert.deepEqual(patreonOutcome(), { kind: 'ok', kept: true }); assert.equal(m.key, PATREON_KEY);
  // The visitor said no at Patreon; the Worker could not finish; a fragment of ours that is none of these.
  resetPatreonForTests();
  await takePatreonReturn({ host: back('#plus-patreon=denied'), member: m, post: async () => { throw new Error('not asked'); }, session: tab(Date.now()) });
  assert.deepEqual(patreonOutcome(), { kind: 'denied' });
  assert.deepEqual(patreonView({ standing: 'none', why: '', unverified: false }, patreonOutcome()), { status: null, said: { tone: 'plain', text: 'Patreon login cancelled.' }, login: true, note: null });
  for (const fragment of ['#plus-patreon=error', '#plus-patreon=oops']) {
    resetPatreonForTests();
    await takePatreonReturn({ host: back(fragment), member: m, post: async () => { throw new Error('not asked'); }, session: tab(Date.now()) });
    assert.deepEqual(patreonOutcome(), { kind: 'error', text: 'The Patreon login could not be finished. Log in again.' }, fragment);
  }
  assert.deepEqual(patreonView({ standing: 'none', why: '', unverified: false }, { kind: 'none' }).said, { tone: 'plain', text: 'No Plus tier on this Patreon account. Joined just now? Log in again in a minute.' });
  assert.equal(patreonView({ standing: 'none', why: '', unverified: false }, { kind: 'claiming' }).login, false, 'no second login while one is finished');
  assert.equal(patreonView({ standing: 'on', why: '', unverified: false }, null).login, false, 'no login while Plus is on');
  // An old key being checked or failing to renew: the login is offered beside it (Sol, P2-5).
  assert.equal(patreonView({ standing: 'checking', why: '', unverified: true }, null).login, true);
  assert.equal(patreonView({ standing: 'checking', why: '', unverified: false }, null).login, true);
  // No date: the Worker's paid end is only the pass's, a day at most.
  assert.deepEqual(patreonView({ standing: 'on', why: '', unverified: false }, null).status, { tone: 'ok', text: 'Plus is on in this browser.' });
  assert.deepEqual(patreonView({ standing: 'ended', why: 'replaced', unverified: false }, null).status, { tone: 'plain', text: 'Plus has ended in this browser. Everything free stays.' });
  // A membership this browser could not keep is said to hold in this tab only (Sol, P3-10).
  assert.deepEqual(patreonView({ standing: 'on', why: '', unverified: false, unstored: true }, null).status, { tone: 'ok', text: 'Plus is on in this tab only.' });
  assert.deepEqual([false, true].map(unstored => patreonView({ standing: 'on', why: '', unverified: false, unstored, pro: true }, null).status?.text), ['Pro is on in this browser.', 'Pro is on in this tab only.']);
  reset();
});

test('the login-forcing defence: a way back is taken only with the nonce of this tab\'s pending attempt, within 15 minutes; any other is dropped', async () => {
  reset(); setPlusTiersForTests(true);
  const exp = Date.now() + 23 * HOUR, code = '#plus-claim=abcdefghijklmnopqrstuvwxyz';
  for (const [why, session, nonce, at, keeps] of [
    ['no attempt: another tab, or a link from someone else', tab(null), NONCE, Date.now(), false],
    ['a link without the nonce', tab(Date.now() - 60_000), null, Date.now(), true],
    ['a link with another nonce', tab(Date.now() - 60_000), 'someone-elses-nonce_000', Date.now(), true],
    ['an attempt older than 15 minutes', tab(Date.now() - 16 * 60_000), NONCE, Date.now(), false],
    ['an attempt from the future', tab(Date.now() + 5 * 60_000), NONCE, Date.now(), false],
    ['no sessionStorage at all', null, NONCE, Date.now(), false]] as const) {
    resetPatreonForTests();
    const h = back(code, nonce), { m, post, asked } = plain(() => ({ status: 200, body: claimed(10, exp) }));
    await takePatreonReturn({ host: h, member: m, post, session, now: () => at });
    assert.deepEqual(h.replaced, [`${SITE}/?coin=ETH`], `${why}: the fragment and the nonce are still taken out of the address`);
    assert.deepEqual(asked, [], `${why}: the claim is never sent`); assert.equal(m.key, null, why);
    assert.equal(patreonOutcome(), null, `${why}: nothing is said`);
    if (session) assert.equal(session.data.has(PATREON_STARTED), keeps, keeps ? `${why}: the pending attempt is left alone` : `${why}: no attempt left`);
    // A made-up "denied" says nothing either.
    resetPatreonForTests();
    await takePatreonReturn({ host: back('#plus-patreon=denied', 'made-up-nonce-000000000'), member: m, post, session: session === null ? null : tab(Date.now()) });
    assert.equal(patreonOutcome(), null);
  }
  // The pending attempt a wrong link left alone still finishes its own login; then it is used up.
  resetPatreonForTests();
  const mine = tab(Date.now() - 14 * 60_000), ok = plain(() => ({ status: 200, body: claimed(10, exp) }));
  await takePatreonReturn({ host: back(code, 'someone-elses-nonce_000'), member: ok.m, post: ok.post, session: mine });
  resetPatreonForTests();
  await takePatreonReturn({ host: back(code), member: ok.m, post: ok.post, session: mine });
  assert.equal(ok.asked.length, 1); assert.equal(ok.m.key, PATREON_KEY);
  resetPatreonForTests();
  const again = plain(() => ({ status: 200, body: claimed(10, exp) }));
  await takePatreonReturn({ host: back(code), member: again.m, post: again.post, session: mine });
  assert.deepEqual(again.asked, [], 'the attempt was used up: a second way back is dropped');
  reset();
});

test('a login that comes back to a tab which never started it says so, and its claim is still never sent', async () => {
  const code = '#plus-claim=abcdefghijklmnopqrstuvwxyz', nonce = 'A'.repeat(22), words = 'The Patreon login did not finish in this tab. Log in again here.';
  const come = async (hash: string, n: string | null, session: Session | null): Promise<void> => {
    reset(); setPlusTiersForTests(true);
    const { m, post, asked } = plain(() => ({ status: 200, body: claimed(10, Date.now() + 23 * HOUR) })), h = back(hash, n);
    await takePatreonReturn({ host: h, member: m, post, session });
    assert.deepEqual(asked, [], 'never sent'); assert.equal(m.key, null); assert.deepEqual(h.replaced, [`${SITE}/?coin=ETH`]);
  };
  for (const hash of [code, '#plus-patreon=error']) {
    await come(hash, nonce, tab(null));
    assert.deepEqual(patreonOutcome(), { kind: 'error', text: words }, hash);
    assert.equal(loginTrouble(), words, 'said on the page itself too');
  }
  await come(code, nonce, null); assert.equal(patreonOutcome()?.kind, 'error', 'a tab that keeps nothing');
  // Nothing is said of a visitor's own no, of a return without a nonce of ours, or while an attempt of this tab is still out.
  for (const [hash, n, session] of [['#plus-patreon=denied', nonce, tab(null)], [code, null, tab(null)], [code, 'short', tab(null)], [code, nonce, tab(Date.now())]] as const) {
    await come(hash, n, session); assert.equal(patreonOutcome(), null); assert.equal(loginTrouble(), null);
  }
  reset();
});

test('a fragment of ours that comes to a page already open is taken out of the address too, and redeemed only for the pending attempt (Sol, P3-11)', async () => {
  reset(); setPlusTiersForTests(true);
  const exp = Date.now() + 23 * HOUR, { m, post, asked } = plain(() => ({ status: 200, body: claimed(10, exp) }));
  // As the page's `hashchange` hands it on: no attempt pending, the address is cleaned and nothing else happens.
  const link = host('#plus-claim=abcdefghijklmnopqrstuvwxyz', '/', '?coin=BTC');
  await takeWayBack(link, { member: m, post, session: tab(null) });
  assert.deepEqual(link.replaced, [`${SITE}/?coin=BTC`]); assert.deepEqual(asked, []); assert.equal(patreonOutcome(), null);
  // Another fragment is left alone.
  const guide = host('#guide/mirror');
  await takeWayBack(guide, { member: m, post, session: tab(Date.now()) });
  assert.deepEqual(guide.replaced, []);
  // With the pending attempt and its nonce, it is the login coming back.
  const mine = tab(Date.now());
  await takeWayBack(back('#plus-claim=abcdefghijklmnopqrstuvwxyz'), { member: m, post, session: mine });
  assert.equal(asked.length, 1); assert.equal(m.key, PATREON_KEY); assert.equal(mine.data.has(PATREON_STARTED), false);
  // takePatreonReturn listens for it on the page (main.ts and the Plus page give no host).
  assert.match(fs.readFileSync('src/app/plus/patreon.ts', 'utf8'), /addEventListener\('hashchange', \(\) => \{ void take\(\); \}\)/);
  reset();
});

test('a claim waits while this tab\'s Plus database opens or is not ready yet (within its wait), then is kept (Sol, P2-4)', async () => {
  for (const mode of ['opening', 'notready'] as const) {
    const listeners = new Set<() => void>(), sent: string[] = [];
    const m = { mode: mode as string, subscribe: (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; }, generation: () => 0, acceptIf: () => 'kept' as const };
    const out = claimPatreon('abcdefghijklmnopqrstuvwxyz', { member: m as never, post: async url => { sent.push(url); return { status: 200, body: claimed(10, Date.now() + 23 * HOUR) }; }, wait: 5_000 });
    await new Promise(r => setTimeout(r, 20));
    assert.deepEqual(sent, [], `${mode}: nothing sent while the database is on its way`);
    m.mode = 'plain'; for (const l of [...listeners]) l();
    assert.deepEqual(await out, { kind: 'ok', kept: true }); assert.equal(sent.length, 1);
  }
});

test('a login this browser would not keep says Plus is on in this tab only (Sol, P3-10)', async () => {
  reset(); setPlusTiersForTests(true);
  const exp = Date.now() + 23 * HOUR, data = new Map<string, string>();
  const refusing = { getItem: (k: string) => data.get(k) ?? null, setItem: () => { throw new DOMException('full', 'QuotaExceededError'); }, removeItem: () => {} };
  const m = new Plus(refusing, async () => { throw new Error('not asked'); }, () => Date.now(), () => 'https://plus.liquiditymapper.com/v1');
  await takePatreonReturn({ host: back('#plus-claim=abcdefghijklmnopqrstuvwxyz'), member: m, post: async () => ({ status: 200, body: claimed(10, exp) }), session: tab(Date.now()) });
  assert.deepEqual(patreonOutcome(), { kind: 'ok', kept: false });
  assert.deepEqual(patreonNow(m).status, { tone: 'ok', text: 'Plus is on in this tab only.' });
  reset();
});

/** A choice the levels control reads and writes, locked or not. */
function model(c0: LiqLevelSettings, shut: boolean): LevelsModel & { writes: Partial<LiqLevelSettings>[] } {
  let c = c0; const listeners = new Set<() => void>(), writes: Partial<LiqLevelSettings>[] = [];
  return { writes, get: () => c, set: change => { writes.push(change); c = readLiqLevels({ ...c, ...change }); for (const l of listeners) l(); },
    subscribe: l => { listeners.add(l); return () => { listeners.delete(l); }; }, member: () => true, compareLocked: () => shut };
}

test('the comparison lock: comparing groups carries the Plus mark and changes nothing; a line with a link says why; one group, and liquidations beside stops, stay free', () => {
  // The presses, pure.
  for (const split of ['groups', 'groupsLosing', 'pnl', 'cohorts'] as const) {
    assert.equal(pressSplit(KINDS, split, true, true), 'compare', split);
    assert.deepEqual(pressSplit(KINDS, split, true, false), { change: { split } }, `${split} unlocked`);
    assert.equal(pressWho(KINDS, split, true, true), 'compare', `phone ${split}`);
    assert.equal(lockedCell(split, true, true), true);
  }
  assert.deepEqual(pressSplit(choice({}), 'kinds', true, true), { change: { split: 'kinds', liq: true, stops: true, apart: false } }, 'kinds is free');
  assert.deepEqual(pressSplit(KINDS, 'none', true, true), { change: { split: 'none', apart: false } });
  // A kept split of traders is drawn as its left group: None or Liquidations | Stops chosen then keeps drawing that group.
  assert.deepEqual(pressSplit(PNL, 'none', true, true), { change: { split: 'none', apart: false, group: 'profitable' } });
  assert.deepEqual(pressSplit(PNL, 'kinds', true, true), { change: { split: 'kinds', liq: true, stops: true, apart: false, group: 'profitable' } });
  assert.deepEqual(pressWhat(PNL, 'kinds', true, true), { change: { split: 'kinds', liq: true, stops: true, apart: false, group: 'profitable' } }, 'the phone\'s Liq | Stops too');
  assert.deepEqual(pressSplit(PNL, 'none', true, false), { change: { split: 'none', apart: false } }, 'unlocked: the saved group comes back, as ever');
  assert.deepEqual(pressWhat(choice({}), 'kinds', true), { change: { split: 'kinds', liq: true, stops: true, apart: false } });
  for (const group of ['all', 'profitable', 'losing'] as const) {
    assert.equal(lockedCell(group, true, true), false, `the ${group} cell stays free`);
    assert.deepEqual(pressWho(PNL, group, true, true), pressGroup(PNL, group, true), 'a group pressed ends the kept split, as for a member');
  }
  // The control, drawn: under the lock Traders is one choice, and comparing groups a button of its own with the Plus mark.
  const done = new FakePage().install();
  try {
    const m = model(choice({}), true), opened: unknown[] = [];
    const c = createLevelsControl(m, { locked: from => { opened.push(from); } });
    const root = c.root as unknown as FakeElement, compare = root.querySelector('.lv-compare')!, who = root.querySelector('.lv-who')!;
    const views = root.querySelectorAll('.lv-view');
    assert.equal(compare.hidden, false); assert.deepEqual(views.map(v => v.querySelector('.lv-view-name')!.textContent), ['Everyone | +PnL', '+PnL | −PnL', 'Everyone | −PnL', 'All three'], 'the phone\'s views by name');
    for (const v of views) { assert.match(v.getAttribute('aria-label') ?? '', /, Plus required$/); assert.ok(v.querySelector('.lv-view-lock'), 'a lock on each'); }
    assert.equal(who.hidden, false); assert.equal(root.querySelector('.lv-grid')!.hidden, true); assert.equal(who.getAttribute('role'), 'radiogroup', 'one group at a time');
    for (const k of ['added', 'apart']) assert.equal(root.querySelector(`[data-side="${k}"] .lv-lock`)?.hidden ?? true, true, `${k}: no mark`);
    assert.deepEqual(opened, [], 'nothing opens by itself');
    for (const v of views) v.click();
    assert.deepEqual(m.writes, [], 'a locked view changes nothing');
    assert.equal(opened.length, 4, 'a press opens Plus');
    root.querySelector('[data-side="apart"]')!.click();
    assert.deepEqual(m.writes.at(-1), { split: 'kinds', liq: true, stops: true, apart: false }, 'liquidations beside stops is chosen');
    root.querySelector('.lv-radio[data-group="losing"]')!.click();
    assert.deepEqual(m.writes.at(-1), { group: 'losing' }, 'one group is free: its liquidations beside its stops');
    c.destroy();
    // Unlocked (ent >= 10, or off the tiers): no comparing button; Traders takes several groups.
    const u = model(choice({}), false), uc = createLevelsControl(u, { locked: () => { throw new Error('no lock'); } });
    const uroot = uc.root as unknown as FakeElement;
    assert.equal(uroot.querySelector('.lv-compare')!.hidden, true); assert.equal(uroot.querySelector('.lv-grid')!.hidden, false);
    uroot.querySelector('.lv-cell[data-group="losing"][data-surface="lanes"]')!.click();
    assert.deepEqual(u.writes.at(-1), { laneGroups: ['all', 'losing'] });
    uc.destroy();
  } finally { done(); }
});

test('a saved split of traders keeps its setting and draws its left group, with a quiet note; the Depth pane is unchanged', () => {
  assert.deepEqual(lockedChoice(GROUPS, true), { liq: true, stops: false, takes: false, group: 'all', split: 'none', scale: 'auto' });
  assert.deepEqual(lockedChoice(PNL, true), { liq: true, stops: false, takes: false, group: 'profitable', split: 'none', scale: 'auto' }, '+PnL | −PnL: its left column, the +PnL traders');
  assert.deepEqual(lockedChoice(COHORTS, true), { liq: true, stops: false, takes: false, group: 'all', split: 'none', scale: 'auto' });
  assert.equal(lockedChoice(KINDS, true), KINDS, 'liquidations beside stops untouched'); assert.equal(lockedChoice(PNL, false), PNL, 'unlocked: untouched');
  // Side by side under a split of traders draws its left group's liquidations beside its stops, free under the lock (2026-12-03).
  assert.deepEqual(lockedChoice(choice({ stops: true, split: 'pnl', apart: true }), true), { liq: true, stops: true, takes: false, group: 'profitable', split: 'kinds', scale: 'auto' });
  assert.equal(PNL.split, 'pnl', 'the setting itself is never changed');
  assert.equal(lockedNote(PNL, true), 'Comparing groups is part of Plus: +PnL'); assert.equal(lockedNote(GROUPS, true), 'Comparing groups is part of Plus: Everyone');
  assert.equal(lockedNote(KINDS, true), null); assert.equal(lockedNote(PNL, false), null);
  // The phone's Liq tab draws the same.
  assert.deepEqual(phoneColumns(PNL, true, true).map(v => v.group), ['profitable']); assert.equal(phoneSplit(PNL, true, true), 'none');
  assert.equal(chipState(PNL, true, true).who, 'profitable', 'its cells say what is drawn'); assert.equal(chipState(PNL, true, false).who, 'pnl');
  assert.deepEqual(phoneColumns(COHORTS, true, true).map(v => v.group), ['all']);
  assert.deepEqual(phoneColumns(KINDS, true, true).length, 2, 'liquidations beside stops still splits the tab');
  // The page as it draws: locked by the tiers without a pass of Plus's level.
  reset(); setPlusTiersForTests(true);
  assert.equal(liveView(PNL).group, 'profitable'); assert.equal(liveSplit(PNL), null); assert.equal(lockedNote(PNL), 'Comparing groups is part of Plus: +PnL');
  assert.equal(liveView(GROUPS).group, 'all'); assert.equal(liveView(COHORTS).group, 'all');
  assert.deepEqual(liveDepthView(PNL), depthView(PNL, true), 'the Depth pane draws as it did'); assert.equal(chosenSplit(PNL)?.split, 'pnl', 'and keeps its word on the split');
  reset();
  // The control shows what is drawn, and says the split is kept.
  const done = new FakePage().install();
  try {
    const c = createLevelsControl(model(PNL, true), { locked: () => {} }), root = c.root as unknown as FakeElement;
    assert.equal(root.querySelector('[data-side="added"]')!.classList.contains('sel'), true, 'added up, as drawn');
    assert.equal(root.querySelector('.lv-compare')!.hidden, false, 'comparing groups offered, locked');
    assert.equal(root.querySelector('.lv-radio[data-group="profitable"]')!.classList.contains('sel'), true);
    assert.equal(root.querySelector('.lv-sum')!.textContent, 'Curve: Liquidations · +PnL');
    assert.equal(root.querySelector('.lv-split-kept')!.textContent, 'Comparing groups is part of Plus: +PnL'); assert.equal(root.querySelector('.lv-split-kept')!.hidden, false);
    c.destroy();
  } finally { done(); }
});

test('Addendum A: under the tiers below Plus\'s level the Depth history before the free days is closed by the page; with level 10 it is read with the pass', async () => {
  const now = Date.now(), FREE = freeFrom(now), first = FREE - 30 * DAY_MS;
  // `gate`: the levels service's gate as Gate::Tiers answers (an older day only with a pass), or as Gate::Free (every day to everyone).
  const run = async (gate: 'tiers' | 'free'): Promise<{ asked: { url: string; pass: string | null | undefined }[]; h: LiqHistory }> => {
    const asked: { url: string; pass: string | null | undefined }[] = [];
    const get = async (url: string, pass?: string | null): Promise<unknown> => {
      asked.push({ url, pass });
      if (url.endsWith('/liquidation-history.json')) return { edges: [1, 2], first, last: now };
      const day = /(\d{4}-\d{2}-\d{2})\.json$/.exec(url)?.[1];
      if (gate === 'tiers' && day && Date.parse(`${day}T00:00:00Z`) < FREE && !pass) throw new Error(LIQ_REFUSED);
      return { rows: [] };
    };
    const h = new LiqHistory(get, DEPTH_HISTORY_ACCESS);
    for (let i = 0; i < 6; i++) { h.ensure(FREE - 10 * DAY_MS, now, now, () => {}, { liq: true, stops: true, takes: false, group: 'all' }); for (let k = 0; k < 6; k++) await new Promise(r => setImmediate(r)); }
    return { asked, h };
  };
  const old = (url: string): boolean => { const day = /(\d{4}-\d{2}-\d{2})\.json$/.exec(url)?.[1]; return !!day && Date.parse(`${day}T00:00:00Z`) < FREE; };
  reset(); setPlusTiersForTests(true); holding(undefined);
  {
    const { asked, h } = await run('tiers');
    assert.equal(h.closedBefore(now), FREE, 'closed up to the free days: the hatched stretch and its lock');
    assert.deepEqual(asked.filter(a => old(a.url)), [], 'no older day is asked for');
    assert.ok(asked.some(a => a.url.includes('/v1/plus/btc/trigger-history/') && !old(a.url) && !a.pass), 'the stops\' free days are everyone\'s, asked with no pass');
    assert.ok(asked.some(a => a.url.endsWith(`/liquidation-history/${dayText(FREE)}.json`) && !a.pass), 'the free days asked with no pass');
    assert.ok(asked.every(a => !a.pass), 'a gift key\'s pass is never sent');
  }
  reset(); setPlusTiersForTests(true); holding(10);
  {
    const { asked, h } = await run('tiers');
    assert.equal(h.closedBefore(now), null, 'nothing closed');
    assert.ok(asked.some(a => old(a.url) && a.pass === plus().pass()), 'an older day is asked with the pass');
    assert.ok(asked.some(a => old(a.url) && a.url.includes('/v1/plus/btc/trigger-history/') && a.pass === plus().pass()), 'and the stops\' older days');
    // The free days, the stops' included, never wait in the paid queue nor go with the pass (or its link): a member's too (Sol, P2-6).
    assert.deepEqual(asked.filter(a => !old(a.url) && a.url.includes('-history/') && a.pass), [], 'no free day goes with the pass');
    assert.ok(asked.some(a => a.url.includes(`/v1/plus/btc/trigger-history/${dayText(FREE)}.json`) && !a.pass), 'the stops\' free day, asked without it');
  }
  reset(); setPlusTiersForTests(false);
  {
    const { asked, h } = await run('free');
    assert.equal(h.closedBefore(now), null, 'off the tiers (Plus free): nothing closed');
    assert.ok(asked.some(a => old(a.url) && a.pass === ''), 'every day asked with no pass of the visitor\'s');
  }
  reset();
});

/** The functions that open Plus, and every call of each, each traced to a press: a click or key handler, through any function that only passes it on. */
test('nothing opens Plus by itself: every call of togglePlus, pressPlus, seePlus and startPatreon comes from a click or a key', () => {
  const root = path.join(process.cwd(), 'src/app');
  const files: string[] = [];
  const walk = (dir: string): void => { for (const name of fs.readdirSync(dir)) { const p = path.join(dir, name); if (fs.statSync(p).isDirectory()) walk(p); else if (/\.ts$/.test(name)) files.push(p); } };
  walk(root);
  const sources = files.map(file => ({ sf: ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true), rel: path.relative(root, file).split(path.sep).join('/') }));
  const calleeName = (call: ts.CallExpression): string | null => {
    const e = call.expression;
    if (ts.isIdentifier(e)) return e.text;
    if (ts.isPropertyAccessExpression(e)) return e.name.text;
    return null;
  };
  const calls = new Map<string, { call: ts.CallExpression; file: string }[]>();
  for (const { sf, rel } of sources) (function visit(node: ts.Node): void {
    if (ts.isCallExpression(node)) { const name = calleeName(node); if (name) calls.set(name, [...(calls.get(name) ?? []), { call: node, file: rel }]); }
    ts.forEachChild(node, visit);
  })(sf);
  const isFn = (n: ts.Node): n is ts.FunctionLikeDeclaration => ts.isArrowFunction(n) || ts.isFunctionExpression(n) || ts.isFunctionDeclaration(n) || ts.isMethodDeclaration(n);
  /** A function that is itself the handler of a click or a key. */
  const handler = (fn: ts.Node): boolean => {
    const p = fn.parent;
    if (ts.isCallExpression(p) && p.arguments[1] === fn && /addEventListener$/.test(p.expression.getText())) {
      const kind = p.arguments[0];
      return !!kind && ts.isStringLiteral(kind) && ['click', 'keydown'].includes(kind.text);
    }
    if (ts.isPropertyAssignment(p) && p.initializer === fn) return p.name.getText() === 'onclick';
    if (ts.isBinaryExpression(p) && p.right === fn && p.operatorToken.kind === ts.SyntaxKind.EqualsToken) return /\.onclick$/.test(p.left.getText());
    return false;
  };
  /** The name a function is reached by when it is not a handler (a declaration, a variable, an object's property, a method), or null. */
  const nameOf = (fn: ts.FunctionLikeDeclaration): string | null => {
    if ((ts.isFunctionDeclaration(fn) || ts.isMethodDeclaration(fn)) && fn.name) return fn.name.getText();
    let n: ts.Node = fn;
    // An arrow that returns an arrow (`lockedFrom = anchor => () => …`) is reached by the outer one's name.
    while (n.parent && (ts.isArrowFunction(n.parent) || ts.isParenthesizedExpression(n.parent)) && (n.parent as ts.ArrowFunction).body === n) n = n.parent;
    const p = n.parent;
    if (ts.isVariableDeclaration(p) && p.initializer === n) return p.name.getText();
    if (ts.isPropertyAssignment(p) && p.initializer === n) return p.name.getText();
    return null;
  };
  const seen = new Set<string>(), traced: string[] = [];
  const reached = (name: string, depth: number): void => {
    if (seen.has(name)) return;
    seen.add(name);
    assert.ok(depth < 8, `${name}: too deep`);
    for (const { call, file } of calls.get(name) ?? []) {
      let n: ts.Node = call, ok = false;
      for (;;) {
        while (n.parent && !isFn(n.parent)) n = n.parent;
        const fn = n.parent;
        if (!fn || !isFn(fn)) break;
        if (handler(fn)) { ok = true; traced.push(`${name} ← ${file}`); break; }
        const via = nameOf(fn);
        // The definition of the opener itself (pressPlus calling seePlus), or a function that only passes a press on: its own callers are traced.
        if (via) { reached(via, depth + 1); ok = true; break; }
        n = fn;
      }
      assert.ok(ok, `${file}: ${name}(…) is not reached from a click or a key (${call.getText().slice(0, 80)})`);
    }
  };
  for (const name of ['togglePlus', 'pressPlus', 'seePlus', 'startPatreon']) reached(name, 0);
  // The callers known today, so that the test cannot pass by finding none.
  for (const want of ['pressPlus ← plus/button.ts', 'togglePlus ← panes/lower-panes.ts', 'togglePlus ← panes/liq-pane.ts', 'locked ← levels-control.ts', '#press ← panes/liq-pane.ts', 'pressLogin ← plus/patreon.ts', 'see ← plus/panel.ts',
    'togglePlus ← positions/toggle.ts', 'togglePlus ← panes/positions-pane.ts', 'seePlus ← macro/compass-card.ts', 'seePlus ← macro/horizon-key.ts']) {
    assert.ok(traced.includes(want), `${want} not traced: ${traced.join(', ')}`);
  }
  // The return from Patreon calls none of them: what it came to waits for the visitor to look.
  const patreon = fs.readFileSync(path.join(root, 'plus/patreon.ts'), 'utf8'), takeBody = patreon.slice(patreon.indexOf('export function takePatreonReturn'), patreon.indexOf('export function startPatreon'));
  assert.ok(!/togglePlus|pressPlus|seePlus|openSheet|startPatreon|pressLogin|togglePanel/.test(takeBody));
});

test('the toolbar holds the Plus button where Plus is placed (sold, or the tiers), and lights it by the pass\'s level under the tiers', () => {
  const toolbar = fs.readFileSync('src/app/toolbar.ts', 'utf8'), button = fs.readFileSync('src/app/plus/button.ts', 'utf8');
  assert.match(toolbar, /const tools = !plusPlaced\(\)\n\s+\? deck\('tools', 'RTB FLOW', \[this\.#guide, this\.#author\]/); // RTB: our brand mark
  assert.match(toolbar, /tools\.classList\.toggle\('deck-tools-plus', plusPlaced\(\)\);/);
  assert.match(toolbar, /this\.#more, \.\.\.\(plusPlaced\(\) \? \[this\.#plus\] : \[\]\), this\.#collapse/, 'the compact bar ends in it');
  assert.match(button, /const on = plusLit\(\), m = plus\(\), pro = proLit\(\), word = pro \? PRO_KEY : PLUS_NAME;/);
  assert.match(button, /key\.classList\.toggle\('on', on\); key\.dataset\.tier = pro \? 'pro' : on \? 'plus' : 'none';/, 'lit on both bars, and it says which plan');
  assert.match(button, /onclick: \(\) => \{ pressPlus\(key\); \}/, 'it opens its panel on a click only');
  reset(); assert.equal(plusPlaced(), true, 'the tiers are on since the launch');
  setPlusTiersForTests(false); assert.equal(plusPlaced(), false, 'Plus free without them: no button');
  reset();
});

/** A membership's stand-in: its state, the level its pass names (null: no pass; `gift`: a gift key's pass, which names none). */
function member(state: 'none' | 'on' | 'checking' | 'ended', ent: number | null, why = '', gift = false) {
  const listeners = new Set<() => void>(), pass = ent === null ? null : gift ? passWith('gift_aaaa', Date.now() + 23 * HOUR) : passWith('patreon:4821193:0', Date.now() + 23 * HOUR, ent);
  return { state, until: null as number | null, key: ent === null ? null : PATREON_KEY, unverified: false, why, forgot: 0,
    pass: () => state === 'on' ? pass : null, forget() { this.forgot++; }, retry() {}, subscribe(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; } };
}

test('Patreon\'s login drawn: a button that starts the login on its press, no field to type a key in', () => {
  const done = new FakePage().install();
  try {
    let started = 0;
    const box = patreonBox(patreonView({ standing: 'none', why: '', unverified: false }, { kind: 'denied' }), { start: () => { started++; }, id: 'plus-patreon-login' }) as unknown as FakeElement;
    const go = box.querySelector('.pt-login')!;
    assert.equal(go.textContent, 'Log in with Patreon'); assert.equal(go.id, 'plus-patreon-login'); assert.equal(go.dataset.focus, 'pt-login');
    assert.equal(box.querySelector('input'), null); assert.equal(box.querySelector('form'), null);
    assert.equal(box.querySelector('.pt-said')!.textContent, 'Patreon login cancelled.');
    assert.equal(started, 0, 'nothing starts by itself');
    go.click();
    assert.equal(started, 1);
    const on = patreonBox(patreonView({ standing: 'on', why: '', unverified: false }, null)) as unknown as FakeElement;
    assert.equal(on.querySelector('.pt-login'), null, 'no login while Plus is on'); assert.equal(on.querySelector('.pt-status')!.textContent, 'Plus is on in this browser.');
  } finally { done(); }
});

test('the Plus panel under the tiers: Patreon\'s login where the key was, no key shown or typed; Remove asks while Plus stays said', () => {
  const page = new FakePage(), done = page.install();
  try {
    const mount = (m: ReturnType<typeof member>, ent: number): { body: FakeElement; destroy(): void } => {
      const body = new FakeElement('DIV'); page.body.append(body);
      const pop = createStatusPop({ member: m as never, redraw: () => { body.replaceChildren(); pop.build(body as unknown as HTMLElement); }, close: () => {}, see: () => {}, tiers: true, ent: () => ent });
      pop.build(body as unknown as HTMLElement);
      return { body, destroy: () => { pop.destroy(); body.remove(); } };
    };
    // No key, a gift key (no level), a Patreon key whose account has no Plus tier yet (level 0), an ended Patreon membership: the login, never a
    // key field.
    for (const [m, ent, said] of [[member('none', null), 0, null], [member('on', 0, '', true), 0, 'Your key no longer opens Plus.'], [member('on', 0), 0, 'No Plus tier on this Patreon account. Joined just now? Log in again in a minute.'],
      [member('ended', null, 'membership_ended'), 0, 'Your Patreon membership no longer includes Plus.']] as const) {
      const { body, destroy } = mount(m, ent);
      assert.ok(body.querySelector('.pt-login'), `${m.state}: the login`);
      assert.equal(body.querySelector('.key-in'), null); assert.equal(body.querySelector('.pp-key'), null); assert.equal(body.querySelector('input'), null);
      assert.equal(body.querySelector('.pt-status')?.textContent ?? null, said);
      destroy();
    }
    // A key below Plus's level (a Patreon account without a Plus tier, a gift key) is removed like any other: asked first, nothing changes on
    // Patreon (coordinator, 2026-12-02).
    for (const below of [member('on', 0), member('on', 0, '', true)]) {
      const { body, destroy } = mount(below, 0);
      body.querySelector('[data-focus="remove"]')!.click();
      assert.equal(body.querySelector('.pp-confirm p')!.textContent, 'Remove this key from this browser? Nothing changes on Patreon.');
      assert.ok(body.querySelector('.pt-login'), 'the login stays beside it');
      body.querySelector('[data-focus="remove-yes"]')!.click();
      assert.equal(below.forgot, 1);
      destroy();
    }
    assert.deepEqual(popView({ state: 'none', until: null, key: null, unverified: false }, { mode: 'idle', revealed: null, removed: false }, true).actions, [], 'no key: nothing to remove');
    assert.deepEqual(popView({ state: 'ended', until: null, key: null, unverified: false }, { mode: 'idle', revealed: null, removed: false }, true).actions, ['remove'], 'ended: the login, and Remove (Sol r3, P2-1)');
    // Plus on (level 10): no login, no key; Remove asks, and while it asks where Plus stands is still said.
    const m = member('on', 10), { body, destroy } = mount(m, 10);
    assert.equal(body.querySelector('.pt-login'), null); assert.equal(body.querySelector('.pp-key'), null);
    assert.equal(body.querySelector('.pt-status')!.textContent, 'Plus is on in this browser.');
    body.querySelector('[data-focus="remove"]')!.click();
    assert.equal(body.querySelector('.pp-confirm p')!.textContent, 'Remove Plus from this browser? Your Patreon membership stays as it is.');
    assert.equal(body.querySelector('.pt-status')!.textContent, 'Plus is on in this browser.', 'still said while Remove asks');
    body.querySelector('[data-focus="remove-yes"]')!.click();
    assert.equal(m.forgot, 1);
    destroy();
  } finally { done(); }
});

test('the presentation under the tiers: its foot holds Patreon\'s login (no key form), and the Remove of a key that opens nothing', () => {
  reset(); setPlusTiersForTests(true);
  const page = new FakePage(), done = page.install(), saved = globalThis.fetch;
  globalThis.fetch = (async () => new Response('null', { status: 404 })) as typeof fetch;
  try {
    const opener = new FakeElement('BUTTON'); page.body.append(opener);
    openSheet(opener as unknown as HTMLElement, member('none', null) as never);
    const access = page.body.querySelector('.px-access')!;
    assert.equal(access.querySelector('.key-form'), null, 'no key form'); assert.equal(access.querySelector('.key-in'), null);
    assert.ok(access.querySelector('.pt-login'), 'the login');
    assert.equal(page.body.querySelector('.px-cta')!.hidden, true, 'the foot has the way to join'); assert.ok(access.classList.contains('px-foot'));
    assert.equal(access.querySelector('.px-remove'), null, 'no key, nothing to remove');
    assert.ok(!access.textContent.includes('Gift keys'), 'no word of gift keys');
    closeSheet();
    // Plus on (level 10): the card says so, with no date.
    openSheet(opener as unknown as HTMLElement, member('on', 10) as never);
    const on = page.body.querySelector('.px-access')!;
    assert.equal(on.querySelector('.pt-login'), null); assert.ok(on.textContent.includes('Plus is on in this browser.')); assert.ok(!on.textContent.includes('until'));
    closeSheet();
    // A gift key's pass reads as no Plus: the login again.
    openSheet(opener as unknown as HTMLElement, member('on', null) as never);
    assert.ok(page.body.querySelector('.px-access')!.querySelector('.pt-login'));
    closeSheet();
    // It is removed from the foot, asked first.
    let forgot = 0;
    openSheet(opener as unknown as HTMLElement, { ...member('on', null), forget: async () => { forgot++; } } as never);
    const foot = page.body.querySelector('.px-access')!;
    foot.querySelector('[data-focus="px-remove"]')!.click();
    assert.ok(foot.textContent.includes('Remove this key from this browser? Nothing changes on Patreon.')); assert.equal(forgot, 0);
    foot.querySelector('[data-focus="px-keep-key"]')!.click(); assert.equal(foot.querySelector('[data-focus="px-remove-yes"]'), null);
    foot.querySelector('[data-focus="px-remove"]')!.click(); foot.querySelector('[data-focus="px-remove-yes"]')!.click();
    assert.equal(forgot, 1);
  } finally { closeSheet(); globalThis.fetch = saved; done(); reset(); }
});

test('the phone\'s Liq tab under the lock: the three groups, one Plus key in place of the four side-by-side cells, and Liq | Stops free', () => {
  reset(); setPlusTiersForTests(true);
  const page = new FakePage(), done = page.install();
  const g = globalThis as unknown as Record<string, unknown>, savedObserver = g.ResizeObserver, proto = FakeElement.prototype as unknown as { getContext?: () => unknown };
  const ctx: unknown = new Proxy(function () { /* draws nothing */ }, { get: (_t, k) => k === Symbol.toPrimitive ? () => 0 : k === 'then' ? undefined : ctx, apply: () => ctx, set: () => true });
  g.ResizeObserver = class { observe(): void { /* sized once */ } disconnect(): void { /* nothing held */ } };
  proto.getContext = () => ctx;
  try {
    const store = new Store(initialState());
    store.set({ liqLevels: { ...store.state.liqLevels, liq: true, stops: false, takes: false, group: 'all', split: 'none' } });
    const parent = new FakeElement('DIV'); page.body.append(parent);
    new LiqPane(parent as never, store, { liqLevels: {} } as never);
    const cell = (k: string): FakeElement => parent.querySelector(`[data-cell="${k}"]`)!, door = parent.querySelector('.liq-door')!;
    for (const k of ['groups', 'groupsLosing', 'pnl', 'cohorts']) assert.equal(cell(k).hidden, true, `${k}: not shown`);
    for (const k of ['all', 'profitable', 'losing']) { assert.ok(!cell(k).hidden && !cell(k).classList.contains('locked'), `${k}: free`); }
    assert.equal(door.hidden, false); assert.match(door.textContent, /^Trader groups side by side/); assert.ok(door.querySelector('.plus-tag'));
    assert.ok(!parent.querySelector('[data-chip="kinds"]')!.classList.contains('locked'), 'Liq | Stops is free');
    cell('losing').click(); assert.equal(store.state.liqLevels.group, 'losing');
    parent.querySelector('[data-chip="kinds"]')!.click();
    assert.equal(store.state.liqLevels.split, 'kinds', 'Liq | Stops is chosen');
  } finally { delete proto.getContext; g.ResizeObserver = savedObserver; done(); reset(); }
});

test('the claim goes to the Worker\'s own host with this site\'s cookies (the login\'s cookie binds it); the login starts there too, never on a stand-in', async () => {
  const saved = globalThis.fetch, seen: { url: string; init: RequestInit | undefined }[] = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    seen.push({ url: String(input), init });
    return new Response(JSON.stringify({ error: 'invalid_claim' }), { status: 403, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  try {
    const answer = await claimPost(`${PLUS_API}/patreon/claim`, { code: 'abcdefghijklmnopqrstuvwxyz' });
    assert.deepEqual(answer, { status: 403, body: { error: 'invalid_claim' } });
    const init = seen[0]!.init!;
    assert.equal(seen[0]!.url, 'https://plus.liquiditymapper.com/v1/patreon/claim');
    assert.equal(init.method, 'POST'); assert.equal(init.credentials, 'include', 'the Worker\'s SameSite=Lax cookie goes (liquiditymapper.com is the same site)');
    assert.equal(init.cache, 'no-store'); assert.equal(new Headers(init.headers).get('content-type'), 'application/json'); assert.equal(init.body, JSON.stringify({ code: 'abcdefghijklmnopqrstuvwxyz' }));
    // claimPatreon's own request: that host, those cookies, and the expired claim said as such.
    seen.length = 0;
    const { m } = plain(() => null);
    assert.deepEqual(await claimPatreon('abcdefghijklmnopqrstuvwxyz', { member: m }), { kind: 'error', text: 'The Patreon login expired. Log in again.' });
    assert.equal(seen.length, 1); assert.equal(seen[0]!.url, `${PLUS_API}/patreon/claim`); assert.equal(seen[0]!.init?.credentials, 'include');
  } finally { globalThis.fetch = saved; }
  // The start, by default, is the Worker's own host, and nothing in this module asks for the stand-in an address may name (`?plus=`).
  const went: string[] = [];
  startPatreon(url => { went.push(url); }, 'https://liquiditymapper.com/?coin=ETH', undefined, tab(null), Date.now(), NONCE);
  assert.deepEqual(went, [`https://plus.liquiditymapper.com/v1/patreon/start?return=https%3A%2F%2Fliquiditymapper.com%2F%3Fcoin%3DETH%26plus-login%3D${NONCE}`]);
  assert.equal(PLUS_API, 'https://plus.liquiditymapper.com/v1');
  assert.ok(!/plusApi\(/.test(fs.readFileSync('src/app/plus/patreon.ts', 'utf8')), 'no stand-in host for the login');
  // Every other request to the Plus server stays without cookies.
  assert.ok(!/credentials/.test(fs.readFileSync('src/app/plus/pass.ts', 'utf8')), 'renewals and the key form send none');
});

test('a pass that stops counting locks the comparison at once, not at the next minute\'s tick (Sol, P2-8)', () => {
  reset(); setPlusTiersForTests(true);
  const saved = globalThis.fetch;
  globalThis.fetch = (async () => { throw new TypeError('no network in this test'); }) as typeof fetch;
  try {
    holding(10);
    const now = Date.now(), ends = plus().passEnds!;
    assert.ok(ends > now + 22 * HOUR, 'the pass counts for a day less the margin');
    assert.equal(compareLocked(now), false);
    assert.equal(liveSplit(PNL)?.split, 'pnl', 'drawn split');
    assert.equal(compareLocked(ends - 1), false, 'until the pass stops counting');
    assert.equal(compareLocked(ends + 1), true, 'then locked, with no announcement of the membership');
    assert.equal(lockedNote(PNL, compareLocked(ends + 1)), 'Comparing groups is part of Plus: +PnL');
  } finally { globalThis.fetch = saved; reset(); }
});

test('the first Depth pane\'s Levels control names what the pane draws, everyone\'s under a locked +PnL | −PnL, its choices still locked (Sol, P2-9)', () => {
  const done = new FakePage().install();
  try {
    const opened: unknown[] = [], c = createLevelsControl(model(PNL, true), { locked: from => { opened.push(from); }, oneSeries: () => depthUnderSplit('pnl') });
    const root = c.root as unknown as FakeElement;
    assert.equal(root.querySelector('.lv-sum')!.textContent, 'Curve: Liquidations', 'everyone\'s, as the pane draws them');
    assert.equal(root.querySelector('.lv-split-kept')!.textContent, 'Under +PnL | −PnL the Depth pane draws everyone\'s levels.');
    // The groups as chosen are a comparison, still locked: no single group named, comparing marked Plus, no Scale for columns the lock keeps undrawn.
    assert.deepEqual(root.querySelectorAll('.lv-who .lv-radio').filter(r => r.classList.contains('sel')), [], 'no single group named');
    const compare = root.querySelector('.lv-compare')!;
    assert.equal(compare.hidden, false); assert.equal(compare.querySelectorAll('.lv-view-lock').length, 4, 'and still locked');
    assert.equal(root.querySelectorAll('.lv-sec').find(sec => sec.querySelector('[data-scale]'))!.hidden, true);
    compare.querySelector('.lv-view')!.click();
    assert.equal(opened.length, 1);
    c.destroy();
    // The column's own control (its opener draws the split, or nothing more: null) shows what the column draws, the left group.
    const col = createLevelsControl(model(PNL, true), { locked: () => {}, oneSeries: () => null }), croot = col.root as unknown as FakeElement;
    assert.equal(croot.querySelector('.lv-sum')!.textContent, 'Curve: Liquidations · +PnL');
    col.destroy();
  } finally { done(); }
});

test('a Depth snapshot under the tiers carries its cutoff: one drawn before Plus went or before UTC midnight is not summed against today\'s (Sol, P2-7)', () => {
  const R = [0.01], view = 'v';
  assert.equal(depthHeldKey('liq', [], R, view), depthHeldKey('liq', [], R, view, null), 'no cutoff, the key of before');
  assert.notEqual(depthHeldKey('liq', [], R, view, 1_000), depthHeldKey('liq', [], R, view, 2_000));
  assert.notEqual(depthHeldKey('liq', [], R, view, 1_000), depthHeldKey('liq', [], R, view));
  const t0 = Date.UTC(2026, 11, 1), now = t0 + 6 * HOUR;
  const held: DepthPaneHeld = { key: depthHeldKey('liq', [], R, view, null), source: 'liq', ids: [], t0, t1: now, w: 10, radii: R, bid: new Float32Array(10), ask: new Float32Array(10),
    bidCoin: new Float32Array(10), askCoin: new Float32Array(10), present: null, centred: null, stepMs: 0, answeredAt: Infinity, rows: [], buckets: [0], omitted: [], coins: false, coin: 'BTC', focus: 0 };
  const lines = new DepthRangeSummary().lines({ t0, t1: now, p0: null, p1: null } as never, held, false, depthHeldKey('liq', [], R, view, t0), now);
  assert.ok(lines.some(l => l.key === 'dp-stale'), 'a hidden pane\'s snapshot of another cutoff is said to be stale, not summed');
  const pane = fs.readFileSync('src/app/panes/lower-panes.ts', 'utf8');
  // The pane's key: the cutoff now, whatever the loader's wide flag still says (a hidden wide view keeps it until it draws: Sol r2, P2-1).
  assert.match(pane, /const cutoff = plusTiers\(\) \? this\.#history\.closedBefore\(Date\.now\(\)\) : null;\r?\n\s+return depthHeldKey\('liq', \[\], radii, view, cutoff\);/, 'the pane\'s key: the cutoff now');
  assert.ok(!/const cutoff = plusTiers\(\) && !this\.#history\.shape\(\)\.wide/.test(pane), 'the wide flag no longer spares the paid rollups');
  assert.match(pane, /key: depthHeldKey\(liqHeld \? 'liq' : 'book', ids, s\.radii, liqHeld \? viewKey\(liqHeld\.view\) : '', cutoff\)/, 'the snapshot\'s: the cutoff it was drawn with');
  assert.match(pane, /this\.#dayTimer = window\.setTimeout\(\(\) => \{ this\.#dayTimer = 0; this\.#liq = null; this\.invalidate\(\); this\.rangeStale\(\); this\.#armDay\(\); \}, next - now\);/, 'read again at UTC midnight');
  assert.match(pane, /this\.#offPlus = plus\(\)\.subscribe\(\(\) => \{ this\.#history\.accessChanged\(\); this\.#liq = null; this\.invalidate\(\); this\.rangeStale\(\); \}\);/, 'and when the membership changes');
});

test('the Worker refusing a data link to a pass near its end (403 plus_required, pass_ends_first) is a link refusal: the file is read through the pass', async () => {
  const PASS = passWith('patreon:1:0', Date.now() + 2 * HOUR, 10), asked: string[] = [];
  const link = new DataLink(() => 'https://plus.liquiditymapper.com/v1', async (url, pass) => { asked.push(`${url} ${pass === PASS}`); return { status: 403, body: { error: 'plus_required', reason: 'pass_ends_first' } }; });
  assert.equal(await link.get(PASS), null);
  assert.equal(await link.get(PASS), null, 'not asked again for that pass meanwhile');
  assert.deepEqual(asked, ['https://plus.liquiditymapper.com/v1/link true']);
  const reads: { url: string; pass: string | null | undefined }[] = [];
  const read = withLink(async (url, pass) => { reads.push({ url, pass }); return { status: 200, body: { ok: 1 } }; }, link, { refusal: isRefusal });
  const file = 'https://levels.liquiditymapper.com/v1/plus/btc/triggers.json';
  assert.deepEqual(await read(file, PASS), { status: 200, body: { ok: 1 } });
  assert.deepEqual(reads, [{ url: file, pass: PASS }], 'the old way, with the pass');
});

test('a hidden wide Depth view\'s paid rollups are not summed once Plus went: the key now carries the cutoff whatever the wide flag says (Sol r2, P2-1)', async () => {
  reset(); setPlusTiersForTests(true);
  const now = Date.UTC(2026, 11, 2, 12), R = [0.01], view = 'v';
  // The loader's own rule: no cutoff while a pass counts, the free days' start once it does not (the rollups' snapshot was drawn with none).
  let pass: string | null = 'v1.e30.c2ln';
  const history = new LiqHistory(async () => null, { freeFrom, onSale: () => true, windowed: () => true, pass: () => pass, refused: () => {} });
  assert.equal(history.closedBefore(now), null, 'a member: nothing closed, the key of the rollups\' snapshot');
  pass = null;
  const cutoff = history.closedBefore(now);
  assert.equal(cutoff, freeFrom(now), 'Plus went: the free days\' start');
  assert.notEqual(depthHeldKey('liq', [], R, view, cutoff), depthHeldKey('liq', [], R, view, null), 'so the paid snapshot is stale, not summed');
  reset();
});

test('under the tiers a stand-in named in the address (?plus=, ?levels=) counts only on a page served from this computer (Sol r2, P2-2)', () => {
  reset();
  const plusAt = '?plus=http://127.0.0.1:8799/v1', levelsAt = '?levels=http://127.0.0.1:8790/v1/btc/liquidations.json';
  // Off the tiers, as before: on any page.
  setPlusTiersForTests(false);
  assert.equal(standInsAllowed('liquiditymapper.com'), true);
  assert.equal(plusApi(plusAt, 'liquiditymapper.com'), 'http://127.0.0.1:8799/v1');
  assert.equal(liqLevelsUrl(levelsAt, 'liquiditymapper.com'), 'http://127.0.0.1:8790/v1/btc/liquidations.json');
  setPlusTiersForTests(true);
  for (const page of ['liquiditymapper.com', 'www.liquiditymapper.com', 'evil.example', '']) {
    assert.equal(standInsAllowed(page), false, page);
    assert.equal(plusApi(plusAt, page), PLUS_API, `${page}: the Plus server's own address, for renewals and data links alike`);
    assert.equal(liqLevelsUrl(levelsAt, page), LIQ_LEVELS_URL, `${page}: the levels service's own address`);
  }
  for (const page of ['127.0.0.1', 'localhost', '[::1]']) {
    assert.ok(loopbackPage(page) && standInsAllowed(page), page);
    assert.equal(plusApi(plusAt, page), 'http://127.0.0.1:8799/v1', page);
    assert.equal(liqLevelsUrl(levelsAt, page), 'http://127.0.0.1:8790/v1/btc/liquidations.json', page);
  }
  assert.equal(plusApi('?plus=https://evil.example/v1', '127.0.0.1'), PLUS_API, 'a stand-in elsewhere than this computer, never');
  // Nothing else reads those two words of the address: the renewals, the data link and every Plus file go through these two.
  for (const file of ['src/app/plus/pass.ts', 'src/app/plus/link.ts', 'src/app/plus/patreon.ts', 'src/app/liq-history.ts', 'src/app/liq-levels.ts', 'src/app/hl-sides.ts']) {
    assert.ok(!/get\('(plus|levels)'\)/.test(fs.readFileSync(file, 'utf8')), file);
  }
  reset();
});

test('a Patreon login this browser would not keep holds in this tab until another tab changes the key; it is stored once the browser takes it (Sol r2, P2-3)', async () => {
  reset(); setPlusTiersForTests(true);
  const exp = Date.now() + 23 * HOUR, data = new Map<string, string>([[PLUS_GEN_STORE, '3']]);
  let full = true;
  const store = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { if (full) throw new DOMException('full', 'QuotaExceededError'); data.set(k, v); }, removeItem: (k: string) => { data.delete(k); } };
  const fresh = (): Plus => new Plus(store, async () => { throw new Error('not asked'); }, () => Date.now(), () => 'https://plus.liquiditymapper.com/v1');
  const login = async (m: Plus): Promise<void> => { resetPatreonForTests(); await takePatreonReturn({ host: back('#plus-claim=abcdefghijklmnopqrstuvwxyz'), member: m, post: async () => ({ status: 200, body: claimed(10, exp) }), session: tab(Date.now()) }); };
  const m = fresh();
  await login(m);
  assert.equal(m.key, PATREON_KEY); assert.equal(m.unstored, true); assert.equal(data.has(PLUS_STORE), false, 'nothing stored');
  // The tab shown again, or anything else that reads what is kept: the login's membership stays, said to hold in this tab only.
  m.reload(); m.reload();
  assert.equal(m.key, PATREON_KEY); assert.equal(m.state, 'on'); assert.equal(m.unstored, true);
  assert.deepEqual(patreonNow(m).status, { tone: 'ok', text: 'Plus is on in this tab only.' });
  // A key typed in is not held so: off the Patreon login nothing changed (one not kept goes with the next read, as before).
  const typed = fresh();
  assert.equal(typed.accept({ key: KEY_A, pass: passWith('gift_aaaa', exp), until: 0 }), false);
  typed.reload(); assert.equal(typed.key, null);
  // Another tab takes a key (a new generation): a real change, so this tab takes what is kept.
  full = false;
  const other = fresh();
  assert.equal(other.accept({ key: KEY_A, pass: passWith('gift_aaaa', exp), until: 0 }), true);
  m.reload();
  assert.equal(m.key, KEY_A); assert.equal(m.unstored, false);
  // Unsaved again; then the browser takes writes once more: the next write stores it as a new key (a new generation), kept from then on.
  full = true;
  await login(m);
  assert.equal(m.unstored, true);
  const gen = Number(data.get(PLUS_GEN_STORE));
  full = false;
  m.retry();
  assert.equal(m.unstored, false); assert.ok(Number(data.get(PLUS_GEN_STORE)) > gen, 'under a new generation');
  assert.equal(fresh().key, PATREON_KEY, 'another tab now reads it');
  other.reload(); assert.equal(other.key, PATREON_KEY);
  // A browser that keeps nothing at all: the login holds in the tab through every read.
  const bare = new Plus(null, async () => { throw new Error('not asked'); }, () => Date.now(), () => 'https://plus.liquiditymapper.com/v1');
  await login(bare);
  bare.reload();
  assert.equal(bare.key, PATREON_KEY); assert.equal(bare.unstored, true);
  reset();
});

test('"in this tab only" is read from the membership in force now, on every surface, never from what a past login said (Sol r2, P3-4)', async () => {
  reset(); setPlusTiersForTests(true);
  const exp = Date.now() + 23 * HOUR;
  // A login whose commit failed (the outcome says not kept), then Try again stored it: the membership says stored, and so does every surface.
  const stub = { mode: 'plain', subscribe: () => () => {}, generation: () => 0, acceptIf: () => 'unkept' as const };
  await takePatreonReturn({ host: back('#plus-claim=abcdefghijklmnopqrstuvwxyz'), member: stub as never, post: async () => ({ status: 200, body: claimed(10, exp) }), session: tab(Date.now()) });
  assert.deepEqual(patreonOutcome(), { kind: 'ok', kept: false });
  const on = member('on', 10);
  assert.deepEqual(patreonNow({ ...on, unstored: false }).status, { tone: 'ok', text: 'Plus is on in this browser.' });
  assert.deepEqual(patreonNow({ ...on, unstored: true }).status, { tone: 'ok', text: 'Plus is on in this tab only.' });
  const page = new FakePage(), done = page.install(), saved = globalThis.fetch;
  globalThis.fetch = (async () => new Response('null', { status: 404 })) as typeof fetch;
  try {
    // The presentation's card.
    const opener = new FakeElement('BUTTON'); page.body.append(opener);
    for (const [unstored, words] of [[true, 'Plus is on in this tab only.'], [false, 'Plus is on in this browser.']] as const) {
      openSheet(opener as unknown as HTMLElement, { ...member('on', 10), unstored } as never);
      assert.ok(page.body.querySelector('.px-access')!.textContent.includes(words), `the card: ${words}`);
      closeSheet();
    }
    // The panel.
    for (const [unstored, words] of [[true, 'Plus is on in this tab only.'], [false, 'Plus is on in this browser.']] as const) {
      const body = new FakeElement('DIV'); page.body.append(body);
      const pop = createStatusPop({ member: { ...member('on', 10), unstored } as never, redraw: () => {}, close: () => {}, see: () => {}, tiers: true, ent: () => 10 });
      pop.build(body as unknown as HTMLElement);
      assert.equal(body.querySelector('.pt-status')!.textContent, words, `the panel: ${words}`);
      pop.destroy(); body.remove();
    }
    // The Plus page draws Patreon's box from the whole membership (`patreonNow(member)`).
    assert.match(fs.readFileSync('src/app/plus/page.ts', 'utf8'), /patreonBox\(patreonNow\(member\), \{ id: 'plus-patreon-login' \}\)/);
  } finally { closeSheet(); globalThis.fetch = saved; done(); reset(); }
});

test('the pop-up of a member: that Plus is on and what it opens, See what Plus adds, and Remove last, its question too (2026-12-07)', () => {
  const page = new FakePage(), done = page.install();
  try {
    reset();
    const body = document.createElement('div') as unknown as FakeElement;
    document.body.append(body as unknown as Node);
    const pop = createStatusPop({ member: member('on', 10) as never, redraw: () => { body.replaceChildren(); pop.build(body as unknown as HTMLElement); }, close: () => {}, see: () => {}, tiers: true, ent: () => 10 });
    const classes = (): string[] => body.children.map(c => (c as unknown as FakeElement).className.split(' ')[0]!);
    pop.build(body as unknown as HTMLElement);
    assert.deepEqual(classes(), ['pt-box', 'pp-list', 'pp-foot', 'pp-actions']);
    assert.equal(body.querySelector('.pt-status')!.textContent, 'Plus is on in this browser.');
    assert.ok(body.querySelector('.pp-list')!.textContent.includes('Self-healing local history'));
    assert.equal(body.querySelector('.pt-login'), null);
    (body.querySelector('[data-focus="remove"]') as unknown as HTMLElement).click();
    assert.deepEqual(classes(), ['pt-box', 'pp-list', 'pp-foot', 'pp-confirm']);
    pop.destroy(); body.remove();
  } finally { done(); reset(); }
});

test('the pop-up of a local member renders the animated self-healing card reflecting toggle and recorder state', () => {
  const page = new FakePage(), done = page.install();
  try {
    reset();
    let allowed = true;
    const heal = {
      get allowed() { return allowed; },
      failed: false,
      state: { connected: true, state: 'done' as const, hours: 4, minutes: 240, lastRun: Date.now(), lastFrom: null, lastTo: null, error: null },
      onChange: () => () => {},
      set: async (on: boolean) => { allowed = on; },
    };
    const body = document.createElement('div') as unknown as FakeElement;
    document.body.append(body as unknown as Node);
    const pop = createStatusPop({ member: member('on', 10) as never, redraw: () => {}, close: () => {}, see: () => {}, heal: () => heal as never, tiers: true, ent: () => 10 });
    pop.build(body as unknown as HTMLElement);
    const svgOn = body.querySelector('.pp-heal-vis');
    assert.ok(svgOn, 'animated self-healing visual mounts inside .pp-heal');
    assert.ok(svgOn!.classList.contains('on'));
    assert.match(body.querySelector('.pp-heal-st')!.textContent, /Filled 240 missing minutes/);
    allowed = false;
    pop.build(body as unknown as HTMLElement);
    const svgOff = body.querySelector('.pp-heal-vis');
    assert.ok(svgOff && svgOff.classList.contains('off'), 'switching off puts visual into paused unhealed state');
    // A recorder from before self-healing: said in plain words, neither as an error that is tried again nor as healing at work (Karl, 2026-12-15).
    allowed = true;
    pop.destroy(); body.replaceChildren();
    const old = createStatusPop({ member: member('on', 10) as never, redraw: () => {}, close: () => {}, see: () => {}, heal: () => ({ ...heal, allowed: true, older: true, state: { ...heal.state, connected: false, state: 'idle' } }) as never, tiers: true, ent: () => 10 });
    old.build(body as unknown as HTMLElement);
    assert.equal(body.querySelector('.pp-heal-st')!.textContent, 'Your recorder is too old for this. Update it and start it again: Run locally has the steps.');
    assert.ok(body.querySelector('.pp-heal-vis')!.classList.contains('off'));
    assert.deepEqual(['off', 'err', 'run', 'ok', 'wait'].filter(tone => body.querySelector('.pp-heal-dot')!.classList.contains(tone)), ['off']);
    old.destroy(); body.remove();
  } finally { done(); reset(); }
});

test('Connect AI says a recorder from before the membership is too old, and one that does not answer that it does not answer (Karl, 2026-12-15)', () => {
  const page = new FakePage(), done = page.install(), saved = { fetch: globalThis.fetch, location: globalThis.location };
  globalThis.fetch = (async () => { throw new TypeError('no network in this test'); }) as typeof fetch;
  Object.assign(globalThis, { location: { port: '8787', protocol: 'http:' } });
  try {
    reset(); setPlusTiersForTests(true);
    plus().acceptIf(plus().generation(), { key: PATREON_KEY, pass: passWith('patreon:1:0', Date.now() + 23 * HOUR, 10), until: 0 }, [], undefined, true);
    const says = (member: object): string => {
      const body = document.createElement('div') as unknown as FakeElement;
      document.body.append(body as unknown as Node);
      buildConnectAi(body as unknown as HTMLElement, { served: { local: true, mcp: '/mcp', port: 8787, failed: false }, openRunLocal() {}, reposition() {}, member: { allowed: true, failed: false, older: false, onChange: () => () => {}, ...member } as never });
      const text = body.textContent;
      body.remove();
      return text;
    };
    const old = 'Your recorder is too old for this. Update it and start it again: Run locally has the steps.', silent = 'No answer from the recorder yet.';
    assert.ok(says({ older: true }).includes(old) && !says({ older: true }).includes(silent));
    assert.ok(says({ failed: true }).includes(silent) && !says({ failed: true }).includes(old));
    assert.ok(!says({}).includes(old) && !says({}).includes(silent));
    assert.ok(!says({ older: true, allowed: false }).includes(old), 'switched off: nothing is wrong');
  } finally { done(); Object.assign(globalThis, saved); reset(); }
});

test('on a phone each line of the pop-up of a member closes it and opens its feature, PnL positions (not on phones) left out (Karl, 2026-12-08)', () => {
  const page = new FakePage(), done = page.install();
  try {
    reset();
    const body = document.createElement('div') as unknown as FakeElement, went: string[] = [];
    document.body.append(body as unknown as Node);
    const go = (id: string) => () => { went.push(id); };
    const pop = createStatusPop({ member: member('on', 10) as never, redraw: () => {}, close: go('close'), see: () => {}, doors: () => ({ groups: go('groups'), history: go('history'), trades: go('trades'), compass: go('compass'), horizon: go('horizon'), skiron: go('skiron'), argus: go('argus'), data: go('data') }), tiers: true, ent: () => ent });
    let ent = 10; pop.build(body as unknown as HTMLElement); assert.equal(!!body.querySelector('[data-focus="door-horizon"]'), horizonEnt() <= 10, 'Horizon only where Plus opens it'); assert.ok(!body.querySelector('[data-focus="door-skiron"]') && !/Argus|Skiron/.test(body.textContent), 'what Pro adds is not a Plus member\'s'); body.replaceChildren();
    ent = 100; pop.build(body as unknown as HTMLElement);
    assert.doesNotMatch(body.textContent, /PnL positions/); assert.deepEqual(body.querySelectorAll('.pp-in').map(p => p.textContent), ['In the Live view', 'In both views', 'In the Macro view']);
    for (const id of ['skiron', 'argus', 'data', 'groups', 'history', 'trades', 'compass', 'horizon']) (body.querySelector(`[data-focus="door-${id}"]`) as unknown as HTMLElement).click();
    assert.deepEqual(went, ['close', 'skiron', 'close', 'argus', 'close', 'data', 'close', 'groups', 'close', 'history', 'close', 'trades', 'close', 'compass', 'close', 'horizon']);
    pop.destroy(); body.remove();
  } finally { done(); reset(); }
});

test('the list of what a plan opened goes by view, that of the view on the screen first', () => {
  const page = new FakePage(), done = page.install();
  try {
    reset(); const body = document.createElement('div') as unknown as FakeElement; document.body.append(body as unknown as Node); let ent = 10;
    const pop = createStatusPop({ member: member('on', 10) as never, redraw: () => {}, close: () => {}, see: () => {}, tiers: true, ent: () => ent });
    const said = (view: string, level: number): string[][] => { document.documentElement.dataset.view = view; ent = level; body.replaceChildren(); pop.build(body as unknown as HTMLElement); const names = body.querySelectorAll('.pp-in').map(p => p.textContent), rows = body.querySelectorAll('.pp-rows'); return names.map((n, i) => [n, ...rows[i]!.querySelectorAll('li').map(li => li.textContent)]); };
    const now = ['Trader groups side by side', 'The whole history', 'PnL positions', 'Trade history on the chart', 'Self-healing local history'], plusLong = ['In the Macro view', 'Compass signals on your phone', ...(horizonEnt() <= 10 ? ['Horizon'] : [])];
    assert.deepEqual(said('live', 10), [['In the Live view', ...now], plusLong]); assert.deepEqual(said('macro', 10), [plusLong, ['In the Live view', ...now]]);
    assert.deepEqual(said('macro', 100), [['In the Macro view', 'Compass signals on your phone', 'Horizon'], ['In both views', 'Argus anomalies', 'Argus warnings', 'Recorded data to download'], ['In the Live view', 'Skiron', ...now]]);
    pop.destroy(); body.remove();
  } finally { done(); reset(); }
});

test('a Remove this tab could not store is said with the login beside it (Sol r2, P3-5)', () => {
  const view = popView({ state: 'none', until: null, key: null, unverified: false, unstored: true }, { mode: 'idle', revealed: null, removed: false }, true);
  assert.equal(view.status?.text, 'Removed in this tab only: this browser still keeps the key.'); assert.equal(view.patreon, true);
  const page = new FakePage(), done = page.install();
  try {
    const body = new FakeElement('DIV'); page.body.append(body);
    const pop = createStatusPop({ member: { ...member('none', null), unstored: true } as never, redraw: () => {}, close: () => {}, see: () => {}, tiers: true, ent: () => 0 });
    pop.build(body as unknown as HTMLElement);
    assert.ok(body.textContent.includes('Removed in this tab only: this browser still keeps the key.'));
    assert.ok(body.querySelector('.pt-login'), 'and the login');
    pop.destroy();
  } finally { done(); }
});

test('a clock set back behind the moment the comparison was read reads it again: a pass counting again opens it at once (Sol r2, P3-6)', () => {
  reset(); setPlusTiersForTests(true);
  const saved = globalThis.fetch;
  globalThis.fetch = (async () => { throw new TypeError('no network in this test'); }) as typeof fetch;
  try {
    // The page's membership keeps nothing in Node (no localStorage), so a renewal's read of what is kept would drop it: it is taken as a
    // Patreon login's is, held in this tab (P2-3), as a browser's storage would keep it.
    assert.equal(plus().acceptIf(plus().generation(), { key: PATREON_KEY, pass: passWith('patreon:1:0', Date.now() + 23 * HOUR, 10), until: 0 }, [], undefined, true), 'unkept');
    const ends = plus().passEnds!;
    assert.equal(compareLocked(ends + 1), true, 'the pass stopped counting: locked');
    assert.equal(compareLocked(ends - 60_000), false, 'the clock set back inside the pass: open again, not locked until the next announcement');
    assert.equal(compareLocked(ends + 1), true);
  } finally { globalThis.fetch = saved; reset(); }
});

test('the address is cleaned from the whole of it, so a served path beginning with "//" is cleaned too (Sol r2, P3-7)', () => {
  resetPatreonForTests();
  const h = host('#plus-claim=abcdefghijklmnopqrstuvwxyz', '//evil.example/x', `?coin=ETH&${ATTEMPT_PARAM}=${NONCE}`);
  assert.deepEqual(takeReturn(h), { kind: 'claim', code: 'abcdefghijklmnopqrstuvwxyz' });
  assert.deepEqual(h.replaced, [`${SITE}//evil.example/x?coin=ETH`], 'this origin, the path as it was, no fragment and no nonce');
  assert.equal(new URL(h.replaced[0]!).origin, SITE);
  resetPatreonForTests();
});

test('a return address longer than the Worker takes comes back to the page\'s path, and the address it left out is put back (Sol r2, P3-8)', async () => {
  reset(); setPlusTiersForTests(true);
  const long = `${SITE}/?layout=${'x'.repeat(1_100)}#guide/x`, b = boundedReturn(long, NONCE);
  assert.deepEqual(b, { address: `${SITE}/?${ATTEMPT_PARAM}=${NONCE}`, back: `${SITE}/?layout=${'x'.repeat(1_100)}` });
  assert.deepEqual(boundedReturn(`${SITE}/plus/?coin=ETH`, NONCE), { address: `${SITE}/plus/?coin=ETH&${ATTEMPT_PARAM}=${NONCE}`, back: null }, 'within the limit, as before');
  const pad = RETURN_MAX - `${SITE}/?q=&${ATTEMPT_PARAM}=${NONCE}`.length;
  assert.equal(boundedReturn(`${SITE}/?q=${'y'.repeat(pad)}`, NONCE).back, null, 'at the limit: the whole address');
  assert.notEqual(boundedReturn(`${SITE}/?q=${'y'.repeat(pad + 1)}`, NONCE).back, null, 'one character more: the path alone');
  assert.equal(boundedReturn(`${SITE}/${'p'.repeat(1_100)}?q=1`, NONCE).address, `${SITE}/?${ATTEMPT_PARAM}=${NONCE}`, 'a path too long itself: the site\'s root');
  // The press: the Worker is told the short address, the attempt keeps the long one.
  const went: string[] = [], store = tab(null);
  assert.equal(startPatreon(url => { went.push(url); }, long, 'https://plus.liquiditymapper.com/v1', store, Date.now(), NONCE), true);
  const told = new URL(went[0]!).searchParams.get('return')!;
  assert.equal(told, b.address); assert.ok(told.length <= RETURN_MAX);
  assert.equal((JSON.parse(store.data.get(PATREON_STARTED)!) as { back?: string }).back, b.back);
  // The way back to the short address: cleaned, the long one put back, the claim traded.
  const h = host('#plus-claim=abcdefghijklmnopqrstuvwxyz', '/', `?${ATTEMPT_PARAM}=${NONCE}`);
  const { m, post, asked } = plain(() => ({ status: 200, body: claimed(10, Date.now() + 23 * HOUR) }));
  await takeWayBack(h, { member: m, post, session: store });
  assert.deepEqual(h.replaced, [`${SITE}/`, b.back]);
  assert.equal(asked.length, 1); assert.equal(m.key, PATREON_KEY);
  // An address of another origin kept with an attempt is never put back.
  const odd = tab(null);
  odd.data.set(PATREON_STARTED, JSON.stringify({ at: Date.now(), nonce: NONCE, back: 'https://evil.example/x' }));
  const g = host('#plus-patreon=denied', '/', `?${ATTEMPT_PARAM}=${NONCE}`);
  await takeWayBack(g, { member: m, post, session: odd });
  assert.deepEqual(g.replaced, [`${SITE}/`]);
  reset();
});

test('on a page that can start no login it says where a Patreon login works (Sol r2, P3-9)', () => {
  const words = 'Patreon login works on liquiditymapper.com, or on a local copy opened at 127.0.0.1 or localhost.';
  const v = patreonView({ standing: 'none', why: '', unverified: false, elsewhere: true }, null);
  assert.equal(v.note, words);
  assert.equal(patreonView({ standing: 'on', why: '', unverified: false, elsewhere: true }, null).note, null, 'nothing to say once Plus is on');
  assert.equal(patreonView({ standing: 'none', why: '', unverified: false }, null).note, null, 'on the site itself, nothing more');
  for (const page of ['http://192.168.1.5:8787', 'http://[::1]:8787', 'https://lmf.example.org', 'null']) assert.equal(patreonNow(member('none', null), page).note, words, page);
  assert.equal(patreonNow(member('none', null), 'https://liquiditymapper.com').note, null);
  // A copy on this computer logs in itself (a secret binds it), on any port: nothing more to say there.
  for (const page of ['http://127.0.0.1:8787', 'http://localhost:8787', 'http://localhost:5173']) assert.equal(patreonNow(member('none', null), page).note, null, page);
  const done = new FakePage().install();
  try {
    const box = patreonBox(v) as unknown as FakeElement, kids = box.children.filter((k): k is FakeElement => k instanceof FakeElement);
    const at = kids.findIndex(k => k.classList.contains('pt-login'));
    assert.ok(at >= 0); assert.equal(kids[at + 1]?.classList.contains('pt-note'), true, 'right beside the login');
    assert.equal(kids[at + 1]!.textContent, words);
  } finally { done(); }
});

test('off the tiers the presentation reads the membership\'s state once a drawing, as before them (Sol r2, P3-10)', () => {
  reset(); setPlusTiersForTests(false);
  const page = new FakePage(), done = page.install(), saved = globalThis.fetch;
  globalThis.fetch = (async () => new Response('null', { status: 404 })) as typeof fetch;
  try {
    let reads = 0;
    const m = { get state(): 'none' { reads++; return 'none'; }, until: null, subscribe: () => () => {} };
    const opener = new FakeElement('BUTTON'); page.body.append(opener);
    openSheet(opener as unknown as HTMLElement, m as never);
    assert.equal(reads, 1);
  } finally { closeSheet(); globalThis.fetch = saved; done(); reset(); }
});

test('an IDB-mode renewal the Worker answers 503 upstream (Patreon not checked) keeps the pass through the database and says why (Worker b0fbb90)', async () => {
  reset(); setPlusTiersForTests(true);
  try {
    const b = browser(), a = b.open();
    await until(() => a.mode === 'idb');
    await readSeed(new PlusDb(b.idb.factory));
    const cap = await a.capture();
    assert.ok(cap !== null && typeof cap !== 'number');
    assert.equal(await a.acceptIf(cap, { key: PATREON_KEY, pass: passWith('patreon:1:0', NOW + 2 * HOUR, 10), until: 0 }), 'kept');
    const server = slowPost(), x = b.open({ post: server.post });
    await until(() => x.mode === 'idb' && x.key === PATREON_KEY);
    x.pass();
    await until(() => server.asked.length === 1);
    server.asked[0]!.answer({ status: 503, body: { error: 'upstream' }, retryAfter: 300 });
    await until(() => x.unverified);
    assert.equal(x.unverifiedWhy, 'upstream');
    assert.equal(x.state, 'on', 'the pass is kept'); assert.equal(plusEnt(undefined, x), 10);
    assert.equal(x.key, PATREON_KEY);
    x.pass();
    assert.equal(server.asked.length, 1, 'not asked again before the wait it named');
  } finally { reset(); }
});

test('a stored key always reaches Remove: in the status, and for a key that opens nothing in the presentation\'s foot (Sol r3, P2-1)', () => {
  const idle: PopUi = { mode: 'idle', revealed: null, removed: false };
  for (const [state, ent, unverified, actions] of [['on', 10, false, ['remove']], ['on', 0, false, ['remove']], ['checking', 0, true, ['retry', 'remove']], ['checking', 0, false, ['remove']], ['ended', 0, false, ['remove']], ['none', 0, false, []]] as const) {
    assert.deepEqual(popView({ state, until: null, key: state === 'none' ? null : PATREON_KEY, unverified, ent }, idle, true).actions, [...actions], `${state} ${ent} ${unverified}`);
    assert.equal(plusButtonAction(state, true, ent), state === 'checking' || ent === 10 ? 'status' : 'sheet', state);
  }
  assert.equal(popView({ state: 'checking', until: null, key: PATREON_KEY, unverified: true, ent: 0 }, { ...idle, mode: 'confirm' }, true).confirm, 'Remove this key from this browser? Nothing changes on Patreon.');
  assert.match(fs.readFileSync('src/app/plus/panel.ts', 'utf8'), /export function pressPlus\(anchor: HTMLElement\): void \{\n\s+if \(plusButtonAction\(plus\(\)\.state\) === 'sheet'\) \{ seePlus\(anchor\); return; \}/);
});

test('a login held in this tab only can be stored again, and the Plus page says how to have Plus on the map (Sol r3, P2-2)', async () => {
  reset(); setPlusTiersForTests(true);
  const exp = Date.now() + 23 * HOUR, data = new Map<string, string>();
  let full = true;
  const store = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { if (full) throw new DOMException('full', 'QuotaExceededError'); data.set(k, v); }, removeItem: (k: string) => { data.delete(k); } };
  const m = new Plus(store, async () => { throw new Error('not asked'); }, () => Date.now(), () => 'https://plus.liquiditymapper.com/v1');
  await takePatreonReturn({ host: back('#plus-claim=abcdefghijklmnopqrstuvwxyz'), member: m, post: async () => ({ status: 200, body: claimed(10, exp) }), session: tab(Date.now()) });
  assert.equal(m.unstored, true); assert.equal(m.saveFailed, true, 'the storage may take it yet: Try again');
  assert.equal(await m.keepAgain(), 'unkept', 'still full');
  full = false;
  assert.equal(await m.keepAgain(), 'kept'); assert.equal(m.unstored, false); assert.equal(m.saveFailed, false);
  assert.ok(data.has(PLUS_STORE), 'stored');
  // A browser that keeps nothing at all cannot recover: no Try again.
  const bare = new Plus(null, async () => { throw new Error('not asked'); }, () => Date.now(), () => 'https://plus.liquiditymapper.com/v1');
  resetPatreonForTests();
  await takePatreonReturn({ host: back('#plus-claim=abcdefghijklmnopqrstuvwxyz'), member: bare, post: async () => ({ status: 200, body: claimed(10, exp) }), session: tab(Date.now()) });
  assert.equal(bare.unstored, true); assert.equal(bare.saveFailed, false);
  // The Plus page: the map is another page, and Try again where the storage may take it.
  const page = fs.readFileSync('src/app/plus/page.ts', 'utf8'), section = page.slice(page.indexOf('function tiersSection()'), page.indexOf('function memberSection('));
  assert.match(section, /\.\.\.\(tabOnly \? \[el\('p', \{ textContent: t\('To have Plus on the map, log in with Patreon from the map itself\.'\) \}\)\] : \[\]\)/);
  assert.match(section, /\.\.\.\(member\.unstored && member\.saveFailed \? \[el\('p', \{ class: 'said-bad', textContent: t\('Plus could not be saved in this browser just now\.'\) \}\),/);
  assert.match(section, /id: 'plus-keep-again', textContent: t\('Try again'\), onclick: \(\) => \{ void keepAgainSettling\(member, paid\)/);
  // The presentation: its pill in the card's words, and Try again under the card.
  const fake = new FakePage(), done = fake.install(), saved = globalThis.fetch;
  globalThis.fetch = (async () => new Response('null', { status: 404 })) as typeof fetch;
  try {
    let kept = 0;
    const opener = new FakeElement('BUTTON'); fake.body.append(opener);
    openSheet(opener as unknown as HTMLElement, { ...member('on', 10), unstored: true, saveFailed: true, keepAgain: async () => { kept++; return 'kept' as const; } } as never);
    const pill = fake.body.querySelector('.px-pill.on')!;
    assert.equal(pill.hidden, false); assert.ok(pill.textContent.includes('Plus is on in this tab only.'));
    const keep = fake.body.querySelector('.px-keep')!;
    assert.equal(keep.hidden, false);
    keep.querySelector('.px-keep-again')!.click();
    assert.equal(kept, 1);
    closeSheet();
    openSheet(opener as unknown as HTMLElement, { ...member('on', 10), unstored: false } as never);
    assert.ok(fake.body.querySelector('.px-pill.on')!.textContent.includes('Plus is on in this browser'));
    assert.equal(fake.body.querySelector('.px-keep')!.hidden, true);
  } finally { closeSheet(); globalThis.fetch = saved; done(); reset(); }
});

test('Retry-After is honoured: a claim waits the named minute while it lives, and Try again waits out a 503 upstream in both modes (Sol r3, P3-1)', async () => {
  reset(); setPlusTiersForTests(true);
  const exp = Date.now() + 23 * HOUR, code = 'abcdefghijklmnopqrstuvwxyz', T0 = 1_000_000;
  let clock = T0;
  const waits: number[] = [];
  let busy = 1;
  const minute = plain(() => busy-- > 0 ? { status: 503, body: { error: 'storage' }, retryAfter: 60 } : { status: 200, body: claimed(10, exp) });
  assert.equal((await claimPatreon(code, { member: minute.m, post: minute.post, now: () => clock, pause: async ms => { waits.push(ms); clock += ms; } }))?.kind, 'ok');
  assert.deepEqual(waits, [60_000], 'the Worker\'s minute, not ten seconds'); assert.equal(minute.asked.length, 2);
  // A wait the claim would not outlive (120 s, less a margin) is not waited.
  waits.length = 0;
  const long = plain(() => ({ status: 503, body: { error: 'storage' }, retryAfter: 115 }));
  assert.deepEqual(await claimPatreon(code, { member: long.m, post: long.post, now: () => clock, pause: async ms => { waits.push(ms); } }), { kind: 'error', text: 'The Patreon login could not be finished. Log in again.' });
  assert.deepEqual(waits, []); assert.equal(long.asked.length, 1);
  // Plain mode: a renewal answered 503 upstream keeps Try again off until the Worker's deadline.
  const up = plain(() => ({ status: 503, body: { error: 'upstream' }, retryAfter: 300 }));
  up.m.accept({ key: PATREON_KEY, pass: passWith('patreon:1:0', Date.now() + 2 * HOUR, 10), until: 0 });
  up.m.pass();
  await until(() => up.m.unverified);
  const deadline = up.m.waitUntil;
  assert.ok(deadline !== null && deadline > Date.now() + 290_000, 'the Worker\'s five minutes');
  up.m.retry();
  await new Promise(r => setTimeout(r, 20));
  assert.equal(up.asked.length, 1, 'Try again sends nothing before the deadline');
  // The pop-up draws it off, and draws itself again at the deadline.
  const fake = new FakePage(), done = fake.install();
  try {
    const body = new FakeElement('DIV'); fake.body.append(body);
    const stub = { ...member('checking', null), unverified: true, unverifiedWhy: 'upstream', waitUntil: Date.now() + 300_000 };
    const pop = createStatusPop({ member: stub as never, redraw: () => {}, close: () => {}, see: () => {}, tiers: true, ent: () => 0 });
    pop.build(body as unknown as HTMLElement);
    const tryAgain = body.querySelector('[data-focus="retry"]')!;
    assert.equal((tryAgain as unknown as { disabled: boolean }).disabled, true);
    assert.equal(body.querySelector('.pt-status')!.textContent, 'Patreon could not be checked just now. Try again in a few minutes.');
    pop.destroy();
  } finally { done(); }
  // IDB mode the same.
  const b = browser(), a = b.open();
  await until(() => a.mode === 'idb');
  await readSeed(new PlusDb(b.idb.factory));
  const cap = await a.capture();
  assert.ok(cap !== null && typeof cap !== 'number');
  assert.equal(await a.acceptIf(cap, { key: PATREON_KEY, pass: passWith('patreon:1:0', NOW + 2 * HOUR, 10), until: 0 }), 'kept');
  const server = slowPost(), x = b.open({ post: server.post });
  await until(() => x.mode === 'idb' && x.key === PATREON_KEY);
  x.pass();
  await until(() => server.asked.length === 1);
  server.asked[0]!.answer({ status: 503, body: { error: 'upstream' }, retryAfter: 300 });
  await until(() => x.unverified);
  assert.ok(x.waitUntil !== null);
  x.retry();
  await new Promise(r => setTimeout(r, 20));
  assert.equal(server.asked.length, 1);
  reset();
});

test('a refused start: in a frame the login opens the Plus page at top level, and Patreon\'s login not set up is said plainly (Sol r3, P3-2)', async () => {
  reset(); setPlusTiersForTests(true);
  const opened: string[] = [];
  let started = 0;
  assert.equal(pressLogin({ framed: true, open: url => { opened.push(url); }, start: () => { started++; } }), 'opened');
  assert.deepEqual(opened, ['https://liquiditymapper.com/plus/']); assert.equal(started, 0, 'no attempt kept, no trip from the frame');
  assert.equal(pressLogin({ framed: false, origin: 'https://liquiditymapper.com', hostname: 'liquiditymapper.com', open: url => { opened.push(url); }, start: () => { started++; } }), 'started');
  assert.equal(started, 1); assert.equal(opened.length, 1);
  assert.match(fs.readFileSync('src/app/plus/patreon.ts', 'utf8'), /onclick: \(\) => \{ \(o\.start \?\? \(\(\) => \{ pressLogin\(\); \}\)\)\(\); \}/);
  const words = 'Logging in with Patreon is not available just now. Try again later. If it lasts, write to support@liquiditymapper.com.';
  // A renewal: said the same way once the pass has run out, never as a connection to check.
  const off = plain(() => ({ status: 503, body: { error: 'patreon_not_configured' }, retryAfter: 30 }));
  off.m.accept({ key: PATREON_KEY, pass: passWith('patreon:1:0', Date.now() + 2 * HOUR, 10), until: 0 });
  off.m.pass();
  await until(() => off.m.unverified);
  assert.equal(off.m.unverifiedWhy, 'not_configured'); assert.equal(off.m.waitUntil, null, 'only Patreon not checked holds Try again');
  assert.deepEqual(patreonView({ standing: 'checking', why: '', unverified: true, unavailable: true }, null).status, { tone: 'error', text: words });
  assert.deepEqual(patreonNow({ ...member('checking', null), unverified: true, unverifiedWhy: 'not_configured' }).status, { tone: 'error', text: words });
  reset();
});

test('a copy served from another origin opens the Plus page on the site for the login, as a framed page does; the site, its www and this computer start it here (Sol r5, P3)', () => {
  reset(); setPlusTiersForTests(true);
  try {
    const press = (origin: string, hostname: string, framed = false): { went: string; opened: string[]; started: number } => {
      const opened: string[] = [];
      let started = 0;
      const went = pressLogin({ framed, origin, hostname, open: url => { opened.push(url); }, start: () => { started++; } });
      return { went, opened, started };
    };
    // A self-hosted copy, a preview host, the site without https, a page with an opaque origin, another computer: a return address the
    // Worker refuses.
    for (const [origin, hostname] of [['https://lmf.example.org', 'lmf.example.org'], ['https://liquiditymapper.pages.dev', 'liquiditymapper.pages.dev'], ['http://liquiditymapper.com', 'liquiditymapper.com'], ['null', ''], ['http://192.168.1.5:8787', '192.168.1.5'], ['https://localhost:8787', 'localhost']] as const) {
      const r = press(origin, hostname);
      assert.equal(r.went, 'opened', origin);
      assert.deepEqual(r.opened, ['https://liquiditymapper.com/plus/'], `${origin}: the Plus page on the site, in a new tab`);
      assert.equal(r.started, 0, `${origin}: no attempt kept, no trip the Worker would refuse`);
    }
    for (const [origin, hostname] of [['https://liquiditymapper.com', 'liquiditymapper.com'], ['https://www.liquiditymapper.com', 'www.liquiditymapper.com'], ['http://127.0.0.1:8787', '127.0.0.1'], ['http://localhost:8787', 'localhost'], ['http://localhost:5173', 'localhost'], ['http://127.0.0.1:8788', '127.0.0.1']] as const) {
      const r = press(origin, hostname);
      assert.equal(r.went, 'started', origin); assert.equal(r.started, 1, origin); assert.deepEqual(r.opened, [], origin);
    }
    assert.equal(press('https://liquiditymapper.com', 'liquiditymapper.com', true).went, 'opened', 'framed on the site itself: still the Plus page at top level');
    assert.deepEqual(LOGIN_ORIGINS, ['https://liquiditymapper.com', 'https://www.liquiditymapper.com'], 'the Worker\'s allowlist, this computer aside');
    assert.equal(loginHere({ framed: false, origin: 'https://liquiditymapper.com.evil.example', hostname: 'liquiditymapper.com.evil.example' }), false, 'compared exactly');
    // Such a page keeps its note beside the login.
    const view = patreonView({ standing: 'none', why: '', unverified: false, elsewhere: true }, null);
    assert.equal(view.login, true); assert.equal(view.note, 'Patreon login works on liquiditymapper.com, or on a local copy opened at 127.0.0.1 or localhost.');
  } finally { reset(); }
});

test('a grant of Plus\'s level lets an earlier login\'s "No Plus tier" go, as from another tab (Sol r3, P3-3)', async () => {
  reset(); setPlusTiersForTests(true);
  const exp = Date.now() + 23 * HOUR, data = new Map<string, string>();
  const store = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v); }, removeItem: (k: string) => { data.delete(k); } };
  const mine = new Plus(store, async () => { throw new Error('not asked'); }, () => Date.now(), () => 'https://plus.liquiditymapper.com/v1');
  await takePatreonReturn({ host: back('#plus-claim=abcdefghijklmnopqrstuvwxyz'), member: mine, post: async () => ({ status: 200, body: claimed(0, exp) }), session: tab(Date.now()) });
  assert.deepEqual(patreonOutcome(), { kind: 'none' });
  // Joined and logged in from another tab: this tab takes the paid key.
  const other = new Plus(store, async () => { throw new Error('not asked'); }, () => Date.now(), () => 'https://plus.liquiditymapper.com/v1');
  other.accept({ key: PATREON_KEY, pass: passWith('patreon:4821193:0', exp, 10), until: 0 });
  mine.reload();
  const view = patreonNow(mine);
  assert.deepEqual(view.status, { tone: 'ok', text: 'Plus is on in this browser.' }); assert.equal(view.said, null, 'no "No Plus tier" beside it');
  assert.equal(patreonOutcome(), null, 'let go');
  reset();
});

test('the over-long return\'s address is put back before the language is picked, its fragment and nonce kept for the way back (Sol r3, P3-4)', async () => {
  reset(); setPlusTiersForTests(true);
  const now = Date.now(), long = `${SITE}/?lang=de&layout=${'x'.repeat(1_100)}`;
  const marked = (backTo: string, nonce = NONCE): ReturnType<typeof tab> => { const s = tab(null); s.data.set(PATREON_STARTED, JSON.stringify({ at: now - 60_000, nonce, back: backTo })); return s; };
  const h = host('#plus-claim=abcdefghijklmnopqrstuvwxyz', '/', `?${ATTEMPT_PARAM}=${NONCE}`), store = marked(long);
  assert.equal(restoreLongReturn(h, store, now), true);
  assert.deepEqual(h.replaced, [`${long}&${ATTEMPT_PARAM}=${NONCE}#plus-claim=abcdefghijklmnopqrstuvwxyz`]);
  assert.equal(new URLSearchParams(h.location.search).get('lang'), 'de', 'the language the address chose counts from the start');
  assert.equal(store.data.has(PATREON_STARTED), true, 'the attempt is left for the way back');
  // The way back then takes it as before, and the address is the long one.
  const { m, post, asked } = plain(() => ({ status: 200, body: claimed(10, Date.now() + 23 * HOUR) }));
  await takeWayBack(h, { member: m, post, session: store });
  assert.equal(asked.length, 1); assert.equal(m.key, PATREON_KEY);
  assert.equal(h.replaced.at(-1), long);
  // Nothing else is touched: another nonce, an attempt of another origin, no attempt's address, or the tiers off.
  for (const [why, s] of [['another nonce', marked(long, 'someone-elses-nonce_000')], ['another origin', marked('https://evil.example/?lang=de')], ['no address kept', tab(now - 60_000)]] as const) {
    const g = host('#plus-claim=abcdefghijklmnopqrstuvwxyz', '/', `?${ATTEMPT_PARAM}=${NONCE}`);
    assert.equal(restoreLongReturn(g, s, now), false, why); assert.deepEqual(g.replaced, [], why);
  }
  setPlusTiersForTests(false);
  assert.equal(restoreLongReturn(host('#plus-claim=abcdefghijklmnopqrstuvwxyz', '/', `?${ATTEMPT_PARAM}=${NONCE}`), marked(long), now), false, 'off the tiers');
  // Both entry points put it back before they pick the language.
  for (const file of ['src/app/boot.ts', 'src/app/plus/boot.ts']) assert.match(fs.readFileSync(file, 'utf8'), /restoreLongReturn\(\);\nawait loadLanguage\(\);/, file);
  reset();
});
