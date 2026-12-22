import { compressArchiveDay, inflateArchiveDay, MAX_INFLATED_DAY_BYTES } from '../archive/input-limits.mts';
import type { AbsorptionGroup, AbsorptionMinute } from '../../shared/absorption.ts';
import type { CoverageRow } from '../../shared/coverage.ts';
import type { FootprintMinuteRow } from '../../shared/footprint.ts';
import type { Liquidation } from '../../shared/liquidations.ts';
import type { Print } from '../../shared/prints.ts';
import { DAY_MS } from '../archive/build-tiles.mts';

/** A source-neutral input day. An importer supplies native instrument ids and only observations it actually holds. */
export interface OrderflowDay {
  v: 1;
  day: number;
  provenance: string;
  footprint: FootprintMinuteRow[];
  /** Original LE float32 buy[60], sell[60], optional price[60], losslessly base64 encoded. */
  flow: { inst: string; t: number; seconds: string }[];
  prints: Print[];
  liquidations: Liquidation[];
  absorption: AbsorptionGroup[];
  absorptionMinutes: AbsorptionMinute[];
  coverage: CoverageRow[];
  /** Native OHLC rows, including precise USD, interval, quality and timestamps, for server-side tools. */
  oi: OiArchiveRow[];
  /** Per-dataset provenance when a day composes more than one source; sections absent here use `provenance`. */
  provenanceBySection?: Partial<Record<OrderflowSection, string>>;
  /** The Terminal's own liquidations kept before imported liquidation composition (lets a changed source replace only imported events). */
  terminalLiquidations?: Liquidation[];
}
export interface OiArchiveRow {
  instrument_id: string;
  interval_ms: number;
  bucket_start: number;
  bucket_end: number;
  close_base: number;
  close_quote: number | null;
  last_observation_timestamp: number;
  [column: string]: string | number | null;
}

export const TERMINAL_ORDERFLOW_PROVENANCE = 'Terminal verified nightly backup';
export const ORDER_SECTIONS = ['footprint', 'flow', 'prints', 'liquidations', 'absorption', 'absorptionMinutes', 'coverage', 'oi'] as const;
export type OrderflowSection = (typeof ORDER_SECTIONS)[number];

export function emptyOrderDay(day: number, provenance = TERMINAL_ORDERFLOW_PROVENANCE): OrderflowDay {
  return { v: 1, day, provenance, footprint: [], flow: [], prints: [], liquidations: [], absorption: [], absorptionMinutes: [], coverage: [], oi: [] };
}

function check(value: unknown): asserts value is OrderflowDay {
  if (!value || typeof value !== 'object') throw new Error('Invalid order-flow day');
  const day = value as Partial<OrderflowDay>;
  if (day.v !== 1 || typeof day.day !== 'number' || !Number.isSafeInteger(day.day) || day.day < 0 || day.day % DAY_MS ||
    day.day > 8.64e15 - DAY_MS || typeof day.provenance !== 'string' || !day.provenance || ORDER_SECTIONS.some(k => !Array.isArray(day[k]))) {
    throw new Error('Invalid order-flow day header');
  }
  const timestamp = (t: number): void => { if (!Number.isSafeInteger(t) || t < day.day! || t >= day.day! + DAY_MS) throw new Error('Order-flow row outside its day'); };
  for (const r of [...day.footprint!, ...day.flow!, ...day.prints!, ...day.liquidations!, ...day.absorptionMinutes!]) timestamp(r.t);
  if (day.provenanceBySection !== undefined) {
    if (!day.provenanceBySection || typeof day.provenanceBySection !== 'object' || Array.isArray(day.provenanceBySection)) throw new Error('Invalid order-flow section provenance');
    for (const [section, provider] of Object.entries(day.provenanceBySection)) {
      if (!ORDER_SECTIONS.includes(section as OrderflowSection) || typeof provider !== 'string' || !provider) throw new Error('Invalid order-flow section provenance');
    }
  }
  if (day.terminalLiquidations !== undefined) {
    if (!Array.isArray(day.terminalLiquidations)) throw new Error('Invalid Terminal liquidations');
    for (const r of day.terminalLiquidations) timestamp(r.t);
  }
  for (const r of day.absorption!) timestamp(r.t0);
  for (const r of day.coverage!) { timestamp(r.from); if (r.to <= r.from || r.to > day.day + DAY_MS) throw new Error('Order-flow coverage crosses its day'); }
  for (const r of day.oi!) {
    // Native buckets are assigned to the UTC day they close, even if a configured interval straddles midnight.
    timestamp(r.bucket_end - 1);
    if (!Number.isSafeInteger(r.bucket_start) || !(r.bucket_end > r.bucket_start)) throw new Error('Invalid OI bucket');
  }
}

export function encodeOrderDay(day: OrderflowDay): Buffer {
  check(day);
  const raw = JSON.stringify(day);
  if (Buffer.byteLength(raw) > MAX_INFLATED_DAY_BYTES) throw new Error('Archive day exceeds inflated size limit');
  return compressArchiveDay(Buffer.from(raw));
}

export function parseOrderDay(bytes: Buffer): OrderflowDay {
  const value: unknown = JSON.parse(bytes.toString('utf8'));
  check(value);
  return value;
}

