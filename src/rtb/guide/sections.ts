// RTB: RTB-owned guide sections and their insertion into upstream's guide list.
// Texts stay in English here; their translations live in ./i18n/<code>.json.
import type { Section } from '../../app/guide/content.ts';

/** Upstream section our sections follow; when it is renamed or removed they fall back to the end. */
export const RTB_GUIDE_ANCHOR = 'footprint';

export const RTB_SECTIONS: readonly Section[] = [
  {
    id: 'footprint-levels', title: 'A candle\'s point of control and value area',
    blocks: [
      { t: 'p', text: 'In the **Footprint** panel, two switches under **Candle levels** add two readings to every candle of the footprint. **Point of control per candle** marks each candle\'s busiest row with a block beside the candle, on its left, at the height of that row, and a thin line under that row; the point of control is the middle of that row\'s price range. **Value area per candle** brackets the rows that hold about 70% of its volume around that row, from VAL at the bottom to VAH at the top. **Candle levels colour** sets the colour of the block, the line and the bracket, the profile colour until you choose another. Both are off at first.' },
      { t: 'p', text: 'The asterisk (*) marks names of controls and buttons added by RTB Flow Terminal: they are not part of the original page.' },
      { t: 'p', text: 'Both are read from the rows as the footprint groups them now. With automatic grouping, zooming regroups the rows, so the point of control and the edges of the value area move with them: they are levels of the rows on screen, not fixed prices.' },
      { t: 'p', text: 'A candle\'s levels are marked ≈ in its hover figures, its value-area bracket is dashed, its point-of-control block is hollow and its line is dashed, while the candle is still forming or has only just ended, when some minute of it has no trade recorded on any of the markets counted, or when its coverage is not known. With several markets added together, a market that was not recorded while the others traded is not detected, so the lack of ≈ is not proof that every market was recorded for every minute.' },
      { t: 'p', text: 'Their marks are in a neutral colour, never in the buy or sell colour: they are price levels, not sides.' },
      { t: 'p', text: 'The Bar stats settings key also has a Footprint preset beside Default, Order flow, All and None. One press shows volume, delta, point of control, how far it moved and where it sat in each candle\'s range, plus imbalance and stacked-imbalance counts; Back to my rows restores the rows you had during the same visit. Those readings use the footprint\'s price rows, so Bar stats loads them even when the Footprint is off; with it on they are the rows already drawn. The default rows and every saved page are unchanged. Beside it, Buy / sell detail shows ten rows: buy and sell volume, total volume, delta and delta %, buy and sell trade counts, liquidations, net liquidations and open-interest change.' },
    ],
  },
  {
    id: 'footprint-grouping', title: 'A fixed price grouping for the footprint',
    blocks: [
      { t: 'p', text: 'In the **Footprint** panel, **Price grouping** chooses the price step of the footprint\'s rows: **Auto**, the default, or a fixed size, shown as the price size it covers for the coin on screen. Auto regroups the rows as you zoom so they stay readable, which also changes which rows stand out; a fixed size keeps the same price rows at every zoom, so imbalances, zones, candle levels and the Bar stats rows are read on one grouping. A fixed choice is kept as a multiple of the coin\'s fine grid step, so a layout applied to another coin uses the same multiple there.' },
      { t: 'p', text: 'A fixed size that would draw rows under a few pixels tall, or too many rows in view, falls back to automatic grouping: the map says so once and the panel notes it while it lasts. The printed numbers leave on their own when rows get short.' },
      { t: 'p', text: 'Older history may have been recorded on coarser rows; a finer grouping then spreads that volume over its rows, which is an estimate, not a measurement. Changing the grouping reloads the footprint.' },
    ],
  },
  {
    id: 'footprint-styles', title: 'Footprint styles',
    blocks: [
      { t: 'p', text: 'In the **Footprint** panel, **Style** chooses how each price row is drawn: **Bars · sold × bought**, the default, keeps the original two-number drawing; **Delta profile**, **Volume profile per candle** and **Cells by intensity** redraw the same rows and keep the same row heights, point-of-control block, row line, value-area bracket and row hover totals. The choice is saved with the page and travels in layouts; every old save and layout reads the original bars.' },
      { t: 'p', text: '**Delta profile** draws one signed bar per row from the column\'s centre line: right in the buy colour when the row bought more at market, left in the sell colour when it sold more, with length by Bar width against the largest net row in view, and prints the signed delta (side colours or neutral per Number colours). **Volume profile per candle** draws one bar per row from the column\'s left edge, split into the sold share then the bought share in the sell and buy colours at Bar intensity, length by total volume against the busiest row in view, and prints the row total (or delta when Numbers is Delta) in neutral ink; its point-of-control row is outlined in the profile colour.' },
      { t: 'p', text: '**Cells by intensity** fills one full-width cell per row in the leading side\'s colour (grey when balanced), with strength from total volume against the busiest row in view on a square-root ramp (a floor so quiet rows keep texture, a ceiling below full so a few cells pop without clipping); the number inside follows Numbers: sold | bought (split), delta, total or none, in neutral ink with a background contour.' },
      { t: 'p', text: 'All three keep the same row heights and 1 px gap as the original bars, so the row hover, hover totals, point-of-control block and row line, value-area bracket, grouping, replay cut and approximate forms stay aligned. Delta profile and Volume profile leave out diagonal imbalance outlines, trap marks and venue badges because they have no fixed sold / bought halves; Cells draws the outlines and traps only with Numbers on Sold × bought, and all three leave out venue badges and venue pieces. The original bars stay the default and the panel\'s note under Style says what the chosen style leaves out.' },
      { t: 'p', text: 'Number size sets how large the footprint\'s printed numbers are: Normal is the original 10.5 px, Medium 12.5 px and Large 14.5 px. With a fixed Price grouping that leaves rows too short or narrow for the chosen size, numbers draw at the largest smaller size that fits (Normal at worst); Auto grouping coarsens rows to keep them tall enough. In Footprint mode the mode has its own Number size setting in the mode section, Medium by default, and Candle levels in the mode on by default.' },
    ],
  },
];

