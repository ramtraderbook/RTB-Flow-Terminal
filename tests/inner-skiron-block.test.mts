// What Skiron draws (src/app/inner/skiron-block.ts, skiron-past.ts, skiron-legend.ts): the block of the next hour at every zoom, the hourly maps of the
// past behind the candles, and its lines in the legend. Read off a drawing surface that notes what is put on it; every figure is invented.
import test from 'node:test';
import assert from 'node:assert/strict';
import { BLOCK_W, BLOCK_W_PHONE, SkironBlock, layBars, type BlockLabel } from '../src/app/inner/skiron-block.ts';
import { skironBars, skironJoin, type SkironBar } from '../src/app/inner/skiron-map.ts';
import { HOUR_LEAST_PX, SKIRON_FIRST, SkironPast, type PastDays, type PastFrame } from '../src/app/inner/skiron-past.ts';
import { WHY_W, skironLegend, type SkironLegend } from '../src/app/inner/skiron-legend.ts';
import { legendWords } from '../src/app/inner/skiron-words.ts';
import type { SkironDay, SkironMap } from '../src/app/inner/files.ts';
import { paintDrawings } from '../src/app/draw/paint.ts';
import { newDrawing, type DrawKind, type Drawing } from '../src/app/draw/model.ts';
import type { KeyLine } from '../src/app/keylevels/levels.ts';
import { paintKeyLevels } from '../src/app/keylevels/paint.ts';
import { LabelBoard } from '../src/app/labels.ts';
import { paintPlot, type MarkBox } from '../src/app/script/paint.ts';
import { paletteOf } from '../src/app/theme.ts';
import { View } from '../src/app/view.ts';
import { paintVwap } from '../src/app/vwap/paint.ts';
import { VWAP_DEFAULTS } from '../src/app/vwap/settings.ts';

(globalThis as { Path2D?: unknown }).Path2D ??= class { /* its mark's lines: nothing is drawn */ };
const HOUR = 3_600_000, DAY = 24 * HOUR, D0 = Date.UTC(2026, 11, 22), T = D0 + 14 * HOUR, p = paletteOf('daylight'), dark = paletteOf('nightfall');
/** A made-up map of `steps` steps round 50,000: forced selling below the price, forced buying above it, each with a peak and a few small steps on the other's side. */
function mapOf(steps: number, t = T, tilt = 1): SkironMap {
  const mark = 50_000, step = 0.0025, mid = steps >> 1, first = mark * Math.exp(-step * (mid + 0.3)), hump = (far: number, peak: number): number => far < 0 ? (far > -3 ? 40 : 0) : 200 + 500 * Math.max(0, 5 - Math.abs(far - peak));
  const sell = Array.from({ length: steps }, (_, k) => hump(mid - k, 7)), buy = Array.from({ length: steps }, (_, k) => Math.round(hump(k - mid, 9) * tilt)), past: [number, number, number, number] = [150, 0, 0, 90];
  return { t, mark, first, step, sell, buy, past, unit: [...sell, ...buy, ...past].reduce((a, b) => a + b, 0) };
}

