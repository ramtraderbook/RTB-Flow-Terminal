/**
 * The rows of the liquidation levels' history as its files hold them (liq-history.ts reads them for the page, the recorder's tools for AI apps
 * for a member's questions), checked and added up. Pure: nothing here asks for anything or knows the page.
 */

/** Dollars by price cell, ascending: cell `k` is `[k * step, (k + 1) * step)`. */
export interface PriceCells { k: Int32Array; usd: Float32Array }
export interface CellPair { step: number; long: PriceCells; short: PriceCells }
export interface LiqIndex { edges: readonly number[]; first: number | null; last: number | null }
/**
 * One snapshot: `long[i]` and `short[i]` are the dollars within bucket `i`'s upper edge of the mark (each bucket holds the ones inside it),
 * `longCoin` / `shortCoin` the same in coins, each bucket's dollars over the price at its middle (below the mark for longs, above for shorts).
 */
export interface LiqRow { asOf: number; createdAt: number; fetchedAt: number; mark: number; long: Float32Array; short: Float32Array; longCoin: Float32Array; shortCoin: Float32Array;
  /** The levels at their true prices (price-days.ts): then these are drawn and read, and the four lists above are empty. */
  cells?: CellPair }

/** One part of a history row as the service writes it: its dollars in each bucket (not added up), below the mark (long) and above (short). */
export interface HistPart { long: Float64Array; short: Float64Array }
/** A history row of any family: its snapshot's times and mark, and its parts (free: all positions; groups: the profitable traders; orders: stops, takes). */
export interface HistRow { asOf: number; createdAt: number; fetchedAt: number; mark: number; parts: (HistPart | null)[] }
/** The families of files: all positions (free days, paid before the free week), by group, and the stop and take-profit orders. */
export type LiqFamily = 'free' | 'groups' | 'orders' | 'orderGroups';

/** Edges ascending positive percentages (1 to 1,000 of them), or null. */
function readEdges(edges: unknown): number[] | null {
  if (!Array.isArray(edges) || edges.length < 1 || edges.length > 1_000) return null;
  for (let i = 0; i < edges.length; i++) if (typeof edges[i] !== 'number' || !(edges[i] > (i ? edges[i - 1] : 0))) return null;
  return edges as number[];
}

/** The index, checked: edges ascending positive percentages (1 to 1,000 of them), first and last times or null. */
export function readIndex(raw: unknown): LiqIndex | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>, edges = readEdges(o.edges);
  if (!edges) return null;
  const time = (v: unknown): number | null => typeof v === 'number' && Number.isFinite(v) ? v : null;
  return { edges, first: time(o.first), last: time(o.last) };
}

/** A part `[beyondLong, beyondShort, long[n], short[n]]` (or the free row's last two fields), checked: dollars finite and not negative. */
function readPart(long: unknown, short: unknown, n: number): HistPart | null {
  if (!Array.isArray(long) || !Array.isArray(short) || long.length !== n || short.length !== n) return null;
  if (!long.every(v => typeof v === 'number' && Number.isFinite(v) && v >= 0) || !short.every(v => typeof v === 'number' && Number.isFinite(v) && v >= 0)) return null;
  return { long: Float64Array.from(long as number[]), short: Float64Array.from(short as number[]) };
}

/**
 * A day's (or a rollup's) rows of a family, checked against the buckets (`n` of them): a row of the wrong shape is left out, never drawn.
 * Free: `[asOf, createdAt, fetchedAt, mark, beyondLong, beyondShort, long[n], short[n]]`. Orders: `[asOf, createdAt, fetchedAt, mark, stops,
 * takes]`, a part `[beyondLong, beyondShort, long[n], short[n]]` or null. Groups: the same times and mark, then a part a group, of which only
 * HyperTracker's profitable traders' is read, at its place among the file's `groups` names where it names them (none of them it: no rows),
 * else the first; whatever else a row holds is left unread and never kept. Their orders (`orderGroups`) are read strictly, refused whole as
 * null (`readOrderGroupRows`). Ordered by fetch time.
 */
