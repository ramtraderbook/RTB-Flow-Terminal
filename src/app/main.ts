import { Hub, TIMEFRAMES } from './hub.ts';
import { ServerSource } from './server-source.ts';
import { BrowserSource } from './browser-source.ts';
import { chooseCoin, currentCoin, forCoin, keepCoinRecordings, requestedCoin, scaledUsd, switchCoin, type CoinChoice } from './coin.ts';
import { BTC, instrumentIdFor } from '../shared/coins.ts';
import { MAX_ANCHORS, changeAnchor, putBackAnchor, withAnchor } from './vwap/settings.ts';
import { ruleName } from './anchors/anchors.ts';
import { closeAnchorEditor } from './vwap/panel.ts';
import { forgetDraft } from './anchors/controls.ts';
import { ANCHOR_REACH_MS, candleStartAt } from './vwap/vwap.ts';
import { withProfileAnchor } from './traded/settings.ts';
import { ANCHOR_BAR_MS, PROFILE_ANCHOR_REACH_MS, anchorAt } from './traded/anchor.ts';
import type { DataSource } from './source.ts';
import { loadKernels } from './kernels.ts';
import { Store, autoTheme, initialState, knownHere, slotsFor, themeChange, type AppState } from './store.ts';
import { paneOn } from './pane-on.ts';
import { paletteOf, resolveThemeId } from './theme.ts';
import { applyLook, type LookSettings } from './look.ts';
import { CUSTOM_THEMES_KEY, loadCustomThemes, registerCustomThemes } from './custom-themes.ts';
import { RESTORED_KEY, restoreResult, restoreSaid } from './backup.ts';
import { UiGlass } from './glass/ui-glass.ts';
import { LiqRim, RIM_MIN_USD, rimHeight } from './glass/liq-rim.ts';
import { Sounds } from './sound/sounds.ts';
import { Alerts } from './sound/alerts.ts';
import { Toolbar } from './toolbar.ts';
import { StatusBar, venueSummary } from './statusbar.ts';
import { createLookLive } from './look-live.ts';
import { el } from './dom.ts';
import { HeatCanvas } from './heatmap/canvas.ts';
import { FpsMeter } from './fps/meter.ts';
import { SlowGuard } from './glass/slow-guard.ts';
import { feedOrder, feedTape, sheetTakes } from './glass/sheet-feed.ts';
import { anchorDate, clock, clockYear, setTimeZone, zoneName } from './format.ts';
import { setUnits } from './units.ts';
import { installTips } from './tip.ts';
import { installClassicSelects, installTouchSelects } from './touch-select.ts';
import { lazy, preload } from './lazy.ts';
import { watchBuild } from './update-check.ts';
import { ScreenWake } from './wake.ts';
import { HeatPane, TIME_H, gutter, leftGutter, weighedGutterAt } from './panes/heat-pane.ts';
import { positionSpot } from './panes/go-to.ts';
import { LadderPane } from './panes/ladder-pane.ts';
import { CvdPane } from './panes/cvd-pane.ts';
import type { PairFeed } from './panes/trades-traders.ts';
import { TraderTape } from './trader-tape.ts';
import { TNS_LOOKBACK_MS } from './tns/model.ts';
import type { FlowLike } from './trades/blocks.ts';
import { BarStatsPane, barStatsHeldKey, DepthPane, LtPane, OiPane, oiHeldKey } from './panes/lower-panes.ts';
import { LiquidationDays } from './liq-days.ts';
import { SizeHistoryPane } from './panes/size-history-pane.ts';
import { LiqPane } from './panes/liq-pane.ts';
import { setTourDemo } from './tour/demo.ts';
import { liqLevelsUrl } from './liq-url.ts';
import { liqMapHere } from './liq-map.ts';
import { sharedLiqHistory } from './liq-history-shared.ts';
import { linkedWebFetch } from './liq-history.ts';
import { GroupFlows } from './group-flows.ts';
import { DeltaPane, deltaHeldKey } from './panes/delta-pane.ts';
import { NlnsSource } from './delta/nlns-source.ts';
import { LsPane, lsIds } from './panes/ls-pane.ts';
import { LsRangeSummary, lsHeldKey } from './range/ls-lines.ts';
import { FundingRangeSummary } from './range/funding-lines.ts';
import { LtRangeSummary } from './range/lt-lines.ts';
import { DepthRangeSummary } from './range/depth-lines.ts';
import { DEPTH_PANES_MAX, canAddDepth, closeDepth, columnPanes, copyNumber, depthCopyId, depthName, depthPanes, firstDepthShown, isDepthPane, nextCopyNumber, type DepthCopy } from './depth-copies.ts';
import { copyDepthSetup, depthSetupOf } from './depth-setup.ts';
import { coinHas, dataBase, mayDownload } from './data/access.ts';
import { ChartHistory } from './archive/chart-history.ts';
import { HEAL_URL, HealMember, serverSays, isLoopbackOrigin } from './archive/heal-member.ts';
import { attachLocalDepthArchive } from './archive/local-depth.ts';
import { attachLocalOrderflow } from './archive/local-orderflow.ts';
import type { SetId } from './data/csv.ts';
import { compareLocked, givenSplit, liveDepthView, liveSplit, plusOn, setPhoneDrawn, setWarmViews, viewKey } from './liq-view.ts';
import { phoneDrawnViews, WARM_VIEWS } from './liq-chips.ts';
import { levelsOffers } from './levels-control.ts';
import { columnPanesLabel, depthPanesFull } from './liq-words.ts';
import { bookEmptyMessage, booksAskedAgain } from './book-markets.ts';
import { ScriptRangeSummary } from './range/script-lines.ts';
import { FundingPane } from './panes/funding-pane.ts';
import { TabTitle } from './tab-title.ts';
import { DAY_BAR, DayAgo } from './day-change.ts';
import { ScriptPane } from './panes/script-pane.ts';
import { CandlePane } from './panes/candle-pane.ts';
import { foldPatch, matchShortcut, scopePatch, showPatch, timeframePatch, togglePatch } from './shortcuts.ts';
import { paneControlId, tfControlId } from './bar/catalog.ts';
import { KEYS_KEY, keyCaps, keysFromStorage, shortcuts } from './keys.ts';
import { SEEN_KEY } from './news/news.ts';
import { newsSeen } from './news/seen.ts';
import { ReplayBar } from './replay/bar.ts';
import { pageNow, replaying } from './replay/clock.ts';
import { DrawController } from './draw/controller.ts';
import type { PriceLook } from './draw/alerts.ts';
import { Notify } from './notify/notify.ts';
import { DrawBar } from './draw/bar.ts';
import { browserStore } from './draw/storage.ts';
import { openedSheet } from './sheet.ts';
import { closePanel } from './ui.ts';
import { dismissToast, toast } from './toast.ts';
import { topShown } from './measures/strip.ts';
import { enabledStats, statsShown, tableHeight } from './panes/bar-stats.ts'; // RTB: stats helpers shared with the mode sizing helper
import { Layout, type LayoutPane } from './layout.ts';
import { LayoutActions } from './layouts/actions.ts';
import { PANE_SHOW_KEY } from './layouts/dock-model.ts';
import { Dock, axisOf, fillsArea, keepOldTab } from './dock.ts';
import { PhoneFull } from './phone-full.ts';
import { RangeTool } from './range/tool.ts';
import { OiRangeSummary } from './range/oi-lines.ts';
import { DeltaRangeSummary } from './range/delta-lines.ts';
import { BarsRangeSummary } from './range/bars-lines.ts';
import { deltaIds } from './delta/flows.ts';
import { startDevice, onLayoutMode, isCoarse, isPhone, layoutMode, compactBar } from './device.ts';
import './styles.css';
import './lone-marks.css';
import './guide/figure.css';
import './levels-control.css';
import './plus/key.css';
import './mobile.css';
import './chrome.css';
import { language, t } from './i18n.ts';
import { entOf, plus, plusEnt } from './plus/pass.ts';
import { setPlusDoors, setPlusHeal, togglePlus } from './plus/panel.ts';
import { plusDoors } from './plus/doors.ts';
import { greetPlus } from './plus/button.ts';
import { takePicture } from './screenshot/button.ts';
import { COMPASS_SECTION, PLUS_ENT, PLUS_LEVELS_FROM, loopbackPage, plusTiers } from './plus/config.ts';
import { Positions } from './positions/positions.ts';
import { innerFeeds } from './inner/feeds.ts';
import { TraderCard } from './positions/trader/card.ts';
import { TraderSource } from './positions/trader/source.ts';
import { FavouriteStore } from './positions/trader/favourites.ts';
import { FavouriteSource, favouritesActive } from './positions/trader/favourite-source.ts';
import { PositionsPrefs } from './positions/settings.ts';
import { PositionsSource, positionsUrls } from './positions/source.ts';
import { LivesReads, LivesSource, livesPreview, livesUrls } from './positions/lives-source.ts';
import { LiveOrders } from './positions/live-orders.ts';
import { stripBoxOf } from './positions/group-strip.ts';
import { createPositionsToggle } from './positions/toggle.ts';
import { positionsStatus } from './positions/words.ts';
import { PositionsPane } from './panes/positions-pane.ts';
import { LIVE_FLOW_DAYS_KEPT, LIVE_FLOW_PHONE_DAYS, LiveFlows } from './live-flows.ts';
import { PositionsRange } from './positions/range-card.ts';
import { selectionPriceMove } from './positions/range.ts';
import { DayPrices } from './positions/day-price.ts';
import { minutePrice } from './positions/minute-price.ts';
import { BLOCK_MS } from './positions/format.ts';
import { priceTarget } from '../shared/price-history.ts';
import { pixelRatio } from './pixel-ratio.ts';
import './positions/positions.css';
import './liq-band/liq-band.css';
import './chrome/analytics.css';
import './chrome/overlays.css';
import './macro/switch.css';
import { setMacroTours, setTourStarter, showGuide } from './help.ts';
import './my-data.css';
import type { DailyFiles } from './macro/compass-source.ts';
import { ViewSwitch, asksForMacro } from './macro/switch.ts';
import './chrome/panels.css';
import './chrome/dialogs.css';
import './chrome/panes.css';
import './pane-head.css';
import './chrome/studio.css';
import './chrome/studio-preview.css';
import { attachFootprintMode } from '../rtb/mode/footprint-mode-ui.ts'; // RTB: footprint mode entry and phone tab
import { FootprintAlerts } from './footprint/signals/alerts.ts'; // RTB: footprint signal alerts at candle settlement
import { footprintLoadForSignals } from './footprint/signal-load.ts'; // RTB: cancellable footprint load for the alerts
import { resizeBarStatsPaneOnRows, sizeBarStatsPaneAtBoot } from '../rtb/mode/footprint-mode-stats.ts'; // RTB: footprint mode keeps its Bar stats height
import { onNicknames } from './trader-names.ts';
import { loginTrouble, takePatreonReturn } from './plus/patreon.ts';
import { useMarkets } from './venue-marks.ts';
import { historyHours, isHandheldPhone, isTablet, memoryClass, savesData, type PhoneHistory } from './history-window.ts';
import { useBinanceRoutes } from '../shared/binance-routes.ts';
import { ServedBy, fileHost } from './served.ts';
import { RunLocalButton } from './run-local/button.ts';
import { ConnectAiButton } from './ai-connect/button.ts';
import { AiMember } from './ai-connect/member.ts';
import { StatusLed } from './status-led.ts';
import { StatusLeads } from './status-leads.ts';

/** The JSON a response holds, or null (a file host's page, an error, another kind of body). */
async function jsonOf(response: Response): Promise<unknown> {
  if (!response.ok || !(response.headers.get('content-type') ?? '').includes('json')) return null;
  try { return await response.json(); } catch { return null; }
}

/**
 * True when the page is being served by the local server. It answers `/api/v2/ready` at once, also while it is still reading its recordings
 * (its other answers then wait until it has: a page opened in those seconds once found no server and read the exchanges itself for the whole
 * session, 2026-12-05). A server from before has no such route, and is asked for its state, as it always was.
 */
async function serverAnswers(): Promise<boolean> {
  try {
    const ready = await jsonOf(await fetch('api/v2/ready', { signal: AbortSignal.timeout(1_500), cache: 'no-store' }));
    if (typeof ready === 'object' && ready !== null && typeof (ready as { ready?: unknown }).ready === 'boolean') return true;
  } catch { return false; } // no answer in time: nothing is serving the data plane here
  try {
    const response = await fetch('api/v2/state', { signal: AbortSignal.timeout(1_500), cache: 'no-store' });
    return response.ok && (response.headers.get('content-type') ?? '').includes('json');
  } catch { return false; }
}
/**
 * The price as the bells judge it (draw/alerts.ts): the chart market's, read now, with the candle under way where the chart's candles are that
 * market's own (a borrowed series says nothing of it). The candle before it is named too, so a reloaded history is not taken for a wick.
 */
function priceLook(state: Pick<AppState, 'marketId' | 'seriesInstrument' | 'candles' | 'candlesTimeframe' | 'timeframe' | 'mark'>, at: number): PriceLook {
  const market = state.marketId, candles = state.candles, n = candles.length;
  const own = n >= 2 && (!state.seriesInstrument || state.seriesInstrument === market);
  const last = own ? candles[n - 1]! : null, before = own ? candles[n - 2]! : null;
  return {
    market, price: state.mark.price, at,
    candle: last && before ? { key: `${market}|${state.candlesTimeframe ?? state.timeframe}|${last[0]}`, high: last[2], low: last[3], before: `${before[0]}|${before[1]}|${before[2]}|${before[3]}|${before[4]}` } : null,
  };
}

/**
 * Where the data comes from. A static host (GitHub Pages, any file server) has no server behind it, so the page reads the exchanges
 * itself in a worker. Served by the local server, the page uses that server and its recorded history instead. `?source=browser` or
 * `?source=server` chooses explicitly (`?persist=0` keeps a browser-source session from saving recordings). The server records BTC only,
 * so a page on another coin reads the exchanges itself wherever it is served from.
 */
async function chooseSource(params: URLSearchParams, choice: CoinChoice, phoneHistory: PhoneHistory, serverProbe: Promise<boolean> | null = null): Promise<DataSource> {
  const wanted = params.get('source');
  if (choice.coin.coin === 'BTC' && (wanted === 'server' || (wanted !== 'browser' && !fileHost() && await (serverProbe ?? serverAnswers())))) return new ServerSource();
  // A phone in the hand reads a few hours of the recorded history, not the day, and a phone or a tablet no more of it, or of its own
  // recordings, than its memory holds (app/history-window.ts).
  const historyHoursToRead = historyHours(isHandheldPhone(), phoneHistory, savesData(), compactBar());
  const memory = memoryClass(isHandheldPhone(), isTablet());
  return new BrowserSource(new Worker(new URL('./browser/feeds.worker.ts', import.meta.url), { type: 'module' }), { persist: params.get('persist') !== '0', coin: choice.coin, tier: choice.tier, historyHours: historyHoursToRead, memory });
}

