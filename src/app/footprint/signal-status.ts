// RTB: live status for the footprint signals panel notes and hover (cut/uncovered large orders, detector not judged).
import { t } from '../i18n.ts';

export interface SignalsStatus {
  /** The context this status belongs to (coin/market/timeframe/settings); empty before the first frame. */
  key: string;
  /** Some large-order answer was cut by the 5,000-order cap. */
  ordersCut: boolean;
  /** Some large-order window was not filled for the view (not loaded or did not reach it). */
  ordersUncovered: boolean;
  /** Some active detector answered "not judged" (rows too coarse, range too small or too little history). */
  notJudged: boolean;
  /** Non-empty reason codes seen (e.g. range, history); used by hover. */
  reasons: readonly string[];
  at: number;
}

export const EMPTY_SIGNALS_STATUS: Readonly<SignalsStatus> = Object.freeze({ key: '', ordersCut: false, ordersUncovered: false, notJudged: false, reasons: Object.freeze([]), at: 0 });

let status: SignalsStatus = EMPTY_SIGNALS_STATUS;
const listeners = new Set<() => void>();

export const signalsStatus = (): SignalsStatus => status;

export function onSignalsStatus(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function resetSignalsStatus(): void {
  if (status === EMPTY_SIGNALS_STATUS) return;
  status = EMPTY_SIGNALS_STATUS;
  for (const listener of [...listeners]) listener();
}

export function setSignalsStatus(next: Omit<SignalsStatus, 'at'> & { at?: number }): void {
  const value: SignalsStatus = { ...next, reasons: [...new Set(next.reasons)].sort(), at: next.at ?? Date.now() };
  if (value.key === status.key && value.ordersCut === status.ordersCut && value.ordersUncovered === status.ordersUncovered && value.notJudged === status.notJudged
    && value.reasons.length === status.reasons.length && value.reasons.every((r, i) => r === status.reasons[i])) return;
  status = value;
  for (const listener of [...listeners]) listener();
}

/** Reason code normalisation for a detector's "not judged" answer (the detector owns the API; this never guesses facts). */
export function notJudgedReason(value: unknown, fallback: string = 'history'): string | null {
  if (value === undefined) return fallback;
  if (value === null || typeof value !== 'object') return null;
  const o = value as Record<string, unknown>;
  const flag = o.judged === false || o.unjudged === true || o.notJudged === true;
  const raw = typeof o.notJudged === 'string' ? o.notJudged : typeof o.reason === 'string' ? o.reason : typeof o.why === 'string' ? o.why : typeof o.status === 'string' ? o.status : '';
  if (!flag && !raw) return null;
  const text = raw.toLowerCase();
  if (text && /loading/.test(text)) return 'fine-loading';
  if (text && /fine-load|fine load|no fine|older server/.test(text)) return 'fine-missing';
  if (text && /range|too small|narrow/.test(text)) return 'range';
  if (text && /coarse|fine|row|step|bucket|band/.test(text)) return 'coarse';
  if (fallback === 'range' || fallback === 'fine-missing' || fallback === 'fine-loading' || fallback === 'history' || fallback === 'coarse') return fallback;
  return 'history';
}

export function notJudgedReasonText(reason: string): string {
  if (reason === 'fine-loading') return t('Still loading fine rows…');
  if (reason === 'fine-missing') return t('No fine rows from this source');
  if (reason === 'range') return t('Range too small to judge');
  return reason === 'coarse' ? t('Rows too coarse to judge') : t('Too little recent history');
}

/** One-line panel note for detectors that could not judge (null when everything applicable was judged). */
export function signalsNotJudgedNote(s: SignalsStatus): string | null {
  if (!s.notJudged) return null;
  const reasons = s.reasons.map(notJudgedReasonText);
  return reasons.length ? `${t('Not judged on some candles:')} ${reasons.join('; ')}` : t('Not judged on some candles:');
}

/** One-line panel note for large orders that were cut or missing from the view. */
export function signalsOrdersNote(s: SignalsStatus): string | null {
  if (!s.ordersCut && !s.ordersUncovered) return null;
  if (s.ordersCut && s.ordersUncovered) return t('Large orders may be missing: the answer was cut at 5,000 orders and coverage does not reach every candle or size in view.');
  if (s.ordersCut) return t('Large orders may be missing: the answer was cut at 5,000 orders.');
  return t('Large orders may be missing: coverage does not reach every candle or size in view.');
}
