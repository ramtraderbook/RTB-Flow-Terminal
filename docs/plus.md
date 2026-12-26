# Plus

Plus is the page's paid part (2026-11): it pays for the servers behind the page and opens what they store. The page stays free and open
source; nothing that the browser works out from the exchanges' public feeds is ever behind it, and only what the site's own servers
store or buy can be (a copy of the code cannot remove a lock the server keeps).

## What is Plus today

Since the launch of the tiers (`PLUS_TIERS`, below) Plus is $10 a month through Patreon, and included in Pro, the $100 tier
(`config.ts` `PATREON`). The levels service's `Gate::Tiers` decides what a pass of level 10 opens; the page knows the rule to say it.

| What | Who |
| --- | --- |
| The live liquidation levels, every group on its own (Everyone, +PnL, −PnL), stops and take profits, Liquidations \| Stops (the stripe, the column, the phone's Liq tab) | free |
| The levels' history in the Depth pane, today and the 7 UTC days before it, every family (liquidations, groups, stops and take profits) | free |
| Hyperliquid's lines in the Long/Short pane | free |
| Trader groups side by side: Everyone \| +PnL, +PnL \| −PnL, all three (the comparison lock, `liq-view.ts` `compareLocked`) | Plus |
| The BTC liquidation-level history before the free days (today and the 7 UTC days before), and the four-hour rollups a view wider than 120 days reads (`/v1/plus/btc/*-4h.json`) | Plus |
| The PnL positions, on a computer (the Chart deck's "PnL positions"): a dot per BTC position still open at its day's closing snapshot, at average entry price and recorded opening minute, and a pane of the new positions per 6 hours; the +PnL traders' by default, the −PnL traders' and everyone's too (the levels service's `/v1/plus/btc/positions*` routes) | Plus |
| The trade history on the chart: BTC's footprint, Bar stats, flow and delta, Flow history, volume, large trades and liquidations from before what the page holds itself, back to early November 2026 (`src/app/archive/`; the history recorder's files behind secret links, `/v1/data/btc/latest.json`) | Plus |
| The Compass, in the Macro view: how far Bitcoin's price stands from a balance of its own, for every day since 2011, in seven zones (`/v1/plus/btc/compass-open.json`, read without a pass) | free since 2026-12-25 |
| The Compass's four signals as messages while the page is closed, by web push, by Telegram, or both (`src/app/away/`, below) | Plus |
| Horizon, in the Macro view: the range Bitcoin's price could move in over the next two years, made anew after every daily close, with its record (`/v1/plus/btc/horizon.json`) | Pro |
| Skiron (where liquidations would land in the next hour), Argus's anomalies in a strip of lights and its warnings, on the page and on your phone, the recorded data to download | Pro |

Before the launch (Plus free, 2026-11-24 to the launch) everything above was open to everyone, except the PnL positions, which came with
the tiers.

## What the levels show (one choice for the page)

`LiqLevelSettings` (`src/app/liq-url.ts`, saved) holds three switches, `liq`, `stops` and `takes` (at least one on), and `group` (`all`,
`profitable`), the group of every kind. A save in the older form (`kind`: `liq`, `stops`, `both`, with `takes`) reads as those switches; a
switch present but not a boolean, or anything else, reads as the free view, and any other `group` value as `all`. The free view is
liquidations of all traders without take profits; anything else is Plus. Without Plus the page draws the free view and keeps the choice,
which comes back with Plus (`effectiveView` in `src/app/liq-view.ts`).

