import { TIMEFRAMES } from '../../shared/series.ts';
import { LIQUIDATIONS_PER_ANSWER, type Liquidation } from '../../shared/liquidations.ts';
import { PRINTS_PER_ANSWER, type Print, type PrintsOnly } from '../../shared/prints.ts';
import { RETENTION_MS } from '../../shared/recorder.ts';
import { wholeFrom, wholeOnlyFrom, type PrintSlice, type PrintsOf } from '../prints.ts';
import type { FlowFrame, FlowMinutesFrame, FlowMinutesSeries } from '../../shared/flow.ts';
import type { Bar } from '../footprint/types.ts';
import type { DataSource, FootprintResponse } from '../source.ts';
import { addRow, addRows, addTotals, CHART_HOUR, eachFlowMinute, fileStarts, liquidationsIn, printsFloor, printsIn, readChartFile, type ChartBlock, type NameOf, type OlderBar, type OlderBars, type OlderRow } from './chart-files.ts';
import { ARCHIVED_MARKETS, LIQ_MARKETS, SPOT, TradeGapCache, archivedCoverageIds, mergeLiquidations, mergePrints, nameOfFor, planFootprintGaps, spliceFlowFrame, spliceFlowMinutes, type GapMap } from './gap-plan.ts';
import { orderflowSetFirst, orderflowSetThrough, parseOrderflowBounds, type OrderflowBounds } from '../../rtb/archive/orderflow-bounds.ts'; // RTB: per-set local archive bounds

/**
 * Older history and local-server gap self-healing on the chart (Plus, 2026-12-07 / 2026-12-12): the flow, the bars, the footprint, the large
 * trades and the liquidations before what the page's source holds (a day in a page, a week on a server), back to 2026-11-01, and on a local
 * server (`ServerSource`) also any wholly unrecorded interior downtime gaps (`minuteState === 'missing'`), for BTC and the markets the history
 * recorder records. Without a membership, or where the files cannot be had, the answer is the source's own. The files are read under a secret
 * link that changes every 12 hours (the recorder's docs/chart-history-2026-12-07.md).
 */

const MINUTE = 60_000, HOUR = CHART_HOUR, DAY = 24 * HOUR;
const LINK = /^\/v1\/d\/[A-Za-z0-9_-]{43}\/$/;
/** The list of what is built is read again after this long; the link it gave is good for at least twelve hours. */
const REFRESH_MS = 20 * MINUTE, LINK_MS = 11 * HOUR;
/** After a failure nothing more is asked for this long. */
const REST_MS = 20_000;
/** How long the hour where the source's own recording takes over stands before it is looked up again. */
const SPLIT_MS = MINUTE;
const SOURCE_REACH_MS = 8 * DAY;
/** The most one answer adds up: bars without rows and with them, on 15-minute files and on one-minute ones. */
const MOST = { sums: { wide: 40 * DAY, fine: 4 * DAY }, rows: { wide: 5 * DAY, fine: 12 * HOUR } };
const WIDE_MS = 15 * MINUTE;
/** The minutes of flow held at most. */
const FLOW_MS = { phone: 20 * DAY, desktop: 62 * DAY };
const CACHE_BYTES = { phone: 24 << 20, desktop: 96 << 20 };
/** A window longer than this takes the hour's hundred largest trades, not its thousand. */
const FINE_PRINTS_MS = 4 * DAY;
/** A liquidation may be put into its hour this long after it. */
const LATE_MS = 2 * DAY;
/** Wait before retrying a file whose blocks did not reach the expected end (matches Cloudflare's 300 s open-file edge TTL). */
const STALE_RETRY_MS = 5 * MINUTE, STALE_MAX_TRIES = 2;
/** An hour with this many minutes recorded is a whole one. */
const WHOLE = 55;
/** The sums' row size (`SUMS_ROW_STEP`): a source from before them merges each bar into one. */
const SUMS_STEP = 1_000_000;
/** Rows where the source has none of its own to agree with. */
const ROW_STEP = 4;

/** The markets the recorder records. */
const MARKETS = ARCHIVED_MARKETS;

/** RTB: reject one caller's wait on abort without cancelling a shared request other callers may still need. */
function abortable<T>(value: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return value;
  if (signal.aborted) return Promise.reject(signal.reason ?? new Error('aborted'));
  return new Promise<T>((resolve, reject) => {
    const onAbort = (): void => reject(signal.reason ?? new Error('aborted'));
    signal.addEventListener('abort', onAbort, { once: true });
    value.then(v => { signal.removeEventListener('abort', onAbort); resolve(v); }, e => { signal.removeEventListener('abort', onAbort); reject(e); });
  });
}

export type ChartHistoryOptions = {
  /** BTC folder containing latest.json. */
  base: string;
  phone?: boolean;
  fetch?: (url: string, init?: RequestInit) => Promise<Response>;
  now?: () => number;
} & ({ local: true; pass?: never; gone?: never } | {
  local?: false;
  /** The pass of a membership that opens the hosted list, or null. */
  pass: () => string | null;
  /** Whether the membership is gone rather than awaiting renewal. */
  gone?: () => boolean;
});

interface Info { first: number; through: number; spans: Readonly<Record<string, number>>; link: string; at: number; member: number; generation?: string; bounds?: OrderflowBounds } // RTB: per-set bounds
interface HeldFile {
  file: Promise<Map<number, ChartBlock>>;
  resolved?: Map<number, ChartBlock>;
  through: number;
  final: boolean;
  stale: boolean;
  tries: number;
  at: number;
  bytes: number;
}
type Own = Pick<DataSource, 'footprint' | 'prints' | 'printsOf' | 'printsAt' | 'liquidations' | 'flowMinutes'> & { flow?: DataSource['flow'] };

export class ChartHistory {
  /**
   * Older history can be had now, or no longer (`revoked = true`), or newly sealed hours arrived for a pending gap:
   * what was answered without it is asked again.
   */
  onChange: (revoked?: boolean) => void = () => undefined;
  /** Narrow reload signal for flow only (e.g. background `cflow` file arrived or `through` advanced for a pending flow gap). */
  onFlowChange: () => void = () => undefined;
  readonly #own: Own;
  readonly #fetch: (url: string, init?: RequestInit) => Promise<Response>;
  readonly #now: () => number;
  readonly #gaps: TradeGapCache | null;
  #info: Info | null = null;
  /** Counts the memberships: what was asked for under one that is gone is not used. */
  #member = 0;
  #reading: Promise<void> | null = null;
  /** The pass the recorder refused, not shown to it again. */
  #refused: string | null = null;
  #restUntil = 0; #retry: ReturnType<typeof setTimeout> | null = null;
  #staleRetry: ReturnType<typeof setTimeout> | null = null;
  #files = new Map<string, HeldFile>(); #bytes = 0;
  #splitAt: { at: number; hour: Promise<number> } | null = null;
  /** Whether a server query left an unhealed recent gap waiting for `info.through` to advance (or a failed gap fetch). */
  #pendingGap = false;
  #pendingFlowGap = false;
  /** In-flight background flow-heal keys so duplicate `flow()` calls coalesce. */
  #flowBg = new Set<string>();
  /** Last server `flow()` request seen before Plus info arrived, so startup heals gaps lazily without reloading healthy servers. */
  #lastFlowAsk: { ids: string[]; from: number; to: number } | null = null;

