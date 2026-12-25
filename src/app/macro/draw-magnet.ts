import { t } from '../i18n.ts';
import { el } from '../dom.ts';
import { heading, note, openPanel, segmented, switchRow, type Panel } from '../ui.ts';
import { magnetWord } from '../draw/bar.ts';
import { MAGNET_MODES, MAGNET_PX, type MagnetMode } from '../draw/magnet.ts';
import type { Projection } from '../draw/geometry.ts';
import { DAY } from './candles.ts';
import type { MacroDraw } from './draw.ts';
import { catchOn, pullAt, standing, type Catches, type MacroTarget, type Scene } from './magnet.ts';
import { pixelRatio } from '../pixel-ratio.ts';

/**
 * The magnet's panel. Its picture is the magnet itself at work on this coin's last years: a pointer travels along the chart and is caught by what
 * the switches under it let it catch, so what a strength or a switch does is seen while it is set.
 */
const ROOM = { w: 336, h: 132 };

export function magnetPanel(d: MacroDraw, at: HTMLElement): Panel {
  const { page } = d, canvas = el('canvas', { class: 'mc-magnet-art', role: 'img', ariaLabel: t('The magnet on this coin’s recent years: the pointer moves along the chart and is caught by the turns') }), still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let frame = 0, held: MacroTarget | null = null; const start = performance.now();
  const tick = (now: number): void => { if (!canvas.isConnected) { frame = 0; return; } held = paintArt(canvas, d, still ? 0.62 : ((now - start) / 14_000) % 1, held); if (!still) frame = requestAnimationFrame(tick); };
  const build = (_tools: HTMLElement, body: HTMLElement): void => {
    const s = page.settings.state, set = (patch: Partial<Catches>): void => { page.settings.set({ catches: { ...page.settings.state.catches, ...patch } }); panel.render(build); }, row = (k: keyof Catches, name: string, says: string): HTMLElement => switchRow(name, says, page.settings.state.catches[k], on => set({ [k]: on }));
    body.append(canvas, segmented(MAGNET_MODES.map(m => [m, magnetWord(m)] as [string, string]), s.draw.magnet, v => { page.settings.set({ draw: { ...page.settings.state.draw, magnet: v as MagnetMode } }); panel.render(build); }),
      heading(t('What it catches')), row('turns', t('Highs and lows that mattered'), t('The taller a turn is on screen, the further it pulls')), ...(page.coin === 'BTC' ? [row('cost', t('Prices where many coins last moved'), t('The strong rows of Coins’ cost, when it is on the chart'))] : []),
      row('third', t('A line through a third turn'), t('Once a line has its first point, angles that pass through another high or low')), row('drawings', t('Your drawings'), t('Their points, their lines and where two of them cross')), row('lines', t('Indicator lines'), t('Those drawn over the price')),
      heading(t('New lines are straight in')), segmented([['growth', t('Growth')], ['dollars', t('Dollars')]], s.ruler, v => { page.settings.set({ ruler: v as 'growth' | 'dollars' }); panel.render(build); }), note(t('A line drawn on the logarithmic scale stays a line of steady growth on every chart, including the Live view.')), page.inGuide('macro-tools'));
    if (!frame) { if (still) requestAnimationFrame(tick); else frame = requestAnimationFrame(tick); }
  };
  let first: [HTMLElement, HTMLElement] | null = null; const panel: Panel = openPanel(at, { title: t('Magnet'), width: 368 }, (a, b) => { first = [a, b]; }); if (first) build(...first as [HTMLElement, HTMLElement]); d.beside(panel, at); return panel;
}

