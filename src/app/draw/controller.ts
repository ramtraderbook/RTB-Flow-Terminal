import { t, tn } from '../i18n.ts';
import { price as fmtPrice } from '../format.ts';
import type { View } from '../view.ts';
import { isCoarse } from '../device.ts';
import { ANCHORS, MAX_PER_COIN, MAX_TOTAL, bellsIn, capReached, shapeOf, versionOf, withoutBells, duplicate as copyOf, exportText, fits, flipped, importInto, moved, newDrawing, positionFromClicks, totalOf, type Anchor, type DrawDoc, type DrawKind, type Drawing } from './model.ts';
import { axisOf, deltaOf, edgeMinFor, handlesOf, hitDrawing, sameHit, withHandleAt, type Handle, type HandleAxis, type Hit, type Projection, type Pt } from './geometry.ts';
import { candleTargets, snapPoint, snapTime, wallTargets, type CandleUnder, type SnapTarget } from './magnet.ts';
import { History } from './history.ts';
import { LOOK_GAP_MS, bellShape, canAlert, reached, type PriceLook, type Reached } from './alerts.ts';
import type { DrawStore } from './storage.ts';
import type { DrawSettings } from './settings.ts';
import type { MagnetMode } from './magnet.ts';
import { NO_ENV, kit, loadKit, type KitEnv } from './kit/hook.ts';

/**
 * The drawing tools' one owner (Karl, 2026-10-28): which tool is armed, the drawing being placed, the one selected, a drag of a handle or a
 * whole drawing, the magnet, Undo, keeping the drawings and the level alerts. The map pane hands it the pointer first and paints what it
 * holds (draw/paint.ts); the bar shows and changes it (draw/bar.ts). It knows the map only through `DrawHost`.
 *
 * Placing is a click (a tap) a point: a press that moves is a pan, never a point, so the map can be moved while a tool is armed. Editing is
 * of the selected drawing only: its handles move its points, its stroke moves it whole, and a zone's inside still pans the map.
 */
export interface DrawHost {
  readonly view: Pick<View, 't0' | 't1' | 'p0' | 'p1' | 'xOf' | 'yOf' | 'tOf' | 'pOf'>;
  plotW(): number;
  plotH(): number;
  /** The candle under `x` as the map draws it (its centre's time and x, its prices), or null. */
  candleAt(x: number): CandleUnder | null;
  /** Whether the chart draws closes only (a line): the magnet offers closes alone. */
  closesOnly(): boolean;
  /** The walls of resting liquidity in the heat map's column under `x`. */
  wallsAt(x: number): { p: number; usd: number }[];
  /** The book's row around `price` now: its resting USD by side and the row's size; null where the book is not held (a replay). */
  restingAt(price: number): { bid: number; ask: number; step: number } | null;
  mark(): number;
  coin(): string;
  /** The page's clock (a replay's moment while one plays). */
  now(): number;
  replaying(): boolean;
  settings(): DrawSettings;
  /** Switch the drawings back on (a tool armed while they are hidden). */
  reveal(): void;
  /** A tool is armed: Range and VWAP anchoring, which take the next press too, are put away. */
  disarmOthers(): void;
  /** Centre the map on a stretch of time and prices (Find). */
  focus(box: { t0: number; t1: number; p0: number; p1: number }): void;
  /** Add up what happened in a box with the Range tool (Inspect). */
  inspect(box: { t0: number; t1: number; p0: number; p1: number }): void;
  /**
   * A drawing with its bell on was reached (`key`: the drawing's own, for its cool-down): whether the alert reached the person, heard in this
   * tab or sent by the tab that sends the coin's alerts (sound/alerts.ts `drawing`). A bell that goes off once switches itself off only then.
   */
  alert(text: string, key: string): Promise<boolean>;
  redraw(): void;
  /** The chart's own magnet, in place of the candle under the pointer and the walls (the Macro chart's: macro/magnet.ts). */
  catchAt?(q: Pt, mode: Exclude<MagnetMode, 'off'>, touch: boolean, axis: HandleAxis, held: SnapTarget | null): SnapTarget | null;
  /** What the chart counts by now, for a new line to be straight in: growth on a log scale, else dollars. */
  ruler?(): 'growth' | undefined;
  /** The long history the tools of the toolbox read (draw/kit/), where the chart has one. */
  kit?(): KitEnv;
  /** The day a drawing counts as made on, where the chart stands at another than today (the Macro chart gone back to a day of the past). */
  drawnAt?(): number | null;
}

/** What a new drawing is given besides its points, where the tool picked asks for more than its kind's own look. */
export type DrawPreset = Partial<Pick<Drawing, 'tool' | 'opts' | 'extendLeft' | 'extendRight' | 'ruler' | 'text' | 'style'>>;

/** The drawing being placed: its kind and the points put so far. */
export interface Draft { kind: DrawKind; points: Anchor[] }
/**
 * Where the next point would go, with the magnet's target when it caught one, and where that is on the plot (the caught candle's own place
 * when it caught a price). `caught`: the magnet moved the point, onto a price or onto a candle's time.
 */
export interface Cursor { at: Anchor; snap: SnapTarget | null; x: number; y: number; caught: boolean }
/**
 * A drag of a handle holds what the handle moves as it was when the press began (the points are told apart by their place, never by which
 * is higher or further left now, so a top edge pulled under the bottom one is still the same point), or of a whole drawing.
 */
type Drag = { mode: 'handle'; id: string; handle: Pick<Handle, 't' | 'p' | 'after'>; before: readonly Drawing[]; original: Drawing } | { mode: 'move'; id: string; from: Pt; away: boolean; before: readonly Drawing[]; original: Drawing };

/** What the bar says when a position's stop or target is clicked on the wrong side of its entry. */
const POSITION_SIDES = (): { text: string; warn: boolean } => ({ text: t('A position needs its stop above or below the entry and its target on the other side.'), warn: true });

/** How near a stroke the pointer must be to be on it (px), with a mouse and with a finger. */
const TOL = { mouse: 6, touch: 12 };
/** How far (px) the pointer must leave the spot it pressed on a level or an event line before the magnet takes hold of it: a wobbling press is not a move. */
const AWAY = { mouse: 4, touch: 8 };

