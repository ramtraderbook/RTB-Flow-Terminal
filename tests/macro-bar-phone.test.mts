// The coin on a phone's bar: the phone's own list, unseen, over the live view's coin key, which says the coin that is shown.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { FakeElement, FakePage } from './fake-dom.mts';
import { startDevice } from '../src/app/device.ts';
import { MacroBar, opensOn, type BarHost } from '../src/app/macro/bar.ts';
import { GAUGE_LOOK } from '../src/app/macro/meter.ts';
import { MACRO_COINS, MacroStore, phoneOrder, type MacroCoin } from '../src/app/macro/state.ts';
import { PALETTES } from '../src/app/theme.ts';

/** A page as wide and high as that, under a finger or a mouse. */
function device(w: number, h: number, finger: boolean, run: () => void): void {
  const pg = new FakePage(), done = pg.install(), proto = FakeElement.prototype as unknown as Record<string, unknown>, g = globalThis as Record<string, unknown>, had = new Map<string, unknown>(), put = (name: string, v: unknown): void => { had.set(name, g[name]); g[name] = v; };
  put('innerWidth', w); put('innerHeight', h); put('screen', {}); put('Option', function option(text: string, value: string) { const o = new FakeElement('OPTION'); o.textContent = text; o.value = value; return o; });
  const media = (query: string): object => ({ matches: finger && query.includes('coarse'), addEventListener() { /* it stays as it is */ }, removeEventListener() { /* - */ } }), window = g.window as Record<string, unknown>;
  put('matchMedia', media); window.matchMedia = media; window.addEventListener ??= () => { /* never turned or resized */ }; startDevice();
  // What is painted goes nowhere.
  proto.getContext = () => new Proxy({}, { get: () => () => ({}), set: () => true });
  try { run(); } finally { delete proto.getContext; for (const [name, v] of had) if (v === undefined) delete g[name]; else g[name] = v; done(); }
}
function bar(first: MacroCoin, more: Partial<BarHost> = {}): { root: FakeElement; bar: MacroBar; asked: MacroCoin[]; show: (coin: MacroCoin) => void } {
  const store = new MacroStore(), asked: MacroCoin[] = []; let coin = first;
  const answers: Partial<BarHost> = { state: () => store.state, palette: () => PALETTES.daylight, coin: () => coin, setCoin: c => { asked.push(c); }, knob: () => document.createElement('span'), spanNow: () => 'all', reading: () => null, look: () => GAUGE_LOOK, dayWords: () => '', replaying: () => false, valueFold: () => false, drawing: () => false, compass: () => null, all: () => null };
  // Whatever else the bar may ask of its page does nothing here.
  Object.assign(answers, more); const host = new Proxy(answers, { get: (o, k) => o[k as keyof BarHost] ?? (() => undefined) }) as BarHost;
  const made = new MacroBar(host); return { root: made.root as unknown as FakeElement, bar: made, asked, show: c => { coin = c; made.sync(); } };
}

test('the phone\'s list lies over the coin key, one of them for the eye and one for everything else', () => device(412, 892, true, () => {
  const { root } = bar('BTC'), box = root.querySelector('.mc-coin')!, list = box.querySelector('select')!, face = box.querySelector('.coin-btn')!; assert.equal(root.querySelectorAll('select').length, 1);
  assert.equal(face.textContent, 'BTC'); assert.equal(face.getAttribute('aria-hidden'), 'true'); assert.equal(face.tabIndex, -1, 'the keyboard comes to the list alone'); assert.equal(list.getAttribute('aria-label'), 'Coin'); assert.equal(list.value, 'BTC');
  assert.deepEqual(list.querySelectorAll('option').map(o => o.value), [...MACRO_COINS]);
}));

test('a coin chosen in the list is asked for, and the key says it once it is shown', () => device(412, 892, true, () => {
  const { root, asked, show } = bar('BTC'), list = root.querySelector('select')! as FakeElement & { onchange(): void }; list.value = 'ETH'; list.onchange(); assert.deepEqual(asked, ['ETH']); assert.equal(root.querySelector('.coin-btn')!.textContent, 'BTC', 'not before it is there');
  show('ETH'); assert.equal(root.querySelector('.coin-btn')!.textContent, 'ETH'); assert.equal(root.querySelector('select')!.value, 'ETH'); show('SOL'); assert.equal(root.querySelector('.coin-btn')!.textContent, 'SOL');
}));

