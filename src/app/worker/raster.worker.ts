import { loadKernels, type Kernels } from '../kernels.ts';
import { gridStepFor } from '../../shared/grid.ts';
import { STALE_MS } from '../../shared/recorder.ts';
import type { ColumnSet, LiveBook } from '../wire.ts';
import { ltSeries, type LtParams, type LtParts, type LtStore } from '../lt.ts';
import { LT_FIELDS } from '../../shared/lt-sample.ts';
import { cellReach, reachInCell, shareInCell, type CellShare, type CellReach, type Reach } from '../cell-sources.ts';
import { depthBands, depthNow, freshBooks, pixelMids, touchOf, type DepthNow, type DepthStore } from '../depth-series.ts';
import { dropAbsent } from './membership.ts';
import { RecordedColumns, type ColumnStore as Store } from './column-store.ts';
import { gridInCoins } from '../heatmap/coins.ts';
import { nextBaseline, type Baseline } from '../heatmap/window.ts';
import { GAP_COLUMNS, GAP_MAX_ROWS, SCORE_SENTINEL, apartScores, decombColumn, gapGeometry, hasCombBins, mergeScores, pickGapColumns, sumPairs, wallsBox, wallsScores, type HeatScale, type WallsGap } from '../heatmap/scales.ts';

export type WorkerIn =
  /** These instruments' columns at this step, each replacing what was held for it (the other instruments, and the other steps, are kept). */
  | { type: 'columns'; stepMs: number; instruments: ColumnSet[] }
  /** The columns from `from` on (the start of a window) as the source has them now, replacing those held from there; at the step they were asked at. */
  | { type: 'columnsTail'; stepMs: number; from: number; instruments: ColumnSet[] }
  /** Windows of [from, to) as the source has them now (the long history's tiles came): spliced into what is held, the rest kept (`fillOnly`: insert only absent timestamps; `overlay`: replace only timestamps present in `instruments`, preserving others on partial replies). */
  | { type: 'columnsRange'; stepMs: number; from: number; to: number; instruments: ColumnSet[]; fillOnly?: boolean; overlay?: boolean }
  /** Read the columns held at this step from now on (the data of a step is posted before it is used). */
  | { type: 'columnsUse'; stepMs: number }
  /** Forget these instruments' columns at this step, or all of its (`ids` null). */
  | { type: 'columnsDrop'; stepMs: number; ids: string[] | null }
  | { type: 'live'; books: LiveBook[]; now: number; asOf?: number }
  /** `coins`: the grid in coins (app/units.ts), each row over its own price before the percentiles (`gridInCoins`); dollars without. */
  | { type: 'raster'; id: number; enabled: string[]; t0: number; t1: number; p0: number; p1: number; w: number; h: number; smooth: boolean; coins?: boolean; scale?: HeatScale; lit?: number; spot?: string[]; auto?: boolean; force?: boolean; spanP?: number; /** The view on screen, inside the raster's bounds (Walls counts its lit share there). */ view?: { t0: number; t1: number; p0: number; p1: number }; /** Warm or hover-preview raster: keep `apartBaselines` and `fixedColumns` intact. */ preview?: boolean }
  | { type: 'depth'; id: number; enabled: string[]; t0: number; t1: number; w: number; radii: number[] }
  | { type: 'lt'; id: number; enabled: string[]; t0: number; t1: number; params: LtParams; /** Read the lane's trackers (`ltLane`) in place of the columns'. */ lane?: boolean; /** Each market's own part too (`LtParts`, in the order of `enabled`). */ parts?: boolean }
  /** The trackers the lane holds, whole (a replacement): per market its windows' starts and LT_FIELDS numbers each, at this step. */
  | { type: 'ltLane'; stepMs: number; instruments: { id: string; times: Float64Array; values: Float32Array }[] }
  | { type: 'cell'; id: number; enabled: string[]; t0: number; t1: number; p0: number; p1: number; reach?: boolean };
