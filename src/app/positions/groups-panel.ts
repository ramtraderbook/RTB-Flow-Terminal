/**
 * Trader groups (Plus, BTC only): the pop-up the positions pane's **Groups** button opens. Which group of traders did something unusual for
 * itself in the last 24 hours: each group's net buying or selling against its own median 24-hour move over the 28 days before.
 *
 * One ladder of eight groups, told apart by what they made or lost or by the size of their account. A bar leaves the middle to the left for
 * selling and to the right for buying, its length how many of the group's usual days it makes; the shaded middle (`USUAL_TO`) is the usual
 * range, so what stands out is what sticks out of it. One sentence says the chosen group (the most unusual at first), and the chart draws that
 * group's 24 hours along its foot (group-strip.ts): a press on a row chooses, pointing at one previews.
 *
 * The two ways to group are the same traders dealt anew, and a change of it is seen to be that: the eight marks gather into one pile and are
 * dealt to the new rows (Karl, 2026-12-08: no one should have to think what the buttons do). Motion runs once, on a press or as figures first
 * come; a refresh moves nothing.
 */
import { el } from '../dom.ts';
import { clock, timeZone, usd, zoneName, type TimeZone } from '../format.ts';
import { hlTag, traderName } from '../hl-sides.ts';
import { nicknamesOn, setNicknames } from '../trader-names.ts';
import { t } from '../i18n.ts';
import { openPanel, type Panel } from '../ui.ts';
import { amount, inCoins, signedAmount } from '../units.ts';
import { replaying } from '../replay/clock.ts';
import { UNUSUAL_MIN_COVER, UNUSUAL_TIMES, flowBandOrder, type FlowSplit, type GroupFlows, type UnusualBand, type UnusualResult } from '../group-flows.ts';
import { stripBarsOf } from './group-strip.ts';
import type { Positions } from './positions.ts';

/** A group stands out from this many of its usual days (`UnusualResult.lead` too); the ladder's end is twice that. */
const USUAL_TO = UNUSUAL_TIMES;
const SCALE_TO = 2 * USUAL_TO;

/** Label for the positions pane's header button: plain "Groups", or with the most unusual band when >= 2×. */
export function groupsButtonText(res: UnusualResult, coins = false): string {
  if (res.status === 'ok' && res.lead && res.lead.times !== null) {
    const shown = coins ? res.lead.netCoin : res.lead.net;
    const dir = shown >= 0 ? t('buying') : t('selling');
    return `${t('Groups')} · ${hlTag(res.lead.key)} ${dir} ${res.lead.times.toFixed(1)}×`;
  }
  return t('Groups');
}

export { traderName };

/** Formatted figure and tone for one group. */
export function groupRowFigure(band: UnusualBand, coins: boolean): { text: string; tone: 'buy' | 'sell' | 'flat'; bold: boolean } {
  const shown = coins ? band.netCoin : band.net;
  const amt = signedAmount(shown);
  const text = band.times !== null ? `${amt} · ${band.times.toFixed(1)}×` : amt;
  const tone: 'buy' | 'sell' | 'flat' = shown > 0 ? 'buy' : shown < 0 ? 'sell' : 'flat';
  return { text, tone, bold: band.times !== null && band.times >= USUAL_TO };
}

/** How far from the middle a bar reaches, as a share of its half of the track: the ladder's end where the group did more than it holds. */
export const ladderReach = (times: number | null): number => times === null ? 0 : Math.min(1, times / SCALE_TO);

/** A group of the panel's on the chart: the row a mouse is on (`pointed`), else the chosen one. */
export interface PanelBand { split: FlowSplit; key: string; pointed: boolean }

type PanelState = 'ok' | 'loading' | 'no-answer' | 'no-history' | 'old' | 'incomplete';
/** `stands`: the chosen group is said (pressed, or unusual); else that none stands out. */
interface PanelSnap { sig: string; split: FlowSplit; coins: boolean; tz: TimeZone; state: PanelState; res: UnusualResult; chosen: string; stands: boolean }

/** What the panel says while too little of the last 24 hours is held: how much is, how much it takes, and when that should be (to the hour). */
export function incompleteText(res: Extract<UnusualResult, { status: 'incomplete' }>): string {
  const hour = 3_600_000, back = Math.ceil(res.back / hour) * hour;
  return t('Only {n} of the last 24 hours have data, and this comparison needs {needed}. It should be back around {time}.',
    { n: Math.floor(res.covered * 24), needed: Math.ceil(UNUSUAL_MIN_COVER * 24), time: `${clock(back, true)} ${zoneName(timeZone(), back)}` });
}

