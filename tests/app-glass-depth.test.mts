import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GLASS_DEFAULTS, GLASS_OWN, SURFACE_GLASSES, type GlassSettings } from '../src/app/glass/surface.ts';
import { SURFACES, SURFACE_TABLE, effectiveGlass, rimmedOf, solidOf } from '../src/app/glass/ui-glass.ts';

const REPO_ROOT = fs.existsSync(new URL('../../../src/app/chrome.css', import.meta.url))
  ? fileURLToPath(new URL('../../../', import.meta.url))
  : fileURLToPath(new URL('../', import.meta.url));

const readSource = (rel: string): string =>
  fs.readFileSync(path.join(REPO_ROOT, rel), 'utf8').replace(/\r\n/g, '\n');

const stripComments = (css: string): string => css.replace(/\/\*[\s\S]*?\*\//g, '');

/** Walk a stylesheet's style rules (including rules nested inside `@media` / `@supports`), returning `{ selector, body }` pairs. */
function styleRules(css: string): { selector: string; body: string }[] {
  const out: { selector: string; body: string }[] = [];
  const text = stripComments(css);
  const walk = (src: string): void => {
    let i = 0;
    while (i < src.length) {
      while (i < src.length && /\s/.test(src[i]!)) i++;
      if (i >= src.length) break;
      const start = i;
      let brace = -1;
      for (; i < src.length; i++) {
        const ch = src[i]!;
        if (ch === '"' || ch === '\'') {
          const end = src.indexOf(ch, i + 1);
          i = end < 0 ? src.length : end;
        } else if (ch === '{') {
          brace = i;
          break;
        } else if (ch === ';') {
          i++;
          break;
        }
      }
      if (brace < 0) continue;
      const prelude = src.slice(start, brace).trim();
      let depth = 1, j = brace + 1;
      for (; j < src.length && depth > 0; j++) {
        const ch = src[j]!;
        if (ch === '"' || ch === '\'') {
          const end = src.indexOf(ch, j + 1);
          j = end < 0 ? src.length : end;
        } else if (ch === '{') depth++;
        else if (ch === '}') depth--;
      }
      const body = src.slice(brace + 1, j - 1);
      if (prelude.startsWith('@')) {
        if (/^@(?:media|supports|layer|container)\b/i.test(prelude)) walk(body);
      } else if (prelude) {
        out.push({ selector: prelude, body });
      }
      i = j;
    }
  };
  walk(text);
  return out;
}

test('SURFACE_TABLE classifies every opening/floating surface cleanly and stays aligned with SURFACES', () => {
  const required = [
    '.panel', '.menu', '.lv-pop', '.pane .popover', '.deck-popover',
    '.tour-card', '.draw-rail', '.draw-editor', '.pos-inspector', '.depth-lens',
    'dialog.venues', 'dialog.coins', 'dialog.guide',
    '.hovercard', '.tip', '.toast', '.shot-toast', '.map-said',
    '.pane.heat .replay-bar', '.bar-editor', 'dialog.tour', 'dialog.shot',
    '.sheet', '.lv-sheet', '.look-studio',
  ];
  const bySelector = new Map(SURFACE_TABLE.map(e => [e.selector, e]));
  assert.equal(bySelector.size, SURFACE_TABLE.length, 'every selector appears once in SURFACE_TABLE');

  for (const sel of required) {
    const entry = bySelector.get(sel);
    assert.ok(entry, `SURFACE_TABLE covers ${sel}`);
    assert.ok(entry.role === 'live' || entry.role === 'matte' || entry.role === 'plain', `${sel} has a valid role`);
  }

  // Every live surface (aside from .deck-popover, which is a .panel) is registered as a panel in SURFACES; matte/plain surfaces never are.
  const panelSelectors = new Set(SURFACES.filter(([, kind]) => kind === 'panel').map(([sel]) => sel));
  for (const entry of SURFACE_TABLE) {
    if (entry.role === 'live') {
      if (entry.selector === '.deck-popover') continue;
      assert.ok(panelSelectors.has(entry.selector), `live surface ${entry.selector} is measured by SURFACES`);
    } else {
      assert.ok(!panelSelectors.has(entry.selector), `${entry.role} surface ${entry.selector} is not measured as live glass`);
    }
  }

  // Stacking order in SURFACES: bars first, then panels in ascending painting/z-index order.
  const firstPanelIdx = SURFACES.findIndex(([, kind]) => kind === 'panel');
  assert.ok(firstPanelIdx > 0, 'bars precede panels');
  for (let i = firstPanelIdx; i < SURFACES.length; i++) {
    assert.equal(SURFACES[i]![1], 'panel', 'no bar after panels');
  }
  const order = SURFACES.filter(([, kind]) => kind === 'panel').map(([sel]) => sel);
  const idx = (sel: string): number => order.indexOf(sel);
  assert.ok(idx('.pane .popover') < idx('.panel'), '.pane .popover (z 55) precedes .panel (z 60)');
  assert.ok(idx('.draw-editor') < idx('.panel'), '.draw-editor (z 55) precedes .panel (z 60)');
  assert.ok(idx('.panel') < idx('.lv-pop'), '.panel (z 60) precedes .lv-pop (z 65)');
  assert.ok(idx('.lv-pop') < idx('.menu'), '.lv-pop (z 65) precedes .menu (z 70)');
  assert.ok(idx('.menu') < idx('.pos-inspector'), '.menu (z 70) precedes top-layer .pos-inspector');
});

test('solidOf and rimmedOf classify live, rimmed-over-bar, and matte-over-panel depth across all live surface layers', () => {
  const bar = (x: number, y: number, w: number, h: number) => ({ kind: 'bar' as const, x, y, w, h });
  const panel = (x: number, y: number, w: number, h: number) => ({ kind: 'panel' as const, x, y, w, h });

  const toolbar = bar(0, 0, 1600, 64);
  const statusbar = bar(0, 876, 1600, 24);
  const drawEditor = panel(120, 200, 240, 36);
  const mainPanel = panel(420, 140, 360, 420);
  const lvPopOverBar = panel(900, 40, 312, 340);
  const submenuOverPanel = panel(500, 240, 220, 180);
  const posInspectorOverPanel = panel(620, 320, 262, 160);
  const posInspectorClear = panel(1240, 420, 262, 160);

  // Standalone surfaces over open chart stay pure live glass (solid=false, rimmed=false).
  const standalone = [toolbar, statusbar, drawEditor, mainPanel, posInspectorClear];
  assert.deepEqual(solidOf(standalone), [false, false, false, false, false]);
  assert.deepEqual(rimmedOf(standalone), [false, false, false, false, false]);

  // Surface touching only a bar gets glass-over + glass-rimmed (inset matte center, live lit 4 px border).
  const overBar = [toolbar, lvPopOverBar];
  assert.deepEqual(solidOf(overBar), [false, true]);
  assert.deepEqual(rimmedOf(overBar), [false, true]);

  // Deeper surfaces stacked over an earlier live panel become fully matte (solid=true, rimmed=false) while the lower panel stays live.
  const stacked = [toolbar, mainPanel, submenuOverPanel, posInspectorOverPanel];
  assert.deepEqual(solidOf(stacked), [false, false, true, true]);
  assert.deepEqual(rimmedOf(stacked), [false, false, false, false]);

  // Menu over a rimmed .lv-pop (touching both the bar and .lv-pop): .lv-pop stays rimmed, upper menu goes fully matte.
  const menuOverLvPop = panel(920, 30, 220, 140);
  const threeDeep = [toolbar, lvPopOverBar, menuOverLvPop];
  assert.deepEqual(solidOf(threeDeep), [false, true, true]);
  assert.deepEqual(rimmedOf(threeDeep), [false, true, false]);

  // Panel overlapping an earlier .draw-editor: .draw-editor stays live, upper .panel goes matte.
  const panelOverDraw = [toolbar, drawEditor, panel(180, 180, 320, 280)];
  assert.deepEqual(solidOf(panelOverDraw), [false, false, true]);
  assert.deepEqual(rimmedOf(panelOverDraw), [false, false, false]);

  // Full-screen phone Liq ladder: every open panel stays solid matte, never rimmed.
  assert.deepEqual(solidOf(standalone, true), [false, false, true, true, true]);
  assert.deepEqual(rimmedOf(standalone, true), [false, false, false, false, false]);
});

test('effectiveGlass preserves canvas frost for Glassmorphism designs while honouring explicit slider overrides and solid frames', () => {
  const clearAuto: GlassSettings = { kind: 'clear', rim: null, calm: null, frost: null, split: null };
  const satinAuto: GlassSettings = { ...GLASS_DEFAULTS };
  const frostedAuto: GlassSettings = { kind: 'frosted', rim: null, calm: null, frost: null, split: null };

  // Frosted Glass design raises clear/satin auto frost to Frosted's own frost (68) when Waves supplies frost.
  assert.equal(effectiveGlass(satinAuto, 'glassmorphism', 'frosted', 'editor').frost, GLASS_OWN.frosted.frost);
  assert.equal(effectiveGlass(clearAuto, 'glassmorphism', 'frosted', 'editor').frost, GLASS_OWN.frosted.frost);
  assert.deepEqual(effectiveGlass(frostedAuto, 'glassmorphism', 'frosted', 'editor'), frostedAuto);

  // Smoked Acrylic floors auto frost to dense satin clarity (52) while keeping already-higher Frosted untouched.
  assert.equal(effectiveGlass(satinAuto, 'glassmorphism', 'acrylic', 'editor').frost, 52);
  assert.deepEqual(effectiveGlass(frostedAuto, 'glassmorphism', 'acrylic', 'editor'), frostedAuto);

  // Explicit user Frost slider overrides (including 0) are always respected.
  const manualZero: GlassSettings = { ...satinAuto, frost: 0 };
  const manualMid: GlassSettings = { ...satinAuto, frost: 30 };
  assert.deepEqual(effectiveGlass(manualZero, 'glassmorphism', 'frosted', 'editor'), manualZero);
  assert.deepEqual(effectiveGlass(manualMid, 'glassmorphism', 'acrylic', 'editor'), manualMid);

  // Non-glassmorphism philosophies and Classic 95 / Text mode frames are untouched.
  for (const phil of ['skeuomorphism', 'flat', 'material', 'neumorphism', 'minimal']) {
    assert.deepEqual(effectiveGlass(satinAuto, phil, 'machined', 'editor'), satinAuto);
  }
  assert.deepEqual(effectiveGlass(satinAuto, 'glassmorphism', 'frosted', 'bevel'), satinAuto);
  assert.deepEqual(effectiveGlass(satinAuto, 'glassmorphism', 'frosted', 'textmode'), satinAuto);
});

test('no CSS rule targeting data-material="glass" sets backdrop-filter to anything other than none', () => {
  const appDir = path.join(REPO_ROOT, 'src', 'app');
  const files = fs.readdirSync(appDir, { recursive: true })
    .map(String)
    .filter(f => f.endsWith('.css'))
    .map(f => path.join(appDir, f));
  assert.ok(files.length >= 4, 'found app stylesheets');

  const targetsGlass = (selector: string): boolean => {
    const withoutNegated = selector.replace(/:not\([^)]*\[data-material="glass"\][^)]*\)/g, '');
    return withoutNegated.includes('[data-material="glass"]');
  };

  const violations: string[] = [];
  for (const file of files) {
    const css = fs.readFileSync(file, 'utf8');
    for (const rule of styleRules(css)) {
      if (!targetsGlass(rule.selector)) continue;
      const decls = rule.body.match(/(?:^|;)\s*(?:-webkit-)?backdrop-filter\s*:[^;]+/gi) ?? [];
      for (const decl of decls) {
        const value = decl.slice(decl.indexOf(':') + 1).trim().toLowerCase();
        if (value !== 'none') {
          violations.push(`${path.relative(REPO_ROOT, file)}: ${rule.selector} -> ${decl.trim()}`);
        }
      }
    }
  }
  assert.deepEqual(violations, [], 'all data-material="glass" backdrop-filter declarations must be none');

  // Verify Glassmorphism + Waves harmonization explicitly strips backdrop-filter on rimmed, matte and dialog surfaces.
  const chrome = readSource('src/app/chrome.css');
  const overlays = readSource('src/app/chrome/overlays.css');
  const dialogs = readSource('src/app/chrome/dialogs.css');
  assert.match(chrome, /\[data-material="glass"\]\[data-philosophy="glassmorphism"\][\s\S]*?\.glass-over\.glass-rimmed[\s\S]*?backdrop-filter:\s*none;/);
  assert.match(overlays, /:root\[data-material="glass"\][\s\S]*?\.hovercard[\s\S]*?backdrop-filter:\s*none;/);
  assert.match(dialogs, /:root\[data-material="glass"\]\s*dialog\.venues::backdrop[\s\S]*?backdrop-filter:\s*none;/);
  assert.match(dialogs, /:root\[data-material="glass"\]\s*\.guide-side\[data-searching\]\s*>\s*\.guide-results[\s\S]*?backdrop-filter:\s*none;/);
});

