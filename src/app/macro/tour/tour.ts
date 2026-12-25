import './tour.css';
import { isCoarse, onLayoutMode } from '../../device.ts';
import type { MacroPage } from '../page.ts';
import type { MacroSettings } from '../state.ts';
import { TOGETHER } from '../together.ts';
import { factsOf, type Facts } from './facts.ts';
import { Film, SceneLeft, readMs } from './film.ts';
import { LOOKS, STORY, answering, famousOf, type Scene, type SceneId, type Story, type Take } from './scenes.ts';
import { Stage, type Mark } from './stage.ts';
import { Strip } from './strip.ts';

/**
 * The tour of the Macro view. It plays on the page itself and stands in nobody's way: nothing is dimmed or blocked, and whatever the visitor does
 * is done at once. A press, the wheel or a key holds the tour until it is asked to go on; a mouse moved over the chart takes the hand's place for
 * as long as it moves. The first time the view is opened it starts by itself and goes as far as its question to the visitor; it goes on from there
 * only for someone who took part. What it shows is lent (state.ts `lend`), so whichever way it ends the page is as it was.
 */
export interface TourHow {
  /** It started by itself. */ readonly auto: boolean;
  /** This part alone: what a "Show me" of the guide asked for. */ readonly only?: SceneId | undefined;
  /** Back to the guide: to the passage it was asked from, or to what the tour leaves out. */
  guide(): void;
  /** The screen was turned while it ran: where it goes on. */ readonly from?: Place | undefined;
  /** `took`: the visitor took part; `began`: it had begun at all; `turned`: the screen was turned, and it is to go on from there. */
  ended(how: 'done' | 'left', took: boolean, began: boolean, turned?: Place): void;
}
/** Where a tour stands: its scene, what has been chosen so far, and the part of the time that was in view before it. */
export interface Place { readonly scene: SceneId; readonly story: Story; readonly window: { t0: number; t1: number } | null }
const still = (): boolean => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
/** What a scene is drawn with, over the visitor's own settings: the whole history in dollars, with what the coins cost behind it. The heat map waits for its own scene. */
const PLAIN: Partial<MacroSettings> = { fold: '', measure: '', scale: 'log', grain: 'auto', holders: 'all', ladder: true };
/** A mouse that moved this far (px) wants to point; then how long it may rest before the hand comes back, and how long the end waits for a press (ms). */
const MOVED = 14, RESTED = 5000, WAITS = 45_000, LEAD_WAITS = 11_000, LEAD_RESTS = 9000;
/** The longest its first scene waits for the dials to know their past, and for the price of today (ms). */
const DIALS_WAIT = 8000;

export class MacroTour {
  readonly strip: Strip; readonly stage: Stage;
  #f: Facts | null = null; #scenes: Scene[] = []; #i = 0; #film = new Film(); #look: Scene | null = null;
  readonly #story: Story;
  #frame = 0; #last = 0; #over = false; #held = false; #borrowed = false; #asks = false; /** The part the guide asked for has been shown: it stands at its end. */ #shown = false; #took = false; #idle = 0; #far = 0; #mouse: { x: number; y: number } | null = null;
  #lead: { tell: (day: number) => void; done: (day: number | null) => void; day: number | null; from: { x: number; y: number } | null } | null = null; #turn: (() => void) | null = null; #said = { at: 0, ms: 0 };
  /** The part of the time that was in view before, and whether the visitor has moved the chart in this scene. */
  #alone = false; #learned = false; readonly #follows: Mark; #lamps = ''; #window: { t0: number; t1: number } | null = null; #moved = false; #stopMode: () => void = () => {}; readonly #still = still();

