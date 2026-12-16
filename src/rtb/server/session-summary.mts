import { peakOf } from '../../shared/absorption.ts';
import { venueOfInstrument } from '../../shared/families.ts';
import { addMinute, addPrice, emptyPath, venueOf } from './archive-flow.mts';
import { archiveSession, largestFirst, type ArchivedSession } from './archive-session.mts';
import { DAY, LIVE, orderflowReader } from './archive-reader.mts';
import { sourceHoles, sourcePart, type SourcePart } from './archive-sources.mts';
import { depthArchiveReader } from './depth-archive-reader.mts';
import type { FlowRecorder } from '../../shared/flow.ts';
import { MAX_PROFILE_INSTRUMENTS, type FootprintRecorder } from '../../shared/footprint.ts';
import { LIQUIDATION_COVERAGE, LIQUIDATIONS_PER_ANSWER, type Liquidation } from '../../shared/liquidations.ts';
import { PRINTS_PER_ANSWER } from '../../shared/prints.ts';
import { COLUMN_MS as MINUTE } from '../../shared/recorder.ts';
import { ANSWER_CHARS, AskError, count, fit, minuteTime, pct, refusal, secondTime, sig, usd, type Args } from '../../server/v2/mcp-ask.mts';
import type { McpData } from '../../server/v2/mcp-tools.mts';
import type { McpTool } from '../../server/v2/mcp.mts';
import { LIQUIDATION_SLICE_MS, ORDER_SLICE_MS, TURN_MS, letGo, slicesOf } from '../../server/v2/paced-read.mts';
import { readBookWalls, type WallData } from './book-walls.mts';
import { coverageOf, instrumentsOf, liveEdge, timeSchema, windowOf, type RtbWindow } from './mcp-inputs.mts';

const MAX_TOP = 20, MAX_GAPS = 12;
const FLOW_COLUMNS = ['buyUsd', 'sellUsd', 'deltaUsd', 'cvdMinUsd', 'cvdMaxUsd', 'cvdCloseUsd', 'volumeSharePct'];
const EVENT_COLUMNS = ['at', 'venue', 'instrument', 'side', 'price', 'usd'];
const minuteOf = (t: number) => Math.floor(t / MINUTE) * MINUTE;

export interface SessionData extends WallData {
  mcp: Pick<McpData, 'markets' | 'candleMarkets' | 'candlesPaced' | 'flowMinutes' | 'prints' | 'liquidations'>;
  flow: Pick<FlowRecorder, 'instruments' | 'hasMinute'>;
  footprint: WallData['footprint'] & Pick<FootprintRecorder, 'instruments'>;
}
type Coverage = ReturnType<typeof coverageOf>;
type ProfileReader = (ids: string[], win: RtbWindow) => Promise<{ step: number | null; poc: number | null; vah: number | null; val: number | null; coverage: Coverage; sources: SourcePart[] }>;

/** An actual minute can be zero; a zero-filled slot without a row in the recorder is a gap. */
function readFlow(data: SessionData, ids: string[], win: RtbWindow, live: RtbWindow, old: ArchivedSession) {
  const frame = live.to > live.from ? data.mcp.flowMinutes(ids, live.from, live.to) : { instruments: [] };
  const series = new Map(frame.instruments.map(s => [s.id, s]));
  const paths = old.flows, total = old.total;
  const venues = [...paths.entries()].map(([venue, p]) => ({ venue, p, buy: 0, sell: 0, seen: false }));
  const indices = new Map(venues.map((v, i) => [v.venue, i]));
  const lanes = ids.map(id => ({ id, row: series.get(id), v: venues[indices.get(venueOf(id))!]! }));
  const coverage = coverageOf(ids, win, (id, t) => t >= live.from ? data.flow.hasMinute(id, t) : old.presence.flow.has(id, t), MAX_GAPS);
  for (let t = live.from; t < live.to; t += MINUTE) {
    let buy = 0, sell = 0, seen = false;
    for (const lane of lanes) {
      if (!data.flow.hasMinute(lane.id, t)) continue;
      const s = lane.row, i = s ? (t - s.t0) / MINUTE : -1;
      if (!s || i < 0 || i >= s.buy.length) continue;
      const b = s.buy[i]!, a = s.sell[i]!;
      lane.v.buy += b; lane.v.sell += a; lane.v.seen = true;
      buy += b; sell += a; seen = true;
    }
    for (const v of venues) if (v.seen) { addMinute(v.p, v.buy, v.sell); v.buy = 0; v.sell = 0; v.seen = false; }
    if (seen) addMinute(total, buy, sell);
  }
  const gross = total.buy + total.sell;
  const rowOf = (p: ReturnType<typeof emptyPath>) => p.seen ? [usd(p.buy), usd(p.sell), usd(p.close), usd(p.min), usd(p.max), usd(p.close), gross > 0 ? pct(100 * (p.buy + p.sell) / gross) : null] : null;
  return { flow: { columns: FLOW_COLUMNS, total: rowOf(total), byVenue: venues.map(v => [v.venue, ...(rowOf(v.p) ?? FLOW_COLUMNS.map(() => null))]) },
    coverage, delta: total.seen ? total.close : null, series };
}

