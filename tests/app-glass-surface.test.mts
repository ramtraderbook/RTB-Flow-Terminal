import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GLASS_DEFAULTS,
  GLASS_OWN,
  SURFACE_GLASSES,
  lightOf,
  placePanelSpark,
  readGlass,
  rimLevel,
  sparkPointOn,
  strengthShare,
  textLimit,
  tuned,
  type GlassSettings,
} from '../src/app/glass/surface.ts';
import { STRENGTH_MID_GAIN, WAVE_STRENGTH_DEFAULT, strengthGain } from '../src/app/glass/waves.ts';
import { rimmedOf, solidOf } from '../src/app/glass/ui-glass.ts';
import { lightness } from '../src/app/colour.ts';
import { PALETTES } from '../src/app/theme.ts';

const contrastFromY = (y1: number, y2: number): number => {
  const hi = Math.max(y1, y2), lo = Math.min(y1, y2);
  return (hi + 0.05) / (lo + 0.05);
};

test('readGlass validates junk and falls back field by field', () => {
  for (const junk of [undefined, null, 0, 42, 'satin', true, false, [], ['frosted'], {}]) {
    assert.deepEqual(readGlass(junk), GLASS_DEFAULTS, `junk ${JSON.stringify(junk)} -> defaults`);
  }
  assert.deepEqual(
    readGlass({ kind: 'neon', rim: 80, calm: NaN, frost: Infinity, split: -15 }),
    { kind: 'satin', rim: 80, calm: null, frost: null, split: 0 },
    'invalid kind and non-finite sliders fall back while valid siblings stay',
  );
  assert.deepEqual(
    readGlass({ kind: 'frosted', rim: 140, calm: 42.6, frost: '50', split: null }),
    { kind: 'frosted', rim: 100, calm: 43, frost: null, split: null },
    'out-of-range numbers clamp, decimals round, strings fall back to null',
  );
  for (const kind of SURFACE_GLASSES) {
    assert.equal(readGlass({ kind }).kind, kind);
    const resolved = tuned({ kind, rim: null, calm: null, frost: null, split: null });
    assert.deepEqual(resolved, GLASS_OWN[kind], `null overrides resolve to GLASS_OWN.${kind}`);
  }
  assert.deepEqual(
    tuned({ kind: 'satin', rim: 0, calm: 100, frost: 0, split: 0 }),
    { rim: 0, calm: 100, frost: 0, split: 0 },
    'explicit 0 overrides are preserved rather than replaced with kind defaults',
  );
});

test('bars keep their exact original light and numbers regardless of pop-up kind, sliders or reading state', () => {
  const extremes: readonly GlassSettings[] = [
    GLASS_DEFAULTS,
    ...SURFACE_GLASSES.map(kind => ({ kind, rim: null, calm: null, frost: null, split: null })),
    { kind: 'fluted', rim: 0, calm: 100, frost: 100, split: 0 },
    { kind: 'smoked', rim: 100, calm: 0, frost: 100, split: 100 },
  ];
  for (const dark of [true, false]) {
    const baseline = lightOf('bar', GLASS_DEFAULTS, dark, 0);
    assert.equal(baseline.cap, dark ? 0.12 : 0.1);
    assert.equal(baseline.touchCap, dark ? 0.42 : 0.3);
    assert.equal(baseline.rimGain, 1);
    assert.equal(baseline.rimCap, 0, 'bars have no rim roll-off');
    assert.equal(baseline.frostContrast, 0);
    assert.equal(baseline.rimSplit, 0.03);
    assert.equal(baseline.insideSplit, 0.03);
    assert.equal(baseline.insideRing, 1);
    assert.equal(baseline.insideGhost, 1);
    assert.equal(baseline.frost, 0);
    assert.equal(baseline.tintSmoke, 0);
    assert.equal(baseline.ribWidth, 0);
    for (const s of extremes) {
      assert.deepEqual(lightOf('bar', s, dark, 0), baseline, `bar unchanged for ${s.kind} dark=${dark}`);
      assert.deepEqual(lightOf('bar', s, dark, 1), baseline, `bar ignores reading=1 for ${s.kind} dark=${dark}`);
    }
  }
});

