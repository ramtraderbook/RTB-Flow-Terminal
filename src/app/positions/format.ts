/**
 * The PnL positions' files as the levels service serves them (hlm-levels `positions.rs`, 2026-12-02; its README, "The positions pane"),
 * checked at the boundary: every route answers a pass of Plus's level alone (`ent` 10 or more), `private, no-store`.
 *
 * - `positions-index.json`: `{v, coin, days, today}`, the sealed days held (`YYYY-MM-DD`) and today's day (null before the first snapshot); beside them, in a service
 *   that follows positions until they close, `lives`, the days it has that for.
 * - `positions/<D>.json` and `positions-today.json`: `{v, coin, day, anchor:{asOf, createdAt, fetchedAt}, blocks}`, per 6-hour UTC block
 *   (four, or the blocks begun so far today), per side (`long`, `short`) and group (`all`, `profitable`, `losing`): `open` (opened in the
 *   block and still open at the anchor), `usd` (their value at the anchor, whole dollars), `seen` (first sightings recorded with their open
 *   time in the block, open or not) and `unlabelled` (open at the anchor with no first sighting: in `all`, the same number in every cell).
 *   Beside them, in files written since 2026-12-13, `bands`: the same `[open, usd, seen]` for each of the eight groups by all-time profit, the most
 *   made first (hl-sides.ts `PNL_BANDS`); a file from before has none, which is not zeros (`SideCells.bands` null). And since 2026-12-17 `sizes`, the same for
 *   the eight by the size of the trader's account (the smallest first), with `sizeUnknown`, the `[open, usd, seen]` of those whose trader's is not known: what is
 *   left of `all` was in none of the eight.
 * - `positions-dots/<D>.json` and `positions-dots-today.json` (gzip-encoded, the browser decodes them): `{v, coin, day, anchor, row, rows}`,
 *   a row per position still open at the anchor, `[openTimeMin, entryPrice, usd, side, group, band, accountSize]`, `entryPrice` null where the file had
 *   none, `group` one of `profitable`, `losing`, `other`, `unlabelled`, `band` which of the eight by all-time profit (0 to 7; null in neither group),
 *   `accountSize` which of the eight by the size of its trader's account (0 to 7 the largest, -1 in none, null not known), both as they were when the position was
 *   first seen. The files of before 2026-12-13 have no `band`, those of before 2026-12-17 no `accountSize`. What the last one gives away: a
 *   position is public on the exchange, so its circle can be matched to its wallet there, and the circle then tells in which of the eight that account was.
 *
 * `openTime` is HyperTracker's moment of detection, shared by every position it found then (some 55 a day, a median 24 minutes apart): a day's
 * dots stand in some 55 columns, which is the data's own precision, so nothing here spreads them.
 */

export const POSITIONS_FORMAT = 1;
export const DAY_MS = 86_400_000;
/** The blocks a day is counted in (the service's `BLOCK_MS`). */
export const BLOCK_MS = 6 * 3_600_000;
export const BLOCKS_A_DAY = 4;
/** The rows a dots file is read for at most (a day measured 6,100 to 6,800; the service keeps 250,000 positions of a snapshot). */
export const MAX_DOTS = 250_000;
/** The days an index is read for at most, the newest (some three years; a view asks for a month at most, the service retires older days). */
export const INDEX_DAYS_MAX = 1_100;
/** An open time or a snapshot before 2024 is no position's (the service leaves such rows out too). */
const TIME_FLOOR_MS = 1_704_067_200_000;
const OPEN_FLOOR_MIN = TIME_FLOOR_MS / 60_000;
/** The groups by all-time profit a circle and a day's counts can name, the most made first (0 to 3 made, 4 to 7 lost). */
export const BANDS = 8;
/** A circle whose trader's account size is not known; -1: known, in none of the eight groups by it. */
export const NOT_TOLD = -2;
/** Which of the eight groups by account size a file says a position's trader was in (0 to 7 the largest, -1 none of them); `NOT_TOLD` for anything else. */
export const accountFrom = (v: unknown): number => typeof v === 'number' && Number.isInteger(v) && v >= -1 && v < BANDS ? v : NOT_TOLD;
/** A file's account sizes, or none where it tells not one: "not known" for a whole day is said as such, never as a group without positions. */
export const accountsTold = (account: Int8Array): { account?: Int8Array } => account.some(a => a !== NOT_TOLD) ? { account } : {};
/** The last moment a snapshot can have, the end of 9999: past the dates a browser can write (finite or not), the inspector would throw on it. */
const TIME_CEILING_MS = 253_402_300_799_999;

