import { t } from '../../i18n.ts';
import { deviceLength, pixelRatio } from '../../pixel-ratio.ts';
import type { GuestRoom } from '../chart.ts';
import { FOOT_H } from '../chart.ts';
import { multipleText } from '../dates.ts';
import { caption, ink, ring, words, type Room } from './marks.ts';
import { change, short, usd } from './say.ts';
import type { Truth } from './truth.ts';
import type { Blind, Edges } from './types.ts';

/**
 * A day nobody is told: the year before it in multiples of its own price, and a year of covered paper after it. It is painted over the whole chart, axis and
 * dates too, because any of them would give the day away. The scale is the same for every day, from a twelfth to twenty-four times, so that not even its
 * reach is a hint. Once the edges are set the cover comes off from left to right.
 */
const LOW = 1 / 12, HIGH = 24, GRID = [0.1, 0.2, 0.5, 1, 2, 5, 10, 20];
/** Beside the end of a year that is followed on its own there is room for a name. */
export interface Paper { x(days: number): number; y(multiple: number): number; at(y: number): number; /** Where the covered year begins and ends. */ readonly from: number; readonly to: number }
export function paper(r: Pick<GuestRoom, 'w' | 'h'>, b: Blind): Paper {
  const left = r.w * 0.025, right = b.after ? r.w - 58 : r.w * 0.975, first = b.after ? 0 : -365, x = (d: number): number => left + (right - left) * (d - first) / (365 - first), span = Math.log(HIGH / LOW), y = (m: number): number => r.h * (1 - Math.log(Math.max(1e-3, m) / LOW) / span);
  return { x, y, at: q => LOW * Math.exp((1 - q / r.h) * span), from: x(0), to: x(365) };
}

/** `k`: how much of the year after the day has been uncovered, 0 to 1. */
export function paintBlind(r: Room, box: GuestRoom, b: Blind, k: number): void {
  const { g, p, T } = r, z = paper(box, b), price = T.close(b.day), wide = box.axisX + box.axisW; g.save(); g.fillStyle = p.bg; g.fillRect(0, 0, wide, box.h + FOOT_H + 4);
  // The covered year: paper with a weave, so that it reads as something lying on it.
  const front = z.from + (z.to - z.from) * (b.years ? 1 : b.open ? k : 0); if (front < z.to) cover(r, front, z.to, box.h);
  g.font = '11px ui-sans-serif, system-ui, sans-serif'; g.textBaseline = 'middle'; g.textAlign = 'left';
  for (const m of GRID) { const y = Math.round(z.y(m)) + 0.5; g.strokeStyle = m === 1 ? p.muted : p.line; g.lineWidth = 1; g.globalAlpha = m === 1 ? 1 : 0.8; g.beginPath(); g.moveTo(0, y); g.lineTo(box.w, y); g.stroke(); g.globalAlpha = 1; g.fillStyle = m === 1 ? p.text : p.muted; g.fillText(b.open && k >= 1 ? short$(price * m) : multipleText(m), box.axisX + 6, y); }
  g.strokeStyle = p.line; g.beginPath(); g.moveTo(box.axisX + 0.5, 0); g.lineTo(box.axisX + 0.5, box.h + FOOT_H); g.moveTo(0, box.h + 0.5); g.lineTo(wide, box.h + 0.5); g.stroke();
  const day = Math.round(z.from) + 0.5; g.strokeStyle = p.muted; g.setLineDash([3, 4]); g.beginPath(); g.moveTo(day, 0); g.lineTo(day, box.h); g.stroke(); g.setLineDash([]);
  g.fillStyle = p.muted; g.textAlign = 'center'; const foot = box.h + FOOT_H / 2 + 0.5, told = b.open && k >= 1; if (!b.after) { g.fillText(told ? short(T, b.day - 365) : t('a year before'), Math.max(44, z.x(-365)), foot); } g.fillText(told ? short(T, b.day + 365) : t('a year after'), Math.min(box.w - 40, z.x(365)), foot);
  g.fillStyle = p.text; g.font = '600 11px ui-sans-serif, system-ui, sans-serif'; g.fillText(told ? short(T, b.day) : t('the day'), b.after ? Math.max(30, z.from) : z.from, foot);
  if (b.years) { fan(r, z, b.years, box); }
  g.strokeStyle = p.text; g.lineWidth = 1.8; g.lineJoin = 'round';
  if (!b.after && !b.bare) { g.beginPath(); for (let i = -365; i <= 0; i++) { const y = z.y(T.close(b.day + i) / price); if (i > -365) g.lineTo(z.x(i), y); else g.moveTo(z.x(i), y); } g.stroke(); }
  if (b.bare) caption(r, t('no chart this time'), (z.x(-365) + z.from) / 2, z.y(1) - 16, { align: 'center', muted: true });
  if (b.pale) edges(r, z, b.pale, true); if (b.set) edges(r, z, b.set, false);
  if (b.open && k > 0) after(r, z, b, k, price);
  if (!b.years) { ring(r, z.from, z.y(1), 'plain'); if (!b.open && !b.after) caption(r, t('that day’s price'), z.from - 12, z.y(1) + 14, { align: 'right' }); }
  g.restore();
}
const short$ = (p: number): string => usd(Number(p.toPrecision(2))).slice(1).replace(/^(\d\d+)\.00$/, '$1');

