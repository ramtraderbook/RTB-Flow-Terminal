import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PALETTES, cautionInk, chromeFor, contrastRatio } from '../src/app/theme.ts';
import { HEAD_INSET, HEAD_PITCH, PLATE_H, bodyFont, firstLine, footScale, headBand, liqHeading, nameFont, plateTop, roleFont, roleInk, rowNameSize, rowNameTop, toolsH, toolsRight } from '../src/app/map-top.ts';

test('the map\'s top strip is one grid: the tools\' row, then every column\'s first line (Karl, 2026-11-21)', () => {
  // A map button is 26 px from 8 px down; the Bevel frame's are 23 px (styles.css), so its first line is 3 px higher.
  assert.equal(toolsH(undefined), 26); assert.equal(toolsH('editor'), 26); assert.equal(toolsH('bevel'), 23);
  assert.equal(firstLine(undefined), 38, '4 px under the tools\' row'); assert.equal(firstLine('bevel'), 35);
  // A name on the tools' row reads level with the buttons' labels: 10 px words centred on the button's middle.
  assert.equal(rowNameTop(undefined), 15); assert.equal(rowNameTop('bevel'), 14);
  for (const frame of [undefined, 'bevel']) {
    const middle = 8 + toolsH(frame) / 2, words = rowNameTop(frame) + 5;
    assert.ok(Math.abs(words - middle) <= 1, `level with the buttons (${frame ?? 'editor'}): ${words} against ${middle}`);
  }
  // A name alone (the profile column), two lines of figures (a measure's column without its difference), three, and the gap after them.
  assert.equal(headBand(undefined, 0), 42);
  assert.equal(headBand(undefined, 2), 38 + 2 * HEAD_PITCH + 4); assert.equal(headBand(undefined, 3), 78); assert.equal(headBand('bevel', 2), 63);
  assert.equal(HEAD_INSET, 7, 'every column\'s words, and its button, stand 7 px in');
});

test('the liquidation column\'s heading: its lines, then History, a map button, inside the band', () => {
  // The take profits weighed against the levels, and History under that line; the band covers History and its 3 px shadow (Karl, 2026-12-13:
  // LEVEL MAX, CUM MAX and TP MAX stood over it and hid the profiles: 36 px less of them).
  assert.deepEqual(liqHeading(undefined, 1, true), { first: 38, historyTop: 54, band: 54 + 26 + 3 + 4 });
  // A split of traders: that line and whose or which levels the columns hold, then History.
  assert.deepEqual(liqHeading(undefined, 2, true), { first: 38, historyTop: 66, band: 99 });
  // Without History (loading, or the Depth pane already shows the history) the band ends with the lines, as every other column's does.
  assert.deepEqual(liqHeading(undefined, 1, false), { first: 38, historyTop: 54, band: 54 });
  assert.equal(liqHeading(undefined, 0, false).band, headBand(undefined, 0), 'with nothing to say, the same band as the profile column\'s');
  // Bevel: 23 px buttons, no shadow drawn but the same room kept.
  assert.deepEqual(liqHeading('bevel', 1, true), { first: 35, historyTop: 51, band: 51 + 23 + 3 + 4 });
});

test('what a column\'s longest bar holds stands under the column, whole or shorter, never cut (Karl, 2026-12-13)', () => {
  const measure = (text: string): number => text.length * 5, words = ['Max bar 1.03K BTC', 'Max bar 1.03K', '1.03K'];
  assert.equal(footScale(measure, words, 100), 'Max bar 1.03K BTC'); assert.equal(footScale(measure, words, 84), 'Max bar 1.03K', 'its unit goes first');
  assert.equal(footScale(measure, words, 60), '1.03K', 'then the words'); assert.equal(footScale(measure, words, 20), '', 'never a part of the figure');
});

test('three roles, one look each: a name is bold in the text colour, a figure or note is muted, a warning in the theme\'s caution words', () => {
  const ink = { text: '#111111', muted: '#777777', caution: '#8a6400' };
  assert.equal(roleFont('name'), nameFont()); assert.equal(roleFont('note'), bodyFont()); assert.equal(roleFont('warn', 9.5), bodyFont(9.5));
  assert.match(nameFont(), /^600 10px /); assert.match(bodyFont(), /^10px /);
  assert.equal(roleInk('name', ink), ink.text); assert.equal(roleInk('note', ink), ink.muted); assert.equal(roleInk('warn', ink), ink.caution);
  // The caution words colour reads on every theme's panel (the raw amber #e6a700 is 2:1 on white).
  for (const [name, p] of Object.entries(PALETTES)) {
    assert.equal(cautionInk(p), chromeFor(p).caution, `${name}: the caution words colour`);
    assert.ok(contrastRatio(cautionInk(p), p.panel) >= 4.5, `${name}: a warning reads on the panel`);
  }
});