export type { CellShare };
/** Quantiles of the non-empty cells (bid + ask, USD or coins as the grid is): p15 is the black cutoff, p96 the white point. */
export interface RasterStats { p15: number; p50: number; p96: number; max: number; /** The finest price step of its markets, in dollars (0: none). */ step?: number; /** Where the raster's time went, in ms: building the column list, the kernel, the blur, the quantiles. */ ms?: { prep: number; kernel: number; blur: number; quant: number } }
/** Per-group legend window in dollars returned for 'apart' (held baseline lo/hi) and 'walls' (m / H_far). */
export interface RasterGroup { kind: 'spot' | 'perp'; lo: number; hi: number }
export type WorkerOut =
  | { type: 'ready' }
  /** `coins`: the request's, so the page knows which units the grid and its percentiles are in. */
  | { type: 'raster'; id: number; w: number; h: number; data: Float32Array; stats: RasterStats; busyMs: number; coins: boolean; scale?: HeatScale; score?: Float32Array | null; groups?: RasterGroup[] }
  | { type: 'depth'; id: number; w: number; k: number; bid: Float32Array; ask: Float32Array; bidCoin: Float32Array; askCoin: Float32Array; present: Uint16Array; centred: Uint8Array; mid: Float64Array; stepMs: number; newest: DepthNow | null }
  | { type: 'lt'; id: number; times: Float64Array; bid: Float32Array; ask: Float32Array; estimated: boolean; stepMs: number; parts?: LtParts; approx?: Uint8Array }
  | { type: 'cell'; id: number; items: CellShare[]; reach: CellReach | null }
  | { type: 'error'; message: string };

const COLUMN_MS = 60_000;
/** Auto smoothing: a ~5 px Gaussian once price rows are under 15 px tall. */
const SMOOTH_BELOW_ROWS = 15, SMOOTH_SIGMA_ROWS = 5;
const scope = self as unknown as { onmessage: ((e: MessageEvent<WorkerIn>) => void) | null; postMessage(message: WorkerOut, transfer?: Transferable[]): void };

let kernels: Kernels | null = null;
/** The recorded columns by step and instrument: the panes read the current step's, of the instruments they ask for. */
const recorded = new RecordedColumns(COLUMN_MS);
/** The lane's trackers by market (`ltLane`), as stores of trackers alone, and their step. */
let lane = new Map<string, LtStore>();
let laneStepMs = COLUMN_MS;
/** Latest raw live books kept for lazy column spreading (`liveColumnFor`), avoiding 44 WASM spread calls/sec when `stepMs > 1m`. */
const liveBooks = new Map<string, { book: LiveBook; now: number }>();
const live = new Map<string, (Store & { minute: number }) | null>();
/** Each live book's own time (`LiveBook.timestamp`), and the last frame's: its time on the page's clock and on its source's (`LevelsFrame.asOf`). */
const liveStamps = new Map<string, number>();
let liveFrame = { now: -Infinity, asOf: -Infinity };
const steps = new Map<string, number>();

function liveColumnFor(id: string): (Store & { minute: number }) | undefined {
  const cached = live.get(id);
  if (cached !== undefined) return cached ?? undefined;
  const entry = liveBooks.get(id);
  if (!entry) return undefined;
  let step = steps.get(id);
  if (!step) {
    const ref = entry.book.bids.hi[0] ?? entry.book.asks.lo[0];
    if (!ref) { live.set(id, null); return undefined; }
    step = gridStepFor(ref);
    steps.set(id, step);
  }
  const col = liveColumn(entry.book, step, entry.now);
  live.set(id, col);
  return col ?? undefined;
}
/** Held per-group baselines in dollars for 'apart' (dropped when a group disappears or the scale leaves 'apart'). */
const apartBaselines = new Map<'spot' | 'perp', Baseline>();
/** A held column with the merge's comb undone (`fixedColumn`), kept with what it was made from: its length and a fingerprint. */
interface FixedColumn { n: number; print: number; fixed: { bins: Int32Array; bid: Float32Array; ask: Float32Array } | null; used: number }
/**
 * The comb fix by instrument, step and price step, then column time. Every 30 s refresh replaces an instrument's store whole, so a cache
 * on the store object worked every held column out again (about 1 s a refresh on 8787, 2026-12-10): a column that comes again unchanged
 * is taken from here, and only the columns a raster reads are worked out. One no raster has read for `FIXED_KEEP` rasters is let go.
 */
const fixedColumns = new Map<string, Map<number, FixedColumn>>();
const FIXED_KEEP = 6;
let fixedGen = 0;

/**
 * A fingerprint of one column: every bin and its dollars, weighted by place, so a column that changed anywhere (the live minute, a minute
 * written again) is worked out again. Linear in the column, as the kernel's own read of it is.
 */
function columnPrint(store: Store, at: number, n: number): number {
  let print = n;
  for (let i = 0; i < n; i++) print += (i + 1) * (store.bins[at + i]! + 3 * store.bid[at + i]! + 7 * store.ask[at + i]!);
  return print;
}

