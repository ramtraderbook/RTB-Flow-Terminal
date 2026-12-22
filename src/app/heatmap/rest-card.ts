/**
 * The heatmap's cell details (Karl, 2026-12-08: "enrich them with more information and perhaps add animations"; redesigned 2026-12-10 with
 * the advisers): the card of a cell of the map, opened from the map's menu (a right click, heatmap/cell-menu.ts) and pinned to that cell, or with
 * the setting On hover once the pointer has rested on it (`REST_MS` within `REST_PX`; a click pins it). The small box at its top says the cell's price band and time interval and what rests there, both sides where both do; the drawer under it says
 *
 * - this price over the chart: the bids above and the asks below one zero line, on one linear scale for both (the largest of either side over
 *   the window), the time after the pointer dimmed, the window's start, the pointer's moment and its end under it, and the most it held, with
 *   its side and when;
 * - the exchanges behind the cell's larger side, each as its share of what the recording holds there on a track of 0 to 100 %: four rows and
 *   the rest together (a venue under 1 % always with the rest). Never their dollars: the cell's own figure is the picture's, smoothed, and the
 *   recording's sums are not; only their shares are said;
 * - how many of the markets counted had a book reaching that band (`CellReach`, the worker's answer, read in the same pass as the shares).
 *
 * It shows whole, at once, with one short outline along the cell's price band on the map (`OUTLINE_MS`, none with reduced motion). Pinned, it
 * stays at its cell through pans and zooms until its close key, Esc or a click on the map that no tool takes lets it go; on hover it folds as
 * soon as the pointer moves on. The setting Cell details (`cellDetails`: Off, Right click, On hover) says which opens it.
 *
 * Nothing is asked for it but the worker's answer about the cell (`hub.cell`, which the small box's Source asks anyway): the price's history is
 * a row of the picture on screen, cut at a replay's moment.
 */
import { clock } from '../format.ts';
import { t, tn } from '../i18n.ts';
import { mixHex, rgb, type Chrome, type Palette } from '../theme.ts';
import { amount, inUnits } from '../units.ts';
import { venueLabel } from '../venues.ts';
import { drawVenueMark } from '../venue-marks.ts';
import { activeInfoLook, chromeOf, neuSurfaceColor, paintInfoSurface, traceRoundedRect, type InfoLook, type InfoSurfaceStyle } from '../infobox.ts';
import type { CellReach, CellShare } from '../cell-sources.ts';
import type { Kind } from '../types.ts';

/** How long the pointer rests before the card opens, how far it may stray meanwhile, and how long the outline along the band runs. */
export const REST_MS = 380, REST_PX = 4, OUTLINE_MS = 150;
/**
 * The narrowest the card is: wide enough for every language's words in it (measured 2026-12-10 in headless Chrome over the twelve languages,
 * Research_Findings.md); a card whose words or venues need more is as wide as they need, so no word is ever cut.
 */
export const CARD_MIN_W = 268;
const PAD = 8, SPARK_H = 52, TICKS_H = 13, ROW = 16, CAP = 15, GAP = 5, MOST_VENUES = 4, TRACK_MIN = 56;
/** A venue under this share of the side is always counted with the others. */
export const SHARE_FLOOR = 0.01;
const SANS = 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif';
const FONT = `11px ${SANS}`, SMALL = `10px ${SANS}`, BOLD = `600 11px ${SANS}`;

/** One row of the picture: bid and ask dollars a column, as drawn. */
export interface RowHistory { t0: number; t1: number; bid: Float64Array; ask: Float64Array }

/** The picture's row `y` between two times, in at most `n` parts of equal length, each the mean of its columns. */
export function rowHistory(g: { w: number; h: number; data: ArrayLike<number>; bounds: { t0: number; t1: number } }, y: number, from: number, to: number, n: number, k: number): RowHistory | null {
  const dt = (g.bounds.t1 - g.bounds.t0) / g.w, a = Math.max(0, Math.floor((from - g.bounds.t0) / dt)), b = Math.min(g.w, Math.ceil((to - g.bounds.t0) / dt));
  if (!(b > a) || y < 0 || y >= g.h) return null;
  const parts = Math.min(n, b - a), bid = new Float64Array(parts), ask = new Float64Array(parts), count = new Float64Array(parts);
  for (let x = a; x < b; x++) {
    const i = Math.min(parts - 1, Math.floor((x - a) * parts / (b - a))), at = (y * g.w + x) * 2;
    bid[i]! += g.data[at]! * k; ask[i]! += g.data[at + 1]! * k; count[i]!++;
  }
  for (let i = 0; i < parts; i++) { bid[i] = bid[i]! / count[i]!; ask[i] = ask[i]! / count[i]!; }
  return { t0: g.bounds.t0 + a * dt, t1: g.bounds.t0 + b * dt, bid, ask };
}

/** The most that price held over the window, on either side, when, and on which side (null where both held the same then). */
export interface Peak { t: number; usd: number; side: 'bid' | 'ask' | null }

/** When that price held the most, and how much, on which side: null where it never held anything. */
export function peakOf(r: RowHistory): Peak | null {
  let best = -1, usd = 0;
  for (let i = 0; i < r.bid.length; i++) { const v = Math.max(r.bid[i]!, r.ask[i]!); if (v > usd) { usd = v; best = i; } }
  if (best < 0) return null;
  const bid = r.bid[best]!, ask = r.ask[best]!;
  return { t: r.t0 + (best + 0.5) * (r.t1 - r.t0) / r.bid.length, usd, side: bid > ask ? 'bid' : ask > bid ? 'ask' : null };
}

/**
 * The history's two halves around one zero line, `half` pixels each: every part's bids up and asks down, on one linear scale for both sides
 * (the largest of either over the window), so neither half ever runs past its edge and a bid and an ask of the same size are as tall.
 */
export function historyBars(r: RowHistory, half: number): { up: Float64Array; down: Float64Array; scale: number } {
  let scale = 0;
  for (let i = 0; i < r.bid.length; i++) scale = Math.max(scale, r.bid[i]!, r.ask[i]!);
  const up = new Float64Array(r.bid.length), down = new Float64Array(r.ask.length);
  if (scale > 0) for (let i = 0; i < r.bid.length; i++) { up[i] = half * r.bid[i]! / scale; down[i] = half * r.ask[i]! / scale; }
  return { up, down, scale };
}

/** One row of the exchanges: a venue (`id`) or the others together (`id` null, `n` of them), as its share (0..1) of the side. */
export interface ShareRow { id: string | null; share: number; n: number }

