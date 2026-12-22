import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PALETTES, THEME_ORDER, bevelMaps, chromeFor, contrastRatio, mixHex, themeKey, themeVars } from '../src/app/theme.ts';
import {
  BACKLIGHT_STYLES, CAP_STYLES, DEFAULT_LOOK, DESIGNS, DESIGN_IDS, FINISH_STYLES, FOCUS_STYLES, FPS_STYLES, LED_GLOW_STYLES, LED_STYLES,
  PHILOSOPHIES, PHILOSOPHY_IDS, RTB_LEGACY_LOOK, LookSession, designsInPhilosophy, philosophyMeta, readLook, resolveLook, sameLook,
} from '../src/app/look.ts';
import { closeLookStudio, isLookStudioOpen, openLookStudio, rewritePreviewSelector } from '../src/app/look-studio.ts';
import { RECOMMENDED_THEMES, recommendedThemes, themeMenuGroups } from '../src/app/theme-pairings.ts';
import { CUSTOM_THEMES_KEY, exportThemes, importThemes, loadCustomThemes, newTheme, registerCustomThemes, storeCustomThemes } from '../src/app/custom-themes.ts';
import { Store, initialState } from '../src/app/store.ts';
import { FakeElement, FakeEvent, FakePage } from './fake-dom.mts';
import { STREAM_BARS, StreamRing, drawStream } from '../src/app/fps/stream.ts';
import { drawScope } from '../src/app/fps/scope.ts';
import { menuBoxWidth } from '../src/app/menu.ts';
import { dismissToast } from '../src/app/toast.ts';

test('readLook validates every field and defaults to Machined Cockpit with live-stream FPS (or an explicit fallback base)', () => {
  assert.deepEqual(DEFAULT_LOOK, { design: 'machined', led: 'auto', ledGlow: 'auto', focus: 'auto', cap: 'auto', finish: 'auto', fps: 'stream', backlight: 'off' });
  assert.deepEqual(readLook(undefined), DEFAULT_LOOK);
  assert.deepEqual(readLook(null), DEFAULT_LOOK);
  assert.deepEqual(readLook([]), DEFAULT_LOOK);
  assert.deepEqual(readLook({ design: 'bogus', led: 'neon', ledGlow: 'bright', focus: 42, cap: null, finish: 'gloss', fps: 'fast', backlight: 'uv' }), DEFAULT_LOOK);
  assert.deepEqual(readLook(undefined, RTB_LEGACY_LOOK), RTB_LEGACY_LOOK, 'explicit RTB fallback base validates to the RTB legacy look');
  assert.deepEqual(readLook({ design: 'bogus', fps: 'fast' }, RTB_LEGACY_LOOK), RTB_LEGACY_LOOK);
  const custom = readLook({ design: 'avionics', led: 'badge', ledGlow: 'on', focus: 'brackets', cap: 'gear', finish: 'flat', fps: 'segment', backlight: 'amber' });
  assert.deepEqual(custom, { design: 'avionics', led: 'badge', ledGlow: 'on', focus: 'brackets', cap: 'gear', finish: 'flat', fps: 'segment', backlight: 'amber' });
  assert.equal(sameLook(custom, { ...custom }), true);
  assert.equal(sameLook(custom, DEFAULT_LOOK), false);
  // Retired `classic95` migrates cleanly to `retro95` with non-glowing lamps when Auto/absent, while preserving explicit overrides.
  assert.deepEqual(readLook({ design: 'classic95' }), { ...DEFAULT_LOOK, design: 'retro95', ledGlow: 'off' });
  assert.deepEqual(readLook({ design: 'classic95', ledGlow: 'auto' }), { ...DEFAULT_LOOK, design: 'retro95', ledGlow: 'off' });
  assert.deepEqual(readLook({ design: 'classic95', ledGlow: 'on', fps: 'scope' }), { ...DEFAULT_LOOK, design: 'retro95', ledGlow: 'on', fps: 'scope' });
  assert.deepEqual(readLook({ design: 'classic95' }, RTB_LEGACY_LOOK), { ...RTB_LEGACY_LOOK, design: 'retro95', ledGlow: 'off' });
});

test('partial v1 custom-theme looks preserve their meaning through export', () => {
  const file = JSON.stringify({
    format: 'liquiditymapperfast-themes', version: 1,
    themes: [
      { name: 'Design only', look: { design: 'avionics' } },
      { name: 'FPS only', look: { fps: 'scope' } },
      { name: 'Palette only' },
    ],
  });
  const expected = [{ ...DEFAULT_LOOK, design: 'avionics' }, { ...DEFAULT_LOOK, fps: 'scope' }, undefined];
  const imported = importThemes(file);
  assert.ok('themes' in imported);
  assert.deepEqual(imported.themes.map(theme => theme.look), expected);
  const again = importThemes(exportThemes(imported.themes));
  assert.ok('themes' in again);
  assert.deepEqual(again.themes.map(theme => theme.look), expected);
});

test('all 17 designs across the 6 design philosophies pair orthogonally with any palette while Baseline preserves legacy per-palette frames', () => {
  assert.deepEqual(PHILOSOPHY_IDS, ['skeuomorphism', 'flat', 'material', 'neumorphism', 'glassmorphism', 'minimal']);
  assert.deepEqual(PHILOSOPHIES.map(p => p.id), [...PHILOSOPHY_IDS]);
  assert.equal(DESIGN_IDS.length, 17);
  assert.deepEqual(DESIGNS.map(d => d.id), [...DESIGN_IDS]);
  for (const phil of PHILOSOPHY_IDS) {
    const members = designsInPhilosophy(phil);
    assert.ok(members.length >= 2 && members.length <= 4, `${phil} has 2–4 non-bloated representatives (${members.length})`);
    assert.ok(philosophyMeta(phil).label().length > 0);
  }
  for (const id of DESIGN_IDS) {
    const recs = recommendedThemes(id);
    assert.equal(recs.length, 3, `${id} has 3 curated recommended themes`);
    assert.equal(new Set(recs).size, 3, `${id} recommended themes are unique`);
    for (const tid of recs) assert.ok(tid in PALETTES, `${id} recommended theme ${tid} exists`);
    const groups = themeMenuGroups(id);
    const allGrouped = [...groups.recommended, ...groups.accessibility, ...groups.rest];
    assert.equal(new Set(allGrouped).size, THEME_ORDER.length, `${id} grouped menu exposes all ${THEME_ORDER.length} built-ins without duplicates`);
    assert.equal(allGrouped.length, THEME_ORDER.length, `${id} grouped menu has zero duplicate entries`);

    for (const themeId of ['daylight', 'dark', 'classic', 'classicdark', 'amber', 'nightfall', 'vellum'] as const) {
      const p = PALETTES[themeId]!;
      const resolved = resolveLook(p, { ...DEFAULT_LOOK, design: id });
      assert.ok((PHILOSOPHY_IDS as readonly string[]).includes(resolved.philosophy));
      assert.equal(resolved.finishCustom, false);
      assert.ok((LED_STYLES as readonly string[]).includes(resolved.led) && String(resolved.led) !== 'auto');
      assert.ok((LED_GLOW_STYLES as readonly string[]).includes(resolved.ledGlow) && String(resolved.ledGlow) !== 'auto');
      assert.ok((FOCUS_STYLES as readonly string[]).includes(resolved.focus) && String(resolved.focus) !== 'auto');
      assert.ok((CAP_STYLES as readonly string[]).includes(resolved.cap) && String(resolved.cap) !== 'auto');
      assert.ok((FINISH_STYLES as readonly string[]).includes(resolved.finish) && String(resolved.finish) !== 'auto');
      assert.ok((FPS_STYLES as readonly string[]).includes(resolved.fps));
      if (id === 'baseline') assert.equal(resolved.frame, p.frame, `baseline preserves ${themeId} frame`);
      else if (id === 'retro95') assert.equal(resolved.frame, 'bevel', `${id} engages bevel on ${themeId}`);
      else assert.equal(resolved.frame, 'editor', `${id} uses orthogonal editor shell on ${themeId}`);
    }
  }
  // Explicit bevel finish engages bevel frame on modern designs too; explicit flat/machined sets finishCustom=true and overrides bevel on Retro/Classic '95 and Baseline.
  assert.equal(resolveLook(PALETTES.nightfall!, { ...DEFAULT_LOOK, design: 'avionics', finish: 'bevel' }).frame, 'bevel');
  assert.equal(resolveLook(PALETTES.dark!, { ...DEFAULT_LOOK, design: 'material', finish: 'flat' }).finishCustom, true);
  assert.equal(resolveLook(PALETTES.dark!, { ...DEFAULT_LOOK, design: 'neumorph', finish: 'machined' }).finishCustom, true);
  assert.equal(resolveLook(PALETTES.dark!, { ...DEFAULT_LOOK, design: 'frosted', finish: 'bevel' }).frame, 'bevel');
  assert.equal(resolveLook(PALETTES.classicdark!, { ...DEFAULT_LOOK, design: 'retro95', finish: 'flat' }).frame, 'editor');
  assert.equal(resolveLook(PALETTES.classic!, { ...DEFAULT_LOOK, design: 'mixer', finish: 'bevel' }).frame, 'bevel');
  assert.equal(resolveLook(PALETTES.classic!, { ...DEFAULT_LOOK, design: 'baseline', finish: 'flat' }).frame, 'editor');
  assert.equal(resolveLook(PALETTES.dark!, { ...DEFAULT_LOOK, design: 'baseline', finish: 'bevel' }).frame, 'bevel');
});

test('LookSession hover preview never mutates staged or committed state, and Cancel restores byte-for-byte', () => {
  const initial = { theme: 'daylight', themePicked: false, look: { ...DEFAULT_LOOK } };
  const s = new LookSession(initial);
  assert.equal(s.dirty(), false);

  // Hovering a theme previews immediately without staging.
  const hoveredTheme = s.previewTheme('amber');
  assert.equal(hoveredTheme.theme, 'amber');
  assert.equal(s.staged.theme, 'daylight');
  assert.equal(s.dirty(), false);

  // Leaving the menu restores staged cleanly.
  assert.equal(s.previewTheme(null).theme, 'daylight');

  // Hovering a design and anatomy option previews without staging.
  const hoveredDesign = s.previewLook({ design: 'vellum', led: 'badge' });
  assert.equal(hoveredDesign.look.design, 'vellum');
  assert.equal(hoveredDesign.look.led, 'badge');
  assert.equal(s.staged.look.design, 'machined');
  assert.equal(s.dirty(), false);
  assert.equal(s.previewLook(null).look.design, 'machined');

  // Staging changes marks dirty, and Cancel restores committed snapshot byte-for-byte.
  s.stageTheme('nightfall', true);
  s.stageLook({ design: 'avionics', focus: 'brackets', fps: 'segment' });
  assert.equal(s.dirty(), true);
  assert.deepEqual(s.staged, {
    theme: 'nightfall',
    themePicked: true,
    look: { design: 'avionics', led: 'auto', ledGlow: 'auto', focus: 'brackets', cap: 'auto', finish: 'auto', fps: 'segment', backlight: 'off' },
  });
  assert.deepEqual(s.cancel(), initial);
});

