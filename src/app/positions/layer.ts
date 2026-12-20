/**
 * The PnL positions on the map: a dot per position, at its opening time and the entry price it was first seen at (one whose life is not on record, at
 * its average entry, and only while open at its day's end: lives.ts), those closed since fainter and behind the rest, its size by its value on one fixed scale (`dotRadius`, the approved mock's: a radius of 3.3 px for $2K, 6.4 for $200K,
 * 10.6 for $1M, 20 from $5M), longs in the buy colour and shorts in the sell colour (new longs buy, new shorts sell), drawn first on the map's
 * overlay so the candles and everything else stay crisp in front.
 *
 * The look is the mock's: each dot a translucent disc with a slightly brighter rim, the small ones soft, the larger ones with a firmer rim so
 * their size reads; where they overlap they build up into a cloud round the candles. A week holds some 13,000 +PnL dots (40,000 for
 * everyone), and the map is drawn several times a second, following the market every frame while live. So:
 * - the dots are culled to the view (`placeDots`) and drawn into a picture by the graphics card (`GlDots`: each dot laid over the last, the
 *   largest first, as the mock's canvas does), or in script where it cannot (`Splat`: close, but there the two sides' colours mix where
 *   they overlap, and past `MERGE_ABOVE` dots in view those that coincide are merged);
 * - the picture holds the plot with a margin round it and is placed again, moved, while the scales stay the same and the view has not moved
 *   past half its margin: following the market costs one image a frame, a zoom draws it again;
 * - the positions read from the trades themselves, which change every few seconds, are a small picture of their own over it (`fresh`), so a label that
 *   comes in draws a few hundred dots again and not every one in view (a hitch of 100 to 150 ms with 40 days of Everyone's, measured 2026-12-13).
 *
 * A block chosen in the pane (hovered or pinned) lights its own dots over the rest, dimmed, with its time faintly across the plot; a row of the
 * pane's table under the pointer lights that side's, and a lane of Market orders its group's (`LitSpan`). The lit dots are a picture of their own, drawn once per block, side and picture.
 * One bar of a lane lights its dots on the pointer's layer (`light`), over the group's dimmed (`quiet`): stepping a clicked bar draws neither the map nor the picture again.
 */
import type { Bounds } from '../view.ts';
import type { Palette } from '../theme.ts';
import { blockUsd, countedUsd, type PositionsDots } from './format.ts';
import { MERGE_ABOVE, placeDots, placePicked, type Placed, type LitGroup, type PlotMap, type PositionsGroup } from './model.ts';
import { Splat, depthOf, type DotLook, type Rect, type Rgb } from './splat.ts';
import { GlDots } from './gl-dots.ts';

/** The margin round the plot that the picture holds, in CSS px: the view may move half this far before it is drawn again. */
const MARGIN = 96;
/**
 * The most device pixels a picture holds (the splat keeps 8 bytes a pixel besides its 4): a larger map (a 5K screen's) is drawn at a lower
 * ratio and scaled up, a little soft. A laptop's at a ratio of 2 stays sharp.
 */
const PICTURE_CAP = 6_000_000;
/** The share of their strength the other dots keep while a block is lit. */
const DIMMED = 0.2;
/** While the Range panel lights some dots: how much of everything else the page's ground covers, outside the selection and inside it. */
const SPOT_OUTSIDE = 0.8;
const SPOT_INSIDE = 0.62;
/**
 * A veil of the page's ground over the heatmap while the dots are drawn: the approved look (the 7-day images, the mock) is the dots on a plain
 * ground, and over the heatmap's colours translucent dots of the buy and sell colours do not read. Chosen by comparing the map with the mock at
 * its scale, heatmap on (2026-12-02): on a dark page the dots were lost in the yellow bands at 0.45 and the bands went brown at 0.75, so 0.7;
 * on a light one (paler bands) the dots read from 0.6, and at 0.84 the bands were nearly gone. The candles and everything else are drawn over
 * both; the trades' dust is under the veil (it is a canvas of its own under the overlay).
 */