interface Said { text: string; x0: number; x1: number; y: number; ink: string; alpha: number }
interface Box { x: number; y: number; w: number; h: number; ink: string; alpha: number }
/** A drawing surface that notes the words and the boxes put on it, and the pictures; `letter`: a letter's width, 4.6 px at 10 px as the page's own type is, or wider as another language's words are longer. */
function surface(letter = 0.46) {
  const said: Said[] = [], boxes: Box[] = [], pictures: { x: number; y: number; w: number; h: number; of: object }[] = [], clips: [number, number, number, number][] = [], patterns: number[] = [], starts: number[] = [], ramps: [number, string][][] = [], state = { font: '10px x', fillStyle: '', strokeStyle: '', globalAlpha: 1, textAlign: 'left', textBaseline: 'top', lineWidth: 1, imageSmoothingEnabled: true }, kept: (typeof state)[] = [];
  const size = (): number => Number(/(\d+(?:\.\d+)?)px/.exec(state.font)?.[1] ?? 10), wide = (text: string): number => text.length * size() * letter; let path: [number, number, number, number] | null = null;
  const ctx = Object.assign(state, {
    canvas: {}, measureText: (text: string) => ({ width: wide(text) }), save: () => { kept.push({ ...state }); }, restore: () => { Object.assign(state, kept.pop()); },
    beginPath: () => { path = null; }, rect: (x: number, y: number, w: number, h: number) => { path = [x, y, w, h]; }, clip: () => { if (path) clips.push(path); },
    fillRect: (x: number, y: number, w: number, h: number) => { boxes.push({ x, y, w, h, ink: state.fillStyle, alpha: state.globalAlpha }); }, strokeRect: () => { /* a frame */ },
    fillText: (text: string, x: number, y: number) => { const w = wide(text), x0 = state.textAlign === 'right' ? x - w : state.textAlign === 'center' ? x - w / 2 : x; said.push({ text, x0, x1: x0 + w, y: state.textBaseline === 'top' ? y + 5 : y, ink: state.fillStyle, alpha: state.globalAlpha }); },
    moveTo: () => { /* a line */ }, lineTo: () => { /* its other end */ }, stroke: () => { /* drawn */ }, createPattern: () => { patterns.push(0); return { setTransform: (m: { e?: number }) => { starts.push(m.e ?? 0); } }; }, translate: () => { /* moved */ }, scale: () => { /* sized */ }, setLineDash: () => { /* whole lines */ }, fill: () => { /* filled */ }, createLinearGradient: () => { const stops: [number, string][] = []; ramps.push(stops); return { addColorStop: (at: number, ink: string) => { stops.push([at, ink]); } }; }, drawImage: (of: object, x: number, y: number, w: number, h: number) => { pictures.push({ of, x, y, w, h }); },
  });
  return { ctx: ctx as unknown as CanvasRenderingContext2D, said, boxes, pictures, clips, patterns, starts, ramps };
}
const measure = (text: string): number => text.length * 4.6;
const clash = (a: { x0: number; x1: number; y: number }, b: { x0: number; x1: number; y: number }): boolean => a.x0 < b.x1 - 0.5 && b.x0 < a.x1 - 0.5 && Math.abs(a.y - b.y) < 10;

/** The bars of a map at a zoom: `px`, the height of its lowest step, which is the map's thinnest; `off` moves the view. */
function laid(steps: number, px: number, o: { off?: number; phone?: boolean; map?: SkironMap } = {}) {
  const map = o.map ?? mapOf(steps), ph = 700, perPrice = px / (map.first * Math.expm1(map.step)), yOf = (price: number): number => ph / 2 + (o.off ?? 0) - (price - map.mark) * perPrice, x0 = 500, x1 = x0 + (o.phone ? BLOCK_W_PHONE : BLOCK_W);
  return { ...layBars(skironBars(map, skironJoin(map, perPrice)), { x0, x1, y0: 60, y1: ph - 40, ph, yOf, measure }), x0, x1, yOf, map, ph };
}
const longest = (l: ReturnType<typeof laid>): number => Math.max(...l.bars.filter(b => b.y1 > 60 && b.y0 < l.ph - 40).map(b => b.buy + b.sell));

test('the bars: as long as their share, both sides in one, scaled to the longest in view, none past the block, at every zoom and for both lengths of map', () => {
  for (const steps of [49, 50]) for (const phone of [false, true]) for (let px = 0.4; px < 60; px *= 1.13) {
    const l = laid(steps, px, { phone }), full = l.x1 - l.x0 - 3, most = longest(l); assert.ok(most <= full + 1e-9 && most >= full * 0.45 - 1e-9, `${steps} steps of ${px.toFixed(2)} px: ${most} of ${full}`);
    for (const b of l.bars) { assert.ok(b.y1 > b.y0); assert.ok(Math.abs(b.buy * (b.of.sell || 1) - b.sell * (b.of.buy || (b.sell ? 0 : 1))) < 1e-6 || b.of.sell === 0 || b.of.buy === 0); }
    // Side by side, no two over each other; at least 3 px a step with its gap.
    for (let i = 1; i < l.bars.length; i++) assert.ok(l.bars[i]!.y1 <= l.bars[i - 1]!.y0, `${px}`);
  }
  const l = laid(49, 14), one = l.bars.find(b => b.of.buy > 0.05)!, other = l.bars.find(b => b !== one && b.of.buy > 0.02)!; assert.ok(Math.abs(one.buy / other.buy - one.of.buy / other.of.buy) < 1e-9, 'twice the share, twice the length');
});

