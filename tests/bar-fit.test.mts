import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { BAR_ZOOM_FLOOR, COLLAPSE_HYSTERESIS_PX, DEFAULT_COLLAPSE_ORDER, ROWS_ORDER, arrangeBar, fitBar, planBarCollapse, rowsOf } from '../src/app/bar-fit.ts';

/** The decks of the full top bar as measured in Chrome (2026-10-25): Market, Time, Heatmap, Panels, Chart, Alerts and the page's own, with their gaps and padding. */
const DECKS = [238, 139, 298, 270, 384, 106, 117], GAP = 3, PAD = 12;
const NATURAL = DECKS.reduce((a, b) => a + b, 0) + GAP * (DECKS.length - 1) + PAD;
const rowWidth = (r: readonly number[]): number => r.reduce((a, b) => a + b, 0) + GAP * Math.max(0, r.length - 1) + PAD;

test('a window the decks fit in at their own size leaves the bar as it is', () => {
  assert.equal(NATURAL, 1582);
  for (const width of [NATURAL, 1600, 1920, 2560, 3840]) assert.deepEqual(fitBar(DECKS, GAP, PAD, width), { zoom: 1, breaks: [] }, `${width}`);
});

test('a window a little too narrow scales the bar to fit one row, by the hundredth below what fits, never over', () => {
  assert.deepEqual(fitBar(DECKS, GAP, PAD, 1536), { zoom: 0.97, breaks: [] });
  assert.deepEqual(fitBar(DECKS, GAP, PAD, 1500), { zoom: 0.94, breaks: [] }, 'Karl\'s screenshot: the Tools deck alone on a second row');
  assert.deepEqual(fitBar(DECKS, GAP, PAD, 1440), { zoom: 0.91, breaks: [] });
  assert.deepEqual(fitBar(DECKS, GAP, PAD, 1366), { zoom: 0.86, breaks: [] }, 'the commonest laptop width is one row');
  for (let width = 1346; width < NATURAL; width += 7) {
    const fit = fitBar(DECKS, GAP, PAD, width);
    if (!fit.breaks.length) assert.ok(NATURAL * fit.zoom <= width, `${width}: what is scaled fits`);
  }
});

test('the zoom never rises as the window narrows while the bar is one row, and stays at or over the floor', () => {
  let last = 1;
  for (let width = 1700; width >= 1300; width -= 3) {
    const fit = fitBar(DECKS, GAP, PAD, width);
    assert.ok(fit.zoom >= BAR_ZOOM_FLOOR && fit.zoom <= 1);
    if (fit.breaks.length) break;
    assert.ok(fit.zoom <= last + 1e-9, `${width}`);
    last = fit.zoom;
  }
});

test('under the floor the bar is two rows, broken where the longer row is shortest, at its own size', () => {
  const fit = fitBar(DECKS, GAP, PAD, 1280);
  assert.deepEqual(fit, { zoom: 1, breaks: [3] }, 'Market, Time, Heatmap over Panels, Chart, Alerts, Tools');
  const longest = Math.max(...rowsOf(DECKS, fit.breaks).map(rowWidth));
  assert.ok(longest <= 1280);
  // No other break gives a shorter longer row.
  for (let k = 1; k < DECKS.length; k++) assert.ok(Math.max(...rowsOf(DECKS, [k]).map(rowWidth)) >= longest, `break before ${k}`);
  assert.deepEqual(fitBar(DECKS, GAP, PAD, 1024), { zoom: 1, breaks: [3] });
  assert.deepEqual(fitBar(DECKS, GAP, PAD, 800), { zoom: 0.89, breaks: [3] }, 'two rows scaled, while they fit at the floor');
});

