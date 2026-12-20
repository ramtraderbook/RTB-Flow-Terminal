/**
 * Selecting a stretch of prices on the level stripes, the liquidation column or the book's profile (model.ts): the drag, the highlight on the
 * chart, and the pop-up. The pop-up gives its numbers at once (Karl, 2026-12-09: "it does nothing except animating ... not showing any new
 * information"): what each walk comes to, named; the selection read in round steps from the price it was made at (model.ts `stepEdges`), each
 * step what it holds and what has stood up to it, every group's levels and take profits side by side; and one fact the figures do not say.
 * Play walks the steps one at a time, lighting each in the table, the picture and the chart and saying its fact; a row or the arrow keys pick a
 * step the same way, and the pointer on the picture reads any price.
 *
 * What was selected is fixed when the drag ends: the price, the walks and the steps. The amounts follow the snapshots in place, so nothing moves
 * under a pointer at rest. Free with what the free page draws; a Plus page has more columns side by side (Karl, 2026-12-08). It asks nothing of
 * any server: it reads what is drawn.
 */
import { el, setHidden } from '../dom.ts';
import { clock, price as fmtPrice } from '../format.ts';
import { t } from '../i18n.ts';
import { pixelRatio } from '../pixel-ratio.ts';
import { openPanel, type Panel } from '../ui.ts';
import { EDGE, GAP } from '../placement.ts';
import { sideTitle } from '../liq-words.ts';
import { groupName, kindName } from '../liq-view.ts';
import { amount, figure, inCoins } from '../units.ts';
import type { Palette } from '../theme.ts';
import {
  along, between, bigWords, columnName, compareWords, crossed, curve, fewWords, metBy, metWords, pctText, popupWidth, restFact, stepAmounts,
  stepEdges, stepFact, stepSize, tableCols, walksOf, walkSide, within,
  type BandColumn, type BandKind, type BandRead, type Big, type BigOne, type Edge, type Fact, type TableCol, type Walk, type Way,
} from './model.ts';

/**
 * A column as drawn this frame, in the plot's pixels. `solo`: selected alone (the book's profile). `top` is the foot of its heading, which is
 * left as it is. `takes`: the column's group's take profits where the column draws them beside its curve ('off' where it draws none, 'none'
 * where they cannot be had, null while they are being read); `parts`: its liquidations and stops apart where it adds them up; `largest`: the
 * largest position or order known in a stretch of a walk, and how many there are.
 */
export interface BandRegion {
  key: string; x0: number; x1: number; top: number; column: BandColumn; solo: boolean;
  read(lo: number, hi: number): BandRead | null; asOf(): number | null; big?(w: Walk): Big | null;
  takes?(): BandRead | 'off' | 'none' | null; parts?(): { liq: BandRead; stops: BandRead } | null; largest?(w: Walk): { one: BigOne | null; count: number } | null;
}
export interface BandHost {
  /** The columns that can be selected, left to right; none in a replay. */
  regions(): BandRegion[];
  price(): number;
  pOf(y: number): number;
  yOf(price: number): number;
  plotH(): number;
  palette(): Palette;
  /** Where a box of the plot is on the screen. */
  onScreen(x0: number, y0: number, x1: number, y1: number): { left: number; top: number; right: number; bottom: number };
  coin(): string;
  anchor(): HTMLElement;
  /** A selection began: whatever else was selecting ends. */
  began(): void;
  redraw(): void;
}

/** How long Play stays on a step, and on one whose fact is strong (rank 1 or 2). */
/** Play waits to be pressed (two reviewers, 2026-12-09: walking up then down at open reads as a forecast, and it moves while a person reads).
 *  True plays the steps once as the pop-up opens, unless motion is reduced. */
const AUTO_PLAY = false;
const REST_FLOOR = 0.1, STEP_MS = 1_100, FACT_MS = 1_700, REFRESH_MS = 1_000, MIN_PX = 6, SAMPLES = 120, H = 144, AXIS = 62, STRIP = 10, STRIP_GAP = 3;
const DASH: readonly (readonly number[])[] = [[], [7, 4], [2, 3], [9, 3, 2, 3]];

/** The colour of what a walk sets off: the levels' in the candles' colours, as their column draws them; the book's in the book's. */
const ink = (p: Palette, kind: BandKind, way: Way): string => {
  const buy = walkSide(kind, way) === 'buy';
  return kind === 'book' ? (buy ? p.bid : p.ask) : buy ? p.candleUp : p.candleDown;
};
/** One step of one walk. */
interface Step { way: Way; i: number }
/** A table column's reading: its sums, or why there are none ('wait' while read, 'none' where they cannot be had). */
type Held = BandRead | 'wait' | 'none';
const sameStep = (a: Step | null, b: Step | null): boolean => a === b || (!!a && !!b && a.way === b.way && a.i === b.i);

export class LevelSelect {
  #drag: { x: number; y: number; x1: number; y1: number; picked: BandRegion[]; solo: boolean; moved: boolean } | null = null;
  /** The selection, the price it was made at, and its steps: fixed when the drag ends. */
  #sel: { lo: number; hi: number; coin: string; base: number; size: number; bin: number; edges: Partial<Record<Way, Edge[]>> } | null = null;
  /** The columns in the pop-up (fixed when it opens), those of them switched on, and the table's columns. */
  #cols: BandRegion[] = [];
  #on = new Set<string>();
  #tcols: TableCol[] = [];
  #walks: Walk[] = [];
  /** Where each walk's line stands: at its far edge at rest, at a step's end, or at the pointer. */
  #at: Partial<Record<Way, number>> = {};
  /** Pinned by click/arrows, temporarily previewed by row hover, or stepped by Play. */
  #pinned: Step | null = null;
  #hovered: Step | null = null;
  #playingStep: Step | null = null;
  #probe: number | null = null;
  #playing = 0;
  #timer = 0;
  #facts: { key: string; steps: Map<string, Fact | null>; rest: string } | null = null;
  #panel: Panel | null = null;
  #canvas: HTMLCanvasElement | null = null;
  #words: HTMLElement | null = null;
  #big: HTMLElement | null = null;
  #fact: HTMLElement | null = null;
  #table: HTMLElement | null = null;
  #foot: HTMLElement | null = null;
  #again: HTMLButtonElement | null = null;
  #escape: ((e: KeyboardEvent) => void) | null = null;

  constructor(private host: BandHost) {}

