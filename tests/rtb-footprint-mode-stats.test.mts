import test from 'node:test';
import assert from 'node:assert/strict';
import { statsPaneHeight, STATS_PANE_MAX_SHARE, STATS_PANE_MIN_PX } from '../src/rtb/mode/footprint-mode-stats.ts';
import type { StatOptions } from '../src/app/stat-options.ts';
import { BAR_STATS } from '../src/app/panes/bar-stats.ts';

const options: Pick<StatOptions, 'grouped' | 'folded'> = { grouped: false, folded: [] };

test('T: statsPaneHeight adds the measured header (touch tablet 42 px vs desktop 26 px) to the table rows and caps at half the column', () => {
  assert.equal(STATS_PANE_MAX_SHARE, 0.5);
  assert.equal(statsPaneHeight(42, ['delta', 'cvd', 'vol'], { grouped: false, folded: [] }, 728), 42 + 84);
  assert.equal(statsPaneHeight(26, ['delta', 'cvd', 'vol'], { grouped: false, folded: [] }, 700), 26 + 84);
  assert.equal(statsPaneHeight(42, ['delta', 'liq', 'vol', 'poc'], { grouped: false, folded: [] }, 728), 42 + 108);
  assert.equal(statsPaneHeight(42, ['delta', 'liq', 'vol', 'poc'], { grouped: true, folded: ['volume'] }, 728), 42 + 12 + 2 * 24 + 3 * 14);
  assert.equal(statsPaneHeight(42, ['delta', 'cvd', 'vol'], options, 0), 42 + 84, 'no column measurement falls back to the needed height');
  const many = BAR_STATS.map(def => def.id);
  const capped = statsPaneHeight(42, many, options, 600);
  assert.equal(capped, 300, 'huge row counts are capped to half the column');
  assert.ok(capped <= Math.floor(600 * STATS_PANE_MAX_SHARE));
  assert.equal(statsPaneHeight(42, ['delta'], options, 80), STATS_PANE_MIN_PX, 'never below the strip pane minimum');
});
