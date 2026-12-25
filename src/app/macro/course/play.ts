import { t } from '../../i18n.ts';
import { chapter as cost } from './chapters/cost.ts';
import { chapter as fewer } from './chapters/fewer.ts';
import { chapter as half } from './chapters/half.ts';
import { chapter as halving } from './chapters/halving.ts';
import { chapter as heat } from './chapters/heat.ts';
import { chapter as hindsight } from './chapters/hindsight.ts';
import { chapter as lamps } from './chapters/lamps.ts';
import { chapter as line } from './chapters/line.ts';
import { chapter as loss } from './chapters/loss.ts';
import { chapter as old } from './chapters/old.ts';
import { chapter as pair } from './chapters/pair.ts';
import { chapter as wall } from './chapters/wall.ts';
import { chapter as worst } from './chapters/worst.ts';
import { chapter as worth } from './chapters/worth.ts';
import { ORDER, place, type ChapterId } from './order.ts';
import type { Truth } from './truth.ts';
import { join } from './say.ts';
import { END, type Answer, type Chapter, type Ctx, type Memory, type Part, type Question, type Verdict } from './types.ts';

/**
 * How the course goes: which question is open, what has been said, what is remembered, and the way back. It knows nothing of the page, so a test can play it
 * (tests/macro-course.test.mts), and what it holds is plain data, so it can be left in the middle of a chapter and taken up again another day.
 */
const ALL: Readonly<Record<ChapterId, Chapter>> = { heat, line, pair, loss, worst, worth, half, fewer, wall, old, cost, halving, lamps, hindsight };
export const CHAPTERS: readonly Chapter[] = ORDER.map(id => ALL[id]);

/** One question as it was met, to go back to. */
interface Step { readonly id: string; readonly tries: number; readonly m: Memory; readonly reply: string; readonly words?: readonly string[] }
/** What is kept on the device. */
export interface Kept {
  readonly v: 2;
  /** The chapters that are finished, each with its sentence. Read back, it stands until the numbers are there to say it anew. */
  readonly done: Done;
  /** The chapter somebody is in, or has just finished, and how they came to its open question. */
  readonly at: { readonly id: ChapterId; readonly trail: readonly Step[] } | null;
  readonly m: Memory;
}
export type Done = Readonly<Partial<Record<ChapterId, string>>>;
export const NEW: Kept = { v: 2, done: {}, at: null, m: { dk: 0 } };

