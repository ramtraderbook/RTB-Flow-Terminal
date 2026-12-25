import { el } from './dom.ts';
import { compactBar } from './device.ts';
import { price as fmtPrice, fixedFormat, priceDecimals } from './format.ts';
import { changeFrom, changeText } from './day-change.ts';
import { t } from './i18n.ts';
import type { Store } from './store.ts';

/**
 * The price and what it did in a day, right after the coin in the compact bar, on every tab (Karl, 2026-12-23: "since mobile shows only part of the
 * interface at every point in time, I want every point in time to offer the maximum value"). The Flow, the Book, Liq and the Tape say who buys,
 * who sells and where it would hurt; none of them said at what price, and the Map's own is a small plate at its edge. A computer has all of them on
 * one screen beside the map's axis, so its bar has no price.
 *
 * Its form follows the room the row has (`Toolbar.#fitRow`): one line, or the change under the price beside the Install key, which stays until the
 * page is installed (Karl, the same day). Written from the price as it comes, never from a frame: on the tabs that cover the map none is drawn.
 */
export type QuoteForm = 'line' | 'stack' | 'none';
/** How often it is written at most. */
const WRITE_MS = 250;

/** A price in few figures: five of them, never more decimals than its market's step has. */
export function shortPrice(value: number, step = 0): string {
  if (!(value > 0) || !Number.isFinite(value)) return '';
  const five = Math.max(0, 4 - Math.floor(Math.log10(value)));
  return five < priceDecimals(value, step) ? fixedFormat(five).format(value) : fmtPrice(value, step);
}

export class BarQuote {
  readonly #price = el('b');
  readonly #change = el('span');
  readonly root = el('div', { class: 'bar-quote', tip: t('The price on the chart\'s market now, and how far it is from where it stood 24 hours ago.') }, this.#price, this.#change);
  /** The price of the chart's market a day before `now`, or NaN while it is not known (day-change.ts); set by main. */
  dayAgo: (now: number) => number = () => NaN;
  /** Its text became longer or shorter: the row it stands in is measured again. */
  onWidth: () => void = () => {};
  #timer = 0;
  #at = 0;

  constructor(private readonly store: Store) {
    this.root.dataset.form = 'none';
    store.subscribe((_state, changed) => { if (changed.has('mark') || changed.has('marketId') || changed.has('markets')) this.refresh(); });
  }

  /** Which form it stands in; `none` is an empty place. */
  set form(form: QuoteForm) { if (this.root.dataset.form !== form) this.root.dataset.form = form; }
  get form(): QuoteForm { return this.root.dataset.form as QuoteForm; }
  /** Whether there is a price to write. */
  get known(): boolean { return this.#price.textContent !== ''; }

  /** Write now when the last write is old enough, else once when it is. */
  refresh(): void {
    if (this.#timer || !compactBar()) return;
    const wait = WRITE_MS - (Date.now() - this.#at);
    if (wait <= 0) this.#write(); else this.#timer = window.setTimeout(() => { this.#timer = 0; this.#write(); }, wait);
  }

  #write(): void {
    this.#at = Date.now();
    const { mark, markets, marketId } = this.store.state, step = markets.find(m => (m.instrumentId ?? m.id) === marketId)?.tickSize ?? 0;
    const price = shortPrice(mark.price, step), pct = price ? changeFrom(mark.price, this.dayAgo(this.#at)) : NaN, change = changeText(pct);
    const long = `${this.#price.textContent!.length}|${this.#change.textContent!.length}`;
    if (this.#price.textContent !== price) this.#price.textContent = price;
    if (this.#change.textContent !== change) this.#change.textContent = change;
    const side = !/[1-9]/.test(change) ? '' : pct > 0 ? 'up' : 'down';
    if (this.#change.className !== side) this.#change.className = side;
    if (`${price.length}|${change.length}` !== long) this.onWidth();
  }
}
