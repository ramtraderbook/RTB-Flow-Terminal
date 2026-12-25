import test from 'node:test';
import assert from 'node:assert/strict';
import { joinCells, priceRowsOf, readPriceDay, withPriceRows, PriceDays, type PriceRow } from '../src/app/price-days.ts';
import { plusUrls } from '../src/app/liq-url.ts';
import { GLOWS, LEVEL_STYLES, contrastLut, heatGrid, heatReading, heatStrengths, hotColour, pictureOf, withGlow, litAlpha, litInk, type HeatInput, type LevelStyle } from '../src/app/liq-heat.ts';
import type { LiqRow, PriceCells } from '../src/app/liq-rows.ts';
import type { LiqView } from '../src/app/liq-view.ts';

const LIQ: LiqView = { liq: true, stops: false, takes: false, group: 'all' } as LiqView;
const file = (over: object = {}): object => ({ format: 1, step: 10, unit: 1000, rows: [[1000, 1000, 1005, 50_000], [2000, 2000, 2005, 50_500], [3000, 3000, 3005, 49_000]],
  // Two longs and a short; nothing changes; one long goes, the other grows.
  n: [2, 1, 0, 0, 2, 0], k: [4500, 200, 5500, 4500, 200], v: [5, 7, 9, 0, 8], ...over });
const cells = (o: Record<number, number>): PriceCells => { const k = Int32Array.from(Object.keys(o).map(Number)); return { k, usd: Float32Array.from(k, x => o[x]!) }; };
const row = (asOf: number, mark: number, long: Record<number, number>, short: Record<number, number> = {}): LiqRow => {
  const none = new Float32Array(0);
  return { asOf, createdAt: asOf, fetchedAt: asOf, mark, long: none, short: none, longCoin: none, shortCoin: none, cells: { step: 10, long: cells(long), short: cells(short) } };
};
const input = (rows: LiqRow[], o: Partial<HeatInput> = {}): HeatInput => ({ rows, edges: [25], capMs: 5_400_000, t0: 0, t1: 4_000_000, p0: 44_000, p1: 56_000, cols: 40, cells: 600, now: 4_000_000, ...o });

test('a day of differences reads as whole rows, and a level that stands is the same list again', () => {
  const rows = readPriceDay(file(), 'free')!;
  assert.deepEqual([...rows[0]!.lists[0]!.k], [4500, 4700]); assert.deepEqual([...rows[0]!.lists[0]!.usd], [5000, 7000]);
  assert.equal(rows[1]!.lists[0], rows[0]!.lists[0], 'nothing changed: not a copy');
  assert.deepEqual([...rows[2]!.lists[0]!.k], [4700]); assert.deepEqual([...rows[2]!.lists[0]!.usd], [8000]);
  assert.deepEqual([...rows[2]!.lists[1]!.k], [5500], 'the short stands on');
});

test('a file that is not whole is refused, never read in part', () => {
  for (const bad of [{ format: 2 }, { v: [5, 7, 9, 0] }, { n: [2, 1, 0, 0, 2] }, { n: [2, 1, 0, 0, 1, 0] }, { n: [2, 1, 0, 0, 3, 0] }, { v: [5, -7, 9, 0, 8] }, { step: 0 }, { k: [4500, 200.5, 5500, 4500, 200] }, { k: [4500, 0, 5500, 4500, 200] },
    { rows: [[1000, 1000, 1005, 50_000], [1000, 2000, 2005, 50_500], [3000, 3000, 3005, 49_000]] }]) assert.equal(readPriceDay(file(bad), 'free'), null, JSON.stringify(bad));
  assert.equal(readPriceDay(file(), 'orders'), null, 'another family has four lists');
  assert.equal(readPriceDay(null, 'free'), null);
});

test('groups: the others are everyone less the profitable, joined by time; a time without the group has no row', () => {
  const of = (at: number, o: Record<number, number>): PriceRow => ({ asOf: at, createdAt: at, fetchedAt: at, mark: 50_000, step: 10, lists: [cells(o), cells({})] });
  const by = { free: [of(1, { 4500: 9, 4600: 4 }), of(2, { 4500: 9 })], groups: [of(1, { 4500: 3, 4600: 4 })] };
  const got = priceRowsOf({ ...LIQ, group: 'losing' } as LiqView, by);
  assert.equal(got.length, 1); assert.deepEqual([...got[0]!.cells!.long.k], [4500]); assert.deepEqual([...got[0]!.cells!.long.usd], [6]);
  assert.equal(priceRowsOf(LIQ, by).length, 2);
  assert.deepEqual([...joinCells(cells({ 1: 2, 3: 4 }), cells({ 2: 5, 3: 6 }), 1).usd], [2, 5, 10]);
});

