import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { liqNote } from '../src/app/liq-words.ts';
import { LIVE_ATTRIBUTION } from '../src/app/liq-url.ts';
import type { LiqView } from '../src/app/liq-view.ts';

const AT = Date.UTC(2026, 10, 29, 23, 25);
const ALL: LiqView = { liq: true, stops: true, takes: true, group: 'all' };
const source = (o: { live?: boolean; takes?: 'ready' | 'unavailable' | 'missing' | 'loading'; old?: boolean; absent?: boolean } = {}) => ({
  view: ALL, takesState: o.takes ?? 'ready', asOfs: () => ({ liq: AT, orders: o.old ? AT - 3 * 3_600_000 : AT }), ordersOld: () => !!o.old,
  ordersAbsent: () => !!o.absent, attribution: () => o.live === false ? 'Powered by HyperTracker' : LIVE_ATTRIBUTION,
}) as unknown as Parameters<typeof liqNote>[0];

test('the Liq tab\'s foot (short note): the venue, the time and whose data, in no language\'s words; the map\'s note stays whole (Karl, 2026-11-29)', () => {
  const full = liqNote(source(), ALL, AT), short = liqNote(source(), ALL, AT, undefined, true);
  assert.match(short, /^Hyperliquid · [^·]+ · Powered by MarketLens and HyperTracker$/, short);
  assert.ok(full.includes('liquidations and stops') && full.includes('with take profits'), full);
  assert.ok(short.length < full.length - 30, 'about a row shorter');
  assert.match(liqNote(source({ live: false }), ALL, AT, undefined, true), /^Hyperliquid · [^·]+ · Powered by HyperTracker$/, 'a HyperTracker file credits HyperTracker');
});

test('the short note keeps every warning: take profits not read, orders hours old, orders absent', () => {
  assert.ok(liqNote(source({ takes: 'unavailable' }), ALL, AT, undefined, true).endsWith('take profits could not be read'));
  assert.ok(liqNote(source({ takes: 'loading' }), ALL, AT, undefined, true).endsWith('take profits are loading'));
  assert.ok(liqNote(source({ old: true }), ALL, AT, undefined, true).includes('stops and take profits as of'));
  const liqOnly: LiqView = { ...ALL, stops: false };
  assert.ok(liqNote(source({ old: true }), liqOnly, AT, undefined, true).includes('take profits as of'));
  assert.notEqual(liqNote(source({ absent: true }), ALL, AT, undefined, true), liqNote(source(), ALL, AT, undefined, true));
});

test('the foot steps down a size at a time while its words take two lines, measured by its text\'s lines; never cut', () => {
  const pane = fs.readFileSync('src/app/panes/liq-pane.ts', 'utf8');
  const css = fs.readFileSync('src/app/mobile.css', 'utf8');
  assert.match(pane, /const FOOT_STEPS = \['smaller', 'smallest'\] as const;/);
  assert.match(pane, /for \(const step of FOOT_STEPS\) \{ if \(lines\(\) <= 1\) return; foot\.classList\.toggle\(step, true\); \}/);
  assert.match(pane, /range\.selectNodeContents\(foot\);/);
  assert.match(pane, /if \(lines\(\) > 1\) \{\s*foot\.classList\.toggle\('wrap', true\);\s*if \(this\.#body\.clientHeight < MIN_PAINT\) foot\.classList\.toggle\('wrap', false\);/, 'even the smallest on two lines: it wraps, unless the ladder would be too short to draw');
  assert.match(pane, /if \(!this\.#shown \|\| W < MIN_PAINT \|\| H < MIN_PAINT\) return;/, 'the same least height the paint asks for');
  assert.match(css, /main\[data-tab="liq"\]:not\(\[data-tab="map"\]\) \.liq-foot\.wrap \{ -webkit-line-clamp: 2; \}/, 'held sideways too');
  assert.equal(pane.match(/this\.#fitFoot\(\);/g)?.length, 3, 'after both feet are written, and at a new size');
  assert.match(pane, /const short = !this\.#full, said = note \? liqNote\(note\.src, note\.view, levels\.asOf, undefined, short\)/, 'short under the buttons; over the whole screen they are put away and it says what they would');
  assert.match(css, /\.liq-foot\.smaller \{ font-size: 10px; \}/);
  assert.match(css, /\.liq-foot\.smallest \{ font-size: 9px; \}/);
  assert.match(css, /\.liq-foot \{[^}]*font-size: 10\.5px;[^}]*-webkit-line-clamp: 2;/);
});
