// RTB: per-view signal frame built on the detectors' incremental cache (T18/T19). Nothing is recomputed per frame:
// the cache returns the same maps/results while data, settings, prints and clock exactness hold.
import type { BigOrderLike, BigOrdersResult } from './signals/big-orders.ts';
import { binOf } from '../../shared/footprint.ts';
import { SignalsCache, signalsCache } from './signals/cache.ts';
import type { SignalContext } from './signals/common.ts';
import type { ExhaustionResult } from './signals/exhaustion.ts';
import type { PocPathResult } from './signals/poc-path.ts';
import type { UnusualResult } from './signals/unusual.ts';
import { scaledUsd } from '../coin.ts';
import type { Bar } from './types.ts';
import type { FootprintSettings } from './settings.ts';
import { signalMinOrderUsd, signalSettingsKey, signalSwitches, signalAnyOn } from './signal-settings.ts';
import { notJudgedReason, setSignalsStatus } from './signal-status.ts';
import type { SignalOrdersInput, SignalRowInput } from './signal-geometry.ts';

export interface SignalPrintLike extends BigOrderLike { id?: string }
export interface SignalPrintBook<T extends SignalPrintLike = SignalPrintLike> { items: readonly T[]; version: number; /** The size from which the book still holds every order it was given (PrintBook.whole; absent in mocks). */ whole?: number }
export interface SignalPrintSource<T extends SignalPrintLike = SignalPrintLike> {
  prints: SignalPrintBook<T>;
  printsRevision: number | string;
  printsWithin(from: number, to: number): number;
  printsFrom(from: number, to: number): number;
}

export interface SignalFrameRequest {
  data: { readonly version: number; readonly step: number; readonly bars: ReadonlyMap<number, Bar> };
  /** Second load at the fixed fine step for exhaustion (absent: fall back to `data`, current tests). */
  fineData?: { readonly version: number; readonly step: number; readonly bars: ReadonlyMap<number, Bar> } | null;
  settings: FootprintSettings;
  view: { readonly t0: number; readonly t1: number };
  tfMs: number;
  now: number;
  sourceNow: number;
  replaying?: boolean;
  markets: readonly string[];
  prints?: SignalPrintSource | null;
  cache?: SignalsCache;
}

export interface OrderCoverage { /** A confirmed cap: the answer was cut at its limit above the requested size. */ cut: boolean; /** Coverage does not reach this candle or the chosen order size (window missing/outside or the book was trimmed). */ uncovered: boolean; /** No print source/book coverage yet for this candle. */ notLoaded?: boolean }

export interface SignalsFrame {
  active: boolean;
  settingsKey: string;
  ctx: SignalContext;
  /** Row step of the fine exhaustion load (falls back to the drawn step). */
  fineStep: number;
  visibleTimes: readonly number[];
  exhaustion: ReadonlyMap<number, ExhaustionResult>;
  unusual: ReadonlyMap<number, UnusualResult | undefined>;
  orders: ReadonlyMap<number, BigOrdersResult>;
  coverage: ReadonlyMap<number, OrderCoverage>;
  unjudged: ReadonlyMap<number, readonly string[]>;
  path: PocPathResult | null;
  notJudgedAny: boolean;
  ordersCut: boolean;
  ordersUncovered: boolean;
  reasons: readonly string[];
}

const EMPTY_MAP: ReadonlyMap<number, never> = new Map<number, never>();
const EMPTY_FRAME: SignalsFrame = Object.freeze({
  active: false, settingsKey: '', ctx: { step: 0, tfMs: 0, now: 0, sourceNow: 0 }, fineStep: 0,
  visibleTimes: Object.freeze([]), exhaustion: EMPTY_MAP, unusual: EMPTY_MAP, orders: EMPTY_MAP,
  coverage: EMPTY_MAP, unjudged: EMPTY_MAP, path: null, notJudgedAny: false, ordersCut: false, ordersUncovered: false, reasons: Object.freeze([]),
});

