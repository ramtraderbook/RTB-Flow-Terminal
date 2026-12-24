// RTB: incremental per-bar cache for the footprint signal detectors. Results are kept per bar and per detector/options,
// refreshed only when their own bar, step, options, prints or a baseline they read change (never the whole load on a live update).
import type { Bar } from '../types.ts';
import type { FootprintData } from '../../panes/footprint.ts';
import { FOOTPRINT_SETTLE_MS } from '../../panes/footprint.ts';
import { valueOf } from '../value.ts';
import { WARMUP } from '../../anomaly.ts';
import { BIG_ORDER_FLOOR_USD, bigOrdersFrom, type BigOrderLike, type BigOrdersOptions, type BigOrdersResult } from './big-orders.ts';
import { binRows, candleExact, type BinRow, type SignalContext } from './common.ts';
import { exhaustionFrom, EXHAUSTION_DEFAULTS, type ExhaustionOptions, type ExhaustionResult } from './exhaustion.ts';
import { pocPathOf, type PocPathResult, type PocPoint } from './poc-path.ts';
import { unfinishedFrom, UNFINISHED_DEFAULTS, type UnfinishedOptions, type UnfinishedResult } from './unfinished.ts';
import { unusualFromCells, judgeWindow, UNUSUAL_DEFAULTS, type UnusualCell, type UnusualOptions, type UnusualResult } from './unusual.ts';
import { scaledUsd } from '../../coin.ts';
import { PRINTS_PER_ANSWER } from '../../../shared/prints.ts';

interface ParsedRows { step: number; map: Map<number, BinRow>; cells: BinRow[] }
interface UnusualSlot { result: UnusualResult | undefined; baselineTimes: number[] | null; baselineSigs: number[] | null; builtData: number; builtClock: number }
interface BigOrderSlot { result: BigOrdersResult; token: string }
interface Entry {
  t: number; bar: Bar; sig: number; rowSig: number; seenTag: number;
  rowsRef: Bar['rows']; rowsLen: number; minutes: number | undefined;
  parsed?: ParsedRows;
  exact?: { tfMs: number; clockEpoch: number; value: boolean };
  unfinished?: Map<string, UnfinishedResult>;
  exhaustion?: Map<string, ExhaustionResult>;
  unusual?: Map<string, UnusualSlot>;
  bigOrders?: Map<string, BigOrderSlot>;
  poc?: { step: number; value: { low: number; price: number } | null };
}
interface PrintIndex {
  printsRef: readonly BigOrderLike[]; rev: number | string; tfMs: number; structureEpoch: number;
  slices: Map<number, BigOrderLike[]>;
  tokens: Map<number, string>;
}
interface CachedObject { epoch: number; printEpoch: number; value: unknown }

const fbuf = new ArrayBuffer(8), f64 = new Float64Array(fbuf), u32 = new Uint32Array(fbuf);
function mix(h: number, x: number): number {
  if (!Number.isFinite(x)) return Math.imul(h ^ 0x7ff00000, 16777619) >>> 0;
  f64[0] = x;
  let out = Math.imul(h ^ u32[0]!, 16777619) >>> 0;
  out = Math.imul(out ^ u32[1]!, 16777619) >>> 0;
  return out;
}
function hashRows(rows: Bar['rows']): number {
  let h = 2166136261 >>> 0;
  h = mix(h, rows.length);
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i]!;
    h = mix(h, r[0]); h = mix(h, r[1]); h = mix(h, r[2]);
  }
  return h >>> 0;
}
function hashBar(bar: Bar, rowSig: number): number {
  let h = 2166136261 >>> 0;
  h = mix(h, bar.t);
  h = mix(h, bar.minutes === undefined ? -1 : bar.minutes);
  h = mix(h, rowSig);
  return h >>> 0;
}

const EMPTY_PRINTS: readonly BigOrderLike[] = Object.freeze([]);
const resolvedUnfinished = (o: Partial<UnfinishedOptions> = {}) => ({ minShare: Math.max(0, o.minShare ?? UNFINISHED_DEFAULTS.minShare) });
const resolvedExhaustion = (o: Partial<ExhaustionOptions> = {}) => ({
  minRows: Math.max(1, Math.floor(o.minRows ?? EXHAUSTION_DEFAULTS.minRows)),
  minStartShare: Math.max(0, o.minStartShare ?? EXHAUSTION_DEFAULTS.minStartShare),
  strict: o.strict ?? EXHAUSTION_DEFAULTS.strict,
});
const resolvedUnusual = (o: Partial<UnusualOptions> = {}) => ({
  length: Math.max(1, Math.floor(o.length ?? UNUSUAL_DEFAULTS.length)),
  mult: Number.isFinite(o.mult ?? UNUSUAL_DEFAULTS.mult) ? (o.mult ?? UNUSUAL_DEFAULTS.mult) : UNUSUAL_DEFAULTS.mult,
});

