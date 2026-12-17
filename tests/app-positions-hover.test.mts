// A position's dot under the pointer: which one it is, what its box says and how its line runs (src/app/positions/hover.ts).
import test from 'node:test';
import assert from 'node:assert/strict';
import { DOT_GROUP, type PositionsDots } from '../src/app/positions/format.ts';
import { dotAt, dotKey, dotLines, DotRun, profitAt } from '../src/app/positions/hover.ts';
import { RUN_MS, RUN_WAIT_MS, runAt } from '../src/app/positions/life-path.ts';
import { dotRadius } from '../src/app/positions/model.ts';
import { setUnits } from '../src/app/units.ts';

const DAY = Date.parse('2026-12-05T00:00:00Z'), H = 3_600_000;
interface Row { t: number; price: number; usd: number; side: 1 | -1; group?: number; band?: number }
function dots(rows: readonly Row[], dayStart = DAY): PositionsDots {
  const anchor = { asOf: dayStart + 24 * H + 7 * 60_000, createdAt: dayStart + 24 * H + 8 * 60_000, fetchedAt: dayStart + 24 * H + 9 * 60_000 };
  return {
    day: new Date(dayStart).toISOString().slice(0, 10), dayStart, anchor, n: rows.length, skipped: 0,
    t: Float64Array.from(rows, r => r.t), price: Float64Array.from(rows, r => r.price), usd: Float64Array.from(rows, r => r.usd), side: Int8Array.from(rows, r => r.side), group: Uint8Array.from(rows, r => r.group ?? DOT_GROUP.profitable),
    band: Int8Array.from(rows, r => r.band ?? -1), banded: rows.some(r => r.band !== undefined),
  };
}
// A day across 960 px and $1,000 up 500 px: an hour is 40 px, $2 a pixel.
const plot = { t0: DAY, t1: DAY + 24 * H, p0: 47_000, p1: 48_000, pw: 960, ph: 500 };

test('the small dot over a large one answers, the large one where the pointer is off the small, and nothing beside them', () => {
  const set = dots([{ t: DAY + 6 * H, price: 47_500, usd: 5_000_000, side: 1 }, { t: DAY + 6 * H, price: 47_520, usd: 2_000, side: -1 }]);
  const small = dotAt([set], plot, 'profitable', 240, 240);
  assert.equal(small?.i, 1);
  assert.deepEqual([small!.longs, small!.shorts], [1, 0], 'the large long is the other one there');
  assert.ok(Math.abs(small!.x - 240) < 1e-9 && Math.abs(small!.y - 240) < 1e-9);
  const large = dotAt([set], plot, 'profitable', 252, 250);
  assert.equal(large?.i, 0);
  assert.deepEqual([large!.longs, large!.shorts], [0, 0]);
  // On the large one's ring, with a small one there too: the ring.
  const ringed = dots([{ t: DAY + 6 * H, price: 47_500, usd: 5_000_000, side: 1 }, { t: DAY + 6.5 * H, price: 47_500, usd: 2_000, side: -1 }]);
  assert.equal(dotAt([ringed], plot, 'profitable', 260, 250)?.i, 0);
  assert.equal(dotAt([ringed], plot, 'profitable', 257, 250)?.i, 1);
  assert.equal(dotAt([set], plot, 'profitable', 240 + dotRadius(5_000_000) + 3, 250), null);
});

test('one still open answers before one closed since, but for a large one\'s middle', () => {
  // A large one closed since, a small one still open over its edge, another small one closed since beside its middle.
  const set: PositionsDots = { ...dots([{ t: DAY + 6 * H, price: 47_500, usd: 5_000_000, side: 1 }, { t: DAY + 6.2 * H, price: 47_500, usd: 50_000, side: -1 }, { t: DAY + 6.4 * H, price: 47_500, usd: 5_000_000, side: -1 }]), gone: Uint8Array.of(1, 1, 0) };
  assert.equal(dotAt([set], plot, 'profitable', 240, 250)?.i, 0, 'its middle');
  assert.equal(dotAt([set], plot, 'profitable', 256, 250)?.i, 2, 'the open one\'s middle first of all');
  assert.equal(dotAt([set], plot, 'profitable', 248, 252)?.i, 2, 'the one still open, large as it is, before the small one closed since');
  assert.equal(dotAt([{ ...set, gone: Uint8Array.of(1, 0, 1) }], plot, 'profitable', 248, 252)?.i, 1);
});