test('the scale holds still: neither a pan by a pixel, a zoom that rounds a bar otherwise, nor the next minute\'s map makes the bars jump', () => {
  for (const px of [11.3, 11.6, 11.9, 12.4, 12.9, 13.5]) {
    const lengths = Array.from({ length: 24 }, (_, i) => longest(laid(49, px, { off: i * 0.37 }))); assert.ok(Math.max(...lengths) - Math.min(...lengths) < 1e-9, `steps of ${px} px: ${Math.min(...lengths)} to ${Math.max(...lengths)}`);
    assert.ok(Math.abs(longest(laid(49, px, { map: mapOf(49, T + 60_000, 0.93) })) - lengths[0]!) < 1e-9);
  }
  assert.ok(longest(laid(49, 20)) > BLOCK_W - 4, 'where bars hold words the longest is as wide as the block'); assert.ok(longest(laid(49, 6)) < BLOCK_W - 20, 'where they do not, the words have room beside it');
  assert.ok(longest(laid(49, 6, { phone: true })) > BLOCK_W_PHONE - 4, 'a phone\'s block is too narrow for that: the bars have it all');
});

test('the longest bar of each side carries its share: on it, beside it, or not at all; never over another bar or another label', () => {
  let on = 0, beside = 0;
  for (const steps of [49, 50]) for (const phone of [false, true]) for (let px = 0.4; px < 60; px *= 1.09) for (const off of [0, 3.3, 140, -210]) {
    const l = laid(steps, px, { phone, off }), at = `${steps} steps of ${px.toFixed(2)} px, ${phone ? 'phone' : 'computer'}, ${off}`; assert.ok(l.labels.length <= 2);
    for (const n of l.labels) {
      assert.ok(n.right - n.w >= l.x0 && n.right <= l.x1, at); assert.ok(n.y - 6 >= 60 && n.y + 6 <= l.ph - 40, `${at}: clear of the head and the foot`);
      const under = l.bars.filter(b => b.y1 > n.y - 5 && b.y0 < n.y + 5);
      if (n.on) { on++; const own = under.filter(b => b[n.side] > 0); assert.equal(own.length, 1, `${at}: one bar under it`); const right = n.side === 'buy' ? l.x1 : l.x1 - own[0]!.buy; assert.ok(n.right <= right && n.right - n.w >= right - own[0]![n.side], at); }
      else { beside++; for (const b of under) assert.ok(n.right <= l.x1 - b.buy - b.sell, `${at}: beside every bar it stands by`); }
    }
    if (l.labels.length === 2) assert.ok(!clash(box(l.labels[0]!), box(l.labels[1]!)), at);
  }
  assert.ok(on > 50 && beside > 50, `${on} on their bars, ${beside} beside them`);
  const l = laid(49, 24); assert.deepEqual(l.labels.map(n => n.side).sort(), ['buy', 'sell']); assert.ok(l.labels.every(n => n.on), 'both on their bars where a step is 24 px high');
});
const box = (n: BlockLabel): { x0: number; x1: number; y: number } => ({ x0: n.right - n.w, x1: n.right, y: n.y });

test('a map with nothing in view, or nothing at all, draws no bar and no label', () => {
  const l = laid(49, 14, { off: 5_000 }); assert.equal(l.bars.length, 0); assert.deepEqual(l.labels, []);
  const none = mapOf(49), empty = { ...none, sell: none.sell.map(() => 0), buy: none.buy.map(() => 0), past: [none.unit, 0, 0, 0] as const }; const e = laid(49, 14, { map: empty as unknown as SkironMap });
  assert.ok(e.bars.every(b => b.buy === 0 && b.sell === 0)); assert.deepEqual(e.labels, []);
});

/** A block painted at a zoom, and what stands on it. */
function painted(o: { steps?: number; px?: number; now?: number; map?: SkironMap | null; phone?: boolean; under?: number | null; out?: number; name?: string; letter?: number } = {}) {
  const s = surface(o.letter), block = new SkironBlock(), map = o.map === undefined ? mapOf(o.steps ?? 49) : o.map, like = map ?? mapOf(49), ph = 700, perPrice = (o.px ?? 9) / (like.first * Math.expm1(like.step)), pw = 1_000, w = o.phone ? BLOCK_W_PHONE : BLOCK_W, x0 = pw - w + (o.out ?? 0);
  block.paint(s.ctx, { map, now: o.now ?? T + 60_000, name: o.name ?? 'Next hour', x0, x1: x0 + w, pw, ph, under: o.under ?? null, frame: undefined, yOf: price => ph / 2 - (price - like.mark) * perPrice, palette: p, board: new LabelBoard() });
  return { ...s, block, map: like, x0, x1: x0 + w, pw, ph, texts: s.said.map(t => t.text) };
}

