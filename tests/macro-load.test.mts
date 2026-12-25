import test from 'node:test';
import assert from 'node:assert/strict';
import { Bitview, costOf, newerChain, newerDays, readOrigins, readProfile } from '../src/app/macro/load.ts';
import { DAY } from '../src/app/macro/candles.ts';
import { INDICATORS, WOKE_SERIES } from '../src/app/macro/catalog.ts';
import { CostMap, type ChainSeries } from '../src/app/macro/data.ts';
/** The on-chain service's own answers, laid on what the page holds: checked field by field, since they come from outside. */
const map = { rows: 10, rowFrom: (p: number): number => Math.round(Math.log10(p) * 2) };
test('a day of the coins’ cost is laid on the map’s own rows; coins with no price and prices past its ends are not lost to the wrong place', () => {
  const r = readProfile({ close: 47_000, buckets: { price: [0, 1, 10, 10.4, 1e9], supply: [5, 1, 2, 3, 4] } }, map)!; assert.equal(r.close, 47_000); assert.deepEqual([...r.rows], [1, 0, 5, 0, 0, 0, 0, 0, 0, 4]); assert.equal(r.free, 5, 'the coins with no price are counted apart');
  for (const bad of [null, {}, { close: 'x', buckets: { price: [], supply: [] } }, { close: 1, buckets: { price: [1], supply: [1, 2] } }, { close: 1, buckets: null }, [], 'text']) assert.equal(readProfile(bad, map), null);
  assert.deepEqual([...readProfile({ close: 1, buckets: { price: ['1', -3, NaN, 1], supply: [9, 9, 9, 'x'] } }, map)!.rows], new Array(10).fill(0), 'a price or an amount that is none is left out');
});
test('the coins that moved on a day are counted by the day they had last moved', () => {
  // Blocks 0-9 on the first day, 10-19 on the second, 20 and on the third; the day asked about begins at block 30.
  const first = [0, 10, 20, 30], got = readOrigins({ first: 30, spent: { height: [3, 12, 5, 19, 31, 25], supply: [1, 2, 4, 8, 99, 16] } }, first)!, day = (n: number): number => Date.UTC(2009, 0, 1) + n * DAY;
  assert.deepEqual(got, [{ from: day(0), coins: 5 }, { from: day(1), coins: 10 }, { from: day(2), coins: 16 }], 'whatever the order they come in; those of the day itself are left out');
  for (const bad of [null, {}, { first: 'x', spent: { height: [], supply: [] } }, { first: 1, spent: { height: [1], supply: [] } }]) assert.equal(readOrigins(bad, first), null);
});

/** Bitview stood in for: what was asked of it, and a session that outlives the page. Its value of a day is that day's number since 1 January 2009. */
const GENESIS = Date.UTC(2009, 0, 1), NOON = Date.UTC(2026, 11, 24, 12);
function service(answer: (url: URL) => unknown = bulk): { asked: URL[]; page: () => Bitview; clock: { now: number }; session: Map<string, string> } {
  const asked: URL[] = [], session = new Map<string, string>(), clock = { now: NOON };
  const page = (): Bitview => new Bitview(async url => { const u = new URL(url); asked.push(u); await Promise.resolve(); const got = answer(u); if (got instanceof Error) throw got; return got; },
    () => ({ getItem: k => session.get(k) ?? null, setItem: (k, v) => { session.set(k, v); } }), () => clock.now);
  return { asked, page, clock, session };
}
const TIP = Math.floor(NOON / DAY) * DAY, dayNo = (t: number): number => Math.round((t - GENESIS) / DAY);
const bulk = (url: URL): unknown => { const from = dayNo(Date.parse(url.searchParams.get('start')!)); return url.searchParams.get('series')!.split(',').map(() => ({ version: 1, index: 'day1', start: from, end: dayNo(TIP) + 1, data: Array.from({ length: dayNo(TIP) + 1 - from }, (_, i) => from + i) })); };
/** A file that holds `n` days and lacks the last `lacks` finished ones. */
const file = (id: string, lacks = 0, n = 5): ChainSeries => ({ id, from: TIP - (lacks + n) * DAY, data: new Float64Array(n).fill(1) });
const drawn = [...new Set([...INDICATORS.flatMap(i => i.chain), ...WOKE_SERIES])];

