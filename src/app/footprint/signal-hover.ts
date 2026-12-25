// RTB: plain hover lines for the footprint signals (T18/T19, S20 honesty phrases).
import type { InfoLine } from '../infobox.ts';
import { t, tc, tn } from '../i18n.ts';
import { amount, inCoins } from '../units.ts';
import { price as fmtPrice } from '../format.ts';
import { volText } from '../panes/footprint.ts';
import { UNUSUAL_DEFAULTS } from './signals/unusual.ts';
import { rowSignalFactsAt, type SignalsFrame } from './signal-view.ts';
import { notJudgedReasonText } from './signal-status.ts';
import { signalAnyOn, signalSwitches } from './signal-settings.ts';
import type { SignalRowInput } from './signal-geometry.ts';

/** A dollar figure from a detector, written in the page's units at the price of the row it belongs to. */
function sizeAt(usd: number, low: number, step: number): string {
  if (!Number.isFinite(usd)) return '–';
  if (inCoins()) {
    const price = low + step / 2;
    return amount(price > 0 ? usd / price : Number.NaN);
  }
  return `$${volText(usd)}`;
}

const approx = (exact: boolean): string => exact ? '' : '≈ ';

function exhaustionLine(f: NonNullable<SignalRowInput['exhaustion']>, step: number, priceStep: number): InfoLine {
  const side = f.side === 'buy' ? tc('high', 'footprint extreme') : tc('low', 'footprint extreme');
  const run = f.run ?? [];
  const prices = run.length ? `${fmtPrice(Math.min(...run.map(r => r.low)), priceStep)}–${fmtPrice(Math.max(...run.map(r => r.low)), priceStep)}` : '';
  const bands = f.bands ?? [];
  const coins = f.coins ?? [];
  const total = f.total ?? 0;
  const values = bands.length
    ? bands.map((usd, i) => {
      const display = inCoins() && i < coins.length ? coins[i]! : usd;
      const volume = inCoins() ? amount(display) : `$${volText(display)}`;
      const share = total > 0 ? (usd / total) * 100 : Number.NaN;
      return t('{volume} ({share}% of the candle)', { volume, share: Number.isFinite(share) ? share.toFixed(1) : '–' });
    }).join(' → ')
    : sizeAt(f.aggressor, 0, priceStep);
  return {
    label: t('Exhaustion at the extremes'),
    text: `${approx(f.exact)}${side}${prices ? ` ${prices}` : ''}: ${t('aggressive volume by equal price band, from inside to extreme: {bands}', { bands: values })} (${t('volume of all markets counted together')})`,
    wrap: true,
  };
}

function unusualLine(f: NonNullable<SignalRowInput['unusual']>, step: number): InfoLine {
  const c = f.cell, volume = sizeAt(c.volume, c.low, step), threshold = sizeAt(c.threshold, c.low, step);
  // Mean from the shared anomaly rule's threshold and sigma (default mult from UNUSUAL_DEFAULTS, the options the view uses).
  const mult = UNUSUAL_DEFAULTS.mult;
  let ratio = c.threshold > 0 ? c.volume / c.threshold : Number.POSITIVE_INFINITY;
  if (c.sigma === 0) ratio = c.threshold > 0 ? c.volume / c.threshold : ratio;
  else {
    const denom = c.sigma - mult;
    if (denom > 0) {
      const sd = (c.volume - c.threshold) / denom, mean = c.threshold - mult * sd;
      if (mean > 0) ratio = c.volume / mean;
    }
  }
  const ratioText = Number.isFinite(ratio) ? `${ratio.toFixed(1)}×` : '–';
  return {
    label: t('Unusual cells'),
    text: `${approx(f.exact)}${c.sigma > 0
      ? t('{volume} is {ratio} the usual row, {sigma}σ above the mean: much more volume than the rows of recent candles (threshold {threshold})', { volume, ratio: ratioText, sigma: c.sigma.toFixed(1), threshold })
      : t('{volume} is {ratio} the usual row: much more volume than the rows of recent candles (threshold {threshold})', { volume, ratio: ratioText, threshold })}`,
    wrap: true,
  };
}