const VEIL = { dark: 0.7, light: 0.6 } as const;
/** The mock's size classes: a small dot (a soft disc, a faint rim) under 4.2 px, a large one (the faintest fill, a firm rim) from 9. */
const SMALL_BELOW = 4.2;
const LARGE_FROM = 9;
/** A dot's place in a side's looks: its size class, the closed ones' after the open ones'. */
const classOf = (r: number, gone = 0): number => (r < SMALL_BELOW ? 0 : r >= LARGE_FROM ? 2 : 1) + (gone ? 3 : 0);
/**
 * How much of an open one's look a position closed since keeps, at rest and lit (Karl, 2026-12-13: "fade out" once closed). Most positions older than a
 * few days have closed, so theirs is the ground the open ones stand on: there to be pointed at and followed, never in their way.
 */
export const CLOSED_KEEPS = { rest: 0.3, lit: 0.34 } as const;

/**
 * What the pane lights on the map: the dots opened within [from, to) (a block; from -Infinity to Infinity for every one), of one side where `side` says which.
 * `lo`/`hi`: the values (USD) of the dots lit, [lo, hi): a row of the pane's Sizes view lights its size. `group`: a lane of Market orders lights that
 * group's dots whichever the map draws at rest, whose own go meanwhile: dimmed under another group's they would read as part of it. `over`: that
 * group is one of the eight (by all-time profit or by account size), and the picture's dots, those of the traders it is part of, stay dimmed under it. `live`: the span of the positions read
 * from the trades themselves, whose times are their own and not a check's (a bar's).
 */
export interface LitSpan { from: number; to: number; side?: 1 | -1; lo?: number; hi?: number; group?: LitGroup; over?: true; live?: { from: number; to: number } }
/**
 * What the Range panel lights on the map (range-card.ts): the dots of `items`, the largest first, or else those `only` names (of every group: the panel compares them all), over a veil that
 * quiets all else the map draws (`spot`). `key` names the set (the lit picture is drawn once for each), `back` how far the light has gone back
 * to rest (0: full, 1: the map as it is without). `one`: the only one, ringed, or pointed to from the plot's edge where its price is out of view. `veil`: how
 * heavy the veil is inside the selection and outside it (an area's lines, traces-paint.ts, keep the candles under a lighter one).
 */
export interface LitPick { key: string; only?: (dots: PositionsDots, i: number) => boolean; items?: readonly { dots: PositionsDots; i: number }[]; span: { t0: number; t1: number; p0: number | null; p1: number | null }; back: number; one?: { t: number; price: number; r: number; side: 1 | -1 }; veil?: readonly [number, number] }

interface Picture {
  canvas: HTMLCanvasElement; key: string; serial: number;
  /** The plot it was drawn for (its own (0, 0) is `MARGIN` CSS px in from the picture's), and its size in device px. */
  plot: PlotMap; w: number; h: number;
  /** Its device pixels per CSS px: the screen's, unless the cap lowered it. */
  ratio: number;
  t0: number; p1: number; msPerPx: number; pricePerPx: number;
  /** Drawn by the card, or in script; `early`: in script only because the card's program was still being built (drawn again by the card once built). */
  path: 'gl' | 'script';
  early: boolean;
  /** How many dots it holds. */
  n: number;
  /** The part of it its canvas holds, in device px: all of it, or for the positions the trades told the part they cover (null: none is near the plot). */
  at: Rect | null;
}
/** The dots of some sets: their picture, and what of them is lit. `version` names what they are. */
interface Plate { picture: Picture | null; lit: Lit | null; readonly whole: boolean }
export interface Sets { sets: readonly PositionsDots[]; version: string | number }
/** A lit block's dots: a canvas of the part of the picture they cover, `at` device px into the picture. */
interface Lit { canvas: HTMLCanvasElement; key: string; at: Rect | null; placed: Placed }

/** Whether a dot of `d` reaches into the plot (`pw` by `ph`) once the picture it is placed in has moved by `dx`, `dy`: one in the picture's margin alone is not seen. */
export function anySeen(d: Placed, dx: number, dy: number, pw: number, ph: number): boolean {
  for (let k = 0; k < d.n; k++) { const x = d.x[k]! + dx, y = d.y[k]! + dy, r = d.r[k]!; if (x + r > 0 && x - r < pw && y + r > 0 && y - r < ph) return true; }
  return false;
}

