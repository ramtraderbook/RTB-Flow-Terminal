/**
 * Curated Top-3 signature theme pairings per Design (Astra specification), accessibility groupings,
 * and automated photometric / perceptual compatibility scoring (`evaluateChromeCompatibility`).
 */
import type { AdaptationTier, ResolvedChrome, SurfaceMaterial } from './chrome-profile.ts';
import { contrastRatio, hueGap, hueOf, lightness, mixHex, oklch } from './colour.ts';
import type { DesignId, ResolvedLook } from './look.ts';
import { CAUTION, THEME_ORDER, type Palette } from './theme.ts';

/** Curated Top-3 recommended built-in themes per Design (first entry is the signature pairing). */
export const RECOMMENDED_THEMES: Readonly<Record<DesignId, readonly [string, string, string]>> = {
  // Skeuomorphism
  machined: ['nightfall', 'daylight', 'charcoal'],
  retro95: ['classicdark', 'classic', 'nightfall'],
  mixer: ['ember', 'parchment', 'deepteal'],
  neows: ['slate', 'charcoal', 'nightfall'],
  // Flat Design
  precision: ['daylight', 'dark', 'maxcontrast'],
  avionics: ['terminal', 'amber', 'bluemode'],
  vellum: ['vellum', 'newsprint', 'parchment'],
  baseline: ['daylight', 'dark', 'light'],
  // Material Design
  material: ['latte', 'newsprint', 'mocha'],
  matcard: ['mocha', 'daylight', 'nightfall'],
  // Neumorphism
  neumorph: ['latte', 'mocha', 'heather'],
  neupress: ['vellum', 'charcoal', 'classicdark'],
  // Glassmorphism
  frosted: ['mocha', 'vellum', 'nightfall'],
  acrylic: ['nightfall', 'deepteal', 'midnight'],
  // Modern Minimal
  softmatte: ['charcoal', 'dark', 'latte'],
  linear: ['nightfall', 'charcoal', 'daylight'],
  swiss: ['daylight', 'vellum', 'charcoal'],
};

/** Built-in accessibility palettes surfaced in their own dedicated Theme menu group. */
export const ACCESSIBILITY_THEMES: readonly string[] = ['daylight', 'colorblind', 'maxlight', 'maxcontrast'];

export function recommendedThemes(design: DesignId): readonly [string, string, string] {
  return RECOMMENDED_THEMES[design];
}

export function signatureTheme(design: DesignId): string {
  return RECOMMENDED_THEMES[design][0];
}

export interface ThemeMenuGroups {
  recommended: readonly string[];
  accessibility: readonly string[];
  rest: readonly string[];
}

