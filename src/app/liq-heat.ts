/**
 * The liquidation levels' history as a heat map on the main pane (the Layer menu's Liquidations, 2026-12-18): each snapshot of the history
 * (liq-history.ts) drawn over the time it stood, its buckets placed on the price from the snapshot's own mark, longs below and shorts above,
 * under the same candles, zoom and crosshair as the order book's heatmap. Descriptive only: it shows where the levels stood, never what
 * became of them. Designed with two advisers over two rounds (HyperLiquidMap notes, levels-full-resolution-2026-12-17.md):
 *
 * - Price: a bucket's dollars are spread evenly over its price span (its mass kept), and a cell is shaded by its dollars per `REF_PCT` of
 *   the mark, so the outer buckets, ten times wider, compare with the inner ones and a zoom changes no strength. Coarser cells sum first.
 * - Time: a row stands from its `asOf` to the next row, at most `capMs` (three times the series' cadence); a longer gap stays blank. The
 *   newest row stands to now, hatched faintly. A column holds the time-weighted mean of the rows over it.
 * - Scales (the Levels control's): Balanced and Steps on one scale over the window, both sides pooled, every cell counted (so time-weighted);
 *   Balanced's full strength at the 99.5th percentile, not the largest cell, so one outsized level does not dim the rest (settings design,
 *   2026-12-18: Astra 6.3, Neon and Fable over three rounds, HyperLiquidMap notes). Local measures each bucket against its own snapshot's
 *   neighbours within ±0.5 %, widened to four neighbours either way where the buckets are coarse (`LOCAL_WIDEN`).
 * - Units: in coins (the page's USD/Coin switch) a bucket's amount is its dollars over its own price (a level's dollars are its size times
 *   its liquidation or trigger price), before any percentile, so the shades, the key and the pointer agree.
 * - Sides are never blended: a cell shows the side with more of it.
 */
import type { LiqRow } from './liq-rows.ts';
import { LANE_FLOOR, STEP_RATIO, STEP_SHADES, heatOver, localStrengths, stepStrength, type LaneShading, type LocalWiden, type ShadeRow } from './liq-math.ts';

/** The reference width a cell's dollars are shaded at, in percent of the mark: the history's fine bucket (history.rs `FINE_PCT`). */
export const REF_PCT = 1 / 32;
/** The longest a row stands with no row after it, as a multiple of the series' cadence. */
export const HOLD_CADENCES = 3;
/** Local's neighbourhood here: at least four buckets either way, at most ±1.5 % (beyond 5 % the buckets are 5/16 % wide). */
export const LOCAL_WIDEN: LocalWiden = { each: 4, most: 0.015 };
/** The share of cells under Balanced's full strength: the rest reach it too (the key says "and more"). */
export const TOP_SHARE = 0.995;

/** The two sides' colours: what closes a long sells (the falling colour), what closes a short buys, whatever the kind and wherever it stands. */
export const sideColours = (p: { candleUp: string; candleDown: string }): { long: string; short: string } => ({ long: p.candleDown, short: p.candleUp });

/**
 * The key's two ramps (Astra 6.3's, the three advisers agreeing, 2026-12-18): one per side, each from faint to full in its own colour, on one
 * set of amounts, drawn through the shading's own strengths and the Contrast curve (not the opacity). A red-to-green bar would read as a
 * scale with a zero in the middle, which this is not. Steps draws its six shades as blocks.
 */
export function rampBackground(colour: string, shading: LaneShading, lut: Uint8Array): string {
  const pc = (strength: number): string => `${(lut[Math.round(Math.min(1, strength) * 255)]! / 255 * 100).toFixed(1)}%`;
  const mix = (strength: number): string => `color-mix(in srgb, ${colour} ${pc(strength)}, transparent)`;
  if (shading === 'steps') {
    const n = STEP_SHADES.length, stops = STEP_SHADES.map((s, i) => `${mix(s)} ${(i / n * 100).toFixed(2)}% ${((i + 1) / n * 100).toFixed(2)}%`);
    return `linear-gradient(to right, ${stops.join(', ')})`;
  }
  const stops = Array.from({ length: 9 }, (_, i) => `${mix(0.04 + 0.84 * i / 8)} ${(i / 8 * 100).toFixed(1)}%`);
  return `linear-gradient(to right, ${stops.join(', ')})`;
}

