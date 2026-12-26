// The kinds of stripe a member can choose (src/app/inner/stripe): how the look keeps the choice, that each kind says all the stripe has to say, and that one which stands still draws nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { appRoot } from '../scripts/i18n-keys.mts';
import { FakeElement, FakePage } from './fake-dom.mts';
import { exportThemes, importThemes, newTheme } from '../src/app/custom-themes.ts';
import { LANGUAGES, setLanguage } from '../src/app/i18n.ts';
import { written } from '../src/app/inner/argus-lamps.ts';
import type { Stands } from '../src/app/inner/argus-news.ts';
import { columnsOf, HEIGHT, StripeCanvas } from '../src/app/inner/argus-stripe.ts';
import { exampleWords, stripeTexts, stripeWords } from '../src/app/inner/argus-stripe-words.ts';
import { NEWS_KINDS } from '../src/app/inner/files.ts';
import { flapsOf, flapText } from '../src/app/inner/stripe/flap.ts';
import { DISPLAYS } from '../src/app/inner/stripe/kinds.ts';
import type { Face, Inks } from '../src/app/inner/stripe/kit.ts';
import { plainText } from '../src/app/inner/stripe/plain.ts';
import { beforeOf } from '../src/app/inner/stripe/points.ts';
import { DEFAULT_LOOK, LookSession, readLook, sameLook, STRIPE_DEFAULT, STRIPE_STYLES, stripeOf, wholeLook, type LookSettings } from '../src/app/look.ts';
import { LED_MIN } from '../src/app/status-led.ts';

test('a look names its stripe only where another than the usual one was chosen, and reads what it does not know as the usual one', () => {
  assert.deepEqual(Object.keys(DISPLAYS).sort(), [...STRIPE_STYLES].sort()); assert.equal(STRIPE_DEFAULT, 'lamps'); assert.ok(!('stripe' in DEFAULT_LOOK));
  for (const kind of STRIPE_STYLES) { const look = readLook({ ...DEFAULT_LOOK, stripe: kind }); assert.equal(stripeOf(look), kind); assert.equal('stripe' in look, kind !== STRIPE_DEFAULT, kind); assert.deepEqual(readLook(JSON.parse(JSON.stringify(look))), look); }
  for (const odd of [undefined, null, '', 'hologram', 3, {}, ['flap'], 'constructor']) { const look = readLook({ ...DEFAULT_LOOK, stripe: odd }); assert.deepEqual(look, DEFAULT_LOOK, String(odd)); assert.equal(stripeOf(look), STRIPE_DEFAULT); }
  assert.ok(sameLook(DEFAULT_LOOK, { ...DEFAULT_LOOK, stripe: 'lamps' })); assert.ok(!sameLook(DEFAULT_LOOK, { ...DEFAULT_LOOK, stripe: 'flap' }));
});
test('the Studio\'s draft keeps it, a saved look without one means the usual one, and Reset goes back to that', () => {
  const s = new LookSession({ theme: 'nightfall', themePicked: true, look: { ...DEFAULT_LOOK, stripe: 'tube' } });
  assert.equal(stripeOf(s.previewLook({ stripe: 'neon' }).look), 'neon'); assert.ok(!s.dirty()); assert.equal(stripeOf(s.previewLook(null).look), 'tube');
  assert.equal(stripeOf(s.stageLook({ stripe: 'flap' }).look), 'flap'); assert.ok(s.dirty()); s.stageLook({ stripe: 'tube' }); assert.ok(!s.dirty());
  assert.equal(stripeOf(s.stageLook(wholeLook({ ...DEFAULT_LOOK, design: 'swiss' })).look), 'lamps'); assert.equal(stripeOf(s.reset('daylight').look), 'lamps'); assert.equal(stripeOf(s.cancel().look), 'tube');
});
test('a theme that is shared carries it there and back; one from before it, or with one nobody knows, is taken with the usual stripe', () => {
  const themed = (look: LookSettings): string => exportThemes([newTheme('nightfall', [], shown => `${shown} copy`, 1, undefined, { look })!]), back = (text: string): LookSettings => { const r = importThemes(text); assert.ok('themes' in r); return r.themes[0]!.look!; };
  for (const kind of STRIPE_STYLES) assert.equal(stripeOf(back(themed(readLook({ ...DEFAULT_LOOK, stripe: kind })))), kind);
  assert.doesNotMatch(themed({ ...DEFAULT_LOOK }), /stripe/i, 'a page that has none does not speak of it'); assert.deepEqual(back(themed({ ...DEFAULT_LOOK })), DEFAULT_LOOK);
  const odd = JSON.parse(themed({ ...DEFAULT_LOOK, stripe: 'flap' })) as { themes: { look: { stripe: string } }[] }; odd.themes[0]!.look.stripe = 'hologram'; assert.deepEqual(back(JSON.stringify(odd)), DEFAULT_LOOK);
});

