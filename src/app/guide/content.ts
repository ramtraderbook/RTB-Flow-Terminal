import { mayDownload } from '../data/access.ts';
import { horizonInPlus } from '../plus/config.ts';
import type { SceneId } from '../macro/tour/scenes.ts';

/**
 * The guide's text, as data. Inline markup in any string: `**bold**`, `code` between backticks, and `[[Key]]` for a keyboard key.
 * Figures are named animations drawn by `figures.ts`. The aim is a page that leaves the reader with a working picture of what each part is for.
 * It may grow as the page does (the sixteen minutes it once fitted in were a habit, not a rule): add what a reader needs to understand something,
 * never text to fill a section or a second way of saying what is already said, and leave what is deeper to the "?" panels, which share their text
 * with the tooltips. A section a feature gets is named in that feature's `HELP` entry (`guide:` in `help.ts`), so its "?" panel links here.
 *
 * `part` is the heading the contents list shows above a section: it starts a group of sections, which run on until the next `part`.
 * `book`: each of the page's two views has a guide of its own in the one window (`sectionsOf`); a section without one is the Live view's.
 * `show` on a block (for a list: by item): the part of the Macro view's tour that shows what is said there, played on the page by its "Show me".
 * `go` on a paragraph: a key under it that starts what it tells of, the whole of that tour or the course.
 */
import { joinRtbGuideSections } from '../../rtb/guide/sections.ts'; // RTB: our own guide sections
export type FigureId = 'anatomy' | 'macro-anatomy' | 'level-select' | 'colours' | 'recording' | 'zoom-price' | 'zoom-time' | 'pan' | 'flow' | 'mirror' | 'footprint' | 'plus-history' | 'plus-groups' | 'plus-trades' | 'plus-heal' | 'macro-compass' | 'macro-horizon' | 'positions-life' | 'positions-size' | 'positions-pane' | 'market-orders' | 'scales' | 'skiron' | 'argus' | 'argus-stripe';

export type Block =
  | { t: 'p'; text: string; show?: SceneId; go?: 'tour' | 'course' }
  | { t: 'list'; items: string[]; show?: Readonly<Record<number, SceneId>> }
  | { t: 'note'; kind?: 'tip' | 'warn'; text: string }
  | { t: 'fig'; id: FigureId; caption: string }
  | { t: 'keys'; rows: [keys: string, does: string][] };

/**
 * A section; `tiers`: shown only under the tiers (`plusTiers`), the page's one accessor being `sectionsShown`. `members`: only while this browser's
 * membership has what it tells of (`mayDownload`), so nobody else reads of a feature their page does not have.
 */
export interface Section { id: string; title: string; part?: string; tiers?: true; members?: true; book?: Book | 'both'; blocks: Block[] }
export type Book = 'live' | 'macro';