/** The fourth RTB section: the map's Footprint mode (S8). Kept apart from RTB_SECTIONS so earlier tests on that three-item export stay true. */
export const RTB_MODE_SECTION: Section = {
  id: 'footprint-mode', title: 'Footprint mode',
  blocks: [
    { t: 'p', text: "**Footprint mode**, in the **Footprint** panel or the FP tab of a phone's tab bar, is a mode of the same map: the heatmap stays faint behind, the map fits readable footprint candles on both axes — the time zoom frames as many candles as fit and the price axis is fitted to the lows and highs of the candles in view — and the statistics sit under the chart. Only the FP tab looks active while the mode is on; in the dock the mark moves to FP and the Map tab is not styled as active until you leave. **Heat behind** sets how much of the heatmap shows, **Candles across** how many candles fit on entering (Auto fits as many as print numbers, at least one), and **Show statistics under the candles** switches Bar stats on with the rows kept for the mode: delta, CVD and volume at first. On a computer the FP button in the map's corner tools enters and leaves it in one press (lit while the mode is on), and the panel's Enter footprint mode and Leave footprint mode buttons do the same; on a phone the FP tab enters it, and Map or FP again leaves it. Zoom stays free while in the mode: zoom in for one large candle or out until the rows stop printing numbers. Leaving restores the zoom and price axis, the heatmap, the footprint switch and the Bar stats rows you had." },
    { t: 'p', text: "While the mode is on, another tab on a phone (Liq, Tape, Flow, Book and the rest) leaves it too, so nothing of it carries into those views. Escape does not leave it: panels use Escape; use the FP map button or the panel button on a computer, or Map or FP on a phone." },
    { t: 'p', text: "The mode changes only the map, with the existing loaders and painters and no new data: the footprint is switched on, the heatmap is dimmed behind, the zoom and price axis frame readable candles and Bar stats shows the mode's rows. Rows you pick in Bar stats while in the mode are remembered for the mode alone and never replace the rows you had outside; Footprint settings such as style, grouping and colours remain ordinary settings and are kept as usual. Applying a layout while in the mode leaves the mode at once so the layout stands as applied; a layout kept while in the mode records the mode's panels and rows as they are, not the ones you had outside." },
    { t: 'p', text: "Entering Footprint mode switches Trades (the trade bubbles and live trade dust) and Liquidations (the liquidation diamonds on the map, not the liquidation levels column) off, so they do not cover the footprint's numbers. Either can still be switched on inside the mode with its usual button or key, and stays on for the visit. Leaving by any route restores both as you had them, except a switch whose value you leave different from the one the mode set, which stays as you left it; entering again switches both off anew. Older saved snapshots without these switches leave them as they are." },
    { t: 'p', text: "A reload starts outside the mode. A page closed inside it puts back the snapshot it took before entering and stays outside; switches and rows you changed meanwhile are kept. Changing the timeframe keeps you in the mode and refits the zoom and price axis for the new candles; switching to another market on the same coin stays in the mode with the view kept, and only a coin change leaves it (the page reloads on the new coin). When you leave, the zoom and price axis, the heatmap, the footprint switch, the Bar stats switch and the Bar stats rows are restored as they were when you entered; an off-centre price held while following live is not restored. If the map was following the live edge, the restored view is moved on to the live edge." },
    { t: 'p', text: "The heat map stays faint behind the footprint while the mode is on instead of disappearing as the footprint takes over: Heat behind offers Off, Faint, Soft (the default) and Medium, all low intensities, Medium still clearly fainter than the map outside the mode. Its ramp keeps the selected theme's own hues and colours, dark on dark themes and light on light ones, and changes at once with the theme. On a computer the FP corner button in the map\'s top-right row enters and leaves the mode in one press and stays lit while it is on, with Footprint mode in the Footprint panel as the second way in." },
    { t: 'p', text: "Entering Footprint mode also switches on **Stacked imbalance zones** and **Untouched points of control**, the two switches under **Running on** in the Footprint panel, unless **Zones and untouched POC in the mode** is off. Inside the mode either can be switched off in the Footprint settings; leaving by any route restores each switch you had, keeps one you changed inside, and a layout with its own footprint settings keeps the values it names. A reload inside the mode and a coin change restore these switches with the rest of the snapshot, and older saved snapshots without them leave them as they are. The runs are worked out once per load from the marked rows and the chart's candles, never every frame." },
  ],
};

