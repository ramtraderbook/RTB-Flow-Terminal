/**
 * The PnL positions in the Plus demo and in their feature picture, made up: positions opened along the demo's price trace, each at its entry
 * price and opening time, with its value and side and whether it was still open when its day ended; and per 6-hour block, how many of each
 * side were first seen in it and how many of those were still open (the outline and the fill of the layer's pane). From one seeded
 * generator, so the same on every load and in every test: nothing of it is market data, and nothing is fetched.
 *
 * The dots keep the layer's own size scale and size classes (positions/model.ts `dotRadius`, positions/layer.ts: a soft disc under 4.2 px, a
 * faint fill with a firm rim from 9), repeated here because the demo imports nothing of the app beyond its words (a test holds them equal).
 * `drawPositions` draws the dots and the blocks' bars for any mapping, so the demo's chart and the picture are one drawing.
 */
import { HH, mulberry32, priceAt, type DemoData } from './data.ts';
import { add } from './svg.ts';

/** The positions' own seed: another sequence than the levels'. */
const POSITIONS_SEED = 20_261_202;
/** Half hours in one of the pane's blocks (6 hours), the blocks over the demo's 21 days, and half hours in a day. */
export const BLOCK_HH = 12;
export const BLOCKS = HH / BLOCK_HH;
export const DAY_HH = 48;

/** A dot's radius for a position of `usd` dollars (positions/model.ts `dotRadius`): 3 px, and 17 more by the square root of its share of $5M. */
export const dotRadius = (usd: number): number => 3 + 17 * Math.sqrt((usd > 0 ? Math.min(usd, 5_000_000) : 0) / 5_000_000);
/** A dot's size class (positions/layer.ts): 0 small (under 4.2 px), 2 large (from 9 px), else 1. */
export const sizeClass = (r: number): number => r < 4.2 ? 0 : r >= 9 ? 2 : 1;

export interface DemoPositions {
  readonly n: number;
  /** Per position: when it was opened (half hours from the demo's start, at most its last), its entry price, its value in dollars, 1 a long
   * or -1 a short, and 1 when it was still open as its day ended. */
  readonly hh: Float64Array; readonly price: Float64Array; readonly usd: Float64Array; readonly side: Int8Array; readonly open: Uint8Array;
  /** Per block: the longs and the shorts first seen in it, and how many of each were still open when its day ended. */
  readonly seenL: Uint16Array; readonly seenS: Uint16Array; readonly openL: Uint16Array; readonly openS: Uint16Array;
}

const made = new WeakMap<DemoData, DemoPositions>();

/** The made-up positions along `d`'s price trace (worked out once for a set of numbers). */
export function demoPositions(d: DemoData): DemoPositions {
  const known = made.get(d);
  if (known) return known;
  const rnd = mulberry32(POSITIONS_SEED);
  const hh: number[] = [], price: number[] = [], usd: number[] = [], side: number[] = [], open: number[] = [];
  const seenL = new Uint16Array(BLOCKS), seenS = new Uint16Array(BLOCKS), openL = new Uint16Array(BLOCKS), openS = new Uint16Array(BLOCKS);
  for (let b = 0; b < BLOCKS; b++) {
    // A block where the price rose opens more longs than shorts, one where it fell more shorts: four to ten positions a block.
    const a = b * BLOCK_HH, rose = priceAt(d, a + BLOCK_HH - 1) >= priceAt(d, a), count = 4 + Math.floor(rnd() * 7);
    for (let j = 0; j < count; j++) {
      const at = Math.min(HH - 1, a + rnd() * BLOCK_HH), long = rnd() < (rose ? 0.62 : 0.38);
      // Most positions small, a few large: $2K to $3M on a skewed log scale; a little over half still open when the day ended.
      const value = 2_000 * Math.exp(rnd() ** 1.8 * Math.log(1_500)), stays = rnd() < 0.55 ? 1 : 0;
      hh.push(at); price.push(priceAt(d, at) * (1 + (rnd() - 0.5) * 0.005)); usd.push(value); side.push(long ? 1 : -1); open.push(stays);
      if (long) { seenL[b] += 1; openL[b] += stays; } else { seenS[b] += 1; openS[b] += stays; }
    }
  }
  const out: DemoPositions = {
    n: hh.length, hh: Float64Array.from(hh), price: Float64Array.from(price), usd: Float64Array.from(usd), side: Int8Array.from(side), open: Uint8Array.from(open),
    seenL, seenS, openL, openS,
  };
  made.set(d, out);
  return out;
}

