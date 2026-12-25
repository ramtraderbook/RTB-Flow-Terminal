import { readFileSync } from 'node:fs';
import type { Days } from '../src/app/macro/candles.ts';
import { ORDER, place, type ChapterId } from '../src/app/macro/course/order.ts';
import { CHAPTERS, NEW, Play } from '../src/app/macro/course/play.ts';
import { SERIES, Truth, type Needs } from '../src/app/macro/course/truth.ts';
import type { Answer, Control, Ctx, Memory, Question } from '../src/app/macro/course/types.ts';
import { readChain, readCost, readLeft, readPrices, type ChainSeries } from '../src/app/macro/data.ts';

/** People for the course: every answer a question can be given, and whole ways through it, for tests/macro-course.test.mts and for the printed script. */
const at = (path: string): string => `src/app/public/macro/${path}`;
const bytes = (path: string): ArrayBuffer => { const b = readFileSync(at(path)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer; };
const json = (path: string): unknown => JSON.parse(readFileSync(at(path), 'utf8'));
/**
 * The same days with more behind them, made up: for half of them the price stands far under every close of this fall, then over every one there ever was; hardly a coin is
 * in profit, then every one, and each day more losses are taken than on any before.
 */
function grown(days: Days, chain: ReadonlyMap<string, ChainSeries>, more: number): [Days, Map<string, ChainSeries>] {
  const n = days.n + more, late = (i: number): number => i < days.n + more / 2 ? 15_000 : 400_000, on = (a: Float64Array, v: (i: number) => number): Float64Array => Float64Array.from({ length: n }, (_, i) => i < days.n ? a[i]! : v(i)), DAY = 86_400_000;
  const value = (id: string, i: number, last: number): number => id === 'supply_in_profit_share' ? late(i) < 100_000 ? 15 : 100 : id === 'realized_loss_sum_24h' ? 9e10 : last * 1.1;
  return [{ from: days.from, n, o: on(days.o, late), h: on(days.h, late), l: on(days.l, late), c: on(days.c, late), v: on(days.v, () => 1e12) }, new Map([...chain].map(([id, s]) => {
    const ends = Math.round((days.from - s.from) / DAY) + n, last = s.data[s.data.length - 1]!; return [id, { ...s, data: Float64Array.from({ length: ends }, (_, k) => k < s.data.length ? s.data[k]! : value(id, k - (ends - n), last)) }];
  }))];
}
/** The course's numbers, from the files the page itself loads; `more`: that many made-up days later; `needs`: with nothing but what a chapter says it stands on. */
export async function truth(more = 0, needs: Needs = { chain: SERIES, cost: true, left: true }): Promise<Truth> {
  const chain = new Map<string, ChainSeries>((needs.chain ?? []).map(id => [id, readChain(json(`chain/${id}.json`))!]));
  const days = readPrices(json('prices/BTC.json'))!.days, [d, on] = more ? grown(days, chain, more) : [days, chain];
  return new Truth(d, { chain: on, ...(needs.cost ? { cost: (await readCost(bytes('cost.bin')))! } : {}), ...(needs.left ? { left: (await readLeft(bytes('left.bin')))! } : {}) });
}

export const DK: Answer = { kind: 'dk' }, NONE: Answer = { kind: 'none' };
/** A small random source that gives the same every time. */
export function rng(seed: number): () => number { let s = seed >>> 0; return () => { s = s + 0x6D2B79F5 >>> 0; let x = Math.imul(s ^ s >>> 15, 1 | s); x = x + Math.imul(x ^ x >>> 7, 61 | x) ^ x; return ((x ^ x >>> 14) >>> 0) / 4294967296; }; }
const subsets = (ids: readonly string[], size?: number): string[][] => Array.from({ length: 2 ** ids.length }, (_, k) => ids.filter((_, i) => k >> i & 1)).filter(s => size === undefined || s.length === size);
const grid = (a: number, b: number, n: number): number[] => Array.from({ length: n + 1 }, (_, i) => a * (b / a) ** (i / n));

/** Every answer a control can give; of a long row of days every `step`th. */
export function answers(q: Question, c: Ctx, step = 1): Answer[] {
  const k = q.control(c), out: Answer[] = q.dk?.(c) === '' ? [] : [DK], count = (a: number, b: number): void => { for (let n = a; n <= b; n++) out.push({ kind: 'count', n }); };
  switch (k.do) {
    case 'coins': count(k.locked?.tone === 'loss' ? k.locked.n : 0, k.most ?? 100 - (k.locked?.tone === 'profit' ? k.locked.n : 0)); break;
    case 'bar': count(k.min, k.max); break;
    case 'day': { const met = new Set<number>(); for (let d = k.from; d <= k.to; d += d + step > k.to && d < k.to ? k.to - d : step) { const day = k.snap ? k.snap(d) : d; if (!met.has(day)) { met.add(day); out.push({ kind: 'day', day }); } } if (k.none) out.push(NONE); break; }
    case 'price': for (const price of grid(k.lo, k.hi, Math.ceil(300 / step))) if (!k.until || k.until(price)) out.push({ kind: 'price', price }); break;
    case 'keys': for (const { key } of k.keys) out.push({ kind: 'key', key }); break;
    case 'draw': { const r = rng(k.from + c.tries); for (let i = 0; i < 40; i++) out.push(guess(k, r)); out.push(NONE); break; }
    case 'pick': if (k.many) for (const ids of subsets(k.of.map(p => p.id))) out.push({ kind: 'set', ids }); else for (const { id } of k.of) out.push({ kind: 'key', key: id }); break;
    case 'years': { if (k.choose) { for (const ids of subsets(k.years.map(String), k.choose)) out.push({ kind: 'set', ids }); break; } const y = k.years.map(String), add = (ids: string[]): void => { out.push({ kind: 'set', ids }); }; for (let i = 0; i < y.length; i++) for (let j = i; j < y.length; j++) { add(y.slice(i, j + 1)); if (j > i) add([y[i]!, y[j]!]); } for (const s of subsets(y.slice(9))) if (s.length) add(s); break; }
    case 'lamps': for (const key of k.ids) out.push({ kind: 'key', key }); break;
    case 'cards': for (const ids of subsets(k.cards.map(p => p.id), k.choose)) out.push({ kind: 'set', ids }); if (k.none) out.push(NONE); break;
    case 'edges': for (const lo of k.only === 'hi' ? [k.from] : grid(k.from, 0.99, 12)) for (const hi of k.only === 'lo' ? [k.to] : grid(1.01, k.to, 14)) out.push({ kind: 'edges', lo, hi }); break;
    // Every tenth pair across and up is enough to meet each kind of answer; whether one fits is worked out for all of them by the chapter itself.
    case 'pad': for (let a = k.a.min; a <= k.a.max; a += 5 * k.a.step) for (let b = k.b.min; b <= k.b.max; b += 4 * k.b.step) out.push({ kind: 'pair', a, b, looked: 1 + (a + b) % 60 }); break;
    case 'words': return [NONE];
  }
  return out;
}

/** One of those answers at random. */
export function guess(k: Control, r: () => number): Answer {
  const int = (a: number, b: number): number => a + Math.floor(r() * (b - a + 1)), of = <X,>(list: readonly X[]): X => list[int(0, list.length - 1)]!;
  const some = (list: readonly string[], n: number): string[] => { const l = [...list], out: string[] = []; while (out.length < n && l.length) out.push(...l.splice(int(0, l.length - 1), 1)); return out; };
  switch (k.do) {
    case 'coins': return { kind: 'count', n: int(k.locked?.tone === 'loss' ? k.locked.n : 0, k.most ?? 100 - (k.locked?.tone === 'profit' ? k.locked.n : 0)) };
    case 'bar': return { kind: 'count', n: int(k.min, k.max) };
    case 'day': { if (k.none && r() < 0.15) return NONE; const d = int(k.from, k.to); return { kind: 'day', day: k.snap ? k.snap(d) : d }; }
    case 'price': return { kind: 'price', price: k.lo * (k.hi / k.lo) ** (k.until ? 1 : r()) };
    case 'keys': return { kind: 'key', key: of(k.keys).key };
    case 'draw': { if (r() < 0.25) return NONE; const days = new Set<number>(); while (days.size < k.n) days.add(int(k.from, k.to)); return { kind: 'set', ids: [...days].sort((a, b) => a - b).map(String) }; }
    case 'pick': return k.many ? { kind: 'set', ids: some(k.of.map(q => q.id), int(0, k.of.length)) } : { kind: 'key', key: of(k.of).id };
    case 'years': return { kind: 'set', ids: some(k.years.map(String), k.choose ?? int(1, 6)) };
    case 'lamps': return { kind: 'key', key: of(k.ids) };
    case 'cards': return k.none && r() < 0.15 ? NONE : { kind: 'set', ids: some(k.cards.map(q => q.id), k.choose) };
    case 'edges': return { kind: 'edges', lo: k.only === 'hi' ? k.from : Number((k.from * (1 / k.from) ** (r() * 0.95)).toFixed(3)), hi: k.only === 'lo' ? k.to : Number((1.02 * (k.to / 1.02) ** r()).toFixed(3)) };
    case 'pad': return { kind: 'pair', a: k.a.min + k.a.step * int(0, (k.a.max - k.a.min) / k.a.step), b: k.b.min + k.b.step * int(0, (k.b.max - k.b.min) / k.b.step), looked: int(1, 80) };
    case 'words': return NONE;
  }
}

const RIGHT = /^(right|exact|close|about right|near|the same|fits|exactly|there.is.none|holds all)/;
/** Where people stand when they meet a question: what they have said so far, as a crowd of random ones comes to it. Every third enters at some later chapter, every fifth is good at it, and every sixth takes the last key there is, which is how somebody asks to see more. Where a question is off the usual way and nobody came to it, more of them take its chapter, for as long as somebody might. */
export function met(T: Truth, people: number, seed = 1): Map<string, Ctx[]> {
  const r = rng(seed), out = new Map<string, Ctx[]>(), seen = new Set<string>(), empty = (): ChapterId[] => CHAPTERS.filter(ch => Object.keys(ch.questions).some(id => !out.has(`${ch.id}.${id}`))).map(ch => ch.id);
  for (let p = 0; p < people || (p < 20 * people && empty().length > 0); p++) {
    const play = new Play(T, NEW), shy = r() < 0.25 ? 0.6 : 0.08, keen = p % 5 === 4, waits = p % 6 === 5;
    for (const id of p < people ? ORDER.slice(p % 3 === 2 ? Math.floor(r() * ORDER.length) : 0) : empty()) {
      play.begin(id); for (let guard = 0; play.question; guard++) {
        if (guard > 80) throw new Error(`chapter ${place(id)} does not end: ${play.id}`); const key = `${id}.${play.id}`, c = play.ctx, mark = `${key}|${c.tries}|${JSON.stringify(c.m)}`; if (!seen.has(mark)) { seen.add(mark); (out.get(key) ?? out.set(key, []).get(key)!).push(c); }
        const q = play.question, no = q.dk?.(c) !== '' && r() < shy && q.control(c).do !== 'words'; let a = no ? DK : guess(q.control(c), r); if (keen) for (let i = 0; i < 40; i++) { const b = guess(q.control(c), r); if (RIGHT.test(q.judge(b, c).tag)) { a = b; break; } } if (waits) { const k = q.control(c); if (k.do === 'keys') a = { kind: 'key', key: k.keys[k.keys.length - 1]!.key }; } play.answer(a); play.on();
      }
    }
  }
  return out;
}
/** What is remembered after an answer. */
export const after = (c: Ctx, keep: Partial<Memory> | undefined, again: boolean): Ctx => ({ T: c.T, m: { ...c.m, ...keep }, tries: again ? c.tries + 1 : 0 });