test('levels on the wrong side of the mark or farther than a quarter from it are not drawn', () => {
  const got = priceRowsOf(LIQ, { free: [{ asOf: 1, createdAt: 1, fetchedAt: 1, mark: 50_000, step: 10, lists: [cells({ 3700: 1, 3800: 2, 4999: 3, 5100: 4 }), cells({ 4900: 1, 5100: 2, 6300: 3 })] }] });
  assert.deepEqual([...got[0]!.cells!.long.k], [3800, 4999]); assert.deepEqual([...got[0]!.cells!.short.k], [5100]);
});

test('take profits stand with their sides swapped', () => {
  const lists = [cells({}), cells({}), cells({ 5200: 7 }), cells({ 4800: 6 })];
  const got = priceRowsOf({ liq: false, stops: false, takes: true, group: 'all' } as LiqView, { orders: [{ asOf: 1, createdAt: 1, fetchedAt: 1, mark: 50_000, step: 10, lists }] });
  assert.deepEqual([...got[0]!.cells!.long.usd], [6]); assert.deepEqual([...got[0]!.cells!.short.usd], [7]);
});

test('the distance rows give way only over the time the true prices cover', () => {
  const old = [0, 10, 20, 30, 40].map(t => ({ ...row(t, 50_000, {}), cells: undefined }) as unknown as LiqRow), fine = [row(15, 50_000, {}), row(25, 50_000, {})];
  assert.deepEqual(withPriceRows(old, [fine]).map(r => [r.asOf, !!r.cells]), [[0, false], [10, false], [15, true], [25, true], [30, false], [40, false]]);
});

test('a level that stands is drawn on the same rows whatever the mark does', () => {
  // The mark runs through 5 % and 10 % of the level, where the distance buckets changed their width.
  const marks = [50_000, 49_000, 47_800, 51_500, 47_400], rows = marks.map((m, i) => row(i * 800_000, m, { 4500: 1_000_000 }));
  const grid = heatGrid(input(rows)), at = Math.floor((56_000 - 45_005) / 20);
  for (let c = 0; c < grid.cols; c++) for (let j = 0; j < grid.cells; j++) assert.equal(grid.long[c * grid.cells + j]! > 0, j === at, `column ${c}, row ${j}`);
});

test('where a thin cell falls between two rows changes nothing; a thick one fills its own height', () => {
  const amounts = [4500, 4501].map(k => { const g = heatGrid(input([row(0, 50_000, { [k]: 1_000_000 })], { p0: 44_007, p1: 56_007 })); return Math.max(...g.long); });
  assert.equal(amounts[0], amounts[1]);
  const near = heatGrid(input([row(0, 45_100, { 4500: 1_000_000 })], { p0: 44_950, p1: 45_050, cells: 100 })), lit = [...near.long.subarray(0, 100)].map((v, j) => v > 0 ? j : -1).filter(j => j >= 0);
  assert.equal(lit.length, 10, '$10 on a $1 row'); assert.deepEqual([lit[0], lit[9]], [40, 49]);
});

const lut = contrastLut(0);
/** What `withGlow` made as opacities (0 to 1) and sides (1 long, 2 short). */
const shown = (lit: Uint16Array): { alpha: Float32Array; side: Uint8Array } => ({ alpha: Float32Array.from(lit, c => litAlpha(c) / 255), side: Uint8Array.from(lit, c => c ? 1 + litInk(c) : 0) });
const column = (o: Record<number, [number, number]>, cellsN = 100, mark = 50, cellPx = 0.5, style: LevelStyle = 'soft', up = 1): { alpha: Float32Array; side: Uint8Array } => {
  const alpha = new Float32Array(cellsN), side = new Uint8Array(cellsN);
  for (const [j, [a, s]] of Object.entries(o)) { alpha[Number(j)] = a; side[Number(j)] = s; }
  return shown(withGlow(alpha, side, lut, { cols: 1, cells: cellsN, up, style, cellPx, markAt: Int32Array.of(mark) }));
};