/**
 * The exchanges behind a cell's side as shares of what the recording holds there: the largest first, at most `most` of them named, each at
 * least `SHARE_FLOOR`, and the rest together (`id` null). One venue left over that would be named is named rather than called "1 other" (the row
 * is there either way).
 */
export function venueShares(shares: readonly CellShare[], side: 'bid' | 'ask', most = MOST_VENUES): ShareRow[] {
  const list = shares.map(x => ({ id: x.id, usd: x[side] })).filter(x => x.usd > 0).sort((a, b) => b.usd - a.usd);
  const total = list.reduce((s, x) => s + x.usd, 0);
  if (!(total > 0)) return [];
  const named = list.filter((x, i) => i < most && x.usd / total >= SHARE_FLOOR), rest = list.slice(named.length);
  if (rest.length === 1 && rest[0]!.usd / total >= SHARE_FLOOR) named.push(rest.pop()!);
  const rows: ShareRow[] = named.map(x => ({ id: x.id, share: x.usd / total, n: 1 }));
  if (rest.length) rows.push({ id: null, share: rest.reduce((s, x) => s + x.usd, 0) / total, n: rest.length });
  return rows;
}

/** A share as a whole percent, "<1%" where it rounds to nothing but is not. */
export const shareText = (share: number): string => { const pct = Math.round(share * 100); return pct === 0 && share > 0 ? '<1%' : `${pct}%`; };

/** The coverage line: how many of the markets counted had a book reaching the band, a range where the cell's columns differ. */
export function reachText(r: CellReach | null): string {
  if (!r || !(r.of > 0)) return '';
  if (r.atLeast) return tn(r.of, 'Depth reached here on at least {x} of {n} market', 'Depth reached here on at least {x} of {n} markets', { x: r.lo });
  return tn(r.of, 'Depth reached here on {x} of {n} market', 'Depth reached here on {x} of {n} markets', { x: r.lo === r.hi ? String(r.lo) : `${r.lo}–${r.hi}` });
}

/** The words over the venues' shares, for the side they are of. */
export const sharesTitle = (side: 'bid' | 'ask'): string => side === 'ask' ? t('Share of recorded asks') : t('Share of recorded bids');

/**
 * The peak's caption in three pieces, the amount apart so it can be drawn in its side's colour: "Most: " + "≈380 BTC" + " of asks at 13:24", the
 * order each language's sentence puts them in.
 */
export function peakCaption(side: 'bid' | 'ask' | null, amountText: string, time: string): { before: string; amount: string; after: string } {
  const mark = '\u0001', text = side === 'ask' ? t('Most: {amount} of asks at {time}', { amount: mark, time }) : side === 'bid' ? t('Most: {amount} of bids at {time}', { amount: mark, time }) : t('Most: {amount} at {time}', { amount: mark, time });
  const at = text.indexOf(mark);
  return at < 0 ? { before: text, amount: '', after: '' } : { before: text.slice(0, at), amount: amountText, after: text.slice(at + mark.length) };
}

/** Whether a window crosses midnight on the page's clock (its labels then carry the date). */
export const spansDays = (t0: number, t1: number): boolean => clock(t0, true).slice(0, -6) !== clock(t1, true).slice(0, -6);

/**
 * Labels at the window's start, the pointer and its end (`at` x of each, `w` its width), as drawn: the pointer's always, an end's only where it
 * stays clear of it by `room` pixels.
 */
export function tickLabels(x0: number, x1: number, at: number, w: { start: number; pointer: number; end: number }, room = 6): { start: boolean; end: boolean; pointerX: number } {
  const pointerX = Math.min(x1 - w.pointer / 2, Math.max(x0 + w.pointer / 2, at)), left = pointerX - w.pointer / 2, right = pointerX + w.pointer / 2;
  return { start: x0 + w.start + room <= left, end: x1 - w.end - room >= right, pointerX };
}

export interface RestCard {
  /** The dollars price of the row, for a figure in coins. */
  price: number;
  /** The cell's larger side, whose exchanges are listed. */
  side: 'bid' | 'ask';
  /** The pointer's moment (the pin's, for a pinned card). */
  at: number;
  history: RowHistory | null;
  /** The exchanges, null until the worker has answered about the cell. */
  venues: ShareRow[] | null;
  /** Each venue's kind of market, where the market list says. */
  kinds: ReadonlyMap<string, Kind>;
  reach: CellReach | null;
}

/** The words a card shows, in the language now (what its width is measured from). */
interface Words { title: string; caption: ReturnType<typeof peakCaption> | null; ticks: { start: string; pointer: string; end: string } | null; shares: string; reach: string; names: string[] }

function wordsOf(c: RestCard): Words {
  const r = c.history, peak = r ? peakOf(r) : null, days = r ? spansDays(r.t0, r.t1) : false;
  return {
    title: t('This price over the chart'),
    caption: peak ? peakCaption(peak.side, `≈${amount(inUnits(peak.usd, c.price))}`, clock(peak.t, days)) : null,
    ticks: r ? { start: clock(r.t0, days), pointer: clock(c.at, days), end: clock(r.t1, days) } : null,
    shares: c.venues?.length ? sharesTitle(c.side) : '',
    reach: reachText(c.reach),
    names: (c.venues ?? []).map(v => v.id ? venueName(v.id) : tn(v.n, '{n} other', '{n} others')),
  };
}

/** A venue's name without its kind, which the row says apart ("Binance spot" is Binance, then Spot). */
const venueName = (id: string): string => venueLabel(id).replace(/ spot$/i, '');
const kindWord = (k: Kind | undefined): string => k === 'spot' ? t('Spot') : k === 'perp' ? t('Perp') : '';

/** The drawer's height (the box above it is the caller's). */
export function cardHeight(c: RestCard): number {
  let h = PAD / 2;
  if (c.history) h += CAP + SPARK_H + TICKS_H + CAP;
  if (c.venues?.length) h += (c.history ? GAP : 0) + CAP + c.venues.length * ROW;
  if (c.reach && c.reach.of > 0) h += (c.history || c.venues?.length ? 2 : 0) + CAP;
  return h + PAD / 2;
}

/** How wide the card must be for its words and rows, at least `CARD_MIN_W`. */
export function cardWidth(ctx: CanvasRenderingContext2D, c: RestCard): number {
  const w = wordsOf(c), m = (text: string, font = FONT): number => { ctx.font = font; return ctx.measureText(text).width; };
  ctx.save();
  let need = Math.max(m(w.title), m(w.shares), m(w.reach));
  if (w.caption) need = Math.max(need, m(w.caption.before) + m(w.caption.amount, BOLD) + m(w.caption.after));
  if (w.ticks) need = Math.max(need, m(w.ticks.start, SMALL) + m(w.ticks.pointer, SMALL) + m(w.ticks.end, SMALL) + 24);
  need = Math.max(need, nameColumn(ctx, c, w) + TRACK_MIN + 8 + m('100%', BOLD));
  ctx.restore();
  return Math.max(CARD_MIN_W, Math.ceil(need + 2 * PAD));
}

