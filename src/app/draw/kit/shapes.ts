import type { Palette } from '../../theme.ts';
import type { Projection, Pt, Segment } from '../geometry.ts';

/**
 * What a tool of the toolbox is drawn with: lines, filled areas, dots and words, in the plot's pixels. A tool only says where they go; how they
 * look, what a pointer is on and which words give way to others is the same for every tool, here. The words and lines carry whether they count
 * as the tool's own prices or times (`mark`), which is what the count of hits against luck reads (evidence.ts).
 */
export type Ink = 'own' | 'ink' | 'muted' | 'good' | 'bad' | 'accent' | 'paper';
export interface Look { readonly w?: number; readonly dash?: readonly number[]; readonly alpha?: number; readonly ink?: Ink; /** Not what a pointer can take hold of. */ readonly soft?: boolean; readonly mark?: 'price' | 'time' }
export type Shape =
  | { readonly k: 'line'; readonly pts: readonly Pt[]; readonly look: Look }
  | { readonly k: 'fill'; readonly pts: readonly Pt[]; readonly look: Look }
  | { readonly k: 'dot'; readonly x: number; readonly y: number; readonly r: number; readonly hollow: boolean; readonly look: Look }
  | { readonly k: 'text'; readonly x: number; readonly y: number; readonly text: string; readonly align: CanvasTextAlign; readonly size: number; readonly bold: boolean; readonly plate: boolean; /** Gives way to none; others are left out where they would lie on one before them. */ readonly must: boolean; /** Which way it goes past the chart's own words: up (-1) or down. */ readonly away?: -1 | 1; readonly look: Look };

/** Far past any plot, where endless lines are cut. */
export const FAR = 4000;
const finite = (q: Pt): boolean => Number.isFinite(q.x) && Number.isFinite(q.y);

/** The part of a segment inside the plot and a margin round it, or null. */
export function clip(a: Pt, b: Pt, w: number, h: number, pad = 40): Segment | null {
  let s0 = 0, s1 = 1; const dx = b.x - a.x, dy = b.y - a.y;
  for (const [p, q] of [[-dx, a.x + pad], [dx, w + pad - a.x], [-dy, a.y + pad], [dy, h + pad - a.y]] as const) {
    if (p === 0) { if (q < 0) return null; continue; }
    const r = q / p; if (p < 0) { if (r > s1) return null; if (r > s0) s0 = r; } else { if (r < s0) return null; if (r < s1) s1 = r; }
  }
  return { a: { x: a.x + s0 * dx, y: a.y + s0 * dy }, b: { x: a.x + s1 * dx, y: a.y + s1 * dy } };
}

/** The segments a pointer can be on. */
export function strokesOfShapes(shapes: readonly Shape[], w: number, h: number): Segment[] {
  const out: Segment[] = [];
  for (const s of shapes) {
    if (s.k === 'line' && !s.look.soft) { for (let i = 1; i < s.pts.length; i++) { const a = s.pts[i - 1]!, b = s.pts[i]!; if (!finite(a) || !finite(b)) continue; const c = clip(a, b, w, h); if (c) out.push(c); } }
    else if (s.k === 'text' && !s.look.soft && s.must) { const wide = s.text.length * s.size * 0.56, x = s.align === 'right' ? s.x - wide : s.align === 'center' ? s.x - wide / 2 : s.x; out.push({ a: { x, y: s.y }, b: { x: x + wide, y: s.y } }); }
    else if (s.k === 'dot' && !s.look.soft) out.push({ a: { x: s.x, y: s.y }, b: { x: s.x, y: s.y } });
  }
  return out;
}
/** Whether a point lies in one of the filled areas. */
export function insideShapes(q: Pt, shapes: readonly Shape[]): boolean {
  return shapes.some(s => {
    if (s.k !== 'fill' || s.look.soft) return false; let odd = false;
    for (let i = 0, j = s.pts.length - 1; i < s.pts.length; j = i++) { const a = s.pts[i]!, b = s.pts[j]!; if (a.y > q.y !== b.y > q.y && q.x < (b.x - a.x) * (q.y - a.y) / (b.y - a.y) + a.x) odd = !odd; }
    return odd;
  });
}

export const inkOf = (ink: Ink | undefined, own: string, p: Palette): string => ink === 'ink' ? p.text : ink === 'muted' ? p.muted : ink === 'good' ? p.candleUp : ink === 'bad' ? p.candleDown : ink === 'accent' ? p.accent : ink === 'paper' ? p.panel : own;

/**
 * Paint them: areas first, then lines over a halo in the page's own tone, dots, and the words last, each on a small plate. `own` and `width`
 * are the drawing's; a look's own width and dashes win.
 */
