import { price as fmtPrice } from './format.ts';
import { t } from './i18n.ts';
import { scaledUsd } from './coin.ts';
import { SIZE_MAX_USD } from './sizes.ts';
import { PRINTS_PER_ANSWER, type PrintsOnly } from '../shared/prints.ts';

/**
 * One large market order as the server sends it: [time ms, instrument id, side, price, USD notional], and for an order of several fills
 * also [..., lowest price, highest price, fills]. The price is the volume-weighted price of its fills.
 */
export type WirePrint = [number, string, 'buy' | 'sell', number, number] | [number, string, 'buy' | 'sell', number, number, number, number, number];
/** A large market order: `lo`, `hi` and `n` only for one of several fills (prints recorded before orders were rebuilt have none). */
export interface Print { t: number; id: string; side: 'buy' | 'sell'; price: number; usd: number; lo?: number; hi?: number; n?: number }

/**
 * Check one wire row: five fields of the right kinds, otherwise null (a malformed row is dropped, never drawn). The span and the fill count
 * are kept only when they are whole and hold the price; a row without them (or with broken ones) is a print of one fill.
 */
export function fromWire(row: unknown): Print | null {
  if (!Array.isArray(row) || row.length < 5) return null;
  const [t, id, side, price, usd, lo, hi, n] = row as unknown[];
  if (typeof t !== 'number' || !Number.isFinite(t) || typeof id !== 'string' || (side !== 'buy' && side !== 'sell')
    || typeof price !== 'number' || !(price > 0) || typeof usd !== 'number' || !(usd > 0)) return null;
  const spanned = typeof lo === 'number' && typeof hi === 'number' && typeof n === 'number' && Number.isInteger(n) && n >= 2 && lo > 0 && hi >= lo
    && price >= lo * (1 - 1e-9) && price <= hi * (1 + 1e-9);
  return spanned ? { t, id, side, price, usd, lo, hi, n } : { t, id, side, price, usd };
}

/** What one order is known by, in the page's book and in a reading of the recording alike. */
export const printKey = (p: Print): string => `${p.t}|${p.id}|${p.price}|${p.usd}`;

/** Answers whose length does not tell what they lack (`wholeOnlyFrom`). */
const holds = new WeakMap<readonly Print[], number>();
/** Says that an answer holds every order of its stretch from `usd` up alone: the older history's files hold the largest of each hour. */
export function wholeOnlyFrom(rows: Print[], usd: number): Print[] { holds.set(rows, usd); return rows; }
/** The size from which an answer to a question from `minUsd` holds every order of its stretch: one as long as an answer can be is its largest alone. */
export function wholeFrom(rows: readonly Print[], minUsd: number): number {
  let least = Infinity;
  if (rows.length < PRINTS_PER_ANSWER) least = minUsd; else for (const r of rows) if (r.usd < least) least = r.usd;
  return Math.max(least, holds.get(rows) ?? 0);
}

/**
 * Some of a stretch's orders, those of `PrintsOnly`: every one there is of them from `floor` dollars up and none smaller. `final`: asking for a
 * part of the stretch would bring no more of them, but for a shorter one where it is `wide`: some of it came from files that hold less of each
 * hour the longer the stretch is.
 */
export interface PrintsOf { prints: Print[]; floor: number; final: boolean; wide?: boolean;
  /** The answer it was picked out of, where that was everyone's orders: every one of the stretch from `floor` up, so what another row would get. */
  everyone?: readonly Print[] }
/** Every order of a short stretch from `floor` dollars up, which is the size asked from but where the recording holds less. */
export interface PrintSlice { prints: Print[]; floor: number }
/** The same from a source that was asked for those alone: one as long as an answer can be may lack others as large as its smallest. */
export function printsOfOnly(prints: Print[], minUsd: number): PrintsOf {
  const floor = wholeFrom(prints, minUsd);
  return { prints, floor: prints.length >= PRINTS_PER_ANSWER && floor === minUsd ? floor + 0.01 : floor, final: true };
}
/**
 * The same out of an answer about everyone's orders of every size: what a source from before `printsOf` gives. Cut at its largest, it holds all
 * of them from its smallest order up, which can be none: larger ones, or other markets', took the places.
 */
export function printsOfAll(rows: Print[], minUsd: number, only: PrintsOnly): PrintsOf {
  const floor = wholeFrom(rows, minUsd), ids = new Set(only.ids);
  return { prints: rows.filter(p => p.usd >= floor && p.usd < only.max && ids.has(p.id)), floor, final: rows.length < PRINTS_PER_ANSWER ? floor <= minUsd : floor < minUsd, everyone: rows }; // one cut may lack others as large as its smallest
}