  constructor(private readonly source: DataSource, private readonly options: ChartHistoryOptions) {
    const fetchArchive = options.fetch ?? ((url: string, init?: RequestInit) => fetch(url, init));
    this.#fetch = options.local ? (url, init) => fetchArchive(url, { ...init, mode: 'same-origin', redirect: 'error' }) : fetchArchive;
    this.#now = options.now ?? Date.now;
    // Own history extends only the range older than the recorder. Hosted gap healing keeps its separate contract.
    this.#gaps = !options.local && source.kind === 'server' && source.coverage ? new TradeGapCache(source.coverage.bind(source), this.#now) : null;
    this.#own = {
      footprint: source.footprint.bind(source),
      prints: source.prints.bind(source),
      ...(source.printsOf ? { printsOf: source.printsOf.bind(source) } : {}),
      ...(source.printsAt ? { printsAt: source.printsAt.bind(source) } : {}),
      ...(source.liquidations ? { liquidations: source.liquidations.bind(source) } : {}),
      ...(source.flowMinutes ? { flowMinutes: source.flowMinutes.bind(source) } : {}),
      ...(source.kind === 'server' && source.flow ? { flow: source.flow.bind(source) } : {}),
    };
    source.footprint = (inst, tf, from, to, rowStep, cuts, budget, venues, sums, priority, signal) => this.#footprint(inst, tf, from, to, rowStep, cuts, budget, venues, sums, priority, signal); // RTB: pass the optional AbortSignal
    source.prints = async (from, to, min) => { const all = await this.#prints(from, to, min); return all.floor > (min ?? 0) ? wholeOnlyFrom(all.prints, all.floor) : all.prints; };
    if (this.#own.printsOf) source.printsOf = (from, to, min, only, signal) => this.#prints(from, to, min, only, signal);
    if (this.#own.printsAt) source.printsAt = (starts, ms, min) => this.#printsAt(starts, ms, min);
    if (this.#own.liquidations) source.liquidations = (from, to, min) => this.#liquidations(from, to, min);
    if (this.#own.flowMinutes) source.flowMinutes = (ids, from, to) => this.#flowMinutes(ids, from, to);
    if (this.#own.flow) source.flow = (ids, from, to) => this.#flow(ids, from, to);
    this.memberChanged();
  }

  /** Where the older history begins, while it can be had. */
  get first(): number | null { return this.#known()?.first ?? null; }
  /** Where its flow does, a minute at a time. */
  get flowFirst(): number | null { const info = this.#known(); return info ? Math.max(info.first, this.#now() - this.#flowMs) : null; }
  get #flowMs(): number { return FLOW_MS[this.options.phone ? 'phone' : 'desktop']; }

  /** The local server committed healed SQLite history over `[from, to)`: drop stale cached coverage so archive data is never double-spliced. */
  invalidateRange(from: number, to: number, ids: readonly string[] = []): void {
    this.#gaps?.invalidateRange(from, to, ids);
    this.#splitAt = null;
    this.#flowBg.clear();
  }

  /** The membership may have changed. */
  memberChanged(): void {
    if (this.options.local || this.options.pass() !== null) { void this.#refresh(); return; }
    this.#refused = null;
    if (!(this.options.gone?.() ?? true)) return;
    this.#member++; this.#reading = null; this.#files.clear(); this.#bytes = 0; this.#flowBg.clear(); this.#gaps?.clear();
    if (this.#staleRetry) { clearTimeout(this.#staleRetry); this.#staleRetry = null; }
    this.#set(null);
  }

  // ---- What is built, and the link -----------------------------------------------------------------------------------------------------

  #known(): Info | null {
    const age = this.#info ? this.#now() - this.#info.at : Infinity;
    if (age >= REFRESH_MS) void this.#refresh();
    // A link that ran out (a page that slept): the next one read is a change.
    if (age >= LINK_MS) this.#info = null;
    return this.#info;
  }

  #set(info: Info | null): void {
    const had = this.#info !== null, prevThrough = this.#info?.through ?? 0;
    this.#info = info;
    if (had !== (info !== null)) {
      // A source that keeps no older flow has some while there are files of it.
      if (!this.#own.flowMinutes) { if (info) this.source.flowMinutes = (ids, from, to) => this.#flowMinutes(ids, from, to); else delete this.source.flowMinutes; }
      this.#pendingGap = false; this.#pendingFlowGap = false;
      this.onChange(!info && had);
      // Startup on a local server: check the initial 24h flow window in the background; healthy servers trigger zero flow reloads!
      if (info && this.#gaps && this.#lastFlowAsk) {
        const ask = this.#lastFlowAsk;
        const archIds = archivedCoverageIds(ask.ids);
        const start = Math.floor(ask.from / MINUTE) * MINUTE, end = Math.ceil(ask.to / MINUTE) * MINUTE;
        const covFrom = Math.max(start, info.first), covTo = Math.min(end, Math.floor(this.#now() / MINUTE) * MINUTE);
        if (archIds.length && covTo > covFrom) this.#startBgFlowHeal(info, ask.ids, archIds, covFrom, covTo, Math.min(end, info.through));
      }
      return;
    }
    if (info && info.through > prevThrough) {
      if (this.#pendingGap) { this.#pendingGap = false; this.#pendingFlowGap = false; this.onChange(false); }
      else if (this.#pendingFlowGap) { this.#pendingFlowGap = false; this.onFlowChange(); }
    }
  }

  #refresh(): Promise<void> {
    const pass = this.options.local ? null : this.options.pass();
    if ((!this.options.local && (pass === null || pass === this.#refused)) || this.#now() < this.#restUntil) return Promise.resolve();
    if (this.#reading) return this.#reading;
    const reading: Promise<void> = this.#read(pass, this.#member).catch(() => this.#rest()).finally(() => { if (this.#reading === reading) this.#reading = null; });
    return this.#reading = reading;
  }

  async #read(pass: string | null, member: number): Promise<void> {
    const answer = await this.#fetch(`${this.options.base}/latest.json`, { cache: 'no-store', signal: AbortSignal.timeout(15_000),
      ...(pass === null ? {} : { headers: { authorization: `Bearer ${pass}` } }) });
    if (member !== this.#member) return;
    if (!this.options.local && answer.status === 403) { this.#refused = pass; this.#member++; this.#files.clear(); this.#bytes = 0; this.#flowBg.clear(); this.#gaps?.clear(); this.#set(null); return; }
    if (!answer.ok) throw new Error(`the chart history answered ${answer.status}`);
    const { first, through, sets, link, generation, bounds: rawBounds } = await answer.json() as { first?: unknown; through?: unknown; sets?: unknown; link?: unknown; generation?: unknown; bounds?: unknown }; // RTB: per-set bounds
    const spans = sets as Record<string, number>, whole = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v > 0;
    if (!whole(first) || !whole(through) || !sets || typeof sets !== 'object' || !Object.values(spans).every(whole)) throw new Error('the chart history answered something else');
    if (member !== this.#member) return;
    if (this.options.local) {
      // Do not honor links supplied by an own-data manifest. Derive the root from the same-origin BTC folder.
      if (first >= through || !Object.values(spans).every(n => n >= HOUR && n % HOUR === 0)) throw new Error('invalid local chart archive range');
      const revision = typeof generation === 'string' && /^[a-f0-9]{64}$/.test(generation) ? generation : undefined;
      const changed = this.#info && this.#info.generation !== revision;
      if (changed) { this.#member++; this.#files.clear(); this.#bytes = 0; }
      const bounds = parseOrderflowBounds(rawBounds); // RTB: per-set local bounds
      this.#set({ first, through, spans, link: new URL('../', `${this.options.base}/`).href, at: this.#now(), member: this.#member, generation: revision, ...(bounds ? { bounds } : {}) }); // RTB: bounds
      if (changed) this.onChange(false);
    } else {
      if (typeof link !== 'string' || !LINK.test(link)) throw new Error('the chart history answered something else');
      this.#set({ first, through, spans, link: new URL(link, this.options.base).href, at: this.#now(), member });
    }
  }

  /** Something failed: nothing more is asked for a while, and then what was answered without it is asked again once recovery succeeds. */
  #rest(): void {
    this.#restUntil = this.#now() + REST_MS;
    if (this.#retry) return;
    this.#retry = setTimeout(() => {
      this.#retry = null;
      const rested = this.#restUntil;
      void this.#refresh().then(() => {
        if (this.#info && this.#restUntil === rested) this.onChange(false);
      });
    }, 3 * REST_MS);
    (this.#retry as { unref?: () => void }).unref?.();
  }

  // ---- Files ---------------------------------------------------------------------------------------------------------------------------

  #reusable(held: HeldFile, info: Info): boolean {
    if (held.final) return true;
    if (held.through !== info.through) return false;
    return !held.stale || held.tries >= STALE_MAX_TRIES || this.#now() - held.at < STALE_RETRY_MS;
  }

  /** Synchronously returns a cached file's decoded blocks if it is already loaded and fresh, or null. */
  #readyFile(info: Info, set: string, start: number): Map<number, ChartBlock> | null {
    const key = `${set}/${start}`, held = this.#files.get(key);
    if (!held || !held.resolved || !this.#reusable(held, info)) return null;
    this.#files.delete(key);
    this.#files.set(key, held);
    return held.resolved;
  }

  #file(info: Info, set: string, start: number): Promise<Map<number, ChartBlock>> {
    if (info.member !== this.#member) return Promise.reject(new Error('the membership ended'));
    const key = `${set}/${start}`, held = this.#files.get(key);
    if (held) {
      this.#files.delete(key);
      if (this.#reusable(held, info)) { this.#files.set(key, held); return held.file; }
      this.#bytes -= held.bytes;
    }
    if (this.#now() < this.#restUntil) return Promise.reject(new Error('the chart history did not answer'));
    const span = info.spans[set]!, settle = set === 'cliq' ? LATE_MS : 0;
    const expectedLast = Math.min(start + span, info.through) - HOUR;
    const tries = held && held.through === info.through ? held.tries + 1 : 1;
    const entry: HeldFile = { file: this.#load(info, key, start), through: info.through, final: false, stale: false, tries, at: this.#now(), bytes: 0 };
    this.#files.set(key, entry);
    entry.file.then(blocks => {
      if (this.#files.get(key) !== entry || info.member !== this.#member) {
        if (this.#files.get(key) === entry) this.#files.delete(key);
        return;
      }
      entry.resolved = blocks;
      const expectBlock = expectedLast >= Math.max(start, info.first);
      const reachedEnd = !expectBlock || blocks.has(expectedLast);
      // Do not pin a stale 300s edge copy (missing its final hour) or an empty 404 permanently on the first try;
      // after STALE_MAX_TRIES on a settled span, pin it so a genuine historical recorder outage does not refetch every hour.
      entry.stale = !reachedEnd;
      const pastSettle = info.through >= start + span + settle;
      entry.final = pastSettle && (reachedEnd || tries >= STALE_MAX_TRIES || (set === 'cliq' && blocks.size > 0));
      for (const b of blocks.values()) for (const c of b.columns) entry.bytes += c.byteLength;
      this.#bytes += entry.bytes;
      for (const [old, file] of this.#files) { if (this.#bytes <= CACHE_BYTES[this.options.phone ? 'phone' : 'desktop']) break; if (file.bytes) { this.#files.delete(old); this.#bytes -= file.bytes; } }
    }, () => { if (this.#files.get(key) === entry) this.#files.delete(key); this.#rest(); });
    return entry.file;
  }

  async #load(info: Info, name: string, start: number): Promise<Map<number, ChartBlock>> {
    const answer = await this.#fetch(`${info.link}btc/${name}.bin`, { signal: AbortSignal.timeout(30_000) });
    if (answer.status === 404) return new Map();
    // A link that ran out: the list gives the next one.
    if (answer.status === 403 && this.#info === info) info.at = -Infinity;
    if (!answer.ok) throw new Error(`the chart history answered ${answer.status}`);
    return readChartFile(await answer.arrayBuffer(), start);
  }

  /** A set's hours that meet [from, to), oldest first. */
  async #blocks(info: Info, set: string, from: number, to: number): Promise<ChartBlock[]> {
    const span = info.spans[set], a = Math.max(from, orderflowSetFirst(info.bounds, set, info.first)), b = Math.min(to, orderflowSetThrough(info.bounds, set, info.through)); // RTB: per-set bounds
    if (!span || !(b > a)) return [];
    return this.#blocksOfStarts(info, set, fileStarts(span, a, b), from, to);
  }

  /** Like `#blocks`, fetching only the explicit file starts needed (avoids fetching middle files across disjoint gaps). */
  async #blocksOfStarts(info: Info, set: string, starts: readonly number[], from: number, to: number): Promise<ChartBlock[]> {
    if (!starts.length || !info.spans[set]) return [];
    const ended = (): void => { if (info.member !== this.#member) throw new Error('the membership ended'); };
    ended();
    const files = await Promise.all(starts.map(start => this.#file(info, set, start)));
    ended();
    return files.flatMap(f => [...f.values()]).filter(block => block.hour < to && block.hour + HOUR > from).sort((a, b) => a.hour - b.hour);
  }

  #names(ids: readonly string[], preferred?: ReadonlySet<string>): NameOf {
    if (!this.options.local) return nameOfFor(ids, preferred);
    const names = new Set(ids);
    return id => names.has(id) ? id : undefined;
  }
  #every: NameOf = archived => !this.options.local && archived === SPOT.archived && this.source.kind === 'server' ? SPOT.server : archived;

  // ---- Where the source's own recording takes over ----------------------------------------------------------------------------------------

  /**
   * The hour from which the source answers: the one after the first it recorded whole (its recordings' start moves on with the clock), or where
   * the files end. A page that was closed for a while takes over after the last gap its recordings have, which the files fill; a server counts
   * markets the files lack, so it answers all it has (with interior gaps healed separately from coverage).
   */
  #split(info: Info): Promise<number> {
    const now = this.#now();
    // The local path reads the recorder first even at this edge; a late prune cannot give its recorded data to the archive.
    if (this.options.local) return Promise.resolve(Math.min(info.through, Math.floor((now - RETENTION_MS) / MINUTE) * MINUTE));
    if (!this.#splitAt || now - this.#splitAt.at >= SPLIT_MS * (this.source.kind === 'server' ? 5 : 1)) {
      const from = Math.floor((now - SOURCE_REACH_MS) / HOUR) * HOUR;
      const hour = this.#own.footprint(MARKETS.join(','), '1h', from, Math.ceil(now / HOUR) * HOUR, SUMS_STEP, [], undefined, false, true, 'high').then(answer => {
        const held = new Set(answer.bars.filter(b => (b.minutes ?? 0) >= WHOLE).map(b => b.t)), last = Math.max(...held);
        if (!held.size) return Infinity;
        let first = last;
        if (this.source.kind === 'server') first = Math.min(...held); else while (held.has(first - HOUR)) first -= HOUR;
        return first + (first < last ? HOUR : 0);
      }, () => Infinity);
      this.#splitAt = { at: now, hour };
    }
    return this.#splitAt.hour.then(hour => Math.min(hour, info.through));
  }

  // ---- The questions ---------------------------------------------------------------------------------------------------------------------

  async #footprint(...args: Parameters<DataSource['footprint']>): Promise<FootprintResponse> {
    const [inst, tf, from, to, rowStep, cuts, budget, venues, sums, priority, signal] = args, info = this.#known(), tfMs = TIMEFRAMES[tf];
    // Rows asked with no budget are about the source's own recording alone (the traps read it on its finest).
    if (!info || !tfMs || (budget === undefined && rowStep < SUMS_STEP) || to <= info.first || !(to > from)) return this.#own.footprint(...args);
    const hour = await abortable(this.#split(info), signal), bar = Math.ceil(hour / tfMs) * tfMs, split = bar <= info.through ? bar : hour;
    const ids = inst.split(',').filter(Boolean);
    if (this.options.local) {
      if (from >= hour) return this.#own.footprint(...args);
      // Partition the minute input, not the candle output. Both sources may contribute to the seam candle.
      const live = to <= hour ? await abortable(this.#grid(args), signal) : await this.#own.footprint(inst, tf, hour, to, rowStep, cuts, budget, venues, sums, priority, signal);
      if (to > hour && live.from !== undefined && live.from > hour) return live;
      try { return { ...live, ...await abortable(this.#older(info, ids, tfMs, from, Math.min(to, hour), rowStep, sums === true, live), signal) }; }
      catch (error) { if (signal?.aborted) throw error; return this.#own.footprint(...args); }
    }
    let answer: FootprintResponse;
    if (from >= split) {
      answer = await this.#own.footprint(...args);
    } else {
      const past = to <= split;
      const live = past ? await abortable(this.#grid(args), signal) : await this.#own.footprint(inst, tf, split, to, rowStep, cuts, budget, venues, sums, priority, signal);
      // The source answered only its newest part: what is before it is asked for next.
      if (!past && live.from !== undefined && live.from > split) {
        answer = live;
      } else {
        try {
          const older = await abortable(this.#older(info, ids, tfMs, from, past ? to : split, rowStep, sums === true, live), signal);
          answer = { ...live, ...older };
        } catch (error) {
          if (signal?.aborted) throw error;
          if (past) throw error;
          answer = { ...live, from: split };
        }
      }
    }
    if (signal?.aborted) throw signal.reason ?? new Error('aborted');
    if (!this.#gaps) return answer;
    const ownFrom = Math.max(from, split, answer.from ?? from);
    if (!(to > ownFrom)) return answer;
    return abortable(this.#healFootprint(info, answer, ids, tfMs, ownFrom, to, rowStep, sums === true), signal);
  }

  async #healFootprint(
    info: Info,
    answer: FootprintResponse,
    ids: readonly string[],
    tfMs: number,
    ownFrom: number,
    to: number,
    rowStep: number,
    sums: boolean,
  ): Promise<FootprintResponse> {
    const archIds = archivedCoverageIds(ids);
    const healFrom = Math.max(ownFrom, info.first), ownTo = Math.min(to, info.through);
    // Skip coverage completely on live refreshes that lie wholly past `info.through` (nothing can be healed yet).
    if (!archIds.length || !(ownTo > healFrom)) return answer;
    // Query coverage for all requested ids (up to 48) so `anyLocalHeld` accurately accounts for local-only venues too.
    const covIds = [...new Set([...archIds, ...ids])].slice(0, 48);
    const covTo = Math.min(to, Math.floor(this.#now() / MINUTE) * MINUTE);
    const gap = await this.#gaps!.missing(covIds, healFrom, Math.max(ownTo, covTo));
    if (info.member !== this.#member) return answer;
    if (!gap) { this.#pendingGap = true; return answer; }
    if (covTo > info.through && gap.healableBounds(archIds, info.through, covTo)) this.#pendingGap = true;
    if (!gap.healableBounds(archIds, healFrom, ownTo)) return answer;

    const preferred = new Set<string>();
    for (const id of archIds) if (gap.hasNonMissing(id)) preferred.add(id);
    const names = this.#names(ids, preferred);
    const plan = planFootprintGaps(archIds, healFrom, ownTo, tfMs, gap);
    if (!plan.wideBounds && !plan.fineBounds) return answer;

    const startsFor = (set: string, keys: ReadonlySet<string>): number[] => {
      const span = info.spans[set];
      if (!span || !keys.size) return [];
      const setStarts = new Set<number>();
      for (const key of keys) {
        const t = Number(key.slice(key.lastIndexOf('|') + 1));
        setStarts.add(Math.floor(t / span) * span);
      }
      return [...setStarts].sort((a, b) => a - b);
    };

    const wideStarts = plan.wideBounds ? startsFor('cwide', plan.wideSlots) : [];
    const wideRowStarts = !sums && plan.wideBounds ? startsFor('crowswide', plan.wideSlots) : [];
    let fineStarts = plan.fineBounds ? startsFor('cbars', plan.fineMinutes) : [];
    let fineRowStarts = !sums && plan.fineBounds ? startsFor('crows', plan.fineMinutes) : [];
    let fineMinutes = plan.fineMinutes;
    let fineBounds = plan.fineBounds;

    // For row-bearing requests, apply the SAME cap to both `crows` and `cbars` so bars never carry totals without rows.
    if (!sums && fineRowStarts.length) {
      const crowsSpan = info.spans.crows ?? 4 * HOUR;
      const maxFineRowFiles = Math.max(2, Math.ceil(MOST.rows.fine / crowsSpan));
      if (fineRowStarts.length > maxFineRowFiles) {
        fineRowStarts = fineRowStarts.slice(-maxFineRowFiles);
        const keptSet = new Set(fineRowStarts);
        const filtered = new Set<string>();
        let lo = Infinity, hi = -Infinity;
        for (const key of plan.fineMinutes) {
          const t = Number(key.slice(key.lastIndexOf('|') + 1));
          if (!keptSet.has(Math.floor(t / crowsSpan) * crowsSpan)) continue;
          filtered.add(key);
          if (t < lo) lo = t;
          if (t + MINUTE > hi) hi = t + MINUTE;
        }
        fineMinutes = filtered;
        fineBounds = hi > lo ? { from: lo, to: hi } : null;
        fineStarts = fineBounds ? startsFor('cbars', fineMinutes) : [];
      }
    }

    let wideTotals: ChartBlock[] = [], wideRows: ChartBlock[] = [], fineTotals: ChartBlock[] = [], fineRows: ChartBlock[] = [];
    try {
      [wideTotals, wideRows, fineTotals, fineRows] = await Promise.all([
        plan.wideBounds ? this.#blocksOfStarts(info, 'cwide', wideStarts, plan.wideBounds.from, plan.wideBounds.to) : [],
        !sums && plan.wideBounds ? this.#blocksOfStarts(info, 'crowswide', wideRowStarts, plan.wideBounds.from, plan.wideBounds.to) : [],
        fineBounds ? this.#blocksOfStarts(info, 'cbars', fineStarts, fineBounds.from, fineBounds.to) : [],
        !sums && fineBounds ? this.#blocksOfStarts(info, 'crows', fineRowStarts, fineBounds.from, fineBounds.to) : [],
      ]);
    } catch {
      if (info.member === this.#member) this.#pendingGap = true;
      return answer;
    }
    if (info.member !== this.#member) return answer;

    const step = answer.step > 0 ? answer.step : ROW_STEP * Math.max(1, Math.round(rowStep / ROW_STEP));
    const bars: OlderBars = new Map();
    const counted = new Set<number>();
    // Count a healed minute iff NO requested market (archived or local-only) already held local trades at that minute.
    const countMinute = (t: number): boolean => {
      if (counted.has(t) || gap.anyLocalHeld(covIds, t)) return false;
      counted.add(t);
      return true;
    };
    const inWide = (id: string, t: number): boolean => plan.wideSlots.has(`${id}|${t}`);
    const singleBarTimes = tfMs === MINUTE && ids.length === 1 ? new Set(answer.bars.map(b => b.t)) : null;
    const inFine = (id: string, t: number): boolean => {
      if (!fineMinutes.has(`${id}|${t}`)) return false;
      // Veto splicing over a 1m bar that already holds local server data (e.g. healed right after coverage was cached).
      if (singleBarTimes?.has(t)) { this.#gaps!.invalidateHour(id, t); return false; }
      return true;
    };

    for (const b of wideTotals) addTotals(bars, b, 15, names, healFrom, ownTo, tfMs, inWide, countMinute);
    for (const b of wideRows) addRows(bars, b, 15, names, healFrom, ownTo, tfMs, step, inWide);
    for (const b of fineTotals) addTotals(bars, b, 1, names, healFrom, ownTo, tfMs, inFine, countMinute);
    for (const b of fineRows) addRows(bars, b, 1, names, healFrom, ownTo, tfMs, step, inFine);
    if (!bars.size) return answer;

    const venues = sums || ids.length < 2 ? null : [...(answer.venues ?? [])];
    const maxMinutes = Math.max(1, Math.round(tfMs / MINUTE));
    const merged: Bar[] = [];
    for (const bar of answer.bars) {
      const cut = bars.get(bar.t);
      if (!cut) { merged.push(bar); continue; }
      const combined = joined(cut, bar, step, venues);
      combined.minutes = Math.min(maxMinutes, combined.minutes);
      merged.push(barOf(combined, step, sums, venues));
      bars.delete(bar.t);
    }
    for (const cut of bars.values()) {
      cut.minutes = Math.min(maxMinutes, cut.minutes);
      merged.push(barOf(cut, step, sums, venues));
    }
    merged.sort((a, b) => a.t - b.t);
    return {
      ...answer,
      step: sums ? answer.step : step,
      fine: answer.fine > 0 ? answer.fine : ROW_STEP,
      bars: merged,
      ...(venues ? { venues } : {}),
    };
  }

  #gridHeld: { key: string; at: number; answer: Promise<FootprintResponse> } | null = null;
  /** The source's answer about no minute at all: its rows' height and what its bars carry. */
  #grid([inst, tf, , , rowStep, cuts, budget, venues, sums, priority]: Parameters<DataSource['footprint']>): Promise<FootprintResponse> {
    const key = JSON.stringify([inst, tf, rowStep, cuts, venues, sums]), now = this.#now();
    if (this.#gridHeld?.key !== key || now - this.#gridHeld.at >= SPLIT_MS) {
      const held = this.#gridHeld = { key, at: now, answer: this.#own.footprint(inst, tf, 0, 1, rowStep, cuts, budget, venues, sums, priority) };
      held.answer.catch(() => { if (this.#gridHeld === held) this.#gridHeld = null; });
    }
    return this.#gridHeld.answer;
  }

  /** The bars of [from, to) from the files, put before the source's. */
  async #older(info: Info, ids: string[], tfMs: number, from: number, to: number, rowStep: number, sums: boolean, live: FootprintResponse): Promise<Pick<FootprintResponse, 'step' | 'fine' | 'bars' | 'from' | 'venues'>> {
    const aligned = Math.floor(to / WIDE_MS) * WIDE_MS;
    const wide = tfMs % WIDE_MS === 0 && (to === aligned || (this.options.local && aligned > from));
    const most = MOST[sums ? 'sums' : 'rows'][wide ? 'wide' : 'fine'];
    const back = to - from > most ? Math.floor((to - most) / tfMs) * tfMs : from, reach = back <= info.first ? from : Math.max(from, back);
    const step = live.step > 0 ? live.step : ROW_STEP * Math.max(1, Math.round(rowStep / ROW_STEP)), names = this.#names(ids), bars: OlderBars = new Map();
    const take = async (lo: number, hi: number, coarse: boolean) => {
      const [totals, rows] = await Promise.all([this.#blocks(info, coarse ? 'cwide' : 'cbars', lo, hi), sums ? [] : this.#blocks(info, coarse ? 'crowswide' : 'crows', lo, hi)]);
      for (const b of totals) addTotals(bars, b, coarse ? 15 : 1, names, lo, hi, tfMs);
      for (const b of rows) addRows(bars, b, coarse ? 15 : 1, names, lo, hi, tfMs, step);
    };
    const start = wide && this.options.local ? Math.ceil(Math.max(reach, info.first) / WIDE_MS) * WIDE_MS : reach;
    if (wide && start < aligned) {
      if (reach < start) await take(reach, start, false);
      await take(start, aligned, true);
      if (aligned < to) await take(aligned, to, false);
    } else await take(reach, to, false);
    const venues = sums || ids.length < 2 ? null : [...live.venues ?? []], after: Bar[] = [];
    for (const bar of live.bars) {
      const cut = bars.get(bar.t);
      // The bar the two meet in.
      if (cut) bars.set(bar.t, joined(cut, bar, step, venues)); else after.push(bar);
    }
    const before = [...bars.values()].sort((a, b) => a.t - b.t).map(b => barOf(b, step, sums, venues));
    return { step: sums ? live.step : step, fine: live.fine > 0 ? live.fine : ROW_STEP, bars: [...before, ...after].sort((a, b) => a.t - b.t), from: reach, ...(venues ? { venues } : {}) };
  }

  #printTail = Promise.resolve();
  #localPrints(info: Info, own: PrintsOf, from: number, to: number, min: number, mine: (p: Print) => boolean, only?: PrintsOnly, signal?: AbortSignal): Promise<PrintsOf> {
    const run = this.#printTail.then(async () => {
      signal?.throwIfAborted();
      const wide = to - from > FINE_PRINTS_MS, set = wide ? 'cbigwide' : 'cbig';
      const span = info.spans[set], a = Math.max(from, orderflowSetFirst(info.bounds, set, info.first)), b = Math.min(to, orderflowSetThrough(info.bounds, set, info.through)); // RTB: per-set bounds
      if (!span || !(b > a)) return own;
      const kept: Print[] = [];
      let floor = min;
      const take = (trade: Print) => {
        if (!mine(trade)) return;
        kept.push(trade);
        if (kept.length === 2 * PRINTS_PER_ANSWER) kept.sort((x, y) => y.usd - x.usd).length = PRINTS_PER_ANSWER;
      };
      try {
        for (const start of fileStarts(span, a, b)) {
          const blocks = await this.#file(info, set, start);
          signal?.throwIfAborted();
          if (info.member !== this.#member) return own;
          for (const block of [...blocks.values()].sort((x, y) => x.hour - y.hour)) {
            if (block.hour >= b || block.hour + HOUR <= a) continue;
            floor = Math.max(floor, printsFloor(block, wide ? 100 : undefined));
            printsIn(block, this.#every, a, b, min, take);
          }
        }
      } catch { signal?.throwIfAborted(); return own; }
      const prints = largest([...kept, ...own.prints], PRINTS_PER_ANSWER);
      const all = Math.max(floor, own.floor, wholeFrom(prints, min));
      return { prints: only ? prints.filter(p => p.usd >= all) : prints, floor: all, final: own.final || floor > own.floor,
        ...(wide && floor > min || (all > min && own.prints.length >= PRINTS_PER_ANSWER) ? { wide: true } : {}) };
    });
    this.#printTail = run.then(() => {}, () => {});
    return run;
  }

  /** The source's own answer: everyone's orders, or only some of them. */
  async #ownPrints(from: number, to: number, min?: number, only?: PrintsOnly, signal?: AbortSignal): Promise<PrintsOf> {
    if (only) return this.#own.printsOf!(from, to, min ?? 0, only, signal);
    const prints = await this.#own.prints(from, to, min), floor = wholeFrom(prints, min ?? 0);
    return { prints, floor, final: floor <= (min ?? 0) };
  }

  /** An hour's file holds its largest trades alone, and says from what size it has them all: so does what is put together with one (`floor`). */
  async #prints(from: number, to: number, min?: number, only?: PrintsOnly, signal?: AbortSignal): Promise<PrintsOf> {
    const info = this.#known();
    if (!info || to <= info.first) return this.#ownPrints(from, to, min, only, signal);
    const split = await this.#split(info), ids = only && new Set(only.ids), mine = (p: Print): boolean => !only || (p.usd < only.max && ids!.has(p.id));
    if (this.options.local) {
      const own = await this.#ownPrints(from, to, min, only, signal);
      let end = own.prints.reduce((at, p) => Math.min(at, p.t), Math.min(to, split));
      if (end <= from) return own;
      // A late prune can leave recorder prints before the seam. A row's filters must not move that boundary.
      if (only) {
        signal?.throwIfAborted();
        const overlap = own.everyone ?? await this.#own.prints(from, end, min);
        end = overlap.reduce((at, p) => Math.min(at, p.t), end);
      }
      return end <= from ? own : this.#localPrints(info, own, from, end, min ?? 0, mine, only, signal);
    }
    let own: PrintsOf, olderList: Print[] = [], floor = min ?? 0, wide = false, alone = from >= split;
    if (from >= split) {
      own = await this.#ownPrints(from, to, min, only, signal);
    } else {
      const end = Math.min(to, split);
      wide = end - from > FINE_PRINTS_MS;
      const [rest, blocks] = await Promise.all([
        to > split ? this.#ownPrints(split, to, min, only, signal) : Promise.resolve<PrintsOf>({ prints: [], floor, final: true }),
        this.#blocks(info, wide ? 'cbigwide' : 'cbig', from, end).catch(() => null),
      ]);
      // Files that cannot be read now hide nothing the source recorded.
      if (!blocks) return this.#ownPrints(from, to, min, only, signal);
      for (const b of blocks) { printsIn(b, this.#every, from, end, min ?? 0, olderList); floor = Math.max(floor, printsFloor(b)); }
      olderList = olderList.filter(mine); own = rest;
    }
    let list = own.prints;
    if (this.#gaps && to > Math.max(from, split)) {
      const healed = await this.#healPrints(info, own.prints, Math.max(from, split), to, min ?? 0, ids);
      alone &&= healed.alone;
      if (healed.prints !== own.prints) { list = healed.prints.filter(mine); floor = Math.max(floor, healed.floor); wide ||= healed.wide; }
    }
    const prints = largest([...olderList, ...list], PRINTS_PER_ANSWER);
    // Asked for in parts, only the source's own answer can hold more: a file holds what it holds.
    const all = Math.max(floor, own.floor, wholeFrom(prints, min ?? 0));
    return { prints: only ? prints.filter(p => p.usd >= all) : prints, floor: all, final: own.final || floor > own.floor, ...(wide && floor > (min ?? 0) || (all > (min ?? 0) && own.prints.length >= PRINTS_PER_ANSWER) ? { wide: true } : {}),
      // With nothing of the files in it, nor any they would have for another market, what it was picked out of serves the next row too.
      ...(own.everyone && alone ? { everyone: own.everyone } : {}) };
  }

  /** The short stretches from before the source's recording out of the files, each with the size from which its hour's file holds every trade. */
  async #printsAt(starts: readonly number[], ms: number, min: number): Promise<PrintSlice[]> {
    const info = this.#known(), split = info ? await this.#split(info) : -Infinity, own = starts.filter(t => t >= split), recorded = own.length ? await this.#own.printsAt!(own, ms, min) : [];
    let next = 0;
    return Promise.all(starts.map(t => t >= split ? recorded[next++]! : this.#prints(t, t + ms, min)));
  }

  /**
   * With what the files hold of the minutes the source missed, and the size from which those files hold every trade (`wide`: the few largest of each
   * hour). `ids`: of these markets alone; `alone`: no market has any such minute there.
   */
  async #healPrints(info: Info, ownList: Print[], ownFrom: number, to: number, min: number, ids?: ReadonlySet<string>): Promise<{ prints: Print[]; floor: number; wide: boolean; alone: boolean }> {
    const own = { prints: ownList, floor: min, wide: false, alone: true };
    const covFrom = Math.max(ownFrom, info.first), ownTo = Math.min(to, info.through);
    if (!(ownTo > covFrom)) return own;
    const covTo = Math.min(to, Math.floor(this.#now() / MINUTE) * MINUTE);
    const allIds = [...ARCHIVED_MARKETS, SPOT.server];
    const gap = await this.#gaps!.missing(allIds, covFrom, Math.max(ownTo, covTo));
    if (info.member !== this.#member) return own;
    if (!gap) { this.#pendingGap = true; return own; }
    if (covTo > info.through && gap.healableBounds(allIds, info.through, covTo)) this.#pendingGap = true;
    own.alone = !gap.healableBounds(allIds, covFrom, ownTo);
    const healBounds = gap.healableBounds(ids ? allIds.filter(id => ids.has(id)) : allIds, covFrom, ownTo);
    if (!healBounds) return own;

    const spotTargetId = gap.hasNonMissing(SPOT.archived) && !gap.hasNonMissing(SPOT.server)
      ? SPOT.archived
      : gap.hasNonMissing(SPOT.server)
        ? SPOT.server
        : ownList.some(p => p.id === SPOT.archived) ? SPOT.archived : SPOT.server;
    const checkMarkets = [...ARCHIVED_MARKETS.filter(id => id !== SPOT.archived), spotTargetId].filter(id => !ids || ids.has(id));
    const gapSpan = healBounds.to - healBounds.from;
    const wide = gapSpan > FINE_PRINTS_MS, set = wide ? 'cbigwide' : 'cbig', span = info.spans[set];
    if (!span) return own;
    const startSet = new Set<number>();
    for (let m = healBounds.from; m < healBounds.to; m += MINUTE) {
      if (checkMarkets.some(id => gap.isHealable(id, m))) startSet.add(Math.floor(m / span) * span);
    }
    const starts = [...startSet].sort((a, b) => a - b);
    const blocks = await this.#blocksOfStarts(info, set, starts, healBounds.from, healBounds.to).catch(() => null);
    if (info.member !== this.#member) return own;
    if (!blocks) { this.#pendingGap = true; return own; }
    const nameOf: NameOf = archived => archived === SPOT.archived ? spotTargetId : archived;
    const raw: Print[] = [];
    for (const b of blocks) printsIn(b, nameOf, covFrom, ownTo, min, raw);
    const filtered = raw.filter(p => gap.isHealable(p.id, Math.floor(p.t / MINUTE) * MINUTE));
    return { prints: mergePrints(ownList, filtered), floor: blocks.reduce((a, b) => Math.max(a, printsFloor(b)), min), wide, alone: false };
  }

  async #liquidations(from: number, to: number, min?: number): Promise<Liquidation[]> {
    const info = this.#known(), ownFn = this.#own.liquidations!;
    if (!info || to <= orderflowSetFirst(info.bounds, 'cliq', info.first)) return ownFn(from, to, min); // RTB: per-set bounds
    const split = await this.#split(info);
    if (this.options.local) {
      const own = await ownFn(from, to, min), end = own.reduce((at, p) => Math.min(at, p.t), Math.min(to, split));
      if (end <= from) return own;
      const older: Liquidation[] = [];
      const blocks = await this.#blocks(info, 'cliq', from, end).catch(() => []);
      for (const b of blocks) liquidationsIn(b, this.#every, from, end, min ?? 0, older);
      return largest([...older, ...own], LIQUIDATIONS_PER_ANSWER);
    }
    let own: Liquidation[], olderList: Liquidation[] = [];
    if (from >= split) {
      own = await ownFn(from, to, min);
    } else {
      const end = Math.min(to, split);
      const [rest, blocks] = await Promise.all([
        to > split ? ownFn(split, to, min) : Promise.resolve<Liquidation[]>([]),
        this.#blocks(info, 'cliq', from, end).catch(() => null),
      ]);
      if (!blocks) return ownFn(from, to, min);
      for (const b of blocks) liquidationsIn(b, this.#every, from, end, min ?? 0, olderList);
      own = rest;
    }
    if (!this.#gaps || !(to > Math.max(from, split))) return largest([...olderList, ...own], LIQUIDATIONS_PER_ANSWER);
    const healedOwn = await this.#healLiquidations(info, own, Math.max(from, split), to, min ?? 0);
    return largest([...olderList, ...healedOwn], LIQUIDATIONS_PER_ANSWER);
  }

  async #healLiquidations(info: Info, own: Liquidation[], ownFrom: number, to: number, min: number): Promise<Liquidation[]> {
    const covFrom = Math.max(ownFrom, info.first), ownTo = Math.min(to, info.through);
    if (!(ownTo > covFrom)) return own;
    const covTo = Math.min(to, Math.floor(this.#now() / MINUTE) * MINUTE);
    const allIds = [...ARCHIVED_MARKETS, SPOT.server];
    const gap = await this.#gaps!.missing(allIds, covFrom, Math.max(ownTo, covTo));
    if (info.member !== this.#member) return own;
    if (!gap) { this.#pendingGap = true; return own; }
    if (covTo > info.through && gap.healableBounds(LIQ_MARKETS, info.through, covTo)) this.#pendingGap = true;
    const healBounds = gap.healableBounds(LIQ_MARKETS, covFrom, ownTo);
    if (!healBounds) return own;
    const span = info.spans.cliq;
    if (!span) return own;
    const startSet = new Set<number>();
    for (let m = healBounds.from; m < healBounds.to; m += MINUTE) {
      if (LIQ_MARKETS.some(id => gap.isHealable(id, m))) startSet.add(Math.floor(m / span) * span);
    }
    const starts = [...startSet].sort((a, b) => a - b);
    const blocks = await this.#blocksOfStarts(info, 'cliq', starts, healBounds.from, healBounds.to).catch(() => null);
    if (info.member !== this.#member) return own;
    if (!blocks) { this.#pendingGap = true; return own; }
    const raw: Liquidation[] = [];
    for (const b of blocks) liquidationsIn(b, this.#every, covFrom, ownTo, min, raw);
    const filtered = raw.filter(l => gap.isHealable(l.id, Math.floor(l.t / MINUTE) * MINUTE));
    return mergeLiquidations(own, filtered);
  }

  /**
   * 24-hour per-second flow on a local server (`ServerSource` only): strictly non-blocking local-first.
   * Never awaits `/api/v2/coverage` or remote `cflow` files on the hot path so live WebSocket seconds in `FlowBook.#held`
   * are never stalled. If coverage and `cflow` are already warm in memory, splices synchronously; otherwise returns `own`
   * immediately and runs coverage + `cflow` fetch in the background, firing `onFlowChange()` only when real gap data lands.
   */
  async #flow(ids: string[], from: number, to: number): Promise<FlowFrame> {
    this.#lastFlowAsk = { ids: [...ids], from, to };
    const own = await this.#own.flow!(ids, from, to);
    const info = this.#known();
    if (!info || !this.#gaps) return own;
    const archIds = archivedCoverageIds(ids);
    const start = Math.floor(from / MINUTE) * MINUTE, end = Math.ceil(to / MINUTE) * MINUTE;
    const covFrom = Math.max(start, info.first), covTo = Math.min(end, Math.floor(this.#now() / MINUTE) * MINUTE);
    if (!archIds.length || !(covTo > covFrom)) return own;

    const healEnd = Math.min(end, info.through);
    const gap = this.#gaps.peekMissing(archIds, covFrom, covTo);
    if (gap) {
      if (covTo > info.through && gap.healableBounds(archIds, info.through, covTo)) this.#pendingFlowGap = true;
      const bounds = gap.healableBounds(archIds, covFrom, healEnd);
      const span = info.spans.cflow;
      if (!bounds || !span) return own;
      const starts = fileStarts(span, bounds.from, bounds.to);
      const ready: Map<number, ChartBlock>[] = [];
      for (const s of starts) {
        const map = this.#readyFile(info, 'cflow', s);
        if (!map) { ready.length = 0; break; }
        ready.push(map);
      }
      if (ready.length === starts.length) {
        const blocks = ready.flatMap(f => [...f.values()]).filter(b => b.hour < bounds.to && b.hour + HOUR > bounds.from).sort((a, b) => a.hour - b.hour);
        return spliceFlowFrame(own, ids, covFrom, healEnd, blocks, gap, (id, m) => this.#gaps!.invalidateHour(id, m));
      }
    }

    this.#startBgFlowHeal(info, ids, archIds, covFrom, covTo, healEnd);
    return own;
  }

  #startBgFlowHeal(info: Info, ids: readonly string[], archIds: readonly string[], covFrom: number, covTo: number, healEnd: number): void {
    const member = info.member;
    const bgKey = `${member}|${covFrom}|${healEnd}|${archIds.join(',')}`;
    if (this.#flowBg.has(bgKey)) return;
    this.#flowBg.add(bgKey);
    void (async () => {
      const gap = await this.#gaps!.missing(archIds, covFrom, covTo);
      if (member !== this.#member || this.#info?.member !== member) return;
      if (!gap) { this.#pendingFlowGap = true; return; }
      if (covTo > info.through && gap.healableBounds(archIds, info.through, covTo)) this.#pendingFlowGap = true;
      const bounds = gap.healableBounds(archIds, covFrom, healEnd);
      const span = info.spans.cflow;
      if (!bounds || !span) return;
      const starts = fileStarts(span, bounds.from, bounds.to);
      if (member !== this.#member) return;
      const files = await Promise.all(starts.map(s => this.#file(info, 'cflow', s)));
      if (member !== this.#member) return;
      // Check whether at least one block contains data overlapping the healable bounds.
      const hasBlocks = files.some(f => [...f.values()].some(b => b.hour < bounds.to && b.hour + HOUR > bounds.from));
      if (hasBlocks) {
        this.onFlowChange();
      } else {
        // Incomplete or 404 edge copy: schedule one bounded retry after STALE_RETRY_MS while this membership is active.
        const anyStale = starts.some(s => { const h = this.#files.get(`cflow/${s}`); return !!h && h.stale && h.tries < STALE_MAX_TRIES; });
        if (anyStale && !this.#staleRetry) {
          this.#staleRetry = setTimeout(() => {
            this.#staleRetry = null;
            if (member === this.#member && this.#info?.member === member) {
              this.#startBgFlowHeal(this.#info, ids, archIds, covFrom, covTo, Math.min(covTo, this.#info.through));
            }
          }, STALE_RETRY_MS + 100);
          (this.#staleRetry as { unref?: () => void }).unref?.();
        }
      }
    })().catch(() => { if (member === this.#member) this.#pendingFlowGap = true; }).finally(() => { this.#flowBg.delete(bgKey); });
  }

  /** Minutes of flow: the files' up to where the source's own begin (and inside missing server gaps), market by market. */
  async #flowMinutes(ids: string[], from: number, to: number): Promise<FlowMinutesFrame> {
    const start = Math.floor(from / MINUTE) * MINUTE, end = Math.ceil(to / MINUTE) * MINUTE, info = this.#known();
    const own = this.#own.flowMinutes ? await this.#own.flowMinutes(ids, from, to) : { from: start, to: end, instruments: [] };
    if (!info || start >= info.through || end <= info.first) return own;
    const most = end - this.#flowMs, a = Math.max(start, info.first, most), n = (end - a) / MINUTE;
    if (!(n > 0)) return own;

    if (this.#gaps) {
      const archIds = archivedCoverageIds(ids);
      if (!archIds.length) return own;
      // Within server retention (`now - SOURCE_REACH_MS`), always require explicit missing coverage (even before a quiet market's first trade).
      const covFrom = Math.max(a, Math.floor((this.#now() - SOURCE_REACH_MS) / MINUTE) * MINUTE);
      const covTo = Math.min(end, Math.floor(this.#now() / MINUTE) * MINUTE);
      let gap: GapMap | null = null;
      if (covTo > covFrom) gap = await this.#gaps.missing(archIds, covFrom, covTo);
      if (info.member !== this.#member) return own;
      if (covTo > covFrom && !gap) this.#pendingFlowGap = true;
      if (gap && covTo > info.through && gap.healableBounds(archIds, info.through, covTo)) this.#pendingFlowGap = true;
      const preEnd = Math.min(end, info.through, covFrom);
      const needPre = preEnd > a;
      const gapBounds = gap ? gap.healableBounds(archIds, covFrom, Math.min(end, info.through)) : null;
      if (!needPre && !gapBounds) return own;
      const fetchFrom = needPre ? a : gapBounds!.from;
      const fetchTo = gapBounds ? Math.max(preEnd, gapBounds.to) : preEnd;
      let blocks: ChartBlock[];
      try {
        blocks = await this.#blocks(info, 'cflow', fetchFrom, fetchTo);
      } catch {
        if (info.member === this.#member) this.#pendingFlowGap = true;
        return own;
      }
      if (info.member !== this.#member) return own;
      const spliced = spliceFlowMinutes(own, ids, a, end, blocks, gap, covFrom, (id, m) => this.#gaps!.invalidateHour(id, m));
      return { from: a === most ? a : start, to: end, instruments: spliced.instruments };
    }

    let blocks: ChartBlock[];
    const archiveEnd = this.options.local ? Math.min(end, await this.#split(info)) : Math.min(end, info.through);
    if (archiveEnd <= a) return own;
    try { blocks = await this.#blocks(info, 'cflow', a, archiveEnd); } catch (error) { if (this.#own.flowMinutes) return own; throw error; }
    const held = new Map<string, FlowMinutesSeries>(), firsts = new Map<string, number>(), mine = new Map(own.instruments.map(s => [s.id, s]));
    const series = (id: string): FlowMinutesSeries => {
      let s = held.get(id);
      if (!s) { s = { id, t0: a, buy: new Float32Array(n), sell: new Float32Array(n), px: new Float32Array(n), lo: new Float32Array(n), hi: new Float32Array(n) }; held.set(id, s); }
      return s;
    };
    for (const b of blocks) eachFlowMinute(b, this.#names(ids), a, archiveEnd, (id, t, buy, sell, px) => {
      const s = series(id), i = (t - a) / MINUTE, delta = buy - sell;
      if (!firsts.has(id) || i < firsts.get(id)!) firsts.set(id, i);
      s.buy[i] = buy; s.sell[i] = sell; s.px[i] = px;
      // How far the running delta went inside the minute is not kept: as far as it ended.
      s.lo[i] = Math.min(0, delta); s.hi[i] = Math.max(0, delta);
    });
    const out: FlowMinutesSeries[] = own.instruments.filter(s => !held.has(s.id));
    for (const [id, s] of held) {
      const after = mine.get(id), first = firsts.get(id)!;
      if (after && after.t0 <= a + first * MINUTE) { out.push(after); continue; }
      const cols = ['buy', 'sell', 'px', 'lo', 'hi'] as const;
      if (after) for (const k of cols) s[k].set(after[k].subarray(0, Math.max(0, n - (after.t0 - a) / MINUTE)), (after.t0 - a) / MINUTE);
      out.push({ id, t0: a + first * MINUTE, buy: s.buy.subarray(first), sell: s.sell.subarray(first), px: s.px.subarray(first), lo: s.lo.subarray(first), hi: s.hi.subarray(first) });
    }
    return { from: a === most ? a : start, to: end, instruments: out };
  }
}

/** The `most` largest, oldest first. */
function largest<T extends { t: number; usd: number }>(list: T[], most: number): T[] {
  if (list.length > most) list = list.sort((a, b) => b.usd - a.usd).slice(0, most);
  return list.sort((a, b) => a.t - b.t);
}

/** The bar the files and the source meet in: the two added up. */
function joined(older: OlderBar, bar: Bar, step: number, venues: readonly string[] | null): OlderBar {
  older.buy += bar.buyUsd; older.sell += bar.sellUsd; older.buyCoin += bar.buyCoin ?? 0; older.sellCoin += bar.sellCoin ?? 0; older.minutes += bar.minutes ?? 0;
  if (bar.stats) { older.buyN += bar.stats.buyN; older.sellN += bar.stats.sellN; for (let i = 0; i < 8; i++) { older.sizes[i]! += bar.stats.buy[i]!; older.sizes[8 + i]! += bar.stats.sell[i]!; } }
  else older.complete = false;
  bar.rows.forEach(([price, buy, sell], i) => {
    const row = Math.round(price / step), parts = venues ? bar.venueRows?.[i] : undefined;
    if (!parts) { addRow(older.rows, row, null, buy, sell); return; }
    for (let k = 0; k < parts.length; k += 3) addRow(older.rows, row, venues![parts[k]!] ?? null, parts[k + 1]!, parts[k + 2]!);
  });
  return older;
}

/** A bar as a source answers it. `venues`: the answer's markets, which its rows' parts name by place (those not in it yet are put in). */
function barOf(b: OlderBar, step: number, sums: boolean, venues: string[] | null): Bar {
  const rows: [number, OlderRow][] = sums ? [] : [...b.rows].sort((x, y) => x[0] - y[0]);
  const place = (id: string): number => { const i = venues!.indexOf(id); return i >= 0 ? i : venues!.push(id) - 1; };
  return {
    t: b.t, rows: rows.map(([row, c]) => [row * step, c.buy, c.sell]), buyUsd: b.buy, sellUsd: b.sell, minutes: b.minutes, older: true,
    ...(b.complete ? { stats: { buyN: b.buyN, sellN: b.sellN, buy: [...b.sizes.subarray(0, 8)], sell: [...b.sizes.subarray(8)] } } : {}),
    ...(sums ? { buyCoin: b.buyCoin, sellCoin: b.sellCoin } : {}),
    ...(venues ? { venueRows: rows.map(([, c]) => [...c.parts].flatMap(([id, [buy, sell]]) => [place(id), buy, sell])) } : {}),
  };
}
