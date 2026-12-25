import type { AppState } from '../store.ts';
import type { FlowBook } from '../flow-book.ts';
import type { FlowSeries } from '../../shared/flow.ts';
import type { Note } from './rules.ts';
import { alertNotes, scriptNotes, type AlertKind } from './rules.ts';
import { Cooldowns, RateCap, WallWatch, ImbalanceWatch, bookBins, imbalanceOf } from './alert-rules.ts';
import { burst } from '../cvd/burst.ts';
import { flowIds } from '../cvd/ids.ts';
import { familyKey, venueOfInstrument } from '../cvd/families.ts';
import { activeIds, kindOf } from '../scope.ts';
import { bookIds, bookMarketIds } from '../book-markets.ts';
import { resolveDepthSource } from '../depth-setup.ts';
import { anomalies } from '../anomaly.ts';
import { oiChangeByTime } from '../oi-change.ts';
import { signedUsd } from '../cvd/text.ts';
import { venueLabel } from '../venues.ts';
import type { BurstEvent } from '../cvd/burst.ts';
import { TIMEFRAMES } from '../../shared/series.ts';
import { t } from '../i18n.ts';
import { scaledUsd } from '../coin.ts';
import { usd } from '../format.ts';
import { amount, coinsAt, inCoins, signedAmount } from '../units.ts';
import { replaying } from '../replay/clock.ts';
import { DepthWatch, depthMinutes } from './depth-watch.ts';
import type { ColumnsFrame } from '../wire.ts';
import { footprintAlertsTick } from '../footprint/signal-tick.ts'; // RTB: footprint signal alerts tick

export type AlertPanel = 'flow' | 'bars' | 'book' | 'depth' | 'depthPane' | 'oi' | 'script' | 'drawing' | 'argus' | 'footprint'; // RTB: footprint signals
/**
 * The size an alert's words name, kept as numbers so the Recent list writes it in the page's units when it shows (units.ts, issue 9): its
 * dollars and its coins, both taken when it fired, in either units (a wall's: its dollars over its price; a flow's: `windowCoinDelta` over the
 * alert's window, NaN where that is not known), whether it is signed (a delta), and `words`, which put a written size into its sentence. The
 * flow's seconds age out of the page's ring and late orders revise them, so the coins are never read again later.
 */
export interface AlertSize { usd: number; coins: number; signed: boolean; words: (size: string) => string }
/**
 * What was decided for one alert: kept for the panel's "recent" list and for the harness. `audible` is false when a sound was due and the
 * engine was locked or muted (true when none was due); `sent` is how many channels Notify queued it on. `text` is the sentence as it fired,
 * in dollars; `size` what it names, for writing it again in coins (`alertText`).
 */
export interface AlertEntry { at: number; panel: AlertPanel; kind: AlertKind; side: 'buy' | 'sell' | null; text: string; audible: boolean; sent: number; size?: AlertSize }
/**
 * Where alerts go besides a sound (notify/notify.ts). `wants`: Notify sends alerts of this panel (in whichever tab sends); `sends`: and this
 * tab is the one that sends them; `deliver`: queue one, answering how many channels took it and whether any of them sent it, or null.
 */
export interface AlertOut {
  wants(panel: AlertPanel): boolean;
  sends(panel: AlertPanel): boolean;
  deliver(panel: AlertPanel, text: string, key: string, at: number): { channels: number; done: Promise<boolean> } | null;
  /** Rows a members' feature adds to what is sent (inner/argus-notice.ts); nobody else has any. */
  more?: MoreRows | null;
}
/** `again`: writes the panel they stand in anew. */
export type MoreRows = (again: () => void) => HTMLElement[];
/** What became of one alert here: heard (a sound played), and what Notify did with it. */
interface Fired { heard: boolean; sent: { channels: number; done: Promise<boolean> } | null }

/** An alert's words as the Recent list writes them: as it fired in dollars; in coins its sentence again with the coins it kept ('–' for none). */
export function alertText(e: AlertEntry): string {
  const size = e.size;
  if (!size || !inCoins()) return e.text;
  return size.words(!Number.isFinite(size.coins) ? '–' : size.signed ? signedAmount(size.coins) : amount(size.coins));
}

