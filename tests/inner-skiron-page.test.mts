// Skiron on the page (src/app/inner/skiron.ts and its hooks in the shared parts): there for as long as a pass of its plan is and for nobody else, its button
// and kept choice, replay, and what the Guide and the map's menu say. Every figure is invented.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { register, type ResolveHook } from 'node:module';
import { sectionsOf, sectionsShown } from '../src/app/guide/content.ts';
import { cellMenuItems, type MenuPlace } from '../src/app/heatmap/cell-menu.ts';
import { FeedReader } from '../src/app/inner/feed.ts';
import { InnerFeeds } from '../src/app/inner/feeds.ts';
import type { InnerEnv } from '../src/app/inner/live.ts';
import type { SkironOnChart } from '../src/app/inner/skiron-chart.ts';
import { LabelBoard } from '../src/app/labels.ts';
import type { LegendBlock } from '../src/app/positions/legend.ts';
import { pauseReplay, startReplay, stopReplay, useClocks } from '../src/app/replay/clock.ts';
import { Store, initialState } from '../src/app/store.ts';
import { FakeElement, FakePage } from './fake-dom.mts';

(globalThis as { Path2D?: unknown }).Path2D ??= class { /* its mark's lines: nothing is drawn */ };
/** A page's style sheet is the bundler's: here it is an empty module. */
const resolve: ResolveHook = async (name, context, next) => name.endsWith('.css') ? { url: 'data:text/javascript,', shortCircuit: true } : next(name, context);
register(`data:text/javascript,${encodeURIComponent(`export const resolve = ${resolve.toString()};`)}`);
const { startSkiron, readOn } = await import('../src/app/inner/skiron.ts');

const HOUR = 3_600_000, DAY = 24 * HOUR, D0 = Date.UTC(2026, 11, 22), T = D0 + 14 * HOUR, KEPT = 'hlm-skiron-v1', AT = 'https://levels.example/v1/plus/btc/';
const map = (t: number, steps = 49): Record<string, unknown> => { const mid = steps >> 1, sell = Array.from({ length: steps }, (_, k) => k < mid ? 10 + k : 0), buy = Array.from({ length: steps }, (_, k) => k > mid ? 30 : 0), past = [5, 0, 0, 5]; return { v: 1, t, mark: 50_000, first: 50_000 * Math.exp(-0.0025 * (mid + 0.4)), step: 0.0025, sell, buy, past, unit: [...sell, ...buy, ...past].reduce((a, b) => a + b, 0) }; };
const settled = async (): Promise<void> => { for (let i = 0; i < 80; i++) await Promise.resolve(); };
const ctx = (): CanvasRenderingContext2D & { said: string[] } => { const said: string[] = [], none = (): void => { /* drawn */ }; return { said, canvas: { offsetLeft: 0, offsetTop: 0 }, font: '', measureText: (s: string) => ({ width: s.length * 5 }), getTransform: () => ({ a: 1, d: 1, e: 0, f: 0 }), save: none, restore: none, beginPath: none, rect: none, clip: none, fillRect: none, strokeRect: none, moveTo: none, lineTo: none, stroke: none, drawImage: none, translate: none, scale: none, setLineDash: none, fill: none, createPattern: () => null, createLinearGradient: () => ({ addColorStop: none }), createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }), putImageData: none, fillText: (s: string) => { said.push(s); } } as unknown as CanvasRenderingContext2D & { said: string[] }; };