type PriceBar = [t: number, open: number, high: number, low: number, close: number, ...rest: (number | undefined)[]];

async function readPrice(data: SessionData, ids: string[], win: RtbWindow, live: RtbWindow, series: ReturnType<typeof readFlow>['series'], old: ArchivedSession) {
  const ordered = ids.includes('binance:BTCUSDT') ? ['binance:BTCUSDT', ...ids.filter(id => id !== 'binance:BTCUSDT')] : ids;
  const report = (instrument: string, bars: PriceBar[], source: 'local_1m_candles' | 'flow_minute_marks') => {
    const first = bars[0]!, last = bars.at(-1)!;
    const held = new Set<number>();
    let high = -Infinity, low = Infinity;
    for (const b of bars) { high = Math.max(high, b[2]); low = Math.min(low, b[3]); held.add(b[0]); }
    const change = last[4] - first[1];
    return { price: { instrument, source, open: sig(first[1]), high: sig(high), low: sig(low), close: sig(last[4]), changePct: pct(change / first[1] * 100),
      first: minuteTime(first[0]), last: minuteTime(last[0]) }, change: bars.length >= 2 ? change : null,
      liveHeld: (_id: string, t: number) => held.has(t), coverage: coverageOf([instrument], win, (_id, t) => held.has(t), MAX_GAPS) };
  };
  if (old.prices.size) for (const id of ordered) {
    const archived = old.prices.get(id);
    if (!archived) continue;
    const combined = new Map([[id, { ...archived }]]), flow = series.get(id), seen = new Set<number>();
    if (flow) for (let i = 0; i < flow.px.length; i++) {
      const p = flow.px[i]!, t = flow.t0 + i * MINUTE;
      if (p > 0) { seen.add(t); addPrice(combined, id, t, p); }
    }
    const m = combined.get(id)!, change = m.close - m.open;
    return { price: { instrument: id, source: 'flow_minute_marks', open: sig(m.open), high: sig(m.high), low: sig(m.low), close: sig(m.close),
      changePct: pct(change / m.open * 100), first: minuteTime(m.first), last: minuteTime(m.last) }, change: m.count >= 2 ? change : null,
      liveHeld: (_id: string, t: number) => seen.has(t), coverage: coverageOf([id], win, (_id, t) => seen.has(t) || old.presence.price.has(id, t), MAX_GAPS) };
  }
  for (const id of ordered) {
    const bars = live.to > live.from ? await data.mcp.candlesPaced(id, MINUTE, live.from, live.to) : [];
    if (bars.length) return report(id, bars, 'local_1m_candles');
  }
  for (const id of ordered) {
    const flow = series.get(id), bars: PriceBar[] = [];
    if (flow) for (let i = 0; i < flow.px.length; i++) {
      const p = flow.px[i]!;
      if (p > 0) bars.push([flow.t0 + i * MINUTE, p, p, p, p]);
    }
    if (bars.length) return report(id, bars, 'flow_minute_marks');
  }
  return { price: null, change: null, liveHeld: () => false, coverage: coverageOf([], win, () => false, MAX_GAPS) };
}

type Event = { t: number; id: string; usd: number };

