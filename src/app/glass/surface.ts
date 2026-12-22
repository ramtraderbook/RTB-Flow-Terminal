import { lightness } from '../colour.ts';
import { STRENGTH_MID_GAIN } from './waves.ts';

/**
 * Pure optical model for the Glass material's pop-up surfaces (panels and menus) and bars (glass/ui-glass.ts).
 *
 * Bars and splitters always keep their original clear look and numbers regardless of the pop-up glass choice or
 * whether the person is reading a panel. Panels and menus take one of five glass kinds (`clear`, `satin`, `frosted`,
 * `smoked`, `fluted`) with optional 0..100 slider overrides (`rim`, `calm`, `frost`, `split`), an eased reading-calm
 * factor (`reading` 0..1), a sparks Strength share (`strengthShare`), a WCAG contrast luminance guard (`textLimit`),
 * and distance-independent spark placement on the nearest border point (`placePanelSpark`).
 */

export type SurfaceGlass = 'clear' | 'satin' | 'frosted' | 'smoked' | 'fluted';
export const SURFACE_GLASSES: readonly SurfaceGlass[] = ['clear', 'satin', 'frosted', 'smoked', 'fluted'];

/** Each 0..100, or null for the glass's own value. */
export interface GlassSettings {
  kind: SurfaceGlass;
  rim: number | null;
  calm: number | null;
  frost: number | null;
  split: number | null;
}

export const GLASS_DEFAULTS: Readonly<GlassSettings> = Object.freeze({
  kind: 'satin',
  rim: null,
  calm: null,
  frost: null,
  split: null,
});

/** Each glass kind's own slider values (0..100), used wherever a field in `GlassSettings` is null. */
export const GLASS_OWN: Readonly<Record<SurfaceGlass, Readonly<{ rim: number; calm: number; frost: number; split: number }>>> = Object.freeze({
  clear: Object.freeze({ rim: 70, calm: 25, frost: 0, split: 60 }),
  satin: Object.freeze({ rim: 75, calm: 60, frost: 18, split: 60 }),
  frosted: Object.freeze({ rim: 75, calm: 60, frost: 68, split: 60 }),
  smoked: Object.freeze({ rim: 80, calm: 82, frost: 12, split: 45 }),
  fluted: Object.freeze({ rim: 75, calm: 72, frost: 42, split: 55 }),
});

/** How long a panel's inside light eases down when hovered or keyboard-focused, and eases back when left (ms). */
export const READ_DOWN_MS = 250;
export const READ_UP_MS = 600;

/** Minimum WCAG 2.1 contrast ratio enforced on the interior of panels (4.6 leaves margin so 8-bit rounding never dips below 4.5). */
const MIN_TEXT_CONTRAST = 4.6;
/** Stricter contrast ratio enforced on the frosted glass base BEFORE spark or wave light is added, so resting panels stay crisp. */
const FROST_CONTRAST: Readonly<Record<SurfaceGlass, number>> = Object.freeze({
  clear: 6,
  satin: 6,
  smoked: 6,
  frosted: 5.2,
  fluted: 5.2,
});
/** Contact-point glow gain at age 70 ms (shared between `rimLevel` and the fragment shader) and linear knee share of `rimCap`. */
const RIM_GLOW_GAIN = 2.2;
const RIM_KNEE_SHARE = 0.55;

const KIND_SET = new Set<string>(SURFACE_GLASSES);

function readSlider(v: unknown): number | null {
  if (v === null || v === undefined) return null;
  if (typeof v !== 'number' || !Number.isFinite(v)) return null;
  return Math.min(100, Math.max(0, Math.round(v)));
}

/** Validate stored glass settings field by field; anything unknown or non-finite falls back cleanly. */
export function readGlass(raw: unknown): GlassSettings {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return { ...GLASS_DEFAULTS };
  const r = raw as Record<string, unknown>;
  const kind: SurfaceGlass = typeof r.kind === 'string' && KIND_SET.has(r.kind) ? (r.kind as SurfaceGlass) : GLASS_DEFAULTS.kind;
  return {
    kind,
    rim: readSlider(r.rim),
    calm: readSlider(r.calm),
    frost: readSlider(r.frost),
    split: readSlider(r.split),
  };
}

