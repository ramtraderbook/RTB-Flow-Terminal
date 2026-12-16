import { el } from './dom.ts';
import { t } from './i18n.ts';

/**
 * The size of running text on a touch screen: the "?" explanations, wherever they open, and the guide (Karl, 2026-12-15: "a block of text that
 * is very small and there is no way to adjust its size"). The explanations were 11 and 12.5 px there, the desktop's size under a thumb; they now
 * begin at a phone's own reading size, 16 px, and two keys, A− and A+, make the text smaller or larger at once. One size for all of it, kept in
 * this browser. The stylesheet (mobile.css, "Reading text") draws everything from the one variable, under a compact bar only: a desktop's help
 * and guide keep their sizes, and the keys do not show there. A pinch stays the browser's own zoom.
 */
export const TEXT_SIZES: readonly number[] = [14, 16, 18, 20, 23];
export const TEXT_SIZE = 16;
/** Where the size is kept. */
export const TEXT_SIZE_KEY = 'hlm-text-size';

/** The size a saved value stands for: one of the steps, else the size the page begins at. */
export function readTextSize(saved: string | null): number {
  const size = saved !== null && /^\d{1,3}$/.test(saved) ? Number(saved) : NaN;
  return TEXT_SIZES.includes(size) ? size : TEXT_SIZE;
}

/** The step before (-1) or after (1) a size; the first and the last stay where they are. */
export function stepTextSize(size: number, by: -1 | 1): number {
  const at = TEXT_SIZES.indexOf(size);
  return TEXT_SIZES[Math.min(TEXT_SIZES.length - 1, Math.max(0, (at < 0 ? TEXT_SIZES.indexOf(TEXT_SIZE) : at) + by))]!;
}

/** Where a block of text stands: its top edge and its height, in pixels of the window. */
export interface Block { top: number; height: number }

/** The block being read: the first that reaches below the upper edge of what scrolls, or -1 (all of it above the edge). */
export const blockAt = (blocks: readonly Block[], edge: number): number => blocks.findIndex(b => b.height > 0 && b.top + b.height > edge + 1);

/**
 * How far to scroll so that the words at the upper edge stay there when the text changes size: the same part of the block that was being read
 * lies at the edge again, and a block that began below the edge keeps its distance to it.
 */
export function scrollToKeep(before: Block, after: Block, edge: number): number {
  const part = before.height > 0 ? Math.min(1, Math.max(0, (edge - before.top) / before.height)) : 0;
  return after.top + part * after.height - (before.top + part * before.height);
}

/** The blocks of text a reader's place is told by: a help's paragraphs and rows, a panel's other rows, the guide's paragraphs, list items and figures. */
const BLOCKS = '.help-body > :not(.help-rows), .help-inline > :not(.help-rows), .help-rows > *, .panel-body:not(.help-body) > :not(.help-inline), .guide-section > :not(ul, table), .guide-section > ul > li, .guide-section tr';

let current: number | null = null;
/** The size in use, read once. */
export function textSize(): number {
  if (current === null) { let saved: string | null = null; try { saved = window.localStorage.getItem(TEXT_SIZE_KEY); } catch { /* storage unavailable: the size the page begins at */ } current = readTextSize(saved); }
  return current;
}

const show = (): void => { document.documentElement.style.setProperty('--read', `${textSize()}px`); };

/** The key at its end cannot be pressed. Every pair on the page is told, not the one pressed alone: the guide opens over a help sheet that stays. */
function ends(keys: Element): void {
  const at = textSize(), [smaller, larger] = keys.querySelectorAll('button');
  if (smaller) smaller.disabled = at === TEXT_SIZES[0];
  if (larger) larger.disabled = at === TEXT_SIZES[TEXT_SIZES.length - 1];
}

/**
 * The two keys that make the text smaller and larger, for what scrolls in `scroller`. They stand where the text does not (a sheet's foot or its
 * head, the guide's head), so they never move under the finger as it grows, and the words being read stay where they are.
 */
export function textSizeKeys(scroller: HTMLElement): HTMLElement {
  const smaller = el('button', { type: 'button', class: 'less', textContent: 'A−', ariaLabel: t('Smaller text'), tip: t('Smaller text') });
  const larger = el('button', { type: 'button', class: 'greater', textContent: 'A+', ariaLabel: t('Larger text'), tip: t('Larger text') });
  const root = el('div', { class: 'text-size' }, smaller, larger);
  root.setAttribute('role', 'group'); root.setAttribute('aria-label', t('Text size'));
  const take = (by: -1 | 1): void => {
    const next = stepTextSize(textSize(), by);
    if (next === current) return;
    const box = (node: Element): Block => { const r = node.getBoundingClientRect(); return { top: r.top, height: r.height }; };
    const nodes = [...scroller.querySelectorAll(BLOCKS)], edge = scroller.getBoundingClientRect().top, boxes = nodes.map(box), at = blockAt(boxes, edge);
    // The browser's own keeping of the place (Chrome's; Safari has none) is put aside meanwhile, or the two would add up.
    scroller.style.overflowAnchor = 'none';
    current = next; show(); for (const keys of document.querySelectorAll('.text-size')) ends(keys);
    try { window.localStorage.setItem(TEXT_SIZE_KEY, String(next)); } catch { /* storage unavailable: kept for this visit */ }
    // Held at the top, the text stays at its top.
    if (at >= 0 && scroller.scrollTop > 0) scroller.scrollTop += scrollToKeep(boxes[at]!, box(nodes[at]!), edge);
    requestAnimationFrame(() => requestAnimationFrame(() => { scroller.style.overflowAnchor = ''; }));
  };
  smaller.onclick = () => take(-1); larger.onclick = () => take(1);
  show(); ends(root);
  return root;
}
