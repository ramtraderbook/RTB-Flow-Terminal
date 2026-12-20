/**
 * Reads the files of the positions followed until they close (lives.ts), beside the dots' (source.ts) and through the same link, with the same pass:
 * the days in view that the index lists (`PositionsIndex.lives`), the newest first, today's and what changed since the days' files were written every
 * five minutes. A day's file is written again at most once a day; one held is read again once the changes no longer go over it (`LifeSince.from`), and
 * the one read while its day was under way once the day's own is listed. What changed is put over the days in turns, so no frame waits for all of them.
 * A service without them lists none, and nothing is asked: the dots are then drawn as their own files tell them.
 *
 * Under a local stand-in (`livesPreview`: a page and a server of this computer alone) the files come from there, with no pass.
 */
import { resolveLoopbackUrl } from '../env-url.ts';
import { isRefusal, type LiqAnswer } from '../liq-history.ts';
import { loopbackPage } from '../plus/config.ts';
import { DAY_MS, dayText, parseIndex, type Life, type PositionsDots } from './format.ts';
import { anyOpen, lifeOf, livedDay, parseLives, parseSince, rowOf, type LifeDay, type LifeRows, type LifeSince, type LivedDay } from './lives.ts';
import { FAILED_WAIT_MS, MISSING_WAIT_MS, TODAY_EVERY_MS, TODAY_FLOOR_MS, linkedPositionsFetch, positionsRead, type PositionsFetch } from './source.ts';

/** The widest view whose positions are followed, in days: some 12,000 a day, 60 bytes each. A wider one draws the dots alone, all of one kind. */
export const LIVES_DAYS = 45;
const AT_ONCE = 2;

export interface LivesUrls { index: string; since: string; today: string; day(day: string): string; liveTail: string; liveDay(day: string): string; trader(who: string): string }
const urlsAt = (base: string): LivesUrls => ({
  index: `${base}/positions-index.json`, since: `${base}/positions-lives-since.json`, today: `${base}/positions-lives-today.json`, day: day => `${base}/positions-lives/${day}.json`,
  liveTail: `${base}/positions-live.json`, liveDay: day => `${base}/positions-live/${day}.json`,
  // `who`: a followed position (`YYYY-MM-DD/<id>`) or a wallet (`0x…`): the trader card's question (trader/answer.ts).
  trader: who => `${base}/positions-trader/${who}.json`,
});
/** The routes beside the levels file, or null where it is not at such an address. */
export function livesUrls(levelsUrl: string): LivesUrls | null {
  const m = /^(.*)\/v1\/([a-z0-9]+)\/liquidations\.json$/.exec(levelsUrl);
  return m ? urlsAt(`${m[1]}/v1/plus/${m[2]}`) : null;
}
/**
 * A server of this computer that stands in for these files alone (`?lives=http://127.0.0.1:8793`), on a page served from this computer and nowhere
 * else; null without one. Nothing but the file's name is sent there: no pass.
 */
export function livesPreview(search: string, hostname: string): LivesUrls | null {
  const base = loopbackPage(hostname) ? resolveLoopbackUrl(new URLSearchParams(search).get('lives'), { stripTrailingSlash: true }) : null;
  return base ? urlsAt(base) : null;
}

