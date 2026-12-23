/**
 * The PnL positions as one thing the page holds under the tiers (`PLUS_TIERS`): the visitor's setting, the files read for it, the dots drawn
 * on the map and the block lit in the pane. Made only under the tiers (main.ts), so a page without them builds, asks and draws nothing of it.
 */
import { fixedFormat, price as priceText } from '../format.ts';
import { language, t, tn } from '../i18n.ts';
import { paletteOf, type Palette } from '../theme.ts';
import type { Bounds } from '../view.ts';
import type { Box } from '../placement.ts';
import { blockBars, dotRadius, dotShown, dotsFrom, halfOf, lowerBound, splitOf, toldDay, unlabelledShare, whoShown, type BlockBar, type LitGroup, type PositionsGroup } from './model.ts';
import { PositionsLayer, type LitPick, type LitSpan, type Sets } from './layer.ts';
import { PositionsPrefs } from './settings.ts';
import { PositionsSource } from './source.ts';
import { positionsAbsent, positionsStand, positionsSwitch, type PositionsAbsent, type PositionsSwitch } from './switch.ts';
import type { FlowSplit } from '../group-flows.ts';
import { DAY_MS, DOT_GROUP, NOT_TOLD, closedAt, countedUsd, dayText, placeOf, type Life, type PositionsDay, type PositionsDots } from './format.ts';
import { groupLabel, unreadWords } from './group-words.ts';
import { pastDays, sizeRows, slotOf, usualOf, type SizeRows, type Usual } from './detail.ts';
import { positionsLegend, type BarCircles, type LegendBlock } from './legend.ts';
import { paintGroupStrip, type GroupStrip } from './group-strip.ts';
import { GroupCircles, checksOf, type LitAt } from './group-circles.ts';
import { DotRun, dotAt, dotKey, dotLines, othersLines, paintDotRun, traderOf, traderWords, type DotHit } from './hover.ts';
import { RUN_MS, RUN_WAIT_MS, lifePath, lifeRun, paintLifeRun, runAt, type LifeRun, type Ringed, type Round } from './life-path.ts';
import { isStale, lifeLines, orderLines } from './life-words.ts';
import { lifeWorth } from './lives.ts';
import type { Clicked, TraderRings } from './trader/card.ts';
import { FAVOURITE_STAR_RADIUS, normalizeAddress, splitFavouriteStars, starPoints, type FavouriteDot, type FavouriteRings, type StarCenter } from './trader/favourites.ts';
import { LIVES_DAYS, LivesSource } from './lives-source.ts';
import { FOUND_BEFORE_MS, FOUND_WITHIN_MS, LiveOrders, carriedOn, forgetGone, liveDots, seenLast, seenTwice, whoseOf, type CheckDot, type LivePosition, type Found } from './live-orders.ts';
import type { Print } from '../prints.ts';
import { pageNow } from '../replay/clock.ts';
import type { InfoLine } from '../infobox.ts';
import { inCoins } from '../units.ts';
import { areaOf, inBox, memberKey, membersIn, traceOf, type AreaTraces, type Member, type Trace, type TraceBox } from './traces.ts';
import { paintTraces, ringOf, traceAt, type Area, type FullGeom, type TraceGeom } from './traces-paint.ts';
import { openWords } from './traces-words.ts';

/** The day of the checks' file a circle read from the trades is a row of (`lifeDay`), else of its own moment. */
const liveDay = (d: PositionsDots, i: number): string => dayText(d.lifeDay && d.lifeDay[i]! > 0 ? d.lifeDay[i]! : d.t[i]!);
/** The dot pointed at; `gone`: closed since; `opened`: the trade that opened it, where it was read from the trades: its own moment. */
export type PointedDot = DotHit & { lit: boolean; gone: boolean };
export interface PositionsEnv {
  /** Whether the tiers are in force (`plusTiers`), whether a levels service is there to read from, whether the page is laid out as a phone's. */
  tiers: () => boolean; service: () => boolean; phone: () => boolean;
  /** The level of the pass in force (`plusEnt`), the coin on screen, whether a replay is on. */
  ent: () => number; coin: () => string; replay: () => boolean;
  /** The price now (0: not known yet): what an open position has made. */
  price?: () => number;
  /** The trades' bubbles on the map, in the plot's px: the words on a position's line stand clear of them. */
  bubbles?: () => readonly (Round & { print?: { t: number; id: string } })[];
  /** The map's Live button in the plot's px, null while it is away: the words by the ring at the price now stand clear of it. */
  live?: () => Area | null;
}
/** What is under the pointer, as its box and what it draws on the pointer's layer; `moving`: its line is still running. */
export interface Pointed { lines: InfoLine[]; moving: boolean; /** The line, where it runs on from what is pointed at, and whether its box would better stand over it. */ line?: LifeRun['px']; over?: boolean; paint(ctx: CanvasRenderingContext2D): void }
/**
 * The circles drawn, by set: `days` the days' (`same` while they are the very same ones), `fresh` those of the positions read from the trades. Of the positions read from the trades, by their id: `trades` themselves, `gives` the days' dots they are drawn in place of, `later` those the checks know more of and by which dot, `confirmed` those a check has found.
 */
interface DrawnCircles { gives: ReadonlyMap<PositionsDots, ReadonlyMap<number, number>>; trades: ReadonlyMap<number, LivePosition>; of: string; key: string; sets: PositionsDots[]; days: PositionsDots[]; same: number; fresh: PositionsDots | null; freshIds: readonly number[]; later: ReadonlyMap<number, CheckDot>; confirmed: ReadonlySet<number>; countedTo: number; waiting: readonly LivePosition[]; missing: readonly number[] }
/** Hyperliquid's BTC perpetual, the market these positions are of (the page's name for it). */
const HYPERLIQUID = 'hyperliquid:BTC-PERP';
/** The most positions whose check is remembered before those no longer held are let go (`#found`). */
const FOUND_MOST = 100_000;
/** How far outside a trade's bubble its ring stands (HeatPane `#paintBubbles`). */
export const RING_PX = 4;
/** The veil "Only this trader" lays over every other position, inside the view and out (the Range panel's is heavier). */
const TRADER_VEIL = [0.6, 0.6] as const;
const still = (): boolean => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
/** The veil under an area's lines, inside the box and outside it: lighter than the Range panel's, so the candles stay read beside them. */
const TRACE_VEIL = [0.3, 0.45] as const;

/** The longs' and the shorts' average entry over a stretch (null: that side has none). */
export interface RangeAverages { t0: number; t1: number; long: number | null; short: number | null }
/** The averages as dashed lines across the stretch, the longs' named at its left end and the shorts' at its right (their prices alone where it is narrow), so the two never meet. */
function paintAverages(ctx: CanvasRenderingContext2D, a: RangeAverages, v: Bounds, pw: number, ph: number, p: Palette): void {
  const x = (t: number): number => (t - v.t0) / (v.t1 - v.t0) * pw, x0 = Math.max(0, x(a.t0)), x1 = Math.min(pw, x(a.t1));
  if (!(x1 - x0 > 8)) return;
  ctx.save();
  ctx.beginPath(); ctx.rect(x0, 0, x1 - x0, ph); ctx.clip();
  ctx.font = '600 10.5px ui-sans-serif, system-ui, sans-serif'; ctx.textBaseline = 'middle'; ctx.lineWidth = 1.5;
  const words = (long: boolean, at: number): string => { const price = priceText(Math.round(at), 1); return long ? t('Longs\' average entry {price}', { price }) : t('Shorts\' average entry {price}', { price }); };
  const named = [a.long === null ? '' : words(true, a.long), a.short === null ? '' : words(false, a.short)].reduce((sum, s) => sum + (s ? ctx.measureText(s).width : 0), 60) <= x1 - x0;
  for (const long of [true, false]) {
    const at = long ? a.long : a.short;
    if (at === null) continue;
    const y = Math.round((v.p1 - at) / (v.p1 - v.p0) * ph) + 0.5;
    if (y < 0 || y > ph) continue;
    const text = named ? words(long, at) : priceText(Math.round(at), 1), w = ctx.measureText(text).width, left = long ? x0 + 4 : x1 - w - 12;
    ctx.strokeStyle = ctx.fillStyle = long ? p.bid : p.ask;
    ctx.setLineDash([6, 4]); ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x1, y); ctx.stroke(); ctx.setLineDash([]);
    if (!named && x1 - x0 < 2 * w + 40) continue;
    ctx.fillStyle = p.panel; ctx.fillRect(left, y - 8, w + 8, 16); ctx.lineWidth = 1; ctx.strokeRect(Math.round(left) + 0.5, Math.round(y - 8) + 0.5, Math.round(w + 8) - 1, 15); ctx.lineWidth = 1.5;
    ctx.fillStyle = p.text; ctx.textAlign = 'left'; ctx.fillText(text, left + 4, y);
  }
  ctx.restore();
}

/** A day's bars and how much of it the record did not see, for the pane; `unread`: its file does not tell the group chosen, one of the eight, apart. */
export interface DayBars { day: string; dayStart: number; bars: BlockBar[]; provisional: boolean; unlabelled: number; unread: boolean }