test('its head says forced buying\'s share in the buy colour, its foot forced selling\'s in the sell colour, and the two make 100', () => {
  const b = painted(), head = b.said.find(t => /^\d+ %$/.test(t.text) && t.ink === p.bid)!, foot = b.said.find(t => /^\d+ %$/.test(t.text) && t.ink === p.ask)!; for (const words of ['Skiron', 'Next hour', 'forced buying', 'forced selling']) assert.ok(b.texts.join(' ').includes(words), words);
  const [name, hour] = b.said.filter(t => t.text === 'Skiron' || t.text === 'Next hour') as [Said, Said]; assert.deepEqual([name.text, hour.text], ['Skiron', 'Next hour']); assert.ok(name.y < hour.y && hour.y < head.y && name.x0 >= b.x0 + 6 + 14 + 3, 'its mark stands before the name');
  assert.ok(head.y < 80 && foot.y > b.ph - 40); assert.equal(Number.parseInt(head.text) + Number.parseInt(foot.text), 100);
  // Both sides in one bar: forced buying always next to the axis, forced selling after it.
  const bars = b.boxes.filter(x => (x.ink === p.bid || x.ink === p.ask) && x.h > 1), buy = bars.filter(x => x.ink === p.bid), sell = bars.filter(x => x.ink === p.ask); assert.ok(buy.length > 5 && sell.length > 5); for (const x of buy) assert.ok(Math.abs(x.x + x.w - b.x1) < 1e-9);
  for (const x of sell) { const beside = buy.find(y => y.y === x.y); assert.ok(Math.abs(x.x + x.w - (beside ? beside.x : b.x1)) < 1e-9); } assert.ok(sell.some(x => buy.some(y => y.y === x.y)), 'some have both');
  // Beyond the map's ends: said, with an arrow, and never drawn as a bar.
  assert.ok(b.texts.some(t => t.startsWith('↑ '))); assert.ok(b.texts.some(t => t.startsWith('↓ ')));
});

test('no two texts stand over each other and none leaves the block, at any zoom, late or not, on a computer and a phone', () => {
  for (const steps of [49, 50]) for (const phone of [false, true]) for (const now of [T + 60_000, T + 20 * 60_000]) for (const under of [null, 44]) for (const letter of [0.46, 0.62]) for (let px = 0.5; px < 50; px *= 1.21) {
    const b = painted({ steps, phone, now, under, px, letter }), at = `${steps} steps of ${px.toFixed(2)} px, ${phone ? 'phone' : 'computer'}, letters of ${letter}`;
    for (const t of b.said) assert.ok(t.x0 >= b.x0 && t.x1 <= b.x1 + 0.5, `${at}: "${t.text}" ${t.x0.toFixed(1)} to ${t.x1.toFixed(1)} of ${b.x0} to ${b.x1}`);
    b.said.forEach((t, i) => { for (const u of b.said.slice(i + 1)) assert.ok(!clash(t, u), `${at}: "${t.text}" over "${u.text}"`); });
  }
});

test('a late map is paler and says from when it is; one on its way keeps the block\'s place; nothing is drawn past the plot', () => {
  const alphaOf = (b: ReturnType<typeof painted>): number => b.boxes.find(x => x.ink === p.bid)!.alpha, now = painted(), late = painted({ now: T + 10 * 60_000 }); assert.ok(alphaOf(late) < alphaOf(now) * 0.6);
  assert.ok(!now.texts.join(' ').includes('late')); assert.match(late.texts.join(' '), /late · map from/); assert.ok(painted({ now: T + 10 * 60_000, phone: true }).texts.includes('late'));
  const wait = painted({ map: null }); assert.ok(wait.texts.includes('Next hour') && wait.texts.includes('Loading…')); assert.ok(!wait.boxes.some(x => x.ink === p.bid || x.ink === p.ask)); assert.equal(wait.block.at(300), null);
  assert.deepEqual(painted({ map: null, phone: true }).texts, ['…'], 'a phone\'s is too narrow for the word, which the legend says');
  const out = painted({ out: 40 }); assert.deepEqual(out.clips[0], [out.x0, 0, out.pw - out.x0, out.ph], 'half out of view with "now"');
  assert.deepEqual([now.boxes[0]!.x, now.boxes[0]!.w, now.boxes[0]!.h, now.boxes[0]!.ink], [now.x0, BLOCK_W, now.ph, p.bg], 'a plain ground, not the stripes');
});