/** Use the existing paced MCP event accessors. Split a capped slice before filtering or totaling, never sum a parent and its children. */
async function scanEvents<T extends Event>(win: RtbWindow, ids: Set<string>, top: number, cap: number, slice: number,
  read: (from: number, to: number, min: number, limit: number) => Promise<T[]>, take?: (row: T) => void) {
  let kept: T[] = [], capped = false, turn = performance.now();
  const scan = async (from: number, to: number): Promise<void> => {
    if (performance.now() - turn >= TURN_MS) { await letGo(); turn = performance.now(); }
    const rows = await read(from, to, 0, cap);
    if (rows.length >= cap) {
      const split = minuteOf((from + to) / 2);
      if (split > from) { await scan(from, split); await scan(split, to); return; }
      capped = true;
    }
    for (const row of rows) if (ids.has(row.id)) { take?.(row); kept.push(row); }
    if (kept.length > top) kept = kept.sort(largestFirst).slice(0, top);
  };
  if (ids.size) for (const [from, to] of slicesOf(win.from, win.to, slice)) await scan(from, to);
  return { top: kept.sort(largestFirst), capped };
}

const eventRow = (e: Event & { price: number; side: string }) => [secondTime(e.t), venueOf(e.id), e.id, e.side, sig(e.price), usd(e.usd)];
function mark(known: Map<string, Set<number>>, id: string, t: number): void {
  let set = known.get(id);
  if (!set) { set = new Set(); known.set(id, set); }
  set.add(t);
}

async function readLiquidations(data: SessionData, ids: string[], win: RtbWindow, live: RtbWindow, old: ArchivedSession, top: number) {
  const kinds = new Map(data.mcp.markets().map(m => [m.id, m.kind]));
  const reporting = ids.filter(id => LIQUIDATION_COVERAGE[venueOf(id)] && kinds.get(id) !== 'spot' && !venueOfInstrument(id).endsWith('spot') && !id.endsWith(':spot'));
  const minuteHits = new Map<string, Set<number>>();
  const total = { longUsd: null as number | null, shortUsd: null as number | null };
  const venues = new Map<string, typeof total>([...new Set(ids.map(venueOf))].map(venue => [venue, { longUsd: null, shortUsd: null }]));
  for (const [v, c] of old.liqTotals) {
    venues.set(v, { ...c });
    if (c.longUsd !== null) total.longUsd = (total.longUsd ?? 0) + c.longUsd;
    if (c.shortUsd !== null) total.shortUsd = (total.shortUsd ?? 0) + c.shortUsd;
  }
  const rows = await scanEvents<Liquidation>(live, new Set(ids), top, LIQUIDATIONS_PER_ANSWER, LIQUIDATION_SLICE_MS, data.mcp.liquidations, l => {
    mark(minuteHits, l.id, minuteOf(l.t));
    const key = l.side === 'long' ? 'longUsd' : 'shortUsd', market = venues.get(venueOf(l.id))!;
    market[key] = (market[key] ?? 0) + l.usd; total[key] = (total[key] ?? 0) + l.usd;
  });
  const observed = [...new Set([...reporting, ...minuteHits.keys(), ...old.sources.filter(p => p.metric === 'liquidations').flatMap(p => p.markets)])].sort();
  const round = (n: number | null) => n === null ? null : usd(n);
  return { liveHeld: (id: string, t: number) => minuteHits.get(id)?.has(t) ?? false,
    summary: { total: { longUsd: round(total.longUsd), shortUsd: round(total.shortUsd) },
    byVenue: [...venues].map(([venue, v]) => [venue, round(v.longUsd), round(v.shortUsd)]), top: [...rows.top, ...old.liquidations].sort(largestFirst).slice(0, top).map(eventRow) },
    coverage: { ...coverageOf(observed, win, (id, t) => (minuteHits.get(id)?.has(t) ?? false) || old.presence.liquidations.has(id, t), MAX_GAPS), basis: 'stored_event_minutes',
      reporting: reporting.map(id => [id, LIQUIDATION_COVERAGE[venueOf(id)]]), capped: rows.capped } };
}

function printCoverage(data: SessionData, ids: string[], win: RtbWindow, live: RtbWindow, old: ArchivedSession, capped: boolean,
  eventMinutes: Map<string, Set<number>>) {
  const minutes = new Map<string, Set<number>>();
  for (const id of ids) for (const [from, to] of data.tradeCoverage.covered(id, live.from, live.to)) {
    for (let t = Math.ceil(from / MINUTE) * MINUTE; t + MINUTE <= to; t += MINUTE) mark(minutes, id, t);
  }
  return { liveHeld: (id: string, t: number) => (minutes.get(id)?.has(t) ?? false) || (eventMinutes.get(id)?.has(t) ?? false),
    coverage: { ...coverageOf(ids, win, (id, t) => (minutes.get(id)?.has(t) ?? false) || old.presence.prints.has(id, t), MAX_GAPS),
      basis: old.sources.some(p => p.metric === 'prints') ? 'trade_listener_or_stored_print_minutes' : 'trade_listener_not_print_feed', capped } };
}

