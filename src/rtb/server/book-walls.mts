import type { AbsorptionRecorder } from '../../shared/absorption.ts';
import type { TradeCoverage } from '../../shared/coverage.ts';
import { familyKey, venueOfInstrument } from '../../shared/families.ts';
import { MAX_PROFILE_INSTRUMENTS, type FootprintRecorder } from '../../shared/footprint.ts';
import { rowOf } from '../../shared/profile.ts';
import { COLUMN_MS as MINUTE, SAMPLE_MS, type Column, type DepthRecorder } from '../../shared/recorder.ts';
import { ANSWER_CHARS, AskError, choice, count, fit, minuteTime, pct, refusal, sig, usd, type Args } from '../../server/v2/mcp-ask.mts';
import type { McpTool, McpToolResult } from '../../server/v2/mcp.mts';
import { TURN_MS, letGo, slicesOf } from '../../server/v2/paced-read.mts';
import { instrumentsOf, liveEdge, timeSchema, windowOf, type RtbClock, type RtbWindow } from './mcp-inputs.mts';

import { LIVE } from './archive-reader.mts';
import { addSource, MinuteMarks, sourcePart, type SourcePart } from './archive-sources.mts';
import { depthArchiveReader, type DepthObservation } from './depth-archive-reader.mts';

const MAX_WALLS = 50, MAX_GAPS = 32, DEFAULT_FLOOR = 250_000, MEDIAN_MULTIPLE = 4;
const SIDES = ['bid', 'ask'] as const;
type Side = typeof SIDES[number];

export interface WallData extends RtbClock {
  depth: Pick<DepthRecorder, 'coverage' | 'steps' | 'query'>;
  footprint: Pick<FootprintRecorder, 'profileYielding'>;
  tradeCoverage: Pick<TradeCoverage, 'covered'>;
  absorption: Pick<AbsorptionRecorder, 'query'>;
}

interface Cell { total: number; parts: Map<string, number> }
interface Observation {
  id: string; step: number; column: Column; source: string; minutes: number;
  bidFar: number; askFar: number; bestBid: number; bestAsk: number;
}
interface Frame { mid: number; books: Observation[]; cells: Record<Side, Map<number, Cell>> }
interface Wall {
  bin: number; side: Side; first: number; last: number; firstDistance: number; lastDistance: number;
  peak: number; sum: number; venues: Set<string>; seen: Cell; dense: boolean;
  step: number; archived: boolean; minutes: number; windows: number;
}
interface Contributor { id: string; shrank: boolean; priceAway: boolean }
type Ending = 'source_boundary' | 'depth_gap' | 'last_queried_minute' | 'insufficient_depth_samples' | 'outside_observed_book' | 'not_a_clear_drop' | Contributor[];
interface Candidate { wall: Wall; ending: Ending }

const med = (ordered: number[]): number => {
  const middle = Math.floor(ordered.length / 2);
  return ordered.length % 2 ? ordered[middle]! : (ordered[middle - 1]! + ordered[middle]!) / 2;
};
const midpoint = (bin: number, step: number): number => (bin + 0.5) * step;
const distance = (price: number, mid: number): number => Math.abs(price - mid) * 100 / mid;

function observe(id: string, c: Column, step: number, source: string, minutes: number): Observation | null {
  let bidFar = Infinity, askFar = -Infinity, bestBid = -Infinity, bestAsk = Infinity;
  for (let i = 0; i < c.bins.length; i++) {
    const bin = c.bins[i]!;
    if (c.bid[i]! > 0) { bidFar = Math.min(bidFar, bin); bestBid = Math.max(bestBid, bin); }
    if (c.ask[i]! > 0) { askFar = Math.max(askFar, bin); bestAsk = Math.min(bestAsk, bin); }
  }
  return Number.isFinite(bestBid) && Number.isFinite(bestAsk) && step > 0
    ? { id, column: c, step, source, minutes, bidFar: bidFar * step, askFar: (askFar + 1) * step, bestBid: midpoint(bestBid, step), bestAsk: midpoint(bestAsk, step) }
    : null;
}

