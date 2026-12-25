import { t } from '../i18n.ts';
import { rgb, type Palette } from '../theme.ts';
import type { Bounds } from '../view.ts';
import { SKIRON_HOLDS, SKIRON_SINCE, type SkironDay, type SkironMap } from './files.ts';
import type { FeedState } from './feed.ts';
import { skironBarAt, skironBars, skironJoin, skironTop, tintOf, type SkironBar } from './skiron-map.ts';

/**
 * The hourly maps of the past behind the candles (the Heatmap control's third choice): each hour a column of the map that was written down when it
 * began, tinted by share in the colour of the side that has more there, on one scale for the whole view. Nothing is averaged: where an hour is thinner
 * than 2 px the chart says so instead. A day's columns are kept as pictures of the prices they cover, so a pan moves pictures and works nothing out.
 */
const HOUR = SKIRON_HOLDS, DAY = 24 * HOUR;
export const SKIRON_FIRST = Date.parse(`${SKIRON_SINCE}T00:00:00Z`);
/** The narrowest hour that is drawn, px. */
export const HOUR_LEAST_PX = 2;
/** From this width on a gap parts one hour from the next; narrower, the gaps would be all one sees. */
const HOUR_PARTED_PX = 12;
/** A picture's rows, and the pictures kept beyond those in view. */
const ROWS = 512, SPARE = 120;
/** From one line of the hatch to the next, px. */
const HATCH_PX = 8;
/** What the days in view hold is asked again after this, ms, unless a day has come (`news`): every question reads the pass, and a pan of weeks would put fifty a frame. */
const HELD_MS = 1_000;
/** The price a picture's row holds: a power of two, at most a pixel's worth. */
export const rowPrice = (perPx: number): number => 2 ** Math.floor(Math.log2(perPx));

export interface PastDays { get(day: string): SkironDay | null; state(day: string): FeedState; want(days: readonly string[]): void }
export interface PastFrame {
  readonly view: Readonly<Bounds>; readonly pw: number; readonly ph: number; readonly dpr: number; readonly now: number; readonly palette: Palette;
  /** What is drawn across the map within `half` px of its middle, each from its top to its foot: words that stand there keep clear of it. */
  readonly across: (half: number) => readonly (readonly [number, number])[];
}
/** The height nearest a map's middle where words `tall` px high meet nothing of `taken`; the middle itself where there is none. */
export function freeHeight(ph: number, taken: readonly (readonly [number, number])[], tall = 20): number {
  for (let far = 0; far < ph * 0.4; far += 4) for (const y of [ph / 2 - far, ph / 2 + far]) if (taken.every(([top, foot]) => y + tall / 2 < top || y - tall / 2 > foot)) return y;
  return ph / 2;
}
/** The UTC days of [from, to) that can hold maps, oldest first. */
export function mapDays(from: number, to: number, now: number): string[] {
  const days: string[] = [];
  for (let d = Math.max(SKIRON_FIRST, Math.floor(from / DAY) * DAY); d < Math.min(to, now); d += DAY) days.push(new Date(d).toISOString().slice(0, 10));
  return days;
}
/** The stretches of a day read that have no map, as far as `now`. */
export function dayGaps(d: SkironDay, now: number): { from: number; to: number }[] {
  const start = Date.parse(`${d.day}T00:00:00Z`), held = new Set(d.maps.map(m => Math.floor(m.t / HOUR) * HOUR)), gaps: { from: number; to: number }[] = [];
  for (let h = start; h < start + DAY && h < now; h += HOUR) {
    // The hour under way gets its map in its first minutes: that is not a gap yet.
    if (held.has(h) || (h + HOUR > now && !d.none.includes(h))) continue;
    const last = gaps[gaps.length - 1], to = Math.min(h + HOUR, now);
    if (last && last.to === h) last.to = to; else gaps.push({ from: h, to });
  }
  return gaps;
}

/** The days in view as the feed answered for them at `at`. */
interface InView { readonly names: string; readonly at: number; readonly days: readonly (SkironDay | null)[]; readonly states: readonly FeedState[] }
interface Tile { canvas: HTMLCanvasElement; day: SkironDay; style: string }
/** What the last drawing says for the legend: the share of the full shade, or why nothing is tinted. */
export interface PastSaid { readonly top: number; readonly state: 'drawn' | 'narrow' | 'loading' | 'failed' | 'empty' }

