/**
 * Waves switches itself off where the page cannot keep up with it (Karl, 2026-12-22: "if a sustained frame drop happens, waves disable
 * themselves", with a word at the page's foot), since a first visit opens with Waves on, on any screen.
 *
 * While the glass shows it counts the browser's frames for `BURST_MS` in every `EVERY_MS`, not all the time, so a page at rest rests. Only
 * `SLOW_BURSTS` slow counts in a row switch Waves off: about half a minute, which loading, a theme change or a dip does not last. A hidden
 * tab or a computer that slept is not counted, and the count starts afresh.
 */
export const BURST_MS = 2_000, EVERY_MS = 5_000, SLOW_BURSTS = 6;
/** How long after the glass comes on the counting starts: the page loads and builds its charts then. */
export const SETTLE_MS = 15_000;
/** Below this many frames a second a page is slow, unless its frames come evenly; below the second it is slow however they come. */
export const SLOW_FPS = 40, STALLED_FPS = 22;
/** An interval this long is a sleep or a debugger's pause, not a frame. */
const GAP_MS = 2_500;

/**
 * Whether a burst's frame intervals (ms) are a page that cannot keep up; null where they say nothing. Even frames at 30 a second are a 30 Hz
 * screen or a battery saver, which holds every page to it: switching Waves off would change nothing there.
 */
export function slowBurst(intervals: readonly number[]): boolean | null {
  const total = intervals.reduce((a, b) => a + b, 0);
  if (total < BURST_MS * 0.7 || intervals.some(dt => dt > GAP_MS)) return null;
  const fps = intervals.length * 1000 / total;
  if (fps < STALLED_FPS) return true;
  if (fps >= SLOW_FPS) return false;
  const sorted = [...intervals].sort((a, b) => a - b), at = (q: number): number => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))]!;
  return at(0.9) > at(0.1) * 1.4;
}

/** Counts while `watching()` holds and calls `slow` once the page has been slow for long enough; then it starts afresh. */
export class SlowGuard {
  #run = 0; #timer = 0;
  constructor(private o: { watching: () => boolean; slow: () => void }) {
    document.addEventListener('visibilitychange', () => { this.#run = 0; });
    this.#wait(SETTLE_MS);
  }

  /** The glass came on: the page settles before it is judged. */
  settle(): void { this.#run = 0; this.#wait(SETTLE_MS); }

  #wait(ms: number): void { window.clearTimeout(this.#timer); this.#timer = window.setTimeout(() => this.#count(), ms); }

  #count(): void {
    if (document.hidden || !this.o.watching()) { this.#run = 0; this.#wait(EVERY_MS); return; }
    const intervals: number[] = [], mine = this.#timer;
    let first = 0, last = 0;
    const frame = (now: number): void => {
      // Settled anew meanwhile: that wait goes on by itself.
      if (this.#timer !== mine) return;
      if (last) intervals.push(now - last); else first = now;
      last = now;
      if (!document.hidden && now - first < BURST_MS) { requestAnimationFrame(frame); return; }
      const slow = document.hidden || !this.o.watching() ? null : slowBurst(intervals);
      this.#run = slow === true ? this.#run + 1 : 0;
      if (this.#run >= SLOW_BURSTS) { this.#run = 0; this.o.slow(); }
      this.#wait(EVERY_MS - BURST_MS);
    };
    requestAnimationFrame(frame);
  }
}