export class DrawController {
  #doc: DrawDoc;
  /** A newer page saved the drawings (when this one opened, or since, in another tab): none is shown and nothing is written over them. */
  #newer: boolean;
  readonly #histories = new Map<string, History>();
  #coin = '';
  #drag: Drag | null = null;
  #held: SnapTarget | null = null;
  /** Whether the last pointer was a finger (before any pointer: whether the device is touch first): its handles are further apart (`edgeMinFor`), here and where they are painted. */
  #touch = isCoarse();
  /** The price read last (draw/alerts.ts), which the next is judged against; forgotten with the coin, the market and a replay. */
  #lastLook: PriceLook | null = null;
  /** Each bell's shape at the last reading (`bellShape`): only a bell that stood unchanged since then is judged. */
  #seen = new Map<string, string>();
  /**
   * The document this tab last read from storage or kept there, bells included (`shapeOf`), null while a newer page's holds it: what is kept
   * now differs from it only when another tab saved since (a bell switched there too). Never what this tab holds unsaved: with storage full
   * or switched off, that is all there is.
   */
  #keptShape: string | null = null;
  /**
   * How many times each bell of this coin was switched on here (`update`): a bell that went off is switched off afterwards only if it was not
   * switched on again meanwhile (the person's new choice), whatever else changed of it.
   */
  readonly #armed = new Map<string, number>();
  tool: DrawKind | null = null;
  preset: DrawPreset = {};
  /** The stroke of a pen under way (a tool that draws while the pointer is held). */
  #pen: Anchor[] | null = null;
  #asked = false;
  /** The points placed so far of a drawing that takes more than one: the map waits rather than following the market while there is one (and while one is dragged). */
  draft: Draft | null = null;
  cursor: Cursor | null = null;
  selected: string | null = null;
  hover: Hit | null = null;
  /** Whether the bar is out (draw/bar.ts). */
  open = false;
  /** What the bar says that is not a step of placing: a failure to save, a cap reached, a file read in. */
  message: { text: string; warn: boolean } | null = null;
  /** The bar redraws (set by the bar). */
  onChange: () => void = () => {};
  /** The drawings changed (a bell put on, switched off, gone off): the Notify panel's list follows (set by the toolbar). */
  onDrawings: () => void = () => {};
  /** A note's text box as the painter measures it (set by the painter). */
  noteSize: (d: Drawing) => { w: number; h: number } = () => ({ w: 80, h: 18 });

