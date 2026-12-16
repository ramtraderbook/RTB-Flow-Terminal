import assert from 'node:assert/strict';
import test from 'node:test';
import { rowNote } from '../src/app/cvd/row-note.ts';
import { rowPick, stretchOf, type ColumnWindow, type RowSource } from '../src/app/cvd/row-pick.ts';
import { PART_REACH, RowReads, ROW_MAX, type RowAsk, type RowOrders } from '../src/app/cvd/row-reads.ts';
import { FlowLink, type LinkScene } from '../src/app/panes/flow-link.ts';
import { placeRow, plotKey, ROW_CIRCLES, RowPicture, RowPlaces, type RowMark, type RowPlot } from '../src/app/panes/row-marks.ts';
import { printKey, printsOfAll, printsOfOnly, wholeOnlyFrom, type Print, type PrintsOf } from '../src/app/prints.ts';
import type { FlowLit, FlowPick } from '../src/app/size-history/chart-link.ts';
import { largestPrints, PRINTS_PER_ANSWER, type PrintsOnly } from '../src/shared/prints.ts';

const H = 3_600_000, A = 'binance:BTCUSDT', B = 'okx:BTC-USDT-SWAP', C = 'coinbase:BTC-USD', NOW = 100 * H;
const print = (t: number, usd: number, id = A, side: Print['side'] = 'buy'): Print => ({ id, t, price: 50_000 + (t % 1000), usd, side });

// ---- a recording to ask ------------------------------------------------------------------------------------------------------------------------

/** Orders of every size from $25K up, the small ones the many, as a recording has them: the same ones at every run. */
function recording(n: number, from = 0, to = NOW): Print[] {
  let seed = 7;
  const rnd = (): number => (seed = (seed * 16_807) % 2_147_483_647) / 2_147_483_647;
  return Array.from({ length: n }, () => print(Math.floor(from + rnd() * (to - from)), Math.round(25_000 / rnd() ** 0.9), [A, A, A, B, B, C][Math.floor(rnd() * 6)]!, rnd() < 0.5 ? 'buy' : 'sell')).sort((a, b) => a.t - b.t);
}
const own = (all: readonly Print[], ask: RowAsk, floor = 0): Print[] => all.filter(p => p.t >= ask.from && p.t < ask.to && p.usd >= ask.min && p.usd >= floor && p.usd < ask.max && ask.ids.includes(p.id)).sort((a, b) => b.usd - a.usd);
const keys = (prints: readonly Print[]): string[] => prints.map(printKey).sort();

/** Answers as a source that knows the row's question does, or as one from before it: everyone's largest, whatever the row. */
function reads(all: Print[], old = false) {
  const at = { now: 1_000, clock: NOW, asked: [] as { from: number; to: number; min: number; signal: AbortSignal }[], told: 0, revision: 'r', live: { items: [] as Print[], version: 0 }, book: Infinity, most: 0 };
  let out: { answer(ok: boolean): void }[] = [];
  const rows = new RowReads({
    ask: (from, to, min, only, signal) => new Promise<PrintsOf>((resolve, reject) => {
      at.asked.push({ from, to, min, signal });
      const of = all.filter(p => p.t >= from && p.t < Math.min(to, at.clock) && p.usd >= min), mine = of.filter(p => p.usd < only.max && only.ids.includes(p.id));
      out.push({ answer: ok => { if (!ok) reject(new Error('no answer')); else if (old) resolve(printsOfAll(largestPrints(of, PRINTS_PER_ANSWER), min, only)); else resolve(printsOfOnly(largestPrints(mine, PRINTS_PER_ANSWER), min)); } });
      at.most = Math.max(at.most, out.length);
      signal.addEventListener('abort', () => { reject(new Error('let go')); });
    }),
    live: () => at.live, from: () => at.book, revision: () => at.revision, now: () => at.now, clock: () => at.clock, told: () => { at.told++; },
  });
  const settle = async (ok = true): Promise<void> => { const now = out; out = []; for (const o of now) o.answer(ok); await new Promise(r => setTimeout(r, 0)); };
  /** The pointer rests on the row until nothing more is asked for. */
  const rest = async (ask: RowAsk) => { let got = rows.want(ask); at.now += 150; for (let i = 0; i < 12; i++) { got = rows.want(ask); if (got.state !== 'reading') break; await settle(); } return got; };
  return { rows, at, settle, rest };
}
const ask = (min: number, max: number, over: Partial<RowAsk> = {}): RowAsk => ({ key: `${min}|${max}|${(over.ids ?? [A, B, C]).join()}`, from: 40 * H, to: 90 * H, min, max, ids: [A, B, C], ...over });

test('orders that are alike are each counted: in an answer, in an answer made of parts, and as the stream brings them', async () => {
  const twins = recording(60_000).flatMap((p, i) => i % 50 ? [p] : [p, { ...p }, { ...p }]), row = ask(1e5, 5e5);
  const whole = await reads(twins).rest(ask(1e6, 5e6)); assert.deepEqual(keys(whole.orders), keys(own(twins, ask(1e6, 5e6)))); assert.ok(new Set(keys(whole.orders)).size < whole.orders.length);
  const m = reads(twins, true), got = await m.rest(row); assert.ok(m.at.asked.length > 1); assert.deepEqual(keys(got.orders), keys(own(twins, row, got.floor)));
  const live = reads([], false), now = ask(1e5, 5e5, { to: Infinity }); await live.rest(now); const fresh = print(NOW, 2e5);
  live.at.live = { items: [fresh, { ...fresh }], version: 2 }; live.at.now += 2_000; assert.equal(live.rows.want(now).orders.length, 2);
  live.at.live = { items: [fresh, { ...fresh }, print(NOW + 1, 3e5)], version: 3 }; live.at.now += 2_000; assert.equal(live.rows.want(now).orders.length, 3, 'each joins once');
  const both = reads([fresh]); await both.rest(now); both.at.live = { items: [fresh, print(NOW + 1, 3e5)], version: 2 }; both.at.now += 2_000; assert.equal(both.rows.want(now).orders.length, 2, 'what the answer held too is no other order');
  // One alike that comes after the first joined is another.
  both.at.live = { items: [fresh, { ...fresh }, print(NOW + 1, 3e5)], version: 3 }; both.at.now += 2_000; assert.equal(both.rows.want(now).orders.length, 3);
  both.at.live = { ...both.at.live, version: 4 }; both.at.now += 2_000; assert.equal(both.rows.want(now).orders.length, 3);
});

