// RTB: print evidence for the footprint signals, with no wrapper on the hub.
// - `rtbPrintsTaken` is called from hub.ts at the one place the hub itself takes a prints answer; it records what the hub
//   already has there (its window, whether the answer was full, live as judged when asking) and a stamp that changes with
//   every answer, and remembers the hub so the alert loader can reach `source.prints`.
// - The marks read the hub's own book, `printsFrom` and `printsWithin`, plus that evidence.
// - The alert's orders are its own: `ensureOwnPrints` asks `source.prints` (looked up when called) for a candle's window
//   and keeps its rows privately (at most four candles). Nothing here touches `hub.prints`, its windows, floors or trimming.
import { PRINTS_PER_ANSWER } from '../../../shared/prints.ts';
import { wholeFrom, type Print, type PrintBook } from '../../prints.ts';

/** RTB: one print window: the map's held window or an alert's own candle window. */
export interface PrintsWindow { t0: number; t1: number; min: number; cut: boolean; live: boolean; floor: number }
/** RTB: an alert's own candle window and its rows (never in the hub's book). */
export interface OwnPrints extends PrintsWindow { rows: readonly Print[] }
export interface PrintsEvidence { /** Answers the hub has taken (its tray stamp): changes with each one. */ answers: number; /** The window the hub holds from its latest accepted answer, if any. */ main: PrintsWindow | null }
export interface HubPrintsLike {
  readonly prints: PrintBook;
  readonly source: unknown;
  sourceNow(): number;
}
interface PrintsLookup { prints?: (from: number, to: number, minUsd?: number) => Promise<Print[]> }
interface HubState { readonly hub: HubPrintsLike; answers: number; main: PrintsWindow | null; own: OwnPrints[]; busy: { id: number; at: number } | null; seq: number }
const MAX_OWN = 4;
/** RTB: how long one of the alert's own print requests holds the loader before the next may ask (a late answer is dropped). */
export const OWN_PRINT_TIMEOUT_MS = 20_000;
const hubs = new WeakMap<object, HubState>();

/** RTB: remember a hub for its print book (no source is read here); callable anytime, e.g. from the map's frame. */
export function rememberPrintsHub(hub: HubPrintsLike): void {
  if (!hubs.has(hub.prints)) hubs.set(hub.prints, { hub, answers: 0, main: null, own: [], busy: null, seq: 0 });
}
/** RTB: remember a hub passed where a print source is expected (the map hands its hub to the signals frame). */
export function rememberPrintsSource(source: unknown): void {
  if (!source || typeof source !== 'object') return;
  const hub = source as Partial<HubPrintsLike>;
  if (hub.prints && typeof hub.sourceNow === 'function' && 'source' in hub) rememberPrintsHub(hub as HubPrintsLike);
}
/** RTB: called from hub.ts where the hub itself takes a prints answer, passing what the hub already has there. */
export function rtbPrintsTaken(hub: HubPrintsLike, from: number, to: number, minUsd: number, live: boolean, rows: readonly Print[], accepted: boolean): void {
  rememberPrintsHub(hub);
  const st = hubs.get(hub.prints)!;
  st.answers++;
  // No guessing by call order: the window is recorded only when the hub accepted this answer as the window it holds.
  if (accepted) st.main = { t0: from, t1: to, min: minUsd, cut: rows.length >= PRINTS_PER_ANSWER, live, floor: wholeFrom(rows, minUsd) };
}
/** RTB: the hub's answer stamp and the held window evidence for the marks' coverage. */
export function printsEvidenceOf(book: object): PrintsEvidence | undefined {
  const st = hubs.get(book);
  return st ? { answers: st.answers, main: st.main } : undefined;
}

const ownFor = (st: HubState, from: number, to: number, minUsd: number): OwnPrints | undefined =>
  st.own.find(w => w.min === minUsd && w.t0 === from && w.t1 === to);
/** RTB: the alert's private window for one candle, once its answer is in. */
export function ownPrintsFor(book: object, from: number, to: number, minUsd: number): OwnPrints | undefined {
  const st = hubs.get(book);
  return st ? ownFor(st, from, to, minUsd) : undefined;
}
/** RTB: make sure the alert's private window for one candle is asked; bounded (one request in flight, at most four candles kept).
 * A request still unanswered after OWN_PRINT_TIMEOUT_MS no longer holds the loader: the next may ask and a late answer is dropped. */
export function ensureOwnPrints(book: object, from: number, to: number, minUsd: number): 'ready' | 'waiting' | 'unavailable' {
  const st = hubs.get(book);
  if (!st || !(to > from)) return 'unavailable';
  if (ownFor(st, from, to, minUsd)) return 'ready';
  const now = Date.now();
  if (st.busy) {
    if (now - st.busy.at < OWN_PRINT_TIMEOUT_MS) return 'waiting';
    st.busy = null; // timed out: the old answer, if it ever comes, no longer matches the current request
  }
  // Look `source.prints` up at the call: a source attached or replaced after the hub was made (ChartHistory) is seen.
  const source = st.hub.source as PrintsLookup | null | undefined, prints = source?.prints;
  if (typeof prints !== 'function') return 'unavailable';
  let answer: Promise<Print[]>;
  try { answer = Promise.resolve(prints.call(source, from, to, minUsd)); } catch { return 'unavailable'; }
  const id = ++st.seq;
  st.busy = { id, at: now };
  const live = to >= now; // judged when asking, never when the answer comes
  answer.then(rows => {
    if (!st.busy || st.busy.id !== id) return; // a late answer from a timed-out request is dropped
    const askedAt = st.busy.at;
    st.busy = null;
    if (Date.now() - askedAt >= OWN_PRINT_TIMEOUT_MS) return; // answered too late: dropped
    const w: OwnPrints = { t0: from, t1: to, min: minUsd, cut: rows.length >= PRINTS_PER_ANSWER, live, floor: wholeFrom(rows, minUsd), rows };
    st.own = [...st.own.filter(x => !(x.t0 === from && x.t1 === to && x.min === minUsd)), w].slice(-MAX_OWN);
  }, () => { /* the alert asks again on its next tick */ if (st.busy?.id === id) st.busy = null; });
  return 'waiting';
}
