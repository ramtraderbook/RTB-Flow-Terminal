import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  CAUTION, PALETTES, THEME_ORDER, applyThemeToElement, bevelMaps, chromeFor, contrastRatio,
  hueGap, hueOf, lightness, mixHex, setCustomPalettes, themeKey,
} from '../src/app/theme.ts';
import {
  DEFAULT_LOOK, DESIGN_IDS, FINISH_STYLES, applyLookToElement, resolveLook,
} from '../src/app/look.ts';
import {
  chromeCacheKey, chromeProfileFor, resolveChrome, type SurfaceMaterial,
} from '../src/app/chrome-profile.ts';
import {
  ACCESSIBILITY_THEMES, RECOMMENDED_THEMES, evaluateChromeCompatibility, recommendedThemes, signatureTheme, themeMenuGroups,
} from '../src/app/theme-pairings.ts';
import {
  COLOR_KEYS, customPalette, customThemeCompatibility, newTheme, readCustomTheme, registerCustomThemes,
} from '../src/app/custom-themes.ts';
import { hexOfOklch, oklch } from '../src/app/colour.ts';
import { hexOfOklch as emphasisHexOfOklch, oklch as emphasisOklch } from '../src/app/traded/emphasis.ts';
import { FakeElement } from './fake-dom.mts';

const HEX_RE = /^#[0-9a-f]{6}$/;
const COMPACT_RGBA_RE = /^rgba\(\d{1,3},\d{1,3},\d{1,3},[0-9.]+\)$/;
const SHADOW_RE = /^rgba\(\d{1,3}, ?\d{1,3}, ?\d{1,3}, ?[0-9.]+\)$/;

type FakeRoot = HTMLElement & { style: Record<string, string> & { setProperty(k: string, v: string): void; removeProperty(k: string): void } };

function makeFakeRoot(): FakeRoot {
  const node = new FakeElement('DIV');
  Object.assign(node.style, {
    removeProperty(prop: string) { delete node.style[prop]; },
  });
  return node as unknown as FakeRoot;
}

const cssVar = (root: FakeRoot, prop: string): string | undefined => root.style[prop];

test('traded/emphasis.ts re-exports shared oklch and hexOfOklch directly from colour.ts', () => {
  assert.equal(emphasisOklch, oklch);
  assert.equal(emphasisHexOfOklch, hexOfOklch);
  assert.equal(hexOfOklch(...oklch('#313631')), '#313631');
});

