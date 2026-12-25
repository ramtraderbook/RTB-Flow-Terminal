/**
 * What the $100 plan's files hold (feed.ts reads them), checked whole or not taken at all. How a map or a warning is worked out is the service's
 * business: the page knows only these forms. Pure, tests/inner-feed.test.mts.
 */
const obj = (raw: unknown): Record<string, unknown> | null => raw !== null && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, unknown> : null;
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const price = (v: unknown): v is number => num(v) && v > 0;
const DAY = 86_400_000, DAY_NAME = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Skiron's map for the hour from `t` on: where forced trades would land, if any came. `sell`: forced selling (longs closed by force), `buy`: forced
 * buying (shorts). Step k reaches from `first·e^(step·k)` to `first·e^(step·(k+1))`; `past`: what lies below and above the steps, selling first. Every
 * share together makes `unit`. It says nothing of whether any come, nor of how many.
 */
export interface SkironMap { readonly t: number; readonly mark: number; readonly first: number; readonly step: number; readonly sell: readonly number[]; readonly buy: readonly number[]; readonly past: readonly [number, number, number, number]; readonly unit: number }
/** The hourly maps of one UTC day, oldest first, each as it was written down when its hour began; `none`: the hours of that day without one. */
export interface SkironDay { readonly day: string; readonly maps: readonly SkironMap[]; readonly none: readonly number[] }
/** How long a map stands. */
export const SKIRON_HOLDS = 3_600_000;
/** No map can be asked for before this day. */
export const SKIRON_SINCE = '2026-10-31';

const STEPS_MOST = 800;
const shares = (v: unknown, n?: number): v is number[] => Array.isArray(v) && (n === undefined ? v.length > 0 && v.length <= STEPS_MOST : v.length === n) && v.every(x => num(x) && x >= 0);
/** One map, or null for anything that is not one. */
export function readSkiron(raw: unknown): SkironMap | null {
  const o = obj(raw); if (!o || (o.v !== undefined && o.v !== 1)) return null;
  const { t, mark, first, step, sell, buy, past, unit } = o;
  if (!num(t) || !price(mark) || !price(first) || !num(step) || step <= 0 || step > 0.1 || !shares(sell) || !shares(buy, sell.length) || !shares(past, 4) || !price(unit)) return null;
  // The shares are whole numbers: rounding may leave them a step each from their sum, not more.
  const all = [...sell, ...buy, ...past].reduce((a, b) => a + b, 0); if (Math.abs(all - unit) > 2 * sell.length + 4) return null;
  return { t, mark, first, step, sell, buy, past: past as unknown as [number, number, number, number], unit };
}
/** A day's maps; `day`: the day it was asked for. */
export function readSkironDay(raw: unknown, day: string): SkironDay | null {
  const o = obj(raw); if (!o || o.v !== 1 || o.day !== day || !DAY_NAME.test(day) || !Array.isArray(o.maps) || o.maps.length > 48) return null;
  const from = Date.parse(`${day}T00:00:00Z`), within = (t: number): boolean => t >= from && t < from + DAY, maps: SkironMap[] = [];
  for (const m of o.maps) { const map = readSkiron(m); if (!map || !within(map.t) || (maps.length && map.t <= maps[maps.length - 1]!.t)) return null; maps.push(map); }
  return { day, maps, none: Array.isArray(o.none) ? o.none.filter((t): t is number => num(t) && within(t)) : [] };
}
/** The lower edge of step `k` of a map (its upper edge: of `k + 1`), and the step a price lies in, or -1 where it lies past them. */
export const skironEdge = (m: SkironMap, k: number): number => m.first * Math.exp(m.step * k);
export function skironStep(m: SkironMap, at: number): number { const k = Math.floor(Math.log(at / m.first) / m.step + 1e-9); return k >= 0 && k < m.sell.length ? k : -1; }

/**
 * A warning of Argus: the hour after it is likely to move more than usual, one way or the other. `bigger`: more than the hour before; `wakes`: an unusually
 * big hour after a calm one; `storm`: one of the biggest hours there are. `before` and `after`: the size of the move in the hour before and in the
 * hour after (per cent), `after` null while it runs. `came`: whether the hour after was what this kind of warning says, null where that is not known.
 */
