/**
 * Material-aware OKLCH surface resolver (Phase 4 contract).
 *
 * Separates physical UI chrome derivation from financial data colours (`bg`, candles, heatmap, bid/ask):
 * derives perceptual OKLCH surface steps with closed-form WCAG photometric headroom clamping across
 * 6 material profiles (`machined`, `bevel`, `flat`, `material`, `extruded`, `translucent`) plus `legacy`
 * (`baseline` with `finish: 'auto'`, preserving original palette behavior byte-for-byte).
 */
import {
  contrastRatio, hexAtLuminance, hexOfOklch, huePreservingInk, lightness, mixHex, oklch, rgbaHex,
} from './colour.ts';
import type { ResolvedLook } from './look.ts';
import { CAUTION, chromeFor, type Chrome, type Palette } from './theme.ts';

export type ChromeProfile = 'machined' | 'bevel' | 'flat' | 'material' | 'extruded' | 'translucent' | 'minimal' | 'legacy';
export type SurfaceMaterial = 'solid' | 'glass';
export type AdaptationTier = 'natural' | 'adapted' | 'limited';

export interface ResolvedChrome extends Chrome {
  profile: ChromeProfile;
  bidInk: string;
  askInk: string;
  deck: string;
  tint: string;
  hover: string;
  selected: string;
  bevelOuterLight: string;
  bevelInnerLight: string;
  bevelInnerDark: string;
  bevelOuterDark: string;
  barEnd: string;
  neuBg: string;
  neuHi: string;
  neuLo: string;
  neuEdge: string;
  glassOpacity: number;
  glassHiOpacity: number;
  glSurface: string;
  glSurfaceHi: string;
  glBorder: string;
  glRim: string;
  adaptation: AdaptationTier;
}

export function chromeProfileFor(look: ResolvedLook): ChromeProfile {
  if (look.design === 'baseline' && !look.finishCustom) return 'legacy';
  if (look.frame === 'bevel') return 'bevel';
  if (look.finish === 'machined') return 'machined';
  if (look.philosophy === 'material') return 'material';
  if (look.philosophy === 'neumorphism') return 'extruded';
  if (look.philosophy === 'glassmorphism') return 'translucent';
  if (look.philosophy === 'minimal') return 'minimal';
  return 'flat';
}

export function chromeCacheKey(themeKeyStr: string, look: ResolvedLook, material: SurfaceMaterial = 'solid'): string {
  return `${themeKeyStr}|${look.design}|${look.frame}|${look.finish}|${look.finishCustom ? 1 : 0}|${material}`;
}

interface AllowBounds {
  minY: number;
  maxY: number;
  textReq: number;
  mutedReq: number;
}

/** Closed-form allowable surface luminance range [minY, maxY] preserving text >= 7:1 and muted >= 4.5:1. */
function allowableSurfaceY(p: Palette): AllowBounds {
  const tY = lightness(p.text);
  const mY = lightness(p.muted);
  const panTextR = contrastRatio(p.text, p.panel);
  const panMutedR = contrastRatio(p.muted, p.panel);
  const textReq = Math.min(7.0, panTextR);
  const mutedReq = Math.min(4.5, panMutedR);
  if (p.dark) {
    const hiText = tY > 0 ? (tY + 0.05) / Math.max(1, textReq) - 0.05 : 1;
    const hiMuted = mY > 0 ? (mY + 0.05) / Math.max(1, mutedReq) - 0.05 : 1;
    const maxY = Math.max(0, Math.min(1, hiText, hiMuted));
    return { minY: 0, maxY, textReq, mutedReq };
  }
  const loText = Math.max(1, textReq) * (tY + 0.05) - 0.05;
  const loMuted = Math.max(1, mutedReq) * (mY + 0.05) - 0.05;
  const minY = Math.max(0, Math.min(1, Math.max(loText, loMuted)));
  return { minY, maxY: 1, textReq, mutedReq };
}

/** Whether `hex` satisfies both text and muted contrast requirements (post 8-bit quantization). */
function surfacePasses(hex: string, p: Palette, allow: AllowBounds): boolean {
  return contrastRatio(p.text, hex) >= allow.textReq - 1e-6 && contrastRatio(p.muted, hex) >= allow.mutedReq - 1e-6;
}

/** Clamp structural chroma so neon accents or saturated panels never blow out physical hardware surfaces. */
function structuralChroma(panC: number, maxC = 0.055): number {
  if (panC <= maxC) return panC;
  return Math.min(0.11, maxC + (panC - maxC) * 0.28);
}

/**
 * Produce an OKLCH surface colour at `(targetL, C, h)` clamped into `[allow.minY, allow.maxY]`
 * and rechecked after 8-bit sRGB quantization so WCAG readability never drifts off by a rounding step.
 */
function safeSurfaceAtL(targetL: number, C: number, h: number, p: Palette, allow: AllowBounds): string {
  const clampedL = Math.min(1, Math.max(0, targetL));
  const raw = hexOfOklch(clampedL, C, h);
  if (surfacePasses(raw, p, allow)) return raw;
  const boundY = p.dark ? allow.maxY : allow.minY;
  let hex = hexAtLuminance(boundY, C, h, p.dark ? 'atMost' : 'atLeast');
  if (surfacePasses(hex, p, allow)) return hex;
  let [L] = oklch(hex);
  const step = p.dark ? -0.004 : 0.004;
  for (let i = 0; i < 25; i++) {
    L = Math.min(1, Math.max(0, L + step));
    const cand = hexOfOklch(L, C, h);
    if (surfacePasses(cand, p, allow)) return cand;
    hex = cand;
  }
  return surfacePasses(p.panel, p, allow) ? p.panel : hex;
}

/** Produce an OKLCH surface colour at target relative luminance `targetY` clamped into `[allow.minY, allow.maxY]`. */
function safeSurfaceAtY(targetY: number, C: number, h: number, p: Palette, allow: AllowBounds): string {
  const y = Math.max(allow.minY, Math.min(allow.maxY, targetY));
  let hex = hexAtLuminance(y, C, h, p.dark ? 'atMost' : 'atLeast');
  if (surfacePasses(hex, p, allow)) return hex;
  const [L] = oklch(hex);
  return safeSurfaceAtL(L, C, h, p, allow);
}

