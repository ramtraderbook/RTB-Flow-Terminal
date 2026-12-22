import test from 'node:test';
import assert from 'node:assert/strict';
import { BAR_CONTROLS, BUILTIN_DECK_IDS, canPlaceInDeck, type BarControlId } from '../src/app/bar/catalog.ts';
import {
  BAR_SPEC_KEY, MAX_CUSTOM_DECKS, MAX_DECK_TITLE, MAX_ITEMS_PER_CUSTOM_DECK,
  addCustomDeck, canDropControlInDeck, cleanDeckTitle, defaultBarSpec, deleteCustomDeck, diffBarSpecs, extractJsonObject,
  hasCustomDeckOrder, hideControl, isDefaultBarSpec, loadBarSpec, moveControl, moveDeck,
  parseProposedBarSpec, planDeckRows, readBarSpec, renameDeck, saveBarSpec, showControl,
} from '../src/app/bar/spec.ts';
import {
  BAR_USAGE_KEY, MIN_DAYS_FOR_HIDE, USAGE_WINDOW_DAYS, clearUsage, computeBarSuggestions, countBits,
  dismissSuggestion, emptyUsage, markAlwaysKeep, mergeBarUsage, readBarUsage,
  recordControlUse, recordDwellMinutes, setUsageEnabled, touchActiveDay, usageSummaryForAi,
} from '../src/app/bar/usage.ts';
import { buildBarAiPrompt } from '../src/app/bar/prompt.ts';
import { backedKey, ownKey } from '../src/app/backup.ts';

const ALL_IDS = new Set<BarControlId>(BAR_CONTROLS.map(c => c.id));
const DAY_MS = 86_400_000;
const BASE_TIME = Date.UTC(2026, 11, 1, 12, 0, 0);

test('Copy for AI prompt names RTB Flow Terminal and never LiquidityMapperFast', () => {
  const prompt = buildBarAiPrompt({
    spec: defaultBarSpec(),
    availableIds: ALL_IDS,
    activeIds: new Set<BarControlId>(),
    fit: { rows: 1, zoom: 0.94, width: 1440 },
  });
  assert.match(prompt, /RTB Flow Terminal/);
  assert.ok(!prompt.includes('LiquidityMapperFast'), 'the top-bar Copy for AI text keeps the RTB name');
});

test('bar spec key travels in full Backup while local usage stays LOCAL_ONLY', () => {
  assert.equal(ownKey(BAR_SPEC_KEY), true);
  assert.equal(backedKey(BAR_SPEC_KEY), true, 'toolbar arrangement travels in full Backup');
  assert.equal(ownKey(BAR_USAGE_KEY), true);
  assert.equal(backedKey(BAR_USAGE_KEY), false, 'local usage stats never leave this browser in a Backup');
});

