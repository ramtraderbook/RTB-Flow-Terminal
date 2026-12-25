import test from 'node:test';
import assert from 'node:assert/strict';
import { targetView, zoomTarget } from '../src/rtb/mode/footprint-mode.ts';
import { liveShare } from '../src/app/liq-split.ts';
import {
  footprintModeLiveFollow, resetFootprintModeLiveFollow, setFootprintModeHeat,
} from '../src/rtb/mode/footprint-mode-lod.ts';

const TF5 = 300_000, TF1 = 60_000, PAD_SHARE = 0.04;
const NOW = 1_700_000_000_000;

function entry(plotW: number, numberSize: 'medium' | 'large', tfMs: number, now = NOW): { view: { t0: number; t1: number }; liveMargin: number; span: number } {
  const z = zoomTarget({ plotW, tfMs, setting: 'auto', phonePortrait: false, dpr: 1, numberSize });
  const tv = targetView({ t0: now - z.spanMs, t1: now, p0: 100, p1: 120 }, true, now, z.spanMs, tfMs);
  return { view: { t0: tv.view.t0, t1: tv.view.t1 }, liveMargin: tv.liveMargin, span: z.spanMs };
}

test('J: live follow keeps the whole live candle slot inside the view for 45 minutes on narrow plots, Medium and Large, never accumulating margin', () => {
  setFootprintModeHeat(0.34);
  try {
    for (const plotW of [218, 270, 322]) for (const numberSize of ['medium', 'large'] as const) {
      const e = entry(plotW, numberSize, TF5);
      resetFootprintModeLiveFollow();
      const v = { ...e.view };
      const liveMargin = e.liveMargin;
      for (let t = NOW; t <= NOW + 45 * 60_000 + 1e-6; t += 250) {
        // What heat-pane's own follow edge does before our marked line runs.
        const upstream = t + liveMargin - v.t1;
        if (Math.abs(upstream) > 1e-9) { v.t0 += upstream; v.t1 += upstream; }
        footprintModeLiveFollow(v, t, TF5, false, liveMargin);
        const start = Math.floor(t / TF5) * TF5, end = start + TF5, pad = TF5 * PAD_SHARE;
        assert.ok(v.t0 <= start + 1e-6, `${plotW}/${numberSize} at ${(t - NOW) / 60_000}m: t0 ${v.t0} passes candle start ${start}`);
        assert.ok(v.t1 >= end - 1e-6, `${plotW}/${numberSize} at ${(t - NOW) / 60_000}m: t1 ${v.t1} cuts candle end ${end}`);
        assert.ok(Math.abs(v.t1 - (end + pad)) < 1e-6, `${plotW}/${numberSize} at ${(t - NOW) / 60_000}m: right edge fresh from the candle slot (${v.t1} vs ${end + pad})`);
      }
    }
  } finally { setFootprintModeHeat(null); resetFootprintModeLiveFollow(); }
});

test('J: no action with a span under one candle plus its padding', () => {
  setFootprintModeHeat(0.34);
  try {
    for (const spanShare of [0.6, 0.99, 1.03]) {
      resetFootprintModeLiveFollow();
      const span = TF5 * spanShare;
      const v = { t0: NOW - span / 2, t1: NOW + span / 2 };
      const before = { ...v };
      footprintModeLiveFollow(v, NOW + 1_000, TF5, false);
      assert.deepEqual(v, before, `span ${spanShare} candles is left to the user's zoom`);
      // Even past a candle change the under-one-candle view is never moved by our helper.
      footprintModeLiveFollow(v, NOW + TF5 + 500, TF5, false);
      assert.deepEqual(v, before, `span ${spanShare} candles stays untouched at the next candle`);
    }
  } finally { setFootprintModeHeat(null); resetFootprintModeLiveFollow(); }
});

