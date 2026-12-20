import { PRINTS_PER_ANSWER, type PrintsOnly } from '../../shared/prints.ts';
import { printKey, type Print, type PrintsOf } from '../prints.ts';
import type { RowSummed } from '../size-history/chart-link.ts';

/**
 * The market orders of the flow column's row under the pointer (Karl, 2026-12-15: "if I hover over the 5 million orders, I would see exactly where
 * they happened"), read from the recording. Pure but for what it is given (tests/app-cvd-rows.test.mts).
 *
 * - One answer carries the largest few thousand of what it was asked for (`PRINTS_PER_ANSWER`). Asked for the row's own alone
 *   (`DataSource.printsOf`), that is all of most rows; a server from before that question answers everyone's largest, of which a row of middling
 *   sizes can have none. An answer cut at its largest is asked for again in three parts, one after another, where that can bring some (`PART_REACH`),
 *   and each of those again: some thirteen questions for three days of $500K-1M, `ASKS` at most. What is held of a row is then every order of its own from one
 *   size up (`floor`), so what is said of it is true. Where far more are to be expected some are read from everywhere instead (cvd/row-slices.ts).
 * - What the page holds already is not asked for: the map's own book, which holds everyone's largest about the view while Trades is on
 *   (`host.from`), and answers about everyone's orders, which are what the next row would be given too.
 * - Nothing is asked for a row the pointer only passes (`ASK_MS`); a question still out when the pointer leaves is let go, and one that cannot be is
 *   kept for the next time and lights nothing.
 * - What was read stands while the pointer is on the row, with what the stream has brought since (`LIVE_MS`), and for five minutes after it was asked;
 *   where the recording may hold others now (a connection lost and back), it is read again, and what is lit stays until it is.
 */

/** What a row asks for: its own orders, of [`from`, `to`), from `min` dollars up to, not including, `max`. `to` is Infinity where the newest count. */
export interface RowAsk extends PrintsOnly {
  /** The coin, the sizes and the markets: what makes it another row. */
  key: string;
  from: number; to: number; min: number;
}
/** What is known of it. */
export interface RowOrders {
  /** The row's own, the largest first: another array whenever any of them changes. */
  orders: readonly Print[];
  /** The size from which every one of its own is there: its smallest, where nothing is missing. */
  floor: number;
  state: 'reading' | 'failed' | 'ready';
  /** Whether a shorter stretch would bring more of them. */
  more: boolean;
  /** When to look again, in ms (Infinity: when something is told). */
  wake: number;
  /** `orders` are some from everywhere in the stretch (cvd/row-slices.ts), out of about so many. */
  about?: number;
  /** The row is drawn as its sums (cvd/row-sums.ts), not as orders: `orders` are then the dots of them. */
  sums?: RowSummed;
}

/** The most of a row that is kept; and a row whose stretch holds more, everyone's from its size up, is not read whole but from everywhere in it (cvd/row-slices.ts). */
export const ROW_MAX = 45_000;
/** How long the pointer is on a row before it is asked for; how often the stream's orders join it; after how long a failure is tried again. */
const ASK_MS = 100, LIVE_MS = 1_000, RETRY_MS = 15_000;
/** How long a reading with the newest orders stands for the next time the row is pointed at (the stream's book lets its oldest go after an hour or so). */
const FRESH_MS = 5 * 60_000;
/** How many rows are kept, and how many answers about everyone's orders. */
const KEPT = 10, ANSWERS_KEPT = 24;
/** Into how many an answer cut at its largest is divided, and the questions a row of one size may take: one, three, nine and a few more. A row of every size takes four. */
const PARTS = 3, ASKS = 25, ASKS_OPEN = 4;
/**
 * A third of a stretch is complete from a little over half the size the whole is (0.53 to 0.65 of it, measured on 60 hours of BTC): a row whose
 * largest orders are smaller than that would get none from its parts either, and is not asked for again.
 */
export const PART_REACH = 1.75;
/** A reading cut at its largest serves another stretch while that is nearly as long: a shorter one holds smaller orders. */
const SAME_SHARE = 0.9;
/** How far before the question the stream's orders are looked through for those its answer lacks, and how far past now the newest are asked for. */
const SEAM_MS = 60_000;

