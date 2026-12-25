import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { INDICATORS, indicator, leansOf, type Input } from '../src/app/macro/catalog.ts';
import { FAMILIES, TWICE, VOTERS, edgesOn, spanOn, together, voteOf, votersOf } from '../src/app/macro/together.ts';
import { onDays, readChain, readPrices } from '../src/app/macro/data.ts';
import { firstDays, type Days } from '../src/app/macro/candles.ts';
import { standing } from '../src/app/macro/math.ts';
import { HIGH, LOW } from '../src/app/macro/meter.ts';
import { endOf } from '../src/app/macro/together-key.ts';

const file = (path: string): unknown => JSON.parse(readFileSync(`src/app/public/macro/${path}`, 'utf8'));
const btc = readPrices(file('prices/BTC.json'))!.days, raw = new Map<string, ReturnType<typeof readChain>>();
const input = (days: Days): Input => ({ days, chain(id) { if (!raw.has(id)) raw.set(id, readChain(file(`chain/${id}.json`))); return onDays(raw.get(id)!, days); } });
const placesOf = (days: Days, ids: readonly string[]): Map<string, Float64Array> => { const x = input(days); return new Map(ids.map(id => [id, standing(indicator(id)!.make(x).read)])); };
const all = placesOf(btc, VOTERS.map(i => i.id)), real = together(btc.n, id => all.get(id))!;
/** Places that are the same on every day, by family or by indicator. */
const flat = (n: number, of: (id: string, group: string) => number): Map<string, Float64Array> => new Map(VOTERS.map(i => [i.id, new Float64Array(n).fill(of(i.id, i.group))]));
const near = (a: number, b: number, what = ''): void => assert.ok(Math.abs(a - b) < 1e-12, `${what} ${a} and ${b}`);

test('who votes: every indicator that says something of the price, once, and no curve', () => {
  assert.deepEqual(FAMILIES.map(f => votersOf(f).length), [10, 14, 7, 2]); assert.equal(VOTERS.length, 33);
  const why = { votes: 0, neither: 0, curve: 0, twice: 0 }; for (const i of INDICATORS) why[voteOf(i)]++; assert.deepEqual(why, { votes: 33, neither: 13, curve: 5, twice: 6 });
  for (const i of VOTERS) { assert.notEqual(leansOf(i.id), 0, i.id); assert.ok((FAMILIES as readonly string[]).includes(i.group), i.id); }
  for (const [id, other] of Object.entries(TWICE)) { assert.ok(indicator(id), id); assert.equal(voteOf(indicator(other)!), 'votes', `${other} votes for ${id}`); assert.equal(indicator(id)!.group, indicator(other)!.group); }
});

test('an indicator left out as a second name is the same reading: the two stand in the same place, but for the price of the day they are made with', () => {
  // The page divides its own close by the line, Bitview the chain's price of the day: on a day that crashed the two can be a fifth of the scale apart.
  const x = input(btc); for (const [id, other] of Object.entries(TWICE)) {
    const a = standing(indicator(id)!.make(x).read), b = standing(indicator(other)!.make(x).read); let sum = 0, days = 0, far = 0;
    for (let d = 0; d < btc.n; d++) if (Number.isFinite(a[d]!) && Number.isFinite(b[d]!)) { const off = Math.abs(a[d]! - b[d]!); days++; sum += off; if (off > 0.05) far++; } assert.ok(days > 4000, `${id}: ${days} days`); assert.ok(sum / days < 0.015 && far / days < 0.02, `${id} and ${other}: ${sum / days} apart, on ${far} days by more than a twentieth`);
  }
});

test('the four families have one vote each, however many indicators they have', () => {
  const high = { price: 1, cost: 0, moves: 0, miners: 0 } as Record<string, number>; for (const f of FAMILIES) {
    const p = flat(400, (id, g) => { const v = g === f ? high.price! : 0; return leansOf(id) < 0 ? 1 - v : v; }), q = together(400, id => p.get(id))!; near(q.read[399]!, 0.25, f); near(q.votes[FAMILIES.indexOf(f)]![399]!, 1); }
  const one = flat(400, (id) => id === 'thermo' ? 1 : leansOf(id) < 0 ? 1 : 0), q = together(400, id => one.get(id))!; near(q.read[0]!, 0.125, 'half of one of four votes');
});

