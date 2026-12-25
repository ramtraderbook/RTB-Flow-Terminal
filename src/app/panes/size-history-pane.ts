import { TIMEFRAMES, type Hub } from '../hub.ts';
import type { AppState, Store } from '../store.ts';
import type { View } from '../view.ts';
import { helpButton } from '../help.ts';
import { setTip } from '../tip.ts';
import { t } from '../i18n.ts';
import { clock } from '../format.ts';
import { HoverCard } from '../hovercard.ts';
import { paintColumn } from './column-read.ts';
import type { InfoLine } from '../infobox.ts';
import { kindOf } from '../scope.ts';
import { oiChangeByTime, oiPartsUntil, oiUsdChangeByTime, type OiPart } from '../oi-change.ts';
import { wrapText } from '../text-fit.ts';
import { addTune } from '../pane-tune.ts';
import { PaneHead, byDefault, leverOf } from '../pane-head.ts';
import { BAR_CUT_H, BAR_CUT_PX, cutGap } from '../bar-scale.ts';
import { colourRamp, RAMP_STEPS } from '../traded/emphasis.ts';
import { pageNow, replaying } from '../replay/clock.ts';
import { liquidationBuckets, type StatInput } from './bar-stats.ts';
import { readAt } from './pane-cards.ts';
import { DRAG_MIN_PX } from '../range/selection.ts';
import { TimePane, oiSourceText, setText, tableSigned, tableText } from './lower-panes.ts';
import { leftGutter, scaleW, type HeatPane } from './heat-pane.ts';
import { PaneTable, onPlace, ratioCell, tableInk, tableLines, type TableCell, type TablePlace, type TableRoom } from './pane-table.ts';
import { liquidationCover, type LiquidationDays } from '../liq-days.ts';
import { el } from '../dom.ts';
import { isCoarse } from '../device.ts';
import type { Palette } from '../theme.ts';
import { alphaOf, buildHistory, cardLines, emphasis, heightOf, historyCoins, historyLoading, preRollMs, rowCap, shareDot, slotPrices, type HistoryCoins, type HistoryModel, type HistoryRow } from '../size-history/model.ts';
import { inCoins, unitName } from '../units.ts';
import { currentCoin } from '../coin.ts';
import { flowNote, pickOf, samePick, sideAt, type FlowLit, type FlowPick } from '../size-history/chart-link.ts';

/** The gap between the two rows of context (liquidations, open interest) and the six size rows, in px. */
const GROUP_GAP = 8;
/** The share dot's radius, and the thinnest row that has room for it beside its bar (a phone held sideways has thinner ones, without dots). */
const DOT_R = 1.75, DOT_R_MIN = 0.9, DOT_ROW_MIN = 12;

/**
 * The pane's table at slot `i` (pane-table.ts): a row each of the pane's rows, in its order. The liquidations as forced buys and sells (shorts and
 * longs liquidated, which the pane draws up and down), ≈ where that candle's day was cut at 5,000; open interest's change in Δ alone; each size
 * band's buys and sells at market, their difference, its share of the candle's market orders and ×. A dash where an amount is not known, nothing
 * where a column does not apply. Dollars, as the foot says; in coins (`coins`, units.ts) the figures are the coin's (`historyCoins`), each
 * size's share of the candle still of its dollars.
 */
export function sizeTableRows(model: Pick<HistoryModel, 'rows' | 'sides' | 'total' | 'liqCut'>, i: number, p: Pick<Palette, 'bid' | 'ask' | 'text' | 'muted'>, coins: HistoryCoins | null = null): TableCell[][] {
  const dash: TableCell = { text: '–' }, none: TableCell = { text: '' };
  const signed = (v: number): TableCell => Number.isFinite(v) ? { text: tableSigned(v), color: v ? tableInk(v > 0 ? p.bid : p.ask, p) : undefined } : dash;
  const sides = (buy: number, sell: number, share: TableCell): TableCell[] => Number.isFinite(buy) && Number.isFinite(sell)
    ? [{ text: tableText(buy), color: tableInk(p.bid, p) }, { text: tableText(sell), color: tableInk(p.ask, p) }, signed(buy - sell), share, ratioCell(buy, sell, p)]
    : [dash, dash, dash, share.text ? dash : none, dash];
  return model.rows.map(row => {
    if (row.kind === 'liq') return [{ text: model.liqCut[i] === 1 ? `≈${row.label}` : row.label }, ...(coins ? sides(coins.liq.buy[i]!, coins.liq.sell[i]!, none) : sides(row.parts[0]!.values[i]!, row.parts[1]!.values[i]!, none))];
    if (row.kind === 'oi') return [{ text: row.label }, none, none, signed(coins ? coins.oi[i]! : row.parts[0]!.values[i]!), none, none];
    const side = model.sides[row.band!]!, buy = side.buy[i]!, sell = side.sell[i]!, all = model.total[i]!, shown = coins?.sides[row.band!];
    const share: TableCell = Number.isFinite(buy) && Number.isFinite(sell) && all > 0 ? { text: `${Math.round((buy + sell) / all * 100)}%`, color: p.muted } : dash;
    return [{ text: row.label }, ...(shown ? sides(shown.buy[i]!, shown.sell[i]!, share) : sides(buy, sell, share))];
  });
}

