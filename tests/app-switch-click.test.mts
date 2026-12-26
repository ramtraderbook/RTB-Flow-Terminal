import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { DEFAULT_SOUNDS, readSounds } from '../src/app/sound/rules.ts';
import { CLICK_MOST, CLICK_PEAK, SwitchClick, clickLevel, clickSamples } from '../src/app/sound/switch-click.ts';

const RATE = 48_000, HOW = ['sent', 'over', 'knock'] as const;
const loudest = (x: Float32Array, from = 0, to = x.length / RATE * 1000): number => { let m = 0; for (let i = Math.floor(from * RATE / 1000); i < Math.min(x.length, to * RATE / 1000); i++) m = Math.max(m, Math.abs(x[i]!)); return m; };

test('it is off until somebody switches it on, and only a true switches it on', () => {
  assert.equal(DEFAULT_SOUNDS.click, false); assert.equal(readSounds({}).click, false); assert.equal(readSounds({ on: true, volume: 1 }).click, false);
  assert.equal(readSounds({ click: 'yes' }).click, false); assert.equal(readSounds({ click: 1 }).click, false); assert.equal(readSounds({ click: true }).click, true);
});

test('no volume of the page makes it loud, and none makes it silent', () => {
  assert.ok(Math.abs(clickLevel(DEFAULT_SOUNDS.volume) - CLICK_PEAK) < 1e-9); assert.ok(CLICK_PEAK <= 0.07 && CLICK_MOST <= 0.125);
  for (let v = 0; v <= 1.0001; v += 0.05) assert.ok(clickLevel(v) <= CLICK_MOST, `${v}`);
  assert.equal(clickLevel(1), CLICK_MOST); assert.equal(clickLevel(9), CLICK_MOST); assert.equal(clickLevel(0), 0); assert.equal(clickLevel(-1), 0);
});

test('a click is a faint tick and then the clack, begins and ends in silence, and its loudest is what the level is a share of', () => {
  for (const rate of [44_100, RATE, 96_000]) for (const how of HOW) for (const pitch of [0.95, 1, 1.05]) {
    const x = clickSamples(rate, how, pitch); let most = 0; for (const v of x) { assert.ok(Number.isFinite(v)); most = Math.max(most, Math.abs(v)); }
    assert.ok(Math.abs(most - 1) < 1e-6, `${how} ${rate}`); assert.ok(Math.abs(x[0]!) < 1e-6); assert.ok(Math.abs(x.at(-1)!) < 0.002, `${how} ends at ${x.at(-1)}`); assert.ok(x.length / rate < 0.2);
  }
  const sent = clickSamples(RATE, 'sent'), over = clickSamples(RATE, 'over'), knock = clickSamples(RATE, 'knock');
  const tick = loudest(sent, 0, 20); assert.ok(tick > 0.02 && tick < 0.3, `the tick: ${tick}`); assert.ok(loudest(sent, 30, 54) < 0.02, 'silence between the two'); assert.equal(loudest(sent, 54, 70), 1);
  // Turned by hand the ball has ridden up already: the clack comes at once. Against its stop it is over sooner.
  assert.equal(loudest(over, 0, 5), 1); assert.ok(loudest(knock, 25) < loudest(over, 25));
});

const rig = (state: 'running' | 'locked', settings: Record<string, unknown> = {}, wait = 0) => {
  const heard: { level: number; pace: number; length: number }[] = [], out = { asked: 0, rested: 0 };
  const engine = { state, unlock: () => { out.asked++; return new Promise<'running'>(done => setTimeout(() => { engine.state = 'running'; done('running'); }, wait)); }, rest: () => { out.rested++; },
    tap: (samples: (rate: number) => Float32Array<ArrayBuffer>, level: number, pace = 1) => { if (engine.state !== 'running') return false; heard.push({ level, pace, length: samples(RATE).length }); return true; } };
  return { heard, out, click: new SwitchClick(engine, () => readSounds({ click: true, ...settings })) };
};
/** Time that moves only when it is told to: on a busy computer the real one runs on while a test stands still, and a click is left out for coming late. */
const clock = (t: TestContext) => {
  let now = 1_000; t.mock.method(performance, 'now', () => now); t.mock.timers.enable({ apis: ['setTimeout'] });
  return async (ms: number): Promise<void> => { for (let i = 0; i < ms; i += 10) { now += 10; t.mock.timers.tick(10); await Promise.resolve(); await Promise.resolve(); } };
};

test('a hand hears it at once where sound is let go, a knock softer, and never above the level', async () => {
  const r = rig('running'); r.click.turned('sent', 1, 2); r.click.turned('over', 0, 2); r.click.turned('knock', 0, 2);
  assert.equal(r.heard.length, 3); assert.ok(r.heard.every(h => h.level > 0 && h.level <= CLICK_PEAK && Math.abs(h.pace - 1) < 0.02)); assert.ok(r.heard[2]!.level <= CLICK_PEAK / 2);
  const full = rig('running', { volume: 1 }); for (let i = 0; i < 40; i++) full.click.turned('sent', i % 2, 2); assert.ok(full.heard.every(h => h.level <= CLICK_MOST));
  const none = rig('running', { volume: 0 }); none.click.turned('sent', 1, 2); assert.equal(none.heard.length, 0);
});

test('where the browser still holds the sound back it is asked, and a click that would come late is left out', async t => {
  const after = clock(t);
  const soon = rig('locked'); soon.click.turned('sent', 1, 2); assert.equal(soon.heard.length, 0); await after(20); assert.equal(soon.heard.length, 1); assert.equal(soon.out.asked, 1);
  const late = rig('locked', {}, 180); late.click.turned('sent', 1, 2); await after(230); assert.equal(late.heard.length, 0);
  for (const [wait, heard] of [[110, 1], [130, 0]] as const) { const r = rig('locked', {}, wait); r.click.turned('sent', 1, 2); await after(200); assert.equal(r.heard.length, heard, `${wait} ms`); }
  const touched = rig('locked'); touched.click.ready(); await after(20); touched.click.turned('sent', 1, 2); assert.equal(touched.heard.length, 1);
});

test('the audio device is let go after the last click, unless the page has other sounds on', async t => {
  const after = clock(t);
  const alone = rig('running'), beside = rig('running', { on: true }); alone.click.turned('sent', 1, 2); beside.click.turned('sent', 1, 2); await after(700); alone.click.turned('sent', 0, 2);
  await after(1_000); assert.equal(alone.out.rested, 0, 'counted from the last'); await after(700); assert.equal(alone.out.rested, 1); assert.equal(beside.out.rested, 0);
});
