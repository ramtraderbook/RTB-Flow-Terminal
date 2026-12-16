import test from 'node:test';
import assert from 'node:assert/strict';
import { chipState, isGroupCell, paidCell, paidChip, phoneColumns, phoneDrawnViews, phoneSplit, phoneSummaryView, pressWhat, pressWho, WARM_VIEWS, WHAT_CHIPS, WHO_CELLS, type ChipPress } from '../src/app/liq-chips.ts';
import { LIQ_GROUPS, LIQ_SPLITS, readLiqLevels, traderSplit, type LiqLevelSettings, type LiqSplit } from '../src/app/liq-url.ts';
import { FREE_VIEW, liveAsk, ordersShown, setPhoneDrawn, viewKey, type LiqChoice } from '../src/app/liq-view.ts';
import { LADDER_COL3_MIN, LADDER_GAP, LADDER_PAIR_MIN, bandQuantiles, columnBandStyle, columnRatioBadge, gatedBandStyle, ladderColumns, ladderColumnsFit, stripAlpha } from '../src/app/liq-split.ts';
import { setPlusTiersForTests } from '../src/app/plus/config.ts';

// The page as before the tiers (Plus free, no comparison lock): the lock under the tiers, on since the launch, is plus-tiers.test.mts.
setPlusTiersForTests(false);

/** Every saved choice: six splits, three groups, the seven sets of kinds with at least one on. */
function* everyChoice(): Generator<LiqChoice & { split: LiqSplit }> {
  for (const split of LIQ_SPLITS) for (const group of LIQ_GROUPS) for (let bits = 1; bits < 8; bits++) {
    yield { liq: !!(bits & 1), stops: !!(bits & 2), takes: !!(bits & 4), group, split };
  }
}
const apply = (s: LiqChoice, r: ChipPress): LiqChoice => typeof r === 'object' ? { ...s, ...r.change } as LiqChoice : s;
const DEFAULT: LiqChoice = readLiqLevels(undefined);

test('every saved choice lights exactly one cell, and the cell says what the phone draws (members and visitors)', () => {
  let n = 0;
  for (const s of everyChoice()) for (const member of [true, false]) {
    n++;
    const st = chipState(s, member), cols = phoneColumns(s, member), split = phoneSplit(s, member);
    assert.ok(WHO_CELLS.includes(st.who), JSON.stringify(s));
    if (!member) {
      assert.equal(st.who, 'all'); assert.deepEqual(st.kinds, { liq: true, stops: false, takes: false }); assert.equal(st.kindsSplit, 'off');
      assert.deepEqual(cols, [FREE_VIEW], 'a visitor draws the free view');
      continue;
    }
    if (traderSplit(s.split)) {
      // A split of traders stays drawn whatever kinds are on (take profits alone included): its cell is lit, its groups are the columns.
      assert.equal(st.who, s.split); assert.equal(split, s.split);
      const groups = cols.map(c => c.group);
      assert.deepEqual(groups, s.split === 'groups' ? ['all', 'profitable'] : s.split === 'groupsLosing' ? ['all', 'losing'] : s.split === 'pnl' ? ['profitable', 'losing'] : ['all', 'profitable', 'losing']);
      for (const c of cols) assert.deepEqual([c.liq, c.stops, c.takes], [s.liq, s.stops, s.takes], 'each column the kinds that are on, its own take profits');
    } else {
      assert.equal(st.who, s.group, 'a group\'s cell');
      const drawnKinds = s.split === 'kinds' && s.liq && s.stops;
      assert.equal(st.kindsSplit, drawnKinds ? 'on' : s.split === 'kinds' ? 'kept' : 'off');
      assert.equal(cols.length, drawnKinds ? 2 : 1);
      for (const c of cols) assert.equal(c.group, s.group);
    }
    assert.deepEqual(st.kinds, { liq: s.liq, stops: s.stops, takes: s.takes });
  }
  assert.equal(n, 6 * 3 * 7 * 2);
});