/** Resolve null slider overrides against the chosen glass kind's own defaults, clamped to 0..100. */
export function tuned(s: GlassSettings): { rim: number; calm: number; frost: number; split: number } {
  const own = GLASS_OWN[KIND_SET.has(s.kind) ? s.kind : GLASS_DEFAULTS.kind];
  const clamp = (v: number | null, fallback: number): number =>
    typeof v === 'number' && Number.isFinite(v) ? Math.min(100, Math.max(0, Math.round(v))) : fallback;
  return {
    rim: clamp(s.rim, own.rim),
    calm: clamp(s.calm, own.calm),
    frost: clamp(s.frost, own.frost),
    split: clamp(s.split, own.split),
  };
}

export type Depth = 'bar' | 'panel';

/**
 * Every optical parameter the glass fragment shader reads for one piece of glass.
 * Bars always take the classic clear constants; panels derive every parameter from the chosen kind,
 * slider values, theme polarity and reading-calm ease (`reading` 0..1).
 */
export interface SurfaceLight {
  /** Inside light soft-rolloff ceiling (sRGB 0..1 added on dark themes, blended on light); 0 turns inside light off. */
  cap: number;
  /** Inside touch-wake soft-rolloff ceiling (sRGB 0..1); reduced while reading on a panel, never removed. */
  touchCap: number;
  /** Rim light multiplier applied to sparks, wave crests and touch crests at the border (dimensionless, 0 = none). */
  rimGain: number;
  /** Rim light shoulder roll-off ceiling (sRGB 0..1; 0 = no roll-off, used by bars so they stay unchanged). */
  rimCap: number;
  /** Minimum WCAG contrast ratio enforced on the frosted glass base before light is added (0 on bars; 6 on clear/satin/smoked, 5.2 on frosted/fluted). */
  frostContrast: number;
  /** Chromatic dispersion half-offset at the rim, as a fraction of ripple radius (0 = single band, 0.03 = classic). */
  rimSplit: number;
  /** Chromatic dispersion half-offset inside the glass, as a fraction of ripple radius (0 on satin, frosted, smoked, fluted). */
  insideSplit: number;
  /** Share of the sharp travelling spark ring drawn inside the glass (dimensionless 0..1; 1 on bars and clear, 0 on satin+). */
  insideRing: number;
  /** Whether binocular mirror ghosts are drawn on this piece (0 or 1; 1 on bars and clear, 0 on satin+). */
  insideGhost: number;
  /** Initial Gaussian sigma of the inside spark glow (CSS px; 18 on bars and clear, 56 on satin+). */
  insideGlowSpread: number;
  /** Expansion speed of the inside spark glow sigma (CSS px / ms; 0.06 on bars and clear, 0.035 on satin+). */
  insideGlowSpeed: number;
  /** Amplitude multiplier of the inside spark glow before `cap` roll-off (dimensionless; 2.2 on bars and clear). */
  insideGlowGain: number;
  /** Share of passing wave crest light let into the inside of the glass (dimensionless 0..1; 1 on bars). */
  insideWave: number;
  /** Share of passing wave surface-slope sky glint shown inside the glass (dimensionless 0..1; 1 on bars). */
  insideSlope: number;
  /** Mix share of the blurred heatmap backdrop into the panel tint where the panel overlaps the chart (0..1; 0 on bars). */
  frost: number;
  /** Share of the panel tint mixed toward dark obsidian (dark theme) or deeper slate grey (light theme) for Smoked glass (0..1). */
  tintSmoke: number;
  /** Width of one vertical fluted reed (CSS px; 9 on fluted panels, 0 otherwise). */
  ribWidth: number;
  /** Sideways optical displacement amplitude of a fluted reed on frost and inside glow (CSS px; 0 when not fluted). */
  ribBend: number;
  /** Quiet surface brightness modulation amplitude of a fluted reed behind text (sRGB 0..1; 0 when not fluted). */
  ribShade: number;
}

/**
 * Compute all shader parameters for one piece of glass.
 * A `bar` ignores `s` and `reading` completely so the toolbars, status bar, dock and splitters never change their look.
 * For a `panel`, `reading` in `[0, 1]` eases inside light down while the pointer or keyboard focus is inside it.
 */
