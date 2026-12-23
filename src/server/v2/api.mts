import type { IncomingMessage, ServerResponse, Server } from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { WebSocketServer, WebSocket } from 'ws';
import { healthBody, type createLocalServer } from '../http.mts';
import { MAX_CROSSED_BP, crossedByBp, valueBook, withFar, type ValuedBook } from './levels.mts';
import { FAR_STALE_MS, FarPoller, farSource, freshFar, type FarBook } from '../../shared/far-book.ts';
import { OiSampler, oiHistoryWriter } from './oi-sampler.mts';
import { LS_METRICS, LongShortCache, type LsMetric, type LsTrace } from '../../shared/long-short.ts';
import { SqliteLsStore } from './ls-store.mts';
import { webGet, type Fetcher } from '../../shared/history.ts';
import { PriceHistoryCache, PRICE_QUERY_BARS, priceListing, priceTimeframeMs } from '../../shared/price-history.ts';
import { BTC } from '../../shared/coins.ts';
import type { OiEvent as OiPushItem } from '../../shared/connector.ts';
import { TOUCH_HINT_MS } from '../../shared/levels.ts';
import { COLUMNS_PER_REQUEST } from '../../shared/columns.ts';
import { DepthRecorder, COLUMN_MS, COLD_CACHE_BINS, HOT_MS, MERGED_CACHE_BINS, RETENTION_MS, SAMPLE_MS, STALE_MS } from './recorder.mts';
import { SqliteColumnStore } from './store.mts';
import { encodeColumns, encodeLevels, encodeLt, encodeTape } from './wire.mts';
import { validHalf } from '../../shared/lt-windows.ts';
import { TAPE_BATCH_MAX, packTape } from '../../shared/tape.ts';
import type { MarketOrder } from '../../shared/orders.ts';
import { FootprintRecorder } from './footprint.mts';
import { inverseOiId, oiInstrument, oiProfileOf, type OiSeries } from '../../shared/oi-profile.ts';
import { MAX_CUT_USD, MAX_CUTS, MAX_PROFILE_INSTRUMENTS, MAX_PROFILE_SPAN_MS, MAX_RANGE_INSTRUMENTS, MAX_SIZES_MINUTES, MAX_SIZES_WINDOWS, MAX_VALUE_AREA_SPAN_MS, MAX_VALUE_AREA_WINDOWS, parseCuts, type TradeLike } from '../../shared/footprint.ts';
import { RecordedBefore } from '../../shared/restart.ts';
import { MAX_COVERAGE_INSTRUMENTS, MAX_COVERAGE_SPAN_MS, TradeCoverage, coverageWindow, depthAnswer, recordedMinutes, tradeAnswer, type CoverageMetric } from './coverage.mts';
import { venueForFeedId } from '../../core/venue-status.mts';
import { FLOW_SEC, FlowRecorder, encodeFlowFrame, encodeFlowMinutes } from './flow.mts';
import { FlowSources } from './flow-sources.mts';
import { PRINT_FLOOR_USD, PRINTS_PER_ANSWER, PrintStream, toWire, type Print } from './prints.mts';
import { LIQUIDATION_FLOOR_USD, LIQUIDATIONS_PER_ANSWER, LiquidationStream, toWire as liquidationWire } from './liquidations.mts';
import { OrderBuilder, orderRow, type TakenFill } from '../../shared/orders.ts';
import { AbsorptionRecorder, GROUP_FLOOR_USD, GROUPS_PER_MINUTE, ABSORPTION_WINDOW_MS, MAX_ABSORPTION_INSTRUMENTS } from './absorption.mts';
import { ExtraVenues, RECOMMENDED_EXTRA_VENUES } from './venues.mts';
import { CoinList } from './coin-list.mts';
import { guardRequest, guardUpgrade } from '../request-guard.mts';
import { sendVerdict, type FrameKind } from './backpressure.mts';
import { StartGate, loadInTurns, requestUrl } from './start.mts';
import { slow } from './slow-log.mts';
import { WorkLane, type Turn } from './work-lane.mts';
import { TIMEFRAMES, aggregateCandles, aggregateOi, quoteRows, timeframeMs, withLiveOi, type CandleRow, type OiRow } from './series.mts';
import { FullDepthBooks, ownedMarket, type FullDepthSpec } from './full-depth.mts';
import type { BookConnector, Market } from '../../shared/connector.ts';
import { FLOW_STORE_MS } from '../../shared/flow.ts';
import { MCP_PATH, mcpServer } from './mcp.mts';
import { mcpInstructions, mcpTools, type McpData } from './mcp-tools.mts';
import { rtbMcpTools } from '../../rtb/server/mcp-tools.mts';
import { recorderExport } from '../../rtb/export/live.mts';
import { csvTool } from '../../rtb/export/tool.mts';
import { heatmapArchiveDir, orderflowArchiveDir } from '../../rtb/archive/location.mts';
import { HOSTED_COINS, HOSTED_HOURS } from './hosted-markets.mts';
import { MEMBER_PATH, Membership } from './member.mts';
import { HEAL_PATH, LocalHealer, type HealEvent, type HealThread } from './healer.mts';
import { BAR_SLICE_MS, LIQUIDATION_SLICE_MS, ORDER_SLICE_MS, largestPaced, readPaced } from './paced-read.mts';
import { largestPrints } from '../../shared/prints.ts';
import { largestLiquidations } from '../../shared/liquidations.ts';

type App = ReturnType<typeof createLocalServer>;
/** `oiSampling`: read the open interest of the venues the feed manager does not (oi-sampler.mts); a live server only, never a test. */
/** `fullDepthMake`: how the full-depth owner makes its connector (full-depth.mts; tests give a fake that opens no socket). */
/** `mcp`: serve the door for AI apps at `/mcp` (mcp.mts); on unless `HLM_MCP=0`. */
export interface V2Options { dataDir: string; liveMs?: number; persist?: boolean; heartbeatMs?: number; oiSampling?: boolean; priceHistoryGet?: Fetcher; fullDepthMake?: (market: Market) => BookConnector; mcp?: boolean; rtbArchives?: { orderflow?: string; heatmap?: string }; healStart?: () => HealThread; healReadyDelayMs?: number }
export interface V2Handle {
  recorder: DepthRecorder; footprint: FootprintRecorder; coverage: TradeCoverage; prints: PrintStream; liquidations: LiquidationStream; flow: FlowRecorder; absorption: AbsorptionRecorder; extra: ExtraVenues; healer: LocalHealer; close(): void; handle(req: IncomingMessage, res: ServerResponse): boolean;
  /** Where the door for AI apps is served (`/mcp`), or null when it is off. */
  mcpPath: string | null;
  /** The server's guard refused a request to `path`: said in the window when that is the door's (once a minute for each reason). */
  mcpRefused(path: string, reason: string): void;
  /** The live socket's handshake (`/api/v2/ws`; another path is left alone): registered on the server by `installV2`, handed over by the start's gate. */
  upgrade(req: IncomingMessage, socket: import('node:stream').Duplex, head: Buffer): void;
  /** Venues (the part of an instrument id before the colon) whose book is being left off the map, with the reason. */
  degradedVenues(): Map<string, string>;
  /** Where the feed manager's Bybit depth spec is read (main.mts): what the full-depth owner takes (full-depth.mts). */
  setFullDepthSource(read: () => FullDepthSpec | null): void;
  /** The state of each venue whose book the full-depth owner draws, for its chip in the order-book venue list. */
  ownedBookStates(): Map<string, { state: string; detail: string | null }>;
}

const MAX_COLUMN_SPAN_MS = MAX_PROFILE_SPAN_MS;
/** A tracker question names markets (a few dozen ids), so it may run longer than the other things a page says on the socket. */
const LT_QUESTION_BYTES = 4_096, MAX_LT_INSTRUMENTS = 64;
/** The stretch one frame of a tracker answer covers. */
const LT_SLICE_MS = 24 * 3_600_000;
/**
 * How long a tracker question works before it lets the loop go. The server has one thread, and a page loading the map asks it for tens of megabytes of
 * columns in 0.5-second steps: a question that let go after every market waited behind those steps 27 times for its first frame (47 s, measured on the
 * restarted server, 2026-10-25), and one that answers from what memory and the kept hours hold needs only a few milliseconds a market.
 */
const LT_TURN_MS = 60;
/**
 * Open interest bars one piece of a long read takes from the store: a day of one market's minutes, some 20 to 25 ms on 8787's store (2026-12-05,
 * `Research_Findings.md`).
 */
const OI_PAGE = 1_440;
/** The rest of the event loop's work (sockets, timers) goes before the next piece of a long read. */
const nextTurn = (): Promise<void> => new Promise<void>(resolve => setImmediate(resolve));
/** Why reading for an answer ended early: whoever asked has gone. */
const GONE = new Error('let go');
/** How many stored minutes a candle read takes at a time (`candlePages`). */
const CANDLE_PAGE = 5_000;
/** The stretch of prints one turn of the event loop fills the footprint's lists from (see `fillLists` below). */
const FILL_STEP_MS = 10 * 60_000;
/**
 * The footprint's sums of the minutes stored without them (`FootprintRecorder.fillSums`) are kept this long a turn with as long a rest after
 * it, so the server's own work keeps most of the thread: the first start of the build that keeps them has a week of minutes to do, once.
 */
const SUMS_FILL_TURN_MS = 25;
/** How long after starting the server's own jobs begin (`lane.run`), and how long one of their turns works before it waits for the next. */
const JOBS_AFTER_MS = 3_000, JOB_TURN_MS = 10;
/** The most flow history one request may ask for: what the recorder keeps in memory, and a few thousand seconds per instrument cost 8 bytes each. */
const MAX_FLOW_SPAN_MS = 36 * 3_600_000, MAX_FLOW_INSTRUMENTS = 40;
/** The most a minute-totals request may span: everything the store keeps (a week), at 20 bytes a minute per instrument. */
const MAX_FLOW_MINUTES_SPAN_MS = 8 * 24 * 3_600_000;
/** The most instruments one sizes question may name: it is answered whole, never in parts (the minutes two parts saw could not be told apart), and the flow recorder keeps at most 48. */
const MAX_SIZES_INSTRUMENTS = 96;
/** The live socket says something at least this often, so a client can tell a quiet server from a dead connection. */
const HEARTBEAT_MS = 5_000;
/**
 * What the server's recorder keeps for the next question, in bins (12 bytes each): the six days of every book the store holds beyond memory
 * (a day of BTC's 25 recorded markets was 5-7M bins on 2026-11-07, some 75 MB), and a week of merged windows at one step. With three days kept,
 * every question reaching back a week read the other days from the store again: the Depth pane's candles, asked after the map had read them,
 * took 8-14 s cold and 0.1 s warm (Research_Findings.md). At most some 700 MB, up to ~430 MB more than the recorder's own defaults: below
 * 15 GiB of memory (a 16 GB machine reports 15.7-15.9 GiB), or of a container's limit, the server keeps those.
 */
const ROOMY = Math.min(os.totalmem(), process.constrainedMemory() || Infinity) >= 15 * 2 ** 30;
const COLD_COLUMN_BINS = ROOMY ? 42_000_000 : COLD_CACHE_BINS, MERGED_COLUMN_BINS = ROOMY ? 16_000_000 : MERGED_CACHE_BINS;
/** Books with at least this many raw levels are re-valued no more often than the interval below. */
const DEEP_BOOK_LEVELS = 2_000, DEEP_BOOK_INTERVAL_MS = 1_000;
/** A far book reader that has done nothing for this long while its book is live is replaced (a working one ticks every FAR_EVERY_MS). */
const FAR_RESTART_MS = 3 * FAR_STALE_MS;

/**
 * What `/api/health` says: the door for AI apps' path while it is open, and the port the request came in on (the recorder's own, even for a
 * page that came through a development proxy).
 */
const healthOf = (req: IncomingMessage, door: boolean) => ({ ...healthBody(), mcp: door ? MCP_PATH : null, port: req.socket.localPort ?? null });

/** Who asked, as the slow log tells pages apart: the connection's port and the end of the browser's name (a headless test browser says so). */
const askedBy = (res: ServerResponse): { port: number | undefined; agent: string } => ({ port: res.req?.socket.remotePort, agent: (res.req?.headers['user-agent'] ?? '').slice(-48) });
/** The route an answer is for, as the slow log names it (`send <path>`). */
const routeOf = (res: ServerResponse): string => { const target = (res as ServerResponse & { req?: IncomingMessage }).req?.url ?? ''; const q = target.indexOf('?'); return q < 0 ? target : target.slice(0, q); };
function sendJson(res: ServerResponse, value: unknown, status = 200) {
  const t0 = performance.now();
  const body = JSON.stringify(value);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(body);
  if (slow.on) slow.slice(`send ${routeOf(res)}`, t0, { bytes: body.length });
}
function sendBinary(res: ServerResponse, body: Buffer) {
  const t0 = performance.now();
  res.writeHead(200, { 'content-type': 'application/octet-stream', 'cache-control': 'no-store', 'content-length': body.length });
  res.end(body);
  if (slow.on) slow.slice(`send ${routeOf(res)}`, t0, { bytes: body.length });
}
const num = (value: string | null, fallback: number) => { const n = Number(value); return value !== null && Number.isFinite(n) ? n : fallback; };
/** A finite number from a query value: `fallback` when it is absent, null when it is there and is not one. */
const bound = (value: string | null, fallback: number): number | null => {
  if (value === null || value === '') return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};
/** [from, to) from the query, widened to whole milliseconds, not before zero and increasing; null (the route answers 400) when it is none of those. */
function windowOf(url: URL, defaultTo: number, defaultSpan: number): { from: number; to: number } | null {
  const rawTo = bound(url.searchParams.get('to'), defaultTo); if (rawTo === null) return null;
  const rawFrom = bound(url.searchParams.get('from'), Math.max(0, rawTo - defaultSpan)); if (rawFrom === null) return null;
  const from = Math.floor(rawFrom), to = Math.ceil(rawTo);
  return Number.isSafeInteger(from) && Number.isSafeInteger(to) && from >= 0 && to > from ? { from, to } : null;
}
const BAD_WINDOW = 'from and to must be milliseconds, from before to and neither negative';
const BAD_CUTS = (floor: number): string => `cuts must be up to ${MAX_CUTS} sizes in USD, each from ${floor} to ${MAX_CUT_USD}`;
const BAD_SERIES = 'inst and a supported tf are required';
const BAD_LS_PERIOD = 'period must be milliseconds, more than 0';