/** Move `from` toward `to` until it meets `ratio` contrast against every surface in `against`. */
function solveEdge(from: string, to: string, against: readonly string[], start: number, ratio: number): string {
  const worst = (tone: string): number => Math.min(...against.map(s => contrastRatio(tone, s)));
  let amount = start;
  let tone = mixHex(from, to, amount);
  while (amount < 1 && worst(tone) < ratio) {
    amount = Math.min(1, amount + 0.04);
    tone = mixHex(from, to, amount);
  }
  return tone;
}

/**
 * Derive a title-bar gradient endpoint shifted toward `ui` while guaranteeing `contrast(barText, barEnd) >= 4.5`
 * (and midpoint contrast across the gradient) on every theme — fixing Slate, Terminal, Amber, and Blue Mode.
 */
function solveBarEnd(bar: string, barText: string, ui: string, dark: boolean): string {
  const barR = contrastRatio(barText, bar);
  const targetR = barR >= 7.5 ? Math.min(7.5, barR * 0.90) : Math.min(5.0, barR);
  const minR = Math.min(4.6, barR);
  const ok = (cand: string, req: number): boolean =>
    contrastRatio(barText, cand) >= req && contrastRatio(barText, mixHex(bar, cand, 0.5)) >= req;

  const rawMix = mixHex(bar, ui, dark ? 0.28 : 0.22);
  if (ok(rawMix, targetR)) return rawMix;

  const [, rawC, rawH] = oklch(rawMix);
  const txtY = lightness(barText);
  const barY = lightness(bar);
  const textIsLighter = txtY >= barY;

  for (const req of [targetR, minR]) {
    if (textIsLighter) {
      const maxY = Math.max(0, (txtY + 0.05) / (req + 0.08) - 0.05);
      const goalY = Math.min(lightness(rawMix), maxY);
      const cand = hexAtLuminance(goalY, Math.min(rawC, 0.14), rawH, 'atMost');
      if (ok(cand, req)) return cand;
    } else {
      const minY = Math.min(1, (req + 0.08) * (txtY + 0.05) - 0.05);
      const goalY = Math.max(lightness(rawMix), minY);
      const cand = hexAtLuminance(goalY, Math.min(rawC, 0.14), rawH, 'atLeast');
      if (ok(cand, req)) return cand;
    }
    for (let k = dark ? 0.24 : 0.20; k >= 0.02; k -= 0.02) {
      const cand = mixHex(bar, ui, k);
      if (ok(cand, req)) return cand;
    }
  }
  return bar;
}

interface BevelRamp {
  outerLight: string;
  innerLight: string;
  innerDark: string;
  outerDark: string;
}

/** Build a strictly ordered 5-tone lighting ramp (`outerDark < innerDark < face < innerLight < outerLight`). */
function solveBevelRamp(face: string, p: Palette, panH: number, edgeC: number, isClassicLight: boolean, isClassicDark: boolean): BevelRamp {
  if (isClassicLight) {
    return { outerLight: '#ffffff', innerLight: '#dfdfdf', innerDark: '#808080', outerDark: '#0a0a0a' };
  }
  if (isClassicDark) {
    return { outerLight: '#687182', innerLight: '#424856', innerDark: '#14171d', outerDark: '#060709' };
  }
  const faceY = lightness(face);
  const [faceL] = oklch(face);

  if (p.dark) {
    const maxDarkY = Math.max(0, (faceY + 0.05) / 1.55 - 0.05);
    const outerDarkY = Math.min(0.0025, maxDarkY);
    let outerDark = outerDarkY <= 0.0004 ? '#000000' : hexAtLuminance(outerDarkY, edgeC, panH, 'atMost');
    if (lightness(outerDark) >= faceY && faceY > 0) outerDark = '#000000';
    const odY = lightness(outerDark);

    let innerDark = hexAtLuminance(odY + (faceY - odY) * 0.42, edgeC, panH, 'nearest');
    if (lightness(innerDark) <= odY || lightness(innerDark) >= faceY) {
      innerDark = mixHex(outerDark, face, 0.5);
    }

    const minLightY = Math.max(1.65 * (faceY + 0.05) - 0.05, 4.35 * (odY + 0.05) - 0.05);
    const idealLightY = Math.min(0.48, Math.max(minLightY, 3.35 * (faceY + 0.05) - 0.05));
    let outerLight = hexAtLuminance(idealLightY, edgeC, panH, 'atLeast');
    if (lightness(outerLight) <= faceY && faceY < 1) outerLight = '#ffffff';
    const [olL] = oklch(outerLight);

    let innerLight = hexOfOklch(faceL + (olL - faceL) * 0.46, edgeC, panH);
    if (lightness(innerLight) <= faceY || lightness(innerLight) >= lightness(outerLight)) {
      innerLight = mixHex(face, outerLight, 0.5);
    }
    return { outerLight, innerLight, innerDark, outerDark };
  }

  const outerLight = '#ffffff';
  let innerLight = hexAtLuminance(faceY + (1.0 - faceY) * 0.48, edgeC, panH, 'nearest');
  if (faceY < 1 && (lightness(innerLight) <= faceY || lightness(innerLight) >= 1)) {
    innerLight = mixHex(face, '#ffffff', 0.5);
  }
  const innerDarkY = Math.max(0.08, faceY * 0.42);
  let innerDark = hexAtLuminance(innerDarkY, edgeC, panH, 'nearest');
  if (lightness(innerDark) >= faceY) innerDark = mixHex(face, '#000000', 0.35);

  const outerDarkY = Math.min(0.025, lightness(innerDark) * 0.25);
  let outerDark = hexAtLuminance(outerDarkY, edgeC, panH, 'atMost');
  if (lightness(outerDark) >= lightness(innerDark)) outerDark = '#0a0a0a';
  return { outerLight, innerLight, innerDark, outerDark };
}

/** Solve minimum translucent opacity passing text & muted readability across representative adverse backdrops. */
function solveGlassOpacity(baseHex: string, p: Palette, allow: AllowBounds, floor: number): number {
  const backdrops = [p.bg, p.bid, p.ask, p.ui, '#000000', '#ffffff'];
  const passes = (alpha: number): boolean => {
    for (const b of backdrops) {
      const comp = mixHex(b, baseHex, alpha);
      if (contrastRatio(p.text, comp) < allow.textReq - 1e-6) return false;
      if (contrastRatio(p.muted, comp) < allow.mutedReq - 1e-6) return false;
    }
    return true;
  };
  if (passes(floor)) return +floor.toFixed(2);
  let lo = floor, hi = 1.0;
  for (let i = 0; i < 14; i++) {
    const mid = (lo + hi) / 2;
    if (passes(mid)) hi = mid; else lo = mid;
  }
  const rounded = Math.min(1, Math.ceil(hi * 100) / 100);
  return passes(rounded) ? rounded : 1;
}