test('a source that knows the row\'s question gives every order of it, in one question', async () => {
  const all = recording(30_000), m = reads(all), row = ask(1e6, 5e6), got = await m.rest(row);
  assert.deepEqual(keys(got.orders), keys(own(all, row))); assert.ok(got.orders.length > 100);
  assert.deepEqual([got.state, got.floor, got.more, m.at.asked.length], ['ready', 1e6, false, 1]);
  assert.ok(got.orders.every((p, i) => !i || got.orders[i - 1]!.usd >= p.usd), 'the largest first');
});

test('a row of more than one answer can hold is its largest, and says from which size up they are all of them', async () => {
  const all = recording(60_000), m = reads(all), row = ask(25_000, 100_000), got = await m.rest(row);
  assert.equal(got.orders.length, ROW_MAX); assert.deepEqual([got.state, got.more], ['ready', true]); assert.ok(got.floor > 25_000);
  assert.deepEqual(keys(got.orders), keys(own(all, row, got.floor)), 'every one of its own from there up');
  assert.equal(m.at.asked.length, 1, 'asked for in parts it would be no more than are drawn');
  const alike = reads(Array.from({ length: ROW_MAX + 50 }, (_, i) => print(50 * H + i, i < ROW_MAX - 10 ? 30_000 : 25_000))), cut = await alike.rest(row); assert.deepEqual([cut.orders.length, cut.more, cut.orders.at(-1)!.usd], [ROW_MAX - 10, true, 30_000], 'cut among orders of its very smallest size: which of those are missing is not known, so none of them');
});

test('an older server\'s answer up to the newest holds nothing from after it was given: the stream\'s orders do', async () => {
  const since = Array.from({ length: 480 }, (_, i) => print(NOW + i * 1_000, 2e5 + i)), all = [...recording(50_000), ...since], to = Infinity, ids = [A, B], row = ask(1e5, 5e5, { from: 78 * H, to, ids });
  const at = (m: ReturnType<typeof reads>, ms: number): void => { m.at.now += ms; m.at.clock += ms; const items = all.filter(p => p.t < m.at.clock); m.at.live = { items, version: items.length }; };
  const past = (end: number): RowAsk => ({ ...ask(1.5e5, 5e5, { from: 80 * H, to: end, ids }) });
  // A stretch that ends in the minute after it: asked for.
  const one = reads(all, true); await one.rest(row); one.rows.leave(); at(one, 90_000); const closed = past(NOW + 40_000), got = await one.rest(closed); assert.deepEqual(keys(got.orders), keys(own(all, closed)));
  // A wider one whose newest third it answers: the stream's are looked through from that answer on.
  const two = reads(all, true); await two.rest(row); two.rows.leave(); at(two, 180_000); const wide = { ...row, from: 40 * H }, asked = two.at.asked.length, all40 = await two.rest(wide); assert.equal(two.at.asked.length, asked + 3);
  two.at.now += 2_000; assert.deepEqual(keys(two.rows.want(wide).orders), keys(own(all, { ...wide, to: two.at.clock }))); assert.equal(all40.more, false);
  // A third of it asked for later ends where it did, so the next row that is given that third looks from there on too.
  const three = reads(all, true), long = (min: number, max: number) => ask(min, max, { from: 40 * H, to }), narrow = ask(1.2e5, 5e5, { from: 85 * H, to });
  three.rows.want(long(1e5, 2e5)); three.at.now += 150; three.rows.want(long(1e5, 2e5)); await three.settle(); three.rows.leave(); // left before its thirds are asked for
  at(three, 230_000); await three.rest(long(1e5, 5e5)); assert.equal(three.at.asked.length, 4); three.rows.leave(); at(three, 120_000); const last = await three.rest(narrow); assert.equal(three.at.asked.length, 4); three.at.now += 2_000;
  assert.deepEqual(keys(three.rows.want(narrow).orders), keys(own(all, { ...narrow, to: three.at.clock }, last.floor)));
});

test('a server from before the question: what it gives of a row is all of it from a size up, in four questions at most, one at a time, the newest part first', async () => {
  const all = recording(60_000);
  for (const [min, max, ids] of [[5e6, Infinity, [A, B, C]], [1e6, 5e6, [A, B, C]], [5e5, 1e6, [A, B, C]], [1e5, 5e5, [A, B, C]], [25_000, 1e5, [A, B, C]], [25_000, Infinity, [A]], [25_000, Infinity, [C]]] as const) {
    const m = reads(all, true), row = ask(min, max, { ids }), got = await m.rest(row);
    assert.equal(got.state, 'ready'); assert.deepEqual(keys(got.orders), keys(own(all, row, got.floor)), `${min}-${max}`);
    assert.equal(got.more, got.floor > min); assert.ok(m.at.asked.length <= 4 && m.at.most === 1, `${m.at.asked.length} questions`);
    const parts = m.at.asked.slice(1); assert.ok(parts.every((p, i) => !i || p.to === parts[i - 1]!.from)); if (parts.length) assert.deepEqual([parts[0]!.to, parts.at(-1)!.from], [row.to, row.from]);
  }
  // In parts it has more of its own than the one answer brought.
  const once = printsOfAll(largestPrints(all.filter(p => p.t >= 40 * H && p.t < 90 * H), PRINTS_PER_ANSWER), 5e5 / 2, { max: 5e5, ids: [A, B, C] }), m = reads(all, true);
  const row = ask(Math.floor(once.floor / 2), Math.ceil(once.floor)), got = await m.rest(row);
  assert.equal(m.at.asked.length, 4); assert.ok(got.orders.length > 0 && own(once.prints, row, once.floor).length <= 1);
  // Where larger orders would fill the parts too, they are not asked for.
  const none = reads(all, true); await none.rest(ask(25_000, Math.floor(once.floor / PART_REACH))); assert.equal(none.at.asked.length, 1);
});

