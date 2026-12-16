import { PLUS_ENT } from '../plus/config.ts';
import { entOf, type Plus } from '../plus/pass.ts';

/**
 * Local-server SQLite self-healing controller (`server/v2/healer.mts`): while enabled on a verified loopback local copy
 * (`127.0.0.1` / `localhost` / `[::1]`), hands the local recorder the browser's Plus day pass via `POST /api/v2/heal-membership`
 * and renews it as it rotates.
 *
 * Security & consent invariants:
 * - Strictly refuses to transmit credentials outside loopback (`isLoopbackOrigin`) and rejects HTTP redirects (`redirect: 'error'`).
 * - Completely independent of `AiMember` (`lmf.ai.member` / `/api/v2/ai-membership`) with its own `localStorage` key (`lmf.heal`,
 *   excluded from backups in `backup.ts`), default ON for Plus members running on loopback.
 * - Switching off or logging out immediately aborts any in-flight GET/POST and sends `DELETE /api/v2/heal-membership` promptly.
 * - Never exposes or stores the renewal key on the server.
 *
 * Asked only of a server that has the route (`server`): the browser writes a red line in its console for every 404 whatever the code does,
 * and a page newer than the recorder behind it asked every 20 s for ever (Karl, 2026-12-15). The live socket's hello says so before anything
 * is asked, and again on every reconnect, so a recorder updated under an open page is found without a clock.
 */
export const HEAL_KEY = 'lmf.heal';
export const HEAL_URL = 'api/v2/heal-membership';
const LOOK_IDLE_MS = 180_000, LOOK_ACTIVE_MS = 5_000, AGAIN_MS = 20_000, REFUSED_RETRY_MS = 10 * 60_000;

/** Whether the page origin is strictly a loopback address (never LAN IP or remote proxy). */
export function isLoopbackOrigin(loc?: Pick<Location, 'hostname'> | null): boolean {
  const host = (loc === undefined ? (typeof location === 'undefined' ? '' : location.hostname) : loc?.hostname ?? '').toLowerCase();
  return host === '127.0.0.1' || host === 'localhost' || host === '::1' || host === '[::1]';
}

export type HealMemberStatus = 'idle' | 'verifying' | 'running' | 'done' | 'refused' | 'error';

export interface HealMemberState {
  connected: boolean;
  state: HealMemberStatus;
  hours: number;
  minutes: number;
  lastRun: number | null;
  lastFrom: number | null;
  lastTo: number | null;
  error: string | null;
}

const NONE: HealMemberState = {
  connected: false,
  state: 'idle',
  hours: 0,
  minutes: 0,
  lastRun: null,
  lastFrom: null,
  lastTo: null,
  error: null,
};

const VALID_STATES: ReadonlySet<string> = new Set(['idle', 'verifying', 'running', 'done', 'refused', 'error']);

/** Parses the recorder's `/api/v2/heal-membership` answer, or null for an older recorder or invalid body. */
export function readHealState(body: unknown): HealMemberState | null {
  const o = typeof body === 'object' && body !== null ? body as Partial<Record<keyof HealMemberState, unknown>> : null;
  if (!o || typeof o.connected !== 'boolean' || typeof o.state !== 'string' || !VALID_STATES.has(o.state)) return null;
  return {
    connected: o.connected,
    state: o.state as HealMemberStatus,
    hours: typeof o.hours === 'number' && Number.isFinite(o.hours) ? o.hours : 0,
    minutes: typeof o.minutes === 'number' && Number.isFinite(o.minutes) ? o.minutes : 0,
    lastRun: typeof o.lastRun === 'number' && Number.isFinite(o.lastRun) ? o.lastRun : null,
    lastFrom: typeof o.lastFrom === 'number' && Number.isFinite(o.lastFrom) ? o.lastFrom : null,
    lastTo: typeof o.lastTo === 'number' && Number.isFinite(o.lastTo) ? o.lastTo : null,
    error: typeof o.error === 'string' ? o.error : null,
  };
}

