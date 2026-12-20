/**
 * Which candles the map draws, told to the page as it changes (Karl, 2026-12-17: zoomed out far enough the candles turn into longer ones by
 * themselves, and nothing said so: "there should be a small notification in the moment that switch happens, and also the top bar, the time,
 * should reflect that"). The chart's timeframe stays the one chosen: what is drawn is worked out from it at every zoom (`HeatPane.drawnTf`),
 * so zooming back in brings its candles back, and the scripts, the footprint and the statistics keep reading it.
 *
 * The top bar hears of a change in the frame that draws it. The note waits until the new candles have stood for `STAND_MS`, so a wheel turned
 * past a length and back says nothing, and is said for a zoom alone: another market, chart type or map width says nothing, and neither does
 * the first picture. A timeframe chosen whose candles have no room at this zoom is said too, or its button would seem to do nothing.
 */

/** What the price is drawn as: candles of `ms`, or (`line`) the line through the closes, where not even the longest candles have room. */
export interface Drawn { readonly ms: number; readonly line: boolean }
/** What the note says: longer candles after a zoom out, shorter ones after a zoom in, the line, or a timeframe chosen but drawn as longer candles. */
export type SwitchNote = { readonly kind: 'longer' | 'shorter'; readonly ms: number } | { readonly kind: 'line' } | { readonly kind: 'chosen'; readonly chosen: number; readonly ms: number };

/** How long the candles drawn have stood before the note says so. */
export const STAND_MS = 200;

const same = (a: Drawn, b: Drawn): boolean => a.ms === b.ms && a.line === b.line;

export class CandleSwitch {
  #drawn: Drawn | null = null;
  /** The candles the last note, or the last change that needed none, left a person with. */
  #told: Drawn | null = null;
  #tf = 0; #place = ''; #pressed = false;
  #stop: (() => void) | null = null;
  /** `later`: run something after a wait, giving back what calls it off (a test has a clock of its own). */
  constructor(private onDrawn: (drawn: Drawn) => void, private onNote: (note: SwitchNote) => void,
    private later: (run: () => void, ms: number) => () => void = (run, ms) => { const id = setTimeout(run, ms); return () => clearTimeout(id); }) {}

  /** What a frame drew: the chart's timeframe, what else but the zoom decides the length (`place`: market, chart type, map width), and the candles. */
  drewAs(tf: number, place: string, drawn: Drawn): void {
    const first = this.#drawn === null, moved = first || !same(this.#drawn!, drawn), chosen = !first && tf !== this.#tf;
    if (moved || chosen) { this.#drawn = drawn; this.onDrawn(drawn); }
    if (!first && !moved && !chosen && place === this.#place) return;
    if (first || chosen || place !== this.#place) {
      this.#tf = tf; this.#place = place; this.#told = drawn; this.#pressed = chosen;
      this.#stop?.(); this.#stop = null;
      if (chosen) this.#wait();
      return;
    }
    // A timeframe just chosen can still be framed anew: what stands then is said, not the way there.
    if (!this.#pressed && same(drawn, this.#told!)) { this.#stop?.(); this.#stop = null; return; }
    this.#wait();
  }

  #wait(): void {
    this.#stop?.();
    this.#stop = this.later(() => {
      this.#stop = null;
      const drawn = this.#drawn!, told = this.#told!, pressed = this.#pressed;
      this.#told = drawn; this.#pressed = false;
      if (pressed) { if (!drawn.line && drawn.ms !== this.#tf) this.onNote({ kind: 'chosen', chosen: this.#tf, ms: drawn.ms }); return; }
      if (same(drawn, told)) return;
      this.onNote(drawn.line ? { kind: 'line' } : { kind: !told.line && drawn.ms > told.ms ? 'longer' : 'shorter', ms: drawn.ms });
    }, STAND_MS);
  }
}