interface LastFrame {
  frame: SignalsFrame;
  dataVersion: number; step: number; fineKey: string; settingsKey: string; tfMs: number;
  exhaustion: unknown; unusual: unknown; path: unknown;
  ordersRefs: Map<number, unknown>;
  visibleKey: string; coverageKey: string; printsRev: unknown; printsRef: unknown;
  unjudgedKey: string;
}

/** The view's owner of signal frames: filters the print book once per version/market set, asks the cache only for bars in view. */
export class SignalsView {
  readonly cache: SignalsCache;
  /** The fine load's own cache: sharing one with the drawn rows would reset both on every frame. */
  readonly #fineCache = new SignalsCache();
  #last: LastFrame | null = null;
  #exMemo: { source: ReadonlyMap<number, ExhaustionResult>; key: string; map: ReadonlyMap<number, ExhaustionResult> } | null = null;
  #printsRef: readonly SignalPrintLike[] | null = null;
  #filtered: readonly SignalPrintLike[] = [];
  #filterKey = '';
  #covSource: SignalPrintSource | null = null;
  #covKey = '';
  #covMap: ReadonlyMap<number, OrderCoverage> = EMPTY_MAP;
  #covCut = false;
  #covUncovered = false;
  #covChar = '';

  constructor(cache: SignalsCache = signalsCache) { this.cache = cache; }

