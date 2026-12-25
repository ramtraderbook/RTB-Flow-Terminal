import type { HistoryColumn, HistoryRows } from '../../src/app/browser/history-import.ts';

const HOUR = 3_600_000;

/**
 * An hour file of `prints` large trades of one venue (kind 5, as hlm-history's rows.rs writes them) `gapMs` apart from the hour's start, each
 * one unit of work, with a liquidation (kind 3) and a stretch of trade coverage over the hour (kind 6).
 */
export function printsFile(hour: number, prints: number, gapMs = 1_000): ArrayBuffer {
  const id = 'binance:BTCUSDT', out: number[] = [0x48, 0x4c, 0x4d, 0x43, 1, 0, 0, 0];
  const bytes = (size: number, set: (view: DataView) => void): number[] => { const b = new Uint8Array(size); set(new DataView(b.buffer)); return [...b]; };
  const name = [id.length, ...[...id].map(c => c.charCodeAt(0))];
  const push = (body: number[]): void => { out.push(...bytes(4, d => d.setUint32(0, body.length, true)), ...body); };
  out.push(...bytes(8, d => d.setBigInt64(0, BigInt(hour), true)));
  push([3, ...name, ...bytes(8, d => d.setBigInt64(0, BigInt(hour + 500), true)), 1, ...bytes(8, d => d.setFloat64(0, 60_000, true)), ...bytes(8, d => d.setFloat64(0, 5_000, true)), ...bytes(8, d => d.setFloat64(0, 60_000, true)), 0]);
  const seam = [0, 0, ...bytes(8, () => {})];
  push([6, ...name, ...bytes(8, d => d.setBigInt64(0, BigInt(hour), true)), ...bytes(8, d => d.setBigInt64(0, BigInt(hour + HOUR), true)), 0, ...seam, ...seam]);
  for (let i = 0; i < prints; i++) {
    const body = [5, id.length, ...[...id].map(c => c.charCodeAt(0)),
      ...bytes(8, d => d.setBigInt64(0, BigInt(hour + i * gapMs), true)), 1, ...bytes(8, d => d.setFloat64(0, 60_000 + i, true)), ...bytes(8, d => d.setFloat64(0, 30_000, true)),
      0, ...bytes(8, () => {}), ...bytes(8, () => {}), ...bytes(4, () => {})];
    out.push(...bytes(4, d => d.setUint32(0, body.length, true)), ...body);
  }
  return Uint8Array.from(out).buffer;
}

/**
 * An hour file of these columns and rows, each record laid out as `decodeHour` reads it back: a footprint minute as kind 7, whose amounts and
 * list of large orders are kept to the last digit. The minutes in their order, the stretches of trade coverage last.
 */
