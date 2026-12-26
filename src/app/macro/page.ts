import { t, tn } from '../i18n.ts';
import { el, setHidden } from '../dom.ts';
import { paletteOf, type Palette } from '../theme.ts';
import { candleInk } from '../candle-colours.ts';
import { compactBar, isHandset } from '../device.ts';
import { closeMenus, openMenu, type MenuItem } from '../menu.ts';
import { closePanel, openPanel, rangeRow, segmented, switchRow, type Panel } from '../ui.ts';
import { dismissToast, toast } from '../toast.ts';
import type { Store } from '../store.ts';
import type { BatchInk, CandleKind } from '../candle-paint.ts';
import { DAY, dayAt, emptyDays, firstDays, type Days } from './candles.ts';
import { GHOST, MacroChart, type Bubble, type ChartLine, type ChartStrip, type Dye, type Region } from './chart.ts';
import type { Drawing } from '../draw/model.ts';
import { MacroBar, lampOf, opensOn, type SpanChoice } from './bar.ts';
import type { GaugeLook, Reading } from './meter.ts';
import { Moves, samePlaces, withMultiple, type Moved } from './pull.ts';
import { Legend, StripTools, type LegendLine } from './legend.ts';
import { INDICATORS, WOKE_SERIES, hasFor, indicator, inksOf, leansOf, sinceDay, wokeBy, type Indicator, type Input, type Made, type Pair } from './catalog.ts';
import { onDays, type ChainSeries, type CostMap, type PriceFile } from './data.ts';
import { costOf, loadChain, loadCost, loadPrices, newerChain, newerDays, originsOf } from './load.ts';
import { knownDay, lastOf, standing, times } from './math.ts';
import { turnSizes, turnsOf, type Turn } from './turns.ts';
import { daysAbove, restOf } from './record.ts';
import { coinsText, dayWords, isoDay, multipleText } from './dates.ts';
import { MOST_ON, MOST_PINS, MacroStore, isMacroCoin, type MacroCoin, type MacroSettings } from './state.ts';
import { Cards } from './cards.ts';
import { Replay } from './replay.ts';
import { FoldChart } from './fold-chart.ts';
import { Survived } from './survived.ts';
import { openMyData } from '../backup-panel.ts';
import type { StudioView } from '../look-view.ts';
import { MacroStudio } from './studio.ts';
import { HereCard } from './here-card.ts';
import { StreakCard } from './streak-card.ts';
import { COMPASS, CompassView } from './compass-view.ts';
import type { DailyFiles } from './compass-source.ts';
import { CompassKey } from './compass-key.ts';
import { openCompass } from './compass-card.ts';
import { HORIZON, HorizonView, type Members } from './horizon-view.ts';
import { HorizonKey } from './horizon-key.ts';
import { openHorizon } from './horizon-card.ts';
import { ALL_SIGNALS, TOGETHER, edgesOn, together, type AllOn, type Together } from './together.ts';
import { AllKey } from './together-key.ts';
import { openAll } from './together-card.ts';
import { AllStrip } from './together-strip.ts';
import { AheadView } from './ahead-view.ts';
import type { Grounds } from './ahead.ts';
import { heatInks, inkOf, placeOver } from './together-map.ts';
import { MacroDraw } from './draw.ts';
import { pressed } from './keys.ts';
import { TourDoor } from './tour/door.ts';
import { CourseDoor } from './course/door.ts';
import { macroShot } from './shot.ts';
import { plusKey } from '../plus/button.ts';
import { plusPlaced } from '../plus/config.ts';
import { takePicture } from '../screenshot/button.ts';
import type { ShotView } from '../screenshot/targets.ts';
import { sharpens } from '../pixel-ratio.ts';

/** What the Macro view needs of the page around it. */
export interface MacroDeps {
  readonly store: Store;
  /** The coin of the live view, and going back to that view (to another coin where the one shown here is another). */
  coin(): string; leave(coin: string): void;
  /** The switch between the views, made for this bar. */
  knob(): HTMLElement;
  /** Open the page's guide at this view's part of it, or at one of its chapters. */
  guide(section?: string): void;
  /** Open the page's Design Studio. */
  appearance(): void;
  /** Where the files made of Bitcoin's daily closes lie. */
  readonly daily: DailyFiles;
  /** What a membership opens here; null on a page that offers none. */
  readonly members: Members | null;
  /** Whether this view's tour may start by itself the first time the view is opened. */
  readonly tours: boolean;
  /** A bar has come or gone at once: the glass drawn over it is to follow with the next frame. */
  barsMoved(): void;
}
/** A source as a price file names it, in the reader's language: an exchange's name stays, the two that say something are translated. */
const sourceName = (name: string): string => name === 'On-chain estimate' ? t('On-chain estimate') : name === 'Binance, BTC pair' ? t('Binance (BTC pair)') : name;
/** An indicator made for the days on the chart: its lines and reading, where each day's reading stood, and the day it was published. */
export interface Ready { readonly i: Indicator; readonly made: Made; readonly place: Float64Array; readonly since: number }

/**
 * The Macro view: the whole history of a coin with what is known beside it. It owns the data (price files, on-chain series, the coins' cost) and
 * what is computed from them, and hands the chart what to draw; the bar, the legend and the cards read from it. Everything on it can be cut at
 * any day of the past (`asOf`): since every figure is made from its own day and those before it, cutting is all it takes.
 */
export class MacroPage {
  readonly root = el('section', { class: 'macro', hidden: true, ariaLabel: t('Macro view') });
  readonly settings = new MacroStore(undefined, compactBar());
  readonly tour: TourDoor; readonly course: CourseDoor;
  readonly chart: MacroChart; readonly bar: MacroBar;
  readonly #legend: Legend; readonly #stripTools: StripTools; readonly #cards: Cards; readonly #replay: Replay; readonly #fold: FoldChart; readonly #survived: Survived; readonly #here: HereCard; readonly drawing: MacroDraw; readonly compass: CompassView; readonly horizon: HorizonView; readonly ahead: AheadView; readonly #compassKey: CompassKey; readonly #allKey: AllKey; readonly #allStrip = new AllStrip(this);
  readonly #stage = el('div', { class: 'mc-stage' });
  #coin: MacroCoin = 'BTC'; #file: PriceFile | null = null; #days: Days = emptyDays(); #cut: Days = emptyDays();
  #chain = new Map<string, ChainSeries>(); #aligned = new Map<string, Float64Array>(); #asked = new Set<string>();
  /** The indicators worked out for the days as they are, and as they were before the last change: those stand in until the new ones are made. */
  #ready = new Map<string, Ready>(); #before = new Map<string, Ready>(); #cost: CostMap | null = null; #turns: Turn[] = []; #bubbles: Bubble[] = [];
  #asOf: number | null = null; #pointed = -1; #timer = 0; #shown = false; #palette: Palette;
  #knob: HTMLElement | null = null; #plusKey: HTMLElement | null = null;
  /** Whether a coin was chosen here: the live view follows it then, and stays as it was otherwise. */
  #picked = false;
  #lineOwner = new Map<string, string>();

