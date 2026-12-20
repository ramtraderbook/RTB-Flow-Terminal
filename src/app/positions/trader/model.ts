/**
 * The trader card's facts (card.ts draws them), pure and checked at the boundary: who holds a followed position, what of theirs the levels
 * service followed (its `positions-trader/…` answer, hlm-levels `server.rs`), and what Hyperliquid says of the account now (its public info API:
 * `clearinghouseState`, `portfolio`). Research_Results/notes/trader-card-2026-12-18.md holds the design and why each part is as it is.
 *
 * Wallet addresses are public on Hyperliquid and shown in the clear (Karl, 2026-12-18). Nothing here sums a trader's profit over positions or
 * gives a win rate: our closes are estimates between two checks, so each row carries its own ≈ and no total claims more than one.
 */
import { closedAt, dayStartOf, type Life } from '../format.ts';
import { lifeOf, parseDays, rowOf, type LifeRows } from '../lives.ts';

const FORMAT = 1;
/** The most positions an answer lists (the service keeps the newest 2,000 and the one asked about). */
const MOST_LIVES = 2_001;
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
/** A figure Hyperliquid sends as text ("12.5"), or a number; NaN for anything else (never 0 for no answer). */
const num = (v: unknown): number => typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
const ADDRESS = /^0x[0-9a-f]{40}$/;
/** The most days an answer names in `more` or `unread` (the service keeps a year and a half of days), Hyperliquid's positions an account holds
 * (it lists a few hundred coins), and points of a profit curve (its all-time curve has a few hundred): an answer past these is not one (Neon, 2026-12-18). */
const MOST_DAYS = 550, MOST_POSITIONS = 1_000, MOST_POINTS = 20_000;

/** A followed position by its day (UTC, `YYYY-MM-DD`) and its number that day: what a circle is asked about. */
export interface LifeKey { day: string; id: number }
export const lifeKey = (k: LifeKey): string => `${k.day}|${k.id}`;
/** A live-trades position by its id (`LivePosition.id`), kept apart from check-row keys (`YYYY-MM-DD|<id>`). */
export const liveKey = (id: number): string => `live:${id}`;

/** The service's answer. `address`: null where the position's wallet was not recorded. `more`: older days whose files the page reads itself. */
export interface TraderAnswer {
  address: string | null; lives: readonly LifeKey[]; total: number;
  days: ReadonlyMap<string, LifeRows>; more: readonly string[]; unread: readonly string[];
}
export function parseTrader(body: unknown): TraderAnswer | null {
  if (!isObject(body) || body.v !== FORMAT || body.coin !== 'BTC' || !Array.isArray(body.lives) || body.lives.length > MOST_LIVES) return null;
  const address = body.address === null ? null : typeof body.address === 'string' && ADDRESS.test(body.address) ? body.address : undefined;
  if (address === undefined) return null;
  const lives: LifeKey[] = [], seen = new Set<string>();
  for (const l of body.lives) {
    if (!Array.isArray(l) || dayStartOf(l[0]) === null || !finite(l[1]) || !Number.isInteger(l[1]) || l[1] < 0) return null;
    const key = { day: l[0] as string, id: l[1] };
    // A position named twice is listed once.
    if (!seen.has(lifeKey(key))) { seen.add(lifeKey(key)); lives.push(key); }
  }
  const days = parseDays(body);
  // Days in order, each once.
  const list = (v: unknown): string[] | null => Array.isArray(v) && v.length <= MOST_DAYS && v.every(d => dayStartOf(d) !== null) ? [...new Set(v as string[])].sort() : null;
  const more = list(body.more ?? []), unread = list(body.unread ?? []);
  if (!days || !more || !unread) return null;
  const total = finite(body.total) && Number.isInteger(body.total) && body.total >= lives.length ? body.total : lives.length;
  return { address, lives, total, days, more, unread };
}

/** A row of the BTC record: a followed position, and the place it is read from (`rows`, `i`: its group and account size), or none where no file holds it yet. */
export interface RecordRow { key: LifeKey; life: Life | null; rows: LifeRows | null; i: number }
/**
 * Why a row has no position (card.ts says it): `small`, its day's file is read and does not hold it (closed under the files' floor); `reading`, its
 * day is being read; `unread`, its day could not be read; `older`, its day is past what a card reads, or is the day under way and the page does not
 * hold that file.
 */