test('never a row that does not fit: a narrower window takes a third row, balanced, before any row overflows', () => {
  for (let width = 1600; width >= 520; width -= 5) {
    const fit = fitBar(DECKS, GAP, PAD, width);
    const rows = rowsOf(DECKS, fit.breaks);
    assert.ok(fit.zoom >= BAR_ZOOM_FLOOR && fit.zoom <= 1, `${width}`);
    for (const r of rows) assert.ok(rowWidth(r) * fit.zoom <= width + 1e-9, `${width}: a row of ${r.join('+')} at ${fit.zoom}`);
    assert.deepEqual([...fit.breaks].sort((a, b) => a - b), fit.breaks, 'whole decks in their order');
  }
  const three = fitBar(DECKS, GAP, PAD, 700);
  assert.equal(three.breaks.length, 2, 'at 700 px three rows');
  const widths = rowsOf(DECKS, three.breaks).map(rowWidth);
  assert.ok(Math.min(...widths) / Math.max(...widths) > 0.6, `rows of ${widths.join(', ')} px: none a small deck left over`);
  // The rows only ever grow in number as the window narrows.
  let last = 0;
  for (let width = 1600; width >= 520; width -= 5) { const n = fitBar(DECKS, GAP, PAD, width).breaks.length; assert.ok(n >= last, `${width}`); last = n; }
});

test('a floor of 1 (the bevel frame, whose pressed borders snap apart under a fractional zoom) never scales: rows at its own size', () => {
  for (const width of [1500, 1440, 1366, 1280]) assert.deepEqual(fitBar(DECKS, GAP, PAD, width, 1), { zoom: 1, breaks: [3] }, `${width}`);
  assert.deepEqual(fitBar(DECKS, GAP, PAD, 1600, 1), { zoom: 1, breaks: [] });
  assert.equal(fitBar(DECKS, GAP, PAD, 800, 1).breaks.length, 2, 'three rows where two would need scaling');
});

test('degenerate inputs leave the bar alone', () => {
  assert.deepEqual(fitBar([], GAP, PAD, 1000), { zoom: 1, breaks: [] });
  assert.deepEqual(fitBar([500], GAP, PAD, 100), { zoom: 1, breaks: [] });
  assert.deepEqual(fitBar(DECKS, GAP, PAD, 0), { zoom: 1, breaks: [] }, 'a bar not laid out yet');
  assert.deepEqual(fitBar(DECKS, GAP, PAD, NaN), { zoom: 1, breaks: [] });
  assert.equal(fitBar(DECKS, GAP, PAD, 300).breaks.length, DECKS.length - 1, 'narrower than any deck: a deck a row, at the floor');
});

const IDS = ['market', 'time', 'heat', 'panels', 'chart', 'alerts', 'tools'];

test('one row keeps the decks in their own order; rows put Alerts beside Heatmap, and come out even', () => {
  for (const width of [1600, 1440, 1366]) assert.deepEqual(arrangeBar(IDS, DECKS, GAP, PAD, width).order, [0, 1, 2, 3, 4, 5, 6], `${width}`);
  const rows = arrangeBar(IDS, DECKS, GAP, PAD, 1280);
  assert.deepEqual(rows.order.map(k => IDS[k]), ROWS_ORDER.filter(id => IDS.includes(id)));
  assert.deepEqual(rows.fit, { zoom: 1, breaks: [4] }, 'Market, Time, Heatmap, Alerts over Panels, Chart and the page\'s own');
  const lens = (order: readonly number[], breaks: readonly number[]): number[] => rowsOf(order.map(k => DECKS[k]!), breaks).map(rowWidth);
  const even = lens(rows.order, rows.fit.breaks), own = lens([0, 1, 2, 3, 4, 5, 6], fitBar(DECKS, GAP, PAD, 1280).breaks);
  assert.ok(Math.max(...even) / Math.min(...even) < 1.05, `rows of ${even.join(', ')} px`);
  assert.ok(Math.max(...own) / Math.min(...own) > 1.25, `in their own order ${own.join(', ')} px`);
  // Whatever the width, every row it gives fits.
  for (let width = 1340; width >= 520; width -= 10) {
    const a = arrangeBar(IDS, DECKS, GAP, PAD, width);
    for (const r of lens(a.order, a.fit.breaks)) assert.ok(r * a.fit.zoom <= width + 1e-9, `${width}`);
  }
});