/** A stretch asked about; `live`: up to the newest. */
interface Part { from: number; to: number; live: boolean }
/** An answer about everyone's orders: every one of its stretch from `floor` up. `cut`: at its largest, so a question from a smaller size up is answered alike. */
interface Everyone extends Part { at: number; revision: string; floor: number; cut: boolean; prints: readonly Print[] }
interface Held {
  ask: RowAsk;
  /** Asked for before its stretch had ended: the stream's orders join it. */
  live: boolean;
  /** When what it holds was asked for, on the wall clock, and the recording's revision then. */
  at: number; revision: string;
  orders: readonly Print[];
  /** How many it has of each (`printKey`): two alike are two. */
  keys: Map<string, number>; floor: number; more: boolean; answered: boolean;
  todo: Part[]; parts: PrintsOf[]; asked: number;
  /** While its parts are read: those of them read so far, where that is more than the first answer held. */
  partial: boolean;
  busy: AbortController | null; failedAt: number;
  grown: { at: number; version: number };
  /** What is known of the row until it has an answer: the reading it takes the place of, or its largest in the map's own book. */
  before: { orders: readonly Print[]; floor: number } | null;
}

/** A row's own among `prints`, from `floor` up, the largest first. Two alike are two orders (`PrintBook`). */
function ownOf(prints: readonly Print[], ask: RowAsk, floor: number): Print[] {
  const ids = new Set(ask.ids);
  return prints.filter(p => p.usd >= floor && p.usd >= ask.min && p.usd < ask.max && p.t >= ask.from && p.t < ask.to && ids.has(p.id)).sort((a, b) => b.usd - a.usd);
}
/** Whether a shorter stretch would bring more of them than this answer holds. */
const shorterHelps = (a: PrintsOf, min: number): boolean => !a.final || a.wide === true || (a.floor > min && a.prints.length >= PRINTS_PER_ANSWER);
/** No more of them than are drawn: the largest, and from which size they are all. */
const capped = (own: Print[], floor: number, more: boolean): { orders: Print[]; floor: number; more: boolean } =>
  own.length >= ROW_MAX ? { orders: own.slice(0, ROW_MAX), floor: own[ROW_MAX - 1]!.usd, more: true } : { orders: own, floor, more };

export class RowReads {
  #held = new Map<string, Held>();
  /** The row pointed at, since when, and its reading once it has one that serves: that one stands while the pointer stays. */
  #on: { key: string; since: number; read: Held | null } | null = null;
  #everyone: Everyone[] = [];

  constructor(private readonly host: {
    ask(from: number, to: number, minUsd: number, only: PrintsOnly, signal: AbortSignal): Promise<PrintsOf>;
    /** The orders the page holds, in time order, and their version: the stream's, and those read for the map. */
    live(): { items: readonly Print[]; version: number };
    /** The size from which that holds every order of [from, to): Infinity where it was not read for it. */
    from(from: number, to: number): number;
    /** Changes whenever what was read may no longer be what the recording holds. */
    revision(): string;
    now(): number;
    /** The recording's time, as its orders carry: the wall clock of this computer can be minutes off it. */
    clock(): number;
    /** Something came: the row is to be drawn again. */
    told(): void;
  }) {}

  /** The pointer is on no row: what is still being asked for is let go. */
  leave(): void {
    const on = this.#on, held = on && this.#held.get(on.key);
    this.#on = null;
    if (held?.busy) held.busy.abort(); else if (held && !held.answered) this.#held.delete(on!.key);
  }

