import { t } from '../i18n.ts';
import type { Rect } from '../screenshot/shapes.ts';
import { worthTaking, type ShotTarget, type ShotView } from '../screenshot/targets.ts';
import type { MacroChart } from './chart.ts';

/**
 * The page's screenshot tool (screenshot/editor.ts) on the Macro view. Its panels stand on one canvas, so the chart itself says where they are
 * (chart.ts `parts`); the cycles laid over one another and the course's panel are elements. A picture of the price has the legend in it, whose last line says
 * where the figures are from; a picture without that line gets it at its foot, with the coin and the day.
 */
export interface ShotPage {
  readonly chart: Pick<MacroChart, 'root' | 'parts' | 'bare'>;
  /** What stands in the chart's place while the history is folded; null: it is not. */
  folded(): HTMLElement | null;
  /** The course's panel beside the chart, or null. */
  course(): HTMLElement | null;
  /** The legend's line of sources. */
  readonly note: HTMLElement;
  /** Coin, day and sources in a line: in full, then in short. Empty before there is a history. */
  said(): readonly string[];
}

const boxOf = (node: HTMLElement): Rect => { const r = node.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; };
/** How much of a line may lie outside a picture that still says it (px): the edges of a selection drawn by hand. */
const SLACK = 2;
const holds = (a: Rect, b: Rect): boolean => b.x >= a.x - SLACK && b.y >= a.y - SLACK && b.x + b.w <= a.x + a.w + SLACK && b.y + b.h <= a.y + a.h + SLACK;
const meets = (a: Rect, b: Rect): boolean => Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > SLACK && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > SLACK;

export function macroShot(page: ShotPage): ShotView {
  const { chart } = page, target = (rect: Rect, label: string): ShotTarget[] => worthTaking(rect) ? [{ rect, label }] : [];
  return {
    begin: () => { chart.bare(true); }, end: () => { chart.bare(false); },
    targets: () => {
      const fold = page.folded(), course = page.course(), at = boxOf(chart.root), out = course ? target(boxOf(course), t('Click to take {name}', { name: t('Course') })) : [];
      if (fold) return [...target(boxOf(fold), t('Click to take the chart')), ...out];
      // The chart counts in whole pixels; its box may end on part of one.
      const inPage = (q: Rect): Rect => { const x = at.x + q.x, y = at.y + q.y; return { x, y, w: Math.min(q.w, at.x + at.w - x), h: Math.min(q.h, at.y + at.h - y) }; };
      return [...chart.parts().flatMap(q => target(inPage(q), q.is === 'price' ? t('Click to take the chart') : q.is === 'all' ? t('Click to take the chart with its panels') : t('Click to take {name}', { name: q.name }))), ...out];
    },
    credit: area => {
      const fold = page.folded(); if (!meets(area, boxOf(fold ?? chart.root))) return [];
      const note = boxOf(page.note); return !fold && note.w > 0 && note.h > 0 && holds(area, note) ? [] : page.said();
    },
  };
}