test('what one row was told of everyone\'s orders is not asked for again by the next, unless it was asked from a larger size up', async () => {
  const all = recording(60_000), m = reads(all, true), small = ask(25_000, 100_000), next = ask(100_000, 200_000);
  await m.rest(small); const asked = m.at.asked.length;
  m.rows.leave(); const got = m.rows.want(next);
  assert.deepEqual([m.at.asked.length, got.state], [asked, 'ready'], 'at once'); assert.deepEqual(keys(got.orders), keys(own(all, next, got.floor)));
  // Every order from $5M up says nothing of the smaller ones: they are asked for.
  const large = reads(all, true); await large.rest(ask(5e6, Infinity)); assert.equal(large.at.asked.length, 1);
  const mid = ask(1e6, 5e6), then = await large.rest(mid); assert.ok(large.at.asked.length > 1); assert.ok(then.floor < 5e6); assert.deepEqual(keys(then.orders), keys(own(all, mid, then.floor))); assert.ok(then.orders.length > 0);
  const only = reads(all, true); await only.rest(ask(5e6, Infinity)); assert.ok((await only.rest(ask(100_000, 500_000))).orders.length > 0);
});

test('zoomed out, the part of a row that was read whole before is not asked for again, and no order is counted twice', async () => {
  const all = recording(50_000), m = reads(all, true), row = ask(100_000, 500_000, { from: 78 * H, to: Infinity, ids: [A, B] });
  const near = await m.rest(row); assert.deepEqual([near.more, m.at.asked.length], [false, 1]);
  const wide = { ...row, from: 40 * H }, got = await m.rest(wide); assert.deepEqual([got.more, got.floor, m.at.asked.length], [false, 100_000, 4], 'one, and two of its three parts');
  assert.deepEqual(keys(got.orders), keys(own(all, wide)));
  // The same with its oldest part known, and a little of the one after it.
  const old = reads(all, true), past = { ...row, from: 40 * H, to: 60 * H }; assert.equal((await old.rest(past)).more, false);
  const all50 = { ...row, from: 40 * H, to: 90 * H }, then = await old.rest(all50); assert.deepEqual([then.more, old.at.asked.length], [false, 4]); assert.deepEqual(keys(then.orders), keys(own(all, all50)));
});

test('a pointer passing over rows asks for none, and what it leaves is let go and lights nothing', async () => {
  const all = recording(5_000), m = reads(all), first = ask(1e6, 5e6), second = ask(5e6, Infinity);
  assert.equal(m.rows.want(first).state, 'reading'); m.at.now += 60; m.rows.want(second); m.at.now += 60; m.rows.want(first); assert.equal(m.at.asked.length, 0);
  m.at.now += 110; m.rows.want(first); assert.equal(m.at.asked.length, 1);
  m.rows.want(second); assert.equal(m.at.asked[0]!.signal.aborted, true);
  await m.settle(); const got = m.rows.want(second); assert.deepEqual([got.orders.length, got.state], [0, 'reading'], 'the first row\'s orders are not shown as the second\'s');
  // Back on the first: it is asked for again, as if it had not been.
  await m.rest(first); assert.equal(m.at.asked.length, 2);
  m.rows.leave(); const again = m.rows.want(first); assert.deepEqual([again.state, m.at.asked.length], ['ready', 2], 'read once, it is kept');
  // The recording may hold others now: read again under the pointer, what is lit standing meanwhile; the next time it is pointed at, nothing does.
  m.at.now += 150; const lit = m.rows.want(first).orders; m.at.revision = 's'; const anew = m.rows.want(first); assert.deepEqual([anew.state, anew.orders === lit, m.at.asked.length], ['reading', true, 3]); await m.settle(); assert.equal(m.rows.want(first).state, 'ready');
  m.rows.leave(); m.at.revision = 't'; const stale = m.rows.want(first); assert.deepEqual([stale.state, stale.orders.length], ['reading', 0], 'what may no longer be there is not shown meanwhile');
  m.at.revision = 'r'; m.rows.leave(); await m.rest(first);
  m.at.clock += 6 * 60_000; m.rows.leave(); assert.equal(m.rows.want(first).state, 'ready', 'a stretch that has ended stands');
  m.rows.leave(); const live = ask(1e6, 5e6, { to: Infinity, key: 'live' }); await m.rest(live); m.rows.leave(); m.at.clock += 6 * 60_000; m.rows.want(live); m.at.now += 150; assert.equal(m.rows.want(live).state, 'reading', 'one up to the newest is read again after five minutes');
});

test('a reading that fails is said and tried again after a quarter of a minute', async () => {
  const m = reads(recording(5_000)), row = ask(1e6, 5e6);
  m.rows.want(row); m.at.now += 150; m.rows.want(row); await m.settle(false);
  const got = m.rows.want(row); assert.deepEqual([got.state, got.orders.length, m.at.asked.length], ['failed', 0, 1]); assert.ok(got.wake > 14_000 && got.wake <= 15_000);
  m.at.now += 15_001; assert.equal(m.rows.want(row).state, 'reading'); assert.equal(m.at.asked.length, 2); await m.settle(); assert.equal(m.rows.want(row).state, 'ready');
  // The connection was gone for two minutes and is back: the question is a new one, up to now, not the one of then.
  const back = reads(recording(5_000)), now = ask(1e6, 5e6, { to: Infinity }); back.rows.want(now); back.at.now += 150; back.rows.want(now); await back.settle(false); assert.equal(back.rows.want(now).state, 'failed');
  back.at.now += 5_000; back.at.clock += 120_000; back.at.revision = 's'; assert.equal(back.rows.want(now).state, 'reading'); assert.deepEqual([back.at.asked.length, back.at.asked[1]!.to - back.at.asked[0]!.to], [2, 120_000]);
});

