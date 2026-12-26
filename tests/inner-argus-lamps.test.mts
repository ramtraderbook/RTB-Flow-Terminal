// The letters of Argus's stripe (src/app/inner/argus-lamps.ts), what it says where there is little room (argus-stripe.ts), and its place in the bottom bar (status-led.ts).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { appRoot } from '../scripts/i18n-keys.mts';
import { LANGUAGES, setLanguage } from '../src/app/i18n.ts';
import { ABOVE, ARROWS, lampsOf, ROWS, written } from '../src/app/inner/argus-lamps.ts';
import type { Stands } from '../src/app/inner/argus-news.ts';
import { columnsOf } from '../src/app/inner/argus-stripe.ts';
import { stripeWords } from '../src/app/inner/argus-stripe-words.ts';
import { NEWS_KINDS } from '../src/app/inner/files.ts';
import { LED_MAX, LED_MIN, ledPlace, SIDE } from '../src/app/status-led.ts';

const LETTERS: Record<string, string> = {
  en: 'abcdefghijklmnopqrstuvwxyz', de: 'äöü', es: 'áéíóúüñ', fr: 'àâæçéèêëîïôœùûüÿ', it: 'àèéìòù', pt: 'áâãàçéêíóôõú', tr: 'abcçdefgğhıijklmnoöprsştuüvyz', ru: 'абвгдеёжзийклмнопрстуфхцчшщъыьэюя', uk: 'абвгґдеєжзиіїйклмнопрстуфхцчшщьюя',
};
const picture = (text: string): string => { const lamps = lampsOf(text)!; return Array.from({ length: ROWS }, (_, k) => lamps.map(bits => bits >> k & 1 ? '#' : '.').join('')).join('\n'); };

test('the letters of every language in Latin or Cyrillic writing are there, digits and signs too', () => {
  for (const [language, letters] of Object.entries(LETTERS)) for (const letter of letters) assert.ok(lampsOf(letter.toLocaleUpperCase(language)), `${language}: ${letter}`);
  for (const text of ['−0.5 % · +12,3 %', '0123456789', '(A/B)', 'L\'OR', 'L’OR', 'A–B', '1 234', 'WHAT?', 'SO!']) assert.ok(lampsOf(text), text);
  for (const text of ['大', 'に', '강', 'ARGUS · 警告']) assert.equal(lampsOf(text), null, `${text}: written small instead`);
});
test('a letter stands in its seven rows, with its accent above and its tail below, and is taken for no other', () => {
  const box = (text: string): [number, number] => { const all = lampsOf(text)!.reduce((a, b) => a | b, 0); return [Math.log2(all & -all), 31 - Math.clz32(all)]; };
  assert.deepEqual(box('H'), [ABOVE, ABOVE + 6]); assert.deepEqual(box('É'), [0, ABOVE + 6]); assert.deepEqual(box('Ç'), [ABOVE, ROWS - 1]); for (const letters of Object.values(LETTERS)) for (const c of letters.toUpperCase()) assert.ok(box(c)[1] < ROWS, c);
  // The two scripts share the letters that look the same.
  const seen = new Map<string, string>(); for (const c of new Set([...Object.values(LETTERS).join('').toUpperCase().normalize('NFC'), ...'İ0123456789'])) { const p = picture(c), other = seen.get(p); if (other) assert.match(`${other}${c}`, /^(AА|BВ|EЕ|KК|MМ|HН|OО|PР|CС|TТ|XХ|IІ|ËЁ|ÏЇ)$/, `${other} and ${c}`); else seen.set(p, c); }
  assert.equal(picture('İ') === picture('I'), false, 'a Turkish i keeps its dot');
});
test('its arrows stand among the letters and are each other upside down', () => { const rows = (bits: readonly number[]): number[] => bits.flatMap((b, c) => [...Array(ROWS).keys()].filter(k => b >> k & 1).map(k => k * 10 + c)); assert.deepEqual(rows(ARROWS.up).length, 9); for (const at of rows(ARROWS.up)) assert.ok(rows(ARROWS.down).includes((10 - Math.floor(at / 10)) * 10 + at % 10), String(at)); });
test('one dark column between two letters, and an accent does not widen its letter', () => { const wide = (text: string): number => lampsOf(text)!.length; assert.equal(wide('AB'), wide('A') + 1 + wide('B')); assert.equal(wide('ÀÑÜ'), wide('ANU')); assert.equal(lampsOf('')!.length, 0); });

