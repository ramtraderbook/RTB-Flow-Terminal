import { buildFamilies, type MarketKind } from '../../shared/families.ts';
import type { Candle, OiBar } from '../../shared/series.ts';
import type { FlowMinutesFrame } from '../../shared/flow.ts';
import { LIQUIDATION_COVERAGE, type Liquidation } from '../../shared/liquidations.ts';
import type { Print } from '../../shared/prints.ts';
import type { ValuedBook } from '../../shared/levels.ts';
import { ANSWER_CHARS, AskError, MAX_BARS, MAX_EVENTS, MIN_ORDER_USD, TIMEFRAMES, choice, coins, count, fit, minuteTime, pct, refusal, secondTime, share, sig, smallest, timeOf, usd, type Args } from './mcp-ask.mts';
import type { McpTool, McpToolResult } from './mcp.mts';
import { DOWNLOAD_LEVEL, memberTools, PLUS_LEVEL, type Membership } from './member.mts';

/**
 * The recorder's tools for AI apps (mcp.mts carries them): four questions an AI can ask about what this copy recorded, each answered from
 * what the page's own routes read (the coverage record, the flow minutes, the open-interest bars, the liquidations and large orders, the
 * books on the map), never by a new kind of work. Every answer is JSON text of at most `ANSWER_CHARS`, numbers rounded to what is meaningful,
 * times in UTC. Taker flow is added up the way the page's ALL VENUES lines are (shared/families.ts: one spot and one perpetual market per
 * exchange), so the two agree; open interest is given per market with its own change, never added across venues (their readings begin
 * at different times, and a venue whose readings begin would read as positions opened).
 */
/** How many liquidations a question reads at most (the store's own limit for one answer): more than this and the totals say partial. */
const LIQUIDATION_READ = 5_000;
const MINUTE = 60_000, HOUR = 3_600_000;
export { ANSWER_CHARS, MAX_BARS, MAX_EVENTS, MIN_ORDER_USD };

export interface McpMarket { id: string; kind: MarketKind }
/** What the tools read, built inside the recorder (api.mts) from the closures its routes use; a test gives a fake. */
export interface McpData {
  now(): number;
  /** The coin this copy records. */
  coin: string;
  /** How long trades, flow, liquidations and large orders are kept. */
  keepMs: number;
  /** The markets whose trades this copy records, with whether their source is live now. */
  markets(): (McpMarket & { live: boolean })[];
  /** Minutes of [from, to) the market's trades were recorded in (the coverage record: a quiet minute that was listened to counts). */
  recordedMinutes(id: string, from: number, to: number): number;
  /** The first minute the coverage record holds for the market, or null. */
  firstMinute(id: string): number | null;
  /** The markets with candles, the one the page draws first. */
  candleMarkets(): string[];
  candles(id: string, tfMs: number, from: number, to: number): Candle[];
  /** The same over a long window, read a few hours at a time with the recorder's other work let go between (paced-read.mts). */
  candlesPaced(id: string, tfMs: number, from: number, to: number): Promise<Candle[]>;
  /** The perpetuals whose open interest may be recorded. */
  oiMarkets(): string[];
  /** One market's open interest in coins, as bars [start, open, high, low, close]. */
  oiBars(id: string, tfMs: number, from: number, to: number): OiBar[];
  /** The same over a long window, read a few hours at a time (paced-read.mts). */
  oiBarsPaced(id: string, tfMs: number, from: number, to: number): Promise<OiBar[]>;
  flowMinutes(ids: readonly string[], from: number, to: number): FlowMinutesFrame;
  /** The `limit` largest of [from, to) from `minUsd`, oldest first, read a slice at a time (paced-read.mts: a day's orders are scanned whole). */
  liquidations(from: number, to: number, minUsd: number, limit: number): Promise<Liquidation[]>;
  prints(from: number, to: number, minUsd: number, limit: number): Promise<Print[]>;
  books(): ValuedBook[];
  /** Set where the site's server recorded the market, not this copy (hosted-markets.mts): no liquidations, and smaller orders to ask about. */
  hosted?: { orders: { floor: number; usual: number } };
  /** The markets the site's server records for this copy to ask about, and the thread that answers the same tools about them. */
  others?: { coins: readonly string[]; hours: number; call(name: string, args: Args): Promise<McpToolResult> };
  /** The membership a page connected (member.mts): its tools, and windows older than the copy keeps. */
  member?: Pick<Membership, 'status' | 'call'>;
}

