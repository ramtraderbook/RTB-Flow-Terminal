import { t, tn } from '../i18n.ts';
import { HoverCard } from '../hovercard.ts';
import type { InfoLine } from '../infobox.ts';
import type { Indicator } from './catalog.ts';
import { DAY } from './candles.ts';
import { passesOf, type Pass } from './ahead-marks.ts';
import { restAt, type Level, type WayStep } from './ahead-paint.ts';
import { traceOf, type ChartStrip, type GuestRoom, type Pointer, type StripArt, type StripRoom } from './chart.ts';
import { ENTERS, SIGNALS, closeDoes, compassOn, crestsOf, dayOnWay, directionOn, doorsToday, edgesAhead, edgesOn, followedBy, heldOf, holdingOn, isLow, openDay, priceAhead, priceTonight, railsOn, standingsOn, stayOn, staysOf, toldDay, wayTo, zoneOf, type Compass, type Direction, type Signal, type Standing, type Step, type Zone } from './compass-file.ts';
import { DOOR, RULER_ROOM, bayOf, paintDoor, paintRails, paintRows, paintRuler, paintStrip, paintStripOver, paintStripes, pegY, readingText, rowsY, stripM, stripY, zoneInks, rulerEnds, type DoorRow, type StripNow, type StripWords } from './compass-paint.ts';
import { CompassSource, type CompassState, type DailyFiles } from './compass-source.ts';
import { directionName, earlierStays, zoneName } from './compass-words.ts';
import { axisPrice, changeText, dayWords, macroPrice, nearDay } from './dates.ts';
import { HALVINGS } from './fold.ts';
import type { MacroPage, Ready } from './page.ts';

/** The id its strip, its line over the price and its settings go by, beside the indicators' own. */
export const COMPASS = 'compass';
/** How far its line runs on past today as if the price stood still, in days. */
const STILL_DAYS = 500;

/** A signal is an entry into a zone and has its name. */
export const signalName = (s: Signal): string => zoneName(ENTERS[s]);

/** What is shown: the reading of a day, or of a close supposed `days` after the last finished one, with the prices the zones meet at there. */
export interface Shown { readonly c: Compass; readonly day: number; readonly m: number; readonly price: number; readonly days: number; readonly supposed: boolean; readonly edges: readonly number[]; readonly balance: number; readonly way: readonly Step[] | null }

/** The line over the price at which the reading is ×1: an indicator like the others to the legend, the axis and the hands that pull a line. */
const BALANCE: Indicator = {
  id: COMPASS, group: 'curves', over: true, chain: [], btc: true, name: () => t('Compass balance'), short: () => t('Balance'), asks: () => t('At what price is the reading ×1?'), how: () => '',
  since: { at: null, by: '', sure: 'none' }, color: ['#4a5263', '#c6cddb'], say: readingText, make: () => ({ lines: [], read: new Float64Array(0) }),
};

/**
 * The Compass on the chart: how far the price is from a balance of its own, as one reading a day. Its strip under the price, its balance
 * line over it, the ruler beside the axis and the dial in the bar are the same seven zones on the same scale, and they move together: over a day of
 * the past they say that day; over a price of the axis, or a row beside the strip, what a close there tonight would read; and of a price supposed on a
 * day to come (ahead-view.ts) what it would read then, where the strip's line runs on until that day, and by itself as if the price stood still.
 */