/**
 * What the flow of `series` bought less sold over whole seconds [from, to], in coins: each second's delta over its own volume-weighted price, or
 * for a second without one the last price before it within reach (`coinPriceAt`: the coin twin's own rule, a price the ring let go included),
 * added up over the seconds the series holds (those its dollars count). NaN
 * where a second that moved has no price. From the dollars' series alone (no coin series is kept in dollars), so an alert takes its coins
 * when it fires, in either units.
 */
export function windowCoinDelta(series: Pick<FlowSeries, 'span' | 'delta' | 'gross' | 'coinPriceAt'>, from: number, to: number): number {
  const span = series.span;
  if (!span || !(series.gross(from, to) > 0)) return 0;
  let sum = 0;
  for (let s = Math.max(from, span.first), end = Math.min(to, span.last); s <= end; s++) {
    const d = series.delta(s, s);
    if (d === 0) continue;
    const price = series.coinPriceAt(s);
    if (!(price > 0)) return Number.NaN;
    sum += d / price;
  }
  return sum;
}

/** What the alerts read: the page state, its flow book, and something that plays notes. */
export interface AlertsHost { state: AppState }
export interface Player { play(notes: readonly Note[], force?: boolean): boolean; unlock(): Promise<unknown> }

const FLOW_COOLDOWN_MS = 90_000, WALL_COOLDOWN_MS = 30_000, IMBALANCE_COOLDOWN_MS = 300_000, BOOK_EVERY_MS = 2_000;
/** One call of a script's `alert` sounds at most this often (a script that alerts on every candle of a one-minute chart still can). */
const SCRIPT_COOLDOWN_MS = 20_000;
/** A drawn level sounds at most this often (a price hovering at it crosses it again and again). */
const LEVEL_COOLDOWN_MS = 60_000;
/** A reading older than this is history (a tab catching up after being asleep): it does not sound. */
const FRESH_MS = 4_000;
/** A candle that closed longer ago than this is not news: it was loaded, or the tab slept through it. (A new candle shows when its first tick arrives, a few seconds after the close.) */
export const BAR_FRESH_MS = 30_000;
/** The longest candle whose whole flow is asked for and summed (the page's flow history reaches back a day). */
const BAR_HISTORY_MAX_MS = 24 * 3_600_000;
const MINUTE = 60_000;
/** An exchange that traded in the five minutes before a candle began was recording when it began, and one whose flow starts later may only have started recording then. */
const BAR_LOOKBACK_MS = 5 * MINUTE;
const MAX_BURSTS = 300;
const HOUR = 3_600_000;
/** A recorded minute is asked for this long after it ends: the recorder commits it at its first sample of the next minute (every 5 s). */
const DEPTH_SETTLE_MS = 12_000;
/** A minute judged later than this after it ended (a tab that slept, an answer that came late) is history: it does not sound. */
const DEPTH_FRESH_MS = 90_000;
const DEPTH_COOLDOWN_MS = 300_000;
/** The recorded columns of instruments over [from, to), one-minute steps (the page's data source). */
export type ColumnsReader = (ids: string[], from: number, to: number) => Promise<ColumnsFrame>;

/**
 * The sounds the panels may make beyond the large-trade tiers. Every rule is off until chosen, only fires on what is new (never on
 * history, never during warm-up), has its own cool-down, and shares one cap on how many sounds can come in a short while. The central
 * Sounds switch and volume govern all of it. Detection is in `alert-rules.ts` and `cvd/burst.ts`; this class reads the page, decides
 * what to ask them, and records what happened.
 */
