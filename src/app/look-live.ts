import type { Store } from './store.ts';
import type { Hub } from './hub.ts';
import type { HeatPane } from './panes/heat-pane.ts';
import type { SizesAnswer } from '../shared/footprint.ts';
import { TIMEFRAMES } from './hub.ts';
import { currentCoin } from './coin.ts';
import { kindOf } from './scope.ts';
import { venueLabel } from './venues.ts';
import { bookIds } from './book-markets.ts';
import { flowIds } from './cvd/ids.ts';
import { aggregateFamilies } from './cvd/model.ts';
import { RANK_MS } from './cvd/settings.ts';
import { bandCuts, buildStrip, rankMinutes, sizeBands } from './cvd/strip.ts';
import { amount, figure, inCoins, signedAmount } from './units.ts';
import { price as fmtPrice } from './format.ts';
import { niceStep } from './view.ts';
import { replaying } from './replay/clock.ts';
import { t } from './i18n.ts';
import {
  bookBars, bookHeat, flowRows, liqBars, liqHeatOf, miniCandles, miniPrices, miniWindow, sumBooks,
  type MiniBookRow, type MiniFigures, type MiniLive, type MiniScene,
} from './look-scene.ts';

const COLS = 160, ROWS = 140, BUBBLES = 24, LANE_ROWS = 34, BOOK_ROWS = 6, FLOW_VENUES = 5;
const SIZES_EVERY_MS = 15_000;

export interface LookLiveDeps { store: Store; hub: Hub; heat: HeatPane; /** Venues drawing now of those chosen ("26/28"), empty where not known. */ venues: () => string }

/**
 * The page behind the Design Studio, for its miniature: called every couple of seconds while the Studio is open, null until the map has drawn.
 * It reads what the page holds; only the taker flow and its split by size are asked for where the Flow column is out of sight, as that column asks.
 */
