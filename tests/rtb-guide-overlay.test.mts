import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { LANGUAGES } from '../src/app/i18n.ts';
import { SECTIONS, type Section } from '../src/app/guide/content.ts';
import { guideStrings, markupOf } from '../src/app/guide/strings.ts';
import { setGuideWords, tg } from '../src/app/guide/words.ts';
import { mergeGuidePacks, RTB_GUIDE_REBRANDED } from '../src/rtb/guide/overlay.ts';
import { RTB_GUIDE_ANCHOR, RTB_MODE_SECTION, RTB_SECTIONS, RTB_SIGNALS_SECTION, joinRtbGuideSections, withRtbGuideSections } from '../src/rtb/guide/sections.ts';

const codes = LANGUAGES.map(l => l.code).filter(code => code !== 'en');
const rtbDir = path.resolve('src', 'rtb', 'guide', 'i18n');
const upstreamDir = path.resolve('src', 'app', 'guide', 'i18n');
const readPack = (file: string): Record<string, string> => JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, string>;
const rtbPack = (code: string): Record<string, string> => readPack(path.join(rtbDir, `${code}.json`));
const upstreamPack = (code: string): Record<string, string> => readPack(path.join(upstreamDir, `${code}.json`));
const ALL_RTB_SECTIONS = [...RTB_SECTIONS, RTB_MODE_SECTION, RTB_SIGNALS_SECTION];
const strings = guideStrings(ALL_RTB_SECTIONS, '');
const rtbIds = ALL_RTB_SECTIONS.map(s => s.id);

test('every language has an RTB guide pack on the same key set, and no key is also in upstream\'s pack of that language', () => {
  assert.ok(fs.existsSync(rtbDir), 'src/rtb/guide/i18n exists');
  const files = fs.readdirSync(rtbDir).filter(name => name.endsWith('.json')).sort();
  assert.deepEqual(files, codes.map(code => `${code}.json`).sort(), 'one RTB guide pack per non-English language');
  const expected = [...new Set([...strings, ...RTB_GUIDE_REBRANDED])].sort();
  assert.ok(expected.length >= 5, `only ${expected.length} RTB guide strings`);
  assert.ok(expected.includes('A candle\'s point of control and value area'), 'the section title');
  assert.ok(expected.some(s => s.includes('Point of control per candle') && s.includes('Value area per candle')), 'the two switches');
  for (const code of codes) {
    const pack = rtbPack(code), upstream = upstreamPack(code);
    assert.deepEqual(Object.keys(pack).sort(), expected, `${code}: RTB pack keys match the RTB guide strings`);
    assert.deepEqual(Object.keys(pack).filter(key => key in upstream), [], `${code}: RTB keys also present in upstream's guide pack`);
    for (const [key, value] of Object.entries(pack)) {
      assert.ok(typeof value === 'string' && value.trim().length > 0, `${code}: "${key.slice(0, 40)}" is empty`);
      assert.notEqual(value, key, `${code}: "${key.slice(0, 40)}" is left in English`);
      const a = markupOf(key), b = markupOf(value), where = `${code}: "${key.slice(0, 50)}"`;
      assert.equal(b.bold, a.bold, `${where}: bold marks`);
      assert.equal(b.italic, a.italic, `${where}: italic marks`);
      assert.equal(b.code, a.code, `${where}: code marks`);
      assert.deepEqual(b.placeholders, a.placeholders, `${where}: placeholders`);
      assert.equal(b.keys.length, a.keys.length, `${where}: key caps`);
      a.keys.forEach((cap, i) => { if (cap !== 'Wheel') assert.equal(b.keys[i], cap, `${where}: the key ${cap}`); });
      assert.ok(!/<|>/.test(value), `${where}: markup`);
    }
  }
  assert.ok(!fs.existsSync(path.join(rtbDir, 'en.json')), 'English is the source text and has no RTB guide pack');
});

