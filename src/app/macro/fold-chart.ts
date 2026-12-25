import { t, tn } from '../i18n.ts';
import { el, setHidden } from '../dom.ts';
import { openMenu } from '../menu.ts';
import { deviceLength, pixelRatio, sharpens } from '../pixel-ratio.ts';
import { DAY } from './candles.ts';
import { HALVINGS, cyclesOf, piecesOf, type FoldBy, type Piece } from './fold.ts';
import { priceTicks, withRoom } from './scale.ts';
import { dayWords, macroPrice, multipleText } from './dates.ts';
import type { MacroPage } from './page.ts';

/**
 * Fold: the history cut into its cycles and laid over itself. Every cycle starts at 1 on the left; the one under way is drawn strongest, and the
 * hair line reads all of them at the same age. The pieces of a fold at tops or lows were only known once the fall or the rise was over, and it
 * says so. There are three or four pieces: it is a picture of what has been, not a sample.
 */
const PAST: readonly (readonly [string, string])[] = [['#8f8f8f', '#8a8a8a'], ['#00947a', '#16b898'], ['#c98200', '#e0a21b'], ['#d9488b', '#ee6aa6'], ['#0b8a20', '#27b53d'], ['#6a4ce2', '#9887ef']];
const AXIS = 66, FOOT = 24;

export class FoldChart {
  readonly root = el('div', { class: 'mc-fold', hidden: true });
  #canvas = el('canvas', {}); #head = el('div', { class: 'mc-fold-head' }); #said = el('div', { class: 'mc-fold-said' });
  #pieces: Piece[] = []; #key = ''; #x: number | null = null; #frame = 0; #w = 0; #h = 0;