/**
 * Whether a reading's side (`HeatReading.side`: 'long' below the mark, 'short' above) is the longs' levels. Liquidations and stops: yes
 * below. Take profits alone are held swapped (liq-levels.ts `takeProfits`): below the mark stand the shorts' (buys), above the longs' (sells).
 */
export const ofLongs = (side: 'long' | 'short', takesAlone: boolean): boolean => (side === 'long') !== takesAlone;

/** The strongest a cell is drawn (`heatStrengths`' top), as an opacity byte. */
const TOP_BYTE = Math.round(0.88 * 255);
/**
 * The layer's own Contrast (Karl, 2026-12-18: "I can't move the liquidation heatmap scaler"; its own value so the order book's cannot empty
 * it): -100 to 100, as drawn in the middle, the thumb resting there (the order book's rests at 50). Each cell's opacity is bent by a power,
 * the strongest cells as they are (0.88 x (a / 0.88)^g): 1/2 at the right end (the small levels come up), 4 at the left (only the largest
 * stay; a half-strength cell at 6 %), two of the three advisers' choice over Fable's 8 (round 3).
 */
export const LIQ_CONTRAST = { min: -100, max: 100, neutral: 0 } as const;
export const contrastBend = (c: number): number => c >= 0 ? 2 ** (-c / 100) : 4 ** (-c / 100);
export function contrastLut(contrast: number): Uint8Array {
  const g = contrastBend(contrast), lut = new Uint8Array(256);
  for (let k = 1; k < 256; k++) lut[k] = k >= TOP_BYTE ? k : Math.round(TOP_BYTE * Math.pow(k / TOP_BYTE, g));
  return lut;
}

export interface HeatInput {
  /** The rows in force over the window, any order. */
  rows: readonly LiqRow[];
  /** The buckets' upper edges, percent of the mark. */
  edges: readonly number[];
  /** The longest a row stands before the next. */
  capMs: number;
  t0: number; t1: number; p0: number; p1: number;
  /** The grid: columns across, cells down (the first cell at `p1`). */
  cols: number; cells: number;
  now: number;
  /** Times before this are closed to the visitor: nothing is drawn there. */
  closedBefore?: number | null;
  /** Amounts in coins (each bucket's dollars over its own price), else dollars. */
  coins?: boolean;
  /**
   * Compare across: Each moment. Each snapshot is drawn against its own largest level (`momentWeights`), before its time in a column is
   * weighed, so a cell holds a share of that moment's largest (0 to 1), not an amount; levels under the Lanes' floor in dollars are left out.
   */
  perMoment?: boolean;
  /** Under Each moment, the other PnL group's rows: its snapshot of the same time counts in the moment's largest, so both share it. */
  momentWith?: readonly LiqRow[] | null;
  /** Side scale: Each side. The longs and the shorts each on their own scale (`heatStrengths`), and under Each moment their own largest. */
  eachSide?: boolean;
  /** Next snapshot's `asOf` after the viewport when known (from look-ahead): prevents treating the last in-view row as the live tail during an outage. */
  nextAsOf?: number | null;
  /** When only one array side is drawn, drop the hidden side before Each-moment normalization and grid spreading. */
  keptSide?: 'long' | 'short' | null;
}

export interface HeatGrid {
  cols: number; cells: number; t0: number; t1: number; p0: number; p1: number;
  /** Amount (dollars, or coins: `HeatInput.coins`) per `REF_PCT` of the mark, by column then cell (`c * cells + j`). */
  long: Float32Array; short: Float32Array;
  /** The rows by `asOf`, their active time intervals, and for each column the one that stood longest there (-1: none). */
  rows: LiqRow[]; rowAt: Int32Array;
  spans: { from: number; to: number; held: boolean }[];
  closedBefore: number;
  now: number;
  /** Per column, its share of time in force (0: a gap). */
  cover: Float32Array;
  /** Where the newest row stands to now: from its `asOf` to `heldTo` (null: not in the window). */
  heldFrom: number | null;
  heldTo: number | null;
}