export function readHistRows(raw: unknown, n: number, family: Exclude<LiqFamily, 'orderGroups'>): HistRow[];
export function readHistRows(raw: unknown, n: number, family: LiqFamily): HistRow[] | null;
export function readHistRows(raw: unknown, n: number, family: LiqFamily): HistRow[] | null {
  if (family === 'orderGroups') return readOrderGroupRows(raw, n);
  const doc = raw && typeof raw === 'object' ? raw as { rows?: unknown; groups?: unknown } : null, rows = doc?.rows;
  if (!Array.isArray(rows)) return [];
  const names = family === 'groups' && Array.isArray(doc?.groups) ? doc.groups as unknown[] : null, named = names ? names.indexOf('profitable') : 0;
  if (named < 0) return [];
  const at = 4 + named;
  const out: HistRow[] = [];
  for (const row of rows) {
    if (!Array.isArray(row) || row.length < (family === 'free' ? 8 : family === 'groups' ? at + 1 : 6)) continue;
    const [asOf, createdAt, fetchedAt, mark] = row as unknown[];
    if (![asOf, createdAt, fetchedAt, mark].every(v => typeof v === 'number' && Number.isFinite(v)) || !((mark as number) > 0)) continue;
    let parts: (HistPart | null)[] | null;
    if (family === 'free') { const p = readPart(row[6], row[7], n); parts = p ? [p] : null; }
    else {
      parts = [];
      for (const raw of family === 'groups' ? [row[at]] : [row[4], row[5]]) {
        if (raw === null) { parts.push(null); continue; }
        const p = Array.isArray(raw) && raw.length === 4 ? readPart(raw[2], raw[3], n) : null;
        if (!p) { parts = null; break; }
        parts.push(p);
      }
    }
    if (parts) out.push({ asOf: asOf as number, createdAt: createdAt as number, fetchedAt: fetchedAt as number, mark: mark as number, parts });
  }
  return out.sort((a, b) => a.fetchedAt - b.fetchedAt);
}

/** A part with its beyond figures (`[beyondLong, beyondShort, long[n], short[n]]`), every one of them checked. */
function readWholePart(cell: unknown, n: number): HistPart | null {
  if (!Array.isArray(cell) || cell.length !== 4 || !cell.slice(0, 2).every(v => typeof v === 'number' && Number.isFinite(v) && v >= 0)) return null;
  return readPart(cell[2], cell[3], n);
}

/**
 * The profitable traders' stop and take-profit history (`trigger-history-groups`, its days and its rollup): after each row's times and mark
 * come its cells group by group as the file's `groups` names them and, within a group, kind by kind as its `kinds` does, which must be
 * exactly stops then take profits; theirs are read at their place, a cell `[beyondLong, beyondShort, long[n], short[n]]` or null. A file that
 * does not name them once (everyone's trigger history names no group), names other kinds, or holds a single malformed row is refused whole
 * (null): never read in part, never read as theirs (Sol, review 2026-11-19, round 2).
 */
function readOrderGroupRows(raw: unknown, n: number): HistRow[] | null {
  const doc = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as { rows?: unknown; groups?: unknown; kinds?: unknown } : null;
  if (!doc || !Array.isArray(doc.rows) || !Array.isArray(doc.groups) || !Array.isArray(doc.kinds)) return null;
  const groups = doc.groups as unknown[], kinds = doc.kinds as unknown[];
  if (kinds.length !== 2 || kinds[0] !== 'stops' || kinds[1] !== 'takes') return null;
  if (!groups.every(g => typeof g === 'string') || new Set(groups).size !== groups.length) return null;
  const place = groups.indexOf('profitable');
  if (place < 0) return null;
  const at = 4 + place * kinds.length, length = 4 + groups.length * kinds.length, out: HistRow[] = [];
  for (const row of doc.rows as unknown[]) {
    if (!Array.isArray(row) || row.length !== length) return null;
    const [asOf, createdAt, fetchedAt, mark] = row as unknown[];
    if (![asOf, createdAt, fetchedAt, mark].every(v => typeof v === 'number' && Number.isFinite(v)) || !((mark as number) > 0)) return null;
    const parts: (HistPart | null)[] = [];
    for (const cell of [row[at], row[at + 1]]) {
      if (cell === null) { parts.push(null); continue; }
      const p = readWholePart(cell, n);
      if (!p) return null;
      parts.push(p);
    }
    out.push({ asOf: asOf as number, createdAt: createdAt as number, fetchedAt: fetchedAt as number, mark: mark as number, parts });
  }
  return out.sort((a, b) => a.fetchedAt - b.fetchedAt);
}

/**
 * A row's part added up from the mark outward, in dollars and in coins (each bucket's dollars over the price at its middle). `swap` reads
 * the part's sides the other way round, for take profits: the part's `long` (what closes longs: sells above the mark) becomes the row's
 * short side, above the mark, before the coins are worked out.
 */
