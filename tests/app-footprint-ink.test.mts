import test from 'node:test';
import assert from 'node:assert/strict';
import { barAlpha, deltaInk, footprintText, numberContour, numberInk } from '../src/app/footprint/ink.ts';
import { PALETTES } from '../src/app/theme.ts';

test('number inks follow the theme and the chosen number colours; flagged halves keep their side colour', () => {
  for (const p of Object.values(PALETTES)) {
    assert.equal(footprintText(p), p.dark ? '#f1f1f1' : p.text);
    assert.equal(numberContour(p), p.bg, 'the contour is the theme background, light or dark by the palette itself');
    assert.equal(numberInk('sell', 'sides', p), p.candleDown);
    assert.equal(numberInk('buy', 'sides', p), p.candleUp);
    assert.equal(numberInk('sell', 'neutral', p), footprintText(p));
    assert.equal(numberInk('buy', 'neutral', p), footprintText(p));
    assert.equal(numberInk('sell', 'neutral', p, true), p.candleDown, 'a diagonal flag keeps the sell colour when neutral');
    assert.equal(numberInk('buy', 'neutral', p, true), p.candleUp, 'a diagonal flag keeps the buy colour when neutral');
    assert.equal(deltaInk(3, p), p.candleUp);
    assert.equal(deltaInk(-3, p), p.candleDown);
    assert.equal(deltaInk(0, p), footprintText(p));
  }
  assert.notEqual(numberContour(PALETTES.daylight), numberContour(PALETTES.midnight), 'derived from the palette, never one literal');
});

test('bar opacity: strong is exactly the old values, medium and soft scale both imbalanced and balanced bars', () => {
  for (const dark of [false, true]) for (const imbalanced of [false, true]) {
    const old = imbalanced ? (dark ? 0.9 : 0.62) : (dark ? 0.42 : 0.3);
    assert.equal(barAlpha(imbalanced, dark, 'strong'), old, `strong equals the values before intensities (${dark}, ${imbalanced})`);
    const medium = barAlpha(imbalanced, dark, 'medium'), soft = barAlpha(imbalanced, dark, 'soft');
    assert.ok(medium > 0 && medium < old && Math.abs(medium / old - 0.6) < 1e-12, `medium is 60 % of strong (${medium})`);
    assert.ok(soft > 0 && soft < medium && Math.abs(soft / old - 0.35) < 1e-12, `soft is 35 % of strong (${soft})`);
  }
  assert.equal(barAlpha(true, true, 'medium'), 0.54);
  assert.equal(barAlpha(true, false, 'medium'), 0.372);
  assert.equal(barAlpha(false, true, 'strong'), 0.42);
  assert.equal(barAlpha(true, false, 'soft'), 0.217);
});