/** One column of a store as the kernel reads it under the new scales: far buckets wider than a step spread over their bins (`decombColumn`). */
function fixedColumn(key: string, store: Store, time: number, at: number, n: number): { bins: Int32Array; bid: Float32Array; ask: Float32Array } {
  const raw = { bins: store.bins.subarray(at, at + n), bid: store.bid.subarray(at, at + n), ask: store.ask.subarray(at, at + n) };
  if (n <= 0 || !(store.step > 0)) return raw;
  let byTime = fixedColumns.get(key);
  if (!byTime) { byTime = new Map(); fixedColumns.set(key, byTime); }
  const print = columnPrint(store, at, n), had = byTime.get(time);
  if (had && had.n === n && had.print === print) { had.used = fixedGen; return had.fixed ?? raw; }
  const mid = touchOf(store, at, n);
  const fixed = mid > 0 && hasCombBins(raw.bins, store.step, mid) ? decombColumn(raw.bins, raw.bid, raw.ask, store.step, mid) : null;
  byTime.set(time, { n, print, fixed, used: fixedGen });
  return fixed ?? raw;
}

/** Let go of the fixed columns no raster has read for `FIXED_KEEP` rasters. */
function pruneFixed(): void {
  for (const [key, byTime] of fixedColumns) {
    for (const [time, entry] of byTime) if (entry.used < fixedGen - FIXED_KEEP) byTime.delete(time);
    if (!byTime.size) fixedColumns.delete(key);
  }
}

/** Convert the current book of one instrument into a single sparse column on the instrument's grid. */
function liveColumn(book: LiveBook, step: number, now: number): (Store & { minute: number }) | null {
  const k = kernels!;
  const all = [book.bids, book.asks];
  let min = Infinity, max = -Infinity;
  for (const side of all) for (let i = 0; i < side.usd.length; i++) { if (side.lo[i]! < min) min = side.lo[i]!; if (side.hi[i]! > max) max = side.hi[i]!; }
  if (!(max >= min)) return null;
  const bin0 = Math.floor(min / step), nBins = Math.min(20_000, Math.ceil(max / step) - bin0 + 1);
  const spread = (side: LiveBook['bids']) => k.spreadLevels(side.lo, side.hi, side.usd, new Uint32Array(side.usd.length), 1, step, bin0, nBins);
  const bid = spread(book.bids), ask = spread(book.asks);
  const bins: number[] = [], b: number[] = [], a: number[] = [];
  for (let i = 0; i < nBins; i++) if (bid[i]! > 0 || ask[i]! > 0) { bins.push(bin0 + i); b.push(bid[i]!); a.push(ask[i]!); }
  const minute = Math.floor(now / COLUMN_MS) * COLUMN_MS;
  return { minute, step, times: Float64Array.of(minute), counts: Uint32Array.of(bins.length), bins: Int32Array.from(bins), bid: Float32Array.from(b), ask: Float32Array.from(a) };
}

function quantiles(grid: Float32Array): RasterStats {
  const sample: number[] = [];
  const stride = Math.max(1, Math.floor(grid.length / 2 / 16_384));
  let max = 0;
  for (let i = 0; i < grid.length; i += 2 * stride) {
    const v = grid[i]! + grid[i + 1]!;
    if (v > 0) sample.push(v);
    if (v > max) max = v;
  }
  if (!sample.length) return { p15: 0, p50: 0, p96: 0, max: 0 };
  sample.sort((x, y) => x - y);
  const q = (p: number) => sample[Math.min(sample.length - 1, Math.floor(p * sample.length))]!;
  return { p15: q(0.15), p50: q(0.5), p96: q(0.96), max };
}

