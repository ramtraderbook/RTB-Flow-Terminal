/** Favourite traders (positions/trader/favourites.ts, favourite-source.ts): star geometry, open/closed split, storage parser, backup parser, undo, store, polling rules and position index. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  FAVOURITES_MAX, FAVOURITES_STORE, FAVOURITE_STAR_INNER, FAVOURITE_STAR_RADIUS, FavouriteRings, FavouriteStore,
  backupText, parseBackup, readFavourites, restoreFavourite, splitFavouriteStars, starCenter, starPoints,
  type FavouriteDot, type FavouriteStorage, type StorageChange, type StorageSource,
} from '../src/app/positions/trader/favourites.ts';
import {
  FAVOURITE_BUSY_MS, FAVOURITE_FAILED_MS, FAVOURITE_REFRESH_MS, FavouriteSource, favouritesActive,
} from '../src/app/positions/trader/favourite-source.ts';
import type { TraderAnswer } from '../src/app/positions/trader/model.ts';
import type { Asked } from '../src/app/positions/trader/source.ts';

const MAX_ASK_CALLS = 50;
const addr = (n: number): string => `0x${n.toString(16).padStart(40, '0')}`;
const mixed = (n: number): string => {
  const hex = n.toString(16).padStart(40, 'a');
  return `0x${[...hex].map((c, i) => i % 2 === 0 ? c.toUpperCase() : c).join('')}`;
};
const answerFor = (address: string, lives: [string, number][]): TraderAnswer => ({
  address, lives: lives.map(([day, id]) => ({ day, id })), total: lives.length, days: new Map(), more: [], unread: [],
});
const flush = async (): Promise<void> => { for (let i = 0; i < 6; i++) await Promise.resolve(); };
const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(r => { resolve = r; });
  return { promise, resolve };
};

/** Bounds a synchronous fake `ask` so a broken reuse/backoff rule fails the test instead of spinning in a microtask loop. */
function boundedAsk(fn: (address: string) => Promise<Asked>, limit = MAX_ASK_CALLS): {
  ask: (address: string) => Promise<Asked>;
  check: () => void;
} {
  let calls = 0;
  return {
    ask: address => {
      calls++;
      if (calls > limit) return new Promise<Asked>(() => {});
      return fn(address);
    },
    check: () => {
      assert.ok(calls <= limit, `ask called ${calls} times (limit ${limit}); runaway polling loop`);
    },
  };
}

function memoryStorage(initial?: Record<string, string>): FavouriteStorage & { data: Map<string, string>; writes: number } {
  const data = new Map(Object.entries(initial ?? {}));
  return {
    data,
    writes: 0,
    getItem(key: string): string | null { return data.get(key) ?? null; },
    setItem(key: string, value: string): void { this.writes++; data.set(key, value); },
  };
}

function eventBus(): StorageSource & { fire: (e: StorageChange) => void } {
  const listeners = new Set<(e: StorageChange) => void>();
  return {
    addEventListener(_type, fn) { listeners.add(fn); },
    removeEventListener(_type, fn) { listeners.delete(fn); },
    fire(e) { for (const fn of listeners) fn(e); },
  };
}

const near = (actual: number, expected: number, label: string, eps = 1e-9): void => {
  assert.ok(Math.abs(actual - expected) <= eps, `${label}: expected ${expected}, got ${actual}`);
};

