import { el } from '../dom.ts';
import { t } from '../i18n.ts';
import { setText } from './lower-panes.ts';
import { pixelRatio, sharpens } from '../pixel-ratio.ts';
import { Conveyor } from '../trades/conveyor.ts';
import { newestStep, scrolledBack } from '../trades/follow.ts';
import { RetainedRows, type RowItem } from './retained-rows.ts';

/** The rows of a strip, oldest first: an id that rises from row to row and stays its row's, its height (CSS px), everything its pixels depend on as a key, and its drawing. */
export interface StripRows { readonly length: number; id(i: number): number; height(i: number): number; sig(i: number): string; paint(ctx: CanvasRenderingContext2D, i: number, w: number, h: number): void }
const NO_ROWS: StripRows = { length: 0, id: () => 0, height: () => 0, sig: () => '', paint: () => {} };
const reducedMotion = (): boolean => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * A list of rows on a canvas, newest on top, that moves as the Tape's lists do: new rows come down on every frame (`trades/conveyor.ts`), it holds still
 * under a mouse or scrolled back, a key saying how many came meanwhile, and follows again when let go. The Tape's two columns by PnL are two of these, so
 * one runs while the other stands (panes/trades-traders.ts); its blocks of time are one.
 */
export class Strip {
  readonly root = el('div', { class: 'trades-wrap trades-strip', hidden: true });
  readonly canvas = el('canvas', { class: 'trades-canvas' });
  #pill = el('button', { type: 'button', class: 'trades-resume', hidden: true });
  #ctx = this.canvas.getContext('2d', { alpha: false })!;
  #w = 0; #h = 0; #dpr = 1; #frame = 0; #shown = false;
  rows: StripRows = NO_ROWS;
  /** The colour under the rows, and a key of what they all depend on (theme, units, language): another draws every row anew. */
  panel = '#fff'; look = '';
  #kept = new RetainedRows(); #conveyor = new Conveyor();
  /** The newest row the last frame had, and its height then: what has come above it since is what the list comes down by. */
  #top: { id: number; h: number } | null = null;
  #anchor: { id: number; offset: number } | null = null; #holdId = 0; #holdNewest = 0; #scrolled = false;
  #pointer: { x: number; y: number } | null = null; #move = '';
  #touch: { id: number; y: number; moved: number } | null = null;
  #drawn: { i: number; y: number; h: number }[] = [];
  /** The row under the pointer changed (null: none), with where it is in the strip. */
  onPoint: (i: number | null, x: number, y: number) => void = () => {};
  onPick: (i: number) => void = () => {};
  /** The oldest row came into sight. */
  onEnd: () => void = () => {};
  #resizer = new ResizeObserver(() => this.#resize());
  #onVisible = (): void => { if (document.hidden) this.#conveyor.reset(); else { this.#kept.reset(); this.invalidate(); } };

