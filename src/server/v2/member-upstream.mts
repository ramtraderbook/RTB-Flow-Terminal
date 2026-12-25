/**
 * A member's reads of this site's servers, for the recorder's tools for AI apps (member-tools.mts, member-downloads.mts; they run in
 * member-worker.mts, off the recorder's thread). The pass a person's page handed over (member.mts) is kept in memory alone and sent to three
 * addresses, all written here: the Plus server and the history recorder give a secret link for it, under which every file is read without
 * a pass (so the edge keeps one copy for every member), and the levels service takes it where no link can be had. Nothing is redirected,
 * and neither the pass nor a link is ever part of an error, an answer or a log. What a pass opens is decided by those servers, never here.
 */
export const PLUS_LINK_URL = 'https://plus.liquiditymapper.com/v1/link';
export const LEVELS_BASE = 'https://levels.liquiditymapper.com/v1/';
export const HISTORY_BASE = 'https://history.liquiditymapper.com/v1/';

/** Said to the AI app as it stands. `status` names what happened for the app to act on. */
export class MemberError extends Error { constructor(readonly status: MemberStatus, message: string) { super(message); } }
export type MemberStatus = 'bad_request' | 'plus_required' | 'inner_circle_required' | 'membership_refused' | 'unreachable' | 'not_found' | 'stopped' | 'disk_full' | 'failed';

const LEVELS_LINK = /^https:\/\/levels\.liquiditymapper\.com\/v1\/k\/[A-Za-z0-9_-]{43}\/$/, DATA_LINK = /^\/v1\/d\/[A-Za-z0-9_-]{43}\/$/;
const MINUTE = 60_000, HOUR = 60 * MINUTE;
/** A link is used for at most this long, whatever its server said (it changes every 12 hours, and an old one is good a while longer). */
const LINK_MS = 11 * HOUR;
/** After the levels' link could not be had, the pass is sent instead for this long before one is asked for again. */
const NO_LINK_MS = 10 * MINUTE;
const READ_MS = 30_000, LIST_MS = 15_000;
/** A file larger than this is not one of ours. */
const FILE_BYTES = 256 << 20, JSON_BYTES = 64 << 20;

export type Fetch = (url: string, init?: RequestInit) => Promise<Response>;
/** The chart's older history: from when, up to when, the stretch one file of each set holds, and the link its files are under. */
export interface ChartInfo { first: number; through: number; spans: Readonly<Record<string, number>>; link: string }

const isTime = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v > 0;

export class Upstream {
  #pass: string | null = null;
  #levelsLink: { base: string; until: number } | null = null;
  #noLinkUntil = 0;
  #chart: { info: Promise<ChartInfo>; at: number } | null = null;
  /** Read JSON that will not change, by path; the oldest used goes first. */
  #held = new Map<string, { body: unknown; until: number }>();
  constructor(private readonly fetch: Fetch = (url, init) => globalThis.fetch(url, init), readonly now: () => number = Date.now) {}

  get member(): boolean { return this.#pass !== null; }
  /** Another pass (the same membership renewed, or another's): what was got with one that is gone is let go. */
  setPass(pass: string | null): void {
    if (pass !== this.#pass) { this.#levelsLink = null; this.#chart = null; this.#held.clear(); }
    this.#noLinkUntil = 0;
    this.#pass = pass;
  }

  /** The answer, or null for a 404 or 403 (`status` says which). Never rejects with anything but a `MemberError`. */
  async #get(url: string, pass: string | null, timeout: number, cap: number, stop?: AbortSignal): Promise<{ status: number; body: ArrayBuffer | null }> {
    const signals = [AbortSignal.timeout(timeout), ...(stop ? [stop] : [])];
    try {
      const answer = await this.fetch(url, { redirect: 'error', cache: 'no-store', signal: AbortSignal.any(signals), ...(pass ? { headers: { authorization: `Bearer ${pass}` } } : {}) });
      if (answer.status === 403 || answer.status === 404) { await answer.body?.cancel(); return { status: answer.status, body: null }; }
      if (!answer.ok) { await answer.body?.cancel(); throw new MemberError('unreachable', `the data server answered ${answer.status}; try again in a minute`); }
      if (Number(answer.headers.get('content-length')) > cap) { await answer.body?.cancel(); throw new MemberError('unreachable', 'the data server sent more than expected'); }
      const body = await answer.arrayBuffer();
      if (body.byteLength > cap) throw new MemberError('unreachable', 'the data server sent more than expected');
      return { status: 200, body };
    } catch (error) {
      // What fetch throws can name the address, and the address can be the secret: it is never passed on.
      if (error instanceof MemberError) throw error;
      if (stop?.aborted) throw new MemberError('stopped', 'stopped');
      throw new MemberError('unreachable', 'the data server did not answer; try again in a minute');
    }
  }
  static #json(body: ArrayBuffer): unknown {
    try { return JSON.parse(new TextDecoder().decode(body)) as unknown; } catch { throw new MemberError('unreachable', 'the data server sent something that is not its data'); }
  }
  #need(): string {
    if (this.#pass === null) throw new MemberError('plus_required', 'no membership is connected to this recorder');
    return this.#pass;
  }

  // ---- The levels service: the levels' history, the positions ---------------------------------------------------------------------------