test('a deck the rows order does not name follows, in its own order', () => {
  const a = arrangeBar(['market', 'extra', 'time', 'heat', 'panels', 'chart', 'alerts', 'tools'], [238, 50, 139, 298, 270, 384, 106, 117], GAP, PAD, 1000);
  assert.deepEqual(a.order, [0, 2, 3, 6, 4, 5, 7, 1]);
});

test('planBarCollapse keeps all decks expanded on wide screens, collapses Alerts -> Panels -> Chart before wrapping, protects PLUS, and uses hysteresis', () => {
  const ids = ['market', 'time', 'heat', 'panels', 'chart', 'alerts', 'plus', 'tools'];
  const exp = [238, 139, 298, 270, 300, 135, 140, 117]; // natural total = 1670 px
  const col = [238, 139, 298, 76, 74, 72, 140, 117];
  assert.equal(DEFAULT_COLLAPSE_ORDER.includes('plus'), false, 'PLUS is never collapsible');
  assert.equal(DEFAULT_COLLAPSE_ORDER.includes('market'), false);
  assert.equal(DEFAULT_COLLAPSE_ORDER.includes('time'), false);
  assert.equal(DEFAULT_COLLAPSE_ORDER.includes('heat'), false);
  assert.equal(DEFAULT_COLLAPSE_ORDER.includes('tools'), false);

  // 1920px & 2560px: all 8 decks expanded on 1 row at zoom 1.
  for (const w of [1670, 1920, 2560, 3840]) {
    const p = planBarCollapse(ids, exp, col, GAP, PAD, w);
    assert.deepEqual(p.collapsed, [], `${w}: none collapsed`);
    assert.deepEqual(p.fit, { zoom: 1, breaks: [] }, `${w}: 1 row at zoom 1`);
  }

  // 1620px: only Alerts collapses (1670 - 63 = 1607 <= 1620).
  const p1620 = planBarCollapse(ids, exp, col, GAP, PAD, 1620);
  assert.deepEqual(p1620.collapsed, ['alerts']);
  assert.deepEqual(p1620.fit, { zoom: 1, breaks: [] });

  // 1440px: Alerts + Panels collapse (1607 - 194 = 1413 <= 1440); Chart & PLUS stay expanded!
  const p1440 = planBarCollapse(ids, exp, col, GAP, PAD, 1440);
  assert.deepEqual(p1440.collapsed, ['alerts', 'panels']);
  assert.deepEqual(p1440.fit, { zoom: 1, breaks: [] });

  // 1366px & 1280px (including Bevel floor = 1): Alerts + Panels + Chart collapse (1413 - 226 = 1187 <= 1280); Market, Time, Heatmap, PLUS, LMF stay expanded on 1 crisp unscaled row!
  for (const w of [1366, 1280]) {
    for (const floor of [BAR_ZOOM_FLOOR, 1]) {
      const p = planBarCollapse(ids, exp, col, GAP, PAD, w, floor);
      assert.deepEqual(p.collapsed, ['alerts', 'panels', 'chart'], `${w} floor=${floor}`);
      assert.deepEqual(p.fit, { zoom: 1, breaks: [] }, `${w} floor=${floor}: 1 unscaled row`);
      assert.equal(p.collapsed.includes('plus'), false, 'PLUS stays expanded');
    }
  }

  // Hysteresis: once Alerts collapsed at 1620, widening to 1675 (< 1670 + 24) keeps Alerts collapsed; widening to 1694 (>= 1670 + 24) expands it cleanly.
  const hold = planBarCollapse(ids, exp, col, GAP, PAD, 1670 + COLLAPSE_HYSTERESIS_PX - 1, BAR_ZOOM_FLOOR, ROWS_ORDER, new Set(['alerts']));
  assert.deepEqual(hold.collapsed, ['alerts'], 'hysteresis prevents flicker near boundary');
  const release = planBarCollapse(ids, exp, col, GAP, PAD, 1670 + COLLAPSE_HYSTERESIS_PX, BAR_ZOOM_FLOOR, ROWS_ORDER, new Set(['alerts']));
  assert.deepEqual(release.collapsed, [], 'expands cleanly once past hysteresis buffer');

  // Very narrow desktop (900px): all collapsible decks stay collapsed, PLUS stays expanded, falls back cleanly to 2 balanced rows without overflow.
  const p900 = planBarCollapse(ids, exp, col, GAP, PAD, 900, 1);
  assert.deepEqual(p900.collapsed, ['alerts', 'panels', 'chart']);
  assert.equal(p900.collapsed.includes('plus'), false);
  assert.ok(p900.fit.breaks.length >= 1, 'wraps into balanced rows when narrower than compacted bar');
  const eff900 = ids.map((id, k) => p900.collapsed.includes(id) ? col[k]! : exp[k]!);
  for (const r of rowsOf(p900.order.map(k => eff900[k]!), p900.fit.breaks)) {
    assert.ok(rowWidth(r) * p900.fit.zoom <= 900 + 1e-9, `row fits 900px`);
  }
});

