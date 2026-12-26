// What Skiron says (src/app/inner/skiron-words.ts, and every text of its files and its Guide page): the line in the legend, the card of the next hour's
// block, and that no sentence claims more than a map holds. Every figure is invented.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { clock } from '../src/app/format.ts';
import { SECTIONS } from '../src/app/guide/content.ts';
import type { InfoLine } from '../src/app/infobox.ts';
import type { SkironMap } from '../src/app/inner/files.ts';
import { skironBars } from '../src/app/inner/skiron-map.ts';
import { skironMark } from '../src/app/inner/skiron-mark.ts';
import { barSpot, blockCard, legendWords, pastSpot } from '../src/app/inner/skiron-words.ts';

const HOUR = 3_600_000, T = Date.UTC(2026, 11, 22, 14), now = T + 60_000;
/** Four steps of 1 %: 62 % of it forced buying, the rest forced selling, 4 % past the ends. */
const map: SkironMap = { t: T, mark: 50_000, first: 49_000, step: 0.01, sell: [300, 60, 0, 0], buy: [0, 20, 380, 200], past: [20, 0, 0, 20], unit: 1_000 };
const text = (lines: readonly InfoLine[]): string[] => lines.map(l => [l.label, l.text].filter(Boolean).join(': ')), said = (lines: readonly InfoLine[]): string => text(lines).join('\n');

test('the legend names the side with more of the map and its share, the hour it is for, and "if liquidations happen"', () => {
  const w = legendWords({ state: 'ready', map, now, then: false }), span = `${clock(T)} to ${clock(T + HOUR)}`;
  assert.deepEqual(w.texts, [`Skiron · ${span} · if liquidations happen: 62 % forced buying`, 'Skiron · if liquidations happen: 62 % forced buying', 'Skiron · 62 % forced buying']); assert.equal(w.share, '62 %'); assert.equal(w.side, 'buy');
  const other = legendWords({ state: 'ready', map: { ...map, sell: map.buy, buy: map.sell }, now, then: false }); assert.equal(other.side, 'sell'); assert.match(other.texts[0]!, /: 62 % forced selling$/);
  assert.equal(legendWords({ state: 'ready', map, now: T + 10 * 60_000, then: false }).texts[1], `Skiron · late · map from ${clock(T)}`, 'a late one says so before its share');
  assert.equal(legendWords({ state: 'ready', map, now: T + 10 * 60_000, then: true }).texts[0], `Skiron · ${span}, as saved at the time · if liquidations happen: 62 % forced buying`, 'in replay it is that hour\'s, and never late');
});
test('without a map the legend says why, in plain words', () => {
  const of = (state: 'loading' | 'none' | 'lost', then = false): readonly string[] => legendWords({ state, map: null, now, then }).texts;
  assert.deepEqual(of('loading'), ['Skiron · Loading…']); assert.deepEqual(of('none'), ['Skiron · no map right now']); assert.deepEqual(of('lost'), ['Skiron · cannot be reached right now']); assert.deepEqual(of('none', true), ['Skiron · no map was saved for this hour']);
});