export class Positions {
  readonly layer = new PositionsLayer();
  #palette: Palette = paletteOf('light');
  /** What the pane lights (a block hovered or pinned, a side of its table): for the map's dots. */
  #active: LitSpan | null = null;
  /** What the Range panel lights (range-card.ts): over what the pane does, which sets its own at every drawing. */
  #pick: LitPick | null = null;
  /** The averages the Range panel draws across its selection. */
  #averages: RangeAverages | null = null;
  /** The Range tool's box on the map whose circles draw their lines (traces.ts); null: none. */
  #traces: TraceBox | null = null;
  /**
   * Its circles as drawn now (found again whenever the circles are made again, `#drawnKey`), each one's line where it can no longer change (null: it has
   * none), and the area last made of them, with the second and the price it was made at.
   */
  #tracesHeld: { key: string; members: Member[]; fixed: (Trace | null | undefined)[]; built?: { key: string; area: AreaTraces; missing: number[]; still: boolean } } | null = null;
  /** The area as last drawn, and where its lines in full lay, for the pointer; null: no line drawn. */
  #traceDrawn: { area: AreaTraces; full: FullGeom[] } | null = null;
  #strip: GroupStrip | null = null;
  /** Where the map draws a stretch's strip, in window pixels, or null where it does not show (main.ts): the Groups pop-up opens beside it. */
  stripBox: ((from: number, to: number) => Box | null) | null = null;
  /** Whose circles the pane lights on the map, and the bar it shades there (group-circles.ts). */
  readonly circles = new GroupCircles();
  readonly #run = new DotRun();
  /** The price at a day's snapshot (main.ts: the Range panel's reader), null while it is being read: the dots' box says what a position had made by it. */
  priceAt: (at: number) => number | null = () => null;
  /** The price at a moment by the minute (minute-price.ts), null while it is being read: where a position's line ends. */
  priceThen: (at: number) => number | null = () => null;
  readonly #listeners = new Set<() => void>();
  #sizes = new WeakMap<PositionsDots, { minUsd: number; dots: PositionsDots }>();
  #barsKey = '';
  #barsHeld: DayBars[] = [];
  #sizesHeld: { key: string; rows: SizeRows | null } = { key: '', rows: null };
  #usualHeld: { key: string; usual: Usual | null } = { key: '', usual: null };