test('Karl\'s way through the tab (2026-11-29): land, +PnL | −PnL, take profits, liquidations off: two columns all the way', () => {
  let s = DEFAULT;
  assert.equal(chipState(s, true).who, 'all'); assert.equal(phoneColumns(s, true).length, 1);
  s = apply(s, pressWho(s, 'pnl', true));
  assert.equal(chipState(s, true).who, 'pnl'); assert.deepEqual(phoneColumns(s, true).map(c => c.group), ['profitable', 'losing']);
  s = apply(s, pressWhat(s, 'takes', true));
  assert.ok(phoneColumns(s, true).every(c => c.takes && c.liq), 'each column its own take profits beside its liquidations');
  s = apply(s, pressWhat(s, 'liq', true));
  const cols = phoneColumns(s, true);
  assert.deepEqual(cols.map(c => [c.group, c.liq, c.stops, c.takes]), [['profitable', false, false, true], ['losing', false, false, true]], 'take profits alone, still side by side');
  assert.equal(chipState(s, true).who, 'pnl');
  // All three, then back to one group: a group ends the split.
  s = apply(s, pressWho(s, 'cohorts', true));
  assert.equal(phoneColumns(s, true).length, 3);
  s = apply(s, pressWho(s, 'losing', true));
  assert.equal(s.split, 'none'); assert.equal(chipState(s, true).who, 'losing'); assert.deepEqual(phoneColumns(s, true).map(c => c.group), ['losing']);
});

test('Liquidations | Stops: on with both kinds, off again; a group keeps it (both its columns that group\'s); a split of traders takes its place', () => {
  let s = apply(DEFAULT, pressWhat(DEFAULT, 'kinds', true));
  assert.deepEqual([s.split, s.liq, s.stops], ['kinds', true, true]); assert.equal(chipState(s, true).kindsSplit, 'on');
  assert.equal(phoneColumns(s, true).length, 2);
  s = apply(s, pressWho(s, 'profitable', true));
  assert.equal(s.split, 'kinds'); assert.deepEqual(phoneColumns(s, true).map(c => [c.group, c.liq, c.stops]), [['profitable', true, false], ['profitable', false, true]]);
  // Stops off: the split is kept and comes back with them (the Levels control's rule), outlined meanwhile.
  const off = apply(s, pressWhat(s, 'stops', true));
  assert.equal(chipState(off, true).kindsSplit, 'kept'); assert.equal(phoneColumns(off, true).length, 1);
  assert.equal(chipState(apply(off, pressWhat(off, 'kinds', true)), true).kindsSplit, 'on', 'pressed again: back, with both kinds');
  s = apply(s, pressWhat(s, 'kinds', true));
  assert.equal(s.split, 'none');
  const traders = apply(apply(DEFAULT, pressWhat(DEFAULT, 'kinds', true)), pressWho({ ...DEFAULT, split: 'kinds', stops: true }, 'pnl', true));
  assert.equal(traders.split, 'pnl', 'a split of traders replaces it');
});

test('the last kind stays on; without Plus every paid button opens Plus and changes nothing; everyone\'s liquidations stay free', () => {
  assert.equal(pressWhat(DEFAULT, 'liq', true), 'last');
  for (const cell of WHO_CELLS) assert.equal(pressWho(DEFAULT, cell, false) === 'plus', paidCell(cell), cell);
  for (const chip of WHAT_CHIPS) {
    const r = pressWhat(DEFAULT, chip, false);
    if (paidChip(chip)) assert.equal(r, 'plus', chip); else assert.notEqual(r, 'plus', chip);
  }
  assert.ok(isGroupCell('all') && !isGroupCell('pnl'));
});

test('the tab keeps every group\'s liquidations, stops and take profits loaded (each of the three Plus files is wanted)', () => {
  // The source's own rule for which file a view needs (liq-levels.ts #askPlus).
  assert.ok(WARM_VIEWS.some(v => v.liq && v.group !== 'all'), 'the groups\' liquidations');
  assert.ok(WARM_VIEWS.some(v => ordersShown(v) && v.group !== 'profitable'), 'everyone\'s orders');
  assert.ok(WARM_VIEWS.some(v => ordersShown(v) && v.group !== 'all'), 'the +PnL traders\' own orders');
  assert.equal(new Set(WARM_VIEWS.map(viewKey)).size, 3);
});

