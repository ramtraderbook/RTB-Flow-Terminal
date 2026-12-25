import { usd, clock, price as fmtPrice, spanClock } from '../format.ts';
import type { InfoLine } from '../infobox.ts';
import { venueLabel } from '../venues.ts';
import { t, tn } from '../i18n.ts';
// Types alone from the Sizes model: it reads the size bands, whose module reads this one (no import cycle at run time).
import type { SizeRow } from './sizes.ts';
import { scaledUsd } from '../coin.ts';
import { amount, signedAmount, signedFigure, unitName } from '../units.ts';
import type { Kind } from '../scope.ts';
import { laneFigures, type CvdModel, type FamilyRow, type LaneLine } from './model.ts';
import { laneNet } from './hero.ts';

/**
 * A signed dollar figure for a label: +$12.3M, −$4.1M, $0 (always dollars: other panes write dollar figures with it). The column's own
 * labels write the page's units (units.ts): a lane's line and, on a model built in coins, its figures' coins (`laneFigures`).
 */
export const signedUsd = (value: number): string => !Number.isFinite(value) ? '–' : value === 0 ? '$0' : `${value < 0 ? '−' : '+'}$${usd(Math.abs(value))}`;
export const plainUsd = (value: number): string => Number.isFinite(value) ? `$${usd(value)}` : '–';
/** A size in the page's units with its unit, '–' for none: `plainUsd` in dollars, "13.2 BTC" in coins (units.ts `amount`). */
export const plainAmount = (value: number): string => Number.isFinite(value) ? amount(value) : '–';

/** One line of a row's label: its text, which colour it takes, and a coloured dot ahead of it (the lane's line colour). */
/** `mark`: the exchange whose mark goes before the text (the row's name line). */
/** `buy` and `sell`: a figure of buying less selling in the colour of its sign (the dot beside it keeps the lane's own colour). */
export interface LabelLine { text: string; tone: 'text' | 'muted' | 'buy' | 'sell'; bold?: boolean; dot?: Kind; mark?: string;
  /** A short line in the text colour ahead of the text (the legend of the price drawn over the flow). */
  swatch?: 'price';
  /** A shorter text, drawn where the text does not fit the gutter ("6.9 days" for "Last 6.9 days"). */
  alt?: string;
  /** Room above the line, px (the top row's ranking-window block stands apart from the window's). */
  gap?: number;
  /** Fainter (the ranking window's figures in the top row: the lines beside them are the window's). */
  dim?: boolean }

/** A delta's tone: the buy colour above zero, the sell colour below (never the plain text: in Terminal that is the buy colour; Karl, 2026-11-22). */
export const leanTone = (v: number): LabelLine['tone'] => v > 0 ? 'buy' : v < 0 ? 'sell' : 'text';
const leanColor = (v: number | undefined): InfoLine['color'] => v === undefined || !Number.isFinite(v) || v === 0 ? 'text' : v > 0 ? 'below' : 'above';

/** The ranking window as a short name: "1H" (the dot rows' heading). */
export const windowName = (rankSec: number): string => rankSec >= 86_400 ? `${Math.round(rankSec / 86_400)}D` : rankSec >= 3_600 ? `${Math.round(rankSec / 3_600)}H` : `${Math.round(rankSec / 60)}M`;
/** The ranking window as the span chips and the gear name it: "15m", "1h", "24h". */
export const rankText = (rankSec: number): string => rankSec % 3_600 === 0 ? `${rankSec / 3_600}h` : `${Math.round(rankSec / 60)}m`;