/** How these files are read: from the levels service with a pass of Plus's level, or from the stand-in with none. */
export interface LivesDeps {
  pass: (now: number) => string | null; urls: () => LivesUrls | null; preview?: LivesUrls | null;
  /** The days the service lists, and the day under way; null before the index is read, and where it follows no position (nothing of these files is asked for then). */
  listed: () => { lives: readonly string[]; today: string | null } | null;
  fetch?: PositionsFetch; now?: () => number; refused?: (pass: string) => void;
}
/** One way to read for both sources (the lives and the live orders): where from, with which pass, and what a refused pass may still ask (nothing). */
export class LivesReads {
  #refusedPass: string | null = null;
  readonly #fetch: PositionsFetch;
  readonly #direct = positionsRead('no-cache');
  readonly now: () => number;
  constructor(readonly deps: LivesDeps) { this.now = deps.now ?? Date.now; this.#fetch = deps.fetch ?? linkedPositionsFetch(undefined, undefined, () => this.pass()); }
  /** The pass to read with ('' for the stand-in), or null where nothing may be asked. */
  pass(): string | null { if (this.deps.preview) return ''; const pass = this.deps.pass(this.now()); return pass !== null && pass !== this.#refusedPass ? pass : null; }
  urls(): LivesUrls | null { return this.deps.preview ?? this.deps.urls(); }
  /** Whether there is anything to ask: a service that says it follows positions, or the stand-in. */
  get offered(): boolean { return !!this.deps.preview || this.deps.listed() !== null; }
  /** The answer, null where none came or the pass it was asked with is no longer in force. */
  async read(url: string, pass: string): Promise<LiqAnswer | null> {
    let answer: LiqAnswer | null = null;
    try { answer = await (this.deps.preview ? this.#direct(url, '') : this.#fetch(url, pass, false)); } catch { /* no answer: tried again */ }
    if (answer && isRefusal(answer) && !this.deps.preview && this.pass() === pass) { this.#refusedPass = pass; this.deps.refused?.(pass); }
    return this.pass() === pass ? answer : null;
  }
}

/** `sealed`: the file is the day's own, not the one of the day under way. */
/** `open`: a position of it was still open, so its file is written again. */
interface Held { file: LifeDay | null; sealed: boolean; open: boolean; busy: boolean; retryAt: number; readAt: number; used: number }

export class LivesSource {
  readonly #days = new Map<string, Held>();
  #since: LifeSince | null = null;
  #sinceBusy = false;
  #sinceAt = -Infinity;
  #listed: { lives: readonly string[]; today: string | null } | null = null;
  #indexBusy = false;
  #indexAt = -Infinity;
  #version = 0;
  #wide = false;
  /** The dots last drawn of each day: what a new file of changes is put over before it is shown. */
  readonly #asked = new Map<string, PositionsDots>();
  readonly #lived = new WeakMap<PositionsDots, { file: LifeDay; since: LifeSince | null; day: LivedDay }>();
  readonly #listeners = new Set<() => void>();
  constructor(readonly reads: LivesReads) {}

  get version(): number { return this.#version; }
  listen(listener: () => void): () => void { this.#listeners.add(listener); return () => { this.#listeners.delete(listener); }; }
  #changed(): void { this.#version++; for (const listener of this.#listeners) listener(); }
  /** The moment what is held is known to, and how long positions stay open, in tenths. */
  get held(): LifeSince['held'] { return this.#since?.held ?? null; }

  /** Whether a day's file is listed and has not been answered for yet: what it would tell is then not known, never said to be missing. */
  waits(day: string): boolean {
    const listed = this.reads.deps.preview ? this.#listed : this.reads.deps.listed(), held = this.#days.get(day);
    return !this.#wide && listed !== null && (listed.lives.includes(day) || listed.today === day) && (!held || (held.busy && !held.file));
  }
  /**
   * The position `id` of the UTC day `day` as this page holds it (what changed since first, then the day's own file, today's included), or null where
   * neither holds it: the trader card's rows are taken from here before the service's answer, which is as old as the day's file.
   */
  life(day: string, id: number): { life: Life; rows: LifeRows; i: number } | null {
    const held = this.#days.get(day), changed = held?.sealed !== false ? this.#since?.days.get(day) : undefined;
    for (const [rows, asOf] of [[changed, this.#since?.asOf ?? 0], [held?.file?.rows, held?.file?.asOf ?? 0]] as const) {
      if (!rows) continue;
      const i = rowOf(rows, id);
      if (i >= 0) return { life: lifeOf(rows, i, asOf), rows, i };
    }
    return null;
  }
  /** Whether the day's file is held (the trader card then reads none of its own). */
  holds(day: string): boolean { return !!this.#days.get(day)?.file; }
  /** `dots`' day as drawn and as counted, or null where its file is not held. */
  of(dots: PositionsDots): LivedDay | null {
    const held = this.#wide ? null : this.#days.get(dots.day), file = held?.file;
    if (!file) return null;
    this.#asked.set(dots.day, dots);
    // What changed since is told of the days before the one under way alone: that one's file says it all.
    const known = this.#lived.get(dots), since = held.sealed ? this.#since : null;
    if (known?.file === file && known.since === since) return known.day;
    const day = livedDay(dots, file, since);
    this.#lived.set(dots, { file, since, day });
    return day;
  }

  /** Ask for what the view [t0, t1) needs and is not held, with every drawing of the map: only what is due. */
  want(t0: number, t1: number): void {
    const now = this.reads.now(), pass = this.reads.pass(), urls = this.reads.urls(), wide = t1 - t0 > LIVES_DAYS * DAY_MS;
    // This drawing reads it at once; the panel beside the map is told after it, never in the middle of a drawing.
    if (wide !== this.#wide) { this.#wide = wide; this.#version++; queueMicrotask(() => { for (const listener of this.#listeners) listener(); }); }
    if (pass === null || !urls || wide || !this.reads.offered) return;
    const listed = this.#index(urls, pass, now);
    if (!listed || (!listed.lives.length && !listed.today)) return;
    const lives = new Set(listed.lives), wanted: string[] = [];
    for (let d = Math.floor((t1 - 1) / DAY_MS) * DAY_MS; d > t0 - DAY_MS; d -= DAY_MS) { const day = dayText(d); if (lives.has(day) || day === listed.today) wanted.push(day); }
    if (!wanted.length) return;
    if (!this.#sinceBusy && now >= this.#sinceAt + TODAY_EVERY_MS) void this.#readSince(urls, pass, now);
    for (const day of wanted) { const h = this.#days.get(day); if (h) h.used = now; }
    let busy = 0;
    for (const h of this.#days.values()) if (h.busy) busy++;
    for (const day of wanted) {
      if (busy >= AT_ONCE) break;
      const h = this.#days.get(day), today = day === listed.today && !lives.has(day);
      // Today's every five minutes, and sooner where its dots are of a later check; a past day's once, and again when what changed since is told from a later moment than its file's, while a position of it is open (the service writes no other again).
      const due = !h || (!h.busy && now >= h.retryAt && (!h.file || (today ? now - h.readAt >= ((this.#asked.get(day)?.anchor.asOf ?? 0) > h.file.asOf ? TODAY_FLOOR_MS : TODAY_EVERY_MS) : !h.sealed || (h.open && h.file.asOf < (this.#since?.from ?? 0)))));
      if (due) { busy++; void this.#readDay(today ? urls.today : urls.day(day), pass, day, now, !today); }
    }
  }

  /** The days listed: by the dots' own index, or under a stand-in by its, read every five minutes. */
  #index(urls: LivesUrls, pass: string, now: number): { lives: readonly string[]; today: string | null } | null {
    if (!this.reads.deps.preview) return this.reads.deps.listed();
    if (!this.#indexBusy && now >= this.#indexAt + TODAY_EVERY_MS) {
      this.#indexBusy = true; this.#indexAt = now;
      void this.reads.read(urls.index, pass).then(answer => {
        this.#indexBusy = false;
        const index = answer?.status === 200 ? parseIndex(answer.body) : null;
        if (index) { this.#listed = { lives: index.lives ?? [], today: index.today }; this.#changed(); }
      });
    }
    return this.#listed;
  }

  async #readSince(urls: LivesUrls, pass: string, now: number): Promise<void> {
    this.#sinceBusy = true; this.#sinceAt = now;
    const answer = await this.reads.read(urls.since, pass), since = answer?.status === 200 ? parseSince(answer.body) : null;
    if (since && since.asOf > (this.#since?.asOf ?? -Infinity)) await this.#over(since); // an older one is another edge's
    this.#sinceBusy = false;
    if (!since) { this.#sinceAt = now + (answer?.status === 404 ? MISSING_WAIT_MS : FAILED_WAIT_MS) - TODAY_EVERY_MS; return; }
  }
  /** What changed is put over the days drawn, a day a turn (some 6 ms each, 45 of them), and shown of them all at once. */
  async #over(since: LifeSince): Promise<void> {
    const made: [PositionsDots, { file: LifeDay; since: LifeSince; day: LivedDay }][] = [];
    for (const [day, dots] of [...this.#asked]) {
      const held = this.#days.get(day), file = held?.sealed ? held.file : null;
      if (!file) continue;
      made.push([dots, { file, since, day: livedDay(dots, file, since) }]);
      await new Promise(done => { setTimeout(done, 0); });
    }
    this.#since = since;
    for (const [dots, lived] of made) this.#lived.set(dots, lived);
    this.#changed();
  }

  async #readDay(url: string, pass: string, day: string, now: number, sealed: boolean): Promise<void> {
    const h: Held = this.#days.get(day) ?? { file: null, sealed: false, open: false, busy: true, retryAt: 0, readAt: now, used: now };
    h.busy = true; this.#days.set(day, h);
    const answer = await this.reads.read(url, pass), file = answer?.status === 200 ? parseLives(answer.body) : null, at = this.reads.now();
    h.busy = false;
    if (!file || file.day !== day) { h.retryAt = at + (answer?.status === 404 ? MISSING_WAIT_MS : FAILED_WAIT_MS); return; }
    h.readAt = at;
    // The same file again (or an older one, from another edge). Today's: the next check has not come, asked for at its next turn. A day's whose new one the edge has not got yet: later; what is held stays.
    if (h.file && (file.asOf < h.file.asOf || (file.asOf === h.file.asOf && sealed === h.sealed))) { if (sealed) h.retryAt = at + MISSING_WAIT_MS; return; }
    h.file = file; h.sealed = sealed; h.open = anyOpen(file);
    const old = [...this.#days.entries()].filter(([, x]) => !x.busy).sort((a, b) => a[1].used - b[1].used);
    for (const [name] of old) { if (this.#days.size <= LIVES_DAYS + 1) break; if (name !== day && this.#days.delete(name)) this.#asked.delete(name); }
    this.#changed();
  }
}
