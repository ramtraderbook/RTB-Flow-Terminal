import { t, tc, tn } from '../i18n.ts';
import { compactBar } from '../device.ts';
import { el, setHidden } from '../dom.ts';
import { HORIZON_SECTION, horizonInPlus } from '../plus/config.ts';
import type { Box } from './ahead-paint.ts';
import { DAY } from './candles.ts';
import type { GuestRoom, Pointer } from './chart.ts';
import { macroPrice, nearDay } from './dates.ts';
import { FAR, dayAfter, daysAfter, madeOn, pricesOn, reachIn, reachOf, type Fan, type HorizonFile, type Line, type Trust } from './horizon-file.ts';
import { bandOf, dayUnder, paintFan, paintLit, paintPlumb, paintRecord, three, xOn, type Band } from './horizon-paint.ts';
import { HorizonSource, type HorizonAccess, type HorizonState } from './horizon-source.ts';
import type { MacroPage } from './page.ts';

/** The id its card goes by, beside the indicators' own. */
export const HORIZON = 'horizon';

/** What is pointed at right of today: so many days after the close it is made from, the place on the plot, and the range the price there lies in. */
export interface Pointed { readonly n: number; readonly x: number; readonly band: Band | null }
/** What the legend says of it: after its name, unless the words name it themselves; `day`: the close it is from; `lit`: the range pointed at. */
export interface Said { readonly named: boolean; readonly words: readonly { readonly text: string; readonly day?: boolean; readonly lit?: boolean }[] }

/** How far a day's range is to be trusted, in words; nothing where there is nothing to say. */
export const trustWords = (trust: Trust): string => trust === 'limited' ? t('Limited trust today') : trust === 'thin' ? t('Little to go on today: inner range only') : trust === 'none' ? t('No Horizon today: too little to go on') : '';
/** Why there is no file yet, for a member. */
export function stateWords(state: HorizonState): string {
  switch (state) {
    case 'loading': return t('Loading…'); case 'waiting': return t('Calculating right now. Ready in a moment.'); case 'absent': return t('The service this page uses has no Horizon yet.');
    default: return t('It could not be loaded. Trying again in a minute.');
  }
}
/**
 * The legend's words for a range that is drawn: the close it is from and how it stands, or its prices on the day pointed at. `now`: the day it is read on; `slim`: a
 * phone's row, with room for the range under the finger alone. The prices of the others stand at the line through the fan.
 */
export function saidOf(f: HorizonFile, at: Pointed | null, late: boolean, now: number, slim = false): Said {
  const day = nearDay(madeOn(f), now), p = at && pricesOn(f, at.n), say = (k: Line): string => macroPrice(three(p![k]!)), trust = trustWords(f.trust); if (f.trust === 'none') return { named: false, words: [{ text: trust }] };
  if (at && p) {
    const inner = { low: say('p25'), high: say('p75') }, both = [{ text: slim ? t('inner range {low} to {high}', inner) : t('inner range {low} to {high}, middle {mid}', { ...inner, mid: say('p50') }), lit: at.band === 'narrow' }, ...(p.p10 ? [{ text: t('outer range {low} to {high}', { low: say('p10'), high: say('p90') }), lit: at.band === 'wide' }] : [])];
    return { named: true, words: [{ text: tn(at.n, '{n} day after the close of {day}', '{n} days after the close of {day}', { day }) }, ...(slim ? [both.find(w => w.lit) ?? both.at(-1)!] : both)] };
  }
  return { named: true, words: [{ text: t('from the close of {day}', { day }), day: true }, ...[late ? tc('late', 'a range') : '', trust].filter(Boolean).map(text => ({ text }))] };
}
/** A figure of the record on the picture, whole and where there is little room: never without what it aims at. */
const inWords = (n: number, aim: number): { whole: [string, string]; short: [string, string] } => { const aims = t('aims for {n}', { n: Math.round(aim) }); return { whole: [t('{n} of 100 ended inside', { n: Math.round(n) }), aims], short: [tc('{n} of 100', 'prices inside a range', { n: Math.round(n) }), aims] }; };

/** Between two rows of the legend (macro.css .mc-legend). */
const ROW_GAP = 3;
/** Before a file is here: as far as one reaches. */
const NONE: Fan = { close: 0, lines: {} };

/** What a membership opens in this view, and how the page around it shows what that is. */
export interface Members extends HorizonAccess {
  /** Told when a pass comes or goes. */
  listen(told: () => void): void;
  /** Open the sheet that says what Plus adds, at the Compass's messages or at the section named: from a press alone (tests/plus-tiers.test.mts). */
  seePlus(at: HTMLElement, section?: string): void;
}

/**
 * Horizon on the chart, for members: the range the price could move in over the next two years, right of today, behind everything else that is drawn. It is
 * made after each close on the server (horizon-file.ts) and speaks of today alone: with the chart cut at a day of the past, or turned from dollars, it
 * is not drawn, and the legend says so. While it is on, the chart keeps room for the whole of it after today. Pointed at, its prices of that day stand
 * in the legend's row, never in a window over the picture. Without a pass nothing of it is asked for, held or drawn.
 */
