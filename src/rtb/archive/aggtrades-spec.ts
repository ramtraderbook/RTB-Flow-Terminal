/** Provenance and fixed-day scope of the RTB Flow Data aggTrades reconstruction (S17). */
export const AGGTRADES_PROVENANCE = 'RTB Flow Data aggTrades (Binance perp only)';
export const AGGTRADES_INSTRUMENT = 'binance:BTCUSDT';
export const AGGTRADES_SYMBOL = 'BTCUSDT';
export const DAY_MS = 86_400_000;

/** Only these five UTC dates may be reconstructed; the wider ~410-day import stays out of scope. */
export const AGGTRADES_ALLOWED_DATES = [
  '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13', '2026-12-14',
] as const;
export const AGGTRADES_ALLOWED_DAYS: readonly number[] = AGGTRADES_ALLOWED_DATES.map(date => Date.parse(`${date}T00:00:00Z`));

export function utcDateOf(day: number): string {
  if (!Number.isSafeInteger(day) || day < 0 || day % DAY_MS !== 0 || day > 8.64e15 - DAY_MS) throw new Error('Invalid UTC day');
  return new Date(day).toISOString().slice(0, 10);
}

export function assertAllowedAggTradesDay(day: number): void {
  const date = utcDateOf(day);
  if (!AGGTRADES_ALLOWED_DAYS.includes(day)) {
    throw new Error(`AggTrades import refuses ${date}: outside the explicit allow-list (${AGGTRADES_ALLOWED_DATES.join(', ')})`);
  }
}
