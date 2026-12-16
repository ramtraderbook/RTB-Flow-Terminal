import { MAX_PROFILE_INSTRUMENTS } from '../../shared/footprint.ts';
import { COLUMN_MS } from '../../shared/recorder.ts';
import { AskError, minuteTime, timeOf, type Args } from '../../server/v2/mcp-ask.mts';
import type { McpData } from '../../server/v2/mcp-tools.mts';

export type RtbClock = Pick<McpData, 'now' | 'keepMs' | 'coin'> & { rtbArchives?: { orderflow?: string; heatmap?: string } };
export const liveEdge = (d: RtbClock): number => Math.ceil((d.now() - d.keepMs) / COLUMN_MS) * COLUMN_MS;

export const timeSchema = { type: ['string', 'number'], description: 'ISO 8601 UTC or epoch milliseconds.' };

export function instrumentsOf(args: Args, recorded: string[], metric = 'footprint'): string[] {
  if (args.instrument !== undefined && args.instruments !== undefined) throw new AskError('use instrument or instruments, not both');
  const chosen = args.instrument !== undefined ? [args.instrument] : args.instruments;
  if (chosen !== undefined && (!Array.isArray(chosen) || !chosen.length || chosen.length > MAX_PROFILE_INSTRUMENTS
    || !chosen.every((id): id is string => typeof id === 'string' && id.length > 0))) {
    throw new AskError(`instrument must be an id, or instruments a non-empty list of at most ${MAX_PROFILE_INSTRUMENTS} ids`);
  }
  const known = recorded.sort(), ids: string[] = chosen === undefined ? known : [...new Set<string>(chosen)].sort();
  const unknown = ids.find(id => !known.includes(id));
  if (unknown !== undefined) throw new AskError(`no recorded ${metric} for ${unknown.slice(0, 100)}; instruments with ${metric}: ${known.join(', ').slice(0, 2000) || 'none'}`);
  if (ids.length > MAX_PROFILE_INSTRUMENTS) throw new AskError(`select at most ${MAX_PROFILE_INSTRUMENTS} recorded instruments`);
  return ids;
}

const ceilMinute = (t: number) => Math.ceil(t / COLUMN_MS) * COLUMN_MS;
const floorMinute = (t: number) => Math.floor(t / COLUMN_MS) * COLUMN_MS;

export function windowOf(args: Args, { now, keepMs }: RtbClock, archive = false, maxDays = 90) {
  const start = timeOf(args.from, 'from'), end = timeOf(args.to, 'to'), clock = now();
  if (start === null || end === null) throw new AskError('from and to are required');
  if (start > 8.64e15 || end > 8.64e15) throw new AskError('from and to must be valid dates');
  const a = ceilMinute(start), b = floorMinute(end);
  if (b - a > maxDays * 1440 * COLUMN_MS) throw new AskError(`the window must not exceed ${maxDays} days`);
  const from = archive ? a : Math.max(a, ceilMinute(clock - keepMs)), to = Math.min(b, floorMinute(clock));
  if (to <= from) throw new AskError(archive
    ? 'the window is empty: from must be before to and include a whole closed minute'
    : 'the window is empty: from must be before to and include a whole minute within the last 7 days');
  return { from, to, clipped: from !== start || to !== end, requestedMinutes: (b - a) / COLUMN_MS };
}

export type RtbWindow = ReturnType<typeof windowOf>;

/** A gap is a stretch where at least one selected source lacks an observation on the requested metric. */
export function coverageOf(ids: readonly string[], { from, to, requestedMinutes }: RtbWindow, held: (id: string, t: number) => boolean, maxGaps = 32) {
  const gaps: [string, string][] = [], counts = ids.map(() => 0);
  let recordedMinutes = 0, completeMinutes = 0, omittedGaps = 0, gapFrom = -1;
  const closeGap = (t: number) => {
    if (gapFrom < 0) return;
    if (gaps.length < maxGaps) gaps.push([minuteTime(gapFrom), minuteTime(t)]);
    else omittedGaps++;
    gapFrom = -1;
  };
  for (let t = from; t < to; t += COLUMN_MS) {
    let n = 0;
    for (let i = 0; i < ids.length; i++) if (held(ids[i]!, t)) { counts[i]!++; n++; }
    if (n) recordedMinutes++;
    if (n > 0 && n === ids.length) { completeMinutes++; closeGap(t); }
    else if (gapFrom < 0) gapFrom = t;
  }
  closeGap(to);
  return { requestedMinutes, queriedMinutes: (to - from) / COLUMN_MS, recordedMinutes, completeMinutes, gaps, omittedGaps,
    byInstrument: ids.map((id, i): [string, number] => [id, counts[i]!]) };
}
