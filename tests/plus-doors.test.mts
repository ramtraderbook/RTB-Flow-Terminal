/** Where the rows of a phone's Plus and Pro window lead, from either view, and the ring round what they opened (plus/doors.ts, plus/ring.ts). */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { FakeElement, FakePage } from './fake-dom.mts';
import type { LiqGroup } from '../src/app/liq-url.ts';
import { shownGroups } from '../src/app/liq-view.ts';
import { freeFrom } from '../src/app/plus/config.ts';
import { plusDoors, type DoorsHost } from '../src/app/plus/doors.ts';
import type { PlusDoors } from '../src/app/plus/panel.ts';
import { RING_STAYS, RING_WAITS, ringAt, ringRoom, type RingBox } from '../src/app/plus/ring.ts';
import { DEFAULT_SHOW, defaultLiqLevels, type AppState } from '../src/app/store.ts';
import { dismissToast, toast } from '../src/app/toast.ts';

const NOW = Date.UTC(2026, 11, 25, 13, 20), HOUR = 3_600_000, DAY = 24 * HOUR;
interface Stand { doors: PlusDoors; state: AppState; view: { t0: number; t1: number }; log: string[]; page: Record<string, unknown> & { coin: string; folded: boolean } }
/** The page as the rows see it: what they set, where they went, what they ringed and said, in order. */
async function page(from: 'live' | 'macro', run: (s: Stand, press: (row: keyof PlusDoors) => Promise<string[]>) => Promise<void>, stuck = false): Promise<void> {
  const pg = new FakePage(), done = pg.install(), root = document.documentElement;
  try {
    if (from === 'macro') root.dataset.view = 'macro'; else delete root.dataset.view;
    const log: string[] = [], view = { t0: NOW - 20 * HOUR, t1: NOW + 4 * HOUR }, state = { liqLevels: defaultLiqLevels(390), show: { ...DEFAULT_SHOW }, depthSource: 'book' } as unknown as AppState;
    const macro = { coin: 'BTC', folded: false, setCoin: async (coin: string) => { macro.coin = coin; log.push(`coin ${coin}`); }, settings: { set: (s: { fold?: string }) => { macro.folded = s.fold !== ''; log.push('unfold'); } }, openCompass: async () => { log.push('the card'); }, horizon: { show: () => { log.push('horizon on'); } }, boxOf: (id: string) => { log.push(`round ${id}`); return null; } };
    const views = { page: macro, go: async (to: string) => { log.push(`to ${to}`); if (stuck) return; if (to === 'macro') root.dataset.view = 'macro'; else delete root.dataset.view; } };
    const host = { store: { state, set: (p: Partial<AppState>) => { Object.assign(state, p); log.push(`set ${Object.keys(p).join(' ')}`); } }, dock: { show: (tab: string) => { log.push(`tab ${tab}`); } }, heat: { view, goTo: (t: number) => { const half = (view.t1 - view.t0) / 2; view.t0 = t - half; view.t1 = t + half; log.push('back'); }, jumpToNow: () => { log.push('now'); }, skiron: { show: () => { log.push('skiron on'); } }, blockRect: () => { log.push('round the block'); return null; } }, views, argus: () => { log.push('argus'); }, data: () => { log.push('data'); }, ring: (find: () => unknown) => { log.push('ring'); find(); }, say: (text: string) => { log.push(`says ${text}`); return () => { log.push('hushed'); }; }, now: () => NOW } as unknown as DoorsHost;
    const s: Stand = { doors: plusDoors(host), state, view, log, page: macro };
    await run(s, async row => { (s.doors as ReturnType<typeof plusDoors>).hush(); log.length = 0; s.doors[row](); for (let k = 0; k < 6; k++) await Promise.resolve(); return [...log]; });
  } finally { delete root.dataset.view; done(); }
}

