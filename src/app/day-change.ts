/**
 * The price a day before now, for the change a phone's bar writes beside the price (bar-quote.ts). Pure but for `DayAgo`'s reads;
 * `tests/app-bar-quote.test.mts`.
 *
 * The chart's own candles do not reach a day back on the short timeframes, and an hourly one says a price up to an hour off. So five-minute
 * candles are read around that moment, straight from the exchange as the map's older candles are (`DataSource.priceHistory`): from an hour before
 * it to six hours after, which this page will ask about while it stays open. One small read when the page opens, then one every six hours.
 */
export const DAY_MS = 86_400_000;
export const DAY_BAR = '5m';
const BAR_MS = 300_000, HOUR = 3_600_000, AHEAD_MS = 6 * HOUR, RETRY_MS = 60_000;
export type DayBars = readonly (readonly (number | undefined)[])[];

/**
 * The price at `t` in candles `barMs` long, oldest first: along the line from open to close of the one it fell in. Where nothing was traded then,
 * the last close before it, an hour old at most; else NaN.
 */
export function priceAt(bars: DayBars, barMs: number, t: number): number {
  let lo = 0, hi = bars.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if ((bars[mid]![0] ?? Infinity) <= t) lo = mid + 1; else hi = mid; }
  const bar = bars[lo - 1], from = bar?.[0], open = bar?.[1], close = bar?.[4];
  if (from === undefined || open === undefined || close === undefined || !(open > 0) || !(close > 0)) return NaN;
  const into = t - from;
  return into < barMs ? open + (close - open) * into / barMs : into <= HOUR ? close : NaN;
}

/** How far a price is from what it was, in percent; NaN without both. */
export const changeFrom = (price: number, was: number): number => price > 0 && was > 0 ? (price / was - 1) * 100 : NaN;
/** "+4.4 %", "−0.3 %"; without a sign where it rounds to nothing. */
export function changeText(pct: number): string {
  if (!Number.isFinite(pct)) return '';
  const size = Math.abs(pct), text = size.toFixed(size < 99.95 ? 1 : 0);
  return `${Number(text) === 0 ? '' : pct < 0 ? '−' : '+'}${text} %`;
}

export class DayAgo {
  #market = '';
  #bars: DayBars = [];
  /** The end of what was read. */
  #until = 0;
  #askedAt = -Infinity;
  /** `read`: the exchange's five-minute candles of a market from one moment to another; `changed`: they came. */
  constructor(private readonly read: (market: string, from: number, to: number) => Promise<DayBars>, private readonly changed: () => void) {}

  /** The price of `market` a day before `now`, or NaN while it is being read (or could not be: asked again a minute later). */
  at(market: string, now: number): number {
    if (market !== this.#market) { this.#market = market; this.#bars = []; this.#until = 0; this.#askedAt = -Infinity; }
    const then = now - DAY_MS;
    if (market && then + BAR_MS > this.#until && now - this.#askedAt >= RETRY_MS) void this.#ask(market, then, now);
    return priceAt(this.#bars, BAR_MS, then);
  }

  async #ask(market: string, then: number, now: number): Promise<void> {
    this.#askedAt = now;
    const from = Math.floor((then - HOUR) / BAR_MS) * BAR_MS, to = from + HOUR + AHEAD_MS;
    try {
      const bars = await this.read(market, from, to);
      if (market !== this.#market || !bars.length) return;
      this.#bars = bars; this.#until = to; this.changed();
    } catch { /* the price stands without its change until the next try */ }
  }
}
