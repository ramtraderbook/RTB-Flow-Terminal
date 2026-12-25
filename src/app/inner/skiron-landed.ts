import { LIQ_MARKETS } from '../archive/gap-plan.ts';
import type { LiquidationDays } from '../liq-days.ts';
import { liquidationCoins, type Liquidation } from '../liquidations.ts';
import { LIQUIDATIONS_PER_ANSWER } from '../../shared/liquidations.ts';
import { skironLanded, type SkironLanded, type SkironOrder } from './skiron-map.ts';

/**
 * What was liquidated in an hour, to set beside the map that was written down for it: the page's own forced orders of every exchange that publishes
 * them, every size the record keeps, and whether the record holds that whole hour. A sum of part of an hour is no comparison, so it is never given
 * out as one. Read for an hour somebody points at, a day of them with one question; on a day with more of them than one answer carries, that hour alone.
 */
const HOUR = 3_600_000, DAY = 24 * HOUR;
/** An hour with this many of a market's minutes recorded is a whole one (as the older history counts it, archive/chart-history.ts); Deribit's has minutes without a trade. */
const WHOLE = 55, least = (id: string): number => id.startsWith('deribit:') ? 40 : WHOLE;
/** The hour under way, and one just over, are looked at again this often; a question that failed is asked again after the pause. */
const AGAIN_MS = 60_000, RETRY_MS = 15_000;
/** The hours read by themselves that are kept. */
const ALONE_KEPT = 24;

export interface LandingSource {
  /** The liquidations held by day, which the panes and this share; their loader keeps to the markets it was last asked with. */
  readonly days: () => Pick<LiquidationDays, 'ensure' | 'days'> | null;
  readonly ids: () => string;
  /** Where the page's record of liquidations begins. */
  readonly cover: () => number;
  /** The minutes of each hour of [from, to) in which the market `id` was recorded as it traded; `from`: where the answer begins, when it holds the newest part alone. */
  readonly hours: (id: string, from: number, to: number) => Promise<{ readonly from: number; readonly minutes: ReadonlyMap<number, number> }>;
  /** The forced orders of [from, to), every size: the largest `LIQUIDATIONS_PER_ANSWER` at most. */
  readonly orders: (from: number, to: number) => Promise<readonly Liquidation[]>;
}
/** The orders of an hour, `to` where they end; null rows: more than can be read. */
interface Alone { readonly rows: readonly Liquidation[] | null; readonly to: number; readonly at: number }
/** A day's recorded minutes, or one hour's orders. */
type Ask = 'day' | 'hour';
/** `running`: the hour is not over, so more can still land. */
export type HourLanded = { readonly state: 'loading' | 'holes' } | { readonly state: 'whole'; readonly running: boolean; readonly sums: SkironLanded };

export class SkironLandings {
  /** Each hour's recorded minutes, a market each in `LIQ_MARKETS`' order, and when they were looked at. */
  readonly #minutes = new Map<number, { minutes: readonly number[]; at: number }>();
  readonly #alone = new Map<number, Alone>();
  /** The kinds of question that are out, and when one that failed may be asked again. */
  readonly #asking = new Set<Ask>(); readonly #rest = new Map<string, number>();
  readonly #counted: ReadonlySet<string> = new Set(LIQ_MARKETS);
  /** `told`: an answer came. */
  constructor(private readonly source: LandingSource, private readonly told: () => void, private readonly wall: () => number = Date.now) {}