  /** `lives`: the positions followed until they close; `live`: the orders told apart, and the positions they opened (both null: every dot as its day's file tells it). */
  constructor(readonly env: PositionsEnv, readonly prefs: PositionsPrefs, readonly source: PositionsSource, readonly lives: LivesSource | null = null, readonly live: LiveOrders | null = null) {
    source.listen(() => { this.layer.clear(); });
    lives?.listen(() => { this.#told(); }); live?.listen(said => { if (said || this.#letGo()) this.#told(); });
  }
  /** Changes with whatever changes the circles: what is kept of their drawing is keyed by it. */
  get #read(): string { return `${this.source.version}.${this.lives?.version ?? 0}.${this.live?.version ?? 0}`; }

  #told8: { version: number; pnl: boolean; size: boolean; any: boolean } = { version: -1, pnl: false, size: false, any: false };
  /**
   * Whether the days' counts tell the eight groups of `split` apart (the service counts them by all-time profit since 2026-12-13 and by account size since
   * 2026-12-17): any day read that does, from then on. Before a day is read, one of the eight chosen earlier is taken at its word, so a page opened on it
   * never shows the others first.
   */
  #tells(split: FlowSplit): boolean {
    if (this.#told8.version !== this.source.version) {
      const { today } = this.source, days = [...this.source.days(), ...(today ? [today] : [])], told = this.#told8, of = (s: FlowSplit): boolean => told[s] || days.some(d => toldDay(d.totals, s));
      this.#told8 = { version: this.source.version, any: told.any || days.length > 0, pnl: of('pnl'), size: of('size') };
    }
    return this.#told8[split] || (!this.#told8.any && splitOf(this.prefs.value.group) === split);
  }
  /** Whether New positions can show the eight by all-time profit. */
  get banded(): boolean { return this.#tells('pnl'); }
  /** Whether it can show the eight by account size. */
  get accounted(): boolean { return this.#tells('size'); }
  /**
   * Whether the circles tell the sizes of their traders' accounts (the service writes them since 2026-12-17) on any day in view: the legend names the days that
   * do not. True where that is not known yet: no day drawn there, or one whose file is on its way.
   */
  get sized(): boolean {
    const v = this.#view, { days, fresh } = this.#drawn(), here = v ? days.filter(d => d.dayStart < v.t1 && d.dayStart + DAY_MS > v.t0) : days;
    return !here.length || here.some(d => d.account !== undefined || this.lives?.waits(d.day)) || (fresh?.account !== undefined && (!v || (fresh.t[fresh.n - 1]! >= v.t0 && fresh.t[0]! < v.t1)));
  }
  /** Whose positions are shown: the group chosen, or for one of the eight the one of the three that holds it while no file read tells the eight apart. */
  get group(): PositionsGroup { const chosen = this.prefs.value.group, split = splitOf(chosen); return !split || this.#tells(split) ? chosen : halfOf(chosen); }
  /** The days drawn that touch [t0, t1) and whose files do not tell `group`, one of the eight, apart, by their starts. By account size: of the circles as they are drawn, none whose file is on its way. */
  unreadDays(group: LitGroup, t0: number, t1: number): number[] {
    if (splitOf(group) === 'size') return this.#drawn().days.filter(d => !d.account && d.n > 0 && d.dayStart < t1 && d.dayStart + DAY_MS > t0 && !this.lives?.waits(d.day)).map(d => d.dayStart);
    return splitOf(group) !== 'pnl' ? [] : this.sets().filter(d => !d.banded && d.dayStart < t1 && d.dayStart + DAY_MS > t0).map(d => d.dayStart);
  }

  get switchState(): PositionsSwitch { return positionsSwitch({ tiers: this.env.tiers(), service: this.env.service(), ent: this.env.ent(), on: this.prefs.value.on }); }
  /** Whether the layer stands (`positionsStand`): switched on, on BTC, wherever the button is offered (a locked one's pane says why it draws nothing). */
  get shown(): boolean { return positionsStand({ state: this.switchState, on: this.prefs.value.on, absent: this.absent }); }
  /** Whether its pane stands under the map: the layer does, and the visitor has not closed the pane alone (the circles stay without it), and the page is not laid out as a phone's. */
  get paneShown(): boolean { return this.shown && this.prefs.value.pane && !this.env.phone(); }
  /** Whether the page has a place for the pane at all: a phone has not. */
  get paneOffered(): boolean { return !this.env.phone(); }
  /** Whether a member could have them here or on BTC: what the coin picker says is BTC's alone. */
  get offered(): boolean { const state = this.switchState; return state === 'on' || state === 'off'; }
  /** Why nothing is drawn although shown, or null. */
  get absent(): PositionsAbsent { return positionsAbsent({ coin: this.env.coin(), replay: this.env.replay(), ent: this.env.ent() }); }
  /** Whether the dots and the bars are drawn. */
  get drawn(): boolean { return this.shown && this.absent === null; }

  setPalette(name: string): void { this.#palette = paletteOf(name); this.layer.clear(); this.#told(); }
  get palette(): Palette { return this.#palette; }

  get active(): LitSpan | null { return this.#active; }
  /** What the pane lights: the map draws again (its dots lit, the rest dimmed) only when it changes. */
  setActive(next: LitSpan | null): void {
    const was = this.#active;
    if (next?.from === was?.from && next?.to === was?.to && next?.side === was?.side && next?.lo === was?.lo && next?.hi === was?.hi) return;
    this.#active = next;
    this.#told();
  }
  /** The trader card's rings (trader/card.ts): that trader's circles, the selected one, and whether every other is dimmed; null: the card is closed. */
  setTraderRings(next: TraderRings | null): void {
    this.#trader = next;
    // Indexed once here, never per circle or per frame (Neon, 2026-12-18): the ids of each day, live ids, wallet address, and the selected one parsed.
    const byDay = new Map<string, Set<number>>(), liveIds = new Set<number>();
    if (next) for (const k of next.keys) {
      if (k.startsWith('live:')) {
        const id = Number(k.slice(5));
        if (Number.isFinite(id) && id > 0) liveIds.add(id);
        continue;
      }
      const bar = k.indexOf('|');
      if (bar <= 0) continue;
      const day = k.slice(0, bar), id = Number(k.slice(bar + 1));
      let ids = byDay.get(day); if (!ids) byDay.set(day, ids = new Set()); ids.add(id);
    }
    const sel = next?.selected ?? null;
    const selLive = sel?.startsWith('live:') ? Number(sel.slice(5)) : -1;
    const bar = sel && !(selLive > 0) ? sel.indexOf('|') : -1;
    this.#traderIndex = {
      byDay, liveIds, address: normalizeAddress(next?.address),
      selDay: bar > 0 ? sel!.slice(0, bar) : null,
      selId: bar > 0 ? Number(sel!.slice(bar + 1)) : -1,
      selLive: Number.isFinite(selLive) && selLive > 0 ? selLive : -1,
      key: `trader|${++this.#traderSeq}`,
    };
    this.#told();
  }
  #trader: TraderRings | null = null;
  #traderIndex: { byDay: Map<string, Set<number>>; liveIds: Set<number>; address: string | null; selDay: string | null; selId: number; selLive: number; key: string } = { byDay: new Map(), liveIds: new Set(), address: null, selDay: null, selId: -1, selLive: -1, key: 'trader|0' };
  #traderSeq = 0;
  /** The live position behind filtered live dot `i` (aligned after `dotsFrom`). */
  #livePosition(d: PositionsDots, i: number): LivePosition | null {
    const held = this.#drawn();
    return d === held.fresh ? held.trades.get(held.freshIds[i]!) ?? null : null;
  }
  /**
   * A click on the map (HeatPane `positionsClick`): the followed position under (`x`, `y`) of the plot, the one its box names, to the trader card (`onTrader`);
   * a live circle with no check row opens by its recorded wallet address; false where there is none or no recorded address.
   */
  click(x: number, y: number, view: Bounds, pw: number, ph: number, touch: boolean, at: { left: number; top: number }): boolean {
    const hit = this.dotAt(x, y, view, pw, ph, touch), life = hit?.dots.life?.(hit.i) ?? null;
    if (!hit || !life || !this.onTrader) return false;
    const box = { x: at.left + hit.x - hit.r, y: at.top + hit.y - hit.r, w: 2 * hit.r, h: 2 * hit.r };
    const id = hit.dots.lifeId?.[hit.i];
    if (hit.dots.live) {
      // One read from the trades is a check row only where a check found it (`lifeDay`): the day is that row's file's, not the trades' moment.
      if (id !== undefined && id > 0 && hit.dots.lifeDay && hit.dots.lifeDay[hit.i]! > 0) {
        return this.onTrader({ key: { day: dayText(hit.dots.lifeDay[hit.i]!), id }, life, group: traderOf(hit.dots, hit.i), box });
      }
      // No check row: open the card by the live position's recorded wallet address, if it has one.
      const livePos = this.#livePosition(hit.dots, hit.i);
      if (!livePos?.address) return false;
      return this.onTrader({ key: { day: dayText(life.t), id: 0 }, life, group: traderOf(hit.dots, hit.i), box, live: { id: livePos.id, address: livePos.address } });
    }
    if (id === undefined) return false;
    // Taken only where the card opened (main.ts says no without Plus or off BTC): a click it does not take goes on to the map's own (Neon, 2026-12-18).
    return this.onTrader({ key: { day: dayText(life.t), id }, life, group: traderOf(hit.dots, hit.i), box });
  }
  /** Whether a click on the circle pointed at has a trader to show (`click`): a finger's box then says that a tap on it does. */
  #opens(hit: PointedDot): boolean {
    if (!this.onTrader) return false;
    const { dots, i } = hit, id = dots.lifeId?.[i];
    return dots.live ? (id !== undefined && id > 0 && (dots.lifeDay?.[i] ?? 0) > 0) || !!this.#livePosition(dots, i)?.address : id !== undefined;
  }
  /** Where a circle's click goes (main.ts: the trader card), and whether it was taken; null: a click on a circle does nothing of its own. */
  onTrader: ((c: Clicked) => boolean) | null = null;
  #favourites: FavouriteRings | null = null;
  #favouritesKey = '';
  /** The starred traders' marks (trader/favourites.ts): pre-indexed by day and wallet address, shown whenever the layer draws, card open or closed. */
  setFavouriteRings(next: FavouriteRings | null): void {
    const key = next?.key ?? '';
    if (next === this.#favourites && key === this.#favouritesKey) return;
    this.#favourites = next;
    this.#favouritesKey = key;
    this.#told();
  }
  /** Starred traders' marks over the chart: 4.5 px five-pointed star on each circle's upper-right edge in `p.text` over a `p.bg` halo; open filled, closed (`d.gone`) outlined at 0.8 alpha. */
  #paintFavourites(ctx: CanvasRenderingContext2D, view: Bounds, pw: number, ph: number): void {
    const fav = this.#favourites, addrs = fav?.addresses;
    if (!fav || (!fav.byDay.size && !addrs?.size) || pw < 2 || ph < 2) return;
    const byDay = fav.byDay, { sets, fresh, freshIds, trades } = this.#drawn();
    const p = this.#palette, span = view.t1 - view.t0, spanP = view.p1 - view.p0;
    const dots: FavouriteDot[] = [];
    for (const d of sets) {
      if (!d.n || d.t[0]! > view.t1 || d.t[d.n - 1]! < view.t0) continue;
      if (!d.live && (!d.lifeId || !byDay.has(d.day))) continue;
      if (d.live && !d.lifeId && !addrs?.size) continue;
      const dayIds = d.live ? null : byDay.get(d.day)!, gone = d.gone;
      for (let i = lowerBound(d.t, d.n, view.t0); i < d.n && d.t[i]! <= view.t1; i++) {
        let starred = false;
        if (dayIds) {
          starred = dayIds.has(d.lifeId![i]!);
        } else {
          const rowId = d.lifeId?.[i] ?? 0;
          if (rowId > 0 && byDay.get(liveDay(d, i))?.has(rowId)) starred = true;
          else if (addrs && addrs.size && d === fresh) {
            const addr = trades.get(freshIds[i]!)?.address ?? null;
            if (addr !== null && addrs.has(addr)) starred = true;
          }
        }
        if (!starred || !dotShown(d, i, this.group)) continue;
        const x = (d.t[i]! - view.t0) / span * pw, y = (view.p1 - placeOf(d, i)) / spanP * ph;
        if (y < -20 || y > ph + 20) continue;
        dots.push({ x, y, radius: dotRadius(d.usd[i]!), gone: Boolean(gone && gone[i]) });
      }
    }
    if (!dots.length) return;
    const { open, closed } = splitFavouriteStars(dots);
    const paint = (stars: readonly StarCenter[], filled: boolean): void => {
      if (!stars.length) return;
      ctx.beginPath();
      for (const s of stars) {
        const pts = starPoints(s.x, s.y, FAVOURITE_STAR_RADIUS);
        const p0 = pts[0]!;
        ctx.moveTo(p0[0], p0[1]);
        for (let i = 1; i < pts.length; i++) {
          const pt = pts[i]!;
          ctx.lineTo(pt[0], pt[1]);
        }
        ctx.closePath();
      }
      ctx.strokeStyle = p.bg; ctx.lineWidth = 2.5; ctx.globalAlpha = 1; ctx.stroke();
      if (filled) {
        ctx.fillStyle = p.text; ctx.globalAlpha = 1; ctx.fill();
      } else {
        ctx.strokeStyle = p.text; ctx.lineWidth = 1.25; ctx.globalAlpha = 0.8; ctx.stroke();
      }
    };
    ctx.save();
    ctx.beginPath(); ctx.rect(0, 0, pw, ph); ctx.clip();
    ctx.setLineDash([]);
    ctx.lineJoin = 'round';
    paint(closed, false);
    paint(open, true);
    ctx.restore();
  }
  /** The trader card's rings over the map: neutral, the text colour; the selected one stronger. "Only this trader" lays a veil over the rest first. */
  #paintTrader(ctx: CanvasRenderingContext2D, view: Bounds, pw: number, ph: number, dpr: number): void {
    const r = this.#trader, ix = this.#traderIndex;
    if (!r || (!r.keys.size && ix.address === null) || pw < 2 || ph < 2) return;
    // A day's set holds that day's circles (`d.day`): its ids are looked up once, and a circle is a number in a set, no text made. The live tail
    // can reach over midnight, so its circles are told their day one by one, and live circles also match by their recorded wallet address or live id.
    const { sets, fresh, freshIds, trades, key: drawnKey } = this.#drawn();
    const dayOf = (d: PositionsDots, i: number): string => d.live ? liveDay(d, i) : d.day;
    const mine = (d: PositionsDots, i: number): boolean => {
      if (d.lifeId) {
        const rowId = d.lifeId[i]!;
        if (!d.live || rowId > 0) {
          const ids = ix.byDay.get(dayOf(d, i));
          if (ids !== undefined && ids.has(rowId)) return true;
        }
      }
      if (d === fresh) {
        const liveId = freshIds[i]!;
        if (ix.liveIds.has(liveId)) return true;
        if (ix.address !== null && trades.get(liveId)?.address === ix.address) return true;
      }
      return false;
    };
    if (r.only && !this.#pick) this.layer.spot(ctx, { view, pw, ph, palette: this.#palette, dpr, sets, pick: { key: `${ix.key}|${drawnKey}`, only: mine, span: { t0: view.t0, t1: view.t1, p0: null, p1: null }, back: 0, veil: TRADER_VEIL } });
    const p = this.#palette, span = view.t1 - view.t0, spanP = view.p1 - view.p0;
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, pw, ph); ctx.clip(); ctx.strokeStyle = p.text;
    for (const d of sets) {
      if (!d.n || d.t[0]! > view.t1 || d.t[d.n - 1]! < view.t0) continue;
      if (!d.live && (!d.lifeId || !ix.byDay.has(d.day))) continue;
      if (d.live && !d.lifeId && ix.address === null && !ix.liveIds.size) continue;
      const dayIds = d.live ? null : ix.byDay.get(d.day)!;
      for (let i = lowerBound(d.t, d.n, view.t0); i < d.n && d.t[i]! <= view.t1; i++) {
        if (!(dayIds ? dayIds.has(d.lifeId![i]!) : mine(d, i)) || !dotShown(d, i, this.group)) continue;
        const on = d.live && ix.selLive > 0
          ? (d === fresh && freshIds[i] === ix.selLive)
          : (d.lifeId !== undefined && (!d.live || d.lifeId[i]! > 0) && d.lifeId[i]! === ix.selId && dayOf(d, i) === ix.selDay);
        const x = (d.t[i]! - view.t0) / span * pw, y = (view.p1 - placeOf(d, i)) / spanP * ph, rad = dotRadius(d.usd[i]!);
        if (y < -20 || y > ph + 20) continue;
        ctx.globalAlpha = on ? 1 : 0.75; ctx.lineWidth = on ? 2 : 1.25;
        ctx.beginPath(); ctx.arc(x, y, rad + (on ? 5 : 3), 0, 2 * Math.PI); ctx.stroke();
      }
    }
    ctx.restore();
  }
  /** What the Range panel lights; null: nothing. */
  setPick(next: LitPick | null): void {
    const was = this.#pick;
    if (next === was || (next && was && next.key === was.key && next.back === was.back)) return;
    this.#pick = next;
    this.#told();
  }
  /**
   * The Range tool's box on the map (range-card.ts) whose circles draw their lines; null: none. Its circles are those drawn in it as they are drawn
   * now, of the traders shown (`traces`): a position that closes stays drawn, so it stays one of them.
   */
  setTraces(box: TraceBox | null): void {
    const was = this.#traces;
    if (!box) { if (was) { this.#traces = null; this.#tracesHeld = null; this.#traceDrawn = null; this.#told(); } return; }
    if (was && was.t0 === box.t0 && was.t1 === box.t1 && was.p0 === box.p0 && was.p1 === box.p1) return;
    this.#traces = { t0: box.t0, t1: box.t1, p0: box.p0, p1: box.p1 };
    this.#tracesHeld = null;
    this.#told();
  }
  /** Whether a box on the map draws its circles' lines, with any to draw now or not: the panel is told of what comes and goes there (main.ts). */
  get tracing(): boolean { return this.#traces !== null; }
  /** Whether any line is drawn now. A box with none (no circle in it, a view too wide for them) leaves the map to what the pane lights. */
  get #lined(): boolean { return (this.traces()?.traces.length ?? 0) > 0; }
  /**
   * The box's positions now: its circles, each one's line, those drawn in full and what they say; null without a box or while nothing is drawn.
   * Made once a second: the overlay asks at every frame. The lines that can no longer change (closed, or no longer followed, their price known) are
   * built once for a set of circles; only the open ones are built again (a box of thousands took some 4 ms built whole).
   */
  traces(): AreaTraces | null {
    const box = this.#traces;
    if (!box || !this.drawn) return null;
    const group = this.group, key = `${this.#drawnKey}|${box.t0}|${box.t1}|${box.p0}|${box.p1}|${group}`;
    if (this.#tracesHeld?.key !== key) { const members = membersIn(this.drawnSets(), box, group); this.#tracesHeld = { key, members, fixed: new Array<Trace | null | undefined>(members.length) }; }
    const held = this.#tracesHeld, now = pageNow(), built = `${Math.floor(now / 1000)}`, price = this.env.price?.() ?? 0, mark = price > 0 ? price : null, was = held.built;
    // Kept for the second it was made in, or for good once no line can change; never past a price it lacked that has come since (the price now, a close's).
    if (was && (was.still || was.key === built) && (was.area.sum.mark === null) === (mark === null) && !was.missing.some(at => this.priceThen(at) !== null)) return was.area;
    const missing: number[] = [], env = { now, mark, priceThen: (at: number) => { const then = this.priceThen(at); if (then === null) missing.push(at); return then; } }, traces: Trace[] = [];
    held.members.forEach((m, k) => {
      let tr = held.fixed[k];
      if (tr === undefined) {
        const life = m.dots.life?.(m.i) ?? null;
        tr = traceOf(m, env, life);
        if (!life || tr?.fixed) held.fixed[k] = tr;
      }
      if (tr) traces.push(tr);
    });
    const area = areaOf(held.members, traces, mark, now);
    held.built = { key: built, area, missing, still: held.members.every((_, k) => held.fixed[k] !== undefined) };
    return area;
  }
  /** The group the Groups pop-up has chosen, along the map's foot; null: none. */
  setStrip(next: GroupStrip | null): void {
    if (next?.key === this.#strip?.key) return;
    this.#strip = next;
    this.#told();
  }
  /** The group named in the pane whose circles stand out, and the bar they are of (`GroupCircles.say`): the map draws again only for another group. */
  light(at: LitAt | null, held: LitAt | null = null): void { if (this.circles.say(at, held, this) || (this.#narrow !== null) !== this.#narrowed) this.#told(); }
  /** The group the pane lights, while nothing of the Range panel's is lit over it; null too where none of its circles is in view (`#blank`). */
  get #lane(): LitGroup | null { const group = this.#named; return group !== null && this.#anyInView(group) ? group : null; }
  /** The group named in the pane, whether or not it has a circle to light: none while the Range panel lights its own, a box's lines are drawn, or a flow row has its orders lit. */
  get #named(): LitGroup | null { return this.#pick || this.#lined || this.#hushed ? null : this.circles.group; }
  #hushed = false;
  /** A group held in the pane gives way while a row of the flow column has its orders lit on the map, and a box's lines go quiet: one thing is lit at a time, the newest pointed at. */
  hush(on: boolean): void { if (on === this.#hushed) return; this.#hushed = on; if (this.circles.group || this.#lined) this.#told(); }
  /** The group named where the view holds none of its circles: the map stays as at rest and the legend says it, never all else dimmed with nothing lit. */
  get #blank(): LitGroup | null { const group = this.#named; return group !== null && !this.#anyInView(group) ? group : null; }
  /** The bar of the pane shaded across the map (HeatPane `paneBar`): none while the Range panel's are lit over it, a box's lines are drawn, or its group gives way. */
  get bar(): GroupCircles['bar'] { return this.#pick || this.#lined || this.#hushed ? null : this.circles.bar; }
  /** Every time a circle stands at, whatever its group and size (the checks that first saw them): read once per version of the files. */
  #checks: { version: number; times: Float64Array } | null = null;
  get checks(): Float64Array {
    if (this.#checks?.version === this.source.version) return this.#checks.times;
    const seen = new Set<number>(), today = this.#todayDrawn();
    for (const d of [...this.source.days().map(day => day.dots), ...(today ? [today] : [])]) for (let i = 0, last = NaN; i < d.n; i++) if (d.t[i] !== last) seen.add(last = d.t[i]!);
    this.#checks = { version: this.source.version, times: Float64Array.from(seen).sort() };
    return this.#checks.times;
  }
  #ownHeld: { key: string; circles: BarCircles } | null = null;
  /** The view the map last drew the circles in: what the legend counts as in view. */
  #view: Bounds | null = null;
  /** How many circles of `group` stand within the span `of` gives each set (null: none of its) and the view's times and prices, counted up to `most`. */
  #inView(group: LitGroup, of: (d: PositionsDots) => { from: number; to: number } | null, most = Infinity): number { return this.#count((d, i) => dotShown(d, i, group), of, most); }
  #count(is: (d: PositionsDots, i: number) => boolean, of: (d: PositionsDots) => { from: number; to: number } | null, most = Infinity): number {
    const v = this.#view;
    let n = 0;
    if (v) for (const d of this.drawnSets()) {
      const s = of(d);
      if (s) for (let i = lowerBound(d.t, d.n, Math.max(s.from, v.t0)); i < d.n && d.t[i]! < s.to && d.t[i]! <= v.t1; i++) if (placeOf(d, i) >= v.p0 && placeOf(d, i) <= v.p1 && is(d, i) && ++n >= most) return n;
    }
    return n;
  }
  #anyHeld: { key: string; any: boolean } | null = null;
  /** Whether the view holds a circle of `group`; before the map has drawn once, taken as so. */
  #anyInView(group: LitGroup): boolean {
    const v = this.#view;
    if (!v) return true;
    const key = `${this.#drawnKey}|${group}|${v.t0}|${v.t1}|${v.p0}|${v.p1}`;
    if (this.#anyHeld?.key !== key) this.#anyHeld = { key, any: this.#inView(group, () => ({ from: -Infinity, to: Infinity }), 1) > 0 };
    return this.#anyHeld.any;
  }
  /**
   * The circles of the bar of Market orders clicked there, or null where the lane's are all lit: those of the checks that cover it and, where the trades themselves told of
   * the positions, those opened in it; how many of the group's there are and are in view.
   */
  get #own(): BarCircles | null {
    const lane = this.#lane, bar = lane && this.circles.own;
    if (!bar) return null;
    const v = this.#view, key = `${this.#drawnKey}|${lane}|${bar.from}|${bar.to}|${v ? `${v.t0}|${v.t1}|${v.p0}|${v.p1}` : ''}`;
    if (this.#ownHeld?.key === key) return this.#ownHeld.circles;
    const found = checksOf(this.checks, bar), checks = found === 'ahead' && !this.source.today ? 'reading' as const : found; // without today's file: not read yet, which is not "not seen yet"
    const of = (d: PositionsDots): { from: number; to: number } | null => d.live ? bar : typeof checks === 'object' ? checks : null;
    let n = 0, live = 0, followed = false, unread: number | undefined;
    for (const d of this.drawnSets()) { const s = of(d); if (s) for (let i = lowerBound(d.t, d.n, s.from); i < d.n && d.t[i]! < s.to; i++) if (dotShown(d, i, lane)) { n++; if (d.live) live++; if (d.life) followed = true; } }
    const shown = n && this.#inView(lane, of);
    if (!n && checks && typeof checks === 'object') unread = this.unreadDays(lane, checks.first, checks.last + 1)[0];
    this.#ownHeld = { key, circles: { checks, n, shown, ...(live ? { live } : {}), ...(followed ? { followed: true } : {}), ...(unread === undefined ? {} : { unread, ...(splitOf(lane) === 'size' ? { split: 'size' as const } : {}) }) } };
    return this.#ownHeld.circles;
  }
  /**
   * The clicked bar's circles where there are any in view to light; null: the group stays lit whole, and the legend says why (its newest bar, whose
   * positions no check has seen yet, or one in which none was opened). The chart is never dimmed with nothing lit on it.
   */
  get #narrow(): BarCircles | null { const own = this.#own; return own && own.shown > 0 ? own : null; }
  /** Whether the map's last drawing dimmed the group for one bar's. */
  #narrowed = false;
  /** Whether the map's last drawing lit any circle, of a lane or of a New positions block: what is drawn over them steps back then (HeatPane `circlesLit`). The Range panel's groups have a veil of their own (`layer.spot`). */
  get circlesLit(): boolean { return this.drawn && this.layer.lit; }
  setAverages(next: RangeAverages | null): void {
    const was = this.#averages;
    if (was === next || (was && next && was.t0 === next.t0 && was.t1 === next.t1 && was.long === next.long && was.short === next.short)) return;
    this.#averages = next;
    this.#told();
  }
  /** Something the map draws changed: the block lit, the palette. */
  listen(listener: () => void): () => void { this.#listeners.add(listener); return () => { this.#listeners.delete(listener); }; }
  #told(): void { for (const listener of this.#listeners) listener(); }

  /** Today's pair as drawn: held, and not replaced by its day's sealed pair (at the rollover the two can both be held for a while). */
  #todayDrawn(): PositionsDots | null {
    const today = this.source.today;
    return today && !this.source.days().some(d => d.totals.day === today.totals.day) ? today.dots : null;
  }

  /** The days' dots held, the sealed days' and then today's, as their files tell them. */
  #days(): PositionsDots[] { const out = this.source.days().map(d => d.dots), today = this.#todayDrawn(); if (today) out.push(today); return out; }
  /**
   * The positions counted, still open at their day's end, of the smallest size shown and up (`prefs.minUsd`): the list the Range panel and a block's entry
   * prices read, so they always speak of the same positions, each where its circle stands. A day's are picked out once (its object is told apart by).
   */
  sets(): PositionsDots[] {
    const days = this.#days(), { gives, trades } = this.#drawn();
    return days.map(d => { const lived = this.lives?.of(d), counted = lived?.counted ?? d, own = gives.get(lived?.drawn ?? d); return this.#sized(own?.size ? this.#stands(counted, lived?.circle ?? null, own, trades) : counted); });
  }
  readonly #stood = new WeakMap<PositionsDots, { own: ReadonlyMap<number, number>; dots: PositionsDots }>();
  /**
   * A day's counted dots, those read from the trades (`own`: by their circle's place in the day's set, which one) each at the moment and price its circle stands at: a
   * check finds a position up to an hour after the trades saw it open, so a box over the circle would miss it and one beside it would count it. The very same set while
   * none moves: the files of the trades come every few seconds. `circle`: each counted dot's circle (`LivedDay`), or null where the two are one set.
   */
  #stands(counted: PositionsDots, circle: Int32Array | null, own: ReadonlyMap<number, number>, trades: ReadonlyMap<number, LivePosition>): PositionsDots {
    const held = this.#stood.get(counted);
    if (held?.own === own) return held.dots;
    const when = Float64Array.from(counted.t), place = Float64Array.from(counted.place ?? counted.price);
    for (let i = 0; i < counted.n; i++) { const p = trades.get(own.get(circle ? circle[i]! : i) ?? -1); if (p) { when[i] = p.t; place[i] = p.price; } }
    const same = held && held.dots.when!.every((t, i) => t === when[i]) && held.dots.place!.every((price, i) => price === place[i]), dots = same ? held.dots : { ...counted, when, place };
    this.#stood.set(counted, { own, dots });
    return dots;
  }
  /**
   * Of the circles drawn in `box` for `group`, how many are drawn and how many of those same drawn circles are counted by the Range summary
   * (either via their check dot in `sets()`, or as an included live entry in `liveIn`).
   */
  boxCounted(box: TraceBox, group: PositionsGroup, liveIn?: ReadonlySet<number>): { drawn: number; counted: number } {
    const minUsd = this.prefs.value.minUsd, { gives, trades, days, fresh, freshIds } = this.#drawn();
    const members = membersIn(this.drawnSets(), box, group);
    if (!members.length) return { drawn: 0, counted: 0 };
    const rawDays = this.#days(), drawnDays = rawDays.map(d => this.lives?.of(d)?.drawn ?? d);
    const countedDrawn = new Map<PositionsDots, Set<number>>(), countedLive = new Set<number>();
    for (const raw of rawDays) {
      const lived = this.lives?.of(raw), counted = lived?.counted ?? raw, rawDrawn = lived?.drawn ?? raw, own = gives.get(rawDrawn);
      const stood = own?.size ? this.#stands(counted, lived?.circle ?? null, own, trades) : counted, circle = lived?.circle ?? null;
      for (let i = 0; i < stood.n; i++) {
        if ((minUsd > 0 && stood.usd[i]! < minUsd) || !dotShown(stood, i, group) || !inBox(stood, i, box)) continue;
        const k = circle ? circle[i]! : i;
        if (k < 0) continue;
        const liveId = own?.get(k);
        if (liveId !== undefined) countedLive.add(liveId);
        else { let s = countedDrawn.get(rawDrawn); if (!s) countedDrawn.set(rawDrawn, s = new Set()); s.add(k); }
      }
    }
    const origIdx = new Map<PositionsDots, Uint32Array>();
    days.forEach((shown, idx) => {
      const rawDrawn = drawnDays[idx]!, own = gives.get(rawDrawn);
      if (shown === rawDrawn) return;
      const at = new Uint32Array(shown.n);
      for (let i = 0, k = 0; i < rawDrawn.n; i++) if ((!(minUsd > 0) || rawDrawn.usd[i]! >= minUsd) && !own?.has(i)) at[k++] = i;
      origIdx.set(shown, at);
    });
    let counted = 0;
    for (const m of members) {
      if (m.dots.live) {
        if (m.dots === fresh && (liveIn?.has(m.i) || countedLive.has(freshIds[m.i]!))) counted++;
      } else {
        const dayIdx = days.indexOf(m.dots), rawDrawn = dayIdx >= 0 ? drawnDays[dayIdx]! : m.dots;
        const orig = origIdx.get(m.dots)?.[m.i] ?? m.i;
        if (countedDrawn.get(rawDrawn)?.has(orig)) counted++;
      }
    }
    return { drawn: members.length, counted };
  }
  #drawnHeld: DrawnCircles | null = null;
  #made = 0;
  /** A day's set without the dots that give way to positions read from the trades, while those stay the same. */
  readonly #without = new WeakMap<PositionsDots, { key: string; dots: PositionsDots }>();
  /**
   * The circles on the map, of the smallest size shown and up: each day's positions followed until they closed, those closed since among them (a day without its file of
   * them, its dots as they are), then those read from the trades themselves, each in the place of the dot a check found for it (`seenTwice`).
   */
  drawnSets(): PositionsDots[] { return this.#drawn().sets; }
  /** What the circles drawn were made of, the prices come since included. */
  get #drawnKey(): string { return this.#drawn().key; }
  /** Whether one held back by today's count is known past it now: the circles change with no position changed. */
  #letGo(): boolean { const held = this.#drawnHeld, live = this.live; return !!held && !!live && held.waiting.some(p => live.knownTo(p) >= held.countedTo); }
  /** The same, for a pane that says what they say: it changes only where they were worked out again. */
  get circlesKey(): string { return this.#drawnKey; }
  /**
   * What the checks told of the positions read from the trades, by their id. Kept once told of one the service itself says is the same (by its number): a check no longer lists one
   * that closed, and its circle would go back to the group the trades had read at another moment. A pair by likeness alone is a guess the next file can undo: it holds while it stands.
   */
  readonly #found = new Map<number, Found>();
  #guessed: ReadonlyMap<number, Found> = new Map();
  readonly #checkTold = { get: (id: number): Found | undefined => this.#found.get(id) ?? this.#guessed.get(id) };
  /** Whose a position read from the trades is, as its circle is drawn. */
  #whose(p: LivePosition): { group: number; band: number; account: number } { return whoseOf(p, this.#checkTold.get(p.id)); }
  #drawn(): DrawnCircles {
    const minUsd = this.prefs.value.minUsd, of = `${this.#read}|${minUsd}`;
    // A price it went without may have come since.
    // Or one held back by today's count is known past it since: told open and not in that count, it is opened since again (`liveDots`), with no position changed.
    const held = this.#drawnHeld;
    if (held?.of === of && !held.waiting.some(p => this.live!.knownTo(p) >= held.countedTo) && !held.missing.some(at => this.priceAt(at) !== null)) return held;
    const missing = new Set<number>(), priceAt = (at: number): number | null => { const price = this.priceAt(at); if (price === null) missing.add(at); return price; };
    const days = this.#days().map(d => this.lives?.of(d)?.drawn ?? d), all = this.live?.positions ?? [];
    const { gives, later } = seenTwice(all, days, p => this.live!.knownTo(p), priceAt), counted = new Map<number, number>(), confirmed = new Set<number>();
    forgetGone(this.#found, all, FOUND_MOST);
    const trades = new Map(all.map(p => [p.id, p])), guessed = new Map<number, Found>();
    this.#guessed = guessed;
    const drawn = days.map(d => {
      const own = gives.get(d);
      if (!own?.size) return this.#sized(d);
      // Found by a check is not counted by one: today's followed positions can come before the day's count does, and an open one stays told as opened
      // since. One closed by then keeps its blank value: it is none of a block's.
      for (const [i, id] of own) { const usd = countedUsd(d, i); if (usd >= 0 || d.gone?.[i]) counted.set(id, usd); confirmed.add(id); (d.lifeId?.[i] && d.lifeId[i] === trades.get(id)?.life ? this.#found : guessed).set(id, { t: d.t[i]!, group: d.group[i]!, band: d.band[i]!, ...(d.account ? { account: d.account[i]! } : {}) }); }
      const rest = `${minUsd}|${[...own.keys()].sort((a, b) => a - b).join()}`, held = this.#without.get(d);
      if (held?.key === rest) return held.dots;
      const dots = dotsFrom(d, minUsd, own);
      this.#without.set(d, { key: rest, dots });
      return dots;
    });
    // The last check that would have found a position: of the day it opened on, and near midnight of the next one's too; none (0) while a day of those is not here.
    const lastOf = new Map(days.map(d => [d.dayStart, d.checked ?? d.anchor.asOf])), checkedTo = (p: LivePosition): number => {
      const day = Math.floor(p.t / DAY_MS) * DAY_MS, next = day + DAY_MS;
      const last = lastOf.get(day) ?? 0, then = p.t + FOUND_WITHIN_MS < next ? last : lastOf.get(next) ?? 0;
      // A day counted past its midnight is done: from there on the next one's checks would find it.
      return last >= next || !then ? then : last;
    };
    // Today's count, its own making/fetch or its followed positions' check, whichever is later: what it did not have and the trades told open after it is opened since.
    const todayDrawn = this.#todayDrawn(), counting = todayDrawn?.dayStart ?? Infinity, today = days.find(d => d.dayStart === counting);
    const countedTo = today ? Math.max(today.checked ?? 0, today.anchor.asOf, today.anchor.createdAt, today.anchor.fetchedAt) : 0;
    const lastDot = todayDrawn && todayDrawn.n ? todayDrawn.t[todayDrawn.n - 1]! : 0;
    const countedCover = todayDrawn ? Math.max(todayDrawn.anchor.asOf, lastDot ? Math.min(Math.max(todayDrawn.anchor.asOf, todayDrawn.anchor.createdAt, lastDot), lastDot + FOUND_BEFORE_MS) : 0) : undefined;
    // Today's open ones not in its count that the trades are known to only before it: each its own moment (never the newest of every file held).
    const waiting = all.filter(p => p.t >= counting && p.t < counting + DAY_MS && !p.until && !p.end && !counted.has(p.id) && this.live!.knownTo(p) < countedTo);
    // Each paired by the service's own number with a check's row: that row, and the day whose file holds it (never a pair by likeness, which the next file can undo).
    const rows = new Map<number, { id: number; dayStart: number }>();
    for (const [d, own] of gives) if (d.lifeId) for (const [i, id] of own) { const row = d.lifeId[i]!; if (row > 0 && row === trades.get(id)?.life) rows.set(id, { id: row, dayStart: d.dayStart }); }
    const live = liveDots(all, { at: this.live?.at ?? 0, counting, countedTo, ...(countedCover === undefined ? {} : { countedCover }), checkedTo, counted, confirmed, told: this.#checkTold, lifeOf: p => this.#lifeOf(p, later, priceAt), rowOf: p => rows.get(p.id) ?? null }), fresh = live && dotsFrom(live, minUsd), was = this.#drawnHeld;
    const freshIds = !live ? [] : !(minUsd > 0) ? all.map(p => p.id) : all.filter((_, i) => live.usd[i]! >= minUsd).map(p => p.id);
    const same = !was ? 0 : was.days.length === drawn.length && drawn.every((d, i) => d === was.days[i]) ? was.same : was.same + 1;
    return this.#drawnHeld = { gives, trades, of, key: `${of}|${++this.#made}`, sets: fresh ? [...drawn, fresh] : drawn, days: drawn, same, fresh, freshIds, later, confirmed, countedTo, waiting, missing: [...missing] };
  }
  /** Whether a day in view, or a position read from the trades there, is followed until it closes. */
  get #followed(): boolean {
    const v = this.#view;
    return this.drawnSets().some(d => d.life !== undefined && (!v || (d.live ? d.t[lowerBound(d.t, d.n, v.t0)]! <= v.t1 : d.dayStart < v.t1 && d.dayStart + DAY_MS > v.t0)));
  }
  #sized(dots: PositionsDots): PositionsDots {
    const minUsd = this.prefs.value.minUsd, held = this.#sizes.get(dots);
    if (held?.minUsd === minUsd) return held.dots;
    const made = dotsFrom(dots, minUsd);
    this.#sizes.set(dots, { minUsd, dots: made });
    return made;
  }

  /** Every held day's bars for the chosen traders, oldest first, today's provisional; kept while neither the files nor the choice change. */
  days(): DayBars[] {
    const group = this.group, key = `${this.source.version}|${group}`;
    if (key === this.#barsKey) return this.#barsHeld;
    const of = (totals: PositionsDay, provisional: boolean): DayBars => {
      const bars = blockBars(totals, group, provisional);
      return { day: totals.day, dayStart: totals.dayStart, bars, provisional, unlabelled: unlabelledShare(totals), unread: bars.some(b => b.unread) };
    };
    const held: DayBars[] = this.source.days().map(d => of(d.totals, false)), today = this.source.today;
    if (today && !held.some(d => d.day === today.totals.day)) held.push(of(today.totals, true));
    this.#barsKey = key; this.#barsHeld = held;
    return held;
  }

  #newerHeld: { key: string; bar: BlockBar; of: BlockBar } | null = null;
  /** A block of the day under way with what its count does not have in it yet: the circles it lights besides those counted. Any other block as it is. */
  withNewer(b: BlockBar): BlockBar {
    if (!b.provisional || b.unread || !this.live) return b;
    const group = this.group, key = `${this.#drawnKey}|${group}|${b.start}|${this.live.floor}`;
    if (this.#newerHeld?.key === key && this.#newerHeld.of === b) return this.#newerHeld.bar;
    let long = 0, short = 0;
    for (const d of this.drawnSets()) if (d.newer) for (let i = lowerBound(d.t, d.n, b.start); i < d.n && d.t[i]! < b.end; i++) if (d.newer[i] && dotShown(d, i, group)) { if (d.side[i]! > 0) long++; else short++; }
    const bar = long + short > 0 ? { ...b, newer: { long, short, floor: Math.max(this.live.floor, this.prefs.value.minUsd) } } : b;
    this.#newerHeld = { key, bar, of: b };
    return bar;
  }
  /**
   * A block's positions still open by size (`edges`, positions/detail.ts), for the chosen traders, from its day's dots whatever the smallest size
   * the map shows; null while that day's dots are not held, or do not tell the group chosen apart. Kept while neither the files, the choice nor the block change.
   */
  sizesFor(b: BlockBar, edges: readonly number[]): SizeRows | null {
    const group = this.group, key = `${this.source.version}|${group}|${b.start}|${edges.join(',')}`;
    if (this.#sizesHeld.key === key) return this.#sizesHeld.rows;
    const today = this.source.today, dots = b.provisional ? (today?.totals.day === b.day ? today.dots : null) : this.source.days().find(d => d.totals.day === b.day)?.dots ?? null;
    const rows = dots && (splitOf(group) !== 'pnl' || dots.banded) && (splitOf(group) !== 'size' || dots.account) ? sizeRows(dots, group, b.start, b.end, edges) : null;
    this.#sizesHeld = { key, rows };
    return rows;
  }

  /**
   * How a block compares with the same block of the days before (positions/detail.ts `usualOf`): the totals of the sealed days in the 28 before
   * its own are asked for where not held (`told` when one comes), and the usual is worked out again only when one did. Null before the index.
   */
  usualFor(b: BlockBar, told: () => void): { usual: Usual; asked: number; waiting: number } | null {
    const index = this.source.index;
    if (!index) return null;
    const group = this.group, want = pastDays(dayText(b.start), index.days), { held, waiting } = this.source.wantTotals(want, told);
    const key = `${this.source.version}|${this.source.totalsVersion}|${group}|${b.start}|${held}`;
    if (this.#usualHeld.key !== key || !this.#usualHeld.usual) {
      const past = want.map(d => this.source.totalsOf(d)).filter(d => d !== null);
      this.#usualHeld = { key, usual: usualOf(past, slotOf(b.start), group) };
    }
    return { usual: this.#usualHeld.usual!, asked: want.length, waiting };
  }

  /** The map legend's hook (HeatPane `positionsLegend`): the rows while dots are drawn, in the legend's `room`. */
  legend(ctx: CanvasRenderingContext2D, room: number): LegendBlock | null {
    if (!this.drawn || !this.drawnSets().length) return null;
    const o = { room, palette: this.#palette, minUsd: this.prefs.value.minUsd, brief: this.env.phone(), ...(this.#followed ? { followed: true as const } : {}) }, rest = positionsLegend(ctx, { ...o, group: this.group, note: this.#noteOf(this.group) }), lane = this.#lane, blank = this.#blank;
    if (!lane && !blank) return rest;
    // As tall as at rest, so what stands under the legend keeps its place as lanes are pointed at; taller only where the words need it.
    // Named with no circle in view: the map is as at rest, so its rows are too, and the sentence says why nothing lit.
    const own = this.#own, note = !lane ? '' : !own ? this.#noteOf(lane) : this.#narrow ? '' : t('The whole group stays lit.');
    const lit = positionsLegend(ctx, lane ? { ...o, group: lane, lanes: this.prefs.value.view === 'flow', ...(own ? { bar: own } : {}), note }
      : { ...o, group: this.group, instead: [t('{group}: none of its positions is in this view.', { group: groupLabel(blank!) }), this.#unreadIn(blank!)].filter(Boolean).join(' ') });
    return { ...lit, height: Math.max(lit.height, rest.height) };
  }
  #noteHeld: { key: string; note: string } | null = null;
  /** What the view does not show of one of the eight groups: the days whose files do not name it, or that none of its circles is in view. */
  #noteOf(group: LitGroup): string {
    const v = this.#view;
    if (!splitOf(group) || !v) return '';
    const key = `${this.#drawnKey}|${group}|${v.t0}|${v.t1}|${v.p0}|${v.p1}|${language()}`;
    if (this.#noteHeld?.key !== key) {
      this.#noteHeld = { key, note: this.#unreadIn(group) || (this.#anyInView(group) ? '' : t('None of its positions is in this view.')) };
    }
    return this.#noteHeld.note;
  }

  /**
   * The days in view whose files do not name `group`, one of the eight, in words; '' for none. By account size, also how many circles of the other days have none on
   * record: opened since the last check by a trader it had not seen, or closed before any check saw them.
   */
  #unreadIn(group: LitGroup): string {
    const v = this.#view;
    if (!v) return '';
    const days = unreadWords(this.unreadDays(group, v.t0, v.t1), splitOf(group) === 'size' ? 'size' : 'pnl');
    if (splitOf(group) !== 'size') return days;
    const n = this.#count((d, i) => d.account ? d.account[i] === NOT_TOLD : d.live === true, () => ({ from: -Infinity, to: Infinity }));
    return [days, n ? tn(n, '{n} circle in view has no account size on record.', '{n} circles in view have no account size on record.', { n: fixedFormat(0).format(n) }) : ''].filter(Boolean).join(' ');
  }

  /** Widens a view across midnight when a numbered live circle in view may be held in the adjacent UTC day's check file. */
  #wantSpan(view: Bounds): { t0: number; t1: number } {
    const live = this.live;
    if (!live || !live.positions.length) return { t0: view.t0, t1: view.t1 };
    const { gives, trades } = this.#drawn(), rowDay = new Map<number, number>();
    for (const [d, own] of gives) if (d.lifeId) for (const [i, id] of own) { const row = d.lifeId[i]!; if (row > 0 && row === trades.get(id)?.life) rowDay.set(id, d.dayStart); }
    let t0 = view.t0, t1 = view.t1;
    for (const p of live.positions) {
      if (p.t < view.t0 || p.t >= view.t1 || !(p.life !== null && p.life > 0)) continue;
      const day = Math.floor(p.t / DAY_MS) * DAY_MS, next = day + DAY_MS, linked = rowDay.get(p.id);
      if (p.t + FOUND_WITHIN_MS >= next && (linked === undefined || linked === next) && next >= t1 && next + 1 - t0 <= LIVES_DAYS * DAY_MS) t1 = next + 1;
      if (p.t - FOUND_BEFORE_MS < day && (linked === undefined || linked === day - DAY_MS) && day <= t0 && t1 - (day - 1) <= LIVES_DAYS * DAY_MS) t0 = day - 1;
    }
    return { t0, t1 };
  }
  /** The map's hook (HeatPane `positionsLayer`): the dots of the chosen traders, before the candles, and what the view needs asked for. */
  paintOnMap(ctx: CanvasRenderingContext2D, view: Bounds, pw: number, ph: number, dpr: number): void {
    this.layer.lit = false; this.#narrowed = false;
    if (!this.drawn) return;
    // The graphics card's program is built beside the page while the files come (gl-build.ts): asked now, it is ready by the first picture.
    this.layer.prepare();
    const want = this.#wantSpan(view);
    this.source.want(want.t0, want.t1); this.lives?.want(want.t0, want.t1); this.live?.want(view.t0, view.t1);
    this.#view = { t0: view.t0, t1: view.t1, p0: view.p0, p1: view.p1 };
    const lane = this.#lane;
    if (!this.drawnSets().length) return;
    // One bar's circles stand over the rest of their own group's, dimmed (`paintBar`, on the pointer's layer). One of the eight stands over the half
    // of the traders it is part of, dimmed the same, so moving along the eight keeps one ground under them (and one picture).
    const quiet = this.#narrowed = this.#narrow !== null;
    this.layer.paint(ctx, { view, pw, ph, palette: this.#palette, dpr, ...this.#layered, group: lane ? halfOf(lane) : this.group, quiet,
      active: this.#pick || this.#lined || quiet ? null : lane ? { from: -Infinity, to: Infinity, group: lane, ...(halfOf(lane) !== lane ? { over: true as const } : {}) } : this.#active });
  }
  /** The circles as the layer draws them: the days', drawn again only when one of them changed, and the trades' own. */
  get #layered(): Sets & { fresh: Sets | null } { const d = this.#drawn(); return { sets: d.days, version: d.same, fresh: d.fresh && { sets: [d.fresh], version: d.key } }; }
  /** The map's hook for its pointer's layer (HeatPane `positionsBar`): the circles of the bar of Market orders clicked there. */
  paintBar(ctx: CanvasRenderingContext2D, view: Bounds, pw: number, ph: number, dpr: number): void {
    const lane = this.#lane, own = this.drawn && this.#narrowed ? this.#narrow : null;
    if (lane && own) this.layer.light(ctx, { view, pw, ph, palette: this.#palette, dpr, ...this.#layered, group: lane, span: { ...this.#spanOf(own), group: lane } });
  }
  /** The circles of the bar clicked, as a span: those of the checks that cover it, and of the positions the trades told, those opened in it. */
  #spanOf(own: BarCircles): { from: number; to: number; live?: { from: number; to: number } } {
    const bar = this.circles.own, checks = own.checks && typeof own.checks === 'object' ? { from: own.checks.first, to: own.checks.last + 1 } : { from: 0, to: 0 };
    return bar ? { ...checks, live: { from: bar.from, to: bar.to } } : checks;
  }
  /**
   * The dot drawn under (`x`, `y`) of the plot, or null. Those lit, drawn over the rest, answer first (`lit`: a group's, a clicked bar's, a block's, those of the area whose lines are drawn); one
   * dimmed behind them answers as any dot at rest, after the trades' bubbles and marks smaller than it (HeatPane `#dotOver`). The map asks several times for one place: it is read once.
   */
  dotAt(x: number, y: number, view: Bounds, pw: number, ph: number, touch: boolean): PointedDot | null {
    if (!this.drawn) return null;
    // While an area's lines are drawn its circles are the ones lit, but for while a flow row has its orders lit: none is then (`paintOver`).
    const lane = this.#lane, own = this.#narrow, box = !this.#pick && !this.#hushed && this.#lined ? this.#traces : null, active = this.#pick || this.#lined ? null : this.#active, key = [this.#drawn().key, lane ?? '', this.group, own ? JSON.stringify(this.#spanOf(own)) : '', active ? `${active.from}|${active.to}|${active.side}|${active.lo}|${active.hi}` : '', box ? `${box.t0}|${box.t1}|${box.p0}|${box.p1}` : '', view.t0, view.t1, view.p0, view.p1, x, y, pw, ph, touch].join();
    if (this.#dotHeld?.key !== key) this.#dotHeld = { key, dot: this.#readDot(x, y, view, pw, ph, touch, lane, own, active, box) };
    return this.#dotHeld.dot;
  }
  #dotHeld: { key: string; dot: PointedDot | null } | null = null;
  #readDot(x: number, y: number, view: Bounds, pw: number, ph: number, touch: boolean, lane: LitGroup | null, own: BarCircles | null, active: LitSpan | null, box: TraceBox | null): PointedDot | null {
    const plot = { t0: view.t0, t1: view.t1, p0: view.p0, p1: view.p1, pw, ph };
    const find = (group: LitGroup, span: (LitSpan & { counted?: true; p0?: number; p1?: number }) | null, lit: boolean): PointedDot | null => { const hit = dotAt(this.drawnSets(), plot, group, x, y, touch ? 8 : 1, span); return hit && { ...hit, lit, gone: !!hit.dots.gone?.[hit.i]  }; };
    const span = lane ? own ? this.#spanOf(own) : { from: -Infinity, to: Infinity } : box ? { from: box.t0, to: box.t1, p0: box.p0, p1: box.p1 } : active && { ...active, counted: true as const };
    return (span ? find(lane ?? this.group, span, true) : null) ?? find(lane ? halfOf(lane) : this.group, null, false);
  }
  /**
   * The map's pointer hook (HeatPane `positionsHover`): the dot under (`x`, `y`) as its box and its line, drawn on the pointer's layer; null where
   * there is none. `moving`: the line is still running, so the layer is to be drawn again.
   */
  hover(x: number, y: number, view: Bounds, pw: number, ph: number, touch: boolean): { lines: InfoLine[]; edge: string; x: number; y: number; r: number; line: LifeRun['px']; over: boolean; moving: boolean; paint(ctx: CanvasRenderingContext2D): void } | null {
    this.#orderRun.off(); // on no bubble: the next one's line runs from its start
    if (!this.drawn) { this.#run.off(); return null; }
    const hit = this.dotAt(x, y, view, pw, ph, touch), drawn = this.#traceDrawn, box = this.#traces;
    // While an area's lines are drawn, a line under the pointer comes before a circle outside the box (quieted under the veil, behind the lines).
    if (drawn && box && !(hit && inBox(hit.dots, hit.i, box))) {
      const line = traceAt(drawn.area, drawn.full, x, y, view, pw, ph, this.#palette, touch ? 10 : 4);
      if (line) return this.#traceHover(line, x, y, view, pw, ph);
    }
    if (!hit) { this.#run.off(); return null; }
    const p = this.#palette, side = hit.dots.side[hit.i]!, ink = side > 0 ? p.bid : p.ask, life = hit.dots.life?.(hit.i) ?? null;
    const ms = this.#run.on(dotKey(hit), performance.now());
    if (life) {
      const ring = { x: hit.x, y: hit.y, r: hit.r, ink }, { run, price } = this.#follow(life, ring, view, pw, ph), end = run.px[run.px.length - 1];
      return { lines: [...lifeLines(life, { now: pageNow(), price, trader: traderOf(hit.dots, hit.i), held: this.lives?.held ?? null }), ...othersLines(hit), ...(touch && this.#opens(hit) ? [{ text: t('Tap this box for the trader\'s card.'), color: 'muted' as const }] : [])], edge: ink, x: hit.x, y: hit.y, r: hit.r, line: run.px, over: !end || end[1] >= hit.y, ...this.#veiled(this.#running(ring, run, ms, pw, ph), pw, ph) };
    }
    const at = this.priceAt(hit.dots.anchor.asOf), rests = still(), end = { x: (hit.dots.anchor.asOf - view.t0) / (view.t1 - view.t0) * pw, y: at === null ? null : (view.p1 - at) / (view.p1 - view.p0) * ph };
    return {
      lines: dotLines(hit, at), edge: ink, x: hit.x, y: hit.y, r: hit.r, line: [[hit.x, hit.y], [end.x, hit.y], [end.x, end.y ?? hit.y]], over: end.y === null || end.y >= hit.y,
      ...this.#veiled({ moving: !rests && ms < RUN_WAIT_MS + RUN_MS, paint: ctx => { paintDotRun(ctx, hit, end, runAt(ms, rests), pw, ph, p); } }, pw, ph),
    };
  }
  /** A line of the area under the pointer: that position alone, its box and its line as its circle's, the rest under a veil. */
  #traceHover(g: TraceGeom, x: number, y: number, view: Bounds, pw: number, ph: number): ReturnType<Positions['hover']> {
    const { tr } = g, ring = ringOf(tr, view, pw, ph, this.#palette), ms = this.#run.on(memberKey(tr.m.dots, tr.m.i), performance.now()), { run, price } = this.#follow(tr.life, ring, view, pw, ph), end = run.px[run.px.length - 1];
    // Its circle can lie outside the view (opened before it): the box then stands by the pointer.
    const seen = ring.x >= 0 && ring.x <= pw && ring.y >= 0 && ring.y <= ph, at = seen ? ring : { x, y, r: 4 };
    return { lines: lifeLines(tr.life, { now: pageNow(), price, trader: traderOf(tr.m.dots, tr.m.i), held: this.lives?.held ?? null }), edge: ring.ink, x: at.x, y: at.y, r: at.r, line: run.px, over: !end || end[1] >= at.y, ...this.#veiled(this.#running(ring, run, ms, pw, ph), pw, ph) };
  }
  /** While an area's lines are drawn, one pointed at stands over a veil that quiets the rest. */
  #veiled(r: Pick<Pointed, 'moving' | 'paint'>, pw: number, ph: number): Pick<Pointed, 'moving' | 'paint'> {
    if (!this.#traceDrawn) return r;
    return { moving: r.moving, paint: ctx => { ctx.save(); ctx.globalAlpha = 0.6; ctx.fillStyle = this.#palette.bg; ctx.fillRect(0, 0, pw, ph); ctx.restore(); r.paint(ctx); } };
  }
  /** A position's line from its circle `ring`: to where it closed, else to now (or, known only to an earlier moment, to that), and the price there. */
  #follow(life: Life, ring: Ringed, view: Bounds, pw: number, ph: number): { run: LifeRun; price: number | null } {
    const now = pageNow(), stale = isStale(life, now), mark = this.env.price?.() ?? 0, shut = closedAt(life), price = life.end ? life.end.price ?? (shut === null ? null : this.priceThen(shut)) : stale ? this.priceThen(life.asOf) : mark > 0 ? mark : null;
    const xOf = (t: number): number => (t - view.t0) / (view.t1 - view.t0) * pw, yOf = (at: number): number => (view.p1 - at) / (view.p1 - view.p0) * ph;
    return { run: lifeRun(lifePath(life, { t: stale ? life.asOf : now, price, now: !stale }), ring, xOf, yOf, pw, ph), price };
  }
  #running(ring: Ringed, run: LifeRun, ms: number, pw: number, ph: number): Pick<Pointed, 'moving' | 'paint'> {
    const rests = still();
    return { moving: !rests && ms < RUN_WAIT_MS + run.ms, paint: ctx => { paintLifeRun(ctx, ring, run, runAt(ms, rests, run.ms), pw, ph, this.#palette, t('added'), this.env.bubbles?.()); } };
  }

  readonly #orderRun = new DotRun();
  /** Whether something is known of a trade, or about to be: its bubble then answers the pointer before the circles behind it (HeatPane `bubbleKnown`). */
  knows(print: Print): boolean { return this.drawn && print.id === HYPERLIQUID && this.live !== null && (this.live.labelOf(print) !== null || this.live.waits(print)); }
  /** Whether the map draws the circle of a position of `who` worth `usd`: of the group shown or named in the pane, and not smaller than the smallest shown. */
  #draws(who: { group: number; band: number; account: number }, usd: number): boolean {
    return usd >= this.prefs.value.minUsd && whoShown(this.#lane ?? this.group, who);
  }
  /**
   * The map's hook for a trade's bubble under the pointer (HeatPane `bubbleTold`), `r` its radius at (`x`, `y`): what the order is known to have done and the line of
   * the position it opened or closed; `'soon'` for one whose label is on its way; a number for one of so many traders at once; null for a trade nothing is known of (its box stays as it is).
   * One that opened a position speaks for it: until a check has found it by what the order did, from then on (or once it has closed) by the position's own box.
   */
  bubble(print: Print, x: number, y: number, r: number, view: Bounds, pw: number, ph: number): Pointed | 'soon' | number | null {
    if (!this.drawn || !this.live || print.id !== HYPERLIQUID) return null;
    this.#run.off(); // on no circle: the next one's line runs from its start
    const order = this.live.labelOf(print);
    if (!order) return this.live.waits(print) ? 'soon' : null;
    if (order.did === 'several') return order.traders;
    const held = this.#drawn(), position = order.position ? this.live.positionOf(order.position) : null, now = pageNow(), own = order.did === 'opened' || order.did === 'turned';
    const plain = (circle: boolean, unchecked = false): InfoLine[] => orderLines(order, { now, unchecked, circle, venue: print.id });
    if (!position) return { lines: plain(false), moving: false, paint: () => {} };
    const life = this.#lifeOf(position, held.later), worth = lifeWorth(life), who = this.#whose(position), shown = this.#draws(who, worth), p = this.#palette;
    // A line runs from a circle: from the bubble where this order opened the position, else from the position's own, where that is drawn (or round the bubble that opened it, where that stands over it).
    if (!(own || shown)) return { lines: plain(false), moving: false, paint: () => {} };
    const ink = position.long ? p.bid : p.ask, ring = own ? { x, y, r: r + RING_PX, ink } : { x: (position.t - view.t0) / (view.t1 - view.t0) * pw, y: (view.p1 - position.price) / (view.p1 - view.p0) * ph, r: dotRadius(worth), ink };
    if (!own) for (const b of this.env.bubbles?.() ?? []) if (b.print?.t === position.t && b.print.id === print.id && Math.abs(b.y - ring.y) < b.r) ring.r = Math.max(ring.r, b.r + RING_PX);
    const { run, price } = this.#follow(life, ring, view, pw, ph), end = run.px[run.px.length - 1], shut = life.end && life.end.from === life.end.to ? life.end.to : null;
    const whole = own && (held.confirmed.has(position.id) || life.end !== null || isStale(life, now) || now - position.t > FOUND_WITHIN_MS);
    return {
      lines: whole ? lifeLines(life, { now, price, trader: traderWords(who.group, who.band), held: this.lives?.held ?? null }) : plain(shown && shut !== null && Math.abs(shut - order.t) < 1_000, own),
      ...(run.px.length > 1 ? { line: run.px, over: !end || end[1] >= y } : {}), ...this.#veiled(this.#running(ring, run, this.#orderRun.on(`${order.t}|${order.side}|${order.usd}`, performance.now()), pw, ph), pw, ph),
    };
  }
  /** A position read from the trades as it went on: as they tell it, or where the checks know of a later moment (`later`), as those do since. */
  #lifeOf(p: LivePosition, later: DrawnCircles['later'], priceAt = this.priceAt): Life {
    const live = this.live!, now = live.positionOf(p.id) ?? p, check = later.get(p.id), life = check?.dots.life?.(check.i);
    if (!check) return live.lifeOf(now);
    const known = now.until || live.knownTo(now);
    return life ? carriedOn(now, life, known) : seenLast(now, check.dots, check.i, priceAt(check.dots.anchor.asOf), known);
  }
  /** The colour a trade's bubble is ringed in: one that opened a position still open, whose circle the map draws; else null. */
  ringOf(print: Print): string | null { return this.rings()?.(print) ?? null; }
  /** The same for all the bubbles of one drawing, or null where none has a ring: whether circles are drawn at all reads the pass, which is asked once a drawing, not once a bubble. */
  rings(): ((print: Print) => string | null) | null {
    const live = this.live;
    if (!live || !this.drawn) return null;
    const { later } = this.#drawn(), now = pageNow();
    return print => {
      const order = print.id === HYPERLIQUID ? live.labelOf(print) : null, p = order?.position && (order.did === 'opened' || order.did === 'turned') ? live.positionOf(order.position) : null;
      const life = p && this.#lifeOf(p, later);
      return !life || life.end || isStale(life, now) || !this.#draws(this.#whose(p), lifeWorth(life)) ? null : p.long ? this.#palette.bid : this.#palette.ask;
    };
  }
  /**
   * The map's other hook (HeatPane `positionsOver`): what the Range panel lights and the averages it draws, over everything else on the plot,
   * and the strip of the group chosen in the Groups pop-up.
   */
  paintOver(ctx: CanvasRenderingContext2D, view: Bounds, pw: number, ph: number, dpr: number, foot = ph): void {
    if (this.#strip) paintGroupStrip(ctx, this.#strip, view, pw, foot, this.#palette);
    this.#traceDrawn = null;
    if (!this.drawn) return;
    const area = this.#traces ? this.traces() : null, held = this.#tracesHeld;
    if (area?.traces.length && held) {
      // The box's circles lit over a light veil, then their lines. While the Range panel lights some of its own, its veil is the one laid (one lit
      // picture a frame, and the lines quiet under it). While a flow row has its orders lit, the same light veil lies over the lines, none of the circles lit.
      const p = this.#palette;
      const quiet = this.#hushed && !this.#pick, veil = (key: string, items: readonly Member[]): void => { this.layer.spot(ctx, { view, pw, ph, palette: p, dpr, sets: this.drawnSets(), pick: { key, items, span: this.#traces!, back: 0, veil: TRACE_VEIL } }); };
      if (!this.#pick && !quiet) veil(`traces|${held.key}`, held.members);
      const full = paintTraces(ctx, area, { view, pw, ph, palette: p, now: area.at, mark: area.sum.mark, added: area.traces.length <= 3 ? t('added') : '', open: openWords(area.sum, inCoins()), bubbles: this.env.bubbles?.(), live: this.env.live?.() ?? null, box: this.#traces });
      if (quiet) veil('traces|quiet', []);
      this.#traceDrawn = { area, full };
    }
    if (this.#pick || this.#averages) {
      const { fresh } = this.#drawn(), sets = this.#pick ? (fresh ? [...this.sets(), fresh] : this.sets()) : this.drawnSets();
      if (sets.length && this.#pick) this.layer.spot(ctx, { view, pw, ph, palette: this.#palette, dpr, sets, pick: this.#pick });
      if (sets.length && this.#averages) paintAverages(ctx, this.#averages, view, pw, ph, this.#palette);
    }
    this.#paintFavourites(ctx, view, pw, ph);
    this.#paintTrader(ctx, view, pw, ph, dpr);
  }
}