function frameOf(books: Observation[], step: number, within: number, sides: readonly Side[]): Frame {
  // Midpoint of each minute-mean book's inner positive bins, not a reconstruction of its instantaneous touch.
  const mid = med(books.map(b => (b.bestBid + b.bestAsk) / 2).sort((a, b) => a - b));
  const cells = { bid: new Map<number, Cell>(), ask: new Map<number, Cell>() };
  for (const { id, column, step: fine } of books) for (let i = 0; i < column.bins.length; i++) {
    const key = rowOf(midpoint(column.bins[i]!, fine), step);
    if (distance(midpoint(key, step), mid) > within) continue;
    for (const side of sides) {
      const amount = column[side][i]!;
      if (!(amount > 0)) continue;
      let cell = cells[side].get(key);
      if (!cell) { cell = { total: 0, parts: new Map() }; cells[side].set(key, cell); }
      cell.total += amount;
      cell.parts.set(id, (cell.parts.get(id) ?? 0) + amount);
    }
  }
  return { mid, books, cells };
}

const dense = (frame: Frame): boolean => frame.books.every(b => b.column.n >= MINUTE / SAMPLE_MS);

function endingOf(wall: Wall, frame: Frame, previous: Observation[], step: number, within: number, sampledFully: boolean): Ending {
  if (!wall.dense || !sampledFully) return 'insufficient_depth_samples';
  const lo = wall.bin * step, hi = lo + step, price = midpoint(wall.bin, step);
  if (distance(price, frame.mid) > within) return 'outside_observed_book';
  const current = frame.cells[wall.side].get(wall.bin);
  if ((current?.total ?? 0) > wall.seen.total / 2) return 'not_a_clear_drop';
  const contributors: Contributor[] = [];
  for (const b of frame.books) {
    const was = wall.seen.parts.get(b.id);
    if (was === undefined) continue;
    if (wall.side === 'bid' ? lo < b.bidFar : hi > b.askFar) return 'outside_observed_book';
    const remaining = current?.parts.get(b.id) ?? 0;
    const before = previous.find(p => p.id === b.id)!;
    const away = (book: Observation) => wall.side === 'bid' ? book.bestBid >= hi && book.bestAsk >= hi : book.bestAsk <= lo && book.bestBid <= lo;
    contributors.push({ id: b.id, shrank: remaining <= was / 2, priceAway: away(before) && away(b) });
  }
  return contributors;
}

const byPeak = (a: Candidate, b: Candidate) => b.wall.peak - a.wall.peak || a.wall.first - b.wall.first || a.wall.bin - b.wall.bin;

