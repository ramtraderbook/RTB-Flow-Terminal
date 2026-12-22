import { archiveManifestArrived } from '../../rtb/archive/notice-coverage.ts'; // RTB: observe the manifest already fetched by this healer.
import type { ColumnSet, ColumnsFrame } from '../../shared/columns.ts';
import type { DataSource } from '../source.ts';
import { ArchiveClient, type ArchiveWorker } from './archive-client.ts';
import type { ArchiveChange, HeldWindow, TileFetch } from './archive-source.ts';
import { ARCHIVED_SET } from './gap-plan.ts';
import { parseTilesInfo, type TilesInfo } from './tiles.ts';

/**
 * Local-server heatmap depth-tile gap-healing (`ServerSource`, BTC): wraps `source.columns` in fill-only mode (`gapsOnly: true`) so
 * unrecorded downtime windows (and views panned past the server's 7-day SQLite retention) seamlessly inherit the history service's
 * quantized depth tiles in browser memory without ever overwriting a local server column or touching `depth-v2.sqlite`.
 *
 * Key invariants:
 * - Zero network overhead on gap-free servers (`latest.json` is fetched lazily only after a real archived-book gap is seen).
 * - Never emits `onChange(null)` (`expireWhole()`): info arrivals warm only tracked gap windows and deliver narrow `fillOnly` splices.
 * - Tracks explicit unresolved gap intervals (`#openGaps`) so only gap windows are kept/polled (stopping `head.bin` polling once healed),
 *   local-only books never trigger tile fetches, and `archiveRange` reads strictly from cache without triggering cascading pack downloads.
 * - Falls back cleanly if the archive worker fails (re-fetches local columns and disables healing rather than dropping the heatmap).
 */

const MINUTE = 60_000;
/** How often `latest.json` may be rechecked while an unresolved gap is requested. */
const REFRESH_MS = 20 * MINUTE;
/** Backoff after a failed `latest.json` read (and 5x when `latest.json` carries no `tiles` section). */
const RETRY_MS = 60_000;

export interface TileGapHealerOptions {
  /** Coin folder base URL. */
  base: string;
  useManifestBooks?: boolean;
  sameOriginOnly?: boolean;
  /** Only heal at resolutions actually recorded in the archive. */
  exactTileResolution?: boolean;
  fetch?: (url: string, init?: RequestInit) => Promise<Response>;
  now?: () => number;
  /** Custom worker factory for tests (null runs `ArchiveColumns` inline). */
  spawn?: () => ArchiveWorker | null;
}

interface GapSpan { from: number; to: number; ids: string[] }

const emptySet = (id: string, step = 0): ColumnSet => ({
  id, step, times: [], counts: [], samples: [], bins: new Int32Array(0), bid: new Float32Array(0), ask: new Float32Array(0),
});

/** Computes merged contiguous missing time intervals across archived books requested in `ids`, inside `[from, Math.min(to, ceiling))`. */
export function findArchivedColumnGaps(
  frame: ColumnsFrame,
  ids: readonly string[],
  from: number,
  to: number,
  stepMs: number,
  ceiling: number,
  allowed: ReadonlySet<string> | null = ARCHIVED_SET,
): GapSpan[] {
  const lo = Math.ceil(from / stepMs) * stepMs, hi = Math.min(to, ceiling);
  if (!(hi > lo)) return [];
  const byId = new Map(frame.instruments.map(s => [s.id, s] as const));
  const raw: { from: number; to: number; id: string }[] = [];
  for (const id of ids) {
    if (allowed && !allowed.has(id)) continue;
    const set = byId.get(id);
    if (!set || !set.times.length) {
      const end = Math.floor(hi / stepMs) * stepMs;
      if (end > lo) raw.push({ from: lo, to: end, id });
      continue;
    }
    const have = new Set(set.times);
    let runStart = -1;
    for (let t = lo; t < hi && t + stepMs <= ceiling; t += stepMs) {
      if (!have.has(t)) {
        if (runStart < 0) runStart = t;
      } else if (runStart >= 0) {
        raw.push({ from: runStart, to: t, id });
        runStart = -1;
      }
    }
    if (runStart >= 0) raw.push({ from: runStart, to: Math.min(hi, Math.floor(ceiling / stepMs) * stepMs), id });
  }
  if (!raw.length) return [];
  raw.sort((a, b) => a.from - b.from || a.to - b.to);
  const merged: GapSpan[] = [];
  for (const r of raw) {
    const last = merged[merged.length - 1];
    if (last && r.from <= last.to) {
      last.to = Math.max(last.to, r.to);
      if (!last.ids.includes(r.id)) last.ids.push(r.id);
    } else {
      merged.push({ from: r.from, to: r.to, ids: [r.id] });
    }
  }
  return merged;
}

