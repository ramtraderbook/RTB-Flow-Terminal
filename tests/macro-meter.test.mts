import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { BACKS, BULBS, FACES, GAUGE_LOOK, HIGH, KINDS, LIGHTS, LIT, LOW, alongOf, bulbsLit, gauge, lampInks, litOf, meter, penOf, readGaugeLook, sameGaugeLook, shownOf, spotOf, turnGauge, turnOf, type GaugeLook, type Reading } from '../src/app/macro/meter.ts';
import { MACRO_DEFAULTS, readMacroSettings } from '../src/app/macro/state.ts';

/** As much of an SVG node as a gauge asks for. */
class Node_ {
  dataset: Record<string, string> = {}; textContent = ''; kids: Node_[] = []; readonly at = new Map<string, string>(); readonly tag: string; readonly on = new Set<string>(); writes = 0;
  readonly style = { v: new Map<string, string>(), getPropertyValue: (k: string): string => this.style.v.get(k) ?? '', setProperty: (k: string, v: string): void => { this.style.v.set(k, v); this.writes++; } };
  readonly classList = { contains: (c: string): boolean => this.on.has(c), toggle: (c: string, on: boolean): void => { this.writes++; if (on) this.on.add(c); else this.on.delete(c); } };
  constructor(tag: string) { this.tag = tag; }
  setAttribute(k: string, v: string): void { this.at.set(k, v); this.writes++; } getAttribute(k: string): string | null { return this.at.get(k) ?? null; } append(...kids: Node_[]): void { this.kids.push(...kids); }
  get cls(): string { return this.at.get('class') ?? ''; } find(cls: string): Node_[] { return this.kids.filter(k => k.cls === cls); } written(): number { return this.writes + this.kids.reduce((n, k) => n + k.written(), 0); }
}
(globalThis as Record<string, unknown>).document = { createElementNS: (_: string, tag: string) => new Node_(tag) };
const made = (look: Partial<GaugeLook> = {}, leans = 1): Node_ => gauge({ ...GAUGE_LOOK, ...look }, 'key', leans) as unknown as Node_;
const at = (place: number, early = false): Reading => ({ place, early, ready: true });
const turn = (g: Node_, now: Reading | null, was: Reading | null = null): Node_ => { turnGauge(g as unknown as Element, back => back ? was : now); return g; };

