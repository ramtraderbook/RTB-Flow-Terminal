/**
 * The Sizes and Usual views of New positions as rows of the pane's table (pane-table.ts), from what positions/detail.ts works out: the words, the
 * cells and the small graphics in them. The Table view's own rows are inspector.ts `blockTable`.
 *
 * - Sizes: a row per size under Still open, its longs and shorts counted in their sides' colours, a strip of the row's value split between them (longs
 *   from the left in the buy colour, shorts in the sell colour, a mark at half way; the side holding more is drawn stronger), and the row's share of the
 *   block's value.
 * - Usual: a row per side, its Seen open ("so far" at the head while it can still grow), the median of the same block of the days before, and a track
 *   of that count among them (on a rail as long in every row: their lowest to highest as a hairline, ending at the box plot's fence where a far day
 *   passes it, dotted on to the track's end; the middle half shaded, the median a tick, this block a dot in its side's colour, hollow while it can
 *   still grow). On a sealed day with room, Held too under a heading of its own, on a scale both Held rows share. Today's Held changes until the day's
 *   snapshot and is not shown here (the Table view says it).
 */
import { language, t, tn } from '../i18n.ts';
import type { InfoLine } from '../infobox.ts';
import type { Palette } from '../theme.ts';
import { tableInk, type TableCell } from '../panes/pane-table.ts';
import { SEEN_SETTLE_MS, USUAL_MIN_DAYS, seenFinal, type SizeRows, type Spread, type Usual } from './detail.ts';
import { blockTime, countText, cutoffNote, newerNote } from './inspector.ts';
import { heldKnown, type BlockBar } from './model.ts';

type Ink = Pick<Palette, 'bid' | 'ask' | 'text' | 'muted' | 'panel'>;
const none = (p: Ink): TableCell => ({ text: '–', color: p.muted });
const two = (n: number): string => String(n).padStart(2, '0');
const hhmm = (at: number): string => { const d = new Date(at); return `${two(d.getUTCHours())}:${two(d.getUTCMinutes())}`; };

/** A row's edge in dollars, short: $1K, $10K, $1M, $10M. Labels stay in dollars in coin mode too: the rows are cut in dollars. */
export function usdShort(v: number): string {
  if (v >= 1e9) return `$${+(v / 1e9).toPrecision(3)}B`;
  if (v >= 1e6) return `$${+(v / 1e6).toPrecision(3)}M`;
  if (v >= 1e3) return `$${+(v / 1e3).toPrecision(3)}K`;
  return `$${Math.round(v)}`;
}
/** A row's name: "<$10K", "$10K–100K", "$100K+". */
export function bandName(lo: number, hi: number): string {
  if (lo <= 0) return `<${usdShort(hi)}`;
  if (!Number.isFinite(hi)) return `${usdShort(lo)}+`;
  return `${usdShort(lo)}–${usdShort(hi).slice(1)}`;
}
/** A share in whole per cent, "<1%" for one under half a per cent but more than none. */
export function shareText(part: number, whole: number): string {
  if (!(whole > 0) || !(part > 0)) return '0%';
  const pct = part / whole * 100;
  return pct < 0.5 ? '<1%' : `${Math.round(pct)}%`;
}