export class Play {
  m: Memory; done: Done;
  #open: Chapter | null = null; #trail: Step[] = []; #held: Verdict | null = null; #words: string[] = []; #row = 0;
  constructor(readonly T: Truth, kept: Kept = NEW) {
    this.m = { ...kept.m }; this.done = kept.done; this.renew(); const { at } = kept, of = at && ALL[at.id].questions;
    if (at?.trail.length && of && at.trail.every((s, i) => of[s.id] || (s.id === END && i === at.trail.length - 1))) { this.#open = ALL[at.id]; this.#trail = [...at.trail]; this.#words = [...(this.#step!.words ?? [])]; }
  }
  /** The sentences of finished chapters are said anew, as far as their numbers are there: in today's words, and in the language the page has now. Whether one of them has changed. */
  renew(): boolean { const was = this.done; this.done = Object.fromEntries(Object.entries(was).map(([id, own]) => { const c = ALL[id as ChapterId]; return [id, this.T.has(c.needs) ? c.own(this.ctx) : own]; })); return Object.entries(was).some(([id, own]) => this.done[id as ChapterId] !== own); }
  /** An answer that is still being looked at counts as gone on from: whoever comes back finds its reply over the next question. */
  get kept(): Kept { const { done, trail } = this.#held ? this.#led(this.#held) : { done: this.done, trail: this.#trail.map((s, i) => i === this.#trail.length - 1 && this.#words.length ? { ...s, words: this.#words } : s) }; return { v: 2, done, at: this.#open && trail.length ? { id: this.#open.id, trail } : null, m: this.m }; }

  /** The chapter that is open; null: the first page. */
  get chapter(): Chapter | null { return this.#open; }
  get #step(): Step | undefined { return this.#trail[this.#trail.length - 1]; }
  /** The open question's name; END once the chapter is through. */
  get id(): string { return this.#step?.id ?? END; }
  get question(): Question | null { return this.chapter?.questions[this.id] ?? null; }
  /** What the page said to the last answer. */
  get reply(): string { return this.#held ? this.#held.say : this.#step?.reply ?? ''; }
  get ctx(): Ctx { return { T: this.T, m: this.m, tries: this.#step?.tries ?? 0 }; }
  /** What was answered and is still being looked at; the next question waits. */
  get held(): Verdict | null { return this.#held; }
  /** The words of the sentence tapped so far. */
  get words(): readonly string[] { return this.#words; }
  /** How many of the chapter's questions have been met. */
  get met(): number { return new Set(this.#trail.map(s => s.id)).size; }
  /** How far the chapter has come, 0 to 1: the questions met, against those that would still come if none of them were answered. */
  get share(): number { if (!this.#open) return 0; const p = new Play(this.T, this.kept); let n = 0; for (; p.id !== END && n < 40; n++) { p.answer({ kind: 'dk' }); p.on(); } return this.met / (this.met + n); }
  /** Where to go on: the chapter that is open, or the first after the one just finished that isn't done yet, or the first of all that isn't. */
  get next(): ChapterId | null {
    const at = this.#open?.id; if (at && this.id !== END) return at; const left = ORDER.filter(id => !(id in this.done)); return left.find(id => !!at && place(id) > place(at)) ?? left[0] ?? null;
  }

  begin(id: ChapterId): void { const c = this.#open = ALL[id]; this.#held = null; this.#words = []; this.#trail = [{ id: c.first, tries: 0, m: { ...this.m }, reply: '' }]; }
  /** Take up a chapter that was left, or begin it. */
  open(id: ChapterId): void { if (this.#open?.id !== id || !this.#trail.length || this.id === END) this.begin(id); }

  answer(a: Answer): Verdict {
    const q = this.question!; let v = q.judge(a, this.ctx); v = this.#nudge(a, v); if (a.kind === 'dk' && !(v.tag.startsWith('dk') && v.next === this.id)) this.m = { ...this.m, dk: this.m.dk + 1 };
    this.m = { ...this.m, ...v.keep }; if (v.look || v.truth !== undefined) this.#held = v; else this.#go(v); return v;
  }
  /** Whoever says "I don't know" three times running hears what a guess is good for. Not where nobody can know. */
  #nudge(a: Answer, v: Verdict): Verdict {
    this.#row = a.kind === 'dk' ? this.#row + 1 : 0; if (this.#row !== 3 || this.#open!.open) return v; const say = t('By the way, even a wrong guess helps here. Your answer decides what you see next.'); return { ...v, say: v.say ? `${v.say} ${say}` : say };
  }
  /** On to what the last answer led to. */
  on(): void { const v = this.#held; if (v) { this.#held = null; this.#go(v); } }
  #go(v: Verdict): void { const { done, trail } = this.#led(v); this.#words = []; this.done = done; this.#trail = trail; }
  /** What a verdict makes of the chapter: its next question, or its end. */
  #led(v: Verdict): { done: Done; trail: Step[] } {
    const s = this.#step!, c = this.chapter!, m = { ...this.m }; if (v.next === END) return { done: { ...this.done, [c.id]: c.own(this.ctx) }, trail: [...this.#trail, { id: END, tries: 0, m, reply: '' }] };
    return { done: this.done, trail: [...this.#trail, { id: v.next, tries: v.next === s.id ? s.tries + 1 : 0, m, reply: v.say }] };
  }
  get canBack(): boolean { return this.#held !== null || this.#trail.length > 1; }
  /** Back to the question before, as if it had not been answered. */
  back(): void { if (this.#held) { this.#held = null; this.m = { ...this.#step!.m }; return; } if (this.#trail.length < 2) return; this.#trail = this.#trail.slice(0, -1); this.m = { ...this.#step!.m }; this.#words = [...(this.#step!.words ?? [])]; }
  /** A word of the sentence tapped. */
  tap(id: string): void { this.#words = this.#words.includes(id) ? this.#words : [...this.#words, id]; }
  /** One of the words that go too far and weren't tapped, with what there is to say to it. */
  passed(): string {
    const p = this.#parts.find(z => z.far === 'yes' && z.id && !this.#words.includes(z.id)); if (!p) return ''; const word = { word: p.text.replace(/[.,:]$/, '') };
    return join(this.#words.length ? t('What about “{word}”?', word) : t('You left the sentence as it is. What about “{word}”?', word), p.say);
  }
  /** What the page says to a tapped word. */
  word(id: string): string { const p = this.#parts.find(z => z.id === id); return p ? join(p.far === 'yes' && t('Yes.'), p.say) : ''; }
  get #parts(): readonly Part[] { const k = this.question?.control(this.ctx); return k?.do === 'words' ? k.parts : []; }
}