/** How long is kept, in words: whole days, or hours. */
const spanText = (ms: number): string => ms % (24 * HOUR) ? `${ms / HOUR} hours` : `${ms / (24 * HOUR)} days`;

/** The window asked: `from` and `to`, or `hours` back from `to` (from now), held to what the copy keeps. */
export function windowOf(args: Args, data: Pick<McpData, 'now' | 'keepMs'>, defaultHours: number): { from: number; to: number; clipped: boolean } {
  const now = data.now(), to = Math.min(timeOf(args.to, 'to') ?? now, now);
  const hours = args.hours === undefined ? null : Number(args.hours);
  if (hours !== null && !(hours > 0 && hours <= data.keepMs / HOUR)) throw new AskError(`hours must be more than 0 and at most ${data.keepMs / HOUR}`);
  const asked = timeOf(args.from, 'from') ?? to - (hours ?? defaultHours) * HOUR;
  const from = Math.max(asked, now - data.keepMs);
  if (!(to > from)) throw new AskError(`the window is empty: from must be before to, and within the last ${spanText(data.keepMs)}`);
  return { from, to, clipped: from > asked };
}
// ---- What the copy records ---------------------------------------------------------------------------------------------------------

interface Lane { id: string; kind: MarketKind }
/**
 * The flow minutes over [from, to) of the markets taker flow is added up over: one spot and one perpetual per exchange, those with flow
 * in the window first (the page's rule: Binance spot comes over two feeds and counts once). Read once for an answer.
 */
function countedFlow(data: McpData, from: number, to: number): { lanes: Lane[]; frame: FlowMinutesFrame } {
  const markets = data.markets(), kinds = new Map(markets.map(m => [m.id, m.kind]));
  const frame = data.flowMinutes(markets.map(m => m.id), from, to);
  const traded = new Set(frame.instruments.filter(s => { for (let i = 0; i < s.buy.length; i++) if (s.buy[i]! > 0 || s.sell[i]! > 0) return true; return false; }).map(s => s.id));
  const ordered = [...markets.filter(m => traded.has(m.id)), ...markets.filter(m => !traded.has(m.id))].map(m => m.id);
  const lanes = buildFamilies(ordered, id => kinds.get(id) ?? null).flatMap(f => f.lanes).filter(lane => traded.has(lane.id));
  const counted = new Set(lanes.map(l => l.id));
  return { lanes, frame: { ...frame, instruments: frame.instruments.filter(s => counted.has(s.id)) } };
}
/** Buys and sells at market (USD) over [from, to) of a counted frame, spot and perpetual apart. */
function flowTotals({ lanes, frame }: { lanes: Lane[]; frame: FlowMinutesFrame }, from: number, to: number) {
  const out = { spot: { buy: 0, sell: 0 }, perp: { buy: 0, sell: 0 } };
  const kind = new Map(lanes.map(l => [l.id, l.kind]));
  for (const s of frame.instruments) {
    const into = out[kind.get(s.id) ?? 'perp'];
    for (let i = 0; i < s.buy.length; i++) { const t = s.t0 + i * MINUTE; if (t >= from && t < to) { into.buy += s.buy[i]!; into.sell += s.sell[i]!; } }
  }
  return out;
}
/** The market whose candles the price is read from: Binance's perpetual where it has candles, else the first that has. */
function priceMarket(data: McpData): string | null {
  const markets = data.candleMarkets();
  return markets.find(id => id.split(':')[0] === 'binance' && data.markets().some(m => m.id === id && m.kind === 'perp')) ?? markets[0] ?? null;
}

function membershipOf(member: Pick<Membership, 'status'>): Record<string, unknown> {
  const { connected, level, until } = member.status();
  return connected ? { connected, level: level >= DOWNLOAD_LEVEL ? 'Inner Circle' : level >= PLUS_LEVEL ? 'Plus' : 'none', until: until === null ? null : minuteTime(until) } : { connected };
}

