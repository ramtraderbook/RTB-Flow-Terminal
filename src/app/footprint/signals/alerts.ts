// RTB: footprint signal alerts (T21, S19/S20): one alert for a candle and kind at its close once fully recorded and
// settled, reading the same detectors and settings as the marks, and loading their bars only while a switch is on.
import type { AppState } from '../../store.ts';
import type { Bar } from '../types.ts';
import type { FootprintLoad } from '../../panes/footprint.ts';
import { FOOTPRINT_SETTLE_MS, FootprintData } from '../../panes/footprint.ts';
import { TIMEFRAMES } from '../../hub.ts';
import { candleExact, type SignalContext } from './common.ts';
import { exhaustionOfDetailed, type ExhaustionBandFigures } from './exhaustion.ts';
import { unusualOf, unusualCanJudge, unusualLoadFrom } from './unusual.ts';
import { signalRowStep } from '../signal-row-step.ts';
import { bigOrdersOf, type BigOrderLike, type BigOrderSide } from './big-orders.ts';
import { signalFineStep } from '../signal-fine.ts';
import { footprintFineAt } from '../grouping.ts';
import { signalMinOrderUsd } from '../signal-settings.ts';
import { scaledUsd, currentCoin } from '../../coin.ts';
import { BAR_FRESH_MS, type AlertSize } from '../../sound/alerts.ts';
import { replaying } from '../../replay/clock.ts';
import { price as fmtPrice } from '../../format.ts';
import { amount, figure, inCoins } from '../../units.ts';
import { t } from '../../i18n.ts';
import type { Bounds } from '../../view.ts';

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
  /** The marks' row step for unusual cells and large orders (default: the one the map publishes). */
  rowStep?: (state: AppState) => number;
  prints?: FootprintAlertPrints | null;
  ensurePrints?: (view: Bounds, minUsd: number) => void;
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
    return t('{side} {price}: {values} {unit}', { side: side === 'high' ? t('high') : t('low'), price: fmtPrice(price, step), values, unit: unitOf(coin) });
  });
  return `${header} · ${pieces.join(' · ')}`;
}
interface UnusualFigure { volume: number; threshold: number; sigma: number; price: number; count: number }
function buildUnusualText(coin: string, tf: string, f: UnusualFigure, step: number): string {
  const header = t('{label} · {coin} {timeframe}', { label: KIND_LABEL.unusual(), coin, timeframe: tf });
  const body = t('{price}: volume {volume} against threshold {threshold} ({sigma}σ) · marked {n}', {
    price: fmtPrice(f.price, step), volume: amount(toUnits(f.volume, f.price)), threshold: amount(toUnits(f.threshold, f.price)), sigma: f.sigma.toFixed(1), n: String(f.count),
  });
  return `${header} · ${body}`;
}
interface OrderFigure { price: number; buy?: BigOrderSide; sell?: BigOrderSide; cut: boolean; trimmed: boolean }
function buildOrdersText(coin: string, tf: string, f: OrderFigure, step: number): string {
  const parts: string[] = [];
  if (f.buy && f.buy.count > 0) parts.push(t('bought {n} orders, {sum} total, largest {largest}', { n: String(f.buy.count), sum: amount(toUnits(f.buy.sum, f.price)), largest: amount(toUnits(f.buy.largest, f.price)) }));
  if (f.sell && f.sell.count > 0) parts.push(t('sold {n} orders, {sum} total, largest {largest}', { n: String(f.sell.count), sum: amount(toUnits(f.sell.sum, f.price)), largest: amount(toUnits(f.sell.largest, f.price)) }));
  const text = t('{label} · {coin} {timeframe} · {price} · {parts}', { label: KIND_LABEL.orders(), coin, timeframe: tf, price: fmtPrice(f.price, step), parts: parts.join(' · ') });
  if (f.cut) return `${text} · ${t('Not complete: the answer was cut at 5,000 orders')}`;
  return f.trimmed ? `${text} · ${t('Not complete: the page let its smallest orders go to make room')}` : text;
}

/**
 * The alerts of one page: checks the latest settled candle of the chart's timeframe once it is fully recorded, reads the
 * footprint detectors on the rows the marks judge (exhaustion on its fixed fine step), and fires through `Alerts.footprintAlert` (Sounds, Recent list,
 * Notify and its one-tab lock). Bars load only while a switch is on and a candle has settled; nothing is loaded while off.
 */
export class FootprintAlerts {
  /** The fixed fine load (exhaustion) and the drawn rows (unusual cells, large orders), as the marks read them. */
  readonly data = new FootprintData();
  readonly rows = new FootprintData();
  #rowsStep = 0;
  readonly #deps: FootprintAlertDeps;
  readonly #startedAt: number;
  readonly #armed = new Map<FootprintAlertKind, Map<string, number>>();
  readonly #wasOn: Record<FootprintAlertKind, boolean> = { exhaustion: false, unusual: false, orders: false };
  readonly #handled = new Set<string>();
  #context = '';
  #wasRunning = false;
  #pausedAfterStart = false;