test('exhaustive 3,536-configuration matrix (17 designs × 26 themes × 4 finishes × 2 materials) passes every hard requirement and profile metric', () => {
  let count = 0;
  const bevelLimited = new Set<string>();
  const machinedLimited = new Set<string>();
  const extrudedLimited = new Set<string>();
  const minimalLimited = new Set<string>();

  for (const design of DESIGN_IDS) {
    for (const id of THEME_ORDER) {
      const palette = PALETTES[id]!;
      for (const finish of FINISH_STYLES) {
        for (const material of ['solid', 'glass'] as const) {
          count++;
          const look = resolveLook(palette, { ...DEFAULT_LOOK, design, finish });
          const chrome = resolveChrome(palette, look, material);
          const tag = `${design}/${id}/${finish}/${material} (${chrome.profile})`;

          // Valid colour formats (and zero spaces inside compact rgba strings for i18n lint safety).
          for (const hexField of [
            chrome.edge, chrome.edgeLit, chrome.hi, chrome.lo, chrome.face, chrome.title, chrome.well,
            chrome.bar, chrome.barText, chrome.barEnd, chrome.warn, chrome.caution, chrome.bidInk, chrome.askInk,
            chrome.deck, chrome.tint, chrome.hover, chrome.selected,
            chrome.bevelOuterLight, chrome.bevelInnerLight, chrome.bevelInnerDark, chrome.bevelOuterDark,
            chrome.neuBg, chrome.neuHi,
          ]) {
            assert.match(hexField, HEX_RE, `${tag}: valid hex ${hexField}`);
          }
          assert.match(chrome.shadow, SHADOW_RE, `${tag}: shadow ${chrome.shadow}`);
          for (const rgbaField of [chrome.glSurface, chrome.glSurfaceHi, chrome.glRim, chrome.neuLo, chrome.neuEdge]) {
            assert.match(rgbaField, COMPACT_RGBA_RE, `${tag}: compact rgba ${rgbaField}`);
          }
          assert.ok(chrome.glassOpacity > 0 && chrome.glassOpacity <= 1, `${tag}: glassOpacity`);
          assert.ok(chrome.glassHiOpacity > 0 && chrome.glassHiOpacity <= 1, `${tag}: glassHiOpacity`);

          // Full compatibility audit: zero hard failures across all 2,912 combinations.
          const compat = evaluateChromeCompatibility(palette, look, chrome, material);
          assert.equal(compat.hardPass, true, `${tag}: hard failures: ${compat.hardFailures.join(', ')}`);
          assert.deepEqual(compat.hardFailures, [], tag);

          // Track mathematically limited pairings per profile.
          if (chrome.profile === 'bevel') {
            const ys = [chrome.bevelOuterDark, chrome.bevelInnerDark, chrome.face, chrome.bevelInnerLight, chrome.bevelOuterLight].map(lightness);
            assert.ok(ys[0]! < ys[1]! && ys[1]! < ys[2]! && ys[2]! < ys[3]! && ys[3]! < ys[4]!, `${tag}: strict 5-tone bevel ramp`);
            if (chrome.adaptation === 'limited') {
              bevelLimited.add(id);
            } else {
              assert.ok(compat.quality >= 1 - 1e-6, `${tag}: non-limited bevel meets full quality (${compat.quality.toFixed(3)})`);
            }
          } else if (chrome.profile === 'machined') {
            if (chrome.adaptation === 'limited') machinedLimited.add(id);
            else assert.ok(compat.quality >= 1 - 1e-6, `${tag}: non-limited machined meets ΔL >= 0.04 (${compat.quality.toFixed(3)})`);
          } else if (chrome.profile === 'extruded') {
            if (chrome.adaptation === 'limited') extrudedLimited.add(id);
            else assert.ok(compat.quality >= 1 - 1e-6, `${tag}: non-limited extruded meets dual-shadow headroom (${compat.quality.toFixed(3)})`);
          } else if (chrome.profile === 'material') {
            assert.ok(compat.quality >= 1 - 1e-6, `${tag}: material elevation step >= 0.025 (${compat.quality.toFixed(3)})`);
          } else if (chrome.profile === 'translucent') {
            assert.ok(compat.quality >= 1 - 1e-6, `${tag}: translucent glass readability envelope (${compat.quality.toFixed(3)})`);
          } else if (chrome.profile === 'minimal') {
            if (chrome.adaptation === 'limited') minimalLimited.add(id);
            else assert.ok(compat.quality >= 1 - 1e-6, `${tag}: non-limited minimal matte tonal step (${compat.quality.toFixed(3)})`);
          }
        }
      }
    }
  }

  assert.equal(count, 3536, 'audited all 17 × 26 × 4 × 2 = 3,536 configurations');
  // Closed-form photometric headroom identifies the exact 3 near-white themes that mathematically cannot reach 1.20:1 highlight + 4.5:1 muted.
  assert.deepEqual([...bevelLimited].sort(), ['blush', 'light', 'parchment']);
  assert.deepEqual([...machinedLimited].sort(), ['blush', 'light']);
  assert.deepEqual([...extrudedLimited].sort(), ['blush', 'light']);
  for (const id of minimalLimited) assert.ok(['blush', 'light'].includes(id), `unexpected minimal-limited theme: ${id}`);
});