test('columns: two need 96 px each, three 76, with 8 px between, so two always fit where three do not; equal widths, the last ends at the axis', () => {
  assert.equal(ladderColumnsFit(2 * LADDER_PAIR_MIN + LADDER_GAP - 1, 2), false); assert.equal(ladderColumnsFit(2 * LADDER_PAIR_MIN + LADDER_GAP, 2), true);
  assert.equal(ladderColumnsFit(260, 3), true, 'a 320 px phone holds three'); assert.equal(ladderColumnsFit(3 * LADDER_COL3_MIN + 2 * LADDER_GAP - 1, 3), false);
  // Sol, review 2026-11-29: the pair needed 248 px and the three 244, so three that did not fit fell straight to one.
  for (let w = 100; w < 400; w++) if (!ladderColumnsFit(w, 3) && ladderColumnsFit(w + 1, 3)) assert.ok(ladderColumnsFit(w, 2), `two fit at ${w} px, where three just do not`);
  assert.equal(ladderColumnsFit(10, 1), true);
  assert.deepEqual(ladderColumns(330, 2), [{ x0: 0, x1: 161 }, { x0: 169, x1: 330 }]);
  const three = ladderColumns(330, 3);
  assert.equal(three.length, 3); assert.equal(three[2]!.x1, 330); assert.equal(three[0]!.x0, 0);
  for (let i = 1; i < 3; i++) assert.equal(three[i]!.x0 - three[i - 1]!.x1, LADDER_GAP);
});

test('a strip row is as strong as its level by the logarithm against the largest row of every column: a small group still shows, an empty row is blank', () => {
  assert.equal(stripAlpha(0, 97e6), 0); assert.equal(stripAlpha(5, 0), 0);
  assert.ok(Math.abs(stripAlpha(97e6, 97e6) - 1) < 1e-9, 'the largest row full');
  // Live: a $1M +PnL row beside a $97M wall is about half strength; a $100K one still a third (by the square root it was a tenth).
  assert.ok(stripAlpha(1e6, 97e6) > 0.45 && stripAlpha(1e6, 97e6) < 0.6, String(stripAlpha(1e6, 97e6)));
  assert.ok(stripAlpha(1e5, 97e6) > 0.28, String(stripAlpha(1e5, 97e6)));
  assert.ok(stripAlpha(1, 97e6) >= 0.22, 'never under the floor');
  for (let v = 1e3; v < 97e6; v *= 3) assert.ok(stripAlpha(v * 3, 97e6) >= stripAlpha(v, 97e6), 'stronger with more dollars');
});

test('what the tab draws counts as drawn while it shows: its columns and its summary\'s set join every ask (the map\'s too), and nothing changes otherwise', () => {
  // Take profits alone under +PnL | −PnL: the map's ask is one view (splitFor draws them as one), the phone draws two columns and everyone's summary.
  const s: LiqChoice = { liq: false, stops: false, takes: true, group: 'all', split: 'pnl' };
  const off = liveAsk(s);
  try {
    setPhoneDrawn(c => phoneDrawnViews(c, true));
    const on = liveAsk(s), asked = new Set([on.view, ...(on.right ? [on.right] : []), ...on.also].map(viewKey));
    for (const v of phoneDrawnViews(s, true)) assert.ok(asked.has(viewKey(v)), `asked: ${viewKey(v)}`);
    assert.deepEqual(on.view, off.view); assert.deepEqual(on.right, off.right, 'the one series and the right column stay the map\'s');
    assert.equal(new Set(on.also.map(viewKey)).size, on.also.length, 'each once');
    // Each group's own take profits under Everyone | +PnL (the map gives them to the left column alone) count too.
    const groups: LiqChoice = { liq: true, stops: false, takes: true, group: 'all', split: 'groups' }, g = liveAsk(groups);
    assert.ok([g.view, ...(g.right ? [g.right] : []), ...g.also].some(v => v.group === 'profitable' && v.takes), 'the +PnL column\'s take profits');
  } finally { setPhoneDrawn(null); }
  assert.deepEqual(liveAsk(s), off, 'the tab gone: the ask is the map\'s again');
  assert.deepEqual(phoneSummaryView(s, true), { liq: false, stops: false, takes: true, group: 'all' }, 'the summary over groups is everyone\'s');
  assert.deepEqual(phoneSummaryView({ ...s, liq: true, stops: true, split: 'kinds', group: 'profitable' }, true), { liq: true, stops: false, takes: true, group: 'profitable' }, 'over Liq | Stops, the left column\'s');
});

