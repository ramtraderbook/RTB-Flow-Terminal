/**
 * How many traders wait to take profit at each price, beside how much (Karl, 2026-12-22: the steps of the take profits' curve come and go
 * because many are one trader's). The service counts them (HyperLiquidMap_Levels `src/breadth.rs`, `takes.breadth` of the Plus trigger files)
 * in bands of about a quarter of a percent: the wallets with `least` dollars or more there, those of them that placed the same order together
 * (most likely one hand), and what the largest one holds. The liquidation column draws them as a strip of bars at its left edge (the ones
 * together pale) and puts a circle on every step of the curve that one trader makes (pointed at, it has a card of its own: take-circle.ts). A
 * file without them draws neither.
 */
import { standingBelow, type LiqProfile, type LiqStanding } from './liq-levels.ts';
import { rulerSpan } from './liq-math.ts';

type TakeSide = 'long' | 'short';
/** One side of a band: the wallets there, those that placed the same order together, the largest one's dollars and the price of its largest order. */
export interface TakeCount { wallets: number; together: number; top: number; at: number }
/** The bands by number (band b covers [b * step, (b + 1) * step)). As the take profits' levels are: `long` holds the shorts' (buys below the price), `short` the longs' (sells above). */
export interface TakeBreadth { step: number; least: number; bands: ReadonlyMap<number, { long: TakeCount; short: TakeCount }> }