/** The live chart as Skiron meets it, with a service, a clock and a pass of the test's. */
async function onPage(run: (p: ReturnType<typeof parts>) => Promise<void>, o: { kept?: string; pass?: string | null } = {}): Promise<void> {
  const page = new FakePage(), uninstall = page.install(), g = globalThis as unknown as Record<string, unknown>, had = Object.getOwnPropertyDescriptor(g, 'localStorage'), data = new Map<string, string>(o.kept ? [[KEPT, o.kept]] : []);
  const localStorage = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v); } }; Object.defineProperty(g, 'localStorage', { value: localStorage, configurable: true, writable: true }); (g.window as Record<string, unknown>).localStorage = localStorage;
  const p = parts(page, data, o); try { await run(p); } finally { p.feeds.stop(); stopReplay(); useClocks(() => performance.now(), () => Date.now()); uninstall(); if (had) Object.defineProperty(g, 'localStorage', had); else delete g.localStorage; }
}
function parts(page: FakePage, data: Map<string, string>, o: { pass?: string | null }) {
  const s = { now: T + 60_000, pass: o.pass === undefined ? 'A' : o.pass, asked: [] as string[], drawn: 0, passes: [] as (() => void)[], live: map(T) as unknown, gone: false, broken: false, read: 0 };
  useClocks(() => 0, () => s.now);
  const reader = new FeedReader({ pass: () => { s.read++; return s.pass; }, refused: () => { /* kept */ }, levelsUrl: () => 'https://levels.example/v1/btc/liquidations.json', near: () => null }, async url => {
    const name = url.replace(AT, ''), day = /^skiron-maps\/(.*)\.json$/.exec(name)?.[1]; s.asked.push(name); if (s.gone) return { status: 404, body: null }; if (s.broken) throw new Error('no answer');
    return { status: 200, body: day ? { v: 1, day, maps: Array.from({ length: 24 }, (_, h) => map(Date.parse(`${day}T00:00:00Z`) + h * HOUR, 49 + h % 2)).filter(m => (m.t as number) !== T - 3 * HOUR), none: day === '2026-12-22' ? [T - 3 * HOUR] : [] } : s.live };
  }, async () => { throw new Error('nothing beside'); }, () => s.now);
  const feeds = new InnerFeeds(reader), store = new Store(initialState()), root = new FakeElement('DIV'), legendRows: ((c: CanvasRenderingContext2D, room: number) => LegendBlock | null)[] = [], placed: FakeElement[] = []; page.body.append(root);
  const heat = { skiron: null as SkironOnChart | null, root, legendRows, volumeTop: null, invalidate: () => { s.drawn++; } };
  const env = { feeds, heat, store, alerts: null, place: (_id: string, node: FakeElement) => { page.body.append(node); placed.push(node); }, macro: () => { /* not its view */ }, passed: (then: () => void) => { s.passes.push(then); } } as unknown as InnerEnv;
  return { s, feeds, store, heat, env, placed, data, page, start: () => { startSkiron(env); return placed[0]!.querySelector('.skiron-btn')!; }, pass: (pass: string | null) => { s.pass = pass; for (const told of s.passes) told(); }, legend: (room = 900): string => { const c = ctx(), row = legendRows[0]!(c, room); row?.paint(c, 0, 0); return row ? c.said.join('') : ''; } };
}

test('it is on the chart while a pass opens it: the hook and the button; it goes with the pass', async () => {
  await onPage(async p => {
    const main = p.start(); assert.equal(p.heat.skiron, null, 'nothing without a pass'); assert.equal(p.legend(), ''); assert.equal(p.s.asked.length, 0);
    p.pass('A'); assert.ok(p.heat.skiron); assert.equal(main.textContent, 'Skiron'); assert.equal(main.dataset.state, 'on', 'on from the start');
    p.pass(null); assert.equal(p.heat.skiron, null); assert.equal(p.legend(), ''); assert.ok(p.heat.root.querySelector('.skiron-why')!.hidden);
  }, { pass: null });
});

test('the block keeps its place while its first map is on the way, shows it, and gives the place back where there is none', async () => {
  await onPage(async p => {
    p.start(); const chart = p.heat.skiron!; p.feeds.skiron.want(); assert.deepEqual(chart.block(false), { w: 72, gap: 6 }, 'loading'); assert.equal(p.legend(), 'Skiron · Loading…'); await settled();
    assert.deepEqual(chart.block(false), { w: 72, gap: 6 }); assert.deepEqual(chart.block(true), { w: 36, gap: 4 }, 'a phone\'s'); assert.match(p.legend(), /^Skiron · .* · if liquidations happen: /);
    p.s.now = T + HOUR - 1; assert.ok(chart.block(false), 'late, but its hour is not over'); p.s.now = T + HOUR; p.s.gone = true; assert.equal(chart.block(false), null, 'its hour is over'); assert.equal(p.legend(), 'Skiron · no map right now');
  });
});