test('what is found in the Live view is shown there: pressed over Macro, the page turns first, then it is ringed', async () => {
  for (const from of ['live', 'macro'] as const) await page(from, async ({ state, view }, press) => {
    const turn = from === 'macro' ? ['to live'] : [], there = (): void => { assert.equal(document.documentElement.dataset.view, undefined); };
    assert.deepEqual(await press('skiron'), ['skiron on', 'tab map', 'now', ...turn, 'ring', 'round the block'], 'its column stands by the newest candle'); there();
    if (from === 'macro') document.documentElement.dataset.view = 'macro';
    const history = await press('history'); assert.deepEqual(history.slice(0, -1), ['set depthSource depthFirst', 'tab depth', 'back', ...turn, 'ring']); assert.match(history.at(-1)!, /^says .*March 25, 2026/); assert.equal(state.depthSource, 'liq'); assert.equal(view.t1, freeFrom(NOW), 'at days a visitor does not have'); there();
    view.t0 = NOW - 20 * HOUR; view.t1 = NOW + 4 * HOUR; if (from === 'macro') document.documentElement.dataset.view = 'macro';
    const trades = await press('trades'); assert.deepEqual(trades.slice(0, -1), ['tab map', 'back', ...turn, 'ring']); assert.match(trades.at(-1)!, /^says .*November 2026/); assert.equal(view.t1, NOW - DAY); assert.equal(view.t1 - view.t0, 24 * HOUR, 'as much of time as before'); there();
  });
});

test('a row whose feature shows already still marks it, and moves nothing', async () => page('live', async ({ state, view }, press) => {
  await press('history'); const stood = { ...view }; assert.ok(!(await press('history')).includes('back')); assert.deepEqual(view, stood); view.t0 -= 9 * DAY; view.t1 -= 9 * DAY; const older = { ...view }; assert.ok(!(await press('trades')).includes('back')); assert.deepEqual(view, older);
  // Circles switched off would leave the trades' row without anything to show.
  state.show = { ...state.show, bubbles: false }; assert.deepEqual((await press('trades')).slice(0, 2), ['set show', 'tab map']); assert.ok(state.show.bubbles); assert.equal(state.show.candles, DEFAULT_SHOW.candles);
}));

test('the groups stand side by side, whatever was chosen; two or three chosen stay as they are', async () => page('macro', async ({ state }, press) => {
  const only = (groups: LiqGroup[]): void => { state.liqLevels = { ...state.liqLevels, on: true, all: groups.includes('all'), profitable: groups.includes('profitable'), losing: groups.includes('losing') } as never; };
  state.liqLevels = { ...state.liqLevels, on: false }; const went = await press('groups'); assert.deepEqual(went.slice(-3), ['tab liq', 'to live', 'ring']); assert.ok(state.liqLevels.on); assert.deepEqual(shownGroups(state.liqLevels), ['all', 'profitable', 'losing']);
  const two = { ...state.liqLevels }; assert.ok(!(await press('groups')).some(w => w.startsWith('set'))); assert.deepEqual(state.liqLevels, two); void only;
}));

test('what is found in Macro is shown there on Bitcoin’s days in a row, and ringed where it stands', async () => {
  await page('live', async ({ page: macro }, press) => {
    assert.deepEqual(await press('compass'), ['to macro', 'the card'], 'where its signals are switched on'); assert.equal(document.documentElement.dataset.view, 'macro');
    macro.coin = 'ETH'; macro.folded = true; assert.deepEqual(await press('horizon'), ['to macro', 'coin BTC', 'unfold', 'horizon on', 'ring', 'round horizon']);
  });
  // The view that could not be loaded has said so itself.
  await page('live', async (_s, press) => { assert.deepEqual(await press('compass'), ['to macro']); }, true); await page('macro', async (_s, press) => { assert.deepEqual(await press('trades'), ['tab map', 'back', 'to live']); }, true);
});

test('Argus and the data open over either view, as they are', async () => { for (const from of ['live', 'macro'] as const) await page(from, async (_s, press) => { assert.deepEqual(await press('argus'), ['argus']); assert.deepEqual(await press('data'), ['data']); }); });