test('every column\'s heading draws on the grid: its name on the tools\' row, its figures from the first line, the profiles\' scales under them', () => {
  const heat = fs.readFileSync('src/app/panes/heat-pane.ts', 'utf8');
  // The profile column and a measure's column name themselves on the tools' row in the name's look.
  // A column's name a step above the buttons' labels (rowNameSize), level with them.
  assert.match(heat, /ctx\.fillText\(fit\(t\('Profile'\)\), x0 \+ HEAD_INSET, rowNameTop\(look, nameSize\)\)/);
  assert.match(heat, /measure\(def\.name\(\)\) <= headRoom \? def\.name\(\) : fitText\(measure, def\.short\(\), headRoom\), x0 \+ HEAD_INSET, rowNameTop\(look, nameSize\)\)/);
  assert.equal(heat.match(/const nameSize = rowNameSize\(pw < NARROW_PLOT\);/g)?.length, 2);
  // A drawn split's columns name themselves on the tools' row the same way, each over its own column, the last clear of the settings
  // button at the column's right end; a title with no room gives way to its short form (Karl, 2026-12-03).
  assert.match(heat, /const nameSize = rowNameSize\(pw < NARROW_PLOT\), titles = apart \? apartTitles\(cols\) : columnTitles\(cols\), shorts = apart \? apartTitles\(cols, true\) : columnTitles\(cols, true\), tuneRoom = toolsH\(look\) \+ 6;/);
  assert.match(heat, /const room = sub\.w - HEAD_INSET - 4 - \(i === n - 1 \? tuneRoom : 0\), title = titles\[i\]!;/);
  assert.match(heat, /ctx\.fillText\(wide\(title\) <= room \? title : fitText\(wide, shorts\[i\]!, room\), sub\.x0 \+ HEAD_INSET, rowNameTop\(look, nameSize\)\);/);
  // A measure's figures start on the first line; so does the one line over the liquidation profiles, the take profits weighed against the levels.
  assert.match(heat, /ctx\.fillText\(head, x0 \+ HEAD_INSET, firstY\);/);
  assert.match(heat, /if \(ratio\) ctx\.fillText\(fitText\(wide, ratio, liqRoom\(W\)\), x0 \+ HEAD_INSET, heading\.first\);/);
  assert.match(heat, /h\.own\.forEach\(\(line, n\) => ctx\.fillText\(line, sub\.x0 \+ HEAD_INSET, top \+ HEAD_PITCH \* n\)\)/);
  assert.match(heat, /splitHeadsOf\(wide, \{ lines: subs\.map\(\(_, i\) => weighed\(i\)\), across: null,/);
  // The maxima stand over no profile on a desktop (Karl, 2026-12-13): only a compact map's two lines say them. The longest bar's figure is said
  // under each column, once the time axis, whose strip it stands on, is drawn; the totals are read by pointing.
  assert.equal(heat.match(/t\('LEVEL MAX/g)?.length, 1); assert.equal(heat.match(/t\('CUM MAX/g)?.length, 1); assert.doesNotMatch(heat, /t\('TP MAX/);
  assert.equal(heat.match(/this\.#sayBarMax\(ctx,/g)?.length, 3, 'the book, one liquidation column, each column of a split');
  assert.match(heat, /ctx\.fillRect\(-left, ph, w \+ left, TIME_H\);[\s\S]{0,900}?for \(const \{ x, text \} of this\.#barMax\) ctx\.fillText\(text, x, ph \+ TIME_H \/ 2\);/);
  assert.match(heat, /this\.#barMax = \[\];\r?\n\s+if \(liqColumnW\(state\)\)/, 'made afresh each frame');
  // The split drawn (2026-12-03: under side by side without room for every column, the groups added up, said first).
  assert.match(heat, /const tip = \[\.\.\.narrow, splitTip\(drawn, coins, sharedScale\(drawn\), sameScale, counted\)\]\.join\('\\n'\);/);
  // The take profits' scale is in what the button was last fitted for: choosing another says so in the tip at once.
  assert.match(heat, /const sameScale = s\.takesScale === 'same', fit = `[^`]*\|\$\{sameScale\}\|/);
  // History stands where the heading puts it, and the band covers it (the boxes and the readout keep below the band).
  assert.match(heat, /this\.#liqHeadH = heading\.band;/);
  assert.match(heat, /top = `\$\{heading\.historyTop\}px`/);
  // The settings look is taken off the button wherever the split is not drawn (too narrow, unsplit, locked), and the button stands at the
  // column's inset there; under a drawn split it is the settings button at the column's right end, holding no words.
  assert.match(heat, /button\.classList\.remove\('split-tune'\); button\.style\.maxWidth = `\$\{room\}px`; button\.style\.width = ''; button\.textContent = pair\.split === 'cohorts' && isHandset\(\) \? t\('All three'\) : pairName\(pair\);/, 'the split by name; the three groups in short on a phone on its side (2026-12-23), whose column cuts their names off');
  assert.match(heat, /button\.classList\.remove\('split-tune'\); button\.style\.width = '';\n/);
  assert.match(heat, /button\.classList\.add\('split-tune'\); button\.style\.maxWidth = ''; button\.style\.width = ''; button\.replaceChildren\(\);/);
  assert.match(heat, /const at = tune \? x \+ W - HEAD_INSET - toolsH\(html\.frame\) : x \+ HEAD_INSET;/);
  // No crosshair over a measure column's heading, where a press now pans.
  assert.match(heat, /overColumn = hit !== null && y >= \(this\.#columnHeads\.get\(/);
  // A press on a measure column's heading selects nothing: only a press under its band starts a selection.
  assert.match(heat, /this\.#columnHeads\.set\(`\$\{side\}\|\$\{i\}`, headH\);/);
  assert.match(heat, /column && y >= head && y <= this\.plotH/);
  // A compact map's profile column (84 px, no corner tools' row above it) keeps its two figure lines at the top.
  assert.match(heat, /if \(!strip && COMPACT\) \{[\s\S]{0,800}?x0 \+ 4, 4\); ctx\.fillText\(t\('CUM MAX \{value\}', \{ value: figure\(cumSaid\) \}\), x0 \+ 4, 16\);/);
  // The heading lines' warning ink is the theme's caution words colour, worked out once a palette.
  assert.match(heat, /caution: cautionInk\(p\)/);
  // A measure column's cut record says it in the same caution words colour, as the band's header does (measures/paint.ts).
  assert.match(heat, /ctx\.fillStyle = cautionInk\(p\); else if \(loaded\) ctx\.fillStyle = p\.poc;/);
  assert.match(fs.readFileSync('src/app/measures/paint.ts', 'utf8'), /if \(d\.warn\) ctx\.fillStyle = cautionInk\(p\);/);
  // The stripe's captions are labels, not buttons: a plate without an edge.
  assert.doesNotMatch(heat, /ctx\.strokeRect\(x \+ 0\.5, y \+ 0\.5, w - 1, 14\)/);
  // No leftovers of the old constants.
  assert.doesNotMatch(heat, /\bLIQ_(PAD|KIND_TOP|KIND_H|HEAD_H|LINK_H)\b/);
});

test('History is a map button like the levels button and the corner tools, with a drawn glyph', () => {
  const css = fs.readFileSync('src/app/styles.css', 'utf8'), chrome = fs.readFileSync('src/app/chrome.css', 'utf8');
  const rule = css.match(/\.pane\.heat \.liq-history \{[^}]*\}/)?.[0] ?? '';
  assert.match(rule, /height: 26px/); assert.match(rule, /box-shadow: 3px 3px 0 var\(--shadow\)/); assert.match(rule, /font-size: 11px/);
  assert.match(css, /\.pane\.heat \.liq-history \{ --lone: var\(--lone-history-13\); \}/, 'a drawn glyph, not a typed one');
  assert.match(css, /:root\[data-frame="bevel"\] \.pane\.heat \.liq-history \{ height: 23px; box-shadow: none; \}/);
  assert.match(chrome, /\.pane\.heat :is\([^)]*\.liq-kind, \.liq-history\) \{ border-radius: var\(--radius\); background: var\(--face\)/);
});

test("names on the tools' row are a step above the buttons' 11 px labels, level with them, and a lane's plate centred on them (Karl, 2026-11-24)", () => {
  assert.equal(rowNameSize(false), 12); assert.equal(rowNameSize(true), 11);
  for (const frame of [undefined, 'bevel']) {
    for (const size of [11, 12]) {
      const middle = 8 + toolsH(frame) / 2, words = rowNameTop(frame, size) + size / 2;
      assert.ok(Math.abs(words - middle) <= 1, `${size} px words level with the buttons (${frame ?? 'editor'}): ${words} against ${middle}`);
    }
    const plate = plateTop(frame) + PLATE_H / 2, middle = 8 + toolsH(frame) / 2;
    assert.ok(Math.abs(plate - middle) <= 1, `the plate centred on the buttons (${frame ?? 'editor'})`);
  }
});

test('the corner tools end left of the liquidation lanes and their titles, else in the corner, with slack at the switch (Karl, 2026-11-24)', () => {
  // Karl's 8787 map: a 1,561 px plot, the stripe from 1,436, a 430 px row (about 190 as drawings alone).
  assert.deepEqual(toolsRight({ pw: 1561, edge: 1436, width: 190, minLeft: 160, anchored: false }), { right: 1428, anchored: true });
  // No stripe (levels off, another coin, a replay, the live edge off the map): the corner, 8 px in.
  assert.deepEqual(toolsRight({ pw: 1561, edge: null, width: 190, minLeft: 160, anchored: true }), { right: 1553, anchored: false });
  // A stripe reaching the plot's right edge (nothing to keep clear of): the corner.
  assert.deepEqual(toolsRight({ pw: 1561, edge: 1600, width: 190, minLeft: 160, anchored: false }), { right: 1553, anchored: false });
  // The live edge so far left that the row would leave the legend under 160 px: the corner, as before.
  assert.equal(toolsRight({ pw: 1561, edge: 300, width: 190, minLeft: 160, anchored: false }).anchored, false);
  // At the switch: 16 px of slack each way, so a width at the edge does not flip back and forth.
  const at = 8 + 190 + 160; // the edge where the row just leaves the legend its room
  assert.equal(toolsRight({ pw: 1561, edge: at + 10, width: 190, minLeft: 160, anchored: false }).anchored, false, 'not yet: 16 px more first');
  assert.equal(toolsRight({ pw: 1561, edge: at + 17, width: 190, minLeft: 160, anchored: false }).anchored, true);
  assert.equal(toolsRight({ pw: 1561, edge: at - 10, width: 190, minLeft: 160, anchored: true }).anchored, true, 'kept until 16 px past');
  assert.equal(toolsRight({ pw: 1561, edge: at - 17, width: 190, minLeft: 160, anchored: true }).anchored, false);
});

test('the corner tools follow the lanes only where the row is on the map: no frame asks for another on a phone or under the compact bar (review r1)', () => {
  const heat = fs.readFileSync('src/app/panes/heat-pane.ts', 'utf8');
  assert.match(heat, /this\.#toolsLive = !!tools && !isPhone\(\);\n    if \(!tools \|\| !this\.#toolsLive\) \{ this\.#toolsAt = \{ right: Infinity, anchored: false \}; return; \}/);
  assert.match(heat, /if \(this\.#toolsLive\) \{ const at = this\.#cornerAt\(pw\); if \(at\.right !== this\.#toolsAt\.right \|\| at\.anchored !== this\.#toolsAt\.anchored\) this\.invalidate\(\); \}/);
  // The legend stands 20 px beside the row: the row moves only where that leaves the legend its least room.
  assert.match(heat, /minLeft: LEGEND_MIN_BESIDE_PX \+ 20,/);
  // The out-of-date plates are placed with the titles, after them, so none lands on a title, a note or past the foot.
  assert.match(heat, /\} else ys = placeCaptions\(\[\.\.\.plates, \.\.\.warns\], keep, plateTop\(look\), PLATE_H, this\.plotH\);/);
  assert.match(heat, /pinnedCaptions\([^\n]*\], keep, plateTop\(look\), PLATE_H, pw - 2, this\.plotH\);/, 'a phone\'s pinned plates keep clear of the same things');
});