export class CompassView implements StripArt {
  readonly source: CompassSource;
  get edge(): number { return this.drawn ? RULER_ROOM : 0; }
  /** Told when something else is shown: the dial in the bar, and the card while it is open. */
  readonly #listeners = new Set<() => void>();
  tell(f: () => void): () => void { this.#listeners.add(f); return () => { this.#listeners.delete(f); }; }
  #laid: Compass | null = null; #words: StripWords | null = null; #line: Ready | null = null; #rails: Float64Array[] | null = null;
  #row: Signal | null = null; #price: number | null = null;
  #still: { c: Compass; price: number; way: readonly Step[] } | null = null; #strip: StripRoom | null = null; #card: HoverCard | null = null; #carded = false; #told = '';
  /** The mark whose card a finger has opened, by its day; -1: none. */
  #tapped = -1;
  constructor(private page: MacroPage, files: DailyFiles) { this.source = new CompassSource(files); this.source.listen(() => { if (page.shown) page.refresh(); else this.source.want(); }); }

  // ---- what there is ---------------------------------------------------------------------------------------------------------------

  /** Whether the coin has one: its dial stands in the bar. */
  get offered(): boolean { return this.page.coin === 'BTC'; }
  get state(): CompassState { return this.source.state; }
  /** The Compass on the chart's days, cut where they are; null without a file. */
  get held(): Compass | null {
    const file = this.offered ? this.source.file : null, { days } = this.page; if (!file || !days.n) return null;
    if (this.#laid?.file !== file || this.#laid.days !== days) { this.#laid = compassOn(file, days); this.#words = this.#line = this.#rails = null; }
    return this.#laid.last >= 0 ? this.#laid : null;
  }
  get on(): boolean { return this.offered && this.page.settings.state.compass.on; }
  get drawn(): Compass | null { return this.on ? this.held : null; }
  /** Its balance line, for all that draws, names, measures by and pulls a line over the price. */
  get line(): Ready | null {
    const c = this.page.settings.state.compass.line ? this.drawn : null; if (!c) return null;
    return this.#line ??= { i: BALANCE, made: { lines: [{ key: 'compass|balance', name: t('Compass balance'), data: c.balance }], read: c.reading }, place: new Float64Array(0), since: c.curveSince };
  }
  strip(): ChartStrip | null { const c = this.drawn; return c ? { id: COMPASS, name: t('Compass'), color: '', data: c.reading, log: true, place: new Float64Array(0), marks: [], since: 0, say: readingText, art: this } : null; }
  set(patch: Partial<{ on: boolean; line: boolean; rails: boolean; stripes: boolean }>): void { const { settings } = this.page; settings.set({ compass: { ...settings.state.compass, ...patch } }); }

  /** The page draws again: what is due is asked for. Where nothing of it is drawn, an open card hears from here that its file has come. */
  refresh(): void { this.source.want(); if (!this.on || this.page.asOf !== null) this.#row = null; if (!this.on) { this.#hush(); this.#tell(this.shown()); } }
  want(): void { this.source.want(); }
  quiet(): void { this.#hush(); this.#row = null; this.#price = null; }

  // ---- what is shown ---------------------------------------------------------------------------------------------------------------

  /** Whether a close can be supposed: the chart ends today, in dollars. */
  #supposes(c: Compass): boolean { return this.on && this.page.asOf === null && c.last >= c.asOf && this.page.chart.flat === 0; }
  /** The last day a price can be supposed on, where one can be at all. */
  get reaches(): number | null { const c = this.drawn, { days } = c?.file.ahead ?? {}; return c && days && this.#supposes(c) ? c.file.asOf + days[days.length - 1]! * DAY : null; }
  /** What a price would read on a day to come, had it gone there evenly: in words, and as the way there in the zones' colours, with a mark where a zone begins. */
  ahead(at: number, price: number): { readonly read: string; readonly zone: string; readonly way: readonly WayStep[]; readonly passes: readonly Pass[] } | null {
    const c = this.drawn; if (!c || !this.#supposes(c)) return null; const { asOf, levels } = c.file, inks = zoneInks(this.page.palette), days = (at - asOf) / DAY, way = wayTo(c, days, price), end = way[way.length - 1]; if (!end) return null; const on = (day: number): Step => dayOnWay(c, days, price, day);
    const passes = passesOf(way.map(s => Math.round(s.days)), day => zoneOf(on(day).m, levels)).map((q): Pass => { const s = on(q.day), z = q.to as Zone; return { t: asOf + (q.day + 0.5) * DAY, price: s.price, when: t('{price} on {day}, at a steady pace', { price: macroPrice(Number(s.price.toPrecision(3))), day: dayWords(asOf + q.day * DAY) }), name: t('Compass'), read: readingText(s.m), what: zoneName(z), ink: inks[z]! }; });
    return { read: readingText(end.m), zone: zoneName(zoneOf(end.m, levels)), way: way.map(s => ({ t: asOf + (s.days + 0.5) * DAY, price: s.price, ink: inks[zoneOf(s.m, levels)]! })), passes };
  }
  /** The price that would read on a day to come what a height in the strip stands for; null on the rows there. */
  priceFor(r: StripRoom, x: number, y: number, at: number): number | null {
    const c = this.drawn; if (!c || !this.#supposes(c)) return null; const bay = bayOf(r, c.last); if (bay && bay[0] < r.plotW && x >= bay[0]) return null;
    const { asOf, ahead, tonight, levels } = c.file, days = (at - asOf) / DAY, m = stripM(r, levels)(y), q = days <= 1 ? priceTonight(tonight, m) : priceAhead(ahead, days, m); return q > 0 ? q : null;
  }
  shown(): Shown | null {
    const c = this.held; if (!c) return null; const { file } = c, can = this.#supposes(c), price = this.#row ? this.#priceOf(c, this.#row) : this.#price;
    const { ahead } = this.page, place = price === null ? ahead.even(ahead.supposed) : null, kept = ahead.even(ahead.kept);
    if (can && (price !== null || place)) {
      const way = wayTo(c, place ? (place.at - file.asOf) / DAY : 0, place ? place.price : price!), end = way[way.length - 1];
      if (end) return { c, day: c.last, m: end.m, price: end.price, days: end.days, supposed: true, edges: edgesAhead(c, end.days), balance: end.days <= 1 ? file.tonight.balance : priceAhead(file.ahead, end.days, 1), way };
    }
    const day = toldDay(c, this.page.day), edges = day < 0 ? null : edgesOn(c, day); if (!edges) return null;
    return { c, day, m: c.reading[day]!, price: c.days.c[day]!, days: 0, supposed: false, edges, balance: day === c.asOf + 1 ? file.tonight.balance : c.balance[day]!, way: can && kept ? wayTo(c, (kept.at - file.asOf) / DAY, kept.price) : null };
  }
  /** Today's price of a row, by a hair beyond it: there its signal comes, or may come again. */
  #priceOf(c: Compass, s: Signal): number | null { const k = SIGNALS.indexOf(s), { gives, again } = doorsToday(c), give = gives[k] ?? null, q = give ?? again[k] ?? null; return q === null ? null : q * (isLow(s) === (give !== null) ? 1 - 1e-7 : 1 + 1e-7); }
  /** The readings to come if the price stood still from now on. */
  #stillOf(c: Compass): readonly Step[] { const price = c.days.c[c.last]!; if (this.#still?.c !== c || this.#still.price !== price) this.#still = { c, price, way: wayTo(c, STILL_DAYS, price) }; return this.#still.way; }

  /** The strip's heading: the day's reading, its zone and since when, or what is supposed first. */
  #head(s: Shown, narrow: boolean): StripNow['head'] {
    const { c } = s, zone = zoneName(zoneOf(s.m, c.file.levels)), read = readingText(s.m);
    if (s.supposed) {
      const later = s.days > Math.max(1, c.last - c.asOf), does = later ? null : closeDoes(c, s.price), names = (all: readonly Signal[]): string => all.map(signalName).join(', ');
      // Where there is little room the price and the day stand beside the place itself.
      if (later && narrow) return [{ text: `${t('Compass')} ${read}` }, { text: zone }];
      return [{ text: later ? t('If the price moves evenly to {price} by {day}', { price: macroPrice(s.price), day: dayWords(c.file.asOf + s.days * DAY) }) : t('If today closed at {price}', { price: macroPrice(s.price) }), quiet: true }, { text: read }, { text: zone },
        ...(narrow || !does ? [] : does.gives.length ? [{ text: t('a new signal: {names}', { names: names(does.gives) }), quiet: true }] : does.frees.length ? [{ text: t('could appear again after this: {names}', { names: names(does.frees) }), quiet: true }] : [])];
    }
    const stay = stayOn(c, s.day)!, way = directionOn(c, s.day), held = narrow ? null : holdingOn(c, s.day), then = held ? { day: dayWords(c.days.from + held.day * DAY), price: macroPrice(c.days.c[held.day]!), change: changeText(s.price / c.days.c[held.day]! - 1) } : null;
    return [{ text: `${t('Compass')} ${read}` }, { text: narrow ? zone : t('{zone}, day {n}', { zone, n: stay.days }) }, ...(way && !narrow ? [{ text: directionName(way), quiet: true }] : []), ...(then && held!.day < s.day ? [{ text: t('· signal {day} at {price}, {change} since', then), quiet: true }] : []), ...(s.day < c.curveSince && !narrow ? [{ text: t('calculated later: the curve was not public yet'), quiet: true }] : [])];
  }
  /** The four rows beside the strip, as they stood after the day shown or would after a close tonight: the price a signal waits for, or since when it has held. */
  rows(s: Shown): DoorRow[] {
    const { c } = s, { levels } = c.file, doors = doorsToday(c), past = !s.supposed && s.day <= c.asOf, tonight = !past && s.days <= Math.max(1, c.last - c.asOf), { by, given } = standingsOn(c, past ? s.day : c.asOf), does = s.supposed && tonight && !this.#row ? closeDoes(c, s.price) : null, beyond = (q: Signal, price: string): string => isLow(q) ? t('below {price}', { price }) : t('above {price}', { price });
    return SIGNALS.map((signal, k): DoorRow => {
      const was = by[k]!, level = levels[DOOR[signal]]!, inside = isLow(signal) ? s.m <= level : s.m >= level, gives = does?.gives.includes(signal), frees = does?.frees.includes(signal);
      const standing: Standing = !does ? was : gives ? 'active' : was === 'ready' || frees ? 'ready' : inside ? was === 'resetting' ? 'inside' : was : 'resetting', day = given[k]! >= 0 ? nearDay(c.days.from + given[k]! * DAY, c.days.from + s.day * DAY) : '';
      const text = gives ? t('new signal') : frees ? t('can appear again') : standing === 'ready' ? beyond(signal, axisPrice((tonight ? doors.gives[k] : null) ?? s.edges[DOOR[signal]]!)) : !day ? '' : standing === 'active' ? t('since {day}', { day }) : t('last {day}', { day });
      return { signal, name: signalName(signal), text, standing };
    });
  }
  /** What a close at a price tonight would read and do, for the card of that price. */
  sayAt(price: number): InfoLine[] {
    const c = this.drawn, at = c && this.#supposes(c) ? wayTo(c, 0, price)[0] : undefined; if (!c || !at) return [];
    const does = closeDoes(c, price), names = (all: readonly Signal[]): string => all.map(signalName).join(', ');
    return [{ label: t('If today closed here'), text: `${t('Compass')} ${readingText(at.m)}, ${zoneName(zoneOf(at.m, c.file.levels))}`, rule: true }, ...(does.gives.length ? [{ text: t('It would be a new signal: {names}.', { names: names(does.gives) }), wrap: true }] : []), ...(does.frees.length ? [{ text: t('After this, these signals could appear again: {names}.', { names: names(does.frees) }), wrap: true }] : [])];
  }
  /** The pointer rests on a price of the axis: null when it leaves. */
  suppose(price: number | null): void { if (price === this.#price) return; this.#price = price; this.page.chart.invalidateOver(); }

  // ---- the strip (StripArt) --------------------------------------------------------------------------------------------------------

  height(chart: number, narrow: boolean): number { return narrow ? 78 : Math.round(Math.max(86, Math.min(116, chart * 0.145))); }
  paint(ctx: CanvasRenderingContext2D, r: StripRoom): void { const c = this.drawn; if (c) paintStrip(ctx, r, c, this.#words ??= this.#wordsOf(c)); }
  #wordsOf(c: Compass): StripWords {
    const risk = c.marks.filter(m => m.kind === 'risk' || m.kind === 'extreme').pop();
    return { crests: crestsOf(c, HALVINGS), held: heldOf(c), quiet: risk && c.last - risk.day > 730 ? { day: risk.day, text: t('last risk signal {day}', { day: dayWords(c.days.from + risk.day * DAY) }) } : null };
  }
  /** What follows the pointer, the strip first and then the plot over it (`over`): what the pointer is on is seen here. */
  follow(ctx: CanvasRenderingContext2D, r: StripRoom, q: Pointer | null): void {
    const c = this.drawn; if (!c) return; this.#strip = r; this.#see(q, r, c); const s = this.shown(); if (!s) return;
    const bay = bayOf(r, c.last); if (bay && (bay[0] >= r.plotW || !s.way || s.way.length < 2)) paintRows(ctx, r, c.file.levels, bay, this.rows(s), this.#row);
    paintStripOver(ctx, r, c, { day: s.day, m: s.m, head: this.#head(s, r.narrow), way: s.way, supposed: s.supposed, still: this.#supposes(c) && !(bay && bay[0] < r.plotW) ? { way: this.#stillOf(c), text: t('if the price stayed the same') } : null });
    this.#tell(s);
  }
  #tell(s: Shown | null): void { const told = s ? `${s.day}|${s.m}|${s.supposed}` : this.state; if (told !== this.#told) { this.#told = told; for (const f of [...this.#listeners]) f(); } }
  /** The line at the pointer's height, with what it reads there: over the days there are. */
  level(r: StripRoom, q: Pointer): Level | null {
    const c = this.drawn; if (!c) return null; const { levels } = c.file, y = stripY(r, levels), [lo, hi] = rulerEnds(levels), head = y(hi), foot = y(lo), day = toldDay(c, this.page.day); if (q.y < head || q.y > foot || q.x > r.view.xOf(c.days.from + (c.last + 1) * DAY, r.plotW)) return null;
    const own = day < 0 ? NaN : c.reading[day]!, at = restAt(q.y, y(own)), v = at === q.y ? stripM(r, levels)(at) : own; return { y: at, v, say: readingText, read: d => c.reading[d]! > 0 ? c.reading[d]! : NaN, ...traceOf(r, d => c.reading[d]!, y), ...(day < 0 ? {} : { ink: zoneInks(this.page.palette)[zoneOf(own, levels)]! }), carded: this.#carded };
  }
  /** What the pointer is on: a row beside the strip, or a signal's mark in it. */
  #see(q: Pointer | null, r: StripRoom, c: Compass): void {
    const { chart } = this.page, inside = q !== null && q.region === 'strip' && q.y >= r.top && q.y < r.top + r.h, bay = inside ? bayOf(r, c.last) : null, { levels } = c.file; let row: Signal | null = null, said: InfoLine[] | null = null;
    if (q && bay && q.x >= bay[0] && q.x < bay[1]) { const at = rowsY(r, levels); row = SIGNALS.find(s => Math.abs(at[s] - q.y) <= 7.5) ?? null; if (row) said = this.#rowSays(c, row); }
    else if (q && inside) { const m = this.#markAt(c, r, q.x, q.y); if (m) said = this.#markSays(c, m); }
    this.#row = row; if (said && q) { const box = chart.over.getBoundingClientRect(); this.#carded = true; (this.#card ??= new HoverCard()).show(said, box.left + q.x, box.top + r.top + 8); } else this.#hush();
  }
  #hush(): void { this.#tapped = -1; if (this.#carded) { this.#carded = false; this.#card?.hide(); } }
  #markAt(c: Compass, r: StripRoom, x: number, y: number): Compass['marks'][number] | null {
    const at = stripY(r, c.file.levels); let best: Compass['marks'][number] | null = null, off = 9;
    for (const m of c.marks) { if (m.kind === 'up' || m.kind === 'down') continue; const d = Math.hypot(r.view.xOf(c.days.from + (m.day + 0.5) * DAY, r.plotW) - x, pegY(m.kind, c.file.levels, at) - y); if (d < off) { off = d; best = m; } }
    return best;
  }
  #rowSays(c: Compass, s: Signal): InfoLine[] {
    const k = SIGNALS.indexOf(s), doors = doorsToday(c), low = isLow(s), { by, given } = standingsOn(c, c.asOf), day = given[k]!, gives = doors.gives[k] ?? null, again = doors.again[k] ?? null;
    return [{ text: t('Signal: {name}', { name: signalName(s) }), bold: true }, ...(day >= 0 ? [{ label: t('Last appeared'), text: `${dayWords(c.days.from + day * DAY)}, ${macroPrice(c.days.c[day]!)}` }] : []),
      ...(gives !== null ? [{ text: low ? t('It appears if today closes below {price}.', { price: macroPrice(gives) }) : t('It appears if today closes above {price}.', { price: macroPrice(gives) }), rule: true, wrap: true }] : again !== null ? [{ text: low ? t('It can appear again once a day has closed above {price}.', { price: macroPrice(again) }) : t('It can appear again once a day has closed below {price}.', { price: macroPrice(again) }), rule: true, wrap: true }] : by[k] === 'inside' ? [{ text: t('The reading is in its zone, but the signal has not reset yet.'), rule: true, wrap: true }] : []),
      { text: t('It marks the day the reading enters the zone, not the lowest or highest day.'), color: 'muted', wrap: true }];
  }
  /** A signal as the case it is: what could be known on its day, with how long the reading had stayed past its level the times before, and, set apart, what followed. */
  #markSays(c: Compass, m: Compass['marks'][number]): InfoLine[] {
    const { days } = c, s = m.kind as Signal, low = isLow(s), f = followedBy(days, m.day, low), stays = staysOf(c, s), k = stays.findIndex(q => q.day === m.day), own = stays[k]!;
    return [{ text: `${signalName(s)} · ${dayWords(days.from + m.day * DAY)}`, bold: true }, { label: t('Close that day'), text: macroPrice(f.price) }, earlierStays(stays.slice(0, k).map(q => q.days), low),
      { label: t('This time'), text: own.over ? tn(own.days, '{n} day', '{n} days') : tn(own.days, '{n} day so far', '{n} days so far'), rule: true }, { label: f.over ? t('A year later') : t('Now'), text: changeText(f.change) },
      ...(f.farDays > 0 ? [{ label: low ? t('Lowest close in between') : t('Highest close in between'), text: `${changeText(f.far)}, ${tn(f.farDays, '{n} day later', '{n} days later')}` }] : []), ...(m.known ? [] : [{ text: t('Calculated later: its rules were written on {day}.', { day: dayWords(c.file.rulesSince) }), color: 'muted' as const, wrap: true }])];
  }

  // ---- over the plot (for the chart's guest, ahead-view.ts) -------------------------------------------------------------------------

  behind(ctx: CanvasRenderingContext2D, r: GuestRoom): void { const c = this.drawn, s = this.page.settings.state.compass; if (!c) return; if (s.stripes) paintStripes(ctx, r, c); if (s.rails) paintRails(ctx, r, c, this.#rails ??= railsOn(c)); }
  /** The ruler beside the axis, and the price a row beside the strip speaks of. */
  over(ctx: CanvasRenderingContext2D, r: GuestRoom): void { const s = this.drawn ? this.shown() : null; if (!s) return; paintRuler(ctx, r, s.edges, s.balance, s.supposed); if (this.#row && s.supposed) paintDoor(ctx, r, s.price, ENTERS[this.#row], macroPrice(s.price)); }
  /** Whether a row beside the strip is pointed at: what it says is of tonight. */
  get rowed(): boolean { return this.#row !== null; }
  /** A press in the strip: a signal's mark shows the time around it. A finger, which cannot rest on one first, reads its card with the first tap and goes there with the second. */
  press(x: number, y: number, touch = false): boolean {
    const c = this.drawn, r = this.#strip; if (!c || !r || y < r.top || y >= r.top + r.h || x >= r.plotW) return false; const m = this.#markAt(c, r, x, y); if (!m) return false;
    if (touch && this.#tapped !== m.day) { this.#tapped = m.day; return false; }
    const at = c.days.from + m.day * DAY; this.page.chart.go(at - 500 * DAY, at + 700 * DAY); return true;
  }
  /** Whether the reading shown is of a day not over yet. */
  open(s: Shown): boolean { return !s.supposed && openDay(s.c, s.day); }
}