/** Where a drawing of the positions goes: the half hours `from` to `to` (both drawn), their x, a price's y, and the strip's zero line and half height. */
export interface PositionsFrame { from: number; to: number; x(hh: number): number; y(price: number): number; mid: number; half: number }
/** The strip's four paths: the outline (first seen) and the fill (still open), of the longs above the zero line and the shorts below it. */
export interface PositionsBars { seenUp: SVGPathElement; openUp: SVGPathElement; seenDn: SVGPathElement; openDn: SVGPathElement }

const f1 = (v: number): string => v.toFixed(1);

/** The strip's paths, in `parent`: each fill under its outline. */
export function positionsBars(parent: Element): PositionsBars {
  const openUp = add(parent, 'path', { class: 'pd-popen pd-b' }), openDn = add(parent, 'path', { class: 'pd-popen pd-a' });
  const seenUp = add(parent, 'path', { class: 'pd-pseen pd-b' }), seenDn = add(parent, 'path', { class: 'pd-pseen pd-a' });
  return { seenUp, openUp, seenDn, openDn };
}

/**
 * Draw the positions of `f`'s span: into `dots`, a dot for each position still open when its day ended, at its entry price and opening time,
 * in its side's colour and the layer's size, the largest first so the small stay on top; into `bars`, for each 6-hour block the span reaches
 * (cut at its ends), the longs up and the shorts down from the zero line, the outline counting the positions first seen in the block and the
 * fill those of them still open, on one count scale. Returns the dots drawn.
 */
export function drawPositions(p: DemoPositions, f: PositionsFrame, dots: Element, bars: PositionsBars): number {
  const keep: number[] = [];
  for (let k = 0; k < p.n; k++) if (p.open[k] && p.hh[k]! >= f.from && p.hh[k]! <= f.to) keep.push(k);
  keep.sort((i, j) => p.usd[j]! - p.usd[i]!);
  dots.replaceChildren();
  for (const k of keep) {
    const r = dotRadius(p.usd[k]!);
    add(dots, 'circle', { cx: f1(f.x(p.hh[k]!)), cy: f1(f.y(p.price[k]!)), r: f1(r), class: `pd-pdot ${p.side[k]! > 0 ? 'pd-b' : 'pd-a'} pd-z${sizeClass(r)}` });
  }
  const bA = Math.max(0, Math.floor(f.from / BLOCK_HH)), bB = Math.min(BLOCKS - 1, Math.floor(f.to / BLOCK_HH));
  let max = 1;
  for (let b = bA; b <= bB; b++) max = Math.max(max, p.seenL[b]!, p.seenS[b]!);
  const xA = f.x(f.from), xB = f.x(f.to);
  let su = '', ou = '', sd = '', od = '';
  for (let b = bA; b <= bB; b++) {
    const l = Math.max(xA, f.x(b * BLOCK_HH)), r = Math.min(xB, f.x((b + 1) * BLOCK_HH)), gap = Math.min(1, (r - l) * 0.15), x0 = l + gap, x1 = r - gap;
    if (x1 - x0 < 0.5) continue;
    const h = (v: number): number => v / max * f.half;
    // The outline: three sides, open on the zero line; the fill: the block's still-open count, closed.
    const side = (seen: number, open: number, dir: 1 | -1): [string, string] => {
      const ys = f.mid - dir * h(seen), yo = f.mid - dir * h(open);
      return [seen ? `M${f1(x0)},${f1(f.mid)}V${f1(ys)}H${f1(x1)}V${f1(f.mid)}` : '', open ? `M${f1(x0)},${f1(f.mid)}V${f1(yo)}H${f1(x1)}V${f1(f.mid)}Z` : ''];
    };
    const [s1, o1] = side(p.seenL[b]!, p.openL[b]!, 1), [s2, o2] = side(p.seenS[b]!, p.openS[b]!, -1);
    su += s1; ou += o1; sd += s2; od += o2;
  }
  bars.seenUp.setAttribute('d', su || 'M0,0'); bars.openUp.setAttribute('d', ou || 'M0,0');
  bars.seenDn.setAttribute('d', sd || 'M0,0'); bars.openDn.setAttribute('d', od || 'M0,0');
  return keep.length;
}