/** A row's buckets: their price spans, dollars and amount (dollars, or coins at the bucket's own price), each side apart. */
export interface Bucket { lo: number; hi: number; usd: number; amt: number; mid: number }
export function bucketsOf(row: LiqRow, edges: readonly number[], side: 'long' | 'short', coins = false): Bucket[] {
  const cum = row[side], out: Bucket[] = [], mark = row.mark;
  let before = 0;
  for (let i = 0; i < edges.length; i++) {
    const total = cum[i] ?? before, usd = Math.max(0, total - before);
    before = total;
    const a = i ? edges[i - 1]! / 100 : 0, b = edges[i]! / 100;
    const lo = side === 'long' ? mark * (1 - b) : mark * (1 + a), hi = side === 'long' ? mark * (1 - a) : mark * (1 + b);
    const mid = (lo + hi) / 2;
    out.push({ lo, hi, usd, amt: coins ? (mid > 0 ? usd / mid : 0) : usd, mid });
  }
  return out;
}

/**
 * Adds `weight` × each bucket's density into `into` (cells from `p1` down), the dollars spread evenly over its span; `value` turns a bucket
 * into what is added (its dollars, or for Local its strength, which is then not spread but held over the cells it covers).
 */
function spread(into: Float32Array, at: number, buckets: readonly Bucket[], g: { p0: number; p1: number; cells: number }, mark: number, weight: number, strengths?: Float64Array): void {
  const dp = (g.p1 - g.p0) / g.cells;
  if (!(dp > 0) || !(mark > 0)) return;
  // Dollars per reference width: a cell's mass over its span in reference widths of this row's mark.
  const perRef = (REF_PCT / 100) * mark / dp;
  for (let i = 0; i < buckets.length; i++) {
    const b = buckets[i]!, span = b.hi - b.lo;
    if (!(span > 0) || b.hi <= g.p0 || b.lo >= g.p1) continue;
    const s = strengths ? strengths[i]! : 0;
    if (strengths ? !(s > 0) : !(b.amt > 0)) continue;
    const jTop = Math.max(0, Math.floor((g.p1 - b.hi) / dp)), jBottom = Math.min(g.cells - 1, Math.floor((g.p1 - b.lo) / dp));
    for (let j = jTop; j <= jBottom; j++) {
      const cHi = g.p1 - j * dp, cLo = cHi - dp, overlap = Math.min(cHi, b.hi) - Math.max(cLo, b.lo);
      if (overlap <= 0) continue;
      // Local: the strongest bucket over the cell holds it (strengths are not dollars and are not added up).
      if (strengths) { const k = at + j; into[k] = Math.max(into[k]!, s * weight); }
      else into[at + j] += weight * b.amt * (overlap / span) * perRef;
    }
  }
}

/**
 * Each moment's weights (`HeatInput.perMoment`): one over the snapshot's largest level per reference width, so that level draws as 1, over
 * both sides or each (`eachSide`), the other PnL group's snapshot of the same time counted in (`partner`). Levels under the Lanes' floor in
 * dollars per reference width are left out of the snapshot first, as the floor would leave them undrawn.
 */