/** About how wide small print and the page's own type are: a Japanese, Korean or Chinese letter is as wide as it is high. */
const wideOf = (letter: number, square: number) => (text: string): number => [...text].reduce((w, c) => w + (/[\u1100-\u11ff\u3000-\u9fff\uac00-\ud7af\uff00-\uffef]/.test(c) ? square : letter), 0);
const print = wideOf(9, 15), page = wideOf(7.4, 12.5);
test('on the narrowest stripe every kind has room for a form of each text in every language, and for a warning\'s minutes', () => {
  const room = columnsOf(LED_MIN);
  for (const { code } of LANGUAGES) {
    setLanguage(code, code === 'en' ? {} : JSON.parse(readFileSync(path.join(appRoot, 'i18n', `${code}.json`), 'utf8')) as Record<string, string>);
    const all: { readonly stands: Stands; readonly arrow: 'up' | null; readonly must: string }[] = [{ stands: { what: 'none' }, arrow: null, must: '' }, { stands: { what: 'offline' }, arrow: null, must: '' }, { stands: { what: 'last', t: 0, ago: { n: 47, unit: 'min' } }, arrow: null, must: '' }, { stands: { what: 'warning', t: 0, left: 58, than: 'hour' }, arrow: null, must: '58' }];
    for (const kind of NEWS_KINDS) all.push({ stands: { what: 'news', news: { t: 0, kind, side: 'up', coin: null, change: 0.0123, span: 15 } }, arrow: 'up', must: '' });
    for (const { stands, arrow, must } of all) {
      const face = { words: stripeWords(stands), plain: stripeTexts(stands), arrow }, why = `${code}: ${face.words.join(' | ')}`;
      // The kinds made of points: the ticker, the hi-fi display and the LCD have a wider arrow than the lamps.
      const points = written(face.words, room - beforeOf(face), print); assert.ok(points.wide <= room - beforeOf(face), why); if (must) assert.ok(face.words.some(w => w.includes(must) && written([w], room, print).wide <= room), why);
      for (const r of [1, 1.25, 1.5, 2, 3]) { const text = flapText(face, LED_MIN, r); assert.ok([...text].length + (arrow ? 2 : 0) <= flapsOf(text, LED_MIN, r), `${why} at ${r}: "${text}"`); assert.ok(text.includes(must), `${why}: "${text}"`); assert.doesNotMatch(text, /·/); }
      const plain = plainText(face, LED_MIN, page); assert.ok(page(plain) <= LED_MIN - 29 - (arrow ? 14 : 0), `${why}: "${plain}"`); assert.ok(plain.includes(must), why);
    }
    // What the Studio's pictures say fits whole in its narrowest column, and names nothing but a price move.
    const example = exampleWords(); assert.match(example.words[0]!, /^BTC · .*\+0[.,]4 %/, code); assert.equal(example.words.length, example.plain.length);
  }
  setLanguage('en'); assert.deepEqual(exampleWords().words, ['BTC · +0.4 % IN 1 MIN', 'BTC · +0.4 %']);
});