test('coins at a loss are turned round: a high share says the price is low', () => {
  const p = flat(10, id => id === 'lossshare' ? 1 : 0.5), q = together(10, id => p.get(id))!; near(q.votes[1]![5]!, (13 * 0.5 + 0) / 14); near(q.votes[0]![5]!, 0.5);
});

test('it reads from the first day all four have a vote, and a family votes with those of its indicators that have a year behind them', () => {
  const p = flat(1000, () => 0.5); p.get('thermo')!.fill(NaN, 0, 300); p.get('puell')!.fill(NaN, 0, 600); p.get('puell')!.fill(1, 600); const q = together(1000, id => p.get(id))!;
  assert.ok(Number.isNaN(q.read[299]!)); near(q.read[300]!, 0.5); near(q.votes[3]![599]!, 0.5); near(q.votes[3]![600]!, 0.75); assert.ok(Number.isNaN(q.place[300 + 363]!)); assert.ok(Number.isFinite(q.place[300 + 364]!), 'its own place from its 365th day');
});

test('a day counts once the last figure of it is here, and one that stopped coming is not waited for', () => {
  const late = flat(500, () => 0.5); late.get('mvrv')!.fill(NaN, 498); let q = together(500, id => late.get(id))!; assert.ok(Number.isFinite(q.read[497]!)); assert.ok(Number.isNaN(q.read[498]!) && Number.isNaN(q.votes[0]![498]!));
  const gone = flat(500, () => 0.5); gone.get('mvrv')!.fill(NaN, 400); q = together(500, id => gone.get(id))!; assert.ok(Number.isFinite(q.read[499]!));
  const missing = flat(500, () => 0.5); missing.delete('nvt'); assert.equal(together(500, id => missing.get(id)), null, 'nothing is said while one is not worked out');
});

test('what it says of a day never changes with what came after', () => {
  const cut = btc.n - 900, days = firstDays(btc, cut + 1), some = placesOf(days, VOTERS.map(i => i.id)), short = together(days.n, id => some.get(id))!; let known = 0;
  for (let d = 0; d <= cut; d++) { const a = real.read[d]!, b = short.read[d]!; if (Number.isNaN(a) || Number.isNaN(b)) { assert.equal(Number.isNaN(a), Number.isNaN(b), String(d)); continue; } known++; assert.ok(Math.abs(a - b) < 1e-9 && (Number.isNaN(real.place[d]!) ? Number.isNaN(short.place[d]!) : Math.abs(real.place[d]! - short.place[d]!) < 1e-9), String(d)); } assert.ok(known > 3000);
});

test('the ends of its scale are where it is among its highest and lowest twentieth, on every day', () => {
  let high = 0, low = 0; for (let d = 0; d < btc.n; d += 7) { const e = edgesOn(real.read, d), v = real.read[d]!, p = real.place[d]!; if (!e || !Number.isFinite(p)) continue; assert.equal(v >= e.high, p >= HIGH, `${d}`); assert.equal(v <= e.low, p <= LOW, `${d}`); if (p >= HIGH) high++; if (p <= LOW) low++; }
  assert.ok(high + low > 10); assert.equal(edgesOn(real.read, 300), null);
});

test('the families that stand furthest apart are named', () => {
  const p = flat(10, (id, g) => { const v = { price: 0.8, cost: 0.6, moves: 0.3, miners: 0.7 }[g]!; return leansOf(id) < 0 ? 1 - v : v; }), q = together(10, id => p.get(id))!, s = spanOn(q, 4)!; assert.equal(s.low, 'moves'); assert.equal(s.high, 'price'); near(s.to - s.from, 0.5); assert.equal(spanOn(real, 100), null);
});

test('the word beside the figure: low in the lowest third, high in the highest, neither between them', () => {
  assert.deepEqual([0, 0.15, 1 / 3, 0.34, 0.5, 0.66, 2 / 3, 0.9, 1].map(endOf), ['low', 'low', 'low', '', '', '', 'high', 'high', 'high']);
});
