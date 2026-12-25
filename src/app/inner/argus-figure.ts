import { CONTROL_BY_ID } from '../bar/catalog.ts';
import { t } from '../i18n.ts';
import type { Scene, Theme } from '../guide/figures.ts';
import { paintMark } from './argus-mark.ts';
import type { Mark } from './argus-state.ts';

/**
 * Argus's moving figure (guide/figures.ts, shown behind its "?" and on its Guide page): a calm hour, the clock starts, and then, one after another, three hours
 * that could follow: the price rises, it falls, it stays calm. Each is measured against the hour before, and what has been played stays, so that where the
 * figure rests, which is all a reader without motion sees, the three stand together with their marks. Every number here is invented.
 */
type Ctx = CanvasRenderingContext2D;
interface Candle { open: number; close: number; high: number; low: number }
/** What the figures share, handed over so that neither file has to load the other. */
export interface ArgusFigureKit {
  readonly smooth: (x: number) => number;
  readonly note: (g: Ctx, text: string, x: number, y: number, th: Theme, align?: CanvasTextAlign, color?: string, size?: number, weight?: number) => void;
  readonly strip: (g: Ctx, w: number, th: Theme, u: number, ms: number, rows: readonly (readonly [from: number, text: string])[]) => void;
  readonly fitSize: (g: Ctx, text: string, room: number, size: number, weight?: number) => number;
  readonly candle: (g: Ctx, x: number, width: number, c: Candle, y: (price: number) => number, th: Theme, alpha?: number) => void;
}
export interface ArgusFigureWords {
  readonly calm: string; readonly warns: string; readonly rises: string; readonly rose: string; readonly falls: string; readonly stays: string; readonly stayed: string; readonly marks: string;
  /** Over the bars, and the three hours' names beside them. */
  readonly moved: string; readonly names: readonly [string, string, string];
}

/** From the bar's catalogue, which every page has: the Guide need not load Argus's words for it (argus-words.ts). */
const NAME = CONTROL_BY_ID.get('argus')!.label();
const MS = 24_000, STEPS = 12, STRIP = 44, CHART = 108, HEAD = 40, ROW = 17, HEIGHT = STRIP + 2 + CHART + HEAD + 4 * ROW + 8;
/** The closes of an hour, five minutes apart, in per cent of the price at which the warning came; and how much the price moved in it. */
const BEFORE = { closes: [0.02, -0.07, 0.03, 0.1, 0.02, -0.06, 0.05, -0.02, 0.07, 0.01, -0.05, 0], size: 0.4 };
const AFTER = [
  { closes: [0.1, 0.05, 0.27, 0.46, 0.38, 0.62, 0.86, 0.77, 0.98, 1.2, 1.1, 1.24], size: 1.3, came: true },
  { closes: [-0.06, -0.21, -0.14, -0.4, -0.61, -0.5, -0.78, -1, -0.88, -1.08, -1.25, -1.16], size: 1.3, came: true },
  { closes: [0.05, -0.02, 0.07, 0.02, -0.05, 0.03, 0.08, 0.01, -0.04, 0.04, -0.01, 0.03], size: 0.3, came: false },
] as const;
/** When each part begins, as a share of the whole: the calm hour is over, the warning, the three hours (each takes `HOUR`, then stands), what the marks say. */
const CALM = 0.1, WARNS = 0.12, FROM = [0.24, 0.46, 0.65], HOUR = 0.13, TURN = 0.02, MARKS = 0.88, MOST = 1.45;