test('RTB section ids are unique against upstream\'s and land right after the footprint section', () => {
  assert.deepEqual(rtbIds, ['footprint-levels', 'footprint-grouping', 'footprint-styles', 'footprint-mode', 'footprint-signals'], 'RTB sections keep their order');
  for (const id of rtbIds) assert.match(id, /^[a-z-]+$/);
  const ids = SECTIONS.map(s => s.id);
  assert.equal(new Set(ids).size, ids.length, 'every merged section id is unique');
  const upstream = SECTIONS.filter(s => !rtbIds.includes(s.id));
  for (const id of rtbIds) assert.ok(!upstream.some(s => s.id === id), `RTB id ${id} is not upstream's`);
  assert.deepEqual(SECTIONS, withRtbGuideSections(upstream), 'content.ts joins the RTB sections through the hook');
  const at = SECTIONS.findIndex(s => s.id === 'footprint');
  assert.ok(at >= 0, 'upstream still has its footprint section');
  assert.deepEqual(SECTIONS.slice(at + 1, at + 1 + ALL_RTB_SECTIONS.length).map(s => s.id), rtbIds, 'RTB sections follow the footprint section');
  assert.equal(SECTIONS[at + 1]!.id, 'footprint-levels', 'the first RTB section is the footprint levels section');
});

test('insertion lands after the anchor when present and falls back to the end when it is gone', () => {
  const section = (id: string): Section => ({ id, title: id, blocks: [{ t: 'p', text: `${id} text` }] });
  const base = [section('other'), section('next')];
  assert.deepEqual(withRtbGuideSections(base).map(s => s.id), ['other', 'next', 'footprint-levels', 'footprint-grouping', 'footprint-styles', 'footprint-mode', 'footprint-signals'], 'anchor missing: appended at the end in order');
  assert.deepEqual(withRtbGuideSections([]).map(s => s.id), rtbIds, 'empty list: appended at the end');
  const anchored = [section('other'), section(RTB_GUIDE_ANCHOR), section('next')];
  assert.deepEqual(withRtbGuideSections(anchored).map(s => s.id), ['other', RTB_GUIDE_ANCHOR, 'footprint-levels', 'footprint-grouping', 'footprint-styles', 'footprint-mode', 'footprint-signals', 'next'], 'anchor present: inserted right after it in order');
});

test('the additive join inserts the RTB sections in place after the anchor and falls back to the end', () => {
  const section = (id: string): Section => ({ id, title: id, blocks: [{ t: 'p', text: `${id} text` }] });
  const anchored = [section('other'), section(RTB_GUIDE_ANCHOR), section('next')];
  assert.equal(joinRtbGuideSections(anchored), anchored, 'the same section array is joined in place');
  assert.deepEqual(anchored.map(s => s.id), ['other', RTB_GUIDE_ANCHOR, 'footprint-levels', 'footprint-grouping', 'footprint-styles', 'footprint-mode', 'footprint-signals', 'next'], 'inserted right after the anchor in order');
  const missing = [section('other'), section('next')];
  joinRtbGuideSections(missing);
  assert.deepEqual(missing.map(s => s.id), ['other', 'next', 'footprint-levels', 'footprint-grouping', 'footprint-styles', 'footprint-mode', 'footprint-signals'], 'anchor absent: appended at the end in order');
});

test('a merged guide pack gives upstream precedence and fills only keys upstream lacks', () => {
  const upstream = { shared: 'upstream', onlyUpstream: 'up' }, overlay = { shared: 'overlay', onlyOverlay: 'down' };
  assert.deepEqual(mergeGuidePacks(upstream, overlay), { shared: 'upstream', onlyUpstream: 'up', onlyOverlay: 'down' });
  assert.deepEqual(mergeGuidePacks(upstream, {}), upstream, 'nothing in the overlay leaves upstream as it was');
  assert.equal(mergeGuidePacks({}, overlay).shared, 'overlay', 'a key only the overlay has comes from it');
});

test('runtime: the merged Spanish pack translates RTB guide text and keeps upstream\'s word on a shared key', () => {
  const title = RTB_SECTIONS[0]!.title;
  try {
    const upstream = upstreamPack('es'), overlay = rtbPack('es');
    setGuideWords(mergeGuidePacks(upstream, overlay));
    assert.equal(tg(title), overlay[title]);
    setGuideWords(mergeGuidePacks({ ...upstream, [title]: 'UPSTREAM WINS' }, overlay));
    assert.equal(tg(title), 'UPSTREAM WINS');
  } finally { setGuideWords({}); }
});