test('starPoints returns 10 symmetric alternating vertices starting straight up', () => {
  assert.equal(FAVOURITE_STAR_RADIUS, 4.5);
  assert.equal(FAVOURITE_STAR_INNER, 0.45);
  const cx = 120.5, cy = 48.25, r = FAVOURITE_STAR_RADIUS;
  const pts = starPoints(cx, cy, r);
  assert.equal(pts.length, 10);

  // First point is straight up at outer radius; index 5 is straight down at inner radius.
  near(pts[0]![0], cx, 'top x');
  near(pts[0]![1], cy - r, 'top y');
  near(pts[5]![0], cx, 'bottom inner x');
  near(pts[5]![1], cy + r * FAVOURITE_STAR_INNER, 'bottom inner y');

  // Alternating outer and inner radii and uniform 36° clockwise angular steps from −90°.
  for (let i = 0; i < pts.length; i++) {
    const dx = pts[i]![0] - cx, dy = pts[i]![1] - cy;
    const expectedR = i % 2 === 0 ? r : r * FAVOURITE_STAR_INNER;
    near(Math.hypot(dx, dy), expectedR, `point ${i} radius`);
    let expectedAngle = -Math.PI / 2 + (i * Math.PI) / 5;
    if (expectedAngle > Math.PI) expectedAngle -= 2 * Math.PI;
    const actualAngle = Math.atan2(dy, dx);
    const diff = Math.abs(Math.atan2(Math.sin(actualAngle - expectedAngle), Math.cos(actualAngle - expectedAngle)));
    assert.ok(diff <= 1e-9, `point ${i} angle off by ${diff}`);
  }

  // Bilateral symmetry across the vertical axis x = cx: k mirrors 10 − k.
  for (let k = 1; k <= 4; k++) {
    const right = pts[k]!, left = pts[10 - k]!;
    assert.ok(right[0] > cx, `point ${k} should be right of centre`);
    near(right[0] - cx, -(left[0] - cx), `symmetry x (${k} vs ${10 - k})`);
    near(right[1], left[1], `symmetry y (${k} vs ${10 - k})`);
  }

  // Custom radius and inner ratio scale proportionally.
  const scaled = starPoints(0, 0, 10, 0.4);
  assert.equal(scaled.length, 10);
  near(Math.hypot(scaled[2]![0], scaled[2]![1]), 10, 'scaled outer');
  near(Math.hypot(scaled[1]![0], scaled[1]![1]), 4, 'scaled inner');
});

test('splitFavouriteStars splits open and closed positions from gone and places stars at upper-right rim', () => {
  assert.deepEqual(splitFavouriteStars([]), { open: [], closed: [] });

  const input: FavouriteDot[] = [
    { x: 100, y: 200, radius: 3, gone: false },
    { x: 150, y: 80, radius: 12, gone: true },
    { x: 220, y: 140, radius: 5 },
    { x: 300, y: 90, radius: 7, gone: 1 },
    { x: 340, y: 110, radius: 2, gone: 0 },
  ];
  const snapshot = input.map(p => ({ ...p }));
  const { open, closed } = splitFavouriteStars(input);

  // Input is not mutated.
  assert.deepEqual(input, snapshot);
  assert.equal(open.length, 3);
  assert.equal(closed.length, 2);

  // Open stars match indices 0, 2, 4 in order; closed stars match indices 1, 3 in order.
  const checkPlacement = (dot: FavouriteDot, center: { x: number; y: number }, label: string): void => {
    const dx = center.x - dot.x, dy = center.y - dot.y;
    assert.ok(dx > 0 && dy < 0, `${label}: star must be upper right of circle`);
    near(Math.atan2(dy, dx), -Math.PI / 4, `${label}: angle −45°`);
    near(Math.hypot(dx, dy), dot.radius + 1, `${label}: distance dotRadius + 1`);
    assert.deepEqual(center, starCenter(dot.x, dot.y, dot.radius));
  };

  checkPlacement(input[0]!, open[0]!, 'open[0] (false)');
  checkPlacement(input[2]!, open[1]!, 'open[1] (undefined)');
  checkPlacement(input[4]!, open[2]!, 'open[2] (0)');
  checkPlacement(input[1]!, closed[0]!, 'closed[0] (true)');
  checkPlacement(input[3]!, closed[1]!, 'closed[1] (1)');
});

test('favouritesActive requires drawn, BTC, and a non-empty pass', () => {
  assert.equal(favouritesActive(true, 'BTC', 'pass-1'), true);
  assert.equal(favouritesActive(false, 'BTC', 'pass-1'), false);
  assert.equal(favouritesActive(true, 'ETH', 'pass-1'), false);
  assert.equal(favouritesActive(true, 'btc', 'pass-1'), false);
  assert.equal(favouritesActive(true, 'BTC', null), false);
  assert.equal(favouritesActive(true, 'BTC', ''), false);
});

