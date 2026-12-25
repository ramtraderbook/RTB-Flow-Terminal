import { t, tc } from '../../i18n.ts';
import { FOOT_H, type GuestRoom } from '../chart.ts';
import { axisPrice } from '../dates.ts';
import { caption, chime, disc, fill, ink, ring, words as plate, type Room } from './marks.ts';
import { change, times as fold, usd } from './say.ts';
import { LONG, SHORT } from './truth.ts';
import type { Scene } from './types.ts';

/**
 * Weeks nobody lived through: a price made up for a question, as a line from 100 on, and under it a bar for each week's step. It lies over the whole chart, axis and
 * dates too, since none of them has anything to do with it.
 */
export function paintMade(r: Room, box: GuestRoom, { closes, words }: NonNullable<Scene['made']>): void {
  const { g, p } = r, wide = box.axisX + box.axisW, n = closes.length - 1, steps = closes.slice(1).map((v, i) => v / closes[i]! - 1), top = 54, mid = box.h * 0.56, zero = box.h * 0.88, x = (k: number): number => box.w * (0.05 + 0.9 * k / n);
  const lo = Math.min(...closes), hi = Math.max(...closes), y = (v: number): number => mid - (mid - top) * (v - lo) / (hi - lo), most = Math.max(...steps.map(Math.abs)), tall = (s: number): number => (zero - box.h * 0.68) * s / most;
  g.save(); g.fillStyle = p.bg; g.fillRect(0, 0, wide, box.h + FOOT_H + 4); g.strokeStyle = p.line; g.lineWidth = 1; g.beginPath(); for (const at of [y(lo), y(hi), zero, zero - tall(most)]) { g.moveTo(0, Math.round(at) + 0.5); g.lineTo(box.w, Math.round(at) + 0.5); } g.moveTo(box.axisX + 0.5, 0); g.lineTo(box.axisX + 0.5, box.h); g.moveTo(0, box.h + 0.5); g.lineTo(wide, box.h + 0.5); g.stroke();
  g.font = '11px ui-sans-serif, system-ui, sans-serif'; g.textBaseline = 'middle'; g.textAlign = 'left'; g.fillStyle = p.muted; for (const v of [lo, hi]) g.fillText(String(Math.round(v)), box.axisX + 6, y(v)); g.fillText(change(most), box.axisX + 6, zero - tall(most)); g.fillText('0 %', box.axisX + 6, zero);
  const each = (x(1) - x(0)) * 0.6; steps.forEach((s, i) => { g.fillStyle = fill(p, s < 0 ? 'loss' : 'profit'); g.fillRect((x(i) + x(i + 1)) / 2 - each / 2, Math.min(zero, zero - tall(s)), each, Math.abs(tall(s))); });
  g.strokeStyle = p.text; g.lineWidth = 1.8; g.lineJoin = 'round'; g.beginPath(); closes.forEach((v, k) => { if (k) g.lineTo(x(k), y(v)); else g.moveTo(x(k), y(v)); }); g.stroke(); g.fillStyle = p.text; closes.forEach((v, k) => { g.beginPath(); g.arc(x(k), y(v), 2.6, 0, 2 * Math.PI); g.fill(); });
  g.fillStyle = p.muted; g.textAlign = 'center'; for (const k of [1, n]) g.fillText(t('week {n}', { n: k }), (x(k - 1) + x(k)) / 2, box.h + FOOT_H / 2 + 0.5); caption(r, words, 10, 18, { muted: true }); caption(r, t('each week’s step'), 10, box.h * 0.68 - 13, { muted: true }); g.restore();
}

/**
 * Ten coins nobody ever had, each as high as the price on its sticker, and the price the last of them went for as a line. How far a coin stands under it is what it counts
 * for beyond its sticker, and only an outline: nobody has paid it.
 */