/** Scan one on-disk read slice at a time; retain only live episodes and the best ended ones. */
async function scan(data: WallData, ids: string[], win: ReturnType<typeof windowOf>, sides: readonly Side[], within: number, min: number | undefined, limit: number) {
  const { from, to } = win;
  const steps = ids.map(id => data.depth.steps.get(id) ?? 0);
  let step = Math.max(0, ...steps);
  const root = data.rtbArchives?.heatmap, archive = root ? depthArchiveReader(root) : undefined, selected = new Set(ids);
  const sources: SourcePart[] = [], edge = liveEdge(data);
  const counts = ids.map(() => 0), gaps: [string, string][] = [];
  let recordedMinutes = 0, completeMinutes = 0, usableMinutes = 0, fullySampledMinutes = 0, omittedGaps = 0, gapFrom = -1, found = 0;
  const kept: Candidate[] = [], active = { bid: new Map<number, Wall>(), ask: new Map<number, Wall>() };
  const end = (wall: Wall, ending: Ending) => {
    found++;
    if (kept.length === limit && byPeak({ wall, ending }, kept[limit - 1]!) >= 0) return;
    kept.push({ wall, ending });
    kept.sort(byPeak);
    if (kept.length > limit) kept.pop();
  };
  const closeGap = (at: number) => {
    if (gapFrom === -1) return;
    if (gaps.length < MAX_GAPS) gaps.push([minuteTime(gapFrom), minuteTime(at)]); else omittedGaps++;
    gapFrom = -1;
  };
  let turn = performance.now(), previous: Observation[] = [];
  for (const [a, b] of slicesOf(from, to, 60 * MINUTE)) {
    const columns = new Map<string, Map<number, DepthObservation>>();
    let hasLive = false;
    for (const [i, id] of ids.entries()) {
      if (performance.now() - turn >= TURN_MS) { await letGo(); turn = performance.now(); }
      const rows = new Map<number, DepthObservation>();
      for (const column of data.depth.query(id, a, b)) if (column.n > 0) {
        rows.set(column.t, { inst: id, column, step: steps[i]!, source: LIVE, minutes: 1, storedAs: 'minute averages' });
        hasLive = true;
      }
      columns.set(id, rows);
    }
    for (const row of await archive?.read(selected, a, b) ?? []) {
      if (row.minutes > 1 && (hasLive || row.column.t + row.minutes * MINUTE > edge)) continue;
      const rows = columns.get(row.inst)!;
      if (!rows.has(row.column.t)) rows.set(row.column.t, row);
    }
    const bands = new Map<string, { row: DepthObservation; marks: MinuteMarks }>();
    for (const rows of columns.values()) for (const row of rows.values()) {
      const key = `${row.source}|${row.minutes}|${row.step}`, band = bands.get(key) ?? { row, marks: new MinuteMarks(a, b) };
      band.marks.mark(row.inst, row.column.t); bands.set(key, band);
    }
    if (!bands.size) addSource(sources, sourcePart(null, 'depth', ids, a, b, () => false));
    for (const { row, marks } of bands.values()) addSource(sources, sourcePart(row.source, 'depth', ids, a, b, marks.has,
      { minutes: row.minutes, priceStepUsd: row.step || undefined, storedAs: row.storedAs }));
    for (let t = a; t < b; t += MINUTE) {
      if (performance.now() - turn >= TURN_MS) { await letGo(); turn = performance.now(); }
      const books: Observation[] = [];
      let present = 0;
      for (let i = 0; i < ids.length; i++) {
        const row = columns.get(ids[i]!)?.get(t);
        if (!row?.column.n) continue;
        counts[i]!++; present++;
        const book = observe(ids[i]!, row.column, row.step, row.source, row.minutes);
        if (book) books.push(book);
      }
      if (present) recordedMinutes++;
      if (present && present === ids.length) completeMinutes++;
      const complete = books.length > 0 && books.length === ids.length;
      if (complete) closeGap(t); else if (gapFrom < 0) gapFrom = t;
      // A market dropping out or returning must not look like a fall or rise in its bucket. A stable subset can still show observed walls.
      const cohortChanged = books.length !== previous.length || books.some((book, i) => book.id !== previous[i]?.id);
      const nativeStep = Math.max(step, ...books.map(b => b.step));
      const sourceChanged = nativeStep !== step || books.some((b, i) => previous[i] && (b.source !== previous[i]!.source || b.minutes !== previous[i]!.minutes));
      if (cohortChanged || sourceChanged) {
        for (const side of sides) { for (const wall of active[side].values()) end(wall, sourceChanged ? 'source_boundary' : 'depth_gap'); active[side].clear(); }
      }
      step = nativeStep;
      if (!books.length) { previous = []; continue; }
      const duration = Math.min(...books.map(b => b.minutes));
      const historical = books.some(b => b.source !== LIVE);
      usableMinutes++;
      const frame = frameOf(books, step, within, sides), sampledFully = complete && duration === 1 && dense(frame);
      if (sampledFully) fullySampledMinutes++;
      for (const side of sides) {
        const cells = frame.cells[side], ongoing = active[side];
        const ordered = min === undefined ? [...cells.values()].map(c => c.total).sort((x, y) => x - y) : [];
        // The lower median keeps a single large bin from setting its own cutoff in a thin book.
        const threshold = min ?? Math.max(DEFAULT_FLOOR, MEDIAN_MULTIPLE * (ordered[Math.floor((ordered.length - 1) / 2)] ?? 0));
        for (const [bin, wall] of ongoing) if ((cells.get(bin)?.total ?? 0) < threshold) {
          end(wall, complete ? endingOf(wall, frame, previous, step, within, sampledFully) : 'depth_gap'); ongoing.delete(bin);
        }
        for (const [bin, cell] of cells) {
          if (cell.total < threshold) continue;
          const d = distance(midpoint(bin, step), frame.mid);
          const wall = ongoing.get(bin) ?? { bin, side, first: t, last: t, firstDistance: d, lastDistance: d, peak: 0, sum: 0, venues: new Set<string>(), seen: cell, dense: sampledFully, step, archived: historical, minutes: duration, windows: 0 };
          wall.last = t; wall.lastDistance = d; wall.peak = Math.max(wall.peak, cell.total); wall.sum += cell.total;
          wall.seen = cell; wall.dense = sampledFully; wall.windows++; wall.archived ||= historical;
          for (const id of cell.parts.keys()) wall.venues.add(familyKey(venueOfInstrument(id)));
          ongoing.set(bin, wall);
        }
      }
      previous = books;
      t += (duration - 1) * MINUTE;
    }
  }
  closeGap(to);
  // A last qualifying minute proves presence in that minute, not that the order was there at the exact end timestamp.
  for (const side of sides) for (const wall of active[side].values()) end(wall, previous.length === ids.length ? 'last_queried_minute' : 'depth_gap');
  return { kept, step, found, sources, coverage: { requestedMinutes: win.requestedMinutes, queriedMinutes: (to - from) / MINUTE,
    recordedMinutes, completeMinutes, usableMinutes, fullySampledMinutes, gaps, omittedGaps, byInstrument: ids.map((id, i): [string, number] => [id, counts[i]!]) } };
}