  constructor(label: string) {
    this.canvas.setAttribute('aria-label', label);
    this.root.append(this.canvas, this.#pill);
    this.#pill.onclick = () => { this.#pointer = null; this.#point(); this.release(); };
    this.#resizer.observe(this.root);
    sharpens({ resize: () => this.#resize(), paint: () => { if (this.#shown) this.#paint(performance.now()); } });
    document.addEventListener('visibilitychange', this.#onVisible);
    const c = this.canvas;
    c.addEventListener('contextrestored', () => { this.#kept.reset(); this.invalidate(); });
    c.addEventListener('pointermove', e => {
      if (e.pointerType === 'touch') {
        const tch = this.#touch;
        if (!tch || tch.id !== e.pointerId) return;
        const dy = tch.y - e.clientY; tch.y = e.clientY; tch.moved += Math.abs(dy);
        if (tch.moved > 6) this.#scroll(dy, true);
        return;
      }
      // A move that did not move holds nothing (a browser may send one as the page changes under a resting mouse).
      const at = `${e.clientX},${e.clientY}`;
      if (at === this.#move) return;
      this.#move = at; this.#pointer = { x: e.offsetX, y: e.offsetY };
      this.#hold(); this.#point();
    });
    c.addEventListener('pointerleave', e => { if (e.pointerType === 'touch') return; this.#pointer = null; this.#move = ''; this.#point(); if (!this.#scrolled) this.release(); });
    c.addEventListener('wheel', e => { if (e.ctrlKey) return; e.preventDefault(); this.#scroll(e.deltaY * (e.deltaMode === 1 ? 24 : e.deltaMode === 2 ? this.#h : 1), false); }, { passive: false });
    c.addEventListener('click', e => { const row = this.#rowAt(e.offsetY); if (row) this.onPick(row.i); });
    c.addEventListener('pointerdown', e => { if (e.pointerType === 'touch') { this.#touch = { id: e.pointerId, y: e.clientY, moved: 0 }; c.setPointerCapture(e.pointerId); } });
    const lift = (e: PointerEvent): void => { if (this.#touch?.id === e.pointerId) { this.#touch = null; if (!this.#scrolled) this.release(); } };
    c.addEventListener('pointerup', lift); c.addEventListener('pointercancel', lift);
  }
  dispose(): void { this.#resizer.disconnect(); document.removeEventListener('visibilitychange', this.#onVisible); if (this.#frame) cancelAnimationFrame(this.#frame); }

  get width(): number { return this.#w; }
  get held(): boolean { return this.#anchor !== null; }
  /** How far the list has moved in all, and what the last frame drew: for the checks. */
  get travelled(): number { return this.#conveyor.travelled; }
  get snapshot(): { rows: number; held: boolean; debt: number; top: number | null } { const d = this.#drawn[0]; return { rows: this.#drawn.length, held: this.held, debt: this.#conveyor.debt, top: d ? this.rows.id(d.i) : null }; }

  setShown(shown: boolean): void {
    if (shown === this.#shown) return;
    this.#shown = shown; this.root.hidden = !shown;
    if (!shown) { this.#pointer = null; this.#point(); }
    this.restart();
    if (shown) this.#resize();
  }
  /** The rows are others than before: from the newest, standing. */
  restart(): void { this.#anchor = null; this.#scrolled = false; this.#top = null; this.#conveyor.reset(); this.#pill.hidden = true; this.#drawn = []; this.#kept.reset(); this.invalidate(); }
  invalidate(): void { if (!this.#frame && this.#shown) this.#frame = requestAnimationFrame(now => { this.#frame = 0; this.#paint(now); }); }

  /** The place of a row by its id, or of the newest one before it; -1 when all are later. */
  #indexOf(id: number): number { let lo = 0, hi = this.rows.length; while (lo < hi) { const m = (lo + hi) >> 1; if (this.rows.id(m) <= id) lo = m + 1; else hi = m; } return lo - 1; }
  /** The height of the rows newer than row `i`, no further than `cap` px. */
  #above(i: number, cap = Infinity): number { let px = 0; for (let k = i + 1; k < this.rows.length && px < cap; k++) px += this.rows.height(k); return px; }

  #hold(): void {
    const top = this.#drawn[0], n = this.rows.length;
    if (this.#anchor || !top || !n) return;
    this.#anchor = { id: this.rows.id(top.i), offset: Math.max(0, -top.y) };
    this.#holdId = this.#anchor.id; this.#holdNewest = this.rows.id(top.i);
    this.#conveyor.reset(); this.#count();
  }
  /** Let go: the list comes down to the newest from where it stands. */
  release(): void {
    const a = this.#anchor;
    this.#scrolled = false; this.#pill.hidden = true;
    if (!a) return;
    this.#anchor = null;
    const i = this.#indexOf(a.id);
    if (i >= 0 && this.#glides()) this.#conveyor.from(this.#above(i, this.#h) + a.offset, this.#h); else this.#conveyor.reset();
    const n = this.rows.length; this.#top = n ? { id: this.rows.id(n - 1), h: this.rows.height(n - 1) } : null;
    this.invalidate();
  }
  #glides(): boolean { return !reducedMotion() && !document.hidden; }
  #count(): void {
    const n = this.#anchor ? this.rows.length - 1 - this.#indexOf(this.#holdNewest) : 0;
    this.#pill.hidden = !(n > 0);
    if (n > 0) setText(this.#pill, this.#w < 170 ? `${n} ↑` : t('Held · {n} new ↑', { n: String(n) }));
  }
  #scroll(dy: number, touch: boolean): void {
    if (!dy || (!this.#anchor && !(dy > 0))) return;
    this.#hold();
    const a = this.#anchor;
    if (!a) return;
    let i = this.#indexOf(a.id), off = a.offset + dy;
    if (i < 0) { this.release(); return; }
    while (off < 0 && i < this.rows.length - 1) { i++; off += this.rows.height(i); }
    while (i > 0 && off >= this.rows.height(i)) { off -= this.rows.height(i); i--; }
    if (i === 0) off = Math.min(off, 0);
    if (i === this.rows.length - 1) {
      const step = newestStep(dy, off, !touch && this.#pointer !== null, false);
      if (step === 'follow') { this.#pointer = null; this.#point(); this.release(); return; }
      if (step === 'top') off = 0;
    }
    off = Math.max(0, off);
    this.#anchor = { id: this.rows.id(i), offset: off };
    this.#scrolled = scrolledBack(this.rows.id(i), this.#holdId, off);
    this.invalidate();
  }
  #rowAt(y: number): { i: number; y: number; h: number } | null { return this.#drawn.find(d => y >= d.y && y < d.y + d.h) ?? null; }
  #point(): void { const at = this.#pointer, row = at ? this.#rowAt(at.y) : null; this.onPoint(row ? row.i : null, at?.x ?? 0, at?.y ?? 0); }

  #resize(): void {
    const r = this.root.getBoundingClientRect(), dpr = pixelRatio(), w = Math.max(0, Math.floor(r.width)), h = Math.max(0, Math.floor(r.height));
    if (w !== this.#w || h !== this.#h || dpr !== this.#dpr) {
      this.#w = w; this.#h = h; this.#dpr = dpr;
      this.canvas.width = Math.max(1, Math.round(w * dpr)); this.canvas.height = Math.max(1, Math.round(h * dpr));
      this.canvas.style.width = `${w}px`; this.canvas.style.height = `${h}px`;
      this.#kept.reset();
    }
    this.invalidate();
  }

  #paint(now: number): void {
    if (!this.#shown || this.#w < 20 || this.#h < 20) return;
    const { rows } = this, dpr = this.#dpr, H = this.canvas.height, n = rows.length;
    if (this.#anchor && this.#indexOf(this.#anchor.id) < 0) this.release();
    let i = n - 1, y = 0;
    if (this.#anchor) { i = this.#indexOf(this.#anchor.id); y = -Math.round(this.#anchor.offset * dpr); this.#count(); }
    else {
      const top = this.#top, was = top ? this.#indexOf(top.id) : -1;
      if (top && was >= 0 && rows.id(was) === top.id) {
        const px = this.#above(was, this.#h * 2) + rows.height(was) - top.h;
        if (px > 0 && this.#glides()) this.#conveyor.add(px, this.#h);
      } else if (top) this.#conveyor.reset();
      this.#top = n ? { id: rows.id(n - 1), h: rows.height(n - 1) } : null;
      y = -Math.round(this.#conveyor.step(now) * dpr);
    }
    const items: (RowItem & { i: number })[] = [];
    this.#drawn = [];
    for (; i >= 0 && y < H; i--) {
      const h = Math.round(rows.height(i) * dpr);
      if (y + h > 0) { items.push({ sig: `${rows.id(i)}|${rows.sig(i)}`, y, h, i }); this.#drawn.push({ i, y: y / dpr, h: h / dpr }); }
      y += h;
    }
    const ctx = this.#ctx, draw = this.#kept.plan(ctx, `${this.#w}|${this.#h}|${dpr}|${this.look}`, items, 1, H, this.panel, Math.min(H, Math.max(0, y)));
    items.forEach((it, k) => { if (!draw[k]) return; ctx.setTransform(dpr, 0, 0, dpr, 0, it.y); rows.paint(ctx, it.i, this.canvas.width / dpr, it.h / dpr); });
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (n && i < 0 && y < H) this.onEnd();
    if (this.#pointer) this.#point();
    if (this.#conveyor.moving) this.invalidate();
  }
}