export interface HealMemberOptions {
  fetch?: (url: string, init: RequestInit) => Promise<Response>;
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null;
  loopback?: () => boolean;
  now?: () => number;
}

export class HealMember {
  state: HealMemberState = NONE;
  failed = false;
  #sent = '';
  #refusedAt = 0;
  #owed = false;
  /** Whether the server behind the page has the route, as its hello says (`server`); null until it has spoken. It holds while the socket is down. */
  #has: boolean | null = null;
  /** How often it has spoken: a 404 to a request sent before its last word is another server's. */
  #words = 0;
  #started = false;
  #looks = 0;
  #timer = 0;
  #work: Promise<void> = Promise.resolve();
  #inflight: AbortController | null = null;
  readonly #listeners = new Set<() => void>();
  readonly #fetch: (url: string, init: RequestInit) => Promise<Response>;
  readonly #storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null;
  readonly #isLoopback: () => boolean;
  readonly #now: () => number;
  /** Default ON for Plus members on a verified loopback local copy when no explicit preference is stored. */
  #kept = true;

  constructor(private readonly plus: Pick<Plus, 'pass' | 'passEnds' | 'state'>, options: HealMemberOptions = {}) {
    this.#fetch = options.fetch ?? ((url, init) => fetch(url, init));
    let own: Storage | null = null;
    try { own = typeof localStorage === 'undefined' ? null : localStorage; } catch { /* none here */ }
    this.#storage = options.storage === undefined ? own : options.storage;
    this.#isLoopback = options.loopback ?? (() => isLoopbackOrigin());
    this.#now = options.now ?? Date.now;
  }

