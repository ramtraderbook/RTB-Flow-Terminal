import { t } from '../i18n.ts';
import { RUNS_ON, SignalsAhead } from './ahead.ts';
import { Fan, MOST_DAYS, type Way } from './ahead-fan.ts';
import { paintDoors, paintWay, type Doors, type Ring, type WayStep } from './ahead-paint.ts';
import { DAY } from './candles.ts';
import { indicator } from './catalog.ts';
import type { ChartGuest, GuestRoom, Pointer } from './chart.ts';
import { COMPASS, type CompassView } from './compass-view.ts';
import { dayWords, macroPrice } from './dates.ts';
import type { HorizonView } from './horizon-view.ts';
import { HIGH, LOW } from './meter.ts';
import type { MacroPage } from './page.ts';
import { TOGETHER, hundred } from './together.ts';
import { heatInks, inkOf } from './together-map.ts';
import type { AllStrip } from './together-strip.ts';

/**
 * The room right of today: a price supposed on a day to come, and what everything drawn would say of it. One place is meant, and all of them show it:
 * the way there runs over the price, the Compass's line runs on to its reading of that day, and every row of the heat map runs on in its colours.
 * It can be pointed at from any of them. In the plot a height is a price; in the Compass's strip and in the line of all signals it is a reading, and the
 * price is the one that would read it on that day; on a signal's row it is the nearest price at which that signal would be among its lowest or highest.
 * A press keeps the place, its ring is pulled, Escape lets go. None of it says where the price goes: only what would be read if it went there evenly.
 */
/** Room after today while something drawn can speak of it, in days; how long the pointer rests there before it does; and the pieces a way is drawn in. */
const ROOM_DAYS = 500, DWELL_MS = 150, PIECES = 72;
/** The days a door is worked out for stand this many pixels apart at most; and how long that may take each time the chart is drawn over. */
const APART = 8, SLICE_MS = 7;
/** The farthest price a reading of the signals leads to, as a multiple of today's: some lie where no chart would be left. */
const FARTHEST = 24;
/** About as wide as the words beside a place come out (px). */
const WORDS_W = 230;
/** The fan is made anew once today's price is further from where it was made than this (a growth). */
const DRIFT = 0.01;

/** A price supposed on a day to come: the start of that day, the price, and by what it was meant: the Compass, all signals, or one of them. */
export interface Place { readonly at: number; readonly price: number; readonly by: string; /** Asked for by a reading, in a strip: the price may lie beyond the scale, which then widens to hold it. */ readonly far?: boolean }
/** A price as a hand means it: three figures. */
const round = (p: number): number => Number(p.toPrecision(3));

