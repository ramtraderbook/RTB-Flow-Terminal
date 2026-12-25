import { buildLut } from '../heatmap/lut.ts';
import { el } from '../dom.ts';
import { isCoarse } from '../device.ts';
import { t, tc } from '../i18n.ts';
import { anchorDay } from '../format.ts';
import { laneColorsFor } from '../cvd/colors.ts';
import { argusScene } from '../inner/argus-figure.ts';
import { stripeScene } from '../inner/argus-stripe-figure.ts';
import type { FigureId } from './content.ts';
import { tg } from './words.ts';
import { BALANCED_RATIO, ratioWords } from '../mirror.ts';
import { LANE_SAMPLE, laneSample, lookWords } from '../levels-look.ts';
import { STRENGTH_EVEN, dominance } from '../positions/model.ts';
import { zoneName } from '../macro/compass-words.ts';
import { AIMS, EXAMPLE, dayAt, paintDots, partIn } from '../macro/horizon-dots.ts';
import { HIGH, LIT, LOW, lampInks, meter, spotOf, turnOf, type Meter } from '../macro/meter.ts';
import { LIFE, LIFE_DAYS, LIFE_TOP, ORDER, PLACES, TURNS, coinInk, left, macroParts, partText, partTitle, type Part } from './macro-map.ts';
import { skironScene } from '../inner/skiron-figure.ts';
import { ANEW, ASKS, ENDS, FADES, READ, SUPPOSED, TODAY, ZONES, ZONE_COUNT, knownAt, lineAt, needleAt, signals, zoneAt } from '../plus/demo/compass-line.ts';

/**
 * The guide's animated figures. Each is a small scene drawn on a canvas from the page's own colours and colour ramp, looping while it is
 * on screen, with a play/pause button and a slider to scrub through it. They are drawings of how the page behaves, not recordings of it,
 * so they stay sharp at any size, follow the theme, and cost nothing to download.
 */

export interface Theme { bg: string; panel: string; text: string; muted: string; line: string; bid: string; ask: string; ui: string; plus: string; dark: boolean; lut: Uint8Array }

export interface Scene {
  /** Length of one loop in ms. */
  duration: number;
  /** Where the loop rests when motion is reduced, or when a scene is paused on first show. */
  rest: number;
  height: number;
  draw(g: Ctx, w: number, h: number, u: number, th: Theme, pointer: { x: number; y: number } | null): void;
  /** What the part under the pointer is, for scenes that explain themselves on hover. */
  describe?(w: number, h: number, x: number, y: number): string | null;
}
type Ctx = CanvasRenderingContext2D;

// ---- shared helpers ----------------------------------------------------------------------------------------------------------------

const clamp = (v: number, lo = 0, hi = 1): number => Math.max(lo, Math.min(hi, v));
const smooth = (x: number): number => { const t = clamp(x); return t * t * (3 - 2 * t); };
/** 0 → 1 → 0 over the unit interval, eased, with a pause at each end. */
const breathe = (u: number, hold = 0.12): number => { const t = u < 0.5 ? u * 2 : (1 - u) * 2; return smooth((t - hold) / (1 - 2 * hold)); };
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
const money = (v: number): string => v >= 1e6 ? `$${(v / 1e6).toFixed(v >= 1e7 ? 0 : 1)}M` : v >= 500 ? `$${Math.round(v / 1e3)}k` : '$0';
const priceText = (v: number): string => Math.round(v).toLocaleString('en-US');
const font = (g: Ctx, size: number, weight = 400): void => { g.font = `${weight} ${size}px ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif`; };

let lutLight: Uint8Array | null = null, lutDark: Uint8Array | null = null;
export function readTheme(): Theme {
  const root = document.documentElement, cs = getComputedStyle(root), get = (name: string, fallback: string): string => cs.getPropertyValue(name).trim() || fallback;
  const dark = root.dataset.theme === 'dark';
  return { bg: get('--bg', '#fff'), panel: get('--panel', '#fff'), text: get('--text', '#1b1d21'), muted: get('--muted', '#7b8088'), line: get('--line', '#e7e9ec'), bid: get('--bid', '#0fa44a'), ask: get('--ask', '#e0066f'), ui: get('--ui', '#2f6bff'), plus: get('--plus', '#8a3ffc'), dark,
    lut: dark ? (lutDark ??= buildLut(true)) : (lutLight ??= buildLut(false)) };
}
const ramp = (th: Theme, s: number, alpha = 1): string => { const i = Math.round(clamp(s) * 255) * 4; return `rgba(${th.lut[i]}, ${th.lut[i + 1]}, ${th.lut[i + 2]}, ${alpha})`; };

// ---- a small made-up market ---------------------------------------------------------------------------------------------------------

const MARK = 85_000;
/** Resting walls: price, strength 0..1 (log-size), and the part of the time span (0..1) they were there. */
const WALLS: { p: number; s: number; a: number; b: number }[] = [
  { p: MARK + 430, s: 0.92, a: 0.04, b: 1 }, { p: MARK + 170, s: 0.55, a: 0.28, b: 0.88 }, { p: MARK + 720, s: 0.72, a: 0.0, b: 0.62 }, { p: MARK + 980, s: 0.5, a: 0.42, b: 1 },
  { p: MARK + 300, s: 0.38, a: 0.0, b: 0.3 }, { p: MARK - 190, s: 0.62, a: 0.08, b: 1 }, { p: MARK - 460, s: 0.95, a: 0.0, b: 0.84 }, { p: MARK - 820, s: 0.52, a: 0.2, b: 1 },
  { p: MARK - 320, s: 0.42, a: 0.55, b: 1 }, { p: MARK - 1000, s: 0.7, a: 0.35, b: 0.95 }, { p: MARK + 560, s: 0.33, a: 0.7, b: 1 }, { p: MARK - 90, s: 0.3, a: 0.15, b: 0.5 },
];
const sizeOf = (s: number): number => 2e6 * Math.exp(3.0 * s);
const NOISE = Array.from({ length: 70 }, (_, i) => ({ p: MARK - 1150 + ((i * 937) % 2300), s: 0.08 + ((i * 53) % 21) / 100, a: ((i * 31) % 70) / 100, b: Math.min(1, ((i * 31) % 70) / 100 + 0.2 + ((i * 17) % 40) / 100) }));
const CANDLES = Array.from({ length: 40 }, (_, i) => {
  const at = (k: number): number => MARK + 240 * Math.sin(k * 0.33) + 130 * Math.sin(k * 0.91 + 1) - 40;
  const open = at(i), close = at(i + 1), wick = 40 + ((i * 29) % 90);
  return { open, close, high: Math.max(open, close) + wick, low: Math.min(open, close) - wick * 0.8 };
});

interface Dom { t0: number; t1: number; p0: number; p1: number }
interface Box { x: number; y: number; w: number; h: number }
const xOf = (b: Box, d: Dom, t: number): number => b.x + (t - d.t0) / (d.t1 - d.t0) * b.w;
const yOf = (b: Box, d: Dom, p: number): number => b.y + b.h - (p - d.p0) / (d.p1 - d.p0) * b.h;

function niceStep(span: number, target: number): number {
  const raw = span / target, mag = 10 ** Math.floor(Math.log10(raw)), f = raw / mag;
  return (f < 1.5 ? 1 : f < 3.5 ? 2 : f < 7.5 ? 5 : 10) * mag;
}

interface ChartOptions { heat?: 'colour' | 'none'; candles?: boolean; mark?: boolean; axis?: boolean; timeGrid?: boolean; tFrom?: number; window?: [number, number]; candleSlots?: number }

/** The chart: grid, the map as streaks, candles and the mark line, clipped to `b`. `window` shifts which sizes get a colour (the contrast slider). */
function chart(g: Ctx, b: Box, d: Dom, th: Theme, o: ChartOptions = {}): void {
  g.save();
  g.fillStyle = th.panel; g.fillRect(b.x, b.y, b.w, b.h);
  g.beginPath(); g.rect(b.x, b.y, b.w, b.h); g.clip();
  const step = niceStep(d.p1 - d.p0, 6);
  g.strokeStyle = th.line; g.lineWidth = 1; g.globalAlpha = 0.7; g.beginPath();
  for (let p = Math.ceil(d.p0 / step) * step; p <= d.p1; p += step) { const y = Math.round(yOf(b, d, p)) + 0.5; g.moveTo(b.x, y); g.lineTo(b.x + b.w, y); }
  if (o.timeGrid !== false) for (let t = 0.2; t < 1; t += 0.2) { const x = Math.round(xOf(b, d, t)) + 0.5; g.moveTo(x, b.y); g.lineTo(x, b.y + b.h); }
  g.stroke(); g.globalAlpha = 1;
  if (o.heat !== 'none') {
    const [lo, hi] = o.window ?? [0, 1], span = Math.max(hi - lo, 0.05);
    const band = Math.max(3, (34 / (d.p1 - d.p0)) * b.h);
    for (const w of [...NOISE, ...WALLS]) {
      const s = (w.s - lo) / span; if (s <= 0.02) continue;
      const a = Math.max(w.a, o.tFrom ?? 0), x0 = xOf(b, d, a), x1 = xOf(b, d, w.b); if (x1 <= x0) continue;
      g.fillStyle = ramp(th, clamp(s), clamp(s * 3));
      g.fillRect(x0, yOf(b, d, w.p) - band / 2, x1 - x0, band);
    }
  }
  if (o.candles !== false) {
    const slot = b.w / (d.t1 - d.t0) / CANDLES.length, cw = Math.max(1.5, slot * 0.62);
    CANDLES.forEach((c, i) => {
      const x = xOf(b, d, (i + 0.5) / CANDLES.length); if (x < b.x - cw || x > b.x + b.w + cw) return;
      const up = c.close >= c.open, col = up ? th.bid : th.ask;
      g.strokeStyle = th.text; g.lineWidth = 1; g.beginPath(); g.moveTo(x, yOf(b, d, c.high)); g.lineTo(x, yOf(b, d, c.low)); g.stroke();
      g.fillStyle = col; const y0 = yOf(b, d, Math.max(c.open, c.close)), y1 = yOf(b, d, Math.min(c.open, c.close)); g.fillRect(x - cw / 2, y0, cw, Math.max(1.5, y1 - y0));
    });
  }
  if (o.mark !== false) { const y = yOf(b, d, MARK); g.strokeStyle = th.ask; g.setLineDash([4, 3]); g.beginPath(); g.moveTo(b.x, y + 0.5); g.lineTo(b.x + b.w, y + 0.5); g.stroke(); g.setLineDash([]); }
  g.restore();
  g.strokeStyle = th.line; g.lineWidth = 1; g.strokeRect(b.x + 0.5, b.y + 0.5, b.w - 1, b.h - 1);
  if (o.axis !== false) {
    g.fillStyle = th.muted; font(g, 10); g.textAlign = 'left'; g.textBaseline = 'middle';
    for (let p = Math.ceil(d.p0 / step) * step; p <= d.p1; p += step) { const y = yOf(b, d, p); if (y > b.y + 6 && y < b.y + b.h - 6) g.fillText(priceText(p), b.x + b.w + 6, y); }
  }
}

/** The profile: the book right now as bars to the left of the box's right edge, asks above the mark and bids below. */
function profile(g: Ctx, b: Box, d: Dom, th: Theme, at = 1): void {
  g.save(); g.beginPath(); g.rect(b.x, b.y, b.w, b.h); g.clip();
  g.fillStyle = th.panel; g.fillRect(b.x, b.y, b.w, b.h);
  for (const w of WALLS) {
    if (w.b < 0.8) continue;
    const y = yOf(b, d, w.p), len = (b.w - 6) * clamp(w.s * 1.05) * at, h = Math.max(3, (30 / (d.p1 - d.p0)) * b.h);
    g.fillStyle = w.p > MARK ? th.ask : th.bid; g.globalAlpha = 0.85; g.fillRect(b.x + b.w - len, y - h / 2, len, h);
  }
  g.restore(); g.strokeStyle = th.line; g.strokeRect(b.x + 0.5, b.y + 0.5, b.w - 1, b.h - 1);
}

/** A keyboard key or pointer action as a small pill. */
function badge(g: Ctx, text: string, x: number, y: number, th: Theme, active = 1): number {
  font(g, 11, 600); const w = g.measureText(text).width + 16;
  g.save(); g.globalAlpha = 0.55 + 0.45 * active;
  g.fillStyle = th.text; g.beginPath(); g.roundRect(x, y, w, 22, 6); g.fill();
  g.fillStyle = th.bg; g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillText(text, x + 8, y + 11.5); g.restore();
  return w;
}
/** A mouse pointer with its tip at (x, y). */
function pointer(g: Ctx, x: number, y: number, th: Theme, hand = false): void {
  g.save(); g.translate(x, y); g.fillStyle = th.text; g.strokeStyle = th.bg; g.lineWidth = 1.5; g.lineJoin = 'round';
  g.beginPath();
  if (hand) { g.arc(4, 7, 7, 0, Math.PI * 2); } else { g.moveTo(0, 0); g.lineTo(0, 15); g.lineTo(4, 11.5); g.lineTo(7, 18); g.lineTo(9.5, 17); g.lineTo(6.5, 10.5); g.lineTo(11.5, 10.5); g.closePath(); }
  g.fill(); g.stroke(); g.restore();
}
/** A mouse with a wheel, the wheel lit when `on`. */
function mouseIcon(g: Ctx, x: number, y: number, th: Theme, spin: number): void {
  g.save(); g.translate(x, y); g.strokeStyle = th.text; g.fillStyle = th.panel; g.lineWidth = 1.5;
  g.beginPath(); g.roundRect(0, 0, 22, 34, 11); g.fill(); g.stroke(); g.beginPath(); g.moveTo(0, 14); g.lineTo(22, 14); g.stroke();
  g.fillStyle = th.ui; g.beginPath(); g.roundRect(9, 3 + spin * 6, 4, 8, 2); g.fill(); g.restore();
}
function note(g: Ctx, text: string, x: number, y: number, th: Theme, align: CanvasTextAlign = 'left', color = th.muted, size = 11, weight = 400, pill = false): void {
  font(g, size, weight); g.textAlign = align; g.textBaseline = 'middle';
  if (pill) { const w = g.measureText(text).width + 14, left = align === 'left' ? x - 7 : align === 'right' ? x - w + 7 : x - w / 2; g.save(); g.globalAlpha = 0.88; g.fillStyle = th.panel; g.beginPath(); g.roundRect(left, y - 10, w, 20, 6); g.fill(); g.restore(); }
  g.fillStyle = color; g.fillText(text, x, y);
}
/** The smallest size a picture's words are drawn at. */
const MIN_TEXT = 8;
/** The size, at most `size`, at which `text` fits in `room` px, or `min` where it is too wide even then: on a phone a figure's box is a third of the screen. */
export function fitSize(g: Ctx, text: string, room: number, size: number, weight = 400, min = MIN_TEXT): number {
  font(g, size, weight); const width = g.measureText(text).width;
  return width <= room || !(width > 0) ? size : Math.max(min, Math.floor(size * room / width * 10) / 10);
}
/** Whether every character of `s` lies in one of `ranges` (code points, both ends included). */
const within = (s: string, ...ranges: readonly (readonly [number, number])[]): boolean => [...s].every(c => { const p = c.codePointAt(0)!; return ranges.some(([lo, hi]) => p >= lo && p <= hi); });
const HIRAGANA = [0x3041, 0x309f] as const, KANJI = [0x3400, 0x9fff] as const, CJK_MARKS = [[0x3000, 0x303f], [0xff01, 0xff0f], [0xff1a, 0xff20]] as const;
/** A word a Japanese or Chinese phrase ends with (a particle written in hiragana, a Chinese function word, punctuation), and one a Chinese phrase starts with. */
const phraseEnd = (w: string): boolean => within(w, HIRAGANA) || within(w, ...CJK_MARKS) || ([...w].length === 1 && '与也或是和及的'.includes(w));
const phraseStart = (w: string): boolean => [...w].length === 1 && '与也或是和及'.includes(w);
/** A kanji with the kana written after it (買い, 動かす): one word, which word breaks made from a dictionary keep whole. */
const kanjiKana = (s: string): boolean => { const c = [...s]; return c.some((x, i) => i + 1 < c.length && within(x, KANJI) && within(c[i + 1]!, HIRAGANA)); };
type WordBreaks = { segment(text: string): Iterable<{ segment: string }> };
const browserBreaks = (): WordBreaks | null => { const S = (Intl as { Segmenter?: typeof Intl.Segmenter }).Segmenter; return S ? new S(undefined, { granularity: 'word' }) : null; };
/**
 * Where a text written without spaces may break: at a phrase's edge, from the browser's own word breaks ("買い板と / 売り板はほぼ同じ",
 * "既无买盘 / 也无卖盘"). Not at every word's edge: those split a compound ("売り / 板"). None without word breaks, and none from breaks
 * made without a dictionary, which split a word's kana from its kanji ("買 / い") and so cannot tell a particle from them.
 */
export function phraseEdges(text: string, breaks: WordBreaks | null = browserBreaks()): number[] {
  if (!breaks) return [];
  const words: string[] = [];
  for (const { segment } of breaks.segment(text)) {
    // A run of hiragana is one word here (または, never また / は).
    if (words.length && within(segment, HIRAGANA) && within(words[words.length - 1]!, HIRAGANA)) words[words.length - 1] += segment; else words.push(segment);
  }
  if (kanjiKana(text) && !words.some(kanjiKana)) return [];
  const out: number[] = [];
  let at = 0;
  words.forEach((word, k) => { at += [...word].length; if (k < words.length - 1 && (phraseEnd(word) || phraseStart(words[k + 1]!))) out.push(at); });
  return out;
}
/**
 * `text` in at most two lines for `room`: one line at `size`, or a little smaller (to 85 %, and not under 10 px: smaller than that, two
 * lines read better); else two, broken at the space (or, in a script written without spaces, the phrase's edge: `phraseEdges`) that leaves
 * the wider line narrowest, smaller where two are too wide; one line where there is nowhere to break. Never below `MIN_TEXT`, so `fits` says
 * whether the lines are in fact no wider than `room`.
 */
export function fitLines(g: Ctx, text: string, room: number, size: number, weight = 400): { lines: string[]; size: number; fits: boolean } {
  font(g, size, weight);
  const whole = g.measureText(text).width;
  if (!(whole > room)) return { lines: [text], size, fits: true }; // it fits, or cannot be measured
  const shrunk = Math.floor(size * room / whole * 10) / 10;
  if (shrunk >= Math.max(MIN_TEXT, size * 0.85, Math.min(size, 10))) return { lines: [text], size: shrunk, fits: true };
  const chars = [...text], spaces = chars.flatMap((c, i) => (c === ' ' ? [i] : []));
  let cuts = spaces.length ? spaces : phraseEdges(text);
  // With no phrase's edge found (no word breaks in this browser) and one line too wide even at the smallest size: any character, rather
  // than words cut off at the picture's edge.
  if (!cuts.length && whole * MIN_TEXT / size > room) cuts = chars.map((_, i) => i).slice(1);
  let best: { lines: string[]; width: number } | null = null;
  for (const i of cuts) {
    const lines = [chars.slice(0, i).join('').trimEnd(), chars.slice(i).join('').trimStart()];
    if (!lines[0] || !lines[1]) continue;
    const width = Math.max(...lines.map(line => g.measureText(line).width));
    if (!best || width < best.width) best = { lines, width };
  }
  const [lines, width] = best ? [best.lines, best.width] : [[text], whole];
  const at = width <= room ? size : Math.max(MIN_TEXT, Math.floor(size * room / width * 10) / 10);
  return { lines, size: at, fits: width * at / size <= room };
}
/** Draw `text` as `fitLines` fits it, centred on `y`, its lines `lead` times their size apart. */
function fitNote(g: Ctx, text: string, x: number, y: number, room: number, th: Theme, color: string, size: number, weight = 400, lead = 1.25): void {
  const fit = fitLines(g, text, room, size, weight), step = fit.size * lead;
  fit.lines.forEach((line, i) => note(g, line, x, y + (i - (fit.lines.length - 1) / 2) * step, th, 'left', color, fit.size, weight));
}

// ---- the scenes ----------------------------------------------------------------------------------------------------------------------

const REGIONS = (w: number, h: number): { id: string; box: Box; title: string; text: string }[] => {
  const top = 28, flowW = Math.round(w * 0.17), left = 6 + flowW + 6, usable = w - left, chartH = Math.round((h - top - 12) * 0.62), lowerH = Math.round((h - top - 12 - chartH - 8) / 2);
  const chartW = Math.round(usable * 0.62), profileW = Math.round(usable * 0.08), bookX = left + chartW + profileW + 44;
  return [
    { id: 'toolbar', box: { x: 6, y: 4, w: w - 12, h: 20 }, title: tg('Toolbar'), text: tg('The toolbar: market, timeframe, which panes to show, colours, exchanges, Screenshot and Guide.') },
    { id: 'flow', box: { x: 6, y: top, w: flowW, h: h - top - 6 }, title: tg('Flow column'), text: tg('The flow column: what each exchange bought and sold at market, spot and perpetual each in a colour of its own, the biggest exchange first.') },
    { id: 'chart', box: { x: left, y: top, w: chartW, h: chartH }, title: tg('The chart'), text: tg('The chart: candles show what price did, and the coloured map behind them is the order book through time. Warmer means more size waiting at that price.') },
    { id: 'profile', box: { x: left + chartW, y: top, w: profileW, h: chartH }, title: tg('Profile'), text: tg('The profile: the order book right now, one bar per price. Above the price are asks (sellers) in the sell colour, below are bids (buyers) in the buy colour.') },
    { id: 'depth', box: { x: left, y: top + chartH + 8, w: chartW + profileW, h: lowerH }, title: tg('Depth'), text: tg('The Depth pane: total bid and ask liquidity near the price, over time.') },
    { id: 'oi', box: { x: left, y: top + chartH + 16 + lowerH, w: chartW + profileW, h: lowerH }, title: tg('Open interest'), text: tg('The Open Interest pane: how many contracts are open, and how that changes with each candle.') },
    { id: 'book', box: { x: bookX, y: top, w: w - bookX - 6, h: h - top - 6 }, title: tg('Order book'), text: tg('The order book ladder: every price with the size resting there, one column per exchange and a bar for the combined size.') },
  ];
};