test('a stretch that ends a little after now, as a replay near the live edge has, takes the orders that come until it ends', async () => {
  for (const old of [false, true]) {
    const since = Array.from({ length: 300 }, (_, i) => print(NOW + i * 1_000, 2e6 + i)), all = [...recording(5_000), ...since], m = reads(all, old), row = ask(1e6, 5e6, { to: NOW + 200_000 });
    const move = (ms: number): void => { m.at.now += ms; m.at.clock += ms; const items = all.filter(p => p.t < m.at.clock); m.at.live = { items, version: items.length }; };
    assert.equal((await m.rest(row)).orders.filter(p => p.t >= NOW).length, 0); move(100_000); assert.equal(m.rows.want(row).orders.filter(p => p.t >= NOW).length, 100); move(200_000); assert.equal(m.rows.want(row).orders.filter(p => p.t >= NOW).length, 200, 'none past its end');
    assert.equal((await m.rest({ ...row, to: Infinity })).orders.filter(p => p.t >= NOW).length, 300, 'the replay left: the orders since are asked for');
    m.rows.leave(); move(400_000); await m.rest(row); m.rows.leave(); const other = ask(2e6, 5e6, { to: NOW + 250_000 }), got = await m.rest(other); assert.deepEqual(keys(got.orders), keys(own(all, other)), 'nor does another stretch take it for one that had ended');
  }
  // An older server's newest third is of the newest too, where the row's own stretch has ended.
  const since = Array.from({ length: 100 }, (_, i) => print(NOW + i * 500, 2e5 + i)), all = [...recording(50_000), ...since], m = reads(all, true);
  m.rows.want(ask(1e5, 2e5, { to: Infinity })); m.at.now += 150; m.rows.want(ask(1e5, 2e5, { to: Infinity })); await m.settle(); m.rows.leave(); // one answer, cut
  await m.rest(ask(1e5, 5e5, { to: NOW })); m.rows.leave(); m.at.now += 120_000; m.at.clock += 120_000;
  const past = ask(1.2e5, 5e5, { from: 85 * H, to: NOW + 50_000 }), got = await m.rest(past); assert.deepEqual(keys(got.orders), keys(own(all, past, got.floor))); assert.ok(got.orders.some(p => p.t > NOW));
  // Of a stretch of a minute only the newest third reaches past now: one before it is kept as ended, and the next row would be given it without what came since.
  const busy = [...Array.from({ length: 9_000 }, (_, i) => print(NOW - 60_000 + i * 6, i % 9 ? 6e5 + i : 1e5 + i)), ...Array.from({ length: 40 }, (_, i) => print(NOW + i * 500, 1e5 + i))], o = reads(busy, true), minute = { from: NOW - 60_000 };
  await o.rest(ask(1e5, 5e5, { ...minute, to: Infinity })); assert.deepEqual([o.at.asked.length, o.at.asked.filter(a => a.to > NOW).length], [4, 2]);
  o.rows.leave(); o.at.now += 30_000; o.at.clock += 30_000; const ended = ask(1.0001e5, 5e5, { from: NOW - 20_000, to: NOW + 15_000 }), then = await o.rest(ended);
  assert.deepEqual(keys(then.orders), keys(own(busy, ended, then.floor))); assert.ok(then.orders.some(p => p.t > NOW));
});

test('an answer cut among orders of the row\'s own smallest size says that there are more', async () => {
  const ties = Array.from({ length: PRINTS_PER_ANSWER + 40 }, (_, i) => print(50 * H + i, i < 4_000 ? 6e5 : 1e5)), row = ask(1e5, 5e5, { from: 49 * H, to: 52 * H });
  assert.deepEqual([printsOfAll(ties.slice(0, PRINTS_PER_ANSWER), 1e5, row).final, printsOfAll(ties.slice(0, 4_500), 1e5, row).final], [false, true]);
  const m = reads(ties, true), got = await m.rest(row); assert.ok(m.at.asked.length > 1 && (got.more || got.orders.length === 1_040), 'asked for in parts');
  const large = { ...row, key: 'next', min: 1e5, max: 4e5 }; m.rows.leave(); const next = await m.rest(large); assert.ok(next.more || next.orders.length === 1_040, 'nor is the next row told it is whole');
  const only = Array.from({ length: PRINTS_PER_ANSWER }, (_, i) => print(i, i ? 2e5 : 1e5)); assert.ok(printsOfOnly(only, 1e5).floor > 1e5); assert.deepEqual([printsOfOnly(only, 99_999.5).floor, printsOfOnly(only.slice(1), 1e5).floor], [1e5, 1e5]);
});

test('where a longer stretch is read from files that hold less of each hour, a shorter one is said to bring more', async () => {
  const m = new RowReads({ ask: async () => ({ prints: [print(50 * H, 7e5)], floor: 6e5, final: true, wide: true }), live: () => ({ items: [], version: 0 }), from: () => Infinity, revision: () => 'r', now: () => now, clock: () => NOW, told: () => {} }), row = ask(1e5, Infinity);
  let now = 0; m.want(row); now = 150; m.want(row); await new Promise(r => setTimeout(r, 0)); const got = m.want(row); assert.deepEqual([got.state, got.more, got.floor], ['ready', true, 6e5]);
});

test('the newest orders join a row up to now, once a second at most, and only its own', async () => {
  const all = recording(5_000), m = reads(all), row = ask(1e6, 5e6, { to: Infinity }), before = await m.rest(row);
  assert.equal(m.rows.want(row).orders, before.orders, 'the same list while nothing changes');
  m.at.clock += 5_000; m.at.live = { items: [print(NOW + 1_000, 2e6), print(NOW + 2_000, 9e6), print(NOW + 3_000, 3e6, 'bybit:BTCUSDT')], version: 1 };
  m.at.now += 1_100; const after = m.rows.want(row); assert.deepEqual([after.orders.length, after.orders.filter(p => p.t > NOW).map(p => [p.id, p.usd])], [before.orders.length + 1, [[A, 2e6]]]);
  m.at.live = { items: [...m.at.live.items, print(NOW + 4_000, 1.5e6)], version: 2 }; const soon = m.rows.want(row);
  assert.equal(soon.orders, after.orders, 'not before its second is over'); assert.ok(soon.wake <= 1_000); m.at.now += 1_000; assert.equal(m.rows.want(row).orders.length, before.orders.length + 2);
  // A stretch that has ended takes none.
  const past = ask(1e6, 5e6); const was = await m.rest(past); m.at.live = { items: [print(80 * H, 2e6)], version: 3 }; m.at.now += 1_100; assert.equal(m.rows.want(past).orders, was.orders);
});

test('what the page\'s own book holds whole is not asked for; what it holds in part stands until the answer comes', async () => {
  const all = recording(5_000), m = reads(all), row = ask(1e6, 5e6); m.at.live = { items: all, version: 1 }; m.at.book = 25_000;
  const got = m.rows.want(row); assert.deepEqual([got.state, m.at.asked.length], ['ready', 0]); assert.deepEqual(keys(got.orders), keys(own(all, row)));
  const part = reads(all); part.at.live = { items: all.filter(p => p.usd >= 2e6), version: 1 }; part.at.book = 2e6;
  const now = part.rows.want(row); assert.deepEqual([now.state, now.floor], ['reading', 2e6]); assert.deepEqual(keys(now.orders), keys(own(all, row, 2e6)));
  assert.deepEqual(keys((await part.rest(row)).orders), keys(own(all, row)));
  const many = recording(60_000), full = reads(many), small = ask(25_000, 100_000); full.at.live = { items: many, version: 1 }; full.at.book = 25_001;
  const first = full.rows.want(small); assert.equal(first.orders.length, ROW_MAX); assert.deepEqual(keys(first.orders), keys(own(many, small, first.floor)), 'all from the size it says up');
});