test('of two dots of one size the nearer answers, and only the traders drawn', () => {
  const set = dots([{ t: DAY + 6 * H, price: 47_500, usd: 2_000, side: 1 }, { t: DAY + 6 * H, price: 47_506, usd: 2_000, side: 1 }, { t: DAY + 6 * H, price: 47_504, usd: 2_000, side: 1, group: DOT_GROUP.losing }]);
  assert.equal(dotAt([set], plot, 'profitable', 240, 247.6)?.i, 1);
  assert.equal(dotAt([set], plot, 'profitable', 240, 249.4)?.i, 0);
  assert.equal(dotAt([set], plot, 'losing', 240, 248)?.i, 2);
  assert.equal(dotAt([set], plot, 'all', 240, 248)?.i, 2);
  // In a box: those at a price from its lower edge and below its upper one.
  const price = set.price[2]!, boxed = (p0: number, p1: number): number | undefined => dotAt([set], plot, 'all', 240, 248, 1, { from: -Infinity, to: Infinity, p0, p1 })?.i;
  assert.deepEqual([boxed(price, price + 1), boxed(price - 1, price), boxed(price + 1, price + 2)], [2, undefined, undefined]);
});

test('a dot of any day held is found, at a view between days too', () => {
  const a = dots([{ t: DAY + 23.9 * H, price: 47_500, usd: 1_000_000, side: 1 }]), b = dots([{ t: DAY + 24 * H, price: 47_700, usd: 1_000_000, side: -1 }], DAY + 24 * H);
  assert.equal(dotAt([a, b], plot, 'profitable', 956, 250)?.dots, a);
  assert.equal(dotAt([a, b], plot, 'profitable', 958, 150)?.dots, b);
  assert.equal(dotAt([a, b], { ...plot, t1: plot.t0 }, 'profitable', 956, 250), null);
});

test('what a position had made: a long gains as the price rises, a short as it falls', () => {
  const up = profitAt(110, 100, 1, 110), down = profitAt(110, 100, -1, 110);
  assert.ok(Math.abs(up.usd - 10) < 1e-9 && Math.abs(up.share - 0.1) < 1e-9);
  assert.ok(Math.abs(down.usd + 10) < 1e-9 && Math.abs(down.share + 0.1) < 1e-9);
});

test('the box says the side and size, whose it is, its entry and what it had made when last seen', () => {
  const set = dots([{ t: DAY + 6 * H, price: 47_500, usd: 1_000_000, side: -1 }]), hit = dotAt([set], plot, 'profitable', 240, 250)!;
  setUnits('usd');
  try {
    const lines = dotLines(hit, 47_025), text = lines.map(l => `${l.label ?? ''}|${l.text}`);
    assert.equal(lines[0]!.text, '▼ Short · $1M · open then');
    assert.ok(lines.some(l => l.label === 'Last checked'), text.join('\n'));
    assert.equal(lines[0]!.color, 'above', 'a short sells');
    assert.ok(text.includes('Trader|+PnL'), text.join('\n'));
    assert.ok(text.some(l => l.startsWith('Average entry|47,500')), text.join('\n'));
    assert.ok(text.some(l => l.startsWith('Profit then|≈ +$10.1K · +1.0%')), text.join('\n'));
    assert.ok(dotLines(hit, 47_975).some(l => l.label === 'Loss then' && l.text.includes('−1.0%')));
    assert.ok(!dotLines(hit, null).some(l => l.label === 'Profit then' || l.label === 'Loss then'), 'no price yet, no figure');
    // Its profit is no buying or selling: it keeps the text's colour.
    assert.ok(lines.filter(l => l.label).every(l => l.color === undefined || l.color === 'muted'));
    setUnits('coin');
    assert.equal(dotLines(hit, null)[0]!.text, '▼ Short · open then', 'no coins without a price');
    assert.equal(dotLines(hit, 50_000)[0]!.text, '▼ Short · ≈ 20 BTC · open then');
  } finally { setUnits('usd'); }
});

test('the line waits, runs once and ends; with reduced motion it is there at once', () => {
  assert.equal(runAt(RUN_WAIT_MS, false), 0);
  assert.equal(runAt(RUN_WAIT_MS + RUN_MS, false), 1);
  assert.ok(runAt(RUN_WAIT_MS + RUN_MS / 2, false) > 0.5);
  assert.equal(runAt(0, true), 1);
  const set = dots([{ t: DAY + 6 * H, price: 47_500, usd: 2_000, side: 1 }]), hit = dotAt([set], plot, 'profitable', 240, 250)!, run = new DotRun();
  assert.equal(run.on(dotKey(hit), 1_000), 0);
  assert.equal(run.on(dotKey({ ...hit, longs: 3 }), 1_200), 200, 'the same dot goes on');
  run.off();
  assert.equal(run.on(dotKey(hit), 1_300), 0, 'come back to, it starts again');
});