test('readBarSpec is idempotent, drops unknown ids, protects pinned items, keeps tools last, and inserts newly shipped controls', () => {
  const def = defaultBarSpec();
  assert.equal(isDefaultBarSpec(def), true);
  assert.equal(hasCustomDeckOrder(def), false);
  assert.deepEqual(readBarSpec(JSON.parse(JSON.stringify(def))), def);

  // Malformed input: tools put first, unknown ids, pinned control in hidden, custom deck with long name, missing new item ('tpo').
  const raw = {
    version: 1,
    rev: 4,
    decks: [
      { id: 'tools', items: ['guide', 'bogus-item', 'vwap'] }, // vwap cannot live in tools
      { id: 'alerts', items: ['highlights', 'notify', 'sound', 'waves'] },
      { id: 'custom-1', title: '   Scalp   \n  Zone   12345678901234567890   ', items: ['vwap', 'pane-cvd', 'market-pair'] }, // market-pair cannot leave market
      { id: 'custom-2', title: 'Two', items: ['footprint'] },
      { id: 'custom-3', title: 'Over cap', items: ['trades'] },
    ],
    hidden: ['market-pair', 'chart-type', 'heatmap', 'keyLevels', 'unknown-thing'],
  };
  const parsed = readBarSpec(raw);
  assert.equal(parsed.rev, 4);
  assert.equal(parsed.decks[parsed.decks.length - 1]!.id, 'tools', 'tools stays pinned last');
  assert.equal(parsed.decks[0]!.id, 'alerts', 'alerts stays moved before market');
  assert.ok(!parsed.hidden.includes('market-pair'), 'pinned market-pair stays visible');
  assert.ok(!parsed.hidden.includes('chart-type'), 'pinned chart-type stays visible');
  assert.ok(!parsed.hidden.includes('heatmap'), 'pinned heatmap stays visible');
  assert.ok(parsed.hidden.includes('keyLevels'), 'valid hidden control stays hidden');
  assert.equal(parsed.decks.filter(d => d.id.startsWith('custom-')).length, MAX_CUSTOM_DECKS);
  const c1 = parsed.decks.find(d => d.id === 'custom-1')!;
  assert.ok(c1.title!.length <= MAX_DECK_TITLE);
  assert.equal(c1.title, 'Scalp Zone 1234567890123');
  assert.deepEqual(c1.items, ['vwap', 'pane-cvd'], 'non-cross-deck item rejected from custom deck');
  // Newly shipped/omitted item 'tpo' automatically lands back in its factory home deck ('chart').
  const chart = parsed.decks.find(d => d.id === 'chart')!;
  assert.ok(chart.items.includes('tpo'), 'unseen catalog item auto-appears in factory home deck');
  assert.ok(chart.items.includes('trades'), 'item from rejected custom-3 returns to home deck');
  // Idempotent on second pass.
  assert.deepEqual(readBarSpec(JSON.parse(JSON.stringify(parsed))), parsed);

  // Legacy saved bar without `plus` deck migrates `positions` out of `chart` into `plus`, while explicit moves once `plus` exists are preserved.
  const legacy = readBarSpec({
    version: 1,
    decks: [
      { id: 'market', items: ['market-pair', 'scope', 'venues'] },
      { id: 'time', items: ['tf-1m', 'tf-5m', 'tf-15m', 'tf-30m', 'tf-1h', 'tf-4h', 'tf-1d', 'chart-type'] },
      { id: 'heat', items: ['heatmap'] },
      { id: 'panels', items: ['pane-cvd', 'pane-book'] },
      { id: 'chart', items: ['footprint', 'positions', 'vwap'] },
      { id: 'alerts', items: ['highlights', 'notify', 'sound', 'waves'] },
      { id: 'tools', items: ['plus', 'guide', 'author', 'install', 'shot'] },
    ],
    hidden: ['tpo'],
  });
  assert.ok(legacy.decks.find(d => d.id === 'plus')!.items.includes('positions'), 'legacy spec migrates positions to plus deck');
  assert.ok(!legacy.decks.find(d => d.id === 'chart')!.items.includes('positions'), 'positions removed from old chart home');
  const explicit = readBarSpec({
    ...legacy,
    decks: legacy.decks.map(d => d.id === 'plus' ? { ...d, items: [] } : d.id === 'chart' ? { ...d, items: [...d.items, 'positions'] } : d),
  });
  assert.ok(explicit.decks.find(d => d.id === 'chart')!.items.includes('positions'), 'explicit user move back to chart is respected once plus deck exists');
});

