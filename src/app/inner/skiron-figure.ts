import { t } from '../i18n.ts';
import type { Scene, Theme } from '../guide/figures.ts';
import { SKIRON } from './skiron-chart.ts';
import { paintSkironMark } from './skiron-mark.ts';

/**
 * Skiron's moving figure (guide/figures.ts, shown in its panel and on its Guide page): three made-up maps and the two hours between them. In the first
 * hour the price falls and what is sold by force lands where the bars were long; in the second none comes, and the map is only followed by the next.
 * As on the page, the block stands still at the right end and the chart moves on under it. While the first map stands, two dashed lines lead from its
 * long bars to what landed there; it rests on that, which is all a reader without motion sees. Every number here is invented.
 */
type Ctx = CanvasRenderingContext2D;
/** What the figures share, handed over so that neither file has to load the other. */
export interface FigureKit {
  readonly smooth: (x: number) => number;
  readonly note: (g: Ctx, text: string, x: number, y: number, th: Theme, align?: CanvasTextAlign, color?: string, size?: number, weight?: number) => void;
  readonly strip: (g: Ctx, w: number, th: Theme, u: number, ms: number, rows: readonly (readonly [from: number, text: string])[]) => void;
  readonly fitSize: (g: Ctx, text: string, room: number, size: number, weight?: number) => number;
}
export interface FigureWords { readonly map: string; readonly falls: string; readonly quiet: string; readonly next: string }

/** The price's rows: the lowest two and the highest three have no shares, so the block's words stand clear of its bars. */
const MS = 17_000, ROWS = 20, STRIP = 44, FIRST = 18, SHOWN = 28;
/** Shares by row, from row 2 up: sold by force below the price, bought above it. */
const MAPS: readonly { sell: readonly number[]; buy: readonly number[] }[] = [
  { sell: [1, 2, 5, 11, 16, 8, 4, 2, 1, 0, 0, 0, 0, 0, 0], buy: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2, 6, 9, 15, 8] },
  { sell: [5, 9, 6, 3, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], buy: [0, 0, 0, 0, 0, 0, 0, 2, 5, 9, 17, 13, 9, 6, 3] },
  { sell: [6, 11, 7, 3, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], buy: [0, 0, 0, 0, 0, 0, 0, 1, 3, 7, 12, 16, 9, 6, 4] },
];
/** The price at the end of each five minutes, in rows: before the first map, then its hour, then the quiet one. */
const CLOSES = [[9.6, 9.9, 10.4, 10.1, 10.6, 11, 10.7, 11.2, 11.6, 11.3, 11.9, 12.2, 11.8, 12, 12.4, 12.1, 11.7, 11.9, 11.5, 11.8, 12, 11.6, 11.3, 11.6, 11.9, 11.5, 11.2, 11.3],
  [11, 11.3, 10.4, 9.4, 9.7, 8.2, 7, 6.1, 6.7, 6.5, 7.4, 8], [7.8, 8.3, 8.1, 8.6, 8.2, 8.5, 8, 8.2, 8.7, 8.4, 8.1, 8.3]].flat();
/** What landed in the first hour: when (in five minutes), at which price and how large. */
const LANDED = [[5.9, 7.7, 4], [6.6, 6.9, 7], [7, 6.5, 5], [7.4, 5.9, 6.5], [8, 6.3, 4], [9.5, 6.6, 3.5]] as const;
/** From which price to which the first map's bars stand out. */
const LONG = [5, 8] as const;
/** The first hour runs from `START` to `FELL`, the second map comes at `SWAP`, its hour runs from `NEXT` to `CALM`. */
const START = 0.16, REST = 0.385, FELL = 0.42, NEXT = 0.54, SWAP = (FELL + NEXT) / 2, CALM = 0.8;