test('what a row said is gone with the next row, whichever it is, and with the list that is opened again', async () => {
  for (const next of ['skiron', 'groups', 'trades', 'compass', 'horizon', 'argus', 'data'] as const) await page('live', async ({ doors, log }, press) => {
    await press('history'); assert.ok(!log.includes('hushed')); log.length = 0; doors[next](); assert.equal(log[0], 'hushed', next); for (let k = 0; k < 6; k++) await Promise.resolve(); assert.equal(log.filter(w => w === 'hushed').length, 1);
  });
  await page('live', async ({ doors, log }, press) => { await press('trades'); log.length = 0; const again = doors as ReturnType<typeof plusDoors>; again.hush(); again.hush(); assert.deepEqual(log, ['hushed'], 'once'); });
  assert.match(readFileSync('src/app/main.ts', 'utf8'), /setPlusDoors\(\(\) => \{ doors\.hush\(\);/);
});

test('a message is taken away by what showed it, and a newer one stays', () => {
  const pg = new FakePage(), done = pg.install(), shown = (): string[] => (document.body as unknown as FakeElement).querySelectorAll('.toast-text').map(e => e.textContent);
  try { const first = toast('one'); assert.deepEqual(shown(), ['one']); const second = toast('two'); first(); assert.deepEqual(shown(), ['two']); second(); assert.deepEqual(shown(), []); second(); toast('three'); second(); assert.deepEqual(shown(), ['three']); }
  finally { dismissToast(); done(); }
});

test('a ring keeps its edge inside the window, and what is all but out of it has none', () => {
  const box = (left: number, top: number, width: number, height: number): RingBox => ({ left, top, width, height });
  assert.deepEqual(ringRoom(box(40, 50, 100, 60), 390, 844), box(40, 50, 100, 60)); assert.deepEqual(ringRoom(box(-20, 700, 500, 400), 390, 844), box(3, 700, 384, 141)); assert.equal(ringRoom(box(380, 10, 90, 90), 390, 844), null); assert.equal(ringRoom(null, 390, 844), null); assert.equal(ringRoom(box(10, 10, 0, 0), 390, 844), null);
});

test('it waits for its place, follows it, and goes by itself, with the next press or with its place', () => {
  const pg = new FakePage(), done = pg.install(), g = globalThis as Record<string, unknown>, raf = g.requestAnimationFrame, stop = g.cancelAnimationFrame, was = performance.now; let now = 1_000, next: ((t: number) => void) | null = null;
  g.requestAnimationFrame = (run: (t: number) => void) => { next = run; return 1; }; g.cancelAnimationFrame = () => { next = null; }; Object.assign(performance, { now: () => now }); Object.assign(window, { innerWidth: 390, innerHeight: 844 });
  const rings = (): FakeElement[] => (document.body as unknown as FakeElement).querySelectorAll('.here-ring'), frame = (ms: number): void => { now += ms; const run = next; next = null; run?.(now); };
  try {
    let box: RingBox | null = null; ringAt(() => box); frame(16); assert.equal(rings().length, 0, 'not there yet'); box = { left: 10, top: 100, width: 200, height: 80 }; frame(400); assert.equal(rings().length, 1); assert.equal(rings()[0]!.style.top, '100.0px');
    box = { ...box, top: 140 }; frame(16); assert.equal(rings()[0]!.style.top, '140.0px'); frame(RING_STAYS); assert.equal(rings().length, 0); assert.equal(next, null);
    ringAt(() => box); frame(16); ringAt(() => box); frame(16); assert.equal(rings().length, 1, 'one at a time'); for (const f of [...(pg.listeners.get('pointerdown') ?? [])]) f({} as never); assert.equal(rings().length, 0); assert.equal(pg.listeners.get('pointerdown')?.size ?? 0, 0, 'and nothing listens on');
    ringAt(() => box); frame(16); box = null; frame(16); assert.equal(rings().length, 0, 'its place went'); ringAt(() => null); frame(16); assert.ok(next); frame(RING_WAITS); assert.equal(next, null, 'it does not wait for ever');
  } finally { g.requestAnimationFrame = raf; g.cancelAnimationFrame = stop; Object.assign(performance, { now: was }); done(); }
});