async function classify(data: WallData, { wall, ending }: Candidate, step: number) {
  if (wall.archived) return { outcome: 'unclear', evidence: 'archived_depth_only' };
  if (!Array.isArray(ending)) return { outcome: ending === 'last_queried_minute' ? 'still_resting' : 'unclear', evidence: ending };
  const from = wall.last, to = from + 2 * MINUTE;
  const lo = wall.bin * step, hi = lo + step;
  const opposite = wall.side === 'bid' ? 'sell' : 'buy';
  const { instruments } = await data.footprint.profileYielding(ending.map(b => b.id), from, to, 0);
  let reached = false, missing = false, priceAway = true;
  for (const [i, b] of ending.entries()) {
    const footprint = instruments[i]!;
    for (const [p, buy, sell] of footprint.rows) {
      const centre = p + footprint.step / 2;
      if (b.shrank && rowOf(centre, step) === wall.bin && (opposite === 'buy' ? buy : sell) > 0) {
        return { outcome: 'absorbed/filled', evidence: 'matching_taker_trade' };
      }
      // For a negative claim, any trade whose recorded cell might have reached or crossed the bucket counts against it.
      if (wall.side === 'bid' ? p < hi : p + footprint.step > lo) reached = true;
    }
    const cover = data.tradeCoverage.covered(b.id, from, to);
    if (cover.length !== 1 || cover[0]![0] !== from || cover[0]![1] !== to) missing = true;
    priceAway &&= b.priceAway;
  }
  const contributors = ending.map(b => b.id), shrinkers = new Set(ending.filter(b => b.shrank).map(b => b.id));
  // Groups are capped by the recorder: use a match as positive evidence only, never infer from a missing group.
  const { groups } = await data.absorption.query(contributors, contributors.map(() => 0), from, to, 16, Infinity);
  if (groups.some(g => shrinkers.has(g.id) && g.side === opposite && rowOf(g.price, step) === wall.bin)) return { outcome: 'absorbed/filled', evidence: 'matching_absorption_group' };
  if (groups.some(g => wall.side === 'bid' ? g.price < hi : g.price >= lo)) reached = true;
  if (missing) return { outcome: 'unclear', evidence: 'trade_coverage_gap' };
  if (reached || !priceAway) return { outcome: 'unclear', evidence: 'possible_price_contact' };
  return { outcome: 'pulled', evidence: 'no_recorded_touch' };
}