  constructor(private page: MacroPage, private how: TourHow) {
    this.#story = how.from?.story ?? { day: 0, pick: null, shown: [], said: null };
    this.strip = new Strip({ back: () => this.#back(), toggle: () => this.#toggle(), next: () => this.#next(true), end: () => this.end('left'), guide: () => this.#home() }); this.stage = new Stage(page); this.#follows = answering(page, this.stage, () => page.day);
    page.root.append(this.strip.root, this.stage.root);
  }
  get running(): boolean { return this.#f !== null && !this.#over; }

  /** Once there is a history on the chart. */
  begin(): void {
    if (this.#over || this.#f) return; const { page } = this; page.quiet(); if (page.replaying) page.toggleReplay();
    const f = this.#f = factsOf(page.coin, page.allDays), only = this.how.only, v = page.chart.view, from = this.how.from; this.#window = from ? from.window : { t0: v.t0, t1: v.t1 }; if (!from) this.#story.day = famousOf(page, f);
    const all = [...STORY, ...Object.values(LOOKS)], one = only ? all.filter(s => s.id === only || (only === 'before' && (s.id === 'after' || s.id === 'now'))) : null; this.#scenes = (one ?? STORY).filter(s => s.can?.(page, f) !== false);
    if (!this.#scenes.length) { this.end('left'); return; }
    const open = { open: (id: SceneId) => this.#open(id), guide: () => this.#home(), course: () => this.#course(), end: () => this.end('done') };
    this.strip.fill([...new Set([...this.#scenes, ...(one ? [] : Object.values(LOOKS).filter(s => s.can?.(page, f) !== false))])].flatMap(s => s.captions(f, page, open)), this.#scenes.filter(s => s.id !== 'more').length);
    this.strip.root.classList.add('on'); this.#listen(); this.#stopMode = onLayoutMode(() => this.end('left', true)); this.#last = performance.now(); this.#frame = requestAnimationFrame(now => this.#tick(now));
    const at = from ? this.#scenes.findIndex(s => s.id === from.scene) : 0; if (at >= 0) this.#go(at); else { this.#i = this.#scenes.length - 1; this.#open(from!.scene); }
  }

  /** The facts as they are now: a new day, or a new price of today, may have come in since the last scene. */
  #facts(): Facts { const d = this.page.allDays, f = this.#f!; return f.last === d.n - 1 && f.price === d.c[d.n - 1] ? f : this.#f = factsOf(this.page.coin, d); }

  // ---- the scenes ------------------------------------------------------------------------------------------------------------------

  get #scene(): Scene { return this.#look ?? this.#scenes[this.#i]!; }
  #go(i: number): void { this.#look = null; this.#i = Math.max(0, Math.min(this.#scenes.length - 1, i)); void this.#play(this.#scenes[this.#i]!); }
  /** A closer look from the end of the tour, or the question asked again of another day. */
  #open(id: SceneId): void {
    this.#took = true; this.#held = false; const i = this.#scenes.findIndex(s => s.id === id), look = LOOKS[id]; if (i >= 0) { this.#go(i); return; } if (look) { this.#look = look; void this.#play(look); }
  }
  #next(asked = false): void {
    if (asked) this.#took = true; this.#asks = false; if (asked) this.#held = this.#borrowed = false;
    if (this.#turn) { const go = this.#turn; this.#turn = null; go(); return; }
    if (asked && this.#lead) { const { done, day } = this.#lead; this.#lead = null; done(day); return; }
    if (this.#look) { this.#go(this.#scenes.length - 1); return; } if (this.#i < this.#scenes.length - 1) { this.#go(this.#i + 1); return; }
    if (!this.how.only) { if (asked) this.end('done'); } else if (asked) this.#home(); else { this.#shown = this.#asks = true; this.#idle = 0; this.#keys(); }
  }
  #home(): void { this.end('done'); this.how.guide(); }
  #course(): void { this.end('done'); void this.page.course.take(); }
  #back(): void { this.#took = true; this.#held = this.#borrowed = false; if (this.#look) this.#go(this.#scenes.length - 1); else this.#go(this.#i - 1); }
  /** Held and let go by the key in the strip. At a question it was asked by itself, going on is the visitor's yes. */
  #toggle(): void { if (this.#shown) { this.#held = false; this.#go(0); return; } if (this.#asks) { this.#next(true); return; } this.#took = true; this.#held = !this.#held; if (!this.#held) { this.#borrowed = false; this.#idle = 0; } this.#keys(); }

  async #play(scene: Scene): Promise<void> {
    this.#film.leave(); this.#lead = null; this.#turn = null; this.#asks = this.#shown = false; this.stage.clear(); this.strip.figure(null); this.strip.word(null); this.#borrowed = this.#moved = false; const film = this.#film = new Film(this.#still), { page } = this;
    page.drawing.show(null); page.foldAt(null); page.lead(''); page.bar.slideTo(null); if (!scene.cut && page.replaying) page.toggleReplay();
    page.settings.lend(null); page.settings.lend({ ...PLAIN, on: page.settings.state.on.filter(id => id !== TOGETHER), ...scene.set }); if (page.chart.flat !== 0) page.chart.turnTo(null, 0);
    // A scene that was left at once may have sent the view off to its own window: on its way there it still stands near the whole.
    if (!scene.cut) { const w = page.chart.whole, v = page.chart.view; if (page.chart.moving || Math.abs(v.t0 - w.t0) + Math.abs(v.t1 - w.t1) > (w.t1 - w.t0) * 0.004) page.chart.fit(700); }
    this.#keys();
    if (scene.id === 'life' && !this.#learned) { try { await this.#learn(film); } catch { return; /* gone on without them */ } finally { this.#learned = true; } }
    const f = this.#facts(), take: Take = {
      page, film, stage: this.stage, strip: this.strip, f, story: this.#story,
      say: (id, title, body) => { const same = this.strip.saying === id; this.strip.say(id, title, body, same); if (!same || !this.#lead) this.#said = { at: film.at, ms: readMs(`${title ?? ''}${body ?? ''}` || this.strip.words) }; },
      read: () => this.#still ? new Promise<void>((done, left) => { this.#turn = done; film.ask(0, new Promise<null>(() => { /* until the scene is left */ })).catch(left); this.#asks = true; this.#keys(); }) : film.over(Math.max(0, this.#said.ms - (film.at - this.#said.at))),
      lead: tell => new Promise<number | null>((done, left) => { page.chart.letGo(); this.#lead = { tell, done, day: null, from: null }; this.#idle = 0; film.ask(0, new Promise<null>(() => { /* until the scene is left */ })).catch(left); }),
      take: day => { const lead = this.#lead; if (!lead) return; this.#lead = null; this.#took = true; this.#held = this.#borrowed = false; lead.done(day); },
      open: id => this.#open(id), guide: () => this.#home(), course: () => this.#course(), end: () => this.end('done'),
    };
    try {
      await scene.play(take);
      if (scene.id === 'more') { this.#keys(); return; }
      this.#next();
    } catch (e) { if (e instanceof SceneLeft) return; console.error('A scene of the tour could not be shown:', e); this.end('left'); }
  }
  /** The first words are there at once. The dials may still be fetching their past, and the price of today may be on its way: the hand stands at today until they have come. */
  async #learn(film: Film): Promise<void> {
    const { page } = this, known = (): boolean => page.pinsKnown && page.fresh, until = performance.now() + DIALS_WAIT; if (known()) return; this.strip.say('life'); if (!this.#still) this.stage.hand = this.#facts().last;
    await film.ask(DIALS_WAIT * 2, (async () => { while (!known() && performance.now() < until && !this.#over) await new Promise(done => window.setTimeout(done, 100)); return null; })());
  }
  #keys(): void {
    const part = this.how.only !== undefined, last = this.#i === this.#scenes.length - 1; this.strip.root.classList.toggle('last', this.#scene.id === 'more');
    this.strip.state({ playing: !this.#held && !this.#asks, lit: part && last && (this.#shown || (this.#asks && this.#still)) ? 'guide' : this.#held || this.#asks ? 'play' : this.#lead?.day != null ? 'next' : null, first: this.#i === 0 && !this.#look, last, still: this.#still, part, over: this.#shown });
  }

  #tick(now: number): void {
    if (this.#over) return; this.#frame = requestAnimationFrame(t => this.#tick(t)); const dt = Math.min(100, Math.max(0, now - this.#last)); this.#last = now; const { page } = this;
    const lead = this.#lead, waits = this.#asks || this.#scene.id === 'more';
    const alone = lead?.day === null && this.how.auto && !this.#took && this.#film.at > LEAD_WAITS; if (alone !== this.#alone) { this.#alone = alone; this.#idle = 0; this.stage.root.classList.toggle('asks', alone); }
    if (this.#borrowed || lead?.day != null || waits || alone) this.#idle += dt;
    if (this.#borrowed && !this.#held && this.#idle > RESTED) { this.#borrowed = false; this.#idle = 0; }
    if ((alone || (waits && (!this.#still || (this.how.auto && !this.#took)))) && this.#idle > WAITS) { this.end(this.#took ? 'done' : 'left'); return; }
    if (lead) {
      // The visitor's own pointer over the chart: the words follow it, and its day is taken where it comes to rest.
      // A mouse that lies on the chart already, or only crosses its edge, has not chosen anything yet: the question stays until it sets out.
      const q = page.chart.pointer, on = q && !this.stage.hand && (q.region === 'plot' || q.region === 'strip'); if (on) lead.from ??= { x: q.x, y: q.y };
      if (on && (lead.day !== null || q.touch || Math.hypot(q.x - lead.from!.x, q.y - lead.from!.y) > MOVED)) { const day = page.day; if (day !== lead.day) { const first = lead.day === null; lead.day = day; this.#took = true; this.#idle = 0; lead.tell(day); if (first) this.#keys(); } }
      if (!this.#still && !this.#held && !alone && (lead.day === null ? this.#film.at > LEAD_WAITS : this.#idle > LEAD_RESTS)) { this.#lead = null; lead.done(lead.day); }
    }
    if (!this.#held && !this.#borrowed && !this.#asks && lead?.day == null) this.#film.tick(dt);
    this.stage.instead = this.#scene.id === 'life' && (this.#borrowed || this.#held) && !this.stage.mine && page.chart.pointer?.region === 'plot' ? this.#follows : null;
    const hand = this.stage.hand; if (this.#borrowed || this.#held) { this.stage.hand = null; this.stage.release(); } this.stage.frame(now); this.stage.hand = hand;
    const key = `${page.day}|${page.days.n}|${page.known}|${page.palette.label}|${this.strip.room}`; if (key !== this.#lamps) { this.#lamps = key; const s = page.bar.lampsSize; if (s.w) page.bar.lampsInto(this.strip.lamps, isCoarse() ? Math.min(1, 150 / s.w) : Math.max(0.8, Math.min(2, this.strip.room / s.h, 250 / s.w))); }
    this.strip.progress(this.#look ? this.#scenes.length : this.#i, this.#scene.id === 'life' && !this.#learned ? 0 : this.#scene.ms && !this.#shown ? Math.min(1, this.#film.at / this.#scene.ms) : 1);
  }

  // ---- the visitor's hands -----------------------------------------------------------------------------------------------------------

  readonly #off = new AbortController();
  #listen(): void {
    const on = { capture: true, signal: this.#off.signal }, mine = (e: Event): boolean => e.target instanceof Node && (this.strip.root.contains(e.target) || this.stage.root.contains(e.target)), chart = (e: Event): boolean => e.target instanceof Node && this.page.chart.root.contains(e.target);
    window.addEventListener('pointermove', e => {
      if (!e.isTrusted || mine(e)) return; const was = this.#mouse; this.#mouse = { x: e.clientX, y: e.clientY }; if (this.#lead || this.#borrowed || this.#asks) this.#idle = 0;
      // The hand has the chart: a mouse that only trembled is kept from it, one that sets out takes the hand's place.
      if (!chart(e) || this.stage.hand === null || this.#borrowed || this.#held || e.pointerType === 'touch') return; this.#far += was ? Math.hypot(e.clientX - was.x, e.clientY - was.y) : 0;
      if (this.#far < MOVED) { e.stopPropagation(); return; } this.#far = 0; this.#idle = 0; this.#borrowed = true;
    }, on);
    window.addEventListener('pointerdown', e => {
      if (!e.isTrusted || mine(e)) return; this.#idle = 0; if (chart(e) && !this.#lead) this.#moved = true; if (this.#scene.id === 'more' || this.#asks) return;
      if (this.#lead) { if (chart(e) && this.page.chart.pointer) this.#down = { x: e.clientX, y: e.clientY }; else if (!chart(e)) this.#hold(); return; }
      this.#hold();
    }, on);
    // A press on a day takes it; a drag moves the chart, as it always does. A finger's first touch only points.
    window.addEventListener('pointerup', e => {
      const d = this.#down; this.#down = null; if (!d || !e.isTrusted || !this.#lead) return; if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 5) { this.#moved = true; return; } if (e.pointerType === 'touch') return;
      const lead = this.#lead; if (lead.day === null) return; this.#lead = null; this.#took = true; lead.done(lead.day);
    }, on);
    window.addEventListener('wheel', e => { if (e.isTrusted && !mine(e)) { this.#idle = 0; if (chart(e)) this.#moved = true; if (!this.#lead && !this.#asks && this.#scene.id !== 'more') this.#hold(); } }, { ...on, passive: true });
    window.addEventListener('keydown', e => { if (!e.isTrusted || mine(e) || /^(Shift|Control|Alt|Meta|Tab|Escape)$/.test(e.key)) return; this.#idle = 0; if (!this.#asks && this.#scene.id !== 'more') this.#hold(); }, on);
  }
  #down: { x: number; y: number } | null = null;
  #hold(): void { if (this.#held) return; this.#held = true; this.#keys(); }

  /** Everything the tour put up comes down, and the page is as it was; what the visitor changed meanwhile stays. */
  end(how: 'done' | 'left', turned = false): void {
    if (this.#over) return; this.#over = true; const { page } = this, had = document.activeElement instanceof Node && this.strip.root.contains(document.activeElement), back = this.#f && (this.#scene.cut || !this.#moved) ? this.#window : null;
    this.#film.leave(); this.#off.abort(); this.#stopMode(); cancelAnimationFrame(this.#frame); this.stage.clear(); this.stage.root.remove(); this.strip.root.remove(); page.drawing.show(null); page.foldAt(null); page.lead(''); page.bar.slideTo(null);
    if (this.#f) { if (page.replaying && this.#scene.cut) page.toggleReplay(); page.settings.lend(null); const m = page.settings.state.measure; if (m) page.measure(m); const v = page.chart.view; if (back && !turned && Math.abs(v.t0 - back.t0) + Math.abs(v.t1 - back.t1) > (back.t1 - back.t0) * 0.004) page.chart.go(back.t0, back.t1, 500); }
    if (had) page.chart.over.focus({ preventScroll: true }); this.how.ended(how, this.#took, this.#f !== null, turned && this.#f ? { scene: this.#scene.id, story: this.#story, window: this.#window } : undefined);
  }
}