  get allowed(): boolean {
    try { return this.#storage ? this.#storage.getItem(HEAL_KEY) !== '0' : this.#kept; } catch { return this.#kept; }
  }

  /** The server behind the page is from before self-healing: it is not asked until another one answers the live socket. */
  get older(): boolean { return this.#has === false; }

  /** What the server said of itself as the live socket opened: another server than before, or the first word of this page load, is looked at now. */
  server(heals: boolean): void {
    this.#words++;
    if (heals === this.#has) return;
    this.#has = heals;
    if (this.#started) this.#look();
  }

  onChange(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => { this.#listeners.delete(listener); };
  }

  set(on: boolean): Promise<void> {
    this.#kept = on;
    try { this.#storage?.setItem(HEAL_KEY, on ? '1' : '0'); } catch { /* this tab's */ }
    if (!on) this.#inflight?.abort();
    return this.sync(!on);
  }

  start(changed: Pick<Plus, 'subscribe'>): void {
    if (!this.#isLoopback()) return;
    const gone = (): boolean => this.plus.state === 'none' || this.plus.state === 'ended';
    let out = gone();
    changed.subscribe(() => {
      const left = !out && gone();
      out = gone();
      if (out || !this.allowed) this.#inflight?.abort();
      void this.sync(left);
    });
    window.addEventListener('storage', event => {
      if (event.key === HEAL_KEY || event.key === null) {
        if (!this.allowed) this.#inflight?.abort();
        void this.sync(!this.allowed);
      }
    });
    this.#started = true;
    this.#look();
  }

  /** Looks now, and again in a while; at a server without the route a look asks nothing. */
  #look(): void {
    const look = ++this.#looks;
    window.clearTimeout(this.#timer);
    void this.sync().then(() => {
      if (look !== this.#looks) return;
      const active = this.allowed && !this.failed && (this.state.state === 'verifying' || this.state.state === 'running');
      const wait = active ? LOOK_ACTIVE_MS : this.failed && (this.allowed || this.#owed) ? AGAIN_MS : LOOK_IDLE_MS;
      this.#timer = window.setTimeout(() => this.#look(), wait);
    });
  }

  sync(forget = false): Promise<void> {
    if (forget || !this.allowed || this.plus.state === 'none' || this.plus.state === 'ended') {
      this.#inflight?.abort();
    }
    this.#work = this.#work.then(() => this.#sync(forget)).catch(() => { this.failed = true; }).then(() => {
      for (const listener of [...this.#listeners]) listener();
    });
    return this.#work;
  }

  async #sync(forget: boolean): Promise<void> {
    // Hard security invariant: NEVER transmit a bearer pass outside a verified loopback origin.
    if (!this.#isLoopback()) {
      this.#sent = '';
      this.#owed = false;
      this.failed = false;
      this.state = NONE;
      return;
    }
    // A server from before the route holds no pass: nothing to hand over, and nothing to take back.
    if (this.older) { this.#forgetServer(); return; }
    const rawPass = this.allowed ? this.plus.pass() : null;
    const pass = rawPass !== null && entOf(rawPass) >= PLUS_ENT ? rawPass : null;
    const ends = this.plus.passEnds;
    // One that has not spoken yet is waited for (a moment, as the page opens); what a person takes back is never held up by it.
    if (this.#has === null && (!forget || pass !== null)) return;
    if (pass === null || ends === null) {
      const out = this.plus.state === 'none' || this.plus.state === 'ended' || (rawPass !== null && entOf(rawPass) < PLUS_ENT);
      if (forget || out || (this.#sent !== '' && !this.allowed)) { this.#sent = ''; this.#refusedAt = 0; this.#owed = true; }
      if (!this.allowed) this.state = NONE;
      if (this.#owed) { await this.#ask('DELETE'); this.#owed = this.failed; }
      return;
    }
    this.#owed = false;
    if (pass === this.#sent) {
      await this.#ask('GET');
      if (this.state.connected || this.failed || this.older) return;
      if (this.state.state === 'refused') {
        if (!this.#refusedAt) this.#refusedAt = this.#now();
        if (this.#now() - this.#refusedAt < REFUSED_RETRY_MS) return;
      }
    }
    this.#sent = pass;
    this.#refusedAt = 0;
    await this.#ask('POST', { pass, until: ends });
    if (this.older) return;
    if (this.state.state === 'refused') this.#refusedAt = this.#now();
    if (!this.allowed) { this.#sent = ''; this.#refusedAt = 0; this.#owed = true; await this.#ask('DELETE'); this.#owed = this.failed; }
  }

  /** The server has no such route: nothing is held there, owed to it or failed. */
  #forgetServer(): void { this.#sent = ''; this.#refusedAt = 0; this.#owed = false; this.failed = false; this.state = NONE; }

  async #ask(method: 'GET' | 'POST' | 'DELETE', body?: unknown): Promise<void> {
    const ctrl = method === 'DELETE' ? null : new AbortController();
    if (ctrl) this.#inflight = ctrl;
    const words = this.#words;
    const signals = [AbortSignal.timeout(method === 'DELETE' ? 10_000 : 45_000), ...(ctrl ? [ctrl.signal] : [])];
    try {
      const answer = await this.#fetch(HEAL_URL, {
        method,
        redirect: 'error',
        cache: 'no-store',
        signal: AbortSignal.any(signals),
        ...(body === undefined ? {} : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
      });
      // No such route, whatever was said before (a recorder started again from an older build, before its socket is back): not a failure to try again.
      if (answer.status === 404 && words === this.#words) { this.#has = false; this.#forgetServer(); return; }
      const state = answer.ok ? readHealState(await answer.json()) : null;
      this.failed = state === null;
      this.state = state ?? NONE;
    } finally {
      if (ctrl && this.#inflight === ctrl) this.#inflight = null;
    }
  }
}

/**
 * What the page does with its server's word of itself, said as the live socket opens (`LiveHandlers.onServer`). One that heals takes the
 * membership for AI apps too, whose route is older: where the recorder before it had none, that one is asked for again.
 */
export function serverSays(heal: Pick<HealMember, 'server'> | null, ai: { newer(): void }): (server: { heals: boolean }) => void {
  return ({ heals }) => { if (heals) ai.newer(); heal?.server(heals); };
}