export type PositionsSide = 'long' | 'short';
/** A dot's group as the file names it: first seen in a +PnL band, a −PnL band, neither, or with no first sighting. */
export type DotGroup = 'profitable' | 'losing' | 'other' | 'unlabelled';
/** The dot groups as small codes, for the typed arrays. */
export const DOT_GROUP: Readonly<Record<DotGroup, number>> = { profitable: 1, losing: 2, other: 3, unlabelled: 4 };

export interface Anchor { asOf: number; createdAt: number; fetchedAt: number }
export interface Cell { open: number; usd: number; seen: number; unlabelled: number }
/** `bands`: the eight groups by all-time profit, `sizes` those by account size, each null where the file does not tell them apart; `sizeUnknown`: the first sightings no account size is on record for. */
export interface SideCells { all: Cell; profitable: Cell; losing: Cell; bands: readonly Cell[] | null; sizes: readonly Cell[] | null; sizeUnknown: number }
export interface PositionsBlock { start: number; long: SideCells; short: SideCells }
export interface PositionsDay { day: string; dayStart: number; anchor: Anchor; blocks: PositionsBlock[] }
/** `lives`: the days whose positions were followed until they closed (lives.ts); null on a service that does not follow any. */
export interface PositionsIndex { days: string[]; today: string | null; lives: string[] | null }
/**
 * A dots file as columns, in time order: the open time (ms), the entry price, the value at the anchor, the side (1 long, -1 short) and the
 * group's code (`DOT_GROUP`). `band`: which of the eight groups by all-time profit, -1 for none; `banded`: whether the file tells them apart at all.
 * `account`: which of the eight by account size, -1 for none of them, `NOT_TOLD` where that is not known; missing where the file tells it of none.
 * `skipped` counts the rows that could not be placed (no entry price, or not a row of the format).
 *
 * Where the positions were followed until they closed (lives.ts, live-orders.ts), also: `place`, the price a dot is drawn at where that is not its
 * average entry (the one it was first seen at); `gone`, 1 for a position that has closed since; `dayUsd`, what it was worth at its day's own count
 * (NaN: not open then), which the pane's counts speak of; `life`, how it went on; `live`, read from the trades themselves: its times are theirs, not a check's;
 * `lifeId`, its row's number in the file of the positions followed (0: none), by which one read from the trades is told to be the same (`seenTwice`); `checked`, the last
 * check that followed them; `lifeDay`, of those read from the trades, the start of the day whose file holds that row (a check can find one after midnight; 0 with `lifeId` 0); `newer`, 1 for one read from the trades that is open still and that no count of its day, the one under way, has in it yet;
 * `when`, the moment a counted dot's circle stands at where the trades told it: they saw it open, the check that found it only came later (`t`, by which the
 * blocks count it); `foundAt`, the other way round: of those read from the trades, the moment of the check each is counted by (its own where none has it yet).
 */
