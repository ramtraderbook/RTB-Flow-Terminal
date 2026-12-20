/** Per-set first/last bounds published in local order-flow `latest.json` (`[first, last)` epoch milliseconds). */
export interface OrderflowSetBounds { readonly first: number; readonly last: number }
export type OrderflowBounds = Readonly<Record<string, OrderflowSetBounds>>;

export function parseOrderflowBounds(value: unknown): OrderflowBounds | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const out: Record<string, OrderflowSetBounds> = {};
  for (const [set, raw] of Object.entries(value as Record<string, unknown>)) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
    const entry = raw as Record<string, unknown>;
    const first = entry.first, last = entry.last;
    if (typeof first !== 'number' || !Number.isSafeInteger(first) || first < 0 ||
      typeof last !== 'number' || !Number.isSafeInteger(last) || last < 0 || last < first) return undefined;
    out[set] = { first, last };
  }
  return out;
}
export const orderflowSetFirst = (bounds: OrderflowBounds | undefined, set: string, fallback: number): number => bounds?.[set]?.first ?? fallback;
export const orderflowSetThrough = (bounds: OrderflowBounds | undefined, set: string, fallback: number): number => bounds?.[set]?.last ?? fallback;
