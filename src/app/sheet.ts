import { el } from './dom.ts';
import { compactBar, onLayoutMode } from './device.ts';
import { t } from './i18n.ts';

/**
 * A bottom sheet for a phone: slides up over the page, dims what is behind it, and goes away on the scrim, the close button, Escape,
 * a downward swipe on its header, or a change to the desktop arrangement. It is an ordinary fixed element rather than a modal dialog, so
 * the floating panels and menus the controls inside it open (which live in the same stacking context, one level above) appear on top
 * of it instead of underneath, and the tooltip box still floats over both.
 */
export interface Sheet {
  readonly root: HTMLElement;
  readonly body: HTMLElement;
  close(): void;
}

const DRAG_CLOSE_PX = 72;
/** Fallbacks slightly longer than `.sheet` (`260 ms`) and compact `.panel`/`.menu` (`240 ms`) entrance transitions, in case an animation event is skipped. */
const SHEET_SETTLE_MS = 320;
const POPUP_SETTLE_MS = 280;

const reducedMotion = (): boolean =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Whether another bottom sheet or non-studio floating panel sits underneath `root` (a stacked sheet stays solid matte). */
function hasLowerSheet(root: HTMLElement): boolean {
  for (const node of document.querySelectorAll('.sheet, .panel')) {
    if (node === root || !(node instanceof HTMLElement) || node.hidden) continue;
    if (node.classList.contains('look-studio') || node.classList.contains('ls-inline-panel') || node.closest('.look-studio')) continue;
    return true;
  }
  return false;
}

/**
 * Whether `root` is a settled, unstacked compact bottom sheet whose top 4 px border should read live Waves glass unobstructed
 * by its scrim (excluded while moving, stacked over another sheet, mid-slider peek, inside Design Studio, full-screen Liq, or Classic/Text frames).
 */
export function sheetGlassScrimActive(root: HTMLElement, compact: boolean = compactBar()): boolean {
  if (!compact || !root.isConnected || root.hidden) return false;
  const ds = document.documentElement.dataset;
  if (ds.material !== 'glass' || ds.frame === 'bevel' || ds.frame === 'textmode' || ds.full !== undefined) return false;
  if (root.classList.contains('sheet-moving') || root.classList.contains('sheet-stacked')) return false;
  if (root.classList.contains('look-studio') || root.classList.contains('ls-inline-panel') || root.classList.contains('ls-inline-menu')) return false;
  if (root.classList.contains('sheet') && !root.classList.contains('in')) return false;
  if (root.querySelector('.sliding') !== null) return false;
  return true;
}

/**
 * Simple non-self-intersecting viewport polygon that leaves the scrim painted above and beside a bottom sheet while exposing the
 * sheet's own box (including its top 4 px border) to `.ui-glass` beneath. Rounded top corners are approximated with two chords
 * lying inside the corner arc so no un-dimmed sliver leaks outside onto the chart.
 */
export function glassScrimPolygon(rect: { left: number; top: number; right: number; width: number; height: number }, radius: number): string {
  if (!(rect.width > 0) || !(rect.height > 0)) return '';
  const fmt = (n: number): string => `${Math.round(n * 10) / 10}px`;
  const l = Math.max(0, rect.left), top = Math.max(0, rect.top), r = Math.max(l, rect.right);
  const rad = Math.min(Math.max(0, radius), rect.width / 2, rect.height / 2);
  if (rad >= 1) {
    const q = rad * 0.293;
    return `polygon(0 0, 100% 0, 100% 100%, ${fmt(r)} 100%, ${fmt(r)} ${fmt(top + rad)}, ${fmt(r - q)} ${fmt(top + q)}, ${fmt(r - rad)} ${fmt(top)}, ${fmt(l + rad)} ${fmt(top)}, ${fmt(l + q)} ${fmt(top + q)}, ${fmt(l)} ${fmt(top + rad)}, ${fmt(l)} 100%, 0 100%)`;
  }
  return `polygon(0 0, 100% 0, 100% 100%, ${fmt(r)} 100%, ${fmt(r)} ${fmt(top)}, ${fmt(l)} ${fmt(top)}, ${fmt(l)} 100%, 0 100%)`;
}

