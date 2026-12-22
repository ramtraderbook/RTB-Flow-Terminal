/**
 * Shared pure colour utilities: sRGB ↔ linear, WCAG relative luminance & contrast ratio,
 * sRGB mixing, OKLCH conversion & gamut mapping (extracted from `traded/emphasis.ts`),
 * and hue-preserving OKLCH lightness adjustment for accessible UI chrome derivation.
 */

export function rgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255];
}

export const toLinear = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
export const toGamma = (c: number): number => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);

const channelLight = (c: number): number => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

/** WCAG relative luminance (0..1) of a #rrggbb colour. */
export const lightness = (hex: string): number => {
  const [r, g, b] = rgb(hex);
  return 0.2126 * channelLight(r) + 0.7152 * channelLight(g) + 0.0722 * channelLight(b);
};

/** WCAG contrast ratio between two #rrggbb colours. */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [lightness(a), lightness(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** `a` moved `amount` (0 to 1) of the way to `b`, both as #rrggbb. */
export function mixHex(a: string, b: string, amount: number): string {
  const [ar, ag, ab] = rgb(a), [br, bg, bb] = rgb(b), k = Math.max(0, Math.min(1, amount));
  const channel = (x: number, y: number): string => Math.round((x * (1 - k) + y * k) * 255).toString(16).padStart(2, '0');
  return `#${channel(ar, br)}${channel(ag, bg)}${channel(ab, bb)}`;
}

/** Hue of a #rrggbb colour in degrees, or null for a grey (which has none to confuse). */
export function hueOf(hex: string): number | null {
  const [r, g, b] = rgb(hex), max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  if (d < 0.08) return null;
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}

/** The smallest angle between two hues (degrees). */
export const hueGap = (a: number, b: number): number => {
  const d = Math.abs(a - b) % 360;
  return Math.min(d, 360 - d);
};

/** #rrggbb to OKLCH (L 0 to 1, C, h in radians). */
export function oklch(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  const r = toLinear((n >> 16 & 255) / 255);
  const g = toLinear((n >> 8 & 255) / 255);
  const b = toLinear((n & 255) / 255);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s;
  return [L, Math.hypot(A, B), Math.atan2(B, A)];
}

/** OKLCH to linear sRGB, which may fall outside 0 to 1. */
export function linearOfOklch(L: number, C: number, h: number): [number, number, number] {
  const A = C * Math.cos(h), B = C * Math.sin(h);
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s = (L - 0.0894841775 * A - 1.2914855480 * B) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s,
  ];
}

/** An OKLCH colour as #rrggbb, its chroma reduced until it is inside sRGB (lightness and hue kept). */
export function hexOfOklch(L: number, C: number, h: number): string {
  const clampedL = Math.min(1, Math.max(0, L));
  const clampedC = Math.max(0, C);
  const inside = (c: number): boolean => linearOfOklch(clampedL, c, h).every(v => v >= -1e-6 && v <= 1 + 1e-6);
  let c = clampedC;
  if (!inside(c)) {
    let lo = 0, hi = clampedC;
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2;
      if (inside(mid)) lo = mid; else hi = mid;
    }
    c = lo;
  }
  return `#${linearOfOklch(clampedL, c, h).map(v => Math.round(Math.min(1, Math.max(0, toGamma(Math.min(1, Math.max(0, v))))) * 255).toString(16).padStart(2, '0')).join('')}`;
}

/**
 * Find the `#rrggbb` colour with OKLCH chroma `C` (gamut-clamped) and hue `h` whose 8-bit sRGB
 * relative luminance hits `targetY` (or stays strictly `<= targetY` for `'atMost'`, `>= targetY` for `'atLeast'`).
 */
export function hexAtLuminance(
  targetY: number,
  C: number,
  h: number,
  bound: 'nearest' | 'atMost' | 'atLeast' = 'nearest',
): string {
  const yGoal = Math.min(1, Math.max(0, targetY));
  if (yGoal <= 0) return '#000000';
  if (yGoal >= 1) return '#ffffff';
  let lo = 0, hi = 1;
  for (let i = 0; i < 26; i++) {
    const mid = (lo + hi) / 2;
    const y = lightness(hexOfOklch(mid, C, h));
    if (y < yGoal) lo = mid; else hi = mid;
  }
  const hexLo = hexOfOklch(lo, C, h);
  const hexHi = hexOfOklch(hi, C, h);
  if (bound === 'atMost') return lightness(hexHi) <= yGoal ? hexHi : hexLo;
  if (bound === 'atLeast') return lightness(hexLo) >= yGoal ? hexLo : hexHi;
  return Math.abs(lightness(hexLo) - yGoal) <= Math.abs(lightness(hexHi) - yGoal) ? hexLo : hexHi;
}

/**
 * Adjust `base` in OKLCH lightness (preserving hue `h` and keeping gamut-clamped chroma) until it meets
 * `targetRatio` against every surface in `surfaces`. Leaves `base` untouched when it already passes.
 * Falls back cleanly to maximum achievable contrast on impossible split-luminance custom surfaces.
 */
export function huePreservingInk(
  base: string,
  surfaces: readonly string[],
  targetRatio = 4.6,
  fallbackTarget?: string,
): string {
  const worst = (tone: string): number => {
    let min = Infinity;
    for (const s of surfaces) {
      const r = contrastRatio(tone, s);
      if (r < min) min = r;
    }
    return min;
  };
  if (surfaces.length === 0 || worst(base) >= targetRatio) return base;
  const [L0, C0, h0] = oklch(base);

  let bestTone = base;
  let bestScore = worst(base);
  const record = (tone: string): number => {
    const sc = worst(tone);
    if (sc > bestScore) { bestScore = sc; bestTone = tone; }
    return sc;
  };

  const searchDir = (dir: 1 | -1): { tone: string; dist: number } | null => {
    let prevL = L0;
    for (let step = 1; step <= 100; step++) {
      const L = Math.min(1, Math.max(0, L0 + dir * step * 0.01));
      const tone = hexOfOklch(L, C0, h0);
      if (record(tone) >= targetRatio) {
        let a = prevL, b = L, passTone = tone;
        for (let i = 0; i < 12; i++) {
          const mid = (a + b) / 2;
          const t = hexOfOklch(mid, C0, h0);
          if (worst(t) >= targetRatio) { b = mid; passTone = t; } else { a = mid; }
        }
        return { tone: passTone, dist: Math.abs(b - L0) };
      }
      if (L === 0 || L === 1) break;
      prevL = L;
    }
    return null;
  };

  const up = searchDir(1);
  const down = searchDir(-1);
  if (up && down) return up.dist <= down.dist ? up.tone : down.tone;
  if (up) return up.tone;
  if (down) return down.tone;

  if (fallbackTarget) {
    for (let step = 1; step <= 25; step++) {
      const t = mixHex(base, fallbackTarget, step / 25);
      if (record(t) >= targetRatio) return t;
    }
  }
  return bestTone;
}

/** Convert `#rrggbb` + alpha (0..1) into compact `rgba(r,g,b,a)` string (no internal spaces). */
export function rgbaHex(hex: string, alpha: number): string {
  const n = parseInt(hex.slice(1), 16);
  const a = Math.max(0, Math.min(1, alpha));
  return `rgba(${n >> 16 & 255},${n >> 8 & 255},${n & 255},${+a.toFixed(3)})`;
}