function getCoverage(data: McpData): McpToolResult {
  const now = data.now(), day = now - 24 * HOUR, week = now - data.keepMs;
  const markets = data.markets().map(m => {
    const first = data.firstMinute(m.id);
    return { id: m.id, kind: m.kind, live: m.live, since: first === null ? null : minuteTime(first),
      recorded24h: share(data.recordedMinutes(m.id, day, now) / 1_440), [data.hosted ? 'recordedAll' : 'recorded7d']: share(data.recordedMinutes(m.id, week, now) / (data.keepMs / MINUTE)) };
  });
  const firsts = markets.map(m => m.since).filter((s): s is string => s !== null).sort();
  if (data.hosted) return fit({
    coin: data.coin, now: secondTime(now), keeps: spanText(data.keepMs), recordingSince: firsts[0] ?? null, recordedBy: 'the LiquidityMapperFast server, not this computer', markets, openInterest: data.oiMarkets(),
    notes: [
      `recorded24h and recordedAll: the share of the minutes of the last day, and of the last ${spanText(data.keepMs)}, in which the market's trades were being received.`,
      'Trades, taker flow and open interest are up to about two minutes behind, so the newest bars can still be filling; the price is read from Hyperliquid when asked, and so is the order book, which Hyperliquid publishes every 20 seconds or so.',
      'A perpetual on a US stock index that trades on Hyperliquid alone, around the clock. Hyperliquid publishes no liquidations, and the order book of a past moment cannot be asked for here.',
    ],
  }, 'markets');
  return fit({
    coin: data.coin, now: secondTime(now), keeps: spanText(data.keepMs), recordingSince: firsts[0] ?? null,
    markets,
    openInterest: data.oiMarkets(),
    ...(data.member ? { membership: membershipOf(data.member) } : {}),
    liquidationsFrom: Object.fromEntries(Object.entries(LIQUIDATION_COVERAGE).map(([venue, kind]) => [venue, kind === 'throttled' ? 'at most one per market a second, so counts run low' : 'all'])),
    notes: [
      'recorded24h and recorded7d: the share of minutes in which the market\'s trades were being received; a copy that started recently holds less.',
      'Hyperliquid, Coinbase and spot markets publish no liquidations.',
    ],
  }, 'markets');
}

/**
 * The price's hourly bars from the hour 24 hours ago to now, for the snapshot. The hours that ended two minutes ago or more are held (their
 * minutes are final by then): each hour that ends is added as it settles and the oldest let go, and the day is read again only for another
 * market, after a pause of a day, or a minute later while some of its hours are missing (a start before the history is in). Only the minutes
 * since are read at each call: reading the day's 1,500 minutes again at every call held the server's only thread about 55 ms a snapshot
 * (profiled 2026-12-04). Candles are added up by the clock's hour, so the held hours and the minutes since never share a bar.
 */
function dayOfHours(data: McpData): (id: string, now: number) => Candle[] {
  let held: { id: string; settled: number; at: number; bars: Candle[] } | null = null;
  return (id, now) => {
    const from = Math.floor((now - 24 * HOUR) / HOUR) * HOUR, settled = Math.floor((now - 2 * MINUTE) / HOUR) * HOUR;
    const day = (bars: readonly Candle[]): Candle[] => bars.filter(b => b[0] >= from);
    if (held && held.id === id && held.settled < settled && held.settled >= from) {
      held = { id, settled, at: held.at, bars: [...day(held.bars), ...data.candles(id, HOUR, held.settled, settled)] };
    }
    if (!held || held.id !== id || held.settled !== settled || (day(held.bars).length < (settled - from) / HOUR && now - held.at >= MINUTE)) {
      held = { id, settled, at: now, bars: data.candles(id, HOUR, from, settled) };
    }
    return [...day(held.bars), ...data.candles(id, HOUR, settled, now + MINUTE)];
  };
}

/** How far before a moment the snapshot looks for a market's open interest first: every venue's readings come at least every five minutes. */
const OI_NEAR = 15 * MINUTE;
/** A market's newest one-minute open-interest bar of the last 25 hours: from its last minutes, and from the whole day only where they hold none. */
function oiNewest(data: McpData, id: string, now: number): OiBar | undefined {
  const near = data.oiBars(id, MINUTE, Math.floor((now - OI_NEAR) / MINUTE) * MINUTE, now + MINUTE);
  if (near.length) return near[near.length - 1];
  const day = data.oiBars(id, MINUTE, now - 25 * HOUR, now + MINUTE);
  return day[day.length - 1];
}
/**
 * The close of a market's last one-minute open-interest bar that ended by `end`, within the last 25 hours: from the minutes before `end`
 * (whole minutes, so each bar holds what a read of the day would), and from the day before `end` only where they hold none.
 */
