import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DAY } from '../src/app/macro/candles.ts';
import { INDICATORS, WOKE_SERIES } from '../src/app/macro/catalog.ts';
import { SERIES as COURSE_SERIES } from '../src/app/macro/course/truth.ts';
import { readChain, readCost, readLeft, readPrices, unpack, type ChainSeries, type CostMap, type LeftTable, type PriceFile } from '../src/app/macro/data.ts';
import { isoDay } from '../src/app/macro/dates.ts';
import { MACRO_COINS } from '../src/app/macro/state.ts';
import { macroFiles, type Options, type Outcome, type PartName } from '../scripts/macro-files.mts';
import {
  GENESIS, SOFT, better, chainFile, costFile, inDollars, joinedPrices, laidChain, laidPrices, leftFile, monthEndsAfter, priceFile, questions, seriesOn, sundaysAfter, type Kind, type Row,
} from '../scripts/macro-pack.mts';

/**
 * The daily run of the Macro view's files. The sources are stood in for by the files themselves: what they say of a day a file holds is what it holds,
 * and they go on after its end, up to the moment asked about. So nothing here depends on how far the files in the repository happen to reach.
 */
const OWN = 'src/app/public/macro', SITE = 'https://site.test/macro/', H = 3_600_000;
const bytes = (name: string, dir = OWN): Uint8Array => new Uint8Array(fs.readFileSync(path.join(dir, name))), json = (name: string, dir = OWN): unknown => JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
const idsHeld = fs.readdirSync(`${OWN}/chain`).map(f => f.slice(0, -5));
const chains = new Map<string, ChainSeries>(idsHeld.map(id => [id, readChain(json(`chain/${id}.json`))!])), coins = new Map<string, PriceFile>(MACRO_COINS.map(c => [c, readPrices(json(`prices/${c}.json`))!]));
const costs: CostMap = (await readCost(bytes('cost.bin').slice().buffer))!, table: LeftTable = (await readLeft(bytes('left.bin').slice().buffer))!;
/** The day after the last that every daily file holds, and a run at 03:17 a day and `more` days later. */
const END = Math.min(...[...chains.values()].map(chainFile.end), ...[...coins.values()].map(priceFile.end)), LAST = Math.max(...[...chains.values()].map(chainFile.end), ...[...coins.values()].map(priceFile.end));
const after = (more = 0): number => LAST + (1 + more) * DAY + 3 * H;

