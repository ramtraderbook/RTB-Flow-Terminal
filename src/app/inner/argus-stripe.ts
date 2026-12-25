import { el } from '../dom.ts';
import { STRIPE_DEFAULT, type StripeStyle } from '../look.ts';
import { deviceLength, pixelRatio, sharpens } from '../pixel-ratio.ts';
import { setTip, tipAbove } from '../tip.ts';
import { PITCH, ROWS } from './argus-lamps.ts';
import { RIM, clamp, type Face, type Inks, type Room } from './stripe/kit.ts';
import { StripePainter } from './stripe/painter.ts';

export { columnsOf } from './stripe/lamps.ts';
export type { Face } from './stripe/kit.ts';

/**
 * Argus's stripe in the bottom bar: a display set into the bar as the frame-rate meter is, of the kind that was chosen in the Design Studio (stripe/kinds.ts),
 * round lamps behind black glass where nothing was. What is new comes in once, each kind in its own way, and stands still; from then on nothing is drawn until
 * it says something else. The lamp at its right end is lit while something else happened that it does not say. A press opens Argus's panel. What it says:
 * argus-news.ts; its place in the bar: status-led.ts.
 */
/** Its height (CSS px), whatever its kind. */
export const HEIGHT = ROWS * PITCH + 2 * RIM;

const still = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** One canvas with a stripe on it, and the clock that brings something new in: it runs for that long and stops. */
export class StripeCanvas {
  readonly canvas = el('canvas', { ariaHidden: 'true' }); readonly #ctx = this.canvas.getContext('2d')!;
  #face: Face | null = null; #painter: StripePainter | null = null; #room: Room | null = null; #kind: StripeStyle; #at = 1; #frame = 0;
  constructor(kind: StripeStyle, private inks: (kind: StripeStyle) => Inks) { this.#kind = kind; }

  get kind(): StripeStyle { return this.#kind; }
  /** Be of this kind from now on. `plays`: what it says comes in once more, as this kind brings it. */
  wear(kind: StripeStyle, plays = false): void { if (kind === this.#kind) return; this.#kind = kind; this.#make(); this.#begin(plays); }
  /** Say this from now on. `runs`: it comes in, being new. */
  show(face: Face, runs: boolean): void {
    const was = this.#face, same = was !== null && was.words.join('|') === face.words.join('|') && was.arrow === face.arrow && was.tone === face.tone; if (same && was.lamp === face.lamp && !runs) return;
    this.#face = face; this.#painter?.say(face, !same); if (!same || runs) this.#begin(runs); else this.#draw();
  }
  /** What it says comes in once more. */
  replay(): void { this.#begin(true); }
  /** Its colours are others. */
  recolour(): void { this.#make(); this.#begin(false); }
  /** `box`: where it stands in the window (CSS px). Its place, the screen's sharpness or both have changed. */
  resize(box: { readonly left: number; readonly top: number; readonly width: number }): void {
    if (!box.width) return; const r = Math.max(1, Math.min(4, pixelRatio())), w = deviceLength(box.left, box.width, r), h = deviceLength(box.top, HEIGHT, r); this.canvas.width = w; this.canvas.height = h; this.#room = { w, h, r, wide: box.width }; this.#make(); this.#begin(false);
  }
  /** Draw what is there again. */
  redraw(): void { this.#draw(); }
  stop(): void { cancelAnimationFrame(this.#frame); this.#frame = 0; this.#at = 1; }

  #make(): void { if (!this.#room) return; this.#painter = new StripePainter(this.#kind, this.#room, this.inks(this.#kind)); if (this.#face) this.#painter.say(this.#face); }
  #begin(runs: boolean): void {
    this.stop(); const painter = this.#painter; if (!runs || !painter || document.hidden || still()) { this.#draw(); return; }
    const began = performance.now(); let step = painter.step(this.#at = 0); this.#draw();
    const next = (now: number): void => { const at = clamp((now - began) / painter.run), here = painter.step(at); this.#at = at; if (at >= 1 || here !== step) { step = here; this.#draw(); } this.#frame = at < 1 ? requestAnimationFrame(next) : 0; };
    this.#frame = requestAnimationFrame(next);
  }
  #draw(): void { this.#painter?.draw(this.#ctx, this.#at); }
}

export class ArgusStripe {
  readonly root = el('div', { class: 'ar-stripe', role: 'button', tabIndex: 0 });
  readonly #shown: StripeCanvas;
  /** `inks`: the theme's, for a kind of stripe. */
  constructor(press: (at: HTMLElement) => void, inks: (kind: StripeStyle) => Inks, kind: StripeStyle = STRIPE_DEFAULT) {
    this.#shown = new StripeCanvas(kind, inks); this.root.append(this.#shown.canvas); tipAbove(this.root);
    // A key's press is a click too, as a button's is: it takes the tip away.
    this.root.onclick = () => { press(this.root); }; this.root.onkeydown = event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); this.root.click(); } };
    sharpens({ resize: () => { this.resize(); }, paint: () => { this.#shown.redraw(); } });
  }

  get kind(): StripeStyle { return this.#shown.kind; }
  wear(kind: StripeStyle, plays: boolean): void { this.#shown.wear(kind, plays); }
  replay(): void { this.#shown.replay(); }
  show(face: Face, runs: boolean): void { this.#shown.show(face, runs); }
  /** What it says to the pointer and to a screen reader. */
  say(words: string, name: string): void { setTip(this.root, words); this.root.setAttribute('aria-label', `${name}. ${words.replaceAll('\n', '. ')}`); }
  /** The theme is another one. */
  recolour(): void { this.#shown.recolour(); }
  /** Its place in the bar, the screen's sharpness or both have changed. */
  resize(): void { this.#shown.resize(this.root.getBoundingClientRect()); }
}