test('a bar of the next hour: its prices, each side\'s share of the whole map, and until when, if any happen', () => {
  const bars = skironBars(map), lines = text(blockCard(map, barSpot(bars[1]!), { now, then: false }));
  assert.equal(lines[0], `Skiron · ${clock(T)} to ${clock(T + HOUR)}`); assert.deepEqual(lines.slice(1), ['Price: 49,492 – 49,990', 'Forced buying: 2.0 %', 'Forced selling: 6.0 %', `Shares of the whole map, if liquidations happen before ${clock(T + HOUR)}.`, 'Updated every minute.']);
  for (const [at, then] of [[T + 5 * 60_000, false], [now, true]] as const) assert.ok(!said(blockCard(map, barSpot(bars[1]!), { now: at, then })).includes('every minute'), 'not of a late map, nor of a saved one');
  const buy = blockCard(map, barSpot(bars[2]!), { now, then: false }).find(l => l.label === 'Forced buying')!; assert.equal(buy.color, 'below', 'the theme\'s buy colour, as the box names it');
  assert.ok(text(blockCard(map, barSpot(bars[2]!), { now: T + 5 * 60_000, then: false })).includes(`late · map from ${clock(T)}`)); assert.ok(!said(blockCard(map, barSpot(bars[2]!), { now: T + 5 * 60_000, then: true })).includes('late'));
  assert.deepEqual(text(blockCard(map, pastSpot(map, 'above'), { now, then: false })).slice(1, 4), ['Price: above 51,000', 'Forced buying: 2.0 %', 'Forced selling: 0 %']);
  assert.deepEqual(text(blockCard(map, pastSpot(map, 'below'), { now, then: false })).slice(1, 4), ['Price: below 49,000', 'Forced buying: 0 %', 'Forced selling: 2.0 %']);
});

test('no text of Skiron\'s promises anything: never that they will come, a chance, an amount, or a direction', () => {
  const files = fs.readdirSync('src/app/inner').filter(f => /^skiron.*\.ts$/.test(f)).map(f => fs.readFileSync(`src/app/inner/${f}`, 'utf8')), texts: string[] = [];
  for (const s of files) for (const m of s.matchAll(/\bt\('((?:[^'\\]|\\.)*)'/g)) texts.push(m[1]!.replace(/\\'/g, '\''));
  const page = SECTIONS.find(s => s.id === 'skiron')!; for (const b of page.blocks) { if ('text' in b && typeof b.text === 'string') texts.push(b.text); if ('caption' in b && typeof b.caption === 'string') texts.push(b.caption); if ('rows' in b) for (const row of b.rows) texts.push(...row); }
  const drawn = [.../const skiron: Scene = skironScene\([\s\S]*?\}\)\);/.exec(fs.readFileSync('src/app/guide/figures.ts', 'utf8'))![0].matchAll(/tg\('((?:[^'\\]|\\.)*)'/g)].map(m => m[1]!.replace(/\\'/g, '\'')); texts.push(...drawn);
  assert.ok(drawn.length >= 4 && texts.length > 45, `${drawn.length} of the figure, ${texts.length} in all`);
  for (const s of texts) { assert.doesNotMatch(s, /\bwill\b|\bsignal|accura|predict|forecast|probab|\bchance|\blikely|guarantee|\bhit rate|\$\s?\d/i, s); assert.doesNotMatch(s, /\bgreen\b|\bred\b/i, `a side goes by its colour's name in the theme: ${s}`); }
  // Wherever a share of the hour ahead is told, so is the "if".
  for (const s of texts.filter(x => /\{share\} forced/.test(x))) assert.match(s, /^if liquidations happen: /);
});

test("its mark is a sail, forced buying's half above forced selling's, and the whole sign where there is room for it", () => {
  const small = skironMark(14), whole = skironMark(24), top = (svg: string, half: string): number => Number(new RegExp(`class="${half}" d="M[\\d.]+ ([\\d.]+)`).exec(svg)?.[1] ?? NaN), side = (svg: string): number => Number(/viewBox="0 0 (\d+)/.exec(svg)![1]);
  for (const [svg, size] of [[small, 14], [whole, 24]] as const) {
    assert.ok(top(svg, 'up') < top(svg, 'down') && top(svg, 'down') < side(svg)); assert.match(svg, new RegExp(`width="${size}" height="${size}"`));
    assert.match(svg, /class="up"[^>]*fill="var\(--bid\)"/); assert.match(svg, /class="down"[^>]*fill="var\(--ask\)"/); assert.match(svg, /stroke="currentColor"/);
  }
  assert.ok(side(small) === 14 && side(whole) === 24, 'each on its own square: a pixel of the mark is a pixel of the screen');
});
