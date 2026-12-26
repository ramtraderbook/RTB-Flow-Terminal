import { language } from '../i18n.ts';
import { plusStorageName } from '../plus/config.ts';
import { plus, type Plus } from '../plus/pass.ts';
import { AwayApi, type AwayKind, type AwayState, type Refusal, type Way } from './api.ts';
import { webBrowser, type AwayBrowser, type NoAddress } from './browser.ts';

/**
 * The messages that reach a member while the page is closed, as this tab knows and changes them: what the server keeps (api.ts), this browser as one of the
 * places they come to (browser.ts), the member's Telegram chat as another, and what is under way at each. The views (view.ts) show it and pass on the
 * person's presses. Switching one on sends an example there at once. tests/away.test.mts.
 */
export type Place = Way['place'];
export type Problem = NoAddress | 'unreachable' | 'busy' | 'unfit' | 'gone' | 'lost';
/** What has to happen next at a place: the browser asks the person (`ask`), its address is made (`make`, and `slow` when that takes long), a link is on its way (`link`), Start is waited for (`start`), or the link has run out (`late`). */
export interface Step { readonly kind: AwayKind; readonly at: 'ask' | 'make' | 'slow' | 'link' | 'start' | 'late'; readonly link: string; readonly until: number }
/** An example on its way: when it was asked for, and after how many milliseconds the message service had it and this browser got it. */
export interface Trip { readonly kind: AwayKind; readonly from: number; readonly sent: number | null; readonly here: number | null }
export interface Doing { readonly step: Step | null; readonly trip: Trip | null; readonly problem: { readonly kind: AwayKind; readonly why: Problem } | null; readonly connected: AwayKind | null }
const REST: Doing = { step: null, trip: null, problem: null, connected: null };

/** What this browser keeps: that there is such a thing for its member, and its own name, kinds and language on the server. `day`: when its address was last looked after. */
interface Kept { readonly there: boolean; readonly id: string | null; readonly kinds: readonly AwayKind[]; readonly lang: string; readonly day: number }
const NOTHING: Kept = { there: false, id: null, kinds: [], lang: '', day: 0 };
export const AWAY_KEY = 'lmf.away';
export function readKept(raw: string | null): Kept {
  try { const o = JSON.parse(raw ?? 'null') as Partial<Record<keyof Kept, unknown>> | null; return o ? { there: o.there === true, id: typeof o.id === 'string' ? o.id : null, kinds: Array.isArray(o.kinds) ? o.kinds.filter((k): k is AwayKind => k === 'argus' || k === 'compass') : [], lang: typeof o.lang === 'string' ? o.lang : '', day: typeof o.day === 'number' ? o.day : 0 } : NOTHING; } catch { return NOTHING; }
}

const DAY = 86_400_000;
/** How often Start is asked after while its link is good, how long an example waits for the person to leave the page, and after what wait the page says why it takes so long. */
export const ASK_MS = 3_000, LEAVE_MS = 10_000, SLOW_MS = 4_000;
/** The server is not asked again sooner than this by a panel that is written anew. */
const FRESH_MS = 2_000;
const withKind = (kinds: readonly AwayKind[], kind: AwayKind): AwayKind[] => [...new Set([...kinds, kind])], problemOf = (why: Refusal): Problem => why === 'none' ? 'unreachable' : why;

export interface AwayDeps {
  readonly api: AwayApi; readonly browser: AwayBrowser; readonly storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null;
  /** Whether this browser holds a membership at all, and whether it has a pass that is good now. */
  readonly member: () => boolean; readonly pass: () => string | null; readonly lang: () => string;
  readonly now: () => number; readonly later: (ms: number, then: () => void) => () => void; readonly hidden: () => boolean;
}

export class Away {
  state: AwayState | null = null;
  /** The last question had no answer. */
  silent = false;
  /** The example that goes out when the person leaves the page, or at `until`. */
  armed: { readonly kind: AwayKind; readonly until: number } | null = null;
  #kept: Kept; #doing: Record<Place, Doing> = { browser: REST, telegram: REST }; #turn: Record<Place, number> = { browser: 0, telegram: 0 };
  #asking: Promise<void> | null = null; #asked = -Infinity; #waits: (() => void) | null = null; #leaves: (() => void) | null = null;
  readonly #listeners = new Set<() => void>();

