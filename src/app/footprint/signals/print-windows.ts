// RTB: print evidence for the footprint signals, with no wrapper on the hub.
// - `rtbPrintsTaken` is called from hub.ts at the one place the hub itself takes a prints answer; it records what the hub
//   already has there (its window, whether the answer was full, live as judged when asking) and a stamp that changes with
//   every answer, and remembers the hub so the alert loader can reach `source.prints`.
// - The marks read the hub's own book, `printsFrom` and `printsWithin`, plus that evidence.
// - The alert's orders are its own: `ensureOwnPrints` asks the source for a candle's window and keeps its rows privately
//   (at most four candles). It asks for the chart's markets only where the source's prints call takes them (`printsOf`, the
//   route's `inst`), else narrows by size; a cut that may hide an order is told, never silent (JD-A-104). Nothing here touches
//   `hub.prints`, its windows, floors or trimming.
import { PRINTS_PER_ANSWER } from '../../../shared/prints.ts';
import { wholeFrom, type Print, type PrintBook } from '../../prints.ts';
import type { PrintsOf } from '../../prints.ts';

/** RTB: one print window: the map's held window or an alert's own candle window. */
export interface PrintsWindow { t0: number; t1: number; min: number; cut: boolean; live: boolean; floor: number }
/** RTB: an alert's own candle window and its rows (never in the hub's book). */
export interface OwnPrints extends PrintsWindow { rows: readonly Print[]; /** The markets asked for, or '' when the source could not take markets. */ idsKey: string }
export interface PrintsEvidence { /** Answers the hub has taken (its tray stamp): changes with each one. */ answers: number; /** The window the hub holds from its latest accepted answer, if any. */ main: PrintsWindow | null }
export interface HubPrintsLike {
  readonly prints: PrintBook;
  readonly source: unknown;
  sourceNow(): number;
}
interface PrintsLookup {
  prints?: (from: number, to: number, minUsd?: number, signal?: AbortSignal) => Promise<Print[]>;
  /** The prints call that takes the markets (`inst`) the route supports: those of `only.ids` alone, from minUsd. */
  printsOf?: (from: number, to: number, minUsd: number, only: { max: number; ids: readonly string[] }, signal?: AbortSignal) => Promise<PrintsOf>;
}
interface HubState {
  readonly hub: HubPrintsLike; answers: number; main: PrintsWindow | null; own: OwnPrints[];
  busy: { id: number; at: number; controller: AbortController; release?: () => void } | null; seq: number;
  outstanding: number; backoffUntil: number; backoffMs: number; serialized: boolean;
}
const MAX_OWN = 4;
/** RTB: how long one of the alert's own print requests holds the loader before the next may ask (a late answer is dropped). */
export const OWN_PRINT_TIMEOUT_MS = 60_000;
/** First pause after a timed-out print request; doubled up to 30 s so alerts return within 90 s of the server. */
const OWN_PRINT_BACKOFF_MS = 5_000;
export const OWN_PRINT_BACKOFF_MAX_MS = 30_000;
/** A source that ignores its AbortSignal has its outstanding slot abandoned after this stated wait. */
export const OWN_PRINT_ABANDON_MS = 5_000;
export const OWN_PRINT_MAX_OUTSTANDING = 2;
const hubs = new WeakMap<object, HubState>();