const anatomy: Scene = {
  duration: 9000, rest: 0.25, height: 330,
  draw(g, w, h, u, th, ptr) {
    const regions = REGIONS(w, h), by = Object.fromEntries(regions.map(r => [r.id, r.box])) as Record<string, Box>;
    g.fillStyle = th.bg; g.fillRect(0, 0, w, h);
    // toolbar strip
    g.fillStyle = th.panel; g.fillRect(by.toolbar!.x, by.toolbar!.y, by.toolbar!.w, by.toolbar!.h); g.strokeStyle = th.line; g.strokeRect(by.toolbar!.x + 0.5, by.toolbar!.y + 0.5, by.toolbar!.w - 1, by.toolbar!.h - 1);
    let x = by.toolbar!.x + 8; for (const label of ['BTC', '1h', 'Profile', 'Depth', 'OI', 'Footprint', 'Volume', 'Trades']) { const shown = t(label); font(g, 10, 600); const tw = g.measureText(shown).width + 10; g.fillStyle = label === 'Profile' || label === 'Depth' || label === 'OI' ? th.text : th.line; g.beginPath(); g.roundRect(x, by.toolbar!.y + 4, tw, 12, 3); g.fill(); g.fillStyle = label === 'Profile' || label === 'Depth' || label === 'OI' ? th.bg : th.muted; g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillText(shown, x + 5, by.toolbar!.y + 10.5); x += tw + 5; }
    const live = 0.84 + 0.05 * Math.sin(u * Math.PI * 2);
    const d: Dom = { t0: 0, t1: 1, p0: MARK - 1250, p1: MARK + 1250 };
    miniFlow(g, by.flow!, th);
    chart(g, by.chart!, d, th, { axis: false });
    profile(g, by.profile!, d, th, live);
    // depth + OI
    for (const id of ['depth', 'oi'] as const) { const b = by[id]!; g.fillStyle = th.panel; g.fillRect(b.x, b.y, b.w, b.h); g.strokeStyle = th.line; g.strokeRect(b.x + 0.5, b.y + 0.5, b.w - 1, b.h - 1); note(g, id === 'depth' ? t('Depth') : t('Open interest'), b.x + 6, b.y + 9, th, 'left', th.text, 10, 650); }
    { const b = by.depth!; for (let i = 0; i < 46; i++) { const bx = b.x + 8 + i * ((b.w - 16) / 46), hh = (b.h - 20) / 2 * (0.5 + 0.4 * Math.sin(i * 0.6) * Math.cos(i * 0.21)); g.fillStyle = th.ask; g.globalAlpha = 0.7; g.fillRect(bx, b.y + b.h / 2 + 4 - hh, 4, hh); g.fillStyle = th.bid; g.fillRect(bx, b.y + b.h / 2 + 4, 4, hh * 0.9); g.globalAlpha = 1; } }
    { const b = by.oi!; g.strokeStyle = th.text; g.lineWidth = 1.5; g.beginPath(); for (let i = 0; i <= 60; i++) { const px = b.x + 8 + i * ((b.w - 16) / 60), py = b.y + b.h - 8 - (b.h - 22) * (0.45 + 0.3 * Math.sin(i * 0.12) + 0.12 * Math.sin(i * 0.5)); i ? g.lineTo(px, py) : g.moveTo(px, py); } g.stroke(); g.lineWidth = 1; }
    // order book ladder
    { const b = by.book!; g.fillStyle = th.panel; g.fillRect(b.x, b.y, b.w, b.h); g.strokeStyle = th.line; g.strokeRect(b.x + 0.5, b.y + 0.5, b.w - 1, b.h - 1);
      const rows = Math.floor((b.h - 8) / 9), mid = Math.floor(rows / 2);
      for (let i = 0; i < rows; i++) { const ask = i < mid, k = ask ? mid - i : i - mid + 1, len = (b.w - 10) * clamp(0.15 + 0.7 * Math.abs(Math.sin(k * 1.7)) * Math.exp(-k / 14)) * live; g.fillStyle = ask ? th.ask : th.bid; g.globalAlpha = 0.45; g.fillRect(b.x + 4, b.y + 4 + i * 9, len, 7); g.globalAlpha = 1; } }
    if (ptr) { const hit = regions.find(r => ptr.x >= r.box.x && ptr.x <= r.box.x + r.box.w && ptr.y >= r.box.y && ptr.y <= r.box.y + r.box.h && r.id !== 'toolbar') ?? regions.find(r => r.id === 'toolbar' && ptr.y <= 26);
      if (hit) { g.strokeStyle = th.ui; g.lineWidth = 2.5; g.strokeRect(hit.box.x + 1, hit.box.y + 1, hit.box.w - 2, hit.box.h - 2); g.lineWidth = 1; badge(g, hit.title, Math.min(hit.box.x + 8, w - 110), hit.box.y + 8, th); } }
    else { // with no pointer, the parts introduce themselves one after another
      const hit = regions[Math.min(regions.length - 1, Math.floor(u * regions.length))]!;
      g.strokeStyle = th.ui; g.lineWidth = 2.5; g.globalAlpha = 0.9; g.strokeRect(hit.box.x + 1, hit.box.y + 1, hit.box.w - 2, hit.box.h - 2); g.lineWidth = 1; g.globalAlpha = 1; badge(g, hit.title, Math.min(hit.box.x + 8, w - 110), hit.box.y + 8, th);
    }
  },
  describe(w, h, x, y) { const hit = REGIONS(w, h).find(r => x >= r.box.x && x <= r.box.x + r.box.w && y >= r.box.y && y <= r.box.y + r.box.h); return hit ? hit.text : null; },
};

const colours: Scene = {
  duration: 8000, rest: 0.5, height: 250,
  draw(g, w, h, u, th) {
    g.fillStyle = th.bg; g.fillRect(0, 0, w, h);
    const slide = Math.sin(u * Math.PI * 2) * 0.5 + 0.5;            // 0: window low (thin liquidity coloured) .. 1: window high (only the biggest)
    const lo = mix(-0.2, 0.55, slide), hi = lo + 0.55;
    const b: Box = { x: 8, y: 8, w: w - 16, h: h - 88 };
    chart(g, b, { t0: 0, t1: 1, p0: MARK - 1200, p1: MARK + 1200 }, th, { candles: false, mark: false, axis: false, window: [lo, hi] });
    // the colour bar with the window outlined on it
    const bar: Box = { x: 8, y: h - 62, w: w - 16, h: 16 };
    for (let i = 0; i < bar.w; i++) { g.fillStyle = ramp(th, i / bar.w); g.fillRect(bar.x + i, bar.y, 1, bar.h); }
    g.strokeStyle = th.text; g.lineWidth = 2; g.strokeRect(bar.x + clamp(lo) * bar.w, bar.y - 3, clamp(hi - clamp(lo)) * bar.w, bar.h + 6); g.lineWidth = 1;
    note(g, tg('small'), bar.x, bar.y + 28, th); note(g, tg('large'), bar.x + bar.w, bar.y + 28, th, 'right');
    note(g, slide < 0.3 ? tg('Window low: thin liquidity gets a colour') : slide > 0.7 ? tg('Window high: only the biggest walls stay coloured') : tg('The window slides along the size axis'), w / 2, bar.y + 28, th, 'center', th.text, 11.5, 600);
    // the slider
    const sx = 16, sw = 120; g.strokeStyle = th.line; g.lineWidth = 3; g.lineCap = 'round'; g.beginPath(); g.moveTo(sx, h - 10); g.lineTo(sx + sw, h - 10); g.stroke(); g.fillStyle = th.ui; g.beginPath(); g.arc(sx + sw * (1 - slide), h - 10, 6, 0, Math.PI * 2); g.fill(); g.lineCap = 'butt'; g.lineWidth = 1;
    note(g, tg('Contrast'), sx + sw + 14, h - 10, th);
  },
};

const recording: Scene = {
  duration: 11000, rest: 0.55, height: 290,
  draw(g, w, h, u, th) {
    g.fillStyle = th.bg; g.fillRect(0, 0, w, h);
    const e = smooth((u - 0.06) / 0.78) * 75;                       // minutes since the page was opened, in a 75 minute view
    const b: Box = { x: 8, y: 26, w: w - 70, h: h - 62 }, d: Dom = { t0: 0, t1: 1, p0: MARK - 1250, p1: MARK + 1250 };
    const since = (75 - e) / 75;                                     // where recording began, as a share of the view
    g.fillStyle = th.panel; g.fillRect(b.x, b.y, b.w, b.h);
    g.save(); g.beginPath(); g.rect(b.x, b.y, b.w, b.h); g.clip();
    const band = Math.max(3, 34 / (d.p1 - d.p0) * b.h), sx = b.x + since * b.w;
    // colour: what was recorded, from the moment the page was opened (walls that came later start later)
    for (const wall of [...NOISE, ...WALLS]) {
      const x0 = sx + (b.x + b.w - sx) * Math.min(0.6, wall.a * 0.4); if (x0 >= b.x + b.w) continue;
      g.fillStyle = ramp(th, wall.s, clamp(wall.s * 3)); g.fillRect(x0, yOf(b, d, wall.p) - band / 2, b.x + b.w - x0, band);
    }
    g.restore();
    g.strokeStyle = th.line; g.strokeRect(b.x + 0.5, b.y + 0.5, b.w - 1, b.h - 1);
    const my = yOf(b, d, MARK); g.strokeStyle = th.ask; g.setLineDash([4, 3]); g.beginPath(); g.moveTo(b.x, my + 0.5); g.lineTo(b.x + b.w, my + 0.5); g.stroke();
    g.strokeStyle = th.text; g.setLineDash([2, 4]); g.beginPath(); g.moveTo(sx + 0.5, b.y); g.lineTo(sx + 0.5, b.y + b.h); g.stroke(); g.setLineDash([]);
    note(g, tg('Page open for'), 10, 12, th, 'left', th.muted, 11); note(g, tg('{n} min', { n: Math.round(e) }), 88, 12, th, 'left', th.text, 12, 700);
    if (since > 0.3) note(g, tg('Not recorded'), b.x + since * b.w * 0.5, b.y + b.h / 2, th, 'center', th.muted, 11, 600);
    if (since < 0.7) note(g, tg('Colour: recorded while the page was open'), Math.max(b.x + 150, sx + (b.x + b.w - sx) / 2), b.y + b.h - 12, th, 'center', th.text, 11, 600);
    // Where the map says when the recording began: the legend's last row in the corner, a sample of the dashed line and the moment, standing
    // still while the line moves (until 2026-11-26 the map printed it beside the line, which carried it along). Gone where the map takes it
    // away: once the line reaches the left edge, the whole view is recorded.
    if (since > 0) {
      const said = tg('Depth recorded from {time}', { time: '14:05' }), size = fitSize(g, said, b.w - 44, 10.5);
      font(g, size); const sw = g.measureText(said).width;
      g.save(); g.globalAlpha = 0.9; g.fillStyle = th.bg; g.beginPath(); g.roundRect(b.x + 6, b.y + 6, sw + 24, 20, 5); g.fill(); g.restore();
      g.strokeStyle = th.muted; g.setLineDash([2, 3]); g.beginPath(); g.moveTo(b.x + 14.5, b.y + 9); g.lineTo(b.x + 14.5, b.y + 23); g.stroke(); g.setLineDash([]);
      note(g, said, b.x + 22, b.y + 16.5, th, 'left', th.muted, size);
    }
    note(g, tg('now'), b.x + b.w, b.y + b.h + 12, th, 'right'); note(g, tg('{n} min ago', { n: 75 }), b.x, b.y + b.h + 12, th, 'left');
  },
};

function zoomScene(axis: 'price' | 'time'): Scene {
  return {
    duration: 7000, rest: 0.4, height: 290,
    draw(g, w, h, u, th) {
      g.fillStyle = th.bg; g.fillRect(0, 0, w, h);
      const b: Box = { x: 8, y: 8, w: w - 78, h: h - 36 };
      const k = breathe(u), z = 1 - 0.6 * k;                         // 1 = whole range, smaller = zoomed in
      const px = axis === 'time' ? 0.88 : 0.62, py = 0.5; // what holds still, as shares of the box: the live edge for time, the current price for price
      const base: Dom = { t0: 0.35, t1: 1, p0: MARK - 1250, p1: MARK + 1250 };
      const d: Dom = { ...base };
      // The wheel on the chart zooms both axes by the same factor, about the live edge and the current price; on the price scale, price alone about the current price.
      { const anchor = mix(base.p1, base.p0, py); d.p0 = anchor + (base.p0 - anchor) * z; d.p1 = anchor + (base.p1 - anchor) * z; }
      if (axis === 'time') { const anchor = mix(base.t0, base.t1, px); d.t0 = anchor + (base.t0 - anchor) * z; d.t1 = anchor + (base.t1 - anchor) * z; }
      chart(g, b, d, th, { axis: true });
      const cx = b.x + px * b.w, cy = b.y + py * b.h;
      g.strokeStyle = th.muted; g.setLineDash([3, 3]); g.beginPath(); g.moveTo(b.x, cy + 0.5); g.lineTo(b.x + b.w, cy + 0.5); if (axis === 'time') { g.moveTo(cx + 0.5, b.y); g.lineTo(cx + 0.5, b.y + b.h); } g.stroke(); g.setLineDash([]);
      if (axis === 'price') pointer(g, b.x + b.w + 34, b.y + 0.3 * b.h, th); else pointer(g, b.x + 0.5 * b.w, b.y + 0.3 * b.h, th);
      const lit = k > 0.04 && k < 0.96 ? 1 : 0;
      badge(g, axis === 'price' ? tg('Wheel on the price scale') : tg('Wheel on the chart'), b.x + 10, b.y + 10, th, lit);
      mouseIcon(g, b.x + b.w - 40, b.y + 10, th, Math.sin(u * Math.PI * 4) * 0.5 + 0.5);
      note(g, axis === 'price' ? (k > 0.5 ? tg('Scrolling forward: zoom in') : tg('Scrolling back: zoom out')) : (k > 0.5 ? tg('Scrolling forward: wider candles') : tg('Scrolling back: more time')), b.x + 14, b.y + b.h - 16, th, 'left', th.text, 11, 600, true);
    },
  };
}

const pan: Scene = {
  duration: 8000, rest: 0.3, height: 290,
  draw(g, w, h, u, th) {
    g.fillStyle = th.bg; g.fillRect(0, 0, w, h);
    const b: Box = { x: 8, y: 8, w: w - 78, h: h - 36 };
    const k = breathe(u, 0.1);
    const base: Dom = { t0: 0.3, t1: 0.95, p0: MARK - 1000, p1: MARK + 1000 };
    const dt = -0.22 * k, dp = 520 * k;                              // dragging the chart toward the lower left reveals the past and higher prices
    const d: Dom = { t0: base.t0 + dt, t1: base.t1 + dt, p0: base.p0 + dp, p1: base.p1 + dp };
    chart(g, b, d, th, { axis: true });
    const sx = b.x + b.w * 0.7, sy = b.y + b.h * 0.7, ex = b.x + b.w * 0.36, ey = b.y + b.h * 0.42;
    const cx = mix(sx, ex, k), cy = mix(sy, ey, k);
    if (k > 0.02) { g.strokeStyle = th.ui; g.lineWidth = 2; g.setLineDash([5, 4]); g.beginPath(); g.moveTo(sx, sy); g.lineTo(cx, cy); g.stroke(); g.setLineDash([]); g.lineWidth = 1; }
    pointer(g, cx, cy, th, k > 0.02 && k < 0.98);
    badge(g, tg('Drag'), b.x + 10, b.y + 10, th, k > 0.02 && k < 0.98 ? 1 : 0);
    note(g, tg('Following the live edge stops; Recenter brings it back'), b.x + 14, b.y + b.h - 16, th, 'left', th.text, 11, 600, true);
  },
};

/**
 * Which band holds more, in the words of the profile's box (`depthBandVerdict` in hover-rows.ts; Karl, 2026-11-21): the heavier side named
 * by its price side with how many times the other it is, as the boxes print a ratio (`ratioWords`); about even under the Mirror's balance;
 * only one side where the other holds nothing. The colour comes from the same test, so "about even" is never in a side's colour. A side not
 * known, below zero or endless counts as nothing, as there.
 */
export function mirrorVerdict(asks: number, bids: number, th: Pick<Theme, 'ask' | 'bid' | 'text' | 'muted'>): { text: string; color: string } {
  const a = Number.isFinite(asks) && asks > 0 ? asks : 0, b = Number.isFinite(bids) && bids > 0 ? bids : 0;
  if (!a && !b) return { text: tg('No bids or asks'), color: th.muted };
  if (!a) return { text: tg('Only bids'), color: th.bid };
  if (!b) return { text: tg('Only asks'), color: th.ask };
  if (Math.max(a, b) / Math.min(a, b) < BALANCED_RATIO) return { text: tg('Bids and asks about even'), color: th.text };
  return a > b ? { text: tg('Asks {ratio} the bids', { ratio: ratioWords(a, b) }), color: th.ask }
    : { text: tg('Bids {ratio} the asks', { ratio: ratioWords(b, a) }), color: th.bid };
}

const mirror: Scene = {
  duration: 9000, rest: 0.55, height: 300,
  draw(g, w, h, u, th) {
    g.fillStyle = th.bg; g.fillRect(0, 0, w, h);
    // a taller profile, drawn bar by bar so the bands can be summed; on a phone it gives up some width (46 % of a wide picture, 40 % of the
    // narrowest) so the box beside it keeps room for its words
    const prof: Box = { x: 8, y: 8, w: Math.round(w * (0.4 + 0.06 * clamp((w - 280) / 320))), h: h - 16 }, d: Dom = { t0: 0, t1: 1, p0: MARK - 1250, p1: MARK + 1250 };
    g.fillStyle = th.panel; g.fillRect(prof.x, prof.y, prof.w, prof.h); g.strokeStyle = th.line; g.strokeRect(prof.x + 0.5, prof.y + 0.5, prof.w - 1, prof.h - 1);
    const k = breathe(u, 0.08), dist = 80 + k * 1050;                // price distance of the pointer from the mark
    const yMark = yOf(prof, d, MARK), yHov = yOf(prof, d, MARK + dist), yMir = yOf(prof, d, MARK - dist);
    g.fillStyle = th.ui; g.globalAlpha = 0.1; g.fillRect(prof.x, yHov, prof.w, yMark - yHov); g.fillRect(prof.x, yMark, prof.w, yMir - yMark); g.globalAlpha = 1;
    let asks = 0, bids = 0;
    for (const wall of WALLS) {
      const y = yOf(prof, d, wall.p), len = (prof.w - 14) * clamp(wall.s * 1.05), hh = 10, within = wall.p > MARK ? wall.p <= MARK + dist : wall.p >= MARK - dist;
      g.fillStyle = wall.p > MARK ? th.ask : th.bid; g.globalAlpha = within ? 0.95 : 0.25; g.fillRect(prof.x + prof.w - 6 - len, y - hh / 2, len, hh); g.globalAlpha = 1;
      if (within) { if (wall.p > MARK) asks += sizeOf(wall.s); else bids += sizeOf(wall.s); }
    }
    g.strokeStyle = th.ask; g.setLineDash([4, 3]); g.beginPath(); g.moveTo(prof.x, yMark + 0.5); g.lineTo(prof.x + prof.w, yMark + 0.5); g.stroke(); g.setLineDash([]);
    for (const y of [yHov, yMir]) { g.strokeStyle = th.ui; g.lineWidth = 1.5; g.beginPath(); g.moveTo(prof.x, y + 0.5); g.lineTo(prof.x + prof.w, y + 0.5); g.stroke(); g.lineWidth = 1; }
    pointer(g, prof.x + prof.w * 0.5, yHov, th);
    // the box: each band's total, then which is heavier in the profile box's words (`mirrorVerdict`), each line fitted to the box
    const bx = prof.x + prof.w + 22, bw = w - bx - 10, room = bw - 24;
    g.fillStyle = th.panel; g.strokeStyle = th.line; g.beginPath(); g.roundRect(bx, 40, bw, 150, 8); g.fill(); g.stroke();
    const away = tg('±${price}  from the price', { price: priceText(dist) }), asksLine = tg('Asks  {amount}', { amount: money(asks) }), bidsLine = tg('Bids  {amount}', { amount: money(bids) });
    note(g, away, bx + 12, 58, th, 'left', th.muted, fitSize(g, away, room, 11, 400));
    note(g, asksLine, bx + 12, 84, th, 'left', th.ask, fitSize(g, asksLine, room, 12.5, 650), 650);
    note(g, bidsLine, bx + 12, 108, th, 'left', th.bid, fitSize(g, bidsLine, room, 12.5, 650), 650);
    // The verdict and the hint under it take two lines where one would be too wide: on a phone the box is a third of the screen.
    const verdict = mirrorVerdict(asks, bids, th);
    fitNote(g, verdict.text, bx + 12, 141, room, th, verdict.color, 13, 700);
    fitNote(g, tg('Move outward: the balance changes'), bx + 12, 173, room, th, th.muted, 10.5);
    // Where it is said: beside the key, after the key's own width ("Hover" is twice as long in some languages), or under it where that is too narrow.
    const hover = badge(g, tg('Hover'), bx, 206, th, 1), where = tg('in the profile or the order book'), beside = w - bx - hover - 14, there = fitLines(g, where, beside, 11);
    if (there.lines.length === 1 && there.fits) fitNote(g, where, bx + hover + 8, 217, beside, th, th.muted, 11);
    else fitNote(g, where, bx + 2, 247, w - bx - 10, th, th.muted, 11);
  },
};

// ---- the flow column ---------------------------------------------------------------------------------------------------------------