/**
 * Updates remembered gap spans for `stepMs` strictly inside `[lo, hi)` for `queriedIds`, leaving gaps outside `[lo, hi)`
 * (or belonging to other instruments) intact. Prevents narrow tail refreshes from wiping wider in-flight gap spans.
 */
export function updateGapSpans(
  existing: readonly GapSpan[],
  queriedIds: readonly string[],
  lo: number,
  hi: number,
  found: readonly GapSpan[],
): GapSpan[] {
  if (!(hi > lo)) return existing.map(g => ({ from: g.from, to: g.to, ids: [...g.ids] }));
  const qSet = new Set(queriedIds);
  const raw: GapSpan[] = [];
  for (const g of existing) {
    if (g.to <= lo || g.from >= hi) {
      raw.push({ from: g.from, to: g.to, ids: [...g.ids] });
      continue;
    }
    if (g.from < lo) raw.push({ from: g.from, to: lo, ids: [...g.ids] });
    const restIds = g.ids.filter(id => !qSet.has(id));
    if (restIds.length) raw.push({ from: Math.max(g.from, lo), to: Math.min(g.to, hi), ids: restIds });
    if (g.to > hi) raw.push({ from: hi, to: g.to, ids: [...g.ids] });
  }
  for (const f of found) raw.push({ from: f.from, to: f.to, ids: [...f.ids] });
  if (!raw.length) return [];
  raw.sort((a, b) => a.from - b.from || a.to - b.to);
  const merged: GapSpan[] = [];
  for (const r of raw) {
    const last = merged[merged.length - 1];
    if (last && (r.from < last.to || (r.from === last.to && sameIds(last.ids, r.ids)))) {
      last.to = Math.max(last.to, r.to);
      for (const id of r.ids) if (!last.ids.includes(id)) last.ids.push(id);
    } else {
      merged.push(r);
    }
  }
  return merged;
}

function sameIds(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  for (const id of a) if (!b.includes(id)) return false;
  return true;
}

/**
 * Removes only the timestamps actually delivered by `instruments` inside `[from, ceiling)` from `spans`,
 * keeping any still-downloading middle pack spans intact while preventing infinite `head.bin` polling once a pack lands.
 */
function trimDeliveredGaps(
  spans: readonly GapSpan[],
  instruments: readonly ColumnSet[],
  from: number,
  ceiling: number,
  stepMs: number,
): GapSpan[] {
  const delivered = new Set<number>();
  for (const s of instruments) for (const t of s.times) delivered.add(t);
  if (!delivered.size) return spans.map(g => ({ from: g.from, to: g.to, ids: [...g.ids] }));
  const next: GapSpan[] = [];
  for (const g of spans) {
    if (g.to <= from || g.from >= ceiling) {
      next.push({ from: g.from, to: g.to, ids: [...g.ids] });
      continue;
    }
    if (g.from < from) next.push({ from: g.from, to: from, ids: [...g.ids] });
    const lo = Math.max(g.from, from), hi = Math.min(g.to, ceiling);
    let runStart = -1;
    for (let t = lo; t < hi; t += stepMs) {
      if (!delivered.has(t)) {
        if (runStart < 0) runStart = t;
      } else if (runStart >= 0) {
        next.push({ from: runStart, to: t, ids: [...g.ids] });
        runStart = -1;
      }
    }
    if (runStart >= 0) next.push({ from: runStart, to: hi, ids: [...g.ids] });
    if (g.to > ceiling) next.push({ from: ceiling, to: g.to, ids: [...g.ids] });
  }
  return next;
}

