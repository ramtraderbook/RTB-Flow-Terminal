/** The Plus key of the two bars (plus/button.ts): one word, one press and one light, and its place in the Macro view's bar at every width. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { FakeElement, FakePage } from './fake-dom.mts';
import { startDevice } from '../src/app/device.ts';
import { MacroBar, type BarHost } from '../src/app/macro/bar.ts';
import { GAUGE_LOOK } from '../src/app/macro/meter.ts';
import { MacroStore } from '../src/app/macro/state.ts';
import { plusKey } from '../src/app/plus/button.ts';
import { PLUS_NAME, PRO_KEY } from '../src/app/plus/name.ts';
import { plus } from '../src/app/plus/pass.ts';
import { PALETTES } from '../src/app/theme.ts';

/** A page as wide and high as that, under a finger or a mouse. */
function device(w: number, h: number, finger: boolean, run: () => void): void {
  const pg = new FakePage(), done = pg.install(), proto = FakeElement.prototype as unknown as Record<string, unknown>, g = globalThis as Record<string, unknown>, had = new Map<string, unknown>(), put = (name: string, v: unknown): void => { had.set(name, g[name]); g[name] = v; };
  put('innerWidth', w); put('innerHeight', h); put('screen', {}); put('Option', function option(text: string, value: string) { const o = new FakeElement('OPTION'); o.textContent = text; o.value = value; return o; });
  const media = (query: string): object => ({ matches: finger && query.includes('coarse'), addEventListener() { /* it stays as it is */ }, removeEventListener() { /* - */ } }), window = g.window as Record<string, unknown>;
  put('matchMedia', media); window.matchMedia = media; window.addEventListener ??= () => { /* never turned or resized */ }; startDevice();
  proto.getContext = () => new Proxy({}, { get: () => () => ({}), set: () => true });
  try { run(); } finally { delete proto.getContext; for (const [name, v] of had) if (v === undefined) delete g[name]; else g[name] = v; done(); }
}
function bar(more: Partial<BarHost> = {}): FakeElement {
  const store = new MacroStore(), answers: Partial<BarHost> = { state: () => store.state, palette: () => PALETTES.daylight, coin: () => 'BTC', knob: () => document.createElement('span'), spanNow: () => 'all', reading: () => null, look: () => GAUGE_LOOK, ...more };
  return new MacroBar(new Proxy(answers, { get: (o, k) => o[k as keyof BarHost] ?? (() => undefined) }) as BarHost).root as unknown as FakeElement;
}
const words = (row: FakeElement): string[] => (row.children as FakeElement[]).map(k => k.classList.contains('plus-btn') ? 'PLUS' : k.classList.contains('mc-more') ? '⋯' : k.dataset['shortcut'] ?? k.textContent);

test('both bars\' keys are one: the same word and class, and a light that follows the membership on both at once', () => device(1600, 900, false, () => {
  // The membership as the page asks for it, played here.
  const member = plus() as unknown as { subscribe(f: () => void): () => void }, told: (() => void)[] = []; let state = 'none', pass: string | null = null;
  const ent = (n: number): string => `v1.${Buffer.from(JSON.stringify({ sub: 'patreon:test', exp: Date.now() + 9e6, env: 'live', ent: n, lim: Date.now() + 9e6 })).toString('base64url')}.${'A'.repeat(43)}`;
  for (const [name, get] of [['state', () => state], ['unverified', () => false]] as const) Object.defineProperty(member, name, { get, configurable: true });
  Object.assign(member, { subscribe: (f: () => void) => { told.push(f); return () => { /* for good */ }; }, pass: () => pass });
  const live = plusKey() as unknown as FakeElement, macro = plusKey() as unknown as FakeElement, both = (light: string, on: boolean): void => { for (const k of [live, macro]) { assert.equal(k.dataset['light'], light); assert.equal(k.classList.contains('on'), on); } };
  assert.equal(told.length, 1, 'one ear for every key'); for (const k of [live, macro]) { assert.equal(k.textContent, PLUS_NAME); assert.ok(k.classList.contains('plus-btn')); }
  const named = (word: string): void => { for (const k of [live, macro]) { assert.equal(k.textContent, word); assert.equal(k.dataset['tier'], word === PRO_KEY ? 'pro' : k.classList.contains('on') ? 'plus' : 'none'); } };
  const say = (s: string, p: string | null): void => { state = s; pass = p; for (const f of told) f(); };
  both('off', false); say('checking', null); both('checking', false); say('on', ent(10)); both('on', true); named(PLUS_NAME); say('on', ent(100)); both('on', true); named(PRO_KEY); say('on', ent(10)); named(PLUS_NAME); say('on', ent(100)); say('on', ent(0)); both('off', false); named(PLUS_NAME); say('ended', null); both('off', false);
  for (const name of ['state', 'unverified', 'subscribe', 'pass']) delete (member as unknown as Record<string, unknown>)[name];
}));