export class SkironPast {
  readonly #tiles = new Map<string, Tile>(); #image: ImageData | null = null;
  readonly #bars = new WeakMap<SkironMap, { join: number; bars: SkironBar[] }>();
  #scale: { days: readonly (SkironDay | null)[]; join: number; top: number } | null = null; #join = 1; #said: PastSaid = { top: 0, state: 'empty' };
  #hatch: { style: string; pattern: CanvasPattern | null } | null = null;
  #held: InView | null = null;
  constructor(private readonly days: PastDays) {}
  get said(): PastSaid { return this.#said; }
  /** A day has come, or the pass has changed: the next drawing asks for them all again. */
  news(): void { this.#held = null; }
  #inView(names: readonly string[]): InView {
    const key = names.join(), at = performance.now(), was = this.#held; if (was && was.names === key && at - was.at < HELD_MS) return was;
    this.days.want(names);
    return this.#held = { names: key, at, days: names.map(day => this.days.get(day)), states: names.map(day => this.days.state(day)) };
  }

  bars(m: SkironMap, join: number): readonly SkironBar[] {
    let held = this.#bars.get(m); if (held?.join !== join) this.#bars.set(m, held = { join, bars: skironBars(m, join) });
    return held.bars;
  }

  paint(ctx: CanvasRenderingContext2D, f: PastFrame): void {
    const { view: v, pw, ph, now, palette: p } = f, hourPx = HOUR / (v.t1 - v.t0) * pw, x = (at: number): number => (at - v.t0) / (v.t1 - v.t0) * pw, y = (price: number): number => (1 - (price - v.p0) / (v.p1 - v.p0)) * ph;
    if (hourPx < HOUR_LEAST_PX) {
      this.#said = { top: 0, state: 'narrow' };
      const words = t('Zoom in to see the hourly maps');
      ctx.save(); ctx.fillStyle = p.muted; ctx.textAlign = 'center'; ctx.fillText(words, pw / 2, freeHeight(ph, f.across(ctx.measureText(words).width / 2 + 8))); ctx.restore();
      return;
    }
    const names = mapDays(v.t0, v.t1, now), { days: held, states } = this.#inView(names);
    this.#scaleTo(held, ph / (v.p1 - v.p0));
    const drawn = held.some(d => d?.maps.length), { top, join } = this.#scale!;
    this.#said = { top, state: drawn ? 'drawn' : states.includes('loading') ? 'loading' : states.includes('failed') ? 'failed' : 'empty' };
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, Math.max(0, Math.min(pw, x(now))), ph); ctx.clip();
    ctx.imageSmoothingEnabled = false;
    // Edges on whole device pixels: two pictures that meet at a fraction of one would show a seam.
    const snap = (at: number): number => Math.round(at * f.dpr) / f.dpr, row = rowPrice((v.p1 - v.p0) / ph / f.dpr), tall = row * ROWS, style = `${p.bid}|${p.ask}|${join}|${top}`, used = new Set<string>();
    held.forEach((d, i) => {
      if (!d?.maps.length) return;
      const start = Date.parse(`${names[i]!}T00:00:00Z`), x0 = snap(x(start)), x1 = snap(x(start + DAY));
      for (let j = Math.floor(v.p0 / tall); j * tall < v.p1; j++) {
        const key = `${names[i]!}|${row}|${j}`; used.add(key);
        ctx.drawImage(this.#tile(key, d, style, start, j * tall, row, p), x0, snap(y((j + 1) * tall)), x1 - x0, snap(y(j * tall)) - snap(y((j + 1) * tall)));
      }
    });
    if (this.#tiles.size > used.size + SPARE) for (const key of [...this.#tiles.keys()]) { if (this.#tiles.size <= used.size + SPARE) break; if (!used.has(key)) this.#tiles.delete(key); }
    if (hourPx >= HOUR_PARTED_PX) { ctx.fillStyle = p.bg; for (let h = Math.ceil(v.t0 / HOUR) * HOUR; h < Math.min(v.t1, now); h += HOUR) ctx.fillRect(snap(x(h)), 0, 1, ph); }
    // Hours without a map: hatched, as the page marks a stretch it knows nothing of; the hatch keeps its place on the chart while the view moves.
    const gaps: { from: number; to: number }[] = [];
    names.forEach((day, i) => {
      const d = held[i], start = Date.parse(`${day}T00:00:00Z`);
      for (const gap of d ? dayGaps(d, now) : states[i] === 'absent' ? [{ from: start, to: Math.min(start + DAY, now) }] : []) { const last = gaps[gaps.length - 1]; if (last && last.to === gap.from) last.to = gap.to; else gaps.push({ ...gap }); }
    });
    const hatch = gaps.length ? this.#lines(ctx, p.muted, f.dpr, snap(x(SKIRON_FIRST) % HATCH_PX)) : null;
    if (hatch) { ctx.globalAlpha = 0.22; ctx.fillStyle = hatch; for (const gap of gaps) { const a = snap(Math.max(0, x(gap.from))), b = snap(Math.min(pw, x(gap.to))); if (b > a) ctx.fillRect(a, 0, b - a, ph); } }
    ctx.restore();
  }
  /** The hatch's lines as a pattern that starts at `from`: a view of weeks can hold many such hours, a few px each, and line by line they would cost more than the maps. */
  #lines(ctx: CanvasRenderingContext2D, colour: string, dpr: number, from: number): CanvasPattern | null {
    const size = Math.max(4, Math.round(HATCH_PX * dpr)), style = `${colour}|${dpr}`;
    if (this.#hatch?.style !== style) {
      const tile = document.createElement('canvas'), g = tile.getContext('2d')!; tile.width = tile.height = size;
      g.strokeStyle = colour; g.lineWidth = dpr; g.beginPath(); for (const at of [-size, 0, size]) { g.moveTo(at - 2, size + 2); g.lineTo(at + size + 2, -2); } g.stroke();
      this.#hatch = { style, pattern: ctx.createPattern(tile, 'repeat') };
    }
    const { pattern } = this.#hatch!; pattern?.setTransform({ a: HATCH_PX / size, d: HATCH_PX / size, e: from });
    return pattern;
  }

  /** The one scale of the view and how many steps make a bar in it, worked out again when a day comes or goes or the zoom joins them otherwise. */
  #scaleTo(held: readonly (SkironDay | null)[], pxPerPrice: number): void {
    let join = 1; for (const d of held) for (const m of d?.maps ?? []) { join = Math.max(join, skironJoin(m, pxPerPrice)); break; }
    const was = this.#scale; this.#join = join;
    if (was && was.join === join && was.days.length === held.length && was.days.every((d, i) => d === held[i])) return;
    const bars = this.bars.bind(this);
    this.#scale = { days: held, join, top: skironTop(function* () { for (const d of held) for (const m of d?.maps ?? []) yield bars(m, join); }()) };
  }