function momentWeights(row: LiqRow, bl: Bucket[], bs: Bucket[], partner: LiqRow | null, input: HeatInput): { long: number; short: number } {
  const largest = (buckets: Bucket[], mark: number, keep: boolean): number => {
    const ref = (REF_PCT / 100) * mark;
    let m = 0;
    for (const b of buckets) {
      const span = b.hi - b.lo;
      if (!(span > 0) || !(b.amt > 0)) continue;
      if (b.usd * ref / span < LANE_FLOOR) { if (keep) b.amt = 0; continue; }
      const d = b.amt * ref / span;
      if (d > m) m = d;
    }
    return m;
  };
  const wantL = input.keptSide !== 'short', wantS = input.keptSide !== 'long';
  let long = wantL ? largest(bl, row.mark, true) : 0, short = wantS ? largest(bs, row.mark, true) : 0;
  if (partner && partner.mark > 0) {
    if (wantL) long = Math.max(long, largest(bucketsOf(partner, input.edges, 'long', input.coins), partner.mark, false));
    if (wantS) short = Math.max(short, largest(bucketsOf(partner, input.edges, 'short', input.coins), partner.mark, false));
  }
  if (!input.eachSide) long = short = Math.max(long, short);
  return { long: wantL && long > 0 ? 1 / long : 0, short: wantS && short > 0 ? 1 / short : 0 };
}

/** Each row's stretch: from its `asOf` to the next row, at most `capMs`; the true live tail to `now`, capped at `capMs` past its fetch time. */
export function stretches(rows: readonly LiqRow[], capMs: number, now: number, nextAsOf: number | null = null): { from: number; to: number; held: boolean }[] {
  return rows.map((r, k) => {
    const next = rows[k + 1];
    if (next) return { from: r.asOf, to: Math.min(next.asOf, r.asOf + capMs), held: false };
    if (nextAsOf !== null && Number.isFinite(nextAsOf) && nextAsOf > r.asOf) {
      return { from: r.asOf, to: Math.min(nextAsOf, r.asOf + capMs), held: false };
    }
    const tailAnchor = Number.isFinite(r.fetchedAt) ? Math.max(r.asOf, r.fetchedAt) : r.asOf;
    const capTo = capMs > 0 ? tailAnchor + capMs : Infinity;
    return { from: r.asOf, to: Math.max(r.asOf, Math.min(now, capTo)), held: true };
  });
}

/** The grid of dollars per reference width over the window (see the module's note). */
export function heatGrid(input: HeatInput): HeatGrid {
  const { cols, cells, t0, t1, now } = input;
  // Sort by asOf (tie-break by latest fetch) and keep the latest fetch when two snapshots share an exact asOf.
  const sorted = [...input.rows].filter(r => Number.isFinite(r.asOf) && r.mark > 0).sort((a, b) => a.asOf - b.asOf || a.fetchedAt - b.fetchedAt);
  const rows: LiqRow[] = [];
  for (const r of sorted) {
    const prev = rows[rows.length - 1];
    if (prev && prev.asOf === r.asOf) rows[rows.length - 1] = r; else rows.push(r);
  }
  const long = new Float32Array(cols * cells), short = new Float32Array(cols * cells), cover = new Float32Array(cols), rowAt = new Int32Array(cols).fill(-1);
  const best = new Float32Array(cols);
  const closed = input.closedBefore ?? -Infinity;
  const spans = stretches(rows, input.capMs, now, input.nextAsOf ?? null);
  const grid: HeatGrid = { cols, cells, t0, t1, p0: input.p0, p1: input.p1, long, short, rows, rowAt, spans, closedBefore: closed, now, cover, heldFrom: null, heldTo: null };
  if (!(t1 > t0) || cols <= 0 || cells <= 0) return grid;
  const dt = (t1 - t0) / cols;
  const scratchL = new Float32Array(cells), scratchS = new Float32Array(cells);
  const partners = input.perMoment && input.momentWith?.length ? new Map(input.momentWith.map(r => [r.asOf, r])) : null;
  const wantL = input.keptSide !== 'short', wantS = input.keptSide !== 'long';
  rows.forEach((row, k) => {
    const s = spans[k]!, from = Math.max(s.from, closed, t0), to = Math.min(s.to, now, t1);
    if (!(to > from)) return;
    if (s.held) { grid.heldFrom = Math.max(s.from, closed); grid.heldTo = Math.min(s.to, now); }
    scratchL.fill(0); scratchS.fill(0);
    const bl = wantL ? bucketsOf(row, input.edges, 'long', input.coins) : [], bs = wantS ? bucketsOf(row, input.edges, 'short', input.coins) : [];
    const w = input.perMoment ? momentWeights(row, bl, bs, partners?.get(row.asOf) ?? null, input) : { long: wantL ? 1 : 0, short: wantS ? 1 : 0 };
    if (wantL && w.long > 0) spread(scratchL, 0, bl, input, row.mark, w.long);
    if (wantS && w.short > 0) spread(scratchS, 0, bs, input, row.mark, w.short);
    const c0 = Math.max(0, Math.floor((from - t0) / dt)), c1 = Math.min(cols - 1, Math.ceil((to - t0) / dt) - 1);
    for (let c = c0; c <= c1; c++) {
      const a = t0 + c * dt, w = (Math.min(to, a + dt) - Math.max(from, a)) / dt;
      if (!(w > 0)) continue;
      cover[c] += w;
      if (w > best[c]!) { best[c] = w; rowAt[c] = k; }
      const at = c * cells;
      for (let j = 0; j < cells; j++) { long[at + j] += w * scratchL[j]!; short[at + j] += w * scratchS[j]!; }
    }
  });
  // The mean over the time in force: a column half in a gap shows what stood in its other half.
  for (let c = 0; c < cols; c++) {
    const w = cover[c]!;
    if (!(w > 0) || w === 1) continue;
    const at = c * cells;
    for (let j = 0; j < cells; j++) { long[at + j] /= w; short[at + j] /= w; }
  }
  return grid;
}

