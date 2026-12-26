import { DAY, dayAt, type Days } from './candles.ts';

/**
 * The Compass's file as the levels service answers it to a member (`/v1/plus/btc/compass.json`), read and laid on the chart's days. How a reading
 * is made is not in this page, nor in its file: the service works it out and hands over what is drawn. A day's reading is its close over a balance
 * price: 1 is balance, 0.5 half of it. Six fixed levels part the readings into seven zones; four signals each mark a finished day on which the
 * reading entered one of the outer zones. Pure; tests/macro-compass.test.mts.
 */
export type Zone = 0 | 1 | 2 | 3 | 4 | 5 | 6;
/** The signals in the file's order. The zone each is an entry into, and whether that is a low one. */
export const SIGNALS = ['value', 'deep', 'risk', 'extreme'] as const;
export type Signal = (typeof SIGNALS)[number];
export const ENTERS: Readonly<Record<Signal, Zone>> = { value: 1, deep: 0, risk: 5, extreme: 6 };
export const isLow = (s: Signal): boolean => s === 'value' || s === 'deep';
/** The first day the direction turned after a signal: up after a Value one, down after a Risk one. */
export type Turned = 'up' | 'down';
export type Direction = 'rising' | 'falling' | 'turning';
/**
 * What a signal can do after a day's close: the next entry gives it; it was given and the reading is in its zone still; it was given and the reading
 * has left the zone, not far enough for another; or the zone was entered without giving it.
 */
export type Standing = 'ready' | 'active' | 'resetting' | 'inside';

export interface CompassMark { readonly at: number; readonly kind: Signal | Turned }
export interface Tonight {
  /** The start of the day it is about: the first without a finished close. */
  readonly at: number;
  /** The closes at which the zones meet that night, from the lowest, and the one that is balance itself. */
  readonly edges: readonly number[]; readonly balance: number;
  /** By signal: the close it would come at (under it a low one, over it a high one) and the close that lets it come again; null where there is none. */
  readonly gives: readonly (number | null)[]; readonly again: readonly (number | null)[];
  /** A close over the first leaves the direction rising, one under the second falling. */
  readonly rising: number; readonly falling: number;
  /** Readings at closes `step` (natural log) apart, the first at `from`. */
  readonly from: number; readonly step: number; readonly reading: readonly number[];
}
/** Readings of prices to come: `reading[d][p]` at `days[d]` days after the last finished one and a price `prices[p]`, had it gone there by equal shares a day. */
export interface Ahead { readonly price: number; readonly days: readonly number[]; readonly prices: readonly number[]; readonly reading: readonly (readonly number[])[] }
export interface CompassFile {
  /** The start of the first day with a reading and of the last finished one. */
  readonly from: number; readonly asOf: number;
  readonly levels: readonly number[];
  readonly reading: Float64Array; readonly balance: Float64Array;
  readonly direction: string;
  readonly marks: readonly CompassMark[];
  readonly standings: readonly { readonly at: number; readonly by: readonly Standing[] }[];
  /** Where the reading stood over the four years before a day, at these hundredths; the first place is the day `railsFrom`, the last the day under way. */
  readonly rails: readonly number[]; readonly railsFrom: number; readonly rail: readonly Float64Array[];
  /** The day the curve behind the balance was public in its present form, and the day the signals' rules were written. */
  readonly curveSince: number; readonly rulesSince: number;
  readonly tonight: Tonight; readonly ahead: Ahead;
}

const DIRECTION: Readonly<Record<string, Direction>> = { u: 'rising', d: 'falling', t: 'turning' };
const STANDING: Readonly<Record<string, Standing>> = { r: 'ready', a: 'active', w: 'resetting', i: 'inside' };
const TOLD = new Set<string>([...SIGNALS, 'up', 'down']);

const dayOf = (v: unknown): number | null => { if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null; const at = Date.parse(`${v}T00:00:00Z`); return Number.isFinite(at) ? at : null; };
const numbers = (v: unknown, n?: number): number[] | null => Array.isArray(v) && (n === undefined || v.length === n) && v.every(x => typeof x === 'number' && Number.isFinite(x)) ? v as number[] : null;
const rising = (a: readonly number[]): boolean => a.every((v, i) => v > 0 && (i === 0 || v > a[i - 1]!));
const prices = (v: unknown, n: number): (number | null)[] | null => Array.isArray(v) && v.length === n && v.every(x => x === null || (typeof x === 'number' && x > 0)) ? v as (number | null)[] : null;