- **Where it is chosen**: the Levels control (`src/app/levels-control.ts`), one component in three places: a popover under the button at
  the top of the map's liquidation column (the button names what the curve adds up), a bottom sheet on a phone (under 768 px; the
  phone's Liq tab has the same choices as buttons of its own), and the Liq levels panel; the Depth pane's Source offers Order book or Levels, with a button that opens the
  same control. Three switches (one always stays on), then the column choices (the column builder, 2026-12-03): Liquidations and stops
  (added up, or side by side), Traders (a member turns several groups on, each a column, with a box ticked on each and the last one on
  disabled; elsewhere one choice) and, while columns are drawn, Scale (one for all, or per column: per group under side by side). Without
  Plus the paid choices carry a lock: pressing one opens the presentation (below) and changes nothing; Traders is then one choice, with
  "Compare groups side by side" under it, marked Plus. The control reads and writes through a small model (`LevelsModel`: the page's settings and
  membership, or the demo's own store). The stripe, the column, the Liq tab and the Depth pane's levels follow the choice, and the Range
  summary says which kinds and group it sums.
- **The curve** adds up the liquidations and the stops that are on. *Liq + stops* adds them bin by bin (`sumLevels`); each part is taken
  away by price from its own snapshot (`combineTaken`: the orders' snapshot is often an earlier one). Stops come about one snapshot in two,
  so in the history a snapshot is drawn for both only when it has both parts (joined by `createdAt`; the rollups by their four-hour block),
  about one an hour.
- **Take profits** close longs with sells above the price and shorts with buys below it, the other way round from liquidations and stops,
  so they are held with their sides swapped and never added to the rest. One look everywhere, dashed strokes (`TAKE_DASH` in
  `liq-levels.ts`): beside the others a lane of their own by the live edge (`stripeLanes`: the levels' lane is the one beside the
  liquidation column, whose curve sums them), bars from the column's right edge, bars on the Liq tab, a line in the Depth pane; on alone
  they are the curve, dashed and never filled. Coloured by what they do: sells in the falling colour. The take profits' lane carries a
  caption ("Take profits"); while take profits show beside the curve, a note in the column's heading, after its figures, says they are not in it.
- **The +PnL traders** are one group for every kind: the wallets in HyperTracker's four cohorts with a positive
  all-time perp profit. Their liquidations come from the groups files, their stops and take profits from `triggers-groups.json` and the
  group history files only, never everyone's under their name. A 404 or 503 for those says they are **not available yet** (the note
  under the legend, the column, the boxes, the Liq tab, the Depth pane and the Range summary), asked again after the server's
  `Retry-After` or five minutes; the +PnL traders' liquidations stay drawn alone meanwhile. Every drawing's cache is keyed by its
  layer and order family. The page reads that group alone from the files and leaves whatever else they hold unread.
- **Split** (`LiqLevelSettings.split`: `none`, `kinds`, `groups`, `groupsLosing`, `pnl`, `cohorts`; Plus) draws the liquidation column as
  two or more sub-columns (`liq-split.ts`, `splitPair` in `liq-view.ts`): `kinds` liquidations beside stops of the chosen traders on one shared
  scale (it turns both kinds on); `groups` everyone's chosen kinds beside the +PnL traders', each on its own scale (`groupsLosing`,
  2026-12-03: beside the −PnL traders', likewise); `pnl` (2026-11-27) the +PnL traders'
  beside the −PnL traders', the two parts of everyone, on one dollar scale (over 511 recorded snapshots on 10 days the smaller part's largest
  bucket within ±20 % was never under a quarter of the larger's, median 0.72; within ±5 % it was in about a quarter of them), each column with
  its own take profits (`ownTakes`); `cohorts` (2026-11-27) everyone, the +PnL and the −PnL traders, three columns in the map's column only
  (`LiqPair.mid`, `pairColumns`, `columnOnly`; 3 x 100 px where the plot keeps `MAP_PLOT_FLOOR`, else everyone's and "Too narrow to
  split"), on one dollar scale, each column with its own take profits; the stripe and the Liq tab draw its one series, everyone's, and the
  tab says "Three columns on the map only". The column builder (2026-12-03, Karl: "full flexibility" for Plus) sets the split from the
  control's choices. A member's Traders turns groups on and off (`toggleGroup`): the groups on make the split of traders (`traderSplitOf`),
  one group alone is that group (`kinds` under side by side). Liquidations and stops side by side under a split of traders (`apart`, which
  turns both kinds on) sets each group's liquidations, with its take profits, beside its stops: the columns group by group, 100 px each,
  titled "Everyone · Liquidations" then "Stops", a faint divider inside a group's pair (`apartTitles`); where every column has no room the
  groups are drawn added up (`LiqPair.whole`), then the one series, and the stripe's lanes and the phone's Liq tab always draw them added
  up. Scale writes `scale`: `one`, or `own` (each group its own under side by side); `auto` keeps each split's own rule above
  (`sharedScale`, `scaleRuns`). Where Traders is one choice (without Plus, under the comparison lock, the demo, a Depth pane's copy) a group
  pressed ends a split of traders (owner, 2026-11-27: hidden, −PnL could not be found under Everyone | +PnL), side by side staying as that
  group's `kinds`. Under a split of traders its one series (`effectiveView`: the stripe without room,
  the seam, the Depth pane) is everyone's. A column drawn from a set of its own (`leftSet` under `pnl`, the middle column under `cohorts`:
  `setOf`) is asked for with the view (`liveAsk` `also`), so its files are asked and its snapshot counts where the candles start; columns of a
  split of traders standing on different snapshots (everyone's file a snapshot ahead of the +PnL and −PnL pair) say so in the heading, the
  stripe's note and the Liq tab's foot (`snapshotGap`: "+PnL, −PnL: positions as of 09:55"). Each opener of the levels control says what it
  draws (`oneSeries`): the first Depth pane always one series, the column where too narrow, the Liq tab without room. Its foot offers the
  Depth panes in words (`levelsOffers`, set in main.ts; owner, 2026-11-27, after neither the Depth pane's menu item nor the plus beside it
  was found): under a split, from the column's button, the Liq levels panel, the Liq tab or the first Depth pane, "Add Depth panels for
  +PnL and −PnL", a Depth pane on Levels after the others for each column no Depth pane on Levels draws yet (`columnPanes` in
  `depth-copies.ts`: each column's traders with the kinds the first pane draws (each group's under side by side, `columnDepthViews`), or
  each kind under Liquidations | Stops; the first pane's
  bands; Depth switched on as the top bar does; past `DEPTH_PANES_MAX` it says why instead); from a Depth pane otherwise "Add a Depth
  panel", as its plus. The popover or sheet closes once it is done; desktop only, as the copies are. A kind a split
  needs switched off keeps the saved split (owner's rule, 2026-11-20; until then every write returned it to `none`): it is drawn as none
  (`splitFor`, the precedent of a map too narrow to split), the levels control keeps it chosen and says what brings it back
  (`keptSplitNote`), Traders' groups staying on, and the split is drawn again once the kind is on; side by side with one of the two kinds
  off draws the groups with the other and says Liquidations | Stops come back with both. The source keeps the right column's view beside the one series and asks both columns'
  files together, whatever the room (`ensure(coin, onChange, view, right, also)`; the map and the Liq tab ask through `liveAsk`). The map widens the
  column to 2 (or 3) x 100 px only where the plot keeps `MAP_PLOT_FLOOR` (`liqColumnWidth`, the same rule for `gutterAt`), never on a compact map;
  with less room it draws the fallback (`narrowView`: the two added up, or everyone's) and says "Too narrow to split". The stripe gives each
  column a lane (`stripePlan`, `splitLanes` in `liq-split.ts`): `kinds` wherever it is chosen; `groups` where the column is drawn split or,
  on a desktop map, switched off (`stripeSplitRoom`), else everyone's alone (too narrow, a compact map). The two group lanes each take their
  own colour scale, their captions say kind and group ("Liq + stops · +PnL") and the stripe's box names the group. The +PnL
  traders' lane draws the source's right set alone, its rows kept by that set's key (view, group and order family), and stands on its own
  readiness as their sub-column does; with their orders absent it draws their liquidations alone and the note under the legend says they
  are not available yet. Beside the two group lanes the note is composed from both sets (`stripeNote`, `groupNoteParts`): everyone's note
  with its "as of" named ("All traders: stops as of 14:00"), or everyone's reason, named, where their lane draws nothing; then the +PnL
  traders' positions and stops times wherever they differ from what everyone's part says or their stops are old, or the reason their lane
  draws nothing, each named ("+PnL traders: stops as of 11:00", `ofGroup`). Where both groups' times agree it reads as before. The note
  takes up to four lines of whole phrases (`noteLines`), never down to the volume strip's names: on a short map (a phone held sideways, a
  138 px plot) it takes fewer lines, one at least, and where even that one reaches them the strip leaves the name under it out (`layNote`,
  `StripDraw.clear`). The stripe's captions keep clear of it. The stripe is painted by `paintStripe`
  (`liq-stripe.ts`), which reports what it painted: a lane is given only where
  it can be painted (`LANE_MIN_W`, 2 px: on a thin stripe the take profits' lane narrows, then goes), and only painted lanes are captioned or
  answer the pointer. Every sub-column is captioned; the take profits stay with the left set. The caption plates keep clear of the map's
  corner buttons (whichever it shows: the desktop's row, or a phone's Draw key, `cornerSpan`), the legend (whose last row says where the
  recorded depth begins), the note under it, the volume strip's names and each other: in the rows they always stood in where those are
  clear, else each at the highest free place (a phone held
  sideways; `captionKeepOut`, `placeCaptions`), never past the plot's foot: where one has no room the split's lanes keep theirs and the
  take profits' plate is left out (its lane still answers the pointer). They are painted after the map's lines and bars, so none runs
  across them. The
  phone's Liq tab splits into halves at 2 x 120 px; a finger there reads both halves in a box each, placed together (`placeProbeBoxes`),
  titled with its group under Everyone | +PnL ("Long liquidations and stops · +PnL"), and saying less where the ladder is too
  short for the two whole (`probeDetail`: first without the count, the largest and the other side, then the distance, then the level; a total
  of both keeps its parts). Everything else that draws one series draws the left column's set (`effectiveView`), except the Depth pane:
  Split is the column's and the stripe's choice, never the Depth pane's, which draws the choice as with Split None (`depthView`, owner's rule
  of 2026-11-20): Liquidations | Stops as *Liq + stops* of the chosen traders, and Everyone | +PnL as everyone's levels (the saved
  Traders value is not drawn, nor written). Its bands, header, table, Range summary and levels button all follow it; its tip says the
  Everyone | +PnL case. The Depth plot shares the map's time axis, so a split that widens the column narrows it by the same pixels.
- **Liq + stops apart**: wherever the page gives a total of both (the stripe's box, the column's reading and its Mirror box, the Liq tab's
  finger), it adds "Total $X = liquidations $Y + stops $Z" (`partStandings`, `partsBetween`, `partsOnTheWay`); the picture stays the
  total. The Depth pane's readout does not split it: its history rows hold the sum only.
- **Stops are never hidden for age**: an orders file older than three hours, or more than about two hours older than the liquidations beside
  it, is said under the legend ("stops as of 14:00").
- **Live files** (`LiqLevelsSource`): the groups and orders files are asked for with the pass when the free file brings a snapshot they do
  not have yet; an answer of an older snapshot (no order file read yet) is asked again two minutes later, three times a snapshot at most.
  The gate's refusal drops the pass (`Plus.refused`); a 503 waits its `Retry-After` (30 s to 15 min), or a minute when the page cannot
  read one; anything else is a failed read (30 s). Every read of the levels service or the gate is given up after 30 s.
- **The data link** (`plus/link.ts`, 2026-11-21): a paid day, a rollup or a live Plus file read with a pass goes to the same path under a
  link instead, `https://<levels host>/v1/k/<token>/…`, with no pass: no CORS preflight, and one copy at the edge for every member,
  which answers an unchanged file with a 304. The Worker hands the link to a pass (`GET /v1/link`: `{ base, until, now }`); the token
  changes every 12 hours, and the page keeps the link in this tab's memory only, until two minutes before its slot ends by the server's
  clock (one that arrives with two minutes or less left, until its slot ends), asking for it one request at a time. A refused link (the
  gate's refusal, or a 403 whose body is not JSON: one cut short, or a firewall's page) is replaced once; the same link again, a second
  refusal, no link (a failed request stops the asking for five minutes, a link that ran out on its way for 30 seconds, a refused pass for
  one minute), a file on another origin (a local stand-in) or a link that cannot be reached reads the file the old way, with the pass.
- **The Macro view's files** (the Compass and Horizon, `src/app/macro/compass-source.ts`, `horizon-source.ts`): the whole answer in one
  file each, worked out by the levels service just after midnight UTC. **The Compass** is everybody's since 2026-12-25: its file,
  `/v1/plus/btc/compass-open.json`, is read without a pass, as the free levels files are, and its balance is made of the same two things as
  the public AHR999 index (what buying every day cost on average over 200 days, and the long-term growth curve). **Horizon** is read through the
  $100 tier's data link (`HORIZON_ENT` in `src/app/plus/config.ts`: with 10 there and `horizon_to_plus` on the service it is Plus's), and what was
  read of it is dropped the moment the pass ends. Each is asked for once a day; until the day that has just ended is in the file, again every five
  minutes, and every half hour where a service has none. Everybody gets the same file, made beforehand: nothing of a request enters the calculation.