/** The data plane's recordings: its stores, and the recorders that hold what they keep. */
interface V2Recordings {
  store: SqliteColumnStore | null; recorder: DepthRecorder; footprint: FootprintRecorder; prints: PrintStream; liquidations: LiquidationStream;
  flow: FlowRecorder; coverage: TradeCoverage; absorption: AbsorptionRecorder;
}

/**
 * Open the recordings. With `defer` the recorders leave their stored rows to their `loading` (read in turns, `installV2Async`); they then
 * take nothing until those are read.
 */
function openRecordings({ dataDir, persist = true }: V2Options, defer: boolean): V2Recordings {
  let store: SqliteColumnStore | null = null;
  if (persist) { fs.mkdirSync(dataDir, { recursive: true }); store = new SqliteColumnStore(path.join(dataDir, 'depth-v2.sqlite')); }
  const db = persist ? path.join(dataDir, 'depth-v2.sqlite') : null;
  // Each opened on its own clock in the slow log (`open <recording>`): what a constructor reads before its turns begin holds the start.
  const opened = <T,>(name: string, open: () => T): T => { const t0 = performance.now(), made = open(); slow.slice(`open ${name}`, t0); return made; };
  // A day of columns in memory; older ones are read back from the store when a question reaches them, and kept (COLD_COLUMN_BINS).
  const recorder = opened('depth', () => new DepthRecorder({ store, memoryMs: HOT_MS, coldCacheBins: COLD_COLUMN_BINS, mergedCacheBins: MERGED_COLUMN_BINS, defer }));
  const footprint = opened('footprint', () => new FootprintRecorder(db, Date.now, HOT_MS, defer));
  const prints = opened('prints', () => new PrintStream(db, Date.now, defer));
  /** Liquidations from the venues that publish them (shared/liquidations.ts). */
  const liquidations = opened('liquidations', () => new LiquidationStream(db));
  const flow = opened('flow', () => new FlowRecorder(db, Date.now, defer));
  /** When each instrument's trades were recorded (shared/coverage.ts): covered while every source of its trades is live and this loop runs. */
  const coverage = opened('coverage', () => new TradeCoverage(db, Date.now, defer));
  /** Absorption candidates (see shared/absorption.ts): every fill the builder took, once each. */
  const absorption = opened('absorption', () => new AbsorptionRecorder(db));
  return { store, recorder, footprint, prints, liquidations, flow, coverage, absorption };
}

/** What is left of each recording to read, in the order the start reads them, with the name the log gives each. */
const loadingsOf = (r: V2Recordings) => [['depth', r.recorder.loading], ['coverage', r.coverage.loading], ['flow', r.flow.loading], ['footprint', r.footprint.loading], ['prints', r.prints.loading]] as const;

/**
 * Attach the v2 data plane (depth recorder, live WebSocket, series endpoints) to a running local server: its `recordings` read (opened and
 * read here when none are given), its loop, socket and routes started. `ownUpgrade`: register the socket's handshake on the server (the
 * start's gate hands it over instead).
 */