test('a computer\'s Macro bar ends in the page\'s own deck: Plus, the Guide and the camera, over what is made here and the course', () => device(1600, 900, false, () => {
  let shots = 0; const key = document.createElement('button'); key.className = 'plus-btn'; key.textContent = 'Plus';
  const own = bar({ plus: () => key, shoot: () => { shots++; } }).querySelector('.mc-own')!, rows = own.querySelectorAll('.deck-row'); assert.deepEqual(rows.map(words), [['PLUS', 'Guide', 'screenshot'], ['My data', 'Course']]);
  const camera = rows[0]!.children.at(-1) as FakeElement; assert.equal(camera.ariaLabel, 'Screenshot'); assert.ok(camera.classList.contains('icon-btn')); camera.click(); assert.equal(shots, 1);
  // Where Plus is not offered there is no key, and no hole.
  assert.deepEqual(bar({ plus: () => null }).querySelector('.mc-own')!.querySelectorAll('.deck-row').map(words), [['Guide', 'screenshot'], ['My data', 'Course']]);
}));

test('on a phone, upright and sideways, and on a tablet the first row ends in Plus, after the key to the rest', () => {
  for (const [w, h] of [[390, 844], [844, 390], [820, 1180]] as const) device(w, h, true, () => {
    const key = document.createElement('button'); key.className = 'plus-btn'; const root = bar({ plus: () => key }), ends = root.querySelector('.mc-ends')!;
    assert.deepEqual(words(ends), ['⋯', 'PLUS'], `${w}×${h}`); assert.equal((root.querySelector('.mc-head')!.children as FakeElement[]).at(-1), ends); assert.equal(root.querySelectorAll('.plus-btn').length, 1);
    assert.deepEqual(words(bar({ plus: () => null }).querySelector('.mc-ends')!), ['⋯']);
  });
});

test('no bar has a Plus key or a camera of its own making, and the phone\'s menu opens the same tool', () => {
  const read = (f: string): string => readFileSync(`src/app/${f}`, 'utf8'), live = read('toolbar.ts'), macro = read('macro/bar.ts'), page = read('macro/page.ts');
  assert.match(live, /readonly #plus = plusKey\(\);/); assert.match(live, /readonly #shot = shotKey\(\(\) => takePicture\(\)\);/); assert.match(page, /plus: \(\) => plusPlaced\(\) \? this\.#plusKey \?\?= plusKey\(\) : null/);
  assert.match(macro, /this\.#key\(t\('Screenshot'\), '', \(\) => \{ closePanel\(\); requestAnimationFrame\(\(\) => requestAnimationFrame\(\(\) => h\.shoot\(\)\)\); \}\)/);
  for (const text of [live, macro, page]) assert.ok(!text.includes("class: 'plus-btn'") && !text.includes('<circle cx="12" cy="13.4"'), 'made in one place');
});
