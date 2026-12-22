import { BROWSER_RETENTION_MS, Engine } from '../../shared/engine.ts';
import { browserVenues, restoreSelection } from '../../shared/venues.ts';
import { setPageShown } from '../../shared/far-book.ts';
import type { Coin } from '../../shared/coins.ts';
import type { Print } from '../../shared/prints.ts';
import { openRecordings, type Recordings, type StoredColumn } from './idb.ts';
import type { FeedsIn, FeedsOut, RpcCall } from './protocol.ts';
import { PREVIEW_MS, waitOf } from './waits.ts';
import { frameOf } from './levels-frame.ts';
import { heldOf, importHistory, readLatest, type HistoryRows, type ImportTotals } from './history-import.ts';
import { DAY_HOURS, PHONE_RECENT_HOURS, historyWork, importSince, type MemoryClass } from '../history-window.ts';
import { parseTilesInfo, type TilesInfo } from '../archive/tiles.ts';
import { CONTIGUOUS_GAP_MS } from '../../shared/columns.ts';
import { useMergeKernel } from '../../shared/merge.ts';
import { loadKernels } from '../kernels.ts';
import { useBinanceRoutes } from '../../shared/binance-routes.ts';

/**
 * The data engine on its own thread: exchange sockets, book valuation, recording and the history requests all run here, and the page
 * receives the same frames and answers a server would send. Nothing in this file talks to a server of ours.
 */

// The books' distance merge runs in WebAssembly once the kernels have loaded (until then, and if they never do, in JavaScript: the same
// result either way, shared/merge.ts).
void loadKernels().then(k => useMergeKernel(k.mergeByDistance), () => { /* the JavaScript merge stays */ });

// Binance's market-data hosts where its usual ones refuse this visitor's country (shared/binance-routes.ts; the server never moves).
useBinanceRoutes();

const scope = self as unknown as { postMessage(message: FeedsOut, transfer?: Transferable[]): void; onmessage: ((event: MessageEvent<FeedsIn>) => void) | null };
const post = (message: FeedsOut, transfer: Transferable[] = []): void => scope.postMessage(message, transfer);

let engine: Engine | null = null;
let recordings: Recordings | null = null;
/** Whether this tab holds the role of writing recordings. */
let recording = false;

/** Lets go of the recorder role (set while this worker holds it). */
let giveUpRecorder: (() => void) | null = null;
/** Set when this tab's storage has stopped working: it takes no recorder role from then on, even one it was already waiting in line for. */
let storageFailed = false;

/**
 * Only one tab records: the lock is held for as long as this worker lives, and the next waiting tab takes over when it ends. A tab asks
 * for it only when it can write (see `init`), and gives it up when its storage stops working, so a tab that cannot record never keeps one
 * that can from it.
 */
function claimRecorder(lock: string): void {
  const locks = (navigator as Navigator & { locks?: LockManager }).locks;
  const grant = (): void => { recording = true; post({ type: 'recording', recording: true }); };
  if (!locks) { grant(); return; }
  void locks.request(lock, () => {
    if (storageFailed) return undefined;   // the lock is handed straight on
    grant(); return new Promise<void>(resolve => { giveUpRecorder = resolve; });
  }).catch(() => { if (!storageFailed) grant(); });
}
function stopRecording(): void {
  storageFailed = true;
  giveUpRecorder?.(); giveUpRecorder = null;
  recording = false;
  // Said whether or not this tab held the role: a tab waiting in line for it must not be taken for one whose turn has not come.
  post({ type: 'recording', recording: false, failed: true });
}

/**
 * Settled once the engine has its recordings and the recorded history (or will have none): the questions about what was recorded wait for
 * it (`HISTORY_WAITS` in browser/waits.ts), so they are answered with the day, not with the seconds since the page opened.
 */
let historyIn!: () => void, historyDone = false;
const historyLanded = new Promise<void>(resolve => { historyIn = resolve; });
/**
 * Settled once the engine holds the newest minutes of the recordings (`Engine.preview`), never when there are none: the map's own load waits
 * for this or the history, whichever comes first (a day takes seconds to read back; the hours the map opens on, a fifth of one).
 */