/** Derive distinct interactive `hover` and `selected` tones that preserve readable primary text. */
function solveStates(face: string, p: Palette, allow: AllowBounds, panH: number, surfC: number): { hover: string; selected: string } {
  const [faceL] = oklch(face);
  const [, uiC, uiH] = oklch(p.ui);
  // Hover: nudge lightness away from bg where headroom exists, else step slightly inward so hover stays distinct & readable.
  let hover = safeSurfaceAtL(faceL + (p.dark ? 0.042 : -0.036), surfC, panH, p, allow);
  if (hover === face || Math.abs(oklch(hover)[0] - faceL) < 0.015) {
    hover = safeSurfaceAtL(faceL + (p.dark ? -0.042 : 0.036), surfC, panH, p, allow);
  }
  if (hover === face) {
    hover = hexOfOklch(faceL, Math.min(0.06, Math.max(0.025, uiC * 0.3)), uiH);
  }
  if (hover === face) hover = mixHex(face, p.text, 0.08);

  // Selected: chromatic tint toward `p.ui`, guaranteed >= 4.5:1 (or best achievable) against `p.text`.
  const selReq = Math.min(4.6, contrastRatio(p.text, p.panel));
  let selected = mixHex(face, p.ui, 0.16);
  if (contrastRatio(p.text, selected) < selReq) {
    const [, selC, selH] = oklch(selected);
    const txtY = lightness(p.text);
    const boundY = p.dark
      ? Math.max(0, (txtY + 0.05) / (selReq + 0.1) - 0.05)
      : Math.min(1, (selReq + 0.1) * (txtY + 0.05) - 0.05);
    selected = hexAtLuminance(boundY, Math.min(selC, 0.12), selH, p.dark ? 'atMost' : 'atLeast');
  }
  if (selected === face) {
    selected = mixHex(face, p.text, p.dark ? 0.14 : 0.12);
    if (contrastRatio(p.text, selected) < selReq) {
      selected = mixHex(face, p.dark ? '#000000' : '#ffffff', 0.14);
    }
  }
  return { hover, selected };
}

/** Derive Neumorphism substrate + opposing light/dark shadows with verifiable composited headroom. */
function solveNeumorphism(
  p: Palette,
  allow: AllowBounds,
  panL: number,
  panH: number,
  surfC: number,
  edgeC: number,
  baseEdge: string,
): { neuBg: string; neuHi: string; neuLo: string; neuEdge: string; limited: boolean } {
  let neuBg: string;
  let limited = false;
  if (p.dark) {
    // Need neuBgY >= 0.011 so dark shadow composited at 0.78 reaches >= 1.18:1 against neuBg.
    const minNeuY = 0.0112;
    if (allow.maxY < minNeuY) {
      limited = true;
      neuBg = safeSurfaceAtY(allow.maxY, surfC, panH, p, allow);
    } else {
      const targetL = Math.max(panL + 0.055, 0.285);
      const raw = hexOfOklch(targetL, surfC, panH);
      const y = Math.max(minNeuY, Math.min(allow.maxY, lightness(raw)));
      neuBg = safeSurfaceAtY(y, surfC, panH, p, allow);
    }
    const neuBgY = lightness(neuBg);
    const [neuL] = oklch(neuBg);
    const loAlpha = neuBgY < 0.016 ? 0.84 : 0.74;
    const neuLo = rgbaHex('#000000', loAlpha);
    // Dark theme applies --neu-hi at 72% alpha over --neu-bg in chrome.css; ensure composited contrast >= 1.25.
    let hiL = Math.min(0.64, neuL + 0.16);
    let neuHi = hexOfOklch(hiL, edgeC, panH);
    while (hiL < 0.85 && contrastRatio(mixHex(neuBg, neuHi, 0.72), neuBg) < 1.28) {
      hiL = Math.min(0.85, hiL + 0.03);
      neuHi = hexOfOklch(hiL, edgeC, panH);
    }
    const loComp = mixHex(neuBg, '#000000', loAlpha);
    const hiComp = mixHex(neuBg, neuHi, 0.72);
    if (contrastRatio(neuBg, loComp) < 1.15 || contrastRatio(hiComp, neuBg) < 1.15) limited = true;
    const neuEdge = rgbaHex(baseEdge, limited ? 0.64 : 0.44);
    return { neuBg, neuHi, neuLo, neuEdge, limited };
  }

  // Light theme: need neuBgY <= 0.860 so #ffffff highlight reaches >= 1.15:1 against neuBg.
  const maxNeuY = 0.858;
  if (allow.minY > maxNeuY) {
    limited = true;
    neuBg = safeSurfaceAtY(allow.minY, surfC, panH, p, allow);
  } else {
    const idealY = Math.min(0.815, Math.max(allow.minY + 0.008, 0.76));
    neuBg = safeSurfaceAtY(Math.min(maxNeuY, idealY), surfC, panH, p, allow);
  }
  const [neuL] = oklch(neuBg);
  const neuHi = '#ffffff';
  const loSolid = hexOfOklch(Math.max(0.35, neuL - 0.24), edgeC, panH);
  const neuLo = rgbaHex(loSolid, 0.74);
  const loComp = mixHex(neuBg, loSolid, 0.74);
  if (contrastRatio(neuHi, neuBg) < 1.15 || contrastRatio(neuBg, loComp) < 1.15) limited = true;
  const neuEdge = rgbaHex(baseEdge, limited ? 0.62 : 0.34);
  return { neuBg, neuHi, neuLo, neuEdge, limited };
}

/** Derive Material Design tonal elevation container (`--md-tint`, ΔL >= 0.025 from panel where headroom allows). */
function solveMaterialTint(
  p: Palette,
  allow: AllowBounds,
  panL: number,
  panH: number,
  surfC: number,
): { tint: string; limited: boolean } {
  const [, uiC, uiH] = oklch(p.ui);
  const tintC = Math.min(0.032, Math.max(surfC * 0.75, Math.min(uiC * 0.2, 0.022)));
  const tintH = uiC > 0.02 ? uiH : panH;
  const targetStep = 0.036;
  let cand = safeSurfaceAtL(panL + (p.dark ? targetStep : -targetStep), tintC, tintH, p, allow);
  if (Math.abs(oklch(cand)[0] - panL) < 0.025) {
    // Try opposite direction if headroom exists (e.g. dark theme panel already near allow.maxY -> recessed tonal container).
    const alt = safeSurfaceAtL(panL + (p.dark ? -targetStep : targetStep), tintC, tintH, p, allow);
    if (Math.abs(oklch(alt)[0] - panL) > Math.abs(oklch(cand)[0] - panL)) cand = alt;
  }
  const limited = Math.abs(oklch(cand)[0] - panL) < 0.0245;
  return { tint: cand, limited };
}

