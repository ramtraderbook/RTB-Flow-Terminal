import { isRefusal, type LiqAnswer } from '../liq-history.ts';
import { plusApi } from '../plus/config.ts';
import { DataLink, isTrustedPlusTarget, wasUnauthenticated, webLinkRequest, type LinkRequest } from '../plus/link.ts';
import { linkedPositionsFetch, positionsRead, type PositionsFetch } from '../positions/source.ts';

/**
 * The files of the $100 plan that change while one looks at the page (Skiron's map, Argus's warnings): the levels service's, read through a secret
 * link of that plan's own, which the service hands to a pass of its level. Plus's link opens none of them. Without such a pass nothing is asked for and
 * nothing is held: what was read goes the moment the pass does. Pure but for the fetches; tests/inner-feed.test.mts.
 */
export interface FeedAccess {
  /** The pass, where its level opens these files. */
  pass(now: number): string | null;
  /** The gate refused this pass. */
  refused(pass: string): void;
  /** The levels file's address: the feeds lie beside it. */
  levelsUrl(): string;
  /** A folder beside the page that stands in where the service has none: on a page served from this computer, else null. */
  near(): string | null;
}

/** `…/v1/btc/liquidations.json` → `…/v1/plus/btc/<name>.json`. */
export function feedUrl(levelsUrl: string, name: string): string | null { const m = /^(.*)\/v1\/[a-z0-9]+\/liquidations\.json$/.exec(levelsUrl); return m ? `${m[1]}/v1/plus/btc/${name}.json` : null; }

const LINK = /^\/v1\/k\/[A-Za-z0-9_-]{43}\/$/;
/** The plan's link as `DataLink` asks for one: from the levels service itself, with the pass, and only where that pass may be sent; its path is made whole. */
export function feedLinkRequest(levelsUrl: () => string, ask: LinkRequest = webLinkRequest, trusted: (url: string, issuer: string, pass: string) => boolean = isTrustedPlusTarget): LinkRequest {
  return async (_api, pass) => {
    const url = feedUrl(levelsUrl(), 'live-link'); if (!url || !trusted(url, plusApi(), pass)) return { status: 403, body: null };
    const answer = await ask(url, pass), body = answer.body as { link?: unknown } | null, link = body?.link;
    return { ...answer, body: answer.status === 200 && typeof link === 'string' && LINK.test(link) ? { ...body, base: new URL(link, url).href } : null };
  };
}

let link: DataLink | undefined;
/** The plan's link, one for the page: the feeds here and Horizon, where it is this plan's, are read through it. */
export const planLink = (levelsUrl: () => string): DataLink => link ??= new DataLink(undefined, feedLinkRequest(levelsUrl));

/** What a read came to: the file, or why there is none and how long to leave it (ms). `locked`: the gate refused, or the pass went while it was read. */
export type FeedAnswer = { readonly state: 'ready'; readonly body: unknown } | { readonly state: 'locked' | 'absent' | 'failed'; readonly wait: number };
/** Asked again after this: a read that failed, and a file this service does not have. */
export const FAILED_MS = 30_000, ABSENT_MS = 15 * 60_000;

