// RTB: the hub's print windows and answers, wrapped around the hub from outside. The map's own window stays the hub's
// (`ensurePrints` and its reads untouched); the footprint alerts load their candle windows here with `source.prints`,
// never replacing the map's. hub.ts carries only one import and one constructor call of this module.
import { PRINTS_PER_ANSWER } from '../../../shared/prints.ts';
import { wholeFrom, type Print, type PrintBook } from '../../prints.ts';

/** RTB: a print window the alert loader filled (the map's is the hub's own). */
export interface PrintsWindow { t0: number; t1: number; min: number; cut: boolean; live: boolean; floor: number }
interface MainWindow extends PrintsWindow { revision: number }
export interface PrintsState {
  readonly book: PrintBook;
  /** Answers taken (the hub's own and the alert loader's): changes whenever a prints answer lands. */
  answers: number;
  own: PrintsWindow[];
  main: MainWindow | null;
  ownBusy: boolean;
}
const MAX_OWN = 4;
const states = new WeakMap<object, PrintsState & {
  fetch: (from: number, to: number, minUsd: number) => Promise<Print[]>;
  setOwn: (windows: PrintsWindow[], busy: boolean) => void;
  setMain: (w: MainWindow) => void;
  revision: () => number;
  onChange: () => void;
}>();

/** RTB: what the footprint signals read of a hub's print book (the hub's book, keyed by identity); undefined for other books. */
export function printsStateOf(book: object): (PrintsState & {
  fetch: (from: number, to: number, minUsd: number) => Promise<Print[]>;
  setOwn: (windows: PrintsWindow[], busy: boolean) => void;
  setMain: (w: MainWindow) => void;
  revision: () => number;
  onChange: () => void;
}) | undefined { return states.get(book); }

interface RtbHub {
  readonly prints: PrintBook;
  readonly source: { prints(from: number, to: number, minUsd?: number): Promise<Print[]> };
  printsRevision: number;
  printsFrom(from: number, to: number): number;
  printsWithin(from: number, to: number): number;
  ensurePrints(view: { t0: number; t1: number }, minUsd?: number): void;
  sourceNow(): number;
  onPrintsChanged(): void;
}

/** RTB: attach to a hub (called once from its constructor): count its answers, remember its window and let the alerts' loader read beside it. */
export function rtbHubPrints(hub: RtbHub): void {
  const book = hub.prints;
  if (states.has(book)) return;
  const fetch = hub.source.prints.bind(hub.source);
  let fromEnsure = 0;
  const state = {
    book, answers: 0, own: [] as PrintsWindow[], main: null as MainWindow | null, ownBusy: false, fetch,
    setOwn: (windows: PrintsWindow[], busy: boolean): void => { state.own = windows; state.ownBusy = busy; },
    setMain: (w: MainWindow): void => { state.main = w; },
    revision: (): number => hub.printsRevision,
    onChange: (): void => { hub.onPrintsChanged(); },
  };
  states.set(book, state);
  // Every answer the hub takes (through its ensurePrints, or the alert loader): counted, and the map's window remembered while the book keeps its revision.
  const ensure = hub.ensurePrints.bind(hub);
  hub.ensurePrints = (view: { t0: number; t1: number }, minUsd = 25_000): void => { fromEnsure++; try { ensure(view, minUsd); } finally { fromEnsure--; } };
  hub.source.prints = (from: number, to: number, minUsd?: number): Promise<Print[]> => {
    const viaEnsure = fromEnsure > 0, revision = hub.printsRevision;
    return fetch(from, to, minUsd).then(rows => {
      state.answers++;
      if (viaEnsure) {
        const min = minUsd ?? 25_000;
        state.setMain({ t0: from, t1: to, min, cut: rows.length >= PRINTS_PER_ANSWER, live: to >= Date.now(), floor: wholeFrom(rows, min), revision });
      }
      return rows;
    });
  };
  // The hub's public reads keep answering from the map's window and answer from the alert windows beside it.
  const ownFloor = (w: PrintsWindow): number => Math.max(w.floor + (w.cut ? 0.01 : 0), book.whole);
  const origFrom = hub.printsFrom.bind(hub), origWithin = hub.printsWithin.bind(hub);
  hub.printsFrom = (from: number, to: number): number => {
    let best = origFrom(from, to);
    const now = hub.sourceNow();
    for (const w of state.own) if (w.t0 <= from && (w.live || w.t1 >= Math.min(to, now))) best = Math.min(best, ownFloor(w));
    return best;
  };
  hub.printsWithin = (from: number, to: number): number => {
    let best = origWithin(from, to);
    for (const w of state.own) if (w.t0 < to && (w.live || w.t1 > from)) best = Math.min(best, ownFloor(w));
    return best;
  };
}

/** RTB: ask the source for one candle's own print window: bounded, one request in flight, one per window and size; kept beside the map's. */
export function ensureCandlePrints(book: object, from: number, to: number, minUsd: number): void {
  const st = states.get(book);
  if (!st || st.ownBusy || !(to > from)) return;
  if (st.own.some(w => w.min === minUsd && w.t0 <= from && (w.live || w.t1 >= to))) return;
  st.ownBusy = true;
  const live = to >= Date.now();
  st.fetch(from, to, minUsd).then(rows => {
    st.answers++;
    const whole = st.book.whole, main = st.main && st.main.revision === st.revision() ? st.main : null;
    st.book.add(rows, main
      ? { from: Math.min(main.t0, from), to: Math.max(main.live ? Infinity : main.t1, live ? Infinity : to) }
      : { from, to: live ? Infinity : to });
    if (whole > 0) st.book.whole = Math.max(st.book.whole, whole);
    st.setOwn([...st.own.filter(w => !(w.t0 === from && w.t1 === to && w.min === minUsd)), { t0: from, t1: to, min: minUsd, cut: rows.length >= PRINTS_PER_ANSWER, live, floor: wholeFrom(rows, minUsd) }].slice(-MAX_OWN), false);
    st.onChange();
  }, () => { /* the alert asks again on its next tick */ }).finally(() => { if (st.ownBusy) st.setOwn(st.own, false); });
}
