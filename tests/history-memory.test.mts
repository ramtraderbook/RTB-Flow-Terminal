import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { HOUR_MS, decodeHour, heldOf, hourWork, importHistory, tradesCut, within, type HistoryLatest } from '../src/app/browser/history-import.ts';
import { HISTORY_WORK, historyWork, memoryClass, tabletLike } from '../src/app/history-window.ts';
import { openRecordings } from '../src/app/browser/idb.ts';
import { printsFile } from './fixtures/hour-file.mts';

/**
 * What a phone or a tablet holds of the recorded history and of its own recordings (app/history-window.ts `HISTORY_WORK`): an iPhone's
 * Safari ended the page as it read three hours of 2026-12-03, a fall of 12 % that put six times the usual footprint rows and large trades in
 * every hour. Its hours are weighed before they are read, read one at a time, newest first, and what it reads back of its own recordings
 * counts against the same share; the hour that would pass the share keeps its newest minutes that fit, the newest hour too, and every older
 * hour is taken without its footprint minutes and large trades, so its map stays whole.
 */

const MIN = 60_000, HOUR = HOUR_MS;
const fixture = (name: string): ArrayBuffer => { const b = fs.readFileSync(path.join(process.cwd(), 'tests', 'fixtures', name)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer; };

test('the classes: a phone in the hand, a tablet, a desktop; each a share, a desktop none', () => {
  assert.equal(memoryClass(true, true), 'phone');
  assert.equal(memoryClass(false, true), 'tablet');
  assert.equal(memoryClass(false, false), 'desktop');
  const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Safari/605.1.15';
  const windows = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36';
  assert.equal(tabletLike(true, 5, windows), true, 'a finger for a pointer');
  assert.equal(tabletLike(false, 5, mac), true, 'an iPad that says it is a Mac, its keyboard\'s trackpad making its pointer fine');
  assert.equal(tabletLike(false, 0, mac), false, 'a Mac has no touch points');
  assert.equal(tabletLike(false, 10, windows), false, 'a computer with a touch screen and a trackpad keeps a computer\'s memory');
  assert.ok(HISTORY_WORK.phone < HISTORY_WORK.tablet && HISTORY_WORK.tablet < Infinity);
  assert.equal(historyWork('phone'), HISTORY_WORK.phone);
  assert.equal(historyWork('desktop'), Infinity);
  for (const junk of [undefined, null, 'watch', 3]) assert.equal(historyWork(junk), Infinity, 'an unknown class reads as a desktop');
});

test('an hour file\'s work is its footprint rows and large trades, counted from the records\' headers as decoding them would', () => {
  for (const name of ['history-hour.bin', 'history-hour-trades.bin', 'history-hour-footprint-f32.bin']) {
    const buffer = fixture(name), file = decodeHour(buffer);
    assert.ok(file, name);
    const rows = file.rows.footprint.reduce((sum, row) => sum + row.bins.length, 0);
    assert.equal(hourWork(buffer), rows + file.rows.prints.length, name);
  }
  assert.equal(hourWork(new ArrayBuffer(8)), 0, 'not a file');
  const cut = fixture('history-hour-trades.bin');
  assert.ok(hourWork(cut.slice(0, 200)) <= hourWork(cut), 'a record cut short ends the count');
});

test('an hour taken light keeps its books and its cheap records, without its footprint minutes, large trades and trade coverage', () => {
  for (const name of ['history-hour.bin', 'history-hour-trades.bin', 'history-hour-footprint-f32.bin']) {
    const whole = decodeHour(fixture(name)), light = decodeHour(fixture(name), Infinity);
    assert.ok(whole && light, name);
    assert.equal(light.columns.length, whole.columns.length, `${name}: every book minute`);
    for (const kind of ['flow', 'liquidations', 'oi', 'absorption', 'absorptionMinutes'] as const) assert.equal(light.rows[kind].length, whole.rows[kind].length, `${name}: ${kind}`);
    assert.deepEqual([light.rows.prints.length, light.rows.footprint.length, light.rows.coverage.length], [0, 0, 0], `${name}: no trades, no footprint, no stretch saying they are held`);
  }
  const trades = decodeHour(fixture('history-hour-trades.bin'))!;
  assert.ok(trades.rows.prints.length > 0 && trades.rows.coverage.length > 0, 'the fixture holds what light leaves out');
});

/** The footprint minutes and large trades of decoded rows, as work a minute (`hourWork`'s count). */
function workByMinute(rows: { footprint: { t: number; bins: unknown[] }[]; prints: { t: number }[] }): Map<number, number> {
  const out = new Map<number, number>(), add = (t: number, n: number): void => { const m = Math.floor(t / MIN) * MIN; out.set(m, (out.get(m) ?? 0) + n); };
  for (const row of rows.footprint) add(row.t, row.bins.length);
  for (const row of rows.prints) add(row.t, 1);
  return out;
}

test('an hour cut at a minute keeps what the whole hour keeps from that minute on, the footprint minutes\' lists of large trades included', () => {
  let cuts = 0, listsAfterCut = 0, stretchesCut = 0;
  // The service's own files, and one of ten trades a minute under a stretch of coverage over the whole hour.
  const files: [string, () => ArrayBuffer][] = [...['history-hour.bin', 'history-hour-trades.bin', 'history-hour-footprint-f32.bin'].map(n => [n, () => fixture(n)] as [string, () => ArrayBuffer]),
    ['ten trades a minute', () => printsFile(1_793_584_800_000, 600, 6_000)]];
  for (const [name, file] of files) {
    const whole = decodeHour(file())!;
    // Every minute of the hour, and its end.
    for (let k = 0; k <= 60; k++) {
      const minute = whole.hour + k * MIN, cut = decodeHour(file(), minute)!;
      assert.deepEqual(cut.rows.footprint, whole.rows.footprint.filter(r => r.t >= minute), `${name} from ${k}: footprint minutes`);
      assert.deepEqual(cut.rows.prints, whole.rows.prints.filter(r => r.t >= minute), `${name} from ${k}: large trades`);
      assert.deepEqual(cut.rows.coverage, within(whole.rows, minute, Infinity).coverage, `${name} from ${k}: stretches cut as within cuts them`);
      for (const kind of ['flow', 'liquidations', 'oi', 'absorption', 'absorptionMinutes'] as const) assert.deepEqual(cut.rows[kind], whole.rows[kind], `${name}: ${kind} whole`);
      assert.deepEqual(cut.columns, whole.columns, `${name}: every book minute`);
      cuts++;
      if (cut.rows.footprint.length < whole.rows.footprint.length && cut.rows.footprint.some(r => r.stats?.big !== undefined)) listsAfterCut++;
      if (cut.rows.coverage.some(r => r.from === minute && whole.rows.coverage.some(w => w.from < minute))) stretchesCut++;
    }
  }
  assert.equal(cuts, 244);
  assert.ok(listsAfterCut > 0, 'a minute kept after a cut still takes its list of large trades from the trades of its own file');
  assert.ok(stretchesCut > 0, 'and a stretch that began before a cut starts at it');
});

test('the newest minutes that fit: weighed from the records\' headers over what the import keeps of the hour, from the newest back', () => {
  for (const name of ['history-hour.bin', 'history-hour-trades.bin', 'history-hour-footprint-f32.bin']) {
    const buffer = fixture(name), byMinute = workByMinute(decodeHour(buffer)!.rows), minutes = [...byMinute.keys()].sort((a, b) => b - a);
    const total = [...byMinute.values()].reduce((a, b) => a + b, 0);
    assert.deepEqual(tradesCut(buffer, -Infinity, Infinity, total), { from: -Infinity, work: total }, `${name}: the whole hour fits`);
    assert.deepEqual(tradesCut(buffer, -Infinity, Infinity, byMinute.get(minutes[0]!)! - 1), { from: Infinity, work: 0 }, `${name}: not even its newest minute`);
    let newest = 0;
    for (const [i, minute] of minutes.entries()) {
      newest += byMinute.get(minute)!;
      if (i === minutes.length - 1) break;
      // Room for the newest i + 1 minutes and a little of the next: exactly those.
      assert.deepEqual(tradesCut(buffer, -Infinity, Infinity, newest + byMinute.get(minutes[i + 1]!)! - 1), { from: minute, work: newest }, `${name}: the newest ${i + 1} minutes`);
    }
    // Only what the import keeps is weighed: the minutes before `since` and from `before` on are not the hour's to spend.
    if (minutes.length >= 3) {
      const before = minutes[0]!, since = minutes[minutes.length - 1]! + MIN;
      const kept = minutes.filter(m => m >= since && m < before).reduce((a, m) => a + byMinute.get(m)!, 0);
      assert.deepEqual(tradesCut(buffer, since, before, kept), { from: -Infinity, work: kept }, `${name}: [since, before) alone`);
    }
  }
});

/**
 * A stand-in for the service: `latest.json` names `hours` (the last the open one), each hour a file of `per` trades `gapMs` apart; what was
 * asked, and how many at once.
 */
function service(hours: number[], per: number, gapMs = 1_000) {
  const asked: number[] = [];
  let inFlight = 0, most = 0;
  const latest: HistoryLatest = { v: 1, coin: 'BTC', first: hours[0]!, last: hours[hours.length - 2] ?? null, open: hours[hours.length - 1]!, steps: {}, trades: ['binance:BTCUSDT'] };
  const fetcher = async (url: string) => {
    if (url.endsWith('/latest.json')) return { ok: true, status: 200, json: async () => latest as unknown, arrayBuffer: async () => new ArrayBuffer(0) };
    const hour = Number(url.slice(url.lastIndexOf('/') + 1, -4));
    asked.push(hour); inFlight++; most = Math.max(most, inFlight);
    await new Promise(resolve => setTimeout(resolve, 5));
    inFlight--;
    return { ok: true, status: 200, json: async () => null as unknown, arrayBuffer: async () => printsFile(hour, per, gapMs) };
  };
  return { fetcher, asked, most: () => most };
}

test('a bounded import reads one hour at a time, newest first: the hour that would pass its share keeps its newest minutes, every older one is light', async () => {
  const open = 1_793_584_800_000, hours = [open - 2 * HOUR, open - HOUR, open], now = open + 30 * MIN;
  // Ten trades a minute through each hour (a trade one unit of work), a liquidation and a stretch of coverage over it. The open hour's file
  // runs on past now, and only what the import keeps of it is weighed: its first 30 minutes, 300.
  const run = async (work: number) => {
    const s = service(hours, 600, 6_000), taken: [number, number, number][] = [], stretches: number[] = [];
    const done = await importHistory({ url: 'https://h.test/v1/btc', held: heldOf([]), add: c => c.length, addRows: rows => {
      taken.push([rows.prints.length, rows.liquidations.length, rows.coverage.length]); stretches.push(...rows.coverage.map(r => r.from)); return rows.prints.length;
    }, since: open - 2 * HOUR, now, work, fetcher: s.fetcher });
    return { done, taken, stretches, asked: s.asked, most: s.most() };
  };
  const bounded = await run(450);
  assert.deepEqual(bounded.asked, [open, open - HOUR, open - 2 * HOUR], 'newest first, every hour of the window');
  assert.equal(bounded.most, 1, 'one file at a time');
  assert.deepEqual(bounded.taken, [[300, 1, 1], [150, 1, 1], [0, 1, 0]], 'the open hour whole (300 of 450); the hour before its newest 15 minutes (150), the rest of the share; the oldest only its liquidation');
  assert.deepEqual(bounded.stretches, [open, open - HOUR + 45 * MIN], 'the stretch of the hour cut says it holds the trades from the cut on, and the light hour none');
  assert.equal(bounded.done.hours, 3);
  assert.equal(bounded.done.over, 2, 'two hours cut or light');
  const small = await run(55);
  assert.deepEqual(small.taken, [[50, 1, 1], [0, 1, 0], [0, 1, 0]], 'the newest hour too keeps only its newest minutes that fit: five of them, 25 to 30, never the whole hour past the share');
  assert.deepEqual(small.stretches, [open + 25 * MIN]);
  assert.equal(small.done.over, 3);
  const none = await run(5);
  assert.deepEqual(none.taken, [[0, 1, 0], [0, 1, 0], [0, 1, 0]], 'not even a minute fits (a page whose own recordings spent its share): every hour light');
  const whole = await run(Infinity);
  assert.deepEqual(whole.taken.map(t => t[0]).sort((a, b) => a - b), [300, 600, 600], 'unbounded: every hour whole');
  assert.ok(whole.most > 1, 'read side by side, as before');
  assert.equal(whole.done.over, 0);
});

// ---- Reading back a phone's own recordings ----------------------------------------------------------------------------------------------

/** A key range on the time index (IndexedDB's refuses an empty bound). */
class Range {
  constructor(readonly lower: number, readonly upper: number, readonly lowerOpen: boolean, readonly upperOpen: boolean) {}
  includes(t: number): boolean { return (this.lowerOpen ? t > this.lower : t >= this.lower) && (this.upperOpen ? t < this.upper : t <= this.upper); }
}
const keyRange = {
  bound: (lower: number, upper: number, lowerOpen = false, upperOpen = false): Range => {
    if (lower > upper || (lower === upper && (lowerOpen || upperOpen))) throw new DOMException('the range is empty', 'DataError');
    return new Range(lower, upper, lowerOpen, upperOpen);
  },
  lowerBound: (lower: number, open = false): Range => new Range(lower, Infinity, open, false),
  upperBound: (upper: number, open = false): Range => new Range(-Infinity, upper, false, open),
};
interface Row { t: number; [key: string]: unknown }
/** IndexedDB as the recordings read it: each request answered a task later; every request asked, in order. */
function standIn(rows: Record<string, Row[]>, asked: { store: string; lower: number; upper: number }[]) {
  const request = <T,>(result: () => T) => {
    const r: { result?: T; onsuccess: (() => void) | null; onerror: (() => void) | null } = { onsuccess: null, onerror: null };
    setTimeout(() => { r.result = result(); r.onsuccess?.(); }, 0);
    return r;
  };
  const db = {
    objectStoreNames: { contains: () => true }, onversionchange: null as unknown, onclose: null as unknown, close() {},
    transaction: () => ({ objectStore: (store: string) => ({ index: () => ({ getAll: (range: Range) => {
      asked.push({ store, lower: range.lower, upper: range.upper });
      return request(() => (rows[store] ?? []).filter(row => range.includes(row.t)).sort((a, b) => a.t - b.t));
    } }) }) }),
  };
  return { open: () => request(() => db) };
}
async function withStandIn<T>(rows: Record<string, Row[]>, run: (asked: { store: string; lower: number; upper: number }[]) => Promise<T>): Promise<T> {
  const asked: { store: string; lower: number; upper: number }[] = [];
  const realDb = (globalThis as { indexedDB?: unknown }).indexedDB, realRange = (globalThis as { IDBKeyRange?: unknown }).IDBKeyRange, info = console.info;
  Object.assign(globalThis, { indexedDB: standIn(rows, asked), IDBKeyRange: keyRange });
  console.info = () => {};
  try { return await run(asked); } finally { Object.assign(globalThis, { indexedDB: realDb, IDBKeyRange: realRange }); console.info = info; }
}

/** `Date.now()` held at `t` while `run` runs: the recordings judge their newest minutes by the clock. */
async function atTime<T>(t: number, run: () => Promise<T>): Promise<T> { const real = Date.now; Date.now = () => t; try { return await run(); } finally { Date.now = real; } }

/** One stored footprint minute of `rows` rows. */
const minute = (inst: string, t: number, rows: number): Row => ({ inst, t, step: 0.5, bins: Array.from({ length: rows }, (_, i) => [156_000 + i, 100, 50, 1, 1]), stats: null });
const print = (id: string, t: number, usd = 30_000): Row => ({ t, id, side: 'buy', price: 60_000, usd, k: `${id}|${t}|60000|${usd}` });
const column = (inst: string, t: number): Row => ({ inst, t, step: 10, n: 12, bins: Int32Array.of(1), bid: Float32Array.of(1), ask: Float32Array.of(0) });

test('a phone reads its own recordings back newest first, after setting aside the time since its newest minute, to the newest minutes that fit; its books from where its hours start', async () => {
  const hour = Date.UTC(2026, 11, 4, 10), now = hour + 40 * MIN, since = now - 24 * HOUR;
  // Hours of 150 work each (a minute of 100 rows and 50 trades, the trades to 38 minutes 45 seconds past the hour).
  const stored = (hours: number[]): Record<string, Row[]> => ({
    footprint: hours.map(h => minute('bybit:BTCUSDT', h + MIN, 100)),
    prints: hours.flatMap(h => Array.from({ length: 50 }, (_, i) => print('bybit:BTCUSDT', h + 2 * MIN + i * 45_000))),
    columns: hours.flatMap(h => [column('bybit:BTCUSDT', h + MIN), column('bybit:BTCUSDT', h + 30 * MIN)]),
    coverage: [{ inst: 'bybit:BTCUSDT', metric: 'trades', from: hours[0]!, to: hours.at(-1)! + 39 * MIN, kind: 'live', first: { id: 'a', t: hours[0]! }, t: hours.at(-1)! + 39 * MIN }],
  });
  const limit = { from: hour - 2 * HOUR, work: 200 };
  // Here a minute ago: a minute at 150 for 39 minutes is set aside (about 4), the newest hour fits (150), and the hour before keeps its newest
  // minutes that fit what is left (46 trades: 5 to 38 minutes past it; its footprint minute, at 1, would pass it).
  await atTime(now, () => withStandIn(stored([hour - 2 * HOUR, hour - HOUR, hour]), async asked => {
    const recordings = await openRecordings('test', since, () => false, {}, { since: now - 3 * HOUR, take: () => {} }, limit);
    assert.equal(recordings.readFrom, hour - HOUR + 5 * MIN, 'from the oldest minute that fit, and nothing older');
    assert.equal(recordings.work, 196);
    const fp = asked.filter(a => a.store === 'footprint');
    assert.deepEqual(fp.map(a => a.lower), [hour, hour - HOUR], 'newest first, an hour at a time, nothing older than the hour that passed the share');
    assert.equal(fp[0]!.upper, Infinity, 'the newest hour reaches on past now');
    assert.deepEqual([...recordings.footprint.load(since)].map(r => r.t), [hour + MIN], 'the footprint of the minutes read');
    assert.equal(recordings.prints.load(since, 20_000).length, 96, 'and their trades');
    const books = [...recordings.columns.load(since)].map(c => c.column.t);
    assert.equal(Math.min(...books), hour - 2 * HOUR + MIN, 'the map\'s minutes from the start of the hours read, whatever the share left of the trades');
    assert.equal(books.length, 6);
    const stretch = [...recordings.coverage.load(since)];
    assert.equal(stretch.length, 1);
    assert.equal(stretch[0]!.from, hour - HOUR + 5 * MIN, 'a stretch read back is cut where what was read back begins');
    assert.equal(stretch[0]!.first, undefined, 'its first trade is before it');
    const held = recordings.heldCoverage();
    assert.equal(held[0]!.from, hour - 2 * HOUR, 'what is held, for the history: the stretch whole');
  }));
  // Last here 80 minutes ago: the history's newest minutes come first, and its own trades give way to them.
  await atTime(now, () => withStandIn(stored([hour - 2 * HOUR, hour - HOUR]), async asked => {
    const recordings = await openRecordings('test', since, () => false, {}, undefined, limit);
    assert.equal(recordings.work, 0, 'nothing of its own trades: the time since its newest minute takes the share');
    assert.equal(recordings.readFrom, hour, 'from the end of its newest hour');
    assert.deepEqual(asked.filter(a => a.store === 'footprint').map(a => a.lower), [hour, hour - HOUR], 'an hour with nothing stored costs nothing and is passed');
    assert.equal([...recordings.footprint.load(since)].length, 0);
    assert.equal([...recordings.columns.load(since)].length, 4, 'its books still');
  }));
  // A short absence: the time since is set aside, and what is left of the share still holds the newest hour of its own.
  await atTime(hour + 50 * MIN, () => withStandIn(stored([hour - 2 * HOUR, hour - HOUR, hour]), async () => {
    const recordings = await openRecordings('test', since, () => false, {}, undefined, { from: hour - 2 * HOUR, work: 400 });
    // 11 minutes since its newest, at 150 for 39 minutes: about 42 set aside, 358 left: the newest hour (150) and the one before (300) fit,
    // and of the oldest its trades (50), not its footprint minute (100).
    assert.equal(recordings.work, 350);
    assert.equal(recordings.readFrom, hour - 2 * HOUR + 2 * MIN);
  }));
  // Back within ten minutes, as a phone the browser ended comes back within seconds: its newest hour alone passes the share, and it keeps the
  // newest minutes that fit, never the whole hour (until 2026-12-04 it read it whatever it cost, at every reload).
  await atTime(now, () => withStandIn(stored([hour - HOUR, hour]), async asked => {
    const recordings = await openRecordings('test', since, () => false, {}, undefined, { from: hour - 2 * HOUR, work: 100 });
    assert.equal(recordings.work, 50, 'its 50 trades (about 4 of the share set aside for the minute since), not its footprint minute of 100 rows');
    assert.equal(recordings.readFrom, hour + 2 * MIN);
    assert.deepEqual([...recordings.footprint.load(since)], []);
    assert.deepEqual(asked.filter(a => a.store === 'footprint').map(a => a.lower), [hour], 'and nothing older is read');
  }));
  await atTime(now, () => withStandIn(stored([hour - 2 * HOUR, hour - HOUR, hour]), async () => {
    const all = await openRecordings('test', since, () => false, {}, undefined, { from: hour - 2 * HOUR, work: Infinity });
    assert.equal(all.readFrom, hour - 2 * HOUR, 'every hour fit');
    assert.equal(all.work, 450);
    const desktop = await openRecordings('test', since, () => false);
    assert.equal(desktop.readFrom, since, 'a desktop reads its day');
    assert.equal(desktop.work, 0, 'and counts nothing');
    assert.equal([...desktop.footprint.load(since)].length, 3);
  }));
});

test('the footprint is handed to the recorder once and let go; the newest trades once, the store keeping every one', async () => {
  const now = Date.now(), hour = Math.floor(now / HOUR) * HOUR, since = now - 24 * HOUR;
  const rows: Record<string, Row[]> = {
    footprint: [minute('a:BTC', hour - HOUR, 3), minute('a:BTC', hour, 2)],
    prints: [print('a:BTC', hour - HOUR + 5), print('a:BTC', hour + 5), print('a:BTC', hour - HOUR + 1, 50_000)],
  };
  await withStandIn(rows, async () => {
    const recordings = await openRecordings('test', since, () => false);
    assert.deepEqual([...recordings.footprint.load(since)].map(r => r.t), [hour - HOUR, hour]);
    assert.deepEqual([...recordings.footprint.load(since)], [], 'handed over once: nothing is kept here after');
    assert.deepEqual(recordings.prints.load(since, 2).map(p => p.t), [hour - HOUR + 5, hour + 5], 'the newest, oldest first');
    assert.equal(recordings.prints.query!(since, now + HOUR, 0, 10).length, 3, 'every trade is still answered');
    assert.deepEqual([...recordings.prints.summed!(since, 40_000)].map(p => p.t), [hour - HOUR + 1]);
  });
});
