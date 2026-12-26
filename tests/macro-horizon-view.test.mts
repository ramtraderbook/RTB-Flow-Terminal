// Horizon on the chart (macro/horizon-view.ts, macro/horizon-paint.ts), its key in the bar and its card: who sees what, and when. Every number here is made up.
import test from 'node:test';
import type { Members } from '../src/app/macro/horizon-view.ts';
import assert from 'node:assert/strict';
import { FakeElement, FakeEvent, FakePage } from './fake-dom.mts';
import { startDevice } from '../src/app/device.ts';
import { DAY } from '../src/app/macro/candles.ts';
import type { Pointer } from '../src/app/macro/chart.ts';
import { macroPrice } from '../src/app/macro/dates.ts';
import { FAR, LINES, dayAfter, pricesOn, readHorizon, type HorizonFile, type Line } from '../src/app/macro/horizon-file.ts';
import { bandOf, fanPaths, placeMarks, pricesSaid, three, type Mark } from '../src/app/macro/horizon-paint.ts';
import type { MacroPage } from '../src/app/macro/page.ts';
import { MacroView } from '../src/app/macro/scale.ts';
import { MacroStore, type MacroCoin } from '../src/app/macro/state.ts';
import { HORIZON_SECTION, setHorizonEntForTests } from '../src/app/plus/config.ts';
import { PALETTES } from '../src/app/theme.ts';

const { HorizonView, saidOf } = await import('../src/app/macro/horizon-view.ts'), { HorizonKey } = await import('../src/app/macro/horizon-key.ts'), { heldSaid, openHorizon } = await import('../src/app/macro/horizon-card.ts');
// As it is where Plus opens it: what a visitor sees of it is asked below. The last test is of the other way.
setHorizonEntForTests(10);
const { MacroChart } = await import('../src/app/macro/chart.ts'), { AheadView } = await import('../src/app/macro/ahead-view.ts'), { GAUGE_LOOK } = await import('../src/app/macro/meter.ts');

/** Made from yesterday's close at $1,000, each line growing evenly by its own rate. */
const END = Math.floor(Date.now() / DAY) * DAY, RATE: Record<Line, number> = { p10: -0.004, p25: -0.002, p50: 0.0005, p75: 0.002, p90: 0.004 }, line = (rate: number): number[] => Array.from({ length: 146 }, (_, i) => 1000 * Math.exp(rate * 5 * (i + 1)));
const record = { from: '2001-01-01', to: '2009-12-31', wide: 90, narrow: 60, rows: [{ days: 20, wide: 96, narrow: 72 }, { days: 100, wide: 87, narrow: 58 }, { days: 730, wide: 43, narrow: 22 }] }, MEASURED = ['96', '72', '87', '58', '43', '22'];
const raw = (over: object = {}): object => ({ v: 1, asOf: END, close: 1000, step: 5, ...Object.fromEntries(LINES.map(k => [k, line(RATE[k])])), trust: 'full', record, ...over });
const none = { p10: undefined, p25: undefined, p50: undefined, p75: undefined, p90: undefined }, file = (over: object = {}): HorizonFile => readHorizon(JSON.parse(JSON.stringify(raw(over))))!;
const FULL = file(), THIN = file({ trust: 'thin', p10: undefined, p90: undefined }), NONE = file({ trust: 'none', ...none }), when = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(END - DAY);