const said = (id: string, day: number): number => {
  const s = chains.get(id); if (!s) { const born = Date.UTC(Number(/^vintage_(\d{4})_supply$/.exec(id)?.[1] ?? NaN), 0, 1); return day < born ? 0 : 450.123456 * ((day - born) / DAY + 1); }
  const i = (day - s.from) / DAY, n = s.data.length; return i < 0 ? 0 : i < n ? s.data[i]! * (1 + 1e-7) : s.data[n - 1]! * (1 + (i - n + 1) / 1000);
};
const candleOn = (coin: string, day: number): (number | string)[] => {
  const { days: d } = coins.get(coin)!, i = (day - d.from) / DAY, at = Math.min(i, d.n - 1), p = i < d.n ? [d.o[at]!, d.h[at]!, d.l[at]!, d.c[at]!] : [d.c[at]!, d.c[at]!, d.c[at]!, d.c[at]!];
  return [day, ...p.map(String), '1.5', day + DAY - 1, String(d.v[at]! + 0.2)];
};
/** Bitview's profile of a Sunday after the map's last: that week's coins, and 3,150 more at the price of the day. */
const profile = (who: string, day: string): Record<string, unknown> => {
  const col = costs.cols - 1, set = who === 'all' ? 'all' : 'old', price = [0], supply = [costs.freeAt(col, set)];
  for (let r = 0; r < costs.rows; r++) { const n = costs.coins(col, r, set) + (who === 'all' && r === costs.row(80_000) ? 3150 : 0); if (n > 0) { price.push(10 ** (-1.4 + r / 100)); supply.push(n); } }
  return { height: 1, date: day, cohort: who, close: 81_234.5, supply: supply.reduce((a, b) => a + b, 0), buckets: { price, supply } };
};
/** What is left at the end of a day after the table's last date, a block a day: each day's coins, a thousandth of them gone since, and 450 new ones a day. */
const heldOn = (day: string): Record<string, unknown> => {
  const days = (Date.parse(day) - GENESIS) / DAY + 1, supply = Array.from({ length: days }, (_, d) => d < table.days ? table.left(d, table.dates - 1) * 0.999 : 450);
  return { height: days - 1, date: day, supply: supply.reduce((a, b) => a + b, 0), origins: { supply } };
};
type Said = unknown | Response | Error;
interface Run extends Outcome { readonly dir: string; readonly lines: string[]; readonly atOnce: number; readonly asks: string[] }
const dirs: string[] = [], folder = (): string => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'macro-files-')); dirs.push(d); return d; };
test.after(() => { for (const d of dirs) fs.rmSync(d, { recursive: true, force: true }); });
/** A run at `now`. `twist`: another answer than the sources' own (an Error: none). `site`: what the site has. `tip`: how far the sources are, where it is not `now`. */
async function run(now: number, only: PartName[], o: { twist?: (url: URL, answer: unknown) => Said; site?: (name: string) => Uint8Array | string | null; tip?: number; options?: Partial<Options> } = {}): Promise<Run> {
  const dir = folder(), lines: string[] = [], asks: string[] = [], tip = Math.floor((o.tip ?? now) / DAY) * DAY; let busy = 0, atOnce = 0;
  const answer = (url: URL): unknown => {
    const q = url.searchParams, p = url.pathname, span = (from: number): number[] => Array.from({ length: Math.max(0, (tip - from) / DAY + 1) }, (_, i) => from + i * DAY);
    if (p.endsWith('/klines')) return span(Number(q.get('startTime'))).slice(0, Number(q.get('limit'))).map(day => candleOn(q.get('symbol')!.slice(0, -4), day));
    if (p.endsWith('/bulk')) { const from = Date.parse(q.get('start')!); return q.get('series')!.split(',').map(id => ({ version: 1, index: 'day1', start: (from - GENESIS) / DAY, data: span(from).map(day => said(id, day)) })); }
    if (p.endsWith('/first_height/day1')) return { data: span(GENESIS).map((_, i) => i) };
    const u = /\/urpd\/(\w+)\/([\d-]+)$/.exec(p); if (u) return profile(u[1]!, u[2]!);
    const l = /\/utxo-set\/([\d-]+)$/.exec(p); if (l) return heldOn(l[1]!);
    throw new Error(`nobody asks for ${url.href}`);
  };
  const outcome = await macroFiles({ previous: o.site ? SITE : null, fallback: OWN, out: dir, full: false, only, ...o.options }, {
    now: () => now, wait: async () => {}, say: l => { lines.push(l); }, warn: l => { lines.push(`! ${l}`); },
    fetch: (async (address: string) => {
      const url = new URL(address);
      if (address.startsWith(SITE)) { const got = o.site?.(address.slice(SITE.length)); return got === null || got === undefined ? new Response('<html>', { status: 404 }) : new Response(got as BodyInit); }
      asks.push(address); atOnce = Math.max(atOnce, ++busy); await new Promise(done => setImmediate(done)); busy--;
      const plain = answer(url), got = o.twist ? o.twist(url, plain) : plain; if (got instanceof Error) throw got;
      return got instanceof Response ? got : new Response(JSON.stringify(got));
    }) as typeof fetch,
  });
  return { ...outcome, dir, lines, atOnce, asks };
}
const chainIn = (r: Run, id: string): ChainSeries => readChain(json(`chain/${id}.json`, r.dir))!, pricesIn = (r: Run, coin: string): PriceFile => readPrices(json(`prices/${coin}.json`, r.dir))!;
const asItWas = (r: Run, name: string): boolean => Buffer.compare(bytes(name, r.dir), bytes(name)) === 0;
const bulk = (url: URL): boolean => url.pathname.endsWith('/bulk'), place = (url: URL, id: string): number => bulk(url) ? url.searchParams.get('series')!.split(',').indexOf(id) : -1;