export function cumulate(row: Pick<HistRow, 'asOf' | 'createdAt' | 'fetchedAt' | 'mark'>, part: HistPart, edges: readonly number[], swap = false): LiqRow {
  const n = edges.length, mark = row.mark, below = swap ? part.short : part.long, above = swap ? part.long : part.short;
  const cumL = new Float32Array(n), cumS = new Float32Array(n), coinL = new Float32Array(n), coinS = new Float32Array(n);
  let l = 0, s = 0, lc = 0, sc = 0;
  for (let i = 0; i < n; i++) {
    const mid = ((i ? edges[i - 1]! : 0) + edges[i]!) / 200;
    l += below[i]!; s += above[i]!;
    lc += below[i]! / (mark * Math.max(0.01, 1 - mid)); sc += above[i]! / (mark * (1 + mid));
    cumL[i] = l; cumS[i] = s; coinL[i] = lc; coinS[i] = sc;
  }
  return { asOf: row.asOf, createdAt: row.createdAt, fetchedAt: row.fetchedAt, mark, long: cumL, short: cumS, longCoin: coinL, shortCoin: coinS };
}

/** Two parts added bucket by bucket (liquidations and stops: both lie below the mark for longs and above it for shorts). */
export function addParts(a: HistPart, b: HistPart): HistPart {
  const long = new Float64Array(a.long.length), short = new Float64Array(a.short.length);
  for (let i = 0; i < long.length; i++) { long[i] = a.long[i]! + (b.long[i] ?? 0); short[i] = a.short[i]! + (b.short[i] ?? 0); }
  return { long, short };
}

/** Everyone's part less a group's, bucket by bucket, never under nothing (the files round to whole dollars). */
export function subtractParts(a: HistPart, b: HistPart): HistPart {
  const long = new Float64Array(a.long.length), short = new Float64Array(a.short.length);
  for (let i = 0; i < long.length; i++) { long[i] = Math.max(0, a.long[i]! - (b.long[i] ?? 0)); short[i] = Math.max(0, a.short[i]! - (b.short[i] ?? 0)); }
  return { long, short };
}

/**
 * The −PnL traders' rows (`LiqGroup` 'losing'): for each snapshot both lists hold (by `createdAt`, with the same mark and as many parts),
 * everyone's row less the profitable traders', part by part; a part either lacks is null, so it draws nothing (never everyone's under their
 * name). A snapshot only one list holds has no row. A rollup's row is each family's last snapshot of its block, which may not be the same
 * one: such a block has no row here either. Placed where everyone's row is.
 */
export function subtractRows(all: readonly HistRow[], group: readonly HistRow[]): HistRow[] {
  const theirs = new Map<number, HistRow>();
  for (const row of group) theirs.set(row.createdAt, row);
  const out: HistRow[] = [];
  for (const row of all) {
    const g = theirs.get(row.createdAt);
    if (!g || g.mark !== row.mark || g.parts.length !== row.parts.length) continue;
    out.push({ asOf: row.asOf, createdAt: row.createdAt, fetchedAt: row.fetchedAt, mark: row.mark, parts: row.parts.map((p, i) => { const q = g.parts[i]; return p && q ? subtractParts(p, q) : null; }) });
  }
  return out;
}

/** A day's rows of all positions, checked against the index's buckets: a row of the wrong shape is left out, never drawn. Ordered by fetch time. */
export function readDay(raw: unknown, edges: readonly number[]): LiqRow[] {
  return readHistRows(raw, edges.length, 'free').map(r => cumulate(r, r.parts[0]!, edges));
}

/** A rollup (`…-4h.json`): its 13 bucket edges, how many hours a row stands for, and its rows. Null when malformed (their orders' refused: `readOrderGroupRows`). */
export function readRollup(raw: unknown, family: LiqFamily): { edges: readonly number[]; hours: number; rows: HistRow[] } | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>, edges = readEdges(o.edges), hours = o.hours;
  if (!edges || typeof hours !== 'number' || !(hours > 0 && hours <= 24)) return null;
  const rows = readHistRows(raw, edges.length, family);
  return rows ? { edges, hours, rows } : null;
}

/** The bucket a band of `radius` (a fraction of the price) ends on: the last edge within it, or -1 when the band is narrower than the first bucket. */
export function bandIndex(edges: readonly number[], radius: number): number {
  const pct = radius * 100 * (1 + 1e-9);
  let at = -1;
  for (let i = 0; i < edges.length && edges[i]! <= pct; i++) at = i;
  return at;
}
/** The bucket a band ends on exactly, or -1: a rollup's buckets are wide, so a band between two edges would read a narrower one. */
export function bandOnEdge(edges: readonly number[], radius: number): number {
  const i = bandIndex(edges, radius);
  return i >= 0 && Math.abs(edges[i]! - radius * 100) <= 1e-6 * Math.max(1, radius * 100) ? i : -1;
}