/** The file, checked field by field; null where anything is not as it should be, so nothing half read is ever drawn. */
export function readCompass(raw: unknown): CompassFile | null {
  const j = raw as Record<string, unknown> | null; if (!j || typeof j !== 'object' || j.version !== 1 || j.coin !== 'BTC') return null;
  const from = dayOf(j.from), asOf = dayOf(j.asOf); if (from === null || asOf === null || asOf < from) return null;
  const n = (asOf - from) / DAY + 1, levels = numbers(j.levels, 6), reading = numbers(j.reading, n), balance = numbers(j.balance, n);
  if (!levels || !rising(levels) || !reading?.every(v => v > 0) || !balance?.every(v => v > 0)) return null;
  const { direction } = j; if (typeof direction !== 'string' || direction.length !== n || /[^udt]/.test(direction)) return null;
  const place = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) < n;
  if (!Array.isArray(j.marks) || !j.marks.every(m => Array.isArray(m) && place(m[0]) && TOLD.has(m[1]))) return null;
  if (!Array.isArray(j.standings) || !j.standings.every(s => Array.isArray(s) && place(s[0]) && typeof s[1] === 'string' && /^[rawi]{4}$/.test(s[1]))) return null;
  const rails = numbers(j.rails), railsFrom = j.railsFrom, rail = Array.isArray(j.rail) ? j.rail : null;
  if (!rails || !Number.isInteger(railsFrom) || !rail || rail.length !== rails.length) return null;
  const long = Math.max(0, n + 1 - (railsFrom as number)), railed = rail.map(r => numbers(r, long)); if (railed.some(r => r === null)) return null;
  const known = j.known as Record<string, unknown> | null, curveSince = dayOf(known?.curve), rulesSince = dayOf(known?.rules); if (curveSince === null || rulesSince === null) return null;
  const tonight = readTonight(j.tonight), ahead = readAhead(j.ahead); if (!tonight || tonight.at !== asOf + DAY || !ahead) return null;
  const share = (a: readonly number[]): Float64Array => Float64Array.from(a, v => v / 10_000);
  return {
    from, asOf, levels, reading: share(reading), balance: Float64Array.from(balance), direction,
    marks: (j.marks as [number, Signal | Turned][]).map(([i, kind]) => ({ at: from + i * DAY, kind })),
    standings: (j.standings as [number, string][]).map(([i, by]) => ({ at: from + i * DAY, by: [...by].map(c => STANDING[c]!) })),
    rails, railsFrom: from + (railsFrom as number) * DAY, rail: railed.map(r => share(r!)), curveSince, rulesSince, tonight, ahead,
  };
}
function readTonight(raw: unknown): Tonight | null {
  const j = raw as Record<string, unknown> | null, at = dayOf(j?.day), edges = numbers(j?.edges, 6), gives = prices(j?.gives, 4), again = prices(j?.again, 4), reading = numbers(j?.reading);
  const [balance, up, down, from, step] = [j?.balance, j?.rising, j?.falling, j?.from, j?.step];
  if (at === null || !edges || !rising(edges) || !gives || !again || !reading || reading.length < 2 || !rising(reading)) return null;
  for (const v of [balance, up, down, from, step]) if (typeof v !== 'number' || !(v > 0)) return null;
  return { at, edges, balance: balance as number, gives, again, rising: up as number, falling: down as number, from: from as number, step: step as number, reading };
}
function readAhead(raw: unknown): Ahead | null {
  const j = raw as Record<string, unknown> | null, price = j?.price, days = numbers(j?.days), across = numbers(j?.prices), rows = Array.isArray(j?.reading) ? j.reading : null;
  if (typeof price !== 'number' || !(price > 0) || !days?.length || !rising(days) || !across || across.length < 2 || !rising(across) || rows?.length !== days.length) return null;
  const reading = rows.map(r => numbers(r, across.length)); return reading.every(r => r !== null && rising(r)) ? { price, days, prices: across, reading: reading as number[][] } : null;
}

// ---- readings and prices ---------------------------------------------------------------------------------------------------------------

/** The zone a reading is in: 0 the lowest, 6 the highest. */
export function zoneOf(m: number, levels: readonly number[]): Zone { let z = 0; while (z < levels.length && m > levels[z]!) z++; return z as Zone; }

/** A value between two of a table's places by a straight line in logarithms; outside it the last stretch goes on. */
function between(xs: readonly number[], ys: readonly number[], x: number): number {
  let k = 1; while (k < xs.length - 1 && x > xs[k]!) k++;
  const a = Math.log(xs[k - 1]!), b = Math.log(xs[k]!), u = Math.log(ys[k - 1]!), v = Math.log(ys[k]!);
  return Math.exp(u + (v - u) * (Math.log(x) - a) / (b - a));
}
const closesOf = (t: Tonight): number[] => t.reading.map((_, i) => t.from * Math.exp(t.step * i));
/** What a close at `price` would read tonight, and the close that would read `m`. */
export const readingTonight = (t: Tonight, price: number): number => between(closesOf(t), t.reading, price);
export const priceTonight = (t: Tonight, m: number): number => between(t.reading, closesOf(t), m);

