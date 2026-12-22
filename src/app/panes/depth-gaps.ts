/**
 * The stretches of the Depth pane's Liquidation levels that nothing can fill (Karl, 2026-12-08: after a provider's outage left hours blank,
 * "a little marker in those gaps that are not recoverable"). A gap is marked only between two snapshots, both held, further apart than a
 * snapshot stands, with every day between them read: a day still loading, the hours since the newest snapshot and what is closed to this
 * visitor are not gaps.
 *
 * Who left it out is read from the liquidations' own rows. Where they have none in force either, HyperTracker sent no snapshot. Where the one
 * in force is not HyperTracker's own (`hyperTrackers`), HyperTracker was quiet and the levels service kept MarketLens's levels in its place
 * (the quiet rows, and the hole of 2026-12-08 filled from a recording of MarketLens): MarketLens's orders are not used there, so the stops and
 * take profits are missing because the provider sent none. Where it is HyperTracker's own, the positions came and only their orders were
 * not recorded.
 *
 * Wherever the liquidations have a row in force, a view of liquidations with stops draws them alone (Karl, 2026-12-09: "draw everyone's
 * liquidations through the gap"), and the marker says that only the liquidations are drawn there (`drawn`).
 */
import { t } from '../i18n.ts';
import type { LiqView } from '../liq-view.ts';
import { wrapText } from '../text-fit.ts';
import { downLength, paintDown, textRunsDown } from '../vertical-text.ts';

export interface LiqGap {
  from: number; to: number;
  /** HyperTracker sent nothing here: no positions at all, or only MarketLens's levels kept in their place. */
  provider: boolean;
  /** The liquidations are there and drawn alone: only the orders are missing. */
  drawn: boolean;
}

/** What a gap says; `takes`: the view draws the take profits beside, which are missing there too. */
export function gapText(gap: Pick<LiqGap, 'provider' | 'drawn'>, takes = false): string {
  if (!gap.drawn) return gap.provider ? t('No data from provider') : t('No data recorded');
  if (gap.provider) return takes ? t('Liquidations only: no stops or take profits from provider') : t('Liquidations only: no stops from provider');
  return takes ? t('Liquidations only: no stops or take profits recorded') : t('Liquidations only: no stops recorded');
}

/** What a gap's marker on the chart says: where the liquidations are drawn, that they alone are (the table and the card say why). */
export const gapMark = (gap: Pick<LiqGap, 'provider' | 'drawn'>, takes = false): string => gap.drawn ? t('Liquidations only') : gapText(gap, takes);

/**
 * Whether a liquidations row is HyperTracker's own snapshot: its positions are as of 35 minutes before the snapshot was made. A row of
 * MarketLens's levels is as of when it was made (`asOf === createdAt`, the levels service's `live::Live::row`).
 */
export const hyperTrackers = (row: { asOf: number; createdAt: number }): boolean => row.asOf < row.createdAt;

type OwnRow = { fetchedAt: number; asOf: number; createdAt: number };

/**
 * The gaps of `rows` (ordered by fetch time, with the row after the view where one is held) that reach into [t0, t1], none past `until` nor
 * before `closedTo`. `held(from, to)`: whether everything the rows come from was read over that stretch. `liq(from, to)`: the liquidations'
 * own rows (ordered by fetch time; null where they are not known over that gap), asked for each gap, each standing until the next or `holdMs`.
 * `fills`: the view draws the liquidations alone where they are in force inside a gap (liquidations with stops).
 */