// ---- the marks -------------------------------------------------------------------------------------------------------------------------

const SVG = 'http://www.w3.org/2000/svg';
type Shape = readonly [tag: string, attributes: Readonly<Record<string, string | number>>];
function svg(size: number, ...shapes: readonly Shape[]): SVGSVGElement {
  const root = document.createElementNS(SVG, 'svg');
  root.setAttribute('viewBox', '0 0 20 20'); root.setAttribute('width', String(size)); root.setAttribute('height', String(size)); root.setAttribute('aria-hidden', 'true');
  for (const [tag, attributes] of shapes) {
    const shape = document.createElementNS(SVG, tag);
    for (const [name, value] of Object.entries(attributes)) shape.setAttribute(name, String(value));
    root.append(shape);
  }
  return root;
}
/** A triangle up (made) or down (lost), larger for more. */
const triangle = (cx: number, cy: number, r: number, up: boolean): Shape => ['polygon', { points: up ? `${cx},${cy - r} ${cx + r},${cy + r * 0.75} ${cx - r},${cy + r * 0.75}` : `${cx},${cy + r} ${cx + r},${cy - r * 0.75} ${cx - r},${cy - r * 0.75}` }];
const disc = (cx: number, cy: number, r: number): Shape => ['circle', { cx, cy, r }];
/** The mark of row `i` of eight: the most made first and the most lost last, or the largest account first. */
const markOf = (split: FlowSplit, i: number): SVGSVGElement => svg(18, split === 'pnl' ? triangle(10, 10, 3.5 + 1.6 * (i < 4 ? 3 - i : i - 4), i < 4) : disc(10, 10, 9 - 0.8 * i));
const buttonMark = (split: FlowSplit): SVGSVGElement => split === 'pnl' ? svg(15, triangle(5, 8, 4.6, true), triangle(15, 12, 4.6, false)) : svg(15, disc(4, 13, 3), disc(13.5, 10.5, 5.8));

const reduced = (): boolean => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const EASE = 'cubic-bezier(.2,.8,.25,1)';
/** How long the marks take to gather and to be dealt, and each after the one before it. */
const GATHER_MS = 180, DEAL_MS = 300, EACH_MS = 18;
/** How long the pointer rests on a row before the chart shows its group, and off the rows before it shows the chosen one again. */
const HOVER_MS = 60, AWAY_MS = 120;

export class GroupsPanel {
  #panel: Panel | null = null;
  #signature = '';
  /** The group pressed, for each way to group. */
  #pressed: Partial<Record<FlowSplit, string>> = {};
  #hovered: string | null = null;
  #hoverTimer = 0;
  /** What the next drawing plays: the marks dealt (opened, or grouped another way), the bars grown (the figures' first coming), or nothing. */
  #play: 'deal' | 'grow' | '' = '';
  #grown = false;
  #placed = false;
  #framed = '';
  /** The timer of the marks being gathered; nothing is redrawn meanwhile. */
  #gathering = 0;

  /**
   * Told the group on the chart, the row `pointed` at or else the chosen one (its split and band key; null: none): the pane lights its position
   * circles (group-circles.ts), and Market orders frames its lane.
   */
  onHover: ((band: PanelBand | null) => void) | null = null;
  /**
   * A row or a lane's tag was pressed: the newest choice on the chart, so the pane and Flow history let go of theirs. Opening the panel is none, nor is
   * pointing at a row: the group it opens on is lit only while nothing else is held (`PositionsPane`).
   */
  onChoose: (() => void) | null = null;

  constructor(private readonly positions: Positions, private readonly flows: GroupFlows) {}

  get open(): boolean { return this.#panel !== null; }

  #available(): boolean {
    return this.positions.offered && this.positions.env.coin() === 'BTC' && !this.positions.env.replay() && !replaying();
  }

