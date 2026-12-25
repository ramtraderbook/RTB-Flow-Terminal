import { t, tc, tn } from '../../i18n.ts';
import { changeText, coinsText, dayWords, lengthOf, macroPrice, multipleText, shareText } from '../../macro/dates.ts';
import { DAY } from '../../macro/candles.ts';
import type { Pt } from '../geometry.ts';
import type { Ctx, PriceAt } from './context.ts';
import type { Look } from './shapes.ts';
import type { Figure } from './tool.ts';

/** The words and small marks the tools share. */
export { changeText, dayWords, multipleText, shareText };
export const money = macroPrice, coins = coinsText;
/** A length of time in the unit that says it best. */
export function lasted(days: number): string {
  const { n, unit } = lengthOf(days); return unit === 'day' ? tn(n, '{n} day', '{n} days') : unit === 'month' ? tn(n, '{n} month', '{n} months') : tn(n, '{n} year', '{n} years');
}
export const YEAR = 365.25 * DAY;
/** A growth over a time, as what it makes in a year. */
export const yearly = (growth: number, ms: number): number => Math.exp(growth / ms * YEAR) - 1;
export const yearlyText = (growth: number, ms: number): string => { const v = yearly(growth, ms); return !Number.isFinite(v) ? '–' : v > 99 ? t('{k} a year', { k: multipleText(v + 1) }) : t('{pct} a year', { pct: changeText(v) }); };

/** Words above the middle of a stretch between two points. */
export function over(c: Ctx, a: Pt, b: Pt, text: string, look: Look = {}, up = 12): void { c.text({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 - up }, text, { align: 'center', look }); }
/** Words at a line's right end, where the plot ends or the line does. */
export function atEnd(c: Ctx, price: PriceAt, end: number, text: string, look: Look = {}): void {
  const x = Math.min(c.pr.x(end), (c.pr.edge ?? c.pr.w) - 6), y = c.pr.y(price(c.pr.t(x))); if (x > 20 && y > 4 && y < c.pr.h - 4) c.text({ x: x - 4, y: y - 9 }, text, { align: 'right', look });
}
/** An arrow's head at `b`, coming from `a`. */
export function head(c: Ctx, a: Pt, b: Pt, look: Look = {}, size = 9): void {
  const w = Math.atan2(b.y - a.y, b.x - a.x); if (!Number.isFinite(w)) return;
  c.fill([b, { x: b.x - size * Math.cos(w - 0.42), y: b.y - size * Math.sin(w - 0.42) }, { x: b.x - size * 0.72 * Math.cos(w), y: b.y - size * 0.72 * Math.sin(w) }, { x: b.x - size * Math.cos(w + 0.42), y: b.y - size * Math.sin(w + 0.42) }], { alpha: 1, ...look });
}
/** Letters or numbers at a drawing's points, outside the turn they stand at: above a high, below a low. */
export function names(c: Ctx, letters: readonly string[], look: Look = {}): void {
  c.q.forEach((q, i) => {
    if (letters[i] === undefined || !letters[i]) return; const near = [c.q[i - 1], c.q[i + 1]].filter((x): x is Pt => !!x), high = near.length === 0 || near.reduce((s, x) => s + x.y, 0) / near.length >= q.y;
    c.text({ x: q.x, y: q.y + (high ? -13 : 13) }, letters[i]!, { align: 'center', size: 12, must: true, plate: false, away: high ? -1 : 1, look: { ink: 'ink', soft: true, ...look } });
  });
}
export const figure = (label: string, text: string, lamp?: Figure['lamp']): Figure => lamp ? { label, text, lamp } : { label, text };
export { t, tc, tn };