/** What a close at `price` would read `days` days after the last finished one, had the price gone there by equal shares a day; NaN past the table's end. */
export function readingAhead(a: Ahead, days: number, price: number): number {
  const last = a.days.length - 1; if (!(days >= a.days[0]!) || days > a.days[last]! || !(price > 0)) return NaN;
  let d = 1; while (d < last && days > a.days[d]!) d++;
  const x0 = a.days[d - 1]!, x1 = a.days[d]!, m0 = Math.log(between(a.prices, a.reading[d - 1]!, price)), m1 = Math.log(between(a.prices, a.reading[d]!, price));
  return Math.exp(m0 + (m1 - m0) * (days - x0) / (x1 - x0));
}
/** The price that would read `m` that many days on. */
export function priceAhead(a: Ahead, days: number, m: number): number {
  const last = a.days.length - 1; if (!(days >= a.days[0]!) || days > a.days[last]!) return NaN;
  let d = 1; while (d < last && days > a.days[d]!) d++;
  const x0 = a.days[d - 1]!, x1 = a.days[d]!, p0 = Math.log(between(a.reading[d - 1]!, a.prices, m)), p1 = Math.log(between(a.reading[d]!, a.prices, m));
  return Math.exp(p0 + (p1 - p0) * (days - x0) / (x1 - x0));
}

// ---- on the chart's days ---------------------------------------------------------------------------------------------------------------

/** Days after the last finished one of the file for which a reading is still told, from the price they closed at: a file so late says so itself. */
export const CARRY_DAYS = 21;

/** The Compass on the days of the chart: NaN where it has none. */
export interface Compass {
  readonly file: CompassFile; readonly days: Days;
  readonly reading: Float64Array; readonly balance: Float64Array;
  /** The place of the last finished day of the file among the chart's days, and of the last day with a reading. */
  readonly asOf: number; readonly last: number;
  readonly marks: readonly { readonly day: number; readonly kind: Signal | Turned; readonly known: boolean }[];
  /** The places of the two dates it was made known. */
  readonly curveSince: number; readonly rulesSince: number;
}
/**
 * Lay the file on the chart's days. The days after the file's last finished one read what their price says: the first of them exactly (tonight's
 * table), the few after it as if the price had gone there by equal shares, which is off by no more than some thousandths.
 */
export function compassOn(file: CompassFile, days: Days): Compass {
  const reading = new Float64Array(days.n).fill(NaN), balance = new Float64Array(days.n).fill(NaN), shift = dayAt(days, file.from), asOf = dayAt(days, file.asOf);
  for (let i = 0; i < file.reading.length; i++) { const d = i + shift; if (d >= 0 && d < days.n) { reading[d] = file.reading[i]!; balance[d] = file.balance[i]!; } }
  let last = Math.min(asOf, days.n - 1);
  for (let d = Math.max(0, asOf + 1); d < days.n && d - asOf <= CARRY_DAYS; d++) {
    const price = days.c[d]!, m = d === asOf + 1 ? readingTonight(file.tonight, price) : readingAhead(file.ahead, d - asOf, price);
    if (m > 0) { reading[d] = m; balance[d] = price / m; last = d; }
  }
  const marks = file.marks.map(m => ({ day: dayAt(days, m.at), kind: m.kind, known: m.at >= file.rulesSince })).filter(m => m.day >= 0 && m.day < days.n);
  return { file, days, reading, balance, asOf, last, marks, curveSince: dayAt(days, file.curveSince), rulesSince: dayAt(days, file.rulesSince) };
}