export class SignalsCache {
  /** Detector invocations performed, per detector (tests prove incremental work and nothing on an unchanged frame). */
  readonly work = { unfinished: 0, exhaustion: 0, unusual: 0, bigOrders: 0, pocPoint: 0 };
  get computations(): number { return this.work.unfinished + this.work.exhaustion + this.work.unusual + this.work.bigOrders + this.work.pocPoint; }

  #entries = new Map<number, Entry>();
  #sortedTimes: number[] = [];
  #version = -1;
  #barsMap: Map<number, Bar> | undefined;
  #barCount = -1;
  #step = Number.NaN;
  #dataEpoch = 0;
  #clockEpoch = 0;
  #epoch = 0;
  #structureEpoch = 0;
  #lastNow = Number.NaN;
  #lastSource = Number.NaN;
  #tfMs = Number.NaN;
  #printIndex: PrintIndex | undefined;
  #printEpoch = 0;
  #cached = new Map<string, CachedObject>();
  #changeLog: { epoch: number; minT: number }[] = [];
  #scratchByBin = new Map<number, number[]>();
  #scratchUsed: number[] = [];
  #syncTag = 0;

  // ---- sync: data changes (content/keys/step) and clock boundary crossings only ------------------------------------------

  #syncData(data: Pick<FootprintData, 'version' | 'step' | 'bars'>): void {
    const stepChanged = data.step !== this.#step;
    const mapChanged = data.bars !== this.#barsMap || data.bars.size !== this.#barCount;
    if (data.version === this.#version && !mapChanged && !stepChanged) return;
    let structural = false, content = false, changedMin = Infinity;
    const sameShape = data.bars === this.#barsMap && data.bars.size === this.#barCount;
    const tag = sameShape ? 0 : ++this.#syncTag;
    for (const [t, bar] of data.bars) {
      let e = this.#entries.get(t);
      if (!e) {
        const rowSig = hashRows(bar.rows), sig = hashBar(bar, rowSig);
        e = { t, bar, sig, rowSig, seenTag: tag, rowsRef: bar.rows, rowsLen: bar.rows.length, minutes: bar.minutes };
        this.#entries.set(t, e);
        structural = true; content = true;
        if (t < changedMin) changedMin = t;
        continue;
      }
      if (!sameShape) e.seenTag = tag;
      // Bars in FootprintData are immutable (an answer replaces changed bars); unchanged bars are skipped without hashing.
      const rowsRefChanged = e.rowsRef !== bar.rows || e.rowsLen !== bar.rows.length;
      const minutesChanged = e.minutes !== bar.minutes;
      if (e.bar === bar && !rowsRefChanged && !minutesChanged) continue;
      const rowSig = rowsRefChanged ? hashRows(bar.rows) : e.rowSig;
      const rowsChanged = rowSig !== e.rowSig;
      const sig = hashBar(bar, rowSig);
      e.bar = bar; e.rowsRef = bar.rows; e.rowsLen = bar.rows.length; e.minutes = bar.minutes;
      if (rowsChanged || minutesChanged || sig !== e.sig) {
        e.sig = sig; e.rowSig = rowSig; e.exact = undefined;
        if (rowsChanged) {
          e.parsed = undefined; e.poc = undefined;
          e.unfinished = undefined; e.exhaustion = undefined; e.unusual = undefined;
        }
        content = true;
        if (t < changedMin) changedMin = t;
      }
    }
    if (!sameShape) for (const [t, e] of this.#entries) if (e.seenTag !== tag) { this.#entries.delete(t); structural = true; content = true; if (t < changedMin) changedMin = t; }
    if (stepChanged) {
      for (const e of this.#entries.values()) {
        e.parsed = undefined; e.poc = undefined;
        e.unfinished = undefined; e.exhaustion = undefined; e.unusual = undefined; e.bigOrders = undefined;
        e.exact = undefined;
      }
      content = true; changedMin = -Infinity;
    }
    if (structural) {
      this.#sortedTimes = [...this.#entries.keys()].sort((a, b) => a - b);
      this.#structureEpoch++;
    }
    this.#version = data.version; this.#barsMap = data.bars; this.#barCount = data.bars.size; this.#step = data.step;
    if (content) {
      this.#dataEpoch++; this.#epoch++;
      this.#changeLog.push({ epoch: this.#dataEpoch, minT: changedMin });
      if (this.#changeLog.length > 64) this.#changeLog.splice(0, this.#changeLog.length - 64);
    }
  }

  #hasTimeIn(loExclusive: number, hiInclusive: number): boolean {
    if (!(hiInclusive > loExclusive)) return false;
    const times = this.#sortedTimes;
    let lo = 0, hi = times.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (times[mid]! <= loExclusive) lo = mid + 1; else hi = mid; }
    return lo < times.length && times[lo]! <= hiInclusive;
  }