- **The $100 tier's own files** (`src/app/inner/`): a pass of level 100 gets a second link for them (`/v1/plus/btc/live-link.json`, the
  service's own answer, never kept by anybody), and neither link opens the other's files. The code that draws them is a file of its own,
  fetched with the first such pass; nobody else's page asks for them, names them or shows that there is such a thing, as with the data
  files (`src/app/data/`).
- **Messages while the page is closed** (`src/app/away/`, Karl, 2026-12-24). Two things only: a signal of the Compass, for Plus and Pro (what
  Plus adds to the Compass now that it is free), and a volatility warning, for Pro alone. The Worker looks for them, sends them and keeps what
  that needs (`/v1/bell`, its README, "The bell"); the page asks it what this member may have, and shows nothing where it answers 404. Each
  comes to one or both of two places: **this browser**, by web push, and **the member's Telegram**, through the page's one bot. In each
  instrument's own panel there is one switch a place, and the Notify panel has all of them as a table, above the alerts that run only while
  the page is open.
  - *A press does everything*: the browser's question, or a link into Telegram that works once and for ten minutes (on a computer as a QR
    code, made in the page: `qr.ts`); then at once an example, seen to leave and to arrive. A switch stands half way over while something
    is still to happen, and a press then ends it. "Try it with the page closed" sends an example when the page is left, or after ten seconds.
    Pressed while the membership's pass is being renewed, it waits up to eight seconds for the next one.
  - *An iPhone or iPad* allows web push only to a page on the Home Screen, so Telegram stands first there and the way to the Home Screen
    under "Show how". Whoever connects Telegram once has it on every device they use Telegram on.
  - *The worker* (`alert.worker.ts`, which `scripts/alert-worker.mts` builds to `/alert-worker.js`) shows a message and opens the page at
    what it speaks of (`#ring-…`). It answers no request and caches nothing, and no page is under it (its scope is a folder that is not
    there), so it cannot serve an old build. The same message sent twice replaces itself in silence, by its tag.
  - *One pop-up, not two*: while the page is open, `Notify.covered` leaves its own pop-up out for what comes to this browser by itself.
  - *Kept*: here, the name of this browser's address and what it was switched on for (`lmf.away`, `away.ts`); once a day the page makes
    sure that the address is still there. There, the address or the chat's number, both encrypted, beside a keyed mark of the membership.
    No name and nothing a person writes to the bot. All of it goes when the last switch of a place goes off, with `/stop` or a blocked bot, and
    about two days after the membership ends. The [privacy page](../src/app/public/privacy/index.html) says it in full, under "Messages while the
    page is closed"; whoever changes what is kept changes it there too. The Guide's section is "Messages with the page closed" (`#guide/messages`).
  - *What browsers do* (measured 2026-12-25, Chrome 159): the first address a browser ever makes takes up to 50 s; and Google's push
    service called about one new address in five gone for its first seconds. So the page waits up to 90 s for an address and 30 s for the
    first example, and the Worker asks again before it believes that an address is gone. Brave needs a setting of its own; `browser.ts`
    knows both.

`FREE_DAYS` (7) is one constant in `src/app/plus/config.ts`, and one variable of the server's. A day file is free when its UTC day starts
at or after `floor(now / 86,400,000) * 86,400,000 - FREE_DAYS * 86,400,000`.

## The pieces

- **The levels service** (a separate Rust project on hiverust, reached through the Cloudflare tunnel) is the gate: it serves a free
  day and the live files to anyone, and a paid day or file only with a valid pass in `Authorization: Bearer`, which it checks itself
  with the Worker's key (since 2026-11-17; "the gate" below means it), and the same paid days and files without a pass under the data
  link (above). Its refusal is the one this page knows: 403 `{"error":"plus_required"}`.
- **The Worker** (a Cloudflare Worker, a project of its own) answers on `plus.liquiditymapper.com` (and `plus.hiverust.dev`, its name until 2026-11-22, for older pages); no data request passes through it. It gives a key and a
  pass after a checkout (`POST /v1/pass`), renews a pass for a key
  (`POST /v1/pass/renew`), finds a membership by the receipt's email and invoice number (`POST /v1/restore`), hands a pass the data link
  (`GET /v1/link`), and keeps each subscription's state from Paddle's notifications.