test('J: a manual pan suppresses our follow until a recentre, and recentring resets it', () => {
  setFootprintModeHeat(0.34);
  try {
    const e = entry(322, 'medium', TF5);
    resetFootprintModeLiveFollow();
    const v = { ...e.view };
    footprintModeLiveFollow(v, NOW, TF5, false, e.liveMargin);
    const panned = { t0: v.t0 + 8_000, t1: v.t1 + 8_000 }, ownMargin = panned.t1 - (NOW + 250);
    Object.assign(v, panned);
    footprintModeLiveFollow(v, NOW + 250, TF5, false, ownMargin);
    assert.deepEqual(v, panned, 'a small manual pan is never snapped back');
    footprintModeLiveFollow(v, NOW + TF5, TF5, false, ownMargin);
    assert.deepEqual(v, panned, 'still suppressed at the next candle until recentred');
    // A recentre clears the suppression and restores the fresh right edge.
    resetFootprintModeLiveFollow();
    footprintModeLiveFollow(v, NOW + TF5, TF5, false, ownMargin);
    const end = (Math.floor((NOW + TF5) / TF5) + 1) * TF5;
    assert.ok(Math.abs(v.t1 - (end + TF5 * PAD_SHARE)) < 1e-6, 'recentring restores the fresh right edge');
    // Even a margin change with the time view unchanged also suppresses until recentre.
    resetFootprintModeLiveFollow();
    footprintModeLiveFollow(v, NOW + TF5, TF5, false, e.liveMargin);
    const held = { ...v };
    footprintModeLiveFollow(held, NOW + TF5 + 250, TF5, false, e.liveMargin + 5_000);
    assert.deepEqual(held, v, 'a changed live margin suppresses follow without moving the view');
  } finally { setFootprintModeHeat(null); resetFootprintModeLiveFollow(); }
});

test('J: a manual zoom suppresses our follow until a recentre, keeping the user\'s zoom span', () => {
  setFootprintModeHeat(0.34);
  try {
    const e = entry(322, 'medium', TF5);
    resetFootprintModeLiveFollow();
    const v = { ...e.view };
    footprintModeLiveFollow(v, NOW, TF5, false, e.liveMargin);
    const mid = (v.t0 + v.t1) / 2, zoomedSpan = (v.t1 - v.t0) * 1.8;
    const zoomed = { t0: mid - zoomedSpan / 2, t1: mid + zoomedSpan / 2 };
    Object.assign(v, zoomed);
    footprintModeLiveFollow(v, NOW + 250, TF5, false, e.liveMargin);
    assert.deepEqual(v, zoomed, 'manual zoom is not snapped back');
    footprintModeLiveFollow(v, NOW + TF5, TF5, false, e.liveMargin);
    assert.deepEqual(v, zoomed, 'manual zoom stays until recentred');
    resetFootprintModeLiveFollow();
    footprintModeLiveFollow(v, NOW + TF5, TF5, false, e.liveMargin);
    const end = (Math.floor((NOW + TF5) / TF5) + 1) * TF5;
    assert.ok(Math.abs(v.t1 - (end + TF5 * PAD_SHARE)) < 1e-6, 'recentre sets the right edge fresh at the user\'s zoom');
    assert.ok(Math.abs((v.t1 - v.t0) - zoomedSpan) < 1e-3, 'zoomed span is preserved');
  } finally { setFootprintModeHeat(null); resetFootprintModeLiveFollow(); }
});

test('J: no action in replay, including replay placeAt-like following', () => {
  setFootprintModeHeat(0.34);
  try {
    const e = entry(322, 'medium', TF5);
    resetFootprintModeLiveFollow();
    const v = { ...e.view };
    const before = { ...v };
    for (let t = NOW; t <= NOW + 15 * 60_000; t += 250) footprintModeLiveFollow(v, t, TF5, true);
    assert.deepEqual(v, before, 'replay never shifts the view');
    // After replay a fresh call without the replay flag works normally.
    footprintModeLiveFollow(v, NOW + 15 * 60_000, TF5, false, e.liveMargin);
    const end = (Math.floor((NOW + 15 * 60_000) / TF5) + 1) * TF5;
    assert.ok(Math.abs(v.t1 - (end + TF5 * PAD_SHARE)) < 1e-6);
  } finally { setFootprintModeHeat(null); resetFootprintModeLiveFollow(); }
});