const letter = (kind: Kind): string => kind === 'spot' ? t('S') : t('P');
/** A number to one decimal without a trailing ".0": 6.9, 7. */
const tenth = (v: number): string => { const s = v.toFixed(1); return s.endsWith('.0') ? s.slice(0, -2) : s; };
/** How long a window is: "under 1 min", "45 min", "5.5 h", "6.9 days". */
export function lengthText(ms: number): string {
  if (ms < 60_000) return t('under 1 min');
  const minutes = Math.round(ms / 60_000);
  if (minutes < 120) return tn(minutes, '{n} min', '{n} min');
  const hours = minutes / 60;
  return hours < 48 ? t('{n} h', { n: tenth(hours) }) : t('{n} days', { n: tenth(hours / 24) });
}
/** Two moments on one day of the page's clock. */
const sameDay = (a: number, b: number): boolean => clock(a, true).slice(0, -6) === clock(b, true).slice(0, -6);

/**
 * What the column's labels and boxes say of its two windows (Karl, 2026-12-04: the figures beside the rows were the last hour's, and nothing said
 * so; the window's own net could only be read by pointing at the last pixel of a line): the window the lines draw, as a caption ("Last 6.9 days",
 * "1h to Nov 30 18:00" for one that ends before now) and its length alone where that does not fit; the ranking window (the rows' order, their
 * share and the recent figures) the same way; and whether the two are one (as long and ending together: a 1h span ranked over 1h, or 32 minutes recorded both: one block of figures).
 */
export interface FlowWindows {
  /** The window drawn: "Last 6.9 days" in one line where it ends now, else its length and where it ends in two ("6.9 days", "to Nov 30 18:00"). */
  caption: string[]; length: string;
  /** The ranking window ("1h"), its caption in the gutter ("Last 1h") and in a box, which names its end when the window drawn does not end now. */
  rank: string; rankCaption: string; rankHead: string; same: boolean;
  /** The window drawn's two ends as a box says them ("Nov 27 16:21 – Dec 4 14:25 UTC"). */
  range: string;
  /** The lines start at zero at the left edge; else they are running totals since the history held began. */
  rebase: boolean;
  /** The figures beside the lines without their unit, which the top row names once (a narrow gutter in coins). */
  bare: boolean;
}

/**
 * The column's windows as its labels say them. `t0`, `t1`: the window drawn; `live`: it ends now (not in a replay, not a map moved back);
 * `chip`: the span chosen when it is one of the fixed spans ("4h"; null for the map's, whose length is worked out); `rankSec`, `rankEnd`,
 * `rankLive`: the ranking window, where it ends and whether that is now; `rankFrom`: the first second its figures hold, where that is inside it
 * (a page opened a few minutes ago holds its seconds from then: its "1h" figures are of those minutes, so they are named by what they hold);
 * `now`: the page's clock, for the date of an end on another day.
 */
export function flowWindows(o: { t0: number; t1: number; live: boolean; chip: string | null; rankSec: number; rankEnd: number; rankLive: boolean; rankFrom?: number | null; rebase: boolean; bare: boolean; now: number;
  /** The ranking window is the one drawn (a phone's, `rankWindowMs`): it goes by that one's name. */
  drawn?: boolean;
  /** The two windows may be said as one where they are (not in the By size view, whose lines are read from bars and its ranking figures from minutes). */
  merge: boolean }): FlowWindows {
  const at = (end: number): string => clock(end, !sameDay(end, o.now));
  // The ranking window's figures held for less than its length are said over what they hold ("Last 4 min", "4 min share 27%"; at least a
  // minute), until the page has held its seconds for the whole window: never two blocks of the same figures under two names.
  const from = o.rankFrom ?? null, partial = from !== null && from > o.rankEnd - o.rankSec * 1000 + 1_000 && from < o.rankEnd;
  const length = o.chip ?? lengthText(o.t1 - o.t0), rank = o.drawn ? length : partial ? lengthText(Math.max(60_000, o.rankEnd - from)) : rankText(o.rankSec);
  const rankCaption = o.rankLive ? t('Last {span}', { span: rank }) : t('{span} to {time}', { span: rank, time: at(o.rankEnd) });
  return {
    caption: o.live ? [t('Last {span}', { span: length })] : [length, t('to {time}', { time: at(o.t1) })], length, rank, rankCaption,
    // In a box beside a window that ends before now, "Last 1h" would read as the window's last hour: its end is named.
    rankHead: o.rankLive && !o.live ? t('Last {span} to {time}', { span: rank, time: at(o.rankEnd) }) : rankCaption,
    same: o.merge && length === rank && Math.abs(o.t1 - o.rankEnd) < 2_000, range: spanClock(o.t0, o.t1), rebase: o.rebase, bare: o.bare,
  };
}

