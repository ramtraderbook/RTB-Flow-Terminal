// RTB S1: the Compass opens on our page with no membership or login, and Spanish keeps upstream's free-Compass words.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { CompassSource, compassUrl } from '../src/app/macro/compass-source.ts';
import { FREE_PASS } from '../src/app/plus/config.ts';
import { SECTIONS } from '../src/app/guide/content.ts';
import { mergeGuidePacks } from '../src/rtb/guide/overlay.ts';

const read = (file: string): string => fs.readFileSync(file, 'utf8');
const json = (file: string): Record<string, string> => JSON.parse(read(file)) as Record<string, string>;

test('S1: our page passes the daily Compass files independent of plusTiers; only Horizon keeps the membership gate', () => {
  const main = read('src/app/main.ts');
  assert.match(main, /const daily: DailyFiles = \{ levelsUrl: liqLevelsUrl, near: name => loopbackPage\(location\.hostname\) \? `macro\/\$\{name\}\.json` : null \};/);
  assert.match(main, /daily, members: plusTiers\(\) \? \{ \.\.\.daily, pass: \(now, ent\) => plusPass\(now, ent\)/, 'the Compass files go unconditionally; members (Horizon) is optional');
  assert.doesNotMatch(main, /daily:\s*plusTiers\(\)/, 'the daily Compass files are not gated');
  const compass = read('src/app/macro/compass-source.ts');
  assert.match(compass, /compassUrl\(this\.files\.levelsUrl\(\)\).*await this\.fetch\(url, FREE_PASS, false\)/);
  assert.equal(FREE_PASS, '');
});

test('S1: the Compass source asks compass-open.json beside the levels file with no pass', async () => {
  const levels = 'https://levels.example/v1/btc/liquidations.json';
  assert.equal(compassUrl(levels), 'https://levels.example/v1/plus/btc/compass-open.json');
  const asked: [string, string][] = [];
  const src = new CompassSource({ levelsUrl: () => levels, near: () => null }, async (url, pass) => { asked.push([url, pass]); return { status: 404, body: null }; }, async () => { throw new Error('no near file'); }, () => Date.UTC(2026, 11, 25));
  src.want();
  for (let i = 0; i < 12; i++) await Promise.resolve();
  assert.deepEqual(asked, [['https://levels.example/v1/plus/btc/compass-open.json', '']]);
});

test('S1: the Guide says the Compass is free for everyone, not a member section, and Spanish keeps that sentence', () => {
  const section = SECTIONS.find(s => s.id === 'macro-compass');
  assert.ok(section, 'the Compass guide section is present');
  assert.equal(section.members, undefined, 'the Compass section is not members-only');
  const freeText = 'The **Compass** is free for everyone and covers Bitcoin alone. It shows how far the price sits from its own *balance*, recalculated every day: at ×1 the price is at its balance, at ×0.5 it is half of it, and at ×3 it is three times as much. Seven zones, from *Deep value* to *Extreme risk*, give each reading a name.';
  assert.ok(section.blocks.some(b => b.t === 'p' && b.text === freeText), 'the guide paragraph says the Compass is free');
  assert.ok(!section.blocks.some(b => b.t === 'p' && /part of \*\*Plus\*\*/.test(b.text)), 'the old member wording is gone');
  const merged = mergeGuidePacks(json('src/app/guide/i18n/es.json'), json('src/rtb/guide/i18n/es.json'));
  assert.equal(merged[freeText], json('src/app/guide/i18n/es.json')[freeText], 'upstream Spanish translation is kept by our overlay merge');
  assert.match(merged[freeText] ?? '', /gratis para todos/);
  const app = json('src/app/i18n/es.json');
  assert.equal(app['Compass'], 'Brújula');
  assert.match(app['The service this page reads from has no Compass yet.'] ?? '', /Brújula/);
});
