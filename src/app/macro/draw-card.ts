import { t, tc, tn } from '../i18n.ts';
import { el, setHidden } from '../dom.ts';
import { compactBar } from '../device.ts';
import { copyText } from '../clipboard.ts';
import { toast } from '../toast.ts';
import { colorName, iconButton, pictureOf, type GlyphName } from '../draw/bar.ts';
import { lone } from '../ui/lone.ts';
import { alertEnded, canAlert } from '../draw/alerts.ts';
import { DRAW_COLORS, DRAW_WIDTHS, MAX_TEXT, exportText, versionOf, type DrawOpts, type Drawing } from '../draw/model.ts';
import { handlesOf, strokesOf } from '../draw/geometry.ts';
import { colorOf } from '../draw/paint.ts';
import { entryFor, toolOf } from '../draw/kit/all.ts';
import { long } from '../draw/kit/context.ts';
import type { Evidence } from '../draw/kit/evidence.ts';
import { cardOf } from '../draw/kit/own.ts';
import type { Opt } from '../draw/kit/tool.ts';
import { DAY, dayAt } from './candles.ts';
import { dayWords } from './dates.ts';
import type { MacroDraw } from './draw.ts';

/**
 * The card of the drawing selected: what it says about the market, first as a picture (how often the market met it since, on a scale that shows
 * what a line put anywhere else would have met), then in figures; under them what can be set, its look and what can be done with it. It takes the
 * emptiest corner of the chart, goes where it is dragged, and folds to its title.
 */
const MORE = '<path d="M5 8.5l7 7 7-7"/>', LESS = '<path d="M5 15.5l7-7 7 7"/>', TEXT = '<path d="M5 5h14M12 5v14M9 19h6"/>', CLOSE = '<path d="M6 6l12 12M18 6L6 18"/>';
type Verdict = 'more' | 'same' | 'less' | 'few';
export const verdictOf = (e: Evidence): Verdict => (e.kind === 'price' ? e.turns < 4 : e.of < 3) ? 'few' : e.at > e.high ? 'more' : e.at < e.low ? 'less' : 'same';

export class DrawCard {
  readonly root = el('div', { class: 'draw-editor mc-dcard', hidden: true, role: 'dialog', ariaLabel: t('The drawing selected') });
  #built = ''; #sync: ((d: Drawing) => void)[] = []; #folded = false; #size = { w: 268, h: 300 };
  /** Where a hand has put it (a share of the plot), or where it was put for this drawing. */
  #mine: { x: number; y: number } | null = null; #spot: { x: number; y: number } | null = null; #placed = '';
  #luck = el('div', { class: 'mc-luck' }); #figures = el('dl', { class: 'mc-figures' }); #said = ''; #timer = 0;