const rgbOf = (hex: string): Rgb => {
  const h = hex.replace('#', ''), full = h.length === 3 ? [...h].map(c => c + c).join('') : h.slice(0, 6), n = parseInt(full, 16);
  return Number.isFinite(n) ? [(n >> 16) & 255, (n >> 8) & 255, n & 255] : [128, 128, 128];
};

/**
 * The looks of a palette, by side (buy, sell) and size class (small, middle, large, then the same of the positions closed since: `classOf`), at rest or lit: the mock's own strengths. On a dark page
 * the sell colour a little stronger (the buy colours of the dark themes are far lighter), on a light one likewise (the orange is the lighter
 * there). Lit: strong, with a halo round the larger ones.
 */
const looks = new Map<string, DotLook[][]>();
function looksOf(p: Palette, lit: boolean): DotLook[][] {
  // Kept, one set a shade (dark or light) and state: the splat keeps each look's depths per stamp while the look lives.
  const key = `${p.dark}|${lit}`, known = looks.get(key);
  if (known) return known;
  const made = [true, false].map(long => [0, 1, 2, 3, 4, 5].map(place => {
    const gone = place > 2, size = place % 3, small = size === 0, large = size === 2, keeps = gone ? CLOSED_KEEPS.lit : 1;
    if (lit) return { fill: depthOf((small ? 0.62 : large ? 0.2 : 0.34) * keeps), rim: depthOf((small ? 0.9 : 1) * keeps), halo: small || gone ? 0 : depthOf(0.3) };
    const k = (long ? 1 : p.dark ? 1.3 : 1.2) * (gone ? CLOSED_KEEPS.rest : 1);
    if (p.dark) return { fill: depthOf((small ? 0.17 : large ? 0.055 : 0.1) * k), rim: depthOf(Math.min(1, (small ? 0.1 : large ? 0.42 : 0.38) * k)), halo: 0 };
    return { fill: depthOf((small ? 0.24 : large ? 0.07 : 0.13) * k), rim: depthOf(Math.min(1, (small ? 0.2 : 0.55) * k)), halo: 0 };
  }));
  looks.set(key, made);
  return made;
}

const now = (): number => typeof performance === 'undefined' ? Date.now() : performance.now();

/** The device-px rectangle of a picture of `w` by `h` that dots `d` cover (with their rims and halos), or null for none. */
function extentOf(d: Placed, ratio: number, origin: number, w: number, h: number): Rect | null {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let k = 0; k < d.n; k++) {
    const reach = (d.r[k]! + 4) * ratio + 2, x = (d.x[k]! + origin) * ratio, y = (d.y[k]! + origin) * ratio;
    if (x - reach < x0) x0 = x - reach;
    if (x + reach > x1) x1 = x + reach;
    if (y - reach < y0) y0 = y - reach;
    if (y + reach > y1) y1 = y + reach;
  }
  const left = Math.max(0, Math.floor(x0)), top = Math.max(0, Math.floor(y0)), right = Math.min(w, Math.ceil(x1)), bottom = Math.min(h, Math.ceil(y1));
  return right > left && bottom > top ? { x: left, y: top, w: right - left, h: bottom - top } : null;
}

export class PositionsLayer {
  readonly #days: Plate = { picture: null, lit: null, whole: true };
  readonly #fresh: Plate = { picture: null, lit: null, whole: false };
  /** The Range panel's lit dots. */
  #pick: Lit | null = null;
  /** Whether the last drawing lit any dot: what stands over them steps back only then (HeatPane `circlesLit`). */
  lit = false;
  #splat = new Splat();
  #gl: GlDots | null = null;
  /** Where the last picture was drawn (a probe), and a switch to draw in script alone (for a probe of the fallback). */
  lastPath: 'gl' | 'script' = 'script';
  scriptOnly = false;
  /** A probe of the card's cost: wait for it to have drawn each picture, so the times above count its drawing too (never on for the page). */
  finishProbe = false;
  /** The veil's strength by shade (a probe can try others: the strength was chosen by comparing pictures). */
  veil: { dark: number; light: number } = { ...VEIL };
  #image: ImageData | null = null;
  #serial = 0;
  #dotsMs = 0;
  /** How long the last drawing of the picture took (ms), and of a lit block's, for a probe of the cost. */
  lastDrawMs = 0;
  lastLitMs = 0;
  /** The last picture's time by step (ms): placing the dots, drawing them, and the rest (the script's pixels handed to the canvas); for a probe. */
  lastSteps = { place: 0, dots: 0, finish: 0 };
  /** How many dots the last picture drew, and how many positions they stood for (more only where merged), for a probe. */
  lastDrawn = 0;
  lastPositions = 0;
  /** How many times the picture was drawn anew (a probe: following the market should place it again, not draw it), and a lit block's. */
  renders = 0;
  litRenders = 0;
  /** How many times the positions the trades told were (with a label that came in, or with the picture under them). */
  freshRenders = 0;

