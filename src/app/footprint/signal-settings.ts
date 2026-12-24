// RTB: footprint signal switches, end-piece reserve and shared helpers (T18/T19).
/** The three end-piece marks: exhaustion, unusual cell and large orders. */
export type SignalMarkFlag = 'signalExhaustion' | 'signalUnusual' | 'signalOrders';
export const SIGNAL_MARK_FLAGS: readonly SignalMarkFlag[] = Object.freeze(['signalExhaustion', 'signalUnusual', 'signalOrders']);
/** The point-of-control path between candles. */
export const SIGNAL_PATH_FLAG = 'signalPocPath' as const;
export const SIGNAL_ALL_FLAGS: readonly (SignalMarkFlag | typeof SIGNAL_PATH_FLAG)[] = Object.freeze([...SIGNAL_MARK_FLAGS, SIGNAL_PATH_FLAG]);

/** Width (CSS px) reserved at the right edge of a marked row for the end piece, before the slot's own gap. */
export const SIGNAL_END_PIECE_PX = 14;
/** The recording's large-order floor, in dollars of BTC (scaled with the coin at use). */
export const SIGNAL_ORDER_FLOOR_USD = 25_000;
/**
 * The default smallest large order, in dollars of BTC (scaled with the coin at use): measured on 36 live 5m BTC candles
 * (2026-12-24, 417 drawn rows at $10, every counted market): $25K marked every row, $1M 26.6 %, and $1.5M 14.4 % (12.6 %
 * on average a candle), so the default stays within the 10–15 % target on a normal 5m candle while still marking real orders.
 */
export const SIGNAL_DEFAULT_ORDER_USD = 1_500_000;

export interface SignalSwitches {
  exhaustion: boolean;
  unusual: boolean;
  orders: boolean;
  pocPath: boolean;
}

export interface SignalSettingsInput {
  readonly signalExhaustion?: boolean;
  readonly signalUnusual?: boolean;
  readonly signalOrders?: boolean;
  readonly signalPocPath?: boolean;
  readonly signalMinOrderUsd?: number;
  readonly numberSize?: unknown;
}
export type SignalSettingsShape = SignalSettingsInput | null | undefined;

export function signalSwitches(settings: SignalSettingsShape): SignalSwitches {
  const s = settings ?? {};
  return { exhaustion: s.signalExhaustion === true, unusual: s.signalUnusual === true, orders: s.signalOrders === true, pocPath: s.signalPocPath === true };
}

export function signalMarksOn(settings: SignalSettingsShape): boolean {
  const s = settings ?? {};
  return s.signalExhaustion === true || s.signalUnusual === true || s.signalOrders === true;
}

export function signalAnyOn(settings: SignalSettingsShape): boolean {
  return signalMarksOn(settings) || settings?.signalPocPath === true;
}

/** Column room (CSS px) the end piece takes while any of the three mark switches is on; zero keeps the default geometry. */
export function signalReserve(settings: SignalSettingsShape): number {
  return signalMarksOn(settings) ? SIGNAL_END_PIECE_PX : 0;
}

/** The saved minimum large-order size in BTC dollars: absent/invalid is the data-chosen default ($1.5M). */
export function signalMinOrderUsd(settings: SignalSettingsShape): number {
  const v = settings?.signalMinOrderUsd;
  return typeof v === 'number' && Number.isFinite(v) && v >= SIGNAL_ORDER_FLOOR_USD ? v : SIGNAL_DEFAULT_ORDER_USD;
}

/** A stable key for the signal portion of the footprint settings (for frame caches). */
export function signalSettingsKey(settings: SignalSettingsShape): string {
  const s = settings ?? {};
  return `${s.signalExhaustion === true ? 1 : 0}${s.signalUnusual === true ? 1 : 0}${s.signalOrders === true ? 1 : 0}${s.signalPocPath === true ? 1 : 0}|${signalMinOrderUsd(settings)}|${s.numberSize ?? ''}`;
}
