import { familyKey, venueOfInstrument } from '../../shared/families.ts';
import { MAX_PROFILE_INSTRUMENTS, type FootprintRecorder, type ProfileInstrument } from '../../shared/footprint.ts';
import { levelsOf, rowOf } from '../../shared/profile.ts';
import { ANSWER_CHARS, AskError, fit, minuteTime, refusal, sig, type Args } from '../../server/v2/mcp-ask.mts';
import type { McpTool, McpToolResult } from '../../server/v2/mcp.mts';
import { bookWallTool, type WallData } from './book-walls.mts';
import { coverageOf, instrumentsOf, timeSchema, windowOf, type RtbClock, type RtbWindow } from './mcp-inputs.mts';
import { sessionSummaryTool, type SessionData } from './session-summary.mts';
import { LIVE, orderflowReader } from './archive-reader.mts';
import { archiveProfile } from './archive-profile.mts';
import { MinuteMarks, sourceHoles, sourcePart } from './archive-sources.mts';

const MINUTE = 60_000, HOUR = 60 * MINUTE;
const MAX_ROWS = 300;

interface ProfileData extends RtbClock {
  footprint: Pick<FootprintRecorder, 'instruments' | 'holds' | 'prepare' | 'profileYielding'>;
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

async function readProfile(data: ProfileData, ids: string[], win: RtbWindow, step?: number, area = 0.7) {
  const footprint = data.footprint;
  // Use the same paced local read as the by-price route. Read each native grid once; align cell centres on the common grid without inventing fills.
  await footprint.prepare(ids, win.from, win.to, HOUR);
  const snapshot = new MinuteMarks(win.from, win.to);
  const liveCoverage = coverageOf(ids, win, (id, t) => {
    if (!footprint.holds(id, t)) return false;
    snapshot.mark(id, t); return true;
  });
  const liveHeld = snapshot.has;
  const { instruments } = await footprint.profileYielding(ids, win.from, win.to, 0);
  if (instruments.some((i, n) => i.minutes !== liveCoverage.byInstrument[n]![1])) throw new AskError('footprint coverage changed during the read; try again');
  // The yielded scan must agree with the snapshot before we use its minutes to exclude archive rows.
  for (const id of ids) for (let t = win.from; t < win.to; t += MINUTE) {
    if (footprint.holds(id, t) !== liveHeld(id, t)) throw new AskError('footprint coverage changed during the read; try again');
  }
  const root = data.rtbArchives?.orderflow;
  const archived = await archiveProfile(root ? orderflowReader(root) : undefined, ids, win, liveHeld, step);
  const coverage = archived.sources.length ? coverageOf(ids, win, (id, t) => liveHeld(id, t) || archived.held.has(id, t)) : liveCoverage;
  const firstLive = Math.min(...instruments.map(i => i.first ?? Infinity));
  const sources = [...archived.sources];
  if (firstLive < win.to || !sources.length) {
    const fine = Math.max(...instruments.map(i => i.step), 0);
    sources.push(sourcePart(firstLive < win.to ? LIVE : null, 'footprint', ids,
      sources.length ? firstLive : win.from, win.to, liveHeld, { minutes: 1, ...(fine > 0 ? { priceStepUsd: fine } : {}) }));
  }
  sources.push(...sourceHoles(sources, 'footprint', ids, win));
  sources.sort((a, b) => a.from.localeCompare(b.from));
  let omittedSources = Math.max(0, sources.length - 16);
  if (omittedSources) sources.splice(15, omittedSources);
  const profile = priceProfile([...instruments, ...archived.instruments], step, area);
  for (;;) {
    const price = profile.atStep();
    const answer = { coin: data.coin, instruments: ids, from: minuteTime(win.from), to: minuteTime(win.to), clipped: win.clipped,
      step: price.step, merged: price.merged, valueArea: area, columns: ['price', 'buy', 'sell', 'total', 'delta'],
      rows: price.rows, poc: price.poc, vah: price.vah, val: price.val, totals: profile.totals,
      ...(ids.length > 1 ? { byVenue: profile.byVenue } : {}), coverage, sources, ...(omittedSources ? { omittedSources } : {}) };
    if (fit(answer).text.length <= ANSWER_CHARS) return answer;
    if (price.rows.length > 1) profile.coarsen();
    else if (coverage.gaps.length) { coverage.gaps.pop(); coverage.omittedGaps++; }
    else if (sources.length > 1) { sources.pop(); omittedSources++; }
    else throw new AskError('the profile metadata is too large; select fewer instruments');
  }
}

async function volumeProfile(data: ProfileData, args: Args): Promise<McpToolResult> {
  const archive = data.rtbArchives?.orderflow ? orderflowReader(data.rtbArchives.orderflow) : undefined;
  const win = windowOf(args, data, !!archive?.markets.length);
  const ids = instrumentsOf(args, [...new Set([...data.footprint.instruments, ...(archive?.markets ?? [])])]);
  const { step, value_area: area = 0.7 } = args;
  if (step !== undefined && (typeof step !== 'number' || !Number.isFinite(step) || step <= 0)) throw new AskError('step must be a positive finite number');
  if (typeof area !== 'number' || !(area > 0 && area <= 1)) throw new AskError('value_area must be greater than 0 and at most 1');
  return fit(await readProfile(data, ids, win, step, area));
}

/** RTB tools are local-only and use the recorder lane, never the membership data source. */
export function rtbMcpTools(data: ProfileData & WallData & SessionData): McpTool[] {
  return [{ name: 'rtb_volume_profile', title: 'Volume by price from the local footprint',
    description: 'BTC taker buys, sells and delta in USD by price, POC, value area and footprint coverage. Free and local only; whole closed minutes from the recorder and published archives (up to 90 days per request). Price buckets are merged as needed to fit the answer.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['from', 'to'], properties: {
      instrument: { type: 'string', description: 'One recorded market id (see get_coverage); omit both instrument selectors for all held footprint markets.' },
      instruments: { type: 'array', minItems: 1, maxItems: MAX_PROFILE_INSTRUMENTS, items: { type: 'string' }, description: 'Recorded market ids, instead of instrument.' },
      from: timeSchema, to: timeSchema,
      step: { type: 'number', exclusiveMinimum: 0, description: 'Price bucket width in USD. Default: widest selected footprint grid.' },
      value_area: { type: 'number', exclusiveMinimum: 0, maximum: 1, default: 0.7, description: 'Share of volume to include in the value area.' },
    } },
    run: async args => { try { return await volumeProfile(data, args); } catch (error) { return refusal(error); } },
  }, bookWallTool(data), sessionSummaryTool(data, (ids, win) => readProfile(data, ids, win))];
}
