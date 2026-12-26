// How often it came in the last four weeks (src/app/away/times.ts). The device of these tests is in Berlin, whose clocks change.
process.env.TZ = 'Europe/Berlin';
import test from 'node:test';
import assert from 'node:assert/strict';
import { FakePage, type FakeElement } from './fake-dom.mts';
const { lately, latelyOf } = await import('../src/app/away/times.ts');

const at = (text: string): number => Date.parse(text), LONG = at('2026-01-01T00:00:00Z'), NOW = at('2026-12-24T15:00:00+01:00');
/** What stands in the days that have something: which day of the 28, by day, at night. */
const held = (times: readonly number[], now = NOW): number[][] => latelyOf(times, LONG, now)!.days.flatMap((d, i) => d.day || d.night ? [[i, d.day, d.night]] : []);

test('a message stands in its day by the clock of the device, and is one of the night from eleven to seven', () => {
  assert.deepEqual(held([at('2026-12-24T12:00:00+01:00'), at('2026-12-23T23:30:00+01:00'), at('2026-12-24T03:00:00+01:00')]), [[26, 0, 1], [27, 1, 1]], 'three in the morning belongs to the date it has in the list as well');
  assert.deepEqual(held([at('2026-12-24T07:00:00+01:00'), at('2026-12-24T06:59:00+01:00')]), [[27, 1, 1]]); assert.deepEqual(held([at('2026-12-23T22:59:00+01:00'), at('2026-12-23T23:00:00+01:00')]), [[26, 1, 1]]);
});
test('four weeks and no more, nothing that is still to come, and none of it where they are not all known', () => {
  assert.deepEqual(held([at('2026-11-27T00:00:00+01:00'), at('2026-11-26T23:59:00+01:00'), NOW + 1]), [[0, 0, 1]]);
  assert.ok(latelyOf([], at('2026-11-27T20:00:00+01:00'), NOW)); assert.equal(latelyOf([], at('2026-11-28T00:00:00+01:00'), NOW), null, 'days nobody recorded are not days without one');
});
test('the days stand under their weekdays, also where the clocks change', () => {
  assert.equal(latelyOf([], LONG, NOW)!.lead, 4, 'November 27 was a Friday'); assert.equal(latelyOf([], LONG, at('2026-12-27T00:30:00+01:00'))!.lead, 0, 'and November 30 a Monday');
  const now = at('2026-11-01T15:00:00+01:00'); assert.deepEqual(held([at('2026-10-24T09:00:00+02:00'), at('2026-10-26T09:00:00+01:00'), at('2026-10-25T06:30:00+01:00')], now), [[19, 1, 0], [20, 0, 1], [21, 1, 0]]);
});
test('the figures say what the marks are, and there is a mark for each', () => {
  const off = new FakePage().install(); try {
    const drawn = (...times: string[]): FakeElement[] => lately(times.map(at), LONG, NOW) as unknown as FakeElement[], [often, key, picture] = drawn('2026-12-24T12:00:00+01:00', '2026-12-24T13:00:00+01:00', '2026-12-20T03:00:00+01:00');
    assert.equal(often!.textContent, '3 warnings in the last four weeks'); assert.equal(key!.textContent, '2 by day1 at night (23:00 to 7:00, your time)'); assert.equal(key!.querySelectorAll('.aw-mark').length, 2);
    assert.deepEqual(picture!.querySelectorAll('span').map(s => s.textContent), ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']); assert.equal(picture!.querySelectorAll('.aw-day').length, 28); assert.equal(picture!.querySelectorAll('.aw-today').length, 1); assert.deepEqual(picture!.querySelectorAll('.aw-mark').map(m => m.tagName), ['path', 'circle', 'circle']);
    assert.equal(drawn('2026-12-24T12:00:00+01:00')[0]!.textContent, '1 warning in the last four weeks'); assert.equal(lately([], NOW, NOW).length, 0); assert.equal(drawn()[0]!.textContent, '0 warnings in the last four weeks', 'a quiet month is worth knowing');
  } finally { off(); }
});
test('five of a day stand side by side inside it, a moon last; more lie closer and stay inside as well', () => {
  const off = new FakePage().install(); try {
    for (const n of [5, 9]) {
      const root = lately([...Array.from({ length: n - 1 }, (_, i) => at('2026-12-24T08:00:00+01:00') + i * 60_000), at('2026-12-24T01:00:00+01:00')], LONG, NOW)[2] as unknown as FakeElement, cell = root.querySelector('.aw-today')!, left = Number(cell.getAttribute('x')), right = left + Number(cell.getAttribute('width'));
      const dots = root.querySelectorAll('circle').map(c => Number(c.getAttribute('cx'))), radius = Number(root.querySelector('circle')!.getAttribute('r')), moon = Number(/^M(\S+)/.exec(root.querySelector('path')!.getAttribute('d')!)![1]); assert.equal(dots.length, n - 1); assert.ok(dots[0]! - radius >= left && moon + radius < right, `${n} stay inside`); assert.ok(moon > Math.max(...dots), 'the moon is last');
      if (n === 5) assert.ok(dots.every((x, i) => i === 0 || x - dots[i - 1]! > 2 * radius), 'none covers another');
    }
  } finally { off(); }
});