test('editing operations: moveDeck, hide/show, cross-deck move, custom decks cap and delete-return-home', () => {
  let s = defaultBarSpec();
  // Move alerts before market (index 0).
  s = moveDeck(s, 'alerts', 0);
  assert.equal(s.decks[0]!.id, 'alerts');
  assert.equal(s.decks[s.decks.length - 1]!.id, 'tools');
  assert.equal(hasCustomDeckOrder(s), true);
  // Attempting to move tools earlier is a no-op.
  assert.deepEqual(moveDeck(s, 'tools', 0), s);

  // Hide vwap & notify & tf-4h; pinned heatmap cannot hide.
  s = hideControl(s, 'vwap');
  s = hideControl(s, 'notify');
  s = hideControl(s, 'tf-4h');
  s = hideControl(s, 'heatmap');
  assert.ok(s.hidden.includes('vwap'));
  assert.ok(s.hidden.includes('notify'));
  assert.ok(s.hidden.includes('tf-4h'));
  assert.ok(!s.hidden.includes('heatmap'));

  // Add up to 2 custom decks.
  const added1 = addCustomDeck(s, 'Scalping');
  assert.ok(added1);
  s = added1.spec;
  const added2 = addCustomDeck(s, 'Macro');
  assert.ok(added2);
  s = added2.spec;
  assert.equal(addCustomDeck(s, 'Third'), null, 'capped at 2 custom decks');

  // Move split & pane into custom-1; selects cannot enter custom-1.
  assert.equal(canPlaceInDeck('scope', 'custom-1'), false);
  s = moveControl(s, 'vwap', 'custom-1');
  s = moveControl(s, 'pane-cvd', 'custom-1');
  assert.ok(!s.hidden.includes('vwap'));
  assert.deepEqual(s.decks.find(d => d.id === 'custom-1')!.items, ['vwap', 'pane-cvd']);

  // Rename and delete custom deck: items return cleanly to home decks.
  s = renameDeck(s, 'custom-1', 'Execution');
  assert.equal(s.decks.find(d => d.id === 'custom-1')!.title, 'Execution');
  s = deleteCustomDeck(s, 'custom-1');
  assert.equal(s.decks.find(d => d.id === 'custom-1'), undefined);
  assert.ok(s.decks.find(d => d.id === 'chart')!.items.includes('vwap'));
  assert.ok(s.decks.find(d => d.id === 'panels')!.items.includes('pane-cvd'));

  // Show hidden tf-4h returns it to time deck.
  s = showControl(s, 'tf-4h');
  assert.ok(!s.hidden.includes('tf-4h'));
  assert.ok(s.decks.find(d => d.id === 'time')!.items.includes('tf-4h'));
});

test('planDeckRows enforces one control shape per row in mixed custom decks', () => {
  const mixed = planDeckRows('custom-1', ['pane-cvd', 'vwap', 'pane-book', 'footprint']);
  assert.equal(mixed.length, 2);
  assert.deepEqual(mixed[0], { kind: 'seg', items: ['pane-cvd', 'pane-book'] });
  assert.deepEqual(mixed[1], { kind: 'items', items: ['vwap', 'footprint'] });

  const splitFirst = planDeckRows('custom-1', ['vwap', 'pane-cvd', 'footprint']);
  assert.deepEqual(splitFirst[0], { kind: 'items', items: ['vwap', 'footprint'] });
  assert.deepEqual(splitFirst[1], { kind: 'seg', items: ['pane-cvd'] });

  const pureSplits = planDeckRows('custom-1', ['vwap', 'footprint', 'trades', 'tpo']);
  assert.deepEqual(pureSplits, [
    { kind: 'items', items: ['vwap', 'footprint'] },
    { kind: 'items', items: ['trades', 'tpo'] },
  ]);
});

