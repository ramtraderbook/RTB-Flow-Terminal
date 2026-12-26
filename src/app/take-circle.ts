/**
 * A circle on the take profits' curve, pointed at (take-breadth.ts puts one on every step that one trader makes). It has a card of its own, joined to
 * it by a line (until 2026-12-24 it had the box of any other price there, which said nothing of the circle): that one trader makes this step, their
 * part of what waits at these prices as a bar beside everybody else's, where they buy or sell, and what follows from its being one trader. On the
 * column the step they make stands out whole and the circle is filled, and the rest steps back.
 */
import { ownMarks, type InfoLine } from './infobox.ts';
import { t } from './i18n.ts';
import { price as fmtPrice } from './format.ts';
import { amount } from './units.ts';
import type { OneTraderStep } from './take-breadth.ts';
import type { Palette } from './theme.ts';

type Side = OneTraderStep['side'];
/** What the orders do: `long` holds the shorts' take profits, buys below the price, and `short` the longs', sells above it. */
export const circleColor = (side: Side, p: Pick<Palette, 'candleUp' | 'candleDown'>): string => side === 'long' ? p.candleUp : p.candleDown;

/** The circle as its card's first line begins with it (`InfoLine.mark`), so that the words and the circle are one. */
export const CIRCLE_MARK = { long: 'one-trader-buys', short: 'one-trader-sells' } as const;
for (const side of ['long', 'short'] as const) ownMarks.set(CIRCLE_MARK[side], (ctx, x, y, _size, p) => {
  ctx.save(); ctx.setLineDash([]); ctx.lineWidth = 1.6; ctx.strokeStyle = circleColor(side, p);
  ctx.beginPath(); ctx.arc(x, y, 4, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
});

/** The side, the band's prices, what waits there and the one trader's part (in the page's units), the bin their largest order is in, and the price now. */
export interface OneTraderCard { side: Side; lo: number; hi: number; all: number; top: number; from: number; to: number; price: number }
export function oneTraderLines(f: OneTraderCard): InfoLine[] {
  const color = f.side === 'long' ? 'buy' : 'sell', all = amount(f.all), mine = amount(f.top), part = f.all > 0 ? Math.min(1, f.top / f.all) : 1;
  const prices = (lo: number, hi: number): string => hi > lo ? `${fmtPrice(lo, hi - lo)}–${fmtPrice(hi, hi - lo)}` : fmtPrice(lo);
  // Nobody else to speak of: all of it theirs. Else both have some, and neither is said to have all or nothing.
  const only = all === mine, round = Math.round(part * 100), pct = only ? '100%' : round > 99 ? '>99%' : `${round}%`, rest = round > 99 ? '<1%' : `${100 - round}%`;
  const nearly = part >= 0.95;
  const away = f.price > 0 ? ((f.from + f.to) / 2 - f.price) / f.price * 100 : NaN, far = Math.abs(away);
  return [
    { text: nearly ? t('One trader makes this step') : t('One trader makes most of this step'), color, bold: true, mark: CIRCLE_MARK[f.side] },
    { label: `${t('Take profits')} ${prices(f.lo, f.hi)}`, text: all },
    { text: pct, color, share: only ? 1 : part },
    { label: t('This trader'), text: `${mine} · ${pct}`, color, bold: true },
    ...(only ? [] : [{ label: t('Everyone else'), text: `${amount(Math.max(0, f.all - f.top))} · ${rest}` }]),
    { label: f.side === 'long' ? t('Buys at') : t('Sells at'), text: `${prices(f.from, f.to)}${Number.isFinite(far) ? ` (${away < 0 ? '−' : '+'}${far.toFixed(far < 1 ? 2 : 1)}%)` : ''}`, rule: true },
    { text: nearly ? t('If this trader cancels, the step is gone.') : t('If this trader cancels, most of the step is gone.'), color: 'muted', wrap: true },
  ];
}

/** The circle pointed at, filled, on its whole step, from (x0, y0) to (x1, y1), solid and strong in place of the dashes. */
export function paintCircleLit(ctx: CanvasRenderingContext2D, x: number, y: number, step: readonly [x0: number, y0: number, x1: number, y1: number], color: string, ground: string): void {
  ctx.save(); ctx.setLineDash([]); ctx.lineCap = 'round'; ctx.strokeStyle = color; ctx.globalAlpha = 1;
  ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(step[0], step[1]); ctx.lineTo(step[2], step[3]); ctx.stroke();
  for (const [r, ink] of [[6.5, ground], [5, color]] as const) { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fillStyle = ink; ctx.fill(); }
  ctx.restore();
}
