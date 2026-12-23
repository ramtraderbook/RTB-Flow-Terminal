import { SINGLE_MARKETS } from '../../shared/coins.ts';
import { coveredMs, union, type CoverageRow } from '../../shared/coverage.ts';
import { decodeHour, type HistoryLatest } from '../../shared/history-hour.ts';
import { fetchCandles } from '../../shared/history.ts';
import { oneSidedReading } from '../../shared/oi-sides.ts';
import { largestPrints, type Print } from '../../shared/prints.ts';
import { aggregateCandles, aggregateOi, type Candle, type OiRow } from '../../shared/series.ts';
import type { ValuedBook } from '../../shared/levels.ts';
import { HyperliquidConnector } from '../../shared/venues.ts';
import { AskError, TIMEFRAMES, choice, type Args } from './mcp-ask.mts';
import type { McpToolResult } from './mcp.mts';
import { answerFrom, windowOf, type McpData } from './mcp-tools.mts';
import { HISTORY_BASE, type Fetch } from './member-upstream.mts';

/**
 * The markets this copy does not record that the tools for AI apps can still be asked about (2026-12-17): the two stock-index markets of
 * `SINGLE_MARKETS`, which the site's server records. The same tools answer (mcp-tools.mts), from its public hour files (no membership, the
 * ones the page itself reads), with the price and the order book asked of Hyperliquid at that moment. Nothing of it is written on this
 * computer, and nothing is read before a question about one of them. It runs on the thread of member-worker.mts: taking an hour of XYZ100
 * apart takes 15 to 35 ms (2026-12-17), which the recorder's own thread would be held for.
 */
export const HOSTED_COINS: readonly string[] = Object.keys(SINGLE_MARKETS).sort().reverse();
/** The server answers everyone for the hour under way and the 47 before it. */
export const HOSTED_HOURS = 47;
/** The smallest market order a question may ask about, and what it lists unless told: these markets trade a hundredth of Bitcoin. */
const ORDERS = { floor: 10_000, usual: 100_000 };
const MINUTE = 60_000, HOUR = 3_600_000;
/** How long the hour under way, the list of hours, the candles and the book are used again; and an hour the server does not have. */
const FRESH_MS = 15_000, MISSING_MS = 10 * MINUTE;
/** Minutes of candles are kept this long: the window, and the day a daily bar may begin before it. */
const KEPT_MS = (HOSTED_HOURS + 25) * HOUR;
const READ_MS = 20_000, AT_ONCE = 6;
/** The book comes within a second, or with the next frames some 18 s later (measured 2026-12-17) where the first two were of two moments. */
const BOOK_WAIT_MS = 25_000;

/** What is kept of an hour: each minute's buys, sells and last price, the open interest, the larger orders, and when trades were received. */
interface Hour { flow: Map<number, [number, number, number]>; oi: OiRow[]; prints: Print[]; coverage: CoverageRow[] }
interface Market { coin: string; symbol: string; id: string; hours: Map<number, { hour: Hour | null; until: number }>; latest: { open: number; until: number } | null; minutes: Map<number, Candle>; from: number; at: number; book: { book: ValuedBook | null; at: number } | null }

