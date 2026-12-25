/** Dollars in as few figures as tell them: $812, $34.9K, $1.52B. */
export function compactMoney(v: number): string {
  if (!Number.isFinite(v)) return '–'; const a = Math.abs(v), [k, u] = a >= 1e12 ? [1e12, 'T'] : a >= 1e9 ? [1e9, 'B'] : a >= 1e6 ? [1e6, 'M'] : a >= 1e3 ? [1e3, 'K'] : [1, '']; return `${v < 0 ? '−' : ''}$${Number((a / k).toPrecision(3))}${u}`;
}