/**
 * Marks held for drawing (large trades, liquidations), oldest first, without duplicates (a window fetched from history and the live stream overlap).
 * Bounded: past `max` the oldest are dropped, except those in the window of history that was last asked for (`keep`): it is what is being
 * looked at, and a window that was fetched only to be trimmed away at once would be marked as covered and never fetched again. When that
 * window alone holds more, its smallest go (the map draws the largest in view), those of the last minutes last (`NEWEST_MS`).
 */
/** What was read of a row of the flow column, or of a bar, goes on from the newest orders for a few minutes, whatever their size. */
const NEWEST_MS = 10 * 60_000;
export class TimeBook<T extends { t: number; usd: number }> {
  items: T[] = [];
  #keys = new Set<string>();
  #keep: { from: number; to: number } | null = null;
  /** Bumped whenever the contents change, so a painter can tell its cache is stale. */
  version = 0;
  /** The size from which the kept window still holds every one it was given: 0 until it had to let its smallest go. */
  whole = 0;
  /** The keys of those that are the second or a later one of their kind (`twins`). */
  #twins = new WeakMap<T, string>();
  /** `twins`: items alike in one batch are so many, not one sent so often (`PrintBook`). */
  constructor(private keyOf: (item: T) => string, private max = 20_000, private twins = false) {}