test('readFavourites rejects garbage and wrong versions, validates entries, lowercases, deduplicates and caps at 30', () => {
  for (const raw of [null, '', 'not json', '[]', '{}', 'null', '42',
    JSON.stringify({ v: 2, list: [{ address: addr(1), added: 10 }] }),
    JSON.stringify({ v: 1, list: 'not an array' })]) {
    assert.deepEqual(readFavourites(raw), [], String(raw));
  }
  const m1 = mixed(1);
  const parsed = readFavourites(JSON.stringify({
    v: 1,
    list: [
      null,
      'not an object',
      { address: '0x123', added: 1 },
      { address: `0x${'a'.repeat(39)}`, added: 2 },
      { address: `0x${'a'.repeat(41)}`, added: 3 },
      { address: `0x${'g'.repeat(40)}`, added: 4 },
      { address: addr(9), added: -1 },
      { address: addr(9), added: '100' },
      { address: m1, added: 100, note: 'future field ignored safely' },
      { address: m1.toLowerCase(), added: 200 }, // duplicate: first wins
      { address: addr(2), added: 0 },
    ],
  }));
  assert.deepEqual(parsed, [
    { address: m1.toLowerCase(), added: 100 },
    { address: addr(2), added: 0 },
  ]);

  // More than 30 valid entries: cut at FAVOURITES_MAX, after dropping bad and duplicate entries.
  const many = [
    { address: 'bad', added: 1 },
    { address: addr(1), added: 1 },
    { address: addr(1), added: 2 },
    ...Array.from({ length: 35 }, (_, i) => ({ address: addr(i + 1), added: i + 10 })),
  ];
  const capped = readFavourites(JSON.stringify({ v: 1, list: many }));
  assert.equal(capped.length, FAVOURITES_MAX);
  assert.equal(capped[0]!.address, addr(1));
  assert.equal(capped[0]!.added, 1);
  assert.equal(capped[FAVOURITES_MAX - 1]!.address, addr(FAVOURITES_MAX));
});

test('parseBackup extracts addresses from prose, lowercases, deduplicates, and ignores 39- and 41-hex strings', () => {
  const a1 = addr(1), a2 = addr(2), a3 = `0x${'ab'.repeat(20)}`;
  const short39 = `0x${'c'.repeat(39)}`;
  const long41 = `0x${'d'.repeat(41)}`;
  const text = [
    `Watch ${a3.toUpperCase()} (and ${short39})`,
    `Also ${long41}, plus https://example.com/${a1}?x=1`,
    `Duplicate ${a3} and mixed ${mixed(2)} and attached z${addr(4)} and ${addr(5)}g`,
    `Exact ${a2.toUpperCase().replace('0X', '0x')}.`,
  ].join('\n');
  assert.deepEqual(parseBackup(text), [a3, a1, mixed(2).toLowerCase(), a2]);
  assert.deepEqual(parseBackup('nothing here 0x1234'), []);
  assert.equal(backupText([{ address: a1 }, { address: a2 }]), `${a1}\n${a2}`);
  assert.deepEqual(parseBackup(backupText([{ address: a1 }, { address: a2 }])), [a1, a2]);
});

