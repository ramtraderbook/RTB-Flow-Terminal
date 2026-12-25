import { language, t, tn } from '../../i18n.ts';
import { dayWords } from '../dates.ts';
import type { Fall, FallId, Low, Truth } from './truth.ts';
import { LOWS } from './truth.ts';

/** How the course writes its numbers, days and lists. Pure. */
const formats = new Map<string, Intl.DateTimeFormat>();
function written(time: number, options: Intl.DateTimeFormatOptions): string {
  const key = `${language()}|${JSON.stringify(options)}`; let f = formats.get(key); if (!f) formats.set(key, f = new Intl.DateTimeFormat(language(), { ...options, timeZone: 'UTC' })); return f.format(time);
}
/** A day in a sentence: "March 14, 2024"; short, for the chart: "Mar 14, 2024"; and its month alone: "March 2024". */
export const day = (T: Truth, i: number): string => written(T.time(i), { year: 'numeric', month: 'long', day: 'numeric' });
export const short = (T: Truth, i: number): string => dayWords(T.time(i));
export const month = (T: Truth, i: number): string => written(T.time(i), { year: 'numeric', month: 'long' });
/** "Dec 2018", for the chart. */
export const brief = (T: Truth, i: number): string => written(T.time(i), { year: 'numeric', month: 'short' });
/** A day of the course's own year, without it: "December 17". */
export const near = (T: Truth, i: number): string => written(T.time(i), { month: 'long', day: 'numeric' });

const plain = (n: number, decimals = 0): string => n.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
/** No more figures behind the point than it takes: 35.2, 819, 1. */
const spare = (n: number, most: number): string => n.toLocaleString('en-US', { maximumFractionDigits: most });

/**
 * What is large is said with the word for its size, and only here: a sentence has one place for the whole of it and never a number with "million" typed
 * behind it. Most languages count in thousands of thousands, Chinese, Japanese and Korean in ten thousands: 3.6 million is 360万, $819 billion is $8,190億.
 */
const MYRIADS: Readonly<Record<string, readonly [ten4: string, ten8: string, ten12: string]>> = { zh: ['万', '亿', '万亿'], ja: ['万', '億', '兆'], ko: ['만', '억', '조'] };
const myriads = (v: number, [a, b, c]: readonly [string, string, string]): string => v >= 1e12 ? spare(v / 1e12, 2) + c : v >= 1e8 ? spare(v / 1e8, 2) + b : spare(v / 1e4, 0) + a;
type Unit = 1e6 | 1e9;
const unitOf = (v: number): Unit => v >= 1e9 ? 1e9 : 1e6;
/** So many units with one figure behind the point; from a hundred on without. */
const inUnits = (v: number, unit: Unit, most = 1): number => Number((v / unit).toFixed(v / unit < 100 ? most : 0));

/** Dollars as they are said: $43,079, $452, $5.13, $61.5 million, $819 billion. `unit`: what they are counted in where they stand beside other sums, $0.9 billion. */
export function usd(p: number, unit?: Unit): string {
  if (!p) return '$0'; if (p < 1e6 && !unit) return `$${plain(p, p >= 100 ? 0 : 2)}`; const u = unit ?? unitOf(p), n = inUnits(p, u), own = MYRIADS[language()];
  return own ? `$${myriads(n * u, own)}` : u === 1e9 ? tn(n, '${n} billion', '${n} billion', { n: spare(n, 1) }) : tn(n, '${n} million', '${n} million', { n: spare(n, 1) });
}
/** Coins as they are said: 12.2 million, 650,000 in round ten thousands, 1,200. `most`: how many figures behind the point. */
export function many(v: number, most = 1): string {
  const own = MYRIADS[language()]; if (v < 1e6) { const n = v < 1e4 ? Math.round(v) : Math.round(v / 1e4) * 1e4; return own && n >= 1e4 ? myriads(n, own) : plain(n); }
  const n = inUnits(v, 1e6, most); return own ? myriads(n * 1e6, own) : tn(n, '{n} million', '{n} million', { n: spare(n, 1) });
}
/** The same on the chart, where there is no room for words: 12.2M, and with a sign before it $35B. `unit`: as above, $0.9B. */
export function tight(v: number, sign = '', unit?: Unit): string {
  const own = MYRIADS[language()]; if (v < 1e6 && !unit) return sign + (own && v >= 1e4 ? myriads(v, own) : spare(v, v < 100 ? 2 : 0)); const u = unit ?? unitOf(v), n = inUnits(v, u);
  return sign + (own ? myriads(n * u, own) : `${spare(n, 1)}${u === 1e9 ? 'B' : 'M'}`);
}
/** A price rounded to so many figures: $51,900. */
export const about = (p: number, figures = 3): string => usd(Number(p.toPrecision(figures)));
/** A share in whole per cent, without its sign. */
export const pct = (share: number): string => String(Math.round(Math.abs(share) * 100));
/** A change with its sign: +2 %, −14 %, 0 %. */
export const change = (share: number): string => { const n = Math.round(share * 100); return n === 0 ? '0 %' : `${n > 0 ? '+' : '−'}${Math.abs(n)} %`; };
/** What is left of a hundred dollars, or what they have become. */
export const hundred = (from: number, to: number): string => { const v = 100 * to / from; return usd(v < 100 ? Math.min(99, Math.round(v)) : v >= 1e6 ? v : v >= 1e4 ? Number(v.toPrecision(2)) : Math.round(v)).replace(/\.00$/, ''); };
/** How many times: 25, 2.6, 1.3. */
export const times = (k: number): string => k >= 10 ? plain(k) : String(Number(k.toFixed(1)));
/** "2022 and 2023", as the language joins them. */
export const list = (items: readonly string[]): string => new Intl.ListFormat(language(), { type: 'conjunction' }).format(items);
/** A text that is put between quotation marks: those it has itself become single ones. */
const INNER: Readonly<Record<string, string>> = { '“': '‘', '”': '’', '„': '‚', '「': '『', '」': '』' };
export const inner = (s: string): string => s.replace(/[“”„「」]/g, q => INNER[q]!);
/** Whole sentences one after the other; the empty ones left out. */
export const join = (...sentences: readonly (string | false | undefined | null)[]): string => sentences.filter(Boolean).join(' ');

/** A great low by its month, and a fall by the name the course gives it. */
export const lowDay = (T: Truth, id: Low): number => T.at(LOWS[id]);
export const lowMonth = (T: Truth, id: Low): string => month(T, lowDay(T, id));
export function fallName(id: FallId): string {
  switch (id) { case 'spring2013': return t('spring 2013'); case 'spring2021': return t('spring 2021'); case '2014': return '2014'; default: return id; }
}
/** The fall a great low belongs to, and the falls that ended in one. */
export const FALL_OF: Readonly<Record<Low, FallId>> = { 2011: '2011', 2015: '2014', 2018: '2018', 2020: '2020', 2022: '2022', 2026: '2026' };
export const fallOf = (T: Truth, id: FallId): Fall => T.falls.find(f => f.id === id)!;
/** "119 days", "five months later" is never said: days are counted, as the chart counts them. */
export const daysWords = (n: number): string => tn(n, '{n} day', '{n} days');