export function liqGaps(rows: readonly { fetchedAt: number }[], o: { t0: number; t1: number; until: number; holdMs: number; closedTo: number; held: (from: number, to: number) => boolean; liq: (from: number, to: number) => readonly OwnRow[] | null; fills?: boolean }): LiqGap[] {
  const { t0, t1, until, holdMs, closedTo, held } = o, fills = o.fills ?? false, out: LiqGap[] = [];
  // Pieces next to each other that say the same are one gap.
  const add = (gap: LiqGap): void => {
    const last = out[out.length - 1];
    if (last && last.to === gap.from && last.provider === gap.provider && last.drawn === gap.drawn) last.to = gap.to; else out.push(gap);
  };
  for (let i = 1; i < rows.length; i++) {
    const before = rows[i - 1]!.fetchedAt, after = rows[i]!.fetchedAt, from = Math.max(before + holdMs, closedTo), to = Math.min(after, until);
    if (!(to > from) || to <= t0 || from >= t1 || !held(before, after)) continue;
    const own = o.liq(from, to);
    if (!own) { add({ from, to, provider: false, drawn: false }); continue; }
    // Each liquidations row in force inside the gap: drawn alone, the provider's where it is not HyperTracker's own; between them, nothing came.
    let at = from;
    for (let j = 0; j < own.length; j++) {
      const row = own[j]!, next = own[j + 1];
      const a = Math.max(from, row.fetchedAt), b = Math.min(to, row.fetchedAt + holdMs, next ? next.fetchedAt : Infinity);
      if (!(b > a)) continue;
      if (a > at) add({ from: at, to: a, provider: true, drawn: false });
      add({ from: a, to: b, provider: !hyperTrackers(row), drawn: fills });
      at = b;
    }
    if (to > at) add({ from: at, to, provider: true, drawn: false });
  }
  return out;
}

/**
 * The liquidations row each column draws in place of the view's own (-1: none): only a column the view's rows leave empty, inside a gap that
 * draws the liquidations (`drawn`), and held by them there. `joined` and `liq` are each column's row (`liqColumnRows`); `end(x)` the moment a
 * column holds its row at.
 */
export function filledColumns(joined: ArrayLike<number>, liq: ArrayLike<number>, gaps: readonly LiqGap[], end: (x: number) => number): Int32Array {
  const out = new Int32Array(joined.length).fill(-1);
  for (let x = 0; x < joined.length; x++) {
    if (joined[x]! >= 0 || liq[x]! < 0) continue;
    const at = end(x);
    if (gaps.some(g => g.drawn && at >= g.from && at < g.to)) out[x] = liq[x]!;
  }
  return out;
}

/**
 * How a gap's words fit `room` px across and `height` down: on up to four lines, none breaking a word; else on their side where the gap is
 * narrow (`upright` false; `along`: how long they are there); else not at all (the table says them under the pointer).
 */
export function gapLabel(measure: (text: string) => number, text: string, room: number, height: number, along = measure(text)): { lines: string[]; upright: boolean } | null {
  const max = room - 10, words = text.split(/\s+/);
  if (words.every(word => measure(word) <= max)) {
    const lines = wrapText(measure, text, max);
    if (lines.length <= 4 && lines.length * 14 + 8 <= height) return { lines, upright: true };
  }
  return room >= 16 && along + 16 <= height ? { lines: [text], upright: false } : null;
}

/**
 * Draw the gaps: a dashed line at each end and the words in the middle of what shows of it (`takes`: the take profits are drawn beside). `text`:
 * another pane's words for a gap (the Long/Short pane's Net exposure by PnL), drawn the same way.
 */
/** A snapshot as the Liquidations layer places it: at its own time (`asOf`), as the levels made it (`createdAt`). */
type MapSnap = { asOf: number; createdAt: number };
/** What the map's gaps read of the levels' history (heat-pane.ts: the shared `LiqHistory`). */
export interface LiqGapSource {
  rows(t0: number, t1: number, view: LiqView): readonly MapSnap[];
  holds(view: LiqView, from: number, to: number): boolean;
  /** Asks for a view's days over [t0, t1] (its answer redraws the map). */
  ensure(t0: number, t1: number, view: LiqView): void;
}

/**
 * The Liquidations layer's gaps (`liqGaps`): where nothing could be recorded, between two snapshots further apart than one stands (Karl,
 * 2026-12-08), placed at the snapshots' own times as the map draws them, and read as the Depth pane reads them (lower-panes.ts): rows past
 * the view where its own stop short of its end, to see what ends a gap; the liquidations' own rows say whether the provider sent nothing
 * there, and a view without them (stops or take profits alone) asks for them once it has a gap, a recording's gap until they are in over it.
 * `shown`: the view's rows the map draws; `capMs`: how long one stands.
 */
