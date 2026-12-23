import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { BURST_MS, EVERY_MS, SETTLE_MS, SLOW_BURSTS, SlowGuard, slowBurst } from '../src/app/glass/slow-guard.ts';

/** Intervals that fill a burst, taken in turn from `of`. */
const burst = (...of: number[]): number[] => { const out: number[] = []; for (let sum = 0, i = 0; sum < BURST_MS; i++) { const dt = of[i % of.length]!; out.push(dt); sum += dt; } return out; };

test('a burst is slow where frames are few and uneven, or very few; never on a screen or a battery saver that holds every page to an even 30', () => {
  assert.equal(slowBurst(burst(16.7)), false, '60 Hz');
  assert.equal(slowBurst(burst(16.7, 16.7, 16.7, 16.7, 50)), false, 'some late frames, 43 a second');
  assert.equal(slowBurst(burst(33.3)), false, 'an even 30');
  assert.equal(slowBurst(burst(16.7, 50, 33.3)), true, '30 a second, unevenly');
  assert.equal(slowBurst(burst(70)), true, '14 a second, evenly');
  assert.equal(slowBurst([16, 16, 9000]), null, 'the computer slept');
  assert.equal(slowBurst([]), null);
});

/** A page with a clock of its own: frames come `dt()` ms apart, timers when they are due. */
function page(dt: () => number, run: (go: (ms: number) => void, doc: { hidden: boolean }) => void): void {
  const g = globalThis as Record<string, unknown>, kept = { document: g.document, window: g.window, requestAnimationFrame: g.requestAnimationFrame };
  let now = 1, id = 0; const jobs = new Map<number, { at: number; run: (now: number) => void }>(), doc = { hidden: false, addEventListener: () => {} };
  g.document = doc;
  g.window = { setTimeout: (f: () => void, ms: number) => { jobs.set(++id, { at: now + ms, run: f }); return id; }, clearTimeout: (i: number) => { jobs.delete(i); } };
  g.requestAnimationFrame = (f: (now: number) => void) => { jobs.set(++id, { at: now + dt(), run: f }); return id; };
  const go = (ms: number): void => {
    const end = now + ms;
    for (;;) {
      const next = [...jobs].sort((a, b) => a[1].at - b[1].at)[0];
      if (!next || next[1].at > end) break;
      jobs.delete(next[0]); now = next[1].at; next[1].run(now);
    }
    now = end;
  };
  try { run(go, doc); } finally { Object.assign(g, kept); }
}
const LONG = SETTLE_MS + EVERY_MS * (SLOW_BURSTS + 2);

test('only a page that stays slow is told, once; a dip, a smooth page and a hidden tab are not', () => {
  let dt = 90, told = 0;
  page(() => dt, go => { new SlowGuard({ watching: () => true, slow: () => { told++; } }); go(SETTLE_MS + EVERY_MS * 3); assert.equal(told, 0, 'not after a few seconds'); go(EVERY_MS * 5); assert.equal(told, 1); });
  told = 0;
  page(() => dt, go => { new SlowGuard({ watching: () => true, slow: () => { told++; } }); go(SETTLE_MS + EVERY_MS * 4); dt = 16; go(EVERY_MS * 2); dt = 90; go(EVERY_MS * 4); assert.equal(told, 0, 'a smooth stretch between two dips starts the count afresh'); });
  dt = 16; page(() => dt, go => { new SlowGuard({ watching: () => true, slow: () => { told++; } }); go(LONG * 3); assert.equal(told, 0); });
  dt = 90; page(() => dt, (go, doc) => { doc.hidden = true; new SlowGuard({ watching: () => true, slow: () => { told++; } }); go(LONG); assert.equal(told, 0, 'hidden'); });
  page(() => dt, go => { new SlowGuard({ watching: () => false, slow: () => { told++; } }); go(LONG); assert.equal(told, 0, 'no glass on screen'); });
});

test('the page switches Waves off once, says so with a way back, and leaves Waves alone where the person put it back', () => {
  const main = fs.readFileSync('src/app/main.ts', 'utf8'), store = fs.readFileSync('src/app/store.ts', 'utf8');
  assert.match(main, /new SlowGuard\(\{\s*watching: \(\) => glass\.showing && !store\.state\.wavesKept/);
  assert.match(main, /store\.set\(\{ material: 'solid', wavesKept: true \}\);/);
  assert.match(store, /state\.wavesKept = saved\.wavesKept === true;/);
});