test('satin inside has no ring, ghost or colour split, while its rim stays sharp and split; each glass kind has its own character', () => {
  for (const dark of [true, false]) {
    const clear = lightOf('panel', { kind: 'clear', rim: null, calm: null, frost: null, split: null }, dark, 0);
    const satin = lightOf('panel', { kind: 'satin', rim: null, calm: null, frost: null, split: null }, dark, 0);
    const frosted = lightOf('panel', { kind: 'frosted', rim: null, calm: null, frost: null, split: null }, dark, 0);
    const smoked = lightOf('panel', { kind: 'smoked', rim: null, calm: null, frost: null, split: null }, dark, 0);
    const fluted = lightOf('panel', { kind: 'fluted', rim: null, calm: null, frost: null, split: null }, dark, 0);

    // Satin: diffused interior, crisp split rim, trace of frost.
    assert.equal(satin.insideRing, 0);
    assert.equal(satin.insideGhost, 0);
    assert.equal(satin.insideSplit, 0);
    assert.ok(satin.rimGain > 0);
    assert.ok(satin.rimSplit > 0);
    assert.ok(satin.frost > 0 && satin.frost < frosted.frost);
    assert.ok(satin.insideGlowSpread > clear.insideGlowSpread);
    assert.ok(satin.insideGlowSpeed < clear.insideGlowSpeed);

    // Clear: keeps rings, ghosts and split inside, no frost.
    assert.equal(clear.insideRing, 1);
    assert.equal(clear.insideGhost, 1);
    assert.equal(clear.insideSplit, clear.rimSplit);
    assert.equal(clear.frost, 0);

    // Frosted: satin's interior calm with much more frost.
    assert.equal(frosted.insideRing, 0);
    assert.equal(frosted.insideGhost, 0);
    assert.equal(frosted.insideSplit, 0);
    assert.ok(frosted.frost > satin.frost * 2.5);

    // Smoked: darker tint and quietest interior of all five kinds.
    assert.ok(smoked.tintSmoke > 0);
    for (const other of [clear, satin, frosted, fluted]) {
      assert.ok(smoked.cap < other.cap, 'smoked has the lowest inside cap');
    }

    // Frost contrast limits per kind: 6:1 on clear/satin/smoked, 5.2:1 on frosted/fluted.
    assert.equal(clear.frostContrast, 6);
    assert.equal(satin.frostContrast, 6);
    assert.equal(smoked.frostContrast, 6);
    assert.equal(frosted.frostContrast, 5.2);
    assert.equal(fluted.frostContrast, 5.2);

    // Fluted: ~9 px vertical ribs with steep lens bend that stays even while reading and quiet behind text.
    assert.equal(fluted.ribWidth, 9);
    assert.ok(fluted.ribBend >= 30);
    assert.ok(fluted.ribShade > 0 && fluted.ribShade <= 0.05);
    const flutedReading = lightOf('panel', { kind: 'fluted', rim: null, calm: null, frost: null, split: null }, dark, 1);
    assert.equal(flutedReading.ribBend, fluted.ribBend, 'flute bend stays even while reading');
    assert.equal(flutedReading.ribShade, fluted.ribShade, 'flute rib relief stays even while reading');

    // Reading ease (Rule D): dims interior and touch light (without removing touch light), leaves rim live.
    const reading = lightOf('panel', GLASS_DEFAULTS, dark, 1);
    assert.ok(reading.cap < satin.cap * 0.3);
    assert.ok(reading.touchCap < satin.touchCap && reading.touchCap > 0);
    assert.equal(reading.rimGain, satin.rimGain);
    assert.equal(reading.rimCap, satin.rimCap);
  }
});