export type Missing = 'small' | 'reading' | 'unread' | 'older';
export function missingWhy(day: string, answer: TraderAnswer, files: ReadonlyMap<string, unknown>, reading: ReadonlySet<string>, failed: ReadonlySet<string>, held: (day: string) => boolean): Missing {
  // The day's file is read (the answer's, one the card read, or one the page holds for the map) and does not hold it.
  if (answer.days.has(day) || files.has(day) || held(day)) return 'small';
  if (answer.unread.includes(day) || failed.has(day)) return 'unread';
  return reading.has(day) ? 'reading' : 'older';
}
/**
 * The record, newest first: each listed position as the page holds it (`held`: what changed since and today's file, fresher than the answer), else as
 * the answer's rows or an older day's file read since (`files`), else with no row (a position closed under the files' floor, or a day not read yet).
 */
export function recordRows(answer: TraderAnswer, held: (k: LifeKey) => { life: Life; rows: LifeRows; i: number } | null, files: ReadonlyMap<string, { rows: LifeRows; asOf: number }>): RecordRow[] {
  const byId = (rows: LifeRows | undefined, id: number): number => rows ? rowOf(rows, id) : -1;
  const out = answer.lives.map((key): RecordRow => {
    const own = held(key);
    if (own) return { key, ...own };
    const rows = answer.days.get(key.day), i = byId(rows, key.id);
    if (rows && i >= 0) return { key, life: lifeOf(rows, i, dayStartOf(key.day)! + 86_400_000), rows, i };
    const file = files.get(key.day), j = byId(file?.rows, key.id);
    return file && j >= 0 ? { key, life: lifeOf(file.rows, j, file.asOf), rows: file.rows, i: j } : { key, life: null, rows: null, i: -1 };
  });
  return out.sort((a, b) => (b.life?.t ?? dayStartOf(b.key.day)!) - (a.life?.t ?? dayStartOf(a.key.day)!) || b.key.id - a.key.id);
}

/** What a closed position made at the price it was found closed at, in dollars (≈: it closed somewhere between two checks); null while it is open. */
export function closeProfit(life: Life): number | null {
  if (!life.end || life.end.price === null || !(life.end.price > 0)) return null;
  return life.side * life.coins * (life.end.price - life.entry);
}
/**
 * The range a closed position's profit lies in, by the prices traded between the two checks it closed between (`lo`, `hi`: the lowest and highest
 * there): what "≈" stands for. Null while it is open or the prices are not known.
 */
export function closeRange(life: Life, lo: number, hi: number): { from: number; to: number } | null {
  if (!life.end || !(lo > 0) || !(hi >= lo)) return null;
  const a = life.side * life.coins * (lo - life.entry), b = life.side * life.coins * (hi - life.entry);
  return { from: Math.min(a, b), to: Math.max(a, b) };
}
/** When a closed position closed: between two checks, `closedAt` its middle where they are near enough to say so. */
export const closeMoment = (life: Life): number | null => closedAt(life);

/** A position Hyperliquid holds open now. `usd`: its value at the mark; `pnl`: unrealized; `liq`: null where it has none. */
export interface OpenPosition { coin: string; side: 1 | -1; size: number; usd: number; entry: number; pnl: number; leverage: number; cross: boolean; liq: number | null }
export interface Account { equity: number; positions: OpenPosition[]; at: number }
/** `clearinghouseState`'s answer, or null for anything that is not one (an error sent as JSON, a changed shape). */
export function parseAccount(body: unknown, at: number): Account | null {
  if (!isObject(body) || !isObject(body.marginSummary) || !Array.isArray(body.assetPositions)) return null;
  const equity = num(body.marginSummary.accountValue);
  if (!Number.isFinite(equity)) return null;
  const positions: OpenPosition[] = [];
  if (body.assetPositions.length > MOST_POSITIONS) return null;
  for (const a of body.assetPositions) {
    const p = isObject(a) && isObject(a.position) ? a.position : null;
    if (!p || typeof p.coin !== 'string' || !p.coin || p.coin.length > 24) continue;
    const szi = num(p.szi), usd = num(p.positionValue), entry = num(p.entryPx), pnl = num(p.unrealizedPnl), lev = isObject(p.leverage) ? p.leverage : {}, liq = num(p.liquidationPx);
    if (!Number.isFinite(szi) || szi === 0 || !Number.isFinite(usd) || !Number.isFinite(entry) || !Number.isFinite(pnl)) continue;
    // Dust (worth under a dollar) is left out: it read as "$0" rows, counted as coins held, with liquidation prices that mean nothing.
    if (Math.abs(usd) < 1) continue;
    // A liquidation price is shown only where it is near the market, the position's value over its size (Hyperliquid gives a cross position's far off it).
    const mark = Math.abs(usd / szi), near = Number.isFinite(liq) && liq > 0 && liq < mark * 20 && liq > mark / 20;
    positions.push({ coin: p.coin, side: szi > 0 ? 1 : -1, size: Math.abs(szi), usd: Math.abs(usd), entry, pnl, leverage: num(lev.value), cross: lev.type !== 'isolated', liq: near ? liq : null });
  }
  positions.sort((a, b) => b.usd - a.usd);
  return { equity, positions, at };
}