  /** Open or close by `anchor`; with `key` (a lane's tag pressed: a group of the split the lanes show), open on that group, or turn an open panel to it. */
  toggle(anchor: HTMLElement, key?: string): void {
    if (this.#panel && key) { this.#choose(key); return; }
    if (this.#panel?.anchor === anchor) { this.#panel.close(); return; }
    if (!this.#available()) { this.#panel?.close(); return; }
    this.#signature = ''; this.#pressed = key ? { [this.positions.prefs.value.groupsSplit]: key } : {}; this.#hovered = null; this.#grown = this.#placed = false; this.#play = 'deal';
    this.flows.ensureRecent(Date.now(), () => this.sync());
    const snap = this.#snapshot(Date.now());
    this.#panel = openPanel(
      anchor,
      // It stays while one works on the chart, which it draws on.
      { title: t('Trader groups · position change between snapshots'), width: 480, align: 'right', stays: true, onClose: () => this.#closed() },
      (_tools, body) => this.#build(body, snap),
    );
    this.#over = null; this.#split = snap.split;
    for (const on of ['pointermove', 'pointerleave'] as const) this.#panel.body.addEventListener(on, e => { this.#moved(e); });
    this.#strip(snap);
    if (key) this.onChoose?.();
  }

  #closed(): void {
    this.#panel = null; this.#signature = '';
    clearTimeout(this.#hoverTimer); clearTimeout(this.#gathering); this.#gathering = 0;
    this.positions.setStrip(null);
    this.#frame(null);
  }
  #frame(band: PanelBand | null): void {
    const key = band ? `${band.split}|${band.key}|${band.pointed}` : '';
    if (this.#framed === key) return;
    this.#framed = key;
    this.onHover?.(band);
  }

  close(): void { this.#panel?.close(); }

  /** The split of the rows drawn last: it is one setting with the pane's header, so it changes there as well as here. */
  #split: FlowSplit | null = null;
  /** Redraw the open panel only when its data, units, clock, split or chosen group actually changed. */
  sync(): void {
    if (!this.#panel || this.#gathering) return;
    if (!this.#available()) { this.#panel.close(); return; }
    const snap = this.#snapshot(Date.now());
    if (snap.split !== this.#split) { this.#split = snap.split; this.#unpoint(); }
    if (snap.sig !== this.#signature) this.#panel.render((_tools, body) => this.#build(body, snap));
    this.#strip(snap);
  }

  #snapshot(now: number): PanelSnap {
    const split = this.positions.prefs.value.groupsSplit, coins = inCoins(), tz = timeZone();
    const res = this.flows.unusual(now, split);
    const state: PanelState = res.status === 'ok' ? 'ok'
      : this.flows.recentLoading(now) ? 'loading'
      : this.flows.refused || this.flows.failedRecent(now) ? 'no-answer'
      : res.status === 'no-history' ? 'no-history'
      : res.status === 'old' ? 'old'
      : 'incomplete';
    const detail = res.status === 'ok'
      ? [res.asOf, res.bands.map(b => [b.key, Math.round(b.net), coins ? b.netCoin.toPrecision(4) : '', b.times === null ? '' : b.times.toFixed(2)])]
      : res.status === 'old' ? [res.asOf]
      : res.status === 'incomplete' ? [Math.floor(res.covered * 24), Math.ceil(res.back / 3_600_000)]
      : [];
    const pressed = this.#pressed[split];
    const most = res.status === 'ok' ? res.lead ?? res.bands.reduce((a, b) => (b.times ?? 0) > (a.times ?? 0) ? b : a) : null;
    const chosen = pressed ?? most?.key ?? flowBandOrder(split)[0]!.key;
    return { sig: JSON.stringify([split, coins, tz, state, nicknamesOn(), split === 'size' ? this.positions.sized : this.positions.banded, chosen, pressed !== undefined, detail]), split, coins, tz, state, res, chosen, stands: pressed !== undefined || (res.status === 'ok' && res.lead !== null) };
  }

  /** The group pointed at, or else the chosen one, on the chart, its day along the foot, and its lane framed in Market orders. */
  #strip(snap: PanelSnap): void {
    if (!this.#panel) return;
    // A row pointed at counts only among the groups shown: the split can be changed in the pane's header too, with the mouse still on its way there.
    const order = flowBandOrder(snap.split), at = order.find(b => b.key === this.#hovered) ?? null, band = at ?? order.find(b => b.key === snap.chosen) ?? order[0]!;
    const day = stripBarsOf(this.flows.recentDays(Date.now()), snap.split, band.index, snap.coins), drawn = day !== null && day.bars.length > 0;
    this.positions.setStrip(drawn ? {
      key: `${traderName(band.key)}|${day.to}|${day.bars.length}|${snap.coins}`, from: day.from, to: day.to, bars: day.bars, tone: day.net > 0 ? 1 : day.net < 0 ? -1 : 0,
      caption: `${traderName(band.key)} · ${t('last 24 hours')} · ${signedAmount(day.net)}`,
    } : null);
    this.#frame(at || drawn || snap.stands ? { split: snap.split, key: band.key, pointed: at !== null } : null);
    // Once, where the chart's strip is known: beside it, so the pop-up never lies over what it draws.
    if (drawn && !this.#placed) {
      this.#placed = true;
      const box = this.positions.stripBox?.(day.from, day.to);
      if (box) this.#panel.placeNear(box);
    }
  }

  /** The group chosen is the one shown, also while the pointer rests on another row: the arrow keys step from row to row under it. */
  #choose(key: string): void { this.#unpoint(); this.#pressed[this.positions.prefs.value.groupsSplit] = key; this.sync(); this.onChoose?.(); }
  /**
   * The row the mouse moved onto last. Read from its moves over the panel, never from rows coming under a pointer at rest: every choice and every new
   * figure draws the rows again, and the browser then says the pointer entered the one it happens to be on (or never says it left the one that went).
   */
  #over: string | null = null;
  /** No row is pointed at until the mouse moves again: a group was chosen, or the rows are another split's. */
  #unpoint(): void { clearTimeout(this.#hoverTimer); this.#hovered = this.#over = null; }
  #moved(e: PointerEvent): void {
    if (e.pointerType !== 'mouse') return;
    const on = e.type === 'pointermove';
    // The rows on their way out are the other split's: where the mouse went meanwhile is read once the new ones stand.
    if (this.#gathering) this.#came = on ? { x: e.clientX, y: e.clientY } : null;
    else this.#point(on && e.target instanceof Element ? e.target : null);
  }
  #came: { x: number; y: number } | null = null;
  #point(on: Element | null): void {
    const key = on?.closest<HTMLElement>('.gf-row')?.dataset.focus?.slice('gf-row:'.length) ?? null;
    if (key !== this.#over) { this.#over = key; this.#hover(key); }
  }
  #hover(key: string | null): void {
    clearTimeout(this.#hoverTimer);
    this.#hoverTimer = window.setTimeout(() => {
      if (this.#hovered === key || !this.#panel) return;
      this.#hovered = key;
      this.#strip(this.#snapshot(Date.now()));
    }, key ? HOVER_MS : AWAY_MS);
  }

  /** Grouped another way: the marks gather into one pile, and the new rows are dealt from it. */
  #regroup(split: FlowSplit): void {
    const prefs = this.positions.prefs;
    if (split === prefs.value.groupsSplit || this.#gathering || !this.#panel) return;
    clearTimeout(this.#hoverTimer); this.#came = null;
    const body = this.#panel.body, still = reduced();
    const after = (): void => {
      this.#gathering = 0; this.#signature = '';
      this.#play = still ? '' : 'deal';
      prefs.set({ groupsSplit: split });
      this.sync();
      if (this.#came) { const { x, y } = this.#came; this.#came = null; this.#point(document.elementFromPoint(x, y)); }
    };
    if (still) { after(); return; }
    for (const b of body.querySelectorAll<HTMLElement>('.gf-seg button')) { const on = b.dataset.split === split; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); }
    this.#pile(body, (mark, dy) => mark.animate([{ transform: 'none' }, { transform: `translateY(${dy}px)` }], { duration: GATHER_MS - 20, easing: 'cubic-bezier(.5,0,.75,.4)', fill: 'forwards' }));
    for (const x of body.querySelectorAll('.gf-name, .gf-times')) x.animate([{ opacity: 1 }, { opacity: 0 }], { duration: GATHER_MS - 20, easing: 'ease-in', fill: 'forwards' });
    body.querySelector('.gf-row.on')?.classList.remove('on');
    for (const x of body.querySelectorAll('.gf-bar')) x.animate([{ transform: 'none' }, { transform: 'scaleX(0)' }], { duration: 170, easing: 'ease-in', fill: 'forwards' });
    this.#gathering = window.setTimeout(after, GATHER_MS);
  }

  /** Each mark with how far it is from the pile, the middle of the ladder. */
  #pile(body: HTMLElement, move: (mark: Element, dy: number, i: number) => void): void {
    const marks = [...body.querySelectorAll('.gf-mark')], boxes = marks.map(m => m.getBoundingClientRect()), first = boxes[0], last = boxes[boxes.length - 1];
    if (!first || !last) return;
    const middle = (first.top + last.bottom) / 2;
    marks.forEach((mark, i) => move(mark, middle - (boxes[i]!.top + boxes[i]!.bottom) / 2, i));
  }

  #animate(body: HTMLElement): void {
    const play = this.#play;
    this.#play = '';
    if (!play || reduced()) return;
    if (play === 'deal') {
      this.#pile(body, (mark, dy, i) => mark.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration: DEAL_MS, delay: i * EACH_MS, easing: EASE, fill: 'backwards' }));
      body.querySelectorAll('.gf-name').forEach((x, i) => x.animate([{ opacity: 0, transform: 'translateX(-5px)' }, { opacity: 1, transform: 'none' }], { duration: 180, delay: 40 + i * EACH_MS, easing: EASE, fill: 'backwards' }));
    }
    const from = play === 'deal' ? 140 : 0;
    body.querySelectorAll('.gf-bar').forEach((x, i) => x.animate([{ transform: 'scaleX(0)' }, { transform: 'none' }], { duration: 320, delay: from + i * EACH_MS, easing: EASE, fill: 'backwards' }));
    for (const x of body.querySelectorAll('.gf-times')) x.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, delay: from + 60, fill: 'backwards' });
  }

  #note(snap: PanelSnap): string {
    const { state, res } = snap;
    if (state === 'loading') return t('Loading…');
    if (state === 'no-answer') return t('Group flows could not be read.');
    if (state === 'no-history') return t('Not enough history yet.');
    if (res.status === 'old') return t('Group flow data is out of date: the newest snapshot is from {time}.', { time: `${clock(res.asOf, true)} ${zoneName(snap.tz, res.asOf)}` });
    return res.status === 'incomplete' ? incompleteText(res) : t('No group flow data yet.');
  }

  /** The one sentence: the chosen group's day, that none stands out, or why there are no figures. */
  #sentence(snap: PanelSnap): HTMLElement {
    const say = el('div', { class: 'gf-say' }), { res } = snap;
    say.setAttribute('aria-live', 'polite');
    const band = res.status === 'ok' ? res.bands.find(b => b.key === snap.chosen) : undefined;
    if (res.status !== 'ok' || !band) { say.append(el('p', { class: 'gf-note', textContent: this.#note(snap) })); return say; }
    const when = el('span', { class: 'gf-when', textContent: t('24 h to {time}', { time: `${clock(res.asOf)} ${zoneName(snap.tz, res.asOf)}` }) });
    if (!snap.stands) { say.append(el('p', { class: 'gf-who' }, t('All under {n}× their usual day', { n: USUAL_TO }), when), el('p', { class: 'gf-did', textContent: t('No group stands out') })); return say; }
    const net = snap.coins ? band.netCoin : band.net, figure = { amount: amount(Math.abs(net)) };
    const did = net > 0 ? t('Net bought {amount}', figure) : net < 0 ? t('Net sold {amount}', figure) : t('Bought as much as it sold');
    say.append(
      el('p', { class: 'gf-who' }, markOf(snap.split, flowBandOrder(snap.split).findIndex(b => b.key === band.key)), el('b', { textContent: traderName(band.key) }), when),
      el('p', { class: `gf-did gf-${groupRowFigure(band, snap.coins).tone}`, textContent: band.times === null || !net ? did : `${did} · ${t('{n}× its usual day', { n: band.times.toFixed(1) })}` }),
    );
    return say;
  }

  /** What the chart lights of a group pointed at or chosen: true whether one is or not (before any figures none is chosen, and nothing is lit). */
  #litWords(split: FlowSplit): string {
    if (split === 'size' ? this.positions.sized : this.positions.banded) return t('Point at a group or pick it: the positions it still has open light up on the chart.');
    return split === 'size' ? t('No circles: account sizes are not on record for these days.')
      : t('The circles on the chart only tell +PnL from −PnL, not these groups apart, so none light up here.');
  }

  #row(snap: PanelSnap, key: string, i: number, band: UnusualBand | undefined, go: (to: number) => void): HTMLElement {
    const fig = band ? groupRowFigure(band, snap.coins) : null, reach = ladderReach(band?.times ?? null), on = key === snap.chosen, name = traderName(key);
    const track = el('span', { class: 'gf-track' }, el('span', { class: 'gf-zone' }));
    track.setAttribute('aria-hidden', 'true');
    if (fig && fig.tone !== 'flat' && reach > 0) {
      const bar = el('i', { class: `gf-bar gf-${fig.tone}${fig.bold ? ' gf-out' : ''}` });
      bar.style.width = `${(reach * 50).toFixed(2)}%`;
      track.append(bar);
    }
    const row = el('button', { type: 'button', class: on ? 'gf-row on' : 'gf-row', onclick: () => this.#choose(key) },
      el('span', { class: 'gf-mark' }, markOf(snap.split, i)),
      el('span', { class: 'gf-name', textContent: name }),
      track,
      el('span', { class: `gf-times gf-${fig?.tone ?? 'flat'}${fig?.bold ? ' gf-bold' : ''}`, textContent: band ? (band.times === null ? '–' : `${band.times.toFixed(1)}×`) : '' }),
    );
    row.dataset.focus = `gf-row:${key}`; row.tabIndex = on ? 0 : -1;
    row.setAttribute('role', 'radio'); row.setAttribute('aria-checked', String(on));
    row.setAttribute('aria-label', fig ? `${name}: ${fig.text}` : name);
    row.onkeydown = e => {
      const to = e.key === 'ArrowDown' ? i + 1 : e.key === 'ArrowUp' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? 7 : -1;
      if (to < 0) return;
      e.preventDefault();
      go(to);
    };
    return row;
  }

  /** The nicknames, for who wants them all the same. */
  #names(): HTMLElement {
    const box = el('input', { type: 'checkbox', checked: nicknamesOn() });
    box.dataset.focus = 'gf-names'; box.onchange = () => { setNicknames(box.checked); this.sync(); };
    return el('label', { class: 'gf-names' }, box, el('span', {}, el('b', { textContent: t('Nicknames (Money Printer, Giga-Rekt…)') }), el('span', { class: 'gf-names-why', textContent: t('Not recommended: a flattering name makes a group look like one to follow. Our tests found no advantage for any group.') })));
  }

  #build(body: HTMLElement, snap: PanelSnap): void {
    this.#signature = snap.sig;
    const seg = el('div', { class: 'seg gf-seg' });
    seg.setAttribute('role', 'group'); seg.setAttribute('aria-label', t('Group traders by'));
    for (const [split, label] of [['pnl', t('All-time profit')], ['size', t('Account size')]] as const) {
      const on = split === snap.split, b = el('button', { type: 'button', class: on ? 'on' : '', onclick: () => this.#regroup(split) }, buttonMark(split), el('span', { textContent: label }));
      b.dataset.split = split; b.dataset.focus = `gf-split:${split}`; b.setAttribute('aria-pressed', String(on));
      seg.append(b);
    }
    const list = el('div', { class: 'gf-list' }), ends = el('span', { class: 'gf-track' },
      el('span', { class: 'gf-zone', textContent: `${t('usual')} · <${USUAL_TO}×` }), el('span', { class: 'gf-end gf-sell', textContent: `◂ ${t('Selling')}` }), el('span', { class: 'gf-end gf-buy', textContent: `${t('Buying')} ▸` }));
    list.setAttribute('role', 'radiogroup'); list.setAttribute('aria-label', t('Trader groups · position change between snapshots'));
    list.append(el('div', { class: 'gf-ruler' }, el('span', { class: 'gf-pick', textContent: t('Pick a group') }), ends));
    const order = flowBandOrder(snap.split), bands = snap.res.status === 'ok' ? snap.res.bands : null;
    order.forEach(({ key }, i) => list.append(this.#row(snap, key, i, bands?.find(b => b.key === key), to => {
      const next = order[to];
      if (!next) return;
      this.#choose(next.key);
      body.querySelector<HTMLElement>(`[data-focus="gf-row:${next.key}"]`)?.focus({ preventScroll: true });
    })));
    body.append(el('div', { class: 'gf-top' }, el('span', { class: 'gf-by', textContent: t('Group traders by') }), seg), this.#sentence(snap), list, el('p', { class: 'gf-lit', textContent: this.#litWords(snap.split) }), this.#names());
    if (bands && !this.#grown) { this.#grown = true; if (!this.#play) this.#play = 'grow'; }
    this.#animate(body);
  }
}