const PHI = (1 + Math.sqrt(5)) / 2, FLOW_N = 120;
/** A made-up running delta: a wandering line of `n` points that starts at 0, with a drift and a rhythm of its own. */
const wander = (seed: number, n: number, drift: number, scale = 1): number[] => {
  const out: number[] = []; let v = 0;
  for (let i = 0; i < n; i++) { out.push(v * scale); v += drift + 0.55 * Math.sin(i * 0.23 + seed) + 0.4 * Math.sin(i * 0.071 * (1 + seed % 3) + seed * 2.1) + 0.25 * Math.sin(i * 0.9 + seed * 5); }
  return out;
};
/** Rows of the picture: the aggregate on top, then three exchanges; each has a spot line, a perpetual line, or both. */
const FLOW_ROWS: { name: string | null; spot: number[] | null; perp: number[] | null }[] = [
  { name: null, spot: wander(1.3, FLOW_N, 0.05, 2.2), perp: wander(4.1, FLOW_N, -0.02, 2.6) },
  { name: '#1 BINANCE', spot: wander(2.2, FLOW_N, 0.08), perp: wander(7.7, FLOW_N, 0.01, 1.2) },
  { name: '#2 OKX', spot: null, perp: wander(5.4, FLOW_N, -0.04) },
  { name: '#3 COINBASE', spot: wander(9.2, FLOW_N, 0.03), perp: null },
];
const PRICE_LINE = wander(3.7, FLOW_N, 0.01, 0.8);
/** Where a line rises fastest over `span` points, and where it makes its biggest single step. */
const steepest = (line: number[], span: number): number => { let best = 0, at = 0; for (let i = 0; i + span < line.length; i++) { const rise = line[i + span]! - line[i]!; if (rise > best) { best = rise; at = i; } } return at; };
const biggestStep = (line: number[]): number => { let best = 0, at = 1; for (let i = 1; i < line.length; i++) { const step = Math.abs(line[i]! - line[i - 1]!); if (step > best) { best = step; at = i; } } return at; };
const signedM = (v: number): string => `${v < 0 ? '−' : '+'}$${Math.abs(v).toFixed(1)}M`;

/** The page's flow column in small: a few rows of blue and amber lines, for the picture of the whole page. */
function miniFlow(g: Ctx, b: Box, th: Theme): void {
  const colors = laneColorsFor({ panel: th.panel, text: th.text, bid: th.bid, ask: th.ask, candleUp: th.bid, candleDown: th.ask });
  g.fillStyle = th.panel; g.fillRect(b.x, b.y, b.w, b.h); g.strokeStyle = th.line; g.strokeRect(b.x + 0.5, b.y + 0.5, b.w - 1, b.h - 1);
  const weights = [PHI, 1, 1 / PHI, 1 / PHI ** 2], total = weights.reduce((a, c) => a + c, 0), room = b.h - 14;
  let y = b.y + 4;
  FLOW_ROWS.forEach((row, r) => {
    const rh = room * weights[r]! / total;
    for (const [line, color] of [[row.spot, colors.spot], [row.perp, colors.perp]] as const) {
      if (!line) continue;
      const lo = Math.min(0, ...line), hi = Math.max(0, ...line), span = hi - lo || 1;
      g.strokeStyle = color; g.lineWidth = 1.2; g.beginPath();
      for (let i = 0; i < FLOW_N; i += 3) { const px = b.x + 6 + (i / (FLOW_N - 1)) * (b.w - 12), py = y + 3 + (rh - 6) - (line[i]! - lo) / span * (rh - 6); i ? g.lineTo(px, py) : g.moveTo(px, py); }
      g.stroke(); g.lineWidth = 1;
    }
    y += rh; g.strokeStyle = th.line; g.beginPath(); g.moveTo(b.x, Math.round(y) + 0.5); g.lineTo(b.x + b.w, Math.round(y) + 0.5); g.stroke();
  });
}

const flow: Scene = {
  duration: 14000, rest: 0.9, height: 360,
  draw(g, w, h, u, th) {
    g.fillStyle = th.bg; g.fillRect(0, 0, w, h);
    const colors = laneColorsFor({ panel: th.panel, text: th.text, bid: th.bid, ask: th.ask, candleUp: th.bid, candleDown: th.ask });
    const withMap = w >= 520, colW = withMap ? Math.round(Math.min(w * 0.56, 430)) : w - 16, gutter = Math.min(104, Math.round(colW * 0.3)), plot = { x: 8 + gutter, w: colW - gutter - 18 };
    const priceH = 32, room = h - 16 - priceH, weights = [PHI, 1, 1 / PHI, 1 / PHI ** 2], total = weights.reduce((a, c) => a + c, 0);
    g.fillStyle = th.panel; g.fillRect(8, 8, colW, h - 16); g.strokeStyle = th.line; g.strokeRect(8.5, 8.5, colW - 1, h - 17);
    const grow = smooth((u - 0.04) / 0.5), n = Math.max(2, Math.round(grow * FLOW_N)), X = (i: number): number => plot.x + i / (FLOW_N - 1) * plot.w;
    const rise = steepest(FLOW_ROWS[1]!.spot!, 18), burst = biggestStep(FLOW_ROWS[2]!.perp!);
    let y = 8;
    const callouts: (() => void)[] = [];
    FLOW_ROWS.forEach((row, r) => {
      const rh = room * weights[r]! / total, top = y + 7, ih = rh - 14;
      // the lines, each on its own scale, from zero at the left edge
      const all = [row.spot, row.perp].filter((l): l is number[] => l !== null), lo = Math.min(0, ...all.map(l => Math.min(...l))), hi = Math.max(0, ...all.map(l => Math.max(...l))), pad = (hi - lo) * 0.1;
      const Y = (v: number): number => top + ih - (v - (lo - pad)) / (hi - lo + 2 * pad) * ih;
      g.strokeStyle = th.line; g.setLineDash([3, 3]); g.beginPath(); g.moveTo(plot.x, Math.round(Y(0)) + 0.5); g.lineTo(plot.x + plot.w, Math.round(Y(0)) + 0.5); g.stroke(); g.setLineDash([]);
      for (const [line, color] of [[row.spot, colors.spot], [row.perp, colors.perp]] as const) {
        if (!line) continue;
        g.strokeStyle = color; g.lineWidth = 1.7; g.lineJoin = 'round'; g.beginPath();
        for (let i = 0; i < n; i++) i ? g.lineTo(X(i), Y(line[i]!)) : g.moveTo(X(i), Y(line[i]!));
        g.stroke(); g.lineWidth = 1;
        g.fillStyle = color; g.beginPath(); g.arc(X(n - 1), Y(line[n - 1]!), 3, 0, Math.PI * 2); g.fill();
      }
      // the label, on the left, clear of the lines
      const label = row.name ?? t('ALL VENUES'), lines: [string, string | null][] = [[label, null]];
      if (row.spot) lines.push([`${t('S')} ${signedM(row.spot[n - 1]!)}`, colors.spot]);
      if (row.perp) lines.push([`${t('P')} ${signedM(row.perp[n - 1]!)}`, colors.perp]);
      const first = y + (rh - lines.length * 13) / 2 + 7;
      lines.forEach(([text, dot], i) => {
        const ly = first + i * 13; let lx = 14;
        if (dot) { g.fillStyle = dot; g.beginPath(); g.arc(lx + 3, ly, 3, 0, Math.PI * 2); g.fill(); lx += 11; }
        font(g, i ? 10 : 10.5, i ? 400 : 700); g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillStyle = th.text; g.fillText(text, lx, ly);
      });
      y += rh; g.strokeStyle = th.line; g.beginPath(); g.moveTo(8, Math.round(y) + 0.5); g.lineTo(8 + colW, Math.round(y) + 0.5); g.stroke();
      if (r === 0) {
        // the price, one point a second, under the aggregate
        const lowP = Math.min(...PRICE_LINE), spanP = Math.max(...PRICE_LINE) - lowP || 1;
        g.strokeStyle = th.text; g.globalAlpha = 0.85; g.lineWidth = 1.3; g.beginPath();
        for (let i = 0; i < n; i++) { const py = y + priceH - 6 - (PRICE_LINE[i]! - lowP) / spanP * (priceH - 12); i ? g.lineTo(X(i), py) : g.moveTo(X(i), py); }
        g.stroke(); g.globalAlpha = 1; g.lineWidth = 1;
        font(g, 10.5, 700); g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillStyle = th.text; g.fillText(t('PRICE'), 14, y + priceH / 2);
        y += priceH; g.strokeStyle = th.line; g.beginPath(); g.moveTo(8, Math.round(y) + 0.5); g.lineTo(8 + colW, Math.round(y) + 0.5); g.stroke();
      }
      // what to look at, one thing after another
      if (r === 0 && u < 0.56) callouts.push(() => note(g, tg('Buys minus sells at market, added up over time'), plot.x + 4, 22, th, 'left', th.text, 11, 600, true));
      if (r === 1 && u >= 0.56 && u < 0.72) callouts.push(() => {
        g.strokeStyle = colors.spot; g.lineWidth = 4; g.globalAlpha = 0.35; g.beginPath(); for (let i = rise; i <= rise + 18; i++) i > rise ? g.lineTo(X(i), Y(row.spot![i]!)) : g.moveTo(X(i), Y(row.spot![i]!)); g.stroke(); g.globalAlpha = 1; g.lineWidth = 1;
        note(g, tg('Rising: buyers lift offers faster than sellers hit bids'), plot.x + plot.w, top + 8, th, 'right', th.text, 11, 600, true);
      });
      if (r === 2 && u >= 0.72 && u < 0.86) callouts.push(() => {
        const bx = X(burst), by = Y(row.perp![burst]!), pulse = 0.5 + 0.5 * Math.sin(u * Math.PI * 2 * 9), up = row.perp![burst]! > row.perp![burst - 1]!;
        g.fillStyle = colors.perp; g.globalAlpha = 0.6 + 0.4 * pulse; g.beginPath(); g.moveTo(bx, by + (up ? -9 : 9)); g.lineTo(bx - 4.5, by + (up ? -2 : 2)); g.lineTo(bx + 4.5, by + (up ? -2 : 2)); g.closePath(); g.fill(); g.globalAlpha = 1;
        note(g, tg('A burst of flow'), plot.x + plot.w, top + 6, th, 'right', th.text, 11, 600, true);
      });
    });
    for (const draw of callouts) draw();
    // the shared time cursor: the same moment on every row and on the map
    const cursor = smooth((u - 0.86) / 0.12), frac = mix(0.3, 0.78, cursor), shared = u >= 0.86;
    if (withMap) {
      const mb: Box = { x: colW + 24, y: 8, w: w - colW - 32, h: Math.round((h - 24) * 0.7) }, d: Dom = { t0: 0, t1: 1, p0: MARK - 1250, p1: MARK + 1250 };
      chart(g, mb, d, th, { axis: false, timeGrid: false });
      note(g, tg('Map'), mb.x + 8, mb.y + 12, th, 'left', th.text, 11, 600, true);
      if (shared) {
        const cx = mb.x + frac * mb.w; g.strokeStyle = th.text; g.globalAlpha = 0.75; g.setLineDash([4, 3]); g.beginPath(); g.moveTo(cx + 0.5, mb.y); g.lineTo(cx + 0.5, mb.y + mb.h); g.stroke(); g.setLineDash([]); g.globalAlpha = 1;
        note(g, tg('The same moment on the map'), mb.x + mb.w / 2, mb.y + mb.h + 22, th, 'center', th.text, 11, 600, true);
      }
    }
    if (shared) { const cx = plot.x + frac * plot.w; g.strokeStyle = th.text; g.globalAlpha = 0.75; g.setLineDash([4, 3]); g.beginPath(); g.moveTo(cx + 0.5, 8); g.lineTo(cx + 0.5, h - 8); g.stroke(); g.setLineDash([]); g.globalAlpha = 1; pointer(g, cx, h * 0.62, th); }
  },
};

const FOOT_ROWS: { buy: number; sell: number }[] = [ // bottom to top, price rows of one candle that opened at row 6 and closed at row 1 (closed low)
  { buy: 0.25, sell: 0.6 }, { buy: 0.3, sell: 0.8 }, { buy: 0.5, sell: 0.45 }, { buy: 0.55, sell: 0.5 }, { buy: 0.45, sell: 0.5 }, { buy: 0.5, sell: 0.55 }, { buy: 0.6, sell: 0.5 },
  { buy: 0.5, sell: 0.4 }, { buy: 0.4, sell: 0.2 }, { buy: 2.4, sell: 0.4 }, { buy: 3.2, sell: 0.5 }, { buy: 3.0, sell: 0.3 }, { buy: 1.4, sell: 0.2 },
];
const footprint: Scene = {
  duration: 14000, rest: 0.9, height: 330,
  draw(g, w, h, u, th) {
    g.fillStyle = th.bg; g.fillRect(0, 0, w, h);
    const zoom = smooth((u - 0.06) / 0.2), numbers = smooth((u - 0.2) / 0.12), bars = smooth((u - 0.36) / 0.14), trap = smooth((u - 0.58) / 0.14);
    const cx = w * 0.5, rowsN = FOOT_ROWS.length, top = 28, rowH = (h - top - 30) / rowsN;
    const slotW = mix(60, Math.min(w - 40, 520), zoom), left = cx - slotW / 2;
    g.fillStyle = th.panel; g.fillRect(left, top - 6, slotW, h - top - 18); g.strokeStyle = th.line; g.strokeRect(left + 0.5, top - 5.5, slotW - 1, h - top - 19);
    // the candle (opened high, wicked up, closed low), left of its slot once zoomed
    const candleX = mix(cx, left + 24, smooth(zoom * 1.4)), yRow = (r: number): number => top + (rowsN - 1 - r) * rowH;
    g.strokeStyle = th.text; g.lineWidth = 1.5; g.beginPath(); g.moveTo(candleX, yRow(12) + rowH / 2); g.lineTo(candleX, yRow(0) + rowH / 2); g.stroke(); g.lineWidth = 1;
    g.fillStyle = th.ask; g.fillRect(candleX - 9, yRow(6), 18, yRow(1) - yRow(6) + rowH);
    // rows
    const colL = left + 56, colW = slotW - 64, maxSide = 3.4, maxTotal = Math.max(...FOOT_ROWS.map(r => r.buy + r.sell));
    font(g, 10.5, 500);
    for (let r = 0; r < rowsN; r++) {
      const { buy, sell } = FOOT_ROWS[r]!, y = yRow(r), dominant = buy >= 1.15 * sell && buy > 0.45 ? 'buy' : sell >= 1.15 * buy ? 'sell' : null;
      // Every row has a bar as long as its volume (square root, the page's default), coloured where one side was at least 15% bigger.
      if (zoom > 0.5 && bars > 0) { const side = dominant; g.globalAlpha = (side ? 0.65 : 0.3) * bars; g.fillStyle = side === 'buy' ? th.bid : side === 'sell' ? th.ask : th.muted; g.fillRect(colL, y + 1, Math.max(3, colW * Math.sqrt((buy + sell) / maxTotal) * 0.78), rowH - 2); g.globalAlpha = 1; }
      if (numbers > 0.02 && slotW > 200) { g.globalAlpha = numbers; g.fillStyle = th.text; g.textBaseline = 'middle'; g.textAlign = 'right'; g.fillText(`${(sell * 2.1).toFixed(1)}M`, colL + 42, y + rowH / 2); g.textAlign = 'left'; g.fillText(`${(buy * 2.1).toFixed(1)}M`, colL + 50, y + rowH / 2); g.globalAlpha = 1; }
    }
    // the trap: the busiest wick cells glow and pulse
    if (trap > 0.01) {
      const pulse = 0.5 + 0.5 * Math.sin(u * Math.PI * 2 * 7);
      for (let r = 9; r <= 11; r++) { const { buy } = FOOT_ROWS[r]!, y = yRow(r), len = Math.max(3, colW * buy / maxSide * 0.78); g.fillStyle = `rgba(245, 165, 36, ${(0.15 + 0.3 * pulse) * trap})`; g.fillRect(colL - 1, y, len + 2, rowH); g.strokeStyle = `rgba(245, 165, 36, ${(0.4 + 0.5 * pulse) * trap})`; g.strokeRect(colL - 0.5, y + 0.5, len + 1, rowH - 1); }
      g.globalAlpha = trap; note(g, tg('Rejected aggressive buying'), left + slotW - 10, yRow(7) + rowH / 2, th, 'right', '#f5a524', 12.5, 700); note(g, tg('net buying in the wick, then a close far below'), left + slotW - 10, yRow(7) + rowH / 2 + 18, th, 'right', th.muted, 11); g.globalAlpha = 1;
    }
    badge(g, zoom < 0.5 ? tg('Zoomed out') : numbers < 0.8 ? tg('Zooming in…') : bars < 0.8 ? tg('Sell | Buy volume per price') : trap < 0.8 ? tg('Colour: one side at least 15% bigger') : tg('Rejected buying'), 10, 4, th, 1);
    note(g, tg('sell'), colL + 42, h - 8, th, 'right', th.muted, 10); note(g, tg('buy'), colL + 50, h - 8, th, 'left', th.muted, 10);
  },
};

// ---- the PnL positions and Plus (Karl, 2026-12-07; designed with Astra, Neon, Sol and the advisor) ------------------------------------

/** The sentence at the top of a scene, in a strip of its own: the last one `rows` begins by `u`, come in over a quarter of a second. */
const STRIP = 44;
function strip(g: Ctx, w: number, th: Theme, u: number, ms: number, rows: readonly (readonly [from: number, text: string])[]): void {
  let at = rows[0]!;
  for (const row of rows) if (u >= row[0]) at = row;
  const fit = fitLines(g, at[1], w - 24, 13, 600), step = fit.size * 1.3;
  g.save(); g.globalAlpha = at[0] === 0 ? 1 : smooth((u - at[0]) * ms / 250);
  fit.lines.forEach((line, i) => note(g, line, 12, STRIP / 2 + (i - (fit.lines.length - 1) / 2) * step, th, 'left', th.text, fit.size, 600));
  g.restore();
}
/** The same numbers every time, 0 to 1. */
const hash = (i: number): number => { const x = Math.sin(i * 127.1 + 11.7) * 43_758.5453; return x - Math.floor(x); };
interface Ohlc { open: number; close: number; high: number; low: number }
/** A candle in grey (hollow when it rose), so what stands on it is the scene's only colour. Solid, so a line behind it breaks round it. */
function greyCandle(g: Ctx, x: number, cw: number, c: Ohlc, y: (price: number) => number, th: Theme, alpha = 1): void {
  const top = y(Math.max(c.open, c.close)), foot = y(Math.min(c.open, c.close)), px = Math.round(x) + 0.5, body = Math.max(2, foot - top);
  g.save(); g.globalAlpha = alpha * 0.62; g.strokeStyle = th.muted; g.lineWidth = 1;
  g.beginPath(); g.moveTo(px, y(c.high)); g.lineTo(px, y(c.low)); g.stroke();
  g.globalAlpha = alpha; g.fillStyle = th.bg; g.fillRect(x - cw / 2, top, cw, body);
  if (c.close < c.open) { g.globalAlpha = alpha * 0.4; g.fillStyle = th.muted; g.fillRect(x - cw / 2, top, cw, body); }
  g.globalAlpha = alpha * 0.62; g.strokeRect(x - cw / 2, top, cw, body); g.restore();
}
/** A position's dot as the map draws one: a translucent disc with a firm rim. */
function positionDot(g: Ctx, x: number, y: number, r: number, color: string, alpha = 1): void {
  if (!(alpha > 0.01) || !(r > 0.2)) return;
  g.save(); g.fillStyle = g.strokeStyle = color;
  g.globalAlpha = alpha * 0.3; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  g.globalAlpha = alpha; g.lineWidth = r > 8 ? 2.2 : 1.6; g.stroke(); g.restore();
}
function dotted(g: Ctx, x0: number, x1: number, y: number, color: string, alpha = 1): void {
  g.save(); g.globalAlpha = alpha; g.strokeStyle = color; g.lineWidth = 1; g.setLineDash([2, 3]);
  g.beginPath(); g.moveTo(x0, Math.round(y) + 0.5); g.lineTo(x1, Math.round(y) + 0.5); g.stroke(); g.restore();
}