const resolvedCache = new WeakMap<Palette, Map<string, ResolvedChrome>>();

export function resolveChrome(palette: Palette, look: ResolvedLook, material: SurfaceMaterial = 'solid'): ResolvedChrome {
  const subKey = `${look.design}|${look.frame}|${look.finish}|${look.finishCustom ? 1 : 0}|${material}`;
  let byLook = resolvedCache.get(palette);
  const cached = byLook?.get(subKey);
  if (cached) return cached;

  const profile = chromeProfileFor(look);
  const base = chromeFor(palette);
  const allow = allowableSurfaceY(palette);
  const [panL, panC, panH] = oklch(palette.panel);
  const [bgL] = oklch(palette.bg);
  const surfC = structuralChroma(panC, profile === 'bevel' || profile === 'extruded' ? 0.05 : 0.06);
  const edgeC = Math.min(panC, 0.024);

  const isClassicLight = palette.frame === 'bevel' && !palette.dark && palette.chrome?.face === '#c0c0c0' && surfacePasses('#c0c0c0', palette, allow);
  const isClassicDark = palette.frame === 'bevel' && palette.dark && palette.chrome?.face === '#262a33' && surfacePasses('#262a33', palette, allow);

  // Common Material / Neumorphism / Glass derivations (always valid even when finish overrides profile)
  const mat = solveMaterialTint(palette, allow, panL, panH, surfC);
  const neu = solveNeumorphism(palette, allow, panL, panH, surfC, edgeC, base.edge);

  // Legacy profile: Baseline + Auto preserves original chromeFor(palette) byte-for-byte on every Chrome field.
  if (profile === 'legacy') {
    const bevel = solveBevelRamp(base.face, palette, panH, edgeC, isClassicLight, isClassicDark);
    const barEnd = solveBarEnd(base.bar, base.barText, palette.ui, palette.dark);
    const deck = safeSurfaceAtL(oklch(base.face)[0] + (palette.dark ? -0.04 : 0.03), surfC, panH, palette, allow);
    const { hover, selected } = solveStates(base.face, palette, allow, panH, surfC);
    const glBase = palette.panel;
    const glassOpacity = solveGlassOpacity(glBase, palette, allow, material === 'glass' ? 0.78 : 0.74);
    const glassHiOpacity = solveGlassOpacity(base.face, palette, allow, material === 'glass' ? 0.78 : 0.74);
    const glSurface = rgbaHex(glBase, glassOpacity);
    const glSurfaceHi = rgbaHex(base.face, glassHiOpacity);
    const glBorder = palette.dark ? mixHex(base.edge, '#ffffff', 0.22) : mixHex(base.edge, '#ffffff', 0.68);
    const glRim = palette.dark ? 'rgba(255,255,255,0.2)' : 'rgba(255,255,255,0.62)';
    const legacySurfaces = [palette.panel, base.face, base.title, deck];
    const bidInk = huePreservingInk(palette.bid, legacySurfaces, 4.6, palette.text);
    const askInk = huePreservingInk(palette.ask, legacySurfaces, 4.6, palette.text);
    const out: ResolvedChrome = {
      ...base,
      profile,
      bidInk,
      askInk,
      deck,
      tint: mat.tint,
      hover,
      selected,
      bevelOuterLight: bevel.outerLight,
      bevelInnerLight: bevel.innerLight,
      bevelInnerDark: bevel.innerDark,
      bevelOuterDark: bevel.outerDark,
      barEnd,
      neuBg: neu.neuBg,
      neuHi: neu.neuHi,
      neuLo: neu.neuLo,
      neuEdge: neu.neuEdge,
      glassOpacity,
      glassHiOpacity,
      glSurface,
      glSurfaceHi,
      glBorder,
      glRim,
      adaptation: 'natural',
    };
    if (!byLook) { byLook = new Map(); resolvedCache.set(palette, byLook); }
    byLook.set(subKey, out);
    return out;
  }

  // Non-legacy profiles: derive face, deck, title, well, hi, lo, edge, edgeLit, bar, barText, shadow, adaptation.
  let face = base.face;
  let deck = base.face;
  let title = base.title;
  let well = base.well;
  let hi = base.hi;
  let lo = base.lo;
  let edge = base.edge;
  let edgeLit = base.edgeLit;
  let bar = base.bar;
  let barText = base.barText;
  let shadow = base.shadow;
  let adaptation: AdaptationTier = 'natural';

  // Ensure bar & barText always meet >= 7:1 when reachable (even on adversarial custom themes).
  if (contrastRatio(barText, bar) < 7.0) {
    barText = contrastRatio('#ffffff', bar) >= contrastRatio('#121418', bar) ? '#ffffff' : '#121418';
  }

  if (profile === 'bevel') {
    const bevelMinY = 0.0108; // Guarantees >= 1.20:1 against #000000 after 8-bit quantization.
    const bevelMaxY = 0.820;  // Guarantees >= 1.20:1 against #ffffff after 8-bit quantization.
    if (isClassicLight) {
      face = '#c0c0c0';
      title = '#c0c0c0';
      well = '#ffffff';
      deck = '#b4b4b4';
      edge = '#0a0a0a';
      edgeLit = '#ffffff';
      hi = '#dfdfdf';
      lo = '#808080';
      bar = '#000080';
      barText = '#ffffff';
      shadow = 'rgba(0,0,0,0.22)';
      adaptation = 'natural';
    } else if (isClassicDark) {
      face = '#262a33';
      title = '#262a33';
      well = '#0b1017';
      deck = '#171b22';
      edge = '#778295';
      edgeLit = '#687182';
      hi = '#424856';
      lo = '#0b0d10';
      bar = '#153a7a';
      barText = '#f4f7ff';
      shadow = 'rgba(0,0,0,0.55)';
      adaptation = 'natural';
    } else if (palette.dark) {
      const pinFace = palette.chrome?.face;
      const pinY = pinFace ? lightness(pinFace) : 0;
      const pinUsable = pinFace !== undefined && pinY >= bevelMinY && pinY <= allow.maxY && surfacePasses(pinFace, palette, allow);
      if (allow.maxY < bevelMinY) {
        adaptation = 'limited';
        face = safeSurfaceAtY(allow.maxY, surfC, panH, palette, allow);
      } else if (pinUsable) {
        face = pinFace;
        adaptation = 'natural';
      } else {
        const targetL = Math.max(panL + 0.14, 0.325);
        const rawY = lightness(hexOfOklch(targetL, surfC, panH));
        const faceY = Math.max(bevelMinY, Math.min(allow.maxY, rawY));
        face = safeSurfaceAtY(faceY, surfC, panH, palette, allow);
        adaptation = Math.abs(oklch(face)[0] - oklch(base.face)[0]) >= 0.03 ? 'adapted' : 'natural';
      }
      const [faceL] = oklch(face);
      // Recessed deck cleanly distinct from button face (e.g. Terminal button vs deck ~1.34:1).
      deck = safeSurfaceAtL(Math.max(Math.min(panL, bgL) + 0.02, faceL - 0.085), surfC, panH, palette, allow);
      if (Math.abs(oklch(deck)[0] - faceL) < 0.04) {
        deck = safeSurfaceAtL(Math.max(0.06, faceL - 0.07), surfC, panH, palette, allow);
      }
      well = safeSurfaceAtL(Math.max(0, Math.min(bgL, faceL - 0.14)), Math.min(surfC, 0.025), panH, palette, allow);
      title = safeSurfaceAtL(Math.max(0.08, faceL - 0.02), surfC, panH, palette, allow);
      shadow = 'rgba(0,0,0,0.55)';
    } else {
      // Light theme in bevel: closed-form intersection of [allow.minY, 1] and [0, bevelMaxY].
      if (allow.minY > bevelMaxY) {
        adaptation = 'limited';
        face = safeSurfaceAtY(allow.minY, surfC, panH, palette, allow);
        if (lightness(face) >= 0.995) {
          // Ensure strictly ordered bevel highlight whenever text/muted permits even 1 step below white.
          const stepDown = hexAtLuminance(Math.max(allow.minY, 0.94), surfC, panH, 'atLeast');
          if (surfacePasses(stepDown, palette, allow)) face = stepDown;
        }
      } else {
        const pinFace = palette.chrome?.face;
        const pinY = pinFace ? lightness(pinFace) : 1;
        if (pinFace && pinY >= allow.minY && pinY <= bevelMaxY && surfacePasses(pinFace, palette, allow)) {
          face = pinFace;
          adaptation = 'natural';
        } else {
          const targetY = Math.min(bevelMaxY - 0.008, Math.max(allow.minY + 0.008, Math.min(lightness(palette.panel) - 0.10, 0.785)));
          face = safeSurfaceAtY(targetY, surfC, panH, palette, allow);
          adaptation = Math.abs(oklch(face)[0] - oklch(base.face)[0]) >= 0.03 ? 'adapted' : 'natural';
        }
      }
      const [faceL] = oklch(face);
      well = '#ffffff';
      // Put deck on the side of face with greater safe headroom so deck vs button is always clearly legible.
      const deckDown = safeSurfaceAtL(faceL - 0.055, surfC, panH, palette, allow);
      const deckUp = safeSurfaceAtL(Math.min(0.985, faceL + 0.055), surfC, panH, palette, allow);
      deck = Math.abs(oklch(deckDown)[0] - faceL) >= 0.04 ? deckDown
        : Math.abs(oklch(deckUp)[0] - faceL) > Math.abs(oklch(deckDown)[0] - faceL) ? deckUp : deckDown;
      title = face;
      shadow = 'rgba(0,0,0,0.22)';
    }
    const bevel = solveBevelRamp(face, palette, panH, edgeC, isClassicLight, isClassicDark);
    if (!isClassicLight && !isClassicDark) {
      hi = bevel.innerLight;
      lo = bevel.innerDark;
      edgeLit = bevel.outerLight;
      const edgeTarget = palette.dark ? hexOfOklch(0.84, Math.min(panC, 0.05), panH) : hexOfOklch(0.18, Math.min(panC, 0.04), panH);
      const reqEdge = adaptation === 'limited' ? 3.2 : 3.1;
      edge = solveEdge(palette.panel, edgeTarget, adaptation === 'limited' ? [palette.panel, face] : [palette.panel], 0.35, reqEdge);
      if (contrastRatio(edge, palette.panel) < 3.0) edge = solveEdge(palette.panel, palette.text, [palette.panel], 0.35, 3.1);
    }
    const barEnd = solveBarEnd(bar, barText, palette.ui, palette.dark);
    const { hover, selected } = solveStates(face, palette, allow, panH, surfC);
    const bevelSurfaces = [palette.panel, face, title, deck];
    const warn = huePreservingInk(palette.ask, bevelSurfaces, 4.6, palette.text);
    const caution = huePreservingInk(CAUTION, bevelSurfaces, 4.6, palette.text);
    const bidInk = huePreservingInk(palette.bid, bevelSurfaces, 4.6, palette.text);
    const askInk = warn;
    const glBase = palette.panel;
    const glassOpacity = solveGlassOpacity(glBase, palette, allow, material === 'glass' ? 0.78 : 0.74);
    const glassHiOpacity = solveGlassOpacity(face, palette, allow, material === 'glass' ? 0.78 : 0.74);
    const out: ResolvedChrome = {
      edge, edgeLit, hi, lo, face, title, well, bar, barText, shadow, warn, caution,
      profile, bidInk, askInk, deck, tint: mat.tint, hover, selected,
      bevelOuterLight: bevel.outerLight, bevelInnerLight: bevel.innerLight,
      bevelInnerDark: bevel.innerDark, bevelOuterDark: bevel.outerDark,
      barEnd,
      neuBg: neu.neuBg, neuHi: neu.neuHi, neuLo: neu.neuLo, neuEdge: neu.neuEdge,
      glassOpacity, glassHiOpacity,
      glSurface: rgbaHex(glBase, glassOpacity),
      glSurfaceHi: rgbaHex(face, glassHiOpacity),
      glBorder: palette.dark ? mixHex(edge, '#ffffff', 0.22) : mixHex(edge, '#ffffff', 0.68),
      glRim: palette.dark ? 'rgba(255,255,255,0.2)' : 'rgba(255,255,255,0.62)',
      adaptation,
    };
    if (!byLook) { byLook = new Map(); resolvedCache.set(palette, byLook); }
    byLook.set(subKey, out);
    return out;
  }

  if (profile === 'machined') {
    const pinFace = palette.chrome?.face;
    const pinValid = pinFace !== undefined && surfacePasses(pinFace, palette, allow);
    if (palette.dark) {
      if (pinValid) {
        face = pinFace;
        const [fL] = oklch(face);
        deck = safeSurfaceAtL(Math.max(0.08, fL - 0.052), surfC, panH, palette, allow);
        if (Math.abs(fL - oklch(deck)[0]) < 0.04) {
          deck = safeSurfaceAtL(Math.max(0.05, fL - 0.055), surfC, panH, palette, allow);
        }
        well = palette.chrome?.well && surfacePasses(palette.chrome.well, palette, allow)
          ? palette.chrome.well
          : safeSurfaceAtL(Math.max(0, fL - 0.14), edgeC, panH, palette, allow);
        title = palette.chrome?.title && surfacePasses(palette.chrome.title, palette, allow)
          ? palette.chrome.title
          : safeSurfaceAtL(Math.max(0.10, fL - 0.03), surfC, panH, palette, allow);
        adaptation = Math.abs(fL - oklch(deck)[0]) >= 0.04 ? 'natural' : 'limited';
      } else {
        const targetFaceL = Math.max(panL + 0.055, 0.26);
        face = safeSurfaceAtL(targetFaceL, surfC, panH, palette, allow);
        const [fL] = oklch(face);
        // Recess deck by 0.055 OKLCH lightness below face (guaranteed inside [0, allow.maxY] on dark themes).
        deck = safeSurfaceAtL(Math.max(0.06, fL - 0.055), surfC, panH, palette, allow);
        well = safeSurfaceAtL(Math.max(0, Math.min(bgL, deck ? oklch(deck)[0] - 0.06 : 0.08)), edgeC, panH, palette, allow);
        title = safeSurfaceAtL(Math.max(0.08, fL - 0.025), surfC, panH, palette, allow);
        const dl = Math.abs(fL - oklch(deck)[0]);
        adaptation = dl < 0.04 ? 'limited' : Math.abs(fL - oklch(base.face)[0]) >= 0.03 ? 'adapted' : 'natural';
      }
      const [fL] = oklch(face);
      hi = palette.chrome?.hi && pinValid ? palette.chrome.hi : hexOfOklch(Math.min(0.68, fL + 0.15), edgeC, panH);
      lo = palette.chrome?.lo && pinValid ? palette.chrome.lo : hexOfOklch(Math.max(0.04, fL - 0.16), edgeC, panH);
      edge = palette.chrome?.edge && pinValid && contrastRatio(palette.chrome.edge, palette.panel) >= 3.0
        ? palette.chrome.edge
        : solveEdge(palette.panel, hexOfOklch(0.82, Math.min(panC, 0.05), panH), [palette.panel], 0.35, 3.1);
      if (contrastRatio(edge, palette.panel) < 3.0) edge = solveEdge(palette.panel, palette.text, [palette.panel], 0.35, 3.1);
      edgeLit = edge;
      shadow = 'rgba(0,0,0,0.48)';
    } else {
      // Light theme in machined: bright milled keycap sitting in a recessed tray (ΔL >= 0.04 where allow.minY permits).
      const minAllowedL = oklch(safeSurfaceAtY(allow.minY, surfC, panH, palette, allow))[0];
      if (pinValid && !isClassicLight) {
        face = pinFace;
        const [fL] = oklch(face);
        const down = safeSurfaceAtL(fL - 0.048, surfC, panH, palette, allow);
        const up = safeSurfaceAtL(Math.min(0.995, fL + 0.048), surfC, panH, palette, allow);
        deck = Math.abs(fL - oklch(down)[0]) >= 0.04 ? down : up;
        title = palette.chrome?.title && surfacePasses(palette.chrome.title, palette, allow) ? palette.chrome.title : deck;
        well = '#ffffff';
        adaptation = Math.abs(fL - oklch(deck)[0]) >= 0.04 ? 'natural' : 'limited';
      } else if (isClassicLight) {
        face = '#c0c0c0';
        deck = safeSurfaceAtL(oklch('#c0c0c0')[0] - 0.046, 0, 0, palette, allow);
        title = '#c8c8c8';
        well = '#ffffff';
        adaptation = 'natural';
      } else if (1.0 - minAllowedL >= 0.042) {
        const faceL = Math.min(0.992, Math.max(panL, minAllowedL + 0.052));
        face = safeSurfaceAtL(faceL, surfC, panH, palette, allow);
        const [fL] = oklch(face);
        deck = safeSurfaceAtL(fL - 0.050, surfC, panH, palette, allow);
        title = safeSurfaceAtL(fL - 0.032, surfC, panH, palette, allow);
        well = '#ffffff';
        const dl = Math.abs(fL - oklch(deck)[0]);
        adaptation = dl < 0.04 ? 'limited' : Math.abs(fL - oklch(base.face)[0]) >= 0.03 ? 'adapted' : 'natural';
      } else {
        // Near-white themes (Light, Blush) where full ΔL >= 0.04 violates muted 4.5:1.
        face = '#ffffff';
        deck = safeSurfaceAtY(allow.minY, surfC, panH, palette, allow);
        title = deck;
        well = '#ffffff';
        adaptation = 'limited';
      }
      const [fL] = oklch(face);
      hi = '#ffffff';
      lo = hexOfOklch(Math.max(0.50, fL - 0.16), edgeC, panH);
      const reqEdge = adaptation === 'limited' ? 3.2 : 3.1;
      edge = solveEdge(palette.panel, palette.text, adaptation === 'limited' ? [palette.panel, face] : [palette.panel], 0.36, reqEdge);
      edgeLit = edge;
      shadow = 'rgba(0,0,0,0.18)';
    }
  } else if (profile === 'material') {
    const tint = mat.tint;
    const [tL] = oklch(tint);
    deck = tint;
    if (palette.dark) {
      // Elevate buttons above tonal container where headroom permits, else elevate opposite side cleanly.
      const above = safeSurfaceAtL(tL + 0.032, surfC, panH, palette, allow);
      face = Math.abs(oklch(above)[0] - panL) >= 0.025 ? above : tint;
      title = tint;
      well = safeSurfaceAtL(Math.max(0.04, Math.min(bgL, panL - 0.04)), edgeC, panH, palette, allow);
      hi = hexOfOklch(Math.min(0.65, oklch(face)[0] + 0.14), edgeC, panH);
      lo = hexOfOklch(Math.max(0.04, oklch(face)[0] - 0.14), edgeC, panH);
    } else {
      face = safeSurfaceAtL(Math.min(1.0, Math.max(panL, tL + 0.032)), surfC, panH, palette, allow);
      title = tint;
      well = '#ffffff';
      hi = '#ffffff';
      lo = hexOfOklch(Math.max(0.55, oklch(face)[0] - 0.14), edgeC, panH);
    }
    const maxStep = Math.max(Math.abs(tL - panL), Math.abs(oklch(face)[0] - tL));
    adaptation = maxStep < 0.0245 ? 'limited' : Math.abs(tL - panL) >= 0.025 ? (Math.abs(oklch(face)[0] - oklch(base.face)[0]) >= 0.03 ? 'adapted' : 'natural') : 'adapted';
    edge = solveEdge(palette.panel, palette.text, adaptation === 'limited' ? [palette.panel, face] : [palette.panel], 0.34, 3.1);
    edgeLit = edge;
    shadow = palette.dark ? 'rgba(0,0,0,0.45)' : 'rgba(0,0,0,0.16)';
  } else if (profile === 'extruded') {
    face = neu.neuBg;
    deck = neu.neuBg;
    title = neu.neuBg;
    well = palette.dark
      ? safeSurfaceAtL(Math.max(0.04, oklch(neu.neuBg)[0] - 0.08), edgeC, panH, palette, allow)
      : safeSurfaceAtL(Math.min(1.0, oklch(neu.neuBg)[0] + 0.05), edgeC, panH, palette, allow);
    hi = neu.neuHi;
    lo = palette.dark ? hexOfOklch(Math.max(0.02, oklch(neu.neuBg)[0] - 0.18), edgeC, panH) : hexOfOklch(Math.max(0.42, oklch(neu.neuBg)[0] - 0.22), edgeC, panH);
    adaptation = neu.limited ? 'limited' : Math.abs(oklch(neu.neuBg)[0] - oklch(base.face)[0]) >= 0.03 ? 'adapted' : 'natural';
    edge = solveEdge(palette.panel, palette.text, adaptation === 'limited' ? [palette.panel, neu.neuBg] : [palette.panel], 0.34, 3.1);
    edgeLit = edge;
    shadow = palette.dark ? 'rgba(0,0,0,0.52)' : 'rgba(0,0,0,0.20)';
  } else if (profile === 'translucent') {
    if (palette.dark) {
      face = safeSurfaceAtL(Math.min(panL + 0.045, 0.28), surfC, panH, palette, allow);
      deck = safeSurfaceAtL(Math.max(0.08, panL - 0.02), surfC, panH, palette, allow);
      title = safeSurfaceAtL(panL + 0.025, surfC, panH, palette, allow);
      well = safeSurfaceAtL(Math.max(0.04, bgL), edgeC, panH, palette, allow);
      hi = hexOfOklch(Math.min(0.68, oklch(face)[0] + 0.16), edgeC, panH);
      lo = hexOfOklch(Math.max(0.04, oklch(face)[0] - 0.14), edgeC, panH);
    } else {
      face = safeSurfaceAtL(Math.max(panL - 0.02, 0.90), surfC, panH, palette, allow);
      deck = safeSurfaceAtL(Math.max(panL - 0.03, 0.88), surfC, panH, palette, allow);
      title = safeSurfaceAtL(panL - 0.015, surfC, panH, palette, allow);
      well = '#ffffff';
      hi = '#ffffff';
      lo = hexOfOklch(Math.max(0.55, oklch(face)[0] - 0.14), edgeC, panH);
    }
    edge = solveEdge(palette.panel, palette.text, [palette.panel], 0.34, 3.1);
    edgeLit = edge;
    shadow = palette.dark ? 'rgba(0,0,0,0.50)' : 'rgba(0,0,0,0.18)';
  } else if (profile === 'minimal') {
    // Modern Minimal (Soft Matte, Linear Slate, Swiss Hairline): velvety low-chroma matte neutral stepping.
    const mmC = Math.min(panC, 0.014);
    if (palette.dark) {
      const targetFaceL = Math.min(0.32, Math.max(panL + 0.056, 0.215));
      face = safeSurfaceAtL(targetFaceL, mmC, panH, palette, allow);
      const [fL] = oklch(face);
      deck = safeSurfaceAtL(Math.max(0.08, Math.min(fL - 0.028, panL + 0.016)), mmC, panH, palette, allow);
      title = safeSurfaceAtL(Math.max(panL + 0.022, (panL + fL) * 0.5), mmC, panH, palette, allow);
      well = safeSurfaceAtL(Math.max(0.04, Math.min(bgL, panL - 0.032)), mmC, panH, palette, allow);
      hi = hexOfOklch(Math.min(0.62, fL + 0.14), Math.min(panC, 0.012), panH);
      lo = hexOfOklch(Math.max(0.03, fL - 0.14), Math.min(panC, 0.012), panH);
    } else {
      const targetFaceL = Math.max(0.885, panL - 0.036);
      const candDown = safeSurfaceAtL(targetFaceL, mmC, panH, palette, allow);
      const candUp = safeSurfaceAtL(Math.min(1.0, panL + 0.032), mmC, panH, palette, allow);
      face = Math.abs(oklch(candDown)[0] - panL) >= Math.abs(oklch(candUp)[0] - panL) ? candDown : candUp;
      const [fL] = oklch(face);
      deck = safeSurfaceAtL(Math.max(0.865, Math.min(panL, fL) - 0.022), mmC, panH, palette, allow);
      title = safeSurfaceAtL((panL + fL) * 0.5, mmC, panH, palette, allow);
      well = '#ffffff';
      hi = '#ffffff';
      lo = hexOfOklch(Math.max(0.56, fL - 0.14), Math.min(panC, 0.012), panH);
    }
    const mmStep = Math.max(Math.abs(oklch(face)[0] - panL), Math.abs(oklch(face)[0] - oklch(deck)[0]));
    adaptation = mmStep < 0.024 ? 'limited' : Math.abs(oklch(face)[0] - oklch(base.face)[0]) >= 0.03 ? 'adapted' : 'natural';
    edge = solveEdge(palette.panel, palette.text, adaptation === 'limited' ? [palette.panel, face] : [palette.panel], 0.34, 3.1);
    edgeLit = edge;
    shadow = palette.dark ? 'rgba(0,0,0,0.52)' : 'rgba(15,23,42,0.12)';
  } else {
    // 'flat' profile (Precision Workstation, Avionics MFD, Vellum Drafting, or explicit finish: 'flat').
    const pinFace = palette.chrome?.face;
    const pinValid = pinFace !== undefined && surfacePasses(pinFace, palette, allow);
    if (pinValid) {
      face = pinFace;
      title = palette.chrome?.title && surfacePasses(palette.chrome.title, palette, allow) ? palette.chrome.title : face;
      well = palette.chrome?.well && surfacePasses(palette.chrome.well, palette, allow) ? palette.chrome.well : base.well;
      deck = safeSurfaceAtL(oklch(face)[0] + (palette.dark ? -0.04 : 0.03), surfC, panH, palette, allow);
    } else if (palette.dark) {
      // Quiet matte dark keycaps (preserves Terminal's dark phosphor CRT identity on Avionics MFD).
      face = safeSurfaceAtL(panL + 0.035, surfC, panH, palette, allow);
      title = safeSurfaceAtL(panL + 0.055, surfC, panH, palette, allow);
      deck = safeSurfaceAtL(Math.max(0.04, panL - 0.02), surfC, panH, palette, allow);
      well = safeSurfaceAtL(Math.max(0, Math.min(bgL, panL - 0.05)), edgeC, panH, palette, allow);
    } else {
      face = safeSurfaceAtL(panL - 0.025, surfC, panH, palette, allow);
      title = safeSurfaceAtL(panL - 0.04, surfC, panH, palette, allow);
      deck = safeSurfaceAtL(panL - 0.03, surfC, panH, palette, allow);
      well = '#ffffff';
    }
    hi = palette.dark ? hexOfOklch(Math.min(0.65, oklch(face)[0] + 0.12), edgeC, panH) : '#ffffff';
    lo = palette.dark ? hexOfOklch(Math.max(0.03, oklch(face)[0] - 0.12), edgeC, panH) : hexOfOklch(Math.max(0.55, oklch(face)[0] - 0.14), edgeC, panH);
    edge = palette.chrome?.edge && pinValid && contrastRatio(palette.chrome.edge, palette.panel) >= 3.0
      ? palette.chrome.edge
      : solveEdge(palette.panel, palette.text, [palette.panel, face], 0.34, 3.1);
    edgeLit = edge;
    shadow = palette.dark ? 'rgba(0,0,0,0.35)' : 'rgba(0,0,0,0.14)';
    adaptation = 'natural';
  }

  // Adaptive Glassmorphism opacity across adverse backdrops ([bg, bid, ask, ui, #000000, #ffffff]).
  const panelFloor = look.design === 'acrylic' ? 0.82 : (material === 'glass' ? 0.78 : 0.72);
  const hiFloor = look.design === 'acrylic' ? 0.80 : (material === 'glass' ? 0.78 : 0.72);
  // On tight dark themes where panel sits close to allow.maxY, step the glass tint base slightly darker so opacity stays translucent.
  let glBase = palette.panel;
  if (palette.dark && allow.maxY - lightness(palette.panel) < 0.014) {
    glBase = safeSurfaceAtL(Math.max(0.10, panL - 0.045), surfC, panH, palette, allow);
  } else if (!palette.dark && lightness(palette.panel) - allow.minY < 0.08) {
    glBase = safeSurfaceAtL(Math.min(0.995, panL + 0.02), surfC, panH, palette, allow);
  }
  let glHiBase = face;
  if (palette.dark && allow.maxY - lightness(face) < 0.014) {
    glHiBase = safeSurfaceAtL(Math.max(0.12, oklch(face)[0] - 0.04), surfC, panH, palette, allow);
  } else if (!palette.dark && lightness(face) - allow.minY < 0.08) {
    glHiBase = safeSurfaceAtL(Math.min(0.995, oklch(face)[0] + 0.02), surfC, panH, palette, allow);
  }
  const glassOpacity = solveGlassOpacity(glBase, palette, allow, panelFloor);
  const glassHiOpacity = solveGlassOpacity(glHiBase, palette, allow, hiFloor);
  const glSurface = rgbaHex(glBase, glassOpacity);
  const glSurfaceHi = rgbaHex(glHiBase, glassHiOpacity);
  const glBorder = look.design === 'acrylic'
    ? (palette.dark ? mixHex(edge, '#ffffff', 0.16) : rgbaHex(edge, 0.68))
    : (palette.dark ? mixHex(edge, '#ffffff', 0.22) : mixHex(edge, '#ffffff', 0.68));
  const glRim = look.design === 'acrylic'
    ? (palette.dark ? 'rgba(255,255,255,0.15)' : 'rgba(255,255,255,0.44)')
    : (palette.dark ? 'rgba(255,255,255,0.2)' : 'rgba(255,255,255,0.62)');

  if (profile === 'translucent') {
    adaptation = glassOpacity > 0.94 ? 'limited' : glassOpacity > panelFloor + 0.02 ? 'adapted' : 'natural';
  }

  const bevel = solveBevelRamp(face, palette, panH, edgeC, isClassicLight, isClassicDark);
  const barEnd = solveBarEnd(bar, barText, palette.ui, palette.dark);
  const { hover, selected } = solveStates(face, palette, allow, panH, surfC);
  const checkSurfaces = profile === 'extruded' ? [palette.panel, face, title, deck, neu.neuBg] : [palette.panel, face, title, deck];
  const warn = huePreservingInk(palette.ask, checkSurfaces, 4.6, palette.text);
  const caution = huePreservingInk(CAUTION, checkSurfaces, 4.6, palette.text);
  const bidInk = huePreservingInk(palette.bid, checkSurfaces, 4.6, palette.text);
  const askInk = warn;

  const out: ResolvedChrome = {
    edge,
    edgeLit,
    hi,
    lo,
    face,
    title,
    well,
    bar,
    barText,
    shadow,
    warn,
    caution,
    profile,
    bidInk,
    askInk,
    deck,
    tint: mat.tint,
    hover,
    selected,
    bevelOuterLight: bevel.outerLight,
    bevelInnerLight: bevel.innerLight,
    bevelInnerDark: bevel.innerDark,
    bevelOuterDark: bevel.outerDark,
    barEnd,
    neuBg: neu.neuBg,
    neuHi: neu.neuHi,
    neuLo: neu.neuLo,
    neuEdge: neu.neuEdge,
    glassOpacity,
    glassHiOpacity,
    glSurface,
    glSurfaceHi,
    glBorder,
    glRim,
    adaptation,
  };
  if (!byLook) { byLook = new Map(); resolvedCache.set(palette, byLook); }
  byLook.set(subKey, out);
  return out;
}