test('J: a 1m chart keeps the whole live candle slot across a candle change', () => {
  setFootprintModeHeat(0.34);
  try {
    const e = entry(270, 'medium', TF1, NOW);
    resetFootprintModeLiveFollow();
    const v = { ...e.view };
    const liveMargin = e.liveMargin;
    const startBefore = Math.floor(NOW / TF1) * TF1;
    let crossed = false;
    for (let t = NOW; t <= NOW + 5 * TF1; t += 250) {
      const upstream = t + liveMargin - v.t1;
      if (Math.abs(upstream) > 1e-9) { v.t0 += upstream; v.t1 += upstream; }
      footprintModeLiveFollow(v, t, TF1, false, liveMargin);
      const start = Math.floor(t / TF1) * TF1, end = start + TF1;
      assert.ok(v.t0 <= start + 1e-6 && v.t1 >= end - 1e-6, `1m at ${t}: slot ${start}..${end} inside ${v.t0}..${v.t1}`);
      assert.ok(Math.abs(v.t1 - (end + TF1 * PAD_SHARE)) < 1e-6);
      if (start > startBefore) crossed = true;
    }
    assert.ok(crossed, 'the loop crosses at least one 1m candle change');
  } finally { setFootprintModeHeat(null); resetFootprintModeLiveFollow(); }
});

test('R: vertical pan wobble, price drag/wheel and drawing drag rewrite the margin without a time pan; follow continues and candles stay whole', () => {
  setFootprintModeHeat(0.34);
  try {
    for (const plotW of [218, 322]) {
      const tf = TF5, now0 = Math.floor(NOW / tf) * tf + tf * 0.4;
      const e = entry(plotW, 'medium', tf, now0);
      for (const kind of ['vertical 1px', 'vertical 2px', 'price-scale drag', 'price wheel', 'drawing drag'] as const) {
        const v = { ...e.view };
        resetFootprintModeLiveFollow();
        footprintModeLiveFollow(v, now0, tf, false, e.liveMargin, plotW, 1);
        const pxMs = e.span / plotW, wobble = kind === 'vertical 1px' ? pxMs : kind === 'vertical 2px' ? 2 * pxMs : 0;
        const releaseNow = now0 + 500;
        v.t0 += wobble; v.t1 += wobble;
        const newMargin = v.t1 - releaseNow;
        footprintModeLiveFollow(v, releaseNow, tf, false, newMargin, plotW, 1);
        const end0 = (Math.floor(releaseNow / tf) + 1) * tf;
        assert.ok(Math.abs(v.t1 - (end0 + tf * 0.04)) < 1e-3, `${plotW} ${kind}: accepted the rewritten margin and restored the fresh edge (t1 ${v.t1} vs ${end0 + tf * 0.04})`);
        for (let t = releaseNow + 250; t <= releaseNow + 2 * tf; t += 250) {
          const up = t + newMargin - v.t1; v.t0 += up; v.t1 += up;
          footprintModeLiveFollow(v, t, tf, false, newMargin, plotW, 1);
          const cStart = Math.floor(t / tf) * tf, cEnd = cStart + tf;
          assert.ok(v.t0 <= cStart + 1e-6 && v.t1 >= cEnd - 1e-6, `${plotW} ${kind}: live candle whole at ${t}`);
        }
      }
    }
  } finally { setFootprintModeHeat(null); resetFootprintModeLiveFollow(); }
});

test('R: adding liquidation lanes inside the mode changes the margin/gutter but keeps following without a jump', () => {
  setFootprintModeHeat(0.34);
  try {
    for (const plotW of [218, 322]) {
      const tf = TF5, now0 = Math.floor(NOW / tf) * tf + tf * 0.9;
      const e = entry(plotW, 'medium', tf, now0), v = { ...e.view };
      resetFootprintModeLiveFollow();
      footprintModeLiveFollow(v, now0, tf, false, e.liveMargin, plotW, 1);
      const t = now0 + 500, share = Math.max(0.08, Math.min(0.25, 2 * 44 / plotW)), newMargin = Math.max(e.liveMargin, e.span * share);
      assert.ok(newMargin > e.liveMargin + 1, 'lane share is bigger than the early candle margin');
      const up = t + newMargin - v.t1; v.t0 += up; v.t1 += up;
      footprintModeLiveFollow(v, t, tf, false, newMargin, plotW, 2);
      const end0 = (Math.floor(t / tf) + 1) * tf;
      assert.ok(Math.abs(v.t1 - (end0 + tf * 0.04)) < 1e-3, `${plotW}: lanes added, follow stays and no jump`);
      for (let at = t + 250; at <= t + 2 * tf; at += 250) {
        const step = at + newMargin - v.t1; v.t0 += step; v.t1 += step;
        footprintModeLiveFollow(v, at, tf, false, newMargin, plotW, 2);
        const cStart = Math.floor(at / tf) * tf, cEnd = cStart + tf;
        assert.ok(v.t0 <= cStart + 1e-6 && v.t1 >= cEnd - 1e-6, `${plotW}: lanes added, candle whole at ${at}`);
      }
    }
  } finally { setFootprintModeHeat(null); resetFootprintModeLiveFollow(); }
});