export function paintTen(r: Room, box: GuestRoom, { stickers, last, told }: NonNullable<Scene['ten']>): void {
  const { g, p } = r, wide = box.axisX + box.axisW, top = Math.max(86, box.h * 0.2), foot = box.h - 26, y = (v: number): number => foot - (foot - top) * v / Math.max(last, ...stickers), each = box.w * 0.92 / stickers.length, x = (i: number): number => box.w * 0.04 + each * (i + 0.5), bar = Math.min(38, each * 0.6), dollars = (v: number): string => usd(v).replace(/\.00$/, ''), sum = stickers.reduce((n, v) => n + v, 0);
  g.save(); g.fillStyle = p.bg; g.fillRect(0, 0, wide, box.h + FOOT_H + 4); g.strokeStyle = p.line; g.lineWidth = 1; g.beginPath(); for (const v of [0, last / 2]) { g.moveTo(0, Math.round(y(v)) + 0.5); g.lineTo(box.w, Math.round(y(v)) + 0.5); } g.moveTo(box.axisX + 0.5, 0); g.lineTo(box.axisX + 0.5, box.h); g.stroke();
  g.font = '11px ui-sans-serif, system-ui, sans-serif'; g.textBaseline = 'middle'; g.textAlign = 'left'; g.fillStyle = p.muted; for (const v of [0, last / 2, last]) g.fillText(dollars(v), box.axisX + 6, y(v));
  stickers.forEach((v, i) => {
    g.globalAlpha = 0.45; g.fillStyle = p.muted; g.fillRect(x(i) - bar / 2, y(v), bar, foot - y(v)); g.globalAlpha = 1; if (told && v < last) { g.strokeStyle = ink(p, 'profit'); g.lineWidth = 1.4; g.setLineDash([4, 3]); g.strokeRect(x(i) - bar / 2 + 0.7, y(last), bar - 1.4, y(v) - y(last)); g.setLineDash([]); }
    disc(g, p, x(i), y(v), Math.min(9, each * 0.28), false); caption(r, dollars(v), x(i), foot + 13, { align: 'center' });
  });
  g.strokeStyle = p.ui; g.lineWidth = 1.8; g.beginPath(); g.moveTo(0, Math.round(y(last)) + 0.5); g.lineTo(box.w, Math.round(y(last)) + 0.5); g.stroke(); caption(r, t('the last price: {price}', { price: dollars(last) }), 10, y(last) - 11, { tone: 'accent' });
  caption(r, t('ten made-up coins and their stickers'), 10, 16, { muted: true }); if (told) { caption(r, t('at the last price: {sum}', { sum: dollars(last * stickers.length) }), 10, 36, { tone: 'accent' }); caption(r, t('by their stickers: {sum}', { sum: dollars(sum) }), 10, 53); } g.restore();
}

/**
 * Ten machines that share the new coins, each a bar as high as what a coin costs its owner, the dearest last, and the price across them, or what a coin is to cost. With every
 * one that is switched off the others get more coins for the same power, so their bars come down; where each of them began stays as an outline. `off` may lie between two numbers.
 */
