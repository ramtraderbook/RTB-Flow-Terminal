import { t } from '../i18n.ts';
import { inside, type Rect } from './shapes.ts';

/** A part of the page that can be taken whole: where it stands in the window, and what the tool says while it is pointed at. */
export interface ShotTarget { readonly rect: Rect; readonly label: string }

/**
 * What the screenshot tool asks of a view that is not the live one. The live view's panes are elements and are found on the page (`liveTargets`);
 * another view may draw several panels on one canvas, and says itself where they are.
 */
export interface ShotView {
  /** The tool opens: whatever belongs to the hand on the chart, not to the chart, goes off it until `end`. */
  begin(): void;
  end(): void;
  /** What can be taken, as the page stands now. */
  targets(): ShotTarget[];
  /**
   * Where the figures in an area of the page are from, the fullest words first, for a picture that would go without them; empty where there are
   * none in it, or where the line that says so is in the picture anyhow.
   */
  credit(area: Rect): readonly string[];
}

const PANES = (): readonly (readonly [string, string])[] => [['.pane.heat', t('Click to take the chart')], ['.pane.depth', t('Click to take Depth')], ['.pane.oi', t('Click to take Open interest')], ['.pane.delta', t('Click to take Delta')], ['.pane.ls', t('Click to take Long/Short')], ['.pane.lt', t('Click to take the Liquidity Tracker')], ['.pane.bars', t('Click to take Bar stats')], ['.pane.ladder', t('Click to take the order book')], ['.pane.cvd', t('Click to take the flow column')]];

/** The live view's panes that can be taken whole: those named here, then any other pane (one added later is never left out, as Delta and L/S were). */
export function liveTargets(page: Pick<Document, 'querySelector' | 'querySelectorAll'> = document): ShotTarget[] {
  const out: ShotTarget[] = [], named = new Set<Element>();
  const take = (node: HTMLElement, label: string): void => {
    // A pane covered by a maximized one (layout.ts #setMax) is not one that can be taken: what shows there is the maximized pane.
    named.add(node); if (node.hidden || (node.closest('.has-max') !== null && !node.classList.contains('maxed'))) return;
    const r = node.getBoundingClientRect(), rect = { x: r.left, y: r.top, w: r.width, h: r.height };
    if (worthTaking(rect)) out.push({ rect, label });
  };
  for (const [selector, label] of PANES()) { const node = page.querySelector<HTMLElement>(selector); if (node) take(node, label); }
  for (const node of page.querySelectorAll<HTMLElement>('.pane')) if (!named.has(node)) take(node, t('Click to take this pane'));
  return out;
}

/** Large enough to be pointed at and to be a picture. */
export const worthTaking = (r: Rect): boolean => r.w > 40 && r.h > 20;

/** The smallest of them that holds a point. */
export function targetUnder(targets: readonly ShotTarget[], p: { x: number; y: number }): ShotTarget | null {
  let best: ShotTarget | null = null;
  for (const q of targets) if (inside(q.rect, p) && (!best || q.rect.w * q.rect.h < best.rect.w * best.rect.h)) best = q;
  return best;
}