  /** A day's columns over `ROWS` rows of prices from `low` up, one pixel an hour. */
  #tile(key: string, day: SkironDay, style: string, start: number, low: number, row: number, p: Palette): HTMLCanvasElement {
    const kept = this.#tiles.get(key);
    if (kept && kept.day === day && kept.style === style) { this.#tiles.delete(key); this.#tiles.set(key, kept); return kept.canvas; }
    const canvas = kept?.canvas ?? document.createElement('canvas'); if (!kept) { canvas.width = 24; canvas.height = ROWS; }
    const ctx = canvas.getContext('2d')!, image = this.#image ??= ctx.createImageData(24, ROWS), data = image.data, high = low + row * ROWS, ink255 = (css: string): number[] => rgb(css).map(c => Math.round(c * 255)), inks = { buy: ink255(p.bid), sell: ink255(p.ask) }, { join, top } = this.#scale!;
    data.fill(0);
    for (const m of day.maps) {
      const col = Math.floor((m.t - start) / HOUR);
      for (const b of this.bars(m, join)) {
        if (b.p1 <= low || b.p0 >= high) continue;
        const side = b.buy >= b.sell ? 'buy' : 'sell', alpha = Math.round(tintOf(b[side], top) * 255), ink = inks[side]; if (!alpha) continue;
        // The rows whose middle lies in the bar, so two bars that meet share none.
        for (let r = Math.max(0, Math.ceil((high - b.p1) / row - 0.5)), end = Math.min(ROWS, Math.ceil((high - b.p0) / row - 0.5)); r < end; r++) { const at = (r * 24 + col) * 4; data[at] = ink[0]!; data[at + 1] = ink[1]!; data[at + 2] = ink[2]!; data[at + 3] = alpha; }
      }
    }
    ctx.putImageData(image, 0, 0); this.#tiles.delete(key); this.#tiles.set(key, { canvas, day, style });
    return canvas;
  }

  /** The map of the hour a moment lies in, as far as it is read: null where that day is not here (yet), 'gap' where it has none. */
  mapAt(at: number, now: number): SkironMap | 'gap' | null {
    if (at < SKIRON_FIRST || at >= now) return null;
    const hour = Math.floor(at / HOUR) * HOUR, day = this.days.get(new Date(hour).toISOString().slice(0, 10));
    if (!day) return null;
    return day.maps.find(m => Math.floor(m.t / HOUR) * HOUR === hour) ?? (hour + HOUR > now && !day.none.includes(hour) ? null : 'gap');
  }
  /** The step drawn at a price of that map: joined as they are in view; null past its ends. */
  stepAt(m: SkironMap, price: number): SkironBar | null { return skironBarAt(this.bars(m, this.#join), price); }
}