export interface PositionsDots {
  day: string; dayStart: number; anchor: Anchor; n: number;
  t: Float64Array; price: Float64Array; usd: Float64Array; side: Int8Array; group: Uint8Array; band: Int8Array; banded: boolean; account?: Int8Array;
  skipped: number;
  place?: Float64Array; gone?: Uint8Array; dayUsd?: Float64Array; life?: (i: number) => Life | null; lifeId?: Float64Array; lifeDay?: Float64Array; checked?: number; live?: true; newer?: Uint8Array; when?: Float64Array; foundAt?: Float64Array;
}
/** The first index of `arr` (its first `n` values, ascending) at or after `value`. */
export function lowerTime(arr: Float64Array, n: number, value: number): number {
  let lo = 0, hi = n;
  while (lo < hi) { const mid = (lo + hi) >>> 1; if (arr[mid]! < value) lo = mid + 1; else hi = mid; }
  return lo;
}
/** The price dot `i` is drawn at. */
export const placeOf = (d: Pick<PositionsDots, 'price' | 'place'>, i: number): number => d.place ? d.place[i]! : d.price[i]!;
/** The moment dot `i` is drawn at. */
export const momentOf = (d: Pick<PositionsDots, 't' | 'when'>, i: number): number => d.when ? d.when[i]! : d.t[i]!;
/** What the pane's counts say dot `i` was worth: at its day's count; NaN for one not open then. */
export const countedUsd = (d: Pick<PositionsDots, 'usd' | 'dayUsd'>, i: number): number => d.dayUsd ? d.dayUsd[i]! : d.usd[i]!;
/**
 * What dot `i` is worth to a block pointed at, which lights what it is of (NaN: nothing of it): what its count says, or now for one opened since. Left dark, the newest
 * trades would look missing (Karl, 2026-12-14).
 */
export const blockUsd = (d: Pick<PositionsDots, 'usd' | 'dayUsd' | 'newer'>, i: number): number => d.newer?.[i] ? d.usd[i]! : countedUsd(d, i);

/** A step of a position's average entry: adding moved it to `entry` at `t`, and made the position `coins`. */
export interface LifeStep { t: number; entry: number; coins: number }
/**
 * One position as followed. `first`: the entry price it was first seen at, `entry` its average now; `coins0`, `coins` and `most`: what it began with, holds
 * (or held when it was last seen) and held at most. `end`: between which moments it closed, and the price then (null where only that it closed is known: the
 * page's own candles say it); null while it is open.
 * `exact`: read from the trades themselves (live-orders.ts), so its moments are the trades' and not two checks'. `asOf`: the moment it is known to;
 * `stopped`: it was no longer followed from then on, so nothing later is known however soon after that is.
 */
export interface Life {
  t: number; first: number; entry: number; side: 1 | -1; coins0: number; coins: number; most: number; steps: readonly LifeStep[];
  end: { from: number; to: number; price: number | null } | null; exact: boolean; asOf: number; stopped?: true;
}
/**
 * When a position closed, taken as the middle of the moments it closed between (two checks, some half an hour apart), or null where those lie further apart than a check left out
 * explains: the trades were not followed, or no check came, for hours, so neither the moment nor the price of its close is told, only that it closed in between.
 */
export const closedAt = (life: Pick<Life, 't' | 'end'>): number | null => life.end && life.end.to - life.end.from <= 90 * 60_000 ? Math.max(life.t, (life.end.from + life.end.to) / 2) : null;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const count = (v: unknown): v is number => finite(v) && v >= 0 && Math.floor(v) === v;

/** The start of a UTC day named `YYYY-MM-DD`, or null for anything else (`2026-02-30` included). */
export function dayStartOf(day: unknown): number | null {
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const at = Date.parse(`${day}T00:00:00Z`);
  return Number.isFinite(at) && new Date(at).toISOString().slice(0, 10) === day ? at : null;
}
/** The `YYYY-MM-DD` of the UTC day `t` falls in. */
export const dayText = (t: number): string => new Date(Math.floor(t / DAY_MS) * DAY_MS).toISOString().slice(0, 10);

/** A snapshot's time: a number from 2024 to the end of 9999, so every date written of it can be written. */
const snapshotTime = (v: unknown): v is number => finite(v) && v >= TIME_FLOOR_MS && v <= TIME_CEILING_MS;
function anchorOf(v: unknown): Anchor | null {
  if (!isObject(v)) return null;
  const { asOf, createdAt, fetchedAt } = v;
  return snapshotTime(asOf) && snapshotTime(createdAt) && snapshotTime(fetchedAt) ? { asOf, createdAt, fetchedAt } : null;
}
/** Whether two anchors name one snapshot (today's totals and dots are taken only as a pair of one snapshot). */
export const sameAnchor = (a: Anchor, b: Anchor): boolean => a.asOf === b.asOf && a.createdAt === b.createdAt && a.fetchedAt === b.fetchedAt;

