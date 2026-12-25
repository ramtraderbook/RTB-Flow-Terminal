import { TIMEFRAMES, type Hub } from '../hub.ts';
import { oiMarketIds } from '../market-choice.ts';
import type { Store, AppState } from '../store.ts';
import { paneOn } from '../pane-on.ts';
import type { View } from '../view.ts';
import { helpButton } from '../help.ts';
import { setTip } from '../tip.ts';
import { t, tn } from '../i18n.ts';
import { clock, fixedFormat, usd } from '../format.ts';
import { HoverCard } from '../hovercard.ts';
import type { InfoLine } from '../infobox.ts';
import { VENUE_LINE, venueLabel } from '../venues.ts';
import { drawVenueMark } from '../venue-marks.ts';
import { leftGutter, scaleW } from './heat-pane.ts';
import { TimePane, setHtml } from './lower-panes.ts';
import type { EndTag } from './end-tags.ts';
import { PaneTable, ratioFigure, sideRatio, tableInk, tableLines, type TableCell, type TableRoom } from './pane-table.ts';
import { BALANCED_RATIO, ratioWords } from '../mirror.ts';
import type { Palette } from '../theme.ts';
import type { Pt } from '../touch.ts';
import { addTune } from '../pane-tune.ts';
import { PaneHead, byDefault, leverOf, rowOf, type Piece, type Reading, type Row } from '../pane-head.ts';
import { shareAnswer, shareWidest, tableReading } from '../pane-answers.ts';
import { isPhone, layoutMode } from '../device.ts';
import { FADED_ALPHA, FADED_MARK_ALPHA, boxedRows, frontLast, hiddenAmong, hoverLine, lineLook, linesCount, showAllLines, toggleLine } from './line-isolate.ts';
import { LineMenu } from './line-menu.ts';
import { HOLD_PERIODS, LS_BUDGET_MS, LS_ROUND_MS, LS_SOON_MS, lsDrawnIn, placeEnds, lsFollowDelay, lsLanded, lsMessage, lsPeriods, lsReach, lsWindow, populationText, stepEnd, type LsHeld } from './ls-window.ts';
import { pageNow, replaying } from '../replay/clock.ts';
import { IdbLsShown } from '../browser/ls-store.ts';
import { LS_CHOSEN_VENUES, LS_METRICS, LS_VENUES, lsPopulationOf, type LsMetric, type LsPoint, type LsPopulation, type LsSeries } from '../../shared/long-short.ts';
import { lsHeldKey, type LsPaneHeld } from '../range/ls-lines.ts';
import { HL_MAX_DAYS, HL_PERIOD_MS, HL_ROLLUP_MS, HlSides, hlAt, hlColor, hlFixedLines, hlLines, hlName, hlTag, type HlFixed, type HlLine } from '../hl-sides.ts';
import { HL_SPLITS, HL_UNITS, type HlSplit, type HlUnit, type LsNetGroups, type LsView } from '../hl-split.ts';
import { NET_BAR_MS, netBarAt, netBarMs, netBars, netGaps, netGapsBy, netLean, netReadingsFixed, netReadingsLive, type NetBar, type NetGap, type NetGroup, type NetLean } from '../hl-net.ts';
import { paintGaps } from './depth-gaps.ts';
import { drawnTimeframe } from '../measures/volume-strip.ts';
import { rateTicks, tickText } from './funding-pane.ts';
import { mixHex, rgb } from '../theme.ts';
import { segmented } from '../ui.ts';
import { FREE_PASS, plusFree } from '../plus/config.ts';
import { currentCoin } from '../coin.ts';
import { wrapText } from '../text-fit.ts';
import { plus } from '../plus/pass.ts';

const HOUR = 3_600_000, DAY = 86_400_000;

/** The markets the pane shows: the OI pane's markets (those it adds together, or its one market) on a venue that publishes a ratio. */
export function lsIds(state: AppState, hub: Hub): string[] {
  const oi = oiMarketIds(state, hub.flow);
  // Gate publishes its long/short ratios but no open interest the page reads: with every market counted (and its chip on) its perpetual
  // joins the lines, where the page's markets have one (a coin Gate does not list has none, and is never asked). Under Spot too, as the
  // other exchanges' perpetuals do (`oiVenueIds`).
  const listed = state.markets.find(m => m.venue === 'gateio' && m.marketType === 'perpetual' && m.instrumentId)?.instrumentId;
  const gate = listed && oi && state.oiMarkets === 'all' && !state.disabledVenues.includes('gateio') ? [listed] : [];
  const ids = [...(oi ?? [state.oiInstrument || state.seriesInstrument || state.marketId]), ...gate];
  const venue = (id: string): number => LS_VENUES.indexOf(id.split(':')[0]!);
  return [...new Set(ids)].filter(id => venue(id) >= 0).sort((a, b) => venue(a) - venue(b));
}

export { populationText, stepEnd };

/**
 * Whether Hyperliquid's lines apply (hl-sides.ts): its BTC perpetual is one of the OI pane's markets, as an exchange's line needs its market
 * there. The levels service counts BTC alone.
 */
export function hlApplies(state: AppState, hub: Hub): boolean {
  const ids = oiMarketIds(state, hub.flow) ?? [state.oiInstrument || state.seriesInstrument || state.marketId];
  return ids.some(id => {
    const m = state.markets.find(market => market.instrumentId === id);
    return m?.venue === 'hyperliquid' && m.marketType === 'perpetual' && (m.base ?? '').toUpperCase() === 'BTC';
  });
}

/**
 * Why the pane draws no line, a sentence a cause (pure, tested): the exchanges' side (none of the OI pane's markets publishes a ratio, or
 * their lines are off) and Hyperliquid's (its lines off, or another coin than BTC, or its BTC perpetual not among the OI pane's markets). Each
 * names what brings the lines back; a header choice it names is shown just then (`#showControls`). `listed`: a market is on an exchange that
 * publishes a ratio; `hlCan`: Hyperliquid's lines can be drawn (`hlApplies`); `hl`: not off.
 */
export function lsEmptyWhy(o: { listed: boolean; exchanges: boolean; hlCan: boolean; hl: boolean; btc: boolean }): string[] {
  const out: string[] = [];
  if (!o.listed) out.push(t('None of the open-interest markets is on an exchange that publishes a long/short ratio (Binance, Bybit, OKX, Bitget, Gate).'));
  else if (!o.exchanges) out.push(t('The exchanges\' lines are off: choose a series under Exchanges to show them.'));
  if (o.hlCan && !o.hl) out.push(t('Hyperliquid\'s lines are off: choose its groups under Hyperliquid to show them.'));
  else if (!o.hlCan) out.push(o.btc ? t('Hyperliquid\'s lines need its BTC perpetual among the open-interest markets: the OI pane\'s Venues, with Hyperliquid\'s venue on.') : t('Hyperliquid\'s lines are for BTC only for now.'));
  return out;
}

const HL = 'hyperliquid:BTC';
/**
 * A Hyperliquid line's row name: the venue and the group, or a band alone (the Split names the family); the group alone too where Hyperliquid's
 * lines are `alone` in the pane (the table's head names the venue then).
 */
const hlRowName = (key: string, alone = false): string => !alone && ['all', 'pos', 'neg', 'posFixed', 'negFixed'].includes(key) ? `${venueLabel(HL)} ${hlName(key)}` : hlName(key);

/**
 * The popup's lines of Hyperliquid's lines at `time`: each one's share and counts behind it, and what they count. When the groups' wallets were
 * fixed, and what dollars mean, the table says under its rows too (a table that holds the card's lines takes its place: these said only in
 * the card were never seen with Table on).
 */
export function hlCardLines(lines: readonly HlLine[], time: number, unit: HlUnit, split: HlSplit = 'groups'): InfoLine[] {
  if (!lines.length) return [];
  const count = (n: number): string => unit === 'usd' ? `$${usd(n)}` : fixedFormat(0).format(n);
  const out: InfoLine[] = lines.map(line => {
    const at = hlAt(line, time), label = hlRowName(line.key);
    if (!at) return { label, text: t('no reading'), color: 'muted', mark: HL, table: false };
    const [wl, ws, ul, us] = at.cell, long = at.point.long;
    const counts = unit === 'usd' ? t('{long} long, {short} short', { long: count(ul), short: count(us) }) : t('{long} long, {short} short', { long: count(wl), short: count(ws) });
    // A fixed group also says how many of its members still hold a position.
    const holding = line.fixed ? ` · ${t('{n} of {m} still hold BTC', { n: fixedFormat(0).format(wl + ws), m: fixedFormat(0).format(line.fixed.members) })}` : '';
    return { label, text: `${shareText(long)} · ${counts}${holding}`, color: shareTone(long), mark: HL, table: false };
  });
  out.push({ text: t('Hyperliquid: every wallet\'s BTC position in HyperTracker\'s snapshots, about every 29 minutes, the positions some 35 minutes old; the groups by all-time PnL or size are HyperTracker\'s, as each snapshot gives them.'), color: 'muted', wrap: true, rule: true, table: false });
  const since = lines.find(line => line.fixed)?.fixed?.since;
  if (since !== undefined) {
    out.push({ text: t('Wallets fixed at {time}', { time: clock(since, true) }), color: 'muted', wrap: true });
    out.push({ text: t('+PnL and −PnL fixed: the wallets in each group then, counted wherever their all-time PnL has gone since. HyperTracker sorts every wallet again each snapshot by a PnL that counts its open positions, so a rally alone moves longs into +PnL.'), color: 'muted', wrap: true, table: false });
  }
  // The live groups hold every wallet between them, so in dollars they sit on opposite sides of 50 %; the fixed groups do not (a wallet that
  // opened since is in neither), nor need any two bands.
  if (unit === 'usd') out.push({ text: split === 'groups' ? t('In dollars every long has a short: all wallets together are always half long, so the profitable and the losing traders sit on opposite sides of 50 %.') : t('In dollars every long has a short: all wallets together are always half long.'), color: 'muted', wrap: true });
  return out;
}

/** The table's rows of Hyperliquid's lines at `time`, as a venue's: the long share, the short share and their ratio; `alone`: no exchange's row beside them (the head names Hyperliquid). */
export function hlTableRows(lines: readonly HlLine[], time: number, p: Pick<Palette, 'bid' | 'ask' | 'text' | 'muted'>, alone = false): TableCell[][] {
  return lines.map(line => {
    const at = hlAt(line, time), name = { text: hlRowName(line.key, alone) };
    if (!at) return [name, { text: '–' }, { text: '–' }, { text: '–' }];
    const q = at.point.long;
    return [name, { text: `${(q * 100).toFixed(1)}%`, color: tableInk(p.bid, p) }, { text: `${((1 - q) * 100).toFixed(1)}%`, color: tableInk(p.ask, p) }, lsRatioCell(q, p)];
  });
}

/** Who the exchanges' lines count, as the header's choice says it. */
const LS_WHO = (): Record<LsMetric, string> => ({ accounts: t('All accounts'), topAccounts: t('Top traders, accounts'), topPositions: t('Top traders, positions') });