/** One frame: the last two and a half years by week, the turns as wide as they pull, and the pointer at `u` of its way along the highs and lows. */
function paintArt(canvas: HTMLCanvasElement, d: MacroDraw, u: number, held: MacroTarget | null): MacroTarget | null {
  const { page } = d, days = page.days, p = page.palette, s = page.settings.state, r = pixelRatio(), { w, h } = ROOM; if (canvas.width !== Math.round(w * r)) { canvas.width = Math.round(w * r); canvas.height = Math.round(h * r); canvas.style.width = `${w}px`; canvas.style.height = `${h}px`; }
  const ctx = canvas.getContext('2d')!; ctx.setTransform(r, 0, 0, r, 0, 0); ctx.fillStyle = p.bg; ctx.fillRect(0, 0, w, h); if (days.n < 60) return null;
  const n = Math.min(days.n, 900), a = days.n - n; let lo = Infinity, hi = 0; for (let i = a; i < days.n; i++) { lo = Math.min(lo, days.l[i]!); hi = Math.max(hi, days.h[i]!); } const top = Math.log(hi) + 0.12, foot = Math.log(lo) - 0.12, t0 = days.from + a * DAY, t1 = days.from + days.n * DAY;
  const pr: Projection = { w, h, x: q => (q - t0) / (t1 - t0) * w, t: x => t0 + x / w * (t1 - t0), y: q => (top - Math.log(q)) / (top - foot) * h, p: y => Math.exp(top - y / h * (top - foot)) };
  ctx.lineWidth = 1; for (let i = a; i < days.n; i += 7) { const b = Math.min(days.n, i + 7); let l = Infinity, u1 = 0; for (let k = i; k < b; k++) { l = Math.min(l, days.l[k]!); u1 = Math.max(u1, days.h[k]!); } const x = pr.x(days.from + (i + 3.5) * DAY), o = days.o[i]!, c = days.c[b - 1]!; ctx.fillStyle = page.chart.bodyInk(c >= o); ctx.fillRect(x - 0.4, pr.y(u1), 0.8, pr.y(l) - pr.y(u1)); ctx.fillRect(x - 1, pr.y(Math.max(o, c)), 2, Math.max(1, pr.y(Math.min(o, c)) - pr.y(Math.max(o, c)))); }
  const scene: Scene = { days, turns: page.turnsFrom(0.05), pr, cost: null, marks: () => [], from: null, level: false, halvings: false, bar: at => { const i = Math.floor((at - days.from) / DAY); return i < a || i >= days.n ? null : { a: Math.max(a, i - 3), b: Math.min(days.n - 1, i + 3) }; } }, mode = s.draw.magnet, base = mode === 'off' ? 0 : MAGNET_PX[mode].mouse * 0.8;
  if (base && s.catches.turns) { ctx.strokeStyle = p.text; for (const v of standing(scene, 14)) { ctx.globalAlpha = 0.35; ctx.setLineDash([2, 3]); ctx.beginPath(); ctx.arc(v.x, v.y, base * pullAt(pr, v.q), 0, 2 * Math.PI); ctx.stroke(); ctx.setLineDash([]); } ctx.globalAlpha = 1; }
  // The way there and back: over the highs one way, under the lows the other.
  const over = u < 0.5, k = over ? u * 2 : 2 - u * 2, x = 14 + k * (w - 28), i = Math.max(a, Math.min(days.n - 1, Math.floor((pr.t(x) - days.from) / DAY))), b0 = Math.max(a, i - 16), b1 = Math.min(days.n - 1, i + 16); let edge = 0; for (let q = b0; q <= b1; q++) edge += over ? pr.y(days.h[q]!) : pr.y(days.l[q]!); const q = { x, y: Math.max(6, Math.min(h - 6, edge / (b1 - b0 + 1) + (over ? -7 : 7) + 4 * Math.sin(u * 60))) };
  const got = mode === 'off' ? null : catchOn(q, mode, false, 'both', held, scene, { ...s.catches, cost: false }), to = got ?? q;
  if (got) { ctx.strokeStyle = p.muted; ctx.beginPath(); ctx.moveTo(q.x, q.y); ctx.lineTo(got.x, got.y); ctx.stroke(); ctx.strokeStyle = p.accent; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(got.x, got.y, 5.5, 0, 2 * Math.PI); ctx.stroke(); ctx.fillStyle = p.accent; ctx.beginPath(); ctx.arc(got.x, got.y, 2, 0, 2 * Math.PI); ctx.fill(); }
  ctx.strokeStyle = p.text; ctx.lineWidth = 1.3; ctx.beginPath(); ctx.moveTo(q.x - 5, q.y); ctx.lineTo(q.x + 5, q.y); ctx.moveTo(q.x, q.y - 5); ctx.lineTo(q.x, q.y + 5); ctx.stroke();
  if (got) { ctx.font = '600 11px ui-sans-serif, system-ui, sans-serif'; const wide = ctx.measureText(got.title).width + 8, tx = Math.max(2, Math.min(w - wide - 2, to.x - wide / 2)), ty = over ? Math.max(2, to.y - 24) : Math.min(h - 17, to.y + 9); ctx.globalAlpha = 0.92; ctx.fillStyle = p.panel; ctx.fillRect(tx, ty, wide, 15); ctx.globalAlpha = 1; ctx.fillStyle = p.text; ctx.textBaseline = 'middle'; ctx.fillText(got.title, tx + 4, ty + 8); }
  return got;
}