test('restoreFavourite restores a removed entry at its old added timestamp and respects uniqueness, validity and max cap', () => {
  const base = [{ address: addr(1), added: 100 }, { address: addr(3), added: 300 }];
  const restored = restoreFavourite(base, { address: mixed(2), added: 200 });
  assert.deepEqual(restored, [
    { address: addr(1), added: 100 },
    { address: mixed(2).toLowerCase(), added: 200 },
    { address: addr(3), added: 300 },
  ]);
  // Input array is not mutated.
  assert.equal(base.length, 2);

  // Earliest and latest timestamps place cleanly.
  assert.deepEqual(restoreFavourite(base, { address: addr(4), added: 50 })[0], { address: addr(4), added: 50 });
  assert.deepEqual(restoreFavourite(base, { address: addr(5), added: 500 })[2], { address: addr(5), added: 500 });

  // Duplicate, invalid address, invalid timestamp, and full list are no-ops.
  assert.deepEqual(restoreFavourite(base, { address: addr(1).toUpperCase(), added: 999 }), base);
  assert.deepEqual(restoreFavourite(base, { address: '0xbad', added: 200 }), base);
  assert.deepEqual(restoreFavourite(base, { address: addr(6), added: -1 }), base);
  assert.deepEqual(restoreFavourite(base, { address: addr(6), added: Number.NaN }), base);
  const full = Array.from({ length: FAVOURITES_MAX }, (_, i) => ({ address: addr(i + 1), added: i * 10 }));
  assert.equal(restoreFavourite(full, { address: addr(99), added: 5 }).length, FAVOURITES_MAX);
});

test('FavouriteStore handles add, remove, restore, full cap, addMany, throwing storage and cross-tab storage events', () => {
  let clock = 1_000;
  const storage = memoryStorage();
  const bus = eventBus();
  const store = new FavouriteStore(storage, () => clock, bus);
  let changes = 0;
  store.onChange(() => { changes++; });

  // Constructing an empty store writes nothing.
  assert.equal(storage.writes, 0);
  assert.equal(store.add('0xbad'), false);
  assert.equal(storage.writes, 0);
  assert.equal(changes, 0);

  // Add, mixed-case duplicate check, remove, restore at old added.
  assert.equal(store.add(mixed(1)), true);
  assert.equal(store.has(mixed(1).toLowerCase()), true);
  assert.equal(store.has(mixed(1)), true);
  assert.equal(storage.writes, 1);
  assert.equal(changes, 1);
  assert.equal(store.add(mixed(1).toLowerCase()), false);
  assert.equal(storage.writes, 1);
  assert.equal(changes, 1);
  assert.equal(store.remove(addr(999)), false);
  const removed = store.list[0]!;
  assert.equal(store.remove(mixed(1)), true);
  assert.equal(store.list.length, 0);
  assert.equal(storage.writes, 2);
  assert.equal(changes, 2);
  clock = 9_999;
  assert.equal(store.restore(removed), true);
  assert.deepEqual(store.list, [{ address: mixed(1).toLowerCase(), added: 1_000 }]);
  assert.equal(store.restore(removed), false);
  assert.equal(store.remove(mixed(1)), true);
  assert.equal(storage.writes, 4);
  assert.equal(changes, 4);

  // Fill to 28 via addMany, then test max cap on addMany, add and restore.
  clock = 2_000;
  const first28 = Array.from({ length: 28 }, (_, i) => addr(i + 1));
  assert.equal(store.addMany(first28), 28);
  assert.equal(storage.writes, 5);
  assert.equal(changes, 5);
  assert.equal(store.addMany([addr(1), 'bad', addr(29), addr(30), addr(31), addr(32)]), 2);
  assert.equal(store.list.length, FAVOURITES_MAX);
  assert.equal(store.full, true);
  assert.equal(store.add(addr(31)), false);
  assert.equal(store.restore({ address: addr(31), added: 500 }), false);
  assert.equal(storage.writes, 6);
  assert.equal(changes, 6);

  // Storage event from another tab updates the store without writing back to localStorage.
  const fromOtherTab = JSON.stringify({ v: 1, list: [{ address: addr(50), added: 9_000 }] });
  bus.fire({ key: 'lmf.other', newValue: fromOtherTab, storageArea: storage });
  assert.equal(store.list.length, FAVOURITES_MAX);
  bus.fire({ key: FAVOURITES_STORE, newValue: fromOtherTab, storageArea: storage });
  assert.deepEqual(store.list, [{ address: addr(50), added: 9_000 }]);
  assert.equal(storage.writes, 6);
  assert.equal(changes, 7);
  // Same payload again is ignored.
  bus.fire({ key: FAVOURITES_STORE, newValue: fromOtherTab, storageArea: storage });
  assert.equal(changes, 7);
  // Clearing storage in another tab empties the list.
  bus.fire({ key: null, newValue: null, storageArea: storage });
  assert.deepEqual(store.list, []);
  assert.equal(changes, 8);
  store.destroy();

  // Memory-only fallback when storage throws (private mode).
  const broken: FavouriteStorage = {
    getItem() { throw new Error('denied'); },
    setItem() { throw new Error('denied'); },
  };
  const mem = new FavouriteStore(broken, () => 500, null);
  assert.equal(mem.add(addr(7)), true);
  assert.equal(mem.has(addr(7)), true);
  assert.equal(mem.addMany([addr(8), addr(9)]), 2);
  assert.equal(mem.remove(addr(7)), true);
  assert.equal(mem.list.length, 2);
});