test('what names itself at the plot\'s right end stops before the block; where there is none, everything stands as it did', () => {
  const pw = 1_000, ph = 600, edge = pw - BLOCK_W - 6, view = new View({ t0: T - 20 * HOUR, t1: T + 4 * HOUR, p0: 49_000, p1: 51_000 }), lists = { visible: () => [], shown: () => drawn, noteSize: null } as unknown as Parameters<typeof paintDrawings>[1];
  const line = (over: Partial<KeyLine>): KeyLine => ({ period: 'day', what: 'high', prev: true, price: 50_500, from: T - 10 * HOUR, to: T + 14 * HOUR, of: T - 34 * HOUR, window: 'd', ...over }), keys = [line({}), line({ price: 50_300, to: T - 4 * HOUR, reached: null }), line({ price: 50_100, to: T - 4 * HOUR })];
  const drawing = (kind: DrawKind, points: { t: number; p: number }[], over: Partial<Drawing>): Drawing => ({ ...newDrawing(kind, points), text: 'Mine', ...over }), drawn = [drawing('level', [{ t: T - 5 * HOUR, p: 49_800 }], { extendRight: true }), drawing('position', [{ t: T - 9 * HOUR, p: 49_500 }, { t: T + 3 * HOUR, p: 49_700 }, { t: T + 3 * HOUR, p: 49_300 }], { text: '' })];
  const ends = (at: number | undefined): Record<string, number> => {
    const s = surface(), ctx = Object.assign(s.ctx, { setLineDash: () => { /* dashes */ }, closePath: () => { /* a shape */ }, quadraticCurveTo: () => { /* a bell */ }, arc: () => { /* a dot */ }, fill: () => { /* filled */ } }), p0 = p as Parameters<typeof paintKeyLevels>[5], day = { prev: true, mid: true, open: true, sofar: true };
    paintKeyLevels(ctx, keys, view, pw, ph, p0, { on: true, day, week: day, month: day, untouched: true, labels: true, tags: true }, T, 'UTC', new LabelBoard(), ...(at === undefined ? [] : [at]));
    paintVwap(ctx, [{ kind: 'rolling', n: 7, points: [{ t: T - 9 * HOUR, vwap: 49_200, sd: 0 }, { t: T, vwap: 49_250, sd: 0 }], live: true, key: 'r' }], view, pw, ph, p0, { ...VWAP_DEFAULTS, on: true }, new LabelBoard(), [], ...(at === undefined ? [] : [at]));
    paintDrawings(ctx, lists, { x: q => view.xOf(q, pw), y: q => view.yOf(q, ph), t: x => view.tOf(x, pw), p: y => view.pOf(y, ph), w: pw, h: ph, ...(at === undefined ? {} : { edge: at }) }, p0);
    return Object.fromEntries(s.said.map(x => [x.text, Math.round(x.x1)]));
  };
  const free = ends(undefined), beside = ends(edge), names = Object.keys(free); assert.ok(names.length >= 7, names.join(', ')); assert.deepEqual(Object.keys(beside), names, 'none is lost');
  // A position's words stand in the middle of the part of its box that is free, so they move with it.
  const fixed = names.filter(n => !/^(Target|Stop|Short)/.test(n)); assert.deepEqual(fixed.filter(n => free[n]! > edge), fixed.filter(n => free[n]! !== beside[n]!), 'of the rest only what stood there gives way'); assert.ok(fixed.filter(n => free[n]! > edge).length >= 4); for (const n of names) assert.ok(beside[n]! <= edge, `${n} ends at ${beside[n]}`);
  // Where they stood before there was a block: at the plot's end, or at the line's own.
  const at = (price: string): number => free[names.find(n => n.startsWith(`PDH ${price}`))!]!; assert.deepEqual([at('50,500'), at('50,300'), at('50,100'), free.Mine], [pw - 6, pw - 6, Math.round(view.xOf(T - 4 * HOUR, pw)) - 6, pw - 6]);
});

