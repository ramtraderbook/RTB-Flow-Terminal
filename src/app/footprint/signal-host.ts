// RTB: host that keeps the footprint's signal frame, fine exhaustion load, hover lines and layout seams in one module,
// so upstream panes carry only tiny marked hooks (S1).
import type { AppState } from '../store.ts';
import type { Bounds } from '../view.ts';
import { FootprintData, type FootprintLoad } from '../panes/footprint.ts';
import type { SignalPrintSource, SignalsFrame } from './signal-view.ts';
import { SignalsView } from './signal-view.ts';
import { signalRowLines } from './signal-hover.ts';
import { signalRowLayout, signalRowHitWidth, type BaseRowLayout } from './signal-geometry.ts';
import { signalAnyOn, signalMinOrderUsd, signalSwitches } from './signal-settings.ts';
import { signalFineStep, signalFineWant, signalFineMaxCandles } from './signal-fine.ts';
import { footprintFineAt } from './grouping.ts';
import { unusualLoadFrom } from './signals/unusual.ts';
import { footprintLayout } from '../panes/footprint.ts';
import { scaledUsd } from '../coin.ts';
import { printsEvidenceOf, rememberPrintsSource } from './signals/print-windows.ts';
import { withFootprintDeadline } from './signal-load.ts';
import { SIGNAL_STANDALONE_MIN_ROW_PX } from './signal-draw.ts';

export class SignalHost {
  readonly view = new SignalsView();
  /** The fixed fine-step load for the exhaustion detector only. */
  readonly fine = new FootprintData();
  /** One deadline wrapper per underlying fine load, so its outstanding cap and backoff persist across frames. */
  #fineRaw: FootprintLoad | null = null;
  #fineLoad: FootprintLoad | null = null;