test('a shorter stretch of a row cut at its largest is read again: it holds smaller orders', async () => {
  const all = recording(60_000), m = reads(all), row = ask(25_000, 100_000); await m.rest(row);
  const near = { ...row, from: row.from + 2 * H }; assert.equal(m.rows.want(near).state, 'ready'); assert.equal(m.at.asked.length, 1, 'nearly as long: the same reading');
  // Files of the older hours keep each hour's largest alone: fewer hours can have them from a smaller size up.
  const asked: number[] = [], files = new RowReads({ ask: async from => { asked.push(from); return { prints: [], floor: from < 60 * H ? 5e5 : 1e5, final: true }; }, live: () => ({ items: [], version: 0 }), from: () => Infinity, revision: () => '', now: () => asked.length * 200 + 200 * ticks++, clock: () => NOW, told: () => undefined });
  let ticks = 0; const until = async (a: RowAsk) => { for (let i = 0; i < 5; i++) { files.want(a); await new Promise(r => setTimeout(r, 0)); } return files.want(a); };
  const whole = ask(1e5, 1e6); assert.deepEqual([(await until(whole)).floor, (await until({ ...whole, from: 70 * H })).floor, asked], [5e5, 1e5, [40 * H, 70 * H]]);
  const half = { ...row, from: 65 * H }, got = await m.rest(half); assert.equal(m.at.asked.length, 2); assert.deepEqual(keys(got.orders), keys(own(all, half, got.floor)));
});

// ---- the pick ------------------------------------------------------------------------------------------------------------------------------------

const column = (over: Partial<ColumnWindow> = {}): ColumnWindow => ({ t0: 10 * H, t1: 20 * H, live: true, replay: null, since: null, ...over });
test('a row lights the part of its window the map shows and the recording holds', () => {
  assert.deepEqual(stretchOf(column(), { t0: 10 * H, t1: 20.5 * H }), { from: 10 * H, end: 20 * H, to: Infinity, whole: true }, 'up to the newest');
  assert.deepEqual(stretchOf(column(), { t0: 15 * H, t1: 20.5 * H }), { from: 15 * H, end: 20 * H, to: Infinity, whole: false }, 'a longer span than the map');
  assert.deepEqual(stretchOf(column(), { t0: 5 * H, t1: 18 * H }), { from: 10 * H, end: 18 * H, to: 18 * H, whole: false }, 'the map panned back');
  assert.deepEqual(stretchOf(column({ since: 16 * H }), { t0: 0, t1: 21 * H }), { from: 16 * H, end: 20 * H, to: Infinity, whole: false }, 'where recording began');
  assert.deepEqual(stretchOf(column({ live: false, replay: 1 }), { t0: 10 * H, t1: 20 * H }), { from: 10 * H, end: 20 * H, to: 20 * H, whole: true }, 'in a replay, the map panned back ends it: nothing past the map is asked for');
  assert.deepEqual(stretchOf(column({ live: false }), { t0: 5 * H, t1: 30 * H }), { from: 10 * H, end: 20 * H, to: 20 * H, whole: true });
  const replay = (t1: number, pace = 1, t0 = 10 * H, view = { t0: 5 * H, t1: 30 * H }) => stretchOf(column({ t0, live: false, replay: pace, t1 }), view)!, ends = Array.from({ length: 601 }, (_, i) => replay(20 * H + i * 1_000));
  assert.ok(new Set(ends.map(e => e.to)).size <= 2, 'a replay\'s end moves at every drawing: what is asked for does not'); assert.ok(ends.every(e => e.to >= e.end && e.to - e.end < 10 * H / 7), 'nor does it reach far past its moment: what has not happened yet would take the places of what has');
  // Five minutes of a map of a week: a little past them, not hours; and played fast, a question every two seconds at most.
  const five = (t1: number, pace: number) => replay(t1, pace, t1 - 5 * 60_000, { t0: 0, t1: 168 * H });
  assert.ok(Array.from({ length: 300 }, (_, i) => five(20 * H + i * 1_000, 0)).every(e => e.to >= e.end && e.to - e.end < 45_000));
  assert.ok(new Set(Array.from({ length: 600 }, (_, i) => five(20 * H + i * 300 * 1_000 / 60, 300).to)).size <= 6, 'ten seconds at 300 times');
  assert.equal(stretchOf(column(), { t0: 21 * H, t1: 30 * H }), null); assert.equal(stretchOf(column(), { t0: 1 * H, t1: 9 * H }), null);
});

const source = (over: Partial<RowSource> = {}): RowSource => ({ key: 'size|BTC|1000000|5000000', min: 1e6, max: 5e6, ids: [A, B], orders: true, ...over });
test('the pick stays the same one while its window only moves on with the clock', () => {
  const at = (from: number, end = from + 10 * H) => ({ from, end, to: Infinity, whole: true }), pick = rowPick(null, source(), at(10 * H));
  assert.deepEqual([pick.kind, pick.from, pick.to, pick.min, pick.max, pick.side, pick.held], ['orders', 10 * H, Infinity, 1e6, 5e6, null, false]);
  const next = rowPick(pick, source(), at(10 * H + 60_000)); assert.equal(next, pick); assert.deepEqual([next.row!.start, next.row!.end], [10 * H + 60_000, 20 * H + 60_000], 'where it stands now is told all the same');
  assert.notEqual(rowPick(pick, source(), at(10 * H + 0.1 * H)), pick, 'a hundredth of it further'); assert.notEqual(rowPick(pick, source(), at(9 * H)), pick, 'earlier orders are not in it');
  assert.notEqual(rowPick(pick, source({ key: 'another' }), at(10 * H)), pick); assert.notEqual(rowPick(pick, source(), { ...at(10 * H), to: 20 * H }), pick);
  assert.equal(rowPick(null, source({ orders: false }), at(10 * H)).kind, 'small');
});

// ---- the marks -----------------------------------------------------------------------------------------------------------------------------------