function cover(r: Room, x0: number, x1: number, h: number): void {
  const { g, p } = r; g.save(); g.beginPath(); g.rect(x0, 0, x1 - x0, h); g.clip(); g.globalAlpha = p.dark ? 0.09 : 0.06; g.fillStyle = p.text; g.fillRect(x0, 0, x1 - x0, h); g.globalAlpha = p.dark ? 0.16 : 0.13; g.strokeStyle = p.text; g.lineWidth = 1; g.beginPath(); for (let x = Math.floor((x0 - h) / 9) * 9; x < x1; x += 9) { g.moveTo(x, h); g.lineTo(x + h, 0); } g.stroke(); g.restore();
}
/** Two edges across the year after the day; pale: those of another time. */
export function edges(r: Room, z: Paper, e: Edges, pale: boolean): void {
  const { g, p } = r; g.save(); g.strokeStyle = pale ? p.muted : p.ui; g.lineWidth = pale ? 1.4 : 2; if (pale) g.setLineDash([4, 4]);
  if (!pale) { g.save(); g.globalAlpha = p.dark ? 0.2 : 0.11; g.fillStyle = p.ui; g.fillRect(z.from, z.y(e.hi), z.to - z.from, z.y(e.lo) - z.y(e.hi)); g.restore(); }
  g.beginPath(); for (const m of [e.lo, e.hi]) { if (m <= 0.1001 || m >= 19.99) continue; const y = Math.round(z.y(m)) + 0.5; g.moveTo(z.from, y); g.lineTo(z.to, y); } g.stroke(); g.restore();
}
/** The year after, as far as it has been uncovered: a mark where it first closed outside of the edges, and where it stood lowest and at the end. */
function after(r: Room, z: Paper, b: Blind, k: number, price: number): void {
  const { g, p, T } = r, end = Math.min(365, T.days.n - 1 - b.day), upto = 365 * k, last = Math.min(end, Math.floor(upto)), m = (i: number): number => T.close(b.day + i) / price; g.strokeStyle = p.text; g.lineWidth = 1.8; g.beginPath(); g.moveTo(z.from, z.y(1)); for (let i = 1; i <= last; i++) g.lineTo(z.x(i), z.y(m(i))); g.stroke();
  const e = b.set, outs: number[] = []; if (e) for (const out of [(q: number) => q < e.lo, (q: number) => q > e.hi]) { for (let i = 1; i <= last; i++) if (out(m(i))) { outs.push(i); break; } }
  let low = 1; if (k >= 1) for (let i = 1; i <= end; i++) if (m(i) < m(low)) low = i;
  // The day it left an edge on may be the lowest day of all: one ring and one plate say both.
  for (const i of outs) { if (k >= 1 && i === low) continue; const x = z.x(i), y = z.y(m(i)); ring(r, x, y, 'accent', 6); if (k >= 1) words(r, short(T, b.day + i), x, y, { tone: 'accent', sides: m(i) < 1 ? ['down', 'left', 'right', 'up'] : ['up', 'left', 'right', 'down'], key: `out ${i}`, tie: true }); }
  if (k < 1) return;
  ring(r, z.x(low), z.y(m(low)), 'loss'); words(r, `${short(T, b.day + low)} · ${usd(T.close(b.day + low))} · ${change(m(low) - 1)}`, z.x(low), z.y(m(low)), { tone: 'loss', sides: ['down', 'up'], key: 'lowest', tie: true });
  if (end >= 365) { ring(r, z.x(365), z.y(m(365)), m(365) >= 1 ? 'profit' : 'loss'); words(r, change(m(365) - 1), z.x(365), z.y(m(365)), { tone: m(365) >= 1 ? 'profit' : 'loss', sides: ['up', 'down'], key: 'end', tie: true }); }
}

// ---- the years after many days -----------------------------------------------------------------------------------------------------

/** Hundreds of lines of a year each are drawn once for a size and then laid down as a picture. */
let held: { key: string; canvas: HTMLCanvasElement } | null = null;
function fan(r: Room, z: Paper, years: readonly (readonly number[])[], box: GuestRoom): void {
  const { p, T } = r, k = pixelRatio(), key = `${box.w}|${box.h}|${k}|${p.label}|${years.map(q => `${q[0]}:${q.length}`).join()}`;
  if (held?.key !== key) {
    const canvas = document.createElement('canvas'); canvas.width = deviceLength(0, box.w, k); canvas.height = deviceLength(0, box.h, k); const g = canvas.getContext('2d')!; g.scale(k, k); g.lineWidth = 1; g.strokeStyle = p.text; g.globalAlpha = p.dark ? 0.13 : 0.1;
    for (const days of years) for (const d of days) { const c = T.close(d); g.beginPath(); g.moveTo(z.from, z.y(1)); for (let i = 3; i <= 365; i += 2) g.lineTo(z.x(i), z.y(T.close(d + i) / c)); g.stroke(); } held = { key, canvas };
  }
  r.g.drawImage(held.canvas, 0, 0, box.w, box.h);
  // Each stretch by the day in its middle, named beside the end of its year.
  const names: { words: string; y: number }[] = []; for (const days of years) { const d = days[days.length >> 1]!, c = T.close(d); r.g.save(); r.g.strokeStyle = ink(p, 'plain'); r.g.lineWidth = 1.8; r.g.lineJoin = 'round'; r.g.beginPath(); r.g.moveTo(z.from, z.y(1)); for (let i = 1; i <= 365; i++) r.g.lineTo(z.x(i), z.y(T.close(d + i) / c)); r.g.stroke(); r.g.restore(); const a = T.year(days[0]!), b = T.year(days[days.length - 1]!); names.push({ words: a === b ? String(a) : `${a}/${String(b).slice(2)}`, y: z.y(T.close(d + 365) / c) }); }
  let free = 0; for (const n of names.sort((a, b) => a.y - b.y)) { const y = Math.max(n.y, free); caption(r, n.words, z.to + 7, y); free = y + 14; }
}
export type { Truth };
