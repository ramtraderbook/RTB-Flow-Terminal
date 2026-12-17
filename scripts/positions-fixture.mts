/**
 * Made-up PnL positions files in the levels service's exact formats (hlm-levels `positions.rs`; the page's `src/app/positions/format.ts`):
 * the index, a day file and a dots file per sealed day, and today's pair. Seeded, so the same options give the same bytes; with `prices`
 * (15-minute candles, e.g. the exchange's real ones) the entries follow the real price path, else a random walk.
 *
 * Shaped like the measured days (DEPLOY.md, 2026-11-16 to 11-19): some 55 moments a day a median 24 minutes apart (HyperTracker's moments of
 * detection: every position found at one shares its open time), about 6,000 positions still open at a day's anchor, values log-normal around
 * a few thousand dollars with a few large ones, a quarter to a half more first sightings than are still open (closed before the anchor), and
 * groups in roughly the measured shares (+PnL some 30 %, −PnL some 64 %). One day can be made largely unlabelled (`unlabelledDay`: the record
 * began late in it) and one left out of the index (`gap`).
 *
 * `scripts/positions-mock.mts` serves them; `tests/app-positions.test.mts` parses them.
 */

export const DAY_MS = 86_400_000;
export const BLOCK_MS = 6 * 3_600_000;
const MINUTE = 60_000;

/** A 15-minute candle: open time and its open, high, low and close. */
export interface Candle { t: number; o: number; h: number; l: number; c: number }
export interface FixtureOptions {
  /** The present (ms): today's files end here. */
  end: number;
  /** Sealed days before today (7). */
  days?: number;
  seed?: number;
  /** Positions still open at a sealed day's anchor, about (6,000). */
  perDay?: number;
  /** The real price path, 15-minute candles over the days asked; else a random walk round `basePrice`. */
  prices?: readonly Candle[];
  basePrice?: number;
  /** Which sealed day (1 = yesterday) the record began late in, so most of its positions have no first sighting; 0 for none (the oldest). */
  unlabelledDay?: number;
  /** A sealed day (1 = yesterday) left out of the index: a gap; 0 for none. */
  gap?: number;
}
type Side = 'long' | 'short';
type Group = 'profitable' | 'losing' | 'other' | 'unlabelled';
interface Pos { t: number; price: number | null; usd: number; side: Side; group: Group }
export interface DayFiles { day: Record<string, unknown>; dots: Record<string, unknown> }
export interface Fixtures { index: { v: 1; coin: 'BTC'; days: string[]; today: string | null }; days: Map<string, DayFiles>; today: DayFiles | null }

export const dayName = (t: number): string => new Date(Math.floor(t / DAY_MS) * DAY_MS).toISOString().slice(0, 10);

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** A price to five significant digits, as the service writes an entry. */
export function fiveDigits(price: number): number {
  const digits = 4 - Math.floor(Math.log10(price));
  if (digits >= 0) { const s = 10 ** digits; return Math.round(price * s) / s; }
  const s = 10 ** -digits; return Math.round(price / s) * s;
}