test('a file comes back to the byte from its writer: reading and writing are one form', async () => {
  for (const [kind, names] of [[chainFile, idsHeld.map(id => `chain/${id}.json`)], [priceFile, MACRO_COINS.map(c => `prices/${c}.json`)]] as [Kind<unknown>, string[]][])
    for (const name of names) { const b = bytes(name); assert.equal(Buffer.compare(kind.write((await kind.read(b))!), b), 0, name); }
  // The packed ones are the same numbers under the same head; how small they are pressed is the machine's.
  for (const [kind, name] of [[costFile, 'cost.bin'], [leftFile, 'left.bin']] as [Kind<unknown>, string][]) {
    const a = (await unpack(bytes(name).slice().buffer))!, b = (await unpack(kind.write((await kind.read(bytes(name)))!).slice().buffer))!;
    assert.deepEqual(b.head, a.head); assert.equal(Buffer.compare(new Uint8Array(b.cells.buffer), new Uint8Array(a.cells.buffer)), 0, name);
  }
});

test('there is a file of every series the view reads, and of no others than the list has', () => {
  assert.deepEqual([...seriesOn(LAST)].sort(), [...idsHeld].sort());
  for (const id of [...INDICATORS.flatMap(i => i.chain), ...WOKE_SERIES, ...COURSE_SERIES]) assert.ok(chains.has(id), id);
  assert.equal(new Set(seriesOn(LAST)).size, seriesOn(LAST).length);
});

test('a usual day: every file one day longer, the days before untouched, a dozen questions and never more than a few at once', async () => {
  const r = await run(after(), ['prices', 'chain', 'cost', 'left']), today = LAST + DAY;
  assert.equal(r.behind.size, 0, r.lines.join('\n')); assert.equal(r.renewed.filter(n => n.startsWith('chain')).length, seriesOn(today).length); assert.equal(r.renewed.filter(n => n.startsWith('prices')).length, 10);
  assert.ok(r.asks.filter(u => u.includes('/bulk')).length <= 4 && r.asks.filter(u => u.includes('/klines')).length === 10); assert.ok(r.atOnce <= 6, 'two of Bitview, four of Binance');
  for (const id of idsHeld) {
    const a = chains.get(id)!, b = chainIn(r, id); assert.equal(chainFile.end(b), today, id); assert.deepEqual(b.data.subarray(0, a.data.length), a.data, id);
    assert.equal(b.data.at(-1), Number(said(id, today - DAY).toPrecision(5)), 'the last finished day, and not the one under way');
  }
  for (const c of MACRO_COINS) { const a = coins.get(c)!.days, b = pricesIn(r, c).days; assert.equal(b.from + b.n * DAY, today); assert.deepEqual(b.c.subarray(0, a.n), a.c); assert.equal(b.c.at(-1), a.c.at(-1)); }
  // Once more on the same day, from what the site has now: nothing is lacking, so nobody is asked.
  const again = await run(after(), ['prices', 'chain'], { site: name => bytes(name, r.dir) }); assert.deepEqual(again.asks, []); assert.equal(Buffer.compare(bytes('chain/nupl.json', again.dir), bytes('chain/nupl.json', r.dir)), 0);
});

test('a day is over once its source has a later one: until then the files stay, and a line says so', async () => {
  const r = await run(after(), ['prices', 'chain'], { tip: LAST }); assert.ok(LAST === END ? !r.renewed.length : r.renewed.length < 100);
  assert.ok(asItWas(r, 'chain/mvrv.json') || chainFile.end(chains.get('mvrv')!) < LAST); assert.ok(r.lines.some(l => /^! .*is not over there yet/.test(l)));
});

test('a source that is down: its files stay as they were, it is soon left in peace, and the others go on', async () => {
  const r = await run(after(), ['prices', 'chain'], { twist: (url, a) => url.host === 'bitview.space' ? new Error('connect ECONNREFUSED') : a });
  assert.ok(r.asked.Bitview! <= 4, `${r.asked.Bitview} questions`); assert.equal(r.renewed.length, 10); for (const id of idsHeld) assert.ok(asItWas(r, `chain/${id}.json`), id);
  const told = r.lines.filter(l => l.startsWith('!')); assert.equal(told.length, 1, 'one line for all of them'); assert.match(told[0]!, /^! behind: .* and \d+ more: Bitview: connect ECONNREFUSED$/);
  for (const status of [429, 451, 503]) { const s = await run(after(), ['prices'], { twist: () => new Response('no', { status }) }); assert.equal(s.renewed.length, 0); assert.ok(s.asks.length <= 6, 'the four under way, and two of them once more'); assert.ok(asItWas(s, 'prices/BTC.json')); }
  // One question unanswered is asked again.
  let first = true; const t = await run(after(), ['prices'], { twist: (_, a) => { if (!first) return a; first = false; return new Response('busy', { status: 503 }); } }); assert.equal(t.renewed.length, 10);
});

