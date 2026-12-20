/**
 * What New positions says of a block beside its bars besides its figures (settings.ts `detail`, Karl, 2026-12-10: "with both counts and with size,
 * we could do a lot more"): its positions still open by size, and how its count compares with the same block of the days before. Pure: the pane
 * builds its rows from these (panes/positions-pane.ts), the tests read them (tests/app-positions-detail.test.mts).
 *
 * - **Sizes** (`sizeRows`): the dots of the block (each a position still open at the day's snapshot, with its value then), counted per side into rows
 *   by value: under $10K, $10K to $100K, $100K and up (`SIZE_EDGES`), six rows where the pane has the room (`SIZE_EDGES_FINE`), two where it has room
 *   for no more under their titles (`SIZE_EDGES_SHORT`). The dots of a block
 *   are its Still open, one for one, so the rows add up to the table's figures. A position closed before the snapshot has no size and is in no row.
 * - **Usual** (`usualOf`): the block's Seen open against the same 6-hour block of the day (its slot) over the sealed days in the 28 before its own
 *   that the service holds (`pastDays`), for the same traders and side: the middle half, the median, the lowest and highest. Only the same slot:
 *   a block is counted at the day's snapshot, so an early block has had most of a day to close and a late one minutes (Held moves with the slot
 *   for that alone), and some blocks of the day see more openings than others. Held is worked out day by day and then summed up, never as a
 *   share of the summed counts. A day the record saw only in part (`UNLABELLED_SAID`, for one of the eight `UNTOLD_HELD`) is left out. Today's block grows until no later first
 *   sighting can come (`seenFinal`): it is said "so far", at least its ratio once past the median; its Still open and Held are never compared
 *   (they change until the day's snapshot).
 */
import { BLOCK_MS, DAY_MS, dayText, type PositionsDay, type PositionsDots } from './format.ts';
import { cellFor, dotShown, lowerBound, unlabelledShare, untoldShare, UNLABELLED_SAID, UNTOLD_HELD, type BlockBar, type PositionsGroup } from './model.ts';

/** The size rows' inner edge (USD) where the pane holds two rows under their titles (its first height). */
export const SIZE_EDGES_SHORT: readonly number[] = [100_000];
/** Three rows. */
export const SIZE_EDGES: readonly number[] = [10_000, 100_000];
/** Six rows where the pane holds them. */
export const SIZE_EDGES_FINE: readonly number[] = [1_000, 10_000, 100_000, 1_000_000, 10_000_000];

/** A row of positions by size: [lo, hi) in USD, each side's count and value. */
export interface SizeRow { lo: number; hi: number; long: number; short: number; longUsd: number; shortUsd: number }
/** A block's rows, smallest first, with the value and the count of every position in them. */
export interface SizeRows { rows: SizeRow[]; usd: number; n: number }

/** The rows `edges` cut [0, ∞) into. */
export function sizeBands(edges: readonly number[]): { lo: number; hi: number }[] {
  const cuts = [0, ...edges, Infinity];
  return cuts.slice(0, -1).map((lo, i) => ({ lo, hi: cuts[i + 1]! }));
}

/** `group`'s dots of `dots` opened in [from, to), counted into the rows `edges` make. */
export function sizeRows(dots: PositionsDots | null, group: PositionsGroup, from: number, to: number, edges: readonly number[] = SIZE_EDGES): SizeRows {
  const rows: SizeRow[] = sizeBands(edges).map(b => ({ ...b, long: 0, short: 0, longUsd: 0, shortUsd: 0 }));
  let usd = 0, n = 0;
  if (dots) for (let i = lowerBound(dots.t, dots.n, from); i < dots.n && dots.t[i]! < to; i++) {
    if (!dotShown(dots, i, group)) continue;
    const v = dots.usd[i]!;
    let r = 0;
    while (r < edges.length && v >= edges[r]!) r++;
    const row = rows[r]!;
    if (dots.side[i]! > 0) { row.long++; row.longUsd += v; } else { row.short++; row.shortUsd += v; }
    usd += v; n++;
  }
  return { rows, usd, n };
}