const whole = (v: unknown, max: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= max;

/**
 * A file's `breadth`, its sides swapped as the take profits' are (`takeProfits`), or null where it has none or anything in it is malformed (the
 * levels it came with are drawn all the same). `unit`: the dollars of a bin, whose number a band's row gives for the largest order.
 */
export function parseTakeBreadth(raw: unknown, unit: number): TakeBreadth | null {
  if (!raw || typeof raw !== 'object') return null;
  const { step, least, bands } = raw as Record<string, unknown>;
  if (typeof step !== 'number' || !Number.isFinite(step) || step < unit || typeof least !== 'number' || !Number.isFinite(least) || least < 0 || !Array.isArray(bands) || bands.length > 100_000) return null;
  const out = new Map<number, { long: TakeCount; short: TakeCount }>();
  for (const row of bands as unknown[]) {
    if (!Array.isArray(row) || row.length !== 9 || !row.every(v => whole(v, 1e13))) return null;
    const [b, lw, sw, lt, st, lu, su, lk, sk] = row as [number, number, number, number, number, number, number, number, number];
    if (lt > lw || st > sw || out.has(b)) return null;
    out.set(b, { long: { wallets: sw, together: st, top: su, at: (sk + 0.5) * unit }, short: { wallets: lw, together: lt, top: lu, at: (lk + 0.5) * unit } });
  }
  return { step, least, bands: out };
}

/** The strip's width at the column's left edge, and the bare pixels between it and the bars. */
export const BREADTH_W = 15, BREADTH_GAP = 3;
/** A circle marks a step where one trader holds at least this share of the band's dollars, and the step is at least this share of the curve drawn. */
export const ONE_TRADER_SHARE = 0.5, ONE_TRADER_STEP = 0.1;

/** What still stands of a side in band `b`: none where price has been through it since the orders were read, and then its traders are not drawn. */
const left = (s: LiqStanding, side: TakeSide, b: number, step: number): number => Math.max(0, standingBelow(s, side, (b + 1) * step) - standingBelow(s, side, b * step));

/** The count of the band and side at price `at` where its orders still stand, with the band's prices, for the card. */
export function takeCountAt(b: TakeBreadth, s: LiqStanding, side: TakeSide, at: number): (TakeCount & { lo: number; hi: number }) | null {
  const k = Math.floor(at / b.step), c = b.bands.get(k)?.[side];
  return c && c.top > 0 && left(s, side, k, b.step) > 0 ? { ...c, lo: k * b.step, hi: (k + 1) * b.step } : null;
}

/** The bars between two prices: a band's place, its side, the traders on their own and the ones together. */
export interface BreadthBar { lo: number; side: TakeSide; own: number; together: number }
export function breadthBars(b: TakeBreadth, s: LiqStanding, p0: number, p1: number): BreadthBar[] {
  const out: BreadthBar[] = [];
  for (let k = Math.floor(p0 / b.step); k * b.step < p1; k++) {
    const band = b.bands.get(k);
    if (!band) continue;
    for (const side of ['long', 'short'] as const) {
      const c = band[side];
      if (c.wallets > 0 && left(s, side, k, b.step) > 0) out.push({ lo: k * b.step, side, own: c.wallets - c.together, together: c.together });
    }
  }
  return out;
}

/**
 * The traders a full-width bar stands for: the most on their own in a band of the view or half a view either side of it, so that a pan moves no
 * bar. Those together do not set it: one hand's fifty wallets would flatten everybody else's bars (their pale part ends at the strip's edge).
 */
export const breadthMax = (b: TakeBreadth, s: LiqStanding, p0: number, p1: number): number => {
  const { lo, hi } = rulerSpan(p0, p1);
  return Math.max(1, ...breadthBars(b, s, lo, hi).map(bar => bar.own));
};

/** A step one trader makes: its row's price, the dollars halfway up it, where the circle stands, how many it is `tall`, and its band. */
export interface OneTraderStep { p: number; usd: number; side: TakeSide; tall: number; band: number }
/**
 * The steps of the take profits' curve (`prof`, the rows it is drawn from) that one trader makes, each at the price of the largest order.
 */
export function oneTraderSteps(b: TakeBreadth, s: LiqStanding, prof: LiqProfile): OneTraderStep[] {
  const out: OneTraderStep[] = [];
  if (!(prof.maxCum > 0)) return out;
  for (const [k, band] of b.bands) for (const side of ['long', 'short'] as const) {
    const c = band[side], r = Math.floor(c.at / prof.step) - prof.row0;
    if (!(c.top >= prof.maxCum * ONE_TRADER_STEP) || r < 0 || r >= prof.long.length) continue;
    const all = left(s, side, k, b.step), row = prof[side][r]!, cum = (side === 'long' ? prof.cumLong : prof.cumShort)[r]!;
    // Its own row gone (price took it while others of the band stand): no step there to mark.
    if (c.top < all * ONE_TRADER_SHARE || !(row > 0) || !(cum > 0)) continue;
    out.push({ p: (prof.row0 + r + 0.5) * prof.step, usd: Math.max(0, cum - row / 2), side, tall: row, band: k });
  }
  return out;
}

/** What the circle of `band` and `side` stands for: the band's prices, the dollars waiting there, the one trader's part of them and the price of their largest order. */
export function oneTraderIn(b: TakeBreadth, s: LiqStanding, side: TakeSide, band: number): { lo: number; hi: number; all: number; top: number; at: number } | null {
  const c = b.bands.get(band)?.[side], all = c ? left(s, side, band, b.step) : 0;
  return c && c.top > 0 && all > 0 ? { lo: band * b.step, hi: (band + 1) * b.step, all, top: Math.min(c.top, all), at: c.at } : null;
}

/** The strip: from `x0`, `BREADTH_W` wide, a bar a band in the colour of what its orders do, the traders together pale at its end. */
export function paintBreadth(ctx: CanvasRenderingContext2D, bars: readonly BreadthBar[], step: number, max: number, x0: number, yOf: (p: number) => number, color: { long: string; short: string }, line: string, ph: number): void {
  ctx.save(); ctx.setLineDash([]);
  for (const bar of bars) {
    const y0 = yOf(bar.lo + step), h = Math.max(1, yOf(bar.lo) - y0 - 1), own = Math.min(1, bar.own / max) * BREADTH_W, all = Math.min(1, (bar.own + bar.together) / max) * BREADTH_W;
    ctx.fillStyle = color[bar.side];
    ctx.globalAlpha = 0.85; ctx.fillRect(x0, y0, own, h);
    if (all > own) { ctx.globalAlpha = 0.3; ctx.fillRect(x0 + own, y0, all - own, h); }
  }
  // A hairline between the traders and the dollars: two scales side by side.
  ctx.globalAlpha = 0.7; ctx.fillStyle = line; ctx.fillRect(x0 + BREADTH_W + 1, 0, 1, ph);
  ctx.restore();
}

/** The circles on the curve: hollow, in its colour. */
export function paintOneTrader(ctx: CanvasRenderingContext2D, steps: readonly { p: number; usd: number; side: TakeSide }[], xOf: (usd: number) => number, yOf: (p: number) => number, color: { long: string; short: string }, ground: string): void {
  ctx.save(); ctx.setLineDash([]); ctx.lineWidth = 1.6;
  for (const q of steps) {
    ctx.beginPath(); ctx.arc(xOf(q.usd), yOf(q.p), 4, 0, Math.PI * 2);
    ctx.globalAlpha = 0.9; ctx.fillStyle = ground; ctx.fill(); ctx.globalAlpha = 1; ctx.strokeStyle = color[q.side]; ctx.stroke();
  }
  ctx.restore();
}