function cellOf(v: unknown): Cell | null {
  if (!isObject(v)) return null;
  const { open, usd, seen, unlabelled } = v;
  return count(open) && finite(usd) && usd >= 0 && count(seen) && count(unlabelled) ? { open, usd, seen, unlabelled } : null;
}
/** A side's eight `[open, usd, seen]`, or null for anything else: the rest of the file is read all the same. */
function bandsOf(v: unknown): readonly Cell[] | null {
  if (!Array.isArray(v) || v.length !== BANDS) return null;
  const out: Cell[] = [];
  for (const row of v) {
    if (!Array.isArray(row) || row.length !== 3) return null;
    const [open, usd, seen] = row as unknown[];
    if (!count(open) || !finite(usd) || usd < 0 || !count(seen)) return null;
    out.push({ open, usd, seen, unlabelled: 0 });
  }
  return out;
}
function sideOf(v: unknown): SideCells | null {
  if (!isObject(v)) return null;
  const all = cellOf(v.all), profitable = cellOf(v.profitable), losing = cellOf(v.losing);
  const unknown = Array.isArray(v.sizeUnknown) ? (v.sizeUnknown as unknown[])[2] : 0;
  return all && profitable && losing ? { all, profitable, losing, bands: bandsOf(v.bands), sizes: bandsOf(v.sizes), sizeUnknown: count(unknown) ? unknown : 0 } : null;
}
function head(v: unknown): { day: string; dayStart: number; anchor: Anchor } | null {
  if (!isObject(v) || v.v !== POSITIONS_FORMAT || typeof v.coin !== 'string') return null;
  const dayStart = dayStartOf(v.day), anchor = anchorOf(v.anchor);
  return dayStart !== null && anchor ? { day: v.day as string, dayStart, anchor } : null;
}

/** The index, or null for anything that is not one. A day named twice, or not a day, is left out; past `INDEX_DAYS_MAX` days, the oldest. */
export function parseIndex(body: unknown): PositionsIndex | null {
  if (!isObject(body) || body.v !== POSITIONS_FORMAT || typeof body.coin !== 'string' || !Array.isArray(body.days)) return null;
  const daysOf = (v: readonly unknown[]): string[] => [...new Set(v.filter((d): d is string => dayStartOf(d) !== null))].sort().slice(-INDEX_DAYS_MAX), days = daysOf(body.days);
  const today = body.today === null || body.today === undefined ? null : dayStartOf(body.today) !== null ? body.today as string : undefined;
  return today === undefined ? null : { days, today, lives: Array.isArray(body.lives) ? daysOf(body.lives) : null };
}

/**
 * A day file (a sealed day's or today's), or null for anything that is not one: every block on the day's 6-hour grid, once, each with both
 * sides and the three groups' four counts. Today's file has the blocks begun so far.
 */
export function parseDay(body: unknown): PositionsDay | null {
  const h = head(body);
  if (!h || !isObject(body) || !Array.isArray(body.blocks) || body.blocks.length > BLOCKS_A_DAY) return null;
  const blocks: PositionsBlock[] = [], seen = new Set<number>();
  for (const b of body.blocks) {
    if (!isObject(b) || !finite(b.start)) return null;
    const offset = b.start - h.dayStart;
    if (offset < 0 || offset >= DAY_MS || offset % BLOCK_MS !== 0 || seen.has(b.start)) return null;
    const long = sideOf(b.long), short = sideOf(b.short);
    if (!long || !short) return null;
    seen.add(b.start);
    blocks.push({ start: b.start, long, short });
  }
  blocks.sort((a, b) => a.start - b.start);
  return { ...h, blocks };
}

const DOT_FIELDS = ['openTimeMin', 'entryPrice', 'usd', 'side', 'group'] as const;

/**
 * A dots file as columns in time order, or null for anything that is not one (no `row` naming the five fields, more rows than `MAX_DOTS`).
 * A row that cannot be placed (no entry price, a side or group the format has not, a recorded opening minute outside the file's UTC day) is
 * counted in `skipped`, never drawn. The fields are read by the names `row` gives, in whatever order it gives them. `band` and `accountSize` may be missing
 * (a file from before them); a band that does not agree with its row's group is none.
 */
