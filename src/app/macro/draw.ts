import { t, tc, tn } from '../i18n.ts';
import { el, setHidden } from '../dom.ts';
import { compactBar, isCoarse } from '../device.ts';
import { openMenu, type MenuItem } from '../menu.ts';
import { openPanel, type Panel } from '../ui.ts';
import type { KeyTag } from '../keylevels/paint.ts';
import { DrawController, type DrawHost } from '../draw/controller.ts';
import { glyph, iconButton, magnetWord, pictureOf, type GlyphName } from '../draw/bar.ts';
import { lone } from '../ui/lone.ts';
import { countsGrowth, strokesOf, type Projection, type Pt } from '../draw/geometry.ts';
import { MAGNET_MODES, MAGNET_PX } from '../draw/magnet.ts';
import type { Anchor, Drawing } from '../draw/model.ts';
import { colorOf, paintDrawing, paintDrawings, paintEditing } from '../draw/paint.ts';
import { browserStore } from '../draw/storage.ts';
import { ENTRIES, entryFor, entryOf, toolOf, type Entry } from '../draw/kit/all.ts';
import type { Evidence } from '../draw/kit/evidence.ts';
import { loadKit, type KitEnv } from '../draw/kit/hook.ts';
import { countOf, pointsFor, sampleFor } from '../draw/kit/own.ts';
import { placeFor } from '../draw/kit/auto.ts';
import { FAMILIES, familyName, type Family } from '../draw/kit/tool.ts';
import { DAY, barAt, dayAt } from './candles.ts';
import type { ChartTools } from './chart.ts';
import { dayWords, macroPrice, multipleText } from './dates.ts';
import { DrawCard } from './draw-card.ts';
import { ToolFly } from './draw-fly.ts';
import { magnetPanel } from './draw-magnet.ts';
import { paintCaught, paintHits, paintReach, paintRings } from './draw-over.ts';
import { catchOn, type MacroTarget, type Scene } from './magnet.ts';
import type { MacroPage } from './page.ts';

/**
 * Drawing in the Macro view: a rail of tool families beside the chart, a fly-out that shows a tool on the chart before it is chosen, the magnet
 * that knows which turns matter, the next step at the chart's foot and the card of the drawing selected. The drawings are the live view's own
 * (draw/controller.ts, draw/storage.ts), kept once for both; the tools are the toolbox's (draw/kit/).
 */
const EXTRA = {
  all: '<path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4z"/><path d="M17 14v6M14 17h6"/>',
  back: '<path d="M9 13.5L4 8.5l5-5"/><path d="M4 8.5h10a6 6 0 0 1 0 12h-3"/>',
} as const;
/** A drawing alone on a key of the rail: its size, and its lines' weight. */
const RAIL = [18, 1.6] as const, railKey = (name: GlyphName, label: string, tip: string): HTMLButtonElement => iconButton(name, label, tip, 'draw-icon', ...RAIL);
/** The keys that take up a tool at once, with Alt (Option), as other charts have them. */
export const QUICK: Readonly<Record<string, string>> = { KeyT: 'trend', KeyH: 'level', KeyV: 'vline', KeyF: 'fibo', KeyM: 'measure', KeyB: 'zone', KeyN: 'note' };
export const quickOf = (id: string): string => { const k = Object.keys(QUICK).find(q => QUICK[q] === id); return k ? `Alt ${k.slice(3)}` : ''; };
const START: Readonly<Record<Family, string>> = { lines: 'trend', channels: 'regress', forks: 'fork-andrews', fib: 'fibo', gann: 'gannfan', waves: 'impulse', patterns: 'xabcd', cycles: 'cyclic', project: 'forecast', measure: 'measure', volume: 'avwap', forms: 'zone', notes: 'note' };

