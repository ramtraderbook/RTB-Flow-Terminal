/**
 * The PnL positions' files, read from the levels service only with a pass of Plus's level (without one nothing is asked for, not even a
 * link), and through the tab's data link as the Depth history's are (`plus/link.ts`, Addendum B, 2026-12-02): the Worker only hands out the
 * link, and the files come from the edge's cache with no pass sent. A sealed day's two files never change and are read with the browser's
 * `default` cache; the index and today's two files are revalidated (`no-cache`). A link refused is dropped and a new one asked for once,
 * then the file is read the old way, with the pass (as it is where no link can be had). A 404 through a link counts as refused here: the
 * service in use before its link build (aa89c8b) answers every positions path under a good token 404, and taking that as the file's answer
 * would leave the layer dark; a day truly missing then answers 404 on the pass path too, and is a gap as before.
 *
 * - The index first, then the days the view shows (newest first, each day's totals and dots together, taken only as a pair of one snapshot),
 *   kept for the session once read (a sealed day does not change); today's totals and dots every five minutes while the view reaches today,
 *   likewise only as a pair of one snapshot (`sameAnchor`), with the index read again beside them. Two pairs at most are read at once,
 *   today's among them (`AT_ONCE`).
 * - Answers: 403 `plus_required` from either file of a pair is the gate's refusal, taken as soon as that file answers (the other file, still
 *   on its way, and every other read then ask nothing more with the pass): the pass is handed back (`refused`, which drops it and renews
 *   it, as the Depth history does) and nothing more is asked until the pass changes. A 503 (`positions loading`, `positions busy`, `no
 *   positions yet`, `positions file unavailable`, `plus_unavailable`) is "not ready": asked again after its `Retry-After` (5 s to 10 min, a
 *   minute when none). A 404 is a day without files (retired, or the pane switched off on the server): a gap, asked again ten minutes later.
 *   Anything else, or no answer, is a failed read, asked again a minute later; a file past its size (413 here) ten minutes later.
 * - The pass can go while a read is on its way (Remove, a renewal, the level falling, or the gate refusing it before the store has let it
 *   go): before every request of a read, the link's included, the pass in force is asked again (a refused one is in force no more), the
 *   tab's shared link is dropped only by a read whose pass still is, and a read whose pass is not (or begun before a `reset`) changes nothing.
 * - Memory: a file is read for at most `DOTS_BYTES_MAX` or `FILE_BYTES_MAX` decoded bytes before it is parsed (the body is cancelled past
 *   it), the index for at most `INDEX_DAYS_MAX` days, and the days held hold at most `DOTS_KEPT` dots between them once each pair has come:
 *   the newest first (today's pair while the view reaches today, then the days in view, newest first), the days out of view (today's pair
 *   among them) letting a day in view in before it is asked.
 */
import { isRefusal, retryAfterSeconds, type LiqAnswer, type LiqFetch } from '../liq-history.ts';
import { dataLink, withLink, type LinkSource } from '../plus/link.ts';
import { DAY_MS, dayStartOf, parseDay, parseDots, parseIndex, sameAnchor, type PositionsDay, type PositionsDots, type PositionsIndex } from './format.ts';

/** The five routes beside the levels file (`…/v1/btc/liquidations.json` → `…/v1/plus/btc/positions…`), so a local stand-in (`?levels=`) answers them too. */
export interface PositionsUrls { index: string; today: string; todayDots: string; day(day: string): string; dots(day: string): string }
export function positionsUrls(levelsUrl: string): PositionsUrls | null {
  const m = /^(.*)\/v1\/([a-z0-9]+)\/liquidations\.json$/.exec(levelsUrl);
  if (!m) return null;
  const base = `${m[1]}/v1/plus/${m[2]}`;
  return {
    index: `${base}/positions-index.json`, today: `${base}/positions-today.json`, todayDots: `${base}/positions-dots-today.json`,
    day: day => `${base}/positions/${day}.json`, dots: day => `${base}/positions-dots/${day}.json`,
  };
}

