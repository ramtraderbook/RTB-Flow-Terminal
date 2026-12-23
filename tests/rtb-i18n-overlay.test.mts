import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { LANGUAGES, setLanguage, t, type Entry, type Pack } from '../src/app/i18n.ts';
import { applyOverlay, mergePacks } from '../src/rtb/i18n/overlay.ts';

const codes = LANGUAGES.map(l => l.code).filter(code => code !== 'en');
const overlayDir = path.resolve('src/rtb/i18n');
const upstreamDir = path.resolve('src/app/i18n');

const readPack = (file: string): Pack => JSON.parse(fs.readFileSync(file, 'utf8')) as Pack;
const overlayOf = (code: string): Pack => readPack(path.join(overlayDir, `${code}.json`));
const upstreamOf = (code: string): Pack => readPack(path.join(upstreamDir, `${code}.json`));

const placeholders = (text: string): string[] => [...text.matchAll(/\{(\w+)\}/g)].map(m => m[1]!).sort();
const forms = (entry: Entry): string[] => typeof entry === 'string' ? [entry] : Object.values(entry).filter((value): value is string => typeof value === 'string');

test('every language has an RTB overlay pack and all eleven hold the same key set', () => {
  assert.ok(fs.existsSync(overlayDir), 'src/rtb/i18n exists');
  const files = fs.readdirSync(overlayDir).filter(name => name.endsWith('.json')).sort();
  assert.deepEqual(files, codes.map(code => `${code}.json`).sort(), 'one overlay pack for each non-English language');
  const first = Object.keys(overlayOf(codes[0]!)).sort();
  assert.ok(first.length > 0, 'the overlay carries RTB texts');
  for (const code of codes) assert.deepEqual(Object.keys(overlayOf(code)).sort(), first, `${code}: overlay keys match ${codes[0]}`);
});

test('no RTB overlay key also lives in upstream\'s pack for the same language', () => {
  for (const code of codes) {
    const upstream = upstreamOf(code);
    const clash = Object.keys(overlayOf(code)).filter(key => key in upstream);
    assert.deepEqual(clash, [], `${code}: overlay keys also in the upstream pack`);
  }
});

test('an RTB overlay translation keeps every placeholder of its English key', () => {
  for (const code of codes) {
    for (const [key, entry] of Object.entries(overlayOf(code))) {
      for (const text of forms(entry)) {
        assert.deepEqual(placeholders(text), placeholders(key), `${code}: placeholders of "${key}"`);
        assert.ok(text.trim().length > 0, `${code}: "${key}" is empty`);
      }
    }
  }
});

test('mergePacks gives upstream precedence and fills only keys upstream lacks', () => {
  const upstream: Pack = { shared: 'upstream', onlyUpstream: 'up' };
  const overlay: Pack = { shared: 'overlay', onlyOverlay: 'over' };
  const merged = mergePacks(upstream, overlay);
  assert.deepEqual(merged, { shared: 'upstream', onlyUpstream: 'up', onlyOverlay: 'over' });
  assert.deepEqual(mergePacks(upstream, {}), upstream, 'nothing in the overlay leaves upstream as it was');
  assert.equal(mergePacks({}, overlay).shared, 'overlay', 'a key only the overlay has comes from it');
});

test('runtime: upstream es pack plus overlay translates RTB texts, keeps upstream Soft, and resets to English', () => {
  try {
    const upstream = upstreamOf('es');
    const overlay: Pack = { ...overlayOf('es'), 'Soft': 'WRONG OVERLAY SOFT' };
    setLanguage('es', upstream);
    applyOverlay(overlay);
    assert.equal(t('Number colours'), 'Color de números');
    assert.equal(t('Bar intensity'), 'Intensidad de barras');
    assert.equal(t('Soft'), upstream['Soft']);
    setLanguage('en');
    assert.equal(t('Number colours'), 'Number colours');
    assert.equal(t('Bar intensity'), 'Bar intensity');
    assert.equal(t('Soft'), 'Soft');
  } finally {
    setLanguage('en');
  }
});