test('a folded deck is an upright key with a figure and no word, under a title that is never turned, in every language', () => {
  const css = fs.readFileSync('src/app/styles.css', 'utf8'), ts = fs.readFileSync('src/app/toolbar.ts', 'utf8');
  const key = css.match(/\n\.toolbar\.cockpit \.deck > \.deck-collapse-btn \{([^}]*)\}/)?.[1] ?? '';
  assert.match(key, /flex-direction: column/);
  for (const rule of css.match(/[^{}]*(?:deck-collapse|\.deck > legend)[^{}]*\{[^}]*\}/g) ?? []) assert.doesNotMatch(rule, /writing-mode|text-orientation/, rule);
  assert.match(ts, /const figure = String\(onIds\.length\);/, 'the key shows how many are on');
  assert.match(ts, /const aria = `\$\{info\.title\}: \$\{text\}`;/, 'and its name says it in words');
});
test('the lamp, the figure and the arrow of a folded deck stand in the middle of its key, whatever the lamps look like', () => {
  // The lamp styles make room at a key's left, where the lamp of an ordinary key is; an upright key has its lamp on top (Karl, 2026-12-25: "shouldn't these be centered nicely?").
  const css = fs.readFileSync('src/app/styles.css', 'utf8'), chrome = fs.readFileSync('src/app/chrome.css', 'utf8'), weight = (sel: string): number => (sel.match(/\.[\w-]+|\[[^\]]+\]|:(?!not\(|:)[\w-]+/g) ?? []).length;
  const key = [...css.matchAll(/\n(:root [^{}]*\.deck-collapse-btn[^{},]*) \{([^}]*)\}/g)], room = key.find(r => !r[1]!.includes('::before') && r[2]!.includes('padding'))!, lamp = key.find(r => r[1]!.includes('::before'))!; assert.ok(room && lamp);
  const [, right, , left] = room[2]!.match(/padding: (\S+) (\S+) (\S+?)(?: (\S+))?;/)!.slice(1); assert.equal(left ?? right, right, 'as much room on its left as on its right'); assert.match(lamp[2]!, /position: static/); assert.match(lamp[2]!, /margin: 0/); assert.match(lamp[2]!, /transform: none/);
  // It has to win over every rule that gives a key such room.
  const rivals = [...chrome.matchAll(/([^{}]+)\{([^}]*padding-left[^}]*)\}/g)].flatMap(r => r[1]!.replace(/\/\*[^]*?\*\//g, '').split(',')).map(x => x.trim()).filter(x => x.includes('.led-btn') && !x.includes('::')); assert.ok(rivals.length > 0); for (const r of rivals) assert.ok(weight(room[1]!) > weight(r), `${r} (${weight(r)}) against ${weight(room[1]!)}`);
});
