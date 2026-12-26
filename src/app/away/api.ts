import { plusApi } from '../plus/config.ts';
import { withTimeout } from '../plus/request-timeout.ts';

/**
 * What reaches a member while the page is closed, as the Plus server keeps it (`<PLUS_API>/bell`, that Worker's README, "The bell"): two kinds of messages,
 * each to this browser, to other browsers of the member and to the member's own chat with the page's Telegram bot. Here: its questions and answers, checked.
 * A server without it, or a member it is not for, answers 404: the page then shows nothing of it. tests/away-api.test.mts.
 */
export type AwayKind = 'argus' | 'compass';
export const AWAY_KINDS: readonly AwayKind[] = ['argus', 'compass'];
/** One place messages come to. `since`: the UTC day it was made; `rang`: when it last got one. */
export interface Way { readonly id: string; readonly place: 'browser' | 'telegram'; readonly lang: string; readonly kinds: readonly AwayKind[]; readonly since: number; readonly rang: number | null }
/** Where this browser takes messages, as the server wants it: of what a `PushSubscription` says of itself (`toJSON`), the three things a message needs. */
export interface PushAddress { readonly endpoint: string; readonly p256dh: string; readonly auth: string }
export function addressOf({ endpoint, keys }: PushSubscriptionJSON): PushAddress | null { return endpoint && keys?.p256dh && keys.auth ? { endpoint, p256dh: keys.p256dh, auth: keys.auth } : null; }
export interface AwayState {
  /** The kinds this member's plan has. */
  readonly may: readonly AwayKind[]; readonly ways: readonly Way[];
  /** The server's public key, which a browser's own address is made for; the name of the bot, or null while there is none. */
  readonly key: string; readonly bot: string | null;
  /** When the server last looked for each kind; its clock less this one's. */
  readonly looked: Readonly<Partial<Record<AwayKind, number | null>>>; readonly skew: number;
}
/** Why there was no answer to go by: `none`: there is no such thing for this member; `gone`: the place it was about is not there any more; `busy`: asked too often; `unfit`: this browser's message service is none the server sends to. */
export type Refusal = 'none' | 'gone' | 'busy' | 'unfit' | 'unreachable';
export type Answer<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly why: Refusal };
export type Told = 'sent' | 'gone' | 'later' | 'lost' | 'refused';