/** The lowest and highest share over the steps drawn in [t0, t1] (a reading counts while it holds, as the lines are drawn); null when no step is in view. */
export function lsRange(series: readonly Pick<LsSeries, 'points' | 'periodMs'>[], t0: number, t1: number): { lo: number; hi: number } | null {
  let lo = Infinity, hi = -Infinity;
  for (const s of series) s.points.forEach((q, i) => { if (stepEnd(s, i) >= t0 && q.t <= t1) { lo = Math.min(lo, q.long); hi = Math.max(hi, q.long); } });
  return lo <= hi ? { lo, hi } : null;
}

/** The reading of `points` (oldest first) in effect at `time`: the last one at or before it, while its hold lasts. */
export function lsAt(points: readonly LsPoint[], time: number, periodMs: number): LsPoint | null {
  let lo = 0, hi = points.length;
  while (lo < hi) { const mid = (lo + hi) >>> 1; if (points[mid]!.t <= time) lo = mid + 1; else hi = mid; }
  const p = points[lo - 1];
  return p && time < p.t + HOLD_PERIODS * periodMs ? p : null;
}

/**
 * Which side a long share leans to, as every two-sided sentence on the page says it: 1 the longs, -1 the shorts, 0 about even (within the
 * Mirror's balance, `BALANCED_RATIO`, 2 %).
 */
export function shareLead(long: number): 1 | -1 | 0 {
  const short = 1 - long;
  if (!(long > 0) || !(short > 0)) return long > 0 ? 1 : short > 0 ? -1 : 0;
  return Math.max(long, short) / Math.min(long, short) < BALANCED_RATIO ? 0 : long > short ? 1 : -1;
}
/** A popup line's colour for a long share: the leading side's (longs the buy colour, shorts the sell colour), the text's where about even. */
export const shareTone = (long: number): 'buy' | 'sell' | 'text' => { const lead = shareLead(long); return lead > 0 ? 'buy' : lead < 0 ? 'sell' : 'text'; };

/**
 * The table's × cell of a long share: how many times the larger side is the smaller (`ratioFigure`, as the other panes' tables write it), in the
 * leading side's colour by the page's balance (`shareLead`, so that it never leans where the popup says about even: `ratioCell` leans from
 * 1.01×), muted where about even; ∞ where one side has none.
 */
export function lsRatioCell(long: number, p: Pick<Palette, 'bid' | 'ask' | 'text' | 'muted'>): TableCell {
  const r = sideRatio(long, 1 - long), lead = shareLead(long);
  if (!r) return { text: '–', color: p.muted };
  return { text: ratioFigure(r.ratio), color: lead ? tableInk(lead > 0 ? p.bid : p.ask, p) : p.muted };
}

/**
 * "55.6% long · 44.4% short · longs 1.25× the shorts" for a long share: the leading side named with how many times the other it is, as the
 * page's two-sided readouts say it (Karl, 2026-11-21: a ratio in one fixed order, "L/S 0.34", made him work out which side leads), a
 * whole sentence for each case.
 */
export function shareText(long: number): string {
  const v = { long: `${(long * 100).toFixed(1)}%`, short: `${((1 - long) * 100).toFixed(1)}%` }, short = 1 - long, lead = shareLead(long);
  if (!(short > 0)) return t('{long} long · {short} short · only longs', v);
  if (!(long > 0)) return t('{long} long · {short} short · only shorts', v);
  if (!lead) return t('{long} long · {short} short · longs and shorts about even', v);
  return lead > 0 ? t('{long} long · {short} short · longs {ratio} the shorts', { ...v, ratio: ratioWords(long, short) })
    : t('{long} long · {short} short · shorts {ratio} the longs', { ...v, ratio: ratioWords(short, long) });
}

/**
 * The popup of one moment: each venue's reading then (or why it has none), and what the numbers count. The table says the readings and a dash for
 * none in its rows, the header's Series who each line counts (when they all count the same people), the header a venue a page cannot read, a
 * muted row earlier readings, and the help Bitget's 30 readings: it keeps why a venue has no reading at a moment (still being read, not read,
 * its last update failed), and who each line counts where they differ.
 */
export function lsCardLines(series: readonly LsSeries[], time: number, tf: string): InfoLine[] {
  const lines: InfoLine[] = [{ text: `${clock(time, true)} · ${tf}`, bold: true, table: false }];
  let noBitget = false;
  for (const s of series) {
    const label = venueLabel(s.id);
    // A venue a web page cannot read: its row's dash and the header ("not readable here") say it, at every moment, so the table leaves it out.
    if (s.status === 'serverOnly') { lines.push({ label, text: t('not readable by a web page'), color: 'muted', mark: s.id, table: false }); continue; }
    const p = s.status === 'failed' ? null : lsAt(s.points, time, s.periodMs);
    // A venue still being read (`pending`) has no reading here yet: said so, not "no reading" or "could not be read".
    if (!p && s.pending) { lines.push({ label, text: t('being read'), color: 'muted', mark: s.id }); continue; }
    if (s.status === 'failed') { lines.push({ label, text: t('could not be read'), color: 'muted', mark: s.id }); continue; }
    if (!p && s.id.startsWith('bitget:')) noBitget = true;
    // A venue whose last update failed: where it has a reading here, its row is muted, as its readout is, and the help says what muted means, so
    // the table leaves both lines to the card. Where it has none, its dashes are any venue's: "no reading" and the sentence stay with the table
    // (review rounds 3 and 4). Not "could not be read": the series keeps no record of the window its earlier read covered, so a time it did
    // cover (a gap in the venue's readings, Bitget older than its 30) cannot be told from one its failed round missed; both lines are true of both.
    const stale = s.status === 'stale', inTable = stale && !p, scope = inTable ? {} : { table: false as const };
    lines.push(p ? { label, text: shareText(p.long), color: shareTone(p.long), mark: s.id, table: false } : { label, text: t('no reading'), color: 'muted', mark: s.id, ...scope });
    if (stale) lines.push({ text: t('{venue}: the last update could not be read; these are its earlier readings.', { venue: venueLabel(s.id) }), color: 'muted', wrap: true, ...scope });
  }
  // Bitget's own limit, said where it has no reading: what it published is not held apart from what the window kept, so it is not placed.
  if (noBitget) lines.push({ text: t('Bitget publishes only its newest 30 readings; an older time has none.'), color: 'muted', wrap: true, table: false });
  // Who each line counts, the venues of one population together: "Binance: top traders, by positions · Bybit, OKX: all accounts".
  const groups = new Map<LsPopulation, string[]>();
  for (const s of series) if (s.population) groups.set(s.population, [...(groups.get(s.population) ?? []), venueLabel(s.id)]);
  // Where every line counts the same people, the header's Series says who, so the table leaves it out: carried, it never fitted under a table of
  // normal height, and the card came back beside every Long/Short table (review 2026-11-21). Where they differ (Bybit's accounts beside the top
  // traders' positions, an older server's Bitget), the Series does not say it, and the table carries it (review 3).
  if (groups.size) lines.push({ text: [...groups].map(([population, venues]) => `${venues.join(', ')}: ${populationText(population)}`).join(' · '), color: 'muted', wrap: true, rule: true, ...(groups.size === 1 ? { table: false as const } : {}) });
  // What a ratio means follows who is counted: accounts, or (Binance's top traders by positions) the size they hold.
  if (series.some(s => s.population && s.population !== 'topPositions')) lines.push({ text: t('Accounts as each exchange counts them, not coins: longs 1.25× the shorts is 1.25 long accounts for each short one, not 25 % more BTC long. In coins the two sides are always equal.'), color: 'muted', wrap: true, table: false });
  if (series.some(s => s.population === 'topPositions')) lines.push({ text: t('By positions: the share of the top traders\' position size that is long, not of accounts. Longs 1.25× the shorts is 1.25 times as much held long as short among them; across the whole market the two sides are always equal.'), color: 'muted', wrap: true, table: false });
  return lines;
}

/** The Long/Short pane's table: a venue a row, the long share at `time`, the short share and their ratio; a venue with no reading then has dashes, and one whose last update failed its earlier readings muted, as the readout has them. */
export function lsTableRows(series: readonly LsSeries[], time: number, p: Pick<Palette, 'bid' | 'ask' | 'text' | 'muted'>): TableCell[][] {
  return series.map(s => {
    const q = s.status === 'failed' ? null : lsAt(s.points, time, s.periodMs), name = { text: venueLabel(s.id) }, stale = s.status === 'stale';
    return q ? [name, { text: `${(q.long * 100).toFixed(1)}%`, color: stale ? p.muted : tableInk(p.bid, p) }, { text: `${((1 - q.long) * 100).toFixed(1)}%`, color: stale ? p.muted : tableInk(p.ask, p) }, { ...lsRatioCell(q.long, p), ...(stale ? { color: p.muted } : {}) }] : [name, { text: '–' }, { text: '–' }, { text: '–' }];
  });
}

/**
 * Net exposure by PnL's ink (2026-12-11): neutral, for both signs, never the buy or the sell colour (an exposure is neither a buy nor a sell):
 * the text colour a quarter of the way to the panel (graphite on a light theme; on a dark one, white bars across the pane outshone everything
 * beside them), as a grey of the same lightness, since Terminal's text is its buy colour and Amber's its only hue.
 */
export function netInk(p: Pick<Palette, 'text' | 'panel'>): string {
  const [r, g, b] = rgb(mixHex(p.text, p.panel, 0.25));
  const y = Math.round(Math.max(0, Math.min(1, 0.2126 * r + 0.7152 * g + 0.0722 * b)) * 255).toString(16).padStart(2, '0');
  return `#${y}${y}${y}`;
}

/** A difference as a signed percentage: "+5.0%", "−20.0%", "0.0%". */
export const netPct = (x: number): string => `${x > 0.0005 ? '+' : x < -0.0005 ? '−' : ''}${Math.abs(x * 100).toFixed(1)}%`;

/** A group's own net, as a share of its own positions: "25.0% net short", "10.0% net long"; a dash where it held none. */
export function netText(own: number | null): string {
  if (own === null) return '–';
  const pct = `${Math.abs(own * 100).toFixed(1)}%`;
  return own < 0 ? t('{pct} net short', { pct }) : t('{pct} net long', { pct });
}

/** The sentence that names the leading side of a bar, one whole sentence a case (`netLean`, hl-net.ts). */
export function netSentence(lean: NetLean): string {
  if (lean.live) return lean.lead > 0 ? t('Profitable wallets held a larger share of the longs.') : lean.lead < 0 ? t('Profitable wallets held a larger share of the shorts.')
    : t('Profitable wallets held about the same share of the longs as of the shorts.');
  if (lean.pos !== lean.neg) return lean.pos > 0 ? t('The profitable group was net long and the unprofitable group net short.') : t('The profitable group was net short and the unprofitable group net long.');
  if (lean.further === 'even') return lean.pos > 0 ? t('Both groups were net long by about the same share of their positions.') : t('Both groups were net short by about the same share of their positions.');
  // Both one way: "less so" is the group that leans less far, by its own positions, as the rows read.
  if (lean.pos < 0) return lean.further === 'neg' ? t('Both groups were net short; the profitable group less so.') : t('Both groups were net short; the unprofitable group less so.');
  return lean.further === 'pos' ? t('Both groups were net long; the profitable group more so.') : t('Both groups were net long; the unprofitable group more so.');
}