export function paintMiners(r: Room, box: GuestRoom, { costs, price, goal }: NonNullable<Scene['miners']>, off: number): void {
  const { g, p } = r, wide = box.axisX + box.axisW, all = costs.length, left = all - off, line = price ?? goal, most = Math.max(line ?? 0, ...costs), top = Math.max(74, box.h * 0.2), foot = box.h - 26, y = (v: number): number => foot - (foot - top) * v / most, each = box.w * 0.94 / all, x = (i: number): number => box.w * 0.03 + each * (i + 0.5), bar = Math.min(46, each * 0.68), brief = (v: number): string => axisPrice(each < 38 ? Math.round(v / 1e3) * 1e3 : v);
  g.save(); g.fillStyle = p.bg; g.fillRect(0, 0, wide, box.h + FOOT_H + 4); g.strokeStyle = p.line; g.lineWidth = 1; g.beginPath(); for (let v = 0; v <= most; v += 20_000) { g.moveTo(0, Math.round(y(v)) + 0.5); g.lineTo(box.w, Math.round(y(v)) + 0.5); } g.moveTo(box.axisX + 0.5, 0); g.lineTo(box.axisX + 0.5, box.h); g.stroke();
  g.font = '11px ui-sans-serif, system-ui, sans-serif'; g.textBaseline = 'middle'; g.textAlign = 'left'; g.fillStyle = p.muted; for (let v = 0; v <= most; v += 20_000) g.fillText(axisPrice(v), box.axisX + 6, y(v));
  costs.forEach((own, i) => {
    const runs = Math.max(0, Math.min(1, left - i)), now = own * left / all, x0 = x(i) - bar / 2; if (off > 0) { g.globalAlpha = 0.75; g.strokeStyle = p.muted; g.lineWidth = 1.2; g.setLineDash([3, 3]); g.strokeRect(x0 + 0.6, y(own) + 0.6, bar - 1.2, foot - y(own) - 0.6); g.setLineDash([]); }
    // What a coin costs over its price is a loss, and wears the colour of one.
    if (runs > 0) { g.globalAlpha = 0.5 * runs; g.fillStyle = p.muted; g.fillRect(x0, y(now), bar, foot - y(now)); if (price !== undefined && now > price) { g.globalAlpha = 0.9 * runs; g.fillStyle = fill(p, 'loss'); g.fillRect(x0, y(now), bar, y(price) - y(now)); } }
    g.globalAlpha = 1; caption(r, runs > 0.5 ? brief(now) : tc('off', 'a machine'), x(i), foot + 13, { align: 'center', muted: runs <= 0.5 });
  });
  if (line !== undefined) { g.strokeStyle = p.ui; g.lineWidth = 1.8; g.setLineDash(price === undefined ? [6, 5] : []); g.beginPath(); g.moveTo(0, Math.round(y(line)) + 0.5); g.lineTo(box.w, Math.round(y(line)) + 0.5); g.stroke(); g.setLineDash([]); plate(r, price === undefined ? t('half as much: {price}', { price: usd(line) }) : t('the price: {price}', { price: usd(line) }), 10, y(line), { tone: 'accent', off: 7, sides: ['up', 'down'], key: 'line' }); }
  caption(r, t('ten made-up machines, and what a coin costs each'), 10, 16, { muted: true }); caption(r, t('{n} of 10 running', { n: Math.ceil(left - 0.5) }), 10, 36); g.restore();
}

/**
 * A year of a price nobody ever paid: it climbs by the same share every day. The average of its last few days follows close behind, that of many days far behind, so
 * it depends on the pace alone which lies on top, the one or twice the other.
 */
export function paintClimb(r: Room, box: GuestRoom, { times, short, long }: NonNullable<Scene['climb']>): void {
  const { g, p } = r, wide = box.axisX + box.axisW, pace = Math.log(times) / 365, mean = (n: number): number => pace ? (1 - Math.exp(-pace * n)) / (n * (1 - Math.exp(-pace))) : 1, top = 78, foot = box.h - 30, hi = 260, lo = 1.6;
  const x = (day: number): number => box.w * (0.03 + 0.94 * day / 365), y = (v: number): number => foot - (foot - top) * Math.log(v / lo) / Math.log(hi / lo), at = (day: number): number => 100 * Math.exp(pace * (day - 365)), rings = mean(short) > 2 * mean(long);
  g.save(); g.fillStyle = p.bg; g.fillRect(0, 0, wide, box.h + FOOT_H + 4); g.strokeStyle = p.line; g.lineWidth = 1; g.beginPath(); for (const v of [2, 5, 10, 20, 50, 100, 200]) { g.moveTo(0, Math.round(y(v)) + 0.5); g.lineTo(box.w, Math.round(y(v)) + 0.5); } g.moveTo(box.axisX + 0.5, 0); g.lineTo(box.axisX + 0.5, box.h); g.moveTo(0, box.h + 0.5); g.lineTo(wide, box.h + 0.5); g.stroke();
  g.font = '11px ui-sans-serif, system-ui, sans-serif'; g.textBaseline = 'middle'; g.textAlign = 'left'; g.fillStyle = p.muted; for (const v of [2, 5, 10, 20, 50, 100, 200]) g.fillText(String(v), box.axisX + 6, y(v));
  for (const [share, color, width] of [[1, p.text, 1.8], [2 * mean(long), p.muted, 2.4], [mean(short), ink(p, 'accent'), 2.4]] as const) { g.strokeStyle = color; g.lineWidth = width; g.beginPath(); g.moveTo(x(0), y(at(0) * share)); g.lineTo(x(365), y(at(365) * share)); g.stroke(); }
  g.fillStyle = p.muted; g.textAlign = 'center'; g.fillText(t('a year'), box.w / 2, box.h + FOOT_H / 2 + 0.5); caption(r, t('a made-up price, {times} times as high after a year', { times: fold(times) }), 10, 16, { muted: true });
  // The upper one of the two has its name over it, the lower one under it.
  for (const [share, name, tone, up, day] of [[2 * mean(long), t('twice the average of {n} days', { n: long }), 'plain', !rings, 110], [mean(short), t('average of {n} days', { n: short }), 'accent', rings, 235]] as const) plate(r, name, x(day), y(at(day) * share), { tone, off: 7, sides: [up ? 'up' : 'down'], rings: 1, key: `climb ${tone} ${up}` });
  if (rings) { g.fillStyle = ink(p, 'accent'); chime(g, x(365) - 24, y(100) - 62, 2.6); caption(r, t('it rings'), x(365) - 24, y(100) - 24, { align: 'center', tone: 'accent' }); } g.restore();
}

