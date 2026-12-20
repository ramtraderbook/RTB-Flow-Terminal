import { peakOf } from '../../shared/absorption.ts';
import type { Liquidation } from '../../shared/liquidations.ts';
import type { Print } from '../../shared/prints.ts';
import { DAY, sectionSourceLabel, type OrderArchive } from './archive-reader.mts';
import type { OrderflowSection } from '../orderflow/day.mts';
import { addPrice, addMinute, emptyPath, minuteTotals, venueOf, type Marks } from './archive-flow.mts';
import { addSource, MinuteMarks, sourcePart, type SourcePart } from './archive-sources.mts';
import type { RtbWindow } from './mcp-inputs.mts';

const M = 60_000;
type Event = { t: number; usd: number };
export const largestFirst = (a: Event, b: Event) => b.usd - a.usd || b.t - a.t;
function keep<T extends Event>(rows: T[], row: T, top: number): void {
  rows.push(row);
  if (rows.length >= 2 * top) rows.sort(largestFirst).length = top;
}
export interface OiSpan {
  instrument: string; intervalMinutes: number; bars: number;
  firstBase: number; lastBase: number; firstQuote: number | null; lastQuote: number | null;
}

/** Only compact paths, presence bitmaps, OI endpoints and top events survive a day's read. */
export async function archiveSession(reader: OrderArchive | undefined, ids: string[], win: RtbWindow, liveFrom: number, top: number) {
  const flows = new Map(ids.map(id => [venueOf(id), emptyPath()])), total = emptyPath(), selected = new Set(ids);
  const prices = new Map<string, Marks>();
  const prints: Print[] = [], liquidations: Liquidation[] = [], absorption: (Event & { id: string; side: string; price: number })[] = [];
  const liqTotals = new Map<string, { longUsd: number | null; shortUsd: number | null }>();
  type OiDay = { source: string; from: number; to: number; marks: MinuteMarks };
  const oi = new Map<string, { span: OiSpan; days: Map<number, OiDay> }>();
  const presence = { flow: new MinuteMarks(win.from, win.to), price: new MinuteMarks(win.from, win.to), prints: new MinuteMarks(win.from, win.to),
    liquidations: new MinuteMarks(win.from, win.to), absorption: new MinuteMarks(win.from, win.to) };
  const sources: SourcePart[] = [], floors: Record<string, number> = Object.create(null);
  const stop = Math.min(win.to, liveFrom);
  const metricSection: Record<keyof typeof presence, OrderflowSection> = { flow: 'flow', price: 'flow', prints: 'prints', liquidations: 'liquidations', absorption: 'absorption' };
  if (reader && stop > win.from) for await (const { data } of reader.days(win.from, stop, { sections: ['flow', 'prints', 'liquidations', 'absorption', 'absorptionMinutes', 'coverage', 'oi'], ids })) {
    const from = Math.max(win.from, data.day), to = Math.min(stop, data.day + DAY);
    const day = new Map<keyof typeof presence, MinuteMarks>();
    const inside = (id: string, t: number): boolean => selected.has(id) && t >= from && t < to;
    function mark(metric: keyof typeof presence, id: string, t: number) {
      let rows = day.get(metric);
      if (!rows) { rows = new MinuteMarks(from, to); day.set(metric, rows); }
      rows.mark(id, t); presence[metric].mark(id, t);
    }
    const flow = data.flow.filter(r => inside(r.inst, r.t)).sort((a, b) => a.t - b.t);
    const byVenue = new Map<string, [number, number]>();
    let t = -1;
    const flush = (): void => {
      let buy = 0, sell = 0;
      for (const [v, [b, s]] of byVenue) { addMinute(flows.get(v)!, b, s); buy += b; sell += s; }
      if (byVenue.size) addMinute(total, buy, sell);
      byVenue.clear();
    };
    for (const r of flow) {
      const sums = minuteTotals(r);
      if (!sums || presence.flow.has(r.inst, r.t)) continue;
      if (r.t !== t) { flush(); t = r.t; }
      const [buy, sell, px] = sums, v = venueOf(r.inst), c = byVenue.get(v) ?? [0, 0];
      c[0] += buy; c[1] += sell; byVenue.set(v, c);
      mark('flow', r.inst, r.t);
      if (px > 0) { addPrice(prices, r.inst, r.t, px); mark('price', r.inst, r.t); }
    }
    flush();
    for (const r of data.prints) if (inside(r.id, r.t)) {
      keep(prints, r, top); mark('prints', r.id, Math.floor(r.t / M) * M);
    }
    for (const r of data.liquidations) if (inside(r.id, r.t)) {
      keep(liquidations, r, top); mark('liquidations', r.id, Math.floor(r.t / M) * M);
      const v = venueOf(r.id), c = liqTotals.get(v) ?? { longUsd: null, shortUsd: null }, k = r.side === 'long' ? 'longUsd' : 'shortUsd';
      c[k] = (c[k] ?? 0) + r.usd; liqTotals.set(v, c);
    }
    for (const r of data.absorption) if (inside(r.id, r.t0)) keep(absorption, { ...r, t: r.t0, usd: peakOf(r) }, top);
    for (const r of data.absorptionMinutes) if (inside(r.id, r.t)) {
      mark('absorption', r.id, r.t); floors[r.id] = Math.max(floors[r.id] ?? 0, r.floor);
    }
    for (const c of data.coverage) if (c.metric === 'trades' && selected.has(c.inst)) {
      for (let t = Math.max(from, Math.ceil(c.from / M) * M); t + M <= Math.min(to, c.to); t += M) mark('prints', c.inst, t);
    }
    for (const r of data.oi.sort((a, b) => a.bucket_start - b.bucket_start)) {
      const id = r.instrument_id;
      if (!inside(id, r.bucket_start) || r.bucket_end > to || !(r.interval_ms > 0) || !Number.isFinite(r.close_base)) continue;
      const intervalMinutes = r.interval_ms / M;
      let held = oi.get(id);
      if (held && intervalMinutes > held.span.intervalMinutes) continue;
      if (!held || intervalMinutes < held.span.intervalMinutes) {
        held = { span: { instrument: id, intervalMinutes, bars: 0, firstBase: r.close_base, lastBase: r.close_base,
          firstQuote: r.close_quote, lastQuote: r.close_quote }, days: new Map() };
        oi.set(id, held);
      }
      held.span.bars++; held.span.lastBase = r.close_base; held.span.lastQuote = r.close_quote;
      let selectedDay = held.days.get(data.day);
      if (!selectedDay) { selectedDay = { source: sectionSourceLabel(data, 'oi'), from, to, marks: new MinuteMarks(from, to) }; held.days.set(data.day, selectedDay); }
      for (let t = Math.ceil(r.bucket_start / M) * M; t + M <= r.bucket_end; t += M) selectedDay.marks.mark(id, t);
    }
    for (const [metric, marks] of day) addSource(sources, sourcePart(sectionSourceLabel(data, metricSection[metric]), metric, ids, from, to, marks.has,
      { minutes: 1, storedAs: 'exact daily input' }));
  }
  for (const [id, { span, days }] of oi) for (const { source, from, to, marks } of days.values()) {
    addSource(sources, sourcePart(source, 'oi', [id], from, to, marks.has, { minutes: span.intervalMinutes, storedAs: 'exact daily input' }));
  }
  return { flows, total, prices, prints: prints.sort(largestFirst).slice(0, top), liquidations: liquidations.sort(largestFirst).slice(0, top),
    liqTotals, floors, absorption: absorption.sort(largestFirst).slice(0, top), oi: [...oi.values()].map(v => v.span), presence, sources };
}
export type ArchivedSession = Awaited<ReturnType<typeof archiveSession>>;
