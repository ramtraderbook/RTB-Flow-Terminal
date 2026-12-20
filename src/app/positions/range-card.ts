/**
 * The PnL positions in the Range panel: what `range.ts` works out, laid out. One element the tool puts first in the map's summary (and alone in
 * the positions pane's), written again only when what it says changes, so nothing moves under a pointer while a live selection goes on.
 *
 * Its heading holds the choice of traders, the page's one (the pane's header and the layer's panel offer the same), and stays put: a press redraws what
 * is under it, with no motion, the card no shorter than it was and the panel where it is, so the buttons never move under the pointer.
 *
 * Its one motion: when a selection is made, the largest positions come to full strength one after another, each with its own dot on the map, in at
 * most 1.2 s; held 1.8 s, then the map returns. Any press, key or wheel ends it, and reduced motion has none. Pointing at a part of the panel
 * lights its dots for as long. The map is drawn again at each beat, some fifteen times in all, never every frame.
 */
import { el } from '../dom.ts';
import { t, tn } from '../i18n.ts';
import { PLUS_NAME } from '../plus/name.ts';
import { clock, price as priceText, timeZone } from '../format.ts';
import { inCoins } from '../units.ts';
import { pageNow, replaying } from '../replay/clock.ts';
import { FLOW_MAX_DAYS, WHO_CLOSED_MOVE, whoClosed, type GroupFlows } from '../group-flows.ts';
import type { RangeLine } from '../range/stats.ts';
import type { RangeLead } from '../range/tool.ts';
import type { RangeSelection } from '../range/selection.ts';
import { DAY_MS, DOT_GROUP, momentOf, placeOf, type PositionsDots } from './format.ts';
import { positionsStatus } from './words.ts';
import type { DayPrices } from './day-price.ts';
import type { Positions } from './positions.ts';
import { sizeText } from '../sizes.ts';
import { onlyWords } from './legend.ts';
import { GroupPick } from './group-pick.ts';
import { unreadWords } from './group-words.ts';
import { isStale } from './life-words.ts';
import { bandOf, dotRadius, dotShown, halfOf, splitOf } from './model.ts';
import { howWords, type HowWords } from './traces-words.ts';
import { countOf, entryWords, groupWords, heldWords, inSpan, largestWords, leans, pickedWords, positionsSum, railBeats, railOf, sidesWords, spanWords, touches, valueOf, verdict, whoClosedWords, type HeldSum, type Picked, type PositionsSum } from './range.ts';

/** How long the largest stay lit once all are, and how long the map takes to return (in `BACK_STEPS` drawings). */
const HOLD_MS = 1_800, BACK_MS = 350, BACK_STEPS = 5;
/** How long a new selection's motion waits for the days' prices (they can change every figure's unit). */
const WAIT_MS = 1_200;
const reduced = (): boolean => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const sideClass = (side: 1 | -1 | 0): string => side > 0 ? ' buy' : side < 0 ? ' sell' : '';

export class PositionsRange implements RangeLead {
  readonly pane = 'positions' as const;
  readonly root = el('section', { class: 'pos-range' });
  /** The heading, kept as it is for good (a press on it keeps the keyboard), and what is written under it. */
  readonly #body = el('div');
  /** How the box's positions went (their lines on the map), after the day's figures: written again on its own, only when its words change. */
  readonly #howBox = el('div', { class: 'pr-howbox' });
  #howSaid = '';
  /** "Who closed?" drawn after `#body`, updated independently so it never interrupts the rail or moves controls above it. */
  readonly #whoClosed = el('div', { class: 'pr-wc-slot' });
  readonly #who: GroupPick;
  #pressed = -Infinity;
  /** Another group chosen here: the panel is drawn again at once. */
  onChosen: () => void = () => {};
  #sum: PositionsSum | null = null;
  #sumKey = '';
  /** A number for each set of dots summed: one made again is another. */
  #ids = new WeakMap<object, number>();
  #idOf(d: object): number { let id = this.#ids.get(d); if (id === undefined) this.#ids.set(d, id = ++this.#lastId); return id; }
  #lastId = 0;
  #drawn = '';
  #wcDrawn = '';
  #wcSelKey = '';
  #wcHadResult = false;
  #pieces: HTMLElement[] = [];
  #railOf: Picked[] = [];
  /** The rail's soft segment, the largest's smaller ones together, where there are any. */
  #more: HTMLElement | null = null;
  #timers: number[] = [];
  #playing = false;
  /** When a selection was made whose motion has not begun (its days or their prices still coming); 0: none waits. */
  #due = 0;