  get dragging(): boolean { return this.#drag !== null; }
  get active(): boolean { return this.#drag !== null || this.#sel !== null; }
  /** The column at a point, or none. */
  at(x: number): BandRegion | null { return this.host.regions().find(r => x >= r.x0 && x < r.x1) ?? null; }

  down(x: number, y: number): boolean {
    const hit = this.at(x);
    if (!hit) return false;
    this.#drag = { x, y, x1: x, y1: y, picked: [hit], solo: hit.solo, moved: false };
    return true;
  }
  move(x: number, y: number): void {
    const d = this.#drag; if (!d) return;
    // A press that stays a click (a double click recentres the map) ends nothing that was selected.
    if (!d.moved) { if (Math.abs(y - d.y) < MIN_PX) return; d.moved = true; this.host.began(); this.end(); this.#drag = d; }
    d.x1 = x; d.y1 = Math.max(d.picked[0]?.top ?? 0, Math.min(this.host.plotH(), y));
    d.picked = d.solo ? d.picked : crossed(this.host.regions().filter(r => !r.solo), d.x, x);
    this.host.redraw();
  }
  /** The drag ends: too short a one (a click) selects nothing. */
  up(): void {
    const d = this.#drag; this.#drag = null;
    if (!d?.moved || Math.abs(d.y1 - d.y) < MIN_PX || !d.picked.length) { this.host.redraw(); return; }
    const a = this.host.pOf(d.y), b = this.host.pOf(d.y1), lo = Math.min(a, b), hi = Math.max(a, b), base = this.host.price();
    this.#on = new Set(d.picked.map(r => r.key));
    // The columns drawn beside the ones picked come too, switched off; the list stays as it is while the pop-up is open.
    const solo = d.picked[0]!.solo, out: BandRegion[] = [];
    for (const r of [...this.host.regions().filter(r => r.solo === solo), ...d.picked]) if (!out.some(o => o.key === r.key)) out.push(r);
    this.#cols = out;
    this.#walks = walksOf(lo, hi, base);
    const bin = d.picked.map(r => r.read(lo, hi)?.usd.step ?? 0).find(s => s > 0) ?? 0, size = stepSize(this.#walks, base, bin);
    this.#sel = { lo, hi, coin: this.host.coin(), base, size, bin, edges: Object.fromEntries(this.#walks.map(w => [w.way, stepEdges(w, base, size, bin)])) };
    this.#tcols = tableCols(out.map(r => ({ key: r.key, column: r.column, takes: !!r.takes && r.takes() !== 'off' })));
    this.#rest();
    this.#open(d);
    if (AUTO_PLAY && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) this.#play();
  }
  cancel(): void { this.#drag = null; this.host.redraw(); }
  /** Lets the selection go, its pop-up with it. */
  end(): void {
    this.#stopPlay(); window.clearInterval(this.#timer); this.#timer = 0;
    if (this.#escape) { window.removeEventListener('keydown', this.#escape, true); this.#escape = null; }
    this.#sel = null; this.#drag = null; this.#cols = []; this.#on.clear(); this.#tcols = []; this.#walks = []; this.#at = {}; this.#pinned = null; this.#hovered = null; this.#playingStep = null; this.#probe = null; this.#facts = null;
    const panel = this.#panel; this.#panel = null; this.#canvas = null;
    panel?.close();
    this.host.redraw();
  }

  /** The columns drawn now in place of the ones held: the same columns, read as the last frame drew them (none added, none taken away). */
  #regather(): void {
    const drawn = new Map(this.host.regions().map(r => [r.key, r]));
    this.#cols = this.#cols.map(r => drawn.get(r.key) ?? r);
  }
  /** The column whose large positions are said and drawn: everyone's where it is on, else the first. */
  #lead(shown: readonly BandRegion[]): BandRegion | null { const own = shown.filter(r => r.big); return own.find(r => r.column.group === 'all') ?? own[0] ?? null; }
  #shown(): BandRegion[] { return this.#cols.filter(r => this.#on.has(r.key)); }
  #col(key: string): BandRegion | undefined { return this.#cols.find(r => r.key === key); }
  /** What a table column holds now. */
  #held(c: TableCol): Held {
    const r = this.#col(c.source), sel = this.#sel;
    if (!r || !sel) return 'none';
    if (c.kind !== 'takes' || r.column.kind === 'takes') return r.read(sel.lo, sel.hi) ?? 'wait';
    const tp = r.takes?.();
    return tp === 'off' || tp === 'none' || tp === undefined ? 'none' : tp ?? 'wait';
  }
  #groups(): { group: BandColumn['group']; cols: TableCol[] }[] {
    const out: { group: BandColumn['group']; cols: TableCol[] }[] = [];
    for (const c of this.#tcols) { const g = out.find(x => x.group === c.group); if (g) g.cols.push(c); else out.push({ group: c.group, cols: [c] }); }
    return out;
  }
  #steps(): Step[] { return this.#walks.flatMap(w => (this.#sel?.edges[w.way] ?? []).slice(1).map((_e, i) => ({ way: w.way, i }))); }
  /** The table's rows top to bottom, as the chart has them: the steps above the price highest first, those below it nearest first. */
  #rows(): Step[] {
    return this.#walks.flatMap(w => { const n = (this.#sel?.edges[w.way]?.length ?? 1) - 1, s = Array.from({ length: n }, (_v, i) => ({ way: w.way, i })); return w.way === 'up' ? s.reverse() : s; });
  }

  #open(d: { x: number; y: number; x1: number; y1: number }): void {
    const canvas = el('canvas', { class: 'lb-pic' }), words = el('div', { class: 'lb-words' }), big = el('div', { class: 'lb-big' }), fact = el('p', { class: 'lb-fact' });
    const table = el('div', { class: 'lb-steps' }), foot = el('p', { class: 'lb-foot' });
    canvas.tabIndex = 0; canvas.setAttribute('role', 'slider'); canvas.setAttribute('aria-orientation', 'vertical'); canvas.setAttribute('aria-label', t('Price'));
    fact.setAttribute('aria-live', 'polite');
    const again = el('button', { class: 'lb-again', type: 'button', tip: t('Play the steps'), ariaLabel: t('Play the steps'), onclick: () => this.#play() });
    this.#canvas = canvas; this.#words = words; this.#big = big; this.#fact = fact; this.#table = table; this.#foot = foot; this.#again = again;
    // Beside every column it lights up, the stripe's and the one beside the map alike, so none of them is under it.
    const lit = this.host.regions().filter(r => this.#on.has(r.key)), x0 = Math.min(d.x, d.x1, ...lit.map(r => r.x0)), x1 = Math.max(d.x, d.x1, ...lit.map(r => r.x1));
    const near = this.host.onScreen(x0, Math.min(d.y, d.y1), x1, Math.max(d.y, d.y1));
    const avail = Math.max(near.left - GAP - EDGE, window.innerWidth - EDGE - (near.right + GAP));
    const width = popupWidth(this.#tcols.length, this.#groups().length, avail);
    const panel = openPanel(this.host.anchor(), { title: t('Selected levels'), width, stays: true, onClose: () => { if (this.#panel === panel) { this.#panel = null; this.end(); } } },
      (_tools, body) => { body.append(el('div', { class: 'lb' }, el('div', { class: 'lb-head' }, words, again), big, canvas, fact, table, foot)); });
    this.#panel = panel;
    // The pointer on the picture reads the price under it; leaving it, the pop-up is as it was.
    const point = (e: PointerEvent): void => { const r = canvas.getBoundingClientRect(); this.#probeAt(this.#priceAt(e.clientY - r.top)); };
    canvas.addEventListener('pointermove', e => { if (e.pointerType !== 'touch' || e.buttons) point(e); });
    canvas.addEventListener('pointerdown', point);
    canvas.addEventListener('pointerleave', e => { if (e.pointerType !== 'touch') this.#probeAt(null); });
    canvas.addEventListener('blur', () => this.#probeAt(null));
    canvas.addEventListener('keydown', e => {
      const step = e.key === 'ArrowUp' ? 1 : e.key === 'ArrowDown' ? -1 : 0, sel = this.#sel;
      if (!step || !sel) return;
      e.preventDefault(); e.stopPropagation();
      this.#probeAt(Math.min(sel.hi, Math.max(sel.lo, (this.#probe ?? this.#at[this.#walks[0]?.way ?? 'up'] ?? sel.hi) + step * (sel.hi - sel.lo) / 40)));
    });
    const stepOfRow = (target: EventTarget | null): Step | null => {
      const row = target instanceof Element ? target.closest<HTMLElement>('tr[data-step]') : null;
      if (!row) return null;
      const [way, i] = row.dataset.step!.split(':') as [Way, string];
      return { way, i: Number(i) };
    };
    table.tabIndex = 0;
    table.addEventListener('pointermove', e => {
      if (e.pointerType === 'touch') return;
      const step = stepOfRow(e.target);
      if (sameStep(step, this.#hovered)) return;
      if (step && this.#playing) this.#stopPlay();
      this.#hovered = step;
      if (step) this.#probe = null;
      this.#syncAt();
      this.#frame();
    });
    table.addEventListener('pointerleave', e => {
      if (e.pointerType === 'touch' || this.#hovered === null) return;
      this.#hovered = null;
      this.#syncAt();
      this.#frame();
    });
    table.addEventListener('click', e => {
      const grp = (e.target as Element).closest<HTMLElement>('[data-group]');
      if (grp) { this.#toggle(grp.dataset.group!); return; }
      const step = stepOfRow(e.target);
      if (!step) return;
      this.#stopPlay(); this.#pin(sameStep(this.#pinned, step) ? null : step);
    });
    table.addEventListener('keydown', e => {
      const dir = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
      if (!dir) return;
      e.preventDefault(); e.stopPropagation(); this.#stopPlay(); this.#hovered = null;
      const rows = this.#rows(), at = rows.findIndex(r => sameStep(r, this.#pinned));
      this.#pin(rows[at < 0 ? (dir > 0 ? 0 : rows.length - 1) : Math.min(rows.length - 1, Math.max(0, at + dir))] ?? null);
    });
    // Escape first lets a pinned/hovered step, Play or the pointer's reading go, then the pop-up (whose own listener is the document's, on the way down).
    this.#escape = e => {
      if (e.key !== 'Escape' || !(this.#pinned || this.#hovered || this.#playing || this.#probe !== null) || !panel.root.contains(document.activeElement)) return;
      e.preventDefault(); e.stopPropagation(); this.#stopPlay(); this.#hovered = null; this.#pin(null);
    };
    window.addEventListener('keydown', this.#escape, true);
    this.#frame();
    panel.placeNear(near);
    this.#timer = window.setInterval(() => this.#refresh(), REFRESH_MS);
  }

  #refresh(): void {
    if (!this.#sel || document.hidden) return;
    if (this.#sel.coin !== this.host.coin() || !this.host.regions().length) { this.end(); return; }
    this.#regather(); this.#frame();
  }
  #frame(): void { this.#say(); this.#draw(); this.host.redraw(); }

  /** Every line at its walk's far edge. */
  #rest(): void { this.#at = Object.fromEntries(this.#walks.map(w => [w.way, w.far])); }
  /** Effective lit step: continuous probe takes precedence over hover, Play and pin. */
  #litStep(): Step | null { return this.#probe !== null ? null : (this.#hovered ?? this.#playingStep ?? this.#pinned); }
  /** Sync each walk's line from probe or the effective lit step. */
  #syncAt(): void {
    this.#rest();
    if (this.#probe !== null) {
      const w = this.#walks.length > 1 ? this.#walks.find(x => x.way === (this.#probe! >= x.near ? 'up' : 'down')) : this.#walks[0];
      if (w) this.#at[w.way] = within(w, this.#probe);
    } else this.#light(this.#litStep());
  }
  /** One step pinned (its walk's line at its end), or none. */
  #pin(step: Step | null): void {
    this.#pinned = step; this.#probe = null; this.#syncAt();
    this.#frame();
  }
  /** A step lit: its walk's line at the step's end, the other walk at its start (nothing met), so a step is never read beside the opposite move. */
  #light(step: Step | null): void {
    if (!step) return;
    const e = this.#sel?.edges[step.way]?.[step.i + 1]; if (e) this.#at[step.way] = e.at;
    for (const w of this.#walks) if (w.way !== step.way) this.#at[w.way] = w.near;
  }
  #probeAt(at: number | null): void {
    // One step is the whole selection: the head already says it all, and the line keeps its words.
    if (at === this.#probe || (at !== null && this.#steps().length < 2)) return;
    if (at !== null) { this.#stopPlay(); this.#hovered = null; }
    this.#probe = at; this.#syncAt();
    this.#frame();
  }

  /** Play: each step of each walk in turn, the one up first, from where price would come in; then back to the pinned step or rest. Pressed again, it stops. */
  #play(): void {
    if (this.#playing) { this.#stopPlay(); this.#syncAt(); this.#frame(); return; }
    const steps = this.#steps(); if (!steps.length) return;
    let n = 0;
    const next = (): void => {
      if (!this.#sel) { this.#stopPlay(); return; }
      if (n >= steps.length) { this.#stopPlay(); this.#syncAt(); this.#frame(); return; }
      const step = steps[n++]!; this.#playingStep = step; this.#hovered = null; this.#probe = null; this.#syncAt(); this.#frame();
      this.#playing = window.setTimeout(next, (this.#stepFact(step)?.rank ?? 9) <= 2 ? FACT_MS : STEP_MS);
      this.#markPlay();
    };
    next();
  }
  #stopPlay(): void { window.clearTimeout(this.#playing); this.#playing = 0; this.#playingStep = null; this.#markPlay(); }
  #markPlay(): void {
    const b = this.#again; if (!b) return;
    const on = this.#playing !== 0, label = on ? t('Stop') : t('Play the steps');
    b.classList.toggle('playing', on); b.setAttribute('aria-pressed', String(on));
    if (b.dataset.tip !== label) { b.dataset.tip = label; b.ariaLabel = label; }
  }

  /** The picture's rows: its top and foot are the selection's. */
  #yOf(price: number): number { const s = this.#sel!; return 8 + (H - 16) * (s.hi - price) / (s.hi - s.lo); }
  /** A price as the selection's bins write it: whole dollars on $10 bins. */
  #price(v: number): string { return fmtPrice(v, this.#sel?.bin ?? 0); }
  #priceAt(y: number): number { const s = this.#sel!; return s.hi - (s.hi - s.lo) * Math.min(1, Math.max(0, (y - 8) / (H - 16))); }

  /** What the facts are read from: the lead column, its group's take profits. */
  #factSource(): { lead: BandRegion; forced: TableCol | null; takes: TableCol | null } | null {
    const lead = this.#lead(this.#cols) ?? this.#cols[0];
    if (!lead) return null;
    return { lead, forced: this.#tcols.find(c => c.source === lead.key && c.kind !== 'takes') ?? null, takes: this.#tcols.find(c => c.group === lead.column.group && c.kind === 'takes') ?? null };
  }
  /** The fact of a step (memoised by the snapshots, the columns on and the units: it reads every bin of the step). */
  #stepFact(step: Step): Fact | null { return this.#allFacts()?.steps.get(`${step.way}:${step.i}`) ?? null; }
  #allFacts(): { steps: Map<string, Fact | null>; rest: string } | null {
    const src = this.#factSource(), sel = this.#sel;
    if (!src || !sel) return null;
    const key = JSON.stringify([[...this.#on], this.#cols.map(r => r.asOf()), amount(1), this.#held(src.forced ?? src.takes!) === 'wait', src.takes ? this.#held(src.takes) === 'wait' : 0]);
    if (this.#facts?.key === key) return this.#facts;
    const steps = new Map<string, Fact | null>(), forced = src.forced ? this.#held(src.forced) : 'none', takes = src.takes ? this.#held(src.takes) : 'none', parts = src.lead.parts?.() ?? null;
    const kind = src.forced?.kind ?? 'takes', rated: (readonly [Step, Fact | null])[] = [];
    let most: { step: Step; usd: number; said: number } | null = null, biggest = 0;
    for (const w of this.#walks) {
      const edges = sel.edges[w.way] ?? [];
      for (let i = 0; i + 1 < edges.length; i++) {
        const a = edges[i]!.at, b = edges[i + 1]!.at, stretch: Walk = { way: w.way, near: a, far: b };
        const amt = (h: Held): { usd: number; said: number } | null => typeof h === 'object' ? { usd: between(h.usd, w.way, a, b), said: between(h.said, w.way, a, b) } : null;
        const f = amt(forced), fact = stepFact({ kind, forced: f, takes: amt(takes), largest: src.lead.largest?.(stretch)?.one ?? null,
          parts: parts ? { liq: between(parts.liq.usd, w.way, a, b), stops: between(parts.stops.usd, w.way, a, b) } : null }, figureWithUnit, v => this.#price(v));
        steps.set(`${w.way}:${i}`, fact); rated.push([{ way: w.way, i }, fact]);
        if (f && f.usd > (most?.usd ?? 0)) most = { step: { way: w.way, i }, usd: f.usd, said: f.said };
        biggest = Math.max(biggest, f?.usd ?? 0, amt(takes)?.usd ?? 0);
      }
    }
    // A fact leads only about a step that holds a tenth of the busiest step at least: a strong word about crumbs misleads.
    const one = this.#steps().length === 1, best = restFact(rated, REST_FLOOR * biggest);
    let rest = '';
    if (one) {
      // One step is the whole selection: what is in it, if only a few, else its fact.
      const w = this.#walks[0]!, l = src.lead.largest?.(w), total = typeof forced === 'object' ? metBy(forced.usd, w, w.far) : 0;
      rest = (l && fewWords(kind, l.count, l.one, total, figureWithUnit, v => this.#price(v))) ?? best?.[1].text ?? '';
    } else if (best) rest = this.#onStep(best[0], best[1].text);
    else if (most && most.usd > 0) rest = t('{range} holds the most: {amount}', { range: this.#range(most.step), amount: figureWithUnit(most.said) });
    this.#facts = { key, steps, rest };
    return this.#facts;
  }
  /** What a step holds in words, for the step lit where it has no fact: the lead group's levels and take profits. */
  #stepWords(step: Step, held: Map<string, Held>): string {
    const src = this.#factSource(), e = this.#sel?.edges[step.way], w = this.#walks.find(x => x.way === step.way);
    if (!src || !e || !w) return '';
    return [src.forced, src.takes].flatMap(c => {
      const h = c && held.get(c.key); if (!c || !h) return [];
      const v = typeof h === 'object' ? amount(between(h.said, w.way, e[step.i]!.at, e[step.i + 1]!.at)) : h === 'wait' ? '…' : '—', m = metWords(c.kind, w.way);
      return [`${m.before}${v}${m.after}`];
    }).join(' · ');
  }
  #range(step: Step): string { const e = this.#sel?.edges[step.way] ?? []; return t('{from} to {to}', { from: pctText(e[step.i]?.pct ?? 0), to: pctText(e[step.i + 1]?.pct ?? 0) }); }
  /** A step's words after its range, and the group they are of where several stand side by side. */
  #onStep(step: Step, text: string): string {
    const g = this.#groups().length > 1 ? this.#factSource()?.lead.column.group : null, label = g ? `${this.#range(step)} · ${groupName(g)}` : this.#range(step);
    return text ? t('{label}: {text}', { label, text }) : label;
  }

  /** The words, the fact and the table, written only where they changed. */
  #say(): void {
    const words = this.#words, foot = this.#foot, sel = this.#sel, p = this.host.palette();
    if (!words || !foot || !sel) return;
    const shown = this.#shown(), all = this.#cols.map(r => r.column), groups = this.#groups(), lead = this.#lead(this.#cols);
    const on = (c: TableCol): boolean => this.#on.has(c.source);
    const forcedOn = this.#tcols.filter(c => c.kind !== 'takes' && on(c)), takesOn = this.#tcols.filter(c => c.kind === 'takes' && on(c));
    const held = new Map(this.#tcols.map(c => [c.key, this.#held(c)]));
    const total = (c: TableCol, w: Walk): Held | number => { const h = held.get(c.key)!; return typeof h === 'object' ? metBy(h.said, w, w.far) : h; };
    const text = (v: Held | number): string => typeof v === 'number' ? amount(v) : v === 'wait' ? '…' : '—';
    // What each walk comes to: one column's figures named in full; several columns' kinds, their figures in the table. Judged by the table's
    // columns, not by those switched on, so a group switched off or on moves nothing.
    const forcedAll = this.#tcols.filter(c => c.kind !== 'takes'), takesAll = this.#tcols.filter(c => c.kind === 'takes');
    const solo = forcedAll.length <= 1 && takesAll.length <= 1;
    const says = this.#walks.map(w => {
      // A walk away from the price says how far its stretch lies from it, both ends: one figure next to a short stretch reads as its size.
      const far = this.#price(w.far), from = w.near !== sel.base, farPct = pctText(100 * (w.far - sel.base) / sel.base);
      const pct = from ? t('{from} to {to}', { from: pctText(100 * (w.near - sel.base) / sel.base), to: farPct }) : farPct;
      const head = w.way === 'up' ? (from ? t('If price rises from {from} to {to}', { from: this.#price(w.near), to: far }) : t('If price rises to {price}', { price: far }))
        : from ? t('If price falls from {from} to {to}', { from: this.#price(w.near), to: far }) : t('If price falls to {price}', { price: far });
      const side = w.way === 'up' ? 'short' : 'long';
      const lines = solo
        ? [...forcedAll, ...takesAll].map(c => ({ amount: text(total(c, w)), ...metWords(c.kind, w.way), color: ink(p, c.kind, w.way), tp: c.kind === 'takes' }))
        : [];
      const kinds = [...new Set(forcedAll.map(c => c.kind))], titles = solo ? [] : [
        ...(kinds.length === 1 && kinds[0] !== 'book' ? [{ text: sideTitle(kinds[0]!, side), color: ink(p, kinds[0]!, w.way) }] : []),
        ...(takesAll.length ? [{ text: sideTitle('takes', side), color: ink(p, 'takes', w.way) }] : []),
      ];
      return { head, pct, way: w.way, lines, titles };
    });
    write(words, JSON.stringify(says), () => says.map(x => el('div', { class: 'lb-say' },
      el('div', { class: 'lb-if' }, this.#walks.length > 1 ? `${x.way === 'up' ? '▲' : '▼'} ` : '', x.head, el('span', { class: 'lb-pct' }, ` ${x.pct}`)),
      ...x.lines.map(l => line(l)),
      ...(x.titles.length ? [el('div', { class: 'lb-titles' }, ...x.titles.map(ti => { const n = el('span', { class: 'lb-what' }, ti.text); n.style.setProperty('--ink', ti.color); return n; }))] : []))));
    // The few large positions, over the whole selection.
    const bigs = lead ? this.#walks.flatMap(w => { const b = lead.big!(w); return b ? [{ text: `${this.#walks.length > 1 ? `${w.way === 'up' ? '▲' : '▼'} ` : ''}${bigWords(lead.column.kind, b)}`, color: ink(p, lead.column.kind, w.way) }] : []; }) : [];
    const whose = lead && this.#cols.length > 1 && bigs.length ? columnName(lead.column, all) : '';
    if (this.#big) { setHidden(this.#big, !bigs.length); write(this.#big, JSON.stringify([whose, bigs]), () => [...(whose ? [el('span', { class: 'lb-whose' }, whose)] : []), ...bigs.map(b => { const n = el('div', { class: 'lb-few' }, b.text); n.style.setProperty('--ink', b.color); return n; })]); }
    // The fact: the pointer's reading, the step lit, or the strongest at rest.
    const facts = this.#allFacts(), steps = this.#steps().length, litStep = this.#litStep();
    let said = '';
    if (this.#probe !== null) {
      const w = this.#walks.find(x => this.#at[x.way] === within(x, this.#probe!)) ?? this.#walks[0]!, at = this.#at[w.way]!;
      // Several groups: each group's levels, and the take profits of the group the picture draws them for (six figures do not fit two lines).
      const tpLead = groups.length > 1 ? this.#lead(this.#shown())?.column.group : undefined;
      const figs = [...forcedOn, ...takesOn.filter(c => tpLead === undefined || c.group === tpLead)].map(c => {
        const h = held.get(c.key)!, v = typeof h === 'object' ? amount(metBy(h.said, w, at)) : text(h);
        if (solo) { const m = metWords(c.kind, w.way); return `${m.before}${v}${m.after}`; }
        return `${c.kind === 'takes' ? `${groups.length > 1 ? `${c.group ? groupName(c.group) : ''} ` : ''}${kindName('takes')}` : columnName(this.#col(c.source)!.column, all)} ${v}`;
      });
      const head = w.way === 'up' ? t('If price rises to {price}', { price: this.#price(at) }) : t('If price falls to {price}', { price: this.#price(at) });
      said = t('{label}: {text}', { label: head, text: figs.join(' · ') });
    } else if (litStep && steps > 1) {
      const f = facts?.steps.get(`${litStep.way}:${litStep.i}`);
      said = f ? this.#onStep(litStep, f.text) : this.#onStep(litStep, this.#stepWords(litStep, held));
    } else said = facts?.rest ?? '';
    const fact = this.#fact;
    // Kept in its place where anything can come to say there (a probe, a step lit); one step with nothing to say takes no room.
    if (fact) { setHidden(fact, (!facts && this.#probe === null) || (steps < 2 && !said)); if (fact.textContent !== said) fact.textContent = said; }
    // The steps: hidden where the whole selection is one.
    this.#writeTable(groups, held, steps > 1);
    // Kept in its place when there is nothing to play, so the words beside it never wrap anew.
    if (this.#again) { const none = steps < 2 || ![...held.values()].some(h => typeof h === 'object'); this.#again.classList.toggle('gone', none); this.#again.disabled = none; }
    // What they say of each other, what stands between the price and the selection, and what the figures are.
    const notes: string[] = [];
    const totals = this.#walks.map(w => forcedOn.map(c => { const v = total(c, w); return { column: this.#col(c.source)!.column, name: columnName(this.#col(c.source)!.column, all), value: typeof v === 'number' ? v : 0 }; }));
    if (forcedOn.length > 1) for (const [wi, w] of this.#walks.entries()) {
      const s = compareWords(totals[wi]!);
      if (s) notes.push(this.#walks.length > 1 ? `${w.way === 'up' ? '▲' : '▼'} ${s}` : s);
    }
    const w = this.#walks[0], first = forcedOn[0] && held.get(forcedOn[0].key);
    if (forcedOn.length === 1 && this.#walks.length === 1 && w && typeof first === 'object') {
      const before = between(first.said, w.way, sel.base, w.near);
      if (before > 0) notes.push(t('Before your selection: {amount}', { amount: amount(before) }));
    }
    if (steps > 1) notes.push(t('Steps of {size} from {price}', { size: `${String(sel.size)}%`, price: this.#price(sel.base) }));
    if (steps > 1) notes.push(t('Figures in {unit}', { unit: inCoins() ? this.host.coin() : 'USD' }));
    const asOf = Math.min(...shown.map(r => r.asOf() ?? Infinity));
    if (Number.isFinite(asOf)) notes.push(t('Snapshot {time}', { time: clock(asOf) }));
    const note = notes.join(' · ');
    if (foot.textContent !== note) foot.textContent = note;
    const at = this.#probe ?? (litStep ? this.#at[litStep.way] : this.#at[this.#walks[0]?.way ?? 'up']);
    if (this.#canvas && at !== undefined) { this.#canvas.setAttribute('aria-valuenow', String(Math.round(at))); this.#canvas.setAttribute('aria-valuetext', this.#price(at)); }
  }

  /** The table: built only when what it says changed; the step lit and the groups left out are classes, so a press keeps its place. */
  #writeTable(groups: { group: BandColumn['group']; cols: TableCol[] }[], held: Map<string, Held>, shown: boolean): void {
    const table = this.#table, sel = this.#sel, p = this.host.palette(); if (!table || !sel) return;
    setHidden(table, !shown);
    if (!shown) return;
    const several = groups.length > 1, all = this.#cols.map(r => r.column);
    const cells = new Map<string, { at: string[]; upTo: string[]; zero: boolean[] }>();
    for (const w of this.#walks) for (const c of this.#tcols) {
      const h = held.get(c.key)!, edges = sel.edges[w.way] ?? [], n = edges.length - 1;
      if (typeof h !== 'object') { const s = h === 'wait' ? '…' : '—'; cells.set(`${w.way}|${c.key}`, { at: Array(n).fill(s), upTo: Array(n).fill(''), zero: Array(n).fill(true) }); continue; }
      const { at, upTo } = stepAmounts(h.said, w, edges), usd = stepAmounts(h.usd, w, edges).at;
      cells.set(`${w.way}|${c.key}`, { at: at.map(figure), upTo: upTo.map(figure), zero: usd.map(v => !(v > 0)) });
    }
    // Several groups side by side leave each column little room: the short names the phone's Liq tab uses.
    const name = (c: TableCol): string => c.kind === 'book' ? t('Order book') : several ? (c.kind === 'takes' ? t('TP') : c.kind === 'liq' ? t('Liq') : kindName(c.kind))
      : c.kind === 'takes' ? kindName('takes') : columnName(this.#col(c.source)!.column, all);
    const rows = this.#rows(), data = { several, groups: groups.map(g => [g.group, g.cols.map(name)]), rows: rows.map(r => [r.way, r.i, ...this.#tcols.map(c => { const x = cells.get(`${r.way}|${c.key}`)!; return [x.at[r.i], x.upTo[r.i], x.zero[r.i]]; })]), base: sel.base, ink: [p.candleUp, p.candleDown, p.bid, p.ask] };
    write(table, JSON.stringify(data), () => {
      const head: Node[] = [];
      if (several) head.push(el('tr', { class: 'lb-groups' }, el('th', { class: 'lb-st' }),
        ...groups.map((g, gi) => { const b = el('button', { class: 'lb-grp', type: 'button' }, g.group ? groupName(g.group) : t('Order book')); b.dataset.group = String(g.group);
          // Underlined in its curve's dash in the picture, so a name points at its line.
          b.style.textDecorationStyle = (['solid', 'dashed', 'dotted', 'wavy'] as const)[this.#dash(g.cols[0]!.source)]!; const th = el('th', { colSpan: g.cols.length }, b); if (gi) th.classList.add('lb-gap'); return th; })));
      head.push(el('tr', { class: 'lb-kinds' }, el('th', { class: 'lb-st' }, el('b', {}, t('In step')), el('span', {}, t('Up to here'))),
        ...groups.flatMap((g, gi) => g.cols.map((c, ci) => { const label = c.kind === 'both' ? name(c).replace(/\s*\+\s*/, '\u00A0+ ') : name(c), th = el('th', {}, label); if (c.kind === 'both') th.classList.add('lb-both'); if (gi && !ci) th.classList.add('lb-gap'); return th; }))));
      const body: Node[] = [];
      let last: Way | null = null;
      for (const r of rows) {
        if (last === 'up' && r.way === 'down') body.push(el('tr', { class: 'lb-price' }, el('td', { colSpan: this.#tcols.length + 1 }, el('div', { class: 'lb-rule' }, t('Price {price}', { price: this.#price(sel.base) })))));
        last = r.way;
        const e = sel.edges[r.way]![r.i + 1]!, tr = el('tr', {}, el('th', { class: 'lb-st' }, el('b', {}, pctText(e.pct)), el('span', {}, this.#price(e.at))));
        tr.dataset.step = `${r.way}:${r.i}`;
        groups.forEach((g, gi) => g.cols.forEach((c, ci) => {
          const x = cells.get(`${r.way}|${c.key}`)!, b = el('b', {}, x.at[r.i]!), td = el('td', {}, b, el('span', {}, x.upTo[r.i]!));
          if (!x.zero[r.i]) b.style.setProperty('--ink', ink(p, c.kind, r.way)); else b.classList.add('zero');
          td.dataset.col = c.key;
          if (gi && !ci) td.classList.add('lb-gap');
          tr.append(td);
        }));
        body.push(tr);
      }
      return [el('table', {}, el('thead', {}, ...head), el('tbody', {}, ...body))];
    });
    // The step lit, the step pinned, and the groups left out (dimmed in place: nothing moves under the pointer).
    const active = this.#litStep();
    for (const tr of table.querySelectorAll<HTMLElement>('tr[data-step]')) {
      const [way, i] = tr.dataset.step!.split(':'), s: Step = { way: way as Way, i: Number(i) };
      const lit = sameStep(active, s), pinned = sameStep(this.#pinned, s);
      if (tr.classList.contains('lit') !== lit) tr.classList.toggle('lit', lit);
      if (tr.classList.contains('pinned') !== pinned) tr.classList.toggle('pinned', pinned);
    }
    for (const node of table.querySelectorAll<HTMLElement>('[data-col]')) { const c = this.#tcols.find(x => x.key === node.dataset.col), off = !!c && !this.#on.has(c.source); if (node.classList.contains('off') !== off) node.classList.toggle('off', off); }
    for (const b of table.querySelectorAll<HTMLElement>('[data-group]')) { const g = b.dataset.group, on = this.#tcols.some(c => String(c.group) === g && this.#on.has(c.source)); b.setAttribute('aria-pressed', String(on)); b.dataset.tip = on ? t('Leave out of the picture') : t('Add to the picture'); }
  }
  /** A group in or out of the picture: every column of it; one at least stays. */
  #toggle(group: string): void {
    const keys = new Set(this.#tcols.filter(c => String(c.group) === group).map(c => c.source));
    if ([...keys].some(k => this.#on.has(k))) { if ([...this.#on].some(k => !keys.has(k))) for (const k of keys) this.#on.delete(k); } else for (const k of keys) this.#on.add(k);
    this.#facts = null;
    this.#frame();
  }

  /** A column's dash, by its place among the columns frozen at the selection: switching a group out leaves the others' dashes as they were. */
  #dash(key: string): number { return Math.max(0, this.#cols.findIndex(r => r.key === key)) % DASH.length; }

  #draw(): void {
    const canvas = this.#canvas, sel = this.#sel; if (!canvas || !sel) return;
    const W = canvas.clientWidth || 340, dpr = pixelRatio(), ctx = canvas.getContext('2d'); if (!ctx) return;
    if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) { canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr); }
    const p = this.host.palette(), shown = this.#shown(), reads = shown.map(r => r.read(sel.lo, sel.hi)?.usd ?? null);
    // Each group's take profits on the same scale (a small amount reads small), in the dash of its group's first column.
    // With several groups, only the leading group's take profits: six curves tangle, and the table has every group's.
    const tpGroup = this.#groups().length > 1 ? this.#lead(shown)?.column.group : undefined;
    const tps = this.#tcols.filter(c => c.kind === 'takes' && this.#on.has(c.source) && (tpGroup === undefined || c.group === tpGroup)).flatMap(c => {
      const h = this.#held(c), dash = this.#dash(this.#cols.find(r => r.column.group === c.group && r.column.kind !== 'takes')?.key ?? c.source);
      return typeof h === 'object' && !shown.some(r => r.key === c.source && r.column.kind === 'takes') ? [{ s: h.usd, dash }] : [];
    });
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
    const strips = shown.length * (STRIP + STRIP_GAP), right = W - AXIS - strips - 6, left = 6, wide = right - left;
    const top = 8, foot = H - 8;
    ctx.strokeStyle = p.line; ctx.lineWidth = 1; ctx.beginPath();
    for (const y of [top, foot]) { ctx.moveTo(0, Math.round(y) + 0.5); ctx.lineTo(W - AXIS + 4, Math.round(y) + 0.5); }
    ctx.stroke();
    // The step lit, across the picture, and every step's edge.
    const step = this.#litStep(), lit = step ? sel.edges[step.way] : null;
    if (step && lit) { const a = this.#yOf(lit[step.i]!.at), b = this.#yOf(lit[step.i + 1]!.at); ctx.fillStyle = p.text; ctx.globalAlpha = 0.08; ctx.fillRect(0, Math.min(a, b), W - AXIS + 4, Math.abs(b - a)); ctx.globalAlpha = 1; }
    const marks: { y: number; text: string }[] = [];
    ctx.strokeStyle = p.line; ctx.setLineDash([2, 3]); ctx.beginPath();
    for (const w of this.#walks) for (const e of (sel.edges[w.way] ?? []).slice(1, -1)) { const y = Math.round(this.#yOf(e.at)) + 0.5; ctx.moveTo(0, y); ctx.lineTo(W - AXIS + 4, y); marks.push({ y, text: pctText(e.pct) }); }
    ctx.stroke(); ctx.setLineDash([]);
    // Every column on one scale, both ways: a small one reads small.
    const curves = this.#walks.map(w => reads.map(s => s ? curve(s, w, SAMPLES) : null)), tpCurves = this.#walks.map(w => tps.map(x => curve(x.s, w, SAMPLES)));
    const max = Math.max(1e-9, ...curves.flat().map(c => c ? c[SAMPLES]! : 0), ...tpCurves.flat().map(c => c[SAMPLES]!)), xOf = (v: number): number => left + wide * 0.97 * v / max;
    const stroke = (c: Float64Array, w: Walk, from: number, to: number): void => { ctx.beginPath(); for (let k = from; k <= to; k++) { const x = xOf(c[k]!), y = this.#yOf(along(w, k / SAMPLES)); if (k === from) ctx.moveTo(x, y); else ctx.lineTo(x, y); } };
    this.#walks.forEach((w, wi) => {
      const at = this.#at[w.way]!, share = w.far === w.near ? 1 : (at - w.near) / (w.far - w.near), reach = Math.floor(share * SAMPLES);
      shown.forEach((r, i) => {
        const c = curves[wi]![i]; if (!c) return;
        const color = ink(p, r.column.kind, w.way), met = between(reads[i]!, w.way, w.near, at);
        // What price has met: filled from the near side to the line.
        ctx.fillStyle = color; ctx.globalAlpha = shown.length > 1 ? 0.09 : 0.24;
        ctx.beginPath(); ctx.moveTo(left, this.#yOf(w.near));
        for (let k = 0; k <= reach; k++) ctx.lineTo(xOf(c[k]!), this.#yOf(along(w, k / SAMPLES)));
        ctx.lineTo(xOf(met), this.#yOf(at)); ctx.lineTo(left, this.#yOf(at)); ctx.closePath(); ctx.fill();
        // The whole of the running sum, faint past the line.
        ctx.strokeStyle = color; ctx.setLineDash([...DASH[this.#dash(r.key)]!]);
        ctx.globalAlpha = 0.3; ctx.lineWidth = 1.25; stroke(c, w, 0, SAMPLES); ctx.stroke();
        ctx.globalAlpha = 1; ctx.lineWidth = 2; stroke(c, w, 0, reach); ctx.lineTo(xOf(met), this.#yOf(at)); ctx.stroke();
        ctx.setLineDash([]);
      });
      // The take profits: a thinner line in their own colour, no fill.
      tps.forEach((x, j) => {
        const c = tpCurves[wi]![j]!, color = ink(p, 'takes', w.way);
        ctx.strokeStyle = color; ctx.setLineDash([...DASH[x.dash]!]);
        ctx.globalAlpha = 0.3; ctx.lineWidth = 1; stroke(c, w, 0, SAMPLES); ctx.stroke();
        ctx.globalAlpha = 0.95; ctx.lineWidth = 1.5; stroke(c, w, 0, reach); ctx.lineTo(xOf(between(x.s, w.way, w.near, at)), this.#yOf(at)); ctx.stroke();
        ctx.setLineDash([]);
      });
    });
    // The few large positions of one column: each a bright jump of its running sum, as long as it is large.
    const lead = this.#lead(shown), li = lead ? shown.indexOf(lead) : -1, jumps: { x0: number; x1: number; y: number; text: string; met: boolean }[] = [];
    if (lead && reads[li]) for (const w of this.#walks) {
      const big = lead.big!(w); if (!big) continue;
      const line = this.#yOf(this.#at[w.way]!), color = ink(p, lead.column.kind, w.way);
      for (const o of big.ones) {
        const y = this.#yOf((o.lo + o.hi) / 2), x1 = xOf(between(reads[li]!, w.way, w.near, w.way === 'up' ? o.hi : o.lo)), x0 = Math.max(left, x1 - wide * 0.97 * o.usd / max);
        const met = w.way === 'up' ? y >= line - 0.5 : y <= line + 0.5;
        ctx.strokeStyle = color; ctx.lineCap = 'round';
        ctx.globalAlpha = met ? 1 : 0.35; ctx.lineWidth = 6; ctx.beginPath(); ctx.moveTo(x0 + Math.min(3, (x1 - x0) / 2), y); ctx.lineTo(x1 - Math.min(3, (x1 - x0) / 2), y); ctx.stroke();
        ctx.lineCap = 'butt';
        jumps.push({ x0, x1, y, text: amount(o.said), met });
      }
    }
    ctx.globalAlpha = 1;
    // The levels themselves, as the stripe shows them: dim ahead of the line, lit where it has been. One column alone has them as bars too.
    const px = 2, rows = Math.floor((foot - top) / px), x0 = W - AXIS - strips;
    let most = 1e-9;
    const cells = shown.map((_r, i) => this.#walks.map(w => {
      const s = reads[i], out = new Float64Array(rows);
      if (s) for (let k = 0; k < rows; k++) {
        const a = within(w, this.#priceAt(top + k * px)), b = within(w, this.#priceAt(top + (k + 1) * px));
        out[k] = a === b ? 0 : between(s, w.way, a, b); if (out[k]! > most) most = out[k]!;
      }
      return out;
    }));
    // The take profits drawn count in the scale too: a sliver of liquidations beside a wall of take profits reads as a sliver.
    for (const x of tps) for (const w of this.#walks) for (let k = 0; k < rows; k++) {
      const a = within(w, this.#priceAt(top + k * px)), b = within(w, this.#priceAt(top + (k + 1) * px)), v = a === b ? 0 : between(x.s, w.way, a, b);
      if (v > most) most = v;
    }
    shown.forEach((r, i) => {
      const x = x0 + i * (STRIP + STRIP_GAP);
      ctx.fillStyle = p.line; ctx.globalAlpha = 0.25; ctx.fillRect(x, top, STRIP, foot - top);
      this.#walks.forEach((w, wi) => {
        const line = this.#yOf(this.#at[w.way]!);
        ctx.fillStyle = ink(p, r.column.kind, w.way);
        for (let k = 0; k < rows; k++) {
          const v = cells[i]![wi]![k]!; if (!(v > 0)) continue;
          const y = top + k * px, heat = 0.16 + 0.84 * Math.sqrt(v / most), behind = w.way === 'up' ? y >= line : y <= line;
          ctx.globalAlpha = Math.min(1, heat * (behind ? 0.95 : 0.35)); ctx.fillRect(x, y, STRIP, px);
          if (shown.length === 1) { const len = (wide * 0.3) * v / most; ctx.globalAlpha = behind ? 0.85 : 0.35; ctx.fillRect(x - 3 - len, y, len, px - 0.5); }
        }
      });
    });
    ctx.globalAlpha = 1;
    // Each large position's size by its jump, where nothing else is written.
    ctx.font = '600 10.5px ui-sans-serif, system-ui, sans-serif'; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    const told: { x: number; y: number; w: number }[] = [], now = sel.lo < sel.base && sel.base < sel.hi ? this.#yOf(sel.base) : null;
    for (const j of jumps) {
      const tw = ctx.measureText(j.text).width, y0 = j.y - 12 < top + 4 ? j.y + 12 : j.y - 12, x = Math.max(left + 2, Math.min(right - tw - 2, (j.x0 + j.x1 - tw) / 2));
      const y = [y0, 2 * j.y - y0].find(v => v > top + 5 && v < foot - 5 && (now === null || Math.abs(v - now) > 8) && told.every(o => Math.abs(o.y - v) > 12 || x > o.x + o.w + 4 || o.x > x + tw + 4));
      if (y === undefined) continue;
      told.push({ x, y, w: tw });
      ctx.globalAlpha = j.met ? 1 : 0.5; ctx.lineJoin = 'round'; ctx.strokeStyle = p.panel; ctx.lineWidth = 4; ctx.strokeText(j.text, x, y); ctx.fillStyle = p.text; ctx.fillText(j.text, x, y);
    }
    ctx.globalAlpha = 1;
    // The prices, the price now where it is inside, the steps' distances where there is room, and the line.
    ctx.font = '10.5px ui-sans-serif, system-ui, sans-serif'; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    const moved = this.#walks.filter(w => this.#at[w.way] !== w.far && this.#at[w.way] !== w.near), lines = moved.map(w => this.#yOf(this.#at[w.way]!)), taken: number[] = [...lines];
    const clear = (y: number): boolean => taken.every(l => Math.abs(l - y) > 13);
    const label = (text: string, y: number, color: string): void => { if (!clear(y)) return; taken.push(y); ctx.fillStyle = color; ctx.fillText(text, W - AXIS + 8, y); };
    for (const v of [sel.hi, sel.lo]) label(this.#price(v), Math.min(foot - 5, Math.max(top + 5, this.#yOf(v))), p.muted);
    if (this.#walks.length > 1) {
      const y = Math.round(this.#yOf(sel.base)) + 0.5;
      ctx.strokeStyle = p.muted; ctx.lineWidth = 1; ctx.setLineDash([4, 3]); ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W - AXIS + 4, y); ctx.stroke(); ctx.setLineDash([]);
      label(t('Price'), y, p.muted);
    }
    for (const m of marks) label(m.text, m.y, p.muted);
    for (const w of moved) {
      const wi = this.#walks.indexOf(w), y = Math.round(this.#yOf(this.#at[w.way]!)) + 0.5;
      ctx.strokeStyle = p.text; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W - AXIS + 4, y); ctx.stroke();
      ctx.fillStyle = p.text; ctx.fillRect(W - AXIS + 4, y - 8, AXIS - 4, 16);
      ctx.fillStyle = p.panel; ctx.fillText(this.#price(this.#at[w.way]!), W - AXIS + 8, y + 0.5);
      shown.forEach((r, i) => {
        if (!curves[wi]![i]) return;
        const x = xOf(between(reads[i]!, w.way, w.near, this.#at[w.way]!));
        ctx.fillStyle = p.panel; ctx.strokeStyle = ink(p, r.column.kind, w.way); ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, 3.5, 0, 7); ctx.fill(); ctx.stroke();
      });
    }
  }

  /** On the chart, over everything (the pointer's layer): the selected columns, the rest of them dimmed, the step lit and the line. */
  paint(ctx: CanvasRenderingContext2D): void {
    const d = this.#drag?.moved ? this.#drag : null, sel = this.#sel, p = this.host.palette(), ph = this.host.plotH();
    if (!d && !sel) return;
    const drawn = this.host.regions(), regions = d ? d.picked : drawn.filter(r => this.#on.has(r.key));
    if (!regions.length) return;
    const ya = d ? d.y : this.host.yOf(sel!.hi), yb = d ? d.y1 : this.host.yOf(sel!.lo);
    const top = Math.max(0, Math.min(ya, yb)), foot = Math.min(ph, Math.max(ya, yb));
    const step = this.#litStep(), edges = step && sel ? sel.edges[step.way] : null;
    ctx.save();
    for (const r of regions) {
      ctx.globalAlpha = 0.6; ctx.fillStyle = p.panel;
      const under = Math.max(r.top, foot);
      if (top > r.top) ctx.fillRect(r.x0, r.top, r.x1 - r.x0, Math.min(top, ph) - r.top);
      if (under < ph) ctx.fillRect(r.x0, under, r.x1 - r.x0, ph - under);
      if (foot <= top) continue;
      if (!d) for (const w of this.#walks) {
        const a = this.host.yOf(w.near), b = this.host.yOf(this.#at[w.way]!), y0 = Math.max(r.top, Math.min(a, b)), y1 = Math.min(ph, Math.max(a, b));
        if (y1 > y0) { ctx.globalAlpha = 0.16; ctx.fillStyle = ink(p, r.column.kind, w.way); ctx.fillRect(r.x0, y0, r.x1 - r.x0, y1 - y0); }
      }
      if (!d && step && edges) {
        const a = this.host.yOf(edges[step.i]!.at), b = this.host.yOf(edges[step.i + 1]!.at), y0 = Math.max(r.top, Math.min(a, b)), y1 = Math.min(ph, Math.max(a, b));
        if (y1 > y0) { ctx.globalAlpha = 0.22; ctx.fillStyle = ink(p, r.column.kind, step.way); ctx.fillRect(r.x0, y0, r.x1 - r.x0, y1 - y0); }
      }
      ctx.globalAlpha = 1; ctx.strokeStyle = p.text; ctx.lineWidth = 1.5; const head = Math.max(top, r.top); if (foot > head) ctx.strokeRect(r.x0 + 0.75, head + 0.75, Math.max(1, r.x1 - r.x0 - 1.5), Math.max(1, foot - head - 1.5));
    }
    const x0 = Math.min(...regions.map(r => r.x0)), x1 = Math.max(...regions.map(r => r.x1));
    ctx.font = '600 10.5px ui-sans-serif, system-ui, sans-serif'; ctx.textBaseline = 'middle'; ctx.textAlign = 'right';
    const pill = (price: number, y: number): void => {
      const text = this.#price(price), w = ctx.measureText(text).width + 10, x = Math.max(w + 2, x0 - 4);
      ctx.globalAlpha = 1; ctx.fillStyle = p.text; ctx.fillRect(x - w, y - 8, w, 16); ctx.fillStyle = p.panel; ctx.fillText(text, x - 5, y + 0.5);
    };
    if (d) { if (foot - top >= 18) { pill(this.host.pOf(top), top); pill(this.host.pOf(foot), foot); } }
    else {
      const drawnPrices = new Set<number>();
      const guide = (price: number): void => {
        if (drawnPrices.has(price)) return;
        const y = Math.round(this.host.yOf(price)) + 0.5;
        if (y < 0 || y > ph) return;
        drawnPrices.add(price);
        ctx.globalAlpha = 1; ctx.strokeStyle = p.text; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(x0 - 4, y); ctx.lineTo(x1, y); ctx.stroke();
        pill(price, y);
      };
      for (const w of this.#walks) {
        if (this.#at[w.way] === w.far || this.#at[w.way] === w.near) continue;
        guide(this.#at[w.way]!);
      }
      if (step && edges) {
        // Also frame a lit step whose far edge is the walk's own end, so hovering the outermost row lights up visibly on the chart too.
        const a = edges[step.i]!.at, b = edges[step.i + 1]!.at;
        guide(b);
        const ya = Math.round(this.host.yOf(a)) + 0.5;
        if (ya >= 0 && ya <= ph && !drawnPrices.has(a)) {
          ctx.globalAlpha = 0.7; ctx.strokeStyle = p.text; ctx.lineWidth = 1; ctx.setLineDash([4, 3]);
          ctx.beginPath(); ctx.moveTo(x0, ya); ctx.lineTo(x1, ya); ctx.stroke();
          ctx.setLineDash([]);
        }
      }
    }
    ctx.restore();
  }
}

/** A size with its unit, as the facts write one. */
const figureWithUnit = (said: number): string => amount(said);
/** The element's children, written only when what they say changed. */
function write(node: HTMLElement, key: string, make: () => Node[]): void {
  if (node.dataset.said === key) return;
  node.dataset.said = key; node.replaceChildren(...make());
}
function line(x: { amount: string; before: string; after: string; color: string; tp: boolean }): HTMLElement {
  const n = el('strong', { class: 'lb-n' }, x.amount); n.style.setProperty('--ink', x.color);
  return el('div', { class: `lb-met${x.tp ? ' tp' : ''}` }, ...(x.before ? [x.before] : []), n, x.after);
}
