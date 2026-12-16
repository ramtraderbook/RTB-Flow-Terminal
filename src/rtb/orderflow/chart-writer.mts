import { endianness } from 'node:os';
import { CHART_HOUR as H } from '../../app/archive/chart-files.ts';
import { storedSum, type FootprintMinuteRow } from '../../shared/footprint.ts';
import type { OrderflowDay } from './day.mts';

const M = 60_000, D = 24 * H;
export const ORDER_SETS = { cbars: D, crows: 4 * H, cwide: D, crowswide: D, cflow: D, cbig: 4 * H, cbigwide: D, cliq: D } as const;
type SetId = keyof typeof ORDER_SETS;
type Col = Uint8Array | Uint16Array | Uint32Array | Int32Array | Float32Array | Float64Array | BigUint64Array;
interface Block { hour: number; names: string[]; columns: Col[] }
export const MAX_ORDERFLOW_FILE_BYTES = 16 << 20;

function file(magic: 'HLMX' | 'HLMC', at: number, records: readonly Buffer[]): Buffer {
  const header = Buffer.alloc(16);
  header.write(magic); header.writeUInt16LE(1, 4); header.writeBigInt64LE(BigInt(at), 8);
  return Buffer.concat([header, ...records]);
}
function prefixed(payload: Buffer): Buffer {
  const len = Buffer.allocUnsafe(4); len.writeUInt32LE(payload.length);
  return Buffer.concat([len, payload]);
}
function block({ hour, names, columns }: Block): Buffer {
  if (names.length > 255) throw new Error('Too many chart instruments in one hour');
  const start = Buffer.allocUnsafe(9); start.writeBigInt64LE(BigInt(hour)); start[8] = names.length;
  const namesOf = names.map(name => {
    if (!/^[\x21-\x7e]{1,255}$/.test(name)) throw new Error('Invalid HLMX instrument id');
    return Buffer.concat([Buffer.of(name.length), Buffer.from(name, 'ascii')]);
  });
  const arrays = columns.map(col => {
    const width = col.BYTES_PER_ELEMENT, out = Buffer.allocUnsafe(5 + col.byteLength);
    out[0] = width; out.writeUInt32LE(col.length, 1);
    // HLMX transposes byte lanes before transport compression. The reader reverses this.
    const bytes = new Uint8Array(col.buffer, col.byteOffset, col.byteLength);
    for (let lane = 0, to = 5; lane < width; lane++) for (let i = lane; i < bytes.length; i += width) out[to++] = bytes[i]!;
    return out;
  });
  return prefixed(Buffer.concat([start, ...namesOf, Buffer.of(columns.length), ...arrays]));
}

const f32 = (v: readonly number[]) => Float32Array.from(v);
const u32 = (v: readonly number[]) => Uint32Array.from(v);
function cohort<T>(rows: readonly T[], id: (v: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const name = id(row); let list = groups.get(name);
    if (!list) { list = []; groups.set(name, list); }
    list.push(row);
  }
  return new Map([...groups].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0));
}