/** The log histogram's bins: 2,048 over 1e-2 to 1e14, each 1.8 % of a value wide. */
const BINS = 2048, LO = -2, HI = 14;
const binOf = (v: number): number => { const b = Math.floor((Math.log10(v) - LO) / (HI - LO) * BINS); return b < 0 ? 0 : b >= BINS ? BINS - 1 : b; };
const binMiddle = (b: number): number => 10 ** (LO + (b + 0.5) / BINS * (HI - LO));

/** The median and the largest of the positive values (both sides pooled), from a histogram of their logs: no sort on a pan. `top` is the largest. */
export function medianAndTop(...arrays: Float32Array[]): { med: number; top: number } {
  const counts = new Uint32Array(BINS);
  let n = 0, top = 0;
  for (const a of arrays) for (let i = 0; i < a.length; i++) { const v = a[i]!; if (!(v > 0)) continue; n++; if (v > top) top = v; counts[binOf(v)]++; }
  return fromCounts(counts, n, top);
}
function fromCounts(counts: Uint32Array, n: number, top: number): { med: number; top: number } {
  if (!n) return { med: 0, top: 0 };
  // The upper median, as `laneHeat` takes it: the bin holding the (n >> 1)th value, read at its middle.
  return { med: Math.min(top, binMiddle(rankBin(counts, n >> 1))), top };
}
/** The bin holding the value of rank `rank` (from 0, the smallest first). */
function rankBin(counts: Uint32Array, rank: number): number {
  let seen = 0, b = 0;
  for (; b < BINS; b++) { seen += counts[b]!; if (seen > rank) break; }
  return Math.min(b, BINS - 1);
}
/** The value at `TOP_SHARE` of the cells (the largest where there are too few for a share to mean anything). */
function shareTop(counts: Uint32Array, n: number, max: number): number {
  if (n < 200) return max;
  return Math.min(max, binMiddle(rankBin(counts, Math.floor(n * TOP_SHARE))));
}

/**
 * Local's strengths of one row's buckets (each side against its own neighbours within ±0.5 %, at reference widths so the wide outer
 * buckets compare), kept by row while the median they were measured against stays within the same 12 % step: a pan reuses them.
 */