/** The side a column of the table is of: Buys, Sells, or both. */
const sideOfColumn = (col: number | undefined): 'buy' | 'sell' | null => col === 1 ? 'buy' : col === 2 ? 'sell' : null;

/**
 * The Flow history pane (Karl, 2026-11-20): per candle of the chart's timeframe, the liquidations, the change of open interest and the
 * market orders in six size bands, one row each on the map's time axis, with the most unusual amounts standing out (size-history/model.ts).
 * Its size rows count the markets the footprint and the Bar stats count, and read their bars without rows (HeatPane `sizesData`, a load of its own
 * that a source answers from memory, from the Highlights' length before the view, at least 36 candles and six hours, while this pane shows); its liquidations are the Bar stats' (one loader, liq-days.ts:
 * the perpetuals whatever the Spot / Perp filter) and its open interest the OI pane's. Switched on from its button in the top bar's Panels deck (toolbar.ts
 * `PANE_TOGGLES`, which a phone's or tablet's Settings lists too), the flow column's settings and the Bar stats' settings.
 */
export class SizeHistoryPane extends TimePane {
  /** Rows, not values: the pointer's height says which row, so it takes no horizontal line. */
  protected override crossY = false;
  #card = new HoverCard();
  #lines: InfoLine[] | null = null;
  #bars = document.createElement('select');
  readonly #tableBox = document.createElement('input');
  /** Every row at the candle read, on the pane (pane-table.ts), and under them what the card of the row pointed at says that its row does not. */
  readonly #table = new PaneTable({ canvas: this.canvas, left: () => leftGutter(this.store.state), rangeGesture: () => this.rangeGesture, invalidate: () => this.invalidate(), defer: fn => this.deferOverlay(fn) }, row => { this.#clickRow(row); });
  /** What the rows were worked out from last, and the result: a pointer move draws them again without working them out. */
  #held: { key: unknown[]; times: number[]; model: HistoryModel } | null = null;
  #liqBuckets: { key: string; value: StatInput['liquidations'] } | null = null;
  #usd: { oi: unknown; parts: unknown; starts: string; price: number; tfMs: number; value: { usd: Map<number, number>; coins: Map<number, number> } } | null = null;
  /** In coins (units.ts): the figures the card and the table write, worked out once per model, candles, liquidations and open interest. */
  #coins: { model: HistoryModel; candles: unknown; liq: unknown; oi: unknown; value: HistoryCoins } | null = null;
  #coinsFor(model: HistoryModel, times: readonly number[], state: AppState, liquidations: StatInput['liquidations'], oi: ReadonlyMap<number, number> | undefined): HistoryCoins {
    const held = this.#coins;
    if (held && held.model === model && held.candles === state.candles && held.liq === liquidations && held.oi === oi) return held.value;
    const value = historyCoins(model, times, slotPrices(times, state.candles), liquidations, oi);
    this.#coins = { model, candles: state.candles, liq: liquidations, oi, value };
    return value;
  }
  /**
   * The bar clicked: its candle, its row, and the side pointed at. The table reads that candle and its marks stay lit on the map until another click on
   * it, Esc, another coin, timeframe or way of drawing the bars, or the pane is out of sight.
   */
  #lock: { start: number; row: number; side: 'buy' | 'sell' | null; of: string; /** The bar as the map was given it: the same one back from the table's other rows, so it is not read again. */ pick: FlowPick | null } | null = null;
  /** The bar read now, whose marks the map lights (size-history/chart-link.ts), what is drawn of it there in words, and the bar as it is being drawn. */
  #pick: FlowPick | null = null;
  #note = '';
  /** The header's standing words, said while no bar is read. */
  #standing = '';
  #reading: FlowPick | null = null;
  /** What a click is read against: the candles and rows as last drawn. */
  #drawn: { model: HistoryModel; times: readonly number[]; tfMs: number; /** The newest candle in view, and the one the table reads. */ newest: number; read: number; of: string } | null = null;
  /** Where the mouse was last pressed here, whether it was let go somewhere else, and when a finger last touched: the click a browser sends after a tap is the tap's. */
  #press: { x: number; y: number } | null = null;
  #dragged = false;
  #touchedAt = -Infinity;
  /** The bar read changed (the map draws its marks), and a bar was just clicked (another pane lets go of its own). */
  onPick: (() => void) | null = null;
  onHold: (() => void) | null = null;
  get pick(): FlowPick | null { return this.#pick; }
  /** Whether a bar is held by a click and on show (one the view has left waits for it to come back, and takes no key meanwhile), or read by a finger's tap, which stays as a click does. */
  get held(): boolean { return this.#shown || this.#tapped; }
  #shown = false;
  #tapped = false;
  /** The bar held by a click, and the one a finger tapped, whose reading stays where it was tapped. */
  letGo(): void {
    const hv = this.store.state.hover;
    if (hv?.touch && hv.source === 'sizes') this.unpinPoint();
    if (this.#lock) { this.#lock = null; this.invalidate(); }
  }
  /** What the map shows of the bar read, said in the header in place of the standing words. */
  said(pick: FlowPick | null, lit: FlowLit): void {
    const note = pick ? flowNote(pick, lit, !isCoarse()) : '';
    if (note !== this.#note) { this.#note = note; this.#words(); }
  }
  /** The header's words alone: a bar read changes them without the pane being drawn again. An empty place has none of its own, also before the map says so. */
  #words(): void {
    const says = this.#pick && this.#pick.kind !== 'empty' && this.#note ? this.#note : this.#standing;
    setText(this.head.querySelector('.readout'), says);
    this.#phone.say({ lead: { text: t('Flow history') }, rest: says.split(' · ').map(text => ({ text })) });
  }
  /** Its row and drawer on a phone, where it stands under the map without a tab of its own (pane-head.ts). */
  readonly #phone: PaneHead;
  #say(pick: FlowPick | null): void { if (samePick(pick, this.#pick)) return; this.#pick = pick; this.onPick?.(); }
  #hold(start: number, row: number, side: 'buy' | 'sell' | null, of: string): void {
    const held = this.#lock;
    this.#lock = held && held.start === start && held.row === row && held.side === side ? null : { start, row, side, of, pick: null };
    if (this.#lock) this.onHold?.();
    this.invalidate();
  }
  /**
   * A click that chooses nothing: a finger's tap brings one (some browsers do not say whose it is), which lights a bar and holds none; and a press let
   * go somewhere else (a drag from the table's rows or onto them, or straight up the pane) is none of what it ends on.
   */
  #idle(e: MouseEvent | null): boolean { return (e as PointerEvent | null)?.pointerType === 'touch' || performance.now() - this.#touchedAt < 800 || this.#dragged; }
  /** A press and its end, before the click they make. Pressing reads the table's cell, which a pointer that has not moved yet has not. */
  #pressed(e: PointerEvent): void {
    if (e.pointerType === 'touch') { this.#touchedAt = performance.now(); return; }
    if (e.type === 'pointerdown') {
      this.#press = { x: e.clientX, y: e.clientY }; this.#dragged = false;
      this.#table.owns(e.clientX - this.canvas.getBoundingClientRect().left - leftGutter(this.store.state), { y: e.clientY });
    } else this.#dragged = this.#press !== null && Math.hypot(e.clientX - this.#press.x, e.clientY - this.#press.y) >= DRAG_MIN_PX;
  }
  /** Whether there is a bar to hold at slot `i`: holding an empty place would keep nothing. */
  #bar(drawn: { model: HistoryModel; times: readonly number[]; tfMs: number }, row: number, i: number, side: 'buy' | 'sell' | null): boolean {
    return (pickOf(drawn.model, row, i, drawn.times[i]!, drawn.tfMs, side, [], [], true)?.kind ?? 'empty') !== 'empty';
  }
  /** A click on a bar holds it, another lets it go; beside the bars, or where a candle has none, it lets go of the one held. */
  #click(e: MouseEvent): void {
    if (this.rangeGesture || this.#idle(e)) return;
    const box = this.canvas.getBoundingClientRect(), x = e.clientX - box.left - leftGutter(this.store.state), y = e.clientY - box.top, drawn = this.#drawn;
    if (!drawn || this.#table.owns(x, { y: e.clientY }) || this.#onLines(x, y)) return;
    // Right of the newest candle, and over the price axis, it is the one lit there: the newest.
    const at = x >= 0 ? this.view.tOf(Math.min(x, this.plotW), this.plotW) : NaN, i = readAt(drawn.times.findIndex(start => at >= start && at < start + drawn.tfMs), at, drawn.newest, drawn.times[drawn.newest]), row = this.#layout.find(b => y >= b.y && y < b.y + b.h);
    const side = i >= 0 && row ? sideAt(drawn.model, row.row, i, y < row.y + row.h / 2) : null;
    if (i < 0 || !row || !this.#bar(drawn, row.row, i, side)) { this.letGo(); return; }
    this.#hold(drawn.times[i]!, row.row, side, drawn.of);
  }
  /** A click on a row of the table holds that row at the candle it reads, where it has any of what was clicked. */
  #clickRow(row: number): void {
    const drawn = this.#drawn, side = sideOfColumn(this.#table.pointed?.col);
    if (drawn && !this.#idle(null) && this.#bar(drawn, row, drawn.read, side)) this.#hold(drawn.times[drawn.read]!, row, side, drawn.of);
  }
  /** The share dot's radius as last drawn (0: none, the candles too narrow). */
  #dotR = 0;
  /** Whether a row this tall gets share dots as last drawn: the one rule for the drawing and the card. */
  #dotsOn(rowH: number): boolean { return this.#dotR > 0 && rowH >= DOT_ROW_MIN; }
  /** The rows as last drawn, top to bottom (where the pointer's height falls). */
  #layout: { row: number; y: number; h: number }[] = [];

  constructor(host: HTMLElement, store: Store, view: View, private readonly heat: HeatPane, private readonly hub: Hub, private readonly liqDays: LiquidationDays) {
    super(host, store, view, 'sizes');
    this.head.innerHTML = `<strong>${t('Flow history')}</strong><span class="readout"></span>`;
    const title = this.head.querySelector('strong')!;
    title.after(helpButton('sizes'));
    setTip(title, t('Liquidations, open interest\'s change and market orders by size, candle by candle; the most unusual amounts stand out.'));
    const label = document.createElement('label'); label.className = 'ctl'; label.append(t('Bars'));
    setTip(label, t('Each size row as its buys less its sells (Delta), or its buys up and its sells down.'));
    for (const [value, text] of [['delta', t('Delta')], ['split', t('Buys and sells')]] as const) this.#bars.append(new Option(text, value));
    this.#bars.value = store.state.sizeBars;
    this.#bars.onchange = () => store.set({ sizeBars: this.#bars.value === 'split' ? 'split' : 'delta' });
    // The rows at the candle read, in a table on the pane: its switch at the right end, as on every pane with one.
    const table = el('label', { class: 'ctl', tip: `${t('Every row in a table on the pane, for the candle under the pointer or the newest: each size\'s buys and sells at market, their difference and its share of the candle; the liquidations as forced buys (shorts liquidated) and sells (longs liquidated); open interest\'s change.')} ${t('× in the table is how many times the larger side is the smaller, in its colour: 2.50× is two and a half times as much on that side; ∞, the other side has none.')}` });
    this.#tableBox.type = 'checkbox'; this.#tableBox.checked = store.state.sizesTable; this.#tableBox.onchange = () => store.set({ sizesTable: this.#tableBox.checked });
    table.append(this.#tableBox, t('Table'));
    label.append(this.#bars); this.head.append(label, table);
    // One slim row on a phone (and where the figures would get too little room): the choices wait behind the settings key (pane-tune.ts).
    addTune(this.head, [label, table], t('Flow history'), { fold: true });
    this.#phone = new PaneHead(this.root, this.head, {
      name: t('Flow history'), help: 'sizes', widest: () => [t('Flow history')],
      slot: { label: t('Bars'), options: () => [...this.#bars.options].map(o => ({ value: o.value, label: o.text })), value: () => store.state.sizeBars, set: v => store.set({ sizeBars: v === 'split' ? 'split' : 'delta' }) },
      rows: () => [leverOf(this.#tableBox, t('Table'), byDefault().sizesTable)],
    });
    liqDays.listen(() => this.invalidate());
    for (const on of ['pointerdown', 'pointerup'] as const) this.canvas.addEventListener(on, e => { this.#pressed(e); });
    this.canvas.addEventListener('click', e => { this.#click(e); });
    document.addEventListener('keydown', e => {
      if (!this.held || e.key !== 'Escape' || e.defaultPrevented || document.querySelector('dialog[open]')) return;
      this.letGo(); e.preventDefault();
    });
  }

  /** Reflect the settings in the header and draw again. */
  settingsChanged(): void { if (this.#bars.value !== this.store.state.sizeBars) this.#bars.value = this.store.state.sizeBars; this.#tableBox.checked = this.store.state.sizesTable; this.#phone.sync(); this.invalidate(); }

  protected override undrawn(): void { this.#lines = null; this.#lock = null; this.#shown = false; this.#tapped = false; this.#drawn = null; this.#place = null; this.#table.clear(); this.#table.release(); this.#card.hide(); this.#say(null); this.#words(); }
  /**
   * Whether a point is on the table with a bar held: what it says of that bar under its foot is the table's too then, not the bars behind it. With none
   * held those lines are of the bar under the pointer, which is read through them (they would go, and come back, at every move).
   */
  #onLines(x: number, y: number): boolean { return this.#shown && onPlace(this.#place, x, y); }
  #place: TablePlace | null = null;
  protected override ownsPoint(x: number): boolean {
    if (this.#table.owns(x, this.pointer)) return true;
    const on = this.pointer !== null && this.#onLines(x, this.pointer.y - this.canvas.getBoundingClientRect().top);
    if (on) this.canvas.style.cursor = '';
    return on;
  }
  protected override ownsPress(x: number): boolean { return this.#table.takesPress(x, this.pointer); }

  protected draw(): void {
    this.#lines = null; this.#reading = null; this.#drawn = null; this.#place = null;
    this.#table.clear();
    const was = this.held, tapped = this.#tapped, hv = this.store.state.hover;
    this.#shown = false;
    this.#paint();
    const read = this.#reading as FlowPick | null;
    this.#tapped = hv?.touch === true && hv.source === 'sizes' && read !== null && read.kind !== 'empty';
    this.#say(read);
    if (this.#tapped && !tapped) this.onHold?.(); // a bar a finger chose: the other pane lets go of its own, as at a click
    if (this.held !== was) this.onPick?.(); // held or let go, whether or not the same bar is read
    this.#words();
    const at = this.pointer;
    if (this.#lines && at) this.#card.show(this.#lines, at.x, at.y); else this.#card.hide();
  }

  /**
   * Open interest's change in USD and in coins by candle (the OI pane's markets and parts), worked out once per set of readings, parts, price
   * and candle starts. Keyed by the candles' starts, not by the list: the candle under way replaces the list on every update, and its close
   * only turns its own change into dollars, which the next readings (every minute or so) bring again.
   */
  #oi(state: AppState, parts: readonly OiPart[], tfMs: number): { usd: Map<number, number>; coins: Map<number, number> } {
    const held = this.#usd, c = state.candles, starts = `${c.length}|${c[0]?.[0]}|${c[c.length - 1]?.[0]}`;
    if (held && held.oi === state.oi && held.parts === parts && held.starts === starts && held.price === state.oiPrice && held.tfMs === tfMs) return held.value;
    const candles = new Map(c.map(row => [row[0], row] as const));
    const value = { usd: oiUsdChangeByTime(state.oi, parts, tfMs, t => candles.get(t)?.[4], state.oiPrice), coins: oiChangeByTime(state.oi, parts, tfMs) };
    this.#usd = { oi: state.oi, parts, starts, price: state.oiPrice, tfMs, value };
    return value;
  }

  /**
   * The liquidations by candle from the days the shared loader holds, kept while neither the days nor the candles change, and in coins (only)
   * their coins too (units.ts: the card and the table write them).
   */
  #liquidations(ids: readonly string[], times: readonly number[], tfMs: number, coverFrom: number): StatInput['liquidations'] {
    const held = this.liqDays, coins = inCoins();
    if (ids.join(',') !== held.ids) return undefined;
    const key = `${held.version}|${held.ids}|${times[0]}|${times.length}|${times[times.length - 1]}|${tfMs}|${coverFrom}|${Math.floor(Date.now() / 60_000)}${coins ? '|coins' : ''}`;
    if (this.#liqBuckets?.key === key) return this.#liqBuckets.value;
    const value = liquidationBuckets(held.days, ids, times, tfMs, coverFrom, Date.now(), coins);
    this.#liqBuckets = { key, value };
    return value;
  }

  #message(text: string): void {
    const { ctx } = this, measure = (line: string): number => ctx.measureText(line).width, lines = wrapText(measure, text, Math.max(40, this.plotW - 24), this.h >= 56 ? 3 : 2);
    ctx.save(); ctx.fillStyle = this.palette.muted; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    lines.forEach((line, i) => ctx.fillText(line, 12, this.h / 2 + (i - (lines.length - 1) / 2) * 14)); ctx.restore();
  }

  #paint(): void {
    const { ctx, palette: p, view: v } = this, state = this.store.state, pw = this.plotW, ph = this.h;
    const tfMs = TIMEFRAMES[state.timeframe] ?? 3_600_000, data = this.heat.sizesData, markets = this.heat.footprintMarkets(state);
    this.#standing = `${markets.length > 1 ? `${t('{n} markets', { n: markets.length })} · ` : ''}${t('square-root heights, each row its own scale')}`;
    // A bar clicked is of one coin, timeframe and way of drawing the bars: another lets it go at once, also while its own bars are still being read.
    const of = `${currentCoin().coin}|${state.timeframe}|${state.sizeBars}`;
    if (this.#lock && this.#lock.of !== of) this.#lock = null;
    this.#layout = [];
    if (!markets.length) { this.#message(t('No markets are counted: switch some on.')); this.#held = null; return; }
    if (!data.holds(markets, state.timeframe)) { this.#held = null; return; }
    // Replay: only the candles that ended by its moment. The candles of the view and one each side, and the baselines' history before it.
    const now = pageNow(), live = !replaying(), until = live ? Infinity : now, from = v.t0 - (state.highlight.on ? preRollMs(state.highlight.length, tfMs) : 0);
    const near = (start: number): boolean => start + tfMs <= until && start + tfMs > from && start < v.t1 + tfMs;
    const starts = new Set<number>();
    for (const c of state.candles) if (near(c[0])) starts.add(c[0]);
    for (const b of data.bars.values()) if (near(b.t)) starts.add(b.t);
    const times = [...starts].sort((a, b) => a - b);
    // A question still out for candles the bars held were not answered for (the first look, or a pan into the past): loading, not "nothing recorded".
    if (!times.length || !times.some(s => data.bars.has(s))) {
      this.#message(historyLoading(data.busy, times, tfMs, (from, to) => data.covers(from, to)) ? t('Loading…') : t('Flow history appears once market orders are recorded for these candles.'));
      this.#held = null; return;
    }
    // Liquidations and open interest are the perpetuals': they count with the Spot filter on too, the size rows counting only its spot markets
    // (`liquidationMarkets`; Karl, 2026-11-21: they "don't show up"). Only a list without a perpetual (the chart market or chosen markets all
    // spot, or every perpetual venue switched off) leaves the two rows without values, and their cards say why. Liquidations a UTC day per answer (the shared loader), over the candles held; a candle
    // before the record reaches (a week on a server, a day in a page's own engine, and only since the recording started) is not known.
    const liqMarkets = this.heat.liquidationMarkets(state), perps = liqMarkets.some(id => kindOf(state.markets, id) !== 'spot');
    const liqTo = Math.min(times[times.length - 1]! + tfMs, Date.now()), liqCover = liquidationCover(this.hub.source.kind, this.hub.recordedSince, Date.now(), this.hub.older?.first);
    let liquidations: StatInput['liquidations'];
    if (this.hub.source.liquidations && perps) { this.liqDays.ensure('sizes', liqMarkets.join(','), Math.max(times[0]!, liqCover), liqTo); liquidations = this.#liquidations(liqMarkets, times, tfMs, liqCover); }
    const parts = oiPartsUntil(state.oiParts, tfMs, live ? Infinity : Math.floor(now / tfMs) * tfMs);
    const oiHeld = perps ? this.#oi(state, parts, tfMs) : undefined, oi = oiHeld?.usd, oiJudged = tfMs > 60_000, mode = state.sizeBars, h = state.highlight;
    const key = [data.version, state.oi, parts, state.oiPrice, mode, h.on, h.mult, h.length, liquidations, oi, times[0], times.length, times[times.length - 1], tfMs, Math.floor(now / 60_000), perps];
    let held = this.#held;
    if (!held || held.key.length !== key.length || held.key.some((k, i) => k !== key[i])) {
      const model = buildHistory({ times, bars: times.map(s => data.bars.get(s) ?? null), tfMs, now, mode, ...(liquidations ? { liquidations } : {}), ...(oi ? { oi } : {}), oiJudged, highlight: h });
      held = this.#held = { key, times, model };
    }
    const { model } = held, visible = times.map((_, i) => i).filter(i => times[i]! + tfMs > v.t0 && times[i]! < v.t1);
    if (!visible.length) { this.#message(t('Flow history appears once market orders are recorded for these candles.')); return; }
    // In coins the card and the table write the coin's figures; the bars and their emphasis stay the dollars' (size-history/model.ts).
    const coins = inCoins() ? this.#coinsFor(model, held.times, state, liquidations, oiHeld?.coins) : null;
    // The rows share the height: two of context, a gap, the six size rows; in a short pane the gap and the margins give way first, then the
    // rows thin, so all eight always show (a phone held sideways with LT on gives the pane about 100 px).
    const rows = model.rows, top = ph < 110 ? 1 : 3, gap = ph < 140 ? 2 : GROUP_GAP, rowH = Math.max(2, (ph - 2 * top - gap) / rows.length);
    let y = top;
    this.#layout = rows.map((_, r) => { if (r === 2) y += gap; const at = { row: r, y, h: rowH }; y += rowH; return at; });
    const slot = pw * tfMs / (v.t1 - v.t0), bw = Math.max(1, Math.min(12, 0.7 * slot)), on = h.on;
    // The share dot shrinks with the candles and goes where they are too narrow for it (it would cover its neighbours).
    const dotR = Math.min(DOT_R, (slot - 1) / 2.5) >= DOT_R_MIN ? Math.min(DOT_R, (slot - 1) / 2.5) : 0;
    this.#dotR = dotR;
    // Under the pointer: the candle (any pane's pointer names it, the axis being shared) and, from this pane's own pointer, the row.
    const hv = state.hover, under = hv ? visible.find(i => hv.t >= times[i]! && hv.t < times[i]! + tfMs) ?? -1 : -1;
    const last = visible[visible.length - 1]!, hoverIdx = hv && this.pointer && hv.source === 'sizes' ? readAt(under, hv.t, last, times[last]!) : under;
    if (hoverIdx >= 0 && hoverIdx !== under) this.cursorT = times[hoverIdx]! + tfMs / 2;
    const hoverRow = hv && hv.source === 'sizes' ? this.#layout.find(b => hv.y >= b.y && hv.y < b.y + b.h)?.row ?? -1 : -1;
    // The bar clicked, while its candle is in view, is read wherever the pointer is; a row of the table pointed at is read at the candle the table reads.
    const lock = this.#lock, lockIdx = lock ? visible.find(i => times[i] === lock.start) ?? -1 : -1, cell = state.sizesTable && this.pointer ? this.#table.pointed : null;
    this.#shown = lockIdx >= 0;
    this.#drawn = { model, times, tfMs, newest: last, read: lockIdx >= 0 ? lockIdx : last, of };
    const readIdx = lockIdx >= 0 ? lockIdx : cell ? last : hoverIdx, readRow = cell ? cell.row : lockIdx >= 0 ? lock!.row : hoverRow;
    if (readIdx >= 0 && readRow >= 0) {
      const place = this.#layout[readRow]!, side = cell ? sideOfColumn(cell.col) : lockIdx >= 0 ? lock!.side : sideAt(model, readRow, readIdx, hv!.y < place.y + place.h / 2);
      // Another row of the table read at the candle of the one clicked is pointed at, not held: passing over the rows reads no whole candle.
      const held = lockIdx >= 0 && (!cell || (cell.row === lock!.row && side === lock!.side));
      this.#reading = pickOf(model, readRow, readIdx, times[readIdx]!, tfMs, side, markets, liqMarkets, held);
      if (held) this.#reading = samePick(this.#reading, lock!.pick) ? lock!.pick : lock!.pick = this.#reading;
    }
    // How far a bar steps back for the one clicked: every other candle, and at its candle the other rows.
    const aside = (i: number, r: number): number => lockIdx < 0 ? 1 : i !== lockIdx ? 0.45 : r !== readRow ? 0.6 : 1;
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, pw, ph); ctx.clip();
    if (lockIdx >= 0) {
      const x0 = Math.round(v.xOf(times[lockIdx]!, pw)), x1 = Math.max(x0 + 1, Math.round(v.xOf(times[lockIdx]! + tfMs, pw)));
      ctx.fillStyle = p.text; ctx.globalAlpha = p.dark ? 0.12 : 0.09; ctx.fillRect(x0, top, x1 - x0, y - top);
      ctx.globalAlpha = 0.45; ctx.fillRect(x0, top, 1, y - top); ctx.fillRect(x1 - 1, top, 1, y - top); ctx.globalAlpha = 1;
    }
    // The column under the pointer, lightly, behind the bars.
    if (hoverIdx >= 0 && hoverIdx !== lockIdx) paintColumn(ctx, p, v.xOf(times[hoverIdx]!, pw), v.xOf(times[hoverIdx]! + tfMs, pw), pw, top, y);
    const ramps = { up: colourRamp(p, p.candleUp), down: colourRamp(p, p.candleDown), flat: colourRamp(p, p.muted) };
    // Liquidations from a day the source cut at its 5,000 largest anywhere in view: the row's name says ≈ (a zero there means none held).
    const liqCutShown = visible.some(i => model.liqCut[i] === 1);
    rows.forEach((row, r) => {
      const band = this.#layout[r]!, mid = Math.round(band.y + band.h / 2) + 0.5, half = Math.max(2, band.h / 2 - 2), cap = rowCap(row, visible);
      ctx.save(); ctx.globalAlpha = 0.6; ctx.strokeStyle = p.line; ctx.beginPath(); ctx.moveTo(0, mid); ctx.lineTo(pw, mid); ctx.stroke(); ctx.restore();
      if (r === readRow) { ctx.save(); ctx.fillStyle = p.text; ctx.globalAlpha = p.dark ? 0.05 : 0.04; ctx.fillRect(0, band.y, pw, band.h); ctx.restore(); }
      // A size band that took an unusually large part of its candle (model.share) gets a dot past its bar's tip, the taller one's with Buys and
      // sells: only where the bar is not already lit (brightness says its own amount), only on a whole candle, never on too thin a row.
      const marks = row.kind === 'size' && model.share && this.#dotsOn(band.h) ? model.share[row.band!]! : null, tips = new Map<number, { y: number; up: boolean; h: number }>();
      for (const part of row.parts) {
        for (const i of visible) {
          const value = part.values[i]!;
          if (!Number.isFinite(value) || value === 0) continue;
          const up = part.side ? part.side > 0 : value > 0, ramp = row.kind === 'oi' ? ramps.flat : up ? ramps.up : ramps.down;
          const hollow = row.kind === 'size' && model.partial[i] === 1;
          const e = hollow ? 0 : emphasis(part.sigma[i]!, part.flag[i] === 1, h.mult), alpha = (hollow ? 0.7 : alphaOf(e, on)) * aside(i, r);
          const { share, cut } = heightOf(value, cap), barH = Math.max(1, half * share), x = v.xOf(times[i]!, pw) + (slot - bw) / 2, by = up ? mid - barH : mid;
          ctx.globalAlpha = alpha;
          if (hollow) { ctx.strokeStyle = ramp[0]!; ctx.lineWidth = 1; ctx.strokeRect(x + 0.5, by + 0.5, Math.max(0, bw - 1), Math.max(0, barH - 1)); }
          else { ctx.fillStyle = on ? ramp[Math.round(e * (RAMP_STEPS - 1))]! : ramp[0]!; ctx.fillRect(x, by, bw, barH); }
          ctx.globalAlpha = 1;
          if (cut && barH > BAR_CUT_PX + BAR_CUT_H + 1) cutGap(ctx, x, up ? by + BAR_CUT_PX : by + barH - BAR_CUT_PX - BAR_CUT_H, bw);
          const taller = tips.get(i);
          if (marks && marks.flag[i] === 1 && (!taller || taller.h < barH)) tips.set(i, { y: up ? by : by + barH, up, h: barH });
        }
      }
      if (marks) {
        // In the text's ink, cased in the panel's colour so it reads over a bar the row's edge pushed it onto.
        ctx.save(); ctx.fillStyle = p.text; ctx.strokeStyle = p.panel; ctx.lineWidth = 1;
        for (const [i, tip] of tips) {
          if (!shareDot(model, row, i, h.mult)) continue;
          const cx = v.xOf(times[i]!, pw) + slot / 2, cy = Math.min(band.y + band.h - dotR - 1, Math.max(band.y + dotR + 1, tip.up ? tip.y - dotR - 2 : tip.y + dotR + 2));
          ctx.globalAlpha = aside(i, r); ctx.beginPath(); ctx.arc(cx, cy, dotR, 0, Math.PI * 2); ctx.stroke(); ctx.fill();
        }
        ctx.restore();
      }
    });
    ctx.restore();
    // The rows' names at the left, on the panel's colour so the bars under them stay readable (as tall as a row allows; rows too thin for a
    // name go without, the card under the pointer names them); liquidations from a day the source cut say ≈.
    // A phone 360 px tall held sideways with LT on gives rows of under 6 px: still named, small (a phone's screen draws them at 3x).
    const fontPx = rowH < 7 ? 6 : rowH < 8 ? 7 : rowH < 9 ? 8 : rowH < 12 ? 9 : 10, plate = Math.min(14, Math.max(5, rowH - 1));
    ctx.save(); ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.font = `${fontPx}px ui-sans-serif, system-ui, sans-serif`;
    if (rowH >= 5) for (const { row: r, y: ry, h: rh } of this.#layout) {
      const row = rows[r]!, label = row.kind === 'liq' && liqCutShown ? `≈${row.label}` : row.label, w = ctx.measureText(label).width + 10;
      ctx.globalAlpha = 0.88; ctx.fillStyle = p.panel; ctx.fillRect(2, ry + rh / 2 - plate / 2, w, plate); ctx.globalAlpha = 1; ctx.fillStyle = p.muted; ctx.fillText(label, 6, ry + rh / 2 + 0.5);
    }
    ctx.restore();
    // The card of the row and candle under this pane's pointer (or a finger's pin).
    const card = hoverIdx >= 0 && hoverRow >= 0 && this.pointer ? this.#cardFor(model, hoverRow, hoverIdx, times, tfMs, now, live, perps, state, oiHeld?.coins, coins) : null;
    this.#lines = card;
    // Every row at the candle read (the pointer's, else the newest in view), the row pointed at lit, and under them what its card says that its row
    // does not (how unusual it is, its baseline, how the size rows stand together): a table drawn, complete or not, takes the card's place, as on every
    // pane with one.
    if (state.sizesTable) {
      const held = lockIdx >= 0, read = readIdx >= 0 ? readIdx : last, room: TableRoom = { w: this.w, h: ph, plotW: pw, axisW: scaleW(this.store.state), pointing: this.pointer !== null, rest: !hv && !held };
      const said = held || cell ? this.#cardFor(model, readRow, read, times, tfMs, now, live, perps, state, oiHeld?.coins, coins) : card;
      const foot = `${!hv && !held && read === times.length - 1 ? `${t('newest')} ${clock(times[read]!)}` : clock(times[read]!, true)} ${coins ? unitName() : 'USD'}`;
      // At rest no row is pointed at, so the table says no lines: the room under its rows is kept for the longest card a row of the newest candles
      // would bring (the one under way says it is, the one before is settled), so that pointing at one does not leave its lines hanging below.
      const restLines = !hv && !held && !this.pointer ? [last, visible[visible.length - 2]].filter((i): i is number => i !== undefined)
        .flatMap(i => rows.map((_, r) => tableLines(this.#cardFor(model, r, i, times, tfMs, now, live, perps, state, oiHeld?.coins, coins)))) : undefined;
      const placed = this.#table.draw(ctx, p, room, { heads: ['', t('Buys'), t('Sells'), 'Δ', t('Share'), '×'], minCols: 4, plateMin: 5, cardCols: 5, focus: said ? readRow : -1, foot, rows: sizeTableRows(model, read, p, coins), lines: tableLines(said), restKey: `${state.marketId}\u0001${state.timeframe}`, ...(restLines ? { restLines } : {}) });
      this.#place = placed;
      if (placed) this.#lines = null;
    }
  }

  #cardFor(model: HistoryModel, r: number, i: number, times: readonly number[], tfMs: number, now: number, live: boolean, perps: boolean, state: AppState, coins?: ReadonlyMap<number, number>, shown: HistoryCoins | null = null): InfoLine[] {
    const row: HistoryRow = model.rows[r]!, coin = state.markets.find(m => (m.instrumentId ?? m.id) === state.marketId)?.base ?? '', inCoins = coins?.get(times[i]!);
    return cardLines(model, r, i, {
      ...(shown ? { coins: { figures: shown, coin: coin || unitName() } } : {}),
      time: clock(times[i]!, true), live: live && times[i]! + tfMs > now, judging: state.highlight.on, mult: state.highlight.mult,
      dots: this.#dotsOn(this.#layout.find(b => b.row === r)?.h ?? 0),
      oiSource: row.kind === 'oi' ? oiSourceText(state) : null, oiNote: row.kind !== 'oi' ? null : !perps ? 'spot' : tfMs <= 60_000 ? 'minute' : null,
      liqNote: row.kind === 'liq' && !perps ? 'spot' : null,
      oiCoins: row.kind === 'oi' && inCoins !== undefined ? { value: inCoins, coin } : null,
    });
  }
}