function raster(message: Extract<WorkerIn, { type: 'raster' }>): void {
  const scale: HeatScale = message.scale ?? 'classic';
  if (!message.preview) {
    if (scale !== 'apart' && apartBaselines.size) apartBaselines.clear();
    if (scale === 'classic' && fixedColumns.size) fixedColumns.clear();
  }
  if (scale !== 'classic') { rasterScaled(message, scale); return; }
  const started = performance.now();
  let mark = started;
  const lap = (): number => { const now = performance.now(), took = now - mark; mark = now; return took; };
  const held = recorded.current, recordedStepMs = recorded.stepMs;
  const useLive = recordedStepMs === COLUMN_MS;
  const ids = message.enabled.filter(id => held.has(id) || (useLive && liveBooks.has(id)));
  const stepArr = new Float64Array(ids.length);
  const colInst: number[] = [], colTime: number[] = [], colCount: number[] = [];
  const bins: Int32Array[] = [], bid: Float32Array[] = [], ask: Float32Array[] = [];
  ids.forEach((id, k) => {
    const rec = held.get(id), lv = useLive ? liveColumnFor(id) : undefined;
    stepArr[k] = (rec && rec.step > 0 ? rec.step : undefined) ?? lv?.step ?? 1;
    if (rec) {
      let at = 0;
      for (let c = 0; c < rec.times.length; c++) {
        const n = rec.counts[c]!, t = rec.times[c]!;
        if (!(lv && t >= lv.minute) && t + recordedStepMs > message.t0 && t < message.t1) {
          colInst.push(k); colTime.push(t); colCount.push(n);
          bins.push(rec.bins.subarray(at, at + n)); bid.push(rec.bid.subarray(at, at + n)); ask.push(rec.ask.subarray(at, at + n));
        }
        at += n;
      }
    }
    if (lv && lv.minute + COLUMN_MS > message.t0 && lv.minute < message.t1) {
      colInst.push(k); colTime.push(lv.minute); colCount.push(lv.counts[0]!);
      bins.push(lv.bins); bid.push(lv.bid); ask.push(lv.ask);
    }
  });
  const concat = <T extends Int32Array | Float32Array>(parts: T[], make: (n: number) => T): T => {
    const out = make(parts.reduce((s, p) => s + p.length, 0)); let o = 0;
    for (const p of parts) { out.set(p as never, o); o += p.length; }
    return out;
  };
  // Zoomed out, thin bins are a pixel or less and the walls in them vanish: smooth vertically once rows get under
  // 15 px tall (a Gaussian about 5 px wide). The raster has about one row per screen pixel, so sigma in rows is sigma in pixels.
  const finest = ids.length ? Math.min(...stepArr) : 0;
  const rowsPerBin = finest > 0 ? finest / ((message.p1 - message.p0) / message.h) : Infinity;
  const sigma = message.smooth && rowsPerBin < SMOOTH_BELOW_ROWS ? SMOOTH_SIGMA_ROWS : 0;
  const prep = lap();
  const data = kernels!.rasterColumns({ steps: stepArr, colInst: Uint32Array.from(colInst), colTime: Float64Array.from(colTime), colCount: Uint32Array.from(colCount),
    bins: concat(bins, n => new Int32Array(n)), bid: concat(bid, n => new Float32Array(n)), ask: concat(ask, n => new Float32Array(n)),
    stepMs: recordedStepMs, t0: message.t0, t1: message.t1, p0: message.p0, p1: message.p1, w: message.w, h: message.h, sigma });
  // In coins, the kernel's dollars (and its dollar cut of faint smoothed cells) each over the price of its row, before the percentiles.
  const coins = message.coins === true;
  if (coins) gridInCoins(data, message.w, message.h, message.p0, message.p1);
  const kernel = lap();
  const blur = 0;
  const stats = quantiles(data); const quant = lap();
  stats.ms = { prep, kernel, blur, quant }; stats.step = finest;
  scope.postMessage({ type: 'raster', id: message.id, w: message.w, h: message.h, data, stats, busyMs: performance.now() - started, coins }, [data.buffer]);
}

interface GroupPrepared {
  kind: 'spot' | 'perp';
  steps: Float64Array;
  entries: { id: string; rec: Store | undefined; lvMinute: number; lv: Store | undefined }[];
}

/**
 * Non-classic raster ('apart' and 'walls'): splits enabled instruments into spot and perpetual groups, applies the comb fix (`fixedColumn`),
 * runs the existing WASM kernel once per group with the shared sigma, scores each group in dollars before any coins conversion,
 * merges group scores by max, sums the group grids into `data`, and returns per-group legend bounds in dollars.
 */
