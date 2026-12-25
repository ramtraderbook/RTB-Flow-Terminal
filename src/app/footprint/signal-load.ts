// RTB: a time limit and cancellation for the footprint loads handed to our own FootprintData objects (signals alerts and the
// map's fine exhaustion load). An upstream request has no deadline: a request that never settles would hold FootprintData
// busy for good, so the alert or the fine load would stay silent until reload (JD-A-101, JD-B-105).
// The alert loader below can cancel a server-page request for real (AbortSignal passed to net.getFootprint). The map's fine
// load always calls hub.footprint so wrappers attached after the Hub (ChartHistory's order-flow archive and gap healing)
// stay in the path; it gets no cancellation through the source, so it is bounded instead by withFootprintDeadline's cap of
// two unsettled requests and its backoff (as is any other source that cannot cancel), so a dead server never takes the
// browser's six connections.
import type { FootprintLoad } from '../panes/footprint.ts';
import type { FootprintResponse } from '../source.ts';
import { getFootprint } from '../net.ts';

/** How long one footprint load may hold its FootprintData before its promise is rejected. */
export const FOOTPRINT_LOAD_DEADLINE_MS = 20_000;
/** First pause after a timed-out load; doubled after each timeout up to a cap. */
export const FOOTPRINT_LOAD_BACKOFF_MS = 5_000;
const FOOTPRINT_LOAD_BACKOFF_MAX_MS = 300_000;

/**
 * Wrap a footprint loader so that no call holds its caller more than `timeoutMs`: after that its signal is aborted and its
 * promise rejects, and a late answer (or refusal) from the underlying request is dropped, never handed on. FootprintData's
 * own failure path then frees its busy flag and lets the next look ask again after the timeout's backoff.
 */
export function withFootprintDeadline(load: FootprintLoad, timeoutMs = FOOTPRINT_LOAD_DEADLINE_MS): FootprintLoad {
  let outstanding = 0;
  let blockedUntil = 0;
  let backoff = FOOTPRINT_LOAD_BACKOFF_MS;
  return (inst, tf, from, to, rowStep, cuts, budget, venues, sums, priority) => {
    const now = Date.now();
    if (outstanding >= 2) return Promise.reject(new Error('footprint load: an earlier request is still unsettled'));
    if (now < blockedUntil) return Promise.reject(new Error('footprint load backing off after a timeout'));
    const controller = new AbortController();
    outstanding++;
    let released = false;
    const release = (): void => { if (!released) { released = true; outstanding = Math.max(0, outstanding - 1); } };
    return new Promise<FootprintResponse>((resolve, reject) => {
      let finished = false;
      const timer = setTimeout(() => {
        if (finished) return;
        finished = true;
        controller.abort();
        blockedUntil = Date.now() + backoff;
        backoff = Math.min(backoff * 2, FOOTPRINT_LOAD_BACKOFF_MAX_MS);
        reject(new Error(`footprint load timed out after ${timeoutMs} ms`));
      }, timeoutMs);
      let answer: Promise<FootprintResponse>;
      try {
        answer = Promise.resolve(load(inst, tf, from, to, rowStep, cuts, budget, venues, sums, priority, controller.signal));
      } catch (error) {
        clearTimeout(timer);
        release();
        finished = true;
        reject(error);
        return;
      }
      answer.then(body => {
        clearTimeout(timer);
        release();
        if (finished) return;
        finished = true;
        backoff = FOOTPRINT_LOAD_BACKOFF_MS;
        blockedUntil = 0;
        resolve(body);
      }, error => {
        clearTimeout(timer);
        release();
        if (finished) return;
        finished = true;
        reject(error);
      });
    });
  };
}

/** What our loads need from a Hub: its footprint call and its source. */
export interface HubFootprintLike {
  readonly source: { readonly kind?: string; readonly footprint?: (...args: never[]) => Promise<FootprintResponse>; readonly bootstrap?: unknown };
  footprint(inst: string, tf: string, from: number, to: number, rowStep: number, cuts: readonly number[], budget?: number, venues?: boolean, sums?: boolean, priority?: 'high' | 'low'): Promise<FootprintResponse>;
}

/**
 * The ALERT footprint loader, the one caller that sends a server route directly and hands it the AbortSignal. Alerts read
 * only the just-settled candle window (and, for unusual cells, a recent baseline of at most 30 exact candles; the server's
 * 5,000 instrument-minute budget already bounds that), so their recent window never needs the older archive. On a server
 * page it goes straight to net.getFootprint with the signal (cancelling the browser request for real); other sources receive
 * the signal as their last call argument, and a source that cannot cancel is bounded by withFootprintDeadline's outstanding cap.
 * The map's fine exhaustion load does NOT use this: it always calls hub.footprint so wrappers attached after the Hub
 * (ChartHistory's local order-flow archive and gap healing) stay in the path, and SignalHost/withFootprintDeadline bound its
 * requests by the same outstanding cap and backoff (no cancellation reaches through the source).
 */
export function footprintLoadForSignals(hub: HubFootprintLike): FootprintLoad {
  return (inst, tf, from, to, rowStep, cuts, budget, venues, sums, priority, signal) => {
    if (signal) {
      const source = hub.source;
      if (source?.kind === 'server' && typeof source.bootstrap === 'function') {
        return getFootprint(inst, tf, from, to, rowStep, cuts, budget, venues, sums, priority, signal);
      }
      const call = source?.footprint as ((...args: unknown[]) => Promise<FootprintResponse>) | undefined;
      if (typeof call === 'function') return call.call(source, inst, tf, from, to, rowStep, cuts, budget, venues, sums, priority, signal);
    }
    return hub.footprint(inst, tf, from, to, rowStep, cuts, budget, venues, sums, priority);
  };
}