test('the glow: wider the stronger, its middle the strongest at the level\'s own row', () => {
  const reach = (a: number): number => column({ 80: [a, 1] }).alpha.filter(v => v > 0).length;
  assert.ok(reach(0.2) === 1 && reach(0.35) > 1 && reach(0.5) > reach(0.35) && reach(0.65) > reach(0.5) && reach(0.85) > reach(0.65));
  const { alpha } = column({ 80: [0.85, 1] });
  assert.equal(alpha.indexOf(Math.max(...alpha)), 80);
  for (let d = 1; d < 10; d++) { assert.ok(Math.abs(alpha[80 + d]! - alpha[80 - d]!) < 1e-6, 'even up and down'); assert.ok(alpha[80 + d]! <= alpha[80 + d - 1]!); }
});

test('the styles: Bold reaches farther than Soft, Soft keeps more of the ground than Crisp, Plain is the lines alone', () => {
  const lit = (style: LevelStyle, a: number): Float32Array => column({ 80: [a, 1] }, 100, 50, 0.5, style).alpha, wide = (style: LevelStyle): number => lit(style, 0.87).filter(v => v > 0.1).length;
  assert.ok(wide('bold') > wide('soft') && wide('soft') >= wide('crisp') && wide('crisp') > 3); assert.equal(wide('plain'), 1);
  assert.ok(lit('soft', 0.2)[80]! > lit('crisp', 0.2)[80]! && lit('plain', 0.2)[80]! > lit('soft', 0.2)[80]!);
  // The line itself is as strong in every style, and zoomed in all four draw the same.
  for (const style of LEVEL_STYLES) { assert.ok(Math.abs(lit(style, 0.87)[80]! - lit('plain', 0.87)[80]!) < 1e-6); assert.deepEqual(column({ 80: [0.87, 1], 60: [0.2, 1] }, 100, 50, 4, style), column({ 80: [0.87, 1], 60: [0.2, 1] }, 100, 50, 4, 'plain')); }
  for (const { bands } of Object.values(GLOWS)) for (let i = 1; i < bands.length; i++) assert.ok(bands[i]!.from < bands[i - 1]!.from && bands[i]!.sigma < bands[i - 1]!.sigma && bands[i]!.peak <= bands[i - 1]!.peak);
});

test('two rows to a pixel: the same picture, finer, the line on its own rows', () => {
  const { alpha, side } = column({ 80: [0.87, 1] }, 100, 50, 0.5, 'crisp', 2);
  assert.equal(alpha.length, 200); assert.ok(alpha[160]! === alpha[161]! && alpha[160]! === Math.max(...alpha)); assert.ok(Math.abs(alpha[157]! - alpha[164]!) < 1e-6); assert.equal(side[164], 1);
  const near = column({ 51: [0.87, 1] }, 100, 50, 0.5, 'bold', 2).alpha; assert.equal(near[101], 0, 'not on the mark\'s own row'); assert.ok(near[104]! > 0);
});

test('halos take the stronger and never add up: many weak or middling neighbours make no big level', () => {
  const weak = column(Object.fromEntries(Array.from({ length: 30 }, (_, i) => [60 + i, [0.28, 1]])) as Record<number, [number, number]>).alpha;
  assert.ok(Math.max(...weak) < 0.28);
  const some = column({ 70: [0.5, 1], 72: [0.5, 1], 74: [0.5, 1] }).alpha;
  assert.ok(Math.max(...some) <= 0.5 + 2 / 255);
});

test('a halo stays on its side of the mark, and gives way to a stronger level of the other side', () => {
  const { alpha, side } = column({ 52: [0.85, 1], 48: [0.85, 2] });
  assert.equal(alpha[50], 0); for (let j = 0; j < 50; j++) assert.notEqual(side[j] === 1 && alpha[j]! > 0, true); for (let j = 51; j < 100; j++) assert.notEqual(side[j] === 2 && alpha[j]! > 0, true);
});

test('zoomed in, the glow is gone and every level is as strong as without it', () => {
  const { alpha } = column({ 80: [0.85, 1], 60: [0.2, 1] }, 100, 50, 5);
  assert.equal(alpha.filter(v => v > 0).length, 2); assert.ok(Math.abs(alpha[60]! - lut[51]! / 255) < 1e-6);
});