  constructor(private page: MacroPage) {
    this.root.append(this.#canvas, this.#head, this.#said);
    this.#canvas.addEventListener('pointermove', e => { this.#x = e.clientX - this.#canvas.getBoundingClientRect().left; this.#soon(); });
    this.#canvas.addEventListener('pointerleave', () => { this.#x = null; this.#soon(); });
    if (typeof ResizeObserver === 'function') new ResizeObserver(() => { this.#size(); this.#soon(); }).observe(this.root);
    sharpens({ resize: () => this.#size(), paint: () => this.#paint() });
  }
  /** How far along the width the cycle under way is today. */
  get today(): number { return this.#age; }
  #age = 0.5;
  /** Read the cycles at a share of the width, as a pointer there does; null: at today's age again. */
  readAt(share: number | null): void { this.#x = share === null ? null : share * (this.#w - AXIS - 58); this.#soon(); }
  menu(at: HTMLElement): void {
    const s = this.page.settings.state, btc = this.page.coin === 'BTC';
    openMenu(at, [...(btc ? [{ id: 'halving', label: t('At the halvings'), checked: s.fold === 'halving', tip: t('Known years ahead: this fold uses nothing that came later') }] : []), { id: 'top', label: t('At the great highs'), checked: s.fold === 'top', tip: t('Known only once the price had fallen by 60 %') }, { id: 'low', label: t('At the great lows'), checked: s.fold === 'low', tip: t('Known only once the price made a new high') }, ...(this.values ? [{ id: 'value', label: t('At the Compass’s Value signals'), checked: s.fold === 'value', tip: t('How the price moved after each day the reading entered Value') }] : [])], '', { onPreview: () => {}, onSelect: id => this.page.settings.set({ fold: id as FoldBy }) }, 'left', { title: t('Fold') });
  }

  /** The days of the Value signals, for a member; null where there are none to cut at. */
  get values(): readonly number[] | null { const c = this.page.compass.held, at = c?.marks.filter(m => m.kind === 'value').map(m => c.days.from + m.day * DAY); return at?.length ? at : null; }
  get by(): '' | FoldBy { const f = this.page.settings.state.fold, own = f === 'value' && !this.values ? 'halving' : f; return own === 'halving' && this.page.coin !== 'BTC' ? 'top' : own; }
  refresh(): void {
    const by = this.by, days = this.page.days; setHidden(this.root, !by); this.page.chart.root.classList.toggle('folded', !!by); if (!by || !days.n) return;
    const values = by === 'value' ? this.values! : null, key = `${by}|${values?.length ?? 0}|${days.n}|${days.from}|${days.c[days.n - 1]}`;
    if (key !== this.#key) {
      this.#key = key; const cycles = by === 'halving' || values ? null : cyclesOf(days, 0.6), cuts = values ? values : by === 'halving' ? HALVINGS : (by === 'top' ? cycles!.tops : cycles!.lows).map(d => days.from + d * DAY);
      this.#pieces = piecesOf(days, cuts, (d, first) => first && by === 'top' ? days.h[d]! : first && by === 'low' ? days.l[d]! : days.c[d]!).slice(-6);
    }
    this.#size(); this.#soon();
  }
  #size(): void { const b = this.root.getBoundingClientRect(), r = pixelRatio(); this.#w = b.width; this.#h = b.height; const w = deviceLength(b.left, b.width, r), h = deviceLength(b.top, b.height, r); if (this.#canvas.width !== w || this.#canvas.height !== h) { this.#canvas.width = w; this.#canvas.height = h; } }
  #soon(): void { if (!this.#frame) this.#frame = requestAnimationFrame(() => { this.#frame = 0; this.#paint(); }); }
  #color(i: number): string { const n = this.#pieces.length, p = this.page.palette; return i === n - 1 ? p.text : PAST[(n - 2 - i) % PAST.length]![p.dark ? 1 : 0]; }

  #paint(): void {
    if (this.root.hidden || !this.#w) return;
    const g = this.#canvas.getContext('2d')!, r = this.#canvas.width / this.#w, p = this.page.palette, w = this.#w, h = this.#h, days = this.page.days, by = this.by, pieces = this.#pieces;
    g.setTransform(r, 0, 0, r, 0, 0); g.fillStyle = p.bg; g.fillRect(0, 0, w, h);
    if (!pieces.length) { g.fillStyle = p.muted; g.font = '12px ui-sans-serif, system-ui, sans-serif'; g.textAlign = 'center'; g.fillText(t('This coin has no full cycle to lay over another yet.'), w / 2, h / 2); return; }
    const pw = w - AXIS, ph = h - FOOT, now = pieces[pieces.length - 1]!, most = Math.max(...pieces.map(q => q.n), 400), span = by === 'halving' ? Math.max(1500, now.n) : most * 1.02;
    let lo = Infinity, hi = -Infinity; for (const q of pieces) for (const v of q.k) { if (v < lo) lo = v; if (v > hi) hi = v; }
    this.#age = Math.min(1, (now.n - 1) / span); const x = (d: number): number => d / span * (pw - 58), d = this.#x === null ? now.n - 1 : Math.max(0, Math.min(Math.floor(span), Math.round(this.#x / (pw - 58) * span))); this.#say(d, days.from);
    // On a phone the words over and under the lines take most of its width, so the lines get the room between them.
    const narrow = w < 620, above = narrow ? this.#head.offsetHeight + 14 : 0, low = ph - (narrow ? this.#said.offsetHeight + 6 : 0);
    const room = withRoom(lo, hi, 'log', narrow ? 0.03 : 0.1, 0.06), y = (v: number): number => low - (Math.log(v) - Math.log(room.p0)) / (Math.log(room.p1) - Math.log(room.p0)) * (low - above);
    g.font = '11px ui-sans-serif, system-ui, sans-serif'; g.textBaseline = 'middle'; g.lineWidth = 1;
    for (const v of priceTicks(room.p0, room.p1, low - above, 'log')) { const at = Math.round(y(v)) + 0.5; g.strokeStyle = p.line; g.globalAlpha = v === 1 ? 1 : 0.6; g.beginPath(); g.moveTo(0, at); g.lineTo(pw, at); g.stroke(); g.globalAlpha = 1; g.fillStyle = v === 1 ? p.text : p.muted; g.textAlign = 'left'; g.fillText(multipleText(v), pw + 6, at); }
    // As many months from one line to the next as its words need.
    const months = [6, 12, 24].find(m => x(m * 30.4375) >= 62) ?? 48;
    g.textAlign = 'center'; for (let m = 0; m * 30.4375 <= span; m += months) { const at = Math.round(x(m * 30.4375)) + 0.5; g.strokeStyle = p.line; g.globalAlpha = 0.6; g.beginPath(); g.moveTo(at, above); g.lineTo(at, ph); g.stroke(); g.globalAlpha = 1; g.fillStyle = p.muted; if (m) g.fillText(m % 12 ? tn(m, '{n} month', '{n} months') : tn(m / 12, '{n} year', '{n} years'), at, h - FOOT / 2); }
    const labels: { y: number; text: string; color: string; x: number }[] = [];
    pieces.forEach((q, i) => {
      const last = q === now; g.strokeStyle = this.#color(i); g.lineWidth = last ? 2.6 : 1.4; g.globalAlpha = last ? 1 : 0.85; g.lineJoin = 'round'; g.beginPath(); const step = Math.max(1, Math.floor(q.n / (pw * 1.5)));
      for (let d = 0; d < q.n; d += step) { const at = x(d); if (d) g.lineTo(at, y(q.k[d]!)); else g.moveTo(at, y(q.k[d]!)); } g.lineTo(x(q.n - 1), y(q.k[q.n - 1]!)); g.stroke(); g.globalAlpha = 1;
      const end = Math.min(q.n - 1, Math.floor(span)); labels.push({ y: y(q.k[end]!), text: String(q.year), color: this.#color(i), x: x(end) + 6 });
    });
    labels.sort((a, b) => a.y - b.y); for (let i = 1; i < labels.length; i++) if (Math.abs(labels[i]!.x - labels[i - 1]!.x) < 40 && labels[i]!.y - labels[i - 1]!.y < 14) labels[i]!.y = labels[i - 1]!.y + 14;
    g.textAlign = 'left'; g.font = '600 12px ui-sans-serif, system-ui, sans-serif'; for (const l of labels) { g.fillStyle = l.color; g.fillText(l.text, l.x, l.y); }
    const at = Math.round(x(d)) + 0.5;
    g.strokeStyle = p.muted; g.setLineDash([3, 3]); g.lineWidth = 1; g.beginPath(); g.moveTo(at, above); g.lineTo(at, low); g.stroke(); g.setLineDash([]);
    pieces.forEach((q, i) => { if (d < q.n) { g.fillStyle = p.bg; g.strokeStyle = this.#color(i); g.lineWidth = 2; g.beginPath(); g.arc(at, y(q.k[d]!), q === now ? 4.5 : 3.5, 0, 2 * Math.PI); g.fill(); g.stroke(); } });
  }
  #say(d: number, from: number): void {
    const by = this.by, time = tn(d, '{n} day', '{n} days'), head = by === 'halving' ? t('{time} after the halving', { time }) : by === 'value' ? t('{time} after the Value signal', { time }) : by === 'top' ? t('{time} after the high', { time }) : t('{time} after the low', { time });
    this.#head.replaceChildren(el('b', { textContent: head }), ...[...this.#pieces].reverse().map(q => { const i = this.#pieces.indexOf(q), chip = el('span', { class: 'mc-fold-chip' }, el('i', { class: 'mc-key' }), el('b', { textContent: String(q.year) }), el('span', { textContent: d < q.n ? `${multipleText(q.k[d]!)} · ${macroPrice(this.page.days.c[q.from + d]!)} · ${dayWords(from + (q.from + d) * DAY)}` : q.now ? t('not there yet') : t('ended after {n} days', { n: q.n }) })); chip.style.setProperty('--key', this.#color(i)); return chip; }));
    const said = by === 'halving' ? t('Each cycle starts at 1 on the day of its halving, a day known long before.') : by === 'value' ? t('Each stretch starts at 1 on the day of a Value signal. Signals before {day} were worked out later, using rules from that day.', { day: dayWords(this.page.compass.held?.file.rulesSince ?? 0) }) : t('Each stretch starts at 1. Its start was only known months later: read it as a picture of the past, not as a clock.'); if (this.#said.textContent !== said) this.#said.textContent = said;
  }
}