async function main(): Promise<void> {
  // Overlap independent startup fetches immediately: WebAssembly kernels (and on BTC, the local server probe) need nothing from coin or store setup.
  const kernelsPromise = loadKernels();
  // Under the tiers, the way back from Patreon's login first: its fragment taken out of the address before anything reads or rewrites it (the
  // coin's own address below), its claim traded for a key; what came of it is said in the Plus panel when the visitor opens it (patreon.ts).
  // A login of theirs that left Plus off says so in a line at the foot of the page too: nothing on the map would tell them.
  void takePatreonReturn({}, () => { const said = loginTrouble(); if (said) toast(said); });
  const app = document.getElementById('app')!;
  startDevice();
  // Binance's market-data hosts where its usual ones refuse this visitor's country (shared/binance-routes.ts; the server never moves).
  useBinanceRoutes();
  const params = new URLSearchParams(location.search);
  const wantedSource = params.get('source');
  const serverProbe = wantedSource !== 'browser' && wantedSource !== 'server' && !fileHost() && requestedCoin(params) === 'BTC' ? serverAnswers() : null;
  // The coin first: everything after it is built for that coin (BTC needs no list, so a BTC page does not wait for one).
  const choice = await chooseCoin(params);
  // The person's own themes before the saved settings are read: a saved theme of their own must be one the page knows.
  registerCustomThemes(loadCustomThemes());
  const returning = knownHere();
  const store = new Store(forCoin(initialState(), choice.coin, choice.from), liqMapHere());
  // Whose levels a phone shows until someone chooses (`givenSplit`), before anything is drawn and as a membership comes or goes; not while a pass
  // that ran out is being renewed.
  const giveGroups = (): void => {
    const s = store.state, split = plus().state === 'checking' ? null : givenSplit(s.liqLevels, s.levelsPicked, isHandheldPhone(), plusOn() && !compareLocked());
    if (split) store.set({ liqLevels: { ...s.liqLevels, split }, levelsPicked: false });
  };
  giveGroups(); plus().subscribe(giveGroups);
  useMarkets(() => store.state.markets);
  setTimeZone(store.state.timeZone);
  setUnits(store.state.units);
  applyLook(store.state.theme, store.state.look, true, store.state.material);
  // A theme never picked follows the device's light or dark setting as it changes (a phone at dusk; `autoTheme`).
  if (typeof matchMedia === 'function') matchMedia('(prefers-color-scheme: dark)').addEventListener('change', e => {
    const s = store.state, id = autoTheme(isPhone() && isCoarse(), e.matches);
    if (!s.themePicked && id !== s.theme) store.set(themeChange(s, id, false));
  });
  installTips(document, keyCaps);
  installTouchSelects();
  installClassicSelects();
  keepCoinRecordings();
  const [kernels, source] = await Promise.all([kernelsPromise, chooseSource(params, choice, store.state.phoneHistory, serverProbe)]);
  // Same-origin local depth history, filled lazily without replacing a recorded window.
  const tileHealer = attachLocalDepthArchive(source, choice.coin.coin, location.origin, location.search);
  const hub = new Hub(store, source, { paced: true });
  // A server page has only its own chart archive. Browser pages still use the separate hosted membership path.
  const archivePhone = memoryClass(isHandheldPhone(), isTablet()) !== 'desktop';
  const ownOlder = attachLocalOrderflow(source, choice.coin.coin, location.origin, location.search, { phone: archivePhone });
  const older = hub.older = source.kind === 'server' ? ownOlder : plusTiers() && choice.coin.coin === 'BTC' && dataBase('BTC')
    ? new ChartHistory(source, { base: dataBase('BTC'), pass: () => plusEnt() >= PLUS_ENT ? plus().pass() : null, gone: () => plusEnt() < PLUS_ENT && plus().state !== 'checking', phone: archivePhone }) : null;
  // The flow keeps its coins beside its dollars while the page writes sizes in coins (units.ts).
  hub.flow.setCoins(store.state.units === 'coin');
  const wake = new ScreenWake(); wake.set(store.state.keepAwake);
  // The browser tab says the price: in its title, and its icon is the candle under way (GitHub issue #7).
  new TabTitle(store);

  const toolbar = new Toolbar(store, source.venues);
  toolbar.flow = hub.flow;
  toolbar.sourceKind = source.kind === 'server' ? 'server' : 'browser';
  const main = document.createElement('main');
  const chart = document.createElement('div'); chart.className = 'chart-col';
  const side = document.createElement('div'); side.className = 'side-col';
  // The flow column (taker flow, active liquidity) sits left of the map, the order book (passive liquidity) right of it.
  const flowCol = document.createElement('div'); flowCol.className = 'flow-col';
  main.append(flowCol, chart, side);
  if (keepOldTab(window.localStorage, returning, isPhone())) store.set({ phoneTapeTab: true });
  const dock = new Dock(main);
  // The bar along the bottom (desktop only): connection, venues live, price age, recording, data source, language and theme.
  const statusbar = new StatusBar(source.kind);
  app.append(toolbar.root, main, dock.veil, dock.tray, dock.root, statusbar.root);
  // The page's second view, Macro (macro/switch.ts): the whole price history over the live view, which stays awake behind it but draws nothing.
  const daily: DailyFiles = { levelsUrl: liqLevelsUrl, near: name => loopbackPage(location.hostname) ? `macro/${name}.json` : null };
  const views = new ViewSwitch({
    store, coin: () => currentCoin().coin, setCoin: switchCoin, bar: toolbar.root, main, rest: [dock.root], foot: () => statusbar.root.offsetHeight,
    covered: () => { coverPanes(); }, changed: () => { dock.onChange(dock.tab); }, barsMoved: () => { glass.moved(); }, guide: section => showGuide(section ?? 'macro-tour'), appearance: () => toolbar.openAppearance(), tours: new URLSearchParams(location.search).get('tour') !== '0',
    // The Compass is everyone's and Horizon a membership's, both from the service that serves the levels; on this computer a file beside the page stands in where that has none.
    daily, members: plusTiers() ? { ...daily, pass: (now, ent) => plusPass(now, ent), refused: pass => { plus().refused(pass); }, listen: told => { plus().subscribe(told); }, seePlus: (at, section = COMPASS_SECTION) => { togglePlus(at, section); } } : null,
    window: () => { const box = heat.gl.canvas.getBoundingClientRect(), mark = store.state.mark.price, y = heat.view.yOf(mark, heat.plotH); return { t0: heat.view.t0, t1: heat.view.t1, mark, box, y: box.top + Math.min(heat.plotH, Math.max(0, Number.isFinite(y) ? y : heat.plotH / 2)) }; },
  });
  const inMacro = (): boolean => views.now === 'macro';
  toolbar.hostView(views.deck(), views.knob());
  toolbar.otherView = () => (inMacro() ? views.page : null);
  // Each view has a tour of its own, played on that view: the guide's keys go over to it first when the other one shows.
  setTourStarter(() => { if (inMacro()) void views.go('live').then(() => { if (!inMacro()) toolbar.startTour(); }); else toolbar.startTour(); });
  setMacroTours({ play: (part, back) => { void views.go('macro', undefined, false, true).then(() => { if (inMacro()) void views.page?.tour.take(part, back); }); }, can: part => views.page?.tour.can(part) ?? (part === 'coins' || part === 'signals' ? currentCoin().coin === 'BTC' : part !== 'compass'),
    course: () => { void views.go('macro', undefined, false, true).then(() => { if (inMacro()) void views.page?.course.take(); }); } });
  if (asksForMacro(location.search)) document.documentElement.dataset.view = 'macro';
  if (isLoopbackOrigin()) views.warm();
  // Run locally, the status bar's first button: set up the recorder on one's own computer, or update the copy this page comes from. Connect AI
  // beside it: let an AI app on the computer read that recorder (on the website its panel leads to Run locally). Both words fit, or the marks.
  const served = new ServedBy();
  const runLocal = new RunLocalButton(() => served.now(), anchor => toolbar.openBackup(anchor));
  const aiMember = new AiMember(plus());
  const connectAi = new ConnectAiButton(() => served.now(), () => { void runLocal.open(); }, aiMember);
  // A person's AI may use their membership on their own copy (ai-connect/member.ts), if they said so.
  if (plusTiers()) void served.now().then(s => { if (s.local && s.mcp !== null) aiMember.start(plus()); });
  // Local server SQLite self-healing (Plus, BTC on verified loopback ONLY, independent of AiMember and HLM_MCP).
  const onLoopback = isLoopbackOrigin();
  const healMember = !ownOlder && plusTiers() && onLoopback && source.kind === 'server' && choice.coin.coin === 'BTC' ? new HealMember(plus()) : null;
  setPlusHeal(() => healMember);
  hub.onServer = serverSays(healMember, aiMember);
  if (healMember) {
    void served.now().then(s => { if (s.local && onLoopback) healMember.start(plus()); });
  } else if (plusTiers() && onLoopback && source.kind === 'server') {
    // Even on non-BTC tabs of the local loopback server, logging out revokes any active BTC heal grant immediately.
    void served.now().then(s => {
      if (!s.local) return;
      plus().subscribe(() => {
        if (plus().state === 'none' || plus().state === 'ended') {
          void fetch(HEAL_URL, { method: 'DELETE', redirect: 'error', cache: 'no-store' }).catch(() => undefined);
        }
      });
    });
  }
  // The middle of the bar, for a display of the members' features (inner/): nobody else has it. Measured after the buttons beside it.
  const led = new StatusLed(statusbar);
  new StatusLeads(statusbar, [runLocal.root, connectAi.root]).onFit = () => { led.fit(); };
  statusbar.onLeft = fault => { toolbar.sayOnData(statusbar.left()); if (fault) led.fit(); };
  toolbar.hostStatusControls(statusbar.controls, statusbar.notices, [runLocal.root, connectAi.root]);
  toolbar.setCollapsed(store.state.barCollapsed);
  let venuesLive = '';
  source.venues.watch?.(entries => { statusbar.setVenues(entries); const v = venueSummary(entries); venuesLive = v.total ? `${v.live}/${v.total}` : ''; });
  const showStatus = (): void => statusbar.update(store.state, hub.recordedSince, source.kind === 'server' ? 'server' : source.saving?.(Date.now()) ?? 'starting');
  window.setInterval(showStatus, 1000);

  const heat = new HeatPane(chart, store, hub, kernels);
  // The frame-rate meter at the status bar's left end; its lamp says how the map draws (WebGL2, none, or WebGL2 that could not draw it).
  const meter = new FpsMeter(store);
  statusbar.placeMeter(meter.root);
  meter.setGraphics(heat.gl instanceof HeatCanvas ? heat.gl.cause : 'webgl2');
  heat.onGraphicsFailed = () => meter.setGraphics('failed');
  toolbar.placeRecenter(heat.root);
  // The PnL positions (positions/), under the tiers only (`PLUS_TIERS`): without them nothing of it is built, asked for or drawn, and the
  // Chart deck is as it was. Read with a pass of Plus's level alone; the gate's refusal hands the pass back as the Depth history does.
  // The level is read once per pass (the switch and the reader ask several times a frame), as tiers.ts reads it for the Depth history.
  let levelHeld = { pass: '', ent: 0 };
  const levelOf = (pass: string | null): number => { const p = pass ?? ''; if (p !== levelHeld.pass) levelHeld = { pass: p, ent: p ? entOf(p) : 0 }; return levelHeld.ent; };
  const plusPass = (now: number, ent = PLUS_ENT): string | null => { const pass = plus().pass(now); return pass !== null && levelOf(pass) >= ent ? pass : null; };
  const positionFiles = plusTiers() ? new PositionsSource({ pass: plusPass, urls: () => positionsUrls(liqLevelsUrl()), refused: pass => { plus().refused(pass); } }) : null;
  // The positions followed until they close and the orders told apart within seconds (positions/lives.ts, live-orders.ts), from the same service, or on a page of this computer from a server beside it (`?lives=`).
  const followed = positionFiles ? new LivesReads({
    pass: plusPass, urls: () => livesUrls(liqLevelsUrl()), refused: pass => { plus().refused(pass); }, preview: livesPreview(location.search, location.hostname),
    listed: () => { const index = positionFiles.index; return index?.lives ? { lives: index.lives, today: index.today } : null; },
  }) : null;
  const positions = positionFiles && followed ? new Positions(
    { tiers: plusTiers, service: () => !!liqLevelsUrl(), phone: isPhone, ent: () => levelOf(plus().pass()), coin: () => currentCoin().coin, replay: replaying, price: () => store.state.mark.price, bubbles: () => heat.bubblesDrawn, live: () => heat.liveArea },
    new PositionsPrefs(), positionFiles, new LivesSource(followed), new LiveOrders(followed),
  ) : null;
  // Shared group-flows reader for "Unusual for this group" and Range "Who closed?" (Plus, BTC only, asked only when open).
  const groupFlows = positions ? new GroupFlows(linkedWebFetch, now => { const pass = plus().pass(now); return pass !== null && levelOf(pass) >= PLUS_ENT ? pass : null; }, liqLevelsUrl) : null;
  // Shared live-flows reader for Market orders by group in the positions pane (Plus, BTC only, asked only when that view is shown).
  const liveFlows = positions ? new LiveFlows(linkedWebFetch, now => { const pass = plus().pass(now); return pass !== null && levelOf(pass) >= PLUS_ENT ? pass : null; }, liqLevelsUrl, pass => { plus().refused(pass); }) : null;
  let traderFeed: PairFeed | null = null;
  // The flow column's By trader view (cvd/traders.ts) reads the same files over a window of its own (its span, not the map's), so with a reader of its own.
  if (positions) {
    const flows = new LiveFlows(linkedWebFetch, plusPass, liqLevelsUrl, pass => { plus().refused(pass); });
    // The Tape's two columns by PnL (panes/trades-traders.ts): the same minutes, and every order as it comes (trader-tape.ts).
    const tape = new TraderTape(linkedWebFetch, plusPass, liqLevelsUrl, pass => { plus().refused(pass); });
    traderFeed = { flows, tape, allowed: () => plusPass(Date.now()) !== null, seePlus: from => { togglePlus(from); } };
  }
  // Favourite traders (positions/trader/favourites.ts): shared source with the card, 60 s refresh timer only while active.
  const traderSource = positions?.lives ? new TraderSource(positions.lives.reads, positions.lives) : null;
  const favouriteStore = traderSource ? new FavouriteStore() : null;
  const favouriteSource = traderSource && favouriteStore ? new FavouriteSource({
    store: favouriteStore,
    ask: address => traderSource.ask(address),
    pass: () => plusPass(Date.now()),
  }) : null;
  let favTimer: ReturnType<typeof setInterval> | null = null;
  let traderCard: TraderCard | null = null;
  const syncFavourites = (): void => {
    if (!positions || !favouriteSource) return;
    const active = favouritesActive(positions.drawn, currentCoin().coin, plusPass(Date.now()));
    favouriteSource.sync(active);
    if (active && favTimer === null) favTimer = setInterval(syncFavourites, 60_000);
    else if (!active && favTimer !== null) { clearInterval(favTimer); favTimer = null; }
  };
  if (positions && favouriteSource) {
    favouriteSource.onChange(() => { positions.setFavouriteRings(favouriteSource.rings); heat.invalidate(); });
  }
  const positionsToggle = positions ? createPositionsToggle(positions, () => positionsStatus(positions), favouriteStore && favouriteSource ? {
    store: favouriteStore, source: favouriteSource, sync: syncFavourites,
    open: address => { if (currentCoin().coin === 'BTC' && plusPass(Date.now()) !== null) traderCard?.showWallet(address); },
  } : undefined) : null;
  if (positions && positionsToggle) {
    toolbar.placePositions(positionsToggle.root);
    toolbar.positionsOffered = () => positions.offered; toolbar.syncPositionsAccess();
    heat.positionsLayer = (ctx, pw, ph) => { positions.paintOnMap(ctx, heat.view, pw, ph, pixelRatio()); };
    heat.positionsOver = (ctx, pw, ph) => { positions.paintOver(ctx, heat.view, pw, ph, pixelRatio(), heat.volumeTop ?? ph); };
    // The circles a lane of Market orders lights, and the bar read there (positions/group-circles.ts): never a trade bubble.
    heat.circlesLit = () => positions.circlesLit;
    heat.positionsBar = (ctx, pw, ph) => { positions.paintBar(ctx, heat.view, pw, ph, pixelRatio()); };
    positions.circles.onBar = () => { heat.invalidateHover(); };
    positions.stripBox = (from, to) => { const plot = heat.plotRect(); return plot && stripBoxOf({ from, to }, heat.view, plot, heat.volumeTop ?? plot.h); };
    heat.positionsLegend = (ctx, room) => positions.legend(ctx, room);
    heat.positionsDrawn = () => positions.drawn;
    heat.bubbleKnown = print => positions.knows(print);
    heat.positionsDot = (x, y, pw, ph, touch) => positions.dotAt(x, y, heat.view, pw, ph, touch);
    // A click on a followed position's circle: its trader's card (positions/trader/card.ts), with Plus.
    if (positions.lives && traderSource && favouriteStore) {
      const lives = positions.lives, onlyKey = 'lmf.traderOnly';
      const card = new TraderCard({
        source: traderSource, favourites: favouriteStore, anchor: () => heat.overlay, palette: () => positions.palette,
        // BTC's alone: the card is BTC's, and it closes when the chart leaves BTC (below).
        minutes: (from, to, loaded) => { if (currentCoin().coin !== 'BTC') return false; const target = priceTarget(currentCoin(), store.state.marketId, 'perp'); return target ? hub.spanRead({ ...target, own: target.id === store.state.marketId }, 60_000, from, to, loaded) : false; },
        rings: r => { positions.setTraderRings(r); heat.invalidate(); },
        show: life => { const spot = positionSpot(life); heat.goTo(spot.t, spot.price); },
        only: { get: () => { try { return localStorage.getItem(onlyKey) === '1'; } catch { return false; } }, set: on => { try { localStorage.setItem(onlyKey, on ? '1' : '0'); } catch { /* not kept */ } } },
      }, key => lives.life(key.day, key.id));
      traderCard = card;
      positions.onTrader = c => { if (currentCoin().coin !== 'BTC' || plusPass(Date.now()) === null) return false; card.show(c); return true; };
      store.subscribe((_, changed) => {
        if (changed.has('marketId') && card.open && currentCoin().coin !== 'BTC') card.close();
        if (changed.has('marketId') || changed.has('replay')) syncFavourites();
      });
      heat.positionsClick = (x, y, pw, ph, touch, at) => positions.click(x, y, heat.view, pw, ph, touch, at);
    }
    heat.positionsHover = (x, y, pw, ph, touch) => positions.hover(x, y, heat.view, pw, ph, touch);
    heat.bubbleTold = (print, x, y, r, pw, ph) => positions.bubble(print, x, y, r, heat.view, pw, ph);
    heat.bubbleRings = () => positions.rings();
  }
  /** The positions' pane under the map (made once the layout is, below), and whether it has joined the layout (after the first `layout()`). */
  let positionsPane: PositionsPane | null = null, positionsJoined = false;
  // The tour's moving picture of the right-button drag moves this chart (tour/demo.ts), and puts its view back when its step is left.
  setTourDemo({ plotRect: () => heat.plotRect(), zoom: (press, at) => heat.demoZoom(press, at), end: () => heat.endDemo() });
  // Liquidations by UTC day of the perpetuals the Bar stats and the Flow history count (`liquidationMarkets`): one loader for both (liq-days.ts).
  const liqDays = new LiquidationDays(hub);
  // The Flow history's warm-up holds its liquidation days before it opens (HeatPane `#warmStep`, size-history/warm.ts).
  heat.liquidationDays = liqDays;
  const bars = new BarStatsPane(chart, store, heat.view, heat, hub, liqDays);
  // Flow history: liquidations, open interest's change and market orders by size per candle, the unusual ones standing out (Karl, 2026-11-20).
  const sizes = new SizeHistoryPane(chart, store, heat.view, heat, hub, liqDays);
  // The bar read there lights its own orders among the Trades bubbles, or its liquidations (size-history/chart-link.ts): the pane of everyone's
  // trades, as Market orders, the groups' on Hyperliquid, lights their positions' circles. A bar clicked in one lets go of the other's.
  // So does a row of the flow column while the pointer is on it (cvd/row-pick.ts): the newest pointed at, over a bar held by a click, which comes back after.
  let column: CvdPane | null = null;
  heat.flowPick = () => column?.pick ?? sizes.pick; heat.rowSums = (pick, count) => column?.rowSums(pick, count) ?? null;
  heat.paneBar = () => { if (column?.pick) return column.bar ?? positions?.bar ?? null; const bar = sizes.pick, other = positions?.bar ?? null; return bar && (bar.kind !== 'empty' || !other) ? bar : other; };
  heat.onFlowLit = (pick, lit) => { const row = pick?.row ? pick : null; sizes.said(row ? null : pick, lit); if (row) column?.said(row, lit); };
  heat.onRowLit = on => { if (column) column.rowLit = on; positions?.hush(on); };
  sizes.onPick = () => { heat.invalidateHover(); positionsPane?.flowChanged(); };
  sizes.onHold = () => { positionsPane?.letGo(); };
  const depth = new DepthPane(chart, store, heat.view, hub);
  // The Depth panes beyond the first (depth-copies.ts), by number, and the record each was last drawn from (a record is replaced when it changes).
  const depthCopies = new Map<number, DepthPane>(), copyRecords = new Map<number, DepthCopy>();
  /** Every Depth pane on the page: the first, then the copies. */
  const depthAll = (): DepthPane[] => [depth, ...depthCopies.values()];
  // NL/NS, worked out once and read by the OI pane (its bars by who opened), the Delta pane and the Funding pane.
  const nlns = new NlnsSource(hub);
  const oi = new OiPane(chart, store, heat.view, hub.flow, nlns, t0 => hub.oiReach(t0));
  const delta = new DeltaPane(chart, store, heat.view, hub, nlns);
  heat.divergences = () => delta.divergences; delta.onDivergences = () => heat.invalidate();
  const ls = new LsPane(chart, store, heat.view, hub);
  onNicknames(() => { ls.invalidate(); positionsPane?.invalidate(); positionsToggle?.offer(); heat.invalidate(); range.refreshHeld(); });
  // A venue's funding and premium, read by the page itself, and on Hyperliquid who opened each hour (NL/NS).
  const funding = new FundingPane(chart, store, heat.view, nlns);
  const lt = new LtPane(chart, store, heat.view, hub);
  const script = new ScriptPane(chart, store, heat.view, hub);
  // Scripts read the candles the chart draws, its own and the exchange's before them, and the map asks for some before its left edge while they
  // run (Karl, 2026-11-03: a script's line began wherever the 500th candle back fell).
  script.candlesOf = state => heat.scriptCandles(state);
  script.barsState = () => heat.scriptBarsState();
  // The scripts' candles from the exchange came in or are whole: the scripts look again, and an open Scripts panel says how they stand.
  heat.onScriptHistory = () => { script.refresh(); script.candlesRead(); };
  heat.scriptsReading = () => script.reading;
  // The scripts placed on the map draw over it, and a script's candle colours (`$price.color`) colour its candles.
  heat.scriptLayer = (ctx, pw, ph, edge) => script.paintOnMap(ctx, pw, ph, edge); heat.candleColor = t => script.candleColorAt(t); script.onMapChanged = () => heat.invalidate();
  heat.scriptHover = (t, y, touch) => script.mapHoverLines(t, y, touch); heat.scriptMarkAt = (x, y, touch) => script.mapMarkAt(x, y, touch);
  // The map's legend lists the scripts drawn on it, each with its buttons (open, switch off) in a layer over the map.
  heat.scriptLegend = (t, valued) => script.mapLegend(t, valued); heat.onScriptLegend = (places, sheet) => script.placeLegendTools(places, sheet); heat.root.append(script.legendTools);
  heat.scriptsFolded = () => script.legendFolded; heat.onScriptFold = at => script.placeLegendFold(at); script.onLegendFold = () => heat.invalidate();
  heat.onTable = { spot: (id, spot) => script.setTableSpot(id, spot), fold: id => script.foldTable(id), open: (id, anchor) => script.openTable(id, anchor) };
  // The Scripts lamp and key in the top bar: the key opens the panel (from the pane's own button too), the lamp says what the scripts do.
  toolbar.onOpenScripts = anchor => script.openPanel(anchor); script.onStatus = (note, name) => toolbar.setScriptsStatus(note, name);
  script.panelAnchor = () => toolbar.scriptsAnchor;
  // Tools an agent in the browser may call (agent/): read the chart and the scripts, try one, show one as a draft. Only a browser with page
  // tools loads them; nothing they do saves a script.
  if ('modelContext' in document) void lazy(() => import('./agent/register.ts')).then(m => { m?.registerAgentTools(store, script, toolbar); });
  /** Whether the Scripts pane has rows to show: Scripts is on and a script that is on draws in a row (one on the map needs no pane). */
  const scriptRows = (s: typeof store.state): boolean => s.show.script && script.hasRows;
  const ladder = new LadderPane(side, store, kernels, hub);
  const cvd = column = new CvdPane(flowCol, store, hub, heat.view);
  if (traderFeed) { const feed: PairFeed = traderFeed; cvd.setTraders(feed); plus().subscribe(() => { feed.flows.accessChanged(); feed.tape.accessChanged(); cvd.invalidate(); cvd.trades.pair.invalidate(); }); }
  cvd.onPick = () => { heat.invalidateHover(); };
  // The phone's Candle view: a tab of its own that fills the area (panes/candle-pane.ts); it counts the markets the map's footprint counts.
  const candle = new CandlePane(main, store, hub, kernels, s => heat.footprintMarkets(s));
  // The phone's Liq tab: the liquidation ladder, next to the Book (panes/liq-pane.ts).
  const liq = new LiqPane(main, store, hub);
  if (older) {
    older.onChange = revoked => { hub.olderChanged(revoked === true); heat.olderChanged(); cvd.olderChanged(); liqDays.forget(); script.olderChanged(); bars.invalidate(); sizes.invalidate(); };
    older.onFlowChange = () => { hub.flowChanged(); };
    if (!ownOlder) plus().subscribe(() => older.memberChanged());
  }
  hub.onHealed = (from, to, ids) => {
    older?.invalidateRange(from, to, ids);
    tileHealer?.invalidateRange(from, to, ids);
    liqDays.invalidateRange(from, to);
    cvd.trades.invalidateRange(from, to);
    heat.olderChanged(); cvd.olderChanged(); bars.invalidate(); sizes.invalidate(); lt.invalidate();
    for (const d of depthAll()) d.refresh();
  };
  hub.onLate = (from, to) => {
    older?.invalidateRange(from, to);
    liqDays.again(from, to);
    cvd.trades.invalidateRange(from, to);
    heat.lateHours(from, to); cvd.lateHours(from, to); script.lateHours(from, to); bars.invalidate(); sizes.invalidate(); lt.invalidate();
    for (const d of depthAll()) d.lateHours(from, to);
    alerts.lateHours(); alerts.footprint?.lateHours?.(); range.lateHours(from, to); // RTB: footprint signals too
  };
  // Plus coming or going changes what the levels show (the free view without it, `liq-view.ts`): the map, the Liq tab and the Depth pane draw again.
  plus().subscribe(() => { heat.invalidate(); liq.invalidate(); for (const d of depthAll()) d.refresh(); });
  // Every pane drawn in the page's palette: a theme picked, or previewed by hover, repaints them all (one list, so none is left in the old one).
  const themed = [heat, ladder, depth, oi, delta, ls, funding, lt, bars, sizes, script, cvd, candle, liq];
  /** The same with the Depth panes made since (a copy is drawn in the palette of the moment it is made, then follows it). */
  const themedAll = (): { setPalette(name: string): void }[] => [...themed, ...depthCopies.values(), ...(positions ? [positions] : []), ...(positionsPane ? [positionsPane] : [])];
  // A phone's Settings has the Tape tab's own rows: what it shows first (the list, or the chart), then the chart's rows, there only while the
  // chart shows (review r15: on the list they changed nothing on screen). The sheet places the rows once this returns.
  toolbar.tapeFields = () => {
    const chart = candle.settingsFields();
    const sync = (): void => { for (const [, control] of chart) { const row = control.parentElement; if (row) row.hidden = store.state.phoneTape !== 'chart'; } };
    const shows = el('select', { ariaLabel: t('View'), onchange: () => { store.set({ phoneTape: shows.value === 'chart' ? 'chart' : 'list' }); sync(); } });
    for (const [value, text] of [['list', t('List')], ['chart', t('Chart')]] as const) shows.append(el('option', { value, textContent: text }));
    shows.value = store.state.phoneTape;
    queueMicrotask(sync);
    return [[t('View'), shows], ...chart];
  };
  // The map and the panes under it, top down. Each pane but the map shows while its switch is on (`layout`, by `PANE_SHOW_KEY`), the Scripts
  // pane only for scripts drawn in rows.
  const strip: LayoutPane[] = [
    { id: 'heat', root: heat.root, min: 240 },
    { id: 'bars', root: bars.root, height: 84, min: 56, head: bars.header },
    { id: 'sizes', root: sizes.root, height: 280, min: 150, head: sizes.header },
    { id: 'depth', root: depth.root, height: 132, min: 70, head: depth.header },
    { id: 'oi', root: oi.root, height: 150, min: 60, head: oi.header },
    { id: 'delta', root: delta.root, height: 150, min: 60, head: delta.header },
    { id: 'ls', root: ls.root, height: 120, min: 60, head: ls.header },
    { id: 'funding', root: funding.root, height: 140, min: 70, head: funding.header },
    { id: 'lt', root: lt.root, height: 128, min: 70, head: lt.header },
    // The Scripts pane's close switches off the scripts drawn in it, not Scripts: the scripts on the map go on (`ScriptPane.switchOffPane`).
    { id: 'script', root: script.root, height: 220, min: 60, head: script.header, closeLabel: t('Switch off the scripts in this panel (they stay in Scripts…)') },
  ];
  const arrange = new Layout(main, chart, { left: flowCol, right: side }, strip, [
    // The folded column's strip stands alone, so its tabs name the column (Flow by venue, Flow by size: 2026-12-04); the header's keys sit under it.
    { id: 'cvd', root: cvd.root, head: cvd.controls, title: t('Flow'), views: [{ id: 'flow', title: t('Flow by venue') }, { id: 'sizes', title: t('Flow by size') }, ...(traderFeed ? [{ id: 'traders', title: t('Flow by trader') }] : []), { id: 'trades', title: t('Tape') }] },
    { id: 'book', root: ladder.root, head: ladder.controls, title: t('Order Book') },
  ]);
  // What the person does to the layout (layouts/actions.ts): the layouts panel, a pane's close button and the edge tab of a closed side pane (the Panels row in the top bar flips the same switches).
  const layouts = new LayoutActions(store, {
    arrangement: () => arrange.arrangement(), apply: a => arrange.apply(a), defaults: () => arrange.defaults(), swapSides: () => arrange.swapSides(),
    env: () => ({ width: window.innerWidth, height: chart.clientHeight || Math.max(400, window.innerHeight - 200), held: scriptRows(store.state) ? ['script' as const] : [] }),
  });
  arrange.onClose = id => { if (id === 'script') script.switchOffPane(); else if (isDepthPane(id)) closeDepthPane(id); else layouts.hide(id, arrange.title(id)); }; arrange.onOpen = id => layouts.setPane(id, true);
  // The positions' pane; its close puts away the pane alone (Karl, 2026-12-16): the circles stay on the map, the Chart deck's button stays lit, and the
  // button's settings bring the pane back (a page whose Plus has gone shows no circles: there the close switches the layer off). It joins the layout after the first `layout()`
  // (below), out of sight until then.
  if (positions) {
    const pane = positionsPane = new PositionsPane(chart, store, heat.view, heat, positions, groupFlows, liveFlows);
    pane.root.hidden = true;
    pane.onHold = () => { sizes.letGo(); };
    pane.flowHeld = () => sizes.held;
    const closeOthers = arrange.onClose;
    arrange.onClose = id => { 
      if (id !== 'positions') { closeOthers(id); return; }
      if (positions.absent === 'locked') { positions.prefs.set({ on: false }); return; }
      positions.prefs.set({ pane: false });
      toast(t('The pane is closed, the positions stay on the chart. The settings beside the PnL positions button bring it back.'), { action: { label: t('Undo'), run: () => { positions.prefs.set({ pane: true }); } } });
    };
    positions.source.listen(() => { heat.invalidate(); pane.invalidate(); positionsToggle?.offer(); syncFavourites(); });
    groupFlows?.subscribe(() => { pane.invalidate(); pane.syncGroups(); });
    liveFlows?.subscribe(() => { pane.invalidate(); });
    positions.listen(() => { heat.invalidate(); });
    positions.prefs.subscribe(() => { layout(); heat.invalidate(); pane.invalidate(); });
    plus().subscribe(() => { groupFlows?.accessChanged(); liveFlows?.accessChanged(); positionsToggle?.sync(); toolbar.syncPositionsAccess(); heat.invalidate(); pane.invalidate(); });
    onLayoutMode(() => { positionsToggle?.sync(); });
  }
  /**
   * A Depth pane's ×: that pane closes and no other (depth-copies.ts `closeDepth`), with an Undo; the last Depth pane is switched off as any pane is
   * (the top bar's Depth button brings it back with its setup).
   */
  const closeDepthPane = (id: string): void => {
    if (!isDepthPane(id)) return;
    const s = store.state, next = closeDepth(id, s.depthFirst, s.depthCopies), name = depthName(copyNumber(id));
    if (!next) { layouts.hide('depth', name); return; }
    layouts.undoable(t('Closed {name}.', { name }), () => store.set(next));
  };
  // A Depth pane's menu offers another Depth pane like it, put right under it (desktop only; at most DEPTH_PANES_MAX in all), and so does a plus
  // beside the menu (`button`: layout.ts), which the page shows and hides with the offer (`refreshPaneItems`, in `layout`).
  arrange.paneItems = id => isDepthPane(id) && !isPhone() && canAddDepth(store.state.depthFirst, store.state.depthCopies) ? [{ id: 'add-depth', label: t('Add a Depth panel'), button: true }] : [];
  arrange.onPaneItem = (id, item) => {
    const s = store.state;
    if (item !== 'add-depth' || !isDepthPane(id) || !canAddDepth(s.depthFirst, s.depthCopies)) return;
    const n = nextCopyNumber(s.depthCopies);
    depthPlaceAfter.set(n, id);
    store.set({ depthCopies: [...s.depthCopies, depthSetupOf(store, id).record(n)] });
  };
  // The panes whose data the Data window holds open it at their set (a Depth pane by its source), for the membership that has the downloads.
  const dataSetOf = (id: string): SetId | null => isDepthPane(id) ? depthSetupOf(store, id).source() === 'liq' ? 'levels' : 'book' : id === 'oi' ? 'oi' : id === 'delta' ? 'flow' : null;
  arrange.paneData = id => { const set = mayDownload() ? dataSetOf(id) : null; return set !== null && coinHas(currentCoin().coin, set); };
  arrange.onPaneData = (id, button) => toolbar.openData(dataSetOf(id) ?? undefined, button);
  /** Where a copy being made goes: right under the pane it was made from (its menu's "Add a Depth panel"). */
  const depthPlaceAfter = new Map<number, string>();
  /** A split's columns each a Depth pane of its own (depth-copies.ts `columnPanes`, worked out again at the press), after the last Depth pane in their order. */
  const addColumnPanes = (): void => {
    const s = store.state, pair = liveSplit(s.liqLevels), plan = pair ? columnPanes(pair, s, liveDepthView(s.liqLevels)) : null;
    if (!plan?.patch || isPhone()) return;
    let after: string = plan.after;
    for (const n of plan.added) { depthPlaceAfter.set(n, after); after = depthCopyId(n); }
    store.set(plan.patch);
  };
  // The levels control's words for the Depth panes (levels-control.ts `levelsOffers`; Karl, 2026-11-27, after the plus beside the menu was not
  // found either): under a split, from the column's button, the Liq levels panel or the first Depth pane, a Depth pane on Levels for each column
  // none draws yet; from a Depth pane otherwise another like it, right under it, as its plus adds. Desktop only, as the copies are; one that
  // would go past DEPTH_PANES_MAX says so when pressed.
  levelsOffers.depth = from => {
    if (isPhone()) return null;
    const s = store.state, pair = liveSplit(s.liqLevels);
    if (pair && (from === null || from === 'depth')) {
      const plan = columnPanes(pair, s, liveDepthView(s.liqLevels));
      if (plan.views.length) return { label: columnPanesLabel(plan.views, pair.split), refused: plan.patch ? null : depthPanesFull(DEPTH_PANES_MAX), run: addColumnPanes };
    }
    if (from === null) return null;
    return { label: t('Add a Depth panel'), refused: canAddDepth(s.depthFirst, s.depthCopies) ? null : depthPanesFull(DEPTH_PANES_MAX), run: () => arrange.onPaneItem(from, 'add-depth') };
  };
  arrange.onView = (id, view) => { if (id === 'cvd' && (view === 'flow' || view === 'trades' || view === 'sizes' || view === 'traders') && store.state.flowView !== view) store.set({ flowView: view }); };
  // Trades reads the tape ring (blocks and each order), the per-second flow the Flow lines hold (any size before the tape) and the recording's
  // large orders (the browser's memory or the local server: free, never an exchange); a click takes the map to an order or a block's time.
  cvd.trades.ring = () => hub.tape;
  cvd.trades.onGoTo = (t0, t1, p0, p1) => heat.focusOn({ t0, t1, p0, p1 });
  cvd.trades.flowOf = (id): FlowLike | undefined => hub.flow.get(id);
  cvd.trades.ensureFlow = (ids, from) => { void hub.ensureFlow(ids, from); };
  cvd.trades.recorded = (until, minUsd) => hub.recentPrints(store.state.markets.flatMap(m => { const id = m.instrumentId ?? m.id; return id ? [id] : []; }), TNS_LOOKBACK_MS, until, minUsd);
  cvd.trades.printsIn = (from, to, minUsd) => hub.printsIn(from, to, minUsd);
  cvd.trades.holes = (ids, from, to) => hub.recordingHoles(ids, from, to);
  cvd.trades.flowHeldFrom = id => hub.flow.heldFrom(id);
  cvd.trades.flowLoads = () => hub.flow.loads;
  cvd.trades.liquidations = () => hub.liquidations;
  cvd.trades.ensureLiquidations = (from, to, minUsd) => hub.ensureLiquidations({ t0: from, t1: to, p0: 0, p1: 0 }, minUsd);
  // A desktop folds its side columns to their edge tabs when the map would be left too little plot (layouts/dock-model.ts `chooseFold`).
  arrange.plotAt = paneW => paneW - weighedGutterAt(paneW, store.state);
  // A pane of the map's column maximized over it (TradingView's, Karl 2026-11-17): a double click on the pane, its button, the map's button in
  // the corner or the Z key; again, or another pane opened or closed, gives the column back. Not while a tool that clicks on the panes is armed.
  arrange.mapAxisH = TIME_H;
  arrange.canMaximize = () => !store.state.rangeTool && !store.state.vwapAnchoring && !store.state.profileAnchoring && !heat.draw?.placing;
  heat.onMaximize = () => arrange.toggleMax('heat');
  toolbar.onMapMax = () => { arrange.toggleMax('heat'); };
  const syncMapMax = (): void => toolbar.setMapMax(arrange.canMax('heat'), arrange.maximized === 'heat');
  // The panes under the map that a maximized pane covers draw nothing meanwhile and put their cards away (TimePane.cover). Delta stays
  // drawn under a maximized map: its drawing works out the CVD divergences the map draws (review r2), and a finger's pin on it is let go
  // so that its card goes (review r3; a mouse's pointer has left it for the map).
  const covers = { bars, sizes, depth, oi, delta, ls, funding, lt, script, ...(positionsPane ? { positions: positionsPane } : {}) } as const;
  const covered = (id: string | null, pid: string): boolean => id !== null && id !== pid && !(pid === 'delta' && id === 'heat');
  arrange.onMaximized = id => { for (const [pid, pane] of Object.entries(covers)) pane.cover(covered(id, pid)); for (const [n, pane] of depthCopies) pane.cover(covered(id, depthCopyId(n))); if (id === 'heat') delta.dismiss(); syncMapMax(); heat.invalidate(); lower(); };
  toolbar.layouts = layouts;
  // `urgent`: every pane at the next frame (the map's window moved by a hand); otherwise in the panes' turns (pane-frames.ts), so the map's own
  // drawing, six or more times a second, no longer makes one frame draw every pane under it.
  const lower = (urgent = false) => { for (const d of depthAll()) d.invalidate(urgent); oi.invalidate(urgent); delta.invalidate(urgent); ls.invalidate(urgent); funding.invalidate(urgent); lt.invalidate(urgent); bars.invalidate(urgent); sizes.invalidate(urgent); script.invalidate(urgent); positionsPane?.invalidate(urgent); cvd.followMap(); };
  // Replay: the map's candle under way is rebuilt from the flow, so flow arriving while paused redraws it too (live, the map has its own pace).
  // The volume profile along the top of the map draws traded volume from the flow too: history that has landed redraws it (a live second
  // does not, `loads`; the map is drawn several times a second while frames come anyway), with the Delta pane hidden as well.
  let stripLoads = hub.flow.loads;
  // The open-interest markets are worked out from the flow and the books on the map, which come after the candles: asked again as they do.
  hub.onFlowChanged = () => { cvd.invalidate(); delta.invalidate(); script.refresh(); const landed = stripLoads !== hub.flow.loads; stripLoads = hub.flow.loads; if (replaying() || (landed && topShown(store.state))) heat.invalidate(); hub.refreshOiMarkets(); };
  // A finger, a mouse drag or the wheel on a pane under the map moves the time axis it shares with the map.
  for (const pane of [depth, oi, delta, ls, funding, lt, bars, sizes, script, ...(positionsPane ? [positionsPane] : [])]) pane.useTimeGestures(heat.timeGestures(), (x, width, e) => heat.timeWheel(x, width, e));
  heat.onFrame = () => lower(); heat.onView = () => lower(true);
  heat.onTopProfile = () => toolbar.openTradedPanel();
  heat.onArrangedChange = () => toolbar.refreshTradedPanel();
  // The panel says what of the profiles has no room, in the room the map had when it was last drawn.
  toolbar.profileRoom = () => heat.profileRoom();
  toolbar.anchoredWindow = () => heat.anchoredWindow();
  toolbar.updateAnchored = () => heat.updateAnchored();
  toolbar.profileAnchorStart = a => heat.profileAnchorStart(a);
  toolbar.profileAnchorBar = at => heat.profileAnchorBar(at);
  heat.onAnchoredWindow = () => toolbar.refreshTradedPanel();
  // The Range tool: a drag on the map, on a pane under it or across the flow column selects, and its panel adds up what happened there.
  const range = new RangeTool(store, hub); range.anchorOf = () => toolbar.rangeButton; range.mapWindow = () => ({ t0: heat.view.t0, t1: heat.view.t1 }); range.liqBox = sel => heat.liqBox(sel);
  heat.range = range; cvd.range = range; for (const pane of [depth, oi, delta, ls, funding, lt, bars, script]) pane.useRange(range);
  toolbar.onRange = () => range.toggle();
  // The PnL positions first in the panel while they are drawn, and the pane's own summary: whole 6-hour blocks (positions/range-card.ts).
  if (positions && positionsPane) {
    const pane = positionsPane, prices = new DayPrices(() => priceTarget(currentCoin(), store.state.marketId, 'perp')?.id ?? '',
      (id, from, to) => hub.source.priceHistory ? hub.source.priceHistory(id, '1h', from, to).then(a => a.candles) : Promise.resolve([]), () => { range.refreshHeld(); heat.invalidate(); });
    positions.priceAt = at => prices.at(at);
    const landed = (): void => { heat.invalidateHover(); if (positions.tracing) { heat.invalidate(); range.refreshHeld(); } };
    positions.priceThen = at => {
      const target = priceTarget(currentCoin(), store.state.marketId, 'perp');
      return target && minutePrice(at, (from, to) => hub.spanRead({ ...target, own: target.id === store.state.marketId }, 60_000, from, to, landed), at => prices.at(at), Date.now());
    };
    const card = new PositionsRange(positions, prices, groupFlows, sel => {
      const s = store.state;
      return selectionPriceMove(sel, range.priceOf(sel), s.candles, TIMEFRAMES[s.candlesTimeframe ?? s.timeframe] ?? 0, pageNow());
    });
    pane.useRange(range); range.lead = card; card.onChosen = () => range.redraw();
    range.useProvider({
      pane: 'positions',
      title: () => positions.prefs.value.view === 'flow' ? t('Market orders') : t('PnL positions'),
      shown: () => positions.paneShown,
      barMs: () => positions.prefs.value.view === 'flow' ? pane.flowBarMs() : BLOCK_MS,
      lines: (sel, shown) => {
        if (positions.prefs.value.view !== 'flow') return card.paneLines(sel);
        card.gone(); // the positions' average entries are no longer said, so the map lets go of their lines
        return pane.flowRangeLines(sel, shown);
      },
    });
    const again = (): void => range.refreshHeld();
    positions.source.listen(again); positions.prefs.subscribe(again); plus().subscribe(again); groupFlows?.subscribe(again); liveFlows?.subscribe(again);
    // A day's lives move its circles, and so do the trades that saw them open first, so the panel counts and lights them anew, for a box as for a stretch of the
    // pane; a box's figures of how they went follow the positions as both tell of them.
    positions.lives?.listen(again); positions.live?.listen(again);
  }
  // A drag in the Delta pane sums up its own candles (range/delta-lines.ts): what it drew, in its own terms.
  const deltaSummary = new DeltaRangeSummary();
  range.useProvider({
    pane: 'delta', title: () => t('Delta'), shown: () => paneOn(store.state, 'delta'), barMs: () => TIMEFRAMES[store.state.timeframe] ?? 3_600_000,
    lines: (sel, shown) => deltaSummary.lines(sel, delta.rangeHeld, shown, deltaHeldKey(store.state, deltaIds(store.state, hub.flow)), pageNow(), store.state.timeZone),
  });
  // A drag in the OI pane sums up its own bars (range/oi-lines.ts): what it drew, and the liquidations the map holds on its markets.
  const oiSummary = new OiRangeSummary();
  range.useProvider({
    // Its bars: the map's longer candles where the pane draws them zoomed out (oi-group.ts), so a drag holds whole drawn candles.
    pane: 'oi', title: () => t('Open interest'), shown: () => paneOn(store.state, 'oi'), barMs: () => oi.rangeHeld?.tfMs ?? TIMEFRAMES[store.state.timeframe] ?? 3_600_000,
    lines: (sel, shown) => oiSummary.lines(sel, oi.rangeHeld, shown, store.state.liquidations.on ? { items: hub.liquidations.items, version: hub.liquidations.version, min: scaledUsd(store.state.liquidations.minUsd), held: hub.liquidationsHeld } : null, oiHeldKey(store.state), pageNow(), store.state.timeZone),
  });
  // A drag in the Bar stats pane sums up its chosen statistics over the candles (range/bars-lines.ts), each by its own rule.
  const barsSummary = new BarsRangeSummary();
  range.useProvider({
    pane: 'bars', title: () => t('Bar stats'), shown: () => paneOn(store.state, 'stats'), barMs: () => TIMEFRAMES[store.state.timeframe] ?? 3_600_000,
    lines: (sel, shown) => barsSummary.lines(sel, bars.rangeHeld, shown, barStatsHeldKey(store.state, heat.footprintMarkets(store.state)), pageNow(), store.state.timeZone, !enabledStats(statsShown(store.state)).length),
  });
  // A drag in the Long/Short pane sums up each venue's readings over the stretch (range/ls-lines.ts), as the pane draws them.
  const lsSummary = new LsRangeSummary();
  range.useProvider({
    pane: 'ls', title: () => t('Long/Short'), shown: () => paneOn(store.state, 'ls'), barMs: () => TIMEFRAMES[store.state.timeframe] ?? 3_600_000,
    lines: (sel, shown) => { const off = !store.state.lsExchanges, ids = off ? [] : lsIds(store.state, hub); return lsSummary.lines(sel, ls.rangeHeld, shown, lsHeldKey(store.state, ids), pageNow(), store.state.timeZone, !ids.length, off, ls.netDrawn); },
  });
  // A drag in the Funding pane sums up the venue it shows over the stretch (range/funding-lines.ts): settled funding by the time each
  // settlement paid for, the funding accruing now apart, the premium's closed readings and on Hyperliquid who opened.
  const fundingSummary = new FundingRangeSummary();
  range.useProvider({
    pane: 'funding', title: () => t('Funding'), shown: () => store.state.show.funding, barMs: () => TIMEFRAMES[store.state.timeframe] ?? 3_600_000,
    lines: (sel, shown) => { const key = funding.rangeKey(store.state); return fundingSummary.lines(sel, funding.rangeHeld, shown, key ?? '', pageNow(), store.state.timeZone, key === null, funding.showsEvery(store.state)); },
  });
  // A drag in the Scripts pane sums up each script drawn in it (range/script-lines.ts): its visible plots of one value a candle over the
  // closed candles, in their own values. It reads only what the pane drew: it never starts a run.
  const scriptSummary = new ScriptRangeSummary();
  range.useProvider({
    pane: 'script', title: () => t('Scripts'), shown: () => scriptRows(store.state), barMs: () => TIMEFRAMES[store.state.timeframe] ?? 3_600_000,
    lines: (sel, shown) => scriptSummary.lines(sel, script.rangeHeld, shown, script.rangeKey(store.state), pageNow(), replaying(), store.state.timeZone, !script.hasRows),
  });
  // Why the order-book panes have no book to read, or '': the Spot / Perp filter leaves none, every venue's chip is off, or their Venues
  // choice counts none (book-markets.ts).
  const noVenue = (s: typeof store.state): string => bookEmptyMessage(s);
  // A drag in the Depth pane sums up its bands over the columns drawn (range/depth-lines.ts): the order book's columns holding every venue, or
  // the liquidation levels' snapshots in force.
  const depthSummary = new DepthRangeSummary();
  range.useProvider({
    pane: 'depth', title: () => t('Depth'), shown: () => firstDepthShown(store.state, isPhone()), barMs: () => 60_000,
    lines: (sel, shown) => depthSummary.lines(sel, depth.rangeHeld, shown, depth.rangeKey(store.state), pageNow(), store.state.timeZone,
      depth.setup.source() === 'liq' ? depth.rangeEmpty(currentCoin().coin) : noVenue(store.state), replaying()),
  });
  /**
   * The Depth panes beyond the first made and taken away as the settings say (depth-copies.ts): each a pane of its own under the map with its
   * own setup, gestures, Range summary and palette; one whose record changed draws again: asked again for another source or other levels, only
   * redrawn for other bands (as the first pane is: `refresh`, `settingsChanged`). Desktop only (a phone shows the first). Whether a copy came or
   * went, which the panes are laid out again for.
   */
  const syncDepthCopies = (): boolean => {
    const want = new Map(store.state.depthCopies.map(c => [c.n, c] as const));
    let changed = false;
    for (const [n, pane] of [...depthCopies]) {
      if (want.has(n)) continue;
      changed = true;
      const id = depthCopyId(n);
      range.dropProvider(id); arrange.removeStrip(id); pane.destroy(); depthCopies.delete(n); copyRecords.delete(n);
    }
    for (const [n, record] of want) {
      const held = depthCopies.get(n);
      if (held) {
        const was = copyRecords.get(n);
        if (was !== record) { if (!was || was.source !== record.source || viewKey(was.levels) !== viewKey(record.levels)) held.refresh(); else held.settingsChanged(); }
        copyRecords.set(n, record); continue;
      }
      changed = true;
      const id = depthCopyId(n), pane = new DepthPane(chart, store, heat.view, hub, copyDepthSetup(store, n));
      depthCopies.set(n, pane); copyRecords.set(n, record);
      pane.setPalette(store.state.theme);
      pane.useTimeGestures(heat.timeGestures(), (x, width, e) => heat.timeWheel(x, width, e));
      pane.useRange(range);
      const summary = new DepthRangeSummary();
      range.useProvider({
        pane: id, title: () => pane.title, shown: () => store.state.show.depth && !isPhone() && depthCopies.has(n), barMs: () => 60_000,
        lines: (sel, shown) => summary.lines(sel, pane.rangeHeld, shown, pane.rangeKey(store.state), pageNow(), store.state.timeZone,
          pane.setup.source() === 'liq' ? pane.rangeEmpty(currentCoin().coin) : noVenue(store.state), replaying()),
      });
      // A copy's × closes it alone (`closeDepthPane`), as the tip says.
      arrange.addStrip({ id, root: pane.root, height: 132, min: 70, head: pane.header, closeLabel: t('Close this panel') }, depthPlaceAfter.get(n) ?? null);
      depthPlaceAfter.delete(n);
      pane.cover(arrange.maximized !== null && arrange.maximized !== id);
    }
    return changed;
  };
  // A drag in the Liquidity Tracker pane sums up its drawn bids and asks over the windows holding every venue asked for (range/lt-lines.ts).
  const ltSummary = new LtRangeSummary();
  range.useProvider({
    pane: 'lt', title: () => t('Liquidity Tracker'), shown: () => store.state.show.lt, barMs: () => lt.rangeHeld?.stepMs ?? 60_000,
    lines: (sel, shown) => ltSummary.lines(sel, lt.rangeHeld, shown, lt.rangeKey(store.state), pageNow(), store.state.timeZone, noVenue(store.state), replaying()),
  });
  toolbar.onRecenter = () => { heat.fit(); ladder.recenter(); };
  // The countdown under the price tag: a redraw a second when nothing else draws the map.
  window.setInterval(() => heat.tick(), 1_000);
  // Replay (replay/): its bar sits on the map; the map is drawn as it plays and the panes under it follow its frames.
  const replayBar = new ReplayBar(store, { redraw: () => heat.invalidate(), placeAt: t => heat.placeAt(t), live: () => toolbar.onRecenter() });
  heat.root.append(replayBar.root);
  toolbar.goTo = {
    replay: t => replayBar.start(t),
    centre: () => (heat.view.t0 + heat.view.t1) / 2,
    earliest: () => ({ depth: hub.depthSince() > 0 ? hub.depthSince() : null, candles: store.state.candles[0]?.[0] ?? null, plus: hub.older && plusEnt() >= PLUS_ENT ? PLUS_LEVELS_FROM : null,
      levels: currentCoin().coin === 'BTC' && liqLevelsUrl() ? sharedLiqHistory().index?.first ?? null : null }),
    go: t => heat.goTo(t),
    live: () => { if (replaying()) replayBar.stop(); else toolbar.onRecenter(); },
  };
  // A phone's member pop-up opens what it lists, in the view it is found in (plus/doors.ts). All are BTC's, so on another coin the lines are words.
  const doors = plusDoors({ store, dock, heat, views, argus: () => { toolbar.openInner('argus'); }, data: () => { toolbar.openData(); } });
  setPlusDoors(() => { doors.hush(); return !isPhone() || currentCoin().coin !== BTC.coin ? null : doors; });
  hub.onWhaleChanged = () => toolbar.refreshOpenPanel();
  toolbar.onSelectMarket = id => store.set({ marketId: id });
  toolbar.onVenuesApplied = () => { void hub.refreshMarkets(); window.setTimeout(() => void hub.refreshMarkets(), 15_000); };
  const sounds = new Sounds(store); toolbar.attachSounds(sounds); sounds.start(); cvd.trades.sounds = sounds; views.feel = () => sounds.knob;
  // Sounds the panels may make about what happens in them (flow bursts, walls, the balance, the depth, candle closes); the bursts are also marked on the flow column.
  // The depth sound's baseline (hours of minute columns, read as the page opens) waits for the map's first columns, or 15 s where the map draws
  // none (a phone's Tape): read beside them, its hours held the server and the page's connections and the map came seconds later.
  const mapFirst = Promise.race([hub.columnsArrived, new Promise<void>(resolve => setTimeout(resolve, 15_000))]);
  const alerts = new Alerts(store, hub.flow, sounds.engine, Date.now, (ids, from) => { void hub.ensureFlow(ids, from); }, (ids, from, to) => mapFirst.then(() => hub.source.columns(ids, from, to, 60_000)));
  toolbar.attachAlerts(alerts); alerts.start();
  // Notify (notify/): the alerts as a pop-up on this computer and as messages to a phone, sent by this tab while it holds the coin's role.
  const notify = new Notify(currentCoin().coin, () => store.state.mark.price);
  alerts.out = notify;
  // RTB: footprint signal alerts fire through the panel machinery above, loading their footprint bars only while a switch is on.
  alerts.footprint = new FootprintAlerts({
    state: () => store.state, startedAt: Date.now(), coin: () => currentCoin().coin, markets: s => heat.footprintMarkets(s),
    load: footprintLoadForSignals(hub), // RTB: signal carried to the server route
    prints: { book: () => hub.prints, revision: () => hub.printsRevision, printsFrom: (from, to) => hub.printsFrom(from, to), printsWithin: (from, to) => hub.printsWithin(from, to) },
    hub, sourceNow: () => hub.sourceNow(), // RTB: hand the hub to the alert print loader when the alerts are made, before the map's first frame
    canRun: () => store.state.sounds.on || alerts.out?.sends('footprint') === true,
    fire: a => alerts.footprintAlert(a.at, a.kind === 'exhaustion' ? 'footprint-exhaustion' : a.kind === 'unusual' ? 'footprint-unusual' : 'footprint-orders', a.side, a.text, a.key, () => a.size),
  });
  // A script's alerts sound through the same Sounds switch, cap and list as the panels'.
  script.onAlert = a => alerts.script(Date.now(), a.text, a.sound, a.key);
  alerts.onChange = () => cvd.invalidate(); cvd.events = alerts.bursts;
  // The drawing tools (draw/): levels, zones, lines and notes on the map, each coin's kept in this browser. The map hands them the pointer
  // first and paints them; their bar sits under the map's corner buttons (along its foot on a phone).
  const draw = new DrawController({
    view: heat.view, plotW: () => heat.plotW, plotH: () => heat.plotH,
    candleAt: x => heat.candleAt(x), closesOnly: () => store.state.chartType === 'line', wallsAt: x => heat.wallsAt(x), restingAt: price => heat.restingAt(price),
    mark: () => store.state.mark.price, coin: () => currentCoin().coin, now: pageNow, replaying, settings: () => store.state.draw,
    reveal: () => store.set({ draw: { ...store.state.draw, shown: true } }),
    disarmOthers: () => { if (store.state.rangeTool) range.stop(); if (store.state.vwapAnchoring) store.set({ vwapAnchoring: false }); if (store.state.profileAnchoring) store.set({ profileAnchoring: false }); },
    focus: box => heat.focusOn(box),
    inspect: box => { range.begin({ t: box.t0, p: box.p0 }); range.end({ t: box.t1, p: box.p1 }, false); },
    alert: (text, key) => alerts.drawing(Date.now(), text, key),
    redraw: () => heat.invalidate(),
  }, browserStore());
  heat.draw = draw;
  toolbar.attachNotify(notify, draw);
  /** The chart market's book's newest time seen: the bells' heartbeat moves on only when it does (`draw.alive`). */
  let bookStamp = 0;
  const drawBar = new DrawBar(draw, {
    settings: () => store.state.draw, setSettings: patch => store.set({ draw: { ...store.state.draw, ...patch } }),
    palette: () => paletteOf(store.state.theme), mark: () => store.state.mark.price, restingAt: price => heat.restingAt(price), replaying, redraw: () => heat.invalidate(),
  });
  heat.root.append(drawBar.rail, drawBar.editor, drawBar.say, drawBar.phoneButton);
  heat.onDrawFrame = f => drawBar.place(f);
  toolbar.setDrawButton(drawBar.button);
  toolbar.onPreviewChartType = id => { heat.previewChartType = id; heat.invalidate(); };
  heat.onDrawn = drawn => toolbar.setDrawn(drawn);
  toolbar.onPreviewHeatScale = scale => heat.previewScale(scale);
  toolbar.onWarmHeatScales = hold => heat.warmScales(hold);
  toolbar.onHeatPanelClose = () => heat.heatPanelClosed();
  hub.onPrints = fresh => { if (replaying()) return; sounds.feed(fresh); cvd.flash(fresh); };
  hub.onPrintsChanged = () => { heat.invalidate(); range.refreshHeld(); };
  // The trade dust: asked for while the bubbles and their Live trades switch are both on; arrivals redraw the dust alone.
  // The Candle view's trail reads the same orders, so they are asked for while it is shown whatever the bubbles' switches say.
  // A phone's Tape tab shows the list of every order unless the chart was chosen (Karl, 2026-11-14: the new tape is the default).
  const tapeList = (): boolean => dock.tab === 'candle' && store.state.phoneTape === 'list';
  const candleShown = (): boolean => !inMacro() && dock.tab === 'candle' && isPhone() && store.state.phoneTape === 'chart';
  const liqShown = (): boolean => !inMacro() && dock.tab === 'liq' && isPhone();
  // The Liq tab shown keeps every group's levels loaded, so its buttons draw at once (liq-chips.ts `WARM_VIEWS`), and what it draws counts as drawn
  // (`phoneDrawnViews`: the candles start at its columns' snapshots too); the map beside it asks the same.
  const showLiq = (): void => { const on = liqShown(); setWarmViews(on ? WARM_VIEWS : []); setPhoneDrawn(on ? s => phoneDrawnViews(s, plusOn()) : null); liq.setShown(on); if (!on) rim.drop(); };
  // The Flow tab fills the area as the Tape does, and the Book held upright: the map is covered under them (what the Flow draws ends now, whatever the map's window is).
  const mapCovered = (): boolean => inMacro() || (isPhone() && (liqFull.on || fillsArea(dock.tab, axisOf(layoutMode()))));
  // The Liq tab's ladder over a phone's whole page (phone-full.ts): the stylesheet puts the page's bars away, and the map beside it held sideways is covered too.
  const liqFull = new PhoneFull({
    allowed: () => liqShown() && !liq.root.classList.contains('other-coin'), history,
    apply: on => { if (on) document.documentElement.dataset.full = 'liq'; else delete document.documentElement.dataset.full; liq.setFull(on); coverPanes(); glass.moved(); },
  });
  liq.onFull = () => liqFull.toggle();
  window.addEventListener('popstate', () => liqFull.popped());
  window.addEventListener('keydown', e => { if (e.key === 'Escape' && liqFull.on && !e.defaultPrevented && !document.querySelector('dialog[open]')) { e.preventDefault(); liqFull.leave(); } });
  // The glass around the chart (glass/ui-glass.ts): lit by the large orders where the map shows them.
  const glass = new UiGlass((price, t) => heat.liveSpot(price, t), () => hub.tape);
  cvd.onLargeFlow = (x, y, usd) => { glass.pulse(x, y, usd, scaledUsd(100_000), usd > 0 ? 0 : 1); feedOrder(x, y, usd, scaledUsd(100_000)); };
  glass.onWave = strength => toolbar.flashWaves(strength);
  glass.setStrength(store.state.waveStrength);
  glass.setGlass(store.state.glass);
  glass.setHand(store.state.hand);
  // Blurred backdrop for frosted pop-up panels: the live heatmap canvas and its window box (null while hidden or covered on a phone).
  glass.backdrop = () => {
    if (!inMacro() && (heat.root.hidden || mapCovered())) return null;
    const canvas = inMacro() ? views.page?.chart.base : heat.gl.canvas;
    if (!canvas) return null;
    if (canvas.width < 1 || canvas.height < 1) return null;
    const r = canvas.getBoundingClientRect();
    return r.width >= 1 && r.height >= 1 ? { canvas, box: { x: r.left, y: r.top, w: r.width, h: r.height } } : null;
  };
  // A phone's Liq tab: the border of its ladder is lit by liquidations as they come in (glass/liq-rim.ts).
  glass.rimBox = () => liq.rimBox(); liq.onMoved = () => glass.moved();
  const rim = new LiqRim({
    shown: () => liqShown() && glass.showing && liq.ladder() !== null && !document.hidden && !replaying(),
    newest: () => hub.tape?.segments.at(-1)?.to ?? null, min: () => scaledUsd(RIM_MIN_USD),
    height: price => { const f = liq.ladder(); return f ? rimHeight(price, f) : 0.5; }, light: lights => glass.rim(lights),
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) rim.drop(); else rim.woken(); });
  // The chrome turns see-through once the glass can draw behind it: its programs are built beside the page, and it says so itself then.
  const applyMaterial = (): void => {
    const applied = applyLook(store.state.theme, store.state.look, true, store.state.material);
    glass.setPalette(applied.palette, applied.chrome.face);
    glass.setOn(store.state.material === 'glass'); liq.setRim(store.state.material === 'glass'); if (store.state.material !== 'glass') rim.drop();
    document.documentElement.dataset.material = glass.showing ? 'glass' : 'solid';
    if (glass.showing) document.documentElement.dataset.glass = store.state.glass.kind;
    else delete document.documentElement.dataset.glass;
  };
  // Where the page stays slow with Waves on, Waves goes off by itself, once, and says so: put back by hand, it stays.
  // Not behind an open Design Studio, whose own waves stop by themselves there (glass/sheet-waves.ts).
  const slowGuard = new SlowGuard({
    watching: () => glass.showing && !store.state.wavesKept && !sheetTakes(),
    slow: () => {
      store.set({ material: 'solid', wavesKept: true });
      toast(t('Waves turned itself off: the page was running slowly.'), { ms: 15_000, action: { label: t('Turn it back on'), run: () => store.set({ material: 'glass' }) } });
    },
  });
  // On a phone the Tape keeps the market's orders from the page's opening, whichever tab shows, so the ring runs there always.
  // The book's cues read the tape for the contact ripples and for what traded beside a change (the hover), so they want it whether or not the ripples are on.
  // The Tape list wants the tape while it is on screen: its column shown and not folded, in its view (a phone's Tape tab showing the list).
  const tradesShown = (): boolean => !cvd.root.hidden && !cvd.covered() && cvd.activeView === 'trades';
  const tapeWanted = (): boolean => (store.state.show.bubbles && store.state.tradeBubbles.live) || candleShown() || store.state.material === 'glass' || isPhone() || (store.state.show.book && store.state.ladderCues.look !== 'off') || tradesShown();
  // The map is covered while a view that fills the area shows, and the book while any tab but its own does (the Tape draws its own): they draw nothing then, and catch up when they show again.
  const coverPanes = (): void => { const covered = mapCovered(); heat.setSuspended(covered); hub.mapCovered = covered; ladder.setSuspended(inMacro() || (isPhone() && dock.tab !== 'book')); };
  // A phone shows one tab at a time: the flow column shows only on the Flow tab (its lines) and the Tape tab (its list), and draws nothing and
  // asks nothing behind another. Its view is the tab's, never the saved one.
  cvd.covered = () => inMacro() || (isPhone() && !(dock.tab === 'flow' || tapeList()));
  // A phone's Tape tab is the Tape; its Flow tab is By venue, By size or By trader, as its three keys choose (`phoneFlow`; Karl, 2026-11-29 and 2026-12-23).
  cvd.phoneView = () => isPhone() ? (dock.tab === 'candle' ? 'trades' : store.state.phoneFlow) : null;
  // The stylesheet shows the Tape tab's list or chart by `main[data-tape]`; the top bar's switch shows on that tab alone.
  // The toolbar is told the tab too: a phone's Settings sheet holds what applies to the tab on screen (sheet-plan.ts), and opens its pane's own.
  const syncTapeTab = (): void => { main.dataset.tape = store.state.phoneTape; toolbar.setTapeView(isPhone() && dock.tab === 'candle' ? store.state.phoneTape : null); toolbar.setTab(dock.tab); };
  // By trader has none: its one choice is a row of keys in the tab itself.
  toolbar.ownSettings = tab => tab === 'book' ? () => ladder.openSettings() : (tab === 'flow' && cvd.activeView !== 'traders') || (tab === 'candle' && store.state.phoneTape === 'list') ? () => cvd.openSettings() : null;
  toolbar.showMap = () => dock.select('map');
  // The price of a day ago, for the change beside the price in a phone's bar: the chart market's own, or Binance's where the page cannot read it.
  const dayAgo = new DayAgo(async (id, from, to) => {
    for (const market of new Set([id, priceTarget(currentCoin(), id, 'perp')?.id ?? id])) {
      const answer = await hub.source.priceHistory?.(market, DAY_BAR, from, to).catch(() => null);
      if (answer?.candles.length) return answer.candles;
    }
    return [];
  }, () => toolbar.quote.refresh());
  toolbar.quote.dayAgo = now => dayAgo.at(store.state.marketId, now);
  dock.onChange = () => { syncMore(); liqFull.sync(); candle.setShown(candleShown()); showLiq(); coverPanes(); cvd.viewChanged(); hub.setTape(tapeWanted()); syncTapeTab(); glass.moved(); };
  syncTapeTab();
  hub.setTape(tapeWanted());
  if (asksForMacro(location.search)) void views.go('macro', undefined, true);
  hub.onTape = () => { heat.tapeArrived(); candle.tapeArrived(); glass.tapeArrived(); ladder.tapeArrived(); cvd.trades.tapeArrived(); feedTape(hub.tape, (price, t) => heat.liveSpot(price, t), scaledUsd(50_000)); };
  // The column shown or hidden, folded or its view changed: the tape is wanted again or not, and a list that now shows reads the ring.
  cvd.onVisibility = () => { hub.setTape(tapeWanted()); };
  // The hooks are in: the column's lists follow the tab now. Its constructor asked before they were, so a phone that opens on the Map kept the
  // Tape list on behind it until the page's series had loaded (r16, 2026-11-14), and for good if that load failed.
  cvd.viewChanged();
  applyMaterial();
  // Trades recovered from a venue's history (the browser engine): no flow burst is sounded over them.
  hub.onRecovered = (id, _from, to) => { alerts.recovered.set(id, Math.max(alerts.recovered.get(id) ?? 0, to)); };
  hub.onLiveLiquidations = fresh => { if (replaying()) return; sounds.feedLiquidations(fresh); rim.take(fresh); };
  hub.onLiquidationsChanged = () => { heat.invalidate(); range.refreshHeld(); cvd.trades.liquidationsChanged(); };
  // Candles that came after the first frame (an exchange blocked here, the reference market read once known) are framed, unless the map was moved.
  // A refill frames the map only while nobody has moved it since it was last framed: not under a hand, a drawing being placed or a zoom of one's own.
  // The long history's reach usually comes before the first frame; when it comes after, it frames the map again on the same terms.
  hub.onDepthFrom = () => { if (store.state.followLive && heat.untouched && heat.view.t1 > heat.view.t0) { heat.fit(); lower(); } };
  hub.onSeriesRefilled = () => { if (store.state.followLive && heat.untouched) heat.fit(); lower(); };
  toolbar.keyHistory = hub.keyHistory;
  toolbar.liqSource = hub.liqLevels;
  toolbar.profileHistory = barMs => hub.profileHistory(barMs);
  toolbar.whaleInfo = () => ({ since: hub.whale?.since ?? null, state: hub.whaleState, browser: source.kind === 'browser' });
  toolbar.rollingReach = days => heat.rollingReach(days);
  toolbar.vwapMarkets = () => heat.vwapMarketStates();
  toolbar.ruleStart = rule => heat.ruleStart(rule);
  toolbar.anchorDrawnFrom = (id, at) => heat.anchorDrawnFrom(id, at);
  toolbar.tpoInfo = () => heat.tpoInfo();
  heat.onRollingReach = () => toolbar.refreshOpenPanel();
  // Placing an anchor, the VWAP's or the profile's: where a moment on the map would put it (the start of its candle; the profile's on its five
  // minutes), or why it cannot go there (the empty future, further back than it reaches: a word, and the tool stays armed; it disarmed
  // silently, and a VWAP anchor older than two months was saved and never drawn: a user, 2026-11-10).
  const anchorSpot = (at: number): { start: number } | { refused: string } => {
    // The start of the candle drawn there: zoomed out, a longer one made of the chart's (heat-pane `drawnTf`), as its preview shows.
    const s = store.state, tf = heat.drawnTf(s), now = Date.now(), vwap = s.vwapAnchoring;
    const start = vwap ? candleStartAt(at, tf) : heat.profileAnchorAt(at, s);
    if (start > now) return { refused: t('No candle there yet.') };
    if (start < now - (vwap ? ANCHOR_REACH_MS : PROFILE_ANCHOR_REACH_MS)) return { refused: vwap ? t('Too far back: an anchor reaches ten years.') : t('Too far back: the columns reach two years.') };
    return { start };
  };
  // Put the anchor there: a VWAP one added, or the one being moved (its Move) put there and fixed from now on; the profile's set (one a coin).
  const placeAnchor = (start: number): void => {
    const s = store.state, coin = currentCoin().coin;
    if (s.vwapAnchoring) {
      const vwap = { ...s.vwap, on: true }, move = s.anchorMove;
      // The anchor being moved was removed meanwhile (its row's x, Undo elsewhere): placing stops, said as what happened.
      if (move && !s.vwap.anchors[coin]?.some(a => a.id === move)) { store.set({ vwapAnchoring: false, anchorMove: null, anchorPreview: null }); toast(t('That anchor was removed, so there is nothing to move.')); toolbar.refreshOpenPanel(); return; }
      const next = move ? changeAnchor(vwap, coin, move, { at: start }) : withAnchor(vwap, coin, { at: start }, Date.now());
      // Refused (another anchor starts on that candle, or the coin has six already): said, never a silent disarm (the advisor, 2026-11-11);
      // on a taken candle the tool stays armed for another.
      if (next === vwap) {
        const full = !move && (s.vwap.anchors[coin]?.length ?? 0) >= MAX_ANCHORS;
        if (full) { store.set({ vwapAnchoring: false, anchorMove: null, anchorPreview: null }); toast(t('Up to six anchors: remove one to add another.')); toolbar.refreshOpenPanel(); }
        else { store.set({ anchorPreview: null }); toolbar.anchorHint(t('An anchor starts on that candle already: choose another.')); }
        return;
      }
      // The anchor as it was, read before the store takes the move (the store's state object is changed in place).
      const was = move ? s.vwap.anchors[coin]?.find(a => a.id === move) : undefined;
      store.set({ vwap: next, vwapAnchoring: false, anchorMove: null, anchorPreview: null });
      if (move && was) {
        // A move by a candle has its Undo, as a move by date has (Sol, review round 2); the editor's typed date is let go, or Undo would bring
        // the anchor back to where that draft was typed and the draft with it (round 3).
        closeAnchorEditor(move); forgetDraft(`vwap-anchor-${move}`);
        const now = next.anchors[coin]!.find(a => a.id === move)!;
        const label = was.rule ? ruleName(was.rule) : `${t('AVWAP')} ${anchorDate(was.at!)}`;
        toolbar.refreshOpenPanel();
        toast(t('{line} moved to {time}.', { line: label, time: clockYear(start) }), { ms: 8_000, action: { label: t('Undo'), run: () => {
          const back = putBackAnchor(store.state.vwap, coin, now, was);
          if (back === store.state.vwap) { toast(t('Not undone: the anchor has changed since.')); return; }
          store.set({ vwap: back }); toolbar.refreshOpenPanel();
        } } });
        return;
      }
    } else if (s.profileAnchoring) {
      store.set({ traded: withProfileAnchor({ ...s.traded, columns: 'anchor' }, coin, { at: start }), profileAnchoring: false, anchorPreview: null, show: { ...s.show, traded: true } });
    }
    dismissToast(); toolbar.refreshOpenPanel();
  };
  // A click with a mouse places at once: the dashed line under the pointer showed where.
  heat.onAnchor = at => { const spot = anchorSpot(at); if ('refused' in spot) toolbar.anchorHint(spot.refused); else placeAnchor(spot.start); };
  heat.onProfileAnchor = heat.onAnchor;
  // A tap on a touch screen, or the arrow keys, only shows where (Sol, 2026-11-11: a finger covers the candle it lands on): Place here puts it
  // there, another tap or arrow moves it, Cancel stops.
  const previewAnchor = (at: number): void => {
    const spot = anchorSpot(at);
    if ('refused' in spot) { toolbar.anchorHint(spot.refused); return; }
    store.set({ anchorPreview: spot.start });
    toast(`${clockYear(spot.start)} ${zoneName(store.state.timeZone, spot.start).replace(/-/g, '\u2011')}`, { ms: 120_000, actions: [
      { label: t('Place here'), run: () => placeAnchor(spot.start) },
      { label: t('Cancel'), run: () => store.set({ vwapAnchoring: false, profileAnchoring: false, anchorPreview: null }) },
    ] });
  };
  heat.onAnchorPreview = previewAnchor;
  hub.onTraded = () => heat.invalidate();
  hub.onAbsorptionChanged = () => { heat.invalidate(); range.refreshHeld(); };
  toolbar.absorptionInfo = () => heat.absorptionThresholdText();
  // Hovering a theme or design in the Appearance Studio shows it everywhere without saving it; Cancel puts the saved look back.
  const previewLook = (theme: string, look: LookSettings, persist: boolean): void => {
    const { palette, resolved, chrome } = applyLook(theme, look, persist, store.state.material);
    glass.setPalette(palette, chrome.face); meter.setStyle(resolved.fps);
    for (const p of themedAll()) p.setPalette(theme);
    toolbar.previewTheme(theme);
  };
  toolbar.onPreviewTheme = id => previewLook(id ?? store.state.theme, store.state.look, id === null);
  toolbar.onPreviewLook = snap => previewLook(snap ? snap.theme : store.state.theme, snap ? snap.look : store.state.look, snap === null);
  toolbar.miniature = createLookLive({ store, hub, heat, venues: () => venuesLive });
  heat.onStats = () => toolbar.sync(store.state, heat.window, heat.drawnScale);
  toolbar.liqScaleOf = () => heat.liqMapScale;
  // A backup restored as this page started (backup.ts): said once.
  const restored = restoreResult();
  if (restored) toast(restored === 'ok' ? restoreSaid() || t('The backup was restored.') : t('This browser did not let the page restore the backup: nothing was changed.'), { ms: 8_000 });
  window.addEventListener('storage', e => {
    // Another tab restored a backup: this one holds the setup from before in memory, and anything it wrote (its settings, its scripts, the panes'
    // sizes) would undo part of the restore. Nothing but memory is lost by starting again, so it reloads, and opens with the restored setup.
    if (e.key === RESTORED_KEY) { store.stopSaving(); window.location.reload(); return; }
    // (No name: everything was cleared.)
    if (e.key === KEYS_KEY || e.key === null) keysFromStorage();
    // Another tab opened What's new: the dot goes here too.
    if (e.key === SEEN_KEY) newsSeen.reread();
    // Another tab made, changed or deleted a theme of one's own: known here too, and drawn again where it is the one on the screen; a deleted one
    // leaves the page for the built-in Light or Dark of its kind, as Delete does in the tab it was deleted in (docs/guides/your-setup.md), and the
    // light-or-dark key forgets it.
    if (e.key === CUSTOM_THEMES_KEY && store.saving) {
      registerCustomThemes(loadCustomThemes());
      const s = store.state, alive = resolveThemeId(s.theme) === s.theme, slots = slotsFor(s.themeSlots, s.theme);
      const theme = alive ? s.theme : s.themeSlots.dark === s.theme ? 'dark' : 'light';
      if (s.theme.startsWith('custom-') || slots.light !== s.themeSlots.light || slots.dark !== s.themeSlots.dark) store.set({ theme, themeSlots: slotsFor(slots, theme) });
    }
  });

  // What reaches a member while the page is closed (away/): its code comes with the first pass, and nobody else loads any of it. A press on such a message leads here.
  let awayBegun = false;
  const beginAway = (): void => {
    if (awayBegun || !plus().known) return; awayBegun = true;
    void lazy(() => import('./away/start.ts')).then(m => {
      if (!m) { awayBegun = false; return; }
      m.startAway({ notify, show: {
        // Argus is Bitcoin's: another coin's page opens again on that, and the address says what to go on with there.
        argus: async () => { if (currentCoin().coin !== BTC.coin) { history.replaceState(history.state, '', `${location.pathname}${location.search}#ring-argus`); switchCoin(BTC.coin); return true; } await views.go('live'); closePanel(); return toolbar.openInner('argus'); },
        compass: async () => { await views.go('macro', undefined, false, true); if (views.now !== 'macro' || !views.page) return false; await views.page.openCompass(); return true; },
      } });
    });
  };
  if (plusTiers()) { plus().subscribe(beginAway); beginAway(); }

  // An address like #guide/mirror opens the guide there.
  const fromAddress = (): void => { if (/^#guide/.test(location.hash)) void lazy(() => import('./guide/guide.ts')).then(m => m?.openFromAddress()); };
  fromAddress(); window.addEventListener('hashchange', fromAddress);

  // The screenshot tool is fetched a few seconds in, so a deploy while the page is open cannot leave it asking for a file that is gone.
  window.setTimeout(() => preload(() => import('./screenshot/editor.ts')), 5_000);
  // The Plus window too while Plus is sold: pressed while the page's own server sent the chart's history, it opened 11 s later (2026-12-07).
  if (plusTiers()) window.setTimeout(() => preload(() => import('./plus/sheet-entry.ts')), 5_000);
  if (plusTiers()) window.setTimeout(greetPlus, 4_000);
  // A tab goes on with the build it was opened with: when the site serves a newer one, the page says so, quietly prewarms its changed
  // startup assets into the browser cache, and only the person reloads (update-check.ts, update-notice.ts).
  const update = watchBuild((meaning, deployed) => toolbar.answerBuild(meaning, deployed), document, {
    prewarm: {
      language,
      includeFeedsWorker: () => source.kind === 'browser',
      mayOffer: () => toolbar.mayOfferBuild(),
    },
  });
  toolbar.onDismissBuild(() => update.cancelPrewarm());

  // The keyboard shortcuts (shortcuts.ts: the table, and when a key is left alone).
  // Placing an anchor (the VWAP's or the profile's), from the keyboard: Esc stops, the arrows step the candle it would take (from the one under
  // the pointer, or the newest), Enter puts it there. Not while a field, a window or a menu has the keys, nor with a modifier held. It runs
  // before the panels' own keys, so Esc stops the placing and leaves the panel open (a second Esc closes it; Sol, review 2026-11-11).
  window.addEventListener('keydown', e => {
    if (inMacro()) return;
    const placing = store.state.vwapAnchoring || store.state.profileAnchoring, field = document.activeElement instanceof HTMLInputElement || document.activeElement instanceof HTMLSelectElement || document.activeElement instanceof HTMLTextAreaElement;
    if (!placing || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || field || document.querySelector('dialog[open], .menu, .look-studio-host') !== null) return;
    // The arrows and Enter only where the keyboard is on the page itself, the chart, or a "Click a candle" button: any other control keeps
    // its keys (a pane splitter its arrows, a button or a toast's its Enter; Sol, review round 2). Esc stops placing wherever it is.
    const active = document.activeElement, neutral = !active || active === document.body || active instanceof HTMLCanvasElement || (active instanceof HTMLElement && active.dataset.placing === 'true');
    if (e.key !== 'Escape' && !neutral) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); store.set({ vwapAnchoring: false, profileAnchoring: false, anchorMove: null, anchorPreview: null }); dismissToast(); toolbar.refreshOpenPanel(); return; }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault(); e.stopImmediatePropagation();
      const s = store.state, from = s.anchorPreview ?? (s.hover?.source === 'heat' ? s.hover.t : s.candles.at(-1)?.[0] ?? Date.now());
      // A step is a candle drawn, or the profile's bar there where that is longer (hours past 21 weeks).
      const tf = s.vwapAnchoring ? heat.drawnTf(s) : Math.max(heat.drawnTf(s), ANCHOR_BAR_MS, heat.profileAnchorBar(from));
      previewAnchor(from + (s.anchorPreview === null ? 0 : e.key === 'ArrowLeft' ? -tf : tf));
      return;
    }
    if (e.key === 'Enter' && store.state.anchorPreview !== null) { e.preventDefault(); e.stopImmediatePropagation(); placeAnchor(store.state.anchorPreview); }
  }, true);
  window.addEventListener('keydown', e => {
    // The Macro view has keys of its own (macro/page.ts).
    if (inMacro()) return;
    // The drawing tools' keys first (Esc, Delete, Undo and Redo), when no field or window has them.
    const studioOpen = document.querySelector('.look-studio-host') !== null;
    const inPanel = studioOpen || (document.activeElement instanceof HTMLElement && document.activeElement.closest('.panel') !== null);
    if (draw.key(e, document.querySelector('dialog[open]') !== null || openedSheet() !== null || inPanel || toolbar.isCustomizingBar)) { e.preventDefault(); return; }
    const hit = matchShortcut(e, document.querySelector('dialog[open]') !== null || studioOpen || toolbar.isCustomizingBar, shortcuts());
    if (!hit) return;
    // The map's menu opens only while the map has the keyboard; elsewhere the key is the browser's or the control's.
    if (hit.action.kind === 'menu') { if (heat.keyMenu()) e.preventDefault(); return; }
    e.preventDefault();
    const a = hit.action;
    if (a.kind === 'timeframe') { store.set({ timeframe: a.tf }); const id = tfControlId(a.tf); if (id) toolbar.noteControlUse(id); }
    else if (a.kind === 'recenter') toolbar.onRecenter();
    else if (a.kind === 'now') heat.jumpToNow();
    else if (a.kind === 'zoom') heat.zoomStep(a.dir);
    else if (a.kind === 'toggle') { store.set(togglePatch(store.state, a.feature)); toolbar.noteControlUse(a.feature); toolbar.refreshOpenPanel(); }
    else if (a.kind === 'fold') { store.set(foldPatch(store.state)); toolbar.noteControlUse('tpo'); toolbar.refreshOpenPanel(); }
    else if (a.kind === 'column') layouts.toggleColumn(a.side);
    else if (a.kind === 'range') range.toggle();
    else if (a.kind === 'draw') drawBar.toggle();
    else if (a.kind === 'goto') toolbar.openGoTo();
    else if (a.kind === 'maximize') { const id = arrange.maximized ?? arrange.pointed; if (id) arrange.toggleMax(id); }
    else if (a.kind === 'screenshot') { toolbar.noteControlUse('shot'); takePicture(); }
    else if (a.kind === 'show') {
      store.set(showPatch(store.state, a.key));
      const id = a.key === 'script' ? 'scripts' : paneControlId(a.key);
      if (id) toolbar.noteControlUse(id);
      toolbar.refreshOpenPanel();
    }
    else if (a.kind === 'step') store.set(timeframePatch(store.state, a.dir));
    else if (a.kind === 'view') void views.go('macro');
    else if (a.kind === 'scope') { store.set(scopePatch(store.state)); toolbar.noteControlUse('scope'); }
    else if (a.kind === 'sounds') { toolbar.toggleSounds(); toolbar.noteControlUse('sound'); toolbar.refreshOpenPanel(); }
    else if (a.kind === 'waves') { toolbar.toggleWaves(); toolbar.noteControlUse('waves'); toolbar.refreshOpenPanel(); }
    else if (a.kind === 'shade') toolbar.flipTheme();
    else if (a.kind === 'coin') { toolbar.noteControlUse('market-pair'); toolbar.openCoins(); }
    else toolbar.openShortcuts();
  });

  // The profile column and axis are narrower on a phone; everything that aligns to them has to redraw when that changes.
  onLayoutMode(() => { liqFull.sync(); layout(); heat.invalidate(); lower(); drawBar.sync(); toolbar.sync(store.state, heat.window, heat.drawnScale); candle.setShown(candleShown()); showLiq(); coverPanes(); hub.setTape(tapeWanted()); syncTapeTab(); glass.moved(); });
  // The columns beside the map: what the corner buttons and the replay bar keep clear of (the map's own pane sets them each frame too).
  const gutters = () => {
    const s = store.state;
    document.documentElement.style.setProperty('--gutter', `${gutter(s)}px`); document.documentElement.style.setProperty('--gutter-left', `${leftGutter(s)}px`);
  };
  const layout = () => {
    const s = store.state;
    gutters();
    // Every pane under the map follows its switch, by the layouts' own map of them: the Funding pane, left out of a list written out by
    // hand here, showed for everyone whatever its switch said (2026-11-07). The Scripts pane is there only for scripts drawn in rows.
    for (const p of strip) { const key = PANE_SHOW_KEY[p.id]; if (key && p.id !== 'script') p.root.hidden = !paneOn(s, key); }
    // The Depth panes (depth-copies.ts): all follow the Depth switch; the first, shown by it above, is left out once closed while copies are left,
    // and on a phone, whose Depth tab shows one pane, only the first is there.
    const depthIds = depthPanes(s.depthFirst, s.depthCopies);
    if (!isPhone() && !depthIds.includes('depth')) depth.root.hidden = true;
    for (const [n, pane] of depthCopies) pane.root.hidden = !s.show.depth || isPhone() || !depthIds.includes(depthCopyId(n));
    script.root.hidden = !scriptRows(s);
    // The positions' pane stands while its layer is on and it was not closed alone, on a desktop (positions/switch.ts), once it has joined the layout.
    if (positions && positionsPane && positionsJoined) positionsPane.root.hidden = !positions.paneShown;
    // The two side panels vanish and return at once: nothing is rebuilt, a hidden column is simply not laid out (a closed one leaves an edge tab).
    // A phone's Tape tab shows the column's list with the column switched off too (its Flow tab goes with the switch): there it stays in the page.
    arrange.sides({ cvd: s.show.cvd || isPhone(), book: s.show.book });
    arrange.rebuild();
    arrange.refreshPaneItems();
    syncMapMax();
    if (s.show.cvd) cvd.invalidate(); if (s.show.book) ladder.invalidate();
    // The Scripts tab, like its pane, is there only for scripts drawn in rows: those on the map need neither.
    // The Liq tab is there while Liquidation levels are on and have an address to be read from; one saved as the tab last
    // left opens only where they are there for the coin on screen (BTC only for now), else the Map does.
    const liqOn = s.liqLevels.on && !!liqLevelsUrl();
    dock.sync({ ...s.show, script: scriptRows(s), liq: liqOn && currentCoin().coin === BTC.coin, tape: s.phoneTapeTab });
    syncMore();
  };
  // The pane a phone has open from its More tab is there while that tab is (store.ts `morePane`): told with the switches, whose listeners it is news to.
  const syncMore = (): void => { const morePane = isPhone() ? dock.borrowed : null; if (store.state.morePane !== morePane) store.set({ morePane, show: { ...store.state.show } }); };
  script.onRowsChanged = () => layout();

  /** A Range selection is being dragged (the `range` subscription below). */
  let rangeDragging = false;
  /** The Bar stats rows the pane was last sized for: which, grouped or not, which kinds folded. */
  let tableShape = `${store.state.barStats.join(',')}|${store.state.barStatOptions.grouped}|${store.state.barStatOptions.folded.join(',')}`;
  // The Flow history sits under the map on a phone's Map tab: switched on from any of its switches there, that tab opens so it is seen.
  let sizesOn = store.state.show.sizes;
  store.subscribe((state, changed) => {
    if (changed.has('show') && state.show.sizes !== sizesOn) { sizesOn = state.show.sizes; if (sizesOn && isPhone()) dock.show('map'); }
    if (changed.has('keepAwake')) wake.set(state.keepAwake);
    // Every time on the page is written from the one setting: say it changed, and have what shows times draw again.
    if (changed.has('timeZone')) { setTimeZone(state.timeZone); heat.invalidate(); lower(); cvd.invalidate(); positionsPane?.syncGroups(); range.refreshHeld(); showStatus(); }
    // Every size on the page is written in the one setting's units (units.ts): say they changed, and have whatever writes sizes draw again
    // (the map asks for its raster in the new units; the Range reads what it holds again).
    if (changed.has('units')) { setUnits(state.units); hub.flow.setCoins(state.units === 'coin'); heat.invalidate(); ladder.invalidate(); lower(); cvd.invalidate(); cvd.trades.redraw(); candle.invalidate(); liq.invalidate(); positionsPane?.syncGroups(); range.refreshHeld(); toolbar.refreshOpenPanel(); }
    if (changed.has('theme') || changed.has('look')) {
      const { palette, resolved, chrome } = applyLook(state.theme, state.look, true, state.material);
      glass.setPalette(palette, chrome.face); meter.setStyle(resolved.fps);
      for (const p of themedAll()) p.setPalette(state.theme);
      toolbar.refitAppearance();
    }
    if (changed.has('material')) { applyMaterial(); slowGuard.settle(); hub.setTape(tapeWanted()); if (state.material === 'glass' && liqShown()) glass.greetRim(); }
    // The page's glass draws its next frame with the new strength; the Tape's reads it with each frame it draws.
    if (changed.has('waveStrength')) { glass.setStrength(state.waveStrength); candle.invalidate(); }
    if (changed.has('glass')) glass.setGlass(state.glass);
    if (changed.has('hand')) glass.setHand(state.hand);
    if (changed.has('cvd')) cvd.settingsChanged();
    if (changed.has('flowView') || changed.has('phoneFlow')) cvd.viewChanged();
    if (changed.has('phoneTapeTab')) layout();
    if (changed.has('ladderLength')) { ladder.invalidate(); ladder.syncControls(); }
    if (changed.has('phoneTape')) { candle.setShown(candleShown()); cvd.viewChanged(); hub.setTape(tapeWanted()); syncTapeTab(); }
    // A venue switched on or off filters the list as its own settings do: drawn again from the top.
    // Trades' own settings and the venues make its rows again; the whale size, a replay and the clock only redraw them.
    if (changed.has('trades') || changed.has('disabledVenues') || changed.has('scope') || changed.has('heatmapSource') || changed.has('markets')) cvd.trades.refresh();
    else if (changed.has('sounds') || changed.has('replay') || changed.has('timeZone')) cvd.trades.redraw();
    if (changed.has('status') || changed.has('connected') || changed.has('mark')) showStatus();
    // The Depth panes beyond the first come and go with their records, before the panes are laid out again (depth-copies.ts).
    const copiesCame = changed.has('depthCopies') && syncDepthCopies();
    // A Depth pane come or gone (the first closed beside a copy too): an open Range summary of it is read again, or gives way to the map's.
    if (copiesCame || changed.has('depthFirst')) range.refreshHeld();
    if (changed.has('show') || changed.has('liqLevels') || copiesCame || changed.has('depthFirst')) layout(); else if (changed.has('traded')) { gutters(); arrange.refit(); }
    // The map's own columns change with the market too (the liquidation column is BTC's, the price axis as wide as its prices).
    if (changed.has('marketId')) arrange.refit();
    if (changed.has('mark') || changed.has('liqLevels')) liq.invalidate();
    if (changed.has('marketId') || changed.has('timeframe')) {
      // A series kept from before is framed the moment it is shown; one read afresh when it comes (framing it again then would undo a pan made meanwhile).
      let framed = false;
      void hub.loadSeries(true, () => { framed = true; heat.fit(); lower(); }).then(() => { if (!framed) heat.fit(); lower(); });
    }
    const venuesChanged = changed.has('disabledVenues') || changed.has('heatmapSource') || changed.has('scope');
    if (venuesChanged) { heat.dataChanged(); cvd.refresh(); }
    // The two order-book panes count the venues switched on (the chips and the filter), the chart market's book or the picks (book-markets.ts):
    // asked again when what they count may have changed, and their Venues controls (an open picker too) show it.
    if (booksAskedAgain(state, changed as ReadonlySet<string>)) { for (const d of depthAll()) d.refresh(); lt.refresh(); }
    if (changed.has('markets')) cvd.invalidate();
    // Open interest added up over the venues switched on: another choice of them is another series. Not the Spot / Perp filter, which
    // open interest does not follow (`oiFlowIds`).
    if (changed.has('oiMarkets') || changed.has('disabledVenues') || changed.has('customMarkets') || (changed.has('markets') && store.state.oiMarkets === 'custom')) void hub.loadOi();
    else if (changed.has('levels') || changed.has('markets') || changed.has('bookGone')) hub.refreshOiMarkets();
    if (changed.has('highlight')) { heat.invalidate(); oi.invalidate(); for (const d of depthAll()) d.invalidate(); sizes.invalidate(); }
    if (changed.has('depthBands') || changed.has('liqBands')) depth.settingsChanged();
    // What the levels show (liquidations, stops, both; whose; take profits) is the Depth pane's Liquidation levels too.
    if (changed.has('depthSource') || changed.has('liqLevels')) depth.refresh();
    if (changed.has('absorption') || changed.has('tradeBubbles') || changed.has('liquidations') || changed.has('keyLevels') || changed.has('traded') || changed.has('vwap') || changed.has('tpo') || changed.has('vwapAnchoring') || changed.has('profileAnchoring') || changed.has('footprint') || changed.has('customMarkets') || changed.has('barStatOptions') || changed.has('barStats') || changed.has('phoneStats')) heat.invalidate();
    // Placing a VWAP anchor, selecting a Range and placing a drawing all take the next press on the map: arming one ends the others.
    if (changed.has('rangeTool') && state.rangeTool && state.vwapAnchoring) store.set({ vwapAnchoring: false });
    // Placing ended, however it ended (placed, Esc, Cancel, another tool): the anchor being moved, if any, is no longer.
    if (changed.has('vwapAnchoring') && !state.vwapAnchoring && state.anchorMove !== null) store.set({ anchorMove: null });
    if ((changed.has('vwapAnchoring') || changed.has('profileAnchoring')) && !state.vwapAnchoring && !state.profileAnchoring && state.anchorPreview !== null) store.set({ anchorPreview: null });
    // The preview line moved by the keys or a tap is drawn at once, not at the pointer's next move (Sol, review 2026-11-11).
    if (changed.has('anchorPreview')) heat.invalidate();
    // Placing ended or begun elsewhere (a toast's Cancel, another tool armed, Esc): the open panel's buttons say so at once (code review).
    if (changed.has('vwapAnchoring') || changed.has('profileAnchoring') || changed.has('anchorMove')) toolbar.refreshOpenPanel();
    // One tool takes the next press on the map at a time: arming the profile anchor ends the VWAP's, the Range tool's and a drawing's, and
    // arming one of those ends it.
    if (changed.has('profileAnchoring') && state.profileAnchoring) { if (state.vwapAnchoring) store.set({ vwapAnchoring: false }); if (state.rangeTool) range.stop(); }
    // On a phone the panel and the Settings sheet cover the map: they make way for the tap that places the anchor.
    if ((changed.has('profileAnchoring') && state.profileAnchoring) || (changed.has('vwapAnchoring') && state.vwapAnchoring)) toolbar.anchorArmed();
    if (((changed.has('rangeTool') && state.rangeTool) || (changed.has('vwapAnchoring') && state.vwapAnchoring)) && state.profileAnchoring) store.set({ profileAnchoring: false });
    if ((changed.has('rangeTool') && state.rangeTool) || (changed.has('vwapAnchoring') && state.vwapAnchoring) || (changed.has('profileAnchoring') && state.profileAnchoring)) draw.disarm();
    if (changed.has('draw')) draw.settingsChanged();
    if (changed.has('draw') || changed.has('theme') || changed.has('replay')) { heat.invalidate(); drawBar.sync(); }
    // A drawing half placed belongs to the chart it was begun on; a level with an alert is watched as the price moves.
    if (changed.has('timeframe') || changed.has('marketId') || changed.has('chartType') || changed.has('replay')) draw.contextChanged();
    // The bells' price: another market or a replay starts it afresh; data that comes while the price stays put keeps the last reading current
    // (a quiet market); a replay hands the sending of the coin's alerts to another open tab of it.
    if (changed.has('marketId') || changed.has('replay')) draw.forgetPrice();
    if (changed.has('replay')) notify.sender.pause(replaying());
    if (changed.has('mark')) draw.markMoved(priceLook(state, pageNow()));
    else if (changed.has('levels')) {
      // Alive only on the chart market's own book: other venues' books or a reloaded history say nothing of its feed, and a crossing in its
      // outage must start afresh, not come late.
      const book = state.levels?.books.find(b => b.id === state.marketId);
      if (book && book.timestamp !== bookStamp) { bookStamp = book.timestamp; draw.alive(pageNow()); }
    }
    if (changed.has('chartType') || changed.has('extremeTags')) heat.invalidate();
    // The candles' own colours: the map, the book's price row and the Tape view's mark are drawn in them (Sol: nothing else asked for a frame).
    if (changed.has('candleColors')) { heat.invalidate(); ladder.invalidate(); candle.invalidate(); }
    // A pane's summary is read again when what it stands for changes (a hidden pane draws nothing to say so; its old snapshot is then stale).
    if (changed.has('absorption') || changed.has('tradeBubbles') || changed.has('liquidations') || changed.has('show') || changed.has('timeZone')
      || changed.has('timeframe') || changed.has('marketId') || changed.has('seriesInstrument') || changed.has('replay')
      || changed.has('lt') || changed.has('disabledVenues') || changed.has('scope') || changed.has('bookMarkets') || changed.has('bookPicks') || changed.has('depthSource') || changed.has('depthBands') || changed.has('liqBands') || changed.has('liqLevels')) range.refreshHeld();
    if (changed.has('tradeBubbles') || changed.has('show')) hub.setTape(tapeWanted());
    if (changed.has('sounds')) heat.invalidate();
    if (changed.has('mark') && state.show.book) ladder.markMoved();
    if (changed.has('levels')) { if (state.show.book) ladder.levelsArrived(); ladder.invalidate(); ladder.syncVenues(); heat.invalidate(); }
    // The cues' look and heat, and a reconnect (what the book showed before it is not compared with what it shows after).
    if (changed.has('ladderCues')) { ladder.cuesChanged(); hub.setTape(tapeWanted()); }
    if (changed.has('connected') || (changed.has('show') && !state.show.book)) ladder.interrupted();
    // Replay starting or ending changes what the book, the flow column and the panes show, whether or not new data arrives.
    if (changed.has('replay')) { rim.drop(); ladder.invalidate(); cvd.invalidate(); heat.invalidate(); lower(); positionsPane?.syncGroups(); }
    if (changed.has('heat')) heat.heatChanged();
    if (changed.has('cellDetails')) heat.cellDetailsChanged();
    if (changed.has('layers') || changed.has('layer') || changed.has('candles') || changed.has('mark') || changed.has('heat') || changed.has('liqMap') || changed.has('show')) heat.invalidate();
    if (changed.has('oi') || changed.has('show')) { oi.invalidate(); bars.invalidate(); sizes.invalidate(); }
    else if (changed.has('oiReading') || changed.has('oiFine')) oi.invalidate();
    if (changed.has('oiChange') || changed.has('oiTable')) oi.settingsChanged();
    if (changed.has('lsTable')) ls.tableChanged();
    // Lines hidden or shown again: drawing only (panes/line-isolate.ts), nothing is read again.
    if (changed.has('hiddenLines')) { ls.invalidate(); funding.invalidate(); }
    // The minute readings NL/NS works candles out on are read while something shown uses them (`fineWant`), whatever the timeframe.
    if (['show', 'oiChange', 'delta', 'timeframe', 'oiParts', 'oiInstrument', 'fundingVenue'].some(k => changed.has(k as never))) void hub.loadOiFine();
    // A script that reads the change in open interest runs again once it lands, not at its next refresh.
    if (changed.has('oi') || changed.has('oiParts')) script.refresh();
    if (changed.has('show')) script.showChanged();
    if (changed.has('lt') || changed.has('ltTable') || changed.has('show') || changed.has('sounds')) lt.refresh();
    if (changed.has('sounds')) depth.syncSound();
    // The pane is sized again only when its rows change (which, or grouped and folded), not for every option: a height set by hand stays.
    const shape = `${state.barStats.join(',')}|${state.barStatOptions.grouped}|${state.barStatOptions.folded.join(',')}`;
    if (shape !== tableShape) { tableShape = shape; resizeBarStatsPaneOnRows(arrange, state); } // RTB: mode holds its stats height
    if (changed.has('barStatOptions') || changed.has('footprint') || changed.has('barStats') || changed.has('phoneStats') || changed.has('sounds')) bars.refresh();
    if (changed.has('sizeBars') || changed.has('sizesTable') || changed.has('footprint')) sizes.settingsChanged();
    if (changed.has('grouping') || changed.has('ladderMode') || changed.has('ladderShow') || changed.has('ladderCurves') || changed.has('cvd') || changed.has('pullStack') || changed.has('ladderVenue') || changed.has('ladderVenues') || changed.has('disabledVenues') || changed.has('scope')) { ladder.invalidate(); ladder.syncControls(); }
    if (changed.has('range')) {
      // A drag that goes on moves only its box and its size tag, which are the map's pointer layer, and the bands across the panes; its first and
      // last moves draw the map whole (a volume profile column shades the selection made on it). Each move drew the whole map, 31-36 % of a drag
      // (2026-12-07: frames of 33 ms and up for a tenth of it).
      const dragging = state.range?.draft === true;
      if (dragging && rangeDragging) heat.invalidateHover(); else heat.invalidate();
      rangeDragging = dragging;
      oi.invalidate(); for (const d of depthAll()) d.invalidate(); lt.invalidate(); bars.invalidate(); script.invalidate(); cvd.invalidate(); sizes.invalidate(); positionsPane?.invalidate();
    }
    if (changed.has('hover')) { heat.invalidateHover(); oi.invalidate(); delta.invalidate(); ls.invalidate(); funding.invalidate(); for (const d of depthAll()) d.invalidate(); lt.invalidate(); bars.invalidate(); sizes.invalidate(); script.invalidate(); positionsPane?.invalidate(); cvd.syncHover(); }
    if (changed.has('fundingVenue') || changed.has('fundingTable')) funding.settingsChanged();
    if (['show', 'timeframe', 'oiFine', 'range', 'replay'].some(k => changed.has(k as never))) funding.invalidate();
    // The order book's row under the pointer: the map and the flow column's price strip draw its price.
    if (changed.has('bookHover')) { heat.invalidateHover(); cvd.syncBookHover(); }
    // The Depth band under the pointer in a Depth pane: the map shades where its money lies (depth-zone.ts).
    if (changed.has('depthHover')) heat.invalidateHover();
    if (changed.has('delta') || changed.has('deltaTable')) delta.settingsChanged();
    if ((changed.has('oi') || changed.has('oiParts')) && topShown(state)) heat.invalidate();
    if (changed.has('marketId')) candle.marketChanged();
    if (['levels', 'mark', 'disabledVenues', 'scope', 'markets', 'footprint', 'customMarkets', 'replay', 'bookGone', 'show'].some(k => changed.has(k as never))) candle.invalidate();
    // The exchanges' lines switched off or on: a round under way, its follow-ups and the warming are dropped, and nothing is read while off.
    // Net exposure by PnL draws no exchange's line: switching to it or back drops a round the same way.
    if (changed.has('lsMetric') || changed.has('lsExchanges') || changed.has('lsView')) ls.settingsChanged();
    if (changed.has('lsHl') || changed.has('lsHlUnit') || changed.has('lsNetGroups')) ls.hlChanged();
    // The panes follow the room the bar leaves or takes by themselves (each watches its own size).
    if (changed.has('barCollapsed')) toolbar.setCollapsed(state.barCollapsed);
    if (['show', 'timeframe', 'marketId', 'disabledVenues', 'scope', 'markets', 'oiMarkets', 'customMarkets', 'oiInstrument', 'oiParts', 'seriesInstrument', 'range'].some(k => changed.has(k as never))) ls.invalidate();
    if (['show', 'candles', 'timeframe', 'marketId', 'disabledVenues', 'scope', 'markets', 'traded', 'timeZone', 'range', 'oi', 'oiInstrument', 'oiParts', 'oiFine'].some(k => changed.has(k as never))) delta.invalidate();
    if (['markets', 'marketId', 'timeframe', 'layer', 'show', 'heat', 'liqMap', 'liqLooks', 'liqLevels', 'theme', 'status', 'connected', 'disabledVenues', 'heatmapSource', 'levels', 'scope', 'sounds', 'soundState', 'lastSound', 'material', 'waveStrength', 'glass', 'timeZone', 'units', 'absorption', 'highlight', 'range', 'rangeTool', 'liquidations', 'keyLevels', 'vwap', 'tpo', 'footprint', 'tabPrice', 'tabIcon', 'chartType', 'phoneHistory'].some(k => changed.has(k as never))) toolbar.sync(state, heat.window, heat.drawnScale);
  });

  // Plus coming or going changes what the liquidation column can be (a split is Plus's, and widens it): the columns are laid out again.
  plus().subscribe(() => layout());
  for (const p of themed) p.setPalette(store.state.theme);
  positions?.setPalette(store.state.theme); positionsPane?.setPalette(store.state.theme);
  // The Depth panes beyond the first that the page was saved with (depth-copies.ts), in their places.
  syncDepthCopies();
  layout(); ladder.syncControls(); lt.refresh();
  // The positions' pane joins the layout now that every pane stands as its switch says, right under the map (or where a saved order put it).
  // Joining saves the layout: joined while every pane was still open, it fitted them all into the column and saved each at its least height.
  if (positions && positionsPane) {
    positionsPane.root.hidden = !positions.paneShown;
    arrange.addStrip({ id: 'positions', root: positionsPane.root, height: isCoarse() ? 100 : 90 /* a finger's taller header leaves the table room for its headings */, min: 76, head: positionsPane.header, closeLabel: t('Close this pane. The positions stay on the chart.') }, arrange.asked('positions') ? null : 'heat');
    positionsJoined = true;
    layout();
  }
  layouts.seedDefault();
  sizeBarStatsPaneAtBoot(arrange, store.state); // RTB: keep the person's Bar stats height while a mode restores at boot
  toolbar.sync(store.state, heat.window, heat.drawnScale);
  // What the $100 plan adds to Bitcoin's page (inner/live.ts): its code comes with the first pass of that plan, and nobody else sees or loads any of it.
  const inner = innerFeeds();
  if (inner) {
    const told: (() => void)[] = []; let begun = false;
    const begin = (): void => {
      if (begun || !inner.open) return; begun = true;
      void lazy(() => import('./inner/live.ts')).then(m => {
        if (!m) { begun = false; led.offer(false); return; }
        m.startInner({ feeds: inner, heat, store, alerts, place: (id, node) => { toolbar.placeInner(id, node); }, macro: then => { views.whenPage(then); }, passed: then => { told.push(then); },
          led, barSwitch: of => { toolbar.innerSwitch = of; }, studioPart: of => { toolbar.innerStudio = of; }, live: () => views.go('live') });
        toolbar.syncPositionsAccess(); heat.invalidate();
      });
      led.offer(true);
    };
    toolbar.innerOffered = () => inner.open;
    plus().subscribe(() => { begin(); led.offer(inner.open); toolbar.syncPositionsAccess(); for (const then of told) then(); heat.invalidate(); });
    begin();
  }
  // The page opens on the coin's Binance perpetual wherever it is read (`defaultMarket`): its series is asked for as the page starts. Giving
  // the store its market started the load of it (the subscription above): this waits for that one rather than reading the candles again.
  await hub.start(instrumentIdFor('binance', choice.coin) ?? '');
  await hub.loadSeries();
  heat.fit(); lower();
  attachFootprintMode({ store, dock, heat, layout: arrange, refreshPanel: () => toolbar.refreshOpenPanel() }); // RTB: footprint mode
  // A tab saved from the last visit is already showing: what it covers draws nothing from the start, not from the first tap (the dock only tells of a change).
  // The flow column's lists too: a phone that opens on another tab must not keep one shown behind it until the first tab change.
  candle.setShown(candleShown()); showLiq(); coverPanes(); cvd.viewChanged();
  // A reload that fails is said (the series on screen stays); the next minute asks again.
  window.setInterval(() => { hub.loadSeries(true).catch((error: unknown) => console.warn('The candles could not be read again:', error)); }, 60_000);
  // Each new open-interest reading is pushed as it lands (Hub.#oiPush); this load is the reconciliation: history, the markets added
  // together, a reading a push missed.
  window.setInterval(() => { void hub.loadOi(); void hub.loadOiFine(); }, 20_000);
  // A visitor the tour was never offered to is offered it once, a moment after the page has drawn (`?tour=0` leaves it out, for pictures and tests). With a window or the
  // Settings sheet open over the page at that moment it asks again every few seconds, for a minute, and records nothing until the offer is on the screen.
  if (new URLSearchParams(location.search).get('tour') !== '0') {
    let asked = 0;
    // While the Macro view shows, nothing is offered: that tour is of the live view, and waits until it is back.
    const offer = (): void => { if (inMacro() || (!toolbar.inviteToTour() && ++asked < 12)) window.setTimeout(offer, 5_000); };
    window.setTimeout(offer, 2500);
  }
  (window as unknown as { __hlm: unknown }).__hlm = { store, hub, heat, ladder, cvd, candle, sounds, alerts, glass, script, update, notify, draw, views, ...(positions ? { positions } : {}), ...(inner ? { inner } : {}) };
}

main().catch(error => {
  console.error(error);
  const message = error instanceof Error ? error.message : String(error);
  const hint = /api\/v2/.test(message) ? t('The server is running an older build without the v2 data plane. Restart it (npm run dev) and reload.')
    : /fetch|network/i.test(message) ? t('No answer from {host}. Is the server running (npm run dev), and is this the port it listens on?', { host: location.host })
    : / 403\b/.test(message) ? t('The server refused {host}: it answers localhost and IP addresses only. Open it as http://localhost:{port}, or list this name in HLM_ALLOWED_HOSTS.', { host: location.host, port: location.port || 80 }) : '';
  document.body.append(Object.assign(document.createElement('pre'), { className: 'fatal', textContent: t('Failed to start: {message}', { message }) + (hint ? `\n\n${hint}` : '') }));
});