function rasterScaled(message: Extract<WorkerIn, { type: 'raster' }>, scale: 'apart' | 'walls'): void {
  const started = performance.now();
  fixedGen++;
  let mark = started;
  const lap = (): number => { const now = performance.now(), took = now - mark; mark = now; return took; };
  const held = recorded.current, recordedStepMs = recorded.stepMs, useLive = recordedStepMs === COLUMN_MS;
  const ids = message.enabled.filter(id => held.has(id) || (useLive && liveBooks.has(id)));
  const allSteps = new Float64Array(ids.length);
  ids.forEach((id, k) => { const rec = held.get(id); allSteps[k] = (rec && rec.step > 0 ? rec.step : undefined) ?? (useLive ? liveColumnFor(id)?.step : undefined) ?? 1; });
  const finest = ids.length ? Math.min(...allSteps) : 0;
  const rowsPerBin = finest > 0 ? finest / ((message.p1 - message.p0) / message.h) : Infinity;
  const sigma = message.smooth && rowsPerBin < SMOOTH_BELOW_ROWS ? SMOOTH_SIGMA_ROWS : 0;

  const spotSet = new Set(message.spot ?? []);
  const spotIds: string[] = [], perpIds: string[] = [];
  for (const id of ids) (spotSet.has(id) ? spotIds : perpIds).push(id);
  if (scale === 'apart' && !message.preview) {
    if (!spotIds.length) apartBaselines.delete('spot');
    if (!perpIds.length) apartBaselines.delete('perp');
  }

  const prepare = (kind: 'spot' | 'perp', gIds: string[]): GroupPrepared => {
    const gSteps = new Float64Array(gIds.length);
    const entries = gIds.map((id, k) => {
      const rawRec = held.get(id), rawLv = useLive ? liveColumnFor(id) : undefined;
      gSteps[k] = (rawRec && rawRec.step > 0 ? rawRec.step : undefined) ?? rawLv?.step ?? 1;
      return { id, rec: rawRec, lvMinute: rawLv ? rawLv.minute : NaN, lv: rawLv };
    });
    return { kind, steps: gSteps, entries };
  };
  const groupList: GroupPrepared[] = [];
  if (spotIds.length) groupList.push(prepare('spot', spotIds));
  if (perpIds.length) groupList.push(prepare('perp', perpIds));

  const concat = <T extends Int32Array | Float32Array>(parts: T[], make: (n: number) => T): T => {
    const out = make(parts.reduce((s, p) => s + p.length, 0)); let o = 0;
    for (const p of parts) { out.set(p as never, o); o += p.length; }
    return out;
  };
  const runGroup = (group: GroupPrepared, t0: number, t1: number, p0: number, p1: number, w: number, h: number, skipEmpty: boolean): Float32Array | null => {
    const colInst: number[] = [], colTime: number[] = [], colCount: number[] = [];
    const bins: Int32Array[] = [], bid: Float32Array[] = [], ask: Float32Array[] = [];
    group.entries.forEach(({ id, rec, lvMinute, lv }, k) => {
      if (rec) {
        const key = `${id}|${recordedStepMs}|${rec.step}`;
        let at = 0;
        for (let c = 0; c < rec.times.length; c++) {
          const n = rec.counts[c]!, t = rec.times[c]!;
          if (!(lv && t >= lvMinute) && t + recordedStepMs > t0 && t < t1) {
            const col = fixedColumn(key, rec, t, at, n);
            colInst.push(k); colTime.push(t); colCount.push(col.bins.length);
            bins.push(col.bins); bid.push(col.bid); ask.push(col.ask);
          }
          at += n;
        }
      }
      if (lv && lvMinute + COLUMN_MS > t0 && lvMinute < t1) {
        const col = fixedColumn(`live|${id}|${lv.step}`, lv, lvMinute, 0, lv.counts[0]!);
        colInst.push(k); colTime.push(lvMinute); colCount.push(col.bins.length);
        bins.push(col.bins); bid.push(col.bid); ask.push(col.ask);
      }
    });
    if (skipEmpty && colInst.length === 0) return null;
    return kernels!.rasterColumns({
      steps: group.steps, colInst: Uint32Array.from(colInst), colTime: Float64Array.from(colTime), colCount: Uint32Array.from(colCount),
      bins: concat(bins, n => new Int32Array(n)), bid: concat(bid, n => new Float32Array(n)), ask: concat(ask, n => new Float32Array(n)),
      stepMs: recordedStepMs, t0, t1, p0, p1, w, h, sigma,
    });
  };

  // For 'walls', compute pixel mids once across all active instruments (recorded trimmed before live + live) and the widened gap plan.
  let mids: Float64Array | null = null;
  let geom: ReturnType<typeof gapGeometry> | null = null;
  const stripDraws = new Map<number, number>();
  if (scale === 'walls' && groupList.length) {
    const midStores: DepthStore[] = [];
    for (const id of ids) {
      const rec = held.get(id), lv = useLive ? liveColumnFor(id) : undefined;
      if (rec) {
        if (lv) {
          let keep = rec.times.length;
          while (keep > 0 && rec.times[keep - 1]! >= lv.minute) keep--;
          if (keep === rec.times.length) midStores.push(rec);
          else if (keep > 0) midStores.push({ step: rec.step, times: rec.times.subarray(0, keep), counts: rec.counts.subarray(0, keep), bins: rec.bins, bid: rec.bid, ask: rec.ask });
        } else {
          midStores.push(rec);
        }
      }
      if (lv) midStores.push(lv);
    }
    mids = pixelMids(midStores, recordedStepMs, message.t0, message.t1, message.w);
    geom = gapGeometry(message.p0, message.p1, message.w, message.h, mids);
    if (geom.G > 0 && geom.n > 0) {
      const picks = pickGapColumns(geom.gapRows, GAP_COLUMNS), S = picks.length;
      for (let k = 0; k < S; k++) {
        const x = picks[k]!, draws = Math.floor(((k + 1) * geom.n) / S) - Math.floor((k * geom.n) / S);
        if (draws > 0) stripDraws.set(x, (stripDraws.get(x) ?? 0) + draws);
      }
    }
  }
  const prep = lap();

  const cells = message.w * message.h;
  const groups: RasterGroup[] = [];
  let data: Float32Array | null = null;
  let score: Float32Array | null = null;
  const pairBuf = groupList.length ? new Float32Array(cells) : null;
  const now = performance.now();
  const auto = message.auto !== false, force = message.force === true, spanP = message.spanP ?? (message.p1 - message.p0);
  const lit = message.lit ?? 0.01;
  const pxMs = message.w > 0 ? (message.t1 - message.t0) / message.w : 0, rowP = message.h > 0 ? (message.p1 - message.p0) / message.h : 0;
  const box = wallsBox(message.view, message);

  for (const group of groupList) {
    const gGrid = runGroup(group, message.t0, message.t1, message.p0, message.p1, message.w, message.h, false)!;
    const v = sumPairs(gGrid, pairBuf!);
    let gScore: Float32Array;
    if (scale === 'apart') {
      const q = quantiles(gGrid);
      const b = nextBaseline(apartBaselines.get(group.kind) ?? null, q, { auto, force, spanP, now, coins: false, floor: 1 });
      if (b) {
        if (!message.preview) apartBaselines.set(group.kind, b);
        groups.push({ kind: group.kind, lo: b.lo, hi: b.hi });
        gScore = apartScores(v, b.lo, b.hi);
      } else {
        if (!message.preview) apartBaselines.delete(group.kind);
        gScore = new Float32Array(cells).fill(SCORE_SENTINEL);
      }
    } else {
      let gap: WallsGap | null = null;
      if (geom && mids && stripDraws.size > 0) {
        const sv: number[] = [], sd: number[] = [], sx: number[] = [], sy: number[] = [];
        let hs = 2463534242;
        for (const [x, draws] of stripDraws) {
          const mid = mids[x]!;
          if (!(mid > 0)) continue;
          const eLo = geom.eLo[x]!, eHi = geom.eHi[x]!;
          const hLo = eLo < message.p0 ? Math.min(GAP_MAX_ROWS, Math.ceil((message.p0 - eLo) / rowP)) : 0;
          const hHi = eHi > message.p1 ? Math.min(GAP_MAX_ROWS, Math.ceil((eHi - message.p1) / rowP)) : 0;
          const hTot = hLo + hHi;
          if (!(hTot > 0)) continue;
          const xt0 = message.t0 + x * pxMs, xt1 = message.t0 + (x + 1) * pxMs, loP0 = message.p0 - hLo * rowP;
          const loGrid = hLo > 0 ? runGroup(group, xt0, xt1, loP0, message.p0, 1, hLo, true) : null;
          const hiGrid = hHi > 0 ? runGroup(group, xt0, xt1, message.p1, message.p1 + hHi * rowP, 1, hHi, true) : null;
          for (let j = 0; j < draws; j++) {
            hs ^= hs << 13; hs ^= hs >>> 17; hs ^= hs << 5;
            const r = (hs >>> 0) % hTot;
            let val: number, price: number;
            if (r < hLo) {
              if (!loGrid) continue;
              val = loGrid[r * 2]! + loGrid[r * 2 + 1]!;
              price = loP0 + (r + 0.5) * rowP;
            } else {
              if (!hiGrid) continue;
              const ri = r - hLo;
              val = hiGrid[ri * 2]! + hiGrid[ri * 2 + 1]!;
              price = message.p1 + (ri + 0.5) * rowP;
            }
            if (!(val > 0)) continue;
            sv.push(val); sd.push(Math.abs(price - mid) / mid); sx.push(x); sy.push(r < hLo ? r - hLo : message.h + r - hLo);
          }
        }
        gap = { sv, sd, sx, sy, n: geom.n };
      }
      const res = wallsScores(v, message.w, message.h, { p0: message.p0, p1: message.p1 }, mids!, lit, gap, box, sigma);
      gScore = res.s;
      if (res.info) groups.push({ kind: group.kind, lo: res.info.m, hi: res.info.Hfar });
    }
    if (!data) { data = gGrid; score = gScore; }
    else {
      for (let i = 0; i < data.length; i++) data[i]! += gGrid[i]!;
      score = mergeScores(score!, gScore, score!);
    }
  }
  if (!data) { data = new Float32Array(cells * 2); score = new Float32Array(cells).fill(SCORE_SENTINEL); }
  pruneFixed();
  const coins = message.coins === true;
  if (coins) gridInCoins(data, message.w, message.h, message.p0, message.p1);
  const kernel = lap();
  const blur = 0;
  const stats = quantiles(data); const quant = lap();
  stats.ms = { prep, kernel, blur, quant }; stats.step = finest;
  scope.postMessage({ type: 'raster', id: message.id, w: message.w, h: message.h, data, stats, busyMs: performance.now() - started, coins, scale, score: score!, groups }, [data.buffer, score!.buffer]);
}

