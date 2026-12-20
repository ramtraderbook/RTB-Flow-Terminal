import type { Print } from '../prints.ts';
import type { RowOrders } from './row-reads.ts';

const MINUTE = 60_000;
/**
 * The orders of a row that has far too many to read them all (three days of BTC hold some 800,000 of $25K-100K and 230,000 of $100K-500K, and one answer
 * carries 5,000, the largest): real ones, some from everywhere. Some minutes of the stretch are asked for, every order of one there is. They are
 * chosen on the map: one wherever the price went that has none nearby yet, far apart first (`STEPS`), so the whole stretch has some after the first
 * answers, and fast moves, which are few minutes and a long way, get as many as the quiet hours (Karl, 2026-12-17: every row as dots).
 *
 * Any source can be asked so, a server from long before this too. What is read of a minute is everyone's orders from the smallest size recorded,
 * and is kept: the next such row is there at once, and a map moved along asks for what came into view alone. Pure but for what it is given
 * (tests/app-cvd-row-slices.test.mts).
 */
/** How near one another the minutes asked for stand on the map, in px: round after round. */
const STEPS = [26, 13, 6.5];
/** How many of a row's orders in one minute are handed on, the largest: no more have room in it. */
const EACH = 60;
/** How many are asked for at once, as many as come in about `LOT_MS`: told, and drawn, after each lot, so that a server busy with a page's first load brings some too. How many a stretch may take, and how many are kept. */
const LOT_FIRST = 12, LOT_LEAST = 6, LOT_MOST = 48, LOT_MS = 800, MOST = 1_000, KEPT = 1_500;
const ASK_MS = 100, RETRY_MS = 15_000;
/** The last minutes are read again where the recording changed under them (a connection lost and back), as those with nothing in them are. */
const SETTLED_MS = 15 * MINUTE;

export interface SliceAsk { /** Its sizes and markets. */ key: string; from: number; to: number; min: number; max: number; ids: readonly string[]; /** The smallest size the recording keeps one by one. */ least: number }
/** Where the price stood on the map at a time, or null: not in view or not known. `key` changes whenever the map moved by a pixel. */
export interface SlicePlot { key: string; at(t: number): { x: number; y: number } | null }
/** A minute's orders of every size from the smallest recorded up; `floor`: the size from which none is missing. */
export interface Slice { prints: readonly Print[]; floor: number }
/** `bare`: the share of the stretch read in which the recording keeps no order of this size. */
export type SliceOrders = RowOrders & { bare: number; /** What one of its orders comes to on average; 0: there were none. */ mean: number };

/** 0, half, a quarter, three quarters...: the place of each of `n` so that any first few of them are spread over all. */
function spread(n: number): number[] {
  const bits = Math.ceil(Math.log2(Math.max(2, n))), out: number[] = [];
  for (let i = 0; i < 2 ** bits; i++) { let r = 0; for (let b = 0; b < bits; b++) r |= (i >> b & 1) << (bits - 1 - b); if (r < n) out.push(r); }
  return out;
}

/** The minutes to ask for so that no point of the price's way is further than `apart` px from one held or asked for: none nearer to another than that. */
export function minutesFor(points: readonly { minute: number; x: number; y: number }[], held: (minute: number) => boolean, apart: number): number[] {
  const grid = new Map<number, { x: number; y: number }[]>(), cell = (v: number): number => Math.floor(v / apart), keyOf = (i: number, j: number): number => i * 65_536 + j;
  const add = (p: { x: number; y: number }): void => { const key = keyOf(cell(p.x), cell(p.y)), there = grid.get(key); if (there) there.push(p); else grid.set(key, [p]); };
  const near = (p: { x: number; y: number }): boolean => {
    const i = cell(p.x), j = cell(p.y);
    for (let a = i - 1; a <= i + 1; a++) for (let b = j - 1; b <= j + 1; b++) for (const q of grid.get(keyOf(a, b)) ?? []) if (Math.hypot(p.x - q.x, p.y - q.y) < apart) return true;
    return false;
  };
  for (const p of points) if (held(p.minute)) add(p);
  const out: number[] = [];
  for (const i of spread(points.length)) { const p = points[i]!; if (held(p.minute) || near(p)) continue; add(p); out.push(p.minute); }
  return out;
}

export class RowSlices {
  /** By minute since 1970. */
  #held = new Map<number, Slice>();
  #of = { coin: '', revision: '', least: 0 };
  #version = 0;
  #on: { key: string; since: number } | null = null;
  #plan: { key: string; points: { minute: number; x: number; y: number }[]; step: number; todo: number[]; version: number } | null = null;
  #busy: AbortController | null = null;
  #failedAt = -Infinity;
  #lot = LOT_FIRST;
  /** What each row was last told, and its own of each minute held, so a pointer going up and down the rows picks none out twice. */
  #said = new Map<string, { of: string; version: number; orders: readonly Print[]; mean: number; bare: number }>();
  #mine = new WeakMap<Slice, Map<string, { own: readonly Print[]; usd: number; n: number }>>();

  constructor(private readonly host: {
    ask(starts: readonly number[], ms: number, minUsd: number, signal: AbortSignal): Promise<readonly Slice[]>;
    coin(): string;
    /** Changes whenever what was read may no longer be what the recording holds. */
    revision(): string;
    now(): number;
    /** The recording's time. */
    clock(): number;
    told(): void;
  }) {}