export class TileGapHealer {
  readonly #ownColumns: DataSource['columns'];
  readonly #archive: ArchiveClient;
  readonly #fetch: (url: string, init?: RequestInit) => Promise<Response>;
  readonly #now: () => number;
  #info: TilesInfo | null = null;
  #bookIds: ReadonlySet<string> | null;
  #infoAt = 0;
  #retryAt = 0;
  #reading: Promise<void> | null = null;
  #listener: ((change: ArchiveChange) => void) | null = null;
  #disabled = false;
  /** Unresolved gap intervals per requested `stepMs` (only these are polled/retained and forwarded on tile arrivals). */
  #openGaps = new Map<number, GapSpan[]>();
  /** Last step the map reported via `archiveView`. */
  #viewStepMs = 0;
  /** RTB: visible viewport window last reported via `archiveView`, forwarded to the archive client for visible-first fetching. */
  #viewFocus: HeldWindow | null = null;
  /** Monotonic generation bumped on `invalidateRange` so pre-heal in-flight responses cannot reinstall stale gap spans. */
  #healGen = 0;

  constructor(source: DataSource, private readonly options: TileGapHealerOptions) {
    const fetchArchive = options.fetch ?? ((url, init) => fetch(url, init));
    this.#fetch = options.sameOriginOnly ? (url, init) => fetchArchive(url, { ...init, mode: 'same-origin', redirect: 'error' }) : fetchArchive;
    this.#bookIds = options.useManifestBooks ? null : ARCHIVED_SET;
    this.#now = options.now ?? Date.now;
    this.#ownColumns = source.columns.bind(source);
    this.#archive = new ArchiveClient(options.base, options.spawn, (url, init) => this.#fetch(url, init) as ReturnType<TileFetch>, options.sameOriginOnly);
    this.#archive.onChange = change => this.#onArchiveChange(change);
    source.columns = (ids, from, to, stepMs, close, early) => this.#columns(ids, from, to, stepMs, close, early);
    source.setArchiveListener = listener => { this.#listener = listener; };
    source.archiveRange = (ids, from, to, stepMs, grids) => this.#archiveRange(ids, from, to, stepMs, grids);
    source.archiveView = (stepMs, windows, focus) => this.#archiveView(stepMs, windows, focus); // RTB: forward hub focus to the same-origin archive.
    if (options.useManifestBooks) {
      source.archiveFirst = () => this.#archive.first();
      source.archiveMinStep = () => this.#archive.minStepMs();
    }
  }

  get info(): TilesInfo | null { return this.#info; }

  /** Drops open gap spans overlapping `[from, to)` once the local server commits healed SQLite depth columns there. */
  invalidateRange(from: number, to: number, ids: readonly string[] = []): void {
    this.#healGen++;
    if (!this.#openGaps.size) return;
    if (!ids.length && from <= 0 && !Number.isFinite(to)) {
      this.#openGaps.clear();
      if (this.#viewStepMs) this.#syncArchiveView(this.#viewStepMs);
      return;
    }
    const targetIds = ids.length ? ids : [...new Set([...this.#openGaps.values()].flatMap(spans => spans.flatMap(g => g.ids)))];
    for (const [stepMs, spans] of [...this.#openGaps]) {
      const next = updateGapSpans(spans, targetIds, from, to, []);
      this.#setOpenGaps(stepMs, next);
    }
  }

  #syncArchiveView(stepMs: number): void {
    const tileStep = this.#tileStep(stepMs);
    const windows: HeldWindow[] = [];
    for (const [s, spans] of this.#openGaps) {
      if (this.#tileStep(s) !== tileStep) continue;
      for (const g of spans) windows.push({ from: g.from, to: g.to });
    }
    this.#archive.view(tileStep, windows, this.#viewFocus ?? undefined); // RTB: forward focus while pinning only gaps.
  }

  #tileStep(stepMs: number): number {
    return stepMs === MINUTE && !this.options.exactTileResolution ? 2 * MINUTE : stepMs;
  }

  #archiveView(stepMs: number, _windows: readonly HeldWindow[], focus?: HeldWindow): void {
    this.#viewStepMs = stepMs;
    this.#viewFocus = focus ? { from: focus.from, to: focus.to } : null; // RTB: keep the hub's visible window.
    // Pin and refresh ONLY unresolved gap intervals — never the entire live view (prevents indefinite head.bin polling).
    this.#syncArchiveView(stepMs);
  }

  #onArchiveChange(change: ArchiveChange): void {
    // Never forward whole-view `null` invalidations (`expireWhole()`): healing works strictly through narrow `fillOnly` range arrivals.
    if (!change || !this.#listener || this.#disabled) return;
    const targets = change.level === 2 && !this.options.exactTileResolution ? [2 * MINUTE, MINUTE] : [change.level * MINUTE];
    for (const stepMs of targets) {
      for (const g of this.#openGaps.get(stepMs) ?? []) {
        const lo = Math.max(change.from, g.from), hi = Math.min(change.to, g.to);
        if (hi > lo) this.#listener({ level: stepMs / MINUTE, from: lo, to: hi });
      }
    }
  }

  #setOpenGaps(stepMs: number, next: GapSpan[]): void {
    if (next.length) this.#openGaps.set(stepMs, next);
    else this.#openGaps.delete(stepMs);
    this.#syncArchiveView(this.#viewStepMs || stepMs);
  }

  async #columns(ids: string[], from: number, to: number, stepMs: number, close = false, early = false): Promise<ColumnsFrame> {
    const healGen = this.#healGen;
    const frame = await this.#ownColumns(ids, from, to, stepMs, close, early);
    if (close || (this.options.exactTileResolution && stepMs < 2 * MINUTE) || this.#disabled || healGen !== this.#healGen) return frame;
    const archIds = ids.filter(id => !this.#bookIds || this.#bookIds.has(id));
    if (!archIds.length) {
      if (this.options.sameOriginOnly && this.#now() - this.#infoAt >= REFRESH_MS) void this.#refreshInfo();
      return frame;
    }
    const now = this.#now(), safeCeiling = Math.floor((now - 2 * MINUTE) / stepMs) * stepMs;
    const scanLo = Math.ceil(from / stepMs) * stepMs, scanHi = Math.min(to, safeCeiling);
    const gaps = findArchivedColumnGaps(frame, archIds, from, to, stepMs, safeCeiling, this.#bookIds);
    if (!gaps.length) {
      const prev = this.#openGaps.get(stepMs);
      if (prev?.length && scanHi > scanLo && healGen === this.#healGen) {
        this.#setOpenGaps(stepMs, updateGapSpans(prev, archIds, scanLo, scanHi, []));
      }
      return frame;
    }

    const updated = updateGapSpans(this.#openGaps.get(stepMs) ?? [], archIds, scanLo, scanHi, gaps);
    this.#setOpenGaps(stepMs, updated);

    // Load lazily; a correction can fill a historical gap without advancing the right edge.
    if (!this.#info) {
      void this.#refreshInfo();
      return frame;
    }
    if (this.options.sameOriginOnly) {
      if (now - this.#infoAt >= REFRESH_MS && now >= this.#retryAt) {
        void this.#refreshInfo();
        return frame;
      }
    } else {
      const tileStepMs = stepMs === MINUTE && this.#info.levels.includes(2) ? 2 * MINUTE : stepMs;
      const closedEnd = Math.floor(this.#info.through / tileStepMs) * tileStepMs;
      if (gaps.some(g => g.to > closedEnd) && now - this.#infoAt >= REFRESH_MS) void this.#refreshInfo();
    }

    // Keep ALL instruments of `frame` together on transfer: `/api/v2/columns` decodes each batch zero-copy onto one shared `ArrayBuffer`,
    // so splitting out `localOnly` books before transferring to `archive.worker` would detach their backing buffer! Passing `onlyIds: archIds`
    // ensures `ArchiveColumns.#extendGaps` heals only archived books while passing `localOnly` books straight through untouched.
    const originalIds = new Set(frame.instruments.map(s => s.id));
    const addedPlaceholders = archIds.filter(id => !originalIds.has(id));
    const input: ColumnsFrame = addedPlaceholders.length
      ? { ...frame, instruments: [...frame.instruments, ...addedPlaceholders.map(id => emptySet(id))] }
      : frame;

    let extended: ColumnsFrame;
    try {
      extended = await this.#archive.extend(input, from, to, stepMs, undefined, true, false, archIds);
    } catch {
      // Worker failed after buffers were transferred: disable tile healing and re-read local server columns cleanly.
      this.#disabled = true;
      this.#openGaps.clear();
      return this.#ownColumns(ids, from, to, stepMs, close, early);
    }

    const combined: ColumnsFrame = addedPlaceholders.length
      ? { ...extended, instruments: extended.instruments.filter(s => originalIds.has(s.id) || s.times.length > 0) }
      : extended;
    // Keep only still-unresolved gaps inside `[scanLo, scanHi)` while preserving gaps outside it (fenced against concurrent `invalidateRange`).
    if (healGen === this.#healGen) {
      const remaining = findArchivedColumnGaps(combined, archIds, from, to, stepMs, safeCeiling, this.#bookIds);
      this.#setOpenGaps(stepMs, updateGapSpans(this.#openGaps.get(stepMs) ?? [], archIds, scanLo, scanHi, remaining));
    }
    return combined;
  }

  /**
   * Called by `Hub.#archiveArrived` when background tiles land: reads strictly from the archive worker's cache (`cacheOnly = true`)
   * over ONLY the unresolved gap intervals overlapping `[from, to)`, with ZERO `/api/v2/columns` queries and `fillOnly: true`.
   */
  async #archiveRange(ids: string[], from: number, to: number, stepMs: number, grids?: Readonly<Record<string, number>>): Promise<ColumnsFrame> {
    const empty: ColumnsFrame = { from, to, stepMs, instruments: [], fillOnly: true };
    if (this.#disabled || !this.#info) return empty;
    const spans = this.#openGaps.get(stepMs);
    if (!spans?.length) return empty;
    const archSet = new Set(ids.filter(id => !this.#bookIds || this.#bookIds.has(id)));
    if (!archSet.size) return empty;

    const pieces: { from: number; to: number; ids: string[] }[] = [];
    for (const g of spans) {
      const lo = Math.max(from, g.from), hi = Math.min(to, g.to);
      if (!(hi > lo)) continue;
      const gIds = g.ids.filter(id => archSet.has(id));
      if (gIds.length) pieces.push({ from: lo, to: hi, ids: gIds });
    }
    if (!pieces.length) return empty;

    const byId = new Map<string, ColumnSet[]>();
    for (const p of pieces) {
      const skeleton: ColumnsFrame = { from: p.from, to: p.to, stepMs, instruments: p.ids.map(id => emptySet(id, grids?.[id] ?? 0)) };
      let filled: ColumnsFrame;
      try {
        filled = await this.#archive.extend(skeleton, p.from, p.to, stepMs, grids, true, true, p.ids);
      } catch {
        this.#disabled = true; this.#openGaps.clear(); return empty;
      }
      for (const s of filled.instruments) {
        if (!s.times.length) continue;
        let list = byId.get(s.id);
        if (!list) { list = []; byId.set(s.id, list); }
        list.push(s);
      }
    }
    const instruments: ColumnSet[] = [];
    for (const list of byId.values()) instruments.push(list.length === 1 ? list[0]! : joinDisjointSets(list));

    // Trim ONLY the timestamps actually delivered by `instruments` so any still-downloading middle pack stays tracked until it lands.
    if (instruments.length) {
      const tileStepMs = this.#tileStep(stepMs);
      const coveredEnd = Math.min(to, Math.floor(this.#info.through / tileStepMs) * tileStepMs);
      const current = this.#openGaps.get(stepMs) ?? [];
      this.#setOpenGaps(stepMs, trimDeliveredGaps(current, instruments, from, coveredEnd, stepMs));
    }

    return { from, to, stepMs, instruments, fillOnly: true };
  }

  /** Kicks off tile fetches for currently remembered `#openGaps` after `latest.json` arrives or advances (no `onChange(null)`). */
  #warmOpenGaps(): void {
    if (!this.#info || this.#disabled) return;
    for (const [stepMs, spans] of this.#openGaps) {
      this.#syncArchiveView(stepMs);
      for (const g of spans) {
        const skeleton: ColumnsFrame = { from: g.from, to: g.to, stepMs, instruments: g.ids.map(id => emptySet(id)) };
        void this.#archive.extend(skeleton, g.from, g.to, stepMs, undefined, true, false, g.ids).catch(() => { this.#disabled = true; this.#openGaps.clear(); });
      }
    }
  }

  #refreshInfo(): Promise<void> {
    const now = this.#now();
    if (this.#reading || now < this.#retryAt) return this.#reading ?? Promise.resolve();
    const job = this.#readInfo().catch(() => { this.#retryAt = this.#now() + RETRY_MS; }).finally(() => { if (this.#reading === job) this.#reading = null; });
    return this.#reading = job;
  }

  async #readInfo(): Promise<void> {
    const answer = await this.#fetch(`${this.options.base}/latest.json`, { cache: 'no-store', signal: AbortSignal.timeout(15_000) });
    if (!answer.ok) throw new Error(`tiles latest.json answered ${answer.status}`);
    const body = await answer.json() as { tiles?: unknown; steps?: unknown };
    const next = parseTilesInfo(body.tiles);
    if (next && this.options.sameOriginOnly) {
      const version = /^"([a-f0-9]{64})-btc-latest\.json"$/.exec(answer.headers.get('etag') ?? '')?.[1];
      if (version) next.generation = version;
    }
    if (!next) { this.#retryAt = this.#now() + 5 * RETRY_MS; return; }
    archiveManifestArrived(this, body); // RTB: update legend metadata from this validated response.
    const prev = this.#info;
    this.#info = next;
    this.#infoAt = this.#now();
    if (this.options.useManifestBooks) {
      const steps = body.steps;
      this.#bookIds = new Set(steps && typeof steps === 'object' && !Array.isArray(steps)
        ? Object.entries(steps).filter(([, step]) => typeof step === 'number' && Number.isFinite(step) && step > 0).map(([id]) => id) : []);
      for (const [step, spans] of this.#openGaps) this.#setOpenGaps(step, spans.map(g => ({ ...g,
        ids: g.ids.filter(id => this.#bookIds!.has(id)),
      })).filter(g => g.ids.length > 0));
    }
    if (!prev || next.through !== prev.through || next.first !== prev.first || next.generation !== prev.generation ||
      next.packSpan !== prev.packSpan || next.levels.join(',') !== prev.levels.join(',')) {
      // Silent setInfo: never triggers Hub `expireWhole()`, instead warms only `#openGaps` packs directly.
      this.#archive.setInfo(next, true);
      this.#warmOpenGaps();
    }
  }
}

/** Concatenates disjoint time-ordered `ColumnSet` fragments for the same instrument and grid step. */
function joinDisjointSets(sets: readonly ColumnSet[]): ColumnSet {
  const step = sets[0]!.step, id = sets[0]!.id;
  const times: number[] = [], counts: number[] = [], samples: number[] = [];
  let totalBins = 0, totalCols = 0, anyLt = false;
  for (const s of sets) { totalBins += s.bins.length; totalCols += s.times.length; if (s.lt) anyLt = true; }
  const bins = new Int32Array(totalBins), bid = new Float32Array(totalBins), ask = new Float32Array(totalBins);
  const ltStride = anyLt ? sets.find(s => s.lt)!.lt!.length / sets.find(s => s.lt)!.times.length : 0;
  const lt = anyLt ? new Float32Array(totalCols * ltStride).fill(NaN) : undefined;
  let binOff = 0, colOff = 0;
  for (const s of sets) {
    for (let i = 0; i < s.times.length; i++) { times.push(s.times[i]!); counts.push(s.counts[i]!); samples.push(s.samples[i]!); }
    bins.set(s.bins, binOff); bid.set(s.bid, binOff); ask.set(s.ask, binOff);
    if (lt && s.lt) lt.set(s.lt, colOff * ltStride);
    binOff += s.bins.length; colOff += s.times.length;
  }
  return { id, step, times, counts, samples, bins, bid, ask, ...(lt ? { lt } : {}) };
}