/** Bid and ask within each of the nested bands (`radii`, ascending) of the books' own price in each pixel column, in USD and in coins, summed over venues (`depthBands`). */
function depth(message: Extract<WorkerIn, { type: 'depth' }>): void {
  const held = recorded.current;
  const stores = message.enabled.map(id => held.get(id)).filter((rec): rec is Store => rec !== undefined);
  const { k, bid, ask, bidCoin, askCoin, present, centred, mid } = depthBands(stores, recorded.stepMs, message.t0, message.t1, message.w, message.radii);
  // The books as they stand now (their live columns), which the table reads at the live edge whatever the zoom: those the recorder would
  // sample, no older than its STALE_MS by the frame's own clock (a frame carries books up to four times that old).
  const lives = freshBooks(message.enabled, liveStamps, liveFrame.asOf, STALE_MS).map(id => liveColumnFor(id)).filter((rec): rec is Store & { minute: number } => rec !== undefined);
  const newest = lives.length ? depthNow(lives, Math.max(...lives.map(rec => rec.minute)), message.radii, liveFrame.now) : null;
  // `present` counts the books held (a market with none at all is not among the stores): the pane compares it with the markets it asked for.
  // `mid`, the price each pixel column's bands were centred on: the map shades the band under the pointer there (depth-zone.ts).
  scope.postMessage({ type: 'depth', id: message.id, w: message.w, k, bid, ask, bidCoin, askCoin, present, centred, mid, stepMs: recorded.stepMs, newest }, [bid.buffer, ask.buffer, bidCoin.buffer, askCoin.buffer, present.buffer, centred.buffer, mid.buffer]);
}