/** One position from its opening to its close: its line goes on with time, steps to the average where its trader buys more lower, and ends in a cross. */
const LIFE_PATH = [50_350, 50_150, 50_000, 49_300, 48_500, 47_700, 46_700, 46_000, 46_300, 47_100, 47_800, 48_500, 49_000];
const LIFE_MS = 16_000;
const positionsLife: Scene = {
  duration: LIFE_MS, rest: 0.94, height: 230,
  draw(g, w, h, u, th) {
    g.fillStyle = th.bg; g.fillRect(0, 0, w, h);
    const pw = Math.min(600, w - 24), px = (w - pw) / 2, top = STRIP + 14, foot = h - 14;
    const texts = [t('1 BTC at 50,000'), t('Average 48,000'), t('+1 BTC at 46,000'), t('Closed at 49,000')] as const;
    font(g, 11.5, 700);
    const labelW = Math.min(pw * 0.44, Math.max(...texts.map(x => g.measureText(x).width)) + 10), plotW = pw - labelW, slot = plotW / 12;
    const x = (i: number): number => px + (i + 0.5) * slot, y = (p: number): number => top + (50_750 - p) / (50_750 - 45_650) * (foot - top);
    // The candles come one by one, in three stretches: to the purchase, then back up to the close.
    const fell = clamp((u - 0.18) / 0.2), rose = clamp((u - 0.6) / 0.16), at = 1 + 5 * fell + 5 * rose, shown = Math.min(12, 2 + Math.floor(at - 1 + 1e-6));
    const came = smooth((u - 0.03) * LIFE_MS / 400), added = smooth((u - 0.4) * LIFE_MS / 400), stepped = smooth((u - 0.5) * LIFE_MS / 700), closed = smooth((u - 0.78) * LIFE_MS / 700), faint = smooth((u - 0.86) * LIFE_MS / 500);
    const xo = x(1), xa = x(6), xc = x(11), labels = px + plotW + 6;
    dotted(g, xa + 4, labels - 4, y(50_000), th.muted, came); dotted(g, xa + 8, labels - 4, y(46_000), th.muted, added);
    dotted(g, xc + 6, labels - 4, y(48_000), th.muted, stepped); dotted(g, xc + 8, labels - 4, y(49_000), th.bid, closed);
    for (let i = 0; i < shown; i++) {
      const open = LIFE_PATH[i]!, close = LIFE_PATH[i + 1]!;
      greyCandle(g, x(i), Math.max(4, slot * 0.6), { open, close, high: Math.max(open, close) + 130 + (i * 37) % 90, low: Math.min(open, close) - 110 - (i * 53) % 90 }, y, th);
    }
    // What was bought later, dashed, with one pulse as it comes.
    if (added > 0.01) {
      const pulse = clamp((u - 0.41) * LIFE_MS / 900);
      g.save(); g.strokeStyle = th.bid; g.lineWidth = 1.8; g.globalAlpha = added; g.setLineDash([2.4, 2.4]); g.beginPath(); g.arc(xa, y(46_000), 6, 0, Math.PI * 2); g.stroke(); g.setLineDash([]);
      if (pulse > 0 && pulse < 1) { g.globalAlpha = 1 - pulse; g.beginPath(); g.arc(xa, y(46_000), 6 + 14 * pulse, 0, Math.PI * 2); g.stroke(); }
      g.restore();
    }
    // The line: level with time, a step where the average moved, up to the price at the close.
    if (came > 0.5 && at > 1.02) {
      const stepY = mix(y(50_000), y(48_000), stepped), endY = mix(y(48_000), y(49_000), closed);
      g.save(); g.strokeStyle = th.bid; g.lineWidth = 2; g.lineJoin = 'round'; g.beginPath(); g.moveTo(xo + 8, y(50_000)); g.lineTo(Math.max(xo + 8, Math.min(xa, x(at))), y(50_000));
      if (stepped > 0.01) g.lineTo(xa, stepY);
      if (rose > 0) g.lineTo(x(at), y(48_000));
      if (closed > 0.01) g.lineTo(xc, endY);
      g.stroke();
      if (stepped > 0.9) { g.fillStyle = th.bid; g.beginPath(); g.arc(xa, y(48_000), 3.6, 0, Math.PI * 2); g.fill(); }
      if (closed > 0.9) { g.lineWidth = 2.6; g.lineCap = 'round'; g.beginPath(); g.moveTo(xc - 5, endY - 5); g.lineTo(xc + 5, endY + 5); g.moveTo(xc + 5, endY - 5); g.lineTo(xc - 5, endY + 5); g.stroke(); }
      g.restore();
    }
    positionDot(g, xo, y(50_000), 8 * came, th.bid, came * mix(1, 0.45, faint));
    const say = (text: string, at: number, a: number, weight: number, color: string): void => {
      if (a < 0.02) return;
      g.save(); g.globalAlpha = a; note(g, text, labels, at, th, 'left', color, fitSize(g, text, w - labels - 4, 11.5, weight), weight); g.restore();
    };
    say(texts[0], y(50_000), came, 400, th.text); say(texts[2], y(46_000), added, 400, th.text); say(texts[1], y(48_000), stepped, 400, th.text); say(texts[3], y(49_000), closed, 700, th.bid);
    strip(g, w, th, u, LIFE_MS, [[0, tg('A trader buys 1 BTC at 50,000.')], [0.18, tg('The line follows the position as time goes on.')], [0.4, tg('The same trader buys 1 BTC more at 46,000.')], [0.5, tg('The line steps to the new average, 48,000.')], [0.77, tg('It closes at 49,000: a cross, and the circle turns faint.')]]);
  },
};

/** A day of positions, its four blocks: the dots on the chart and the bars that count them, the same positions in both. */
interface DayDot { block: number; hour: number; side: 1 | -1; off: number; r: number; gone: number }
const DAY_PATH = Array.from({ length: 25 }, (_, i) => 100 + 9 * Math.sin(i * 0.36 + 0.4) + 4 * Math.sin(i * 0.9) - 0.35 * i);
/** Opened a block: its longs and its shorts. A dot's `gone` is its turn among the seven that close (0: it stays). */
const DAY_DOTS: DayDot[] = (() => {
  const plan = [{ long: 3, short: 2 }, { long: 5, short: 3 }, { long: 2, short: 4 }, { long: 2, short: 1 }], hours = [1.2, 3.2, 5];
  const turns = new Map([['1|1|0', 1], ['0|1|0', 2], ['1|-1|0', 3], ['2|1|0', 4], ['2|-1|0', 5], ['1|1|1', 6], ['2|-1|1', 7]]);
  return plan.flatMap((b, block) => ([1, -1] as const).flatMap(side => Array.from({ length: side > 0 ? b.long : b.short }, (_, k) => {
    const seed = block * 37 + (side > 0 ? 0 : 17) + k * 5;
    return { block, hour: block * 6 + hours[(k + (side > 0 ? 0 : 1)) % 3]! + (side > 0 ? 0 : 0.55) - (k > 2 ? 0.8 : 0), side, off: (hash(seed) - 0.5) * 11 + (side > 0 ? -1.5 : 1.5), r: 4.2 + hash(seed + 3) * 4.2, gone: turns.get(`${block}|${side}|${k}`) ?? 0 };
  })));
})();
const PANE_MS = 18_000;
/** When the dot whose turn is `k` has closed: the first alone, after time to read; then three pairs. */
const goneAt = (k: number): number => k === 1 ? 0.385 : 0.44 + Math.floor((k - 2) / 2) * 0.055;
const positionsPane: Scene = {
  duration: PANE_MS, rest: 0.92, height: 340,
  draw(g, w, h, u, th) {
    g.fillStyle = th.bg; g.fillRect(0, 0, w, h);
    const x0 = 10, bw = (w - 20) / 4, top = STRIP + 6, chartFoot = 200, paneTop = 212, paneFoot = h - 22, band = 15, zero = (paneTop + paneFoot) / 2, unit = (paneFoot - paneTop - 2 * band) / 2 / 5.4;
    const hourX = (hour: number): number => x0 + hour / 24 * bw * 4, y = (p: number): number => top + 8 + (114 - p) / (114 - 76) * (chartFoot - top - 16);
    const run = clamp(u / 0.3) * 24, sealed = smooth((u - 0.64) * PANE_MS / 900), lit = smooth((u - 0.83) * PANE_MS / 500);
    g.fillStyle = th.panel; g.fillRect(x0, top, bw * 4, chartFoot - top); g.fillRect(x0, paneTop, bw * 4, paneFoot - paneTop);
    if (lit > 0.01) { g.save(); g.globalAlpha = 0.07 * lit; g.fillStyle = th.text; g.fillRect(x0 + bw, top, bw, chartFoot - top); g.fillRect(x0 + bw, paneTop, bw, paneFoot - paneTop); g.restore(); }
    g.strokeStyle = th.line; g.lineWidth = 1;
    for (let k = 1; k < 4; k++) { const gx = Math.round(x0 + k * bw) + 0.5; g.beginPath(); g.moveTo(gx, top); g.lineTo(gx, chartFoot); g.moveTo(gx, paneTop); g.lineTo(gx, paneFoot); g.stroke(); }
    g.strokeRect(x0 + 0.5, top + 0.5, bw * 4 - 1, chartFoot - top - 1); g.strokeRect(x0 + 0.5, paneTop + 0.5, bw * 4 - 1, paneFoot - paneTop - 1);
    for (let i = 0; i < Math.min(24, Math.ceil(run)); i++) {
      const open = DAY_PATH[i]!, close = DAY_PATH[i + 1]!;
      greyCandle(g, hourX(i + 0.5), Math.max(3, bw * 4 / 24 * 0.56), { open, close, high: Math.max(open, close) + 1 + 2 * hash(i + 60), low: Math.min(open, close) - 1 - 2 * hash(i + 90) }, y, th);
    }
    const seen = [0, 1, 2, 3].map(() => [0, 0]), open = [0, 1, 2, 3].map(() => [0, 0]);
    for (const d of DAY_DOTS) {
      const came = smooth((run - d.hour) / 0.8), left = d.gone ? smooth((u - goneAt(d.gone)) * PANE_MS / 350) : 0, side = d.side > 0 ? 0 : 1;
      seen[d.block]![side]! += came; open[d.block]![side]! += came * (1 - left);
      const dx = hourX(d.hour), dy = y(DAY_PATH[Math.floor(d.hour)]! + d.off), dim = d.block === 1 ? 1 : 1 - 0.8 * lit;
      positionDot(g, dx, dy, d.r * came, d.side > 0 ? th.bid : th.ask, came * (1 - 0.72 * left) * dim);
      // The first to close is pointed out before it goes.
      if (d.gone === 1) {
        const ring = smooth((u - 0.33) * PANE_MS / 250) * (1 - left);
        if (ring > 0.01) { g.save(); g.globalAlpha = ring; g.strokeStyle = th.text; g.lineWidth = 2; g.beginPath(); g.arc(dx, dy, d.r + 5, 0, Math.PI * 2); g.stroke(); g.restore(); }
      }
    }
    g.fillStyle = th.muted; g.fillRect(x0, Math.round(zero), bw * 4, 1);
    for (let b = 0; b < 4; b++) for (const side of [0, 1]) {
      const bx = x0 + b * bw + bw * 0.14, width = bw * 0.72, lineH = seen[b]![side]! * unit, fillH = open[b]![side]! * unit, up = side === 0, dim = b === 1 ? 1 : 1 - 0.55 * lit;
      // The side that leads among those still open stronger, the other paler, as the pane draws them.
      const st = dominance(open[b]![0]!, open[b]![1]!), strength = up ? st.long : st.short;
      g.save(); g.fillStyle = g.strokeStyle = up ? th.bid : th.ask;
      g.globalAlpha = mix(0.5, 1, sealed) * strength * dim; g.fillRect(bx, up ? zero - fillH : zero + 1, width, fillH);
      if (lineH > 1) { g.globalAlpha = Math.min(0.95, 0.85 * strength / STRENGTH_EVEN) * dim; g.lineWidth = 1.2; g.setLineDash(sealed > 0.5 ? [] : [3, 2]); g.strokeRect(bx, up ? zero - lineH : zero + 1, width, lineH); }
      g.restore();
    }
    note(g, t('Longs'), x0 + 6, paneTop + band / 2 + 2, th, 'left', th.bid, 10.5, 600); note(g, t('Shorts'), x0 + 6, paneFoot - band / 2 - 1, th, 'left', th.ask, 10.5, 600);
    for (let k = 0; k < 4; k++) note(g, `${String(k * 6).padStart(2, '0')}:00${k === 3 ? ' UTC' : ''}`, x0 + k * bw, h - 10, th, 'left', th.muted, bw < 70 && k === 3 ? 9.5 : 10.5);
    const move = smooth((u - 0.77) * PANE_MS / 900);
    if (u > 0.765) pointer(g, mix(w * 0.86, x0 + bw * 1.5, move), mix(h - 30, zero + 14, move), th);
    strip(g, w, th, u, PANE_MS, [[0, tg('New positions add dots above. The bars grow.')], [0.3, tg('A closed position turns faint. The fill drops.')], [0.62, tg('The day ends. Its dots and bars stop changing.')], [0.76, tg('Hover a block to light its dots.')]]);
  },
};

/** The size filter: a crowd of positions, of which the smallest leave as the size asked for grows. A dot's `least`: the step (0, 1, 2) it is still there at. */
const SIZE_DOTS = Array.from({ length: 78 }, (_, i) => {
  const least = i < 7 ? 2 : i < 24 ? 1 : 0, hour = 0.4 + 23.2 * hash(i * 3 + 5);
  return { least, hour, side: hash(i * 7 + 2) < 0.52 ? 1 : -1, off: (hash(i * 5 + 1) - 0.5) * (least ? 14 : 19), r: least === 2 ? 11 + 4 * hash(i + 9) : least === 1 ? 5.5 + 2.2 * hash(i + 9) : 2.4 + 1.6 * hash(i + 9) };
});
const SIZE_MS = 11_000, SIZE_STEPS = [0.3, 0.58];
const positionsSize: Scene = {
  duration: SIZE_MS, rest: 0.92, height: 262,
  draw(g, w, h, u, th) {
    g.fillStyle = th.bg; g.fillRect(0, 0, w, h);
    const x0 = 10, cw = w - 20, top = STRIP + 6, foot = h - 44, hourX = (hour: number): number => x0 + hour / 24 * cw, y = (p: number): number => top + 10 + (116 - p) / (116 - 76) * (foot - top - 20);
    g.fillStyle = th.panel; g.fillRect(x0, top, cw, foot - top); g.strokeStyle = th.line; g.lineWidth = 1; g.strokeRect(x0 + 0.5, top + 0.5, cw - 1, foot - top - 1);
    const gone = SIZE_STEPS.map(at => smooth((u - at) * SIZE_MS / 700));
    for (const d of [...SIZE_DOTS].sort((a, b) => b.r - a.r)) {
      const out = d.least === 2 ? 0 : gone[d.least]!;
      positionDot(g, hourX(d.hour), y(DAY_PATH[Math.floor(d.hour)]! + d.off), d.r * (1 - 0.7 * out), d.side > 0 ? th.bid : th.ask, 0.9 * (1 - out));
    }
    for (let i = 0; i < 24; i++) {
      const open = DAY_PATH[i]!, close = DAY_PATH[i + 1]!;
      greyCandle(g, hourX(i + 0.5), Math.max(3, cw / 24 * 0.5), { open, close, high: Math.max(open, close) + 1 + 2 * hash(i + 60), low: Math.min(open, close) - 1 - 2 * hash(i + 90) }, y, th);
    }
    // The pane's own control, at the right of its header.
    const step = u < SIZE_STEPS[0]! ? 0 : u < SIZE_STEPS[1]! ? 1 : 2, value = [t('any'), '$100K', '$1M'][step]!, boxW = 74, boxX = w - 10 - boxW, cy = h - 21;
    note(g, `${t('Size')} ≥`, boxX - 8, cy, th, 'right', th.muted, 12);
    g.fillStyle = th.panel; g.fillRect(boxX, cy - 12, boxW, 24);
    const press = Math.max(0, ...SIZE_STEPS.map(at => 1 - Math.abs(u - at) * SIZE_MS / 380));
    g.strokeStyle = press > 0 ? th.ui : th.line; g.lineWidth = press > 0 ? 2 : 1; g.strokeRect(boxX + 0.5, cy - 11.5, boxW - 1, 23);
    note(g, value, boxX + 9, cy, th, 'left', th.text, 12.5, 700);
    const near = smooth((u - 0.16) * SIZE_MS / 900) * (1 - smooth((u - 0.7) * SIZE_MS / 900));
    if (near > 0.01) pointer(g, mix(w * 0.55, boxX + boxW - 18, near), mix(foot - 30, cy + 2, near), th);
    strip(g, w, th, u, SIZE_MS, [[0, tg('Every position has a dot, small ones too.')], [SIZE_STEPS[0]!, tg('Ask for $100K and the small ones go.')], [SIZE_STEPS[1]!, tg('At $1M only the largest are left.')]]);
  },
};

/** Levels above the price, selected: a line walks from the price through them, and a card counts what it met. */
const PICK_LEVELS = Array.from({ length: 44 }, (_, k) => ({ at: k < 24 ? 101.2 + 9.4 * hash(k + 31) : 98.8 - 9.4 * hash(k + 131), size: k === 5 || k === 11 ? 1 : 0.12 + 0.6 * hash(k + 231) ** 2 }));
const PICK_MS = 11_000, PICK_LO = 102.6, PICK_HI = 109.4;
const levelSelect: Scene = {
  duration: PICK_MS, rest: 0.93, height: 262,
  draw(g, w, h, u, th) {
    g.fillStyle = th.bg; g.fillRect(0, 0, w, h);
    const x0 = 10, top = STRIP + 6, foot = h - 10, cardW = Math.min(230, w * 0.42), laneW = Math.max(46, w * 0.14), laneR = w - cardW - 22, laneL = laneR - laneW;
    const y = (p: number): number => top + (111.5 - p) / 23 * (foot - top), now = y(100);
    g.fillStyle = th.panel; g.fillRect(x0, top, laneR - x0, foot - top);
    const n = 16, cw = (laneL - x0 - 8) / n;
    for (let i = 0; i < n; i++) {
      const at = (k: number): number => 100 + 4 * Math.sin(k * 0.55 + 1.2) * (1 - k / n) + 1.6 * Math.sin(k * 1.3) * (1 - k / n), open = at(i), close = at(i + 1);
      greyCandle(g, x0 + 4 + (i + 0.5) * cw, Math.max(3, cw * 0.5), { open, close, high: Math.max(open, close) + 1.2 * hash(i + 11), low: Math.min(open, close) - 1.2 * hash(i + 51) }, y, th);
    }
    const dragged = smooth((u - 0.2) * PICK_MS / 1400), walked = smooth((u - 0.45) / 0.36), end = mix(PICK_LO, PICK_HI, dragged), line = mix(100, PICK_HI, walked);
    const inside = (p: number): boolean => p >= PICK_LO && p <= PICK_HI;
    for (const l of PICK_LEVELS) {
      const met = walked > 0 && l.at > 100 && l.at <= line, dim = dragged > 0.98 && !inside(l.at) ? 0.35 : 1;
      g.save(); g.globalAlpha = (met && inside(l.at) ? 0.45 + 0.55 * l.size : 0.14 + 0.5 * l.size) * dim; g.fillStyle = l.at > 100 ? th.bid : th.ask; g.fillRect(laneL, y(l.at) - 2, laneW, 4); g.restore();
    }
    dotted(g, x0, laneR, now, th.text, 0.8);
    if (dragged > 0) { g.save(); g.strokeStyle = th.ui; g.lineWidth = 2; g.globalAlpha = 0.12; g.fillStyle = th.ui; g.fillRect(laneL - 2, y(end), laneW + 4, y(PICK_LO) - y(end)); g.globalAlpha = 1; g.strokeRect(laneL - 2, y(end), laneW + 4, y(PICK_LO) - y(end)); g.restore(); }
    if (walked > 0) { g.save(); g.strokeStyle = th.text; g.lineWidth = 2; g.beginPath(); g.moveTo(laneL - 8, y(line)); g.lineTo(laneR + 8, y(line)); g.stroke(); g.restore(); }
    // The card: the running total as a curve on the levels' own price axis, and the figure under way.
    const shown = smooth((u - 0.4) * PICK_MS / 400);
    if (shown > 0) {
      const cx = laneR + 16, cr = w - 10, inner = cx + 12, total = PICK_LEVELS.reduce((sum, l) => sum + (inside(l.at) ? l.size : 0), 0), ct = y(PICK_HI) - 2, cb = y(PICK_LO) + 2;
      g.save(); g.globalAlpha = shown; g.fillStyle = th.panel; g.fillRect(cx, top, cr - cx, foot - top); g.strokeStyle = th.line; g.lineWidth = 1; g.strokeRect(cx + 0.5, top + 0.5, cr - cx - 1, foot - top - 1);
      let sum = 0; const steps = PICK_LEVELS.filter(l => inside(l.at) && l.at <= line).sort((a, b) => a.at - b.at);
      g.beginPath(); g.moveTo(inner, cb);
      for (const l of steps) { g.lineTo(inner + sum / total * (cr - inner - 14), y(l.at)); sum += l.size; g.lineTo(inner + sum / total * (cr - inner - 14), y(l.at)); }
      const tip = walked > 0 ? Math.min(cb, Math.max(ct, y(line))) : cb, right = inner + sum / total * (cr - inner - 14);
      g.lineTo(right, tip); g.strokeStyle = th.bid; g.lineWidth = 2; g.stroke(); g.lineTo(inner, tip); g.closePath(); g.globalAlpha = shown * 0.2; g.fillStyle = th.bid; g.fill();
      g.globalAlpha = shown;
      fitNote(g, t('If price rises to {price}', { price: priceText(50_000 * Math.max(PICK_LO, line) / 100) }), inner, now + 8, cr - inner - 10, th, th.muted, 12);
      fitNote(g, t('{amount} of shorts liquidated', { amount: money(86e6 * sum / total) }), inner, now + 40, cr - inner - 10, th, th.bid, 14, 700);
      g.restore();
    }
    const come = smooth((u - 0.1) * PICK_MS / 900), leave = smooth((u - 0.45) * PICK_MS / 700);
    if (come > 0.01 && leave < 1) { g.save(); g.globalAlpha = 1 - leave; pointer(g, mix(x0 + 60, laneL + laneW / 2, come), mix(foot - 20, y(end), come), th); g.restore(); }
    strip(g, w, th, u, PICK_MS, [[0, tg('Each stripe is positions that would be liquidated at that price.')], [0.16, tg('Press Select and drag over some.')], [0.45, tg('The card counts what would go if price got there.')]]);
  },
};

