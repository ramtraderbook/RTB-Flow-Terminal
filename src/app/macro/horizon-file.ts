import { DAY } from './candles.ts';

/**
 * Horizon's file as the levels service answers it to a member (`/v1/plus/btc/horizon.json`): the range the price could move in over the next two
 * years, made after a day's close. Five lines, a price for every fifth day to come: of a hundred, so many are meant to end under each. How they are worked
 * out is not in this page, nor in its file: the service hands over what is drawn, and with it what was measured of such ranges before, so that no
 * range is ever shown without how often its like held. Pure; tests/macro-horizon.test.mts.
 */
const STEP = 5;
/** How far one reaches, in days: two years. Those made before 2026-12-25 reach one, and are read as they are. */
export const FAR = 730, REACHES: readonly number[] = [FAR, 365];
/** How much there was to go by: at `thin` the outer range is left out, at `none` there are no lines at all. */
export const TRUSTS = ['full', 'limited', 'thin', 'none'] as const;
export type Trust = (typeof TRUSTS)[number];
/** The lines from the lowest up: the share of a hundred meant to end under each. */
export const LINES = ['p10', 'p25', 'p50', 'p75', 'p90'] as const;
export type Line = (typeof LINES)[number];
const INNER: readonly Line[] = ['p25', 'p50', 'p75'];

/** How many of a hundred ended inside the outer range and inside the inner one, so many days after they were made. */
export interface RecordRow { readonly days: number; readonly wide: number; readonly narrow: number }
/** What was measured of the ranges made between two days, and what each of the two aims at. */
export interface HorizonRecord { readonly from: number; readonly to: number; readonly wide: number; readonly narrow: number; readonly rows: readonly RecordRow[] }
export interface HorizonFile {
  /** The end of the day it is made from, and that day's close. */
  readonly asOf: number; readonly close: number;
  readonly trust: Trust;
  readonly lines: Readonly<Partial<Record<Line, readonly number[]>>>;
  readonly record: HorizonRecord;
}
/** What it takes to draw one: a real range, or one made up to show what it is. */
export type Fan = Pick<HorizonFile, 'close' | 'lines'>;
/** How far it reaches, by its own lines. */
export const reachIn = (f: Fan): number => f.lines.p50 ? f.lines.p50.length * STEP : FAR;
/** The prices of the lines on one day; those a file leaves out are missing here too. */
export type Prices = Readonly<Partial<Record<Line, number>>>;

const isPrice = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;
const isShare = (v: unknown): v is number => typeof v === 'number' && v >= 0 && v <= 100;
const dayOf = (v: unknown): number | null => { if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null; const at = Date.parse(`${v}T00:00:00Z`); return Number.isFinite(at) ? at : null; };

/** The file, checked field by field; null where anything is not as it should be, so nothing half read is ever drawn. */
export function readHorizon(raw: unknown): HorizonFile | null {
  const j = raw as Record<string, unknown> | null; if (!j || typeof j !== 'object' || j.v !== 1 || j.step !== STEP) return null;
  const { asOf, close } = j, trust = j.trust as Trust, record = readRecord(j.record); if (typeof asOf !== 'number' || !(asOf > 0) || asOf % DAY !== 0 || !isPrice(close) || !TRUSTS.includes(trust) || !record) return null;
  const want = trust === 'none' ? [] : trust === 'thin' ? INNER : LINES; if (LINES.some(k => (j[k] !== undefined) !== want.includes(k))) return null;
  const all = want.map(k => j[k]), long = (all[0] as unknown[] | undefined)?.length; if (all.length && !REACHES.includes(STEP * (long ?? 0))) return null;
  if (!all.every((l): l is number[] => Array.isArray(l) && l.length === long && l.every(isPrice))) return null;
  // Rounded as they are sent, two of them may meet; they never cross.
  for (let k = 1; k < all.length; k++) if (!all[k]!.every((p, i) => p >= all[k - 1]![i]!)) return null;
  return { asOf, close, trust, lines: Object.fromEntries(want.map((k, i) => [k, all[i]!])), record };
}
function readRecord(raw: unknown): HorizonRecord | null {
  const j = raw as Record<string, unknown> | null, from = dayOf(j?.from), to = dayOf(j?.to), wide = j?.wide, narrow = j?.narrow, rows = Array.isArray(j?.rows) ? j.rows as Record<string, unknown>[] : [];
  if (from === null || to === null || to < from || !isShare(wide) || !isShare(narrow) || !rows.length) return null;
  if (!rows.every((r, i) => !!r && Number.isInteger(r.days) && (r.days as number) > (i ? rows[i - 1]!.days as number : 0) && (r.days as number) <= FAR && isShare(r.wide) && isShare(r.narrow))) return null;
  return { from, to, wide, narrow, rows: rows.map(r => ({ days: r.days as number, wide: r.wide as number, narrow: r.narrow as number })) };
}