/**
 * Which instruments make up one cell of the map, so the popup can say where the liquidity under the pointer comes from, and, when `reach` is
 * asked, how many of them had a book reaching the cell's prices then (`reachInCell`), read from the same columns in the same pass.
 */
function cell(message: Extract<WorkerIn, { type: 'cell' }>): void {
  const held = recorded.current, recordedStepMs = recorded.stepMs;
  const useLive = recordedStepMs === COLUMN_MS, items: CellShare[] = [], reaches: Map<number, Reach>[] = [];
  const { t0, t1, p0, p1 } = message;
  for (const id of message.enabled) {
    const rec = held.get(id), lv = useLive ? liveColumnFor(id) : undefined;
    const r = rec ? shareInCell(rec, recordedStepMs, t0, t1, p0, p1, lv?.minute) : { bid: 0, ask: 0 };
    const l = lv ? shareInCell(lv, COLUMN_MS, t0, t1, p0, p1) : { bid: 0, ask: 0 };
    const bid = r.bid + l.bid, ask = r.ask + l.ask;
    if (bid > 0 || ask > 0) items.push({ id, bid, ask });
    if (!message.reach) continue;
    const reach = new Map<number, Reach>();
    if (rec) reachInCell(rec, recordedStepMs, t0, t1, p0, p1, lv?.minute ?? Infinity, true, reach);
    if (lv) reachInCell(lv, COLUMN_MS, t0, t1, p0, p1, Infinity, false, reach);
    reaches.push(reach);
  }
  scope.postMessage({ type: 'cell', id: message.id, items, reach: message.reach ? cellReach(reaches, message.enabled.length) : null });
}

/**
 * Liquidity Tracker over the recorded columns (each venue's own, kept with its minutes), with the live column replacing its own minute at
 * one-minute steps: one instant's book, measured from its own touch.
 */