/** A page of the Macro view as far as Horizon asks for one: a chart of 1,000 px, the last 400 days in its left half. */
interface Stand { view: InstanceType<typeof HorizonView>; page: { coin: MacroCoin; asOf: number | null; chart: { flat: number; view: MacroView } & Record<string, unknown> } & Record<string, unknown>; store: MacroStore; row: FakeElement; went: [number, number][]; plus: (string | undefined)[]; about: number; member: (pass: string | null) => void }
function stand(pass: string | null = 'A'): Stand {
  const store = new MacroStore(), went: [number, number][] = [], plus: (string | undefined)[] = [], heard = new Set<() => void>(), v = new MacroView({ t0: END + DAY - 800 * DAY, t1: END + DAY + 800 * DAY, p0: 100, p1: 10_000 }), row = document.createElement('div') as unknown as FakeElement; row.hidden = true;
  const chart = { flat: 0, view: v, plotW: 1000, plotH: 400, endRoom: 12, striped: false, legendRight: 0, legendBottom: 0, go: (t0: number, t1: number) => { went.push([t0, t1]); v.t0 = t0; v.t1 = t1; } };
  const page = { coin: 'BTC' as MacroCoin, shown: true, asOf: null as number | null, chart, days: { from: END - 3000 * DAY, n: 3001 }, settings: store, palette: PALETTES.daylight, horizonLine: row, about: () => { out.about++; }, refresh: () => { view.refresh(); }, inGuide: () => document.createElement('button') };
  const members: Members = { pass: (_now, ent = 10) => ent > 10 && pass === 'plus' ? null : pass, refused: () => {}, levelsUrl: () => 'https://levels.example/v1/btc/liquidations.json', near: () => null, listen: f => { heard.add(f); }, seePlus: (_, section) => { plus.push(section); } };
  const view = new HorizonView(page as unknown as MacroPage, members); store.subscribe(() => view.refresh());
  const out: Stand = { view, page, store, row, went, plus, about: 0, member: next => { pass = next; for (const f of heard) f(); } }; return out;
}
/** A page without a browser, whose service answers with `answer`; what is painted goes nowhere, and nothing moves by itself. */
async function withPage(answer: () => { status: number; body: unknown }, run: () => Promise<void> | void, slim = false): Promise<void> {
  const pg = new FakePage(), done = pg.install(), proto = FakeElement.prototype as unknown as Record<string, unknown>, g = globalThis as Record<string, unknown>, window = g.window as Record<string, unknown>, had = new Map<string, unknown>(), put = (name: string, v: unknown): void => { had.set(name, g[name]); g[name] = v; };
  proto.getContext = () => new Proxy({}, { get: (_, k) => k === 'measureText' ? (s: string) => ({ width: s.length * 6 }) : () => ({}), set: () => true }); const media = (q: string): object => ({ matches: q.includes('reduce') || (slim && q.includes('coarse')), addEventListener() {}, removeEventListener() {} });
  put('matchMedia', window.matchMedia = media); put('cancelAnimationFrame', clearTimeout); put('innerWidth', slim ? 390 : 1600); put('innerHeight', slim ? 844 : 900); put('screen', {}); window.addEventListener = window.removeEventListener = () => {}; startDevice();
  put('Path2D', class { moveTo() {} lineTo() {} closePath() {} addPath() {} }); put('fetch', async () => { const a = answer(); return new Response(JSON.stringify(a.body), { status: a.status, headers: { 'content-type': 'application/json' } }); });
  try { await run(); } finally { proto.getContext = undefined; for (const [name, v] of had) g[name] = v; done(); }
}
const settled = async (): Promise<void> => { for (let i = 0; i < 6; i++) await new Promise(r => setTimeout(r, 0)); };
const good = (): { status: number; body: unknown } => ({ status: 200, body: raw() }), at = (x: number, y: number, region: Pointer['region'] = 'plot'): Pointer => ({ x, y, region } as Pointer);
/** The place of a day after the close, and of a price, on that chart. */
const xOf = (s: Stand, n: number): number => s.page.chart.view.xOf(dayAfter(FULL, n) + DAY / 2, 1000), yOf = (s: Stand, p: number): number => s.page.chart.view.yOf(p, 400);

