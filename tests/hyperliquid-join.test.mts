import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { HyperliquidConnector } from '../src/shared/venues.ts';
import { BookJoin, isCoarseFrame, joinFrames, joinedBand, readsFine, type GroupedFrame } from '../src/shared/hyperliquid-join.ts';

// Hyperliquid's index markets are read at two groupings and joined: fine rows near the price, coarse ones beyond (shared/hyperliquid-join.ts).

const XYZ = { coin: 'XYZ100', symbol: 'xyz:XYZ100', unit: 1 };
/** A small book around 27,005: bids every $10 from 27,000 down to 26,960 and coarse rows of $100 under them; asks alike above. */
const fine = (time: number): GroupedFrame => ({ time, bids: [[27000, 1], [26990, 2], [26980, 3], [26970, 4], [26960, 5]], asks: [[27010, 1.5], [27020, 2.5], [27030, 3.5]] });
// 26,900 holds the four fine rows 26,960 to 26,990 (14) and 6 more below 26,960; 27,100 holds the three fine asks (7.5) and 2.5 above 27,030.
const coarse = (time: number): GroupedFrame => ({ time, bids: [[27000, 1], [26900, 20], [26800, 30]], asks: [[27100, 10], [27200, 40]] });
const sent = (f: GroupedFrame, coin = 'xyz:XYZ100'): string => {
  const rows = (side: [number, number][]) => side.map(([px, sz]) => ({ px: String(px), sz: String(sz), n: 1 }));
  return JSON.stringify({ channel: 'l2Book', data: { coin, time: f.time, levels: [rows(f.bids), rows(f.asks)] } });
};

test('the two groupings of one moment join into one book: every order once, the coarse row at the seam cut to what the fine rows leave', () => {
  const got = joinFrames(coarse(5), fine(5))!;
  assert.deepEqual(got.seam, { lo: 26960, hi: 27030, fine: 10, coarse: 100 });
  assert.deepEqual(got.bids, [...fine(5).bids, [26900, 6], [26800, 30]]);
  assert.deepEqual(got.asks, [...fine(5).asks, [27100, 2.5], [27200, 40]]);
  const band = (p: number, side: 'bid' | 'ask') => { const b = joinedBand(p, side, got.seam); return [b.lo, b.hi]; };
  assert.deepEqual([band(27000, 'bid'), band(26960, 'bid'), band(26900, 'bid'), band(26800, 'bid')], [[27000, 27010], [26960, 26970], [26900, 26960], [26800, 26900]]);
  assert.deepEqual([band(27010, 'ask'), band(27030, 'ask'), band(27100, 'ask'), band(27200, 'ask')], [[27000, 27010], [27020, 27030], [27030, 27100], [27100, 27200]]);
  assert.equal(joinFrames(coarse(5), fine(6)), null, 'frames of two moments are never joined');
  // Fine rows that end exactly on a coarse edge leave no row between, and a coarse row all in fine rows is not repeated as dust.
  const even = joinFrames({ time: 1, bids: [[27000, 0.3], [26900, 7]], asks: [[27100, 1]] }, { time: 1, bids: [[27020, 0.1], [27000, 0.2]], asks: [[27030, 1]] })!;
  assert.deepEqual(even.bids, [[27020, 0.1], [27000, 0.2], [26900, 7]]);
  assert.deepEqual(even.asks, [[27030, 1]]);
});

test('a frame says which grouping it is by its prices', () => {
  assert.equal(isCoarseFrame(coarse(1)), true);
  assert.equal(isCoarseFrame(fine(1)), false);
  assert.equal(isCoarseFrame({ time: 1, bids: [[7130, 1], [7120, 1]], asks: [[7140, 1]] }), true, 'SP500: rows of $10');
  assert.equal(isCoarseFrame({ time: 1, bids: [[7134, 1], [7133, 1]], asks: [[7135, 1]] }), false, 'and of $1');
});

test('frames join in either order; without its fine partner a coarse frame stands alone from the next one on', () => {
  const j = new BookJoin();
  assert.equal(j.take(coarse(1)), null, 'waits for the fine one');
  assert.equal(j.take(fine(1))!.seam!.lo, 26960);
  assert.equal(j.take(fine(2)), null);
  assert.equal(j.take(coarse(2))!.seam!.lo, 26960);
  assert.equal(j.take(fine(3)), null, 'a fine frame alone is never a book: it ends 0.2 % away');
  assert.equal(j.take(coarse(4)), null);
  const alone = j.take(coarse(5))!;
  assert.deepEqual([alone.seam, alone.bids], [null, coarse(5).bids]);
  assert.equal(j.take(fine(5))!.seam!.lo, 26960, 'and its fine one, late, still makes it whole');
  j.reset();
  assert.equal(j.take(fine(6)), null);
  assert.equal(j.take(coarse(6))!.seam!.hi, 27030);
});