  constructor(
    private readonly positions: Positions,
    private readonly prices: DayPrices,
    private readonly flows: GroupFlows | null = null,
    private readonly moveOf: (sel: RangeSelection) => number | null = () => null,
  ) {
    this.#who = new GroupPick(() => positions, group => {
      this.#pressed = performance.now();
      this.root.style.minHeight = `${this.root.getBoundingClientRect().height}px`;
      positions.prefs.set({ group });
      this.onChosen();
    }, true);
    this.root.append(el('header', {}, el('strong', { textContent: t('Trader positions') }), el('span', { class: 'plus-tag', textContent: PLUS_NAME }), this.#who.root), this.#body, this.#whoClosed);
    // Anything the person does ends the motion (seen before the page's own handlers; a pointer's move does not).
    for (const type of ['pointerdown', 'keydown', 'wheel'] as const) document.addEventListener(type, () => { this.#due = 0; if (this.#playing) this.#rest(); }, { capture: true, passive: true });
  }

  get still(): boolean { return performance.now() - this.#pressed < 1_000; }
  /** The panel's lines for `sel`: this element, or nothing where the positions are not drawn. */
  lines(sel: RangeSelection): RangeLine[] {
    // The positions no longer drawn (switched off, the pass ended): nothing of them stays.
    if (!this.positions.drawn) { this.gone(true); return []; }
    this.#update(sel);
    return [{ key: 'positions', kind: 'node', cells: [], node: this.root }];
  }
  /** The positions pane's own summary: as above, or why there is none. */
  paneLines(sel: RangeSelection): RangeLine[] {
    const lines = this.lines(sel);
    return lines.length ? lines : [{ key: 'positions-none', kind: 'note', tone: 'muted', cells: [positionsStatus(this.positions) ?? t('The PnL positions are part of Plus.')] }];
  }
  made(sel: RangeSelection): void {
    this.gone();
    if (!this.positions.drawn || (sel.pane === 'positions' && this.positions.prefs.value.view === 'flow')) return;
    this.#update(sel);
    // A box whose circles draw their lines says them at once: nothing moves over them (Karl's design of 2026-12-15).
    if (reduced() || this.positions.traces()?.traces.length) return;
    this.#due = performance.now();
    this.#begin();
    if (this.#due) window.setTimeout(() => this.#begin(), WAIT_MS);
  }
  /** `away`: the panel closed too, so what it held of the days goes (they can be let go as the map moves). */
  gone(away = false): void {
    this.#due = 0; this.#rest(); this.positions.setAverages(null); this.positions.setTraces(null);
    this.#pressed = -Infinity; this.root.style.minHeight = '';
    if (!away) return;
    this.#sum = null; this.#live = null; this.#sumKey = this.#drawn = this.#wcDrawn = this.#wcSelKey = this.#howSaid = this.#howShape = ''; this.#howBox.textContent = ''; this.#wcHadResult = false; this.#pieces = []; this.#railOf = []; this.#more = null; this.#circles = 0; this.#circlesCounted = 0; this.#staleAsOf = null;
    this.#body.replaceChildren();
    this.#whoClosed.replaceChildren();
  }

  #update(sel: RangeSelection): void {
    const p = this.positions, group = p.group, sets = p.sets(), coins = inCoins();
    this.#who.sync();
    const touched = sets.filter(d => touches(d, sel)), closes = touched.map(d => this.prices.at(d.anchor.asOf));
    // What the figures are of: the days inside (one that comes elsewhere changes nothing), and their prices once all are known.
    const pane = sel.pane === 'positions', days = pane ? p.days().filter(d => d.dayStart < sel.t1 && d.dayStart + 86_400_000 > sel.t0) : [];
    const key = `${touched.map(d => `${d.dayStart}:${d.n}:${d.anchor.asOf}:${d.anchor.createdAt}:${d.anchor.fetchedAt}`).join()}|${days.map(d => `${d.dayStart}:${d.provisional ? `${d.bars[0]?.anchor.asOf}:${d.bars[0]?.anchor.createdAt}` : ''}`).join()}|${group}|${p.prefs.value.minUsd}|${coins}|${sel.t0}|${sel.t1}|${sel.p0}|${sel.p1}|${closes.every(c => c !== null) ? closes.join() : ''}`;
    // A box counts the circles by where they stand, and the largest are lit there: a day's lives move them, and its counted dots are made again when they change (lives.ts).
    // Today's: those read from the trades since its count are counted too, so the trades' files change the figures (Karl, 2026-12-20).
    const todayDay = p.days().find(d => d.provisional && d.dayStart < sel.t1 && d.dayStart + 86_400_000 > sel.t0) ?? null;
    const todayPrice = todayDay?.bars[0] ? this.prices.at(todayDay.bars[0].anchor.asOf) : null;
    const live = todayDay && p.live ? p.drawnSets().find(d => d.live) ?? null : null;
    const sumKey = `${key}|${todayPrice ?? ''}|${touched.map(d => this.#idOf(d)).join()}|${live ? `${p.circlesKey}|${p.live!.floor}` : ''}`;
    if (sumKey !== this.#sumKey) {
      this.#sumKey = sumKey; this.#live = live;
      const floor = Math.max(p.live?.floor ?? 0, p.prefs.value.minUsd);
      this.#sum = positionsSum({ sets, bars: p.days().flatMap(d => d.bars), group, coins, minUsd: p.prefs.value.minUsd, closeOf: at => this.prices.at(at), newer: live ? { dots: live, floor, minCurrent: floor } : null }, { t0: sel.t0, t1: sel.t1, p0: sel.p0, p1: sel.p1 });
    }
    // A box on the map: its circles draw their lines (traces.ts), and the panel says how they went.
    const box = !pane && !sel.draft && sel.p0 !== null && sel.p1 !== null ? { t0: sel.t0, t1: sel.t1, p0: sel.p0, p1: sel.p1 } : null;
    p.setTraces(box);
    const area = p.traces(), how = area ? howWords(area.sum) : null;
    // Lines that came in while it played (their files after the days'): nothing moves over them.
    if (this.#playing && area?.traces.length) this.#rest();
    const s = this.#sum!, missing = this.#missing(s), said = this.#empty(s, missing, (area?.members ?? 0) > 0);
    const counts = box ? p.boxCounted(box, group, s.liveIn) : { drawn: 0, counted: 0 };
    this.#circles = counts.drawn; this.#circlesCounted = counts.counted;
    let staleAsOf: number | null = null;
    if (live && s.liveIn?.size) {
      const now = pageNow();
      for (const i of s.liveIn) {
        const life = live.life?.(i);
        if (life && isStale(life, now)) staleAsOf = staleAsOf === null ? life.asOf : Math.min(staleAsOf, life.asOf);
      }
    }
    this.#staleAsOf = staleAsOf;
    // The averages across the selection, a box on the map or a stretch of the pane, with the figures that say them: no further than what they count, today's count where
    // nothing since it is (a line through a breakout the figures do not have read as its entries, Neon 2026-12-20).
    const counted = s.today !== null && !s.newer?.n ? Math.min(sel.t1, Math.max(sel.t0, s.today)) : sel.t1;
    this.positions.setAverages(s.entries && !said ? { t0: sel.t0, t1: counted, long: s.entries.long?.average ?? null, short: s.entries.short?.average ?? null } : null);
    // Written again only when it says something else (the figures as drawn, not the moment they were read).
    this.#updateWhoClosed(sel);
    const drawn = JSON.stringify([key, pane, said, missing, this.#unread(s), spanWords(s), s.group, s.unit, s.span, s.n, s.long, s.short, s.profitable, s.losing, s.today, s.days, s.newer, this.#circles, this.#circlesCounted, this.#staleAsOf, s.held, s.entries, s.largest && [s.largest.share, s.largest.positions.map(x => [x.dots.dayStart, x.i, x.side, x.value, x.price, momentOf(x.dots, x.i), placeOf(x.dots, x.i)])]]);
    // With those read from the trades since today's count among the figures, the note that they count only what a count saw would be wrong.
    this.#how(how, !said && !s.newer?.n);
    if (drawn === this.#drawn) { this.#begin(); return; }
    this.#drawn = drawn;
    // Figures that change as it plays end it: it never plays twice.
    this.#rest();
    this.#build(s, pane, said, missing);
    this.#begin();
  }

  #wcFilled = '';
  /** "Who closed?" after the positions section: written only when changed, steady height while loading, live selections follow new snapshots. */
  #updateWhoClosed(sel: RangeSelection): void {
    const flows = this.flows, p = this.positions;
    const clear = (): void => {
      this.#wcSelKey = ''; this.#wcHadResult = false;
      if (this.#wcDrawn !== '') { this.#wcDrawn = ''; this.#whoClosed.replaceChildren(); }
    };
    if (!flows || !p.offered || p.env.coin() !== 'BTC' || p.env.replay() || replaying() || !(sel.t1 > sel.t0) || sel.t1 - sel.t0 > FLOW_MAX_DAYS * DAY_MS) {
      clear();
      return;
    }
    const knownMove = this.moveOf(sel);
    if (knownMove !== null && knownMove < WHO_CLOSED_MOVE) {
      clear();
      return;
    }
    const now = Date.now(), split = p.prefs.value.groupsSplit, coins = inCoins(), tz = timeZone();
    // A box's prices too: one drawn again higher or lower is another question.
    const box = sel.p0 !== null && sel.p1 !== null;
    const selKey = sel.live ? `live|${sel.t0}|${sel.p0 ?? ''}|${sel.p1 ?? ''}|${split}` : `${sel.t0}|${sel.t1}|${sel.p0 ?? ''}|${sel.p1 ?? ''}|${split}`;
    if (selKey !== this.#wcSelKey) { this.#wcSelKey = selKey; this.#wcHadResult = false; }
    if (!sel.draft) flows.ensureRange(sel.t0, sel.t1, now);
    const res = whoClosed(flows.rangeDays(sel.t0, sel.t1), flows.rollupRows(), { t0: sel.t0, t1: sel.t1, p0: sel.p0, p1: sel.p1 }, split, now);
    const sourceLoading = flows.rangeSourceLoading(sel.t0, sel.t1, now);
    // Keep a placeholder of the same height while files first load (and while a valid move awaits the 4-hour rollup's first baseline).
    const loading = !this.#wcHadResult && (sourceLoading || (res !== null && flows.rollupFirstLoading()));
    if (loading) {
      if (this.#wcDrawn === 'loading') return;
      this.#wcDrawn = 'loading';
      this.#whoClosed.replaceChildren(el('div', { class: 'pr-wc pr-wc-loading', role: 'status' }, el('p', { class: 'pr-wc-note', textContent: t('Loading…') })));
      return;
    }
    if (!res) {
      if (this.#wcDrawn === '') return;
      this.#wcDrawn = '';
      this.#whoClosed.replaceChildren();
      return;
    }
    this.#wcHadResult = true;
    const words = whoClosedWords(res, coins, box);
    const sig = JSON.stringify([split, coins, tz, words]);
    if (sig === this.#wcDrawn) return;
    this.#wcDrawn = sig;
    // The bars fill once for a selection, then stand.
    const fresh = this.#wcFilled !== selKey && !reduced(); this.#wcFilled = selKey;
    const sideCls = words.tone === 'buy' ? 'pr-wc-buy' : 'pr-wc-sell';
    const list = el('div', { class: 'pr-wc-list', role: 'list' });
    for (const row of words.rows) {
      const fill = el('i', { class: `pr-wc-fill ${sideCls}` });
      fill.style.width = `${(row.share * 100).toFixed(2)}%`;
      const bar = el('span', { class: 'pr-wc-bar' }, fill);
      bar.setAttribute('aria-hidden', 'true');
      list.append(el('div', { class: 'pr-wc-row', role: 'listitem' },
        el('span', { class: 'pr-wc-name', textContent: row.name }), bar,
        el('span', { class: 'pr-wc-amt', textContent: row.size }),
        el('span', { class: row.bold ? 'pr-wc-usual pr-wc-bold' : 'pr-wc-usual', textContent: row.usual }),
      ));
    }
    this.#whoClosed.replaceChildren(el('div', { class: fresh ? 'pr-wc pr-wc-fresh' : 'pr-wc' },
      el('h4', {}, words.heading, el('span', { class: 'pr-wc-span', textContent: words.span }), ...(words.tag ? [el('span', { class: 'pr-wc-tag', textContent: words.tag })] : [])),
      el('p', { class: `pr-wc-total ${sideCls}` }, el('span', { class: 'pr-wc-by', textContent: split === 'size' ? t('By size') : t('By profit') }), words.total),
      list,
      words.rows.some(r => r.usual) ? el('p', { class: 'pr-wc-note', textContent: t('Usual: the median pace of the 28 days before') }) : '',
    ));
  }
  /** The motion a selection waits for, once its days are in and their prices too (or have been waited for long enough). */
  #begin(): void {
    if (!this.#due || this.positions.source.load() === 'loading' || (this.prices.busy && performance.now() - this.#due < WAIT_MS - 20)) return;
    this.#due = 0;
    // Lines come in while it waited (their files): nothing moves over them.
    if (this.positions.traces()?.traces.length) return;
    if (!reduced()) this.#play();
  }

  /** How many of the days the selection touches are recorded but not held (on their way, or past what the page keeps). */
  #missing(s: PositionsSum): number {
    const index = this.positions.source.index, touches = (day: string): boolean => { const at = Date.parse(`${day}T00:00:00Z`); return at < s.span.t1 && at + 86_400_000 > s.span.t0; };
    return index ? Math.max(0, new Set([...index.days, ...(index.today ? [index.today] : [])].filter(touches)).size - s.days) : 0;
  }
  /** Why there is nothing to say, or null. */
  /** `lined`: the box draws circles whose lines the panel says below, so a size that left none of the day's count says which count. */
  #empty(s: PositionsSum, missing: number, lined = false): string | null {
    const index = this.positions.source.index, first = index?.days[0];
    if (s.n) return null;
    if (first && s.span.t1 <= Date.parse(`${first}T00:00:00Z`)) return t('The positions start on {day}.', { day: first });
    if (missing) return t('Loading…');
    if (!s.days) return this.positions.source.load() === 'loading' ? t('Loading…') : t('No positions are held for these days.');
    // Days whose files do not tell the group chosen apart say nothing of it: never that none was open in them.
    const minUsd = this.positions.prefs.value.minUsd, unread = this.#unread(s);
    if (unread.length >= s.days) return unreadWords(unread, splitOf(s.group));
    if (minUsd > 0) return lined
      ? s.today !== null && s.days === 1
        ? t('No position of {size} or larger from here was still open at {time}.', { size: `$${sizeText(minUsd)}`, time: clock(s.today) })
        : t('No position of {size} or larger from here was still open at the day\'s end.', { size: `$${sizeText(minUsd)}` })
      : t('No position of {size} or larger here.', { size: `$${sizeText(minUsd)}` });
    return s.today !== null && s.days === 1 ? t('No position from here was still open at {time}.', { time: clock(s.today) }) : t('No position from here was still open at the day\'s end.');
  }

  /** The days of the selection whose files do not tell the group chosen, one of the eight, apart. */
  #unread(s: PositionsSum): number[] { return this.positions.unreadDays(s.group, s.span.t0, s.span.t1); }

  #build(s: PositionsSum, pane: boolean, empty: string | null, missing: number): void {
    this.#pieces = []; this.#railOf = []; this.#more = null;
    const unreadDays = this.#unread(s), unread = unreadWords(unreadDays, splitOf(s.group)), untold = unread && unread !== empty ? [el('p', { class: 'pr-when', textContent: unread })] : [];
    if (empty) {
      const drawn = s.days > 0 && !missing && unreadDays.length < s.days ? this.#drawnNote() : [];
      this.#body.replaceChildren(el('p', { class: 'pr-when', textContent: empty }), ...drawn, ...untold, ...(pane && s.held ? this.#held(s.held, s) : []), this.#howBox);
      return;
    }
    const v = verdict(s), held = pane && s.held ? this.#held(s.held, s) : [];
    this.#body.replaceChildren(el('p', { class: 'pr-when', textContent: [spanWords(s), onlyWords(this.positions.prefs.value.minUsd)].filter(Boolean).join(' · ') }), ...this.#since(s), ...(missing ? [el('p', { class: 'pr-when', textContent: t('{n} of {total} days are loaded.', { n: s.days, total: s.days + missing }) })] : []), ...untold, el('p', { class: `pr-verdict${sideClass(v.side)}`, textContent: v.text }),
      this.#split(t('Positions'), s.long.n, s.short.n, countOf, true, undefined), this.#split(t('Position value'), s.long.value, s.short.value, x => valueOf(x, s.unit), true, undefined),
      ...held, ...this.#largest(s), ...this.#groups(s), ...this.#entries(s), this.#howBox);
  }

  /**
   * How the box's positions went (their lines on the map), after the day's figures, which count something else: a row a figure, the longs' and the
   * shorts' side by side in one grid, then the notes. `above`: the day's figures are shown over it, so it says what they count.
   */
  #how(how: HowWords | null, above: boolean): void {
    const said = how ? JSON.stringify([how, above]) : '';
    if (said === this.#howSaid) return;
    this.#howSaid = said;
    if (!how) { this.#howBox.replaceChildren(); this.#howShape = ''; return; }
    const sideText = (text: string | null, long: boolean): string => text === null ? '–' : `${long ? '▲' : '▼'} ${text}`;
    const sideClass = (text: string | null, long: boolean): string => text === null ? 'pr-how-side none' : `pr-how-side ${long ? 'buy' : 'sell'}`;
    // The same rows and notes as before: only their words and figures change, in place (the counts move every few seconds, and nothing under the
    // pointer is to be made again for that).
    const shape = JSON.stringify([above, how.lines.map(l => l.label), how.notes.length]);
    if (shape === this.#howShape) {
      // In the order of the page: the lead, the note on the figures above, each row's label and sides, the notes.
      const nodes = [...this.#howBox.querySelectorAll<HTMLElement>(':scope > p.pr-when, .pr-how > span')], cells = how.lines.flatMap(l => [{ text: l.label, cls: 'pr-how-label' }, { text: sideText(l.long, true), cls: sideClass(l.long, true) }, { text: sideText(l.short, false), cls: sideClass(l.short, false) }]);
      const want = [{ text: how.lead, cls: 'pr-when' }, ...(above ? [{ text: t('The figures above count only the positions still open when their day was counted.'), cls: 'pr-when' }] : []), ...cells, ...how.notes.map(text => ({ text, cls: 'pr-when' }))];
      want.forEach((w, k) => { const node = nodes[k]; if (!node) return; if (node.textContent !== w.text) node.textContent = w.text; if (node.className !== w.cls) node.className = w.cls; });
      return;
    }
    this.#howShape = shape;
    const side = (text: string | null, long: boolean): HTMLElement => el('span', { class: sideClass(text, long), textContent: sideText(text, long) });
    this.#howBox.replaceChildren(el('h4', { textContent: t('How they went') }), el('p', { class: 'pr-when', textContent: how.lead }),
      ...(above ? [el('p', { class: 'pr-when', textContent: t('The figures above count only the positions still open when their day was counted.') })] : []),
      ...(how.lines.length ? [el('div', { class: 'pr-how' }, ...how.lines.flatMap(l => [el('span', { class: 'pr-how-label', textContent: l.label }), side(l.long, true), side(l.short, false)]))] : []),
      ...how.notes.map(n => el('p', { class: 'pr-when', textContent: n })));
  }
  /** The section's rows and notes as last made: while they stay, only their words are written. */
  #howShape = '';

  /** A bar of the two sides, longs left, with a tick where half would be; each end its figure. `code`: a group's, whose dots a half lights. */
  #split(label: string, long: number, short: number, text: (v: number) => string, strong: boolean, code: number | undefined, side: 1 | -1 | 0 = 0): HTMLElement {
    const total = long + short, bar = el('div', { class: 'pr-bar' }, el('i', { class: 'buy' }), el('i', { class: 'sell' }));
    bar.style.setProperty('--share', `${(total > 0 ? long / total * 100 : 50).toFixed(2)}%`);
    if (!(total > 0)) bar.classList.add('none');
    const node = el('div', { class: `pr-split${strong ? ' strong' : ''}` }, el('div', { class: 'pr-ends' }, el('span', { class: 'buy', textContent: total > 0 ? text(long) : '–' }), el('span', { class: `label${sideClass(side)}`, textContent: label }), el('span', { class: 'sell', textContent: total > 0 ? text(short) : '–' })), bar);
    for (const side of [1, -1] as const) {
      const half = bar.children[side > 0 ? 0 : 1] as HTMLElement;
      this.#lights(half, `side|${code ?? 'all'}|${side}`, (d, i) => d.side[i]! > 0 === side > 0 && (code === undefined ? dotShown(d, i, this.positions.group) : d.group[i]! === code));
    }
    return node;
  }

  #held(h: { long: HeldSum; short: HeldSum }, s: PositionsSum): HTMLElement[] {
    const most = Math.max(h.long.seen, h.short.seen, 1);
    const row = (x: HeldSum, side: 1 | -1): HTMLElement => {
      const bar = el('div', { class: `pr-held${sideClass(side)}` }, el('i', {}));
      bar.style.setProperty('--seen', `${(x.seen / most * 100).toFixed(2)}%`); bar.style.setProperty('--open', `${(x.seen > 0 ? x.open / x.seen * 100 : 0).toFixed(2)}%`);
      return el('div', { class: 'pr-heldrow' }, el('span', { class: side > 0 ? 'buy' : 'sell', textContent: heldWords(x, side) }), bar);
    };
    return [el('h4', { textContent: s.today !== null ? t('Still open, of those first seen') : t('Held to the day\'s end') }), row(h.long, 1), row(h.short, -1)];
  }

  #largest(s: PositionsSum): HTMLElement[] {
    const rail = railOf(s);
    if (!rail || !s.largest) return [];
    const all = s.largest.positions, resting = sidesWords(s.largest.long, s.largest.short), say = el('p', { class: 'pr-say', textContent: resting });
    const bar = el('div', { class: 'pr-rail', tabIndex: 0, ariaLabel: largestWords(s) });
    bar.setAttribute('role', 'img');
    for (const { at, share } of rail.pieces) {
      const piece = el('i', { class: at.side > 0 ? 'buy' : 'sell' });
      piece.style.flexBasis = `${(share * 100).toFixed(3)}%`;
      this.#pieces.push(piece); this.#railOf.push(at); bar.append(piece);
    }
    if (rail.more) { const more = el('i', { class: 'more' }); more.style.flexBasis = `${(rail.more.share * 100).toFixed(3)}%`; this.#more = more; bar.append(more); }
    // The rail: its largest lit together; a piece under the pointer: that one alone, said under the rail in the line kept for it.
    const over = (e: PointerEvent): void => {
      const k = this.#pieces.indexOf(e.target as HTMLElement), one = k >= 0 ? this.#railOf[k]! : null, next = this.#more !== null && e.target === this.#more ? all.slice(this.#railOf.length) : null;
      if (this.#playing) this.#rest();
      bar.classList.toggle('one', one !== null || next !== null); this.#pieces.forEach((p, i) => p.classList.toggle('on', i === k)); this.#more?.classList.toggle('on', next !== null);
      say.textContent = one ? pickedWords(one, s.unit) : next ? `${next.length === 1 ? t('The next position') : tn(next.length, 'The next {n} position', 'The next {n} positions', { n: countOf(next.length) })} · ${valueOf(next.reduce((sum, p) => sum + p.value, 0), s.unit)}` : resting; say.className = `pr-say${one ? sideClass(one.side) : ''}`;
      this.#light(one ? [one] : next ?? all, 0, one ? `${one.dots.dayStart}:${one.i}` : next ? 'next' : undefined);
    };
    const out = (): void => { bar.classList.remove('one'); for (const p of bar.children) p.classList.remove('on'); say.textContent = resting; say.className = 'pr-say'; this.#light(null); };
    bar.addEventListener('pointerover', over); bar.addEventListener('pointerleave', out);
    bar.addEventListener('focus', () => { if (bar.matches(':focus-visible')) this.#light(all); }); bar.addEventListener('blur', out);
    return [el('h4', { textContent: t('The largest') }), el('p', { class: 'pr-line', textContent: largestWords(s) }), el('div', { class: 'pr-railbox' }, bar), say];
  }

  #groups(s: PositionsSum): HTMLElement[] {
    const total = (g: { long: number; short: number }): number => g.long + g.short;
    if (!(total(s.profitable) + total(s.losing) > 0)) return [];
    const row = (label: string, g: { long: number; short: number }, code: number, shown: boolean): HTMLElement => this.#split(groupWords(label, g), g.long, g.short, x => valueOf(x, s.unit), shown, code, leans(g.long, g.short));
    return [el('h4', { textContent: t('+PnL against −PnL, by value') }),
      row('+PnL', s.profitable, DOT_GROUP.profitable, halfOf(s.group) === 'profitable'), row('−PnL', s.losing, DOT_GROUP.losing, halfOf(s.group) === 'losing')];
  }

  /** The circles drawn in a box (`traces`), and how many of those same drawn circles the summary counts. */
  #circles = 0;
  #circlesCounted = 0;
  #staleAsOf: number | null = null;
  #live: PositionsDots | null = null;
  #drawnNote(): HTMLElement[] {
    const m = this.#circles, n = this.#circlesCounted;
    return m > n ? [el('p', { class: 'pr-when', textContent: tn(m, '{n} of the {m} circle drawn here is counted.', '{n} of the {m} circles drawn here are counted.', { n: countOf(n), m: countOf(m) }) })] : [];
  }
  /** What the figures leave out after today's count, and how many of the circles drawn in a box they count (Karl, 2026-12-20). */
  #since(s: PositionsSum): HTMLElement[] {
    const out: HTMLElement[] = [], at = s.today;
    if (at !== null && s.span.t1 > at) {
      if (s.newer?.n) {
        const seen = this.#staleAsOf;
        out.push(el('p', { class: 'pr-when', textContent: seen !== null
          ? tn(s.newer.n, 'With {n} position opened since {time} and last seen open at {seen}, of {size} and up, read from the trades.', 'With {n} positions opened since {time} and last seen open at {seen}, of {size} and up, read from the trades.', { n: countOf(s.newer.n), time: clock(at), seen: clock(seen), size: `$${sizeText(s.newer.floor)}` })
          : tn(s.newer.n, 'With {n} position opened since {time} and open now, of {size} and up, read from the trades.', 'With {n} positions opened since {time} and open now, of {size} and up, read from the trades.', { n: countOf(s.newer.n), time: clock(at), size: `$${sizeText(s.newer.floor)}` }) }));
      } else out.push(el('p', { class: 'pr-when', textContent: t('Positions opened after {time} are not in these figures yet.', { time: clock(at) }) }));
    }
    out.push(...this.#drawnNote());
    return out;
  }

  #entries(s: PositionsSum): HTMLElement[] {
    const e = s.entries;
    if (!e || !(e.max > 0)) return [];
    const top = e.rows[e.rows.length - 1]!.hi, foot = e.rows[0]!.lo, box = el('div', { class: 'pr-entries' });
    for (const r of [...e.rows].reverse()) {
      const row = el('div', { class: 'pr-entry' }, el('span', { class: 'price', textContent: priceText(Math.round((r.lo + r.hi) / 2), 1) }), el('span', { class: 'half' }, el('i', { class: 'buy' })), el('span', { class: 'half' }, el('i', { class: 'sell' })));
      row.style.setProperty('--l', `${(r.long / e.max * 100).toFixed(2)}%`); row.style.setProperty('--s', `${(r.short / e.max * 100).toFixed(2)}%`);
      // A position read from the trades is lit by its average entry now, as it is counted; `#lights` limits live sets to rows included in the summary.
      this.#lights(row, `row|${r.lo}`, (d, i) => {
        if (!dotShown(d, i, s.group)) return false;
        const entry = d.live ? d.life?.(i)?.entry ?? d.price[i]! : d.price[i]!;
        return entry >= r.lo && entry < r.hi;
      });
      box.append(row);
    }
    const closeWords = e.close === null ? '' : s.today !== null ? t('Latest snapshot {price}', { price: `≈${priceText(Math.round(e.close), 1)}` }) : t('Day\'s close {price}', { price: `≈${priceText(Math.round(e.close), 1)}` });
    if (e.close !== null && e.close > foot && e.close < top) {
      const line = el('div', { class: 'pr-close' }, el('span', { textContent: closeWords }));
      line.style.setProperty('--y', `${((top - e.close) / (top - foot) * 100).toFixed(2)}%`);
      box.append(line);
    }
    // Past the rows the price is still said, or "100% below the latest snapshot" names a price nobody sees (Neon, 2026-12-20).
    const beyond = e.close !== null && !(e.close > foot && e.close < top) ? [el('p', { class: 'pr-when', textContent: closeWords })] : [];
    const say = ([1, -1] as const).map(side => ({ side, text: entryWords(s, side) })).filter((x): x is { side: 1 | -1; text: { average: string; share: string } } => x.text !== null);
    return [el('h4', { textContent: t('Average entries, by value') }), box, ...beyond, ...say.map(x => el('p', { class: `pr-line pr-avg${sideClass(x.side)}` }, el('b', { textContent: x.text.average }), el('span', { textContent: x.text.share })))];
  }

  /* ------------------------------------------------------------- light -- */

  #lights(node: HTMLElement, key: string, test: (d: PositionsDots, i: number) => boolean): void {
    node.addEventListener('pointerenter', () => {
      if (this.#playing) this.#rest();
      const s = this.#sum, live = this.#live;
      if (!s || !this.positions.drawn) return;
      const span = s.span;
      this.positions.setPick({ key: `${this.#sumKey}|${key}`, span, back: 0, only: (d, i) => (!d.live || (d === live && (s.liveEligible?.has(i) ?? false))) && inSpan(d, i, span) && test(d, i) });
    });
    node.addEventListener('pointerleave', () => { this.positions.setPick(null); });
  }
  /** Light these positions on the map (null: none). */
  #light(some: readonly Picked[] | null, back = 0, name = `first ${some?.length}`): void {
    const s = this.#sum;
    if (!some || !s || !this.positions.drawn) { this.positions.setPick(null); return; }
    const p = some.length === 1 && !this.#playing ? some[0]! : null;
    this.positions.setPick({ key: `${this.#sumKey}|top|${name}`, span: s.span, back, items: some, ...(p ? { one: { t: momentOf(p.dots, p.i), price: placeOf(p.dots, p.i), r: dotRadius(p.dots.usd[p.i]!), side: p.side } } : {}) });
  }

  #play(): void {
    const s = this.#sum;
    const first = this.#pieces[0] ?? this.#more;
    if (!s?.largest || !first) return;
    this.#playing = true;
    const bar = first.parentElement!, all = s.largest.positions, total = s.long.value + s.short.value;
    bar.classList.add('play');
    const beats = railBeats(this.#railOf.map(p => p.value / total), this.#more !== null);
    const after = (ms: number, fn: () => void): void => { this.#timers.push(window.setTimeout(fn, ms)); };
    beats.forEach((at, k) => after(at, () => {
      const piece = bar.children[k] as HTMLElement | undefined;
      piece?.classList.add('on');
      this.#light(k < this.#railOf.length ? all.slice(0, k + 1) : all);
    }));
    const end = (beats[beats.length - 1] ?? 0) + 220 + HOLD_MS;
    for (let k = 1; k < BACK_STEPS; k++) after(end + BACK_MS * k / BACK_STEPS, () => this.#light(all, k / BACK_STEPS));
    after(end + BACK_MS, () => this.#rest());
  }
  /** The motion ended, the panel and the map as they stand at rest. */
  #rest(): void {
    for (const id of this.#timers) window.clearTimeout(id);
    this.#timers = [];
    this.#playing = false;
    for (const p of this.root.querySelectorAll('.pr-rail')) { p.classList.remove('play', 'one'); for (const i of p.children) i.classList.remove('on'); }
    this.positions.setPick(null);
  }
}