  async #linkFor(pass: string): Promise<string | null> {
    const now = this.now();
    if (this.#levelsLink && now < this.#levelsLink.until) return this.#levelsLink.base;
    if (now < this.#noLinkUntil) return null;
    try {
      const { body } = await this.#get(PLUS_LINK_URL, pass, 10_000, 64 << 10);
      const o = body ? Upstream.#json(body) as { base?: unknown; until?: unknown; now?: unknown } | null : null;
      if (this.#pass !== pass) return null;
      if (o && typeof o.base === 'string' && LEVELS_LINK.test(o.base) && isTime(o.until) && isTime(o.now) && o.until > o.now) {
        this.#levelsLink = { base: o.base, until: now + Math.min(LINK_MS, Math.max(MINUTE, o.until - o.now - 2 * MINUTE)) };
        return o.base;
      }
    } catch { /* no link: the pass is sent instead */ }
    this.#noLinkUntil = now + NO_LINK_MS;
    return null;
  }

  /**
   * A JSON file of the levels service (`plus/btc/…`, `btc/liquidation-history/…`), or null where it has none. `keepMs`: how long the answer
   * may be used again (a day that is over does not change).
   */
  async levels(path: string, keepMs: number): Promise<unknown> {
    const held = this.#held.get(path), now = this.now();
    if (held && now < held.until) { this.#held.delete(path); this.#held.set(path, held); return held.body; }
    const pass = this.#need(), link = await this.#linkFor(pass);
    let answer: { status: number; body: ArrayBuffer | null } | null = null;
    if (link) {
      answer = await this.#get(link + path, null, READ_MS, JSON_BYTES).catch(() => null);
      // Under a link a file that is not there and a link that ran out can look alike: the pass asks once more.
      if (!answer?.body) { if (answer?.status === 403) this.#levelsLink = null; answer = null; }
    }
    if (!answer) answer = await this.#get(LEVELS_BASE + path, this.#need(), READ_MS, JSON_BYTES);
    if (answer.status === 403) throw new MemberError('membership_refused', 'the data server did not accept the membership; the Plus button on the local page says how it stands');
    const body = answer.body ? Upstream.#json(answer.body) : null;
    if (this.#pass === pass) {
      this.#held.set(path, { body, until: this.now() + (body === null ? MINUTE : keepMs) });
      for (const old of this.#held.keys()) { if (this.#held.size <= 96) break; this.#held.delete(old); }
    }
    return body;
  }

  // ---- The history recorder: the chart's older history, the files to download ---------------------------------------------------------------

  async #list(path: string, refused: () => MemberError, stop?: AbortSignal): Promise<Record<string, unknown> | null> {
    const { status, body } = await this.#get(`${HISTORY_BASE}data/${path}`, this.#need(), LIST_MS, 8 << 20, stop);
    if (status === 403) throw refused();
    const o = body ? Upstream.#json(body) : null;
    if (o === null) return null;
    const link = (o as { link?: unknown }).link;
    if (typeof o !== 'object' || typeof link !== 'string' || !DATA_LINK.test(link)) throw new MemberError('unreachable', 'the data server sent something that is not its data');
    return { ...o, link: new URL(link, HISTORY_BASE).href };
  }

  chart(): Promise<ChartInfo> {
    const now = this.now();
    if (this.#chart && now - this.#chart.at < 10 * MINUTE) return this.#chart.info;
    const info = this.#list('btc/latest.json', () => new MemberError('membership_refused', 'the data server did not accept the membership; the Plus button on the local page says how it stands')).then(o => {
      const { first, through, sets, link } = (o ?? {}) as { first?: unknown; through?: unknown; sets?: unknown; link?: unknown };
      if (!isTime(first) || !isTime(through) || !sets || typeof sets !== 'object' || !Object.values(sets).every(isTime)) throw new MemberError('unreachable', 'the data server sent something that is not its data');
      return { first, through, spans: sets as Record<string, number>, link: link as string };
    });
    const entry = { info, at: now };
    this.#chart = entry;
    info.catch(() => { if (this.#chart === entry) this.#chart = null; });
    return info;
  }
  /** A file of the chart's older history, or null where there is none. */
  async chartFile(set: string, start: number): Promise<ArrayBuffer | null> {
    for (let again = false; ; again = true) {
      const info = await this.chart(), { status, body } = await this.#get(`${info.link}btc/${set}/${start}.bin`, null, READ_MS, FILE_BYTES);
      if (status !== 403) return body;
      this.#chart = null;
      if (again) throw new MemberError('unreachable', 'the data server did not hand out the file; try again in a minute');
    }
  }

  /** The hours there are files of for a coin, oldest first, and the link they are under (the $100 tier's); null for a coin that is not recorded. */
  async hours(coin: string, stop?: AbortSignal): Promise<{ hours: number[]; link: string } | null> {
    const o = await this.#list(`${coin.toLowerCase()}/hours.json`, () => new MemberError('inner_circle_required', 'downloads are part of Pro, and the membership connected to this recorder does not include them'), stop);
    if (!o) return null;
    const hours = Array.isArray(o.hours) ? o.hours.filter(isTime).sort((a, b) => a - b) : [];
    return { hours, link: o.link as string };
  }
  /** A file under a link: its bytes, null where there is none (404), 'refused' where the link is no longer good. */
  async linked(url: string, stop: AbortSignal): Promise<ArrayBuffer | null | 'refused'> {
    const { status, body } = await this.#get(url, null, 2 * READ_MS, FILE_BYTES, stop);
    return status === 403 ? 'refused' : body;
  }
}
