import { t } from '../i18n.ts';
import { el } from '../dom.ts';
import { pixelRatio } from '../pixel-ratio.ts';
import type { Palette } from '../theme.ts';
import { AIMS, EXAMPLE, dayAt, dayIn, daysOn, paintDots, type Inside } from './horizon-dots.ts';
import { FAR, insideOn, reachIn, widest, type Fan, type HorizonFile, type HorizonRecord } from './horizon-file.ts';

/**
 * What a range is worth, in one movement: a hundred dots wander through it from today on (horizon-dots.ts), and as the days pass that were measured, the
 * record is written down under them, a line for each: how many of a hundred ended inside, against the mark of what the range aims at. It runs once when
 * it is opened, and again when asked; the slider, or the pointer once it has come to its end, turns it to any day. Who asked for no movement sees its end.
 */
const HEIGHT = 190, MS = 11_000, MEASURED: readonly number[] = [30, 90, 182, 365, 547, FAR];
const still = (): boolean => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** One line of the record: the day, and for each of the two ranges a bar and its figure. */
interface Row { readonly days: number; readonly cells: readonly { readonly of: 'wide' | 'narrow'; readonly bar: HTMLElement; readonly read: HTMLElement }[]; readonly root: HTMLElement; said: string }

export class HorizonFigure {
  readonly root = el('div', { class: 'mc-hundred' });
  #canvas = el('canvas', { class: 'fig-canvas', role: 'img' }); #play = el('button', { type: 'button', class: 'fig-play lone', tip: t('Pause or play'), ariaLabel: t('Pause or play') }); #days = el('input', { type: 'range', class: 'fig-scrub', min: '0', max: String(FAR), step: '1', ariaLabel: t('Days after today') });
  #table = el('div', { class: 'mc-held', role: 'table' }); #rows: Row[] = []; #fan: Fan = EXAMPLE; #record: HorizonRecord | null = null;
  #n = FAR; #rest = FAR; #frame = 0; #sized: ResizeObserver | null = null; #made: HorizonFile | null | undefined;
  constructor(private palette: () => Palette) {
    this.#canvas.style.height = `${HEIGHT}px`; this.root.append(el('figure', { class: 'fig' }, this.#canvas, el('div', { class: 'fig-bar' }, this.#play, this.#days)), this.#table);
    this.#play.onclick = () => { if (this.#frame) this.#stop(); else this.#run(this.#n >= this.#far ? 0 : this.#n); }; this.#days.oninput = () => { this.#stop(); this.#turn(this.#rest = Number(this.#days.value)); };
    // Pointed at, it shows the day there; while it runs it is left alone, for it opens under the pointer that opened it. A finger's day stays.
    const at = (e: PointerEvent): number => dayIn(e.clientX - this.#canvas.getBoundingClientRect().left, this.#width, HEIGHT, this.#fan); this.#canvas.onpointermove = e => { if (!this.#frame) { const n = at(e); if (e.pointerType === 'touch') this.#rest = n; this.#turn(n); } };
    this.#canvas.onpointerdown = e => { this.#stop(); this.#turn(this.#rest = at(e)); }; this.#canvas.onpointerleave = e => { if (!this.#frame && e.pointerType !== 'touch') this.#turn(this.#rest); };
    if (typeof ResizeObserver === 'function') { this.#sized = new ResizeObserver(() => this.paint()); this.#sized.observe(this.#canvas); }
  }
  get #width(): number { return Math.max(240, Math.round(this.#canvas.clientWidth || 440)); }

  /** What it is of: a member's file, or none, and then all of it is an example and the record's lines are empty. It sets out the first time, and stays where it is when a newer file comes. */
  show(file: HorizonFile | null): void {
    if (file === this.#made) { this.paint(); return; } const first = this.#made === undefined; this.#made = file; this.#fan = file?.lines.p50 ? file : EXAMPLE; this.#record = file?.record ?? null; this.#days.max = String(this.#far); this.#lay();
    if (first && !still()) { this.#rest = this.#far; this.#run(0); } else this.#turn(this.#rest = Math.min(this.#rest, this.#far));
  }
  dispose(): void { this.#stop(); this.#sized?.disconnect(); }

  #inside = (n: number): Inside => this.#record ? { wide: insideOn(this.#record, 'wide', n), narrow: insideOn(this.#record, 'narrow', n) } : AIMS;
  /** How far the range drawn reaches, in days. */
  get #far(): number { return reachIn(this.#fan); }
  get #marks(): readonly number[] { return this.#record?.rows.map(r => r.days) ?? MEASURED; }
  #run(from: number): void {
    this.#stop(); let begun = 0; const start = from <= 0 ? 0 : [...Array(200).keys()].find(i => dayAt(i / 200, this.#marks, this.#far) >= from)! / 200 || 0; this.#play.dataset.state = 'on';
    const step = (now: number): void => { begun ||= now; const u = start + (now - begun) / MS; this.#rest = dayAt(u, this.#marks, this.#far); this.#turn(this.#rest); if (u >= 1) { this.#frame = 0; this.#play.dataset.state = 'off'; } else this.#frame = requestAnimationFrame(step); }; this.#frame = requestAnimationFrame(step);
  }
  #stop(): void { if (this.#frame) cancelAnimationFrame(this.#frame); this.#frame = 0; this.#play.dataset.state = 'off'; }
  #turn(n: number): void { this.#n = n; const v = String(Math.round(n)); if (this.#days.value !== v) this.#days.value = v; this.#days.setAttribute('aria-valuetext', n >= 1 ? daysOn(Math.round(n)) : t('Today')); this.paint(); this.#write(); }

  /** Draw the day it is at. */
  paint(): void {
    const c = this.#canvas, w = this.#width, k = pixelRatio(), wide = Math.round(w * k), high = Math.round(HEIGHT * k), p = this.palette(), { of } = widest(this.#fan); if (c.width !== wide) c.width = wide; if (c.height !== high) c.height = high; const g = c.getContext('2d'); if (!g) return;
    g.setTransform(k, 0, 0, k, 0, 0); g.clearRect(0, 0, w, HEIGHT); const aim = this.#record?.[of] ?? AIMS[of], many = paintDots(g, w, HEIGHT, this.#fan, this.#n, this.#inside, this.#marks, aim, p);
    c.setAttribute('aria-label', `${t('A hundred example prices wander through the range from today on. Those outside it are hollow.')} ${daysOn(Math.max(1, Math.round(this.#n)))}: ${t('{n} of 100 inside', { n: many })}, ${t('aims for {n}', { n: Math.round(aim) })}.`);
  }

  // ---- the record under it ---------------------------------------------------------------------------------------------------------

  #lay(): void {
    const r = this.#record, aims = r ?? AIMS, head = (text: string, of: 'wide' | 'narrow'): HTMLElement => el('span', { role: 'columnheader' }, el('b', { textContent: text }), ` ${t('aims for {n}', { n: Math.round(aims[of]) })}`);
    this.#rows = this.#marks.map(days => {
      const cells = (['wide', 'narrow'] as const).map(of => { const bar = el('i', {}), read = el('b', {}); bar.style.setProperty('--aim', String(aims[of])); return { of, bar, read, root: el('span', { role: 'cell', class: 'mc-held-cell' }, bar, read) }; });
      return { days, cells, said: '', root: el('div', { role: 'row' }, el('span', { role: 'rowheader', textContent: daysOn(days) }), ...cells.map(c => c.root)) };
    });
    this.#table.replaceChildren(el('p', { role: 'caption', textContent: t('Tested on past prices: how many of 100 ended inside') }), el('div', { role: 'row', class: 'mc-held-head' }, el('span', { role: 'columnheader', textContent: t('After') }), head(t('Outer range'), 'wide'), head(t('Inner range'), 'narrow')), ...this.#rows.map(q => q.root));
  }
  /** The lines of the days it has come past, and the one it is on its way to. */
  #write(): void {
    const r = this.#record; if (!r) return; let from = 0; for (const row of this.#rows) {
      const n = Math.round(this.#n), there = n >= row.days, on = !there && n > from, said = there ? 'there' : on ? `on${n}` : ''; from = row.days; if (said === row.said) continue; row.said = said; row.root.className = there ? 'there' : on ? 'on' : '';
      for (const c of row.cells) { const v = there || on ? Math.round(insideOn(r, c.of, Math.min(n, row.days))) : null; c.bar.style.setProperty('--p', String(v ?? 0)); c.read.textContent = v === null ? '' : String(v); }
    }
  }
}
