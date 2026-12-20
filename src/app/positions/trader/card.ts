/**
 * The trader card: a click on a followed position's circle opens a window about the trader who holds it (member's idea, Karl 2026-12-18; designed
 * over two rounds with three advisers, Research_Results/notes/trader-card-2026-12-18.md). Its parts, top to bottom: the address; the position
 * clicked; the account's all-time perpetuals' profit and equity now (Hyperliquid's, every coin); the profit curve; which way the account leans now;
 * then two tabs, the BTC record (the positions the service followed, the clicked one selected, first) and Open now (Hyperliquid's).
 *
 * - No sum of our rows, no win rate: each closed row's profit is ≈ (it closed between two checks), so a total would claim more than any row.
 * - The map rings this trader's circles in the text colour and the selected one more strongly; nothing is dimmed unless "Only this trader" is on.
 * - "Why ≈?" on a closed row runs the price between the two checks it closed between and stops on the range its profit lies in: the one fact
 *   no row or box says (reduced motion: drawn at once).
 * - A click on the empty map does not close it (as the Range panel): ×, Esc, or a click on the selected circle again.
 */
import { clock, clockYear, price as priceText, usd as usdText } from '../../format.ts';
import { t, tn } from '../../i18n.ts';
import { el } from '../../dom.ts';
import { pixelRatio } from '../../pixel-ratio.ts';
import { openPanel, segmented, switchRow, type Panel } from '../../ui.ts';
import type { Palette } from '../../theme.ts';
import { amount, inCoins } from '../../units.ts';
import { DAY_MS, closedAt, dayStartOf, type Life } from '../format.ts';
import { lastedText } from '../life-words.ts';
import { lifeOf, rowOf, type LifeRows } from '../lives.ts';
import { normalizeAddress, type FavouriteStore } from './favourites.ts';
import { allTimePnl, curvePoint, fromHigh, closeProfit, closeRange, lifeKey, liveKey, missingWhy, recordRows, shortAddress, stance, type Account, type Curve, type CurveSpan, type LifeKey, type RecordRow, type TraderAnswer } from './model.ts';
import { MORE_DAYS, type TraderSource } from './source.ts';

/** The rows drawn at first; the rest a press away (a trader can have hundreds). */
const ROWS_AT_FIRST = 120;
/** Hyperliquid's answers: "Waiting for Hyperliquid" after this long. */
const WAIT_SAY_MS = 3_000;
const ANIMATION_MS = 2_400;
const still = (): boolean => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
/** A profit, neutral and signed: "+$1.2K", "−$350", "$0". */
const profitText = (v: number): string => { const f = usdText(Math.abs(v)); return f === '0' ? '$0' : `${v < 0 ? '−' : '+'}$${f}`; };
const sizeText = (coins: number, at: number): string => amount(inCoins() ? coins : coins * at);
/** Equity, which can be below zero: "−$1.2K"; never "−$0". */
const equityText = (v: number): string => { const f = usdText(Math.abs(v)); return f === '0' ? '$0' : `${v < 0 ? '−' : ''}$${f}`; };
/** A price a minute bar can be drawn with. */
const price = (v: number | undefined): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;
/** How often "Why ≈?" asks again as its minutes come in. */
const WHY_TRIES = 4;

/** A circle's box as a panel is placed beside it. */
const boxOf = (b: { x: number; y: number; w: number; h: number }) => ({ left: b.x, top: b.y, right: b.x + b.w, bottom: b.y + b.h, width: b.w, height: b.h });
/** What the map is told to ring: this trader's positions, the selected one, whether the others are dimmed, and the trader's wallet address for live circles; null: the card is closed. */
export interface TraderRings { keys: ReadonlySet<string>; selected: string | null; only: boolean; address?: string | null }
export interface TraderCardDeps {
  source: TraderSource;
  /** Starred traders kept in this browser; optional so callers without favourites keep working. */
  favourites?: FavouriteStore;
  /** The element the window opens by, and the box (window px) of the circle clicked, beside which it is placed. */
  anchor: () => HTMLElement;
  /** The chart market's minute bars [t, o, h, l, c] from `from` to `to`: null while they are read (`loaded` is called once they are), false where they cannot be. */
  minutes: (from: number, to: number, loaded: () => void) => readonly (readonly (number | undefined)[])[] | null | false;
  palette: () => Palette;
  /** The map is told what to ring (positions.ts), and to go to a position ("Show on map": centred on its circle, the zoom kept). */
  rings: (r: TraderRings | null) => void;
  show: (life: Life) => void;
  /** Whether "Only this trader" was left on (kept in this browser). */
  only: { get(): boolean; set(on: boolean): void };
  /** Optional panel factory override (tests); defaults to `openPanel`. */
  panel?: typeof openPanel;
}
/** What a circle's click gives: the position, its group's name ('' for none), where its circle is on the screen, and for a live circle with no check row its live position id and wallet address. */
export interface Clicked { key: LifeKey; life: Life; group: string; box: { x: number; y: number; w: number; h: number } | null; live?: { id: number; address: string } }