test('Terminal × Retro-Futurist 95 resolves dark graphite hardware, neutral bevels, readable title gradient, and hue-preserving red warn', () => {
  const terminal = PALETTES.terminal!;
  const look = resolveLook(terminal, { ...DEFAULT_LOOK, design: 'retro95' });
  assert.equal(look.frame, 'bevel');
  assert.equal(chromeProfileFor(look), 'bevel');

  const c = resolveChrome(terminal, look, 'solid');
  assert.equal(c.adaptation, 'adapted');
  // Chart & phosphor ink stay untouched.
  assert.equal(terminal.bg, '#000000');
  assert.equal(terminal.text, '#00ff00');

  // Measurable dimensional separation (recovering from 1.01:1 / 1.06:1 collapse).
  assert.ok(contrastRatio(c.face, c.deck) >= 1.25, `button vs deck ${contrastRatio(c.face, c.deck).toFixed(2)}`);
  assert.ok(contrastRatio(c.face, c.well) >= 1.50, `button vs well ${contrastRatio(c.face, c.well).toFixed(2)}`);
  assert.ok(contrastRatio(c.bevelOuterLight, c.face) >= 2.80, `highlight vs button ${contrastRatio(c.bevelOuterLight, c.face).toFixed(2)}`);
  assert.ok(contrastRatio(c.face, c.bevelOuterDark) >= 1.45, `shadow vs button ${contrastRatio(c.face, c.bevelOuterDark).toFixed(2)}`);
  assert.ok(contrastRatio(c.bevelOuterLight, c.bevelOuterDark) >= 4.0, `outer bevel span ${contrastRatio(c.bevelOuterLight, c.bevelOuterDark).toFixed(2)}`);

  // Low structural chroma prevents neon-green bevel bleed.
  assert.ok(oklch(c.face)[1] <= 0.03, `graphite face chroma ${oklch(c.face)[1].toFixed(4)}`);
  assert.ok(oklch(c.bevelOuterLight)[1] <= 0.03, `neutral highlight chroma ${oklch(c.bevelOuterLight)[1].toFixed(4)}`);

  // Title gradient endpoint fixed (was 3.99:1, now >= 7.0:1).
  assert.ok(contrastRatio(c.barText, c.barEnd) >= 7.0, `barEnd contrast ${contrastRatio(c.barText, c.barEnd).toFixed(2)}`);
  // Also verify all 4 previously failing title-gradient themes (Slate, Terminal, Amber, Blue Mode).
  for (const tid of ['slate', 'terminal', 'amber', 'bluemode'] as const) {
    const p = PALETTES[tid]!;
    const rc = resolveChrome(p, resolveLook(p, { ...DEFAULT_LOOK, design: 'retro95' }), 'solid');
    assert.ok(contrastRatio(rc.barText, rc.barEnd) >= 4.5, `${tid}: barEnd contrast ${contrastRatio(rc.barText, rc.barEnd).toFixed(2)}`);
    assert.ok(contrastRatio(rc.barText, mixHex(rc.bar, rc.barEnd, 0.5)) >= 4.5, `${tid}: bar midpoint contrast`);
  }

  // Hue-preserving warn + financial askInk/bidInk: red stays red and meets >= 4.5:1 on every surface.
  const askHue = hueOf(terminal.ask)!;
  const warnHue = hueOf(c.warn)!;
  assert.ok(hueGap(askHue, warnHue) < 20, `Terminal warn ${c.warn} stays red (hueGap=${hueGap(askHue, warnHue).toFixed(1)}°)`);
  for (const surf of [terminal.panel, c.face, c.title, c.deck]) {
    assert.ok(contrastRatio(c.warn, surf) >= 4.5, `Terminal warn contrast on ${surf}`);
    assert.ok(contrastRatio(c.askInk, surf) >= 4.5, `Terminal askInk contrast on ${surf}`);
    assert.ok(contrastRatio(c.bidInk, surf) >= 4.5, `Terminal bidInk contrast on ${surf}`);
  }
  const latte = PALETTES.latte!;
  const latteNeu = resolveChrome(latte, resolveLook(latte, { ...DEFAULT_LOOK, design: 'neumorph' }), 'solid');
  for (const surf of [latte.panel, latteNeu.face, latteNeu.neuBg]) {
    assert.ok(contrastRatio(latteNeu.bidInk, surf) >= 4.5, `Latte Soft Extruded bidInk contrast on ${surf}`);
    assert.ok(contrastRatio(latteNeu.askInk, surf) >= 4.5, `Latte Soft Extruded askInk contrast on ${surf}`);
  }

  // Dynamic bevelMaps feeds directly from ResolvedChrome's ordered ramp & safe barEnd.
  const maps = bevelMaps(terminal, c);
  assert.ok(maps['bv-raised']!.includes(encodeURIComponent(c.bevelOuterLight)), 'bv-raised embeds resolved outerLight');
  assert.ok(maps['bv-raised']!.includes(encodeURIComponent(c.bevelOuterDark)), 'bv-raised embeds resolved outerDark');
  assert.ok(maps['bv-bar-bg']!.includes(c.barEnd), 'bv-bar-bg embeds contrast-safe barEnd');
});