/** The day whose reading is told for a day of the chart: that one, or the last with a reading; -1 before the first. */
export function toldDay(c: Compass, day: number): number { const d = Math.min(day, c.last); return d >= 0 && c.reading[d]! > 0 ? d : -1; }
/** Whether a day's close is not the last word on it: the day under way, and those the file does not know yet. */
export const openDay = (c: Compass, day: number): boolean => day > c.asOf;
export function directionOn(c: Compass, day: number): Direction | null {
  if (day > c.asOf) {
    // The day under way turns by its price; what comes after it nobody has worked out.
    const { tonight } = c.file, p = c.days.c[day]!; return day !== c.asOf + 1 ? null : p > tonight.rising ? 'rising' : p < tonight.falling ? 'falling' : 'turning';
  }
  return DIRECTION[c.file.direction[day - dayAt(c.days, c.file.from)] ?? ''] ?? null;
}
/** How the signals stood after the close of a day (a day the file does not know yet: after the last it does), and the day each was last given. */
export function standingsOn(c: Compass, day: number): { readonly by: readonly Standing[]; readonly given: readonly number[] } {
  const at = c.days.from + Math.min(day, c.asOf) * DAY, given = [-1, -1, -1, -1]; let by: readonly Standing[] = ['ready', 'ready', 'ready', 'ready'];
  for (const s of c.file.standings) { if (s.at > at) break; by = s.by; }
  for (const m of c.marks) { if (m.day > day) break; const k = SIGNALS.indexOf(m.kind as Signal); if (k >= 0) given[k] = m.day; }
  return { by, given };
}
/** How long the reading had been in its zone on a day, with that day. */
export function stayOn(c: Compass, day: number): { zone: Zone; days: number } | null {
  if (!(c.reading[day]! > 0)) return null;
  const { levels } = c.file, zone = zoneOf(c.reading[day]!, levels); let d = day; while (d > 0 && c.reading[d - 1]! > 0 && zoneOf(c.reading[d - 1]!, levels) === zone) d--;
  return { zone, days: day - d + 1 };
}
/**
 * What came of a signal's level: the day it was given on, how many days the reading then spent past that level before the next signal of its kind (a short way
 * back over it, which gives no new one, ends nothing and is not counted), and whether that is over.
 */
export interface Stay { readonly day: number; readonly days: number; readonly over: boolean }
/** Every stay past a signal's level, the oldest first. Those before one of them were over by its day, so they are what could be known on it. */
export function staysOf(c: Compass, s: Signal): Stay[] {
  const { levels } = c.file, past = (d: number): boolean => { const m = c.reading[d]!; if (!(m > 0)) return false; const z = zoneOf(m, levels); return isLow(s) ? z <= ENTERS[s] : z >= ENTERS[s]; }, own = c.marks.filter(m => m.kind === s);
  return own.map((m, i) => { const next = own[i + 1], end = next ? next.day : c.last + 1; let days = 0; for (let d = m.day; d < end; d++) if (past(d)) days++; return { day: m.day, days, over: !!next || !past(c.last) }; });
}
/** The prices at which the zones met on a day: tonight's for the day under way, else the day's balance at each level. */
export function edgesOn(c: Compass, day: number): readonly number[] | null {
  if (day === c.asOf + 1) return c.file.tonight.edges;
  const b = c.balance[day]!; return b > 0 ? c.file.levels.map(m => m * b) : null;
}
/** The rails' prices over the chart's days, the lowest first. */
export function railsOn(c: Compass): Float64Array[] {
  const shift = dayAt(c.days, c.file.railsFrom);
  return c.file.rail.map(r => { const out = new Float64Array(c.days.n).fill(NaN); for (let i = 0; i < r.length; i++) { const d = i + shift; if (d >= 0 && d < out.length) out[d] = r[i]! * c.balance[d]!; } return out; });
}

/** The highest and the lowest reading of each stretch between `cuts` (moments), as far as the days go: how far it still went each time. */
export interface Crest { readonly day: number; readonly m: number; readonly high: boolean }
export function crestsOf(c: Compass, cuts: readonly number[]): Crest[] {
  const ends = [0, ...cuts.map(t => dayAt(c.days, t)), c.last + 1], out: Crest[] = [];
  for (let k = 0; k + 1 < ends.length; k++) {
    let hi = -1, lo = -1;
    for (let d = Math.max(0, ends[k]!); d < Math.min(ends[k + 1]!, c.last + 1); d++) { const m = c.reading[d]!; if (!(m > 0)) continue; if (hi < 0 || m > c.reading[hi]!) hi = d; if (lo < 0 || m < c.reading[lo]!) lo = d; }
    for (const d of [hi, lo]) if (d >= 0) out.push({ day: d, m: c.reading[d]!, high: d === hi });
  }
  return out;
}
/** By zone: the last day up to `day` on which the reading was in it; -1 where it never was. */
export function lastIn(c: Compass, day: number): number[] {
  const out = new Array<number>(7).fill(-1); for (let d = Math.min(day, c.last), left = 7; d >= 0 && left > 0; d--) { const m = c.reading[d]!, z = m > 0 ? zoneOf(m, c.file.levels) : -1; if (z >= 0 && out[z]! < 0) { out[z] = d; left--; } } return out;
}
/** By signal: the stretches of days in which it could not come anew, from the one it was given on to the one it was let go of; the last may hold still. */
export function heldOf(c: Compass): readonly (readonly (readonly [number, number])[])[] {
  const out = SIGNALS.map((): [number, number][] => []), open = SIGNALS.map(() => -1);
  for (const s of c.file.standings) { const d = dayAt(c.days, s.at); if (d > c.last) break; s.by.forEach((q, k) => { if (q !== 'ready') { if (open[k]! < 0) open[k] = d; } else if (open[k]! >= 0) { out[k]!.push([open[k]!, d]); open[k] = -1; } }); }
  open.forEach((d, k) => { if (d >= 0) out[k]!.push([d, c.last]); }); return out;
}
/** The signal a day's reading stands in: the last one given that holds after that day's close, if its rule was written by then. */
export function holdingOn(c: Compass, day: number): Compass['marks'][number] | null {
  const { by } = standingsOn(c, day); let best: Compass['marks'][number] | null = null; for (const m of c.marks) { if (m.day > day) break; const k = SIGNALS.indexOf(m.kind as Signal); if (k >= 0 && by[k] === 'active' && m.known) best = m; } return best;
}