/** The forty days of `plus-history`: an hourly price (the newest last), and levels that stand until it reaches them. */
const HIST_H = 960;
const HIST_PRICE = Array.from({ length: HIST_H + 1 }, (_, i) => 100 + 6 * Math.sin(i / 118 + 0.6) + 3.2 * Math.sin(i / 41 + 2) + 1.1 * Math.sin(i / 13) + 0.7 * Math.sin(i / 4.1) + 0.4 * Math.sin(i / 1.9 + 1) + 0.5 * (hash(i + 7_000) - 0.5) + i / HIST_H * 4);
const HIST_LEVELS = Array.from({ length: 420 }, (_, k) => {
  const from = Math.floor(hash(k) * (HIST_H + 60)) - 60, above = hash(k + 900) > 0.5, off = 0.5 + 9 * hash(k + 1_800) ** 2, start = Math.max(0, Math.min(HIST_H, from)), at = HIST_PRICE[start]! + (above ? off : -off);
  const life = 40 + 260 * hash(k + 2_700);
  let to = start;
  while (to <= HIST_H && to < from + life && (HIST_PRICE[to]! < at) === above) to++;
  return { from: start, to, at, above, size: 0.25 + 0.75 * hash(k + 3_600) ** 2 };
}).concat(Array.from({ length: 26 }, (_, k) => {
  const above = k % 2 === 0, at = HIST_PRICE[HIST_H]! + (above ? 1 : -1) * (0.7 + k * 0.17 + 0.25 * hash(k + 70));
  let from = HIST_H;
  while (from > HIST_H - 30 - 60 * hash(k + 5) && (HIST_PRICE[from - 1]! < at) === above) from--;
  return { from, to: HIST_H + 1, at, above, size: 0.25 + 0.75 * hash(k + 41) };
}));
const HIST_MS = 16_000;
const plusHistory: Scene = {
  duration: HIST_MS, rest: 0.94, height: 272,
  draw(g, w, h, u, th) {
    g.fillStyle = th.bg; g.fillRect(0, 0, w, h);
    const x0 = 10, pw = w - 20, x1 = x0 + pw, top = STRIP + 4, foot = h - 34, plus = th.plus;
    const SLICES = 24, slices = u < 0.1875 ? 1 : Math.min(SLICES, 1 + Math.floor((u - 0.1875) / 0.155 * (SLICES - 1) + 0.001)), join = smooth((u - 0.33) / 0.03);
    // Hours across the plot: twelve, then eight days, then all of them.
    const out = smooth((u - 0.375) / 0.13), far = smooth((u - 0.625) / 0.16), hours = mix(12, 192, out) * (HIST_H / 192) ** far;
    const t1 = HIST_H, t0 = t1 - hours, X = (hr: number): number => x1 - (t1 - hr) / hours * pw;
    let lo = Infinity, hi = -Infinity;
    for (let i = Math.max(0, Math.floor(t0)); i <= HIST_H; i++) { lo = Math.min(lo, HIST_PRICE[i]!); hi = Math.max(hi, HIST_PRICE[i]!); }
    const pad = 4.2; lo -= pad; hi += pad;
    const Y = (p: number): number => top + (hi - p) / (hi - lo) * (foot - top), band = mix(5, 2.6, far);
    g.fillStyle = th.panel; g.fillRect(x0, top, pw, foot - top);
    g.save(); g.beginPath();
    const sw = pw / SLICES, gap = (1 - join) * Math.min(3, sw * 0.18);
    if (out > 0) g.rect(x0, top, pw, foot - top); else for (let k = 0; k < slices; k++) g.rect(x1 - (k + 1) * sw + gap / 2, top, sw - gap, foot - top);
    g.clip();
    const grow = u < 0.06 ? smooth(u / 0.05) : 1;
    for (const l of HIST_LEVELS) {
      if (l.to < t0 || l.at < lo || l.at > hi) continue;
      g.globalAlpha = (0.16 + 0.6 * l.size) * mix(1, 0.75, far) * grow; g.fillStyle = l.above ? th.bid : th.ask;
      const a = Math.max(x0, X(l.from)), b = Math.min(x1, X(l.to)); if (b > a) g.fillRect(a, Y(l.at) - band / 2, b - a, band);
    }
    g.globalAlpha = 1; g.strokeStyle = th.text; g.lineWidth = 2; g.lineJoin = 'round';
    // The price: a tick in each snapshot, which join into the line.
    if (join < 1) for (let k = 0; k < slices; k++) {
      const at = t1 - (k + 0.5) * 12 / SLICES, i = Math.floor(at), p = mix(HIST_PRICE[i]!, HIST_PRICE[i + 1]!, at - i);
      g.beginPath(); g.moveTo(x1 - (k + 1) * sw + gap / 2, Y(p)); g.lineTo(x1 - k * sw - gap / 2, Y(p)); g.stroke();
    }
    if (join > 0) {
      g.globalAlpha = join; g.lineWidth = mix(2, 1.6, far); g.beginPath();
      const step = hours > 400 ? 3 : 1, first = Math.max(0, Math.floor(t0) - step);
      g.moveTo(X(first), Y(HIST_PRICE[first]!));
      for (let i = first + step; i < HIST_H + step; i += step) { const j = Math.min(i, HIST_H); g.lineTo(X(j), Y(HIST_PRICE[j]!)); }
      g.stroke();
    }
    g.restore();
    g.strokeStyle = th.line; g.lineWidth = 1; g.strokeRect(x0 + 0.5, top + 0.5, pw - 1, foot - top - 1);
    if (slices === 1 && grow > 0.9) note(g, 'BTC', x1 - sw - 6, Y(HIST_PRICE[HIST_H]!), th, 'right', th.text, 11, 600);
    // What is free along the foot, and what Plus adds.
    const free = smooth((u - 0.42) / 0.04), freeX = X(HIST_H - 192);
    if (free > 0.01) {
      const left = Math.max(x0, freeX), ext = smooth((u - 0.68) / 0.12);
      if (ext > 0.01) {
        g.fillStyle = plus; g.fillRect(left - (left - x0) * ext, foot + 5, (left - x0) * ext, 4);
        if (ext > 0.5) { g.save(); g.globalAlpha = (ext - 0.5) * 2; note(g, 'Plus', (x0 + left) / 2, foot + 20, th, 'center', plus, 12, 700); g.restore(); }
      }
      g.save(); g.globalAlpha = free; g.fillStyle = th.muted; g.fillRect(left, foot + 5, x1 - left, 4); font(g, 11.5, 600); note(g, t('Free'), Math.min((left + x1) / 2, x1 - g.measureText(t('Free')).width / 2), foot + 20, th, 'center', th.text, 11.5, 600); g.restore();
      if (ext > 0.9) { g.save(); g.globalAlpha = (ext - 0.9) * 10; note(g, anchorDay(Date.UTC(2026, 9, 28, 12)), x0, foot + 20, th, 'left', th.muted, 10.5); g.restore(); }
    }
    strip(g, w, th, u, HIST_MS, [[0, tg('A snapshot shows the levels at one moment.')], [0.1875, tg('The site saves one about every half hour.')], [0.375, tg('Today and the previous seven UTC days are free.')], [0.625, tg('Plus goes back to the first snapshot.')]]);
  },
};

/** Three groups' levels on one dollar scale, price by price from the top ($ millions): Everyone holds both groups and more. */
const GROUP_ROWS = Array.from({ length: 16 }, (_, i): readonly [number, number, number] => {
  if (i === 4) return [8, 4, 2];
  const p = 0.4 + 1.9 * hash(i + 11), m = 0.5 + 2.4 * hash(i + 29);
  return [Math.min(7, p + m + 0.3 + hash(i + 47)), p, m];
});
const GROUPS_MS = 14_000;
const plusGroups: Scene = {
  duration: GROUPS_MS, rest: 0.92, height: 264,
  draw(g, w, h, u, th) {
    g.fillStyle = th.bg; g.fillRect(0, 0, w, h);
    const x0 = 10, gap = 10, cw = (w - 20 - 2 * gap) / 3, plus = th.plus, rule = STRIP + 5, names = STRIP + 20, top = STRIP + 32, foot = h - 10, n = GROUP_ROWS.length, rh = (foot - top) / (n + 1), mid = top + rh * (n / 2 + 0.5);
    const second = smooth((u - 3 / 14) * GROUPS_MS / 600), third = smooth((u - 6 / 14) * GROUPS_MS / 600), pick = smooth((u - 9 / 14) * GROUPS_MS / 500);
    const cols = [{ name: t('Everyone'), on: second }, { name: '+PnL', on: 1 }, { name: '−PnL', on: third }];
    // Plus's rule spans the columns that stand together.
    if (second > 0.01) {
      const right = x0 + 2 * cw + gap + (cw + gap) * third, left = mix(x0 + cw + gap, x0, second);
      g.fillStyle = plus; g.fillRect(left, rule, right - left, 3);
      font(g, 11, 700);
      const tag = g.measureText('Plus').width + 12, at = (left + right) / 2;
      g.fillStyle = th.bg; g.fillRect(at - tag / 2, rule - 6, tag, 15);
      g.save(); g.globalAlpha = second; note(g, 'Plus', at, rule + 2, th, 'center', plus, 11, 700); g.restore();
    }
    cols.forEach((col, c) => {
      const cx = x0 + c * (cw + gap);
      g.save(); g.globalAlpha = 0.35 + 0.65 * col.on; g.strokeStyle = th.line; g.lineWidth = 1; g.setLineDash(col.on > 0.5 ? [] : [3, 3]); g.strokeRect(cx + 0.5, top + 0.5, cw - 1, foot - top - 1); g.restore();
      if (col.on < 0.01) return;
      g.save(); g.globalAlpha = col.on; note(g, col.name, cx + 2, names, th, 'left', th.text, fitSize(g, col.name, cw - 4, 11.5, 600), 600);
      GROUP_ROWS.forEach((row, i) => {
        const above = i < n / 2, ry = top + rh * (i + (above ? 0 : 1)), len = row[c]! / 8 * (cw - 6) * col.on, quiet = i === 4 ? 1 : 1 - 0.78 * pick;
        g.globalAlpha = 0.9 * col.on * quiet; g.fillStyle = above ? th.bid : th.ask; g.fillRect(cx + 1, ry + 1, len, rh - 2);
      });
      g.restore();
    });
    // The price, across the columns.
    g.save(); g.strokeStyle = th.text; g.lineWidth = 1; g.setLineDash([4, 3]); g.beginPath(); g.moveTo(x0, Math.round(mid) + 0.5); g.lineTo(w - 10, Math.round(mid) + 0.5); g.stroke(); g.restore();
    note(g, 'BTC', w - 22, mid, th, 'right', th.text, 10.5, 600, true);
    if (pick > 0.01) {
      const ry = top + rh * 4;
      g.save(); g.globalAlpha = pick; g.strokeStyle = th.text; g.lineWidth = 1; g.strokeRect(x0 - 3.5, Math.round(ry) - 0.5, w - 13, Math.round(rh) + 1);
      // Each amount under its bar, on a plate, where every column has room for it.
      GROUP_ROWS[4]!.forEach((v, c) => note(g, `$${v}M`, x0 + c * (cw + gap) + 9, ry + rh + 12, th, 'left', th.text, 13, 700, true));
      g.restore();
    }
    strip(g, w, th, u, GROUPS_MS, [[0, tg('Any one group is free.')], [3 / 14, tg('With Plus, you can compare two groups.')], [6 / 14, tg('Compare all three at each BTC price.')], [9 / 14, tg('Twice the length means twice the dollars.')]]);
  },
};

/** Eleven candles, the newest five inside the last 24 hours: each with its footprint, its volume and now and then a large trade or a liquidation. */
const TRADE_N = 11, TRADE_FREE = 5, TRADE_OLD = TRADE_N - TRADE_FREE;
const TRADE_CANDLES = (() => {
  const path = [100, 104, 101.5, 106, 109.5, 107, 110.5, 106.5, 103, 105.5, 102, 107];
  return Array.from({ length: TRADE_N }, (_, i) => { const open = path[i]!, close = path[i + 1]!; return { open, close, high: Math.max(open, close) + 0.8 + hash(i + 5), low: Math.min(open, close) - 0.8 - hash(i + 8), volume: 0.4 + 0.6 * hash(i + 2) }; });
})();
const TRADE_MARKS: { i: number; at: 'high' | 'low'; kind: 'bubble' | 'diamond'; buy: boolean; r: number }[] = [
  { i: 9, at: 'high', kind: 'bubble', buy: true, r: 8 }, { i: 7, at: 'low', kind: 'diamond', buy: false, r: 6 },
  { i: 1, at: 'high', kind: 'bubble', buy: true, r: 9 }, { i: 2, at: 'low', kind: 'diamond', buy: false, r: 6 }, { i: 4, at: 'high', kind: 'bubble', buy: false, r: 7 }, { i: 5, at: 'low', kind: 'diamond', buy: true, r: 6 },
];
const TRADES_MS = 16_000;
const plusTrades: Scene = {
  duration: TRADES_MS, rest: 0.94, height: 280,
  draw(g, w, h, u, th) {
    g.fillStyle = th.bg; g.fillRect(0, 0, w, h);
    const x0 = 10, pw = w - 20, x1 = x0 + pw, top = STRIP + 4, chartFoot = h - 88, volTop = chartFoot + 6, volFoot = h - 38, plus = th.plus;
    const out = smooth((u - 0.22) / 0.1), shown = mix(TRADE_FREE, TRADE_N, out), slot = pw / shown, reach = clamp((u - 0.45) / 0.2) * TRADE_OLD, bloom = (k: number): number => smooth((u - 0.7 - k * 0.035) * TRADES_MS / 450);
    const X = (i: number): number => x1 - (TRADE_N - i) * slot, Y = (p: number): number => top + 14 + (112 - p) / (112 - 97) * (chartFoot - top - 28);
    g.fillStyle = th.panel; g.fillRect(x0, top, pw, chartFoot - top); g.fillRect(x0, volTop, pw, volFoot - volTop);
    g.save(); g.beginPath(); g.rect(x0, top, pw, volFoot - top); g.clip();
    TRADE_CANDLES.forEach((c, i) => {
      const k = i >= TRADE_OLD ? 1 : smooth((reach - (TRADE_OLD - 1 - i)) * 1.15), left = X(i), spine = left + slot * 0.24, cw = Math.max(4, Math.min(16, slot * 0.22));
      if (left + slot < x0) return;
      greyCandle(g, spine, cw, c, Y, th);
      if (k < 0.01) return;
      // The footprint unfurls from the candle's spine, its volume rises.
      const rows = Math.max(5, Math.round((Y(c.low) - Y(c.high)) / 11)), rh = (Y(c.low) - Y(c.high)) / rows;
      g.save();
      for (let r = 0; r < rows; r++) {
        const mid = 1 - Math.abs((r + 0.5) / rows - 0.5) * 1.2, v = 0.25 + 0.75 * mid * (0.45 + 0.55 * hash(i * 31 + r * 7)), side = hash(i * 17 + r * 3), len = v * slot * 0.6 * k;
        g.globalAlpha = k * (side > 0.62 || side < 0.38 ? 0.75 : 0.4); g.fillStyle = side > 0.62 ? th.bid : side < 0.38 ? th.ask : th.muted;
        g.fillRect(spine + cw / 2 + 2, Y(c.high) + r * rh + 0.5, len, Math.max(1.5, rh - 1));
      }
      const vh = c.volume * (volFoot - volTop - 6) * k, buy = 0.4 + 0.25 * hash(i + 77), vw = slot * 0.56;
      g.globalAlpha = 0.8; g.fillStyle = th.ask; g.fillRect(left + slot * 0.18, volFoot - vh, vw, vh * (1 - buy)); g.fillStyle = th.bid; g.fillRect(left + slot * 0.18, volFoot - vh * buy, vw, vh * buy);
      g.restore();
    });
    TRADE_MARKS.forEach((m, n) => {
      const a = m.i >= TRADE_OLD ? 1 : bloom(n - 2);
      if (a < 0.01) return;
      const c = TRADE_CANDLES[m.i]!, mx = X(m.i) + slot * 0.24, my = m.at === 'high' ? Y(c.high) - m.r - 3 : Y(c.low) + m.r + 3, r = m.r * a * (1.35 - 0.35 * a);
      if (m.kind === 'bubble') { positionDot(g, mx, my, r, m.buy ? th.bid : th.ask, a); return; }
      g.save(); g.globalAlpha = a; g.fillStyle = m.buy ? th.bid : th.ask; g.strokeStyle = th.text; g.lineWidth = 1; g.beginPath(); g.moveTo(mx, my - r); g.lineTo(mx + r, my); g.lineTo(mx, my + r); g.lineTo(mx - r, my); g.closePath(); g.fill(); g.stroke(); g.restore();
    });
    const edge = X(TRADE_OLD);
    if (out > 0.02) { g.globalAlpha = out; g.strokeStyle = th.text; g.lineWidth = 1; g.setLineDash([4, 3]); g.beginPath(); g.moveTo(Math.round(edge) + 0.5, top); g.lineTo(Math.round(edge) + 0.5, volFoot); g.stroke(); }
    g.restore();
    g.strokeStyle = th.line; g.lineWidth = 1; g.strokeRect(x0 + 0.5, top + 0.5, pw - 1, chartFoot - top - 1); g.strokeRect(x0 + 0.5, volTop + 0.5, pw - 1, volFoot - volTop - 1);
    const free = Math.max(x0, edge), grown = reach / TRADE_OLD;
    g.fillStyle = th.muted; g.fillRect(free, volFoot + 5, x1 - free, 4); font(g, 11.5, 600); note(g, t('Free'), mix((free + x1) / 2, x1 - g.measureText(t('Free')).width / 2, out), volFoot + 20, th, 'center', th.text, 11.5, 600);
    if (grown > 0.01) {
      g.fillStyle = plus; g.fillRect(free - (free - x0) * grown, volFoot + 5, (free - x0) * grown, 4);
      if (grown > 0.4) { g.save(); g.globalAlpha = clamp((grown - 0.4) * 2.5); note(g, 'Plus', x0 + 2, volFoot + 20, th, 'left', plus, 12, 700); g.restore(); }
    }
    if (out > 0.6) { g.save(); g.globalAlpha = (out - 0.6) * 2.5; note(g, tg('24 h ago'), edge, volFoot + 20, th, 'center', th.muted, 10.5); g.restore(); }
    strip(g, w, th, u, TRADES_MS, [[0, tg('The last 24 hours of trades are free.')], [0.21875, tg('The free trade history starts at this line.')], [0.4375, tg('With Plus, the footprint and volume go on.')], [0.6875, tg('Large trades and liquidations, too.')]]);
  },
};

// ---- Plus: self-healing local history -----------------------------------------------------------------------------------------------

const HEAL_MS = 16_000;
/** 24 half-hour candles across 12 hours: 0..7 before outage, 8..15 during PC-off gap, 16..23 back online. */
const HEAL_CANDLES = (() => {
  const path = [101.2, 102.4, 101.6, 103.2, 102.1, 103.8, 104.5, 103.4, 102.8, 101.5, 100.3, 99.6, 101.1, 102.6, 103.5, 104.8, 104.2, 105.1, 104.6, 105.9, 105.2, 106.4, 105.8, 106.7, 107.1];
  return Array.from({ length: 24 }, (_, i) => {
    const open = path[i]!, close = path[i + 1]!;
    return { open, close, high: Math.max(open, close) + 0.55 + 0.7 * hash(i + 19), low: Math.min(open, close) - 0.55 - 0.7 * hash(i + 41) };
  });
})();
/** Resting order-book walls across the 12-hour window (price 96..111, strength 0..1). */
const HEAL_WALLS: readonly { p: number; s: number; a: number; b: number }[] = [
  { p: 109.2, s: 0.92, a: 0.0, b: 1.0 },
  { p: 107.8, s: 0.62, a: 0.08, b: 0.88 },
  { p: 106.1, s: 0.44, a: 0.22, b: 0.74 },
  { p: 108.4, s: 0.54, a: 0.34, b: 0.66 },
  { p: 98.4, s: 0.95, a: 0.0, b: 0.96 },
  { p: 99.9, s: 0.64, a: 0.14, b: 1.0 },
  { p: 101.3, s: 0.42, a: 0.0, b: 0.78 },
  { p: 97.3, s: 0.52, a: 0.32, b: 0.82 },
];
/** Spot and Perp CVD series (25 samples across 0..1, normalised 0..1 within the CVD panel — expressive dip-and-rebound during outage). */
const HEAL_SPOT = [0.58, 0.65, 0.61, 0.72, 0.67, 0.59, 0.54, 0.52, 0.50, 0.36, 0.24, 0.16, 0.31, 0.48, 0.60, 0.69, 0.65, 0.71, 0.75, 0.72, 0.80, 0.84, 0.79, 0.86, 0.89];
const HEAL_PERP = [0.38, 0.45, 0.37, 0.48, 0.41, 0.34, 0.30, 0.28, 0.26, 0.15, 0.21, 0.08, 0.20, 0.33, 0.44, 0.39, 0.47, 0.52, 0.49, 0.56, 0.53, 0.60, 0.58, 0.64, 0.67];
const HEAL_MARKS: readonly { i: number; at: 'high' | 'low'; kind: 'bubble' | 'diamond'; buy: boolean; r: number }[] = [
  { i: 3, at: 'high', kind: 'bubble', buy: true, r: 5.5 },
  { i: 10, at: 'low', kind: 'bubble', buy: false, r: 6.5 },
  { i: 11, at: 'low', kind: 'diamond', buy: false, r: 5.5 },
  { i: 14, at: 'high', kind: 'bubble', buy: true, r: 7 },
  { i: 15, at: 'high', kind: 'diamond', buy: true, r: 5.5 },
  { i: 20, at: 'high', kind: 'bubble', buy: true, r: 5.5 },
];

function healLayout(w: number, h: number): {
  x0: number; x1: number; pw: number; gx0: number; gx1: number; gw: number;
  hmTop: number; hmFoot: number; cvdTop: number; cvdFoot: number; dbTop: number; dbFoot: number; footY: number;
} {
  const x0 = 10, pw = w - 20, x1 = x0 + pw, gx0 = x0 + pw / 3, gx1 = x0 + (pw * 2) / 3, gw = gx1 - gx0;
  const hmTop = STRIP + 4, hmFoot = hmTop + 132, cvdTop = hmFoot + 8, cvdFoot = cvdTop + 74, dbTop = cvdFoot + 16, dbFoot = dbTop + 22;
  return { x0, x1, pw, gx0, gx1, gw, hmTop, hmFoot, cvdTop, cvdFoot, dbTop, dbFoot, footY: Math.min(h - 12, dbFoot + 19) };
}

/**
 * Self-healing local history: left and right live recording around a 4-hour PC-off outage, showing the hatched gap and
 * flatlined Spot/Perp CVD before Plus sweeps across, restoring heatmap depth, candles, large trades, liquidations, real
 * CVD curves and writing the missing hours into the local SQLite database strip underneath.
 */