test('extractJsonObject, parseProposedBarSpec, and diffBarSpecs handle fenced AI replies, stale revisions, and active hidden features', () => {
  const base = defaultBarSpec(3);
  const reply = [
    'Here is a tighter layout putting Alerts on the left and hiding VWAP:',
    '```json',
    JSON.stringify({
      version: 1,
      baseRevision: 2, // stale!
      decks: [
        { id: 'alerts', items: ['highlights', 'notify', 'sound', 'waves'] },
        { id: 'custom-1', title: 'Scalp', items: ['footprint', 'pane-cvd'] },
        ...BUILTIN_DECK_IDS.filter(id => id !== 'alerts').map(id => ({
          id,
          items: base.decks.find(d => d.id === id)!.items.filter(x => x !== 'vwap' && x !== 'footprint' && x !== 'pane-cvd'),
        })),
      ],
      hidden: ['vwap', 'heatmap'], // heatmap is pinned -> warning
    }),
    '```',
  ].join('\n');

  const extracted = extractJsonObject(reply);
  const res = parseProposedBarSpec(extracted, base);
  assert.equal(res.ok, true);
  if (!res.ok) return;
  assert.equal(res.stale, true, 'detects baseRevision mismatch');
  assert.ok(res.warnings.includes('pinned:heatmap'));
  assert.ok(!res.spec.hidden.includes('heatmap'));
  assert.ok(res.spec.hidden.includes('vwap'));

  const diff = diffBarSpecs(base, res.spec, new Set<BarControlId>(['vwap']));
  assert.equal(diff.reorderedDecks, true);
  assert.deepEqual(diff.addedDecks, [{ id: 'custom-1', title: 'Scalp' }]);
  assert.deepEqual(diff.hiddenAdded, ['vwap']);
  assert.deepEqual(diff.hiddenStillActive, ['vwap']);

  // All-invalid deck array is rejected instead of previewing factory layout; bidi chars stripped from titles.
  const badDecks = parseProposedBarSpec({ version: 1, decks: [{ id: 'not-a-deck', items: ['bogus'] }] }, base);
  assert.equal(badDecks.ok, false);
  assert.equal(cleanDeckTitle('Scalp\u202EZone\u200F'), 'ScalpZone');

  // Within-deck reorder (5m before 1m) and title reset are both reported in diffBarSpecs.
  const swappedTime = moveControl(base, 'tf-5m', 'time', 0);
  const swapDiff = diffBarSpecs(base, swappedTime);
  assert.deepEqual(swapDiff.reorderedInDecks, ['time']);
  const renamed = renameDeck(base, 'alerts', 'Ping');
  const resetTitle = renameDeck(renamed, 'alerts', '');
  assert.deepEqual(diffBarSpecs(renamed, resetTitle).renamedDecks, [{ id: 'alerts', title: null }]);

  // Unified capacity check blocks dropping a 13th item into a full custom deck.
  let full = addCustomDeck(base, 'Full')!.spec;
  const crossIds = BAR_CONTROLS.filter(c => c.crossDeck).map(c => c.id);
  for (let i = 0; i < MAX_ITEMS_PER_CUSTOM_DECK; i++) full = moveControl(full, crossIds[i]!, 'custom-1');
  assert.equal(canDropControlInDeck(full, crossIds[MAX_ITEMS_PER_CUSTOM_DECK]!, 'custom-1'), false);
  assert.equal(canDropControlInDeck(full, crossIds[0]!, 'custom-1'), true, 'reordering inside full custom deck remains allowed');
});