/** A place on the way to a price of a day to come, by equal growth a day: the days after the last finished one, the price then and what it would read. */
export interface Step { readonly days: number; readonly price: number; readonly m: number }
/** The way there from the price now; one place alone for a price of today. Empty where the file does not reach, or the chart ends on a day of the past. */
export function wayTo(c: Compass, days: number, price: number, steps = 72): Step[] {
  const from = firstAhead(c), start = c.days.c[c.last]!, most = c.file.ahead.days[c.file.ahead.days.length - 1]!; if (c.last < c.asOf || !(price > 0) || !(days <= most)) return [];
  if (days <= from + 0.5) return [stepAt(c, from, price)]; return Array.from({ length: steps + 1 }, (_, k) => stepAt(c, from + (days - from) * k / steps, start * (price / start) ** (k / steps)));
}
/** One day of that way. */
export function dayOnWay(c: Compass, days: number, price: number, day: number): Step { const from = firstAhead(c), start = c.days.c[c.last]!; return stepAt(c, day, start * (price / start) ** Math.max(0, Math.min(1, (day - from) / Math.max(1, days - from)))); }
const firstAhead = (c: Compass): number => Math.max(1, c.last - c.asOf), stepAt = (c: Compass, days: number, price: number): Step => ({ days, price, m: days <= 1 ? readingTonight(c.file.tonight, price) : readingAhead(c.file.ahead, days, price) });
/** The prices at which the zones would meet that many days on, for a price that went there straight. */
export function edgesAhead(c: Compass, days: number): readonly number[] { return days <= 1 ? c.file.tonight.edges : c.file.levels.map(m => priceAhead(c.file.ahead, days, m)); }
/** By signal: the close today it would come at, and the one that lets it come again. Tonight's own where the file knows yesterday; else the prices with the same readings that many days on. */
export function doorsToday(c: Compass): { readonly gives: readonly (number | null)[]; readonly again: readonly (number | null)[] } {
  const { tonight, ahead } = c.file, days = Math.max(1, c.last - c.asOf); if (days === 1) return tonight;
  const then = (q: number | null): number | null => q === null ? null : priceAhead(ahead, days, readingTonight(tonight, q)); return { gives: tonight.gives.map(then), again: tonight.again.map(then) };
}
/** What a close today would do beyond its reading: the signal it gives, or the one it lets come again. */
export function closeDoes(c: Compass, price: number): { readonly gives: Signal[]; readonly frees: Signal[] } {
  const { gives, again } = doorsToday(c), past = (s: Signal, q: number | null, low: boolean): boolean => q !== null && (isLow(s) === low ? price < q : price > q);
  return { gives: SIGNALS.filter((s, i) => past(s, gives[i]!, true)), frees: SIGNALS.filter((s, i) => past(s, again[i]!, false)) };
}

/** What followed a signal within a year: the change after it (`over`: the year is; else up to now), and the close furthest the other way in between, with the days until it. */
export interface Followed { readonly price: number; readonly change: number; readonly over: boolean; readonly far: number; readonly farDays: number }
export function followedBy(days: Days, day: number, low: boolean): Followed {
  const price = days.c[day]!, over = day + 365 < days.n, end = over ? day + 365 : days.n - 1; let far = day;
  for (let d = day; d <= end; d++) if (low ? days.c[d]! < days.c[far]! : days.c[d]! > days.c[far]!) far = d;
  return { price, change: days.c[end]! / price - 1, over, far: days.c[far]! / price - 1, farDays: far - day };
}
