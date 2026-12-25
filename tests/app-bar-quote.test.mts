/** The price and the day's change in a phone's bar (Karl, 2026-12-23): day-change.ts, bar-quote.ts and the room it gets in the row (toolbar.ts `#fitRow`). */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DAY_MS, DayAgo, changeFrom, changeText, priceAt } from '../src/app/day-change.ts';
import { shortPrice } from '../src/app/bar-quote.ts';

const toolbar = fs.readFileSync('src/app/toolbar.ts', 'utf8'), mobile = fs.readFileSync('src/app/mobile.css', 'utf8'), quote = fs.readFileSync('src/app/bar-quote.ts', 'utf8');
const BAR = 300_000, HOUR = 3_600_000;
const bar = (t: number, open: number, close: number): number[] => [t, open, Math.max(open, close), Math.min(open, close), close, 1];

test('the price a day ago lies on the line from its candle\'s open to its close; an hour without trades keeps the last close, more says nothing', () => {
  const bars = [bar(0, 100, 110), bar(BAR, 110, 100), bar(BAR * 4, 90, 80)];
  assert.equal(priceAt(bars, BAR, 0), 100);
  assert.equal(priceAt(bars, BAR, BAR / 2), 105);
  assert.equal(priceAt(bars, BAR, BAR + BAR / 4), 107.5);
  assert.equal(priceAt(bars, BAR, BAR * 3), 100, 'nothing traded: the last close before it');
  assert.equal(priceAt(bars, BAR, BAR * 4 + HOUR), 80);
  assert.ok(Number.isNaN(priceAt(bars, BAR, BAR * 4 + HOUR + 1)));
  assert.ok(Number.isNaN(priceAt(bars, BAR, -1)), 'before the first candle');
  assert.ok(Number.isNaN(priceAt([], BAR, 0)));
  assert.ok(Number.isNaN(priceAt([[0]], BAR, 0)), 'a candle without prices');
});

test('the change is written with one decimal and a true minus, without a sign where it rounds to nothing, whole from a hundred percent on', () => {
  assert.equal(changeText(changeFrom(104.42, 100)), '+4.4 %');
  assert.equal(changeText(changeFrom(99.7, 100)), '−0.3 %');
  assert.equal(changeText(0.04), '0.0 %');
  assert.equal(changeText(-0.04), '0.0 %');
  assert.equal(changeText(99.94), '+99.9 %');
  assert.equal(changeText(99.96), '+100 %');
  assert.equal(changeText(changeFrom(100, 0)), '');
  assert.equal(changeText(changeFrom(NaN, 100)), '');
});

test('the price is written in five figures, with no more decimals than its market\'s step has', () => {
  assert.equal(shortPrice(46_867.3, 0.1), '46,867');
  assert.equal(shortPrice(1_512.43, 0.01), '1,512.4');
  assert.equal(shortPrice(68.374, 0.001), '68.374');
  assert.equal(shortPrice(68.37, 0.01), '68.37');
  assert.equal(shortPrice(0.30741, 0.0001), '0.3074');
  assert.equal(shortPrice(123_456.7, 0.1), '123,457');
  assert.equal(shortPrice(0), '');
  assert.equal(shortPrice(NaN), '');
});

test('yesterday is read once and again only when the read runs out, a minute after a read that failed, and anew for another market', async () => {
  const asked: [string, number, number][] = []; let told = 0, answer: () => Promise<number[][]> = async () => [];
  const day = new DayAgo((market, from, to) => { asked.push([market, from, to]); return answer(); }, () => { told++; });
  const settle = async (): Promise<void> => { for (let i = 0; i < 4; i++) await Promise.resolve(); };
  const now = 1_766_500_000_000, first = Math.floor((now - DAY_MS - HOUR) / BAR) * BAR;
  assert.ok(Number.isNaN(day.at('', now)));
  assert.equal(asked.length, 0, 'no market yet, nothing to read');
  answer = async () => Array.from({ length: 84 }, (_, i) => bar(first + i * BAR, 200 + i, 201 + i));
  assert.ok(Number.isNaN(day.at('a', now)));
  day.at('a', now + 1);
  await settle();
  assert.deepEqual(asked, [['a', first, first + 7 * HOUR]], 'from an hour before the moment to six hours after it');
  assert.equal(told, 1);
  const then = day.at('a', now);
  assert.ok(then > 212 && then < 214, String(then));
  assert.ok(day.at('a', now + 5 * HOUR) > then, 'the reference moves with the clock');
  assert.equal(asked.length, 1);
  answer = async () => { throw new Error('refused'); };
  assert.ok(day.at('a', now + 6.2 * HOUR) > 0, 'what was read still stands while the next stretch is asked for');
  await settle(); day.at('a', now + 6.2 * HOUR + 59_000);
  assert.equal(asked.length, 2, 'not asked again within the minute');
  day.at('a', now + 6.2 * HOUR + 60_000); await settle();
  assert.equal(asked.length, 3);
  assert.ok(Number.isNaN(day.at('b', now)), 'another market never shows this one\'s');
  await settle();
  assert.equal(asked.length, 4);
  assert.equal(told, 1);
});

