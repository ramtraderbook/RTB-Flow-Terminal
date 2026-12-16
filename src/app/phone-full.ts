import { GestureRecognizer } from './touch.ts';

/**
 * The Liq tab's ladder over a phone's whole page (Karl, 2026-12-15: "a double click on the liquidation chart should maximize it, should make
 * it use the entire screen of the phone"): the page's own bars and the tab's rows of buttons go, the figures, the range and the credit line
 * stay (mobile.css, `html[data-full]`). It is the page's own layout, never the browser's full screen, which a page on an iPhone is not given.
 *
 * Back gives the page back, as it closes a full screen anywhere else on a phone; without that, Back left the page and ended its recording. So
 * maximizing adds an entry to the history, marked in its state and with the same address, and the mark is what Back and Forward are read from.
 * Restoring any other way goes back over that entry. Never saved: a page loaded on a marked entry opens as always and drops the mark.
 */
export interface FullHost {
  /** Whether the ladder can fill the screen now: the phone arrangement, its tab open, levels there are for the coin. */
  allowed(): boolean;
  apply(on: boolean): void;
  history: Pick<History, 'state' | 'pushState' | 'replaceState' | 'back'>;
}

const MARK = 'liqFull';
const marked = (state: unknown): boolean => !!state && typeof state === 'object' && (state as Record<string, unknown>)[MARK] === true;

export class PhoneFull {
  #on = false;
  /** Going back over the entry: the browser says it has a moment later, and a press may come before that. */
  #leaving = false;
  constructor(private host: FullHost) { if (marked(host.history.state)) host.history.replaceState(null, ''); }

  get on(): boolean { return this.#on; }

  toggle(): void {
    if (this.#on) { this.leave(); return; }
    if (!this.host.allowed()) return;
    if (!marked(this.host.history.state)) this.#push();
    this.#set(true);
  }

  /** The page as it was, at once; the entry maximizing made goes after it. */
  leave(): void {
    if (!this.#on) return;
    this.#set(false);
    if (!this.#leaving && marked(this.host.history.state)) { this.#leaving = true; this.host.history.back(); }
  }

  /** Another tab, a window that is no longer a phone's: what cannot fill the screen does not. Turning the phone changes nothing. */
  sync(): void { if (!this.host.allowed()) this.leave(); }

  /** Back or Forward: as the entry the history is at now says. */
  popped(): void {
    const left = this.#leaving; this.#leaving = false;
    if (left && this.#on && !marked(this.host.history.state)) { this.#push(); return; }
    this.#set(marked(this.host.history.state) && this.host.allowed());
  }

  #push(): void { this.host.history.pushState({ [MARK]: true }, ''); }

  #set(on: boolean): void { if (on !== this.#on) { this.#on = on; this.host.apply(on); } }
}

/**
 * Two taps this near each other (px) and this soon after one another (ms, lift to lift) are one double tap on the ladder: reading two prices one
 * after the other is two taps, and since no tap waits here to see whether another comes, a slower hand than the map's 300 ms can be let in.
 */
const NEAR = 20, SOON_MS = 400;

/**
 * A double tap on a canvas that also answers each press at once, for a finger, a mouse and a pen alike: fed with the canvas's own pointer
 * events, before anything else looks at them. The recogniser is the page's (touch.ts), so a drag, a hold and two fingers are not taps.
 * `T` is what a press may change (the price read): the double tap is handed what it was before the first of its two presses.
 */
export class DoubleTap<T> {
  #before: [T | null, T | null] = [null, null];
  #taps: GestureRecognizer;
  constructor(onDouble: (before: T | null) => void, timers: { setTimer?: (fn: () => void, ms: number) => unknown; clearTimer?: (id: unknown) => void } = {}) {
    this.#taps = new GestureRecognizer({ doubleTap: () => onDouble(this.#before[0]), hold: () => { /* a hold reads on; it is no tap */ } }, { doubleTapDistance: NEAR, doubleTapMs: SOON_MS, ...timers });
  }
  /** `now` is what stands as the press lands, before it changes anything. */
  down(e: Pick<PointerEvent, 'pointerId' | 'clientX' | 'clientY' | 'timeStamp' | 'button'>, now: T | null): void {
    if (e.button !== 0) return;
    if (!this.#taps.active) this.#before = [this.#before[1], now];
    this.#taps.pointerDown(e.pointerId, { x: e.clientX, y: e.clientY }, e.timeStamp);
  }
  move(e: Pick<PointerEvent, 'pointerId' | 'clientX' | 'clientY' | 'timeStamp'>): void { this.#taps.pointerMove(e.pointerId, { x: e.clientX, y: e.clientY }, e.timeStamp); }
  up(e: Pick<PointerEvent, 'pointerId' | 'clientX' | 'clientY' | 'timeStamp'>): void { this.#taps.pointerUp(e.pointerId, { x: e.clientX, y: e.clientY }, e.timeStamp); }
  cancel(e: Pick<PointerEvent, 'pointerId'>): void { this.#taps.pointerCancel(e.pointerId); }
}