/** The width of the venue rows' names: the mark, the widest name and its kind's word. */
function nameColumn(ctx: CanvasRenderingContext2D, c: RestCard, w: Words): number {
  let most = 0;
  (c.venues ?? []).forEach((v, i) => {
    ctx.font = FONT; let need = 16 + ctx.measureText(w.names[i]!).width;
    const kind = v.id ? kindWord(c.kinds.get(v.id)) : '';
    if (kind) { ctx.font = SMALL; need += 5 + ctx.measureText(kind).width; }
    most = Math.max(most, need);
  });
  return most ? most + 10 : 0;
}

function rgbaHex(hex: string, alpha: number): string {
  if (hex.length !== 7 || hex[0] !== '#') return hex;
  const [r, g, b] = rgb(hex);
  return `rgba(${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)}, ${alpha})`;
}

function vLinear(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  stops: readonly (readonly [number, string])[],
  fallback: string,
): string | CanvasGradient {
  const g = typeof ctx.createLinearGradient === 'function' ? ctx.createLinearGradient(x0, y0, x1, y1) : null;
  if (!g || typeof g.addColorStop !== 'function') return fallback;
  for (const [offset, color] of stops) g.addColorStop(offset, color);
  return g;
}

/** Paint the sparkline recessed/tonal/glass well behind the history bars to match the active design philosophy. */
function paintSparkWell(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  p: Palette,
  chrome: Chrome,
  look: InfoLook,
  surface: InfoSurfaceStyle,
): void {
  const { design, philosophy, frame } = look;
  if (design === 'baseline') return;
  ctx.save();
  if (design === 'retro95' || frame === 'bevel') {
    const outerTL = p.dark ? mixHex(chrome.face, '#000000', 0.52) : chrome.lo;
    const outerBR = p.dark ? mixHex(chrome.face, p.text, 0.34) : '#ffffff';
    ctx.fillStyle = p.dark ? chrome.well : mixHex(chrome.well, surface.bg, 0.35);
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = outerTL;
    ctx.fillRect(x, y, w - 1, 1); ctx.fillRect(x, y + 1, 1, h - 2);
    ctx.fillStyle = outerBR;
    ctx.fillRect(x + w - 1, y, 1, h); ctx.fillRect(x, y + h - 1, w, 1);
  } else if (design === 'mixer') {
    // Analog Mixer: recessed matte-enamel VU meter well with graduated scale ticks along the floor
    traceRoundedRect(ctx, x, y, w, h, 2);
    ctx.fillStyle = mixHex(chrome.well, p.panel, p.dark ? 0.16 : 0.34);
    ctx.fill();
    ctx.fillStyle = rgbaHex(chrome.lo, p.dark ? 0.58 : 0.34);
    ctx.fillRect(x + 1, y + 1, Math.max(0, w - 2), 1);
    traceRoundedRect(ctx, x + 0.5, y + 0.5, w - 1, h - 1, 2);
    ctx.strokeStyle = rgbaHex(chrome.edge, p.dark ? 0.55 : 0.48);
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = rgbaHex(chrome.edge, p.dark ? 0.45 : 0.36);
    for (let tx = x + 6; tx < x + w - 2; tx += 6) ctx.fillRect(tx, y + h - 3, 1, 2);
  } else if (design === 'machined' || design === 'neows' || philosophy === 'skeuomorphism') {
    const r = design === 'neows' ? 1 : 2;
    traceRoundedRect(ctx, x, y, w, h, r);
    ctx.fillStyle = mixHex(chrome.well, p.panel, p.dark ? 0.30 : 0.42);
    ctx.fill();
    ctx.fillStyle = rgbaHex(chrome.lo, p.dark ? 0.55 : 0.32);
    ctx.fillRect(x + 1, y + 1, Math.max(0, w - 2), 1);
    if (design === 'machined') {
      ctx.fillStyle = rgbaHex(chrome.hi, p.dark ? 0.14 : 0.55);
      ctx.fillRect(x + 1, y + h - 1, Math.max(0, w - 2), 1);
    }
    traceRoundedRect(ctx, x + 0.5, y + 0.5, w - 1, h - 1, r);
    ctx.strokeStyle = rgbaHex(chrome.edge, p.dark ? 0.48 : 0.42);
    ctx.lineWidth = 1;
    ctx.stroke();
  } else if (design === 'precision' || design === 'avionics' || design === 'vellum' || philosophy === 'flat') {
    const r = design === 'precision' ? 2 : design === 'avionics' ? 1 : 0;
    traceRoundedRect(ctx, x, y, w, h, r);
    ctx.fillStyle = design === 'vellum' ? mixHex(chrome.well, p.panel, 0.5) : mixHex(chrome.well, p.panel, 0.45);
    ctx.fill();
    traceRoundedRect(ctx, x + 0.5, y + 0.5, w - 1, h - 1, r);
    ctx.strokeStyle = design === 'precision' ? p.line : rgbaHex(chrome.edge, 0.55);
    ctx.lineWidth = 1;
    ctx.stroke();
    if (design === 'vellum' || design === 'avionics') {
      // Crisp engineering ruler/MFD quartile ticks along the well floor
      ctx.strokeStyle = rgbaHex(design === 'avionics' ? p.ui : chrome.edge, 0.55);
      ctx.beginPath();
      for (const frac of [0.25, 0.5, 0.75]) {
        const tx = Math.round(x + w * frac) + 0.5;
        ctx.moveTo(tx, y + h - 4); ctx.lineTo(tx, y + h - 1);
      }
      ctx.stroke();
    }
  } else if (design === 'material' || design === 'matcard' || philosophy === 'material') {
    const r = design === 'matcard' ? 3 : 5;
    traceRoundedRect(ctx, x, y, w, h, r);
    ctx.fillStyle = mixHex(p.panel, p.dark ? p.text : p.ui, p.dark ? 0.04 : 0.05);
    ctx.fill();
    traceRoundedRect(ctx, x + 0.5, y + 0.5, w - 1, h - 1, r);
    ctx.strokeStyle = rgbaHex(chrome.edge, 0.24);
    ctx.lineWidth = 1;
    ctx.stroke();
  } else if (design === 'neumorph' || design === 'neupress' || philosophy === 'neumorphism') {
    const r = design === 'neupress' ? 3 : 6;
    traceRoundedRect(ctx, x, y, w, h, r);
    ctx.fillStyle = mixHex(chrome.well, surface.bg, 0.54);
    ctx.fill();
    // Carved concave inner shadow top/left & inner catchlight bottom/right
    ctx.save();
    traceRoundedRect(ctx, x + 0.5, y + 0.5, w - 1, h - 1, r);
    ctx.clip();
    ctx.strokeStyle = p.dark ? 'rgba(0,0,0,0.55)' : rgbaHex(p.text, 0.16);
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(x, y + h); ctx.lineTo(x, y); ctx.lineTo(x + w, y); ctx.stroke();
    ctx.strokeStyle = p.dark ? rgbaHex(chrome.hi, 0.22) : 'rgba(255,255,255,0.75)';
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(x + w, y); ctx.lineTo(x + w, y + h); ctx.lineTo(x, y + h); ctx.stroke();
    ctx.restore();
    traceRoundedRect(ctx, x + 0.5, y + 0.5, w - 1, h - 1, r);
    ctx.strokeStyle = rgbaHex(chrome.edge, 0.28);
    ctx.lineWidth = 1;
    ctx.stroke();
  } else {
    // Glassmorphism (frosted / acrylic)
    const r = design === 'acrylic' ? 3 : 6;
    traceRoundedRect(ctx, x, y, w, h, r);
    ctx.fillStyle = rgbaHex(chrome.well, p.dark ? 0.48 : 0.42);
    ctx.fill();
    traceRoundedRect(ctx, x + 0.5, y + 0.5, w - 1, h - 1, r);
    ctx.strokeStyle = p.dark ? 'rgba(255,255,255,0.16)' : rgbaHex(chrome.edge, 0.42);
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = p.dark ? 'rgba(255,255,255,0.12)' : 'rgba(255,255,255,0.55)';
    ctx.fillRect(x + r, y + 1, Math.max(0, w - r * 2), 1);
  }
  ctx.restore();
}