test('matte glass tokens exist for all five glass kinds in dark and light themes, respect solid frames, and avoid invalid CSS', () => {
  const chrome = readSource('src/app/chrome.css');
  const overlays = readSource('src/app/chrome/overlays.css');
  const dialogs = readSource('src/app/chrome/dialogs.css');
  const panels = readSource('src/app/chrome/panels.css');

  for (const kind of SURFACE_GLASSES) {
    assert.match(chrome, new RegExp(`html\\[data-material="glass"\\]\\[data-glass="${kind}"\\]\\s*\\{`), `dark matte tokens for ${kind}`);
    assert.match(chrome, new RegExp(`html\\[data-material="glass"\\]\\[data-theme="light"\\]\\[data-glass="${kind}"\\]\\s*\\{`), `light matte tokens for ${kind}`);
  }
  for (const token of ['--gm-corner:', '--gm-surface:', '--gm-border:', '--gm-top:', '--gm-left:', '--gm-inner:', '--gm-shadow:']) {
    assert.ok(chrome.includes(token), `chrome.css defines ${token}`);
  }

  // Classic 95 (bevel) and Text mode keep their own solid frames across matte glass sections.
  assert.match(overlays, /:root\[data-material="glass"\]\[data-glass\]:not\(\[data-frame="bevel"\],\s*\[data-frame="textmode"\]\)/);
  assert.match(dialogs, /:root\[data-material="glass"\]\[data-glass\]:not\(\[data-frame="bevel"\],\s*\[data-frame="textmode"\]\)/);
  assert.match(panels, /:root\[data-material="glass"\]\[data-glass\]:not\(\[data-frame="bevel"\],\s*\[data-frame="textmode"\]\)/);

  // Never put pseudo-elements (`::before`, `::after`, `::-webkit-*`, `::-moz-*`) inside `:is(...)` or `:where(...)`.
  for (const [name, css] of [['chrome.css', chrome], ['overlays.css', overlays], ['dialogs.css', dialogs], ['panels.css', panels]] as const) {
    for (const rule of styleRules(css)) {
      const fnMatches = rule.selector.match(/:(?:is|where)\([^)]*::[\w-]+/g);
      assert.equal(fnMatches, null, `${name} has no pseudo-elements inside :is()/:where(): ${rule.selector}`);
    }
  }
});

