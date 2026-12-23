import { STRIDE, type TapeRing } from '../tape/ring.ts';

/**
 * The market's large orders on their way to the sheet behind the Design Studio (glass/sheet-waves.ts), which is loaded with the Studio and may
 * not be there. While a sheet takes them the page's own glass draws no waves of them (ui-glass.ts asks `sheetTakes`): the sheet covers it, and
 * two fields of the same orders would cost twice and, behind Clear, show twice.
 */
export type OrderSink = (x: number, y: number, usd: number, min: number, side: 0 | 1) => void;

let sink: OrderSink | null = null, seen = 0;

/** The sheet that takes the orders from now on, or null once it is gone. */
export function setOrderSink(next: OrderSink | null): void { sink = next; }
/** Whether a sheet takes them. */
export const sheetTakes = (): boolean => sink !== null;

/** One order (or one large change of flow) at a place on the window. */
export function feedOrder(x: number, y: number, usd: number, min: number): void { sink?.(x, y, usd, min, usd > 0 ? 0 : 1); }

/** The orders written to the tape since the last call, each of `min` or more where the map shows it. Without a sheet it only keeps the place. */
export function feedTape(ring: TapeRing | null, spotOf: (price: number, t: number) => { x: number; y: number } | null, min: number): void {
  if (!ring) return;
  if (sink && !document.hidden) {
    const d = ring.data;
    for (let k = Math.max(seen, ring.first, ring.written - 4000); k < ring.written; k++) {
      const at = (k % ring.capacity) * STRIDE, usd = d[at + 2]!;
      if (!(Math.abs(usd) >= min)) continue;
      const spot = spotOf(ring.p0 + d[at + 1]!, ring.t0 + d[at]!);
      if (spot) feedOrder(spot.x, spot.y, usd, min);
    }
  }
  seen = ring.written;
}