function lt(message: Extract<WorkerIn, { type: 'lt' }>): void {
  const stepMs = message.lane ? laneStepMs : recorded.stepMs, useLive = stepMs === COLUMN_MS, held = recorded.current;
  const stores: LtStore[] = [];
  message.enabled.forEach((id, owner) => {
    const rec = message.lane ? lane.get(id) : held.get(id), lv = useLive ? liveColumnFor(id) : undefined;
    if (rec) stores.push({ ...rec, cutoff: lv?.minute, owner });
    if (lv) stores.push({ ...lv, instant: true, owner });
  });
  const out = ltSeries(stores, message.t0, message.t1, stepMs, message.params, message.parts ? message.enabled.length : 0), parts = out.parts;
  const buffers: Transferable[] = [out.times.buffer, out.bid.buffer, out.ask.buffer];
  if (parts) for (const a of [parts.bid, parts.ask, parts.wBid, parts.wAsk]) if (a) buffers.push(a.buffer);
  if (out.approx) buffers.push(out.approx.buffer);
  scope.postMessage({ type: 'lt', id: message.id, times: out.times, bid: out.bid, ask: out.ask, estimated: out.estimated, stepMs, parts, approx: out.approx }, buffers);
}

const pendingMessages: WorkerIn[] = [];
function handleMessage(message: WorkerIn): void {
  try {
    if (!kernels) throw new Error('Kernels are not ready');
    if (message.type === 'columns') {
      recorded.set(message.stepMs, message.instruments);
      for (const set of message.instruments) if (set.step > 0) { if (steps.get(set.id) !== set.step) live.delete(set.id); steps.set(set.id, set.step); }
    } else if (message.type === 'columnsTail') {
      recorded.tail(message.stepMs, message.from, message.instruments);
      for (const set of message.instruments) if (set.step > 0) { if (steps.get(set.id) !== set.step) live.delete(set.id); steps.set(set.id, set.step); }
    } else if (message.type === 'columnsRange') {
      const fillOnly = message.fillOnly === true, overlay = message.overlay === true;
      const heldIds = new Set(recorded.ids(message.stepMs));
      const sets = fillOnly
        ? message.instruments.filter(set => {
            if (heldIds.has(set.id)) return true;
            // Never allow an archive-only fill to install a conflicting price grid next to an already-live book grid.
            const liveStep = steps.get(set.id);
            return !liveStep || !(set.step > 0) || liveStep === set.step;
          })
        : message.instruments;
      recorded.range(message.stepMs, message.from, message.to, sets, fillOnly, overlay);
      for (const set of sets) if (set.step > 0 && !steps.has(set.id)) { live.delete(set.id); steps.set(set.id, set.step); }
    } else if (message.type === 'columnsUse') recorded.use(message.stepMs);
    else if (message.type === 'columnsDrop') recorded.drop(message.stepMs, message.ids);
    else if (message.type === 'live') {
      const bookIds = message.books.map(book => book.id);
      dropAbsent(liveBooks, bookIds);
      dropAbsent(live, bookIds);
      dropAbsent(liveStamps, bookIds);
      // A source that sends no time of its own: its newest book's, on the same clock as the books' own times.
      const newestBook = message.books.reduce((at, book) => Math.max(at, Number.isFinite(book.timestamp) ? book.timestamp : -Infinity), -Infinity);
      liveFrame = { now: message.now, asOf: Number.isFinite(message.asOf) ? message.asOf! : Number.isFinite(newestBook) ? newestBook : message.now };
      for (const book of message.books) {
        // Keep `steps` populated eagerly so `columnsRange` `fillOnly` live-grid guard (`TileGapHealer`) always sees live book grids.
        if (!steps.has(book.id)) {
          const ref = book.bids.hi[0] ?? book.asks.lo[0];
          if (ref) steps.set(book.id, gridStepFor(ref));
        }
        liveBooks.set(book.id, { book, now: message.now });
        live.delete(book.id);
        liveStamps.set(book.id, book.timestamp);
      }
    } else if (message.type === 'ltLane') {
      laneStepMs = message.stepMs;
      lane = new Map(message.instruments.map(item => [item.id, { step: 0, times: item.times, counts: new Uint32Array(item.times.length), bins: new Int32Array(0), bid: new Float32Array(0), ask: new Float32Array(0), lt: item.values, ltStride: LT_FIELDS }]));
    } else if (message.type === 'depth') depth(message);
    else if (message.type === 'lt') lt(message);
    else if (message.type === 'cell') cell(message);
    else raster(message);
  } catch (error) { scope.postMessage({ type: 'error', message: error instanceof Error ? error.message : String(error) }); }
}

scope.onmessage = event => {
  if (!kernels) { pendingMessages.push(event.data); return; }
  handleMessage(event.data);
};
loadKernels().then(
  loaded => {
    kernels = loaded;
    for (const queued of pendingMessages.splice(0)) handleMessage(queued);
    scope.postMessage({ type: 'ready' });
  },
  error => scope.postMessage({ type: 'error', message: String(error) }),
);