function footprint(hour: number, rows: FootprintMinuteRow[], unit: 1 | 15): [Block, Block] {
  const books = cohort(rows, r => r.inst), names = [...books.keys()];
  const totalsMask = new BigUint64Array(names.length), statsMask = new BigUint64Array(names.length), rowMask = new BigUint64Array(names.length);
  const cols = Array.from({ length: 22 }, (): number[] => []);
  const step = Math.min(...rows.map(r => r.step));
  if (!(step > 0) || !Number.isFinite(step)) throw new Error('Invalid chart footprint grid');
  const counts: number[] = [], bins: number[] = [], rowBuy: number[] = [], rowSell: number[] = [];
  let book = 0;
  for (const minutes of books.values()) {
    let last = -Infinity;
    const ordered = minutes.sort((a, b) => a.t - b.t);
    for (const m of ordered) {
      if (m.t <= last || m.t % M) throw new Error('Duplicate or unordered footprint minute');
      last = m.t;
    }
    let i = 0;
    for (let start = 0; start < 60 && i < ordered.length; start += unit) {
      let n = 0, buy = 0, sell = 0, buyCoin = 0, sellCoin = 0, buyN = 0, sellN = 0;
      const sizes = new Float64Array(16), levels = new Map<number, [number, number]>();
      while (i < ordered.length && ordered[i]!.t < hour + (start + unit) * M) {
        const minute = ordered[i++]!, pos = (minute.t - hour) / M, mask = 1n << BigInt(pos);
        totalsMask[book] = totalsMask[book]! | mask;
        const stats = minute.stats, s = storedSum(minute);
        buy += s.buy; sell += s.sell; buyCoin += s.buyCoin; sellCoin += s.sellCoin; n++;
        if (stats) {
          statsMask[book] = statsMask[book]! | mask;
          buyN += stats.buyN; sellN += stats.sellN;
          for (let k = 0; k < 8; k++) { sizes[k]! += stats.buy[k]!; sizes[k + 8]! += stats.sell[k]!; }
        }
        const ratio = minute.step / step;
        if (!Number.isFinite(ratio) || ratio > 1000) throw new Error('Unrepresentable mixed chart footprint grid');
        for (const [bin, b, a] of minute.bins) {
          const low = bin * ratio, high = low + ratio;
          for (let j = Math.floor(low + 1e-7); j < high - 1e-7; j++) {
            const part = Math.max(0, Math.min(1, (Math.min(high, j + 1) - Math.max(low, j)) / ratio));
            const cell = levels.get(j) ?? [0, 0]; cell[0] += b * part; cell[1] += a * part; levels.set(j, cell);
          }
        }
      }
      if (!n) continue;
      rowMask[book] = rowMask[book]! | (1n << BigInt(start / unit));
      [buy, sell, buyCoin > 0 ? buy / buyCoin : 0, sellCoin > 0 ? sell / sellCoin : 0, buyN, sellN, ...sizes].forEach((value, k) => cols[k]!.push(value));
      if (levels.size > 65535) throw new Error('Too many footprint rows in one chart slot');
      counts.push(levels.size);
      let prior = 0;
      for (const [bin, [b, a]] of [...levels].sort((x, y) => x[0] - y[0])) {
        const delta = bin - prior;
        if (!Number.isInteger(delta) || delta < -2147483648 || delta > 2147483647) throw new Error('Invalid footprint bin delta');
        prior = bin; bins.push(delta); rowBuy.push(b); rowSell.push(a);
      }
    }
    book++;
  }
  return [{ hour, names, columns: [totalsMask, statsMask, ...cols.map((c, i) => i === 4 || i === 5 ? u32(c) : f32(c))] },
    { hour, names, columns: [Float64Array.of(step), rowMask, Uint16Array.from(counts), Int32Array.from(bins), f32(rowBuy), f32(rowSell)] }];
}

function flow(hour: number, rows: OrderflowDay['flow']): Block {
  const books = cohort(rows, r => r.inst), names = [...books.keys()], masks = new BigUint64Array(names.length), buy: number[] = [], sell: number[] = [], price: number[] = [];
  let k = 0;
  for (const minutes of books.values()) {
    for (const m of minutes.sort((a, b) => a.t - b.t)) {
      const bit = 1n << BigInt((m.t - hour) / M);
      if (masks[k]! & bit) throw new Error('Duplicate flow minute');
      masks[k] = masks[k]! | bit;
      const bytes = Buffer.from(m.seconds, 'base64');
      if (bytes.length !== 480 && bytes.length !== 720) throw new Error('Invalid recorded flow seconds');
      let b = 0, a = 0, px = 0;
      for (let i = 0; i < 60; i++) {
        b += bytes.readFloatLE(i * 4); a += bytes.readFloatLE(240 + i * 4);
        if (bytes.length === 720) { const p = bytes.readFloatLE(480 + i * 4); if (p > 0) px = p; }
      }
      if (!Number.isFinite(a + b + px) || a < 0 || b < 0) throw new Error('Invalid flow amount');
      buy.push(b); sell.push(a); price.push(px);
    }
    k++;
  }
  return { hour, names, columns: [masks, f32(buy), f32(sell), f32(price)] };
}

function prints(hour: number, rows: OrderflowDay['prints']): Block {
  const names = [...new Set(rows.map(r => r.id))].sort(), who = new Map(names.map((id, i) => [id, 2 * i]));
  if (names.length > 128) throw new Error('Too many chart print instruments');
  const values = [...rows].sort((a, b) => a.t - b.t);
  return { hour, names, columns: [new Uint8Array(0), u32(values.map(r => r.t - hour)), Uint8Array.from(values, r => who.get(r.id)! + Number(r.side === 'buy')),
    Float64Array.from(values, r => r.price), Float64Array.from(values, r => r.usd), Uint32Array.from(values, r => r.n ?? 0),
    Float32Array.from(values, r => r.lo ?? r.price), Float32Array.from(values, r => r.hi ?? r.price)] };
}
function liquidations(hour: number, values: OrderflowDay['liquidations']): Block {
  const names = [...new Set(values.map(r => r.id))].sort(), who = new Map(names.map((id, i) => [id, 4 * i]));
  if (names.length > 64) throw new Error('Too many chart liquidation instruments');
  return { hour, names, columns: [u32(values.map(r => r.t - hour)), Uint8Array.from(values, r => who.get(r.id)! + 2 * Number(r.side === 'long') + Number(r.kind === 'bankruptcy')),
    Float64Array.from(values, r => r.price), Float64Array.from(values, r => r.usd), Float64Array.from(values, r => r.reported)] };
}