// ---- on a day to come ------------------------------------------------------------------------------------------------------------------

/** The day it is made from: its start. */
export const madeOn = (f: HorizonFile): number => f.asOf - DAY;
/** The start of the day a close `n` days later falls on, and how many days after the close a day starts at `at`. */
export const dayAfter = (f: HorizonFile, n: number): number => f.asOf + (n - 1) * DAY;
export const daysAfter = (f: HorizonFile, at: number): number => (at - f.asOf) / DAY + 1;

/** A line's price so many days after the close: from there on, and between the days it is given for, straight in the logarithm of the price. */
function priceOn(l: readonly number[], close: number, n: number): number {
  const i = Math.min(l.length - 1, Math.max(0, Math.ceil(n / STEP) - 1)), a = i ? l[i - 1]! : close, b = l[i]!; return a * (b / a) ** (n / STEP - i);
}
/** The prices of its lines on a day, or null where it says nothing of it: before its close, past its reach, or without lines. */
export function pricesOn(f: Fan, n: number): Prices | null {
  if (!(n >= 0 && n <= reachIn(f)) || !f.lines.p50) return null; const out: Partial<Record<Line, number>> = {}; for (const k of LINES) { const l = f.lines[k]; if (l) out[k] = priceOn(l, f.close, n); } return out;
}
/** The two edges of the widest range there is, and which it is. */
export const widest = (f: Fan): { readonly lo: 'p10' | 'p25'; readonly hi: 'p75' | 'p90'; readonly of: 'wide' | 'narrow' } => f.lines.p10 ? { lo: 'p10', hi: 'p90', of: 'wide' } : { lo: 'p25', hi: 'p75', of: 'narrow' };
/** The days between two at which its lines bend, those two first and last; empty where it says nothing of them. */
export function bendsBetween(f: Fan, from: number, to: number): number[] {
  const a = Math.max(0, from), b = Math.min(reachIn(f), to); if (!(b > a)) return []; const out = [a]; for (let n = (Math.floor(a / STEP) + 1) * STEP; n < b; n += STEP) out.push(n); out.push(b); return out;
}
/** The lowest and the highest price of the widest range between two days after the close; null where none of it lies there. */
export function reachOf(f: HorizonFile, from: number, to: number): { readonly lo: number; readonly hi: number } | null {
  if (!f.lines.p50) return null; const { lo, hi } = widest(f); let low = Infinity, high = 0; for (const n of bendsBetween(f, from, to)) { const p = pricesOn(f, n)!; low = Math.min(low, p[lo]!); high = Math.max(high, p[hi]!); } return high > 0 ? { lo: low, hi: high } : null;
}

// ---- how often it held -----------------------------------------------------------------------------------------------------------------

/** How many of a hundred ended inside a range so many days on: all of them on the day itself, and between two days it was measured at evenly from one to the other. */
export function insideOn(r: HorizonRecord, of: 'wide' | 'narrow', n: number): number {
  let d = 0, v = 100; for (const q of r.rows) { if (n <= q.days) return v + (q[of] - v) * (n - d) / (q.days - d); d = q.days; v = q[of]; } return v;
}
/** So many short of its aim, of a hundred, and a range was too narrow. */
const SHORT = 5;
/** How the outer range held: at every distance, at none, near ones alone (as far as the day `to`), or now and then. */
export function heldAs(r: HorizonRecord): { readonly as: 'held' | 'never' | 'near' | 'mixed'; readonly to: number } {
  const good = r.rows.map(q => q.wide >= r.wide - SHORT), n = good.lastIndexOf(true) + 1; return { as: !n ? 'never' : good.slice(0, n).includes(false) ? 'mixed' : n === good.length ? 'held' : 'near', to: n ? r.rows[n - 1]!.days : 0 };
}