export function paintShapes(ctx: CanvasRenderingContext2D, shapes: readonly Shape[], p: Palette, own: string, width: number, dashed: boolean, alpha: number, w: number, h: number, written: Projection['taken'] = []): void {
  ctx.save(); ctx.lineJoin = 'round'; ctx.lineCap = 'butt';
  const path = (pts: readonly Pt[]): boolean => {
    ctx.beginPath(); let up = false, any = false;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1]!, b = pts[i]!; if (!finite(a) || !finite(b)) { up = false; continue; }
      const c = clip(a, b, w, h); if (!c) { up = false; continue; }
      if (!up || c.a.x !== a.x || c.a.y !== a.y) ctx.moveTo(c.a.x, c.a.y); ctx.lineTo(c.b.x, c.b.y); up = c.b.x === b.x && c.b.y === b.y; any = true;
    }
    return any;
  };
  const near = (v: number, most: number): number => Math.max(-FAR, Math.min(most + FAR, v));
  for (const s of shapes) if (s.k === 'fill') {
    ctx.globalAlpha = alpha * (s.look.alpha ?? 0.08); ctx.fillStyle = inkOf(s.look.ink, own, p); ctx.beginPath(); let first = true;
    for (const q of s.pts) { if (!finite(q)) continue; if (first) { ctx.moveTo(near(q.x, w), near(q.y, h)); first = false; } else ctx.lineTo(near(q.x, w), near(q.y, h)); } ctx.closePath(); ctx.fill();
  }
  const halo = p.dark ? 'rgba(0,0,0,0.55)' : 'rgba(255,255,255,0.75)';
  for (const s of shapes) if (s.k === 'line') {
    const at = alpha * (s.look.alpha ?? 1), wide = s.look.w ?? width; if (!path(s.pts)) continue;
    ctx.setLineDash([]); if (at > 0.45) { ctx.globalAlpha = at * 0.8; ctx.strokeStyle = halo; ctx.lineWidth = wide + 2.4; ctx.stroke(); }
    ctx.globalAlpha = at; ctx.strokeStyle = inkOf(s.look.ink, own, p); ctx.lineWidth = wide; ctx.setLineDash(s.look.dash ? [...s.look.dash] : dashed ? [6, 4] : []); ctx.stroke();
  }
  ctx.setLineDash([]);
  for (const s of shapes) if (s.k === 'dot') {
    if (s.x < -20 || s.x > w + 20 || s.y < -20 || s.y > h + 20) continue;
    ctx.globalAlpha = alpha * (s.look.alpha ?? 1); const ink = inkOf(s.look.ink, own, p); ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, 2 * Math.PI);
    if (s.hollow) { ctx.fillStyle = p.bg; ctx.fill(); ctx.strokeStyle = ink; ctx.lineWidth = 1.6; ctx.stroke(); } else { ctx.fillStyle = ink; ctx.fill(); }
  }
  type Box = { x0: number; x1: number; y0: number; y1: number }; const taken: Box[] = [], on = (o: Readonly<Box>, b: Box): boolean => o.x0 < b.x1 && o.x1 > b.x0 && o.y0 < b.y1 && o.y1 > b.y0; ctx.textBaseline = 'middle';
  for (const must of [true, false]) for (const s of shapes) {
    if (s.k !== 'text' || s.must !== must || !s.text || s.y < -10 || s.y > h + 10) continue;
    ctx.font = `${s.bold ? '600 ' : ''}${s.size}px ui-sans-serif, system-ui, sans-serif`; const lines = s.text.split('\n'), wide = Math.max(...lines.map(l => ctx.measureText(l).width)), tall = lines.length * (s.size + 4);
    let x = s.align === 'left' ? s.x : s.align === 'right' ? s.x - wide : s.x - wide / 2; if (x + wide < -4 || x > w + 4) continue;
    const box = { x0: x - 3, x1: x + wide + 3, y0: s.y - tall / 2, y1: s.y + tall / 2 };
    // The chart's own words stay where they are: these go past them, on the side they already stand on.
    const first = written.find(o => on(o, box)); if (first) { const up = s.away ? s.away < 0 : s.y <= (first.y0 + first.y1) / 2, by = up ? first.y0 - 1 - box.y1 : first.y1 + 1 - box.y0; box.y0 += by; box.y1 += by; }
    if (!must && taken.some(o => on(o, box))) continue;
    taken.push(box); const at = alpha * (s.look.alpha ?? 1);
    if (s.plate) { ctx.globalAlpha = 0.8 * at; ctx.fillStyle = p.bg; ctx.fillRect(box.x0, box.y0, box.x1 - box.x0, tall); }
    ctx.globalAlpha = at; ctx.fillStyle = inkOf(s.look.ink, own, p); ctx.textAlign = 'left';
    lines.forEach((l, i) => { const lw = s.align === 'center' ? ctx.measureText(l).width : 0; ctx.fillText(l, s.align === 'center' ? x + (wide - lw) / 2 : x, box.y0 + (s.size + 4) * (i + 0.5) + 0.5); }); x = 0;
  }
  ctx.restore();
}