/** What a bar averages: "12-hour average", or a daily one; the bar under way partial. */
export const netAverageName = (barMs: number, partial: boolean): string => barMs <= NET_BAR_MS
  ? (partial ? t('Partial 12-hour average') : t('12-hour average')) : (partial ? t('Partial daily average') : t('Daily average'));

/** What the net view reads of a fixed group: when its wallets were written down, how many each group had, and both groups' positions then. */
export interface NetFixed { since: number; members: readonly [number, number]; anchorOpen: number | null }

/**
 * The table's rows of a bar (pure): +PnL and −PnL (their own net as a share of their own positions, their positions in dollars, their members where
 * fixed), then the difference (the bar, and both groups' positions). Every figure is the bar's mean over the same readings; neutral ink, never
 * the buy or sell colour. No bar (a time with no reading): the same rows with dashes, so the table keeps its place under the pointer.
 * The positions are dollars whatever the page's units, with their "$" (as this pane's Dollars count is): the view is defined in dollars, and a
 * fixed group's rows carry no price to put them in coins at, so a bare figure would read as coins on a page in coins.
 */
export function netTableRows(bar: NetBar | null, fixed: NetFixed | null, p: Pick<Palette, 'text' | 'muted'>): TableCell[][] {
  const count = (n: number): string => fixedFormat(0).format(n), dash = { text: '–', color: p.muted };
  const row = (key: string, g: NetGroup | undefined, members: number | undefined): TableCell[] =>
    [{ text: hlName(key) }, g ? { text: netText(g.own), color: p.text } : dash, g ? { text: `$${usd(g.open)}`, color: p.text } : dash, ...(fixed ? [{ text: members === undefined ? '' : count(members), color: p.muted }] : [])];
  return [
    row(fixed ? 'posFixed' : 'pos', bar?.pos, fixed?.members[0]),
    row(fixed ? 'negFixed' : 'neg', bar?.neg, fixed?.members[1]),
    [{ text: t('Difference') }, bar ? { text: netPct(bar.value), color: p.text, bold: true } : dash, bar ? { text: `$${usd(bar.pos.open + bar.neg.open)}`, color: p.text } : dash, ...(fixed ? [{ text: '' }] : [])],
  ];
}

/** Who left a stretch with no reading out, in the Depth pane's words where the provider sent no snapshot. */
export const netGapText = (gap: Pick<NetGap, 'provider'>): string => gap.provider ? t('No data from provider') : t('Fixed groups were not recorded');

/**
 * The card's lines at a time (pure): the bar read, each group, the difference and the sentence naming the leading side; for fixed groups when they
 * were fixed and both groups' positions against the anchor's; where the time has no reading, why. `latest`: the newest bar read at rest ("now");
 * `gap`: the stretch with no reading the time falls in, which says who left it out; `within`: the stretches with no reading inside the bar read (a
 * zoomed-out bar can hold one too narrow to name on the chart).
 */
export function netCardLines(o: { bar: NetBar | null; time: number; barMs: number; live: boolean; fixed: NetFixed | null; latest: boolean; gap: Pick<NetGap, 'provider'> | null; within?: readonly Pick<NetGap, 'provider'>[] }): InfoLine[] {
  const start = o.bar?.start ?? Math.floor(o.time / o.barMs) * o.barMs;
  const lines: InfoLine[] = [{ text: `${clock(start, true)} · ${netAverageName(o.barMs, o.bar?.partial ?? false)}${o.bar ? ` · ${tn(o.bar.n, '{n} reading', '{n} readings')}` : ''}`, bold: true, table: false }];
  if (!o.bar) {
    lines.push({ text: o.gap ? netGapText(o.gap) : t('no reading'), color: 'muted' });
  } else {
    const count = (n: number): string => tn(n, '{n} member', '{n} members', { n: fixedFormat(0).format(n) });
    const group = (key: string, g: NetGroup, members?: number): InfoLine => ({ label: hlName(key), text: `${netText(g.own)} · $${usd(g.open)}${members === undefined ? '' : ` · ${count(members)}`}`, table: false });
    lines.push(group(o.fixed ? 'posFixed' : 'pos', o.bar.pos, o.fixed?.members[0]), group(o.fixed ? 'negFixed' : 'neg', o.bar.neg, o.fixed?.members[1]));
    lines.push({ label: t('Difference'), text: netPct(o.bar.value), bold: true, table: false });
    const lean = netLean(o.bar, o.live);
    if (lean) lines.push({ text: netSentence(lean), wrap: true, rule: true });
    // Who left part of the bar out, each once, the provider first.
    const within = o.within ?? [];
    if (within.some(g => g.provider)) lines.push({ text: t('No data from provider for part of this bar'), color: 'muted', wrap: true });
    if (within.some(g => !g.provider)) lines.push({ text: t('Fixed groups were not recorded for part of this bar'), color: 'muted', wrap: true });
    if (o.fixed && o.fixed.anchorOpen !== null) {
      const v = { a: `$${usd(o.bar.pos.open + o.bar.neg.open)}`, b: `$${usd(o.fixed.anchorOpen)}` };
      lines.push({ text: o.latest ? t('Both groups\' open positions · {a} now · {b} at the anchor', v) : t('Both groups\' open positions · {a} then · {b} at the anchor', v), color: 'muted', wrap: true });
    }
  }
  if (o.fixed) lines.push({ text: t('Groups fixed at {time} UTC', { time: clock(o.fixed.since, true, 'utc') }), color: 'muted', wrap: true, table: false });
  else lines.push({ text: t('Labels follow unrealised profit: when the price rises, wallets holding longs move into profit, so this follows the price as much as what the wallets did. Fixed groups follow the same wallets.'), color: 'muted', wrap: true, rule: true, table: false });
  return lines;
}

/**
 * The Long/Short pane: the share of each venue's accounts that is net long, as the venue publishes it (shared/long-short.ts), one line per
 * venue around a 50 % line. The venues are the OI pane's markets that publish one; Binance's series is chosen in the header. A pane off by
 * default: nothing new is asked while it is hidden (a read already under way finishes, and so does a long window's reading back through
 * Binance's archive), and its readings are asked for again at most once a minute.
 */