test('the day under way is asked for in two questions, the same ones whoever asks and whatever they have on', async () => {
  const a = service(), b = service(), got = await newerChain(drawn.map(id => file(id)), a.page());
  assert.equal(a.asked.length, 2); for (const u of a.asked) { assert.equal(u.searchParams.get('start'), '2026-12-24', 'today alone'); assert.ok(u.searchParams.get('series')!.split(',').length <= 32 && u.searchParams.get('series')!.length < 2048); }
  for (const s of got) assert.deepEqual([...s.data], [1, 1, 1, 1, 1, dayNo(TIP)], s.id);
  const page = b.page(); await newerChain([file(drawn[3]!)], page); await newerChain([file(drawn[1]!), file(drawn[drawn.length - 1]!)], page); assert.deepEqual(b.asked.map(String), a.asked.map(String));
  assert.deepEqual(await newerChain([], a.page()), []); assert.equal(a.asked.length, 2);
  // A series the view does not draw has a question of its own.
  const c = service(); await newerChain([file('nupl'), file('a_new_one')], c.page()); assert.equal(c.asked.length, 2); assert.equal(c.asked[1]!.searchParams.get('series'), 'a_new_one');
});
test('an answer is gone by for twenty minutes, over a new load of the page too, and not past midnight UTC', async () => {
  const s = service(), all = drawn.map(id => file(id)); let page = s.page(); await newerChain(all, page); assert.equal(s.asked.length, 2);
  s.clock.now += 19 * 60_000; await newerChain(all, page); page = s.page(); const again = await newerChain(all, page); assert.equal(s.asked.length, 2); assert.equal(again[0]!.data.at(-1), dayNo(TIP));
  s.clock.now += 2 * 60_000; await newerChain(all, page); assert.equal(s.asked.length, 4);
  s.clock.now = TIP + DAY - 60_000; await newerChain(all, page); assert.equal(s.asked.length, 6); s.clock.now += 2 * 60_000; await newerChain(all, page); assert.equal(s.asked.length, 8, 'a minute past midnight another day is under way');
  assert.equal(Object.keys(JSON.parse([...s.session.values()][0]!) as object).length, 2, 'what is too old is not carried along');
  // Two that ask at once share the question.
  const t = service(), one = t.page(); await Promise.all([newerChain(all, one), newerChain(all, one)]); assert.equal(t.asked.length, 2);
});
test('files a week old are filled up to today, those older than 400 days as far as that goes', async () => {
  const s = service(), [a, b] = await newerChain([file('nupl', 7), file('mvrv', 5)], s.page()) as [ChainSeries, ChainSeries];
  assert.equal(s.asked.length, 1); assert.equal(s.asked[0]!.searchParams.get('start'), '2026-12-17', 'from the first day any of them lacks'); assert.equal(a.data.length, 13); assert.equal(a.data[5], dayNo(TIP) - 7); assert.equal(b.data.length, 11); assert.equal(b.data[4], dayNo(TIP) - 6);
  const old = service(), [c] = await newerChain([file('nupl', 1000)], old.page()) as [ChainSeries]; assert.equal(old.asked[0]!.searchParams.get('start'), new Date(TIP - 400 * DAY).toISOString().slice(0, 10)); assert.equal(c.data.length, 1006); assert.ok(Number.isNaN(c.data[600]!) && c.data[1005] === dayNo(TIP));
  // A file made while its last day was under way: that day is asked for, never one to come.
  const open = service(); await newerChain([file('nupl', -1)], open.page()); assert.equal(open.asked[0]!.searchParams.get('start'), '2026-12-24');
});
test('no answer, or one that is none, leaves the file\'s days and is not kept: the next time it is asked for again', async () => {
  for (const wrong of [new Error('down'), null, 'text', {}, [], [{ index: 'day1' }]]) {
    let bad = true; const s = service(url => bad ? wrong : bulk(url)), page = s.page(), had = file('nupl'); assert.deepEqual((await newerChain([had], page))[0], had);
    bad = false; assert.equal((await newerChain([had], page))[0]!.data.length, 6, String(wrong)); assert.equal(s.asked.length, 2);
  }
  // One series without its days in a good answer: the others have theirs.
  const s = service(url => (bulk(url) as unknown[]).map((x, i) => url.searchParams.get('series')!.split(',')[i] === 'mvrv' ? { nothing: 1 } : x)), [a, b] = await newerChain([file('mvrv'), file('nupl')], s.page()) as [ChainSeries, ChainSeries]; assert.deepEqual([a.data.length, b.data.length], [5, 6]);
});
test('a browser that keeps nothing asks once while the page is open; what lies in the session is read as anything from outside', async () => {
  let asked = 0; const shut = new Bitview(async url => { asked++; return bulk(new URL(url)); }, () => { throw new Error('SecurityError'); }, () => NOON); await newerChain([file('nupl')], shut); await newerChain([file('nupl')], shut); assert.equal(asked, 1);
  for (const text of ['{', '[]', 'null', '7', '{"x":null}', '{"x":{"at":"now"}}']) { const s = service(); s.session.set('hlm-macro-bitview-v1', text); assert.equal((await newerChain([file('nupl')], s.page()))[0]!.data.length, 6, text); assert.equal(s.asked.length, 1); }
});
test('today\'s column of the cost map: two questions a day, kept like the others; without the old coins\' answer the rest stands and only that is asked for again', async () => {
  const m = new CostMap(GENESIS, 7 * DAY, 0, 670, -1.395, 100, new Float64Array(0), { all: new Uint16Array(0), old: new Uint16Array(0) }, new Float64Array(0)); let down = false;
  const s = service(url => down && url.pathname.includes('/lth/') ? new Error('down') : { close: 80_000, buckets: { price: [0, 10 ** 4.9], supply: url.pathname.includes('/lth/') ? [3, 4] : [5, 7] } });
  const page = s.page(), got = (await costOf('2026-12-24', m, page))!; assert.deepEqual([got.close, got.free.all, got.free.old, got.all[630], got.old![630]], [80_000, 5, 3, 7, 4]); assert.deepEqual(s.asked.map(u => u.pathname + u.search), ['/api/urpd/all/2026-12-24?agg=log100', '/api/urpd/lth/2026-12-24?agg=log100']);
  await costOf('2026-12-24', m, s.page()); assert.equal(s.asked.length, 2);
  s.clock.now += 30 * 60_000; down = true; const part = (await costOf('2026-12-24', m, page))!; assert.equal(part.old, null); assert.equal(part.free.old, null); assert.equal(s.asked.length, 4); down = false; assert.equal((await costOf('2026-12-24', m, page))!.old![630], 4); assert.equal(s.asked.length, 5);
});
test('the column of the files\' last day is not asked for while the day under way is on its way, and is where no newer day comes', async () => {
  const m = new CostMap(GENESIS, 7 * DAY, 0, 670, -1.395, 100, new Float64Array(0), { all: new Uint16Array(0), old: new Uint16Array(0) }, new Float64Array(0)), real = globalThis.fetch;
  const held = { from: TIP - 3 * DAY, n: 3, o: new Float64Array(3).fill(1), h: new Float64Array(3).fill(1), l: new Float64Array(3).fill(1), c: new Float64Array(3).fill(1), v: new Float64Array(3) }, answer = { close: 80_000, buckets: { price: [10], supply: [1] } };
  const kline = (t: number): unknown[] => [t, '1', '2', '1', '2', '5', t + DAY - 1, '9']; let binance = true;
  globalThis.fetch = async () => { await new Promise(done => setTimeout(done, 20)); if (!binance) throw new Error('down'); return new Response(JSON.stringify([kline(TIP - DAY), kline(TIP)])); };
  try {
    // As the view does it: the files' days first, then the exchange's, and a column for the last day known each time.
    const s = service(() => answer), page = s.page(), first = costOf('2026-12-23', m, page), days = await newerDays('BTC', held); assert.equal(days.n, 4); assert.ok(await costOf('2026-12-24', m, page));
    assert.equal(await first, null); assert.deepEqual(s.asked.map(u => u.pathname), ['/api/urpd/all/2026-12-24', '/api/urpd/lth/2026-12-24']);
    binance = false; const alone = service(() => answer), late = costOf('2026-12-23', m, alone.page()); assert.equal((await newerDays('BTC', held)).n, 3); assert.equal((await late)?.close, 80_000); assert.deepEqual(alone.asked.map(u => u.pathname), ['/api/urpd/all/2026-12-23', '/api/urpd/lth/2026-12-23']);
  } finally { globalThis.fetch = real; }
});
