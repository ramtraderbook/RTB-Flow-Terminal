import { t, tn } from '../../i18n.ts';
import { el } from '../../dom.ts';
import { DAY, firstDays } from '../candles.ts';
import { INDICATORS, indicator } from '../catalog.ts';
import type { ChartGuest, GuestRoom } from '../chart.ts';
import { lampInks } from '../meter.ts';
import type { MacroPage } from '../page.ts';
import { withRoom } from '../scale.ts';
import { paintBlind, paper, type Paper } from './blind.ts';
import { paintClimb, paintField, paintMade, paintMiners, paintTen } from './made.ts';
import { STRIP, TALL, behind, beside, disc, ground, isLow, over, ring, runOf, swarm, words, type Room, type Run, type Spot } from './marks.ts';
import { short, usd } from './say.ts';
import type { Coin, Truth } from './truth.ts';
import type { Mark, Scene } from './types.ts';

/**
 * The course's side of the chart. It draws a scene as the chart's guest, on the chart's own canvases and in the same picture, so nothing lags behind the
 * price while the window moves; and it takes the hand, for a question that is answered on the chart, or else to say what day and price lie under it. A new
 * scene comes in one order: the window moves, the days since the last cut are uncovered from left to right, then the marks come, and what the hand can take.
 */
export interface Point { readonly x: number; readonly y: number; readonly day: number; readonly price: number; readonly touch: boolean }
/** A question that is answered on the chart: it hears of the hand and draws what it holds. */
export interface Hand {
  /** A mouse over the chart with nothing pressed; null: it has left. */
  over?(q: Point | null): void;
  down?(q: Point): void; pull?(q: Point): void; up?(q: Point, moved: boolean): void;
  key?(e: KeyboardEvent): boolean;
  /** What it draws under the scene's marks, and over them. */
  under?(r: Room): void; draw?(r: Room): void;
  readonly cursor?: string;
}
interface Window4 { t0: number; t1: number; p0: number; p1: number }
interface Lie { readonly key: string; readonly of: readonly Coin[]; readonly size: number; readonly to: readonly Spot[] }
/** How long the window moves, a mark takes to come, a year to be uncovered and a machine to stop (ms). */
const MOVE = 760, GROW = 300, OPEN = 3000, HOP = 900, STOP = 700;
const ORDER: readonly Mark['k'][] = ['strip', 'bars', 'gauge', 'columns', 'stickers', 'days', 'bell', 'band', 'spans', 'line', 'curve', 'paint', 'hundred', 'leaps', 'drop', 'signs', 'note', 'coin', 'flag', 'lamps'];
const ease = (s: number): number => s < 0.5 ? 4 * s ** 3 : 1 - (-2 * s + 2) ** 3 / 2;
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const keyOf = (m: Mark): string => m.k === 'paint' ? 'paint' : m.k === 'bars' ? `bars|${m.words}|${m.of.length}|${JSON.stringify(m.parts ?? '')}` : m.k === 'gauge' ? `gauge|${m.id}|${m.upto ?? ''}` : m.k === 'curve' ? `curve|${m.id}|${m.from}|${m.to}` : JSON.stringify(m);
/** Something of the course's own on paper that covers the chart. */
const instead = (s: Scene): boolean => !!(s.made || s.ten || s.miners || s.climb || s.field);
const strip = (s: Scene): number => s.marks?.some(isLow) ? s.tall ? TALL : STRIP : 0;