/** A lane's figure beside its line: the kind's letter and its net, with its unit unless the column writes them bare; ≈ where it is a sum short of bars the window holds. */
function laneText(kind: Kind, net: number | null, w: Pick<FlowWindows, 'bare'>, short = false): LabelLine {
  const v = net ?? Number.NaN, text = !Number.isFinite(v) ? '–' : w.bare ? signedFigure(v) : signedAmount(v);
  return { text: `${letter(kind)} ${short && Number.isFinite(v) ? '≈' : ''}${text}`, tone: leanTone(Number.isFinite(v) ? v : 0), dot: kind };
}
/** A lane's net over the window drawn: where its line ends, less where it began when it does not start from zero (`laneNet`); not known where the line passed over bars it could not price. */
const windowNet = (lane: LaneLine, rebase: boolean): number | null => lane.unpriced ? null : laneNet(lane, rebase);
/** The lanes' figures over the window drawn. */
const windowLanes = (lanes: readonly LaneLine[], w: FlowWindows, short = false): LabelLine[] => lanes.map(l => laneText(l.kind, windowNet(l, w.rebase), w, short));
/** The lanes' figures over the ranking window (in coins on a model built in coins). */
const rankLanes = (lanes: readonly LaneLine[], w: FlowWindows): LabelLine[] => lanes.map(l => ({ ...laneText(l.kind, laneFigures(l).delta, w), dim: true }));
/** The share line: the ranking window's share of the volume, named ("1h share 41%"), "1h 41%" where that does not fit. */
const shareLine = (share: number, w: FlowWindows): LabelLine => {
  const pct = `${Math.round(share * 100)}%`;
  return { text: t('{span} share {share}', { span: w.rank, share: pct }), alt: `${w.rank} ${pct}`, tone: 'muted' };
};

/**
 * What goes beside a row, in lines that fit `height` px at 12 px a line: the rank and the exchange, each lane's net over the window drawn with
 * a dot in the lane's colour, then the exchange's share of all volume over the ranking window. A short row drops the share, then folds the two
 * lanes onto one line.
 */
export function rowLabel(row: FamilyRow, w: FlowWindows, height: number, showQuiet: boolean): LabelLine[] {
  const head: LabelLine = { text: `#${row.rank} ${venueLabel(row.key).toUpperCase()}${showQuiet && row.quiet ? ' !5m' : ''}`, tone: 'text', bold: true, mark: row.key };
  return foldLabel(head, windowLanes(row.lanes, w), shareLine(row.share, w), height);
}

/**
 * A row's label in the By size view, as an exchange's is: the band's sizes, each kind's net over the window drawn (≈ where bars without order
 * sizes fall in the window: the line breaks there and the figure leaves them out), and the band's share of the volume of all six over the
 * ranking window.
 */
export function sizeRowLabel(row: SizeRow, w: FlowWindows, height: number): LabelLine[] {
  const head: LabelLine = { text: row.label, tone: 'text', bold: true };
  // A row with no line (its bars not read yet, or none for the window) says its sizes alone: "0%" would say nothing traded.
  return row.lanes.length ? foldLabel(head, windowLanes(row.lanes, w, row.unknown > 0), shareLine(row.share, w), height) : [head];
}