- **The page**: `src/app/plus/`.
  - `config.ts`: the free days, the Worker's address, Paddle's client-side token, price ids, prices and portal link.
  - `pass.ts`: the membership as the browser holds it (`{ key, pass, until, ended, why, renews, skew, next }`): in the Plus database where
    it opens, mirrored to `localStorage` `lmf.plus` / `lmf.plus.gen`, else in `localStorage` alone (below), and its renewal.
  - `plus-db.ts`: the Plus database (IndexedDB `lmf-plus`, store `kv`: `seed`, `member`, `paid:<txn>`, `migrated`) and the gate that
    builds every request that issues a key; `schedule.ts`: when a payment's key is asked for; `request-timeout.ts`: a request given up
    after 20 s in every browser; `link.ts`: the data link (above), which `liq-history.ts` and `liq-levels.ts` read the paid files through.
  - `panel.ts`: the Plus button's status pop-up (a browser with a key) and the locks' way in (`togglePlus`), which open the presentation.
  - `key.ts`, `key.css`: a key entered in the app (the pop-up, the presentation's access card) or on the Plus page: the renewal call, what
    its answer means, the form and its styles (one file the app and the page both load).
  - `sheet-entry.ts` (what the page fetches on demand: the styles, the demo and `sheet.ts`), `sheet.ts`, `sheet.css`: the presentation
    sheet; `present.ts` and `present.css`: the parts the Plus page shares (the hero, the feature sections, what stays free).
  - `where.ts`: which view a feature is found in, its name and its small knob (kept apart so that the page can read it without the presentation).
  - `demo/`: the demo (made-up numbers labelled as such, its own store, never the page's settings); `demo-levels.ts` puts the page's own
    levels control on the demo's store.
  - `page.ts`, `index.html`, `page.css`, `boot.ts`: the Plus page (`plus/`), the only page with the checkout or another site's script;
    `page-flow.ts`: a payment's setting-up and the restore by receipt, taken like a key (below), what settles a payment, and the page's
    Reveal and thanks rules; `paid.ts`: the payments waiting here (`paid:<txn>` in the Plus database, below).
  - `liq-history.ts` asks for a paid day only with a pass (`LiqAccess`), and for the Plus families (groups, orders, rollups) only with
    one; `panes/lower-panes.ts` draws the closed stretch and its lock.
  - `liq-view.ts` (the choice and the view drawn), `levels-control.ts` (the Levels control), `liq-words.ts` (the words by kind).

## The presentation, and the key in the app

- **Each side goes by view** (`where.ts`, `present.ts` `part`): the features found in the Live view, in the Macro view and in both stand each under that view's
  name, with the view knob turned there, and the view on the screen comes first. The name stays at the top while its part scrolls by. The demo of the levels is the
  Live view's. The member's list and the phone's doors (`panel.ts` `havingList`) go the same way. A sentence of a feature no longer says where it is: its part does.
- **What the Plus button looks like** (`button.ts`, `styles.css`; the same in the Live and the Macro bar, on a phone and a computer): `data-tier` on the key says
  which plan's pass is in force. `none`: a plain key, on the compact bar with an accent edge and word. `plus`: solid in the accent. `pro`: the word PRO on a night
  plate, a light rising along its lower edge (once as it comes on; still with reduced motion). While a pass is being checked a light runs under the word on the
  compact bar (`data-light`).
- **The Plus button** (the toolbar's, a tile of a phone's Settings): a browser without a key opens the presentation; one with a key, a
  small status pop-up: on, "Plus is on in this browser, until <date>.", the key masked (Reveal holds for the key it was pressed for; Copy,
  or the key shown selected where the browser gives no clipboard), Replace key, and Remove from this browser, which asks first and says it
  does not cancel a subscription; ended, when it ended, that everything free stays, and a key field; being checked, the check, or once a
  renewal could not reach the server "Couldn't verify Plus" with Try again. "See what Plus adds" opens the presentation. The keyboard goes
  into the pop-up as it opens and back to the button as it closes; its key form is kept through every redraw.
- **The presentation** is a native `<dialog>` shown open (the page's sign of a dialog on top, which the other sheets, panels and
  shortcuts leave their keys to), 880 px wide at most and 90 % of the window's height, the whole screen under 640 px; the page behind it
  is inert, Tab stays inside, Escape and Close give the focus back to what opened it (else to the toolbar's Plus button). It holds the
  hero, the demo (mounted once the sheet has opened, destroyed as it closes), the three feature sections, the access card (gift keys: the
  key form; once on sale: Subscribe to `https://liquiditymapper.com/plus/`, the one place Paddle's checkout runs, and "Have a key?"; a
  member: until when), what stays free, and the site's terms, privacy and refunds pages. The Plus page opens on the same hero, demo and
  sections, above its key management and restore. While Plus is on sale its buy row is in the hero (Karl, 2026-11-20: one click to the
  checkout): one thin row with the price button ("Get Plus $10 a month", `plus-monthly`, opening the checkout at once), the tax line and
  Paddle's Merchant-of-Record line right under it, and in its place a waiting payment's note and "Set up Plus", or the words of a tab or
  browser that cannot buy (`page-flow.ts` `topRow`); nothing is sold further down. While it is not on sale the hero keeps "Gift keys only
  today" and "Activate a key", and the "Not on sale yet" section stays under it.
- **Plus | Pro** (Karl, 2026-12-24: one button with a sub menu inside, "so that people don't have to endlessly scroll in plus and then are
  confused where plus ends and Pro starts"). Under the tiers the sheet's head is a switch (`present.ts` `sideSwitch`), one side in sight at
  a time, each with its own hero, sections, price and place in its scroll; the Plus page has the same (`#pro` in the address opens it on
  Pro). Pro's side (`proFeatures`, its pictures `pro-pictures.ts`) says first that all of Plus is included. The order is the view's it is opened
  from: in the Macro view the Compass's signals come first on Plus's side and Horizon first on Pro's, in the Live view the next hour does. A section
  asked for that is one of Pro's (`PRO_SECTIONS`, Horizon while it is not in Plus) opens the sheet on that side; a member of Plus is not
  asked to log in there again, and their status pop-up has "See what Pro adds" beside "See what Plus adds". A member of Pro reads Pro as its title, with Skiron, Argus and the data to download first in its list, each a way to it.
- **A key entered in the app** or on the Plus page goes to the renewal (`POST /v1/pass/renew`), in the same masked field with Reveal (the
  page's key box is the app's form, kept through the page's redraws and fresh each time the box comes back).
  Its grant is taken only for the membership it was sent under (`Plus.capture` when it is sent, `Plus.acceptIf` when the grant comes), so a
  removal or another tab's key meanwhile wins; a form given up aborts its request and drops the answer. Try again reads what is kept first
  and gives up when the key changed elsewhere. A key is entered once on each browser and address (the membership is kept per origin). The
  Plus page takes a payment's key and a membership found by the receipt the same way (below). The page's Reveal, and the showing after a
  checkout or a restore, hold for that key only, and so do the thanks after a checkout (`besideMembership`), beside which a payment still
  waiting stays in sight.

## The checkout's recovery (2026-11-20, Option B)

The design and its reviews are in the Worker's project, `docs/checkout-recovery-2026-11-20/` (`page-build-spec.md` is what was built). In
short:

- **One seed per browser.** The Plus database holds a seed, 32 random bytes made once (`plus-db.ts` `readSeed`), sent with every
  `/v1/pass` and `/v1/restore`. The Worker names the key by it (`<sub>.<HMAC(seed, sub)>`), so every request from this browser for one
  subscription gives the same key: two tabs, a press during another tab's setting-up, a lost answer, a late request and a receipt all end
  with it, and that key renews. The seed is never shown, never in a URL, a log or a backup.
- **The modes.** Every tab with IndexedDB starts by opening the database (3 s). Once it opens, the browser moves to it for good: the marker
  `lmf.plus.idb` first, then a one-time import of `lmf.plus` / `lmf.plus.gen`. In IDB mode the database is the authority and every write is
  one transaction (`Plus` commit) that checks the stored baseline `{ seed, gen }` the operation began with (a reset makes a new seed, so an
  answer from before it is never taken) and the tab's revision; `localStorage` is a mirror for synchronous reads and other tabs. Without
  IndexedDB, or when it refuses to open and no marker is set, the membership stays in `localStorage` as before (plain mode). A tab with the
  marker whose database is not open yet or will not open reads the mirror, renews in memory, and takes no key. A tab without the marker
  whose open has not answered after its 3 s stays opening (the controls disabled, no message) and renews the key it shows in memory only,
  so an open that never answers does not stop a member's renewals; a late open adopts the stored membership and stores that pass. A tab
  enters IDB mode only after it has read the stored membership (three tries, else unusable here, showing the mirror until a reload).
- **Who may issue.** Only a tab in IDB mode with the seed read issues: the prices, the checkout (opened only after a seed read), a payment's
  "Set up Plus" and the receipt form. Plain mode says "Plus cannot be bought in this browser. Use another browser; a key bought elsewhere
  works here." in the place of the prices; a tab not ready or unusable here says "Plus cannot be set up in this tab. Reload the page, or use
  another tab." The not-on-sale page is the same in every mode. The bodies of `/v1/pass` and `/v1/restore` are built only by the gate in
  `plus-db.ts`, from the seed read in a transaction (a source test pins it). Every operation that may write the membership (a key, a
  receipt, a payment's grant, Remove) begins with one readwrite transaction that makes the seed if there is none, so each has an epoch; a
  request whose seed differs from the one its operation began with sends nothing. (A browser whose storage is full and that has no seed yet
  therefore refuses key entry in IDB mode with the "cannot be set up in this tab" text.)
- **Nothing of Plus travels.** A backup never writes an `lmf.plus*` key: it is skipped, and the rest of the visitor's settings are taken
  (a backup made before 2026-11-20 may hold `lmf.plus.gen`). The old address's hand-over, which skipped them too, ended on 2026-11-21.
- **A payment's record** (`paid:<txn>` = `{ at }`) is written once when its checkout completes and waits from a day before that time to a
  day after it. Nothing asks for it by itself: loading the page shows it with "Set up Plus" (Try again after this tab's own attempt ended
  without Plus). Before every ask one transaction reads the seed and confirms the record still waits. The asks follow `schedule.ts`: backoff
  3, 4, 6, 9, 13, 20, then 30 s, never sooner than a `Retry-After`, 90 s on the monotonic clock (plus a 10-minute wall-clock guard), at
  most 8; a server wait past the deadline becomes the tab's cooldown. The grant settles its record in the commit's own transaction; a key or
  a receipt's membership settles the records that existed when it began. A record the browser refuses to store stays in the tab, bound to
  the seed read when its checkout opened, and is dropped once the seed differs.
- **A membership this tab could not store** (the commit failed) is held for as long as the tab lives: the key shows with "This browser would
  not keep Plus ...", and for a failure other than a full storage also "Plus could not be saved in this browser just now." with Try again,
  which stores it without a request. Another tab's commit drops it.
- **The receipt** shows while Plus is on sale or `PLUS_RESTORE` (`config.ts`) says so, and its refusal is hedged: "... A payment from the
  last few minutes may not show yet." Set `PLUS_RESTORE` to true when the sale opens (a test fails otherwise).
- **Accepted residual:** a key entered or removed in a tab of the previous build during the switch-over is undone as soon as a new-build tab
  repairs the mirror (the old tab's own reload then adopts the repaired mirror); the member enters the key again in a reloaded tab. The
  update notice offers Reload. A later pass an old tab renewed for the same key is adopted into the database while a new-build tab is open
  to hear it. After a rollback to the previous build, its renewals live in `localStorage` only; when this build returns, the database's
  membership stands, the mirror is written again from it, and one renewal follows if its pass is near its end (checked in Chrome,
  2026-11-20).

## How the page behaves

- **Renewal.** A pass with under six hours left is renewed with the key, at most about once a minute per tab (`next`, kept beside the
  membership, is the wait; tabs share it when they see each other's storage); after a refusal, or a pass that came already near its end
  (the last hours of a membership), the wait is an hour. A server's `Retry-After` is used between one minute and one hour, where the
  server exposes it to the page. In IDB mode the minute is reserved in a transaction before a renewal goes, so all tabs together renew
  about once a minute; a tab whose reservation write fails (a full storage) still renews on its own wait in memory, at most once a minute
  by itself, so Plus does not go off because the browser will not write. Try again clears the wait, the tab's own included.
- **One paid file first.** After the pass changes (and at the start) the history asks for one paid file, the newest closed day, and asks
  for the rest only once that one is answered: a gate that refuses every pass, even fresh ones, gets one request per new pass instead of
  every paid day of the view at once. A 4xx other than the refusal and a 429 (a day the service has no file for) counts as answered:
  the rest follow, and that day waits ten minutes. A 5xx, a 429 or no answer keeps the rest waiting, the one file asked again each
  minute.
- **The server's clock.** A grant carries the server's time; where the device's clock is more than five minutes off, a pass's end is
  judged by the server's (`skew`).
- **States** (`Plus.state`): `none`, `on`, `checking` (a key is held, no pass in force yet: the pass ran out or the server was not
  reached) and `ended` (the server refused to renew). Only `ended` is told as an end, and only `none` and `ended` are offered a
  checkout: a member is not sold a second subscription while the membership is on or being checked, nor while a payment made in this
  browser is still being set up.
- **Refusals.** Only the gate's own answer (HTTP 403 with `{"error":"plus_required"}`) says anything about Plus; any other 403 is a
  failed read. With a pass, that pass is dropped and renewed. Without one (the page's clock called the day free, the server's did not),
  the days up to it are closed for ten minutes; a day before the boundary or within two days after it is believed (a clock is off by
  hours or a day). When the ten minutes are over only the newest refused day is asked again, and the days stay closed while it is on its
  way (no flicker); answered, the days from it on open, and the ones before it are asked in turn. A refusal not believed (a day far inside
  the free week: the server's fault) waits ten minutes too.
- **Not on sale.** While `config.ts` holds no token, the page closes no day by itself and hatches nothing until the gate refuses a day: it
  asks for every day, a member's (a key given as a gift) with the pass on every day before the real boundary, as on sale. Without a pass
  the days before the boundary go newest first, and the older ones only once it was served (or answered with a 404): a gate that refuses
  them meets one request. A refusal of any day before the boundary is believed, closes it and the days before it, and is held the usual
  ten minutes. The Plus page still
  takes a key.
- **The Range summary** counts nothing of the closed stretch and calls it part of Plus, not a time without a snapshot.
- **The Plus page's window rule.** `public/_headers` gives `plus/` `Cross-Origin-Opener-Policy: same-origin-allow-popups` (every other
  page: `same-origin`), since a payment method's window has to answer the checkout that opened it. Not yet proved on the live site:
  make a sandbox purchase with PayPal there before selling.

## The tiers (`PLUS_TIERS`, 2026-12-02, on since the launch)

Plus through Patreon: $10 a month, logged in with Patreon instead of a key typed in (`src/app/plus/patreon.ts`). `PLUS_TIERS` in
`config.ts` (true since the launch) counts only while `PLUS_FREE` holds (`plusTiers`); `plusOnSale()` stays false in every state.

| `PLUS_FREE` | `PLUS_TIERS` | The page |
| --- | --- | --- |
| true | false | The page before the launch: everything free, no Plus button, the Plus page "Free for now" |
| true | true | Since the launch: the Plus button again; Patreon's login in the Plus panel, the presentation and the Plus page (no key box, no Paddle); the comparison lock and the older Depth history below level 10 |
| false | any | The old Paddle states |

- **The level.** A pass carries `ent` (0 none, 10 Plus, 100 the $100 tier and the owner); `plusEnt()` is the level of the good pass in force,
  0 without one. A gift key's pass has none, so under the tiers it opens nothing (`tiers.ts` `tierStanding`: `below`). The page never reads
  Plus from `/v1/status`.
- **The login.** "Log in with Patreon" makes an attempt: a random nonce kept with the time in this tab's `sessionStorage`
  (`lmf.plus.patreon`, for 15 minutes) and carried in the return address as `?plus-login=<nonce>`; where the attempt cannot be kept, the login
  does not start and says so in place. It then goes to `<PLUS_API>/patreon/start?return=<this address without its fragment>`. On the way back
  (as the page loads, or as a fragment comes to a page already open: `hashchange`) the page takes `#plus-claim=<code>`,
  `#plus-patreon=denied` or `#plus-patreon=error` and the nonce out of the address (`history.replaceState`) before anything else. Only a way
  back carrying the pending attempt's nonce goes on, and uses the attempt up; any other drops the fragment and leaves a pending
  attempt alone, so a link carrying someone else's claim logs nobody in; a claim or a failure with a nonce of ours in a tab with no attempt (a
  phone's Patreon app opens a new tab) says the login did not finish there (`strayReturn`), and a login that failed says so on the page too
  (`loginTrouble`). It then waits for this tab's Plus database (while it opens or is not
  ready, within 10 s), POSTs `{code}` to `/patreon/claim` with this site's cookies (`credentials: 'include'`: the Worker binds the login to the
  browser by its own HttpOnly, SameSite=Lax cookie, set by the start and required by the callback and the claim; a claim lives 120 s; on
  a copy on this computer, `http://127.0.0.1` or `http://localhost` on any port (`localLogin`; 8787 alone until 2026-12-08), the claim is a cross-site
  request that cookie never goes with, so the attempt also keeps a secret of 32 random bytes, the start carries `&challenge=` (its SHA-256,
  base64url) and the claim posts `{code, verifier}`, which the Worker checks instead of the cookie; the two hosts keep separate logins), once
  more after a 503 `storage`, and keeps the Worker's grant (or the contract's bare `{key, pass, ent, exp}`, the pass's expiry standing in for
  the paid end) as a gift key's is kept (`Plus.acceptIf`). The start and the claim always go to `PLUS_API` itself, never to a stand-in named
  by `?plus=`, with `Content-Type: application/json`. A 403 `invalid_claim` (used, unknown, too old, or from another browser) says the
  login expired; 403 `forbidden_origin` says where a Patreon login works; 415 `unsupported_media_type` and 400
  `wrong_host` are faults of the site's own and say so with the support address (`wrong_host`'s `claim` address is never followed); 503
  `upstream` (Retry-After 300) says Patreon could not be checked just now, to try again in a few minutes, and keeps any pass in force. A
  claim whose pass is below level 10 is kept too and says "No Plus tier on this Patreon account. Joined just now? Log in again in a minute.":
  the Worker takes levels from the creator's member list (b0fbb90), so that key renews to the member's level once the list has them, and a
  login again makes the Worker look once more for a member who just joined (level-0 passes keep their normal life). A pass naming level 0
  reads as no Plus tier; a gift key's, naming none, as a key that no longer opens Plus; either can be removed from the panel like any key,
  asked first ("Nothing changes on Patreon"). What came of it is said
  where the visitor looks (the panel, the
  presentation's access card, the Plus page); nothing opens by itself, and no date is said (the Worker's paid end is only the pass's, a day at
  most). A membership this browser could not store says "Plus is on in this tab only" on every surface, read from the membership in force
  (`Plus.unstored`), never from what the login said; in plain mode it is held in the tab, over what is read, until another tab changes the
  key, and stored as a new key the first time a write goes through. "Log in with Patreon" is offered whenever no pass of level 10 is in force
  and no login is being finished, an old key being checked and a Remove this tab could not store included. On a page served from this
  computer off the page's local server (another port, which the Worker does not take back to) it says that a Patreon login works only on
  liquiditymapper.com; on port 8787 the login works there itself (above).
  - The address is cleaned from the whole of it (a served path beginning with `//` included). Where the return address with the nonce would
    pass the Worker's limit (1,024 characters), the login comes back to this page's path alone (else the site's root); the address it left
    out is kept with the attempt and put back once the way back is taken (`boundedReturn`). The page as loaded does not read it again.
  - Left on purpose: a tab duplicated while its login is under way copies `sessionStorage`, and the Worker's cookie is the browser's, so the
    copy may finish that login instead of the tab that started it. It is the same person in the same browser; a login window handing the
    claim back to the tab that opened it was not wanted.
- **The renewal.** A Patreon key renews as any key. Under the tiers 403 `membership_ended` or a bare `replaced` ends Plus here (the login is
  offered again); off them those answers keep the pass as any other 403 does, as before. A 503 (`busy`, `patreon_not_configured`,
  `upstream`) keeps the pass and asks again after the wait it names; once the pass has run out, `upstream` is said as Patreon not checked
  just now (`Plus.unverifiedWhy`), not as a connection to check. A data link refused to a pass near its end (403 `plus_required`, `pass_ends_first`) is like any refused link: the
  files are read with the pass. The pass's other claims (`lim`) are not read.
- **Stand-ins** (`config.ts` `standInsAllowed`). Under the tiers `?plus=` and `?levels=` count only on a page served from this computer
  (127.0.0.1, localhost, [::1]); on the site they are ignored, so a link can never send a pass or a Patreon key to another service. Off the
  tiers, as before.
- **Sol's round 3** (2026-12-02). The toolbar's Plus button gives a browser holding any key its status pop-up, and Remove is offered there
  whatever the pass says (on, below level 10, being checked, ended). A Patreon login held in this tab only (plain or IDB) offers Try again
  where the storage may take it (`Plus.saveFailed`, `keepAgain`, plain mode too), the Plus page says that logging in from the map itself gives
  Plus there, and the presentation's pill says "in this tab only" as its card does. A claim's 503 `storage` is asked again after the Worker's
  Retry-After while the claim lives (120 s, less 10); while Patreon could not be checked (503 `upstream`) Try again is off until the Worker's
  deadline (`Plus.waitUntil`), in both modes. In a frame, or on a copy served from another origin than the site's two (`LOGIN_ORIGINS`)
  and this computer's (`localLogin`), the Worker's rule (until 2026-12-03 any page served from this computer
  started a login whose claim then failed), "Log in with Patreon" opens the Plus page
  on the site, at top level in a new tab (`pressLogin`, `loginHere`), never a trip whose return address the Worker would refuse.
  503 `patreon_not_configured`, on a claim or a renewal, says logging in with Patreon is not available just now, with the support address. A
  grant of level 10 in force lets an earlier login's words go (`patreonNow`). The over-long return's address is put back before the language
  is picked (`patreon-return.ts` `restoreLongReturn`, in both entry points).
- **The comparison lock** (`liq-view.ts` `compareLocked`). Below level 10 comparing trader groups (`groups`, `groupsLosing`, `pnl`,
  `cohorts`) carries the Plus mark: the levels control's Traders is one choice with "Compare groups side by side" under it, and the phone's
  split cells are marked; a press changes nothing and shows a line with a link that opens the Plus panel on its own click. Liquidations
  beside stops (`kinds`), single groups and the Depth pane stay free. A saved split of traders keeps its setting and is drawn as its left
  group (`lockedChoice`: Everyone, or the +PnL traders under +PnL | −PnL; that group's liquidations beside its stops where side by side was
  saved), with a quiet note ("Comparing groups is part of Plus: +PnL"); added up or Liquidations | Stops chosen then keeps that group. The
  first Depth pane's Levels control names what that pane draws (everyone's, under a locked split of traders), its choices still locked: no
  group named, comparing marked Plus, no Scale. The level read from a pass is kept only until that pass stops counting (`Plus.passEnds`), so the lock comes back at once, and a
  clock set back behind the moment it was read reads it again.
- **The older Depth history** (Addendum A, `tiers.ts` `DEPTH_HISTORY_ACCESS`). Below level 10 the page closes the days before the free ones
  itself (hatched, with the lock, opened only by a click) and asks every family's free days with no pass; with level 10 or more the older
  days go with the pass, or its data link, and the free days still go without it (never in the paid queue). The Range summary of a Depth
  snapshot drawn under another cutoff (before Plus went, or before UTC midnight moved the free days) is not summed: its key carries the
  cutoff (a hidden wide view's paid rollups too, whatever the loader's wide flag still says), and the pane is read again at UTC midnight and
  when the membership changes.
- **The presentation under the tiers** (the Plus page and the sheet pass `plusTiers()` as `mountDemo`'s `tiers`). The demo walks through
  what Plus adds, not what is free, in four scenes (`TIERS_SCENES`): the liquidation levels once, the history scrolled back into its Plus
  part, the +PnL traders beside the −PnL traders on one dollar scale, as the real split draws those two (the column split in two, `DemoView`
  `pair`), and the PnL positions (their dots over the trace and their 6-hour blocks where the Depth pane stands, with the pane's title and
  key, `positions`). No scene teaches stops or take profits, which are free; the control keeps their switches, and the person using it
  brings the plain column back. The groups' picture under the tiers draws the +PnL traders beside the −PnL traders on one dollar scale too
  (`mountVisuals`' `tiers`; before the tiers it is everyone beside the profitable traders, as it was). The positions section has its picture (`visuals.ts`): the last three days' price, a dot for each position still open when its day ended at
  its entry price and opening time, and the 6-hour blocks under them (the outline first seen, the fill still open). Both draw made-up
  positions along the demo's trace (`demo/positions.ts`, seeded, with the layer's size scale and size classes repeated and held equal by a
  test). Without the tiers none of it is built: the demo and its pictures are as before, element for element.
- **The PnL positions** (`src/app/positions/`, `panes/positions-pane.ts`; the levels service's positions pane). Built only under the tiers:
  without them no button, pane, hook or request exists. The Chart deck's "PnL positions" (after Liq levels, with a New mark) is a split
  button: below level 10 it wears the Plus mark and a press, the visitor's own, opens the Plus panel (`togglePlus`); its key opens a panel
  with the switch, whose positions (+PnL, −PnL, Everyone; +PnL by default) and the smallest one drawn (`minUsd`, any size by default, also the
  pane header's Size: the dots, the entry prices and Range leave the smaller out, the 6-hour blocks cannot). Where the panes keep the desktop's arrangement under the
  compact bar (a touch-first wide screen), the same button stands in the Settings sheet's Chart tiles, after Liq levels. The setting is
  `lmf.positions` (`{v, on, group}`), written only on a change and never in a backup. The pane's ✕ closes the pane alone
  (`pane`, kept; Karl, 2026-12-16): the circles and the button's lamp stay, a note offers Undo, and the button's panel has a switch, Pane under
  the chart, that brings it back; a closed pane lets go of what it lit and asks for no market orders. Where Plus has gone, its ✕ switches the layer off. Where positions are followed until they close (below)
  the map draws a dot per position at the price it was first seen at, those closed since faint; on a day without such a file, one per position still open at its
  day's closing snapshot (today: at the latest snapshot) at its recorded opening minute and average entry price (adding to a position moves the average, so its dot can
  stand away from the candle it was opened in; the panel's question and the help explain it), longs in the buy colour and shorts
  in the sell colour, as the approved mock draws them: its size by its value on one fixed square-root scale (a radius of 3.3 px for $2K, 6.4
  for $200K, 10.6 for $1M, 20 from $5M; never rescaled to the view), a translucent disc with a slightly brighter rim, each laid over the
  last (the largest first), so overlaps build up into clouds. The graphics card draws them (`gl-dots.ts`, WebGL 2, its program built beside
  the page by `gl-build.ts` and its limits checked: a redraw of a week some 4 ms, 8 for everyone's, the card's drawing counted), or the
  script where it cannot (`splat.ts`: the same disc and rim, but as optical depth, so where the two sides overlap their colours mix rather
  than lie one over the other, and past 10,000 dots in view those of one side and size on one pixel merge, also when the card could not draw
  a picture; some 25 ms a week there). A picture drawn in script while the card's program was still being built is drawn again by the card
  once it is. First on the overlay, under a veil of the page's ground over the heatmap (0.7 on a dark page, 0.6 on a light one; the trades'
  dust is under it), so the candles and everything else stay in front. While the dots are drawn the candles are hollow, their outline and
  a thin wick, as under the trades' dust (`HeatPane.positionsDrawn`, Karl 2026-12-10), so a filled body never hides the dots inside it. The
  map's legend gains rows under the candle's figures (`legend.ts`): the sides, whose positions, the size key at the dots' own sizes, and what the group is and why a dot can stand away from
  the price, wrapped to the legend's room; the liquidation caption moves down
  with the plate. A pane under the map (`positions`, added to the layout with `addStrip` after the first `layout()`, so a page without the
  tiers saves nothing of it; joined while every pane was still open, it saved each at its least height) draws per 6-hour UTC block the longs
  up and the shorts down, the outline first seen (Everyone's adds the unlabelled), the fill still open, one count scale for the view,
  today's blocks dashed and lighter with the snapshot's time. In each block the side with more positions still open is drawn stronger and
  the other paler (`dominance`, positions/model.ts; Karl, 2026-12-10, after the HyperTracker bot's bars): the bot's strengths, 0.66 even,
  0.95 and 0.38 at a full lead, full from 2:1 rather than the bot's 3:1 (6-hour blocks lean far less than its hours, so 3:1 left most
  blocks barely apart), and alike within the words' balance (`leadOf`), so the bars and the table never
  disagree on who leads; the inspector's histogram rows and the guide's picture take the same rule. Its header carries the key (the sides, the outline and the fill) and today's
  note where the plot has no room for it. Hovering a block lights its dots. A table on the pane (its Table switch, on by default, kept with the
  layer's setting; `blockTable`, `blockLines`) says the pinned block's figures, else those of the block under the pointer, here or on the map,
  else the newest in view's: a row a side, seen open, still open, the share of them that is (Held) and in dollars their value, and under them the
  leading side in words and colour by count and, on its own line, by value (`valueLead`, Karl, 2026-12-10: the count's words over what those
  still open were worth at the snapshot, the same ratio in coins, where the table has no value column; it can lean the other way, a few large
  positions against many small ones, and names its own leader in its own colour; the bars stay by count; each line says its measure first, muted, "By count:" and "By value:", so the starts of two lines leaning opposite ways never read as one claim and its contradiction, and the count's keeps its measure whenever the value line could show; the value's ratio has words of its own where a language needs them, `tc` 'value': German "so groß wie") and the snapshot the counts are of (a sealed day's own date and time, today's latest). Pointing at a row
  lights that side: its bars, and its dots on the map (`LitSpan`: the pinned block's, else every one). Three buttons on a line over the rows
  choose what the table says of the block (Karl, 2026-12-10; `detail` in the layer's settings: `table`, `sizes`, `usual`; one view at a time;
  the block read after them, in full, as its day and hours, or its hours alone, as the room allows; a pane too low for the line keeps the
  figures): **Table**, the figures above; **Sizes** (`positions/detail.ts` `sizeRows`, `detail-table.ts` `sizesTable`), its positions still open
  at the snapshot in rows by value under the title Still open (as many rows as the pane holds under their titles, `titledRowsFit`: two, under
  and over $100K, at its first height; three, under $10K, $10K-100K and $100K+; six, from $1K to $10M+, where it is tall), each side's count, a
  strip of the row's value split between longs and shorts with a mark at half way, the side holding more drawn stronger, and the row's share of
  the block's value; the rows add up to Still open (a position closed by the snapshot has no size and is in none), and pointing at a row lights
  that size's dots of the block (`LitSpan` `lo`/`hi`); **Usual** (`usualOf`), each side's Seen open against the same 6-hour UTC block of the
  sealed days among the 28 before (at least 7; a day the page warns is largely unlabelled, `UNLABELLED_SAID`, is left out; the column is titled
  with how many came, "27 days before"): the days' median beside the count, then a track on a rail as long in every row (`TRACK_W` at least,
  both sides on one scale from 0): a hairline from the lowest to the box plot's fence (`whiskerEnd`: the third quartile and one and a half
  middle halves), dotted on to the highest where a far day passes it, so one busy day does not press the rest into a corner; the middle half
  shaded, the median a tick, the block a dot in its side's colour with a gap of the panel around it. Today's Seen open can still grow until
  two hours after its block ends (`SEEN_SETTLE_MS`): its column reads Seen so far, not bold, and its dot is a ring in its side's colour (a
  ratio to the median was dropped on 2026-12-10, Karl: the table must read tidy; the median column says the same in plain figures). On a
  sealed day a pane with room for five rows adds Held under a
  heading of its own, on a scale both Held rows share (`heldScale`: their days and figures, at least 10 points wide); today's Held changes
  until the day's snapshot and is left to the Table view. Under the rows only what holds at the moment: the days being read, too few of
  them, until when today's count can grow. The days' totals come from each day's totals file, two read at a time and 120 kept
  (`PositionsSource.wantTotals`). Without a table (switched off, or no
  room) a hovered block has the pop-up at the pointer (`blockCard`) and a pinned one the inspector beside it, its foot over the pane, with a
  histogram of average entry prices and the price now. A click pins a block, Esc lets go, the arrows step. Hover and click share one hit test
  (`blockAt`: half-open at the 6-hour boundaries, today's block clipped to its shown part). A "?" (`HELP.positions`) in the pane's header
  and the panel; the guide's section is shown, listed, searched and counted only under the tiers (`sectionsShown`). The files are read only
  with a pass of level 10 (below it nothing is asked, not even a link), through the tab's data link as the Depth history's are
  (`linkedPositionsFetch`, Addendum B: a sealed day with the browser's `default` cache, the index and today's two files with `no-cache`; a
  refused link is dropped and asked again once, then the file is read the old way with the pass; a 404 through the link counts as refused,
  since the service before its link build, aa89c8b, answers every positions path under a good token 404, and meanwhile each refusal rests
  the tab's shared link for five minutes, the Depth history's reads going by the pass too). Every request of a read (the link asked for, the
  file through it, a new link, the file with the pass) goes only while the read's pass is still the one in force (a pass the gate refused is
  not, even before the store has let it go), the tab's shared link is dropped only by such a read, and a read whose pass went (Remove, a
  renewal, a refusal) or begun before a reset changes nothing; the Depth history's reads are as they were. The index, then the days in view,
  kept for the session, and today's pair every five minutes while the view reaches today, two pairs at most at once (today's among them)
  (never twice within 30 s, two snapshots' files waiting as long; a pair of another day than the index names reads the index again); a
  sealed day's pair and today's are each taken only as one snapshot's, a dot outside its file's UTC day left out, and a snapshot time before
  2024 or past 9999 is no snapshot. Memory: a file is read for at most 24 MiB decoded (a dots file; the others 1 MiB) before it is parsed,
  the body cut off past it (a 413, asked again in ten minutes, whatever shorter wait the other file of its pair asked for); the index for
  its newest 1,100 days; the days held hold at most 1,000,000 dots between them once each pair has come (some 26 MB of columns), the newest
  first: today's pair while the view reaches today, then the days in view, newest first. A day in view is asked for while the newer ones
  leave room for it, the days out of view let go first to make that room (the sealed ones used longest ago, then today's pair, read again
  when the view comes back to today), and a pair that comes past the budget lets go the same, then the oldest days in view (their size kept,
  so such a day is asked for again only once there is room for it). A 403 `plus_required` from either file of a pair hands the pass back
  (`Plus.refused`) the moment that file answers, before the other has come, and nothing more is asked with it; a 503 waits its
  `Retry-After`; a day's 404 is a gap. BTC only; a replay draws none (each day's counts are as of its end); a phone draws the circles without the pane (since 2026-12-22): a tap on a circle shows its box, a tap on the box opens the trader's card.
  A view asks for at most 184 days (`DAYS_ASKED`, half a year; 92 days of everyone's, 565,000 dots, came in 4 s and drew in 20 ms, 258 days
  took 130 ms a zoom step), within `DOTS_KEPT`.
  **Range** (`positions/range.ts`, pure: the sums and every word; `range-card.ts`, the card; `day-price.ts`; tests/app-positions-range.test.mts;
  Karl, 2026-12-07: "the plus feature data should stand out"). While the layer is on, a selection's summary opens with a card of the positions
  in it (first seen in its time and, for a box, with their average entry price in its prices), and a drag across the positions pane (whole
  6-hour blocks) has that card alone, with how many of those seen were still open. It compares longs and shorts by number and by value, names the
  fewest positions that hold half the value on a rail, sets the +PnL traders against the −PnL ones and draws the average entries by price. Its
  one play on release (up to 15 of the largest light up on the map, hold, and go back; none with reduced motion) and its hovers go by
  `LitPick`: `PositionsLayer.spot` veils everything the overlay drew and draws the named dots over it, from `HeatPane`'s `positionsOver`. One
  unit a selection: in coins each position is its dollars over its own day's closing price, and where one selected day's price is not
  known, all of it is in dollars.
  Coins: the files carry no mark, so in coin units the table, the pop-up and the inspector leave the value out. `scripts/positions-mock.mts` serves made-up files
  (`scripts/positions-fixture.mts`) on the five routes, with the pass and through a link (`--link ok`, `refuse`, `404` as the service
  answers until its link build, `off`), for local work.
- **Positions followed and trades told apart** (`positions/lives.ts`, `live-orders.ts` and their readers `lives-source.ts`; what a visitor sees
  is in docs/reference.md). The files stand beside the positions pane's and are read the same way: through the tab's data link, with a pass of
  level 10, in force when the answer comes. `positions-lives/<D>.json` (the positions opened on a UTC day, read once, again when the changes no
  longer go over it), `positions-lives-today.json` and `positions-lives-since.json` (what changed in the older days, and how long positions stay
  open, in tenths) every five minutes; which days exist is in the index's `lives`. `positions-live.json` (the last half hour's orders told apart
  and the positions they opened) every ten seconds while the view reaches the present, `positions-live/<D>.json` every four minutes for what is
  older. A service without them lists none and nothing is asked: the page then draws exactly as before. No row holds a wallet, or an account's
  size, leverage or liquidation price. For trying the page against files of one's own, `?lives=http://127.0.0.1:<port>` on a page of this
  computer reads these files alone from there, without a pass; any other page or address is left out (`livesPreview`).
- **The launch words** (wave 2). Under the tiers the Plus page and the presentation say "$10 a month through Patreon", name the three
  things Plus adds (the whole BTC liquidation-level history, trader groups side by side, and the PnL positions, named as the Chart deck's
  button; no section for stops and take profits, which are free), give the offer with Pro and a "Join on Patreon" link to
  the membership page (a new tab, on the visitor's click) beside "Already a member?" and the login, and list what stays free; the foot says
  payments and refunds are Patreon's. Off the tiers the app's words are those of Plus free ("Free for now"). The About panel, the toolbar's
  Plus tip and the help say the split in either state. The terms, privacy and refund pages, the guide's Plus section and the README
  describe Patreon whatever the switch: rolling back means reverting the launch, not `PLUS_TIERS` alone. The three pages' dates read
  `{LAUNCH DATE}` until it is written in.
- **The launch:** `PLUS_TIERS` is true, with the levels service's `plus_tiers` and positions routes and the Worker's Patreon routes
  (member-list levels, b0fbb90). `PLUS_API` already names the Worker. Purge the history paths at Cloudflare, or wait the old copies' lifetime.

## Putting Plus on sale

1. In Paddle: a product with a monthly (and a yearly) price, a client-side token, the default payment link set to the Plus page, and
   the notification destination set to the Worker's `/v1/paddle/webhook`.
2. In `src/app/plus/config.ts`: `PADDLE.environment` (`sandbox` or `production`), `token`, `monthly` and `yearly` (`id` and the price
   in dollars before tax, which the Plus page writes), `portal` (Paddle's customer portal link). While the token or the monthly id is
   empty the pages say that Plus is not on sale yet; the Plus page still writes the monthly price (`monthly.usd`, $10 since
   2026-11-20) so Paddle's site review sees what Plus costs, and that price must match the one created in Paddle.
3. The three legal pages (`src/app/public/terms/`, `privacy/`, `refunds/`) name the seller and the contact address
   (`support@liquiditymapper.com`, forwarded by Cloudflare Email Routing); the Plus page's footer names the same address
   (`PLUS_CONTACT`). The prices on the Plus page and in Paddle must say the same.
4. The refund policy (since 2026-11-20, matching Paddle's own buyer terms) refunds any payment, the first or a renewal, in
   full within 14 days, and says a refund ends the subscription. The Plus server does not act on refunds (the Worker
   project's README, "Refunds and chargebacks"), so a refund is done in Paddle together with cancelling that subscription there.

## Testing without the real services

- `?levels=http://127.0.0.1:<port>/v1/btc/liquidations.json` and `?plus=http://127.0.0.1:<port>/v1` point the page at local
  stand-ins (localhost only).
- The Plus page works on the dev server (`npm run dev:client`, `http://localhost:5173/plus/`) and in the built site
  (`npm run build:site`, then `npm run preview:site`). A real Patreon login works on this computer (`http://127.0.0.1` or
  `http://localhost`, any port, each address with its own login) and on the site; any other address opens the site's Plus page.
- `tests/app-plus.test.mts` covers the pass and its renewal (plain mode); `tests/app-plus-db.test.mts` the Plus database and the
  membership on it; `tests/app-plus-checkout-recovery.test.mts` the payment's setting-up, the receipt and the source rules, against a
  stand-in for the Worker (`tests/plus-server-double.mts`), an in-memory IndexedDB (`tests/plus-db-fake.mts`) and tabs over it
  (`tests/plus-browser-double.mts`); `tests/app-plus-schedule.test.mts` the asking schedule; `tests/app-liq-history.test.mts` what is asked
  for with and without one;
  `tests/app-liq-plus.test.mts` the choice, its files and the groups; `tests/app-plus-popup.test.mts`, `app-plus-review.test.mts`,
  `app-plus-sheet.test.mts`, `app-plus-sheet-review.test.mts`, `app-plus-demo-control.test.mts` and `app-plus-page.test.mts` the pop-up,
  key entry, the presentation and the Plus page (`tests/fake-dom.mts` is the small page they run on).