export class Board implements ChartGuest {
  readonly ahead = 0; readonly edge = 0;
  readonly root = el('div', { class: 'mc-board' });
  /** What takes the hand and the keys of a question that is answered on the chart. */
  readonly glass = el('div', { class: 'mc-board-glass' });
  readonly #lamps = el('div', { class: 'mc-board-lamps', hidden: true });
  #hand: Hand | null = null; #read: Point | null = null; #scene: Scene | null = null; #gone = false; #box: GuestRoom | null = null; #size = ''; #placed = false;
  /** The scene's clock, which runs only while there is something to move, and where its parts lie on it. */
  #t = 0; #last = 0; #frame = 0; #end = 0; #move = 0; #grow = 0;
  #a: Window4 = { t0: 0, t1: 1, p0: 1, p1: 2 }; #b: Window4 = this.#a; #cutA = 0; #cut = 0; #drawn = -1; #open = 0; #opens = false; #off = 0;
  #born = new Map<string, number>(); #sides = new Map<string, number>(); #coins: { key: string; of: readonly Coin[]; was: readonly Coin[] | null; since: number } | null = null;
  readonly #pins = new Map<HTMLElement, () => Spot | null>();
  /** A lamp pressed, where that is asked for. */
  #onLamp: ((id: string) => void) | null = null;