export class MacroDraw {
  readonly draw: DrawController;
  readonly rail = el('div', { class: 'draw-rail mc-rail', hidden: true, role: 'toolbar', ariaLabel: t('Drawing tools') });
  /** What floats over the chart: the fly-out, the next step and the card. A layer beside the chart, not in it, so its panels are glass where the page's are. */
  readonly root = el('div', { class: 'mc-drawing' });
  /** The tool looked at in the fly-out, where it would go on the chart. */
  preview: Drawing | null = null; #shown = false;
  /** The selected drawing's hits against luck, once the hand has let go of it. */
  evidence: { of: Drawing; is: Evidence | null } | null = null;
  readonly #fly: ToolFly; readonly #card: DrawCard;
  readonly #families = new Map<Family, HTMLButtonElement>();
  #all = el('button', { type: 'button', class: 'draw-icon mc-all', ariaLabel: t('All the tools'), tip: t('All the tools, with search') });
  #magnet = el('button', { type: 'button', class: 'draw-icon draw-magnet' });
  #undo = railKey('undo', t('Undo'), t('Undo (Ctrl+Z, ⌘Z on a Mac)')); #redo = railKey('redo', t('Redo'), t('Redo (Ctrl+Shift+Z or Ctrl+Y)'));
  #list = iconButton('list', '', t('Your drawings on this coin'), 'draw-icon draw-list-btn', 18, 1.6);
  #away = railKey('close', t('Close the drawing tools'), t('Close the drawing tools: the drawings stay on the chart'));
  #say = el('div', { class: 'draw-say mc-say', hidden: true, role: 'status' }); #sayText = el('span', {}); #sayGlyph = el('span', { class: 'mc-say-glyph' });
  #done = el('button', { type: 'button', class: 'draw-cancel', textContent: t('Done'), tip: t('Finish with the points placed (Enter)') });
  #back = el('button', { type: 'button', class: 'draw-cancel', textContent: t('Back'), tip: t('Undo the last point (Backspace)') });
  #cancel = el('button', { type: 'button', class: 'draw-cancel', textContent: t('Cancel'), tip: t('Stop using this tool (Esc)') });
  /** Out on a phone: asked for at each visit. */
  #phoneOut = false; #pointer: { q: Pt; touch: boolean } | null = null; #quiet = false; #judgeTimer = 0; #listOpen: { render(b: (tools: HTMLElement, body: HTMLElement) => void): void } | null = null;