export function liqMapGaps(view: LiqView, shown: readonly MapSnap[], src: LiqGapSource, o: { t0: number; t1: number; now: number; capMs: number; closedTo: number }): LiqGap[] {
  const { t0, t1, now, capMs } = o;
  const byTime = (rows: readonly MapSnap[]): OwnRow[] => rows.map(r => ({ fetchedAt: r.asOf, asOf: r.asOf, createdAt: r.createdAt })).sort((a, b) => a.fetchedAt - b.fetchedAt);
  const last = shown.reduce((m, r) => Math.max(m, r.asOf), -Infinity), beyond = last > -Infinity && Math.min(t1, now) - last > capMs;
  const rowsOf = (of: LiqView): readonly MapSnap[] => src.rows(t0, beyond ? t1 + 2 * 86_400_000 : t1, of);
  const liqView: LiqView = { ...view, liq: true, stops: false, takes: false }, alone = view.liq && !view.stops && !view.takes;
  let own: OwnRow[] | undefined;
  const ownRows = (from: number, to: number): OwnRow[] | null => {
    if (!view.liq) {
      if (own === undefined) src.ensure(t0, t1, liqView);
      if (!src.holds(liqView, from, to)) { own ??= []; return null; }
    }
    return own?.length ? own : (own = byTime(alone ? (beyond ? rowsOf(view) : shown) : rowsOf(liqView)));
  };
  return liqGaps(byTime(beyond ? rowsOf(view) : shown), { t0, t1, until: now, holdMs: capMs, closedTo: o.closedTo, held: (from, to) => src.holds(view, from, to), liq: ownRows });
}

export function paintGaps(ctx: CanvasRenderingContext2D, gaps: readonly LiqGap[], o: { xOf: (time: number) => number; pw: number; ph: number; mid: number; muted: string; bg: string; takes?: boolean; text?: (gap: LiqGap) => string }): void {
  const { pw, ph, mid } = o;
  for (const gap of gaps) {
    const a = o.xOf(gap.from), b = o.xOf(gap.to), x0 = Math.max(0, a), x1 = Math.min(pw, b);
    if (x1 - x0 < 6) continue;
    ctx.save();
    ctx.strokeStyle = o.muted; ctx.globalAlpha = 0.6; ctx.lineWidth = 1; ctx.setLineDash([2, 4]); ctx.beginPath();
    for (const x of [a, b]) if (x >= 0 && x <= pw) { const at = Math.round(x) + 0.5; ctx.moveTo(at, 0); ctx.lineTo(at, ph); }
    ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1;
    const measure = (text: string): number => ctx.measureText(text).width, words = o.text ? o.text(gap) : gapMark(gap, o.takes);
    const down = textRunsDown(), along = down ? downLength(ctx, words) : measure(words), label = gapLabel(measure, words, x1 - x0, ph, along);
    if (label && !label.upright && down) {
      const at = Math.round((x0 + x1) / 2), top = Math.round(mid - along / 2);
      ctx.fillStyle = o.bg; ctx.fillRect(at - 9, top - 4, 18, along + 8);
      ctx.fillStyle = o.muted; paintDown(ctx, words, at, top);
    } else if (label) {
      const w = Math.max(...label.lines.map(measure)) + 8, h = label.lines.length * 14 + 4;
      ctx.translate(Math.round((x0 + x1) / 2), mid);
      if (!label.upright) ctx.rotate(-Math.PI / 2);
      ctx.fillStyle = o.bg; ctx.fillRect(-w / 2, -h / 2, w, h);
      ctx.fillStyle = o.muted; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      label.lines.forEach((line, i) => ctx.fillText(line, 0, (i - (label.lines.length - 1) / 2) * 14));
    }
    ctx.restore();
  }
}
