import { language, tn } from '../i18n.ts';
import { DAY, type Grain } from './candles.ts';

/**
 * Dates as the Macro view writes them. Its candles are whole days, weeks and months in UTC, as the exchanges count them, so its axis is too,
 * whatever clock the page is on: a tick stands exactly at a candle's edge. Pure; tests/macro-dates.test.mts.
 */
export interface DateTick { readonly t: number; readonly text: string; /** The start of a year among months, of a month among days: written stronger. */ readonly strong: boolean }

const formats = new Map<string, Intl.DateTimeFormat>();
function written(t: number, options: Intl.DateTimeFormatOptions): string {
  const key = `${language()}|${JSON.stringify(options)}`; let f = formats.get(key);
  if (!f) formats.set(key, f = new Intl.DateTimeFormat(language(), { ...options, timeZone: 'UTC' }));
  return f.format(t);
}
const month = (t: number): string => written(t, { month: 'short' });

/** The axis' dates between two moments, at least `minPx` apart on a plot `width` px wide. */
export function dateTicks(t0: number, t1: number, width: number, minPx = 74): DateTick[] {
  if (!(t1 > t0) || !(width > 0)) return [];
  const need = (t1 - t0) * minPx / width, out: DateTick[] = [];
  const dayStep = [1, 2, 7, 14].find(n => n * DAY >= need);
  if (dayStep) {
    // Within a month: each step counted from the first, so the month's own start is always one; none closer than half a step to the next month.
    const d = new Date(t0); let start = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
    while (start <= t1) {
      const at = new Date(start), next = Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + 1, 1);
      for (let t = start; t < next; t += dayStep * DAY) if (t >= t0 && t <= t1 && next - t > dayStep * DAY * 0.6) out.push({ t, text: t === start ? (at.getUTCMonth() === 0 ? String(at.getUTCFullYear()) : month(t)) : String(new Date(t).getUTCDate()), strong: t === start });
      start = next;
    }
    return out;
  }
  const months = [1, 2, 3, 6].find(n => n * 28 * DAY >= need), first = new Date(t0).getUTCFullYear();
  if (months) {
    for (let k = first * 12 + new Date(t0).getUTCMonth(); ; k++) {
      const t = Date.UTC(Math.floor(k / 12), k % 12, 1); if (t > t1) return out;
      if (k % 12 % months === 0 && t >= t0) out.push({ t, text: k % 12 === 0 ? String(k / 12) : month(t), strong: k % 12 === 0 });
    }
  }
  // A year's four figures need less room than a month's name beside a day.
  const years = [1, 2, 4, 10, 20].find(n => n * 365 * DAY >= need * Math.min(1, 50 / minPx)) ?? 50;
  for (let y = Math.ceil(first / years) * years; ; y += years) { const t = Date.UTC(y, 0, 1); if (t > t1) return out; if (t >= t0) out.push({ t, text: String(y), strong: true }); }
}

/** A day in words: "Nov 10, 2021", as the language writes it. */
export const dayWords = (t: number): string => written(t, { year: 'numeric', month: 'short', day: 'numeric' });
/** A day short, as seen from `from`: "Nov 20" within eleven months of it, "Mar 2021" further away. */
export const nearDay = (t: number, from: number): string => written(t, Math.abs(from - t) < 335 * DAY ? { month: 'short', day: 'numeric' } : { year: 'numeric', month: 'short' });
/** The candle that starts at `t` in words: its day, the week from its Monday, or its month. */
export function barWords(t: number, grain: Grain): string {
  if (grain === 'month') return written(t, { year: 'numeric', month: 'long' });
  return grain === 'day' ? written(t, { weekday: 'short', year: 'numeric', month: 'short', day: 'numeric' }) : dayWords(t);
}
/** A day as the files and addresses write it: 2021-11-10. */
export const isoDay = (t: number): string => new Date(t).toISOString().slice(0, 10);