  /** Add items; returns the ones that were new. `keep` is the window of history these were fetched for. */
  add(items: Iterable<T>, keep?: { from: number; to: number }): T[] {
    if (keep) { this.#keep = keep; this.whole = 0; }
    const fresh: T[] = [], alike = this.twins ? new Map<string, number>() : null;
    for (const p of items) {
      let key = this.keyOf(p);
      if (alike) { const n = (alike.get(key) ?? 0) + 1; alike.set(key, n); if (n > 1) key = `${key}|${n}`; }
      if (this.#keys.has(key)) continue;
      this.#keys.add(key); fresh.push(p); if (alike && alike.get(this.keyOf(p))! > 1) this.#twins.set(p, key);
    }
    if (!fresh.length) return fresh;
    const last = this.items[this.items.length - 1];
    fresh.sort((a, b) => a.t - b.t);
    if (last && fresh[0]!.t < last.t) { this.items = [...this.items, ...fresh].sort((a, b) => a.t - b.t); } else this.items.push(...fresh);
    if (this.items.length > this.max) this.#trim();
    this.version++;
    return fresh;
  }

  /** Drop every held item (e.g. when a membership is revoked so archive-derived events do not linger). */
  clear(): void { if (!this.items.length && !this.#keys.size) return; this.items = []; this.#keys.clear(); this.#keep = null; this.whole = 0; this.version++; }

  /** Drop what is over `max`: the oldest outside the kept window first, then the smallest inside it (only when the window alone is more than the book holds). */
  #trim(): void {
    const over = this.items.length - this.max, keep = this.#keep, gone = new Set<T>();
    for (const p of this.items) { if (gone.size >= over) break; if (!keep || p.t < keep.from || p.t >= keep.to) gone.add(p); }
    const since = this.items[this.items.length - 1]!.t - NEWEST_MS, newest = (p: T): number => p.t >= since ? 1 : 0;
    if (gone.size < over) for (const p of [...this.items].filter(p => !gone.has(p)).sort((a, b) => newest(a) - newest(b) || a.usd - b.usd || a.t - b.t)) { if (gone.size >= over) break; gone.add(p); this.whole = Math.max(this.whole, p.usd + 0.01); }
    this.items = this.items.filter(p => !gone.has(p));
    for (const p of gone) this.#keys.delete(this.#twins.get(p) ?? this.keyOf(p));
  }
}

/**
 * Large trades held for drawing. Orders can be the same to the millisecond, the price and the cent: 1,594 of 661,535 in 60 hours of BTC, most of
 * them Hyperliquid's (2026-12-15). The recording counts each, so the book does; those alike come in one batch, an answer's or the stream's.
 */
export class PrintBook extends TimeBook<Print> { constructor(max = 20_000) { super(printKey, max, true); } }

/** How many questions one bar may ask for its orders (`readWhole`): a day of BTC is some twenty answers' worth, and only its largest are drawn. */
const WHOLE_ASKS = 12;
/**
 * Every order of [from, to) from `minUsd`. An answer holds the largest few thousand of its stretch, every exchange's together, and says from which
 * size it is complete (`floor`): one cut above `minUsd` is asked again in halves, the longest stretch first, `WHOLE_ASKS` questions at most.
 * `whole`: nothing was left out; else the largest of some stretch are all there is of it, and every one of them all is there from `floor` up alone.
 */
export async function readWhole(ask: (from: number, to: number) => Promise<{ prints: Print[]; floor: number }>, from: number, to: number, minUsd: number): Promise<{ prints: Print[]; whole: boolean; floor: number }> {
  const part = async (a: number, b: number): Promise<{ a: number; b: number; prints: Print[]; floor: number; cut: boolean }> => { const r = await ask(a, b); return { a, b, prints: r.prints, floor: r.floor, cut: r.floor > minUsd }; };
  const parts = [await part(from, to)];
  for (let asks = 1; asks + 2 <= WHOLE_ASKS; asks += 2) {
    const cut = parts.filter(p => p.cut && p.b - p.a >= 120_000).sort((p, q) => (q.b - q.a) - (p.b - p.a))[0];
    if (!cut) break;
    const mid = cut.a + Math.ceil((cut.b - cut.a) / 120_000) * 60_000;
    parts.splice(parts.indexOf(cut), 1, ...await Promise.all([part(cut.a, mid), part(mid, cut.b)]));
  }
  return { prints: parts.sort((p, q) => p.a - q.a).flatMap(p => p.prints), whole: parts.every(p => !p.cut), floor: Math.max(minUsd, ...parts.map(p => p.floor)) };
}

/** `items` with those of `more` they lack in [from, to), in time order: the orders of one stretch read again for its smaller ones. */
export function withMore(items: readonly Print[], more: readonly Print[], { from, to }: { from: number; to: number }): Print[] {
  const here = items.filter(p => p.t >= from && p.t < to), has = new Set(here.map(printKey));
  return [...here, ...more.filter(p => p.t >= from && p.t < to && !has.has(printKey(p)))].sort((a, b) => a.t - b.t);
}

/**
 * The prints worth drawing in a window (`items` in time order): inside it, not `hidden` (a venue switched off, under the smallest size, the
 * side not shown), and only the `limit` largest of those, returned oldest first. Zoomed far out there are far more prints than pixels;
 * keeping the biggest is what keeps the picture about size. The filter comes first, so the places go to prints that are drawn.
 */
export function topPrints<T extends { t: number; price: number; usd: number }>(items: readonly T[], t0: number, t1: number, p0: number, p1: number, limit: number, hidden: (p: T) => boolean = () => false): T[] {
  // `items` is in time order (PrintBook keeps it so): find the window by bisection instead of scanning every print each frame.
  let lo = 0, hi = items.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (items[mid]!.t < t0) lo = mid + 1; else hi = mid; }
  const inside: T[] = [];
  for (let i = lo; i < items.length; i++) {
    const p = items[i]!;
    if (p.t > t1) break;
    if (p.price >= p0 && p.price <= p1 && !hidden(p)) inside.push(p);
  }
  if (inside.length <= limit) return inside;
  // The size of the limit-th largest print, found with a native typed-array sort rather than a comparator sort of objects.
  const sizes = Float64Array.from(inside, p => p.usd).sort();
  const cut = sizes[sizes.length - limit]!;
  // Every print bigger than that size stays. The places left go to those exactly as big, the newest of them first: they tie for the last
  // places, and a bigger print must never lose its place to a tie because it is older.
  let room = limit; for (const p of inside) if (p.usd > cut) room--;
  const ties = new Set<T>();
  for (let i = inside.length - 1; i >= 0 && room > 0; i--) if (inside[i]!.usd === cut) { ties.add(inside[i]!); room--; }
  return inside.filter(p => p.usd > cut || ties.has(p));
}

/**
 * The price lines of a bubble's box: a print of one fill has its price; an order of several fills has the average price of its fills, how
 * many there were, and the prices it reached when they differ (an order that walked the book).
 */
export function printPriceLines(print: Print): { label: string; text: string }[] {
  if (print.n === undefined || print.lo === undefined || print.hi === undefined) return [{ label: t('Price'), text: fmtPrice(print.price) }];
  const lines = [{ label: t('Average price'), text: fmtPrice(print.price) }, { label: t('Fills'), text: String(print.n) }];
  if (fmtPrice(print.hi) !== fmtPrice(print.lo)) lines.push({ label: t('Prices reached'), text: `${fmtPrice(print.lo)} – ${fmtPrice(print.hi)}` });
  return lines;
}

/** The radius of the largest bubble in view, and of the smallest any bubble is drawn at (a dot), in px before the size setting. */
export const BUBBLE_MAX_R = 26, BUBBLE_MIN_R = 3;
/**
 * Bubble radius in px: its area in proportion to the order's size, the largest drawn (`largest`, USD) at BUBBLE_MAX_R, never smaller than a
 * dot. Sizes are compared with the bubbles in view, not with a fixed scale: zoomed out, the bubbles drawn are the largest of hours of
 * trading (millions each), and a fixed scale had capped them all at one size, so size said nothing.
 */
export function bubbleRadius(usd: number, largest: number): number {
  if (!(largest > 0) || !(usd > 0)) return BUBBLE_MIN_R;
  return Math.max(BUBBLE_MIN_R, BUBBLE_MAX_R * Math.sqrt(Math.min(1, usd / largest)));
}

/**
 * How the trade bubbles are drawn: the smallest order and the side shown, a size factor (every radius times it, so their proportions stay),
 * how solid they are, and whether bubbles big enough to hold it carry their size written in them. They change only the bubbles: sounds and
 * the flow column's dots keep their own sizes.
 */
/**
 * `marks`: the exchange's mark in each bubble large enough to hold it. `live`: every market order as it arrives, as dust under the bubbles,
 * with the chart market's price line through it (`tape/`; held in memory only); `liveOpacity` how strong the dust is; `venueLines` a faint
 * price line for every other market as well.
 */
export interface BubbleSettings { minUsd: number; side: 'both' | 'buy' | 'sell'; scale: number; opacity: number; labels: boolean; marks: boolean; live: boolean; liveOpacity: number; venueLines: boolean }
/** The smallest orders offered in the menu; any size from the first can be typed (the recording keeps every order from $25,000). */
export const BUBBLE_MINIMUMS: readonly number[] = [25_000, 50_000, 100_000, 250_000, 500_000, 1_000_000, 2_500_000];
export const BUBBLE_DEFAULTS: Readonly<BubbleSettings> = { minUsd: 25_000, side: 'both', scale: 1, opacity: 0.5, labels: false, marks: true, live: true, liveOpacity: 0.75, venueLines: false };
export const BUBBLE_LIMITS = { scale: { min: 0.5, max: 2, step: 0.1 }, opacity: { min: 0.1, max: 0.9, step: 0.05 }, liveOpacity: { min: 0.2, max: 1, step: 0.05 } } as const;

/** Saved settings, each field checked (anything else is the default; the smallest order is any size from the recording's floor). */
export function readBubbles(saved: unknown): BubbleSettings {
  const s = (saved ?? {}) as Partial<BubbleSettings>, d = BUBBLE_DEFAULTS, L = BUBBLE_LIMITS;
  const within = (v: unknown, lo: number, hi: number, step: number, fallback: number): number =>
    typeof v === 'number' && Number.isFinite(v) ? Math.round(Math.min(hi, Math.max(lo, v)) / step) * step : fallback;
  const min = typeof s.minUsd === 'number' && Number.isFinite(s.minUsd) && s.minUsd >= BUBBLE_MINIMUMS[0]! && s.minUsd <= SIZE_MAX_USD ? s.minUsd : d.minUsd;
  return {
    minUsd: min,
    side: s.side === 'buy' || s.side === 'sell' ? s.side : 'both',
    scale: Number(within(s.scale, L.scale.min, L.scale.max, L.scale.step, d.scale).toFixed(1)),
    opacity: Number(within(s.opacity, L.opacity.min, L.opacity.max, L.opacity.step, d.opacity).toFixed(2)),
    labels: typeof s.labels === 'boolean' ? s.labels : d.labels,
    marks: typeof s.marks === 'boolean' ? s.marks : d.marks,
    live: typeof s.live === 'boolean' ? s.live : d.live,
    liveOpacity: Number(within(s.liveOpacity, L.liveOpacity.min, L.liveOpacity.max, L.liveOpacity.step, d.liveOpacity).toFixed(2)),
    venueLines: typeof s.venueLines === 'boolean' ? s.venueLines : d.venueLines,
  };
}

/** Whether a print is left out by the settings: under the smallest order shown, or on the side that is not. */
export const bubbleHidden = (p: Print, s: BubbleSettings): boolean => p.usd < scaledUsd(s.minUsd) || (s.side !== 'both' && p.side !== s.side);