test('R: entering mode from history and dragging the live edge back does not snap on the first release', () => {
  setFootprintModeHeat(0.34);
  try {
    const tf = TF5, e = entry(322, 'medium', tf, NOW), releaseNow = NOW + 1_000;
    resetFootprintModeLiveFollow(false);
    const v = { t0: NOW - 10 * tf, t1: NOW - 10 * tf + e.span };
    const ownMargin = v.t1 - releaseNow, before = { ...v };
    footprintModeLiveFollow(v, releaseNow, tf, false, ownMargin, 322, 1);
    assert.deepEqual(v, before, 'no snap on first release from history');
    const t2 = releaseNow + 250, up = t2 + ownMargin - v.t1; v.t0 += up; v.t1 += up;
    const afterUpstream = { ...v };
    footprintModeLiveFollow(v, t2, tf, false, ownMargin, 322, 1);
    assert.deepEqual(v, afterUpstream, 'first manual follow stays with the person\'s margin, not the mode edge');
  } finally { setFootprintModeHeat(null); resetFootprintModeLiveFollow(); }
});

test('R: a 20 px time pan and a pinch are still respected', () => {
  setFootprintModeHeat(0.34);
  try {
    const tf = TF5, now0 = Math.floor(NOW / tf) * tf + tf * 0.4;
    for (const plotW of [218, 322]) {
      const e = entry(plotW, 'medium', tf, now0);
      // 20 px time pan.
      resetFootprintModeLiveFollow();
      const panned = { ...e.view };
      footprintModeLiveFollow(panned, now0, tf, false, e.liveMargin, plotW, 1);
      const panMs = 20 * e.span / plotW, panAt = now0 + 500;
      panned.t0 -= panMs; panned.t1 -= panMs;
      const panMargin = panned.t1 - panAt, held = { ...panned };
      footprintModeLiveFollow(panned, panAt, tf, false, panMargin, plotW, 1);
      assert.deepEqual(panned, held, `${plotW}: 20 px time pan respected`);
      const next = panAt + tf;
      const up = next + panMargin - panned.t1; panned.t0 += up; panned.t1 += up;
      const before = { ...panned };
      footprintModeLiveFollow(panned, next, tf, false, panMargin, plotW, 1);
      assert.deepEqual(panned, before, `${plotW}: pan stays respected on the next candle`);
      // Pinch zoom (span changes) is respected.
      resetFootprintModeLiveFollow();
      const pinched = { ...e.view };
      footprintModeLiveFollow(pinched, now0, tf, false, e.liveMargin, plotW, 1);
      const mid = (pinched.t0 + pinched.t1) / 2, newSpan = e.span * 0.8;
      pinched.t0 = mid - newSpan / 2; pinched.t1 = mid + newSpan / 2;
      const pinchMargin = pinched.t1 - (now0 + 500), pinchHeld = { ...pinched };
      footprintModeLiveFollow(pinched, now0 + 500, tf, false, pinchMargin, plotW, 1);
      assert.deepEqual(pinched, pinchHeld, `${plotW}: pinch zoom respected`);
    }
  } finally { setFootprintModeHeat(null); resetFootprintModeLiveFollow(); }
});