const plot = (over: Partial<RowPlot> = {}): RowPlot => ({ key: 'k', w: 1_000, h: 500, x: t => t / H * 10, y: p => 500 - (p - 50_000) / 2, from: 0, until: Infinity, end: 100 * H, r: usd => Math.sqrt(usd) / 100, circleUsd: 5e6, ...over });
const orders = (n: number, usd = (i: number): number => 1e6 - i): Print[] => Array.from({ length: n }, (_, i) => print((i * 37_501) % (99 * H), usd(i), A, i % 2 ? 'sell' : 'buy'));
const area = (marks: readonly RowMark[]): number => marks.reduce((a, m) => a + (m.dot ? 0 : Math.PI * m.r * m.r), 0);

test('the largest orders of a row are circles and the others dots, every one of $5M and more a circle', () => {
  const { marks, of } = placeRow(orders(1_000), plot());
  assert.deepEqual([marks.length, of, marks.filter(m => !m.dot).length], [1_000, 1_000, ROW_CIRCLES]); assert.ok(marks.slice(0, ROW_CIRCLES).every(m => !m.dot) && marks.slice(ROW_CIRCLES).every(m => m.dot));
  assert.equal(placeRow(orders(700, i => 9e6 - i), plot()).marks.filter(m => !m.dot).length, 700);
});

test('circles that would cover the map shrink alike, so twice the order is still twice the area; a few stay as they are', () => {
  const few = placeRow(orders(4, i => 1e6 * (4 - i)), plot()); assert.ok(few.marks.every(m => m.r === Math.sqrt(m.print!.usd) / 100 && !m.bare));
  const many = placeRow(orders(300, i => i < 150 ? 8e6 : 4e6), plot()), [large, small] = [many.marks[0]!, many.marks[299]!];
  assert.ok(Math.abs(area(many.marks) - 0.06 * 500_000) < 1); assert.ok(Math.abs((large.r / small.r) ** 2 - 2) < 1e-9); assert.ok(large.r < Math.sqrt(8e6) / 100);
  assert.ok(many.marks.every(m => m.bare === (m.r < 9 ? true : undefined)), 'no exchange\'s mark where it would hide the side');
  const dotted = placeRow(orders(600, () => 4e6), plot()); assert.ok(area(dotted.marks) <= 0.025 * 500_000 + 1, 'less where there are dots to see between them');
  assert.ok(placeRow(orders(3_000, () => 6e6), plot()).marks.every(m => m.r >= 3), 'never smaller than can be seen');
  // The same orders in the map's last fifth crowd five times as much; a handful in its last minutes do not.
  const late = (n: number, hours: number, usd: number) => placeRow(Array.from({ length: n }, (_, i) => print(100 * H - 1 - (i * 37_501) % (hours * H), usd)), plot({ from: (100 - hours) * H }));
  assert.ok(Math.abs(area(late(60, 20, 6e6).marks) - 0.06 * 200 * 500) < 1); assert.ok(late(4, 1, 6e6).marks.every(m => m.r > 9 && !m.bare));
  assert.equal(area(placeRow(orders(60, () => 6e6), plot({ from: -50 * H, end: 300 * H })).marks).toFixed(3), area(placeRow(orders(60, () => 6e6), plot()).marks).toFixed(3), 'what is beside the map is no room');
});

test('a circle is sized against the largest order of the stretch, not of all that was read', () => {
  const asked = new Set<number>(), list = [print(10 * H, 5e7), print(60 * H, 9e5), print(70 * H, 5e5)]; placeRow(list, plot({ from: 50 * H, r: (_, largest) => { asked.add(largest); return 5; } })); assert.deepEqual([...asked], [9e5]);
});

test('orders beside the stretch are not counted, those above or below the prices shown are counted and not drawn', () => {
  const list = [print(10 * H, 3e6), print(20 * H, 2e6), print(120 * H, 2e6), { ...print(30 * H, 1e6), price: 60_000 }];
  assert.deepEqual([placeRow(list, plot()).marks.length, placeRow(list, plot()).of], [2, 3]);
  assert.deepEqual([placeRow(list, plot({ from: 15 * H })).of, placeRow(list, plot({ until: 20 * H })).of], [2, 1]);
});

test('a row is placed again only when its orders or the map changed, and the map has not moved until it moves by a pixel', () => {
  const places = new RowPlaces(), list = orders(50), other = orders(20), first = places.place(list, plot());
  assert.equal(places.place(list, plot()), first); places.place(other, plot()); assert.equal(places.place(list, plot()), first, 'the row before stays held while the others come forward');
  assert.notEqual(places.place(list, plot({ key: 'moved' })), first); assert.notEqual(places.place([...list], plot()), first);
  const v = { t0: 0, t1: 100 * H, p0: 40_000, p1: 50_000 }, key = plotKey(v, 1_000, 500, 2, 0), px = 100 * H / 2_000;
  assert.equal(plotKey({ ...v, t0: px * 0.3, t1: v.t1 + px * 0.3 }, 1_000, 500, 2, px * 0.3), key); assert.notEqual(plotKey({ ...v, t0: px, t1: v.t1 + px }, 1_000, 500, 2, px), key);
  assert.notEqual(plotKey({ ...v, p1: 50_100 }, 1_000, 500, 2, 0), key); assert.notEqual(plotKey(v, 1_000, 500, 1, 0), key); assert.notEqual(plotKey(v, 1_000, 500, 2, 5 * px), key);
});

test('the marks are drawn once into a picture and copied from then on, until they, the size, the colours or what the circles carry change', () => {
  const doc = (globalThis as { document?: unknown }).document, drawn: string[] = [];
  const canvas = (): unknown => { const ctx = new Proxy({} as Record<string, unknown>, { get: (held, name: string) => held[name] ?? (() => { drawn.push(name); }), set: (held, name: string, value) => { held[name] = value; return true; } }); return { width: 0, height: 0, getContext: () => ctx }; };
  Object.assign(globalThis, { document: { createElement: canvas } });
  try {
    const picture = new RowPicture(), on = (canvas() as { getContext(): CanvasRenderingContext2D }).getContext(), colours = { text: '#000', panel: '#fff', bid: '#00f', ask: '#f80' }, at = { w: 100, h: 50, dpr: 2, look: 'a' };
    const { marks } = placeRow(orders(ROW_CIRCLES + 100), plot()), circles: number[] = [], draw = (m = marks, k = 1, where = at, p = colours): void => { picture.draw(on, m, k, where, p, (_, some) => { circles.push(some.length); }); };
    draw(); assert.deepEqual([picture.made, circles], [1, [ROW_CIRCLES]]); assert.deepEqual(['arc', 'fill'].map(n => drawn.filter(d => d === n).length), [200, 5], 'each dot and its outline, filled a lot at a time');
    drawn.length = 0; for (let i = 0; i < 50; i++) draw(marks, i / 50); assert.equal(picture.made, 1); assert.deepEqual([...new Set(drawn)].sort(), ['drawImage', 'restore', 'save'], 'a pointer moving along the row costs a copy');
    draw([...marks]); assert.equal(picture.made, 2);
    const same = [...marks]; draw(same); for (const [i, over] of [{ look: 'b' }, { w: 101 }, { h: 51 }, { dpr: 1 }].entries()) { draw(same, 1, { ...at, ...over }); assert.equal(picture.made, 4 + 2 * i, JSON.stringify(over)); draw(same); }
    draw(same, 1, at, { ...colours }); assert.equal(picture.made, 12);
  } finally { Object.assign(globalThis, { document: doc }); }
});

