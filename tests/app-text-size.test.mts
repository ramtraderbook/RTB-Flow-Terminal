import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { TEXT_SIZE, TEXT_SIZES, blockAt, readTextSize, scrollToKeep, stepTextSize, type Block } from '../src/app/text-size.ts';

// The size of running text on a touch screen (the "?" explanations and the guide): its steps, what a saved value reads as, and the words at the
// upper edge staying there when the text grows or shrinks.

test('the text begins at a phone\'s reading size, with a step down and steps up', () => {
  assert.equal(TEXT_SIZE, 16);
  assert.ok(TEXT_SIZES.includes(TEXT_SIZE) && TEXT_SIZES[0]! < TEXT_SIZE && TEXT_SIZES.at(-1)! > TEXT_SIZE);
  for (let i = 1; i < TEXT_SIZES.length; i++) assert.ok(TEXT_SIZES[i]! - TEXT_SIZES[i - 1]! >= 2, 'a step is seen');
});

test('A+ and A- go a step at a time and stop at the ends', () => {
  const up: number[] = [TEXT_SIZES[0]!]; for (let i = 0; i < 8; i++) up.push(stepTextSize(up.at(-1)!, 1));
  assert.deepEqual(up.slice(0, TEXT_SIZES.length), [...TEXT_SIZES]);
  assert.equal(up.at(-1), TEXT_SIZES.at(-1));
  assert.equal(stepTextSize(TEXT_SIZES[0]!, -1), TEXT_SIZES[0]);
  for (const size of TEXT_SIZES.slice(0, -1)) assert.equal(stepTextSize(stepTextSize(size, 1), -1), size);
  assert.equal(stepTextSize(17, 1), 18, 'a size that is no step counts as the one the page begins at');
});

test('a saved size is read only when it is one of the steps', () => {
  for (const size of TEXT_SIZES) assert.equal(readTextSize(String(size)), size);
  for (const bad of [null, '', '17', '160', '-16', '16px', '1e1', 'NaN', '{"size":18}', ' 18']) assert.equal(readTextSize(bad), TEXT_SIZE, String(bad));
});

/** Blocks one under the other from `top`, each as tall as its words make it at `size` px in a column 300 px wide, and a heading that does not grow. */
function laid(words: readonly number[], size: number, top: number): Block[] {
  return words.map(chars => { const height = chars === 0 ? 30 : Math.ceil(chars * size * .5 / 300) * size * 1.5, block = { top, height }; top += height + 10; return block; });
}

test('the words at the upper edge stay there at every size, and come back to it', () => {
  const words = [40, 0, 900, 260, 0, 1400, 90, 700, 500], edge = 100;
  for (const scrolled of [1, 60, 333, 700, 1200]) {
    let size = 16, top = edge - scrolled, blocks = laid(words, size, top);
    const at = blockAt(blocks, edge), b = blocks[at]!, part = Math.max(0, (edge - b.top) / b.height);
    for (const next of [18, 20, 23, 20, 18, 16, 14, 16]) {
      const grown = laid(words, next, top), by = scrollToKeep(blocks[at]!, grown[at]!, edge);
      top -= by; size = next; blocks = laid(words, size, top);
      const now = blocks[at]!;
      if (part > 0) assert.ok(Math.abs((edge - now.top) / now.height - part) < 1e-9, `the same part of the block at ${size} px, scrolled ${scrolled}`);
      else assert.ok(Math.abs(now.top - b.top) < 1e-9, 'a block that began below the edge keeps its distance');
      assert.equal(blockAt(blocks, edge), at, 'the same block is being read');
    }
    assert.ok(Math.abs(top - (edge - scrolled)) < 1e-6, 'and the text is where it was');
  }
});

test('the block being read is the first that shows, never one scrolled past or without a height', () => {
  const b = (top: number, height: number): Block => ({ top, height });
  assert.equal(blockAt([b(0, 50), b(60, 50), b(120, 50)], 100), 1);
  assert.equal(blockAt([b(0, 50), b(60, 40), b(120, 50)], 100), 2, 'its last line at the edge is past');
  assert.equal(blockAt([b(90, 0), b(95, 40)], 80), 1, 'an empty one is no text');
  assert.equal(blockAt([b(0, 50)], 100), -1);
  assert.equal(scrollToKeep(b(90, 0), b(90, 0), 100), 0);
});

// The stylesheet's part: every kind of running text takes the size, and the desktop's help and guide do not.
const css = fs.readFileSync('src/app/mobile.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(m => ({ selector: m[1]!.trim(), body: m[2]! }));

test('what takes the size stands under a compact bar alone, and every kind of running text takes it', () => {
  const sized = rules.filter(r => /var\(--read\)/.test(r.body));
  for (const r of sized) for (const part of r.selector.split(/,(?![^(]*\))/)) assert.match(part.trim(), /^html\[data-bar="compact"\]/, part.trim());
  const all = sized.map(r => r.selector).join('\n');
  for (const kind of ['.lead', '.panel-note', '.help-rows', '.help-h', '.more', '.guide-section :is(p, li, .note)', 'table.keys', 'h2', 'figcaption', '.fig-hover', '.guide-hit-t', '.guide-hit-s', '.guide-none', '.guide-link', '.guide-end']) assert.ok(all.includes(kind), kind);
  assert.equal(new RegExp(`--read: ${TEXT_SIZE}px`).test(css), true, 'the stylesheet begins at the same size');
  // The guide opens over a help sheet that stays: a press in either tells both pairs which key is at its end.
  assert.match(fs.readFileSync('src/app/text-size.ts', 'utf8'), /show\(\); for \(const keys of document\.querySelectorAll\('\.text-size'\)\) ends\(keys\);/);
  assert.ok(rules.some(r => r.selector === 'html:not([data-bar="compact"]) .text-size' && /display: none/.test(r.body)), 'no keys on a desktop');
});

test('the Classic frame\'s own sizes give way to the chosen one', () => {
  const weight = (s: string): number => (s.match(/\.[\w-]+|\[[^\]]+\]|:root/g) ?? []).length;
  const bevel = ':root[data-frame="bevel"] .help-body .lead', mine = 'html[data-bar="compact"] .panel .help-body .lead';
  assert.ok(css.includes('html[data-bar="compact"] .panel :is(.help-body, .help-inline) :is(.lead,'), 'the rule this compares');
  assert.ok(weight(mine) >= weight(bevel) && /^html/.test(mine), 'as many classes, and the tag besides');
});

test('every sheet with an explanation and the guide carry the keys, outside what scrolls', () => {
  const ui = fs.readFileSync('src/app/ui.ts', 'utf8'), guide = fs.readFileSync('src/app/guide/guide.ts', 'utf8');
  assert.match(ui, /const reposition = \(rechoose = false\): void => \{\r?\n\s+syncReading\(\);/, 'asked at every drawing, at a "?" pressed inside a panel and at a turn of the phone');
  assert.match(ui, /if \(inHead\) closeButton\.before\(keys\); else root\.append\(keys\);/);
  assert.match(guide, /closeButton\.before\(textSizeKeys\(scroller\)\);/);
});