async function readAbsorptions(data: SessionData, ids: string[], win: RtbWindow, live: RtbWindow, old: ArchivedSession, top: number) {
  const { groups, minutes, capped, floors } = live.from < live.to
    ? await data.absorption.query(ids, ids.map(() => 0), live.from, live.to, top, live.from)
    : { groups: [], minutes: [], capped: [], floors: {} as Record<string, number> };
  const held = new Map<string, Set<number>>();
  for (const m of minutes) if (m.t < win.to) mark(held, m.id, m.t);
  for (const [id, floor] of Object.entries(old.floors)) floors[id] = Math.max(floor, floors[id] ?? 0);
  const events = [...groups.map(g => ({ ...g, t: g.t0, usd: peakOf(g) })), ...old.absorption].sort(largestFirst).slice(0, top).map(eventRow);
  const coverage = { ...coverageOf(ids, win, (id, t) => (held.get(id)?.has(t) ?? false) || old.presence.absorption.has(id, t), MAX_GAPS), basis: 'settled_absorption_minutes', capped, floors };
  for (const g of groups) mark(held, g.id, minuteOf(g.t0));
  return { events, coverage, liveHeld: (id: string, t: number) => held.get(id)?.has(t) ?? false };
}

/** The one instrument list in the header gives every coverage count its identity without repeating dozens of IDs per source. */
function compact<T extends Coverage>(coverage: T, ids: readonly string[]) {
  const { byInstrument, ...rest } = coverage;
  const counts = new Map(byInstrument);
  return { ...rest, minutesByInstrument: ids.map(id => counts.get(id) ?? null) };
}