function oiEndedBy(data: McpData, id: string, now: number, end: number): number | null {
  const lastOf = (bars: readonly OiBar[]): number | null => { let value: number | null = null; for (const b of bars) { if (b[0] + MINUTE <= end) value = b[4]; else break; } return value; };
  return lastOf(data.oiBars(id, MINUTE, Math.floor((end - OI_NEAR) / MINUTE) * MINUTE, end)) ?? lastOf(data.oiBars(id, MINUTE, now - 25 * HOUR, end));
}

async function getSnapshot(data: McpData, hours: (id: string, now: number) => Candle[]): Promise<McpToolResult> {
  const now = data.now();
  const answer: Record<string, unknown> = { coin: data.coin, asOf: secondTime(now) };
  // The price and its change, from the candles the page draws.
  const priceId = priceMarket(data);
  if (priceId) {
    const bars = hours(priceId, now), last = bars[bars.length - 1];
    if (last) {
      const close = last[4], at = (back: number) => bars.find(b => b[0] + HOUR > now - back)?.[1] ?? null;
      const open1h = data.candles(priceId, MINUTE, now - HOUR, now + MINUTE)[0]?.[1] ?? null, open24h = at(24 * HOUR);
      const day = bars.filter(b => b[0] + HOUR > now - 24 * HOUR);
      answer.price = { market: priceId, last: sig(close), change1hPct: open1h ? pct((close / open1h - 1) * 100) : null, change24hPct: open24h ? pct((close / open24h - 1) * 100) : null,
        high24h: sig(Math.max(...day.map(b => b[2]))), low24h: sig(Math.min(...day.map(b => b[3]))) };
    }
  }
  // Taker flow over three windows, over the exchanges counted for the day.
  const counted = countedFlow(data, now - 24 * HOUR, now + MINUTE);
  const flowOf = (ms: number) => {
    const f = flowTotals(counted, now - ms, now + MINUTE), spot = f.spot.buy - f.spot.sell, perp = f.perp.buy - f.perp.sell;
    return { spotDelta: usd(spot), perpDelta: usd(perp), delta: usd(spot + perp), bought: usd(f.spot.buy + f.perp.buy), sold: usd(f.spot.sell + f.perp.sell) };
  };
  // The server's recording runs up to two minutes behind: until when its minutes reach, so a short window is read for what it holds.
  let through = 0;
  if (data.hosted) for (const s of counted.frame.instruments) for (let i = 0; i < s.buy.length; i++) if (s.buy[i]! > 0 || s.sell[i]! > 0) through = Math.max(through, s.t0 + (i + 1) * MINUTE);
  answer.takerFlowUsd = { markets: counted.lanes.map(l => l.id), ...(through ? { recordedUntil: minuteTime(through) } : {}), last5m: flowOf(5 * MINUTE), last1h: flowOf(HOUR), last24h: flowOf(24 * HOUR) };
  // Open interest per market, with its own change: the newest reading and the last ones by an hour and by a day ago, each read from the
  // minutes before its moment (a day of every market's minutes at every call is some 8,600 rows of six markets, about 0.3 s on a store a
  // month deep with the PC busy, 2026-12-04).
  answer.openInterestCoins = data.oiMarkets().flatMap(id => {
    const last = oiNewest(data, id, now);
    if (!last) return [];
    const h1 = oiEndedBy(data, id, now, now - HOUR), h24 = oiEndedBy(data, id, now, now - 24 * HOUR);
    return [{ market: id, now: coins(last[4]), change1h: h1 === null ? null : coins(last[4] - h1), change24h: h24 === null ? null : coins(last[4] - h24), asOf: minuteTime(last[0]) }];
  });
  // Liquidations: the positions closed by force, by side.
  if (!data.hosted) {
  const liquidationsOf = async (ms: number) => {
    const rows = await data.liquidations(now - ms, now + MINUTE, 0, LIQUIDATION_READ);
    const longs = rows.filter(r => r.side === 'long'), shorts = rows.filter(r => r.side === 'short'), largest = rows.reduce<Liquidation | null>((a, r) => !a || r.usd > a.usd ? r : a, null);
    return { longsClosedUsd: usd(longs.reduce((s, r) => s + r.usd, 0)), shortsClosedUsd: usd(shorts.reduce((s, r) => s + r.usd, 0)), count: rows.length,
      ...(largest ? { largest: { at: secondTime(largest.t), market: largest.id, side: largest.side, usd: usd(largest.usd), price: sig(largest.price) } } : {}),
      ...(rows.length >= LIQUIDATION_READ ? { partial: `only the largest ${LIQUIDATION_READ} were added up` } : {}) };
  };
  answer.liquidations = { last1h: await liquidationsOf(HOUR), last24h: await liquidationsOf(24 * HOUR) };
  }
  answer.largestOrdersLastHour = (await data.prints(now - HOUR, now + MINUTE, data.hosted?.orders.floor ?? MIN_ORDER_USD, 5)).sort((a, b) => b.usd - a.usd)
    .map(p => ({ at: secondTime(p.t), market: p.id, side: p.side, usd: usd(p.usd), price: sig(p.price) }));
  const books = data.books();
  answer.book = data.hosted && !books.length ? 'Hyperliquid did not send its order book in time; ask again' : bookBands(books);
  return fit(answer);
}