test('bevelMaps generates valid 9-slice SVG data URIs for every non-classic palette', () => {
  for (const id of ['amber', 'nightfall', 'vellum', 'daylight', 'midnight'] as const) {
    const maps = bevelMaps(PALETTES[id]!);
    for (const k of ['bv-raised', 'bv-pressed', 'bv-sunken', 'bv-window', 'bv-etched', 'bv-field', 'bv-dither', 'bv-check', 'bv-led-on', 'bv-led-run', 'bv-led-err', 'bv-led-lock']) {
      assert.match(maps[k]!, /^url\("data:image\/svg\+xml,/, `${id}: ${k}`);
    }
    assert.match(maps['bv-bar-bg']!, /^linear-gradient\(90deg,/, `${id}: bv-bar-bg`);
  }
});

test('Amber Phosphor, Nightfall, and Vellum satisfy contrast & surface-separation targets', () => {
  const amber = PALETTES.amber!, ac = chromeFor(amber);
  assert.equal(ac.face, '#22180a', 'Amber uses full-strength warm tactile face');
  assert.ok(contrastRatio(ac.face, amber.panel) >= 1.12, `Amber face separates from panel (${contrastRatio(ac.face, amber.panel).toFixed(2)})`);
  assert.ok(contrastRatio(amber.text, ac.face) >= 8.5, 'Amber text crisp on button face');
  assert.ok(contrastRatio(amber.muted, ac.face) >= 4.5, 'Amber muted crisp on button face');
  assert.ok(contrastRatio(ac.edge, amber.panel) >= 4.0, 'Amber edge crisp on panel');

  const nf = PALETTES.nightfall!, nfc = chromeFor(nf);
  assert.equal(nfc.face, '#1c222b');
  assert.ok(contrastRatio(nf.text, nfc.face) >= 12);

  const vel = PALETTES.vellum!, vc = chromeFor(vel);
  assert.equal(vc.face, '#eeece4');
  assert.equal(vel.colourSafe, true);
  assert.ok(contrastRatio(vel.text, vc.face) >= 13);

  // Exhaustive audit across all 26 built-in themes: text on face, editor/precision/bevel latched faces, and light-theme WARN/LIVE/ERR badges.
  for (const tid of THEME_ORDER) {
    const p = PALETTES[tid]!;
    const c = chromeFor(p);
    assert.ok(contrastRatio(p.text, c.face) >= 4.5, `${tid}: text on face`);
    assert.ok(contrastRatio(p.text, mixHex(c.face, p.ui, 0.20)) >= 4.5, `${tid}: text on tinted latched button`);
    if (!p.dark) {
      assert.ok(contrastRatio(p.text, mixHex(c.face, '#ffffff', 0.5)) >= 4.5, `${tid}: text on light bevel dither button.on`);
      assert.ok(contrastRatio('#ffffff', c.caution) >= 4.5, `${tid}: white WARN badge text on light caution`);
      assert.ok(contrastRatio('#ffffff', p.ask) >= 4.0, `${tid}: white ERR badge text on light ask`);
      assert.ok(contrastRatio('#ffffff', p.bid) >= 3.2, `${tid}: white LIVE badge text on light bid`);
    } else {
      assert.ok(contrastRatio(p.text, mixHex(c.well, c.face, 0.28)) >= 4.5, `${tid}: text on dark bevel pressed well`);
    }
  }
});

test('StreamRing tracks high-refresh frame intervals without a 60 FPS cap and wraps cleanly', () => {
  const ring = new StreamRing();
  assert.equal(ring.liveFps, null);
  assert.equal(ring.at(0), 0);

  // Feed 40 frames of 144 Hz (6.944 ms) — exceeds ring length (26) to exercise wrap-around.
  for (let i = 0; i < STREAM_BARS + 14; i++) ring.push(1000 / 144);
  assert.equal(ring.count, STREAM_BARS);
  assert.ok(ring.liveFps! >= 143 && ring.liveFps! <= 145, `144 Hz reads ${ring.liveFps}`);
  assert.ok(ring.at(STREAM_BARS - 1) > 140);

  // One slow hitch frame shows at newest slot, and invalid intervals are ignored.
  ring.push(50);
  ring.push(0);
  ring.push(Number.NaN);
  assert.ok(Math.abs(ring.at(STREAM_BARS - 1) - 20) < 0.1);

  ring.clear();
  assert.equal(ring.count, 0);
  assert.equal(ring.liveFps, null);
});

test('chrome.css, chrome/studio.css, and styles.css enforce non-overlapping fold key, all designs, anatomy hooks, and redesigned two-column Studio shell', () => {
  const chrome = fs.readFileSync('src/app/chrome.css', 'utf8');
  const studioCss = fs.readFileSync('src/app/chrome/studio.css', 'utf8');
  const styles = fs.readFileSync('src/app/styles.css', 'utf8');
  const lookStudio = fs.readFileSync('src/app/look-studio.ts', 'utf8');

  // Fold key sits in normal flex flow inside .tools-legend (no negative top overlap).
  assert.ok(styles.includes('.toolbar.cockpit .deck-tools .tools-legend > .bar-collapse'), 'styles places fold key inside .tools-legend');
  assert.ok(!chrome.includes('top: -13px'), 'bevel no longer uses overlapping negative-top fold key');

  // All designs, anatomy hooks, and bar-editor exclusions are present in chrome.css.
  for (const token of ['data-design="baseline"', 'data-design="mixer"', 'data-design="retro95"', 'data-design="neows"', 'data-design="precision"', 'data-design="avionics"', 'data-design="vellum"', 'data-led="pill"', 'data-led="square"', 'data-led="badge"', 'data-focus="dashed"', 'data-focus="brackets"', 'data-cap="gear"', 'data-finish="flat"', 'data-finish="machined"', '.look-studio', '.bar-grip']) {
    assert.ok(chrome.includes(token), `chrome.css defines ${token}`);
  }
  assert.doesNotMatch(chrome, /:where\([^)]*::(?:before|after)/, 'no pseudo-elements inside :where() in chrome.css');
  assert.doesNotMatch(studioCss, /:where\([^)]*::(?:before|after)/, 'no pseudo-elements inside :where() in studio.css');

  // Light Retro-Futurist '95 & Classic '95 latched buttons must keep high-contrast var(--text) (never white-on-light dither).
  assert.ok(chrome.includes(':root[data-frame="bevel"]:where([data-design="retro95"][data-theme="light"])'), 'light retro95 latched rule present in chrome.css');

  // Anatomy overrides must beat Bevel specificity (LED pill/badge/jewel, gear end-cap, focus ring/dashed/brackets, Classic 95 dark checkmarks).
  assert.ok(chrome.includes(':root[data-led="badge"]:not([data-bar="compact"]) .statusbar .status-controls .led-btn'), 'badge LED beats bevel statusbar padding specificity');
  assert.ok(chrome.includes(':root[data-led="pill"]:not([data-bar="compact"]) .toolbar.cockpit .led-btn'), 'pill LED beats bevel toolbar padding specificity');
  assert.ok(chrome.includes(':root[data-frame="bevel"][data-cap="gear"]:not([data-bar="compact"]) .split > .split-cfg::before'), 'gear cap beats bevel sliders specificity');
  assert.ok(chrome.includes(':root[data-focus="ring"] :is(button, select, summary):focus-visible'), 'ring focus overrides bevel dotted focus');
  assert.ok(chrome.includes(':where([data-design="mixer"]:not([data-frame="bevel"])) :is(.toolbar, .statusbar, .pane-head, .panel, .sheet, .replay-bar, .ls-specimen) button.on:where('), 'Analog Mixer latching rocker active rule present in chrome.css');
  assert.ok(chrome.includes(':root[data-led="badge"][data-theme="light"]:not([data-bar="compact"]) .led-btn[data-state="on"][data-note="running"]::before'), 'light WARN badge uses white text');
  assert.ok(!chrome.includes('background: var(--caution); color: #121418;'), 'no low-contrast dark text on light WARN badge');

  // LookStudio More themes dropdown must not use `.list` (which hides ticks and collapses swatch rows in Bevel).
  assert.ok(!lookStudio.includes('list: true'), 'LookStudio dropdown avoids .menu.list 1-col bevel breakage');

  // Redesigned two-column Design Studio layout invariants in chrome/studio.css and look-studio.ts.
  assert.ok(studioCss.includes('grid-template-rows: 44px minmax(0, 1fr) 52px;'), 'desktop modal uses 44px header, flexible body, 52px footer');
  assert.ok(studioCss.includes('grid-template-columns: 348px minmax(0, 1fr);'), 'desktop body uses 348px inspector + flexible miniature stage');
  assert.ok(studioCss.includes('height: 50px; min-height: 50px;'), 'caption strip reserves 50px height so Bevel descenders never clip');
  assert.ok(studioCss.includes('max-height: min(380px, calc(100vh - 120px)) !important;'), 'desktop More themes menu caps height so upward flip stays inside modal');
  assert.ok(studioCss.includes('width: min(1152px, calc(100vw - 32px));'), 'desktop modal uses 1152px width cap');
  assert.ok(studioCss.includes('height: min(704px, calc(100vh - 32px));'), 'desktop modal uses 704px height cap');
  assert.ok(studioCss.includes('scrollbar-gutter: stable;'), 'inspector reserves stable scrollbar gutter');
  assert.ok(studioCss.includes(':where([data-frame="bevel"]) .look-studio .ls-sub'), 'bevel Design Studio subtitle uses title-bar contrast');
  assert.ok(studioCss.includes(':where([data-frame="textmode"]) .look-studio .ls-sub'), 'textmode Design Studio subtitle uses inverse title-bar contrast');
  assert.ok(studioCss.includes(':where([data-frame="bevel"]) :is(.look-studio, .look-studio .menu) { background: var(--face); }'), 'bevel Design Studio surfaces use authentic --face instead of white --panel');
  assert.ok(studioCss.includes('html[data-bar="compact"] .look-studio .menu { z-index: 120; }'), 'compact/phone Design Studio dropdown menu sits above its z-115 scrim');
  assert.ok(studioCss.includes('height: clamp(156px, 26dvh, 216px);'), 'narrow/phone miniature uses responsive clamp height');
  assert.ok(studioCss.includes('.look-studio[data-ls-layout="narrow"] .ls-theme-section { order: -1; }'), 'narrow/phone layout places recommended themes above design families');
  assert.ok(studioCss.includes('.look-studio[data-ls-layout="landscape"] .ls-body'), 'short landscape phones use side-by-side controls and preview');
  assert.ok(lookStudio.includes('Math.min(1152, Math.max(320, window.innerWidth - 32))'), 'LookStudio desktop modal width matches 1152px cap');
  assert.ok(lookStudio.includes('Math.min(704, maxH)'), 'LookStudio desktop modal height matches 704px cap and fits short viewports');

  const studio = fs.readFileSync('docs/proposals/design-overhaul/studio.html', 'utf8');
  assert.ok(!studio.includes(':root[data-theme="light"] .cockpit-root button.on'), 'studio light inverse button.on is scoped strictly to current baseline');
  assert.ok(studio.includes(':where([data-theme="light"][data-design="current"]) .cockpit-root button.on'), 'studio scopes light inverse slab to current baseline only');
  assert.ok(studio.includes('.cockpit-root .deck-tools > legend.tools-legend > .bar-collapse'), 'studio fold key beats .cockpit-root button height/padding');
  assert.ok(studio.includes('tipSuppressedFor'), 'studio dismisses and guards hover tooltips on button click');
});

test('menuBoxWidth expands desktop scrolling menus by classic scrollbar width without double-counting or viewport overflow', () => {
  // Blink subtracts 16 px Bevel scrollbar from clientWidth while offsetWidth stays at naturalW (301 px): expands to 317 px so labels never clip.
  assert.equal(menuBoxWidth(301, 301, 16, 1264), 317);
  // Browser already expanded offsetWidth to 317 px for the 16 px scrollbar: never double-counts to 333 px.
  assert.equal(menuBoxWidth(301, 317, 16, 1264), 317);
  // Non-scrolling menu or overlay scrollbars (sb = 0): keeps exact natural width.
  assert.equal(menuBoxWidth(240, 240, 0, 1264), 240);
  // Subpixel natural width rounds up before adding scrollbar width.
  assert.equal(menuBoxWidth(301.2, 301, 10, 1264), 312);
  // Clamps safely to viewport cap on narrow windows.
  assert.equal(menuBoxWidth(380, 380, 16, 360), 360);
});

test('Design Studio compact footer alignment, safe-area deduplication, touch targets, and Waves glass isolation hold', () => {
  const chrome = fs.readFileSync('src/app/chrome.css', 'utf8');
  const studioCss = fs.readFileSync('src/app/chrome/studio.css', 'utf8');
  const glass = fs.readFileSync('src/app/glass/ui-glass.ts', 'utf8');
  const mobile = fs.readFileSync('src/app/mobile.css', 'utf8');

  // Confirm mobile bottom-sheet rules we override still exist.
  assert.ok(mobile.includes('html[data-bar="compact"] .panel, html[data-bar="compact"] .menu'), 'mobile.css bottom-sheet rule present');
  assert.ok(chrome.includes(':root[data-frame="bevel"][data-bar="compact"] :is(.panel, .menu)'), 'bevel compact bottom-sheet rule present');

  // Footer actions stay anchored right and narrow/compact sheet applies safe-area-inset-bottom ONCE (on .ls-foot, never doubled on .look-studio).
  assert.ok(studioCss.includes('.ls-foot-actions { display: inline-flex; align-items: center; gap: 8px; margin-left: auto; }'), 'footer actions anchor right');
  assert.ok(studioCss.includes('padding: 0; padding-bottom: 0;'), 'compact .look-studio drops panel safe-area-inset-bottom padding');
  assert.ok(studioCss.includes(':root[data-frame="bevel"][data-bar="compact"] .look-studio { padding: 2px; border-bottom: 0; }'), 'bevel compact .look-studio drops duplicate bottom safe-area padding');
  assert.ok(studioCss.includes('padding: 8px 10px calc(8px + env(safe-area-inset-bottom, 0px));'), 'compact footer applies single safe-area bottom inset');
  assert.ok(studioCss.includes('min-height: 44px; height: auto;'), 'narrow/touch controls enforce 44px touch targets');

  // ui-glass.ts excludes .look-studio subtree from WebGL glass rects.
  assert.ok(chrome.includes('html[data-material="glass"] :is(.toolbar:not(.ls-mock-bar), .statusbar, .dock)'), 'Glass transparency skips .ls-mock-bar inside Design Studio');
  assert.ok(glass.includes("if (node.closest('.look-studio')) continue;"), 'ui-glass.ts #measure skips .look-studio subtree');
});

test('rewritePreviewSelector maps :root/html/body to isolated Shadow DOM scope while preserving specificity and strings', () => {
  assert.equal(rewritePreviewSelector(':root[data-frame="bevel"]'), '.ls-scope[data-frame="bevel"]');
  assert.equal(rewritePreviewSelector(':root:not([data-frame="bevel"]) .led-btn'), '.ls-scope:not([data-frame="bevel"]) .led-btn');
  assert.equal(rewritePreviewSelector(':where(:root:not([data-frame="bevel"])) button.open'), ':where(.ls-scope:not([data-frame="bevel"])) button.open');
  assert.equal(rewritePreviewSelector('html[data-bar="compact"] .look-studio'), 'ls-scope[data-bar="compact"] .look-studio');
  assert.equal(rewritePreviewSelector('html, body'), 'ls-scope, ls-scope');
  // Must not corrupt hyphenated class names, attribute names, or quoted/unquoted attribute values.
  assert.equal(rewritePreviewSelector('.panel-body .ls-body .ls-inline-panel-body'), '.panel-body .ls-body .ls-inline-panel-body');
  assert.equal(rewritePreviewSelector('[data-tip="html body :root"] .html-box'), '[data-tip="html body :root"] .html-box');
  assert.equal(rewritePreviewSelector('[data-part=body] [data-kind=html]'), '[data-part=body] [data-kind=html]');
  assert.equal(rewritePreviewSelector(':where([data-frame="bevel"]) button'), ':where([data-frame="bevel"]) button');
});

test('theme derivations (chromeFor, themeVars, bevelMaps) are memoized per Palette without cross-palette leakage', () => {
  const dark = PALETTES.dark!, amber = PALETTES.amber!;
  assert.equal(chromeFor(dark), chromeFor(dark), 'chromeFor memoizes default-strength result per palette');
  assert.equal(themeVars(dark), themeVars(dark), 'themeVars memoizes per palette');
  assert.equal(bevelMaps(amber), bevelMaps(amber), 'bevelMaps memoizes per palette');
  assert.notEqual(themeVars(dark), themeVars(amber), 'distinct palettes cache independently');
  const clone = { ...dark, bg: '#111114' };
  assert.notEqual(themeVars(clone), themeVars(dark), 'fresh custom palette instance computes fresh vars');
  assert.equal(themeVars(clone).bg, '#111114');
});

test('Design Studio pins outer shell to committed appearance, previews exclusively in nested miniature, coalesces to rAF, and eliminates hover layout reads', () => {
  const studioTs = fs.readFileSync('src/app/look-studio.ts', 'utf8');
  const menuTs = fs.readFileSync('src/app/menu.ts', 'utf8');
  const chrome = fs.readFileSync('src/app/chrome.css', 'utf8');
  const tipTs = fs.readFileSync('src/app/tip.ts', 'utf8');
  const sheetTs = fs.readFileSync('src/app/sheet.ts', 'utf8');
  const mainTs = fs.readFileSync('src/app/main.ts', 'utf8');

  // Core Astra #1 principle: outer Studio ShadowRoot pinned ONCE to committed appearance; ONLY nested miniature updates on hover/stage/compare!
  assert.ok(!studioTs.includes('cb.onPreview('), 'Design Studio never calls cb.onPreview to mutate the background UI before Apply');
  assert.ok(studioTs.includes("attachShadow({ mode: 'open' })"), 'outer Studio mounts inside an isolated Shadow DOM host');
  assert.ok(studioTs.includes('applyLookToElement(scopeEl, session.committed.theme, session.committed.look, undefined, initialMaterial);'), 'outer Studio shell pins once to committed appearance and material');
  assert.equal(studioTs.split('applyLookToElement(').length - 1, 1, 'applyLookToElement is called strictly once on open for outer scopeEl, never during hover');
  assert.ok(studioTs.includes('createLookPreview({'), 'Design Studio mounts nested miniature via createLookPreview');
  assert.ok(studioTs.includes('preview.update(displaySnap, displayMat)'), 'candidate preview updates route exclusively into nested miniature');
  assert.ok(studioTs.includes('PREVIEW_TOKEN_RESET_CSS') && studioTs.includes('STUDIO_MODAL_HOST_CSS'), 'token resets and outer modal host positioning are cleanly separated');
  assert.ok(!studioTs.includes('lockSpecimenHeight'), 'obsolete lockSpecimenHeight layout-measurement hack is removed');
  assert.ok(studioTs.includes('requestAnimationFrame(flushPreview)'), 'hover previews coalesce to at most one update per animation frame');
  assert.ok(studioTs.includes('designStrip.onpointerleave ='), 'Design pills clear preview at strip container level to avoid gap flicker');
  assert.ok(studioTs.includes('themeGrid.onpointerleave ='), 'Recommended theme grid clears preview at container level to avoid gap flicker');
  assert.ok(studioTs.includes('seg.onpointerleave ='), 'Anatomy buttons clear preview at group container level to avoid gap flicker');
  assert.ok(menuTs.includes('if (id === lastPreview) return;'), 'openMenu deduplicates pointerenter + focus double-preview calls');

  // Verify zero geometry reads inside flushPreview.
  const flushStart = studioTs.indexOf('const flushPreview =');
  const flushEnd = studioTs.indexOf('const applySnapshot =', flushStart);
  assert.ok(flushStart > 0 && flushEnd > flushStart, 'located flushPreview function');
  const flushBody = studioTs.slice(flushStart, flushEnd);
  for (const readProp of ['offsetHeight', 'offsetWidth', 'getBoundingClientRect', 'clientWidth', 'clientHeight']) {
    assert.ok(!flushBody.includes(readProp), `flushPreview never triggers forced synchronous layout via ${readProp}`);
  }

  // Vertical pill LED saves horizontal width (4x10px vertical bar, 14px left padding) and Neo-Workstation uses it by default.
  assert.equal(resolveLook(PALETTES.dark!, { ...DEFAULT_LOOK, design: 'neows' }).led, 'pill');
  assert.ok(chrome.includes('padding-left: 14px;'), 'vertical pill LED uses compact 14px left padding');
  assert.ok(chrome.includes('width: 4px; height: 10px; margin-top: -5px;'), 'pill LED is rendered vertically (4x10px)');

  // Visual design details for Machined, Retro '95, Neo-Workstation, and Precision Workstation.
  assert.ok(chrome.includes(':where([data-design="neows"]:not([data-frame="bevel"])) :is(.panel, .menu, dialog.venues, .tour-card) {\n  border-top: 2px solid var(--caution);'), 'Neo-Workstation includes 2px caution top accent on panels/menus');
  assert.ok(chrome.includes(':where([data-design="neows"]:not([data-frame="bevel"])) button.on'), 'Neo-Workstation includes bottom-accent tactical latched button');
  assert.ok(chrome.includes(':where([data-design="precision"]:not([data-frame="bevel"])) :is(button:where(:not('), 'Precision Workstation restores distinct --title keycap surface');
  assert.ok(chrome.includes(':where([data-design="retro95"][data-frame="bevel"]) :is(.panel, .lv-pop, dialog.venues, .tour-card, .menu) {\n  box-shadow: 3px 3px 0 rgba(0, 0, 0, .42);'), 'Retro-Futurist 95 includes hard offset window shadow');

  // Exhaustive contrast audit for Neo-Workstation & Precision Workstation latched surfaces, toolbar legend, and dark LMF plate across all 26 themes.
  for (const tid of THEME_ORDER) {
    const p = PALETTES[tid]!;
    const c = chromeFor(p);
    assert.ok(contrastRatio(p.text, mixHex(c.face, c.caution, 0.16)) >= 4.5, `${tid}: Neo-Workstation text on caution-tinted latch`);
    assert.ok(contrastRatio(p.text, mixHex(c.well, p.ui, 0.16)) >= 4.5, `${tid}: Precision text on well-tinted latch`);
    assert.ok(Math.min(contrastRatio(c.caution, p.panel), contrastRatio(c.caution, c.face), contrastRatio(c.caution, mixHex(p.bg, c.face, 0.52))) >= 4.5, `${tid}: Neo-Workstation caution legend contrast`);
    if (p.dark) assert.ok(contrastRatio('#111317', c.caution) >= 4.5, `${tid}: Neo-Workstation dark LMF plate contrast`);
  }

  // Shadow DOM token severance, menu/modal guards, tooltip forwarding, and focus trap invariants.
  for (const bvReset of ['--bv-dither-pressed: initial;', '--bv-pressed-well: initial;', '--bv-latch: initial;', '--bv-c-raised: initial;', '--bv-down: initial;', '--md-dp1: initial;', '--neu-bg: initial;', '--gl-blur: initial;']) {
    assert.ok(studioTs.includes(bvReset), `Shadow DOM :host severs inherited ${bvReset}`);
  }
  assert.ok(studioTs.includes('rule instanceof CSSKeyframesRule'), 'rewriteCssRules preserves @keyframes rules verbatim');
  assert.ok(studioTs.includes('attachTipRoot(shadowRoot)'), 'Design Studio forwards Shadow DOM tooltip events via attachTipRoot');
  assert.ok(studioTs.includes("if (e.key === 'Tab' && !openDrop)"), 'Design Studio traps Tab focus inside the open modal');
  assert.ok(studioTs.includes('drag.reset();'), 'Design Studio teardown cleans up active drag listeners');
  assert.ok(studioTs.includes('preview.destroy();'), 'Design Studio teardown destroys nested miniature controller');
  assert.ok(menuTs.includes('event.composedPath().includes(node)'), 'openMenu pointerdown guard uses composedPath across Shadow DOM');
  assert.ok(menuTs.includes('r instanceof ShadowRoot'), 'openMenu resolves activeElement inside ShadowRoot');
  assert.ok(menuTs.includes('const rowHeights = rows.map(row => `${row.offsetHeight}px`);'), 'openMenu batches row height reads before style writes');
  assert.ok(tipTs.includes('if (s && Date.now() < s.until && raw instanceof Node && s.node.contains(raw))'), 'tip swallow uses composedPath origin for Shadow DOM elements');
  assert.ok(sheetTs.includes('.look-studio-host'), 'phone Settings sheet yields Escape to open Shadow DOM Design Studio');
  assert.ok(mainTs.includes('.look-studio-host'), 'global keyboard shortcuts yield while Design Studio modal is open');

  const pillIdx = chrome.indexOf(':root[data-led="pill"]:not([data-bar="compact"]) .led-btn[data-state="on"]::before');
  const zeroGlowIdx = chrome.indexOf(':root[data-led-glow="off"]:not([data-bar="compact"]) .led-btn[data-state="on"]:not(.flash)::before');
  const flashIdx = chrome.indexOf(':root[data-led]:not([data-bar="compact"]) .led-btn.sound-btn.flash::before');
  assert.ok(pillIdx > 0 && zeroGlowIdx > pillIdx && flashIdx > zeroGlowIdx, 'LED glow-off gate sits after data-led pill/jewel/square and before sound-flash');
});

test('analog Signal LED, CRT Scope FPS renderer, and two-column Design Studio styling invariants hold', () => {
  // Orthogonal anatomy choices validate and resolve cleanly without altering DEFAULT_LOOK.
  assert.ok(LED_STYLES.includes('signal'));
  assert.ok(FPS_STYLES.includes('scope'));
  const analog = readLook({ design: 'retro95', led: 'signal', focus: 'dashed', cap: 'sliders', finish: 'bevel', fps: 'scope' });
  assert.deepEqual(analog, { design: 'retro95', led: 'signal', ledGlow: 'auto', focus: 'dashed', cap: 'sliders', finish: 'bevel', fps: 'scope', backlight: 'off' });
  const resolved = resolveLook(PALETTES.classicdark!, analog);
  assert.equal(resolved.led, 'signal');
  assert.equal(resolved.fps, 'scope');
  assert.equal(resolved.frame, 'bevel');

  // Exercise drawScope and drawStream on empty, steady, and hitched rings using a recording 2D context stub.
  const makeCtx = () => {
    const ops: string[] = [];
    const arcs: { x: number; y: number; r: number }[] = [];
    const grad = { addColorStop: () => {} };
    const ctx = {
      fillStyle: '', strokeStyle: '', font: '', textAlign: 'start', textBaseline: 'alphabetic',
      globalAlpha: 1, lineWidth: 1, lineJoin: 'miter', lineCap: 'butt',
      setTransform: () => { ops.push('setTransform'); },
      createLinearGradient: () => { ops.push('grad'); return grad; },
      fillRect: () => { ops.push('fillRect'); },
      beginPath: () => { ops.push('beginPath'); },
      moveTo: () => { ops.push('moveTo'); },
      lineTo: () => { ops.push('lineTo'); },
      closePath: () => { ops.push('closePath'); },
      fill: () => { ops.push('fill'); },
      stroke: () => { ops.push('stroke'); },
      arc: (x: number, y: number, r: number) => { ops.push('arc'); arcs.push({ x, y, r }); },
      fillText: (text: string) => { ops.push(`text:${text}`); },
      save: () => { ops.push('save'); },
      restore: () => { ops.push('restore'); },
    } as unknown as CanvasRenderingContext2D;
    return { ctx, ops, arcs };
  };

  const ring = new StreamRing();
  const emptyScope = makeCtx();
  drawScope(emptyScope.ctx, 2, { ring, hz: 60, fpsFallback: null, lamp: 'amber' });
  assert.ok(emptyScope.ops.includes('text:--- FPS'), 'empty scope renders idle readout');
  assert.ok(!emptyScope.ops.includes('stroke'), 'empty scope skips waveform stroke until samples arrive');

  for (let i = 0; i < STREAM_BARS; i++) ring.push(1000 / 120);
  ring.push(40); // hitch sample
  const activeScope = makeCtx();
  drawScope(activeScope.ctx, 2, { ring, hz: 120, fpsFallback: 120, lamp: 'green' });
  assert.ok(activeScope.ops.filter(o => o === 'stroke').length === 2, 'active scope paints dual-pass bloom + core trace');
  assert.ok(activeScope.ops.filter(o => o === 'grad').length >= 3, 'active scope paints well, beam persistence decay, and under-trace fill gradients');
  assert.ok(activeScope.ops.some(o => o.startsWith('text:') && o.endsWith(' FPS') && !o.includes('---')), 'active scope prints live FPS');

  // High-overshoot samples (150% of nominal Hz) must stay cleanly inside top bezel without clipping leading beam dot.
  const hotRing = new StreamRing();
  for (let i = 0; i < STREAM_BARS; i++) hotRing.push(1000 / 90);
  const hotScope = makeCtx();
  drawScope(hotScope.ctx, 2, { ring: hotRing, hz: 60, fpsFallback: 60, lamp: 'green' });
  const leadDot = hotScope.arcs[0]!;
  assert.ok(leadDot.y - leadDot.r >= 1.2, `scope leading beam dot stays clear of top bezel (y=${leadDot.y}, r=${leadDot.r})`);

  const activeStream = makeCtx();
  drawStream(activeStream.ctx, 2, { ring, hz: 120, fpsFallback: 120, lamp: 'red' });
  assert.ok(activeStream.ops.filter(o => o === 'fillRect').length > STREAM_BARS * 2, 'active stream paints bars + hot phosphor peak caps');

  // Verify LEDs, 2-column design bank, 3x2 LED grid, Waves staging isolation, and atomic Apply.
  const chrome = fs.readFileSync('src/app/chrome.css', 'utf8');
  const studioCss = fs.readFileSync('src/app/chrome/studio.css', 'utf8');
  const studioTs = fs.readFileSync('src/app/look-studio.ts', 'utf8');
  assert.ok(chrome.includes('data-led="signal"'), 'chrome.css defines analog 3-bar Signal LED');
  assert.ok(chrome.includes('1px 6px / 2px 3px no-repeat') && chrome.includes('5px 4px / 2px 5px no-repeat') && chrome.includes('9px 1px / 2px 8px no-repeat'), 'Signal LED uses crisp integer pixel geometry inside 12x10 recessed well');
  assert.ok(chrome.includes('radial-gradient(circle at 32% 28%'), 'Jewel LED uses domed 3D optical specular gradient');
  assert.ok(!chrome.includes('calc(50% - 1px) 0 / min(calc(100% - 8px), 22px) 2px'), 'Retro-Futurist 95 drops stubby floating 22px latched dash');
  assert.ok(chrome.includes('0 0 / calc(100% - 2px) 2px no-repeat'), 'Bevel latched top rail stops cleanly inside right 2px bevel');
  assert.ok(studioCss.includes('grid-template-columns: repeat(2, minmax(0, 1fr))'), 'Design bank & Best-for theme section use crisp 2-column grids');
  assert.ok(studioCss.includes('grid-template-columns: repeat(3, minmax(0, 1fr))'), 'LED style selector uses crisp 3x2 grid');
  assert.ok(studioCss.includes('.ls-anat-val[data-custom="1"]'), 'Anatomy modules display live resolved spec readouts');
  assert.ok(!studioCss.includes('backdrop-filter: blur(10px)'), 'Waves Glass modal never puts backdrop-filter directly on .look-studio');
  assert.ok(studioTs.includes('b.dataset.preset = d.id;'), 'Design bank tags each key with its signature preset emblem');
  assert.ok(!studioTs.includes('store.set({ material:'), 'Waves never mutates live store before Apply');
  assert.ok(studioTs.includes('material: stagedMaterial,'), 'Waves commits atomically with theme and look on Apply');
  assert.ok(studioTs.includes("stagedMaterial = 'solid';"), 'Reset restores Waves material to solid');
});

test('Korry N-type transilluminated Key Backlight resolves on dark themes only and meets WCAG >= 4.5:1 across all 17 dark palettes', () => {
  assert.deepEqual(BACKLIGHT_STYLES, ['off', 'amber', 'green', 'cyan', 'theme']);
  // Light themes resolve to 'off' while preserving the stored look.backlight preference.
  for (const tid of THEME_ORDER) {
    const p = PALETTES[tid]!;
    const resolved = resolveLook(p, { ...DEFAULT_LOOK, backlight: 'amber' });
    assert.equal(resolved.backlight, p.dark ? 'amber' : 'off', `${tid}: dark-only backlight gating`);
  }
  // Contrast audit across every built-in dark theme for energized and idle-dimmed backlight legends on matte face & latched faces.
  const darkIds = THEME_ORDER.filter(id => PALETTES[id]!.dark);
  assert.equal(darkIds.length, 17);
  for (const tid of darkIds) {
    const p = PALETTES[tid]!;
    const c = chromeFor(p);
    const matteFace = mixHex(c.face, '#000000', 0.06);
    const latchedFace = mixHex(c.face, p.ui, 0.20);
    const cores: Record<string, string> = {
      amber: '#ffe4ae',
      green: '#b6ffd4',
      cyan: '#bff6ff',
      theme: mixHex(p.ui, '#ffffff', 0.68),
    };
    for (const [mode, core] of Object.entries(cores)) {
      const idle = mixHex(core, c.face, 0.10);
      assert.ok(contrastRatio(core, c.face) >= 4.5, `${tid}/${mode}: energized core on face (${contrastRatio(core, c.face).toFixed(2)})`);
      assert.ok(contrastRatio(core, matteFace) >= 4.5, `${tid}/${mode}: energized core on matte face`);
      assert.ok(contrastRatio(core, latchedFace) >= 4.5, `${tid}/${mode}: energized core on latched face`);
      assert.ok(contrastRatio(idle, matteFace) >= 4.5, `${tid}/${mode}: idle dimmed core on matte face (${contrastRatio(idle, matteFace).toFixed(2)})`);
    }
    if (p.frame === 'textmode') {
      assert.ok(contrastRatio(p.bg, p.text) >= 7.0, `${tid}: inverse-video textmode button.on keeps bg-on-text contrast`);
    }
  }
  const chrome = fs.readFileSync('src/app/chrome.css', 'utf8');
  const studioCss = fs.readFileSync('src/app/chrome/studio.css', 'utf8');
  const studioTs = fs.readFileSync('src/app/look-studio.ts', 'utf8');
  const tipTs = fs.readFileSync('src/app/tip.ts', 'utf8');
  const tourTs = fs.readFileSync('src/app/tour/tour.ts', 'utf8');
  const menuTs = fs.readFileSync('src/app/menu.ts', 'utf8');
  assert.ok(chrome.includes(':root[data-theme="dark"][data-backlight="amber"]'), 'chrome.css defines dark-only amber key backlight');
  assert.ok(chrome.includes('--bl-core: #ffe4ae;') && chrome.includes('--bl-core: #b6ffd4;') && chrome.includes('--bl-core: #bff6ff;'), 'backlight uses Astra-calibrated Korry chromatic cores');
  assert.ok(chrome.includes('.toolbar .deck button:where(:not(:disabled, .help, .split-cfg,'), 'backlight scopes toolbar keys to .deck so .notice buttons are never hijacked');
  assert.ok(chrome.includes('.toolbar .tb-bar :is(.market, .tb-time .seg button, .plus-btn[data-light="on"])'), 'backlight illuminates compact/mobile toolbar keys after Apply');
  assert.ok(chrome.includes('.statusbar .status-controls button:where(:not(:disabled, .offbar-btn[data-state="caution"], .led-btn[data-state="locked"], .led-btn[data-note="error"]))'), 'backlight illuminates status bar instrument keys while excluding caution/locked/error');
  assert.ok(chrome.includes('):is(.on, :active, .ls-sim-active):not(:disabled) {\n  color: var(--bg);\n  text-shadow: none;\n}'), 'textmode inverse-video protection covers both .on and :active/.ls-sim-active above backlight specificity');
  assert.ok(!chrome.includes(':is(button:disabled, .led-btn[data-state="locked"], .led-btn[data-note="error"]) { text-shadow: none; }'), 'backlight preserves dark Bevel disabled button emboss and excludes locked/error directly');
  assert.ok(chrome.includes(':root[data-theme="dark"][data-backlight]:not([data-backlight="off"]) .led-btn::before { text-shadow: none; }'), 'backlight resets text-shadow on 7px badge pills');
  assert.ok(studioCss.includes('overflow: hidden; text-overflow: ellipsis;'), 'anatomy value readout truncates safely on narrow locales');
  assert.ok(studioCss.includes(':root[data-frame="bevel"]:not([data-bar="compact"]) .look-studio .menu { scrollbar-width: thin; }'), 'open More themes dropdown normalizes Bevel scrollbar width');
  assert.ok(studioTs.includes('${displaySnap.look.backlight}'), 'flushPreview cache key includes look.backlight');
  assert.ok(studioTs.includes("seg plain ls-seg"), 'anatomy and Waves rails carry .plain so .panel .seg button.on never paints solid --ui under backlit legends');
  assert.ok(tipTs.includes('current.getRootNode() === root) hide()'), 'attachTipRoot detach hides any active tooltip targeting the removed ShadowRoot');
  assert.ok(tourTs.includes('closeLookStudio()'), 'guided tour closes open Design Studio before starting');
  assert.ok(menuTs.includes('else if (!desktopLocked) lockDesktopGeometry();'), 'openMenu restores desktop geometry lock when transitioning back from compact mode');
});

test('Design Studio runtime behavior: three tabs, Top-3 curated themes stability, grouped More themes, Compare non-mutation, focus trap, and atomic Apply', async () => {
  const pg = new FakePage();
  const teardown = pg.install();
  const scheduled = new Map<number, FrameRequestCallback>();
  let nextRaf = 0;
  const fns = new EventTarget();
  const th = newTheme('daylight', [], s => `${s} demo`, 10, () => 0.4)!;
  registerCustomThemes([th]);
  const initialRevKey = themeKey(th.id);
  const origWindow = globalThis.window;
  const origMatchMedia = globalThis.matchMedia;
  const origRaf = globalThis.requestAnimationFrame;
  const origCancelRaf = globalThis.cancelAnimationFrame;
  const origGcs = globalThis.getComputedStyle;
  const origPerf = globalThis.performance;
  const origCreate = document.createElement;
  const proto = FakeElement.prototype as unknown as Record<string, unknown>;
  const origGetRootNode = proto.getRootNode;

  try {
    let storageWrites = 0;
    Object.assign(window, {
      addEventListener: fns.addEventListener.bind(fns),
      removeEventListener: fns.removeEventListener.bind(fns),
      localStorage: {
        getItem: (k: string) => (k === CUSTOM_THEMES_KEY ? JSON.stringify([th]) : null),
        setItem: () => { storageWrites++; },
      },
    });
    Object.assign(globalThis, {
      requestAnimationFrame: (fn: FrameRequestCallback) => { scheduled.set(++nextRaf, fn); return nextRaf; },
      cancelAnimationFrame: (id: number) => { scheduled.delete(id); },
      getComputedStyle: () => ({ getPropertyValue: () => '', borderLeftWidth: '1', borderRightWidth: '1' }),
      performance: { now: () => 1000 },
    });
    proto.getRootNode = () => document;
    proto.offsetHeight = 28;
    proto.offsetWidth = 80;
    proto.clientWidth = 78;
    document.createElement = ((tag: string) => {
      const n = new FakeElement(tag.toUpperCase());
      Object.assign(n.style, { removeProperty: (p: string) => { delete n.style[p]; } });
      return n;
    }) as unknown as typeof document.createElement;

    const anchor = document.createElement('button');
    document.body.append(anchor);
    const state = initialState();
    state.theme = th.id;
    state.themePicked = true;
    state.look = { ...DEFAULT_LOOK };
    state.material = 'solid';
    const store = new Store(state);
    const calls: string[] = [];
    const open = () => openLookStudio(anchor, store, {
      onApplied: () => calls.push('apply'),
      onEditCustomTheme: () => calls.push('edit'),
      onCustomizeBar: () => calls.push('bar'),
    });

    open();
    assert.equal(isLookStudioOpen(), true, 'studio opens cleanly');
    assert.ok(pg.body.querySelector('.look-studio-host') !== null);
    assert.ok(pg.body.querySelector('.ls-preview-host') !== null, 'nested miniature host mounted into right stage');

    const btns = () => pg.body.querySelectorAll('button');
    const flushAllRaf = () => {
      for (const [id, fn] of [...scheduled]) { scheduled.delete(id); fn(1016); }
    };

    // 1. No redundant Design dropdown; 5 canonical philosophies + 14 design chips + Style/Customize tabs render cleanly.
    assert.equal(pg.body.querySelector('.ls-drop-btn'), null, 'redundant Design dropdown is removed');
    const tabs = pg.body.querySelectorAll('.ls-tab');
    assert.equal(tabs.length, 3, 'Style, Glass and Customize tabs rendered');
    assert.equal(tabs[0]!.dataset.tab, 'style');
    assert.equal(tabs[1]!.dataset.tab, 'glass');
    assert.equal(tabs[2]!.dataset.tab, 'customize');
    assert.equal(tabs[2]!.dataset.modified, '0', 'Customize tab modified dot starts off for default anatomy');

    const philRows = pg.body.querySelectorAll('.ls-phil-row');
    assert.equal(philRows.length, 6, 'Design Studio renders 6 design philosophy rows');
    assert.deepEqual(philRows.map(r => r.dataset.philosophy), [...PHILOSOPHY_IDS]);
    const presetPills = pg.body.querySelectorAll('.ls-pill');
    assert.equal(presetPills.length, 17, 'Design Studio renders all 17 design chips');
    for (const pill of presetPills) assert.equal(pill.dataset.tip, undefined, `design chip ${pill.dataset.preset} carries no floating tip`);
    for (const pName of pg.body.querySelectorAll('.ls-phil-name')) assert.equal(pName.dataset.tip, undefined, 'philosophy label carries no floating tip');

    // 2. Best for {design} Top-3 curated themes + outside-Top-3 current-theme badge + hover NEVER reorders recommendations!
    const recChips = pg.body.querySelectorAll('.ls-theme-chip');
    assert.equal(recChips.length, 3, '3 curated recommended theme chips rendered');
    assert.deepEqual(recChips.map(c => c.dataset.themeId), [...RECOMMENDED_THEMES.machined], 'initial recommendations match staged Machined Cockpit');
    assert.equal((recChips[1] as unknown as { title?: string }).title, PALETTES[RECOMMENDED_THEMES.machined[1]]!.label, 'recommended theme chip exposes full label title for long names');
    const themeBadge = pg.body.querySelector('.ls-theme-badge')!;
    assert.equal(themeBadge.dataset.outside, '1', 'custom theme outside Top 3 highlights current-theme badge');

    // Hovering Avionics MFD previews without reordering recommended themes under pointer.
    const avionicsBtn = btns().find(b => b.dataset.preset === 'avionics')!;
    (avionicsBtn as unknown as { onpointerenter?: (e: { pointerType: string }) => void }).onpointerenter?.({ pointerType: 'mouse' });
    flushAllRaf();
    assert.deepEqual(recChips.map(c => c.dataset.themeId), [...RECOMMENDED_THEMES.machined], 'hovering a design NEVER reorders Best-for theme tiles');

    // Clicking Avionics MFD stages it, updates Best for Avionics MFD, and PRESERVES the current custom theme!
    avionicsBtn.click();
    assert.equal(avionicsBtn.getAttribute('aria-pressed'), 'true', 'clicking Avionics MFD stages it');
    assert.deepEqual(recChips.map(c => c.dataset.themeId), [...RECOMMENDED_THEMES.avionics], 'staging Avionics MFD updates Top-3 recommendations');
    assert.equal(themeBadge.dataset.outside, '1', 'staging a new design preserves previously selected custom theme');
    const secHead = pg.body.querySelector('.ls-theme-section .ls-sec-k')!;
    assert.ok(secHead.textContent.includes('Avionics MFD'), `theme heading shows Best for Avionics MFD: ${secHead.textContent}`);

    // 3. Grouped `More themes` menu exposes Automatic, Best for {design}, Accessibility, Your themes, All themes (all 26 + custom, zero duplicates) without bumping customRevision.
    const moreThemesBtn = pg.body.querySelector('.ls-theme-more')!;
    moreThemesBtn.click();
    assert.equal(themeKey(th.id), initialRevKey, 'opening More themes menu does not bump global customRevision');
    const openDropMenu = () => pg.body.querySelectorAll('.menu').find(m => !m.classList.contains('ls-inline-menu')) ?? null;
    const themeMenu = openDropMenu()!;
    assert.ok(themeMenu !== null, 'More themes menu opens inside studio');
    const headings = themeMenu.querySelectorAll('.menu-heading').map(h => h.textContent);
    assert.deepEqual(headings, ['Best for Avionics MFD', 'Accessibility', 'Your themes', 'All themes'], 'More themes menu uses canonical deduplicated groups');
    const menuItems = themeMenu.querySelectorAll('.menu-item');
    const menuIds = menuItems.map(i => i.dataset.id);
    // 1 auto + 26 built-ins + 1 custom + 1 action = 29 unique rows
    assert.equal(menuIds.length, 29, 'More themes menu contains Automatic + 26 built-ins + custom + action');
    assert.equal(new Set(menuIds).size, 29, 'More themes menu has zero duplicate theme entries');

    // 4. Long-press on backdrop while More themes is open closes ONLY the menu and keeps Studio + draft intact.
    const backdrop = pg.body.querySelector('.look-studio-backdrop')!;
    const pd = new FakeEvent('pointerdown', { bubbles: true });
    (pd as unknown as { composedPath(): unknown[] }).composedPath = () => [backdrop];
    for (const fn of [...(pg.listeners.get('pointerdown') ?? [])]) fn(pd);
    backdrop.click();
    assert.equal(isLookStudioOpen(), true, 'backdrop click after pointerdown with open menu keeps studio open');

    // Reopen More themes and verify first Escape closes menu first without closing Studio.
    moreThemesBtn.click();
    assert.ok(openDropMenu() !== null);
    pg.key('Escape');
    assert.equal(isLookStudioOpen(), true, 'first Escape closes More themes menu without closing studio');
    assert.equal(openDropMenu(), null, 'More themes menu dismissed on first Escape');

    // 5. Clicking a recommended theme stages it and clears outside-Top-3 badge.
    recChips[0]!.click();
    assert.equal(recChips[0]!.getAttribute('aria-pressed'), 'true', 'clicked recommended theme stages cleanly');
    assert.equal(themeBadge.dataset.outside, '0', 'staging a Top-3 theme clears outside-Top-3 highlight');

    // 6. Dirty customBtn and footer barCustBtn explicitly warn about Apply before launching external editors.
    const customBtn = pg.body.querySelector('.ls-custom-btn')!;
    assert.ok(customBtn.textContent.includes('Apply'), `dirty customBtn warns about commit: ${customBtn.textContent}`);
    const barCustBtn = pg.body.querySelector('.ls-foot .ls-bar-btn')!;
    assert.ok(barCustBtn.textContent.includes('Apply'), `dirty footer barCustBtn warns about commit: ${barCustBtn.textContent}`);

    // 7. Hovering philosophy heading routes cue into right stage caption strip and restores cleanly on leave.
    const descEl = pg.body.querySelector('.ls-design-desc')!;
    const prevDesc = descEl.textContent;
    const firstPhil = pg.body.querySelector('.ls-phil-name') as unknown as { onpointerenter?: (e: { pointerType: string }) => void; onpointerleave?: () => void };
    firstPhil.onpointerenter?.({ pointerType: 'mouse' });
    assert.ok(descEl.textContent.includes('Skeuomorphism —'), 'hovering philosophy label updates caption description');
    firstPhil.onpointerleave?.();
    assert.equal(descEl.textContent, prevDesc, 'leaving philosophy label restores active design description');

    // 8. Preview mode switch (`App` | `Panel` | `States & menu`) & `Sample data` badge work cleanly.
    const sampleBadge = pg.body.querySelector('.ls-sample-badge')!;
    assert.equal(sampleBadge.textContent, 'Sample data');
    const modeBtns = pg.body.querySelectorAll('.ls-mode-seg button');
    assert.deepEqual(modeBtns.map(b => b.dataset.mode), ['app', 'panel', 'states']);
    modeBtns[2]!.click();
    assert.equal(modeBtns[2]!.getAttribute('aria-pressed'), 'true');
    assert.equal(modeBtns[0]!.getAttribute('aria-pressed'), 'false');

    // 9. Hold to compare (pointer + keyboard Space + window blur) NEVER mutates staged state, store, or localStorage, and releases cleanly.
    const compareBtn = pg.body.querySelector('.ls-compare-btn') as unknown as FakeElement & {
      onpointerdown?: (e: { pointerType: string; button: number; pointerId: number }) => void;
      onpointerup?: (e: { pointerType: string }) => void;
      onkeydown?: (e: FakeEvent & { repeat?: boolean }) => void;
      onkeyup?: (e: FakeEvent) => void;
    };
    const captionState = pg.body.querySelector('.ls-caption-state')!;
    const captionName = pg.body.querySelector('.ls-caption-name')!;
    const draftCaption = captionName.textContent;
    const writesBeforeCompare = storageWrites;
    compareBtn.onpointerdown?.({ pointerType: 'mouse', button: 0, pointerId: 1 });
    assert.equal(captionState.dataset.comparing, '1', 'holding Compare displays Original caption indicator');
    assert.ok(captionName.textContent.includes('Machined Cockpit'), 'holding Compare displays committed appearance in caption');
    assert.equal(store.state.look.design, 'machined', 'Compare never mutates store');
    assert.equal(storageWrites, writesBeforeCompare, 'Compare never writes localStorage');
    compareBtn.onpointerup?.({ pointerType: 'mouse' });
    assert.equal(captionState.dataset.comparing, '0', 'releasing Compare restores draft caption indicator');
    assert.equal(captionName.textContent, draftCaption, 'releasing Compare restores staged Avionics draft immediately');
    assert.equal(avionicsBtn.getAttribute('aria-pressed'), 'true', 'Compare leaves staged Avionics design untouched');

    // Keyboard Space hold + window blur releases Compare safely without sticking.
    const kd = new FakeEvent('keydown', { key: ' ' });
    compareBtn.onkeydown?.(kd);
    assert.equal(captionState.dataset.comparing, '1', 'Space keydown enters Compare');
    fns.dispatchEvent(new Event('blur'));
    assert.equal(captionState.dataset.comparing, '0', 'window blur releases held Compare cleanly');

    // 10. Switch to Customize tab (preserving Style scroll position) -> 7 anatomy controls, 3x2 LED specimens, live glow sync, and modified dot!
    const scrollBox = pg.body.querySelector('.ls-inspector-scroll') as unknown as FakeElement & { scrollTop: number };
    scrollBox.scrollTop = 140;
    tabs[2]!.click();
    assert.equal(pg.body.querySelector('.ls-pane-style')!.hidden, true, 'Style pane hides on Customize tab');
    assert.equal(pg.body.querySelector('.ls-pane-customize')!.hidden, false, 'Customize pane shows on Customize tab');
    assert.equal(scrollBox.scrollTop, 0, 'Customize tab starts at its own saved scroll offset');

    const anatSegs = pg.body.querySelectorAll('.ls-anatomy-list .ls-seg');
    assert.equal(anatSegs.length, 7, 'Customize tab renders all 7 anatomy rails (LED, LED glow, Finish, Focus, Cap, FPS, Backlight)');
    for (const seg of anatSegs) {
      assert.ok(seg.classList.contains('plain'), 'every anatomy rail carries .plain');
      for (const b of seg.querySelectorAll('button')) assert.equal(b.dataset.tip, undefined, 'anatomy option button carries no floating tip');
    }

    const ledSeg = pg.body.querySelector('.ls-led-seg')!;
    const ledBtns = ledSeg.querySelectorAll('button');
    assert.equal(ledBtns.length, 6, 'LED style 3x2 grid has 6 options (Auto + 5 LED styles)');
    assert.equal(ledBtns[0]!.querySelector('.ls-led-ico'), null, 'Auto button stays clean without a duplicate LED icon');
    assert.equal(ledBtns[0]!.textContent, 'Auto');
    for (const [idx, kind, label] of [[1, 'jewel', 'Jewel'], [2, 'pill', 'Pill'], [3, 'square', 'Square'], [4, 'signal', 'Signal'], [5, 'badge', 'Badge']] as const) {
      const btn = ledBtns[idx]!;
      assert.ok(btn.classList.contains('ls-led-opt'), `${kind} button carries .ls-led-opt`);
      assert.equal(btn.dataset.ledSample, kind, `${kind} button tagged with data-led-sample`);
      assert.equal(btn.textContent, label, `${kind} button preserves clean label textContent`);
      const ico = btn.querySelector('.ls-led-ico');
      assert.ok(ico !== null && ico.dataset.ledSample === kind, `${kind} button renders miniature .ls-led-ico specimen`);
      assert.equal(ico!.getAttribute('aria-hidden'), 'true', `${kind} LED icon is decorative aria-hidden`);
    }
    // Avionics MFD defaults ledGlow to 'off' -> inline LED icons mirror resolved ledGlow without changing outer shell.
    assert.equal(ledSeg.dataset.ledGlow, 'off', 'inline LED specimens reflect resolved ledGlow=off on Avionics MFD');
    ledBtns[4]!.click(); // stage Signal LED
    assert.equal(tabs[2]!.dataset.modified, '1', 'staging an anatomy override lights Customize tab modified dot');

    // Switching back to Style restores Style scroll position!
    scrollBox.scrollTop = 95;
    tabs[0]!.click();
    assert.equal(scrollBox.scrollTop, 140, 'returning to Style tab restores its scroll position');

    // 11. Shift+Tab from the dialog root wraps cleanly to Apply (skipping hidden Customize tab buttons).
    const dialogRoot = pg.body.querySelector('.look-studio')!;
    const origOffsetParent = proto.offsetParent;
    proto.offsetParent = pg.body;
    try {
      dialogRoot.focus();
      pg.key('Tab', true);
      const applyBtn = btns().find(b => b.classList.contains('ls-apply-btn'))!;
      assert.equal(document.activeElement, applyBtn, 'Shift+Tab from dialog root wraps to Apply instead of escaping');
    } finally {
      if (origOffsetParent === undefined) delete proto.offsetParent; else proto.offsetParent = origOffsetParent;
    }

    // 12. Cancel discards staged changes without mutating live store.
    closeLookStudio();
    assert.equal(store.state.look.design, 'machined', 'Cancel leaves live store untouched');
    assert.equal(store.state.material, 'solid', 'Cancel leaves live material untouched');
    assert.deepEqual(calls, []);

    // 13. Responsive narrow (390x844) & short landscape (844x390) + touch Original/Draft toggle + Reset.
    window.innerWidth = 390;
    window.innerHeight = 844;
    const coarseMm = (q: string) => ({ matches: q.includes('coarse'), addEventListener() {}, removeEventListener() {} });
    (window as unknown as { matchMedia: typeof coarseMm }).matchMedia = coarseMm;
    (globalThis as unknown as { matchMedia: typeof coarseMm }).matchMedia = coarseMm;
    open();
    const narrowRoot = pg.body.querySelector('.look-studio')!;
    assert.equal(narrowRoot.dataset.lsLayout, 'narrow', '390x844 phone resolves to narrow layout');
    assert.equal(narrowRoot.dataset.lsTouch, '1', 'coarse touch flags touch targets');
    assert.equal(pg.body.querySelector('.ls-compare-btn')!.hidden, true, 'touch hides pointer Hold-to-compare button');
    assert.equal(pg.body.querySelector('.ls-compare-seg')!.hidden, false, 'touch shows explicit Draft/Original toggle');
    assert.ok(pg.body.querySelector('.panel-head .ls-compare-slot') !== null, 'narrow layout docks Compare control into header');
    const origToggleBtn = pg.body.querySelector('.ls-compare-seg button[data-compare="original"]')! as unknown as FakeElement & { disabled?: boolean };
    const draftToggleBtn = pg.body.querySelector('.ls-compare-seg button[data-compare="draft"]')!;
    assert.equal(origToggleBtn.disabled, true, 'Original compare toggle stays disabled until a change is staged');
    // Stage a design change on touch so Draft differs from Original.
    pg.body.querySelectorAll('.ls-pill').find(b => b.dataset.preset === 'avionics')!.click();
    assert.equal(origToggleBtn.disabled, false, 'staging a change enables Original compare toggle');
    origToggleBtn.click();
    assert.equal(pg.body.querySelector('.ls-caption-state')!.dataset.comparing, '1', 'tapping Original activates touch Compare');
    assert.equal(pg.body.querySelector('.ls-stage-canvas')!.dataset.comparing, '1', 'stage canvas reflects active Compare state');
    draftToggleBtn.click();
    assert.equal(pg.body.querySelector('.ls-caption-state')!.dataset.comparing, '0', 'tapping Draft exits touch Compare');
    assert.equal(pg.body.querySelector('.ls-stage-canvas')!.dataset.comparing, '0', 'stage canvas clears Compare state');

    // Resize to short landscape phone -> switches cleanly to side-by-side landscape layout.
    window.innerWidth = 844;
    window.innerHeight = 390;
    fns.dispatchEvent(new Event('resize'));
    assert.equal(narrowRoot.dataset.lsLayout, 'landscape', '844x390 phone resolves to side-by-side landscape layout');

    // Stage overrides, Reset restores defaults cleanly, then stage final choices and Apply atomically.
    pg.body.querySelectorAll('.ls-pill').find(b => b.dataset.preset === 'frosted')!.click();
    pg.body.querySelectorAll('.ls-surface-section .ls-seg button')[1]!.click(); // Glass
    pg.body.querySelector('.ls-tab[data-tab="customize"]')!.click();
    pg.body.querySelectorAll('.ls-led-seg button')[4]!.click(); // Signal
    assert.equal(pg.body.querySelector('.ls-tab[data-tab="customize"]')!.dataset.modified, '1');
    pg.body.querySelector('.ls-reset-btn')!.click();
    assert.equal(pg.body.querySelector('.ls-tab[data-tab="customize"]')!.dataset.modified, '0', 'Reset clears Customize modified dot');
    assert.equal(pg.body.querySelector('.ls-anat-row[data-anat="fps"] .ls-anat-val')!.dataset.custom, '0', 'Reset leaves the segmented FPS readout at its default, unmarked as custom');
    for (const [value, marker] of [['scope', '1'], ['stream', '0'], ['segment', '0']] as const) {
      pg.body.querySelector(`.ls-anat-row[data-anat="fps"] button[data-value="${value}"]`)!.click();
      assert.equal(pg.body.querySelector('.ls-anat-row[data-anat="fps"] .ls-anat-val')!.dataset.custom, marker, `FPS ${value}: readout custom marker is ${marker}`);
      assert.equal(pg.body.querySelector('.ls-tab[data-tab="customize"]')!.dataset.modified, marker, `FPS ${value}: Customize tab modified dot is ${marker}`);
    }

    pg.body.querySelector('.ls-tab[data-tab="style"]')!.click();
    pg.body.querySelectorAll('.ls-pill').find(b => b.dataset.preset === 'frosted')!.click();
    pg.body.querySelectorAll('.ls-surface-section .ls-seg button')[1]!.click(); // Glass
    pg.body.querySelectorAll('.ls-theme-chip')[0]!.click(); // signature theme for frosted ('mocha')
    pg.body.querySelector('.ls-apply-btn')!.click();
    assert.equal(isLookStudioOpen(), false, 'Apply closes Design Studio');
    assert.equal(store.state.look.design, 'frosted', 'Apply commits staged design');
    assert.equal(store.state.theme, RECOMMENDED_THEMES.frosted[0], 'Apply commits staged theme');
    assert.equal(store.state.material, 'glass', 'Apply commits staged Waves material atomically');
    assert.deepEqual(calls, ['apply'], 'onApplied callback fires once on commit');

    // 14. Sol B1 / B3 / M4 / M5 / N1 regressions:
    const fineMm = (q: string) => ({ matches: !q.includes('coarse'), addEventListener() {}, removeEventListener() {} });
    (window as unknown as { matchMedia: typeof fineMm }).matchMedia = fineMm;
    (globalThis as unknown as { matchMedia: typeof fineMm }).matchMedia = fineMm;
    window.innerWidth = 1100;
    window.innerHeight = 300;
    const storageMap = new Map<string, string>();
    let failWrites = false;
    (window as unknown as { localStorage: Storage }).localStorage = {
      get length() { return storageMap.size; },
      key: (i: number) => [...storageMap.keys()][i] ?? null,
      getItem: (k: string) => storageMap.get(k) ?? null,
      setItem: (k: string, v: string) => { if (failWrites) throw new Error('quota'); storageMap.set(k, v); },
      removeItem: (k: string) => { storageMap.delete(k); },
      clear: () => { storageMap.clear(); },
    };
    const themeA = newTheme('nightfall', [], s => `${s} A`, 10, () => 0.1, {
      look: { ...DEFAULT_LOOK, design: 'machined', fps: 'stream' },
      material: 'solid',
    })!;
    const themeB = newTheme('charcoal', [themeA], s => `${s} B`, 20, () => 0.2, {
      look: { ...DEFAULT_LOOK, design: 'linear', fps: 'scope' },
      material: 'glass',
    })!;
    assert.equal(storeCustomThemes([themeA, themeB]), true);
    registerCustomThemes([themeA, themeB]);
    store.set({ theme: themeA.id, themePicked: true, look: themeA.look!, material: 'solid' });

    const pendingFrames = new Map<number, FrameRequestCallback>();
    let rafSeq = 0;
    globalThis.requestAnimationFrame = cb => { const id = ++rafSeq; pendingFrames.set(id, cb); return id; };
    globalThis.cancelAnimationFrame = id => { pendingFrames.delete(id); };

    open();
    const shortRoot = pg.body.querySelector('.look-studio')!;
    assert.ok(parseInt(shortRoot.style.height, 10) <= 284, `1100x300 caps modal height inside viewport (got ${shortRoot.style.height})`);

    // Select custom theme B in More themes -> loads Linear + Scope + Glass (never overwrites with Theme A!)
    pg.body.querySelector('.ls-theme-more')!.click();
    const itemB = pg.body.querySelectorAll('.menu-item').find(el => el.dataset.id === themeB.id)!;
    itemB.click();

    // Click-only activation of Hold to compare toggles aria-pressed cleanly (Sol B3), even right after a keyboard hold.
    const holdBtn = pg.body.querySelector('.ls-compare-btn')! as unknown as FakeElement & { onkeydown?: (e: unknown) => void; onkeyup?: (e: unknown) => void };
    holdBtn.onkeydown?.({ key: ' ', repeat: false, preventDefault() {} });
    assert.equal(holdBtn.getAttribute('aria-pressed'), 'true', 'keyboard hold activates compare');
    holdBtn.onkeyup?.({ key: ' ', preventDefault() {} });
    assert.equal(holdBtn.getAttribute('aria-pressed'), 'false', 'keyboard release ends compare');
    await Promise.resolve();
    holdBtn.click();
    assert.equal(holdBtn.getAttribute('aria-pressed'), 'true', 'click-only Hold to compare activates compare even after keyboard hold');
    holdBtn.click();
    assert.equal(holdBtn.getAttribute('aria-pressed'), 'false', 'second click releases compare');

    // Storage refusal keeps Studio open and leaves live store untouched (Sol M5).
    failWrites = true;
    pg.body.querySelector('.ls-apply-btn')!.click();
    assert.equal(isLookStudioOpen(), true, 'Apply keeps Studio open when custom-theme write fails');
    assert.equal(store.state.theme, themeA.id, 'live store untouched on failed custom-theme persist');
    failWrites = false;

    // Now allow write and Apply -> Theme B preserves Linear/Scope/Glass on re-export (Sol B1).
    pg.body.querySelector('.ls-apply-btn')!.click();
    assert.equal(isLookStudioOpen(), false);
    assert.equal(store.state.theme, themeB.id);
    assert.equal(store.state.look.design, 'linear');
    assert.equal(store.state.look.fps, 'scope');
    assert.equal(store.state.material, 'glass');
    const reRead = importThemes(exportThemes(loadCustomThemes()));
    assert.ok('themes' in reRead);
    const savedB = reRead.themes.find(x => x.name === themeB.name)!;
    assert.equal(savedB.look?.design, 'linear');
    assert.equal(savedB.look?.fps, 'scope');
    assert.equal(savedB.material, 'glass');

    // Closing Studio with an active More-themes hover preview leaves 0 pending rAF callbacks (Sol N1).
    open();
    pg.body.querySelector('.ls-theme-more')!.click();
    const darkItem = pg.body.querySelectorAll('.menu-item').find(el => el.dataset.id === 'dark')! as unknown as { onfocus?: () => void };
    darkItem.onfocus?.();
    assert.ok(pendingFrames.size > 0);
    closeLookStudio();
    assert.equal(pendingFrames.size, 0, 'closing Studio cancels rAF and queues no extra frame');
  } finally {
    closeLookStudio();
    dismissToast();
    document.createElement = origCreate;
    if (origGetRootNode === undefined) delete proto.getRootNode; else proto.getRootNode = origGetRootNode;
    delete proto.offsetHeight; delete proto.offsetWidth; delete proto.clientWidth;
    globalThis.requestAnimationFrame = origRaf;
    globalThis.cancelAnimationFrame = origCancelRaf;
    globalThis.getComputedStyle = origGcs;
    globalThis.performance = origPerf;
    globalThis.matchMedia = origMatchMedia;
    globalThis.window = origWindow;
    teardown();
  }
});

test('5 canonical design philosophies (Material, Neumorphism, Glassmorphism, Skeuomorphism, Flat) pass 26-theme WCAG contrast and 1-2+ layer deep CSS coverage', () => {
  const chrome = fs.readFileSync('src/app/chrome.css', 'utf8');
  const studioCss = fs.readFileSync('src/app/chrome/studio.css', 'utf8');
  const studioTs = fs.readFileSync('src/app/look-studio.ts', 'utf8');

  // Exhaustive contrast audit across all 26 built-in themes for Material, Neumorphism, and Glassmorphism resting & latched surfaces.
  for (const tid of THEME_ORDER) {
    const p = PALETTES[tid]!;
    const c = chromeFor(p);
    // Material Paper & Surface tonal container latched face: mix(panel, ui, 0.18)
    assert.ok(contrastRatio(p.text, mixHex(p.panel, p.ui, 0.18)) >= 4.5, `${tid}: Material text on tonal latched surface`);
    // Neumorphism matte substrate & concave latched surface: light mix(line, face, 0.64), dark mix(panel, face, 0.78)
    const neuBg = p.dark ? mixHex(p.panel, c.face, 0.78) : mixHex(p.line, c.face, 0.64);
    assert.ok(contrastRatio(p.text, neuBg) >= 4.5, `${tid}: Neumorphism text on matte substrate (${contrastRatio(p.text, neuBg).toFixed(2)})`);
    assert.ok(contrastRatio(p.text, mixHex(neuBg, p.ui, 0.14)) >= 4.5, `${tid}: Neumorphism text on concave latched key`);
    // Glassmorphism worst-case composite over page bg (72% panel + 28% bg) & latched overlay (24% ui)
    const glBase = mixHex(p.bg, p.panel, 0.72);
    assert.ok(contrastRatio(p.text, glBase) >= 4.5, `${tid}: Glassmorphism text on frosted composite surface`);
    assert.ok(contrastRatio(p.text, mixHex(glBase, p.ui, 0.24)) >= 4.5, `${tid}: Glassmorphism text on frosted latched key`);
  }

  // All 3 newly introduced philosophies & their 6 representatives are wired in chrome.css with deep 1-2+ layer coverage.
  for (const token of [
    'data-philosophy="material"', 'data-design="matcard"',
    'data-philosophy="neumorphism"', 'data-design="neupress"',
    'data-philosophy="glassmorphism"', 'data-design="acrylic"',
    'data-finish="flat"][data-finish-custom="1"]',
    'data-finish="machined"][data-finish-custom="1"]',
    ':root[data-philosophy="glassmorphism"]:not([data-frame="bevel"]) .look-studio::before',
  ]) {
    assert.ok(chrome.includes(token), `chrome.css defines ${token}`);
  }
  // All 14 signature design DNA emblems live in chrome/studio.css.
  for (const id of DESIGN_IDS) {
    assert.ok(studioCss.includes(`.ls-pill[data-preset="${id}"]::before`), `studio.css defines ${id} emblem`);
  }

  // Deep-layer UI surfaces styled across all 5 philosophies (panels, popovers, dialogs, switches, range sliders, inputs, bar-editor, map tools).
  for (const deepSelector of ['.lv-pop', 'dialog.coins', 'dialog.guide', '.bar-editor', '.replay-bar', '.draw-rail', 'input[type="range"]::-webkit-slider-thumb', 'input[type="range"]::-moz-range-thumb', '.lv-sw']) {
    const count = chrome.split(deepSelector).length - 1;
    assert.ok(count >= 4, `deep selector ${deepSelector} is styled across philosophies (${count} occurrences)`);
  }

  // Glassmorphism never puts backdrop-filter directly on .look-studio (uses ::before so openMenu fixed dropdowns stay anchored to viewport).
  const glassStudioIdx = chrome.indexOf(':where([data-philosophy="glassmorphism"]:not([data-frame="bevel"])) .look-studio {');
  const glassStudioEnd = chrome.indexOf('}', glassStudioIdx);
  assert.ok(glassStudioIdx > 0 && !chrome.slice(glassStudioIdx, glassStudioEnd).includes('backdrop-filter'), 'Glassmorphism keeps backdrop-filter off .look-studio itself');

  assert.ok(studioTs.includes('for (const phil of PHILOSOPHIES)'), 'Design Studio renders all 5 canonical philosophy headings');
});

test('deep-layer CSS cascade invariants: Glassmorphism tooltip contrast, Waves harmony, close/replay/compact specificity, late CSS overrides, and Bevel .lv-sw/.lv-box', () => {
  const chrome = fs.readFileSync('src/app/chrome.css', 'utf8');
  const studioCss = fs.readFileSync('src/app/chrome/studio.css', 'utf8');

  // 1. Glassmorphism frosted .tip / .toast / .shot-toast / .map-said must explicitly set color: var(--text) (never inherit invisible 1:1 var(--bg) or #f2f4f7).
  const glFloatIdx = chrome.indexOf(':where([data-philosophy="glassmorphism"]:not([data-frame="bevel"])) :is(.panel:not(.look-studio), .lv-pop, .menu,');
  const glFloatEnd = chrome.indexOf('}', glFloatIdx);
  assert.ok(glFloatIdx > 0, 'Glassmorphism floating surface rule present');
  const glFloatBlock = chrome.slice(glFloatIdx, glFloatEnd);
  assert.ok(glFloatBlock.includes('.tip') && glFloatBlock.includes('.toast') && glFloatBlock.includes('.shot-toast') && glFloatBlock.includes('.map-said'), 'Glassmorphism styles .tip, .toast, .shot-toast, and .map-said');
  assert.ok(glFloatBlock.includes('color: var(--text);'), 'Glassmorphism floating rule sets explicit high-contrast color: var(--text)');

  // 2. Waves (data-material="glass" & .ls-scope[data-ls-glass="1"]) harmonizes with Glassmorphism & Neumorphism without clobbering .look-studio or stacking double blur.
  assert.ok(chrome.includes('html[data-material="glass"][data-philosophy="glassmorphism"]:not([data-frame="bevel"]) :is(.panel:not(.look-studio), .menu):not(.glass-over)'), 'Waves + Glassmorphism avoids stacking backdrop-filter over transparent WebGL glass panels');
  assert.ok(chrome.includes('html[data-material="glass"][data-philosophy="glassmorphism"]:not([data-frame="bevel"]) .look-studio'), 'Waves + Glassmorphism keeps .look-studio transparent over ::before frost');
  assert.ok(studioCss.includes('.ls-scope[data-ls-glass="1"][data-philosophy="glassmorphism"]:not([data-frame="bevel"]) .look-studio'), 'Design Studio outer shell keeps Glassmorphism ::before frost visible');
  assert.ok(chrome.includes('html[data-material="glass"][data-philosophy="neumorphism"]:not([data-frame="bevel"]) :is(.look-studio, .look-studio .menu, .look-studio .ls-inline-panel)'), 'Waves + Neumorphism preserves --neu-bg inside Design Studio');

  // 3. Close buttons match base (0,3,0) specificity via .panel .srow .x across Material Paper, Neumorphism, Glassmorphism, and Precision.
  assert.ok(chrome.includes(':where([data-design="material"]:not([data-frame="bevel"])) :is(.panel-x, .guide-x, .notice-close, .panel .srow .x, .sheet-x, button.help)'), 'Material Paper round close keys beat base (0,3,0)');
  assert.ok(chrome.includes(':where([data-philosophy="neumorphism"]:not([data-frame="bevel"])) :is(.panel-x, .guide-x, .notice-close, .panel .srow .x, .sheet-x, .pane-more,'), 'Neumorphism close & pane keys beat base (0,3,0)');
  assert.ok(chrome.includes(':where([data-philosophy="glassmorphism"]:not([data-frame="bevel"])) :is(.panel-x, .guide-x, .notice-close, .panel .srow .x, .sheet-x, .pane-more,'), 'Glassmorphism close & pane keys beat base (0,3,0)');

  // 4. Replay bar rules use full .pane.heat .replay-bar (0,3,0) specificity across all philosophies (matching styles.css:1907).
  assert.ok((chrome.split('.pane.heat .replay-bar').length - 1) >= 8, 'all philosophies match .pane.heat .replay-bar (0,3,0) specificity');

  // 5. Compact bottom-sheet rules attach html[data-bar="compact"] to the root (never nested inside :where([data-philosophy=...])!) and exclude .look-studio & .ls-inline-panel.
  assert.ok(!chrome.includes(':is(.sheet, .lv-sheet, html[data-bar="compact"]'), 'no invalid descendant html[data-bar="compact"] inside root :where()');
  for (const phil of ['material', 'neumorphism', 'glassmorphism']) {
    assert.ok(chrome.includes(`html[data-bar="compact"]:where([data-philosophy="${phil}"]:not([data-frame="bevel"])) :is(.panel:not(.look-studio, .ls-inline-panel), .menu:not(.ls-inline-menu))`), `${phil} compact bottom sheets beat mobile.css (0,2,1)`);
  }

  // 6. Bevel styles .lv-sw and .lv-box inside Liq levels popovers/panels as Win95 sunken checkboxes, and late CSS surfaces (.pos-inspector, .data-panel, .lb-steps th.lb-st) are covered.
  assert.ok(chrome.includes(':root[data-frame="bevel"] .lv-sw {') && chrome.includes(':root[data-frame="bevel"] .lv-box {'), 'Bevel turns Liq levels .lv-sw and .lv-box into Win95 sunken checkboxes');
  assert.ok((chrome.split('.pos-inspector').length - 1) >= 8, '.pos-inspector styled across all 5 philosophies above late-imported positions.css');
  assert.ok(chrome.includes(':root[data-philosophy="neumorphism"]:not([data-frame="bevel"]) .lb-steps th.lb-st'), 'Neumorphism overrides opaque --panel sticky header in late-imported liq-band.css');
  assert.ok(chrome.includes(':root[data-philosophy="glassmorphism"]:not([data-frame="bevel"]) .lb-steps th.lb-st'), 'Glassmorphism overrides opaque --panel sticky header in late-imported liq-band.css');
  assert.ok(chrome.includes('.keylevel-grid:not(.anchor-grid) label') && !chrome.includes('.anchor-grid label) > input[type="checkbox"]'), 'custom philosophy checkboxes preserve per-line accentColor on .anchor-grid');

  // 7. Amber Phosphor keycap refinement is scoped away from Material/Neumorphism/Glassmorphism/Flat.
  assert.ok(chrome.includes(':where([data-theme-id="amber"]:is([data-design="machined"], [data-design="neows"], [data-design="baseline"]):not([data-frame="bevel"]))'), 'Amber Phosphor machined bevel does not clobber Material/Neumorphism/Glassmorphism/Flat');
});

test('Sounds & Waves LED flicker, compact select alignment, statusbar clearance, light Glass .tip, Neumorphism input focus, and Bevel .lv-pop padding invariants', () => {
  const chrome = fs.readFileSync('src/app/chrome.css', 'utf8');
  const styles = fs.readFileSync('src/app/styles.css', 'utf8');
  const mobile = fs.readFileSync('src/app/mobile.css', 'utf8');
  const uiTs = fs.readFileSync('src/app/ui.ts', 'utf8');
  const mainTs = fs.readFileSync('src/app/main.ts', 'utf8');
  const toolbarTs = fs.readFileSync('src/app/toolbar.ts', 'utf8');

  // 1. Bevel .sound-btn.flash and .glass-btn.flash NEVER swap the green phosphor LED into a white checkmark on navy; both flicker brighter instead.
  const bevelFlashIdx = chrome.indexOf(':root[data-frame="bevel"] .sound-btn.flash::before');
  const bevelFlashEnd = chrome.indexOf('}', bevelFlashIdx);
  assert.ok(bevelFlashIdx > 0, 'Bevel flash rule present');
  const bevelFlashBlock = chrome.slice(bevelFlashIdx, bevelFlashEnd);
  assert.ok(bevelFlashBlock.includes(':root[data-frame="bevel"] .led-btn.sound-btn.flash::before'), 'Bevel flash includes (0,5,1) selector for compact specificity');
  assert.ok(bevelFlashBlock.includes(':root[data-frame="bevel"] .glass-btn.flash::before') && bevelFlashBlock.includes(':root[data-frame="bevel"] .led-btn.glass-btn.flash::before'), 'Bevel flash covers Waves LED (.glass-btn.flash)');
  assert.ok(!bevelFlashBlock.includes('bv-check-white') && !bevelFlashBlock.includes('var(--bar)'), 'Bevel flash never swaps LED into white checkmark on navy');
  assert.ok(bevelFlashBlock.includes('led-flicker 340ms ease-out forwards'), 'Bevel flash animates LED brightness flicker with forwards fill');

  const squareFlashIdx = chrome.indexOf(':root[data-frame="bevel"][data-led="square"]:not([data-bar="compact"]) .led-btn.sound-btn.flash::before');
  const squareFlashEnd = chrome.indexOf('}', squareFlashIdx);
  assert.ok(squareFlashIdx > 0, 'Bevel square LED anatomy flash rule present');
  const squareFlashBlock = chrome.slice(squareFlashIdx, squareFlashEnd);
  assert.ok(squareFlashBlock.includes('.led-btn.glass-btn.flash::before'), 'Bevel square LED anatomy flash covers Waves LED');
  assert.ok(!squareFlashBlock.includes('bv-check-white') && !squareFlashBlock.includes('var(--bar)'), 'Bevel square LED anatomy flash never swaps LED into white checkmark');
  assert.ok(squareFlashBlock.includes('led-flicker 340ms ease-out forwards'), 'Bevel square LED anatomy flash holds end-frame cleanly');
  assert.ok(styles.includes('@keyframes led-flicker') && styles.includes('@keyframes led-flicker-alt') && styles.includes('.glass-btn.flash::before'), 'styles.css defines paired led-flicker/led-flicker-alt keyframes and .glass-btn.flash');
  assert.ok(styles.includes(':root[data-theme="light"] { --flash-bright: 0.28; --flash-sat: 0.34; }'), 'light themes calibrate LED flash brightness to avoid pastel washout');
  assert.ok(chrome.includes('animation-name: led-flicker-alt;'), 'chrome.css supports zero-reflow companion keyframe restart');
  assert.ok(mobile.includes('.waves-btn[data-state="on"].flash .waves-ico') && mobile.includes('.waves-btn[data-state="on"].flash[data-flash="b"] .waves-ico'), 'mobile compact Waves button flickers and re-triggers cleanly on live waves');
  assert.ok(mainTs.includes('glass.onWave = strength => toolbar.flashWaves(strength);'), 'main.ts wires UiGlass.onWave to Toolbar.flashWaves');
  assert.ok(toolbarTs.includes('flashWaves(strength = 1): void') && toolbarTs.includes('dataset.flash ='), 'Toolbar exposes flashWaves and toggles data-flash phase for back-to-back alerts/waves');

  // 2. Compact/mobile <select>, .size-menu, and Bevel <select> suppress native dropdown arrows cleanly.
  assert.ok(mobile.includes('html[data-bar="compact"]:not([data-frame="bevel"]) .panel .field > select { -webkit-appearance: none; -moz-appearance: none; appearance: none; background-image: none; padding-right: 44px; }'), 'compact panel select strips native arrow cleanly');
  assert.ok(mobile.includes('html[data-bar="compact"]:not([data-frame="bevel"]) .panel .field > select::picker-icon { display: none; }'), 'compact panel select suppresses Chromium ::picker-icon');
  assert.ok(mobile.includes('html[data-bar="compact"]:not([data-frame="bevel"]) .panel .size-ctl .size-menu::picker-icon { display: none; }'), 'compact size-menu suppresses Chromium ::picker-icon');
  assert.ok(styles.includes(':root:not([data-frame="bevel"]) .size-ctl .size-menu::picker-icon { display: none; }'), 'desktop size-menu suppresses Chromium ::picker-icon');
  assert.ok(chrome.includes(':where([data-frame="bevel"]) select::picker-icon { display: none; }'), 'Bevel select suppresses Chromium ::picker-icon');
  assert.ok(mobile.includes('html[data-bar="compact"]:not([data-frame="bevel"]) .panel .field.pin-field:has(> select) { grid-template-rows: auto auto; }'), 'stacked .pin-field declares explicit grid rows for chevron containing block');
  assert.ok(mobile.includes('html[data-bar="compact"]:not([data-frame="bevel"]) .panel .field.pin-field:has(> select)::after { grid-area: 2 / 1 / 3 / 2; right: 13px; }'), 'stacked .pin-field select chevron aligns inside row 2');
  assert.ok(mobile.includes('html[data-bar="compact"]:not([data-frame="bevel"]) .panel .field:not(.pin-field):has(> select) { grid-template-rows: auto; }'), 'side-by-side .field declares explicit grid row for chevron containing block');
  assert.ok(mobile.includes('html[data-bar="compact"]:not([data-frame="bevel"]) .panel .field:not(.pin-field):has(> select)::after { grid-area: 1 / 2 / 2 / 3; right: 13px; }'), 'side-by-side .field select chevron aligns inside column 2');
  assert.ok(styles.includes(':root:not([data-frame="bevel"]):not([data-bar="compact"]) .panel :is(select, input[type="text"], input[type="number"], .size-value) { height: 26px; min-height: 26px; }'), 'desktop 26px panel select height does not crush compact mobile 40px touch selects');

  // 3. Floating .panel clamps above visible .statusbar via floatingView.
  assert.ok(uiTs.includes("document.querySelector<HTMLElement>('.statusbar:not(.status-measure)')") && uiTs.includes('floatingView(win,'), 'ui.ts clamps floating panels cleanly above visible desktop .statusbar');

  // 4. Light Glassmorphism .tip opacity, Neumorphism soft rounded input focus, and Bevel .lv-pop breathing room.
  const glassTipIdx = chrome.indexOf(':root[data-philosophy="glassmorphism"][data-theme="light"]:not([data-frame="bevel"]) .tip');
  const glassBaseIdx = chrome.indexOf(':where([data-philosophy="glassmorphism"]:not([data-frame="bevel"])) :is(.panel:not(.look-studio),');
  assert.ok(glassTipIdx > glassBaseIdx && glassBaseIdx > 0, 'light Glassmorphism .tip uses :root[...] specificity (0,5,0) after base glass rule (0,3,0)');
  assert.ok(chrome.slice(glassTipIdx, chrome.indexOf('}', glassTipIdx)).includes('var(--panel) 89%, transparent'), 'light Glassmorphism .tip raises backdrop opacity to ~89%');
  const neuFocusIdx = chrome.indexOf(':root[data-philosophy="neumorphism"]:not([data-frame="bevel"]) :is(input[type="number"], input[type="text"], input[type="search"]');
  assert.ok(neuFocusIdx > 0 && chrome.slice(neuFocusIdx, chrome.indexOf('}', neuFocusIdx)).includes('outline: none;'), 'Neumorphism softens focused search/text/number/time inputs with rounded shadow ring');
  assert.ok(chrome.includes(':where([data-frame="bevel"]) .lv-pop-body { padding: 10px 12px 16px; }') && chrome.includes(':where([data-frame="bevel"]) .lv-views { gap: 6px; }'), 'Bevel .lv-pop adds bottom padding and compare-group button spacing');
});

test('inline LED STYLE specimens, distinct Flat vs Machined finishes, and Astra Cockpit Theory illumination upgrades satisfy WCAG >= 4.5:1 across all 26 palettes', () => {
  const chrome = fs.readFileSync('src/app/chrome.css', 'utf8');
  const studioCss = fs.readFileSync('src/app/chrome/studio.css', 'utf8');
  const studioTs = fs.readFileSync('src/app/look-studio.ts', 'utf8');

  // 1. Inline LED STYLE specimens in studio.css & look-studio.ts (with live candidate data-led-glow sync).
  for (const kind of ['jewel', 'pill', 'square', 'signal', 'badge'] as const) {
    assert.ok(studioCss.includes(`.look-studio .ls-led-ico[data-led-sample="${kind}"]`), `studio.css defines inline ${kind} LED specimen`);
  }
  const jewelIcoIdx = studioCss.indexOf('.look-studio .ls-led-ico[data-led-sample="jewel"]');
  const squareIcoIdx = studioCss.indexOf('.look-studio .ls-led-ico[data-led-sample="square"]');
  const flatNoGlowIdx = studioCss.indexOf('.look-studio .ls-led-seg[data-led-glow="off"] .ls-led-ico[data-led-sample]');
  assert.ok(flatNoGlowIdx > squareIcoIdx && squareIcoIdx > jewelIcoIdx && jewelIcoIdx > 0, 'LED glow-off specimen rule sits after jewel/pill/square/signal/badge');
  assert.ok(studioCss.slice(squareIcoIdx, studioCss.indexOf('}', squareIcoIdx)).includes('0 0 3px'), 'inline square LED specimen includes matching phosphor glow when enabled');
  assert.ok(chrome.includes(':root[data-led="square"]:not([data-frame="bevel"]):not([data-bar="compact"]) .led-btn[data-state="on"]::before') && chrome.includes('0 0 4px color-mix(in srgb, var(--bid) 38%, transparent)'), 'non-bevel square LED has phosphor outer glow matching other LED styles');
  assert.ok(chrome.includes(':root[data-frame="bevel"][data-led="square"][data-led-glow="on"]'), 'bevel square LED supports explicit LED glow On');
  assert.equal(resolveLook(PALETTES.dark!, { ...DEFAULT_LOOK, design: 'vellum' }).ledGlow, 'off', 'Vellum Drafting defaults LED glow to off');
  assert.equal(resolveLook(PALETTES.dark!, { ...DEFAULT_LOOK, design: 'vellum', ledGlow: 'on' }).ledGlow, 'on', 'explicit ledGlow=on enables LED glow on Flat designs');
  assert.equal(resolveLook(PALETTES.dark!, { ...DEFAULT_LOOK, design: 'retro95', ledGlow: 'off' }).ledGlow, 'off', 'explicit ledGlow=off extinguishes LED glow on Retro 95');
  assert.ok(chrome.includes(':root[data-frame="bevel"] :is(.sound-btn, .notify-btn, .led-btn)[data-state="locked"]::before'), 'Bevel locked LED rule matches .led-btn specimen');
  assert.ok(chrome.includes(':where([data-design="acrylic"]:not([data-frame="bevel"])) :is(.panel, .sheet) .switch i'), 'Smoked Acrylic switch/slider geometry mirrored in chrome.css');
  assert.ok(chrome.includes(':root[data-design="neupress"]') && chrome.slice(chrome.indexOf(':root[data-design="neupress"]'), chrome.indexOf('}', chrome.indexOf(':root[data-design="neupress"]'))).includes('--neu-float:'), 'Tactile Ceramic defines tight chamfered --neu-float');
  assert.ok(chrome.includes(':root[data-focus="ring"] :is(input, a):focus-visible'), 'data-focus styles extend to inputs and links');
  assert.ok(chrome.includes('.toolbar .deck select:where(:not(:disabled))'), 'data-backlight illuminates inline toolbar select controls');
  assert.ok(studioTs.includes('${displaySnap.look.ledGlow}'), 'flushPreview cache key includes look.ledGlow');
  assert.ok(studioCss.includes(':root[data-theme="light"] .look-studio .ls-led-ico[data-led-sample="badge"]'), 'inline Badge specimen calibrates light-theme contrast');
  assert.ok(studioCss.includes(':where([data-frame="textmode"]) .look-studio .ls-seg > button.on .ls-led-ico'), 'inline LED specimens stay legible on Textmode inverse latched keys');
  assert.ok(studioCss.includes(':root[data-theme="dark"][data-backlight]:not([data-backlight="off"]) .look-studio .ls-led-ico'), 'inline LED specimens suppress backlight text-shadow bleed');
  assert.ok(studioTs.includes("'ls-led-seg'"), 'look-studio tags LED segmented rail');

  // 2. Button finish: Flat vs Machined are unmistakably distinct with disciplined (0,4,0) specificity.
  const flatFinishIdx = chrome.indexOf(':root[data-finish="flat"][data-finish-custom="1"]:not([data-frame="bevel"]) :where(');
  const machDarkIdx = chrome.indexOf(':root[data-finish="machined"]:where([data-finish="machined"][data-finish-custom="1"], [data-design="machined"], [data-design="neows"])[data-theme="dark"]:not([data-frame="bevel"]) :where(');
  const machLightIdx = chrome.indexOf(':root[data-finish="machined"]:where([data-finish="machined"][data-finish-custom="1"], [data-design="machined"], [data-design="neows"])[data-theme="light"]:not([data-frame="bevel"]) :where(');
  const machActiveIdx = chrome.indexOf(':root[data-finish="machined"]:where([data-finish="machined"][data-finish-custom="1"], [data-design="machined"], [data-design="neows"]):not([data-frame="bevel"]) button:active:where(');
  const bracketsIdx = chrome.indexOf(':root[data-focus="brackets"][data-finish] :is(button, select, summary):focus-visible');
  assert.ok(flatFinishIdx > 0 && machDarkIdx > flatFinishIdx && machLightIdx > machDarkIdx && machActiveIdx > machLightIdx, 'Flat, Machined dark/light (0,4,0), and Machined :active (0,4,1) are ordered with clean specificity');
  assert.ok(bracketsIdx > machActiveIdx, 'Focus Brackets (0,4,1)/(0,5,0) sits after Flat/Machined finishes so corner brackets are never wiped out');
  const flatFinishBlock = chrome.slice(flatFinishIdx, chrome.indexOf('}', flatFinishIdx));
  assert.ok(flatFinishBlock.includes('background-image: none;') && flatFinishBlock.includes('box-shadow: none;'), 'Flat finish strips both gradients and shadows to pure 2D matte');
  assert.ok(flatFinishBlock.includes('.split > .split-cfg:not(:hover, .open)'), 'Flat finish also flattens split settings end-cap');
  assert.ok(flatFinishBlock.includes(':not(.on, .open,'), 'Flat finish preserves .open perimeter collars');
  const machDarkBlock = chrome.slice(machDarkIdx, chrome.indexOf('}', machDarkIdx));
  const machLightBlock = chrome.slice(machLightIdx, chrome.indexOf('}', machLightIdx));
  assert.ok(machDarkBlock.includes(':not(.on, .open,') && machLightBlock.includes(':not(.on, .open,'), 'Machined dark/light finish excludes .open so Neo-Workstation & Smoked Acrylic open collars survive');
  assert.ok(machDarkBlock.includes('background-image: linear-gradient(180deg,') && machDarkBlock.includes('inset 0 1px 0') && machDarkBlock.includes('inset 0 -1.5px 0'), 'Dark Machined finish applies CNC crown gradient + specular top + milled undercut');
  assert.ok(machLightBlock.includes('background-image: linear-gradient(180deg,') && machLightBlock.includes('inset 0 1px 0 #ffffff'), 'Light Machined finish uses crisp white specular catchlight (never inverted dark --text)');

  // 3. Astra Cockpit Theory illumination refinements.
  assert.ok(chrome.includes(':where([data-design="machined"][data-frame="editor"][data-theme="dark"][data-finish="machined"]:not([data-material="glass"], [data-ls-glass="1"])) .toolbar .deck'), 'Machined Cockpit applies dark eyebrow floodlight deck wash');
  assert.ok(chrome.includes(':where([data-design="acrylic"]:not([data-material="glass"], [data-frame="bevel"])) .toolbar .deck'), 'Smoked Acrylic applies edge-lit light-plate inset side catchlights');
  assert.ok(chrome.includes(':where([data-design="neows"]:not([data-frame="bevel"])) button.open:where(:not(.on))'), 'Neo-Workstation outlines explicitly open controls with zero-blur perimeter');
  const glassOpenIdx = chrome.indexOf(':where([data-philosophy="glassmorphism"]:not([data-frame="bevel"])) button.open:where(:not(.on))');
  const acrylicOpenIdx = chrome.indexOf(':where([data-design="acrylic"]:not([data-frame="bevel"])) button.open:where(:not(.on))');
  assert.ok(glassOpenIdx > 0 && acrylicOpenIdx > glassOpenIdx, 'Smoked Acrylic button.open perimeter halo appears AFTER generic Glassmorphism button.open so equal (0,1,1) specificity wins');
  assert.ok(chrome.includes(':root[data-design="avionics"][data-led="badge"]:not([data-bar="compact"]) .led-btn[data-state="off"]::before'), 'Avionics MFD extinguishes idle OFF badge text (dead-front annunciator)');
  assert.ok(chrome.includes('content: "WAIT";'), 'Badge annunciator distinguishes running/waiting scripts (WAIT) from locked warnings (WARN)');
  assert.ok(!chrome.includes('rgba(255, 255, 255, .10) 0 46%, transparent 50%'), 'Badge annunciator drops muddy glossy wash behind 7px lettering');
  assert.ok(chrome.includes('--bl-shadow-idle: none;') && chrome.includes(':root[data-theme="dark"][data-backlight]:not([data-backlight="off"]):is([data-design="precision"], [data-design="avionics"], [data-design="vellum"])'), 'Korry backlight keeps idle scatter zero and flat designs strictly glow-free');

  // 4. Exhaustive 26-theme WCAG >= 4.5:1 audit for Machined finish crown gradient, dark Machined eyebrow wash, and upgraded dark/light Badge annunciators.
  for (const tid of THEME_ORDER) {
    const p = PALETTES[tid]!;
    const c = chromeFor(p);
    if (p.dark) {
      assert.ok(contrastRatio(p.text, mixHex(c.face, '#ffffff', 0.10)) >= 4.5, `${tid}: dark Machined top crown contrast`);
      assert.ok(contrastRatio(p.text, mixHex(c.face, '#000000', 0.18)) >= 4.5, `${tid}: dark Machined bottom crown contrast`);
      const deckBase = mixHex(c.face, p.bg, 0.24);
      const eyebrowTop = mixHex(deckBase, c.hi, 0.12);
      const deckLegend = mixHex(p.muted, p.text, 0.72);
      assert.ok(contrastRatio(deckLegend, eyebrowTop) >= 6.0, `${tid}: dark Machined eyebrow legend contrast`);
      assert.ok(contrastRatio(p.muted, eyebrowTop) >= 4.5, `${tid}: dark Machined eyebrow muted contrast`);
      for (const [stateName, col] of [['LIVE', p.bid], ['WARN', c.caution], ['ERR', p.ask]] as const) {
        assert.ok(contrastRatio(p.text, mixHex(c.well, col, 0.14)) >= 4.5, `${tid}: dark ${stateName} badge >= 4.5:1`);
      }
    } else {
      assert.ok(contrastRatio(p.text, mixHex(c.face, '#ffffff', 0.78)) >= 4.5, `${tid}: light Machined top crown contrast`);
      assert.ok(contrastRatio(p.text, mixHex(c.face, c.lo, 0.42)) >= 4.5, `${tid}: light Machined bottom crown contrast`);
      assert.ok(contrastRatio('#ffffff', mixHex(p.bid, '#000000', 0.28)) >= 4.5, `${tid}: light LIVE badge >= 4.5:1`);
      assert.ok(contrastRatio('#ffffff', c.caution) >= 4.5, `${tid}: light WARN badge >= 4.5:1`);
      assert.ok(contrastRatio('#ffffff', mixHex(p.ask, '#000000', 0.18)) >= 4.5, `${tid}: light ERR badge >= 4.5:1`);
    }
  }
});

test('Design Studio Customize FOCUS RING live preview activates across App/Panel/States, survives diagonal sweep to Hold to compare, and clears cleanly', () => {
  const pg = new FakePage();
  const teardown = pg.install();
  const scheduled = new Map<number, FrameRequestCallback>();
  let nextRaf = 0;
  const fns = new EventTarget();
  const origWindow = globalThis.window;
  const origMatchMedia = globalThis.matchMedia;
  const origRaf = globalThis.requestAnimationFrame;
  const origCancelRaf = globalThis.cancelAnimationFrame;
  const origGcs = globalThis.getComputedStyle;
  const origPerf = globalThis.performance;
  const origCreate = document.createElement;
  const proto = FakeElement.prototype as unknown as Record<string, unknown>;
  const origGetRootNode = proto.getRootNode;

  try {
    Object.assign(window, {
      addEventListener: fns.addEventListener.bind(fns),
      removeEventListener: fns.removeEventListener.bind(fns),
    });
    const fineMm = (q: string) => ({ matches: !q.includes('coarse'), addEventListener() {}, removeEventListener() {} });
    (window as unknown as { matchMedia: typeof fineMm }).matchMedia = fineMm;
    (globalThis as unknown as { matchMedia: typeof fineMm }).matchMedia = fineMm;
    Object.assign(globalThis, {
      requestAnimationFrame: (fn: FrameRequestCallback) => { scheduled.set(++nextRaf, fn); return nextRaf; },
      cancelAnimationFrame: (id: number) => { scheduled.delete(id); },
      getComputedStyle: () => ({ getPropertyValue: () => '', borderLeftWidth: '1', borderRightWidth: '1' }),
      performance: { now: () => 1000 },
    });
    proto.getRootNode = () => document;
    document.createElement = ((tag: string) => {
      const n = new FakeElement(tag.toUpperCase());
      Object.assign(n.style, { removeProperty: (p: string) => { delete n.style[p]; } });
      return n;
    }) as unknown as typeof document.createElement;

    const anchor = document.createElement('button');
    document.body.append(anchor);
    const state = initialState();
    state.theme = 'nightfall';
    state.themePicked = true;
    state.look = { ...DEFAULT_LOOK }; // machined -> auto focus resolves to 'ring'
    state.material = 'solid';
    const store = new Store(state);

    openLookStudio(anchor, store, {
      onApplied: () => {},
      onEditCustomTheme: () => {},
      onCustomizeBar: () => {},
    });

    const flushAllRaf = () => {
      for (const [id, fn] of [...scheduled]) { scheduled.delete(id); fn(1016); }
    };

    const scope = pg.body.querySelector('.ls-mini-scope')!;
    assert.ok(scope !== null, 'located miniature candidate scope');
    const appFocusEl = () => scope.querySelector('.ls-mini-bar .split .led-btn.ls-sim-focus');
    const panelFocusEl = () => scope.querySelector('.ls-mini-panel input[type="number"].ls-sim-focus');
    const statesFocusEl = () => scope.querySelector('.ls-states-row button.ls-sim-focus');

    // 1. Style tab and initial Customize tab stay uncluttered (no stuck focus ring in App/Panel).
    assert.equal(scope.dataset.miniFocus, '0');
    assert.equal(appFocusEl(), null);
    pg.body.querySelector('.ls-tab[data-tab="customize"]')!.click();
    assert.equal(scope.dataset.miniFocus, '0', 'switching to Customize does not prematurely stick focus ring');

    const focusSeg = pg.body.querySelector('.ls-seg[data-anat="focus"]')! as unknown as FakeElement & { onpointerleave?: () => void };
    const focusBtns = focusSeg.querySelectorAll('button') as unknown as Array<FakeElement & {
      onpointerenter?: (e: { pointerType: string }) => void;
      onfocus?: () => void;
      onblur?: (e: { relatedTarget: unknown }) => void;
    }>;
    assert.deepEqual(focusBtns.map(b => b.dataset.value), ['auto', 'ring', 'dashed', 'brackets']);

    const finishSeg = pg.body.querySelector('.ls-seg[data-anat="finish"]')! as unknown as FakeElement & { onpointerleave?: () => void };
    const finishBtns = finishSeg.querySelectorAll('button') as unknown as Array<FakeElement & {
      onpointerenter?: (e: { pointerType: string }) => void;
    }>;
    const ledBtns = pg.body.querySelectorAll('.ls-seg[data-anat="led"] button');

    // 2. Hovering Dashed in FOCUS RING immediately previews dashed focus on App Liq levels key and clears cleanly on leave.
    focusBtns[2]!.onpointerenter?.({ pointerType: 'mouse' });
    flushAllRaf();
    assert.equal(scope.dataset.miniFocus, '1', 'hovering FOCUS RING activates live focus preview');
    assert.equal(scope.dataset.focus, 'dashed', 'hovering Dashed updates candidate data-focus');
    assert.ok(appFocusEl() !== null, 'App miniature shows live .ls-sim-focus on Liq levels');

    focusSeg.onpointerleave?.();
    flushAllRaf();
    assert.equal(scope.dataset.miniFocus, '0', 'leaving FOCUS RING without clicking clears live focus preview');
    assert.equal(scope.dataset.focus, 'ring', 'leaving FOCUS RING restores staged Machined default ring');
    assert.equal(appFocusEl(), null);

    // 3. Clicking Brackets (which also focuses the button in real browsers!) activates sticky focus preview, yields while hovering Button finish, and restores for Hold to compare!
    focusBtns[3]!.onfocus?.();
    focusBtns[3]!.click();
    assert.equal(scope.dataset.miniFocus, '1');
    assert.equal(scope.dataset.focus, 'brackets');
    assert.ok(appFocusEl() !== null, 'clicking Brackets lights up App Liq levels focus target');

    focusSeg.onpointerleave?.();
    assert.equal(scope.dataset.miniFocus, '1', 'focus preview stays active after moving mouse off FOCUS RING');

    // Even while Brackets button still holds DOM focus (`focusFocused === true`), hovering another Customize row suppresses the focus preview cleanly!
    finishBtns[1]!.onpointerenter?.({ pointerType: 'mouse' });
    flushAllRaf();
    assert.equal(scope.dataset.miniFocus, '0', 'hovering another anatomy row yields unobstructed preview even while clicked FOCUS RING button retains DOM focus');
    finishSeg.onpointerleave?.();
    flushAllRaf();
    assert.equal(scope.dataset.miniFocus, '1', 'leaving neighbor row restores sticky focus preview on way to Hold to compare');
    focusBtns[3]!.onblur?.({ relatedTarget: null });
    assert.equal(scope.dataset.miniFocus, '1', 'blurring FOCUS RING button onto Hold to compare keeps sticky preview active');

    // Hold to compare flips candidate data-focus to Original ('ring') while keeping .ls-sim-focus active!
    const compareBtn = pg.body.querySelector('.ls-compare-btn')! as unknown as FakeElement & {
      onpointerdown?: (e: { pointerType: string; button: number; pointerId: number }) => void;
      onpointerup?: (e: { pointerType: string }) => void;
    };
    compareBtn.onpointerdown?.({ pointerType: 'mouse', button: 0, pointerId: 1 });
    assert.equal(scope.dataset.miniFocus, '1', 'Hold to compare keeps live focus target visible');
    assert.equal(scope.dataset.focus, 'ring', 'Hold to compare flips miniature to committed focus style');
    assert.ok(appFocusEl() !== null, 'App focus target remains lit during Hold to compare');
    compareBtn.onpointerup?.({ pointerType: 'mouse' });
    assert.equal(scope.dataset.focus, 'brackets', 'releasing Hold to compare restores staged Brackets');
    assert.equal(scope.dataset.miniFocus, '1');

    // 4. Switching preview modes (`App` -> `Panel` -> `States & menu` -> `App`) tracks live focus target cleanly.
    const modeBtns = pg.body.querySelectorAll('.ls-mode-seg button');
    modeBtns[1]!.click(); // Panel
    assert.equal(appFocusEl(), null);
    assert.ok(panelFocusEl() !== null, 'Panel mode highlights Threshold numeric input while focus preview is active');
    modeBtns[2]!.click(); // States & menu
    assert.equal(appFocusEl(), null);
    assert.equal(panelFocusEl(), null);
    assert.ok(statesFocusEl() !== null, 'States & menu displays permanent Focused specimen');
    modeBtns[0]!.click(); // App
    assert.ok(appFocusEl() !== null, 'returning to App restores Liq levels focus target');

    // 5. Clicking another Customize control clears sticky focus preview cleanly.
    ledBtns[4]!.click(); // Signal LED
    assert.equal(scope.dataset.miniFocus, '0', 'clicking another Customize option clears sticky focus preview');
    assert.equal(appFocusEl(), null);

    // 6. Keyboard focus on FOCUS RING activates live focus preview and clears on blur outside group.
    focusBtns[1]!.onfocus?.();
    flushAllRaf();
    assert.equal(scope.dataset.miniFocus, '1', 'keyboard focus on FOCUS RING activates live focus preview');
    assert.equal(scope.dataset.focus, 'ring');
    focusBtns[1]!.onblur?.({ relatedTarget: null });
    flushAllRaf();
    assert.equal(scope.dataset.miniFocus, '0', 'blurring outside FOCUS RING clears hover/focus preview');

    // 7. Reset and switching back to Style tab both clear sticky focus preview cleanly.
    focusBtns[2]!.click(); // Dashed
    assert.equal(scope.dataset.miniFocus, '1');
    pg.body.querySelector('.ls-reset-btn')!.click();
    assert.equal(scope.dataset.miniFocus, '0', 'Reset clears sticky focus preview');

    focusBtns[2]!.click(); // Dashed again
    assert.equal(scope.dataset.miniFocus, '1');
    pg.body.querySelector('.ls-tab[data-tab="style"]')!.click();
    assert.equal(scope.dataset.miniFocus, '0', 'switching back to Style tab clears sticky focus preview');

    // 8. CSS token severance & deep focus-visible coverage invariants.
    const chrome = fs.readFileSync('src/app/chrome.css', 'utf8');
    const studioTs = fs.readFileSync('src/app/look-studio.ts', 'utf8');
    assert.ok(studioTs.includes('--fb-ink: initial;') && studioTs.includes('--fb-in: initial;'), 'Shadow DOM token reset severs focus-bracket custom properties');
    assert.ok(!chrome.includes(':root[data-focus="brackets"][data-design="mixer"]:not([data-frame="bevel"]) :is(button, select, summary):focus-visible'), 'Brackets never clobbers Analog Mixer solid-accent Apply/Compare button fills with --face');
    assert.ok(chrome.includes('var(--face) 51% 100%), var(--face);') && chrome.includes('color-mix(in srgb, var(--ui) 16%, var(--face)) 50% 100%), color-mix(in srgb, var(--ui) 16%, var(--face));'), 'Analog Mixer rockers declare opaque fallback background-color for Brackets reticle');
    assert.ok(chrome.includes(':root[data-focus="ring"][data-philosophy][data-theme]:not([data-frame="bevel"]) :is(input[type="number"]'), 'Ring focus overrides Neumorphism input outline:none with parity to Dashed and Brackets');
    assert.ok(chrome.includes(':root[data-focus="brackets"]:is([data-design="baseline"], [data-design="mixer"]):not([data-frame="bevel"], [data-frame="textmode"]) .panel .seg:not(.plain) button.on:is(:focus-visible, .ls-sim-focus)'), 'inverse --fb-ink on .panel .seg button.on scopes strictly to solid-accent Baseline/Mixer (never low-contrast white on Vellum/tinted designs)');
    assert.ok(chrome.includes(':root[data-focus="brackets"][data-frame="bevel"][data-finish][data-theme] select:focus-visible'), 'Brackets preserves Win95 Bevel select dropdown glyph');
    assert.ok(chrome.includes(':root[data-focus="dashed"][data-theme] :is(.panel, .sheet) .switch input:focus-visible + i'), 'data-focus styles extend to panel/sheet toggle switches');
    assert.ok(chrome.includes('--fb-ink: var(--on-ui, #ffffff);'), 'Brackets switches to high-contrast inverse ink on solid-accent buttons');
  } finally {
    closeLookStudio();
    document.createElement = origCreate;
    if (origGetRootNode === undefined) delete proto.getRootNode; else proto.getRootNode = origGetRootNode;
    globalThis.requestAnimationFrame = origRaf;
    globalThis.cancelAnimationFrame = origCancelRaf;
    globalThis.getComputedStyle = origGcs;
    globalThis.performance = origPerf;
    globalThis.matchMedia = origMatchMedia;
    globalThis.window = origWindow;
    teardown();
  }
});