  /** Forget the picture (a theme, a pixel ratio or the data changed: the next frame draws it again). */
  clear(): void { for (const plate of [this.#days, this.#fresh]) { plate.picture = null; plate.lit = null; } this.#pick = null; }

  /** The plates drawn, the days' under those the trades told. */
  #plates(days: Sets, fresh: Sets | null | undefined): { plate: Plate; of: Sets }[] {
    if (!fresh?.sets.length) { this.#fresh.picture = null; this.#fresh.lit = null; return [{ plate: this.#days, of: days }]; }
    return [{ plate: this.#days, of: days }, { plate: this.#fresh, of: fresh }];
  }

  /**
   * Draw the dots of `sets` (`group`'s) on the map's overlay `ctx`, whose transform puts the plot's (0, 0) at its origin at `dpr`: a veil over the
   * heatmap, the picture placed again where the scales are unchanged (else drawn anew), then, for a lit block (`active`: its time span), its dots
   * over the rest, dimmed. `quiet`: all of them dimmed, for a bar's over them (`light`). `fresh`: the positions read from the trades, over them.
   */
  paint(ctx: CanvasRenderingContext2D, o: { view: Bounds; pw: number; ph: number; palette: Palette; dpr: number; sets: readonly PositionsDots[]; group: PositionsGroup; version: string | number; fresh?: Sets | null; active: LitSpan | null; quiet?: boolean }): void {
    const { view: v, pw, ph, palette: p, dpr } = o;
    if (!(v.t1 > v.t0) || !(v.p1 > v.p0) || pw < 2 || ph < 2) return;
    const msPerPx = (v.t1 - v.t0) / pw, pricePerPx = (v.p1 - v.p0) / ph;
    const key = `${o.group}|${p.bid}|${p.ask}|${p.dark}|${dpr}|${pw}|${ph}`;
    const xOf = (t: number): number => (t - v.t0) / msPerPx, yOf = (price: number): number => (v.p1 - price) / pricePerPx;
    const same = (a: number, b: number): boolean => Math.abs(a - b) <= Math.abs(b) * 1e-9, active = o.active;
    const drawn = this.#plates(o, o.fresh).map(({ plate, of }) => {
      let pic = plate.picture, dx = 0, dy = 0;
      const own = `${of.version}|${key}`;
      if (pic && pic.key === own && same(pic.msPerPx, msPerPx) && same(pic.pricePerPx, pricePerPx)) { dx = xOf(pic.t0); dy = yOf(pic.p1); }
      // A picture drawn in script while the card's program was being built is drawn again by the card once it can (once: `usable` asks without waiting).
      const cardNow = pic?.early === true && !this.scriptOnly && this.#gl !== null && this.#gl.usable();
      if (!pic || cardNow || pic.key !== own || !same(pic.msPerPx, msPerPx) || !same(pic.pricePerPx, pricePerPx) || Math.abs(dx) > MARGIN / 2 || Math.abs(dy) > MARGIN / 2) {
        pic = this.#render(plate, { ...o, sets: of.sets }, own, msPerPx, pricePerPx);
        dx = 0; dy = 0;
      }
      const held = active ? this.#litFor(plate, { ...o, sets: of.sets }, pic, active) : null;
      // Placed on whole device pixels, so a picture moved by a fraction of one is not resampled soft.
      return { pic, lit: held?.at && anySeen(held.placed, dx, dy, pw, ph) ? held : null, ox: Math.round((dx - MARGIN) * dpr) / dpr, oy: Math.round((dy - MARGIN) * dpr) / dpr };
    }), anyLit = drawn.some(d => d.lit);
    ctx.save();
    ctx.beginPath(); ctx.rect(0, 0, pw, ph); ctx.clip();
    ctx.fillStyle = p.bg; ctx.globalAlpha = p.dark ? this.veil.dark : this.veil.light; ctx.fillRect(0, 0, pw, ph); ctx.globalAlpha = 1;
    if (active && Number.isFinite(active.from) && Number.isFinite(active.to)) {
      // The lit block's time, faintly across the plot, under its dots.
      const x0 = xOf(active.from), x1 = xOf(active.to);
      ctx.fillStyle = p.text; ctx.globalAlpha = p.dark ? 0.04 : 0.035; ctx.fillRect(x0, 0, x1 - x0, ph);
      ctx.globalAlpha = p.dark ? 0.16 : 0.13; ctx.fillRect(Math.round(x0), 0, 1, ph); ctx.fillRect(Math.round(x1), 0, 1, ph);
    }
    // Dimmed only for dots lit over them in the plot: a block or a size with none here (or only past its edges, in the picture's margin) leaves
    // them as they are.
    ctx.globalAlpha = o.quiet ? DIMMED : !active || !anyLit ? 1 : active.group === undefined || active.over ? DIMMED : 0;
    const part = (canvas: HTMLCanvasElement, at: Rect, { pic, ox, oy }: (typeof drawn)[number]): void => { const k = pic.ratio; ctx.drawImage(canvas, ox + at.x / k, oy + at.y / k, at.w / k, at.h / k); };
    if (ctx.globalAlpha > 0) for (const d of drawn) if (d.pic.at) part(d.pic.canvas, d.pic.at, d);
    ctx.globalAlpha = 1;
    this.lit = anyLit || (o.quiet === true && drawn.some(d => d.pic.n > 0));
    for (const d of drawn) if (d.lit?.at) part(d.lit.canvas, d.lit.at, d);
    ctx.restore();
  }

  /**
   * The dots of `span` at full strength over the picture `paint` drew dimmed this frame (`quiet`), whose place and scales they take: those of one
   * bar of a Market orders lane, on the pointer's layer.
   */
  light(ctx: CanvasRenderingContext2D, o: { view: Bounds; pw: number; ph: number; palette: Palette; dpr: number; sets: readonly PositionsDots[]; version: string | number; fresh?: Sets | null; group: LitGroup; span: LitSpan }): void {
    const { view: v, pw, ph, dpr } = o;
    if (pw < 2 || ph < 2) return;
    ctx.save();
    ctx.beginPath(); ctx.rect(0, 0, pw, ph); ctx.clip(); ctx.globalAlpha = 1;
    for (const { plate, of } of this.#plates(o, o.fresh)) {
      const pic = plate.picture;
      if (!pic) continue;
      const lit = this.#litFor(plate, { ...o, sets: of.sets }, pic, o.span), k = pic.ratio;
      if (!lit.at) continue;
      ctx.drawImage(lit.canvas, Math.round(((pic.t0 - v.t0) / (v.t1 - v.t0) * pw - MARGIN) * dpr) / dpr + lit.at.x / k, Math.round(((v.p1 - pic.p1) / (v.p1 - v.p0) * ph - MARGIN) * dpr) / dpr + lit.at.y / k, lit.at.w / k, lit.at.h / k);
    }
    ctx.restore();
  }

  /**
   * The Range panel's light, over everything the overlay drew (the trades' bubbles would cover the dots it speaks of): a veil of the page's
   * ground, heavier outside the selection, then the dots lit. `paint` has drawn this frame's picture, whose place and scales it takes.
   */
  spot(ctx: CanvasRenderingContext2D, o: { view: Bounds; pw: number; ph: number; palette: Palette; dpr: number; sets: readonly PositionsDots[]; pick: LitPick }): void {
    const { view: v, pw, ph, palette: p, dpr, pick } = o, pic = this.#days.picture, on = 1 - pick.back;
    if (!pic || !(on > 0) || pw < 2 || ph < 2) return;
    const xOf = (t: number): number => (t - v.t0) / (v.t1 - v.t0) * pw, yOf = (price: number): number => (v.p1 - price) / (v.p1 - v.p0) * ph, s = pick.span;
    const x0 = xOf(s.t0), x1 = xOf(s.t1), y0 = s.p1 === null ? 0 : yOf(s.p1), y1 = s.p0 === null ? ph : yOf(s.p0);
    ctx.save();
    ctx.beginPath(); ctx.rect(0, 0, pw, ph); ctx.clip();
    ctx.fillStyle = p.bg;
    const [inside, outside] = pick.veil ?? [SPOT_INSIDE, SPOT_OUTSIDE];
    ctx.globalAlpha = inside * on; ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
    ctx.globalAlpha = outside * on; ctx.beginPath(); ctx.rect(0, 0, pw, ph); ctx.rect(x0, y0, x1 - x0, y1 - y0); ctx.fill('evenodd');
    ctx.globalAlpha = on;
    const lit = this.#pickFor(o, pic, pick), k = pic.ratio;
    if (lit.at) ctx.drawImage(lit.canvas, Math.round((xOf(pic.t0) - MARGIN) * dpr) / dpr + lit.at.x / k, Math.round((yOf(pic.p1) - MARGIN) * dpr) / dpr + lit.at.y / k, lit.at.w / k, lit.at.h / k);
    if (pick.one) {
      const x = xOf(pick.one.t), y = yOf(pick.one.price);
      ctx.lineWidth = 2;
      if (y >= 0 && y <= ph) { ctx.strokeStyle = p.text; ctx.beginPath(); ctx.arc(x, y, pick.one.r + 5, 0, 2 * Math.PI); ctx.stroke(); } else {
        const at = y < 0 ? 4 : ph - 4, way = y < 0 ? 1 : -1;
        ctx.fillStyle = pick.one.side > 0 ? p.bid : p.ask; ctx.strokeStyle = p.text;
        ctx.beginPath(); ctx.moveTo(x, at); ctx.lineTo(x + 8, at + 11 * way); ctx.lineTo(x - 8, at + 11 * way); ctx.closePath(); ctx.fill(); ctx.stroke();
      }
    }
    ctx.restore();
  }

  /** Start building the card's program, if not begun (it is built beside the page; `usable` asks without waiting). */
  prepare(): void { if (!this.scriptOnly) (this.#gl ??= new GlDots()).usable(); }

  /** `c` (a picture's canvas, or a lit block's) sized to `at` and cleared. */
  #canvasFor(c: CanvasRenderingContext2D, at: Rect): void {
    const canvas = c.canvas as HTMLCanvasElement;
    if (canvas.width !== at.w || canvas.height !== at.h) { canvas.width = at.w; canvas.height = at.h; }
    c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, at.w, at.h);
  }

  /**
   * `d` drawn by the card onto `c` as the part `at` of a picture of `w` by `h` device px at `ratio` device px per CSS px (the plot's (0, 0)
   * at `origin` CSS px), in `looks` and `p`'s colours. False where the card did not draw (the caller draws in script, merging as it does).
   */
  #drawCard(c: CanvasRenderingContext2D, d: Placed, looks: DotLook[][], p: Palette, ratio: number, origin: number, w: number, h: number, at: Rect): boolean {
    const started = now(), gl = this.#gl;
    if (this.scriptOnly || !gl || !gl.draw(d, looks, classOf, rgbOf(p.bid), rgbOf(p.ask), ratio, origin, w, h, Math.max(1, Math.round(ratio)), 1.2 * ratio, this.finishProbe)) return false;
    this.#canvasFor(c, at);
    c.drawImage(gl.canvas, at.x, at.y, at.w, at.h, 0, 0, at.w, at.h);
    this.lastPath = 'gl'; this.#dotsMs = now() - started;
    return true;
  }

  /** `d` drawn in script onto `c` as the part `at` of a picture of `w` by `h` device px (as `#drawCard`). */
  #drawScript(c: CanvasRenderingContext2D, d: Placed, looks: DotLook[][], p: Palette, ratio: number, origin: number, w: number, h: number, at: Rect): void {
    const started = now(), s = this.#splat, rim = Math.max(1, Math.round(ratio)), halo = 1.2 * ratio;
    this.#canvasFor(c, at);
    s.begin(w, h);
    for (let k = 0; k < d.n; k++) {
      const r = d.r[k]!, long = d.side[k]! > 0, look = looks[long ? 0 : 1]![classOf(r, d.gone[k])]!;
      s.dot((d.x[k]! + origin) * ratio, (d.y[k]! + origin) * ratio, r * ratio, long, look, rim, (r + 2) * ratio, halo, d.count[k]!);
    }
    this.#dotsMs = now() - started;
    const rect = s.finish(rgbOf(p.bid), rgbOf(p.ask));
    if (rect) c.putImageData(this.#imageData(), -at.x, -at.y, rect.x, rect.y, rect.w, rect.h);
    this.lastPath = 'script';
  }

  /**
   * The dots of `sets` in `plot` (`group`'s, within `from` to `to` for a lit block) drawn onto `c`: by the card where it can, every dot;
   * else in script, the dots placed again with its merging (so a card that cannot draw this picture never hands the script every dot).
   * `area`: the part of the picture drawn (null: the dots' own extent). Returns where it drew, and the part.
   */
  #drawPlaced(c: CanvasRenderingContext2D, o: { sets: readonly PositionsDots[]; group: LitGroup; palette: Palette; lit: boolean; from?: number; to?: number; live?: { from: number; to: number }; counted?: boolean; side?: 1 | -1; only?: (dots: PositionsDots, i: number) => boolean; items?: readonly { dots: PositionsDots; i: number }[] }, plot: PlotMap, ratio: number, w: number, h: number, area: Rect | null): { path: 'gl' | 'script'; early: boolean; at: Rect | null; placed: Placed } {
    const looks = looksOf(o.palette, o.lit), span = { ...(o.from !== undefined ? { from: o.from } : {}), ...(o.to !== undefined ? { to: o.to } : {}), ...(o.side !== undefined ? { side: o.side } : {}), ...(o.only ? { only: o.only } : {}), ...(o.live ? { live: o.live } : {}), ...(o.counted ? { counted: true } : {}) };
    const card = !this.scriptOnly && (this.#gl ??= new GlDots()).usable(), early = !this.scriptOnly && !card && this.#gl?.building === true;
    if (card) {
      const placed = o.items ? placePicked(o.items, plot, MARGIN) : placeDots(o.sets, plot, { margin: MARGIN, group: o.group, ...span, mergeAbove: Infinity }), at = area ?? extentOf(placed, ratio, MARGIN, w, h);
      if (!at) { this.#dotsMs = 0; return { path: 'gl', early: false, at: null, placed }; }
      if (this.#drawCard(c, placed, looks, o.palette, ratio, MARGIN, w, h, at)) return { path: 'gl', early: false, at, placed };
    }
    // Many named dots in script: found among the rest, so those on one pixel are merged too.
    const many = o.items && o.items.length > MERGE_ABOVE ? new Map<PositionsDots, Set<number>>() : null;
    if (many) for (const { dots, i } of o.items!) { const of = many.get(dots); if (of) of.add(i); else many.set(dots, new Set([i])); }
    const placed = o.items && !many ? placePicked(o.items, plot, MARGIN) : placeDots(o.sets, plot, { margin: MARGIN, group: o.group, ...span, ...(many ? { only: (dots: PositionsDots, i: number) => many.get(dots)?.has(i) === true } : {}) }), at = area ?? extentOf(placed, ratio, MARGIN, w, h);
    if (!at) { this.#dotsMs = 0; return { path: 'script', early, at: null, placed }; }
    this.#drawScript(c, placed, looks, o.palette, ratio, MARGIN, w, h, at);
    return { path: 'script', early, at, placed };
  }

  /** The splat's pixels as an ImageData (one, kept while the splat's size holds). */
  #imageData(): ImageData {
    const s = this.#splat;
    if (!this.#image || this.#image.data !== s.bytes) this.#image = new ImageData(s.bytes, s.w, s.h);
    return this.#image;
  }

  #render(plate: Plate, o: { view: Bounds; pw: number; ph: number; palette: Palette; dpr: number; sets: readonly PositionsDots[]; group: PositionsGroup }, key: string, msPerPx: number, pricePerPx: number): Picture {
    const started = now();
    const { view: v, pw, ph, palette: p, dpr } = o;
    const canvas = plate.picture?.canvas ?? document.createElement('canvas');
    const ratio = Math.min(dpr, Math.sqrt(PICTURE_CAP / ((pw + 2 * MARGIN) * (ph + 2 * MARGIN))));
    const w = Math.ceil((pw + 2 * MARGIN) * ratio), h = Math.ceil((ph + 2 * MARGIN) * ratio);
    const plot: PlotMap = { t0: v.t0, t1: v.t1, p0: v.p0, p1: v.p1, pw, ph };
    const t0 = now(), drawn = this.#drawPlaced(canvas.getContext('2d')!, { sets: o.sets, group: o.group, palette: p, lit: false }, plot, ratio, w, h, plate.whole ? { x: 0, y: 0, w, h } : null), placed = drawn.placed;
    const pic: Picture = { canvas, key, serial: ++this.#serial, plot, w, h, ratio, t0: v.t0, p1: v.p1, msPerPx, pricePerPx, path: drawn.path, early: drawn.early, n: placed.n, at: drawn.at };
    plate.picture = pic;
    if (!plate.whole) { this.freshRenders++; return pic; }
    this.lastSteps = { place: now() - t0 - this.#dotsMs, dots: this.#dotsMs, finish: 0 };
    this.renders++;
    this.lastDrawn = placed.n;
    let positions = 0;
    for (let k = 0; k < placed.n; k++) positions += placed.count[k]!;
    this.lastPositions = positions;
    this.lastDrawMs = now() - started;
    return pic;
  }

  /** The Range panel's lit dots (`LitPick`), as a lit block's are: once per set of them and picture. */
  #pickFor(o: { palette: Palette; sets: readonly PositionsDots[] }, pic: Picture, pick: LitPick): Lit {
    const key = `pick|${pic.serial}|${pick.key}`;
    if (this.#pick?.key === key) return this.#pick;
    const started = now(), canvas = this.#pick?.canvas ?? document.createElement('canvas');
    const { at, placed } = this.#drawPlaced(canvas.getContext('2d')!, { sets: o.sets, group: 'all', palette: o.palette, lit: true, ...(pick.only ? { only: pick.only } : {}), ...(pick.items ? { items: pick.items } : {}), from: pick.span.t0, to: pick.span.t1 }, pic.plot, pic.ratio, pic.w, pic.h, null);
    this.#pick = { canvas, key, at, placed };
    this.litRenders++;
    this.lastLitMs = now() - started;
    return this.#pick;
  }

  /** The lit block's dots, in the picture's frame (placed with it): drawn once per block and picture, kept while both hold. */
  #litFor(plate: Plate, o: { palette: Palette; sets: readonly PositionsDots[]; group: LitGroup }, pic: Picture, active: LitSpan): Lit {
    const key = `${pic.serial}|${active.from}|${active.to}|${active.side ?? 0}|${active.lo ?? ''}|${active.hi ?? ''}|${active.group ?? ''}|${active.live ? `${active.live.from}-${active.live.to}` : ''}`;
    if (plate.lit?.key === key) return plate.lit;
    const started = now();
    const canvas = plate.lit?.canvas ?? document.createElement('canvas');
    const lo = active.lo ?? 0, hi = active.hi ?? Infinity, sized = active.lo !== undefined || active.hi !== undefined, counted = active.group === undefined || sized;
    const { at, placed } = this.#drawPlaced(canvas.getContext('2d')!, { sets: o.sets, group: active.group ?? o.group, palette: o.palette, lit: true, from: active.from, to: active.to,
      ...(active.side !== undefined ? { side: active.side } : {}), ...(active.live ? { live: active.live } : {}),
      // What the pane counted, by its value at its day's count, and what opened since: a position that had closed by then is none of a block's. A row of
      // sizes counts only what the count holds, so it lights only that.
      ...(counted ? { counted: !active.live, only: (d: PositionsDots, i: number) => { const usd = sized ? countedUsd(d, i) : blockUsd(d, i); return usd >= lo && usd < hi; } } : {}) }, pic.plot, pic.ratio, pic.w, pic.h, null);
    plate.lit = { canvas, key, at, placed };
    this.litRenders++;
    this.lastLitMs = now() - started;
    return plate.lit;
  }
}
