import type { Plus } from '../plus/pass.ts';

/**
 * A membership for the person's own AI (Connect AI on a local copy; server/v2/member.mts): while **Let my AI use my membership** is on in this
 * browser, the page hands the recorder it came from the pass that lasts a day, and the next one as it renews. The key that renews it stays in
 * the browser. The choice is this browser's alone (a backup leaves it out), off at first; switched off, or logged out, the recorder is told
 * to forget the pass.
 */
export const AI_MEMBER_KEY = 'lmf.ai.member';
/** Where the recorder takes it (`MEMBER_PATH`), relative as the page's other questions are. */
export const AI_MEMBER_URL = 'api/v2/ai-membership';
/**
 * How often the page looks: a recorder started again has forgotten the pass; and how soon where it did not answer (one that is starting reads its
 * recordings first). One that answers 404 has no such route (the door for AI apps is older than the membership): it is not asked again, since the
 * browser writes a red line in its console for every 404 (archive/heal-member.ts), until a newer one answers the page (`newer`).
 */
const LOOK_MS = 180_000, AGAIN_MS = 20_000;

export interface AiMemberState { connected: boolean; level: number; until: number | null }
const NONE: AiMemberState = { connected: false, level: 0, until: null };

/** The recorder's answer, or null for anything else (a recorder from before this). */
export function readMemberState(body: unknown): AiMemberState | null {
  const o = typeof body === 'object' && body !== null ? body as { connected?: unknown; level?: unknown; until?: unknown } : null;
  if (!o || typeof o.connected !== 'boolean') return null;
  return { connected: o.connected, level: typeof o.level === 'number' ? o.level : 0, until: typeof o.until === 'number' ? o.until : null };
}

export interface AiMemberOptions { fetch?: (url: string, init: RequestInit) => Promise<Response>; storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null }

export class AiMember {
  state: AiMemberState = NONE;
  /** The recorder did not answer the last time. */
  failed = false;
  /** The recorder is from before this (it answered 404). */
  older = false;
  /** How often a newer recorder has spoken (`newer`): a 404 to a request sent before that is another's. */
  #newer = 0;
  #timer = 0;
  /** The pass last handed over. */
  #sent = '';
  /** The recorder has yet to be told to forget it. */
  #owed = false;
  #work: Promise<void> = Promise.resolve();
  readonly #listeners = new Set<() => void>();
  readonly #fetch: (url: string, init: RequestInit) => Promise<Response>;
  readonly #storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null;
  /** Where the browser keeps nothing, the choice lasts as long as the tab. */
  #kept = false;

  constructor(private readonly plus: Pick<Plus, 'pass' | 'passEnds' | 'state'>, options: AiMemberOptions = {}) {
    this.#fetch = options.fetch ?? ((url, init) => fetch(url, init));
    let own: Storage | null = null;
    try { own = typeof localStorage === 'undefined' ? null : localStorage; } catch { /* none here */ }
    this.#storage = options.storage === undefined ? own : options.storage;
  }

  get allowed(): boolean { try { return this.#storage ? this.#storage.getItem(AI_MEMBER_KEY) === '1' : this.#kept; } catch { return this.#kept; } }
  onChange(listener: () => void): () => void { this.#listeners.add(listener); return () => { this.#listeners.delete(listener); }; }

  set(on: boolean): Promise<void> {
    this.#kept = on;
    try { if (on) this.#storage?.setItem(AI_MEMBER_KEY, '1'); else this.#storage?.removeItem(AI_MEMBER_KEY); } catch { /* this tab's */ }
    return this.sync(!on);
  }

  /** Once the page came from a recorder that takes a membership: look now, whenever the membership changes, and now and then. */
  start(changed: Pick<Plus, 'subscribe'>): void {
    changed.subscribe(() => { void this.sync(); });
    window.addEventListener('storage', event => { if (event.key === AI_MEMBER_KEY || event.key === null) void this.sync(); });
    this.#look();
  }
  /** Looks now, and again in a while. */
  #look(): void {
    window.clearTimeout(this.#timer);
    void this.sync().then(() => { this.#timer = window.setTimeout(() => this.#look(), this.failed && (this.allowed || this.#owed) ? AGAIN_MS : LOOK_MS); });
  }

  /** A recorder that takes a membership answers the page now: asked at once where the one before it had no such route. */
  newer(): void { this.#newer++; if (this.older) { this.older = false; this.#look(); } }

  /** Bring the recorder to what this browser says; one at a time. `forget`: the person just took it back. */
  sync(forget = false): Promise<void> {
    this.#work = this.#work.then(() => this.#sync(forget)).catch(() => { this.failed = true; }).then(() => { for (const listener of [...this.#listeners]) listener(); });
    return this.#work;
  }
  async #sync(forget: boolean): Promise<void> {
    if (this.older) return;
    const pass = this.allowed ? this.plus.pass() : null, ends = this.plus.passEnds;
    if (pass === null || ends === null) {
      // Taken back here, or logged out; a pass being renewed is neither.
      const out = this.plus.state === 'none' || this.plus.state === 'ended';
      if (forget || (this.#sent !== '' && (out || !this.allowed))) { this.#sent = ''; this.#owed = true; }
      if (!this.allowed) this.state = NONE;
      if (this.#owed) { await this.#ask('DELETE'); this.#owed = this.failed; }
      return;
    }
    this.#owed = false;
    if (pass === this.#sent) { await this.#ask('GET'); if (this.state.connected || this.failed || this.older) return; }
    this.#sent = pass;
    await this.#ask('POST', { pass, until: ends });
    // Switched off while the answer was on its way.
    if (!this.allowed && !this.older) { this.#sent = ''; this.#owed = true; await this.#ask('DELETE'); this.#owed = this.failed; }
  }
  async #ask(method: 'GET' | 'POST' | 'DELETE', body?: unknown): Promise<void> {
    const then = this.#newer;
    const answer = await this.#fetch(AI_MEMBER_URL, { method, cache: 'no-store', signal: AbortSignal.timeout(45_000), ...(body === undefined ? {} : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }) });
    // A recorder without the route holds no pass: nothing to hand over or to take back there.
    if (answer.status === 404 && then === this.#newer) { this.older = true; this.#sent = ''; this.#owed = false; this.failed = false; this.state = NONE; return; }
    const state = answer.ok ? readMemberState(await answer.json()) : null;
    this.failed = state === null;
    this.state = state ?? NONE;
  }
}