export const SECTIONS: readonly Section[] = [
  {
    id: 'start', title: 'Start here', part: 'The basics',
    blocks: [
      { t: 'p', text: 'RTB Flow Terminal shows you where the orders are. An exchange keeps a list of everyone waiting to buy below the price and everyone waiting to sell above it: the **order book**. This page reads that list from the largest exchanges, adds them together and draws it as a map that moves with the price. Where a lot of size is waiting, the map lights up: those are the **walls** price tends to react to.' }, // RTB: RTB Flow Terminal name
      { t: 'p', text: 'It is free to use: no account, nothing to sign up for, and open source. Your browser connects to the exchanges itself. It also asks this site\'s history and levels services for files (the recorded days before you came, and where Hyperliquid\'s positions would be liquidated), and it only asks: nothing you do here is sent anywhere, except that with Plus your browser sends this site\'s Plus server a one-time claim when you log in, its key to renew its pass, its pass to read Plus files and, for messages with the page closed, where to send them. **Plus**, an optional paid part ($10 a month through Patreon), opens the older BTC liquidation-level history those services store, trader groups side by side, and the PnL positions on the chart; it has a section of its own near the end.' },
      { t: 'fig', id: 'anatomy', caption: 'The page at a glance, with two of the panes under the map switched on. Point at a part (hover with a mouse, tap on a touch screen) to see what it is.' },
      { t: 'list', items: [
        '**The chart**: price runs up the side, time runs left to right. The candles show what price did; the coloured map behind them is the order book through time.',
        '**The profile**, the bars at the right edge of the chart, is the order book right now.',
        '**The flow column** at the far left shows what traders did, exchange by exchange.',
        '**The order book** on the far right is the same book as a ladder of prices.',
        '**The panes underneath** (Depth, Open Interest, Delta, Liquidity Tracker, Long/Short, Funding, Bar stats and Flow history) share the chart\'s time axis. You switch them on with the **Panels** buttons of the toolbar; your own Scripts switch on in the Chart deck.',
        '**The map\'s corner**, on a computer, holds Layouts, Go to, Select (a range), Draw and Recenter. On a phone or tablet Layouts, Range and Go to are in Settings, Recenter sits beside the timeframes, and Draw is a button at the map\'s top right.',
        '**The toolbar** at the top chooses what to show and how. It is a row of boxes, called decks here: Market, Time, Heatmap, Panels, Chart, Alerts, and the page\'s own (Plus, Guide, Author, Install, Screenshot).',
        'Most buttons of the Chart and Alerts decks are **split buttons**: the button switches the feature on or off, its lamp says which, and the small key joined to its right opens its settings.',
        '**The round knob** in the toolbar\'s first box (or [[W]]) turns the page to its second view, **Macro**: a coin\'s whole price history, with indicators and a drawing toolbox. This guide has its own section for it, under **Macro**.',
        '**The status bar** along the bottom of a computer\'s window shows the connection, how many exchanges are live, the price, since when the page records, and the **Run locally**, **Keys**, clock (Local or UTC), **Language** and **Theme** buttons. On a phone the clock, the language and the theme are in Settings.',
      ] },
      { t: 'note', kind: 'tip', text: 'Short on time? The **Tour** takes a minute: its button is at the top of this window (and under Settings on a phone). Or read “Reading the map”, “Where the map\'s history comes from” and “Moving around”. Looking for one thing? Type it in the search box at the top of this window.' },
    ],
  },
  {
    id: 'heatmap', title: 'Reading the map',
    blocks: [
      { t: 'p', text: 'Every cell of the map is one price at one moment. Its colour is how much size was waiting there, added up over the exchanges you have switched on: the warmer and brighter, the bigger the order or the stack of orders. Dark and empty means little is there.' },
      { t: 'p', text: 'In the default *Size* style the scale is **logarithmic**: each step along the colour bar is a multiple, not an addition (*Sides* is linear). One gigantic order cannot turn everything else into dust, but a colour says “bigger”, not “twice as big”. The legend in the toolbar shows the dollar range the colours cover.' },
      { t: 'list', items: [
        '**Horizontal streaks are walls**: orders that stay for minutes or hours. Price often stalls, bounces or speeds up when it reaches one.',
        '**Above the price are asks** (sellers waiting), **below are bids** (buyers waiting). The default *Size* style implies the side from the position; *Sides* colours asks in the sell colour and bids in the buy colour. Every theme has a **buy colour** and a **sell colour** (blue and orange in the colour-blind safe themes, green and pink in the Light theme): bids, and the trade bubbles of market buys, take the buy colour; asks, and those of market sells, the sell colour.',
        '**A wall that appears or vanishes** means somebody changed their mind. The map records those changes, which one snapshot of the book cannot.',
      ] },
      { t: 'fig', id: 'colours', caption: 'The Contrast slider slides the colour window along the size axis. Right shows thinner liquidity; left keeps only the biggest walls, and the far left pales even those.' },
      { t: 'p', text: 'Behind the settings key at the end of the colour scale (on a phone, rows in Settings), **Colour range** on Auto keeps that window following the data, so colours do not drift while you pan, and **Level style** sets how price rows are drawn when they get thin: **Smooth** blurs the map vertically, so distant walls stay visible when you zoom out; **Crisp**, **Soft** and **Bold** draw each row as a line and let the largest ones glow; **Plain** draws the lines alone.' },
      { t: 'p', text: 'In the same panel, **Colour scale** (for the *Size* style) picks how cell sizes are mapped to colour. **Classic** uses one colour window over everything on screen. **Spot and perps apart** scores spot books and perpetual books on separate windows and keeps the stronger colour in each cell, so spot walls stay clear beside the larger perpetual books. **Walls** measures each kind against the book away from the price: the deep book near the price stays cool, walls stand out in orange, and a soft tail stops huge walls from clipping to one flat red. Under Walls, **Walls lit** sets the share of the book beyond 3 % of the price that reaches orange, from 0.3 % to 3 %.' },
      { t: 'p', text: 'The **Heatmap** deck in the toolbar chooses the **source**, which is all the exchanges added together or one exchange\'s own map, and holds the colour controls above. The two buttons in front choose what the map draws: **Order book**, or **Liquidations**, the liquidation levels as they stood over time (BTC only), where the largest levels glow (on a phone, the **Order book | Liquidations** key at the foot of the map). With **Plus**, **Compare** colours every liquidation level by who holds at least twice as much of it: the +PnL traders, the −PnL traders, or neither (mixed). Exchanges do not all publish their books as far from the price: one that looks thin may simply have a book that ends near the price. To see how far an exchange\'s book reaches, point at its line in the order book (in Compact mode), or at its chip in Settings on a phone.' },
      { t: 'p', text: 'Point at the map for the price and what rests there. **Right-click** it for the map\'s menu: **Cell details** pins a card of that price and moment to the map, with that price over the chart (bids above, asks below, and when it held the most), the exchanges that held it and on how many markets the book reached it; × or Esc closes it. **Alert at** puts a bell at that price. **Cell details** in the Heatmap panel turns the card off, or makes it open whenever the pointer rests on the map (**On hover**). On a touch screen, tap the map, then tap the small box over it.' },
      { t: 'note', kind: 'warn', text: 'A wall is an intention, not a fact. Orders can be cancelled at any moment, and some are placed to be seen. The map shows what is resting, never what will trade.' },
    ],
  },
  {
    id: 'recording', title: 'Where the map\'s history comes from',
    blocks: [
      { t: 'p', text: 'This is the most important thing to know about the heatmap. **An exchange only tells you what its order book looks like right now.** None publishes what it looked like an hour ago, so there is no history to download. The map is built by watching the books and writing them down.' },
      { t: 'p', text: 'Two recorders do the watching. **Your browser** does it while the page is open and keeps the last **24 hours** it recorded, so coming back continues the map. **A recorder that runs all day beside this site** does it too: it keeps every minute of Bitcoin\'s books and what was traded on twenty more coins. When the page opens it reads the last day from there at full detail, so a first visit is not empty.' },
      { t: 'p', text: 'Older days are drawn from coarser columns of the same recording, as fine as the zoom allows: Bitcoin\'s go back to the start of November 2026, and Ethereum\'s and Solana\'s are a trial with a coarser grid. The page only reads these files; it sends nothing back.' },
      { t: 'p', text: 'Where no recording reaches, for instance on a coin the recorder does not cover, the coloured part is a thin stripe at the right edge that grows with the minutes. A **dashed line** marks the moment the recording began. Before it the map is left empty: nothing is drawn where nothing was recorded, so every colour on the map is real.' },
      { t: 'fig', id: 'recording', caption: 'A first visit where no recording exists yet, sped up. Colour is what was recorded while the page was open; before the dashed line there is nothing to show.' },
      { t: 'list', items: [
        'Only **one tab records** at a time; another tab shows the live data and the recording so far.',
        'Time with the page closed is filled in from the recorder where it covers the coin; for any other coin it leaves a gap.',
        '**Candles and open interest are different**: they come from each exchange\'s own history, so they are there at once.',
        'The **footprint, trade bubbles, absorption marks and bar stats** are made from the recorded trades, so they have the last day where the recorder covers the coin and start empty elsewhere.',
        'A **phone** reads only the last 3 hours of the recorded history, to start fast. The **History** choice in its Settings picks 3 hours, the whole day or none.',
      ] },
    ],
  },
  {
    id: 'moving', title: 'Moving around',
    blocks: [
      { t: 'p', text: 'On a computer everything is done with the mouse, and nothing needs a click first. While the live candle is on screen the chart follows the market at the zoom you chose, and zooming holds the live edge and the current price still, so the picture swells and shrinks around them instead of sliding. Move the live candle off the screen and the chart stays where you left it; zooming then holds the point under the pointer.' },
      { t: 'keys', rows: [
        ['[[Wheel]] on the chart', 'Zoom **time and price together**, by the same amount, so the picture keeps the shape you gave it'],
        ['[[Wheel]] or drag on the price scale', 'Zoom the **price** axis (drag up zooms in, down zooms out)'],
        ['[[Wheel]] on the time labels along the bottom', 'Zoom the **time** axis'],
        ['[[Shift]] + [[Wheel]]', 'On the chart, zoom the **time** axis alone (on the price scale, time instead of price). [[Alt]] + [[Wheel]] zooms around the pointer'],
        ['Drag', 'Pan both ways. With [[Shift]], pan time only. Moved up or down, the price stays where you put it'],
        ['Drag or [[Wheel]] on a pane under the chart', 'Pan or zoom the **time** axis, which every pane shares with the chart. A maximized pane too'],
        ['Right-drag', 'Right or up zooms the time or price axis in; left or down zooms out'],
        ['[[+]], [[−]]', 'Zoom the time axis in or out'],
        ['[[1]] to [[7]]', 'The timeframe: 1m, 5m, 15m, 30m, 1h, 4h, 1d'],
        ['Double-click the price scale, [[R]], [[Home]], **Recenter**', 'Back to the live edge, price range fitted'],
        ['Double-click the chart, [[Z]]', 'Maximize the chart to the whole screen: the panels under it and the side columns fold away. Again brings them back'],
        ['**Live**, [[End]]', 'Back to the live candle at the zoom you have'],
      ] },
      { t: 'p', text: 'On a **phone or tablet** the same moves are made with fingers:' },
      { t: 'keys', rows: [
        ['**Drag**', 'Pan both ways. It carries on a little after you lift'],
        ['**Pinch**', 'Sideways zooms **time**, up and down zooms **price**, a diagonal pinch does both; what is under each finger stays under it'],
        ['**Tap**', 'Pins the crosshair and its readout above your finger. Tap again, or drag, to let go'],
        ['**Hold, then drag**', 'Slides the crosshair along without moving the map'],
        ['**Double-tap**', 'Back to the live edge, price range fitted'],
        ['**Double-tap the Liq tab\'s chart**', 'Fills the whole screen with it. Again, or Back, brings the buttons back'],
        ['**Live**', 'Back to the live candle at the zoom you have'],
        ['**Drag an axis**', 'Along the price or time scale to zoom it'],
      ] },
      { t: 'fig', id: 'zoom-price', caption: 'Wheel on the price scale: the current price stays put while the scale around it changes.' },
      { t: 'fig', id: 'zoom-time', caption: 'Wheel on the chart: time and price zoom together around the live edge and the current price, which stay put. Candles get wider and the footprint appears.' },
      { t: 'fig', id: 'pan', caption: 'Drag to look around. Once the live candle is off the screen the chart stays where you left it; bring it back into view, or press Live, and it follows again.' },
      { t: 'p', text: 'The panes share the time axis, so what you do to it happens to all of them. Drag the splitters between panes to resize them, and a pane by its grip (⠿) to move it. Sizes and places are remembered.' },
    ],
  },
  {
    id: 'goto', title: 'Go to a moment, and Replay',
    blocks: [
      { t: 'p', text: '**Go to** (in the map\'s corner, or [[G]]) takes the map to a date and time on the page\'s clock, centred at the zoom you have. It says how far back the depth and the candles go: an earlier moment goes to the start of what exists, a later one to the live edge. On a phone or tablet Go to is in Settings, under Tools, with Replay in it.' },
      { t: 'p', text: '**Replay from here**, in the same box, plays what was recorded back as if it were live, from the moment you chose, at 1×, 10×, 60× or 300×. A bar on the map has pause, the speed, the moment and **Live**. The map, the candles, the trades, the panes under it and the flow column show only what was known then; what came after is covered.' },
      { t: 'p', text: 'Not everything can be replayed. The order book ladder, the profile column and the dot rows above the flow column\'s exchanges stay out, because the page records the book only as the map\'s minute columns. A candle\'s footprint, bar stats and open interest appear once it has ended. Sounds and alerts stay silent, drawings can be seen but not changed, and a replay that catches up with the present is live again.' },
      { t: 'note', kind: 'tip', text: 'To see how the book stood before a big move, go to the minute before it and press Replay from here: the walls build and vanish as they did.' },
    ],
  },
  {
    id: 'profile', title: 'The profile', part: 'Resting liquidity',
    blocks: [
      { t: 'p', text: 'The bars at the right edge of the chart are the heatmap collapsed into one moment: for every price, the total size waiting there right now. Long bars are walls; the asks above the price are in the sell colour, the bids below in the buy colour. It is the quickest way to see the shape of the book, and what **Mirror** works on.' },
      { t: 'p', text: 'Point at a row and a box says how much rests in it, the two books holding most of it, and how many books send data that far. Each exchange sends its book only so far from the price (some under 1 %, others past 10 %), so far from the price only the books that reach there are counted.' },
    ],
  },
  {
    id: 'order-book', title: 'The order book',
    blocks: [
      { t: 'p', text: 'The ladder on the right is the same book as rows. Each row is a price step; the coloured cells are the exchanges, one column each (BIN, BYB, OKX and so on); the bar at the right is the combined size, with the running total behind it.' },
      { t: 'list', items: [
        '**Mode**: *Aggregated* adds the exchanges together, *Single* gives each its own book, *Compact* (the default) squeezes them.',
        '**Group** is the price step per row. Scroll over the book, pinch it, or drag its price column, to zoom it; drag the book to move it; double-click or double-tap to reset.',
        '**Show** picks levels, the cumulative total, or both.',
        '**Venue lines**, in Compact (off, or the top 3, 5 or 8; 5 at first), draw the running total of each of the largest exchanges on a scale of their own, so you can see which one carries the depth at each distance. Where an exchange\'s book ends (most publish only part of it) its line stops with a short bar and goes on dashed.',
        '**Pull/stack** (off at first) adds a column of how much resting size each row gained or lost over 15 seconds, a minute or five minutes. A row the price traded through is grey: a fill removes size just as a pull does, and the two cannot be told apart.',
        '**Cues**, in the book\'s header, light an exchange\'s cell when the size it shows at a price changes: outward for added depth, back inward for removed. Point at a cell for what changed and what traded meanwhile; it says what was *shown*, never an order.',
        'In the cues\' settings, **Flash** chooses the look of the light and **Sensitivity** how large a change must be to light a cell. **Heat** adds a strip under each cell for how much of it is recent, and **Trade contact** ripples a cell when a large market order reaches it. **Mirror**, which compares both sides of the price as you hover, is switched there too.',
        'Point at a row and its price is drawn across the map and the flow column, so you can see where on the chart that level stands.',
      ] },
    ],
  },
  {
    id: 'mirror', title: 'Mirror: which side has more?',
    blocks: [
      { t: 'p', text: 'Mirror answers one question: *is there more on this side of the price, or the other?* Point at a price in the profile or the order book. The band between the price and your pointer is outlined, and so is the equal band on the other side, with each band\'s total on its edge. The order book\'s box and the profile\'s (under what is in your row) both say which is bigger and how many times the other it is, or about even within 2 %. Move outward and watch the balance change with distance.' },
      { t: 'fig', id: 'mirror', caption: 'The pointer moves away from the price. The box compares the two bands as they grow.' },
      { t: 'note', kind: 'warn', text: 'Mirror only shows while you hover, and it is on unless you switch it off. Its switch is **Mirror** in the order book\'s **Cues** panel (the Cues key in the book\'s title bar; on a phone, behind the book\'s settings key): if hovering stops showing the box, check it there, as its state is saved between visits. On a touch screen, tap the profile or the order book to pin the box there, and tap again to let go.' },
    ],
  },
  {
    id: 'liq-levels', title: 'Liquidation levels',
    blocks: [
      { t: 'p', text: '**Liq levels**, in the Chart deck, draws where Hyperliquid\'s open BTC positions would be liquidated: **longs below the price** in the falling colour, **shorts above it** in the rising one, a row for every $10 of price. A darker row holds more dollars; a crisp edge marks the strongest, and a diamond a row where one position holds at least half. The numbers come from HyperTracker\'s snapshots of every open position, about one every half hour.' },
      { t: 'p', text: 'A snapshot describes the positions about 40 minutes before it can be read. A level that price has traded through since then is gone, whether that happened before you opened the page or while you watch. Positions opened since come with the next snapshot.' },
      { t: 'p', text: 'They sit as a stripe to the right of the newest candle, so the heatmap keeps its own colours. Where the map is wide enough, the **liquidation column** beside the profile adds them up. Each row shows what still stands, and a **cumulative curve** totals everything from the current price out to each level: what would be liquidated if price got there (longs below the price, shorts above it). On a computer, point anywhere on the map to read the curve at that price: a dot on the curve, the dollar total, and how far away that price is. Point at the column itself to compare the longs below with the shorts the same distance above, as **Mirror** does for the order book. To hide the column, switch off **Profiles** in the button\'s settings. **Max bar**, under a column, shows what its longest bar holds.' },
      { t: 'p', text: 'Point at the seam between the liquidation column and the profile to weigh the book against the liquidations on each side: what rests against what would be liquidated. The Depth pane can add up the same levels in its bands, and [[Q]] switches them on and off.' },
      { t: 'p', text: '**What would a move set off?** Press **Select** and drag over the stripe, or just drag on the liquidation column or the profile. A card says what price would meet on its way to each end of your selection: positions liquidated, stops triggered, take profits filled, orders in the books. Liquidations and take profits stand side by side, never added: they trade the other way. A table cuts the way into steps of a round distance from the price; each row gives what lies in that step and, under it, everything up to there. Point at the picture to read any price, click a row to light its step, or press ▶ to walk the steps one at a time. With several groups side by side, press a group\'s name to leave it out of the picture. It counts today\'s levels. It is not a forecast.' },
      { t: 'fig', id: 'level-select', caption: 'Select the levels above the price: the card counts what would be liquidated if price got there.' },
      { t: 'p', text: '**History**, the button under the column\'s name, opens the Depth pane on these levels through time, whatever kinds the button at the top of the column shows: liquidations, stops, take profits. It draws how much stood within each distance of the price, snapshot after snapshot. Today and the previous seven UTC days are free; older history is part of **Plus**.' },
      { t: 'note', kind: 'warn', text: 'Only Hyperliquid\'s positions are in the snapshots, and only BTC for now. A level is where forced orders *could* start, not a promise: a position can be closed or topped up first, and a trade can reach a level a little before the mark price that liquidates it does.' },
    ],
  },
  {
    id: 'liq-kinds', title: 'Liquidations, stops and take profits',
    blocks: [
      { t: 'p', text: '**What the levels show** is one choice for the whole page, made in the **Levels** control: the button at the top of the liquidation column opens it (on a phone the Liq tab\'s own buttons make the same choice), and so do the Liq levels settings and the Depth pane\'s levels button. The stripe, the column, the Liq tab and the Depth pane all follow it. Every kind and every trader group on its own is free, and so is Liquidations | Stops; comparing trader groups side by side is part of **Plus**, and those choices wear a small lock without it: choosing one changes nothing, and a line says why, with a link to what Plus adds.' },
      { t: 'p', text: '**Liquidation levels** are the prices where the exchange would close positions because their margin has run out: a long is closed with a sell below the price, a short with a buy above it.' },
      { t: 'p', text: '**Stops** are orders traders set themselves to close a position when price goes against it. A stop that closes a long sells below the price; one that closes a short buys above it. That is the same way round as liquidations, so *Liq + stops* adds the two up row by row: what would be sold below the price and bought above it if price got there.' },
      { t: 'p', text: '**Three switches**, one for each kind, choose what is drawn: any of them together, and one always stays on. The curve adds up the liquidations and the stops that are on, and the button over the column names what it adds up.' },
      { t: 'p', text: '**Take profits** close a position once price has gone its way: a long takes its profit with a sell above the price, a short with a buy below it. That is the other way round, so they are never added to the rest. Beside liquidations or stops they are a layer of their own, always dashed: a curve over each column\'s profile in the liquidation column and on the phone\'s Liq tab, what would be filled on the way to each price (on a scale of their own, so their bumps show where they gather, with how they weigh against the levels in the column\'s heading; in the column **Scales** can put them on the levels\' dollar scale instead), a lane of their own next to the newest candle where the column does not draw them (switched off, or a phone\'s map) or wherever **Take-profit lane on the map** is on in the Levels control, and a line in the Depth pane. On alone, they get a dashed curve of their own: what would be filled on the way to each price. Their colour says what they do: sells in the falling colour, buys in the rising one.' },
      { t: 'p', text: '**How many traders** wait to take profit at each price is the strip of bars at the left edge of the liquidation column, beside how much: wallets with $1,000 or more there, in bands of about a quarter of a percent. The pale part of a bar are wallets that placed the same order at the same price within minutes of each other, most likely one hand. A **circle** on the dashed curve marks a step that one trader makes. Point at the circle to see how much of the step is theirs and where they buy or sell. If they cancel, that part is gone. Pointing at any other price gives the numbers and the largest wallet there.' },
      { t: 'p', text: 'An order counts for its own size, except a stop or take profit set to close the whole position: that one takes its size from the position at the snapshot. A wallet\'s stops never count for more than its position: the ones nearest the price count first, and what would go past the position is left out. Its take profits are capped the same way.' },
      { t: 'p', text: '**Traders** chooses whose levels are shown, for every kind: everyone\'s; the **+PnL traders**, the wallets in HyperTracker\'s four cohorts with a positive all-time perp profit; or the **−PnL traders**, everyone else: HyperTracker\'s four cohorts with a negative all-time perp profit, and in the live levels also a wallet whose position opened after HyperTracker\'s newest snapshot. The +PnL traders\' stops and take profits come from files of their own, and the −PnL traders\' are everyone\'s less theirs; where there are none yet, the page says they are **not available yet** and draws nothing in their place.' },
      { t: 'p', text: '**Liquidations and stops** chooses how the two are drawn: **Added up**, in one curve, or **Side by side**, the liquidations beside the stops of the chosen traders in two columns, each saying what it holds, on one dollar scale so a bar compares across the divider, the take profits with the liquidations. Side by side turns both on; switching either off draws one column until it is on again, and side by side comes back with it.' },
      { t: 'p', text: 'With **Plus**, **Traders** is a grid: tick each group for a lane of levels on the map (**Map lanes**), a profile in the liquidation column (**Profiles**), or both. All three groups can have three lanes and three profiles, and the two need not match: everyone\'s profile, for example, beside the lanes of the +PnL and the −PnL traders. The buttons over the grid make the usual choices in one press. **Side by side** then sets each group\'s liquidations beside its stops. **Profile scale** puts the profiles on one dollar scale or each on its own. **Lane strength** does the same for the lanes\' colour: each lane on its own shows where a small group\'s levels are, one for all shows how small they are. Without Plus, Traders is one group at a time, with a switch each for its lane and its profile, and **Compare groups side by side**, under it, wears the lock; a comparison chosen before is kept for Plus\'s return.' },
      { t: 'p', text: 'On the map each group has a lane of its own, captioned with whose it is, and pointing at a level there names it. Where the map is too narrow, fewer lanes or profiles are drawn, and the column says so. Groups standing on snapshots of different times say which is older. The phone\'s Liq tab draws two or three columns of its own, each a strip of its levels and their profile on one dollar scale (see “On a phone or tablet”).' },
      { t: 'p', text: 'The Depth pane is not split: it draws the levels as without a split, Liquidations | Stops as Liq + stops and a split of traders as everyone\'s levels. For each column\'s depth history, press **Add Depth panels for …** at the foot of the Levels control: it puts a Depth panel on Levels under the others for each column that none draws yet, for example one for the +PnL traders and one for the −PnL traders.' },
      { t: 'p', text: 'Where liquidations and stops are added up, the stops\' part of each bar and of the curve is the pale one, and at the curve\'s ends the column says how much stands beyond the view, with its share of the side. How the dollars become length and shade is set in **Scales**, at the foot of the Levels control (see “Scales: how the levels are drawn”).' },
      { t: 'p', text: 'The orders are read with a snapshot of the positions, but not every snapshot gets its orders read: they come about once an hour. When the orders drawn are more than about two hours older than the liquidations beside them, the note under the legend says when they are from. In the Depth pane *Liq + stops* draws only the snapshots that have both, so it has about half as many.' },
      { t: 'note', kind: 'warn', text: 'An order can be moved or cancelled at any moment. These levels say where orders rest and where positions would be closed, not where price will go.' },
    ],
  },
  {
    id: 'liq-scales', title: 'Scales: how the levels are drawn',
    blocks: [
      { t: 'p', text: '**Scales** decides how the liquidation levels\' dollars become length and shade: the bars of the liquidation column, the lanes beside the newest candle and, on a phone, the bands of the Liq tab. It sits folded at the foot of the **Levels** control (the button at the top of the liquidation column, the Liq levels settings, or the sliders key on the phone\'s Liq tab), and its folded row says what is chosen. **Every choice in it is free, with Plus or without**: the Levels control also holds the Plus choices of trader groups, but Scales is not one of them.' },
      { t: 'fig', id: 'scales', caption: 'The same rows of levels drawn three ways. The bars on the left are their dollars; the outlined bars are the rows the lane in front lights. Point at a lane (or tap it) to read what it does.' },
      { t: 'p', text: '**Lane shading** sets how strong each row\'s colour is in the lanes and in the phone\'s bands. All three read only the rows on screen and what still stands of them, so what they say follows your view, and an empty row is always blank:' },
      { t: 'list', items: [
        '**Balanced**, the default: large amounts stand out, small ones stay faint and the smallest are not drawn. The strength rises with the logarithm of a row\'s dollars against the ordinary row on screen and is full only at the largest row on screen or within half a screen of it, so a small pan changes nothing. It answers *where is the money?*',
        '**Steps**: six shades, each three times the dollars of the one before, counted from the ordinary row on screen (its median): faint up to it, then one shade more at the median and at three, nine, 27 and 81 times it. Read it like the contour lines of a map: one shade apart is three times the dollars, two shades nine times, at any zoom. Rows under a ninth of the ordinary row are not drawn.',
        '**Local**: each row against the rows around it, those within half a percent of its price on the same side. Twice an ordinary row there or less stays faint, four times is clearly lit, sixteen times and more is full. A $3M level among $2M levels stays faint while a $1M level among $100K levels stands out: it answers *which level breaks the pattern?*, however crowded the chart. Where fewer than five levels stand around a row, it is measured against the ordinary row on screen instead.',
      ] },
      { t: 'note', kind: 'tip', text: 'Try all three on the same view: Balanced shows where the money is, Steps how many times one place outweighs another, and Local the level that stands apart from its neighbours. A shade reads what the snapshot holds, never how likely price is to get there.' },
      { t: 'p', text: '**Bar length**, while the column is drawn: **Steady**, the default, takes its scale from the largest row on screen or near it, so the bars keep their length as you move the chart; **Fit view** takes the largest row on screen, so zoomed in the bars use the room, and they change as rows come into view.' },
      { t: 'p', text: '**Take-profit curve**, while take profits stand beside liquidations or stops in the column: on its **Own scale**, the default, stretched to the column\'s width so its bumps show where they gather, or on the **Same scale** as the levels, to see at which prices the take profits outweigh the liquidations and stops.' },
      { t: 'p', text: 'On a phone, Scales offers what the phone draws: **Lane shading** always (the Liq tab\'s bands and the map\'s lanes follow it) and **Bar length** while the map shows the liquidation column. The take profits\' curve keeps its own scale there, so that choice is not offered. Your choices are saved with the page\'s other settings and kept in layouts.' },
    ],
  },
  {
    id: 'flow', title: 'The flow column', part: 'What traders did',
    blocks: [
      { t: 'p', text: 'The heatmap and the book show what traders **placed**. The column left of the map shows what they **did**: in its first tab, **By venue**, exchange by exchange.' },
      { t: 'p', text: 'Each row has two lines of cumulative volume delta (market buys minus market sells): **spot and perpetual, each in a colour of its own** (the dots by S and P on the row show which; a line\'s colour names its market, never its direction). A rising line means buyers are lifting offers faster than sellers hit bids. The top row adds every exchange; the strip under it is the price, a point a second, from the same trades.' },
      { t: 'fig', id: 'flow', caption: 'The lines grow as trades arrive. Pointing at the column marks the same moment on the map, and the other way round.' },
      { t: 'list', items: [
        'Rows are ranked by volume over the last hour (the gear sets the window; on a phone it is the span pressed over the chart). Labels sit on the **left**: rank, exchange, each line\'s net over the span drawn, the share of volume over that window (`1h share 41%`), and `!5m` when quiet. The top row names the span (`Last 7 days`) and, set apart under it, gives the last hour\'s nets too. Every line has its own scale, so compare shapes, not heights.',
        '**Map, 5m ... 24h** sets the span. Map follows the chart, and starts where recording did when that was later (it says so). The gear sets the rows, their heights, **Keep listed** (pin any exchanges you follow) and the sound.',
        '**Spot / Perp** filters the column too, and the top row says how many exchanges the filter leaves out.',
        '**Dot rows** above the exchanges show, on rows of small lamps, whether buyers or sellers were ahead over the last 1, 5, 15 and 60 minutes, and by the size of the orders. The side that is ahead is lit. They are on at first, and not on a phone.',
        '**On the chart.** Point at an exchange and its orders light up on the chart, where they happened, while the other trades step back: those large enough to be recorded one by one (from $25K for BTC), over the span drawn. The box says how many there are, and from which size up where a long span holds more than can be read. They light up with **Trades** off too, only while the row is pointed at. This needs a mouse.',
        'A notice above the rows names every exchange that has flow and is not shown, and why: the Spot / Perp filter or a switched-off exchange (each with a button that puts it right), no trade in the span, or no book on the map yet.',
        '**Bursts**, switched on in the gear, mark with a small triangle ten seconds in which an exchange bought or sold far more at market than it usually does. Only bursts seen while the page is open are marked.',
      ] },
      { t: 'note', text: '**Flow** and **Book** in the toolbar hide or show the side columns, and either one can stand on the other side of the map: drag it by its grip in the title bar. **Layouts**, in the map\'s corner, holds ready-made arrangements and your own. Only exchanges with a trade feed count.' },
    ],
  },
  {
    id: 'flow-trades', title: 'Tape in the flow column',
    blocks: [
      { t: 'p', text: '**Tape**, the third tab in the flow column\'s title, shows what was bought and sold at market, newest on top. At first each row is one order, or a burst of them (one exchange\'s orders on one side within a tenth of a second, added up: ×5 says how many), coming down from the top as they arrive. When the market sends hundreds of orders a second, **Group by** a second makes each row one second of every exchange on the map, which a person can read as it happens.' },
      { t: 'list', items: [
        'Each block has its time and, under it, how far the price moved: the reference market\'s volume-weighted price in the block\'s last second against the second before (Binance\'s perpetual for BTC, else the most traded market the coin has).',
        'Then the dollars bought (▲) over the dollars sold (▼), each with a bar split by exchange, and the largest buy and the largest sell. A bar grows with the square root of its dollars: ten times more draws about three times longer.',
        '**Group by** sets what a row is: each order, a second, one, five or fifteen minutes, or a length of your own. A run of seconds with no order is one line. **Smallest order** leaves out smaller orders before they are added up.',
        'In **Each order**, a bar after the price grows with the square root of the order\'s dollars, full at about the largest order in ten at that size floor; past it, a mark. The box beside a row gives the scale.',
        'Older blocks come from what the page already holds, and nothing is fetched: any size from its per-second record of every exchange, from $25,000 from its recording of large orders, smaller sizes only from when the page began listening.',
        'Point at the list to hold it still. Beside a wide list, the details of the newest second (or the block you click) show each market\'s dollars and price move, the largest orders, and notes such as large orders on several exchanges within 5 ms.',
      ] },
      { t: 'note', text: 'With the column closed, the strip along the window\'s edge has a tab for each view: Flow by venue, Flow by size, Flow by trader and Tape. On a phone the Flow tab has three keys, By venue, By size and By trader, and the Tape, under More, shows the list, where a tap on a block opens its details.' },
    ],
  },
  {
    id: 'flow-sizes', title: 'Flow by size',
    blocks: [
      { t: 'p', text: '**By size**, the second tab in the flow column\'s title, keeps the top row and the price strip and puts a row for each size of market order under them: under $25K, $25K–100K, $100K–500K, $500K–1M, $1M–5M and $5M and over (smaller sizes for smaller coins), the six of the Flow history. Each row has its spot and its perpetual line: the running delta of the orders of that size from the left edge. Added together, the six rows make the top row.' },
      { t: 'list', items: [
        'Read the rows against each other: small orders buying while large ones sell, or the reverse, is what the top row alone hides. Every line has its own scale, so compare shapes, not heights.',
        'Beside each row: each kind\'s net over the span drawn (≈ where bars without order sizes fall in it) and the size\'s share of the volume of all six over the window set in the gear.',
        '**On the chart.** Point at a row and the orders of that size light up on the chart, where they happened, while the other trades step back. Each is a dot: the larger the order, the larger its dot, on one scale for all rows. Where dots would cover one another the largest is drawn, and of a size with too many orders to read them all, some from every part of the stretch. The box says how many of how many are on the chart: zoom in, or choose a shorter span, for more. They light up with **Trades** off too, only while the row is pointed at. Orders of the smallest size (under $25K for BTC) are not recorded one by one: each of its small dots stands for a round sum of them, which the box names. This needs a mouse.',
        'The sizes are kept only as each minute\'s order statistics, so the lines move a minute at a time (over a long span, five minutes or more). A stretch recorded before order sizes were kept breaks the lines.',
      ] },
    ],
  },
  {
    id: 'flow-traders', title: 'Flow by trader', tiers: true,
    blocks: [
      { t: 'p', text: 'By trader: what groups of traders bought less what they sold at market on Hyperliquid BTC, by all-time profit or by account size.' },
      { t: 'list', items: [
        'A line rising means the group bought more at market than it sold. Each starts at zero at the left edge, and the figure beside it is its net over the span drawn. The top row is everyone on Hyperliquid BTC, not every exchange as in the other views: the rows under it add up to it.',
        'The rows share one scale, so a dollar is as tall in each and a small group looks small; the dotted line is zero. The top row has a scale of its own.',
        'A trader is counted in the group of the last check before the trade. All-time profit includes open positions, so a price move alone can move a trader to another group. Unlabelled is the traders whose group is not known.',
        'Only orders at market are counted, not resting orders that were filled: a falling line does not prove that a group\'s position shrank. One large wallet can be most of a group\'s flow. The recording begins on 8 December 2026 and moves a minute at a time.',
        '**The Tape in two columns.** In the **Tape** tab choose **+PnL | −PnL** in the first menu: the market orders of traders who are ahead over all time at the left, of those who are behind at the right. In **Each order** each column moves at the pace of its own orders, so one that suddenly runs shows at once; the orders come a few seconds after they traded. Blocks of a minute or longer reach back days. Orders of traders whose group is not known are added up at the foot.',
      ] },
    ],
  },
  {
    id: 'chart', title: 'Candles and volume',
    blocks: [
      { t: 'p', text: 'Each candle is one period of price: the thin line is the full range, the body runs from open to close, in the rising colour when price rose and in the falling colour when it fell. The buttons at the top (1m to 1d) set the length of a candle, and the footprint, bar stats and open-interest bars follow it. **Volume** bars sit along the bottom, split into what was bought and sold at market; hover one for its shares, its market orders and their average size. Unusually large ones are drawn stronger.' },
      { t: 'p', text: 'Where the recording reaches, a volume bar is what every exchange you have on traded; before it, the bar is the chart market\'s own candle, drawn as an outline. The **chart type** menu, after the timeframes, offers candles, outline candles (so the liquidity under each body shows through), OHLC bars and a line of closes. Averaged or time-free charts such as Heikin Ashi are left out on purpose: the map is about prices that really traded.' },
      { t: 'p', text: '**High and low prices**, a switch in the same menu (on at first), tags the highest and the lowest price of the candles on screen with their exact prices.' },
      { t: 'p', text: '**Candle colours**, the last row of the chart type menu, gives rising and falling candles a body, border and wick colour of your own, with two candles drawn in them as you pick. Outline candles take the border colour and OHLC bars the body\'s; the price line and its tag follow the body. A part left at the theme\'s colour follows the theme.' },
      { t: 'p', text: 'The dashed **price line** and its tag on the price scale take the colour of the candle under way, and a box under the tag counts down to the candle\'s close. The chart keeps its last 500 candles of each timeframe. Further back it reads the exchange\'s own candles for the view and draws them as candles too. Zoomed out until candles would be too thin to draw cleanly, it draws longer ones (4h, 1d, up to a week) made of the same candles: a short note says so as they change, their button is lit among the timeframes, and the one you chose keeps a line under it and comes back as you zoom in. A candle clicked to place an anchor is the one drawn. A line chart stays a line. The depth and the footprint exist only as far back as they were recorded.' },
      { t: 'p', text: '**Hidden**, in the chart type menu, takes the price off the map, and the chart type button is lit while the price is drawn. **Volume** and **Profile** among the Panels buttons hide the volume bars and the profile column, so the map or a script can stand alone.' },
    ],
  },
  {
    id: 'trades', title: 'Trades, liquidations and absorption',
    blocks: [
      { t: 'p', text: 'Large market orders appear as **bubbles** at the price and time they happened, all the fills of one order together: market buys in the buy colour, market sells in the sell colour, bigger for bigger (from $25,000). Hover or tap one for its exchange, size and price. The map shows what is waiting; the bubbles show what was actually done.' },
      { t: 'p', text: '**Live trades**, in the Trades panel, draws every market order as a small dot at its own exchange\'s price: the exchanges trade a little apart, so their dots run in parallel bands, and a line runs through the chart market\'s orders. They are kept in the page\'s memory from when it opened, so a reload starts them empty.' },
      { t: 'p', text: '**Liquidations** are positions an exchange closed by force. They are diamonds where the market was, in the sell colour for longs and the buy colour for shorts. Binance, Bybit, OKX and Deribit publish them (Binance sends only its largest per second, so a cascade there shows fewer than happened); Hyperliquid, Coinbase and the others publish none. A liquidation is also a market order, so it is among the bubbles too. They appear as you zoom in; turn off **Only when zoomed in** in their settings to see them at any zoom.' },
      { t: 'p', text: '**Absorption** squares mark where one side\'s market orders met resting orders at one price for more than a threshold within 10 ms.' },
      { t: 'p', text: 'A square **below** a level means buyers waiting there took market sells; **above**, sellers waiting there took market buys. The threshold is worked out for each exchange from its own trading, so a busy exchange needs more to be marked than a quiet one.' },
    ],
  },
  {
    id: 'footprint', title: 'The footprint',
    blocks: [
      { t: 'p', text: 'Switch on **Footprint** (Chart deck, or [[F]]) and zoom into the time axis until each candle is wide: the **footprint** appears. At every price inside the candle it shows how much traded **at the bid** (sellers hitting it, the left number) and **at the ask** (buyers lifting it, the right number). Bars show each row\'s volume, coloured where one side was 15% bigger. The heatmap fades as the footprint takes over: both answer the same question at different scales.' },
      { t: 'p', text: '**Delta** is buys minus sells. A candle that rose on mostly sellers\' volume is more fragile than one that rose on buyers\'. The **Bar stats** table under the chart puts a number on it for every candle, and has a section of its own below.' },
      { t: 'p', text: '**Imbalances** compare across rows, as footprint traders read them: a row\'s sells against the buys one row up, and its buys against the sells one row down. Where one is at least 3 times the other (a setting), that half of the row is outlined. In the Footprint panel, a closed candle\'s stacked imbalances can run on to the right as a zone, in the rising colour below the price as support and in the falling colour above as resistance, until a later candle trades into it, and its busiest row stays as a dotted line while nothing has traded through it.' },
      { t: 'p', text: '**Count**, in the same panel, chooses whose market orders are added together: every exchange you have on (the default), the chart market alone, or markets you tick yourself.' },
      { t: 'p', text: '**Rejected aggressive buying or selling.** When a candle\'s wick holds more net aggressive buying than any equally tall slice of the rest of the candle, and the candle then closed at least one average range below where those buyers paid, the wick\'s cells where buyers were clearly ahead are outlined in amber and pulse slowly for a dozen candles. Hover them for the numbers. A lower wick works the same way for sellers.' },
      { t: 'fig', id: 'footprint', caption: 'Zooming in reveals the rows, then the imbalances, then a candle with rejected buying.' },
      { t: 'note', kind: 'warn', text: 'This describes a closed candle and says nothing about who holds what. It needs a footprint that holds the candle\'s whole volume (about an hour of recording at 5 minutes, longer at slower timeframes), and nobody has shown that it predicts anything. Treat it as a place to look, never as a signal.' },
    ],
  },
  {
    id: 'bar-stats', title: 'Bar stats: a number per candle',
    blocks: [
      { t: 'p', text: 'The **Bar stats** table under the chart (the **Stats** button in the Panels deck) has one row for each statistic and one cell for each candle, shaded by size. It starts with volume, delta and cumulative delta (cvd). The **settings key** at the end of its header (the sliders) opens a list of dozens more, in groups: volume, footprint rows, trades, and candle, open interest and liquidations. Choose the ones you want, drag them into order, or pick a preset (Default, Order flow, All, None).' },
      { t: 'p', text: 'Rows read from the candles and open interest fill candles from before the recording too. Rows read from executions are drawn faint where the recording holds only part of a candle, and the **rec %** row says how much.' },
      { t: 'list', items: [
        '**Click a candle** to pin a card with every statistic for it. [[Shift]] + click pins up to five to read side by side, and [[Esc]] lets go.',
        'The **View** column at the right gives each row over all the candles in view: a sum, a running sum\'s newest value, or a figure worked out from those candles together.',
        '**Cells** can be shaded by size, by how unusual each is against its own recent candles (*Unusual*), drawn as lines, or left as coloured text. **Group rows by kind** folds the rows under headers, and **Export CSV** saves the candles in view.',
      ] },
      { t: 'note', kind: 'tip', text: 'Marks such as “delta vs candle” and “oi × delta” are readings, not proof: open interest cannot say who is long and who is short.' },
    ],
  },
  {
    id: 'flow-history', title: 'Flow history: order sizes candle by candle',
    blocks: [
      { t: 'p', text: 'The **Flow history** pane puts the order sizes of the flow column on the chart\'s time axis: a row for each kind of flow, a bar for each candle. Switch it on with its button in the **Panels** deck (on a phone or tablet, in **Settings** under Panels), in the flow column\'s settings (its sliders key) or in the **Bar stats** settings; its × closes it.' },
      { t: 'list', items: [
        '**Liquidations**: shorts liquidated drawn up, longs liquidated drawn down, as the venues that publish them report them.',
        '**OI change**: how open interest changed over the candle, up where it rose, in one neutral colour (the OI pane\'s markets).',
        '**Market orders by size**, six rows from under $25K to $5M and over (smaller sizes for smaller coins): each candle\'s buys less its sells, or with **Bars: Buys and sells** its buys up and its sells down.',
      ] },
      { t: 'p', text: 'Every row has its own scale, and a bar\'s height grows with the square root of its amount, so small candles stay visible beside a large one. A bar too tall for its row reaches the edge with a gap near its end.' },
      { t: 'p', text: '**Brightness says how unusual.** Each bar is compared with the earlier candles of its row that had any such amount, with the Highlights\' sensitivity and baseline. An ordinary bar is faint; it brightens as its amount climbs past what its row usually does, and is fully bright where the Highlights would mark it. Candles with nothing in a row are left out of its baseline: most candles have no order of $5M or more, and one would otherwise look unusual every time.' },
      { t: 'p', text: '**A dot says "an unusual part of its candle".** A size row can stand out against the other rows rather than against its own past: a small dot just past a bar\'s tip marks a size that took an unusually large part of its candle while its own amount is not unusual. With Delta bars that part is its net against the six sizes\' nets counted without their signs (which size did most of the one-way trading); with Buys and sells it is its buys and sells against all the candle\'s market orders. Only candles with at least the usual trading (with Delta bars, the usual net trading) are judged, each against the same size\'s share in the candles before it: in a quiet candle the small orders would look large every time the large ones stepped away.' },
      { t: 'list', items: [
        'Point at a bar (tap it on a touch screen) for its buys and sells, its share of the candle\'s volume, how many standard deviations it stands from its baseline, and how many of the candle\'s size rows were unusual.',
        '**On the chart.** Point at a bar, or at its row in the table, and what it is made of lights up on the chart while the other trades step back: the largest of a size row\'s orders, as **Trades** bubbles, or the liquidations\' diamonds. Click to keep them: the candle stays shaded, the table stays on it, and up to 120 more of its orders are drawn, the largest first. Click again, click another bar or press Esc to let go. Orders under $25K (BTC) are not recorded one by one and open interest is not a trade, so those two rows light nothing. A size row\'s orders light up with **Trades** off too, only while the bar is pointed at or kept, whatever smallest order and side **Trades** is set to.',
        'With **Table** on (in its header), a table beside the chart reads every row at the candle under the pointer, or the newest: buys, sells, their difference and each size\'s share of the candle, the liquidations as forced buys and sells. The row you point at is lit, and what its popup would say goes under the table where there is room.',
        'Where the recording holds only part of a candle, its size bars are outlines and not judged. On a day with more than 5,000 liquidations the record keeps the 5,000 largest, so the row is marked ≈ and its figures are at least what they say.',
      ] },
      { t: 'note', kind: 'tip', text: 'Several rows lit in one candle usually means the whole market traded heavily, not that one kind of trader acted: an order\'s size is not who placed it.' },
    ],
  },
  {
    id: 'volume-profile', title: 'The volume profile',
    blocks: [
      { t: 'p', text: 'The **volume profile** (Chart deck, or [[P]]) adds up what traded at each price: a column beside the map adds it up by price, a band along the top by time, each over what is on the chart. The small key joined to its button opens its settings.' },
      { t: 'p', text: 'Its lines are the **point of control** (POC, the price that traded the most) and the **value area**, the band around it that holds 70% of the volume (a setting), with its top and bottom, **VAH** and **VAL**. They are read on rows of a fixed size, so zooming the price axis does not move them.' },
      { t: 'p', text: '**Where each measure is drawn** is a small grid in the settings: traded volume, the change in open interest, absorption and liquidations, each as a column right of the map, a column left of it (mirrored, so both face the chart) or a band along the top. Any cell can be on, and up to three bands stack. What has no room stays switched on and says so, in the panel and on the map.' },
      { t: 'p', text: '**Traded volume by period** draws days, weeks, months or sessions on the chart over their own time, as lines or bar profiles. Point at a row of a profile for its figures.' },
      { t: 'p', text: '**The previous period\'s levels**: with *Carry the previous period\'s levels* on (it is at first), the previous day\'s, week\'s, month\'s or session\'s point of control and value area are carried across the one under way, long-dashed, fainter and named “Previous …”. They show only where that period can still be worked out.' },
      { t: 'note', text: '**Months** come from 5-minute candles of the most traded market (Binance\'s perpetual, with its spot market where the coin has one), split by their taker buys: an estimate, so they are outlined in the profile colour and labelled ≈ with their source. Today and the last session come from the recorded trades (a day of them on this site); weeks and older days come from candles, marked ≈.' },
      { t: 'p', text: '**Anchored columns.** Under *Columns cover*, *From an anchor* adds every column up from one moment instead of from the left edge of the chart (one for each coin; a dashed line marks it). Choose it as the VWAP\'s anchors are chosen: a round button in the grid of periods (*Start of month*, *Year high so far*, *Previous week low*… it follows the period), a date with an optional time, or *Click a candle*. The columns are worked out again every 5, 15 (the default) or 60 minutes, or at once with *Update now*. Traded volume reaches back two years, as an estimate from candles (≈): five-minute ones for the last 21 weeks and hourly ones before, so an older anchor starts on the hour. Liquidations, absorption and open interest reach only as far as they were recorded, and the volume column\'s header says where its numbers begin, or why it is empty (its anchor still being found, or too far back).' },
      { t: 'p', text: '**Colours.** *Colours* sets the buys, the sells, and the point of control with the value area, wherever the profile is drawn (the columns, the bands along the top, the profiles and lines on the chart, the volume strip), each the theme\'s until you choose one; the circular arrow beside a swatch takes it back.' },
      { t: 'p', text: '**Emphasise the bigger side** (on at first) draws the stronger side of each split bar a little stronger and the weaker one fainter, the more one-sided the row is: it says what happened, not what comes next.' },
    ],
  },
  {
    id: 'tpo', title: 'TPO: where the market spent its time',
    blocks: [
      { t: 'p', text: 'The **TPO** (Time Price Opportunity, also called the Market Profile; Chart deck, or [[O]]) shows how long the market spent at each price. Each day, week or session is cut into blocks of time, half an hour each for a day or a session and four hours for a week (the panel sets another length), lettered A to Z and then a to z from its start. Each block is stacked at every price row its candles reached, so the window folds into a shape: a long row is a price the market spent a lot of time at, a short one a price it passed through. It counts the blocks that reached a row, not the seconds spent there, and it shows where the market was, not where it will go.' },
      { t: 'p', text: 'Its levels are read from those counts. The **point of control** is the longest row and the **value area** holds 70% of the blocks around it (a setting, from 60 to 80%). The **initial balance** is the range of the first hour, a bracket at the left marked IBH and IBL (the first block, where a block is an hour or longer). Small arrows mark the window\'s first price and its last, and a few numbers under each profile give its range, its initial balance, its blocks above and below the point of control, and its volume.' },
      { t: 'p', text: '**Tails and poor extremes.** Two or more rows of a single block at the top or the bottom make a **tail**: price went there briefly and left. A top or bottom row of two or more blocks is **poor**: price kept coming back without going further. Where the row edges fall can change these calls, so each one is worked out on four row grids, each moved by part of a row, and says how many of the four agree: 4/4 is steady, 2/4 could go either way. That is about the rows, not a chance of anything. A thin bar after a row marks a **single print**, a row of one block between the tails.' },
      { t: 'p', text: '**Hollow rows.** A row drawn as an outline is one where the chart\'s market went at least a row and 3 bp past where most of the market\'s volume stopped, judged from the other exchanges switched on, each moved by its usual gap to this market first: a price that one venue printed alone. It is rare on the largest markets, and it is judged over the last two months only.' },
      { t: 'p', text: '**Candles from.** The blocks are made from the chart market\'s candles, read from the exchange, and the block under way follows the chart\'s own price. *Candles from: Chosen markets* takes up to six markets you tick instead, chosen as the VWAP\'s are. Each is moved by its usual gap to the chart\'s market, and a block then spans from the volume-weighted middle of their lows to that of their highs, where most of their volume traded. With three or more ticked, a wick only one of them printed is drawn hollow and not counted, and pointing at it names the market.' },
      { t: 'p', text: '**How many, and how far back.** Every window in view is drawn (at most 400 of each kind and 800 in all), or, under *How many*, only the latest few up to the chart\'s right edge. The candles reach back about thirteen months, so scrolling the chart back shows older days; a session that starts or ends off the quarter hour is made from finer candles and reaches less far. Rows are sized by *Auto*, about 90 across a typical day of the coin in the weeks near the chart\'s right edge (for weeks, about 90 across a typical week), so a stretch a year back gets rows that fit its own prices; or by a price you choose for the coin.' },
      { t: 'p', text: '**Zoomed out**, a profile too fine for blocks is drawn compact: each row is one bar as long as its blocks, in the colour of when the market was there, the value area bright, the rest dimmer and the point of control as the light stripe. Narrower still it becomes a strip of its range, its value area and its point of control. An edge in the page\'s own background colour keeps each one apart from the heat map.' },
      { t: 'p', text: '**Laid out in time.** [[U]] (or *Laid out in time* in the panel) puts each block in its own column at its time, behind its own candles, and folds them back again.' },
      { t: 'p', text: '**Split and merge.** Right-click a block for its menu: split its window at that block (where blocks are drawn), merge it with the window before or after, fold or lay out, or undo this coin\'s edits. On a touch screen, tap a block to pin it, then tap the box that opens over it. Edits are kept per coin, kind of window and block length.' },
      { t: 'note', text: 'While the TPO shows, the Volume profile\'s lines of the same windows (point of control, value area, carried and untouched) follow the TPO\'s levels, so there is one set of lines. A window split or merged by hand, a Range\'s profile, and one past the lines\' count draw a point of control of their own.' },
    ],
  },
  {
    id: 'range', title: 'Range: what traded here',
    blocks: [
      { t: 'p', text: '**Range** answers “what happened in this stretch?”. Press **Select** in the map\'s corner (or [[X]]) and drag across the map for a box (a stretch of time and a band of prices), or across a pane under the map or the flow column for a stretch of time at every price. [[Ctrl]] + drag (⌘ on a Mac) selects at any time, and [[Esc]] cancels. Drag on a profile column, or click one of its rows, to ask about those prices.' },
      { t: 'p', text: 'A panel reports the price move, the market buys and sells, the orders behind them and their average size, where they were filled, the absorption and the resting orders, over the exchanges you have on inside the Spot / Perp filter. It adds open interest, which only perpetuals have and which is always the Open Interest pane\'s, whatever the filter says. A selection that reaches the present stays live.' },
      { t: 'note', text: 'Every market order fills resting orders on its own exchange, so the prices that took the most are where the orders that absorbed them were resting. An order is counted at the price it began at, so a sweep that ran out of a narrow band counts here with only part of its volume.' },
      { t: 'note', text: 'Each pane under the map has its own **Range** button in its header, the dashed box before its menu: press it, then drag across that pane to sum it up in its terms. The panel opens beside the selection, and stays where you drag it.' },
      { t: 'p', text: '**A pane in its own terms.** A drag across the **Open Interest** pane holds whole candles and sums up that pane instead: the known change (the bars\' changes added up) and the line\'s level at both ends, what NL/NS estimates was added and reduced as two bars on one scale, each venue\'s part out of a zero line, the same length just before, how many comparable stretches held changed more, and the largest bar and fall. **Show** at the top of the panel switches between the map\'s summary and the pane\'s for the same stretch. A candle with no reading before it is unknown, never zero, and the line under the title says how many venues each change is made of.' },
      { t: 'p', text: 'With **PnL positions** switched on, the panel leads with the positions in the selection: their longs against their shorts, by number and by value, the largest of them, and their average entry prices. Point at a part of the panel to light its dots on the chart. A drag across the positions pane takes whole 6-hour blocks at every price, and adds how many of the positions seen open stayed open.' },
      { t: 'p', text: 'The **Delta** pane sums up the same way: the recorded taker flow (bought, sold, the delta and its share of the volume), the price over the same candles and, where they went opposite ways, the delta read against it, the CVD\'s level inside a daily or weekly run, how the delta was spread over the candles, the candles just before and the largest one; with NL/NS shown, the same estimated added and reduced as the Open Interest pane, and the longs\' and the shorts\' net. The pane works its candles out for the view, so a closed selection keeps what it said once the view moves away.' },
      { t: 'p', text: 'The **Bar stats** pane sums up the statistics you chose there, each by its own rule. Volumes, dollars and counts are added; ratios are worked out from the sums (delta % of the whole volume, the average order over all the orders, the whale share), never averaged candle by candle; the point of control is the busiest row of all the candles\' rows together, while the largest row stays a single candle\'s; each CVD gives its change over the stretch; the marks (delta against the candle, open interest against delta) are counted kind by kind, beside the candles that have none; and the recording says how many of the candles and minutes it holds. Volume, delta, delta %, orders and the OI change lead where chosen, the rest sit in tiles two to a row, and a figure that stands on fewer candles than the stretch says on how many.' },
      { t: 'p', text: 'The **Long/Short** pane sums up each venue on its own, under the kind of count it publishes (all accounts, top traders by accounts or by positions): its first and last long share and the change in percentage points, the lowest and highest the line drew, the share over time, how long the long or the short side was the majority and the longest unbroken stretch, and how much of the stretch its readings cover. A reading counts for the time its step is drawn; time with no step is left out, never taken as 50 %. Venues of one kind are also compared over the first and last moments all of them are drawn: each one\'s change, and the gap between the highest and the lowest. No share of all venues is given, because each exchange counts a different population.' },
      { t: 'p', text: 'Hyperliquid\'s groups in the Long/Short pane are summed up the same way, each on its own under a heading of their own, by wallets or by dollars as the pane counts them.' },
      { t: 'p', text: 'The **Funding** pane sums up the venue it shows. Each settlement counts for the interval it paid for (on Deribit, each hour\'s record): the first and last rate per 8 hours and the change in basis points, the lowest and highest, the rate over time, and how long longs paid and how long shorts paid. Time no settlement covers is said apart, as before the loaded history starts, after the newest settlement held, or none held, and is never counted as a rate of zero. The funding accruing now is shown on its own and left out of the rest, the premium is summed up from its completed readings, with how many of them sat inside the band where funding holds its base rate, and on Hyperliquid who opened is the share of the closed hours\' openings added up. No amount paid is worked out: that would need a position held the whole time.' },
      { t: 'p', text: 'The **Scripts** pane sums up each script drawn in it, as its row shows it: for each visible plot of one value a candle (a line, an area, a histogram or a baseline), the first and last value and the change, the lowest and highest, and how many candles had a value. Only closed candles of its last run count: the one under way when it ran is left out until the next run, and candles of the selection its run does not hold are said. The figures are in the plot\'s own values: a script declares no unit, and does not say whether its values may be added, so nothing is added up, not even a histogram. Candles, bars and bands are named but not summed up yet, marks are counted, and a hidden script or a plot set invisible is left out. The summary never runs a script: it reads what the pane drew.' },
      { t: 'p', text: 'The **Liquidity Tracker** pane sums up its weighted bids and asks with the half-life, size filters and mode it drew them with. Each window counts for the time it overlaps the selection: the time mean of each side, its first and last window and its lowest and highest, the mean of the windows\' own imbalances (not the imbalance of the means) and how long bids or asks were heavier. Only windows holding every venue counted are measured, so the set of venues stays the same; windows missing one, an open window and time no window covers are said, and windows worked out from the minutes\' average books are marked ≈.' },
      { t: 'p', text: 'The **Depth** pane sums up each band over the columns it drew: the mean bids and asks and the first and last column of each band, and the mean of the columns\' own imbalances for the band you watch. Each column counts for the time it overlaps the selection, and only columns holding every venue\'s book are measured; the rest, a book minute still under way and time outside the columns drawn are said. A column is the mean of the book minutes it holds, so the figures belong to this zoom and can change as you zoom. With **Liquidation levels** chosen it lists the snapshots in force (when their positions stood and when they were fetched, each holding until the next or for 90 minutes) and each band\'s first and last levels: potential liquidations of the positions tracked, not liquidations that happened.' },
    ],
  },
  {
    id: 'vwap', title: 'VWAP and anchors', part: 'Lines and tools',
    blocks: [
      { t: 'p', text: '**VWAP** is the average price the market traded at, weighted by volume: where buyers and sellers have done business on average. The **VWAP** button (Chart deck, or [[V]]) draws three kinds, which can be on together:' },
      { t: 'list', items: [
        '**Session VWAP** starts again at each day, week or month (or at an hour you choose), with optional ±1σ and ±2σ bands.',
        '**Rolling VWAP** (RVWAP) keeps the last 1, 7, 30, 90, 180 or 365 days up to each moment. The oldest trades drop out as time moves on, so it never restarts, and it is the same line at every timeframe and zoom.',
        '**Anchored VWAP** (AVWAP) keeps everything from a moment you choose, up to six for a coin and as far as ten years back.',
      ] },
      { t: 'p', text: '**Three ways to anchor.** *Follow a period* is a grid like the Key levels\' one: a column for the day, week, month, quarter and year, a row for its start, its high and low so far, and the previous one\'s high and low. A tick adds a line that follows its rule: *Week high so far* moves to each new high as it prints, *Previous month low* moves on when a new month begins; on the chart it is named by the traders\' code (AVWAP PWH, AVWAP YO). *From a date* takes a date and an optional time (midnight when left empty) on the chart\'s clock, and says where the line will start before you add it. *Click a candle* arms the map: the next click places the anchor at the start of that candle (a drag still pans, a click in the future says why and keeps it armed, [[Esc]] cancels, the arrow keys and [[Enter]] work too; on a touch screen a tap shows where and *Place here* puts it there). A fixed anchor is named by its date on the chart (AVWAP Nov 9 06:00).' },
      { t: 'p', text: '**Each anchor\'s row** has its colour, its name, where it starts now, an eye to hide it (it stays in the list), *Edit* and remove (with *Undo*). *Edit* freezes a live anchor at the candle it is on (*Freeze at …*: it stops following the period) or moves any anchor to a date or another candle. The ticked boxes of the grid take their lines\' colours, so the grid is the lines\' key too.' },
      { t: 'p', text: '**Colours.** The session line (its bands follow it), each rolling window and each anchor have a swatch: click it for the system\'s colour picker, and the line changes as you drag. Each starts in the theme\'s colours (greens for the rolling windows, violets for the anchors, each with a dash of its own); *Reset colours* at the panel\'s foot takes them all back. A colour that is hard to see on the theme you switch to is kept, and the panel says so.' },
      { t: 'p', text: '**Candles from** says whose candles are added up: *the chart market* (the default), or *chosen markets*, up to six, each exchange\'s spot and perpetual ticked apart and added bar by bar. The bands then keep the spread between the markets, not only their average. A line waits until every market it uses reaches its start, and the panel names one that could not be read or whose history does not reach back far enough.' },
      { t: 'p', text: 'The **whale VWAP** averages only the large market orders that were recorded (the same ones as the trade bubbles, from a size you choose), buys and sells apart.' },
      { t: 'note', kind: 'warn', text: 'Session lines reach back about two months, rolling ones a year and anchored ones ten years. Hyperliquid serves only its newest 5,000 candles of each size and Bitget about a month of minutes, so a long window on those can be longer than their history: the anchor\'s row then says where the market\'s history begins, or that its line is drawn from a later candle.' },
    ],
  },
  {
    id: 'key-levels', title: 'Key levels',
    blocks: [
      { t: 'p', text: '**Key levels** (Chart deck, or [[K]]) draws the levels many traders watch as lines across the map: the previous day\'s high (PDH), low (PDL) and middle (PDM), where the day opened (DO) and how high and low it has traded so far (DH, DL), and the same for the week and the month, with W or M in front.' },
      { t: 'p', text: 'A day starts at midnight in the zone you choose, a week on Monday and a month on the 1st. A previous high, low or middle that the next period never traded through stays on, dotted, until price reaches it. They come from one market\'s hourly candles, read from the exchange about two months back, and the panel names the market.' },
    ],
  },
  {
    id: 'drawing', title: 'Drawing tools',
    blocks: [
      { t: 'p', text: '**Draw** (in the map\'s corner, or [[D]]) brings out a rail of eight tools down the map\'s left edge (along its foot on a phone): a **level** (a line across at one price, or a ray), a **zone** (a box of prices over a stretch of time, which can run on to the right), a **trend line**, a **vertical line** (a moment), a **note**, a **Fib retracement**, a **parallel channel** and a **long / short position**. Each point is a click (a tap on a phone), and a drag still pans the map, so you can move around while a tool is armed. One drawing, then the tool is put away, unless *Keep the tool* is on.' },
      { t: 'list', items: [
        'A click **selects** a drawing. Its handles move its points and its stroke moves it whole. A zone has eight handles: the middle of its top or bottom moves a price alone, and the middle of a side a time alone.',
        'A small bar beside the selected drawing sets its colour, width, dashes, how far it runs and a label, and has lock, copy and delete. It also gives the figures: a level\'s price, how far the price is from it and what rests in the book\'s row there. The **bell** of a level, a zone or a trend line alerts you once when the price reaches it: a sound while Sounds is on, and a pop-up or a message to your phone through Notify (see “Alerts on your phone”).',
        'A **long / short position** takes three clicks: the entry (its price, and where the position starts), the stop, and the target, which also sets where it ends. A stop below the entry makes it a long, above it a short. The target\'s side is shaded in the rising colour and the stop\'s in the falling one, and the labels give each price, how far it is from the entry and the risk/reward. Its handles move the entry, the stop, the target and the end; **Flip** in its bar turns a long into a short. It is a ruler: it places no order and follows no fill.',
        '**The magnet** (Off, Weak or Strong; Weak at first) snaps a point you place or drag to the open, high, low or close of the candle under the pointer, and to walls of resting liquidity in the map\'s column there. Hold [[Alt]] to place a point freely.',
        '**Drawings**, the list button on the rail, lists this coin\'s drawings and holds the magnet, *Show drawings*, *Lock all* and a file to save them all and read them back. [[Delete]] removes the selected drawing, and [[Ctrl]] + [[Z]] undoes.',
      ] },
      { t: 'note', kind: 'tip', text: 'A point is a time and a price, never a candle: another timeframe, a zoom or another market of the coin draws it where you put it. Drawings stay in this browser, each coin\'s apart and outside layouts, and screenshots show them without the handles and the rail.' },
    ],
  },
  {
    id: 'scripts', title: 'Scripts: your own indicators',
    blocks: [
      { t: 'p', text: '**Scripts** are your own indicators. A script is a short program run once for each candle of the chart, oldest first, that draws lines, bars, areas, bands, candles, marks and levels from what it reads: the candle, what was bought and sold at market over the flow column\'s exchanges (or ones it names), the liquidations and the order book. It draws on the map at its own prices, or in a row of its own under the map.' },
      { t: 'list', items: [
        'The **Scripts** button (Chart deck) switches them on, and its settings key opens the Scripts panel. There you write a script, paste one, add one of the **examples**, switch them on one by one, and import or export them. The page starts with four in the list: **VWAP with bands**, already on and drawn on the map (off at first on a phone), and **Stochastic heat map**, **Spot and perpetual CVD** and **Strong and weak highs and lows**, off.',
        'The language is the one indicator scripts are written in on other charting pages, so most scripts written for them run as they are. The panel lists what is not supported.',
        'A script runs on a thread of its own and can read nothing but those inputs: no page, no network, no storage. One that loops for too long is stopped, and says where.',
        'Scripts read 10,000 of the chart market\'s own candles (2,000 on a phone). *Candles per script* offers 2,000 to 100,000, and more take longer the first time.',
        '**Copy for AI**, in a script\'s editor, puts on the clipboard what an AI assistant needs to write or fix one: the language\'s rules, the script, its errors and what it last drew. The whole language is published as `script-reference.md` at the site\'s root.',
        'A script can also write a **table**: a few figures that stay on the chart, always for the newest candle. Drag it with the mouse where you want it, and pull its corner to make it larger or smaller; the small arrow that shows beside it puts it back. The grid button beside the script\'s name folds it away; on a phone, the same button opens it. The **Recent moves** example writes one with `table.row(...)`.',
        'The scripts drawn on the map are listed in its legend at the top left, each with its buttons. The small key with an arrow and a number at the end of the legend\'s first line folds those lines and their tables away, so a small screen keeps its chart; the number says how many scripts are drawn, and the same key brings them back. Folded, they still draw and alert.',
        'Under the map, each script drawn there has a row of its own, with its name, an eye that hides it and a key that opens it at the top left. The **×** at the top right switches those scripts off (*Undo* brings them back; the ones on the map go on); with several rows, each also has a **×** at its right end. On a phone, each row\'s **×** stays beside its name. A script can name its lines\' newest values in tags at the right edge, each in its line\'s colour and moved apart where they would cover each other.',
      ] },
      { t: 'note', kind: 'tip', text: 'Scripts stay in this browser. **Export** beside each script saves it to a file or copies it as text. *Export all* does the same for the whole list, and Import loads either back. You can keep up to 200 scripts and have 20 on at once. Where the page has no flow for a candle, a script reads NaN and draws nothing.' },
    ],
  },
  {
    id: 'lower-panes', title: 'The panes underneath', part: 'Panes under the map',
    blocks: [
      { t: 'p', text: 'The panes under the map share its time axis: what you do to the axis happens to all of them, and the pointer draws one crosshair through them and the map, with its value on each scale. The **Panels** buttons in the toolbar show or hide them (the page opens with none), and each has a **?** in its header.' },
      { t: 'list', items: [
        '**Depth** adds up bids and asks within nested distances of the price.',
        '**Open Interest** is the number of contracts currently open, and how it changes.',
        '**Delta** is each candle\'s market buys minus sells, with CVD candles and an estimate of who opened and closed positions (**NL/NS**).',
        '**Liquidity Tracker** (LT) draws bid and ask liquidity near the price as two lines.',
        '**Long/Short** shows the share of each exchange\'s accounts that is net long, and of Hyperliquid\'s wallets by group.',
        '**Funding** shows a perpetual\'s funding and premium.',
        '**Bar stats** and **Scripts**, described above, also stand here.',
        '**Flow history**, described above, stands here too; the flow column\'s and the Bar stats\' settings switch it on as well.',
      ] },
      { t: 'p', text: 'Where a pane has several things of one kind at one moment, such as every band or every exchange, it reads them in a **table** at the pointer\'s time, or the newest: beside the plot where there is room, otherwise over its left end while you point at the pane. Under the rows it says what the popup would of that moment and the rows do not, such as the total, who opened and closed, or the rank. Where the whole table fits it takes the popup\'s place; where it does not, the popup shows as well. The Table switch in its header hides it.' },
      { t: 'p', text: 'Where there are more of them than the pane has rows for, as with the exchanges of the Liquidity Tracker and of Delta, the largest get a row each and the rest are added up in the last row.' },
      { t: 'p', text: 'Each pane\'s header is **one line**: its name, its figures at the pointer (or the newest), and its settings, with the Table switch at the right end. Where the window is too narrow for all of them, the last settings fold behind the **sliders key** at the end of the line, which opens them, so the figures keep their room and the chart its height. On a phone the key holds every setting but the one changed most.' },
    ],
  },
  {
    id: 'depth', title: 'Depth',
    blocks: [
      { t: 'p', text: 'For every moment, **Depth** adds up the bids and the asks within several distances of the price and draws them as nested rings: asks up in the sell colour, bids down in the buy colour, the narrowest band strongest at the centre and the widest lightest. Each band holds the ones inside it. **Bands** chooses the distances (Balanced doubles from ±0.31% to ±5%; Near, Wide or your own); *Detail* draws the square root of the money so a thin inner band shows; it counts dollars or the coin as the whole page does (see “Dollars or coins”).' },
      { t: 'p', text: 'The **lens** (the magnifying glass at the plot\'s top left, on by default; it glows while on) draws the bands near the price larger, so a thin inner band has room. *Log curve* bends the heights on a logarithmic curve of the money; *Per % of price* and *Even room* weigh each band\'s ring instead, and then the outer edge is no longer the total. The slider sets how strongly; the table always says the money.' },
      { t: 'p', text: '**Venues** chooses whose order books it adds up: the exchanges switched on inside the Spot / Perp filter (the default), the chart market\'s own book, or markets you tick, whatever the chips and the filter say. The Depth pane and the Liquidity Tracker share the choice, and their sounds count the same books.' },
      { t: 'p', text: 'Click a row of the table to bring that band forward at its own scale. When one side of it is unusually larger than the other over a candle (see “What stands out”), that side\'s edge is drawn thick across the candle: is there more resting liquidity above or below, and is that changing? Its **Source** can also be the liquidation levels, which adds up bands of their own for Hyperliquid\'s BTC positions.' },
      { t: 'p', text: 'With liquidation levels as the source the pane goes back as far as they are recorded. Today and the previous seven UTC days are free; the days before them, and views wider than 120 days, read as four-hour rows, are part of **Plus**: without it the older days are hatched, and a lock stands where they end.' },
      { t: 'p', text: 'With liquidation levels the colours say whether those orders would buy or sell, as in the liquidation column on the map: **shorts above in the buy colour**, since a short is closed by buying, and **longs below in the sell colour**, in the rings, the table and the header alike. Take profits alone are the other way round, as resting orders are: buys below, sells above.' },
      { t: 'p', text: '× in the table is how many times the larger side is the smaller, in its colour: 2.50× is two and a half times as much on that side; ∞, the other side has none.' },
      { t: 'p', text: '**More than one Depth panel**: the **+** in a Depth panel\'s header, beside its ⋯ button, puts a copy of that panel right under it with a setup of its own: its source, its bands and how they are drawn, and what its levels show (the kinds, and everyone\'s, the +PnL or the −PnL traders\'), so the order book can stand over the liquidation levels, or everyone\'s levels over the −PnL traders\'. **Add a Depth panel**, in the panel\'s menu (its ⋯ button, or a right click on its header) and at the foot of its Levels control, does the same; under a split, the Levels control offers a panel for each column instead. The first panel\'s levels are the page\'s one choice, the liquidation column\'s too; a copy\'s are its own. The venues are one choice for all of them. A panel\'s × closes that panel alone, and the top bar\'s **Depth** switches them all off and on together. Up to four, on a desktop; a phone\'s Depth tab shows the first.' },
    ],
  },
  {
    id: 'open-interest', title: 'Open interest',
    blocks: [
      { t: 'p', text: '**Open Interest** is the number of contracts currently open, which is not volume. It rises when positions are opened and falls when they are closed, and it cannot tell you who is long or short. The small bars are its change per candle.' },
      { t: 'p', text: 'By default the perpetuals of every exchange that has them are added together, in coins: Binance, Bybit, OKX, Bitget, Deribit and Hyperliquid. The Spot / Perp filter does not hide them, because spot markets have no open interest. **Venues** can also be the chart market alone, or markets you tick. A candle\'s change is each exchange\'s own change added up, so an exchange whose readings start is not counted as positions opened.' },
      { t: 'p', text: 'The change bars are split by who made them (**Bars: NL/NS**, the default): a rise into new longs (buy colour) and new shorts (sell colour), a fall into shorts and longs closed, lighter. The few changes much larger than all the others are cut at the band\'s edge with a gap across them, so the rest keep their proportions. Zoomed out far, the line goes on faint and dashed from Binance\'s and Bybit\'s history, which reaches back years, scaled to meet the line: an estimate of the total, marked ≈.' },
      { t: 'p', text: 'In each split bar the side that made the change is drawn stronger and the other fainter, the more one-sided the more, as the volume bars draw their bigger side. With **Select** armed, or [[Ctrl]] + drag (⌘ on a Mac), drag across the pane to sum up a stretch of its candles in the **Range** panel (see Range).' },
    ],
  },
  {
    id: 'delta', title: 'Delta, CVD and who opened',
    blocks: [
      { t: 'p', text: '**Delta** is each candle\'s market buys minus market sells, in dollars or the coin as the whole page counts (see “Dollars or coins”), over the exchanges the flow column adds up. As **bars** it is each candle on its own; as **CVD candles** it adds up from the left edge of the chart, or starts again each day or week. A CVD candle opens and closes exactly where the running delta stood; its high and low are sampled sixteen times through the candle, so a wick can be a little short.' },
      { t: 'p', text: '**Divergences** (on at first) join two swing highs where price made the higher high and the CVD the lower one (in the sell colour), or two swing lows where price made the lower low and the CVD the higher one (in the buy colour), on the CVD candles and on the map. They show where buying or selling faded against the price.' },
      { t: 'p', text: '**NL/NS** (the third choice of *Show*) estimates who opened and closed positions. Each candle\'s change of open interest is given to the side that traded at market: up with buyers means new longs, up with sellers new shorts, down with sellers longs closed, down with buyers shorts closed. In *As* **Four parts** each candle\'s bar holds all four, buyers above the line and sellers below, solid where positions were opened and lighter where they were closed; the running net is in the pane\'s header. **Longs and shorts** draws the running sums of the longs and of the shorts as two lines instead. A bar much larger than the rest is cut at the edge with a gap across it, and its popup gives the numbers.' },
      { t: 'p', text: 'Its **table** lists each exchange for the candle under the pointer, or the newest: what it bought and sold at market, their difference and its share of the candle\'s volume, so you can see who made the delta. The most traded over the candles in view come first. It is not drawn with NL/NS, whose exchanges are the Open Interest table\'s.' },
      { t: 'p', text: '× in the table is how many times the larger side is the smaller, in its colour: 2.50× is two and a half times as much on that side; ∞, the other side has none.' },
      { t: 'p', text: 'With **Select** armed, or [[Ctrl]] + drag (⌘ on a Mac), drag across the pane to sum up a stretch of its candles in the **Range** panel (see Range).' },
      { t: 'note', kind: 'warn', text: 'NL/NS is an estimate for one market, not a count, because every position has a long and a short holder. Where the minute readings reach (the last day) it is worked out minute by minute, so a long candle can show longs opened early on and shorts closed later. Neither it nor the divergences have been tested as a signal.' },
    ],
  },
  {
    id: 'lt', title: 'Liquidity Tracker',
    blocks: [
      { t: 'p', text: '**Liquidity Tracker** (LT) draws bid and ask liquidity near the price as two lines, the closest counting most. Bid above ask means more support below the price than resistance above.' },
      { t: 'p', text: 'A level counts fully at the touch and half as much for every half-life further away, in basis points, so thin and distant orders barely move the line. Switch the view to imbalance for one line between −100% and +100%. The options set the half-life, the smallest and largest bin that counts, and whether to average per level.' },
      { t: 'p', text: '**Venues** chooses whose order books it adds up: the exchanges switched on inside the Spot / Perp filter (the default), the chart market\'s own book, or markets you tick, whatever the chips and the filter say. The Depth pane and the Liquidity Tracker share the choice, and their sounds count the same books.' },
      { t: 'p', text: 'Its **table** reads each exchange at the pointer\'s time, or the newest: its weighted bids and asks, which way it leans (imbalance) and its share of the two lines, so you can see where the liquidity sits. Those with the most liquidity on average over the chart in view come first.' },
      { t: 'p', text: '× in the table is how many times the larger side is the smaller, in its colour: 2.50× is two and a half times as much on that side; ∞, the other side has none.' },
    ],
  },
  {
    id: 'ls', title: 'Long/Short',
    blocks: [
      { t: 'p', text: 'The **Long/Short** pane shows, as each exchange publishes it, the share of its accounts that is net long: Binance, Bitget and Gate (all accounts, or their top traders, chosen by *Exchanges*) and Bybit. There is one line for each exchange, with its mark where the line ends. OKX publishes its ratio only to servers, so the pane shows it as not readable here. Readings come every five minutes at the finest, Binance\'s go back years, and nothing is filled in where an exchange has none.' },
      { t: 'p', text: 'On BTC the pane also draws **Hyperliquid**, which publishes no ratio: its lines are counted from HyperTracker\'s snapshots of every wallet\'s position, about every 29 minutes. By default they are everyone, the profitable traders (+PnL) and the losing ones (−PnL); *Hyperliquid* also offers the eight bands of all-time PnL or of size, and *Count* the dollars each side holds instead of the wallets. Set *Exchanges* to *Off* to see Hyperliquid\'s lines alone, on a scale of their own. HyperTracker sorts the wallets again at every snapshot by a PnL that counts open positions, so a rally alone moves longs into +PnL; the choice with *+PnL, fixed* keeps the wallets each group had at the start of the view.' },
      { t: 'p', text: '× in the table is how many times the larger side is the smaller, in its colour: 2.50× is two and a half times as much on that side; ∞, the other side has none.' },
      { t: 'p', text: 'Point at a row of the table to bring its line forward, the others faded. Click a row to hide its line or show it again: the scale then fits the lines shown, so lines that sit close together get the whole height of the pane. The **Lines** button in the header lists every line with a switch and *Show all*, and says how many are shown while some are hidden.' },
      { t: 'note', kind: 'warn', text: 'These count **accounts**, not coins. Every contract has a long and a short holder, so in coins the two sides are always equal: 1.25 means 1.25 long accounts for each short one, not 25% more BTC long. The exchanges count different people, so the lines are never added together, and none of it has been tested as a signal.' },
    ],
  },
  {
    id: 'net-exposure', title: 'Net exposure by PnL',
    blocks: [
      { t: 'p', text: '**Net exposure by PnL** is the Long/Short pane\'s second view, chosen in its header beside *Long share* on BTC, where the pane draws Hyperliquid\'s groups. It splits Hyperliquid\'s BTC positions between the wallets HyperTracker labels profitable (+PnL) and unprofitable (−PnL), and shows which group leans further long or short, in dollars.' },
      { t: 'p', text: 'Each group\'s net exposure is its longs less its shorts. Each bar is the profitable group\'s net less the unprofitable group\'s, as a share of both groups\' positions together, averaged over the readings of 12 hours (00:00 to 12:00 and 12:00 to 24:00 UTC), or of a drawn candle where those are longer. Above zero the profitable wallets were more net long, or less net short, than the unprofitable ones; below zero, more net short. The bars are one neutral colour whatever their sign; the bar still under way is lighter and outlined in dashes, and 12 hours with no reading stay empty.' },
      { t: 'p', text: '*Live labels* takes the groups as HyperTracker labels them at each reading. *Fixed groups* keeps the wallets each group held at the start of the view\'s first day (for a view of more than a month, the Monday before it) and follows them wherever their PnL goes; the pane says when they were fixed, in UTC, and shades a stretch where their readings stop rather than bridging it.' },
      { t: 'note', kind: 'warn', text: 'Labels follow unrealised profit: when the price rises, wallets holding longs move into profit, so this follows the price as much as what the wallets did. Fixed groups follow the same wallets.' },
      { t: 'p', text: 'The table reads the bar under the pointer, else the newest: each group\'s net as a share of its own positions, its open value and, with the groups fixed, its members; then the difference, and a sentence naming the side that leads. With the groups fixed it also gives both groups\' open positions then and at the anchor, since members that close their positions leave a group smaller. The exchanges\' lines are not drawn in this view: they count accounts, another quantity. It has not been tested as a signal.' },
    ],
  },
  {
    id: 'funding', title: 'Funding',
    blocks: [
      { t: 'p', text: '**Funding** is what holders of a perpetual pay each other every interval to keep its price near the index: when it is positive, longs pay shorts, and the pane fills it above the zero line in the buy colour; when it is negative, shorts pay longs, filled below in the sell colour. *Venue* chooses one exchange (Hyperliquid, Binance, Bybit, OKX, Bitget or Deribit): settled funding as thick steps, the one accruing now dashed, and where the exchange publishes it the **premium** (how far the perpetual\'s price sits from the index) as a thin line.' },
      { t: 'p', text: 'Every rate is per eight hours, so the base rate (0.01%, dashed) is the same on every exchange that has one, and so is the band where the premium moves while funding stays put: two dotted lines in the premium\'s colour, drawn where the premium is. Outside them, funding follows the premium. Hyperliquid settles every hour, which the pane scales to eight, and Deribit\'s funding is continuous, with no base rate. The table lists every exchange that lists the coin: click a row to show that one.' },
      { t: 'p', text: '**Every venue**, first under *Venue*, draws each exchange\'s funding as a thin line in its colour and their **median** as a thick one: the middle of the exchanges that have a rate at that time, drawn where at least half of them have one. A median and not an average, because Hyperliquid sits at the base rate most hours while the others rarely do, and an average weighted by open interest mostly follows Binance.' },
      { t: 'p', text: 'With **Every venue**, point at a row of the table to bring that venue\'s line forward, and click it to hide or show the line, as on the Long/Short pane; the median still counts every venue. To see one venue\'s premium, choose it under *Venue*.' },
      { t: 'p', text: 'On Hyperliquid, under each hour back to the dotted mark, the pane shows the share of new positions that buyers opened at market (NL/NS). Measured on BTC and ETH, funding moved with that share hour by hour. It is context: whether any of it says where the price goes was not tested.' },
    ],
  },
  {
    id: 'highlights', title: 'What stands out', part: 'Alerts',
    blocks: [
      { t: 'p', text: 'One rule decides what is unusual, everywhere on the page: a value stands out when it is more than a chosen number of standard deviations above the average of the bars before it. The defaults are 2σ over the previous 72 bars, and nothing is flagged until a dozen bars exist. It applies to volume, open-interest changes and depth imbalance: what stands out is drawn at full strength and the rest recedes. **Highlights** in the toolbar sets it, or turns it off.' },
      { t: 'p', text: 'The order book shows which side dominates the same way, and the Bar stats\' **Unusual** cells and the chime for unusual volume use the same rule.' },
    ],
  },
  {
    id: 'sounds', title: 'Sounds and Waves',
    blocks: [
      { t: 'p', text: '**Sounds** turn trades into chimes: rising for buys, falling for sells, richer for bigger sweeps. They start switched off: press **Sounds** in the Alerts deck. Four tiers set the sizes (Splash $50k, Surge $150k, Whale $400k, Leviathan $1.5M); Whale and Leviathan are ticked at first. Browsers keep audio locked until you click or press a key on the page once.' },
      { t: 'p', text: 'Under **Per panel** in the Sounds panel, each pane can sound one rare event: a burst of taker flow, a candle closing on a big net delta, a large wall appearing or being pulled, the balance of the book tipping, or an unusual open-interest change. All off until chosen. The same panel has a **Chime on unusual volume**, for a candle that closes on unusually large volume (also off until chosen).' },
      { t: 'p', text: '**View knob click**, in the same panel, gives the round knob a soft click as you turn it between views. It is off until you switch it on, and plays even when other sounds are off.' },
      { t: 'p', text: '**Waves** turns the bars and panels around the chart to glass, in any theme, and lets large orders light it: the glass nearest where an order traded lights up and a wave runs across the screen, slowing in the glass and turning back at the splitters. Large changes in the flow column start waves of their own. A busy market holds its waves back, so a cascade never floods the screen, and **Strength**, in the settings key beside the Waves button (Wave strength in a phone\'s Settings), sets how strongly they are drawn.' },
      { t: 'p', text: '**Pop-up glass**, under the same key, in the Design Studio\'s **Glass** tab and in a phone\'s Settings, is how panels and menus look while Waves is on. Inside they stay calm, so the text is easy to read, and the light of an order runs along the border: its colour is the side, its brightness the size, wherever the panel stands. **Satin** is matte, **Frosted** lets the blurred heatmap through, **Smoked** is the darkest and quietest, **Fluted** has vertical ribs, and **Clear** keeps sharp ripples across the whole panel. **Fine-tune** has a slider each for the border\'s light, the calm inside, the frost and the colour split.' },
      { t: 'p', text: 'On a phone, **Waves** also lights the border of the **Liq tab\'s** chart, and only when liquidations come in: in the falling colour for longs, in the rising colour for shorts, starting beside the price they happened at. What lands within the same moment is one light, stronger the more was liquidated. They are the liquidations Binance, Bybit, OKX and Deribit publish; Hyperliquid, whose levels the chart shows, publishes none, so the light never means that a level there was hit.' },
    ],
  },
  {
    id: 'notify', title: 'Alerts on your phone',
    blocks: [
      { t: 'p', text: '**Notify** sends the page\'s alerts beyond a sound: a **pop-up** on this computer, and **messages to your phone** through your own Telegram bot, an ntfy topic or a Discord webhook. Your browser sends them itself, from the open tab: no server watches your alerts or holds your addresses. Its panel opens from the **bell** beside Highlights in the Alerts deck (on a phone, from Notify under Alerts in Settings).' },
      { t: 'note', kind: 'warn', text: 'Alerts run in this tab. They stop when the tab is closed or the computer sleeps, so keep both on while you wait for one. Your phone only receives the messages; it does not watch the price itself. With Plus or Pro, some messages can also reach you when the page is closed. See “Messages with the page closed”.' },
      { t: 'p', text: 'An alert starts with a **bell**. Select a level, a zone or a trend line on the map and press the bell in its bar, or **right-click** the chart or its price scale and choose **Alert at** the price under the pointer. A level goes off when the price reaches it, a zone when the price enters it, a trend line when the price crosses it. A new bell goes off **once** and then switches itself off; the list of bells in the Notify panel can make one go off every time instead.' },
      { t: 'list', items: [
        '**Pop-up on this computer**: switch it on in the Notify panel and allow notifications when the browser asks. The system shows it even when the page is behind other windows.',
        '**Telegram**: in Telegram, open **@BotFather**, send `/newbot` and answer its two questions. Paste the token it gives into the Notify panel and press **Connect**, then open your new bot, press **Start**, and press **Find my chat**. A test message arrives.',
        '**ntfy**: install the free ntfy app (Android or iPhone), press **Make a topic** in the Notify panel, and in the app add a subscription with that topic. Anyone who knows a topic can read it, so keep it to yourself.',
        '**Discord**: in a channel you manage, open its settings, Integrations, Webhooks, **New Webhook**, copy its address and paste it into the Notify panel.',
      ] },
      { t: 'p', text: 'Under **What is sent**, bells are on at first. Your scripts\' `alert(...)` calls and the alerts you switched on in **Sounds** can be sent too. The open interest alert is never sent. Every channel has limits of its own, so a busy market cannot flood your phone, and **Send test** sends one message at once.' },
      { t: 'note', kind: 'tip', text: 'To keep the tab awake in Chrome: pin it, and under Settings, Performance, add this site to **Always keep these sites active**. On a laptop running on battery, Energy Saver may pause busy background tabs. With two tabs open on the same coin, one of them sends and the other takes over when it closes. Your tokens and topics stay in this browser: a backup never holds them.' },
    ],
  },
  {
    // The messages of a membership that come with the page closed (away/). Everybody reads it, and it names the kinds as their switches do.
    id: 'messages', title: 'Messages with the page closed',
    blocks: [
      { t: 'p', text: 'With Plus or Pro, messages can reach you even when the page is closed. This site\'s server does the watching, so no tab has to stay open. There are two kinds of message:' },
      { t: 'keys', rows: [
        ['Compass signals', 'with Plus or Pro. If the day\'s closing price triggers one of the Compass\'s four signals, a message comes shortly after midnight UTC. This happens once or twice a year on average'],
        ['Argus warnings', 'with Pro. A message usually comes within a minute when Bitcoin\'s price is likely to move more in the next hour than in the last. It never says which way'],
      ] },
      { t: 'p', text: 'Each can come to this device, to Telegram, or to both:' },
      { t: 'list', items: [
        '**Where the switches are.** First, log in with the **Plus** button. On a phone, tap the same button again and choose **Argus** or **Compass signals on your phone**. On a computer, use the bell in the Alerts deck to open the **Notify** panel. The switches are at the top, under **Even when the page is closed**. They are also in the Argus panel and on the Compass\'s card in the Macro view.',
        '**This computer** or **This phone**: switch it on and choose **Allow** when the browser asks. You can then close the page, but on a computer the browser has to keep running.',
        '**Telegram**: switch it on. On a computer, scan the code on the page with your phone. On a phone, press **Open Telegram**. Then press **Start** in Telegram, and an example arrives at once. You do not need a bot of your own.',
        '**On an iPhone or iPad**, Telegram comes first because it is quicker to set up. Apple allows messages from a web page only when that page is on the Home Screen. Press **Show how** for the steps: you then open the page from its new icon and log in once more.',
        '**To test it**, press **Try it with the page closed** and close the page. An example arrives in a few seconds.',
        '**To stop**, turn the switch off. In Telegram you can also send `/stop` or block the bot.',
      ] },
      { t: 'note', kind: 'warn', text: 'The site\'s Plus server stores your language and what you switched on. It also stores where to send the messages, in encrypted form. It keeps no name, no phone number and no text of a message. When you switch the messages off, all of it is deleted. If your membership ends, it is deleted about two days later. The privacy page says more: `liquiditymapper.com/privacy`.' },
    ],
  },
  {
    // Argus (inner/argus.ts), for the members whose page has it: nobody else's guide shows, searches or counts it.
    id: 'argus', title: 'Argus: anomalies and warnings', members: true,
    blocks: [
      { t: 'p', text: '**Argus** watches Bitcoin and warns when the price is likely to move more in the next hour than in the last. It never says which way.' },
      { t: 'fig', id: 'argus', caption: 'A calm hour, a warning, then a bigger move, up or down. The figures are made up.' },
      { t: 'p', text: 'There are three kinds of warning:' },
      { t: 'keys', rows: [
        ['Bigger move', 'the next hour moves clearly more than the last one'],
        ['Big after a calm hour', 'an unusually big hour after a calm one'],
        ['One of the biggest', 'one of the biggest hours in recent weeks'],
      ] },
      { t: 'p', text: '**The clock.** **Argus** sits in the Plus deck with a small clock: a thin ring when no warning is active. When a warning starts, the ring fills and counts down over the hour, showing the minutes left inside. Press it to see the active warning, recent warnings and the notice switch. On a phone, it is in Settings.' },
      { t: 'p', text: '**In the legend**, in the Live view and in Macro, a line shows which warning is active and how long it has left. If Argus has not checked for twenty minutes, it shows when it last did: no new warning can come until it checks again.' },
      { t: 'p', text: '**Earlier warnings** are small marks on the upper edge of the time axis, each at the minute it was given:' },
      { t: 'keys', rows: [
        ['Filled', 'the warning came true in the hour after'],
        ['Hollow', 'it did not'],
        ['Half-filled', 'the hour is not over, or the outcome is not known'],
        ['Wider', 'several close together: zoom in to separate them'],
      ] },
      { t: 'p', text: 'Point at a mark and its hour lights up on the chart. Press it to open its card, which shows two bars on one scale: how much the price moved in the hour before, and in the hour after. Up and down swings count equally, so an hour that ends where it began can still be a big one.' },
      { t: 'p', text: '**How many came true** is counted on the page across the last thirty warnings, leaving out those with an unknown outcome. Moving just a little more than the hour before does not make a warning come true, and each kind has its own measure.' },
      { t: 'p', text: '**A notice.** **Notify me when Argus warns**, in the Argus panel, is off until you turn it on. Then each warning arrives once while the page is open: a sound if **Sounds** is on, and a message wherever **Notify** sends.' },
      { t: 'p', text: '**On your phone, with the page closed.** In the same panel, under **Even when the page is closed**, turn on warnings for this device, Telegram, or both. A warning usually arrives within a minute and says until when the bigger move is expected. “Messages with the page closed” explains each step.' },
      { t: 'p', text: '**Recent anomalies.** Argus also notices what is unusual right now: heavy buying or selling, many liquidations at once, or the whole market moving together. That is an anomaly, not a warning. It says what happened, never what comes next. It makes no sound and sends no messages.' },
      { t: 'fig', id: 'argus-stripe', caption: 'An anomaly comes in, pressing the stripe opens the list, and later a warning appears. The numbers are made up.' },
      { t: 'p', text: '**The stripe.** On a wide enough screen, the latest alert appears in the middle of the bottom bar, written in lamps:' },
      { t: 'keys', rows: [
        ['Warm white', 'what happened in the last fifteen minutes, with an arrow when the direction is clear'],
        ['Amber', 'a warning that still holds, with the minutes left: an anomaly does not replace it'],
        ['The lamp at its end', 'something else happened too: press for the list'],
        ['Dimmed', 'nothing new: it says when the last alert came, or that Argus is offline if it has not checked the market for twenty minutes'],
      ] },
      { t: 'p', text: '**Other kinds of stripe** are in the **Design Studio**, under **Customize**: an exchange ticker, a split-flap board, a hi-fi display, an LCD, neon or plain text. They show the same thing, each in its own colours. The colours above are for the round lamps.' },
      { t: 'p', text: 'Point at the stripe to read the full sentence. Press it to open the list for the last two weeks in Argus\'s panel. Press a row about Bitcoin to move the map to the minute it happened. On a phone, the same list is in the panel, without the stripe.' },
      { t: 'p', text: 'While the stripe is on, what the bottom bar shows about the recording moves under **Data**. Only a fault stays in the bar. To switch the stripe off, use Argus\'s panel or the **Bar** menu.' },
      { t: 'note', text: 'A warning is neither advice nor a promise: the hour can stay calm all the same. In a replay, you see only warnings given up to that point, and their outcome only once their hour has finished in the replay.' },
    ],
  },
  {
    id: 'macro-tour', title: 'The tour and the course', part: 'The Macro view', book: 'macro',
    blocks: [
      { t: 'p', go: 'tour', text: '**The tour** takes two minutes. Nothing it draws is kept.' },
      { t: 'p', go: 'course', text: '**The course** lets you test what many people believe, like “When half of all coins are at a loss, the low is in.” Each chapter takes about five minutes.' },
    ],
  },
  {
    id: 'macro', title: 'Macro: the whole history', book: 'macro',
    blocks: [
      { t: 'p', text: '**The round knob** in the toolbar\'s first box, **View** (or [[W]]), turns the page from *Live* to *Macro* and back. It points to one view at a time: the last hours of order book, trades and liquidations zoom out into the coin\'s whole price history. The Live view keeps recording in the background, so it returns right away with nothing missed. The coin, the colours and your drawings stay the same in both.' },
      { t: 'fig', id: 'macro-anatomy', caption: 'The page at a glance, with a made-up coin. Point at any part to see what it is, or at a day on the chart to see the rest update to it.' },
      { t: 'p', text: 'Point at any day and the page moves there: every gauge turns to it, the column at the right shows the coins on that day, and nothing uses what came after. Some of the questions it answers:' },
      { t: 'list', show: { 0: 'life', 1: 'then', 2: 'before', 3: 'coins', 4: 'fold' }, items: [
        '**Is the price high or low against its own past?** The panel of lamps at the end of the bar shows the count, with a lamp for each indicator: lit at the top when it calls the price high, and at the bottom when it calls it low.',
        '**What was known on that day?** Replay cuts the whole page at that day and lets the history run forward from there.',
        '**Have we been here before?** The tour picks a past day when the price was about as far below its high as today, hides everything after it, and asks if that was the low. The day is chosen at random: first one of the great falls, then before or after its low, with equal chance.',
        '**What did the coins cost their holders?** Behind the candles, every Bitcoin is shown at the price where it last moved.',
        '**Where is this cycle compared with the others?** Fold lays the four-year stretches over one another so you can read them all at the same age.',
      ] },
      { t: 'note', kind: 'warn', text: 'Bitcoin has had four or five great highs in its whole life. That is very few cases to learn a rule from, however good it looks on the chart.' },
    ],
  },
  {
    id: 'macro-try', title: 'Try it yourself', book: 'macro',
    blocks: [
      { t: 'p', text: 'Things the tour leaves out, each taking a few presses:' },
      { t: 'list', items: [
        '**Which indicators call the price high or low today?** Press the panel of lamps (or [[I]]). Those are listed first, by name.',
        '**What did one of them say before?** Press its name in that list, or right-click its gauge. Its card lists what it read at each great high and low. Hollow marks are from before its rule was published, so its author had already seen them.',
        '**One level, both views.** Press [[Alt]] + [[H]] and place a level near today\'s price where many coins last moved. The magnet catches prices like that. Then turn the knob to **Live**: the same level appears in the Live view, among the orders waiting there now.',
      ] },
      { t: 'note', kind: 'tip', text: 'To return to today: move the pointer off the chart, or tap the same day again. With Replay on, press [[P]].' },
    ],
  },
  {
    id: 'macro-chart', title: 'Finding your way', book: 'macro',
    blocks: [
      { t: 'list', show: { 6: 'then', 7: 'fold' }, items: [
        '**Ten coins**: BTC from August 2010 (years before most exchanges opened), ETH from March 2016, and XRP, SOL, BNB, DOGE, ADA, TRX, LINK and ZEC starting between 2016 and 2020. The line under the coin\'s name shows where the prices come from. What the coins cost, who moves them, what miners earn, the halvings and the Compass are for Bitcoin alone so far.',
        '**Candles** follow your zoom: monthly when you view the whole history, then weekly, then daily. **D**, **W** and **M** lock one length. **All**, **8Y**, **4Y** and **1Y** (or [[1]] to [[4]]) set how far back you see. A phone opens on 8Y so the candles stay wide enough to read.',
        '**On a phone, the line names** are tucked into a small legend at the top left, with a mark in each line\'s colour. Tap to show the names and values. Tap again to hide them.',
        'Drag to move around, and use the wheel (two fingers on a touch screen) to zoom. You can also hold the **right button** on a spot and drag, as in the Live view: right or up zooms in there, left or down zooms out. On the price scale, the wheel or dragging stretches prices alone, and a double-click fits them to the candles again. Double-click the chart to show everything.',
        '**Log** ([[L]]) makes equal steps up the chart show equal *growth*: 100 to 200 is as tall as 50,000 to 100,000. Without it, equal steps are equal dollars, and the early years sit flat at the bottom.',
        '**Marks** labels the great highs and lows, showing how far each low fell from the high before it, and Bitcoin\'s halvings: the days when the pay per block is cut in half.',
        '**Replay** ([[P]]) goes back to any day and lets the history run from there. Everything on the chart stops at that day (the candles, lines, coins\' cost and every gauge), and it shows only the highs and lows known by then.',
        '**Fold** ([[F]]) lays the four-year stretches of history over one another, each starting at 1 on its halving. The button beside it folds at the great highs or lows instead, which nobody could date until months later, and the chart says so.',
      ] },
      { t: 'keys', rows: [
        ['[[1]], [[2]], [[3]], [[4]]', 'The whole history, the last eight years, four years, one year'],
        ['[[+]], [[−]]', 'Zoom in and zoom out'],
        ['Right-drag', 'Right or up zooms in where you pressed, left or down zooms out'],
        ['[[L]]', 'The logarithmic scale, on and off'],
        ['[[P]], [[F]], [[C]]', 'Replay, Fold and Coins\' cost, on and off'],
        ['[[I]]', 'All indicators'],
        ['[[D]]', 'The drawing tools'],
        ['[[W]]', 'The Live view, and back'],
        ['[[Esc]]', 'Releases what is held, one thing at a time'],
      ] },
    ],
  },
  {
    id: 'macro-cost', title: 'What the coins cost their holders', book: 'macro',
    blocks: [
      { t: 'p', text: 'Every Bitcoin last moved on some day, at that day\'s price. **Coins\' cost** ([[C]]) draws all of them behind the candles at that price: **teal** where they were in profit at the day\'s close, **purple** where they were at a loss, with stronger colour where there are more. A price where very many coins last moved appears as a band that stretches across the years and fades as those coins move again.', show: 'coins' },
      { t: 'list', items: [
        '**The column at the right** adds up the coins at each price on the day you point at, and shows what share of all coins is in profit. On a phone it appears as a narrow stripe: the stronger the colour, the more coins.',
        '**Point at a price** in that column (or on the price scale, or tap it on a phone). A card shows how far it is from the last close, how many coins would be in profit there, how many days the price closed below it, and when it first closed above. The days when coins at that price last moved light up on the chart, and the card names the largest.',
        '**Drag over prices** in that column to light up every time the price visited that range, with how many coins moved then and how many have not moved since. Support is said to hold because people bought there: this shows how many of those coins remain.',
        '**Days when old coins moved**, in the Marks menu, circles the days when coins moved again after five years or more without moving. Press a circle to see when they had last moved.',
        '**What is left of each day\'s coins**, in the same menu, puts a disc on each day, sized by how many coins moved then and have not moved since.',
      ] },
      { t: 'note', kind: 'tip', text: 'A coin that moved was not always sold: exchanges and owners move coins between their own addresses, and one of them can move a large number in a day. That is why the page says *last moved*, never *bought*. Only Bitcoin has Coins\' cost so far.' },
    ],
  },
  {
    id: 'macro-dials', title: 'Indicators and their gauges', book: 'macro',
    blocks: [
      { t: 'p', text: 'The indicators are grouped by the question they answer: where the price stands against its own past, what the coins cost their holders, who is moving coins, what miners earn, and where a long-run curve puts the price. Each has a **gauge**. Its needle shows where the reading on the day you point at ranks among all earlier days: at the left end it is as low as it has ever been, and at the right end as high. The faint needle shows where it stood four weeks earlier.' },
      { t: 'list', show: { 0: 'dial' }, items: [
        '**Press** a gauge to draw its indicator as a line over the price or a strip underneath. **Right-click** it (or press the **?** beside its name on the chart) to open its card: how it is made, who published it, its history, and what it read at the great highs and lows.',
        'Before the day a rule was published, its line is **faint** and its needle is **dashed**. Up to that day its author had seen the outcome. Only what came after is a record.',
        '**The panel of lamps** at the end of the bar shows every indicator at a glance: a lamp lights at the top when its indicator calls the price high, and at the bottom when it calls it low. Press it (or [[I]]) to see them all and choose which ones stay on the bar.',
        '**What lights a gauge**, and its lamp on the panel: a reading where fewer than one in twenty earlier days were higher, or just as few were lower. An indicator needs a year of its own readings first, so in a coin\'s early years many lamps stay unlit.',
        '**Gauges to your taste.** Press *Appearance* while in Macro (on a phone it is under **⋯**), and the Design Studio opens at its **Macro** section. Choose from six gauge types, the colour of their light, their face, and how far back the faint mark stands. Anything you point at shows at once on the bar itself.',
        '**Pull a line**, or its tag on the price scale, to draw it at a multiple of itself: at ×2 it sits at twice its price on every day. The original line stays on the chart as **dots**. **Thermocap** is one to try: it adds up what all the new coins ever paid to miners were worth on the day they were earned. Pulled up to a great high, it shows how many times that sum the market was worth, so you can see at a glance if other highs reached the same multiple.',
        '**Put a line back** with the **↺** beside its name, by double-clicking it, or with [[Ctrl]] + [[Z]]. **Reset the chart**, under the indicator names and in the chart\'s right-click menu, puts every line and strip back in place and returns to the opening range: the whole history, or the last eight years on a phone. Your drawings stay as they are.',
        'The **÷** beside an indicator\'s name measures the price *against* that line instead of in dollars: the line becomes flat, and you see how far the price stands from it.',
        '**Rest the pointer on a line** in the price chart (on a phone, tap it) and a box shows how long the price had been above or below it by that day. The top bar fills day by day, with a dashed outline for what was still to come. Each bar below is an earlier time, on the same scale, so you can tell at a glance which lasted longer. If the price crosses back for less than 30 days, the stretch continues. Stretches under five days are left out.',
        '**Point into a strip** and a line crosses it at that height, showing the reading beside the scale. Rest the line on one low and every other low that went as deep is shaded. The same works for highs. Two numbers at the line\'s end count the days the reading was above and below it, and over a shaded stretch a box shows how long it had lasted by that day, alongside the earlier ones.',
      ] },
      { t: 'note', kind: 'warn', text: 'Many of these are built from the same prices, so ten lit lamps are not ten opinions. None of them says where the price goes next, and nothing here is advice.' },
    ],
  },
  {
    id: 'macro-all', title: 'All signals together', book: 'macro',
    blocks: [
      { t: 'p', text: 'The gauge beside the panel of lamps gives 33 of the 57 indicators a vote. Each answers the same question: where does this day stand among all its own days so far? The needle shows their combined answer, from **0** (as low as ever) to **100** (as high as ever). The other 24 have no vote: they are a second name for one that votes, a curve fitted to the past it would judge, or say nothing about high or low.', show: 'signals' },
      { t: 'list', items: [
        '**Four groups, four votes**: price, cost, holders and miners. Each group is averaged on its own, and the four averages carry equal weight. Otherwise the fourteen signals about what the coins cost would outvote the two about miners. The dots above the scale show the groups: when close together, they agree.',
        '**Press** the gauge to draw it under the price: the reading on top, and a row for each signal below. A row takes the scale\'s top colour where that signal reads high, the bottom colour where it reads low, and little colour in between. Where most agree, a stripe runs through them all.',
        '**A row is thin** until the day its signal was published, and full height after that: before then, nobody could read it. Without a known date, it stays thin.',
        '**Point at a row** and the price above turns into a line in that signal\'s colours. **Press** it to open the signal\'s card (on a touch screen, tap it twice). The first button in the strip\'s corner keeps the price in the colours of all signals.',
        '**Right of today** you can see how all the signals would read at a given price on a future day. Point at a price on the chart and the rows extend to that day, as if the price moved there in equal steps. In the strip, a horizontal line extends back from that day across all earlier days, and the scale shows the reading so you can compare it with past highs and lows. You can also point in the strip. On the top line, height sets a reading and the chart shows the price that would produce it that day. On a signal row, the chart shades the prices that would put the signal among its lowest or highest readings. Press to pin a price, drag its ring to move it, and press [[Esc]] to clear it. On a touch screen, press and drag in the strip to the right of today.',
        '**The marks across the path** show where the reading would enter a different range. Pin the price, then point at a mark or tap it to see which range starts there, on which day and at what price.',
        '**For a single signal row**, the calculation keeps the price flat until the last 30 days (180 for Pi Cycle Top). If the price moved gradually the whole way, the averages the signal is measured against would move with it. A year out, almost no price would give an extreme reading.',
        '**How close that gets** was tested on the days of 2014 to 2023, using the actual price that followed. After three months the reading was within 3 points half of the time and within 6 nine times in ten. After a year those margins were 8 and 20. Six rows stop at today: four depend on what people do with their coins, which no price can show, and two were too far off.',
        '**Right-click the gauge** to see how the reading is built: a mark for every signal, a ring at each group\'s average, and the combined result of all four.',
      ] },
      { t: 'note', kind: 'warn', text: 'How well it works was tested once, using a rule fixed before seeing the first number. Across the ten great highs and lows from 2013 to 2022, it separated high from low better than 27 of the 33 signals inside it, but not better than the best of them. The four groups still add up to little more than one opinion, and its own record begins only in December 2026.' },
    ],
  },
  {
    id: 'macro-compass', title: 'The Compass', book: 'macro',
    blocks: [
      { t: 'p', text: 'The **Compass** is free for everyone and covers Bitcoin alone. It shows how far the price sits from its own *balance*, recalculated every day: at ×1 the price is at its balance, at ×0.5 it is half of it, and at ×3 it is three times as much. Seven zones, from *Deep value* to *Extreme risk*, give each reading a name.', show: 'compass' },
      { t: 'p', text: '**The balance** is worked out from the same two things as the well-known AHR999 index: the average cost of buying Bitcoin every day for the last 200 days, and Bitcoin\'s long-term growth curve.' },
      { t: 'fig', id: 'macro-compass', caption: 'An example: a line of readings through the zones, and the gauge that goes with it.' },
      { t: 'list', items: [
        '**The gauge** in the bar shows the zone for the day you point at. Press it to draw the Compass. Right-click it, or press the button beside it, to open all it shows in one card.',
        '**The strip** under the price shows every reading since 2011 on a scale that never changes. The numbers inside it mark the highest and lowest reading between two halvings. Drag its top edge up to make it taller, or press the grip on that edge to expand it to nearly half the chart. Other indicator strips work the same way.',
        '**A disc** marks the day the reading entered *Value* or *Cycle risk*, and **a diamond** the day it entered *Deep value* or *Extreme risk*. That is the day it crossed into the zone, rarely the lowest or highest point. Its level extends as a solid line while that signal holds. Where it is dashed, the next move into the zone starts a new one. Point at a mark to see what followed, and how long the price had stayed past that level each time before.',
        '**The ruler** beside the price scale shows at which prices those zones begin today. Point at any price there, and the gauge and strip show what a close at that price would read.',
        '**Right of today** you can point at a price on any day up to two years ahead. The strip draws a path as if the price moved there in equal steps, and the ruler shifts to that day\'s zones. You can also point at a reading in the strip. The chart shows the price that would produce it that day. Press to pin the price and press [[Esc]] to clear it. On a touch screen, press and drag in the strip to the right of today. The price follows your finger.',
        '**The marks across the path** show where the reading would enter a different range. Pin the price, then point at a mark or tap it to see which range starts there, on which day and at what price.',
        '**The balance line** over the candles is the price at which the reading is ×1.',
        '**Its signals on your phone.** Each disc and each diamond marks a signal. On average, one or two appear each year. With **Plus**, you can get new ones on your phone by push notification or Telegram, even when the page is closed. “Messages with the page closed”, in the Live view\'s Guide, explains how to switch this on.',
      ] },
      { t: 'note', kind: 'warn', text: 'The rules for its signals were written in July 2026, with the whole history already in view. Marks before then are hollow, and only what comes after is a record. So far each great high has reached a lower reading than the one before it, so a high does not have to reach the risk zones at all. The Compass shows where a price stands, never where it goes next.' },
    ],
  },
  {
    id: 'macro-horizon', title: 'Horizon', book: 'macro', ...(horizonInPlus() ? {} : { members: true as const }),
    blocks: [
      { t: 'p', text: '**Horizon** shows how far Bitcoin\'s price could move over the next two years: a range opening to the right of today, updated after every daily close.' },
      { t: 'fig', id: 'macro-horizon', caption: 'An example: a hundred prices wander through a range, and 80 of them are inside, which is what it aims for.' },
      { t: 'list', items: [
        '**Two ranges**, one inside the other. Out of a hundred prices, the outer range aims to hold 80, and the inner one 50. The dotted line is the middle: as many end above it as below. It is not a target, and nothing in it says which way the price goes.',
        '**The window** in the bar, beside the Compass, shows the range as it stands today. Press it to draw the range on the chart. Right-click it, or press the button beside it, to open all details in one card. On a phone, it is also behind [[⋯]].',
        '**See two years ahead**, in the Horizon row at the top left of the chart, moves today to the left third so both years fit in view.',
        '**Point right of today**, and that row shows the two ranges for that day while a line through the fan marks where they lie. On a phone, it shows the one under your finger.',
        '**Its record stands on its edge**: after one month, three months, half a year, a year, 18 months and two years, it shows how many of 100 past prices ended inside, next to the number the range aims for. Where fewer ended inside, those ranges were too narrow.',
        '**Some days there is little to go on.** With *limited trust*, the range is paler and its edges are broken. With even less, only the inner range is shown, and with too little, no range is drawn. The row says so.',
        '**It is made for today only.** It is not drawn when the chart is cut at an earlier day, or measured against one of its lines. If no new range has arrived for two days, the last one stays and its row says *late*.',
      ] },
      { t: 'note', kind: 'warn', text: 'It is built from Bitcoin\'s earlier years, based on what followed days like today. The next two years can be unlike any of them. Read a range together with its record, never as a promise.' },
    ],
  },
  {
    id: 'macro-tools', title: 'The drawing toolbox', book: 'macro',
    blocks: [
      { t: 'p', text: '**Draw** ([[D]]) opens the tools down the left side, grouped by kind: lines, channels, pitchforks, Fibonacci, Gann, waves, patterns, cycles, forecasts, measures, volume, shapes and notes. Pointing at a tool previews it on the chart before you pick it, and the first button searches for one by any name it goes by. A tool that marks highs and lows can also be **placed for you** on those in view.' },
      { t: 'list', show: { 0: 'ruler' }, items: [
        '**The magnet** snaps your point to a nearby high, low or line, and a bigger turn pulls from further away. On monthly candles it still finds the exact day and shows it among its neighbours. It also catches prices where many coins last moved, your other drawings, and the angle where a line passes through a third turn. Hold [[Alt]] to place a point freely.',
        '**Measure** ([[Alt]] + [[M]]) acts as a ruler: from one point to another it shows how far, how long, how fast, and how often this coin has moved that far in as many days before.',
        '**A line of growth**: on this chart a straight line shows a steady rate of growth, so the same drawing curves on the Live view\'s dollar scale to stay accurate. In the magnet\'s settings, you can make new lines straight in dollars instead.',
        '**The card** for a selected drawing shows its numbers: how fast a line grows per year, how many days closed inside a channel, or how many coins last moved near a level.',
        'It also **counts** how often the price turned on the drawing after its last point, compared with how often it would on the same drawing placed elsewhere at random. When that is no better than chance, the card says so.',
        '**What this shows**, on the card, says what the tool is and where it comes from, in plain words.',
      ] },
      { t: 'note', kind: 'tip', text: '[[Ctrl]] + [[C]] copies a drawing as text, and [[Ctrl]] + [[V]] pastes it onto another chart. Press [[Alt]] with [[T]], [[H]], [[V]], [[F]], [[M]], [[B]] or [[N]] to pick a trend line, a level, a vertical line, Fibonacci, Measure, a box or a note.' },
    ],
  },
  {
    id: 'layouts', title: 'Make it yours', part: 'Your page',
    blocks: [
      { t: 'p', text: 'Every panel can be closed, moved and resized, and the whole arrangement can be saved under a name. None of it changes what the page shows, only where things stand.' },
      { t: 'list', items: [
        '**Close** a panel with the × on its title bar. A side column with nothing open leaves a small tab at the window\'s edge that opens it again; the **Panels** buttons in the toolbar do the same, and [[[]] and [[]]] hide or show the left and the right column.',
        '**Move** a panel by dragging its grip in the title bar. The flow column and the order book can stand on either side of the map, or one over the other; the panels under the map change places among themselves. The ⋯ menu on each panel offers the same moves from a keyboard or a touch screen.',
        '**Resize** with the splitters between panels. Double-click a splitter to give back the default size.',
        '**Layouts**, the first button in the map\'s corner (under Settings on a tablet), holds six ready-made arrangements (Default, Map only, Order book, Order flow, Positioning and Everything) and your own, each drawn as a small picture of its panels. A ready-made layout decides which panels are open and how big they are, and Order flow also switches the footprint on: your colours, timeframe and venues stay as they are.',
        '**Save** what is on the screen under a name and apply it from the same panel. A layout keeps the chart\'s settings too (the timeframe, the heatmap colours and every switch) unless you clear “With the chart’s settings”; each of your cards says *with settings* or *panels only*.',
        '**Undo** is offered for a few seconds after applying a layout, hiding a panel or deleting a layout, and puts back only what that did.',
      ] },
      { t: 'note', kind: 'tip', text: 'Layouts live in this browser. **Export** writes them to a file and **Import** reads it back, to use them in another browser. On a phone the panels are tabs, so there is nothing to arrange.' },
      { t: 'p', text: 'A layout does not include the coin, venues, theme, time zone or sounds. **My data** saves all of that (see the next section).' },
    ],
  },
  {
    id: 'my-data', title: 'My data: take it with you', book: 'both',
    blocks: [
      { t: 'p', text: 'What you make here is yours: your scripts, drawings, layouts, themes and favourite traders. They stay in this browser and nowhere else, so nobody can lock them away or charge you to get them back. Open **My data** from the last button in the Layouts panel, the last box of the toolbar in the Macro view, or Settings on a phone or tablet.', show: 'data' },
      { t: 'list', items: [
        '**Each kind on its own**: *Download* saves all your scripts (or drawings, layouts, themes or traders) to one file, and *Copy* puts them on your clipboard to paste into a note or message. A single script has its own **Export** button in the Scripts panel.',
        '**Download everything** saves all of those items and your settings in one file. The lamp beside it stays green while that copy is up to date, and shows what you have changed since.',
        '**Restore or import**: drop a file onto the panel, open one, or paste its text in any browser on any computer. The panel shows what is in the file and what is new here.',
        '**Add to existing data** leaves your items untouched: nothing you already have is added twice, and a different script, layout or theme with the same name is added alongside yours. **Replace everything** only appears for a full copy, and asks you to confirm twice.',
      ] },
      { t: 'note', kind: 'tip', text: 'A file saved by any earlier version of the page still opens in this one, and a sample of each is tested with every update to keep it that way. The files are plain text, so you can open them and read what is inside.' },
    ],
  },
  {
    id: 'maximize', title: 'Maximize a chart',
    blocks: [
      { t: 'p', text: '**Maximize** gives one chart the whole screen between the top bar and the status bar: the map itself, or one of the panels under it (Depth, Open interest, Delta, Long/Short, Funding, LT, Bar stats, Flow history or Scripts). The other panels, the flow column and the order book fold away, keep their places and sizes, and come back as they were.' },
      { t: 'list', items: [
        '**Double-click** the chart or the panel to maximize it, and again to bring the other panels back.',
        '**The four-corner button** does the same: on the title bar of each panel under the map, beside its ⋯ menu, and last among the map\'s corner buttons. It is lit while its chart is maximized, and the ⋯ menu offers the same.',
        '[[Z]] maximizes the chart under the pointer, or brings the other panels back.',
        'A maximized panel keeps the map\'s time labels along its bottom.',
        'Opening or closing a panel brings the others back, so that you see what you asked for. Maximize is not saved: a reload shows every panel.',
      ] },
      { t: 'note', kind: 'tip', text: 'On the map, a double-click on the price scale still recentres it, as [[R]] does. On a phone the panels are tabs and already fill the screen.' },
    ],
  },
  {
    id: 'venues', title: 'Exchanges, spot and perpetuals',
    blocks: [
      { t: 'p', text: 'By default the map combines eleven markets: the perpetual futures of Binance, Bybit, OKX, Bitget, Hyperliquid and Deribit, and the spot markets of Binance, Coinbase, Bybit, OKX and Bitget. The **Venues** button switches each of them on or off, and its **Choose…** picks which exchanges feed the page, MEXC included, once you press Apply. The choice is kept in your browser.' },
      { t: 'list', items: [
        '**Spot / Perp / Both** filters what the liquidity views draw.',
        'The **Venues** list has a switch for each exchange (the page calls them chips, and a phone shows them in Settings): off leaves its book out of the map, the order book and the flow column without stopping its feed. A dimmed one is hidden by the Spot / Perp filter: click it to show it. An exchange you chose that has no map gets a dashed tag that says why.',
        'The **Heatmap** selector shows a single exchange\'s own map instead of the combined one.',
        'The **market** selector chooses whose candles, footprint and open interest the chart uses.',
      ] },
      { t: 'p', text: 'Some exchanges refuse some countries. If one never connects while the others work, its chip becomes a dashed tag and a banner says it is **unavailable from your location**. A VPN set to another country may enable it; the rest keep working either way.' },
    ],
  },
  {
    id: 'coins', title: 'Coins',
    blocks: [
      { t: 'p', text: 'The **coin** button lists about 150 coins that trade on at least nine of the eleven default markets, the biggest first, with a search. Choosing one reloads the page for that coin, with new connections and recordings, so nothing of the last coin is carried over. The address remembers it (`?coin=ETH`), and so does this browser.' },
      { t: 'list', items: [
        '**Sizes follow the coin.** Every size setting (trade bubbles, liquidations, absorption, sounds, the Liquidity Tracker\'s filter) is set for Bitcoin and scaled to the coin by its trading volume, so one setting serves every coin.',
        '**Not every coin has recorded history.** The recorder keeps Bitcoin\'s books and what was traded on twenty more coins. The others start empty and record in your browser while the page is open (see “Where the map\'s history comes from”).',
        '**Liquidation levels** are Bitcoin only.',
        "**Stock indexes.** SP500 (the S&P 500) and XYZ100 (100 large US companies, close to the Nasdaq-100) are contracts trade[XYZ] runs on Hyperliquid. The page shows Hyperliquid's trades, open interest, funding and order book for them, and adds nothing from other exchanges. They trade around the clock: while US futures are closed, their price follows Hyperliquid's own order book.",
        "**Stock indexes, the order book.** Near the price the book of SP500 and XYZ100 has rows ten times finer than further out: $1 and $10, then $10 and $100. Hyperliquid sends 20 rows a side at one size, so the page reads two sizes and joins them, and every order counts once.",
        'A market that does not list the coin shows as such in the **Venues** picker and cannot be ticked.',
      ] },
    ],
  },
  {
    id: 'units', title: 'Dollars or coins',
    blocks: [
      { t: 'p', text: 'Every size on the page can be read in **dollars** or in the **coin** itself (BTC on Bitcoin). The button beside the clock (**Local** or **UTC**) says which one the page is in, and a click switches it; on a phone it is in Settings, under Appearance (**Units**). This browser remembers the choice.' },
      { t: 'list', items: [
        '**Each amount over its own price.** A level of the book is its dollars over its own price, an order over the price it filled at, a second of flow over that second\'s price, a liquidation over the price it was valued at. A total adds up those coins: a day\'s volume is the coins traded that day, not the day\'s dollars over today\'s price.',
        '**Where only a coarser price is known, that one is used**: a minute\'s last price for flow older than what the page holds second by second, a candle\'s price for sizes kept without prices (the Flow history\'s bands, the Liquidity Tracker), a bar\'s average price for the order sizes in Bar stats.',
        '**Bars and the map look the same.** Bars are laid out as before and the map\'s colours come from the coins at each price, so switching changes the numbers. Lines and bands drawn over time (the flow column, Delta, Depth, the Liquidity Tracker) are drawn in coins, and can bend a little differently where the price moved a lot.',
        '**What you set stays in dollars**: the smallest bubble, the Tape\'s sizes, the whale size, sounds and every other size setting, and what Highlights judges.',
      ] },
    ],
  },
  {
    id: 'phones', title: 'On a phone or tablet',
    blocks: [
      { t: 'p', text: 'The page is arranged for the screen it is on. On a phone held upright the top bar has two rows (the coin, its price with the change over 24 hours, and Settings above; timeframes and Recenter below), the map fills the width, one pane shows under it, and a **bar of tabs** picks the pane: the **Map** (the tab a phone first opens on), **Liq** (BTC only), the **Flow**, the **Book**, and **More**, which opens the others in two taps: open interest, depth, delta, long/short, the bar statistics and the **Tape**. One you switch on in Settings has a tab of its own. **Map** gives the chart the whole screen. Held on its side, the pane stands beside the map and the tabs become a rail. A large tablet held sideways (over 1,100 pixels wide) gets the desktop arrangement, with Layouts under Settings; a smaller one gets the phone\'s.' },
      { t: 'list', items: [
        '**Map**, on a phone held upright, shows the liquidation levels as lanes to the right of the newest candle, and the order book as one stripe beside the prices: the stronger its colour, the more rests there. Use the button under the legend to choose whose levels to show: Everyone, +PnL or −PnL. With **Plus**, you can view two or three groups side by side, each lane with its name, and the map opens with all three until you choose. The **Order book | Liquidations** switch at the bottom of the map changes the heatmap.',
        '**Liq** shows the liquidation levels as a ladder around the price, longs below and shorts above, with every choice as a button: whose levels (Everyone, +PnL or −PnL, or two or three groups side by side) and what they are (Liq, Stops, TP, and Liq | Stops side by side). Side by side, each column is a strip of its levels and their profile, everything that goes if price gets that far, on one dollar scale, so a small group reads small; its totals stand at its top and foot. Take profits are a dashed profile of their own. A finger reads any price in every column.',
        '**Book** draws its bars by distance: a row is measured against what is usual that far from the price, so a wall stands out when you zoom out too. The figures are the true sizes. Its settings also offer **By size**, one scale for every row.',
        'The **Tape**, under More, is every order as it arrives, newest on top: the flow column\'s Tape, made for a phone. The wave button in the top bar shows it as a chart instead: every trade since the page opened, each row a price, with what was sold at market on the left and bought on the right, the book resting either side, and the trail of the last seconds of market orders running left behind it. The lines button brings the list back.',
        'The **Flow** tab is the flow column made for a phone: the price drawn over the flow of all the exchanges (spot and perpetual each in a colour of its own, as the dots by S and P in its legend show), with a row for each exchange under it. The time you press over the chart holds for the whole tab: the lines, the order of the rows and each one\'s share of the volume. A finger along the chart scrubs it, a tap pins the moment, and two fingers apart or together step to a longer or a shorter span.',
        '**Settings** (the ⋯ button) is a bottom sheet. It opens with the settings of the tab on screen (Liq\'s levels, the Tape\'s rows, the Flow column\'s or the book\'s settings), then holds every control that does not fit the bar: the pane switches, the market and the venues, the alerts, the theme, **Keep screen on** (a sleeping screen stops the recording) and, under Tools, the switch between light and dark, Tour, Guide, Author and Install. The map\'s layers and the heatmap colours are there on the Map tab.',
        '**Hide the controls** (Settings, under Tools) folds the top bar away to give the chart the screen, and the strip\'s down-arrow brings it back. On a tablet and a desktop the small up-arrow on the bar does it.',
        'The map has no right click on a touch screen: tap the map to pin its crosshair, then tap the small box over it for the map\'s menu (cell details, an alert, and on a **TPO** block its split, merge and layout).',
      ] },
      { t: 'note', kind: 'tip', text: 'The gestures are listed under “Moving around”. Every button explains itself when held, and the ? beside a pane says what it is.' },
    ],
  },
  {
    id: 'speed', title: 'Speed and the frame-rate meter',
    blocks: [
      { t: 'p', text: 'The LED window at the left end of the status bar is the page\'s frame-rate meter (on a computer; a phone has no status bar). Its digits are the frames the page drew in the last second: green while that is close to your screen\'s rate (from 90 % of it), amber from 60 %, red below. The bar beside them lights up when a frame came late, more cells the later it came, and falls back on its own. The **GPU** lamp is green while the graphics card draws the map (WebGL2), red when the browser gives the page no WebGL2 (the map is then drawn on the processor, more slowly, and Live trades and the Glass look are off), and amber when WebGL2 is there but could not draw the map (the processor draws it then too).' },
      { t: 'p', text: 'Point at the meter for a sentence on how the page runs; press it for the details, what helps on your computer and **Copy for AI**: a report of what the page measured and of the steps below, written for an AI assistant to walk you through them (it names your browser and your graphics card).' },
      { t: 'list', items: [
        '**Graphics acceleration.** Chrome: Settings › System › Use graphics acceleration when available, then Relaunch. Edge: Settings › System and performance, the same switch, then Restart. Firefox: Settings › General › Performance: untick Use recommended performance settings, then tick Use hardware acceleration when available. Safari always uses it.',
        '**The browser\'s own report.** chrome://gpu (in Edge, edge://gpu) says under Graphics Feature Status whether WebGL2 is hardware accelerated, and under Problems Detected why not: an old or blocked driver, or a crash of the graphics process.',
        '**The graphics driver.** Update it from the card\'s maker (NVIDIA, AMD, Intel) or through Windows Update; on a Mac, the macOS updates carry it. Restart the browser afterwards.',
        '**Energy saving.** On battery, Chrome\'s Energy Saver (Settings › Performance) and the system\'s power mode can hold a page to 30 frames a second.',
        '**Your screen\'s rate.** Windows: Settings › System › Display › Advanced display › Choose a refresh rate; macOS: System Settings › Displays. With several screens, keep the page on the fastest one.',
        '**Other load.** Tabs and programs that draw (video, games, other charts) share the graphics card, and the browser\'s Task Manager (Shift+Esc in Chrome and Edge on Windows and Linux) shows what uses it. Extensions that read every page can slow drawing too.',
        '**The page itself.** Waves, the glass look, draws the panels on every frame; each open panel draws as the market moves; a larger window means more pixels to draw.',
      ] },
      { t: 'note', kind: 'tip', text: 'A short amber or red blink when you change the theme or open several panels at once is the page building its pictures, not a slow computer: the meter judges the page by the last minute before it suggests anything.' },
    ],
  },
  {
    id: 'tools', title: 'Tools, themes and keys',
    blocks: [
      { t: 'p', text: '**Guide** opens this window, and its first button, **Take the tour**, replays the one-minute tour of the page; **Author** says who made the page and where the code is, and **Plus** what the paid part adds. They sit together at the top right of the toolbar, and in Settings on a phone, where the Tour has a button of its own.' },
      { t: 'p', text: '**Search** this guide with the box at its top. It finds sections as you type, forgives a typo, and takes you to the paragraph. Press [[/]] to reach the box.' },
      { t: 'p', text: '**Screenshot** (or [[S]]) freezes the page under a dim layer that says “Select an area”. Drag a region, or click or tap a pane to take all of it (the top bar takes the whole page). Draw on it with the pen, line, arrow, rectangle, highlighter or text, and hide anything private with **pixelate** or **blur**. **Copy** puts the picture on the clipboard; the arrow beside it saves a PNG, and on a tablet the share arrow opens the tablet\'s own share sheet. A phone takes its own screenshots: the tool is not in its Settings.' },
      { t: 'p', text: 'The picture is saved with at least two pixels to each pixel of the page (more on a sharper screen), so it stays crisp. **GIF** records the same area for 1 to 15 seconds instead.' },
      { t: 'p', text: 'The **theme** menu (in the status bar; in Settings on a phone) has more than twenty themes, light and dark: hover one to preview it everywhere, click or tap to keep it. Its last row, **Make your own…**, copies the theme on the screen into one of your own: change any of its sixteen colours and its shape, and the whole page follows as you pick. Words are kept readable whatever you choose, and the panel says which colours will be hard to see. **Export** writes a theme to a file that holds colours only, so a theme someone shares is safe to **Import**.' },
      { t: 'p', text: '**Install** appears when your browser can install this page as an app; an iPhone or iPad has no prompt: choose Share, then Add to Home Screen.' },
      { t: 'p', text: 'The browser tab shows the price too: its title starts with the chart market\'s price and an arrow for the way the candle under way is going, and its icon draws that candle, so a pinned tab still tells you where the price is going. The clock button in the status bar (it reads Local or UTC) switches the page\'s times between your computer\'s time and UTC, and the **Language** button beside it switches the page and this guide between its twelve languages.' },
      { t: 'keys', rows: [
        ['[[S]]', 'Screenshot'],
        ['[[G]]', 'Go to a date and time'],
        ['[[X]]', 'Range: the next drag selects ([[Esc]] cancels)'],
        ['[[D]]', 'Drawing tools'],
        ['[[F]] [[T]] [[L]] [[Q]] [[A]] [[P]] [[K]] [[V]] [[H]]', 'Switch Footprint, Trades, Liquidations, Liquidation levels, Absorption, Volume profile, Key levels, VWAP and Highlights on or off'],
        ['[[?]]', 'All keys'],
        ['[[[]], [[]]]', 'Hide or show the left and the right column'],
        ['[[Esc]]', 'Close a panel, the guide or the screenshot tool'],
      ] },
      { t: 'p', text: 'These are the keys the page comes with. To change one, open **Keys** in the status bar (or press [[?]]), click the key and press another. The same list can give a key to what has none, such as a panel\'s switch.' },
    ],
  },
  {
    id: 'run-locally', title: 'Run locally: a copy on your computer',
    blocks: [
      { t: 'p', text: '**Run locally**, the first button at the right end of the status bar on a computer, sets up your own copy of this page with a recorder that keeps a rolling week of Bitcoin\'s order books, trades and flow, from up to 29 venues (this website keeps the last day in full detail, from 12). It records while the computer is awake and online, whether the page is open or not. Other coins work as they do here: the page reads the exchanges itself, in your browser.' },
      { t: 'p', text: 'Its panel shows a prompt for an AI assistant. Press **Copy for AI** and paste it into one that can run commands on your computer: it checks what you have, asks before it installs anything, sets the copy up from the code on GitHub, starts it in a window you can see and tells you where to open it. Pasted into an AI chat that cannot run commands, the same prompt has the assistant guide you one command at a time. The panel shows the whole prompt: read it before you paste it. **By hand** lists the same commands, each with its own copy button.' },
      { t: 'list', items: [
        '**It starts empty** and fills in as it records; this website also draws older Bitcoin books from its archive. A week of history takes about 2 GB.',
        '**Keep its window open**: closing it stops the recording. To start it again, run `npm run live` in its folder; to stop it, press [[Ctrl]] + [[C]] in its window.',
        '**Your layouts stay in this browser**, tied to this web address. Under **Bring your layouts**, download everything here, then add the file to your local copy (Layouts › My data…).',
        '**To update it**, give your assistant the prompt again, or open **Run locally** on your copy: its panel, **Your local copy**, has the commands.',
      ] },
    ],
  },
  {
    id: 'connect-ai', title: 'Connect AI: your AI app reads the recording',
    blocks: [
      { t: 'p', text: '**Connect AI**, beside Run locally in the status bar on a computer, lets an AI app on your computer, such as Claude Code, Codex or Gemini CLI, read what your copy of this page records and answer your questions about the market: what it recorded and since when, the market now, series over the last week, and the largest liquidations and market orders.' },
      { t: 'p', text: 'It works with your own copy (see “Run locally”): its recorder has a door for AI apps, an MCP server, on your computer. This website runs inside a browser tab, which the apps on your computer cannot reach, so here the panel leads to **Run locally**, whose setup prompt ends by offering to connect your AI.' },
      { t: 'p', text: 'On your copy, the panel shows the door\'s address and a prompt. Press **Copy for AI** and paste it into an AI app on the same computer that can add MCP servers: it checks that the recorder runs, adds the door for your user and tells you when to start a new session, since most apps load a new server only then. **By hand** has the line for each app.' },
      { t: 'list', items: [
        "**XYZ100 and SP500 too.** Your AI can ask the same questions about these two stock-index contracts. Your computer does not record them: the answers are read from this site's recording of about the last two days, and the price and the order book from Hyperliquid at that moment. Hyperliquid publishes no liquidations, so there are none. No membership is needed.",
        '**It changes nothing.** Nothing an app asks changes the recorder, the page or your settings, and the door answers only programs on this computer.',
        '**Keep the recorder running**: the app reads it while its window is open. An app in WSL, a container or a virtual machine does not reach a recorder that runs outside it.',
        '**No door?** A recorder started before its last update has none: stop it with [[Ctrl]] + [[C]] in its window and start it again with `npm run live`.',
        '**With a membership**, log in with the **Plus** button on your copy and switch on **Let my AI use my membership** in this panel. Your AI can then read the history of the liquidation levels, the trader groups, the PnL positions and Bitcoin\'s older trades; in Pro, it can also download the data files into one folder on your computer. Your login stays in your browser, and access ends when you switch it off, or at most a day after the page was last open.',
      ] },
    ],
  },
  {
    // Plus through Patreon (the tiers, `PLUS_TIERS`, launched 2026-12): what it costs, what it adds, what stays free, and how to log in.
    id: 'plus', title: 'Plus',
    blocks: [
      { t: 'p', text: '**Plus** is the paid part of the page: $10 a month through Patreon, and included in Pro. It pays for the servers that record and serve the levels. It adds six things: the whole history, trader groups side by side, trade history on the chart, PnL positions, Compass signals on your phone, and self-healing local history.' },
      { t: 'p', text: '**What stays free.** The map and all its tools are free, and so is the Compass in the Macro view. You can see live liquidation levels, stops and take profits. You can put liquidation levels beside stops and view any trader group on its own. The free levels history covers today and the previous seven days, counted in UTC. The free BTC trade history covers the last 24 hours.' },
      { t: 'p', text: '**The whole history.** At each BTC price, the levels show the dollars of positions that would be forced to close there: shorts above the price, in the buy colour, and longs below it, in the sell colour. The site saves a snapshot about every half hour. With Plus you can go back to the first one, on October 28, 2026. Views wider than 120 days show the levels in four-hour steps.' },
      { t: 'fig', id: 'plus-history', caption: 'The whole history, back to October 28, 2026.' },
      { t: 'p', text: '**Trader groups side by side.** Beside the chart, the liquidation column draws the levels as bars, for Everyone, +PnL (traders in profit) or −PnL (everyone else). Each group is free on its own. With Plus, two or all three stand next to each other. On a phone, open the **Liq** tab.' },
      { t: 'fig', id: 'plus-groups', caption: 'The three columns share one dollar scale.' },
      { t: 'p', text: '**Trade history on the chart.** The site records BTC trades from eleven markets. The last 24 hours are free, and Plus goes back to November 2026: the footprint inside each candle, volume and delta below, bubbles for large trades and diamonds for liquidations.' },
      { t: 'fig', id: 'plus-trades', caption: 'Plus extends BTC trade history back to November 2026.' },
      { t: 'p', text: 'Older days also have the bar statistics and the flow. Their bubbles are each hour\'s largest trades, and a trade size of your own in the bar statistics is read from the nearest recorded one, marked ≈.' },
      { t: 'p', text: '**PnL positions.** Each dot is one BTC position on Hyperliquid, at the time it was first seen open and at its average entry price. The next chapter shows how to read it.' },
      { t: 'p', text: '**Compass signals on your phone.** The Compass itself is free, in the Macro view. With Plus, you can get its signals on your phone by push notification or Telegram, even when the page is closed. When the daily close triggers a signal, a message goes out shortly afterwards. This happens once or twice a year on average. “Messages with the page closed” explains how to switch them on.' },
      { t: 'p', text: '**Self-healing local history.** When you run your own local copy (see “Run locally”), shutting down or sleeping your computer stops its recorder and leaves a gap in the heatmap and flat lines in CVD. With Plus, your local recorder automatically pulls missed BTC hours from the last 48 hours and writes them straight into its local database: heatmap depth, Liquidity Tracker, CVD flow, footprint, large trades and liquidations.' },
      { t: 'fig', id: 'plus-heal', caption: 'Downtime gaps in a local copy fill themselves into your local database, up to 48 hours back.' },
      { t: 'p', text: 'Because missed minutes are stored locally, reloading the page is instant and **Connect AI** queries read a continuous history. You can switch self-healing on or off from the **Plus** button on your local copy. Bulk historical downloads stay in Pro.' },
      { t: 'p', text: '**Getting Plus.** Join on Patreon from the **Plus** button or the Plus page, then log in with Patreon there. Log in once in each browser you use. This site\'s Plus server receives your Patreon account id and checks it against its list of paying members.' },
      { t: 'p', text: 'Payments are Patreon\'s. A refund is asked for in Patreon\'s **Billing History**, where the creator reviews it.' },
    ],
  },
  {
    // The PnL positions (positions/), under the tiers only (`tiers`): a page without them shows, searches and counts none of this section.
    id: 'positions', title: 'PnL positions', tiers: true,
    blocks: [
      { t: 'p', text: '**PnL positions** show the BTC positions of traders in profit or at a loss, where they were opened and what became of them. The Chart deck\'s **PnL positions** button switches them on. On a phone the button is in Settings: tap a circle for its box, and the box for the trader\'s card. On a computer they also have a pane under the chart, which can be closed on its own: the positions stay.' },
      { t: 'p', text: 'Each dot is one position:' },
      { t: 'keys', rows: [
        ['Left to right', 'the recorded opening minute: when the position was first seen open'],
        ['Up and down', 'the price it was opened at'],
        ['Size', 'its value'],
        ['Colour', 'longs in the buy colour, shorts in the sell colour'],
        ['Faint', 'closed since'],
      ] },
      { t: 'p', text: '**What became of a position.** Point at a circle, and a line follows its position from where it was opened, along the entry price. Where the trader added, the line steps to the new average entry. It ends in a **cross** where the position closed, or in an **open ring** at the price now while it is still open. How far up or down the last stretch goes is what the price has moved for it or against it.' },
      { t: 'fig', id: 'positions-life', caption: 'A position of 1 BTC opened at 50,000. With 1 BTC added at 46,000 its line steps down to the average, 48,000, and where it closed, at 49,000, stands a cross.' },
      { t: 'p', text: 'The box beside it says the rest: for an open position what it stands at now, how long it has been open (and whether that is longer than most positions last), its average entry and how its size changed; for a closed one how far the price had gone for it or against it, how long it was held and between which two checks it closed. Closing part of a position moves no entry, so the line does not show it; the size does.' },
      { t: 'p', text: '**Which positions are shown.** All that were seen open at one of the checks, which come about every half hour: bright while still open, faint once closed. One opened and closed between two checks is seen only if it came from a large market order. Days whose history was not recorded show only the positions still open when the day ended, each at its average entry price, so some of those stand away from the candles.' },
      { t: 'p', text: 'Circles often stand in columns: all the positions first seen in one check share its time. Where many traders got in at the same price, faint circles build up into a bright cloud.' },
      { t: 'p', text: '**Trades that just happened.** The bubble of a large market order on Hyperliquid says who traded within seconds of the trade: whether it opened, added to, reduced or closed a position, and which group the trader is in. A **ring** around a bubble marks a position opened there and still open. Until the next check finds the position, the box says what the trade did; from then on it is the position\'s own. Where several traders share one transaction, the bubble says how many, and not what each of them did.' },
      { t: 'p', text: '**Too many dots?** Set **Size** in the pane\'s header to show only positions of that value and larger. **Select** then sums up those alone; the pane\'s bars still count every position.' },
      { t: 'fig', id: 'positions-size', caption: 'The same positions with Size at any, $100K and $1M.' },
      { t: 'p', text: '**The pane under the chart** counts the positions in each 6-hour block: longs up, shorts down. The outline counts the positions first seen open in the block. The fill counts those still open when the day ended, or at the latest snapshot for today. A fill well short of its outline means many of those positions were closed again.' },
      { t: 'p', text: '**The side that leads stands out.** In each block, the side with more positions still open is drawn stronger and the other paler, the more so the more it leads, up to a lead of 2 to 1. Where the two are about even, both are drawn alike.' },
      { t: 'p', text: '**Count and value.** Under the pane\'s table the first line names the side with more positions still open, the second the side whose positions are worth more, both at the same snapshot. They can disagree: a few large positions can outweigh many small ones. The bars follow the count.' },
      { t: 'fig', id: 'positions-pane', caption: 'Outlines stay dashed and fills pale until the day ends; then outlines turn solid and fills full strength. Hovering a block lights its dots.' },
      { t: 'p', text: 'Hover a block in the pane to light its dots, or click to pin it; the arrow keys then step through the blocks, and [[Esc]] lets go. In the pane\'s table, **Held** is the share of the block\'s positions that stayed open; point at **Longs** or **Shorts** to light that side alone.' },
      { t: 'p', text: '**Table, Sizes and Usual**, over the pane\'s table, choose what it says of the block. **Sizes** counts its positions still open by value, longs and shorts apart, with a strip of how the value splits between them and each size\'s share of the block\'s value; point at a size to light those positions on the chart. **Usual** sets the block\'s count against the same 6-hour block of the 28 days before: the days\' median beside it, and a line from their lowest to their highest with the middle half shaded, the median a tick and this block a dot; where one day lies far out, the line goes on dotted to it, so the rest keeps its room. The time of day matters, since every block is counted at the day\'s snapshot. Today\'s count can still grow until two hours after its block ends: until then its column reads Seen so far and its dot is hollow. On a past day a taller pane also sets Held, the share still open, against the days before.' },
      { t: 'p', text: '**To sum up a stretch,** press **Select** and drag over the chart or the pane. A panel compares its longs and shorts, by number and by value, and lights the largest positions on the chart.' },
      { t: 'p', text: '**Every line at once.** A box dragged over the chart with **Select** draws the line of every position first seen in it, as pointing at one circle does: up to 15 in full, more as thin lines along their entries, stronger where more money sits, and the largest in full over them. A cross marks where each closed, and one ring at the price now stands for those still open. The panel counts those still open and those under water, those that closed in their favour, and how long they were held. Point at a line to see that position alone.' },
      { t: 'p', text: '**Whose positions.** The list in the pane\'s header chooses them: **+PnL** traders (in profit on Hyperliquid), **−PnL** traders (at a loss), **Everyone**, or one group by all-time profit or by account size. The bars, the table and the dots on the chart all follow it. A position keeps the group its trader was in when it was first seen. If that group was not known then, the position appears under Everyone only. Days from before the eight groups were recorded are hatched while one of them is chosen.' },
      { t: 'p', text: '**Combining groups.** Press **+** beside the list to show two or three groups of the same list together. Their counts add up in the bars and the table, and all their positions are on the chart. A group by all-time profit never joins one by account size: every trader is in one of each, so they would be counted twice. Choosing a group in the list shows it alone again.' },
      { t: 'p', text: '**Groups** in the pane\'s header shows what each group of traders bought or sold on balance in the last 24 hours, grouped by their profit or by the size of their account. Where it stands out, it says how many times the group\'s usual day (over its last 28 days) that is. Only real changes of position count, so a price move alone never looks like buying or selling. Select a drop or a rise with Range, and its panel also says which groups closed their longs or shorts in it.' },
      { t: 'p', text: 'Groups are named by their amounts, such as Made $1M+. A checkbox at the foot of **Groups** shows nicknames such as Money Printer instead. We recommend the amounts: a flattering name makes a group look cleverer than it is.' },
      { t: 'p', text: '**Market orders** in the pane\'s header switches to what each group of traders bought and sold at market, minute by minute. The next chapter shows how to read it.' },
      { t: 'note', text: 'The positions come from HyperTracker\'s snapshots of Hyperliquid, for BTC only: every dot and count is as of the recorded snapshots. They show past entries, not where price will go. The layer is part of Plus.' },
    ],
  },
  {
    // The trader card (positions/trader/card.ts): a click on a followed position's circle, under the tiers only, as the positions' chapter.
    id: 'trader-card', title: 'The trader behind a position', tiers: true,
    blocks: [
      { t: 'p', text: '**The trader card** says who holds a position and what else they hold. Click a circle of **PnL positions** on the chart and a window opens beside it: the trader\'s address (press **Copy** for the whole of it), the position clicked, and what Hyperliquid says of the account. Click the same circle again, press **×** or [[Esc]] to close it. The circles of this trader are ringed on the chart while it is open, the selected one more strongly.' },
      { t: 'p', text: '**The account.** Its all-time profit on Hyperliquid\'s perpetuals, over every coin and not BTC alone, its equity now, and its profit curve over all time, the month or the week. Small marks under the curve show where its BTC positions on the chart were first seen. The line under it says which way the account leans now: its longs less its shorts, over every coin.' },
      { t: 'p', text: '**BTC record** lists the trader\'s positions that our record followed, newest first, the one clicked selected. A closed position\'s profit carries **≈**: it closed between two checks, so its exact price is not known. **Why ≈?** draws the price between those two checks and says the range its profit lies in. **Show on map** moves the chart to the position. Positions held for less than about an hour can be missing.' },
      { t: 'p', text: '**Open now** lists what Hyperliquid says the account holds right now on every coin: size, leverage, unrealised profit, entry and liquidation price. **Refresh** asks again.' },
      { t: 'p', text: '**Only this trader** dims every other position on the chart, so the trader\'s own stand out.' },
      { t: 'p', text: '**Favourite traders.** Press the **Favourite** star on a trader\'s card to mark their positions on the chart with a star even after the card is closed: filled while open, an outline once closed. Your list lives in the **PnL positions** settings, where clicking an address opens that trader\'s card; **Copy list** and **Paste list** move the list to another browser. The list holds at most 30 addresses and is kept in this browser only. Only positions first seen since the trader card began (18 December 2026) carry an address, so older circles have no star.' },
      { t: 'note', text: 'The card adds up no profit and gives no win rate: each closed position\'s profit is an estimate, and the record holds only the positions our checks saw. Positions first seen before the card began, and some others, have no address recorded.' },
    ],
  },
  {
    // Market orders, the Positions pane's second view (live-lanes.ts), under the tiers only, as the positions' chapter.
    id: 'market-orders', title: 'Market orders by trader group', tiers: true,
    blocks: [
      { t: 'p', text: '**Market orders**, the second view of the PnL positions pane, shows what each group of traders bought and sold at market on Hyperliquid BTC, recorded minute by minute from every trade. Where the recording begins, the pane says since when.' },
      { t: 'p', text: 'Each bar is what the group bought less what it sold in that stretch: **up in the buy colour** where it bought more, **down in the sell colour** where it sold more. A group that bought $20K and sold $80K in a bar counts as $60K sold.' },
      { t: 'fig', id: 'market-orders', caption: 'Buying cancels as much selling: the bar is the net, up in the buy colour or down in the sell colour.' },
      { t: 'p', text: 'There are four lanes on one dollar scale, so a small group stays small: **+PnL** (traders in profit), **−PnL** (traders at a loss), **Everyone**, and under a line **Unlabelled**, the takers HyperTracker had not put in a group. +PnL, −PnL and Unlabelled add up to Everyone.' },
      { t: 'p', text: 'The bars are as fine as the zoom allows, from one minute to a day, whatever the chart\'s candles. Zoom in for minutes, out for hours and days.' },
      { t: 'keys', rows: [
        ['Hatched', 'not recorded; faintly hatched: recorded in part'],
        ['Dashed', 'the bar still under way, or the first one recorded'],
        ['A tick on the line', 'as much bought as sold'],
      ] },
      { t: 'p', text: '**The newest minutes.** While the view reaches now, each lane ends with one figure: its net over the window the menu in the header chooses, the last 5, 15, 30 or 60 minutes with the minute under way. ≈ marks a window recorded in part. They are as new as the server\'s latest file, whose time is given beside the menu; Delayed says that file has not moved on for a minute.' },
      { t: 'p', text: 'Press a lane\'s name to show it alone; press it again, or [[Esc]], to show them all. The eye beside the name switches the lane off in place.' },
      { t: 'p', text: '**The eight groups.** The two buttons beside **All 8** choose which eight groups the table lists: by all-time profit or by account size. **All 8** draws each of them in a lane of its own, on the same scale. With it off, a group by profit is part of +PnL or −PnL, and one by account size is part of Everyone: point at its row and that lane is framed.' },
      { t: 'p', text: '**Unusual bars.** A bar much larger than its lane\'s bars before it has an outline and a dot past its tip, and the table says how unusual it is. Highlights decides it, as on every pane: a lane is judged once its whole baseline, Highlights\' length of bars at that bar size, has been recorded.' },
      { t: 'p', text: '**Groups in the lanes.** A tag after a lane\'s name, such as **▲ 2.4× · 24 h vs 28 d**, says that Groups found that group bought (▲) or sold (▼) 2.4 times its usual over the last 24 hours. Its usual is the median of the 28 days before. Under the four lanes, the group that stands out most is named on the lane it belongs to. It counts position changes between snapshots, not the market orders the bars draw. Press the tag to open **Groups** on that group.' },
      { t: 'p', text: '**Point at a bar** for each lane\'s net in it and, for the lane under the pointer, what was bought and sold and how much of it opened or closed positions. The table on the pane gives every group of the split for that bar, or the newest; point at a row to frame its lane. **Select** a stretch to add up the whole bars in it.' },
      { t: 'p', text: '**Lock a group, pin a bar.** Click a group\'s row in the table to lock it: the row stays lit and the group\'s own bars are drawn on its lane, over the lane\'s bars made faint (under **All 8**, its own lane), while the other lanes step back. The lines under the table then follow that group at every bar you point at: its net, its share of everyone\'s buys and sells, and what it opened or closed. Click a bar to pin it: the table keeps reading that bar wherever the pointer goes, the other bars dim, and the arrow keys step it. Click again to let go; [[Esc]] lets go of the bar first, then the group. On the chart the bar\'s time stays shaded and the positions first seen around it stay lit.' },
      { t: 'p', text: '**On the chart.** Point at a group (its lane, its name or its line in the table), and its position circles light up on the chart while everything else fades. They are the positions it opened, at their entry price, faint where closed since; the bars are what it bought and sold, closing included. Click **one bar**, and only the group\'s positions first seen around that bar stay bright. New positions are looked for about twice an hour, so they can stand a little to the right of the bar. Which group a position is in, by **all-time profit** or by **account size**, is as it was when the position was first seen. **Unlabelled** traders were in no group, so they have no circles.' },
      { t: 'p', text: 'With **Table** on, the table says the bar and no card opens over the pane.' },
      { t: 'note', text: 'A trader\'s group comes from HyperTracker\'s snapshot, whose time the card gives, so a trader who changes group counts in the new one from the next snapshot. Opened and closed are estimates; what could not be told apart is said. It shows what was traded, not where price will go.' },
    ],
  },
  {
    // Skiron (inner/skiron.ts): its button and the block of the next hour, for the members whose page has them.
    id: 'skiron', title: 'Where liquidations would land', members: true,
    blocks: [
      { t: 'p', text: '**Skiron** maps the next 60 minutes for Bitcoin, showing at which prices forced trades (liquidations) would land, **if any happen**. When a leveraged position runs out of margin, the exchange closes it at market: closing a long position is **forced selling**, and closing a short is **forced buying**. A new map arrives every minute.' },
      { t: 'p', text: '**The next hour** sits in a narrow block to the right of the newest candle, over any heatmap. Each bar covers a quarter of a per cent in price (steps are joined when zoomed out), and its length shows the share of forced trades that would land there. Forced buying sits next to the price axis, and forced selling to its left, in the theme\'s buy and sell colours. The figure at the top is forced buying\'s share of the total, and the one at the bottom is forced selling\'s: together they add up to 100 %.' },
      { t: 'fig', id: 'skiron', caption: 'Made-up hours. In the first, the price falls and positions are closed where the bars were long. In the second, none are closed and the map simply expires.' },
      { t: 'p', text: '**Reading it.** Look for a price where a bar stands out, and check which side it is on. A move to that price would close positions by force, and those forced trades push in the same direction as the move that set them off. Whether the price actually goes there is another question, and the map leaves it open.' },
      { t: 'p', text: 'Point at a bar to see its price range, each side\'s share there and how long the map holds. The **Skiron** button in the Plus deck shows or hides the block. The line in the map\'s legend shows which side has the larger share. In **Replay**, the block shows the map saved for the hour you are in: play on to see where the liquidations landed.' },
      { t: 'keys', rows: [
        ['Pale bars', 'the newest map is more than 3 minutes old, and disappears when its hour is over'],
      ] },
      { t: 'note', text: 'The map never says whether liquidations happen, how large they would be, or where the price goes. In many hours few or none happen. It shows where forced trades could land, and it is not advice.' },
    ],
  },
  {
    id: 'limits', title: 'Good to know',
    blocks: [
      { t: 'list', items: [
        '**This is not advice**, and it places no orders. It is a way to look at what the order books are doing.',
        '**Nothing here is tested as a signal.** Divergences, NL/NS, rejected buying, absorption and the liquidation levels describe what happened or where forced orders could start. None has been shown to predict what comes next.',
        '**The map is not the whole market.** It shows the exchanges you switched on, and hidden or split orders are not visible.',
        '**A fresh page is shallow far from the price.** The far side fills in over some minutes.',
        '**A phone only records while the page is open and awake.** When you come back, it loads what it missed while the screen slept; **Keep screen on** in Settings keeps it awake. With all eleven markets, the page uses about 200 to 300 MB an hour: on a mobile connection, switch some off in **Venues**.',
        '**Recordings stay in your browser**, and clearing the site\'s data erases them. The page talks to the exchanges and, only to read, to this site\'s history and levels services. With Plus, your browser also sends this site\'s Plus server a one-time claim when you log in, its key to renew its pass, and its pass to read Plus files. If you switch on messages for when the page is closed, it also tells that server where to send them.',
        '**A tab keeps the version it was opened with.** The site is updated often. When a newer version is out, the page says so, in the bottom bar on a computer and under the top bar on a phone, with a **Reload** button. It never reloads by itself, since a reload starts the live trades over; ✕ puts the notice away for a day.',
        '**If something looks wrong**: check the connection status (the dot at the left of the bottom bar, at the top right on a phone), try Recenter, and if hovering shows nothing, check Mirror in the order book\'s Cues panel.',
      ] },
    ],
  },
];
joinRtbGuideSections(SECTIONS); // RTB: our sections join upstream's right after the footprint section