/** Every pair of two lengths as a point on a field, the short one across it and the long one up it. What is lit is worked out from the closes (truth.ts); what was lit before stays as a shadow. */
export function paintField(r: Room, box: GuestRoom, { lit, mine, known }: NonNullable<Scene['field']>): void {
  const { g, p, T } = r, wide = box.axisX + box.axisW, top = 44, foot = box.h - 12, left = 12, right = box.w - 12, cols = (SHORT.max - SHORT.min) / SHORT.step + 1, rows = (LONG.max - LONG.min) / LONG.step + 1, w = (right - left) / cols, h = (foot - top) / rows;
  const x = (a: number): number => left + ((a - SHORT.min) / SHORT.step + 0.5) * w, y = (b: number): number => foot - ((b - LONG.min) / LONG.step + 0.5) * h;
  g.save(); g.fillStyle = p.bg; g.fillRect(0, 0, wide, box.h + FOOT_H + 4); g.fillStyle = p.panel; g.fillRect(left, top, right - left, foot - top); g.strokeStyle = p.line; g.lineWidth = 1; g.strokeRect(left + 0.5, top + 0.5, right - left - 1, foot - top - 1); g.beginPath(); for (const a of [50, 100, 150]) { g.moveTo(Math.round(x(a)) + 0.5, top); g.lineTo(Math.round(x(a)) + 0.5, foot); } for (const b of [300, 400, 500, 600]) { g.moveTo(left, Math.round(y(b)) + 0.5); g.lineTo(right, Math.round(y(b)) + 0.5); } g.moveTo(box.axisX + 0.5, 0); g.lineTo(box.axisX + 0.5, box.h); g.stroke();
  if (lit !== 'none') for (const q of T.field) { const x0 = Math.round(x(q.a) - w / 2), y0 = Math.round(y(q.b) - h / 2); g.globalAlpha = lit === 'fits' || q.next ? 0.9 : 0.22; g.fillStyle = ink(p, 'accent'); g.fillRect(x0, y0, Math.round(x(q.a) + w / 2) - x0, Math.round(y(q.b) + h / 2) - y0); } g.globalAlpha = 1;
  g.font = '11px ui-sans-serif, system-ui, sans-serif'; g.textBaseline = 'middle'; g.textAlign = 'left'; g.fillStyle = p.muted; for (const b of [200, 300, 400, 500, 600, 700]) g.fillText(String(b), box.axisX + 6, Math.max(8, Math.min(box.h - 6, y(b)))); g.textAlign = 'center'; for (const a of [50, 100, 150, 200]) g.fillText(String(a), x(a), box.h + FOOT_H / 2 + 0.5);
  caption(r, t('long average, in days ↑'), 10, 16, { muted: true }); caption(r, t('short average, in days →'), box.w - 10, 30, { muted: true, align: 'right' });
  for (const [pair, name, tone] of [...(known ? [[[111, 350], t('111 and 350 days'), 'plain'] as const] : []), ...(mine ? [[mine, t('yours: {a} and {b} days', { a: mine[0], b: mine[1] }), 'accent'] as const] : [])]) { ring(r, x(pair[0]), y(pair[1]), tone, 6); plate(r, name, x(pair[0]), y(pair[1]), { tone, off: 14, sides: ['down', 'right', 'left', 'up'], key: `pair ${name}`, tie: true }); } g.restore();
}