export class Alerts {
  readonly log: AlertEntry[] = [];
  /**
   * Per market, the end of the newest stretch filled from the venue's trade history: its seconds may sit in the burst window for a moment, and
   * recovered trades never sound, so a market is not looked at until the window has passed them.
   */
  readonly recovered = new Map<string, number>();
  /** Flow bursts seen while the page was open, for the markers on the flow column's rows (oldest first). */
  readonly bursts: BurstEvent[] = [];
  readonly #cool = new Cooldowns();
  readonly #cap = new RateCap(4, 10_000);
  readonly #walls = new WallWatch();
  readonly #balance = new ImbalanceWatch();
  /** What the balance's watch was last started over for (`#book`): the walls' warm-up while it counts their books, its own otherwise. */
  #balanceKey = '';
  /** When the balance last started over (`#balanceKey` changed): it only watches for ten seconds after, whichever books it counts. */
  #balanceSince = 0;
  /**
   * The balance's own warm-up while it counts other books than the walls (the two book panes' Venues: book-markets.ts): what its books are,
   * when it started (ten seconds of only watching, as the walls'), the last look (one more than ten seconds later starts it over) and how many
   * times it has started.
   */
  #own: { context: string; start: number; last: number } | null = null;
  #ownStarts = 0;
  #lastBook = 0; #lastBar = 0; #lastOi = 0;
  /** Which market and timeframe the candles (and the open-interest bars) being watched belong to: another one starts from scratch. */
  #barKey = ''; #oiKey = '';
  #timer: number | undefined;
  /** The depth sound: its minutes, what they were loaded for, and where the next question starts (the end of the last one asked). */
  readonly #depth = new DepthWatch();
  #depthKey = ''; #depthTo = 0; #depthBusy = false; #depthWait = 0; #depthGen = 0;
  /** Hours of the recorded history came in late: the depth sound's hours are read again (its usual balance was worked out without them). */
  lateHours(): void { this.#depthKey = ''; this.#depthGen++; }
  /** For the Sounds panel: complete minutes the depth sound holds, and whether it is still loading the hours before. Null while it is off. */
  depthState: { minutes: number; loading: boolean } | null = null;
  /** RTB: footprint signal alerts, ticked with the panel alerts (their loader and detector frame live in footprint/signals/alerts.ts). */
  footprint: { tick(now: number): void; sleep?(): void; lateHours?(): void } | null = null;
  onChange: () => void = () => {};

  /**
   * `ensure` asks for the flow history of instruments from a time on (the page's `ensureFlow`): the sum over a whole candle needs the whole
   * of it, and the flow column that normally asks for history may be hidden. Without it only what the flow book already holds can be summed.
   * `columns` reads the recording for the depth sound; without it that sound never starts.
   */
  constructor(private host: AlertsHost, private flow: FlowBook, private player: Player, private clock: () => number = Date.now, private ensure?: (ids: readonly string[], from: number) => void, private columns?: ColumnsReader) {}

  start(): void { if (this.#timer === undefined) this.#timer = window.setInterval(() => this.tick(this.clock()), 1000); }
  stop(): void { if (this.#timer !== undefined) window.clearInterval(this.#timer); this.#timer = undefined; }

  /** One look at everything (every second); `now` is the clock, so a test steps it. */
  tick(now: number): void {
    if (replaying()) { footprintAlertsTick(this, now); return; }
    this.#flow(now); this.#book(now); this.#bars(now); this.#depthPane(now); this.#oi(now);
    footprintAlertsTick(this, now); // RTB: footprint signal alerts run last, so they never take a sound slot from another panel
  }
  get #s(): AppState { return this.host.state; }

  /** Where alerts are sent besides a sound (Notify; main.ts sets it). Without it, or with Notify off, every alert is a sound as before. */
  out: AlertOut | null = null;
  /** Rows a members' feature adds to the Sounds panel, before its Recent (inner/argus-notice.ts); nobody else has any. */
  more: MoreRows | null = null;
  /** Whether this tab sends an alert of this panel through Notify: then it is looked for even while Sounds is off. */
  #sends(panel: AlertPanel): boolean { return this.out?.sends(panel) === true; }

  /** `size`: what the words name (`AlertSize`), worked out only for an alert that is listed or handed to Notify (its coins can take a pass over a candle's seconds). */
  #fire(now: number, panel: AlertPanel, kind: AlertKind, side: 'buy' | 'sell' | null, text: string, key: string, cooldownMs: number, notes = alertNotes(kind, side, this.#s.sounds.volume), size?: () => AlertSize): Fired {
    const none: Fired = { heard: false, sent: null };
    const hear = this.#s.sounds.on, send = this.#sends(panel);
    if (!hear && !send) return none;
    if (!this.#cool.take(key, now, cooldownMs)) return none;
    // The cap is the ear's: four sounds in ten seconds at most. A message has limits of its own (notify/delivery.ts), so a burst of sounds never
    // keeps a bell's message from going out. An alert with no sound (a script's `sound=none`) is only listed: there was nothing to hear.
    const heard = hear && this.#cap.allow(now) ? (notes.length ? this.player.play(notes) : true) : null;
    // What the words name, worked out only for an alert that is listed or handed to Notify: a message says its size in the page's units, as
    // the Recent list does (`alertText`; in dollars that is `text`). A message is never written again, so where the coins were not known when
    // it fired (a second that moved without a price) it says the dollars it fired with, not the list's dash.
    const entry: AlertEntry = { at: now, panel, kind, side, text, audible: heard ?? true, sent: 0 };
    if (size && (heard !== null || send)) entry.size = size();
    const said = entry.size && !Number.isFinite(entry.size.coins) ? text : alertText(entry);
    const sent = send ? this.out!.deliver(panel, said, key, now) : null;
    // Nothing played and nothing sent. A bell's cool-down is given back, so its next crossing is not silenced for one that told nobody, and Argus's; a
    // panel's stays taken, as it always was (it is looked for again every second, and would sound late).
    if (heard === null && !sent) { if (panel === 'drawing' || panel === 'argus') this.#cool.release(key, now); return none; }
    entry.sent = sent?.channels ?? 0;
    this.log.push(entry);
    if (this.log.length > 100) this.log.splice(0, this.log.length - 100);
    this.onChange();
    return { heard: heard === true, sent };
  }

  // ---- Flow ----------------------------------------------------------------------------------------------------------------------

  #flow(now: number): void {
    const s = this.#s, rule = s.sounds.panels.flow;
    // Bursts are marked on the column whether or not they sound, so they are looked for while the column shows its marks or the rule is on.
    if (!(s.show.cvd && s.cvd.bursts) && !rule.burst) return;
    const nowSec = Math.floor(now / 1000);
    for (const id of flowIds(s, this.flow.ids)) {
      const series = this.flow.get(id); if (!series || (this.recovered.get(id) ?? 0) > now - 12_000) continue;
      const found = burst(series, nowSec, { windowSec: 10, baselineSec: 1_800, k: rule.sensitivity, minUsd: scaledUsd(rule.usd) });
      if (!found || series.span!.last < nowSec - 2) continue;
      if (this.bursts.some(b => b.id === id && now - b.t < FLOW_COOLDOWN_MS)) continue;
      const kind = kindOf(s.markets, id) === 'spot' ? 'spot' : 'perp', family = familyKey(venueOfInstrument(id));
      this.bursts.push({ ...found, t: now, id, family, kind });
      if (this.bursts.length > MAX_BURSTS) this.bursts.splice(0, this.bursts.length - MAX_BURSTS);
      if (rule.burst) {
        // The sentence as it fires (in dollars), and what it names for the Recent list: the burst's delta, in coins too (units.ts).
        const words = (delta: string): string => t('{venue} {kind}: {delta} of taker flow in 10 s', { venue: venueLabel(id), kind: kind === 'spot' ? t('spot') : t('perp'), delta });
        this.#fire(now, 'flow', 'flow-burst', found.delta > 0 ? 'buy' : 'sell', words(signedUsd(found.delta)), `flow:${id}`, FLOW_COOLDOWN_MS, undefined,
          () => ({ usd: found.delta, coins: windowCoinDelta(series, nowSec - found.windowSec + 1, nowSec), signed: true, words }));
      }
      this.onChange();
    }
  }

  // ---- The book: walls and the balance ---------------------------------------------------------------------------------------------

  #book(now: number): void {
    if (now - this.#lastBook < BOOK_EVERY_MS) return;
    this.#lastBook = now;
    const s = this.#s, panels = s.sounds.panels, mark = s.mark.price;
    if (!panels.book.wall && !panels.depth.imbalance) { this.#walls.reset(); this.#own = null; return; }
    if (!s.levels || !(mark > 0) || now - s.levels.asOf > FRESH_MS) return;
    const active = new Set(activeIds(s)), bins = bookBins(s.levels, active, mark, 0.01);
    // The balance counts the books the Depth pane and the Liquidity Tracker add up (their Venues): the walls' (the venues switched on), or under
    // another choice its own, whatever the chips say (so a chip changing never starts it over). Its own starts over for another set of books,
    // another market or a gap, not for another grid step as the walls do: its totals do not depend on the bins' width.
    const same = s.bookMarkets === 'all', counted = same ? [] : bookIds(s);
    // The books the bins are made of, what each covers, and the market whose price centres them: when any changes (a venue chip, a venue that
    // dropped out of the feed, a book seeded again or whose coverage grew, another chart market) the walls start over, and the balance only
    // watches until they have warmed up again.
    const context = `${s.levels.books.filter(book => active.has(book.id)).map(book => book.epoch ? `${book.id}#${book.epoch}` : book.id).sort().join(',')}|${s.marketId}|${s.seriesInstrument}`;
    for (const signal of this.#walls.update(now, bins, mark, scaledUsd(panels.book.usd), context)) {
      if (!panels.book.wall) continue;
      const words = (size: string): string => `${signal.side === 'buy' ? t('Bid') : t('Ask')} ${signal.kind === 'appeared' ? t('wall appeared') : t('wall pulled')}: ${size}`;
      // In coins, its dollars over its price (the middle of its bin) as it fired.
      this.#fire(now, 'book', signal.kind === 'appeared' ? 'wall-appeared' : 'wall-pulled', signal.side, words(`$${usd(signal.usd)}`), `wall:${signal.side}:${signal.kind}`, WALL_COOLDOWN_MS, undefined,
        () => ({ usd: signal.usd, coins: coinsAt(signal.usd, signal.price), signed: false, words }));
    }
    // The balance starts over with the walls (another set of books or market, a gap), so a book found lopsided before says nothing now. Over
    // other books it has a warm-up of its own, by the walls' rules: another set of them or market, or a look more than ten seconds after the last.
    let key: string, warm: boolean, judged = bins;
    if (same) { this.#own = null; key = `walls:${this.#walls.starts}`; warm = !this.#walls.warming(now); }
    else {
      const own = new Set(counted), held = this.#own;
      const context = `${s.levels.books.filter(book => own.has(book.id)).map(book => book.epoch ? `${book.id}#${book.epoch}` : book.id).sort().join(',')}|${s.marketId}|${s.seriesInstrument}`;
      if (!held || held.context !== context || now - held.last > 10_000) { this.#own = { context, start: now, last: now }; this.#ownStarts++; }
      else held.last = now;
      key = `own:${this.#ownStarts}`; warm = now - this.#own!.start >= 10_000; judged = bookBins(s.levels, own, mark, 0.01);
    }
    // Any start over (another set of books: a Venues choice back to the walls' books too, whose warm-up may be long past) only watches for ten
    // seconds: a book found past the line then is the book as it was found, not news.
    if (key !== this.#balanceKey) { this.#balance.reset(); this.#balanceKey = key; this.#balanceSince = now; }
    const tip = this.#balance.update(imbalanceOf(judged), panels.depth.pct, warm && now - this.#balanceSince >= 10_000);
    if (tip && panels.depth.imbalance) this.#fire(now, 'depth', 'imbalance', tip, tip === 'buy' ? t('Bids outweigh asks within 1% of the price') : t('Asks outweigh bids within 1% of the price'), 'imbalance', IMBALANCE_COOLDOWN_MS);
  }

  // ---- Candle closes ---------------------------------------------------------------------------------------------------------------

  #bars(now: number): void {
    const s = this.#s, candles = s.candles, rule = s.sounds.panels.bars;
    if (candles.length < 2) return;
    const key = `${s.seriesInstrument || s.marketId}|${s.timeframe}`;
    if (key !== this.#barKey) { this.#barKey = key; this.#lastBar = 0; }
    const tf = TIMEFRAMES[s.timeframe] ?? 3_600_000, newest = candles[candles.length - 1]![0];
    const ids = flowIds(s, this.flow.ids);
    // The flow of the candle that is open is asked for now, so that when it closes the whole of it is here (with the flow column hidden nothing else asks).
    if (rule.delta && tf <= BAR_HISTORY_MAX_MS) this.ensure?.(ids, newest - BAR_LOOKBACK_MS);
    if (newest === this.#lastBar) return;
    const previous = this.#lastBar; this.#lastBar = newest;
    if (previous === 0 || !rule.delta) return;              // the first load is history
    const start = candles[candles.length - 2]![0], end = start + tf;
    // A fresh, continuous close: the bar that was the newest has just closed (not a candle that was loaded, not one that closed while the tab slept, not a gap in what is loaded).
    if (start !== previous || now - end > BAR_FRESH_MS || tf > BAR_HISTORY_MAX_MS) return;
    if (!this.#whole(ids, start, tf)) return;
    const startSec = Math.floor(start / 1000), endSec = Math.floor(end / 1000) - 1;
    let delta = 0;
    for (const id of ids) delta += this.flow.get(id)?.delta(startSec, endSec) ?? 0;
    if (Math.abs(delta) < scaledUsd(rule.usd)) return;
    const timeframe = s.timeframe, words = (d: string): string => t('{timeframe} candle closed with {delta} of net taker flow', { timeframe, delta: d });
    // In coins, each market's seconds over their own prices, added up as the dollars are (NaN where a second that moved has no price).
    const coins = (): number => { let sum = 0; for (const id of ids) { const series = this.flow.get(id); if (series) sum += windowCoinDelta(series, startSec, endSec); } return sum; };
    this.#fire(now, 'bars', 'bar-delta', delta > 0 ? 'buy' : 'sell', words(signedUsd(delta)), 'bar-delta', 1_000, undefined, () => ({ usd: delta, coins: coins(), signed: true, words }));
  }

  /**
   * Whether the flow book holds the whole of the candle from `start`, for every exchange that has flow in it: the history has been asked for
   * and has come, and each of them was recording when the candle began. An exchange whose flow starts later (it connected late, or was
   * switched on part-way through) is counted for only a part of the candle however full the others are, and a sum with part of an
   * exchange in it is not the candle's delta. The minutes asked for before the candle are what show an exchange that was recording and
   * only quiet at the start; one that moved nothing in the candle has nothing to miss.
   */
  #whole(ids: readonly string[], start: number, tf: number): boolean {
    if (!ids.length) return false;
    if (this.ensure && this.flow.missing(ids, start - BAR_LOOKBACK_MS).length) return false;
    const startSec = Math.floor(start / 1000), endSec = Math.floor((start + tf) / 1000) - 1, late = start + Math.min(MINUTE, tf / 20);
    for (const id of ids) {
      const series = this.flow.get(id);
      if (!series || !(series.gross(startSec, endSec) > 0)) continue;
      const first = series.span?.first;
      if (first === undefined || first * 1000 > late) return false;
    }
    return true;
  }

  // ---- The Depth pane: an extreme balance -------------------------------------------------------------------------------------------

  /**
   * Reads the recording a minute at a time, once each minute has been committed, and judges it against the hours before (`DepthWatch`).
   * Those hours are loaded an hour per question when the sound starts, or when the instruments, the band or the hours change, and judged
   * on the way (silently: they are history); only a fresh minute sounds. Nothing is read while the sound is off.
   */
  #depthPane(now: number): void {
    const s = this.#s, rule = s.sounds.panels.depthPane;
    // The sound is the order book's: while the Depth pane shows liquidation levels it is quiet (the switch keeps its setting). It reads the
    // recording only while it can be heard or Notify would send it.
    if (!(s.sounds.on || this.#sends('depthPane')) || !rule.extreme || !this.columns || resolveDepthSource(s.depthSource) === 'liq') {
      if (this.#depthKey) { this.#depth.reset(); this.#depthKey = ''; this.depthState = null; }
      return;
    }
    // The markets from the market list, so a book that drops out is a gap (`DepthWatch` leaves such minutes out), not a reload of the hours: those
    // of the Depth pane's Venues (book-markets.ts), so the sound and the pane count the same books.
    const ids = bookMarketIds(s), key = `${ids.join(',')}|${rule.range}|${rule.hours}`;
    // No market to read (none chosen, or no chart market yet): nothing is loading, and the Sounds panel says nothing about it.
    if (!ids.length) { if (this.#depthKey) { this.#depth.reset(); this.#depthKey = ''; } this.depthState = null; return; }
    if (key !== this.#depthKey) { this.#depth.reset(); this.#depthKey = key; this.#depthTo = 0; this.#depthWait = 0; this.depthState = { minutes: 0, loading: true }; }
    if (this.#depthBusy || now < this.#depthWait || !ids.length) return;
    // Every minute before `settled` has been committed; the first question goes back the whole baseline, an hour at a time.
    const settled = Math.floor((now - DEPTH_SETTLE_MS) / MINUTE) * MINUTE, from = this.#depthTo || settled - rule.hours * HOUR;
    if (from >= settled) return;
    const to = Math.min(settled, from + HOUR), reader = this.columns, gen = this.#depthGen;
    this.#depthBusy = true;
    reader(ids, from, to).then(frame => {
      if (key !== this.#depthKey || gen !== this.#depthGen) return;
      const minutes = depthMinutes(frame, from, to, rule.range);
      // Everything the first of these minutes is judged against stays until they all have been; only then are the older ones forgotten.
      this.#depth.add(minutes, from - rule.hours * HOUR);
      this.#depthTo = to;
      // Every minute goes through the watch in order, the hours loaded at the start and those caught up after a pause too, so it re-arms
      // where the balance came back to its usual; only a fresh minute sounds, and only while the rule is still on and no replay has
      // begun since the question was asked (the answer can come after either).
      try {
        for (const m of minutes) {
          const signal = this.#depth.judge(m.t, rule);
          if (!signal || this.clock() - (m.t + MINUTE) > DEPTH_FRESH_MS || replaying() || !this.#s.sounds.panels.depthPane.extreme || resolveDepthSource(this.#s.depthSource) === 'liq') continue;
          const change = (v: number, usual: number): string => usual > 0 ? `${v >= usual ? '+' : '-'}${Math.round(Math.abs(v / usual - 1) * 100)}%` : '–';
          const values = { range: `${Math.round(rule.range * 1_000) / 10}%`, pct: String(rule.pct), hours: String(rule.hours), bids: change(signal.bid, signal.usualBid), asks: change(signal.ask, signal.usualAsk) };
          this.#fire(this.clock(), 'depthPane', 'depth-extreme', signal.side, signal.side === 'buy'
            ? t('Bids outweigh asks within {range} more than in {pct} % of the last {hours} h; bids {bids}, asks {asks} against usual', values)
            : t('Asks outweigh bids within {range} more than in {pct} % of the last {hours} h; bids {bids}, asks {asks} against usual', values), 'depth-extreme', DEPTH_COOLDOWN_MS);
        }
      } finally {
        // Whatever happened above, the watch keeps only what the next minute is judged against.
        this.#depth.forget(to - rule.hours * HOUR - MINUTE);
        this.depthState = { minutes: this.#depth.size, loading: to < settled };
      }
      this.onChange();
    }, () => { if (key === this.#depthKey) this.#depthWait = this.clock() + 30_000; }).finally(() => { this.#depthBusy = false; });
  }

  #oi(now: number): void {
    const s = this.#s, bars = s.oi;
    if (bars.length < 14) return;
    const key = `${s.oiInstrument}|${s.oiParts.map(part => part.id).join(',')}|${s.timeframe}`;
    if (key !== this.#oiKey) { this.#oiKey = key; this.#lastOi = 0; }
    const newest = bars[bars.length - 1]![0];
    if (newest === this.#lastOi) return;
    const previous = this.#lastOi; this.#lastOi = newest;
    if (previous === 0 || !s.sounds.panels.oi.jump || !s.highlight.on) return;
    const tf = TIMEFRAMES[s.timeframe] ?? 3_600_000, closed = bars.length - 2;
    if (bars[closed]![0] !== previous || now - (previous + tf) > BAR_FRESH_MS) return;           // a fresh, continuous close, as for the flow
    // The change as the OI pane counts it (venues added together: each its own), so the alert sounds for what the pane flags.
    const change = oiChangeByTime(bars, s.oiParts, tf), changes = Float64Array.from(bars, bar => Math.abs(change.get(bar[0]) ?? 0));
    if (anomalies(changes, s.highlight).flag[closed] !== 1) return;
    this.#fire(now, 'oi', 'oi-jump', null, t('Open interest changed unusually in the candle that just closed'), 'oi-jump', 1_000);
  }

  /** Play a sample of a panel's alert (the Test buttons): works with sounds off, so a person can hear what the rule would sound like. */
  /**
   * A script's alert (`alert(...)` in a script that is on, made new by the Scripts pane): under the same Sounds switch, cap and list as the
   * panels' alerts, with a cool-down of its own per call of `alert` in the script (`key`).
   */
  script(now: number, text: string, sound: Parameters<typeof scriptNotes>[0], key: string): void {
    if (replaying()) return;
    this.#fire(now, 'script', 'script', null, text, `script:${key}`, SCRIPT_COOLDOWN_MS, scriptNotes(sound, this.#s.sounds.volume));
  }

  /** RTB: one alert of a footprint signal, under the same Sounds switch, cap, Recent list and Notify as the panels' alerts. */
  footprintAlert(now: number, kind: AlertKind, side: 'buy' | 'sell' | null, text: string, key: string, size?: () => AlertSize): void {
    if (replaying()) return;
    this.#fire(now, 'footprint', kind, side, text, key, 0, undefined, size);
  }

  /** A level drawn on the map with its alert on was reached (draw/controller.ts): the chime, under the same Sounds switch, cap and list. */
  /**
   * Whether it reached the person: heard here, or sent on a channel by this tab. While Notify sends bells, only the tab that sends them answers
   * yes (when a channel sent it, or it was heard there): another tab that only heard it leaves the bell on, or the phone could miss it when
   * that tab switched it off first (draw/controller.ts `markMoved`).
   */
  drawing(now: number, text: string, key: string): Promise<boolean> {
    if (replaying()) return Promise.resolve(false);
    const fired = this.#fire(now, 'drawing', 'script', null, text, `drawing:${key}`, LEVEL_COOLDOWN_MS, scriptNotes('chime', this.#s.sounds.volume));
    if (this.out?.wants('drawing') && !this.out.sends('drawing')) return Promise.resolve(false);
    if (fired.heard) return Promise.resolve(true);
    if (!fired.sent) return Promise.resolve(false);
    // Every channel failed and nothing was heard: the cool-down is given back, so the next crossing tries again.
    return fired.sent.done.then(ok => { if (!ok) this.#cool.release(`drawing:${key}`, now); return ok; });
  }

  /** Argus warns (inner/argus-notice.ts, which says when, and whether that is wanted at all): its own sound, under the same switch, cap and list. Whether the person was told, as for a bell (`drawing`): where another tab sends, that one answers. */
  argus(now: number, text: string, key: string, once: number): boolean {
    if (replaying()) return false;
    const fired = this.#fire(now, 'argus', 'argus', null, text, `argus:${key}`, once);
    return (fired.heard || fired.sent !== null) && !(this.out?.wants('argus') && !this.out.sends('argus'));
  }

  /** An alert's words as the Recent list writes them now (`alertText`: the sizes it kept when it fired, in the page's units). */
  text(e: AlertEntry): string { return alertText(e); }

  test(kind: AlertKind, side: 'buy' | 'sell' | null = 'buy'): void {
    void this.player.unlock().then(() => { this.player.play(alertNotes(kind, side, this.#s.sounds.volume), true); });
  }
}