export class LsPane extends TimePane {
  #card = new HoverCard();
  #lines: InfoLine[] | null = null;
  #series: LsSeries[] = [];
  /** What the series held are of (markets, series, timeframe), the window last asked for and when it was answered; and a round under way. */
  #held: LsHeld | null = null;
  #loading = false; #generation = 0;
  /** Which series and timeframe `#series` are of (each market's lines are kept while those stay, whatever other markets come and go). */
  #seriesOf = '';
  /** Cancels the requests of the round under way that have not answered. */
  #round: AbortController | null = null;
  /** The window the other series (of the venues that follow the one chosen) were last read for in the background, and whether that read is under way. */
  #warmed = ''; #warming: AbortController | null = null;
  /** The round's timers asking a `pending` venue again, and the one drawing the pane when a round that ended with one pending is due again. */
  #followups = new Set<number>(); #soon = 0; #deadline = 0;
  /** What the pane drew from a server's answers, kept in this page (app/browser/ls-store.ts `IdbLsShown`); undefined until first asked. */
  #shown: IdbLsShown | null | undefined;
  #sync: (() => void)[] = [];
  readonly #tableBox = document.createElement('input');
  /** Hyperliquid's long and short sides by HyperTracker's groups (hl-sides.ts): Plus files, read with the page's pass (none needed while Plus is free). */
  readonly #hl = new HlSides(undefined, now => plusFree() ? FREE_PASS : plus().pass(now));
  readonly #hlSplit = document.createElement('select');
  readonly #hlUnit = document.createElement('select');
  /** The header's captioned choices: the exchanges' series (or Off), Hyperliquid's split, and what its lines count (`#showControls`). */
  readonly #exchangesCtl = document.createElement('label');
  readonly #hlCtl = document.createElement('label');
  readonly #unitCtl = document.createElement('label');
  /**
   * Long share | Net exposure by PnL, in plain sight after the pane's name where Hyperliquid's groups can be read (`#modeControls`), and in the net
   * view Live labels | Fixed groups; where the exchanges' choice stood, a note that their ratios are not drawn there (another quantity).
   */
  readonly #viewSeg = document.createElement('span');
  readonly #groupsSeg = document.createElement('span');
  readonly #netNote = document.createElement('span');
  /** What the two segments were last built for (they are built again only when that changes). */
  #segOf = '';
  /** The pane's "?": the long shares', or net exposure's, which has its own guide section. */
  readonly #shareHelp = helpButton('lsPane');
  readonly #netHelp = helpButton('lsNet');
  /** Each venue's exact figures at one moment, on the pane (pane-table.ts). */
  readonly #table = new PaneTable({ canvas: this.canvas, left: () => leftGutter(this.store.state), rangeGesture: () => this.rangeGesture, invalidate: () => this.invalidate(), defer: fn => this.deferOverlay(fn) }, row => { const key = this.#rowKeys[row]; if (key) this.#toggle(key); });
  /**
   * Picking a line out (line-isolate.ts; Karl, 2026-12-04, with Neon and the advisor: the venues' lines tangle): pointing at a table row or a row of
   * the Lines menu brings its line forward, a click or a tap on a row hides it or shows it again and the scale fits the lines drawn, the Lines menu
   * lists them all. Keys are coin-free: an exchange's name, `hl:<group>` for Hyperliquid's. This replaces the click that brought a line forward
   * (2026-12-01), which nothing showed.
   */
  #rowKeys: string[] = [];
  /** The keys of the lines with something to draw: the last of them drawn is never hidden by a click. */
  #drawable: string[] = [];
  /** The pane's lines as the Lines menu lists them, from the last drawing. */
  #menuLines: { key: string; label: string; color: string }[] = [];
  /** The line a pointer is on in the Lines menu, brought forward. */
  #menuHover: string | null = null;
  readonly #lineMenu = new LineMenu({
    lines: () => this.#menuLines,
    hidden: () => hiddenAmong(this.store.state.hiddenLines.ls, this.#rowKeys, this.#drawable),
    toggle: key => this.#toggle(key),
    showAll: () => this.store.set({ hiddenLines: showAllLines(this.store.state.hiddenLines, 'ls') }),
    preview: key => { if (key !== this.#menuHover) { this.#menuHover = key; this.invalidate(); } },
  });
  #toggle(key: string): void {
    const state = this.store.state, next = toggleLine(state.hiddenLines, 'ls', key, this.#drawable);
    if (next !== state.hiddenLines) this.store.set({ hiddenLines: next });
  }

  constructor(host: HTMLElement, store: Store, view: View, private hub: Hub) {
    super(host, store, view, 'ls');
    this.head.innerHTML = `<strong>${t('Long/Short')}</strong><span class="readout"></span>`;
    this.#netHelp.hidden = true; this.#viewSeg.hidden = true; this.#groupsSeg.hidden = true; this.#netNote.hidden = true;
    this.#viewSeg.className = 'ls-view';
    this.head.querySelector('strong')!.after(this.#shareHelp, this.#netHelp, this.#viewSeg);
    setTip(this.#viewSeg, t('See how BTC long and short dollars are split between wallets labelled profitable and unprofitable at each reading, or follow the same wallets from a date you choose.'));
    this.#groupsSeg.className = 'ctl';
    setTip(this.#groupsSeg, t('Live labels: the groups as HyperTracker labels them at each reading. Fixed groups: the wallets each group held at the start of the view, followed wherever their PnL goes.'));
    this.#netNote.className = 'ctl muted'; this.#netNote.textContent = t('Exchanges: not drawn');
    setTip(this.#netNote, t('The exchanges publish the share of their accounts that is long, another quantity: their lines are not drawn with Net exposure by PnL.'));
    setTip(this.head.querySelector('strong')!, t('The share of each exchange\'s accounts that is net long, as the exchange publishes it, and of Hyperliquid\'s wallets by group.'));
    const group = document.createElement('span'); group.className = 'ctl ctl-group'; this.head.append(group);
    // The exchanges' lines: which series they show, or Off (Hyperliquid's lines alone, on a scale of their own), as Hyperliquid's choice has.
    const wrap = this.#exchangesCtl; wrap.className = 'ctl'; wrap.append(t('Exchanges'));
    setTip(wrap, t('Which series the exchanges show: every account, their top traders counted by account, or their top traders counted by the size of their positions (Bybit publishes one). Off leaves Hyperliquid\'s lines alone, on a scale of their own.'));
    const control = document.createElement('select');
    for (const [value, text] of [...Object.entries(LS_WHO()), ['off', t('Off')]] as [string, string][]) control.append(new Option(text, value));
    const chosen = (): string => this.store.state.lsExchanges ? this.store.state.lsMetric : 'off';
    control.value = chosen();
    // Off keeps the series chosen (the select shows Off; choosing a series turns them on with it).
    control.onchange = () => this.store.set(control.value === 'off' ? { lsExchanges: false } : { lsExchanges: true, lsMetric: control.value as LsMetric });
    const table = document.createElement('label'); table.className = 'ctl'; setTip(table, t('Each venue\'s longs, shorts and their ratio in a table on the pane, at the pointer\'s time or the newest.'));
    this.#tableBox.type = 'checkbox'; this.#tableBox.checked = store.state.lsTable; this.#tableBox.onchange = () => store.set({ lsTable: this.#tableBox.checked });
    table.append(this.#tableBox, t('Table'));
    // Hyperliquid's lines: how they are split, and what each side counts (hl-sides.ts).
    const split = this.#hlCtl; split.className = 'ctl'; split.append(venueLabel(HL));
    setTip(split, t('How Hyperliquid\'s line is split, by HyperTracker\'s groups of wallets: everyone with the profitable and the losing traders, the same two groups fixed at the start of the view (the wallets they held then, wherever their PnL goes), its eight bands of all-time PnL, or its eight size bands.'));
    const groups = [t('Everyone'), t('+PnL'), t('−PnL')].join(' · ');
    // Only +PnL and −PnL keep their wallets with the groups fixed (Astra, 2026-12-01): the choice names them as the rows do.
    const fixed = [t('Everyone'), t('+PnL, fixed'), t('−PnL, fixed')].join(' · ');
    for (const [value, text] of [['groups', groups], ['fixed', fixed], ['pnl', t('8 PnL bands')], ['size', t('8 size bands')], ['off', t('Off')]] as const) this.#hlSplit.append(new Option(text, value));
    this.#hlSplit.value = store.state.lsHl;
    this.#hlSplit.onchange = () => this.store.set({ lsHl: this.#hlSplit.value as HlSplit });
    split.append(this.#hlSplit);
    const unit = this.#unitCtl; unit.className = 'ctl'; unit.append(t('Count'));
    setTip(unit, t('Count Hyperliquid\'s wallets on each side, or the dollars they hold. In dollars all wallets together are always half long, so that line is left out.'));
    for (const [value, text] of [['wallets', t('Wallets')], ['usd', t('Dollars')]] as const) this.#hlUnit.append(new Option(text, value));
    this.#hlUnit.value = store.state.lsHlUnit;
    this.#hlUnit.onchange = () => this.store.set({ lsHlUnit: this.#hlUnit.value as HlUnit });
    unit.append(this.#hlUnit);
    // Lines right after the venues' series and the last to fold (pane-tune.ts folds from the end of `rest`): its count ("Lines 4/6") is what says a
    // line is hidden where no table is drawn (too many bands for the pane, the Table switch off), so it stays in the header longest.
    // The net view's note that the exchanges are not drawn folds last; on a phone it goes into the sheet with the rest, where on its own row it
    // made the header a row taller than Long share's.
    wrap.append(control); group.append(wrap, this.#netNote, this.#groupsSeg, this.#lineMenu.button, split, unit, table);
    addTune(this.head, [this.#netNote, this.#groupsSeg, this.#lineMenu.button, split, unit, table], t('Long/Short'), { fold: true });
    this.#sync.push(() => { const value = chosen(); if (control.value !== value) control.value = value; });
    this.#phone = this.#phoneHead(control);
    this.#sync.push(() => this.#phone.sync());
  }

  /** Its row, plate and drawer on a phone (pane-head.ts), the figures behind what the row says, and which views and lines there are to choose, as last drawn. */
  readonly #phone: PaneHead;
  #reading: (() => Reading) | null = null;
  #can = { net: false, exchanges: true, hl: false, netOn: false };
  #phoneHead(exchanges: HTMLSelectElement): PaneHead {
    const store = this.store, d = byDefault();
    return new PaneHead(this.root, this.head, {
      name: t('Long/Short'), tab: 'ls', help: () => this.#can.netOn ? 'lsNet' : 'lsPane',
      slot: { label: t('Show'), options: () => this.#can.net ? [{ value: 'share', label: t('Long share') }, { value: 'net', label: t('By PnL') }] : [], value: () => this.#can.netOn ? 'net' : 'share', set: v => store.set({ lsView: v === 'net' ? 'net' : 'share' }) },
      rows: (): (Row | null)[] => {
        const s = store.state, table = leverOf(this.#tableBox, t('Table'), d.lsTable);
        if (this.#can.netOn) return [{ kind: 'choice', label: t('Groups'), options: [{ value: 'live', label: t('Live labels') }, { value: 'fixed', label: t('Fixed groups') }], value: s.lsNetGroups, base: d.lsNetGroups, set: v => store.set({ lsNetGroups: v as LsNetGroups }) }, table];
        return [
          this.#can.exchanges ? rowOf(exchanges, t('Exchanges'), d.lsExchanges ? d.lsMetric : 'off') : null,
          this.#can.hl ? rowOf(this.#hlSplit, venueLabel(HL), d.lsHl) : null,
          this.#can.hl && s.lsHl !== 'off' ? rowOf(this.#hlUnit, t('Count'), d.lsHlUnit) : null,
          this.#menuLines.length > 1 ? { kind: 'any', label: t('Lines'), keys: this.#menuLines.map(line => ({ id: line.key, label: line.label, color: line.color, on: !hiddenAmong(s.hiddenLines.ls, this.#rowKeys, this.#drawable).has(line.key) })),
            toggle: key => this.#toggle(key), reset: () => store.set({ hiddenLines: showAllLines(store.state.hiddenLines, 'ls') }) } : null,
          table,
        ];
      },
      reading: () => this.#reading?.() ?? null,
      widest: () => [...shareWidest(), ...(this.#can.net ? [`${t('Difference')} +12.0%`] : [])], narrow: () => [...shareWidest(), 'Δ +12.0%'],
    });
  }
  /** What can be chosen changed (another coin, a pass, the lines drawn): the row and an open drawer follow. */
  #offer(net: boolean, netOn: boolean, exchanges: boolean, hl: boolean): void {
    const c = this.#can, sig = this.#menuLines.map(line => line.key).join();
    if (c.net === net && c.netOn === netOn && c.exchanges === exchanges && c.hl === hl && sig === this.#offered) return;
    this.#can = { net, netOn, exchanges, hl }; this.#offered = sig; this.#phone.sync(); if (c.netOn !== netOn) this.#phone.restyle();
  }
  #offered = '';

  /**
   * Only the header's choices that mean something now are shown (Karl's screenshot of 2026-12-01 had Count beside Hyperliquid Off): the
   * exchanges' while one of the markets is on an exchange that publishes a ratio, Hyperliquid's while its lines can be drawn (`hlApplies`),
   * and Count while they are drawn. Written only on a change (the pane draws on every frame of the map).
   */
  #showControls(exchanges: boolean, hl: boolean, hlOn: boolean): void {
    for (const [node, on] of [[this.#exchangesCtl, exchanges], [this.#hlCtl, hl], [this.#unitCtl, hlOn]] as const) if (node.hidden === on) node.hidden = !on;
  }

  /**
   * The two views' own controls: the choice of view where Hyperliquid's groups can be read (`offered`), and in the net view the choice of groups,
   * the note where the exchanges' choice stood (where one of the markets publishes a ratio, `listed`) and its own "?"; the Lines menu only with
   * the long shares (the net view draws one series). Written only on a change.
   */
  #modeControls(offered: boolean, net: boolean, listed: boolean): void {
    const state = this.store.state, key = `${net ? 'net' : 'share'}|${state.lsNetGroups}`;
    if (offered && key !== this.#segOf) {
      this.#segOf = key;
      this.#viewSeg.replaceChildren(segmented([['share', t('Long share')], ['net', t('Net exposure by PnL')]], net ? 'net' : 'share', next => { this.store.set({ lsView: next as LsView }); }));
      this.#groupsSeg.replaceChildren(segmented([['live', t('Live labels')], ['fixed', t('Fixed groups')]], state.lsNetGroups, next => { this.store.set({ lsNetGroups: next as LsNetGroups }); }));
    }
    for (const [node, on] of [[this.#viewSeg, offered], [this.#groupsSeg, net], [this.#netNote, net && listed], [this.#netHelp, net], [this.#shareHelp, !net], [this.#lineMenu.button, !net]] as const) if (node.hidden === on) node.hidden = !on;
  }

  /** Reflect the table's switch and draw again (nothing is read for it). */
  tableChanged(): void { this.#tableBox.checked = this.store.state.lsTable; this.#phone.sync(); this.invalidate(); }

  /** Reflect Hyperliquid's split and count and draw again (the same files hold every split). */
  hlChanged(): void {
    const { lsHl, lsHlUnit } = this.store.state;
    if ((HL_SPLITS as readonly string[]).includes(lsHl) && this.#hlSplit.value !== lsHl) this.#hlSplit.value = lsHl;
    if ((HL_UNITS as readonly string[]).includes(lsHlUnit) && this.#hlUnit.value !== lsHlUnit) this.#hlUnit.value = lsHlUnit;
    this.#phone.sync(); this.invalidate(); this.rangeStale();
  }

  /**
   * Hyperliquid's lines of the view: its files asked for (the pane drawn again when one lands), the split and count chosen; in a replay only the
   * snapshots fetched by the moment shown (to the minute). Made from whole UTC days around the view (`rowsAround`, the drawing leaves out what
   * is not in view) and kept while none of what they are made of changes, so a view that moves, or a pointer, draws the same lines and the
   * Range summary is not worked out again for them.
   */
  #hlMemo: { key: string; fixed: HlFixed | null; lines: HlLine[] } | null = null;
  #hlLines(state: AppState, now: number): HlLine[] {
    const v = this.view, fixedOn = state.lsHl === 'fixed';
    this.#hl.ensure(v.t0, v.t1, Date.now(), () => this.invalidate());
    if (fixedOn) this.#hl.ensureFixed(v.t0, v.t1, Date.now(), () => this.invalidate());
    const cut = replaying() ? Math.floor(now / 60_000) * 60_000 : Infinity, wide = v.t1 - v.t0 > HL_MAX_DAYS * DAY;
    const days = wide ? 'rollup' : `${Math.floor(v.t0 / DAY)}-${Math.floor(v.t1 / DAY)}`, file = fixedOn ? this.#hl.fixed(v.t0, v.t1) : null;
    const key = `${this.#hl.version}|${state.lsHl}|${state.lsHlUnit}|${cut}|${days}`;
    if (this.#hlMemo && this.#hlMemo.key === key && this.#hlMemo.fixed === file) return this.#hlMemo.lines;
    const { rows, periodMs } = this.#hl.rowsAround(v.t0, v.t1);
    const lines = hlLines(rows.filter(r => r.fetchedAt <= cut), state.lsHl, state.lsHlUnit, periodMs);
    // With the groups fixed: +PnL and −PnL from the group fixed at the view's start (hl-sides.ts `fixedAnchor`), around everyone.
    if (file) {
      const [pos, neg] = hlFixedLines({ ...file, rows: file.rows.filter(r => r.fetchedAt <= cut) }, state.lsHlUnit);
      lines.unshift(pos!); lines.push(neg!);
    }
    const kept = lines.filter(line => line.points.length > 0);
    this.#hlMemo = { key, fixed: file, lines: kept };
    return kept;
  }

  /** Reflect the settings in the header and read again (a round under way is for what was shown: dropped). */
  settingsChanged(): void { for (const sync of this.#sync) sync(); this.#generation++; this.#round?.abort(); this.#round = null; this.#warming?.abort(); this.#stopFollowing(); this.#held = null; this.#loading = false; this.invalidate(); this.rangeStale(); }

  #stopFollowing(): void { for (const timer of this.#followups) window.clearTimeout(timer); this.#followups.clear(); window.clearTimeout(this.#soon); this.#soon = 0; window.clearTimeout(this.#deadline); this.#deadline = 0; }

  /**
   * The page's copy of what the pane drew, with a server only: the browser engine keeps its own series (its cache's backing), and a session
   * that keeps nothing (`?persist=0`) keeps none of these either.
   */
  #shownStore(): IdbLsShown | null {
    if (this.#shown === undefined) {
      let keep = true;
      try { keep = new URLSearchParams(window.location.search).get('persist') !== '0'; } catch { /* no address to read: keep */ }
      this.#shown = this.hub.source.kind === 'server' && keep ? new IdbLsShown() : null;
    }
    return this.#shown;
  }

  /**
   * Ask for the readings when `lsWindow` says so (ls-window.ts). What is held stays drawn while the next answer comes (the readings of a wider
   * or narrower window are the same readings); only another series or another timeframe clear it, and a market no longer shown is not drawn.
   * One round at a time: a view that moved meanwhile is looked at again when it lands. Each venue is drawn as it answers (`lsLanded`), and the
   * round ends when all have or after `LS_ROUND_MS`: a venue that never answers costs its own line, never the others'. A question is answered
   * within `LS_BUDGET_MS` with what the source holds; a venue it is still reading (`pending`) is asked again every `LS_FOLLOW_MS` until it has
   * read it, and a round that ends with one still pending is asked again `LS_SOON_MS` later.
   */
  #load(state: AppState, ids: readonly string[], tfMs: number): void {
    const now = Date.now(), of = `${state.lsMetric}|${state.timeframe}`, ident = `${ids.join(',')}|${of}`;
    // Each market's period follows the zoom (`lsViewPeriod`), named in its questions: the window asked around the view never changes it.
    const periods = lsPeriods(ids, tfMs, this.view);
    const ask = lsWindow(this.#held, this.#loading, ident, this.view, tfMs, now, periods);
    if (!ask) return;
    const { from, to } = ask, generation = ++this.#generation, source = this.hub.source;
    // Another round (other markets, series or timeframe) cancels what the last one still waits for, its background warming included.
    this.#round?.abort(); this.#warming?.abort(); this.#stopFollowing();
    const round = this.#round = new AbortController(), answers = new Map<string, LsSeries>(), settled = new Set<string>();
    // Another series: Bybit publishes one population, so its line stays drawn while the others are read (every line used to blank, the pane
    // looking slow to switch); another timeframe is other readings for all of them.
    if (this.#seriesOf !== of) {
      const sameTimeframe = this.#seriesOf.endsWith(`|${state.timeframe}`);
      this.#series = sameTimeframe ? this.#series.filter(s => s.population === lsPopulationOf(s.id.slice(0, s.id.indexOf(':')), state.lsMetric)) : [];
      this.#seriesOf = of;
    }
    this.#held = { ident, from, to, at: now, periods }; this.#loading = true;
    let over = false;
    const land = (final: boolean): void => {
      if (over || generation !== this.#generation) return;
      // Judged by the view as it is now (the zoom may have moved on while the round was read), a replay by what it draws.
      this.#series = lsLanded(ids, this.#series, answers, final, { view: this.view, want: lsPeriods(ids, tfMs, this.view), asked: periods, cut: replaying() ? pageNow() : Infinity });
      if (final) {
        over = true; window.clearTimeout(deadline); round.abort(); this.#stopFollowing();
        if (this.#round === round) this.#round = null;
        this.#loading = false;
        // A line still being read: its answer was, or the line was kept over an answer for a zoom since left (`lsLanded`).
        const at = Date.now(), pending = ids.some(id => answers.get(id)?.pending || this.#series.some(s => s.id === id && s.pending));
        if (this.#held) { this.#held.at = at; if (pending) this.#held.soon = at + LS_SOON_MS; }
        // A venue still being read is asked again shortly, the pane drawn then (a chart standing still draws nothing on its own); the other
        // series are warmed once none is, so their reads do not queue before it at the venue.
        if (pending) this.#soon = window.setTimeout(() => { this.#soon = 0; this.invalidate(); }, LS_SOON_MS + 50);
        else this.#warm(ids, state, from, to, periods);
      }
      this.invalidate();
    };
    const deadline = this.#deadline = window.setTimeout(() => land(true), LS_ROUND_MS);
    const shown = this.#shownStore();
    // The line drawn for a venue of this population (an answer, or what was kept), if any.
    const line = (id: string, population: LsPopulation): LsSeries | undefined => this.#series.find(s => s.id === id && s.points.length > 0 && s.population === population);
    const read = (id: string, attempt: number): void => {
      void source.longShort(id, state.lsMetric, state.timeframe, from, to, round.signal, LS_BUDGET_MS, periods.get(id) || undefined)
        // Failed in the period asked: a failure of a zoom since left leaves the line of this zoom as it is (`lsLanded`).
        .catch((): LsSeries => ({ id, population: null, periodMs: periods.get(id) ?? 0, points: [], status: 'failed' }))
        .then(series => {
          if (over || generation !== this.#generation) return;
          answers.set(id, series);
          // Every venue has answered once: a view that moves meanwhile asks its own window at once (that round cancels these follow-ups)
          // rather than wait for a slow venue's last follow-up. Only a moved view can: the minute's refresh counts from the round's start
          // (`held.at`), and the round (`LS_ROUND_MS`, 45 s) ends before it.
          if (answers.size === ids.length) this.#loading = false;
          // A venue's readings as the server answered them, kept for the next time the pane is shown (a final answer: a pending one comes again).
          if (shown && !series.pending && series.points.length && series.population && series.periodMs) shown.add(`${id}|${series.population}|${series.periodMs}`, series.points);
          // Still being read: drawn as it is, asked again a little later each time (each answer is the source's, not a new read); settled
          // once it is not. A pane that is off or a page that is away asks nothing: the round is dropped as it stands (no venue is called
          // failed for it: a slow one is only slow), and the pane drawn again asks a whole round anew.
          if (series.pending) {
            const timer = window.setTimeout(() => {
              this.#followups.delete(timer);
              if (over || generation !== this.#generation) return;
              if (this.root.hidden || document.hidden) drop(); else read(id, attempt + 1);
            }, lsFollowDelay(attempt));
            this.#followups.add(timer);
          } else settled.add(id);
          land(settled.size === ids.length);
        });
    };
    /** The round given up as it stands, its lines kept: nothing more is asked, and the next draw asks a whole round. */
    const drop = (): void => {
      over = true; window.clearTimeout(deadline); round.abort(); this.#stopFollowing();
      if (this.#round === round) this.#round = null;
      this.#loading = false; this.#held = null;
    };
    for (const id of ids) read(id, 0);
    // What was drawn the last time, drawn at once: the server's answers can wait twenty seconds and more behind the page's other requests to
    // it while the page loads. Marked pending (its venue is being read); the answer replaces it, a round that ends without one leaves it stale.
    // Never over a final answer of this round (read, empty or failed: what it says stands), nor over a line that reaches as far (another
    // period's, drawn before this window).
    if (shown) for (const id of ids) {
      const venue = id.slice(0, id.indexOf(':')), population = lsPopulationOf(venue, state.lsMetric), periodMs = periods.get(id) ?? 0;
      if (!population || !periodMs || line(id, population)?.periodMs === periodMs) continue;
      void shown.get(`${id}|${population}|${periodMs}`).then(points => {
        const answer = answers.get(id);
        if (over || generation !== this.#generation || !points || (answer && !answer.pending)) return;
        const inWindow = points.filter(p => p.t >= from - periodMs && p.t < to);
        if (!inWindow.length) return;
        const kept: LsSeries = { id, population, periodMs, points: inWindow, status: 'ok', pending: true }, current = line(id, population);
        // Over a line of another period: a finer one where it has a step in view (a zoom back in), a coarser one only where it reaches further;
        // never over the line of the period the view asks now (the zoom moved on while the store was read).
        const wanted = lsPeriods([id], tfMs, this.view).get(id), cut = replaying() ? pageNow() : Infinity;
        if (current && (current.periodMs === periodMs || (periodMs !== wanted && current.periodMs === wanted)
          || (periodMs < current.periodMs ? !lsDrawnIn(kept, this.view, cut) : lsReach(current) >= lsReach(kept)))) return;
        this.#series = this.#series.some(s => s.id === id) ? this.#series.map(s => s.id === id ? kept : s) : [...this.#series, kept];
        this.invalidate();
      });
    }
  }

  /**
   * Read the other series for the window just answered, quietly, once a window: the source keeps them (its long/short cache), so switching to
   * one draws at once instead of waiting for the venues' pages. Only Binance's, OKX's and Gate's change with the series; one read at a time,
   * nothing drawn.
   */
  #warm(ids: readonly string[], state: AppState, from: number, to: number, periods: ReadonlyMap<string, number>): void {
    // Not for a pane that is off or a page that is away.
    if (this.root.hidden || !paneOn(state, 'ls') || document.hidden) return;
    // Keyed by each venue's period asked (`lsViewPeriod`): a zoom into another is another series of the cache, warmed again; a window whose
    // end only moved on by minutes is the same.
    const chosen = ids.filter(id => LS_CHOSEN_VENUES.includes(id.slice(0, id.indexOf(':'))));
    const key = `${chosen.map(id => `${id}@${periods.get(id) ?? 0}`).join(',')}|${state.timeframe}|${Math.floor(from / HOUR)}`;
    if (!chosen.length || this.#warming || this.#warmed === key) return;
    // Its own lifetime: cancelled with the pane's settings, and given up with the round's deadline, so it never holds a connection for good.
    const warming = this.#warming = new AbortController(), timer = window.setTimeout(() => warming.abort(), LS_ROUND_MS);
    const source = this.hub.source, others = LS_METRICS.filter(m => m !== state.lsMetric);
    // Asked with no wait (budget 0): the source starts each read and answers at once, so no request holds one of the browser's connections to
    // the server; the reads go on in the source's cache, which is what a switch to the series draws from. Warmed once every series came back
    // read: one cancelled (a new round, the pane's settings, the deadline), failed or still being read (`pending`) is warmed again with the next
    // round, by then from the source's cache (which keeps a failing venue to one question a minute). A source from before the budget waits for
    // the reads, as it always did.
    void Promise.allSettled(chosen.flatMap(id => others.map(metric => source.longShort(id, metric, state.timeframe, from, to, warming.signal, 0, periods.get(id) || undefined))))
      .then(results => { if (!warming.signal.aborted && results.every(r => r.status === 'fulfilled' && r.value.status !== 'failed' && !r.value.pending)) this.#warmed = key; })
      .finally(() => { window.clearTimeout(timer); if (this.#warming === warming) this.#warming = null; });
    // An abort settles the requests at once (their promises reject): the gate opens with it.
    warming.signal.addEventListener('abort', () => { if (this.#warming === warming) this.#warming = null; }, { once: true });
  }

  /** What the pane drew last, for the Range summary of a selection made in it (range/ls-lines.ts); null with nothing drawn. */
  get rangeHeld(): LsPaneHeld | null { return this.#rangeHeld; }
  /** Whether the pane last drew Net exposure by PnL, which the Range tool does not sum up (it says so). */
  get netDrawn(): boolean { return this.#netDrawn; }
  #netDrawn = false;
  #rangeHeld: LsPaneHeld | null = null;
  /** What `#rangeHeld` was made from: the series held and Hyperliquid's lines, the markets, the replay's cut, the window asked and what was being read. */
  #rangeOf: { series: readonly LsSeries[]; hl: readonly HlLine[]; sig: string } | null = null;
  /**
   * Keep what this drawing is made of: the same object while none of it changes (a pointer move draws the pane again with it): the exchanges'
   * series, and Hyperliquid's lines with what they count (their own section of the summary; the same arrays while `#hlLines` keeps them).
   */
  #keep(state: AppState, ids: readonly string[], series: readonly LsSeries[], tfMs: number, now: number, hl: readonly HlLine[]): void {
    const ident = `${ids.join(',')}|${state.lsMetric}|${state.timeframe}`, held = this.#held?.ident === ident ? this.#held : null, replayAt = replaying() ? Math.floor(now / 60_000) * 60_000 : null;
    const reading = hl.length > 0 && this.#hl.reading;
    const sig = `${lsHeldKey(state, ids)}|${series.map(s => `${s.id}:${s.points.length}:${s.status}:${s.pending ? 1 : 0}`).join(',')}|${held?.from}|${held?.to}|${this.#loading}|${replayAt}|${reading}`;
    if (this.#rangeOf?.series === this.#series && this.#rangeOf.hl === hl && this.#rangeOf.sig === sig) return;
    this.#rangeOf = { series: this.#series, hl, sig };
    const fixedSince = hl.find(line => line.fixed)?.fixed?.since ?? null;
    this.#rangeHeld = {
      key: lsHeldKey(state, ids), tf: state.timeframe, tfMs, ids, series, asked: held ? { from: held.from, to: held.to } : null, loading: this.#loading, replayAt,
      hl: hl.length ? { unit: state.lsHlUnit, fixedSince, reading, lines: hl.map(line => ({ key: line.key, name: hlName(line.key), points: line.points, periodMs: line.periodMs })) } : null,
    };
  }

  protected draw(): void {
    this.#lines = null;
    this.#table.clear();
    const rangeHeld = this.#rangeHeld;
    this.#paint();
    // The Range summary is worked out again only for new readings (a pointer move draws the pane from the same snapshot).
    if (this.#rangeHeld !== rangeHeld) this.rangeChanged();
    const at = this.pointer;
    if (this.#lines && at) this.#card.show(this.#lines, at.x, at.y); else this.#card.hide();
  }
  protected override undrawn(): void { this.#lines = null; this.#table.clear(); this.#card.hide(); }
  protected override ownsPoint(x: number): boolean { return this.#table.owns(x, this.pointer); }
  // A press or a tap on a row hides its line or shows it again (line-isolate.ts): the table takes it.
  protected override ownsPress(x: number): boolean { return this.#table.takesPress(x, this.pointer); }
  protected override claimTap(p: Pt): boolean { return this.#table.tap(p); }

  /**
   * Net exposure by PnL's bars, the holes in the fixed groups' readings and what the view reads of a fixed group, kept while nothing they are made of
   * changes (the files held, the groups, a replay's minute, the view's UTC days or the rollup, the bar length, the bar under way): a pointer or a
   * view moving within them draws the same bars.
   */
  #netMemo: { key: string; file: HlFixed | null; bars: NetBar[]; gaps: NetGap[]; fixed: NetFixed | null } | null = null;
  #net(state: AppState, now: number, barMs: number): { bars: NetBar[]; gaps: NetGap[]; fixed: NetFixed | null } {
    const v = this.view, live = state.lsNetGroups === 'live';
    // The live labels' rows are read with fixed groups too: they are every HyperTracker snapshot on record, which says who left a hole out.
    this.#hl.ensure(v.t0, v.t1, Date.now(), () => this.invalidate());
    if (!live) this.#hl.ensureFixed(v.t0, v.t1, Date.now(), () => this.invalidate());
    const cut = replaying() ? Math.floor(now / 60_000) * 60_000 : Infinity, wide = v.t1 - v.t0 > HL_MAX_DAYS * DAY;
    const days = wide ? 'rollup' : `${Math.floor(v.t0 / DAY)}-${Math.floor(v.t1 / DAY)}`, file = live ? null : this.#hl.fixed(v.t0, v.t1);
    const key = `${this.#hl.version}|${state.lsNetGroups}|${cut}|${days}|${barMs}|${Math.floor(now / barMs)}`;
    if (this.#netMemo && this.#netMemo.key === key && this.#netMemo.file === file) return this.#netMemo;
    let bars: NetBar[] = [], gaps: NetGap[] = [], fixed: NetFixed | null = null;
    // Every HyperTracker snapshot on record over the files read, and the stretch they were read for (the view's UTC days and the day before, or the
    // whole rollup): a hole is judged only by the files that cover it.
    const around = this.#hl.rowsAround(v.t0, v.t1), snapshots = around.rows.filter(r => r.fetchedAt <= cut);
    const held = (from: number, to: number): boolean => this.#hl.holds(from, to, wide);
    const range = wide ? undefined : { lo: Math.floor(v.t0 / DAY) * DAY - DAY, hi: Math.floor(v.t1 / DAY) * DAY + DAY };
    if (live) {
      const readings = netReadingsLive(snapshots);
      bars = netBars(readings, barMs, now);
      // A hole in the snapshots on record: the provider sent none there (the Depth pane's rule).
      gaps = netGapsBy(netGaps(readings, around.periodMs), HOLD_PERIODS * around.periodMs, { snapshots: null, held, ...(range ? { range } : {}) });
    } else if (file) {
      const readings = netReadingsFixed({ rows: file.rows.filter(r => r.fetchedAt <= cut) }), period = file.kind === 'day' ? HL_PERIOD_MS : HL_ROLLUP_MS;
      bars = netBars(readings, barMs, now);
      // A hole between two of its readings is never bridged, and says who left it out: where the provider's snapshots came, the groups were not
      // recorded; where none came, the provider's (only inside the file: not before its anchor nor past its following).
      gaps = netGapsBy(netGaps(readings, period), HOLD_PERIODS * period, { snapshots: snapshots.map(r => r.fetchedAt), snapHoldMs: HOLD_PERIODS * around.periodMs, held, ...(range ? { range } : {}) });
      // The file's first row is the anchor's own snapshot: both groups' positions then, against which a shrinking group is read.
      const first = file.rows[0];
      fixed = { since: file.fetchedAt, members: file.members, anchorOpen: first ? first.pos[2] + first.pos[3] + first.neg[2] + first.neg[3] : null };
    }
    this.#netMemo = { key, file, bars, gaps, fixed };
    return this.#netMemo;
  }

  /**
   * Net exposure by PnL (hl-net.ts): a bar per 12 hours (or per drawn candle where those are longer), the mean difference of its readings, in one
   * neutral ink for both signs, about a solid zero line on a scale in %; the bar under way lighter and outlined in dashes; with the groups fixed,
   * when they were fixed and the stretches they were not recorded. The table (or the card) reads the bar under the pointer, else the newest.
   */
  #netPaint(state: AppState, now: number, tf: number, readout: Element | null): void {
    const { ctx, palette: p, view: v } = this, pw = this.plotW, ph = this.h, live = state.lsNetGroups === 'live';
    const barMs = netBarMs(drawnTimeframe(tf, v.t1 - v.t0, pw).ms);
    const { bars, gaps, fixed } = this.#net(state, now, barMs);
    // One series: no line to pick out or hide, and no Range summary (Range sums up the long shares, which this view does not draw).
    this.#rowKeys = []; this.#drawable = []; this.#menuLines = [];
    if (this.#rangeHeld) { this.#rangeHeld = null; this.#rangeOf = null; }
    if (!this.#netDrawn) { this.#netDrawn = true; this.rangeChanged(); }
    const shown = bars.filter(b => b.end > v.t0 && b.start < v.t1), blank = !shown.length;
    let lo = 0, hi = 0;
    for (const b of shown) { lo = Math.min(lo, b.value); hi = Math.max(hi, b.value); }
    const pad = Math.max((hi - lo) * 0.08, 0.01), min = lo - pad, max = hi + pad, top = 8, bottom = ph - 8, ink = netInk(p);
    const y = (x: number): number => top + (max - x) / (max - min) * (bottom - top);
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, pw, ph); ctx.clip();
    // The stretches with no reading: shaded, never bridged, and marked as the Depth pane marks its gaps (a dotted line at each end, who left it out
    // in the middle, upright where narrow).
    for (const g of gaps) {
      const x0 = Math.max(0, v.xOf(g.from, pw)), x1 = Math.min(pw, v.xOf(g.to, pw));
      if (x1 - x0 < 1) continue;
      ctx.globalAlpha = 0.12; ctx.fillStyle = p.muted; ctx.fillRect(x0, 0, x1 - x0, ph); ctx.globalAlpha = 1;
    }
    paintGaps(ctx, gaps.map(g => ({ ...g, drawn: false })), { xOf: time => v.xOf(time, pw), pw, ph, mid: ph / 2, muted: p.muted, bg: p.bg, text: netGapText });
    if (!blank) {
      const y0 = y(0);
      for (const b of shown) {
        const xa = Math.round(v.xOf(b.start, pw)), xb = Math.round(v.xOf(b.end, pw)), left = xa, width = Math.max(1, xb - xa - (xb - xa > 3 ? 1 : 0));
        const yv = y(b.value), y1 = Math.round(Math.min(yv, y0)), h = Math.max(1, Math.round(Math.abs(yv - y0)));
        ctx.fillStyle = ink; ctx.globalAlpha = b.partial ? 0.35 : 1; ctx.fillRect(left, y1, width, h); ctx.globalAlpha = 1;
        // The bar under way: lighter, and outlined in dashes (its readings are not all in).
        if (b.partial && width > 2 && h > 2) { ctx.strokeStyle = ink; ctx.setLineDash([3, 2]); ctx.strokeRect(left + 0.5, y1 + 0.5, width - 1, h - 1); ctx.setLineDash([]); }
      }
      // Zero: equal net exposure in dollars, solid.
      ctx.strokeStyle = p.muted; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(0, Math.round(y0) + 0.5); ctx.lineTo(pw, Math.round(y0) + 0.5); ctx.stroke();
    }
    if (fixed) {
      // Where the groups were written down, a hairline where it is in view; when, in UTC, at the plot's top left.
      const xa = v.xOf(fixed.since, pw);
      if (xa >= 0 && xa <= pw) { ctx.strokeStyle = p.muted; ctx.setLineDash([2, 3]); ctx.beginPath(); ctx.moveTo(Math.round(xa) + 0.5, 0); ctx.lineTo(Math.round(xa) + 0.5, ph); ctx.stroke(); ctx.setLineDash([]); }
      const label = t('Groups fixed at {time} UTC', { time: clock(fixed.since, true, 'utc') }), baseline = ctx.textBaseline;
      ctx.textAlign = 'left'; ctx.textBaseline = 'top'; ctx.lineWidth = 3; ctx.lineJoin = 'round'; ctx.strokeStyle = p.panel; ctx.strokeText(label, 8, 4); ctx.lineWidth = 1;
      ctx.fillStyle = p.muted; ctx.fillText(label, 8, 4); ctx.textBaseline = baseline;
    }
    ctx.restore();
    // The scale in %, zero exactly where it falls.
    if (!blank) {
      const { values, digits } = rateTicks(min, max, bottom - top, 22), baseline = ctx.textBaseline;
      ctx.fillStyle = p.muted; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      for (const value of values) this.scaleSays(tickText(value, Math.min(digits, 1)), y(value));
      ctx.textBaseline = baseline;
    } else {
      ctx.fillStyle = p.muted; ctx.textAlign = 'left';
      ctx.fillText(this.#hl.reading ? t('Reading the long/short ratios…') : live && this.#hl.failed(v.t0, v.t1) ? t('The long/short ratios could not be read just now; trying again in a minute.')
        : !live && !fixed ? t('No fixed groups for this view.') : t('No long/short readings for this time.'), 12, ph / 2);
    }
    // The bar read: under the pointer, else the newest in view; past the newest (or over the price axis), the newest, and the cursor there.
    const hover = state.hover, newest = shown[shown.length - 1] ?? null;
    let time = hover ? hover.t : Math.min(now, v.t1), bar = netBarAt(bars, time);
    if (!bar && newest && time >= newest.end) { bar = newest; time = newest.start; if (hover && this.pointer) this.cursorT = newest.start; }
    if (!hover && !bar && newest) { bar = newest; time = newest.start; }
    const gap = gaps.find(g => time > g.from && time < g.to) ?? null;
    const within = bar ? gaps.filter(g => g.from < bar.end && g.to > bar.start) : [];
    if (bar) this.reads(bar.start, bar.end);
    const card = netCardLines({ bar, time, barMs, live, fixed, latest: !hover, gap, within });
    const room: TableRoom = { w: this.w, h: ph, plotW: pw, axisW: scaleW(this.store.state), pointing: this.pointer !== null, rest: !hover };
    const heads = [venueLabel(HL), t('Net'), t('Open value'), ...(fixed ? [t('Members')] : [])];
    // The table keeps its place over a time with no reading (dashes, and why under them): it went away under the pointer otherwise.
    const at = bar?.start ?? Math.floor(time / barMs) * barMs;
    const foot = `${hover || !bar ? clock(at, true) : `${t('newest')} ${clock(at, true)}`} · ${netAverageName(barMs, bar?.partial ?? false)}`;
    const placed = state.lsTable && !blank ? this.#table.draw(ctx, p, room, { heads, minCols: 2, plateMin: 2, focus: -1, foot, rows: netTableRows(bar, fixed, p), lines: tableLines(card), restKey: `${state.marketId}\u0001net\u0001${state.lsNetGroups}\u0001${barMs}` }) : null;
    if (hover && this.pointer && !placed) this.#lines = card;
    const neg = hlName(live ? 'neg' : 'negFixed'), pos = hlName(live ? 'pos' : 'posFixed');
    if (isPhone()) {
      const read = bar, when = clock(at, true), older = !!hover && read !== newest;
      if (!read) { this.#reading = null; this.#phone.nothing(hover ? when : null); }
      else {
        // In plain ink (an exposure is neither a buy nor a sell) and by the bar's own name: it is measured against both groups' positions together, each
        // figure under it against that group's own, so "longer by" would be wrong, and may even name the wrong group where one is much the larger.
        const lead: Piece = { text: `${t('Difference')} ${netPct(read.value)}`, less: `Δ ${netPct(read.value)}` };
        // A pair: both of them, or neither (`less`).
        const own = (g: NetGroup, key: string): Piece[] => g.own === null ? [] : [`${hlName(key)} ${netPct(g.own)}`].map(text => ({ text, less: text })), lean = netLean(read, live);
        this.#reading = () => tableReading(['', ...heads.slice(1)], netTableRows(read, fixed, p), `${when} · ${netAverageName(barMs, read.partial)}`, undefined, lean ? [netSentence(lean)] : []);
        this.#phone.say({ lead, rest: [...own(read.pos, 'pos'), ...own(read.neg, 'neg')], at: older ? when : null, scope: `${venueLabel(HL)} · ${live ? t('Live labels') : t('Fixed groups')}` });
      }
    }
    setHtml(readout, bar ? `${t('Difference')} <b>${netPct(bar.value)}</b> · ${pos} ${netText(bar.pos.own)} · ${neg} ${netText(bar.neg.own)}${bar.partial ? ` · <span class="muted">${netAverageName(barMs, true)}</span>` : ''}` : '');
  }

  #paint(): void {
    const { ctx, palette: p, view: v } = this, pw = this.plotW, ph = this.h, state = this.store.state, now = pageNow();
    const tf = TIMEFRAMES[state.timeframe] ?? HOUR, readout = this.head.querySelector('.readout');
    // The exchanges' lines unless switched off (nothing is read from them then), and Hyperliquid's unless switched off: either family alone
    // keeps the scale to itself.
    const listed = lsIds(state, this.hub), hlCan = hlApplies(state, this.hub);
    // Net exposure by PnL where Hyperliquid's groups can be read; a saved choice of it anywhere else (another coin, no pass, a layout made where it
    // was) draws the long shares, its choice hidden.
    const offered = hlCan && this.#hl.readable(Date.now()), net = offered && state.lsView === 'net';
    this.#modeControls(offered, net, listed.length > 0);
    if (net) { this.#menuLines = []; this.#offer(true, true, false, false); this.#showControls(false, false, false); this.#lineMenu.sync(''); this.#netPaint(state, now, tf, readout); return; }
    if (this.#netDrawn) { this.#netDrawn = false; this.rangeChanged(); }
    const ids = state.lsExchanges ? listed : [], hlOn = state.lsHl !== 'off' && hlCan;
    this.#showControls(listed.length > 0, hlCan, hlOn);
    if (!ids.length && !hlOn) {
      ctx.fillStyle = p.muted; ctx.textAlign = 'left';
      const why = lsEmptyWhy({ listed: listed.length > 0, exchanges: state.lsExchanges, hlCan, hl: state.lsHl !== 'off', btc: currentCoin().coin === 'BTC' });
      // Wrapped to the plot (a phone's pane is narrower than one sentence), the lines standing around the pane's middle.
      const rows = why.flatMap(text => wrapText(s => ctx.measureText(s).width, text, Math.max(80, pw - 24)));
      rows.forEach((line, i) => ctx.fillText(line, 12, ph / 2 + (i - (rows.length - 1) / 2) * 15));
      setHtml(readout, ''); this.#rangeHeld = null; this.#rangeOf = null; this.#menuLines = []; this.#offer(offered, false, listed.length > 0, hlCan); this.#reading = null; this.#phone.nothing(); return;
    }
    if (ids.length) this.#load(state, ids, tf);
    // Replay: only what had been published by the moment shown.
    const series = this.#series.filter(s => ids.includes(s.id)).map(s => replaying() ? { ...s, points: s.points.filter(q => q.t + s.periodMs <= now) } : s);
    const shown = series.filter(s => s.points.length);
    // Hyperliquid's lines, on the same scale as the exchanges' (one unit: the share long).
    const hl = hlOn ? this.#hlLines(state, now) : [];
    // The Range summary reads both, the exchanges by population and Hyperliquid's groups in a section of their own (range/ls-lines.ts).
    if (ids.length || hl.length) this.#keep(state, ids, series, tf, now, hl); else { this.#rangeHeld = null; this.#rangeOf = null; }
    // Where Hyperliquid's lines could be expected and are not drawn, the card and the table say why: on BTC with its venue on, its perpetual not
    // among the OI pane's markets (its choice is then hidden); with the groups fixed, no group read for this view.
    const hlMissing: InfoLine[] = !hlCan && ids.length && state.lsHl !== 'off' && currentCoin().coin === 'BTC' && !state.disabledVenues.includes('hyperliquid')
      ? [{ text: t('Hyperliquid\'s lines need its BTC perpetual among the open-interest markets: the OI pane\'s Venues, with Hyperliquid\'s venue on.'), color: 'muted', wrap: true, rule: true }]
      : hlOn && state.lsHl === 'fixed' && !hl.some(line => line.fixed) && !this.#hl.reading ? [{ text: t('No fixed groups for this view.'), color: 'muted', wrap: true, rule: true }] : [];
    // No step in view (readings held for another time draw nothing here): the pane says why.
    // Each line's key (coin-free) and colour; a hidden one is not drawn and the scale fits those that are (line-isolate.ts).
    const keyOf = (id: string): string => id.split(':')[0]!, hlKey = (line: HlLine): string => `hl:${line.key}`;
    const rowKeys = [...series.map(s => keyOf(s.id)), ...hl.map(hlKey)];
    const rowColors = [...series.map(s => VENUE_LINE[keyOf(s.id)] ?? p.text), ...hl.map(line => hlColor(line, p.dark))];
    const drawable = [...shown.map(s => keyOf(s.id)), ...hl.map(hlKey)], hidden = hiddenAmong(state.hiddenLines.ls, rowKeys, drawable);
    this.#rowKeys = rowKeys; this.#drawable = drawable;
    this.#menuLines = rowKeys.map((key, i) => ({ key, label: i < series.length ? venueLabel(series[i]!.id) : `${venueLabel(HL)} ${hlName(hl[i - series.length]!.key)}`, color: rowColors[i]! }));
    this.#lineMenu.sync(linesCount(hidden, rowKeys)); this.#offer(offered, false, listed.length > 0, hlCan);
    const shownOn = shown.filter(s => !hidden.has(keyOf(s.id))), hlOnly = hl.filter(line => !hidden.has(hlKey(line)));
    const range = lsRange([...shownOn, ...hlOnly], v.t0, v.t1), blank = !range;
    const lo = range?.lo ?? 0.45, hi = range?.hi ?? 0.55;
    const pad = Math.max((hi - lo) * 0.1, 0.005), min = lo - pad, max = hi + pad, top = 8, bottom = ph - 8;
    const y = (share: number): number => top + (1 - (share - min) / (max - min)) * (bottom - top);
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, pw, ph); ctx.clip();
    // Half long, half short, where it is inside the scale (the scale fits the lines: they move by tenths of a percent); an empty plot has no scale.
    if (!blank && min < 0.5 && max > 0.5) {
      ctx.strokeStyle = p.muted; ctx.setLineDash([4, 4]); ctx.beginPath(); ctx.moveTo(0, Math.round(y(0.5)) + 0.5); ctx.lineTo(pw, Math.round(y(0.5)) + 0.5); ctx.stroke(); ctx.setLineDash([]);
    }
    const ends: { id: string; x: number; y: number; tag?: string; keep?: boolean; faded?: boolean }[] = [], tags: EndTag[] = [];
    // Every line, an exchange's in its venue's colour and Hyperliquid's in its blue ramp (hl-sides.ts), as steps: a reading holds until the next,
    // and a gap longer than its hold breaks the line. The line a pointer is on (its table row, or its row in the Lines menu) is drawn last and
    // thicker, the others faded; hidden lines are not drawn.
    const drawn = [...shownOn.map(s => ({ id: keyOf(s.id), line: s, color: VENUE_LINE[keyOf(s.id)] ?? p.text, mark: s.id, tag: undefined as string | undefined })),
      ...hlOnly.map(line => ({ id: hlKey(line), line, color: hlColor(line, p.dark), mark: HL, tag: hlTag(line.key) as string | undefined }))];
    const pointed = this.#table.hovered, focus = hoverLine(pointed >= 0 ? rowKeys[pointed] ?? null : null, this.#menuHover, drawn.map(d => d.id));
    for (const d of frontLast(drawn, d => d.id, focus)) {
      const s = d.line, { front, faded } = lineLook(d.id, focus);
      ctx.globalAlpha = faded ? FADED_ALPHA : 1; ctx.strokeStyle = d.color; ctx.lineWidth = front ? 2.6 : 1.5; ctx.beginPath();
      let last: { x: number; y: number } | null = null, prevEnd = -Infinity, share = 0;
      for (let i = 0; i < s.points.length; i++) {
        const q = s.points[i]!, end = stepEnd(s, i);
        if (end < v.t0 || q.t > v.t1) { prevEnd = end; continue; }
        const x0 = v.xOf(q.t, pw), x1 = v.xOf(end, pw), yq = y(q.long);
        if (last && prevEnd === q.t) ctx.lineTo(x0, yq); else ctx.moveTo(x0, yq);
        ctx.lineTo(x1, yq); last = { x: x1, y: yq }; prevEnd = end; share = q.long;
      }
      ctx.stroke(); ctx.lineWidth = 1; ctx.globalAlpha = 1;
      if (last) ends.push({ id: d.mark, ...(d.tag ? { tag: d.tag } : {}), keep: d.id === focus, faded, ...last });
      if (last && s.points[s.points.length - 1]!.t <= v.t1) tags.push({ y: last.y, text: `${(share * 100).toFixed(1)}%`, color: d.color });
    }
    // Each line's venue mark (or Hyperliquid's tag) where it ends, kept apart from the others and inside the pane; a faded line's faded too.
    for (const e of placeEnds(ends, top + 6, bottom - 6)) {
      const ey = e.y;
      ctx.globalAlpha = e.faded ? FADED_MARK_ALPHA : 1;
      if (!e.tag) { drawVenueMark(ctx, e.id, Math.min(pw - 8, e.x + 8), ey, 12); ctx.globalAlpha = 1; continue; }
      const baseline = ctx.textBaseline, w = ctx.measureText(e.tag).width, tx = Math.max(2, Math.min(pw - w - 2, e.x + 4));
      ctx.fillStyle = p.text; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      // Over a halo of the pane's colour: a tag pushed in from the edge, or eight bands' in a short pane, sits over the lines' ends.
      ctx.lineWidth = 3; ctx.lineJoin = 'round'; ctx.strokeStyle = p.panel; ctx.strokeText(e.tag, tx, ey); ctx.lineWidth = 1;
      ctx.fillText(e.tag, tx, ey);
      ctx.textBaseline = baseline; ctx.globalAlpha = 1;
    }
    ctx.restore();
    ctx.fillStyle = p.muted; ctx.textAlign = 'left';
    const pct = (share: number): string => `${(share * 100).toFixed(1)}%`;
    this.endTags(tags);
    // The scale's figures only where lines are drawn (an empty plot's 45 % and 55 % were made up), once where the lines are flat.
    if (!blank) {
      this.scaleSays(pct(hi), y(hi));
      if (pct(lo) !== pct(hi)) this.scaleSays(pct(lo), y(lo));
      if (min < 0.5 && max > 0.5 && Math.abs(y(0.5) - y(hi)) > 14 && Math.abs(y(0.5) - y(lo)) > 14) this.scaleSays('50%', y(0.5));
    }
    if (blank) {
      ctx.textAlign = 'left';
      // Hyperliquid's files too: being read, could not be read (asked again a minute later), or refused, where they are the pane's only lines.
      const message = lsMessage(series, this.#loading || (hlOn && this.#hl.reading)), hlFailed = hlOn && this.#hl.failed(v.t0, v.t1);
      ctx.fillText(message === 'reading' ? t('Reading the long/short ratios…') : message === 'failed' || hlFailed ? t('The long/short ratios could not be read just now; trying again in a minute.')
        : hlOn && !series.length && this.#hl.refused ? t('Hyperliquid\'s lines are not available here.') : t('No long/short readings for this time.'), 12, ph / 2);
    }
    // Readout and popup: the moment under the pointer, else now; past the newest reading (or over the price axis), the newest, and the cursor there.
    const newest = Math.max(-Infinity, ...shownOn.map(s => s.points[s.points.length - 1]!.t), ...hlOnly.map(line => line.points[line.points.length - 1]!.t));
    let time = state.hover ? state.hover.t : Math.min(now, v.t1);
    if (time > newest && Number.isFinite(newest) && shown.every(s => !lsAt(s.points, time, s.periodMs)) && hl.every(line => !hlAt(line, time))) { time = newest; if (state.hover && this.pointer) this.cursorT = newest; }
    const hover = state.hover;
    // The readings in the table's rows, and under them the card's lines (why a venue has none, who each line counts): a table drawn, complete or not,
    // takes the card's place, as on every pane with one.
    const room: TableRoom = { w: this.w, h: ph, plotW: pw, axisW: scaleW(this.store.state), pointing: this.pointer !== null, rest: !hover }, card = [...lsCardLines(series, time, state.timeframe), ...hlCardLines(hl, time, state.lsHlUnit, state.lsHl), ...hlMissing];
    // One series: a row that repeats the header; no table, and the popup stays. Hyperliquid's lines alone: the head names it, the rows the groups.
    const alone = !series.length && hl.length > 0;
    const rows = boxedRows([...lsTableRows(series, time, p), ...hlTableRows(hl, time, p, alone)], rowKeys, rowColors, hidden, p.muted);
    const placed = state.lsTable && !blank && series.length + hl.length > 1 ? this.#table.draw(ctx, p, room, { heads: [alone ? venueLabel(HL) : '', t('Longs'), t('Shorts'), '×'], minCols: 3, plateMin: 3, focus: -1, foot: `${hover ? clock(time, true) : `${t('newest')} ${clock(time)}`} · ${state.timeframe}`, rows, lines: tableLines(card), restKey: `${state.marketId}\u0001${state.timeframe}\u0001${state.lsExchanges ? state.lsMetric : 'off'}\u0001${state.lsHl}\u0001${state.lsHlUnit}\u0001${state.lsView}\u0001${state.lsNetGroups}` }) : null;
    if (hover && this.pointer && !placed) this.#lines = card;
    const parts = series.filter(s => !hidden.has(keyOf(s.id))).map(s => {
      const q = lsAt(s.points, time, s.periodMs), name = venueLabel(s.id);
      if (s.status === 'serverOnly') return `<span class="muted">${name} ${t('not readable here')}</span>`;
      if (s.status === 'stale' && q) return `${name} <b class="muted">${pct(q.long)}</b>`;
      return q ? `${name} <b class="${q.long > 0.5 ? 'bid' : q.long < 0.5 ? 'ask' : ''}">${pct(q.long)}</b>` : `<span class="muted">${name} –</span>`;
    });
    const hlParts = hlOnly.map(line => {
      const at = hlAt(line, time), tag = hlTag(line.key);
      return at ? `${tag} <b class="${at.point.long > 0.5 ? 'bid' : at.point.long < 0.5 ? 'ask' : ''}">${pct(at.point.long)}</b>` : `<span class="muted">${tag} –</span>`;
    });
    if (isPhone()) {
      const shares = [...shownOn.flatMap(s => { const q = lsAt(s.points, time, s.periodMs); return q ? [q.long * 100] : []; }), ...hlOnly.flatMap(line => { const at = hlAt(line, time); return at ? [at.point.long * 100] : []; })];
      const lead = shareAnswer(shares), when = clock(time, true), older = !!hover && Number.isFinite(newest) && time < newest;
      const readable = series.filter(s => s.status !== 'serverOnly'), read = readable.filter(s => s.status !== 'failed' && lsAt(s.points, time, s.periodMs)).length;
      if (!lead) { this.#reading = null; this.#phone.nothing(hover ? when : null); }
      else {
        this.#reading = () => tableReading(['', t('Longs'), t('Shorts'), '×'], rows, when);
        // Counted alike in both lines: the venues whose reading is in the answer, Hyperliquid's groups being one. Sideways the caveat stands in this line itself.
        const extra = hlOnly.length && !series.some(s => keyOf(s.id) === 'hyperliquid') ? 1 : 0, venues = shownOn.filter(s => lsAt(s.points, time, s.periodMs)).length + extra, who = LS_WHO()[state.lsMetric];
        const short = !this.#loading && read < readable.length;
        this.#phone.say({ lead, rest: short && layoutMode() === 'phone-landscape' ? [] : [{ text: tn(venues, '{n} venue', '{n} venues') }], at: older ? when : null, scope: ids.length ? who : venueLabel(HL),
          caveat: short ? t('{n} of {m} venues', { n: read + extra, m: readable.length + extra }) : null });
      }
    }
    // Eight bands' figures do not fit a header (they were cut at its end): it names them, and the table and the popup read them.
    const bands = state.lsHl === 'pnl' ? t('8 PnL bands') : state.lsHl === 'size' ? t('8 size bands') : '';
    setHtml(readout, `${t('long')} ${[...parts, ...(hlOnly.length ? [`${venueLabel(HL)} ${bands ? `<span class="muted">${bands}</span>` : hlParts.join(' ')}`] : [])].join(' ')}`);
  }
}