  /** The frame worked out for the current view (read by the row hover; never recomputes). */
  current(): SignalsFrame | null { return this.#last?.frame ?? null; }
  /** Reset the frame memory (e.g. context changed); the incremental cache stays shared. */
  reset(): void { this.#last = null; this.#printsRef = null; this.#filtered = []; this.#filterKey = ''; this.#covSource = null; this.#covKey = ''; this.#covMap = EMPTY_MAP; this.#covCut = false; this.#covUncovered = false; this.#covChar = ''; }
  /** Drop the current frame (every signal switch off): no stale hover lines remain. */
  clear(): void {
    if (this.#last?.frame.active) setSignalsStatus({ key: '', ordersCut: false, ordersUncovered: false, notJudged: false, reasons: [] });
    this.#last = null;
  }

  #filterPrints(req: SignalFrameRequest): { prints: readonly SignalPrintLike[]; rev: string } {
    const source = req.prints;
    if (!source) return { prints: [], rev: `${req.markets.join(',')}|none` };
    const items = source.prints.items;
    const marketsKey = req.markets.join(',');
    const replayCut = req.replaying === true ? req.now : 'live';
    const key = `${source.prints.version}|${marketsKey}|${replayCut}`;
    const refSame = this.#printsRef === items;
    if (refSame && this.#filterKey === key) return { prints: this.#filtered, rev: `${source.printsRevision}|${marketsKey}|${replayCut}` };
    const ids = new Set(req.markets);
    const out: SignalPrintLike[] = [];
    for (const p of items) {
      if (!p || typeof p.t !== 'number') continue;
      if (req.replaying === true && p.t > req.now) continue;
      if (ids.size && !ids.has(p.id ?? '')) continue;
      if (!ids.size) continue;
      out.push(p);
    }
    this.#printsRef = items; this.#filterKey = key; this.#filtered = out;
    return { prints: out, rev: `${source.printsRevision}|${marketsKey}|${replayCut}` };
  }

  frame(req: SignalFrameRequest): SignalsFrame {
    const sw = signalSwitches(req.settings), active = signalAnyOn(req.settings);
    if (!active || !(req.data.step > 0) || !(req.tfMs > 0) || !(req.view.t1 > req.view.t0)) {
      this.clear();
      this.#last = null;
      return EMPTY_FRAME;
    }
    const cache = req.cache ?? this.cache;
    const step = req.data.step, tfMs = req.tfMs, now = req.now, sourceNow = req.sourceNow ?? req.now;
    const ctx: SignalContext = { step, tfMs, now, sourceNow, replay: req.replaying === true };
    const visible: number[] = [];
    for (const [t, bar] of req.data.bars) {
      if (bar.t + tfMs < req.view.t0 || bar.t > req.view.t1) continue;
      visible.push(t);
    }
    visible.sort((a, b) => a - b);
    const visibleKey = visible.join(',');
    const settingsKey = signalSettingsKey(req.settings), fineKey = req.fineData === undefined ? 'fallback' : `${req.fineData?.version ?? 'null'}|${req.fineData?.step ?? 0}|${req.fineData?.bars.size ?? 0}`;
    const minUsd = scaledUsd(signalMinOrderUsd(req.settings));

    // Coverage of every visible candle from the hub's print window, kept per prints revision/book version and view.
    let coverage: ReadonlyMap<number, OrderCoverage> = EMPTY_MAP;
    let ordersCut = false, ordersUncovered = false, coverageKey = '';
    if (sw.orders) {
      const src = req.prints ?? null;
      const key = src
        ? `${tfMs}|${src.prints.version}|${src.prints.items.length}|${src.prints.whole ?? ''}|${src.printsRevision}|${minUsd}|${visibleKey}|${req.markets.join(',')}`
        : `none|${tfMs}|${minUsd}|${visibleKey}|${req.markets.join(',')}`;
      if (src === this.#covSource && key === this.#covKey) {
        coverage = this.#covMap; ordersCut = this.#covCut; ordersUncovered = this.#covUncovered; coverageKey = this.#covChar;
      } else {
        const map = new Map<number, OrderCoverage>(), chars: string[] = [];
        let cutAny = false, uncoveredAny = false;
        const whole = src && typeof src.prints.whole === 'number' && Number.isFinite(src.prints.whole) ? src.prints.whole : 0;
        for (const t of visible) {
          let c: OrderCoverage;
          if (!src) c = { cut: false, uncovered: false, notLoaded: true };
          else {
            const from = src.printsFrom(t, t + tfMs), within = src.printsWithin(t, t + tfMs);
            const finiteFrom = Number.isFinite(from), finiteWithin = Number.isFinite(within);
            if (!finiteFrom && !finiteWithin && src.prints.items.length === 0) c = { cut: false, uncovered: false, notLoaded: true };
            else if (!finiteFrom || !finiteWithin) c = { cut: false, uncovered: true, notLoaded: false };
            else {
              const floor = Math.max(from, within);
              if (floor > minUsd + 1e-9) {
                // A floor above the requested size is a confirmed cap unless the book's own trimmed floor dominates it.
                const trimmed = whole > minUsd + 1e-9 && floor <= whole + 0.005;
                c = trimmed ? { cut: false, uncovered: true, notLoaded: false } : { cut: true, uncovered: false, notLoaded: false };
              } else c = { cut: false, uncovered: false, notLoaded: false };
            }
          }
          map.set(t, c);
          if (c.cut) cutAny = true;
          if (c.uncovered || c.notLoaded) uncoveredAny = true;
          chars.push(c.notLoaded ? 'n' : c.uncovered ? 'u' : c.cut ? 'c' : '-');
        }
        coverageKey = chars.join('');
        this.#covSource = src; this.#covKey = key; this.#covMap = map; this.#covCut = cutAny; this.#covUncovered = uncoveredAny; this.#covChar = coverageKey;
        coverage = map; ordersCut = cutAny; ordersUncovered = uncoveredAny;
      }
    }
    const printsFiltered = sw.orders ? this.#filterPrints(req) : { prints: [] as readonly SignalPrintLike[], rev: `${req.markets.join(',')}|off` };
    const printsRef = req.prints ? printsFiltered.prints : null;
    const printsVersion = req.prints ? `${req.prints.prints.version}|${printsFiltered.rev}` : 'none';

    // Path times add the single loaded candle before the view when it meets the first one (segment entering the view).
    let pathTimes: number[] = visible;
    if (sw.pocPath && visible.length) {
      const prevT = visible[0]! - tfMs;
      const prev = req.data.bars.get(prevT);
      if (prev && !(req.replaying === true && prev.t + tfMs > now)) pathTimes = [prevT, ...visible];
    }

    // The detectors' incremental cache: calling it on unchanged inputs returns the very same maps/objects (zero detector work).
    // Exhaustion reads the fixed fine load; unusual cells, big orders and the POC path read the drawn rows.
    const fineReq = req.fineData;
    const fineAvailable = fineReq === undefined ? true : !!(fineReq && fineReq.step > 0 && fineReq.bars.size > 0);
    const fineCtx: SignalContext | null = fineReq && fineReq.step > 0 ? { step: fineReq.step, tfMs, now, sourceNow, replay: req.replaying === true } : null;
    const fineTimes = fineReq && fineCtx ? visible.filter(t => fineReq.bars.has(t)) : [];
    let exhaustion: ReadonlyMap<number, ExhaustionResult> = EMPTY_MAP;
    if (sw.exhaustion) {
      const source = fineReq === undefined ? cache.exhaustion(req.data as never, ctx, undefined, visible)
        : fineCtx && fineAvailable ? this.#fineCache.exhaustion(fineReq as never, fineCtx, undefined, fineTimes) : EMPTY_MAP;
      // The cache returns the same map while nothing changed; the copy for the visible bars is kept as long.
      if (this.#exMemo?.source !== source || this.#exMemo.key !== visibleKey) {
        const map = new Map<number, ExhaustionResult>();
        for (const t of visible) { const r = source.get(t); if (r) map.set(t, r); }
        this.#exMemo = { source, key: visibleKey, map };
      }
      exhaustion = this.#exMemo.map;
    }
    const unusual = sw.unusual ? cache.unusual(req.data as never, ctx, undefined, visible) : EMPTY_MAP;
    const path = sw.pocPath ? cache.pocPath(req.data as never, ctx, pathTimes) : null;
    const orders = new Map<number, BigOrdersResult>();
    const ordersRefs = new Map<number, unknown>();
    if (sw.orders) {
      const rev = printsFiltered.rev;
      for (const t of visible) {
        const cov = coverage.get(t) ?? { cut: false, uncovered: true, notLoaded: false };
        const got = cache.bigOrdersAt(req.data as never, t, printsFiltered.prints as readonly BigOrderLike[], rev, ctx, { minUsd, cut: cov.cut });
        if (got) { orders.set(t, got); ordersRefs.set(t, got); }
      }
    }

    // Unjudged answers (distinct from "nothing found"): e.g. unusual returns undefined for too little history, or a detector may report it.
    const unjudged = new Map<number, readonly string[]>();
    const reasons = new Set<string>();
    const markUnjudged = (t: number, value: unknown, fallback?: string): void => {
      const reason = notJudgedReason(value, fallback);
      if (!reason) return;
      const held = unjudged.get(t) ?? [];
      if (!held.includes(reason)) unjudged.set(t, [...held, reason].sort());
      reasons.add(reason);
    };
    if (sw.exhaustion) for (const t of visible) {
      if (fineReq === undefined) markUnjudged(t, exhaustion.get(t), 'range');
      else if (!fineAvailable || !fineReq || !fineReq.bars.has(t)) markUnjudged(t, undefined, 'fine-missing');
      else markUnjudged(t, exhaustion.get(t), 'range');
    }
    if (sw.unusual) for (const t of visible) markUnjudged(t, unusual.get(t), 'history');
    if (sw.orders) for (const t of visible) markUnjudged(t, orders.get(t), 'history');
    if (sw.pocPath && path) for (const p of path.points) markUnjudged(p.t, path, 'history');
    const unjudgedKey = [...unjudged.entries()].map(([t, r]) => `${t}:${r.join('+')}`).join(',');
    const reasonsArr = [...reasons].sort();

    // Reuse the last frame when every input that can change a result is the same object/value.
    const prev = this.#last;
    if (prev && prev.dataVersion === req.data.version && prev.step === step && prev.fineKey === fineKey && prev.settingsKey === settingsKey && prev.tfMs === tfMs
      && prev.exhaustion === exhaustion && prev.unusual === unusual && prev.path === path
      && prev.visibleKey === visibleKey && prev.coverageKey === coverageKey && prev.printsRev === printsVersion && prev.printsRef === printsRef
      && prev.unjudgedKey === unjudgedKey && prev.ordersRefs.size === ordersRefs.size
      && [...ordersRefs].every(([t, r]) => prev.ordersRefs.get(t) === r)) {
      return prev.frame;
    }
    const frame: SignalsFrame = {
      active: true, settingsKey, ctx, fineStep: fineCtx?.step ?? step, visibleTimes: visible,
      exhaustion, unusual, orders, coverage, unjudged, path,
      notJudgedAny: unjudged.size > 0, ordersCut, ordersUncovered, reasons: reasonsArr,
    };
    this.#last = { frame, dataVersion: req.data.version, step, fineKey, settingsKey, tfMs, exhaustion, unusual, path, ordersRefs, visibleKey, coverageKey, printsRev: printsVersion, printsRef, unjudgedKey };
    setSignalsStatus({ key: `${settingsKey}|${visibleKey}`, ordersCut, ordersUncovered, notJudged: unjudged.size > 0, reasons: reasonsArr });
    return frame;
  }
}

/** The row facts of one candle at one price row (for drawing and hover), keyed by rounded price bin.
 * With `allOrders` the hover sees every row's large orders; drawing omits that so only the strongest 3 rows are marked. */
export function rowSignalFacts(frame: SignalsFrame, barT: number, step: number, allOrders = false): Map<number, SignalRowInput> {
  const out = new Map<number, SignalRowInput>();
  const ensure = (low: number): SignalRowInput => {
    const key = Math.round(low / step);
    let held = out.get(key);
    if (!held) { held = {}; out.set(key, held); }
    return held;
  };
  // The fine extreme belongs to the drawn row that holds its middle, never the nearest row boundary.
  const drawnLowOf = (fineLow: number): number => binOf(fineLow + (frame.fineStep > 0 ? frame.fineStep : step) / 2, step) * step;
  const e = frame.exhaustion.get(barT);
  if (e) {
    const addRun = (rows: ExhaustionResult['high']): void => {
      if (!rows) return;
      const run = rows.rows, n = run.length, side = rows === e.high ? 'buy' : 'sell';
      if (!n) return;
      const list = run.map(row => ({ low: row.low, aggressor: row.aggressor }));
      let extreme = run[0]!;
      for (const row of run) if (side === 'buy' ? row.low > extreme.low : row.low < extreme.low) extreme = row;
      const f = ensure(drawnLowOf(extreme.low));
      const input: NonNullable<SignalRowInput['exhaustion']> = {
        exact: e.exact, width: 8.2, aggressor: extreme.aggressor, side, runIndex: n - 1, runLength: n, run: list,
        ...(rows.bands ? { bands: rows.bands } : {}), ...(rows.coins ? { coins: rows.coins } : {}), ...(rows.total !== undefined ? { total: rows.total } : {}),
      };
      const held = f.exhaustions ?? (f.exhaustion ? [f.exhaustion] : []);
      held.push(input);
      f.exhaustions = held;
      if (!f.exhaustion) f.exhaustion = input;
    };
    addRun(e.high); addRun(e.low);
  }
  const x = frame.unusual.get(barT);
  if (x) for (const cell of x.cells) ensure(cell.low).unusual = { exact: x.exact, cell };
  const o = frame.orders.get(barT);
  if (o) for (const row of allOrders ? o.rows : (o.markedRows ?? o.rows)) {
    const sides: Pick<SignalOrdersInput, 'buy' | 'sell'> = {};
    if (row.buy.count > 0) sides.buy = row.buy;
    if (row.sell.count > 0) sides.sell = row.sell;
    if (sides.buy || sides.sell) ensure(row.low).orders = { exact: o.exact, ...sides };
  }
  return out;
}

/** The facts of one visual row by its rounded low price (hover on a rowCellAt low). */
export function rowSignalFactsAt(frame: SignalsFrame, barT: number, step: number, low: number, allOrders = false): SignalRowInput | undefined {
  return rowSignalFacts(frame, barT, step, allOrders).get(Math.round(low / step));
}
