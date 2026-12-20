/**
 * What each HyperTracker group of wallets opened and closed between successive snapshots (`CONTRACT-group-flows.md`): pure parsing, the
 * reader class (modelled on `HlSides` in hl-sides.ts), and the two pure summaries built on top of it ("Unusual for this group" and "Who
 * closed?").
 *
 * HyperTracker's open-position snapshots relabel wallets as price moves; these files count each wallet's own change of position under the
 * band it held in the earlier snapshot, so a move in price alone never looks like trading. BTC only, Plus only, and asked only while a view
 * that reads it is open.
 */
import { PNL_BANDS, SIZE_BANDS } from './hl-sides.ts';
import { isRefusal, linkedWebFetch, type LiqFetch } from './liq-history.ts';
import { liqLevelsUrl } from './liq-url.ts';

/** `[longOpened, longClosed, shortOpened, shortClosed]`, whole USD at `mark`. */
export type FlowCell = readonly [number, number, number, number];
export type FlowSplit = 'pnl' | 'size';
/** One snapshot pair: times (epoch ms), marks (USD, rounded to the cent), all wallets, eight PnL bands (most profit first), eight size bands (smallest first, or null). */
export interface FlowRow {
  fromAsOf: number;
  asOf: number;
  createdAt: number;
  fetchedAt: number;
  fromMark: number;
  mark: number;
  all: FlowCell;
  pnl: readonly FlowCell[];
  size: readonly FlowCell[] | null;
}
/** One 4-hour UTC block's summed flows, with total covered snapshot span `coveredMs`. */
export interface FlowRollupRow extends FlowRow {
  coveredMs: number;
}

const MIN = 60_000;
const HOUR = 3_600_000;
const DAY = 86_400_000;
/** Longest Range selection "Who closed?" reads (day files only); wider selections show no section and ask nothing. */
export const FLOW_MAX_DAYS = 14;
/** Newest snapshot older than this is treated as out of date for the 24-hour unusual summary. */
export const UNUSUAL_OLD_MS = 6 * HOUR;
/** Minimum share of a 24-hour window that must be covered for it to count. */
export const UNUSUAL_MIN_COVER = 0.8;
/** Minimum qualifying 24-hour rollup windows in the prior 28 days before a group's usual day is judged. */
export const UNUSUAL_MIN_WINDOWS = 60;
/** A group stands out from this many times its usual 24 hours (the button's lead, the panel's rows, the lanes' tags). */
export const UNUSUAL_TIMES = 2;
/** Minimum price move (0.3 %) before "Who closed?" attributes the move to longs or shorts closing. */
export const WHO_CLOSED_MOVE = 0.003;
/** Minimum share of a selection's ended time that must be covered by flow rows. */
export const WHO_CLOSED_MIN_COVER = 0.8;
/** Minimum 4-hour rollup rows in the 28 days before a selection before a group's usual closing pace is known. */
export const WHO_CLOSED_MIN_ROWS = 100;

/** Validation bounds for day-file pairs and 4-hour rollup coverage. */
const MAX_PAIR_MS = 3 * HOUR + MIN;
const ROLLUP_COVER_SLACK_MS = 1_000;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Re-ask clocks, failure retry wait, eviction grace window and bounded day cache — matching `HlSides`. */
const FRESH_EVERY_MS = 5 * 60_000;
const ROLLUP_EVERY_MS = 30 * 60_000;
const FAILED_WAIT_MS = 60_000;
const RECENT_ASK_MS = 10 * MIN;
const DAYS_KEPT = 64;

const CELL = ['longOpened', 'longClosed', 'shortOpened', 'shortClosed'] as const;
const PNL_IDS = PNL_BANDS.map(b => b.id);
const SIZE_IDS = SIZE_BANDS.map(b => b.id);

/** The service's group-flow files beside its levels file (`…/v1/btc/liquidations.json` → `…/v1/plus/btc/…`). */
export function flowUrls(levelsUrl: string): { index: string; day: (day: string) => string; rollup: string } | null {
  const m = /^(.*)\/v1\/([a-z0-9]+)\/liquidations\.json$/.exec(levelsUrl);
  if (!m) return null;
  const base = `${m[1]}/v1/plus/${m[2]}`;
  return { index: `${base}/group-flows.json`, day: day => `${base}/group-flows/${day}.json`, rollup: `${base}/group-flows-4h.json` };
}