test('the row says the close it is from and how far it is to be trusted; pointed at, the two ranges of that day', () => {
  const words = (f: HorizonFile, late = false, p: Parameters<typeof saidOf>[1] = null, slim = false): string => saidOf(f, p, late, END, slim).words.map(w => w.lit ? `[${w.text}]` : w.text).join(' · ');
  assert.equal(words(FULL), `from the close of ${when}`); assert.equal(words(file({ trust: 'limited' })), `from the close of ${when} · Limited trust today`); assert.equal(words(FULL, true), `from the close of ${when} · late`); assert.equal(words(THIN), `from the close of ${when} · Little to go on today: inner range only`);
  assert.equal(words(NONE), 'No Horizon today: too little to go on'); assert.equal(saidOf(NONE, null, false, END).named, false, 'which names itself');
  const p = pricesOn(FULL, 100)!, money = (k: Line): string => macroPrice(three(p[k]!)), inner = `inner range ${money('p25')} to ${money('p75')}`, outer = `outer range ${money('p10')} to ${money('p90')}`, on = (band: 'wide' | 'narrow' | null) => ({ n: 100, x: 5, band });
  assert.equal(words(FULL, true, on('narrow')), `100 days after the close of ${when} · [${inner}, middle ${money('p50')}] · ${outer}`); assert.equal(words(FULL, false, on('wide')), `100 days after the close of ${when} · ${inner}, middle ${money('p50')} · [${outer}]`); assert.match(words(FULL, false, { n: 1, x: 5, band: null }), /^1 day after/);
  assert.ok(!words(THIN, false, on('narrow')).includes('outer'));
  // A phone's row has the range under the finger alone; outside both, the outer one.
  assert.equal(words(FULL, false, on('narrow'), true), `100 days after the close of ${when} · [${inner}]`); assert.equal(words(FULL, false, on(null), true), `100 days after the close of ${when} · ${outer}`); assert.equal(words(THIN, false, on(null), true), `100 days after the close of ${when} · ${inner}`);
});
test('a price is in the inner range, in the outer one or beyond both', () => { const p = pricesOn(FULL, 200)!; assert.deepEqual([p.p10! * 0.99, p.p10! * 1.01, p.p25! * 1.01, p.p50!, p.p75! * 1.01, p.p90! * 1.01].map(q => bandOf(p, q)), [null, 'wide', 'narrow', 'narrow', 'wide', null]); assert.equal(bandOf(pricesOn(THIN, 200)!, p.p75! * 1.01), null); });
test('beside the line through the fan prices stand 14 px apart at the least, the outer edges before the rest', () => {
  assert.deepEqual(pricesSaid({ p10: 300, p25: 250, p50: 200, p75: 150, p90: 100 }, 400), ['p10', 'p90', 'p50', 'p25', 'p75']); assert.deepEqual(pricesSaid({ p10: 210, p25: 205, p50: 200, p75: 195, p90: 190 }, 400), ['p10', 'p90']); assert.deepEqual(pricesSaid({ p10: 230, p25: 215, p50: 200, p75: 185, p90: 170 }, 400), ['p10', 'p90', 'p50', 'p25', 'p75']);
  assert.deepEqual(pricesSaid({ p10: 500, p25: 215, p50: 200, p75: 185, p90: -4 }, 400), ['p50', 'p25', 'p75'], 'none beyond the plot');
});
test('the record at the fan’s edge: the year’s figure at every zoom, the nearer ones as there is room, and none on another or on the legend', () => {
  const marks = (px: number, y = 200): Mark[] => [30, 90, 182, 365].map(days => ({ days, x: 300 + days * px, y: y - days * 0.2, whole: ['62 of 100 ended inside', 'aims at 90'], short: ['62 of 100', 'aims at 90'], wide: 120, narrow: 50 })), room = { today: 300, right: 900, h: 400 }, said = (px: number, free: Parameters<typeof placeMarks>[2] = [], right = 900): string[] => placeMarks(marks(px), { ...room, right }, free).map(t => `${t.days}${t.said === t.whole ? '' : ' in short'}`);
  assert.deepEqual(said(3, [], 1500), ['365', '182', '90', '30 in short']); assert.deepEqual(said(1.6), ['365', '182', '90']); assert.deepEqual(said(0.6), ['365', '182 in short']); assert.deepEqual(said(0.05), ['365 in short'], 'where there is no more room, in short'); for (const px of [0.02, 0.1, 0.4, 0.9, 1.6]) {
    const tags = placeMarks(marks(px), room); assert.equal(tags[0]!.days, 365, `${px}`); assert.equal(tags[0]!.said, 365 * px < 120 ? tags[0]!.short : tags[0]!.whole); for (const a of tags) for (const b of tags) if (a !== b) assert.ok(a.box.x + a.box.w <= b.box.x || b.box.x + b.box.w <= a.box.x || a.box.y + a.box.h <= b.box.y || b.box.y + b.box.h <= a.box.y, `${a.days} on ${b.days} at ${px}`);
    for (const t of tags) if (t.days !== 365) assert.ok(t.box.x >= room.today, 'right of today'); if (60 * px < 60) assert.ok(!tags.some(t => t.days === 30), 'the nearest waits until it is clear of the next');
  }
  const legend = { x: 0, y: 0, w: 620, h: 400 }; assert.deepEqual(said(1.6, [legend]), ['365'], 'none on the legend');
  assert.equal(placeMarks(marks(3), room).some(t => t.days === 365), false, 'a year that is out of sight is not said'); assert.equal(placeMarks(marks(1.7), { ...room, end: 930 })[0]!.box.x + 120, 900, 'one under the words at the end of a phone’s chart is said beside them'); assert.ok(placeMarks(marks(1.6, 40), room)[0]!.box.y >= 2, 'the year’s stays in the plot');
});
test('small in the bar it fills its window, with a hair at the price it starts from', () => {
  const p = fanPaths(FULL, 52, 24)!, ys = (d: string): number[] => [...d.matchAll(/[ML][\d.]+ ([\d.]+)/g)].map(m => Number(m[1])); assert.ok(Math.min(...ys(p.wide)) >= 1.9 && Math.max(...ys(p.wide)) <= 22.1); assert.ok(p.now > 4 && p.now < 20); assert.ok(Math.min(...ys(p.narrow)) > Math.min(...ys(p.wide))); assert.equal(fanPaths(THIN, 52, 24)!.wide, ''); assert.equal(fanPaths(NONE, 52, 24), null);
});

