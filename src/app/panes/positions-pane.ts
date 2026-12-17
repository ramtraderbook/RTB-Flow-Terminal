import type { Store } from '../store.ts';
import type { View } from '../view.ts';
import { BAR_CUT_H, BAR_CUT_PX, barScale, cutGap } from '../bar-scale.ts';
import { isPhone } from '../device.ts';
import { el } from '../dom.ts';
import { clock } from '../format.ts';
import { HoverCard } from '../hovercard.ts';
import { paintColumn } from './column-read.ts';
import { addTune } from '../pane-tune.ts';
import { helpButton } from '../help.ts';
import { t } from '../i18n.ts';
import { setTip } from '../tip.ts';
import { segmented, sizeControl } from '../ui.ts';
import { SIZE_MAX_USD } from '../sizes.ts';
import { togglePlus } from '../plus/panel.ts';
import { pageNow, replaying } from '../replay/clock.ts';
import { amount, inCoins, signedAmount, unitFloor } from '../units.ts';
import { nicknamesOn } from '../trader-names.ts';
import { wrapText } from '../text-fit.ts';
import { DAY_MS, dayText } from '../positions/format.ts';
import { MIN_SIZES, STRENGTH_EVEN, UNLABELLED_SAID, bandOf, blockAt, blockIn, countScale, dominance, entryHistogram, leadOf, shownEnd, type BlockBar, type PositionsGroup } from '../positions/model.ts';
import { PositionsInspector, blockCard, blockLines, blockTable, blockTime, countText } from '../positions/inspector.ts';
import { GroupsPanel, groupsButtonText, type PanelBand } from '../positions/groups-panel.ts';
import { GroupPick } from '../positions/group-pick.ts';
import { pickOfBand, unreadWords } from '../positions/group-words.ts';
import { QUARTER_MS, ordersStrip, type GroupStrip } from '../positions/group-strip.ts';
import { minSizeTip } from '../positions/toggle.ts';
import type { Positions } from '../positions/positions.ts';
import { LIVE_WINDOWS, type LiveWindow, type PositionsDetail, type PositionsView } from '../positions/settings.ts';
import { SIZE_EDGES, SIZE_EDGES_FINE, SIZE_EDGES_SHORT } from '../positions/detail.ts';
import { blockWords, sizesLines, sizesTable, usualLines, usualTable } from '../positions/detail-table.ts';
import type { GroupFlows } from '../group-flows.ts';
import { LIVE_FLOW_DAYS_KEPT, LIVE_FLOW_PHONE_DAYS, LIVE_FLOW_TAIL_MS, mergeLiveMinutes, type LiveFlowPick, type LiveFlows, type LiveFlowTableRow } from '../live-flows.ts';
import type { FlowSplit, UnusualBand, UnusualResult } from '../group-flows.ts';
import { hlName, traderName } from '../hl-sides.ts';
import { FlowSlotCache, bandIndex, flowAccentFrom, flowEdge, flowLanes, flowStep, inLane, laneAt, laneBoxes, laneFigures, laneOfPick, laneStrength, liveFigures, makersSeen, otherName, samePick, slotCover, unusualLaneBands, unusualSlots, type FlowLane, type FlowSlot, type LaneBox, type LaneMarks, type LiveFigure } from '../live-lanes.ts';
import { unlitWords, type LitAt } from '../positions/group-circles.ts';
import { FlowRangeCard } from '../positions/flow-range-card.ts';
import { laneCardLines, laneRangeLines, laneTableCells, laneTableFoot, laneTableRowCap, laneTableRows, liveCaption, liveText, type LaneRangeHeld } from '../live-lanes-words.ts';
import type { RangeSelection } from '../range/selection.ts';
import type { RangeLine } from '../range/stats.ts';
import { durationText } from '../range/oi-lines.ts';
import { TimePane, setText } from './lower-panes.ts';
import { PaneTable, onPlace, tableInk, tableLines, tableRowCap, titledRowsFit, type TablePlace, type TableSpec } from './pane-table.ts';
import { AXIS_W, leftGutter, type HeatPane } from './heat-pane.ts';

const two = (n: number): string => String(n).padStart(2, '0');
const utcClock = (t: number): string => { const d = new Date(t); return `${two(d.getUTCHours())}:${two(d.getUTCMinutes())}`; };
/** Market orders' lanes shorter than this (four in the pane's first 90 px are 15 px) leave no room on the axis for the scale's two words beside the
 * first lane's live figure: the scale is then said in the header, and every lane keeps its live figure on the axis. */
const SHORT_LANE_PX = 44;
/** The least height of a lane All 8 draws: where its nine lanes would be shorter (the pane's first 90 px gives each about 6 px), the four lanes stay
 * and the header says how to make room. */
const ALL8_MIN_LANE_PX = 11;
/** The live figures' face, and their gap from the now line. */
const MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', LIVE_GAP = 6;
/** The tail, read again, still saying nothing newer after this long is Delayed (it is written every few seconds and cached for 10). */
const LIVE_DELAYED_MS = 60_000, MIN = 60_000;

/**
 * The PnL positions' pane (under the tiers; owner's go-ahead, 2026-12-02), under the map on its time axis: for each 6-hour UTC block, a pair
 * of bars from a zero line, the longs' rising in the buy colour and the shorts' falling in the sell colour (new longs buy, new shorts sell).
 * A bar's outline counts the positions first seen open in the block, its fill those still open at the day's end, on one count scale for the
 * view; today's blocks are provisional (still open at the latest snapshot: dashed and lighter, said beside them with the snapshot's time).
 * A day without files is a gap; a day the record saw only in part says so quietly.
 *
 * Hovering a block lights its dots on the map and dims the rest; a click pins it, Esc lets it go, and the arrow keys step through the blocks
 * while one is pinned. With Table on (the default) the pane says a block's figures in a table (pane-table.ts): the pinned block's, else the one
 * under the pointer, here or on the map, else the newest in view. Pointing at its Longs or Shorts lights that side's bars here and its dots
 * on the map (the pinned block's, else every one), as the Depth pane's rows light their band (Karl, 2026-12-07). With Table off, or where no
 * table fits, the hovered block has the pop-up every pane has at the pointer, and a pinned one its inspector (inspector.ts). Shown while the
 * Chart deck's "PnL positions" is on, on a desktop.
 */