/* --------------------------------------------------------------- parsing -- */

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const sameList = (raw: unknown, want: readonly (string | number)[]): boolean =>
  Array.isArray(raw) && raw.length === want.length && raw.every((v, i) => v === want[i]);

function cellOf(raw: unknown): FlowCell | null {
  if (!Array.isArray(raw) || raw.length !== 4) return null;
  const a = raw[0], b = raw[1], c = raw[2], d = raw[3];
  return isNum(a) && a >= 0 && isNum(b) && b >= 0 && isNum(c) && c >= 0 && isNum(d) && d >= 0 ? [a, b, c, d] : null;
}

function cellsOf(raw: unknown): FlowCell[] | null {
  if (!Array.isArray(raw) || raw.length !== 8) return null;
  const out: FlowCell[] = [];
  for (let i = 0; i < 8; i++) {
    const cell = cellOf(raw[i]);
    if (!cell) return null;
    out.push(cell);
  }
  return out;
}

function readBaseRow(raw: readonly unknown[]): FlowRow | null {
  const fromAsOf = raw[0], asOf = raw[1], createdAt = raw[2], fetchedAt = raw[3], fromMark = raw[4], mark = raw[5];
  if (!isNum(fromAsOf) || !isNum(asOf) || !isNum(createdAt) || !isNum(fetchedAt) || !isNum(fromMark) || !isNum(mark)) return null;
  if (!(asOf > fromAsOf) || !(fromMark > 0) || !(mark > 0)) return null;
  const all = cellOf(raw[6]), pnl = cellsOf(raw[7]), size = raw[8] === null ? null : cellsOf(raw[8]);
  if (!all || !pnl || (raw[8] !== null && !size)) return null;
  return { fromAsOf, asOf, createdAt, fetchedAt, fromMark, mark, all, pnl, size };
}

/** A day file's rows, checked field by field: malformed rows and pairs longer than 3 h + 1 min are dropped; a bad file is null. */
export function readFlowRows(raw: unknown, expectedDay?: string): FlowRow[] | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const file = raw as Record<string, unknown>;
  if (file.v !== 1 || file.coin !== 'BTC') return null;
  if (typeof file.day !== 'string' || !DAY_RE.test(file.day) || (expectedDay !== undefined && file.day !== expectedDay)) return null;
  if (!sameList(file.cell, CELL) || !sameList(file.pnl, PNL_IDS) || !sameList(file.size, SIZE_IDS) || !Array.isArray(file.rows)) return null;
  const rows: FlowRow[] = [];
  for (const entry of file.rows) {
    if (!Array.isArray(entry) || entry.length !== 9) continue;
    const row = readBaseRow(entry);
    if (row && row.asOf - row.fromAsOf <= MAX_PAIR_MS) rows.push(row);
  }
  return rows;
}

/** The 4-hour rollup's rows, checked field by field: malformed rows or rows with coveredMs > span + 1 s are dropped; a bad file is null. */
export function readFlowRollup(raw: unknown): FlowRollupRow[] | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const file = raw as Record<string, unknown>;
  if (file.v !== 1 || file.coin !== 'BTC' || file.hours !== 4 || !sameList(file.cell, CELL) || !sameList(file.pnl, PNL_IDS) || !sameList(file.size, SIZE_IDS) || !Array.isArray(file.rows)) return null;
  const rows: FlowRollupRow[] = [];
  for (const entry of file.rows) {
    if (!Array.isArray(entry) || entry.length !== 10) continue;
    const base = readBaseRow(entry), coveredMs = entry[9];
    if (!base || !isNum(coveredMs) || coveredMs < 0 || coveredMs > base.asOf - base.fromAsOf + ROLLUP_COVER_SLACK_MS) continue;
    rows.push({ ...base, coveredMs });
  }
  return rows;
}

/* ------------------------------------------------------------ arithmetic -- */