/** How many days back the usual reaches, and the fewest it needs. */
export const USUAL_DAYS = 28;
export const USUAL_MIN_DAYS = 7;
/** A position first listed more than this after its open time is never recorded (the service's rule): a block's Seen open is final this long after it ends. */
export const SEEN_SETTLE_MS = 2 * 3_600_000;

/** The days of `held` (the service's sealed days, `YYYY-MM-DD`) in the `USUAL_DAYS` before `day`, oldest first. */
export function pastDays(day: string, held: readonly string[]): string[] {
  const start = Date.parse(`${day}T00:00:00Z`);
  if (!Number.isFinite(start)) return [];
  const want = new Set<string>();
  for (let k = 1; k <= USUAL_DAYS; k++) want.add(dayText(start - k * DAY_MS));
  return held.filter(d => want.has(d)).sort();
}

/** Whether a block's Seen open can grow no more: a sealed day's always; today's once the latest snapshot is `SEEN_SETTLE_MS` past its end. */
export const seenFinal = (b: Pick<BlockBar, 'provisional' | 'end' | 'anchor'>): boolean => !b.provisional || b.anchor.asOf >= b.end + SEEN_SETTLE_MS;

/** Values summed up: how many, the lowest, the quartiles (linear between ranks) and the highest. */
export interface Spread { n: number; lo: number; q1: number; med: number; q3: number; hi: number }
export function spread(values: readonly number[]): Spread | null {
  const v = values.filter(Number.isFinite).sort((a, b) => a - b), n = v.length;
  if (!n) return null;
  const q = (f: number): number => { const at = (n - 1) * f, i = Math.floor(at); return i + 1 < n ? v[i]! + (v[i + 1]! - v[i]!) * (at - i) : v[i]!; };
  return { n, lo: v[0]!, q1: q(0.25), med: q(0.5), q3: q(0.75), hi: v[n - 1]! };
}

/** The usual of a block's slot for one side: its Seen open and its Held (a share, 0..1), each over the days that had the block. */
export interface UsualSide { seen: Spread | null; held: Spread | null }
export interface Usual { long: UsualSide; short: UsualSide; days: number }

/**
 * The usual for the block starting `slot` ms after its day's midnight, over `past` (the past days' totals), for `group`: Seen open counted as the bars
 * count it (`blockBars`: under Everyone the unlabelled too, never under Still open), Held as Still open over Seen open of that day.
 */
export function usualOf(past: readonly PositionsDay[], slot: number, group: PositionsGroup): Usual {
  const seen: [number[], number[]] = [[], []], held: [number[], number[]] = [[], []];
  let days = 0;
  for (const day of past) {
    if (unlabelledShare(day) >= UNLABELLED_SAID || untoldShare(day, group) >= UNTOLD_HELD) continue;
    const block = day.blocks.find(b => b.start - day.dayStart === slot);
    const long = block && cellFor(block.long, group), short = block && cellFor(block.short, group);
    if (!long || !short) continue; // no such block, or a file that does not tell this group apart: never counted as none
    days++;
    [long, short].forEach((c, k) => {
      const s = Math.max(group === 'all' ? c.seen + c.unlabelled : c.seen, c.open);
      seen[k]!.push(s);
      if (s > 0) held[k]!.push(c.open / s);
    });
  }
  const side = (k: 0 | 1): UsualSide => ({ seen: spread(seen[k]), held: spread(held[k]) });
  return { long: side(0), short: side(1), days };
}

/** Where a block starts in its day (ms after midnight UTC): its slot. */
export const slotOf = (start: number): number => ((start % DAY_MS) + DAY_MS) % DAY_MS;
/** Whether `slot` is a block's start (a whole number of blocks after midnight). */
export const isSlot = (slot: number): boolean => slot >= 0 && slot < DAY_MS && slot % BLOCK_MS === 0;
