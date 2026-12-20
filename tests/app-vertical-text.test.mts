import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { layDown, writesDown } from '../src/app/vertical-text.ts';
import { gapLabel } from '../src/app/panes/depth-gaps.ts';

// Text along a narrow strip (vertical-text.ts). Until 2026-12-17 the left rail's tabs were turned half round in every language: `vertical-rl` lays
// Latin words on their side, but keeps Chinese, Japanese and Korean characters standing, so those stood on their heads.

const APP = path.join(import.meta.dirname, '../../..', 'src/app');
const files = (dir: string, ext: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory() ? files(path.join(dir, e.name), ext) : e.name.endsWith(ext) ? [path.join(dir, e.name)] : []);

/** The rules of a stylesheet, each selector on its own. */
function rules(css: string): { selector: string; body: string }[] {
  return [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)].flatMap(m => m[1]!.split(/,(?![^(]*\))/).map(s => ({ selector: s.trim(), body: m[2]! })));
}
/** The end of a selector that says which element it styles: `.edge-tab span`. */
const subject = (selector: string): string => selector.split(/\s*[>+~]\s*|\s+/).slice(-2).join(' ');

/** The rules that turn vertical text whatever the language, or lay its characters on their side. */
function turnedWhatever(sheets: readonly string[]): string[] {
  const all = sheets.flatMap(rules), vertical = new Set(all.filter(r => /writing-mode\s*:\s*(vertical|tb)/.test(r.body)).map(r => subject(r.selector)));
  return all.filter(r => /writing-mode\s*:\s*sideways/.test(r.body) || (!r.selector.startsWith('html:not([data-vertical="down"])')
    && (/text-orientation\s*:\s*(sideways|upright)/.test(r.body) || (vertical.has(subject(r.selector)) && /(transform|rotate|scale)\s*:\s*(?!none)/.test(r.body))))).map(r => r.selector);
}

test('a stylesheet turns vertical text only where the language is not written with its characters standing', () => {
  const sheets = files(APP, '.css').map(f => fs.readFileSync(f, 'utf8'));
  assert.ok(sheets.some(s => s.includes('writing-mode: vertical-rl')), 'the edge tabs are still vertical, or this test reads nothing');
  assert.deepEqual(turnedWhatever(sheets), []);
  const tabs = '.edge-tab span { writing-mode: vertical-rl; }';
  assert.deepEqual(turnedWhatever([`${tabs} .flow-col .edge-tab span { transform: rotate(180deg); }`]), ['.flow-col .edge-tab span'], 'the rule that stood them on their heads');
  assert.deepEqual(turnedWhatever([`${tabs} html:lang(en) .edge-tab > span { rotate: .5turn; }`]), ['html:lang(en) .edge-tab > span']);
  assert.deepEqual(turnedWhatever([`${tabs} .x, .side-col .edge-tab span { rotate: 180deg; } .y { writing-mode: sideways-lr; } .z { text-orientation: sideways; }`]), ['.side-col .edge-tab span', '.y', '.z']);
});

test('what turns words on a canvas or in a drawing asks how the page writes them', () => {
  // The order book turns its venues' names besides: always Latin.
  const turning = files(APP, '.ts').filter(f => /rotate\(-(Math\.PI \/ 2|90)/.test(fs.readFileSync(f, 'utf8')));
  assert.ok(turning.length >= 3);
  for (const f of turning) assert.match(fs.readFileSync(f, 'utf8'), /\btextRunsDown\(\)/, path.relative(APP, f));
});

test('the script a language is written in decides', () => {
  const down = ['en', 'de', 'es', 'fr', 'it', 'ja', 'ko', 'pt', 'ru', 'tr', 'uk', 'zh'].filter(writesDown);
  assert.deepEqual(down, ['ja', 'ko', 'zh']);
  for (const code of ['zh-TW', 'zh-Hans', 'ja-JP', 'ko-KR', 'yue']) assert.ok(writesDown(code), code);
  for (const code of ['ja-Latn', 'vi', 'ar', '', 'not a code']) assert.ok(!writesDown(code), code);
});

const measure = (s: string): number => s.length * 6;
const laid = (text: string, across = 0): string[] => layDown(measure, text, 10, across).pieces.map(p => `${p.turned ? '>' : ''}${p.text}`);

test('down a column the characters stand; Latin words, brackets and the long vowel mark turn', () => {
  assert.deepEqual(laid('取引所別フロー'), ['取', '引', '所', '別', 'フ', 'ロ', '>ー']);
  assert.deepEqual(laid('逐笔'), ['逐', '笔']);
  assert.deepEqual(laid('호가창'), ['호', '가', '창']);
  assert.deepEqual(laid('PnL 仓位 (TP)'), ['>PnL ', '仓', '位', '> (TP)']);
  assert.deepEqual(laid('「板」（OI）'), ['>「', '板', '>」（OI）']);
  assert.deepEqual(laid('Flow by venue'), ['>Flow by venue']);
});

test('the pieces follow one another, and a short number stands whole where the column is wide enough', () => {
  const { pieces, length } = layDown(measure, 'OI 変化', 10);
  assert.deepEqual(pieces.map(p => p.at), [9, 23, 33]); assert.equal(length, 38);
  assert.deepEqual(laid('불러오는 중… 42초', 24), ['불', '러', '오', '는', '> ', '중', '>… ', '42', '초']);
  assert.deepEqual(laid('42초', 11), ['>42', '초'], 'wider than the column');
  assert.deepEqual(laid('1234초', 99), ['>1234', '초']);
  assert.deepEqual(layDown(measure, 'ッ。', 10).pieces.map(p => [p.dx, p.dy]), [[1, -1], [6, -6]], 'small kana and stops to the upper right');
});

test('a narrow gap\'s words are judged by how long they are down it', () => {
  assert.deepEqual(gapLabel(measure, '数据源无数据', 20, 80, 60), { lines: ['数据源无数据'], upright: false });
  assert.equal(gapLabel(measure, '数据源无数据', 20, 80, 66), null);
});