export type ArgusKind = 'bigger' | 'wakes' | 'storm';
export interface ArgusWarning { readonly t: number; readonly kind: ArgusKind; readonly before: number | null; readonly after: number | null; readonly open: number | null; readonly high: number | null; readonly low: number | null; readonly came: boolean | null }
/** `since`: the oldest moment the list goes back to; `checked`: when Argus last looked. */
export interface ArgusFile { readonly since: number; readonly checked: number; readonly warnings: readonly ArgusWarning[] }
/** How long a warning runs. */
export const ARGUS_HOLDS = 3_600_000;

const KINDS: readonly unknown[] = ['bigger', 'wakes', 'storm'];
const orNull = (v: unknown): number | null => num(v) ? v : null;
export function readArgus(raw: unknown): ArgusFile | null {
  const o = obj(raw); if (!o || o.v !== 1 || !num(o.since) || !num(o.checked) || !Array.isArray(o.warnings) || o.warnings.length > 5_000) return null;
  const warnings: ArgusWarning[] = [];
  for (const raw of o.warnings) {
    const w = obj(raw); if (!w || !num(w.t)) return null;
    // A kind this page does not know yet is left out, the others stand.
    if (KINDS.includes(w.kind)) warnings.push({ t: w.t, kind: w.kind as ArgusKind, before: orNull(w.before), after: orNull(w.after), open: orNull(w.open), high: orNull(w.high), low: orNull(w.low), came: typeof w.came === 'boolean' ? w.came : null });
  }
  return { since: o.since, checked: o.checked, warnings: warnings.sort((a, b) => a.t - b.t) };
}

/**
 * What else Argus has said lately, in short. `kind`: what it was about; `side`: which way, where that is plain, and else null; `coin`: whose, where it was about
 * one; `change`: how far the price went over the `span` minutes before it (a fraction), where that was said.
 */
export const NEWS_KINDS = ['flow-spot', 'flow-perp', 'liquidations', 'alts-volume', 'steady', 'book', 'holds', 'large', 'alts', 'leads', 'lags', 'interest', 'market', 'absorbed'] as const;
export type NewsKind = typeof NEWS_KINDS[number];
export interface ArgusNews { readonly t: number; readonly kind: NewsKind; readonly side: 'up' | 'down' | null; readonly coin: string | null; readonly change: number | null; readonly span: number | null }
/** `since` and `checked` as in the list of its warnings; `news`: the oldest first. */
export interface NewsFile { readonly since: number; readonly checked: number; readonly news: readonly ArgusNews[] }

/** The kinds that say something of one coin: without its name there is nothing to say. */
const OF_COIN: readonly NewsKind[] = ['holds', 'leads', 'lags'];
const COIN_NAME = /^[\p{L}\p{N}]{1,20}$/u;
export function readArgusNews(raw: unknown): NewsFile | null {
  const o = obj(raw); if (!o || o.v !== 1 || !num(o.since) || !num(o.checked) || !Array.isArray(o.news) || o.news.length > 5_000) return null;
  const news: ArgusNews[] = [];
  for (const raw of o.news) {
    const n = obj(raw); if (!n || !num(n.t)) return null;
    // As with the warnings: a kind this page does not know yet is left out. A change without its span says nothing.
    const kind = NEWS_KINDS.find(k => k === n.kind), coin = typeof n.coin === 'string' && COIN_NAME.test(n.coin) ? n.coin : null, said = num(n.change) && Math.abs(n.change) < 100 && num(n.span) && n.span >= 1;
    if (kind && (coin !== null || !OF_COIN.includes(kind))) news.push({ t: n.t, kind, side: n.side === 'up' || n.side === 'down' ? n.side : null, coin, change: said ? n.change as number : null, span: said ? n.span as number : null });
  }
  return { since: o.since, checked: o.checked, news: news.sort((a, b) => a.t - b.t) };
}