  /** Exactness of any bar only changes when the clock crosses that bar's own end (`t + tf`) or settlement end (`t + tf + SETTLE`). */
  #syncClock(ctx: SignalContext): void {
    const tf = ctx.tfMs, now = ctx.now, source = ctx.sourceNow ?? ctx.now;
    if (tf !== this.#tfMs) {
      this.#tfMs = tf; this.#clockEpoch++; this.#epoch++;
      this.#lastNow = now; this.#lastSource = source;
      return;
    }
    if (Number.isNaN(this.#lastNow)) { this.#lastNow = now; this.#lastSource = source; return; }
    if (now === this.#lastNow && source === this.#lastSource) return;
    let crossed = false;
    if (now < this.#lastNow || source < this.#lastSource) crossed = true;
    else if (tf > 0) {
      if (this.#hasTimeIn(this.#lastNow - tf, now - tf)) crossed = true;
      else if (this.#hasTimeIn(this.#lastSource - tf - FOOTPRINT_SETTLE_MS, source - tf - FOOTPRINT_SETTLE_MS)) crossed = true;
    } else crossed = true;
    this.#lastNow = now; this.#lastSource = source;
    if (crossed) { this.#clockEpoch++; this.#epoch++; }
  }

  #sync(data: Pick<FootprintData, 'version' | 'step' | 'bars'>, ctx: SignalContext): void {
    this.#syncData(data);
    this.#syncClock(ctx);
  }

  #exactOf(entry: Entry, ctx: SignalContext): boolean {
    const held = entry.exact;
    if (held && held.tfMs === ctx.tfMs && held.clockEpoch === this.#clockEpoch) return held.value;
    const value = candleExact(entry.bar, ctx);
    entry.exact = { tfMs: ctx.tfMs, clockEpoch: this.#clockEpoch, value };
    return value;
  }

  #parsedOf(entry: Entry): ParsedRows {
    const step = this.#step;
    if (!entry.parsed || entry.parsed.step !== step) {
      const map = binRows(entry.bar.rows, step);
      entry.parsed = { step, map, cells: [...map.values()] };
    }
    return entry.parsed;
  }

  #unfinishedAtSynced(entry: Entry, ctx: SignalContext, options: UnfinishedOptions): UnfinishedResult {
    const key = `${ctx.tfMs}|${options.minShare}`;
    let held = entry.unfinished?.get(key);
    if (!held) {
      this.work.unfinished++;
      held = unfinishedFrom(this.#parsedOf(entry).cells, this.#exactOf(entry, ctx), options);
      if (!entry.unfinished) entry.unfinished = new Map();
      entry.unfinished.set(key, held);
      return held;
    }
    const exact = this.#exactOf(entry, ctx);
    if (held.exact !== exact) { held = { ...held, exact }; entry.unfinished!.set(key, held); }
    return held;
  }

  #exhaustionAtSynced(entry: Entry, ctx: SignalContext, options: ExhaustionOptions): ExhaustionResult {
    const key = `${ctx.tfMs}|${options.minRows}|${options.minStartShare}|${options.strict}`;
    let held = entry.exhaustion?.get(key);
    if (!held) {
      this.work.exhaustion++;
      const parsed = this.#parsedOf(entry);
      held = exhaustionFrom(parsed.map, this.#exactOf(entry, ctx), options);
      if (!entry.exhaustion) entry.exhaustion = new Map();
      entry.exhaustion.set(key, held);
      return held;
    }
    const exact = this.#exactOf(entry, ctx);
    if (held.exact !== exact) { held = { ...held, exact }; entry.exhaustion!.set(key, held); }
    return held;
  }

  /** The previous `length` exact closed bars before `t`, chronological, or null when fewer exist. */
  #findBaseline(t: number, length: number, ctx: SignalContext): Entry[] | null {
    const times = this.#sortedTimes;
    let lo = 0, hi = times.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (times[mid]! < t) lo = mid + 1; else hi = mid; }
    const picked: Entry[] = [];
    for (let i = lo - 1; i >= 0 && picked.length < length; i--) {
      const e = this.#entries.get(times[i]!);
      if (!e || !this.#exactOf(e, ctx)) continue;
      picked.push(e);
    }
    if (picked.length < length) return null;
    picked.reverse();
    return picked;
  }

  /** Whether the previous `length` exact bars still are the stored baseline (times and row-content hashes), without allocating. */
  #baselineMatches(t: number, length: number, ctx: SignalContext, storedTimes: readonly number[], storedSigs: readonly number[]): boolean {
    if (storedTimes.length !== length) return false;
    const times = this.#sortedTimes;
    let lo = 0, hi = times.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (times[mid]! < t) lo = mid + 1; else hi = mid; }
    let k = length - 1;
    for (let i = lo - 1; i >= 0 && k >= 0; i--) {
      const e = this.#entries.get(times[i]!);
      if (!e || !this.#exactOf(e, ctx)) continue;
      if (e.t !== storedTimes[k] || e.rowSig !== storedSigs[k]) return false;
      k--;
    }
    return k < 0;
  }

  #hasFullBaseline(t: number, length: number, ctx: SignalContext): boolean {
    const times = this.#sortedTimes;
    let lo = 0, hi = times.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (times[mid]! < t) lo = mid + 1; else hi = mid; }
    let found = 0;
    for (let i = lo - 1; i >= 0 && found < length; i--) {
      const e = this.#entries.get(times[i]!);
      if (e && this.#exactOf(e, ctx)) found++;
    }
    return found >= length;
  }

  /** Whether any data change since `builtData` could touch a baseline of the bar at `t` (changes at or after `t` never do). */
  #dataChangeAffects(t: number, builtData: number): boolean {
    if (builtData >= this.#dataEpoch) return false;
    const log = this.#changeLog;
    for (let i = log.length - 1; i >= 0; i--) {
      const entry = log[i]!;
      if (entry.epoch <= builtData) break;
      if (entry.minT < t) return true;
    }
    return false;
  }

  #unusualAtSynced(entry: Entry, ctx: SignalContext, options: UnusualOptions): UnusualResult | undefined {
    const key = `${ctx.tfMs}|${options.length}|${options.mult}`;
    let map = entry.unusual;
    if (!map) { map = new Map(); entry.unusual = map; }
    let slot = map.get(key);
    if (slot) {
      let valid = slot.builtData === this.#dataEpoch && slot.builtClock === this.#clockEpoch;
      if (!valid) {
        const dataAffects = this.#dataChangeAffects(entry.t, slot.builtData);
        if (!dataAffects && slot.builtClock === this.#clockEpoch) {
          slot.builtData = this.#dataEpoch; valid = true;
        } else {
          valid = slot.baselineTimes === null || slot.baselineSigs === null
            ? !this.#hasFullBaseline(entry.t, options.length, ctx)
            : this.#baselineMatches(entry.t, options.length, ctx, slot.baselineTimes, slot.baselineSigs);
          if (valid) { slot.builtData = this.#dataEpoch; slot.builtClock = this.#clockEpoch; }
        }
      }
      if (valid) {
        const exact = this.#exactOf(entry, ctx);
        if (slot.result && slot.result.exact !== exact) slot.result = { ...slot.result, exact };
        return slot.result;
      }
    }
    this.work.unusual++;
    const base = this.#findBaseline(entry.t, options.length, ctx);
    let result: UnusualResult | undefined, baselineTimes: number[] | null = null, baselineSigs: number[] | null = null;
    if (base) {
      baselineTimes = base.map(e => e.t);
      baselineSigs = base.map(e => e.rowSig);
      const byBin = this.#scratchByBin, used = this.#scratchUsed;
      for (const bin of used) this.#scratchByBin.get(bin)!.length = 0;
      used.length = 0;
      let rowsSeen = 0;
      for (const be of base) {
        for (const cell of this.#parsedOf(be).cells) {
          const volume = cell.buy + cell.sell;
          if (!(volume > 0)) continue;
          let list = byBin.get(cell.bin);
          if (!list) { list = []; byBin.set(cell.bin, list); }
          if (list.length === 0) used.push(cell.bin);
          list.push(volume);
          rowsSeen++;
        }
      }
      result = unusualFromCells(this.#parsedOf(entry).cells, byBin, rowsSeen, this.#exactOf(entry, ctx), options.mult);
    }
    map.set(key, { result, baselineTimes, baselineSigs, builtData: this.#dataEpoch, builtClock: this.#clockEpoch });
    return result;
  }

  /** Index of `t` in the sorted loaded bar starts, or -1. */
  #indexOfTime(t: number): number {
    const times = this.#sortedTimes;
    let lo = 0, hi = times.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (times[mid]! < t) lo = mid + 1; else hi = mid; }
    return lo < times.length && times[lo] === t ? lo : -1;
  }

  /**
   * Batch unusual pass for a sorted list of requested bars: keeps one rolling baseline window (last K exact bars, per-bin value
   * arrays with a head index) for the whole pass, so a full day reads each baseline row once instead of rebuilding K bars per candle.
   * Cached slots still valid are reused; only missing/stale bars are recomputed and counted.
   */
  #unusualBatch(ctx: SignalContext, options: UnusualOptions, list: readonly number[], all: boolean): Map<number, UnusualResult | undefined> {
    const out = new Map<number, UnusualResult | undefined>();
    if (!list.length) return out;
    const times = this.#sortedTimes, K = options.length, key = `${ctx.tfMs}|${K}|${options.mult}`;
    const wanted = all ? null : new Set(list);
    const startT = all ? times[0]! : list[0]!, endT = all ? times[times.length - 1]! : list[list.length - 1]!;
    if (startT === undefined || endT === undefined) return out;
    const firstIdx = this.#indexOfTime(startT), lastIdx = this.#indexOfTime(endT);
    if (firstIdx < 0) return out;
    interface BinWindow { values: number[]; head: number }
    const bins = new Map<number, BinWindow>(), queue: Entry[] = [];
    let rowsSeen = 0;
    const addEntry = (e: Entry): void => {
      for (const cell of this.#parsedOf(e).cells) {
        const volume = cell.buy + cell.sell;
        if (!(volume > 0)) continue;
        let win = bins.get(cell.bin);
        if (!win) { win = { values: [], head: 0 }; bins.set(cell.bin, win); }
        win.values.push(volume);
        rowsSeen++;
      }
      queue.push(e);
      if (queue.length > K) {
        const old = queue.shift()!;
        for (const cell of this.#parsedOf(old).cells) {
          const volume = cell.buy + cell.sell;
          if (!(volume > 0)) continue;
          const win = bins.get(cell.bin)!;
          win.head++;
          rowsSeen--;
          if (win.head === win.values.length) { win.values.length = 0; win.head = 0; }
        }
      }
    };
    // Seed the rolling window with the last K exact bars before the first requested bar.
    const seed: Entry[] = [];
    for (let i = firstIdx - 1; i >= 0 && seed.length < K; i--) {
      const e = this.#entries.get(times[i]!);
      if (e && this.#exactOf(e, ctx)) seed.push(e);
    }
    seed.reverse();
    for (const e of seed) addEntry(e);
    for (let i = firstIdx; i <= lastIdx; i++) {
      const entry = this.#entries.get(times[i]!);
      if (!entry) continue;
      const exact = this.#exactOf(entry, ctx);
      const asked = wanted === null || wanted.has(entry.t);
      if (asked) {
        let map = entry.unusual;
        if (!map) { map = new Map(); entry.unusual = map; }
        let slot = map.get(key);
        let valid = false;
        if (slot) {
          if (slot.builtData === this.#dataEpoch && slot.builtClock === this.#clockEpoch) valid = true;
          else {
            const dataAffects = this.#dataChangeAffects(entry.t, slot.builtData);
            if (!dataAffects && slot.builtClock === this.#clockEpoch) { slot.builtData = this.#dataEpoch; valid = true; }
            else {
              const n = queue.length;
              if (slot.baselineTimes === null || slot.baselineSigs === null) valid = n < K;
              else if (n !== K || slot.baselineTimes.length !== K) valid = false;
              else {
                valid = true;
                for (let q = 0; q < K; q++) {
                  const be = queue[(queue.length - K + q)]!;
                  if (be.t !== slot.baselineTimes[q] || be.rowSig !== slot.baselineSigs![q]) { valid = false; break; }
                }
              }
              if (valid) { slot.builtData = this.#dataEpoch; slot.builtClock = this.#clockEpoch; }
            }
          }
        }
        if (slot && valid) {
          if (slot.result && slot.result.exact !== exact) slot.result = { ...slot.result, exact };
          out.set(entry.t, slot.result);
        } else {
          this.work.unusual++;
          const baselineTimes = queue.length === K ? queue.map(e => e.t) : null;
          const baselineSigs = queue.length === K ? queue.map(e => e.rowSig) : null;
          let result: UnusualResult | undefined;
          if (queue.length === K && rowsSeen >= WARMUP) {
            const flagged: UnusualCell[] = [];
            for (const cell of this.#parsedOf(entry).cells) {
              const volume = cell.buy + cell.sell;
              if (!(volume > 0)) continue;
              const win = bins.get(cell.bin);
              if (!win) continue;
              if (win.values.length - win.head < WARMUP) continue;
              const found = judgeWindow(win.values, win.head, volume, options.mult);
              if (found) flagged.push({ low: cell.low, volume, threshold: found.threshold, sigma: found.sigma });
            }
            if (flagged.length > 1) flagged.sort((a, b) => a.low - b.low);
            result = { exact, cells: flagged };
          }
          if (!map) { map = new Map(); entry.unusual = map; }
          map.set(key, { result, baselineTimes, baselineSigs, builtData: this.#dataEpoch, builtClock: this.#clockEpoch });
          out.set(entry.t, result);
        }
      }
      if (exact) addEntry(entry);
    }
    return out;
  }

  #pocValueOf(entry: Entry): { low: number; price: number } | null {
    const step = this.#step;
    if (!entry.poc || entry.poc.step !== step) {
      this.work.pocPoint++;
      const v = valueOf(entry.bar, step);
      entry.poc = { step, value: v ? { low: v.pocLow, price: v.poc } : null };
    }
    return entry.poc.value;
  }

  #pocPoint(entry: Entry, ctx: SignalContext): PocPoint | null {
    const value = this.#pocValueOf(entry);
    if (!value) return null;
    return { t: entry.t, start: entry.t, end: entry.t + ctx.tfMs, low: value.low, price: value.price, exact: this.#exactOf(entry, ctx) };
  }

  #ensurePrintIndex(prints: readonly BigOrderLike[], rev: number | string, tfMs: number): PrintIndex {
    const held = this.#printIndex;
    if (held && held.printsRef === prints && held.rev === rev && held.tfMs === tfMs && held.structureEpoch === this.#structureEpoch) return held;
    const times = this.#sortedTimes;
    const add = (slices: Map<number, BigOrderLike[]>, barT: number, p: BigOrderLike): number => {
      let list = slices.get(barT);
      if (!list) { list = []; slices.set(barT, list); }
      list.push(p);
      return barT;
    };
    const place = (slices: Map<number, BigOrderLike[]>, p: BigOrderLike): number | null => {
      let lo = 0, hi = times.length;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (times[mid]! <= p.t) lo = mid + 1; else hi = mid; }
      const idx = lo - 1;
      return idx >= 0 && p.t < times[idx]! + tfMs ? add(slices, times[idx]!, p) : null;
    };
    const hashSlice = (list: readonly BigOrderLike[]): string => {
      let h = 2166136261 >>> 0;
      for (const p of list) {
        h = mix(h, p.t); h = mix(h, p.usd); h = mix(h, p.price);
        h = mix(h, p.side === 'buy' ? 1 : 2);
        h = mix(h, p.lo ?? Number.NaN); h = mix(h, p.hi ?? Number.NaN);
      }
      return `${list.length}:${h >>> 0}`;
    };
    let slices: Map<number, BigOrderLike[]>, tokens: Map<number, string>;
    // Append-only fast path: live prints grow with the old prefix unchanged; only tail slices change.
    if (held && held.tfMs === tfMs && held.structureEpoch === this.#structureEpoch && prints.length > held.printsRef.length && prints.length <= held.printsRef.length + 64) {
      const old = held.printsRef, oldLen = old.length;
      let prefix = true;
      for (let i = 0; i < oldLen; i++) if (prints[i] !== old[i]) { prefix = false; break; }
      if (prefix) {
        const slices = held.slices, tokens = held.tokens;
        const touched = new Set<number>();
        for (let i = oldLen; i < prints.length; i++) {
          const t = place(slices, prints[i]!);
          if (t !== null) touched.add(t);
        }
        for (const t of touched) { const list = slices.get(t); if (list) tokens.set(t, hashSlice(list)); }
        this.#printIndex = { printsRef: prints, rev, tfMs, structureEpoch: this.#structureEpoch, slices, tokens };
        this.#printEpoch++;
        return this.#printIndex;
      }
    }
    slices = new Map(); tokens = new Map();
    let sorted = true;
    for (let i = 1; i < prints.length; i++) if (prints[i]!.t < prints[i - 1]!.t) { sorted = false; break; }
    if (sorted) {
      let j = -1;
      for (const p of prints) {
        while (j + 1 < times.length && times[j + 1]! <= p.t) j++;
        if (j >= 0 && p.t < times[j]! + tfMs) add(slices, times[j]!, p);
      }
    } else {
      for (const p of prints) place(slices, p);
    }
    for (const [t, list] of slices) tokens.set(t, hashSlice(list));
    this.#printIndex = { printsRef: prints, rev, tfMs, structureEpoch: this.#structureEpoch, slices, tokens };
    this.#printEpoch++;
    return this.#printIndex;
  }

  #bigOrdersAtSynced(entry: Entry, ctx: SignalContext, prints: readonly BigOrderLike[], rev: number | string, options: BigOrdersOptions): BigOrdersResult {
    const index = this.#ensurePrintIndex(prints, rev, ctx.tfMs);
    const minUsd = options.minUsd ?? scaledUsd(BIG_ORDER_FLOOR_USD);
    const cut = options.cut ?? prints.length >= PRINTS_PER_ANSWER;
    const token = index.tokens.get(entry.t) ?? '';
    const key = `${ctx.tfMs}|${this.#step}|${minUsd}`;
    let map = entry.bigOrders;
    if (!map) { map = new Map(); entry.bigOrders = map; }
    let slot = map.get(key);
    const exact = this.#exactOf(entry, ctx);
    if (slot && slot.token === token) {
      if (slot.result.exact !== exact || slot.result.cut !== cut) slot.result = { ...slot.result, exact, cut };
      return slot.result;
    }
    this.work.bigOrders++;
    const result = bigOrdersFrom(index.slices.get(entry.t) ?? EMPTY_PRINTS, entry.t, ctx.tfMs, this.#step, minUsd, cut, exact);
    map.set(key, { result, token });
    return result;
  }

  #requestedTimes(times: readonly number[] | undefined): number[] {
    if (!times) return this.#sortedTimes;
    return [...new Set(times)].sort((a, b) => a - b);
  }

  #object<T>(key: string, printEpoch: number, build: () => T): T {
    const held = this.#cached.get(key);
    if (held && held.epoch === this.#epoch && held.printEpoch === printEpoch) return held.value as T;
    const value = build();
    this.#cached.set(key, { epoch: this.#epoch, printEpoch, value });
    if (this.#cached.size > 32) {
      for (const oldKey of this.#cached.keys()) { if (oldKey !== key) { this.#cached.delete(oldKey); break; } }
    }
    return value;
  }

  // ---- public incremental API: per bar on demand + maps over requested times (default all loaded bars) -------------------

  unfinishedAt(data: Pick<FootprintData, 'version' | 'step' | 'bars'>, t: number, ctx: SignalContext, options: Partial<UnfinishedOptions> = {}): UnfinishedResult | undefined {
    this.#sync(data, ctx);
    const entry = this.#entries.get(t);
    return entry ? this.#unfinishedAtSynced(entry, ctx, resolvedUnfinished(options)) : undefined;
  }
  exhaustionAt(data: Pick<FootprintData, 'version' | 'step' | 'bars'>, t: number, ctx: SignalContext, options: Partial<ExhaustionOptions> = {}): ExhaustionResult | undefined {
    this.#sync(data, ctx);
    const entry = this.#entries.get(t);
    return entry ? this.#exhaustionAtSynced(entry, ctx, resolvedExhaustion(options)) : undefined;
  }
  unusualAt(data: Pick<FootprintData, 'version' | 'step' | 'bars'>, t: number, ctx: SignalContext, options: Partial<UnusualOptions> = {}): UnusualResult | undefined {
    this.#sync(data, ctx);
    const entry = this.#entries.get(t);
    return entry ? this.#unusualAtSynced(entry, ctx, resolvedUnusual(options)) : undefined;
  }
  pocPointAt(data: Pick<FootprintData, 'version' | 'step' | 'bars'>, t: number, ctx: SignalContext): PocPoint | null | undefined {
    this.#sync(data, ctx);
    const entry = this.#entries.get(t);
    return entry ? this.#pocPoint(entry, ctx) : undefined;
  }
  bigOrdersAt(data: Pick<FootprintData, 'version' | 'step' | 'bars'>, t: number, prints: readonly BigOrderLike[], printsRevision: number | string, ctx: SignalContext, options: BigOrdersOptions = {}): BigOrdersResult | undefined {
    this.#sync(data, ctx);
    const entry = this.#entries.get(t);
    return entry ? this.#bigOrdersAtSynced(entry, ctx, prints, printsRevision, options) : undefined;
  }

  unfinished(data: Pick<FootprintData, 'version' | 'step' | 'bars'>, ctx: SignalContext, options: Partial<UnfinishedOptions> = {}, times?: readonly number[]): ReadonlyMap<number, UnfinishedResult> {
    this.#sync(data, ctx);
    const opt = resolvedUnfinished(options), list = this.#requestedTimes(times);
    const key = `unfinished|${ctx.tfMs}|${opt.minShare}|${times ? list.join(',') : '*'}`;
    return this.#object(key, 0, () => {
      const map = new Map<number, UnfinishedResult>();
      for (const t of list) {
        const entry = this.#entries.get(t);
        if (entry) map.set(t, this.#unfinishedAtSynced(entry, ctx, opt));
      }
      return map;
    });
  }
  exhaustion(data: Pick<FootprintData, 'version' | 'step' | 'bars'>, ctx: SignalContext, options: Partial<ExhaustionOptions> = {}, times?: readonly number[]): ReadonlyMap<number, ExhaustionResult> {
    this.#sync(data, ctx);
    const opt = resolvedExhaustion(options), list = this.#requestedTimes(times);
    const key = `exhaustion|${ctx.tfMs}|${opt.minRows}|${opt.minStartShare}|${opt.strict}|${times ? list.join(',') : '*'}`;
    return this.#object(key, 0, () => {
      const map = new Map<number, ExhaustionResult>();
      for (const t of list) {
        const entry = this.#entries.get(t);
        if (entry) map.set(t, this.#exhaustionAtSynced(entry, ctx, opt));
      }
      return map;
    });
  }
  unusual(data: Pick<FootprintData, 'version' | 'step' | 'bars'>, ctx: SignalContext, options: Partial<UnusualOptions> = {}, times?: readonly number[]): ReadonlyMap<number, UnusualResult | undefined> {
    this.#sync(data, ctx);
    const opt = resolvedUnusual(options), all = times === undefined, list = this.#requestedTimes(times);
    const key = `unusual|${ctx.tfMs}|${opt.length}|${opt.mult}|${times ? list.join(',') : '*'}`;
    return this.#object(key, 0, () => {
      const entries: Entry[] = [];
      for (const t of list) { const e = this.#entries.get(t); if (e) entries.push(e); }
      const slotKey = `${ctx.tfMs}|${opt.length}|${opt.mult}`;
      let needsWork = 0;
      for (const e of entries) {
        const slot = e.unusual?.get(slotKey);
        if (!slot) { needsWork++; continue; }
        if (slot.builtData === this.#dataEpoch && slot.builtClock === this.#clockEpoch) continue;
        if (slot.builtClock === this.#clockEpoch && !this.#dataChangeAffects(e.t, slot.builtData)) {
          slot.builtData = this.#dataEpoch;
          continue;
        }
        needsWork++;
      }
      // A small live delta (e.g. the live candle + one just closed) refreshes only the affected bars inside the already-warm rolling batch.
      let mini: Map<number, UnusualResult | undefined> | null = null;
      if (needsWork > 0 && needsWork * 4 < entries.length && needsWork < 24) {
        const need: Entry[] = [];
        for (const e of entries) {
          const slot = e.unusual?.get(slotKey);
          if (!slot || slot.builtData !== this.#dataEpoch || slot.builtClock !== this.#clockEpoch) {
            if (!slot || slot.builtClock !== this.#clockEpoch || this.#dataChangeAffects(e.t, slot.builtData)) need.push(e);
          }
        }
        if (need.length > 0) {
          const span = this.#indexOfTime(need[need.length - 1]!.t) - this.#indexOfTime(need[0]!.t);
          if (span <= Math.max(4, opt.length * 2)) mini = this.#unusualBatch(ctx, opt, need.map(e => e.t), false);
          else return this.#unusualBatch(ctx, opt, list, all);
        }
      }
      if (needsWork > 0 && !mini) return this.#unusualBatch(ctx, opt, list, all);
      const map = new Map<number, UnusualResult | undefined>();
      for (const e of entries) {
        if (mini && mini.has(e.t)) { map.set(e.t, mini.get(e.t)); continue; }
        const slot = e.unusual?.get(slotKey);
        if (slot) { map.set(e.t, slot.result); continue; }
        map.set(e.t, this.#unusualAtSynced(e, ctx, opt));
      }
      return map;
    });
  }
  pocPath(data: Pick<FootprintData, 'version' | 'step' | 'bars'>, ctx: SignalContext, times?: readonly number[]): PocPathResult {
    this.#sync(data, ctx);
    const list = this.#requestedTimes(times);
    const key = `pocPath|${ctx.tfMs}|${times ? list.join(',') : '*'}`;
    return this.#object(key, 0, () => {
      const points: PocPoint[] = [], segments: PocPathResult['segments'] = [];
      let allExact = true, last: PocPoint | null = null;
      for (const t of list) {
        const entry = this.#entries.get(t);
        if (!entry) continue;
        const exact = this.#exactOf(entry, ctx);
        if (!exact) allExact = false;
        const point = this.#pocPoint(entry, ctx);
        if (!point) { last = null; continue; }
        points.push(point);
        if (!exact) { last = null; continue; }
        if (last && last.t + ctx.tfMs === point.t) segments.push({ from: last, to: point });
        last = point;
      }
      return { exact: allExact, points, segments };
    });
  }
  bigOrders(data: Pick<FootprintData, 'version' | 'step' | 'bars'>, prints: readonly BigOrderLike[], printsRevision: number | string, ctx: SignalContext, options: BigOrdersOptions = {}, times?: readonly number[]): ReadonlyMap<number, BigOrdersResult> {
    this.#sync(data, ctx);
    this.#ensurePrintIndex(prints, printsRevision, ctx.tfMs);
    const list = this.#requestedTimes(times), minUsd = options.minUsd ?? scaledUsd(BIG_ORDER_FLOOR_USD), cut = options.cut ?? prints.length >= PRINTS_PER_ANSWER;
    const key = `bigOrders|${ctx.tfMs}|${this.#step}|${minUsd}|${cut}|${this.#printEpoch}|${times ? list.join(',') : '*'}`;
    return this.#object(key, this.#printEpoch, () => {
      const map = new Map<number, BigOrdersResult>();
      for (const t of list) {
        const entry = this.#entries.get(t);
        if (entry) map.set(t, this.#bigOrdersAtSynced(entry, ctx, prints, printsRevision, options));
      }
      return map;
    });
  }
}

/** The page's shared cache for the footprint detectors (wired by the drawing task). */
export const signalsCache = new SignalsCache();