function ordersLine(f: NonNullable<SignalRowInput['orders']>, low: number, step: number): InfoLine {
  const parts: string[] = [];
  if (f.buy && f.buy.count > 0) parts.push(tn(f.buy.count, 'bought {n} order, {sum} total, largest {largest}', 'bought {n} orders, {sum} total, largest {largest}', { sum: sizeAt(f.buy.sum, low, step), largest: sizeAt(f.buy.largest, low, step) }));
  if (f.sell && f.sell.count > 0) parts.push(tn(f.sell.count, 'sold {n} order, {sum} total, largest {largest}', 'sold {n} orders, {sum} total, largest {largest}', { sum: sizeAt(f.sell.sum, low, step), largest: sizeAt(f.sell.largest, low, step) }));
  return { label: t('Large orders in their cell'), text: `${approx(f.exact)}${parts.join(' · ')}`, wrap: true };
}

/** Append the row's mark lines and the candle's coverage / not-judged notes (in plain words with figures). */
export function signalRowLines(frame: SignalsFrame | null | undefined, barT: number, step: number, low: number, settings: Parameters<typeof signalSwitches>[0]): InfoLine[] {
  if (!frame?.active || !(step > 0) || !signalAnyOn(settings)) return [];
  const sw = signalSwitches(settings), out: InfoLine[] = [];
  const facts = rowSignalFactsAt(frame, barT, step, low, true);
  if (facts) {
    // Fixed order follows the panel's order: exhaustion, unusual, orders.
    const priceStep = frame.fineStep > 0 ? frame.fineStep : step;
    const exhaustions = facts.exhaustions ?? (facts.exhaustion ? [facts.exhaustion] : []);
    if (sw.exhaustion) for (const ex of exhaustions) out.push(exhaustionLine(ex, step, priceStep));
    if (sw.unusual && facts.unusual) out.push(unusualLine(facts.unusual, step));
    if (sw.orders && facts.orders) out.push(ordersLine(facts.orders, low, step));
  }
  if (sw.pocPath && frame.path) {
    const bin = Math.round(low / step);
    const point = frame.path.points.find(p => p.t === barT && p.exact && Math.round(p.low / step) === bin);
    if (point) {
      const before = frame.path.segments.some(seg => seg.to.t === point.t), after = frame.path.segments.some(seg => seg.from.t === point.t);
      const price = fmtPrice(point.price, step / 2);
      const text = before && after ? t('POC at {price}: joins the path to its neighbours', { price })
        : before ? t('POC at {price}: joins the path to the candle before', { price })
          : after ? t('POC at {price}: joins the path to the candle after', { price })
            : t('POC at {price}: no segment to a neighbour', { price });
      out.push({ label: t('Point-of-control path'), text });
    }
  }
  // Not judged is kept apart from "nothing found".
  const reasons = frame.unjudged.get(barT);
  if (reasons?.length) out.push({ label: t('Not judged'), text: reasons.map(notJudgedReasonText).join(' · '), wrap: true });
  // Large-order coverage is never silent and keeps its states apart: one true sentence.
  if (sw.orders) {
    const c = frame.coverage.get(barT);
    if (c?.notLoaded) out.push({ label: t('Large orders in their cell'), text: t('Not loaded: the recording did not answer this stretch'), wrap: true });
    else if (c?.uncovered) out.push({ label: t('Large orders in their cell'), text: t('Not complete: coverage does not reach this candle or the chosen order size'), wrap: true });
    if (c?.cut) out.push({ label: t('Large orders in their cell'), text: t('Not complete: the answer was cut at 5,000 orders'), wrap: true });
  }
  return out;
}

/** Append signal lines to an existing popup array in place. */
export function appendSignalLines(lines: InfoLine[], frame: SignalsFrame | null | undefined, barT: number, step: number, low: number, settings: Parameters<typeof signalSwitches>[0]): void {
  const extra = signalRowLines(frame, barT, step, low, settings);
  if (extra.length) lines.push(...extra);
}
