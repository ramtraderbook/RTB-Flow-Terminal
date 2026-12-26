// A server and a browser made up for the tests of the messages that come while the page is closed (src/app/away/): what a member has there, and how each answers.
import assert from 'node:assert/strict';
import { AwayApi, type Ask, type AwayKind } from '../src/app/away/api.ts';
import { Away, AWAY_KEY, readKept } from '../src/app/away/away.ts';
import type { AwayBrowser, NoAddress, Told } from '../src/app/away/browser.ts';

export const START = Date.UTC(2026, 4, 6, 9), DAY = 86_400_000, LINK = 'https://t.me/SomeTestBot?start=abc';
/** What waits on the timers and the answers of these tests. */
export const settle = async (): Promise<void> => { for (let i = 0; i < 80; i++) await Promise.resolve(); };

export class Clock {
  now = START; #due: { at: number; then: () => void }[] = [];
  later = (ms: number, then: () => void): (() => void) => { const one = { at: this.now + ms, then }; this.#due.push(one); return () => { this.#due = this.#due.filter(d => d !== one); }; };
  get waiting(): number { return this.#due.length; }
  async go(ms: number): Promise<void> { const end = this.now + ms; for (;;) { const next = this.#due.filter(d => d.at <= end).sort((a, b) => a.at - b.at)[0]; if (!next) break; this.now = next.at; this.#due = this.#due.filter(d => d !== next); next.then(); await settle(); } this.now = end; }
}
export interface Place { id: string; kind: 'push' | 'telegram'; rings: AwayKind[]; lang: string; since: number; rang: number | null }
export class Server {
  may: AwayKind[] = ['argus', 'compass']; places: Place[] = []; asked: { path: string; body: Record<string, unknown> | undefined; pass: string | null; leaving: boolean }[] = []; there = true; up = true; example = 'sent'; until = 600_000; /** How long ago it last looked for a warning. */ looked = 5_000; #n = 0;
  /** An answer is held back until this is called. */
  hold: Promise<void> | null = null;
  constructor(private clock: Clock) {}
  of(path: string): typeof this.asked { return this.asked.filter(a => a.path === path); }
  chat(rings: AwayKind[] = ['argus']): Place { const place: Place = { id: `t${++this.#n}`, kind: 'telegram', rings, lang: 'en', since: START - START % DAY, rang: null }; this.places.push(place); return place; }
  ask: Ask = async (path, pass, raw, leaving) => {
    const body = raw as Record<string, unknown> | undefined; this.asked.push({ path, body, pass, leaving }); await this.hold; if (!this.up) return null; const one = this.places.find(p => p.id === body?.id), state = { now: this.clock.now, rings: this.may, push: 'KEY', telegram: 'SomeTestBot', looked: { argus: this.clock.now - this.looked }, ways: this.places.map(p => ({ ...p, rings: [...p.rings] })) };
    if (path === '/off') { this.places = this.places.filter(p => p !== one); return { status: 200, body: { ok: true } }; }
    if (pass === null || !this.there) return { status: 404, body: { error: 'not_found' } };
    if (path === '') return { status: 200, body: state };
    if (path === '/telegram') return { status: 200, body: { link: LINK, until: this.clock.now + this.until, now: this.clock.now } };
    if (path === '/push') { const { endpoint } = body!.address as { endpoint: string }, id = `b-${endpoint}`; let place = this.places.find(p => p.id === id); if (!place) this.places.push(place = { id, kind: 'push', rings: [], lang: '', since: START - START % DAY, rang: null }); Object.assign(place, { rings: body!.rings, lang: body!.lang }); return { status: 200, body: { ...state, ways: this.places.map(p => ({ ...p, rings: [...p.rings] })), id } }; }
    if (!one) return { status: 404, body: { error: 'no_such_way' } };
    if (path === '/test') { if (this.example === 'gone') this.places = this.places.filter(p => p !== one); return { status: 200, body: { test: this.example } }; }
    one.rings = body!.rings as AwayKind[]; if (body!.lang) one.lang = body!.lang as string; if (!one.rings.length) this.places = this.places.filter(p => p !== one); return { status: 200, body: { ...state, ways: this.places.map(p => ({ ...p, rings: [...p.rings] })) } };
  };
}
export class Browser implements AwayBrowser {
  given: 'default' | 'granted' | 'denied' = 'default'; says: 'granted' | 'denied' | 'dismissed' = 'granted'; endpoint: string | null = null; fails: NoAddress | null = null; forgot = 0; made = 0; heard: ((told: Told) => void) | null = null;
  /** The address is held back until this is called. */
  hold: Promise<void> | null = null;
  can(): 'yes' { return 'yes'; } allowed(): boolean { return this.given === 'granted'; }
  async allow(): Promise<'granted' | 'denied' | 'dismissed'> { if (this.says !== 'dismissed') this.given = this.says; return this.says; }
  async address(key: string): ReturnType<AwayBrowser['address']> { assert.equal(key, 'KEY'); await this.hold; if (this.fails) return { ok: false, why: this.fails }; this.endpoint ??= `e${++this.made}`; return { ok: true, address: { endpoint: this.endpoint, p256dh: 'P', auth: 'A' } }; }
  async addressed(): Promise<boolean> { return this.allowed() && this.endpoint !== null; }
  async forget(): Promise<void> { this.forgot++; this.endpoint = null; }
  listen(then: (told: Told) => void): () => void { this.heard = then; return () => {}; }
}
export class Shelf { kept = new Map<string, string>(); getItem(k: string): string | null { return this.kept.get(k) ?? null; } setItem(k: string, v: string): void { this.kept.set(k, v); } removeItem(k: string): void { this.kept.delete(k); } }
export interface World { clock: Clock; server: Server; browser: Browser; shelf: Shelf; member: boolean; pass: string | null; lang: string; hidden: boolean }
export function world(more: Partial<World> = {}): World & { tab(): Away } {
  const clock = more.clock ?? new Clock(), w = { clock, server: new Server(clock), browser: new Browser(), shelf: new Shelf(), member: true, pass: 'PASS', lang: 'en', hidden: false, ...more } as World;
  return Object.assign(w, { tab: () => new Away({ api: new AwayApi(() => w.pass, w.server.ask, () => clock.now), browser: w.browser, storage: w.shelf, member: () => w.member, pass: () => w.pass, lang: () => w.lang, now: () => clock.now, later: clock.later, hidden: () => w.hidden }) });
}
export const kept = (w: World): ReturnType<typeof readKept> => readKept(w.shelf.getItem(AWAY_KEY));