/** Paint a venue share track & filled progress bar in the active design philosophy. */
function paintShareBar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  share: number,
  named: boolean,
  ink: string,
  p: Palette,
  chrome: Chrome,
  look: InfoLook,
  surface: InfoSurfaceStyle,
): void {
  const { design, philosophy, frame } = look;
  const fillW = Math.max(1, w * Math.min(1, Math.max(0, share)));
  const fillAlpha = named ? 0.88 : 0.48;

  if (design === 'baseline') {
    ctx.fillStyle = p.line; ctx.globalAlpha = 0.5; ctx.fillRect(x, y, w, h);
    ctx.fillStyle = ink; ctx.globalAlpha = named ? 0.85 : 0.45; ctx.fillRect(x, y, fillW, h);
    ctx.globalAlpha = 1;
    return;
  }

  ctx.save();
  // ---- Bevel (Retro '95 segmented phosphor blocks) ----
  if (design === 'retro95' || frame === 'bevel') {
    const outerTL = p.dark ? mixHex(chrome.face, '#000000', 0.52) : chrome.lo;
    const outerBR = p.dark ? mixHex(chrome.face, p.text, 0.34) : '#ffffff';
    ctx.fillStyle = chrome.well;
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = outerTL;
    ctx.fillRect(x, y, w - 1, 1); ctx.fillRect(x, y + 1, 1, h - 2);
    ctx.fillStyle = outerBR;
    ctx.fillRect(x + w - 1, y, 1, h); ctx.fillRect(x, y + h - 1, w, 1);
    const innerX = x + 1, innerY = y + 1, innerW = Math.max(0, w - 2), innerH = Math.max(1, h - 2);
    const activeW = Math.min(innerW, Math.max(2, Math.round(innerW * Math.min(1, share))));
    const step = 5, segW = step - 1;
    ctx.globalAlpha = fillAlpha;
    for (let sx = 0; sx < activeW; sx += step) {
      const bw = Math.min(segW, activeW - sx);
      if (bw <= 0) break;
      ctx.fillStyle = ink;
      ctx.fillRect(innerX + sx, innerY, bw, innerH);
      if (design === 'retro95' && p.dark && innerH >= 3) {
        ctx.fillStyle = mixHex(ink, '#ffffff', 0.42);
        ctx.fillRect(innerX + sx, innerY, bw, 1);
      }
    }
    ctx.restore();
    return;
  }

  // ---- Analog Mixer: recessed VU meter track with graduated ticks + peak-cap edge ----
  if (design === 'mixer') {
    traceRoundedRect(ctx, x, y, w, h, 2);
    ctx.fillStyle = mixHex(chrome.well, p.panel, p.dark ? 0.16 : 0.34);
    ctx.fill();
    traceRoundedRect(ctx, x + 0.5, y + 0.5, w - 1, h - 1, 2);
    ctx.strokeStyle = rgbaHex(chrome.edge, p.dark ? 0.55 : 0.48);
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = ink;
    ctx.globalAlpha = fillAlpha;
    const innerH = Math.max(1, h - 2);
    ctx.fillRect(x + 1, y + 1, Math.max(1, fillW - 2), innerH);
    ctx.globalAlpha = 1;
    if (fillW >= 3) {
      ctx.fillStyle = mixHex(ink, p.text, p.dark ? 0.45 : 0.35);
      ctx.fillRect(x + Math.min(w - 2, Math.max(1, Math.round(fillW) - 1)), y + 1, 1.5, innerH);
    }
    ctx.fillStyle = rgbaHex(chrome.edge, p.dark ? 0.42 : 0.35);
    for (let tx = x + 6; tx < x + w - 2; tx += 6) ctx.fillRect(tx, y + 1, 1, Math.min(2, innerH));
    ctx.restore();
    return;
  }

  // ---- Machined Cockpit ----
  if (design === 'machined') {
    const r = 2;
    traceRoundedRect(ctx, x, y, w, h, r);
    ctx.fillStyle = chrome.well;
    ctx.fill();
    ctx.save();
    traceRoundedRect(ctx, x + 0.5, y + 0.5, w - 1, h - 1, r);
    ctx.clip();
    ctx.fillStyle = rgbaHex(chrome.lo, 0.65);
    ctx.fillRect(x + 1, y + 1, w - 2, 1);
    ctx.globalAlpha = fillAlpha;
    ctx.fillStyle = vLinear(
      ctx,
      x,
      y,
      x,
      y + h,
      [[0, mixHex(ink, '#ffffff', 0.28)], [0.45, ink], [1, mixHex(ink, '#000000', 0.20)]],
      ink,
    );
    ctx.fillRect(x + 1, y + 1, Math.max(1, fillW - 1), Math.max(1, h - 2));
    ctx.restore();
    traceRoundedRect(ctx, x + 0.5, y + 0.5, w - 1, h - 1, r);
    ctx.strokeStyle = rgbaHex(chrome.edge, 0.55);
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();
    return;
  }

  // ---- Neo-Workstation ----
  if (design === 'neows' || philosophy === 'skeuomorphism') {
    ctx.fillStyle = chrome.well;
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = rgbaHex(chrome.edge, 0.6);
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
    ctx.globalAlpha = fillAlpha;
    ctx.fillStyle = ink;
    ctx.fillRect(x + 1, y + 1, Math.max(1, fillW - 2), Math.max(1, h - 2));
    ctx.globalAlpha = 0.85;
    ctx.fillStyle = chrome.caution;
    ctx.fillRect(Math.round(x + w * 0.5), y, 1, h);
    ctx.restore();
    return;
  }

  // ---- Flat Design: Precision, Avionics MFD, Vellum Drafting ----
  if (design === 'precision' || design === 'avionics' || design === 'vellum' || philosophy === 'flat') {
    const r = design === 'precision' ? 2 : design === 'avionics' ? 1 : 0;
    traceRoundedRect(ctx, x, y, w, h, r);
    ctx.fillStyle = design === 'vellum' ? p.panel : mixHex(chrome.well, p.panel, 0.4);
    ctx.fill();
    ctx.save();
    traceRoundedRect(ctx, x + 0.5, y + 0.5, w - 1, h - 1, r);
    ctx.clip();
    if (design === 'vellum') {
      // Subtle 45deg drafting hatch across unfilled zone
      ctx.strokeStyle = rgbaHex(chrome.edge, 0.25);
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let hx = x - h; hx < x + w; hx += 5) {
        ctx.moveTo(hx, y + h); ctx.lineTo(hx + h, y);
      }
      ctx.stroke();
    }
    ctx.globalAlpha = fillAlpha;
    ctx.fillStyle = ink;
    ctx.fillRect(x, y, fillW, h);
    if (design === 'avionics') {
      ctx.globalAlpha = 0.55;
      ctx.fillStyle = chrome.edge;
      for (const frac of [0.25, 0.5, 0.75]) ctx.fillRect(Math.round(x + w * frac), y, 1, 2);
    }
    ctx.restore();
    traceRoundedRect(ctx, x + 0.5, y + 0.5, w - 1, h - 1, r);
    ctx.strokeStyle = design === 'precision' ? p.line : rgbaHex(chrome.edge, 0.65);
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();
    return;
  }

  // ---- Material Design: Material Paper (full pill) & Material Surface (3px) ----
  if (design === 'material' || design === 'matcard' || philosophy === 'material') {
    const r = design === 'matcard' ? 3 : h / 2;
    traceRoundedRect(ctx, x, y, w, h, r);
    ctx.fillStyle = mixHex(p.panel, p.text, p.dark ? 0.14 : 0.10);
    ctx.fill();
    ctx.save();
    traceRoundedRect(ctx, x, y, w, h, r);
    ctx.clip();
    traceRoundedRect(ctx, x, y, Math.max(h * 0.5, fillW), h, r);
    ctx.globalAlpha = fillAlpha;
    ctx.fillStyle = ink;
    ctx.fill();
    ctx.restore();
    ctx.restore();
    return;
  }

  // ---- Neumorphism: Soft Extruded (pill concave trough) & Tactile Ceramic (2px) ----
  if (design === 'neumorph' || design === 'neupress' || philosophy === 'neumorphism') {
    const r = design === 'neupress' ? 2 : h / 2;
    traceRoundedRect(ctx, x, y, w, h, r);
    ctx.fillStyle = mixHex(chrome.well, surface.bg, 0.52);
    ctx.fill();
    ctx.save();
    traceRoundedRect(ctx, x, y, w, h, r);
    ctx.clip();
    // Concave shadow along top edge + catchlight along bottom edge
    ctx.fillStyle = p.dark ? 'rgba(0,0,0,0.55)' : rgbaHex(p.text, 0.18);
    ctx.fillRect(x, y, w, 1.5);
    ctx.fillStyle = p.dark ? rgbaHex(chrome.hi, 0.22) : 'rgba(255,255,255,0.72)';
    ctx.fillRect(x, y + h - 1, w, 1);
    const barR = Math.max(1, r - 1);
    traceRoundedRect(ctx, x + 1, y + 1, Math.max(2, fillW - 2), Math.max(2, h - 2), barR);
    ctx.globalAlpha = fillAlpha;
    ctx.fillStyle = ink;
    ctx.fill();
    ctx.restore();
    traceRoundedRect(ctx, x + 0.5, y + 0.5, w - 1, h - 1, r);
    ctx.strokeStyle = rgbaHex(chrome.edge, 0.30);
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();
    return;
  }

  // ---- Glassmorphism: Frosted Glass & Smoked Acrylic ----
  const r = design === 'acrylic' ? 2 : h / 2;
  traceRoundedRect(ctx, x, y, w, h, r);
  ctx.fillStyle = rgbaHex(chrome.well, p.dark ? 0.55 : 0.45);
  ctx.fill();
  ctx.save();
  traceRoundedRect(ctx, x + 0.5, y + 0.5, w - 1, h - 1, r);
  ctx.clip();
  traceRoundedRect(ctx, x, y, Math.max(2, fillW), h, r);
  ctx.globalAlpha = fillAlpha;
  ctx.fillStyle = vLinear(ctx, x, y, x, y + h, [[0, mixHex(ink, '#ffffff', 0.26)], [0.55, ink]], ink);
  ctx.fill();
  ctx.globalAlpha = p.dark ? 0.30 : 0.55;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(x + 1, y + 1, Math.max(0, fillW - 2), 1);
  ctx.restore();
  traceRoundedRect(ctx, x + 0.5, y + 0.5, w - 1, h - 1, r);
  ctx.strokeStyle = p.dark ? 'rgba(255,255,255,0.20)' : rgbaHex(chrome.edge, 0.48);
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();
}