async function sessionSummary(data: SessionData, profileOf: ProfileReader, args: Args) {
  const archive = data.rtbArchives?.orderflow ? orderflowReader(data.rtbArchives.orderflow) : undefined;
  const depthArchive = data.rtbArchives?.heatmap ? depthArchiveReader(data.rtbArchives.heatmap) : undefined;
  const win = windowOf(args, data, !!(archive?.markets.length || depthArchive?.markets.length));
  const live = { ...win, from: Math.min(win.to, Math.max(win.from, liveEdge(data))) };
  if (args.top !== undefined && typeof args.top !== 'number') throw new AskError(`top must be a whole number from 1 to ${MAX_TOP}`);
  const top = count(args.top, 'top', 10, MAX_TOP);
  const { include_walls: include = true } = args;
  if (typeof include !== 'boolean') throw new AskError('include_walls must be a boolean');
  const depthIds = [...new Set([...Object.keys(data.depth.coverage()), ...(depthArchive?.markets ?? [])])];
  const markets = [...new Set([...data.mcp.candleMarkets(), ...data.flow.instruments, ...data.footprint.instruments, ...depthIds, ...(archive?.markets ?? [])])];
  const ids = instrumentsOf(args, markets, 'data');
  const old = await archiveSession(archive, ids, win, live.from, top);
  const flow = readFlow(data, ids, win, live, old), price = await readPrice(data, ids, win, live, flow.series, old);
  const printed = new Map<string, Set<number>>();
  const prints = await scanEvents(live, new Set(ids), top, PRINTS_PER_ANSWER, ORDER_SLICE_MS, data.mcp.prints, p => mark(printed, p.id, minuteOf(p.t)));
  const print = printCoverage(data, ids, win, live, old, prints.capped, printed);
  const liquidations = await readLiquidations(data, ids, win, live, old, top);
  const absorption = await readAbsorptions(data, ids, win, live, old, top);
  const profile = await profileOf(ids, win);
  const walls = include && win.to - win.from <= 7 * DAY ? await readBookWalls(data, ids.filter(id => depthIds.includes(id)), win, 5) : null;
  const parts = [...profile.sources, ...old.sources, ...(walls?.sources ?? [])];
  const liveDetails: SourcePart[] = [];
  if (live.from < live.to) {
    parts.push(sourcePart(LIVE, 'flow', ids, live.from, live.to, (id, t) => data.flow.hasMinute(id, t)));
    const addLive = (metric: string, markets: string[], held: (id: string, t: number) => boolean, storedAs: string) => {
      const p = sourcePart(LIVE, metric, markets, live.from, live.to, held, { minutes: 1, storedAs });
      if (p.source) liveDetails.push(p);
    };
    if (price.price) addLive('price', [price.price.instrument], price.liveHeld, price.price.source);
    addLive('prints', ids, print.liveHeld, 'trade listener or stored print minutes');
    addLive('liquidations', ids, liquidations.liveHeld, 'stored event minutes');
    addLive('absorption', ids, absorption.liveHeld, 'settled minutes or stored groups');
  }
  parts.push(...sourceHoles(parts, 'flow', ids, win));
  parts.sort((a, b) => a.from.localeCompare(b.from));
  const free = 16 - liveDetails.length;
  const sources = [...(parts.length > free ? [...parts.slice(0, free - 1), parts.at(-1)!] : parts), ...liveDetails];
  const divergence = price.change !== null && flow.delta !== null && price.change * flow.delta < 0
    ? price.change > 0 ? 'price_up_delta_down' : 'price_down_delta_up' : null;
  const result = { coin: data.coin, instruments: ids, from: minuteTime(win.from), to: minuteTime(win.to), clipped: win.clipped,
    price: price.price, flow: flow.flow, divergence, eventColumns: EVENT_COLUMNS, absorptionColumns: [...EVENT_COLUMNS.slice(0, -1), 'peakUsd'],
    prints: [...prints.top, ...old.prints].sort(largestFirst).slice(0, top).map(eventRow), liquidations: liquidations.summary, absorptions: absorption.events,
    ...(old.oi.length ? { archivedOpenInterest: old.oi } : {}), sources, omittedSources: parts.length + liveDetails.length - sources.length,
    profile: { step: profile.step, poc: profile.poc, vah: profile.vah, val: profile.val },
    walls: walls?.walls ?? null, wallStep: walls?.step ?? null, omittedWalls: walls?.omittedWalls ?? null,
    ...(include && !walls ? { wallsNote: 'Walls require a window of at most 7 days.' } : {}),
    coverage: { price: compact(price.coverage, ids), flow: compact(flow.coverage, ids), prints: compact(print.coverage, ids),
      liquidations: compact(liquidations.coverage, ids), absorption: compact(absorption.coverage, ids), footprint: compact(profile.coverage, ids),
      depth: walls ? compact(walls.coverage, ids) : null }, truncatedForSize: false };
  for (;;) {
    const answer = fit(result);
    if (answer.text.length <= ANSWER_CHARS) return answer;
    result.truncatedForSize = true;
    const lists = [result.prints, result.liquidations.top, result.absorptions, result.walls ?? []].sort((a, b) => b.length - a.length);
    const events = lists[0]!;
    if (events.length > 1) { events.pop(); if (events === result.walls) result.omittedWalls!++; continue; }
    const coverage = Object.values(result.coverage).filter(c => c !== null).sort((a, b) => b.gaps.length - a.gaps.length)[0]!;
    if (coverage.gaps.length) { coverage.gaps.pop(); coverage.omittedGaps++; continue; }
    if (sources.length > 1) {
      let index = sources.length - 1;
      while (index >= 0 && liveDetails.includes(sources[index]!)) index--;
      sources.splice(index < 0 ? sources.length - 1 : index, 1);
      result.omittedSources++; continue;
    }
    if (old.oi.length > 1) { old.oi.pop(); continue; }
    throw new AskError('the session metadata is too large; select fewer instruments');
  }
}

export function sessionSummaryTool(data: SessionData, profileOf: ProfileReader): McpTool {
  return { name: 'rtb_session_summary', title: 'Summarize a local BTC session',
    description: 'Recorded BTC price, taker flow and divergence, large orders, liquidations, absorption, volume levels and optional book walls over a range. Local recorder and published archives only, up to 90 days per request; gaps reported by source.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['from', 'to'], properties: {
      instrument: { type: 'string', description: 'One recorded market id; omit both instrument selectors for all held BTC markets.' },
      instruments: { type: 'array', minItems: 1, maxItems: MAX_PROFILE_INSTRUMENTS, items: { type: 'string' }, description: 'Recorded market ids, instead of instrument.' },
      from: timeSchema, to: timeSchema, top: { type: 'integer', minimum: 1, maximum: MAX_TOP, default: 10 },
      include_walls: { type: 'boolean', default: true },
    } },
    run: async args => { try { return await sessionSummary(data, profileOf, args); } catch (error) { return refusal(error); } },
  };
}