function syncGlassScrim(scrim: HTMLElement, root: HTMLElement): void {
  if (!sheetGlassScrimActive(root)) {
    if (scrim.style.clipPath) scrim.style.clipPath = '';
    return;
  }
  const rect = root.getBoundingClientRect();
  const radius = typeof getComputedStyle === 'function' ? parseFloat(getComputedStyle(root).borderTopLeftRadius) || 0 : 0;
  const poly = glassScrimPolygon(rect, radius);
  if (scrim.style.clipPath !== poly) scrim.style.clipPath = poly;
}

/** Observe layout and theme-attribute changes that shift or enable a sheet's glass scrim cutout, with zero per-frame work. */
function watchGlassScrim(scrim: HTMLElement, root: HTMLElement): () => void {
  const update = (): void => syncGlassScrim(scrim, root);
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(update) : null;
  ro?.observe(root);
  const mo = typeof MutationObserver === 'function' ? new MutationObserver(update) : null;
  mo?.observe(document.documentElement, { attributes: true, attributeFilter: ['data-material', 'data-frame', 'data-full', 'data-bar'] });
  const body = root.classList.contains('sheet') ? root.querySelector('.sheet-body') : null;
  if (body) mo?.observe(body, { attributes: true, attributeFilter: ['class'] });
  window.addEventListener?.('resize', update);
  return () => {
    ro?.disconnect();
    mo?.disconnect();
    window.removeEventListener?.('resize', update);
  };
}

/**
 * A dim layer under a floating panel or menu on a phone (and nothing on a desktop, where a press elsewhere closes it). A tap on it
 * calls `close` on the click, not the press, so the tap's own click cannot land on whatever it covered.
 */
export function scrimFor(root: HTMLElement, z: number, close: () => void): { sync(): void; remove(): void } {
  const scrim = el('div', { class: 'sheet-scrim in light' });
  scrim.style.zIndex = String(z);
  scrim.addEventListener('click', close);
  let stopWatch: (() => void) | null = null;
  let settleTimer = 0;

  const finishMove = (): void => {
    if (settleTimer) { clearTimeout(settleTimer); settleTimer = 0; }
    root.removeEventListener('animationend', onAnimEnd);
    root.classList.remove('sheet-moving');
    syncGlassScrim(scrim, root);
  };
  const onAnimEnd = (event: AnimationEvent): void => {
    if (event.target === root) finishMove();
  };
  const teardown = (): void => {
    if (settleTimer) { clearTimeout(settleTimer); settleTimer = 0; }
    root.removeEventListener('animationend', onAnimEnd);
    stopWatch?.(); stopWatch = null;
    root.classList.remove('sheet-moving', 'sheet-stacked');
    if (scrim.style.clipPath) scrim.style.clipPath = '';
    scrim.remove();
  };

  return {
    sync() {
      if (!compactBar()) { teardown(); return; }
      const fresh = !scrim.isConnected;
      if (fresh) root.before(scrim);
      const stacked = hasLowerSheet(root);
      root.classList.toggle('sheet-stacked', stacked);
      if (!stopWatch) stopWatch = watchGlassScrim(scrim, root);
      if (fresh) {
        if (stacked || reducedMotion()) {
          root.classList.remove('sheet-moving');
          requestAnimationFrame(() => { if (scrim.isConnected) syncGlassScrim(scrim, root); });
        } else {
          root.classList.add('sheet-moving');
          if (scrim.style.clipPath) scrim.style.clipPath = '';
          root.addEventListener('animationend', onAnimEnd);
          settleTimer = window.setTimeout(finishMove, POPUP_SETTLE_MS);
        }
      } else {
        syncGlassScrim(scrim, root);
      }
    },
    remove: teardown,
  };
}
let current: Sheet | null = null;
export const openedSheet = (): Sheet | null => current;
export const closeSheet = (): void => current?.close();

