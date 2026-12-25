import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GROUPS, INDICATORS, groupAsks, groupName, hasFor, indicator, inksOf, sinceDay, type Input } from '../src/app/macro/catalog.ts';
import { MACRO_DEFAULTS } from '../src/app/macro/state.ts';
import { TOGETHER } from '../src/app/macro/together.ts';
import { onDays, readChain, readPrices } from '../src/app/macro/data.ts';
import { firstDays, type Days } from '../src/app/macro/candles.ts';

const file = (path: string): unknown => JSON.parse(readFileSync(`src/app/public/macro/${path}`, 'utf8'));
const btc = readPrices(file('prices/BTC.json'))!.days, eth = readPrices(file('prices/ETH.json'))!.days;
const raw = new Map<string, ReturnType<typeof readChain>>();
const input = (days: Days): Input => ({ days, chain(id) { if (!raw.has(id)) raw.set(id, readChain(file(`chain/${id}.json`))); return onDays(raw.get(id)!, days); } });

test('every indicator has a name, a question, a recipe and a group of its own kind, and no two share an id', () => {
  assert.equal(new Set(INDICATORS.map(i => i.id)).size, INDICATORS.length);
  assert.equal(new Set(INDICATORS.map(i => i.name())).size, INDICATORS.length);
  for (const i of INDICATORS) {
    assert.match(i.id, /^[a-z][a-z0-9-]{1,23}$/); assert.ok(GROUPS.includes(i.group));
    for (const words of [i.name(), i.short(), i.asks(), i.how()]) assert.ok(words.trim().length > 1, i.id);
    assert.match(i.asks(), /\?$/, `${i.id} asks`); assert.match(i.how(), /\.$/, `${i.id} how`);
    assert.ok(i.short().length <= 16, `${i.id}: ${i.short()} is short enough for a button`);
    if (i.since.sure === 'none') assert.equal(i.since.at, null); else assert.ok(typeof i.since.at === 'number');
  }
  for (const g of GROUPS) { assert.ok(groupName(g)); assert.match(groupAsks(g), /\?$/); }
  for (const id of [...MACRO_DEFAULTS.on.filter(id => id !== TOGETHER), ...MACRO_DEFAULTS.pins]) assert.ok(indicator(id), `${id} exists`);
});

test('what an indicator says of a day never changes with what came after', () => {
  const whole = input(btc), cut = btc.n - 700, short = input(firstDays(btc, cut + 1)), at = [1500, 2600, 4000, cut - 1, cut]; assert.equal(short.days.n, cut + 1);
  for (const i of INDICATORS) {
    const a = i.make(whole), b = i.make(short);
    assert.equal(a.read.length, btc.n, i.id); assert.equal(b.read.length, short.days.n, i.id);
    for (const d of at) {
      const near = (x: number, y: number, what: string): void => { if (Number.isNaN(x) || Number.isNaN(y)) assert.equal(Number.isNaN(x), Number.isNaN(y), `${what} on ${d}`); else assert.ok(Math.abs(x - y) <= 1e-9 * Math.max(1, Math.abs(x)), `${what} on ${d}: ${x} and ${y}`); };
      near(a.read[d]!, b.read[d]!, i.id); a.lines.forEach((l, k) => near(l.data[d]!, b.lines[k]!.data[d]!, `${i.id} ${l.key}`));
    }
    assert.ok(Number.isFinite(a.read[btc.n - 2]!) || Number.isFinite(a.read[btc.n - 1]!), `${i.id} has a reading now`);
    if (i.over) assert.ok(a.lines.length, `${i.id} has a line`); else assert.equal(a.lines.length, 0);
  }
});

test('the best-known readings are where the world has them', () => {
  const x = input(btc), read = (id: string, iso: string): number => indicator(id)!.make(x).read[(Date.parse(`${iso}T00:00:00Z`) - btc.from) / 86_400_000]!;
  assert.ok(Math.abs(read('mayer', '2021-02-21') - 2.7) < 0.2, String(read('mayer', '2021-02-21')));
  assert.ok(read('picycle', '2017-12-17') > 0.99 && read('picycle', '2021-04-13') > 0.99, 'the averages crossed at both highs');
  assert.ok(read('picycle', '2021-11-10') < 0.8 && read('picycle', '2025-10-06') < 0.8, 'and at neither of the later two');
  assert.ok(read('mvrv', '2022-11-21') < 0.85 && read('puell', '2022-11-21') < 0.6);
  assert.ok(read('fall', '2022-11-21') < -0.75);
  assert.ok(read('ahr999', '2022-11-21') < 0.45, String(read('ahr999', '2022-11-21')));
  assert.ok(read('thermo', '2017-12-17') > 40);
});

test('computing power is said in the unit of its time, not in millionths of today’s', () => {
  const { say } = indicator('hashrate')!; assert.deepEqual([4.4e6, 27e9, 4.24e12, 1.5e15, 899e18, 1.04e21].map(say), ['4.4 MH/s', '27 GH/s', '4.24 TH/s', '1.5 PH/s', '899 EH/s', '1040 EH/s']);
});
test('only Bitcoin has its chain; every other coin has what its price alone gives', () => {
  const x = input(eth);
  for (const i of INDICATORS) { if (!hasFor(i, 'ETH')) { assert.ok(i.chain.length || i.btc); continue; } assert.equal(i.make(x).read.length, eth.n); }
  assert.ok(INDICATORS.filter(i => hasFor(i, 'ETH')).length >= 12);
  assert.equal(INDICATORS.every(i => hasFor(i, 'BTC')), true);
});

test('a rule younger than the coin starts its record on the day it was published', () => {
  assert.equal(sinceDay(indicator('sma200w')!, btc), 0);
  assert.equal(new Date(btc.from + sinceDay(indicator('mvrv')!, btc) * 86_400_000).toISOString().slice(0, 10), '2018-10-02');
  assert.equal(sinceDay(indicator('thermo')!, btc), -1);
});

test('no two lines over the price share a colour while there is a free one, and a line keeps what it was given', () => {
  const of = (...ids: string[]) => ids.map(id => indicator(id)!), first = of('sma200w', 'thermo'); assert.equal(first[0]!.color[0], first[1]!.color[0], 'the two are made in one colour');
  const a = inksOf(first); assert.deepEqual(a.get('sma200w'), first[0]!.color, 'the first keeps its own'); assert.notEqual(a.get('thermo')![0], a.get('sma200w')![0]);
  const b = inksOf(of('thermo', 'realized'), a); assert.equal(b.get('thermo')![0], a.get('thermo')![0], 'the other gone, it is not painted anew'); assert.equal(inksOf(of('thermo')).get('thermo')![0], first[1]!.color[0], 'by itself it has its own');
  const over = INDICATORS.filter(i => i.over).slice(0, 8), all = inksOf(over); assert.equal(new Set([...all.values()].map(c => c[0])).size, 8); assert.equal(inksOf(INDICATORS.filter(i => i.over)).size, INDICATORS.filter(i => i.over).length, 'more lines than colours: some are shared, none is without');
});