export async function readBookWalls(data: WallData, ids: string[], win: RtbWindow, limit: number, side: Side | 'both' = 'both', within = 3, min?: number) {
  const { kept, coverage, step, found, sources: parts } = await scan(data, ids, win, side === 'both' ? SIDES : [side], within, min, limit);
  const sources = parts.slice(0, 16);
  let omittedSources = parts.length - sources.length;
  const walls = [];
  for (const c of kept) {
    const w = c.wall, lifetimeMinutes = (w.last - w.first) / MINUTE + w.minutes;
    walls.push({ price: sig(midpoint(w.bin, w.step), 12), side: w.side, peakUsd: usd(w.peak), averageUsd: usd(w.sum / w.windows),
      ...(w.archived || step !== w.step ? { resolutionMinutes: w.minutes, step: w.step } : {}),
      firstSeen: minuteTime(w.first), lastSeen: minuteTime(w.last), lifetimeMinutes, venues: [...w.venues].sort(),
      firstDistancePct: pct(w.firstDistance), lastDistancePct: pct(w.lastDistance), ...await classify(data, c, w.step) });
  }
  for (;;) {
    const answer = { coin: data.coin, instruments: ids, from: minuteTime(win.from), to: minuteTime(win.to), clipped: win.clipped,
      side, step: step || null, withinPct: within, minUsd: min ?? null, omittedWalls: found - walls.length, walls, coverage, sources, ...(omittedSources ? { omittedSources } : {}) };
    if (fit(answer).text.length <= ANSWER_CHARS) return answer;
    if (walls.length > 1) walls.pop();
    else if (coverage.gaps.length) { coverage.gaps.pop(); coverage.omittedGaps++; }
    else if (sources.length > 1) { sources.pop(); omittedSources++; }
    else throw new AskError('the depth metadata is too large; select fewer instruments');
  }
}

async function bookWalls(data: WallData, args: Args): Promise<McpToolResult> {
  const archive = data.rtbArchives?.heatmap ? depthArchiveReader(data.rtbArchives.heatmap) : undefined;
  const win = windowOf(args, data, !!archive?.markets.length, 7);
  const ids = instrumentsOf(args, [...new Set([...Object.keys(data.depth.coverage()), ...(archive?.markets ?? [])])], 'depth');
  const side = choice(args.side, 'side', ['bid', 'ask', 'both'] as const, 'both');
  const { min_usd: min, within_pct: within = 3 } = args;
  if (min !== undefined && (typeof min !== 'number' || !Number.isFinite(min) || min <= 0)) throw new AskError('min_usd must be a positive finite number');
  if (typeof within !== 'number' || !(within > 0 && within <= 10)) throw new AskError('within_pct must be greater than 0 and at most 10');
  const limit = count(args.limit, 'limit', 20, MAX_WALLS);
  return fit(await readBookWalls(data, ids, win, limit, side, within, min));
}

export function bookWallTool(data: WallData): McpTool {
  return { name: 'rtb_book_walls', title: 'Large resting liquidity from local depth',
    description: 'Finds BTC wall episodes by USD on local minute-average depth; reports coverage and whether a disappearing bucket looks pulled, filled, or unclear. Recorder and published depth archives only, up to 7 days per request. Archived walls are observations, not classified removals or exact order lifetimes.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['from', 'to'], properties: {
      instrument: { type: 'string', description: 'One recorded market id; omit both instrument selectors for all held depth markets.' },
      instruments: { type: 'array', minItems: 1, maxItems: MAX_PROFILE_INSTRUMENTS, items: { type: 'string' }, description: 'Recorded market ids, instead of instrument.' },
      from: timeSchema, to: timeSchema,
      side: { type: 'string', enum: ['bid', 'ask', 'both'], default: 'both' },
      min_usd: { type: 'number', exclusiveMinimum: 0, description: 'Minimum USD per bucket. Default: max($250,000, four times the minute-side lower median within the band).' },
      within_pct: { type: 'number', exclusiveMinimum: 0, maximum: 10, default: 3, description: 'Maximum absolute percent distance from the local minute reference.' },
      limit: { type: 'integer', minimum: 1, maximum: MAX_WALLS, default: 20 },
    } },
    run: async args => { try { return await bookWalls(data, args); } catch (error) { return refusal(error); } },
  };
}
