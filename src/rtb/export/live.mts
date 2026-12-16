import { setImmediate as turn } from 'node:timers/promises';
import type { AbsorptionRecorder } from '../../shared/absorption.ts';
import type { TradeCoverage } from '../../shared/coverage.ts';
import type { FlowRecorder } from '../../shared/flow.ts';
import type { FootprintRecorder } from '../../shared/footprint.ts';
import { LIQUIDATION_COVERAGE, type Liquidation } from '../../shared/liquidations.ts';
import type { Print } from '../../shared/prints.ts';
import type { DepthRecorder } from '../../shared/recorder.ts';
import type { McpData } from '../../server/v2/mcp-tools.mts';
import { AskError } from '../../server/v2/mcp-ask.mts';
import { addPrice, venueOf, type Marks } from '../server/archive-flow.mts';
import { absorptionRow, depthRow, emptyRow, liquidationRow, printRow } from './rows.mts';
import { MIN, type Dataset, type LiveRows } from './schema.mts';

interface RecorderData {
  mcp: McpData;
  depth: DepthRecorder;
  footprint: FootprintRecorder;
  flow: FlowRecorder;
  coverage: TradeCoverage;
  absorption: AbsorptionRecorder;
  prints(a: number, b: number, cap: number): Print[];
  liquidations(a: number, b: number, cap: number): Liquidation[];
  quoteOi(id: string, a: number, b: number): Map<number, number>;
}
const CAP = 5000;

export function recorderExport(data: RecorderData) {
  function markets(dataset: Dataset): string[] {
    if (dataset === 'depth') return [...data.depth.steps.keys()];
    if (dataset === 'footprint') return [...data.footprint.instruments];
    if (dataset === 'oi') return data.mcp.oiMarkets();
    if (dataset === 'candles') return [...new Set([...data.mcp.candleMarkets(), ...Object.keys(data.flow.coverage())])];
    const ids = [...new Set([...Object.keys(data.flow.coverage()), ...data.mcp.markets().map(m => m.id)])];
    return dataset === 'liquidations' ? ids.filter(id => Object.hasOwn(LIQUIDATION_COVERAGE, venueOf(id))) : ids;
  }
  const live: LiveRows = async function* (dataset, ids, from, to, price) {
    if (dataset === 'prints' || dataset === 'liquidations') {
      const asked = new Set(ids);
      // Query small intervals and subdivide saturated slices instead of silently exporting only the largest events.
      async function* events(a: number, b: number): AsyncGenerator<ReturnType<typeof printRow>> {
        const batch = dataset === 'prints' ? data.prints(a, b, CAP).map(printRow) : data.liquidations(a, b, CAP).map(liquidationRow);
        if (batch.length < CAP) { for (const event of batch) if (asked.has(event.id)) yield event; return; }
        if (b - a <= 1) throw new AskError('CSV recorder event limit reached in one millisecond');
        const mid = Math.floor((a + b) / 2);
        await turn(); yield* events(a, mid); yield* events(mid, b);
      }
      yield* events(from, to);
      if (dataset === 'prints') for (const id of ids) for (const [a, b] of data.coverage.covered(id, from, to)) {
        for (let t = Math.ceil(a / MIN) * MIN; t + MIN <= b; t += MIN) yield emptyRow(id, t);
      }
      await turn(); return;
    }
    for (const id of ids) {
      if (dataset === 'depth' && price) {
        const step = data.depth.steps.get(id);
        if (step) for (const column of data.depth.query(id, from, to)) yield depthRow({ inst: id, step, column }, price);
      } else if (dataset === 'footprint') {
        const { step, bars } = data.footprint.query(id, from, to, MIN, 0);
        for (const b of bars) if (b.minutes > 0) {
          function* rows() { for (const [lo, buy, sell] of b.rows) yield [lo, lo + step, buy, sell, buy - sell]; }
          yield { id, t: b.t, minutes: 1, step, rows: rows() };
        }
      } else if (dataset === 'flow' || dataset === 'candles') {
        const s = data.flow.minutes([id], from, to).instruments[0];
        if (dataset === 'flow') {
          if (s) for (let i = 0; i < s.buy.length; i++) {
            const t = s.t0 + i * MIN, buy = s.buy[i]!, sell = s.sell[i]!;
            if (data.flow.hasMinute(id, t)) yield { id, t, minutes: 1, rows: [[buy, sell, buy - sell, s.px[i] || null]] };
          }
        } else {
          const get = (t: number): number | undefined => {
            const i = s ? (t - s.t0) / MIN : -1;
            return s && i >= 0 && data.flow.hasMinute(id, t) ? s.buy[i]! + s.sell[i]! : undefined;
          };
          const native = new Map(data.mcp.candles(id, MIN, from, to).map(b => [b[0], b]));
          const fine = data.flow.frame([id], from, to).instruments[0];
          for (let t = from; t < to; t += MIN) {
            const volume = get(t);
            if (volume === undefined) continue;
            const candle = native.get(t);
            if (candle) {
              const [, o, h, l, c] = candle;
              yield { id, t, minutes: 1, basis: 'recorder_ohlc', rows: [[o, h, l, c, volume, 'recorder_ohlc']] };
            } else if (fine?.px && t >= fine.t0) {
              const marks = new Map<string, Marks>(), start = (t - fine.t0) / 1000;
              for (let i = 0; i < 60; i++) {
                const p = fine.px[start + i];
                if (p !== undefined && p > 0) addPrice(marks, id, i, p);
              }
              const m = marks.get(id);
              if (m) yield { id, t, minutes: 1, basis: 'second_marks', rows: [[m.open, m.high, m.low, m.close, volume, 'second_marks']] };
            }
          }
        }
      } else if (dataset === 'oi') {
        const quote = data.quoteOi(id, from, to);
        for (const [t, o, h, l, c] of data.mcp.oiBars(id, MIN, from, to)) {
          if (t >= from && t < to) yield { id, t, minutes: 1, rows: [[MIN, o, h, l, c, quote.get(t)]] };
        }
      } else if (dataset === 'absorptions') {
        async function* groups(a: number, b: number): AsyncGenerator<ReturnType<typeof absorptionRow>> {
          const answer = await data.absorption.query([id], [0], a, b, CAP, a);
          if (answer.capped.length) {
            if (b - a <= MIN) throw new AskError('CSV recorder absorption limit reached in one minute');
            const mid = a + Math.floor((b - a) / (2 * MIN)) * MIN;
            yield* groups(a, mid); yield* groups(mid, b); return;
          }
          for (const group of answer.groups) yield absorptionRow(group);
          for (const m of answer.minutes) if (m.t >= a && m.t < b) yield emptyRow(id, m.t);
        }
        yield* groups(from, to);
      }
      await turn();
    }
  };
  return { markets, live };
}
