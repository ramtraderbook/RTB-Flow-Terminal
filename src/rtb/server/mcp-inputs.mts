import { MAX_PROFILE_INSTRUMENTS } from '../../shared/footprint.ts';
import { COLUMN_MS } from '../../shared/recorder.ts';
import { AskError, timeOf, type Args } from '../../server/v2/mcp-ask.mts';
import type { McpData } from '../../server/v2/mcp-tools.mts';

export type RtbClock = Pick<McpData, 'now' | 'keepMs' | 'coin'>;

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

export function windowOf(args: Args, { now, keepMs }: RtbClock) {
  const start = timeOf(args.from, 'from'), end = timeOf(args.to, 'to'), clock = now();
  if (start === null || end === null) throw new AskError('from and to are required');
  if (start > 8.64e15 || end > 8.64e15) throw new AskError('from and to must be valid dates');
  const a = ceilMinute(start), b = floorMinute(end);
  const from = Math.max(a, ceilMinute(clock - keepMs)), to = Math.min(b, floorMinute(clock));
  if (to <= from) throw new AskError('the window is empty: from must be before to and include a whole minute within the last 7 days');
  return { from, to, clipped: from !== start || to !== end, requestedMinutes: (b - a) / COLUMN_MS };
}