export class AheadView implements ChartGuest {
  ahead = 0; least = 0; spare = 0;
  #aim: Place | null = null; #kept: Place | null = null; #rested = 0; #wait = 0; #ring: Ring | null = null; #grip: { x: number; y: number; holds: number | null } | null = null;
  #fan: { readonly of: string; readonly start: number; readonly signals: SignalsAhead; readonly fan: Fan | null } | null = null; #filling = 0; #doors = { id: '', on: new Map<number, Doors>() }; #finer = 0;
  readonly #listeners = new Set<() => void>(); #told = '';
  constructor(private page: MacroPage, private compass: CompassView, private map: AllStrip, private horizon: HorizonView | null = null) {}
  get edge(): number { return this.compass.edge; }
  /** Told when another place is supposed, or none. */
  tell(f: () => void): void { this.#listeners.add(f); }

  // ---- what can be told ------------------------------------------------------------------------------------------------------------

  /** The signals of the days to come, while the heat map is drawn and the chart ends today, in dollars; null too where a family's figures are missing. */
  get fan(): Fan | null {
    const { page } = this; if (page.asOf !== null || page.chart.flat !== 0 || !page.mapped) return null; const g = page.grounds(), start = g.days.c[g.days.n - 1]!, held = this.#fan;
    if (held?.of === g.of && Math.abs(Math.log(start / held.start)) < DRIFT) return held.fan;
    window.clearTimeout(this.#filling); this.#filling = 0; this.#doors = { id: '', on: new Map() }; const signals = new SignalsAhead(g), fan = signals.whole ? new Fan(signals) : null; this.#fan = { of: g.of, start, signals, fan }; return fan;
  }
  /** The ways nobody has asked for yet, one between two frames, once a pointer is on the chart: any of them may be next. */
  #fill(): void {
    if (this.#filling || !this.fan) return; const step = (): void => { const f = this.#fan?.fan; if (f?.more()) this.#filling = window.setTimeout(step, 24); else this.#filling = -1; }; this.#filling = window.setTimeout(step, 24);
  }
  /** The last day a price can be supposed on; null where none can. */
  get #reaches(): number | null {
    const { days, asOf } = this.page; if (!days.n || asOf !== null) return null; const c = this.compass.reaches, f = this.fan ? days.from + (days.n - 1 + MOST_DAYS) * DAY : null; return c === null ? f : f === null ? c : Math.min(c, f);
  }
  #daysTo(at: number): number { const { days } = this.page; return Math.round((at - days.from) / DAY) - (days.n - 1); }

  // ---- what is supposed ------------------------------------------------------------------------------------------------------------

  get kept(): Place | null { return this.#kept; }
  /** The place all that is drawn runs on to: the one pointed at, or the one kept. */
  get to(): Place | null { return this.#aim ?? this.#kept; }
  /** The place whose readings are shown: a kept one steps back while a day of the past is pointed at. */
  get supposed(): Place | null { return this.#aim ?? (this.page.day >= this.page.days.n - 1 ? this.#kept : null); }
  /** The way the heat map's rows run on by: to that place, or where there is none as if the price stood still. */
  get rows(): { readonly way: Way; readonly to: Place | null } | null { const { fan, to } = this; if (!fan) return null; const n = to ? this.#daysTo(to.at) : ROOM_DAYS; return n >= 1 ? { way: fan.to(n, to ? to.price : fan.start), to } : null; }
  /** What all signals would say at the place supposed: the reading and the four votes. */
  get all(): { readonly read: number; readonly votes: readonly number[] } | null { const s = this.supposed, r = s ? this.rows : null; return r ? { read: r.way.read(r.way.days), votes: [0, 1, 2, 3].map(k => r.way.vote(k, r.way.days)) } : null; }

  /** The page draws again: the chart keeps its room after today while something drawn can speak of it, or soon will. */
  refresh(): void {
    const { page } = this, now = page.asOf === null; if (!now || !(this.compass.on || page.mapped)) { this.#aim = this.#kept = null; } const to = now && (this.compass.on || page.maps) ? ROOM_DAYS : 0, least = this.horizon?.least ?? 0, spare = least ? page.chart.endRoom : 0; if (to === this.ahead && least === this.least && spare === this.spare) return;
    // Where the chart stood at one of its spans it stands at it still, with the other room; at once where it is only the words at its end that came or went, and while the course has the chart: the stretch it gives back at its end is not to be carried off again.
    const was = page.days.n ? page.spanNow() : null, same = to === this.ahead && least === this.least; this.ahead = to; this.least = least; this.spare = spare; if (was) page.span(was, same || page.course.running ? 0 : undefined);
  }
  quiet(): void { this.#aim = null; this.#rested = 0; window.clearTimeout(this.#wait); this.#say(); }
  /** Escape: the price supposed goes. */
  letGo(): boolean { if (!this.#kept) return false; this.#kept = null; this.#say(); this.page.chart.invalidateOver(); return true; }

  heed(q: Pointer | null): void { this.#follow(q); this.horizon?.heed(q, this.to); }
  #follow(q: Pointer | null): void {
    if (q) this.#fill(); const to = q && !q.touch && !this.#kept && !this.#grip ? this.#meant(q) : null; if (!to) { this.#aim = null; this.#rested = 0; window.clearTimeout(this.#wait); this.#say(); return; }
    if (!this.#rested) { this.#rested = performance.now(); this.#wait = window.setTimeout(() => this.page.chart.invalidateOver(), DWELL_MS + 12); }
    this.#aim = performance.now() - this.#rested >= DWELL_MS ? to : null; this.#say();
  }
  #say(): void { const s = this.supposed, key = s ? `${s.at}|${s.price}` : ''; if (key === this.#told) return; this.#told = key; for (const f of this.#listeners) f(); }
  /** The day under a point right of today, as far as anything can be told; null on the days there are. */
  #dayAt(x: number): number | null { const { chart, days } = this.page, most = x < chart.plotW ? this.#reaches : null, at = days.from + Math.floor((chart.view.tOf(x, chart.plotW) - days.from) / DAY) * DAY; return most !== null && at >= days.from + days.n * DAY ? Math.min(at, most) : null; }
  /** The price a point of that room means. */
  #meant({ x, y, region }: Pick<Pointer, 'x' | 'y' | 'region'>): Place | null {
    const { chart } = this.page, at = this.#dayAt(x), v = chart.view, ph = chart.plotH; if (at === null) return null; const put = (price: number, by: string): Place => ({ at, price: round(Math.max(v.pOf(ph - 4, ph), Math.min(v.pOf(4, ph), price))), by }), far = (price: number, by: string): Place => ({ at, price: round(price), by, far: true });
    if (region === 'plot') return put(v.pOf(y, ph), this.compass.reaches !== null ? COMPASS : TOGETHER);
    const id = region === 'strip' ? chart.stripAt(y)?.id : undefined, r = id ? chart.roomOf(id) : null; if (!r) return null;
    if (id === COMPASS) { const p = this.compass.priceFor(r, x, y, at); return p === null ? null : far(p, COMPASS); }
    const fan = id === TOGETHER ? this.fan : null, asks = fan ? this.map.asks(y) : null; if (!fan || !asks) return null; const n = this.#daysTo(at), { start } = fan;
    const near = (p: number): number => Math.max(start / FARTHEST, Math.min(start * FARTHEST, p)); if (asks.id === TOGETHER) return far(near(fan.priceAt(n, asks.level!) ?? (asks.level! > fan.to(n, start).read(n) ? Infinity : 0)), TOGETHER);
    if (!RUNS_ON.has(asks.id)) return null; const { low, high } = this.#doorsOn(asks.id, n), off = (p: number | null): number => p === null ? Infinity : Math.abs(Math.log(p / start));
    return far(near(low === null && high === null ? start : off(low) <= off(high) ? low! : high!), asks.id);
  }

  // ---- over the plot (ChartGuest) --------------------------------------------------------------------------------------------------

  reach(t0: number, t1: number): { readonly lo: number; readonly hi: number } | null { return this.horizon?.reach(t0, t1) ?? null; }
  /** The scale stands still while a ring is pulled over it. */
  holds(): number | null { const { to } = this; return this.#grip ? this.#grip.holds : to?.far ? to.price : null; }
  /** Whether the words beside a place, at its height, would reach under the chart's legend, which on a phone is nearly as wide as the plot. */
  #underLegend(to: Place): boolean { const { chart } = this.page, x = chart.view.xOf(to.at + DAY / 2, chart.plotW); return (x + 14 + WORDS_W < chart.plotW ? x : x - 14 - WORDS_W) < chart.legendRight; }
  get clear(): number { const { to } = this; return to?.far && this.#underLegend(to) ? this.page.chart.legendFoot + 8 : 0; }
  behind(ctx: CanvasRenderingContext2D, r: GuestRoom): void { this.compass.behind(ctx, r); this.horizon?.behind(ctx, r); }
  over(ctx: CanvasRenderingContext2D, r: GuestRoom): void { this.horizon?.lit(ctx, r); this.compass.over(ctx, r); this.#ring = this.#paintTo(ctx, r); this.horizon?.over(ctx, r, this.#ring?.box ?? null); }
  /** The way to the place supposed, and what would be read there. */
  #paintTo(ctx: CanvasRenderingContext2D, r: GuestRoom): Ring | null {
    const to = this.compass.rowed ? null : this.to; if (!to || this.#reaches === null) return null; const compass = this.compass.ahead(to.at, to.price), rows = this.rows; if (!compass && !rows) return null;
    // The colours are those of what was pointed at, where it is still drawn.
    const by = (to.by === COMPASS ? compass : rows) ? to.by : compass ? COMPASS : TOGETHER, day = dayWords(to.at), price = macroPrice(to.price), all = rows ? `${t('All signals')} ${hundred(rows.way.read(rows.way.days))}` : '', touch = !!this.page.chart.pointer?.touch || r.narrow; let under = false;
    let said: readonly [string, string] = [by === COMPASS ? [`${compass!.read} · ${compass!.zone}`, all].filter(Boolean).join(' · ') : [all, ...(compass ? [`${t('Compass')} ${compass.read}`] : [])].join(' · '), t('{price} on {day}, at a steady pace', { price, day })];
    if (by !== COMPASS && by !== TOGETHER) {
      const at = this.#doorsOn(by, this.#daysTo(to.at)), led = at.low !== null && round(at.low) === to.price ? 'low' : at.high !== null && round(at.high) === to.price ? 'high' : null, inks = heatInks(r.p), words = { low: at.low === null ? '' : t('in its lowest 5 % below {price}', { price: macroPrice(round(at.low)) }), high: at.high === null ? '' : t('in its highest 5 % above {price}', { price: macroPrice(round(at.high)) }) };
      paintDoors(ctx, r, this.#doorsOf(by), inks, { doors: at, led, ...words }); under = led === 'low'; said = [indicator(by)!.name(), led ? `${words[led]} · ${day}` : said[1]];
    }
    // Beside Horizon's fan the highest prices in sight lie just under the legend, whose row then says the most; and on a phone the legend reaches over the words themselves: there it is said under the place.
    const { chart } = this.page, foot = this.#underLegend(to) ? chart.legendFoot : this.horizon?.drawn ? chart.legendBottom : -Infinity; if (r.view.yOf(to.price, r.h) < foot + 44) under = true;
    return paintWay(ctx, r, by === COMPASS ? compass!.way : this.#wayBy(by, to, rows!.way), said, this.#kept !== null, touch, under);
  }
  /** The way to a place in the colours of all signals or of one: how high the price would stand by it on each day. */
  #wayBy(by: string, to: Place, way: Way): WayStep[] {
    const { days, palette } = this.page, start = days.c[days.n - 1]!, from = days.from + (days.n - 0.5) * DAY, inks = heatInks(palette), ends = (by === TOGETHER ? this.page.allOn()?.ends : null) ?? { low: LOW, high: HIGH };
    return Array.from({ length: PIECES + 1 }, (_, k) => { const d = way.days * k / PIECES, on = Math.max(1, Math.round(d)), v = by === TOGETHER ? way.read(on) : way.place(by, on); return { t: from + d * DAY, price: start * (to.price / start) ** (k / PIECES), ink: inkOf(v, inks), part: v <= ends.low ? 0 : v >= ends.high ? 2 : 1 }; });
  }
  /** A signal's two doors so many days on: between two known days that stand close, else worked out in full, since a price among its lowest or highest is asked for exactly. */
  #doorsOn(id: string, n: number): Doors {
    if (this.#doors.id !== id) this.#doors = { id, on: new Map() }; const { on } = this.#doors, held = on.get(n); if (held) return held; const { days } = this.page, fine = this.#fine(), a = on.get(n - n % fine || 1), b = on.get(Math.min(MOST_DAYS, n - n % fine + fine));
    if (a && b) { const at = days.from + (days.n - 1 + n) * DAY, w = (at - a.at) / (b.at - a.at), mid = (u: number | null, v: number | null): number | null => u !== null && v !== null ? u * (v / u) ** w : w < 0.5 ? u : v; return { at, low: mid(a.low, b.low), high: mid(a.high, b.high) }; }
    return this.#work(id, n);
  }
  #work(id: string, n: number): Doors {
    const { on } = this.#doors, { days } = this.page, { signals } = this.#fan!, d = { at: days.from + (days.n - 1 + n) * DAY, low: signals.priceAt(id, n, LOW), high: signals.priceAt(id, n, HIGH) }; on.set(n, d); return d;
  }
  /** How many days lie between two that a door is worked out for, by how wide the chart is stretched. */
  #fine(): number { const { chart } = this.page, v = chart.view; return 2 ** Math.max(1, Math.ceil(Math.log2(APART / (chart.plotW / ((v.t1 - v.t0) / DAY))))); }
  /** Both of them through the room in sight: a few days first, then those between, some each time it is drawn, until they stand close enough. */
  #doorsOf(id: string): Doors[] {
    const { chart, days } = this.page, most = Math.min(MOST_DAYS, Math.ceil((chart.view.t1 - days.from) / DAY) - days.n + 1), fine = this.#fine(), { on } = this.#doors, end = performance.now() + SLICE_MS; let left = false;
    if (!on.has(1)) this.#work(id, 1); for (let step = Math.max(fine, 256); step >= fine && !left; step /= 2) for (let n = step; n < most + step && !left; n += step) { const d = Math.min(n, MOST_DAYS); if (on.has(d)) continue; if (performance.now() > end) left = true; else this.#work(id, d); }
    window.clearTimeout(this.#finer); if (left) this.#finer = window.setTimeout(() => chart.invalidateOver(), 8); return [...on].sort((a, b) => a[0] - b[0]).map(q => q[1]);
  }

  #onRing(x: number, y: number, touch: boolean): boolean { return this.#kept !== null && this.#ring !== null && Math.hypot(this.#ring.x - x, this.#ring.y - y) <= (touch ? 24 : 12); }
  #inLabel(x: number, y: number): 'off' | 'on' | null { const b = this.#kept ? this.#ring?.box : null; return !b || x < b.x || x > b.x + b.w || y < b.y || y > b.y + b.h ? null : x > b.x + b.w - 22 && y < b.y + 22 ? 'off' : 'on'; }
  grab(x: number, y: number, touch: boolean): boolean { if (!this.#onRing(x, y, touch)) return false; this.#grip = { x: this.#ring!.x - x, y: this.#ring!.y - y, holds: this.holds() }; return true; }
  pull(x: number, y: number): void {
    const g = this.#grip, k = this.#kept, { chart, days } = this.page, most = this.#reaches; if (!g || !k || most === null) return; const v = chart.view, first = days.from + days.n * DAY, at = days.from + Math.floor((v.tOf(x + g.x, chart.plotW) - days.from) / DAY) * DAY;
    this.#kept = { ...k, at: Math.max(first, Math.min(at, most)), price: round(v.pOf(Math.max(1, Math.min(chart.plotH - 1, y + g.y)), chart.plotH)) }; this.#say();
  }
  drop(): void { this.#grip = null; }
  click(x: number, y: number, touch: boolean): boolean {
    const label = this.#inLabel(x, y); if (label) { if (label === 'off') this.letGo(); return true; } if (this.#onRing(x, y, touch) || this.compass.press(x, y)) return true;
    const { chart } = this.page, to = this.#meant({ x, y, region: chart.regionAt(x, y) }); if (!to) return false;
    // What was kept by one signal's row is a price like any other from then on.
    this.#kept = to.by === COMPASS ? to : { ...to, by: TOGETHER }; this.#aim = null; this.#say(); chart.invalidateOver(); return true;
  }
  cursor(x: number, y: number): string { return this.#inLabel(x, y) === 'off' ? 'pointer' : this.#onRing(x, y, false) ? this.#grip ? 'grabbing' : 'grab' : ''; }
}