const localKept = new WeakMap<LiqRow, { medStep: number; coins: boolean; long: Float64Array; short: Float64Array }>();
function localOf(row: LiqRow, edges: readonly number[], bl: readonly Bucket[], bs: readonly Bucket[], med: number, coins: boolean): { long: Float64Array; short: Float64Array } {
  const medStep = Math.round(Math.log10(med) * 20), kept = localKept.get(row);
  if (kept && kept.medStep === medStep && kept.coins === coins && kept.long.length === edges.length) return kept;
  const width = (b: Bucket): number => (b.hi - b.lo) / row.mark * 100 / REF_PCT;
  const shade: ShadeRow[] = bl.map(b => ({ p: b.mid, long: b.amt / width(b), short: 0 })).concat(bs.map(b => ({ p: b.mid, long: 0, short: b.amt / width(b) })));
  const st = localStrengths(shade, 10 ** (medStep / 20), LOCAL_WIDEN);
  const made = { medStep, coins, long: st.long.slice(0, bl.length), short: st.short.slice(bl.length) };
  localKept.set(row, made);
  return made;
}

/**
 * Each cell's strength (0 to 0.88) and side (1 longs, 2 shorts, 0 none) under `shading`. Local needs the rows themselves (`input`): each
 * bucket against its own snapshot's neighbours, then held over the time it stood. Balanced and Steps read their rule from a table by the
 * cell's log bin (the rule depends on the amount alone), so a redraw takes one logarithm a cell. With the scale they were drawn on: the
 * median, Balanced's full strength (`top`, the 99.5th percentile), the largest cell (`max`) and the least amount coloured (`floor`).
 * `held` (Colour range: Hold) draws Balanced and Steps on a scale taken earlier instead, so a shade keeps its amount as the chart moves;
 * Local, which has no range, ignores it. `pool` (the other of +PnL and −PnL, the same view and grid) adds its cells to the scale alone: the
 * two groups share one, so a shade is the same amount in both and a flip between them moves nothing in the key. Local ignores it too.
 * Side scale: Each side (`input.eachSide`) gives the shorts a scale of their own (`short`; the fields above are the longs'), a cell lit by
 * the side stronger on its own scale. Under Each moment (`input.perMoment`) the cells are shares of each moment's largest: no floor applies
 * (the floor was taken in dollars before) and nothing is held.
 */
export interface HeatScaleUsed {
  med: number; top: number; max: number; floor: number;
  /** Each side: the shorts' own median, full strength and largest cell. */
  short?: { med: number; top: number; max: number } | null;
}
/** Whether a fitted or held scale has at least one usable side (handles shorts-only windows under Each side). */
export const usableHeatScale = (scale: HeatScaleUsed | null | undefined, each: boolean): boolean =>
  !!scale && (each ? (scale.med > 0 || (scale.short?.med ?? 0) > 0) : scale.med > 0);