  constructor(readonly page: MacroPage) {
    const { chart, settings } = page;
    const host: DrawHost = {
      view: chart.view, plotW: () => chart.plotW, plotH: () => chart.plotH, candleAt: () => null, closesOnly: () => false, wallsAt: () => [], restingAt: () => null,
      mark: () => page.days.n ? page.days.c[page.days.n - 1]! : 0, coin: () => page.coin, now: () => Date.now(), replaying: () => false, settings: () => settings.state.draw,
      reveal: () => settings.set({ draw: { ...settings.state.draw, shown: true } }),
      // A drawing is made in dollars on one stretch of time: what turns the chart into something else is put away for it.
      disarmOthers: () => { if (settings.state.fold) settings.set({ fold: '' }); if (settings.state.measure) page.measure(''); },
      focus: box => { const span = Math.max(box.t1 - box.t0, 30 * DAY); chart.go(box.t0 - span * 0.6, box.t1 + span * 0.6); }, inspect: () => {}, alert: () => Promise.resolve(false),
      // Following the pointer with a tool in hand draws only the canvas over the chart.
      redraw: () => { if (this.#quiet) chart.invalidateOver(); else chart.invalidate(); },
      catchAt: (q, mode, touch, axis, held) => catchOn(q, mode, touch, axis, held, this.scene(), settings.state.catches),
      ruler: () => settings.state.ruler === 'growth' && settings.state.scale === 'log' ? 'growth' : undefined, kit: () => this.env, drawnAt: () => page.asOf === null ? null : page.days.from + (page.asOf + 1) * DAY - 1,
    };
    this.draw = new DrawController(host, browserStore()); this.draw.open = true;
    this.#card = new DrawCard(this); this.#fly = new ToolFly(this);
    this.#build(); this.root.append(this.#fly.root, this.#card.root, this.#say);
    this.draw.onChange = () => this.sync();
    chart.tools = this.#tools(); chart.onMenu = (e, region) => { e.preventDefault(); if (region === 'plot') this.#menu(e); };
    if (typeof ResizeObserver === 'function') new ResizeObserver(() => this.#fit()).observe(chart.root);
    void loadKit().then(() => { this.sync(); chart.invalidate(); });
    this.sync();
  }

  // ---- what the tools read ---------------------------------------------------------------------------------------------------------

  get env(): KitEnv { const p = this.page, d = p.days; return { coin: p.coin, days: d.n ? d : null, turns: p.turnsFrom(0.08), now: d.n ? d.from + d.n * DAY : Date.now(), cost: p.coin === 'BTC' ? p.cost : null }; }
  /** What the magnet can catch on the chart as it stands. */
  scene(): Scene {
    const { page, draw } = this, { chart, days } = page, pr = chart.projection, held = draw.dragging ? draw.selected : null;
    return {
      days, turns: page.turnsFrom(0.02), pr, cost: page.coin === 'BTC' && page.settings.state.holders !== 'off' ? page.cost : null, halvings: page.settings.state.halvings && page.coin === 'BTC',
      bar: at => { const bars = chart.bars(), i = barAt(bars, at); return i < 0 ? null : { a: Math.max(0, dayAt(days, bars.t[i]!)), b: Math.min(days.n - 1, dayAt(days, bars.end[i]! - 1)) }; },
      level: draw.tool === 'level' || (draw.dragging && draw.get(draw.selected)?.kind === 'level'), from: this.#from(pr),
      marks: (q, room) => {
        const out: { name: string; own: boolean; strokes: { a: Pt; b: Pt }[]; points: readonly Anchor[] }[] = [], a = Math.max(0, dayAt(days, pr.t(q.x - room))), b = Math.min(days.n - 1, dayAt(days, pr.t(q.x + room)) + 1), step = Math.max(1, Math.floor((b - a) / 40));
        for (const l of chart.lines) { const strokes: { a: Pt; b: Pt }[] = []; let was: Pt | null = null; for (let i = a; i <= b; i += step) { const v = l.data[i]!, at = Number.isFinite(v) && v > 0 ? { x: pr.x(days.from + (i + 0.5) * DAY), y: pr.y(v) } : null; if (was && at) strokes.push({ a: was, b: at }); was = at; } if (strokes.length) out.push({ name: l.by === 1 ? l.name : `${l.name} ${multipleText(l.by)}`, own: false, strokes, points: [] }); }
        for (const d of draw.shown()) if (d.id !== held) out.push({ name: entryFor(d)?.name() ?? '', own: true, strokes: strokesOf(d, pr), points: d.points });
        return out;
      },
    };
  }
  /** The point a straight line in hand starts from: the first one placed, or the other end of one being turned. */
  #from(pr: Projection): Anchor | null {
    const { draw } = this, straight = (d: Pick<Drawing, 'kind' | 'tool' | 'ruler'>): boolean => (d.kind === 'trend' || d.kind === 'channel' || (d.kind === 'kit' && ['lines', 'channels'].includes(toolOf(d.tool)?.family ?? ''))) && (d.ruler === 'growth') === countsGrowth(pr);
    if (draw.tool) { const at = draw.draft?.points; return at?.length === 1 && straight(draw.drafted(at)) ? at[0]! : null; }
    const d = draw.dragging && draw.dragAxis === 'both' ? draw.get(draw.selected) : null; if (!d || d.points.length < 2 || !straight(d) || !this.#pointer) return null;
    const near = [...d.points].sort((a, b) => this.#away2(a, pr) - this.#away2(b, pr)); return near[near.length - 1]!;
  }
  #away2(q: Anchor, pr: Projection): number { const p = this.#pointer!.q; return Math.hypot(pr.x(q.t) - p.x, pr.y(q.p) - p.y); }

  // ---- the chart's side ------------------------------------------------------------------------------------------------------------

  #tools(): ChartTools {
    const d = this.draw, over = <T>(f: () => T): T => { this.#quiet = !d.dragging && !d.pen; try { return f(); } finally { this.#quiet = false; } };
    return {
      down: (x, y, touch) => { this.#pointer = { q: { x, y }, touch }; this.#fly.close(); return d.down({ x, y }, touch); },
      move: (x, y, alt, touch) => { this.#pointer = { q: { x, y }, touch }; this.#fly.leave(); return over(() => d.move({ x, y }, alt, touch)); },
      up: () => d.up(), click: (x, y, alt, touch) => d.click({ x, y }, alt, touch), cancel: () => d.cancelPointer(), leave: () => { this.#pointer = null; over(() => d.leave()); },
      cursor: () => d.tool ? 'crosshair' : d.dragAxis === 't' ? 'ew-resize' : d.dragAxis === 'p' ? 'ns-resize' : d.dragging ? 'grabbing' : !d.hover ? '' : d.hover.id !== d.selected || !d.canDrag(d.hover.id) ? 'pointer' : d.hover.part === 'handle' ? (d.hover.axis === 't' ? 'ew-resize' : d.hover.axis === 'p' ? 'ns-resize' : 'grab') : d.hover.part === 'inside' ? '' : 'move',
    };
  }
  paint(ctx: CanvasRenderingContext2D, pr: Projection): KeyTag[] { return paintDrawings(ctx, this.draw, pr, this.page.palette).map(k => ({ ...k, text: macroPrice(this.draw.get(k.key.slice(5))?.points[0]?.p ?? NaN).slice(1) })); }
  paintOver(ctx: CanvasRenderingContext2D, pr: Projection): void {
    const { draw, page } = this, p = page.palette, s = page.settings.state, at = this.#pointer, held = draw.cursor, snap = held?.snap as MacroTarget | null | undefined, sel = draw.get(draw.selected);
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, pr.w, pr.h); ctx.clip();
    if (this.preview) paintDrawing(ctx, this.preview, pr, p, this.#shown ? 1 : 0.6);
    if (sel && !sel.hidden && this.evidence?.of === sel && this.evidence.is) paintHits(ctx, this.evidence.is, page.days, pr, colorOf(sel.style.color, p), p);
    if (at && !at.touch && s.draw.magnet !== 'off' && s.catches.turns && ((draw.tool && !draw.pen) || draw.dragAxis === 'both')) paintReach(ctx, this.scene(), at.q, MAGNET_PX[s.draw.magnet].mouse, p);
    if (snap?.rings.length) paintRings(ctx, snap.rings, pr, p);
    ctx.restore();
    paintEditing(ctx, draw, pr, p);
    if (snap && held) paintCaught(ctx, page.chart, snap, held.x, held.y, at?.touch ?? false, p);
  }

  // ---- the rail --------------------------------------------------------------------------------------------------------------------

  get out(): boolean { return compactBar() ? this.#phoneOut : this.page.settings.state.tray; }
  toggle(on = !this.out): void {
    if (compactBar()) this.#phoneOut = on; else this.page.settings.set({ tray: on });
    if (!on) { this.draw.disarm(); this.#fly.close(); } this.sync(); this.page.bar.sync();
  }
  /** The tool a family's key takes up: the one last used, or the family's plainest. */
  lastOf(f: Family): Entry { const mine = entryOf(this.page.settings.state.tools[f] ?? ''); return mine && mine.family === f && this.has(mine) ? mine : entryOf(START[f])!; }
  has(e: Entry): boolean { return !e.btc || this.page.coin === 'BTC'; }
  entriesOf(f: Family): Entry[] { return ENTRIES.filter(e => e.family === f && this.has(e)); }
  /** Whether this is the tool in hand. */
  holds(e: Entry): boolean { const d = this.draw; return d.tool !== null && entryFor({ kind: d.tool, tool: d.preset.tool, opts: d.preset.opts, extendLeft: d.preset.extendLeft ?? (d.tool === 'level'), extendRight: d.preset.extendRight ?? false } as Drawing)?.id === e.id; }
  take(e: Entry): void { this.preview = null; if (this.holds(e)) { this.draw.disarm(); return; } this.page.settings.set({ tools: { ...this.page.settings.state.tools, [e.family]: e.id } }); this.draw.arm(e.kind, e.preset); }
  /** The points a tool would be placed on by itself, as its kind keeps them. */
  spots(e: Entry): readonly Anchor[] | null { const v = this.page.chart.view, at = pointsFor(e, this.env, v.t0, v.t1); return at && e.kind === 'position' ? this.draw.shapePosition(at) : at; }
  put(e: Entry): void { const at = this.spots(e); this.preview = null; if (!at) return; this.page.settings.set({ tools: { ...this.page.settings.state.tools, [e.family]: e.id } }); this.draw.place(e.kind, e.preset, at); }
  look(e: Entry | null): void {
    this.#shown = false;
    const v = this.page.chart.view, at = e && !this.draw.draft && this.page.days.n ? this.spots(e) ?? (e.family === 'measure' ? placeFor({ auto: 'swing', points: 2 }, this.env, v.t0, v.t1) : null) ?? sampleFor(e, this.page.chart.projection) : null;
    this.preview = e && at ? { ...this.draw.made(e.kind, e.preset, at, 0), ...(e.family === 'notes' ? { text: t('Add text') } : {}) } : null; this.page.chart.invalidateOver();
  }

  /** A drawing shown and not made: what the tour draws, as clear as one that is there. Null takes it away. */
  show(tool: string | null, points: readonly Anchor[] = []): void { const e = tool ? entryOf(tool) : null; if (!e && !this.#shown) return; this.#shown = e !== null; this.preview = e ? this.draw.made(e.kind, e.preset, points, 0) : null; this.page.chart.invalidateOver(); }

  #build(): void {
    lone(this.#all, EXTRA.all, ...RAIL); this.#all.onclick = () => this.catalogue(this.#all); this.rail.append(this.#all, el('span', { class: 'draw-sep' }));
    for (const f of FAMILIES) {
      const b = el('button', { type: 'button', class: 'draw-icon mc-family', ariaLabel: familyName(f) }); this.#families.set(f, b); this.rail.append(b);
      // A mouse: resting on it shows the family, a press takes up the tool last used of it. A finger: a press shows the family.
      b.onpointerenter = e => { if (e.pointerType !== 'touch') this.#fly.soon(f, b); }; b.onpointerleave = () => this.#fly.wait();
      let touched = false; b.onpointerdown = e => { touched = e.pointerType === 'touch'; }; b.onclick = () => { if (touched) this.#fly.toggle(f, b); else { this.take(this.lastOf(f)); this.#fly.open(f, b); } };
    }
    this.#magnet.append(glyph('magnet'), el('span', { class: 'draw-magnet-mode' })); this.#magnet.onclick = () => { const s = this.page.settings.state, m = s.draw.magnet; this.page.settings.set({ draw: { ...s.draw, magnet: MAGNET_MODES[(MAGNET_MODES.indexOf(m) + 1) % MAGNET_MODES.length]! } }); };
    this.#magnet.oncontextmenu = e => { e.preventDefault(); this.magnetMenu(this.#magnet); };
    this.#undo.onclick = () => { if (!this.page.unmove()) this.draw.undo(); }; this.#redo.onclick = () => this.draw.redo(); this.#list.append(glyph('list'), el('span', { class: 'draw-count' })); this.#list.onclick = () => this.openList(this.#list); this.#away.classList.add('mc-railoff'); this.#away.onclick = () => this.toggle(false);
    this.rail.append(el('span', { class: 'draw-sep' }), this.#magnet, this.#undo, this.#redo, this.#list, this.#away);
    this.#done.onclick = () => this.draw.finish(); this.#back.onclick = () => this.draw.unplace(); this.#cancel.onclick = () => { this.draw.disarm(); };
    this.#say.append(this.#sayGlyph, this.#sayText, this.#done, this.#back, this.#cancel);
    for (const n of [this.rail, this.root]) n.setAttribute('data-no-capture', '');
  }

  /** Show what is so: the tool in hand, the magnet, what can be undone, the next step, the card. */
  sync(): void {
    const { draw, page } = this, s = page.settings.state, phone = compactBar(), touch = isCoarse(), n = draw.list().length; setHidden(this.root, page.folded); setHidden(this.rail, !this.out); this.rail.classList.toggle('phone', phone); this.#say.classList.toggle('phone', phone);
    const hand = draw.tool ? entryFor(draw.drafted(draw.draft?.points ?? [{ t: 0, p: 1 }])) : null;
    for (const [f, b] of this.#families) {
      const e = hand?.family === f ? hand : this.lastOf(f), key = e.id; if (b.dataset.tool !== key) { b.dataset.tool = key; lone(b, e.glyph, ...RAIL); b.setAttribute('aria-label', `${familyName(f)}: ${e.name()}`); }
      const on = hand?.family === f; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); b.classList.toggle('idle', draw.readOnly);
    }
    (this.#magnet.lastChild as HTMLElement).textContent = s.draw.magnet === 'off' ? tc('Off', 'under the magnet: at most 6 letters') : magnetWord(s.draw.magnet); this.#magnet.classList.toggle('on', s.draw.magnet !== 'off'); this.#magnet.setAttribute('aria-label', t('Magnet: {mode}', { mode: magnetWord(s.draw.magnet) }));
    this.#magnet.dataset.tip = t('Magnet: {mode}. Each point snaps to the nearest turn, candle, line or price and shows what it is. Hold Alt to place points freely. Right-click to choose what it catches.', { mode: magnetWord(s.draw.magnet) });
    this.#undo.disabled = !page.canUnmove(draw.list()) && (!draw.canUndo || draw.readOnly); this.#redo.disabled = !draw.canRedo || draw.readOnly; (this.#list.lastChild as HTMLElement).textContent = n ? String(n) : ''; this.#list.classList.toggle('lone', !n); this.#list.setAttribute('aria-label', tn(n, '{n} drawing', '{n} drawings'));
    const step = draw.hint(touch), words = draw.message?.text ?? (step && touch && !draw.pen ? `${step.replace(/\.$/, '')} · ${t('hold to aim')}` : step), placed = draw.draft?.points.length ?? 0; setHidden(this.#say, !words); this.#sayText.textContent = `${hand && !draw.message ? `${hand.name()} · ` : ''}${words ?? ''}`; this.#say.classList.toggle('warn', draw.message?.warn === true);
    if (hand && this.#sayGlyph.dataset.tool !== hand.id) { this.#sayGlyph.dataset.tool = hand.id; this.#sayGlyph.replaceChildren(pictureOf(hand.glyph)); } setHidden(this.#sayGlyph, !hand);
    setHidden(this.#done, !(draw.tool && draw.most > draw.least && placed >= draw.least && !draw.pen)); setHidden(this.#back, !placed || draw.pen); setHidden(this.#cancel, !draw.tool);
    page.chart.hush('draw', draw.tool !== null || draw.selected !== null); this.#fly.sync(); this.#judge(); this.#card.sync(); this.#listOpen?.render((tools, body) => this.#listInto(tools, body)); this.place();
  }
  /** The days, the coin or what is on the chart changed. */
  refresh(): void { this.evidence = null; this.sync(); }
  settingsChanged(): void { this.draw.settingsChanged(); this.sync(); }
  hide(): void { this.#phoneOut = false; this.draw.disarm(); this.#fly.close(); this.preview = null; }
  quiet(): void { this.#fly.close(); setHidden(this.root, true); }
  /** Lay the floating panels over the chart, wherever the rail and the folded history leave it. */
  #fit(): void { const c = this.page.chart.root, stage = c.offsetParent as HTMLElement | null, s = this.root.style; if (!stage || !c.offsetWidth) return; s.left = `${stage.offsetLeft + c.offsetLeft}px`; s.top = `${stage.offsetTop + c.offsetTop}px`; s.width = `${c.offsetWidth}px`; s.height = `${c.offsetHeight}px`; this.place(); }
  place(): void {
    const c = this.page.chart, foot = c.height - c.plotH + 10 + (this.page.replaying ? 44 : 0), say = this.#say.style, left = `${Math.round(c.plotW / 2)}px`, bottom = `${foot}px`; if (say.left !== left) say.left = left; if (say.bottom !== bottom) say.bottom = bottom; this.#card.place();
  }
  /** Count the selected drawing's hits once it has been left alone for a moment. */
  #judge(): void {
    const d = this.draw.get(this.draw.selected); if (!d) { this.evidence = null; return; } if (this.evidence?.of === d) return; window.clearTimeout(this.#judgeTimer);
    this.#judgeTimer = window.setTimeout(() => { const now = this.draw.get(this.draw.selected); if (!now || this.draw.dragging) return; this.evidence = { of: now, is: countOf(now, this.env) }; this.#card.sync(); this.page.chart.invalidateOver(); }, this.evidence ? 160 : 30);
  }

  // ---- keys and menus --------------------------------------------------------------------------------------------------------------

  key(e: KeyboardEvent, busy: boolean): boolean {
    const at = e.target as HTMLElement | null, free = !busy && !e.defaultPrevented && !(at && (at.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(at.tagName)));
    // Undo takes back what was done last: a line or a strip moved since the last drawing goes back before it.
    if (free && (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'z' && !this.draw.draft && this.page.unmove()) return true;
    if (this.draw.key(e, busy)) return true; if (!free || !e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.repeat) return false;
    const own = QUICK[e.code] ? entryOf(QUICK[e.code]!) : null; if (!own) return false; this.take(own); return true;
  }
  /** A tool is being picked: the card of the drawing before it gives way. */
  picking(on: boolean): void { this.#card.aside = on; this.root.classList.toggle('picking', on); this.#card.sync(); }
  catalogue(at: HTMLElement): void { this.#fly.catalogue(at); }
  /** A panel opened from the rail stands beside it, as high as it needs to show all of itself. */
  beside(panel: Panel, at: HTMLElement): void { if (!this.rail.contains(at)) return; const r = this.rail.getBoundingClientRect(), a = at.getBoundingClientRect(); panel.placeNear({ left: r.left, right: r.right, top: a.top, bottom: a.bottom }); }
  magnetMenu(at: HTMLElement): void { this.#fly.close(); magnetPanel(this, at); }
  /** What can be done at a place: with the drawing under it, or with the place itself. */
  #menu(e: MouseEvent): void {
    const { draw, page } = this, { chart } = page, box = chart.over.getBoundingClientRect(), q = { x: e.clientX - box.left, y: e.clientY - box.top }; if (draw.tool) { draw.cancel(); return; } if (chart.flat !== 0) return;
    draw.move(q, false, false); const d = draw.hover ? draw.get(draw.hover.id) : null, line = d ? null : page.movedLine(q.x, q.y), pr = chart.projection, at = pr.t(q.x), p = pr.p(q.y), day = Math.max(0, Math.min(page.allDays.n - 1, dayAt(page.allDays, at))), spot = el('span', { class: 'mc-spot' }); spot.style.left = `${q.x}px`; spot.style.top = `${q.y}px`; this.root.append(spot);
    const items: MenuItem[] = d ? [{ id: 'open', label: t('Open card') }, { id: 'copy', label: t('Make a copy beside it') }, { id: 'text', label: t('Copy as text') }, { id: 'lock', label: d.locked ? t('Unlock') : t('Lock') }, { id: 'hide', label: t('Hide') }, { id: 'off', label: t('Delete'), disabled: d.locked }]
      : [...(line ? [{ id: 'home', label: t('Put {name} back in its place', { name: line.name }) }] : []), { id: 'level', label: t('Add level at {price}', { price: macroPrice(p) }) }, { id: 'day', label: t('Add line on {day}', { day: dayWords(at) }) }, { id: 'back', label: t('Go back to {day}', { day: dayWords(page.allDays.from + day * DAY) }), disabled: day < 60 || day >= page.allDays.n - 1 }, { id: 'all', label: t('The whole history') }, { id: 'reset', label: t('Reset the chart'), tip: t('Returns every line and strip to its place, fits prices to the candles, and resets the time range to how the chart opens. Your drawings stay.') }];
    openMenu(spot, items, '', { onPreview: () => {}, onSelect: id => {
      if (d) { if (id === 'open') { draw.selected = d.id; this.sync(); chart.invalidate(); } else if (id === 'copy') draw.duplicate(d.id); else if (id === 'text') this.#card.copyText(d); else if (id === 'lock') draw.update(d.id, { locked: !d.locked }); else if (id === 'hide') draw.update(d.id, { hidden: true }); else draw.remove(d.id); }
      else if (id === 'level') draw.place('level', {}, [{ t: at, p }]); else if (id === 'day') draw.place('vline', {}, [{ t: at, p }]); else if (id === 'back') page.goBackTo(day); else if (id === 'home') page.sendHome(line!.id); else if (id === 'reset') page.reset(); else page.span('all');
    } }, 'left', { title: d ? entryFor(d)?.name() ?? '' : dayWords(at), onClose: () => spot.remove() });
  }

  // ---- the list --------------------------------------------------------------------------------------------------------------------

  openList(at: HTMLElement): void {
    this.#fly.close();
    const panel = openPanel(at, { title: t('Drawings on {coin}', { coin: this.page.coin }), width: 390, stays: true, onClose: () => { this.#listOpen = null; this.draw.hover = null; this.page.chart.invalidateOver(); } }, (tools, body) => this.#listInto(tools, body)); this.#listOpen = panel; this.beside(panel, at);
  }
  #listInto(tools: HTMLElement, body: HTMLElement): void {
    const { draw, page } = this, s = page.settings.state.draw, all = [...draw.list()].reverse(), set = (patch: Partial<typeof s>): void => page.settings.set({ draw: { ...page.settings.state.draw, ...patch } });
    const led = (label: string, tip: string, on: boolean, run: () => void): HTMLElement => { const b = el('button', { type: 'button', class: 'led-btn', textContent: label, tip }); b.dataset.state = on ? 'on' : 'off'; b.setAttribute('aria-pressed', String(on)); b.onclick = run; return b; };
    tools.append(el('div', { class: 'mc-sheet-row' }, led(t('Shown'), t('Show or hide all drawings'), s.shown, () => set({ shown: !s.shown })), led(t('Locked'), t('Drawings cannot be moved, changed or added'), s.locked, () => set({ locked: !s.locked })), led(t('Keep the tool'), t('Keep the tool active after each drawing'), s.keep, () => set({ keep: !s.keep }))));
    if (!all.length) { body.append(el('p', { class: 'panel-note', textContent: t('No drawings yet. Point to a drawing tool to preview it on the chart, and press to select it.') })); return; }
    const rows = all.map(d => {
      const e = entryFor(d), name = el('button', { type: 'button', class: 'draw-list-name mc-list-name mc-flat', tip: t('Go to it') }, e ? pictureOf(e.glyph) : '', el('span', { textContent: e?.name() ?? t('Tool not available on this page') }), el('small', { textContent: d.text && d.kind !== 'kit' ? d.text : d.kind === 'level' ? macroPrice(d.points[0]!.p) : dayWords(Math.min(...d.points.map(q => q.t))) }));
      (name.firstElementChild as HTMLElement | null)?.style.setProperty('color', colorOf(d.style.color, page.palette)); name.onclick = () => draw.find(d.id);
      const key = (icon: 'eye' | 'eyeOff' | 'lock' | 'trash', label: string, on: boolean, run: () => void, off = false): HTMLButtonElement => { const b = iconButton(icon, label, label); b.classList.add('mc-flat'); b.classList.toggle('on', on); b.disabled = off; b.onclick = run; return b; };
      const row = el('div', { class: `draw-list-row${d.hidden ? ' hidden-one' : ''}${d.id === draw.selected ? ' chosen' : ''}` }, name, key(d.hidden ? 'eyeOff' : 'eye', d.hidden ? tc('Show', 'a hidden drawing') : t('Hide'), false, () => draw.update(d.id, { hidden: !d.hidden }), draw.readOnly), key('lock', d.locked ? t('Unlock') : t('Lock'), d.locked, () => draw.update(d.id, { locked: !d.locked }), draw.readOnly), key('trash', t('Delete'), false, () => draw.remove(d.id), d.locked || draw.readOnly));
      row.onpointerenter = () => { draw.hover = { id: d.id, part: 'stroke' }; page.chart.invalidateOver(); }; row.onpointerleave = () => { draw.hover = null; page.chart.invalidateOver(); }; return row;
    });
    body.append(el('div', { class: 'draw-list' }, ...rows));
  }
}