test('rubbish for an answer leaves the files as they were', async () => {
  const all = ['<html>', null, {}, [], [[]], [['1', '2']], [{ index: 'day1' }]]; let k = 0;
  const twist = (): Said => { const rubbish = all[k++ % all.length]; return typeof rubbish === 'string' ? new Response(rubbish) : rubbish; };
  for (const part of ['prices', 'chain'] as const) for (k = part === 'prices' ? 0 : 1; k < 4; k += 2) {
    const r = await run(after(), [part], { twist }); assert.equal(r.renewed.length, 0, r.lines.join('\n')); for (const name of r.behind.keys()) assert.ok(asItWas(r, name), name); assert.ok(r.lines.some(l => l.startsWith('!')));
  }
  // Candles that are none (a low over the close), numbers as words, one series' answer in another's place.
  const candles = await run(after(), ['prices'], { twist: (_, a) => (a as unknown[][]).map((k, i, all) => i === all.length - 2 ? [k[0], k[1], k[2], String(Number(k[4]) * 2), k[4], k[5], k[6], k[7]] : k) }); assert.equal(candles.renewed.length, 0);
  const words = await run(after(), ['chain'], { twist: (url, a) => { const at = place(url, 'nupl'); if (at >= 0) (a as { data: unknown[] }[])[at]!.data = (a as { data: unknown[] }[])[at]!.data.map(String); return a; } }); assert.ok(asItWas(words, 'chain/nupl.json')); assert.equal(words.behind.size, 1);
  const moved = await run(after(), ['chain'], { twist: (url, a) => { const at = place(url, 'mvrv'); if (at > 0) [(a as unknown[])[at], (a as unknown[])[at - 1]] = [(a as unknown[])[at - 1], (a as unknown[])[at]]; return a; } }); assert.ok(moved.behind.has('chain/mvrv.json') && moved.behind.size === 2, 'the days asked for again tell whose they are');
});

test('a gap in the middle is not papered over: that file waits, the others go on', async () => {
  const gone = LAST + DAY, r = await run(after(3), ['prices', 'chain'], { twist: (url, a) => {
    if (url.searchParams.get('symbol') === 'SOLUSDT') return (a as unknown[][]).filter(k => k[0] !== gone);
    const at = place(url, 'hashrate'), s = (a as { start: number; data: unknown[] }[])[at]; if (s) s.data[(gone - GENESIS) / DAY - s.start] = null; return a;
  } });
  assert.deepEqual([...r.behind.keys()].sort(), ['chain/hashrate.json', 'prices/SOL.json']); assert.ok(asItWas(r, 'chain/hashrate.json') && asItWas(r, 'prices/SOL.json'));
  assert.equal(r.behind.get('prices/SOL.json'), `no candle for ${isoDay(gone)}`); assert.equal(r.behind.get('chain/hashrate.json'), `no number for ${isoDay(gone)}`);
  assert.equal(chainFile.end(chainIn(r, 'nupl')), LAST + 4 * DAY); assert.equal(pricesIn(r, 'ETH').days.n, coins.get('ETH')!.days.n + (LAST + 4 * DAY - priceFile.end(coins.get('ETH')!)) / DAY);
});