test('Baseline Auto preserves legacy chromeFor(p) byte-for-byte, and Classic 95 / Classic 95 Dark preserve hand-authored bevel maps', () => {
  for (const id of THEME_ORDER) {
    const p = PALETTES[id]!;
    const look = resolveLook(p, { ...DEFAULT_LOOK, design: 'baseline', finish: 'auto' });
    assert.equal(chromeProfileFor(look), 'legacy');
    const resolved = resolveChrome(p, look, 'solid');
    const legacy = chromeFor(p);
    for (const k of ['edge', 'edgeLit', 'hi', 'lo', 'face', 'title', 'well', 'bar', 'barText', 'shadow', 'warn', 'caution'] as const) {
      assert.equal(resolved[k], legacy[k], `${id}: baseline legacy preserves ${k}`);
    }
  }

  // Classic 95 and Classic 95 Dark preserve authored face/bar and never receive dynamic --bv-* overrides.
  for (const [id, expectedFace, expectedBar] of [
    ['classic', '#c0c0c0', '#000080'],
    ['classicdark', '#262a33', '#153a7a'],
  ] as const) {
    const root = makeFakeRoot();
    const { chrome } = applyLookToElement(root, id, { ...DEFAULT_LOOK, design: 'retro95' });
    assert.equal(chrome.face, expectedFace, `${id} preserves authored face`);
    assert.equal(chrome.bar, expectedBar, `${id} preserves authored bar`);
    assert.equal(cssVar(root, '--bv-raised'), undefined, `${id} preserves hand-crafted chrome.css --bv-raised`);
    assert.equal(cssVar(root, '--bv-bar-bg'), undefined, `${id} preserves hand-crafted chrome.css --bv-bar-bg`);
  }
});

test('independent chrome cache invalidation rewrites CSS vars and bevel maps on same-theme design, finish, material, and custom-edit switches', () => {
  const root = makeFakeRoot();
  // 1. Terminal × Avionics (flat) -> Terminal × Retro '95 (bevel) on the exact same theme ID.
  const s1 = applyLookToElement(root, 'terminal', { ...DEFAULT_LOOK, design: 'avionics' }, undefined, 'solid');
  const faceAvionics = cssVar(root, '--face');
  assert.equal(cssVar(root, '--bv-raised'), undefined, 'flat avionics has no bevel maps');

  const s2 = applyLookToElement(root, 'terminal', { ...DEFAULT_LOOK, design: 'retro95' }, s1.state, 'solid');
  const faceRetro = cssVar(root, '--face');
  assert.notEqual(faceRetro, faceAvionics, 'same-theme design switch rewrites --face immediately');
  assert.ok(cssVar(root, '--bv-raised')?.startsWith('url("data:image/svg+xml,'), 'same-theme switch to bevel installs dynamic bevel maps');
  assert.ok(cssVar(root, '--bv-bar-bg')?.includes(s2.chrome.barEnd), 'same-theme switch writes contrast-safe --bv-bar-bg');

  // 2. Finish override on the exact same design & theme invalidates cache cleanly.
  const s3 = applyLookToElement(root, 'terminal', { ...DEFAULT_LOOK, design: 'retro95', finish: 'flat' }, s2.state, 'solid');
  assert.notEqual(cssVar(root, '--face'), faceRetro, 'finish override flat updates --face');
  assert.equal(cssVar(root, '--bv-raised'), undefined, 'finish override flat removes dynamic bevel maps');

  // 3. Switching Waves material ('solid' -> 'glass') on Frosted Glass updates --gl-surface immediately.
  const s4 = applyLookToElement(root, 'classic', { ...DEFAULT_LOOK, design: 'frosted' }, s3.state, 'solid');
  const glSolid = cssVar(root, '--gl-surface');
  const s5 = applyLookToElement(root, 'classic', { ...DEFAULT_LOOK, design: 'frosted' }, s4.state, 'glass');
  const glGlass = cssVar(root, '--gl-surface');
  assert.notEqual(glGlass, glSolid, 'material switch solid -> glass updates --gl-surface on same theme & design');
  assert.notEqual(
    chromeCacheKey('classic', s4.resolved, 'solid'),
    chromeCacheKey('classic', s5.resolved, 'glass'),
  );

  // 4. Editing a custom theme under an unchanged ID invalidates chromeCacheKey and rewrites CSS vars.
  try {
    const made = newTheme('terminal', [], s => `${s} edit`, 1)!;
    registerCustomThemes([made]);
    const c1 = applyLookToElement(root, made.id, { ...DEFAULT_LOOK, design: 'retro95' }, undefined, 'solid');
    const k1 = themeKey(made.id);
    const face1 = cssVar(root, '--face');
    const edited = { ...made, colors: { ...made.colors, bg: '#10141c', panel: '#182030', text: '#f0f6ff', muted: '#9fb0cc' } };
    registerCustomThemes([edited]);
    assert.notEqual(themeKey(made.id), k1);
    applyLookToElement(root, made.id, { ...DEFAULT_LOOK, design: 'retro95' }, c1.state, 'solid');
    assert.notEqual(cssVar(root, '--face'), face1, 'edited custom theme under same ID rewrites resolved --face');
  } finally {
    setCustomPalettes({});
  }

  // 5. Reverting from looked element to plain applyThemeToElement strips resolved-only CSS vars cleanly.
  assert.match(cssVar(root, '--bid-ink') ?? '', HEX_RE, 'resolved look emits --bid-ink');
  assert.match(cssVar(root, '--ask-ink') ?? '', HEX_RE, 'resolved look emits --ask-ink');
  const sPlain = applyThemeToElement(root, 'dark', undefined, s5.state.theme);
  assert.equal(sPlain.hadResolvedVars, false);
  assert.equal(cssVar(root, '--deck-bg'), undefined);
  assert.equal(cssVar(root, '--gl-surface'), undefined);
  assert.equal(cssVar(root, '--bid-ink'), undefined);
  assert.equal(cssVar(root, '--ask-ink'), undefined);
});