  /** What landed between two prices, and in all, in the hour from `hour` on, as far as `now` (a replay's moment, or the clock's). */
  read(hour: number, now: number, bar: { readonly p0: number; readonly p1: number }): HourLanded {
    const days = this.source.days(), end = Math.min(hour + HOUR, now), day = Math.floor(hour / DAY) * DAY, wall = this.wall();
    if (!days || hour < this.source.cover() || !(end > hour)) return { state: 'holes' };
    days.ensure(`skiron ${day}`, this.source.ids(), hour, end); // a day by its own name: one pointed at a moment ago is kept while the pointer goes on
    const held = days.days.get(day), minutes = this.#recorded(hour, wall);
    if (!held || minutes === null) return { state: 'loading' };
    // Every market's part counts: without one exchange the sum is no comparison either. Of the hour under way, its share so far less the newest five minutes.
    const over = hour + HOUR <= wall, gone = over ? 1 : Math.max(0, (wall - hour - 5 * 60_000) / HOUR);
    if (LIQ_MARKETS.some((id, i) => minutes[i]! < Math.floor(least(id) * gone))) return { state: 'holes' };
    // A list stops where it was asked, and of a day with too many for one answer it holds the largest alone: such a day's hours are read by themselves.
    const list = held.cut ? this.#byItself(hour, wall) : held;
    if (!list || list.to < (over ? hour + HOUR : hour)) return { state: 'loading' };
    if (!list.rows) return { state: 'holes' };
    return { state: 'whole', running: hour + HOUR > now, sums: skironLanded(this.#orders(list.rows), hour, end, bar) };
  }

  *#orders(rows: readonly Liquidation[]): Generator<SkironOrder> {
    for (const l of rows) if (this.#counted.has(l.id)) yield { t: l.t, side: l.side, price: l.price, coins: liquidationCoins(l) };
  }
  /**
   * One question of a kind at a time: a pointer that sweeps over many hours asks for where it is when the last answer comes (`told` has it read
   * again), not for all it crossed. One that failed is asked again after the pause.
   */
  #ask(kind: Ask, of: number, wall: number, question: () => Promise<void>): void {
    const key = `${kind} ${of}`; if (this.#asking.has(kind) || wall < (this.#rest.get(key) ?? 0)) return;
    this.#asking.add(kind);
    question().catch(() => { this.#rest.set(key, this.wall() + RETRY_MS); }).finally(() => { this.#asking.delete(kind); this.told(); });
  }
  /** The recorded minutes of that hour, asked with the rest of its day; null until they are known. */
  #recorded(hour: number, wall: number): readonly number[] | null {
    const held = this.#minutes.get(hour), day = Math.floor(hour / DAY) * DAY;
    if (held && (held.at >= hour + HOUR + AGAIN_MS || wall - held.at < AGAIN_MS)) return held.minutes;
    this.#ask('day', day, wall, async () => {
      // An answer can hold the newest part of the day alone: the rest is asked for with the next look, up to the oldest hour known. An hour that was
      // still filling when it was last looked at is asked for with what came after it.
      const from = held ? hour : day; let to = Math.min(day + DAY, Math.ceil(wall / HOUR) * HOUR);
      if (!held) for (let t = hour + HOUR; t < to; t += HOUR) if (this.#minutes.has(t)) { to = t; break; }
      const all = await Promise.all(LIQ_MARKETS.map(id => this.source.hours(id, from, to)));
      for (let t = Math.max(from, ...all.map(a => a.from)); t < to; t += HOUR) this.#minutes.set(t, { minutes: all.map(a => a.minutes.get(t) ?? 0), at: wall });
    });
    return held?.minutes ?? null;
  }
  /** The orders of one hour, asked for by itself; null until they are here. */
  #byItself(hour: number, wall: number): Alone | null {
    const held = this.#alone.get(hour);
    if (held && (held.to >= hour + HOUR || wall - held.at < AGAIN_MS)) return held;
    this.#ask('hour', hour, wall, async () => {
      const rows = await this.#whole(hour, hour + HOUR);
      this.#alone.delete(hour); this.#alone.set(hour, { rows, to: Math.min(hour + HOUR, wall), at: wall });
      if (this.#alone.size > ALONE_KEPT) this.#alone.delete(this.#alone.keys().next().value!);
    });
    return held ?? null;
  }
  /** Every order of a stretch, in halves where one answer cannot hold them; null where not even a minute's fit. */
  async #whole(from: number, to: number): Promise<readonly Liquidation[] | null> {
    const rows = await this.source.orders(from, to); if (rows.length < LIQUIDATIONS_PER_ANSWER) return rows;
    if (to - from <= 60_000) return null;
    const middle = Math.floor((from + to) / 2), a = await this.#whole(from, middle), b = a && await this.#whole(middle, to);
    return a && b ? [...a, ...b] : null;
  }
}