  /** The orders of the row pointed at, as far as they are known; asks for what is missing. Called at every drawing while the pointer is on it. */
  want(ask: RowAsk): RowOrders {
    const now = this.host.now();
    if (this.#on?.key !== ask.key) { this.leave(); this.#on = { key: ask.key, since: now, read: null }; }
    const on = this.#on!;
    let held = this.#held.get(ask.key), wake = Infinity;
    if (!held || !this.#serves(held, ask, on.read === held)) {
      held?.busy?.abort();
      held = this.#open(ask, held && (on.read === held || held.revision === this.host.revision()) && this.#covers(held, ask) ? (held.answered ? held : held.before) : null);
    }
    on.read = held;
    // What the page was told already, then a question: none while the pointer may only be passing, nor soon after one that failed.
    while (held.todo.length && !held.busy) {
      const known = this.#answered(held.todo[0]!, ask);
      if (known) { this.#take(held, held.todo.shift()!, known); continue; }
      const wait = Math.max(held.answered ? 0 : on.since + ASK_MS - now, held.failedAt + RETRY_MS - now);
      if (wait > 0) { wake = wait; break; }
      this.#next(held);
    }
    if (held.answered) wake = Math.min(wake, this.#grow(held, now));
    const said = held.answered ? held : held.before, failed = !held.busy && held.todo.length > 0 && held.failedAt + RETRY_MS > now;
    return { orders: said?.orders ?? NONE, floor: held.partial ? ask.min : said?.floor ?? Infinity, more: held.answered ? held.more : true, state: failed ? 'failed' : held.todo.length ? 'reading' : 'ready', wake };
  }

  #covers(held: Held, ask: RowAsk): boolean { return held.ask.from <= ask.from && ask.to <= held.ask.to; }
  #serves(held: Held, ask: RowAsk, same: boolean): boolean {
    if (!this.#covers(held, ask)) return false;
    const clock = this.host.clock(), span = (a: RowAsk): number => Math.min(a.to, clock) - a.from;
    if (held.answered && (held.more || held.floor > ask.min) && span(ask) < SAME_SHARE * span(held.ask)) return false;
    return held.revision === this.host.revision() && (same || !held.live || clock - held.at < FRESH_MS);
  }

  #open(ask: RowAsk, before: Held['before']): Held {
    // A replay's stretch can end a little after now (`stretchOf`): it is one of the newest, up to there.
    const clock = this.host.clock(), live = ask.to > clock, part: Part = { from: ask.from, to: Math.min(ask.to, clock + SEAM_MS), live };
    const held: Held = {
      ask, live, at: clock, revision: this.host.revision(), orders: NONE, keys: new Map(), floor: Infinity, more: true, answered: false,
      todo: [part], parts: [], asked: 1, partial: false, busy: null, failedAt: -Infinity, grown: { at: -Infinity, version: -1 }, before: before && { orders: before.orders, floor: before.floor },
    };
    const book = this.host.from(ask.from, Math.min(ask.to, clock));
    if (book <= ask.min) this.#take(held, held.todo.shift()!, { answer: { prints: [...this.host.live().items], floor: ask.min, final: true }, at: clock, of: part });
    else if (!held.before && book < ask.max) { const own = ownOf(this.host.live().items, ask, book); if (own.length) held.before = capped(own, book, true); }
    this.#held.delete(ask.key); this.#held.set(ask.key, held);
    for (const key of this.#held.keys()) { if (this.#held.size <= KEPT) break; if (key !== ask.key) this.#held.delete(key); }
    return held;
  }

  /** The answer to a question out of one about everyone's orders that it would be given again. */
  #answered(part: Part, ask: RowAsk): { answer: PrintsOf; at: number; of: Part } | null {
    const clock = this.host.clock(), revision = this.host.revision(), wholeOf = (e: Everyone): boolean => e.cut ? e.floor < ask.min : e.floor <= ask.min; // one cut may lack others as large as its smallest
    const all = this.#everyone.find(e => e.revision === revision && e.from <= part.from && (part.live ? e.live && clock - e.at < FRESH_MS : e.to >= part.to && (!e.live || part.to <= e.at))
      && (wholeOf(e) || (e.cut && part.to - part.from >= SAME_SHARE * (e.to - e.from))));
    return all ? { answer: { prints: [...all.prints], floor: Math.max(all.floor, ask.min), final: wholeOf(all) }, at: all.at, of: all } : null;
  }

  #next(held: Held): void {
    const part = held.todo[0]!, busy = held.busy = new AbortController(), { min, max, ids } = held.ask, revision = this.host.revision();
    let at = this.host.clock();
    this.host.ask(part.from, part.to, min, { max, ids }, busy.signal).then(answer => {
      held.busy = null; held.todo.shift();
      if (part.live) at = Math.min(at, part.to); // the newest third of an answer from before ends where that did
      if (answer.everyone) this.#everyone = [{ ...part, at, revision, floor: answer.floor, cut: !answer.final, prints: answer.everyone }, ...this.#everyone].slice(0, ANSWERS_KEPT);
      this.#take(held, part, { answer, at, of: part });
      this.host.told();
    }, () => {
      held.busy = null;
      // Let go of before it had anything: as if it had not been asked.
      if (!busy.signal.aborted) held.failedAt = this.host.now();
      else if (!held.answered && this.#held.get(held.ask.key) === held && this.#on?.read !== held) this.#held.delete(held.ask.key);
      this.host.told();
    });
  }

  #take(held: Held, part: Part, { answer, at, of }: { answer: PrintsOf; at: number; of: Part }): void {
    const { ask } = held, { min, max } = ask;
    if (held.answered) {
      if (part.live) held.at = Math.min(held.at, at); // from there on the stream's orders are looked through
      // Its own stretch alone: an answer kept from before can reach into the next part's.
      if (this.#divides(held, answer, part)) this.#divide(held, part, at); else held.parts.push({ ...answer, prints: answer.prints.filter(p => p.t >= part.from && p.t < part.to) });
      if (held.todo.length) {
        const own = ownOf(held.parts.flatMap(p => p.prints), ask, min);
        if (own.length > held.orders.length) { held.orders = own; held.partial = true; }
        return;
      }
      held.partial = false;
      // Each part is complete from a size of its own: the row from the largest of those.
      const floor = Math.max(...held.parts.map(p => p.floor));
      this.#keep(held, held.parts.flatMap(p => p.prints), floor, held.parts.some(p => shorterHelps(p, min)));
      held.parts = [];
      return;
    }
    held.answered = true; held.before = null; held.at = at;
    this.#keep(held, answer.prints, answer.floor, shorterHelps(answer, min));
    if (this.#divides(held, answer, of)) this.#divide(held, of, at);
  }

  /** Whether parts of a stretch are asked for: its answer was cut at its largest, they can bring some of the row's own, and it has questions left. */
  #divides(held: Held, answer: PrintsOf, part: Part): boolean {
    const { min, max } = held.ask, open = max === Infinity;
    const cut = !answer.final || (!open && answer.floor > min && answer.prints.length >= PRINTS_PER_ANSWER);
    // A row of every size is its largest at any length of the stretch: as many as an answer holds are enough of them.
    return cut && answer.floor < PART_REACH * max && held.asked + PARTS <= (open ? ASKS_OPEN : ASKS) && part.to - part.from >= PARTS * 1_000 && !(open && answer.prints.length >= PRINTS_PER_ANSWER);
  }
  /**
   * In parts, the newest first: of the stretch the answer was about, so that the next row finds the same parts answered. Only the newest reaches past the
   * moment it was asked at: the others are kept as ended.
   */
  #divide(held: Held, of: Part, at: number): void {
    const end = of.live && at > of.from ? Math.min(of.to, at) : of.to, span = (end - of.from) / PARTS, parts: Part[] = [];
    for (let i = PARTS - 1; i >= 0; i--) parts.push({ from: Math.round(of.from + i * span), to: i === PARTS - 1 ? of.to : Math.round(of.from + (i + 1) * span), live: i === PARTS - 1 && of.live });
    held.asked += PARTS; held.todo.unshift(...parts);
  }