export function parseDots(body: unknown): PositionsDots | null {
  const h = head(body);
  if (!h || !isObject(body) || !Array.isArray(body.row) || !Array.isArray(body.rows) || body.rows.length > MAX_DOTS) return null;
  const names = body.row as unknown[];
  const at = DOT_FIELDS.map(name => names.indexOf(name));
  if (at.some(i => i < 0)) return null;
  const [ti, pi, ui, si, gi] = at as [number, number, number, number, number], bi = names.indexOf('band'), ai = names.indexOf('accountSize');
  const rows = body.rows as unknown[], total = rows.length;
  const t = new Float64Array(total), price = new Float64Array(total), usd = new Float64Array(total), side = new Int8Array(total), group = new Uint8Array(total), band = new Int8Array(total).fill(-1), account = new Int8Array(total).fill(NOT_TOLD);
  // A dot belongs to its file's UTC day: its recorded opening minute within [dayStart, dayStart + 1 day) (one stamped at the next midnight
  // would stand in the next day's blocks and histogram).
  const firstMinute = Math.max(OPEN_FLOOR_MIN, h.dayStart / 60_000), endMinute = (h.dayStart + DAY_MS) / 60_000;
  let n = 0, sorted = true;
  for (const row of rows) {
    if (!Array.isArray(row)) continue;
    const minute = row[ti], p = row[pi], value = row[ui], s = row[si], g = row[gi];
    if (!finite(minute) || Math.floor(minute) !== minute || minute < firstMinute || minute >= endMinute || !finite(p) || p <= 0 || !finite(value) || value < 0) continue;
    if (s !== 'long' && s !== 'short') continue;
    const code = typeof g === 'string' && Object.hasOwn(DOT_GROUP, g) ? DOT_GROUP[g as DotGroup] : 0;
    if (!code) continue;
    t[n] = minute * 60_000; price[n] = p; usd[n] = value; side[n] = s === 'long' ? 1 : -1; group[n] = code;
    const b: unknown = bi < 0 ? null : row[bi];
    if (finite(b) && Math.floor(b) === b && b >= 0 && b < BANDS && code === (b < BANDS / 2 ? DOT_GROUP.profitable : DOT_GROUP.losing)) band[n] = b;
    if (ai >= 0) account[n] = accountFrom(row[ai]);
    if (n > 0 && t[n]! < t[n - 1]!) sorted = false;
    n++;
  }
  const dots: PositionsDots = { ...h, n, t, price, usd, side, group, band, banded: bi >= 0, ...accountsTold(account), skipped: total - n };
  if (!sorted) return sortDots(dots);
  // The columns as long as the dots kept, not the rows read: what the memory budget counts (n) is what is held. A copy only when rows were
  // left out (slice, not subarray, so the longer buffer goes).
  const fit = <A extends Float64Array | Int8Array | Uint8Array>(a: A): A => (n < total ? a.slice(0, n) as A : a);
  return { ...dots, t: fit(t), price: fit(price), usd: fit(usd), side: fit(side), group: fit(group), band: fit(band), ...(dots.account ? { account: fit(dots.account) } : {}) };
}

/** The same dots in time order (the service writes them so; a file that is not is put in order rather than drawn wrongly). */
function sortDots(d: PositionsDots): PositionsDots {
  const order = Array.from({ length: d.n }, (_, i) => i).sort((a, b) => d.t[a]! - d.t[b]!);
  const pick = <A extends Float64Array | Int8Array | Uint8Array>(src: A, make: (n: number) => A): A => { const out = make(d.n); order.forEach((from, i) => { out[i] = src[from]!; }); return out; };
  return { ...d, t: pick(d.t, n => new Float64Array(n)), price: pick(d.price, n => new Float64Array(n)), usd: pick(d.usd, n => new Float64Array(n)), side: pick(d.side, n => new Int8Array(n)), group: pick(d.group, n => new Uint8Array(n)), band: pick(d.band, n => new Int8Array(n)), ...(d.account ? { account: pick(d.account, n => new Int8Array(n)) } : {}) };
}
