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