/** A length of time in the largest unit that says it well: days under two months, months under three years, then years. */
export function lengthOf(days: number): { n: number; unit: 'day' | 'month' | 'year' } {
  const d = Math.abs(days);
  if (d < 60) return { n: Math.round(d), unit: 'day' };
  if (d < 1096) return { n: Math.round(d / 30.4375), unit: 'month' };
  return { n: Math.round(d / 36.525) / 10, unit: 'year' };
}

/** A length of time in words: "5 months". */
export function lengthWords(days: number): string {
  const { n, unit } = lengthOf(days); return unit === 'day' ? tn(n, '{n} day', '{n} days') : unit === 'month' ? tn(n, '{n} month', '{n} months') : tn(n, '{n} year', '{n} years');
}

/** A price written as short as it reads well over sixteen years: $0.07, $294, $3,122, $68,789. */
export function macroPrice(p: number): string {
  if (!Number.isFinite(p) || !(p > 0)) return '–';
  const decimals = p >= 1000 ? 0 : p >= 100 ? 1 : p >= 1 ? 2 : Math.min(10, Math.ceil(-Math.log10(p)) + 2);
  return `$${numbers(decimals).format(p)}`;
}
const fixed: Intl.NumberFormat[] = [];
const numbers = (decimals: number): Intl.NumberFormat => fixed[decimals] ??= new Intl.NumberFormat('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
/** An axis price: no more decimals than the step between its lines needs; `slim`: for a phone's narrow axis, in thousands from the first on, to three figures. */
export function axisPrice(p: number, slim = false): string {
  if (p >= 1e6) return `${Number((p / 1e6).toPrecision(3))}M`;
  if (slim && p >= 1000) return `${Number((p / 1e3).toPrecision(3))}K`;
  if (p >= 10_000) return `${Number((p / 1e3).toPrecision(4))}K`;
  if (p >= 1) return numbers(Number.isInteger(Number(p.toFixed(6))) ? 0 : p < 10 ? 2 : p < 100 ? 1 : 0).format(p);
  return String(Number(p.toPrecision(3)));
}
/** A multiple: ×0.82, ×4, ×23.4, ×180. */
export const multipleText = (k: number): string => !Number.isFinite(k) ? '–' : `×${k >= 100 ? numbers(0).format(k) : String(Number(k.toPrecision(3)))}`;
/** A share as a signed percentage without needless digits: +1,240 %, −77 %, +3.4 %. */
export function changeText(share: number): string {
  if (!Number.isFinite(share)) return '–';
  if (Math.abs(share) < 0.0005) return '0\u00a0%';
  // A fall never reads as the whole of it: down 99.93 % is not down 100 %.
  const a = share < 0 && share > -1 && share < -0.995 ? 100 - Math.max(0.05, (1 + share) * 100) : Math.abs(share) * 100; if (a >= 99.5 && a < 100) return `−${numbers(1).format(Math.min(99.9, a))}\u00a0%`; return `${share >= 0 ? '+' : '−'}${numbers(a >= 100 ? 0 : a >= 10 ? 0 : 1).format(a)}\u00a0%`;
}
/** A share in per cent, with one decimal where it is `fine`. */
export const shareAs = (share: number, fine: boolean): string => !Number.isFinite(share) ? '–' : `${numbers(fine ? 1 : 0).format(share * 100)}\u00a0%`;
export const shareText = (share: number): string => shareAs(share, share * 100 < 10 && share !== 0);
/** An amount of coins: 0.4, 812, 34.9K, 1.52M. */
export function coinsText(n: number): string {
  if (!Number.isFinite(n)) return '–';
  const a = Math.abs(n);
  return a >= 1e6 ? `${Number((n / 1e6).toPrecision(a >= 1e7 ? 4 : 3))}M` : a >= 1e3 ? `${Number((n / 1e3).toPrecision(3))}K` : String(Number(n.toPrecision(3)));
}
