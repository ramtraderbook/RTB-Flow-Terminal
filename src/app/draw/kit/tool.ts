import { t, tc } from '../../i18n.ts';
import type { Handle, Projection } from '../geometry.ts';
import type { Anchor, DrawColor, Drawing } from '../model.ts';
import type { Ctx } from './context.ts';
import type { KitEnv } from './hook.ts';

/**
 * What a tool of the toolbox is: how many points it takes, what it draws from them, the figures its card shows, and what a person can set. The
 * rest (placing, handles, the magnet, painting, keeping, copying, the count of hits against luck) is the same for all of them. A tool starts
 * from the form everybody knows and adds one thing that tells how much it is worth here; `says` names both in a sentence.
 */
export type Family = 'lines' | 'channels' | 'forks' | 'fib' | 'gann' | 'waves' | 'patterns' | 'cycles' | 'project' | 'measure' | 'volume' | 'forms' | 'notes';
export const FAMILIES: readonly Family[] = ['lines', 'channels', 'forks', 'fib', 'gann', 'waves', 'patterns', 'cycles', 'project', 'measure', 'volume', 'forms', 'notes'];
export const familyName = (f: Family): string => ({ lines: t('Lines'), channels: t('Channels'), forks: t('Pitchforks'), fib: t('Fibonacci'), gann: t('Gann'), waves: tc('Waves', 'drawing tools'), patterns: t('Patterns'), cycles: t('Cycles'), project: t('What if'), measure: t('Measure'), volume: t('Volume'), forms: t('Shapes'), notes: tc('Notes', 'drawing tools') })[f];
export const familySays = (f: Family): string => ({
  lines: t('Lines through turns, with every touch counted'), channels: t('Two lines with the price between them'), forks: t('Three turns and the middle line between them'),
  fib: t('Shares of a move, next to where this coin’s own moves turned'), gann: t('Price and time in the same steps'), waves: t('Counts of a move, with rules shown as lamps'), patterns: t('Named shapes, and what happened next'),
  cycles: t('Time spans that repeat, or seem to'), project: t('Where the price has gone from places like this'), measure: t('How far, how long, and how often before'), volume: t('Where trading took place'),
  forms: t('To mark a place'), notes: t('To add notes to the chart'),
})[f];

/** A row of a tool's card: what it is, what it comes to, and a lamp where it is a rule: kept, broken, or nearly. */
export interface Figure { readonly label: string; readonly text: string; readonly lamp?: 'ok' | 'no' | 'near' }

export type Opt =
  | { readonly kind: 'switch'; label(): string; readonly start: boolean }
  | { readonly kind: 'pick'; label(): string; readonly start: string; of(): readonly (readonly [string, string])[] }
  | { readonly kind: 'number'; label(): string; readonly start: number; readonly min: number; readonly max: number; readonly step: number }
  /** Shares written one after another, for a person to add their own: "0, 0.5, 1". */
  | { readonly kind: 'levels'; label(): string; readonly start: string };

export interface Tool {
  readonly id: string; readonly family: Family;
  name(): string;
  /** What it shows, and what ours adds, in a sentence or two. */
  says(): string;
  /** Its picture, in the stroke of the text around it (24 × 24). */
  readonly glyph: string;
  /** The points it takes; two numbers: from so many to so many. */
  readonly points: number | readonly [number, number];
  readonly pen?: boolean;
  /** What each point is, in words. Left out for a tool of one or two points that are what they always are: `stepsOf`. */
  readonly steps?: () => readonly string[];
  readonly opts?: Readonly<Record<string, Opt>>;
  readonly look?: { readonly color?: DrawColor; readonly width?: 1 | 2 | 3; readonly dashed?: boolean; readonly left?: boolean; readonly right?: boolean; readonly text?: string };
  /** Its lines are always straight in growth, whatever scale it was drawn on; or it has none and the question does not come up. */
  readonly ruler?: 'growth' | 'none';
  /** Whether it runs on past its points, so the card offers it. */
  readonly runs?: boolean;
  /** Only on Bitcoin. */
  readonly btc?: boolean;
  build(c: Ctx): void;
  figures?(c: Ctx): Figure[];
  settle?(d: Drawing, pr: Projection): Drawing;
  handles?(c: Ctx): Handle[];
  /** Whether hits against luck can be counted on its marks: its prices, its times, or neither. */
  readonly tested?: 'price' | 'time';
  /** Points for it where a person asks to have it placed: from the turns in view (auto.ts), or its own way. */
  readonly auto?: 'swing' | 'turns' | 'range' | 'point' | ((env: KitEnv, t0: number, t1: number) => Anchor[] | null);
}

export const least = (x: Tool): number => typeof x.points === 'number' ? x.points : x.points[0];
export const most = (x: Tool): number => typeof x.points === 'number' ? x.points : x.points[1];
/** What the next points are, in words. */
export const stepsOf = (x: Tool): readonly string[] => x.steps?.() ?? (most(x) === 1 ? [t('The place')] : [t('Where it starts'), t('Where it ends')]);
/** Shares as a person wrote them: numbers apart by commas, semicolons or spaces, in order, each once. */
export function levelsOf(text: string): number[] {
  const all = text.split(/[;,\s]+/).filter(Boolean).map(Number).filter(v => Number.isFinite(v) && Math.abs(v) <= 100); return [...new Set(all)].sort((a, b) => a - b).slice(0, 40);
}
/** A share in the fewest figures that tell it: 0.618, 0.5, 1. */
export const shareOf = (v: number): string => Number.isFinite(v) ? String(Number(v.toFixed(3))) : '–';