/** A row's head, its lanes and its share line, in lines that fit `height` px at 12 px a line. */
function foldLabel(head: LabelLine, lanes: readonly LabelLine[], share: LabelLine, height: number): LabelLine[] {
  const lines = Math.max(2, Math.floor((height - 6) / 12));
  if (lines >= 2 + lanes.length) return [head, ...lanes, share];
  if (lines >= 1 + lanes.length) return [head, ...lanes];
  return [head, lanes.length === 1 ? lanes[0]! : { text: lanes.map(l => l.text).join('  '), tone: 'text' }];
}

/** The height a label takes: 12 px a line and its gaps. */
export const labelHeight = (lines: readonly LabelLine[]): number => lines.reduce((h, l) => h + LABEL_LINE + (l.gap ?? 0), 0);
export const LABEL_LINE = 12;

/**
 * The label of the top row: every exchange together; the window drawn as a caption and each kind's net over it (Karl, 2026-12-04: "the spot CVD
 * overall in the window"); then, set apart and fainter, the ranking window's caption and each kind's net over it (the figures the rows used to
 * show unnamed), unless the two windows are one. With the Spot or Perp filter on it says which kind these are and how many exchanges the
 * filter leaves out. A row too short for the ranking window's block leaves the whole block out, never part of it.
 */
export function aggregateLabel(model: CvdModel, w: FlowWindows, height: number, filter?: { kind: Kind; hidden: number }): LabelLine[] {
  const head: LabelLine = { text: !filter ? t('ALL VENUES') : filter.kind === 'spot' ? t('ALL SPOT VENUES') : t('ALL PERP VENUES'), tone: 'text', bold: true };
  const lanes = [model.spot, model.perp].filter((l): l is LaneLine => l !== null);
  // A one-line caption gives way to the length alone ("Last 6.9 days", "6.9 days"); a window ending before now says its length and its end apart.
  const caption: LabelLine[] = w.caption.map((text, i) => ({ text, ...(w.caption.length === 1 && i === 0 ? { alt: w.length } : {}), tone: 'muted' }));
  const unit: LabelLine[] = w.bare ? [{ text: unitName(), tone: 'muted' }] : [];
  const hidden: LabelLine[] = filter && filter.hidden > 0 ? [{ text: t('{n} filtered out', { n: filter.hidden }), tone: 'muted' }] : [];
  const figures = windowLanes(lanes, w), main = [head, ...(lanes.length ? [...caption, ...unit, ...figures] : []), ...hidden];
  const recent: LabelLine[] = lanes.length && !w.same ? [{ text: w.rankCaption, alt: w.rank, tone: 'muted', gap: 4 }, ...rankLanes(lanes, w)] : [];
  const room = height - 6, fits = (lines: readonly LabelLine[]): boolean => labelHeight(lines) <= room;
  if (fits([...main, ...recent])) return [...main, ...recent];
  // Without its gap, then without the block (never part of it); then the window's own lines give way, the filter's note first, then the
  // caption's second line and the caption, never a lane before another.
  const tight = recent.map((l, i) => i === 0 ? { ...l, gap: 0 } : l);
  if (recent.length && fits([...main, ...tight])) return [...main, ...tight];
  const steps: LabelLine[][] = [
    [head, ...caption, ...unit, ...figures],
    [head, ...caption.slice(0, 1), ...unit, ...figures],
    [head, ...unit, ...figures],
    [head, ...figures],
  ];
  return steps.find(fits) ?? (figures.length > 1 && room >= 2 * LABEL_LINE ? [head, { text: figures.map(l => l.text).join('  '), tone: 'text' }] : [head, ...figures].slice(0, 2));
}

/**
 * The legend of the phone's chart: every exchange together, each kind's net over the window the chart draws (where its line ends, so the
 * figure agrees with the line beside it), both together, how many exchanges the Spot or Perp filter leaves out, and the price's line with the
 * newest price. `span` is the window's short name ("1h").
 */