test('all four sliders are monotone from 0 to 100 and 0 means none', () => {
  const steps = [0, 10, 25, 50, 75, 100];
  for (const dark of [true, false]) {
    // rim: 0 = no border light, strictly increasing.
    const rims = steps.map(rim => lightOf('panel', { ...GLASS_DEFAULTS, rim }, dark, 0).rimGain);
    assert.equal(rims[0], 0);
    for (let i = 1; i < rims.length; i++) assert.ok(rims[i]! > rims[i - 1]!, `rimGain rises at ${steps[i]}`);

    // calm: 0 = no holding back (highest inside light), strictly decreasing to 0 at 100; touchCap decreases but stays > 0.
    const calms = steps.map(calm => lightOf('panel', { ...GLASS_DEFAULTS, calm }, dark, 0));
    assert.equal(calms[calms.length - 1]!.cap, 0);
    assert.ok(calms[0]!.cap > 0);
    for (let i = 1; i < calms.length; i++) {
      assert.ok(calms[i]!.cap < calms[i - 1]!.cap, `cap falls as calm rises at ${steps[i]}`);
      assert.ok(calms[i]!.touchCap < calms[i - 1]!.touchCap, `touchCap falls as calm rises at ${steps[i]}`);
      assert.ok(calms[i]!.touchCap > 0, `touchCap stays > 0 at calm=${steps[i]}`);
    }

    // frost: 0 = no frost, strictly increasing.
    const frosts = steps.map(frost => lightOf('panel', { ...GLASS_DEFAULTS, frost }, dark, 0).frost);
    assert.equal(frosts[0], 0);
    for (let i = 1; i < frosts.length; i++) assert.ok(frosts[i]! > frosts[i - 1]!, `frost rises at ${steps[i]}`);

    // split: 0 = no chromatic split, strictly increasing at the rim (and inside for Clear; inside stays 0 for Satin).
    const satinSplits = steps.map(split => lightOf('panel', { ...GLASS_DEFAULTS, split }, dark, 0));
    const clearSplits = steps.map(split => lightOf('panel', { kind: 'clear', rim: null, calm: null, frost: null, split }, dark, 0));
    assert.equal(satinSplits[0]!.rimSplit, 0);
    assert.equal(clearSplits[0]!.rimSplit, 0);
    assert.equal(clearSplits[0]!.insideSplit, 0);
    for (let i = 1; i < steps.length; i++) {
      assert.ok(satinSplits[i]!.rimSplit > satinSplits[i - 1]!.rimSplit, `satin rimSplit rises at ${steps[i]}`);
      assert.equal(satinSplits[i]!.insideSplit, 0, 'satin insideSplit remains 0');
      assert.ok(clearSplits[i]!.insideSplit > clearSplits[i - 1]!.insideSplit, `clear insideSplit rises at ${steps[i]}`);
    }
  }
});

test('strengthShare is exactly 1 at default Strength, ~0.25 at 0, <= 2 at 100 and strictly monotone', () => {
  assert.equal(strengthShare(STRENGTH_MID_GAIN), 1);
  assert.equal(strengthShare(strengthGain(WAVE_STRENGTH_DEFAULT)), 1);
  const low = strengthShare(strengthGain(0));
  const high = strengthShare(strengthGain(100));
  assert.ok(Math.abs(low - 0.25) < 1e-9, `expected ~0.25 at Strength 0, got ${low}`);
  assert.ok(high <= 2 && high >= 1.9, `expected ~2 at Strength 100, got ${high}`);
  let prev = -1;
  for (const s of [0, 10, 25, 40, 50, 60, 75, 90, 100]) {
    const v = strengthShare(strengthGain(s));
    assert.ok(v > prev, `strengthShare rises at Strength=${s}`);
    prev = v;
  }
  for (const bad of [0, -0.5, Number.NaN, Number.NEGATIVE_INFINITY]) {
    assert.equal(strengthShare(bad), 0);
  }
});