test('a visitor\'s saved Plus choice is kept, drawn as the free view, and lit as Everyone', () => {
  const saved: LiqLevelSettings = { ...readLiqLevels(undefined), stops: true, takes: true, group: 'losing', split: 'pnl' };
  assert.equal(chipState(saved, false).who, 'all');
  assert.deepEqual(phoneColumns(saved, false), [FREE_VIEW]);
  assert.equal(chipState(saved, true).who, 'pnl', 'with Plus back, the split comes back');
});

test('the kinds drop their marks only where their words would not fit beside them: measured in the page, never by language', async () => {
  const fs = await import('node:fs');
  const tab = fs.readFileSync('src/app/panes/liq-pane.ts', 'utf8'), css = fs.readFileSync('src/app/mobile.css', 'utf8');
  // A new size or the fonts loading measures afresh; a press (a lit word is bold) only ever drops them, so they never blink.
  assert.ok(tab.includes('new ResizeObserver(() => this.#fitWhat(true)).observe(this.#what);'));
  assert.ok(tab.includes('void document.fonts?.ready?.then(() => { this.#fitWhat(true); this.#fitRow(); });'));
  assert.ok(tab.includes("    this.#fitWhat(false);\n  }\n"), 'the switches redrawn, measured again');
  assert.ok(tab.includes("else if (row.classList.contains('keyless')) return;"), 'once the Scales key has gone too, nothing is measured again until a fresh fit');
  assert.ok(tab.includes(".some(l => l.scrollWidth > l.clientWidth + 0.5);"));
  // What gives way, in order: the kinds' marks, then the Scales key (the Levels control still opens from the map and from Settings).
  assert.ok(tab.includes("if (!row.classList.contains('tight') && cut()) row.classList.toggle('tight', true);"));
  assert.ok(tab.includes("if (row.classList.contains('tight') && cut()) row.classList.toggle('keyless', true);"));
  assert.ok(css.includes('.liq-what.keyless button.liq-scales { display: none; }'));
  assert.ok(css.includes('.liq-what.tight .liq-mark { display: none; }'));
  assert.ok(!/:lang\(/.test(css), 'no rule by language: the next translation would break it');
});

test('held sideways, the kinds and the range keep apart: measured, the kinds close up, then the verdict\'s words go, then the range takes a row of its own', async () => {
  const fs = await import('node:fs');
  const tab = fs.readFileSync('src/app/panes/liq-pane.ts', 'utf8'), css = fs.readFileSync('src/app/mobile.css', 'utf8');
  assert.ok(tab.includes('new ResizeObserver(() => this.#fitRow()).observe(who);'), 'a new width of the whole row measures again');
  // The verdict is the leading side's line: the second to go (the kinds closing up kept it in the text-mode frame at 667 px).
  assert.ok(tab.includes("const FIT_STEPS = ['compact', 'crowded', 'stacked'] as const;"));
  assert.ok(tab.includes('for (const step of FIT_STEPS) { if (!(room() < ROW_ROOM)) return; root.classList.toggle(step, true); }'));
  const L = 'html[data-layout="phone-landscape"] main[data-tab="liq"]:not([data-tab="map"])';
  assert.ok(css.includes(`${L} .pane.liq:not(.stacked) .liq-verdict { order: -1; margin-right: -10px; }`), 'the verdict comes and goes on the range\'s free side');
  assert.ok(tab.includes('if (this.#whose.textContent !== text) { this.#whose.textContent = text; this.#fitRow(); }'), 'and the row is measured again when it does');
  assert.equal(tab.match(/#whose\.textContent = /g)?.length, 1, 'it is written nowhere else');
  assert.ok(css.includes(`${L} .pane.liq.compact:not(.stacked) .liq-mark { display: none; }`));
  assert.ok(css.includes(`${L} .pane.liq.crowded:not(.stacked) .liq-verdict > :is(.liq-whose, .liq-ratio) { display: none; }`), 'the screen reader\'s line stays');
  assert.ok(css.includes(`${L} .pane.liq.crowded:not(.stacked) .liq-meta .liq-range button { width: 41px; padding: 0; font-size: 12px; }`), 'room for the four-corner key: with the chips at 46 px Turkish and Russian lost a row of the ladder at 667 px');
  assert.ok(css.includes(`${L} .pane.liq.stacked .liq-meta { grid-row: 3;`));
  assert.ok(css.includes(`${L}:has(> .pane.liq.stacked) { grid-template-rows: auto auto auto auto auto minmax(0, 1fr) auto; }`));
  // The summary's side names, where the amounts would not fit beside them: measured on a new size and as the figures change, read aloud still.
  assert.ok(tab.includes('    this.#lastPaint = 0; this.invalidate();\n    this.#fitSummary(true);\n'));
  // Each side by its words' boxes: the shorts' side is set to its end and spills to the left, which a scroll width never counts.
  assert.ok(tab.includes('return [...side.children].some(word => { const b = word.getBoundingClientRect(); return b.left < r.left - 1 || b.right > r.right + 1; });'));
  assert.ok(!tab.includes('side.scrollWidth > side.clientWidth'));
  assert.ok(css.includes('.liq-sum.tight .liq-side small { position: absolute; width: 1px; height: 1px;'));
});

test('multi-column full-width density bands and per-column dominance ratio badges', () => {
  assert.deepEqual(columnBandStyle(0, 100, false), { fill: 0, edge: 0, peak: false });
  assert.deepEqual(columnBandStyle(10, 0, true), { fill: 0, edge: 0, peak: false });
  const lightLow = columnBandStyle(5, 100, false), lightMid = columnBandStyle(35, 100, false), lightHigh = columnBandStyle(100, 100, false);
  const darkHigh = columnBandStyle(100, 100, true);
  assert.ok(lightLow.fill > 0 && lightLow.fill < lightMid.fill && lightMid.fill < lightHigh.fill, 'band alpha rises monotonically with cluster weight');
  assert.ok(lightHigh.fill < 0.45 && darkHigh.fill < 0.45, 'full-width bands stay translucent so solid/dashed cumulative curves read cleanly');
  assert.ok(lightHigh.edge > lightHigh.fill, 'right-edge anchor stays stronger than the full-column wash');
  assert.equal(lightLow.peak, false);
  assert.equal(lightHigh.peak, true, 'heaviest clusters get a crisp 1 px peak accent');
  assert.equal(darkHigh.peak, true);

  const longLead = columnRatioBadge(113, 100);
  assert.equal(longLead.side, 'long');
  assert.equal(longLead.text, '▼1.13x');
  assert.equal(longLead.shortText, '1.13x');
  assert.ok(Math.abs(longLead.share - 113 / 213) < 1e-9);

  const shortLead = columnRatioBadge(100, 142);
  assert.equal(shortLead.side, 'short');
  assert.equal(shortLead.text, '▲1.42x');
  assert.equal(shortLead.shortText, '1.42x');

  const even = columnRatioBadge(101, 100);
  assert.equal(even.side, null);
  assert.equal(even.text, '≈');

  const oneSided = columnRatioBadge(50, 0);
  assert.equal(oneSided.side, 'long');
  assert.equal(oneSided.text, '▼∞');
  assert.equal(oneSided.share, 1);

  assert.deepEqual(columnRatioBadge(0, 0), { text: '', shortText: '', side: null, share: 0.5 });

  // Gated quantile band ramp (Fable + Astra, 2026-12-06): suppresses weak haze below p45 and sharpens top clusters at p97.
  const q = bandQuantiles([{ long: [5, 10, 20, 30, 40, 80, 150, 300, 600, 1000], short: [8, 12, 25, 35, 50, 90, 200, 400, 700, 1200] }]);
  assert.ok(q.floor > 0 && q.ceil > q.floor, `p45=${q.floor}, p97=${q.ceil}`);
  assert.equal(gatedBandStyle(q.floor, q.floor, q.ceil, true).fill, 0, 'sub-floor noise gets zero background haze');
  assert.ok(gatedBandStyle(q.floor, q.floor, q.ceil, true).edge > 0, 'sub-floor bins still show on right-edge anchor');
  const mid = gatedBandStyle((q.floor + q.ceil) / 2, q.floor, q.ceil, true);
  const top = gatedBandStyle(q.ceil, q.floor, q.ceil, true);
  const topLight = gatedBandStyle(q.ceil, q.floor, q.ceil, false);
  assert.ok(mid.fill > 0 && mid.fill < top.fill && Math.abs(top.fill - 0.24) < 1e-9 && Math.abs(topLight.fill - 0.18) < 1e-9);
  assert.equal(mid.peak, false);
  assert.equal(top.peak, true);
});
