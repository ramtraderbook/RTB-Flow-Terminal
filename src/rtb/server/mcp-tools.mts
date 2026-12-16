import { familyKey, venueOfInstrument } from '../../shared/families.ts';
import { MAX_PROFILE_INSTRUMENTS, type FootprintRecorder, type ProfileInstrument } from '../../shared/footprint.ts';
import { levelsOf, rowOf } from '../../shared/profile.ts';
import { ANSWER_CHARS, AskError, fit, minuteTime, refusal, sig, timeOf, type Args } from '../../server/v2/mcp-ask.mts';
import type { McpData } from '../../server/v2/mcp-tools.mts';
import type { McpTool, McpToolResult } from '../../server/v2/mcp.mts';

const MINUTE = 60_000, HOUR = 60 * MINUTE;
const MAX_ROWS = 300, MAX_GAPS = 32;
const ceilMinute = (t: number) => Math.ceil(t / MINUTE) * MINUTE;
const floorMinute = (t: number) => Math.floor(t / MINUTE) * MINUTE;

interface RtbData extends Pick<McpData, 'now' | 'keepMs' | 'coin'> {
  footprint: Pick<FootprintRecorder, 'instruments' | 'holds' | 'prepare' | 'profileYielding'>;
}

function instrumentsOf(args: Args, recorded: string[]): string[] {
  if (args.instrument !== undefined && args.instruments !== undefined) throw new AskError('use instrument or instruments, not both');
  const chosen = args.instrument !== undefined ? [args.instrument] : args.instruments;
  if (chosen !== undefined && (!Array.isArray(chosen) || !chosen.length || chosen.length > MAX_PROFILE_INSTRUMENTS
    || !chosen.every((id): id is string => typeof id === 'string' && id.length > 0))) {
    throw new AskError(`instrument must be an id, or instruments a non-empty list of at most ${MAX_PROFILE_INSTRUMENTS} ids`);
  }
  const known = recorded.sort(), ids: string[] = chosen === undefined ? known : [...new Set<string>(chosen)].sort();
  const unknown = ids.find(id => !known.includes(id));
  if (unknown !== undefined) throw new AskError(`no recorded footprint for ${unknown.slice(0, 100)}; instruments with footprint: ${known.join(', ').slice(0, 2000) || 'none'}`);
  if (ids.length > MAX_PROFILE_INSTRUMENTS) throw new AskError(`select at most ${MAX_PROFILE_INSTRUMENTS} recorded instruments`);
  return ids;
}

function windowOf(args: Args, { now, keepMs }: RtbData) {
  const start = timeOf(args.from, 'from'), end = timeOf(args.to, 'to'), clock = now();
  if (start === null || end === null) throw new AskError('from and to are required');
  if (start > 8.64e15 || end > 8.64e15) throw new AskError('from and to must be valid dates');
  const a = ceilMinute(start), b = floorMinute(end);
  const from = Math.max(a, ceilMinute(clock - keepMs)), to = Math.min(b, floorMinute(clock));
  if (to <= from) throw new AskError('the window is empty: from must be before to and include a whole minute within the last 7 days');
  return { from, to, clipped: from !== start || to !== end, requestedMinutes: (b - a) / MINUTE };
}

/** A gap is a clipped-window stretch where at least one selected instrument has no footprint minute. Quiet and missing are indistinguishable here. */
function coverageOf(footprint: RtbData['footprint'], ids: string[], { from, to, requestedMinutes }: ReturnType<typeof windowOf>) {
  const gaps: [string, string][] = [], counts = ids.map(() => 0);
  let recordedMinutes = 0, completeMinutes = 0, omittedGaps = 0, gapFrom = -1;
  const closeGap = (t: number) => {
    if (gapFrom < 0) return;
    if (gaps.length < MAX_GAPS) gaps.push([minuteTime(gapFrom), minuteTime(t)]);
    else omittedGaps++;
    gapFrom = -1;
  };
  for (let t = from; t < to; t += MINUTE) {
    let n = 0;
    for (let i = 0; i < ids.length; i++) if (footprint.holds(ids[i]!, t)) { counts[i]!++; n++; }
    if (n) recordedMinutes++;
    if (n > 0 && n === ids.length) { completeMinutes++; closeGap(t); }
    else if (gapFrom < 0) gapFrom = t;
  }
  closeGap(to);
  return { requestedMinutes, queriedMinutes: (to - from) / MINUTE, recordedMinutes, completeMinutes, gaps, omittedGaps,
    byInstrument: ids.map((id, i): [string, number] => [id, counts[i]!]) };
}

type Sides = [buy: number, sell: number];
const numberOf = (x: number) => {
  const rounded = sig(x, 12);
  return Number.isFinite(rounded) ? rounded : x;
};
const add = (buckets: Map<number, Sides>, key: number, buy: number, sell: number): void => {
  const cell = buckets.get(key);
  if (cell) { cell[0] += buy; cell[1] += sell; }
  else buckets.set(key, [buy, sell]);
};
const totalsOf = ([buy, sell]: Sides) => ({ buy: numberOf(buy), sell: numberOf(sell), delta: numberOf(buy - sell) });