// ---- lit by the one lighter ---------------------------------------------------------------------------------------------------------------------

test('a row lights its own through the one lighter: the others step back once there is something to light, and nothing of it answers the pointer', () => {
  const said: { pick: FlowPick | null; lit: FlowLit }[] = [], again: number[] = [], at = { now: 1_000 };
  const link = new FlowLink({ read: () => { throw new Error('a row is read elsewhere'); }, coin: () => 'BTC', redraw: () => undefined, again: ms => { again.push(ms ?? 0); }, told: (pick, lit) => { said.push({ pick, lit }); }, still: () => false, now: () => at.now, clock: () => NOW });
  const pick = rowPick(null, source(), { from: 10 * H, end: 20 * H, to: Infinity, whole: true });
  let got: ReturnType<LinkScene['row']> = { orders: [], floor: Infinity, state: 'reading', more: true, wake: 100 };
  const scene = (p: FlowPick | null): LinkScene => ({ pick: p, drawn: () => [], held: () => [], allows: () => true, rule: () => '', place: () => null, hidden: () => null, floor: () => 0, within: () => 0, row: () => got, placed: (_, list) => ({ marks: list.filter(o => o.usd < 4e6).map(o => ({ x: 5, y: 5, r: 4, print: o })), of: list.length }) });
  link.find(scene(pick)); at.now += 500; link.find(scene(pick));
  assert.deepEqual([link.back, link.marks.length, said.at(-1)!.lit.state, said.at(-1)!.lit.shown], [0, 0, 'reading', 0], 'nothing is dimmed while it is read'); assert.deepEqual([...new Set(again)], [100], 'drawn again when the row has something to do');
  got = { orders: [print(12 * H, 4.5e6), print(11 * H, 3e6), print(13 * H, 2e6)], floor: 2e6, state: 'ready', more: true, wake: Infinity };
  link.find(scene(pick)); at.now += 200; link.find(scene(pick));
  assert.deepEqual([link.back, link.marks.length], [1, 2]); const { lit } = said.at(-1)!;
  assert.deepEqual([lit.shown, lit.of, lit.more, lit.away, lit.row], [2, 3, true, true, { floor: 2e6, shorter: true }]);
  assert.equal(link.at(5, 5), null);
  // Cut at as many as are read where the last is of the row's smallest size: there may be more of that size.
  got = { ...got, floor: 1e6 }; link.find(scene(pick)); assert.equal(said.at(-1)!.lit.more, true); got = { ...got, state: 'reading' }; link.find(scene(pick)); assert.equal(said.at(-1)!.lit.more, false);
  // Another row with none of its own: what was lit stays a moment, then the others come forward.
  got = { ...got, orders: [], floor: 1e6, more: false }; link.find(scene(rowPick(null, source({ key: 'none' }), { from: 10 * H, end: 20 * H, to: Infinity, whole: true }))); assert.equal(said.at(-1)!.lit.shown, 0);
  at.now += 140; const none = rowPick(null, source({ key: 'none' }), { from: 10 * H, end: 20 * H, to: Infinity, whole: true }); link.find(scene(none)); at.now += 200; link.find(scene(none)); assert.deepEqual([link.back, link.marks.length], [0, 0]);
});

test('what is held in another pane gives way from the first light to the last, and not between two rows', () => {
  const at = { now: 1_000 }, link = new FlowLink({ read: () => { throw new Error('a row is read elsewhere'); }, coin: () => 'BTC', redraw: () => undefined, again: () => undefined, told: () => undefined, still: () => false, now: () => at.now, clock: () => NOW });
  const reading: RowOrders = { orders: [], floor: Infinity, state: 'reading', more: true, wake: 100 }, full: RowOrders = { orders: [print(12 * H, 3e6)], floor: 1e6, state: 'ready', more: false, wake: Infinity };
  const row = (key: string): FlowPick => rowPick(null, source({ key }), { from: 10 * H, end: 20 * H, to: Infinity, whole: true }), one = row('one'), two = row('two'), bar: FlowPick = { ...one, row: undefined as never, ids: [A] };
  const seen = (pick: FlowPick | null, got: RowOrders, later = 0): boolean => { at.now += later; link.find({ pick, drawn: () => [], held: () => [], allows: () => true, rule: () => '', place: () => null, hidden: () => null, floor: () => 0, within: () => 0, row: () => got, placed: (_, list) => ({ marks: list.map(o => ({ x: 5, y: 5, r: 4, print: o })), of: list.length }) }); return link.row; };
  assert.deepEqual([seen(one, reading), seen(one, reading, 900), seen(one, full), seen(one, full, 500)], [false, false, true, true], 'not while the first is read');
  assert.deepEqual([seen(two, reading), seen(two, reading, 140), seen(two, reading, 2_000), seen(two, full)], [true, true, true, true], 'the next one is read, however long');
  assert.deepEqual([seen(null, full), seen(null, full, 100), seen(null, full, 50), link.marks.length, seen(null, full, 200), link.marks.length], [true, true, true, 1, false, 0], 'until the last mark has gone');
  // A row with none, or whose reading failed: the same. A bar pointed at next has the map to itself at once where it has marks, else once the row's are gone.
  seen(one, full); assert.deepEqual([seen(two, { ...full, orders: [] }), seen(two, { ...full, orders: [] }, 140), seen(two, { ...full, orders: [] }, 200)], [true, true, false]);
  seen(one, full); seen(two, reading); seen(two, reading, 140); seen(two, reading, 200); assert.equal(seen(two, { ...reading, state: 'failed' }, 10), false);
  seen(one, full); assert.deepEqual([seen(bar, full), seen(bar, full, 140), seen(bar, full, 200)], [true, true, false]);
});