test('the same map read again asks for no frame, nor does "none" said again; a new one asks for one', async () => {
  await onPage(async p => {
    p.start(); const chart = p.heat.skiron!, look = async (): Promise<number> => { p.s.drawn = 0; const n = p.s.asked.length; p.s.now += 20_000; p.feeds.skiron.want(); await settled(); assert.equal(p.s.asked.length, n + 1, 'it was read'); const drawn = p.s.drawn; chart.block(false); return drawn; };
    chart.block(false); await settled(); chart.block(false); assert.equal(await look(), 0); assert.equal(await look(), 0); p.s.live = map(T + 60_000); assert.equal(await look(), 1); assert.equal(await look(), 0);
  });
});

test('its button switches the block, and the choice is kept in this browser; the row that leads to it shows it again', async () => {
  await onPage(async p => {
    const main = p.start(), chart = p.heat.skiron!; chart.block(false); await settled(); main.click(); assert.equal(main.dataset.state, 'off'); assert.equal(main.getAttribute('aria-pressed'), 'false'); assert.equal(chart.block(false), null); assert.equal(p.legend(), '', 'its line goes with it'); assert.deepEqual(JSON.parse(p.data.get(KEPT)!), { on: false });
    chart.show(); assert.equal(main.dataset.state, 'on'); assert.ok(chart.block(false)); assert.deepEqual(JSON.parse(p.data.get(KEPT)!), { on: true }); p.s.drawn = 0; chart.show(); assert.equal(p.s.drawn, 0, 'it stands there already');
  });
  await onPage(async p => { assert.equal(p.start().dataset.state, 'off'); }, { kept: '{"on":false}' });
  assert.deepEqual([null, '{}', '{"on":true}', 'broken', 'null', '{"on":"no"}'].map(readOn), [true, true, true, true, true, true]); assert.equal(readOn('{"on":false}'), false);
});

test('nothing is asked for while the chart does not draw it: only a drawing keeps the map new', async () => {
  await onPage(async p => {
    const real = performance.now; let at = 100_000; performance.now = () => at;
    try {
      const main = p.start(); await settled(); p.feeds.tick(); await settled(); assert.deepEqual(p.s.asked, [], 'started, and never drawn'); p.heat.skiron!.block(false); await settled(); assert.deepEqual(p.s.asked, ['skiron.json']);
      p.s.now += 20_000; at += 5_000; p.feeds.tick(); await settled(); assert.equal(p.s.asked.length, 2, 'just drawn: kept new'); p.s.now += 20_000; at += 20_000; p.feeds.tick(); await settled(); assert.equal(p.s.asked.length, 2, 'the Macro view, or a tab put away');
      main.click(); p.s.now += 60_000; p.heat.skiron!.block(false); await settled(); assert.equal(p.s.asked.length, 2, 'nor while it is switched off');
    } finally { performance.now = real; }
  });
});

test('a frame costs no reading of the pass: what the feeds said holds a quarter of a second, news and the pass\'s end at once', async () => {
  await onPage(async p => {
    const doc = globalThis.document as unknown as { createElement: (tag: string) => unknown }, make = doc.createElement; doc.createElement = tag => tag === 'canvas' ? { getContext: ctx } : make(tag);
    p.start(); const chart = p.heat.skiron!, view = { t0: T - 20 * DAY, t1: T + HOUR, p0: 48_000, p1: 52_000 } as Parameters<SkironOnChart['paintBlock']>[1]['view'], board = new LabelBoard();
    const frame = (): void => { for (let i = 0; i < 6; i++) chart.block(false); chart.paintBlock(ctx(), { x0: 1_328, x1: 1_400, pw: 1_400, ph: 600, under: null, view, board }); p.legend(); };
    for (let i = 0; i < 12; i++) { frame(); await settled(); }
    // Sixty frames of one second: a reading for each answer, none for each frame.
    const from = p.s.read; for (let i = 0; i < 60; i++) { p.s.now += 16; frame(); } assert.ok(p.s.read - from <= 20, `${p.s.read - from} readings in 60 frames`);
    // A pass that ends is not outlived by what was said before it did.
    p.s.pass = null; p.s.now += 250; assert.equal(chart.block(false), null); assert.equal(p.legend(), '');
  });
});