export function createLookLive({ store, hub, heat, venues }: LookLiveDeps): () => MiniLive | null {
  let version = 0, sizes: { key: string; answer: SizesAnswer } | null = null, askedAt = -Infinity, askedKey = '';

  const flowOf = (): MiniFigures['flow'] => {
    if (replaying()) return null;
    const s = store.state, ids = flowIds(s, hub.flow.ids), now = Date.now(), nowSec = Math.floor(now / 1000), ms = RANK_MS[s.cvd.rank], coins = inCoins();
    if (!ids.length || hub.mapFirst()) return null;
    const from = now - ms - 60_000;
    if (hub.flow.missing(ids, from).length) { void hub.ensureFlow(ids, from); return null; }
    const lanes = aggregateFamilies(hub.flow, ids, id => kindOf(s.markets, id)).aggregate, start = nowSec - ms / 1000 + 1;
    let buy = 0, sell = 0;
    const by = lanes.map(f => {
      let b = 0, sl = 0;
      for (const lane of f.lanes) { const series = coins ? hub.flow.coinsOf(lane.id) : hub.flow.get(lane.id); if (series && !series.empty) { b += series.buy(start, nowSec); sl += series.sell(start, nowSec); } }
      buy += b; sell += sl;
      return { label: venueLabel(f.key), net: b - sl, gross: b + sl };
    }).filter(f => f.gross > 0).sort((a, b) => b.gross - a.gross).slice(0, FLOW_VENUES);
    if (!(buy + sell > 0)) return null;
    const counted = lanes.flatMap(f => f.lanes.map(l => l.id)).sort(), minutes = rankMinutes(s.cvd), cuts = bandCuts(sizeBands(s.cvd)), key = `${counted.join(',')}|${minutes}|${cuts.join(',')}`;
    if (key !== askedKey || now - askedAt > SIZES_EVERY_MS) {
      askedKey = key; askedAt = now;
      hub.source.sizes(counted, [minutes], cuts).then(answer => { sizes = { key, answer }; }, () => { /* no split by size here: its rows stay away */ });
    }
    const split = sizes?.key === key ? buildStrip({ flow: hub.flow, counted, nowSec, settings: s.cvd, scope: s.scope, sizes: sizes.answer, state: 'ready', coins }).size : null;
    const bands = split?.state === 'ready' ? split.rows.map(r => { const v = coins ? r.coins : r; return v ? { label: r.range, net: v.buy - v.sell } : null; }).filter(r => r !== null) : [];
    return { buyShare: buy / (buy + sell), net: signedAmount(buy - sell), rising: buy >= sell, volume: amount(buy + sell), venues: flowRows(by, signedAmount), sizes: flowRows(bands.reverse(), signedAmount) };
  };

  return () => {
    const map = heat.miniature();
    if (!map) return null;
    const s = store.state, coins = inCoins(), barMs = TIMEFRAMES[s.timeframe] ?? 3_600_000, wide = miniWindow(map.view, barMs, map.now, map.follow);
    const candles = map.candles ? miniCandles(map.candles, wide, barMs) : [], w = miniPrices(wide, candles), price = map.price > 0 ? map.price : null, last = candles[candles.length - 1];
    const at = price ?? (w.p0 + w.p1) / 2, books = !replaying() && s.levels ? s.levels : null, ids = books ? bookIds(s) : [];
    const deep = books ? sumBooks(books, ids, w.p0, (w.p1 - w.p0) / LANE_ROWS, LANE_ROWS, coins) : null;
    const standing = !replaying() && s.liqLevels.on ? hub.liqLevels.standing() : null, prints = map.prints.filter(p => p.t >= w.t0 && p.t < w.t1).sort((a, b) => b.usd - a.usd).slice(0, BUBBLES), largest = prints[0]?.usd ?? 0;
    const scene: MiniScene = {
      ...w, version: ++version, barMs, price, rising: last ? last.c >= last.o : true, candles,
      heat: map.book ? bookHeat(map.book, w, COLS, ROWS) : map.liq ? liqHeatOf(map.liq, w, COLS, ROWS) : null,
      bubbles: prints.map(p => ({ t: p.t, price: p.price, size: p.usd / largest, buy: p.side === 'buy' })),
      lines: map.lines, vwaps: map.vwaps,
      liq: standing ? liqBars(standing, w, LANE_ROWS, at) : null,
      book: deep ? bookBars(deep, w, at) : [],
    };

    let book: MiniFigures['book'] = null, depth: MiniFigures['depth'] = null;
    if (books && deep && price) {
      // Ten dollars a row on Bitcoin, and as fine for its price on any other coin.
      const step = niceStep(price, 8_000), base = Math.floor(price / step), near = sumBooks(books, ids, (base - BOOK_ROWS) * step, step, BOOK_ROWS * 2 + 2, coins);
      const rows: { price: number; v: number; ask: boolean }[] = [];
      for (let i = 0; i < BOOK_ROWS; i++) { rows.push({ price: (base - i) * step, v: near.bid[BOOK_ROWS - i]!, ask: false }); rows.push({ price: (base + 1 + i) * step, v: near.ask[BOOK_ROWS + 1 + i]!, ask: true }); }
      const top = Math.max(...rows.map(r => r.v));
      const write = (ask: boolean): MiniBookRow[] => rows.filter(r => r.ask === ask).map(r => ({ price: fmtPrice(r.price, step), size: figure(r.v), width: top > 0 ? Math.round(r.v / top * 100) : 0 }));
      const own = books.books.find(b => b.id === s.marketId), bid = own?.bids.hi.reduce((m, v) => Math.max(m, v), 0) ?? 0, ask = own?.asks.lo.reduce((m, v) => Math.min(m, v), Infinity) ?? Infinity;
      if (top > 0) book = { asks: write(true).reverse(), bids: write(false), spread: bid > 0 && ask > bid && ask < Infinity && !own?.coarse ? `${((ask - bid) / price * 1e4).toFixed(ask - bid < price * 1e-5 ? 2 : 1)}bp` : '' };
      const bids = deep.bid.reduce((a, b) => a + b, 0), asks = deep.ask.reduce((a, b) => a + b, 0), lead = [...deep.venues].sort((a, b) => b[1] - a[1])[0];
      if (bids + asks > 0) depth = { bids: amount(bids), asks: amount(asks), top: lead ? { venue: venueLabel(lead[0]), share: `${Math.round(lead[1] / (bids + asks) * 100)}%` } : null };
    }
    const id = s.marketId, ramp = map.book ? heat.window : null;
    return {
      scene,
      figures: {
        symbol: s.markets.find(m => (m.instrumentId ?? m.id) === id)?.symbol ?? id.slice(id.indexOf(':') + 1), coin: currentCoin().coin, timeframe: s.timeframe,
        connection: replaying() ? { text: t('Replay'), live: false } : { text: s.status, live: s.connected }, venues: venues(),
        ramp: ramp && ramp.hi > 0 ? { lo: (coins ? figure : amount)(ramp.lo), hi: (coins ? figure : amount)(ramp.hi) } : null,
        price: price ? fmtPrice(price) : '–', book, depth, flow: flowOf(),
      },
    };
  };
}
