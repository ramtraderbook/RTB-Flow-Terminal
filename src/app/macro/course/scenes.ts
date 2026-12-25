import { short, usd } from './say.ts';
import type { Ctx, Mark, Scene, Tone } from './types.ts';

/** What the scenes of most chapters are made of. A day may be given by its date or by its place. Pure. */
export const at = (c: Ctx, day: string | number): number => typeof day === 'string' ? c.T.at(day) : day;
export const price = (c: Ctx, day: string | number): string => usd(c.T.close(at(c, day)));
/** The days in view from one to another, the last one that is shown, and what is drawn over them. */
export const sceneOf = (c: Ctx, from: string | number, to: string | number, cut: string | number, marks: readonly Mark[], more: Partial<Scene> = {}): Scene => ({ from: at(c, from), to: at(c, to), cut: at(c, cut), marks, ...more });
/** A day where it closed; without words of its own it says its date and price. */
export const flag = (c: Ctx, day: string | number, words?: string, tone?: Tone): Mark => { const i = at(c, day); return { k: 'flag', day: i, words: words ?? `${short(c.T, i)} · ${price(c, i)}`, ...(tone ? { tone } : {}) }; };
/** A day that is asked about, before its price is known. */
export const asked = (c: Ctx, day: string | number): Mark => { const i = at(c, day); return { k: 'days', from: i, to: i, words: short(c.T, i), tone: 'accent' }; };