/** Which way an account leans over all its open positions: both sides and the leading one, never one figure alone. */
export function stance(positions: readonly OpenPosition[]): { long: number; short: number; net: number; coins: number } {
  let long = 0, short = 0;
  for (const p of positions) if (p.side > 0) long += p.usd; else short += p.usd;
  return { long, short, net: long - short, coins: new Set(positions.map(p => p.coin)).size };
}

/**
 * A profit curve: times and the profit at each (dollars), oldest first; `e`, where the answer has it, the account's perp equity at the same
 * moments (`accountValueHistory`, matched by time; null at a moment it has no value for: never borrowed from another).
 */
export interface Curve { t: readonly number[]; v: readonly number[]; e?: readonly (number | null)[] }
export type CurveSpan = 'all' | 'month' | 'week';
const SPANS: Record<CurveSpan, string> = { all: 'perpAllTime', month: 'perpMonth', week: 'perpWeek' };
/** `portfolio`'s perpetuals' profit curves, all-time, month and week; null for anything that is not one. A span with no points is left out. */
export function parsePortfolio(body: unknown): Partial<Record<CurveSpan, Curve>> | null {
  // Hyperliquid names eight spans: an answer with many more is not one (Neon, 2026-12-18).
  if (!Array.isArray(body) || body.length > 64) return null;
  const out: Partial<Record<CurveSpan, Curve>> = {};
  const named = new Map<string, unknown>();
  for (const e of body) if (Array.isArray(e) && typeof e[0] === 'string') named.set(e[0], e[1]);
  if (!named.size) return null;
  for (const span of ['all', 'month', 'week'] as const) {
    const at = named.get(SPANS[span]), history = isObject(at) && Array.isArray(at.pnlHistory) ? at.pnlHistory : null;
    if (!history || history.length > MOST_POINTS) continue;
    const t: number[] = [], v: number[] = [];
    for (const point of history) {
      const time = Array.isArray(point) ? num(point[0]) : NaN, value = Array.isArray(point) ? num(point[1]) : NaN;
      if (Number.isFinite(time) && Number.isFinite(value) && (!t.length || time > t[t.length - 1]!)) { t.push(time); v.push(value); }
    }
    if (!t.length) continue;
    const values = isObject(at) && Array.isArray(at.accountValueHistory) && at.accountValueHistory.length <= MOST_POINTS ? at.accountValueHistory : null, held = new Map<number, number>();
    if (values) for (const point of values) { const time = Array.isArray(point) ? num(point[0]) : NaN, value = Array.isArray(point) ? num(point[1]) : NaN; if (Number.isFinite(time) && Number.isFinite(value)) held.set(time, value); }
    out[span] = held.size ? { t, v, e: t.map(time => held.get(time) ?? null) } : { t, v };
  }
  return out;
}
/** The point of `c` nearest the moment `at` (the first of two as near): -1 for an empty curve. */
export function curvePoint(c: Curve, at: number): number {
  const n = c.t.length;
  if (!n) return -1;
  let lo = 0, hi = n - 1;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (c.t[mid]! < at) lo = mid + 1; else hi = mid; }
  return lo > 0 && at - c.t[lo - 1]! <= c.t[lo]! - at ? lo - 1 : lo;
}
/** How far point `i` stands under the highest profit of the curve up to it (0 or less), and that high's point. */
export function fromHigh(c: Curve, i: number): { drop: number; at: number } {
  let at = 0;
  for (let k = 1; k <= i; k++) if (c.v[k]! > c.v[at]!) at = k;
  return { drop: Math.min(0, c.v[i]! - c.v[at]!), at };
}
/** The all-time perpetuals' profit: the newest point of the all-time curve, null where there is none. */
export const allTimePnl = (curves: Partial<Record<CurveSpan, Curve>>): number | null => { const c = curves.all; return c && c.v.length ? c.v[c.v.length - 1]! : null; };

/** The address as the card's title shows it: its start and end (the whole one is in its tip and is what is copied). */
export const shortAddress = (a: string): string => `${a.slice(0, 6)}…${a.slice(-4)}`;