test('adversarial custom themes never throw or emit NaN/invalid tones across all 6 material profiles', () => {
  const cases = [
    { name: 'All black', colors: Object.fromEntries(COLOR_KEYS.map(k => [k, '#000000'])) },
    { name: 'All white', colors: Object.fromEntries(COLOR_KEYS.map(k => [k, '#ffffff'])) },
    { name: 'Neon clash', colors: { bg: '#00ff00', panel: '#ff00ff', text: '#ffff00', muted: '#00ffff', ask: '#ff0000', bid: '#0000ff', ui: '#ff00aa' } },
    { name: 'Split light/dark', colors: { bg: '#05070b', panel: '#ffffff', text: '#111111', muted: '#777777' } },
    { name: 'Low contrast grey', colors: { bg: '#808080', panel: '#858585', text: '#888888', muted: '#8a8a8a' } },
  ];
  const designs = ['machined', 'retro95', 'avionics', 'material', 'neumorph', 'frosted', 'softmatte', 'linear', 'swiss', 'baseline'] as const;

  for (const spec of cases) {
    const raw = readCustomTheme({ id: 'custom-adv01', name: spec.name, frame: 'editor', colors: spec.colors })!;
    const { palette } = customPalette(raw);
    for (const design of designs) {
      for (const material of ['solid', 'glass'] as readonly SurfaceMaterial[]) {
        const look = resolveLook(palette, { ...DEFAULT_LOOK, design });
        const report = customThemeCompatibility(palette, look, material);
        const c = report.chrome;
        assert.match(c.face, HEX_RE, `${spec.name}/${design}: face`);
        assert.match(c.deck, HEX_RE, `${spec.name}/${design}: deck`);
        assert.match(c.barEnd, HEX_RE, `${spec.name}/${design}: barEnd`);
        assert.match(c.warn, HEX_RE, `${spec.name}/${design}: warn`);
        assert.match(c.caution, HEX_RE, `${spec.name}/${design}: caution`);
        assert.match(c.glSurface, COMPACT_RGBA_RE, `${spec.name}/${design}: glSurface`);
        assert.match(c.neuLo, COMPACT_RGBA_RE, `${spec.name}/${design}: neuLo`);
        assert.ok(Number.isFinite(report.compatibility.quality), `${spec.name}/${design}: finite quality`);
        const maps = bevelMaps(palette, c);
        assert.ok(!maps['bv-raised']!.includes('NaN'), `${spec.name}/${design}: bevel SVG free of NaN`);
      }
    }
  }
});