function priceProfile(instruments: ProfileInstrument[], requestedStep: number | undefined, area: number) {
  const grid = Math.max(0, ...instruments.map(i => i.step));
  const initial = Math.max(grid, requestedStep ?? 0);
  const venueTotals = new Map<string, Sides>(), all: Sides = [0, 0];
  let step = initial, low = Infinity, high = -Infinity;
  for (const { id, step: fine, rows } of instruments) {
    const venue = familyKey(venueOfInstrument(id)), total = venueTotals.get(venue) ?? [0, 0];
    for (const [price, buy, sell] of rows) {
      const middle = price + fine / 2;
      low = Math.min(low, middle); high = Math.max(high, middle);
      total[0] += buy; total[1] += sell; all[0] += buy; all[1] += sell;
    }
    venueTotals.set(venue, total);
  }
  if (low <= high) while (rowOf(high, step) - rowOf(low, step) >= MAX_ROWS) step *= 2;

  let buckets = new Map<number, Sides>();
  for (const { step: fine, rows } of instruments) for (const [price, buy, sell] of rows) add(buckets, rowOf(price + fine / 2, step), buy, sell);
  const atStep = () => {
    const levels = levelsOf(new Map([...buckets].map(([key, [buy, sell]]) => [key, buy + sell])), step, area);
    return {
      step: step || null, merged: (requestedStep !== undefined && step > requestedStep) || step > initial,
      rows: [...buckets].sort(([a], [b]) => b - a).map(([row, [buy, sell]]) => [numberOf((row + 0.5) * step), numberOf(buy), numberOf(sell), numberOf(buy + sell), numberOf(buy - sell)]),
      poc: levels ? numberOf(levels.poc) : null, vah: levels ? numberOf(levels.vah) : null, val: levels ? numberOf(levels.val) : null,
    };
  };
  const byVenue = [...venueTotals].map(([venue, cell]) => {
    const { buy, sell, delta } = totalsOf(cell);
    return [venue, buy, sell, delta];
  });
  return { totals: totalsOf(all), byVenue, atStep, coarsen() {
    const wider = new Map<number, Sides>();
    for (const [key, [buy, sell]] of buckets) add(wider, Math.floor(key / 2), buy, sell);
    buckets = wider;
    step *= 2;
  } };
}

async function volumeProfile(data: RtbData, args: Args): Promise<McpToolResult> {
  const win = windowOf(args, data), footprint = data.footprint, ids = instrumentsOf(args, footprint.instruments);
  const { step, value_area: area = 0.7 } = args;
  if (step !== undefined && (typeof step !== 'number' || !Number.isFinite(step) || step <= 0)) throw new AskError('step must be a positive finite number');
  if (typeof area !== 'number' || !(area > 0 && area <= 1)) throw new AskError('value_area must be greater than 0 and at most 1');

  // Use the same paced local read as the by-price route. Read each native grid once; align cell centres on the common grid without inventing fills.
  await footprint.prepare(ids, win.from, win.to, HOUR);
  const coverage = coverageOf(footprint, ids, win);
  const { instruments } = await footprint.profileYielding(ids, win.from, win.to, 0);
  if (instruments.some((i, n) => i.minutes !== coverage.byInstrument[n]![1])) throw new AskError('footprint coverage changed during the read; try again');
  const profile = priceProfile(instruments, step, area);
  for (;;) {
    const price = profile.atStep();
    const answer = fit({ coin: data.coin, instruments: ids, from: minuteTime(win.from), to: minuteTime(win.to), clipped: win.clipped,
      step: price.step, merged: price.merged, valueArea: area, columns: ['price', 'buy', 'sell', 'total', 'delta'],
      rows: price.rows, poc: price.poc, vah: price.vah, val: price.val, totals: profile.totals,
      ...(ids.length > 1 ? { byVenue: profile.byVenue } : {}), coverage });
    if (answer.text.length <= ANSWER_CHARS) return answer;
    if (price.rows.length > 1) profile.coarsen();
    else if (coverage.gaps.length) { coverage.gaps.pop(); coverage.omittedGaps++; }
    else throw new AskError('the profile metadata is too large; select fewer instruments');
  }
}

/** RTB tools are local-only and use the recorder lane, never the membership data source. */
export function rtbMcpTools(data: RtbData): McpTool[] {
  const time = { type: ['string', 'number'], description: 'ISO 8601 UTC or epoch milliseconds.' };
  return [{ name: 'rtb_volume_profile', title: 'Volume by price from the local footprint',
    description: 'BTC taker buys, sells and delta in USD by price, POC, value area and footprint coverage. Free and local only; whole closed minutes from the last 7 days. Price buckets are merged as needed to fit the answer.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['from', 'to'], properties: {
      instrument: { type: 'string', description: 'One recorded market id (see get_coverage); omit both instrument selectors for all held footprint markets.' },
      instruments: { type: 'array', minItems: 1, maxItems: MAX_PROFILE_INSTRUMENTS, items: { type: 'string' }, description: 'Recorded market ids, instead of instrument.' },
      from: time, to: time,
      step: { type: 'number', exclusiveMinimum: 0, description: 'Price bucket width in USD. Default: widest selected footprint grid.' },
      value_area: { type: 'number', exclusiveMinimum: 0, maximum: 1, default: 0.7, description: 'Share of volume to include in the value area.' },
    } },
    run: async args => { try { return await volumeProfile(data, args); } catch (error) { return refusal(error); } },
  }];
}