/** Resting liquidity within ±0.5, 1 and 2 % of the price, each book measured from its own best bid and ask, the books added up. */
function bookBands(books: readonly ValuedBook[]) {
  const shares = [0.005, 0.01, 0.02], bids = shares.map(() => 0), asks = shares.map(() => 0);
  let counted = 0;
  for (const book of books) {
    let bestBid = -Infinity, bestAsk = Infinity;
    for (let i = 0; i < book.bids.usd.length; i++) if (book.bids.usd[i]! > 0) bestBid = Math.max(bestBid, book.bids.hi[i]!);
    for (let i = 0; i < book.asks.usd.length; i++) if (book.asks.usd[i]! > 0) bestAsk = Math.min(bestAsk, book.asks.lo[i]!);
    if (!(bestBid > 0 && bestAsk < Infinity && bestAsk >= bestBid)) continue;
    const mid = (bestBid + bestAsk) / 2;
    counted++;
    shares.forEach((s, k) => {
      for (let i = 0; i < book.bids.usd.length; i++) if (mid - (book.bids.lo[i]! + book.bids.hi[i]!) / 2 <= mid * s) bids[k]! += book.bids.usd[i]!;
      for (let i = 0; i < book.asks.usd.length; i++) if ((book.asks.lo[i]! + book.asks.hi[i]!) / 2 - mid <= mid * s) asks[k]! += book.asks.usd[i]!;
    });
  }
  return { books: counted, withinPct: shares.map((s, k) => ({ pct: s * 100, bidsUsd: usd(bids[k]!), asksUsd: usd(asks[k]!) })) };
}

