// RTB: footprint signal alerts (T21, S19/S20): one alert for a candle and kind at its close once fully recorded and
// settled, reading the same detectors and settings as the marks, and loading their bars only while a switch is on.
import type { AppState } from '../../store.ts';
import type { Bar } from '../types.ts';
import { FOOTPRINT_SETTLE_MS, FOOTPRINT_REFRESH_MS, FootprintData, type FootprintLoad } from '../../panes/footprint.ts';
import { TIMEFRAMES } from '../../hub.ts';
import { candleExact, type SignalContext } from './common.ts';
import { exhaustionOfDetailed, type ExhaustionBandFigures } from './exhaustion.ts';
import { unusualOf, unusualCanJudge, unusualLoadFrom } from './unusual.ts';
import { ensureOwnPrints, ownPrintsFor, rememberPrintsHub, type HubPrintsLike } from './print-windows.ts';
import { signalRowStep, fallbackSignalRowStep } from '../signal-row-step.ts';
import { bigOrdersOf, type BigOrderLike, type BigOrderSide } from './big-orders.ts';
import { signalFineStep } from '../signal-fine.ts';
import { footprintFineAt } from '../grouping.ts';
import { signalMinOrderUsd } from '../signal-settings.ts';
import { scaledUsd, currentCoin } from '../../coin.ts';
import { BAR_FRESH_MS, type AlertSize } from '../../sound/alerts.ts';
import { replaying } from '../../replay/clock.ts';
import { price as fmtPrice } from '../../format.ts';
import { amount, figure, inCoins } from '../../units.ts';
import { t, tc, tn } from '../../i18n.ts';
import { withFootprintDeadline } from '../signal-load.ts';
import { FOOTPRINT_SLEEP_GAP_MS } from '../signal-tick.ts';
/** A pending candle stays judgeable at least this long after settlement while its own slow request is out (item 3). */
export const FOOTPRINT_PENDING_STALE_MS = 120_000;

export type FootprintAlertKind = 'exhaustion' | 'unusual' | 'orders';
export const FOOTPRINT_ALERT_KINDS: readonly FootprintAlertKind[] = Object.freeze(['exhaustion', 'unusual', 'orders']);
/** A large order as the print book holds it (the detector only reads the price and size fields). */
export interface AlertPrint extends BigOrderLike { id?: string }
/** The print source the orders alert reads: the page's shared print book and the coverage of its live window. */
export interface FootprintAlertPrints {
  book: () => { readonly items: readonly AlertPrint[]; readonly version: number; readonly whole?: number };
  revision: () => number | string;
  printsFrom: (from: number, to: number) => number;
  printsWithin: (from: number, to: number) => number;
}
export interface FootprintAlertOut {
  kind: FootprintAlertKind;
  at: number;
  side: 'buy' | 'sell' | null;
  text: string;
  key: string;
  size: AlertSize;
}
export interface FootprintAlertDeps {
  state: () => AppState;
  /** When the page opened: a candle that closed before this never alerts (a reload is a new page). */
  startedAt?: number;
  coin?: () => string;
  markets: (state: AppState) => string[];
  load: FootprintLoad;
  /** The marks' row step for unusual cells and large orders (default: the one the map publishes, else the engine's own fallback). */
  rowStep?: (state: AppState) => number;
  prints?: FootprintAlertPrints | null;
  /** The page's Hub, remembered when the alerts are made (main.ts's marked line) so the alert's own print loader knows it before the map's first frame. */
  hub?: HubPrintsLike;
  /** Whether this tab can hear or send the alert (Sounds on, or Notify wants and this tab sends the panel). */
  canRun?: () => boolean;
  sourceNow?: () => number;
  fire: (alert: FootprintAlertOut) => void;
}

const KIND_LABEL: Record<FootprintAlertKind, () => string> = {
  exhaustion: () => t('Exhaustion at the extremes'),
  unusual: () => t('Unusual cells'),
  orders: () => t('Large orders in their cell'),
};

const unitOf = (coin: string): string => inCoins() ? coin : 'USD';
const toUnits = (usd: number, price: number): number => inCoins() ? (price > 0 ? usd / price : 0) : usd;