  constructor(private host: DrawHost, private store: DrawStore) {
    const doc = store.load();
    this.#newer = doc === null; this.#doc = doc ?? { version: 1, coins: {} };
    this.#keptShape = doc ? shapeOf(doc, true) : null;
    if (this.#newer) this.message = { text: t('These drawings were saved by a newer version of the page: reload it to see and change them.'), warn: true };
    store.onOtherTab(() => this.#reload());
  }

  // ---- what there is ------------------------------------------------------------------------------------------------------------

  /** This coin's drawings, oldest first (the newest drawn on top). */
  list(): readonly Drawing[] { this.#sync(); return this.#doc.coins[this.#coin] ?? []; }
  /** The drawings painted: none while they are switched off. The toolbox is fetched when one of its drawings is first among them. */
  shown(): readonly Drawing[] {
    kit.env = this.host.kit?.() ?? NO_ENV; const out = this.host.settings().shown ? this.list().filter(d => !d.hidden) : [];
    if (!kit.book && !this.#asked && out.some(d => d.kind === 'kit')) { this.#asked = true; void loadKit().then(ok => { if (ok) this.host.redraw(); }); }
    return out;
  }
  get(id: string | null): Drawing | null { return id ? this.list().find(d => d.id === id) ?? null : null; }
  get dragging(): boolean { return this.#drag !== null; }
  /** The shortest edge of a zone that has a handle in its middle now, for the pointer in use. */
  get edgeMin(): number { return edgeMinFor(TOL[this.#touch ? 'touch' : 'mouse']); }
  /** Whether a press on the drawing's handles or its stroke would move it: not a locked one, nor any while the drawings are read-only. */
  canDrag(id: string): boolean { const d = this.get(id); return d !== null && !d.locked && !this.readOnly; }
  /** The axes the drag in hand moves (the pointer shows a resize arrow for one), or null when none is. */
  get dragAxis(): HandleAxis | null { const d = this.#drag; return d?.mode === 'handle' ? axisOf(d.handle) : d ? 'both' : null; }
  /** Whether a press on the map places a point (a tool is armed): a double click or a double tap does not recentre then. */
  get placing(): boolean { return this.tool !== null; }
  get canUndo(): boolean { return this.#history().canUndo; }
  get canRedo(): boolean { return this.#history().canRedo; }
  get readOnly(): boolean { return this.#newer || this.host.settings().locked || this.host.replaying(); }
  /** The document, to write to a file. */
  exportText(): string { return exportText(this.#doc); }

  /** Another coin is on the page: what was being placed, dragged or selected belonged to the last one. */
  #sync(): void {
    const coin = this.host.coin();
    if (coin === this.#coin) return;
    this.#coin = coin; this.draft = null; this.#pen = null; this.cursor = null; this.selected = null; this.hover = null; this.#drag = null; this.#held = null; this.#lastLook = null; this.#seen = new Map();
  }

  /** The timeframe, the market or the chart type changed: a drawing half placed is dropped (its points stay what they are on any chart). */
  contextChanged(): void {
    if (this.#drag) this.#abortDrag();
    if (this.draft) { this.draft = null; this.cursor = null; this.#dropPositionWarning(); this.#changed(); }
  }

  #history(): History {
    this.#sync();
    let h = this.#histories.get(this.#coin);
    if (!h) { h = new History(); this.#histories.set(this.#coin, h); }
    return h;
  }

  #proj(): Projection {
    const v = this.host.view, w = this.host.plotW(), h = this.host.plotH();
    return { x: q => v.xOf(q, w), y: p => v.yOf(p, h), t: x => v.tOf(x, w), p: y => v.pOf(y, h), w, h };
  }

  #changed(): void {
    if (this.selected && !this.shown().some(d => d.id === this.selected)) this.selected = null;
    if (this.hover && !this.shown().some(d => d.id === this.hover!.id)) this.hover = null;
    this.onChange(); this.onDrawings(); this.host.redraw();
  }

  /** Write this coin's list, as a step Undo can take back (`step`) or as part of one still under way (a drag), and keep it. */
  #write(next: readonly Drawing[], step: { before: readonly Drawing[] } | null): void {
    this.#sync();
    const coins = { ...this.#doc.coins };
    if (next.length) coins[this.#coin] = [...next]; else delete coins[this.#coin];
    this.#doc = { version: versionOf(coins), coins };
    if (!step) return;
    this.#history().push(step.before, next);
    this.#save();
  }

  #save(doc: DrawDoc = this.#doc): void {
    if (this.#newer) return;
    if (!this.store.save(doc)) this.message = { text: t('The drawings could not be kept: this browser\'s storage is full or switched off.'), warn: true };
    else { this.#keptShape = shapeOf(doc, true); if (this.message?.warn) this.message = null; }
  }

  /** The document as it is kept, a drag under way left out (its list is kept only when the drag ends). */
  #committedDoc(): DrawDoc {
    const drag = this.#drag;
    if (!drag) return this.#doc;
    const coins = { ...this.#doc.coins };
    if (drag.before.length) coins[this.#coin] = [...drag.before]; else delete coins[this.#coin];
    return { version: versionOf(coins), coins };
  }

  /** Another tab kept its drawings: they are read again, and what was in hand here is let go (its steps no longer fit what is kept). */
  #reload(): void {
    const doc = this.store.load();
    if (!doc) {
      // A newer page wrote them in another tab: this one holds an older copy, which must never be saved over theirs.
      this.#newer = true; this.#doc = { version: 1, coins: {} }; this.#histories.clear(); this.draft = null; this.cursor = null; this.#drag = null; this.selected = null; this.tool = null;
      this.message = { text: t('These drawings were saved by a newer version of the page: reload it to see and change them.'), warn: true };
      this.#changed(); return;
    }
    if (this.#newer) { this.#newer = false; if (this.message?.warn) this.message = null; }
    this.#keptShape = shapeOf(doc, true);
    // Bells alone changed (one went off in the tab that sends, or was switched there): taken as they are, and what is in hand here (the steps,
    // a drawing half placed, a drag) is kept with them written in, never let go for that.
    if (withoutBells(doc) === withoutBells(this.#committedDoc())) {
      const bells = bellsIn(doc);
      const apply = (list: readonly Drawing[]): readonly Drawing[] => list.map(d => { const b = bells.get(d.id); return b && (b.alert !== d.alert || b.alertOnce !== d.alertOnce) ? { ...d, ...b } : d; });
      const coins = Object.fromEntries(Object.entries(this.#doc.coins).map(([coin, list]) => [coin, [...apply(list)]]));
      this.#doc = { version: versionOf(coins), coins };
      for (const h of this.#histories.values()) h.rewrite(apply);
      const drag = this.#drag;
      if (drag) this.#drag = { ...drag, before: apply(drag.before), original: apply([drag.original])[0]! };
      this.#changed(); return;
    }
    this.#doc = doc; this.#histories.clear(); this.draft = null; this.cursor = null; this.#drag = null; this.#dropPositionWarning();
    if (this.selected && !this.get(this.selected)) this.selected = null;
    this.#changed();
  }

  // ---- placing ----------------------------------------------------------------------------------------------------------------

  /** The points the armed tool needs, and the most it takes. */
  get least(): number { return this.tool === null ? 0 : this.tool === 'kit' ? kit.book?.least(this.preset.tool ?? '') ?? 1 : ANCHORS[this.tool]; }
  get most(): number { return this.tool === null ? 0 : this.tool === 'kit' ? kit.book?.most(this.preset.tool ?? '') ?? 1 : ANCHORS[this.tool]; }
  /** Whether the armed tool draws while the pointer is held. */
  get pen(): boolean { return this.tool === 'kit' && (kit.book?.pen(this.preset.tool ?? '') ?? false); }
  /** The armed tool's drawing on some points: its kind's look, the tool's own, and what was picked with it. */
  drafted(points: readonly Anchor[], now = 0): Drawing { return this.made(this.tool ?? 'trend', this.preset, points, now); }
  /** A drawing of any tool on some points, as it would be if it were placed now. */
  made(kind: DrawKind, p: DrawPreset, points: readonly Anchor[], now = 0): Drawing {
    const own = kind === 'kit' && p.tool ? kit.book?.fresh(p.tool) ?? {} : {}, d: Drawing = { ...newDrawing(kind, points, now), ...own, ...p, points: points.map(q => ({ t: q.t, p: q.p })) };
    if (kind === 'kit') d.opts = { ...own.opts, ...p.opts };
    const ruled = kind === 'trend' || kind === 'channel' || (kind === 'kit' && (kit.book?.ruled(p.tool ?? '') ?? false)), ruler = d.ruler ?? (ruled ? this.host.ruler?.() : undefined);
    if (ruler) d.ruler = ruler; else delete d.ruler;
    return d;
  }
  /** End a drawing of as many points as one likes with those it has (its last point clicked twice, Enter). */
  finish(): boolean {
    const n = this.draft?.points.length ?? 0;
    if (!this.tool || !this.draft || this.most <= this.least || n < this.least) return false;
    this.#commit(this.drafted(this.draft.points, Date.now())); return true;
  }
  /** Take back the last point of the drawing being placed. */
  unplace(): boolean {
    if (!this.draft || this.#pen) return false;
    const points = this.draft.points.slice(0, -1); this.draft = points.length ? { ...this.draft, points } : null; this.#dropPositionWarning(); this.#changed(); return true;
  }
  /** Put a whole drawing on the chart at once, where the toolbox found a place for it (kit/auto.ts): one step, selected. */
  place(kind: DrawKind, preset: DrawPreset, points: readonly Anchor[]): boolean {
    this.arm(kind, preset); if (this.tool !== kind) return false;
    this.#commit(this.drafted(points, Date.now())); return true;
  }

  /** Arm a tool: the next clicks place its points. Not while replaying, while the drawings are locked or kept by a newer page. */
  arm(kind: DrawKind, preset: DrawPreset = {}): void {
    if (this.host.replaying()) { this.message = { text: t('Drawings are added on the live chart, not during a replay.'), warn: false }; this.onChange(); return; }
    if (this.host.settings().locked) { this.message = { text: t('The drawings are locked: unlock them in Drawings to add one.'), warn: false }; this.onChange(); return; }
    if (this.#newer) { this.onChange(); return; }
    if (!this.host.settings().shown) this.host.reveal();
    this.host.disarmOthers();
    this.tool = kind; this.preset = preset; this.draft = null; this.#pen = null; this.cursor = null; this.selected = null; this.message = null;
    this.#changed();
  }

  disarm(): void {
    if (!this.tool && !this.draft) return;
    this.tool = null; this.preset = {}; this.draft = null; this.#pen = null; this.cursor = null; this.#held = null; this.#dropPositionWarning();
    this.#changed();
  }

  /** A position's wrong-side warning belongs to the drawing being placed: it goes with it. */
  #dropPositionWarning(): void { if (this.message?.text === POSITION_SIDES().text) this.message = null; }

  /** What the next press does, said in the bar: the step of placing, in the words of a mouse or of a finger. */
  hint(touch: boolean): string | null {
    const kind = this.tool; if (!kind) return null;
    const n = this.draft?.points.length ?? 0;
    if (kind === 'kit') {
      const words = kit.book?.step(this.preset.tool ?? '', n, touch) ?? '', { least, most } = this; if (this.pen || most === 1) return words;
      return most === least ? `${n + 1}/${most} · ${words}` : n >= least ? `${words} · ${t('press the last point twice to end')}` : `${n + 1} · ${words}`;
    }
    if (n === 0) {
      if (kind === 'level') return touch ? t('Tap where the level goes.') : t('Click where the level goes.');
      if (kind === 'position') return touch ? t('Tap the entry: its price, and where the position starts.') : t('Click the entry: its price, and where the position starts.');
      if (kind === 'vline') return touch ? t('Tap the moment to mark.') : t('Click the moment to mark.');
      if (kind === 'note') return touch ? t('Tap the point the note is about.') : t('Click the point the note is about.');
      return touch ? t('Tap the first point.') : t('Click the first point.');
    }
    if (kind === 'zone') return touch ? t('Tap the opposite corner.') : t('Click the opposite corner.');
    if (kind === 'channel' && n === 2) return touch ? t('Tap a point the parallel line passes through.') : t('Click a point the parallel line passes through.');
    if (kind === 'position') return n === 1 ? (touch ? t('Tap the stop: below the entry for a long, above it for a short.') : t('Click the stop: below the entry for a long, above it for a short.'))
      : touch ? t('Tap the target, on the other side of the entry. Where you tap is also where the position ends.') : t('Click the target, on the other side of the entry. Where you click is also where the position ends.');
    return touch ? t('Tap the second point.') : t('Click the second point.');
  }

  /**
   * A position from the points clicked so far (`positionFromClicks`): it lasts an eighth of the time on the map when its target is clicked
   * at, before or within 24 px after its entry (a box too narrow to take hold of).
   */
  shapePosition(points: readonly Anchor[]): Anchor[] | null {
    const v = this.host.view, span = v.t1 - v.t0;
    return positionFromClicks(points, Math.max(60_000, span / 8), span / Math.max(1, this.host.plotW()) * 24);
  }

  /** A long turned into a short or back, as one step: its stop and target as far from the entry on the other side. */
  flip(id: string): void {
    const d = this.get(id);
    if (!d || d.kind !== 'position' || d.locked || this.readOnly) return;
    const next = flipped(d);
    if (!fits(next)) { this.message = { text: t('Turned the other way, this position would need a price below zero.'), warn: true }; this.onChange(); return; }
    this.update(id, { points: next.points });
  }

  /**
   * Where a point placed at `q` goes: the pointer's time and price, or the magnet's target (Alt held: none). `axis` says which of the two the
   * point takes from it: a price alone (the top or bottom of a box, a level), whose catch is the candle under the pointer's x and whose ring
   * stands on that candle, or a time alone (a side of a box, an event line), caught at the candle's centre.
   */
  #anchorAt(q: Pt, kind: DrawKind, alt: boolean, touch: boolean, axis: HandleAxis = 'both'): Cursor {
    const pr = this.#proj(), at: Anchor = { t: pr.t(q.x), p: pr.p(q.y) }, s = this.host.settings();
    const free: Cursor = { at, snap: null, x: q.x, y: q.y, caught: false };
    if (s.magnet === 'off' || alt || this.pen) { this.#held = null; return free; }
    if (this.host.catchAt) {
      const on = kind === 'vline' ? 't' : axis, snap = this.host.catchAt(q, s.magnet, touch, on, this.#held); this.#held = snap; if (!snap) return free;
      if (on === 't') return { at: { t: snap.t, p: at.p }, snap, x: pr.x(snap.t), y: q.y, caught: true };
      return { at: { t: on === 'p' ? at.t : snap.t, p: snap.p }, snap, x: snap.x, y: snap.y, caught: true };
    }
    const candle = this.host.candleAt(q.x);
    if (kind === 'vline' || axis === 't') { const tt = snapTime(q.x, candle, s.magnet, touch); return tt === null ? free : { at: { t: tt, p: at.p }, snap: null, x: pr.x(tt), y: q.y, caught: true }; }
    const targets = [...(candle ? candleTargets(candle, this.host.closesOnly()) : []), ...(s.walls ? wallTargets(this.host.wallsAt(q.x), at.t, q.x, pr.y) : [])];
    const snap = snapPoint(q.y, targets, s.magnet, touch, this.#held);
    this.#held = snap;
    if (!snap) return free;
    if (axis === 'p') return { at: { t: at.t, p: snap.p }, snap, x: snap.x, y: snap.y, caught: true };
    // A level is a price: its time stays where it is placed (where a ray starts); a wall is a price at the time pointed at.
    const tt = kind === 'level' || snap.field === 'wall' ? at.t : snap.t;
    return { at: { t: tt, p: snap.p }, snap, x: snap.x, y: snap.y, caught: true };
  }

  // ---- the pointer ------------------------------------------------------------------------------------------------------------

  /** A press on the map: on a handle or the stroke of the selected drawing it starts a drag (true: the map does not pan). */
  down(q: Pt, touch: boolean): boolean {
    this.#touch = touch;
    if (this.pen && !this.readOnly) { const pr = this.#proj(); this.#pen = [{ t: pr.t(q.x), p: pr.p(q.y) }]; this.draft = { kind: 'kit', points: this.#pen }; this.cursor = null; return true; }
    if (this.tool || this.readOnly) return false;
    const list = this.list(), hit = hitDrawing(q, this.shown(), this.#proj(), TOL[touch ? 'touch' : 'mouse'], this.selected, this.noteSize);
    if (!hit || hit.id !== this.selected || hit.part === 'inside') return false;
    const d = this.get(hit.id); if (!d || d.locked) return false;
    if (hit.part === 'handle') {
      const h = handlesOf(d, this.#proj(), edgeMinFor(TOL[touch ? 'touch' : 'mouse']))[hit.index]; if (!h) return false;
      this.#drag = { mode: 'handle', id: d.id, handle: { t: h.t, p: h.p, after: h.after }, before: list, original: d };
    } else this.#drag = { mode: 'move', id: d.id, from: q, away: false, before: list, original: d };
    this.#held = null;
    return true;
  }

  /** The pointer moved: a drag moves what it holds (true); otherwise the hover and the next point's preview follow it (false). */
  move(q: Pt, alt: boolean, touch: boolean): boolean {
    this.#touch = touch;
    if (this.#pen) {
      const pr = this.#proj(), last = this.#pen[this.#pen.length - 1]!; if (Math.hypot(pr.x(last.t) - q.x, pr.y(last.p) - q.y) >= 1.5 && this.#pen.length < 4000) this.#pen.push({ t: pr.t(q.x), p: pr.p(q.y) });
      this.draft = { kind: 'kit', points: this.#pen }; this.cursor = null; this.host.redraw(); return true;
    }
    const drag = this.#drag;
    if (drag) {
      const o = drag.original;
      let next: Drawing;
      if (drag.mode === 'handle') {
        const c = this.#anchorAt(q, o.kind, alt, touch, axisOf(drag.handle));
        this.cursor = c;
        next = withHandleAt(o, drag.handle, c.at); if (next.kind === 'kit') next = kit.book?.settle(next, this.#proj()) ?? next;
      } else {
        const { dt, dp, k } = deltaOf(this.#proj(), drag.from, q);
        next = moved(o, dt, dp, k);
        // A level moved by its stroke lands where the magnet would put a point at the pointer (a price), an event line on a candle's time, as a
        // point dragged by its handle does; the other drawings move whole, as they were grabbed.
        this.cursor = null;
        if (!drag.away && Math.hypot(q.x - drag.from.x, q.y - drag.from.y) >= AWAY[touch ? 'touch' : 'mouse']) drag.away = true;
        if (drag.away && (o.kind === 'level' || o.kind === 'vline')) {
          const c = this.#anchorAt(q, o.kind, alt, touch, o.kind === 'level' ? 'p' : 't');
          if (c.caught) { next = withHandleAt(next, o.kind === 'level' ? { t: [], p: [0] } : { t: [0], p: [] }, c.at); this.cursor = c; }
        }
      }
      if (fits(next)) this.#write(this.list().map(d => d.id === o.id ? next : d), null);
      this.host.redraw();
      return true;
    }
    if (this.tool) { this.cursor = this.#anchorAt(q, this.tool, alt, touch); this.hover = null; this.host.redraw(); return false; }
    const hover = hitDrawing(q, this.shown(), this.#proj(), TOL[touch ? 'touch' : 'mouse'], this.selected, this.noteSize);
    if (!sameHit(hover, this.hover)) { this.hover = hover; this.host.redraw(); }
    return false;
  }

  /** The pointer left the map: no hover, no preview. */
  leave(): void { if (this.hover || this.cursor) { this.hover = null; if (!this.#drag) this.cursor = null; this.host.redraw(); } }

  /** The press ended: a drag becomes one step Undo can take back (true), a pen's stroke a drawing. */
  up(): boolean {
    if (this.#pen) { const points = this.#pen; this.#pen = null; if (points.length > 1) this.#commit(this.drafted(points, Date.now())); else { this.draft = null; this.#changed(); } return true; }
    const drag = this.#drag; if (!drag) return false;
    this.#drag = null; this.cursor = null; this.#held = null;
    const after = this.list();
    if (after !== drag.before) { this.#history().push(drag.before, after); this.#save(); }
    this.#changed();
    return true;
  }

  /** A drag that did not end (Esc, a lost pointer): the drawing goes back to where it was. */
  #abortDrag(): void {
    const drag = this.#drag; if (!drag) return;
    this.#drag = null; this.cursor = null; this.#held = null;
    this.#write(drag.before, null);
    this.#changed();
  }
  /** The pointer was taken away mid-drag (the browser cancelled it): nothing of the drag is kept. */
  cancelPointer(): void { if (this.#pen) { this.#pen = null; this.draft = null; this.#changed(); } this.#abortDrag(); }

  /**
   * A click (or a tap) that did not move: with a tool armed it places a point (the last point finishes the drawing); otherwise it selects
   * the drawing under it, or lets the selection go. True when it was the drawing tools' click.
   */
  click(q: Pt, alt: boolean, touch: boolean): boolean {
    this.#touch = touch;
    if (this.#newer) return false;
    if (this.tool) {
      if (this.readOnly) { this.disarm(); return false; }
      if (this.pen) return true;
      const kind = this.tool, c = this.#anchorAt(q, kind, alt, touch), points = [...(this.draft?.points ?? []), c.at];
      // The same point twice (a double click, a shaky tap) is not the next point.
      if (points.length > 1) {
        const pr = this.#proj(), prev = points[points.length - 2]!;
        if (Math.hypot(pr.x(prev.t) - c.x, (kind === 'vline' ? c.y : pr.y(prev.p)) - c.y) < 4) { this.finish(); return true; }
      }
      if (kind === 'position') {
        // The stop and the target go on opposite sides of the entry: a click that does not is not taken, and the bar says why.
        const shaped = points.length > 1 ? this.shapePosition(points) : null;
        if (points.length > 1 && !shaped) { this.message = POSITION_SIDES(); this.#held = null; this.#changed(); return true; }
        if (this.message?.text === POSITION_SIDES().text) this.message = null;
        if (shaped && points.length === ANCHORS[kind]) { this.#commit(newDrawing(kind, shaped)); return true; }
      }
      if (points.length < this.most) { this.draft = { kind, points }; this.#held = null; this.#changed(); return true; }
      this.#commit(this.drafted(points, Date.now()));
      return true;
    }
    const hit = hitDrawing(q, this.shown(), this.#proj(), TOL[touch ? 'touch' : 'mouse'], this.selected, this.noteSize);
    if (hit) { if (this.selected !== hit.id) { this.selected = hit.id; this.message = null; this.#changed(); } return true; }
    if (this.selected) { this.selected = null; this.#changed(); }
    return false;
  }

  #commit(made: Drawing): void {
    const at = this.host.drawnAt?.() ?? null, dated = at === null ? made : { ...made, created: at }, d = dated.kind === 'kit' ? kit.book?.settle(dated, this.#proj()) ?? dated : dated, before = this.list(), cap = capReached(this.#doc, this.#coin);
    this.draft = null; this.cursor = null; this.#held = null;
    if (!fits(d)) { this.message = { text: t('A drawing needs its points on the chart, at prices above zero.'), warn: true }; this.#changed(); return; }
    if (cap) {
      this.message = { text: cap === 'coin' ? t('This coin has as many drawings as it can keep (100): delete one to add another.') : t('The page keeps 1,000 drawings in all: delete some to add more.'), warn: true };
      this.tool = null; this.#changed(); return;
    }
    this.#write([...before, d], { before });
    this.selected = d.id;
    if (!this.host.settings().keep) this.tool = null;
    this.#changed();
  }

  // ---- editing --------------------------------------------------------------------------------------------------------------

  /** The drawings were switched off (or other settings changed): what cannot be seen is not selected, hovered or being placed. */
  settingsChanged(): void {
    if (this.host.settings().shown) return;
    if (this.selected || this.hover || this.tool) { this.selected = null; this.hover = null; this.tool = null; this.draft = null; this.cursor = null; this.#dropPositionWarning(); this.#changed(); }
  }

  /** Change a drawing (its look, its options, its text, a point typed in), as one step; a locked drawing is only unlocked, hidden or shown. */
  update(id: string, patch: Partial<Omit<Drawing, 'id' | 'kind' | 'created'>>): void {
    if (this.readOnly) return;
    const before = this.list(), d = before.find(x => x.id === id); if (!d) return;
    if (d.locked && Object.keys(patch).some(k => k !== 'locked' && k !== 'hidden')) return;
    if (!fits({ ...d, ...patch })) return;
    if (patch.alert === true) this.#armed.set(id, (this.#armed.get(id) ?? 0) + 1);
    this.#write(before.map(x => x.id === id ? { ...x, ...patch } : x), { before });
    // A drawing hidden is let go: nothing unseen stays selected (Delete would remove it with nothing on screen).
    if (patch.hidden === true) { if (this.selected === id) this.selected = null; if (this.hover?.id === id) this.hover = null; }
    this.#changed();
  }

  remove(id: string): void {
    if (this.readOnly) return;
    const before = this.list(), d = before.find(x => x.id === id); if (!d || d.locked) return;
    this.#write(before.filter(x => x.id !== id), { before });
    if (this.selected === id) this.selected = null;
    this.#changed();
  }

  /** A copy of a drawing a little later and lower, selected. */
  duplicate(id: string): void {
    if (this.readOnly) return;
    const before = this.list(), d = before.find(x => x.id === id); if (!d) return;
    if (capReached(this.#doc, this.#coin)) { this.message = { text: t('This coin has as many drawings as it can keep (100): delete one to add another.'), warn: true }; this.onChange(); return; }
    const pr = this.#proj(), at = { x: 0, y: 0 }, now = Date.now(), copy = [[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([x, y]) => deltaOf(pr, at, { x: x! * pr.w * 0.03, y: y! * pr.h * 0.03 })).map(m => copyOf(d, m.dt, m.dp, now, m.k)).find(fits);
    if (!copy) { this.message = { text: t('A drawing needs its points on the chart, at prices above zero.'), warn: true }; this.onChange(); return; }
    this.#write([...before, copy], { before });
    this.selected = copy.id;
    this.#changed();
  }

  /** Delete this coin's drawings that are not locked, as one step. */
  removeAll(): void {
    if (this.readOnly) return;
    const before = this.list(), kept = before.filter(d => d.locked);
    if (kept.length === before.length) return;
    this.#write(kept, { before });
    if (this.selected && !kept.some(d => d.id === this.selected)) this.selected = null;
    this.#changed();
  }

  /** Whether a coin's list can become `next` within the caps (Undo or Redo after drawings were added since). */
  #room(next: readonly Drawing[]): boolean {
    const now = this.list().length;
    if (next.length <= now) return true;
    if (next.length > MAX_PER_COIN || totalOf(this.#doc) - now + next.length > MAX_TOTAL) {
      this.message = { text: t('That step cannot be taken back: it would keep more drawings than the page can (100 a coin, 1,000 in all).'), warn: true };
      this.onChange(); return false;
    }
    return true;
  }

  undo(): boolean {
    if (this.readOnly) return false;
    const h = this.#history(), peek = h.peekUndo(); if (!peek || !this.#room(peek)) return false;
    const back = h.undo(); if (!back) return false;
    this.#write(back, null); this.#save();
    if (this.selected && !this.get(this.selected)) this.selected = null;
    this.#changed();
    return true;
  }

  redo(): boolean {
    if (this.readOnly) return false;
    const h = this.#history(), peek = h.peekRedo(); if (!peek || !this.#room(peek)) return false;
    const forward = h.redo(); if (!forward) return false;
    this.#write(forward, null); this.#save();
    if (this.selected && !this.get(this.selected)) this.selected = null;
    this.#changed();
    return true;
  }

  /** Read drawings from a file into what is kept, as one step for this coin (and kept for the others); what it did, in words. */
  importText(text: string): string {
    if (this.#newer) return t('These drawings were saved by a newer version of the page: reload it to see and change them.');
    if (this.host.replaying()) return t('Drawings are added on the live chart, not during a replay.');
    if (this.host.settings().locked) return t('The drawings are locked: unlock them in Drawings to add one.');
    const before = this.list(), read = importInto(this.#doc, text);
    if (read.error === 'size') return t('That file is too large to be drawings from this page.');
    if (read.error === 'version') return t('That file was written by a newer version of the page.');
    if (read.error) return t('That file is not drawings from this page.');
    this.#doc = read.doc;
    const after = this.list();
    if (after.length !== before.length) this.#history().push(before, after);
    this.#save(); this.#changed();
    const added = tn(read.added, '{n} drawing added.', '{n} drawings added.');
    return read.skipped ? `${added} ${tn(read.skipped, '{n} left out: a coin keeps 100 and the page 1,000.', '{n} left out: a coin keeps 100 and the page 1,000.')}` : added;
  }

  /** Centre the map on a drawing. */
  find(id: string): void {
    let d = this.get(id); if (!d) return;
    if (d.hidden) { if (this.readOnly) return; this.update(id, { hidden: false }); d = this.get(id); if (!d) return; }
    if (!this.host.settings().shown) this.host.reveal();
    const v = this.host.view, ts = d.points.map(q => q.t), ps = d.points.map(q => q.p);
    const tm = (v.t0 + v.t1) / 2, pm = (v.p0 + v.p1) / 2;
    const time = d.kind === 'level' ? { t0: tm, t1: tm } : { t0: Math.min(...ts), t1: Math.max(...ts) };
    const prices = d.kind === 'vline' ? { p0: pm, p1: pm } : { p0: Math.min(...ps), p1: Math.max(...ps) };
    this.selected = id; this.host.focus({ ...time, ...prices });
    this.#changed();
  }

  /** Add up what happened in a zone, or in a level's row over the time on the map, with the Range tool. */
  inspect(id: string): void {
    const d = this.get(id); if (!d) return;
    if (d.kind === 'zone') {
      const [a, b] = d.points as [Anchor, Anchor];
      this.host.inspect({ t0: Math.min(a.t, b.t), t1: d.extendRight ? this.host.now() : Math.max(a.t, b.t), p0: Math.min(a.p, b.p), p1: Math.max(a.p, b.p) });
    } else if (d.kind === 'level') {
      const p = d.points[0]!.p, v = this.host.view, step = this.host.restingAt(p)?.step ?? (v.p1 - v.p0) / 100;
      this.host.inspect({ t0: v.t0, t1: Math.min(v.t1, this.host.now()), p0: p - step / 2, p1: p + step / 2 });
    }
  }

  /** Esc: a drag goes back, a drawing half placed is dropped, an armed tool is put away, the selection is let go (true when one of them was). */
  cancel(): boolean {
    if (this.#drag) { this.#abortDrag(); return true; }
    if (this.draft) { this.draft = null; this.#pen = null; this.cursor = null; this.#held = null; this.#dropPositionWarning(); this.#changed(); return true; }
    if (this.tool) { this.disarm(); return true; }
    if (this.selected) { this.selected = null; this.#changed(); return true; }
    return false;
  }

  /**
   * The keys the drawing tools take, when no field, editor or window has them: Esc, Delete and Backspace for the drawing selected, and
   * Ctrl+Z (Cmd on a Mac), Ctrl+Shift+Z and Ctrl+Y for Undo and Redo, when there is something to take back or do again.
   */
  key(e: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey' | 'target' | 'defaultPrevented'>, dialogOpen: boolean): boolean {
    const target = e.target as { tagName?: unknown; isContentEditable?: unknown } | null;
    if (e.defaultPrevented || dialogOpen || (target && (target.isContentEditable === true || (typeof target.tagName === 'string' && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))))) return false;
    const mod = e.ctrlKey || e.metaKey, key = e.key.toLowerCase();
    if (e.key === 'Escape' && !mod && !e.altKey) return this.cancel();
    // While a drawing is placed: Enter ends one of as many points as one likes, Backspace (and Undo) takes the last point back.
    if (this.draft && ((e.key === 'Enter' && !mod) || (e.key === 'Backspace' && !mod) || (mod && !e.shiftKey && key === 'z'))) return e.key === 'Enter' ? this.finish() : this.unplace();
    if ((e.key === 'Delete' || e.key === 'Backspace') && !mod && !e.altKey) { const d = this.shown().find(x => x.id === this.selected); if (!d || d.locked || this.readOnly) return false; this.remove(d.id); return true; }
    if (mod && !e.altKey && key === 'z') return e.shiftKey ? this.redo() : this.undo();
    if (mod && !e.altKey && !e.shiftKey && key === 'y') return this.redo();
    return false;
  }

  // ---- alerts ---------------------------------------------------------------------------------------------------------------

  /**
   * A price was read (the chart market's): every bell it reached goes off through the page's alerts (draw/alerts.ts `reached`). Every tab
   * judges, so each sounds as it always did. A bell that goes off once switches itself off only when the alert reached the person (heard here,
   * or sent by the tab that sends the coin's alerts: `DrawHost.alert`); one that reached nobody stays on for the next time.
   *
   * A bell is judged only once it has stood unchanged since the reading before (`#steady`): one put, moved, typed, or brought back by Undo or
   * Redo onto the price is a drawing put there, not the price moving through it.
   */
  markMoved(look: PriceLook): void {
    this.list();
    const before = this.#lastLook, list = this.list(), steady = this.#steady(list);
    this.#lastLook = look;
    if (this.#newer || this.host.replaying()) return;
    for (const hit of reached(before, look, steady)) {
      const d = list.find(x => x.id === hit.id);
      if (!d) continue;
      const reachedThem = this.host.alert(alertText(d, hit), `level:${d.id}`), armed = this.#armed.get(d.id) ?? 0;
      // Switched off only if it is still the bell that went off: one the person switched off and on again, set to every time or moved meanwhile
      // is a new choice of theirs, and stays as they left it (a new label, or another tab's save, is no such choice).
      if (d.alertOnce) void reachedThem.then(ok => {
        const cur = this.get(d.id);
        if (ok && cur && cur.alert && cur.alertOnce && bellShape(cur) === bellShape(d) && (this.#armed.get(d.id) ?? 0) === armed) this.#disarm(new Set([d.id]));
      });
    }
  }

  /** The bells that stood unchanged since the last reading, and each bell's shape now for the next (`bellShape`). */
  #steady(list: readonly Drawing[]): Drawing[] {
    const seen = this.#seen, now = new Map<string, string>(), out: Drawing[] = [];
    for (const d of list) {
      if (!d.alert || !canAlert(d.kind)) continue;
      const shape = bellShape(d);
      now.set(d.id, shape);
      if (seen.get(d.id) === shape) out.push(d);
    }
    this.#seen = now;
    return out;
  }

  /**
   * Data came while the price stayed where it was (a quiet market reads no new price while nothing trades or moves): the last reading still
   * stands, so its time moves on with the data, and the price after a long lull is judged against it, not taken for one after a gap. When no
   * data comes at all (the feed gone, the tab asleep), the time stops, and a reading over a minute later starts afresh (`LOOK_GAP_MS`).
   */
  alive(at: number): void {
    const last = this.#lastLook;
    if (last && at > last.at && at - last.at <= LOOK_GAP_MS) this.#lastLook = { ...last, at };
  }

  /** Another market, or a replay begun or ended: the next price starts afresh (another market's price is no move from the last one's). */
  forgetPrice(): void { this.#lastLook = null; this.#seen = new Map(); }

  /**
   * Switch off bells that went off once. Kept at once (another tab reads it from storage, and only the bells change there), into what is kept
   * now: a save another tab made since this one last read is read first, so nothing of it is written over. Written into every step Undo holds,
   * a drag under way included (kept as it was before the drag: the drag's own list is kept only when it ends), so no Undo or Redo switches them
   * back on; it is no step of its own. A locked drawing too: the lock keeps the person's own hands off it, and going off once is what they
   * asked of its bell.
   */
  #disarm(ids: ReadonlySet<string>): void {
    if (this.#newer) return;
    // Another tab's save not read here yet is read first (a newer page's: nothing is written over it). Only a save another tab made: what is
    // kept is compared with what this tab last read or kept, never with what it holds, which storage full or switched off may not have.
    const kept = this.store.load();
    if (kept === null || shapeOf(kept, true) !== this.#keptShape) this.#reload();
    if (this.#newer) return;
    const off = (list: readonly Drawing[]): readonly Drawing[] => list.some(d => ids.has(d.id) && d.alert) ? list.map(d => ids.has(d.id) ? { ...d, alert: false } : d) : list;
    this.#write(off(this.list()), null);
    this.#history().rewrite(off);
    const drag = this.#drag;
    if (drag) this.#drag = { ...drag, before: off(drag.before), original: ids.has(drag.original.id) ? { ...drag.original, alert: false } : drag.original };
    this.#save(this.#committedDoc());
    this.#changed();
  }

  // ---- bells, for the Notify panel ------------------------------------------------------------------------------------------------

  /** Every drawing with its bell on, of every coin (the panel lists them all; only this coin's are judged here). */
  bells(): { coin: string; drawing: Drawing }[] {
    this.#sync();
    const out: { coin: string; drawing: Drawing }[] = [];
    for (const [coin, list] of Object.entries(this.#doc.coins)) for (const drawing of list) if (drawing.alert && canAlert(drawing.kind)) out.push({ coin, drawing });
    return out;
  }

  /**
   * Change a bell from the Notify panel: how often it goes off, or switch it off. This coin's as a step Undo can take back (as from the bar);
   * another coin's is written at once, since that coin's steps are not held on this page.
   */
  setBell(coin: string, id: string, patch: Pick<Partial<Drawing>, 'alert' | 'alertOnce'>): void {
    if (this.#newer || this.host.settings().locked) return;
    this.#sync();
    if (coin === this.#coin) { this.update(id, patch); return; }
    const list = this.#doc.coins[coin], d = list?.find(x => x.id === id);
    if (!list || !d || d.locked) return;
    const coins = { ...this.#doc.coins, [coin]: list.map(x => x.id === id ? { ...x, ...patch } : x) };
    this.#doc = { version: versionOf(coins), coins };
    this.#save();
    this.#changed();
  }

  /**
   * A level with its bell on at a price of this coin (the map's menu, the Notify panel), as one step. False where none can be added, with the
   * reason in `message` where there is one to say.
   */
  addAlertLevel(price: number): boolean {
    if (this.host.replaying()) { this.message = { text: t('Drawings are added on the live chart, not during a replay.'), warn: false }; this.onChange(); return false; }
    if (this.host.settings().locked) { this.message = { text: t('The drawings are locked: unlock them in Drawings to add one.'), warn: false }; this.onChange(); return false; }
    if (this.#newer || !(price > 0) || !Number.isFinite(price)) return false;
    this.#sync();
    if (capReached(this.#doc, this.#coin)) { this.message = { text: t('This coin has as many drawings as it can keep (100): delete one to add another.'), warn: true }; this.onChange(); return false; }
    const before = this.list(), d = { ...newDrawing('level', [{ t: this.host.now(), p: price }], Date.now()), alert: true, alertOnce: true };
    if (!fits(d)) return false;
    if (!this.host.settings().shown) this.host.reveal();
    this.#write([...before, d], { before });
    this.selected = d.id;
    this.#changed();
    return true;
  }
}

/** What a bell says when it goes off: the price it names and the drawing's label when it has one. */
export function alertText(d: Drawing, hit: Reached): string {
  const label = d.text.trim();
  if (hit.kind === 'zone') {
    const low = fmtPrice(Math.min(d.points[0]!.p, d.points[1]!.p)), high = fmtPrice(Math.max(d.points[0]!.p, d.points[1]!.p));
    return label ? t('Price entered {low} to {high}: {label}', { low, high, label }) : t('Price entered your zone {low} to {high}', { low, high });
  }
  const price = fmtPrice(hit.price);
  if (hit.kind === 'trend') return label ? t('Price crossed your trend line at {price}: {label}', { price, label }) : t('Price crossed your trend line at {price}', { price });
  return label ? t('Price reached {price}: {label}', { price, label }) : t('Price reached your level at {price}', { price });
}