test('an answer that comes after the market changed is dropped', async () => {
  let give: (bars: number[][]) => void = () => {}, told = 0;
  const day = new DayAgo(() => new Promise(resolve => { give = resolve; }), () => { told++; });
  const now = 1_766_500_000_000, first = Math.floor((now - DAY_MS - HOUR) / BAR) * BAR, bars = Array.from({ length: 84 }, (_, i) => bar(first + i * BAR, 200, 200));
  day.at('a', now); const old = give;
  day.at('b', now); old(bars);
  await Promise.resolve(); await Promise.resolve();
  assert.ok(Number.isNaN(day.at('b', now)));
  assert.equal(told, 0);
});

test('the bar writes from the price as it comes, a few times a second at most, and on a computer not at all', () => {
  assert.match(quote, /store\.subscribe\(\(_state, changed\) => \{ if \(changed\.has\('mark'\)/);
  assert.match(quote, /if \(this\.#timer \|\| !compactBar\(\)\) return;/);
  assert.match(quote, /const WRITE_MS = 250;/);
  assert.match(mobile, /^\.bar-quote \{ display: none; \}$/m, 'only the compact bar shows it');
  assert.doesNotMatch(fs.readFileSync('src/app/styles.css', 'utf8'), /bar-quote/);
});

test('Install stays in the bar until the page is installed, never in a menu; the price has the room after it (Karl, 2026-12-23)', () => {
  assert.match(toolbar, /this\.#brand, this\.#coin, this\.quote\.root, this\.#spacer, this\.#installBar\.root, this\.#tapeView, this\.#waves, this\.#status, this\.#flip, this\.#more,/);
  // Nothing that makes room hides the Install key: only a computer's bar has none, and the word beside its arrow goes on a narrow screen.
  const hides = [...mobile.matchAll(/([^{}]*install-bar[^{}]*)\{[^}]*display: none/g)].map(m => m[1]!.trim().split('\n').at(-1)!);
  assert.ok(hides.length > 1);
  for (const selector of hides) assert.match(selector, /^\.install-bar$|\.install-label$/, selector);
  const fit = toolbar.slice(toolbar.indexOf('  #fitRow(): void {'), toolbar.indexOf('   * Scale the full bar, or break it into rows'));
  assert.doesNotMatch(fit, /installBar/);
  assert.match(toolbar, /roomFor\.observe\(this\.#coin\); roomFor\.observe\(this\.#installBar\.root\);\n\s*this\.quote\.onWidth = \(\) => this\.#askRow\(\);/);
});

test('the row tries one line, then two, and only then lets the mark and the Waves go, the price last; measured, never by a width', () => {
  const fit = toolbar.slice(toolbar.indexOf('  #fitRow(): void {'), toolbar.indexOf('   * Scale the full bar, or break it into rows'));
  assert.match(fit, /waves \? \[\[false, false\], \[true, false\], \[false, true\], \[true, true\]\] : \[\[false, false\], \[true, false\]\];/);
  assert.match(fit, /if \(this\.quote\.known && \(\(fits\('line', false, false\) && pressable\(\)\) \|\| away\.some\(\(\[m, w\]\) => fits\('stack', m, w\)\)\)\) return;\n\s*away\.some\(\(\[m, w\]\) => fits\('none', m, w\)\);/);
  assert.match(mobile, /\.toolbar \.brand\.no-room \{ display: none; \}/);
  assert.doesNotMatch(mobile, /flex-wrap: wrap; min-width: 0; height: 22px/, 'the mark no longer folds away into an empty place');
});

test('light or dark is a tool of a phone\'s Settings, with its words, where the bar has no key for it', () => {
  assert.match(toolbar, /section\('tools', t\('Tools'\), \[tiles\(this\.#tour, this\.#flipTile, /);
  assert.match(toolbar, /#flipTile = el\('button', \{ type: 'button', class: 'flip-tile', onclick: \(\) => this\.flipTheme\(\) \}/);
  assert.match(mobile, /html\[data-layout\^="phone"\]\[data-bar="compact"\] \.toolbar \.flip-btn \{ display: none; \}\nhtml:not\(\[data-layout\^="phone"\]\) \.flip-tile \{ display: none; \}/);
});
