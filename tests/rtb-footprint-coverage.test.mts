import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { FootprintRecorder, type TradeLike } from '../src/shared/footprint.ts';
import { valueApprox } from '../src/app/footprint/value.ts';
import { HELP } from '../src/app/help.ts';

const MIN = 60_000, HOUR = 60 * MIN, T = Date.UTC(2026, 9, 9, 12);

const trade = (inst: string, m: number, i: number): TradeLike => ({
  instrumentId: inst, tradeId: `${inst}-${m}-${i}`, side: 'buy', price: 100, notionalUsd: 1_000, sourceTimestamp: T + m * MIN,
});

test('minute coverage is the distinct recorded minutes on any market: quiet minutes mark ≈, no ≈ does not prove every market', () => {
  const recorder = new FootprintRecorder(null, () => T + 2 * HOUR);
  const trades: TradeLike[] = [];
  for (let m = 0; m < 60; m++) trades.push(trade('a:BTC', m, m));
  for (let m = 0; m < 5; m++) trades.push(trade('b:BTC', m, m));
  recorder.ingest(trades);
  const bar = recorder.queryMany(['a:BTC', 'b:BTC'], T, T + HOUR, HOUR, 64).bars[0]!;
  assert.equal(bar.minutes, 60, '60 distinct minutes recorded on a (b covered only 5)');
  assert.equal(valueApprox(bar, T, HOUR, T + 2 * HOUR), false, 'a settled bar with every minute started on some market is exact');

  // One quiet minute: no trade recorded on any counted market in minute 59 -> conservative ≈ even though the recorder was listening.
  const quiet = new FootprintRecorder(null, () => T + 2 * HOUR);
  quiet.ingest(trades.slice(0, 59));
  const partial = quiet.queryMany(['a:BTC', 'b:BTC'], T, T + HOUR, HOUR, 64).bars[0]!;
  assert.equal(partial.minutes, 59);
  assert.equal(valueApprox(partial, T, HOUR, T + 2 * HOUR), true, 'a quiet minute has no trade recorded on any market');
});

test('help and panel note state the conservative coverage rule honestly', () => {
  const help = HELP.footprint.body.find(s => s.includes('Point of control per candle'))!;
  assert.ok(help.includes('still forming or settling'), help);
  assert.ok(help.includes('no trade recorded on any of the markets counted'), help);
  assert.ok(help.includes('does not prove every market was recorded for every minute'), help);
  const panel = fs.readFileSync('src/app/footprint/candle-levels.ts', 'utf8');
  assert.match(panel, /forming or settling/);
  assert.match(panel, /no trade recorded on any of the markets counted/);
  assert.match(panel, /does not prove every market was recorded for every minute/);
});

test('help translations say the row middle, not an average, in every language', () => {
  const codes = ['de', 'es', 'fr', 'it', 'ja', 'ko', 'pt', 'ru', 'tr', 'uk', 'zh'];
  for (const code of codes) {
    const pack = JSON.parse(fs.readFileSync(`src/rtb/i18n/${code}.json`, 'utf8')) as Record<string, string>;
    const key = Object.keys(pack).find(k => k.startsWith('In its panel, Point of control per candle'))!;
    assert.ok(key, `${code}: help key`);
    assert.ok(!/precio medio|prezzo medio|preço médio|средняя цена|середня ціна|prix médian|mittlere Preis/i.test(pack[key]), `${code}: average/median wording: ${pack[key]}`);
    assert.ok(!/precio medio|prezzo medio|preço médio|средняя цена|середня ціна/.test(pack[key]));
  }
});