test('a script\'s label at the newest candle stops before the block, one it draws ahead keeps its moment, and without a block both stand as they did', () => {
  const pw = 1_000, edge = 920, at = (cx: number, end?: number): MarkBox => {
    const s = surface(), told: MarkBox[] = [], ctx = Object.assign(s.ctx, { roundRect: () => { /* a plate */ }, fill: () => { /* filled */ } });
    paintPlot({ ctx, x: t => t, barW: 10, tf: 10, time: Float64Array.from([cx - 5]), from: 0, to: 0, top: 0, height: 100, w: pw, color: '#888', up: '#0a0', down: '#a00', marks: b => { told.push(b); }, ...(end === undefined ? {} : { edge: end }) },
      { kind: 'mark', title: '', style: { shape: 'label', position: 'above' }, fields: { value: Float64Array.from([50]) }, colors: null, texts: ['a label of some length'], tips: null }, { min: 0, max: 100, margins: { top: 0, bottom: 0 } });
    assert.equal(told.length, 1); return told[0]!;
  };
  const free = at(910), beside = at(910, edge); assert.ok(Math.abs(free.x + free.w / 2 - 910) < 1e-9 && free.x + free.w > edge, 'over its candle where nothing stands beside it'); assert.ok(Math.abs(beside.x + beside.w - edge) < 1e-9); assert.equal(beside.w, free.w);
  assert.deepEqual(at(950, edge), at(950), 'ahead of now: where the script put it'); assert.deepEqual(at(500, edge), at(500));
});

test('the pointer reads the bar under it, the gap below a bar included, and what lies past the map\'s ends', () => {
  for (const steps of [49, 50]) {
    const b = painted({ steps, px: 5 }), hit = b.block.at(300); assert.ok(hit && 'bar' in hit);
    if (hit && 'bar' in hit) { const y = hit.y1; const below = b.block.at(y); assert.ok(below && 'bar' in below && below.bar === hit.bar); assert.ok(hit.y0 <= 300 && hit.y1 >= 300); }
    const all: SkironBar[] = []; for (let y = 0; y < b.ph; y++) { const at = b.block.at(y); assert.ok(at); if (at && 'bar' in at && !all.includes(at.bar)) all.push(at.bar); } assert.equal(all.reduce((n, x) => n + x.k1 - x.k0, 0), steps, 'every step of it can be read');
    const above = b.block.at(1), under = b.block.at(b.ph - 1); assert.ok(above && 'past' in above && above.past === 'above'); assert.ok(under && 'past' in under && under.past === 'below');
    b.block.rest(); assert.equal(b.block.at(300), null);
  }
});

/** A canvas of the page's for the pictures of days, whose pixels can be read back. */
function withPictures<R>(run: (made: { data: Uint8ClampedArray | null; puts: number }[]) => R): R {
  const made: { data: Uint8ClampedArray | null; puts: number }[] = [], had = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const createElement = (): object => { const c = { width: 0, height: 0, data: null as Uint8ClampedArray | null, puts: 0, getContext: () => ({ createImageData: (w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }), putImageData: (image: { data: Uint8ClampedArray }) => { c.data = image.data.slice(); c.puts++; if (c.puts === 1) made.push(c); }, beginPath: () => { /* a line of the hatch */ }, moveTo: () => { /* from */ }, lineTo: () => { /* to */ }, stroke: () => { /* drawn */ } }) }; return c; };
  Object.defineProperty(globalThis, 'document', { value: { createElement }, configurable: true, writable: true });
  try { return run(made); } finally { if (had) Object.defineProperty(globalThis, 'document', had); else delete (globalThis as { document?: unknown }).document; }
}
const name = (t: number): string => new Date(t).toISOString().slice(0, 10);
/** Three days of made-up maps, 49 and 50 steps by turns, one hour of the middle day without one. */
function past(state: 'ready' | 'loading' | 'failed' = 'ready') {
  const asked: string[][] = [], held = new Map<string, SkironDay>(); if (state === 'ready') for (let d = D0 - 2 * DAY; d <= D0; d += DAY) held.set(name(d), { day: name(d), maps: Array.from({ length: 24 }, (_, h) => mapOf(49 + h % 2, d + h * HOUR)).filter(m => m.t !== D0 - DAY + 5 * HOUR), none: d === D0 - DAY ? [d + 5 * HOUR] : [] });
  const days: PastDays = { get: d => held.get(d) ?? null, state: d => held.has(d) ? 'ready' : state, want: list => { asked.push([...list]); } }; return { asked, held, past: new SkironPast(days) };
}
const frame = (t0: number, hours: number, more: Partial<PastFrame> = {}): PastFrame => ({ view: { t0, t1: t0 + hours * HOUR, p0: 47_500, p1: 52_500 }, pw: 1_000, ph: 700, dpr: 1, now: D0 + 23 * HOUR, palette: p, across: () => [], ...more });