  /** The print source with the view's own coverage in its revision: an answer that adds coverage and no print is still a new one. */
  #printsSeen: (SignalPrintSource & { of: SignalPrintSource }) | null = null;
  #seenPrints(src: SignalPrintSource, from: number, to: number): SignalPrintSource {
    let seen = this.#printsSeen;
    if (seen?.of !== src) seen = this.#printsSeen = { of: src, get prints() { return src.prints; }, printsRevision: '', printsFrom: (a, b) => src.printsFrom(a, b), printsWithin: (a, b) => src.printsWithin(a, b) };
    // The hub's own book says how many answers it took: an empty answer that widens coverage is a new answer.
    const st = printsEvidenceOf(src.prints);
    seen.printsRevision = st ? `${src.printsRevision}|${st.answers}` : `${src.printsRevision}|${src.printsFrom(from, to)}|${src.printsWithin(from, to)}`;
    return seen;
  }

  /** Clear the fine exhaustion load (no bars, no pending answer, no onLoad). */
  clearFine(): void { this.fine.clear(); }

  #boundedFineLoad(load: FootprintLoad): FootprintLoad {
    if (this.#fineRaw !== load) { this.#fineRaw = load; this.#fineLoad = withFootprintDeadline(load); }
    return this.#fineLoad!;
  }

  /** Ensure the fine exhaustion load for the drawn view plus its small margin, or clear it when exhaustion is off and nothing is drawn.
   *  Asked only while the marks can draw at this level of detail and for a bounded stretch of candles (JD-B-103); the load is bounded in
   *  time too, so a request that never settles frees the loader (JD-A-101). */
  ensureFine(o: {
    data: FootprintData; state: AppState; view: Bounds; drawn: boolean; markets: readonly string[];
    tf: string; tfMs: number; load: FootprintLoad; onLoad: () => void; sourceNow: number;
    lod?: { readonly barAlpha: number; readonly sellBuyAlpha: number }; rowPx?: number; plotW?: number;
  }): void {
    const sw = signalSwitches(o.state.footprint);
    const on = o.drawn && sw.exhaustion && o.markets.length > 0;
    if (on) {
      const mode = o.state.footprint.text ?? 'split';
      const prints = o.lod === undefined ? true : o.lod.sellBuyAlpha > 0.01 && mode !== 'none';
      const marksCanDraw = o.lod === undefined || (o.lod.barAlpha > 0.005 && (prints || o.rowPx === undefined || o.rowPx >= SIGNAL_STANDALONE_MIN_ROW_PX));
      const fine = o.data.fine > 0 ? o.data.fine : footprintFineAt(o.state.mark.price);
      const step = signalFineStep(o.tfMs, fine, o.state.mark.price);
      if (step > 0 && marksCanDraw) {
        const want = signalFineWant(o.view, o.tfMs);
        const candles = o.tfMs > 0 ? Math.ceil((want.to - want.from) / o.tfMs) : Infinity;
        if (candles <= signalFineMaxCandles(o.plotW)) {
          this.fine.ensure(o.markets.join(','), o.tf, { t0: want.from, t1: want.to, p0: o.view.p0, p1: o.view.p1 }, step, this.#boundedFineLoad(o.load), o.onLoad, [], o.sourceNow);
          return;
        }
      }
    }
    this.fine.clear();
  }

  /** The signals frame for this render, or null when every signal switch is off. */
  frameFor(o: {
    data: FootprintData; state: AppState; view: Bounds; tfMs: number; now: number; sourceNow: number;
    replaying: boolean; markets: readonly string[]; prints: SignalPrintSource | null;
  }): SignalsFrame | null {
    if (!signalAnyOn(o.state.footprint)) { this.view.clear(); return null; }
    if (o.prints) rememberPrintsSource(o.prints);
    const orders = signalSwitches(o.state.footprint).orders;
    const fineStatus = this.fine.step > 0 ? 'ready' : this.fine.busy || (this.fine.answered === null && this.fine.tally.failures === 0) ? 'loading' : 'unavailable';
    return this.view.frame({
      data: o.data, fineData: this.fine, settings: o.state.footprint, view: { t0: o.view.t0, t1: o.view.t1 },
      tfMs: o.tfMs, now: o.now, sourceNow: o.sourceNow, replaying: o.replaying, markets: o.markets, prints: o.prints && (orders ? this.#seenPrints(o.prints, o.view.t0, o.view.t1) : o.prints),
      fineStatus,
    });
  }

  layout<T extends BaseRowLayout>(base: T, settings: AppState['footprint']): T & { endPiece?: number } {
    return signalRowLayout(base, settings);
  }

  /** Width of the footprint row's hit area, including the signal end piece (JD-B-102). */
  hitWidth(layout: BaseRowLayout & { endPiece?: number }): number {
    return signalRowHitWidth(layout);
  }

  /** One call into our module for a candle slot's row layout with the signal end piece reserved. */
  rowLayout(slot: number, settings: AppState['footprint']): ReturnType<typeof footprintLayout> & { endPiece?: number } {
    return signalRowLayout(footprintLayout(slot), settings);
  }

  /** The shared print floor for the map: Trades' bubbles and/or large-order signals (minimum of the two). */
  ensurePrints(state: Pick<AppState, 'show' | 'footprint' | 'tradeBubbles'>, hub: { ensurePrints(view: Bounds, minUsd?: number): void }, view: Bounds): void {
    const floor = signalPrintFloor(state);
    if (floor !== null) hub.ensurePrints(view, floor);
  }

  /** Start of footprint bars for the unusual baseline, or unchanged when unusual is off. */
  unusualFrom(from: number, settings: { readonly signalUnusual?: boolean }, tfMs: number): number {
    return signalUnusualFrom(from, settings, tfMs);
  }

  hoverLines(barT: number, step: number, low: number, settings: AppState['footprint']) {
    return signalRowLines(this.view.current(), barT, step, low, settings);
  }
}

/** Start of the loaded bars needed as the unusual-cells baseline (the whole allowed recent stretch), or unchanged when unusual is off. */
export function signalUnusualFrom(from: number, settings: { readonly signalUnusual?: boolean }, tfMs: number): number {
  return settings.signalUnusual === true ? unusualLoadFrom(from, tfMs) : from;
}

/** The shared print floor required by the view: Trades' bubbles and/or large-order signals (min of the two). */
export function signalPrintFloor(state: Pick<AppState, 'show' | 'footprint' | 'tradeBubbles'>): number | null {
  const floors: number[] = [];
  if (state.show.bubbles) floors.push(scaledUsd(state.tradeBubbles.minUsd));
  if (state.show.footprint && state.footprint.signalOrders === true) floors.push(scaledUsd(signalMinOrderUsd(state.footprint)));
  return floors.length ? Math.min(...floors) : null;
}