test('the connector reads both groupings of an index market, and one of every other coin', () => {
  const asked = (c: HyperliquidConnector): unknown[] => { const out: unknown[] = []; (c as unknown as { open(send: (p: unknown) => void): void }).open(p => out.push((p as { subscription: { type: string; nSigFigs?: number } }).subscription)); return out; };
  assert.deepEqual(asked(new HyperliquidConnector(XYZ)).map(s => (s as { nSigFigs?: number }).nSigFigs), [3, 4, undefined]);
  assert.deepEqual(asked(new HyperliquidConnector({ coin: 'ETH', symbol: 'ETH', unit: 1 })).map(s => (s as { nSigFigs?: number }).nSigFigs), [3, undefined]);
  assert.deepEqual([readsFine('xyz:SP500'), readsFine('BTC'), readsFine('kPEPE')], [true, false, false]);

  const now = Date.now(), hl = new HyperliquidConnector(XYZ);
  hl.state = 'connecting';
  hl.onMessage(sent(coarse(now)));
  assert.equal(hl.valued(now), null, 'half a book is no book');
  assert.equal(hl.state, 'connecting');
  hl.onMessage(sent(fine(now)));
  const book = hl.valued(now)!;
  assert.deepEqual([...book.bids.lo], [27000, 26990, 26980, 26970, 26960, 26900, 26800]);
  assert.deepEqual([...book.bids.hi], [27005, 27000, 26990, 26980, 26970, 26960, 26900]);
  assert.deepEqual([...book.asks.lo], [27005, 27010, 27020, 27030, 27100]);
  assert.deepEqual([...book.asks.hi], [27010, 27020, 27030, 27100, 27200]);
  // The next coarse frame waits for its fine one: the book stays what it was, and the feed is not taken for dead.
  hl.lastUpdate = now - 15_000;
  hl.onMessage(sent(coarse(now + 1)));
  assert.ok(hl.lastUpdate >= now);
  assert.deepEqual([...hl.valued(now)!.bids.lo], [...book.bids.lo]);
  hl.lastUpdate = now - 15_000;
  hl.onMessage(sent(fine(now + 9)));
  assert.equal(hl.lastUpdate, now - 15_000, 'a fine frame alone is no sign of a book: the coarse one could be gone');
  // The fine ones stop coming: the coarse book alone, as every other coin's.
  hl.onMessage(sent(coarse(now + 20)));
  const left = hl.valued(Date.now())!;
  assert.deepEqual([[...left.bids.lo], [...left.bids.hi]], [[27000, 26900, 26800], [27050, 27000, 26900]]);
});

test('real frames of both index markets: each joined book holds what the coarse one holds, in rows that touch and never overlap', () => {
  const pairs = JSON.parse(fs.readFileSync('tests/fixtures/hyperliquid-two-groupings.json', 'utf8')) as { coin: string; coarse: GroupedFrame; fine: GroupedFrame }[];
  assert.ok(pairs.length >= 8 && new Set(pairs.map(p => p.coin)).size === 2);
  for (const p of pairs) {
    assert.deepEqual([isCoarseFrame(p.coarse), isCoarseFrame(p.fine)], [true, false]);
    const got = joinFrames(p.coarse, p.fine)!, sum = (rows: [number, number][]) => rows.reduce((s, r) => s + r[1], 0);
    for (const side of ['bids', 'asks'] as const) {
      assert.ok(Math.abs(sum(got[side]) / sum(p.coarse[side]) - 1) < 1e-9, `${p.coin} ${side}`);
      const bands = got[side].map(([price]) => joinedBand(price, side === 'bids' ? 'bid' : 'ask', got.seam));
      for (let i = 1; i < bands.length; i++) assert.ok(side === 'bids' ? bands[i]!.hi <= bands[i - 1]!.lo : bands[i]!.lo >= bands[i - 1]!.hi, `${p.coin} ${side} ${i}`);
      assert.ok(got[side].length > 25 && bands.every(b => b.hi > b.lo));
    }
  }
});
