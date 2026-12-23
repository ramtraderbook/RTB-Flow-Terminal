import { isRefusal, type LiqAnswer, type LiqFetch } from './liq-history.ts';

/**
 * Every market order on Hyperliquid BTC, of any size, with its trader's groups, as the levels service tells them (its `live_tape.rs`): what the
 * Tape's two columns by all-time PnL run on (Karl, 2026-12-22: "if one column started moving hard, it would be so obvious"). A Plus file.
 *
 * - **Two files.** `live-tape-start.json` (the last ten minutes) is read once to begin with, `live-tape.json` (the last minute) every
 *   two seconds, as it is written, while the view is in sight. The orders are numbered: the reader goes on after the last number it has. Numbers that went by
 *   between two files (a page asleep) are looked for in the start file, and what is not there either is a gap, said as one.
 * - **Played out by their own time.** A file brings two seconds of orders at once; shown so, the columns would jump and stand by turns. The
 *   reader keeps a playhead that runs as the clock does, as far behind as the files have been late (`TapeClock`), and lets an order out when
 *   it passes. So the columns move as the orders came.
 *
 * Pure but for the fetch and the timer it is given (tests/app-trader-tape.test.mts).
 */
export const TAPE_EVERY_MS = 2_000;
/**
 * The next read after a file that was new comes a little sooner than the service writes, and after one that was not, soon again: so the reads fall in
 * just behind the writes, however the two clocks stand. Every two seconds sharp, they kept whatever distance they began with, up to two seconds of it.
 */
export const TAPE_NEXT_MS = 1_900, TAPE_SOON_MS = 500;
/** After a failed read; where the service has no such file (one from before it, or one that is off); the most orders held. */
export const TAPE_RETRY_MS = 5_000, TAPE_MISSING_MS = 60_000, TAPE_KEPT = 30_000;
/** Why a stretch is not whole: the page or the service was away, or Hyperliquid was not heard. */
export interface TapeGap { from: number; to: number }
/** An order: its place in the reader's own count (rising, never used twice), its time, side, dollars, price, and its trader's groups (0 to 7 in the files' order, -1 for none). */
export interface TapeOrder { n: number; t: number; buy: boolean; usd: number; price: number; pnl: number; size: number }
export interface TapeFile { run: number; at: number; to: number; from: number; labels: number | null; holes: TapeGap[]; first: number; orders: Omit<TapeOrder, 'n'>[] }

const FIELDS = ['dt', 'buy', 'usd', 'price', 'pnl', 'size'], PNL = [8, 9, 10, 11, 12, 13, 14, 15], SIZE = [16, 1, 2, 3, 4, 5, 6, 7];
const same = (raw: unknown, want: readonly (string | number)[]): boolean => Array.isArray(raw) && raw.length === want.length && want.every((v, i) => raw[i] === v);
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const band = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= -1 && (v as number) <= 7;

/** The two addresses beside the levels file, or null where the page reads none of its shape. */
export function traderTapeUrls(levelsUrl: string): { tail: string; start: string } | null {
  const m = /^(.*)\/v1\/([a-z0-9]+)\/liquidations\.json$/.exec(levelsUrl);
  return m ? { tail: `${m[1]}/v1/plus/${m[2]}/live-tape.json`, start: `${m[1]}/v1/plus/${m[2]}/live-tape-start.json` } : null;
}

/** A file read strictly: anything that is not as the service writes it refuses the whole of it. */
export function readTapeFile(raw: unknown): TapeFile | null {
  if (!raw || typeof raw !== 'object') return null;
  const f = raw as Record<string, unknown>, { run, at, to, from, first, t } = f;
  if (f.v !== 1 || f.coin !== 'BTC' || !same(f.order, FIELDS) || !same(f.pnl, PNL) || !same(f.size, SIZE)) return null;
  if (!num(run) || !num(at) || !num(to) || !num(from) || !num(t) || !Number.isInteger(first) || (first as number) < 0) return null;
  if (!Array.isArray(f.orders) || !Array.isArray(f.holes)) return null;
  const holes: TapeGap[] = [];
  for (const h of f.holes) { if (!Array.isArray(h) || !num(h[0]) || !num(h[1]) || h[1] < h[0]) return null; holes.push({ from: h[0], to: h[1] }); }
  const orders: TapeFile['orders'] = [];
  for (const o of f.orders) {
    if (!Array.isArray(o) || o.length !== 6 || !num(o[0]) || o[0] < 0 || (o[1] !== 0 && o[1] !== 1) || !num(o[2]) || o[2] < 0 || !num(o[3]) || !(o[3] > 0) || !band(o[4]) || !band(o[5])) return null;
    orders.push({ t: t + o[0], buy: o[1] === 1, usd: o[2], price: o[3], pnl: o[4], size: o[5] });
  }
  return { run, at, to, from, labels: num(f.labels) ? f.labels : null, holes, first: first as number, orders };
}