  constructor(deps: FootprintAlertDeps) {
    this.#deps = deps;
    this.#startedAt = deps.startedAt ?? Date.now();
  }

  /** Late-recorded history came in: reload the bars for the next settled candle with them. */
  lateHours(): void { this.#drop(); }
  #drop(): void { this.data.clear(); this.rows.clear(); }

  #handledKey(ctx: string, kind: FootprintAlertKind, t: number): string { return `${ctx}|${kind}|${t}`; }
  #mark(ctx: string, kind: FootprintAlertKind, t: number): void {
    const key = this.#handledKey(ctx, kind, t);
    if (this.#handled.has(key)) return;
    this.#handled.add(key);
    if (this.#handled.size > 5000) { const first = this.#handled.values().next().value; if (first !== undefined) this.#handled.delete(first); }
  }
  #isHandled(ctx: string, kind: FootprintAlertKind, t: number): boolean { return this.#handled.has(this.#handledKey(ctx, kind, t)); }

  #emit(ctx: string, kind: FootprintAlertKind, t: number, now: number, alert: Omit<FootprintAlertOut, 'kind' | 'at' | 'key'>): void {
    this.#mark(ctx, kind, t);
    this.#deps.fire({ ...alert, kind, at: now, key: `${ctx}|${kind}|${t}` });
  }

  tick(now: number): void {
    if (replaying()) return;
    const s = this.#deps.state();
    const sw = s.sounds.panels.footprint;
    const active = FOOTPRINT_ALERT_KINDS.filter(k => sw?.[k] === true);
    const markets = this.#deps.markets(s);
    const can = this.#deps.canRun ? this.#deps.canRun() : true;
    if (!active.length || !markets.length || !can) {
      for (const kind of FOOTPRINT_ALERT_KINDS) { this.#armed.delete(kind); this.#wasOn[kind] = false; }
      this.#drop();
      this.#context = '';
      this.#wasRunning = false;
      this.#pausedAfterStart = true;
      return;
    }
    const tf = s.timeframe, tfMs = TIMEFRAMES[tf] ?? 0;
    if (!(tfMs > 0)) return;
    const coin = this.#deps.coin ? this.#deps.coin() : currentCoin().coin;
    const ctx = `${coin}|${markets.join(',')}|${tf}`;
    const contextChanged = ctx !== this.#context;
    const resuming = !this.#wasRunning;
    if (contextChanged || resuming) {
      this.#drop();
      this.#context = ctx;
    }
    this.#wasRunning = true;
    const armAt = resuming && !this.#pausedAfterStart ? this.#startedAt : now;
    for (const kind of FOOTPRINT_ALERT_KINDS) {
      if (!active.includes(kind)) { this.#armed.delete(kind); this.#wasOn[kind] = false; continue; }
      let map = this.#armed.get(kind);
      if (!map) { map = new Map(); this.#armed.set(kind, map); }
      if (resuming || !this.#wasOn[kind]) {
        if (!map.has(ctx)) map.set(ctx, armAt);
      } else if (!map.has(ctx)) {
        map.set(ctx, now);
      }
      this.#wasOn[kind] = true;
    }
    this.#pausedAfterStart = false;

    const sourceNow = this.#deps.sourceNow ? this.#deps.sourceNow() : now;
    const lim = sourceNow - tfMs - FOOTPRINT_SETTLE_MS;
    const t = Math.floor(lim / tfMs) * tfMs;
    if (!Number.isFinite(t)) return;
    const settleAt = t + tfMs + FOOTPRINT_SETTLE_MS;
    const eligible: FootprintAlertKind[] = [];
    for (const kind of active) {
      if (this.#isHandled(ctx, kind, t)) continue;
      const arm = this.#armed.get(kind)?.get(ctx);
      // Arm times are the page's: moved onto the source's clock, which candle times are on.
      if (!(t + tfMs > (arm ?? Infinity) + (sourceNow - now))) { this.#mark(ctx, kind, t); continue; }
      if (sourceNow - settleAt > BAR_FRESH_MS) { this.#mark(ctx, kind, t); continue; }
      eligible.push(kind);
    }
    if (!eligible.length) return;
    const minUsd = scaledUsd(signalMinOrderUsd(s.footprint));

    const need: FootprintAlertKind[] = [];
    for (const kind of eligible) {
      if ((kind === 'unusual' && !unusualCanJudge(tfMs)) || (kind === 'orders' && !this.#deps.prints)) { this.#mark(ctx, kind, t); continue; }
      need.push(kind);
    }
    if (!need.length) return;

    // Only the candle's own window: a wider one would reload the shared book over days and could cut it.
    const prints = this.#deps.prints;
    if (need.includes('orders') && prints && !(prints.printsFrom(t, t + tfMs) <= minUsd + 1e-9)) this.#deps.ensurePrints?.({ t0: t, t1: t + tfMs, p0: 0, p1: 1 }, minUsd);

    // Candle exactness and what is loaded are judged on the source's clock, like the candle's own times.
    const exactAt = (data: FootprintData, from: number): { bar: Bar; ctx: SignalContext } | null => {
      if (!data.covers(from, t + tfMs)) return null;
      const bar = data.bars.get(t);
      const signalCtx: SignalContext = { step: data.step, tfMs, now: sourceNow, sourceNow, replay: false };
      if (!bar || !(data.step > 0) || !candleExact(bar, signalCtx)) return null;
      return { bar, ctx: signalCtx };
    };
    const load = (data: FootprintData, from: number, step: number): boolean => {
      data.ensure(markets.join(','), tf, { t0: from, t1: t + tfMs, p0: 0, p1: 1 }, step, this.#deps.load, () => {}, [], sourceNow);
      // Keep only the bars this alert still needs (baseline plus margin); older ones are let go.
      let pruned = false;
      for (const key of [...data.bars.keys()]) if (key < from - 2 * tfMs) { data.bars.delete(key); pruned = true; }
      if (pruned) data.version++;
      return data.covers(from, t + tfMs);
    };

    let fineReady = false, rowsReady = false, rowsFrom = t;
    if (need.includes('exhaustion')) {
      const fine = this.data.fine > 0 ? this.data.fine : footprintFineAt(s.mark.price);
      fineReady = load(this.data, t, signalFineStep(tfMs, fine, s.mark.price));
    }
    if (need.some(k => k !== 'exhaustion')) {
      const step = this.#deps.rowStep ? this.#deps.rowStep(s) : signalRowStep(s);
      if (step > 0) {
        // Another zoom or grouping is another set of rows: those held are not judged in its place.
        if (step !== this.#rowsStep) { this.rows.clear(); this.#rowsStep = step; }
        if (need.includes('unusual')) rowsFrom = unusualLoadFrom(t, tfMs);
        rowsReady = load(this.rows, rowsFrom, step);
      }
    }

    for (const kind of need) {
      if (this.#isHandled(ctx, kind, t)) continue;
      const data = kind === 'exhaustion' ? this.data : this.rows;
      if (!(kind === 'exhaustion' ? fineReady : rowsReady)) continue;
      const found = exactAt(data, kind === 'unusual' ? rowsFrom : t);
      if (!found) { this.#mark(ctx, kind, t); continue; }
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
                const prints = this.#deps.prints!;
        const fromFloor = prints.printsFrom(t, t + tfMs), within = prints.printsWithin(t, t + tfMs);
        if (!Number.isFinite(fromFloor)) continue; // the print answer is not in yet: wait while the candle is still fresh
        const whole = prints.book().whole ?? 0, floor = Math.max(fromFloor, within);
        // A floor the book's own trim explains is not the recording's cap.
        const trimmed = whole > minUsd + 1e-9 && floor <= whole + 0.005;
        const cut = !trimmed && floor > minUsd + 1e-9;
        const ids = new Set(markets);
        const items = prints.book().items;
        const rows: AlertPrint[] = [];
        for (const p of items) if (p && p.id !== undefined && ids.has(p.id) && p.t >= t && p.t < t + tfMs) rows.push(p);
        const result = bigOrdersOf(rows, bar, signalCtx, { minUsd, cut: cut || trimmed });
        const alertMinUsd = scaledUsd(sw.minOrderUsd ?? 5_000_000);
        const qualifying = result.exact ? result.markedRows.filter(r => Math.max(r.buy.largest, r.sell.largest) >= alertMinUsd - 1e-9) : [];
        if (result.exact && qualifying.length) {
          const top = [...qualifying].sort((a, b) => (b.buy.sum + b.sell.sum) - (a.buy.sum + a.sell.sum) || a.low - b.low)[0]!;
          // The side of the row the alert names, by its sums; even sides take neither.
          const side = top.buy.sum > top.sell.sum ? 'buy' : top.sell.sum > top.buy.sum ? 'sell' : null;
          const price = top.low + data.step / 2;
          const fig: OrderFigure = { price, buy: top.buy.count > 0 ? top.buy : undefined, sell: top.sell.count > 0 ? top.sell : undefined, cut, trimmed };
          const text = buildOrdersText(coin, tf, fig, data.step);
          const usd = top.buy.sum + top.sell.sum;
          const coins = toUnits(usd, price);
          const size: AlertSize = { usd, coins: Number.isFinite(coins) ? coins : 0, signed: false, words: () => buildOrdersText(coin, tf, fig, data.step) };
          this.#emit(ctx, kind, t, now, { side, text, size });
        }
        this.#mark(ctx, kind, t);
      }
    }
  }
}