export class HorizonView {
  readonly source: HorizonSource | null;
  readonly #listeners = new Set<() => void>(); #at: Pointed | null = null; #said = ''; #late = false; #coming = false; #high = 0; #tags: readonly Box[] = [];
  readonly #name = el('span', { class: 'mc-hz-name' }); readonly #words = el('span', { class: 'mc-hz-words' }); readonly #see = el('button', { type: 'button', class: 'mc-by' });
  /** Told when something of it changes: the key in the bar, and the card while it is open. */
  tell(f: () => void): () => void { this.#listeners.add(f); return () => { this.#listeners.delete(f); }; }
  constructor(private page: MacroPage, private members: Members | null) {
    this.source = members ? new HorizonSource(members) : null; const again = (): void => { if (page.shown) page.refresh(); else this.source?.want(); };
    this.source?.listen(again); members?.listen(again); this.#see.onclick = () => this.lookAhead();
  }

  // ---- what there is ---------------------------------------------------------------------------------------------------------------

  /** Whether the coin has one and this page offers it: its window stands in the bar. Where it is part of Plus it stands there locked too; else nobody without its plan sees it. */
  get offered(): boolean { return this.source !== null && this.page.coin === 'BTC' && (horizonInPlus() || this.source.open); }
  get state(): HorizonState { return this.source?.state ?? 'locked'; }
  get file(): HorizonFile | null { return this.offered ? this.source!.file : null; }
  get late(): boolean { return this.source?.late ?? false; }
  get on(): boolean { return this.offered && this.source!.open && this.page.settings.state.horizon.on; }
  /** Whether the chart is one it can stand on: it ends today, in dollars. */
  get #here(): boolean { return this.page.asOf === null && this.page.chart.flat === 0; }
  /** The range on the chart; null where none is drawn. */
  get drawn(): HorizonFile | null { const { file } = this; return this.on && this.#here && file?.lines.p50 && this.page.days.n ? file : null; }
  set(on: boolean): void { if (!on) this.#coming = false; this.page.settings.set({ horizon: { on } }); }
  seePlus(at: HTMLElement): void { this.members?.seePlus(at, HORIZON_SECTION); }

  /** The page draws again: what is due is asked for, and the way ahead that was asked for is shown once it is here. */
  refresh(): void { this.source?.want(); this.#late = this.late; this.say(); if (this.#coming && this.drawn) { this.#coming = false; this.lookAhead(); } for (const f of [...this.#listeners]) f(); }
  /** Now and then: a day that is over is asked for, and a range that has grown old says so. */
  want(): void { this.source?.want(); if (this.late !== this.#late) this.page.refresh(); }
  quiet(): void { this.#at = null; this.#coming = false; this.say(); }

  // ---- the two years ahead ---------------------------------------------------------------------------------------------------------

  /** Whether there is a range to see, or one on its way. */
  get due(): boolean { return this.file ? this.file.trust !== 'none' : this.state === 'loading' || this.state === 'waiting'; }
  /** The days the chart keeps after today for it, from when it is asked for: nothing moves when it comes. */
  get least(): number { return this.on && this.page.asOf === null && this.due ? reachIn(this.file ?? NONE) : 0; }
  /** The lowest and highest price of the range between two moments, for the chart's own scale. */
  reach(t0: number, t1: number): { readonly lo: number; readonly hi: number } | null { const f = this.drawn; return f && reachOf(f, daysAfter(f, t0) - 0.5, daysAfter(f, t1) - 0.5); }
  /** The stretch of time with today at its left third and the whole range after it. */
  get #ahead(): { t0: number; t1: number } | null {
    const f = this.drawn, { days, chart } = this.page; if (!f) return null; const now = days.from + days.n * DAY, left = dayAfter(f, reachIn(f) + 1) - now; if (left < 30 * DAY) return null;
    const span = left / (2 / 3 - chart.endRoom / chart.plotW); return { t0: now - span / 3, t1: now + span * 2 / 3 };
  }
  lookAhead(): void { const w = this.#ahead; if (w) this.page.chart.go(w.t0, w.t1); }
  /** Whether the chart stands there. */
  get #seen(): boolean { const w = this.#ahead, v = this.page.chart.view; return !w || Math.abs(v.t0 - w.t0) + Math.abs(v.t1 - w.t1) < (w.t1 - w.t0) * 0.03; }
  /** Switch it on and show the way ahead, at once or when its file is here: for the page around this view (the list of what Plus opened). */
  show(): void { this.#coming = true; if (this.page.settings.state.horizon.on) this.refresh(); else this.set(true); }

  // ---- in the legend ---------------------------------------------------------------------------------------------------------------

  /**
   * Whether a day to come is pointed at; and how much taller its row is for it (px), all of it where a phone's folded names show it only then. The chart
   * leaves no more room for that, or it would move under the pointer.
   */
  get pointed(): boolean { return this.#at !== null; }
  get grown(): number { const tall = this.page.horizonLine.offsetHeight, h = tall && tall + ROW_GAP; if (!this.#at) this.#high = h; return Math.max(0, h - this.#high); }
  /** What its row says now; null where it has none. */
  get said(): Said | null {
    if (!this.on || !this.page.days.n) return null; const { file } = this, only = (text: string, named = false): Said => ({ named, words: [{ text }] });
    if (this.page.asOf !== null) return only(t('Horizon is made for today only')); if (this.page.chart.flat !== 0) return only(t('Horizon is drawn in dollars only')); if (!file) return only(stateWords(this.state), true);
    return saidOf(file, this.#at, this.late, this.page.days.from + this.page.days.n * DAY, compactBar());
  }
  /** Write its row in the legend, where something of it changed. */
  say(): void {
    const { said } = this, row = this.page.horizonLine, slim = compactBar(); row.classList.toggle('calm', this.drawn !== null && !this.#at); const see = said !== null && this.drawn !== null && !this.#at && !this.#seen, key = said ? `${slim}|${see}|${said.named}|${said.words.map(w => `${w.lit ? '*' : ''}${w.text}`).join('|')}` : ''; if (key === this.#said) return; this.#said = key;
    setHidden(row, !said); if (!said) return; if (!row.childElementCount || row.classList.contains('slim') !== slim) this.#build(row, slim);
    // A phone's row is one line: beside the way ahead there is no room for the day it is from, which stands there once those years are in view.
    const words = said.words.filter(w => !(slim && see && w.day)); setHidden(this.#name, !said.named); setHidden(this.#see, !see); setHidden(this.#words, !words.length); this.#words.replaceChildren(...words.map(w => el(w.lit ? 'b' : 'span', { textContent: w.text })));
  }
  #build(row: HTMLElement, slim: boolean): void {
    const about = (at: HTMLElement): void => this.page.about(HORIZON, at), help = el('button', { type: 'button', class: 'script-row-about', ariaLabel: `${t('What this shows')}: ${t('Horizon')}`, tip: t('What this shows') }), off = el('button', { type: 'button', class: 'script-row-off', ariaLabel: `${t('Remove')}: ${t('Horizon')}`, tip: t('Remove') });
    help.onclick = () => about(help); off.onclick = () => this.set(false); this.#see.textContent = t('See two years ahead'); row.classList.toggle('slim', slim);
    // On a phone the name opens the card, which holds the rest.
    if (slim) { const open = el('button', { type: 'button', class: 'mc-name', textContent: t('Horizon'), ariaLabel: `${t('What this shows')}: ${t('Horizon')}` }); open.onclick = () => about(open); this.#name.replaceChildren(open); } else this.#name.textContent = t('Horizon');
    row.replaceChildren(el('span', { class: 'mc-hz-key' }), this.#name, this.#words, this.#see, ...(slim ? [] : [el('span', { class: 'script-row-tool mc-tools' }, help, off)]));
  }

  // ---- over the plot (for the chart's guest, ahead-view.ts) -------------------------------------------------------------------------

  /** Where the pointer is: over a day to come its prices are read there. `to`: a price supposed on such a day, which speaks where no pointer does, and for one in a strip. */
  heed(q: Pointer | null, to: { readonly at: number; readonly price: number } | null): void {
    const f = this.drawn, { chart, days } = this.page, first = f ? daysAfter(f, days.from + days.n * DAY) : 0, on = (n: number, x: number, price: number | null): Pointed | null => { const p = n >= first ? pricesOn(f!, n) : null; return p ? { n, x, band: price === null ? null : bandOf(p, price) } : null; };
    this.#at = !f ? null : q ? q.x >= chart.plotW || q.region === 'axis' || q.region === 'ladder' ? null : on(dayUnder(f, chart.view, q.x, chart.plotW), q.x, q.region === 'plot' ? chart.view.pOf(q.y, chart.plotH) : to?.price ?? null) : to ? on(daysAfter(f, to.at), xOn(f, chart.view, daysAfter(f, to.at), chart.plotW), to.price) : null; this.say();
  }
  /** Nothing of it on the plain chart of the course, which has a guest of its own as soon as it is loaded. */
  behind(ctx: CanvasRenderingContext2D, r: GuestRoom): void {
    const f = this.drawn, { chart, days } = this.page; this.#tags = []; if (!f || chart.plain || r.view.t1 < madeOn(f)) return; paintFan(ctx, r, f);
    this.#tags = paintRecord(ctx, r, f, inWords, { today: r.view.xOf(days.from + days.n * DAY, r.w), right: r.w - (chart.striped ? chart.endRoom : 0) }, [{ x: 0, y: 0, w: chart.legendRight, h: chart.legendBottom }]);
  }
  /** The range pointed at, under everything that follows the pointer; and over it the line through the fan, beside what is said of a price supposed there (`box`). */
  lit(ctx: CanvasRenderingContext2D, r: GuestRoom): void { const f = this.drawn, band = this.#at?.band; if (f && band) paintLit(ctx, r, f, band); }
  over(ctx: CanvasRenderingContext2D, r: GuestRoom, box: Box | null): void { const f = this.drawn, at = this.#at; if (f && at) paintPlumb(ctx, r, f, at.n, at.x, box ? [box, ...this.#tags] : this.#tags); }
}