/** How often today's files and the index are read again while the pane is drawn. */
export const TODAY_EVERY_MS = 5 * 60_000;
/**
 * Today's pair is not read again sooner than this after a read, whatever else asks (a pair of another day than the index names, at the rollover,
 * would otherwise be asked again at every drawing until the index is read again; a pair of two snapshots waits as long).
 */
export const TODAY_FLOOR_MS = 30_000;
/** A failed read is tried again after this. */
export const FAILED_WAIT_MS = 60_000;
/** A day without files (404), or a file past its size, is asked for again after this. */
export const MISSING_WAIT_MS = 10 * 60_000;
/** Pairs read at once (a day's totals and its dots; today's pair counts as one), within the service's eight answers in flight. */
export const AT_ONCE = 2;
/** Sealed days kept in memory at most (about 40 kB of dots each as served, some 200 kB as columns). */
export const DAYS_KEPT = 200;
/** The most days a view asks for: a wider view draws its newest half year (measured 2026-12-07: 92 days of everyone's, 565,000 dots, came in 4 s and drew in 20 ms; 258 in 18 s and 130 ms a zoom step). */
export const DAYS_ASKED = 184;
/**
 * The most decoded bytes a dots file is read for, and any other positions file (the index, a day's totals): a dots file of the service's
 * 250,000 rows (`MAX_DOTS`) is some 15 MB of JSON, a day measured some 0.3 MB; the index and the totals are a few kB. A body past it is cut
 * off unread and counts as a failed read (413), so a broken or hostile answer cannot fill the tab before it is checked.
 */
export const DOTS_BYTES_MAX = 24 * 1024 * 1024;
export const FILE_BYTES_MAX = 1024 * 1024;
/**
 * The dots the days held (today's included) may hold between them once each pair has come: some 34 MB of columns (26 bytes a dot), under
 * 48 MB with two days on their way. Half a year of everyone's measured 1.15 million (to 2026-11-18; a day 3,000 to 10,000); past that it bounds only a server
 * that sends far more (40 days of 250,000 would be some 254 MiB). The newest take it first: today's pair while the view reaches today (at
 * most `MAX_DOTS`, a fifth of it), then the days in view, newest first. A day in view is asked for while the newer ones leave room for it,
 * the days out of view let go first to make that room (the sealed ones used longest ago, then today's pair, read again when the view comes
 * back to today); a pair that comes past it lets go the same, then the oldest days in view (their size kept, so such a day is asked for again
 * only once there is room for it).
 */
export const DOTS_KEPT = 1_300_000;
/**
 * Sealed days' totals read alone, without their dots, for the Usual view (positions/detail.ts: the same block over the 28 days before the one read):
 * at most this many at once (beside the pairs, within the service's eight answers in flight), and this many kept, those used longest ago going first
 * (a day's totals are a few kB).
 */
export const TOTALS_AT_ONCE = 2;
export const TOTALS_KEPT = 120;

/** A read of a positions file with the pass: `sealed` for a past day's two files (they never change), else a live one (the index, today's). */
export type PositionsFetch = (url: string, pass: string, sealed: boolean) => Promise<LiqAnswer>;
/** What a read through the link counts as refused (`withLink`): the gate's refusal, and for the positions a 404 (see above). */
export const linkRefused = (answer: LiqAnswer): boolean => isRefusal(answer) || answer.status === 404;

/** A body read whole, or `TOO_LARGE` past `cap` decoded bytes (the rest cancelled unread). */
const TOO_LARGE = Symbol('too large');
async function bodyWithin(answer: Response, cap: number): Promise<string | typeof TOO_LARGE> {
  const reader = answer.body?.getReader();
  if (!reader) { const text = await answer.text(); return new TextEncoder().encode(text).byteLength > cap ? TOO_LARGE : text; }
  const decoder = new TextDecoder(), parts: string[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > cap) { reader.cancel().catch(() => {}); return TOO_LARGE; }
    parts.push(decoder.decode(value, { stream: true }));
  }
  parts.push(decoder.decode());
  return parts.join('');
}
/** A read of the levels service is given up after this long, as the Depth history's are. */
const READ_TIMEOUT_MS = 30_000;
/**
 * The page's read of a positions file, asking the browser's cache as `cache` says: as the Depth history's `webFetch` (the body taken whole
 * before it is parsed, a body lost on a file being no answer at all), except that a body past its size (`DOTS_BYTES_MAX` for a dots file,
 * else `FILE_BYTES_MAX`) is cut off unread and answered as a 413.
 */