test('the past hours: a column an hour, tinted in the colour of the side with more; a pan draws the pictures it has', () => {
  withPictures(made => {
    const x = past(), s = surface(), f = frame(D0 - 40 * HOUR, 48); x.past.paint(s.ctx, f); assert.deepEqual(x.asked[0], [name(D0 - 2 * DAY), name(D0 - DAY), name(D0)], 'the days in view, no other'); assert.equal(x.past.said.state, 'drawn');
    const n = made.length, puts = made.reduce((a, c) => a + c.puts, 0); assert.ok(n > 0 && s.pictures.length === n);
    // Nothing right of now, whatever the pictures hold.
    assert.deepEqual(s.clips[0], [0, 0, 1_000, 700]); const later = surface(); x.past.paint(later.ctx, frame(D0, 48)); assert.ok(Math.abs(later.clips[0]![2] - 23 / 48 * 1_000) < 1e-6);
    // Pixels: the sell colour below the price, the buy colour above it, none grey.
    const inks = new Set<string>(); for (const c of made) for (let i = 0; i < c.data!.length; i += 4) if (c.data![i + 3]) inks.add([c.data![i], c.data![i + 1], c.data![i + 2]].join()); const rgbOf = (hex: string): string => [1, 3, 5].map(i => Number.parseInt(hex.slice(i, i + 2), 16)).join(); assert.deepEqual([...inks].sort(), [rgbOf(p.bid), rgbOf(p.ask)].sort());
    const before = made.length; for (let i = 1; i <= 20; i++) x.past.paint(surface().ctx, frame(D0 - 40 * HOUR + i * 60_000, 48)); assert.equal(made.length, before, 'a pan makes no picture'); assert.equal(made.reduce((a, c) => a + c.puts, 0) - puts, made.slice(n).reduce((a, c) => a + c.puts, 0), 'nor paints one again');
    x.past.paint(surface().ctx, { ...f, palette: dark }); assert.ok(made.reduce((a, c) => a + c.puts, 0) > puts, 'another theme\'s colours are other pictures');
  });
});

test('an hour without a map is hatched; days on their way, or not to be had, say so and tint nothing', () => {
  withPictures(() => {
    const x = past(), s = surface(), hatched = (of: ReturnType<typeof surface>): number[][] => of.boxes.filter(b => typeof b.ink === 'object').map(b => [b.x, b.w, b.h]), px = 1_000 / 48; x.past.paint(s.ctx, frame(D0 - 40 * HOUR, 48));
    assert.deepEqual(hatched(s), [[Math.round(21 * px), Math.round(22 * px) - Math.round(21 * px), 700]], 'the one hour, from top to foot'); const whole = surface(); x.past.paint(whole.ctx, frame(D0, 12)); assert.deepEqual(hatched(whole), []);
    // It moves with the chart, and is drawn once.
    const moved = surface(); x.past.paint(moved.ctx, frame(D0 - 41 * HOUR, 48)); assert.equal(moved.patterns.length, 0); const by = hatched(moved)[0]![0]! - hatched(s)[0]![0]!, at = (s.starts[1]! - s.starts[0]! - by) % 8; assert.equal(s.starts.length, 2); assert.ok(Math.min(Math.abs(at), 8 - Math.abs(at)) <= 1, `${at}`);
    for (const [state, says] of [['loading', 'loading'], ['failed', 'failed']] as const) { const y = past(state), t = surface(); y.past.paint(t.ctx, frame(D0 - 40 * HOUR, 48)); assert.equal(y.past.said.state, says); assert.equal(t.pictures.length, 0); }
    const early = past(), e = surface(); early.past.paint(e.ctx, frame(SKIRON_FIRST - 9 * DAY, 48)); assert.deepEqual(early.asked[0], []); assert.equal(early.past.said.state, 'empty'); assert.equal(e.pictures.length, 0);
  });
});

test('where an hour is thinner than 2 px nothing is tinted or asked for: the chart says to zoom in, clear of what is drawn there', () => {
  withPictures(() => {
    const x = past(), s = surface(), hours = 1_000 / HOUR_LEAST_PX; x.past.paint(s.ctx, frame(D0 - hours * HOUR, hours * 1.01, { across: () => [[256, 336]] })); assert.deepEqual(s.said.map(t => t.text), ['Zoom in to see the hourly maps']); assert.equal(s.pictures.length, 0); assert.equal(x.asked.length, 0); assert.equal(x.past.said.state, 'narrow');
    assert.ok(s.said[0]!.y + 10 < 256 || s.said[0]!.y - 10 > 336); const y = surface(); x.past.paint(y.ctx, frame(D0 - hours * HOUR, hours * 0.99)); assert.equal(y.said.length, 0); assert.equal(x.past.said.state, 'drawn');
  });
});