export function skironScene(k: FigureKit, words: () => FigureWords): Scene {
  return { duration: MS, rest: REST, height: 268, draw(g, w, h, u, th) {
    g.fillStyle = th.bg; g.fillRect(0, 0, w, h);
    const x0 = 8, x1 = w - 8, top = STRIP + 6, foot = h - 20, tall = foot - top, block = Math.round(Math.max(60, Math.min(80, w * 0.2))), gap = 6, now = x1 - block - gap, slot = (now - x0) / SHOWN;
    // How many five minutes have passed since the first map, and where one of them stands.
    const gone = u < START ? 0 : u < FELL ? (u - START) / (FELL - START) * 12 : u < NEXT ? 12 : u < CALM ? 12 + (u - NEXT) / (CALM - NEXT) * 12 : 24, at = u < SWAP ? 0 : u < CALM + 0.02 ? 1 : 2;
    const x = (five: number): number => now + (five - gone) * slot, y = (price: number): number => foot - price / ROWS * tall, row = (i: number): number => Math.round(y(i + 2));
    g.fillStyle = th.panel; g.fillRect(x0, top, x1 - x0, tall);
    g.save(); g.beginPath(); g.rect(x0, top, x1 - x0, tall); g.clip();
    // The prices of the first map's long bars, from where the first position was closed there to the block: gone before the next map comes.
    const led = at ? 0 : k.smooth(gone - LANDED[0][0]) * (1 - k.smooth((u - SWAP) / 0.025 + 1));
    if (led > 0) {
      const from = x(LANDED[0][0]) - 12, high = Math.round(y(LONG[1])), low = Math.round(y(LONG[0]));
      g.fillStyle = th.ask; g.globalAlpha = 0.13 * led; g.fillRect(from, high, now + gap - from, low - high);
      g.strokeStyle = th.ask; g.globalAlpha = 0.85 * led; g.lineWidth = 1; g.setLineDash([4, 3]); g.beginPath(); for (const at of [high, low]) { g.moveTo(from, at + 0.5); g.lineTo(now + gap, at + 0.5); } g.stroke(); g.setLineDash([]);
    }
    g.globalAlpha = 1; g.fillStyle = th.line;
    for (let i = -2; i < 3; i++) if (x(12 * i) < now + 1) g.fillRect(Math.round(x(12 * i)), top, 1, tall);
    const body = Math.max(2, slot * 0.62);
    CLOSES.forEach((close, i) => {
      const five = i - SHOWN, age = gone - five; if (age <= 0 || age > SHOWN + 1) return;
      // The candle under way grows with its five minutes.
      const open = CLOSES[i - 1] ?? 9.9, end = open + (close - open) * Math.min(1, age), mid = x(five + 0.5), wick = 0.3 + (i * 7 % 5) / 10;
      g.fillStyle = th.text; g.fillRect(Math.round(mid), y(Math.max(open, end) + wick), 1, y(Math.min(open, end) - wick) - y(Math.max(open, end) + wick));
      g.fillStyle = end >= open ? th.bid : th.ask; g.fillRect(mid - body / 2, y(Math.max(open, end)), body, Math.max(1.5, y(Math.min(open, end)) - y(Math.max(open, end))));
    });
    // What landed: the page's own marks of liquidations, each where the price stood.
    for (const [when, price, size] of LANDED) {
      const on = k.smooth((gone - when) / 0.5); if (on <= 0) continue;
      const mid = x(when), r = size * (1 + (1 - on) * 1.4); g.globalAlpha = on;
      g.beginPath(); g.moveTo(mid, y(price) - r); g.lineTo(mid + r, y(price)); g.lineTo(mid, y(price) + r); g.lineTo(mid - r, y(price)); g.closePath();
      g.fillStyle = th.ask; g.fill(); g.lineWidth = 1.5; g.strokeStyle = th.dark ? '#ffffff' : '#14171c'; g.stroke();
    }
    // The block of the next hour, right of the newest candle: a new map stands there at once.
    const left = now + gap, map = MAPS[at]!, grown = k.smooth(u / 0.06), long = (block - 5) / 17 * grown;
    g.globalAlpha = 1; g.fillStyle = th.bg; g.fillRect(left, top, x1 - left, tall); g.fillStyle = th.line; g.fillRect(left, top, 1, tall); g.globalAlpha = 0.85;
    map.sell.forEach((sell, r) => { const buy = map.buy[r]!, high = row(r) - row(r + 1) - 1; g.fillStyle = th.bid; g.fillRect(x1 - buy * long, row(r + 1), buy * long, high); g.fillStyle = th.ask; g.fillRect(x1 - (buy + sell) * long, row(r + 1), sell * long, high); });
    g.globalAlpha = 1; g.restore();
    const buy = map.buy.reduce((a, b) => a + b, 0), all = buy + map.sell.reduce((a, b) => a + b, 0), share = Math.round(buy / all * 100), name = t('Next hour');
    paintSkironMark(g, left + 12, top + 9, 14, th); k.note(g, SKIRON, left + 22, top + 9, th, 'left', th.text, k.fitSize(g, SKIRON, block - 26, 11, 600), 600); k.note(g, name, left + 6, top + 22, th, 'left', th.text, k.fitSize(g, name, block - 10, 11)); k.note(g, `${share} %`, left + 6, top + 35, th, 'left', th.bid, 11, 700); k.note(g, `${100 - share} %`, left + 6, foot - 9, th, 'left', th.ask, 11, 700);
    g.strokeStyle = th.line; g.lineWidth = 1; g.strokeRect(x0 + 0.5, top + 0.5, x1 - x0 - 1, tall - 1);
    for (let i = -2; i < 3; i++) if (x(12 * i) > x0 + 14 && x(12 * i) < now + 1) k.note(g, `${FIRST + i}:00`, x(12 * i), foot + 10, th, 'center', th.muted, 10.5);
    const said = words(); k.strip(g, w, th, u, MS, [[0, said.map], [START, said.falls], [SWAP, said.quiet], [CALM + 0.02, said.next]]);
  } };
}