export function makeFixtures(o: FixtureOptions): Fixtures {
  const rand = rng(o.seed ?? 20261202), gauss = (): number => { let u = 0, v = 0; while (u === 0) u = rand(); while (v === 0) v = rand(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
  const days = o.days ?? 7, perDay = o.perDay ?? 6_000, todayStart = Math.floor(o.end / DAY_MS) * DAY_MS, first = todayStart - days * DAY_MS;
  const unlabelledDay = o.unlabelledDay ?? days, gap = o.gap ?? 0;
  // The price path: the candles given, else a walk of 15-minute steps.
  const candles: Candle[] = o.prices?.length ? [...o.prices].sort((a, b) => a.t - b.t) : [];
  if (!candles.length) {
    let p = o.basePrice ?? 95_000;
    for (let t = first - DAY_MS; t <= o.end; t += 15 * MINUTE) { const c = p * (1 + 0.003 * gauss()); const hi = Math.max(p, c) * (1 + Math.abs(0.0012 * gauss())), lo = Math.min(p, c) * (1 - Math.abs(0.0012 * gauss())); candles.push({ t, o: p, h: hi, l: lo, c }); p = c; }
  }
  const candleAt = (t: number): Candle => {
    let lo = 0, hi = candles.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (candles[mid]!.t <= t) lo = mid; else hi = mid - 1; }
    return candles[lo]!;
  };
  /** A price somewhere in the range traded over the scan before moment `m` (24 minutes), longs a little lower in it and shorts higher. */
  const entryAt = (m: number, side: Side): number => {
    const c = candleAt(m - rand() * 24 * MINUTE);
    let u = rand(); u = side === 'long' ? u ** 1.3 : 1 - u ** 1.3;
    let p = c.l + u * (c.h - c.l);
    // Averaged entries (additions to a position) leave many a little off the range, a few far off.
    if (rand() < 0.4) p *= 1 + 0.0018 * gauss() * (rand() < 0.15 ? 3 : 1);
    return p;
  };

  const make = (dayStart: number, until: number, count: number, late: boolean): { open: Pos[]; closed: Pos[] } => {
    // HyperTracker's moments: some 55 a day, a median 24 minutes apart.
    const moments: number[] = [];
    for (let m = dayStart + Math.floor(rand() * 20) * MINUTE; m < Math.min(until, dayStart + DAY_MS); m += Math.max(8, Math.round(26 + 6 * gauss())) * MINUTE) moments.push(m);
    if (!moments.length) return { open: [], closed: [] };
    // Busier moments where the price moved most, and a lean of longs or shorts that wanders through the day.
    const weight = moments.map(m => { const c = candleAt(m); return (0.4 + (c.h - c.l) / c.o * 400) * Math.exp(0.35 * gauss()); });
    const total = weight.reduce((a, b) => a + b, 0), lean = rand() * Math.PI * 2;
    const open: Pos[] = [], closed: Pos[] = [];
    moments.forEach((m, i) => {
      const n = Math.max(1, Math.round(count * weight[i]! / total)), longShare = Math.min(0.85, Math.max(0.18, 0.52 + 0.22 * Math.sin(lean + (m - dayStart) / DAY_MS * 4.2) + 0.06 * gauss()));
      // Positions found at this moment that closed before the anchor: more of the early ones, which had longer to close.
      const closedShare = Math.max(0.03, Math.min(0.6, 0.45 - 0.3 * (m - dayStart) / DAY_MS + 0.05 * gauss()));
      for (let k = 0; k < n; k++) {
        const side: Side = rand() < longShare ? 'long' : 'short';
        const usd = Math.round(Math.min(4e7, Math.max(40, Math.exp(Math.log(side === 'long' ? 3_400 : 4_800) + 2.25 * gauss()))));
        const r = rand(), unlabelled = late && m < dayStart + 20 * 3_600_000 ? rand() < 0.92 : rand() < 0.02;
        const group: Group = unlabelled ? 'unlabelled' : r < 0.31 ? 'profitable' : r < 0.96 ? 'losing' : 'other';
        const price = rand() < 0.0005 ? null : fiveDigits(entryAt(m, side));
        open.push({ t: m, price, usd, side, group });
        // First seen open in the block but closed by the anchor: counted in `seen` (only where the record saw it: not the unlabelled).
        if (group !== 'unlabelled' && rand() < closedShare / (1 - closedShare)) closed.push({ t: m, price, usd, side, group });
      }
    });
    // A few large positions near the day's clearest turns.
    for (let k = 0; k < 3 + Math.floor(rand() * 4); k++) {
      const m = moments[Math.floor(rand() * moments.length)]!, side: Side = rand() < 0.5 ? 'long' : 'short';
      open.push({ t: m, price: fiveDigits(entryAt(m, side)), usd: Math.round(5e6 + rand() * 1.5e7), side, group: rand() < 0.6 ? 'profitable' : 'losing' });
    }
    return { open, closed };
  };

  const files = (dayStart: number, anchor: { asOf: number; createdAt: number; fetchedAt: number }, blocks: number, set: { open: Pos[]; closed: Pos[] }): DayFiles => {
    const name = dayName(dayStart);
    const cells = Array.from({ length: blocks }, () => ({ long: emptySide(), short: emptySide() }));
    for (const p of set.open) {
      const b = Math.floor((p.t - dayStart) / BLOCK_MS), cell = cells[b];
      if (!cell) continue;
      const side = cell[p.side];
      side.all.open++; side.all.usd += p.usd;
      if (p.group === 'unlabelled') { side.all.unlabelled++; side.profitable.unlabelled++; side.losing.unlabelled++; }
      else {
        side.all.seen++;
        if (p.group !== 'other') { const g = side[p.group]; g.open++; g.usd += p.usd; g.seen++; }
      }
    }
    for (const p of set.closed) {
      const cell = cells[Math.floor((p.t - dayStart) / BLOCK_MS)];
      if (!cell) continue;
      const side = cell[p.side];
      side.all.seen++;
      if (p.group === 'profitable' || p.group === 'losing') side[p.group].seen++;
    }
    const rows = set.open.filter(p => p.t < dayStart + blocks * BLOCK_MS).map(p => [p.t / MINUTE, p.price, p.usd, p.side, p.group] as const)
      .sort((a, b) => a[0] - b[0] || a[3].localeCompare(b[3]) || (a[1] ?? 0) - (b[1] ?? 0) || a[2] - b[2] || a[4].localeCompare(b[4]));
    return {
      day: { v: 1, coin: 'BTC', day: name, anchor, blocks: cells.map((c, i) => ({ start: dayStart + i * BLOCK_MS, long: c.long, short: c.short })) },
      dots: { v: 1, coin: 'BTC', day: name, anchor, row: ['openTimeMin', 'entryPrice', 'usd', 'side', 'group'], rows },
    };
  };

  const out = new Map<string, DayFiles>(), held: string[] = [];
  for (let k = days; k >= 1; k--) {
    const dayStart = todayStart - k * DAY_MS, name = dayName(dayStart);
    const asOf = dayStart + DAY_MS + Math.round((5 + rand() * 30) * MINUTE / 1000) * 1000, createdAt = asOf + 35 * MINUTE;
    const set = make(dayStart, dayStart + DAY_MS, Math.round(perDay * (0.75 + 0.5 * rand())), k === unlabelledDay);
    if (k === gap) continue;
    out.set(name, files(dayStart, { asOf, createdAt, fetchedAt: createdAt + 20_000 }, 4, set));
    held.push(name);
  }
  // Today so far: still open at the latest snapshot (made some minutes ago, its positions some 35 minutes older than that).
  const createdAt = o.end - 6 * MINUTE, asOf = createdAt - 35 * MINUTE;
  let today: DayFiles | null = null;
  if (asOf > todayStart) {
    const elapsed = (createdAt - todayStart) / DAY_MS, set = make(todayStart, createdAt, Math.round(perDay * Math.max(0.05, elapsed) * 1.15), false);
    const newest = Math.max(asOf, ...set.open.map(p => p.t)), begun = Math.min(4, Math.floor((newest - todayStart) / BLOCK_MS) + 1);
    // Today's positions closed less (less time to close).
    set.closed = set.closed.filter(() => rand() < 0.55);
    today = files(todayStart, { asOf, createdAt, fetchedAt: createdAt + 20_000 }, begun, set);
  }
  return { index: { v: 1, coin: 'BTC', days: held, today: today ? dayName(todayStart) : null }, days: out, today };
}

function emptySide(): { all: Cell; profitable: Cell; losing: Cell } { return { all: cell(), profitable: cell(), losing: cell() }; }
interface Cell { open: number; usd: number; seen: number; unlabelled: number }
const cell = (): Cell => ({ open: 0, usd: 0, seen: 0, unlabelled: 0 });
