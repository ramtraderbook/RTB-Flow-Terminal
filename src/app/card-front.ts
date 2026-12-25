/**
 * The cards the map paints (what stands under the pointer, a cell's card, the next hour's) in front of the buttons that lie on it. The cards are
 * drawn on a canvas, which the buttons are stacked over, so a card that reached one was covered by it (Karl, 2026-12-24: it "needs to always be in
 * the foreground"). While a card lies over a button the button is cut away under it: the card is seen whole, and a tap there reaches the card.
 */
export interface Rect { readonly x: number; readonly y: number; readonly w: number; readonly h: number }

const meet = (a: Rect, b: Rect): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
/** What is left of `a` outside `b`, as up to four rectangles. */
function without(a: Rect, b: Rect): Rect[] {
  if (!meet(a, b)) return [a];
  const x0 = Math.max(a.x, b.x), x1 = Math.min(a.x + a.w, b.x + b.w), y0 = Math.max(a.y, b.y), y1 = Math.min(a.y + a.h, b.y + b.h);
  return [
    { x: a.x, y: a.y, w: a.w, h: y0 - a.y }, { x: a.x, y: y1, w: a.w, h: a.y + a.h - y1 },
    { x: a.x, y: y0, w: x0 - a.x, h: y1 - y0 }, { x: x1, y: y0, w: a.x + a.w - x1, h: y1 - y0 },
  ].filter(r => r.w > 0 && r.h > 0);
}
/** The same ground as `rects` with none lying over another: a hole cut twice would be filled again (the even-odd rule). */
export function apart(rects: readonly Rect[]): Rect[] {
  const out: Rect[] = [];
  for (const rect of rects) out.push(...out.reduce<Rect[]>((left, held) => left.flatMap(r => without(r, held)), [rect]));
  return out;
}

/** How far round itself a cut element keeps what it draws: its shadow, and what a box without a size of its own holds. */
const ROUND = 4000;
/** The clip of an element of this size at (x, y) with `holes` cut out of it, all in the page's px; null where none of them reaches it. */
export function cutOut(el: Rect, holes: readonly Rect[]): string | null {
  const over = holes.filter(h => meet(h, el)); if (!over.length) return null;
  const px = (v: number): string => `${Math.round(v * 10) / 10}px`, at = (x: number, y: number): string => `${px(x)} ${px(y)}`;
  const start = at(-ROUND, -ROUND), points = [start, at(el.w + ROUND, -ROUND), at(el.w + ROUND, el.h + ROUND), at(-ROUND, el.h + ROUND), start];
  for (const h of over) { const x = h.x - el.x, y = h.y - el.y, first = at(x, y); points.push(first, at(x + h.w, y), at(x + h.w, y + h.h), at(x, y + h.h), first, start); }
  return `polygon(evenodd, ${points.join(', ')})`;
}

/** The layer whose cards are being drawn, and where they landed on it, in its own (device) pixels. */
let open: { ctx: CanvasRenderingContext2D; cards: Rect[] } | null = null;
/** A card's surface was painted at (x, y): said by whatever paints one (infobox.ts `paintInfoSurface`). */
export function cardPainted(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void {
  if (!open || open.ctx !== ctx) return;
  const m = ctx.getTransform(); open.cards.push({ x: m.a * x + m.e, y: m.d * y + m.f, w: m.a * w, h: m.d * h });
}

/** What a cut element has cut out of it, in the page's px, for the picture of the page (screenshot/capture.ts). */
const cuts = new WeakMap<Element, readonly Rect[]>();
export const cutsOf = (el: Element): readonly Rect[] | null => cuts.get(el) ?? null;

/** The cards of one canvas layer of `root` against the elements stacked over it. */
export class CardFront {
  #cut = new Set<HTMLElement>();
  constructor(private readonly root: HTMLElement, private readonly canvas: HTMLCanvasElement) {}

  /** Paint the layer; the cards painted meanwhile are then in front of what lies on it. */
  paint(ctx: CanvasRenderingContext2D, dpr: number, draw: () => void): void {
    const cards: Rect[] = []; open = { ctx, cards };
    try { draw(); } finally { open = null; }
    if (!cards.length && !this.#cut.size) return;
    const cut = new Set<HTMLElement>();
    if (cards.length) {
      const at = this.canvas.getBoundingClientRect(), holes = apart(cards.map(c => ({ x: at.left + c.x / dpr, y: at.top + c.y / dpr, w: c.w / dpr, h: c.h / dpr })));
      for (const el of this.root.children) {
        // A menu or an editor somebody opened stands over the cards.
        if (!(el instanceof HTMLElement) || el instanceof HTMLCanvasElement || el.hidden || el.matches('.popover, dialog, .draw-editor')) continue;
        const r = el.getBoundingClientRect(), clip = cutOut({ x: r.left, y: r.top, w: r.width, h: r.height }, holes); if (!clip) continue;
        cut.add(el); cuts.set(el, holes);
        if (el.style.clipPath !== clip) el.style.clipPath = clip;
      }
    }
    for (const el of this.#cut) if (!cut.has(el)) { el.style.clipPath = ''; cuts.delete(el); }
    this.#cut = cut;
  }
}