interface ExhaustionSide { side: 'high' | 'low'; price: number; bands: number[]; coins: number[] }
function buildExhaustionText(coin: string, tf: string, sides: readonly ExhaustionSide[], step: number): string {
  const header = t('{label} · {coin} {timeframe}', { label: KIND_LABEL.exhaustion(), coin, timeframe: tf });
  const pieces = sides.map(({ side, price, bands, coins }) => {
    const values = (inCoins() ? coins : bands).map(v => figure(Number.isFinite(v) ? v : Number.NaN)).join(' → ');
    return t('{side} {price}: {values} {unit}', { side: side === 'high' ? tc('high', 'footprint extreme') : tc('low', 'footprint extreme'), price: fmtPrice(price, step), values, unit: unitOf(coin) });
  });
  return `${header} · ${pieces.join(' · ')}`;
}
interface UnusualFigure { volume: number; threshold: number; sigma: number; price: number; count: number }
function buildUnusualText(coin: string, tf: string, f: UnusualFigure, step: number): string {
  const header = t('{label} · {coin} {timeframe}', { label: KIND_LABEL.unusual(), coin, timeframe: tf });
  // A flat baseline has no sigma: it is left out rather than printed as 0σ.
  const price = fmtPrice(f.price, step), volume = amount(toUnits(f.volume, f.price)), threshold = amount(toUnits(f.threshold, f.price));
  const params: Record<string, string> = { price, volume, threshold };
  if (f.sigma > 0) params.sigma = f.sigma.toFixed(1);
  const body = f.sigma > 0
    ? tn(f.count, '{price}: volume {volume} against threshold {threshold} ({sigma}σ) · marked {n}', '{price}: volume {volume} against threshold {threshold} ({sigma}σ) · marked {n}', params)
    : tn(f.count, '{price}: volume {volume} against threshold {threshold} · marked {n}', '{price}: volume {volume} against threshold {threshold} · marked {n}', params);
  return `${header} · ${body}`;
}
interface OrderFigure { price: number; buy?: BigOrderSide; sell?: BigOrderSide; cut: boolean; trimmed: boolean; uncovered: boolean }
function buildOrdersCutText(coin: string, tf: string): string {
  return `${t('{label} · {coin} {timeframe}', { label: KIND_LABEL.orders(), coin, timeframe: tf })} · ${t('Not complete: the answer was cut at 5,000 orders')}`;
}
function buildOrdersText(coin: string, tf: string, f: OrderFigure, step: number): string {
  const parts: string[] = [];
  if (f.buy && f.buy.count > 0) parts.push(tn(f.buy.count, 'bought {n} order, {sum} total, largest {largest}', 'bought {n} orders, {sum} total, largest {largest}', { sum: amount(toUnits(f.buy.sum, f.price)), largest: amount(toUnits(f.buy.largest, f.price)) }));
  if (f.sell && f.sell.count > 0) parts.push(tn(f.sell.count, 'sold {n} order, {sum} total, largest {largest}', 'sold {n} orders, {sum} total, largest {largest}', { sum: amount(toUnits(f.sell.sum, f.price)), largest: amount(toUnits(f.sell.largest, f.price)) }));
  const text = t('{label} · {coin} {timeframe} · {price} · {parts}', { label: KIND_LABEL.orders(), coin, timeframe: tf, price: fmtPrice(f.price, step), parts: parts.join(' · ') });
  if (f.cut) return `${text} · ${t('Not complete: the answer was cut at 5,000 orders')}`;
  if (f.trimmed) return `${text} · ${t('Not complete: the page let its smallest orders go to make room')}`;
  return f.uncovered ? `${text} · ${t('Not complete: coverage does not reach this candle or the chosen order size')}` : text;
}

/**
 * The alerts of one page: checks the latest settled candle of the chart's timeframe once it is fully recorded, reads the
 * footprint detectors on the rows the marks judge (exhaustion on its fixed fine step), and fires through `Alerts.footprintAlert` (Sounds, Recent list,
 * Notify and its one-tab lock). Bars load only while a switch is on and a candle has settled; nothing is loaded while off.
 */
interface PendingCandle {
  t: number;
  settleAt: number;
  expiresAt: number;
  /** The row step read once for this candle (JD-A-102); a fallback may give way once to a map step published while loading. */
  pick: { step: number; map: boolean } | null;
}