export const positionsRead = (cache: RequestCache): LiqFetch => async (url, pass) => {
  const answer = await fetch(url, { cache, signal: AbortSignal.timeout(READ_TIMEOUT_MS), ...(pass ? { headers: { authorization: `Bearer ${pass}` } } : {}) });
  const wait = retryAfterSeconds(answer.headers.get('retry-after'), Date.now());
  let text: string | typeof TOO_LARGE | null;
  try { text = await bodyWithin(answer, /\/positions-(?:dots|live)/.test(url) ? DOTS_BYTES_MAX : FILE_BYTES_MAX); } catch (error) { if (answer.ok) throw error; text = null; }
  if (text === TOO_LARGE) return { status: 413, body: null };
  let body: unknown = null;
  if (text !== null) try { body = JSON.parse(text); } catch { /* a body that is not JSON (a 503's plain text) says nothing more than its status */ }
  return { status: answer.status, body, ...(wait !== undefined ? { retryAfter: wait } : {}) };
};

/** A request of a read whose pass is no longer the one in force: it is not sent. */
class Superseded extends Error { constructor() { super('superseded'); } }

/**
 * The page's reads of the positions files: through `link` (the tab's, shared with the Depth history) where it can be had, the old way with the
 * pass where not (`withLink`); a sealed day asking the browser's cache with `default`, a live file with `no-cache`. With `current` (the pass in
 * force now, or null), every request of a read (the link asked for, the file through it, a new link, the file with the pass) is sent only while
 * the read's pass is still the one in force, and the tab's shared link is dropped only then: positions alone are guarded so, the Depth history's
 * reads are as they were.
 */
export function linkedPositionsFetch(link: LinkSource = dataLink(), readWith: (cache: RequestCache) => LiqFetch = positionsRead, current?: () => string | null): PositionsFetch {
  const reads = { live: readWith('no-cache'), sealed: readWith('default') };
  return (url, pass, isSealed) => {
    const read = isSealed ? reads.sealed : reads.live;
    if (!current) return withLink(read, link, { refusal: linkRefused })(url, pass);
    const still = (): boolean => current() === pass;
    const guarded: LiqFetch = (u, p) => still() ? read(u, p) : Promise.reject(new Superseded());
    const guardedLink: LinkSource = { get: p => still() ? link.get(p) : Promise.resolve(null), drop: (base, quiet) => { if (still()) link.drop(base, quiet); } };
    return withLink(guarded, guardedLink, { refusal: linkRefused })(url, pass);
  };
}

/** Where the reading stands, for the pane's note: nothing asked yet, being read, read, not ready on the server, failed, or refused. */
export type PositionsLoad = 'idle' | 'loading' | 'ready' | 'not-ready' | 'failed' | 'refused';
/**
 * A day as held: its totals and dots once both came, or why not yet, and when it may be asked again. `over`: read, then let go for newer days
 * in view to keep within `DOTS_KEPT`, with its dots' count (`size`): asked for again only once there is room for that many.
 */
interface DayHeld { totals: PositionsDay | null; dots: PositionsDots | null; state: 'loading' | 'ready' | 'missing' | 'failed' | 'not-ready' | 'over'; retryAt: number; used: number; size?: number }
/** A sealed day's totals read alone (`wantTotals`), or why not yet, and when they may be asked again. */
interface TotalsHeld { totals: PositionsDay | null; state: 'loading' | 'ready' | 'missing' | 'failed' | 'not-ready'; retryAt: number; used: number }

export interface PositionsDeps {
  /** The reads (`linkedPositionsFetch()` over `link` with `readWith`, guarded by the pass in force, when not given). */
  fetch?: PositionsFetch;
  /** The link and the page's read the guarded reads go by (the tab's `dataLink()` and `positionsRead`; a test gives its own). */
  link?: LinkSource;
  readWith?: (cache: RequestCache) => LiqFetch;
  now?: () => number;
  /** The pass to read with: one of Plus's level, else null (and nothing is asked). */
  pass: (now: number) => string | null;
  urls: () => PositionsUrls | null;
  /** The gate refused this pass: drop it and renew it (`Plus.refused`). */
  refused?: (pass: string) => void;
  /** The most dots held (a test's; `DOTS_KEPT`). */
  kept?: number;
}