  constructor(private readonly deps: AwayDeps) {
    this.#kept = readKept(this.#stored());
    deps.browser.listen(told => { const { trip } = this.#doing.browser; if (told.lmf === 'rang' && told.tag === `test|${told.to}` && trip?.kind === told.to && trip.here === null) this.#put('browser', { trip: { ...trip, here: deps.now() - trip.from }, problem: null }); });
  }

  /** Another tab of this browser changed what is kept. */
  reread(): void { this.#kept = readKept(this.#stored()); this.#say(); void this.look(); }
  /** Told of every change; what it gives back ends that. */
  tell(listener: () => void): () => void { this.#listeners.add(listener); return () => { this.#listeners.delete(listener); }; }
  /** Whether there is such a thing for this member, as far as this browser knows. */
  get there(): boolean { return this.state ? this.state.may.length > 0 : this.#kept.there; }
  may(kind: AwayKind): boolean { return this.state?.may.includes(kind) ?? false; }
  /** The place as the server has it: this very browser, or the member's chat. */
  way(place: Place): Way | null { return this.state?.ways.find(way => way.place === place && (place === 'telegram' || way.id === this.#kept.id)) ?? null; }
  /** The member's other browsers. */
  get others(): readonly Way[] { return this.state?.ways.filter(way => way.place === 'browser' && way.id !== this.#kept.id) ?? []; }
  comes(place: Place, kind: AwayKind): boolean { return this.way(place)?.kinds.includes(kind) ?? false; }
  doing(place: Place): Doing { return this.#doing[place]; }
  /** Whether this kind comes to this browser while the page is closed, as far as is known without asking: an open page then leaves its own pop-up out. */
  here(kind: AwayKind): boolean { return this.state ? this.comes('browser', kind) : this.#kept.id !== null && this.#kept.kinds.includes(kind); }
  /** It came to this browser once, and the server has it no more. */
  get lost(): boolean { return this.state !== null && this.#kept.id === null && this.#kept.kinds.length > 0; }

  /** What the server has now. Views call it whenever they are written. */
  look(again = false): Promise<void> {
    if (this.#asking) return this.#asking; if (this.deps.pass() === null || !again && this.deps.now() - this.#asked < FRESH_MS) return Promise.resolve();
    this.#asked = this.deps.now();
    return this.#asking = this.deps.api.state().then(answer => {
      if (answer.ok) this.#take(answer.value); else if (answer.why === 'none') { this.state = null; this.silent = false; this.#keep({ there: false }); this.#say(); } else { this.silent = true; this.#say(); }
    }).finally(() => { this.#asking = null; });
  }

  /** A press on a place's switch. One that is on its way there already is ended by it; another kind joins what is under way. */
  async turn(place: Place, kind: AwayKind, on: boolean): Promise<void> {
    const { step } = this.#doing[place]; if (step?.kind === kind && step.at !== 'late') { this.stop(place); return; }
    if (!on) await this.#less(place, kind); else if (place === 'browser') await this.#browserOn(kind); else await this.#chatOn(kind);
  }
  /** What is under way there is left; an answer still to come is not waited for. */
  stop(place: Place): void { this.#turn[place]++; if (place === 'telegram') this.#wait(null); this.#put(place, REST); }
  /** One of the member's other browsers, let go from here. */
  async remove(id: string): Promise<void> { const answer = await this.deps.api.kinds(id, []); if (answer.ok) this.#take(answer.value); else await this.look(true); }

  /** An example to every place this kind comes to here, as soon as the person leaves the page or after `LEAVE_MS`: the way to see it with the page closed. */
  arm(kind: AwayKind): void { this.disarm(); this.armed = { kind, until: this.deps.now() + LEAVE_MS }; this.#leaves = this.deps.later(LEAVE_MS, () => { this.leave(false); }); for (const place of ['browser', 'telegram'] as const) this.#put(place, REST); }
  disarm(): void { this.#leaves?.(); this.#leaves = null; if (this.armed) { this.armed = null; this.#say(); } }
  /** The page is out of sight or closing (`leaving`), or the time is up. */
  leave(leaving = true): void { const { armed } = this; if (!armed) return; this.disarm(); for (const place of ['browser', 'telegram'] as const) if (this.comes(place, armed.kind)) void this.#example(place, armed.kind, leaving); }

  /**
   * As the page starts, and when the membership changes: this browser's address is looked after, once a day, so that a year of silence does not hide that it is
   * lost. An address the browser has dropped is made again; one the person took back in the browser's settings is deleted, and so is that of a browser whose membership is gone.
   */
  async tend(): Promise<void> {
    const { id, kinds, lang, day } = this.#kept, { deps } = this; if (id === null) return;
    if (!deps.member()) { this.#keep(NOTHING); this.state = null; this.#say(); await Promise.all([deps.api.off(id), deps.browser.forget()]); return; }
    const today = Math.floor(deps.now() / DAY), speaks = deps.lang(); if (day === today && lang === speaks || deps.pass() === null) return;
    await this.look(true); const key = this.state?.key; if (!key || this.#kept.id === null) return;
    if (!await deps.browser.addressed()) {
      if (!deps.browser.allowed()) { this.#keep({ id: null, kinds: [] }); await deps.api.off(id); await this.look(true); return; }
      const made = await deps.browser.address(key), answer = made.ok ? await deps.api.browser(made.address, kinds, speaks) : null; if (!answer?.ok) return;
      if (answer.value.id !== id) await deps.api.off(id); this.#keep({ id: answer.value.id, lang: speaks, day: today }); this.#take(answer.value); return;
    }
    if (lang !== speaks) { const answer = await deps.api.kinds(id, kinds, speaks); if (!answer.ok) return; this.#take(answer.value); }
    this.#keep({ lang: speaks, day: today });
  }

  // ---- this browser ----
  async #browserOn(kind: AwayKind): Promise<void> {
    const key = this.state?.key; if (!key) return; const { api, browser, now, later, lang } = this.deps, had = this.#under('browser'), mine = this.#begin('browser'), step = (at: Step['at']): void => { this.#put('browser', { ...REST, step: { kind, at, link: '', until: 0 } }); }, fail = (why: Problem): void => { this.#put('browser', { ...REST, problem: { kind, why } }); };
    // The question must follow the press at once, or the browser does not ask it.
    step('ask'); const said = browser.allowed() ? 'granted' as const : await browser.allow(); if (!mine()) return; if (said !== 'granted') { fail(said); return; }
    step('make'); const fast = later(SLOW_MS, () => { if (mine()) step('slow'); }), made = await browser.address(key); fast(); if (!mine()) return; if (!made.ok) { fail(made.why); return; }
    const kinds = withKind([...this.way('browser')?.kinds ?? [], ...had], kind), speaks = lang(), answer = await api.browser(made.address, kinds, speaks); if (!mine()) return; if (!answer.ok) { fail(problemOf(answer.why)); return; }
    this.#keep({ id: answer.value.id, kinds, lang: speaks, day: Math.floor(now() / DAY) }); this.#take(answer.value); await this.#example('browser', kind);
  }

  // ---- the chat ----
  async #chatOn(kind: AwayKind): Promise<void> {
    const { api, lang } = this.deps, had = this.#under('telegram'), way = this.way('telegram'), mine = this.#begin('telegram'), fail = (why: Refusal): void => { this.#put('telegram', { ...REST, problem: { kind, why: problemOf(why) } }); };
    if (way) { const answer = await api.kinds(way.id, withKind(way.kinds, kind), lang()); if (!mine()) return; if (!answer.ok) { fail(answer.why); if (answer.why === 'gone') await this.look(true); return; } this.#take(answer.value); await this.#example('telegram', kind); return; }
    this.#put('telegram', { ...REST, step: { kind, at: 'link', link: '', until: 0 } });
    const answer = await api.chat(withKind(had, kind), lang()); if (!mine()) return; if (!answer.ok) { fail(answer.why); return; }
    this.#put('telegram', { ...REST, step: { kind, at: 'start', ...answer.value } }); this.#wait(mine);
  }
  /** Asks after Start every few seconds, in a tab in sight, until the chat is there or the link has run out. */
  #wait(mine: (() => boolean) | null): void {
    this.#waits?.(); this.#waits = null; const { step } = this.#doing.telegram; if (!mine?.() || step?.at !== 'start') return;
    this.#waits = this.deps.later(ASK_MS, () => { void this.#started(mine); });
  }
  async #started(mine: () => boolean): Promise<void> {
    const { step } = this.#doing.telegram; if (!mine() || step?.at !== 'start') return;
    if (!this.deps.hidden()) await this.look(true); if (!mine()) return;
    if (this.way('telegram')) { this.#put('telegram', { ...REST, connected: step.kind }); return; }
    if (this.deps.now() >= step.until) { this.#put('telegram', { ...REST, step: { ...step, at: 'late' } }); return; }
    this.#wait(mine);
  }
  /** The tab is in sight again: whoever comes back from Telegram sees at once that it is on. */
  back(): void { const { step } = this.#doing.telegram; if (step?.at === 'start') { const turn = this.#turn.telegram; void this.#started(() => this.#turn.telegram === turn); } else void this.look(); }

  // ---- what both have ----
  async #less(place: Place, kind: AwayKind): Promise<void> {
    const way = this.way(place); if (!way) return; const mine = this.#begin(place), kinds = way.kinds.filter(k => k !== kind); this.#put(place, REST);
    const answer = await this.deps.api.kinds(way.id, kinds); if (!mine()) return;
    if (!answer.ok && answer.why !== 'gone') { this.#put(place, { ...REST, problem: { kind, why: problemOf(answer.why) } }); return; }
    if (place === 'browser') { this.#keep(kinds.length ? { kinds } : { id: null, kinds: [] }); if (!kinds.length) await this.deps.browser.forget(); }
    if (answer.ok) this.#take(answer.value); else await this.look(true);
  }
  async #example(place: Place, kind: AwayKind, leaving = false): Promise<void> {
    const way = this.way(place); if (!way) return; const { api, now } = this.deps, from = now(), mine = this.#begin(place); this.#put(place, { ...REST, trip: { kind, from, sent: null, here: null } });
    const answer = await api.test(way.id, kind, leaving), { trip } = this.#doing[place]; if (!mine() || !trip) return;
    if (answer.ok && answer.value === 'sent') { this.#put(place, { trip: { ...trip, sent: now() - from } }); return; }
    // It is here although the answer got lost, or comes after that has been said: that is what counts.
    if (trip.here !== null) return; this.#put(place, { problem: { kind, why: answer.ok ? answer.value === 'gone' ? 'gone' : 'lost' : problemOf(answer.why) } }); if (answer.ok && answer.value === 'gone') await this.look(true);
  }
  /** The kind that is under way at a place. */
  #under(place: Place): AwayKind[] { const { step } = this.#doing[place]; return step ? [step.kind] : []; }
  /** A new turn at a place: what it gives says whether that is still the last one. */
  #begin(place: Place): () => boolean { const turn = ++this.#turn[place]; return () => this.#turn[place] === turn; }

  #take(state: AwayState): void {
    this.state = state; this.silent = false; const { id } = this.#kept;
    // It answers again: that it could not be reached is over.
    for (const place of ['browser', 'telegram'] as const) if (this.#doing[place].problem?.why === 'unreachable') this.#put(place, { problem: null });
    if (state.may.length > 0 !== this.#kept.there) this.#keep({ there: state.may.length > 0 });
    // The server has this browser no more: its address was dead, or it was removed from another one.
    if (id !== null && !state.ways.some(way => way.id === id)) { this.#keep({ id: null }); void this.deps.browser.forget(); }
    this.#say();
  }
  #put(place: Place, next: Partial<Doing>): void { this.#doing[place] = { ...this.#doing[place], ...next }; this.#say(); }
  #say(): void { for (const listener of [...this.#listeners]) listener(); }
  #stored(): string | null { try { return this.deps.storage?.getItem(plusStorageName(AWAY_KEY)) ?? null; } catch { return null; } }
  #keep(next: Partial<Kept>): void {
    this.#kept = { ...this.#kept, ...next }; const { there, id, kinds } = this.#kept, name = plusStorageName(AWAY_KEY);
    try { if (there || id !== null || kinds.length) this.deps.storage?.setItem(name, JSON.stringify(this.#kept)); else this.deps.storage?.removeItem(name); } catch { /* known for this visit */ }
  }
}

/** How long a press waits for a membership's next pass. */
const PASS_MS = 8_000;
/** The pass to ask with. One that ran out in a laptop that slept, or that was refused, has a successor within a second or two: a press made in between waits for it. */
export function passSoon(member: Pick<Plus, 'pass' | 'state' | 'subscribe'>, later: AwayDeps['later']): string | null | Promise<string | null> {
  const held = member.pass(); if (held !== null || member.state !== 'checking') return held;
  return new Promise(done => {
    const end = (pass: string | null): void => { stop(); over(); done(pass); }, over = later(PASS_MS, () => { end(null); }), stop = member.subscribe(() => { const pass = member.pass(); if (pass !== null) end(pass); });
  });
}

let one: Away | null = null;
/** The tab's own. */
export function away(): Away {
  if (one) return one; const member = plus(), later: AwayDeps['later'] = (ms, then) => { const timer = setTimeout(then, ms); return () => { clearTimeout(timer); }; };
  one = new Away({
    api: new AwayApi(() => passSoon(member, later)), browser: webBrowser, storage: local(), member: () => member.known, pass: () => member.pass(), lang: language, now: Date.now, later, hidden: () => document.visibilityState === 'hidden',
  });
  const mine = one; member.subscribe(() => { void mine.tend(); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') mine.leave(); else mine.back(); }); window.addEventListener('pagehide', () => { mine.leave(); });
  return one;
}
function local(): Storage | null { try { return window.localStorage; } catch { return null; } }