export function attachV2(app: App, options: V2Options, recordings: V2Recordings = openRecordings(options, false), ownUpgrade = true): V2Handle {
  const { dataDir, liveMs = 250, persist = true, heartbeatMs = HEARTBEAT_MS, oiSampling = false, priceHistoryGet = webGet, fullDepthMake, mcp = process.env.HLM_MCP !== '0' } = options;
  const { store, recorder, footprint, prints, liquidations, flow, coverage, absorption } = recordings;
  const defaults = process.env.HLM_DEFAULT_VENUES;
  // The coin list for the page's coin picker, rebuilt here daily (the server itself records BTC only).
  const coins = persist ? new CoinList(path.join(dataDir, 'coins.json'), path.join(process.cwd(), 'dist', 'coins.json')) : null;
  coins?.start();
  const extra = new ExtraVenues(persist ? path.join(dataDir, 'v2-venues.json') : null, undefined, !persist || defaults === 'configured' ? false : defaults === 'all' ? true : RECOMMENDED_EXTRA_VENUES);
  /** Each instrument's last traded price and when it came: where a liquidation reported at its bankruptcy price is drawn. */
  const lastPrice = new Map<string, { price: number; at: number }>(); // `at` is the trade's own time, the clock a liquidation's time is on
  /**
   * Each instrument's newest trade that says where its touch is now (`splitTouch`): stamped within the window of its arrival (the recent
   * trades a venue sends again on a reconnect arrive now but happened before, and a stamp far ahead is a bad clock), aged by arrival on this
   * machine's clock (`at`), so an exchange clock a few seconds off does not stop the split from following the trades.
   */
  const touchHints = new Map<string, { price: number; t: number; at: number }>();
  const noteTouch = (id: string, price: number, t: number, at: number, now: number): void => {
    const held = touchHints.get(id);
    if (price > 0 && Math.abs(at - t) <= TOUCH_HINT_MS && now - at <= TOUCH_HINT_MS && (!held || t >= held.t)) touchHints.set(id, { price, t, at });
  };
  /** The venue each instrument's trades come from on the feed manager (learnt from its trade rows), so its trade feed's state says whether it is covered. */
  const feedVenue = new Map<string, string>();
  /** The instruments covered on the last pass, so one whose source went away is closed. */
  let coveredIds = new Set<string>();
  const noteTaken = (trade: TradeLike): void => { coverage.trade(String(trade.instrumentId), String(trade.tradeId), Number(trade.sourceTimestamp ?? trade.receivedAt), Date.now()); };
  /** How far the recordings reach (read now, before any trade): what a venue sends again after a restart is not counted twice. */
  const recorded = new RecordedBefore(flow, footprint);
  /** Local SQLite self-healer (Plus, independent of `Membership` and `HLM_MCP`); installed below once WS broadcast and `lane` exist. */
  let healerRef: LocalHealer | null = null;
  const unrecorded = (trades: readonly TradeLike[]): TradeLike[] => trades.filter(trade => {
    const id = String(trade.instrumentId ?? ''), t = Number(trade.sourceTimestamp ?? trade.receivedAt);
    return !recorded.holds(id, t) && !(healerRef?.ownsTradeMinute(id, t) === true);
  });
  /** Market orders rebuilt from their fills (see shared/orders.ts): the prints and the size statistics count these, not fills. */
  const orders = new OrderBuilder();
  const detect = (taken: readonly TakenFill[]): void => { for (const f of taken) absorption.add(f.instrumentId, f.t, f.price, f.usd, f.side); };
  /**
   * The server's own work after the start, on one lane: one job after another, a turn at a time, the page's questions first (`WorkLane`; the
   * jobs are started below, where `lane.run` is). Routes and socket questions say when they work (`lane.busy()`).
   */
  const lane = new WorkLane();
  // The tracker's days behind memory, newest first, six hours of one market at a time (they stay in the recorder's cache for the questions), so
  // the first tracker question a page asks is answered as fast as the next.
  const warmLt = async (turn: Turn): Promise<void> => {
    const block = 6 * 3_600_000, newest = Math.floor((Date.now() - HOT_MS) / block) * block, oldest = Date.now() - RETENTION_MS;
    let t0 = performance.now();
    for (let end = newest + block; end > oldest; end -= block) {
      for (const id of [...recorder.steps.keys()]) {
        if (closed) return;
        try { recorder.queryLt(id, end - block, end, 3_600_000, 0); } catch (error) { console.error('v2 tracker warm-up:', error); return; }
        if (performance.now() - t0 >= JOB_TURN_MS) { await turn(); t0 = performance.now(); }
      }
    }
  };
  /** Every order completed since the last dust batch, for the clients that asked for it (`tapeClients`), at most a batch's worth. */
  let tapeOut: MarketOrder[] = [], tapeSeq = 0;
  const tapeClients = new WeakSet<WebSocket>();
  const takeOrders = (all: boolean): void => {
    const done = orders.drain(all);
    if (done.length) prints.ingest(done.map(orderRow));
    if (done.length) { tapeOut.push(...done); if (tapeOut.length > 4 * TAPE_BATCH_MAX) tapeOut = tapeOut.slice(-2 * TAPE_BATCH_MAX); }
    // Every pass, none drained or not: the footprint counts first any orders it had to keep (a minute it could not read back).
    footprint.countOrders(done);
  };
  // The connector venues carry their own trades: the flow column, the footprint and the large-trade bubbles count them like the feed manager's.
  const takeTrade = (trade: import('../../shared/connector.ts').TradeEvent): void => {
    if (trade.t >= (lastPrice.get(trade.instrumentId)?.at ?? -Infinity)) lastPrice.set(trade.instrumentId, { price: trade.price, at: trade.t });
    const arrived = Date.now(); noteTouch(trade.instrumentId, trade.price, trade.t, arrived, arrived);
    if (recorded.holds(trade.instrumentId, trade.t) || healerRef?.ownsTradeMinute(trade.instrumentId, trade.t)) return;
    const row = { instrumentId: trade.instrumentId, tradeId: trade.tradeId, side: trade.side, price: trade.price, notionalUsd: trade.notionalUsd, sourceTimestamp: trade.t };
    footprint.ingest([row], noteTaken); flow.ingest([row]); detect(orders.add([{ ...row, order: trade.order }]));
  };
  const takeLiquidation = (event: import('../../shared/liquidations.ts').LiquidationEvent): void => { liquidations.ingest([event], id => lastPrice.get(id) ?? null); };
  extra.onTrade(takeTrade);
  // Exchanges the feed manager has depth for but no trade feed: their trades come from the browser engine's connectors (see flow-sources.mts).
  const flowSources = new FlowSources(takeTrade, undefined, undefined, takeLiquidation);
  // The Bybit perpetual's full-depth book, with its trades and liquidations, from the page's own connector (full-depth.mts).
  const fullDepth = new FullDepthBooks(takeTrade, takeLiquidation, fullDepthMake);
  let fullDepthSource: () => FullDepthSpec | null = () => null;
  /** Make, replace or stop the full-depth owner; the flow sources leave its venue's trades to it (stopped first, before it starts). */
  const syncFullDepth = (): void => {
    const spec = fullDepthSource();
    // Owned only once the feed manager has accepted the market: its market row says a perpetual sized in coins, not inverse.
    const row = spec ? marketOf(spec.instrumentId) : null;
    const accepted = row !== null && row.marketType === 'perpetual' && row.quantityUnit === 'base' && row.inverse !== true;
    if (accepted && ownedMarket(spec)) { flowSources.exclude('bybit', true); fullDepth.sync(spec); }
    else { fullDepth.sync(null); flowSources.exclude('bybit', false); }
  };
  /**
   * Whether each instrument's trade source is live now: the feed manager's trade feeds (`<venue>-trades`, by the venue its rows name), the
   * trade connectors run for venues it has depth for (FlowSources), and the connector venues. One with none is not recorded.
   */
  const tradeSources = (now: number): Map<string, { live: boolean; lastData: number }> => {
    const out = new Map<string, { live: boolean; lastData: number }>();
    const feeds = Object.entries(app.state.feedStatuses ?? {}).filter(([id]) => id.endsWith('-trades'));
    for (const [id, venue] of feedVenue) {
      const mine = feeds.filter(([feed]) => venueForFeedId(feed) === venue); if (!mine.length) continue;
      const success = mine.map(([, s]) => Number((s as { lastSuccess?: unknown } | null)?.lastSuccess)).filter(Number.isFinite);
      out.set(id, { live: mine.every(([, s]) => (s as { state?: unknown } | null)?.state === 'live'), lastData: success.length ? Math.min(...success) : now });
    }
    for (const [id, source] of flowSources.trades()) out.set(id, { live: source.live, lastData: source.lastData || now });
    const owned = fullDepth.ownedId, ownedTrades = fullDepth.trades(now);
    if (owned && ownedTrades) out.set(owned, ownedTrades);
    for (const v of extra.list()) if (v.enabled) out.set(v.instrumentId, { live: v.state === 'live', lastData: v.lastUpdate || now });
    return out;
  };
  const wss = new WebSocketServer({ noServer: true, perMessageDeflate: false });
  /**
   * Each venue's book as last valued, by the book object it was valued from (an update replaces the object, so an unchanged object is an
   * unchanged book) and, for a grouped book, the trade its shared top group was split at (`splitTouch`): a newer trade re-values it.
   */
  const valued = new Map<string, { source: unknown; touch: number | undefined; far: FarBook | null; book: ValuedBook | null; at: number }>();
  /**
   * The far books read from REST beyond what a feed's WebSocket sends (shared/far-book.ts: OKX's `books-full`, Aster's depth 1 000), one
   * reader for each such book the feed manager holds, started and stopped with it on the sources' 5 s round.
   */
  // Open interest of Bybit, OKX, Bitget and Deribit while their books are live (Binance's and Hyperliquid's come from the feed manager).
  // Only a market the registry calls a perpetual (a spot book of a venue that has perpetuals too has no open interest).
  const perpetual = (id: string): boolean => (app.state.markets ?? []).some(m => String((m as { instrumentId?: unknown; id?: unknown }).instrumentId ?? (m as { id?: unknown }).id) === id && (m as { marketType?: unknown }).marketType === 'perpetual');
  const oiSampler = oiSampling ? new OiSampler((message, venue) => { app.applyMessage(message, venue); }, oiHistoryWriter(app.history)) : null;
  // The sampler's per-venue outcomes (failures in a row, last error, the fast fallback mode) on the diagnostics route.
  if (oiSampler) app.setOiSamplerStatus(() => oiSampler.status());
  /**
   * Bybit's and OKX's WebSocket OI feeds, by their feed ids: while one is not live its venue is read by the sampler every five seconds
   * instead of once a minute (the WebSocket returns, the minute cadence does too).
   */
  const oiFeedIds = new Map<string, string>([['bybit', 'bybit-ticker'], ['okx', 'okx-oi']]);
  const oiFastVenues = (): string[] => {
    const statuses = app.state.feedStatuses ?? {};
    return [...oiFeedIds.entries()].filter(([venue, id]) => String((statuses as Record<string, { state?: unknown }>)[id]?.state) !== 'live').map(([venue]) => venue);
  };
  const farBooks = new Map<string, FarPoller>();
  const syncFar = (ids: readonly string[]): void => {
    const wanted = new Set<string>(), now = Date.now();
    for (const id of ids) {
      const source = farSource(id); if (!source) continue;
      wanted.add(id);
      // A reader that has stopped reading (no read begun or ended for several rounds; a read that fails still counts) is replaced,
      // whatever stopped it: the live server once went on for hours without OKX's and Aster's deep books, which a fresh server read at
      // once (2026-10-15). An exchange that is down keeps its reader, so this never loops.
      const held = farBooks.get(id);
      if (held && held.idleMs(now) > FAR_RESTART_MS) { console.warn(`${id}: the far book reader did nothing for ${Math.round(held.idleMs(now) / 1000)} s, starting a new one`); held.stop(); farBooks.delete(id); }
      if (!farBooks.has(id)) { const poller = new FarPoller(source, () => app.state.books?.[id] != null); farBooks.set(id, poller); poller.start(); }
    }
    for (const [id, poller] of farBooks) if (!wanted.has(id)) { poller.stop(); farBooks.delete(id); }
  };
  /** Instruments whose book is crossed (a feed fault), so they are valued as nothing rather than drawn as false walls. */
  const degraded = new Map<string, string>();
  let levelsDirty = true;
  let lastSample = 0, lastFlush = 0, lastBeat = 0, lastFlowPush = 0, lastSources = 0;
  // The first prune a minute after the start (then hourly), not in the first pass, which reads the last day back from the store; soon enough
  // that a server restarted often still prunes.
  let lastPrune = Date.now() - 59 * 60_000;
  // Open-interest pushes. The reducer appends each reading to `state.oi` (a copy keeping the newest 20 000 rows, each row the same object),
  // so a pass looks only at the rows after the last one it saw. Per instrument only the newest reading by its own time goes out, and only
  // when it is newer than the last one sent: a socket reading and a REST one can land in either order. The first pass marks what is there.
  let oiLastRow: unknown = undefined;
  const oiSent = new Map<string, number>();
  const oiTime = (row: { observationTimestamp?: unknown; sourceTimestamp?: unknown; receivedAt?: unknown }): number => Number(row.observationTimestamp ?? row.sourceTimestamp ?? row.receivedAt);
  const newOi = (): OiPushItem[] => {
    const rows = app.state.oi ?? [], first = oiLastRow === undefined;
    let start = rows.length;
    while (start > 0 && rows[start - 1] !== oiLastRow) start--;
    oiLastRow = rows[rows.length - 1] ?? null;
    const newest = new Map<string, OiPushItem>();
    for (let i = start; i < rows.length; i++) {
      const row = rows[i]!, id = String(row.instrumentId ?? ''), t = oiTime(row), base = Number(row.base);
      if (!id || !(t > 0) || !(base > 0) || !Number.isFinite(base) || t <= (oiSent.get(id) ?? 0) || t <= (newest.get(id)?.t ?? 0)) continue;
      const quote = Number(row.quote ?? NaN);
      newest.set(id, { instrumentId: id, t, base, ...(quote > 0 && Number.isFinite(quote) ? { quote } : {}) });
    }
    for (const item of newest.values()) oiSent.set(item.instrumentId, item.t);
    return first ? [] : [...newest.values()];
  };
  let lastTick = '', lastLayers = '';
  /** Which books were on the map when the levels were last published, so one that ages out is published as gone. */
  let lastMembers = '';
  let lastFault = 0;
  /** Say that something failed, at most every ten seconds. */
  const fault = (what: string, error: unknown): void => { const now = Date.now(); if (now - lastFault >= 10_000) { lastFault = now; console.error(what, error); } };

  const marketOf = (id: string) => app.state.markets?.find(m => (m.instrumentId ?? m.id) === id) ?? null;
  const refreshBooks = (now: number) => {
    const live = new Set<string>(), owned = fullDepth.ownedId;
    for (const [id, book] of Object.entries(app.state.books ?? {})) {
      // The full-depth owner's instrument is valued from its own connector (`liveBooks`): the feed manager's shallower copy is not drawn.
      if (id === owned) continue;
      live.add(id);
      // Every applied snapshot or delta builds a new book object (the state is never edited in place), so the object is the revision: a
      // key made of the stamp, the counts and the touch cannot see a change that leaves those alone (a venue with no stamp and a
      // settled book), and a quiet venue's fresh receipts never reached the valuation either.
      const cached = valued.get(id);
      // Only a grouped book is split at the last trade (`splitTouch`), so only its valuation depends on the trades as well as the book.
      const grouped = Number(book.nSigFigs) > 0 || Number(book.sourceGrouping) > 0, last = grouped ? touchHints.get(id) : undefined;
      const touch = last && now - last.at <= TOUCH_HINT_MS ? last.price : undefined;
      // A new far book values the book again, and so does one ageing out (it is then left off).
      const far = freshFar(farBooks.get(id)?.latest ?? null, now);
      if (cached?.source === book && cached.touch === touch && cached.far === far) continue;
      // A deep book (Coinbase holds tens of thousands of levels) changes on nearly every tick and costs a pass over every level; the
      // recorder samples every 5 s and the map and ladder move slowly, so re-value it at most once a second.
      if (cached && book.bids.length + book.asks.length + (far ? far.bids.length + far.asks.length : 0) >= DEEP_BOOK_LEVELS && now - cached.at < DEEP_BOOK_INTERVAL_MS) continue;
      const value = valueBook(id, far ? withFar(book, far) : book, marketOf(id), now, recorder.steps.get(id), touch), cross = value ? crossedByBp(value) : 0;
      if (cross > MAX_CROSSED_BP) {
        if (!degraded.has(id)) console.warn(`${id}: book crossed by ${Math.round(cross)} bp, left off the map until it is consistent again`);
        degraded.set(id, `book crossed by ${Math.round(cross)} bp, left off the map`);
      } else if (value && degraded.delete(id)) console.warn(`${id}: book is consistent again`); // a gapped book (null) says nothing about whether it still crosses
      valued.set(id, { source: book, touch, far, book: cross > MAX_CROSSED_BP ? null : value, at: now });
      levelsDirty = true;
    }
    for (const id of [...valued.keys()]) if (!live.has(id)) { valued.delete(id); degraded.delete(id); levelsDirty = true; }
  };
  /** The books on the map: the feed manager's, the full-depth owner's (one book per instrument: none while it loads) and the connector venues'. */
  const liveBooks = (now: number): ValuedBook[] => {
    const owned = fullDepth.ownedId, ownedBook = owned ? fullDepth.book(now, recorder.steps.get(owned)) : null;
    const books = [...valued.values()].map(v => v.book).filter((b): b is ValuedBook => b !== null && now - b.timestamp <= STALE_MS * 4);
    if (ownedBook && now - ownedBook.timestamp <= STALE_MS * 4) books.push(ownedBook);
    return books.concat(extra.books(now));
  };
  const membersOf = (books: readonly ValuedBook[]): string => books.map(b => b.instrumentId).sort().join('|');

  const lastCandles = () => {
    const out: Record<string, unknown> = {};
    for (const [id, rows] of Object.entries(app.state.candles ?? {})) { const row = rows[rows.length - 1]; if (row) out[id] = [row.start, row.open, row.high, row.low, row.close, row.volume ?? 0]; }
    return out;
  };
  /** Send to every open client by the kind of frame (`sendVerdict`): one that has fallen too far behind is dropped, a slow one skips a snapshot. */
  const broadcast = (message: string | Buffer, options?: { binary: boolean }, kind: FrameKind = 'event'): void => {
    for (const client of wss.clients) {
      if (client.readyState !== WebSocket.OPEN) continue;
      const verdict = sendVerdict(kind, client.bufferedAmount);
      if (verdict === 'drop') client.terminate(); else if (verdict === 'send') client.send(message, options);
    }
  };
  let lastLevels: { frame: Buffer; at: number } | null = null;
  let ticked = false;
  const tick = (): void => {
    const now = Date.now();
    ticked = true;
    // The trades first: the books valued next are split at the newest of them.
    for (const trade of app.state.trades ?? []) {
      const price = Number(trade.price), at = Number(trade.sourceTimestamp ?? trade.receivedAt), id = String(trade.instrumentId ?? '');
      if (price > 0 && id && Number.isFinite(at) && at >= (lastPrice.get(id)?.at ?? -Infinity)) lastPrice.set(id, { price, at });
      // Only with its arrival time: the list is handed over whole on every pass, and stamping a trade with now would keep it fresh for ever.
      const received = Number(trade.receivedAt);
      if (price > 0 && id && Number.isFinite(at) && Number.isFinite(received)) noteTouch(id, price, at, received, now);
    }
    // A record past its time says nothing any more: dropped, so instruments that come and go leave nothing behind.
    for (const [id, hint] of touchHints) if (now - hint.at > TOUCH_HINT_MS) touchHints.delete(id);
    refreshBooks(now);
    // Connector books (the venues' own and the full-depth owner's) change in place: every pass publishes them.
    if (extra.enabledCount > 0 || fullDepth.ownedId) levelsDirty = true;
    const books = liveBooks(now), members = membersOf(books);
    // A book can leave the map without any update: it passes the staleness cutoff. That is a change like any other (the last one leaving
    // is an empty frame), or a client would draw liquidity that is no longer there while the heartbeats go on.
    if (members !== lastMembers) { lastMembers = members; levelsDirty = true; }
    if (now - lastSample >= SAMPLE_MS) { lastSample = now; recorder.sample(books, now); }
    const trades = unrecorded(app.state.trades ?? []);
    for (const trade of trades) { const venue = (trade as { venue?: unknown }).venue; if (typeof venue === 'string' && venue) feedVenue.set(String(trade.instrumentId), venue); }
    const sources = tradeSources(now);
    for (const [id, source] of sources) coverage.pass(id, source.live, now, source.lastData);
    for (const id of coveredIds) if (!sources.has(id)) coverage.pass(id, false, now, now);
    coveredIds = new Set(sources.keys());
    footprint.ingest(trades, noteTaken);
    flow.ingest(trades);
    // The feed manager's recent trades are handed over whole every pass: the builder takes each fill once (Hyperliquid rows carry the order's hash).
    detect(orders.add(trades));
    takeOrders(false);
    absorption.step();
    if (now - lastSources >= 5_000) { lastSources = now; syncFullDepth(); flowSources.sync(new Set([...Object.keys(app.state.books ?? {}), ...extra.enabledInstrumentIds])); syncFar(Object.keys(app.state.books ?? {})); oiSampler?.sync(Object.keys(app.state.books ?? {}).filter(perpetual)); oiSampler?.setFast(oiFastVenues()); }
    // Each store on its own: one that cannot write (a full disk) keeps its rows for the next round and does not stop the others or the rest of this pass.
    if (now - lastFlush >= 30_000) {
      lastFlush = now;
      for (const [name, store] of [['footprint', footprint], ['prints', prints], ['liquidations', liquidations], ['flow', flow], ['absorption', absorption], ['coverage', coverage]] as const) {
        const t0 = performance.now();
        try { store.flush(); } catch (error) { fault('recordings could not be saved; will try again:', error); }
        slow.slice(`flush ${name}`, t0);
      }
    }
    if (now - lastPrune >= 3_600_000) { lastPrune = now; const t0 = performance.now(); recorder.prune(now); slow.slice('prune depth', t0); }
    const fresh = prints.takeFresh(), found = absorption.takeFresh(), forced = liquidations.takeFresh();
    // Taken whether or not anyone listens, so the changed seconds do not pile up while nobody is connected.
    const flowItems = now - lastFlowPush >= FLOW_SEC ? flow.take() : [];
    if (flowItems.length || now - lastFlowPush >= FLOW_SEC) lastFlowPush = now;
    const tape = tapeOut; tapeOut = [];
    // Open interest: what the reducer took since the last pass is pushed to the pages the moment it lands, so the OI pane follows the
    // exchanges instead of a clock. The first pass only marks what is there (the fixture's or a restart's rows) as seen.
    const oiItems = newOi();
    if (wss.clients.size === 0) {
      if (levelsDirty) lastLevels = null;
      return;
    }
    if (now - lastBeat >= heartbeatMs) { lastBeat = now; broadcast(JSON.stringify({ t: 'hb', now })); }
    if (oiItems.length) broadcast(JSON.stringify({ t: 'oi', items: oiItems }));
    if (fresh.length) broadcast(JSON.stringify({ t: 'prints', items: fresh.map(toWire) }));
    if (forced.length) broadcast(JSON.stringify({ t: 'liquidations', items: forced.map(liquidationWire) }));
    if (found.groups.length || found.minutes.length) broadcast(JSON.stringify({ t: 'absorption', groups: found.groups, minutes: found.minutes }));
    if (flowItems.length) broadcast(JSON.stringify({ t: 'flow', items: flowItems }));
    if (tape.length) {
      tapeSeq++;
      let encoded: Buffer | null = null;
      for (const client of wss.clients) {
        if (client.readyState !== WebSocket.OPEN || !tapeClients.has(client)) continue;
        // An event, never skipped for a backlog: a batch is about 1 KB beside the levels' 430 KB, and a skipped one is a hole in the dust.
        const verdict = sendVerdict('event', client.bufferedAmount);
        if (verdict === 'drop') { client.terminate(); continue; }
        encoded ??= encodeTape(packTape(tape, tapeSeq)); client.send(encoded, { binary: true });
      }
    }
    if (levelsDirty) {
      levelsDirty = false;
      const frame = encodeLevels(books, now);
      lastLevels = { frame, at: now };
      broadcast(frame, { binary: true }, 'snapshot');
    }
    const tick = JSON.stringify({ t: 'tick', price: app.state.markPrice, instrumentId: app.state.markInstrumentId, asOf: app.state.asOf, candles: lastCandles() });
    if (tick !== lastTick) { lastTick = tick; broadcast(tick); }
    const layers = JSON.stringify({ t: 'layers', layers: app.state.layers, meta: app.state.layerMeta });
    if (layers !== lastLayers) { lastLayers = layers; broadcast(layers); }
  };
  // One failed pass must not end the process (an exception out of a timer is fatal): say so, at most every ten seconds, and go on.
  const loop = setInterval(() => {
    const t0 = performance.now();
    try { tick(); } catch (error) { fault('v2 loop pass failed; carrying on:', error); }
    slow.slice('pass', t0);
  }, liveMs);
  loop.unref();

  /** Coalesced WS history invalidation after local SQLite self-healing commits an hour (durable `healer.rev` included on `hello`). */
  let healLastSent = 0;
  let healPending: { rev: number; from: number; to: number; ids: Set<string> } | null = null;
  let healTimer: NodeJS.Timeout | null = null;
  const HEAL_COALESCE_MS = 15_000;
  const flushHealed = (): void => {
    if (healTimer) { clearTimeout(healTimer); healTimer = null; }
    const p = healPending;
    if (!p) return;
    healPending = null;
    healLastSent = Date.now();
    if (wss.clients.size > 0) {
      broadcast(JSON.stringify({ t: 'healed', rev: p.rev, from: p.from, to: p.to, ids: [...p.ids] }));
    }
  };
  const emitHealed = (ev: HealEvent): void => {
    if (!healPending) healPending = { rev: ev.rev, from: ev.from, to: ev.to, ids: new Set(ev.ids) };
    else {
      healPending.rev = Math.max(healPending.rev, ev.rev);
      healPending.from = Math.min(healPending.from, ev.from);
      healPending.to = Math.max(healPending.to, ev.to);
      for (const id of ev.ids) healPending.ids.add(id);
    }
    const elapsed = Date.now() - healLastSent;
    if (elapsed >= HEAL_COALESCE_MS) { flushHealed(); return; }
    if (!healTimer) { healTimer = setTimeout(flushHealed, HEAL_COALESCE_MS - elapsed); healTimer.unref(); }
  };

  const onUpgrade = (req: IncomingMessage, socket: import('node:stream').Duplex, head: Buffer) => {
    if (!guardUpgrade(req, socket)) return;
    if (requestUrl(req)?.pathname !== '/api/v2/ws') return;
    wss.handleUpgrade(req, socket, head, client => {
      client.on('error', () => client.terminate());
      // What a page says on the socket: whether it draws the trade dust (an older page says nothing and is never sent it), long/short
      // questions (`lsOnSocket`) and Liquidity Tracker questions (`ltOnSocket`, which name the markets and so run longer than the rest).
      client.on('message', data => {
        if (!(data instanceof Buffer) || data.length > LT_QUESTION_BYTES) return;
        let m: Record<string, unknown> | null = null;
        try { m = JSON.parse(String(data)) as Record<string, unknown>; } catch { /* not ours */ }
        if (!m || typeof m !== 'object' || (data.length > 600 && m.t !== 'lt')) return;
        const t0 = performance.now();
        lane.busy();
        if (m.t === 'tape') { if (m.on === true) tapeClients.add(client); else tapeClients.delete(client); }
        else if (m.t === 'ls') lsOnSocket(client, m);
        else if (m.t === 'lt') ltOnSocket(client, m);
        slow.slice(`socket ${String(m.t)}`, t0);
      });
      // What this server answers on the socket beyond its frames: long/short and tracker questions. A page from before ignores it.
      client.send(JSON.stringify({ t: 'hello', ls: true, lt: true, healRev: healerRef?.rev ?? 0 }));
      // Push the current valid levels, tick, and layers directly to the newly connected client instead of waiting up to `liveMs` (250 ms)
      // for the broadcast loop (and without forcing a redundant broadcast to already-connected tabs). Guarded so a fault never crashes upgrade.
      if (ticked && client.readyState === WebSocket.OPEN) {
        try {
          const now = Date.now();
          const freshCache = lastLevels && !levelsDirty && now - lastLevels.at <= liveMs ? lastLevels.frame : null;
          const frame = freshCache ?? encodeLevels(liveBooks(now), now);
          if (!freshCache && !levelsDirty) lastLevels = { frame, at: now };
          if (sendVerdict('snapshot', client.bufferedAmount) === 'send') client.send(frame, { binary: true });
          const tickMsg = JSON.stringify({ t: 'tick', price: app.state.markPrice, instrumentId: app.state.markInstrumentId, asOf: app.state.asOf, candles: lastCandles() });
          if (client.readyState === WebSocket.OPEN && sendVerdict('event', client.bufferedAmount) === 'send') client.send(tickMsg);
          const layersMsg = JSON.stringify({ t: 'layers', layers: app.state.layers, meta: app.state.layerMeta });
          if (client.readyState === WebSocket.OPEN && sendVerdict('event', client.bufferedAmount) === 'send') client.send(layersMsg);
        } catch (error) {
          fault('ws connect push failed:', error);
          levelsDirty = true; lastTick = ''; lastLayers = '';
        }
      } else {
        levelsDirty = true; lastTick = ''; lastLayers = '';
      }
    });
  };
  if (ownUpgrade) (app.server as Server).on('upgrade', onUpgrade);

  const columns = (url: URL, res: ServerResponse) => {
    const ids = (url.searchParams.get('inst') ?? '').split(',').filter(Boolean).slice(0, COLUMNS_PER_REQUEST);
    const to = num(url.searchParams.get('to'), Date.now() + COLUMN_MS);
    const from = Math.max(num(url.searchParams.get('from'), to - 6 * 3_600_000), to - MAX_COLUMN_SPAN_MS);
    const stepMs = Math.max(COLUMN_MS, Math.round(num(url.searchParams.get('stepMs'), COLUMN_MS) / COLUMN_MS) * COLUMN_MS);
    // `close=1`: each window's book at its close, not its average (the scripts' depth; `DepthRecorder.query`).
    const close = url.searchParams.get('close') === '1';
    // Times no clock reaches are refused: past 2^53 ms a step added to a time can leave it as it was.
    if (![from, to, stepMs].every(v => Math.abs(v) <= Number.MAX_SAFE_INTEGER)) return sendJson(res, { error: BAD_WINDOW }, 400);
    // An instrument at a time, and what each will read back from the store and merge done a part at a time first (`DepthRecorder.prepare`),
    // the live loop running between: one instrument's days behind memory, read back in one pass, held the server for 0.3-0.7 s, and the map
    // asks for a dozen in one request (2026-12-05). The answer is then `query`'s, from what the parts kept.
    // The loop is let run only once a turn has taken LT_TURN_MS (as the tracker's lane does): a question answered from memory goes in one
    // turn, where letting go after each of a dozen books made it wait behind every other route's work a dozen times on a busy loop (11 s for
    // 12 books of 24 hourly windows on 8787, 2026-10-30).
    void (async () => {
      const results: { instrumentId: string; step: number; columns: ReturnType<typeof recorder.query> }[] = [];
      let turnStart = performance.now();
      for (const id of ids) {
        if (closed || res.destroyed) return;
        for (;;) {
          const t0 = performance.now(), read0 = recorder.readMs;
          const done = recorder.prepare(id, from, to, stepMs, close, LT_TURN_MS - (t0 - turnStart));
          if (slow.on) slow.slice('columns prepare', t0, { id, stepMs, readMs: Math.round(recorder.readMs - read0) });
          if (done) break;
          lane.busy();
          await nextTurn(); turnStart = performance.now();
          if (closed || res.destroyed) return;
        }
        const t0 = performance.now(), read0 = recorder.readMs;
        results.push({ instrumentId: id, step: recorder.steps.get(id) ?? 0, columns: recorder.query(id, from, to, stepMs, close) });
        if (slow.on) slow.slice('columns query', t0, { id, stepMs, readMs: Math.round(recorder.readMs - read0) });
        if (performance.now() - turnStart > LT_TURN_MS) { lane.busy(); await nextTurn(); turnStart = performance.now(); }
      }
      if (res.destroyed) return;
      const t0 = performance.now(), body = encodeColumns(results, from, to, stepMs, close);
      slow.slice('columns encode', t0, { bytes: body.length, instruments: ids.length });
      lane.busy();
      sendBinary(res, body);
    })().catch(error => { console.error('v2 /api/v2/columns failed:', error); if (!res.headersSent) sendJson(res, { error: 'internal error' }, 500); else res.end(); });
  };
  const candles = (url: URL, res: ServerResponse) => {
    const id = url.searchParams.get('inst') ?? ''; const tf = url.searchParams.get('tf') ?? '1h'; const tfMs = timeframeMs(tf);
    if (!id || !tfMs) return sendJson(res, { error: BAD_SERIES }, 400);
    const span = windowOf(url, Date.now() + tfMs, 400 * tfMs); if (!span) return sendJson(res, { error: BAD_WINDOW }, 400);
    // A page at a time, with the event loop let go between (`candlePages`): a chart's question reads tens of thousands of minutes.
    void (async () => {
      const stored: CandleRow[] = [];
      for (const page of candlePages(id, span.from, span.to)) {
        for (const row of page) stored.push(row);
        if (page.length < CANDLE_PAGE) break;
        await nextTurn();
        if (closed || res.destroyed) return;
      }
      if (!res.destroyed) sendJson(res, { instrumentId: id, tf, candles: candleBars(id, tfMs, span.from, span.to, stored) });
    })().catch(error => { console.error('v2 /api/v2/candles failed:', error); if (!res.headersSent) sendJson(res, { error: 'internal error' }, 500); else res.end(); });
  };
  /**
   * One market's stored minute candles that start in [from, to), in time order, a page of `CANDLE_PAGE` at a time and at most 12, each row
   * with only the fields adding candles up reads (`candleBars` in history.mts): every field, the payload's text included, took three times
   * as long, 650 against 200 ms for 400 hours of a market on 8787's store (2026-12-05, `Research_Findings.md`).
   */
  function* candlePages(id: string, from: number, to: number): Generator<CandleRow[]> {
    let cursor = from;
    for (let page = 0; page < 12; page++) {
      const got: CandleRow[] = app.history.candleBars(id, '1m', cursor, to, CANDLE_PAGE);
      yield got;
      if (got.length < CANDLE_PAGE) return;
      cursor = got[got.length - 1]!.start + 1;
    }
  }
  /** One market's stored minute candles that start in [from, to), in time order: every page in one go. */
  const storedCandles = (id: string, from: number, to: number): CandleRow[] => [...candlePages(id, from, to)].flat();
  /** One market's candles of `tfMs` over [from, to), from the stored minutes (`stored`: storedCandles' rows, read here unless given) and the live ones. */
  const candleBars = (id: string, tfMs: number, from: number, to: number, stored = storedCandles(id, from, to)) => {
    // The stored minutes and the live ones the server still holds overlap (a live candle is written as it goes): one row for each minute, the
    // one received last, or the volume of the overlap would be counted twice.
    const byStart = new Map<number, CandleRow & { receivedAt?: unknown }>();
    const take = (row: CandleRow & { receivedAt?: unknown }): void => {
      const held = byStart.get(row.start);
      if (!held || !(Number(held.receivedAt) > Number(row.receivedAt))) byStart.set(row.start, row);
    };
    for (const row of stored) take(row);
    for (const row of app.state.candles?.[id] ?? []) if (row.start >= from && row.start < to) take(row as unknown as CandleRow);
    return aggregateCandles(byStart.values(), tfMs);
  };
  const oi = (url: URL, res: ServerResponse) => {
    const id = url.searchParams.get('inst') ?? ''; const tf = url.searchParams.get('tf') ?? '1h'; const tfMs = timeframeMs(tf);
    if (!id || !tfMs) return sendJson(res, { error: BAD_SERIES }, 400);
    const span = windowOf(url, Date.now() + tfMs, 400 * tfMs); if (!span) return sendJson(res, { error: BAD_WINDOW }, 400);
    // `usd=1`: an inverse market's own USD (the readings that kept one) in place of its coins.
    const usd = url.searchParams.get('usd') === '1';
    storedOiPaced(id, span.from, span.to, () => !closed && !res.destroyed).then(
      stored => { if (stored) sendJson(res, { instrumentId: id, tf, ...(usd ? { usd } : {}), bars: oiBarsOf(id, tfMs, span.from, span.to, usd, stored) }); },
      error => { console.error('v2 /api/v2/oi failed:', error); if (!res.headersSent) sendJson(res, { error: 'internal error' }, 500); else res.end(); });
  };
  /**
   * One market's stored one-minute open-interest bars that overlap [from, to), in time order, at most 300,000: only the fields adding them
   * up reads (`oiBarsFor` in history.mts). `listOi` read all twenty fields of each bar, two of them text, and shaped each into its output:
   * 1.2 s for a month of one market's minutes on 8787's store, this 0.5 to 0.75 s (2026-12-05, `Research_Findings.md`).
   */
  const storedOi = (id: string, from: number, to: number): OiRow[] => app.history.oiBarsFor(id, from, to);
  /**
   * As `storedOi`, `OI_PAGE` bars at a time with the event loop let go between, for the page's questions: a month of a market's minutes held
   * the server's only thread for 0.5 to 0.75 s even lean, and a page asks for each of six markets as it opens. Each page starts at the bar
   * after the last one read: a bar is one interval long, so `oiBarsFor` from that bar's start reads exactly the bars after it, and a window
   * with nothing stored is one read however long it is (nothing bounds a page's window: in slices of six hours, from 1970 on, the slices
   * alone did not fit in memory; review, 2026-12-05). `open` says whether anyone still waits for the answer: once it says no, no further
   * page is read and the answer is null (at a shutdown the store closes between two turns, and a read of it would fail: "statement has
   * been finalized", AGENTS.md).
   */
  const storedOiPaced = async (id: string, from: number, to: number, open: () => boolean): Promise<OiRow[] | null> => {
    const bars: ReturnType<typeof app.history.oiBarsFor> = [], interval = app.history.oiBarIntervalMs;
    for (let lower = from; lower < to;) {
      const got = app.history.oiBarsFor(id, lower, to, OI_PAGE), held = bars.length;
      for (const bar of got) if (!bars.length || bar.start > bars[bars.length - 1]!.start) bars.push(bar);
      // A short page is the last; a full one that added nothing would read the same page again.
      if (got.length < OI_PAGE || bars.length === held || bars.length >= 300_000) break;
      lower = bars[bars.length - 1]!.start + interval;
      await nextTurn();
      if (!open()) return null;
    }
    return bars.length > 300_000 ? bars.slice(0, 300_000) : bars;
  };
  /**
   * One market's open interest in bars of `tfMs` over [from, to): the stored history (`stored`: storedOi's rows, read here unless given) and
   * the live samples (`usd`: an inverse market's own USD).
   */
  const oiBarsOf = (id: string, tfMs: number, from: number, to: number, usd: boolean, stored = storedOi(id, from, to)) => {
    // The live samples are held to the same window as the stored bars: one past `to` would put a bar outside what was asked for.
    const at = (s: { observationTimestamp?: unknown; sourceTimestamp?: unknown; receivedAt?: unknown }): number => Number(s.observationTimestamp ?? s.sourceTimestamp ?? s.receivedAt);
    const live = (app.state.oi ?? []).filter(s => s.instrumentId === id && at(s) >= from && at(s) < to) as OiRow[];
    return aggregateOi(usd ? withLiveOi(quoteRows(stored), quoteRows(live)) : withLiveOi(stored, live), tfMs);
  };
  /**
   * The change in open interest by price (shared/oi-profile.ts) of the perpetuals among `inst` over [from, to), at most eight days, on rows
   * of `step`: each market's one-minute bars from two minutes before, so the change into the first minute is known.
   */
  const oiProfileRoute = (url: URL, res: ServerResponse) => {
    const asked = [...new Set((url.searchParams.get('inst') ?? '').split(',').filter(Boolean))];
    if (!asked.length || asked.length > MAX_PROFILE_INSTRUMENTS) return sendJson(res, { error: `inst must name 1 to ${MAX_PROFILE_INSTRUMENTS} instruments` }, 400);
    const span = windowOf(url, Date.now() + 60_000, 3_600_000); if (!span) return sendJson(res, { error: BAD_WINDOW }, 400);
    if (span.to - span.from > MAX_COLUMN_SPAN_MS) return sendJson(res, { error: 'the window may be at most eight days' }, 400);
    const step = Number(url.searchParams.get('step'));
    if (!(step > 0) || !Number.isFinite(step)) return sendJson(res, { error: 'step must be a positive number' }, 400);
    void (async () => {
      const series: OiSeries[] = [];
      for (const id of asked.filter(oiInstrument)) {
        const coins = !inverseOiId(id);
        const from = span.from - 120_000, stored = await storedOiPaced(id, from, span.to, () => !closed && !res.destroyed);
        if (!stored) return;
        series.push({ id, coins, price: lastPrice.get(id)?.price ?? 0, bars: oiBarsOf(id, 60_000, from, span.to, !coins, stored) });
      }
      if (!res.destroyed) sendJson(res, oiProfileOf(footprint, series, span.from, span.to, step));
    })().catch(error => { console.error('v2 /api/v2/oi-profile failed:', error); if (!res.headersSent) sendJson(res, { error: 'internal error' }, 500); else res.end(); });
  };
  // Long/short ratios as the venues publish them, read when asked for and kept in memory and in a file of their own (shared/long-short.ts,
  // ls-store.mts): nothing of the history store's budget, after a restart only the hours since are read, and nothing new is asked while no
  // page shows the pane (a read already under way finishes, and so does a long window's reading back through Binance's archive).
  // A file that cannot be opened (locked, damaged) costs only the keeping: it is a cache, never a reason not to start.
  let lsStore: SqliteLsStore | null = null;
  if (persist) try { lsStore = new SqliteLsStore(path.join(dataDir, 'long-short.sqlite')); } catch (error) { fault('the long/short readings will not be kept across restarts:', error); }
  // `LS_TRACE=<file>`: each failed venue read (with how long it took) and each answer whose window could not be read, a JSON line each,
  // with the event loop's delay since the line before (worst and 99th percentile, ms), so a read that timed out while the loop was held can
  // be told from a slow or refusing venue (null with no sample since); one line when the server starts. Diagnostics, off by default. Written
  // off the loop, a batch at a time, at most `LS_TRACE_QUEUE` lines waiting (more are counted and dropped): a synchronous append on a slow
  // disk would hold the very loop it measures (review 2026-11-23).
  const LS_TRACE_QUEUE = 1_000, lsTraceFile = process.env.LS_TRACE, lsLag = lsTraceFile ? monitorEventLoopDelay({ resolution: 20 }) : null;
  lsLag?.enable();
  let lsTraceLines: string[] = [], lsTraceWriting = false, lsTraceDropped = 0;
  const lsTraceFlush = async (): Promise<void> => {
    if (lsTraceWriting || !lsTraceFile) return;
    lsTraceWriting = true;
    try {
      while (lsTraceLines.length) { const batch = lsTraceLines.join(''); lsTraceLines = []; await fs.promises.appendFile(lsTraceFile, batch).catch(() => undefined); }
    } finally { lsTraceWriting = false; }
  };
  const lsTrace = lsTraceFile ? (event: LsTrace | { ev: 'trace-start'; pid: number }): void => {
    try {
      const sampled = lsLag && lsLag.count > 0, lag = { lagMaxMs: sampled ? Math.round(lsLag.max / 1e6) : null, lagP99Ms: sampled ? Math.round(lsLag.percentile(99) / 1e6) : null };
      lsLag?.reset();
      if (lsTraceLines.length >= LS_TRACE_QUEUE) { lsTraceDropped++; return; }
      const dropped = lsTraceDropped; lsTraceDropped = 0;
      lsTraceLines.push(`${JSON.stringify({ t: new Date().toISOString(), ...event, ...lag, ...(dropped ? { droppedBefore: dropped } : {}) })}\n`);
      void lsTraceFlush();
    } catch { /* a trace that cannot be written is none */ }
  } : null;
  lsTrace?.({ ev: 'trace-start', pid: process.pid });
  const longShort = new LongShortCache(webGet, false, undefined, undefined, undefined, undefined, undefined, lsStore, lsTrace);
  const priceHistory = new PriceHistoryCache(priceHistoryGet);
  const priceHistoryRoute = (url: URL, res: ServerResponse) => {
    // The line's intervals (`PRICE_TIMEFRAMES`: weeks too, for a window of more than 2,000 days), bounded to 2,000 bars like each of them.
    const id = url.searchParams.get('inst') ?? '', tfMs = priceTimeframeMs(url.searchParams.get('tf'));
    const target = priceListing(BTC, id);
    if (!target || target.id !== id || !tfMs) return sendJson(res, { error: BAD_SERIES }, 400);
    const span = windowOf(url, Date.now() + 1, 500 * tfMs);
    if (!span || span.to - span.from > PRICE_QUERY_BARS * tfMs) return sendJson(res, { error: BAD_WINDOW }, 400);
    priceHistory.series(target, tfMs, span.from, span.to).then(answer => sendJson(res, answer), () => sendJson(res, { error: 'price history could not be read' }, 502));
  };
  const longShortRoute = (url: URL, res: ServerResponse) => {
    const id = url.searchParams.get('inst') ?? '', tf = url.searchParams.get('tf') ?? '1h', tfMs = timeframeMs(tf), metric = url.searchParams.get('metric') ?? 'accounts';
    if (!id || !tfMs) return sendJson(res, { error: BAD_SERIES }, 400);
    if (!(LS_METRICS as readonly string[]).includes(metric)) return sendJson(res, { error: `metric must be one of ${LS_METRICS.join(', ')}` }, 400);
    const span = windowOf(url, Date.now() + tfMs, 400 * tfMs); if (!span) return sendJson(res, { error: BAD_WINDOW }, 400);
    // `budget` (ms): answer within it with what is held, `pending` while the venue is read on; a page from before sends none and waits for the read.
    const rawBudget = url.searchParams.get('budget'), budget = rawBudget === null ? undefined : Number(rawBudget);
    if (budget !== undefined && !(Number.isFinite(budget) && budget >= 0)) return sendJson(res, { error: 'budget must be milliseconds, not negative' }, 400);
    // `period` (ms): the period the pane reads the venue in for its view (`lsViewPeriod`); a page from before sends none.
    const rawPeriod = url.searchParams.get('period'), period = rawPeriod === null ? undefined : Number(rawPeriod);
    if (period !== undefined && !(Number.isSafeInteger(period) && period > 0)) return sendJson(res, { error: BAD_LS_PERIOD }, 400);
    longShort.series(id, metric as LsMetric, tfMs, span.from, span.to, budget === undefined ? undefined : Math.min(budget, 30_000), period)
      .then(series => sendJson(res, series), () => sendJson(res, { error: 'long/short ratios could not be read' }, 502));
  };
  /**
   * Long/short questions on a page's live socket, as the route above asks them, answered by the question's id: a page's HTTP requests to this
   * server wait behind its history requests for one of the browser's six connections, twenty seconds and more while it loads and on a busy
   * PC after (measured 2026-10-23), and the socket is no part of those. At most `LS_SOCKET_BUSY` a socket at once.
   */
  const LS_SOCKET_BUSY = 16;
  const lsBusy = new WeakMap<WebSocket, number>();
  const lsOnSocket = (client: WebSocket, m: Record<string, unknown>): void => {
    const id = m.id;
    if (typeof id !== 'number' || !Number.isSafeInteger(id)) return;
    const reply = (body: object): void => { if (client.readyState === WebSocket.OPEN) client.send(JSON.stringify({ t: 'ls', id, ...body })); };
    const { inst, metric, from, to, budget, period } = m, tfMs = timeframeMs(m.tf);
    if (typeof inst !== 'string' || !inst || inst.length > 120 || !tfMs) return reply({ error: BAD_SERIES });
    if (typeof metric !== 'string' || !(LS_METRICS as readonly string[]).includes(metric)) return reply({ error: `metric must be one of ${LS_METRICS.join(', ')}` });
    if (typeof from !== 'number' || typeof to !== 'number' || !Number.isSafeInteger(from) || !Number.isSafeInteger(to) || from < 0 || to <= from) return reply({ error: BAD_WINDOW });
    if (budget !== undefined && !(typeof budget === 'number' && Number.isFinite(budget) && budget >= 0)) return reply({ error: 'budget must be milliseconds, not negative' });
    if (period !== undefined && !(typeof period === 'number' && Number.isSafeInteger(period) && period > 0)) return reply({ error: BAD_LS_PERIOD });
    const busy = lsBusy.get(client) ?? 0;
    if (busy >= LS_SOCKET_BUSY) return reply({ error: 'too many long/short questions at once' });
    lsBusy.set(client, busy + 1);
    // Never a whole read held on the socket's count: a question with no budget waits at most as long as one with the largest.
    longShort.series(inst, metric as LsMetric, tfMs, from, to, Math.min(budget ?? 30_000, 30_000), period as number | undefined)
      .then(series => reply({ series }), () => reply({ error: 'long/short ratios could not be read' }))
      .finally(() => lsBusy.set(client, Math.max(0, (lsBusy.get(client) ?? 1) - 1)));
  };
  /**
   * Liquidity Tracker questions on a page's live socket: the tracker of the named markets over a window at one step, for one half-life, as the
   * columns would hold it (`recorder.queryLt`) but without their books, a few hundred kilobytes where the columns of the same view are tens of
   * megabytes. Answered in frames a day each, the newest first (what memory holds comes at once, the days read back from the store follow, one
   * market at a time with the loop let go between), the last marked `done`; `{t:'lt', id, cancel:true}` ends one. At most `LT_SOCKET_BUSY` a socket.
   */
  const LT_SOCKET_BUSY = 4;
  const ltRunning = new WeakMap<WebSocket, Map<number, { cancelled: boolean }>>();
  const ltOnSocket = (client: WebSocket, m: Record<string, unknown>): void => {
    const id = m.id;
    if (typeof id !== 'number' || !Number.isSafeInteger(id)) return;
    const running = ltRunning.get(client) ?? new Map<number, { cancelled: boolean }>();
    ltRunning.set(client, running);
    // A question given up frees its slot at once (its loop still stops at its next market): the page counts only the questions it has not given up.
    if (m.cancel === true) { const one = running.get(id); if (one) { one.cancelled = true; running.delete(id); } return; }
    const fail = (error: string): void => { if (client.readyState === WebSocket.OPEN) client.send(JSON.stringify({ t: 'lt', id, error })); };
    const { inst, from, to, half } = m;
    if (!Array.isArray(inst) || !inst.length || inst.length > MAX_LT_INSTRUMENTS || !inst.every(i => typeof i === 'string' && i.length > 0 && i.length <= 120)) return fail(BAD_SERIES);
    if (typeof from !== 'number' || typeof to !== 'number' || !Number.isSafeInteger(from) || !Number.isSafeInteger(to) || from < 0 || to <= from) return fail(BAD_WINDOW);
    if (!validHalf(half)) return fail('half must name one of the half-lives the tracker is kept for');
    const stepMs = typeof m.stepMs === 'number' && Number.isSafeInteger(m.stepMs) ? Math.max(COLUMN_MS, Math.round(m.stepMs / COLUMN_MS) * COLUMN_MS) : NaN;
    if (!(stepMs > 0) || stepMs > MAX_COLUMN_SPAN_MS) return fail(BAD_WINDOW);
    if (running.has(id)) return fail('question id in use');
    if (running.size >= LT_SOCKET_BUSY) return fail('too many tracker questions at once');
    const ids = [...new Set(inst as string[])], one = { cancelled: false };
    running.set(id, one);
    // Windows from the step's own grid, so each is whole whichever part of the question it falls in; no more than the days that are kept.
    const lo = Math.floor(Math.max(from, to - MAX_COLUMN_SPAN_MS) / stepMs) * stepMs, slice = Math.ceil(LT_SLICE_MS / stepMs) * stepMs;
    void (async () => {
      let turnStart = performance.now();
      for (let hi = to; hi > lo;) {
        const start = Math.max(lo, (Math.ceil(hi / slice) - 1) * slice);
        const results: { instrumentId: string; windows: ReturnType<typeof recorder.queryLt> }[] = [];
        for (const instrumentId of ids) {
          if (closed || one.cancelled || client.readyState !== WebSocket.OPEN) return;
          const t0 = performance.now();
          results.push({ instrumentId, windows: recorder.queryLt(instrumentId, start, hi, stepMs, half) });
          slow.slice('socket lt market', t0, { id: instrumentId });
          // The loop is let go once a turn has had its share, not after every market.
          if (performance.now() - turnStart > LT_TURN_MS) { lane.busy(); await new Promise<void>(resolve => setImmediate(resolve)); turnStart = performance.now(); }
        }
        if (closed || one.cancelled || client.readyState !== WebSocket.OPEN) return;
        // A client that is far behind is let go as the rest of the socket does (it reconnects and asks again), not sent more.
        if (sendVerdict('event', client.bufferedAmount) === 'drop') { client.terminate(); return; }
        client.send(encodeLt(id, start, hi, stepMs, half, start <= lo, results), { binary: true });
        hi = start;
      }
    })().catch(error => { console.error('v2 tracker question failed:', error); fail('internal error'); }).finally(() => { if (running.get(id) === one) running.delete(id); });
  };
  const footprintRoute = (url: URL, res: ServerResponse) => {
    // One instrument, or several (comma separated) added together: the aggregated footprint.
    const id = url.searchParams.get('inst') ?? '', ids = [...new Set(id.split(',').filter(Boolean))]; const tf = url.searchParams.get('tf') ?? '1h'; const tfMs = timeframeMs(tf);
    if (!ids.length || !tfMs) return sendJson(res, { error: BAD_SERIES }, 400);
    if (ids.length > MAX_PROFILE_INSTRUMENTS) return sendJson(res, { error: `inst must name 1 to ${MAX_PROFILE_INSTRUMENTS} instruments` }, 400);
    const span = windowOf(url, Date.now() + tfMs, 200 * tfMs); if (!span) return sendJson(res, { error: BAD_WINDOW }, 400);
    const rows = num(url.searchParams.get('rows'), 0);
    if (!(rows >= 0)) return sendJson(res, { error: 'rows must not be negative' }, 400);
    const cuts = parseCuts(url.searchParams.get('cuts'), footprint.floorUsd);
    if (!cuts) return sendJson(res, { error: BAD_CUTS(footprint.floorUsd) }, 400);
    // A budget (instrument-minutes) asks for the newest part of the window only, as far back as it allows: the answer's `from` says where it starts.
    const rawBudget = url.searchParams.get('budget'), budget = rawBudget === null ? Infinity : Number(rawBudget);
    if (!(budget > 0)) return sendJson(res, { error: 'budget must be a positive number' }, 400);
    // `venues=1`: each row's markets too (the footprint's bars split by venue); only a page that draws them asks.
    // Bars of whole hours: the hours the answer reads are added together first, a few at a time (`prepare`), and the answer then merges one
    // entry an hour on the request path rather than every minute (a daily bar of fourteen markets read back from the store took seconds).
    // It may go to four budgets: it lets the event loop go every few milliseconds, and fewer answers is fewer round trips for the page.
    // `sums=1`: bars without rows (the Flow history reads only their statistics, minutes and size-line sums, all held in memory): nothing
    // is prepared or read back from the store, so a week of thirteen markets is one answer (it took some twenty from a cold store, 2026-11-22).
    const sums = url.searchParams.get('sums') === '1';
    (sums ? Promise.resolve() : footprint.prepare(ids, span.from, span.to, tfMs, 4 * budget))
      .then(() => {
        const t0 = performance.now(), answer = footprint.queryMany(ids, span.from, span.to, tfMs, rows, cuts, budget, url.searchParams.get('venues') === '1', sums);
        slow.slice('footprint query', t0, { instruments: ids.length, tf, bars: answer.bars.length, sums });
        lane.busy();
        sendJson(res, { instrumentId: id, tf, ...answer });
      })
      .catch(error => { console.error('v2 /api/v2/footprint failed:', error); if (!res.headersSent) sendJson(res, { error: 'internal error' }, 500); else res.end(); });
  };
  const liquidationsRoute = (url: URL, res: ServerResponse) => {
    // As the prints: a window longer than what is kept is cut to its last eight days, never refused.
    const to = num(url.searchParams.get('to'), Date.now() + 60_000), from = Math.max(num(url.searchParams.get('from'), to - 3_600_000), to - MAX_COLUMN_SPAN_MS);
    const min = Math.max(LIQUIDATION_FLOOR_USD, num(url.searchParams.get('min'), LIQUIDATION_FLOOR_USD));
    const rawLimit = url.searchParams.get('limit'), limit = rawLimit === null ? LIQUIDATIONS_PER_ANSWER : Number(rawLimit);
    if (!Number.isInteger(limit) || limit < 1 || limit > LIQUIDATIONS_PER_ANSWER) return sendJson(res, { error: `limit must be a whole number from 1 to ${LIQUIDATIONS_PER_ANSWER}` }, 400);
    sendJson(res, { floor: LIQUIDATION_FLOOR_USD, liquidations: liquidations.query(from, to, min, limit).map(liquidationWire) });
  };
  const printsRoute = (url: URL, res: ServerResponse) => {
    const to = num(url.searchParams.get('to'), Date.now() + 60_000), from = Math.max(num(url.searchParams.get('from'), to - 3_600_000), to - MAX_COLUMN_SPAN_MS);
    const min = Math.max(PRINT_FLOOR_USD, num(url.searchParams.get('min'), PRINT_FLOOR_USD));
    // A limit is a whole number of prints: SQLite reads a negative one as "no limit", and a fraction is nobody's intent.
    const rawLimit = url.searchParams.get('limit'), limit = rawLimit === null ? PRINTS_PER_ANSWER : Number(rawLimit);
    if (!Number.isInteger(limit) || limit < 1 || limit > PRINTS_PER_ANSWER) return sendJson(res, { error: 'limit must be a whole number from 1 to 5000' }, 400);
    // Some markets' alone (`inst`), and of those the ones under a size (`max`): what a row of the flow column lights on the map. Its largest are then
    // its own, where of everyone's 5,000 largest over a day a row of middling sizes had none. The answer says so, as a page asks servers from before it too.
    const inst = url.searchParams.get('inst'), rawMax = url.searchParams.get('max'), ids = (inst ?? '').split(',').filter(Boolean), max = rawMax === null ? Infinity : num(rawMax, NaN);
    if (inst === null ? rawMax !== null : !ids.length || ids.length > MAX_SIZES_INSTRUMENTS) return sendJson(res, { error: `inst must name 1 to ${MAX_SIZES_INSTRUMENTS} instruments` }, 400);
    if (!(max > min)) return sendJson(res, { error: 'max must be more than min' }, 400);
    const only = inst === null ? undefined : { max, ids };
    // An hour of the store at a time, other work let run between (`PrintStream.queryPaced`); the slow log says who asked and how long it took.
    const asked = performance.now();
    // A page that has let the question go (the pointer is on another row by now) is read for no further.
    const pause = (): Promise<void> => new Promise((resolve, reject) => { setImmediate(() => { if (res.destroyed) reject(GONE); else resolve(); }); });
    prints.queryPaced(from, to, min, limit, pause, only).then(
      answer => {
        if (res.destroyed) return;
        const answered = performance.now();
        sendJson(res, { floor: PRINT_FLOOR_USD, ...(only ? { only: true } : {}), prints: answer.map(toWire) });
        if (slow.on) slow.note('prints answer', { spanMs: to - from, min, limit, ...(only ? { max: rawMax, ids: ids.length } : {}), prints: answer.length, ms: Math.round(answered - asked), sendMs: Math.round(performance.now() - answered), ...askedBy(res) });
      },
      error => { if (error === GONE) return; console.error('v2 /api/v2/prints failed:', error); if (!res.headersSent) sendJson(res, { error: 'internal error' }, 500); });
  };
  /**
   * Whale VWAP sums: per step, the USD and coins bought and sold by the large market orders of some instruments from a size band up (kept in
   * memory beside the prints, see shared/print-sums.ts), and since when the recording counts them.
   */
  const printSumsRoute = (url: URL, res: ServerResponse) => {
    const ids = (url.searchParams.get('inst') ?? '').split(',').filter(Boolean);
    if (!ids.length || ids.length > MAX_SIZES_INSTRUMENTS) return sendJson(res, { error: `inst must name 1 to ${MAX_SIZES_INSTRUMENTS} instruments` }, 400);
    const to = num(url.searchParams.get('to'), Date.now() + 60_000), from = Math.max(num(url.searchParams.get('from'), to - 86_400_000), to - MAX_COLUMN_SPAN_MS);
    const step = num(url.searchParams.get('step'), 60_000);
    if (!(step >= 60_000) || (to - from) / step > 20_000) return sendJson(res, { error: 'step must be at least a minute, and at most 20,000 steps' }, 400);
    const answer = prints.printSums(ids, from, to, num(url.searchParams.get('min'), NaN), step);
    if (!answer) return sendJson(res, { error: `min must be one of ${prints.sums.bands.join(', ')}` }, 400);
    sendJson(res, answer);
  };
  /** The trades of some instruments added together by size over the last N minutes, for each of up to six N (the page's strip); minutes are counted on this server's clock. */
  const sizesRoute = (url: URL, res: ServerResponse) => {
    const ids = (url.searchParams.get('inst') ?? '').split(',').filter(Boolean);
    const windows = (url.searchParams.get('minutes') ?? '').split(',').filter(Boolean).map(Number);
    if (!ids.length || ids.length > MAX_SIZES_INSTRUMENTS) return sendJson(res, { error: `inst must name 1 to ${MAX_SIZES_INSTRUMENTS} instruments` }, 400);
    if (!windows.length || windows.length > MAX_SIZES_WINDOWS || windows.some(m => !Number.isInteger(m) || m < 1 || m > MAX_SIZES_MINUTES)) return sendJson(res, { error: `minutes must be 1 to ${MAX_SIZES_WINDOWS} whole numbers from 1 to ${MAX_SIZES_MINUTES}` }, 400);
    const cuts = parseCuts(url.searchParams.get('cuts'), footprint.floorUsd);
    if (!cuts) return sendJson(res, { error: BAD_CUTS(footprint.floorUsd) }, 400);
    sendJson(res, footprint.sizes(ids, windows, cuts));
  };
  /**
   * Absorption candidates for some instruments over a window: per instrument the largest first, at least its `min` credit, at most `limit`;
   * each instrument's highest floor over the window; the settled minutes since `since` for the automatic threshold; and which were cut at the limit.
   */
  const absorptionRoute = (url: URL, res: ServerResponse) => {
    const ids = (url.searchParams.get('inst') ?? '').split(',').filter(Boolean);
    if (!ids.length || ids.length > MAX_ABSORPTION_INSTRUMENTS) return sendJson(res, { error: `inst must name 1 to ${MAX_ABSORPTION_INSTRUMENTS} instruments` }, 400);
    const span = windowOf(url, Date.now() + 60_000, 3_600_000); if (!span) return sendJson(res, { error: BAD_WINDOW }, 400);
    if (span.to - span.from > MAX_COLUMN_SPAN_MS) return sendJson(res, { error: 'the window may be at most eight days' }, 400);
    // One smallest credit per instrument (its threshold), or one for all of them.
    const mins = (url.searchParams.get('min') ?? '').split(',').filter(Boolean).map(Number);
    if (mins.length > 1 && mins.length !== ids.length) return sendJson(res, { error: 'min must be one amount, or one per instrument' }, 400);
    if (mins.some(m => !Number.isFinite(m) || m < 0)) return sendJson(res, { error: 'min must be USD amounts' }, 400);
    const perId = ids.map((_, i) => Math.max(GROUP_FLOOR_USD, mins.length > 1 ? mins[i]! : mins[0] ?? GROUP_FLOOR_USD));
    const limit = bound(url.searchParams.get('limit'), 5_000), since = bound(url.searchParams.get('since'), Date.now() - 30 * 60_000);
    if (limit === null || !Number.isInteger(limit) || limit < 1 || limit > 20_000) return sendJson(res, { error: 'limit must be a whole number from 1 to 20000' }, 400);
    if (since === null || since < Date.now() - 25 * 3_600_000) return sendJson(res, { error: 'since may reach back at most 25 hours' }, 400);
    // The slow log's `http` slice ends at the question's first turn: a note says who asked, for what, and how long the answer took.
    const asked = performance.now();
    absorption.query(ids, perId, span.from, span.to, limit, since).then(
      answer => {
        const answered = performance.now();
        sendJson(res, { windowMs: ABSORPTION_WINDOW_MS, floorUsd: GROUP_FLOOR_USD, perMinute: GROUPS_PER_MINUTE, ...answer });
        if (slow.on) {
          const unset = perId.filter(m => m >= Number.MAX_SAFE_INTEGER).length;
          slow.note('absorption answer', { instruments: ids.length, unset, spanMs: span.to - span.from, sinceMinutes: Math.round((Date.now() - since) / 60_000), groups: answer.groups.length, ms: Math.round(answered - asked), sendMs: Math.round(performance.now() - answered), ...askedBy(res) });
        }
      },
      error => { console.error('v2 /api/v2/absorption failed:', error); if (!res.headersSent) sendJson(res, { error: 'internal error' }, 500); });
  };
  /**
   * The absorption column for some instruments over a window (shared/absorption.ts `AbsorptionProfile`): the marked USD of every group that
   * began in it, at each instrument's threshold (`min`, one per instrument or one for all), by price on rows of `step`, none left out, and the
   * instruments whose rows may be short. No minute after the window is read; whole stored hours are answered from their packed groups (read
   * once, see shared/absorption-hours.ts) and the part hours read as they are, with the event loop let go between.
   */
  const absorptionProfileRoute = (url: URL, res: ServerResponse) => {
    const ids = (url.searchParams.get('inst') ?? '').split(',').filter(Boolean);
    if (!ids.length || ids.length > MAX_ABSORPTION_INSTRUMENTS) return sendJson(res, { error: `inst must name 1 to ${MAX_ABSORPTION_INSTRUMENTS} instruments` }, 400);
    const span = windowOf(url, Date.now() + 60_000, 3_600_000); if (!span) return sendJson(res, { error: BAD_WINDOW }, 400);
    if (span.to - span.from > MAX_COLUMN_SPAN_MS) return sendJson(res, { error: 'the window may be at most eight days' }, 400);
    const mins = (url.searchParams.get('min') ?? '').split(',').filter(Boolean).map(Number);
    if (!mins.length || (mins.length > 1 && mins.length !== ids.length)) return sendJson(res, { error: 'min must be one amount, or one per instrument' }, 400);
    if (mins.some(m => !Number.isFinite(m) || m < 0)) return sendJson(res, { error: 'min must be USD amounts' }, 400);
    const step = Number(url.searchParams.get('step'));
    if (!(step > 0) || !Number.isFinite(step)) return sendJson(res, { error: 'step must be a positive number' }, 400);
    absorption.profile(ids, ids.map((_, i) => mins.length > 1 ? mins[i]! : mins[0]!), span.from, span.to, step).then(
      answer => sendJson(res, answer),
      error => { console.error('v2 /api/v2/absorption-profile failed:', error); if (!res.headersSent) sendJson(res, { error: 'internal error' }, 500); });
  };
  /** Traded volume by price for some instruments over a window (the page's traded-volume column). */
  const profileRoute = (url: URL, res: ServerResponse) => {
    const ids = (url.searchParams.get('inst') ?? '').split(',').filter(Boolean);
    if (!ids.length || ids.length > MAX_PROFILE_INSTRUMENTS) return sendJson(res, { error: `inst must name 1 to ${MAX_PROFILE_INSTRUMENTS} instruments` }, 400);
    const span = windowOf(url, Date.now() + 60_000, 3_600_000); if (!span) return sendJson(res, { error: BAD_WINDOW }, 400);
    if (span.to - span.from > MAX_COLUMN_SPAN_MS) return sendJson(res, { error: 'the window may be at most eight days' }, 400);
    const step = Number(url.searchParams.get('step'));
    if (!(step > 0) || !Number.isFinite(step)) return sendJson(res, { error: 'step must be a positive number' }, 400);
    // The ended hours are built first, a few at a time with the event loop let go between (`prepare`, as for the value areas), then read
    // added together a few hours of a market at a time: a week of every market read minute by minute held the thread for 15 s.
    footprint.prepare(ids, span.from, span.to, 3_600_000).then(() => footprint.profileYielding(ids, span.from, span.to, step)).then(
      answer => sendJson(res, answer),
      error => { console.error('v2 /api/v2/profile failed:', error); if (!res.headersSent) sendJson(res, { error: 'internal error' }, 500); else res.end(); });
  };
  /** When instruments were recorded, per minute (shared/coverage.ts): `metric` trades (the coverage record and the footprint's minutes) or depth (the columns' samples). */
  const coverageRoute = (url: URL, res: ServerResponse) => {
    const ids = [...new Set((url.searchParams.get('inst') ?? '').split(',').filter(Boolean))];
    if (!ids.length || ids.length > MAX_COVERAGE_INSTRUMENTS) return sendJson(res, { error: `inst must name 1 to ${MAX_COVERAGE_INSTRUMENTS} instruments` }, 400);
    const metric = url.searchParams.get('metric');
    if (metric !== 'trades' && metric !== 'depth') return sendJson(res, { error: 'metric must be trades or depth' }, 400);
    const span = windowOf(url, Date.now() + 60_000, 3_600_000); if (!span) return sendJson(res, { error: BAD_WINDOW }, 400);
    if (span.to - span.from > MAX_COVERAGE_SPAN_MS) return sendJson(res, { error: `the window may be at most ${MAX_COVERAGE_SPAN_MS / 3_600_000} hours` }, 400);
    const w = coverageWindow(span.from, span.to), m: CoverageMetric = metric;
    sendJson(res, { metric: m, from: w.from, to: w.to, asOf: Date.now(), instruments: ids.map(id => m === 'trades'
      ? tradeAnswer(id, coverage, w.from, w.to, t => footprint.holds(id, t))
      : depthAnswer(id, recorder.samples(id, w.from, w.to), w.from, w.to)) });
  };
  /** What happened in a selection of the map (a band of prices, `p0` and `p1`) or of a pane (every price): see `RangeAnswer`. */
  const rangeRoute = (url: URL, res: ServerResponse) => {
    const ids = (url.searchParams.get('inst') ?? '').split(',').filter(Boolean);
    if (!ids.length || ids.length > MAX_RANGE_INSTRUMENTS) return sendJson(res, { error: `inst must name 1 to ${MAX_RANGE_INSTRUMENTS} instruments` }, 400);
    const span = windowOf(url, Date.now() + 60_000, 3_600_000); if (!span) return sendJson(res, { error: BAD_WINDOW }, 400);
    if (span.to - span.from > MAX_COLUMN_SPAN_MS) return sendJson(res, { error: 'the window may be at most eight days' }, 400);
    const step = Number(url.searchParams.get('step'));
    if (!(step > 0) || !Number.isFinite(step)) return sendJson(res, { error: 'step must be a positive number' }, 400);
    const rawP0 = url.searchParams.get('p0'), rawP1 = url.searchParams.get('p1');
    if ((rawP0 === null) !== (rawP1 === null)) return sendJson(res, { error: 'p0 and p1 come together' }, 400);
    const p0 = Number(rawP0), p1 = Number(rawP1);
    if (rawP0 !== null && !(Number.isFinite(p0) && Number.isFinite(p1) && p1 > p0 && p0 >= 0)) return sendJson(res, { error: 'p0 and p1 must be prices with p0 below p1' }, 400);
    const band = rawP0 === null ? null : { p0, p1 };
    // The ended hours are added together first, a few at a time with the event loop let go between, then read in one pass.
    footprint.prepareRange(ids, span.from, span.to, band, () => { lane.busy(); return res.destroyed; }).then(() => {
      if (res.destroyed) return;
      lane.busy();
      const t0 = performance.now();
      try { sendJson(res, footprint.range(ids, span.from, span.to, band, step)); } finally { slow.slice('range', t0); }
    }).catch((error: unknown) => { console.error('v2 range failed:', error); if (!res.headersSent) sendJson(res, { error: 'internal error' }, 500); else res.end(); });
  };
  /** The point of control and the value area of several windows (days, weeks, sessions): `w` is `from-to` pairs, `share` the value area's part (0..1). */
  const valueAreasRoute = (url: URL, res: ServerResponse) => {
    const ids = [...new Set((url.searchParams.get('inst') ?? '').split(',').filter(Boolean))];
    if (!ids.length || ids.length > MAX_RANGE_INSTRUMENTS) return sendJson(res, { error: `inst must name 1 to ${MAX_RANGE_INSTRUMENTS} instruments` }, 400);
    const windows = (url.searchParams.get('w') ?? '').split(',').filter(Boolean).map(pair => { const [a, b] = pair.split('-').map(Number); return { from: a!, to: b! }; });
    if (!windows.length || windows.length > MAX_VALUE_AREA_WINDOWS || windows.some(w => !Number.isSafeInteger(w.from) || !Number.isSafeInteger(w.to) || w.from < 0 || w.to <= w.from)) return sendJson(res, { error: `w must be 1 to ${MAX_VALUE_AREA_WINDOWS} windows written from-to in ms` }, 400);
    if (windows.reduce((sum, w) => sum + (w.to - w.from), 0) > MAX_VALUE_AREA_SPAN_MS) return sendJson(res, { error: 'the windows may add up to at most eight days' }, 400);
    const step = Number(url.searchParams.get('step')), share = Number(url.searchParams.get('share'));
    if (!(step > 0) || !Number.isFinite(step)) return sendJson(res, { error: 'step must be a positive number' }, 400);
    if (!(share > 0 && share <= 1)) return sendJson(res, { error: 'share must be above 0 and at most 1' }, 400);
    // The ended hours the windows hold are added together first, a few at a time with the event loop let go between (`prepare`): a week of
    // fourteen markets merged minute by minute on the request path would hold every other request. Each window's share of the recording
    // comes from the coverage record, so a quiet minute is not taken for one nobody recorded.
    const recorded = (id: string, from: number, to: number): number => recordedMinutes(coverage, id, from, to, t => footprint.holds(id, t));
    windows.reduce((ready, w) => ready.then(() => footprint.prepare(ids, w.from, w.to, 3_600_000)), Promise.resolve())
      .then(() => {
        const t0 = performance.now(), answer = footprint.valueAreas(ids, windows, step, share, recorded);
        slow.slice('value areas', t0, { instruments: ids.length, windows: windows.length });
        lane.busy();
        sendJson(res, answer);
      })
      .catch(error => { console.error('v2 /api/v2/value-areas failed:', error); if (!res.headersSent) sendJson(res, { error: 'internal error' }, 500); else res.end(); });
  };
  const flowRoute = (url: URL, res: ServerResponse) => {
    const ids = (url.searchParams.get('inst') ?? '').split(',').filter(Boolean).slice(0, MAX_FLOW_INSTRUMENTS);
    const to = num(url.searchParams.get('to'), Date.now() + 60_000), from = Math.max(num(url.searchParams.get('from'), to - 3_600_000), to - MAX_FLOW_SPAN_MS);
    sendBinary(res, Buffer.from(encodeFlowFrame(flow.frame(ids, from, to))));
  };
  const flowMinutesRoute = (url: URL, res: ServerResponse) => {
    const ids = (url.searchParams.get('inst') ?? '').split(',').filter(Boolean).slice(0, MAX_FLOW_INSTRUMENTS);
    const to = num(url.searchParams.get('to'), Date.now() + 60_000), from = Math.max(num(url.searchParams.get('from'), to - 24 * 3_600_000), to - MAX_FLOW_MINUTES_SPAN_MS);
    sendBinary(res, Buffer.from(encodeFlowMinutes(flow.minutes(ids, from, to))));
  };
  const venuesRoute = (res: ServerResponse) => sendJson(res, { venues: extra.list() });
  const venuesSet = (req: IncomingMessage, res: ServerResponse) => {
    const chunks: Buffer[] = []; let size = 0;
    req.on('data', (chunk: Buffer) => { size += chunk.length; if (size > 4096) { req.destroy(); return; } chunks.push(chunk); });
    req.on('end', () => {
      try {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as { enabled?: unknown };
        if (!Array.isArray(body.enabled) || body.enabled.some(id => typeof id !== 'string')) return sendJson(res, { error: 'enabled must be an array of venue ids' }, 400);
        extra.setEnabled(body.enabled as string[]); levelsDirty = true; sendJson(res, { venues: extra.list() });
      } catch { sendJson(res, { error: 'invalid JSON body' }, 400); }
    });
  };
  const bootstrap = (res: ServerResponse) => {
    const s = app.state;
    const statuses: Record<string, unknown> = {};
    for (const [venue, status] of Object.entries(s.statuses ?? {})) statuses[venue] = { state: (status as { state?: string }).state, lastError: (status as { lastError?: unknown }).lastError ?? null };
    sendJson(res, { asOf: s.asOf, now: Date.now(), dataMode: s.dataMode, markPrice: s.markPrice, markInstrumentId: s.markInstrumentId,
      markets: [...(s.markets ?? []), ...extra.markets()], layers: s.layers, layerMeta: s.layerMeta, statuses, steps: Object.fromEntries(recorder.steps), recorded: recorder.coverage(), columnMs: COLUMN_MS, timeframes: Object.keys(TIMEFRAMES) });
  };

  let closed = false;
  /**
   * The footprint's lists of large orders for the minutes recorded before they were kept (see `FootprintRecorder.fillLists`), filled from the
   * prints ten minutes a turn, newest first: a week of them in one read held the loop for 12 s. In memory only (those minutes age out within the
   * week). Until a minute has its list, a size line through it falls back to the boxes.
   */
  const fillLists = async (turn: Turn): Promise<void> => {
    const span = footprint.unknownLists();
    if (!span) return;
    const started = performance.now(); let to = span.to, filled = 0, mismatched = 0;
    while (to > span.from) {
      if (closed) return;
      const from = Math.max(span.from, to - FILL_STEP_MS), list: Print[] = [];
      prints.eachIn(from, to, p => list.push(p));
      const done = footprint.fillLists(from, to, list); filled += done.filled; mismatched += done.mismatched; to = from;
      if (to > span.from) await turn();
    }
    console.log(`footprint: lists of large orders filled for ${filled} minutes in ${((performance.now() - started) / 1000).toFixed(1)} s${mismatched ? ` (${mismatched} left to the boxes: their orders did not add up)` : ''}`);
  };
  // The footprint's sums of the minutes stored without them, SUMS_FILL_TURN_MS a turn with as long a rest after it: the next start reads those
  // minutes from their sums instead of their rows.
  const fillSums = async (turn: Turn): Promise<void> => {
    const began = performance.now();
    for (;;) {
      if (closed) return;
      let more: boolean;
      try { more = footprint.fillSums(SUMS_FILL_TURN_MS); } catch (error) { console.error('footprint: the sums of stored minutes could not be kept:', error); return; }
      if (!more) break;
      await turn(SUMS_FILL_TURN_MS);
    }
    if (footprint.sumsFilled) console.log(`footprint: sums kept for ${footprint.sumsFilled} stored minutes in ${((performance.now() - began) / 1000).toFixed(1)} s`);
  };
  // The jobs, from JOBS_AFTER_MS after the start, in this order: the lists (a size line through a minute without its list is drawn from the
  // boxes), the absorption hours (the column's first question packs what it needs itself meanwhile), the tracker's days, the sums (once a build).
  let resolveHealReady!: () => void;
  const healReady = new Promise<void>(resolve => { resolveHealReady = resolve; });
  const jobsDelay = options.healReadyDelayMs ?? JOBS_AFTER_MS;
  const jobs = setTimeout(() => {
    const list: [string, (turn: Turn) => Promise<void>][] = [];
    if (persist) list.push(['lists', fillLists]);
    list.push(['absorption', turn => absorption.warm(turn)], ['tracker', warmLt]);
    if (persist) list.push(['sums', fillSums]);
    void lane.run(list);
    resolveHealReady();
  }, jobsDelay);
  jobs.unref();
  const healer = healerRef = new LocalHealer(
    { recorder, flow, footprint, prints, liquidations, coverage, lane },
    {
      dbPath: persist ? path.join(dataDir, 'depth-v2.sqlite') : null,
      ...(options.healStart ? { start: options.healStart } : {}),
      ready: healReady,
      onHealed: emitHealed,
      onRunEnd: flushHealed,
    },
  );
  app.setHealStatus(() => healer.status() as unknown as Record<string, unknown>);

  /**
   * The door for AI apps (mcp.mts, mcp-tools.mts): an app on this computer asks the tools, and they read what the routes above read. The
   * markets are those whose trades this copy records now; their open interest is listed where a reading of the last day is held, a list
   * kept for a minute and asked for one reading a market (it read each market's whole day of bars at every coverage and snapshot answer).
   * A long window is read a slice at a time (paced-read.mts).
   */
  const member = mcp ? new Membership({ port: () => { const at = app.server.address(); return at !== null && typeof at === 'object' ? at.port : null; } }) : null;
  let oiMarketsHeld: { at: number; ids: string[] } | null = null;
  const sampleAt = (s: { observationTimestamp?: unknown; sourceTimestamp?: unknown; receivedAt?: unknown }): number => Number(s.observationTimestamp ?? s.sourceTimestamp ?? s.receivedAt);
  const holdsOi = (id: string, from: number, to: number): boolean =>
    app.history.listOi(id, { from, to, limit: 1 }).length > 0 || (app.state.oi ?? []).some(s => s.instrumentId === id && sampleAt(s) >= from && sampleAt(s) < to);
  const mcpData: McpData = {
    now: () => Date.now(),
    coin: 'BTC',
    keepMs: FLOW_STORE_MS,
    markets: () => {
      const sources = tradeSources(Date.now()), seen = new Set<string>(), out: ReturnType<McpData['markets']> = [];
      for (const m of [...(app.state.markets ?? []), ...extra.markets()] as Record<string, unknown>[]) {
        const id = String(m.instrumentId ?? m.id ?? ''), source = sources.get(id);
        if (!id || seen.has(id) || !source) continue;
        seen.add(id);
        out.push({ id, kind: m.marketType === 'spot' ? 'spot' : 'perp', live: source.live });
      }
      return out;
    },
    recordedMinutes: (id, from, to) => recordedMinutes(coverage, id, from, to, t => footprint.holds(id, t)),
    firstMinute: id => coverage.spans(id)[0]?.from ?? null,
    candleMarkets: () => Object.keys(app.state.candles ?? {}),
    candles: candleBars,
    candlesPaced: async (id, tfMs, from, to) => candleBars(id, tfMs, from, to, await readPaced(from, to, BAR_SLICE_MS, (a, b) => storedCandles(id, a, b))),
    oiMarkets: () => {
      const now = Date.now();
      if (!oiMarketsHeld || now - oiMarketsHeld.at >= 60_000) {
        const from = now - 24 * 3_600_000, to = now + 60_000;
        oiMarketsHeld = { at: now, ids: mcpData.markets().filter(m => oiInstrument(m.id) && holdsOi(m.id, from, to)).map(m => m.id) };
      }
      return [...oiMarketsHeld.ids];
    },
    oiBars: (id, tfMs, from, to) => oiBarsOf(id, tfMs, from, to, false),
    oiBarsPaced: async (id, tfMs, from, to) => oiBarsOf(id, tfMs, from, to, false, await readPaced(from, to, BAR_SLICE_MS, (a, b) => storedOi(id, a, b))),
    flowMinutes: (ids, from, to) => flow.minutes(ids, from, to),
    liquidations: (from, to, minUsd, limit) => {
      const min = Math.max(LIQUIDATION_FLOOR_USD, minUsd), cap = Math.min(limit, LIQUIDATIONS_PER_ANSWER);
      return largestPaced(from, to, LIQUIDATION_SLICE_MS, cap, (a, b, floor) => liquidations.query(a, b, Math.max(min, floor), cap), largestLiquidations);
    },
    prints: (from, to, minUsd, limit) => {
      const min = Math.max(PRINT_FLOOR_USD, minUsd), cap = Math.min(limit, PRINTS_PER_ANSWER);
      return largestPaced(from, to, ORDER_SLICE_MS, cap, (a, b, floor) => prints.query(a, b, Math.max(min, floor), cap), largestPrints);
    },
    books: () => liveBooks(Date.now()),
    ...(member ? { member, others: { coins: HOSTED_COINS, hours: HOSTED_HOURS, call: (name, args) => member.hosted(name, args) } } : {}),
  };
  // RTB extension seam: append local tools without changing the MCP transport or membership tools.
  const rtbArchives = options.rtbArchives ?? { orderflow: orderflowArchiveDir(), heatmap: heatmapArchiveDir() };
  const exportInputs = recorderExport({ mcp: mcpData, depth: recorder, footprint, flow, coverage, absorption,
    prints: (a, b, cap) => prints.query(a, b, PRINT_FLOOR_USD, cap),
    liquidations: (a, b, cap) => liquidations.query(a, b, LIQUIDATION_FLOOR_USD, cap),
    quoteOi: (id, a, b) => new Map(oiBarsOf(id, COLUMN_MS, a, b, true).map(([t, , , , close]) => [t, close])),
  });
  const mcpRoute = mcp ? mcpServer({ info: { name: 'liquiditymapper', title: 'LiquidityMapperFast (local recorder)', version: '1.0.0' }, instructions: mcpInstructions(mcpData), tools: [
    ...mcpTools(mcpData), ...rtbMcpTools({ now: mcpData.now, coin: mcpData.coin, keepMs: RETENTION_MS, footprint, depth: recorder, tradeCoverage: coverage, absorption, mcp: mcpData, flow, rtbArchives }),
    csvTool({ ...exportInputs, repo: process.cwd(), now: mcpData.now, keepMs: RETENTION_MS, archives: rtbArchives }),
  ] }) : null;

  return {
    recorder, footprint, coverage, prints, liquidations, flow, absorption, extra, healer,
    mcpPath: mcpRoute ? MCP_PATH : null,
    mcpRefused: (path, reason) => { if (path === MCP_PATH) mcpRoute?.refused(reason); },
    upgrade: onUpgrade,
    degradedVenues() { return new Map([...degraded].map(([id, reason]) => [id.split(':')[0]!, reason])); },
    setFullDepthSource(read) { fullDepthSource = read; syncFullDepth(); },
    ownedBookStates() { return fullDepth.states(Date.now()); },
    handle(req, res) {
      // A target that is no URL is left to the legacy routes, which answer it (`requestUrl`).
      const url = requestUrl(req);
      if (!url) return false;
      // A question goes before the server's own jobs; the start's probe (`ready`, asked every 100 ms while a page waits) does not hold them.
      const t0 = performance.now();
      if (url.pathname !== '/api/v2/ready') lane.busy();
      // A route that fails answers 500 and the server goes on: an exception out of a request listener ends the process.
      try {
        if (req.method === 'POST' && url.pathname === '/api/v2/venues') { venuesSet(req, res); return true; }
        if (url.pathname === MCP_PATH && mcpRoute) { mcpRoute(req, res); return true; }
        if (url.pathname === MEMBER_PATH && member) { member.route(req, res); return true; }
        if (url.pathname === HEAL_PATH) { healer.route(req, res); return true; }
        // The door's path, and the port the request came in on: the recorder's own, even for a page that came through a development proxy.
        if (req.method === 'GET' && url.pathname === '/api/health') { sendJson(res, healthOf(req, mcpRoute !== null)); return true; }
        if (req.method !== 'GET') return false;
        switch (url.pathname) {
          case '/api/v2/state': bootstrap(res); return true;
          // Whether the recordings are read (the start's gate answers false while they are not): how a page tells a server that is starting from none.
          case '/api/v2/ready': sendJson(res, { ready: true }); return true;
          case '/api/v2/columns': columns(url, res); return true;
          case '/api/v2/candles': candles(url, res); return true;
          case '/api/v2/price-history': priceHistoryRoute(url, res); return true;
          case '/api/v2/oi': oi(url, res); return true;
          case '/api/v2/long-short': longShortRoute(url, res); return true;
          case '/api/v2/footprint': footprintRoute(url, res); return true;
          case '/api/v2/prints': printsRoute(url, res); return true;
          case '/api/v2/print-sums': printSumsRoute(url, res); return true;
          case '/api/v2/liquidations': liquidationsRoute(url, res); return true;
          case '/api/v2/flow': flowRoute(url, res); return true;
          case '/api/v2/flow-minutes': flowMinutesRoute(url, res); return true;
          case '/api/v2/sizes': sizesRoute(url, res); return true;
          case '/api/v2/profile': profileRoute(url, res); return true;
          case '/api/v2/oi-profile': oiProfileRoute(url, res); return true;
          case '/api/v2/range': rangeRoute(url, res); return true;
          case '/api/v2/value-areas': valueAreasRoute(url, res); return true;
          case '/api/v2/absorption': absorptionRoute(url, res); return true;
          case '/api/v2/absorption-profile': absorptionProfileRoute(url, res); return true;
          case '/api/v2/coverage': coverageRoute(url, res); return true;
          case '/api/v2/venues': venuesRoute(res); return true;
          case '/coins.json': return coins?.send(res) ?? false;
          default: return false;
        }
      } catch (error) {
        console.error(`v2 ${url.pathname} failed:`, error);
        if (!res.headersSent) sendJson(res, { error: 'internal error' }, 500); else res.end();
        return true;
      } finally {
        slow.slice(`http ${url.pathname}`, t0);
      }
    },
    close() {
      closed = true;
      lsLag?.disable();
      if (healTimer) { clearTimeout(healTimer); healTimer = null; }
      clearInterval(loop); clearTimeout(jobs); resolveHealReady(); lane.close(); healer.close(); syncFar([]); fullDepth.close(); oiSampler?.close(); coins?.close(); (app.server as Server).off('upgrade', onUpgrade);
      for (const client of wss.clients) client.terminate();
      // Each part gets its turn even when one of them fails, so what can still be written is (the open minutes and the open orders are written here).
      for (const part of [() => takeOrders(true), () => recorder.flush(), () => store?.close(), () => lsStore?.close(), () => footprint.close(), () => coverage.close(), () => prints.close(), () => liquidations.close(), () => flow.close(), () => absorption.close(), () => flowSources.close(), () => extra.close(), () => member?.close()]) {
        try { part(); } catch (error) { console.error('v2 shutdown:', error); }
      }
      slow.note('closed');
      slow.close();
    },
  };
}