/* ----------------------------------------------------------- the playhead -- */

/** How many arrivals the lag is judged by, and what is added to the latest of them. One later than the lag by more than a missed file and its second try is a silence, not the files' pace. */
const ARRIVALS = 15, SLACK_MS = 250, SILENCE_MS = 6_000;
export const LAG_FLOOR_MS = 1_000;
/** The lag comes down by this much of the time that passes (the playhead then runs that much faster than the clock); it goes up at once, by standing. */
const CATCH_UP = 0.08;

/**
 * The moment the tape is played at. The files say up to when every order is in (`to`, the exchange's clock); just before one arrives the page
 * has run `now - to` of the one before behind it. The latest of the last arrivals is how far behind the playhead has to run never to stand
 * still for want of a file. It never goes back, nor past what is in. The page's own clock may be off: only differences of it are used.
 * It hears of the short files alone: the long one is made every 15 s, and judged by it the tape began twenty seconds behind and took minutes to catch up.
 */
export class TapeClock {
  #to = -Infinity; #head = -Infinity; #lag = NaN; #needs: number[] = []; #last = NaN;
  get head(): number { return this.#head; }
  /** How far the playhead runs behind the clock (ms), the page's clock's own error in it. */
  get lag(): number { return this.#lag; }
  arrived(to: number, now: number): void {
    if (!(to > this.#to)) return;
    // To begin with, or after having been away: what a file is late, and the time to the next.
    if (!Number.isFinite(this.#lag)) this.#lag = now - to + TAPE_EVERY_MS + 2 * SLACK_MS;
    else {
      const need = now - this.#to;
      if (need < this.#lag + SILENCE_MS) { this.#needs.push(need); if (this.#needs.length > ARRIVALS) this.#needs.shift(); }
    }
    this.#to = to;
  }
  /** The playhead at `now`. */
  step(now: number): number {
    const gone = Number.isFinite(this.#last) ? Math.max(0, now - this.#last) : 0;
    this.#last = now;
    // Nothing in yet, or nothing since the page was away: it stands where it stood.
    if (!Number.isFinite(this.#lag)) return this.#head;
    if (this.#needs.length) {
      const want = Math.max(LAG_FLOOR_MS, Math.max(...this.#needs) + SLACK_MS);
      this.#lag = want > this.#lag ? want : Math.max(want, this.#lag - gone * CATCH_UP);
    }
    this.#head = Math.max(this.#head, Math.min(this.#to, now - this.#lag));
    return this.#head;
  }
  /** Away and back: it goes on from what is in now. */
  skip(): void { this.#needs = []; this.#lag = NaN; this.#last = NaN; }
}

/* ------------------------------------------------------------- the reader -- */

export interface TapeTimers { now: () => number; after: (ms: number, fn: () => void) => () => void }
const browserTimers: TapeTimers = { now: () => Date.now(), after: (ms, fn) => { const id = setTimeout(fn, ms); return () => clearTimeout(id); } };

export class TraderTape {
  /** The orders held, as they were told, oldest first; the first `out` of them have been let out by the playhead. */
  readonly orders: TapeOrder[] = [];
  out = 0;
  /** Stretches (exchange time) in which orders may be missing, oldest first. */
  gaps: TapeGap[] = [];
  /** From when the orders held are whole (but for the gaps). */
  since = Infinity;
  /** Goes up when orders held were let go of or began anew: what was made of them is made again. */
  epoch = 0;
  readonly clock = new TapeClock();
  /** Called when orders, or the state, changed. */
  onChange: () => void = () => {};
  state: 'idle' | 'loading' | 'on' | 'refused' | 'missing' | 'failed' = 'idle';
  #n = 0; #run = NaN; #next = 0; #to = -Infinity;
  #active = false; #busy = false; #gen = 0; #cancel: (() => void) | null = null;
  constructor(private fetch: LiqFetch, private pass: (now: number) => string | null, private levelsUrl: () => string, private onRefused: (pass: string) => void = () => {}, private timers: TapeTimers = browserTimers) {}

  /** In sight or not: a page that does not show the tape asks nothing. */
  setActive(on: boolean): void {
    if (on === this.#active) return;
    this.#active = on;
    if (!on) { this.#cancel?.(); this.#cancel = null; return; }
    this.clock.skip(); // the time away is not how late the files are
    this.#ask();
  }
  /** The Plus pass came, went or was renewed. */
  accessChanged(): void { this.#gen++; this.#busy = false; this.#cancel?.(); this.#cancel = null; this.state = 'idle'; this.onChange(); if (this.#active) this.#ask(); }

  /** Let out what the playhead has passed: how many came out. They leave in the order they were told, so a straggler never moves those already out. */
  release(now: number): number {
    const head = this.clock.step(now), from = this.out;
    while (this.out < this.orders.length && this.orders[this.out]!.t <= head) this.out++;
    return this.out - from;
  }

  #later(ms: number): void { this.#cancel?.(); this.#cancel = this.#active ? this.timers.after(ms, () => { this.#cancel = null; this.#ask(); }) : null; }
  #ask(start = this.#to === -Infinity): void {
    if (!this.#active || this.#busy) return;
    const urls = traderTapeUrls(this.levelsUrl()), pass = urls ? this.pass(this.timers.now()) : null;
    if (!urls || pass === null) { this.state = 'idle'; return; } // asked again by `accessChanged`
    if (this.state === 'idle') this.state = 'loading';
    const gen = this.#gen, asked = this.timers.now();
    this.#busy = true;
    const done = (answer: LiqAnswer | null): void => {
      if (gen !== this.#gen) return;
      this.#busy = false;
      const again = this.#took(answer, pass, start);
      this.onChange();
      // From when it was asked, so the files keep their pace however long one takes to come.
      if (again === 'start') this.#ask(true);
      else if (again !== null) this.#later(Math.max(250, again - (this.timers.now() - asked)));
    };
    this.fetch(start ? urls.start : urls.tail, pass).then(done, () => done(null));
  }
  #took(answer: LiqAnswer | null, pass: string, start: boolean): number | 'start' | null {
    if (answer && isRefusal(answer)) { this.state = 'refused'; this.onRefused(pass); return null; }
    if (answer?.status === 404) { this.state = 'missing'; return TAPE_MISSING_MS; }
    const file = answer && answer.status >= 200 && answer.status < 300 ? readTapeFile(answer.body) : null;
    if (!file) { if (this.state !== 'on') this.state = 'failed'; return Math.max(TAPE_RETRY_MS, Math.min(60, answer?.retryAfter ?? 0) * 1_000); }
    // Orders went by that the short file no longer holds: the long one may.
    if (!start && file.run === this.#run && file.first > this.#next) return 'start';
    const newer = this.take(file, this.timers.now(), start);
    this.state = 'on';
    // (A long file no newer than what is held cannot say what went by: the next one will.)
    return start ? newer ? 250 : TAPE_EVERY_MS : newer ? TAPE_NEXT_MS : TAPE_SOON_MS;
  }

  /** What a file brings that is new: whether it is a newer one than the last. `long`: the ten-minute one, which tells the playhead nothing. */
  take(file: TapeFile, now: number, long = false): boolean {
    const begun = Number.isFinite(this.#to), same = file.run === this.#run;
    if (begun && same && file.at <= this.#fileAt) return false; // an older copy of what is held
    this.#fileAt = file.at;
    let from = 0, after = -Infinity;
    if (begun && same) from = Math.max(0, this.#next - file.first);
    // Another run of the service numbers anew: what this one holds from before the last moment read is held already.
    else if (begun) after = this.#to;
    if (!begun) this.since = file.from;
    else if (same ? file.first > this.#next : file.from > this.#to) this.#gap(this.#to, Math.max(this.#to, file.from));
    for (const h of file.holes) this.#gap(h.from, h.to);
    for (let i = from; i < file.orders.length; i++) { const o = file.orders[i]!; if (o.t > after) this.orders.push({ n: this.#n++, ...o }); }
    this.#run = file.run; this.#next = Math.max(same ? this.#next : 0, file.first + file.orders.length); this.#to = Math.max(this.#to, file.to);
    if (!long) this.clock.arrived(this.#to, now);
    if (this.orders.length > TAPE_KEPT) {
      const gone = this.orders.length - Math.round(TAPE_KEPT * 0.8);
      this.since = Math.max(this.since, this.orders[gone - 1]!.t + 1);
      this.orders.splice(0, gone); this.out = Math.max(0, this.out - gone); this.epoch++;
      this.gaps = this.gaps.filter(g => g.to > this.since);
    }
    return true;
  }
  #fileAt = -Infinity;
  /** A stretch may lack orders: joined with one it touches (the one under way comes again longer in every file). */
  #gap(from: number, to: number): void {
    from = Math.max(from, this.since);
    if (!(to > from)) return;
    const apart = this.gaps.filter(g => g.to < from || g.from > to), met = this.gaps.filter(g => !(g.to < from || g.from > to));
    this.gaps = [...apart, { from: Math.min(from, ...met.map(g => g.from)), to: Math.max(to, ...met.map(g => g.to)) }].sort((a, b) => a.from - b.from);
  }
}