test('every design has 3 unique valid recommended themes, clean deduplicated menu groups, and all 42 curated pairings are non-limited', () => {
  for (const design of DESIGN_IDS) {
    const recs = recommendedThemes(design);
    assert.equal(recs.length, 3, `${design}: 3 recommended themes`);
    assert.equal(new Set(recs).size, 3, `${design}: 3 unique recommended themes`);
    assert.equal(signatureTheme(design), recs[0], `${design}: signatureTheme matches first recommendation`);
    assert.deepEqual(recs, RECOMMENDED_THEMES[design]);

    const groups = themeMenuGroups(design);
    const combined = [...groups.recommended, ...groups.accessibility, ...groups.rest];
    assert.equal(new Set(combined).size, THEME_ORDER.length, `${design}: menu groups deduplicate cleanly`);
    assert.deepEqual([...combined].sort(), [...THEME_ORDER].sort(), `${design}: menu groups cover all 26 themes`);

    for (const id of recs) {
      assert.ok(Object.hasOwn(PALETTES, id), `${design}: valid palette ${id}`);
      const p = PALETTES[id]!;
      const look = resolveLook(p, { ...DEFAULT_LOOK, design });
      const chrome = resolveChrome(p, look, 'solid');
      const compat = evaluateChromeCompatibility(p, look, chrome, 'solid');
      assert.equal(compat.hardPass, true, `${design} × ${id}: hard requirements pass`);
      assert.notEqual(chrome.adaptation, 'limited', `${design} × ${id}: curated pairing is not limited`);
    }
  }
  for (const id of ACCESSIBILITY_THEMES) assert.ok(Object.hasOwn(PALETTES, id), `valid accessibility theme ${id}`);
});

test('chrome.css, overlays.css, and studio-preview.css consume resolved --deck-bg, --md-tint, --neu-bg, --gl-surface, and --bid-ink/--ask-ink tokens cleanly', () => {
  const css = fs.readFileSync('src/app/chrome.css', 'utf8');
  assert.ok(css.includes('background: var(--deck-bg,'), 'chrome.css decks consume --deck-bg');
  assert.ok(css.includes('background: var(--hover,'), 'Retro 95 hover consumes --hover');
  assert.ok(css.includes('background: var(--md-tint);'), 'Material consumes --md-tint');
  assert.ok(css.includes('background: var(--neu-bg);'), 'Neumorphism consumes --neu-bg');
  assert.ok(css.includes('var(--gl-surface'), 'Glassmorphism consumes --gl-surface');

  const overlays = fs.readFileSync('src/app/chrome/overlays.css', 'utf8');
  const glassHoverBlock = overlays.slice(overlays.indexOf('html[data-philosophy="glassmorphism"]:not([data-frame="bevel"]) .hovercard'));
  assert.ok(glassHoverBlock.includes('background: var(--gl-surface);'), 'Glassmorphism DOM hovercards use resolved --gl-surface');
  assert.ok(!glassHoverBlock.slice(0, 900).includes('var(--panel) 84%'), 'Frosted hovercard no longer overrides --gl-surface with fixed 84% mix');
  assert.ok(!glassHoverBlock.slice(0, 900).includes('var(--panel) 89%'), 'Acrylic hovercard no longer overrides --gl-surface with fixed 89% mix');

  const styles = fs.readFileSync('src/app/styles.css', 'utf8');
  assert.ok(styles.includes('var(--bid-ink, var(--bid))'), 'pane readout consumes --bid-ink');
  assert.ok(styles.includes('var(--ask-ink, var(--ask))'), 'pane readout consumes --ask-ink');

  const previewCss = fs.readFileSync('src/app/chrome/studio-preview.css', 'utf8');
  assert.ok(previewCss.includes('.ls-mini-bar .deck {\n  background: transparent;'), 'Waves miniature clears toolbar deck background like chrome.css:893');
});
