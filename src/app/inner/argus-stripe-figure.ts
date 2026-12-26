import type { Scene, Theme } from '../guide/figures.ts';
import { huePreservingInk } from '../colour.ts';
import { t } from '../i18n.ts';
import type { ArgusFigureKit } from './argus-figure.ts';
import { AFTER_ARROW, ARROWS, BEFORE, GLASS, PITCH, PRINT, PRINT_SPACE, ROWS, TONES, written } from './argus-lamps.ts';
import { arrowOf, type Stands } from './argus-news.ts';
import { changeWords, stripeTexts, stripeWords } from './argus-stripe-words.ts';
import type { ArgusNews } from './files.ts';
import type { StripePainter } from './stripe/painter.ts';
import { worn } from './stripe/worn.ts';

/**
 * The moving figure of Argus's stripe (guide/figures.ts, on its Guide page): the price falls and the news runs in, something else happens and the lamp lights
 * up, a press opens the list of both; a quarter of an hour later the time of the last alert is left, and then a warning stands there. Where it rests, which
 * is all a reader without motion sees, the list is open. The stripe says what the page's own would, in its own words. Every number here is invented.
 */
type Ctx = CanvasRenderingContext2D;
export interface StripeFigureKit extends ArgusFigureKit { readonly pointer: (g: Ctx, x: number, y: number, th: Theme) => void }
export interface StripeFigureWords { readonly nothing: string; readonly falls: string; readonly more: string; readonly press: string; readonly later: string; readonly warning: string }

const MS = 27_000, STRIP = 44, CHART = 132, BAR = 30, GLASS_HIGH = 24, LAMP_ROOM = 20, HEIGHT = STRIP + 2 + CHART + BAR + 6;
/** The closes of 46 minutes in per cent: a calm start, two falls, and then a price that goes neither way, so that nothing seems to follow from them. */
const CLOSES = [0.02, -0.03, 0.01, 0.05, 0.02, -0.02, 0.03, 0.06, 0.03, 0.05, -0.45, -0.41, -1.01, -0.93, -0.97, -0.88, -0.92, -0.84, -0.89, -0.95, -0.87, -0.82, -0.9, -0.85, -0.93, -0.88, -0.8, -0.86,
  -0.91, -0.84, -0.79, -0.87, -0.93, -0.88, -0.82, -0.9, -0.95, -0.87, -0.81, -0.86, -0.92, -0.85, -0.78, -0.84, -0.89, -0.83];
/** What was liquidated in the second fall: in which minute, at which price and how large. */
const LANDED = [[12.25, -0.6, 4], [12.5, -0.78, 6], [12.8, -0.95, 4.5]] as const;
const NEWS: readonly ArgusNews[] = [{ t: 0, kind: 'flow-perp', side: 'down', coin: 'BTC', change: -0.005, span: 1 }, { t: 0, kind: 'liquidations', side: 'down', coin: 'BTC', change: -0.006, span: 1 }];
/** When each part begins, as a share of the whole; how long a text takes to run in; and how many minutes have passed by when. */
const FALL = 0.07, FIRST = 0.1, MORE = 0.27, SECOND = 0.3, COMES = 0.44, PRESS = 0.5, CLOSE = 0.66, LATER = 0.73, WARNS = 0.83, RUN = 0.1;
const PASSED = [[0, 7], [FALL, 10], [FIRST, 11], [MORE - 0.03, 11], [MORE, 12], [SECOND, 13], [CLOSE, 13], [LATER, 28], [WARNS + RUN * 0.6, 28], [0.98, 46], [1, 46]] as const;
const LOW = -1.12, HIGH = 0.2;
/** The theme's colour of selling, bright enough for the glass. */
let arrow = { of: '', ink: '' };

