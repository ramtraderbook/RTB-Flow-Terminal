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
const names = ['Footprint', 'Candle levels', 'Point of control per candle', 'Value area per candle'] as const;

test('the first block names the panel and its controls in bold, in the label each language shows', () => {
  const section = SECTIONS.find(s => s.id === 'footprint-levels');
  assert.ok(section, 'the footprint-levels section exists');
  const block = section.blocks[0];
  assert.ok(block && block.t === 'p', 'its first block is a paragraph');
  try {
    for (const code of codes) {
      const page = code === 'en' ? {} : mergePacks(read(`src/app/i18n/${code}.json`), read(`src/rtb/i18n/${code}.json`));
      const guide = code === 'en' ? {} : mergeGuidePacks(read(`src/app/guide/i18n/${code}.json`), read(`src/rtb/guide/i18n/${code}.json`));
      setGuideWords(guide);
      const expected = names.map(name => code === 'en' ? name : page[name] ?? name).sort();
      const bold = parseInline(tg(block.text)).filter(part => part.kind === 'b').map(part => part.text).sort();
      assert.deepEqual(bold, expected, `${code}: bold names are the panel and its controls as shown`);
    }
  } finally { setGuideWords({}); }
});

test('the candle-levels section says any incomplete candle is marked ≈ with a dashed bracket', () => {
  const section = SECTIONS.find(s => s.id === 'footprint-levels');
  assert.ok(section);
  const text = section.blocks.map(block => block.t === 'p' || block.t === 'note' ? block.text : '').join(' ');
  assert.match(text, /still forming/i);
  assert.match(text, /not recorded in full/i);
  assert.match(text, /one minute/i);
  assert.match(text, /unknown coverage/i);
  assert.match(text, /≈/);
  assert.match(text, /dashed/i);
  assert.doesNotMatch(text, /recorded only in part/i, 'no threshold wording');
});