export function lightOf(depth: Depth, s: GlassSettings, dark: boolean, reading: number): SurfaceLight {
  if (depth === 'bar') {
    return {
      cap: dark ? 0.12 : 0.1,
      touchCap: dark ? 0.42 : 0.3,
      rimGain: 1,
      rimCap: 0,
      frostContrast: 0,
      rimSplit: 0.03,
      insideSplit: 0.03,
      insideRing: 1,
      insideGhost: 1,
      insideGlowSpread: 18,
      insideGlowSpeed: 0.06,
      insideGlowGain: 2.2,
      insideWave: 1,
      insideSlope: 1,
      frost: 0,
      tintSmoke: 0,
      ribWidth: 0,
      ribBend: 0,
      ribShade: 0,
    };
  }
  const t = tuned(s);
  const r = Number.isFinite(reading) ? Math.min(1, Math.max(0, reading)) : 0;
  const kind: SurfaceGlass = KIND_SET.has(s.kind) ? s.kind : GLASS_DEFAULTS.kind;
  const isClear = kind === 'clear';
  const rimGain = (t.rim / 100) * 1.45;
  const rimSplit = (t.split / 100) * 0.05;
  const frost = (t.frost / 100) * 0.75;
  // `calm` is how much the inside is held back: 0 = unrestrained, 100 = completely quiet inside.
  // Exponent 1.2 puts Clear's default calm (25) right at today's 0.12 / 0.10 cap while giving Satin/Smoked fine headroom.
  const insideOpen = (1 - t.calm / 100) ** 1.2;
  const readInside = 1 - 0.78 * r;
  const readTouch = 1 - 0.65 * r;
  const cap = (dark ? 0.17 : 0.14) * insideOpen * readInside;
  // Touch light stays perceptible even at maximum calm and while reading, only scaled back so it never competes with text.
  const touchCap = (dark ? 0.42 : 0.3) * (0.25 + 0.75 * insideOpen) * readTouch;
  return {
    cap,
    touchCap,
    rimGain,
    rimCap: dark ? 1.05 : 0.95,
    frostContrast: FROST_CONTRAST[kind],
    rimSplit,
    insideSplit: isClear ? rimSplit : 0,
    insideRing: isClear ? 1 : 0,
    insideGhost: isClear ? 1 : 0,
    insideGlowSpread: isClear ? 18 : 56,
    insideGlowSpeed: isClear ? 0.06 : 0.035,
    insideGlowGain: isClear ? 2.2 : 1.15,
    insideWave: (isClear ? 0.9 : 0.35) * insideOpen * readInside,
    insideSlope: (isClear ? 0.8 : 0.25) * insideOpen * readInside,
    frost,
    tintSmoke: kind === 'smoked' ? (dark ? 0.38 : 0.16) : 0,
    ribWidth: kind === 'fluted' ? 9 : 0,
    ribBend: kind === 'fluted' ? 44 : 0,
    ribShade: kind === 'fluted' ? (dark ? 0.036 : 0.042) : 0,
  };
}

/**
 * The sparks' share of the person's Strength (`strengthGain(strength)` from waves.ts):
 * - exactly `1` at the default Strength (`STRENGTH_MID_GAIN = 0.75`),
 * - linearly down to `0.25` at Strength 0 (`gain = 0.1875`),
 * - gently growing as the square root up to `2` at Strength 100 (`gain = 3.0`), so maximum Strength feels livelier without blinding borders.
 */
export function strengthShare(gain: number): number {
  if (!(typeof gain === 'number' && Number.isFinite(gain) && gain > 0)) return 0;
  const ratio = gain / STRENGTH_MID_GAIN;
  return ratio <= 1 ? ratio : Math.min(2, Math.sqrt(ratio));
}

/**
 * WCAG relative luminance (0..1) that the interior of a panel may not cross so every colour in `texts` keeps at least
 * `ratio` contrast (default 4.6:1 so 8-bit quantization never dips below 4.5:1): a ceiling on a dark theme, a floor on
 * a light theme. Where the bare `tint` already gives a text less than `ratio`, returns `lightness(tint)` itself so glass
 * frost or light may not cost any contrast.
 */
export function textLimit(tint: string, texts: readonly string[], dark: boolean, ratio: number = MIN_TEXT_CONTRAST): number {
  const yTint = lightness(tint);
  if (!texts.length) return yTint;
  const target = Number.isFinite(ratio) && ratio > 1 ? ratio : MIN_TEXT_CONTRAST;
  let limit = dark ? 1 : 0;
  for (const tx of texts) {
    const yText = lightness(tx);
    if (dark) {
      const raw = (yText + 0.05) / target - 0.05;
      const bound = raw > yTint ? Math.max(yTint, raw - 1e-6) : yTint;
      if (bound < limit) limit = bound;
    } else {
      const raw = target * (yText + 0.05) - 0.05;
      const bound = raw < yTint ? Math.min(yTint, raw + 1e-6) : yTint;
      if (bound > limit) limit = bound;
    }
  }
  return dark ? Math.min(1, Math.max(yTint, limit)) : Math.max(0, Math.min(yTint, limit));
}