test('the needle turns evenly from the left end of its scale to the right, upright in the middle, and never past either', () => {
  for (const m of [meter(26, 21, 2.8, 2.6, 30), meter(26, 16, 3, 2.7, 90), meter(52, 24, 5, 4.5, 38)]) {
    assert.deepEqual([turnOf(m, 0), turnOf(m, 0.5), turnOf(m, 1), turnOf(m, -3), turnOf(m, 7)], [-m.swing, 0, m.swing, -m.swing, m.swing]);
    const left = spotOf(m, 0), top = spotOf(m, 0.5), right = spotOf(m, 1);
    assert.ok(Math.abs(left.x + right.x - m.w) < 1e-9 && Math.abs(left.y - right.y) < 1e-9); assert.equal(top.x, m.w / 2); assert.ok(top.y < left.y && top.y > 0 && left.x > 0 && right.x < m.w);
    for (let p = 0.05; p <= 1.001; p += 0.05) assert.ok(spotOf(m, p).x > spotOf(m, p - 0.05).x);
  }
});
test('it lights only for a day that could know it, and only in the two outer twentieths', () => {
  for (const kind of KINDS) {
    const g = made({ kind }); for (const p of [0, 0.03, LOW]) { turn(g, at(p)); assert.deepEqual([g.dataset.state, g.dataset.end, g.dataset.lit], ['known', 'low', 'amber'], `${kind} ${p}`); }
    for (const p of [HIGH, 0.99, 1]) { turn(g, at(p)); assert.deepEqual([g.dataset.end, g.dataset.lit], ['high', 'amber'], `${kind} ${p}`); }
    for (const p of [0.051, 0.5, 0.949]) { turn(g, at(p)); assert.equal(g.dataset.end, ''); assert.ok(!('lit' in g.dataset), `${kind} ${p}`); }
    // Before its rule was published the needle stands where it would have, dashed, and nothing lights; before a year of readings there is none.
    turn(g, at(0.99, true)); assert.equal(g.dataset.state, 'early'); assert.ok(!('lit' in g.dataset), kind); turn(g, at(NaN)); assert.equal(g.dataset.state, 'none'); assert.ok(!('lit' in g.dataset)); turn(g, null); assert.equal(g.dataset.state, 'none');
  }
  assert.deepEqual(shownOf({ place: 1, early: false, ready: false }), { state: 'none', end: '' });
});
test('the faint mark is where it stood some days before, and is gone where that day could not know it either', () => {
  const g = made(), asked: number[] = []; turnGauge(g as unknown as Element, back => { asked.push(back); return at(back ? 0.2 : 0.7); });
  assert.deepEqual(asked, [0, 28]); assert.equal(g.dataset.was, 'yes'); assert.equal(g.style.getPropertyValue('--now'), '12.0deg'); assert.equal(g.style.getPropertyValue('--was'), '-18.0deg');
  assert.equal(turn(g, at(0.7), at(0.2, true)).dataset.was, 'no'); assert.equal(turn(g, at(0.7), at(NaN)).dataset.was, 'no'); assert.equal(turn(g, at(0.7, true), at(0.2)).dataset.was, 'no');
  const off = made({ back: 0 }); turnGauge(off as unknown as Element, back => { assert.equal(back, 0); return at(0.4); }); assert.equal(off.dataset.was, 'no');
});
test('two colours say which way the price stands; the panel of lamps has the same ones', () => {
  const high = shownOf(at(1)), low = shownOf(at(0)); assert.deepEqual([litOf(high, 'two', 1), litOf(low, 'two', 1), litOf(high, 'two', -1), litOf(low, 'two', -1), litOf(high, 'two', 0), litOf(low, 'two', 0)], ['amber', 'cyan', 'cyan', 'amber', 'plain', 'plain']);
  for (const light of LIGHTS) if (light !== 'two') for (const leans of [-1, 0, 1]) assert.equal(litOf(high, light, leans), light);
  const page = { dark: true, ui: '#123456', text: '#fefefe' }, one = lampInks('green', page), two = lampInks('two', page); assert.ok(one.high === one.low && one.low === one.rare); assert.equal(new Set(Object.values(two)).size, 3); assert.equal(lampInks('theme', page).high, page.ui); assert.notEqual(lampInks('amber', page).high, lampInks('amber', { ...page, dark: false }).high);
});
test('a row of lights has its first alone in the lowest twentieth and its last only in the highest', () => {
  let last = 0; for (let i = 0; i <= 1000; i++) { const p = i / 1000, n = bulbsLit(p); assert.ok(n >= last && n >= 1 && n <= BULBS); last = n; assert.equal(n === 1, p <= LOW, `${p}`); assert.equal(n === BULBS, p >= HIGH, `${p}`); }
  const g = turn(made({ kind: 'lights' }), at(1)); assert.equal(g.kids.filter(k => k.cls === 'mc-bulb' && k.on.has('on')).length, BULBS); turn(g, at(NaN)); assert.equal(g.kids.filter(k => k.on.has('on')).length, 0);
});
test('the number is the share of days it is higher than; the radio\'s line and the year\'s keep inside their face', () => {
  const g = turn(made({ kind: 'number' }), at(0.734)); assert.equal(g.find('mc-number')[0]!.textContent, '73'); turn(g, at(NaN)); assert.equal(g.find('mc-number')[0]!.textContent, '');
  assert.deepEqual([alongOf(-1), alongOf(0), alongOf(1), alongOf(4)], [0, 0, 21, 21]); assert.ok(penOf(1) > 0 && penOf(0) < 16 && penOf(1) < penOf(0));
  const y = made({ kind: 'year' }), days: number[] = []; turnGauge(y as unknown as Element, back => { days.push(back); return back > 200 ? null : at(1 - back / 400); });
  assert.equal(Math.max(...days), 365); assert.ok(days.includes(0)); const d = y.find('mc-year')[0]!.getAttribute('d')!; assert.equal(d.match(/M/g)!.length, 1, 'one line, from the first day there is'); assert.ok(d.endsWith(`L22.0 ${penOf(1).toFixed(1)}`)); assert.equal(y.find('mc-nib')[0]!.getAttribute('cy'), penOf(1).toFixed(1));
});
test('turned to the same reading again it writes nothing', () => {
  for (const kind of KINDS) { const g = turn(made({ kind }), at(0.6), at(0.4)), before = g.written(); turn(g, at(0.6), at(0.4)); assert.equal(g.written(), before, kind); }
});
test('what a person chose is read back as it was, and anything else falls back field by field', () => {
  for (const kind of KINDS) for (const light of LIGHTS) for (const face of FACES) for (const back of BACKS) { const q = { kind, light, face, back }; assert.deepEqual(readGaugeLook(JSON.parse(JSON.stringify(q))), q); assert.ok(sameGaugeLook(q, readGaugeLook(q))); }
  for (const bad of [null, undefined, 3, 'window', [], {}]) assert.deepEqual(readGaugeLook(bad), GAUGE_LOOK); assert.deepEqual(readGaugeLook({ kind: 'clock', light: 'cyan', face: 4, back: '28' }), { ...GAUGE_LOOK, light: 'cyan' });
  assert.deepEqual(MACRO_DEFAULTS.gauge, GAUGE_LOOK); assert.deepEqual(readMacroSettings({ gauge: { kind: 'half', back: 0 } }).gauge, { ...GAUGE_LOOK, kind: 'half', back: 0 });
});
test('the painted pictures light a window as the page does', () => {
  const css = readFileSync('src/app/macro/macro.css', 'utf8').toLowerCase(); for (const [what, ink] of Object.entries(LIT)) assert.ok(css.includes(ink), `${what} ${ink}`);
  for (const light of LIGHTS) if (light !== 'two') assert.ok(css.includes(`[data-lit="${light}"]`) || light === 'amber', light);
});