let previewIn!: () => void, previewDone = false;
const previewLanded = new Promise<void>(resolve => { previewIn = () => { previewDone = true; resolve(); }; });
/** Released once the page's initial cold-start visible archive tiles have landed (or on a 1m columns request / `TILES_YIELD_MS`). */
const TILES_YIELD_MS = 1_800;
const isSlowConnection = (): boolean => {
  const link = (globalThis.navigator as { connection?: { saveData?: boolean; effectiveType?: string } } | undefined)?.connection;
  return Boolean(link && (link.saveData === true || /(^|-)(2g|3g)$/.test(link.effectiveType ?? '')));
};
let releaseM1Import: (() => void) | null = null;
let tilesAlreadyReady = false;
/** Whether columns were answered from the newest minutes alone: the history's message says so, and the page asks for them again. */
let columnsEarly = false;
/** Settled once the first history import (including any late `rest` tail) has finished, or determined there will be none. */
let firstImportIn!: () => void;
const firstImportDone = new Promise<void>(resolve => { firstImportIn = resolve; });
/**
 * On-demand flow extension for a phone that opened on fewer than a day of recorded history (`extendFlow`): the history folder URL, how many
 * hours are already covered, where recordings were loaded into memory from, where extended flow begins, the `LateHours` bridge once attached,
 * hours whose flow was already read in this visit (never marked imported in IndexedDB), and single-flight/queued state.
 */
let historyBase = '';
let flowCoveredHours = 0;
let flowLoadedFrom = -Infinity;
let flowFrom = Infinity;
let lateHours: LateHours | null = null;
const flowHoursRead = new Set<number>();
let flowExtending = false;
let flowQueuedHours = 0;

/**
 * The engine starts at once, on the venues' sockets alone, so the book, the price, the trades and the flow move within a second of the
 * page opening; the recordings and the recorded history are read meanwhile and handed to it when they are in (`Engine.attach`).
 */
async function init(selected: string[] | null, known: string[] | null, persist: boolean, coin: Coin, tier: number, database: string, lock: string, history: string, historyHours: number, memory: MemoryClass): Promise<void> {
  historyBase = history;
  flowCoveredHours = history && historyHours > 0 ? Math.min(DAY_HOURS, historyHours) : 0;
  const keeps = persist && typeof indexedDB !== 'undefined';
  const venues = browserVenues(coin);
  const next = new Engine({ coin, tier, venues, deferred: keeps });
  next.onLevels = (books, asOf) => post({ type: 'levels', frame: frameOf(books, asOf) });
  next.onTick = tick => post({ type: 'tick', tick });
  next.onPrints = (items: Print[]) => post({ type: 'prints', items });
  next.onLiquidations = items => post({ type: 'liquidations', items });
  next.onFlow = items => post({ type: 'flow', items });
  next.onOiLive = (instrumentId, reading) => post({ type: 'oi', instrumentId, t: reading.t, base: reading.base, ...(reading.quote !== undefined ? { quote: reading.quote } : {}) });
  next.onTape = batch => post({ type: 'tape', batch }, [batch.inst.buffer, batch.t.buffer, batch.price.buffer, batch.usd.buffer, batch.lo.buffer, batch.hi.buffer]);
  next.onAbsorption = found => post({ type: 'absorption', groups: found.groups, minutes: found.minutes });
  next.onStatus = venues => post({ type: 'status', venues });
  next.onRecovered = (id, from, to) => post({ type: 'recovered', id, from, to });
  next.select(restoreSelection(selected, known, venues) ?? venues.filter(v => v.recommended).map(v => v.id));
  next.start();
  engine = next;
  post({ type: 'ready' });
  if (!keeps) { post({ type: 'recordings', persisted: false }); historyDone = true; historyIn(); firstImportIn(); return; }
  const gridSteps = new Map<string, number>(), tiles: { info: TilesInfo | null; hourBooks: boolean } = { info: null, hourBooks: true };
  // The engine runs whatever becomes of them: a failure here is not the engine's.
  // The newest minutes come first: the map is drawn from them while the rest is read.
  const newest = (columns: StoredColumn[]): void => {
    if (previewDone) return;
    if (next.preview({ load: () => columns })) previewIn();
  };
  const late = new LateHours(next);
  lateHours = late;
  let rest: Promise<void> | undefined;
  try { rest = (await readRecordings(database, lock, history, historyHours, memory, gridSteps, tiles, newest, late, () => previewDone)).rest; }
  catch (error) { console.warn('the recordings could not be read:', error); }
  // No task runs between the import's word and this hand-over, so every hour goes either into the recordings before it or to the engine after.
  try { next.attach(recordings, gridSteps, rest !== undefined); }
  catch (error) { console.error('the recordings could not be handed to the engine:', error); }
  late.begin();
  // A pass of the live feeds first: the hand-over and the questions held for it each take a moment of this thread.
  setTimeout(() => { historyDone = true; historyIn(); post({ type: 'history', tiles: tiles.info, hourBooks: tiles.hourBooks, ...(columnsEarly ? { columnsEarly: true } : {}) }); }, 0);
  try { if (rest) { await rest; late.say(); } } finally { firstImportIn(); }
}