  /** The pointer is on no row read so: what is still being asked for is let go. */
  leave(): void { this.#on = null; this.#busy?.abort(); this.#busy = null; }

  /** The row's orders in the minutes read so far; asks for more until the stretch is covered. Called at every drawing while the pointer is on it. */
  want(ask: SliceAsk, plot: SlicePlot): SliceOrders {
    const now = this.host.now(), clock = this.host.clock(), coin = this.host.coin(), revision = this.host.revision();
    if (this.#of.coin !== coin || this.#of.least !== ask.least) { this.leave(); this.#held = new Map(); this.#version++; } else if (this.#of.revision !== revision) {
      for (const [minute, s] of this.#held) if (!s.prints.length || s.floor > ask.least || (minute + 1) * MINUTE > clock - SETTLED_MS) this.#held.delete(minute);
      this.#version++;
    }
    this.#of = { coin, revision, least: ask.least };
    if (this.#on?.key !== ask.key) this.#on = { key: ask.key, since: now };
    // The minutes over by now: the one under way is asked for once it has ended.
    const held = this.#held, first = Math.ceil(ask.from / MINUTE), end = Math.floor(Math.min(ask.to, clock - 2_000) / MINUTE), key = `${ask.key}|${plot.key}|${first}|${end}`;
    if (this.#plan?.key !== key) {
      const points: { minute: number; x: number; y: number }[] = [];
      for (let minute = first; minute < end; minute++) { const at = plot.at((minute + 0.5) * MINUTE); if (at) points.push({ minute, ...at }); }
      this.#plan = { key, points, step: 0, todo: [], version: -1 };
    }
    const plan = this.#plan;
    if (plan.version !== this.#version) {
      plan.version = this.#version;
      const have = plan.points.reduce((n, p) => n + (held.has(p.minute) ? 1 : 0), 0);
      for (plan.todo = []; ; plan.step++) { plan.todo = have < MOST ? minutesFor(plan.points, m => held.has(m), STEPS[plan.step]!) : []; if (plan.todo.length || plan.step >= STEPS.length - 1) break; }
    }
    let wake = Infinity;
    if (plan.todo.length && !this.#busy) {
      const wait = Math.max(this.#on!.since + ASK_MS - now, this.#failedAt + RETRY_MS - now);
      if (wait > 0) wake = wait; else this.#next(plan.todo.slice(0, this.#lot), ask.least);
    }
    const failed = !this.#busy && plan.todo.length > 0 && this.#failedAt + RETRY_MS > now;
    return { ...this.#own(ask, first, end), floor: ask.min, more: false, state: failed ? 'failed' : plan.todo.length ? 'reading' : 'ready', wake };
  }

  #next(minutes: number[], least: number): void {
    const busy = this.#busy = new AbortController(), held = this.#held, since = this.host.now();
    this.host.ask(minutes.map(n => n * MINUTE), MINUTE, least, busy.signal).then(answers => {
      if (this.#busy === busy) this.#busy = null;
      this.#lot = Math.max(LOT_LEAST, Math.min(LOT_MOST, Math.round(minutes.length * LOT_MS / Math.max(1, this.host.now() - since))));
      minutes.forEach((minute, i) => { if (answers[i]) { held.delete(minute); held.set(minute, answers[i]); } });
      for (const minute of held.keys()) { if (held.size <= KEPT) break; held.delete(minute); }
      this.#version++; this.host.told();
    }, () => {
      if (this.#busy === busy) this.#busy = null;
      if (!busy.signal.aborted) this.#failedAt = this.host.now();
      this.host.told();
    });
  }

  /** The row's own of what is held, the largest first: the same list until more of it came or the stretch moved on by a minute. */
  #own({ key, min, max, ids }: SliceAsk, first: number, end: number): { orders: readonly Print[]; mean: number; bare: number } {
    const of = `${first}|${end}`, said = this.#said.get(key);
    if (said?.of === of && said.version === this.#version) return said;
    const runs: (readonly Print[])[] = [], mine = new Set(ids);
    let read = 0, bare = 0, usd = 0, n = 0;
    for (const [minute, s] of this.#held) {
      if (minute < first || minute >= end) continue;
      read++; if (s.floor >= max) bare++;
      let rows = this.#mine.get(s); if (!rows) this.#mine.set(s, rows = new Map());
      let its = rows.get(key);
      if (!its) {
        const own = s.prints.filter(p => p.usd >= min && p.usd < max && mine.has(p.id)).sort((a, b) => b.usd - a.usd);
        rows.set(key, its = { own: own.slice(0, EACH), usd: own.reduce((sum, p) => sum + p.usd, 0), n: own.length });
      }
      usd += its.usd; n += its.n; runs.push(its.own);
    }
    const now = { of, version: this.#version, orders: runs.flat().sort((a, b) => b.usd - a.usd), mean: n ? usd / n : 0, bare: read ? bare / read : 0 };
    this.#said.delete(key); this.#said.set(key, now);
    if (this.#said.size > 4) this.#said.delete(this.#said.keys().next().value!);
    return now;
  }
}