export type BookReader = (coin: string, symbol: string) => Promise<ValuedBook | null>;
/** The market's book as Hyperliquid has it now, read over a connection of its own that is closed again; null where none came in time. */
export const readBook: BookReader = async (coin, symbol) => {
  const connector = new HyperliquidConnector({ coin, symbol, unit: 1 }), end = Date.now() + BOOK_WAIT_MS;
  connector.start();
  try {
    for (;;) {
      const book = connector.valued(Date.now());
      if (book || Date.now() >= end) return book;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
  } finally { connector.stop(); }
};

export class HostedMarkets {
  readonly #markets = new Map<string, Market>();
  constructor(private readonly fetch: Fetch = (url, init) => globalThis.fetch(url, init), private readonly now: () => number = Date.now, private readonly book: BookReader = readBook) {}

  async answer(name: string, args: Args): Promise<McpToolResult> {
    const coin = choice(args.coin, 'coin', HOSTED_COINS, HOSTED_COINS[0]!), now = this.now(), keepMs = HOSTED_HOURS * HOUR;
    const snapshot = name === 'get_market_snapshot';
    const win = snapshot ? { from: now - 25 * HOUR, to: now } : name === 'get_coverage' ? { from: now - keepMs, to: now } : windowOf(args, { now: () => now, keepMs }, 24);
    const market = this.#market(coin), prices = snapshot || (name === 'get_series' && (args.metric === undefined || args.metric === '' || args.metric === 'price'));
    // `get_series` begins at a whole bar, before the window where that cuts one.
    const barMs = name === 'get_series' ? (typeof args.timeframe === 'string' && TIMEFRAMES[args.timeframe]) || HOUR : MINUTE, from = Math.floor(win.from / barMs) * barMs;
    const [hours] = await Promise.all([prices && !snapshot ? [] : this.#hours(market, from, win.to), prices ? this.#candles(market, from) : null, snapshot ? this.#book(market) : null]);
    return answerFrom(this.#data(market, hours, now, keepMs), name, args);
  }

  #market(coin: string): Market {
    let m = this.#markets.get(coin);
    if (!m) {
      const { symbol } = SINGLE_MARKETS[coin]!;
      this.#markets.set(coin, m = { coin, symbol, id: `hyperliquid:${symbol}-PERP`, hours: new Map(), latest: null, minutes: new Map(), from: Infinity, at: 0, book: null });
    }
    return m;
  }

  // ---- The site's recording ---------------------------------------------------------------------------------------------------------------

  /** A file of the history server, or null where it has none. Tried twice: one lost answer is no reason to leave a question open. */
  async #file(path: string): Promise<ArrayBuffer | null> {
    for (let tries = 0; ; tries++) {
      try {
        const answer = await this.fetch(HISTORY_BASE + path, { redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(READ_MS) });
        if (answer.status === 404) { await answer.body?.cancel(); return null; }
        if (!answer.ok) { await answer.body?.cancel(); throw new Error(String(answer.status)); }
        return await answer.arrayBuffer();
      } catch { if (tries) throw new AskError('the site\'s history server did not answer; try again in a minute'); }
    }
  }
  async #open(m: Market): Promise<number> {
    const now = this.now();
    if (m.latest && now < m.latest.until) return m.latest.open;
    const body = await this.#file(`${m.coin.toLowerCase()}/latest.json`);
    let open: unknown;
    try { open = body && (JSON.parse(new TextDecoder().decode(body)) as Partial<HistoryLatest>).open; } catch { /* not its list */ }
    if (typeof open !== 'number' || !Number.isSafeInteger(open) || open % HOUR !== 0) throw new AskError(`the site's history server has nothing of ${m.coin} now; try again in a minute`);
    m.latest = { open, until: now + FRESH_MS };
    return open;
  }
  /** The hours that overlap [from, to), read where they are not held; those past the window the server answers for are let go. */
  async #hours(m: Market, from: number, to: number): Promise<Hour[]> {
    const open = await this.#open(m), now = this.now(), first = open - HOSTED_HOURS * HOUR, wanted: number[] = [];
    for (const h of m.hours.keys()) if (h < first) m.hours.delete(h);
    for (let h = Math.max(first, Math.floor(from / HOUR) * HOUR); h <= open && h < to; h += HOUR) wanted.push(h);
    const missing = wanted.filter(h => !(now < (m.hours.get(h)?.until ?? 0)));
    await Promise.all(Array.from({ length: Math.min(AT_ONCE, missing.length) }, async () => {
      for (let h = missing.shift(); h !== undefined; h = missing.shift()) {
        const file = await this.#file(`${m.coin.toLowerCase()}/m1/${h}.bin`), read = file && decodeHour(file);
        if (file && read?.hour !== h) throw new AskError('the site\'s history server sent something that is not its data');
        m.hours.set(h, { hour: read ? this.#kept(m, read.rows) : null, until: h === open ? now + FRESH_MS : read ? Infinity : now + MISSING_MS });
      }
    }));
    return wanted.flatMap(h => m.hours.get(h)?.hour ?? []);
  }
  #kept(m: Market, rows: NonNullable<ReturnType<typeof decodeHour>>['rows']): Hour {
    const flow: Hour['flow'] = new Map(), sum = (a: Float32Array): number => a.reduce((s, x) => s + x, 0), last = (a?: Float32Array): number => { let p = 0; for (const x of a ?? []) if (x > 0) p = x; return p; };
    for (const r of rows.flow) if (r.inst === m.id) flow.set(r.t, [sum(r.buy), sum(r.sell), last(r.px)]);
    return { flow, coverage: rows.coverage.filter(r => r.inst === m.id && r.metric === 'trades'), prints: rows.prints.filter(p => p.id === m.id && p.usd >= ORDERS.floor),
      oi: rows.oi.filter(r => r.venue === 'hyperliquid').map(r => ({ base: oneSidedReading(r).base, observationTimestamp: r.t })) };
  }

  // ---- What is asked of Hyperliquid ---------------------------------------------------------------------------------------------------------

  /** The minute candles from `from` to now into `m.minutes`: only those since the last reading are asked for again. */
  async #candles(m: Market, from: number): Promise<void> {
    const now = this.now(), whole = from < m.from;
    if (!whole && now - m.at < FRESH_MS) return;
    const get = async (url: string, init?: RequestInit): Promise<unknown> => {
      const answer = await this.fetch(url, { ...init, signal: AbortSignal.timeout(READ_MS) });
      if (!answer.ok) throw new Error(String(answer.status));
      return answer.json();
    };
    let got: Candle[];
    try { got = await fetchCandles(m.id, MINUTE, whole ? from : m.at - 2 * MINUTE, now, get, { symbol: m.symbol, unit: 1 }, 12, { now }); } catch { throw new AskError('Hyperliquid did not answer for the price; try again in a minute'); }
    for (const c of got) m.minutes.set(c[0], c);
    for (const t of m.minutes.keys()) if (t < now - KEPT_MS) m.minutes.delete(t);
    m.from = Math.max(whole ? from : m.from, now - KEPT_MS);
    m.at = now;
  }
  async #book(m: Market): Promise<void> {
    if (m.book && this.now() - m.book.at < FRESH_MS && m.book.book) return;
    const book = await this.book(m.coin, m.symbol).catch(() => null);
    m.book = { book, at: this.now() };
  }

  // ---- The two, as the tools read them --------------------------------------------------------------------------------------------------------

  #data(m: Market, hours: readonly Hour[], now: number, keepMs: number): McpData {
    const stretches = hours.flatMap(h => h.coverage), last = stretches.reduce((t, r) => Math.max(t, r.to), 0), first = stretches.reduce((t, r) => Math.min(t, r.from), Infinity);
    const candles = (id: string, tfMs: number, from: number, to: number): Candle[] => id !== m.id ? [] : aggregateCandles([...m.minutes.values()].filter(c => c[0] + MINUTE > from && c[0] < to).sort((a, b) => a[0] - b[0])
      .map(([start, open, high, low, close, volume]) => ({ start, open, high, low, close, volume })), tfMs);
    const oiBars = (id: string, tfMs: number, from: number, to: number) => id !== m.id ? [] : aggregateOi(hours.flatMap(h => h.oi).filter(r => Number(r.observationTimestamp) >= from && Number(r.observationTimestamp) < to), tfMs);
    return {
      now: () => now, coin: m.coin, keepMs, hosted: { orders: ORDERS },
      markets: () => [{ id: m.id, kind: 'perp', live: now - last < 3 * MINUTE }],
      recordedMinutes: (_id, from, to) => coveredMs(union(stretches, from, to), from, to) / MINUTE,
      firstMinute: () => first < Infinity ? Math.max(Math.floor(first / MINUTE) * MINUTE, now - keepMs) : null,
      candleMarkets: () => [m.id], candles, candlesPaced: async (...asked) => candles(...asked),
      oiMarkets: () => [m.id], oiBars, oiBarsPaced: async (...asked) => oiBars(...asked),
      flowMinutes: (ids, from, to) => {
        const t0 = Math.floor(from / MINUTE) * MINUTE, n = Math.max(0, Math.ceil((to - t0) / MINUTE)), column = () => new Float32Array(n);
        const s = { id: m.id, t0, buy: column(), sell: column(), px: column(), lo: column(), hi: column() };
        for (const h of hours) for (const [t, [buy, sell, px]] of h.flow) { const i = (t - t0) / MINUTE; if (i >= 0 && i < n) { s.buy[i] = buy; s.sell[i] = sell; s.px[i] = px; } }
        return { from, to, instruments: ids.includes(m.id) ? [s] : [] };
      },
      liquidations: async () => [],
      prints: async (from, to, minUsd, limit) => largestPrints(hours.flatMap(h => h.prints).filter(p => p.t >= from && p.t < to && p.usd >= minUsd), limit),
      books: () => m.book?.book ? [m.book.book] : [],
    };
  }
}