const INKS: Inks = { up: '#00aa55', down: '#dd3344', text: '#eeeeee', muted: '#888888', warning: '#ffaa00', font: 'sans-serif', dark: true };
const FACE: Face = { words: ['HEAVY BTC BUYING · +0.4 % IN 1 MIN', 'HEAVY BTC BUYING'], plain: ['Heavy BTC buying · +0.4 % in 1 min', 'Heavy BTC buying'], arrow: 'up', tone: 'news', lamp: false };
/** A page without a browser that counts the frames asked for and what is drawn on the canvas shown; `motion`: whether the reader wants any. */
function withStage(run: (stage: { frame(ms: number): boolean; readonly now: () => number; drawn(c: StripeCanvas): number; readonly canvases: () => number }) => void, motion = true): void {
  const pg = new FakePage(), done = pg.install(), proto = FakeElement.prototype as unknown as Record<string, unknown>, had = proto.getContext, g = globalThis as unknown as Record<string, unknown>, keep = ['requestAnimationFrame', 'cancelAnimationFrame', 'matchMedia', 'performance'].map(k => [k, Object.getOwnPropertyDescriptor(globalThis, k)] as const);
  const count = new WeakMap<object, number>(), waiting = new Map<number, FrameRequestCallback>(); let id = 0, now = 1_000, made = 0;
  proto.getContext = function (this: object) {
    const self = this as { ctx?: object }; if (!self.ctx) { made++; const kept: Record<string, unknown> = {}; self.ctx = new Proxy({}, { set: (_, k, v) => { kept[String(k)] = v; return true; }, get: (_, k) => k === 'measureText' ? (s: string) => ({ width: s.length * 7, actualBoundingBoxLeft: 3, actualBoundingBoxRight: 3, actualBoundingBoxAscent: 9, actualBoundingBoxDescent: 0 }) : k === 'createLinearGradient' ? () => ({ addColorStop() {} }) : k === 'clearRect' ? () => { count.set(this, (count.get(this) ?? 0) + 1); } : String(k) in kept ? kept[String(k)] : () => undefined }); }
    return self.ctx;
  };
  const set = (k: string, value: unknown): void => { Object.defineProperty(globalThis, k, { value, configurable: true, writable: true }); };
  set('requestAnimationFrame', (fn: FrameRequestCallback) => { waiting.set(++id, fn); return id; }); set('cancelAnimationFrame', (n: number) => { waiting.delete(n); }); set('matchMedia', (q: string) => ({ matches: !motion && q.includes('reduce') })); set('performance', { now: () => now });
  try { run({ now: () => now, canvases: () => made, frame: ms => { now += ms; const due = [...waiting.values()]; waiting.clear(); for (const fn of due) fn(now); return waiting.size > 0; }, drawn: c => count.get(c.canvas) ?? 0 }); }
  finally { for (const [k, d] of keep) if (d) Object.defineProperty(globalThis, k, d); else delete g[k]; if (had === undefined) delete proto.getContext; else proto.getContext = had; done(); }
}
const BOX = { left: 10, top: 700, width: 428 };

for (const kind of STRIPE_STYLES) test(`${kind}: what is new comes in once, then no frame is asked for and nothing is drawn`, () => withStage(({ frame, drawn }) => {
  const c = new StripeCanvas(kind, () => INKS); c.show(FACE, false); c.resize(BOX); assert.equal(c.canvas.height, HEIGHT, 'as high as the bar allows'); assert.equal(drawn(c), 1); assert.equal(frame(16), false, 'none for words that are not new');
  c.show({ ...FACE, words: ['BTC SELLING'], plain: ['BTC selling'], arrow: 'down' }, true); let frames = 0; while (frame(16)) assert.ok(++frames < 400, 'it ends'); assert.ok(frames > 10); const still = drawn(c); assert.ok(still > 10);
  for (let i = 0; i < 50; i++) assert.equal(frame(100), false); assert.equal(drawn(c), still);
  // The same again, or its lamp alone: no motion, and at most one drawing.
  c.show({ ...FACE, words: ['BTC SELLING'], plain: ['BTC selling'], arrow: 'down' }, false); assert.equal(drawn(c), still); c.show({ ...FACE, words: ['BTC SELLING'], plain: ['BTC selling'], arrow: 'down', lamp: true }, false); assert.equal(drawn(c), still + 1); assert.equal(frame(16), false);
  for (const tone of ['warning', 'idle'] as const) { c.show({ ...FACE, words: ['ARGUS'], plain: ['Argus'], arrow: null, tone }, false); assert.equal(frame(16), false); }
}));
test('the present one is drawn no oftener than a column at a time, as it always was', () => withStage(({ frame, drawn }) => { const c = new StripeCanvas('lamps', () => INKS); c.resize(BOX); c.show(FACE, true); while (frame(4)) { /* until it stands */ } assert.ok(drawn(c) <= columnsOf(BOX.width) + 4, String(drawn(c))); }));
test('no kind moves for a reader who wants no motion', () => withStage(({ frame, drawn }) => { for (const kind of STRIPE_STYLES) { const c = new StripeCanvas(kind, () => INKS); c.resize(BOX); const before = drawn(c); c.show(FACE, true); assert.equal(frame(16), false, kind); assert.equal(drawn(c), before + 1, kind); c.replay(); assert.equal(frame(16), false, kind); } }, false));
test('another kind is worn at once, and what stands there comes in anew only when asked', () => withStage(({ frame, drawn }) => {
  const c = new StripeCanvas('lamps', () => INKS); c.resize(BOX); c.show(FACE, false); const was = drawn(c); c.wear('lamps', true); assert.equal(drawn(c), was); assert.equal(frame(16), false, 'the same kind is nothing new');
  c.wear('crystal'); assert.equal(c.kind, 'crystal'); assert.equal(drawn(c), was + 1); assert.equal(frame(16), false); c.wear('flap', true); assert.equal(frame(16), true); c.wear('lamps'); assert.equal(frame(16), false, 'back again, and still');
}));
