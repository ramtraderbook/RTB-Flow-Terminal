/**
 * The time of one scene of the Macro view's tour. A scene is an ordinary function that waits for its beats (`over`); its clock runs only while the
 * scene plays, so a scene that is held stands where it is and goes on from there. Leaving a scene throws away what it still waited for: the beat
 * in hand ends it (`SceneLeft`), and nothing of it runs on behind the next one. Pure; tests/macro-tour.test.mts.
 */
export class SceneLeft extends Error {}
interface Beat { readonly from: number; readonly ms: number; readonly run: (k: number) => void; readonly done: () => void; readonly left: (e: SceneLeft) => void }

/** A frame counts for no more than this, so a busy computer slows a scene down and never skips a part of it. */
const FRAME_MOST = 50;

export class Film {
  /** How long the scene has played (ms). */
  at = 0;
  readonly #beats = new Set<Beat>(); #over = false;
  /** `still`: for a visitor who asked for no motion; every beat is at its end at once. */
  constructor(readonly still = false) {}

  /** A beat of `ms`: `run` is told how far along it is, from 0 to 1. */
  over(ms: number, run: (k: number) => void = () => {}): Promise<void> {
    if (this.#over) return Promise.reject(new SceneLeft());
    if (this.still || ms <= 0) { run(1); return Promise.resolve(); }
    run(0); return new Promise((done, left) => { this.#beats.add({ from: this.at, ms, run, done, left }); });
  }
  /** One that runs beside the others and is waited for by nobody. */
  aside(ms: number, run: (k: number) => void): void { this.over(ms, run).catch(() => { /* the scene was left */ }); }
  /** An answer, or null once `ms` have played without one; where nothing moves it is waited for as long as it takes. */
  ask<T>(ms: number, answer: Promise<T>): Promise<T | null> {
    if (this.#over) return Promise.reject(new SceneLeft());
    let late: (e: SceneLeft) => void = () => {}; const left = new Promise<never>((_, no) => { late = no; }); this.#leavers.add(late);
    return Promise.race([answer, left, ...(this.still ? [] : [this.over(ms).then(() => null)])]);
  }
  readonly #leavers = new Set<(e: SceneLeft) => void>();

  /** `dt` ms went by while the scene played. */
  tick(dt: number): void {
    this.at += Math.min(FRAME_MOST, Math.max(0, dt));
    for (const b of [...this.#beats]) { const k = Math.min(1, (this.at - b.from) / b.ms); b.run(k); if (k >= 1) { this.#beats.delete(b); b.done(); } }
  }
  leave(): void {
    if (this.#over) return; this.#over = true; const e = new SceneLeft();
    for (const b of [...this.#beats]) b.left(e); for (const no of this.#leavers) no(e); this.#beats.clear(); this.#leavers.clear();
  }
}

/** Into a movement and out of it. */
export const ease = (k: number): number => k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2;
/** Fast at first, then coming to rest. */
export const rest = (k: number): number => 1 - (1 - k) ** 3;

/** How long words take to read (ms): a moment to find them, then by the letter; a sign of Chinese, Japanese or Korean says more than a letter. */
export function readMs(text: string): number { let n = 0; for (const c of text) n += /[぀-ヿ㐀-鿿가-힯]/.test(c) ? 2.4 : 1; return Math.round(1800 + 52 * n); }