  constructor(private page: MacroPage, private T: Truth, private still: boolean) { this.root.append(this.glass, this.#lamps); this.#listen(); }

  get scene(): Scene | null { return this.#scene; }

  // ---- scenes ----------------------------------------------------------------------------------------------------------------------

  show(scene: Scene): void {
    const was = this.#scene, { page, T } = this, first = !was, still = this.still || document.hidden; this.#scene = scene; this.#read = null; this.#buildLamps(scene); this.#sides.clear(); this.#placed = false;
    const from = first || was.blind ? scene.cut : this.#drawn; if (!scene.blind) page.setAsOf(scene.cut);
    this.#a = { ...this.#now() }; this.#b = this.#fit(scene); const near = (a: number, b: number, by: number): boolean => Math.abs(a - b) < by * 0.002, span = this.#b.t1 - this.#b.t0, tall = Math.log(this.#b.p1 / this.#b.p0);
    const same = near(this.#a.t0, this.#b.t0, span) && near(this.#a.t1, this.#b.t1, span) && near(Math.log(this.#a.p0), Math.log(this.#b.p0), tall) && near(Math.log(this.#a.p1), Math.log(this.#b.p1), tall);
    this.#move = still || first || scene.blind || was.blind || same ? 0 : MOVE; this.#cut = scene.cut; this.#cutA = Math.min(Math.max(from, scene.from), scene.cut); const days = scene.blind ? 0 : this.#cut - this.#cutA; this.#grow = still || !days ? 0 : clamp(260 + days * 0.9, 500, 1500);
    // The cover of an unknown day comes off once; the scenes after that show it open.
    this.#opens = !!scene.blind?.open && !(was?.blind?.open && was.blind.day === scene.blind.day); this.#open = still || !this.#opens ? 0 : OPEN;
    // Of the same machines, those that stop do so one after the other.
    const ten = scene.miners, before = was?.miners; this.#off = ten ? !still && before && String(before.costs) === String(ten.costs) ? before.off : ten.off : 0; if (ten) this.#open = STOP * Math.abs(ten.off - this.#off);
    this.#t = 0; const start = this.#move + this.#grow, born = new Map<string, number>(); let i = 0;
    for (const m of scene.marks ?? []) { const key = keyOf(m), held = this.#born.has(key) && !was?.blind; born.set(key, still || held ? -Infinity : start + Math.min(420, 70 * i++)); } this.#born = born;
    this.#end = start + GROW + Math.min(420, 70 * i) + this.#open; this.#drawn = -1; this.#lay(); this.#wake();
  }
  /** The same scene with other marks, while a hand pulls at something: at once, and the window stays. */
  live(scene: Scene): void { this.#scene = scene; this.#off = scene.miners?.off ?? 0; this.#buildLamps(scene); this.#born = new Map((scene.marks ?? []).map(m => [keyOf(m), -Infinity])); if (scene.cut !== this.#cut) { this.page.setAsOf(scene.cut); this.#cut = this.#cutA = scene.cut; this.#grow = 0; this.#drawn = -1; this.#lay(); } this.page.chart.invalidate(); }

  /** Whether the scene is still coming. */
  get busy(): boolean { return this.#t < this.#end; }
  #now(): Window4 { const v = this.page.chart.view; return { t0: v.t0, t1: v.t1, p0: v.p0, p1: v.p1 }; }
  #wake(): void { if (!this.#frame && !this.#gone) { this.#last = performance.now(); this.#frame = requestAnimationFrame(now => this.#tick(now)); } }
  #tick(now: number): void {
    this.#frame = 0; if (this.#gone) return; this.#t += clamp(now - this.#last, 0, 50); this.#last = now; this.#lay();
    if (this.#t < this.#end) this.#frame = requestAnimationFrame(q => this.#tick(q));
  }
  /** The window and the last day as they are at this moment of the scene. */
  #lay(): void {
    const { chart } = this.page, v = chart.view, e = this.#move ? ease(clamp(this.#t / this.#move, 0, 1)) : 1, a = this.#a, b = this.#b, mix = (x: number, y: number): number => x + (y - x) * e, grown = (x: number, y: number): number => Math.exp(mix(Math.log(x), Math.log(y)));
    if (e >= 1) Object.assign(v, b);
    else {
      // The place that stands still while the span changes stays where it is, so the way there is one zoom.
      const A = a.t1 - a.t0, B = b.t1 - b.t0; if (Math.abs(B - A) > A * 1e-3) { const stay = (a.t0 * B - b.t0 * A) / (B - A), span = grown(A, B); v.t0 = stay - (stay - a.t0) / A * span; v.t1 = v.t0 + span; } else { v.t0 = mix(a.t0, b.t0); v.t1 = mix(a.t1, b.t1); }
      v.p0 = grown(a.p0, b.p0); v.p1 = grown(a.p1, b.p1);
    }
    const g = this.#grow ? clamp((this.#t - this.#move) / this.#grow, 0, 1) : 1, cut = Math.round(this.#cutA + (this.#cut - this.#cutA) * g); if (cut !== this.#drawn && !this.#scene?.blind) { this.#drawn = cut; const all = this.page.allDays; chart.days = firstDays(all, Math.min(all.n, cut + 1)); }
    chart.invalidate();
  }
  /** The window that holds a scene: its days, the prices of the days that are shown, and what its marks need, with room for the lamps above and a strip below. */
  #fit(s: Scene): Window4 {
    const { T } = this, h = Math.max(120, this.page.chart.plotH), marks = s.marks ?? [], span = (s.to - s.from + 1) * DAY; let lo = Infinity, hi = 0; const add = (p: number): void => { if (p > 0) { lo = Math.min(lo, p); hi = Math.max(hi, p); } };
    for (let i = Math.max(0, s.from); i <= Math.min(s.to, s.cut, T.days.n - 1); i++) add(T.close(i)); s.reach?.forEach(add);
    for (const m of marks) if (m.k === 'line') add(m.price); else if (m.k === 'band') { add(m.lo); add(m.hi); } else if (m.k === 'drop') { add(m.from); add(m.to); } else if (m.k === 'coin') add(T.close(m.day));
    const has = (k: Mark['k']): boolean => marks.some(m => m.k === k), above = clamp(((this.#lamps.hidden ? 0 : this.#lamps.offsetHeight + 4) + (has('note') || has('stickers') ? 34 : 0) + 38) / h, 0.07, 0.42), below = strip(s) ? strip(s) + 0.05 : clamp(34 / h, 0.06, 0.16);
    return { t0: T.time(s.from) - span * 0.012, t1: T.time(s.to + 1) + span * (s.to <= s.cut ? 0.045 : 0.01), ...withRoom(lo, hi, 'log', above, below) };
  }

  // ---- drawing (the chart's guest) -------------------------------------------------------------------------------------------------

  #room(g: CanvasRenderingContext2D, box: GuestRoom, last = this.#drawn, moving = this.#t < this.#move): Room {
    const { T } = this, s = this.#scene!, z = s.blind ? paper(box, s.blind) : null, x = (day: number): number => box.view.xOf(T.days.from + (day + 0.5) * DAY, box.w), y = (price: number): number => box.view.yOf(price, box.h); let run: Run | null = null;
    // Where the price runs is worked out once a picture, and only for a picture with words in it.
    const line = (): Run => { if (z) { const { day, open, after, years } = s.blind!, from = after ? 0 : -365, p = T.close(day); return runOf(box.w, years ? 0 : (open ? Math.min(365, T.days.n - 1 - day) : 0) - from + 1, i => [z.x(from + i), z.y(T.close(day + from + i) / p)]); } const from = Math.max(0, Math.floor((box.view.t0 - T.days.from) / DAY) - 1), to = Math.min(last, Math.ceil((box.view.t1 - T.days.from) / DAY)); return runOf(box.w, Math.max(0, to - from + 1), i => [x(from + i), y(T.close(from + i))]); };
    return { g, p: box.p, T, w: box.w, h: box.h, narrow: box.narrow, foot: box.h * (1 - (z ? 0 : strip(s))), axisX: box.axisX, axisW: box.axisW, x, y, last, taken: [], sides: this.#sides, moving, get run() { return run ??= line(); } };
  }
  /** Every plate gets its place at once, as there will be room for it when the scene stands: none of them jumps on the way there. */
  #settle(box: GuestRoom): void {
    this.#placed = true; const s = this.#scene!, g = this.#scratch, { view } = this.page.chart; if (!g || s.blind) return; const was = this.#now(); Object.assign(view, this.#b); const r = this.#room(g, box, s.cut, false); this.#words(r, s, () => 1); Object.assign(view, was);
  }
  readonly #scratch = el('canvas', { width: 1, height: 1 }).getContext('2d');
  /** All that carries words, in its order: what the lamps leave free, the hand's ground, the marks, and what the hand holds. */
  #words(r: Room, s: Scene, come: (m: Mark) => number): void {
    if (!this.#lamps.hidden) r.taken.push({ x0: 0, y0: 0, x1: r.w, y1: this.#lamps.offsetTop + this.#lamps.offsetHeight }); const k = this.#ready, held = (draw: ((r: Room) => void) | undefined): void => { if (!draw || (k <= 0 && r.g !== this.#scratch)) return; r.g.save(); r.g.globalAlpha *= k; draw(r); r.g.restore(); };
    let lie: Lie | null = null; for (const m of s.marks ?? []) { r.taken.push(...ground(r, m)); if (m.k === 'hundred') { lie = this.#lie(r, m); for (const q of lie.to) r.taken.push({ x0: q.x - lie.size, y0: q.y - lie.size, x1: q.x + lie.size, y1: q.y + lie.size }); } }
    held(this.#hand?.under?.bind(this.#hand)); for (const m of [...s.marks ?? []].sort((a, b) => ORDER.indexOf(a.k) - ORDER.indexOf(b.k))) if (m.k === 'hundred') { if (r.g !== this.#scratch) this.#hundred(r, lie!, come(m)); } else over(r, m, come(m)); held(this.#hand?.draw?.bind(this.#hand));
  }
  /** How far what the hand can take has come: it waits until the window stands and all its days are there. */
  get #ready(): number { return this.still ? 1 : clamp((this.#t - this.#move - this.#grow) / GROW, 0, 1); }
  #come(m: Mark): number { const at = this.#born.get(keyOf(m)) ?? -Infinity; return at === -Infinity ? 1 : clamp((this.#t - at) / GROW, 0, 1); }
  behind(g: CanvasRenderingContext2D, box: GuestRoom): void { const s = this.#scene; if (!s || s.blind) return; const r = this.#room(g, box); for (const m of s.marks ?? []) if (m.k === 'days' || m.k === 'band') behind(r, m, this.#come(m)); }
  over(g: CanvasRenderingContext2D, box: GuestRoom): void {
    const s = this.#scene; if (!s) return; this.#box = box; this.#light(box.p); const size = `${box.w}|${box.h}`, r = this.#room(g, box);
    // Another size (a turned screen, a panel of another height): the same scene, laid out anew.
    if (size !== this.#size) { this.#size = size; this.#b = this.#fit(s); this.#move = 0; this.#sides.clear(); this.#placed = false; this.#lay(); } if (!this.#placed) this.#settle(box);
    if (s.blind) { paintBlind(r, box, s.blind, !s.blind.open ? 0 : this.#open ? ease(clamp(this.#t / this.#open, 0, 1)) : 1); g.save(); g.beginPath(); g.rect(0, 0, box.w, box.h); g.clip(); this.#words(r, s, () => 1); g.restore(); this.#place(); return; }
    if (instead(s)) { if (s.made) paintMade(r, box, s.made); if (s.ten) paintTen(r, box, s.ten); if (s.miners) paintMiners(r, box, s.miners, this.#off + (s.miners.off - this.#off) * (this.#open ? clamp(this.#t / this.#open, 0, 1) : 1)); if (s.climb) paintClimb(r, box, s.climb); if (s.field) paintField(r, box, s.field); this.#place(); return; }
    g.save(); g.beginPath(); g.rect(0, 0, box.w, box.h); g.clip(); this.#words(r, s, m => this.#come(m)); if (this.#read) this.#paintRead(r, this.#read); g.restore(); for (const m of s.marks ?? []) beside(r, m, this.#come(m)); this.#place();
  }
  /** The hundred coins of a scene, and where each of them comes to lie. */
  #lie(r: Room, m: Extract<Mark, { k: 'hundred' }>): Lie { const key = `${m.day}|${m.price ?? ''}`, of = this.#coins?.key === key ? this.#coins.of : this.T.hundred(m.day, m.price), size = r.narrow ? 3.6 : Math.min(5.5, 3.2 + r.h / 260); return { key, of, size, to: swarm(r, of, size, r.foot) }; }
  #hundred(r: Room, { key, of: next, size, to }: Lie, k: number): void {
    if (k <= 0) return; const held = this.#coins;
    if (held?.key !== key) { const moved = held && next.some((c, i) => c.day !== held.of[i]!.day); this.#coins = { key, of: next, was: moved && !this.still ? held.of : null, since: this.#t }; if (moved && !this.still) { this.#end = Math.max(this.#end, this.#t + HOP); this.#wake(); } }
    const { of, was, since } = this.#coins!, u = was ? ease(clamp((this.#t - since) / HOP, 0, 1)) : 1, at = was && u < 1 ? swarm(r, was, size, r.foot) : to;
    r.g.save(); r.g.globalAlpha *= k; of.forEach((c, i) => { const a = at[i]!, b = to[i]!; disc(r.g, r.p, a.x + (b.x - a.x) * u, a.y + (b.y - a.y) * u - (a === b ? 0 : 26 * Math.sin(Math.PI * u) * Math.min(1, Math.abs(b.x - a.x) / 40)), size, c.loss); }); r.g.restore();
  }
  /** The day under a hand that only looks: its date and price, and the coins at a loss where the strip shows them. */
  #paintRead(r: Room, q: Point): void {
    const { T } = this, x = r.x(q.day), y = r.y(T.close(q.day)), n = this.#scene?.marks?.some(m => m.k === 'strip') ? T.seen[q.day]! : -1, own = this.#scene?.marks?.find(m => m.k === 'gauge'), v = own?.of[q.day] ?? NaN; r.g.save(); r.g.strokeStyle = r.p.muted; r.g.lineWidth = 1; r.g.setLineDash([3, 3]); r.g.beginPath(); r.g.moveTo(x, 0); r.g.lineTo(x, r.h); r.g.stroke(); r.g.restore(); ring(r, x, y, 'plain', 4.5);
    words(r, `${short(T, q.day)} · ${usd(T.close(q.day))}${n >= 0 ? ` · ${t('{n} of 100', { n })}` : ''}${own && Number.isFinite(v) ? ` · ${own.reads(v)}` : ''}${own?.second && Number.isFinite(own.second.of[q.day]!) ? ` · ${own.second.reads(own.second.of[q.day]!)}` : ''}`, x, y, { off: q.touch ? 46 : 12, sides: ['up', 'right', 'left', 'down'], key: 'read' });
  }

  // ---- lamps -----------------------------------------------------------------------------------------------------------------------

  /** They burn as the page's own do, in the light of its gauges (meter.ts). */
  #light(p: GuestRoom['p']): void { const ink = lampInks(this.page.look.light, p).low; if (ink !== this.#lamp) { this.#lamp = ink; this.page.root.style.setProperty('--c-lamp', ink); } }
  #lamp = '';
  /** The lamps over the chart, each with its name where there is the width for it: those lit, those nobody can say it of, those that are out. */
  #buildLamps(s: Scene): void {
    const m = s.blind ? undefined : s.marks?.find(q => q.k === 'lamps'), row = this.#lamps; if (!m) { row.hidden = true; row.dataset.of = ''; return; }
    const is = new Map<string, string>([...(m.out ?? []).map(id => [id, 'out'] as const), ...(m.half ?? []).map(id => [id, 'half'] as const), ...m.lit.map(id => [id, 'lit'] as const)]), ids = INDICATORS.filter(i => is.has(i.id)).map(i => i.id), of = ids.join();
    if (row.dataset.of !== of) { row.dataset.of = of; row.replaceChildren(...ids.map(id => { const b = el('button', { type: 'button', class: 'mc-course-lamp', ariaLabel: indicator(id)!.name(), tip: indicator(id)!.name() }, el('i'), el('span', { textContent: indicator(id)!.short() })); b.dataset.id = id; b.onclick = () => this.#onLamp?.(id); return b; }), el('b', { class: 'mc-board-lit' })); }
    row.hidden = false; for (const b of row.querySelectorAll<HTMLButtonElement>('.mc-course-lamp')) { const now = is.get(b.dataset.id!)!; if (b.dataset.is !== now) b.dataset.is = now; b.tabIndex = this.#onLamp ? 0 : -1; }
    row.querySelector('.mc-board-lit')!.textContent = tn(m.lit.length, '{n} lit', '{n} lit');
  }
  set onLamp(f: ((id: string) => void) | null) { this.#onLamp = f; this.#lamps.classList.toggle('asks', f !== null); for (const b of this.#lamps.querySelectorAll<HTMLButtonElement>('.mc-course-lamp')) b.tabIndex = f ? 0 : -1; }

  // ---- the hand --------------------------------------------------------------------------------------------------------------------

  /** A question takes the hand over, or gives it back. */
  set hand(h: Hand | null) { this.#hand = h; this.#read = null; this.#placed = false; this.glass.style.cursor = h?.cursor ?? ''; this.page.chart.invalidateOver(); }
  /** Keep a button or a grip at a place of the chart; returns how to take it away. */
  pin(node: HTMLElement, at: () => Spot | null): () => void { this.#pins.set(node, at); this.root.append(node); this.page.chart.invalidateOver(); return () => { this.#pins.delete(node); node.remove(); }; }
  #place(): void { const k = this.#ready, seen = k < 1 ? k.toFixed(2) : ''; for (const [node, at] of this.#pins) { const q = at(); node.hidden = q === null; node.style.opacity = seen; if (q) node.style.transform = `translate(${q.x.toFixed(1)}px, ${q.y.toFixed(1)}px)`; } }
  repaint(): void { this.page.chart.invalidateOver(); }
  /** Where a day closed, on the chart; and the multiples of a price up its side: of an unknown day's, or of the last one's over the year that follows it. */
  on(day: number): Spot { const b = this.#box, { T } = this; return b ? { x: b.view.xOf(T.days.from + (day + 0.5) * DAY, b.w), y: b.view.yOf(T.close(day), b.h) } : { x: 0, y: 0 }; }
  y(price: number): number { const b = this.#box; return b ? b.view.yOf(price, b.h) : 0; }
  x(day: number): number { return this.on(day).x; }
  get wide(): number { return this.#box?.w ?? 0; }
  get multiples(): Paper | null {
    const b = this.#box, s = this.#scene, { T } = this; if (!b || !s) return null; if (s.blind) return paper(b, s.blind);
    const x = (d: number): number => b.view.xOf(T.days.from + (T.x + d + 0.5) * DAY, b.w); return { x, y: k => b.view.yOf(T.now * k, b.h), at: y => b.view.pOf(y, b.h) / T.now, from: x(0), to: Math.min(b.w, x(365)) };
  }

  #point(e: PointerEvent): Point | null {
    const b = this.#box, s = this.#scene; if (!b || !s) return null; const at = this.glass.getBoundingClientRect(), x = clamp(e.clientX - at.left, 0, b.w), y = clamp(e.clientY - at.top, 0, b.h);
    return { x, y, day: clamp(Math.floor((b.view.tOf(x, b.w) - this.T.days.from) / DAY), Math.max(0, s.from), Math.min(s.to, s.cut)), price: b.view.pOf(y, b.h), touch: e.pointerType === 'touch' };
  }
  #listen(): void {
    const g = this.glass; let held: { id: number; x: number; y: number; moved: boolean } | null = null;
    const look = (q: Point | null): void => { if (this.#hand?.over && !q?.touch) { this.#hand.over(q); return; } if (this.#hand?.down || this.#scene?.blind || (this.#scene && instead(this.#scene))) return; const was = this.#read?.day; this.#read = q; if (q?.day !== was) this.repaint(); };
    g.addEventListener('pointerdown', e => { if (e.button > 0 || held) return; const q = this.#point(e); if (!q) return; e.preventDefault(); if (g.tabIndex >= 0) g.focus({ preventScroll: true }); held = { id: e.pointerId, x: q.x, y: q.y, moved: false }; try { g.setPointerCapture(e.pointerId); } catch { /* gone already */ } if (this.#hand?.down) this.#hand.down(q); else look(q); });
    g.addEventListener('pointermove', e => { const q = this.#point(e); if (!q) return; if (!held) { look(q); return; } if (e.pointerId !== held.id) return; if (Math.hypot(q.x - held.x, q.y - held.y) > (q.touch ? 6 : 3)) held.moved = true; if (this.#hand?.pull) this.#hand.pull(q); else look(q); });
    const end = (e: PointerEvent, lost: boolean): void => { if (!held || e.pointerId !== held.id) return; const q = this.#point(e), { moved } = held; held = null; if (q && this.#hand?.up) this.#hand.up(q, moved || lost); else if (!this.#hand?.down && e.pointerType === 'touch') look(null); };
    g.addEventListener('pointerup', e => end(e, false)); g.addEventListener('pointercancel', e => end(e, true)); g.addEventListener('pointerleave', () => { if (!held) look(null); });
    g.addEventListener('keydown', e => { if (this.#hand?.key?.(e)) { e.preventDefault(); e.stopPropagation(); } }); g.addEventListener('contextmenu', e => e.preventDefault());
  }

  // The chart's own hands are not on it while the course runs: the glass lies over it.
  grab(): boolean { return false; } pull(): void { /* never held */ } drop(): void { /* never held */ } click(): boolean { return false; } cursor(): string { return ''; }
  end(): void { this.#gone = true; cancelAnimationFrame(this.#frame); this.root.remove(); this.page.root.style.removeProperty('--c-lamp'); }
}