/** The kind of a failed answer, and the wait it asks for. */
function failure(answer: LiqAnswer | null, now: number): { kind: 'refused' | 'not-ready' | 'missing' | 'failed'; until: number } {
  if (!answer) return { kind: 'failed', until: now + FAILED_WAIT_MS };
  if (isRefusal(answer)) return { kind: 'refused', until: Infinity };
  if (answer.status === 503) return { kind: 'not-ready', until: now + Math.min(600, Math.max(5, answer.retryAfter ?? 60)) * 1_000 };
  if (answer.status === 404) return { kind: 'missing', until: now + MISSING_WAIT_MS };
  if (answer.status === 413) return { kind: 'failed', until: now + MISSING_WAIT_MS };
  return { kind: 'failed', until: now + FAILED_WAIT_MS };
}
/**
 * Of a pair's two answers, the one a failed read goes by: the gate's refusal from either first (the pass is no good, whatever the other said),
 * then a file past its size from either (it waits its ten minutes, whatever shorter wait the other asked for), else the first that failed.
 */
const decisive = (a: LiqAnswer | null, b: LiqAnswer | null): LiqAnswer | null =>
  (a && isRefusal(a) ? a : null) ?? (b && isRefusal(b) ? b : null) ?? [a, b].find(x => x?.status === 413) ?? [a, b].find(x => x?.status !== 200) ?? null;

export class PositionsSource {
  readonly #fetch: PositionsFetch;
  readonly #now: () => number;
  readonly #deps: PositionsDeps;
  readonly #kept: number;
  #index: PositionsIndex | null = null;
  #indexAt = -Infinity;
  #indexWait = -Infinity;
  #indexBusy = false;
  #today: { totals: PositionsDay; dots: PositionsDots } | null = null;
  #todayAt = -Infinity;
  #todayWait = -Infinity;
  #todayBusy = false;
  /** Whether the last view reached today's day: only then is today's pair kept whatever the budget. */
  #todayInView = false;
  readonly #days = new Map<string, DayHeld>();
  #busy = 0;
  /** The days the last view asked for: never let go to keep within the budget. */
  #inView = new Set<string>();
  /** Counted up by `reset`: a read begun before it takes nothing. */
  #generation = 0;
  /** The pass the gate refused: nothing is asked with it again (a new pass, renewed or logged in, starts over). */
  #refusedPass: string | null = null;
  /** The last failure of the index or today's files, for the note while nothing is held. */
  #problem: 'not-ready' | 'failed' | null = null;
  #version = 0;
  readonly #listeners = new Set<() => void>();
  readonly #totals = new Map<string, TotalsHeld>();
  #totalsBusy = 0;
  #totalsVersion = 0;
  /** Told when a read of totals alone ends (the pane draws again): not the listeners, which let go of the map's picture of the dots. */
  #totalsTold: (() => void) | null = null;

  constructor(deps: PositionsDeps) {
    this.#deps = deps; this.#now = deps.now ?? Date.now; this.#kept = deps.kept ?? DOTS_KEPT;
    this.#fetch = deps.fetch ?? linkedPositionsFetch(deps.link ?? dataLink(), deps.readWith ?? positionsRead, () => this.#inForce());
  }

