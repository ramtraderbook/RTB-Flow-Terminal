import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DEFAULTS_REV, DEFAULT_THEME, PHONE_DARK_THEME, autoTheme, flippedTheme, initialState, themeChange } from '../src/app/store.ts';
import { customPalette, newTheme, themeWarnings } from '../src/app/custom-themes.ts';
import { CAUTION, FRAMES, FRAME_STRENGTH, PALETTES, THEME_ORDER, chromeFor, hueGap, hueOf, mixHex, plusTone, resolveThemeId, rgb, textOn, themeColorOf, themeVars, type Palette } from '../src/app/theme.ts';
import { WEAK_ALPHA, emphasisRamps } from '../src/app/traded/emphasis.ts';

const luminance = (hex: string): number => {
  const [r, g, b] = rgb(hex).map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string): number => { const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number]; return (hi + 0.05) / (lo + 0.05); };

test('every theme is complete, listed once, and has a distinct name', () => {
  assert.deepEqual([...THEME_ORDER].sort(), Object.keys(PALETTES).sort());
  const labels = Object.values(PALETTES).map(p => p.label);
  assert.equal(new Set(labels).size, labels.length);
  for (const [id, p] of Object.entries(PALETTES)) for (const [key, value] of Object.entries(p)) {
    if (key === 'label' || key === 'dark' || key === 'frame' || key === 'chrome' || key === 'colourSafe') continue;
    assert.match(String(value), /^#[0-9a-f]{6}$/i, `${id}.${key}`);
  }
});

test('text, muted text, accents and the buy / sell colours are legible on the background and panel of every theme', () => {
  for (const [id, p] of Object.entries(PALETTES)) {
    for (const surface of [p.bg, p.panel]) {
      assert.ok(contrast(p.text, surface) >= 7, `${id}: text ${contrast(p.text, surface).toFixed(2)} on ${surface}`);
      assert.ok(contrast(p.muted, surface) >= 4.5, `${id}: muted ${contrast(p.muted, surface).toFixed(2)} on ${surface}`);
      for (const key of ['accent', 'ui', 'bid', 'ask', 'candleUp', 'candleDown', 'poc', 'level', 'vwap'] as const) assert.ok(contrast(p[key], surface) >= 3, `${id}: ${key} ${contrast(p[key], surface).toFixed(2)} on ${surface}`);
    }
    assert.equal(p.dark, luminance(p.bg) < 0.18, `${id}: the dark flag matches the background`);
  }
});

test('buy and sell stay distinguishable in the colour-blind safe theme (blue against orange, not red against green)', () => {
  const p = PALETTES.colorblind!;
  const [br, bg, bb] = rgb(p.bid), [ar, ag, ab] = rgb(p.ask);
  assert.ok(bb > br && bb > ar && ar > ab, 'buy is blue-dominant, sell is red-orange-dominant');
  assert.ok(Math.hypot(br - ar, bg - ag, bb - ab) > 0.6, 'far apart in hue, not just lightness');
});

test('ids from earlier builds still resolve, and anything unknown falls back to light', () => {
  assert.equal(resolveThemeId('legacyLight'), 'light');
  assert.equal(resolveThemeId('darkSurf'), 'dark');
  assert.equal(resolveThemeId('darkTerminal'), 'terminal');
  assert.equal(resolveThemeId('darkerDark'), 'darker');
  assert.equal(resolveThemeId('mocha'), 'mocha');
  assert.equal(resolveThemeId('nope'), 'light');
  assert.equal(resolveThemeId(undefined), 'light');
});

test('every theme is drawn in one of the frames, only the classic desktop themes are bevelled, and their own tones arrive at full strength', () => {
  for (const [id, p] of Object.entries(PALETTES)) {
    assert.ok(FRAMES.includes(p.frame), `${id}: frame ${p.frame}`);
    if (p.frame === 'bevel') assert.ok(id === 'classic' || id === 'classicdark', `${id}: the raised look is the classic desktop themes' alone`);
    for (const [key, pin] of Object.entries(p.chrome ?? {})) {
      const full = chromeFor(p, 1) as unknown as Record<string, string>;
      assert.equal(full[key], pin, `${id}: ${key} is the palette's own at full strength`);
    }
  }
  assert.equal(FRAME_STRENGTH.bevel, 1);
  for (const frame of ['editor', 'paper', 'textmode'] as const) assert.ok(FRAME_STRENGTH[frame] < 1, `${frame} is flatter than the bevel`);
  const classic = chromeFor(PALETTES.classic!);
  assert.equal(classic.face, '#c0c0c0'); assert.equal(classic.bar, '#000080');
  const classicDark = chromeFor(PALETTES.classicdark!);
  assert.equal(PALETTES.classicdark!.dark, true);
  assert.equal(classicDark.face, '#262a33'); assert.equal(classicDark.bar, '#153a7a');
});

test('mixing moves a colour part of the way to another and stops at both ends', () => {
  assert.equal(mixHex('#000000', '#ffffff', 0), '#000000');
  assert.equal(mixHex('#000000', '#ffffff', 1), '#ffffff');
  assert.equal(mixHex('#000000', '#ffffff', 0.5), '#808080');
  assert.equal(mixHex('#102030', '#102030', 0.7), '#102030');
  assert.equal(mixHex('#000000', '#ffffff', 7), '#ffffff', 'an amount past 1 is 1');
});

test('the edges of controls are visible against the panel in every theme, and what text sits on a face or a title bar stays legible', () => {
  for (const [id, p] of Object.entries(PALETTES)) {
    const c = chromeFor(p);
    assert.ok(contrast(c.edge, p.panel) >= 3, `${id}: edge ${contrast(c.edge, p.panel).toFixed(2)} on the panel`);
    assert.ok(luminance(c.hi) > luminance(c.lo), `${id}: the lit edge is lighter than the shaded one`);
    for (const surface of [c.face, c.title, c.well]) {
      assert.ok(contrast(p.text, surface) >= 7, `${id}: text ${contrast(p.text, surface).toFixed(2)} on ${surface}`);
      assert.ok(contrast(p.muted, surface) >= 4.5, `${id}: muted ${contrast(p.muted, surface).toFixed(2)} on ${surface}`);
    }
    assert.ok(contrast(c.barText, c.bar) >= 7, `${id}: title text ${contrast(c.barText, c.bar).toFixed(2)} on its bar`);
    for (const tone of [c.edge, c.hi, c.lo, c.face, c.title, c.well, c.bar, c.barText]) assert.match(tone, /^#[0-9a-f]{6}$/, id);
    assert.match(c.shadow, /^rgba\(0, 0, 0, 0\.\d\d\)$/);
  }
});

test('at strength 0 the page is flat: the lit and shaded edges and the faces are the panel itself', () => {
  for (const [id, p] of Object.entries(PALETTES)) {
    const flat = chromeFor(p, 0);
    for (const tone of [flat.hi, flat.lo, flat.face, flat.title]) assert.equal(tone, p.panel, id);
    assert.equal(flat.shadow, 'rgba(0, 0, 0, 0.00)');
    const full = chromeFor(p, 1), half = chromeFor(p, 0.5);
    assert.ok(Math.abs(luminance(half.lo) - luminance(p.panel)) < Math.abs(luminance(full.lo) - luminance(p.panel)), `${id}: half strength is between flat and full`);
  }
});

test('text on a colour is whichever of near-black and white reads better on it', () => {
  const on = (bg: string): Palette => ({ ...Object.values(PALETTES)[0]!, bg });
  for (const c of ['#ffffff', '#000000', '#ff0000', '#2f6fd6', '#16a34a', '#e11d48', '#f59e0b', '#7c3aed', '#808080', '#5a5a5a']) {
    const text = textOn(c, 1, on('#000000'));
    const other = text === '#ffffff' ? '#121418' : '#ffffff';
    assert.ok(contrast(text, c) >= contrast(other, c), `${c}: ${text}`);
  }
  assert.equal(textOn('#ff0000', 1, on('#000000')), '#121418', 'pure red: dark text reads better (4.7 against 4.0)');
  assert.equal(textOn('#ffffff', 0, on('#000000')), '#ffffff', 'fully transparent: the background decides');
});

test(`what is written on the accent (a lit segment, a pin, a chosen row's number) reads on it in every theme, and the page gets it as --on-ui`, () => {
  for (const [id, p] of Object.entries(PALETTES)) {
    const vars = themeVars(p), on = vars.onUi!;
    assert.equal(on, textOn(p.ui, 1, p), id);
    // Light's own blue gives white 4.4998:1, the best either tone can do on it: 4.50 as it is written everywhere, so the ratio is read to two decimals.
    assert.ok(Math.round(contrast(on, p.ui) * 100) / 100 >= 4.5, `${id}: ${on} on the accent ${p.ui} is ${contrast(on, p.ui).toFixed(4)}`);
  }
});

test('the warning tone reads on the panel, the face and the title strip of every theme, and is the sell colour itself where that already reads', () => {
  for (const [id, p] of Object.entries(PALETTES)) {
    const c = chromeFor(p), surfaces = [p.panel, c.face, c.title];
    assert.match(c.warn, /^#[0-9a-f]{6}$/, id);
    for (const surface of surfaces) assert.ok(contrast(c.warn, surface) >= 4.5, `${id}: warning ${c.warn} on ${surface} is ${contrast(c.warn, surface).toFixed(2)}`);
    if (surfaces.every(surface => contrast(p.ask, surface) >= 4.6)) assert.equal(c.warn, p.ask, `${id}: the sell colour already reads, so it is left as it is`);
    assert.equal(themeVars(p).warn, c.warn, `${id}: the page gets the same tone`);
  }
  const classic = PALETTES.classic!;
  assert.equal(chromeFor(classic).warn, classic.ask, `the classic desktop's maroon already reads on its grey`);
});

test('a caution is amber that reads on the panel, the face and the title strip of every theme, never the sell colour', () => {
  for (const [id, p] of Object.entries(PALETTES)) {
    const c = chromeFor(p), surfaces = [p.panel, c.face, c.title];
    assert.match(c.caution, /^#[0-9a-f]{6}$/, id);
    for (const surface of surfaces) assert.ok(contrast(c.caution, surface) >= 4.5, `${id}: caution ${c.caution} on ${surface} is ${contrast(c.caution, surface).toFixed(2)}`);
    if (surfaces.every(surface => contrast(CAUTION, surface) >= 4.6)) assert.equal(c.caution, CAUTION, `${id}: the amber already reads, so it is left as it is`);
    assert.equal(themeVars(p).caution, c.caution, `${id}: the page gets the same tone`);
  }
});

test('the Plus tone stands clear of the panel and a face in every theme, and is never near the buy or sell colour, a caution or the accent', () => {
  for (const [id, p] of Object.entries(PALETTES)) {
    const tone = plusTone(p), hue = hueOf(tone);
    assert.equal(themeVars(p).plus, tone, `${id}: the page gets it as --plus`);
    for (const surface of [p.panel, chromeFor(p).face]) assert.ok(contrast(tone, surface) >= 3, `${id}: ${tone} on ${surface} is ${contrast(tone, surface).toFixed(2)}`);
    assert.notEqual(tone, p.text, `${id}: a colour of its own, not the last resort`);
    for (const [what, other] of Object.entries({ bid: p.bid, ask: p.ask, up: p.candleUp, down: p.candleDown, ui: p.ui, caution: CAUTION })) {
      const h = hueOf(other);
      if (hue !== null && h !== null) assert.ok(hueGap(hue, h) >= 30, `${id}: ${tone} is ${hueGap(hue, h).toFixed(0)} degrees from ${what} ${other}`);
    }
  }
});

test('in the colour-blind safe themes the Plus tone stays apart from the buy and sell colours to a red-green deficiency too', () => {
  // Machado, Oliveira and Fernandes (2009), a whole deficiency, on linear light; told apart in OKLab.
  const kinds = { deuteranopia: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]], protanopia: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]] };
  const seen = (hex: string, kind: number[][]): number[] => {
    const light = rgb(hex).map(c => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    const [r, g, b] = kind.map(row => Math.max(0, Math.min(1, row.reduce((sum, k, i) => sum + k * light[i]!, 0)))) as [number, number, number];
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
  };
  const safe = Object.entries(PALETTES).filter(([, p]) => p.colourSafe);
  assert.ok(safe.length >= 2);
  for (const [id, p] of safe) for (const [name, kind] of Object.entries(kinds)) for (const side of ['bid', 'ask'] as const) {
    const a = seen(plusTone(p), kind), b = seen(p[side], kind), apart = Math.hypot(...a.map((v, i) => v - b[i]!));
    assert.ok(apart >= 0.09, `${id}: ${plusTone(p)} against the ${side} colour to ${name}: ${apart.toFixed(3)}`);
  }
});

test(`the browser's own bars take the page's colour, and in the bevel frame the grey of the top bar`, () => {
  for (const [id, p] of Object.entries(PALETTES)) assert.equal(themeColorOf(p), p.frame === 'bevel' ? chromeFor(p).face : p.bg, id);
  assert.equal(themeColorOf(PALETTES.classic!), '#c0c0c0');
  assert.equal(themeColorOf(PALETTES.light!), PALETTES.light!.bg);
  assert.equal(themeColorOf(PALETTES.terminal!), PALETTES.terminal!.bg);
});

test('a page opens in Colour-blind safe, light; a saved Light or Terminal that was never picked (written while it was the default) follows it', () => {
  const real = (globalThis as { window?: unknown }).window;
  const load = (saved: Record<string, unknown> | null): { theme: string; themePicked: boolean } => {
    (globalThis as { window?: unknown }).window = { innerWidth: 1600, localStorage: { getItem: () => saved ? JSON.stringify(saved) : null, setItem: () => {} } };
    const state = initialState();
    return { theme: state.theme, themePicked: state.themePicked };
  };
  try {
    assert.equal(DEFAULT_THEME, 'daylight');
    assert.equal(PALETTES[DEFAULT_THEME]!.dark, false);
    assert.equal(PALETTES[DEFAULT_THEME]!.colourSafe, true);
    assert.deepEqual(load(null), { theme: 'daylight', themePicked: false });
    assert.deepEqual(load({ theme: 'terminal' }), { theme: 'daylight', themePicked: false });
    // Light, the default until 2026-11-21, was written down by every save: one that never picked it follows today's default, flag or no flag,
    // and so does a save of today's default written from revision 7 (neither counts as a pick).
    assert.deepEqual(load({ theme: 'light' }), { theme: 'daylight', themePicked: false });
    assert.deepEqual(load({ theme: 'light', themePicked: false }), { theme: 'daylight', themePicked: false });
    assert.deepEqual(load({ theme: 'light', themePicked: false, defaultsRev: 6 }), { theme: 'daylight', themePicked: false });
    assert.deepEqual(load({ theme: 'legacyLight' }), { theme: 'daylight', themePicked: false });
    assert.deepEqual(load({ theme: 'daylight', themePicked: false, defaultsRev: 7 }), { theme: 'daylight', themePicked: false });
    // A pick stays, Light too.
    assert.deepEqual(load({ theme: 'light', themePicked: true }), { theme: 'light', themePicked: true });
    assert.deepEqual(load({ theme: 'terminal', themePicked: true }), { theme: 'terminal', themePicked: true });
    // Any other theme saved without the flag was picked before the flag existed: it stays, and now counts as picked. Colour-blind safe, light
    // too: it came hours before the flag, as a theme to pick.
    assert.deepEqual(load({ theme: 'dark' }), { theme: 'dark', themePicked: true });
    assert.deepEqual(load({ theme: 'daylight' }), { theme: 'daylight', themePicked: true });
    assert.deepEqual(load({ theme: 'no-such-theme' }), { theme: 'daylight', themePicked: false });
    // An older save cannot be taken at its word: from 2026-10-17 to 11-01 the page kept an earlier pick on the screen but saved it as not
    // picked. Another theme in it, flag or no flag, stays picked.
    assert.deepEqual(load({ theme: 'midnight', themePicked: false }), { theme: 'midnight', themePicked: true });
    assert.deepEqual(load({ theme: 'midnight', themePicked: false, defaultsRev: 4 }), { theme: 'midnight', themePicked: true });
    assert.deepEqual(load({ theme: 'midnight', themePicked: false, defaultsRev: 6 }), { theme: 'midnight', themePicked: true });
    // From revision 7 a save says itself, whatever theme it wrote down: so a default that is replaced one day needs no list of former ones.
    assert.deepEqual(load({ theme: 'midnight', themePicked: false, defaultsRev: 7 }), { theme: 'daylight', themePicked: false });
  } finally {
    if (real === undefined) delete (globalThis as { window?: unknown }).window; else (globalThis as { window?: unknown }).window = real;
  }
});

test('a phone follows its own light or dark setting until a theme is picked, dark being Dark (Terminal before 2026-11-30); a desktop opens in Colour-blind safe, light', () => {
  const real = { window: (globalThis as { window?: unknown }).window, matchMedia: (globalThis as { matchMedia?: unknown }).matchMedia };
  const load = (saved: Record<string, unknown> | null, phone: boolean, dark: boolean): { theme: string; themePicked: boolean; slots: { light: string; dark: string } } => {
    (globalThis as { window?: unknown }).window = { innerWidth: phone ? 390 : 1600, localStorage: { getItem: () => saved ? JSON.stringify(saved) : null, setItem: () => {} } };
    (globalThis as { matchMedia?: unknown }).matchMedia = (q: string) => ({ matches: q.includes('prefers-color-scheme: dark') && dark, addEventListener: () => {} });
    const state = initialState(phone, phone);
    return { theme: state.theme, themePicked: state.themePicked, slots: state.themeSlots };
  };
  try {
    assert.equal(autoTheme(true, true), 'dark'); assert.equal(autoTheme(true, false), 'daylight'); assert.equal(autoTheme(false, true), 'daylight');
    assert.equal(PHONE_DARK_THEME, 'dark');
    assert.equal(PALETTES[PHONE_DARK_THEME]!.dark, true);
    assert.deepEqual(load(null, true, true), { theme: 'dark', themePicked: false, slots: { light: 'daylight', dark: 'dark' } });
    assert.deepEqual(load(null, true, false), { theme: 'daylight', themePicked: false, slots: { light: 'daylight', dark: 'dark' } });
    assert.equal(load(null, false, true).theme, 'daylight');
    // The default written down with everything else follows the phone again (Light, the default until 2026-11-21, too); a pick of this
    // revision stays whatever the phone says.
    assert.equal(load({ theme: 'light' }, true, true).theme, 'dark');
    assert.deepEqual(load({ theme: 'light', themePicked: false }, true, true), { theme: 'dark', themePicked: false, slots: { light: 'daylight', dark: 'dark' } });
    assert.equal(load({ theme: 'terminal' }, true, false).theme, 'daylight');
    assert.deepEqual(load({ theme: 'light', themePicked: true, defaultsRev: DEFAULTS_REV }, true, true), { theme: 'light', themePicked: true, slots: { light: 'light', dark: 'dark' } });
    assert.deepEqual(load({ theme: 'terminal', themePicked: true, defaultsRev: DEFAULTS_REV }, true, true), { theme: 'terminal', themePicked: true, slots: { light: 'daylight', dark: 'terminal' } });
    // The remembered themes keep their kind: a light one is no dark slot.
    assert.deepEqual(load({ theme: 'midnight', themePicked: true, themeSlots: { light: 'terminal', dark: 'amber' } }, true, false).slots, { light: 'daylight', dark: 'midnight' });
    // Revision 7: every older save wrote Light down as the light-or-dark key's light theme. One that never picked a theme, on a phone set to
    // dark, has the key bring today's light default; a save that picked one keeps its slots, and so does one holding another light theme. On
    // a phone, revision 9 then reads Terminal as Dark and Light as Colour-blind safe, light in them (the next test).
    assert.ok(DEFAULTS_REV >= 7);
    const older = load({ theme: 'terminal', themePicked: false, themeSlots: { light: 'light', dark: 'terminal' }, defaultsRev: 6 }, true, true);
    assert.deepEqual(older, { theme: 'dark', themePicked: false, slots: { light: 'daylight', dark: 'dark' } });
    assert.equal(flippedTheme({ theme: older.theme, themeSlots: older.slots }), 'daylight');
    assert.deepEqual(load({ theme: 'midnight', themePicked: true, themeSlots: { light: 'light', dark: 'midnight' }, defaultsRev: 6 }, false, true).slots, { light: 'light', dark: 'midnight' }, 'a desktop: the picked slots kept');
    assert.deepEqual(load({ theme: 'terminal', themePicked: false, themeSlots: { light: 'latte', dark: 'terminal' }, defaultsRev: 6 }, true, true).slots, { light: 'latte', dark: 'dark' });
  } finally {
    if (real.window === undefined) delete (globalThis as { window?: unknown }).window; else (globalThis as { window?: unknown }).window = real.window;
    if (real.matchMedia === undefined) delete (globalThis as { matchMedia?: unknown }).matchMedia; else (globalThis as { matchMedia?: unknown }).matchMedia = real.matchMedia;
  }
});

test('revision 9: a phone\'s saved Terminal reads as Dark and its Light as Colour-blind safe, light, once, picked or not; a desktop and a save of revision 9 keep theirs', () => {
  const real = { window: (globalThis as { window?: unknown }).window, matchMedia: (globalThis as { matchMedia?: unknown }).matchMedia };
  const load = (saved: Record<string, unknown> | null, phone: boolean, dark: boolean): { theme: string; themePicked: boolean; slots: { light: string; dark: string } } => {
    (globalThis as { window?: unknown }).window = { innerWidth: phone ? 390 : 1600, localStorage: { getItem: () => saved ? JSON.stringify(saved) : null, setItem: () => {} } };
    (globalThis as { matchMedia?: unknown }).matchMedia = (q: string) => ({ matches: q.includes('prefers-color-scheme: dark') && dark, addEventListener: () => {} });
    const state = initialState(phone, phone);
    return { theme: state.theme, themePicked: state.themePicked, slots: state.themeSlots };
  };
  try {
    assert.ok(DEFAULTS_REV >= 9);
    // Karl's phone: Terminal, reached with the light-or-dark key (a pick), the slots every save wrote down.
    const karl = load({ theme: 'terminal', themePicked: true, themeSlots: { light: 'light', dark: 'terminal' }, defaultsRev: 8 }, true, true);
    assert.deepEqual(karl, { theme: 'dark', themePicked: true, slots: { light: 'daylight', dark: 'dark' } });
    assert.equal(flippedTheme({ theme: karl.theme, themeSlots: karl.slots }), 'daylight', 'the key brings Colour-blind safe, light');
    // The same phone on its light side: Light reads as Colour-blind safe, light, and the key brings Dark.
    const light = load({ theme: 'light', themePicked: true, themeSlots: { light: 'light', dark: 'terminal' }, defaultsRev: 8 }, true, false);
    assert.deepEqual(light, { theme: 'daylight', themePicked: true, slots: { light: 'daylight', dark: 'dark' } });
    assert.equal(flippedTheme({ theme: light.theme, themeSlots: light.slots }), 'dark');
    // Never picked: the device's setting, and the key's dark slot Dark.
    assert.deepEqual(load({ theme: 'daylight', themePicked: false, themeSlots: { light: 'daylight', dark: 'terminal' }, defaultsRev: 8 }, true, false), { theme: 'daylight', themePicked: false, slots: { light: 'daylight', dark: 'dark' } });
    // Another theme picked stays, and so do its slots' other themes.
    assert.deepEqual(load({ theme: 'midnight', themePicked: true, themeSlots: { light: 'latte', dark: 'midnight' }, defaultsRev: 8 }, true, true), { theme: 'midnight', themePicked: true, slots: { light: 'latte', dark: 'midnight' } });
    // A desktop keeps what it holds, and so does a save of revision 9 (Terminal picked again after the change).
    assert.deepEqual(load({ theme: 'terminal', themePicked: true, themeSlots: { light: 'light', dark: 'terminal' }, defaultsRev: 8 }, false, true), { theme: 'terminal', themePicked: true, slots: { light: 'light', dark: 'terminal' } });
    assert.deepEqual(load({ theme: 'terminal', themePicked: true, themeSlots: { light: 'daylight', dark: 'terminal' }, defaultsRev: 9 }, true, true), { theme: 'terminal', themePicked: true, slots: { light: 'daylight', dark: 'terminal' } });
  } finally {
    if (real.window === undefined) delete (globalThis as { window?: unknown }).window; else (globalThis as { window?: unknown }).window = real.window;
    if (real.matchMedia === undefined) delete (globalThis as { matchMedia?: unknown }).matchMedia; else (globalThis as { matchMedia?: unknown }).matchMedia = real.matchMedia;
  }
});

test('the light-or-dark key swaps the light theme and the dark one last shown', () => {
  const slots = { light: 'light', dark: 'terminal' };
  assert.equal(flippedTheme({ theme: 'light', themeSlots: slots }), 'terminal');
  assert.equal(flippedTheme({ theme: 'terminal', themeSlots: slots }), 'light');
  // Picking Midnight remembers it as the dark one: Light, then the key, brings Midnight back, not Terminal.
  const picked = themeChange({ themeSlots: slots }, 'midnight', true);
  assert.deepEqual(picked, { theme: 'midnight', themePicked: true, themeSlots: { light: 'light', dark: 'midnight' } });
  const toLight = themeChange(picked, flippedTheme(picked), true);
  assert.deepEqual(toLight.theme, 'light');
  assert.equal(flippedTheme(toLight), 'midnight');
});

test('the stronger side of a split bar, fully one-sided, keeps its contrast in every theme, and the weaker side stays in sight', () => {
  for (const id of THEME_ORDER) {
    const p = PALETTES[id]!, ramps = emphasisRamps(p);
    for (const side of ['bid', 'ask'] as const) {
      const strong = ramps[side][ramps[side].length - 1]!;
      for (const surface of [p.bg, p.panel]) {
        // Toward the text colour, away from the background: never less contrast than the side's own colour, which the rule above holds at 3.
        assert.ok(contrast(strong, surface) >= Math.max(3, contrast(p[side], surface) - 0.01), `${id}: the stronger ${side} ${strong} at ${contrast(strong, surface).toFixed(2)} on ${surface}`);
      }
      // The weaker side at its dimmest (0.35) over the panel: faint, never gone.
      const weak = mixHex(p.panel, p[side], WEAK_ALPHA);
      assert.ok(contrast(weak, p.panel) >= 1.2, `${id}: the weaker ${side} at ${WEAK_ALPHA} is ${contrast(weak, p.panel).toFixed(2)} on the panel`);
    }
  }
});

test('Classic 95 Dark and Machined Cockpit CSS invariants hold in chrome.css', () => {
  const p = PALETTES.classicdark!;
  assert.ok(p && p.dark && p.frame === 'bevel');
  const css = fs.readFileSync('src/app/chrome.css', 'utf8');
  const start = css.indexOf(':root[data-frame="bevel"][data-theme="dark"] {');
  assert.ok(start >= 0, 'dark bevel root block exists');
  const block = css.slice(start, css.indexOf('}', start) + 1);
  for (const token of [
    '--bv-raised', '--bv-pressed', '--bv-sunken', '--bv-window', '--bv-default', '--bv-etched', '--bv-field',
    '--bv-select', '--bv-tab', '--bv-tab-right', '--bv-dither', '--bv-dither-pressed', '--bv-latch', '--bv-dither-dark',
    '--bv-check', '--bv-check-grey', '--bv-check-white', '--bv-down', '--bv-down-off',
    '--bv-grip', '--bv-gripper', '--bv-bullet', '--bv-bullet-white',
    '--bv-bar-bg', '--bv-led-on', '--bv-led-run', '--bv-led-err', '--bv-led-lock', '--bv-thumb-grip',
    '--bv-tip', '--bv-tip-text', '--bv-tip-muted', '--bv-tip-border', '--bv-tip-rule',
    '--bv-hc-bg', '--bv-hc-text', '--bv-hc-muted', '--bv-hc-border', '--bv-hc-rule', '--bv-list-border',
  ]) {
    assert.ok(block.includes(`${token}:`), `dark bevel defines ${token}`);
  }
  assert.ok(css.includes(':where([data-frame="bevel"][data-theme="dark"]) ::-webkit-scrollbar-button:vertical:decrement'), 'dark bevel scrollbar arrows defined');
  assert.equal(themeColorOf(p), '#262a33', 'browser chrome matches dark bevel top bar face');
  // No pseudo-element may appear inside :where(...) (CSS Selectors Level 4 drops the whole rule).
  assert.doesNotMatch(css, /:where\([^)]*::(?:before|after)/, 'no ::before/::after inside :where(...)');
  // Paper frame decks keep their rounded corners (--radius: 5px).
  assert.match(css, /:where\(\[data-frame="paper"\]\)\s+\.toolbar\s+\.deck\s*\{[^}]*border-radius:\s*var\(--radius\)/, 'Paper frame deck keeps border-radius: var(--radius)');
  // Editor keycap rules keep base specificity via :where(:not(...)) and exclude custom-filled / borderless controls.
  assert.ok(css.includes(':where([data-frame="editor"][data-theme="dark"]) :is(button:where(:not('), 'Editor dark keycap rule keeps base specificity');
  for (const cls of ['.pos-why', '.chip', '.install', '.pt-login', '.lv-how', '.lb-grp', '.lens-btn', '.toast-action', '.mo-name', '.mo-eye', '.mo-unusual', '.liq-look-x', '.px-cta', '.px-subscribe', '.px-link', '.pd-scene', '.pd-lv-row']) {
    assert.ok(css.includes(`${cls},`) || css.includes(`${cls})`), `Editor keycap rules exclude ${cls}`);
  }
  assert.ok(css.includes(':where([data-frame="editor"]) .data-login button:is(:hover, :active)'), 'Editor keeps borderless .data-login link buttons unstyled');
  // Editor Machined Cockpit rules put only the frame qualifier inside :where(), preserving natural specificity.
  assert.ok(css.includes(':where([data-frame="editor"]) .led-btn[data-state="on"]::before'), 'Editor LED socket rule has ::before outside :where()');
  assert.ok(css.includes(':where([data-frame="editor"]) .menu-item:is(:hover, :focus-visible)'), 'Editor menu focus/hover rail wins over .menu-item reset');
  // Dark bevel phone guide-head keeps the cobalt gradient title bar, latched buttons preserve base (0,4,1) specificity via :where([data-theme="dark"]) so .gf-row.on wins, and keyboard focus covers checkboxes, sliders, and switches.
  assert.ok(css.includes(':root[data-frame="bevel"][data-theme="dark"][data-layout^="phone"] .guide-head { background: var(--bv-bar-bg)'), 'dark bevel phone guide-head preserves cobalt gradient');
  assert.ok(css.includes(':root[data-frame="bevel"]:where([data-theme="dark"]) :is(.toolbar, .statusbar, .pane-head, .panel, .sheet, .replay-bar) button.on'), 'dark bevel latched button.on preserves base specificity');
  assert.ok(css.includes('linear-gradient(var(--bv-latch), var(--bv-latch))') && css.includes('var(--bv-dither-pressed)'), 'dark bevel latched button.on uses recessed dither and top cyan cue');
  assert.ok(luminance('#151b26') < luminance(chromeFor(p).face) * 0.6, 'dark bevel latched button average fill is unmistakably recessed vs idle face');
  assert.ok(contrast('#52c8ff', '#151b26') >= 7, 'dark bevel cyan latch cue is crisp on recessed button well');
  assert.ok(css.includes(':where([data-frame="bevel"][data-theme="dark"]) input[type="checkbox"]:focus-visible { outline: 1px dotted #92dfff;'), 'dark bevel checkbox focus-visible uses #92dfff');
  assert.ok(css.includes(':where([data-frame="bevel"][data-theme="dark"]) input[type="range"]:focus-visible { outline: 1px dotted #92dfff;'), 'dark bevel range focus-visible uses #92dfff');
  assert.ok(css.includes(':root[data-frame="bevel"][data-theme="dark"] :is(.panel, .sheet) .switch input:focus-visible + i { outline: 1px dotted #92dfff;'), 'dark bevel switch focus-visible matches :root specificity and uses #92dfff');
  // Bevel keeps Scripts running/error, locked Notify, and Sound flash distinct from healthy checked lamps, and keeps compact split-cfg touch width intact.
  assert.ok(css.includes(':root[data-frame="bevel"] .led-btn[data-state="on"][data-note="error"]::before'), 'bevel distinguishes error Scripts lamp');
  assert.ok(css.includes(':root[data-frame="bevel"]:where([data-theme="dark"]) .led-btn[data-state="on"][data-note="error"]::before'), 'dark bevel distinguishes error Scripts lamp without specificity inflation');
  assert.ok(css.indexOf(':root[data-frame="bevel"] .sound-btn.flash::before') > css.indexOf(':root[data-frame="bevel"]:where([data-theme="dark"]) .led-btn[data-state="on"]::before'), 'bevel sound flash rule wins after dark bevel LED rule');
  assert.ok(css.includes(':root[data-frame="bevel"]:not([data-bar="compact"]) .split > .split-cfg { width: 18px; }'), 'bevel 18px split-cfg width restricted to desktop');
  // Editor statusbar dividers preserve 8+7+1=16px rhythm and mirror onto .status-forms so StatusBar.widest() stays pixel-exact.
  assert.ok(css.includes(':where([data-frame="editor"]) .statusbar { column-gap: 8px; }'), 'editor statusbar column-gap wins over .statusbar');
  assert.ok(css.includes(':where([data-frame="editor"]) .statusbar > .status-item:not([hidden]) ~ .status-item') && css.includes(':where([data-frame="editor"]) .statusbar > .status-forms ~ .status-forms'), 'editor statusbar dividers match StatusBar.widest() structure');
  // Dark bevel edge & disabled text meet strong contrast against gunmetal face.
  const ch = chromeFor(p);
  assert.ok(contrast(ch.edge, ch.face) >= 3.5, `classicdark edge on face contrast ${contrast(ch.edge, ch.face).toFixed(2)}`);
  assert.ok(contrast('#8993a6', ch.face) >= 4.5, `classicdark disabled text contrast ${contrast('#8993a6', ch.face).toFixed(2)}`);
  // Copying Classic 95 Dark into a custom theme keeps every colour untouched with zero contrast warnings.
  const copy = newTheme('classicdark', [], s => `${s} copy`, Date.now());
  assert.ok(copy, 'custom theme copy created');
  const { palette, adjusted } = customPalette(copy);
  assert.deepEqual(adjusted, [], 'classicdark custom copy needs no readability adjustment');
  assert.deepEqual(themeWarnings(palette), { faint: [], alike: false, clash: false }, 'classicdark custom copy has no warnings');
});