test('without a pass nothing is drawn, said or asked for, whatever is set', () => withPage(() => assert.fail('nothing is asked for'), async () => {
  const { view, store, row } = stand(null); store.set({ horizon: { on: true } }); view.refresh(); await settled(); assert.equal(view.offered, true, 'its window stands in the bar'); assert.equal(view.state, 'locked'); assert.equal(view.on, false); assert.equal(view.drawn, null); assert.equal(view.said, null); assert.equal(view.least, 0); assert.equal(row.hidden, true);
}));
test('switched on it keeps two years of room from the first, and is drawn once it is here; gone with the pass', () => withPage(good, async () => {
  const s = stand(), { view, store, row } = s; view.refresh(); await settled(); assert.equal(view.state, 'ready'); assert.equal(view.drawn, null, 'off until it is switched on'); assert.equal(view.least, 0); assert.equal(row.hidden, true);
  view.set(true); assert.equal(store.state.horizon.on, true); assert.ok(view.drawn); assert.equal(view.least, FAR); assert.equal(row.hidden, false); assert.match(row.textContent, new RegExp(`^Horizonfrom the close of ${when}`)); const r = view.reach(END, END + 800 * DAY)!; assert.ok(Math.abs(r.hi / (1000 * Math.exp(0.004 * 730)) - 1) < 1e-6); assert.equal(view.reach(END - 90 * DAY, END - 9 * DAY), null);
  const early = stand(); early.store.set({ horizon: { on: true } }); assert.equal(early.view.state, 'loading'); assert.equal(early.view.least, FAR, 'nothing moves when it comes'); assert.match(early.row.textContent, /Loading/); await settled(); assert.ok(early.view.drawn);
  s.member(null); assert.equal(view.drawn, null); assert.equal(view.least, 0); assert.equal(row.hidden, true);
}));
test('it speaks of today alone, in dollars, and of Bitcoin', () => withPage(good, async () => {
  const { view, page, row } = stand(); view.set(true); await settled(); page.asOf = 2000; view.refresh(); assert.equal(view.drawn, null); assert.equal(view.least, 0); assert.equal(row.textContent.replace('See two years ahead', '').replace('×', ''), 'HorizonHorizon is made for today only'); assert.equal(row.querySelector('.mc-hz-name')!.hidden, true, 'which names itself'); assert.equal(row.querySelector('.mc-by')!.hidden, true);
  page.asOf = null; page.chart.flat = 1; view.refresh(); assert.equal(view.drawn, null); assert.match(row.textContent, /Horizon is drawn in dollars only/); page.chart.flat = 0; view.refresh(); assert.ok(view.drawn);
  page.coin = 'ETH'; view.refresh(); assert.equal(view.offered, false); assert.equal(view.on, false); assert.equal(view.said, null); assert.equal(row.hidden, true); assert.equal(view.least, 0);
}));
test('it is painted where its days are in view, and never on the course’s plain chart', () => withPage(good, async () => {
  const { view, page } = stand(); view.set(true); await settled(); let strokes = 0; const g = new Proxy({}, { get: (_, k) => k === 'measureText' ? (s: string) => ({ width: s.length * 6 }) : () => { strokes++; return {}; }, set: () => true }), v = page.chart.view, room = { view: v, w: 1000, h: 400, axisX: 1000, axisW: 60, days: page.days, p: PALETTES.daylight, narrow: false };
  const painted = (r: object = room): boolean => { strokes = 0; view.behind(g as never, r as never); return strokes > 0; }; assert.ok(painted()); assert.ok(!painted({ ...room, view: new MacroView({ t0: END - 900 * DAY, t1: END - 30 * DAY, p0: 100, p1: 10_000 }) })); page.chart.plain = true; assert.ok(!painted()); page.chart.plain = false; assert.ok(painted());
}));
test('too little to go on: no fan and no room for one, and the row says so; a service without one says that', () => withPage(() => ({ status: 200, body: raw({ trust: 'none', ...none }) }), async () => {
  const { view, row } = stand(); view.set(true); await settled(); assert.ok(view.file); assert.equal(view.drawn, null); assert.equal(view.least, 0); assert.match(row.textContent, /No Horizon today: too little to go on/); view.lookAhead();
}).then(() => withPage(() => ({ status: 404, body: null }), async () => { const { view, row } = stand(); view.set(true); await settled(); assert.equal(view.state, 'absent'); assert.equal(view.least, 0); assert.match(row.textContent, /has no Horizon yet/); })));
test('“See two years ahead” puts today at the left third and both years in view, and is gone while it stands there', () => withPage(good, async () => {
  const s = stand(), { view, row, went } = s, key = (): FakeElement => row.querySelector('.mc-by')!; view.set(true); await settled(); assert.equal(key().hidden, false); assert.equal(key().textContent, 'See two years ahead'); key().click(); assert.equal(went.length, 1); const v = s.page.chart.view;
  assert.ok(Math.abs(v.xOf(END + DAY, 1000) - 1000 / 3) < 0.5, 'today'); assert.ok(Math.abs(v.xOf(dayAfter(FULL, FAR + 1), 1000) - 988) < 0.5, 'the last day stands clear of the edge'); view.say(); assert.equal(key().hidden, true); v.t0 -= 200 * DAY; view.say(); assert.equal(key().hidden, false);
}));
test('asked for from outside before it is here, the way ahead is shown when it comes', () => withPage(good, async () => {
  const { view, went, store } = stand(); view.show(); assert.equal(store.state.horizon.on, true); assert.equal(went.length, 0); await settled(); assert.equal(went.length, 1); view.refresh(); assert.equal(went.length, 1, 'once'); view.show(); assert.equal(went.length, 2, 'and at once when it is here');
  const left = stand(); left.view.show(); left.view.quiet(); await settled(); assert.equal(left.went.length, 0, 'not when the page was left meanwhile');
}));
test('right of today the row gives the day pointed at; left of it, off the plot and without a pointer it does not', () => withPage(good, async () => {
  const s = stand(), { view, row } = s; view.set(true); await settled(); const lit = (): string => row.querySelectorAll('b').map(b => b.textContent).join(); view.heed(at(xOf(s, 100), yOf(s, 1000)), null); assert.ok(view.pointed); assert.match(row.textContent, /100 days after the close/); assert.match(lit(), /^inner range/); assert.equal(row.querySelector('.mc-by')!.hidden, true);
  const p = pricesOn(FULL, 200)!; view.heed(at(xOf(s, 200), yOf(s, (p.p75! + p.p90!) / 2)), null); assert.match(lit(), /^outer range/); view.heed(at(xOf(s, 200), yOf(s, p.p90! * 1.2)), null); assert.equal(lit(), ''); assert.match(row.textContent, /200 days/);
  for (const q of [at(xOf(s, -40), 200), at(1010, 200, 'axis'), at(700, 200, 'ladder'), at(xOf(s, 760), 200), null]) { view.heed(q, null); assert.equal(view.pointed, false, JSON.stringify(q)); assert.match(row.textContent, /from the close of/); }
  // A price that is supposed on a day to come speaks where no pointer does.
  view.heed(null, { at: dayAfter(FULL, 60), price: 1000 }); assert.match(row.textContent, /60 days after/); view.heed(at(xOf(s, -40), 200), { at: dayAfter(FULL, 60), price: 1000 }); assert.equal(view.pointed, false); view.quiet(); assert.equal(view.pointed, false);
}));
test('the chart makes no more room for its row while a day is read on it', () => withPage(good, async () => {
  const s = stand(), { view, row } = s; view.set(true); await settled(); let high = 22; Object.defineProperty(row, 'offsetHeight', { get: () => high, configurable: true }); assert.equal(view.grown, 0); view.heed(at(xOf(s, 100), 200), null); high = 40; assert.equal(view.grown, 18); view.heed(null, null); high = 22; assert.equal(view.grown, 0);
}));
test('on a phone the way to the two years ahead takes the place of the day it is from', () => withPage(good, async () => {
  const s = stand(), { view, row } = s; view.set(true); await settled(); const words = (): FakeElement => row.querySelector('.mc-hz-words')!; assert.ok(row.classList.contains('slim')); assert.equal(row.querySelector('.mc-by')!.hidden, false); assert.equal(words().hidden, true); view.lookAhead(); view.say(); assert.equal(words().hidden, false); assert.equal(words().textContent, `from the close of ${when}`);
  view.heed(at(xOf(s, 100), yOf(s, 1000)), null); assert.match(words().textContent, /^100 days after the close of .*\dinner range \$819\.0 to \$1,220$/); row.querySelector('button')!.click(); assert.equal(s.about, 1, 'its name opens the card');
}, true));