/**
 * The alerts of one page: checks settled candles of the chart's timeframe once fully recorded, keeping a short queue of
 * pending candles (throttled tabs, JD-B-104), reads the footprint detectors on the rows the marks judge (exhaustion on its
 * fixed fine step), and fires through `Alerts.footprintAlert` (Sounds, Recent list, Notify and its one-tab lock). Bars load
 * only while a switch is on and a candle has settled; nothing is loaded while off.
 */
export class FootprintAlerts {
  /** The fixed fine load (exhaustion) and the drawn rows (unusual cells, large orders), as the marks read them. */
  readonly data = new FootprintData();
  readonly rows = new FootprintData();
  #rowsStep = 0;
  /** Pending candles, oldest first, each with its own step, freshness and answer wake-up. */
  readonly #pending: PendingCandle[] = [];
  /** Candles covered but not exact yet are asked again after this pause while fresh (JD-A-103). */
  readonly #retryAt = new Map<string, number>();
  #lastNow: number | null = null;
  #lastGapMs = 0;
  #lastTickSourceNow: number | null = null;
  #prevTickSourceNow: number | null = null;
  /** The first tick after a real sleep allows only a candle settling at that exact instant, never one from during the sleep. */
  #afterSleep = false;
  #wakeQueued: number | null = null;
  readonly #load: FootprintLoad;
  readonly #deps: FootprintAlertDeps;
  /** The source-clock settlement time from which each kind's candles alert, and whether they must also have closed after it. */
  readonly #armed: Record<FootprintAlertKind, { at: number; close: boolean }> = {
    exhaustion: { at: Infinity, close: false }, unusual: { at: Infinity, close: false }, orders: { at: Infinity, close: false },
  };
  readonly #wasOn: Record<FootprintAlertKind, boolean> = { exhaustion: false, unusual: false, orders: false };
  readonly #handled = new Set<string>();
  #context = '';
  #running = false;
  #initialDone = false;
  #ran = false;
  /** The page's opening on the source's clock: a candle must close after it whatever re-arms. */
  #openedAt: number | null = null;

  constructor(deps: FootprintAlertDeps) {
    this.#deps = deps;
    this.#load = withFootprintDeadline(deps.load);
    if (deps.hub) rememberPrintsHub(deps.hub);
  }

  /** Late-recorded history came in: reload the bars for the next settled candle with them. */
  lateHours(): void { this.#drop(); }
  #drop(): void { this.data.clear(); this.rows.clear(); this.#retryAt.clear(); this.#pending.length = 0; }
  /** Ticks were not running (a sleeping or hidden tab): disarm; on return only candles that settle from then on alert. */
  sleep(): void {
    this.#stop();
    this.#lastNow = null; this.#lastGapMs = 0; this.#lastTickSourceNow = null; this.#prevTickSourceNow = null;
    this.#afterSleep = true;
    this.#wakeQueued = null;
  }
  #stop(markInitial = true): void {
    this.#running = false;
    this.#context = '';
    // Markets not yet arrived at the page's start do not lose the page's opening time; once active, any stop arms afresh.
    if (markInitial || this.#ran) this.#initialDone = true;
    for (const kind of FOOTPRINT_ALERT_KINDS) { this.#armed[kind] = { at: Infinity, close: false }; this.#wasOn[kind] = false; }
    this.#drop();
  }

  #handledKey(ctx: string, kind: FootprintAlertKind, t: number): string { return `${ctx}|${kind}|${t}`; }
  #mark(ctx: string, kind: FootprintAlertKind, t: number): void {
    const key = this.#handledKey(ctx, kind, t);
    this.#retryAt.delete(key);
    if (this.#handled.has(key)) return;
    this.#handled.add(key);
    if (this.#handled.size > 5000) { const first = this.#handled.values().next().value; if (first !== undefined) this.#handled.delete(first); }
  }
  #isHandled(ctx: string, kind: FootprintAlertKind, t: number): boolean { return this.#handled.has(this.#handledKey(ctx, kind, t)); }

  #emit(ctx: string, kind: FootprintAlertKind, t: number, now: number, alert: Omit<FootprintAlertOut, 'kind' | 'at' | 'key'>): void {
    this.#mark(ctx, kind, t);
    this.#deps.fire({ ...alert, kind, at: now, key: `${ctx}|${kind}|${t}` });
  }

  /** Any answer (bars, fine rows or prints) wakes the judge at once, so a throttled tab's minute-away timer loses nothing. */
  #wake(): void {
    if (!this.#running || this.#lastNow === null) return;
    const now = this.#lastNow, gap = this.#lastGapMs;
    if (this.#wakeQueued === now) return;
    this.#wakeQueued = now;
    queueMicrotask(() => {
      if (this.#wakeQueued === now) this.#wakeQueued = null;
      if (this.#running && this.#lastNow === now) this.tick(now, gap);
    });
  }

  /** `gapMs`: the real gap since the previous alert tick when it was a throttled tab (passed by `footprintAlertsTick`). */
  tick(now: number, gapMs = 0): void {
    const s = this.#deps.state();
    const sourceNow = this.#deps.sourceNow ? this.#deps.sourceNow() : now;
    const sameTick = this.#lastNow === now;
    let prevSourceNow = this.#prevTickSourceNow;
    let tickGap = this.#lastGapMs;
    if (!sameTick) {
      const elapsed = this.#lastTickSourceNow !== null ? Math.max(0, sourceNow - this.#lastTickSourceNow) : 0;
      const gap = gapMs > 0 ? gapMs : elapsed;
      if (this.#running && gap > FOOTPRINT_SLEEP_GAP_MS && !this.#afterSleep) {
        // A real sleep (minutes): disarm and miss what settled meanwhile (JD-B-104).
        this.#stop();
        this.#lastNow = now;
        this.#prevTickSourceNow = sourceNow;
        this.#lastTickSourceNow = sourceNow;
        this.#lastGapMs = 0;
        prevSourceNow = sourceNow;
        tickGap = 0;
        this.#afterSleep = true;
      } else {
        this.#prevTickSourceNow = this.#lastTickSourceNow;
        this.#lastTickSourceNow = sourceNow;
        this.#lastNow = now;
        this.#lastGapMs = gap > 0 ? gap : 0;
        prevSourceNow = this.#prevTickSourceNow;
        tickGap = this.#lastGapMs;
      }
    }
    const sw = s.sounds.panels.footprint;
    const active = FOOTPRINT_ALERT_KINDS.filter(k => sw?.[k] === true);
    const markets = this.#deps.markets(s);
    const can = this.#deps.canRun ? this.#deps.canRun() : true;
    const tf = s.timeframe, tfMs = TIMEFRAMES[tf] ?? 0;
    // Replay, no active switch, unable to run: ticks are not running. No market yet before the first run keeps the page's opening.
    if (replaying() || !active.length || !can || !(tfMs > 0)) { this.#stop(); return; }
    if (!markets.length) { this.#stop(this.#ran); return; }
    const coin = this.#deps.coin ? this.#deps.coin() : currentCoin().coin;
    const ctx = `${coin}|${markets.join(',')}|${tf}`;
    const entered = !this.#running || ctx !== this.#context;
    if (ctx !== this.#context) this.#drop();
    // The first tick of the page arms from when the page opened (moved onto the source's clock); every return from a
    // context that was not watched (another coin, market set or timeframe, replay, sounds off, sleep) arms from now.
    const pageStart = !this.#initialDone && !this.#running;
    const elapsed = Math.max(0, now - (this.#deps.startedAt ?? now - 0));
    const openedAt = this.#openedAt ?? (this.#openedAt = sourceNow - elapsed);
    this.#context = ctx; this.#running = true; this.#initialDone = true; this.#ran = true;
    for (const kind of FOOTPRINT_ALERT_KINDS) {
      if (!active.includes(kind)) { this.#wasOn[kind] = false; continue; }
      if (entered || !this.#wasOn[kind]) this.#armed[kind] = pageStart ? { at: sourceNow - elapsed, close: true } : { at: sourceNow, close: false };
      this.#wasOn[kind] = true;
    }

    if (!sameTick) {
      const afterSleep = this.#afterSleep;
      this.#afterSleep = false;
      if (Number.isFinite(tfMs) && tfMs > 0) {
        const maxAge = BAR_FRESH_MS + tickGap;
        const latest = Math.floor((sourceNow - tfMs - FOOTPRINT_SETTLE_MS) / tfMs) * tfMs;
        const fresh: PendingCandle[] = [];
        const prev = afterSleep ? sourceNow : prevSourceNow;
        if (Number.isFinite(latest)) {
          for (let t = latest, count = 0; count < 3; t -= tfMs) {
            const settleAt = t + tfMs + FOOTPRINT_SETTLE_MS;
            const age = sourceNow - settleAt;
            if (age < 0) break;
            const atWake = afterSleep && settleAt === sourceNow;
            const sincePrev = prev === null ? age <= BAR_FRESH_MS : settleAt > prev || atWake;
            if (!sincePrev) break;
            if (age > maxAge && !atWake) break;
            if (t + tfMs <= openedAt) break;
            if (!this.#pending.some(e => e.t === t)) fresh.unshift({ t, settleAt, expiresAt: settleAt + Math.max(FOOTPRINT_PENDING_STALE_MS, maxAge), pick: null });
            count++;
            if (atWake || (prev !== null && settleAt <= prev)) break;
            if (prev === null && age > BAR_FRESH_MS) break;
          }
        }
        this.#pending.push(...fresh);
        this.#pending.sort((a, b) => a.t - b.t);
      }
    }

    const minUsd = scaledUsd(signalMinOrderUsd(s.footprint));
    const alertMinUsd = scaledUsd(sw.minOrderUsd ?? 5_000_000);
    const prints = this.#deps.prints;

    // Candle exactness and what is loaded are judged on the source's clock, like the candle's own times.
    const exactAt = (data: FootprintData, from: number, t: number): { bar: Bar; ctx: SignalContext } | null => {
      if (!data.covers(from, t + tfMs)) return null;
      const bar = data.bars.get(t);
      const signalCtx: SignalContext = { step: data.step, tfMs, now: sourceNow, sourceNow, replay: false };
      if (!bar || !(data.step > 0) || !candleExact(bar, signalCtx)) return null;
      return { bar, ctx: signalCtx };
    };
    const load = (data: FootprintData, from: number, t: number, step: number): boolean => {
      data.ensure(markets.join(','), tf, { t0: from, t1: t + tfMs, p0: 0, p1: 1 }, step, this.#load, () => this.#wake(), [], sourceNow);
      // Keep only the bars this alert still needs (baseline plus margin); older ones are let go.
      let pruned = false;
      for (const key of [...data.bars.keys()]) if (key < from - 2 * tfMs) { data.bars.delete(key); pruned = true; }
      if (pruned) data.version++;
      return data.covers(from, t + tfMs);
    };

    // Judge pending candles in order, one head at a time; an answer or arrival wakes this loop again.
    while (this.#pending.length) {
      const entry = this.#pending[0]!;
      const t = entry.t, settleAt = entry.settleAt;
      if (sourceNow > entry.expiresAt) {
        for (const kind of FOOTPRINT_ALERT_KINDS) this.#mark(ctx, kind, t);
        this.#pending.shift();
        continue;
      }
      const need: FootprintAlertKind[] = [];
      for (const kind of active) {
        if (this.#isHandled(ctx, kind, t)) continue;
        const arm = this.#armed[kind];
        // Only a candle that settles while the alerts are active and watched alerts (a page open before the close, at start).
        // And a candle that closed before the page opened never alerts, even after another context re-arms.
        if (settleAt < arm.at || (arm.close && !(t + tfMs > arm.at)) || !(t + tfMs > openedAt)) { this.#mark(ctx, kind, t); continue; }
        if ((kind === 'unusual' && !unusualCanJudge(tfMs)) || (kind === 'orders' && !prints)) { this.#mark(ctx, kind, t); continue; }
        need.push(kind);
      }
      if (!need.length) { this.#pending.shift(); continue; }

      // Orders: the alert's own candle window (private rows), never the hub's book or windows.
      if (need.includes('orders') && prints) {
        ensureOwnPrints(prints.book(), Math.floor(t), Math.ceil(t + tfMs), minUsd, markets, alertMinUsd, () => this.#wake());
      }

      let fineReady = false, rowsReady = false, rowsFrom = t;
      if (need.includes('exhaustion')) {
        const retryKey = this.#handledKey(ctx, 'exhaustion', t), due = this.#retryAt.get(retryKey);
        if (due !== undefined && sourceNow >= due) { this.data.forget(); this.#retryAt.delete(retryKey); }
        const fine = this.data.fine > 0 ? this.data.fine : footprintFineAt(s.mark.price);
        fineReady = load(this.data, t, t, signalFineStep(tfMs, fine, s.mark.price));
      }
      if (need.some(k => k !== 'exhaustion')) {
        const rowKinds = need.filter(k => k !== 'exhaustion');
        const due = rowKinds.some(k => { const d = this.#retryAt.get(this.#handledKey(ctx, k, t)); return d !== undefined && sourceNow >= d; });
        if (due) { this.rows.forget(); for (const k of rowKinds) this.#retryAt.delete(this.#handledKey(ctx, k, t)); }
        // The step is read once for this candle at its settlement and kept until it is judged (JD-A-102); only a fallback
        // (no map step yet) gives way once to a map step published while the load is out.
        const publishedNow = this.#deps.rowStep ? this.#deps.rowStep(s) : signalRowStep(s);
        let pick = entry.pick;
        if (pick && pick.step > 0 && !pick.map && publishedNow > 0) pick = { step: publishedNow, map: true };
        if (!pick || !(pick.step > 0)) {
          const step = publishedNow > 0 || this.#deps.rowStep ? publishedNow : fallbackSignalRowStep(s, coin);
          pick = step > 0 ? { step, map: publishedNow > 0 || !!this.#deps.rowStep } : null;
        }
        entry.pick = pick;
        const step = pick ? pick.step : 0;
        if (step > 0) {
          // Another set of rows (or the map step taking over the fallback): those held are not judged in its place.
          if (step !== this.#rowsStep) { this.rows.clear(); this.#rowsStep = step; }
          if (need.includes('unusual')) rowsFrom = unusualLoadFrom(t, tfMs);
          rowsReady = load(this.rows, rowsFrom, t, step);
        }
      }

      let waiting = false;
      for (const kind of need) {
        if (this.#isHandled(ctx, kind, t)) continue;
        const data = kind === 'exhaustion' ? this.data : this.rows;
        if (!(kind === 'exhaustion' ? fineReady : rowsReady)) { waiting = true; continue; }
        const found = exactAt(data, kind === 'unusual' ? rowsFrom : t, t);
        if (!found) {
          // Covered but not exact yet (its last minute not in the first answer): while fresh, do not mark it handled;
          // ask again after a pause and judge it when exact (JD-A-103).
          const from = kind === 'unusual' ? rowsFrom : t, bar = data.bars.get(t);
          const incomplete = data.covers(from, t + tfMs) && !!bar && data.step > 0 && !candleExact(bar, { tfMs, now: sourceNow, sourceNow });
          if (incomplete && sourceNow <= entry.expiresAt) {
            const rk = this.#handledKey(ctx, kind, t);
            if (!this.#retryAt.has(rk)) this.#retryAt.set(rk, sourceNow + FOOTPRINT_REFRESH_MS);
            waiting = true;
            continue;
          }
          this.#mark(ctx, kind, t); continue;
        }
        const { bar, ctx: signalCtx } = found;
        if (kind === 'exhaustion') {
          const { result, detail } = exhaustionOfDetailed(bar, signalCtx, {});
          if (result.exact && result.judged && (result.high || result.low)) {
            const sides: ExhaustionSide[] = [];
            const add = (side: 'high' | 'low', figures: ExhaustionBandFigures | null): void => {
              const rows = side === 'high' ? result.high?.rows : result.low?.rows;
              if (!rows?.length) return;
              const extreme = rows[rows.length - 1]!;
              const price = extreme.low + this.data.step / 2;
              const bands = figures?.bands ?? rows.map(r => r.aggressor);
              const coins = figures?.coins ?? bands.map(v => price > 0 ? v / price : 0);
              sides.push({ side, price, bands, coins });
            };
            add('high', detail.high); add('low', detail.low);
            if (sides.length) {
              const usd = sides.reduce((sum, x) => sum + x.bands.reduce((a, b) => a + b, 0), 0);
              const coins = sides.reduce((sum, x) => sum + x.coins.reduce((a, b) => a + b, 0), 0);
              const text = buildExhaustionText(coin, tf, sides, this.data.step);
              const size: AlertSize = { usd, coins: Number.isFinite(coins) ? coins : 0, signed: false, words: () => buildExhaustionText(coin, tf, sides, this.data.step) };
              this.#emit(ctx, kind, t, now, { side: null, text, size });
            }
          }
          this.#mark(ctx, kind, t);
        } else if (kind === 'unusual') {
          const result = unusualOf(bar, data.bars.values(), signalCtx, {});
          if (result?.exact && result.cells.length) {
            const top = [...result.cells].sort((a, b) => b.sigma - a.sigma || b.volume - a.volume || a.low - b.low)[0]!;
            const price = top.low + data.step / 2;
            const fig: UnusualFigure = { volume: top.volume, threshold: top.threshold, sigma: top.sigma, price, count: result.cells.length };
            const text = buildUnusualText(coin, tf, fig, data.step);
            const coins = toUnits(top.volume, price);
            const size: AlertSize = { usd: top.volume, coins: Number.isFinite(coins) ? coins : 0, signed: false, words: () => buildUnusualText(coin, tf, fig, data.step) };
            this.#emit(ctx, kind, t, now, { side: null, text, size });
          }
          this.#mark(ctx, kind, t);
        } else {
          const printsDeps = this.#deps.prints!;
          const book = printsDeps.book();
          // The alert's own private rows for this candle; the hub's book, floors and windows are never read or touched here.
          const from = Math.floor(t), to = Math.ceil(t + tfMs);
          ensureOwnPrints(book, from, to, minUsd, markets, alertMinUsd, () => this.#wake());
          const own = ownPrintsFor(book, from, to, minUsd, markets);
          if (!own) { waiting = true; continue; } // its own window is not in yet: wait while the candle is still fresh
          let cut = false, trimmed = false, uncovered = false;
          const effectiveFloor = own.floor + (own.cut ? 0.01 : 0);
          if (effectiveFloor > minUsd + 1e-9) { if (own.cut) cut = true; else uncovered = true; }
          const ids = new Set(markets);
          const rows: AlertPrint[] = [];
          for (const p of own.rows) if (p && p.id !== undefined && ids.has(p.id) && p.t >= t && p.t < t + tfMs) rows.push(p);
          const result = bigOrdersOf(rows, bar, signalCtx, { minUsd, cut: cut || trimmed });
          const qualifying = result.exact ? result.markedRows.filter(r => Math.max(r.buy.largest, r.sell.largest) >= alertMinUsd - 1e-9) : [];
          if (result.exact && qualifying.length) {
            const top = [...qualifying].sort((a, b) => (b.buy.sum + b.sell.sum) - (a.buy.sum + a.sell.sum) || a.low - b.low)[0]!;
            // The side of the row the alert names, by its sums; even sides take neither.
            const side = top.buy.sum > top.sell.sum ? 'buy' : top.sell.sum > top.buy.sum ? 'sell' : null;
            const price = top.low + data.step / 2;
            const fig: OrderFigure = { price, buy: top.buy.count > 0 ? top.buy : undefined, sell: top.sell.count > 0 ? top.sell : undefined, cut, trimmed, uncovered };
            const text = buildOrdersText(coin, tf, fig, data.step);
            const usd = top.buy.sum + top.sell.sum;
            const coins = toUnits(usd, price);
            const size: AlertSize = { usd, coins: Number.isFinite(coins) ? coins : 0, signed: false, words: () => buildOrdersText(coin, tf, fig, data.step) };
            this.#emit(ctx, kind, t, now, { side, text, size });
          } else if (result.exact && cut && effectiveFloor > alertMinUsd + 1e-9) {
            // The cap may hide an order that would have alerted: told in Recent (and Notify), never silently (JD-A-104).
            const text = buildOrdersCutText(coin, tf);
            const size: AlertSize = { usd: 0, coins: 0, signed: false, words: () => text };
            this.#emit(ctx, kind, t, now, { side: null, text, size });
          }
          this.#mark(ctx, kind, t);
        }
      }
      if (waiting) break;
      const remains = active.some(kind => !this.#isHandled(ctx, kind, t));
      if (remains) break;
      this.#pending.shift();
    }
  }
}