test('the newest days may be corrected by their source, older ones not: a history that has changed is for a hand to look at', async () => {
  const s = chains.get('nupl')!, p = coins.get('BTC')!.days, twist = (back: number, by: number) => (url: URL, a: unknown): Said => {
    const at = place(url, 'nupl'), q = (a as { start: number; data: number[] }[])[at]; if (q) q.data[(chainFile.end(s) - back * DAY - GENESIS) / DAY - q.start]! *= by;
    if (url.searchParams.get('symbol') === 'BTCUSDT') for (const k of a as (number | string)[][]) if (k[0] === p.from + (p.n - back) * DAY) { k[4] = String(Number(k[4]) * by); k[2] = String(Math.max(Number(k[2]), Number(k[4]))); k[3] = String(Math.min(Number(k[3]), Number(k[4]))); }
    return a;
  };
  const fine = await run(after(), ['prices', 'chain'], { twist: twist(SOFT, 1.01) }); assert.equal(fine.behind.size, 0, fine.lines.join('\n'));
  assert.equal(chainIn(fine, 'nupl').data[s.data.length - SOFT], Number((s.data[s.data.length - SOFT]! * 1.01).toPrecision(5))); assert.ok(pricesIn(fine, 'BTC').days.c[p.n - SOFT]! > p.c[p.n - SOFT]!); assert.equal(chainIn(fine, 'nupl').data[s.data.length - SOFT - 1], s.data[s.data.length - SOFT - 1]);
  const bad = await run(after(), ['prices', 'chain'], { twist: twist(SOFT + 1, 1.01) }); assert.deepEqual([...bad.behind.keys()].sort(), ['chain/nupl.json', 'prices/BTC.json']); assert.ok(asItWas(bad, 'chain/nupl.json') && asItWas(bad, 'prices/BTC.json')); assert.match(bad.behind.get('chain/nupl.json')!, /^its source says/);
  // The last digit of an old day may turn (another order of adding up): what the file has stays.
  const near = await run(after(), ['chain'], { twist: twist(SOFT + 1, 1 + 8e-5) }); assert.equal(near.behind.size, 0); assert.deepEqual(chainIn(near, 'nupl').data.subarray(0, s.data.length), s.data);
});

test('the site\'s copy is gone on from where it is sound and reaches further; any other gives way to the repository\'s', async () => {
  const day = await run(after(), ['prices', 'chain']), later = after(1), good = (name: string): Uint8Array => bytes(name, day.dir);
  const r = await run(later, ['chain'], { site: good }); assert.equal(r.behind.size, 0); assert.ok(r.asks.every(u => u.includes(`start=${isoDay(LAST + DAY - 10 * DAY)}`)), 'asked from ten days before the site\'s end');
  // Seven files the site has wrong, each in its own way.
  type F = Record<string, unknown> & { data: number[] }; const twisted = (change: (f: F) => void) => (text: string): string => { const f = JSON.parse(text) as F; change(f); return JSON.stringify(f); };
  const unsound: Record<string, (text: string) => string> = { nupl: () => '<!doctype html>', mvrv: text => text.slice(0, -40), aviv: twisted(f => { f.id = 'mvrv'; }), hashrate: twisted(f => { f.from = '2010-01-01'; }),
    liveliness: twisted(f => { f.data.push(...new Array<number>(30).fill(0.5)); }), cvdd: twisted(f => { f.data[3000]! *= 1.1; }), sth_mvrv: () => '' };
  const u = await run(later, ['chain'], { site: name => { const change = unsound[name.slice(6, -5)], text = good(name); return change ? change(new TextDecoder().decode(text)) : text; } }); assert.equal(u.behind.size, 0, u.lines.join('\n'));
  for (const id of Object.keys(unsound)) { const got = chainIn(u, id), own = chains.get(id)!; assert.deepEqual(got.data.subarray(0, own.data.length), own.data, id); assert.equal(chainFile.end(got), LAST + 2 * DAY, id); }
  const none = await run(later, ['chain'], { site: () => null }); assert.equal(none.behind.size, 0); assert.ok(none.lines.some(l => l.includes('not on the site')));
  const own = chains.get('nupl')!; assert.equal(better(chainFile, own, own, later), 'own', 'as far as each other: what a hand made anew in the repository is what gets published'); assert.equal(better(chainFile, own, null, later), 'site'); assert.equal(better(chainFile, null, null, later), null);
});

