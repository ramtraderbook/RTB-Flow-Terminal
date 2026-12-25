import { ORDER, isChapter, type ChapterId } from './order.ts';
import { NEW, type Kept } from './play.ts';
import { LOW_IDS, type Low } from './truth.ts';
import type { CardId, Edges, Measure, Memory } from './types.ts';

/**
 * What a browser keeps of the course: the chapters that are done, the one somebody is in, and what they said that comes back later. It is read back with
 * care: a value of the wrong kind is left out, and every question has something to say without it. Pure.
 */
export const COURSE_KEY = 'hlm-macro-course-v2';
/** Where a course of seven chapters kept the same, with its chapters by number. What is found there is carried over and left as it was. */
export const OLD_KEY = 'hlm-macro-course-v1';
const OLD: readonly ChapterId[] = ['loss', 'worst', 'half', 'fewer', 'wall', 'lamps', 'hindsight'];
type Raw = Record<string, unknown>;
const object = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v), number = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v), text = (v: unknown): v is string => typeof v === 'string';
const COUNTS = ['fall', 'hands', 'g1', 'limit', 'bell', 'sure1', 'sure2', 'sure3', 'witnesses', 'half', 'trust', 'draws', 'hits'] as const, DAYS = ['called', 'coin', 'moved'] as const, YES = ['old', 'near', 'knew'] as const, EDGES = ['first', 'second', 'five', 'now'] as const, PRICES = ['line1', 'line2', 'costs'] as const, WHOLE = ['short', 'long', 'looked'] as const;
const MEASURES: readonly Measure[] = ['number', 'sticker', 'high'], CARDS: readonly CardId[] = ['loss', 'sticker', 'high', 'recent', 'long', 'taken', 'lamps', 'bell'];

/** `days`: how many days there are; a day beyond them is not one. */
export function readMemory(v: unknown, days: number): Memory {
  const r = object(v) ? v : {}, m: Memory = { dk: number(r.dk) && r.dk > 0 ? Math.floor(r.dk) : 0 };
  for (const k of COUNTS) if (number(r[k]) && r[k] >= 0 && r[k] <= 100) m[k] = r[k]; for (const k of DAYS) if (Number.isInteger(r[k]) && (r[k] as number) >= 0 && (r[k] as number) < days) m[k] = r[k] as number; for (const k of YES) if (typeof r[k] === 'boolean') m[k] = r[k]; for (const k of PRICES) if (number(r[k]) && r[k] >= 1 && r[k] <= 1e9) m[k] = r[k]; for (const k of WHOLE) if (Number.isInteger(r[k]) && (r[k] as number) >= 1 && (r[k] as number) < 10_000) m[k] = r[k] as number;
  for (const k of EDGES) { const e = r[k]; if (object(e) && number(e.lo) && number(e.hi) && e.lo > 0 && e.hi > e.lo) m[k] = { lo: e.lo, hi: e.hi } satisfies Edges; }
  for (const k of ['worst', 'worst2'] as const) if (LOW_IDS.includes(r[k] as Low)) m[k] = r[k] as Low; if (MEASURES.includes(r.by as Measure)) m.by = r.by as Measure; if (CARDS.includes(r.held as CardId)) m.held = r.held as CardId;
  if (Array.isArray(r.picked) && r.picked.every(text)) m.picked = r.picked; if (Array.isArray(r.bells) && r.bells.every(n => number(n) && n >= 0 && n <= 100)) m.bells = r.bells; if (Array.isArray(r.three) && r.three.every(c => CARDS.includes(c as CardId))) m.three = r.three as CardId[];
  return m;
}
const parsed = (raw: string | null): Raw | null => { try { const v: unknown = JSON.parse(raw ?? 'null'); return object(v) ? v : null; } catch { return null; } };
/** `was`: what the older course kept, read where there is nothing newer. */
export function readKept(raw: string | null, days: number, was: string | null = null): Kept {
  const v = parsed(raw), o = v?.v === 2 ? null : parsed(was); if (v?.v !== 2 && o?.v !== 1) return NEW; const r = o ?? v!, named = (id: unknown): ChapterId | null => o ? OLD[Number(id) - 1] ?? null : isChapter(id) ? id : null;
  const done: Partial<Record<ChapterId, string>> = {}; if (object(r.done)) for (const [k, own] of Object.entries(r.done)) { const id = named(k); if (id && text(own)) done[id] = own; }
  const { at } = r, id = object(at) ? named(o ? at.n : at.id) : null, trail = object(at) && Array.isArray(at.trail) && at.trail.length < 200 && at.trail.every(s => object(s) && text(s.id) && text(s.reply)) ? (at.trail as Raw[]).map(s => ({ id: s.id as string, reply: s.reply as string, tries: number(s.tries) ? s.tries : 0, m: readMemory(s.m, days), ...(Array.isArray(s.words) && s.words.every(text) ? { words: s.words } : {}) })) : null;
  return { v: 2, done: Object.fromEntries(ORDER.filter(q => q in done).map(q => [q, done[q]!])), at: id && trail ? { id, trail } : null, m: readMemory(r.m, days) };
}