test('FavouriteSource enforces 30-minute reuse', async () => {
  let now = 10_000;
  const store = new FavouriteStore(null, () => now, null);
  const a1 = addr(1);
  store.add(a1);
  let calls = 0;
  const bounded = boundedAsk(async address => { calls++; return answerFor(address, [['2026-01-05', calls]]); });
  const src = new FavouriteSource({ store, now: () => now, ask: bounded.ask });

  src.sync(true);
  await flush();
  bounded.check();
  assert.equal(calls, 1);
  assert.equal(src.answer(a1)?.total, 1);

  now += FAVOURITE_REFRESH_MS - 1;
  src.sync(true);
  await flush();
  bounded.check();
  assert.equal(calls, 1);

  now += 1;
  src.sync(true);
  await flush();
  bounded.check();
  assert.equal(calls, 2);
  assert.equal(src.rings.byDay.get('2026-01-05')?.has(2), true);
  src.destroy();
});

test('FavouriteSource keeps at most 2 requests in flight', async () => {
  const store = new FavouriteStore(null, () => 0, null);
  const addrs = [addr(1), addr(2), addr(3), addr(4), addr(5)];
  store.addMany(addrs);
  let inFlight = 0, maxInFlight = 0;
  const pending = new Map<string, ReturnType<typeof deferred<Asked>>>();
  const askedOrder: string[] = [];
  const bounded = boundedAsk(address => {
    askedOrder.push(address);
    inFlight++;
    maxInFlight = Math.max(maxInFlight, inFlight);
    const d = deferred<Asked>();
    pending.set(address, d);
    return d.promise.then(res => { inFlight--; return res; });
  });
  const src = new FavouriteSource({ store, now: () => 0, ask: bounded.ask });

  src.sync(true);
  assert.equal(inFlight, 2);
  assert.deepEqual(askedOrder, [addr(1), addr(2)]);
  // Calling sync again while 2 are in flight does not start a 3rd.
  src.sync(true);
  assert.equal(inFlight, 2);
  assert.equal(askedOrder.length, 2);

  for (let i = 0; i < addrs.length; i++) {
    const a = addrs[i]!;
    pending.get(a)!.resolve(answerFor(a, [['2026-01-05', i + 1]]));
    await flush();
    assert.ok(inFlight <= 2);
  }
  bounded.check();
  assert.equal(inFlight, 0);
  assert.equal(maxInFlight, 2);
  assert.equal(askedOrder.length, 5);
  assert.equal(src.answers.size, 5);
  src.destroy();
});