test('a column of the distance rows has no glow', () => {
  const { alpha } = column({ 80: [0.85, 1] }, 100, -1); assert.equal(alpha.filter(v => v > 0).length, 1);
  // The mark above the picture (-2) is not that.
  assert.ok(column({ 80: [0.85, 1] }, 100, -2).alpha.filter(v => v > 0).length > 3);
});

test('two levels of one size glow the same however long they stood', () => {
  const rows = [row(0, 50_000, { 4500: 1_000_000, 4600: 1_000_000 }), row(400_000, 50_000, { 4500: 1_000_000 }), row(2_000_000, 50_000, { 4500: 1_000_000 })];
  const inp = input(rows), grid = heatGrid(inp), { alpha } = heatStrengths(grid, 'balanced', inp), a = Math.floor((56_000 - 45_005) / 20), b = Math.floor((56_000 - 46_005) / 20);
  assert.ok(alpha[a]! > 0); assert.equal(alpha[a], alpha[b]);
});

test('the pointer reads the level drawn there, not its halo, and says over which prices', () => {
  const grid = heatGrid(input([row(0, 50_000, { 4500: 1_000_000, 4600: 2_000_000 }, { 5400: 3_000_000, 5450: 4_000_000 })]));
  const on = heatReading(grid, [25], 100, 45_010)!;
  assert.equal(on.bucket, 1_000_000); assert.equal(on.toMark, 3_000_000); assert.ok(on.span![0] <= 45_005 && on.span![1] >= 45_005);
  assert.equal(on.other, 7_000_000, 'the other side as far from the mark');
  assert.equal(heatReading(grid, [25], 100, 45_200)!.bucket, 0, 'ten rows away, where a halo could still be seen');
  assert.equal(heatReading(grid, [25], 100, 47_005)!.other, 0, 'the shorts are farther than that');
});

test('the hot colour keeps the hue and goes lighter on dark, deeper on light', () => {
  const lum = (c: readonly number[]): number => 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
  for (const c of [[240, 110, 40], [60, 150, 255], [38, 166, 154], [239, 83, 80]] as [number, number, number][]) {
    const up = hotColour(c, true), down = hotColour(c, false), order = (x: readonly number[]): number => x.indexOf(Math.max(...x));
    assert.ok(lum(up) > lum(c) + 40 && lum(down) < lum(c) - 25, `${c} ${up} ${down}`); assert.equal(order(up), order(c)); assert.equal(order(down), order(c));
  }
});

test('days are read once, a missing one falls back, and the names are the service\'s', async () => {
  const asked: string[] = []; let changed = 0; const DAY = 86_400_000, now = 10 * DAY;
  const open = { freeFrom: () => 0, pass: () => null, windowed: () => true }, urls = plusUrls('https://x.test/v1/btc/liquidations.json')!;
  const days = new PriceDays({ url: urls.pricesDay, access: open, get: async url => { asked.push(url); return url.includes('1970-01-03') ? { status: 200, body: file() } : { status: 404, body: null }; } });
  const look = (at = now): LiqRow[][] => days.days(LIQ, ['free'], 2 * DAY + 5, 3 * DAY + 5, at, () => { changed++; });
  assert.equal(look().length, 0); await new Promise(r => setTimeout(r, 5));
  assert.equal(look().length, 1); look(); assert.equal(changed, 2, 'told of the day that came and of the one there is none of');
  assert.deepEqual(asked, ['https://x.test/v1/plus/btc/level-prices/1970-01-03.json', 'https://x.test/v1/plus/btc/level-prices/1970-01-04.json']);
  look(now + 3_600_000); assert.equal(asked.length, 2, 'a finished day the server has none of is not asked for every few minutes');
  assert.equal(urls.pricesDay('orderGroups', '2026-12-20'), 'https://x.test/v1/plus/btc/trigger-prices-groups/2026-12-20.json');
});