/** RTB: remember a hub for its print book (no source is read here); callable anytime, e.g. from the map's frame. */
export function rememberPrintsHub(hub: HubPrintsLike): void {
  if (!hubs.has(hub.prints)) hubs.set(hub.prints, { hub, answers: 0, main: null, own: [], busy: null, seq: 0, outstanding: 0, backoffUntil: 0, backoffMs: 0, serialized: false });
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

const ownFor = (st: HubState, from: number, to: number, minUsd: number, idsKey: string): OwnPrints | undefined =>
  st.own.find(w => w.min === minUsd && w.t0 === from && w.t1 === to && w.idsKey === idsKey);
/** RTB: the alert's private window for one candle, once its answer is in. */
export function ownPrintsFor(book: object, from: number, to: number, minUsd: number, markets?: readonly string[]): OwnPrints | undefined {
  const st = hubs.get(book);
  return st ? ownFor(st, from, to, minUsd, markets?.length ? markets.join(',') : '') : undefined;
}
/** RTB: make sure the alert's private window for one candle is asked; bounded (one request in flight, at most four candles kept).
 * A request still unanswered after OWN_PRINT_TIMEOUT_MS is aborted and no longer holds the loader; the next may ask after its
 * backoff and a late answer is dropped. A source that cannot cancel keeps at most two unsettled requests per loader.
 * `markets`: the chart's markets; the source's printsOf is asked for them alone when it exists (cap counts only those), else the
 * prints call is narrowed by size (`narrowMinUsd`) when a cut answer is answered with another ask. `wake` is called when a
 * successful answer lands, so the alert judge looks at it at once (JD-B-104). */
export function ensureOwnPrints(book: object, from: number, to: number, minUsd: number, markets?: readonly string[], narrowMinUsd?: number, wake?: () => void): 'ready' | 'waiting' | 'unavailable' {
  const st = hubs.get(book);
  if (!st || !(to > from)) return 'unavailable';
  const idsKey = markets?.length ? markets.join(',') : '';
  if (ownFor(st, from, to, minUsd, idsKey)) return 'ready';
  const now = Date.now();
  if (st.busy) {
    if (now - st.busy.at < OWN_PRINT_TIMEOUT_MS) return 'waiting';
    const timedOut = st.busy;
    st.busy = null;
    timedOut.controller.abort();
    timedOut.release?.();
    st.backoffMs = st.backoffMs > 0 ? Math.min(st.backoffMs * 2, OWN_PRINT_BACKOFF_MAX_MS) : OWN_PRINT_BACKOFF_MS;
    st.backoffUntil = now + st.backoffMs;
  }
  if (st.outstanding >= (st.serialized ? 1 : OWN_PRINT_MAX_OUTSTANDING) || now < st.backoffUntil) return 'waiting';
  // Look `source.prints` up at the call: a source attached or replaced after the hub was made (ChartHistory) is seen.
  const source = st.hub.source as PrintsLookup | null | undefined;
  if (typeof source?.printsOf !== 'function' && typeof source?.prints !== 'function') return 'unavailable';
  const id = ++st.seq;
  const controller = new AbortController();
  st.busy = { id, at: now, controller };
  const live = to >= now; // judged when asking, never when the answer comes
  const complete = (rows: readonly Print[], requestedMin: number, floorTold?: number, cutTold?: boolean): void => {
    if (!st.busy || st.busy.id !== id) return; // a late answer from a timed-out request is dropped
    const askedAt = st.busy.at;
    if (Date.now() - askedAt >= OWN_PRINT_TIMEOUT_MS) { st.busy = null; return; } // answered too late: dropped
    st.busy = null;
    st.backoffMs = 0; st.backoffUntil = 0;
    const cut = cutTold ?? rows.length >= PRINTS_PER_ANSWER;
    const floor = Math.max(wholeFrom(rows, requestedMin), floorTold !== undefined && Number.isFinite(floorTold) ? floorTold : 0);
    const w: OwnPrints = { t0: from, t1: to, min: minUsd, cut, live, floor, rows: [...rows], idsKey };
    st.own = [...st.own.filter(x => !(x.t0 === from && x.t1 === to && x.min === minUsd && x.idsKey === idsKey)), w].slice(-MAX_OWN);
    if (wake) queueMicrotask(wake);
  };
  const failed = (): void => { if (st.busy?.id === id) st.busy = null; };
  const run = <T>(call: () => Promise<T>, ok: (value: T) => void, no: () => void): void => {
    st.outstanding++;
    let down = false;
    let abandon: ReturnType<typeof setTimeout> | null = null;
    const release = (): void => { if (!down) { down = true; st.outstanding = Math.max(0, st.outstanding - 1); } };
    const scheduleAbandon = (): void => {
      if (down || abandon) return;
      abandon = setTimeout(() => { abandon = null; st.serialized = true; release(); }, OWN_PRINT_ABANDON_MS);
      (abandon as { unref?: () => void }).unref?.();
    };
    if (st.busy) st.busy.release = scheduleAbandon;
    const done = (fn: () => void): void => { if (abandon) { clearTimeout(abandon); abandon = null; } release(); fn(); };
    let answer: Promise<T>;
    try { answer = Promise.resolve(call()); } catch { done(no); return; }
    answer.then(value => done(() => ok(value)), () => done(no));
  };
  try {
    if (typeof source?.printsOf === 'function' && idsKey) {
      run(() => source.printsOf!.call(source, from, to, minUsd, { max: Infinity, ids: [...markets!] }, controller.signal), res => {
        // JD-A-104: judge the 5,000 cap on the answer BEFORE filtering by market. An old server's cut that leaves no order
        // of the chart's markets still keeps `everyone`, so its cut is seen and told.
        const full = res.everyone ?? res.prints;
        complete(res.prints, minUsd, Math.max(wholeFrom(full, minUsd), res.floor), full.length >= PRINTS_PER_ANSWER);
      }, failed);
    } else {
      const prints = source!.prints!;
      run(() => prints.call(source, from, to, minUsd, controller.signal), rows => {
        // A cut answer of everyone's orders may hide the chart's own: narrow by size (to the alert's size when given) and ask once more.
        const top = narrowMinUsd !== undefined && Number.isFinite(narrowMinUsd) && narrowMinUsd > minUsd ? narrowMinUsd : undefined;
        if (rows.length >= PRINTS_PER_ANSWER && idsKey && top !== undefined && st.busy?.id === id && !controller.signal.aborted) {
          run(() => prints.call(source, from, to, top, controller.signal), more => complete(more, top), () => complete(rows, minUsd));
        } else complete(rows, minUsd);
      }, failed);
    }
  } catch { st.busy = null; return 'unavailable'; }
  return 'waiting';
}
