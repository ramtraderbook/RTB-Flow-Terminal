// RTB: a time limit for the footprint loads handed to our own FootprintData objects (signals alerts and the map's fine
// exhaustion load). An upstream request has no deadline: a request that never settles would hold FootprintData busy for
// good, so the alert or the fine load would stay silent until reload (JD-A-101, JD-B-105).
import type { FootprintLoad } from '../panes/footprint.ts';
import type { FootprintResponse } from '../source.ts';

/** How long one footprint load may hold its FootprintData before its promise is rejected. */
export const FOOTPRINT_LOAD_DEADLINE_MS = 20_000;

/**
 * Wrap a footprint loader so that no call holds its caller more than `timeoutMs`: after that its promise rejects, and a
 * late answer (or refusal) from the underlying request is dropped, never handed on. FootprintData's own failure path then
 * frees its busy flag and lets the next look ask again.
 */
export function withFootprintDeadline(load: FootprintLoad, timeoutMs = FOOTPRINT_LOAD_DEADLINE_MS): FootprintLoad {
  return (inst, tf, from, to, rowStep, cuts, budget, venues, sums, priority) => new Promise<FootprintResponse>((resolve, reject) => {
    let settled = false;
    const finish = (ok: boolean, value: FootprintResponse | unknown): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (ok) resolve(value as FootprintResponse); else reject(value);
    };
    const timer = setTimeout(() => finish(false, new Error(`footprint load timed out after ${timeoutMs} ms`)), timeoutMs);
    let answer: Promise<FootprintResponse>;
    try {
      answer = Promise.resolve(load(inst, tf, from, to, rowStep, cuts, budget, venues, sums, priority));
    } catch (error) {
      finish(false, error);
      return;
    }
    answer.then(body => finish(true, body), error => finish(false, error));
  });
}