/** Facts shown for a clicked live-trades position (never inventing an exit price or realised profit). */
export function liveRowFacts(life: Life): { status: string; facts: [string, string][] } {
  const end = life.end, shut = closedAt(life);
  const status = end ? t('closed') : life.stopped ? t('Last seen open') : t('Open');
  const facts: [string, string][] = [
    [t('Opened'), clock(life.t, true)],
    [t('Average entry'), priceText(life.entry, 1)],
    [t('Largest size'), sizeText(life.most, life.entry)],
  ];
  if (life.steps.length) facts.push([t('Added'), tn(life.steps.length, 'once', '{n} times')]);
  if (end) {
    if (end.from === end.to) facts.push([t('Closed'), clock(end.to, true)]);
    else facts.push([t('Closed between'), t('{from} and {to}', { from: clock(end.from, true), to: clock(end.to, true) })]);
    if (shut !== null) facts.push([t('Held for'), lastedText(shut - life.t)]);
  } else if (life.asOf > 0) {
    facts.push([life.stopped ? t('Last seen open') : t('Open as of'), clock(life.asOf, true)]);
  }
  return { status, facts };
}

export class TraderCard {
  #panel: Panel | null = null;
  #clicked: Clicked | null = null;
  #wallet: string | null = null;
  #offFavs: (() => void) | null = null;
  #answer: TraderAnswer | null = null;
  #files = new Map<string, { rows: LifeRows; asOf: number }>();
  /** The older days being read for this card, and those that could not be. */
  #reading = new Set<string>();
  #failedDays = new Set<string>();
  #selected: string | null = null;
  #tab: 'record' | 'open' = 'record';
  #span: CurveSpan = 'all';
  #shown = ROWS_AT_FIRST;
  #account: Account | null | 'waiting' = 'waiting';
  #curves: Partial<Record<CurveSpan, Curve>> | null | 'waiting' = 'waiting';
  #failed: 'refused' | 'busy' | 'failed' | null = null;
  #serial = 0;
  /** Hyperliquid has been asked for long enough to say it is waited for. */
  #waited = false;
  #waitTimer: ReturnType<typeof setTimeout> | null = null;
  #curveFrame = 0;
  /** The curve's point read (by a pointer, a finger or the arrow keys), and whether a press keeps it; cleared with the span or the trader. */
  #curveAt: { span: CurveSpan; i: number; pinned: boolean } | null = null;
  #renderFrame = 0;
  /** The row last scrolled into sight: the list is scrolled to the selected row once, not at every refill. */
  #scrolledTo: string | null = null;
  #rowsMemo: RecordRow[] | null = null;
  #why: { key: string; frame: number; box: HTMLElement; life: Life; tries: number } | null = null;
  #tools: HTMLElement | null = null;
  #body: HTMLElement | null = null;
  constructor(readonly deps: TraderCardDeps, readonly held: (k: LifeKey) => { life: Life; rows: LifeRows; i: number } | null) {}