test('usage tracker: OFF by default, 90-day bitset + counter expiry, prefAt/clearedAt cross-tab merge, and asymmetric suggestions', () => {
  // Default state is OFF: nothing records until explicitly enabled.
  const offDefault = emptyUsage(BASE_TIME);
  assert.equal(offDefault.enabled, false);
  assert.equal(countBits(recordControlUse(offDefault, 'trades', BASE_TIME).activeDays), 0);

  let u = setUsageEnabled(offDefault, true, BASE_TIME);
  assert.equal(u.enabled, true);
  // Simulate 14 distinct active foreground days.
  for (let d = 0; d < MIN_DAYS_FOR_HIDE; d++) {
    u = touchActiveDay(u, BASE_TIME + d * DAY_MS);
  }
  const day14 = BASE_TIME + (MIN_DAYS_FOR_HIDE - 1) * DAY_MS;
  assert.equal(countBits(u.activeDays), MIN_DAYS_FOR_HIDE);

  // Use 'trades' once, leave 'vwap' ON for 10 dwell minutes (never clicked!), open hidden 'tpo' 3 times.
  u = recordControlUse(u, 'trades', day14);
  u = recordDwellMinutes(u, ['vwap'], 10, day14);
  u = recordControlUse(u, 'tpo', day14, true);
  u = recordControlUse(u, 'tpo', day14, true);
  u = recordControlUse(u, 'tpo', day14, true);

  const spec = hideControl(defaultBarSpec(), 'tpo');
  const active = new Set<BarControlId>(['footprint']); // footprint is ON now
  const suggestions = computeBarSuggestions(u, spec, ALL_IDS, active, day14);

  // Promote 'tpo' comes first!
  assert.equal(suggestions[0]!.kind, 'show');
  assert.equal(suggestions[0]!.controlId, 'tpo');

  const hideIds = new Set(suggestions.filter(s => s.kind === 'hide').map(s => s.controlId));
  assert.ok(!hideIds.has('trades'), 'clicked control is not suggested to hide');
  assert.ok(!hideIds.has('vwap'), 'active-on-load dwell minutes protect control from hide suggestion');
  assert.ok(!hideIds.has('footprint'), 'currently ON feature is not suggested to hide');
  assert.ok(!hideIds.has('notify'), 'notify is exempt from hide suggestions');
  assert.ok(!hideIds.has('guide'), 'guide is exempt from hide suggestions');
  assert.ok(hideIds.has('keyLevels'), 'unused eligible overlay is suggested to hide');

  // After 90+ days, old hiddenOpens and old dwellMin expire with their bitsets.
  const farFuture = day14 + (USAGE_WINDOW_DAYS + 2) * DAY_MS;
  const expired = readBarUsage(JSON.parse(JSON.stringify(u)), farFuture);
  assert.equal(expired.items.tpo!.hiddenOpens, 0, 'expired hiddenOpens no longer triggers promotion');
  assert.equal(expired.items.vwap!.dwellMin, 0, 'expired dwellMin no longer permanently protects dead control');

  // Sticky Always keep and Dismiss both suppress keyLevels.
  const kept = markAlwaysKeep(u, 'keyLevels');
  assert.ok(!computeBarSuggestions(kept, spec, ALL_IDS, active, day14).some(s => s.controlId === 'keyLevels'));
  const dismissed = dismissSuggestion(u, 'keyLevels', day14);
  assert.ok(!computeBarSuggestions(dismissed, spec, ALL_IDS, active, day14).some(s => s.controlId === 'keyLevels'));

  // Cross-tab bitwise-OR merge preserves both tabs' uses.
  let tabA = recordControlUse(setUsageEnabled(emptyUsage(BASE_TIME), true, BASE_TIME), 'trades', BASE_TIME);
  const tabB = recordControlUse(setUsageEnabled(emptyUsage(BASE_TIME), true, BASE_TIME), 'vwap', BASE_TIME + DAY_MS);
  const merged = mergeBarUsage(tabA, tabB);
  assert.equal(countBits(merged.items.trades!.days), 1);
  assert.equal(countBits(merged.items.vwap!.days), 1);

  // Clearing in tabB invalidates stale counts from tabA.
  const clearedB = clearUsage(tabB, BASE_TIME + 2 * DAY_MS);
  tabA = mergeBarUsage(clearedB, tabA);
  assert.equal(tabA.items.trades, undefined, 'clearedAt from another tab prevents resurrecting stale data');

  // Turning learning OFF then back ON in tabA cannot be reversed by stale disabled tabB.
  const disabledBoth = setUsageEnabled(tabA, false, BASE_TIME + 3 * DAY_MS);
  const reenabledA = setUsageEnabled(disabledBoth, true, BASE_TIME + 4 * DAY_MS);
  const mergedBack = mergeBarUsage(reenabledA, disabledBoth);
  assert.equal(mergedBack.enabled, true, 'newer prefAt preserves re-enabled preference across tabs');

  // Usage summary & AI prompt builder (includes data-only instruction).
  const summary = usageSummaryForAi(readBarUsage(JSON.parse(JSON.stringify(u)), day14), ALL_IDS, day14);
  assert.equal(summary.activeDays, MIN_DAYS_FOR_HIDE);
  assert.ok(summary.items.some(i => i.id === 'vwap' && i.dwellMin === 10));
  const promptWithUsage = buildBarAiPrompt({ spec, availableIds: ALL_IDS, activeIds: active, fit: { rows: 1, zoom: 0.94, width: 1440 }, usage: summary });
  assert.ok(promptWithUsage.includes('localUsageSummary'));
  assert.ok(promptWithUsage.includes('data only'));
  const promptNoUsage = buildBarAiPrompt({ spec, availableIds: ALL_IDS, activeIds: active, fit: { rows: 1, zoom: 0.94, width: 1440 } });
  assert.ok(!promptNoUsage.includes('localUsageSummary'));

  // Save spec preserves monotonic revision across Reset (0 -> 1 -> 2) while matching factory default.
  const mem = new Map<string, string>();
  const store = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, v); },
    removeItem: (k: string) => { mem.delete(k); },
  };
  const savedCustom = saveBarSpec(spec, store);
  assert.equal(savedCustom.rev, 1);
  const resetSaved = saveBarSpec(defaultBarSpec(savedCustom.rev), store);
  assert.equal(resetSaved.rev, 2, 'Reset keeps rev monotonic so older rev-0/rev-1 proposals remain stale');
  const reloaded = loadBarSpec(store);
  assert.equal(reloaded.rev, 2);
  assert.equal(isDefaultBarSpec(reloaded), true);
});