export function openSheet(title: string, build: (body: HTMLElement) => void, onClose?: () => void): Sheet {
  current?.close();
  const scrim = el('div', { class: 'sheet-scrim' });
  const closeButton = el('button', { type: 'button', class: 'sheet-x', ariaLabel: t('Close') });
  const head = el('div', { class: 'sheet-head' }, el('span', { class: 'sheet-grab' }), el('h3', { textContent: title }), closeButton);
  const body = el('div', { class: 'sheet-body' });
  const root = el('div', { class: 'sheet', role: 'dialog' }, head, body);
  root.setAttribute('aria-label', title);
  const reduced = reducedMotion();
  if (!reduced) root.classList.add('sheet-moving');
  build(body);
  document.body.append(scrim, root);

  let closed = false;
  let settleTimer = 0;
  const finishMove = (): void => {
    if (settleTimer) { clearTimeout(settleTimer); settleTimer = 0; }
    root.removeEventListener('transitionend', onTransEnd);
    if (closed) return;
    root.classList.remove('sheet-moving');
    syncGlassScrim(scrim, root);
  };
  const onTransEnd = (event: TransitionEvent): void => {
    if (event.target === root && (!event.propertyName || event.propertyName === 'transform')) finishMove();
  };
  const awaitSettle = (): void => {
    if (settleTimer) { clearTimeout(settleTimer); settleTimer = 0; }
    root.removeEventListener('transitionend', onTransEnd);
    if (reducedMotion()) {
      root.classList.remove('sheet-moving');
      syncGlassScrim(scrim, root);
      return;
    }
    root.classList.add('sheet-moving');
    if (scrim.style.clipPath) scrim.style.clipPath = '';
    root.addEventListener('transitionend', onTransEnd);
    settleTimer = window.setTimeout(finishMove, SHEET_SETTLE_MS);
  };
  const stopWatch = watchGlassScrim(scrim, root);

  // Let the first frame paint at the resting offset so the slide has somewhere to start from.
  requestAnimationFrame(() => {
    if (closed) return;
    root.classList.add('in'); scrim.classList.add('in');
    awaitSettle();
  });

  const onKey = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape') return;
    // A panel, menu, or Design Studio modal opened from inside the sheet handles its own Escape first.
    if (document.querySelector('.panel, .menu, dialog[open], .look-studio-host')) return;
    // Used here: what listens later (the drawing tools' Esc) leaves it alone.
    event.preventDefault();
    sheet.close();
  };
  const stopMode = onLayoutMode(() => { if (!compactBar()) sheet.close(); });
  const sheet: Sheet = {
    root, body,
    close() {
      if (current !== sheet) return;
      closed = true;
      current = null;
      if (settleTimer) { clearTimeout(settleTimer); settleTimer = 0; }
      root.removeEventListener('transitionend', onTransEnd);
      stopWatch();
      document.removeEventListener('keydown', onKey, true); stopMode();
      root.remove(); scrim.remove();
      onClose?.();
    },
  };
  closeButton.onclick = () => sheet.close();
  // On the click, not the press: removing the scrim on the press would let the tap's own click land on whatever is under it.
  scrim.addEventListener('click', () => sheet.close());
  document.addEventListener('keydown', onKey, true);

  // Swipe down on the header to dismiss; the sheet follows the finger and springs back when released early.
  let startY = 0, dragging = false;
  head.addEventListener('pointerdown', event => {
    if (event.target === closeButton) return;
    dragging = true; startY = event.clientY; head.setPointerCapture(event.pointerId); root.style.transition = 'none';
    if (settleTimer) { clearTimeout(settleTimer); settleTimer = 0; }
    root.removeEventListener('transitionend', onTransEnd);
    root.classList.add('sheet-moving');
    if (scrim.style.clipPath) scrim.style.clipPath = '';
  });
  head.addEventListener('pointermove', event => {
    if (!dragging) return;
    root.style.transform = `translateY(${Math.max(0, event.clientY - startY)}px)`;
  });
  const release = (event: PointerEvent): void => {
    if (!dragging) return;
    dragging = false; root.style.transition = '';
    const moved = event.clientY - startY;
    root.style.transform = '';
    if (moved > DRAG_CLOSE_PX) { sheet.close(); return; }
    if (moved > 0 && !reducedMotion()) awaitSettle();
    else { root.classList.remove('sheet-moving'); syncGlassScrim(scrim, root); }
  };
  head.addEventListener('pointerup', release); head.addEventListener('pointercancel', release);
  current = sheet;
  return sheet;
}
