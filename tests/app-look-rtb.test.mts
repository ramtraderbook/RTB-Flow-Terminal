import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { initialState } from '../src/app/store.ts';
import { PALETTES, THEME_ORDER } from '../src/app/theme.ts';
import { DEFAULT_LOOK, LookSession, RTB_LEGACY_LOOK, designMeta, readLook, resolveLook } from '../src/app/look.ts';
import { Store } from '../src/app/store.ts';

const RTB_LOOK = { design: 'baseline', led: 'auto', ledGlow: 'auto', focus: 'auto', cap: 'auto', finish: 'auto', fps: 'segment', backlight: 'off' } as const;

test('RTB profiles without a saved look keep their pre-Design-Studio appearance; explicit look choices still apply', () => {
  const real = (globalThis as { window?: unknown }).window;
  const load = (saved: Record<string, unknown> | null) => {
    (globalThis as { window?: unknown }).window = { innerWidth: 1600, localStorage: { getItem: () => saved ? JSON.stringify(saved) : null, setItem: () => {} } };
    return initialState(false, false);
  };
  try {
    for (const saved of [
      null,
      { theme: 'daylight', themePicked: true, defaultsRev: 11, material: 'solid' },
      { theme: 'classic', themePicked: true, defaultsRev: 11, material: 'solid' },
    ]) {
      const state = load(saved);
      assert.deepEqual(state.look, RTB_LOOK, 'absent look key preserves the legacy look');
      for (const id of THEME_ORDER) assert.equal(resolveLook(PALETTES[id]!, state.look).frame, PALETTES[id]!.frame, `${id}: frame unchanged`);
    }
    const classic = load({ theme: 'classic', themePicked: true, defaultsRev: 11 });
    assert.equal(resolveLook(PALETTES.classic!, classic.look).frame, 'bevel', 'Classic 95 stays bevelled');
    const chosen = load({
      theme: 'daylight', themePicked: true, defaultsRev: 11,
      look: { design: 'machined', led: 'badge', ledGlow: 'on', focus: 'brackets', cap: 'gear', finish: 'bevel', fps: 'scope', backlight: 'amber' },
    });
    assert.deepEqual(chosen.look, { design: 'machined', led: 'badge', ledGlow: 'on', focus: 'brackets', cap: 'gear', finish: 'bevel', fps: 'scope', backlight: 'amber' });
    assert.equal(resolveLook(PALETTES.daylight!, chosen.look).frame, 'bevel', 'a saved Design Studio look still takes effect');
  } finally {
    if (real === undefined) delete (globalThis as { window?: unknown }).window; else (globalThis as { window?: unknown }).window = real;
  }
});

