import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { LANGUAGES } from '../src/app/i18n.ts';
import { SECTIONS } from '../src/app/guide/content.ts';
import { parseInline } from '../src/app/guide/markup.ts';
import { setGuideWords, tg } from '../src/app/guide/words.ts';
import { mergePacks } from '../src/rtb/i18n/overlay.ts';
import { mergeGuidePacks } from '../src/rtb/guide/overlay.ts';

const read = (file: string): Record<string, string> => JSON.parse(fs.readFileSync(path.resolve(file), 'utf8')) as Record<string, string>;
const codes = ['en', ...LANGUAGES.map(l => l.code).filter(code => code !== 'en')];
const sectionNames: Readonly<Record<string, readonly string[]>> = {
  'footprint-levels': ['Footprint', 'Candle levels', 'Point of control per candle', 'Value area per candle', 'Candle levels colour'],
  'footprint-grouping': ['Footprint', 'Price grouping', 'Auto'],
  'footprint-styles': ['Footprint', 'Style', 'Bars · sold × bought', 'Delta profile', 'Volume profile per candle', 'Cells by intensity'],
  'footprint-mode': ['Footprint', 'Footprint mode', 'Heat behind', 'Candles across', 'Show statistics under the candles'],
};

test('the first block names the panel and its controls in bold, in the label each language shows', () => {
  try {
    for (const [id, names] of Object.entries(sectionNames)) {
      const section = SECTIONS.find(s => s.id === id);
      assert.ok(section, `the ${id} section exists`);
      const block = section.blocks[0];
      assert.ok(block && block.t === 'p', `${id}: its first block is a paragraph`);
      for (const code of codes) {
        const page = code === 'en' ? {} : mergePacks(read(`src/app/i18n/${code}.json`), read(`src/rtb/i18n/${code}.json`));
        const guide = code === 'en' ? {} : mergeGuidePacks(read(`src/app/guide/i18n/${code}.json`), read(`src/rtb/guide/i18n/${code}.json`));
        setGuideWords(guide);
        const expected = names.map(name => code === 'en' ? name : page[name] ?? name).sort();
        const bold = parseInline(tg(block.text)).filter(part => part.kind === 'b').map(part => part.text).sort();
        assert.deepEqual(bold, expected, `${id} ${code}: bold names are the panel and its controls as shown`);
      }
    }
  } finally { setGuideWords({}); }
});

test('the candle-levels section says any incomplete candle is marked ≈ with a dashed bracket, and its limit', () => {
  const section = SECTIONS.find(s => s.id === 'footprint-levels');
  assert.ok(section);
  const text = section.blocks.map(block => block.t === 'p' || block.t === 'note' ? block.text : '').join(' ');
  assert.match(text, /still forming/i);
  assert.match(text, /just ended/i);
  assert.match(text, /any (of the )?markets? counted/i);
  assert.match(text, /coverage is not known/i);
  assert.match(text, /≈/);
  assert.match(text, /dashed/i);
  assert.match(text, /block/i);
  assert.match(text, /thin line/i);
  assert.match(text, /not proof/i);
  assert.doesNotMatch(text, /even one minute missing/i, 'no false minute-missing promise');
  assert.doesNotMatch(text, /recorded only in part/i, 'no threshold wording');
});

test('every language translates the honesty paragraph', () => {
  const section = SECTIONS.find(s => s.id === 'footprint-levels');
  assert.ok(section);
  const honesty = section.blocks.find(block => block.t === 'p' && block.text.includes('≈'));
  assert.ok(honesty && honesty.t === 'p', 'the honesty paragraph is present');
  for (const code of codes.filter(code => code !== 'en')) {
    const pack = read(`src/rtb/guide/i18n/${code}.json`);
    assert.ok(typeof pack[honesty.text] === 'string' && pack[honesty.text]!.trim().length > 0, `${code}: honesty paragraph translation`);
  }
});