// ---- the words ----------------------------------------------------------------------------------------------------------------------------------

test('the box says how many are lit, from which size up where some are missing, and how to see those', () => {
  const pick = rowPick(null, source(), { from: 10 * H, end: 20 * H, to: Infinity, whole: true }), lit = (over: Partial<FlowLit> = {}, row = { floor: 1e6, shorter: false }): FlowLit => ({ shown: 0, of: 0, more: row.floor > 1e6, away: false, hidden: null, state: 'ready', row, ...over });
  const words = (l: FlowLit | null, p: FlowPick | null = pick, follows = true): string[] => rowNote({ pick: p, lit: l, follows }).map(line => `${line.label ?? ''}${line.text}`);
  assert.deepEqual(words(null), ['Reading its orders…']); assert.deepEqual(words(lit({ state: 'reading', more: true })), ['Reading its orders…']);
  assert.deepEqual(words(lit({ state: 'failed', more: true })), ['Its orders could not be read: asked again in a few seconds.']);
  assert.deepEqual(words(lit({ shown: 1, of: 1 })), ['1 order lit on the chart']); assert.deepEqual(words(lit({ shown: 4_822, of: 4_822 })), ['4,822 orders lit on the chart'], 'all of them: no size is named');
  assert.deepEqual(words(lit({ shown: 10, of: 12, away: true })), ['10 of 12 orders lit on the chart', 'The others are above or below the chart.']);
  const cut = { floor: 1_296_603.1, shorter: true };
  assert.deepEqual(words(lit({ shown: 5_000, of: 5_000 }, cut)), ['5,000 orders from $1.3M up lit on the chart', 'Over a stretch this long only these could be read: zoom in to see the smaller ones.']);
  assert.match(words(lit({ shown: 5_000, of: 5_000 }, cut), pick, false)[1]!, /choose a shorter span/);
  assert.deepEqual(words(lit({ shown: 5, of: 5 }, { ...cut, shorter: false })), ['5 orders from $1.3M up lit on the chart', 'Smaller ones are not recorded one by one here.'], 'a shorter stretch holds no more of them');
  assert.deepEqual(words(lit({ shown: 900, of: 900, state: 'reading' }, cut)), ['900 orders from $1.3M up lit on the chart', 'Reading the smaller ones…']);
  assert.deepEqual(words(lit({ shown: 50, of: 50, state: 'reading' })), ['50 orders lit on the chart', 'Reading its orders…'], 'those of five minutes ago, while the newest are read');
  for (const shorter of [true, false]) assert.deepEqual(words(lit({ shown: 900, of: 900, state: 'failed' }, { ...cut, shorter })), ['900 orders from $1.3M up lit on the chart', 'The others could not be read: asked again in a few seconds.']);
  assert.deepEqual(words(lit({}, { floor: 8e6, shorter: false })), ['Orders under $8M are not recorded one by one, so none light up on the chart.'], 'nothing is gained by zooming in'); assert.deepEqual(words(lit({}, { floor: 2e6, shorter: false })), ['There were no orders from $2M up.', 'Smaller ones are not recorded one by one here.']);
  assert.match(words(lit({}, { floor: 8e6, shorter: true }))[0]!, /^None lit: over a stretch this long only larger orders could be read\. Zoom in/); assert.match(words(lit({}, { floor: 8e6, shorter: true }), pick, false)[0]!, /Choose a shorter span/);
  assert.deepEqual(words(lit({}, { floor: 2e6, shorter: true })), ['There were no orders from $2M up.', 'Over a stretch this long only these could be read: zoom in to see the smaller ones.'], 'those from there up were read, and there were none');
  assert.deepEqual(words(lit()), ['There were no orders of this size.']); assert.deepEqual(words(lit({ of: 3, away: true })), ['None lit: its orders are above or below the chart.']);
  assert.deepEqual(words(lit({ of: 3, away: true, more: true, row: { floor: 2e6, shorter: true } })), ['None lit: its orders from $2M up are above or below the chart.', 'Over a stretch this long only these could be read: zoom in to see the smaller ones.']);
  assert.deepEqual(words(null, null), ['The chart shows none of this window.']);
  assert.deepEqual(words(null, rowPick(null, source({ min: 0, max: 25_000, orders: false }), { from: 1, end: 2, to: 2, whole: true })), ['Orders under $25K are not recorded one by one, so none light up on the chart.']);
  // A venue's row is of every size: what is lit of it begins where the recording does.
  const venue = rowPick(null, source({ key: 'venue|BTC', min: 25_000, max: Infinity }), { from: 10 * H, end: 20 * H, to: Infinity, whole: true });
  assert.deepEqual(words(lit({ shown: 7, of: 7, more: false }, { floor: 25_000, shorter: false }), venue), ['7 orders from $25K up lit on the chart', 'Smaller ones are not recorded one by one.']);
  assert.deepEqual(words(lit({ more: false }, { floor: 25_000, shorter: false }), venue), ['There were no orders from $25K up.']);
  assert.deepEqual(words(lit({ of: 7, away: true, more: false }, { floor: 25_000, shorter: false }), venue), ['None lit: its orders from $25K up are above or below the chart.', 'Smaller ones are not recorded one by one.']);
  // A stretch shorter than the window the figures are of is named.
  const part = rowPick(null, source(), { from: 10 * H, end: 20 * H, to: 20 * H, whole: false }), last = rowNote({ pick: part, lit: lit({ shown: 2, of: 2 }), follows: true }).at(-1)!;
  assert.equal(last.label, 'Stretch lit'); assert.match(last.text, / – /);
});

test('an answer that says from which size it is whole is taken at its word', () => {
  const rows = wholeOnlyFrom([print(1, 300_000), print(2, 150_000, B), print(3, 120_000)], 140_000), only: PrintsOnly = { max: 5e5, ids: [A] };
  const got = printsOfAll(rows, 100_000, only); assert.deepEqual([got.prints.map(p => p.usd), got.floor, got.final], [[300_000], 140_000, false]);
  assert.deepEqual([printsOfAll([print(1, 300_000)], 100_000, only).floor, printsOfAll([print(1, 300_000)], 100_000, only).final], [100_000, true]);
});