const plusHeal: Scene = {
  duration: HEAL_MS, rest: 0.94, height: 336,
  draw(g, w, h, u, th, ptr) {
    g.fillStyle = th.bg; g.fillRect(0, 0, w, h);
    const L = healLayout(w, h), plus = th.plus;
    const cvdColors = laneColorsFor({ panel: th.panel, text: th.text, bid: th.bid, ask: th.ask, candleUp: th.bid, candleDown: th.ask });
    const leftGrow = smooth(u / 0.14), rightGrow = smooth((u - 0.24) / 0.14);
    const gapReveal = smooth((u - 0.22) / 0.08);
    const sweep = smooth((u - 0.48) / 0.28);
    const beamX = mix(L.gx0, L.gx1, sweep);
    const beamAlpha = smooth((u - 0.46) / 0.03) * (1 - smooth((u - 0.75) / 0.04));
    const doneAlpha = smooth((u - 0.74) / 0.08);

    const X = (tFrac: number): number => L.x0 + tFrac * L.pw;
    // Top 28 px of heatmap pane reserved cleanly for header label & "Plus · 48 h" pill so neither touches the highest ask wall
    const hmY = (p: number): number => L.hmTop + 29 + ((110.6 - p) / (110.6 - 96.2)) * (L.hmFoot - L.hmTop - 39);
    const cvdY = (v: number): number => L.cvdFoot - 8 - v * (L.cvdFoot - L.cvdTop - 26);

    // Panel backgrounds
    g.fillStyle = th.panel;
    g.fillRect(L.x0, L.hmTop, L.pw, L.hmFoot - L.hmTop);
    g.fillRect(L.x0, L.cvdTop, L.pw, L.cvdFoot - L.cvdTop);

    // Subtle horizontal gridlines
    g.save();
    g.strokeStyle = th.line; g.lineWidth = 1; g.globalAlpha = 0.65;
    g.beginPath();
    for (const f of [0.25, 0.5, 0.75]) {
      const y = Math.round(mix(L.hmTop, L.hmFoot, f)) + 0.5;
      g.moveTo(L.x0, y); g.lineTo(L.x1, y);
    }
    const midCvd = Math.round((L.cvdTop + L.cvdFoot) / 2) + 0.5;
    g.moveTo(L.x0, midCvd); g.lineTo(L.x1, midCvd);
    g.stroke();
    g.restore();

    // Helper: draw heatmap walls, candles, bubbles and liquidation diamonds clipped to [clipX0, clipX1]
    const drawMarket = (clipX0: number, clipX1: number, tint: boolean): void => {
      if (clipX1 <= clipX0 + 0.5) return;
      g.save();
      g.beginPath(); g.rect(clipX0, L.hmTop, clipX1 - clipX0, L.hmFoot - L.hmTop); g.clip();
      if (tint) {
        g.fillStyle = plus; g.globalAlpha = th.dark ? 0.09 : 0.06;
        g.fillRect(clipX0, L.hmTop, clipX1 - clipX0, L.hmFoot - L.hmTop);
        g.globalAlpha = 1;
      }
      // Heatmap walls using the page's own colour ramp
      const bandH = 6;
      for (const wall of HEAL_WALLS) {
        const wa = Math.max(X(wall.a), clipX0), wb = Math.min(X(wall.b), clipX1);
        if (wb <= wa) continue;
        g.fillStyle = ramp(th, clamp(wall.s), clamp(wall.s * 0.92));
        g.fillRect(wa, hmY(wall.p) - bandH / 2, wb - wa, bandH);
      }
      // Candlesticks
      const slot = L.pw / HEAL_CANDLES.length, cw = Math.max(3, Math.min(10, slot * 0.52));
      HEAL_CANDLES.forEach((c, i) => {
        const cx = L.x0 + (i + 0.5) * slot;
        if (cx + cw < clipX0 || cx - cw > clipX1) return;
        const up = c.close >= c.open;
        g.strokeStyle = th.text; g.globalAlpha = 0.72; g.lineWidth = 1;
        g.beginPath(); g.moveTo(cx, hmY(c.high)); g.lineTo(cx, hmY(c.low)); g.stroke();
        g.globalAlpha = 0.92; g.fillStyle = up ? th.bid : th.ask;
        const y0 = hmY(Math.max(c.open, c.close)), y1 = hmY(Math.min(c.open, c.close));
        g.fillRect(cx - cw / 2, y0, cw, Math.max(2, y1 - y0));
      });
      g.globalAlpha = 1;
      // Trade bubbles & liquidation diamonds
      for (const m of HEAL_MARKS) {
        const c = HEAL_CANDLES[m.i]!, mx = L.x0 + (m.i + 0.5) * slot;
        if (mx + m.r < clipX0 || mx - m.r > clipX1) continue;
        const my = m.at === 'high' ? hmY(c.high) - m.r - 2 : hmY(c.low) + m.r + 2;
        if (m.kind === 'bubble') {
          positionDot(g, mx, my, m.r, m.buy ? th.bid : th.ask, 0.95);
        } else {
          g.save();
          g.fillStyle = m.buy ? th.bid : th.ask; g.strokeStyle = th.text; g.lineWidth = 1;
          g.beginPath(); g.moveTo(mx, my - m.r); g.lineTo(mx + m.r, my); g.lineTo(mx, my + m.r); g.lineTo(mx - m.r, my); g.closePath();
          g.fill(); g.stroke(); g.restore();
        }
      }
      g.restore();
    };

    // Helper: draw Spot & Perp CVD trajectories clipped to [clipX0, clipX1]
    const drawCvd = (clipX0: number, clipX1: number, tint: boolean): void => {
      if (clipX1 <= clipX0 + 0.5) return;
      g.save();
      g.beginPath(); g.rect(clipX0, L.cvdTop, clipX1 - clipX0, L.cvdFoot - L.cvdTop); g.clip();
      if (tint) {
        g.fillStyle = plus; g.globalAlpha = th.dark ? 0.09 : 0.06;
        g.fillRect(clipX0, L.cvdTop, clipX1 - clipX0, L.cvdFoot - L.cvdTop);
        g.globalAlpha = 1;
      }
      const trace = (vals: readonly number[], color: string): void => {
        g.strokeStyle = color; g.lineWidth = 2; g.lineJoin = 'round'; g.lineCap = 'round';
        g.beginPath();
        vals.forEach((v, i) => {
          const px = X(i / (vals.length - 1)), py = cvdY(v);
          if (i === 0) g.moveTo(px, py); else g.lineTo(px, py);
        });
        g.stroke();
      };
      trace(HEAL_SPOT, cvdColors.spot);
      trace(HEAL_PERP, cvdColors.perp);
      g.restore();
    };

    // Helper: draw diagonal hatch inside a box
    const drawHatch = (bx: number, by: number, bw: number, bh: number, alpha: number): void => {
      if (bw <= 1) return;
      g.save();
      g.beginPath(); g.rect(bx, by, bw, bh); g.clip();
      g.fillStyle = th.bg; g.globalAlpha = (th.dark ? 0.42 : 0.52) * alpha;
      g.fillRect(bx, by, bw, bh);
      g.strokeStyle = th.muted; g.lineWidth = 1; g.globalAlpha = 0.22 * alpha;
      g.beginPath();
      for (let d = -bh; d < bw + bh; d += 9) { g.moveTo(bx + d, by + bh); g.lineTo(bx + d + bh, by); }
      g.stroke();
      g.restore();
    };

    // 1. Left recorded segment (grows in during Beat 1)
    const leftEnd = mix(L.x0, L.gx0, leftGrow);
    drawMarket(L.x0, leftEnd, false);
    drawCvd(L.x0, leftEnd, false);

    // 2. Right recorded segment (comes back online at start of Beat 2)
    if (rightGrow > 0.01) {
      const rightEnd = mix(L.gx1, L.x1, rightGrow);
      drawMarket(L.gx1, rightEnd, false);
      drawCvd(L.gx1, rightEnd, false);
    }

    // 3. Unhealed outage gap: [beamX, L.gx1] wipes off cleanly ahead of the scan beam
    if (gapReveal > 0.01 && beamX < L.gx1 - 0.5) {
      const remW = L.gx1 - beamX;
      drawHatch(beamX, L.hmTop + 1, remW, L.hmFoot - L.hmTop - 2, gapReveal);
      drawHatch(beamX, L.cvdTop + 1, remW, L.cvdFoot - L.cvdTop - 2, gapReveal);

      // Stark dashed CVD flatlines inside unhealed region [beamX, L.gx1]
      g.save();
      g.beginPath(); g.rect(beamX, L.cvdTop, remW, L.cvdFoot - L.cvdTop); g.clip();
      g.globalAlpha = 0.78 * gapReveal; g.lineWidth = 1.8; g.setLineDash([5, 4]);
      const sL = cvdY(HEAL_SPOT[8]!), sR = cvdY(HEAL_SPOT[16]!);
      const pL = cvdY(HEAL_PERP[8]!), pR = cvdY(HEAL_PERP[16]!);
      g.strokeStyle = cvdColors.spot;
      g.beginPath(); g.moveTo(L.gx0, sL); g.lineTo(L.gx1, sL); g.lineTo(L.gx1, sR); g.stroke();
      g.strokeStyle = cvdColors.perp;
      g.beginPath(); g.moveTo(L.gx0, pL); g.lineTo(L.gx1, pL); g.lineTo(L.gx1, pR); g.stroke();
      g.restore();
    }

    // Centered "PC off" pill fades out smoothly as the scan beam enters the gap (never sliced mid-word!)
    const pcOffAlpha = gapReveal * (1 - smooth((sweep - 0.03) / 0.2));
    if (pcOffAlpha > 0.02) {
      g.save();
      g.globalAlpha = pcOffAlpha;
      const offLabel = tg('PC off'), pcCx = (L.gx0 + L.gx1) / 2, pcCy = (L.hmTop + 26 + L.hmFoot) / 2;
      const offSize = fitSize(g, offLabel, L.gw - 34, 11.5, 650);
      font(g, offSize, 650);
      const pillW = Math.min(L.gw - 12, g.measureText(offLabel).width + 32), pillH = 24;
      g.fillStyle = th.panel; g.strokeStyle = th.line; g.lineWidth = 1;
      g.beginPath(); g.roundRect(pcCx - pillW / 2, pcCy - pillH / 2, pillW, pillH, 12); g.fill(); g.stroke();
      const icX = pcCx - pillW / 2 + 13;
      g.strokeStyle = th.muted; g.lineWidth = 1.4; g.lineCap = 'round';
      g.beginPath(); g.arc(icX, pcCy + 0.5, 4.2, -Math.PI * 0.25, Math.PI * 1.25); g.stroke();
      g.beginPath(); g.moveTo(icX, pcCy - 4.5); g.lineTo(icX, pcCy + 0.2); g.stroke();
      note(g, offLabel, icX + 9, pcCy + 0.5, th, 'left', th.text, offSize, 650);
      g.restore();
    }

    // 4. Healed recovery region inside gap: [L.gx0, beamX]
    if (beamX > L.gx0 + 0.5) {
      drawMarket(L.gx0, beamX, true);
      drawCvd(L.gx0, beamX, true);
      // Dashed vertical Plus boundary brackets
      g.save();
      g.strokeStyle = plus; g.lineWidth = 1; g.globalAlpha = 0.52; g.setLineDash([3, 3]);
      g.beginPath();
      g.moveTo(Math.round(L.gx0) + 0.5, L.hmTop + 1); g.lineTo(Math.round(L.gx0) + 0.5, L.dbFoot);
      if (sweep > 0.98) {
        g.moveTo(Math.round(L.gx1) - 0.5, L.hmTop + 1); g.lineTo(Math.round(L.gx1) - 0.5, L.dbFoot);
      }
      g.stroke();
      g.restore();
    }

    // Panel borders & labels
    g.strokeStyle = th.line; g.lineWidth = 1;
    g.strokeRect(L.x0 + 0.5, L.hmTop + 0.5, L.pw - 1, L.hmFoot - L.hmTop - 1);
    g.strokeRect(L.x0 + 0.5, L.cvdTop + 0.5, L.pw - 1, L.cvdFoot - L.cvdTop - 1);

    // Subtle top-left title inside Heatmap pane & Spot/Perp legend inside CVD pane
    const hmTitle = tg('Heatmap, candles & orders');
    note(g, hmTitle, L.x0 + 8, L.hmTop + 11, th, 'left', th.muted, fitSize(g, hmTitle, L.gw - 10, 10.5, 600), 600, true);
    const spotWord = t('Spot'), perpWord = t('Perp');
    g.fillStyle = cvdColors.spot; g.beginPath(); g.arc(L.x0 + 11, L.cvdTop + 11, 2.8, 0, Math.PI * 2); g.fill();
    note(g, spotWord, L.x0 + 17, L.cvdTop + 11, th, 'left', th.muted, 10, 600);
    font(g, 10, 600);
    const perpX = L.x0 + 25 + g.measureText(spotWord).width;
    g.fillStyle = cvdColors.perp; g.beginPath(); g.arc(perpX, L.cvdTop + 11, 2.8, 0, Math.PI * 2); g.fill();
    note(g, perpWord, perpX + 6, L.cvdTop + 11, th, 'left', th.muted, 10, 600);

    // Top-right "Plus · 48 h" badge once healing completes
    if (doneAlpha > 0.02) {
      g.save(); g.globalAlpha = doneAlpha;
      const tag = tg('Plus · 48 h');
      const tagSize = fitSize(g, tag, L.gw - 18, 10.5, 700);
      font(g, tagSize, 700);
      const bw = g.measureText(tag).width + 24, bx = L.x1 - bw - 6, by = L.hmTop + 5;
      g.fillStyle = th.panel; g.strokeStyle = plus; g.lineWidth = 1;
      g.beginPath(); g.roundRect(bx, by, bw, 19, 9.5); g.fill();
      g.globalAlpha = doneAlpha * 0.14; g.fillStyle = plus; g.fill();
      g.globalAlpha = doneAlpha * 0.72; g.stroke();
      g.globalAlpha = doneAlpha;
      g.strokeStyle = plus; g.lineWidth = 1.6; g.lineCap = 'round'; g.lineJoin = 'round';
      g.beginPath(); g.moveTo(bx + 7, by + 9.8); g.lineTo(bx + 9.5, by + 12.2); g.lineTo(bx + 14.2, by + 7.2); g.stroke();
      note(g, tag, bx + 18, by + 10, th, 'left', plus, tagSize, 700);
      g.restore();
    }

    // 5. Local SQLite DB 12-hour segmented bar aligned pixel-for-pixel with [L.gx0, L.gx1] (cells 4..7)
    const nCells = 12, cellW = L.pw / nCells;
    for (let i = 0; i < nCells; i++) {
      const cx = L.x0 + i * cellW + 1.5, cw = cellW - 3, midCell = cx + cw / 2;
      const isGap = i >= 4 && i <= 7;
      const recorded = i < 4 ? midCell <= leftEnd + 2 : i >= 8 ? rightGrow > 0.01 && midCell <= mix(L.gx1, L.x1, rightGrow) + 2 : false;
      const healedCell = isGap && midCell <= beamX;
      g.save();
      if (healedCell) {
        const pop = smooth((beamX - (cx - 4)) / (cw * 1.4));
        g.fillStyle = plus; g.globalAlpha = 0.28 + 0.52 * pop;
        g.beginPath(); g.roundRect(cx, L.dbTop, cw, L.dbFoot - L.dbTop, 3); g.fill();
        g.strokeStyle = plus; g.globalAlpha = 0.9; g.lineWidth = 1.2; g.stroke();
      } else if (recorded) {
        g.fillStyle = th.text; g.globalAlpha = th.dark ? 0.16 : 0.11;
        g.beginPath(); g.roundRect(cx, L.dbTop, cw, L.dbFoot - L.dbTop, 3); g.fill();
        g.strokeStyle = th.line; g.globalAlpha = 1; g.lineWidth = 1; g.stroke();
      } else if (isGap && gapReveal > 0.02) {
        g.fillStyle = th.muted; g.globalAlpha = (th.dark ? 0.08 : 0.09) * gapReveal;
        g.beginPath(); g.roundRect(cx, L.dbTop, cw, L.dbFoot - L.dbTop, 3); g.fill();
        g.strokeStyle = th.muted; g.globalAlpha = 0.78 * gapReveal; g.lineWidth = 1.1; g.setLineDash([3, 2.5]); g.stroke();
      } else {
        g.strokeStyle = th.line; g.globalAlpha = 0.35; g.lineWidth = 1;
        g.beginPath(); g.roundRect(cx, L.dbTop, cw, L.dbFoot - L.dbTop, 3); g.stroke();
      }
      g.restore();
    }

    // 6. Luminous scan beam sweeping across [L.gx0, L.gx1]
    if (beamAlpha > 0.01) {
      g.save();
      g.globalAlpha = beamAlpha;
      const wakeW = Math.min(30, beamX - L.gx0 + 6);
      const grad = g.createLinearGradient(beamX - wakeW, 0, beamX, 0);
      grad.addColorStop(0, 'rgba(138, 63, 252, 0)');
      grad.addColorStop(1, th.dark ? 'rgba(138, 63, 252, 0.34)' : 'rgba(138, 63, 252, 0.22)');
      g.fillStyle = grad;
      g.fillRect(beamX - wakeW, L.hmTop + 1, wakeW, L.dbFoot - L.hmTop - 1);
      g.strokeStyle = plus; g.lineWidth = 2;
      g.beginPath(); g.moveTo(beamX, L.hmTop + 1); g.lineTo(beamX, L.dbFoot); g.stroke();
      // Crisp downward write chevron between CVD and Local DB visually showing backfill writing to SQLite
      const arrY = (L.cvdFoot + L.dbTop) / 2;
      g.strokeStyle = plus; g.lineWidth = 1.6; g.lineCap = 'round'; g.lineJoin = 'round';
      g.beginPath(); g.moveTo(beamX - 4, arrY - 2); g.lineTo(beamX, arrY + 2.5); g.lineTo(beamX + 4, arrY - 2); g.stroke();
      // Active write head dot on the DB row
      g.fillStyle = plus; g.strokeStyle = th.bg; g.lineWidth = 1.5;
      g.beginPath(); g.arc(beamX, (L.dbTop + L.dbFoot) / 2, 4.2, 0, Math.PI * 2); g.fill(); g.stroke();
      g.restore();
    }

    // 7. Footer: SQLite DB icon + "Local database" left, "Healed by Plus" centered under gap, green live dot + "Live" right
    const dbIcX = L.x0 + 6, dbIcY = L.footY - 0.5;
    g.save();
    g.strokeStyle = th.muted; g.lineWidth = 1.15;
    g.beginPath(); g.ellipse(dbIcX, dbIcY - 4, 5, 2.2, 0, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.moveTo(dbIcX - 5, dbIcY - 4); g.lineTo(dbIcX - 5, dbIcY + 3.5); g.ellipse(dbIcX, dbIcY + 3.5, 5, 2.2, 0, Math.PI, 0, true); g.lineTo(dbIcX + 5, dbIcY - 4); g.stroke();
    g.beginPath(); g.ellipse(dbIcX, dbIcY - 0.2, 5, 2.2, 0, 0, Math.PI); g.stroke();
    g.restore();
    const dbWord = tg('Local database'), liveWord = tg('Live'), healedWord = tg('Healed by Plus');
    note(g, dbWord, dbIcX + 9, L.footY, th, 'left', th.muted, fitSize(g, dbWord, L.gw - 18, 10.5, 500), 500);
    if (sweep > 0.15) {
      g.save(); g.globalAlpha = smooth((sweep - 0.15) / 0.35);
      note(g, healedWord, (L.gx0 + L.gx1) / 2, L.footY, th, 'center', plus, fitSize(g, healedWord, L.gw - 6, 11, 700), 700);
      g.restore();
    }
    const liveSize = fitSize(g, liveWord, L.gw - 24, 10.5, 500);
    font(g, liveSize, 500);
    const liveW = g.measureText(liveWord).width;
    g.fillStyle = th.bid; g.beginPath(); g.arc(L.x1 - liveW - 7, L.footY - 0.5, 3, 0, Math.PI * 2); g.fill();
    note(g, liveWord, L.x1, L.footY, th, 'right', th.muted, liveSize, 500);

    // 8. Subtle hover highlight when pointer inspects a region
    if (ptr && ptr.x >= L.x0 && ptr.x <= L.x1) {
      const inGap = ptr.x >= L.gx0 && ptr.x <= L.gx1;
      const box = ptr.y >= L.hmTop && ptr.y <= L.hmFoot ? { y: L.hmTop, h: L.hmFoot - L.hmTop }
        : ptr.y >= L.cvdTop && ptr.y <= L.cvdFoot ? { y: L.cvdTop, h: L.cvdFoot - L.cvdTop }
          : ptr.y >= L.dbTop - 4 && ptr.y <= L.dbFoot + 4 ? { y: L.dbTop, h: L.dbFoot - L.dbTop } : null;
      if (box) {
        const hx = inGap ? L.gx0 : ptr.x < L.gx0 ? L.x0 : L.gx1;
        const hw = inGap ? L.gw : ptr.x < L.gx0 ? L.gx0 - L.x0 : L.x1 - L.gx1;
        g.save();
        g.strokeStyle = inGap ? plus : th.text; g.lineWidth = 1.5; g.globalAlpha = 0.85;
        g.strokeRect(hx + 0.5, box.y + 0.5, hw - 1, box.h - 1);
        g.restore();
      }
    }

    strip(g, w, th, u, HEAL_MS, [
      [0, tg('Your local copy records BTC while your computer is on.')],
      [0.22, tg('Shut down or sleep, and the recording leaves a gap.')],
      [0.48, tg('Back online, Plus pulls the missed hours from the cache.')],
      [0.78, tg('Written into your local database, up to 48 h back.')],
    ]);
  },
  describe(w, h, x, y) {
    const L = healLayout(w, h);
    if (x < L.x0 || x > L.x1) return null;
    const inGap = x >= L.gx0 && x <= L.gx1;
    if (y >= L.hmTop && y <= L.hmFoot) return inGap
      ? tg('Missed heatmap walls, candles, large trades and liquidations restored by Plus.')
      : tg('Heatmap depth and trades recorded while your computer was on.');
    if (y >= L.cvdTop && y <= L.cvdFoot) return inGap
      ? tg('Flat CVD lines across the outage are replaced with the real Spot and Perp flow.')
      : tg('Spot and Perp CVD recorded on your local copy.');
    if (y >= L.dbTop - 4 && y <= L.dbFoot + 6) return inGap
      ? tg('Backfilled hours written straight into your local database, up to 48 h back.')
      : tg('Hours already stored in your local SQLite database.');
    return null;
  },
};

/**
 * Market orders (the Positions pane's lanes): in one bar a group bought $20K and sold $80K at market; the buying cancels as much selling and
 * one bar is left, $60K down in the sell colour; then each side splits into opened and closed, as the bar's card says. The last frame, where
 * it rests (and all a reduced-motion reader sees), holds every step: both sides faint with their parts, and the net bar.
 */
const MO_MS = 9_000;
const marketOrders: Scene = {
  duration: MO_MS, rest: 0.96, height: 232,
  draw(g, w, h, u, th) {
    g.fillStyle = th.bg; g.fillRect(0, 0, w, h);
    const x0 = 10, cw = w - 20, top = STRIP + 8, zero = top + 46, k = 1.12;
    g.fillStyle = th.panel; g.fillRect(x0, top, cw, h - top - 6);
    g.strokeStyle = th.line; g.lineWidth = 1; g.strokeRect(x0 + 0.5, top + 0.5, cw - 1, h - top - 7);
    const grow = smooth((u - 0.04) / 0.16), move = smooth((u - 0.3) / 0.09), shrink = smooth((u - 0.39) / 0.09), split = smooth((u - 0.6) / 0.12);
    const bw = clamp(w * 0.065, 18, 34), b1 = x0 + Math.max(16, w * 0.055), b2 = b1 + bw + 8, bn = x0 + w * 0.34, cols = x0 + w * 0.52;
    g.fillStyle = th.muted; g.fillRect(x0 + 6, Math.round(zero), cols - x0 - 18, 1);
    // One side's bar: its parts from the zero line out (opened nearest it, solid; closed beyond it, lighter and outlined once split).
    const side = (x: number, up: boolean, parts: readonly number[], alpha: number): void => {
      let from = 0;
      parts.forEach((part, i) => {
        const hh = part * k * grow, y0 = up ? zero - from - hh : zero + 1 + from, closed = i === 1;
        g.save(); g.fillStyle = g.strokeStyle = up ? th.bid : th.ask;
        g.globalAlpha = alpha * (closed ? mix(1, 0.42, split) : 1); g.fillRect(x, y0, bw, hh);
        if (closed && split > 0.02 && hh > 2) { g.globalAlpha = alpha * split; g.lineWidth = 1; g.strokeRect(x + 0.5, y0 + 0.5, bw - 1, hh - 1); }
        g.restore(); from += hh;
      });
    };
    const faint = mix(0.86, 0.34, shrink);
    side(b1, true, [5, 15], faint);
    side(b2, false, [50, 30], faint);
    if (grow > 0.02) {
      g.save(); g.globalAlpha = grow * mix(1, 0.75, shrink);
      // Centred on its bar, but never past the panel's left edge (a narrow help panel puts the bar near it).
      const bought = tg('Bought {amount}', { amount: '$20K' }), boughtSize = fitSize(g, bought, bn - x0, 10.5);
      font(g, boughtSize, 400);
      note(g, bought, Math.max(b1 + bw / 2, x0 + 6 + g.measureText(bought).width / 2), zero - 20 * k * grow - 9, th, 'center', th.text, boughtSize, 400);
      note(g, tg('Sold {amount}', { amount: '$80K' }), b2 + bw / 2, zero + 80 * k * grow + 12, th, 'center', th.text, fitSize(g, tg('Sold {amount}', { amount: '$80K' }), bn - x0, 10.5), 400);
      g.restore();
    }
    // The buying goes over to the selling and cancels as much of it: one bar is left, down in the sell colour.
    if (move > 0.001) {
      const xb = mix(b1, bn, move), xs = mix(b2, bn, move), hb = 20 * k * (1 - shrink), hs = (80 - 20 * shrink) * k;
      g.save();
      g.fillStyle = th.ask; g.globalAlpha = 0.9; g.fillRect(xs, zero + 1, bw + 4, hs);
      if (hb > 0.5) { g.fillStyle = th.bid; g.globalAlpha = 0.9; g.fillRect(xb, zero - hb, bw + 4, hb); }
      g.restore();
      if (shrink > 0.5) {
        // Under the bar's end once it has risen clear of the "Sold" words' row (a long language's words would run into them), kept between the
        // sold bar and the card's column.
        g.save(); g.globalAlpha = smooth((shrink - 0.5) / 0.5);
        const words = tg('Net sold {amount}', { amount: '$60K' }), left = b2 + bw + 4, size = fitSize(g, words, cols - 4 - left, 11, 600);
        font(g, size, 600);
        const half = g.measureText(words).width / 2, cx = Math.max(left + half, Math.min(bn + (bw + 4) / 2, cols - 4 - half));
        note(g, words, cx, zero + 1 + hs + 12, th, 'center', th.ask, size, 600);
        g.restore();
      }
    }
    // The card's split: each side's opened and closed, the closed parts lighter, as the bars beside them.
    if (split > 0.01) {
      const rows: readonly (readonly [string, string, string, boolean] | readonly [string])[] = [
        [tg('Of the buys')], [t('≈ Opened longs'), '$5K', th.bid, false], [t('≈ Closed shorts'), '$15K', th.bid, true],
        [tg('Of the sales')], [t('≈ Opened shorts'), '$50K', th.ask, false], [t('≈ Closed longs'), '$30K', th.ask, true],
      ];
      const room = x0 + cw - 10 - cols, step = Math.min(24, (h - top - 26) / rows.length);
      // A narrow figure (a help panel) in a long language puts every amount under its label, all four rows alike, so none runs into the other.
      font(g, 10.5, 600);
      const two = rows.some(r => r.length > 1 && fitSize(g, r[0], room - 22 - g.measureText(r[1]!).width, 10.5) < 9.5);
      g.save(); g.globalAlpha = split;
      rows.forEach((row, i) => {
        const y = top + 16 + i * step;
        if (row.length === 1) { note(g, row[0], cols, y, th, 'left', th.muted, fitSize(g, row[0], room, 10.5, 600), 600); return; }
        const [label, amount, colour, closed] = row;
        g.save(); g.fillStyle = g.strokeStyle = colour; g.globalAlpha = split * (closed ? 0.42 : 0.9); g.fillRect(cols, y - 4.5, 9, 9);
        if (closed) { g.globalAlpha = split; g.strokeRect(cols + 0.5, y - 4, 8, 8); }
        g.restore();
        font(g, 10.5, 600); const amountW = g.measureText(amount).width;
        if (!two) {
          note(g, label, cols + 14, y, th, 'left', th.text, fitSize(g, label, room - 22 - amountW, 10.5), 400);
          note(g, amount, x0 + cw - 10, y, th, 'right', th.text, 10.5, 600);
        } else {
          note(g, label, cols + 14, y - 5, th, 'left', th.text, fitSize(g, label, room - 14, 10), 400);
          note(g, amount, x0 + cw - 10, y + 7, th, 'right', th.text, 10, 600);
        }
      });
      g.restore();
    }
    strip(g, w, th, u, MO_MS, [[0, tg('In one bar, a group bought $20K and sold $80K at market.')], [0.3, tg('Buying cancels as much selling. $60K more was sold.')],
      [0.45, tg('The lane draws that net: down, in the sell colour.')], [0.6, tg('Point at the bar: its card splits each side into opened and closed.')]]);
  },
};

// ---- Scales: the lanes' three shadings (Karl, 2026-12-09) ----------------------------------------------------------------------------

/** The lanes' shadings, in the Levels control's order. */
const SHADINGS = ['balanced', 'steps', 'local'] as const;
const SCALES_MS = 13_500;
/** Where the scene's columns go: the rows' dollars as bars, then a lane for each shading, all on the same rows. */
function scalesLayout(w: number, h: number): { top: number; foot: number; rh: number; cols: { x: number; w: number }[] } {
  const x0 = 12, x1 = w - 12, gap = Math.max(6, Math.min(12, w * 0.02)), barW = Math.round((x1 - x0) * 0.3), laneW = (x1 - x0 - barW - 3 * gap) / 3;
  const top = STRIP + 34, foot = h - 12;
  return { top, foot, rh: (foot - top) / LANE_SAMPLE.length, cols: [{ x: x0, w: barW }, ...SHADINGS.map((_, i) => ({ x: x0 + barW + gap + i * (laneW + gap), w: laneW }))] };
}
/** The column under the pointer: 0 the dollars, 1 to 3 the lanes; -1 none. */
const scalesColumn = (w: number, h: number, x: number, y: number): number => {
  const L = scalesLayout(w, h);
  return y < L.top - 24 || y > L.foot ? -1 : L.cols.findIndex(c => x >= c.x - 3 && x <= c.x + c.w + 3);
};
/**
 * The levels' sample (`LANE_SAMPLE`: ordinary rows with one large row among them, a block of rows all large, then small rows) as bars of their
 * dollars, then shaded by each rule as the map shades a lane (`laneSample`: the page's own code). Each lane comes in front in turn, the bars
 * of the rows it lights outlined; a pointer on a lane brings that one in front and says what it does.
 */
const scales: Scene = {
  duration: SCALES_MS, rest: 0.92, height: 312,
  draw(g, w, h, u, th, pointer) {
    g.fillStyle = th.bg; g.fillRect(0, 0, w, h);
    const L = scalesLayout(w, h), n = LANE_SAMPLE.length, max = Math.max(...LANE_SAMPLE), k = u * 3, phase = Math.min(2, Math.floor(k));
    const held = pointer ? scalesColumn(w, h, pointer.x, pointer.y) : -1;
    // How far each lane is in front: in turn, each coming in over the first tenth of its third; the pointer's at once.
    const front = SHADINGS.map((_, i) => held > 0 ? (i === held - 1 ? 1 : 0) : i === phase ? smooth((k - phase) / 0.1) : i === (phase + 2) % 3 && k - phase < 0.1 ? 1 - smooth((k - phase) / 0.1) : 0);
    const lit = SHADINGS.map(sh => laneSample(sh));
    const names = [tg('Dollars'), ...SHADINGS.map(sh => lookWords(sh).name)];
    // The column heads, the lane in front in the text colour.
    L.cols.forEach((c, i) => {
      const on = i === 0 ? 1 : front[i - 1]!, weight = on > 0.5 ? 700 : 500;
      note(g, names[i]!, c.x, L.top - 13, th, 'left', on > 0.5 ? th.text : th.muted, fitSize(g, names[i]!, c.w, 11.5, weight), weight);
    });
    // The rows' dollars, to one scale; the rows the lane in front lights (at least 0.3 strong) outlined.
    const bars = L.cols[0]!;
    for (let r = 0; r < n; r++) {
      const v = LANE_SAMPLE[r]!, y = L.top + r * L.rh, bh = Math.max(1, L.rh - 2), len = Math.max(v > 0 ? 1.5 : 0, bars.w * v / max);
      g.globalAlpha = 0.8; g.fillStyle = th.ask; g.fillRect(bars.x, y + 1, len, bh);
      const ring = SHADINGS.reduce((m, _, i) => Math.max(m, lit[i]![r]! >= 0.3 ? front[i]! : 0), 0);
      if (ring > 0.02 && v > 0) { g.globalAlpha = ring; g.strokeStyle = th.text; g.lineWidth = 1; g.strokeRect(bars.x - 1.5, Math.round(y) + 0.5, Math.max(len, 4) + 3, Math.round(L.rh) - 1); }
    }
    g.globalAlpha = 1;
    // Each lane: the same rows shaded by its rule; the others stay readable behind the one in front.
    SHADINGS.forEach((sh, i) => {
      const c = L.cols[i + 1]!, on = front[i]!, dim = 0.62 + 0.38 * on;
      for (let r = 0; r < n; r++) {
        const a = lit[i]![r]!;
        if (a <= 0) continue;
        g.globalAlpha = a * dim; g.fillStyle = th.ask; g.fillRect(c.x + 1, L.top + r * L.rh, c.w - 2, Math.max(1, L.rh - 0.6));
      }
      g.globalAlpha = 0.35 + 0.65 * on; g.strokeStyle = on > 0.5 ? th.text : th.line; g.lineWidth = 1;
      g.strokeRect(Math.round(c.x) + 0.5, Math.round(L.top) - 0.5, Math.round(c.w) - 1, Math.round(L.foot - L.top) + 1);
      g.globalAlpha = 1;
    });
    // Steps names its multiples of the ordinary row where they are: the ordinary rows, the block (three times) and the large row (nine).
    const steps = front[1]!;
    if (steps > 0.05) {
      const c = L.cols[2]!;
      g.save(); g.globalAlpha = steps;
      for (const [r, text] of [[1, '×1'], [11, '×3'], [3, '×9']] as const) note(g, text, c.x + c.w - 4, L.top + (r + 0.5) * L.rh, th, 'right', th.text, Math.min(10.5, Math.max(8, L.rh + 1)), 700);
      g.restore();
    }
    // The sentence is the front lane's: the one held by the pointer, else the one whose turn it is.
    strip(g, w, th, held > 0 ? (held - 1) / 3 + 0.05 : u, SCALES_MS, [[0, tg('Balanced lights where the money is.')], [1 / 3, tg('Steps: each shade is three times the one before.')], [2 / 3, tg('Local lights the level that stands above its neighbours.')]]);
  },
  describe(w, h, x, y) {
    const col = scalesColumn(w, h, x, y);
    return col < 0 ? null : col === 0 ? tg('Each bar is a row\'s dollars, all on one scale.') : lookWords(SHADINGS[col - 1]!).hint;
  },
};

/** Argus's made-up hours (inner/argus-figure.ts); their words stand here, where the packs' list is read from. */
const argus: Scene = argusScene({ smooth, note, strip, fitSize, candle: greyCandle }, () => ({
  calm: tg('A calm hour. The price hardly moves.'), warns: tg('Argus warns: the price is likely to move more next hour. Its clock starts.'),
  rises: tg('The price may rise.'), rose: tg('The price moved much more than in the hour before: the warning came true.'), falls: tg('Or it may fall just as far. Argus never says which.'),
  stays: tg('Some hours stay calm all the same.'), stayed: tg('The price moved no more than in the hour before: the warning did not come true.'), marks: tg('A filled mark: the warning came true. A hollow one: it did not.'),
  moved: tg('How much the price moved'), names: [tg('It rises'), tg('It falls'), tg('It stays calm')],
}));
/** Its stripe in the bottom bar (inner/argus-stripe-figure.ts). */
const argusStripe: Scene = stripeScene({ smooth, note, strip, fitSize, candle: greyCandle, pointer }, () => ({
  nothing: tg('Nothing new: the stripe says when the last alert came.'), falls: tg('The price falls fast. The news comes in once, then stays still.'), more: tg('Something else happens. The latest news appears, and the lamp at the end lights up.'),
  press: tg('Press to open the list of both, and the lamp goes out.'), later: tg('After fifteen minutes the news clears. The time of the last alert stays.'), warning: tg('A warning stays visible while it holds.'),
}));

// ---- the gauges of the Macro view ------------------------------------------------------------------------------------------------------

/** A gauge's window at `x`, `y` (macro/meter.ts), `lit` or dark: what `inside` draws on it is cut at its rim. */
function gaugeWindow(g: Ctx, x: number, y: number, w: number, h: number, lit: boolean, th: Theme, inside: () => void): void {
  g.save(); g.translate(Math.round(x), Math.round(y)); g.beginPath(); g.rect(0, 0, w, h); g.clip(); g.globalAlpha = 1; g.fillStyle = lit ? LIT.face : th.bg; g.fillRect(0, 0, w, h); inside(); g.restore();
  g.globalAlpha = 1; g.strokeStyle = lit ? LIT.edge : th.muted; g.lineWidth = 1; g.strokeRect(Math.round(x) + 0.5, Math.round(y) + 0.5, Math.round(w) - 1, Math.round(h) - 1);
}
/** A piece of its scale, and a needle from its turning point under the window. */
function scaleArc(g: Ctx, m: Meter, from: number, to: number, ink: string, wide: number, alpha = 1): void { const a = (q: number): number => (turnOf(m, q) - 90) * Math.PI / 180; g.lineCap = 'butt'; g.strokeStyle = ink; g.globalAlpha = alpha; g.lineWidth = wide; g.beginPath(); g.arc(m.x, m.y, m.r, a(from), a(to)); g.stroke(); }
function scaleNeedle(g: Ctx, m: Meter, place: number, ink: string, wide: number, alpha = 1): void { const tip = spotOf(m, place); g.strokeStyle = ink; g.globalAlpha = alpha; g.lineWidth = wide; g.beginPath(); g.moveTo(m.x, m.y); g.lineTo(tip.x, tip.y); g.stroke(); }
/** An indicator's gauge with its needle at `place` (NaN: it has nothing to say yet) and the faint one at `was`; lit near either end. */
function placeGauge(g: Ctx, x: number, y: number, w: number, h: number, place: number, was: number, th: Theme): void {
  const k = w / 28, m = meter(w, h, 3.4 * k, 3.2 * k, 30), known = Number.isFinite(place), lit = known && (place >= HIGH || place <= LOW), ink = lit ? LIT.mark : th.muted, hand = lit ? LIT.needle : th.text;
  gaugeWindow(g, x, y, w, h, lit, th, () => { scaleArc(g, m, 0.06, 0.94, ink, 0.9 * k, lit ? 1 : 0.75); scaleArc(g, m, 0, 0.05, ink, 2.6 * k); scaleArc(g, m, 0.95, 1, ink, 2.6 * k); if (!known) return; if (Number.isFinite(was)) scaleNeedle(g, m, was, hand, 1.3 * k, 0.3); scaleNeedle(g, m, place, hand, 1.6 * k); });
}
/** The Compass's: its seven zones for a scale, the one the needle is in alight. */
function zoneGauge(g: Ctx, x: number, y: number, w: number, h: number, q: number, th: Theme): void {
  const k = w / 54, m = meter(w, h, 5.6 * k, 5 * k, 38), here = zoneAt(q);
  gaugeWindow(g, x, y, w, h, false, th, () => { for (const z of ZONES) { const [ink, a] = zoneTone(th, z); scaleArc(g, m, z / ZONE_COUNT + (z ? 0.007 : 0), (z + 1) / ZONE_COUNT - (z < 6 ? 0.007 : 0), ink, (z === here ? 6.4 : 3.4) * k, z === here ? 1 : 0.42 * a + 0.12); } scaleNeedle(g, m, q, th.text, 1.9 * k); });
}

// ---- the Compass of the Macro view: an example line through its seven zones, and its gauge ------------------------------------------------

const COMPASS_MS = 16_000;
/** Where its parts go: the zones' names, the line up to today and the room after it, and beside them the gauge (`cx` its middle, `gy` its top, `gw` by `gh`). */
function compassLayout(w: number, h: number): { x0: number; x1: number; from: number; now: number; top: number; foot: number; cx: number; gy: number; gw: number; gh: number } {
  const x0 = 12, right = w - 12, x1 = x0 + (right - x0) * 0.66, top = STRIP + 10, foot = h - 24, from = x0 + clamp((x1 - x0) * 0.3, 56, 100), now = from + (x1 - from) * 0.78, gw = Math.round(Math.min(right - x1 - 10, 176)), gh = Math.round(gw * 0.48);
  return { x0, x1, from, now, top, foot, cx: (x1 + right) / 2 + 4, gy: Math.round((top + foot - gh) / 2 - 14), gw, gh };
}
/** A zone's colour and how strong it is: the buy colour under the balance, the sell colour over it, stronger the further out. */
const zoneTone = (th: Theme, z: number): readonly [string, number] => [z < 3 ? th.bid : z > 3 ? th.ask : th.muted, [1, 0.68, 0.4, 0.6, 0.4, 0.68, 1][z]!];
/**
 * The example line comes to today day by day, a mark on it where a signal was given, while the gauge says each day's zone; then the pointer goes to
 * a price of a day to come and the gauge says what that would read. All of it is made up (plus/demo/compass-line.ts).
 */
const macroCompass: Scene = {
  duration: COMPASS_MS, rest: 0.9, height: 300,
  draw(g, w, h, u, th) {
    const { x0, x1, from, now, top, foot, cx, gy, gw, gh } = compassLayout(w, h), tall = foot - top, y = (q: number): number => foot - q * tall, x = (share: number): number => from + (now - from) * share;
    const known = knownAt(u), q = needleAt(u), here = zoneAt(q), lit = u > FADES && u < ANEW ? 1 - (u - FADES) / (ANEW - FADES) : 1;
    g.fillStyle = th.bg; g.fillRect(0, 0, w, h); g.fillStyle = th.panel; g.fillRect(x0, top, x1 - x0, tall);
    for (const z of ZONES) {
      const [ink, a] = zoneTone(th, z), up = y((z + 1) / ZONE_COUNT), high = tall / ZONE_COUNT, name = zoneName(z);
      g.globalAlpha = 0.16 * a + (z === here ? 0.1 : 0); g.fillStyle = ink; g.fillRect(x0, up, x1 - x0, high); g.globalAlpha = 1;
      note(g, name, x0 + 6, up + high / 2, th, 'left', th.text, fitSize(g, name, from - x0 - 10, 10.5), z === here ? 700 : 400);
    }
    g.strokeStyle = th.line; g.lineWidth = 1; g.strokeRect(x0 + 0.5, top + 0.5, x1 - x0 - 1, tall - 1);
    // Every day of it pale; the days up to the one the gauge is at in their zones' colours.
    const steps = 160; g.lineJoin = g.lineCap = 'round'; g.strokeStyle = th.muted; g.globalAlpha = 0.35; g.lineWidth = 1.2; g.beginPath();
    for (let k = 0; k <= steps; k++) { const px = x(k / steps), py = y(lineAt(k / steps)); if (k) g.lineTo(px, py); else g.moveTo(px, py); } g.stroke(); g.lineWidth = 2.4;
    // One stroke for each stretch in one zone, so that no seams show where its pieces meet.
    const zoneOfPiece = (k: number): number => zoneAt((lineAt(k / steps) + lineAt((k + 1) / steps)) / 2), upTo = Math.floor(known * steps); g.lineCap = 'butt';
    for (let k = 0; k < upTo;) {
      const z = zoneOfPiece(k), [ink, strong] = zoneTone(th, z); g.strokeStyle = ink; g.globalAlpha = lit * (0.35 + 0.65 * strong); g.beginPath(); g.moveTo(x(k / steps), y(lineAt(k / steps)));
      for (; k < upTo && zoneOfPiece(k) === z; k++) g.lineTo(x((k + 1) / steps), y(lineAt((k + 1) / steps))); g.stroke();
    }
    g.fillStyle = th.text; g.strokeStyle = th.bg; g.lineWidth = 1.4; g.globalAlpha = lit;
    for (const m of signals()) {
      if (m.at > known) continue; const mx = x(m.at), my = y(m.edge), s = m.deep ? 5 : 3.8; g.beginPath();
      if (m.deep) { g.moveTo(mx, my - s); g.lineTo(mx + s, my); g.lineTo(mx, my + s); g.lineTo(mx - s, my); g.closePath(); } else g.arc(mx, my, s, 0, Math.PI * 2);
      g.fill(); g.stroke();
    }
    g.globalAlpha = 1; g.strokeStyle = th.muted; g.lineWidth = 1; g.setLineDash([3, 3]); g.beginPath(); g.moveTo(Math.round(now) + 0.5, top); g.lineTo(Math.round(now) + 0.5, foot + 3); g.stroke(); g.setLineDash([]);
    note(g, t('Today'), now, foot + 12, th, 'center');
    if (known > 0) { g.globalAlpha = lit; g.fillStyle = th.text; g.strokeStyle = th.bg; g.lineWidth = 1.5; g.beginPath(); g.arc(x(known), y(lineAt(known)), 4, 0, Math.PI * 2); g.fill(); g.stroke(); g.globalAlpha = 1; }
    if (u >= ASKS && u < ANEW) {
      const ax = now + (x1 - now) * 0.62, ay = y(SUPPOSED); g.globalAlpha = Math.min(lit, smooth((u - ASKS) / 0.02)); g.strokeStyle = th.text; g.lineWidth = 1.5; g.setLineDash([2.5, 3]); g.beginPath(); g.moveTo(now, y(TODAY)); g.lineTo(ax, ay); g.stroke(); g.setLineDash([]);
      g.fillStyle = th.bg; g.beginPath(); g.arc(ax, ay, 4.6, 0, Math.PI * 2); g.fill(); g.stroke(); pointer(g, ax + 2, ay + 2, th); g.globalAlpha = 1;
    }
    // The gauge: at the left end the lowest zone, at the right the highest, the needle where the line, or the price asked about, stands.
    zoneGauge(g, cx - gw / 2, gy, gw, gh, q, th); const name = zoneName(here), room = w - 8 - x1 - 6; note(g, name, cx, gy + gh + 16, th, 'center', th.text, fitSize(g, name, room, 13, 650), 650);
    strip(g, w, th, u, COMPASS_MS, [[0, tg('Each day has a reading: how far the price is from its balance.')], [ENDS * 0.4, tg('A mark shows the day it entered one of the outer zones.')], [ENDS, tg('The gauge shows the day you point at. This is today.')], [ASKS, tg('Point at a future price to see what the gauge would read.')]]);
  },
  describe(w, h, x, y) {
    const { x0, x1, now, top, foot, cx, gy, gw, gh } = compassLayout(w, h);
    if (Math.abs(x - cx) < gw / 2 + 4 && y > gy - 6 && y < gy + gh + 26) return tg('The gauge shows the zone for a day, or for the price you point at.');
    if (x < x0 || x > x1 || y < top || y > foot) return null; if (x > now) return tg('A price on a future day, and the path there.');
    const z = zoneAt((foot - y) / (foot - top)); return z < 3 ? tg('Below its balance: the lower, the further.') : z > 3 ? tg('Above its balance: the higher, the further.') : tg('Near its balance.');
  },
};

// ---- Horizon of the Macro view: a hundred example prices on their way through a range ----------------------------------------------------

const HORIZON_MS = 14_000, ARRIVED = 0.72;
/** The same picture as in Horizon's own card (macro/horizon-dots.ts), of a range made up: as many of the hundred stay inside as it aims at. */
const macroHorizon: Scene = {
  duration: HORIZON_MS, rest: 0.9, height: 290,
  draw(g, w, h, u, th) {
    g.fillStyle = th.bg; g.fillRect(0, 0, w, h); g.save(); g.translate(8, STRIP); paintDots(g, w - 16, h - STRIP - 4, EXAMPLE, dayAt(u / ARRIVED, [30, 90, 182, 365]), () => AIMS, [182, 365, 547, 730], AIMS.wide, th); g.restore();
    strip(g, w, th, u, HORIZON_MS, [[0, tg('A hundred prices start from today, each on its own path.')], [0.3, tg('A filled dot is inside the outer range, a hollow one outside.')], [ARRIVED, tg('After two years: this range aims to hold 80 of the 100.')]]);
  },
  describe(w, h, x, y) {
    switch (partIn(x - 8, y - STRIP, w - 16, h - STRIP - 4, EXAMPLE)) {
      case 'count': return tg('How many of the hundred are inside on that day. The mark is what the range aims for.'); case 'narrow': return tg('The inner range aims to hold 50 of 100. The dotted line is the middle.');
      case 'wide': return tg('The outer range aims to hold 80 of 100, including the inner one.'); case 'out': return tg('Outside both ranges.'); default: return null;
    }
  },
};

/** The price scale of the Macro picture: from a little under the first day to a little over the last high. */
const lifeY = (b: Part, p: number): number => b.y + b.h - 12 - (p + 0.12) / (LIFE_TOP + 0.12) * (b.h - 26);
const MAP_MS = 24_000;
/**
 * The Macro view with a made-up coin. With no pointer on it its parts come forward one after another, the hand resting on a great high or low while
 * the gauges, the lamps and the coins of that day are shown; a pointer over the chart takes the hand's place, and everything turns to its day.
 */
const macroAnatomy: Scene = {
  duration: MAP_MS, rest: 0.44, height: 360,
  draw(g, w, h, u, th, ptr) {
    const at = macroParts(w, h), parts = Object.values(at), c = at.chart, plot = { x: c.x + 4, w: c.w - 10 }, xOfDay = (d: number): number => plot.x + d / LIFE_DAYS * plot.w, hit = ptr ? parts.find(p => ptr.x >= p.x && ptr.x <= p.x + p.w && ptr.y >= p.y && ptr.y <= p.y + p.h) ?? null : null;
    const k = Math.min(ORDER.length - 1, Math.floor(u * ORDER.length)), step = u * ORDER.length - k, now = ORDER[k]!, on = ptr ? hit?.id ?? null : now.id, before = k ? ORDER[k - 1]!.turn : null;
    // The day everything is shown for: the pointer's, the hand's on its way from one turn to the next, or the last there is.
    const from = before === null ? LIFE_DAYS * 0.3 : TURNS[before]!, hand = ptr ? (hit?.id === 'chart' ? clamp((ptr.x - plot.x) / plot.w) * LIFE_DAYS : null) : now.turn === null ? null : mix(from, TURNS[now.turn]!, smooth(step / 0.35)), day = Math.round(hand ?? LIFE_DAYS), price = LIFE[day]!;
    g.fillStyle = th.bg; g.fillRect(0, 0, w, h); for (const p of parts) { g.fillStyle = th.panel; g.fillRect(p.x, p.y, p.w, p.h); g.strokeStyle = th.line; g.lineWidth = 1; g.strokeRect(p.x + 0.5, p.y + 0.5, p.w - 1, p.h - 1); }
    { // The view knob, turned to Macro.
      const p = at.knob, cx = p.x + 13, cy = p.y + p.h / 2, a = 0.7, R = 11.5; g.lineWidth = 1; g.strokeStyle = th.muted; g.beginPath(); g.arc(cx, cy, R, -a, a); g.stroke(); g.fillStyle = '#1d2026'; g.beginPath(); g.arc(cx, cy, 8.5, 0, 7); g.fill(); g.stroke(); g.fillStyle = '#d3d6dc'; g.beginPath(); g.arc(cx, cy, 4, 0, 7); g.fill();
      g.strokeStyle = '#ffffff'; g.lineWidth = 1.8; g.beginPath(); g.moveTo(cx + Math.cos(a) * 4.5, cy + Math.sin(a) * 4.5); g.lineTo(cx + Math.cos(a) * 8, cy + Math.sin(a) * 8); g.stroke(); for (const s of [-1, 1]) { g.fillStyle = s > 0 ? th.ui : th.muted; g.beginPath(); g.arc(cx + Math.cos(a) * R, cy + s * Math.sin(a) * R, s > 0 ? 2.4 : 1.6, 0, 7); g.fill(); }
      note(g, t('Live'), p.x + 28, cy - 8, th, 'left', th.muted, fitSize(g, t('Live'), p.w - 30, 10)); note(g, t('Macro'), p.x + 28, cy + 8, th, 'left', th.text, fitSize(g, t('Macro'), p.w - 30, 10, 700), 700);
    }
    { const p = at.market, keys = p.w > 60 ? [['BTC', 1], ['ETH', 0], ['SOL', 0], ['All', 1], ['4Y', 0], ['1Y', 0]] as const : [['BTC', 1], ['All', 1]] as const, across = p.w > 60 ? 3 : 1, kw = (p.w - 6) / across, kh = (p.h - 6) / 2;
      keys.forEach(([word, lit], i) => { const kx = p.x + 3 + i % across * kw, ky = p.y + 3 + Math.floor(i / across) * kh, said = word === 'All' ? tc('All', 'the whole history') : word; g.fillStyle = lit ? th.ui : th.line; g.globalAlpha = lit ? 0.22 : 0.6; g.fillRect(kx + 1, ky + 1, kw - 2, kh - 2); g.globalAlpha = 1; note(g, said, kx + kw / 2, ky + kh / 2 + 0.5, th, 'center', lit ? th.text : th.muted, fitSize(g, said, kw - 4, 9.5, lit ? 700 : 400), lit ? 700 : 400); }); }
    { const p = at.dials, n = Math.max(2, Math.min(PLACES.length, Math.floor((p.w - 4) / 36))), dw = (p.w - 4) / n, gw = Math.min(34, dw - 6), gh = Math.round(gw * 0.64); for (let i = 0; i < n; i++) { const q = PLACES[Math.floor(i / n * PLACES.length)]!; placeGauge(g, p.x + 2 + (i + 0.5) * dw - gw / 2, p.y + (p.h - gh) / 2, gw, gh, q[day]!, q[Math.max(0, day - 3)]!, th); } }
    { const p = at.lamps, n = PLACES.length, lw = (p.w - 12) / n, amber = lampInks('amber', th).high; PLACES.forEach((q, i) => { const v = q[day]!; for (const [row, lit] of [[0, v >= HIGH], [1, v <= LOW]] as const) { g.fillStyle = lit ? amber : th.muted; g.globalAlpha = lit ? 1 : Number.isFinite(v) ? 0.32 : 0.14; g.fillRect(p.x + 6 + i * lw, p.y + (row ? p.h - 17 : 8), Math.max(2, lw - 1.5), 9); } }); g.globalAlpha = 1; }
    { const p = at.compass, gw = p.w - 8, gh = Math.round(gw * 0.52), read = clamp(0.5 + (price - LIFE.slice(Math.max(0, day - 90), day + 1).reduce((a, b) => a + b, 0) / Math.min(91, day + 1) - 0.33) * 0.75, 0.03, 0.97); zoneGauge(g, p.x + 4, p.y + (p.h - gh) / 2, gw, gh, read, th); }
    { const p = at.tools, cx = p.x + p.w / 2, shapes: ((y: number) => void)[] = [y => { g.moveTo(cx - 6, y + 5); g.lineTo(cx + 6, y - 5); }, y => { g.moveTo(cx - 6, y + 2); g.lineTo(cx + 5, y - 6); g.moveTo(cx - 5, y + 7); g.lineTo(cx + 6, y - 1); }, y => { for (const d of [-5, -1.5, 2, 5]) { g.moveTo(cx - 6, y + d); g.lineTo(cx + 6, y + d); } }, y => { for (const d of [0, 6, 12]) { g.moveTo(cx - 6, y + 6); g.lineTo(cx + 6, y - 6 + d); } }, y => { g.moveTo(cx - 6, y + 4); g.lineTo(cx - 2, y - 4); g.lineTo(cx + 2, y + 3); g.lineTo(cx + 6, y - 5); }, y => g.rect(cx - 6, y - 4, 12, 8), y => { g.arc(cx, y, 5.5, 0, Math.PI * 2); }];
      g.strokeStyle = th.muted; g.lineWidth = 1.3; shapes.forEach((shape, i) => { const y = p.y + 16 + i * Math.min(30, (p.h - 26) / shapes.length); g.beginPath(); shape(y); g.stroke(); }); }
    // The chart: the coins behind it, as they lay on the day shown, then its candles, faint after that day.
    g.save(); g.beginPath(); g.rect(c.x, c.y, c.w, c.h); g.clip(); const dw = plot.w / LIFE_DAYS, foot = c.y + c.h, tops: number[] = []; for (const p of LIFE) tops.push(Math.max(p, tops.at(-1) ?? p));
    const area = (a: number, b: number, over: (d: number) => number, under: (d: number) => number): void => { if (b <= a) return; g.beginPath(); for (let d = a; d <= b; d++) g.lineTo(xOfDay(d), over(d)); for (let d = b; d >= a; d--) g.lineTo(xOfDay(d), under(d)); g.closePath(); g.fill(); };
    for (const [a, b, dim] of [[0, day, 1], [day, LIFE_DAYS, 0.35]] as const) { const close = (d: number): number => lifeY(c, LIFE[d]!); g.fillStyle = coinInk(true, th); g.globalAlpha = 0.13 * dim; area(a, b, close, () => foot); g.fillStyle = coinInk(false, th); g.globalAlpha = 0.26 * dim; area(a, b, d => lifeY(c, tops[d]!), close); }
    for (let d = 6; d < LIFE_DAYS; d += 9) { const p = LIFE[d]!, y = lifeY(c, p); for (let q = d; q < LIFE_DAYS; q += 4) { g.fillStyle = coinInk(LIFE[q]! >= p, th); g.globalAlpha = 0.42 * left(d, q) * (q > day ? 0.35 : 1); g.fillRect(xOfDay(q), y - 1, dw * 4 + 0.5, 2.4); } }
    for (let i = 0; i < LIFE_DAYS; i += 4) { const a = LIFE[i]!, b = LIFE[i + 4]!, hi = Math.max(...LIFE.slice(i, i + 5)) + 0.02, lo = Math.min(...LIFE.slice(i, i + 5)) - 0.02, x = xOfDay(i + 2), cw = Math.max(1.5, dw * 2.7); g.globalAlpha = i > day ? 0.3 : 1; g.strokeStyle = th.text; g.lineWidth = 1; g.beginPath(); g.moveTo(x, lifeY(c, hi)); g.lineTo(x, lifeY(c, lo)); g.stroke(); g.fillStyle = b >= a ? th.bid : th.ask; const y0 = lifeY(c, Math.max(a, b)); g.fillRect(x - cw / 2, y0, cw, Math.max(1.5, lifeY(c, Math.min(a, b)) - y0)); }
    g.globalAlpha = 1; if (on === 'tools') { const a = TURNS[1]!, b = TURNS[5]!, s = ptr ? 1 : smooth(step / 0.6), slope = (LIFE[b]! - LIFE[a]!) / (b - a), end = a + (LIFE_DAYS - a) * s; g.strokeStyle = th.ui; g.lineWidth = 2; g.beginPath(); g.moveTo(xOfDay(a), lifeY(c, LIFE[a]!)); g.lineTo(xOfDay(end), lifeY(c, LIFE[a]! + slope * (end - a))); g.stroke(); }
    if (hand !== null) { const x = Math.round(xOfDay(day)) + 0.5, y = lifeY(c, price); g.strokeStyle = th.muted; g.lineWidth = 1; g.setLineDash([3, 3]); g.beginPath(); g.moveTo(x, c.y); g.lineTo(x, foot); g.stroke(); g.setLineDash([]); g.fillStyle = th.panel; g.strokeStyle = th.text; g.lineWidth = 2; g.beginPath(); g.arc(x, y, 4.5, 0, Math.PI * 2); g.fill(); g.stroke(); if (!ptr) pointer(g, x + 3, y + 3, th); }
    g.restore();
    { // Its coins at the right, by the price they last moved at.
      const p = at.coins, bins = 26, sums = new Array<number>(bins).fill(0), low = -0.12, high = LIFE_TOP; for (let d = 0; d <= day; d++) sums[Math.max(0, Math.min(bins - 1, Math.floor((LIFE[d]! - low) / (high - low) * bins)))]! += left(d, day); const most = Math.max(...sums, 1e-6);
      sums.forEach((v, i) => { const q = low + (i + 0.5) / bins * (high - low), y = lifeY(c, q), bh = (c.h - 26) / bins; g.fillStyle = coinInk(q <= price, th); g.globalAlpha = 0.9; g.fillRect(p.x + 2, y - bh / 2 + 0.5, (p.w - 6) * v / most, Math.max(1, bh - 1)); }); g.globalAlpha = 1; const y = lifeY(c, price); g.strokeStyle = th.text; g.setLineDash([3, 3]); g.lineWidth = 1; g.beginPath(); g.moveTo(p.x, y); g.lineTo(p.x + p.w, y); g.stroke(); g.setLineDash([]); }
    if (!on) return; const p = at[on], title = partTitle(on); font(g, 11, 600); const tw = g.measureText(title).width + 16, low = p.h < 60; g.strokeStyle = th.ui; g.lineWidth = 2.5; g.strokeRect(p.x + 1, p.y + 1, p.w - 2, p.h - 2); g.lineWidth = 1; badge(g, title, clamp(low ? p.x + p.w / 2 - tw / 2 : p.x + 8, 6, w - 6 - tw), low ? p.y + p.h + 5 : p.y + 8, th);
  },
  describe(w, h, x, y) { const hit = Object.values(macroParts(w, h)).find(p => x >= p.x && x <= p.x + p.w && y >= p.y && y <= p.y + p.h); return hit ? partText(hit.id) : null; },
};

/** Skiron's made-up hours (inner/skiron-figure.ts); their words stand here, where the packs' list is read from. */
const skiron: Scene = skironScene({ smooth, note, strip, fitSize }, () => ({
  map: tg('A map for the next hour: where forced trades would land, if any happen.'),
  falls: tg('The price falls. Long positions are closed by force where the bars stood out.'),
  quiet: tg('A new map. No forced trades happen this hour, and the map expires.'),
  kept: tg('Past hours keep their maps behind the candles, with what landed on top.'),
}));

export const SCENES: Readonly<Record<FigureId, Scene>> = { argus, 'argus-stripe': argusStripe, anatomy, 'macro-anatomy': macroAnatomy, colours, recording, 'zoom-price': zoomScene('price'), 'zoom-time': zoomScene('time'), pan, flow, mirror, footprint,
  'plus-history': plusHistory, 'plus-groups': plusGroups, 'plus-trades': plusTrades, 'plus-heal': plusHeal, 'macro-compass': macroCompass, 'positions-life': positionsLife, 'positions-size': positionsSize, 'level-select': levelSelect, 'positions-pane': positionsPane, 'market-orders': marketOrders, scales, 'macro-horizon': macroHorizon, skiron };

// ---- the widget ----------------------------------------------------------------------------------------------------------------------

const reduced = (): boolean => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** A figure: its canvas, a play/pause button and a scrub slider, animating only while it is on screen and playing. */
export function createFigure(id: FigureId, caption: string): { root: HTMLElement; dispose(): void } {
  const scene = SCENES[id];
  const canvas = el('canvas', { class: 'fig-canvas', role: 'img', ariaLabel: caption });
  const play = el('button', { type: 'button', class: 'fig-play', tip: t('Pause or play'), ariaLabel: t('Pause or play') });
  const scrub = el('input', { type: 'range', class: 'fig-scrub', min: '0', max: '1000', value: String(Math.round(scene.rest * 1000)), tip: t('Drag to scrub through the animation'), ariaLabel: t('Scrub the animation') });
  const hint = isCoarse() ? t('Tap the picture to see what each part is.') : t('Move the pointer over the picture.');
  const hover = el('div', { class: 'fig-hover', textContent: scene.describe ? hint : '' });
  const root = el('figure', { class: 'fig' }, canvas, el('div', { class: 'fig-bar' }, play, scrub), el('figcaption', { textContent: caption }), ...(scene.describe ? [hover] : []));
  let playing = !reduced(), visible = false, u = scene.rest, last = 0, frame = 0, ptr: { x: number; y: number } | null = null, size = { w: 0, h: 0 };
  let disposed = false;

  const fit = (): void => {
    const w = Math.max(280, Math.floor(canvas.getBoundingClientRect().width || 600)), h = scene.height, dpr = Math.min(2, window.devicePixelRatio || 1);
    if (w === size.w) return;
    size = { w, h }; canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); canvas.style.height = `${h}px`;
  };
  const paint = (): void => {
    fit(); const g = canvas.getContext('2d')!, dpr = canvas.width / size.w;
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, size.w, size.h);
    scene.draw(g, size.w, size.h, u, readTheme(), ptr);
    scrub.value = String(Math.round(u * 1000));
    play.textContent = playing ? '❚❚' : '▶';
    if (scene.describe) hover.textContent = ptr ? scene.describe(size.w, size.h, ptr.x, ptr.y) ?? hint : hint;
  };
  const tick = (now: number): void => {
    frame = 0; if (disposed || !visible) return;
    if (playing && !ptr) { if (last) u = (u + (now - last) / scene.duration) % 1; }
    last = now;
    if (now - lastPaint >= 30 || !playing) { lastPaint = now; paint(); }
    if (playing) frame = requestAnimationFrame(tick);
  };
  let lastPaint = 0;
  const start = (): void => { if (!frame && visible && !disposed) { last = 0; frame = requestAnimationFrame(tick); } };

  play.onclick = () => { playing = !playing; if (playing) start(); else paint(); };
  scrub.oninput = () => { playing = false; u = Number(scrub.value) / 1000; paint(); };
  canvas.addEventListener('pointermove', e => { const r = canvas.getBoundingClientRect(); ptr = scene.describe ? { x: e.clientX - r.left, y: e.clientY - r.top } : null; if (!playing) paint(); });
  // A finger has no hover: a tap describes that spot and keeps it (the picture holds still), and a tap on the same spot lets go.
  canvas.addEventListener('pointerdown', e => {
    if (e.pointerType !== 'touch' || !scene.describe) return;
    const r = canvas.getBoundingClientRect(), at = { x: e.clientX - r.left, y: e.clientY - r.top };
    ptr = ptr && Math.hypot(ptr.x - at.x, ptr.y - at.y) < 14 ? null : at;
    if (!ptr) { last = 0; start(); }
    paint();
  });
  canvas.addEventListener('pointerleave', e => { if (e.pointerType === 'touch') return; ptr = null; if (!playing) paint(); });
  const watcher = new IntersectionObserver(entries => { visible = entries.some(e => e.isIntersecting); if (visible) { paint(); if (playing) start(); } }, { rootMargin: '80px' });
  watcher.observe(root);
  const resize = new ResizeObserver(() => { if (visible) paint(); });
  resize.observe(canvas);
  queueMicrotask(() => { if (!disposed) paint(); });
  return { root, dispose() { disposed = true; watcher.disconnect(); resize.disconnect(); if (frame) cancelAnimationFrame(frame); } };
}