export class PositionsPane extends TimePane {
  protected override crossY = false;
  readonly #inspector = new PositionsInspector();
  readonly #card = new HoverCard();
  readonly #tableBox = el('input', { type: 'checkbox' });
  /** A block's figures on the pane. Its rows are pointed at (lit, with their side on the map) and not pressed. */
  readonly #table = new PaneTable({ canvas: this.canvas, left: () => leftGutter(this.store.state), rangeGesture: () => this.rangeGesture, invalidate: () => this.invalidate(), defer: fn => this.deferOverlay(fn), holdTap: true, top: () => this.#switchH }, () => {});
  /**
   * The buttons over the table that choose what it says of a block (settings.ts `detail`: its figures, its positions by size, how it compares with
   * the usual), with the block it reads after them: on the line kept over the rows (`TableHost.top`, `#switchH` px), never folded behind a key
   * (Karl asked for "a panel of buttons"; choices behind a key went unfound twice). A page element over the canvas, as the Market orders lanes' names.
   */
  readonly #detailBar = el('div', { class: 'pos-detail', hidden: true });
  readonly #detailSeg = el('span', { class: 'pos-detail-seg' });
  readonly #detailTime = el('span', { class: 'pos-detail-time' });
  #detailKey = '';
  /** The buttons' width as drawn, measured once for each set of labels, size, frame and theme (a frame draws its own buttons). */
  #segW = { key: '', w: 0 };
  /** The room kept over the rows for the buttons this frame, 0 where the pane is too low for them. */
  #switchH = 0;
  /** A pointer (or the keyboard) on the buttons: the pane counts as pointed at, so a table on a plate drawn only under a pointer stays with them. */
  #switchHot = false;
  /** What the rows of the view drawn light when pointed at: a side (Table, Usual), or a size (Sizes). */
  #rowLights: ({ side?: 1 | -1; lo?: number; hi?: number } | null)[] = [];
  /** The block the table read this frame (the pinned one, else the one pointed at, else the newest in view). */
  #read: BlockBar | null = null;
  /** Market orders table: the bands of a split at the bar read; a row pointed at frames its group's lane, a click locks it (`#lockRow`). */
  readonly #flowTable = new PaneTable({ canvas: this.canvas, left: () => leftGutter(this.store.state), rangeGesture: () => this.rangeGesture, invalidate: () => this.invalidate(), defer: fn => this.deferOverlay(fn) }, row => { this.#lockRow(row); });
  /** Where the table was last drawn (a click on any of it, its lines too, is not one on the blocks under it), and when a finger last tapped a row. */
  #place: TablePlace | null = null;
  #tappedAt = -Infinity;
  /** The page's reading as a finger's tap on a row found it: another (a tap on the map, or on another pane) lets the row go. */
  #tapHover: Store['state']['hover'] | undefined;
  readonly #viewSeg = el('span', { class: 'pos-view', hidden: true });
  readonly #title = el('strong', { class: 'pos-title' });
  readonly #legend = el('span', { class: 'readout pos-legend' });
  readonly #flowNote = el('span', { class: 'readout pos-flow-note', hidden: true });
  /** The live figures' window, before the readout so the two read as one phrase ("Last 5 min · to 18:38:36"); the only place it is named. */
  readonly #liveSel = el('select', { class: 'pos-live', hidden: true, ariaLabel: t('Live'),
    tip: t('The window each lane\'s live figure adds up, at the right of the lanes: the minute under way and the whole minutes before it.') });
  /** New positions: whose, as one choice (group-pick.ts), before the title, so the two read as one phrase ("+PnL", "per 6 hours"). */
  readonly #pick: GroupPick;
  readonly #seg = el('span', { class: 'pos-groups' });
  readonly #sizes: HTMLElement;
  readonly #tableLabel: HTMLElement;
  readonly #plusLink = el('button', { type: 'button', class: 'pos-plus-link', textContent: t('See what Plus adds'), hidden: true });
  readonly #groupsBtn = el('button', { type: 'button', class: 'pos-groups-btn', textContent: t('Groups'), hidden: true });
  /** Market orders: the eight bands of one split in place of the three lanes, and which split (shown only then). */
  readonly #all8Btn = el('button', { type: 'button', class: 'pos-all8', textContent: t('All 8'), hidden: true, tip: t('Draw the eight trader groups of one split, each in a lane of its own, on the same scale. Press again for +PnL, −PnL and Everyone.') });
  readonly #splitSeg = el('span', { class: 'pos-split', hidden: true, tip: t('Which eight groups the table lists and All 8 draws: by the trader\'s all-time profit or by account size.') });
  /** The lanes' names over the plot: a press on one shows it alone (the others dimmed), its eye switches it off in place. */
  readonly #laneLayer = el('div', { class: 'mo-lanes', hidden: true });
  /** Each view's own "?": the positions' topic, or Market orders' (its picture and the guide's chapter). */
  readonly #posHelp = helpButton('positions');
  readonly #moHelp = helpButton('marketOrders');
  readonly #groupsPanel: GroupsPanel | null;
  #headerKey = '';
  #shownView: PositionsView | null = null;
  /** Whether the last draw rendered the Market orders view. */
  #inFlowView = false;
  /** Market orders: the bar size drawn last (live-lanes.ts `flowStep` keeps it within its slack), the bars, the lane shown alone, and the group a row points at. */
  #moStep: number | null = null;
  readonly #slots = new FlowSlotCache();
  /** The quarter hours of a group by account size, for its strip along the chart's foot while the bars here are finer. */
  readonly #quarters = new FlowSlotCache();
  /** That strip as this drawing found it (`Positions.setLaneStrip`). */
  #strip: GroupStrip | null = null;
  #solo: string | null = null;
  /** The group of the Groups panel on the chart (the row a mouse is on there, else the one chosen), while it is open. */
  #framedBand: PanelBand | null = null;
  /** The Groups summary of the last 24 hours as the button last read it (null while Groups is not offered): the lanes' tags say it too. */
  #unusualRes: UnusualResult | null = null;
  /** The table's rows as last drawn (for the lane a row points at), what the Range tool reads, and memos of what changes only with the data. */
  #flowRows: LiveFlowTableRow[] = [];
  #flowTableMemo: { key: string; rows: LiveFlowTableRow[] } | null = null;
  #moRange: LaneRangeHeld | null = null;
  #makers = { version: -1, seen: false };
  #loud: { key: string; sets: Map<number, number>[] | null } | null = null;
  #live: { key: string; figs: LiveFigure[] | null } | null = null;
  /** The lanes in the Range panel (positions/flow-range-card.ts); the lane pointed at there is lit over the selection here. */
  readonly #moCard = new FlowRangeCard();
  #laneKey = '';
  /** The lane whose name a mouse is on, and the one whose name the keyboard is on: pointed at as its bars are. On a lane's tag, `tag:` and its group's key. */
  #named: string | null = null;
  #focused: string | null = null;
  /** While the lanes' names are made again and the keyboard is put back on its own: that is nobody pointing at a lane. */
  #laying = false;
  /** The line under the table the pointer is on (a lane's name): that lane is pointed at. */
  #line: string | null = null;
  /** What this drawing of Market orders lights on the map (`Positions.light`): the group pointed at, with the bar read, and the one held. */
  #lit: { at: LitAt | null; held: LitAt | null } | null = null;
  /** Where the canvas starts under the header, read when either changes size (never per frame). */
  #canvasTop = 0;
  #hatch: { color: string; pattern: CanvasPattern | null } | null = null;
  /** The blocks of the days last painted: the one list the hover's hit test and the click's both read. */
  #bars: BlockBar[] = [];
  /** The block pinned by a click (its start), or null. */
  #pinned: number | null = null;
  /** The table's place as the pointer came onto it (`#overTable`), or null off it. */
  #came: { at: TablePlace; of: string } | null = null;
  /** The block the pointer rests on from a drag just made: not lit until it leaves it. */
  #quiet: number | null = null;
  /** Market orders' bar a Range drag is on or ended on: no card for it until the pointer moves to another bar, so the card never covers the
   * Range panel the drag opened (as `#quiet` does for New positions). */
  #moQuiet: number | null = null;
  /**
   * Market orders: the bar pinned by a click (the start of the bar clicked; at another bar size, the bar holding it), or null; and the group a click
   * on a table row locked, or null (Karl, 2026-12-11: "click on one column, that column gets locked in and highlighted").
   */
  #moPin: number | null = null;
  /** Whether the bar pinned stood in the view last drawn. */
  #moShown = false;
  #moLock: LiveFlowPick | null = null;
  /**
   * The lane of the bar clicked (Karl, 2026-12-12: "click on one of them and have those ... light up and everything else dim down"): on the map the
   * bar is shaded with its edges and that lane's position circles stay lit (group-circles.ts), here the bar is framed and the rest steps back. Null
   * with no bar pinned, or where the pin stands for the group locked or the lane shown alone.
   */
  #moCell: string | null = null;
  /** The lane whose bar is framed as the one clicked, whichever way it came to be (`#moCell`, the group locked, the lane shown alone): the same bar clicked again lets it go. */
  #moClicked: string | null = null;
  /** The lanes as last drawn, for a click: their places, and what is switched on. */
  #moLanes: { boxes: readonly LaneBox[]; ids: readonly (string | null)[] } = { boxes: [], ids: [] };

  constructor(host: HTMLElement, store: Store, view: View, private readonly heat: HeatPane, private readonly positions: Positions, private readonly groupFlows: GroupFlows | null = null, private readonly liveFlows: LiveFlows | null = null) {
    super(host, store, view, 'positions');
    this.#groupsPanel = groupFlows ? new GroupsPanel(positions, groupFlows) : null;
    this.#pick = new GroupPick(() => positions, group => { positions.prefs.set({ group }); });
    this.#seg.append(this.#pick.root);
    this.#moCard.onFocus = () => this.invalidate();
    setTip(this.#title, t('Per 6-hour UTC block: the outline counts the positions first seen open in the block, the fill those still open when the day ended (today: at the latest snapshot), longs up and shorts down. Hover a block to light its positions on the chart.'));
    this.#plusLink.addEventListener('click', () => { togglePlus(this.#plusLink); });
    this.#groupsBtn.addEventListener('click', () => { this.#groupsPanel?.toggle(this.#groupsBtn); });
    if (this.#groupsPanel) {
      this.#groupsPanel.onHover = band => { this.#framedBand = band; this.invalidate(); };
      // A group chosen there goes before the tag or the name a mouse at rest was on last (the tag pressed opens the panel): until it moves again.
      this.#groupsPanel.onChoose = () => { this.#named = null; this.#dropHeld(); this.onHold?.(); this.invalidate(); };
    }
    for (const n of LIVE_WINDOWS) this.#liveSel.append(el('option', { value: String(n), textContent: t('Last {n} min', { n }) }));
    this.#liveSel.addEventListener('change', () => {
      const n = Number(this.#liveSel.value) as LiveWindow;
      if (LIVE_WINDOWS.includes(n)) positions.prefs.set({ liveMinutes: n });
    });
    this.#all8Btn.addEventListener('click', () => { const all8 = !positions.prefs.value.all8; this.#solo = null; this.#unpinTouch(); positions.prefs.set({ all8 }); });
    this.root.append(this.#laneLayer);
    this.#detailBar.append(this.#detailSeg, this.#detailTime);
    this.root.append(this.#detailBar);
    const hot = (on: boolean): void => { if (this.#switchHot !== on) { this.#switchHot = on; this.invalidate(); } };
    this.#detailBar.addEventListener('pointerenter', () => { hot(true); });
    this.#detailBar.addEventListener('pointerleave', () => { hot(this.#detailBar.contains(document.activeElement)); });
    this.#detailBar.addEventListener('focusin', () => { hot(true); });
    this.#detailBar.addEventListener('focusout', e => { hot(e.relatedTarget instanceof Node && this.#detailBar.contains(e.relatedTarget)); });
    // A lane's name is the lane: pointed at, or with the keyboard on it, its group is lit on the map as by its bars. From one to the next (or to the
    // bars) both events come before the pane draws, so nothing goes dark in between. Never by a finger: its tap shows the lane alone, which holds it lit.
    // Its tag names one group, which can be one of the lane's four: pointed at, that group alone.
    const laneOf = (e: Event): string | null => {
      if (!(e.target instanceof Element)) return null;
      const tag = e.target.closest<HTMLElement>('[data-band]')?.dataset.band;
      return tag ? `tag:${tag}` : e.target.closest('.mo-lane')?.querySelector<HTMLElement>('[data-lane]')?.dataset.lane ?? null;
    };
    const name = (id: string | null): void => { if (this.#named !== id) { this.#named = id; this.invalidate(); } };
    const focus = (id: string | null): void => { if (!this.#laying && this.#focused !== id) { this.#focused = id; this.invalidate(); } };
    // Read from the mouse's moves: the names are drawn again after a press or Esc, and the browser then says a pointer at rest came over the new one.
    this.#laneLayer.addEventListener('pointermove', e => { name(e.pointerType === 'touch' ? null : laneOf(e)); });
    this.#laneLayer.addEventListener('pointerleave', () => { name(null); });
    this.canvas.addEventListener('pointermove', () => { name(null); }); // a name drawn again under the pointer says nothing of its going
    this.#laneLayer.addEventListener('focusin', e => { focus(e.target instanceof Element && e.target.matches(':focus-visible') ? laneOf(e) : null); });
    this.#laneLayer.addEventListener('focusout', () => { focus(null); });
    new ResizeObserver(() => { this.#canvasTop = this.canvas.offsetTop; this.#laneKey = ''; if (!this.#laneLayer.hidden) this.invalidate(); }).observe(this.head);
    this.#laneLayer.addEventListener('click', e => {
      const tag = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-band]') : null;
      if (tag?.dataset.band) {
        // By the Groups button where it shows, so the panel opens where it lives; by the header where the button is folded behind its key.
        const anchor = this.#groupsBtn.offsetParent !== null ? this.#groupsBtn : this.head;
        this.#groupsPanel?.toggle(anchor, tag.dataset.band);
        return;
      }
      const target = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-lane]') : null, id = target?.dataset.lane;
      if (!target || !id) return;
      if (e.detail > 0) target.blur(); // pressed by hand: no focus left on it, whose ring the next key would bring up long after
      this.#unpinTouch();
      if (target.classList.contains('mo-eye')) {
        const hidden = new Set(positions.prefs.value.hiddenLanes);
        if (hidden.has(id)) hidden.delete(id); else { hidden.add(id); if (this.#solo === id) this.#solo = null; }
        positions.prefs.set({ hiddenLanes: [...hidden] });
      } else {
        this.#solo = this.#solo === id ? null : id;
        this.#moCell = null;
        if (this.#solo !== null) {
          this.#unlock(id);
          this.onHold?.();
        }
        const off = positions.prefs.value.hiddenLanes;
        if (this.#solo === id && off.includes(id)) positions.prefs.set({ hiddenLanes: off.filter(x => x !== id) }); // a lane switched off, asked for alone, is on again
        this.#laneKey = '';
        this.invalidate();
      }
    });
    // The "?" after the title, as every pane has it; the legend gives way first (its own style), the choice and the "?" stay.
    this.#tableLabel = el('label', { class: 'ctl', tip: t('A table beside the bars for the block read: its figures, its positions by size, or its count against the days before, as the buttons over it choose. Point at a row to light its positions.') }, this.#tableBox, t('Table'));
    this.#tableBox.checked = positions.prefs.value.table;
    this.#tableBox.onchange = () => { positions.prefs.set({ table: this.#tableBox.checked }); };
    // The smallest position the chart's dots show: the button's panel holds the same.
    const size = sizeControl(t('Smallest position'), { sign: '≥', value: positions.prefs.value.minUsd, presets: MIN_SIZES, min: 1, max: SIZE_MAX_USD, none: t('any') }, minUsd => { positions.prefs.set({ minUsd }); });
    this.#sizes = el('label', { class: 'ctl', tip: minSizeTip() }, t('Size'), size.root);
    positions.prefs.subscribe(() => { size.set(positions.prefs.value.minUsd); });
    this.#moHelp.hidden = true;
    this.head.append(this.#viewSeg, this.#seg, this.#title, this.#posHelp, this.#moHelp, this.#legend, this.#liveSel, this.#flowNote, this.#plusLink, this.#sizes, this.#all8Btn, this.#splitSeg, this.#groupsBtn, this.#tableLabel);
    addTune(this.head, [this.#liveSel, this.#sizes, this.#all8Btn, this.#splitSeg, this.#groupsBtn, this.#tableLabel], t('PnL positions'), { fold: true });
    this.#inspector.onClose = () => { this.#pin(null); };
    // Other traders, split or view switched: the block pinned goes, and the lane shown alone; a split change clears a band picked from the other split.
    let shown = `${positions.prefs.value.on}|${positions.prefs.value.group}|${positions.prefs.value.view}|${positions.prefs.value.groupsSplit}`;
    let detail = positions.prefs.value.detail;
    positions.prefs.subscribe(() => {
      const v = positions.prefs.value, next = `${v.on}|${v.group}|${v.view}|${v.groupsSplit}`;
      // A row a finger holds lit is a row of the table as it stood: another table's row of the same place says something else.
      if (next !== shown || v.detail !== detail) { detail = v.detail; this.#rowsLetGo(); }
      if (next !== shown) {
        shown = next;
        this.#pinned = null;
        this.#moPin = null; this.#moCell = null; this.#moLock = null; this.#solo = null; this.#named = null; this.#laneKey = '';
        this.#unpinTouch();
      }
      this.invalidate();
    });
    // A click on a block pins it (another click, or one beside the blocks, lets it go); not the end of a drag that moved the axis. The same
    // hit test as the hover's (`blockAt`: half-open at the 6-hour boundaries, today's clipped to its shown part), so both pick one block.
    this.canvas.addEventListener('click', e => {
      if (this.rangeGesture) return;
      if (this.#inFlowView) { this.#flowClick(e); return; }
      const x = e.clientX - this.canvas.getBoundingClientRect().left - leftGutter(this.store.state);
      const tapped = performance.now() - this.#tappedAt < 800; // the click a tap on a row ends in
      this.#tappedAt = -Infinity;
      if (tapped || this.#onTable(x, e.clientY - this.canvas.getBoundingClientRect().top)) return;
      // The pointer read as the hover reads it (TimePane): nothing left of the plot, the plot's right edge over the count axis.
      const hit = x < 0 ? null : blockAt(this.#bars, this.view.tOf(Math.min(x, this.plotW), this.plotW), pageNow());
      this.#pin(hit && !hit.unread && hit.start !== this.#pinned ? hit.start : null);
    });
    // Left of the plot the panes read nothing and ask no pane, and neither does a drag over the plot (TimePane reads the moment under it): a row lit a
    // moment before goes dark there too.
    this.canvas.addEventListener('pointermove', e => {
      if (e.pointerType !== 'touch' && (this.store.state.hover || e.clientX - this.canvas.getBoundingClientRect().left < leftGutter(this.store.state))) {
        this.#rowsLetGo();
        if (this.#line !== null) { this.#line = null; this.invalidate(); }
      }
    });
    this.canvas.addEventListener('pointerleave', () => { this.#line = null; });
    // Market orders: Esc lets go of the bar pinned, then of the group locked; the arrow keys step the bar pinned. What is held and not drawn (a view
    // that ends before the recording, a bar the view has left) waits there and takes no key: Esc and the arrows go to what is on the screen.
    document.addEventListener('keydown', e => {
      if (!this.#inFlowView || this.#laneLayer.hidden || (this.#moPin === null && this.#moLock === null) || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
      const at = document.activeElement;
      if ((at instanceof HTMLInputElement && at.type !== 'checkbox') || at instanceof HTMLSelectElement || at instanceof HTMLTextAreaElement || document.querySelector('dialog[open]')) return;
      if (e.key === 'Escape') {
        // A bar the view has left shows nothing held: it goes with what Esc visibly lets go of.
        const shown = this.#moPin !== null && this.#moShown, locked = this.#moLock !== null;
        this.#moPin = null; this.#moCell = null; if (!shown) this.#moLock = null;
        this.#unpinTouch();
        this.invalidate(); if (shown || locked) e.preventDefault();
        return;
      }
      if ((e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') || this.#moPin === null || !this.#moShown || this.#moStep === null) return;
      const next = this.#moStepPin(e.key === 'ArrowLeft' ? -1 : 1);
      if (next !== null) { this.#moPin = next; this.invalidate(); e.preventDefault(); }
    });
    // Esc shows every lane again after one was shown alone.
    document.addEventListener('keydown', e => {
      const at = document.activeElement;
      if (!this.#inFlowView || this.#laneLayer.hidden || this.#solo === null || e.key !== 'Escape' || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || (at instanceof HTMLInputElement && at.type !== 'checkbox') || at instanceof HTMLSelectElement || at instanceof HTMLTextAreaElement || document.querySelector('dialog[open]')) return;
      this.#solo = this.#named = this.#focused = null; this.#laneKey = ''; this.#unpinTouch(); this.invalidate(); e.preventDefault(); // the name pressed lets go with it
    });
    // New positions: the same two keys for the block pinned, while it is in view; the arrows stop at the first and last block there.
    document.addEventListener('keydown', e => {
      const at = document.activeElement; // a checkbox just ticked keeps the focus and has no use for these keys
      const field = (at instanceof HTMLInputElement && at.type !== 'checkbox') || at instanceof HTMLSelectElement || at instanceof HTMLTextAreaElement;
      if (this.#inFlowView || !this.#bars.some(b => b.start === this.#pinned && blockIn(b, this.view, pageNow())) || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || field || document.querySelector('dialog[open]')) return;
      if (e.key === 'Escape') { this.#pin(null); e.preventDefault(); return; }
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      const bars = this.#bars.filter(b => !b.unread), next = bars[bars.findIndex(b => b.start === this.#pinned) + (e.key === 'ArrowLeft' ? -1 : 1)];
      if (next && blockIn(next, this.view, pageNow())) { this.#pin(next.start); e.preventDefault(); }
    });
    // What the trades or a check tell can change "not counted yet": drawn again with the map, only in New positions and only where the circles were worked
    // out again (most of the trades' files change nothing of them). Never from the map's own hook, which the pane's drawing itself calls.
    let circles = '';
    const told = (): void => { if (!positions.paneShown || this.#inFlowView) return; const key = positions.circlesKey; if (key !== circles) { circles = key; this.invalidate(); } };
    positions.lives?.listen(told); positions.live?.listen(told);
    // Today's files are read again every five minutes while the pane is drawn: drawn again each minute while shown, so a quiet page asks too.
    window.setInterval(() => { if (this.positions.paneShown && document.visibilityState === 'visible') this.invalidate(); }, 60_000);
    // Live flows tail: every 10 s while Market orders view is shown, visible, live and reaching the present; never while hidden or in another view.
    window.setInterval(() => {
      if (!this.positions.paneShown || !this.#inFlowView || document.visibilityState !== 'visible' || replaying()) return;
      const v = this.view, now = Date.now();
      if (v.t0 <= now && v.t1 >= Math.floor(now / 60_000) * 60_000) this.invalidate();
    }, LIVE_FLOW_TAIL_MS);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && this.positions.paneShown && this.#inFlowView) this.invalidate();
      else if (document.visibilityState !== 'visible') this.#pauseLiveFlows();
    });
  }

  /** The bar size drawn in Market orders view, for the Range tool: a selection takes whole bars. */
  flowBarMs(): number {
    return this.#moStep ?? 3_600_000;
  }

  /** Market orders Range summary for `sel` from the bars the pane last drew. */
  flowRangeLines(sel: RangeSelection, shown: boolean): RangeLine[] {
    return laneRangeLines(sel, this.#moRange, shown, inCoins(), { card: this.#moCard, solo: this.#solo });
  }

  #pauseLiveFlows(): void {
    const lf = this.liveFlows;
    if (!lf) return;
    lf.ensure({ t0: 0, t1: 0, tfMs: 60_000, now: Date.now(), visible: false, replayAt: null, active: false, coin: this.positions.env.coin() });
  }

  /** Whether a point (plot coordinates) is on the table as drawn: its rows, its foot and the lines under them. */
  #onTable(x: number, y: number): boolean {
    return onPlace(this.#place, x, y);
  }
  /**
   * Whether the pointer is on the table, its titles, foot and lines included: whatever stands behind is not read there. The table it came onto counts
   * until it has left it: what is read then is the newest bar, and where that says fewer lines the bar behind would be read again, and back, at every move.
   */
  #overTable(x: number): boolean {
    const y = this.pointer ? this.pointer.y - this.canvas.getBoundingClientRect().top : NaN, { view, detail, groupsSplit, all8 } = this.positions.prefs.value, lock = this.#moLock;
    // A table of another kind, or another group's lines, is another table: the room the old one had is the bars' again.
    const of = `${view}|${detail}|${groupsSplit}|${all8}|${lock ? lock.kind === 'band' ? lock.key : lock.kind : ''}|${this.w}|${this.h}|${this.plotW}`;
    if (onPlace(this.#place, x, y)) this.#came = { at: this.#place!, of };
    else if (this.#came && (!this.#place || this.#came.of !== of || !onPlace(this.#came.at, x, y))) this.#came = null;
    return this.#came !== null;
  }
  #pin(start: number | null): void { const held = this.#pinned !== null; this.#pinned = start; if (start !== null) this.onHold?.(); else if (held) this.#unpinTouch(); this.invalidate(); }
  /** The lane the group locked is in, or null. */
  #laneOfLock(): string | null { const lock = this.#moLock; return lock && lock.kind !== 'preset' ? laneOfPick(this.#moRange?.lanes ?? [], lock) : null; }
  /** Let go of a group locked in another lane than `lane`, the one just chosen. */
  #unlock(lane: string): void { if (this.#moLock && this.#laneOfLock() !== lane) this.#moLock = null; }
  /** Show every lane again where another lane than the one alone was just chosen (a bar clicked in it, a group of it locked): the newest choice holds. */
  #unsolo(lane: string | null): void { if (this.#solo !== null && this.#solo !== lane) { this.#solo = null; this.#laneKey = ''; } }

  /**
   * A click in Market orders: on the table it is the table's (a row locks its group, `#lockRow`); on a lane's bar it pins that time and keeps that
   * lane's circles lit (`#moCell`), at the same time in another lane it moves there, and on the same bar again, or beside the bars, it lets go. Not the end of a drag that moved the axis (`rangeGesture`), nor the click a
   * finger's tap on a row ends in.
   */
  #flowClick(e: MouseEvent): void {
    const r = this.canvas.getBoundingClientRect(), x = e.clientX - r.left - leftGutter(this.store.state), y = e.clientY - r.top;
    const tapped = performance.now() - this.#tappedAt < 800;
    this.#tappedAt = -Infinity;
    if (tapped || this.#onTable(x, y)) return;
    const step = this.#moStep, held = this.#moRange;
    const t = x < 0 || step === null ? null : Math.floor(this.view.tOf(Math.min(x, this.plotW), this.plotW) / step) * step;
    const lane = this.#moLanes.ids[laneAt(this.#moLanes.boxes, y)] ?? null;
    const again = t !== null && this.#moPin !== null && step !== null && Math.floor(this.#moPin / step) * step === t && (lane === null || lane === this.#moClicked);
    this.#moPin = t !== null && lane !== null && !again && held?.slots.some(s => s.t === t) ? t : null; // a lane switched off has no bars
    this.#moCell = this.#moPin === null ? null : lane;
    if (this.#moPin !== null && lane !== null) { this.#unsolo(lane); this.#unlock(lane); this.onHold?.(); } else if (again) this.#unpinTouch();
    this.invalidate();
  }

  /** Let go of all that is held here, in either view: a bar of Flow history was clicked instead, and the chart shows one choice at a time. */
  letGo(): void { this.#dropHeld(); this.invalidate(); }
  #dropHeld(): void { this.#moPin = null; this.#moCell = null; this.#moLock = null; this.#pinned = null; this.#unsolo(null); this.#rowsLetGo(); this.#unpinTouch(); }
  /**
   * Let go of the bar or block a finger tapped here: its reading stays where it was tapped (a mouse's goes with the mouse), so it would go on lighting
   * that bar's group over whatever is chosen next.
   */
  #unpinTouch(): void { const hv = this.store.state.hover; if (hv?.touch && hv.source === 'positions') this.unpinPoint(); }
  /** The rows lit in the two tables, under the pointer or held by a finger. */
  #rowsLetGo(): void { this.#table.release(); this.#flowTable.release(); }
  /** A bar or a block was clicked, a group locked or chosen in the Groups panel, a lane shown alone: Flow history lets go of its own. */
  onHold: (() => void) | null = null;
  /** Whether a bar is held in Flow history, and what is read there changed: the group the Groups panel stands on is not lit beside it. */
  flowHeld: (() => boolean) | null = null;
  flowChanged(): void { if (this.#framedBand) this.invalidate(); }

  /** The bar before or after the one pinned among the bars in view (none past the first or the last). */
  #moStepPin(dir: -1 | 1): number | null {
    const held = this.#moRange, step = this.#moStep;
    if (!held || step === null || this.#moPin === null) return null;
    const at = Math.floor(this.#moPin / step) * step;
    let best: number | null = null;
    for (const s of held.slots) if (s.t + step > this.view.t0 && s.t < this.view.t1) if (dir < 0 ? s.t < at && (best === null || s.t > best) : s.t > at && (best === null || s.t < best)) best = s.t;
    return best;
  }

  /** A click on a Market orders table row locks its group (lit here and in its lane until another click on it, Esc, or another view or split). */
  #lockRow(row: number): void {
    const pick = this.#flowRows[row]?.pick ?? null;
    if (!pick || pick.kind === 'preset') return; // the rows added together name no one group
    this.#moLock = this.#moLock && samePick(this.#moLock, pick) ? null : pick;
    if (this.#moLock) { this.#unsolo(this.#laneOfLock()); this.onHold?.(); }
    this.#moCell = null; // the group just locked is what a bar pinned shows of
    this.#unpinTouch();
    this.invalidate();
  }

  /** Let go of the inspector and the lit block (the pane is hidden, or covered by a maximized one). */
  protected override undrawn(): void {
    this.#detailShown(null);
    this.positions.light(null);
    this.positions.setLaneStrip(null);
    this.#line = null;
    this.#pauseLiveFlows();
    this.#table.clear(); this.#table.release();
    this.#flowTable.clear(); this.#flowTable.release();
    this.#moPin = null; this.#moShown = false; this.#moCell = null; this.#moLock = null; this.#solo = null; this.#pinned = null; // a hidden pane takes no arrow keys or Esc
    this.#lanesShown(false);
    this.#card.hide(); this.#inspector.hide(); this.#groupsPanel?.close(); this.positions.setActive(null);
  }
  protected override pinChanged(): void { this.#rowsLetGo(); }
  /** A finger on Longs or Shorts lights that side until a tap elsewhere; on a row of Market orders, that group (one side of it on Bought or Sold). */
  protected override claimTap(p: { x: number; y: number }): boolean {
    const on = (this.#inFlowView ? this.#flowTable.tap(p) : this.#table.tap(p)) || this.#onTable(p.x, p.y); // its titles, foot and lines too: not the block under them
    if (on) {
      // A row held lit here is the one choice: the bar held in Flow history goes, before its reading is kept as the one the tap was made under.
      if (!this.#inFlowView && this.#rowLights[this.#table.hovered]) this.onHold?.();
      this.#tappedAt = performance.now(); this.#tapHover = this.store.state.hover; this.invalidate();
    }
    return on;
  }
  protected override ownsPoint(x: number): boolean {
    if (this.#inFlowView) {
      // A group's row takes a click (it locks the group); the rows added together and the titles are only read.
      const owns = this.#flowTable.owns(x, this.pointer), over = this.#overTable(x), pick = this.#flowRows[this.#flowTable.hovered]?.pick ?? null;
      this.#line = owns ? null : this.#flowTable.lineAt(this.pointer);
      if (owns && (!pick || pick.kind === 'preset')) this.canvas.style.cursor = '';
      // Its titles, foot and lines are the table's as its rows are: where it stands on the plot, the bars behind it are not read through it.
      if (!owns && over) { this.canvas.style.cursor = ''; return true; }
      return owns;
    }
    const over = this.#overTable(x), owns = this.#table.owns(x, this.pointer) || over;
    if (owns) this.canvas.style.cursor = ''; // its rows are only pointed at
    return owns;
  }
  protected override ownsPress(x: number): boolean { return this.#inFlowView && this.#flowTable.takesPress(x, this.pointer); }

  /** The header for the chosen view: view segment, choice of traders, title, visibility of view-specific controls. */
  #header(view: PositionsView, flowOffered: boolean): void {
    const isFlow = view === 'flow', prefs = this.positions.prefs.value;
    if (this.#viewSeg.hidden === flowOffered) this.#viewSeg.hidden = !flowOffered;
    if (this.#shownView !== view) {
      this.#shownView = view;
      this.#viewSeg.replaceChildren(segmented([['positions', t('New positions')], ['flow', t('Market orders')]], view, next => {
        this.positions.prefs.set({ view: next as PositionsView, viewPicked: true }); // a press, the active button's too, is a choice
      }));
      setTip(this.#tableLabel, isFlow
        ? t('Each trader group\'s market buys, sells and net in a table on the pane, for the bar under the pointer or the newest. Point at a row to frame that group\'s lane.')
        : t('A table beside the bars for the block read: its figures, its positions by size, or its count against the days before, as the buttons over it choose. Point at a row to light its positions.'));
    }
    if (this.#sizes.hidden !== isFlow) this.#sizes.hidden = isFlow;
    if (this.#legend.hidden !== isFlow) this.#legend.hidden = isFlow;
    if (this.#flowNote.hidden === isFlow) this.#flowNote.hidden = !isFlow;
    if (this.#liveSel.hidden === isFlow) this.#liveSel.hidden = !isFlow;
    if (this.#liveSel.value !== String(prefs.liveMinutes)) this.#liveSel.value = String(prefs.liveMinutes);
    if (this.#seg.hidden !== isFlow) this.#seg.hidden = isFlow;
    if (this.#all8Btn.hidden === isFlow) this.#all8Btn.hidden = !isFlow;
    if (this.#moHelp.hidden === isFlow) this.#moHelp.hidden = !isFlow;
    if (this.#posHelp.hidden !== isFlow) this.#posHelp.hidden = isFlow;
    // Which eight groups: with All 8 off too, since the table lists them and Groups' finding is of them (Karl, 2026-12-13).
    if (this.#splitSeg.hidden === isFlow) this.#splitSeg.hidden = !isFlow;
    if (!isFlow) this.#pick.sync();
    const key = `${view}|${isFlow ? `${prefs.all8}|${prefs.groupsSplit}` : flowOffered}`;
    if (this.#headerKey === key) return;
    this.#headerKey = key;
    this.#all8Btn.classList.toggle('on', prefs.all8);
    this.#all8Btn.setAttribute('aria-pressed', String(prefs.all8));
    if (isFlow) {
      setText(this.#title, t('Hyperliquid BTC market orders'));
      setTip(this.#title, t('Hyperliquid BTC market orders by trader group: each bar is what the group bought less what it sold at market, the buy colour up for buying and the sell colour down for selling, all lanes on one scale. The bars are as fine as the zoom allows. Point at a bar for the figures.'));
      const held = this.#splitSeg.contains(document.activeElement);
      this.#splitSeg.replaceChildren(segmented([['pnl', t('All-time profit')], ['size', t('Account size')]], prefs.groupsSplit, next => {
        this.positions.prefs.set({ groupsSplit: next as FlowSplit });
      }));
      if (held) this.#splitSeg.querySelector<HTMLElement>('button.on')?.focus(); // pressed with the keyboard: drawn again, it keeps it
    } else {
      // Beside the buttons of the two views the first says what is counted; without them the title does.
      setText(this.#title, flowOffered ? t('per 6 hours') : t('New positions, per 6 hours'));
      setTip(this.#title, t('Per 6-hour UTC block: the outline counts the positions first seen open in the block, the fill those still open when the day ended (today: at the latest snapshot), longs up and shorts down. Hover a block to light its positions on the chart.'));
    }
  }
  /**
   * The header's line: the legend (`trouble` null; with a smallest size set, that the bars count every one), a reading's trouble in its place, or nothing (false: the pane says why it draws nothing);
   * then today's note where the plot had no room for it. Written only when it changes.
   */
  #legendOf(trouble: string | null | false, today: string | null = null): void {
    const every = this.positions.prefs.value.minUsd > 0 ? t('the bars count every size') : null;
    const key = `${trouble === false ? '\u0000' : trouble ?? ''}|${today ?? ''}|${every ?? ''}|${t('longs')}`;
    if (this.#legend.dataset.key === key) return;
    this.#legend.dataset.key = key;
    // The key: the sides by their marks and colours, then an outline's swatch and a fill's, and today's where the plot had no room to say it. What each
    // counts is its tip, and the whole key's (Karl, 2026-12-15: the header ran long); the title's tip, the "?" and the guide say it too.
    const outline = t('outline: seen open in the block'), fill = t('fill: still open when the day ended'), dated = today && trouble !== false ? today : null;
    const swatch = (kind: string, words: string): HTMLElement => el('i', { class: `pos-sw ${kind}`, tip: words, role: 'img', ariaLabel: words });
    const legend = trouble === false ? [] : trouble ? [trouble] : [el('span', { class: 'c-buy', textContent: `▲ ${t('longs')}` }), ' ', el('span', { class: 'c-sell', textContent: `▼ ${t('shorts')}` }),
      swatch('outline', outline), swatch('fill', fill), ...(every ? [` · ${every}`] : [])];
    this.#legend.replaceChildren(...legend, ...(dated ? [swatch('today', dated)] : []));
    setTip(this.#legend, trouble === null ? [outline, fill, ...(dated ? [dated] : [])].join('\n') : null);
  }

  #message(text: string): void {
    const { ctx } = this, lines = wrapText(line => ctx.measureText(line).width, text, Math.max(40, this.plotW - 24), this.h >= 56 ? 3 : 2);
    ctx.save(); ctx.fillStyle = this.palette.muted; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    lines.forEach((line, i) => ctx.fillText(line, 12, this.h / 2 + (i - (lines.length - 1) / 2) * 14)); ctx.restore();
  }

  protected draw(): void {
    this.#lit = this.#strip = null;
    if (!this.pointer) this.#came = null;
    this.#drawView();
    // Where no lane lights anything (New positions; Market orders before its recording), a group of the Groups panel still lights its circles: the one
    // pointed at there over whatever is lit, the one chosen while no block is.
    const at = this.#panelPick(true), chosen = this.positions.active ? null : this.#panelPick(false);
    if (!this.#lit && this.positions.drawn && (at || chosen)) this.#lit = { at: at && { pick: at }, held: chosen && { pick: chosen } };
    const lit = this.#lit as { at: LitAt | null; held: LitAt | null } | null;
    this.positions.light(lit?.at ?? null, lit?.held ?? null);
    this.positions.setLaneStrip(this.#strip);
  }
  /** The group of the Groups panel on the chart: the one pointed at there goes before what is held, the one it stands on only while nothing is, here or in Flow history. */
  #panelBand(pointed: boolean): PanelBand | null { return this.#framedBand?.pointed === pointed && (pointed || !this.flowHeld?.()) ? this.#framedBand : null; }
  #panelPick(pointed: boolean): LiveFlowPick | null { const band = this.#panelBand(pointed); return band && pickOfBand(band.key); }
  #drawView(): void {
    const pos = this.positions, prefs = pos.prefs.value;
    const flowOffered = this.liveFlows !== null && !this.liveFlows.featureOff && pos.offered && pos.absent !== 'locked' && pos.source.load() !== 'refused';
    const view: PositionsView = flowOffered && prefs.view === 'flow' ? 'flow' : 'positions';
    const isFlow = view === 'flow';
    this.#inFlowView = isFlow;
    this.#header(view, flowOffered);
    this.#table.clear(); this.#flowTable.clear(); this.#place = null; this.#rowLights = [];
    if (this.#tapHover !== undefined && this.#tapHover !== this.store.state.hover) { this.#tapHover = undefined; this.#table.release(); }
    if (this.#tableBox.checked !== prefs.table) this.#tableBox.checked = prefs.table;
    this.#bars = [];
    const noLink = pos.absent !== 'locked' && pos.source.load() !== 'refused';
    if (this.#plusLink.hidden !== noLink) this.#plusLink.hidden = noLink;
    this.#syncGroupsButton();
    const absent = pos.absent;
    // The view buttons stand only over a table New positions draws (`#paint` shows them, or hides them where it draws none).
    if (isFlow || absent || !pos.paneShown) this.#detailShown(null);
    if (isFlow) {
      if (absent === 'locked' || absent === 'other-coin' || !pos.paneShown) {
        this.#moPin = null; this.#moShown = false; this.#moCell = null; this.#moLock = null; this.#solo = null;
        this.#pauseLiveFlows();
        this.#lanesShown(false);
        setText(this.#flowNote, '');
        this.#message(t('The PnL positions are part of Plus.'));
        this.#settle(null);
        return;
      }
      this.#paintFlow(this.plotW);
      return;
    }
    this.#pauseLiveFlows();
    this.#lanesShown(false);
    if (absent || !pos.paneShown) {
      this.#pinned = null; // nothing is drawn (a replay, another coin): no block stays held, or it took Esc and the arrow keys out of sight
      this.#legendOf(false);
      this.#message(absent === 'replay' ? t('PnL positions show the live market only.')
        : t('The PnL positions are part of Plus.'));
      this.#settle(null);
      return;
    }
    const v = this.view, pw = this.plotW;
    pos.source.want(v.t0, v.t1);
    const load = pos.source.load(), days = pos.days();
    if (load === 'refused') { this.#detailShown(null); this.#legendOf(false); this.#message(t('The server did not accept this browser\'s Plus. Plus is checked again shortly.')); this.#settle(null); return; }
    const inView = days.filter(d => d.dayStart + DAY_MS > v.t0 && d.dayStart < v.t1);
    if (!inView.length) {
      this.#detailShown(null);
      this.#legendOf(false);
      this.#message(load === 'loading' || load === 'idle' ? t('Loading…') : load === 'not-ready' ? t('The positions are not ready yet on the server. They are asked for again shortly.')
        : load === 'failed' ? t('The positions could not be read. They are asked for again in a minute.') : t('No positions in this view.'));
      this.#settle(null);
      return;
    }
    // One line a frame: a reading's trouble in the legend's place, then today's note where the plot had no room for it.
    const { todayNote, unread } = this.#paint(inView, pw);
    this.#legendOf(load === 'not-ready' ? t('Some days are not ready yet on the server.') : load === 'failed' ? t('Some days could not be read. They are asked for again in a minute.') : unread.length ? unreadWords(unread) : null, todayNote);
  }

  /** Show or hide the lanes' names over the plot. */
  #lanesShown(on: boolean): void {
    if (!on && !this.#liveSel.disabled) this.#liveSel.disabled = true; // no lanes, no live figures for its window
    if (this.#laneLayer.hidden === !on) return;
    this.#laneLayer.hidden = !on;
    if (!on) { this.#laneKey = ''; this.#named = this.#focused = null; }
  }

  /** The lanes' names over the plot, each at its lane's top left: written only when the lanes, their places or their states change. */
  #layLanes(lanes: readonly FlowLane[], boxes: readonly LaneBox[], hidden: ReadonlySet<string>): void {
    const left = leftGutter(this.store.state), top = this.#canvasTop, tags = this.#laneTags(lanes);
    const key = `${left}|${top}|${Math.round(this.plotW)}|${lanes.map((l, i) => `${l.id}:${l.name}:${Math.round(boxes[i]!.y0)}:${hidden.has(l.id) ? 1 : 0}:${tags.get(l.id)?.tip ?? ''}`).join(',')}|${this.#solo ?? ''}`;
    this.#lanesShown(true);
    if (key === this.#laneKey) return;
    this.#laneKey = key;
    this.#laneLayer.style.left = `${left}px`;
    this.#laneLayer.style.top = `${top}px`;
    // Names a size smaller in short lanes, smaller again in the least height a drag leaves (four lanes of about 11 px), and set in the middle of
    // their lane there, never past the plot's foot.
    const each = boxes.length > 0 ? boxes[0]!.y1 - boxes[0]!.y0 : 0, tight = each < 30, tiny = each < 15;
    const chipH = tiny ? 11 : tight ? 13 : 16, foot = boxes.length > 0 ? Math.floor(boxes[boxes.length - 1]!.y1) : 0;
    this.#laneLayer.classList.toggle('tight', tight && !tiny);
    this.#laneLayer.classList.toggle('tiny', tiny);
    // The keyboard stays on the name or the eye it was on: they are made again.
    const on = document.activeElement instanceof HTMLElement && this.#laneLayer.contains(document.activeElement) ? document.activeElement : null, kept = on?.dataset.lane;
    const back = kept ? `${on!.classList.contains('mo-eye') ? '.mo-eye' : '.mo-name'}[data-lane="${kept}"]` : on?.dataset.band ? `[data-band="${on.dataset.band}"]` : null;
    this.#laying = true;
    this.#laneLayer.replaceChildren(...lanes.map((lane, i) => {
      const off = hidden.has(lane.id), solo = this.#solo === lane.id, dim = this.#solo !== null && !solo;
      const name = el('button', { type: 'button', class: 'mo-name', textContent: lane.name, tip: solo ? t('Show every lane again') : t('Show this lane alone') });
      name.dataset.lane = lane.id;
      name.setAttribute('aria-pressed', String(solo));
      const eye = el('button', { type: 'button', class: 'mo-eye', tip: off ? t('Switch this lane on') : t('Switch this lane off') });
      eye.dataset.lane = lane.id;
      eye.setAttribute('aria-label', off ? t('Switch {lane} on', { lane: lane.name }) : t('Switch {lane} off', { lane: lane.name }));
      eye.setAttribute('aria-pressed', String(off));
      const chip = el('span', { class: `mo-lane${lane.muted ? ' muted' : ''}${off ? ' off' : ''}${solo ? ' solo' : ''}${dim ? ' dim' : ''}` }, name, eye);
      // What Groups found for the group over the last 24 hours, where it stands out: a measure of its own (position change between
      // snapshots), so its window is in its words and it never reads as a bar's. In the least height it gives way; the button still says it.
      const tag = tags.get(lane.id);
      if (tag && !tiny) {
        const button = el('button', { type: 'button', class: `mo-unusual ${tag.band.net > 0 ? 'buy' : 'sell'}`, textContent: tag.text, tip: tag.tip });
        button.dataset.band = tag.band.key;
        button.setAttribute('aria-label', tag.tip);
        chip.append(button);
      }
      const b = boxes[i]!;
      chip.style.top = `${tight ? Math.max(0, Math.min(foot - chipH, Math.round(b.mid - chipH / 2))) : Math.round(b.y0) + 2}px`;
      return chip;
    }));
    if (back) this.#laneLayer.querySelector<HTMLElement>(back)?.focus({ preventScroll: true });
    this.#laying = false;
    if (!this.#laneLayer.contains(document.activeElement)) this.#focused = null; // what the keyboard was on is gone: no event says so
    // A tag that would carry its lane's name past the plot's middle, toward the live figures, gives way (measured, so in every language).
    for (const tag of this.#laneLayer.querySelectorAll<HTMLElement>('.mo-unusual')) {
      const chip = tag.parentElement!;
      if (chip.offsetLeft + chip.offsetWidth > this.plotW * 0.55) tag.hidden = true;
    }
  }

  /** The lanes' tags (`unusualLaneBands` over Groups' last 24 hours, `#unusualRes`): the words on each and in its tip. */
  #laneTags(lanes: readonly FlowLane[]): Map<string, { band: UnusualBand; text: string; tip: string }> {
    const out = new Map<string, { band: UnusualBand; text: string; tip: string }>();
    for (const [id, { band, named }] of unusualLaneBands(this.#unusualRes, lanes, this.positions.prefs.value.groupsSplit)) {
      // The side by the dollars, as the times are worked out in them; the amount in the page's units.
      const times = (band.times ?? 0).toFixed(1), up = band.net > 0, mark = up ? '▲' : '▼';
      const text = `${named ? `${traderName(band.key)} ` : ''}${mark} ${times}× · ${t('24 h vs 28 d')}`;
      // The panel's own sentence for the group (Groups' words), then what it counts and what a press does.
      const figure = { amount: amount(Math.abs(inCoins() ? band.netCoin : band.net)) };
      const did = up ? t('Net bought {amount}', figure) : t('Net sold {amount}', figure);
      const tip = `${t('Groups')} · ${traderName(band.key)} · ${t('last 24 hours')}: ${did} · ${t('{n}× its usual day', { n: times })}. ${t('Its usual is the median of the 28 days before.')} ${t('Position change between snapshots, not the market orders drawn here. Press to open Groups.')}`;
      out.set(id, { band, text, tip });
    }
    return out;
  }

  /** A pattern of thin diagonal lines in the muted colour, for time not recorded. */
  #pattern(ctx: CanvasRenderingContext2D, color: string): CanvasPattern | null {
    if (this.#hatch?.color === color) return this.#hatch.pattern;
    const tile = document.createElement('canvas');
    tile.width = tile.height = 6;
    const g = tile.getContext('2d');
    if (g) { g.strokeStyle = color; g.lineWidth = 1; g.beginPath(); g.moveTo(-1, 7); g.lineTo(7, -1); g.moveTo(5, 7); g.lineTo(7, 5); g.moveTo(-1, 1); g.lineTo(1, -1); g.stroke(); }
    const pattern = ctx.createPattern(tile, 'repeat');
    this.#hatch = { color, pattern };
    return pattern;
  }

  /**
   * The Market orders lanes (live-lanes.ts): +PnL, −PnL and Everyone, and below a hairline the takers in no band, or All 8; one scale for every lane,
   * bars as fine as the zoom allows (whatever the chart's candles), the buy colour up for net buying and the sell colour down for net selling.
   * Time not recorded is hatched across the lanes; the bar under way and the first one are dashed; the newest minutes are a figure at each lane's end.
   */
  #paintFlow(pw: number): void {
    this.#moShown = false; // until the bar pinned is found in view below: before the recording, or while nothing is read, there is none
    const lf = this.liveFlows!;
    const { ctx, palette: p, view: v, h } = this, state = this.store.state, prefs = this.positions.prefs.value;
    this.positions.setActive(null);
    this.#inspector.hide();
    const days = isPhone() ? LIVE_FLOW_PHONE_DAYS : LIVE_FLOW_DAYS_KEPT;
    const step = this.#moStep = flowStep(v.t1 - v.t0, pw, this.#moStep, days);
    const replayAt = replaying() ? pageNow() : null, now = Date.now();
    const liveFrom = replayAt === null ? Math.floor(now / MIN) * MIN - (prefs.liveMinutes - 1) * MIN : undefined;
    lf.ensure({ t0: v.t0, t1: v.t1, tfMs: step, now, visible: document.visibilityState === 'visible', replayAt, active: true, coin: this.positions.env.coin(), days, liveFrom }, () => this.invalidate());

    if (lf.refused) {
      setText(this.#flowNote, '');
      this.#moRange = null;
      this.#lanesShown(false);
      this.#message(t('The server did not accept this browser\'s Plus. Plus is checked again shortly.'));
      this.#card.hide();
      return;
    }

    const coins = inCoins(), hl = state.highlight;
    const lookback = (hl.on ? hl.length : 0) * step;
    const from = Math.floor((v.t0 - lookback) / step) * step, to = Math.ceil(v.t1 / step) * step;
    const slots = this.#slots.get({ historyVersion: lf.historyVersion, tailVersion: lf.tailVersion, tailChangedFrom: lf.tailChangedFrom, step, replayAt, from, to }, () => lf.dataView());
    if (this.#makers.version !== lf.version) this.#makers = { version: lf.version, seen: makersSeen(this.#slots.rows) };
    const eight = prefs.all8 ? flowLanes(true, prefs.groupsSplit, this.#makers.seen) : null;
    const cramped = eight !== null && (h - 5) / eight.length < ALL8_MIN_LANE_PX;
    const lanes = eight && !cramped ? eight : flowLanes(false, prefs.groupsSplit, this.#makers.seen), hidden = new Set(prefs.hiddenLanes);
    if (this.#solo !== null && !lanes.some(l => l.id === this.#solo)) this.#solo = null; // a band shown alone under one split is not under the other
    // The eight groups the header chose: the table lists them whichever lanes are drawn (Karl, 2026-12-13).
    const split = prefs.groupsSplit;
    // The lane of the bar clicked is no longer drawn (All 8 switched on or off, or given way to the four for height): the bar goes with it.
    if (this.#moCell !== null && !lanes.some(l => l.id === this.#moCell)) { this.#moPin = null; this.#moCell = null; }
    const since = lf.since, edge = flowEdge(lf.newestEnd, lf.tailAt, now, replayAt);
    const inView = slots.filter(s => s.t + step > v.t0 && s.t < v.t1);
    const lanesKey = `${lanes.map(l => `${l.id}:${l.name}`).join(',')}|${prefs.groupsSplit}`; // named too: Nicknames changes what the Range panel's lanes are called

    const rangeKey = `${lf.version}|${step}|${replayAt ?? ''}|${from}|${to}|${lanesKey}|${prefs.hiddenLanes.join(',')}|${since ?? ''}|${Math.floor(edge / 60_000)}`;
    if (this.#moRange?.key !== rangeKey) {
      this.#moRange = { key: rangeKey, step, slots, lanes, hidden, split, since, edge, replayAt, known: (a, b) => lf.knows(a, b, step) };
      this.rangeChanged();
    }

    const learning = hl.on && since !== null && v.t1 < flowAccentFrom(since, step, hl.length);
    const trouble = lf.trouble === 'not-ready' ? t('Some market-order data is not ready yet on the server.')
      : lf.trouble === 'failed' ? t('Some market-order data could not be read. Tried again in a minute.') : '';

    if (!inView.length && (!lf.hasAnswered || (since !== null && v.t1 <= since) || since === null)) {
      setText(this.#flowNote, trouble);
      const msg = !lf.hasAnswered && lf.loading ? t('Loading Hyperliquid BTC market orders…')
        : !lf.hasAnswered && lf.trouble === 'not-ready' ? t('Market orders are not ready yet on the server. They are asked for again shortly.')
        : !lf.hasAnswered && lf.trouble === 'failed' ? t('Market orders could not be read. They are asked for again in a minute.')
        : since !== null && v.t1 <= since ? t('Market orders are recorded since {time}.', { time: clock(since, true) })
        : t('No market orders recorded in this view.');
      this.#lanesShown(false);
      this.#message(msg);
      this.#card.hide();
      return;
    }

    // Every lane's net at every bar held for the view, in the units printed: the scale, the bars, the Highlights and the table read these.
    const boxes = laneBoxes(h, 2, lanes);
    const nets = lanes.map(l => slots.map(s => laneFigures(s, l, coins).net));
    const sizes: number[] = [];
    slots.forEach((s, j) => { if (s.t + step > v.t0 && s.t < v.t1) lanes.forEach((l, i) => { if (!hidden.has(l.id)) sizes.push(Math.abs(nets[i]![j]!)); }); });
    const scale = barScale(sizes) || unitFloor(state.mark.price);
    const known = (a: number, b: number): boolean => lf.knows(a, b, step);
    const covers = slots.map(s => slotCover(s.t, step, s.coverMs, since, edge, known(s.t, s.t + step)));
    const judgedKey = `${rangeKey}|${coins}|${hl.on}|${hl.length}|${hl.mult}`;
    if (this.#loud?.key !== judgedKey) {
      const judge = hl.on && since !== null && v.t1 >= flowAccentFrom(since, step, hl.length);
      const index = new Map(slots.map((s, j) => [s, j] as const));
      this.#loud = {
        key: judgedKey,
        sets: judge ? lanes.map((_, i) => unusualSlots(slots, s => nets[i]![index.get(s)!]!, s => { const c = covers[index.get(s)!]!; return c.state === 'whole' && !c.dashed; }, since, hl)) : null,
      };
    }
    const loud = this.#loud.sets;

    // The bar read: the one under the pointer while the pointer is on this pane (past the newest, the newest); on the map or another pane, and at
    // rest, the newest in view, as the Depth pane's table (Karl, 2026-12-09: on the map over an hour before the recording the table was dashes).
    const hv = state.hover?.source === 'positions' && this.pointer ? state.hover : null, newest = inView[inView.length - 1] ?? null;
    const slotT = hv ? Math.floor(hv.t / step) * step : newest?.t ?? null;
    const pastLast = !!hv && newest !== null && hv.t >= newest.t + step;
    if (hv && pastLast) this.cursorT = newest.t + step / 2;
    const under = hv ? (inView.find(s => s.t === slotT) ?? (pastLast ? newest : null)) : null;
    // A bar pinned by a click is read wherever the pointer is, while it is in view (a zoom reads the bar holding it).
    // One the view has left is not read: it stands again when the view comes back to it.
    const pinT = this.#moPin !== null ? Math.floor(this.#moPin / step) * step : null, pinned = pinT !== null ? inView.find(s => s.t === pinT) ?? null : null;
    const read = pinned ?? (hv ? under : newest);
    this.#moShown = pinned !== null;
    const lock = this.#moLock && this.#moLock.kind !== 'preset' && this.#moLock.split === split ? this.#moLock : null;
    // What is pointed at: a row of the table, a lane's line under it, a lane's bars, or its name (a mouse or the keyboard on it). Whichever way, the
    // same group is lit: its lane here, its row and line in the table, its position circles on the map where it has some (`Positions.light`).
    // A lane switched off is not pointed at.
    const laneNamed = (name: string | null): FlowLane | null => lanes.find(l => l.name === name) ?? null, laneById = (id: string | null): FlowLane | null => lanes.find(l => l.id === id) ?? null;
    const seen = (lane: FlowLane | null): FlowLane | null => lane && !hidden.has(lane.id) ? lane : null;
    const cell = this.#flowTable.hovered >= 0 ? this.#flowTable.pointed : null, rowPick = cell ? this.#flowRows[cell.row]?.pick ?? null : null;
    // (On a line of the table no time is read: with one read the pointer has gone on to the bars, dragging the axis or by a finger.)
    const onLine = this.pointer && !hv && !cell ? seen(laneNamed(this.#line)) : null, onBars = hv?.source === 'positions' && !onLine ? seen(lanes[laneAt(boxes, hv.y)] ?? null) : null;
    // A lane pointed at in the Range panel: its circles of the time selected.
    const range = state.range && !state.range.draft ? { from: state.range.t0, to: state.range.t1 } : null, onCard = range && seen(laneById(this.#moCard.lit));
    // The name the keyboard stands on gives way to the mouse, in the Groups and the Range panel too.
    const nameAt = !hv && !cell && !onLine ? this.#named ?? (onCard || this.#panelBand(true) ? null : this.#focused) : null, onName = seen(laneById(nameAt));
    // One group pointed at by itself: its row, or the tag of it on a lane.
    const groupPick = rowPick ?? (nameAt?.startsWith('tag:') ? pickOfBand(nameAt.slice(4)) : null);
    const here = onLine ?? onBars ?? onName, shownLane = (p: Parameters<typeof laneOfPick>[1]): string | null => seen(laneById(laneOfPick(lanes, p)))?.id ?? null, lockLane = shownLane(lock);
    // The bar clicked: its lane, else (locked or shown alone since) the locked group's or the one shown; where a group is locked in that lane, the group's.
    const clicked = pinned ? seen(laneById(this.#moCell ?? lockLane ?? this.#solo)) : null;
    this.#moClicked = clicked?.id ?? null;
    const clickedPick = clicked && (lock && lockLane === clicked.id ? lock : clicked.pick);
    // While a bar is clicked, whatever is pointed at is read in it: the same bar, lane by lane. In the lanes a time with nothing recorded is a bar too:
    // circles can stand there.
    // Without its lane (a lock let go, its lane switched off) the bar is only a time read: what is pointed at is lit whole.
    const only = clicked !== null, gap = onBars && !read && slotT !== null ? { from: slotT, to: slotT + step } : null, bar = read && (pinned !== null || nameAt === null) ? { from: read.t, to: read.t + step } : gap;
    // Over the bars of the lane a group is locked in, that group's own bars are the ones drawn out: they are what is pointed at.
    // Its name and its line are the whole lane's, a bar clicked or not.
    const herePick = here && (lock && here === onBars && here.id === lockLane ? lock : here.pick);
    const pick = groupPick ?? herePick ?? onCard?.pick ?? null, held = clickedPick ?? lock ?? seen(laneById(this.#solo))?.pick ?? null, panelPick = this.#panelPick(true), stands = held ? null : this.#panelPick(false), heldOpen = held ?? stands;
    // Pointing lights every circle of the group, wherever in its lane the pointer is (right of the newest bar too); only a bar clicked lights its
    // own alone (Karl, 2026-12-12: "click on one of them and have those light up and everything else dim down"; 2026-12-13: "only if we click").
    const own = only ? bar : null;
    this.#lit = { at: groupPick || herePick ? { pick: pick!, bar, held: pinned !== null, own } : onCard ? { pick: onCard.pick, own: range } : panelPick && { pick: panelPick },
      held: pinned ? { pick: only ? held : heldOpen, bar, held: true, own } : heldOpen && { pick: heldOpen } };
    // A group by account size has no circles: its quarter hours in view, along the chart's foot.
    const sized = pick ?? held;
    if (sized?.kind === 'band' && sized.split === 'size') {
      const ms = Math.max(step, QUARTER_MS), quarters = ms === step ? inView : this.#quarters.get({ historyVersion: lf.historyVersion, tailVersion: lf.tailVersion, tailChangedFrom: lf.tailChangedFrom, step: ms, replayAt, from: Math.floor(v.t0 / ms) * ms, to: Math.ceil(v.t1 / ms) * ms }, () => lf.dataView());
      this.#strip = ordersStrip(sized, quarters, edge, coins);
    }
    // The lane it is in. Pointed at by its row, its line, its tag or its name, the others step back; over its bars they do not, where a bar is read across lanes.
    // In a lane switched off there is nothing to set apart: the lanes shown stay as they are, the group's row and its circles say it.
    const group = groupPick && groupPick.kind !== 'preset' ? groupPick : null, front = shownLane(group) ?? (onLine ?? onName)?.id ?? null;
    const panelLane = (pointed: boolean): string | null => { const b = this.#panelBand(pointed); return b && shownLane({ kind: 'band', split: b.split, index: bandIndex(b.key) }); };
    // The table's sentence is that lane's too.
    const pointed = lanes.findIndex(l => l.id === (laneOfPick(lanes, group) ?? front ?? (this.pointer ? onBars?.id : null) ?? panelLane(true) ?? clicked?.id));
    const framed = front ?? onBars?.id ?? panelLane(true) ?? lockLane ?? (stands && panelLane(false));
    // A group locked from the table stands out: under All 8 its own lane, under the four lanes its own net at every bar drawn on the lane it is part of,
    // over that lane's bars made faint, from the same zero and on the same scale (a group can sell more than its lane, or buy while its lane sells).
    // The other lanes step back while no lane is shown alone.
    const lockHost = lockLane !== null ? lanes.find(l => l.id === lockLane) ?? null : null;
    // While another group of that lane is pointed at, that one's; while the lane itself is, its whole bars: the bars drawn out are the group the chart lights.
    const told = pick ?? panelPick, out = told && lockHost && (samePick(told, lockHost.pick) || (told.kind !== 'preset' && shownLane(told) === lockLane)) ? told : lock;
    const lockNets = out && lockHost && !samePick(lockHost.pick, out) ? slots.map(s => laneFigures(s, { pick: out }, coins).net) : null;

    const top = boxes[0]!.y0, foot = boxes[boxes.length - 1]!.y1;
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, pw, h); ctx.clip();
    // Time not recorded, across every lane: hatched strongly where nothing was recorded, faintly where part of it was.
    const pattern = this.#pattern(ctx, p.muted), byT = new Map(slots.map((s, j) => [s.t, j] as const));
    if (pattern) {
      ctx.fillStyle = pattern;
      let run: { x0: number; x1: number; a: number } | null = null;
      const flush = (): void => { if (run && run.x1 > run.x0) { ctx.globalAlpha = run.a; ctx.fillRect(run.x0, top, run.x1 - run.x0, foot - top); } run = null; };
      for (let t0 = Math.floor(v.t0 / step) * step; t0 < v.t1; t0 += step) {
        const j = byT.get(t0), c = j === undefined ? slotCover(t0, step, 0, since, edge, known(t0, t0 + step)) : covers[j]!;
        const a = c.state === 'missing' ? 0.55 : c.state === 'short' ? Math.round((0.15 + 0.4 * (1 - c.share)) * 20) / 20 : 0;
        const x0 = v.xOf(t0, pw), x1 = v.xOf(t0 + step, pw);
        if (!a) { flush(); continue; }
        if (run !== null && (run as { a: number }).a === a) (run as { x1: number }).x1 = x1; else { flush(); run = { x0, x1, a }; }
      }
      flush();
      ctx.globalAlpha = 1;
    }
    // The bar read, lightly, behind every lane; the bar pinned more strongly, with its edges, and every other bar dimmed.
    const band = under ?? (rowPick ? read : null), shade = band && band !== pinned ? { from: band.t, to: band.t + step } : gap;
    if (shade) paintColumn(ctx, p, v.xOf(shade.from, pw), v.xOf(shade.to, pw), pw, top, foot);
    // A lane pointed at in the Range panel is read over the time selected, a group in the Groups panel over all of it: a bar clicked sets no other time
    // back meanwhile.
    const byPanel = !groupPick && !herePick, byCard = byPanel ? onCard : null, atBar = byPanel && (onCard || panelPick) ? null : pinned;
    const marks: LaneMarks = { front, over: onBars?.id ?? onCard?.id ?? panelLane(true), locked: lockLane, solo: this.#solo, clicked: atBar && clicked ? clicked.id : null, bar: atBar?.t ?? null };
    if (pinned) {
      const px0 = Math.round(v.xOf(pinned.t, pw)), px1 = Math.max(px0 + 1, Math.round(v.xOf(pinned.t + step, pw)));
      ctx.fillStyle = p.text; ctx.globalAlpha = p.dark ? 0.12 : 0.09; ctx.fillRect(px0, top, px1 - px0, foot - top);
      ctx.globalAlpha = 0.45; ctx.fillRect(px0, top, 1, foot - top); ctx.fillRect(px1 - 1, top, 1, foot - top); ctx.globalAlpha = 1;
    }
    const litBand: [number, number] | null = byCard && range
      ? [Math.floor(range.from / step) * step, Math.max(Math.floor(range.from / step) * step + step, Math.ceil(range.to / step) * step)] : null;
    boxes.forEach((b, i) => {
      const lane = lanes[i]!, off = hidden.has(lane.id);
      const ghost = lockNets !== null && lane.id === lockLane ? 0.3 : 1;
      // A lane pointed at in the Range panel: the others faint inside the selection (whole bars), as the panel adds them up.
      const faint = litBand !== null && byCard !== lane, strength = (t: number): number => laneStrength(marks, lane.id, t) * (faint && t >= litBand![0] && t < litBand![1] ? 0.25 : 1);
      if (b.rule) { ctx.fillStyle = p.line; ctx.globalAlpha = 0.9; ctx.fillRect(0, Math.round(b.y0 - 2), pw, 1); }
      ctx.fillStyle = p.line; ctx.globalAlpha = off ? 0.25 : 0.55; ctx.fillRect(0, b.mid - 0.5, pw, 1); ctx.globalAlpha = 1;
      if (framed === lane.id) { ctx.strokeStyle = p.text; ctx.globalAlpha = 0.55; ctx.lineWidth = 1; ctx.strokeRect(0.5, Math.round(b.y0) + 0.5, pw - 1, Math.max(1, Math.round(b.y1 - b.y0) - 1)); ctx.globalAlpha = 1; }
      if (off) return;
      const k = b.half / scale, laneNets = nets[i]!, laneLoud = loud?.[i] ?? null;
      for (let j = 0; j < slots.length; j++) {
        const s = slots[j]!;
        if (s.t + step <= v.t0 || s.t >= v.t1) continue;
        const c = covers[j]!, val = laneNets[j]!, strong = strength(s.t);
        const x0 = v.xOf(s.t, pw), x1 = v.xOf(s.t + step, pw);
        const bw = Math.max(1, Math.min((x1 - x0) * 0.72, 40)), bx = (x0 + x1) / 2 - bw / 2;
        if (val === 0) {
          // Recorded, and as much bought as sold: a neutral tick on the zero line.
          if (c.state !== 'missing') { ctx.fillStyle = p.muted; ctx.globalAlpha = 0.7 * strong; ctx.fillRect(bx, b.mid - 1, bw, 2); ctx.globalAlpha = 1; }
          continue;
        }
        const abs = Math.abs(val), barH = Math.max(1, Math.min(b.half, abs * k)), up = val > 0, col = up ? p.bid : p.ask;
        const by = up ? b.mid - 0.5 - barH : b.mid + 0.5, isLoud = laneLoud?.has(s.t) ?? false;
        const alpha = (lane.muted ? 0.5 : laneLoud ? (isLoud ? 1 : 0.7) : 0.84) * ghost * strong;
        ctx.fillStyle = col; ctx.globalAlpha = c.dashed ? alpha * 0.5 : alpha;
        ctx.fillRect(bx, by, bw, barH);
        if (c.dashed && bw >= 4 && barH >= 3) {
          ctx.strokeStyle = col; ctx.globalAlpha = alpha; ctx.lineWidth = 1; ctx.setLineDash([2, 2]);
          ctx.strokeRect(Math.round(bx) + 0.5, Math.round(by) + 0.5, Math.max(0, Math.round(bw) - 1), Math.max(0, Math.round(barH) - 1));
          ctx.setLineDash([]);
        }
        if (isLoud && bw >= 3) { ctx.strokeStyle = p.text; ctx.globalAlpha = 0.6 * strong; ctx.lineWidth = 1; ctx.strokeRect(Math.round(bx) - 0.5, Math.round(by) - 0.5, Math.round(bw) + 1, Math.round(barH) + 1); }
        if (isLoud) {
          // A dot just past its tip, in the text's ink over a ring of the panel's (Flow history marks an unusual share so): an unusual bar is
          // found at a glance in eight lanes of small bars, and never in a side's colour or amber, which would read as buying or selling.
          const r = Math.min(2.5, Math.max(1.5, bw / 6)), cx = bx + bw / 2;
          const cy = Math.max(b.y0 + r + 1, Math.min(b.y1 - r - 1, up ? by - 3 - r : by + barH + 3 + r));
          ctx.fillStyle = p.panel; ctx.globalAlpha = strong; ctx.beginPath(); ctx.arc(cx, cy, r + 1, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = p.text; ctx.globalAlpha = 0.85 * strong; ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
        }
        ctx.globalAlpha = 1;
        if (abs > scale && barH > BAR_CUT_PX + BAR_CUT_H + 1) cutGap(ctx, bx, up ? by + BAR_CUT_PX : by + barH - BAR_CUT_PX - BAR_CUT_H, bw);
      }
      if (lockNets && lane.id === lockLane) {
        // That group's own bars, narrower than the lane's where there is room, so the lane's own bar still shows around it.
        for (let j = 0; j < slots.length; j++) {
          const s = slots[j]!, val = lockNets[j]!;
          if (val === 0 || s.t + step <= v.t0 || s.t >= v.t1) continue;
          const x0 = v.xOf(s.t, pw), x1 = v.xOf(s.t + step, pw), full = Math.max(1, Math.min((x1 - x0) * 0.72, 40));
          const bw = full >= 5 ? Math.max(3, full * 0.55) : full, bx = (x0 + x1) / 2 - bw / 2;
          const abs = Math.abs(val), barH = Math.max(1, Math.min(b.half, abs * k)), up = val > 0, by = up ? b.mid - 0.5 - barH : b.mid + 0.5;
          const a = (covers[j]!.dashed ? 0.6 : 0.95) * strength(s.t);
          ctx.fillStyle = up ? p.bid : p.ask; ctx.globalAlpha = a; ctx.fillRect(bx, by, bw, barH);
          if (bw >= 3) { ctx.strokeStyle = p.panel; ctx.globalAlpha = 0.9 * a; ctx.lineWidth = 1; ctx.strokeRect(Math.round(bx) - 0.5, Math.round(by) - 0.5, Math.round(bw) + 1, Math.round(barH) + 1); }
          ctx.globalAlpha = 1;
          if (abs > scale && barH > BAR_CUT_PX + BAR_CUT_H + 1) cutGap(ctx, bx, up ? by + BAR_CUT_PX : by + barH - BAR_CUT_PX - BAR_CUT_H, bw);
        }
      }
    });
    if (clicked && pinned) {
      const b = boxes[lanes.indexOf(clicked)]!, x0 = Math.round(v.xOf(pinned.t, pw)), x1 = Math.max(x0 + 3, Math.round(v.xOf(pinned.t + step, pw)));
      ctx.strokeStyle = p.text; ctx.lineWidth = 1.5; ctx.strokeRect(x0 + 0.75, Math.round(b.y0) + 0.75, x1 - x0 - 1.5, Math.max(1, Math.round(b.y1 - b.y0) - 1.5)); ctx.lineWidth = 1;
    }
    // Where recording began: a dotted line and its words, as the Funding pane marks its reach.
    if (since !== null && since > v.t0 && since < v.t1) {
      const sx = Math.round(v.xOf(since, pw)) + 0.5;
      if (sx > 0 && sx < pw) {
        ctx.save();
        ctx.strokeStyle = p.muted; ctx.setLineDash([2, 3]); ctx.beginPath(); ctx.moveTo(sx, 0); ctx.lineTo(sx, h); ctx.stroke(); ctx.setLineDash([]);
        ctx.font = '10px ui-sans-serif, system-ui, sans-serif'; ctx.fillStyle = p.muted; ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
        const room = sx - 12;
        const label = [t('Recorded since {time}', { time: clock(since, true) }), t('since {time}', { time: clock(since, true) })].find(text => ctx.measureText(text).width <= room);
        // At the foot of the lane in the middle, under its name; lanes too short for both leave it out.
        const mid = boxes.find(b => b.y1 >= h / 2) ?? boxes[0]!;
        if (label && mid.y1 - mid.y0 >= 28) ctx.fillText(label, sx - 6, mid.y1 - 7);
        ctx.restore();
      }
    }
    // The newest minutes: each lane's net over its live window, right of now where the view leaves room, else on the axis.
    const tailAt = lf.tailAt, liveOn = replayAt === null && tailAt !== null && v.t0 <= now && v.t1 >= now - step;
    // The window's minutes from the day files and the tail together (the tail's minute wins), so a window may reach past the tail's 30 minutes.
    const liveKey = `${lf.historyVersion}|${lf.tailVersion}|${coins}|${lanesKey}|${this.#makers.seen}|${prefs.liveMinutes}`;
    if (this.#live?.key !== liveKey) {
      let liveFigs: LiveFigure[] | null = null;
      if (tailAt !== null) {
        const d = lf.dataView(), cut = Math.floor(tailAt / MIN) * MIN - prefs.liveMinutes * MIN;
        liveFigs = liveFigures(mergeLiveMinutes(d.dayRows.filter(r => r.t >= cut), d.tailRows.filter(r => r.t >= cut)), lanes, tailAt, coins, prefs.liveMinutes);
      }
      this.#live = { key: liveKey, figs: liveFigs };
    }
    // Not while the window's day files are still on their way: it would read as a window recorded in part.
    const liveFigs = this.#live.figs, settled = liveFigs !== null && (lf.knows(liveFigs[0]!.from, liveFigs[0]!.at, MIN) || !lf.readingHistory);
    const figs = liveOn && settled ? liveFigs : null;
    const xNow = v.xOf(Math.min(edge, v.t1), pw);
    let caption = '', roomRight = false; // the header names the window (its menu); the caption says to when, and how much of it was recorded
    // Lanes too short for the scale's two words beside a live figure (the pane at its first 90 px): the scale is said in the header instead.
    const each = boxes[0]!.y1 - boxes[0]!.y0, short = each < SHORT_LANE_PX;
    if (figs && tailAt !== null) {
      caption = liveCaption(figs[0]!);
      // Its menu folded behind the header's key (a narrow pane): the readout names the window itself.
      if (this.#liveSel.classList.contains('folded') && !caption.includes('·')) caption = `${t('Last {n} min', { n: prefs.liveMinutes })} · ${caption}`;
      // From just right of now, never across it: where the widest figure does not fit there, they all go to the axis.
      const left = xNow + LIVE_GAP, room = pw - 4 - left;
      roomRight = this.#liveWidth(figs, lanes, boxes, hidden) <= room;
      if (roomRight) { ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; this.#paintLive(figs, lanes, boxes, hidden, left); }
    }
    ctx.restore();

    // The one scale, on the axis by the first lane; then the live figures there where the plot had no room for them.
    ctx.save(); ctx.fillStyle = p.muted; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.font = '10px ui-sans-serif, system-ui, sans-serif';
    const ax = this.w - AXIS_W + 6, b0 = boxes[0]!;
    if (!short) {
      ctx.fillText(signedAmount(scale), ax, Math.max(7, b0.mid - b0.half + 4));
      ctx.fillText(signedAmount(-scale), ax, b0.mid + b0.half - 4);
    }
    if (figs && !roomRight) {
      ctx.textAlign = 'right';
      // No figure where no lane has room for one: then the header names no live window either.
      if (!this.#paintLive(figs, lanes, boxes, hidden, this.w - 4, true, short)) caption = ''; // right-aligned on the axis
    }
    ctx.restore();
    // Older bars still on their way: said, since the time they cover is left empty until they land.
    // Up to the tail's own time: past it nothing is known yet, and a refresh of today's file would flash the word.
    const seenFrom = since === null ? v.t0 : Math.max(v.t0, since), seenTo = Math.min(v.t1, edge, lf.tailAt ?? edge);
    const reading = lf.readingHistory && seenTo > seenFrom && !lf.knows(seenFrom, seenTo, step);
    // Right after the window's menu: to when, then Delayed where the tail, read again, has said nothing newer for a minute.
    const still = lf.tailStillMs, delayed = caption !== '' && still !== null && still > LIVE_DELAYED_MS;
    if (this.#liveSel.disabled === (caption !== '')) this.#liveSel.disabled = caption === '';
    // A group by account size, or Unlabelled: it lights no circle, and whoever points at it or holds it is owed the reason (none are drawn in a replay).
    const dark = this.positions.drawn ? unlitWords(pick, held, this.positions.banded) : '';
    // That reason alone: beside the time and the scale it would be cut short before it was said.
    setText(this.#flowNote, dark || [caption, delayed ? t('Delayed') : '', cramped ? t('All 8 needs more height: drag the pane\'s top edge up.') : '', reading ? t('Loading…') : '', short ? `${t('Scale')} ±${amount(scale)}` : '',
      trouble || (learning ? t('Highlights: the usual range is still being learned ({span} needed).', { span: durationText(hl.length * step) }) : '')].filter(Boolean).join(' · '));

    this.#layLanes(lanes, boxes, hidden);
    this.#moLanes = { boxes, ids: lanes.map(l => hidden.has(l.id) ? null : l.id) };

    // The table of the split's bands at the bar read, the lanes' nets and that bar in words under it; the pop-up only where no table is drawn.
    let at: TablePlace | null = null;
    const cap = laneTableRowCap(h), cover = read ? slotCover(read.t, step, read.coverMs, since, edge, known(read.t, read.t + step)) : null;
    const focus = lock ? { name: lock.kind === 'band' ? hlName(lock.key) : otherName(this.#makers.seen), pick: lock } : null;
    // With Table on the lines under it say the bar read (the pinned one first); with it off the pop-up says the bar clicked too, else the one under the pointer.
    const cardSlot = prefs.table || pinned ? read : under, cardCover = cardSlot ? slotCover(cardSlot.t, step, cardSlot.coverMs, since, edge, known(cardSlot.t, cardSlot.t + step)) : null;
    const cardUnusual = cardSlot && loud ? loud.map(set => set.get(cardSlot.t)) : undefined;
    const card = cardSlot && cardCover ? laneCardLines({ slot: cardSlot, lanes, hidden, pointed, solo: this.#solo, cover: cardCover, split, labels: lf.labels, coins, unusual: cardUnusual, focus }) : null;
    if (prefs.table && cap >= 1) {
      const other = otherName(this.#makers.seen);
      const lockKey = lock ? (lock.kind === 'band' ? lock.key : lock.kind) : '';
      const memoKey = `${lf.version}|${split}|${read ? read.t : 'gap'}|${step}|${replayAt ?? ''}|${cap}|${nicknamesOn() ? 1 : 0}|${other}|${lockKey}`;
      if (this.#flowTableMemo?.key !== memoKey) this.#flowTableMemo = { key: memoKey, rows: laneTableRows(read, split, cap, other, lock) };
      const rows = this.#flowRows = this.#flowTableMemo.rows;
      // The rows of what the chart lights, by the one rule: what is pointed at, else what is held. A lane's are its groups (+PnL's are four) and its line; a
      // group's is its own alone, also where its lane's bars are read through it (a group locked).
      const one = pick ?? panelPick ?? heldOpen, named = one && (lanes.find(l => samePick(l.pick, one)) ?? null);
      const litRows = rows.flatMap((r, j) => r.pick && (named ? inLane(named.pick, r.pick) : one !== null && samePick(one, r.pick)) ? [j] : []);
      const focusRow = lock ? rows.findIndex(r => r.pick !== null && samePick(r.pick, lock)) : -1;
      const lines = tableLines(card);
      // Where every line does not fit under the rows: how unusual a lit bar is first (its lane named in it), then the lanes' nets.
      const sigma = lines.filter(l => l.label === t('Unusual'));
      // The group locked first: its shares of everyone's buys and sells (its net is its lit row's), then the lanes' nets.
      const mine = focus ? lines.filter(l => l.label === focus.name || l.label === t('Of all buys') || l.label === t('Of all sells')) : [];
      // Under All 8 a lane is a row of the table, which says its net already.
      const nets3 = prefs.all8 ? sigma : [...sigma, ...lines.filter(l => l.label !== undefined && !l.wrap && l.label !== focus?.name && lanes.some(x => x.name === l.label))];
      // Room for one line only: how unusual, else the lane pointed at, never another's.
      const own1 = sigma.length ? undefined : nets3.find(l => l.label === (named ?? lanes.find(x => one !== null && one.kind !== 'preset' && x.id === laneOfPick(lanes, one)))?.name), first = own1 ? [own1] : nets3.slice(0, 1);
      at = this.#flowTable.draw(ctx, p, { w: this.w, h, plotW: pw, axisW: AXIS_W, pointing: this.pointer !== null, rest: !state.hover && nameAt === null }, {
        heads: [t('Live market orders'), t('Bought'), t('Sold'), t('Net')],
        minCols: 4, plateMin: 4, cardCols: 1, focus: focusRow, lit: litRows, litLine: named?.name ?? null,
        foot: read && cover ? laneTableFoot(read, cover) : `${slotT !== null ? clock(slotT, true) : ''} · ${t('no data')}`,
        rows: laneTableCells(rows, read !== null, p, coins), briefRoom: true,
        restKey: `${state.marketId}|${step}|${split}|${prefs.all8 ? 1 : 0}`,
        lines, briefs: mine.length ? [[...mine.slice(1), ...nets3], mine.slice(1), mine.slice(1, 2)] : nets3.length ? [nets3, first] : [],
      });
    } else {
      this.#flowRows = [];
    }
    this.#place = at;
    const underBar = hv && hv.source === 'positions' && this.pointer ? Math.floor(hv.t / step) * step : null, sel = state.range;
    if (sel?.pane === 'positions' && sel.draft) this.#moQuiet = underBar; else if (underBar !== this.#moQuiet) this.#moQuiet = null;
    const quiet = underBar !== null && underBar === this.#moQuiet;
    // With Table on, the table says the bar and no pop-up opens beside it, whatever of its lines fit (Karl, 2026-12-10), as on the New positions view.
    if (!quiet && hv && hv.source === 'positions' && card && this.pointer && !at) this.#card.show(card, this.pointer.x, this.pointer.y);
    else this.#card.hide();
  }

  /** The widest text the live figures would draw right of now, in the fonts `#paintLive` uses. */
  #liveWidth(figs: readonly LiveFigure[], lanes: readonly FlowLane[], boxes: readonly LaneBox[], hidden: ReadonlySet<string>): number {
    const { ctx } = this;
    let widest = 0;
    boxes.forEach((b, i) => {
      const f = figs[i], lane = lanes[i]!;
      if (!f || hidden.has(lane.id)) return;
      const each = b.y1 - b.y0;
      ctx.font = `600 ${each < 16 ? 10 : 11}px ${MONO}`; widest = Math.max(widest, ctx.measureText(liveText(f.net, f)).width);
    });
    return widest;
  }

  /**
   * Each lane's live figure (its live window's net) at its zero line, at `right`: from it right of now (the context's alignment left), or
   * ending at it on the axis; whether any was drawn. On the axis of short lanes (`short`) the scale is in the header, so every lane has its place.
   */
  #paintLive(figs: readonly LiveFigure[], lanes: readonly FlowLane[], boxes: readonly LaneBox[], hidden: ReadonlySet<string>, right: number, axis = false, short = false): boolean {
    const { ctx, palette: p } = this;
    let drawn = false;
    boxes.forEach((b, i) => {
      const f = figs[i], lane = lanes[i]!;
      if (!f || hidden.has(lane.id)) return;
      const each = b.y1 - b.y0;
      if (axis && each < (short ? 11 : 22)) return; // lanes not short have room for the first lane's figure beside the scale's words
      drawn = true;
      const ink = (v: number): string => v > 0 ? tableInk(p.bid, p) : v < 0 ? tableInk(p.ask, p) : p.muted;
      const dim = this.#solo !== null && this.#solo !== lane.id ? 0.35 : lane.muted ? 0.75 : 1;
      ctx.globalAlpha = dim;
      ctx.font = `600 ${each < 16 ? 10 : 11}px ${MONO}`; ctx.fillStyle = ink(f.net);
      ctx.fillText(liveText(f.net, f), right, b.mid);
      ctx.globalAlpha = 1;
    });
    return drawn;
  }

  /**
   * The blocks in view, the scale and the notes on the plot; given back for the header's line: today's note where the plot had no room for it, and the
   * days (their starts) whose files do not tell the group chosen apart where the plot could not say so.
   */
  #paint(days: ReturnType<Positions['days']>, pw: number): { todayNote: string | null; unread: number[] } {
    const { ctx, palette: p, view: v, h } = this, now = pageNow();
    const bars = days.flatMap(d => d.bars), scale = countScale(bars, v.t0, v.t1);
    this.#bars = bars;
    const top = 4, zeroY = Math.round(h / 2) + 0.5, half = Math.max(4, h / 2 - top), k = half / scale;
    // The block under this pane's pointer, else the pinned one. None while a stretch is being selected here, nor the one the drag ended on until
    // the pointer leaves it: the Range panel speaks of them all.
    const hv = this.store.state.hover, sel = this.store.state.range, under = hv && hv.source === 'positions' ? blockAt(bars, hv.t, now) : null;
    if (sel?.pane === 'positions' && sel.draft) this.#quiet = under?.start ?? null; else if ((under?.start ?? null) !== this.#quiet) this.#quiet = null;
    const hovered = under && under.start === this.#quiet ? null : under;
    // A pinned block the view has left is not read: it stands again when the view comes back to it, as a bar of Market orders does.
    const pinned = this.#pinned !== null ? bars.find(b => b.start === this.#pinned && blockIn(b, v, now)) ?? null : null, at0 = pinned ?? hovered;
    // A block whose file does not tell the group chosen apart has nothing to light.
    const active = at0?.unread ? null : at0;
    // The table, and the side of it under the pointer (as the last frame placed it): that side is lit here and on the map.
    const at = this.#place = this.positions.prefs.value.table ? this.#drawTable(days, pinned, now) : null;
    if (!at) this.#detailShown(null);
    const row = at ? this.#table.hovered : -1, lights = row >= 0 ? this.#rowLights[row] ?? null : null, side = lights?.side ?? 0;
    const blockPx = pw / Math.max(1, v.t1 - v.t0) * (6 * 3_600_000), gap = Math.max(1, Math.min(5, blockPx * 0.06));
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, pw, h); ctx.clip();
    // The zero line where there are days, and "no data" where the index has a gap.
    ctx.fillStyle = p.muted; ctx.globalAlpha = 0.55;
    for (const d of days) { const a = Math.max(0, v.xOf(d.dayStart, pw)), b = Math.min(pw, v.xOf(d.dayStart + DAY_MS, pw)); if (b > a) ctx.fillRect(a, zeroY - 0.5, b - a, 1); }
    ctx.globalAlpha = 1;
    this.#gaps(days, pw, zeroY);
    const unread = this.#unreadDays(days, pw, zeroY, now);
    for (const d of days) for (const bar of d.bars) {
      const end = shownEnd(bar, now);
      const x0 = v.xOf(bar.start, pw) + gap, x1 = v.xOf(end, pw) - (end === bar.end ? gap : 0);
      if (x1 < 0 || x0 > pw || x1 - x0 < 1) continue;
      const lit = active?.start === bar.start, dim = active && !lit ? 0.45 : 1;
      if (lit || at0?.start === bar.start) paintColumn(ctx, p, x0 - gap, x1 + gap, pw, 0, h);
      if (bar.unread) continue;
      // The side that leads among those still open drawn stronger, the other paler (`dominance`); today's paler again, told by their dashes.
      const strength = dominance(bar.long.open, bar.short.open);
      for (const long of [true, false]) {
        const s = long ? bar.long : bar.short, col = long ? p.bid : p.ask, fillH = s.open * k, lineH = s.seen * k, faint = side && long !== side > 0 ? dim * 0.3 : dim;
        const lean = (long ? strength.long : strength.short) / STRENGTH_EVEN;
        ctx.fillStyle = col; ctx.globalAlpha = Math.max(0.08, (bar.provisional ? 0.5 : 1) * STRENGTH_EVEN * lean * faint);
        if (fillH > 0) ctx.fillRect(x0, long ? zeroY - 0.5 - fillH : zeroY + 0.5, x1 - x0, fillH);
        if (lineH >= 1) {
          ctx.save(); ctx.strokeStyle = col; ctx.globalAlpha = Math.max(0.12, Math.min(0.95, (bar.provisional ? 0.85 : 0.78) * lean) * faint); ctx.lineWidth = 1;
          if (bar.provisional) ctx.setLineDash([3, 2]);
          const y = long ? zeroY - 0.5 - lineH : zeroY + 0.5;
          ctx.strokeRect(Math.round(x0) + 0.5, Math.round(y) + 0.5, Math.max(0, Math.round(x1 - x0) - 1), Math.max(0, Math.round(lineH) - 1));
          ctx.restore();
        }
      }
      ctx.globalAlpha = 1;
    }
    this.#unlabelled(days, pw);
    // A table over the plot stands where the note would: the header says it then.
    const todayNote = this.#todayNote(days, pw, zeroY, at?.plate !== true);
    ctx.restore();
    // The count scale on the pane's axis: the longs' at the top, the shorts' at the foot, zero between.
    ctx.save(); ctx.fillStyle = p.muted; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.font = '10px ui-sans-serif, system-ui, sans-serif';
    const ax = this.w - AXIS_W + 6;
    ctx.fillText(countText(scale), ax, Math.max(7, zeroY - half)); ctx.fillText('0', ax, zeroY); ctx.fillText(countText(scale), ax, Math.min(h - 7, zeroY + half));
    ctx.restore();
    this.#settle(active, side, at !== null, lights);
    return { todayNote, unread };
  }

  /**
   * Days whose files do not tell the group chosen, one of the eight, apart: hatched as time not recorded is in Market orders, and said once in each
   * stretch of them that has the room; the starts of those it could not be said of.
   */
  #unreadDays(days: ReturnType<Positions['days']>, pw: number, zeroY: number, now: number): number[] {
    const { ctx, palette: p, view: v } = this, runs: { from: number; to: number; starts: number[] }[] = [];
    for (const d of days) {
      if (!d.unread) continue;
      const end = d.bars.reduce((m, b) => Math.max(m, shownEnd(b, now)), d.dayStart), last = runs[runs.length - 1];
      if (last && last.to === d.dayStart) { last.to = end; last.starts.push(d.dayStart); } else runs.push({ from: d.dayStart, to: end, starts: [d.dayStart] });
    }
    if (!runs.length) return [];
    const pattern = this.#pattern(ctx, p.muted), unsaid: number[] = [];
    ctx.save(); ctx.font = '10px ui-sans-serif, system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const r of runs) {
      const a = Math.max(0, v.xOf(r.from, pw)), b = Math.min(pw, v.xOf(r.to, pw)), text = [t('no profit groups on record'), t('no data')].find(s => ctx.measureText(s).width + 16 <= b - a);
      if (pattern) { ctx.fillStyle = pattern; ctx.globalAlpha = 0.3; ctx.fillRect(a, 0, b - a, this.h); ctx.globalAlpha = 1; }
      if (!text) { unsaid.push(...r.starts); continue; }
      if (text === t('no data')) unsaid.push(...r.starts);
      const w = ctx.measureText(text).width, x = (a + b) / 2;
      ctx.fillStyle = p.panel; ctx.globalAlpha = 0.85; ctx.fillRect(x - w / 2 - 4, zeroY - 8, w + 8, 16); ctx.globalAlpha = 1;
      ctx.fillStyle = p.muted; ctx.fillText(text, x, zeroY);
    }
    ctx.restore();
    return unsaid;
  }

  /** Days of the view the index has no files for (before today, after the record's first day): a gap, named where there is room. */
  #gaps(days: ReturnType<Positions['days']>, pw: number, zeroY: number): void {
    const index = this.positions.source.index;
    if (!index?.days.length) return;
    const { ctx, palette: p, view: v } = this, held = new Set(days.map(d => d.day)), first = Date.parse(`${index.days[0]}T00:00:00Z`);
    const todayStart = index.today ? Date.parse(`${index.today}T00:00:00Z`) : Math.floor(pageNow() / DAY_MS) * DAY_MS;
    ctx.save(); ctx.fillStyle = p.muted; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = '10px ui-sans-serif, system-ui, sans-serif';
    for (let d = Math.max(first, Math.floor(v.t0 / DAY_MS) * DAY_MS); d < Math.min(v.t1, todayStart); d += DAY_MS) {
      const name = dayText(d);
      if (held.has(name) || (index.days.includes(name) && !this.positions.source.missing(name))) continue;
      const a = Math.max(0, v.xOf(d, pw)), b = Math.min(pw, v.xOf(d + DAY_MS, pw));
      if (b - a >= 60) ctx.fillText(t('no data'), (a + b) / 2, zeroY);
    }
    ctx.restore();
  }

  /** A day whose positions the record saw only in part (many unlabelled): said quietly at the day's top left, where there is room. */
  #unlabelled(days: ReturnType<Positions['days']>, pw: number): void {
    const { ctx, palette: p, view: v } = this;
    ctx.save(); ctx.font = '9px ui-sans-serif, system-ui, sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    for (const d of days) {
      if (d.unlabelled < UNLABELLED_SAID || d.unread) continue;
      const a = Math.max(0, v.xOf(d.dayStart, pw)) + 3, b = Math.min(pw, v.xOf(d.dayStart + DAY_MS, pw)), text = t('{share} with no group', { share: `${Math.round(d.unlabelled * 100)}%` }), w = ctx.measureText(text).width;
      if (b - a < w + 8) continue;
      ctx.globalAlpha = 0.85; ctx.fillStyle = p.panel; ctx.fillRect(a - 2, 1, w + 4, 11); ctx.globalAlpha = 1; ctx.fillStyle = p.muted; ctx.fillText(text, a, 2);
    }
    ctx.restore();
  }

  /** Today's blocks are provisional: said beside the last of them, with the snapshot's time, where the view has room after it; else given back for the header. */
  #todayNote(days: ReturnType<Positions['days']>, pw: number, zeroY: number, room: boolean): string | null {
    const today = days.find(d => d.provisional), last = today?.bars[today.bars.length - 1];
    if (!today || !last) return null;
    const { ctx, palette: p, view: v } = this, note = t('today: still open at the latest snapshot, {time} UTC', { time: utcClock(last.anchor.asOf) });
    if (!room) return note;
    ctx.save(); ctx.font = '10.5px ui-sans-serif, system-ui, sans-serif';
    // Two lines beside the last block (the words wrapped where the language puts its spaces), as wide as the longer.
    const measure = (line: string): number => ctx.measureText(line).width, lines = wrapText(measure, note, Math.max(120, measure(note) / 2 + 24), 2);
    const x = v.xOf(Math.min(last.end, Math.max(pageNow(), last.start)), pw) + 10, w = Math.max(...lines.map(measure)) + 16;
    if (x + w <= pw - 4 && x > 0 && lines.length <= 2) {
      ctx.strokeStyle = p.muted; ctx.globalAlpha = 0.9; ctx.setLineDash([3, 2]); ctx.lineWidth = 1; ctx.strokeRect(Math.round(x) + 0.5, Math.round(zeroY - 12) + 0.5, 10, 8); ctx.setLineDash([]);
      ctx.globalAlpha = 1; ctx.fillStyle = p.muted; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      lines.forEach((line, i) => ctx.fillText(line, x + 16, zeroY + (lines.length === 1 ? -7.5 : i ? 7.5 : -7.5)));
      ctx.restore();
      return null;
    }
    ctx.restore();
    return note;
  }

  /**
   * The table (pane-table.ts) for the pinned block, else the one under the pointer (any pane's or the map's, the time being shared; past the newest
   * it reads the newest), else the newest in view; a moment with no block (a day without files) has dashes. Null where it does not fit.
   */
  #drawTable(days: ReturnType<Positions['days']>, pinned: BlockBar | null, now: number): TablePlace | null {
    const { ctx, palette: p, view: v } = this, hv = this.store.state.hover, prefs = this.positions.prefs.value;
    const inView = days.flatMap(d => d.bars).filter(b => b.start <= now && b.end > v.t0 && b.start < v.t1), last = inView[inView.length - 1];
    if (!last && !pinned) return null;
    const read = this.#read = pinned ?? (hv && hv.t < now ? blockAt(inView, hv.t, now) : last ?? null), detail = prefs.detail;
    // The buttons' line over the rows where the pane holds it with a row or two under it; else the table alone, with its foot, as before them.
    this.#switchH = this.h >= 50 ? 16 : this.h >= 42 ? 13 : 0;
    const shown: PositionsDetail = this.#switchH ? detail : 'table', spec = this.#detailSpec(shown, read, pinned !== null);
    const at = this.#table.draw(ctx, p, { w: this.w, h: this.h, plotW: this.plotW, axisW: AXIS_W, pointing: this.pointer !== null || this.#switchHot, rest: !hv && !this.#switchHot }, spec);
    this.#detailShown(at && this.#switchH ? { at, read, pinned: pinned !== null, detail: shown } : null);
    return at;
  }

  /** What the table says for the view chosen: its heads, rows and lines, and what each row lights when pointed at (`#rowLights`). */
  #detailSpec(detail: PositionsDetail, at: BlockBar | null, pinned: boolean): TableSpec {
    const p = this.palette, prefs = this.positions.prefs.value, restKey = `${this.store.state.marketId}|${this.positions.group}|${detail}`, footless = this.#switchH > 0;
    // A block whose file does not tell the group chosen apart: dashes, never noughts, and why.
    const read = !at || at.unread ? null : this.positions.withNewer(at), foot = at ? `${blockWords(at, pinned, 'full')}${at.unread ? ` · ${t('no profit groups on record')}` : ''}` : t('no data');
    // How many rows the pane holds under the buttons' line with their titles over them (the titles say what the figures are).
    const fit = titledRowsFit(this.h - this.#switchH);
    if (detail === 'sizes') {
      const edges = fit >= SIZE_EDGES_FINE.length + 1 ? SIZE_EDGES_FINE : fit >= SIZE_EDGES.length + 1 ? SIZE_EDGES : SIZE_EDGES_SHORT;
      const rows = read ? this.positions.sizesFor(read, edges) : null, { heads, rows: cells } = sizesTable(rows, p);
      this.#rowLights = rows && read ? rows.rows.map(r => r.long + r.short > 0 && r.hi > prefs.minUsd ? { lo: r.lo, hi: r.hi } : null) : [];
      const lines = sizesLines(read);
      return { heads, rows: cells, minCols: 5, plateMin: 5, cardCols: 5, focus: -1, foot, footless, restKey, lines, briefs: lines.length > 1 ? [lines.slice(0, 1)] : [] };
    }
    if (detail === 'usual') {
      const u = read ? this.positions.usualFor(read, () => { this.invalidate(); }) : null;
      const { heads, rows, sides } = usualTable(read, u, p, fit >= 5);
      this.#rowLights = sides.map(side => side ? { side } : null);
      return { heads, rows, minCols: 4, plateMin: 4, cardCols: 4, focus: -1, foot, footless, restKey, lines: usualLines(read, u) };
    }
    const { heads, rows } = blockTable(read, p);
    this.#rowLights = read ? [{ side: 1 }, { side: -1 }] : [];
    return { heads, rows, minCols: 4, plateMin: 4, cardCols: 4, focus: -1, foot, footless, briefRoom: true, restKey, ...blockLines(read) };
  }

  /**
   * The buttons' line where the table was placed (`at`: its rows stand `#switchH` px under it, on its plate where it has one), the block read after
   * the buttons as long as it fits; hidden with `null`. Written only when something it shows changes.
   */
  #detailShown(o: { at: TablePlace; read: BlockBar | null; pinned: boolean; detail: PositionsDetail } | null): void {
    if (!o) { if (!this.#detailBar.hidden) this.#detailBar.hidden = true; this.#switchHot = this.#switchHot && this.#detailBar.matches(':hover'); return; }
    const { at, read, pinned, detail } = o, tight = this.#switchH < 16;
    const segKey = `${detail}|${t('Table')}`;
    if (this.#detailKey !== segKey) {
      this.#detailKey = segKey;
      const seg = segmented([['table', t('Table')], ['sizes', t('Sizes')], ['usual', t('Usual')]], detail, next => { this.positions.prefs.set({ detail: next as PositionsDetail }); });
      const tips = [t('The block\'s figures: the positions seen open, those still open, the share still open (Held) and their value.'),
        t('The block\'s positions still open by size: each side\'s count, how the value splits between them, and each size\'s share of the value. Point at a size to light its positions on the chart.'),
        t('The block\'s count against the same 6-hour block of the 28 days before: the middle half shaded, the median a tick, this block a dot.')];
      [...seg.children].forEach((b, i) => { setTip(b as HTMLElement, tips[i]!); });
      this.#detailSeg.replaceChildren(seg);
    }
    const left = `${Math.round(leftGutter(this.store.state) + at.left + 3)}px`, top = `${Math.round(this.#canvasTop + at.y0 - this.#switchH)}px`;
    const s = this.#detailBar.style;
    if (s.left !== left) s.left = left;
    if (s.top !== top) s.top = top;
    this.#detailBar.classList.toggle('tight', tight);
    if (this.#detailBar.hidden) this.#detailBar.hidden = false;
    // The block read, after the buttons, within the table's width (or the lines' where wider): in full, else its day and hours, else its hours alone.
    const html = document.documentElement, wKey = `${segKey}|${t('Sizes')}|${t('Usual')}|${tight}|${html.dataset.frame ?? ''}|${html.dataset.theme ?? ''}`;
    if (this.#segW.key !== wKey) { const w = this.#detailSeg.offsetWidth; if (w > 0) this.#segW = { key: wKey, w }; }
    const ctx = this.ctx;
    ctx.save(); ctx.font = `${tight ? 9.5 : 10.5}px ui-sans-serif, system-ui, sans-serif`; // .pos-detail-time's own face, in every frame
    const segW = this.#segW.key === wKey ? this.#segW.w : 3 * (tight ? 44 : 52), room = Math.max(at.width, at.summary.length && !at.plate ? at.summaryW : 0) - segW - 12; // a plate grows to the left of the rows
    const words = (['full', 'day', 'hours'] as const).map(form => `${blockWords(read, pinned, form)}${read?.unread ? ` · ${t('no data')}` : ''}`).find((w, i, all) => i === all.length - 1 || ctx.measureText(w).width <= room)!;
    ctx.restore();
    setText(this.#detailTime, words);
  }

  /** Sync the Groups button and open Groups panel (e.g. when entering or leaving replay). */
  syncGroups(): void { this.#syncGroupsButton(); }

  /** Show the Groups button to Plus members on BTC outside replay, refresh its unusual badge, and keep an open panel in sync. */
  #syncGroupsButton(): void {
    const pos = this.positions, flows = this.groupFlows;
    const show = flows !== null && pos.offered && pos.env.coin() === 'BTC' && !pos.env.replay() && !replaying();
    if (this.#groupsBtn.hidden === show) this.#groupsBtn.hidden = !show;
    if (!show) { this.#unusualRes = null; this.#groupsPanel?.close(); return; }
    const now = Date.now();
    if (pos.drawn || this.#inFlowView || this.#groupsPanel?.open) flows.ensureRecent(now, () => { this.invalidate(); this.#groupsPanel?.sync(); });
    const res = this.#unusualRes = flows.unusual(now, pos.prefs.value.groupsSplit);
    setText(this.#groupsBtn, groupsButtonText(res, inCoins()));
    this.#groupsPanel?.sync();
  }

  /**
   * What is lit: a block (the map's dots follow it), a side of the table's, or nothing; and where no table says the block's figures (`told`), the
   * pop-up at the pointer for a hovered one, the inspector for a pinned one.
   */
  #settle(active: BlockBar | null, side: 1 | -1 | 0 = 0, told = false, lights: { side?: 1 | -1; lo?: number; hi?: number } | null = null): void {
    // A size lights its positions of the block the view reads (the rows are of that block), every block's only for a side of the figures.
    const sized = lights && (lights.lo !== undefined || lights.hi !== undefined) ? lights : null, read = sized ? active ?? this.#read : null;
    this.positions.setActive(sized && read ? { from: read.start, to: read.end, ...(sized.lo !== undefined ? { lo: sized.lo } : {}), ...(sized.hi !== undefined ? { hi: sized.hi } : {}) }
      : active ? { from: active.start, to: active.end, ...(side ? { side } : {}) } : side ? { from: -Infinity, to: Infinity, side } : null);
    if (!told) this.#table.release(); // a row a finger lit goes with the table
    const pinned = active !== null && this.#pinned === active.start, pointer = this.pointer, plot = this.heat.plotRect();
    if (!active || told || pinned || !pointer) this.#card.hide(); else this.#card.show(blockCard(this.positions.withNewer(active)), pointer.x, pointer.y);
    if (!active || told || !pinned || !plot) { this.#inspector.hide(); return; }
    const v = this.view, x = (time: number): number => plot.x + (time - v.t0) / (v.t1 - v.t0) * plot.w;
    const hist = entryHistogram(this.positions.sets(), this.positions.group, active.start, active.end);
    this.#inspector.show({ bar: this.positions.withNewer(active), lead: leadOf(active.long.open, active.short.open), hist, price: this.store.state.mark.price, unlabelled: active.unlabelled },
      x(active.start), x(active.end), plot, { top: this.root.getBoundingClientRect().top, canvas: this.canvas.getBoundingClientRect().top }, this.positions.palette);
  }
}