test('the room right of today: two years and the words at its end beside, at every zoom, and as before where none is asked for', () => {
  const after = (span: number, guest: object | null): number => MacroChart.prototype.after.call({ guest, plotW: 1000 } as never, span * DAY) / DAY; assert.equal(after(1000, null), 60); assert.equal(after(1000, { ahead: 500 }), 140); assert.equal(after(1000, { ahead: 500, least: 0 }), 140); assert.ok(Math.abs(after(1000, { ahead: 0, least: FAR, spare: 12 }) - (FAR + 1730 * 0.012)) < 1e-9); assert.equal(after(16_000, { ahead: 500, least: FAR, spare: 12 }), 960, 'more where the share asks for more');
});
test('the chart asks one guest for all of it, and one without Horizon has none of it', () => {
  const page = { asOf: null, mapped: false, maps: false, days: { n: 9 }, chart: { endRoom: 12 }, spanNow: () => 'all', span: (...q: unknown[]) => { stood.push(q); }, course: { running: false } }, stood: unknown[][] = [], compass = { on: false }, seen: unknown[] = [], horizon = { least: FAR, reach: () => ({ lo: 1, hi: 2 }), heed: (...q: unknown[]) => { seen.push(q); } };
  const plain = new AheadView(page as never, compass as never, {} as never); plain.refresh(); assert.equal(plain.least, 0); assert.equal(plain.reach(0, 1), null); const with_ = new AheadView(page as never, compass as never, {} as never, horizon as never); stood.length = 0; with_.refresh(); assert.equal(with_.least, FAR); assert.equal(with_.spare, 12); assert.equal(with_.ahead, 0); with_.refresh(); assert.deepEqual(stood, [['all', undefined]], 'where the chart stood it stands still, with the other room');
  page.chart.endRoom = 20; with_.refresh(); assert.equal(with_.spare, 20); assert.deepEqual(stood[1], ['all', 0], 'the coins’ column came: its words have their room at once'); assert.deepEqual(with_.reach(0, 1), { lo: 1, hi: 2 });
  page.course.running = true; horizon.least = 0; with_.refresh(); assert.deepEqual(stood[2], ['all', 0], 'the course gives back the stretch it was opened from: nothing is on its way to another one then');
});