  /** The pass the reads go by: the pass of Plus's level now, unless the gate refused it (the store may not have let it go yet). */
  #inForce(): string | null {
    const pass = this.#deps.pass(this.#now());
    return pass !== null && pass === this.#refusedPass ? null : pass;
  }

  /** Changes with every answer that changes what is held: what the map and the pane keep of their drawing is keyed by it. */
  get version(): number { return this.#version; }
  get index(): PositionsIndex | null { return this.#index; }
  /** Today's totals and dots, one snapshot's. */
  get today(): { totals: PositionsDay; dots: PositionsDots } | null { return this.#today; }
  listen(listener: () => void): () => void { this.#listeners.add(listener); return () => { this.#listeners.delete(listener); }; }

  /** The sealed days held whose totals and dots both came, oldest first. */
  days(): { totals: PositionsDay; dots: PositionsDots }[] {
    const out: { totals: PositionsDay; dots: PositionsDots }[] = [];
    for (const held of this.#days.values()) if (held.state === 'ready' && held.totals && held.dots) out.push({ totals: held.totals, dots: held.dots });
    return out.sort((a, b) => a.totals.dayStart - b.totals.dayStart);
  }
  /** Changes with every day's totals read alone that came: what is worked out from them is keyed by it (and by `version`, for a pair's). */
  get totalsVersion(): number { return this.#totalsVersion; }
  /** A sealed day's totals, from its pair or read alone, or null. */
  totalsOf(day: string): PositionsDay | null {
    const pair = this.#days.get(day);
    if (pair?.state === 'ready' && pair.totals) return pair.totals;
    const alone = this.#totals.get(day);
    return alone?.state === 'ready' ? alone.totals : null;
  }
  /**
   * Ask for the totals of `days` (sealed days of the index) not held, from a pair or alone, and say how many are held and how many are still on
   * their way; `told` is called when a read of totals alone ends. Called with every drawing that wants them, so it asks only what is due, with the
   * pairs' guards (the pass in force, a refused pass never again, a day's wait after a failure). A day with no file, or whose read failed and waits,
   * is neither held nor on its way.
   */
  wantTotals(days: readonly string[], told: () => void): { held: number; waiting: number } {
    const now = this.#now(), pass = this.#deps.pass(now), urls = this.#deps.urls(), index = this.#index;
    this.#totalsTold = told;
    let held = 0, waiting = 0;
    for (const day of days) {
      const alone = this.#totals.get(day);
      if (this.totalsOf(day)) { held++; if (alone) alone.used = now; continue; }
      if (this.#days.get(day)?.state === 'loading' || alone?.state === 'loading') { waiting++; continue; }
      if (alone && now < alone.retryAt) continue;
      if (pass === null || urls === null || pass === this.#refusedPass || !index?.days.includes(day)) continue;
      waiting++;
      if (this.#totalsBusy < TOTALS_AT_ONCE) void this.#readTotals(urls, pass, day, now);
    }
    return { held, waiting };
  }
  /** Whether a sealed day in the index has no files on the server (a 404): a gap the pane leaves. */
  missing(day: string): boolean { return this.#days.get(day)?.state === 'missing'; }
  /** The dots held, the sealed days' and today's (`DOTS_KEPT` bounds it once each pair has come). */
  heldDots(): number {
    let n = this.#today?.dots.n ?? 0;
    for (const held of this.#days.values()) n += held.dots?.n ?? 0;
    return n;
  }

  /** Where the reading stands. */
  load(now: number = this.#now()): PositionsLoad {
    const pass = this.#deps.pass(now);
    if (pass !== null && pass === this.#refusedPass) return 'refused';
    if (this.#today || this.days().length) return 'ready';
    if (this.#problem) return this.#problem;
    return this.#indexBusy || this.#todayBusy || this.#busy ? 'loading' : this.#index ? 'ready' : 'idle';
  }

  #changed(): void { this.#version++; for (const listener of this.#listeners) listener(); }

  /**
   * Ask for what the view [t0, t1) needs and is not held: called with every drawing of the pane or the map, so it asks only what is due. Without
   * a pass of Plus's level, or with the pass the gate refused, it asks nothing.
   */
  want(t0: number, t1: number): void {
    const now = this.#now(), pass = this.#deps.pass(now), urls = this.#deps.urls();
    if (pass === null || urls === null || pass === this.#refusedPass) return;
    if (!this.#indexBusy && now >= this.#indexWait && (this.#index === null || now - this.#indexAt >= TODAY_EVERY_MS)) void this.#readIndex(urls, pass);
    const index = this.#index;
    if (!index) return;
    // Today's pair, while the view reaches today's day, as one of the pairs read at once.
    const todayStart = index.today ? dayStartOf(index.today) : null, todayIn = todayStart !== null && t1 > todayStart && t0 < todayStart + DAY_MS;
    this.#todayInView = todayIn;
    if (todayIn && !this.#todayBusy && this.#inFlight() < AT_ONCE && now >= this.#todayWait && (this.#today === null || this.#today.totals.day !== index.today || now - this.#todayAt >= TODAY_EVERY_MS)) void this.#readToday(urls, pass);
    // The sealed days in view, newest first.
    const first = Math.floor(t0 / DAY_MS) * DAY_MS, held = new Set(index.days);
    const wanted: string[] = [];
    for (let d = Math.floor((t1 - 1) / DAY_MS) * DAY_MS; d >= first && wanted.length < DAYS_ASKED; d -= DAY_MS) {
      const name = new Date(d).toISOString().slice(0, 10);
      if (held.has(name)) wanted.push(name);
    }
    this.#inView = new Set(wanted);
    for (const day of wanted) { const h = this.#days.get(day); if (h) h.used = now; }
    this.#enforce();
    // The budget goes to the newest first: today's pair while the view reaches it, then the days in view, newest first. A day is asked for
    // only while the newer ones leave room for it (for its size once known, else for any), and that room is made, the days out of view (today's
    // pair among them) let go, before it is asked for.
    let room = this.#kept - (todayIn ? this.#today?.dots.n ?? 0 : 0);
    for (const day of wanted) {
      const h = this.#days.get(day);
      if (h?.state === 'ready') { room -= h.dots?.n ?? 0; continue; }
      if (h?.state === 'loading') continue;
      const need = h?.state === 'over' ? h.size ?? 1 : 1;
      if (room < need || this.#inFlight() >= AT_ONCE) break;
      if (h && h.state !== 'over' && now < h.retryAt) continue;
      this.#makeRoom(need);
      void this.#readDay(urls, pass, day, now);
    }
  }

  /**
   * Read again from the start (the coin or the service changed): what is held goes, and the reads on their way take nothing. They keep their
   * slots until they come back, so no more than `AT_ONCE` pairs are ever on their way or parsed, and a pass the gate refused stays refused
   * (a new pass starts over).
   */
  reset(): void {
    this.#generation++;
    this.#index = null; this.#indexAt = -Infinity; this.#indexWait = -Infinity; this.#today = null; this.#todayAt = -Infinity; this.#todayWait = -Infinity;
    this.#days.clear(); this.#problem = null; this.#totals.clear(); this.#totalsVersion++; this.#changed();
  }

  async #get(url: string, pass: string, sealed = false): Promise<LiqAnswer | null> {
    try { return await this.#fetch(url, pass, sealed); } catch { return null; }
  }
  /**
   * A file of a read begun with `pass` in generation `generation`: the gate's refusal is taken the moment it answers, before the other file of
   * its pair has come, so that file (and every other read) sends nothing more with that pass.
   */
  async #read(url: string, pass: string, generation: number, sealed = false): Promise<LiqAnswer | null> {
    const answer = await this.#get(url, pass, sealed);
    if (answer && isRefusal(answer) && this.#current(pass, generation)) this.#refuse(pass);
    return answer;
  }
  /** The pairs on their way: the sealed days' and today's. */
  #inFlight(): number { return this.#busy + (this.#todayBusy ? 1 : 0); }
  /** Whether a read begun with `pass` in generation `generation` still counts: the same pass in force (not refused meanwhile), no reset since. */
  #current(pass: string, generation: number): boolean { return generation === this.#generation && this.#inForce() === pass; }
  /** A refusal: the pass handed back once, and nothing more asked with it. */
  #refuse(pass: string): void {
    if (this.#refusedPass === pass) return;
    this.#refusedPass = pass;
    this.#deps.refused?.(pass);
    this.#changed();
  }

  async #readIndex(urls: PositionsUrls, pass: string): Promise<void> {
    const generation = this.#generation;
    this.#indexBusy = true;
    const answer = await this.#read(urls.index, pass, generation), now = this.#now();
    this.#indexBusy = false;
    if (generation !== this.#generation) return;
    if (!this.#current(pass, generation)) return;
    const index = answer?.status === 200 ? parseIndex(answer.body) : null;
    if (index) {
      this.#index = index; this.#indexAt = now; this.#problem = null;
      // A day the index no longer holds (retired by the archive) is let go.
      for (const day of [...this.#days.keys()]) if (!index.days.includes(day)) this.#days.delete(day);
      for (const day of [...this.#totals.keys()]) if (!index.days.includes(day)) this.#totals.delete(day);
      this.#changed();
      return;
    }
    const f = answer?.status === 200 ? { kind: 'failed' as const, until: now + FAILED_WAIT_MS } : failure(answer, now);
    if (f.kind === 'refused') { this.#refuse(pass); return; }
    this.#indexWait = f.until; this.#problem = f.kind === 'not-ready' ? 'not-ready' : 'failed';
    this.#changed();
  }

  async #readToday(urls: PositionsUrls, pass: string): Promise<void> {
    const generation = this.#generation;
    this.#todayBusy = true;
    const [a, b] = await Promise.all([this.#read(urls.today, pass, generation), this.#read(urls.todayDots, pass, generation)]), now = this.#now();
    this.#todayBusy = false;
    if (generation !== this.#generation) return;
    // A pass no longer in force takes nothing: gone, renewed, or refused (by either file the moment it answered, `#read`, or by another read).
    if (!this.#current(pass, generation)) return;
    const totals = a?.status === 200 ? parseDay(a.body) : null, dots = b?.status === 200 ? parseDots(b.body) : null;
    if (totals && dots && totals.day === dots.day && sameAnchor(totals.anchor, dots.anchor)) {
      this.#today = { totals, dots }; this.#todayAt = now; this.#todayWait = now + TODAY_FLOOR_MS; this.#problem = null;
      // Another day than the index names (the service rolled over between the two reads): the index is read again, not today's pair.
      if (totals.day !== this.#index?.today) this.#indexAt = -Infinity;
      this.#enforce();
      this.#changed();
      return;
    }
    // Two snapshots' files (a snapshot landed between the two reads): asked again after the floor, the pair held meanwhile stays.
    if (totals && dots) { this.#todayWait = now + TODAY_FLOOR_MS; return; }
    const bad = decisive(a, b), f = bad ? failure(bad, now) : { kind: 'failed' as const, until: now + FAILED_WAIT_MS };
    this.#todayWait = f.kind === 'missing' ? now + FAILED_WAIT_MS : f.until;
    if (!this.#today) { this.#problem = f.kind === 'not-ready' || f.kind === 'missing' ? 'not-ready' : 'failed'; this.#changed(); }
  }

  async #readDay(urls: PositionsUrls, pass: string, day: string, now: number): Promise<void> {
    const generation = this.#generation;
    const held: DayHeld = this.#days.get(day) ?? { totals: null, dots: null, state: 'loading', retryAt: 0, used: now };
    held.state = 'loading'; held.used = now;
    this.#days.set(day, held);
    this.#busy++;
    const [a, b] = await Promise.all([this.#read(urls.day(day), pass, generation, true), this.#read(urls.dots(day), pass, generation, true)]), at = this.#now();
    this.#busy--;
    if (generation !== this.#generation) return;
    // A day let go meanwhile (another coin, a reset, the index no longer holding it) takes nothing.
    if (this.#days.get(day) !== held) return;
    // Read with a pass no longer in force (gone, renewed, or refused: by either file the moment it answered, `#read`, or by another read):
    // nothing of it is kept, and the day is asked for again with the next pass.
    if (!this.#current(pass, generation)) { this.#days.delete(day); return; }
    const totals = a?.status === 200 ? parseDay(a.body) : null, dots = b?.status === 200 ? parseDots(b.body) : null;
    // A sealed day's pair of one snapshot: both its day, both the same anchor.
    if (totals && dots && totals.day === day && dots.day === day && sameAnchor(totals.anchor, dots.anchor)) {
      held.totals = totals; held.dots = dots; held.state = 'ready';
    } else {
      const bad = decisive(a, b), f = bad ? failure(bad, at) : { kind: 'failed' as const, until: at + FAILED_WAIT_MS };
      held.state = f.kind === 'missing' ? 'missing' : f.kind === 'not-ready' ? 'not-ready' : 'failed'; held.retryAt = f.until;
    }
    // Within the budget before anyone sees it: a pair past it lets go the days out of view, then the oldest in view.
    this.#enforce();
    this.#changed();
  }

  /** A sealed day's totals alone: kept within `TOTALS_KEPT`, and the pane told when the read ends, whatever it brought. */
  async #readTotals(urls: PositionsUrls, pass: string, day: string, now: number): Promise<void> {
    const generation = this.#generation, held: TotalsHeld = { totals: null, state: 'loading', retryAt: 0, used: now };
    this.#totals.set(day, held);
    this.#totalsBusy++;
    const answer = await this.#read(urls.day(day), pass, generation, true), at = this.#now();
    this.#totalsBusy--;
    if (generation !== this.#generation || this.#totals.get(day) !== held) return;
    if (!this.#current(pass, generation)) { this.#totals.delete(day); return; }
    const totals = answer?.status === 200 ? parseDay(answer.body) : null;
    if (totals && totals.day === day) { held.totals = totals; held.state = 'ready'; this.#totalsVersion++; }
    else {
      const f = answer?.status === 200 ? { kind: 'failed' as const, until: at + FAILED_WAIT_MS } : failure(answer, at);
      if (f.kind === 'refused') { this.#totals.delete(day); return; }
      held.state = f.kind; held.retryAt = f.until;
    }
    const old = [...this.#totals.entries()].filter(([, h]) => h.state !== 'loading').sort((a, b) => a[1].used - b[1].used);
    for (const [d] of old) { if (this.#totals.size <= TOTALS_KEPT) break; this.#totals.delete(d); }
    this.#totalsTold?.();
  }

  /** The days held out of the last view and not being read, those used longest ago first. */
  #outOfView(): [string, DayHeld][] {
    return [...this.#days.entries()].filter(([day, h]) => !this.#inView.has(day) && h.state !== 'loading').sort((a, b) => a[1].used - b[1].used);
  }

  /** Today's pair let go while the view does not reach today (it is read again when the view comes back): true when it went. */
  #dropTodayOutOfView(): boolean {
    if (!this.#today || this.#todayInView) return false;
    this.#today = null; this.#todayAt = -Infinity;
    return true;
  }

  /**
   * Room for `need` more dots before a day in view is asked for: the sealed days out of view holding dots go, those used longest ago first,
   * then today's pair if the view does not reach today.
   */
  #makeRoom(need: number): void {
    for (const [day, h] of this.#outOfView()) {
      if (this.heldDots() + need <= this.#kept) return;
      if (h.dots) this.#days.delete(day);
    }
    if (this.heldDots() + need > this.#kept && this.#dropTodayOutOfView()) this.#changed();
  }

  /**
   * Within `DAYS_KEPT` days and `DOTS_KEPT` dots, after every pair that comes and before every round of asking: past either, the sealed days
   * out of view go, those used longest ago first; past the budget still, today's pair if the view does not reach today, then the oldest days
   * in view (`over`, their size kept), so the newest keep theirs. Never a day being read, nor today's pair while the view reaches today (at
   * most `MAX_DOTS`, a quarter of the budget).
   */
  #enforce(): void {
    const old = this.#outOfView();
    for (const [day] of old) { if (this.#days.size <= DAYS_KEPT) break; this.#days.delete(day); }
    for (const [day, h] of old) { if (this.heldDots() <= this.#kept) return; if (h.dots) this.#days.delete(day); }
    if (this.heldDots() <= this.#kept) return;
    if (this.#dropTodayOutOfView() && this.heldDots() <= this.#kept) return;
    const ready = [...this.#days.values()].filter(h => h.state === 'ready' && h.totals !== null && h.dots !== null).sort((a, b) => a.totals!.dayStart - b.totals!.dayStart);
    for (const h of ready) {
      if (this.heldDots() <= this.#kept) return;
      h.size = h.dots!.n; h.totals = null; h.dots = null; h.state = 'over'; h.retryAt = 0;
    }
  }
}