test('in replay the block shows the map written down for that hour, and rests where that hour has none', async () => {
  await onPage(async p => {
    p.start(); const chart = p.heat.skiron!; p.s.now = T + 5 * HOUR; startReplay(T - HOUR + 10 * 60_000); pauseReplay(); assert.ok(chart.block(false), 'its day is on the way'); await settled(); assert.deepEqual(chart.block(false), { w: 72, gap: 6 }); assert.ok(!p.s.asked.includes('skiron.json'), 'not the map of the real hour'); assert.match(p.legend(), /as saved at the time · if liquidations happen: /);
    const c = ctx(); chart.paintBlock(c, { x0: 900, x1: 972, pw: 972, ph: 600, under: null, view: { t0: T - DAY, t1: T, p0: 48_000, p1: 52_000 } as Parameters<SkironOnChart['paintBlock']>[1]['view'], board: new LabelBoard() }); assert.ok(c.said.includes('That hour') && !c.said.includes('Next hour')); assert.ok(!c.said.join(' ').includes('late'));
    stopReplay(); startReplay(T - 3 * HOUR + 10 * 60_000); pauseReplay(); assert.equal(chart.block(false), null); assert.equal(p.legend(), 'Skiron · no map was saved for this hour');
  });
});

test('a day that could not be read is asked for again while replay stands still on it', async () => {
  await onPage(async p => {
    const real = performance.now; let at = 100_000; performance.now = () => at;
    try {
      p.start(); const chart = p.heat.skiron!; p.s.now = T + 5 * HOUR; p.s.broken = true; startReplay(T - HOUR + 10 * 60_000); pauseReplay(); chart.block(false); await settled(); assert.equal(chart.block(false), null); assert.equal(p.legend(), 'Skiron · cannot be reached right now', 'not that there was none');
      const n = p.s.asked.length; p.s.broken = false; p.s.now += 31_000; at += 31_000; chart.block(false); await settled(); assert.equal(p.s.asked.length, n + 1); assert.deepEqual(chart.block(false), { w: 72, gap: 6 });
    } finally { performance.now = real; }
  });
});

test('pointing at the block: a bar of it has a card, and none while its map is on the way', async () => {
  await onPage(async p => {
    p.start(); const chart = p.heat.skiron!, view = { t0: T - DAY, t1: T + HOUR, p0: 48_000, p1: 52_000 } as Parameters<SkironOnChart['paintBlock']>[1]['view'], draw = (): void => { chart.paintBlock(ctx(), { x0: 900, x1: 972, pw: 972, ph: 600, under: null, view, board: new LabelBoard() }); }, y = (52_000 - 50_600) / 4_000 * 600;
    chart.block(false); draw(); assert.equal(chart.ahead(50_600, y), null); await settled(); draw(); const ahead = chart.ahead(50_600, y)!; assert.match(ahead.lines[0]!.text!, /^Skiron · /); assert.ok(ahead.lines.some(l => l.label === 'Forced buying'));
  });
});

test('a page saved with the heat map of its past hours, which there is no more, opens on the order book', async () => {
  await onPage(async p => {
    const saved = (): string => (JSON.parse(p.data.get('hlm-app-v2') ?? '{}') as { layer?: string }).layer ?? ''; p.data.set('hlm-app-v2', JSON.stringify({ layer: 'skiron', timeframe: '5m' })); const was = initialState(); assert.equal(was.layer, 'liquidity'); assert.equal(was.timeframe, '5m', 'the rest as it was left');
    const store = new Store(was); store.set({ timeframe: '15m' }); await settled(); assert.equal(saved(), 'liquidity'); p.data.set('hlm-app-v2', JSON.stringify({ layer: 'liquidation' })); assert.equal(initialState().layer, 'liquidation');
  });
});

