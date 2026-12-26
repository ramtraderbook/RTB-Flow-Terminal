import type { KnobFeel } from '../macro/knob.ts';
import type { SoundEngine } from './engine.ts';
import { DEFAULT_SOUNDS, type SoundSettings } from './rules.ts';

/**
 * The click of the switch between the page's views (macro/knob.ts), worked out from what makes one in a real rotary switch: a sprung ball leaves its
 * notch (a faint tick), falls into the next (the clack: ball, knob and panel ring for a few thousandths of a second) and bounces once. It is numbers
 * alone, so there is no recording to fetch, and this file itself is fetched only by a page that has the click switched on (sounds.ts).
 *
 * A page is never told how loud its device is set, so no click can be made softer on one that is turned up. What a page does hold is its own share
 * of the loudest there is. That share is kept small: `CLICK_PEAK` at the volume every page begins with, and at any volume no more than `CLICK_MOST`.
 */
export const CLICK_PEAK = 0.063, CLICK_MOST = 0.125;
/** The peak of a click at the page's own volume, 0 to 1. */
export const clickLevel = (volume: number): number => Math.min(CLICK_MOST, CLICK_PEAK * Math.max(0, volume) / DEFAULT_SOUNDS.volume);

/** What rings when the ball falls: how high (Hz), for how long (ms, to a third) and how strongly. The panel, the knob, then the metal of the notches. */
const RINGS = [[230, 8, 0.42], [520, 7.5, 0.52], [1100, 5, 0.5], [2300, 3, 0.32], [3500, 2.2, 0.18]] as const;
/** The contact itself is noise, over in about a millisecond, without its low part. */
const HIT = 0.13, HIT_MS = 0.6, HIT_LOW = 0.32;
/** From the press to the clack (ms): the line reaches its stop then (switch.css). The bounce comes after it, and is this much weaker. */
const FALLS_MS = 55, BOUNCE_MS = 8, BOUNCE = 0.17, TICK = 0.1;
/** A stop more to the bottom sounds this much deeper from the first to the last, and no two clicks are quite the same. */
const DEEPER = 0.1, APART = 0.015;
/** A click that would come this long after the hand's movement is left out: sound was still locked. */
const LATE_MS = 120;
/** So long after the last click the audio device is let go, where the page has no other sound on. */
const REST_MS = 1_500;

function strike(out: Float32Array, rate: number, at: number, gain: number, pitch: number, dry: number, seed: number): void {
  let s = seed, low = 0;
  for (let i = Math.round(at / 1000 * rate), n = 0; i < out.length; i++, n++) {
    const ms = n / rate * 1000; if (ms > 80) return;
    let v = 0; for (const [hz, tau, amp] of RINGS) v += amp * Math.exp(-ms / (tau * dry)) * Math.sin(2 * Math.PI * hz * pitch * ms / 1000);
    s = (Math.imul(s, 1_664_525) + 1_013_904_223) >>> 0; const noise = s / 2 ** 31 - 1; low += (noise - low) * HIT_LOW;
    v += HIT * Math.exp(-ms / HIT_MS) * (noise - low);
    // It rises within a fifth of a millisecond, so that a loudspeaker is never thrown.
    out[i]! += gain * v * Math.min(1, ms / 0.2);
  }
}

/** A click as samples whose loudest is 1: `sent` with the tick before it, turned `over` by hand the clack at once, and a dull `knock` against the stop. */
export function clickSamples(rate: number, how: Parameters<KnobFeel['turned']>[0], pitch = 1): Float32Array<ArrayBuffer> {
  const out = new Float32Array(Math.ceil(rate * (how === 'sent' ? 0.17 : 0.11))), at = how === 'sent' ? FALLS_MS : 0;
  if (how === 'sent') strike(out, rate, 0, TICK, pitch * 1.35, 0.5, 7);
  strike(out, rate, at, 1, how === 'knock' ? pitch * 0.72 : pitch, how === 'knock' ? 0.6 : 1, 11);
  if (how !== 'knock') strike(out, rate, at + BOUNCE_MS, BOUNCE, pitch * 1.06, 0.7, 23);
  let most = 0; for (const v of out) most = Math.max(most, Math.abs(v));
  for (let i = 0; i < out.length; i++) out[i]! /= most;
  return out;
}

export class SwitchClick implements KnobFeel {
  readonly #made = new Map<string, Float32Array<ArrayBuffer>>(); #resting: ReturnType<typeof setTimeout> | undefined;
  constructor(private engine: Pick<SoundEngine, 'state' | 'unlock' | 'tap' | 'rest'>, private settings: () => SoundSettings) {}

  /** The hand is on the knob: a browser lets sound go with a touch and takes a moment for it, so it is asked before the click is due. */
  ready(): void { if (clickLevel(this.settings().volume) > 0) { void this.engine.unlock(); this.#rest(); } }
  turned(how: Parameters<KnobFeel['turned']>[0], stop: number, stops: number): void {
    const level = clickLevel(this.settings().volume) * (how === 'knock' ? 0.5 : 1), asked = performance.now(); if (!(level > 0)) return;
    const pitch = 1 + DEEPER * (0.5 - stop / Math.max(1, stops - 1)), made = (rate: number): Float32Array<ArrayBuffer> => {
      const key = `${how} ${stop} ${stops} ${rate}`, was = this.#made.get(key); if (was) return was;
      const now = clickSamples(rate, how, pitch); this.#made.set(key, now); return now;
    };
    const play = (): void => { if (performance.now() - asked < LATE_MS) this.engine.tap(made, level * (1 - Math.random() * 0.12), 1 + (Math.random() - 0.5) * 2 * APART); };
    if (this.engine.state === 'running') play(); else void this.engine.unlock().then(play);
    this.#rest();
  }
  /** Turned or only touched: the page does not keep the audio device for it. */
  #rest(): void { clearTimeout(this.#resting); this.#resting = setTimeout(() => { if (!this.settings().on) this.engine.rest(); }, REST_MS); }
}
