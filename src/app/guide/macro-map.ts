import { LOSS, PROFIT } from '../macro/scale.ts';
import { t } from '../i18n.ts';
import type { Theme } from './figures.ts';
import { tg } from './words.ts';

/**
 * What the picture of the Macro view is drawn from: a made-up coin with four great rises and falls, the
 * readings of a dozen made-up indicators on each of its days, and where the parts of the page stand. Pure; the drawing is in figures.ts.
 */
export const LIFE_DAYS = 240;
const smooth = (x: number): number => { const k = Math.max(0, Math.min(1, x)); return k * k * (3 - 2 * k); };
const LOWS = [0, 0.95, 1.7, 2.45, 2.86], HIGHS = [1.3, 2.12, 2.96, 3.3], TOP = 0.6, FLOOR = 0.88;
/** The highest price the picture has room for, as a power of ten. */
export const LIFE_TOP = 3.5;
/** Its price on each day, as a power of ten. */
export const LIFE: readonly number[] = Array.from({ length: LIFE_DAYS + 1 }, (_, i) => {
  const at = Math.min(3.9999, i / LIFE_DAYS * 4), k = Math.floor(at), s = at - k, low = LOWS[k]!, high = HIGHS[k]!, next = LOWS[k + 1]!;
  return (s < TOP ? low + (high - low) * smooth(s / TOP) ** 1.4 : high + (next - high) * smooth((s - TOP) / (FLOOR - TOP))) + 0.05 * Math.sin(i * 0.83) * Math.sin(i * 0.31 + 1) + 0.025 * Math.sin(i * 2.1);
});
/** Its great highs and lows, in turn: the days the picture's hand rests on. */
export const TURNS: readonly number[] = [0, 1, 2, 3].flatMap(k => { const from = k * 60, best = (a: number, b: number, up: boolean): number => { let at = a; for (let i = a; i <= Math.min(b, LIFE_DAYS); i++) if (up ? LIFE[i]! > LIFE[at]! : LIFE[i]! < LIFE[at]!) at = i; return at; }; const high = best(from + 25, from + 48, true); return [high, best(high, from + 62, false)]; });
/** Each indicator is how far the price stands over its own average of so many days. */
const SPANS = [8, 11, 15, 20, 26, 33, 41, 50, 60, 72, 85, 100];
/** Where each reading stands among all of its own up to that day, 0 lowest to 1 highest; NaN before there are twenty to compare it with. */
export const PLACES: readonly (readonly number[])[] = SPANS.map(n => {
  const seen: number[] = [];
  return LIFE.map((p, i) => { if (i < n) return NaN; let sum = 0; for (let k = i - n; k < i; k++) sum += LIFE[k]!; const read = p - sum / n; seen.push(read); return seen.length < 20 ? NaN : seen.filter(x => x < read).length / (seen.length - 1); });
});
/** What of the coins that moved on day `k` still lies there on day `d`. */
export const left = (k: number, d: number): number => k > d ? 0 : (0.55 + 0.45 * Math.sin(k * 0.7) ** 2) * Math.exp(-(d - k) / 70);

export type PartId = 'knob' | 'market' | 'dials' | 'lamps' | 'compass' | 'tools' | 'chart' | 'coins';
export interface Part { readonly id: PartId; readonly x: number; readonly y: number; readonly w: number; readonly h: number }
/** Where the parts stand in a picture this large. */
export function macroParts(w: number, h: number): Readonly<Record<PartId, Part>> {
  const slim = w < 460, bar = 40, top = 6 + bar + 6, knob = slim ? 58 : 66, market = slim ? 36 : 86, lamps = slim ? 52 : 86, compass = slim ? 34 : 48, gap = 4, x0 = 6, x1 = w - 6, rail = 22, coins = Math.round(w * (slim ? 0.15 : 0.12)), body = h - top - 6;
  const at = (id: PartId, x: number, y: number, pw: number, ph: number): Part => ({ id, x, y, w: pw, h: ph }), dials = x0 + knob + gap + market + gap, ends = x1 - compass - gap - lamps - gap;
  return { knob: at('knob', x0, 6, knob, bar), market: at('market', x0 + knob + gap, 6, market, bar), dials: at('dials', dials, 6, ends - dials, bar), lamps: at('lamps', x1 - compass - gap - lamps, 6, lamps, bar), compass: at('compass', x1 - compass, 6, compass, bar),
    tools: at('tools', x0, top, rail, body), chart: at('chart', x0 + rail + gap, top, x1 - coins - x0 - rail - gap, body), coins: at('coins', x1 - coins, top, coins, body) };
}
export const partTitle = (id: PartId): string => ({ knob: () => tg('The view knob'), market: () => tg('Coin and time'), dials: () => tg('The gauges'), lamps: () => tg('The panel of lamps'), compass: () => t('The Compass'), tools: () => tg('The drawing tools'), chart: () => tg('The whole history'), coins: () => tg('What the coins cost') })[id]();
export const partText = (id: PartId): string => ({
  knob: () => tg('The view knob: Live shows the last hours, Macro shows all of history. It points to one view at a time.'),
  market: () => tg('Which coin you see, and how far back.'),
  dials: () => tg('The gauges, one for each indicator you keep in the bar. Left means low and right means high, compared with all days before. Near either end, the gauge lights up. Press a gauge to draw its indicator.'),
  lamps: () => tg('The panel of lamps, one for each indicator. A lamp lights at the top when it calls the price high, and at the bottom when it calls it low. Press it to list them all.'),
  compass: () => tg('The Compass, for Plus members: how far the price is from its own balance.'),
  tools: () => tg('The drawing tools, in families. Point at one to see what it would draw on the chart.'),
  chart: () => tg('Every day of the coin\'s life. Point at one and the whole page moves to it: watch the gauges, the lamps and the column at the right.'),
  coins: () => tg('Every coin at the price where it last moved, on the day you point at: teal is in profit, purple is at a loss.'),
})[id]();
/** The order the parts come forward in when nobody points, and the turn the hand rests on meanwhile (null: it is not on the chart). */
export const ORDER: readonly { readonly id: PartId; readonly turn: number | null }[] = [{ id: 'knob', turn: null }, { id: 'market', turn: null }, { id: 'chart', turn: 2 }, { id: 'dials', turn: 4 }, { id: 'lamps', turn: 5 }, { id: 'coins', turn: 5 }, { id: 'compass', turn: null }, { id: 'tools', turn: null }];
export const coinInk = (profit: boolean, th: Theme): string => th.dark ? (profit ? '#2dd4bf' : '#c084fc') : profit ? PROFIT : LOSS;