test('rimLevel separates order sizes clearly and rolls off smoothly to the cap without rolling off bars', () => {
  const min = 25_000;
  for (const dark of [true, false]) {
    for (const kind of SURFACE_GLASSES) {
      const light = lightOf('panel', { kind, rim: null, calm: null, frost: null, split: null }, dark, 0);
      const l50k = rimLevel([50_000], min, light);
      const l1m = rimLevel([1_000_000], min, light);
      const l3x1m = rimLevel([1_000_000, 1_000_000, 1_000_000], min, light);
      const lFlood = rimLevel(Array.from({ length: 20 }, () => 10_000_000), min, light);

      assert.ok(l50k >= 0.18, `${kind} dark=${dark}: $50K (${l50k.toFixed(3)}) >= 0.18`);
      assert.ok(l1m >= 2.2 * l50k, `${kind} dark=${dark}: $1M (${l1m.toFixed(3)}) >= 2.2x $50K (${l50k.toFixed(3)})`);
      assert.ok(l3x1m >= 1.25 * l1m, `${kind} dark=${dark}: 3x$1M (${l3x1m.toFixed(3)}) >= 1.25x $1M (${l1m.toFixed(3)})`);
      assert.ok(lFlood <= light.rimCap, `${kind} dark=${dark}: flood (${lFlood.toFixed(3)}) <= rimCap (${light.rimCap})`);
    }
    // Bars (rimCap === 0) have no roll-off: three equal orders sum linearly to 3x one.
    const barLight = lightOf('bar', GLASS_DEFAULTS, dark, 0);
    const bar1 = rimLevel([1_000_000], min, barLight);
    const bar3 = rimLevel([1_000_000, 1_000_000, 1_000_000], min, barLight);
    assert.ok(Math.abs(bar3 - 3 * bar1) < 1e-12, 'rimCap 0 applies no roll-off');
    assert.equal(rimLevel([], min, barLight), 0);
    assert.equal(rimLevel([10_000], min, barLight), 0);
  }
});

test('textLimit keeps 4.6:1 (and stricter frost ratios 5.2:1 and 6:1) or the bare tint itself across every palette in PALETTES', () => {
  const entries = Object.entries(PALETTES);
  assert.ok(entries.length >= 20, 'PALETTES has all built-in themes');
  for (const [id, p] of entries) {
    const yTint = lightness(p.panel);
    const textLim = textLimit(p.panel, [p.text, p.muted], p.dark);
    for (const ratio of [4.6, 5.2, 6] as const) {
      const limit = ratio === 4.6 ? textLim : textLimit(p.panel, [p.text, p.muted], p.dark, ratio);
      if (p.dark) {
        assert.ok(limit >= yTint && limit <= 1, `${id} (${ratio}:1): dark ceiling ${limit} >= tint ${yTint}`);
        assert.ok(limit <= textLim + 1e-12, `${id} (${ratio}:1): stricter frost limit <= text limit`);
      } else {
        assert.ok(limit <= yTint && limit >= 0, `${id} (${ratio}:1): light floor ${limit} <= tint ${yTint}`);
        assert.ok(limit >= textLim - 1e-12, `${id} (${ratio}:1): stricter frost limit >= text limit`);
      }
      let bareMin = Infinity;
      for (const colour of [p.text, p.muted]) bareMin = Math.min(bareMin, contrastFromY(lightness(colour), yTint));
      for (const [role, colour] of [['text', p.text], ['muted', p.muted]] as const) {
        const atLimit = contrastFromY(lightness(colour), limit);
        if (bareMin >= ratio) {
          assert.ok(atLimit >= ratio, `${id}.${role} (${ratio}:1): contrast at limit ${atLimit.toFixed(3)} >= ${ratio}`);
        } else {
          assert.equal(limit, yTint, `${id}.${role} (${ratio}:1): bare tint < ${ratio} returns tint luminance itself`);
        }
      }
    }
  }
  // Explicit synthetic low-contrast tint checks (bare contrast < 4.6 on dark and light): light may cost no contrast.
  assert.equal(textLimit('#303030', ['#ffffff', '#777777'], true), lightness('#303030'));
  assert.equal(textLimit('#c0c0c0', ['#000000', '#777777'], false), lightness('#c0c0c0'));
});

