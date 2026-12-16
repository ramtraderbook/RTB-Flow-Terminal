import { minuteTime } from '../../server/v2/mcp-ask.mts';
import { coverageOf, type RtbWindow } from './mcp-inputs.mts';

const M = 60_000;
export interface SourcePart {
  source: string | null;
  from: string;
  to: string;
  markets: string[];
  resolution: { minutes: number; priceStepUsd?: number; storedAs?: string };
  gaps: [string, string][];
  omittedGaps: number;
  metric: string;
}

export class MinuteMarks {
  readonly #rows = new Map<string, Uint8Array>();
  constructor(private readonly from: number, private readonly to: number) {}
  mark(id: string, t: number): void {
    if (t < this.from || t >= this.to || (t - this.from) % M) return;
    let row = this.#rows.get(id);
    if (!row) { row = new Uint8Array((this.to - this.from) / M); this.#rows.set(id, row); }
    row[(t - this.from) / M] = 1;
  }
  has = (id: string, t: number): boolean => this.#rows.get(id)?.[(t - this.from) / M] === 1;
}

export function sourcePart(source: string | null, metric: string, ids: readonly string[], from: number, to: number,
  held: (id: string, at: number) => boolean, resolution: SourcePart['resolution'] = { minutes: 1 }): SourcePart {
  const win: RtbWindow = { from, to, clipped: false, requestedMinutes: (to - from) / M };
  const { byInstrument, gaps, omittedGaps } = coverageOf(ids, win, held, 3);
  const markets = byInstrument.filter(([, n]) => n > 0).map(([id]) => id);
  return { source: markets.length ? source : null, metric, from: minuteTime(from), to: minuteTime(to), markets, resolution, gaps, omittedGaps };
}

/** Join adjacent intervals with the same basis without hiding gaps; bound verbose details at the response boundary. */
export function addSource(out: SourcePart[], part: SourcePart): void {
  const last = out.at(-1);
  if (last && last.to === part.from && last.source === part.source && last.metric === part.metric
    && last.markets.join(',') === part.markets.join(',') && JSON.stringify(last.resolution) === JSON.stringify(part.resolution)) {
    last.to = part.to;
    for (const gap of part.gaps) {
      const end = last.gaps.at(-1);
      if (end?.[1] === gap[0] && last.omittedGaps === 0) end[1] = gap[1];
      else if (last.gaps.length < 3) last.gaps.push(gap);
      else last.omittedGaps++;
    }
    last.omittedGaps += part.omittedGaps;
  } else out.push(part);
}

/** A gap without even a source envelope still appears as a null-source sub-range. */
export function sourceHoles(parts: readonly SourcePart[], metric: string, ids: readonly string[], win: RtbWindow): SourcePart[] {
  const gaps: SourcePart[] = [];
  let at = win.from;
  for (const p of parts.filter(p => p.metric === metric).sort((a, b) => a.from.localeCompare(b.from))) {
    const start = Date.parse(p.from), end = Date.parse(p.to);
    if (start > at) gaps.push(sourcePart(null, metric, ids, at, Math.min(start, win.to), () => false));
    at = Math.max(at, end);
  }
  if (at < win.to) gaps.push(sourcePart(null, metric, ids, at, win.to, () => false));
  return gaps;
}