  #keep(held: Held, prints: readonly Print[], floor: number, more: boolean): void {
    const own = ownOf(prints, held.ask, floor);
    held.keys = new Map(); held.grown = { at: -Infinity, version: -1 };
    for (const p of own) { const key = printKey(p); held.keys.set(key, (held.keys.get(key) ?? 0) + 1); }
    Object.assign(held, capped(own, floor, more));
  }

  /** The row's own the stream has brought since it was read join it, once a second at most. */
  #grow(held: Held, now: number): number {
    const live = this.host.live();
    if (!held.live || live.version === held.grown.version) return Infinity;
    const left = held.grown.at + LIVE_MS - now;
    if (left > 0) return left;
    held.grown = { at: now, version: live.version };
    let i = live.items.length;
    while (i > 0 && live.items[i - 1]!.t >= held.at - SEAM_MS) i--;
    const alike = new Map<string, number>(), fresh = ownOf(live.items.slice(i), held.ask, held.floor).filter(p => { const key = printKey(p), n = (alike.get(key) ?? 0) + 1; alike.set(key, n); return n > (held.keys.get(key) ?? 0); });
    if (fresh.length) { for (const p of fresh) { const key = printKey(p); held.keys.set(key, (held.keys.get(key) ?? 0) + 1); } Object.assign(held, capped([...held.orders, ...fresh].sort((a, b) => b.usd - a.usd), held.floor, held.more)); }
    return Infinity;
  }
}
const NONE: readonly Print[] = [];
