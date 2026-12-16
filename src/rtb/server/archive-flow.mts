import { familyKey, venueOfInstrument } from '../../shared/families.ts';
import type { OrderflowDay } from '../orderflow/day.mts';

export const venueOf = (id: string) => familyKey(venueOfInstrument(id));
export const emptyPath = () => ({ buy: 0, sell: 0, close: 0, min: 0, max: 0, seen: false });
export type DeltaPath = ReturnType<typeof emptyPath>;
export function addMinute(p: DeltaPath, buy: number, sell: number): void {
  p.buy += buy; p.sell += sell; p.close = p.buy - p.sell;
  p.min = Math.min(p.min, p.close); p.max = Math.max(p.max, p.close); p.seen = true;
}
export function minuteTotals(r: OrderflowDay['flow'][number]): [number, number, number] | null {
  const b = Buffer.from(r.seconds, 'base64');
  if (b.length !== 480 && b.length !== 720) return null;
  let buy = 0, sell = 0, price = 0;
  for (let i = 0; i < 60; i++) {
    buy += b.readFloatLE(i * 4); sell += b.readFloatLE(240 + i * 4);
    if (b.length === 720) { const px = b.readFloatLE(480 + i * 4); if (px > 0) price = px; }
  }
  return Number.isFinite(buy + sell + price) && buy >= 0 && sell >= 0 ? [buy, sell, price] : null;
}
export interface Marks { first: number; last: number; open: number; high: number; low: number; close: number; count: number }
export function addPrice(map: Map<string, Marks>, id: string, t: number, price: number): void {
  const m = map.get(id);
  if (!m) { map.set(id, { first: t, last: t, open: price, high: price, low: price, close: price, count: 1 }); return; }
  if (t < m.first) { m.first = t; m.open = price; }
  if (t >= m.last) { m.last = t; m.close = price; }
  m.low = Math.min(m.low, price); m.high = Math.max(m.high, price); m.count++;
}