/** Axis-aligned box in window CSS pixels. */
export interface RectBox { x: number; y: number; w: number; h: number }

/** A panel spark placed on the panel's border as normalized shares `(u, v)` in `[0, 1]` and size-only `strength`. */
export interface PanelSparkSpec {
  /** Horizontal share across the panel (`0` left edge, `1` right edge). */
  u: number;
  /** Vertical share down the panel (`0` top edge, `1` bottom edge). */
  v: number;
  /** Spark strength in `(0, 1]` from order size alone (never scaled by distance). */
  strength: number;
}

/** Bar spark strength in `(0, 1]` from an order's USD size against the threshold `min` (0 below `min`). */
export function orderStrength(usd: number, min: number): number {
  const abs = Math.abs(usd);
  if (!(abs >= min && min > 0 && Number.isFinite(abs))) return 0;
  return Math.min(1, 0.35 + 0.3 * Math.log10(abs / min));
}

/**
 * Steeper size-to-strength curve for pop-up panels so the border clearly communicates order size:
 * a $50K order (2× min) reads plainly (~0.094 -> ~0.22 rim light) while a $1M order (40× min) reads ~3× stronger (~0.293 -> ~0.68).
 */
export function panelOrderStrength(usd: number, min: number): number {
  const abs = Math.abs(usd);
  if (!(abs >= min && min > 0 && Number.isFinite(abs))) return 0;
  return Math.min(1, 0.072 * (abs / min) ** 0.38);
}

/**
 * C1-smooth shoulder roll-off matching the fragment shader: linear up to `55%` of `cap` so small and medium orders stay
 * separated, then asymptotically approaching `cap` so overlapping orders never burn out. `cap <= 0` means no roll-off (bars).
 */
function rimRoll(x: number, cap: number): number {
  if (!(x > 0)) return 0;
  if (!(cap > 0)) return x;
  const knee = cap * RIM_KNEE_SHARE;
  if (x <= knee) return x;
  const head = cap - knee;
  return knee + head * (1 - Math.exp(-(x - knee) / head));
}

/**
 * Peak rim light at the panel border point nearest to a simultaneous set of orders (`usdList`) against `min` at default
 * Strength and age 70 ms (where the contact glow peaks and the travelling ring has already moved away from `d = 0`),
 * mirroring the fragment shader's sum and shoulder roll-off.
 */
export function rimLevel(usdList: readonly number[], min: number, light: Pick<SurfaceLight, 'rimGain' | 'rimCap'>): number {
  let sum = 0;
  for (const usd of usdList) {
    const s = panelOrderStrength(usd, min);
    if (s > 0) sum += s * RIM_GLOW_GAIN;
  }
  return rimRoll(sum * light.rimGain, light.rimCap);
}

/**
 * Place an order's spark on a panel's border at the point nearest to `spot` (window CSS px), with strength from
 * order size alone (no distance falloff). When `spot` falls inside the panel's own rectangle, snaps to the nearest edge
 * so the spark always lands on the rim. Stored as normalized `(u, v)` shares so moving or resizing the panel carries its sparks with it.
 */
export function placePanelSpark(panel: RectBox, spot: { x: number; y: number }, usd: number, min: number): PanelSparkSpec | null {
  const strength = panelOrderStrength(usd, min);
  if (!(strength > 0) || !(panel.w > 0 && panel.h > 0)) return null;
  const x0 = panel.x, x1 = panel.x + panel.w, y0 = panel.y, y1 = panel.y + panel.h;
  let cx = Math.max(x0, Math.min(x1, spot.x));
  let cy = Math.max(y0, Math.min(y1, spot.y));
  if (spot.x > x0 && spot.x < x1 && spot.y > y0 && spot.y < y1) {
    const dl = spot.x - x0, dr = x1 - spot.x, dt = spot.y - y0, db = y1 - spot.y;
    const nearest = Math.min(dl, dr, dt, db);
    if (nearest === dl) cx = x0;
    else if (nearest === dr) cx = x1;
    else if (nearest === dt) cy = y0;
    else cy = y1;
  }
  return { u: (cx - x0) / panel.w, v: (cy - y0) / panel.h, strength };
}

/** Resolve a panel spark's stored border share `(u, v)` to window CSS px on the panel's current rectangle. */
export function sparkPointOn(panel: RectBox, u: number, v: number): { x: number; y: number } {
  return { x: panel.x + u * panel.w, y: panel.y + v * panel.h };
}
