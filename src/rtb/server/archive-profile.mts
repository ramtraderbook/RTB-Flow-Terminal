import { type ProfileInstrument } from '../../shared/footprint.ts';
import { rowOf } from '../../shared/profile.ts';
import { letGo } from '../../server/v2/paced-read.mts';
import { DAY, sectionSourceLabel, type OrderArchive } from './archive-reader.mts';
import { addSource, MinuteMarks, sourcePart, type SourcePart } from './archive-sources.mts';
import type { RtbWindow } from './mcp-inputs.mts';

const M = 60_000, MAX_BUCKETS = 4096;
type Cell = [number, number];
function add(rows: Map<number, Cell>, k: number, buy: number, sell: number): void {
  const cell = rows.get(k);
  if (cell) { cell[0] += buy; cell[1] += sell; } else rows.set(k, [buy, sell]);
}

export async function archiveProfile(reader: OrderArchive | undefined, ids: string[], win: RtbWindow,
  live: (id: string, t: number) => boolean, requested?: number) {
  const held = new MinuteMarks(win.from, win.to), sources: SourcePart[] = [], selected = new Set(ids);
  const maps = new Map<string, Map<number, Cell>>();
  let grid = Math.max(requested ?? 0, win.to - win.from > 7 * DAY ? 25 : 0);
  const widen = (): void => {
    grid *= 2;
    for (const [id, rows] of maps) {
      const next = new Map<number, Cell>();
      for (const [k, [buy, sell]] of rows) add(next, Math.floor(k / 2), buy, sell);
      maps.set(id, next);
    }
  };
  if (reader) for await (const { data } of reader.days(win.from, win.to, { sections: ['footprint'], ids })) {
    const source = sectionSourceLabel(data, 'footprint');
    const from = Math.max(win.from, data.day), to = Math.min(win.to, data.day + DAY);
    const minute = new MinuteMarks(from, to), steps = new Map<string, number>();
    let turn = performance.now();
    for (const { inst, t, step, bins } of data.footprint) {
      if (!selected.has(inst) || t < from || t >= to || live(inst, t) || held.has(inst, t) || !(step > 0) || !Number.isFinite(step)) continue;
      if (performance.now() - turn >= 12) { await letGo(); turn = performance.now(); }
      held.mark(inst, t); minute.mark(inst, t); steps.set(inst, Math.max(step, steps.get(inst) ?? 0));
      if (!grid) grid = step;
      while (grid < step) widen();
      let rows = maps.get(inst);
      if (!rows) { rows = new Map(); maps.set(inst, rows); }
      for (let i = 0; i < bins.length; i += 3) {
        if (i % 3072 === 0 && performance.now() - turn >= 12) { await letGo(); turn = performance.now(); }
        add(rows, rowOf((bins[i]! + 0.5) * step, grid), bins[i + 1]!, bins[i + 2]!);
        while (rows.size > MAX_BUCKETS) { widen(); rows = maps.get(inst)!; }
      }
    }
    if (steps.size) addSource(sources, sourcePart(source, 'footprint', ids, from, to, minute.has,
      { minutes: 1, priceStepUsd: Math.max(...steps.values()), storedAs: 'exact daily input' }));
  }
  const instruments: ProfileInstrument[] = [...maps].map(([id, rows]) => ({ id, step: grid,
    rows: [...rows].map(([k, [buy, sell]]) => [k * grid, buy, sell]), minutes: 0, first: null, earliest: null }));
  return { instruments, held, sources };
}