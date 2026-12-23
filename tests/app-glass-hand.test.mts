import test from 'node:test';
import assert from 'node:assert/strict';
import { HAND_DEFAULTS, HAND_GLSL, HAND_MAX, HAND_STEP, HandRings, handGain, handReach, readHand } from '../src/app/glass/hand.ts';

test('the settings are read whatever was saved, and start as the miniature drew its rings', () => {
  for (const raw of [undefined, null, 'rings', { style: 'loud', strength: 'x', reach: NaN }]) assert.deepEqual(readHand(raw), HAND_DEFAULTS);
  assert.deepEqual(readHand({ style: 'off', strength: 140, reach: -3 }), { style: 'off', strength: 100, reach: 0 });
  assert.equal(handGain(50), 1); assert.equal(handReach(50), 1); assert.ok(handGain(0) > 0 && handGain(100) > handGain(0));
});

test('a pointer drops rings along its way, none at rest, and starts anew after it left', () => {
  const h = new HandRings();
  assert.equal(h.move(100, 10, 0), false, 'the first place is only where it starts');
  assert.equal(h.move(100 + HAND_STEP - 1, 10, 500), false); assert.equal(h.alive(500), false);
  assert.equal(h.move(140, 10, 600), true); assert.deepEqual(h.drawn(600).map(r => [r.x, r.y]), [[140, 10]]);
  h.lift(); assert.equal(h.move(900, 10, 700), false, 'no line from where it left');
  assert.equal(h.alive(5_000), false); assert.equal(h.drawn(5_000).length, 0, 'nothing is left to draw, so the page stops');
});

test('a fast hand never makes a ring vanish: each one fades out in its turn, at any reach', () => {
  for (const reach of [0, 50, 100]) {
    const h = new HandRings(); h.settings = { style: 'rings', strength: 50, reach };
    let last = new Map<string, number>();
    for (let t = 0, x = 0; t < 6_000; t += 8, x += 25) {
      h.move(x, 5, t);
      const now = new Map(h.drawn(t).map(r => [String(r.x), r.env]));
      assert.ok(now.size <= HAND_MAX);
      for (const [k, env] of last) if (!now.has(k)) assert.ok(env < 0.01, `a ring went out at ${env} (reach ${reach})`);
      last = now;
    }
  }
});

test('strength is height, reach is how far, a press is the strongest, and Off answers nothing', () => {
  const at = (set: Partial<typeof HAND_DEFAULTS>, press = true): HandRings => { const h = new HandRings(); h.settings = { ...HAND_DEFAULTS, ...set }; if (press) h.press(5, 5, 0); else { h.move(0, 5, 0); h.move(500, 5, 100); } return h; };
  assert.ok(at({ strength: 100 }).drawn(100)[0]!.env > at({}).drawn(100)[0]!.env);
  const far = (h: HandRings): number => { let r = 0; for (let t = 0; t < 8_000; t += 10) r = Math.max(r, h.drawn(t)[0]?.r ?? 0); return r; };
  assert.ok(far(at({ reach: 100 })) > 1.8 * far(at({}))); assert.ok(far(at({ reach: 0 })) < 0.6 * far(at({})));
  assert.ok(at({}).drawn(100)[0]!.env > at({}, false).drawn(200)[0]!.env);
  assert.equal(at({ style: 'off' }).alive(1), false);
  assert.ok(HAND_GLSL.includes(`hand[${HAND_MAX}]`));
});