test('S: a plot-width change alone never masks a real 20 px time pan; only a lane-count change is layout', () => {
  setFootprintModeHeat(0.34);
  try {
    const tf = TF5, plotW = 322, now0 = Math.floor(NOW / tf) * tf + tf * 0.4;
    const e = entry(plotW, 'medium', tf, now0), v = { ...e.view };
    resetFootprintModeLiveFollow();
    footprintModeLiveFollow(v, now0, tf, false, e.liveMargin, plotW, 1);
    const panMs = 20 * e.span / plotW, panAt = now0 + 500;
    v.t0 -= panMs; v.t1 -= panMs;
    const panMargin = v.t1 - panAt, held = { ...v };
    footprintModeLiveFollow(v, panAt, tf, false, panMargin, plotW + 120, 1);
    assert.deepEqual(v, held, 'a width change before the next frame does not snap a 20 px pan back');
    const next = panAt + 250, up = next + panMargin - v.t1; v.t0 += up; v.t1 += up;
    const before = { ...v };
    footprintModeLiveFollow(v, next, tf, false, panMargin, plotW + 120, 1);
    assert.deepEqual(v, before, 'manual stays after the width change');
    // A lane count change is still the layout signal and follows.
    const w = { ...e.view };
    resetFootprintModeLiveFollow();
    footprintModeLiveFollow(w, now0, tf, false, e.liveMargin, plotW, 1);
    const laneNow = now0 + 500, newMargin = Math.max(e.liveMargin, e.span * 0.25), wUp = laneNow + newMargin - w.t1;
    w.t0 += wUp; w.t1 += wUp;
    footprintModeLiveFollow(w, laneNow, tf, false, newMargin, plotW, 2);
    const end0 = (Math.floor(laneNow / tf) + 1) * tf;
    assert.ok(Math.abs(w.t1 - (end0 + tf * 0.04)) < 1e-3, 'lanes added still follows');
  } finally { setFootprintModeHeat(null); resetFootprintModeLiveFollow(); }
});


test('N: the mode live follow keeps the upstream liveShare room for lanes on a phone, never cutting it', () => {
  setFootprintModeHeat(0.34);
  try {
    const tf = TF5, plotW = 322, start = Math.floor(NOW / tf) * tf, now0 = start + tf * 0.98;
    const share = liveShare(3, plotW, true);
    const z = zoomTarget({ plotW, tfMs: tf, setting: 3, phonePortrait: true, dpr: 2, numberSize: 'medium', signals: true });
    assert.ok(z.spanMs > tf * 1.5, 'a multi-candle Auto/fixed span');
    const tv = targetView({ t0: now0 - z.spanMs, t1: now0, p0: 100, p1: 120 }, true, now0, z.spanMs, tf, share);
    assert.ok(tv.liveMargin >= z.spanMs * share - 1e-6, 'entering keeps the lane share');
    resetFootprintModeLiveFollow();
    const v = { ...tv.view }, liveMargin = tv.liveMargin;
    for (let t = now0; t <= now0 + 2 * tf; t += 250) {
      const up = t + liveMargin - v.t1; if (Math.abs(up) > 1e-9) { v.t0 += up; v.t1 += up; }
      footprintModeLiveFollow(v, t, tf, false, liveMargin, plotW, 3, share);
      const end = (Math.floor(t / tf) + 1) * tf, want = Math.max(end + tf * PAD_SHARE, t + z.spanMs * share);
      assert.ok(Math.abs(v.t1 - want) < 1e-3, `at ${(t - now0) / 1000}s: right edge ${v.t1} keeps candle slot and lane room (${want})`);
      assert.ok(v.t0 <= Math.floor(t / tf) * tf + 1e-6, 'candle start stays in view');
      assert.ok(v.t1 >= t + z.spanMs * share - 1e-6, 'lane room never shrinks to the candle pad');
    }
    // Synthetic new lanes (share grows): a lane-count layout change is adopted, keeping follow.
    resetFootprintModeLiveFollow();
    const w = { ...tv.view };
    footprintModeLiveFollow(w, now0, tf, false, liveMargin, plotW, 3, share);
    const t2 = now0 + 250, share2 = liveShare(4, plotW, true), margin2 = Math.max(liveMargin, z.spanMs * share2);
    const up2 = t2 + margin2 - w.t1; w.t0 += up2; w.t1 += up2; const held2 = { ...w };
    footprintModeLiveFollow(w, t2, tf, false, margin2, plotW, 4, share2);
    assert.ok(w.t1 >= t2 + z.spanMs * share2 - 1e-3, 'the new lanes room is kept');
    assert.ok(w.t1 >= held2.t1 - 1e-6, 'and never jumps back');
  } finally { setFootprintModeHeat(null); resetFootprintModeLiveFollow(); }
});