test('ui-glass shader clips rounded corners cleanly, caches corner radii off the hot path, syncs data-glass, and avoids subtree observers', () => {
  const glass = readSource('src/app/glass/ui-glass.ts');
  const main = readSource('src/app/main.ts');

  // Rounded corner shader uniform, registration, SDF clip (nothing outside border), and cached radius reads.
  assert.match(glass, /uniform vec4 radius;/);
  assert.match(glass, /'rect',\s*'radius',/);
  assert.match(glass, /if \(sd > 0\.0\) discard;/);
  assert.match(glass, /#radii = new WeakMap<HTMLElement, CornerRadii>\(\);/);
  assert.match(glass, /#radiusOf\(node: HTMLElement\): CornerRadii/);

  // MAX_RECTS stays 24 and live panels are preserved ahead of bars without a document-wide subtree MutationObserver.
  assert.match(glass, /\bMAX_RECTS = 24\b/);
  assert.ok(!/subtree\s*:\s*true/.test(glass), 'ui-glass.ts never installs a whole-page subtree MutationObserver');
  assert.match(glass, /trappedBelowCanvas\(node\)/);

  // `data-glass` is synced wherever `data-material` is written in main.ts and ui-glass.ts.
  assert.match(main, /document\.documentElement\.dataset\.material = glass\.showing \? 'glass' : 'solid';\s*if \(glass\.showing\) document\.documentElement\.dataset\.glass = store\.state\.glass\.kind;\s*else delete document\.documentElement\.dataset\.glass;/);
  assert.match(glass, /document\.documentElement\.dataset\.material = 'glass';\s*document\.documentElement\.dataset\.glass = this\.#glass\.kind;/);
  assert.match(glass, /delete document\.documentElement\.dataset\.glass;/);
});