test('a series its source has no more does not keep the others of its question waiting', async () => {
  const r = await run(after(), ['chain'], { twist: (url, a) => place(url, 'aviv') >= 0 ? new Response(JSON.stringify({ error: { type: 'not_found', code: 'series_not_found', message: '\'aviv\' not found. Search: /api/series?q=aviv' } }), { status: 404 }) : a });
  assert.deepEqual([...r.behind.keys()], ['chain/aviv.json']); assert.ok(asItWas(r, 'chain/aviv.json')); assert.equal(r.renewed.length, seriesOn(LAST + DAY).length - 1);
});

test('a week\'s end: the cost map has its Sunday from Monday on, each lacking week in turn, as far as they come', async () => {
  const sunday = costs.time(costs.cols - 1) - DAY, late = (days: number): number => sunday + days * DAY + 3 * H;
  assert.equal(new Date(sunday).getUTCDay(), 0); assert.deepEqual((await run(late(7), ['cost'])).asks, [], 'on the Sunday itself nobody is asked');
  const one = await run(late(8), ['cost']), m = (await readCost(bytes('cost.bin', one.dir).slice().buffer))!; assert.equal(one.asks.length, 3); assert.equal(m.cols, costs.cols + 1); assert.equal(m.time(m.cols - 1) - DAY, sunday + 7 * DAY); assert.equal(m.close[m.cols - 1], 81_234.5);
  const r80 = costs.row(80_000); assert.ok(Math.abs(m.coins(m.cols - 1, r80) / (costs.coins(costs.cols - 1, r80) + 3150) - 1) < 0.003); assert.equal(m.code(m.cols - 1, 300, 'old'), costs.code(costs.cols - 1, 300, 'old')); for (const c of [0, 400, costs.cols - 1]) assert.deepEqual(m.column(c), costs.column(c)); assert.equal(m.freeAt(m.cols - 1), costs.freeAt(costs.cols - 1));
  assert.deepEqual((await run(late(8), ['cost'], { tip: late(7) })).renewed, [], 'the source still in its Sunday');
  const three = await run(late(23), ['cost']); assert.equal((await readCost(bytes('cost.bin', three.dir).slice().buffer))!.cols, costs.cols + 3);
  const second = isoDay(sunday + 14 * DAY), part = await run(late(23), ['cost'], { twist: (url, a) => url.pathname.includes(second) ? new Response('no', { status: 404 }) : a }); assert.equal((await readCost(bytes('cost.bin', part.dir).slice().buffer))!.cols, costs.cols + 1); assert.match(part.behind.get('cost.bin')!, /^not beyond/);
  type P = { date: string; supply: number; close: number; cohort: string; buckets: { supply: number[] } };
  for (const change of [(p: P) => { p.supply += 50; }, (p: P) => { p.close = 0; }, (p: P) => { p.date = '2020-01-05'; }, (p: P) => { p.cohort = 'sth'; }, (p: P) => { p.buckets.supply.pop(); }]) { const r = await run(late(8), ['cost'], { twist: (url, a) => { if (url.pathname.includes('/urpd/all/')) change(a as P); return a; } }); assert.ok(asItWas(r, 'cost.bin')); assert.equal(r.behind.size, 1); }
});

test('a month\'s end: a newest date that was none gives way to it, and the months before stay', async () => {
  const last = table.from + table.at[table.dates - 1]! * DAY, stands = new Date(last + DAY).getUTCDate() === 1, [end, next] = monthEndsAfter(last, last + 70 * DAY) as [number, number];
  assert.deepEqual((await run(end + 3 * H, ['left'])).asks, [], 'on a month\'s last day nobody is asked');
  const one = await run(end + DAY + 3 * H, ['left']), t = (await readLeft(bytes('left.bin', one.dir).slice().buffer))!; assert.equal(one.asks.length, 2, 'the blocks by day, and the coins by block');
  assert.equal(t.dates, table.dates + (stands ? 1 : 0)); assert.equal(t.time(t.dates - 1), end + DAY); assert.equal(t.days, (end - GENESIS) / DAY + 1); for (const d of [0, 2000, 5000]) assert.equal(t.left(d, 150), table.left(d, 150));
  let sum = 0; for (let d = 0; d < t.days; d++) sum += t.left(d, t.dates - 1); assert.ok(Math.abs(sum / t.supply[t.dates - 1]! - 1) < 0.002);
  const two = (await readLeft(bytes('left.bin', (await run(next + DAY + 3 * H, ['left'])).dir).slice().buffer))!; assert.deepEqual([two.time(two.dates - 2), two.time(two.dates - 1)], [end + DAY, next + DAY]);
  type L = { date: string; supply: number; origins: { supply: number[] } };
  // The first adds up and has a block too few: such an answer is not of the day's end.
  for (const change of [(l: L) => { const { supply } = l.origins, last = supply.pop()!; supply[supply.length - 1]! += last; }, (l: L) => { l.supply += 5; }, (l: L) => { l.date = '2020-01-31'; }, (l: L) => { l.origins.supply[3000]! += 9000; l.supply += 9000; }]) { const r = await run(end + DAY + 3 * H, ['left'], { twist: (url, a) => { if (url.pathname.includes('/utxo-set/')) change(a as L); return a; } }); assert.ok(asItWas(r, 'left.bin')); assert.equal(r.behind.size, 1); }
});