/** RTB signals section (T18/T19): what each mark means and what it does not prove. */
export const RTB_SIGNALS_SECTION: Section = {
  id: 'footprint-signals', title: 'Footprint signals',
  blocks: [
    { t: 'p', text: "In the **Footprint** panel, the **Signals** section adds four switches — **Exhaustion at the extremes**, **Unusual cells**, **Large orders in their cell** and **Point-of-control path between candles** — and **Smallest large order** sets the minimum size for large orders. They are off outside Footprint mode and on by default inside it, where each can be switched off; leaving the mode restores each signal switch you had. Their marks sit at the outer end of each marked row, after the figures and bars, in a reserved 14 px strip, so they never cover a number." },
    { t: 'p', text: "**Exhaustion at the extremes** marks three or more equal price bands in the outer 15% of a candle whose aggressive volume shrinks toward the extreme (buys at the high, sells at the low), with all counted markets together; a row that straddles a band edge is split by the price it covers, so a 21-row and a 26-row candle judge alike. **Unusual cells** keeps at most the three strongest rows of a candle whose volume is more than usual at this price, over two standard deviations above the same price row in the previous 30 fully recorded closed candles (at least 12 observations). **Large orders in their cell** marks rows where recorded market orders from the chosen size up started (a buy at its lowest fill, a sell at its highest), with a solid pennant in the side's colour. **Point-of-control path between candles** draws a thin line along each exact candle's point-of-control row base and across the gap to the next, with a node." },
    { t: 'p', text: "These are readings of the rows on the grouping shown now, in dollars, not tick-level facts and not proof of a pull or a hidden order. A forming or incomplete candle is marked hollow or dashed, and the path breaks where a candle has no point of control or is incomplete. A detector that cannot judge says not judged beside nothing found; exhaustion says that when the price range is too small to judge, and unusual cells when there is too little recent history. Large orders reuse the prints the page holds from $25,000 up; where an answer was cut at 5,000 orders or does not reach the view, the panel note and the row hover say so, never silently. No delta at the extreme and no path inside a minute are claimed." },
    { t: 'p', text: "Exhaustion is read from a second load of its own at a fixed fine row step that depends only on the timeframe and the coin's price scale, like the page's grid, never on the zoom or the grouping (about $1 at 1m, $2 at 5m and 15m, and $5 at 1h for BTC). Its mark is drawn at the drawn row that holds the fine extreme, and the hover gives the fine figures and prices. The panel says in plain words when a candle is not judged: too few minutes recorded, a range too small to judge, or no fine rows from the source. Unusual cells, large orders and the POC path stay on the drawn rows." },
    { t: 'p', text: "Large orders mark at most the strongest 3 rows of a candle by the sum of its large orders; the hover still tells the large orders of any row. Every mark carries a solid halo in the panel colour and sits clear of the next mark when stacked." },
  ],
};

/** Every RTB guide section in order: the original three, the mode section and the signals section. */
export const RTB_ALL_SECTIONS: readonly Section[] = [...RTB_SECTIONS, RTB_MODE_SECTION, RTB_SIGNALS_SECTION];


function insertRtbSections(sections: Section[]): void {
  const found = sections.findIndex(section => section.id === RTB_GUIDE_ANCHOR);
  sections.splice(found >= 0 ? found + 1 : sections.length, 0, ...RTB_ALL_SECTIONS);
}

/** Return a copy with the RTB sections right after the anchor section, or at the end when the anchor id is gone. */
export function withRtbGuideSections(upstream: readonly Section[]): Section[] {
  const out = [...upstream];
  insertRtbSections(out);
  return out;
}

/** Join the RTB sections into the module's own section array in place, once, after its literal is created. */
export function joinRtbGuideSections(sections: readonly Section[]): readonly Section[] {
  insertRtbSections(sections as Section[]);
  return sections;
}