/** A question to the server: the answer's status and body, null without one. */
export type Ask = (path: string, pass: string | null, body: unknown, keepalive: boolean) => Promise<{ readonly status: number; readonly body: unknown } | null>;
/** `EXAMPLE_MS`: a browser's service may know a new address only after some seconds, and for so long the server tries. */
const TIMEOUT_MS = 12_000, EXAMPLE_MS = 30_000;
export const webAsk: Ask = async (path, pass, body, keepalive) => {
  try {
    return await withTimeout(async signal => {
      const headers = { ...(pass ? { authorization: `Bearer ${pass}` } : {}), ...(body === undefined ? {} : { 'content-type': 'application/json' }) };
      const answer = await fetch(`${plusApi()}/bell${path}`, { method: body === undefined ? 'GET' : 'POST', headers, cache: 'no-store', signal, keepalive, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      return { status: answer.status, body: await answer.json().catch(() => null) as unknown };
    }, undefined, path === '/test' ? EXAMPLE_MS : TIMEOUT_MS);
  } catch { return null; }
};

const record = (v: unknown): Record<string, unknown> | null => typeof v === 'object' && v !== null && !Array.isArray(v) ? v as Record<string, unknown> : null;
const kindsIn = (v: unknown): AwayKind[] => Array.isArray(v) ? AWAY_KINDS.filter(kind => v.includes(kind)) : [];
const time = (v: unknown): number | null => typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null;
function wayOf(v: unknown): Way | null {
  const o = record(v), place = o?.kind === 'push' ? 'browser' as const : o?.kind === 'telegram' ? 'telegram' as const : null, since = time(o?.since);
  return o && place && typeof o.id === 'string' && since !== null ? { id: o.id, place, lang: typeof o.lang === 'string' ? o.lang : '', kinds: kindsIn(o.rings), since, rang: time(o.rang) } : null;
}
/** The server's answer as the page uses it, or null when it is none. */
export function readAway(v: unknown, now: number): AwayState | null {
  const o = record(v), looked = record(o?.looked), at = time(o?.now); if (!o || !looked || at === null || !Array.isArray(o.ways) || typeof o.push !== 'string') return null;
  const may = kindsIn(o.rings), bot = typeof o.telegram === 'string' && /^\w{5,32}$/.test(o.telegram) ? o.telegram : null;
  return { may, ways: o.ways.map(wayOf).filter(way => way !== null), key: o.push, bot, looked: Object.fromEntries(may.map(kind => [kind, time(looked[kind])])), skew: at - now };
}

export class AwayApi {
  constructor(private pass: () => string | null | Promise<string | null>, private ask: Ask = webAsk, private now: () => number = Date.now) {}

  state(): Promise<Answer<AwayState>> { return this.#state('', undefined); }
  /** This browser's address; with it `id`, the name it has there from now on. */
  async browser(address: PushAddress, kinds: readonly AwayKind[], lang: string): Promise<Answer<AwayState & { readonly id: string }>> {
    const { said, why } = await this.#say('/push', { address, rings: kinds, lang }), state = readAway(said, this.now()), id = record(said)?.id;
    return state && typeof id === 'string' ? { ok: true, value: { ...state, id } } : { ok: false, why };
  }
  /** The link that ties a chat to this member: good once, until `until` by this browser's clock. */
  async chat(kinds: readonly AwayKind[], lang: string): Promise<Answer<{ readonly link: string; readonly until: number }>> {
    const asked = this.now(), { said, why } = await this.#say('/telegram', { rings: kinds, lang }), o = record(said), until = time(o?.until), now = time(o?.now);
    if (!o || typeof o.link !== 'string' || !/^https:\/\/t\.me\/\w{5,32}\?start=[\w-]{1,64}$/.test(o.link) || until === null || now === null) return { ok: false, why };
    return { ok: true, value: { link: o.link, until: asked + until - now } };
  }
  /** What comes to one of the member's places from now on; nothing: it is deleted there. */
  kinds(id: string, kinds: readonly AwayKind[], lang?: string): Promise<Answer<AwayState>> { return this.#state('/rings', { id, rings: kinds, ...(lang ? { lang } : {}) }); }
  /** An example, now. `leaving`: the page is going, and the question has to outlive it. */
  async test(id: string, kind: AwayKind, leaving = false): Promise<Answer<Told>> {
    const { said, why } = await this.#say('/test', { id, ring: kind }, leaving), told = record(said)?.test;
    return told === 'sent' || told === 'gone' || told === 'later' || told === 'lost' || told === 'refused' ? { ok: true, value: told } : { ok: false, why };
  }
  /** A place deleted by its name alone: the membership may have ended or left this browser. */
  async off(id: string): Promise<boolean> { const answer = await this.ask('/off', null, { id }, true); return answer?.status === 200; }

  async #state(path: string, body: unknown): Promise<Answer<AwayState>> { const { said, why } = await this.#say(path, body), value = readAway(said, this.now()); return value ? { ok: true, value } : { ok: false, why }; }
  async #say(path: string, body: unknown, leaving = false): Promise<{ said: unknown; why: Refusal }> {
    // A pass at hand is used at once: a page that is being left has no later.
    const held = this.pass(), pass = held instanceof Promise ? await held : held; if (pass === null) return { said: null, why: 'none' };
    const answer = await this.ask(path, pass, body, leaving); if (answer?.status === 200) return { said: answer.body, why: 'unreachable' };
    const error = record(answer?.body)?.error; return { said: null, why: error === 'no_such_way' ? 'gone' : answer?.status === 404 || answer?.status === 403 ? 'none' : answer?.status === 429 ? 'busy' : answer?.status === 400 && path === '/push' ? 'unfit' : 'unreachable' };
  }
}
