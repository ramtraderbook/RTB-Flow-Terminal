/** HLMT v1 writer shared with decoder fixtures (which may deliberately encode invalid fields). */
import { LT_LENGTH } from '../../shared/lt-sample.ts';
import { TILE_HEADER_BYTES, TILE_MAGIC, TILE_VERSION, levelOfUsd } from '../../app/archive/tiles.ts';

export interface EncColumn { index: number; n: number; step: number; bins: ArrayLike<number>; bid: ArrayLike<number>; ask: ArrayLike<number>; ltN?: number; lt?: ArrayLike<number>; open?: boolean; cut?: boolean }
export interface EncFile { level: number; packStart: number; windows: number; head?: boolean; through: number; books: [string, EncColumn[]][] }

export function encodeTile(f: EncFile): ArrayBuffer {
  const text = new TextEncoder();
  const books = f.books.map(([id, columns]) => ({ name: text.encode(id), columns }));
  let size = TILE_HEADER_BYTES;
  for (const { name, columns } of books) {
    size += 3 + name.length;
    for (const c of columns) size += 23 + 4 * c.bins.length + 2 * (c.bid.length + c.ask.length) + ((c.ltN ?? 0) > 0 ? 4 * LT_LENGTH : 0);
  }
  const out = new DataView(new ArrayBuffer(size));
  let at = 0;
  const u8 = (v: number): void => { out.setUint8(at, v); at += 1; };
  const u16 = (v: number): void => { out.setUint16(at, v, true); at += 2; };
  const u32 = (v: number): void => { out.setUint32(at, v, true); at += 4; };
  const i32 = (v: number): void => { out.setInt32(at, v, true); at += 4; };
  const i64 = (v: number): void => { out.setBigInt64(at, BigInt(v), true); at += 8; };
  const f32 = (v: number): void => { out.setFloat32(at, v, true); at += 4; };
  const f64 = (v: number): void => { out.setFloat64(at, v, true); at += 8; };
  for (const c of TILE_MAGIC) u8(c.charCodeAt(0));
  u16(TILE_VERSION); u16(f.level); i64(f.packStart); u16(f.windows); u16(f.head ? 1 : 0); i64(f.through); u16(f.books.length);
  if (at !== TILE_HEADER_BYTES) throw new Error(`header is ${at} bytes`);
  for (const { name, columns } of books) {
    u8(name.length); for (const b of name) u8(b);
    u16(columns.length);
    for (const c of columns) {
      u16(c.index); u8((c.open ? 1 : 0) | (c.cut ? 2 : 0)); u32(c.n); f64(c.step); u32(c.bins.length);
      for (let i = 0; i < c.bins.length; i++) i32(i ? c.bins[i]! - c.bins[i - 1]! : c.bins[i]!);
      for (let i = 0; i < c.bid.length; i++) u16(levelOfUsd(c.bid[i]!));
      for (let i = 0; i < c.ask.length; i++) u16(levelOfUsd(c.ask[i]!));
      u32(c.ltN ?? 0);
      if ((c.ltN ?? 0) > 0) { const lt = c.lt ?? new Array(LT_LENGTH).fill(0); for (let i = 0; i < LT_LENGTH; i++) f32(lt[i]!); }
    }
  }
  if (at !== size) throw new Error(`expected ${size} bytes, wrote ${at}`);
  return out.buffer;
}