export function heroLabel(model: CvdModel, span: string, rebase: boolean, price: number, filter?: { kind: Kind; hidden: number }): LabelLine[] {
  const head: LabelLine = { text: !filter ? t('ALL VENUES') : filter.kind === 'spot' ? t('ALL SPOT VENUES') : t('ALL PERP VENUES'), tone: 'text', bold: true };
  const nets = ([['spot', model.spot], ['perp', model.perp]] as const).map(([kind, line]) => [kind, laneNet(line, rebase)] as const);
  const lanes: LabelLine[] = nets.flatMap(([kind, net]) => net === null ? [] : [{ text: `${letter(kind)} ${signedAmount(net)}`, tone: leanTone(net), dot: kind }]);
  const total = nets.reduce((sum, [, net]) => sum + (net ?? 0), 0);
  const foot: LabelLine[] = lanes.length ? [{ text: `Δ${span.toUpperCase()} ${signedAmount(total)}`, tone: leanTone(total) }] : [];
  const hidden: LabelLine[] = filter && filter.hidden > 0 ? [{ text: t('{n} filtered out', { n: filter.hidden }), tone: 'muted' }] : [];
  const line: LabelLine[] = Number.isFinite(price) ? [{ text: fmtPrice(price), tone: 'text', swatch: 'price' }] : [];
  return [head, ...lanes, ...foot, ...hidden, ...line];
}

const lanePhrase = (kind: Kind): string => kind === 'spot' ? t('Spot') : t('Perp');

/** Where the pointer is over the plot: its pixel column and the time that column ends at. Null over the labels, where the box gives the windows alone. */
export interface FlowCursor { column: number; time: number }

/**
 * A row's box, the same for every row (pure, so a test reads the words): its name; the window drawn and each lane's net over it (the figures
 * beside the row); where the pointer is over the plot, each lane from the left edge to there (with the lines drawn as running totals, the total
 * there); then the ranking window: each lane's net (left out where the two windows are one) and its buys against its sells.
 */
function laneBox(title: InfoLine, lanes: readonly LaneLine[], w: FlowWindows, cursor: FlowCursor | null, short = false): InfoLine[] {
  const out: InfoLine[] = [title, { text: w.range, color: 'muted' }];
  for (const lane of lanes) {
    const net = windowNet(lane, w.rebase), v = net ?? Number.NaN;
    out.push({ label: t('{kind} window net', { kind: lanePhrase(lane.kind) }), text: Number.isFinite(v) ? `${short ? '≈' : ''}${signedAmount(v)}` : '–', color: leanColor(v) });
  }
  if (cursor && lanes.length) {
    // `time`: the end of the pointer's column, whose last value is what is read.
    out.push({ text: clock(cursor.time, true), color: 'muted', rule: true });
    for (const lane of lanes) {
      const at = lane.last[cursor.column], held = at !== undefined && Number.isFinite(at), base = w.rebase ? 0 : lane.before ?? 0;
      const v = held ? at - base : Number.NaN;
      out.push({ label: t('{kind} net to cursor', { kind: lanePhrase(lane.kind) }), text: held ? `${short ? '≈' : ''}${signedAmount(v)}` : '–', color: leanColor(v) });
    }
    // Drawn as running totals (the baseline off), the box says where each line stands there too: the total since the history held began.
    if (!w.rebase) for (const lane of lanes) {
      const at = lane.last[cursor.column], v = at !== undefined && Number.isFinite(at) ? at : Number.NaN;
      out.push({ label: t('{kind} running CVD', { kind: lanePhrase(lane.kind) }), text: Number.isFinite(v) ? signedAmount(v) : '–', color: leanColor(v) });
    }
  }
  lanes.forEach((lane, i) => {
    const f = laneFigures(lane);
    if (i === 0) out.push({ text: w.rankHead, color: 'muted', rule: true });
    if (!w.same) out.push({ label: t('{kind} net', { kind: lanePhrase(lane.kind) }), text: signedAmount(f.delta), color: leanColor(f.delta) });
    out.push({ label: t('{kind} buys / sells', { kind: lanePhrase(lane.kind) }), text: `${plainAmount(f.buy)} / ${plainAmount(f.sell)}` });
  });
  return out;
}
/** The share line of a box: the row's share of the volume over the ranking window and what it traded. */
const shareBox = (share: number, traded: number): InfoLine => ({ label: t('Share / traded'), text: `${(share * 100).toFixed(share < 0.1 ? 1 : 0)}% · ${plainAmount(traded)}` });