export function decodeOrderDay(bytes: Uint8Array): OrderflowDay {
  return parseOrderDay(inflateArchiveDay(bytes));
}

const minuteKey = (row: Liquidation): string => `${row.id}|${Math.floor(row.t / 60_000)}`;
const liquidationOrder = (a: Liquidation, b: Liquidation): number =>
  a.t - b.t || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0) || (a.side < b.side ? -1 : a.side > b.side ? 1 : 0) ||
  a.price - b.price || a.usd - b.usd || a.reported - b.reported || (a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : 0);
const groupRows = <T,>(rows: readonly T[], key: (row: T) => string): Map<string, T[]> => {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const k = key(row), list = groups.get(k);
    if (list) list.push(row); else groups.set(k, [row]);
  }
  return groups;
};
const unionRows = <T,>(base: readonly T[], terminal: readonly T[], key: (row: T) => string, sort: (a: T, b: T) => number): T[] => {
  // Legitimate duplicate rows within a source stay distinct; across sources keep the maximum count per key with Terminal winning the shared copies.
  const baseBy = groupRows(base, key), terminalBy = groupRows(terminal, key), out: T[] = [];
  for (const [k, terminalRows] of terminalBy) {
    const baseRows = baseBy.get(k) ?? [];
    out.push(...terminalRows);
    if (baseRows.length > terminalRows.length) out.push(...baseRows.slice(terminalRows.length));
  }
  for (const [k, baseRows] of baseBy) if (!terminalBy.has(k)) out.push(...baseRows);
  return out.sort(sort);
};

/**
 * Compose a Terminal night day over an already-archived day without dropping archived metrics: Terminal's own records
 * win per minute/row key, archived rows remain where the live store no longer has them, Terminal liquidations win per
 * instrument-minute and archived imported liquidations remain wherever Terminal has none in that instrument-minute.
 */
export function mergeTerminalDay(base: OrderflowDay, terminal: OrderflowDay): OrderflowDay {
  if (base.day !== terminal.day) throw new Error('Order-flow day does not match the Terminal day');
  const own = terminal.terminalLiquidations ?? terminal.liquidations;
  const ownMinutes = new Set(own.map(minuteKey));
  const baseOwn = base.terminalLiquidations
    ?? (base.provenance.includes(TERMINAL_ORDERFLOW_PROVENANCE) ? base.liquidations : []);
  const liquidations = [...own, ...base.liquidations.filter(row => !ownMinutes.has(minuteKey(row)))]
    .sort(liquidationOrder);
  const terminalLiquidations = [...own, ...baseOwn.filter(row => !ownMinutes.has(minuteKey(row)))]
    .sort(liquidationOrder);
  const providers = [...new Set([TERMINAL_ORDERFLOW_PROVENANCE, ...terminal.provenance.split(' + '), ...base.provenance.split(' + ')])];
  const provenance = providers.join(' + ');
  const sections = {
    footprint: unionRows(base.footprint, terminal.footprint, row => `${row.inst}|${row.t}`,
      (a, b) => a.t - b.t || (a.inst < b.inst ? -1 : a.inst > b.inst ? 1 : 0)),
    flow: unionRows(base.flow, terminal.flow, row => `${row.inst}|${row.t}`,
      (a, b) => a.t - b.t || (a.inst < b.inst ? -1 : a.inst > b.inst ? 1 : 0)),
    prints: unionRows(base.prints, terminal.prints,
      row => `${row.id}|${row.t}|${row.side}|${row.price}|${row.usd}|${row.lo ?? ''}|${row.hi ?? ''}|${row.n ?? ''}`,
      (a, b) => a.t - b.t || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
    absorption: unionRows(base.absorption, terminal.absorption, row => `${row.id}|${row.t0}|${row.side}|${row.price}`,
      (a, b) => a.t0 - b.t0 || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
    absorptionMinutes: unionRows(base.absorptionMinutes, terminal.absorptionMinutes, row => `${row.id}|${row.t}`,
      (a, b) => a.t - b.t || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
    coverage: unionRows(base.coverage, terminal.coverage, row => `${row.inst}|${row.metric}|${row.from}|${row.to}|${row.kind}`,
      (a, b) => a.from - b.from || a.to - b.to || (a.inst < b.inst ? -1 : a.inst > b.inst ? 1 : 0)),
    oi: unionRows(base.oi, terminal.oi, row => `${row.instrument_id}|${row.interval_ms}|${row.bucket_start}|${row.bucket_end}`,
      (a, b) => a.bucket_start - b.bucket_start || (a.instrument_id < b.instrument_id ? -1 : a.instrument_id > b.instrument_id ? 1 : 0)),
  };
  const provenanceBySection: Partial<Record<OrderflowSection, string>> = { ...(base.provenanceBySection ?? {}) };
  for (const section of ['footprint', 'flow', 'prints', 'absorption', 'absorptionMinutes', 'coverage', 'oi'] as const) {
    if (terminal[section].length) provenanceBySection[section] = TERMINAL_ORDERFLOW_PROVENANCE;
    else if (!provenanceBySection[section] && base[section].length) provenanceBySection[section] = base.provenance;
  }
  provenanceBySection.liquidations = provenance;
  return { v: 1, day: base.day, provenance, ...sections, liquidations, provenanceBySection, terminalLiquidations };
}