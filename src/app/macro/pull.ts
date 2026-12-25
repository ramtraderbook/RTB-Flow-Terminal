import type { MacroView } from './scale.ts';

/**
 * A line over the price pulled off its own place, to a multiple of itself, and the ways back there. Some lines say most as a multiple (all that
 * miners were ever paid, pulled up to one great high, shows whether the others came as far), but a line that has been moved looks as true as one that
 * has not. So its own place holds it a little, as the middle of a mixer's fader does; what it leaves stays there, dotted; its end says the multiple;
 * and a double-click, the key beside its name, Undo or Reset sends it back. Pure; tests/macro-pull.test.mts.
 */
/** How far (px) a hand must take a line before its own place lets go of it, and how near it must come to be caught there again. */
export const DETENT = 9;

/** Where a line was taken hold of: at which price, at which multiple it stood then, and the one it has by itself. */
export interface Grip { readonly from: number; readonly by: number; readonly home: number }
/** The multiple a hand at `y` has pulled a line to. */
export function pulledTo(v: MacroView, y: number, h: number, g: Grip): number {
  const at = Math.max(0, Math.min(h, y)); return Math.abs(v.yOf(g.from * g.home / g.by, h) - at) < DETENT ? g.home : g.by * v.pOf(at, h) / g.from;
}

/** What a hand has moved: the multiples lines are drawn at and the heights of strips, each by its id. */
export interface Moved { readonly by: Readonly<Record<string, number>>; readonly tall: Readonly<Record<string, number>> }
/** The multiples with one line's changed. A line at its own is not among them, so that one drawn through today's price goes on following it. */
export function withMultiple(by: Moved['by'], id: string, k: number, home: number): Record<string, number> { const { [id]: _, ...rest } = by; return k === home ? rest : { ...rest, [id]: k }; }
const same = (a: Moved['by'], b: Moved['by']): boolean => { const keys = Object.keys(a); return keys.length === Object.keys(b).length && keys.every(k => a[k] === b[k]); };
export const samePlaces = (a: Moved, b: Moved): boolean => same(a.by, b.by) && same(a.tall, b.tall);

/**
 * The moves Undo can take back, the last first, each with the drawings there were when it was made: where one of them was added, changed or taken
 * away since, Undo is the drawings' until they are as they were.
 */
export class Moves<D> {
  #all: { was: Moved; drawn: readonly D[] }[] = [];
  add(was: Moved, drawn: readonly D[]): void { this.#all.push({ was, drawn: [...drawn] }); if (this.#all.length > 40) this.#all.shift(); }
  next(drawn: readonly D[]): Moved | null { const last = this.#all[this.#all.length - 1]; return last && last.drawn.length === drawn.length && last.drawn.every((d, i) => d === drawn[i]) ? last.was : null; }
  back(drawn: readonly D[]): Moved | null { const was = this.next(drawn); if (was) this.#all.pop(); return was; }
}