  get open(): boolean { return this.#panel !== null; }
  /** The selected position, as the map rings it. */
  get selected(): string | null { return this.#selected; }

  /** Open the card on a clicked circle (or move it to another one). A click on the selected circle again closes it. */
  show(c: Clicked): void {
    const norm = c.live ? normalizeAddress(c.live.address) : null;
    if (c.live && !norm) return;
    const key = c.live ? liveKey(c.live.id) : lifeKey(c.key);
    if (this.#panel && this.#selected === key) { this.close(); return; }
    const serial = ++this.#serial;
    this.#stopWhy(); this.#stopTimers();
    this.#clicked = c; this.#wallet = norm; this.#selected = key; this.#answer = null; this.#files.clear(); this.#reading.clear(); this.#failedDays.clear(); this.#rowsMemo = null;
    this.#tab = 'record'; this.#shown = ROWS_AT_FIRST; this.#account = 'waiting'; this.#curves = 'waiting'; this.#curveAt = null; this.#failed = null; this.#waited = false; this.#scrolledTo = null;
    this.#open(c);
    this.#tell();
    void this.#load(norm ?? c.key, serial);
  }
  /** Open the card for a trader picked from the favourites list (no clicked circle). */
  showWallet(address: string): void {
    const norm = normalizeAddress(address);
    if (!norm) return;
    if (this.#panel && !this.#failed && (this.#answer?.address === norm || this.#wallet === norm)) { this.#panel.reposition(); return; }
    const serial = ++this.#serial;
    this.#stopWhy(); this.#stopTimers();
    this.#clicked = null; this.#wallet = norm; this.#selected = null; this.#answer = null; this.#files.clear(); this.#reading.clear(); this.#failedDays.clear(); this.#rowsMemo = null;
    this.#tab = 'record'; this.#shown = ROWS_AT_FIRST; this.#account = 'waiting'; this.#curves = 'waiting'; this.#curveAt = null; this.#failed = null; this.#waited = false; this.#scrolledTo = null;
    this.#open({ box: null });
    this.#tell();
    void this.#load(norm, serial);
  }
  close(): void { this.#panel?.close(); }

  #open(c: { box: Clicked['box'] }): void {
    if (this.#panel) { this.#render(); if (c.box) this.#panel.placeNear(boxOf(c.box)); return; }
    this.#panel = (this.deps.panel ?? openPanel)(this.deps.anchor(), { title: t('Trader'), width: 440, stays: true, onClose: () => {
      this.#panel = null; this.#serial++; this.#stopWhy(); this.#stopTimers(); this.#selected = null; this.#failed = null; this.#rowsMemo = null;
      this.#offFavs?.(); this.#offFavs = null;
      // Nothing of a closed card is held: its days' files are tens of megabytes (the source keeps its own).
      this.#answer = null; this.#clicked = null; this.#wallet = null; this.#files.clear(); this.#reading.clear(); this.#failedDays.clear(); this.#tools = null; this.#body = null;
      this.deps.rings(null);
    } }, (tools, body) => { this.#tools = tools; this.#body = body; this.#render(); });
    this.#offFavs = this.deps.favourites?.onChange(() => { if (this.#panel) this.#syncStar(); }) ?? null;
    if (c.box) this.#panel.placeNear(boxOf(c.box));
  }
  #stopTimers(): void {
    if (this.#waitTimer !== null) clearTimeout(this.#waitTimer);
    this.#waitTimer = null;
    cancelAnimationFrame(this.#curveFrame); cancelAnimationFrame(this.#renderFrame); this.#renderFrame = 0;
  }

  async #load(who: LifeKey | string, serial: number): Promise<void> {
    const asked = await this.deps.source.ask(who);
    if (serial !== this.#serial) return;
    if (typeof asked === 'string') { this.#failed = asked; this.#render(); return; }
    this.#failed = null; this.#answer = asked; this.#rowsMemo = null;
    // Only auto-select a check row or stop on an empty record when opened from favourites (no clicked circle);
    // a live circle click keeps its own live selection and still loads the wallet's Hyperliquid account and curves.
    if (typeof who === 'string' && !this.#clicked) {
      for (let k = asked.lives.length - 1; k >= 0; k--) {
        const key = asked.lives[k]!, own = this.held(key);
        const rows = own ? null : asked.days.get(key.day), i = rows ? rowOf(rows, key.id) : -1;
        const life = own ? own.life : rows && i >= 0 ? lifeOf(rows, i, dayStartOf(key.day)! + DAY_MS) : null;
        if (life) { this.#clicked = { key, life, group: '', box: null }; this.#selected = lifeKey(key); break; }
      }
      if (!this.#clicked && asked.lives.length) this.#selected = lifeKey(asked.lives[asked.lives.length - 1]!);
      if (!asked.lives.length) { this.#render(); this.#tell(); return; }
    }
    const address = asked.address ?? (typeof who === 'string' ? who : null);
    if (address) this.#askHyperliquid(address, true);
    // The older days, read by the page itself, newest first: none the page holds already, none the answer brought, at most MORE_DAYS.
    const days = asked.more.filter(d => !asked.days.has(d) && !this.deps.source.lives.holds(d)).slice(-MORE_DAYS).reverse();
    for (const d of days) this.#reading.add(d);
    this.#render(); this.#tell();
    for (const day of days) {
      const file = await this.deps.source.day(day);
      if (serial !== this.#serial) return;
      this.#reading.delete(day);
      if (file === 'refused' || file === 'busy') {
        // The service said no to all of them: the rest are not asked (each would be refused too).
        for (const d of this.#reading) this.#failedDays.add(d);
        this.#failedDays.add(day); this.#reading.clear(); this.#soon(); return;
      }
      if (file === 'failed') this.#failedDays.add(day); else { this.#files.set(day, file); this.#rowsMemo = null; }
      this.#soon();
    }
  }
  /** Ask Hyperliquid for the account (and the curves, at first or where they were not answered), saying it is waited for after a while. */
  #askHyperliquid(address: string, curves: boolean): void {
    const serial = this.#serial;
    this.#account = 'waiting';
    if (curves) this.#curves = 'waiting';
    this.#waited = false;
    if (this.#waitTimer !== null) clearTimeout(this.#waitTimer);
    this.#waitTimer = setTimeout(() => { if (serial !== this.#serial) return; this.#waitTimer = null; this.#waited = true; this.#render(); }, WAIT_SAY_MS);
    void this.deps.source.account(address).then(a => { if (serial !== this.#serial) return; this.#account = a; this.#settled(); });
    if (curves) void this.deps.source.portfolio(address).then(c => { if (serial !== this.#serial) return; this.#curves = c; this.#settled(); });
  }
  /** One of Hyperliquid's answers in: once both are, nothing is waited for any more. */
  #settled(): void {
    if (this.#account !== 'waiting' && this.#curves !== 'waiting') {
      if (this.#waitTimer !== null) clearTimeout(this.#waitTimer);
      this.#waitTimer = null; this.#waited = false;
    }
    this.#render();
  }
  /** Filled again at the next frame, once however many days came in meanwhile. */
  #soon(): void { if (!this.#renderFrame) this.#renderFrame = requestAnimationFrame(() => { this.#renderFrame = 0; this.#render(); }); }

  #rows(): RecordRow[] { return this.#rowsMemo ??= this.#answer ? recordRows(this.#answer, this.held, this.#files) : []; }
  /** Tell the map what to ring. */
  #tell(): void {
    if (!this.#panel) return;
    const listed = this.#answer?.lives ?? [], keys = new Set(listed.map(lifeKey));
    if (this.#selected) keys.add(this.#selected);
    if (this.#clicked?.live) keys.add(liveKey(this.#clicked.live.id));
    const address = this.#answer?.address ?? this.#wallet;
    this.deps.rings({ keys, selected: this.#selected, only: this.deps.only.get() && !!(this.#answer?.address && (listed.length || this.#clicked)), address });
  }

  /** The Favourite button the card shows now, and whose it is. */
  #star: { button: HTMLButtonElement; address: string } | null = null;
  /** Sets the Favourite button from the list as it is now: pressed or not, greyed while the list is full, its tip. */
  #syncStar(): void {
    const favs = this.deps.favourites, star = this.#star;
    if (!favs || !star || !star.button.isConnected) return;
    const starred = favs.has(star.address), full = !starred && favs.full;
    star.button.disabled = full;
    star.button.setAttribute('aria-pressed', String(starred));
    star.button.dataset.tip = full ? t('At most 30 favourites') : starred ? t('Remove from favourites') : t('Mark this trader\'s positions on the chart with a star');
  }
  /** Filled again, then placed again: what it holds changes its height (the record and the account arrive after it opens). */
  #render(): void { this.#fill(); if (this.#tools) this.#tools.hidden = this.#tools.childElementCount === 0; this.#panel?.reposition(); }

  #fill(): void {
    const tools = this.#tools, body = this.#body, c = this.#clicked;
    if (!tools || !body || (!c && !this.#wallet)) return;
    // This fill is the one a batched refill waited for; the record is worked out again once per fill (the page may have read a day since).
    cancelAnimationFrame(this.#curveFrame); cancelAnimationFrame(this.#renderFrame); this.#renderFrame = 0; this.#rowsMemo = null;
    tools.replaceChildren(); body.replaceChildren();
    const a = this.#answer, address = a?.address ?? this.#wallet;
    // The address: its start and end, the whole in its tip; copied whole.
    if (address) {
      const copy = el('button', { type: 'button', class: 'trader-copy', textContent: t('Copy'), tip: t('Copy the whole address') });
      copy.onclick = () => { void navigator.clipboard?.writeText(address).then(() => { copy.textContent = t('Copied'); setTimeout(() => { copy.textContent = t('Copy'); }, 1500); }, () => { /* not allowed here: the tip still shows it */ }); };
      tools.append(el('span', { class: 'trader-address', textContent: shortAddress(address), tip: address }), copy);
      const favs = this.deps.favourites;
      if (favs) {
        const star = el('button', { type: 'button', class: 'trader-fav', textContent: t('Favourite') });
        star.onclick = () => { if (favs.has(address)) favs.remove(address); else favs.add(address); };
        // A change to the favourites sets this button in place (`#syncStar`), never the whole card: rebuilt, it lost the keyboard's place and
        // closed the record row and its Why ≈? that were open.
        this.#star = { button: star, address };
        tools.append(star);
        this.#syncStar();
      }
    }
    if (c) {
      const long = c.life.side > 0;
      const when = c.live ? t('From live trades') : t('first seen {time}', { time: clock(c.life.t, true) });
      body.append(el('div', { class: 'trader-clicked' },
        el('span', { class: long ? 'trader-long' : 'trader-short', textContent: `${long ? '▲' : '▼'} BTC ${long ? t('Long') : t('Short')}` }),
        ` · ${when}${c.group ? ` · ${c.group}` : ''}`));
      if (c.live) this.#appendLiveRow(body, c, c.live.id);
    }
    if (this.#failed) { body.append(el('p', { class: 'panel-note', textContent: this.#failed === 'refused' ? t('Who holds a position is shown with PnL positions.') : this.#failed === 'busy' ? t('The server is busy; try again in a few seconds.') : t('Could not read who holds this position.') })); return; }
    if (!a) { body.append(el('p', { class: 'panel-note', textContent: t('Reading…') })); return; }
    if (!address) { body.append(el('p', { class: 'panel-note', textContent: t('Address not recorded: positions first seen before the trader card began, and some others, have none.') })); if (c) this.#appendRow(body, { key: c.key, life: c.life, rows: null, i: -1 }, true); return; }
    if (!a.lives.length && !c) { body.append(el('p', { class: 'panel-note', textContent: t('No followed positions of this trader yet.') })); return; }
    this.#headline(body);
    this.#curve(body);
    this.#stance(body);
    this.#tabs(body);
  }

  #headline(body: HTMLElement): void {
    const curves = this.#curves, acc = this.#account, waiting = this.#waited ? t('Waiting for Hyperliquid') : '…';
    const pnl = curves && curves !== 'waiting' ? allTimePnl(curves) : null;
    const cell = (label: string, value: string): HTMLElement => el('div', { class: 'trader-figure' }, el('span', { class: 'trader-label', textContent: label }), el('b', { textContent: value }));
    body.append(el('div', { class: 'trader-headline' },
      cell(t('All-time perp PnL, all coins'), curves === 'waiting' ? waiting : pnl === null ? t('not answered') : profitText(pnl)),
      cell(t('Perp equity'), acc === 'waiting' ? waiting : acc === null ? t('not answered') : equityText(acc.equity))));
  }

  #curve(body: HTMLElement): void {
    const curves = this.#curves;
    if (!curves || curves === 'waiting') return;
    const spans = (['all', 'month', 'week'] as const).filter(s => curves[s]);
    if (!spans.length) return;
    if (!curves[this.#span]) this.#span = spans[0]!;
    const names: Record<CurveSpan, string> = { all: t('All'), month: t('Month'), week: t('Week') };
    const span = this.#span, canvas = el('canvas', { class: 'trader-curve', tabIndex: 0 }), curve = curves[span]!, ticks = this.#ticks(), serial = this.#serial;
    const reading = el('p', { class: 'trader-curve-at' });
    if (this.#curveAt && (this.#curveAt.span !== span || this.#curveAt.i >= curve.t.length)) this.#curveAt = null;
    body.append(segmented(spans.map(s => [s, names[s]] as [string, string]), span, v => { this.#span = v as CurveSpan; this.#curveAt = null; this.#render(); }), reading, canvas);
    // Drawn once it is laid out (it takes its width from the panel), and again on its own as the point read moves: the rest of the card stays.
    const paint = (): void => {
      cancelAnimationFrame(this.#curveFrame);
      this.#curveFrame = requestAnimationFrame(() => { if (serial === this.#serial && canvas.isConnected) paintCurve(canvas, curve, this.deps.palette(), ticks, this.#curveAt?.i ?? null); });
      reading.textContent = curveReading(curve, this.#curveAt?.i ?? null);
    };
    const read = (i: number, pinned: boolean): void => { this.#curveAt = i < 0 ? null : { span, i, pinned }; paint(); };
    const pointAt = (e: MouseEvent): number => { const r = canvas.getBoundingClientRect(); return curvePoint(curve, curveTimeAt(curve, e.clientX - r.left, r.width)); };
    // A mouse reads as it moves and a click keeps the point (or lets it go); a finger reads as it slides and keeps what it last read once it lifts.
    canvas.onpointermove = e => { if (this.#curveAt?.pinned && e.pointerType === 'mouse') return; read(pointAt(e), e.pointerType !== 'mouse'); };
    canvas.onpointerdown = e => { if (e.pointerType !== 'mouse') read(pointAt(e), true); };
    canvas.onclick = e => { if (this.#curveAt?.pinned && (e as PointerEvent).pointerType === 'mouse') read(-1, false); else read(pointAt(e), true); };
    canvas.onpointerleave = e => { if (e.pointerType === 'mouse' && !this.#curveAt?.pinned) read(-1, false); };
    canvas.onkeydown = e => {
      const at = this.#curveAt?.i ?? -1, last = curve.t.length - 1;
      const next = e.key === 'ArrowLeft' ? Math.max(0, at < 0 ? last : at - 1) : e.key === 'ArrowRight' ? Math.min(last, at + 1) : e.key === 'Home' ? 0 : e.key === 'End' ? last : null;
      if (next !== null) { e.preventDefault(); read(next, true); }
      else if (e.key === 'Escape' && this.#curveAt) { e.preventDefault(); e.stopPropagation(); read(-1, false); }
    };
    paint();
  }
  /** Our BTC positions on the curve's time axis: small ticks. */
  #ticks(): number[] {
    const times = this.#rows().flatMap(r => r.life ? [r.life.t] : []);
    if (this.#clicked?.live) times.push(this.#clicked.life.t);
    return times;
  }

  #stance(body: HTMLElement): void {
    const acc = this.#account;
    if (!acc || acc === 'waiting' || !acc.positions.length) return;
    const s = stance(acc.positions), lead = s.net >= 0 ? t('Net long {usd}', { usd: `$${usdText(s.net)}` }) : t('Net short {usd}', { usd: `$${usdText(-s.net)}` });
    const line = el('button', { type: 'button', class: 'trader-stance', tip: t('Open now: what Hyperliquid says the account holds') },
      `${lead} · ${t('long {long}, short {short}', { long: `$${usdText(s.long)}`, short: `$${usdText(s.short)}` })} · ${tn(s.coins, '{n} coin', '{n} coins')}`);
    line.onclick = () => { this.#tab = 'open'; this.#stopWhy(); this.#render(); };
    body.append(line);
  }

  #tabs(body: HTMLElement): void {
    const rows = this.#rows(), acc = this.#account, open = acc && acc !== 'waiting' ? acc.positions.length : null;
    body.append(segmented([['record', t('BTC record ({n})', { n: String(this.#answer?.total ?? rows.length) })], ['open', open === null ? t('Open now') : t('Open now ({n})', { n: String(open) })]], this.#tab, v => { this.#tab = v as 'record' | 'open'; this.#stopWhy(); this.#render(); }));
    if (this.#tab === 'open') { this.#openNow(body); return; }
    const only = switchRow(t('Only this trader'), t('Dim every other position on the map'), this.deps.only.get(), on => { this.deps.only.set(on); this.#tell(); });
    body.append(el('p', { class: 'panel-note', textContent: t('Since our record began · seen at checks 25 to 60 minutes apart · positions held under about an hour can be missing') }), only);
    if (!rows.length) { body.append(el('p', { class: 'panel-note', textContent: t('No BTC positions recorded at our periodic checks.') })); return; }
    const list = el('div', { class: 'trader-rows', role: 'list' });
    for (const r of rows.slice(0, this.#shown)) this.#appendRow(list, r, false);
    body.append(list);
    if (rows.length > this.#shown) { const more = el('button', { type: 'button', class: 'trader-more', textContent: tn(rows.length - this.#shown, 'Show {n} more', 'Show {n} more') }); more.onclick = () => { this.#shown += ROWS_AT_FIRST * 2; this.#render(); }; body.append(more); }
    if (this.#answer && this.#answer.total > rows.length) body.append(el('p', { class: 'panel-note', textContent: t('The newest {n} are listed.', { n: String(rows.length) }) }));
    // The selected row in sight once, when it is chosen: a refill as days come in leaves the list where it was scrolled.
    if (this.#selected && this.#scrolledTo !== this.#selected) {
      const want = this.#selected;
      requestAnimationFrame(() => { const row = list.querySelector('.trader-row.on'); if (row && list.isConnected) { row.scrollIntoView({ block: 'nearest' }); this.#scrolledTo = want; } });
    }
  }

  /** Clicked live-trades position shown above the wallet's card, separate from the periodic-check BTC record. */
  #appendLiveRow(body: HTMLElement, c: Clicked, liveId: number): void {
    const key = liveKey(liveId), on = this.#selected === key, life = c.life, long = life.side > 0;
    const { status, facts } = liveRowFacts(life);
    const row = el('div', { class: `trader-row${on ? ' on' : ''}` });
    const head = el('div', { class: 'trader-row-head' },
      el('span', { class: long ? 'trader-long' : 'trader-short', textContent: long ? t('Long') : t('Short') }),
      el('span', { textContent: clock(life.t, true) }),
      el('span', { class: 'trader-muted', textContent: sizeText(life.most, life.entry) }),
      el('b', { textContent: status }));
    row.append(head);
    if (on) {
      const grid = el('dl', { class: 'trader-facts' });
      for (const [k, v] of facts) grid.append(el('dt', { textContent: k }), el('dd', { textContent: v }));
      row.append(grid);
      const actions = el('div', { class: 'trader-actions' });
      const go = el('button', { type: 'button', textContent: t('Show on map') });
      go.onclick = () => { this.deps.show(life); };
      actions.append(go);
      row.append(actions);
    } else {
      row.onclick = e => { if ((e.target as HTMLElement).closest('button')) return; this.#selected = key; this.#stopWhy(); this.#render(); this.#tell(); };
    }
    body.append(row);
  }

  #appendRow(list: HTMLElement, r: RecordRow, alone: boolean): void {
    const key = lifeKey(r.key), on = key === this.#selected, life = r.life;
    const row = el('div', { class: `trader-row${on ? ' on' : ''}`, role: 'listitem' });
    if (!life) { row.append(el('span', { class: 'trader-muted', textContent: this.#missing(r.key.day) })); list.append(row); return; }
    const long = life.side > 0, end = life.end, profit = closeProfit(life), shut = closedAt(life);
    const head = el('div', { class: 'trader-row-head' },
      el('span', { class: long ? 'trader-long' : 'trader-short', textContent: long ? t('Long') : t('Short') }),
      el('span', { textContent: clock(life.t, true) }),
      el('span', { class: 'trader-muted', textContent: sizeText(life.most, life.entry) }),
      el('b', { textContent: end ? profit === null ? t('closed') : `≈ ${profitText(profit)}` : t('Open') }));
    row.append(head);
    if (on || alone) {
      const facts: [string, string][] = [[t('Average entry'), priceText(life.entry, 1)], [t('Largest size'), sizeText(life.most, life.entry)]];
      // The profit is of the size held at the last check before it closed: said where that is not the largest.
      const atClose = sizeText(life.coins, life.entry);
      if (end && atClose !== sizeText(life.most, life.entry)) facts.push([t('Size at close'), atClose]);
      if (life.steps.length) facts.push([t('Added'), tn(life.steps.length, 'once', '{n} times')]);
      if (end) facts.push([t('Closed between'), t('{from} and {to}', { from: clock(end.from, true), to: clock(end.to, true) })], [t('Price then'), end.price === null ? '–' : `≈ ${priceText(end.price, 1)}`]);
      if (shut !== null) facts.push([t('Held for'), lastedText(shut - life.t)]);
      const grid = el('dl', { class: 'trader-facts' });
      for (const [k, v] of facts) grid.append(el('dt', { textContent: k }), el('dd', { textContent: v }));
      row.append(grid);
      const actions = el('div', { class: 'trader-actions' });
      const go = el('button', { type: 'button', textContent: t('Show on map') }); go.onclick = () => { this.deps.show(life); };
      actions.append(go);
      if (end && end.price !== null) { const why = el('button', { type: 'button', textContent: t('Why ≈?') }); why.onclick = () => { this.#startWhy(key, life, row); }; actions.append(why); }
      row.append(actions);
      // A "Why ≈?" under way stays with its row through a refill (a day's file or Hyperliquid's answer that came in).
      if (this.#why?.key === key) row.append(this.#why.box);
    }
    // A press on the selected row (its facts, its drawing) changes nothing; on another row it selects that one.
    if (!alone && !on) row.onclick = e => { if ((e.target as HTMLElement).closest('button')) return; this.#selected = key; this.#stopWhy(); this.#render(); this.#tell(); };
    list.append(row);
  }
  /** Why a listed position has no row. */
  #missing(day: string): string {
    const why = this.#answer ? missingWhy(day, this.#answer, this.#files, this.#reading, this.#failedDays, d => this.deps.source.lives.holds(d)) : 'older';
    return why === 'small' ? t('{day} · not kept (closed under $10K)', { day })
      : why === 'reading' ? t('{day} · reading…', { day })
      : why === 'unread' ? t('{day} · could not be read', { day })
      : t('{day} · not read here', { day });
  }

  #openNow(body: HTMLElement): void {
    const acc = this.#account;
    if (acc === 'waiting') { body.append(el('p', { class: 'panel-note', textContent: t('Waiting for Hyperliquid') })); return; }
    const refresh = el('button', { type: 'button', class: 'trader-more', textContent: t('Refresh') });
    refresh.onclick = () => { const a = this.#answer?.address ?? this.#wallet; if (!a) return; this.deps.source.refresh(a); this.#askHyperliquid(a, this.#curves === null); this.#render(); };
    if (!acc) { body.append(el('p', { class: 'panel-note' }, t('Hyperliquid did not answer.'), ' ', refresh)); return; }
    const ago = Date.now() - acc.at;
    body.append(el('p', { class: 'panel-note' }, ago < 5_000 ? t('Just checked') : t('Checked {ago} ago', { ago: lastedText(ago) }), ' ', refresh));
    if (!acc.positions.length) { body.append(el('p', { class: 'panel-note', textContent: t('No open positions.') })); return; }
    const table = el('table', { class: 'trader-open' });
    table.append(el('tr', {}, ...[t('Coin'), t('Side'), t('Size'), t('Leverage'), t('Unrealized'), t('Entry'), t('Liquidation')].map(h => el('th', { textContent: h }))));
    for (const p of acc.positions) {
      const long = p.side > 0;
      table.append(el('tr', {},
        el('td', { textContent: p.coin }),
        el('td', { class: long ? 'trader-long' : 'trader-short', textContent: long ? t('Long') : t('Short') }),
        el('td', { textContent: `$${usdText(p.usd)}` }),
        el('td', { textContent: Number.isFinite(p.leverage) ? `${p.leverage}× ${p.cross ? t('Cross') : t('Isolated')}` : '–' }),
        el('td', { textContent: profitText(p.pnl) }),
        el('td', { textContent: priceText(p.entry) }),
        el('td', { textContent: p.liq === null ? '–' : priceText(p.liq) })));
    }
    body.append(el('div', { class: 'trader-open-wrap' }, table));
    // Where our BTC circle says open and Hyperliquid holds no BTC position: it closed since our last check.
    const c = this.#clicked;
    if (c && !c.life.end && !acc.positions.some(p => p.coin === 'BTC')) body.append(el('p', { class: 'panel-note', textContent: t('The BTC position clicked has closed since our last check.') }));
  }

  /** "Why ≈?": the price between the two checks a position closed between, and its profit with it, ending on the range. */
  #startWhy(key: string, life: Life, row: HTMLElement): void {
    this.#stopWhy();
    const box = el('div', { class: 'trader-why' });
    row.append(box);
    this.#why = { key, frame: 0, box, life, tries: 0 };
    this.#drawWhy();
    // The panel is as tall as its contents now make it, and the drawing in sight (the panel is the one thing that scrolls).
    this.#panel?.reposition(); box.scrollIntoView({ block: 'nearest' });
  }
  #drawWhy(): void {
    const why = this.#why;
    if (!why) return;
    const { box, life } = why, end = life.end!, canvas = el('canvas', { class: 'trader-why-plot' }), words = el('p', { class: 'panel-note' });
    box.replaceChildren(canvas, words);
    // Asked again as the minutes come in, a few times at most (a stretch over two reads comes in two parts; a read that never ends is said).
    const bars = this.deps.minutes(end.from, end.to, () => { if (this.#why === why && why.tries < WHY_TRIES) { why.tries++; this.#drawWhy(); } });
    const span = { from: clock(end.from, true), to: clock(end.to, true) };
    if (bars === null) { words.textContent = why.tries >= WHY_TRIES ? t('The prices of those minutes could not be read: the close lies between {from} and {to}.', span) : t('Reading the prices of those minutes…'); return; }
    if (bars === false) { words.textContent = t('The prices of those minutes could not be read: the close lies between {from} and {to}.', span); return; }
    const from = Math.floor(end.from / 60_000) * 60_000, path: (readonly number[])[] = [];
    for (const b of bars) {
      const [t0, o, h, l, c] = b;
      if (t0 === undefined || t0 < from || t0 >= end.to || !price(h) || !price(l) || l > h) continue;
      path.push([t0, price(o) ? o : price(c) ? c : h, h, l, price(c) ? c : price(o) ? o : h]);
    }
    let lo = Infinity, hi = -Infinity;
    for (const b of path) { lo = Math.min(lo, b[3]!); hi = Math.max(hi, b[2]!); }
    const range = path.length ? closeRange(life, lo, hi) : null;
    if (!range) { words.textContent = t('The prices of those minutes are not held: the close lies between {from} and {to}.', span); return; }
    const say = (): void => { words.textContent = t('It closed between {from} and {to}; at the prices traded then, its profit was between {lo} and {hi}.', { ...span, lo: profitText(range.from), hi: profitText(range.to) }); };
    const start = performance.now(), draw = (now: number): void => {
      if (this.#why !== why) return;
      const k = still() ? 1 : Math.min(1, (now - start) / ANIMATION_MS);
      // A refill moves the box into the new row at once; a box no row took (its row went out of the list) is let go.
      if (!canvas.isConnected) { this.#stopWhy(); return; }
      paintWhy(canvas, life, path, k, this.deps.palette());
      if (k < 1) why.frame = requestAnimationFrame(draw); else say();
    };
    why.frame = requestAnimationFrame(draw);
  }
  #stopWhy(): void { if (this.#why) { cancelAnimationFrame(this.#why.frame); this.#why.box.remove(); } this.#why = null; }
}

const CURVE_PAD = 6;
/** The moment under `px` of a curve drawn `w` wide (its own padding, as `paintCurve` lays it out). */
export const curveTimeAt = (c: Curve, px: number, w: number): number => {
  const t0 = c.t[0] ?? 0, t1 = c.t[c.t.length - 1] ?? 0;
  return w > 2 * CURVE_PAD ? t0 + Math.min(1, Math.max(0, (px - CURVE_PAD) / (w - 2 * CURVE_PAD))) * (t1 - t0) : t0;
};
/** The line over the curve: the span's first and last moments at rest; the point read's moment, profit, equity then, and how far under the high so far. */
export function curveReading(c: Curve, i: number | null): string {
  const n = c.t.length;
  if (!n) return '';
  if (i === null || i < 0 || i >= n) return n > 1 ? `${clockYear(c.t[0]!)} – ${clockYear(c.t[n - 1]!)}` : clockYear(c.t[0]!);
  const equity = c.e?.[i] ?? null, high = fromHigh(c, i);
  return [clockYear(c.t[i]!), t('PnL {value}', { value: profitText(c.v[i]!) }), t('Equity {value}', { value: equity === null ? '—' : `$${usdText(equity)}` }),
    high.drop < 0 ? t('From high {value}', { value: profitText(high.drop) }) : t('At high')].join(' · ');
}

/** The profit curve: one neutral line, a solid zero, the stretch below it hatched; small ticks under it where our BTC positions were first seen; the point read a dot on a hairline, the high it is measured from a hollow ring. */
function paintCurve(canvas: HTMLCanvasElement, c: Curve, p: Palette, ticks: readonly number[], at: number | null = null): void {
  const dpr = pixelRatio(), w = canvas.clientWidth || 360, h = canvas.clientHeight || 96;
  canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext('2d'); if (!ctx) return;
  ctx.scale(dpr, dpr);
  let lo = 0, hi = 0;
  for (const v of c.v) { if (v < lo) lo = v; if (v > hi) hi = v; }
  const t0 = c.t[0]!, t1 = c.t[c.t.length - 1]!, pad = CURVE_PAD, foot = 8;
  const x = (t: number): number => t1 > t0 ? pad + (t - t0) / (t1 - t0) * (w - 2 * pad) : w / 2, y = (v: number): number => hi > lo ? pad + (hi - v) / (hi - lo) * (h - 2 * pad - foot) : (h - foot) / 2;
  ctx.strokeStyle = p.muted; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(pad, Math.round(y(0)) + 0.5); ctx.lineTo(w - pad, Math.round(y(0)) + 0.5); ctx.stroke();
  // Below zero: hatched, so it reads without a colour.
  ctx.save(); ctx.beginPath(); ctx.rect(0, y(0), w, h); ctx.clip();
  ctx.beginPath(); c.t.forEach((t, i) => { if (i) ctx.lineTo(x(t), y(c.v[i]!)); else ctx.moveTo(x(t), y(c.v[i]!)); }); ctx.lineTo(x(t1), y(0)); ctx.lineTo(x(t0), y(0)); ctx.closePath(); ctx.clip();
  ctx.strokeStyle = p.muted; ctx.globalAlpha = 0.5; for (let k = -h; k < w; k += 5) { ctx.beginPath(); ctx.moveTo(k, h); ctx.lineTo(k + h, 0); ctx.stroke(); }
  ctx.restore();
  ctx.strokeStyle = p.text; ctx.lineWidth = 1.5; ctx.beginPath(); c.t.forEach((t, i) => { if (i) ctx.lineTo(x(t), y(c.v[i]!)); else ctx.moveTo(x(t), y(c.v[i]!)); }); ctx.stroke();
  ctx.strokeStyle = p.muted; ctx.lineWidth = 1;
  for (const t of ticks) if (t >= t0 && t <= t1) { const tx = Math.round(x(t)) + 0.5; ctx.beginPath(); ctx.moveTo(tx, h - foot + 2); ctx.lineTo(tx, h - 1); ctx.stroke(); }
  if (at === null || at < 0 || at >= c.t.length) return;
  const ax = x(c.t[at]!), ay = y(c.v[at]!), high = fromHigh(c, at);
  ctx.strokeStyle = p.muted; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(Math.round(ax) + 0.5, pad - 2); ctx.lineTo(Math.round(ax) + 0.5, h - foot); ctx.stroke();
  if (high.drop < 0) { ctx.strokeStyle = p.text; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(x(c.t[high.at]!), y(c.v[high.at]!), 3, 0, Math.PI * 2); ctx.stroke(); }
  ctx.fillStyle = p.text; ctx.strokeStyle = p.panel; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(ax, ay, 4, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
}

/** "Why ≈?": the minutes between the two checks drawn up to `k` of the way, the entry dashed, the profit at the moment reached written by it. */
function paintWhy(canvas: HTMLCanvasElement, life: Life, path: readonly (readonly number[])[], k: number, p: Palette): void {
  const dpr = pixelRatio(), w = canvas.clientWidth || 340, h = canvas.clientHeight || 90;
  canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext('2d'); if (!ctx) return;
  ctx.scale(dpr, dpr);
  let lo = life.entry, hi = life.entry;
  for (const b of path) { if (b[3]! < lo) lo = b[3]!; if (b[2]! > hi) hi = b[2]!; }
  const pad = 8, n = path.length;
  const x = (i: number): number => pad + (n > 1 ? i / (n - 1) : 0.5) * (w - 2 * pad - 70), y = (v: number): number => pad + (hi - v) / Math.max(1e-9, hi - lo) * (h - 2 * pad);
  ctx.strokeStyle = p.muted; ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.moveTo(pad, y(life.entry)); ctx.lineTo(w - pad - 70, y(life.entry)); ctx.stroke(); ctx.setLineDash([]);
  const upto = Math.max(1, Math.round(k * n));
  // The minutes' highs and lows as a band, the closes as the line.
  ctx.fillStyle = p.muted; ctx.globalAlpha = 0.25;
  for (let i = 0; i < upto; i++) { const b = path[i]!; ctx.fillRect(x(i) - 1.5, y(b[2]!), 3, Math.max(1, y(b[3]!) - y(b[2]!))); }
  ctx.globalAlpha = 1; ctx.strokeStyle = p.text; ctx.lineWidth = 1.5; ctx.beginPath();
  for (let i = 0; i < upto; i++) { const c = path[i]![4]!; if (i) ctx.lineTo(x(i), y(c)); else ctx.moveTo(x(i), y(c)); }
  ctx.stroke();
  const last = path[upto - 1]!, at = last[4]!, made = life.side * life.coins * (at - life.entry);
  ctx.fillStyle = p.text; ctx.font = '11px system-ui, sans-serif'; ctx.textBaseline = 'middle';
  ctx.fillText(`≈ ${profitText(made)}`, Math.min(w - 68, x(upto - 1) + 6), Math.max(pad + 6, Math.min(h - pad - 6, y(at))));
}