test('FavouriteSource retries busy after 60 s and failed after 5 min', async () => {
  let now = 0;
  const store = new FavouriteStore(null, () => now, null);
  const a1 = addr(1), a2 = addr(2);
  store.addMany([a1, a2]);
  const counts = new Map<string, number>();
  let mode: 'err' | 'ok' = 'err';
  const bounded = boundedAsk(async address => {
    counts.set(address, (counts.get(address) ?? 0) + 1);
    if (mode === 'ok') return answerFor(address, [['2026-01-05', 1]]);
    return address === a1 ? 'busy' : 'failed';
  });
  const src = new FavouriteSource({ store, now: () => now, ask: bounded.ask });

  src.sync(true);
  await flush();
  bounded.check();
  assert.equal(counts.get(a1), 1);
  assert.equal(counts.get(a2), 1);

  mode = 'ok';
  now = FAVOURITE_BUSY_MS - 1;
  src.sync(true);
  await flush();
  bounded.check();
  assert.equal(counts.get(a1), 1);
  assert.equal(counts.get(a2), 1);

  now = FAVOURITE_BUSY_MS;
  src.sync(true);
  await flush();
  bounded.check();
  assert.equal(counts.get(a1), 2);
  assert.equal(counts.get(a2), 1);

  now = FAVOURITE_FAILED_MS - 1;
  src.sync(true);
  await flush();
  bounded.check();
  assert.equal(counts.get(a2), 1);

  now = FAVOURITE_FAILED_MS;
  src.sync(true);
  await flush();
  bounded.check();
  assert.equal(counts.get(a2), 2);
  assert.equal(src.answers.size, 2);
  src.destroy();
});

test('FavouriteSource stops asking everything on refused until the pass changes', async () => {
  let now = 0;
  let currentPass: string | null = 'pass-1';
  const store = new FavouriteStore(null, () => now, null);
  store.addMany([addr(1), addr(2), addr(3)]);
  const asked: string[] = [];
  const bounded = boundedAsk(async address => {
    asked.push(address);
    return currentPass === 'pass-1' ? 'refused' : answerFor(address, [['2026-01-05', 1]]);
  });
  const src = new FavouriteSource({
    store,
    now: () => now,
    pass: () => currentPass,
    ask: bounded.ask,
  });

  src.sync(true);
  await flush();
  bounded.check();
  // First two were started in parallel and refused; the 3rd was never asked.
  assert.deepEqual(asked, [addr(1), addr(2)]);
  assert.equal(src.refused, true);

  now += 2 * FAVOURITE_REFRESH_MS;
  src.sync(true);
  await flush();
  bounded.check();
  assert.equal(asked.length, 2);

  // Toggling active off and back on with the same pass does not clear refusal.
  src.sync(false);
  src.sync(true);
  await flush();
  bounded.check();
  assert.equal(asked.length, 2);
  assert.equal(src.refused, true);

  // A new pass resumes asking.
  currentPass = 'pass-2';
  src.sync(true);
  await flush();
  bounded.check();
  assert.equal(src.refused, false);
  assert.equal(src.answers.size, 3);
  src.destroy();
});

test('FavouriteSource drops a removed favourite\'s answer, both stored and in flight', async () => {
  const store = new FavouriteStore(null, () => 0, null);
  const a1 = addr(1), a2 = addr(2);
  store.addMany([a1, a2]);
  const gates = new Map<string, ReturnType<typeof deferred<Asked>>>();
  const bounded = boundedAsk(address => { const d = deferred<Asked>(); gates.set(address, d); return d.promise; });
  const src = new FavouriteSource({ store, now: () => 0, ask: bounded.ask });
  let ringChanges = 0;
  src.onChange(() => { ringChanges++; });

  src.sync(true);
  gates.get(a1)!.resolve(answerFor(a1, [['2026-01-05', 10]]));
  await flush();
  bounded.check();
  assert.equal(src.answer(a1)?.total, 1);
  assert.equal(src.rings.byDay.get('2026-01-05')?.has(10), true);
  assert.equal(ringChanges, 1);

  // Removing a settled favourite drops its answer and updates rings immediately.
  store.remove(a1);
  assert.equal(src.answer(a1), null);
  assert.equal(src.rings.byDay.size, 0);
  assert.equal(ringChanges, 2);

  // Removing an in-flight favourite ignores its answer when it eventually arrives.
  store.remove(a2);
  gates.get(a2)!.resolve(answerFor(a2, [['2026-01-05', 20]]));
  await flush();
  bounded.check();
  assert.equal(src.answer(a2), null);
  assert.equal(src.rings.byDay.size, 0);
  assert.equal(ringChanges, 2);
  src.destroy();
});