/**
 * The sections the guide shows, lists, searches and counts: all of them under the tiers, else those not marked `tiers` (so a page without the
 * tiers shows the guide it showed before them). Every reader of the page goes through here; the translation tools read `SECTIONS` whole.
 */
/** The caption the guide gives a figure, for the figure shown outside it (a help topic's picture). */
export const figureCaption = (id: FigureId): string => {
  for (const section of SECTIONS) for (const block of section.blocks) if (block.t === 'fig' && block.id === id) return block.caption;
  return '';
};
export const sectionsShown = (tiers: boolean, members = tiers && mayDownload()): readonly Section[] => SECTIONS.filter(s => (tiers || !s.tiers) && (members || !s.members));
/** The sections of one view's guide, in their order. */
export const sectionsOf = (book: Book, tiers: boolean, members = tiers && mayDownload()): readonly Section[] => sectionsShown(tiers, members).filter(s => (s.book ?? 'live') === book || s.book === 'both');
/** The view whose guide a section stands in; one that stands in both is read in the one that is open. */
export const bookOf = (id: string, open: Book = 'live'): Book => { const b = SECTIONS.find(s => s.id === id)?.book ?? 'live'; return b === 'both' ? open : b; };

/** Words of readable text in a section (a figure counts as its caption). */
export function wordsIn(section: Section): number {
  const strip = (text: string): string => text.replace(/\*\*|\[\[|\]\]|`|\*/g, ' ');
  const count = (text: string): number => strip(text).split(/\s+/).filter(Boolean).length;
  let n = count(section.title);
  for (const block of section.blocks) {
    if (block.t === 'p' || block.t === 'note') n += count(block.text);
    else if (block.t === 'list') n += block.items.reduce((sum, item) => sum + count(item), 0);
    else if (block.t === 'fig') n += count(block.caption);
    else n += block.rows.reduce((sum, [keys, does]) => sum + count(keys) + count(does), 0);
  }
  return n;
}

/** About how long the whole guide takes: reading at 220 words a minute, plus a quarter of a minute to watch each figure. */
export function readingMinutes(sections: readonly Section[] = SECTIONS): number {
  const words = sections.reduce((sum, s) => sum + wordsIn(s), 0), figures = sections.reduce((sum, s) => sum + s.blocks.filter(b => b.t === 'fig').length, 0);
  return Math.round(words / 220 + figures * 0.25);
}