export function argusScene(k: ArgusFigureKit, words: () => ArgusFigureWords): Scene {
  return { duration: MS, rest: 0.95, height: HEIGHT, draw(g, w, _h, u, th) {
    g.fillStyle = th.bg; g.fillRect(0, 0, w, HEIGHT);
    // Two hours side by side, and past the second the place where its mark stands once it is over.
    const said = words(), x0 = 8, x1 = w - 8, slot = (x1 - x0 - 15) / (2 * STEPS), mid = Math.round(x0 + STEPS * slot), end = Math.round(mid + STEPS * slot), top = STRIP + 2, foot = top + CHART, y = (p: number): number => top + CHART / 2 - p / MOST * (CHART / 2 - 6);
    const on = k.smooth((u - WARNS) / 0.015), under = u < FROM[1]! ? 0 : u < FROM[2]! ? 1 : 2, gone = (i: number): number => Math.max(0, Math.min(1, (u - FROM[i]!) / HOUR));
    const form = (i: number): Mark['form'] => gone(i) < 1 ? 'half' : AFTER[i]!.came ? 'full' : 'hollow', pale = (alpha: number, draw: () => void): void => { if (alpha <= 0) return; g.save(); g.globalAlpha = alpha; draw(); g.restore(); };
    g.fillStyle = th.panel; g.fillRect(x0, top, x1 - x0, CHART); g.strokeStyle = th.line; g.lineWidth = 1; g.strokeRect(x0 + 0.5, top + 0.5, x1 - x0 - 1, CHART - 1);
    // The hour the warning speaks of, and the price it was given at.
    pale(0.07 * on, () => { g.fillStyle = th.text; g.fillRect(mid, top, end - mid, CHART); }); pale(0.35 * on, () => { g.fillStyle = th.text; for (let x = mid + 4; x < end; x += 6) g.fillRect(x, Math.round(y(0)), 3, 1); });
    const hour = (closes: readonly number[], from: number, x: number, share: number, alpha: number): void => closes.forEach((to, i) => {
      // The candle under way grows with its five minutes.
      const age = share * STEPS - i; if (age <= 0 || alpha <= 0) return; const open = closes[i - 1] ?? from, close = open + (to - open) * Math.min(1, age), wick = 0.03 + (i * 7 % 5) / 90;
      k.candle(g, x + (i + 0.5) * slot, Math.max(3, slot * 0.62), { open, close, high: Math.max(open, close) + wick, low: Math.min(open, close) - wick }, y, th, alpha);
    });
    hour(BEFORE.closes, 0.05, x0, u / CALM, 1);
    // The hour under way is drawn in candles; one played before it stays as a line.
    AFTER.forEach((a, i) => {
      if (u < FROM[i]!) return; const past = i < under ? k.smooth((u - FROM[i + 1]!) / 0.015) : 0; hour(a.closes, 0, mid, gone(i), 1 - past);
      pale(0.6 * past, () => { g.strokeStyle = th.text; g.lineWidth = 1.25; g.lineJoin = 'round'; g.beginPath(); g.moveTo(mid, y(0)); a.closes.forEach((p, n) => g.lineTo(mid + (n + 0.5) * slot, y(p))); g.stroke(); });
      if (gone(i) === 1) paintMark(g, x1 - 7, y(a.closes[STEPS - 1]!), form(i), false, th.text, th.panel);
    });
    // The clock stands over the moment it starts at: at rest, then an hour that runs out, and wound up again for the next.
    const wound = under < 2 ? k.smooth((u - FROM[under + 1]! + TURN) / TURN) : 0, left = on * Math.max(1 - gone(under), wound), cy = top + 17, minutes = Math.ceil(left * 60);
    pale(0.5 * on, () => { g.fillStyle = th.text; g.fillRect(mid, cy, 1, foot - cy); }); g.fillStyle = th.panel; g.beginPath(); g.arc(mid + 0.5, cy, 14, 0, Math.PI * 2); g.fill();
    pale(left > 0 ? 0.25 : 0.5, () => { g.strokeStyle = th.text; g.lineWidth = 1.4; g.beginPath(); g.arc(mid + 0.5, cy, 11, 0, Math.PI * 2); g.stroke(); });
    if (minutes > 0) { g.strokeStyle = th.text; g.lineWidth = 3; g.beginPath(); g.arc(mid + 0.5, cy, 11, (1.5 - 2 * left) * Math.PI, 1.5 * Math.PI); g.stroke(); k.note(g, String(minutes), mid + 0.5, cy + 0.5, th, 'center', th.text, 10.5, 700); }
    k.note(g, NAME, mid - 19, cy, th, 'right', th.text, 11, 600);
    // Its mark on the time axis: half until the hour is over, then filled or hollow.
    pale(on, () => paintMark(g, mid + 0.5, foot, wound > 0.5 ? 'half' : form(under), false, th.text, th.bg));
    const before = t('The hour before'), after = t('The hour after'), half = mid - x0 - 16;
    k.note(g, before, (x0 + mid) / 2, foot + 11, th, 'center', th.muted, k.fitSize(g, before, half, 10.5)); pale(on, () => k.note(g, after, (mid + end) / 2, foot + 11, th, 'center', th.muted, k.fitSize(g, after, half, 10.5)));
    // How much the price moved, on one scale: in the hour before, and in each that followed. What the first one's end is held against goes down through them.
    const names = Math.round(Math.max(92, Math.min(190, w * 0.34))), bar = x0 + names, room = x1 - 46 - bar, long = (size: number): number => size / AFTER[0]!.size * room, line = foot + HEAD;
    k.note(g, said.moved, x0, line - 9, th, 'left', th.text, k.fitSize(g, said.moved, x1 - x0, 11, 600), 600);
    const row = (i: number, name: string, size: number, share: number, mark: Mark['form'] | null): void => {
      const at = line + (i + 0.5) * ROW, ink = mark ? th.text : th.muted; k.note(g, name, x0 + 14, at, th, 'left', ink, k.fitSize(g, name, names - 20, 11)); if (mark) paintMark(g, x0 + 4.5, at, mark, false, th.text, th.bg);
      pale(mark ? 1 : 0.38, () => { g.fillStyle = th.text; g.fillRect(bar, at - 3.5, Math.max(1, long(size * share)), 7); }); k.note(g, `${(size * share).toFixed(1)} %`, x1, at, th, 'right', ink, 11, mark ? 600 : 400);
    };
    row(0, before, BEFORE.size, Math.min(1, u / CALM), null); AFTER.forEach((a, i) => { if (u >= FROM[i]!) row(i + 1, said.names[i]!, a.size, gone(i), form(i)); });
    pale(0.3, () => { g.fillStyle = th.text; g.fillRect(bar - 1, line, 1, 4 * ROW); if (u >= FROM[0]!) for (let at = line + ROW; at < line + 4 * ROW; at += 4) g.fillRect(Math.round(bar + long(BEFORE.size)), at, 1, 2); });
    k.strip(g, w, th, u, MS, [[0, said.calm], [WARNS, said.warns], [FROM[0]!, said.rises], [FROM[0]! + HOUR, said.rose], [FROM[1]!, said.falls], [FROM[2]!, said.stays], [FROM[2]! + HOUR, said.stayed], [MARKS, said.marks]]);
  } };
}