export function stripeScene(k: StripeFigureKit, words: () => StripeFigureWords): Scene {
  return { duration: MS, rest: 0.6, height: HEIGHT, draw(g, w, _h, u, th) {
    g.fillStyle = th.bg; g.fillRect(0, 0, w, HEIGHT);
    const said = words(), x0 = 8, x1 = w - 8, mid = Math.round(w / 2), top = STRIP + 2, foot = top + CHART, slot = (x1 - x0) / CLOSES.length, y = (p: number): number => top + 8 + (HIGH - p) / (HIGH - LOW) * (CHART - 16);
    const next = Math.max(1, PASSED.findIndex(([at]) => at >= u)), [u0, m0] = PASSED[next - 1]!, [u1, m1] = PASSED[next]!, passed = m0 + (m1 - m0) * (u - u0) / (u1 - u0);
    // The chart: a minute a candle, and the marks of what was liquidated.
    g.fillStyle = th.panel; g.fillRect(x0, top, x1 - x0, CHART);
    CLOSES.forEach((to, i) => {
      const age = passed - i; if (age <= 0) return; const open = CLOSES[i - 1] ?? 0, close = open + (to - open) * Math.min(1, age), wick = 0.02 + (i * 7 % 5) / 130;
      k.candle(g, x0 + (i + 0.5) * slot, Math.max(3, slot * 0.62), { open, close, high: Math.max(open, close) + wick, low: Math.min(open, close) - wick }, y, th);
    });
    for (const [when, price, size] of LANDED) {
      const on = k.smooth((passed - when) / 0.2); if (on <= 0) continue; const x = x0 + (12 + (when - 12) * 0.9 + 0.05) * slot, r = size * (1 + (1 - on) * 1.4);
      g.save(); g.globalAlpha = on; g.beginPath(); g.moveTo(x, y(price) - r); g.lineTo(x + r, y(price)); g.lineTo(x, y(price) + r); g.lineTo(x - r, y(price)); g.closePath(); g.fillStyle = th.ask; g.fill(); g.lineWidth = 1.2; g.strokeStyle = th.dark ? '#ffffff' : '#14171c'; g.stroke(); g.restore();
    }
    // The bottom bar with the stripe in its middle; where there is room, a hint of the bar's other words beside it.
    const wide = Math.min(428, x1 - x0 - (w >= 560 ? 132 : 0)), left = mid - Math.round(wide / 2), glass = foot + (BAR - GLASS_HIGH) / 2; g.fillRect(x0, foot, x1 - x0, BAR);
    g.save(); g.globalAlpha = 0.28; g.fillStyle = th.muted; if (w >= 560) for (const [x, n] of [[x0 + 8, 20], [x0 + 34, 26], [x1 - 58, 28], [x1 - 24, 16]] as const) g.fillRect(x, foot + BAR / 2 - 2, n, 4); g.restore();
    g.strokeStyle = th.line; g.lineWidth = 1; g.strokeRect(x0 + 0.5, top + 0.5, x1 - x0 - 1, CHART + BAR - 1); g.fillStyle = th.line; g.fillRect(x0, foot, x1 - x0, 1);
    const minutes = Math.ceil(60 - Math.max(0, passed - 28)), stands: Stands = u >= WARNS ? { what: 'warning', t: 0, left: minutes, than: 'hour' } : u >= LATER ? { what: 'last', t: 0, ago: { n: 15, unit: 'min' } } : u >= SECOND ? { what: 'news', news: NEWS[1]! } : u >= FIRST ? { what: 'news', news: NEWS[0]! } : { what: 'last', t: 0, ago: { n: 3, unit: 'h' } };
    const from = u >= WARNS ? WARNS : u >= LATER ? -1 : u >= SECOND ? SECOND : u >= FIRST ? FIRST : -1;
    stripe(g, left, glass, wide, stands, from < 0 ? 1 : Math.min(1, (u - from) / RUN), u >= SECOND && u < PRESS, th);
    // The list over it, for as long as it is open.
    const open = k.smooth((u - PRESS) / 0.015) * (1 - k.smooth((u - CLOSE) / 0.015));
    if (open > 0) {
      const room = Math.min(330, x1 - x0 - 12), px = mid - Math.round(room / 2), high = 90, py = foot - high - 5 + Math.round((1 - open) * 6), head = t('Recent anomalies');
      g.save(); g.globalAlpha = open; g.fillStyle = th.bg; g.strokeStyle = th.muted; g.lineWidth = 1; g.beginPath(); g.roundRect(px + 0.5, py + 0.5, room, high, 5); g.fill(); g.stroke();
      k.note(g, head, px + 10, py + 13, th, 'left', th.muted, k.fitSize(g, head, room - 20, 10.5, 600), 600);
      [t('Many Bitcoin longs liquidated'), t('Heavy Bitcoin selling in perpetuals')].forEach((name, i) => {
        const at = py + 34 + i * 33; g.fillStyle = th.ask; g.beginPath(); g.moveTo(px + 10, at - 3); g.lineTo(px + 18, at - 3); g.lineTo(px + 14, at + 3); g.closePath(); g.fill();
        k.note(g, name, px + 25, at, th, 'left', th.text, k.fitSize(g, name, room - 35, 11.5, 600), 600); const change = changeWords(NEWS[1 - i]!); k.note(g, change, px + 25, at + 14, th, 'left', th.muted, k.fitSize(g, change, room - 35, 10.5));
      });
      g.restore();
    }
    // The pointer comes, presses, and goes once the list has been read.
    const here = k.smooth((u - COMES) / 0.05), seen = Math.min(1, (u - COMES) / 0.02) * (1 - k.smooth((u - CLOSE + 0.01) / 0.02));
    if (seen > 0) {
      const x = mid + 34 + (1 - here) * 70, at = glass + 13 - (1 - here) * 64, ring = (u - PRESS) / 0.03; g.save(); g.globalAlpha = seen; k.pointer(g, x, at, th); g.restore();
      if (ring >= 0 && ring < 1) { g.save(); g.globalAlpha = 1 - ring; g.strokeStyle = TONES.news; g.lineWidth = 1.5; g.beginPath(); g.arc(x, at, 3 + 9 * ring, 0, Math.PI * 2); g.stroke(); g.restore(); }
    }
    k.strip(g, w, th, u, MS, [[0, said.nothing], [FALL, said.falls], [MORE, said.more], [COMES, said.press], [CLOSE, said.later], [WARNS, said.warning]]);
  } };
}