test('the same order gives two panels at different distances equal strength on their nearest border point and moves with the panel', () => {
  const nearPanel = { x: 400, y: 200, w: 360, h: 420 };
  const farPanel = { x: 1700, y: 200, w: 360, h: 420 };
  const spot = { x: 350, y: 340 };

  const a = placePanelSpark(nearPanel, spot, 250_000, 25_000);
  const b = placePanelSpark(farPanel, spot, 250_000, 25_000);
  assert.ok(a && b);
  assert.equal(a.strength, b.strength, 'strength depends on order size alone, never distance');
  // Both panels lie to the right of spot and straddle spot.y, so sparks land on their left borders at spot.y.
  assert.equal(a.u, 0);
  assert.equal(b.u, 0);
  assert.equal(sparkPointOn(nearPanel, a.u, a.v).y, spot.y);
  assert.equal(sparkPointOn(farPanel, b.u, b.v).y, spot.y);

  // Moving the panel carries its spark with it on the same border edge.
  const moved = { x: nearPanel.x + 220, y: nearPanel.y - 80, w: nearPanel.w, h: nearPanel.h };
  const pt = sparkPointOn(moved, a.u, a.v);
  assert.equal(pt.x, moved.x);
  assert.equal(pt.y, spot.y - 80);

  // An order landing inside a panel snaps to its nearest border edge.
  const inside = placePanelSpark(nearPanel, { x: 420, y: 350 }, 250_000, 25_000);
  assert.ok(inside);
  assert.ok(inside.u === 0 || inside.u === 1 || inside.v === 0 || inside.v === 1, 'inside spot snaps to border');
  assert.equal(inside.u, 0, '20 px from left edge snaps to left border');

  // Larger order gives strictly greater strength; below minimum returns null.
  const small = placePanelSpark(nearPanel, spot, 50_000, 25_000);
  const large = placePanelSpark(nearPanel, spot, 1_000_000, 25_000);
  assert.ok(small && large && large.strength > small.strength);
  assert.equal(placePanelSpark(nearPanel, spot, 10_000, 25_000), null);
});

test('rimmedOf marks only panels touching bars (and no earlier panel) so panels over bars keep a live rim while stacked panels stay fully solid', () => {
  const at = (kind: 'bar' | 'panel', x: number, y: number, w: number, h: number) => ({ kind, x, y, w, h });
  const bar = at('bar', 0, 0, 1600, 90);
  const floating = at('panel', 500, 100, 380, 500);
  const overBar = at('panel', 500, 80, 380, 500);
  const dropdown = at('panel', 515, 200, 350, 96);
  const dropdownOverBoth = at('panel', 515, 70, 350, 140);

  assert.deepEqual(rimmedOf([bar, floating]), [false, false], 'floating panel is clear glass, not rimmed');
  assert.deepEqual(rimmedOf([bar, overBar]), [false, true], 'panel touching only a bar gets glass-rimmed');
  assert.deepEqual(solidOf([bar, overBar]), [false, true], 'panel touching only a bar also keeps glass-over');
  assert.deepEqual(rimmedOf([bar, floating, dropdown]), [false, false, false], 'dropdown over floating panel is fully solid, not rimmed');
  assert.deepEqual(solidOf([bar, floating, dropdown]), [false, false, true]);
  assert.deepEqual(rimmedOf([bar, overBar, dropdownOverBoth]), [false, true, false], 'panel over both a bar and an earlier panel stays fully solid; the earlier panel over the bar stays rimmed');
  assert.deepEqual(rimmedOf([bar, at('panel', 500, 90, 380, 500)]), [false, false], 'touching only the bar edge with zero overlap is not rimmed');
  assert.deepEqual(rimmedOf([bar, overBar], true), [false, false], 'full-screen phone Liq ladder stays fully solid, not rimmed');
  assert.deepEqual(solidOf([bar, overBar], true), [false, true]);
});
