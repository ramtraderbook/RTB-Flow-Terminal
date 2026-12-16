import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { clipStretch } from '../../shared/history-hour.ts';
import type { AbsorptionGroup, AbsorptionMinute } from '../../shared/absorption.ts';
import type { CoverSpan, CoverageMetric } from '../../shared/coverage.ts';
import { parseStats, type StoredBin } from '../../shared/footprint.ts';
import type { Liquidation } from '../../shared/liquidations.ts';
import type { Print } from '../../shared/prints.ts';
import { DAY_MS } from '../archive/build-tiles.mts';
import { emptyOrderDay, type OiArchiveRow, type OrderflowDay } from './day.mts';

const HOUR = 3_600_000, opts = { open: true, readOnly: true } as const;
function backup(path: string): DatabaseSync {
  return new DatabaseSync(`${pathToFileURL(path).href}?mode=ro&immutable=1`, opts);
}
function has(db: DatabaseSync, table: string): boolean {
  return db.prepare("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = ?").get(table) !== undefined;
}

/** A verified backup's databases only. Every large query is bounded by indexed book/hour or global event/hour. */
export function openTerminalOrderflow(depthFile: string, historyFile?: string): { read(day: number): OrderflowDay; close(): void } {
  const depth = backup(depthFile);
  let history: DatabaseSync | undefined;
  try {
    if (historyFile) history = backup(historyFile);
    function perBook(table: string, time: 't' | 't0', columns: string) {
      if (!has(depth, table)) return (_day: number): unknown[] => [];
      const ids = depth.prepare(`SELECT DISTINCT inst FROM ${table} ORDER BY inst`).all() as { inst: string }[];
      const query = depth.prepare(`SELECT ${columns} FROM ${table} WHERE inst = ? AND ${time} >= ? AND ${time} < ? ORDER BY ${time}, rowid`);
      return (day: number): unknown[] => {
        const out: unknown[] = [];
        for (const { inst } of ids) for (let t = day; t < day + DAY_MS; t += HOUR) for (const r of query.all(inst, t, t + HOUR)) out.push(r);
        return out;
      };
    }
    function events(table: 'prints' | 'liquidations', cols: string) {
      if (!has(depth, table)) return (_day: number): unknown[] => [];
      const query = depth.prepare(`SELECT ${cols} FROM ${table} WHERE t >= ? AND t < ? ORDER BY t, rowid`);
      return (day: number): unknown[] => {
        const out: unknown[] = [];
        for (let t = day; t < day + DAY_MS; t += HOUR) for (const r of query.all(t, t + HOUR)) out.push(r);
        return out;
      };
    }
    const footprint = perBook('footprint_minutes', 't', 'inst,t,step,rows,stats');
    const flow = perBook('flow_minutes', 't', 'inst,t,data');
    const liq = events('liquidations', 'inst AS id,t,side,price,usd,reported,kind');
    const print = events('prints', 'inst AS id,t,side,price,usd,lo,hi,n');
    const absorption = perBook('absorption_groups', 't0', 'inst AS id,t0,side,price,steps');
    const minutes = perBook('absorption_minutes', 't', 'inst AS id,t,n,mean,m2,floor');
    const coverage = has(depth, 'coverage') ? depth.prepare('SELECT * FROM coverage WHERE t1 > ? AND t0 < ? ORDER BY inst,metric,t0') : null;
    const oi = history && has(history, 'oi_bars') ? history.prepare('SELECT * FROM oi_bars WHERE bucket_start >= ? AND bucket_end > ? AND bucket_end <= ? ORDER BY instrument_id, interval_ms, bucket_start') : null;
    return {
      read(day) {
        const out = emptyOrderDay(day);
        for (const { inst, t, step, rows, stats } of footprint(day) as { inst: string; t: number; step: number; rows: string; stats: string | null }[]) {
          const bins: StoredBin[] = JSON.parse(rows);
          if (!Array.isArray(bins) || !bins.every(r => Array.isArray(r) && (r.length === 3 || r.length === 5) && Number.isInteger(r[0]) && r.slice(1).every(n => Number.isFinite(n) && n >= 0))) throw new Error('Invalid Terminal footprint bins');
          out.footprint.push({ inst, t, step, bins, stats: parseStats(stats) });
        }
        for (const { inst, t, data } of flow(day) as { inst: string; t: number; data: Uint8Array }[]) {
          if (!(data instanceof Uint8Array) || (data.byteLength !== 480 && data.byteLength !== 720)) throw new Error('Invalid Terminal flow blob');
          out.flow.push({ inst, t, seconds: Buffer.from(data).toString('base64') });
        }
        for (const { id, t, side, price, usd, lo, hi, n } of print(day) as (Print & { lo?: number | null; hi?: number | null; n?: number | null })[]) {
          out.prints.push({ id, t, side, price, usd, ...(lo != null && hi != null && n != null ? { lo, hi, n } : {}) });
        }
        out.liquidations = liq(day) as Liquidation[];
        for (const { id, t0, side, price, steps } of absorption(day) as (Omit<AbsorptionGroup, 'steps'> & { steps: string })[]) {
          out.absorption.push({ id, t0, side, price, steps: JSON.parse(steps) });
        }
        out.absorptionMinutes = minutes(day) as AbsorptionMinute[];
        interface Span { inst: string; metric: CoverageMetric; t0: number; t1: number; kind: CoverSpan['kind']; first_id: string | null; first_t: number | null; last_id: string | null; last_t: number | null }
        for (const r of (coverage?.all(day, day + DAY_MS) ?? []) as Span[]) {
          const span = clipStretch({ inst: r.inst, metric: r.metric, kind: r.kind, from: r.t0, to: r.t1,
            ...(r.first_id !== null && r.first_t !== null ? { first: { id: r.first_id, t: r.first_t } } : {}),
            ...(r.last_id !== null && r.last_t !== null ? { last: { id: r.last_id, t: r.last_t } } : {}),
          }, day, day + DAY_MS);
          if (span) out.coverage.push(span);
        }
        out.oi = ((oi?.all(day - DAY_MS, day, day + DAY_MS) ?? []) as OiArchiveRow[]).map(r => ({ ...r }));
        return out;
      },
      close() { try { depth.close(); } finally { history?.close(); } },
    };
  } catch (error) { depth.close(); history?.close(); throw error; }
}
