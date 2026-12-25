// RTB: a time limit and cancellation for the footprint loads handed to our own FootprintData objects (signals alerts and the
// map's fine exhaustion load). An upstream request has no deadline: a request that never settles would hold FootprintData
// busy for good, so the alert or the fine load would stay silent until reload (JD-A-101, JD-B-105).
// The map's fine load carries the abort signal through hub.footprint, the source and ChartHistory (one caller's abort never
// cancels a shared grid answer), and the alert loader sends a server route's request with it directly. On timeout the signal
// is aborted and a cancellable request frees its slot at once; a source that ignores the signal (the browser engine) has its
// slot abandoned after FOOTPRINT_LOAD_ABANDON_MS, so the loader always asks again while keeping at most two slots live. The
// pause after a timeout doubles from 5 s up to 30 s, so alerts return within 90 s of the server coming back (item 2).
import type { FootprintLoad } from '../panes/footprint.ts';
import type { FootprintResponse } from '../source.ts';
import { getFootprint } from '../net.ts';

/** How long one footprint load may hold its FootprintData before its promise is rejected. */
export const FOOTPRINT_LOAD_DEADLINE_MS = 60_000;
/** First pause after a timed-out load; doubled after each timeout up to a cap. */
export const FOOTPRINT_LOAD_BACKOFF_MS = 5_000;
export const FOOTPRINT_LOAD_BACKOFF_MAX_MS = 30_000;
/** A timed-out source that ignores its AbortSignal has its slot abandoned after this stated wait. */
export const FOOTPRINT_LOAD_ABANDON_MS = 5_000;
export const FOOTPRINT_LOAD_MAX_OUTSTANDING = 2;

/**
 * Wrap a footprint loader so that no call holds its caller more than `timeoutMs`: after that its signal is aborted and its
 * promise rejects, and a late answer (or refusal) from the underlying request is dropped, never handed on. FootprintData's
 * own failure path then frees its busy flag and lets the next look ask again after the timeout's backoff.
 */
export function withFootprintDeadline(load: FootprintLoad, timeoutMs = FOOTPRINT_LOAD_DEADLINE_MS): FootprintLoad {
  let outstanding = 0;
  let blockedUntil = 0;
  let backoff = FOOTPRINT_LOAD_BACKOFF_MS;
  let serialized = false;
  return (inst, tf, from, to, rowStep, cuts, budget, venues, sums, priority) => {
    const now = Date.now();
    if (outstanding >= (serialized ? 1 : FOOTPRINT_LOAD_MAX_OUTSTANDING)) return Promise.reject(new Error('footprint load: an earlier request is still unsettled'));
    if (now < blockedUntil) return Promise.reject(new Error('footprint load backing off after a timeout'));
    const controller = new AbortController();
    outstanding++;
    let released = false;
    const release = (): void => { if (!released) { released = true; outstanding = Math.max(0, outstanding - 1); } };
    return new Promise<FootprintResponse>((resolve, reject) => {
      let finished = false;
      let abandon: ReturnType<typeof setTimeout> | null = null;
      const timer = setTimeout(() => {
        if (finished) return;
        finished = true;
        controller.abort();
        blockedUntil = Date.now() + backoff;
        backoff = Math.min(backoff * 2, FOOTPRINT_LOAD_BACKOFF_MAX_MS);
        // A source that honours the signal rejects at once and its handler below releases the slot; one that ignores it has
        // its slot abandoned after the stated wait, so the loader always asks again.
        abandon = setTimeout(() => { abandon = null; serialized = true; release(); }, FOOTPRINT_LOAD_ABANDON_MS);
        (abandon as { unref?: () => void }).unref?.();
        reject(new Error(`footprint load timed out after ${timeoutMs} ms`));
      }, timeoutMs);
      (timer as { unref?: () => void }).unref?.();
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
        if (abandon) { clearTimeout(abandon); abandon = null; }
        release();
        if (finished) return;
        finished = true;
        backoff = FOOTPRINT_LOAD_BACKOFF_MS;
        blockedUntil = 0;
        resolve(body);
      }, error => {
        clearTimeout(timer);
        if (abandon) { clearTimeout(abandon); abandon = null; }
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
 * The ALERT footprint loader: the one caller that sends a server route directly and hands it the AbortSignal. Alerts read
 * only the just-settled candle window (and, for unusual cells, a recent baseline of at most 30 exact candles; the server's
 * 5,000 instrument-minute budget already bounds that), so their recent window never needs the older archive. On a server
 * page it goes straight to net.getFootprint with the signal (cancelling the browser request for real); other sources receive
 * the signal as their last call argument, and SignalHost/withFootprintDeadline bound the rest by their two-slot cap and
 * abandonment wait. The map's fine exhaustion load always calls hub.footprint so wrappers attached after the Hub
 * (ChartHistory's local order-flow archive and gap healing) stay in the path, and its signal now travels through them too.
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