export class FeedReader {
  readonly #fetch: PositionsFetch; #refused: string | null = null;
  constructor(readonly access: FeedAccess, fetch?: PositionsFetch, private nearby: (url: string) => Promise<unknown> = beside, readonly now: () => number = Date.now) {
    this.#fetch = fetch ?? linkedPositionsFetch(planLink(() => access.levelsUrl()), positionsRead, () => this.pass());
  }
  /** The pass these files are read with now, or none: one the gate refused is not tried again. */
  pass(): string | null { const pass = this.access.pass(this.now()); return pass !== null && pass !== this.#refused ? pass : null; }

  /** Read `name` (`skiron`, `skiron-maps/2026-12-22`). `sealed`: it cannot change any more, so the browser's own copy is good. */
  async read(name: string, sealed = false): Promise<FeedAnswer> {
    const pass = this.pass(); if (pass === null) return { state: 'locked', wait: 0 };
    let answer: LiqAnswer | null = null; const url = feedUrl(this.access.levelsUrl(), name);
    try { answer = url ? await this.#fetch(url, pass, sealed) : null; } catch { /* no answer: asked again */ }
    if (this.pass() !== pass) return { state: 'locked', wait: 0 };
    if (answer?.status === 200 && answer.body !== null) return { state: 'ready', body: answer.body };
    // On a page served from this computer a file beside it stands in, whatever the service said.
    const near = this.access.near(); if (near !== null) { try { const body = await this.nearby(`${near}${name}.json`); return this.pass() === pass ? { state: 'ready', body } : { state: 'locked', wait: 0 }; } catch { /* there is none */ } }
    if (answer && isRefusal(answer) && !wasUnauthenticated(answer)) { this.#refused = pass; this.access.refused(pass); return { state: 'locked', wait: 0 }; }
    if (answer?.status === 404 || !url) return { state: 'absent', wait: ABSENT_MS };
    return { state: 'failed', wait: Math.max(FAILED_MS, Math.min(ABSENT_MS, (answer?.retryAfter ?? 0) * 1_000)) };
  }
}
const beside = async (url: string): Promise<unknown> => { const answer = await fetch(url, { cache: 'no-cache' }); if (!answer.ok) throw new Error(String(answer.status)); return answer.json(); };

/** `locked`: no pass opens it. `loading`: the first read is on its way. `ready`: there is one. `absent`: this service has none. `failed`: it could not be read. */
export type FeedState = 'locked' | 'loading' | 'ready' | 'absent' | 'failed';

/** One file read again and again while somebody wants it: `want` is called with every drawing and asks only what is due. What is held stands while a newer one fails to come; how old it is, it says itself. */
export class Feed<T> {
  #value: T | null = null; #state: FeedState = 'locked'; #busy = false; #next = 0; readonly #told = new Set<() => void>();
  constructor(private reader: FeedReader, private name: string, private check: (raw: unknown) => T | null, private every: number) {}
  get value(): T | null { return this.reader.pass() === null ? null : this.#value; }
  get state(): FeedState { return this.reader.pass() === null ? 'locked' : this.#state === 'locked' ? 'loading' : this.#state; }
  listen(told: () => void): () => void { this.#told.add(told); return () => { this.#told.delete(told); }; }
  want(): void {
    if (this.reader.pass() === null) { if (this.#value !== null || this.#state !== 'locked') { this.#value = null; this.#next = 0; this.#set('locked'); } return; }
    if (!this.#busy && this.reader.now() >= this.#next) void this.#read();
  }
  async #read(): Promise<void> {
    this.#busy = true; if (this.#value === null && this.#state !== 'loading') this.#set('loading');
    const got = await this.reader.read(this.name), value = got.state === 'ready' ? this.check(got.body) : null; this.#busy = false;
    if (got.state === 'locked') { this.#value = null; this.#set('locked'); return; }
    if (value !== null) this.#value = value; this.#next = this.reader.now() + (value !== null ? this.every : got.state === 'ready' ? FAILED_MS : got.wait); this.#set(this.#value !== null ? 'ready' : got.state === 'absent' ? 'absent' : 'failed');
  }
  #set(state: FeedState): void { this.#state = state; for (const told of this.#told) told(); }
}

/** Days are read this many at a time, the newest first, and this many are held. */
const AT_ONCE = 3, KEPT = 130; const DAY = 86_400_000, SETTLED = 3_600_000;
/** Files of one UTC day each (`<name>/<YYYY-MM-DD>`): a day long over is read once, the one under way again every `every` ms. */
export class FeedDays<T> {
  readonly #days = new Map<string, { value: T | null; state: FeedState; next: number; used: number }>(); #busy = 0; readonly #told = new Set<() => void>();
  constructor(private reader: FeedReader, private name: string, private check: (raw: unknown, day: string) => T | null, private every: number) {}
  listen(told: () => void): () => void { this.#told.add(told); return () => { this.#told.delete(told); }; }
  get(day: string): T | null { return this.reader.pass() === null ? null : this.#days.get(day)?.value ?? null; }
  state(day: string): FeedState { return this.reader.pass() === null ? 'locked' : this.#days.get(day)?.state ?? 'loading'; }
  want(days: readonly string[]): void {
    const now = this.reader.now(); if (this.reader.pass() === null) { if (this.#days.size) { this.#days.clear(); this.#tell(); } return; }
    for (const day of [...days].sort().reverse()) {
      const held = this.#days.get(day); if (held) held.used = now; if (this.#busy >= AT_ONCE || (held && now < held.next)) continue;
      const entry = held ?? { value: null, state: 'loading' as FeedState, next: 0, used: now }; entry.next = Infinity; this.#days.set(day, entry); this.#busy++; void this.#read(day, entry);
    }
    if (this.#days.size > KEPT) for (const [day] of [...this.#days].filter(([day, d]) => d.next !== Infinity && !days.includes(day)).sort((a, b) => a[1].used - b[1].used).slice(0, this.#days.size - KEPT)) this.#days.delete(day);
  }
  async #read(day: string, entry: { value: T | null; state: FeedState; next: number }): Promise<void> {
    const over = this.reader.now() >= Date.parse(`${day}T00:00:00Z`) + DAY + SETTLED, got = await this.reader.read(`${this.name}/${day}`, over), value = got.state === 'ready' ? this.check(got.body, day) : null; this.#busy--;
    if (got.state === 'locked') { this.#days.clear(); this.#tell(); return; }
    // A day long over is asked for once more an hour later only where it had no file.
    if (value !== null) entry.value = value; entry.state = entry.value !== null ? 'ready' : got.state === 'absent' ? 'absent' : 'failed'; entry.next = value === null ? this.reader.now() + (got.state === 'ready' ? FAILED_MS : got.wait) : over ? Number.MAX_VALUE : this.reader.now() + this.every; this.#tell();
  }
  #tell(): void { for (const told of this.#told) told(); }
}