export function heatStrengths(grid: HeatGrid, shading: LaneShading, input: HeatInput, held?: HeatScaleUsed | null, pool?: HeatGrid | null): { alpha: Float32Array; side: Uint8Array; heldApplied: boolean } & HeatScaleUsed {
  const n = grid.cols * grid.cells, alpha = new Float32Array(n), side = new Uint8Array(n), bins = new Uint16Array(n), each = !!input.eachSide && shading !== 'local';
  const countsL = new Uint32Array(BINS), countsS = each ? new Uint32Array(BINS) : countsL, binsS = each ? new Uint16Array(n) : bins;
  let nL = 0, nS = 0, topL = 0, topS = 0;
  const add = (l: number, s: number): void => {
    if (l > 0) { nL++; countsL[binOf(l)]++; if (l > topL) topL = l; }
    if (s > 0) { nS++; countsS[binOf(s)]++; if (s > topS) topS = s; }
  };
  for (let i = 0; i < n; i++) {
    const l = grid.long[i]!, s = grid.short[i]!;
    add(l, s);
    if (l <= 0 && s <= 0) continue;
    if (each) { if (l > 0) bins[i] = binOf(l); if (s > 0) binsS[i] = binOf(s); side[i] = l > 0 ? 1 : 2; continue; }
    side[i] = l >= s ? 1 : 2;
    bins[i] = binOf(l >= s ? l : s);
  }
  if (pool && shading !== 'local' && pool.long.length === n) for (let i = 0; i < n; i++) add(pool.long[i]!, pool.short[i]!);
  const fitOf = (counts: Uint32Array, k: number, top: number): { med: number; top: number; max: number } => ({ med: fromCounts(counts, k, top).med, top: shareTop(counts, k, top), max: top });
  const longFit = each ? fitOf(countsL, nL, topL) : fitOf(countsL, nL + nS, Math.max(topL, topS)), max = each ? topL : Math.max(topL, topS), med = longFit.med;
  // The Lanes' floor in dollars; in coins its worth at the newest snapshot's mark; none under Each moment (taken in dollars before).
  const newest = grid.rows[grid.rows.length - 1]?.mark ?? 0, floor = input.perMoment ? 0 : input.coins ? (newest > 0 ? LANE_FLOOR / newest : 0) : LANE_FLOOR;
  const fit: HeatScaleUsed = { ...longFit, floor, short: each ? fitOf(countsS, nS, topS) : null };
  const heldApplied = !!held && shading !== 'local' && !input.perMoment && !!held.short === each && usableHeatScale(held, each);
  const used = heldApplied ? held : fit;
  const out: HeatScaleUsed = { med: used.med, top: used.top, max: used.max, floor: used.floor, short: used.short ?? null };
  if (!usableHeatScale(out, each)) return { ...out, alpha, side, heldApplied: false };
  if (shading !== 'local') {
    const tableOf = (u: { med: number; top: number; max: number }, seen: number): Float32Array => {
      const table = new Float32Array(BINS);
      if (!(u.med > 0)) return table;
      const rule = shading === 'steps' ? (v: number) => stepStrength(v, u.med) : heatOver(u.med, u.top, out.floor);
      for (let b = 0; b < BINS; b++) table[b] = rule(Math.min(Math.max(seen, u.max), binMiddle(b)));
      return table;
    };
    const tableL = tableOf(out, max);
    if (!each) { for (let i = 0; i < n; i++) if (side[i]) alpha[i] = tableL[bins[i]!]!; return { ...out, alpha, side, heldApplied }; }
    const tableS = tableOf(out.short!, topS);
    for (let i = 0; i < n; i++) {
      if (!side[i]) continue;
      const a = grid.long[i]! > 0 ? tableL[bins[i]!]! : 0, b = grid.short[i]! > 0 ? tableS[binsS[i]!]! : 0;
      side[i] = a >= b && grid.long[i]! > 0 ? 1 : 2; alpha[i] = a >= b ? a : b;
    }
    return { ...out, alpha, side, heldApplied };
  }
  // Local: the strongest bucket over a cell holds it, and a column holds the time-weighted mean of its rows'.
  const sL = new Float32Array(n), sS = new Float32Array(n), dt = (grid.t1 - grid.t0) / grid.cols, spans = grid.spans ?? stretches(grid.rows, input.capMs, input.now, input.nextAsOf ?? null);
  const closed = input.closedBefore ?? -Infinity, scratchL = new Float32Array(grid.cells), scratchS = new Float32Array(grid.cells);
  grid.rows.forEach((row, k) => {
    const s = spans[k]!, from = Math.max(s.from, closed, grid.t0), to = Math.min(s.to, input.now, grid.t1);
    if (!(to > from)) return;
    const bl = bucketsOf(row, input.edges, 'long', input.coins), bs = bucketsOf(row, input.edges, 'short', input.coins), st = localOf(row, input.edges, bl, bs, med, !!input.coins);
    scratchL.fill(0); scratchS.fill(0);
    spread(scratchL, 0, bl, grid, row.mark, 1, st.long);
    spread(scratchS, 0, bs, grid, row.mark, 1, st.short);
    const c0 = Math.max(0, Math.floor((from - grid.t0) / dt)), c1 = Math.min(grid.cols - 1, Math.ceil((to - grid.t0) / dt) - 1);
    for (let c = c0; c <= c1; c++) {
      const a = grid.t0 + c * dt, w = (Math.min(to, a + dt) - Math.max(from, a)) / dt, cw = grid.cover[c]!;
      if (!(w > 0) || !(cw > 0)) continue;
      const at = c * grid.cells;
      for (let j = 0; j < grid.cells; j++) { sL[at + j] += w / cw * scratchL[j]!; sS[at + j] += w / cw * scratchS[j]!; }
    }
  });
  for (let i = 0; i < n; i++) alpha[i] = side[i] === 1 ? sL[i]! : side[i] === 2 ? sS[i]! : 0;
  return { ...out, alpha, side, heldApplied: false };
}