/** The eight bands in fixed display order: most profit first for PnL; largest first for size (files store size smallest first). */
export function flowBandOrder(split: FlowSplit): readonly { key: string; index: number }[] {
  return split === 'pnl'
    ? PNL_BANDS.map((b, index) => ({ key: `pnl${b.id}`, index }))
    : SIZE_BANDS.map((b, index) => ({ key: `size${b.id}`, index })).reverse();
}

/** Net buying of one cell in USD: `(longOpened - longClosed) - (shortOpened - shortClosed)`. Positive = buying, negative = selling. */
export const netBuying = (cell: FlowCell): number => (cell[0] - cell[1]) - (cell[2] - cell[3]);

function median(values: readonly number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >>> 1;
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

function dedupeSorted<T extends FlowRow>(rows: readonly T[]): T[] {
  if (!rows.length) return [];
  const sorted = [...rows].sort((a, b) => a.asOf - b.asOf || a.fromAsOf - b.fromAsOf || a.fetchedAt - b.fetchedAt);
  const out: T[] = [];
  for (const r of sorted) {
    const prev = out[out.length - 1];
    if (prev && prev.fromAsOf === r.fromAsOf && prev.asOf === r.asOf) out[out.length - 1] = r;
    else out.push(r);
  }
  return out;
}

export interface UnusualBand {
  /** Band key (`pnl8`..`pnl15`, `size7`..`size16`), passed to `hlName`/`hlTag`. */
  key: string;
  /** Net buying in USD over the last 24 hours (positive = buying, negative = selling). */
  net: number;
  /** Same in coins: each row's USD over its own mark, then summed. */
  netCoin: number;
  /** Median coverage-normalised `|net| * DAY / wCovered` over qualifying 24-hour windows of the prior 28 days, or null when fewer than 60 exist. */
  usual: number | null;
  /** `(|net| * DAY / winCoveredMs) / usual`, or null when `usual` is null or 0. */
  times: number | null;
}

export type UnusualResult =
  | { status: 'empty' }
  | { status: 'old'; asOf: number }
  /** `covered`: the share of the 24 hours held; `back`: when enough of them should be, if no snapshot is missed from here on. */
  | { status: 'incomplete'; asOf: number; covered: number; back: number }
  | { status: 'no-history'; asOf: number; windows: number; bands: readonly UnusualBand[] }
  | { status: 'ok'; asOf: number; windows: number; bands: readonly UnusualBand[]; lead: UnusualBand | null };

/**
 * "Unusual for this group": each band's net buying over the last 24 hours (ending at the newest row) against its own median `|net|` over
 * 24-hour windows ending at each 4-hour rollup row of the 28 days before those 24 hours. Flags missing freshness (> 6 h old), missing 24-hour
 * coverage (< 80 %) or too little baseline history (< 60 valid 24-hour windows).
 */
export function unusual(dayRows: readonly FlowRow[], rollup: readonly FlowRollupRow[], now: number, split: FlowSplit): UnusualResult {
  const sorted = dedupeSorted(dayRows);
  const newest = sorted[sorted.length - 1];
  if (!newest) return { status: 'empty' };
  const end = newest.asOf;
  if (now - end > UNUSUAL_OLD_MS) return { status: 'old', asOf: end };

  const start = end - DAY;
  const win = sorted.filter(r => r.asOf > start && r.asOf <= end && (split === 'pnl' || r.size !== null));
  let coveredMs = 0, cursor = start;
  const held: [number, number][] = [];
  for (const r of win) {
    const a = Math.max(r.fromAsOf, cursor), b = Math.min(r.asOf, end);
    if (b > a) { coveredMs += b - a; cursor = b; held.push([a, b]); }
  }
  if (coveredMs < UNUSUAL_MIN_COVER * DAY) {
    // The window slides on: the holes leave it at one end while snapshots fill the other. A snapshot is read some while after its moment.
    let t = end;
    while (t < end + DAY && t - end + held.reduce((sum, [a, b]) => sum + Math.max(0, b - Math.max(a, t - DAY)), 0) < UNUSUAL_MIN_COVER * DAY) t += 5 * MIN;
    return { status: 'incomplete', asOf: end, covered: coveredMs / DAY, back: t + Math.max(0, newest.fetchedAt - newest.asOf) };
  }

  const order = flowBandOrder(split);
  const nets = new Float64Array(8), netCoins = new Float64Array(8);
  let winCoveredMs = 0;
  for (const r of win) {
    winCoveredMs += r.asOf - r.fromAsOf;
    const cells = split === 'pnl' ? r.pnl : r.size;
    if (!cells) continue;
    const price = r.mark;
    for (let k = 0; k < 8; k++) {
      const n = netBuying(cells[order[k]!.index]!);
      nets[k] = nets[k]! + n;
      netCoins[k] = netCoins[k]! + n / price;
    }
  }

  // Baseline: 24-hour windows ending at each 4-hour rollup row in the 28 days before (start, end].
  // Group rollup rows by their 4-hour UTC block so irregular snapshot minutes (e.g. 03:58 vs 03:45 the next day) always sum at most six blocks (24 h), never seven.
  // Normalise each window's net by its actual covered duration so jittered snapshot timestamps compare on equal 24-hour footing.
  const BLOCK_MS = 4 * HOUR;
  const roll = dedupeSorted(rollup).filter(r => split === 'pnl' || r.size !== null);
  const blocks = roll.map(r => Math.floor(r.asOf / BLOCK_MS));
  const samples: number[][] = Array.from({ length: 8 }, () => []);
  const baseFrom = start - 28 * DAY;
  let windows = 0, left = 0;
  for (let i = 0; i < roll.length; i++) {
    const w = roll[i]!;
    if (w.asOf <= baseFrom) continue;
    if (w.asOf > start) break;
    const minBlock = blocks[i]! - 5;
    while (left < i && blocks[left]! < minBlock) left++;
    let wCovered = 0;
    const wNet = new Float64Array(8);
    for (let j = left; j <= i; j++) {
      if (blocks[j]! < minBlock) continue;
      const r = roll[j]!;
      wCovered += r.coveredMs;
      const cells = split === 'pnl' ? r.pnl : r.size;
      if (!cells) continue;
      for (let k = 0; k < 8; k++) wNet[k] = wNet[k]! + netBuying(cells[order[k]!.index]!);
    }
    if (wCovered < UNUSUAL_MIN_COVER * DAY) continue;
    windows++;
    const scale = DAY / wCovered;
    for (let k = 0; k < 8; k++) samples[k]!.push(Math.abs(wNet[k]!) * scale);
  }

  if (windows < UNUSUAL_MIN_WINDOWS) {
    const bands: UnusualBand[] = order.map((b, k) => ({ key: b.key, net: nets[k]!, netCoin: netCoins[k]!, usual: null, times: null }));
    return { status: 'no-history', asOf: end, windows, bands };
  }

  const netScale = DAY / winCoveredMs;
  const bands: UnusualBand[] = order.map((b, k) => {
    const u = median(samples[k]!);
    const times = u !== null && u > 0 ? (Math.abs(nets[k]!) * netScale) / u : null;
    return { key: b.key, net: nets[k]!, netCoin: netCoins[k]!, usual: u, times };
  });
  let lead: UnusualBand | null = null;
  for (const band of bands) {
    if (band.times !== null && band.times >= UNUSUAL_TIMES && (lead === null || band.times > (lead.times ?? 0))) lead = band;
  }
  return { status: 'ok', asOf: end, windows, bands, lead };
}

export interface WhoClosedBand {
  key: string;
  /** Dollars closed on the move's side across the overlapping rows. */
  closed: number;
  /** Same in coins: each row's USD over its own mark, then summed. */
  closedCoin: number;
  /** Closed dollars per covered hour. */
  pace: number;
  /** Median closed dollars per covered hour across 4-hour rollup rows in the 28 days before `t0` (>= 100 rows), else null. */
  usualPace: number | null;
  /** `pace / usualPace`, else null. */
  times: number | null;
}

export interface WhoClosedResult {
  /** 'long' on a drop (longs closed, selling); 'short' on a rise (shorts closed, buying). */
  side: 'long' | 'short';
  /** Price move fraction from the first row's `fromMark` to the last row's `mark`. */
  move: number;
  /** Total closed dollars across all wallets (`all` cell) on that side. */
  total: number;
  /** Same in coins. */
  totalCoin: number;
  /** Actual time span covered by the summed rows. */
  from: number;
  to: number;
  /** Top bands (up to four) with the most closed dollars, largest first. */
  top: readonly WhoClosedBand[];
  /** All eight bands in fixed display order. */
  bands: readonly WhoClosedBand[];
}

/**
 * "Who closed?" for a Range selection: day rows only, up to 14 days (wider selections return null); the 4-hour rollup provides only the
 * usual-pace baseline. A row counts when its midpoint lies inside [t0, t1]. Returns null when no rows match, more than 20 % of the
 * selection's ended time is uncovered, or price moved less than 0.3 % between the first row's `fromMark` and the last's `mark`. Under a box
 * (`p0` and `p1` given) also null unless that move began and ended inside its prices: the rows carry no price, so the closes are the whole
 * market's in those hours, and a box drawn away from the move said them as its own (Karl, 2026-12-19).
 */
export function whoClosed(
  dayRows: readonly FlowRow[],
  rollup: readonly FlowRollupRow[],
  sel: { t0: number; t1: number; p0?: number | null; p1?: number | null },
  split: FlowSplit,
  now = sel.t1,
): WhoClosedResult | null {
  if (!(sel.t1 > sel.t0) || sel.t1 - sel.t0 > FLOW_MAX_DAYS * DAY) return null;
  const source = dedupeSorted(dayRows);
  const picked = source.filter(r => {
    const mid = (r.fromAsOf + r.asOf) / 2;
    return mid >= sel.t0 && mid <= sel.t1 && (split === 'pnl' || r.size !== null);
  });
  if (!picked.length) return null;

  const endedEnd = Math.min(sel.t1, now), endedSpan = endedEnd - sel.t0;
  if (!(endedSpan > 0)) return null;
  let coveredInSel = 0, cursor = sel.t0;
  for (const r of picked) {
    const a = Math.max(r.fromAsOf, cursor), b = Math.min(r.asOf, endedEnd);
    if (b > a) { coveredInSel += b - a; cursor = b; }
  }
  if (coveredInSel < WHO_CLOSED_MIN_COVER * endedSpan) return null;

  const first = picked[0]!, last = picked[picked.length - 1]!;
  if (isNum(sel.p0) && isNum(sel.p1)) {
    const lo = Math.min(sel.p0, sel.p1), hi = Math.max(sel.p0, sel.p1);
    if (first.fromMark < lo || first.fromMark > hi || last.mark < lo || last.mark > hi) return null;
  }
  const move = (last.mark - first.fromMark) / first.fromMark;
  const side: 'long' | 'short' | null = move <= -WHO_CLOSED_MOVE ? 'long' : move >= WHO_CLOSED_MOVE ? 'short' : null;
  if (!side) return null;

  const cellIdx: 1 | 3 = side === 'long' ? 1 : 3;
  const order = flowBandOrder(split);
  const closedUsd = new Float64Array(8), closedCoins = new Float64Array(8);
  let totalCoveredMs = 0, total = 0, totalCoin = 0;
  for (const r of picked) {
    totalCoveredMs += r.asOf - r.fromAsOf;
    const price = r.mark, allVal = r.all[cellIdx];
    total += allVal;
    totalCoin += allVal / price;
    const cells = split === 'pnl' ? r.pnl : r.size;
    if (!cells) continue;
    for (let k = 0; k < 8; k++) {
      const v = cells[order[k]!.index]![cellIdx];
      closedUsd[k] = closedUsd[k]! + v;
      closedCoins[k] = closedCoins[k]! + v / price;
    }
  }
  const coveredHours = totalCoveredMs / HOUR;
  if (!(coveredHours > 0)) return null;

  const baseRows = dedupeSorted(rollup).filter(r =>
    r.asOf <= sel.t0 && r.asOf > sel.t0 - 28 * DAY && r.coveredMs > 0 && (split === 'pnl' || r.size !== null),
  );
  const hasBaseline = baseRows.length >= WHO_CLOSED_MIN_ROWS;
  const bands: WhoClosedBand[] = order.map((b, k) => {
    const closed = closedUsd[k]!, closedCoin = closedCoins[k]!, pace = closed / coveredHours;
    let usualPace: number | null = null;
    if (hasBaseline) {
      const paces: number[] = [];
      for (const r of baseRows) {
        const cells = split === 'pnl' ? r.pnl : r.size;
        if (!cells) continue;
        paces.push(cells[b.index]![cellIdx] / (r.coveredMs / HOUR));
      }
      usualPace = median(paces);
    }
    const times = usualPace !== null && usualPace > 0 ? pace / usualPace : null;
    return { key: b.key, closed, closedCoin, pace, usualPace, times };
  });
  const top = [...bands].filter(b => b.closed > 0).sort((a, b) => b.closed - a.closed).slice(0, 4);
  if (!top.length && !(total > 0)) return null;
  return { side, move, total, totalCoin, from: first.fromAsOf, to: last.asOf, top, bands };
}

/* ---------------------------------------------------------------- reader -- */

/** What the reader holds of one file: its rows, when it was asked, whether that answer was read, and whether the service said 404. */
interface Held<T> { rows: T[]; at: number; ok: boolean; none?: boolean }
const dayText = (day: number): string => new Date(day).toISOString().slice(0, 10);

/**
 * One shared reader for the group-flow day files and 4-hour rollup (modelled on `HlSides`): each file is asked once at a time; past days
 * stay cached, the newest two days are asked again every 5 minutes and the rollup every 30 minutes, a failed file after 1 minute, and the
 * gate's refusal stops further asks until membership changes.
 */
export class GroupFlows {
  #days = new Map<number, Held<FlowRow>>();
  #askedAt = new Map<number, number>();
  #rollup: Held<FlowRollupRow> | null = null;
  #asking = new Set<string>();
  #refused = false;
  #gen = 0;
  #version = 0;
  #lastCentre = 0;
  #lastNow: number | null = null;
  #unusualCache = new Map<FlowSplit, { version: number; minute: number; result: UnusualResult }>();
  readonly #listeners = new Set<() => void>();

  constructor(
    private fetch: LiqFetch = linkedWebFetch,
    private pass: (now: number) => string | null = () => '',
    private levelsUrl: () => string = liqLevelsUrl,
  ) {}

  /** Bumped whenever what is held changes (a file landed, read or not, or access changed). Never bumped by eviction. */
  get version(): number { return this.#version; }
  /** Whether any read is currently in flight. */
  get reading(): boolean { return this.#asking.size > 0; }
  /** Whether the service refused the page's pass: nothing more is asked until access changes. */
  get refused(): boolean { return this.#refused; }

  subscribe(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => { this.#listeners.delete(listener); };
  }
  /** Called when Plus membership changes so a prior refusal or an in-flight read under an old pass cannot block or pollute a fresh pass. */
  accessChanged(): void {
    this.#gen++;
    this.#asking.clear();
    this.#refused = false;
    this.#version++;
    this.#notify();
  }
  #notify(): void { for (const fn of this.#listeners) fn(); }

  /** Ask for the recent UTC days (for the last 24 h) and the 4-hour rollup (for the 28-day baseline). */
  ensureRecent(now: number, changed: () => void = () => {}): void {
    const urls = flowUrls(this.levelsUrl()), pass = this.pass(now);
    if (!urls || pass === null || this.#refused) return;
    this.#lastNow = now;
    this.#lastCentre = now;
    this.#askRollup(urls.rollup, pass, now, changed);
    const today = Math.floor(now / DAY) * DAY;
    // Two days back covers the edge right after UTC midnight when the newest snapshot still belongs to yesterday.
    for (let day = today - 2 * DAY; day <= today; day += DAY) {
      this.#askedAt.set(day, now);
      const dayName = dayText(day);
      this.#askDay(day, dayName, urls.day(dayName), pass, now, day >= today - DAY ? FRESH_EVERY_MS : Infinity, changed);
    }
    this.#trim(this.#lastCentre, now);
  }

  /** Ask for what a Range selection [t0, t1] needs (up to 14 days): day files plus the 4-hour rollup for the usual-pace baseline. */
  ensureRange(t0: number, t1: number, now: number, changed: () => void = () => {}): void {
    if (!(t1 > t0) || t1 - t0 > FLOW_MAX_DAYS * DAY) return;
    const urls = flowUrls(this.levelsUrl()), pass = this.pass(now);
    if (!urls || pass === null || this.#refused) return;
    this.#lastNow = now;
    this.#lastCentre = (t0 + t1) / 2;
    this.#askRollup(urls.rollup, pass, now, changed);
    const today = Math.floor(now / DAY) * DAY;
    const first = Math.floor(t0 / DAY) * DAY;
    // One day past t1 (capped at today) catches rows whose asOf fell near UTC midnight and fetchedAt landed on the next UTC day.
    const last = Math.min(Math.floor(t1 / DAY) * DAY + DAY, today);
    for (let day = first; day <= last; day += DAY) {
      this.#askedAt.set(day, now);
      const dayName = dayText(day);
      this.#askDay(day, dayName, urls.day(dayName), pass, now, day >= today - DAY ? FRESH_EVERY_MS : Infinity, changed);
    }
    this.#trim(this.#lastCentre, now);
  }

  /** Memoised "Unusual for this group" summary keyed by `(this.version, split, minute of now)`. */
  unusual(now: number, split: FlowSplit): UnusualResult {
    const minute = Math.floor(now / MIN);
    const cached = this.#unusualCache.get(split);
    if (cached && cached.version === this.#version && cached.minute === minute) return cached.result;
    const result = unusual(this.recentDays(now), this.rollupRows(), now, split);
    this.#unusualCache.set(split, { version: this.#version, minute, result });
    return result;
  }

  /** Whether a recent day or the rollup failed (not 404) with no cached rows to fall back on. */
  failedRecent(now: number): boolean {
    const bad = <T>(held: Held<T> | null | undefined): boolean => !!held && !held.ok && !held.none && !held.rows.length;
    if (bad(this.#rollup)) return true;
    const today = Math.floor(now / DAY) * DAY;
    for (let day = today - DAY; day <= today; day += DAY) if (bad(this.#days.get(day))) return true;
    return false;
  }

  /** Whether any day file needed for [t0, t1] failed (not 404) with no cached rows to fall back on. */
  failedRange(t0: number, t1: number, now: number): boolean {
    if (!(t1 > t0) || t1 - t0 > FLOW_MAX_DAYS * DAY) return false;
    const bad = <T>(held: Held<T> | null | undefined): boolean => !!held && !held.ok && !held.none && !held.rows.length;
    const today = Math.floor(now / DAY) * DAY;
    const first = Math.floor(t0 / DAY) * DAY, last = Math.min(Math.floor(t1 / DAY) * DAY + DAY, today);
    for (let day = first; day <= last; day += DAY) if (bad(this.#days.get(day))) return true;
    return false;
  }

  /** Whether any file needed for the 24-hour summary is still in flight. */
  recentLoading(now: number): boolean {
    if (this.#asking.has('rollup')) return true;
    const today = Math.floor(now / DAY) * DAY;
    for (let day = today - 2 * DAY; day <= today; day += DAY) if (this.#asking.has(`day:${day}`)) return true;
    return false;
  }

  /** Whether the day files for a Range selection [t0, t1] (up to 14 days) are still in flight. */
  rangeSourceLoading(t0: number, t1: number, now: number): boolean {
    if (!(t1 > t0) || t1 - t0 > FLOW_MAX_DAYS * DAY) return false;
    const today = Math.floor(now / DAY) * DAY;
    const first = Math.floor(t0 / DAY) * DAY, last = Math.min(Math.floor(t1 / DAY) * DAY + DAY, today);
    for (let day = first; day <= last; day += DAY) if (this.#asking.has(`day:${day}`)) return true;
    return false;
  }

  /** Whether the 4-hour rollup is currently being fetched for the first time (no rollup rows held yet). */
  rollupFirstLoading(): boolean {
    return this.#asking.has('rollup') && !this.#rollup?.rows.length;
  }

  /** Held day rows covering the recent days around `now`, deduplicated and ordered by `asOf`. */
  recentDays(now: number): FlowRow[] {
    const today = Math.floor(now / DAY) * DAY, rows: FlowRow[] = [];
    for (let day = today - 2 * DAY; day <= today; day += DAY) {
      const held = this.#days.get(day);
      if (held) rows.push(...held.rows);
    }
    return dedupeSorted(rows);
  }

  /** Held day rows around [t0, t1] (up to 14 days), deduplicated and ordered by `asOf`. */
  rangeDays(t0: number, t1: number): FlowRow[] {
    if (!(t1 > t0) || t1 - t0 > FLOW_MAX_DAYS * DAY) return [];
    const rows: FlowRow[] = [];
    for (let day = Math.floor(t0 / DAY) * DAY; day <= Math.floor(t1 / DAY) * DAY + DAY; day += DAY) {
      const held = this.#days.get(day);
      if (held) rows.push(...held.rows);
    }
    return dedupeSorted(rows);
  }

  /** Held 4-hour rollup rows, deduplicated and ordered by `asOf`. */
  rollupRows(): FlowRollupRow[] {
    return this.#rollup ? dedupeSorted(this.#rollup.rows) : [];
  }

  /** A day read with no rows is asked again now and then: its history may be filled in later. */
  #askDay(day: number, dayName: string, url: string, pass: string, now: number, every: number, changed: () => void): void {
    const key = `day:${day}`, held = this.#days.get(day) ?? null;
    if (this.#asking.has(key) || (held && now - held.at < (held.ok ? (held.rows.length ? every : Math.min(every, ROLLUP_EVERY_MS)) : FAILED_WAIT_MS))) return;
    this.#asking.add(key);
    const gen = this.#gen, kept = held?.rows ?? [];
    const finish = (apply: () => void): void => {
      if (gen !== this.#gen) return;
      this.#asking.delete(key);
      if (this.pass(this.#lastNow ?? now) !== pass) return;
      apply();
      this.#version++; changed(); this.#notify();
    };
    void this.fetch(url, pass).then(
      answer => finish(() => {
        if (isRefusal(answer)) { this.#refused = true; return; }
        const rows = answer.status >= 200 && answer.status < 300 ? readFlowRows(answer.body, dayName) : null;
        this.#days.set(day, { rows: rows ?? kept, at: now, ok: rows !== null, ...(answer.status === 404 ? { none: true } : {}) });
        this.#trim(this.#lastCentre, this.#lastNow ?? now);
      }),
      () => finish(() => {
        this.#days.set(day, { rows: kept, at: now, ok: false });
        this.#trim(this.#lastCentre, this.#lastNow ?? now);
      }),
    );
  }

  #askRollup(url: string, pass: string, now: number, changed: () => void): void {
    const key = 'rollup', held = this.#rollup;
    if (this.#asking.has(key) || (held && now - held.at < (held.ok ? ROLLUP_EVERY_MS : FAILED_WAIT_MS))) return;
    this.#asking.add(key);
    const gen = this.#gen, kept = held?.rows ?? [];
    const finish = (apply: () => void): void => {
      if (gen !== this.#gen) return;
      this.#asking.delete(key);
      if (this.pass(this.#lastNow ?? now) !== pass) return;
      apply();
      this.#version++; changed(); this.#notify();
    };
    void this.fetch(url, pass).then(
      answer => finish(() => {
        if (isRefusal(answer)) { this.#refused = true; return; }
        const rows = answer.status >= 200 && answer.status < 300 ? readFlowRollup(answer.body) : null;
        this.#rollup = { rows: rows ?? kept, at: now, ok: rows !== null, ...(answer.status === 404 ? { none: true } : {}) };
      }),
      () => finish(() => { this.#rollup = { rows: kept, at: now, ok: false }; }),
    );
  }

  #trim(centre: number, now: number): void {
    if (this.#days.size <= DAYS_KEPT) return;
    const evictable = [...this.#days.keys()]
      .filter(day => {
        if (this.#asking.has(`day:${day}`)) return false;
        const asked = this.#askedAt.get(day);
        return asked === undefined || now - asked >= RECENT_ASK_MS;
      })
      .sort((a, b) => Math.abs(b - centre) - Math.abs(a - centre));
    const drop = Math.min(evictable.length, this.#days.size - DAYS_KEPT);
    if (!drop) return;
    for (let i = 0; i < drop; i++) {
      const day = evictable[i]!;
      this.#days.delete(day);
      this.#askedAt.delete(day);
    }
    this.#unusualCache.clear();
  }
}