  constructor(private d: MacroDraw) {
    if (typeof ResizeObserver === 'function') new ResizeObserver(() => { this.#size = { w: this.root.offsetWidth || 268, h: this.root.offsetHeight || 300 }; this.#placed = ''; this.place(); }).observe(this.root);
    long.done = () => this.#later(0); this.#drag();
  }

  /** Out of the way for now: another panel stands where it is. */
  aside = false;
  /** The drawing it is about: rebuilt when another is selected, updated in place otherwise, so a field being typed in keeps its place. */
  sync(): void {
    const { draw } = this.d, x = draw.get(draw.selected), show = x !== null && !x.hidden && !draw.tool && !this.aside && this.d.page.chart.flat === 0, key = show ? `${x!.id}|${x!.kind}|${compactBar()}` : '';
    if (key !== this.#built) { this.#built = key; this.#said = ''; this.#spot = null; this.#placed = ''; this.root.replaceChildren(); this.#sync = []; if (show) { this.#build(x!); this.#size = { w: 268, h: 300 }; } }
    setHidden(this.root, !show); if (!show) return; this.root.classList.toggle('phone', compactBar()); this.root.classList.toggle('folded', this.#folded); for (const f of this.#sync) f(x!);
    this.#fill(x!); if (draw.dragging) this.#later(120); this.place();
  }
  #later(ms: number): void { window.clearTimeout(this.#timer); this.#timer = window.setTimeout(() => { const x = this.d.draw.get(this.d.draw.selected); if (x && !this.root.hidden) { this.#said = ''; this.#fill(x); } }, ms); }

  // ---- what it says ----------------------------------------------------------------------------------------------------------------

  #fill(x: Drawing): void {
    const { d } = this, { page } = d, moving = d.draw.dragging, key = `${x.points.map(q => `${q.t},${q.p}`).join()}|${JSON.stringify(x.opts ?? 0)}|${x.extendLeft}${x.extendRight}|${page.days.n}|${page.day}|${d.evidence?.of === x}`; if (key === this.#said || (moving && this.#said)) return; this.#said = key;
    const rows = cardOf(x, page.chart.projection, d.env); this.#figures.replaceChildren(...rows.flatMap(f => [el('dt', {}, ...(f.lamp ? [el('i', { class: `mc-lamp ${f.lamp}` })] : []), f.label), el('dd', { textContent: f.text })])); setHidden(this.#figures, !rows.length);
    if (d.evidence?.of === x) { const e = d.evidence.is; setHidden(this.#luck, !e); if (e) this.#luck.replaceChildren(...this.#count(x, e)); } else if (!this.#luck.childElementCount) setHidden(this.#luck, true);
  }
  /** Its hits on a scale from none up, with the stretch most lines drawn elsewhere reach, and the same in words. */
  #count(x: Drawing, e: Evidence): HTMLElement[] {
    const v = verdictOf(e), top = Math.max(e.at, e.high, 3) * 1.12, share = (n: number): string => `${(100 * n / top).toFixed(1)}%`, track = el('div', { class: `mc-track ${v}` }, el('i', { class: 'mc-chance' }), el('i', { class: 'mc-hit' }), el('b', { textContent: String(e.at) }), el('small', { textContent: t('by chance {a}–{b}', { a: e.low, b: e.high }) }));
    track.style.setProperty('--at', share(e.at)); track.style.setProperty('--low', share(Math.max(0, e.low - 0.25))); track.style.setProperty('--high', share(e.high + 0.25)); track.style.setProperty('--mid', share((e.low + e.high) / 2));
    const said = e.kind === 'price' ? tn(e.turns, 'Touched {at} of {n} turn since', 'Touched {at} of {n} turns since', { at: e.at }) : tn(e.of, 'Of its {n} day since, {at} fell on a turn', 'Of its {n} days since, {at} fell on a turn', { at: e.at });
    const judged = { more: t('more than the same drawing placed elsewhere'), same: t('no more than the same drawing placed elsewhere'), less: t('fewer than the same drawing placed elsewhere'), few: t('too few to tell') }[v];
    const out = [track, el('p', { class: 'mc-luck-said' }, el('i', { class: `mc-lamp ${v === 'more' ? 'ok' : v === 'less' ? 'no' : 'near'}` }), el('span', { textContent: `${said}: ${judged}.` }))];
    // What came after it was drawn is the only part nobody knew when drawing it.
    const days = this.d.page.days, made = dayAt(days, x.created) + 1; if (made > e.from && made < days.n - 1 && x.created > days.from) { const since = this.d.env.turns.filter(q => q.day >= made && q.size >= 0.1).length, hit = e.hits.filter(q => q.day >= made).length; if (since) out.push(el('p', { class: 'mc-luck-since', textContent: tn(since, 'Since you drew it on {day}: {hit} of {n} turn', 'Since you drew it on {day}: {hit} of {n} turns', { day: dayWords(x.created), hit }) })); }
    return out;
  }

  // ---- what can be set -------------------------------------------------------------------------------------------------------------

  #build(first: Drawing): void {
    const { draw, page } = this.d, id = first.id, e = entryFor(first), tool = toolOf(first.tool), set = (patch: Partial<Drawing>): void => draw.update(id, patch), now = (): Drawing | null => draw.get(id), off = (x: Drawing): boolean => x.locked || draw.readOnly;
    const pic = e ? pictureOf(e.glyph) : pictureOf(CLOSE), name = el('b', { textContent: e?.name() ?? t('Tool not available on this page') }), about = el('p', { class: 'mc-dcard-says', textContent: e?.says() ?? '', hidden: true });
    const help = el('button', { type: 'button', class: 'help', textContent: '?', ariaLabel: t('What this shows'), tip: t('What this shows') }); help.onclick = () => { setHidden(about, !about.hidden); help.classList.toggle('open', !about.hidden); };
    const fold = el('button', { type: 'button', class: 'draw-icon mc-fold-key', ariaLabel: tc('Fold', 'a card'), tip: t('Show only the name, or all of it') }); this.#sync.push(() => { lone(fold, this.#folded ? MORE : LESS, 13); }); fold.onclick = () => { this.#folded = !this.#folded; this.sync(); };
    const close = el('button', { type: 'button', class: 'draw-icon', ariaLabel: t('Close'), tip: t('Close card (Esc)') }); lone(close, CLOSE, 13); close.onclick = () => { draw.selected = null; this.d.sync(); page.chart.invalidate(); };
    this.#sync.push(x => { pic.style.color = colorOf(x.style.color, page.palette); });
    const toggle = (icon: GlyphName, label: string, tip: string, read: (x: Drawing) => boolean, write: (x: Drawing, on: boolean) => Partial<Drawing>, lockable = true): HTMLButtonElement => { const b = iconButton(icon, label, tip); b.onclick = () => { const x = now(); if (x) set(write(x, !read(x))); }; this.#sync.push(x => { b.classList.toggle('on', read(x)); b.setAttribute('aria-pressed', String(read(x))); b.disabled = lockable ? off(x) : draw.readOnly; }); return b; };

    const opts = tool?.opts ? el('div', { class: 'mc-opts' }, ...Object.entries(tool.opts).map(([k, o]) => this.#option(k, o, () => now()?.opts ?? {}, v => { const x = now(); if (x) set({ opts: { ...x.opts, [k]: v } }); }))) : null;
    const colors = el('div', { class: 'draw-swatches', role: 'group', ariaLabel: t('Colour') }, ...DRAW_COLORS.map(c => { const b = el('button', { type: 'button', class: 'draw-swatch', ariaLabel: colorName(c), tip: colorName(c) }); b.onclick = () => { const x = now(); if (x) set({ style: { ...x.style, color: c } }); }; this.#sync.push(x => { b.classList.toggle('on', x.style.color === c); b.setAttribute('aria-pressed', String(x.style.color === c)); b.style.setProperty('--swatch', colorOf(c, page.palette)); b.disabled = off(x); }); return b; }));
    const widths = el('div', { class: 'seg draw-widths', role: 'group', ariaLabel: t('Line width') }, ...DRAW_WIDTHS.map(w => { const b = el('button', { type: 'button', textContent: String(w), ariaLabel: t('Line width {n} px', { n: String(w) }), tip: t('Line width {n} px', { n: String(w) }) }); b.onclick = () => { const x = now(); if (x) set({ style: { ...x.style, width: w } }); }; this.#sync.push(x => { b.classList.toggle('on', x.style.width === w); b.disabled = off(x); }); return b; }));
    const look: HTMLElement[] = [];
    if (first.kind === 'position') { const flip = iconButton('flip', t('Flip'), t('Turn it the other way: a long becomes a short, its stop and target as far from the entry on the other side')); flip.onclick = () => draw.flip(id); this.#sync.push(x => { flip.disabled = off(x); }); look.push(flip); }
    else { look.push(colors, widths, toggle('dashed', t('Dashed'), t('A dashed line'), x => x.style.dashed, (x, on) => ({ style: { ...x.style, dashed: on } }))); const lines = first.kind === 'trend' || first.kind === 'channel' || tool?.runs;
      if (first.kind === 'level' || lines) look.push(toggle('left', t('Extend left'), t('Extend to the left edge of the chart'), x => x.extendLeft, (_x, on) => ({ extendLeft: on }))); if (lines || first.kind === 'zone') look.push(toggle('right', t('Extend right'), t('Extend to the right edge of the chart'), x => x.extendRight, (_x, on) => ({ extendRight: on }))); }
    if (first.kind === 'note') look.push(toggle('leader', t('Leader'), t('A line from the note to the point it is about'), x => x.leader, (_x, on) => ({ leader: on })));

    const words = first.kind === 'note' || (tool?.family === 'notes' && !['arrow', 'price'].includes(tool.id)), text = words ? el('textarea', { class: 'draw-text mc-words', rows: 2, maxLength: MAX_TEXT, placeholder: t('Add text'), ariaLabel: t('Add text') }) : el('input', { type: 'text', class: 'draw-text', maxLength: MAX_TEXT, placeholder: t('Label'), ariaLabel: t('Label') });
    const keep = (): void => { const x = now(); if (x && x.text !== text.value) set({ text: text.value }); }; text.onchange = keep; text.oninput = () => { if (words) keep(); };
    text.onkeydown = (k: KeyboardEvent) => { if (k.key === 'Enter' && !(words && k.shiftKey)) { k.preventDefault(); keep(); text.blur(); } else if (k.key === 'Escape') { text.value = now()?.text ?? ''; text.blur(); } k.stopPropagation(); };
    this.#sync.push(x => { if (document.activeElement !== text) text.value = x.text; text.disabled = off(x); });

    const keys: HTMLElement[] = [];
    if (canAlert(first.kind)) keys.push(toggle('bell', t('Alert'), t('Rings a bell when the price reaches it, once, in the Live view'), x => x.alert, (x, on) => on ? { alert: true, alertOnce: true, ...(alertEnded(x, Date.now()) ? { extendRight: true } : {}) } : { alert: false }));
    const copy = iconButton('copy', t('Copy'), t('Make a copy beside it')), asText = el('button', { type: 'button', class: 'draw-icon', ariaLabel: t('Copy as text'), tip: t('Copy as text (Ctrl+C): paste it on any chart here, or save it anywhere') }), away = iconButton('trash', t('Delete'), t('Delete it (Delete key)'), 'draw-icon danger'); lone(asText, TEXT);
    copy.onclick = () => draw.duplicate(id); asText.onclick = () => { const x = now(); if (x) this.copyText(x); }; away.onclick = () => draw.remove(id); this.#sync.push(x => { copy.disabled = draw.readOnly; away.disabled = off(x); });
    keys.push(toggle('lock', t('Lock'), t('When locked, it cannot be moved, changed or deleted'), x => x.locked, (_x, on) => ({ locked: on }), false), copy, asText, toggle('eye', t('Hide'), t('Hide it: show it again from your drawings list'), () => false, () => ({ hidden: true }), false), away);
    this.#luck.replaceChildren(); this.#figures.replaceChildren();
    this.root.append(el('div', { class: 'mc-dcard-head' }, el('span', { class: 'mc-dcard-pic' }, pic), name, help, fold, close), el('div', { class: 'mc-dcard-body' }, about, ...(words ? [text] : []), this.#luck, this.#figures, ...(opts ? [opts] : []), el('div', { class: 'draw-controls' }, ...look), el('div', { class: 'draw-controls' }, ...(words ? [] : [text]), ...keys)));
  }
  #option(k: string, o: Opt, read: () => DrawOpts, write: (v: string | number | boolean) => void): HTMLElement {
    const { draw } = this.d, label = o.label(), row = (field: HTMLElement): HTMLElement => el('label', { class: 'mc-opt' }, el('span', { textContent: label }), field), off = (x: Drawing): boolean => x.locked || draw.readOnly;
    if (o.kind === 'switch') { const b = el('button', { type: 'button', class: 'led-btn', textContent: label }); b.onclick = () => write(!(read()[k] ?? o.start)); this.#sync.push(x => { const on = Boolean(x.opts?.[k] ?? o.start); b.dataset.state = on ? 'on' : 'off'; b.setAttribute('aria-pressed', String(on)); b.disabled = off(x); }); return b; }
    if (o.kind === 'pick') { const s = el('select', { ariaLabel: label }); for (const [v, name] of o.of()) s.append(new Option(name, v)); s.onchange = () => write(s.value); this.#sync.push(x => { s.value = String(x.opts?.[k] ?? o.start); s.disabled = off(x); }); return row(s); }
    const f = o.kind === 'number' ? el('input', { type: 'number', min: String(o.min), max: String(o.max), step: String(o.step), ariaLabel: label }) : el('input', { type: 'text', class: 'mc-levels', maxLength: 200, ariaLabel: label, tip: t('Separated by commas: add your own') });
    f.onchange = () => { if (o.kind === 'number') { const v = Number(f.value); if (Number.isFinite(v)) write(Math.max(o.min, Math.min(o.max, Math.round(v / o.step) * o.step))); } else write(f.value); }; f.onkeydown = e => { if (e.key === 'Enter') f.blur(); e.stopPropagation(); };
    this.#sync.push(x => { if (document.activeElement !== f) f.value = String(x.opts?.[k] ?? o.start); f.disabled = off(x); }); return row(f);
  }
  /** One drawing as the text a file of drawings holds: pasted on any chart here it is drawn again. */
  copyText(x: Drawing): void { const coins = { [this.d.page.coin]: [x] }; void copyText(exportText({ version: versionOf(coins), coins })).then(ok => toast(ok ? t('Copied. Paste it on any chart here with Ctrl+V.') : t('The browser blocked copying.'))); }

  // ---- where it stands -------------------------------------------------------------------------------------------------------------

  #drag(): void {
    let from: { id: number; dx: number; dy: number } | null = null; const c = this.d.page.chart, r = this.root;
    r.addEventListener('pointerdown', e => { const at = e.target as HTMLElement; if (compactBar() || !at.closest('.mc-dcard-head') || at.closest('button')) return; const box = r.getBoundingClientRect(); from = { id: e.pointerId, dx: e.clientX - box.left, dy: e.clientY - box.top }; r.setPointerCapture(e.pointerId); e.preventDefault(); });
    r.addEventListener('pointermove', e => { if (!from || e.pointerId !== from.id) return; const box = c.root.getBoundingClientRect(); this.#mine = { x: (e.clientX - box.left - from.dx) / Math.max(1, c.width), y: (e.clientY - box.top - from.dy) / Math.max(1, c.height) }; this.place(); });
    for (const k of ['pointerup', 'pointercancel'] as const) r.addEventListener(k, () => { from = null; });
  }
  /** The corner of the plot with the least under it: the candles, and the drawing itself most of all. */
  #corner(x: Drawing): { x: number; y: number } {
    const c = this.d.page.chart, pr = c.projection, { w, h } = this.#size, m = 10, top = c.legendRight > c.plotW - w - 20 ? c.legendBottom + 6 : m, corners = [{ x: pr.w - w - m, y: top }, { x: pr.w - w - m, y: pr.h - h - m }, { x: m, y: pr.h - h - m }, { x: m, y: c.legendBottom + 6 }], marks: { x: number; y: number; k: number }[] = [];
    const bars = c.bars(); for (let i = 0; i < bars.n; i++) { const at = pr.x((bars.t[i]! + bars.end[i]!) / 2); if (at < 0 || at > pr.w) continue; marks.push({ x: at, y: pr.y(bars.h[i]!), k: 1 }, { x: at, y: pr.y(bars.l[i]!), k: 1 }); }
    for (const q of handlesOf(x, pr)) marks.push({ x: q.x, y: q.y, k: 80 }); for (const s of strokesOf(x, pr).slice(0, 80)) for (let k = 0; k <= 8; k++) { const a = Math.max(0, Math.min(pr.w, s.a.x)), b = Math.max(0, Math.min(pr.w, s.b.x)); if (s.a.x === s.b.x) { marks.push({ x: s.a.x, y: k / 8 * pr.h, k: 3 }); continue; } const at = a + (b - a) * k / 8; marks.push({ x: at, y: s.a.y + (s.b.y - s.a.y) * (at - s.a.x) / (s.b.x - s.a.x), k: 3 }); }
    let best = corners[0]!, least = Infinity; corners.forEach((q, i) => { const n = marks.reduce((sum, v) => sum + (v.x > q.x - 6 && v.x < q.x + w + 6 && v.y > q.y - 6 && v.y < q.y + h + 6 ? v.k : 0), i * 2) + (q.y + h > pr.h || q.y < 0 ? 400 : 0); if (n < least) { least = n; best = q; } }); return best;
  }
  place(): void {
    if (this.root.hidden) return; const c = this.d.page.chart, s = this.root.style, x = this.d.draw.get(this.d.draw.selected); if (!x) return;
    if (compactBar()) { if (this.#placed !== 'phone') { this.#placed = 'phone'; s.left = s.top = s.maxHeight = ''; } return; }
    const measured = this.root.offsetHeight > 0 && !this.#spot; if (measured) { this.#size = { w: this.root.offsetWidth, h: this.root.offsetHeight }; this.#spot = this.#corner(x); }
    const at = this.#mine ? { x: this.#mine.x * c.width, y: this.#mine.y * c.height } : this.#spot ?? { x: 10, y: 10 }, left = Math.round(Math.max(4, Math.min(c.width - this.#size.w - 4, at.x))), top = Math.round(Math.max(4, Math.min(c.height - Math.min(this.#size.h, c.height - 8) - 4, at.y))), key = `${left}|${top}|${c.height}`;
    if (key !== this.#placed) { this.#placed = key; s.left = `${left}px`; s.top = `${top}px`; s.maxHeight = `${c.height - 8}px`; }
  }
}