/**
 * The page hears of the hours that come in late this long after the first of them, then after 4 s, 8 s, and every 16 s at most, and once more
 * when no more will come: each word of it makes every pane ask again, so a slow line costs a few rounds of questions rather than one an hour.
 */
const LATE_FIRST_MS = 800, LATE_AGAIN_MS = 2_500, LATE_MOST_MS = 8_000;
/**
 * The hours of the recorded history that come in once the engine runs: into it and its recordings, and the page told where they are, several
 * at a time.
 */
class LateHours {
  /** The engine has its recordings: what the import adds from here on goes to it. */
  on = false;
  #from = Infinity; #to = -Infinity; #found: { tiles: TilesInfo | null; hourBooks: boolean } | null = null;
  #timer: ReturnType<typeof setTimeout> | null = null; #saidAt = -Infinity; #again = LATE_AGAIN_MS;
  constructor(private readonly engine: Engine) {}

  begin(): void { this.on = true; }
  addColumns(kept: Recordings, columns: Parameters<Recordings['importColumns']>[0]): number {
    const taken = this.engine.lateColumns(columns);
    for (const { inst, step, column } of taken) kept.columns.save(inst, column, step);
    return taken.length;
  }
  async addRows(kept: Recordings, rows: HistoryRows): Promise<number> {
    const taken = kept.lateRows(rows, this.engine.holds);
    await this.engine.lateRows(taken, () => new Promise<void>(resolve => setTimeout(resolve, 0)));
    return Object.values(taken).reduce((sum, list: readonly unknown[]) => sum + list.length, 0);
  }
  landed(hour: number): void { this.#from = Math.min(this.#from, hour); this.#to = Math.max(this.#to, hour + 3_600_000); this.#soon(); }
  found(tiles: TilesInfo | null, hourBooks: boolean): void { this.#found = { tiles, hourBooks }; this.#soon(); }
  #soon(): void { this.#timer ??= setTimeout(() => this.say(), Math.max(LATE_FIRST_MS, this.#saidAt + this.#again - performance.now())); }
  /** Tell the page now what it has not heard of yet, if anything. */
  say(): void {
    if (this.#timer) clearTimeout(this.#timer); this.#timer = null;
    const any = this.#to > this.#from, found = this.#found;
    if (!any && !found) return;
    if (this.#saidAt > -Infinity) this.#again = Math.min(LATE_MOST_MS, this.#again * 2);
    this.#saidAt = performance.now();
    post({ type: 'late', from: any ? this.#from : 0, to: any ? this.#to : 0, ...(found ?? {}) });
    this.#from = Infinity; this.#to = -Infinity; this.#found = null;
  }
}

/**
 * Open the recordings and read the recorded history into them (`gridSteps`: the service's grid for books they hold nothing of; `newest`: the
 * map's newest minutes, given before the rest is read). What of the history has not come in time is read on behind the page into `late`:
 * `rest` settles once it is in, or given up.
 */
async function readRecordings(database: string, lock: string, history: string, historyHours: number, memory: MemoryClass, gridSteps: Map<string, number>, tiles: { info: TilesInfo | null; hourBooks: boolean }, newest: (columns: StoredColumn[]) => void, late: LateHours, hasPreview: () => boolean): Promise<{ rest?: Promise<void> }> {
  // A write that fails is tried again (the status bar says so meanwhile); only a newer page taking the database over ends the saving here.
  let failing = false;
  const events = {
    failed: (error: unknown, fatal: boolean): void => {
      if (fatal) { console.warn('recordings are no longer being saved:', error); stopRecording(); return; }
      if (!failing) { failing = true; console.warn('a recording could not be saved; trying again:', error); post({ type: 'recording', recording, failed: true }); }
    },
    recovered: (): void => { failing = false; console.info('recordings are being saved again'); post({ type: 'recording', recording }); },
  };
  // The service's latest.json is asked for while the recordings are read back: the import asks it first, and it is in by then.
  const latest = history && historyHours > 0 ? readLatest(history) : null;
  // Where the long history begins (and its tile manifest), said at once: the page frames its first view and starts fetching archive tiles
  // immediately while the heavy m1 hour files are still being read in the background.
  void latest?.then(answer => {
    const ahead = parseTilesInfo(answer.latest?.tiles);
    if (ahead) post({ type: 'depthFrom', first: ahead.first, tiles: ahead, hourBooks: Object.keys(answer.latest?.steps ?? {}).length > 0 });
    else post({ type: 'depthFrom', first: null });
  });
  // A phone or a tablet holds what its memory takes (app/history-window.ts `HISTORY_WORK`): its recordings from the hours it reads of the
  // recorded history, newest first, as far as its share goes, and the recorded history within what is left of it.
  const work = historyWork(memory), opened = Date.now();
  const limit = Number.isFinite(work) ? { from: importSince(opened, Math.max(historyHours, PHONE_RECENT_HOURS), BROWSER_RETENTION_MS), work } : undefined;
  flowLoadedFrom = limit ? limit.from : opened - BROWSER_RETENTION_MS;
  try { recordings = await openRecordings(database, opened - BROWSER_RETENTION_MS, () => recording, events, { since: opened - PREVIEW_MS, take: newest }, limit); }
  catch (error) { console.warn('recordings are not kept this session:', error); }
  post({ type: 'recordings', persisted: recordings !== null, ...(hasPreview() ? { hasPreview: true } : {}) });
  if (!recordings) return {};
  // Ask the browser not to evict the recordings when disk is short (it may decline, and some browsers ask the person).
  void navigator.storage?.persist?.().catch(() => false);
  claimRecorder(lock);
  // The recorded history (app/history-url.ts): the minutes of the day before this visit, read into the recordings before the engine is given
  // them; a phone reads its last few hours only, from the start of the oldest one (app/history-window.ts). The recordings keep their day either way.
  if (history && historyHours > 0) {
    // What is held is judged by the trades stored, whole (`heldCoverage`): an hour whose trades a phone's share left unread is not read again.
    const kept = recordings, now = Date.now(), since = importSince(now, historyHours, BROWSER_RETENTION_MS), held = heldOf(kept.columns.load(since), kept.heldCoverage(), kept.importedHours(), kept.staleHours()), epoch = kept.writeEpoch();
    flowFrom = Math.min(flowFrom, since);
    // What its own recordings brought is spent: the history brings its newest minutes within what is left.
    const left = Number.isFinite(work) ? Math.max(0, work - kept.work) : Infinity;
    // Whether its hours carry the coin's book minutes (book steps named): a coin kept as tiles alone (ETH, SOL) has its day from the tiles too.
    const hourBooks = (steps: Record<string, number> | undefined): boolean => Object.keys(steps ?? {}).length > 0;
    // Cold start with empty IDB on a normal connection: hold `m1` downloads briefly while visible archive tiles download uncontested over the shared CDN pipe.
    // Released immediately on `tilesReady`, any `columns` RPC (1m chart), absent tiles, or `TILES_YIELD_MS`. Skipped on slow/2g/3g/saveData links.
    let deferStart: Promise<void> | undefined;
    if (!hasPreview() && !tilesAlreadyReady && !isSlowConnection()) {
      let timer: ReturnType<typeof setTimeout> | null = null;
      deferStart = new Promise<void>(resolve => {
        const go = (): void => { if (timer !== null) { clearTimeout(timer); timer = null; } releaseM1Import = null; resolve(); };
        releaseM1Import = go;
        timer = setTimeout(go, TILES_YIELD_MS);
      });
      void latest?.then(answer => { if (!parseTilesInfo(answer.latest?.tiles)) releaseM1Import?.(); });
    }
    const done = await importHistory({
      url: history, held, since, now, work: left, ...(latest ? { latest } : {}), ...(deferStart ? { deferStart } : {}),
      add: columns => {
        if (late.on) return late.addColumns(kept, columns);
        const added = kept.importColumns(columns);
        // Cold start (empty IDB): hand the first newest hour's imported columns directly to `Engine.preview` so 1m views never stall 5 s.
        if (!hasPreview() && added > 0) newest(columns.map(c => ({ instrumentId: c.inst, step: c.step, column: c.column })));
        return added;
      },
      addRows: rows => {
        if (late.on) return late.addRows(kept, rows).then(count => { if (rows.hour !== null && rows.hour >= since) flowHoursRead.add(rows.hour); return count; });
        const count = kept.importRows(rows);
        if (rows.hour !== null && rows.hour >= since) flowHoursRead.add(rows.hour);
        return count;
      },
      landed: (hour, sealed) => { late.landed(hour); if (sealed) void kept.markImported([hour], epoch); },
      foundLate: found => late.found(found.tiles, found.tiles ? hourBooks(found.steps) : true),
    });
    const say = (what: ImportTotals & { error?: string }): void => {
      if (what.error || what.failed) console.warn('recorded history:', what.error ?? `${what.failed} hours could not be read`);
      if (what.over) console.info(`recorded history: ${what.over} hours read without their older footprint and large trades, past what this device holds`);
      if (what.columns || what.rows) console.info(`recorded history: ${what.columns} map minutes and ${what.rows} other records from ${what.hours} hours`);
    };
    if (done.rest) console.info(done.steps ? `recorded history: the page opens on ${done.hours} hours, ${done.waiting} more are read behind it` : `recorded history: the page opens without it (${done.error}), it is asked for again behind it`); else say(done);
    if (done.read.length) void kept.markImported(done.read, epoch);
    // A book this page holds nothing of (and was given nothing of in time) records on the service's grid, so the next visit can show
    // the service's minutes with its own.
    for (const [inst, step] of Object.entries(done.steps ?? {})) if (!held.steps.has(inst)) gridSteps.set(inst, step);
    // The long history's tiles, from the same latest.json: the page reads the windows before its day from them (app/archive/).
    tiles.info = done.tiles ?? null;
    if (tiles.info) tiles.hourBooks = hourBooks(done.steps);
    if (done.rest) return { rest: done.rest.then(say) };
  }
  return {};
}

async function answer(call: RpcCall, run: Engine): Promise<{ result: unknown; transfer: Transferable[] }> {
  // Cancel the cold-start `m1` yield only when a `columns` RPC genuinely needs `m1` hours (`1m` step or non-early reader).
  if (call.method === 'columns' && (!call.early || call.stepMs <= 60_000)) { tilesAlreadyReady = true; releaseM1Import?.(); }
  // The questions held for the history are answered a task each, so the live feeds' passes run between them. The map's own load waits for
  // the newest recordings only, when the page has any (`previewLanded`, browser/waits.ts).
  const wait = historyDone ? 'none' : waitOf(call);
  if (wait !== 'none') { await (wait === 'newest' ? Promise.race([historyLanded, previewLanded]) : historyLanded); await new Promise(resolve => setTimeout(resolve, 0)); }
  switch (call.method) {
    case 'bootstrap': return { result: run.bootstrap(), transfer: [] };
    case 'columns': {
      // The map's load, still waiting for the rest of the recordings: answered from their newest minutes (`Engine.preview`), said so on the
      // frame and with the history, and asked again (any other reader waited for the history above).
      const preview = run.waiting;
      if (preview) columnsEarly = true;
      // With where each book's own minutes begin: the page fills what lies before it from the long history (app/archive/).
      const frame = { ...run.columns(call.ids, call.from, call.to, call.stepMs, call.close === true), since: run.heldSince(call.ids, CONTIGUOUS_GAP_MS), ...(preview ? { preview } : {}) };
      const buffers = new Set<ArrayBuffer>();
      for (const set of frame.instruments) for (const arr of [set.bins, set.bid, set.ask, set.lt]) if (arr?.buffer instanceof ArrayBuffer) buffers.add(arr.buffer);
      return { result: frame, transfer: [...buffers] };
    }
    case 'footprint': return { result: run.footprint(call.inst, call.tfMs, call.from, call.to, call.rowStep, call.cuts ?? [], call.budget, call.venues === true, call.sums === true), transfer: [] };
    case 'prints': return { result: run.prints(call.from, call.to, call.minUsd, undefined, call.only), transfer: [] };
    case 'printsAt': return { result: run.printsAt(call.starts, call.ms, call.minUsd), transfer: [] };
    case 'liquidations': return { result: run.liquidations(call.from, call.to, call.minUsd), transfer: [] };
    case 'printSums': return { result: run.printSums(call.ids, call.from, call.to, call.minUsd, call.stepMs), transfer: [] };
    case 'flow': {
      const frame = run.flow(call.ids, call.from, call.to);
      return { result: frame, transfer: frame.instruments.flatMap(series => [series.buy.buffer as ArrayBuffer, series.sell.buffer as ArrayBuffer]) };
    }
    case 'sizes': return { result: run.sizes(call.ids, call.windows, call.cuts ?? []), transfer: [] };
    case 'profile': return { result: run.profile(call.ids, call.from, call.to, call.rowStep), transfer: [] };
    case 'oiProfile': return { result: await run.oiProfile(call.ids, call.from, call.to, call.rowStep), transfer: [] };
    case 'range': return { result: run.range(call.ids, call.from, call.to, call.band, call.rowStep), transfer: [] };
    case 'valueAreas': return { result: run.valueAreas(call.ids, call.windows, call.rowStep, call.share), transfer: [] };
    case 'absorption': return { result: await run.absorptionHistory(call.ids, call.mins, call.from, call.to, call.limit, call.since), transfer: [] };
    case 'absorptionProfile': return { result: await run.absorptionProfile(call.ids, call.thresholds, call.from, call.to, call.step), transfer: [] };
    case 'candles': return { result: await run.candles(call.inst, call.tfMs, call.from, call.to), transfer: [] };
    case 'oi': return { result: await run.oi(call.inst, call.tfMs, call.from, call.to, call.usd === true), transfer: [] };
    case 'coverage': return { result: run.coverage(call.ids, call.metric, call.from, call.to), transfer: [] };
    case 'recover': return { result: await run.recover({ ids: call.ids, windows: call.windows }), transfer: [] };
  }
}

/**
 * Read older flow minutes on demand (a phone that opened on fewer than a day, when 4h or 24h is chosen in Flow): one pass at a time,
 * coalescing concurrent requests to the largest window asked, capped at `BROWSER_RETENTION_MS` (a day).
 */
/**
 * The pauses before an hour of an on-demand flow read is asked for again: twice, quickly. Someone is watching "Loading older flow…" for it,
 * and the opening load's five pauses (up to two minutes each) kept that line up for about four minutes when the files could not be read.
 */
const FLOW_RETRY_MS: readonly number[] = [2_000, 8_000];

function requestExtendFlow(hours: number): void {
  if (!Number.isFinite(hours) || !(hours > 0)) return;
  const want = Math.min(DAY_HOURS, Math.ceil(hours));
  if (!historyBase || flowCoveredHours <= 0 || want <= flowCoveredHours) {
    if (!flowExtending) post({ type: 'flowExtended', from: Number.isFinite(flowFrom) ? flowFrom : 0, ok: Boolean(historyBase && flowCoveredHours > 0), hours: Math.max(want, flowCoveredHours) });
    return;
  }
  if (want > flowQueuedHours) flowQueuedHours = want;
  if (flowExtending) return;
  flowExtending = true;
  void runExtendFlow();
}

async function runExtendFlow(): Promise<void> {
  let ran = 0, ok = true;
  try {
    await historyLanded;
    await firstImportDone;
    while (flowQueuedHours > flowCoveredHours) {
      const target = flowQueuedHours;
      ran = Math.max(ran, target);
      const kept = recordings, late = lateHours;
      if (!kept || !late?.on) { ok = false; break; }
      const now = Date.now(), since = importSince(now, target, BROWSER_RETENTION_MS);
      // Skip hours already in memory from the opening load and sealed in IDB, plus every hour read in this visit (first import or earlier
      // extend). Hours sealed during an older visit before `flowLoadedFrom` were not loaded into memory on a phone and must still be read.
      const skip = new Set<number>(flowHoursRead);
      for (const h of kept.importedHours()) if (h >= flowLoadedFrom) skip.add(h);
      const held = heldOf(kept.columns.load(Math.max(since, flowLoadedFrom)), [...kept.heldCoverage()].filter(r => r.to > flowLoadedFrom).map(r => r.from < flowLoadedFrom ? { ...r, from: flowLoadedFrom } : r), skip);
      let oldest = Infinity;
      const done = await importHistory({
        url: historyBase, held, since, now, only: 'flow', retryMs: FLOW_RETRY_MS,
        add: () => 0,
        addRows: rows => late.addRows(kept, rows),
        landed: hour => { if (hour >= since) flowHoursRead.add(hour); oldest = Math.min(oldest, hour); late.landed(hour); },
      });
      const total = done.rest ? await done.rest : done;
      late.say();
      const passOk = !total.error && total.failed === 0;
      ok = passOk;
      if (oldest < Infinity) flowFrom = Math.min(flowFrom, Math.max(since, oldest));
      else if (passOk) flowFrom = Math.min(flowFrom, since);
      if (passOk) {
        flowCoveredHours = Math.max(flowCoveredHours, target);
        if (flowQueuedHours > flowCoveredHours) post({ type: 'flowExtended', from: Number.isFinite(flowFrom) ? flowFrom : 0, ok: true, hours: flowCoveredHours });
      } else if (flowQueuedHours <= target) break;
    }
  } catch (error) {
    console.warn('recorded history (flow):', error);
    ok = false;
  } finally {
    const pending = flowQueuedHours;
    flowQueuedHours = 0;
    flowExtending = false;
    if (ran > 0 || pending > 0) {
      post({ type: 'flowExtended', from: Number.isFinite(flowFrom) ? flowFrom : 0, ok, hours: Math.max(ran, pending) });
    }
  }
}

scope.onmessage = event => {
  const message = event.data;
  if (message.type === 'visible') { setPageShown(message.shown); return; }
  if (message.type === 'init') { init(message.selected, message.known, message.persist, message.coin, message.tier, message.database, message.lock, message.history, message.historyHours, message.memory).catch(error => post({ type: 'failed', error: error instanceof Error ? error.message : String(error) })); return; }
  if (!engine) { if (message.type === 'rpc') post({ type: 'rpc', id: message.id, error: 'the engine has not started' }); return; }
  if (message.type === 'select') engine.select(message.selected);
  else if (message.type === 'flush') { engine.flush(); void recordings?.flush(); }
  else if (message.type === 'extendFlow') requestExtendFlow(message.hours);
  else if (message.type === 'tilesReady') { tilesAlreadyReady = true; releaseM1Import?.(); }
  else {
    const { id, type: _type, ...call } = message;
    answer(call as RpcCall, engine).then(
      ({ result, transfer }) => post({ type: 'rpc', id, result }, transfer),
      error => post({ type: 'rpc', id, error: error instanceof Error ? error.message : String(error) }),
    );
  }
};