test('a computer\'s bar has a key for every coin and no list', () => device(1600, 900, false, () => {
  const { root } = bar('BTC'); assert.equal(root.querySelectorAll('select').length, 0); assert.equal(root.querySelectorAll('.mc-coin').length, 0); const keys = root.querySelectorAll('button').map(b => b.textContent); for (const c of MACRO_COINS) assert.ok(keys.includes(c), c);
}));

/** What the row of instruments shows, from the left: the gauge of all signals, the Compass, the lamps, and each pinned one by its id. */
const row = (root: FakeElement): string[] => (root.querySelector('.mc-swipe')!.children as FakeElement[]).map(e => e.dataset['what'] ?? (e.classList.contains('mc-lamps') ? 'lamps' : e.dataset['inst'] ?? e.textContent));
const key = (what: string): HTMLElement => { const e = document.createElement('button'); e.dataset['what'] = what; return e; };
const pins = new MacroStore().state.pins, inOrder = (names: readonly string[], all: readonly string[]): boolean => names.every((n, i) => i === 0 || all.indexOf(names[i - 1]!) < all.indexOf(n));

test('on a phone two gauges stand first: all the signals at once, then the coins at a loss; the lamps wait at the end', () => {
  const all = new Map<string, HTMLElement>(); device(390, 844, true, () => {
    const host: Partial<BarHost> = { all: () => all.get('all') ?? (all.set('all', key('ALL')), all.get('all')!), compass: () => all.get('compass') ?? (all.set('compass', key('COMPASS')), all.get('compass')!), compassOwn: () => false };
    const { root } = bar('BTC', host), seen = row(root); assert.equal(seen[0], 'ALL'); assert.equal(seen.at(-1), 'lamps'); assert.equal(seen.length, pins.length + 3, 'every pinned one is there');
    assert.deepEqual([seen[1], seen[2], seen[3]].map(s => /loss|real|200/i.exec(s!)?.[0]?.toLowerCase()), ['loss', 'real', '200'], seen.join(' | ')); assert.equal(seen[4], 'COMPASS', 'a Compass that is not one\'s own waits behind the first few');
  });
  // The member's own Compass is second.
  all.clear(); device(390, 844, true, () => { const { root } = bar('BTC', { all: () => key('ALL'), compass: () => key('COMPASS'), compassOwn: () => true }); assert.deepEqual(row(root).slice(0, 2), ['ALL', 'COMPASS']); });
});

test('a tablet has the room for the lamps first and keeps the order of the pins; held sideways a phone\'s lamps have a place of their own', () => {
  device(820, 1180, true, () => { const seen = row(bar('BTC', { all: () => key('ALL'), compass: () => key('COMPASS'), compassOwn: () => false }).root); assert.deepEqual(seen.slice(0, 3), ['lamps', 'ALL', 'COMPASS']); assert.match(seen[3]!, /200W/); });
  device(844, 390, true, () => { const { root } = bar('BTC', { all: () => key('ALL') }), seen = row(root); assert.equal(seen[0], 'ALL'); assert.ok(!seen.includes('lamps')); assert.ok(root.querySelector('.mc-lamps'), 'beside the row'); });
});

test('the order on a phone keeps every pin, once, the others as they were', () => {
  const to = phoneOrder(pins); assert.deepEqual([...to].sort(), [...pins].sort()); assert.deepEqual(to.slice(0, 3), ['lossshare', 'realized', 'sma200w']); assert.ok(inOrder(to.slice(3), pins));
  // Whoever took one of the three off has the others first; an empty bar stays empty.
  assert.deepEqual(phoneOrder(['mayer', 'realized', 'rsiw']), ['realized', 'mayer', 'rsiw']); assert.deepEqual(phoneOrder(['mayer', 'rsiw']), ['mayer', 'rsiw']); assert.deepEqual(phoneOrder([]), []);
});

test('a phone opens on the last eight years where there are more; a tablet, a computer and a young coin on all there is', () => {
  const year = 365.25; assert.equal(opensOn(16 * year, true), 8); assert.equal(opensOn(9 * year, true), 8); assert.equal(opensOn(6 * year, true), 'all'); assert.equal(opensOn(8 * year, true), 'all', 'the same view, so the key for all of it is the one lit');
  assert.equal(opensOn(16 * year, false), 'all'); assert.equal(opensOn(0, true), 'all');
});

test('the knob ends where the view opens: the way in from Live is no other door', () => {
  const turn = readFileSync('src/app/macro/switch.ts', 'utf8'), enter = turn.slice(turn.indexOf('async #enter('), turn.indexOf('async #leave('));
  assert.match(enter, /page\.begin\(MS\)/); assert.doesNotMatch(enter, /chart\.(go|fit|last)\(/, 'a stretch of its own would pass over the one a phone opens on');
});