test('FavouriteSource asks nothing while active is false and keeps existing answers', async () => {
  let now = 0;
  const store = new FavouriteStore(null, () => now, null);
  store.add(addr(1));
  let calls = 0;
  const bounded = boundedAsk(async address => { calls++; return answerFor(address, [['2026-01-05', calls]]); });
  const src = new FavouriteSource({ store, now: () => now, ask: bounded.ask });

  src.sync(false);
  store.add(addr(2));
  await flush();
  bounded.check();
  assert.equal(calls, 0);

  src.sync(true);
  await flush();
  bounded.check();
  assert.equal(calls, 2);
  assert.equal(src.answers.size, 2);

  // Going inactive keeps answers and asks nothing even after 30 min or adding another favourite.
  src.sync(false);
  assert.equal(src.answers.size, 2);
  assert.equal(src.rings.byDay.get('2026-01-05')?.size, 2);
  now += 2 * FAVOURITE_REFRESH_MS;
  store.add(addr(3));
  src.sync(false);
  await flush();
  bounded.check();
  assert.equal(calls, 2);
  src.destroy();
});

test('FavouriteRings merges byDay across answers and advances key only when the index changes', () => {
  const a1 = addr(1), a2 = addr(2);
  const ans1 = answerFor(a1, [['2026-01-05', 1], ['2026-01-06', 3]]);
  const ans2 = answerFor(a2, [['2026-01-05', 2], ['2026-01-07', 4]]);
  const rings = new FavouriteRings();
  const k0 = rings.key;

  assert.equal(rings.set(new Map([[a1, ans1], [a2, ans2]])), true);
  const k1 = rings.key;
  assert.notEqual(k1, k0);
  assert.deepEqual([...rings.byDay.get('2026-01-05')!].sort((x, y) => x - y), [1, 2]);
  assert.deepEqual([...rings.byDay.get('2026-01-06')!], [3]);
  assert.deepEqual([...rings.byDay.get('2026-01-07')!], [4]);

  // Setting the exact same answers (or fresh objects with identical lives) does not change key.
  assert.equal(rings.set(new Map([[a1, ans1], [a2, ans2]])), false);
  assert.equal(rings.key, k1);
  assert.equal(rings.set(new Map([
    [a1, answerFor(a1, [['2026-01-05', 1], ['2026-01-06', 3]])],
    [a2, answerFor(a2, [['2026-01-05', 2], ['2026-01-07', 4]])],
  ])), false);
  assert.equal(rings.key, k1);

  // Changing an answer advances key.
  assert.equal(rings.set(new Map([[a1, ans1], [a2, answerFor(a2, [['2026-01-05', 2], ['2026-01-07', 5]])]])), true);
  assert.notEqual(rings.key, k1);
  assert.deepEqual([...rings.byDay.get('2026-01-07')!], [5]);
});
// END OF FILE tests/app-favourites.test.mts

test('a change to the favourites sets the card\'s Favourite button in place and never rebuilds the card', async () => {
  // Rebuilt, the card lost the keyboard's place on the button and closed the record row and its Why ≈? that were open (click-through, 2026-12-19).
  const { readFile } = await import('node:fs/promises');
  const source = await readFile(new URL('../../../src/app/positions/trader/card.ts', import.meta.url), 'utf8');
  const listen = source.split('\n').find(line => line.includes('favourites?.onChange('));
  assert.ok(listen, 'the card listens to the favourites');
  assert.match(listen, /#syncStar\(\)/);
  assert.doesNotMatch(listen, /#render\(\)/);
  const sync = source.slice(source.indexOf("#syncStar(): void {"), source.indexOf("#render(): void {"));
  assert.match(sync, /aria-pressed/);
  assert.match(sync, /disabled = full/);
  // Set once the button is in the card: it skips a button that is not (a card rebuilt since), so set before, a new card's button had no state.
  const fill = source.slice(source.indexOf("this.#star = { button: star, address };"));
  assert.ok(fill.indexOf("tools.append(star);") < fill.indexOf("this.#syncStar();"), 'the button is placed before it is set');
});