/**
 * `installV2` for a server that answers while it reads its recordings (main.mts): the stores are read in turns of the event loop, and what
 * the data plane answers waits at the start's gate (start.mts) until they are, then is answered in the order it came; the page's own files
 * and the legacy routes are answered at once, and `/api/v2/ready` says whether the reading is done. Rejects when `signal` is aborted while
 * they are read (the server is stopping), with the gate answering 503, the stores closed and nothing else started.
 */
export async function installV2Async(app: App, options: V2Options, signal?: AbortSignal): Promise<V2Handle> {
  const began = performance.now();
  // The door for AI apps waits with the data plane, and `/api/health` says from the start whether it is open (the page asks it once).
  const door = options.mcp ?? process.env.HLM_MCP !== '0';
  const gate = new StartGate(app.server as Server, { held: door ? [MCP_PATH] : [], health: req => healthOf(req, door) });
  let recordings: V2Recordings | null = null;
  try {
    recordings = openRecordings(options, true);
    const steps = loadingsOf(recordings);
    const took = await loadInTurns(steps.map(([, loading]) => loading), signal, undefined, steps.map(([name]) => name));
    signal?.throwIfAborted();
    const handle = attachV2(app, options, recordings, false);
    gate.ready(handle);
    const parts = steps.map(([name], i) => took[i] === null ? null : `${name} ${(took[i]! / 1000).toFixed(1)} s`).filter(part => part !== null);
    console.log(`v2: recordings read in ${((performance.now() - began) / 1000).toFixed(1)} s${parts.length ? ` (${parts.join(', ')})` : ''}`);
    slow.note('ready', { readMs: Math.round(performance.now() - began), parts: Object.fromEntries(steps.map(([name], i) => [name, took[i] === null ? null : Math.round(took[i]!)])) });
    return { ...handle, close() { gate.close(); handle.close(); } };
  } catch (error) {
    gate.fail();
    if (recordings) {
      // Nothing was taken yet, so a recorder's flush has nothing to write. Each is closed on its own, so one that fails does not keep the others open.
      for (const [, loading] of loadingsOf(recordings)) loading?.cancel();
      const r = recordings;
      for (const part of [() => r.recorder.flush(), () => r.store?.close(), () => r.footprint.close(), () => r.coverage.close(), () => r.prints.close(), () => r.liquidations.close(), () => r.flow.close(), () => r.absorption.close()]) {
        try { part(); } catch (closeError) { console.error('v2: closing the recordings after a start that did not finish:', closeError); }
      }
    }
    throw error;
  }
}

/** Route v2 requests before the legacy dispatcher without modifying it. */
export function installV2(app: App, options: V2Options): V2Handle {
  const handle = attachV2(app, options);
  const server = app.server as Server;
  const original = server.listeners('request') as ((req: IncomingMessage, res: ServerResponse) => void)[];
  server.removeAllListeners('request');
  server.on('request', (req, res) => {
    // A refusal at the door for AI apps is said in the recorder's window (once a minute for each reason), where the person looks for it.
    if (!guardRequest(req, res, undefined, reason => handle.mcpRefused((req.url ?? '/').split('?')[0]!, reason))) return;
    if (!handle.handle(req, res)) for (const listener of original) listener(req, res);
  });
  return handle;
}