/** The drawer at `box`: the history, the exchanges, the coverage line. */
export function paintRestCard(ctx: CanvasRenderingContext2D, c: RestCard, box: { x: number; y: number; w: number; h: number }, p: Palette): void {
  const chrome = chromeOf(p), w = wordsOf(c), look = activeInfoLook();
  ctx.save();
  const surface = paintInfoSurface(ctx, box.x, box.y, box.w, box.h, p, undefined, true);
  const mutedInk = surface.mutedColor ?? p.muted;
  const x0 = box.x + PAD, x1 = box.x + box.w - PAD, wide = x1 - x0;
  let y = box.y + PAD / 2;
  ctx.textBaseline = 'middle';
  if (c.history) {
    const r = c.history, n = r.bid.length, half = look.design === 'baseline' ? (SPARK_H - 3) / 2 : (SPARK_H - 5) / 2, bars = historyBars(r, half), span = r.t1 - r.t0;
    ctx.font = FONT; ctx.textAlign = 'left'; ctx.fillStyle = mutedInk; ctx.fillText(w.title, x0, y + CAP / 2);
    y += CAP;
    paintSparkWell(ctx, x0, y, wide, SPARK_H, p, chrome, look, surface);
    const padX = look.design === 'baseline' ? 0 : 2, sx0 = x0 + padX, sx1 = x1 - padX, swide = Math.max(1, sx1 - sx0);
    const zero = Math.round(y + SPARK_H / 2) + 0.5, xOf = (at: number): number => sx0 + swide * Math.min(1, Math.max(0, (at - r.t0) / span)), at = xOf(c.at);
    for (let i = 0; i < n; i++) {
      const a = sx0 + swide * i / n, bw = Math.max(0.75, swide / n + 0.3), after = r.t0 + i * span / n >= c.at;
      ctx.globalAlpha = after ? 0.45 : 0.85;
      const up = bars.up[i]!, down = bars.down[i]!;
      if (up > 0) { ctx.fillStyle = p.bid; ctx.fillRect(a, zero - 0.5 - up, bw, up); }
      if (down > 0) { ctx.fillStyle = p.ask; ctx.fillRect(a, zero + 0.5, bw, down); }
    }
    ctx.globalAlpha = surface.ruleAlpha;
    ctx.strokeStyle = surface.ruleColor; ctx.lineWidth = 1;
    if (typeof ctx.setLineDash === 'function') ctx.setLineDash(surface.ruleDash ? [...surface.ruleDash] : []);
    ctx.beginPath(); ctx.moveTo(sx0, zero); ctx.lineTo(sx1, zero); ctx.stroke();
    if (surface.ruleDash && typeof ctx.setLineDash === 'function') ctx.setLineDash([]);
    const px = Math.round(at) + 0.5, py0 = look.design === 'baseline' ? y : y + 1, py1 = look.design === 'baseline' ? y + SPARK_H : y + SPARK_H - 1;
    ctx.strokeStyle = look.design === 'neows' ? chrome.caution : p.text; ctx.globalAlpha = 0.9;
    ctx.beginPath(); ctx.moveTo(px, py0); ctx.lineTo(px, py1); ctx.stroke(); ctx.globalAlpha = 1;
    y += SPARK_H;
    if (w.ticks) {
      ctx.font = SMALL; const tw = { start: ctx.measureText(w.ticks.start).width, pointer: ctx.measureText(w.ticks.pointer).width, end: ctx.measureText(w.ticks.end).width };
      const place = tickLabels(x0, x1, at, tw), mid = y + TICKS_H / 2;
      ctx.fillStyle = mutedInk;
      if (place.start) { ctx.textAlign = 'left'; ctx.fillText(w.ticks.start, x0, mid); }
      if (place.end) { ctx.textAlign = 'right'; ctx.fillText(w.ticks.end, x1, mid); }
      ctx.fillStyle = p.text; ctx.textAlign = 'center'; ctx.fillText(w.ticks.pointer, place.pointerX, mid);
    }
    y += TICKS_H;
    if (w.caption) {
      const peak = peakOf(r), mid = y + CAP / 2;
      let cx = x0;
      ctx.textAlign = 'left'; ctx.font = FONT; ctx.fillStyle = mutedInk; ctx.fillText(w.caption.before, cx, mid); cx += ctx.measureText(w.caption.before).width;
      ctx.font = BOLD; ctx.fillStyle = peak?.side === 'ask' ? p.ask : peak?.side === 'bid' ? p.bid : p.text; ctx.fillText(w.caption.amount, cx, mid); cx += ctx.measureText(w.caption.amount).width;
      ctx.font = FONT; ctx.fillStyle = mutedInk; ctx.fillText(w.caption.after, cx, mid);
    }
    y += CAP;
  }
  if (c.venues?.length) {
    if (c.history) {
      y += GAP;
      const ry = Math.round(y - GAP / 2) + 0.5;
      ctx.globalAlpha = surface.ruleAlpha; ctx.strokeStyle = surface.ruleColor; ctx.lineWidth = 1;
      if (surface.ruleDash && typeof ctx.setLineDash === 'function') ctx.setLineDash([...surface.ruleDash]);
      ctx.beginPath(); ctx.moveTo(x0, ry); ctx.lineTo(x1, ry); ctx.stroke();
      if (surface.ruleDash && typeof ctx.setLineDash === 'function') ctx.setLineDash([]);
      if (surface.etchedRule) {
        ctx.globalAlpha = 1; ctx.strokeStyle = surface.etchedRule;
        ctx.beginPath(); ctx.moveTo(x0, ry + 1); ctx.lineTo(x1, ry + 1); ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
    ctx.font = FONT; ctx.textAlign = 'left'; ctx.fillStyle = mutedInk; ctx.fillText(w.shares, x0, y + CAP / 2);
    y += CAP;
    const ink = c.side === 'ask' ? p.ask : p.bid, nameW = nameColumn(ctx, c, w);
    ctx.font = BOLD; const pctW = ctx.measureText('100%').width + 8, barX = x0 + nameW, barW = Math.max(TRACK_MIN, wide - nameW - pctW);
    c.venues.forEach((v, i) => {
      const mid = y + ROW / 2;
      ctx.font = FONT; ctx.textAlign = 'left'; ctx.fillStyle = v.id ? p.text : mutedInk;
      if (v.id) drawVenueMark(ctx, v.id, x0 + 6, mid, 12);
      const name = w.names[i]!, nameX = v.id ? x0 + 16 : x0;
      ctx.fillText(name, nameX, mid);
      const kind = v.id ? kindWord(c.kinds.get(v.id)) : '';
      if (kind) { const kx = nameX + ctx.measureText(name).width + 5; ctx.font = SMALL; ctx.fillStyle = mutedInk; ctx.fillText(kind, kx, mid); }
      // The track is the whole side (100 %), so a share reads against it, not against the largest venue.
      paintShareBar(ctx, barX, mid - 3.5, barW, 7, v.share, v.id !== null, ink, p, chrome, look, surface);
      ctx.textAlign = 'right'; ctx.fillStyle = p.text; ctx.font = BOLD; ctx.fillText(shareText(v.share), x1, mid);
      y += ROW;
    });
  }
  if (w.reach) {
    if (c.history || c.venues?.length) y += 2;
    ctx.font = FONT; ctx.textAlign = 'left'; ctx.fillStyle = mutedInk; ctx.fillText(w.reach, x0, y + CAP / 2);
  }
  ctx.restore();
}

/** The pinned card's close key: a small tab standing on the card's top right corner, out of the way of its figures. */
export const CLOSE_TAB = 16;
export function paintCloseTab(ctx: CanvasRenderingContext2D, x: number, y: number, p: Palette): void {
  const chrome = chromeOf(p), s = CLOSE_TAB, { design, philosophy, frame } = activeInfoLook();
  ctx.save();
  if (design === 'baseline') {
    ctx.fillStyle = chrome.shadow; ctx.fillRect(x + 2, y + 2, s, s - 2);
    ctx.fillStyle = p.panel; ctx.fillRect(x, y, s, s);
    ctx.strokeStyle = chrome.edge; ctx.lineWidth = 1; ctx.strokeRect(x + 0.5, y + 0.5, s - 1, s);
  } else if (design === 'retro95' || frame === 'bevel') {
    const outerTL = p.dark ? mixHex(chrome.face, p.text, 0.34) : '#ffffff';
    const innerTL = p.dark ? mixHex(chrome.face, p.text, 0.18) : mixHex(chrome.face, '#ffffff', 0.45);
    const outerBR = p.dark ? '#060709' : chrome.edge;
    const innerBR = p.dark ? mixHex(chrome.face, '#000000', 0.52) : chrome.lo;
    if (design === 'retro95') { ctx.fillStyle = 'rgba(0,0,0,0.42)'; ctx.fillRect(x + 2, y + 2, s, s - 2); }
    ctx.fillStyle = chrome.face; ctx.fillRect(x, y, s, s);
    ctx.fillStyle = outerTL; ctx.fillRect(x, y, s - 1, 1); ctx.fillRect(x, y + 1, 1, s - 2);
    ctx.fillStyle = outerBR; ctx.fillRect(x + s - 1, y, 1, s); ctx.fillRect(x, y + s - 1, s, 1);
    ctx.fillStyle = innerTL; ctx.fillRect(x + 1, y + 1, s - 3, 1); ctx.fillRect(x + 1, y + 2, 1, s - 4);
    ctx.fillStyle = innerBR; ctx.fillRect(x + s - 2, y + 1, 1, s - 2); ctx.fillRect(x + 1, y + s - 2, s - 2, 1);
  } else if (design === 'mixer') {
    // Analog Mixer: enamel rocker-cap tab with gasket outline and top shoulder highlight
    traceRoundedRect(ctx, x, y, s, s, 2);
    ctx.fillStyle = vLinear(ctx, x, y, x, y + s, [[0, mixHex(chrome.face, chrome.hi, p.dark ? 0.16 : 0.38)], [1, mixHex(chrome.face, chrome.lo, p.dark ? 0.24 : 0.16)]], chrome.face);
    ctx.fill();
    ctx.fillStyle = rgbaHex(chrome.hi, p.dark ? 0.28 : 0.65);
    ctx.fillRect(x + 2, y + 1, s - 4, 1);
    ctx.fillStyle = rgbaHex(chrome.lo, p.dark ? 0.58 : 0.42);
    ctx.fillRect(x + 2, y + s - 2, s - 4, 1);
    traceRoundedRect(ctx, x + 0.5, y + 0.5, s - 1, s - 1, 2);
    ctx.strokeStyle = chrome.edge;
    ctx.lineWidth = 1;
    ctx.stroke();
  } else if (design === 'machined' || design === 'neows' || philosophy === 'skeuomorphism') {
    const r = design === 'machined' ? 3 : 2;
    ctx.shadowColor = p.dark ? 'rgba(0,0,0,0.50)' : 'rgba(0,0,0,0.18)';
    ctx.shadowBlur = 6; ctx.shadowOffsetY = 2;
    traceRoundedRect(ctx, x, y, s, s, r);
    ctx.fillStyle = design === 'neows'
      ? mixHex(chrome.well, p.panel, 0.78)
      : vLinear(ctx, x, y, x, y + s, [[0, mixHex(chrome.face, chrome.hi, p.dark ? 0.14 : 0.45)], [1, p.panel]], chrome.face);
    ctx.fill();
    ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
    ctx.save();
    traceRoundedRect(ctx, x + 0.5, y + 0.5, s - 1, s - 1, r);
    ctx.clip();
    ctx.fillStyle = design === 'neows' ? chrome.caution : rgbaHex(chrome.hi, p.dark ? 0.35 : 0.78);
    ctx.fillRect(x + 1, y + 1, s - 2, design === 'neows' ? 2 : 1);
    if (design === 'machined') {
      ctx.fillStyle = rgbaHex(chrome.lo, p.dark ? 0.55 : 0.42);
      ctx.fillRect(x + 1, y + s - 2, s - 2, 1);
    }
    ctx.restore();
    traceRoundedRect(ctx, x + 0.5, y + 0.5, s - 1, s - 1, r);
    ctx.strokeStyle = chrome.edge; ctx.lineWidth = 1; ctx.stroke();
  } else if (design === 'precision' || design === 'avionics' || design === 'vellum' || philosophy === 'flat') {
    const r = design === 'precision' ? 2 : design === 'avionics' ? 1 : 0;
    if (design === 'vellum') { ctx.fillStyle = rgbaHex(p.text, 0.14); ctx.fillRect(x + 2, y + 2, s, s - 2); }
    traceRoundedRect(ctx, x, y, s, s, r);
    ctx.fillStyle = p.panel; ctx.fill();
    traceRoundedRect(ctx, x + 0.5, y + 0.5, s - 1, s - 1, r);
    ctx.strokeStyle = chrome.edge; ctx.lineWidth = 1; ctx.stroke();
    if (design === 'avionics') { ctx.fillStyle = p.ui; ctx.fillRect(x + 0.5, y + 0.5, s - 1, 2); }
  } else if (design === 'material' || design === 'matcard' || philosophy === 'material') {
    const isCard = design === 'matcard', r = isCard ? 4 : 6;
    ctx.shadowColor = p.dark ? 'rgba(0,0,0,0.45)' : 'rgba(0,0,0,0.18)';
    ctx.shadowBlur = 6; ctx.shadowOffsetY = 2;
    traceRoundedRect(ctx, x, y, s, s, r);
    ctx.fillStyle = p.panel; ctx.fill();
    ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
    if (isCard) {
      ctx.save();
      traceRoundedRect(ctx, x, y, s, s, r);
      ctx.clip();
      ctx.fillStyle = p.ui;
      ctx.fillRect(x, y, s, 2);
      ctx.restore();
    }
    traceRoundedRect(ctx, x + 0.5, y + 0.5, s - 1, s - 1, r);
    ctx.strokeStyle = mixHex(p.line, chrome.edge, 0.4); ctx.lineWidth = 1; ctx.stroke();
  } else if (design === 'neumorph' || design === 'neupress' || philosophy === 'neumorphism') {
    const ceramic = design === 'neupress', r = ceramic ? 3 : 6, bg = neuSurfaceColor(p, chrome), halo = 10;
    const hiShadow = p.dark ? rgbaHex(mixHex(chrome.hi, p.text, 0.16), 0.36) : 'rgba(255,255,255,0.78)';
    const loShadow = p.dark ? 'rgba(0,0,0,0.65)' : rgbaHex(p.text, 0.22);
    ctx.save();
    ctx.beginPath(); ctx.moveTo(x - halo, y - halo); ctx.lineTo(x + s + halo, y - halo); ctx.lineTo(x - halo, y + s + halo); ctx.closePath(); ctx.clip();
    ctx.shadowColor = hiShadow; ctx.shadowBlur = ceramic ? 3 : 4; ctx.shadowOffsetX = -1.5; ctx.shadowOffsetY = -1.5;
    traceRoundedRect(ctx, x, y, s, s, r); ctx.fillStyle = bg; ctx.fill();
    ctx.restore();
    ctx.save();
    ctx.beginPath(); ctx.moveTo(x + s + halo, y - halo); ctx.lineTo(x + s + halo, y + s + halo); ctx.lineTo(x - halo, y + s + halo); ctx.closePath(); ctx.clip();
    ctx.shadowColor = loShadow; ctx.shadowBlur = ceramic ? 4 : 5; ctx.shadowOffsetX = 2; ctx.shadowOffsetY = 2;
    traceRoundedRect(ctx, x, y, s, s, r); ctx.fillStyle = bg; ctx.fill();
    ctx.restore();
    ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetX = 0; ctx.shadowOffsetY = 0;
    traceRoundedRect(ctx, x, y, s, s, r); ctx.fillStyle = bg; ctx.fill();
    if (ceramic) {
      ctx.save();
      traceRoundedRect(ctx, x + 1, y + 1, s - 2, s - 2, Math.max(1, r - 1));
      ctx.clip();
      ctx.fillStyle = p.dark ? rgbaHex(chrome.hi, 0.26) : 'rgba(255,255,255,0.72)';
      ctx.fillRect(x + 1, y + 1, s - 2, 1); ctx.fillRect(x + 1, y + 1, 1, s - 2);
      ctx.restore();
    }
    traceRoundedRect(ctx, x + 0.5, y + 0.5, s - 1, s - 1, r);
    ctx.strokeStyle = rgbaHex(chrome.edge, 0.42); ctx.lineWidth = 1; ctx.stroke();
  } else {
    const acrylic = design === 'acrylic', r = acrylic ? 3 : 6;
    const rim = p.dark ? (acrylic ? 'rgba(255,255,255,0.18)' : 'rgba(255,255,255,0.24)') : (acrylic ? 'rgba(255,255,255,0.56)' : 'rgba(255,255,255,0.68)');
    ctx.shadowColor = p.dark ? 'rgba(0,0,0,0.52)' : 'rgba(15,23,42,0.20)';
    ctx.shadowBlur = 8; ctx.shadowOffsetY = 2;
    traceRoundedRect(ctx, x, y, s, s, r);
    ctx.fillStyle = rgbaHex(p.panel, p.dark ? (acrylic ? 0.90 : 0.86) : (acrylic ? 0.92 : 0.89)); ctx.fill();
    ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
    ctx.save();
    traceRoundedRect(ctx, x + 0.5, y + 0.5, s - 1, s - 1, r);
    ctx.clip();
    ctx.fillStyle = rim;
    ctx.fillRect(x + 1, y + 1, s - 2, 1);
    if (acrylic) {
      ctx.fillRect(x + s - 2, y + 2, 1, s - 3);
      ctx.fillStyle = p.ui;
      ctx.fillRect(x + 1, y + 1, 2, s - 2);
    }
    ctx.restore();
    traceRoundedRect(ctx, x + 0.5, y + 0.5, s - 1, s - 1, r);
    ctx.strokeStyle = p.dark ? rgbaHex(mixHex(chrome.edge, '#ffffff', acrylic ? 0.18 : 0.24), 0.78) : rgbaHex(mixHex(chrome.edge, '#ffffff', acrylic ? 0.45 : 0.58), 0.90);
    ctx.lineWidth = 1; ctx.stroke();
  }
  ctx.strokeStyle = p.text; ctx.lineWidth = 1.4; ctx.beginPath(); ctx.moveTo(x + 5, y + 5); ctx.lineTo(x + s - 5, y + s - 5); ctx.moveTo(x + s - 5, y + 5); ctx.lineTo(x + 5, y + s - 5); ctx.stroke();
  ctx.restore();
}

/**
 * The cell's price band on the map, `share` (0..1) of the way through its outline: two hairlines just outside the band run out from the pointer
 * to the plot's edges, then stay, fainter, while the card is open, so the card's history reads as that row of the map.
 */
export function paintBandOutline(ctx: CanvasRenderingContext2D, x: number, yTop: number, yFoot: number, pw: number, share: number, p: Palette): void {
  const e = 1 - (1 - Math.min(1, Math.max(0, share))) ** 3, left = x - x * e, right = x + (pw - x) * e;
  const top = Math.floor(Math.min(yTop, yFoot)) - 1.5, foot = Math.ceil(Math.max(yTop, yFoot)) + 1.5;
  ctx.save();
  ctx.strokeStyle = p.text; ctx.lineWidth = 1; ctx.setLineDash([]); ctx.globalAlpha = 0.45 + 0.4 * (1 - e);
  ctx.beginPath(); ctx.moveTo(left, top); ctx.lineTo(right, top); ctx.moveTo(left, foot); ctx.lineTo(right, foot); ctx.stroke();
  ctx.restore();
}
