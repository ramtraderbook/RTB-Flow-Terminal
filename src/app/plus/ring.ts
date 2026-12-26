import { el } from '../dom.ts';

/**
 * A ring round a place on the page for a moment, so the eye finds what a press just opened (plus/doors.ts): twice, as a panel rings where it lands (ui.ts
 * `placeNear`). It takes no finger, keeps to its place while the page moves under it, and goes by itself or with the next press.
 */
export interface RingBox { readonly left: number; readonly top: number; readonly width: number; readonly height: number }
/** How long it waits for its place to be there (a strip comes with its file, a view with its movement), and how long it then stays (ms). */
export const RING_WAITS = 5_000, RING_STAYS = 2_800;
/** What is left of a place inside the window, its edge in sight all round; null where that is too small to ring. */
export function ringRoom(box: RingBox | null | undefined, w: number, h: number): RingBox | null {
  if (!box) return null; const left = Math.max(3, box.left), top = Math.max(3, box.top), right = Math.min(w - 3, box.left + box.width), foot = Math.min(h - 3, box.top + box.height);
  return right - left >= 12 && foot - top >= 12 ? { left, top, width: right - left, height: foot - top } : null;
}

let drop: (() => void) | null = null;
export function ringAt(find: () => RingBox | null | undefined): void {
  drop?.(); const ring = el('i', { class: 'here-ring', ariaHidden: 'true' }), asked = performance.now(); let since = 0, frame = 0;
  const stop = drop = (): void => { cancelAnimationFrame(frame); ring.remove(); document.removeEventListener('pointerdown', stop, true); if (drop === stop) drop = null; };
  const tick = (now: number): void => {
    const box = ringRoom(find(), window.innerWidth, window.innerHeight);
    if (box) { if (!since) { since = now; document.body.append(ring); } for (const side of ['left', 'top', 'width', 'height'] as const) ring.style[side] = `${box[side].toFixed(1)}px`; }
    if (since ? now - since > RING_STAYS || !box : now - asked > RING_WAITS) stop(); else frame = requestAnimationFrame(tick);
  };
  document.addEventListener('pointerdown', stop, true); frame = requestAnimationFrame(tick);
}