test('a day on its way is awaited, not drawn as the distance rows first; one there is none of, or that takes too long, is not', async () => {
  const DAY = 86_400_000, now = 10 * DAY + 3_600_000, open = { freeFrom: () => 0, pass: () => null, windowed: () => true };
  const answers = new Map<string, (a: { status: number; body: unknown }) => void>(); let changed = 0;
  const days = new PriceDays({ url: (f, d) => `${f}/${d.slice(-2)}`, access: open, get: url => new Promise(done => { answers.set(url, done); }) });
  const look = (at: number): void => { days.days(LIQ, ['free'], 8 * DAY + 5, now, at, () => { changed++; }); }, spans = (at: number): number[] => days.awaited(['free'], 8 * DAY + 5, now, at).spans.map(s => s[0] / DAY), wait = (): Promise<void> => new Promise(r => setTimeout(r, 5));
  assert.deepEqual(spans(now), [], 'nothing asked for yet'); look(now); assert.deepEqual(spans(now), [8, 9, 10]); assert.equal(days.awaited(['free'], 8 * DAY + 5, now, now).until, now + 6_000);
  assert.deepEqual(days.awaited(['free', 'groups'], 8 * DAY + 5, now, now).spans, [], 'a file no one asked for is not on its way');
  answers.get('free/09')!({ status: 200, body: file() }); answers.get('free/10')!({ status: 404, body: null }); await wait();
  assert.deepEqual(spans(now + 1_000), [10]); assert.equal(changed, 2, 'the map is told of both, to draw the one and the distance rows of the other');
  assert.deepEqual(spans(now + 6_000), [], 'six seconds, then the distance rows');
});

test('a day that got no answer is asked for again in seconds, longer each time, and not awaited a second time', async () => {
  const DAY = 86_400_000, now = 10 * DAY + 7_200_000, open = { freeFrom: () => 0, pass: () => null, windowed: () => true }; let asked = 0, mode: 'lost' | 503 | 200 = 'lost';
  const days = new PriceDays({ url: (f, d) => `${f}/${d}`, access: open, get: async () => { asked++; if (mode === 'lost') throw new Error('no line'); return { status: mode, body: mode === 200 ? file() : null }; } });
  const at = async (ms: number): Promise<number> => { days.days(LIQ, ['free'], 9 * DAY + 5, 9 * DAY + 9, now + ms, () => {}); const soon = days.awaited(['free'], 9 * DAY + 5, 9 * DAY + 9, now + ms).spans.length; await new Promise(r => setTimeout(r, 3)); return soon; };
  assert.equal(await at(0), 1); await at(9_000); assert.equal(asked, 1); assert.equal(await at(10_001), 0, 'on its way again, but the distance rows stand'); assert.equal(asked, 2);
  mode = 503; await at(29_000); assert.equal(asked, 2); await at(30_100); assert.equal(asked, 3); await at(70_000); assert.equal(asked, 3);
  mode = 200; await at(70_200); assert.equal(asked, 4); assert.equal(days.days(LIQ, ['free'], 9 * DAY + 5, 9 * DAY + 9, now + 71_000, () => {}).length, 1);
  await at(400_000); assert.equal(asked, 4, 'a finished day once read is not asked for again');
});

test('the picture is as sharp on a phone as on a desktop, and held to a size on a large touch screen', () => {
  assert.deepEqual(pictureOf(1100, 780, 1, false, true), { cols: 550, cells: 780, up: 1 }); assert.deepEqual(pictureOf(1100, 780, 2, false, true), { cols: 550, cells: 780, up: 2 });
  for (const dpr of [2, 3]) assert.deepEqual(pictureOf(276, 678, dpr, true, true), { cols: 276, cells: 678, up: 2 }, 'a phone held upright');
  assert.deepEqual(pictureOf(640, 250, 3, true, true), { cols: 640, cells: 250, up: 2 }, 'and sideways'); assert.deepEqual(pictureOf(276, 678, 1, true, true), { cols: 138, cells: 678, up: 1 });
  for (const [w, h] of [[660, 980], [900, 640], [1280, 900]] as const) { const p = pictureOf(w, h, 2, true, true); assert.ok(p.cols * p.cells * p.up <= 900_000, `${w} x ${h}: ${p.cols * p.cells * p.up}`); }
  assert.equal(pictureOf(276, 678, 3, true, false).cells, 339, 'the distance rows need no more');
});