export function hourFile(hour: number, columns: readonly HistoryColumn[], rows: Omit<HistoryRows, 'hour'>): ArrayBuffer {
  const records: Uint8Array[] = [], text = new TextEncoder();
  let size = 0;
  /** A record of `kind` about `id`: `fill` writes its fields one after another. */
  const add = (kind: number, id: string, fill: (w: { i64(v: number): void; f64(v: number): void; u32(v: number): void; i32(v: number): void; u8(v: number): void; floats(v: ArrayLike<number>): void; name(v: string): void }) => void): void => {
    const name = text.encode(id);
    let bytes = new Uint8Array(256), view = new DataView(bytes.buffer), p = 4;
    const room = (n: number): void => { if (p + n <= bytes.length) return; const more = new Uint8Array(Math.max(2 * bytes.length, p + n)); more.set(bytes); bytes = more; view = new DataView(bytes.buffer); };
    const u8 = (v: number): void => { room(1); view.setUint8(p, v); p += 1; };
    u8(kind); u8(name.length); for (const b of name) u8(b);
    fill({
      u8, i64: v => { room(8); view.setBigInt64(p, BigInt(v), true); p += 8; }, f64: v => { room(8); view.setFloat64(p, v, true); p += 8; },
      u32: v => { room(4); view.setUint32(p, v, true); p += 4; }, i32: v => { room(4); view.setInt32(p, v, true); p += 4; },
      floats: list => { room(4 * list.length); for (let i = 0; i < list.length; i++, p += 4) view.setFloat32(p, list[i]!, true); },
      name: v => { const b = text.encode(v); u8(b.length); for (const x of b) u8(x); },
    });
    view.setUint32(0, p - 4, true);
    records.push(bytes.subarray(0, p)); size += p;
  };
  for (const { inst, step, column: c } of columns) add(1, inst, w => {
    w.i64(c.t); w.u32(c.n); w.f64(step); w.u32(c.bins.length);
    for (const bin of c.bins) w.i32(bin);
    w.floats(c.bid); w.floats(c.ask); w.u32(c.lt ? c.ltN ?? 0 : 0); if (c.lt && c.ltN) w.floats(c.lt);
  });
  for (const r of rows.flow) add(2, r.inst, w => { w.i64(r.t); w.floats(r.buy); w.floats(r.sell); w.floats(r.px ?? new Float32Array(60)); });
  for (const r of rows.liquidations) add(3, r.id, w => { w.i64(r.t); w.u8(r.side === 'long' ? 1 : 0); w.f64(r.price); w.f64(r.usd); w.f64(r.reported); w.u8(r.kind === 'bankruptcy' ? 1 : 0); });
  for (const r of rows.oi) add(10, r.venue, w => { w.i64(r.t); w.i64(r.at ?? r.t); w.f64(r.base); w.u8(r.quote === undefined ? 0 : 1); w.f64(r.quote ?? 0); });
  for (const r of rows.prints) add(5, r.id, w => { w.i64(r.t); w.u8(r.side === 'buy' ? 1 : 0); w.f64(r.price); w.f64(r.usd); w.u8(r.n === undefined ? 0 : 1); w.f64(r.lo ?? 0); w.f64(r.hi ?? 0); w.u32(r.n ?? 0); });
  for (const r of rows.footprint) add(7, r.inst, w => {
    w.i64(r.t); w.f64(r.step); w.u32(r.bins.length);
    for (const [bin, buy, sell, buyN, sellN] of r.bins) { w.i32(bin); w.f64(buy); w.f64(sell); w.u32(buyN ?? 0); w.u32(sellN ?? 0); }
    w.u8(r.stats ? 1 : 0);
    if (r.stats) { w.u32(r.stats.buyN); w.u32(r.stats.sellN); for (const v of [...r.stats.buy, ...r.stats.sell]) w.f64(v); w.u32(r.stats.big?.length ?? 0); for (const v of r.stats.big ?? []) w.f64(v); }
  });
  for (const g of rows.absorption) add(8, g.id, w => { w.i64(g.t0); w.u8(g.side === 'buy' ? 1 : 0); w.f64(g.price); w.u32(g.steps.length); for (const [credit, usd, n, first, last] of g.steps) { w.f64(credit); w.f64(usd); w.u32(n); w.i64(first); w.i64(last); } });
  for (const m of rows.absorptionMinutes) add(9, m.id, w => { w.i64(m.t); w.u32(m.n); w.f64(m.mean); w.f64(m.m2); w.f64(m.floor); });
  for (const r of rows.coverage) add(6, r.inst, w => { w.i64(r.from); w.i64(r.to); w.u8(r.kind === 'recovered' ? 1 : 0); for (const seam of [r.first, r.last]) { w.u8(seam ? 1 : 0); w.name(seam?.id ?? ''); w.i64(seam?.t ?? 0); } });
  const out = new Uint8Array(16 + size), head = new DataView(out.buffer);
  out.set([0x48, 0x4c, 0x4d, 0x43, 1]); head.setBigInt64(8, BigInt(hour), true);
  let at = 16;
  for (const r of records) { out.set(r, at); at += r.length; }
  return out.buffer;
}