/** Everything a box says: its words and what it says to a reader of the screen. */
const all = (e: FakeElement): string => [e.textContent, ...e.all().map(q => q.getAttribute('aria-label') ?? '')].join(' ');
test('the window in the bar: for a visitor a range made up and the way to Plus, for a member the switch', () => withPage(good, async () => {
  const s = stand(null), key = new HorizonKey(s.view, () => GAUGE_LOOK, () => { s.about++; }), b = key.button as unknown as FakeElement, more = key.more as unknown as FakeElement, paths = (): string => b.querySelectorAll('path').map(p => p.getAttribute('d')).join('|'); key.turn();
  assert.equal(b.querySelector('.plus-tag')!.hidden, false); assert.equal(b.querySelector('b')!.hidden, true); assert.ok(b.classList.contains('locked') && more.classList.contains('help')); assert.match(more.getAttribute('aria-label')!, /^What this shows/); const example = paths(); assert.ok(example.length > 100); b.click(); assert.deepEqual(s.plus, [HORIZON_SECTION]); assert.equal(s.store.state.horizon.on, false); more.click(); assert.equal(s.about, 1);
  s.member('A'); s.view.refresh(); key.turn(); assert.equal(b.querySelector('b')!.textContent, '···'); assert.equal(b.getAttribute('aria-busy'), 'true'); await settled(); key.turn(); assert.equal(b.querySelector('.plus-tag')!.hidden, true); assert.equal(b.querySelector('b')!.textContent, '2 years'); assert.notEqual(paths(), example); assert.ok(more.classList.contains('split-cfg')); assert.equal(b.dataset.state, 'off');
  b.click(); assert.equal(s.store.state.horizon.on, true); key.turn(); assert.equal(b.dataset.state, 'on'); assert.equal(b.getAttribute('aria-pressed'), 'true'); assert.equal(s.plus.length, 1); b.click(); assert.equal(s.store.state.horizon.on, false);
}));
test('in a phone’s sheet a member has the switch, its card and the two years ahead, a visitor the way to Plus and what it is', () => withPage(good, async () => {
  const s = stand(), key = new HorizonKey(s.view, () => GAUGE_LOOK, () => { s.about++; }), rows = (): FakeElement[] => key.row(() => { closed++; }) as unknown as FakeElement[]; let closed = 0; s.view.refresh(); await settled();
  const [pair, year] = rows(), [draw, more] = pair!.querySelectorAll('button'); assert.equal(draw!.dataset.state, 'off'); draw!.click(); assert.equal(draw!.dataset.state, 'on'); assert.equal(s.store.state.horizon.on, true); more!.click(); assert.equal(s.about, 1); year!.click(); assert.equal(closed, 1); assert.equal(s.went.length, 1);
  s.member(null); const locked = rows(); assert.equal(locked.length, 1); assert.match(locked[0]!.textContent, /^HorizonPlus/); locked[0]!.querySelectorAll('button')[0]!.click(); assert.deepEqual(s.plus, [HORIZON_SECTION]);
}));

