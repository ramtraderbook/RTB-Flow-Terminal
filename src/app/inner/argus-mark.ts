import { JOINED_W, MARK_H, MARK_W, type Mark } from './argus-state.ts';

/** One mark of a warning about (x, y): filled, hollow or half filled, with a little of the panel's colour around it, so that it stands clear of what the chart draws at its foot. */
export function paintMark(ctx: CanvasRenderingContext2D, x: number, y: number, form: Mark['form'], joined: boolean, ink: string, ground: string): void {
  const w = joined ? JOINED_W : MARK_W, h = MARK_H, pill = (grow: number): void => { ctx.beginPath(); ctx.roundRect(x - w / 2 - grow, y - h / 2 - grow, w + 2 * grow, h + 2 * grow, h / 2 + grow); };
  pill(1); ctx.fillStyle = ground; ctx.fill(); pill(-0.5); ctx.strokeStyle = ink; ctx.lineWidth = 1; ctx.stroke(); if (form === 'hollow') return;
  ctx.save(); pill(0); ctx.clip(); ctx.fillStyle = ink; ctx.fillRect(x - w / 2, y - h / 2, form === 'full' ? w : w / 2, h); ctx.restore();
}