/** Of the kind the page's own is (stripe/worn.ts): drawn by its own code on a canvas of its own, in the device's pixels, and only when it says or shows something else. */
let own: { readonly key: string; readonly canvas: HTMLCanvasElement; readonly painter: StripePainter; at: string; said: string } | null = null;
function chosen(g: Ctx, left: number, top: number, wide: number, stands: Stands, run: number, lit: boolean): boolean {
  if (!worn.make || typeof document === 'undefined') { own = null; return false; }
  const r = Math.max(1, Math.min(4, g.getTransform().a)), key = `${worn.key}|${wide}|${r}`; if (own?.key !== key) { const canvas = document.createElement('canvas'), w = canvas.width = Math.round(wide * r), h = canvas.height = Math.round(GLASS_HIGH * r); own = { key, canvas, painter: worn.make({ w, h, r, wide }), at: '', said: '' }; }
  const words = stripeWords(stands), said = words[0]!, at = `${said}|${lit}|${run}`;
  if (at !== own.at) { own.painter.say({ words, plain: stripeTexts(stands), arrow: stands.what === 'news' ? arrowOf(stands.news) : null, tone: stands.what === 'news' || stands.what === 'warning' ? stands.what : 'idle', lamp: lit }, said !== own.said); own.painter.draw(own.canvas.getContext('2d')!, run); own.at = at; own.said = said; }
  g.drawImage(own.canvas, left, top, wide, GLASS_HIGH); return true;
}

/** The stripe as it stands in the bar (argus-stripe.ts), `run` of its way in, with its lamp dark or lit. */
function stripe(g: Ctx, left: number, top: number, wide: number, stands: Stands, run: number, lit: boolean, th: Theme): void {
  if (chosen(g, left, top, wide, stands, run, lit)) return;
  const columns = Math.floor((wide - 2 - LAMP_ROOM) / PITCH), y = top + 1, tone = TONES[stands.what === 'news' || stands.what === 'warning' ? stands.what : 'idle'], down = stands.what === 'news' ? ARROWS.down : [], before = down.length ? down.length + AFTER_ARROW : 0;
  if (arrow.of !== th.ask) arrow = { of: th.ask, ink: huePreservingInk(th.ask, [GLASS], 5.5) };
  g.save(); g.fillStyle = '#020302'; g.beginPath(); g.roundRect(left, top, wide, GLASS_HIGH, 2); g.fill(); g.fillStyle = GLASS; g.fillRect(left + 1, y, wide - 2, GLASS_HIGH - 2);
  const smoke = '#0b0e0c'; g.fillStyle = smoke; g.fillRect(left + 1, y + 3, wide - 2, GLASS_HIGH - 5);
  // The dark lamps: a line of dashes for each row.
  g.strokeStyle = 'rgba(255, 255, 255, .1)'; g.lineWidth = 1.2; g.setLineDash([1.2, PITCH - 1.2]); g.beginPath(); for (let row = 0; row < ROWS; row++) { g.moveTo(left + 1, y + row * PITCH + 0.6); g.lineTo(left + 1 + columns * PITCH, y + row * PITCH + 0.6); } g.stroke(); g.setLineDash([]);
  g.beginPath(); g.rect(left + 1, y, columns * PITCH, GLASS_HIGH - 2); g.clip();
  g.font = PRINT; const text = written(stripeWords(stands), columns - BEFORE - before, s => g.measureText(s).width + [...s].length * PRINT_SPACE), at = Math.round(columns - run * (columns - BEFORE));
  const light = (bits: readonly number[], first: number, ink: string): void => { g.fillStyle = ink; g.beginPath(); bits.forEach((column, i) => { for (let row = 0; row < ROWS; row++) if (column >> row & 1) g.rect(left + 1 + (first + i) * PITCH, y + row * PITCH, 1.7, 1.7); }); g.fill(); };
  light(down, at, arrow.ink); if ('columns' in text) light(text.columns, at + before, tone); else { g.fillStyle = tone; g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillText(text.print, left + 1 + (at + before) * PITCH, top + GLASS_HIGH / 2 + 0.5); }
  g.restore();
  g.fillStyle = lit ? TONES.news : '#262b27'; g.beginPath(); g.arc(left + wide - 1 - LAMP_ROOM / 2, top + GLASS_HIGH / 2, lit ? 3.4 : 3, 0, Math.PI * 2); g.fill();
}