async function getSeries(data: McpData, args: Args): Promise<McpToolResult> {
  const metric = choice(args.metric, 'metric', ['price', 'taker_flow', 'open_interest', 'liquidations'] as const, 'price');
  const tf = choice(args.timeframe, 'timeframe', Object.keys(TIMEFRAMES) as (keyof typeof TIMEFRAMES & string)[], '1h'), tfMs = TIMEFRAMES[tf]!;
  const win = windowOf(args, data, 24);
  // Whole bars, the newest MAX_BARS.
  let from = Math.floor(win.from / tfMs) * tfMs;
  const to = win.to, cut = Math.ceil((to - from) / tfMs) > MAX_BARS;
  if (cut) from = (Math.ceil(to / tfMs) - MAX_BARS) * tfMs;
  const head: Record<string, unknown> = { metric, timeframe: tf, from: minuteTime(from), to: minuteTime(to),
    ...(cut ? { note: `only the newest ${MAX_BARS} bars: ask for a longer timeframe to see further back` } : win.clipped ? { note: `the window was cut to what ${data.hosted ? 'the server answers for' : 'this copy keeps'} (${spanText(data.keepMs)})${data.member ? '; a connected Plus membership reads BTC further back' : ''}` } : {}) };

  if (metric === 'price') {
    const market = typeof args.market === 'string' && args.market ? args.market : priceMarket(data);
    if (!market || !data.candleMarkets().includes(market)) throw new AskError(`no candles for ${market ?? 'any market'}; markets with candles: ${data.candleMarkets().join(', ') || 'none'}`);
    const rows = (await data.candlesPaced(market, tfMs, from, to)).map(c => [minuteTime(c[0]), sig(c[1]), sig(c[2]), sig(c[3]), sig(c[4]), coins(c[5])]);
    return fit({ ...head, market, columns: ['time', 'open', 'high', 'low', 'close', 'volume (coins)'], rows }, 'rows');
  }
  if (metric === 'taker_flow') {
    const { lanes, frame } = countedFlow(data, from, to), kind = new Map(lanes.map(l => [l.id, l.kind]));
    const n = Math.ceil((to - from) / tfMs), bars = Array.from({ length: n }, () => [0, 0, 0, 0]);
    for (const s of frame.instruments) {
      const k = kind.get(s.id) === 'spot' ? 0 : 2;
      for (let i = 0; i < s.buy.length; i++) {
        const t = s.t0 + i * MINUTE, b = Math.floor((t - from) / tfMs);
        if (b >= 0 && b < n) { bars[b]![k]! += s.buy[i]!; bars[b]![k + 1]! += s.sell[i]!; }
      }
    }
    // How much of each bar the counted markets were recorded for: a bar under 90 % is listed, so a gap is never read as quiet trading.
    const thin: [string, number][] = [];
    let running = 0;
    const rows = bars.map((b, i) => {
      const t = from + i * tfMs, end = Math.min(t + tfMs, to);
      if (lanes.length && end > t) {
        const got = lanes.reduce((sum, l) => sum + data.recordedMinutes(l.id, t, end), 0) / (lanes.length * (end - t) / MINUTE);
        if (got < 0.9) thin.push([minuteTime(t), share(got)]);
      }
      running += b[0]! - b[1]! + b[2]! - b[3]!;
      return [minuteTime(t), usd(b[0]!), usd(b[1]!), usd(b[2]!), usd(b[3]!), usd(running)];
    });
    return fit({ ...head, markets: lanes.map(l => l.id), columns: ['time', 'spot bought', 'spot sold', 'perp bought', 'perp sold', 'running delta since the window began (spot and perp, bought less sold)'], unit: 'USD at market',
      ...(thin.length ? { recordedUnder90Pct: thin.slice(-40) } : {}), rows }, 'rows');
  }
  if (metric === 'open_interest') {
    const series: { id: string; bars: Map<number, number> }[] = [];
    for (const id of data.oiMarkets()) {
      const bars = new Map((await data.oiBarsPaced(id, tfMs, from, to)).map(b => [b[0], b[4]]));
      if (bars.size) series.push({ id, bars });
    }
    if (!series.length) throw new AskError('no open interest is recorded for this window');
    const rows: (string | number | null)[][] = [];
    for (let t = from; t < to; t += tfMs) rows.push([minuteTime(t), ...series.map(s => { const v = s.bars.get(t); return v === undefined ? null : coins(v); })]);
    return fit({ ...head, columns: ['time', ...series.map(s => s.id)], unit: 'coins at the close of each bar, per market (not added across venues)', rows }, 'rows');
  }
  if (data.hosted) throw new AskError(NO_LIQUIDATIONS);
  const found = await data.liquidations(from, to, 0, LIQUIDATION_READ), n = Math.ceil((to - from) / tfMs), bars = Array.from({ length: n }, () => [0, 0, 0]);
  for (const l of found) { const b = Math.floor((l.t - from) / tfMs); if (b >= 0 && b < n) { bars[b]![l.side === 'long' ? 0 : 1]! += l.usd; bars[b]![2]!++; } }
  return fit({ ...head, columns: ['time', 'longs liquidated (USD)', 'shorts liquidated (USD)', 'count'], rows: bars.map((b, i) => [minuteTime(from + i * tfMs), usd(b[0]!), usd(b[1]!), b[2]!]),
    ...(found.length >= LIQUIDATION_READ ? { partial: `only the largest ${LIQUIDATION_READ} liquidations of the window were counted` } : {}) }, 'rows');
}

const NO_LIQUIDATIONS = 'Hyperliquid publishes no liquidations, so there are none for this market';