test('one scale for the whole view, whatever is panned into it, and a step is read as it is drawn', () => {
  withPictures(() => {
    const x = past(); x.past.paint(surface().ctx, frame(D0 - 40 * HOUR, 48)); const top = x.past.said.top; x.past.paint(surface().ctx, frame(D0 - 30 * HOUR, 48)); assert.equal(x.past.said.top, top); assert.ok(top > 0 && top <= 1);
    const m = x.past.mapAt(D0 + HOUR + 1, D0 + 23 * HOUR); assert.ok(m && m !== 'gap'); const near = x.past.stepAt(m, m.mark * 1.01)!; assert.equal(near.k1 - near.k0, 1); assert.equal(x.past.stepAt(m, m.first - 1), null);
    x.past.paint(surface().ctx, frame(D0 - 40 * HOUR, 48, { view: { t0: D0 - 40 * HOUR, t1: D0 + 8 * HOUR, p0: 20_000, p1: 80_000 } })); const wide = x.past.stepAt(m, m.mark * 1.01)!; assert.equal(wide.k1 - wide.k0, 4, 'zoomed out, steps are joined there too');
  });
});

test('the legend: the fullest line that fits, the share in its side\'s colour, the "?" after it, and over the past the scale both sides share', () => {
  const words = legendWords({ state: 'ready', map: mapOf(49), now: T + 60_000, then: false }), whys: number[][] = [], ask = (room: number, more: Partial<SkironLegend> = {}) => { const s = surface(), block = skironLegend(s.ctx, { room, palette: p, words, past: null, why: (x, y) => { whys.push([x, y]); }, ...more }); block.paint(s.ctx, 10, 20); return { ...s, block }; };
  const wide = ask(900), line = wide.said.map(t => t.text).join(''); assert.equal(line.replace(words.share, '') .length + words.share.length, words.texts[0]!.length); assert.equal(wide.said.find(t => t.text === words.share)!.ink, words.side === 'buy' ? p.bid : p.ask);
  const end = Math.max(...wide.said.map(t => t.x1)); assert.ok(whys.at(-1)![0]! > end && whys.at(-1)![0]! < end + WHY_W);
  for (const room of [900, 420, 330, 260, 200, 150]) { const r = ask(room); assert.ok(r.block.width <= Math.max(120, room - 14) + 0.5, `${room}: ${r.block.width}`); assert.ok(r.said.every(t => t.x1 <= 10 + r.block.width + 0.5)); }
  const maps = ask(900, { past: { top: 0.12, state: 'drawn' } }); assert.ok(maps.block.height > wide.block.height); assert.ok(maps.said.some(t => t.text === '≥ 12 % forced buying') && maps.said.some(t => t.text === 'forced selling ≥ 12 %')); const stops = maps.ramps[0]!, half = stops.length / 2, rgbOf = (hex: string): string => `rgba(${[1, 3, 5].map(i => Number.parseInt(hex.slice(i, i + 2), 16)).join()},`, dark = (ink: string): number => Number(ink.split(',')[3]!.slice(0, -1));
  assert.equal(maps.ramps.length, 1); assert.ok(stops.slice(0, half).every(([at, ink]) => at <= 0.5 && ink.startsWith(rgbOf(p.ask))) && stops.slice(half).every(([at, ink]) => at >= 0.5 && ink.startsWith(rgbOf(p.bid))), JSON.stringify(stops));
  assert.deepEqual(stops.map(([, ink]) => dark(ink)), stops.map(([, ink]) => dark(ink)).reverse(), 'both sides by one measure'); assert.ok(dark(stops[0]![1]) > 0.5 && dark(stops[half]![1]) === 0);
  assert.ok(ask(900, { past: { top: 0, state: 'loading' } }).said.some(t => t.text === 'Loading the hourly maps…')); assert.ok(ask(900, { past: { top: 0, state: 'failed' } }).said.some(t => t.text === 'The hourly maps cannot be loaded right now'));
  const same = { room: 640, palette: p, words, past: null, why: null }, s = surface(); assert.equal(skironLegend(s.ctx, same), skironLegend(s.ctx, { ...same }), 'laid out once: the pointer\'s layer asks at every move');
});