test('its card tells a visitor what it is and none of what was measured', () => withPage(good, async () => {
  const s = stand(null), b = document.createElement('button'); document.body.append(b); openHorizon(s.view, s.page as unknown as MacroPage, b); const card = (document.body as unknown as FakeElement).querySelector('.panel-body')!, text = all(card); assert.match(text, /Members see the measured figures here\./); assert.match(text, /an example only, with no real price/); assert.match(text, /What it is.*How it is made.*What it is not.*How to use it/s);
  assert.deepEqual(card.querySelector('.mc-held')!.querySelectorAll('i').map(i => i.style['--p'] ?? ''), new Array(12).fill('')); assert.ok(card.querySelector('.mc-held')!.querySelectorAll('.mc-held-cell').every(c => c.textContent === '')); assert.match(text, /80 of 100 inside/); for (const n of MEASURED) assert.ok(!new RegExp(`\\b${n}\\b`).test(text), n);
  const keys = card.querySelector('.mc-choices')!.querySelectorAll('button').filter(k => !k.hidden).map(k => k.textContent); assert.deepEqual(keys, ['See what Plus adds']); card.querySelector('.pos-plus-link')!.click(); assert.deepEqual(s.plus, [HORIZON_SECTION]);
}));
test('a member’s has the record against its aims, and what it comes to in words', () => withPage(good, async () => {
  const s = stand(); s.view.refresh(); await settled(); const b = document.createElement('button'); document.body.append(b); openHorizon(s.view, s.page as unknown as MacroPage, b); const card = (document.body as unknown as FakeElement).querySelector('.panel-body')!;
  assert.deepEqual(card.querySelector('.mc-held')!.querySelectorAll('.mc-held-cell').map(c => c.textContent), MEASURED); assert.match(card.textContent, /Outer range aims for 90.*Inner range aims for 60/); assert.match(card.textContent, /Tested on past prices: how many of 100 ended inside.*For the first 3 months, the outer range was about right\. Beyond that, out to two years, it was too narrow: 43 of 100 prices ended inside, not 90\./s); assert.match(card.textContent, /Counted on ranges made from Jan 1, 2001 to Dec 31, 2009/); assert.match(all(card), /43 of 100 inside, aims for 90/);
  const keys = (): string[] => card.querySelector('.mc-choices')!.querySelectorAll('button').filter(k => !k.hidden).map(k => `${k.textContent}${k.dataset.state === 'on' ? ' on' : ''}`); assert.deepEqual(keys(), ['Draw it', 'See two years ahead']); const draw = card.querySelector('.mc-toggle')!; draw.click(); assert.deepEqual(keys(), ['Draw it on', 'See two years ahead']); assert.equal(card.querySelector('.mc-toggle'), draw, 'the key pressed stays the same key'); assert.equal(s.store.state.horizon.on, true);
  // The slider turns it to any day: the lines not come to yet are empty.
  const days = card.querySelector('.fig-scrub') as FakeElement & { oninput(): void }; days.value = '50'; days.oninput(); assert.deepEqual(card.querySelector('.mc-held')!.querySelectorAll('.mc-held-cell').map(c => c.textContent).slice(0, 2), ['96', '72']); assert.equal(card.querySelector('.mc-held')!.querySelectorAll('.mc-held-cell').at(-1)!.textContent, '');
}));
test('where there is nothing to see its card shows no way there', async () => {
  for (const answer of [() => ({ status: 200, body: raw({ trust: 'none', ...none }) }), () => ({ status: 404, body: null })]) await withPage(answer, async () => {
    const s = stand(); s.view.refresh(); await settled(); const b = document.createElement('button'); document.body.append(b); openHorizon(s.view, s.page as unknown as MacroPage, b);
    assert.deepEqual((document.body as unknown as FakeElement).querySelector('.panel-body')!.querySelector('.mc-choices')!.querySelectorAll('button').filter(k => !k.hidden).map(k => k.textContent), ['Draw it']);
  });
});
test('how it held is said from the record alone', () => {
  const said = (...wide: number[]): string => heldSaid({ from: 0, to: 1, wide: 90, narrow: 60, rows: wide.map((w, i) => ({ days: 10 * (i + 1), wide: w, narrow: 50 })) }); assert.match(said(91, 88), /^All the way out to two years, the outer range was about right\.$/); assert.match(said(91, 60, 71), /^For the first month, .* too narrow: 60–71 of 100 prices ended inside, not 90\.$/); assert.match(said(91, 60, 60), /too narrow: 60 of 100/); assert.match(said(70, 60), /^All the way out to two years, .* too narrow: 60–70 of 100 prices ended inside, not 90\.$/); assert.match(said(70, 92), /^For some time spans, /);
});

test('where only the plan above Plus opens it, nobody else is offered it: no window in the bar, locked or not, and nothing asked for', () => withPage(good, async () => {
  setHorizonEntForTests(100);
  try {
    for (const pass of [null, 'plus']) { const s = stand(pass); s.store.set({ horizon: { on: true } }); await settled(); assert.equal(s.view.offered, false, String(pass)); assert.equal(s.view.on, false); assert.equal(s.view.said, null); assert.equal(s.view.least, 0); assert.equal(s.view.file, null); }
    const s = stand('all'); assert.equal(s.view.offered, true); s.store.set({ horizon: { on: true } }); await settled(); assert.ok(s.view.drawn); s.member('plus'); assert.equal(s.view.offered, false, 'gone with the pass'); assert.equal(s.view.file, null);
  } finally { setHorizonEntForTests(10); }
}));