test('RTB saved looks with invalid or missing fields fall back to the RTB legacy look, keeping valid choices', () => {
  const real = (globalThis as { window?: unknown }).window;
  const load = (saved: Record<string, unknown>) => {
    (globalThis as { window?: unknown }).window = { innerWidth: 1600, localStorage: { getItem: () => JSON.stringify(saved), setItem: () => {} } };
    return initialState(false, false);
  };
  try {
    const base = { theme: 'daylight', themePicked: true, defaultsRev: 11, material: 'solid' };
    for (const [label, look, expected] of [
      ['look null', null, { ...RTB_LEGACY_LOOK }],
      ['look non-object', 'machined', { ...RTB_LEGACY_LOOK }],
      ['invalid fields', { design: 'bogus', led: 'neon', fps: 'fast' }, { ...RTB_LEGACY_LOOK }],
      ['missing fps keeps valid design', { design: 'avionics' }, { ...RTB_LEGACY_LOOK, design: 'avionics' }],
    ] as const) {
      const state = load({ ...base, look });
      assert.deepEqual(state.look, expected, `${label}: saved fallback is the RTB legacy look`);
    }
    const valid = { design: 'machined', led: 'badge', ledGlow: 'on', focus: 'brackets', cap: 'gear', finish: 'bevel', fps: 'stream', backlight: 'amber' } as const;
    assert.deepEqual(load({ ...base, look: valid }).look, valid, 'a valid saved look is kept exactly as saved');
    assert.deepEqual(readLook(null), { ...DEFAULT_LOOK }, 'readLook default fallback stays upstream DEFAULT_LOOK');
    assert.deepEqual(readLook({ design: 'avionics' }), { ...DEFAULT_LOOK, design: 'avionics' }, 'readLook fills missing fields from DEFAULT_LOOK');
    assert.deepEqual(readLook({ design: 'avionics' }, RTB_LEGACY_LOOK), { ...RTB_LEGACY_LOOK, design: 'avionics' }, 'an explicit RTB legacy fallback base works');

    // A Store patch is validated with the same RTB fallback.
    (globalThis as { window?: unknown }).window = { innerWidth: 1600, localStorage: { getItem: () => null, setItem: () => {} } };
    const store = new Store(initialState(false, false));
    store.set({ look: { design: 'avionics' } as never });
    assert.deepEqual(store.state.look, { ...RTB_LEGACY_LOOK, design: 'avionics' }, 'Store.set look patch fills missing fields from RTB_LEGACY_LOOK');
  } finally {
    if (real === undefined) delete (globalThis as { window?: unknown }).window; else (globalThis as { window?: unknown }).window = real;
  }
});

test('Design Studio Reset restores the RTB legacy look (Baseline + segmented FPS), not upstream Machined Cockpit', () => {
  const session = new LookSession({
    theme: 'amber',
    themePicked: true,
    look: { ...DEFAULT_LOOK, design: 'avionics', fps: 'scope' },
  });
  const reset = session.reset('nightfall');
  assert.equal(reset.theme, 'nightfall', 'theme reset still goes to the automatic default');
  assert.equal(reset.themePicked, false, 'reset clears an explicit theme pick');
  assert.deepEqual(reset.look, RTB_LEGACY_LOOK, 'Reset stages RTB Baseline with segmented FPS');
  assert.notDeepEqual(reset.look, DEFAULT_LOOK, 'Reset does not stage upstream Machined Cockpit');
});

test('Baseline design description names RTB Flow Terminal, never LiquidityMapperFast', () => {
  const note = designMeta('baseline').note();
  assert.match(note, /RTB Flow Terminal/);
  assert.ok(!note.includes('LiquidityMapperFast'), `Baseline note still names upstream product: ${note}`);
});

test('RTB PWA identity, top-bar mark, and local archive routes survive the integration', () => {
  const html = fs.readFileSync('src/app/index.html', 'utf8');
  assert.match(html, /<title>RTB Flow Terminal<\/title>/);
  assert.match(html, /href="\/icons\/rtb-favicon-32\.png"/);
  assert.match(html, /href="\/manifest\.webmanifest\?v=rtb2"/);
  assert.match(html, /apple-touch-icon" href="\/icons\/rtb-apple-touch-180\.png"/);
  assert.match(html, /name="application-name" content="RTB Flow Terminal"/);
  const manifest = JSON.parse(fs.readFileSync('src/app/public/manifest.webmanifest', 'utf8')) as { name?: string; icons?: { src?: string }[] };
  assert.equal(manifest.name, 'RTB Flow Terminal');
  assert.ok(manifest.icons?.some(icon => icon.src === './icons/rtb-icon-192.png'));
  const toolbar = fs.readFileSync('src/app/toolbar.ts', 'utf8');
  assert.match(toolbar, /tip: 'RTB Flow Terminal', ariaLabel: 'RTB Flow Terminal'/);
  assert.ok(!toolbar.includes("tip: 'LiquidityMapperFast'"), 'the top-bar mark keeps the RTB name');
  const preview = fs.readFileSync('src/app/look-preview.ts', 'utf8');
  assert.ok(preview.includes("textContent: 'RTB FLOW'"), 'the Studio preview keeps the RTB FLOW mark');
});