test('the year\'s end: the coins mined in the new year have a file of their own once its first day is over', async () => {
  const year = new Date(LAST - DAY).getUTCFullYear() + 1, born = Date.UTC(year, 0, 1), name = `chain/vintage_${year}_supply.json`;
  assert.ok(!seriesOn(born).includes(name.slice(6, -5)) && seriesOn(born + DAY).includes(name.slice(6, -5)));
  const eve = await run(born + 3 * H, ['chain']); assert.ok(!fs.existsSync(path.join(eve.dir, name))); assert.equal(chainFile.end(chainIn(eve, 'nupl')), born);
  const r = await run(born + DAY + 3 * H, ['chain']); assert.equal(r.behind.size, 0, r.lines.join('\n')); const v = chainIn(r, name.slice(6, -5)); assert.equal(v.from, born); assert.deepEqual([...v.data], [450.12]);
  // The next days are laid on it as on any other, though it is younger than the days asked for again.
  const s = await run(born + 3 * DAY, ['chain'], { site: n => fs.existsSync(path.join(r.dir, n)) ? bytes(n, r.dir) : null }); assert.deepEqual([...chainIn(s, name.slice(6, -5)).data], [450.12, 900.25, 1350.4]);
});

test('days of the calendar: Sundays and months\' ends that are over, across a leap day and the year\'s end', () => {
  const d = (s: string): number => Date.parse(`${s}T00:00:00Z`), text = (days: number[]): string[] => days.map(isoDay);
  assert.deepEqual(text(monthEndsAfter(d('2027-11-30'), d('2028-03-31'))), ['2027-12-31', '2028-01-31', '2028-02-29']); assert.deepEqual(text(monthEndsAfter(d('2026-12-21'), d('2026-12-31'))), []); assert.deepEqual(text(monthEndsAfter(d('2026-12-21'), d('2027-01-01'))), ['2026-12-31']);
  assert.deepEqual(text(sundaysAfter(d('2026-12-20'), d('2026-12-27'))), []); assert.deepEqual(text(sundaysAfter(d('2026-12-20'), d('2027-01-04'))), ['2026-12-27', '2027-01-03']);
});

test('the series are asked for in as few questions as one may hold', () => {
  const today = Date.UTC(2027, 0, 5), of = (n: number, days: number): { start: number }[] => Array.from({ length: n }, () => ({ start: today - days * DAY }));
  assert.deepEqual(questions(of(97, 11), today).map(g => g.length), [32, 32, 32, 1]); assert.deepEqual(questions(of(7, 6550), today).map(g => g.length), [3, 3, 1], 'whole histories three at a time');
  assert.deepEqual(questions([...of(40, 11), ...of(2, 6000)], today).map(g => g.length), [3, 32, 7], 'those that lack most go first and together'); assert.deepEqual(questions([], today), []);
});