test('whoever has no pass of the plan meets no word of it: not in the Guide, the menu, nor on the map', () => {
  const ids = (list: readonly { id: string }[]): string[] => list.map(s => s.id); assert.ok(!ids(sectionsShown(true, false)).includes('skiron')); assert.ok(!ids(sectionsShown(false, false)).includes('skiron')); assert.ok(!ids(sectionsOf('live', true, false)).includes('skiron')); assert.ok(!ids(sectionsShown(true)).includes('skiron'), 'here there is no membership');
  assert.ok(ids(sectionsOf('live', true, true)).includes('skiron')); assert.ok(!ids(sectionsOf('macro', true, true)).includes('skiron')); assert.deepEqual(ids(sectionsShown(true, true).filter(s => !s.members)), ids(sectionsShown(true, false)), 'and nothing else comes or goes with it');
  for (const s of sectionsShown(true, false)) assert.ok(!JSON.stringify(s).includes('Skiron'), `${s.id} names it`);
  const heat = fs.readFileSync('src/app/panes/heat-pane.ts', 'utf8'); assert.match(heat, /\n  skiron: SkironOnChart \| null = null;\n/);
  // The room right of "now" and the frame are the page's own without it.
  assert.match(heat, /return pw < 140 \? null : this\.skiron\?\.block\([^\n]*\) \?\? null; \}/); assert.match(heat, /const size = this\.#blockSize\(pw\); if \(!size\) return 0;/, 'no block, no room'); assert.match(heat, /#liveRoom\(span: number\): number \{ const pw = this\.plotW; return span \* Math\.max\(this\.#liveShare\(\), pw > 0 \? this\.#blockRoom\([^\n]*\) \/ pw : 0\); \}/);
  assert.match(heat, /if \(this\.skiron \|\| this\.#roomAsked > 0\) this\.#keepRoom\(state, held\);/); assert.match(heat, /margin = this\.skiron \? this\.#liveRoom\(span\) : span \* 0\.08;/);
});

test('all that stands at the plot\'s right end is told where the block begins, and has the plot\'s own end without one', () => {
  const heat = fs.readFileSync('src/app/panes/heat-pane.ts', 'utf8');
  assert.match(heat, /#plotEnd\(pw: number\): number \{ return this\.#blockAt \? [^\n]* : pw; \}/); assert.match(heat, /this\.#blockTakes = size \? size\.gap \+ size\.w : 0;/);
  for (const [name, call] of [['the level stripes', /#paintLiquidationLevels\(ctx, state, this\.#plotEnd\(pw\), ph\)/], ['key levels', /paintKeyLevels\([^\n]*, this\.#plotEnd\(pw\)\) : \[\];/], ['VWAP lines', /paintVwap\([^\n]*, this\.#plotEnd\(pw\)\) : \[\];/], ['drawings', /\.\.\.\(this\.#blockAt \? \{ edge: this\.#plotEnd\(w\) \} : \{\}\)/], ['the volume strip', /paintVolumeStrip\(ctx, bars, \{ pw: this\.#plotEnd\(pw\)/], ['the day\'s high and low', /extremeTagPlace\([^\n]*this\.#plotEnd\(pw\), ph, gap\)/],
    ['a script\'s tags and labels', /this\.scriptLayer\?\.\(ctx, pw, ph, this\.#plotEnd\(pw\)\);/], ['the TPO\'s names', /pw: this\.plotW, ph: this\.plotH, edge: this\.#plotEnd\(this\.plotW\), now: pageNow\(\)/], ['a table row\'s prices', /ctx\.measureText\(text\)\.width \+ 10, x = this\.#plotEnd\(pw\) - 2;/]] as const) assert.match(heat, call, name);
  // A script's tables are moved by hand: their corner keeps still while the block goes out of view with "now".
  assert.match(heat, /#tablePlot\(\): \{ w: number; h: number \} \{ return \{ w: this\.plotW - this\.#blockTakes, h: this\.plotH \}; \}/); assert.equal(heat.match(/this\.#tablePlot\(\)/g)!.length, 5, 'drawn, dropped, held and with their keys in one plot');
});

test('the map\'s menu says of the block what its card holds', () => {
  const place = (over: Partial<MenuPlace> = {}): MenuPlace => ({ where: 'plot', mode: 'menu', replay: false, card: true, alert: null, tpo: null, ...over }), tip = (over: Partial<MenuPlace>): string => cellMenuItems(place(over)).find(x => x.id === 'details')!.tip!;
  assert.match(tip({ skiron: true }), /^Pin map details for this price \(each side's share\)$/); assert.ok(!/depth|exchanges/.test(tip({ skiron: true })));
});
