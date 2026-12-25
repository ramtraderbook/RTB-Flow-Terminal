import { hexOfOklch, mixHex, oklch, rgb } from '../colour.ts';
import type { Palette } from '../theme.ts';
import { DAY } from './candles.ts';
import type { Indicator } from './catalog.ts';
import { zoneInks } from './compass-paint.ts';
import { HIGH, LOW } from './meter.ts';
import { FAMILIES, votersOf } from './together.ts';

/**
 * The heat map of all signals: a row for each that has a vote, over the same days as the price above it. The rows of a family stand together, the
 * oldest rule first, because fourteen rows about what the coins cost are one opinion and not fourteen. A row has colour only where its signal is far
 * from its middle: cold where the price stands low by it, warm where high, in full in the two outer twentieths, where its lamp lights. Until the day
 * its rule was published it is a thread, for nobody could read it then; from that day on it is as tall as its row. Pure; tests/macro-together-map.test.mts.
 */
export interface MapRow { readonly i: Indicator; /** Its place in `FAMILIES`. */ readonly family: number; /** The day its rule was published: 0 or before where it is older than the chart, no end of days where no date was found, for then no day can be named on which it was there to read. */ readonly since: number }
export const mapRows = (from: number): MapRow[] => FAMILIES.flatMap((f, family) => votersOf(f).map(i => ({ i, family, since: i.since.at === null ? i.since.sure === 'old' ? -1 : Infinity : Math.round((i.since.at - from) / DAY) })).sort((a, b) => a.since === b.since ? 0 : a.since - b.since));

/**
 * The two ends' colours, the Compass's own for a low and a high reading: the two strips say the same in the same colour. The middle is a grey as
 * light as the theme's quiet words, not their colour: in a theme with green or amber words the middle would look like one of the ends.
 */
export interface HeatInks { readonly low: string; readonly high: string; readonly mid: string }
export const heatInks = (p: Palette): HeatInks => { const z = zoneInks(p); return { low: z[1]!, high: z[5]!, mid: hexOfOklch(oklch(p.muted)[0], 0, 0) }; };

/** How far a place is from the middle, 0 to 1. */
const off = (p: number): number => Math.min(1, Math.abs(2 * p - 1));
/** How strongly a cell is drawn at a place: hardly in the middle, more and more toward the ends, in full in the two outer twentieths. */
export const strengthOf = (p: number): number => p >= HIGH || p <= LOW ? 1 : 0.07 + 0.7 * (off(p) / (HIGH - LOW)) ** 1.7;
/** The colour of a place for a line or a candle, which has to be seen in the middle too: grey there. */
export const inkOf = (p: number, k: HeatInks): string => mixHex(k.mid, p < 0.5 ? k.low : k.high, Math.min(1, (off(p) / (HIGH - LOW)) ** 0.85));
/** The colours of 256 places as the bytes of a picture's pixels. */
export function heatLut(k: HeatInks): Uint32Array {
  const out = new Uint32Array(256), [low, high] = [k.low, k.high].map(c => rgb(c).map(x => Math.round(x * 255))) as [number[], number[]];
  for (let i = 0; i < 256; i++) { const p = i / 255, c = p < 0.5 ? low : high; out[i] = (Math.round(strengthOf(p) * 255) << 24 | c[2]! << 16 | c[1]! << 8 | c[0]!) >>> 0; } return out;
}

/** The first day of each of `cols` columns between two moments, and of the one after the last. */
export function columnDays(t0: number, t1: number, from: number, cols: number): Int32Array { const out = new Int32Array(cols + 1); for (let c = 0; c <= cols; c++) out[c] = Math.floor((t0 + (t1 - t0) * c / cols - from) / DAY); return out; }
/** The average place over days `a` to `b` (not `b` itself), turned round where a high reading says the price is low; NaN where there is none. */
export function placeOver(place: ArrayLike<number>, turned: boolean, a: number, b: number): number {
  let sum = 0, of = 0; for (let d = Math.max(0, a), end = Math.min(b, place.length); d < end; d++) { const v = place[d]!; if (v === v) { sum += v; of++; } } return of ? turned ? 1 - sum / of : sum / of : NaN;
}
/** A row's pixels, a column each: the average of the days in it, and nothing where there is none. */
export function fillRow(out: Uint32Array, from: number, at: Int32Array, place: ArrayLike<number>, turned: boolean, lut: Uint32Array): void {
  for (let c = 0; c + 1 < at.length; c++) { const v = placeOver(place, turned, at[c]!, Math.max(at[c]! + 1, at[c + 1]!)); out[from + c] = v === v ? lut[Math.round(v * 255)]! : 0; }
}

/** A part of the strip: how far under its top it begins, and how tall it is. */
export interface Lane { readonly y: number; readonly h: number }
export interface MapRoom {
  /** Where the reading is drawn, 0 at its foot and 100 at its top. */
  readonly line: Lane;
  /** Where each signal's row is; none where the strip is too low for them. */
  readonly rows: readonly Lane[];
  /** Whether a row is tall enough for its name. */
  readonly named: boolean;
}
/** The strip's heading, what is left free at its foot, and what a row needs to be seen and to be named (px). */
export const HEAD = 21, FOOT = 5, ROW_LEAST = 1.6, ROW_NAMED = 8, ROW_FULL = 9;
const lineOf = (room: number): number => Math.max(30, Math.min(104, Math.round(room * 0.19))), gapOf = (h: number): number => h > 260 ? 6 : 3;
/** How a strip `h` tall is shared between the reading and the rows of families this large; `snap` puts an edge on a whole pixel of the screen. */
export function mapRoom(h: number, families: readonly number[], snap: (y: number) => number = Math.round): MapRoom {
  const room = h - HEAD - FOOT, gap = gapOf(h), line = lineOf(room), n = families.reduce((a, b) => a + b, 0), each = (room - line - gap * families.length) / n;
  if (each < ROW_LEAST) return { line: { y: HEAD, h: room }, rows: [], named: false };
  const rows: Lane[] = []; let y = HEAD + line; for (const k of families) { y += gap; for (let i = 0; i < k; i++) { const a = snap(y), b = snap(y += each); rows.push({ y: a, h: b - a }); } }
  return { line: { y: HEAD, h: line }, rows, named: each >= ROW_NAMED };
}
/** How tall it stands by itself on a chart this tall: room for every name where that leaves the price its half. */
export function mapHeight(chart: number, narrow: boolean): number { const n = FAMILIES.reduce((s, f) => s + votersOf(f).length, 0), all = Math.round((n * ROW_FULL + 6 * FAMILIES.length) / 0.81) + HEAD + FOOT; return Math.round(Math.min(all, chart * (narrow ? 0.42 : 0.5))); }