async function findEvents(data: McpData, args: Args): Promise<McpToolResult> {
  const kind = choice(args.kind, 'kind', ['liquidations', 'large_orders'] as const, data.hosted ? 'large_orders' : 'liquidations');
  if (data.hosted && kind === 'liquidations') throw new AskError(NO_LIQUIDATIONS);
  const win = windowOf(args, data, 24), limit = count(args.limit, 'limit', 20, MAX_EVENTS);
  const sort = choice(args.sort, 'sort', ['size', 'time'] as const, 'size');
  const floor = kind === 'large_orders' ? data.hosted?.orders.floor ?? MIN_ORDER_USD : 0;
  const min = smallest(args.min_usd, kind === 'large_orders' ? data.hosted?.orders.usual ?? 1_000_000 : 50_000, floor);
  const rows = kind === 'liquidations'
    ? (await data.liquidations(win.from, win.to, min, limit)).map(l => ({ at: secondTime(l.t), market: l.id, side: `${l.side}s closed`, usd: usd(l.usd), price: sig(l.price), t: l.t }))
    : (await data.prints(win.from, win.to, min, limit)).map(p => ({ at: secondTime(p.t), market: p.id, side: p.side === 'buy' ? 'bought' : 'sold', usd: usd(p.usd), price: sig(p.price), t: p.t }));
  rows.sort((a, b) => sort === 'time' ? a.t - b.t : b.usd - a.usd);
  return fit({ kind, from: minuteTime(win.from), to: minuteTime(win.to), minUsd: min, sortedBy: sort,
    note: rows.length >= limit ? `the largest ${limit} of the window; there may be more` : `all ${rows.length} of the window from ${min} USD`,
    events: rows.map(({ t: _t, ...row }) => row) }, 'events');
}

/** One of the four questions, about a market the site's server recorded (hosted-markets.mts). */
export async function answerFrom(data: McpData, name: string, args: Args): Promise<McpToolResult> {
  if (name === 'get_coverage') return getCoverage(data);
  if (name === 'get_market_snapshot') return getSnapshot(data, dayOfHours(data));
  if (name === 'get_series') return getSeries(data, args);
  if (name === 'find_events') return findEvents(data, args);
  throw new AskError(`${name} answers about ${data.coin === 'BTC' ? 'another coin' : 'BTC'} only`);
}

// ---- The tools as an AI app sees them ----------------------------------------------------------------------------------------------

const windowProps = {
  hours: { type: 'number', description: 'How many hours back from `to` (or from now). Default 24, at most 168.' },
  from: { type: 'string', description: 'Start, ISO 8601 UTC (2026-12-04T10:00Z). Overrides hours.' },
  to: { type: 'string', description: 'End, ISO 8601 UTC. Default now.' },
};