/**
 * The least amount (per `REF_PCT` of the mark) still drawn after the Contrast curve (`lut`), for the key's "drawn from": under Balanced and
 * Steps the strength depends on the amount alone. Null under Local (it lights by neighbours, not by amount) or with nothing drawn.
 */
export function drawnFrom(shading: LaneShading, scale: HeatScaleUsed, lut: Uint8Array): number | null {
  if (shading === 'local' || !(scale.med > 0)) return null;
  const rule = shading === 'steps' ? (u: number) => stepStrength(u, scale.med) : heatOver(scale.med, scale.top, scale.floor);
  for (let b = 0; b < BINS; b++) {
    const u = binMiddle(b), a = rule(Math.min(scale.max, u));
    if (a > 0 && lut[Math.round(Math.min(1, a) * 255)]! > 0) return u;
  }
  return null;
}
/** Steps' amounts at each shade's start (the first, a ninth of the median, is where anything is drawn). */
export const stepAmounts = (med: number): number[] => [med / 9, ...STEP_SHADES.slice(1).map((_, i) => med * STEP_RATIO ** i)];

/** What the pointer reads at (`t`, `price`): the row standing there and its bucket at that price, or null. */
export interface HeatReading {
  row: LiqRow; side: 'long' | 'short'; pct: number;
  /** The bucket's amount, and all between it and the mark (itself included), in dollars or coins (`heatReading`'s `coins`). */
  bucket: number; toMark: number;
  /** All of the other side as far from the mark. */
  other: number;
}
export function heatReading(grid: HeatGrid, edges: readonly number[], t: number, price: number, coins = false): HeatReading | null {
  if (!(grid.t1 > grid.t0) || t < grid.t0 || t >= grid.t1) return null;
  let k = -1;
  if (grid.spans && grid.spans.length === grid.rows.length) {
    if (t < grid.closedBefore || t > grid.now) return null;
    // Binary search for the last row with from <= t, then verify t falls inside its active interval.
    let lo = 0, hi = grid.spans.length - 1, cand = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (grid.spans[mid]!.from <= t) { cand = mid; lo = mid + 1; } else hi = mid - 1;
    }
    if (cand >= 0) {
      const s = grid.spans[cand]!;
      const end = Math.min(s.to, grid.now);
      if (t >= Math.max(s.from, grid.closedBefore) && (t < end || (s.held && t <= end))) k = cand;
    }
  } else {
    const c = Math.floor((t - grid.t0) / (grid.t1 - grid.t0) * grid.cols);
    k = grid.rowAt[c] ?? -1;
  }
  const row = grid.rows[k];
  if (!row || !(row.mark > 0)) return null;
  const side = price < row.mark ? 'long' : 'short', pct = Math.abs(price / row.mark - 1) * 100;
  let i = 0;
  while (i < edges.length && edges[i]! < pct) i++;
  if (i >= edges.length) return null;
  const pctNow = price / row.mark * 100 - 100;
  if (coins) {
    // In coins each bucket at its own price: the bucket, and everything from the mark to it, on each side.
    const mine = bucketsOf(row, edges, side, true), theirs = bucketsOf(row, edges, side === 'long' ? 'short' : 'long', true);
    let toMark = 0, other = 0;
    for (let k = 0; k <= i; k++) { toMark += mine[k]!.amt; other += theirs[k]!.amt; }
    return { row, side, pct: pctNow, bucket: mine[i]!.amt, toMark, other };
  }
  const cum = row[side], before = i ? cum[i - 1]! : 0, other = row[side === 'long' ? 'short' : 'long'][i]!;
  return { row, side, pct: pctNow, bucket: Math.max(0, cum[i]! - before), toMark: cum[i]!, other };
}