  constructor(private deps: MacroDeps) {
    this.#palette = paletteOf(deps.store.state.theme);
    this.chart = new MacroChart({ palette: () => this.#palette, candles: () => this.#candles(), title: () => `${this.#coin}/USD`, paintDrawings: (ctx, pr) => this.drawing.paint(ctx, pr), paintEditing: (ctx, pr) => this.drawing.paintOver(ctx, pr) });
    const chart = this.chart; this.tour = new TourDoor(this, { offered: deps.tours, guide: section => deps.guide(section), hint: () => this.bar.hintTour() }); this.course = new CourseDoor(this);
    this.#cards = new Cards(this);
    this.#replay = new Replay(this); this.#fold = new FoldChart(this); this.#survived = new Survived(this); this.#here = new HereCard(this); this.drawing = new MacroDraw(this);
    const compass = this.compass = new CompassView(this, deps.daily), key = this.#compassKey = new CompassKey(compass, () => this.#palette, () => this.look, at => this.about(COMPASS, at)); this.horizon = new HorizonView(this, deps.members); this.ahead = chart.guest = new AheadView(this, compass, this.#allStrip, this.horizon); compass.tell(() => key.turn());
    const { horizon } = this, far = new HorizonKey(horizon, () => this.look, at => this.about(HORIZON, at)); horizon.tell(() => far.turn());
    const all = this.#allKey = new AllKey({ look: () => this.look, on: back => this.allOn(back), ahead: () => this.ahead.all, drawn: () => this.settings.state.on.includes(TOGETHER), toggle: () => this.setOn(TOGETHER, !this.settings.state.on.includes(TOGETHER)), about: at => this.about(TOGETHER, at), dayWords: day => dayWords(this.#days.from + day * DAY) }); this.ahead.tell(() => all.turn());
    this.#legend = new Legend(chart, {
      coin: () => this.#coin, title: () => this.#coin, about: (at, id) => this.about(id, at), remove: id => id === COMPASS ? compass.set({ line: false }) : this.settings.set({ on: this.settings.state.on.filter(x => x !== id) }),
      measure: id => this.measure(this.settings.state.measure === id ? '' : id), multiple: (at, id) => this.#multipleMenu(at, id), measuring: () => this.settings.state.measure, home: id => this.sendHome(id), reset: () => this.reset(), light: id => { chart.lit = id ? chart.lines.filter(l => !l.ghost && this.#lineOwner.get(l.id) === id).map(l => l.id) : []; chart.invalidateOver(); }, sources: short => this.#sources(short),
      asOf: () => this.#asOf === null ? null : dayWords(this.#days.from + this.#asOf * DAY), horizon: () => this.horizon.on, folds: () => { this.#say(); this.#place(); chart.invalidate(); },
    });
    this.#stripTools = new StripTools(chart, { about: (at, id) => this.about(id, at), remove: id => id === COMPASS ? compass.set({ on: false }) : this.settings.set({ on: this.settings.state.on.filter(x => x !== id) }), tall: id => this.#tall(id, null, true), isTall: id => id in chart.tall,
      dyes: id => id === TOGETHER, dyed: () => this.settings.state.dyed, dye: () => this.settings.set({ dyed: !this.settings.state.dyed }) });
    chart.onTall = (id, share, done) => this.#tall(id, share, done);
    this.bar = new MacroBar({
      state: () => this.settings.state, set: patch => this.settings.set(patch), palette: () => this.#palette, coin: () => this.#coin, setCoin: c => { this.#picked = true; void this.setCoin(c); }, knob: () => this.#knob ??= deps.knob(),
      span: to => this.span(to), spanNow: () => this.spanNow(), reading: (id, back) => this.reading(id, back), look: () => this.look, dayWords: () => dayWords(this.#days.from + this.day * DAY), hover: (id, at) => this.#cards.hover(id, at), sayAll: (lines, at) => this.#cards.sayAll(lines, at), open: (id, at) => this.#cards.open(id, at), catalogue: at => this.#cards.catalogue(at),
      toggleReplay: () => this.#replay.toggle(), replaying: () => this.#replay.on, foldMenu: at => this.#fold.menu(at), valueFold: () => this.#fold.values !== null, costMenu: at => this.#costMenu(at), marksMenu: at => this.#marksMenu(at), magnetMenu: at => this.drawing.magnetMenu(at),
      toggleDraw: () => this.drawing.toggle(), drawing: () => this.drawing.out, myData: at => openMyData(at), guide: () => this.deps.guide(), course: () => { void this.course.take(); }, shoot: () => this.shoot(), plus: () => plusPlaced() ? this.#plusKey ??= plusKey() : null, appearance: () => this.deps.appearance(), compass: () => compass.offered ? key.button : null, turnCompass: () => key.turn(), compassCard: at => this.about(COMPASS, at),
      horizon: () => horizon.offered ? far : null, all: () => this.#coin === 'BTC' ? all.button : null, turnAll: () => { all.turn(); for (const f of this.#told) f(); },
    });
    this.#shot = macroShot({ chart, folded: () => this.folded ? this.#fold.root : null, course: () => this.course.run?.panel.root ?? null, note: this.#legend.note, said: () => {
      const last = this.#cut.n - 1; if (last < 0 || !this.#sources(true)) return [];
      const head = `${this.#coin} · ${dayWords(this.#cut.from + last * DAY)}`; return [`${head} · ${this.#sources(false)}`, `${head} · ${this.#sources(true)}`];
    } });
    // The bar's lamps are drawn as sharp as the chart in a picture of the page.
    sharpens({ resize: () => { /* drawn in the size asked for */ }, paint: () => { if (this.#shown) this.bar.lampsAgain(); } });
    chart.root.append(this.#legend.root, this.#stripTools.root, this.#replay.root, this.#survived.root);
    this.#stage.append(this.drawing.rail, chart.root, this.#fold.root); this.root.append(this.bar.root, this.#stage, this.drawing.root);
    chart.onPoint = day => { this.#pointed = day; this.bar.needles(); this.#say(); };
    chart.onView = () => { this.bar.spans(); this.#place(); this.#say(); };
    chart.onPull = (key, by, done) => this.#pull(key, by, done); chart.onHome = key => { const id = this.#lineOwner.get(key); window.clearTimeout(this.#opening); closePanel(); if (id) this.sendHome(id); };
    chart.onBand = (lo, hi, done) => this.#survived.band(lo, hi, done);
    chart.onPrice = (p, y) => { this.#here.point(p, y); compass.suppose(p); };
    const streaks = new StreakCard(chart.over); chart.onAsk = q => streaks.show(q);
    chart.onClick = (x, y, region) => { void this.#click(x, y, region); };
    window.addEventListener('keydown', e => { if (this.#shown && pressed(this, e)) e.preventDefault(); });
    this.settings.subscribe((_, changed) => this.#changed(changed));
    deps.store.subscribe((state, changed) => { if (!changed.has('theme') && !changed.has('candleColors') && !changed.has('chartType') && !changed.has('look')) return; this.#palette = paletteOf(state.theme); if (this.#shown) this.refresh(); });
  }

  // ---- for its parts ---------------------------------------------------------------------------------------------------------------

  get coin(): MacroCoin { return this.#coin; }
  get palette(): Palette { return this.#palette; }
  /** The days on the chart: all of them, or those up to the day it is cut at. */
  get days(): Days { return this.#cut; }
  get allDays(): Days { return this.#days; }
  get cost(): CostMap | null { return this.#cost; }
  get turns(): readonly Turn[] { return this.#turns; }
  get asOf(): number | null { return this.#asOf; }
  get replaying(): boolean { return this.#replay.on; }
  /** The turns of at least a size, kept until the days change: the drawing tools and the magnet read finer ones than the chart names. */
  turnsFrom(least: number): readonly Turn[] { let q = this.#finer.get(least); if (!q) this.#finer.set(least, q = turnsOf(this.#cut, least, this.#sizes ??= turnSizes(this.#cut))); return q; }
  #sizes: ReturnType<typeof turnSizes> | null = null; readonly #finer = new Map<number, Turn[]>();
  get file(): PriceFile | null { return this.#file; }
  /** Whether the days since the history was packed have been asked for and are in. */
  get fresh(): boolean { return this.#fresh; }
  #fresh = false;
  /** How many indicators are worked out, and whether all those in the bar are. */
  get known(): number { return this.#ready.size; }
  get pinsKnown(): boolean { return this.settings.state.pins.every(id => { const i = indicator(id); return !i || !hasFor(i, this.#coin) || this.#ready.has(id); }) && (this.#coin !== 'BTC' || this.settings.state.holders === 'off' || this.#cost !== null); }
  /** The day the needles stand on. */
  get day(): number { return this.#pointed >= 0 ? Math.min(this.#pointed, this.#cut.n - 1) : this.#cut.n - 1; }
  ready(id: string): Ready | null { return id === COMPASS ? this.compass.line : this.#ready.get(id) ?? (id === TOGETHER ? this.#before.get(id) : null) ?? null; }
  /** All that is drawn over the price or under it: the indicators in the order they were asked for, and the Compass's balance line. */
  get #drawn(): readonly string[] { return this.compass.line ? [...this.settings.state.on, COMPASS] : this.settings.state.on; }
  /** Told when another day is shown or a reading may have changed: what stays open beside the chart and follows it. */
  tell(f: () => void): () => void { this.#told.add(f); return () => { this.#told.delete(f); }; }
  readonly #told = new Set<() => void>();
  /** Where a word of the page's own stands in the legend (legend.ts `guest`). */
  get guestLine(): HTMLElement { return this.#legend.guest; }
  /** Horizon's row in it. */
  get horizonLine(): HTMLElement { return this.#legend.horizon; }
  /** The Compass's card over Bitcoin's days, from a message that was pressed (away/) or from what Plus opened. */
  async openCompass(): Promise<void> { if (this.#coin !== 'BTC') await this.setCoin('BTC'); this.about(COMPASS, this.#compassKey.button); }
  /** What a membership opens here, and how one asks what that is. */
  get members(): Members | null { return this.deps.members; }
  /** The card of an indicator, of the Compass, or of all signals together. */
  about(id: string, at: HTMLElement): void { if (id === TOGETHER) openAll(this, at); else if (id === HORIZON) openHorizon(this.horizon, this, at); else if (id === COMPASS) openCompass(this.compass, this, at); else this.#cards.open(id, at); }
  #inks = new Map<string, Pair>();
  colorOf(i: Indicator): string { return (this.#inks.get(i.id) ?? i.color)[this.#palette.dark ? 1 : 0]; }
  /** The multiple a line is drawn at: the one set by hand, the one through today's price where that is how it is shown, or its own. */
  by(id: string): number {
    return this.settings.state.by[id] || this.home(id);
  }
  /** The one it has by itself. */
  home(id: string): number { const r = this.ready(id); return r?.i.through ? lastOf(r.made.read, this.#cut.n - 1)?.v ?? 1 : 1; }
  reading(id: string, back = 0): Reading | null { return this.readingAt(id, this.day - back); }
  readingAt(id: string, at: number): Reading {
    const r = this.#ready.get(id) ?? this.#before.get(id); if (!r) return { place: NaN, early: false, ready: false };
    // Of the newest days the last figure known is read, and it is read on that day.
    return { place: r.place[knownDay(r.made.read, at)] ?? NaN, early: r.since > 0 && at < r.since, ready: true };
  }
  /** All the signals together on the day shown, or some days before it; null until all of them are worked out, and on days before the last of the four families has a year behind it. */
  allOn(back = 0): AllOn | null {
    const r = this.ready(TOGETHER), q = this.#votes; if (!r || !q || this.#coin !== 'BTC') return null; const at = this.day - back, day = knownDay(q.read, at), read = q.read[day]; if (read === undefined || !Number.isFinite(read)) return null;
    if (!back && (this.#ends?.of !== q || this.#ends.day !== day)) this.#ends = { of: q, day, ends: edgesOn(q.read, day) };
    return { day, read, place: q.place[day]!, votes: q.votes.map(v => v[day]!), early: at < r.since, ends: back ? null : this.#ends!.ends };
  }
  /** An indicator worked out for the days as they are, or as it was before the last change; and its places, turned round nowhere. */
  held(id: string): Ready | null { return this.ready(id) ?? this.#before.get(id) ?? null; }
  placeOf(id: string): Float64Array | null { return this.held(id)?.place ?? null; }
  /** The tour's hand on a row of the strip of all signals ('' lets go), and how far down the chart that row is. */
  lead(id: string): void { this.#allStrip.lead(id); }
  rowOf(id: string): number | null { return this.#allStrip.rowAt(id); }
  /** Have the price drawn in the colours of a signal, or of all of them, while it is pointed at; '' for how it is drawn by itself. */
  wear(id: string): void { if (id === this.#worn) return; this.#worn = id; this.chart.dye = this.#dyeNow(); this.chart.invalidate(); }
  #worn = '';
  #dyeNow(p = this.#palette): Dye | null {
    const id = this.#worn || (this.settings.state.dyed && this.settings.state.on.includes(TOGETHER) ? TOGETHER : ''), all = id === TOGETHER; if (!id || this.#coin !== 'BTC') return null;
    const whole = all ? this.#votes?.read : this.placeOf(id); if (!whole) return null; const place = whole.subarray(0, this.#cut.n), turned = !all && leansOf(id) < 0, inks = heatInks(p); return { over: (a, b) => placeOver(place, turned, a, b), ink: q => inkOf(q, inks) };
  }
  #ends: { of: Together; day: number; ends: AllOn['ends'] } | null = null; #votes: Together | null = null;
  get votes(): Together | null { return this.#votes; }
  /** Whether the strip of all signals is drawn; `mapped`: with its readings here, so that a price to come can be asked of it. */
  get maps(): boolean { return this.#coin === 'BTC' && this.settings.state.on.includes(TOGETHER); }
  get mapped(): boolean { return this.maps && this.ready(TOGETHER) !== null; }
  /** All the signals are worked out from, up to today; `of` changes with everything but the last price. */
  grounds(): Grounds & { readonly of: string } { const x = this.#input(); return { of: `${this.#days.n}|${this.#grown}`, days: this.#days, chain: id => x.chain(id), read: id => this.held(id)?.made.read ?? null, cost: this.#cost }; }
  #grown = 0;
  /** All the signals in one, once each of them is worked out for the days as they are; until then as it was before the last change. */
  #combine(): Ready | null {
    const held = this.#ready.get(TOGETHER); if (held) return held; if (this.#coin !== 'BTC' || !this.#days.n) return null;
    const q = together(this.#days.n, id => this.#ready.get(id)?.place); if (!q) return this.ready(TOGETHER);
    this.#votes = q; const ready: Ready = { i: ALL_SIGNALS, made: { lines: [], read: q.read }, place: q.place, since: sinceDay(ALL_SIGNALS, this.#days) }; this.#ready.set(TOGETHER, ready); return ready;
  }

  /** How the gauges look: as set, or as they are being tried (null: no longer). */
  get look(): GaugeLook { return this.#tried ?? this.settings.state.gauge; }
  #tried: GaugeLook | null = null;
  tryLook(look: GaugeLook | null): void { this.#tried = look; this.#dress(); }
  #dress(): void { this.bar.sync(); this.#cards.dress(); }
  /** This view's part of the page's Design Studio, for one time it opens. */
  studio(): StudioView { return new MacroStudio(this); }

  /** How many of the indicators known on a day say the price stands high, how many low, as the lamps show it. */
  tally(day: number): { high: number; low: number; of: number } {
    let high = 0, low = 0, of = 0; for (const i of offered(this.#coin)) { const l = lampOf(i, this.readingAt(i.id, day)); if (l === 'none') continue; of++; if (l === 'high') high++; else if (l === 'low') low++; } return { high, low, of };
  }

  // ---- showing and hiding ----------------------------------------------------------------------------------------------------------

  get shown(): boolean { return this.#shown; }
  /** Where a strip, or Horizon's days to come, are on the screen; null while they are not. */
  boxOf(id: string): { left: number; top: number; width: number; height: number } | null {
    const { chart, days } = this, at = chart.root.getBoundingClientRect(), i = chart.strips.findIndex(s => s.id === id); if (i >= 0) return { left: at.left, top: at.top + chart.stripTop(i), width: chart.width, height: chart.stripTall(i) };
    if (id !== 'horizon' || !this.horizon.drawn || !days.n) return null; const from = Math.max(0, chart.view.xOf(days.from + days.n * DAY, chart.plotW)); return { left: at.left + from, top: at.top, width: chart.plotW - from, height: chart.plotH };
  }
  /** Whether the history is folded: there is no one stretch of time on the screen to go back to then. */
  get folded(): boolean { return this.#fold.by !== ''; }
  /** Show it: resolves once there is a history on the chart. */
  async show(): Promise<void> {
    if (this.#shown) return;
    this.#shown = true; setHidden(this.root, false); this.#palette = paletteOf(this.deps.store.state.theme);
    const coin = this.deps.coin(); this.chart.resize(); this.bar.sync(); this.bar.fit();
    window.clearInterval(this.#timer); this.#timer = window.setInterval(() => { if (!document.hidden) void this.#freshen(); }, 60_000);
    window.setTimeout(() => { if (this.#shown) this.course.ahead(); }, 4000);
    this.#picked = false; await this.setCoin(isMacroCoin(coin) ? coin : 'BTC');
    if (!isMacroCoin(coin)) toast(t('{coin} has no long price history here yet, so Bitcoin is shown.', { coin }), { ms: 6000 });
  }
  barsMoved(): void { this.deps.barsMoved(); }
  /** Let go of what is open over the chart, before the live view comes back. */
  quiet(): void { window.clearTimeout(this.#opening); this.#cards.close(); this.compass.quiet(); this.ahead.quiet(); this.horizon.quiet(); this.#allStrip.quiet(); this.drawing.quiet(); closeMenus(); closePanel(); }
  hide(): void { this.tour.stop(); this.course.stop(false); this.#shown = false; this.chart.letGo(); this.#cards.close(); this.compass.quiet(); this.ahead.quiet(); this.horizon.quiet(); this.#allStrip.quiet(); this.drawing.hide(); this.#replay.stop(); setHidden(this.root, true); window.clearInterval(this.#timer); }

  async setCoin(coin: MacroCoin): Promise<void> {
    const same = coin === this.#coin && this.#days.n > 0; if (!same && this.#days.n) { this.tour.stop(); this.course.stop(false); } this.#coin = coin;
    if (same) { this.refresh(); this.#want(); return; }
    this.#file = null; this.#ready.clear(); this.#before.clear(); this.#aligned.clear(); this.#asOf = null; this.#pointed = -1; this.#days = this.#cut = emptyDays(); this.#turns = []; this.#sizes = null; this.#finer.clear(); this.#bubbles = []; this.chart.arcs = null; this.#survived.clear();
    this.bar.sync(); this.refresh();
    const file = await loadPrices(coin); if (this.#coin !== coin) return;
    if (!file) { toast(t('The price history of {coin} could not be loaded.', { coin })); return; }
    this.#file = file; this.chart.decimals = file.decimals; this.#fresh = false; this.#setDays(file.days);
    this.begin(0);
    this.#want(); this.#restLater(1800);
    void newerDays(coin, file.days).then(newer => { if (this.#coin === coin) { this.#fresh = true; this.#setDays(newer); } });
  }
  /** The newest days once a minute, and the on-chain figures of the day under way once an hour. */
  async #freshen(): Promise<void> {
    this.compass.want(); this.horizon.want(); const coin = this.#coin, held = this.#days; if (!held.n) return;
    const newer = await newerDays(coin, held); if (this.#coin === coin && newer !== held) this.#setDays(newer);
  }

  #setDays(days: Days): void {
    const grown = this.#days.n && days.n !== this.#days.n; this.#days = days; this.#forget();
    if (grown && this.#asOf !== null && this.#asOf >= days.n) this.#asOf = null;
    this.#cutAt(this.#asOf); void this.#today();
  }
  /** Cut everything at a day of the past, or show all of it again (null). */
  setAsOf(day: number | null): void { const to = day === null || day >= this.#days.n - 1 ? null : Math.max(60, day); if (to === this.#asOf) return; this.#asOf = to; this.#pointed = -1; this.#cutAt(to); }
  #cutAt(day: number | null): void {
    this.#cut = day === null ? this.#days : firstDays(this.#days, day + 1);
    this.#sizes = turnSizes(this.#cut); this.#finer.clear(); this.#turns = turnsOf(this.#cut, 0.16, this.#sizes); this.#makeBubbles(); this.refresh();
  }

  // ---- on-chain --------------------------------------------------------------------------------------------------------------------

  /** Ask for the series the drawn and pinned indicators need, the drawn ones first; each is worked out as soon as its own are here. */
  #want(more: readonly string[] = [], quiet = false): void {
    if (this.#coin !== 'BTC') { this.refresh(); return; }
    const s = this.settings.state, ids = [...more, ...s.on, ...s.pins], names = new Set<string>(); for (const id of ids) for (const c of (id === TOGETHER ? ALL_SIGNALS : indicator(id))?.chain ?? []) names.add(c);
    if (s.woke) for (const c of WOKE_SERIES) names.add(c);
    const fresh = [...names].filter(c => !this.#asked.has(c)); for (const c of fresh) this.#asked.add(c);
    if (s.holders !== 'off' && !this.#cost) void loadCost('cost').then(c => { if (c && !this.#cost) { this.#cost = c; this.#grown++; this.refresh(); void this.#today(); } });
    if (!fresh.length) return;
    void Promise.all(fresh.map(async c => { const got = await loadChain(c); if (got) { this.#chain.set(c, got); if (!quiet) this.#later(); } else this.#asked.delete(c); })).then(async () => {
      // What did not come is asked for again, a few times.
      if (fresh.some(c => !this.#chain.has(c)) && this.#again-- > 0) window.setTimeout(() => { if (this.#shown) this.#want(more, quiet); }, 6000);
      const held = fresh.flatMap(c => { const q = this.#chain.get(c); return q ? [q] : []; }); if (quiet) this.#restLater(0);
      for (const q of await newerChain(held)) this.#chain.set(q.id, q); this.#grown++;
      this.#forget(new Set(fresh)); if (quiet) return;
      this.#makeBubbles(); this.refresh();
    });
  }
  /** What was worked out no longer holds: a day came, or these series did. The indicators on the chart and in the bar are made again at once, the others in the quiet. */
  #forget(series?: ReadonlySet<string>): void {
    for (const [id, r] of this.#ready) if (!series || r.i.chain.some(c => series.has(c))) { this.#before.set(id, r); this.#ready.delete(id); }
    if (series) for (const id of series) this.#aligned.delete(id); else this.#aligned.clear(); this.#restLater(260);
  }
  /** The indicators nobody asked for yet, a few between two frames: the panel of lamps shows them all. Their series are fetched once the chart is up. */
  #restTimer = 0; #restAsked = false; #again = 5;
  #restLater(ms: number): void {
    window.clearTimeout(this.#restTimer);
    const step = (): void => {
      if (!this.#shown || !this.#days.n) return;
      const coin = this.#coin, todo = INDICATORS.filter(i => hasFor(i, coin) && !this.#ready.has(i.id));
      if (coin === 'BTC' && !this.#restAsked) { this.#restAsked = true; this.#want(INDICATORS.map(i => i.id), true); }
      const end = performance.now() + 7; let made = 0; for (const i of todo) { if (performance.now() > end) break; if (this.#make(i.id)) made++; }
      if (made) { this.bar.needles(); this.#restTimer = window.setTimeout(step, 40); }
      else if (coin === 'BTC' && !this.#ready.has(TOGETHER) && this.#combine() && this.#ready.has(TOGETHER)) { if (this.settings.state.on.includes(TOGETHER)) this.refresh(); else this.bar.needles(); }
    };
    this.#restTimer = window.setTimeout(step, ms);
  }
  /** Several series arrive together: one refresh for all that came in a moment. */
  #soon = 0;
  #later(): void { if (this.#soon) return; this.#soon = window.setTimeout(() => { this.#soon = 0; this.#makeBubbles(); this.refresh(); this.#restLater(80); }, 60); }
  want(id: string): void { this.#want([id]); this.refresh(); }

  /** The holder map's column of today, asked for once, when the newest days are here: before that the file's last day would pass for today. */
  #todayAsked = '';
  async #today(): Promise<void> {
    const cost = this.#cost, days = this.#days; if (!cost || !days.n || !this.#fresh || this.#coin !== 'BTC') return;
    const day = isoDay(days.from + (days.n - 1) * DAY); if (this.#todayAsked === day) return; this.#todayAsked = day;
    const got = await costOf(day, cost); if (!got || this.#cost !== cost) return;
    this.#cost = cost.with(got.all, got.old, got.close, days.from + (days.n - 1) * DAY, got.free); this.#grown++; this.refresh();
  }

  #input(): Input {
    return { days: this.#days, chain: id => {
      const held = this.#aligned.get(id); if (held) return held;
      const s = this.#chain.get(id), a = s ? onDays(s, this.#days) : new Float64Array(this.#days.n).fill(NaN); this.#aligned.set(id, a); return a;
    } };
  }
  /** Work an indicator out where its series are here; it is kept until the days or a series change. */
  #make(id: string): Ready | null {
    if (id === TOGETHER) return this.#combine(); const held = this.ready(id); if (held) return held;
    const i = indicator(id); if (!i || !this.#days.n || !hasFor(i, this.#coin) || i.chain.some(c => !this.#chain.has(c))) return null;
    const made = i.make(this.#input()), ready: Ready = { i, made, place: standing(made.read), since: sinceDay(i, this.#days) }; this.#ready.set(id, ready); return ready;
  }
  make(id: string): Ready | null { return this.#make(id); }
  #makeBubbles(): void {
    this.#bubbles = []; if (!this.settings.state.woke || this.#coin !== 'BTC' || WOKE_SERIES.some(c => !this.#chain.has(c)) || !this.#days.n) return;
    const by = wokeBy(this.#input()); for (let d = 0; d < by.length; d++) if (by[d]! >= 500) this.#bubbles.push({ day: d, coins: by[d]! });
  }

  // ---- what is drawn ---------------------------------------------------------------------------------------------------------------

  #candles(): { kind: CandleKind; ink(up: boolean): BatchInk } { return this.candlesIn(this.#palette); }
  candlesIn(p: Palette): { kind: CandleKind; ink(up: boolean): BatchInk } {
    const s = this.deps.store.state, filled = s.chartType === 'candles';
    return { kind: filled ? 'filled' : s.chartType === 'bars' ? 'bars' : s.chartType === 'outline' ? 'outline' : 'filled', ink: up => { const dir = up ? 'up' : 'down', own = s.candleColors[dir], ink = candleInk(s.candleColors, dir, p, filled || s.chartType === 'line'), tint = own.wick ?? ink.body; return { ...ink, tint, rim: 0, sheer: false } as BatchInk; } };
  }

  /** Hand the chart all it draws as it is now set. */
  refresh(): void {
    const s = this.settings.state, chart = this.chart, n = this.#cut.n, btc = this.#coin === 'BTC', lines: ChartLine[] = [], ghosts: ChartLine[] = [], strips: ChartStrip[] = [];
    for (const id of s.pins) this.#make(id);
    this.#lineOwner.clear(); this.#inks = inksOf(s.on.flatMap(id => { const i = indicator(id); return i?.over && hasFor(i, this.#coin) ? [i] : []; }), this.#inks);
    const compass = this.compass.strip(); if (compass) strips.push(compass);
    for (const id of this.#drawn) {
      const r = this.#make(id);
      // The heat map's room is kept while its signals are on their way, so the chart does not jump when they come.
      if (!r && id === TOGETHER && this.maps) { const none = new Float64Array(n).fill(NaN); strips.push({ id, name: ALL_SIGNALS.name(), color: this.colorOf(ALL_SIGNALS), data: none, log: false, place: none, marks: [], since: 0, say: () => '', art: this.#allStrip }); }
      if (!r) continue;
      const by = this.by(id), home = this.home(id), color = this.colorOf(r.i), since = Math.max(0, r.since);
      if (r.i.over) r.made.lines.forEach((l, k) => { this.#lineOwner.set(l.key, id); lines.push({ id: l.key, name: l.name, ...(l.part ? { whole: `${r.made.lines[0]!.name}${l.name.startsWith('×') ? ' ' : ' · '}${l.name}` } : {}), color, width: k ? 1.1 : 1.8, dashed: !!l.dashed, data: (by === 1 ? l.data : times(l.data, by)).subarray(0, n), by, home, since, ...(k === 0 && r.made.bands ? { bands: r.made.bands } : {}) });
        if (home === 1 && by !== 1) ghosts.push({ id: l.key + GHOST, name: l.name, color, width: k ? 1.1 : 1.8, dashed: false, data: l.data.subarray(0, n), by: 1, home, since, ghost: true }); });
      else strips.push({ id, name: r.i.name(), color, data: r.made.read.subarray(0, n), log: !!r.i.log, place: r.place.subarray(0, n), marks: r.i.marks ?? [], since: Math.max(0, r.since), say: v => r.i.say(v), ...(id === TOGETHER ? { art: this.#allStrip } : {}) });
    }
    chart.days = this.#cut; chart.view.scale = s.scale; chart.grain = s.grain; for (const l of ghosts) this.#lineOwner.set(l.id, this.#lineOwner.get(l.id.slice(0, -GHOST.length))!); chart.lines = [...lines, ...ghosts]; chart.strips = strips; if (!strips.some(q => q.art === this.#allStrip)) this.#allStrip.quiet(); chart.tall = s.tall; chart.dye = this.#dyeNow();
    chart.cost = btc ? this.#cost : null; chart.holders = btc ? s.holders : 'off'; chart.tint = s.tint; chart.ladder = btc && s.ladder && s.holders !== 'off'; chart.halvings = s.halvings && btc;
    chart.turns = s.turns ? [...this.#range(), ...this.#turns.filter(q => q.size >= 0.35)] : []; chart.bubbles = this.#asOf === null ? this.#bubbles : this.#bubbles.filter(b => b.day < n);
    const m = s.measure ? this.ready(s.measure) : null; if (m && chart.measure) chart.measure = { name: m.i.name(), ref: times(m.made.lines[0]!.data, this.by(s.measure)).subarray(0, n) };
    chart.hush('bands', lines.some(l => l.bands)); chart.stay = btc && s.stay ? this.#here.everyDay() : [];
    this.#fold.refresh(); this.#survived.refresh(); this.#here.refresh(); this.drawing.refresh();
    this.#say(); this.#place(); this.bar.sync(); chart.invalidate(); this.compass.refresh(); this.ahead.refresh(); this.horizon.refresh();
    if (s.measure === COMPASS && chart.measure && !m) this.measure('');
  }
  /** Have another chart show what this one shows, in a theme's colours: the Design Studio's picture of the view. What draws itself (the Compass) keeps to this one, whose room it has measured. */
  mirror(chart: MacroChart, p: Palette): void {
    const own = this.chart, v = own.view, ink = (id: string, or: string): string => { const i = this.ready(id)?.i; return i ? (this.#inks.get(i.id) ?? i.color)[p.dark ? 1 : 0] : or; };
    chart.days = own.days; chart.decimals = own.decimals; chart.grain = own.grain; chart.cost = own.cost; chart.holders = own.holders; chart.tint = own.tint; chart.halvings = own.halvings; chart.turns = own.turns; chart.bubbles = own.bubbles; chart.stay = own.stay; chart.measure = own.measure; chart.flat = own.flat; chart.auto = own.auto;
    chart.lines = own.lines.map(l => ({ ...l, color: ink(this.#lineOwner.get(l.id) ?? '', l.color) })); chart.strips = own.strips.flatMap(s => s.art ? s.art.still ? [{ ...s, art: s.art.still }] : [] : [{ ...s, color: ink(s.id, s.color) }]); chart.tall = own.tall; chart.dye = this.#dyeNow(p);
    chart.view.scale = v.scale; chart.view.t0 = v.t0; chart.view.t1 = v.t1; chart.view.p0 = v.p0; chart.view.p1 = v.p1; chart.invalidate();
  }
  /** The highest price so far and the lowest since: where the price is now lies between them, so they are named before all other turns. */
  #range(): Turn[] {
    const d = this.#cut; if (d.n < 2) return [];
    let high = 0; for (let i = 1; i < d.n; i++) if (d.h[i]! > d.h[high]!) high = i; let low = high; for (let i = high; i < d.n; i++) if (d.l[i]! < d.l[low]!) low = i;
    return [{ day: high, side: 'high', p: d.h[high]!, size: Infinity }, ...(d.l[low]! < d.h[high]! * 0.85 ? [{ day: low, side: 'low', p: d.l[low]!, size: Infinity } as const] : [])];
  }
  /** A strip as tall as a hand has pulled it (`share` of the chart), kept when it lets go; without a share it goes from its own height to near half of the chart, or back. */
  #tall(id: string, share: number | null, done: boolean): void {
    const { [id]: was, ...rest } = this.settings.state.tall, tall = share !== null ? { ...rest, [id]: share } : was ? rest : { ...rest, [id]: id === TOGETHER ? 0.64 : 0.45 };
    if (done) this.#put({ tall }); else { this.chart.tall = tall; this.#place(); }
  }
  #place(): void { this.#legend.fit(this.chart.narrow ? this.chart.plotW - (this.chart.striped ? 26 : 12) : 0); this.chart.legendBottom = this.#legend.height + 8 - this.horizon.grown; this.chart.legendFoot = this.#legend.foot + 6; if (!this.horizon.pointed) this.chart.legendRight = this.#legend.root.offsetWidth + 14; this.#stripTools.place(); this.#replay.place(); const bar = this.#replay.root.offsetHeight; this.chart.footRoom = bar ? bar + 8 : 0; this.#survived.place(); this.drawing.place(); }
  #say(): void {
    const day = this.day, rows: LegendLine[] = [];
    for (const id of this.#drawn) { const r = this.ready(id); if (!r?.i.over) continue; const mine = this.chart.lines.filter(l => !l.ghost && this.#lineOwner.get(l.id) === id); if (mine.length) rows.push({ id, name: r.i.name(), short: r.i.short(), by: this.by(id), moved: this.by(id) !== this.home(id), lines: mine, early: r.since > 0 && day < r.since }); }
    this.#legend.say(rows, day, this.moved); this.horizon.say();
  }
  #sources(short: boolean): string {
    const parts = this.#file?.parts ?? []; if (!parts.length) return '';
    if (short) return [...new Set(parts.map(p => sourceName(p.name)).reverse()), ...(this.#coin === 'BTC' ? ['Bitview'] : [])].join(' · ');
    const price = t('Prices: {names}', { names: [...new Set(parts.map(p => sourceName(p.name)).reverse())].join(', ') });
    return this.#coin === 'BTC' ? `${price} · ${t('On-chain figures: Bitview (bitview.space)')}` : price;
  }

  #changed(changed: ReadonlySet<keyof MacroSettings>): void {
    if (changed.has('on') || changed.has('pins') || changed.has('woke') || changed.has('holders')) this.#want();
    if (changed.has('woke')) this.#makeBubbles();
    if (changed.has('scale')) this.chart.auto = true;
    if (changed.has('draw')) this.drawing.settingsChanged();
    if (changed.has('gauge') && changed.size === 1) { this.#dress(); return; }
    if ([...changed].every(k => k === 'draw' || k === 'tools' || k === 'catches' || k === 'ruler')) { this.drawing.sync(); this.bar.sync(); this.chart.invalidate(); return; }
    if (changed.has('on') && this.settings.state.measure && this.settings.state.measure !== COMPASS && !this.settings.state.on.includes(this.settings.state.measure)) { this.measure(''); return; }
    this.refresh();
  }

  // ---- the keyboard (keys.ts) ------------------------------------------------------------------------------------------------------

  drawKey(e: KeyboardEvent, busy: boolean): boolean { return this.drawing.key(e, busy); }
  toggleDraw(): void { this.drawing.toggle(); }
  /** See the chart as it was on a day. */
  goBackTo(day: number): void { this.#replay.start(Math.max(60, day)); }
  toggleReplay(): void { this.#replay.toggle(); }
  /** Cut the view at a day, as the replay's slider does. */
  replayTo(day: number): void { if (this.#replay.on) this.#replay.to(day); else this.#replay.start(Math.max(60, Math.round(day))); }
  get replayBar(): HTMLElement { return this.#replay.root; }
  /** Read the folded history at a share of its width (null: at today's age). */
  foldAt(share: number | null): void { this.#fold.readAt(share); }
  get foldToday(): number { return this.#fold.today; }
  showCatalogue(): void { this.#cards.catalogue(this.bar.root.querySelector<HTMLElement>('.mc-lamps') ?? this.bar.root); }
  toLive(): void { this.deps.leave(this.#picked ? this.#coin : this.deps.coin()); }
  /** An arrow key: a day further in a replay (a month with Shift), a tenth of the window along otherwise. */
  step(dir: -1 | 1, far: boolean): void { if (this.#replay.on) { this.#replay.move(dir * (far ? 30 : 1)); return; } const v = this.chart.view, by = (v.t1 - v.t0) * (far ? 0.5 : 0.1) * dir; this.chart.go(v.t0 + by, v.t1 + by, 180); }
  /** Escape: the last thing opened over the chart goes first. */
  letGo(): boolean {
    if (this.tour.running) { this.tour.stop(); return true; }
    if (this.course.running) { this.course.stop(); return true; }
    if (this.ahead.letGo()) return true;
    if (this.chart.arcs) { this.chart.arcs = null; this.chart.invalidate(); return true; }
    if (this.chart.band) { this.#survived.clear(); this.chart.invalidate(); return true; }
    if (this.settings.state.measure) { this.measure(''); return true; }
    if (this.#replay.on) { this.#replay.stop(); return true; }
    if (this.settings.state.fold) { this.settings.set({ fold: '' }); return true; }
    return false;
  }

  // ---- gestures and choices --------------------------------------------------------------------------------------------------------

  /** The stretch of time the view opens on (bar.ts): on a coin's first look, after the knob is turned (switch.ts), and when everything is sent home. */
  begin(ms: number): void { this.span(opensOn(this.#cut.n, isHandset()), ms); }
  span(to: SpanChoice, ms = 520): void { if (to === 'all') this.chart.fit(ms); else this.chart.last(to, ms); }
  spanNow(): SpanChoice | null {
    const v = this.chart.view, w = this.chart.whole, span = v.t1 - v.t0, near = (a: number, b: number): boolean => Math.abs(a - b) < span * 0.03;
    if (near(v.t0, w.t0) && near(v.t1, w.t1)) return 'all';
    const end = this.#cut.from + this.#cut.n * DAY; for (const y of [8, 4, 1] as const) if (near(v.t0, end - y * 365.25 * DAY) && near(v.t1, end + this.chart.after(y * 365.25 * DAY))) return y;
    return null;
  }
  /** Measure the price against one of the lines drawn, or in dollars again (''). */
  measure(id: string): void {
    const r = id ? this.#make(id) : null; this.settings.set({ measure: r ? id : '' });
    this.chart.turnTo(r ? { name: r.i.name(), ref: times(r.made.lines[0]!.data, this.by(id)).subarray(0, this.#cut.n) } : null);
  }
  /** A line pulled to another multiple: it rests on a plain one beside it, and says on how many days the price closed above it. */
  #pull(key: string, by: number, done: boolean): void {
    const id = this.#lineOwner.get(key); if (!id) return;
    const was = this.#pulling ??= this.#places, home = this.home(id), k = by === home ? home : restOf(Math.max(0.01, Math.min(10_000, by)), done ? 0.02 : 0.012), next = withMultiple(this.settings.state.by, id, k, home);
    if (!done) { this.settings.set({ by: next }); return; }
    this.#pulling = null; this.#put({ by: next }, was); if (samePlaces(was, this.#places)) return;
    const r = this.ready(id); if (!r) return; if (k === home) { dismissToast(); return; } const n = this.#cut.n, count = daysAbove(r.made.lines[0]!.data.subarray(0, n), this.#cut.c, k);
    toast(t('{name} {k}: the price closed above it on {n} of {of} days.', { name: r.i.name(), k: multipleText(k), n: count.above.toLocaleString('en-US'), of: count.of.toLocaleString('en-US') }), { ms: 6000, action: { label: t('Put it back'), run: () => this.sendHome(id) } });
  }
  #pulling: Moved | null = null;
  #moves = new Moves<Drawing>();
  get #places(): Moved { const { by, tall } = this.settings.state; return { by, tall }; }
  /** Lines or strips put somewhere else, as one step that Undo takes back. */
  #put(next: Partial<Moved>, was: Moved = this.#places): void { this.settings.set({ ...(next.by ? { by: { ...next.by } } : {}), ...(next.tall ? { tall: { ...next.tall } } : {}) }); if (!samePlaces(was, this.#places)) { this.#moves.add(was, this.drawing.draw.list()); this.drawing.sync(); } }
  /** Lines and strips where they were at another time: each line glides there. */
  #glide(to: Partial<Moved>, undoes = false): void {
    const from = new Map(this.settings.state.on.concat(COMPASS).map(id => [id, this.by(id)])); if (undoes) this.settings.set({ by: { ...to.by }, tall: { ...to.tall } }); else this.#put(to);
    for (const l of this.chart.lines) { const id = this.#lineOwner.get(l.id); if (!l.ghost && id) this.chart.glide(l.id, (from.get(id) ?? 1) / this.by(id)); }
  }
  /** A line back to its own place. */
  sendHome(id: string): void { dismissToast(); this.#glide({ by: withMultiple(this.settings.state.by, id, 1, 1) }); }
  /** Whether a hand has moved something on the chart off its own place: a line, a strip's edge, or the prices. */
  get moved(): boolean { return !this.chart.auto || this.chart.lines.some(l => !l.ghost && l.by !== l.home) || this.chart.strips.some(s => s.id in this.settings.state.tall); }
  /** The chart as it opens: every line and strip in its own place, the prices following the candles, the stretch of time it opens on. What is drawn and what is on stays. */
  reset(): void {
    const was = this.#places, own: Moved = { by: {}, tall: {} }, sent = !samePlaces(was, own), { t0, t1 } = this.chart.view, { auto, prices } = this.chart; this.#glide(own); this.begin(520);
    toast(t('Every line is back in place, and the chart is back to how it opens. Your drawings are unchanged.'), { action: { label: t('Undo'), run: () => { if (sent) this.#moves.back(this.drawing.draw.list()); this.#glide(was, true); this.chart.go(t0, t1, 0); this.chart.prices = prices; this.chart.auto = auto; this.chart.invalidate(); this.#say(); } } });
  }
  /** Whether Undo would take back a move of a line or a strip, which it does where that came after the last drawing; and doing so. */
  canUnmove(drawn: readonly Drawing[]): boolean { return this.#moves.next(drawn) !== null; }
  unmove(): boolean { const was = this.#moves.back(this.drawing.draw.list()); if (!was) return false; dismissToast(); this.#glide(was, true); this.drawing.sync(); return true; }
  #multipleMenu(at: HTMLElement, id: string): void {
    const r = this.ready(id); if (!r) return;
    const now = r.made.read[knownDay(r.made.read, this.#cut.n - 1)]!, there = r.made.read[knownDay(r.made.read, this.day)]!, by = this.by(id), set = (k: number): void => this.#glide({ by: withMultiple(this.settings.state.by, id, k, this.home(id)) });
    const items: MenuItem[] = [{ id: '1', label: t('×1: the line itself') }, { id: 'now', label: t('Through today’s price ({k})', { k: multipleText(now) }) }, ...(this.day !== this.#cut.n - 1 ? [{ id: 'there', label: t('Through the price on the day you point at ({k})', { k: multipleText(there) }) }] : []), ...[0.5, 1.5, 2, 2.4, 3, 5, 8, 16, 32].map(k => ({ id: String(k), label: multipleText(k) }))];
    openMenu(at, items, String(by), { onPreview: () => {}, onSelect: c => set(c === 'now' ? Number(now.toPrecision(4)) : c === 'there' ? Number(there.toPrecision(4)) : Number(c)) }, 'left', { title: r.i.name() });
  }
  /** At the foot of one of the view's windows: the way to its chapter of the guide. */
  inGuide(section: string): HTMLButtonElement { return el('button', { type: 'button', class: 'more mc-in-guide', textContent: t('More in the guide →'), onclick: () => this.deps.guide(section) }); }

  /** The coins' cost: whose coins, how strongly, and the column that adds them up. The chart behind it is its picture. */
  #costMenu(at: HTMLElement): void {
    const set = (patch: Partial<MacroSettings>, again = true): void => { this.settings.set(patch); if (again) panel.render(build); };
    const build = (_tools: HTMLElement, body: HTMLElement): void => {
      const s = this.settings.state, whose = segmented([['off', t('Off')], ['all', t('Every coin')], ['old', t('Not moved for five months')]], s.holders, v => set({ holders: v as MacroSettings['holders'] })); whose.classList.add('mc-whose'); body.append(whose,
        rangeRow(t('Strength'), t('It fades automatically while you draw'), { min: 0.15, max: 1, step: 0.05, value: s.tint, format: v => `${Math.round(v * 100)} %` }, v => set({ tint: v }, false)),
        switchRow(t('The column at the right'), t('Coins by price on the day you point at, and how many are in profit or at a loss'), s.ladder, on => set({ ladder: on }, false)), el('p', { class: 'panel-note', textContent: t('Where every existing coin last moved, by price: teal where it is in profit at that day’s close, purple where it is at a loss. The stronger the colour, the more coins.') }), this.inGuide('macro-cost'));
    };
    let first: [HTMLElement, HTMLElement] | null = null; const panel: Panel = openPanel(at, { title: t('Coins’ cost'), width: 340 }, (x, y) => { first = [x, y]; }); if (first) build(...first as [HTMLElement, HTMLElement]);
  }
  #marksMenu(at: HTMLElement): void {
    const s = this.settings.state, btc = this.#coin === 'BTC';
    openMenu(at, [{ id: 'turns', label: t('Great highs and lows'), checked: s.turns }, ...(btc ? [{ id: 'halvings', label: t('Halvings'), checked: s.halvings }, { id: 'stay', label: t('What is left of each day’s coins'), checked: s.stay, tip: t('A disc on each day, sized by how many coins moved then and have not moved since: purple if at a loss now, teal if in profit') }, { id: 'woke', label: t('Days when old coins moved'), checked: s.woke, tip: t('A circle on each day when many coins moved that had been still for five years or more. Press one to see where they came from') }] : [])], '', {
      onPreview: () => {}, onSelect: id => { const k = id as 'turns' | 'halvings' | 'woke' | 'stay'; this.settings.set({ [k]: !s[k] }); },
    }, 'left', { title: t('Marks') });
  }
  setOn(id: string, on: boolean): void { const s = this.settings.state; this.settings.set({ on: on ? [...s.on.filter(x => x !== id), id].slice(-MOST_ON) : s.on.filter(x => x !== id) }); }
  setPin(id: string, on: boolean): void { const s = this.settings.state; if (on && s.pins.length >= MOST_PINS) { toast(tn(MOST_PINS, 'The bar holds {n} indicator. Remove one first.', 'The bar holds {n} indicators. Remove one first.')); return; } this.settings.set({ pins: on ? [...s.pins, id] : s.pins.filter(x => x !== id) }); }

  #opening = 0;
  /** The indicator whose line is under a point of the plot. */
  pointerLine(x: number, y: number): string | null { const l = this.chart.pointer?.touch ? null : this.chart.lineUnder(x, y); return l ? this.#lineOwner.get(l.id) ?? null : null; }
  /** The line under a point that a hand has moved off its own place, or whose own place that is. */
  movedLine(x: number, y: number): { id: string; name: string } | null { const l = this.chart.lineUnder(x, y), id = l ? this.#lineOwner.get(l.id) : undefined, r = id ? this.ready(id) : null; return r && this.by(id!) !== this.home(id!) ? { id: id!, name: r.i.name() } : null; }
  /** Open what a press asked for. A finger's is followed by a click in the same place, which would land on what has just opened under it, or beside it and close it: that click comes first. */
  #open(run: () => void, touch: boolean): void {
    if (!touch) { run(); return; } const { over } = this.chart, go = (): void => { window.clearTimeout(late); over.removeEventListener('click', go); run(); }, late = window.setTimeout(go, 350); over.addEventListener('click', go);
  }
  /** A press on the chart: a circle of old coins shows where they had lain; elsewhere it lets go of what was shown. */
  async #click(x: number, y: number, region: Region): Promise<void> {
    if (region === 'strip' && this.chart.stripAt(y)?.id === TOGETHER) { const touch = !!this.chart.pointer?.touch, id = this.#allStrip.pick(y, touch); if (id) this.#open(() => this.about(id, this.#stripTools.at(TOGETHER) ?? this.root), touch); return; }
    if (region !== 'plot') return;
    const hit = this.chart.bubblesIn().find(b => Math.hypot(b.x - x, b.y - y) <= Math.max(8, b.r)), chart = this.chart;
    if (!hit) {
      // A line that was moved goes back at a double-click, so its card waits for a second press.
      const on = this.pointerLine(x, y); if (on) { const open = (): void => this.about(on, this.#legend.at(on) ?? this.root); window.clearTimeout(this.#opening); if (this.by(on) === this.home(on)) open(); else this.#opening = window.setTimeout(open, 280); return; }
      if (chart.arcs) { chart.arcs = null; chart.invalidate(); } this.#survived.press(x, y); return;
    }
    if (chart.arcs?.day === hit.day) { chart.arcs = null; chart.invalidate(); return; }
    const at = this.#days.from + hit.day * DAY, got = await originsOf(isoDay(at)); if (!got) { toast(t('Could not load where those coins came from.')); return; }
    // By the month they had last moved in, the largest forty: thousands of days would be a grey fan.
    const old = got.filter(q => at - q.from >= 5 * 365 * DAY), by = new Map<number, { sum: number; at: number }>();
    for (const q of old) { const m = Math.floor(q.from / (30 * DAY)), b = by.get(m) ?? { sum: 0, at: 0 }; b.sum += q.coins; b.at += q.coins * q.from; by.set(m, b); }
    const from = [...by.values()].map(b => ({ day: Math.max(0, dayAt(this.#days, b.at / b.sum)), coins: b.sum })).sort((a, b) => b.coins - a.coins).slice(0, 40);
    chart.arcs = { day: hit.day, from }; chart.invalidate();
    const top = from[0]; if (top) toast(t('{day}: {n} coins moved that had been still for five years or more, most of them since {from}.', { day: dayWords(at), n: coinsText(old.reduce((s, q) => s + q.coins, 0)), from: dayWords(this.#days.from + top.day * DAY) }), { ms: 8000 });
  }

  /** The page's screenshot tool, on what this view shows. */
  shoot(): void { takePicture(this.#shot); }
  readonly #shot: ShotView;
}
/** Every indicator a coin can have, for the catalogue. */
export const offered = (coin: MacroCoin): readonly Indicator[] => INDICATORS.filter(i => hasFor(i, coin));