export function mcpTools(data: McpData): McpTool[] {
  const guarded = (run: (args: Args) => McpToolResult | Promise<McpToolResult>) => async (args: Args): Promise<McpToolResult> => {
    try { return await run(args); } catch (error) { return refusal(error); }
  };
  const hours = dayOfHours(data);
  /** The window, where it begins before what this copy keeps and the membership may answer for it: one that is connected, or all of it is older. */
  const older = (args: Args): { from: number; to: number } | null => {
    // Open interest is this copy's alone.
    if (!data.member || args.metric === 'open_interest') return null;
    try {
      const now = data.now(), edge = now - data.keepMs, to = Math.min(timeOf(args.to, 'to') ?? now, now), asked = timeOf(args.from, 'from') ?? to - (Number(args.hours) > 0 ? Number(args.hours) : 24) * HOUR;
      return asked < edge - HOUR && asked < to && (to <= edge || data.member.status().level >= PLUS_LEVEL) ? { from: asked, to } : null;
    } catch { return null; }
  };
  const orOlder = (name: string, run: (args: Args) => McpToolResult | Promise<McpToolResult>): Pick<McpTool, 'run' | 'lane'> => ({
    lane: args => older(args) ? 'members' : 'recorder',
    run: guarded(args => { const win = older(args); return win ? data.member!.call(name, { ...args, ...win }, PLUS_LEVEL) : run(args); }),
  });
  // The coin asked about: this copy's own, or one the site's server records, whose answer waits on servers elsewhere, never on the recorder.
  const others = data.others, known = [data.coin, ...others?.coins ?? []];
  const other = (args: Args): boolean => typeof args.coin === 'string' && args.coin !== data.coin && others !== undefined && others.coins.includes(args.coin);
  const ofCoin = (tool: McpTool): McpTool => !others ? tool : {
    ...tool, annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    inputSchema: { ...tool.inputSchema, properties: { coin: { type: 'string', enum: known, description: `Default ${data.coin}, which this copy records. ${others.coins.join(' and ')}: the US stock-index perpetuals on Hyperliquid, read from the site's server, the last ${others.hours} hours; no liquidations.` }, ...tool.inputSchema.properties as Record<string, unknown> } },
    lane: args => other(args) ? 'members' : typeof tool.lane === 'function' ? tool.lane(args) : tool.lane ?? 'recorder',
    run: guarded(args => { choice(args.coin, 'coin', known, data.coin); return other(args) ? others.call(tool.name, args) : tool.run(args); }),
  };
  return [...[
    { name: 'get_coverage', title: 'What this copy has recorded',
      description: 'Which markets this local copy records, since when, whether each is live now, and the share of the last day and week it recorded. Call this first: a copy that started recently holds little.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      run: guarded(() => getCoverage(data)) },
    { name: 'get_market_snapshot', title: 'The market now',
      description: 'The market now: price and its 1 h and 24 h change, taker flow (market buys minus sells, USD) over 5 min, 1 h and 24 h, open interest per perpetual with its own change, liquidations by side over 1 h and 24 h, the largest market orders of the last hour, and resting book liquidity within 0.5, 1 and 2 % of the price.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      run: guarded(() => getSnapshot(data, hours)) },
    { name: 'get_series', title: 'A time series',
      description: 'Bars over a window: price (candles), taker_flow (spot and perpetual market buys and sells in USD, with a running delta and the bars recorded for less than 90 % of their time), open_interest (coins per perpetual) or liquidations (longs and shorts, USD). At most 200 bars. This copy holds 7 days; for Plus members BTC reaches back to November 2026 (all but open_interest, at most 31 days a question).',
      inputSchema: { type: 'object', properties: {
        metric: { type: 'string', enum: ['price', 'taker_flow', 'open_interest', 'liquidations'], description: 'Default price.' },
        timeframe: { type: 'string', enum: Object.keys(TIMEFRAMES), description: 'Bar length. Default 1h.' },
        ...windowProps,
        market: { type: 'string', description: 'For price only: a market id from get_coverage that has candles. Default the most traded perpetual.' },
      }, additionalProperties: false },
      ...orOlder('get_series', args => getSeries(data, args)) },
    { name: 'find_events', title: 'The largest liquidations or market orders',
      description: 'The largest single liquidations or market orders in a window, with time, market, side, USD and price. A market order here is one taker order rebuilt from its fills. Plus members can ask about BTC further back than 7 days.',
      inputSchema: { type: 'object', properties: {
        kind: { type: 'string', enum: ['liquidations', 'large_orders'], description: 'Default liquidations.' },
        ...windowProps,
        min_usd: { type: 'number', description: `Smallest size in USD. Default 50,000 for liquidations and 1,000,000 for orders (at least ${MIN_ORDER_USD.toLocaleString('en-US')}).` },
        limit: { type: 'integer', minimum: 1, maximum: MAX_EVENTS, description: 'How many. Default 20.' },
        sort: { type: 'string', enum: ['size', 'time'], description: 'Default size, largest first.' },
      }, additionalProperties: false },
      ...orOlder('find_events', args => findEvents(data, args)) },
  ].map(ofCoin),
    ...(data.member ? memberTools(data.member) : []),
  ];
}

/** What an AI should know before its first call (sent once, with the server's description). */
export function mcpInstructions(data: Pick<McpData, 'coin' | 'keepMs' | 'member' | 'others'>): string {
  return [
    `LiquidityMapperFast's local recorder: ${data.coin} from many exchanges, recorded on this computer and kept ${data.keepMs / (24 * HOUR)} days.`,
    'Call get_coverage first for the live recorder. The RTB profile, session summary, wall and CSV export tools can also read published local archives without a membership; inspect sources and gaps before comparing markets or time ranges. rtb_export_csv returns a local folder, not file contents.',
    'Times are UTC. Taker flow is market orders in USD (bought minus sold), rebuilt from trades and added up over one spot and one perpetual market per exchange, as the page\'s ALL VENUES lines are.',
    'Open interest is per perpetual in coins, never added across venues here. Liquidations come only from Binance (at most one a second per market, so its counts run low), Bybit, OKX and Deribit.',
    'Book figures are the resting orders on the map now. The page itself (Range tool, footprint, profiles) shows more than these tools.',
    ...(data.others ? [`The first four tools take a coin: ${data.others.coins.join(' and ')} are the Nasdaq-100 and S&P 500 perpetuals on Hyperliquid, which this computer does not record. They are read from the site's server when asked, for the last ${data.others.hours} hours, with the price and the order book from Hyperliquid itself; everything else here is about ${data.coin}.`] : []),
    ...(data.member ? ['Tools that begin "Plus members" or "Inner Circle members" read the site\'s servers with the membership the person connected on their local page; where none is connected they say so, and the other tools need none. Nothing here changes the page or the recording; download_data writes CSV files to one folder on this computer.'] : []),
  ].join(' ');
}