/** The strip of a row's value split between the sides: longs from the left, a mark at half way, the side holding more drawn stronger. */
export const splitPaint = (longUsd: number, shortUsd: number, p: Ink) => (ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void => {
  const total = longUsd + shortUsd;
  if (!(total > 0) || w < 8) return;
  const pad = Math.max(2, Math.round(h * 0.26)), top = y + pad, bh = Math.max(3, h - 2 * pad), xa = x + w * longUsd / total;
  const lead = longUsd > shortUsd ? 1 : shortUsd > longUsd ? -1 : 0;
  ctx.fillStyle = tableInk(p.bid, p); ctx.globalAlpha = lead > 0 ? 0.85 : lead < 0 ? 0.42 : 0.62; ctx.fillRect(x, top, xa - x, bh);
  ctx.fillStyle = tableInk(p.ask, p); ctx.globalAlpha = lead < 0 ? 0.85 : lead > 0 ? 0.42 : 0.62; ctx.fillRect(xa, top, x + w - xa, bh);
  ctx.globalAlpha = 0.8; ctx.fillStyle = p.text; ctx.fillRect(Math.round(x + w / 2) - 0.5, top - 2, 1, bh + 4);
  ctx.globalAlpha = 1;
};

/** The heads and rows of the Sizes view for a block's rows (null: its dots are not held). */
export function sizesTable(s: SizeRows | null, p: Ink): { heads: string[]; rows: TableCell[][] } {
  const heads = [t('Still open'), t('Longs'), t('Shorts'), t('Value'), t('Share')];
  if (!s) return { heads, rows: [[{ text: t('Sizes'), color: p.muted }, none(p), none(p), none(p), none(p)]] };
  return {
    heads,
    rows: s.rows.map(r => {
      const empty = r.long + r.short === 0;
      return [
        { text: bandName(r.lo, r.hi), color: empty ? p.muted : p.text },
        { text: countText(r.long), color: r.long ? tableInk(p.bid, p) : p.muted },
        { text: countText(r.short), color: r.short ? tableInk(p.ask, p) : p.muted },
        empty ? { ...none(p), minW: 64 } : { text: '', minW: 64, paint: splitPaint(r.longUsd, r.shortUsd, p) },
        { text: empty ? '–' : shareText(r.longUsd + r.shortUsd, s.usd), color: p.muted },
      ];
    }),
  };
}
/**
 * What the Sizes view says under its rows where there is room: when still open was counted, and that closed positions have no size; then, a line of its own, what
 * opened since and is in no row yet (the first to go where the lines do not fit).
 */
export function sizesLines(b: BlockBar | null): InfoLine[] {
  if (!b) return [];
  const newer = newerNote(b);
  return [{ text: `${cutoffNote(b)} ${t('Positions closed by then have no size and are in no row.')}`, color: 'muted', wrap: true }, ...(newer ? [{ text: newer, color: 'muted' as const, wrap: true }] : [])];
}

/**
 * Where a usual range's hairline ends: at its highest day, or at the box plot's fence (the third quartile and one and a half middle halves) where a far
 * day passes it, so one busy day does not press the rest into a corner. A middle half of no width has no fence: the highest day.
 */
export function whiskerEnd(s: Spread): number {
  const iqr = s.q3 - s.q1;
  return iqr > 0 ? Math.min(s.hi, s.q3 + 1.5 * iqr) : s.hi;
}

/**
 * A track of a figure among the usual, from `scale.lo` to `scale.hi`: a faint rail across the whole cell (every row's track as long), the days' lowest
 * to `whiskerEnd` a hairline, dotted on to the track's end where a day lies further, the middle half shaded, the median a tick, and the block a dot in
 * its side's colour with a gap of the panel around it, a ring while it can still grow (`final` false).
 */
export const rangePaint = (s: Spread | null, value: number | null, scale: { lo: number; hi: number }, final: boolean, ink: string, p: Ink) => (ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void => {
  const range = scale.hi - scale.lo;
  if (!(range > 0) || w < 16) return;
  const x0 = x + 5, span = w - 10, x1 = x0 + span, at = (v: number): number => x0 + span * Math.max(0, Math.min(1, (v - scale.lo) / range)), mid = Math.round(y + h / 2) + 0.5;
  const line = (from: number, to: number): void => { ctx.beginPath(); ctx.moveTo(from, mid); ctx.lineTo(to, mid); ctx.stroke(); };
  ctx.lineWidth = 1; ctx.strokeStyle = p.muted;
  ctx.globalAlpha = 0.2; line(x0, x1);
  if (s) {
    const end = whiskerEnd(s);
    ctx.globalAlpha = 0.75; line(at(s.lo), at(end));
    if (s.hi > end && at(end) < x1 - 2) { ctx.setLineDash([1.5, 2.5]); ctx.globalAlpha = 0.6; line(at(end), at(s.hi)); ctx.setLineDash([]); }
    const bh = Math.max(4, Math.round(h * 0.5));
    ctx.fillStyle = p.muted; ctx.globalAlpha = 0.4; ctx.fillRect(at(s.q1), mid - bh / 2, Math.max(1.5, at(s.q3) - at(s.q1)), bh);
    const th = Math.max(6, Math.round(h * 0.72));
    ctx.fillStyle = p.text; ctx.globalAlpha = 0.9; ctx.fillRect(Math.round(at(s.med)) - 0.75, mid - th / 2, 1.5, th);
  }
  if (value !== null && Number.isFinite(value)) {
    const r = Math.max(2.5, Math.min(3.5, h * 0.24)), cx = at(value);
    ctx.globalAlpha = 1; ctx.fillStyle = p.panel; ctx.beginPath(); ctx.arc(cx, mid, r + 1.5, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(cx, mid, final ? r : r - 0.25, 0, Math.PI * 2);
    if (final) { ctx.fillStyle = ink; ctx.fill(); } else { ctx.strokeStyle = ink; ctx.lineWidth = 1.5; ctx.stroke(); }
  }
  ctx.globalAlpha = 1;
};

/** The least width of the Usual view's track: enough room for a middle half beside a far day. */
export const TRACK_W = 96;

/** Where the usual stands for the view: the days it reaches, how many of them came, how many are still being read. */
export interface UsualRead { usual: Usual; asked: number; waiting: number }

/** The narrowest Held scale: near-equal days must not look far apart. */
export const HELD_MIN_SPAN = 0.1;
/** The scale both Held rows share: the lowest to the highest of their days and figures, a little beyond, at least `HELD_MIN_SPAN` wide, within 0 to 100 %. */
export function heldScale(values: readonly (number | null | undefined)[]): { lo: number; hi: number } {
  const v = values.filter((x): x is number => typeof x === 'number' && Number.isFinite(x));
  if (!v.length) return { lo: 0, hi: 1 };
  const lo = Math.min(...v), hi = Math.max(...v), span = Math.min(1, Math.max(HELD_MIN_SPAN, (hi - lo) * 1.12)), from = Math.max(0, Math.min(1 - span, (lo + hi) / 2 - span / 2));
  return { lo: from, hi: from + span };
}

/**
 * The heads and rows of the Usual view for block `b` (null: no block), and the side each row lights (0: none): each side's count, the days' median and
 * its track, both sides on one scale from 0 to the farthest of their counts and hairlines (`whiskerEnd`). `room`: the pane holds the Held rows, shown
 * only for a sealed day (today's Held changes until the day's snapshot). Today's count reads "Seen so far" at the head until final (`seenFinal`).
 */
export function usualTable(b: BlockBar | null, u: UsualRead | null, p: Ink, room: boolean): { heads: string[]; rows: TableCell[][]; sides: (1 | -1 | 0)[] } {
  const days = u?.usual.days ?? 0, enough = days >= USUAL_MIN_DAYS, final = b ? seenFinal(b) : false;
  const heads = ['', b && !final ? t('Seen so far') : t('Seen open'), t('Median'), enough ? tn(days, '{n} day before', '{n} days before') : t('Days before')];
  const reach = (sp: Spread | null | undefined): number => sp ? whiskerEnd(sp) : 0;
  const seenMax = !b || !u || !enough ? 0 : Math.max(reach(u.usual.long.seen), reach(u.usual.short.seen), b.long.seen, b.short.seen) * 1.06;
  const name = (long: boolean): TableCell => ({ text: `${long ? '▲' : '▼'} ${long ? t('Longs') : t('Shorts')}`, color: tableInk(long ? p.bid : p.ask, p) });
  const sideRow = (long: boolean): TableCell[] => {
    if (!b) return [name(long), none(p), none(p), { ...none(p), minW: TRACK_W }];
    const s = long ? b.long : b.short, us = u && enough ? (long ? u.usual.long : u.usual.short).seen : null, ink = tableInk(long ? p.bid : p.ask, p);
    return [name(long), { text: countText(s.seen), bold: final, color: p.text }, us ? { text: countText(Math.round(us.med)), color: p.muted } : none(p),
      { text: '', minW: TRACK_W, paint: rangePaint(us, s.seen, { lo: 0, hi: seenMax }, final, ink, p) }];
  };
  const rows = [sideRow(true), sideRow(false)], sides: (1 | -1 | 0)[] = [1, -1];
  if (!room || !b || b.provisional) return { heads, rows, sides };
  const share = (long: boolean): number | null => { const s = long ? b.long : b.short; return !s.late && b && heldKnown(b, s) ? s.open / s.seen : null; };
  const held = (long: boolean): Spread | null => u && enough ? (long ? u.usual.long : u.usual.short).held : null;
  const scale = heldScale([share(true), share(false), held(true)?.lo, held(true)?.hi, held(false)?.lo, held(false)?.hi]);
  const heldRow = (long: boolean): TableCell[] => {
    const v = share(long), us = held(long), ink = tableInk(long ? p.bid : p.ask, p);
    return [name(long), v === null ? none(p) : { text: `${Math.round(v * 100)}%`, color: p.text }, us ? { text: `${Math.round(us.med * 100)}%`, color: p.muted } : none(p),
      { text: '', minW: TRACK_W, paint: rangePaint(us, v, scale, true, ink, p) }];
  };
  // Held under a heading of its own in the figures' column, so its shares do not stand under Seen open.
  rows.push([{ text: '' }, { text: t('Held'), color: p.muted }, { text: '' }, { text: '', minW: TRACK_W }], heldRow(true), heldRow(false));
  sides.push(0, 1, -1);
  return { heads, rows, sides };
}

/** What the Usual view says under its rows: only what holds at the moment (the days being read, too few of them, until when today's count can grow). */
export function usualLines(b: BlockBar | null, u: UsualRead | null): InfoLine[] {
  if (!b) return [];
  const note = (text: string): InfoLine => ({ text, color: 'muted', wrap: true }), out: InfoLine[] = [];
  const days = u?.usual.days ?? 0;
  if (!u || u.waiting > 0) out.push(note(t('Reading the days before…')));
  else if (days < USUAL_MIN_DAYS) out.push(note(tn(days, 'Only {n} day before has this block: too few to compare.', 'Only {n} days before have this block: too few to compare.')));
  if (b.provisional && !seenFinal(b)) out.push(note(t('So far: positions opened in this block can still be first seen until {time} UTC.', { time: hhmm(b.end + SEEN_SETTLE_MS) })));
  return out;
}

const dayFormats = new Map<string, Intl.DateTimeFormat>();
/** A day as the language writes it short, on UTC: "Dec 10", "10. Dez.". */
function monthDay(at: number): string {
  const code = language();
  let f = dayFormats.get(code);
  if (!f) { try { f = new Intl.DateTimeFormat(code, { month: 'short', day: 'numeric', timeZone: 'UTC' }); } catch { f = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', timeZone: 'UTC' }); } dayFormats.set(code, f); }
  return f.format(new Date(at));
}
/**
 * The block a view reads, as said on the line of its buttons: in full ("Thu, Dec 10 · 18:00–00:00 UTC", "· pinned" after it where pinned), its day
 * and hours ("Dec 10 18–00"), or its hours alone ("18–00"), the longest that fits.
 */
export function blockWords(b: BlockBar | null, pinned: boolean, form: 'full' | 'day' | 'hours'): string {
  if (!b) return t('no data');
  const hours = `${two(new Date(b.start).getUTCHours())}–${two(new Date(b.end).getUTCHours())}`;
  if (form === 'hours') return hours;
  if (form === 'day') return `${monthDay(b.start)} ${hours}`;
  return pinned ? `${blockTime(b)} · ${t('pinned')}` : blockTime(b);
}