/** About how wide small print is: a Japanese, Korean or Chinese letter is as wide as it is high. */
const print = (text: string): number => [...text].reduce((w, c) => w + (/[\u1100-\u11ff\u3000-\u9fff\uac00-\ud7af\uff00-\uffef]/.test(c) ? 15 : 9), 0);
test('the stripe says the longest of its texts that has room, and the last one if none has', () => {
  const words = ['A LONG ONE', 'SHORTER', 'IN'], wide = words.map(w => lampsOf(w)!.length); for (const [i, w] of wide.entries()) assert.equal(written(words, w, print).wide, w, words[i]); assert.equal(written(words, wide[0]! - 1, print).wide, wide[1]); assert.equal(written(words, 1, print).wide, wide[2]);
  // A clock running down does not change the words beside it: the figure 1 is narrower than the others, and makes no room.
  const clock = (n: number): readonly string[] => [`MOVE ${n}`, 'MOVE'], room = lampsOf('MOVE 58')!.length; assert.ok(lampsOf('MOVE 11')!.length < room); for (const n of [58, 41, 11]) { assert.deepEqual(written(clock(n), room - 1, print), written(['MOVE'], room, print), String(n)); assert.equal(written(clock(n), room, print).wide, lampsOf(`MOVE ${n}`)!.length); }
  const small = written(['大きな動き', '動き'], 20, print); assert.ok('print' in small && small.print === '動き' && small.wide === 15);
});
test('in every language each of its texts has a form for the narrowest stripe, and a warning one with its minutes', () => {
  const least = columnsOf(LED_MIN), fits = (texts: readonly string[], room: number): boolean => written(texts, room, print).wide <= room, all: Stands[] = [{ what: 'none' }, { what: 'offline' }, { what: 'rests' }];
  for (const unit of ['min', 'h', 'days'] as const) for (const n of [1, 13, 47]) all.push({ what: 'last', t: 0, ago: { n, unit } });
  for (const { code } of LANGUAGES) {
    setLanguage(code, code === 'en' ? {} : JSON.parse(readFileSync(path.join(appRoot, 'i18n', `${code}.json`), 'utf8')) as Record<string, string>);
    for (const stands of all) assert.ok(fits(stripeWords(stands), least), `${code}: ${stripeWords(stands).join(' | ')}`);
    for (const kind of NEWS_KINDS) for (const side of ['up', 'down', null] as const) { const texts = stripeWords({ what: 'news', news: { t: 0, kind, side, coin: null, change: -0.0123, span: 15 } }); assert.ok(fits(texts, least - 8), `${code}: ${texts.join(' | ')}`); }
    for (const than of ['hour', 'usual'] as const) { const warned = stripeWords({ what: 'warning', t: 0, left: 58, than }); assert.ok(fits(warned.filter(text => text.includes('58')), least), `${code}: ${warned.join(' | ')}`); }
  }
  setLanguage('en');
});

test('its place: the middle of what is free, no wider than it needs, not there at all where that is too little', () => {
  assert.equal(ledPlace(0), null); assert.equal(ledPlace(LED_MIN + 2 * SIDE - 1), null); assert.deepEqual(ledPlace(LED_MIN + 2 * SIDE), { width: LED_MIN, right: SIDE });
  for (const free of [340, 441.7, 560, 873.3, 1400]) { const { width, right } = ledPlace(free)!, left = free - width - right; assert.ok(width >= LED_MIN && width <= LED_MAX && width % 2 === 0, `${free}: ${width}`); assert.ok(left >= SIDE - 1 && right >= SIDE && Math.abs(left - right) < 3, `${free}: ${left} and ${right}`); }
  // The notice of a newer page beside it takes its room from it, but never all.
  assert.deepEqual(ledPlace(640, 200), { width: 404, right: 0 }); assert.equal(ledPlace(440, 200)!.width, LED_MIN);
});