const rows = (from: string, ...days: [number, number, number, number, number?][]): Row[] => days.map(([o, h, l, c, v = 100], i) => [Date.parse(`${from}T00:00:00Z`) + i * DAY, o, h, l, c, v]);
test('a coin\'s history from its sources: each until the next begins, days nobody traded standing still, a freak print cut back and named', () => {
  const early = rows('2018-01-01', [1, 1.2, 0.9, 1.1], [1.1, 1.3, 1, 1.25]), end = Date.UTC(2018, 0, 10);
  const late = rows('2018-01-05', [1.3, 1.4, 1.2, 1.35, 1234567.4], [1.35, 1.45, 1.3, 1.4], [1.4, 1.5, 1.35, 1.45], [1.45, 9, 1.4, 1.5], [1.5, 1.6, 1.45, 1.55], [1.55, 1.6, 0.0001, 1.552]);
  const f = joinedPrices('LINK', [{ name: 'A', rows: [...early, ...rows('2018-01-05', [7, 7, 7, 7])] }, { name: 'B', rows: late }], end);
  assert.deepEqual(f.parts, [{ name: 'A', from: Date.UTC(2018, 0, 1) }, { name: 'B', from: Date.UTC(2018, 0, 5) }]); assert.equal(f.days.n, 9, 'the day under way is left out'); assert.deepEqual([...f.days.c], [1.1, 1.25, 1.25, 1.25, 1.35, 1.4, 1.45, 1.5, 1.55]); assert.deepEqual([...f.days.v.slice(2, 5)], [0, 0, 1234567]);
  assert.equal(f.days.h[7], 1.6, 'the highest of the days beside it'); assert.deepEqual([...f.cut], [[7, { side: 'high', p: 9 }]]); assert.equal(f.decimals, 2);
  const back = readPrices(JSON.parse(new TextDecoder().decode(priceFile.write(f))))!; assert.deepEqual([...back.days.h], [...f.days.h]); assert.deepEqual([...back.cut], [...f.cut]);
  // The same print arriving in the daily run is cut back the same way, and a finer step than the file had is taken over.
  const held = joinedPrices('LINK', [{ name: 'A', rows: early }, { name: 'B', rows: late.slice(0, 3) }], Date.UTC(2018, 0, 8)), more = laidPrices(held, late, Date.UTC(2018, 0, 11));
  assert.deepEqual([...more.days.h], [1.2, 1.3, 1.25, 1.25, 1.4, 1.45, 1.5, 1.6, 1.6, 1.6]); assert.deepEqual([...more.cut], [[7, { side: 'high', p: 9 }], [9, { side: 'low', p: 0.0001 }]]); assert.equal(more.days.l[9], 1.45); assert.equal(more.decimals, 3); assert.equal(priceFile.fault(more, held), null);
  assert.throws(() => laidPrices(held, late.slice(1), Date.UTC(2018, 0, 11)), /no candle for 2018-01-05/); assert.throws(() => laidPrices(held, late.slice(0, 4), Date.UTC(2018, 0, 11)), /no candle for 2018-01-09/); assert.throws(() => joinedPrices('X', [], end), /no candles/);
});
test('a pair with Bitcoin in dollars: its open and close by Bitcoin\'s own, its wicks by the middle of the two', () => {
  const [r, ...rest] = inDollars(rows('2018-01-01', [0.001, 0.0012, 0.0009, 0.0011, 50], [0.0011, 0.0011, 0.0011, 0.0011]), rows('2018-01-01', [10_000, 12_000, 9_000, 11_000])); assert.deepEqual(rest, [], 'a day Bitcoin has no candle of is left out');
  assert.deepEqual(r!.slice(1), [10, 12.6, 9.45, 12.1, 525_000]);
});
test('a series laid on a file: from the answer\'s days that are over, at five digits', () => {
  const held: ChainSeries = { id: 'x', from: GENESIS, data: Float64Array.of(1, 2, 3, 4, 5, 6) }, say = (from: number, ...data: number[]): ChainSeries => ({ id: 'x', from: GENESIS + from * DAY, data: Float64Array.from(data) });
  assert.deepEqual([...laidChain(held, say(1, 2, 3, 4.5, 5.5, 6.5, 7.123456, 99), GENESIS + 7 * DAY).data], [1, 2, 3, 4.5, 5.5, 6.5, 7.1235]);
  assert.throws(() => laidChain(held, say(4, 5, 6, 7, 8), GENESIS + 7 * DAY), /no number for 2009-01-04/, 'an answer that begins too late'); assert.throws(() => laidChain(held, say(1, 2.1, 3, 4, 5, 6, 7), GENESIS + 7 * DAY), /its source says 2.1 for 2009-01-02, the file 2/);
});