/** Existing HLMC v1 kinds 8/9 retain absorption groups/moments, and kind 10 carries the one-sided 1m OI close. */
function aux(hour: number, groups: OrderflowDay['absorption'], minutes: OrderflowDay['absorptionMinutes'], oi: OrderflowDay['oi']): Buffer {
  const records: Buffer[] = [];
  const put = (kind: number, name: string, data: Buffer): void => {
    const id = Buffer.from(name, 'utf8');
    if (!id.length || id.length > 255) throw new Error('Invalid HLMC instrument id');
    records.push(prefixed(Buffer.concat([Buffer.of(kind, id.length), id, data])));
  };
  for (const r of groups) {
    const b = Buffer.allocUnsafe(21 + 36 * r.steps.length);
    b.writeBigInt64LE(BigInt(r.t0)); b[8] = Number(r.side === 'buy'); b.writeDoubleLE(r.price, 9); b.writeUInt32LE(r.steps.length, 17);
    r.steps.forEach(([credit, usd, fills, first, last], i) => {
      const at = 21 + i * 36;
      b.writeDoubleLE(credit, at); b.writeDoubleLE(usd, at + 8); b.writeUInt32LE(fills, at + 16);
      b.writeBigInt64LE(BigInt(first), at + 20); b.writeBigInt64LE(BigInt(last), at + 28);
    });
    put(8, r.id, b);
  }
  for (const r of minutes) {
    const b = Buffer.allocUnsafe(36);
    b.writeBigInt64LE(BigInt(r.t)); b.writeUInt32LE(r.n, 8); b.writeDoubleLE(r.mean, 12); b.writeDoubleLE(r.m2, 20); b.writeDoubleLE(r.floor, 28); put(9, r.id, b);
  }
  for (const r of oi) if (r.interval_ms === M && r.close_base > 0) {
    const b = Buffer.allocUnsafe(33);
    b.writeBigInt64LE(BigInt(r.bucket_start)); b.writeBigInt64LE(BigInt(r.last_observation_timestamp), 8); b.writeDoubleLE(r.close_base, 16);
    b[24] = Number(r.close_quote !== null && r.close_quote > 0); b.writeDoubleLE(r.close_quote ?? 0, 25); put(10, r.instrument_id, b);
  }
  return file('HLMC', hour, records);
}
function hours<T>(day: number, rows: T[], stamp: (row: T) => number): T[][] {
  const out = Array.from({ length: 24 }, (): T[] => []);
  for (const row of rows) out[Math.floor((stamp(row) - day) / H)]!.push(row);
  return out;
}

/** Compile one independent UTC day. Delivery spans divide the day; app readers consume the original hourly blocks. */
export function writeOrderflowFiles(d: OrderflowDay, put: (relative: string, bytes: Uint8Array) => void): void {
  if (endianness() !== 'LE') throw new Error('HLMX writer requires a little-endian host');
  const files = new Map<string, { start: number; blocks: Buffer[] }>();
  const send = (set: SetId, b: Block): void => {
    const span = ORDER_SETS[set], start = Math.floor(b.hour / span) * span, path = `btc/${set}/${start}.bin`;
    let f = files.get(path); if (!f) { f = { start, blocks: [] }; files.set(path, f); }
    f.blocks.push(block(b));
  };
  const fp = hours(d.day, d.footprint, r => r.t), fl = hours(d.day, d.flow, r => r.t), pr = hours(d.day, d.prints, r => r.t), li = hours(d.day, d.liquidations, r => r.t);
  const ag = hours(d.day, d.absorption, r => r.t0), am = hours(d.day, d.absorptionMinutes, r => r.t), oi = hours(d.day, d.oi, r => r.bucket_end - 1);
  for (let i = 0; i < 24; i++) {
    const hour = d.day + i * H;
    if (fp[i]!.length) {
      const [bars, rows] = footprint(hour, fp[i]!, 1), [wide, wideRows] = footprint(hour, fp[i]!, 15);
      send('cbars', bars); send('crows', rows); send('cwide', wide); send('crowswide', wideRows);
    }
    if (fl[i]!.length) send('cflow', flow(hour, fl[i]!));
    if (pr[i]!.length) {
      send('cbig', prints(hour, pr[i]!));
      send('cbigwide', prints(hour, [...pr[i]!].sort((a, b) => b.usd - a.usd || a.t - b.t).slice(0, 100)));
    }
    if (li[i]!.length) send('cliq', liquidations(hour, li[i]!));
    if (ag[i]!.length || am[i]!.length || oi[i]!.some(r => r.interval_ms === M)) put(`btc/m1/${hour}.bin`, aux(hour, ag[i]!, am[i]!, oi[i]!));
  }
  for (const [path, { start, blocks }] of files) {
    const bytes = file('HLMX', start, blocks);
    if (bytes.length > MAX_ORDERFLOW_FILE_BYTES) throw new Error(`Order-flow asset exceeds file cap: ${path}`);
    put(path, bytes);
  }
}