test('an older day is asked for and drawn with a pass alone, a refusal says nothing, and far days are let go', async () => {
  const DAY = 86_400_000, now = 60 * DAY; let pass: string | null = null; const asked: [string, string | null][] = [];
  const days = new PriceDays({ url: (f, d) => `${f}/${d}`, access: { freeFrom: () => 53 * DAY, pass: () => pass, windowed: () => true },
    get: async (url, p) => { asked.push([url, p]); return url.endsWith('02-20') ? { status: 403, body: { error: 'plus_required' } } : { status: 200, body: file() }; } });
  const look = (from: number, to: number): number => days.days(LIQ, ['free'], from * DAY, to * DAY + 5, now, () => {}).length, wait = (): Promise<void> => new Promise(r => setTimeout(r, 5));
  look(50, 54); await wait(); assert.deepEqual(asked, [['free/1970-02-23', null], ['free/1970-02-24', null]]); assert.equal(look(50, 54), 2);
  pass = 'p'; look(50, 54); await wait(); assert.deepEqual(asked.slice(2).map(a => a[1]), ['p', 'p', 'p']); assert.equal(look(50, 54), 4, 'the refused day is left to the distance rows');
  pass = null; assert.equal(look(50, 54), 2, 'a member\'s day is not drawn once the pass is gone');
  pass = 'p'; look(10, 40); await wait(); asked.length = 0; look(53, 54); look(53, 54); look(10, 14); await wait();
  assert.ok(asked.length > 0 && asked.every(a => Number(a[0].slice(-2)) < 20), 'the days farthest from the view had been let go');
});

test('like columns worked out once draw the very same picture and scale as every column by itself', () => {
  let seed = 7; const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const some = (from: number, to: number): Record<number, number> => Object.fromEntries(Array.from({ length: 120 }, () => [from + Math.floor(rnd() * (to - from)), Math.round(rnd() ** 6 * 5e7)]));
  const make = (n: number): LiqRow[] => Array.from({ length: n }, (_, i) => row(Math.round(i * 4_000_000 / n) + 13, 50_000 + rnd() * 500, some(4400, 5000), some(5060, 5600)));
  for (const n of [5, 11, 70]) for (const shading of ['balanced', 'steps', 'local'] as const) for (const eachSide of [false, true]) for (const more of [{}, { perMoment: true }, { keptSide: 'long' as const }]) {
    const inp = input(make(n), { eachSide, ...more }), other = input(make(n), { eachSide, ...more });
    const grid = heatGrid(inp), pool = heatGrid(other), alone = { ...grid, runs: undefined }, poolAlone = { ...pool, runs: undefined };
    if (n < 20) assert.ok([...grid.runs!].some(k => k > 1)); assert.equal(grid.runs!.reduce((a, b) => a + b, 0), grid.cols);
    const a = heatStrengths(grid, shading, inp, null, pool), b = heatStrengths(alone, shading, inp, null, poolAlone);
    for (const k of ['med', 'top', 'max', 'floor'] as const) assert.ok(Math.abs(a[k] - b[k]) <= 1e-6 * Math.abs(b[k]), `${n} ${shading} ${k}`);
    assert.deepEqual(a.side, b.side); for (let i = 0; i < b.alpha.length; i++) assert.ok(Math.abs(a.alpha[i]! - b.alpha[i]!) < 0.012, `${n} ${shading} ${i}`);
    const markAt = new Int32Array(grid.cols).fill(300), g = { cols: grid.cols, cells: grid.cells, style: 'crisp' as const, up: 2, cellPx: 0.5, markAt };
    const lit = withGlow(a.alpha, a.side, lut, { ...g, runs: grid.runs }), full = withGlow(a.alpha, a.side, lut, g), tall = grid.cells * 2;
    for (let c = 0; c < grid.cols; c++) if (grid.runs![c]) for (let r = 0; r < grid.runs![c]!; r++) assert.deepEqual(full.subarray((c + r) * tall, (c + r + 1) * tall), lit.subarray(c * tall, (c + 1) * tall));
  }
});

test('no distance row stands between two days in a row, one does where a day is missing', () => {
  const at = (h: number): LiqRow => row(h * 3_600_000, 50_000, { 4500: 1 }), old = (h: number): LiqRow => ({ ...at(h), cells: undefined });
  const hours = (rows: readonly LiqRow[]): number[] => rows.map(r => r.asOf / 3_600_000);
  assert.deepEqual(hours(withPriceRows([old(12), old(23.9), old(24.1)], [[at(1), at(23.75)], [at(24.2), at(40)]])), [1, 23.75, 24.2, 40]);
  assert.deepEqual(hours(withPriceRows([old(12), old(30), old(60)], [[at(1), at(23.75)], [at(48), at(50)]])), [1, 23.75, 30, 48, 50, 60]);
});