/** Lines under a hairline of their own. */
const setApart = (lines: readonly InfoLine[]): InfoLine[] => lines.map((line, i) => i === 0 ? { ...line, rule: true } : line);

/** The box under the pointer on a venue row; `lit`: what is said of its orders on the map (cvd/row-note.ts). */
export function rowHover(row: FamilyRow, w: FlowWindows, cursor: FlowCursor | null, lit: readonly InfoLine[] = []): InfoLine[] {
  const out = laneBox({ text: `${venueLabel(row.key)} · #${row.rank}`, bold: true }, row.lanes, w, cursor);
  out.push(shareBox(row.share, row.coins?.gross ?? row.gross));
  if (row.quiet) out.push({ text: t('No trades in the last five completed minutes.'), color: 'muted', wrap: true });
  out.push(...setApart(lit));
  return out;
}

/**
 * The box under the pointer on a row of the By size view: as an exchange's, then the bars it is read from, and how many of them hold no order
 * sizes (where the lines break, and which the figures leave out: ≈). `lit`: what is said of the row's orders on the map (cvd/row-note.ts), in
 * place of the bars it is read from.
 */
export function sizeRowHover(row: SizeRow, w: FlowWindows, cursor: FlowCursor | null, tfMs: number, lit: readonly InfoLine[] = []): InfoLine[] {
  const out = laneBox({ text: t('Orders {band}', { band: row.label }), bold: true }, row.lanes, w, cursor, row.unknown > 0);
  if (row.lanes.length) out.push(shareBox(row.share, row.coins?.gross ?? row.gross));
  if (lit.length) out.push(...setApart(lit));
  else out.push({ text: tn(Math.round(tfMs / 60_000), 'Read from bars of {n} minute: order sizes are kept a minute at a time.', 'Read from bars of {n} minutes: order sizes are kept a minute at a time.'), color: 'muted', wrap: true });
  if (row.unknown > 0) out.push({ text: tn(row.unknown, '{n} bar in this window holds no order sizes: the lines break there, and the figures (≈) leave it out.', '{n} bars in this window hold no order sizes: the lines break there, and the figures (≈) leave them out.'), color: 'muted', wrap: true });
  return out;
}

/**
 * The box on the aggregate row. When spot and perpetual markets are moving opposite ways by a wide margin it says so: that is the
 * pattern worth a second look (one kind of market is being hit while the other is being lifted).
 */
export function aggregateHover(model: CvdModel, w: FlowWindows, cursor: FlowCursor | null): InfoLine[] {
  const out = laneBox({ text: t('All venues'), bold: true }, [model.spot, model.perp].filter((l): l is LaneLine => l !== null), w, cursor);
  // Judged on the dollars in either units (the lanes' own figures).
  const note = divergence(model);
  if (note) out.push({ text: t('{span}: {note}', { span: w.rank, note }), wrap: true, rule: true });
  if (model.hidden > 0) out.push({ text: t('{n} more venues have traded but are not shown.', { n: model.hidden }), color: 'muted', wrap: true });
  return out;
}

/** Spot and perpetual moving apart over the ranking window: both sides big and of opposite sign. Null when they do not. */
export function divergence(model: CvdModel, minUsd = scaledUsd(2_000_000)): string | null {
  const spot = model.spot?.delta ?? 0, perp = model.perp?.delta ?? 0;
  if (Math.abs(spot) < minUsd || Math.abs(perp) < minUsd || Math.sign(spot) === Math.sign(perp)) return null;
  return spot > 0 ? t('Spot is being bought while perpetuals are being sold.') : t('Spot is being sold while perpetuals are being bought.');
}