/** Deduplicated grouped built-in theme lists for Design Studio's `More themes` menu. */
export function themeMenuGroups(design: DesignId): ThemeMenuGroups {
  const recommended = [...RECOMMENDED_THEMES[design]];
  const seen = new Set<string>(recommended);
  const accessibility = ACCESSIBILITY_THEMES.filter(id => {
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
  const rest = THEME_ORDER.filter(id => !seen.has(id));
  return { recommended, accessibility, rest };
}

export interface CompatibilityMetric {
  id: string;
  actual: number;
  target: number;
  pass: boolean;
}

export interface ChromeCompatibility {
  hardPass: boolean;
  hardFailures: readonly string[];
  quality: number;
  adaptation: AdaptationTier;
  metrics: readonly CompatibilityMetric[];
}

function parseColorSpec(spec: string): { hex: string; alpha: number } | null {
  if (/^#[0-9a-f]{6}$/i.test(spec)) return { hex: spec.toLowerCase(), alpha: 1 };
  const m = /^rgba?\((\d+),(\d+),(\d+)(?:,([0-9.]+))?\)$/.exec(spec);
  if (!m) return null;
  const ch = (s: string): string => Math.min(255, Math.max(0, Number(s))).toString(16).padStart(2, '0');
  const hex = `#${ch(m[1]!)}${ch(m[2]!)}${ch(m[3]!)}`;
  const alpha = m[4] === undefined ? 1 : Math.min(1, Math.max(0, Number(m[4])));
  return { hex, alpha };
}

/**
 * Evaluate hard WCAG / semantic requirements and profile-specific material-quality metrics
 * for any `(palette, look, chrome, material)` configuration.
 */
export function evaluateChromeCompatibility(
  palette: Palette,
  _look: ResolvedLook,
  chrome: ResolvedChrome,
  _material: SurfaceMaterial = 'solid',
): ChromeCompatibility {
  const hardFailures: string[] = [];
  const surfaces: readonly (readonly [string, string])[] = [
    ['bg', palette.bg],
    ['panel', palette.panel],
    ['face', chrome.face],
    ['title', chrome.title],
    ['deck', chrome.deck],
    ['well', chrome.well],
    ...(chrome.profile === 'extruded' ? ([['neu-bg', chrome.neuBg]] as const) : []),
  ];

  // 1. Primary (7:1) and muted (4.5:1) text readability across all ordinary surfaces.
  for (const [name, surf] of surfaces) {
    if (contrastRatio(palette.text, surf) < 7.0 - 1e-6) hardFailures.push(`text-${name}`);
    if (contrastRatio(palette.muted, surf) < 4.5 - 1e-6) hardFailures.push(`muted-${name}`);
  }

  // 2. Control boundary contrast (3:1 against panel, and against face when relief is limited).
  if (contrastRatio(chrome.edge, palette.panel) < 3.0 - 1e-6) hardFailures.push('edge-panel');
  if (chrome.adaptation === 'limited' && contrastRatio(chrome.edge, chrome.face) < 3.0 - 1e-6) {
    hardFailures.push('edge-face');
  }

  // 3. Title bar and full gradient range readability.
  if (contrastRatio(chrome.barText, chrome.bar) < 7.0 - 1e-6) hardFailures.push('bar-text');
  if (contrastRatio(chrome.barText, chrome.barEnd) < 4.5 - 1e-6) hardFailures.push('bar-end');
  if (contrastRatio(chrome.barText, mixHex(chrome.bar, chrome.barEnd, 0.5)) < 4.5 - 1e-6) hardFailures.push('bar-mid');

  // 4. Semantic warning, caution & financial bid/ask ink readability + hue preservation (red never turns green!).
  const wordSurfaces: readonly (readonly [string, string])[] = [
    ['panel', palette.panel],
    ['face', chrome.face],
    ['title', chrome.title],
    ['deck', chrome.deck],
    ...(chrome.profile === 'extruded' ? ([['neu-bg', chrome.neuBg]] as const) : []),
  ];
  for (const [name, surf] of wordSurfaces) {
    if (contrastRatio(chrome.warn, surf) < 4.5 - 1e-6) hardFailures.push(`warn-${name}`);
    if (contrastRatio(chrome.caution, surf) < 4.5 - 1e-6) hardFailures.push(`caution-${name}`);
    if (contrastRatio(chrome.bidInk, surf) < 4.5 - 1e-6) hardFailures.push(`bid-ink-${name}`);
    if (contrastRatio(chrome.askInk, surf) < 4.5 - 1e-6) hardFailures.push(`ask-ink-${name}`);
  }
  const askH = hueOf(palette.ask), warnH = hueOf(chrome.warn), askInkH = hueOf(chrome.askInk);
  if (askH !== null && warnH !== null && hueGap(askH, warnH) > 25) hardFailures.push('warn-hue');
  if (askH !== null && askInkH !== null && hueGap(askH, askInkH) > 25) hardFailures.push('ask-ink-hue');
  const bidH = hueOf(palette.bid), bidInkH = hueOf(chrome.bidInk);
  if (bidH !== null && bidInkH !== null && hueGap(bidH, bidInkH) > 25) hardFailures.push('bid-ink-hue');
  const cautSeedH = hueOf(CAUTION), cautH = hueOf(chrome.caution);
  if (cautSeedH !== null && cautH !== null && hueGap(cautSeedH, cautH) > 25) hardFailures.push('caution-hue');

  // 5. Interactive hover & selected state distinction + readability.
  if (chrome.hover === chrome.face) hardFailures.push('hover-distinct');
  if (chrome.selected === chrome.face) hardFailures.push('selected-distinct');
  if (contrastRatio(palette.text, chrome.hover) < 4.5 - 1e-6) hardFailures.push('text-hover');
  if (contrastRatio(palette.text, chrome.selected) < 4.5 - 1e-6) hardFailures.push('text-selected');

  // 6. Glassmorphism adverse-backdrop envelope check.
  const backdrops = [palette.bg, palette.bid, palette.ask, palette.ui, '#000000', '#ffffff'];
  let minGlassText = Infinity;
  let minGlassMuted = Infinity;
  if (chrome.profile === 'translucent') {
    const glPanel = parseColorSpec(chrome.glSurface);
    const glHi = parseColorSpec(chrome.glSurfaceHi);
    if (!glPanel || !glHi) {
      hardFailures.push('glass-format');
      minGlassText = 0;
      minGlassMuted = 0;
    } else {
      for (const spec of [glPanel, glHi]) {
        for (const b of backdrops) {
          const comp = mixHex(b, spec.hex, spec.alpha);
          const tr = contrastRatio(palette.text, comp);
          const mr = contrastRatio(palette.muted, comp);
          if (tr < minGlassText) minGlassText = tr;
          if (mr < minGlassMuted) minGlassMuted = mr;
        }
      }
      if (minGlassText < 7.0 - 1e-6) hardFailures.push('glass-text');
      if (minGlassMuted < 4.5 - 1e-6) hardFailures.push('glass-muted');
    }
  }

  // 7. Profile-specific material-quality metrics.
  const metrics: CompatibilityMetric[] = [];
  const addMetric = (id: string, actual: number, target: number): void => {
    metrics.push({ id, actual, target, pass: actual >= target - 1e-6 });
  };

  if (chrome.profile === 'bevel') {
    const ys = [chrome.bevelOuterDark, chrome.bevelInnerDark, chrome.face, chrome.bevelInnerLight, chrome.bevelOuterLight].map(lightness);
    const ordered = ys[0]! < ys[1]! && ys[1]! < ys[2]! && ys[2]! < ys[3]! && ys[3]! < ys[4]!;
    addMetric('bevel-order', ordered ? 1 : 0, 1);
    const weakSide = Math.min(contrastRatio(chrome.bevelOuterLight, chrome.face), contrastRatio(chrome.face, chrome.bevelOuterDark));
    addMetric('bevel-weak-side', weakSide, 1.2);
    addMetric('bevel-span', contrastRatio(chrome.bevelOuterLight, chrome.bevelOuterDark), 4.0);
    addMetric('bevel-well-step', Math.abs(oklch(chrome.face)[0] - oklch(chrome.well)[0]), 0.07);
  } else if (chrome.profile === 'machined') {
    addMetric('machined-deck-step', Math.abs(oklch(chrome.face)[0] - oklch(chrome.deck)[0]), 0.04);
    addMetric('machined-rim-order', lightness(chrome.hi) > lightness(chrome.lo) ? 1 : 0, 1);
  } else if (chrome.profile === 'material') {
    const step = Math.max(
      Math.abs(oklch(chrome.tint)[0] - oklch(palette.panel)[0]),
      Math.abs(oklch(chrome.face)[0] - oklch(chrome.tint)[0]),
    );
    addMetric('material-elevation-step', step, 0.025);
  } else if (chrome.profile === 'extruded') {
    const hiComp = palette.dark ? mixHex(chrome.neuBg, chrome.neuHi, 0.72) : chrome.neuHi;
    const loSpec = parseColorSpec(chrome.neuLo);
    const loComp = loSpec ? mixHex(chrome.neuBg, loSpec.hex, loSpec.alpha) : chrome.neuBg;
    addMetric('neu-light-shadow', contrastRatio(hiComp, chrome.neuBg), 1.15);
    addMetric('neu-dark-shadow', contrastRatio(chrome.neuBg, loComp), 1.15);
  } else if (chrome.profile === 'translucent') {
    addMetric('glass-text-envelope', minGlassText, 7.0);
    addMetric('glass-muted-envelope', minGlassMuted, 4.5);
  } else if (chrome.profile === 'minimal') {
    const mmStep = Math.max(
      Math.abs(oklch(chrome.face)[0] - oklch(palette.panel)[0]),
      Math.abs(oklch(chrome.face)[0] - oklch(chrome.deck)[0]),
    );
    addMetric('minimal-matte-step', mmStep, 0.024);
    addMetric('minimal-edge-contrast', contrastRatio(chrome.edge, palette.panel), 3.0);
  } else {
    addMetric('flat-edge-contrast', contrastRatio(chrome.edge, palette.panel), 3.0);
    addMetric('flat-state-contrast', contrastRatio(palette.text, chrome.selected), 4.5);
  }

  const quality = metrics.length > 0
    ? Math.min(...metrics.map(m => Math.min(1, m.target > 0 ? m.actual / m.target : 1)))
    : 1;

  return {
    hardPass: hardFailures.length === 0,
    hardFailures,
    quality,
    adaptation: chrome.adaptation,
    metrics,
  };
}
