import { el } from '../dom.ts';
import { STRIDE, type TapeRing } from '../tape/ring.ts';
import { chromeFor, rgb, type Palette } from '../theme.ts';
import { scaledUsd } from '../coin.ts';
import { CELL, ENERGY_MAX, WAVE_GLSL, WAVE_STRENGTH_DEFAULT, WaveField, pulseFor, roomGain, roomOf, strengthGain, type WaveRegion } from './waves.ts';
import { RIM_PX, rimPieces, rimStarts, type Box, type RimLight } from './liq-rim.ts';
import { PRESS, PUSH_WIDTH, WAKE_BREAK_MS, WAKE_WIDTH, pushAmp, wakeAmp } from './touch.ts';
import { GLASS_DEFAULTS, GLASS_OWN, READ_DOWN_MS, READ_UP_MS, lightOf, orderStrength, panelOrderStrength, placePanelSpark, readGlass, sparkPointOn, strengthShare, textLimit, type GlassSettings, type PanelSparkSpec, type RectBox, type SurfaceLight } from './surface.ts';
import { HAND_GLSL, HAND_MAX, HandRings, type HandRing, type HandSettings } from './hand.ts';
import { built, startProgram, uniforms, type Building } from '../gl-build.ts';
import { liveCanvas, takingPicture } from '../live-canvas.ts';
import { sheetTakes } from './sheet-feed.ts';
import { pixelRatio, sharpens } from '../pixel-ratio.ts';
import { compactBar, isCoarse, isPhone, onLayoutMode } from '../device.ts';

/**
 * The Glass material (Karl, 2026-10-16): the bars and panels around the chart become glass, and the market's large orders send light
 * through it. One canvas over the page, under the chrome and above the chart, draws glass only where the chrome is (the top bar, the
 * status bar, the splitters between panes, the panels and menus that open), so nothing is ever drawn over the data. It is not a
 * `backdrop-filter` (AGENTS.md): there is nothing behind the chrome to blur, so the light comes from the trades themselves.
 *
 * A large order lights the glass nearest the place on the map where it traded: the top bar above it, the status bar under it, the
 * splitter beside it at its price (the light gathers there, in the side's colour, as strong as the order is large), then runs out through
 * the glass as one ripple whose colours split a little, as glass splits them. The largest also leave a faint ghost mirrored through the
 * middle of the screen, the reflection a pair of binoculars throws from a bright light. The light reaches the glass's rims in full and
 * stays a breath inside, under the controls, so their text keeps its contrast.
 *
 * Where the card can run it, a field of real waves comes as well (glass/waves.ts, Karl, 2026-10-17): a large order drops a pulse where
 * the map shows it, and the wave runs out across the whole screen, the chart included, as faint lines of light at its crests over the
 * data. The halo above stays with it, never replaced by it (Karl, 2026-10-17: the gathered light, the split ripple and the binocular ghost
 * were the glass's beauty, and the waves alone lost them). It slows and bends in the chrome's glass, which it lights as it crosses (brightest where a crest meets a rim), is partly thrown
 * back by the splitters, and is soaked up at the screen's edges. The flow column's large changes send waves of their own (`pulse`). The
 * orders go to the field as orders (`WaveField.order`), which gathers them and holds a busy market back; how strongly its waves are drawn
 * is the person's Strength (`setStrength`, the Waves panel).
 *
 * On a phone's Liq tab the border of the liquidation ladder is glass too, lit by liquidations alone (glass/liq-rim.ts, `rim`): no order's
 * light and no wave reaches it, and none of its light leaves it.
 *
 * It draws when something changes (a spark, a wave, a panel opening or moving, a resize), at most 60 times a second while waves run and
 * 30 while sparks glow, and not at all while the page is hidden. Reduced motion keeps the glass and leaves the light out.
 */

/** Where an order at `price` traded at `t` sits on the screen (window CSS px), or null when the map does not show it. */
export type SpotOf = (price: number, t: number) => { x: number; y: number } | null;

const MAX_SPARKS = 32, MAX_PANEL_SPARKS_TOTAL = 128, MAX_RECTS = 24, LIFE_MS = 2600, FRAME_MS = 33, WAVE_FRAME_MS = 16;
/** The ladder's border: the most lights kept, and how long one stands where motion is to be reduced (ms). */
const MAX_RIM = 14, STILL_MS = 1_200;
/** The least time between two rings the Strength or glass sliders send while moved (ms). */
const PREVIEW_MS = 1_000;
/**
 * Frost backdrop copy parameters: downsampled to ~1/8 of the heatmap canvas, blurred with two rounds of separable
 * horizontal + vertical 9-tap Gaussian passes (`FROST_SPREAD` in small-texture px), refreshed at most 8 Hz while waves
 * or sparks run and at 2 Hz while the market is still so an open frosted panel never displays a stale chart.
 */
const FROST_DOWN = 8, FROST_ACTIVE_MS = 125, FROST_IDLE_MS = 500, FROST_SPREAD = 1.6;
/** Minimum interval between Waves LED flicker pulses (ms), slightly exceeding the CSS pulse duration so flashes never overlap or force reflow. */
export const WAVE_FLASH_COOLDOWN_MS = 400;
/** Normalize a launched market wave's peak amplitude (`WaveField.lastStepPeak`) to `[0, 1]` for the Waves LED brightness flare. */
export function waveFlashStrength(peakAmp: number): number { return peakAmp > 0 ? Math.min(1, peakAmp / 1.4) : 0; }
/** How the Glass material treats an opening or floating surface on desktop. */
export type SurfaceRole = 'live' | 'matte' | 'plain';

export interface SurfaceEntry {
  readonly selector: string;
  readonly role: SurfaceRole;
}

/**
 * Every opening or floating surface in the UI and its Glass material layer:
 * - `live`: drawn by the WebGL canvas with its own lit border (on desktop, turns matte `glass-over` over another pop-up,
 *   `glass-over glass-rimmed` when touching only a bar, and matte when trapped inside a maximized pane's z-index 20 stacking context;
 *   in compact mode, settled bottom sheets `.sheet`, `.panel` and `.menu` get top-edge-only light with frost 0 by default).
 * - `matte`: solid matte glass styled by CSS alone (`html[data-material="glass"][data-glass]`), never lit by orders or waves.
 * - `plain`: intentionally untouched (transparent modal host, capture studio, levels sheet, Appearance Studio preview).
 */
export const SURFACE_TABLE: readonly SurfaceEntry[] = Object.freeze([
  { selector: '.panel', role: 'live' }, // settings window
  { selector: '.deck-popover', role: 'live' }, // deck panel
  { selector: '.lv-pop', role: 'live' }, // levels popover
  { selector: '.menu', role: 'live' }, // floating menu
  { selector: '.pos-inspector', role: 'live' }, // pinned card
  { selector: '.pane .popover', role: 'live' }, // pane chooser
  { selector: '.draw-editor', role: 'live' }, // drawing bar
  { selector: '.sheet', role: 'live' }, // mobile bottom sheet (settled, top edge)
  { selector: '.draw-rail', role: 'matte' }, // tool rail
  { selector: '.draw-say', role: 'matte' }, // brief hint
  { selector: '.depth-lens', role: 'matte' }, // glance control
  { selector: '.pane.heat .replay-bar', role: 'matte' }, // transport bar
  { selector: '.bar-editor', role: 'matte' }, // docked drawer
  { selector: '.hovercard', role: 'matte' }, // follows pointer
  { selector: '.tip', role: 'matte' }, // glance tooltip
  { selector: '.toast', role: 'matte' }, // brief toast
  { selector: '.shot-toast', role: 'matte' }, // brief toast
  { selector: '.map-said', role: 'matte' }, // brief toast
  { selector: '.toolbar .notice', role: 'matte' }, // status notice
  { selector: '.statusbar .update-notice', role: 'matte' }, // status notice
  { selector: '.pane-ghost', role: 'matte' }, // drag ghost
  { selector: 'dialog.venues', role: 'matte' }, // modal dialog
  { selector: 'dialog.coins', role: 'matte' }, // modal dialog
  { selector: 'dialog.guide', role: 'matte' }, // modal dialog
  { selector: '.tour-card', role: 'matte' }, // modal card
  { selector: 'dialog.tour', role: 'plain' }, // modal host
  { selector: 'dialog.shot', role: 'plain' }, // capture studio
  { selector: '.lv-sheet', role: 'plain' }, // mobile levels sheet
  { selector: '.look-studio', role: 'plain' }, // theme preview
]);

/**
 * Resolve effective pop-up glass settings when a Glassmorphism design (`frosted`, `acrylic`) runs with Waves on:
 * CSS `backdrop-filter` is disabled under `data-material="glass"`, so those designs keep their frost through the WebGL canvas
 * unless the person explicitly overrode the Frost slider (`settings.frost !== null`).
 */
export function effectiveGlass(settings: GlassSettings, philosophy?: string, design?: string, frame?: string): GlassSettings {
  if (philosophy !== 'glassmorphism' || frame === 'bevel' || frame === 'textmode') return settings;
  if (settings.frost !== null) return settings;
  const floor = design === 'acrylic' ? 52 : GLASS_OWN.frosted.frost;
  const own = GLASS_OWN[settings.kind]?.frost ?? GLASS_OWN.satin.frost;
  return own >= floor ? settings : { ...settings, frost: floor };
}

/**
 * Effective pop-up glass settings for a compact bottom sheet: frost stays 0 unless the person explicitly moved the Frost
 * slider (`settings.frost !== null`), keeping phone sheets matte and avoiding blur work by default.
 */
export function sheetGlassSettings(settings: GlassSettings): GlassSettings {
  return settings.frost === null ? { ...settings, frost: 0 } : settings;
}

/** Whether `node` is a compact-mode bottom sheet (`.sheet`, or a non-Studio `.panel` / `.menu`). */
export function isBottomSheet(node: Element, compact: boolean = compactBar()): boolean {
  if (!compact) return false;
  if (node.classList.contains('sheet')) return true;
  if (node.classList.contains('panel')) return !node.classList.contains('look-studio') && !node.classList.contains('ls-inline-panel');
  if (node.classList.contains('menu')) return !node.classList.contains('ls-inline-menu');
  return false;
}

/**
 * Whether a compact bottom sheet is settled and drawn live by the canvas: `.in` for `.sheet`, not moving or stacked,
 * no `.sliding` range drag inside, frame neither `bevel` nor `textmode`, and not over full-screen Liq (`html[data-full]`).
 * Unsettled sheets stay out of the canvas and solid matte in `mobile.css`.
 */
export function sheetGlassLive(node: HTMLElement, compact: boolean = compactBar()): boolean {
  if (!isBottomSheet(node, compact) || !node.isConnected || node.hidden) return false;
  const ds = document.documentElement.dataset;
  if (ds.frame === 'bevel' || ds.frame === 'textmode' || ds.full !== undefined) return false;
  if (node.classList.contains('sheet') && !node.classList.contains('in')) return false;
  if (node.classList.contains('sheet-moving') || node.classList.contains('sheet-stacked')) return false;
  if (node.querySelector('.sliding') !== null) return false;
  return true;
}

/** Place an order spark strictly along a bottom sheet's TOP edge (`v = 0`) at the order's horizontal position `x`. */
export function placeSheetSpark(sheet: RectBox, spot: { x: number; y: number }, usd: number, min: number): PanelSparkSpec | null {
  const strength = panelOrderStrength(usd, min);
  if (!(strength > 0) || !(sheet.w > 0 && sheet.h > 0)) return null;
  const u = Math.max(0, Math.min(1, (spot.x - sheet.x) / sheet.w));
  return { u, v: 0, strength };
}

/**
 * The chrome that is glass, how each kind is tinted (the bars and splitters in the face tone, the panels in the panel tone), and what it
 * is to a wave: the bars and panels glass that slows it, the splitters walls that throw most of it back.
 * Panels are listed in ascending visual stacking order so `solidOf` and `rimmedOf` turn only the upper overlapping surface matte.
 */
export const SURFACES: readonly (readonly [string, 'bar' | 'panel', 'glass' | 'wall'])[] = [
  ['.toolbar', 'bar', 'glass'],
  ['.statusbar', 'bar', 'glass'],
  ['.splitter', 'bar', 'wall'],
  ['.dock', 'bar', 'glass'],
  ['.pane .popover', 'panel', 'glass'],
  ['.draw-editor', 'panel', 'glass'],
  ['.sheet', 'panel', 'glass'],
  ['.panel', 'panel', 'glass'],
  ['.lv-pop', 'panel', 'glass'],
  ['.menu', 'panel', 'glass'],
  ['.pos-inspector', 'panel', 'glass'],
];
/** Every live pop-up surface selector, used for reading-calm tracking and attribute observation. */
const LIVE_PANELS = SURFACES.filter(([, kind]) => kind === 'panel').map(([selector]) => selector).join(', ');
/** Direct `document.body` children that open as live glass surfaces. */
const isBodyLivePanel = (node: HTMLElement): boolean =>
  node.classList.contains('sheet')
  || node.classList.contains('panel')
  || node.classList.contains('lv-pop')
  || node.classList.contains('menu')
  || node.classList.contains('pos-inspector');
/** Strip the two classes `UiGlass.#solid` toggles itself so class-change observers never self-trigger. */
const stripGlassClasses = (cls: string | null): string => (cls ?? '').replace(/\bglass-(?:over|rimmed)\b/g, '').trim().replace(/\s+/g, ' ');
/** True when a pane-hosted surface sits inside a lower stacking context (`z-index < 50`), where the glass canvas would paint over it. */
const trappedBelowCanvas = (node: HTMLElement): boolean =>
  node.closest('.pane.maxed') !== null || (node.closest('.pane.heat') !== null && node.closest('.chart-col.max-lower') !== null);
/** Four CSS corner radii in px: top-left, top-right, bottom-right, bottom-left. */
type CornerRadii = readonly [number, number, number, number];
const ZERO_RADII: CornerRadii = [0, 0, 0, 0];
/** How far from the order the light still reaches a bar or splitter (CSS px), and how fast it falls off on the way. */
const REACH = 700, FALLOFF = 650;
/**
 * A key that is a lens of its own in the bar (a phone's Waves key, toolbar.ts `#waves`; Karl, 2026-12-10: the key answers the live waves more
 * strongly than the bar around it): its glass is drawn again over the bar's, the waves in it `LENS_GAIN` times as strong and more of their light let
 * through under its face (`LENS_CAP` against the bar's 0.1 to 0.12), so a wave crossing the bar is seen to catch there first. It is not a
 * surface: the waves cross it as they cross the bar (the medium), and it neither counts among the pieces of glass nor moves the layout key.
 */
const LENS = '.waves-btn', LENS_GAIN = 2.2, LENS_CAP = 0.36, LENS_TOUCH_CAP = 0.6;
/** The chrome a hand touches the water through (glass/touch.ts): the glass itself, never the data. */
const HAND_GLASS = SURFACES.map(([selector]) => selector).join(', ');

interface Spark { x: number; y: number; at: number; s: number; c: [number, number, number]; ghost: boolean }
/** A panel's own spark, stored by normalized border share `(u, v)` so it moves with the panel when dragged or resized. */
interface PanelSpark { u: number; v: number; at: number; s: number; c: [number, number, number]; ghost: boolean }
interface Surface { x: number; y: number; w: number; h: number; kind: 'bar' | 'panel'; medium: 'glass' | 'wall'; node: HTMLElement; sheet: boolean }
/** Per-panel reading-calm ease state (`v` in 0..1, easing toward `target` over `READ_DOWN_MS` / `READ_UP_MS`). */
interface ReadEase { v: number; at: number; target: 0 | 1 }

/**
 * Which pieces are solid: a panel or menu over a bar, whose controls sit above the glass's canvas and would show through it, and one over another
 * panel, whose text would (a dropdown's list over its own panel; Karl, 2026-12-15). The pieces come in the order they are laid on the page.
 * `full`: the Liq ladder fills a phone's screen, a layer of its own above the bars, and whatever opens lies over that.
 */
export function solidOf(pieces: readonly Pick<Surface, 'x' | 'y' | 'w' | 'h' | 'kind'>[], full = false): boolean[] {
  return pieces.map((r, i) => r.kind === 'panel' && (full || pieces.some((b, j) => (b.kind === 'bar' || j < i) && r.x < b.x + b.w && r.x + r.w > b.x && r.y < b.y + b.h && r.y + r.h > b.y)));
}
/**
 * Which solid panels keep their live glass rim (`glass-rimmed`): a panel or menu touching one or more bars and NOT
 * lying over an earlier panel (`j < i`), so chrome.css can inset its solid face by 4 px and let the canvas's lit border
 * shine around it. A panel over another panel (or over a full-screen phone Liq ladder) stays fully solid (`glass-over` alone).
 */
export function rimmedOf(pieces: readonly Pick<Surface, 'x' | 'y' | 'w' | 'h' | 'kind'>[], full = false): boolean[] {
  return pieces.map((r, i) => {
    if (r.kind !== 'panel' || full) return false;
    let overBar = false;
    for (let j = 0; j < pieces.length; j++) {
      const b = pieces[j]!;
      if (!(r.x < b.x + b.w && r.x + r.w > b.x && r.y < b.y + b.h && r.y + r.h > b.y)) continue;
      if (b.kind === 'panel' && j < i) return false;
      if (b.kind === 'bar') overBar = true;
    }
    return overBar;
  });
}
/** The Liq ladder fills the phone's screen (phone-full.ts). */
const ladderFull = (): boolean => document.documentElement.dataset.full !== undefined;

const VERT = `#version 300 es
void main() { vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;

/** One direction of a 9-tap separable Gaussian blur in five bilinear taps, used for the frosted heatmap backdrop. */
const BLUR_FRAG = `#version 300 es
precision highp float; precision highp int;
uniform sampler2D src; uniform vec2 size, dir; out vec4 color;
void main() {
  vec2 uv = gl_FragCoord.xy / size, t = dir / size;
  color = texture(src, uv) * 0.2270270270
    + (texture(src, uv + t * 1.3846153846) + texture(src, uv - t * 1.3846153846)) * 0.3162162162
    + (texture(src, uv + t * 3.2307692308) + texture(src, uv - t * 3.2307692308)) * 0.0702702703;
}`;

const FRAG = `#version 300 es
precision highp float; precision highp int;
uniform vec4 rect; uniform vec4 radius; uniform vec2 size; uniform float dpr, now, cap, touchCap; uniform vec3 tint; uniform bool dark;
uniform int n; uniform vec4 spark[${MAX_SPARKS}]; uniform vec4 sparkC[${MAX_SPARKS}]; uniform vec3 buyC, sellC, touchC; uniform int border; uniform int topRimOnly;
uniform vec4 rimParams;    // rimGain, rimCap, rimSplit, sparkGain
uniform vec4 inParams;     // insideRing, insideSplit, insideGhost, insideWave
uniform vec4 inGlowParams; // insideGlowSpread, insideGlowSpeed, insideGlowGain, insideSlope
uniform vec4 surfParams;   // frost, tintSmoke, ribWidth, ribBend
uniform vec4 limitParams;  // ribShade, yLimit, useLimit, hasFrost
uniform float yFrostLimit; // stricter WCAG luminance limit applied to frost + base before any light is added
uniform vec4 frostBox;     // x, y, w, h of the heatmap canvas in window CSS px
uniform sampler2D frostTex; uniform vec3 handC;
${WAVE_GLSL}
${HAND_GLSL}
out vec4 color;
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
// Match colour.ts WCAG relative luminance transfer function so the shader's interior contrast guard equals textLimit() exactly.
vec3 srgbToLin(vec3 c) {
  vec3 lo = c / 12.92;
  vec3 hi = pow(max((c + 0.055) / 1.055, vec3(0.0)), vec3(2.4));
  return mix(lo, hi, step(vec3(0.03928), c));
}
vec3 linToSrgb(vec3 c) {
  vec3 a = max(c, vec3(0.0));
  vec3 lo = 12.92 * a;
  vec3 hi = 1.055 * pow(a, vec3(1.0 / 2.4)) - 0.055;
  return mix(lo, hi, step(vec3(0.0031308), a));
}
// C1 shoulder roll-off matching surface.ts rimLevel: linear up to 55% of cap, then asymptotic to cap; cap <= 0 means no roll-off (bars).
vec3 rimRoll(vec3 x, float cap) {
  if (cap <= 1e-4) return x;
  float knee = cap * 0.55;
  float head = max(cap - knee, 1e-4);
  vec3 over = max(x - vec3(knee), vec3(0.0));
  return min(x, vec3(knee)) + head * (vec3(1.0) - exp(-over / head));
}
// Pull interior pixel luminance toward safeTint in linear RGB whenever it crosses yLim (ceiling on dark, floor on light), preserving hue.
vec3 clampLum(vec3 col, vec3 safeTint, float yLim, float zone, bool isDark) {
  if (zone <= 0.0) return col;
  vec3 linCol = srgbToLin(clamp(col, 0.0, 1.0));
  vec3 linSafe = srgbToLin(safeTint);
  float yCol = dot(linCol, vec3(0.2126, 0.7152, 0.0722));
  float ySafe = dot(linSafe, vec3(0.2126, 0.7152, 0.0722));
  float pull = 0.0;
  if (isDark && yCol > yLim) pull = clamp((yCol - yLim) / max(yCol - ySafe, 1e-5), 0.0, 1.0);
  else if (!isDark && yCol < yLim) pull = clamp((yLim - yCol) / max(ySafe - yCol, 1e-5), 0.0, 1.0);
  return pull > 0.0 ? linToSrgb(mix(linCol, linSafe, pull * zone)) : col;
}
void main() {
  vec2 p = vec2(gl_FragCoord.x, size.y - gl_FragCoord.y) / dpr;
  vec2 halfSize = rect.zw * 0.5;
  vec2 center = rect.xy + halfSize;
  vec2 rel = p - center;
  // Per-corner radius (tl, tr, br, bl) selected by quadrant so both uniform desktop panels and top-only sheets clip cleanly.
  vec2 rPair = rel.x > 0.0 ? radius.yz : radius.xw;
  float rad = clamp(rel.y > 0.0 ? rPair.y : rPair.x, 0.0, min(halfSize.x, halfSize.y));
  float dl = p.x - rect.x, dr = rect.x + rect.z - p.x, dt = p.y - rect.y, db = rect.y + rect.w - p.y;
  float e, sd;
  vec2 nrm;
  if (rad > 0.5) {
    vec2 inner = max(halfSize - vec2(rad), vec2(0.0));
    vec2 qBox = abs(rel) - inner;
    vec2 qPos = max(qBox, vec2(0.0));
    float qLen = length(qPos);
    sd = qLen + min(max(qBox.x, qBox.y), 0.0) - rad;
    // Nothing is drawn outside the rounded border.
    if (sd > 0.0) discard;
    e = max(0.0, -sd);
    if (qLen > 1e-4) nrm = (qPos / qLen) * sign(rel);
    else nrm = qBox.x > qBox.y ? vec2(rel.x >= 0.0 ? 1.0 : -1.0, 0.0) : vec2(0.0, rel.y >= 0.0 ? 1.0 : -1.0);
  } else {
    sd = -min(min(dl, dr), min(dt, db));
    e = max(0.0, -sd);
    nrm = dl <= min(dr, min(dt, db)) ? vec2(-1.0, 0.0) : dr <= min(dt, db) ? vec2(1.0, 0.0) : dt <= db ? vec2(0.0, -1.0) : vec2(0.0, 1.0);
  }
  float topMask = topRimOnly > 0 ? (rad > 0.5 ? clamp(-nrm.y, 0.0, 1.0) : 1.0) : 1.0;
  float eRim = topRimOnly > 0 ? (rad > 0.5 ? (topMask > 0.001 ? e : dt) : dt) : e;
  vec2 nrmBend = topRimOnly > 0 ? (rad > 0.5 ? nrm * topMask : vec2(0.0, -1.0)) : nrm;
  float bevel = min(7.0, 0.45 * min(rect.z, rect.w)), s = 1.0 - smoothstep(0.0, bevel, eRim);
  float rimGain = rimParams.x, rimCap = rimParams.y, rimSplit = rimParams.z, sparkGain = rimParams.w;
  float insideRing = inParams.x, insideSplit = inParams.y, insideGhost = inParams.z, insideWave = inParams.w;
  float insideGlowSpread = inGlowParams.x, insideGlowSpeed = inGlowParams.y, insideGlowGain = inGlowParams.z, insideSlope = inGlowParams.w;
  float frostAmt = surfParams.x, tintSmoke = surfParams.y, ribWidth = surfParams.z, ribBend = surfParams.w;
  float ribShade = limitParams.x, yLimit = limitParams.y;
  bool useLimit = limitParams.z > 0.5, hasFrost = limitParams.w > 0.5;
  // Near a rim the glass bends the light: what lights a pixel there comes from further along the surface.
  vec2 q = p - nrmBend * s * s * bevel * 3.0;
  // Vertical fluted ribs (~9 px cylindrical lenses): steep lens profile compresses a wide slice of the backdrop into each reed
  // with a crisp jump at every groove, staying even across the panel and catching light along the rim.
  float fluteU = ribWidth > 0.5 ? fract((p.x - rect.x) / ribWidth) - 0.5 : 0.0;
  float fluteDx = ribWidth > 0.5 ? sign(fluteU) * pow(max(abs(fluteU) * 2.0, 1e-5), 1.55) * ribBend : 0.0;
  float fluteGroove = ribWidth > 0.5 ? smoothstep(0.34, 0.5, abs(fluteU)) : 0.0;
  float fluteCrest = ribWidth > 0.5 ? exp(-pow((fluteU + 0.16) / 0.22, 2.0)) : 0.0;
  vec2 qIn = vec2(q.x + fluteDx, q.y);
  vec3 rimGlow = vec3(0.0), rimRing = vec3(0.0), inGlow = vec3(0.0), inRing = vec3(0.0), ink = vec3(0.0); float lit = 0.0;
  for (int i = 0; i < ${MAX_SPARKS}; i++) {
    if (i >= n) break;
    vec4 k = spark[i]; float age = now - k.z;
    if (age < 0.0 || age > ${LIFE_MS}.0) continue;
    vec3 c = sparkC[i].rgb; bool ghost = sparkC[i].a > 0.5;
    // The ladder's border (glass/liq-rim.ts) is a hair of glass with nothing on it: its light is the side's own colour on a light page too, where
    // light added to a pale glass would not show, and what runs out along it draws a tail, never split into colours: the edge of the split had the
    // other side's. Motion reduced (2), it stands where it is and is gone.
    if (border > 0) {
      float env = (age < 70.0 ? age / 70.0 : exp(-(age - 70.0) / 800.0)) * k.w;
      float reach = border == 2 ? 60.0 : 24.0 + age * 0.06, at = length(p - k.xy), run = age * 0.34;
      float a = (border == 2 ? k.w : env) * 1.5 * exp(-at * at / (2.0 * reach * reach)), behind = run - at;
      if (border == 1) a += (behind < 0.0 ? exp(-behind * behind / 18.0) : exp(-behind / 55.0)) * exp(-age / 900.0) * k.w;
      lit += a; ink += a * c; continue;
    }
    if (ghost && insideGhost < 0.5) continue;
    float str = k.w * sparkGain;
    float env = (age < 70.0 ? age / 70.0 : exp(-(age - 70.0) / 800.0)) * str;
    float dRim = length(q - k.xy);
    float dIn = ribWidth > 0.5 ? length(qIn - k.xy) : dRim;
    // Rim: sharp light gathered where the order landed and one ripple running out with split colours.
    float rSpread = 18.0 + age * 0.06;
    if (!ghost) rimGlow += c * env * 2.2 * exp(-dRim * dRim / (2.0 * rSpread * rSpread));
    float r = age * (ghost ? 0.22 : 0.34), w = ghost ? 7.0 : 4.0, fade = exp(-age / (ghost ? 1200.0 : 950.0)) * str * (ghost ? 0.9 : 1.4);
    vec3 rBand = vec3(
      exp(-pow((dRim - r * (1.0 - rimSplit)) / w, 2.0)),
      exp(-pow((dRim - r) / w, 2.0)),
      exp(-pow((dRim - r * (1.0 + rimSplit)) / w, 2.0))
    );
    rimRing += mix(c, vec3(1.0), 0.35) * rBand * fade;
    // Inside: bars and Clear keep the sharp split ring; Satin/Frosted/Smoked/Fluted diffuse into one wide, slow pure-colour glow.
    if (!ghost) {
      float iSpread = insideGlowSpread + age * insideGlowSpeed;
      inGlow += c * env * insideGlowGain * exp(-dIn * dIn / (2.0 * iSpread * iSpread));
    }
    if (insideRing > 0.001) {
      vec3 iBand = (insideSplit == rimSplit && ribWidth <= 0.5) ? rBand : vec3(
        exp(-pow((dIn - r * (1.0 - insideSplit)) / w, 2.0)),
        exp(-pow((dIn - r) / w, 2.0)),
        exp(-pow((dIn - r * (1.0 + insideSplit)) / w, 2.0))
      );
      inRing += mix(c, vec3(1.0), 0.35) * iBand * fade * insideRing;
    }
  }
  // The waves crossing the glass: their crests light it in the side's colour (bent at the rims, as the sparks' light is), and their slope
  // tilts the sky it reflects, so the glass is seen to ripple as they pass.
  vec2 wv = waveFront(q), ws = waveSlope(q) + touchSlope(q) * 0.4;
  vec3 waveLight = (buyC * wv.r + sellC * wv.g) / max(wv.r + wv.g, 1e-3) * (1.0 - exp(-(wv.r + wv.g) * 2.5)) * 1.2;
  // The person's own touches light it too, in the page's accent, paled as glass pales a light (neither side's colour: they are no order):
  // thin lines where their crests rise, as light catches the crests of a wake, not a glow over the whole of it.
  vec3 touchLight = mix(touchC, vec3(1.0), 0.35) * smoothstep(0.04, 0.3, touchFront(q)) * 0.9;
  if (!dark) { waveLight = mix(waveLight, vec3(0.0), 0.5); touchLight = mix(touchLight, vec3(0.0), 0.5); }
  // Edge-lit: bars have rimCap == 0 (no roll-off, exact original brightness); panels roll off past 55% of rimCap so
  // order sizes stay separated while simultaneous bursts never burn out to flat white. Compact bottom sheets light only the top edge.
  float rim = exp(-eRim / 3.5) * topMask;
  vec3 inTotal = inGlow + inRing + waveLight * insideWave;
  vec3 rimTotal = (rimGlow + rimRing + waveLight + touchLight) * rimGain;
  vec3 inL = cap > 1e-4 ? cap * (vec3(1.0) - exp(-inTotal / cap)) : vec3(0.0);
  vec3 inTouch = touchCap > 1e-4 ? touchCap * (vec3(1.0) - exp(-touchLight / touchCap)) : vec3(0.0);
  vec3 rimL = rimRoll(rimTotal, rimCap);
  if (ribWidth > 0.5 && border == 0) rimL *= mix(1.0, 0.6 + 0.4 * fluteCrest, rim);
  // On a pop-up's border an order's size is width as well as brightness: a small one a hairline, the largest a band that still ends
  // before the text (which the contrast limit below guards in any case). Bars (no roll-off) keep their one width.
  if (rimCap > 1e-4 && border == 0) rim = exp(-eRim / (3.5 + 5.0 * clamp(max(rimL.r, max(rimL.g, rimL.b)) / rimCap, 0.0, 1.0))) * topMask;
  vec3 L = mix(inL + inTouch, rimL, rim);
  // The glass: its tint (darkened for Smoked), blurred heatmap frost faded out in the outer 3 px so the rim stays crisp and dark
  // for order light to read clearly, sky tilt, vertical flute relief, and bevel hairlines.
  vec3 panelTint = mix(tint, dark ? vec3(0.0) : vec3(0.25, 0.27, 0.30), tintSmoke);
  vec3 surfaceBase = panelTint;
  float frostEdge = smoothstep(3.0, 10.0, eRim);
  if (hasFrost && frostAmt * frostEdge > 0.001 && border == 0
      && p.x >= frostBox.x && p.x <= frostBox.x + frostBox.z
      && p.y >= frostBox.y && p.y <= frostBox.y + frostBox.w) {
    vec2 fuv = clamp((vec2(p.x + fluteDx, p.y) - frostBox.xy) / max(frostBox.zw, vec2(1.0)), 0.0, 1.0);
    surfaceBase = mix(surfaceBase, texture(frostTex, fuv).rgb, frostAmt * frostEdge);
  }
  float sky = (1.0 - clamp(dt / max(rect.w, 1.0), 0.0, 1.0)) * (dark ? 0.05 : 0.035)
    + clamp(dot(ws, vec2(-0.6, 0.8)), -0.5, 0.5) * (dark ? 0.08 : 0.05) * mix(insideSlope, 1.0, rim);
  float reed = ribWidth > 0.5 ? (fluteCrest * 0.9 - fluteGroove * 1.15) * ribShade + (fluteCrest * 0.14 - fluteGroove * 0.12) * rim : 0.0;
  vec3 base = surfaceBase + vec3(sky + reed) + (hash(floor(p * dpr)) - 0.5) * 0.014;
  float hi, lo;
  if (topRimOnly > 0) {
    hi = (1.0 - smoothstep(0.0, 1.6, eRim)) * topMask * (dark ? 0.16 : 0.6);
    lo = 0.0;
  } else if (rad > 0.5) {
    float edgeBand = 1.0 - smoothstep(0.0, 1.6, e);
    hi = edgeBand * (max(0.0, -nrm.y) * (dark ? 0.16 : 0.6) + max(0.0, -nrm.x) * (dark ? 0.07 : 0.35));
    lo = edgeBand * (max(0.0, nrm.y) * (dark ? 0.45 : 0.14) + max(0.0, nrm.x) * (dark ? 0.25 : 0.08));
  } else {
    hi = (1.0 - smoothstep(0.0, 1.6, dt)) * (dark ? 0.16 : 0.6) + (1.0 - smoothstep(0.0, 1.6, dl)) * (dark ? 0.07 : 0.35);
    lo = (1.0 - smoothstep(0.0, 1.6, db)) * (dark ? 0.45 : 0.14) + (1.0 - smoothstep(0.0, 1.6, dr)) * (dark ? 0.25 : 0.08);
  }
  vec3 rgb = mix(base, vec3(1.0), clamp(hi, 0.0, 1.0) * 0.5) * (1.0 - clamp(lo, 0.0, 1.0) * 0.5);
  // First contrast guard: frost and resting glass relief stay within yFrostLimit (6:1 satin/smoked/clear, 5.2:1 frosted/fluted)
  // before any spark or wave light is added, so resting panels stay crisp even over bright heatmap walls.
  float inZone = useLimit && border == 0 ? smoothstep(3.5, 7.0, eRim) : 0.0;
  vec3 safeTint = dark ? panelTint : tint;
  if (inZone > 0.0) rgb = clampLum(rgb, safeTint, yFrostLimit, inZone, dark);
  if (border > 0) rgb = mix(rgb, mix(ink / max(lit, 1e-3), vec3(1.0), dark ? 0.2 : 0.0), 1.0 - exp(-lit * 1.6));
  else if (dark) rgb += L;
  else { float a = clamp(max(L.r, max(L.g, L.b)), 0.0, 0.85); rgb = rgb * (1.0 - a * 0.55) + L * 0.55; }
  // The rings of the person's pointer (glass/hand.ts), under the text and never so dense that it is hard to read; a matte pop-up shows them on
  // its border alone, as it does the orders' light.
  if (hands > 0 && border == 0) {
    rgb = mix(rgb, handC, min(handInk(q, dark ? 1.33 : 1.0), 0.32) * mix(insideRing, 1.0, rim));
    // The edge the rings cross catches them, as it catches an order's light: white on a dark page, dark on a light one, split at its sides.
    vec3 edge = handEdge(p, (dark ? 0.88 : 0.62) * rimGain, rimSplit > 0.0005 ? clamp(rimSplit * 220.0, 1.5, 11.0) : 0.0) * rim;
    vec3 warm = dark ? vec3(1.0, 0.56, 0.41) : vec3(0.43, 0.13, 0.08), cool = dark ? vec3(0.41, 0.83, 1.0) : vec3(0.05, 0.30, 0.44);
    vec3 hot = dark ? mix(handC, vec3(1.0), 0.55) : mix(handC, vec3(0.0), 0.34);
    if (dark) rgb += mix(handC, warm, 0.42) * edge.x * 0.5 + mix(handC, cool, 0.44) * edge.z * 0.5 + hot * edge.y;
    else { rgb = mix(rgb, mix(handC, warm, 0.6), edge.x * 0.6); rgb = mix(rgb, mix(handC, cool, 0.6), edge.z * 0.6); rgb = mix(rgb, hot, edge.y); }
  }
  rgb = clamp(rgb, 0.0, 1.0);
  // Second contrast guard: final interior colour after light is added stays within yLimit (4.6:1 minimum).
  if (inZone > 0.0) rgb = clampLum(rgb, safeTint, yLimit, inZone, dark);
  // Keep edge0 < edge1 strictly as GLSL ES 3.00 requires for smoothstep (undefined when edge0 >= edge1).
  float cov = rad > 0.5 ? (1.0 - smoothstep(-1.0 / dpr, 0.0, sd)) : 1.0;
  color = vec4(clamp(rgb, 0.0, 1.0) * cov, cov);
}`;

// Over the open screen (the chart and its panes): the waves as faint lines of light where their crests are, and a glint where they slope
// toward the light; nothing at all where the field is still.
const OVER = `#version 300 es
precision highp float;
uniform vec2 size; uniform float dpr; uniform bool dark; uniform vec3 buyC, sellC, touchC;
${WAVE_GLSL}
out vec4 color;
void main() {
  vec2 p = vec2(gl_FragCoord.x, size.y - gl_FragCoord.y) / dpr;
  // A ring thins as it spreads (in 2D its height falls with the root of the distance): the tone curve keeps a far one visible and holds
  // a near, strong one to the same faint line. A touch's ring that runs out of the glass over the data is drawn at half its strength.
  vec2 f = waveFront(p);
  float b = f.r, s = f.g, h = touchFront(p) * 0.5, a = 0.18 * (1.0 - exp(-(b + s + h) * 2.5));
  if (a < 0.004) discard;
  vec3 c = (buyC * b + sellC * s + mix(touchC, vec3(1.0), 0.35) * h) / max(b + s + h, 1e-3);
  // On a light page a ripple shows as a slight shadow in the side's colour, as light cannot be added to white.
  color = dark ? vec4(c * a * 1.6, a) : vec4(mix(c, vec3(0.0), 0.55) * a * 1.45, a * 1.45);
}`;

// Over the open screen, the rings of the person's pointer (glass/hand.ts): a pass of its own over the part of the screen they are in, so the
// waves' pass, the whole screen's, does not reckon sixteen distances a pixel (Astra).
const RINGS = `#version 300 es
precision highp float; precision highp int;
uniform vec2 size; uniform float dpr; uniform bool dark; uniform vec3 handC;
${HAND_GLSL}
out vec4 color;
void main() {
  float a = min(handInk(vec2(gl_FragCoord.x, size.y - gl_FragCoord.y) / dpr, dark ? 1.33 : 1.0), 0.4);
  if (a < 0.004) discard;
  color = vec4(handC * a, a);
}`;

export class UiGlass {
  readonly canvas = el('canvas', { class: 'ui-glass', ariaHidden: 'true' });
  #gl: WebGL2RenderingContext | null = null;
  #prog: WebGLProgram | null = null; #over: WebGLProgram | null = null; #blurProg: WebGLProgram | null = null;
  /**
   * The two main programs while the card still builds them beside the page (gl-build.ts): the page stays solid until they are built and the
   * glass can draw (`showing`). `#broken` once one failed: the glass is not tried again. `#blurBuilding` links alongside them in its own
   * error boundary so a blur failure disables frost alone.
   */
  #ringProg: WebGLProgram | null = null; #ringLoc = new Map<string, WebGLUniformLocation | null>();
  #building: readonly [Building, Building, Building] | null = null; #blurBuilding: Building | null = null; #broken = false;
  /** What the page last asked for (`setOn`): glass asked for while the context could not build is turned on when it is given back. */
  #wanted = false;
  #loc = new Map<string, WebGLUniformLocation | null>(); #overLoc = new Map<string, WebGLUniformLocation | null>(); #blurLoc = new Map<string, WebGLUniformLocation | null>();
  /** The waves, where the card can run them (null: the sparks' light instead), and the layout its medium was last drawn from. */
  #field: WaveField | null = null; #mediumKey = '';
  /** How strongly the market's waves are drawn (`strengthGain` of the person's Strength); sparks take `strengthShare(#gain)`. */
  #gain = strengthGain(WAVE_STRENGTH_DEFAULT);
  /** Pop-up panel and menu glass settings (glass/surface.ts); bars ignore them. */
  #glass: GlassSettings = { ...GLASS_DEFAULTS };
  /** How much room the waves have (glass/waves.ts ROOM_AREA): 1 but on a touch screen in a phone's arrangement, whose waves are calmer. */
  #room = 1;
  #on = false; #frame = 0; #last = 0; #poll = 0; #key = '';
  /** The clock the shader's times are counted from: the frame's own time, since all of them are sent with each (a float holds a short time exactly). */
  #base = 0;
  /** A piece stands elsewhere than it was drawn (`moved`): the next frame draws it. */
  #moved = false;
  /** Bar and splitter sparks (distance-attenuated, top-3 nearest). */
  #barSparks: Spark[] = [];
  /** Per-panel sparks keyed by DOM node so each panel gets distance-independent border sparks that travel with it when dragged or resized. */
  #panelSparks = new Map<HTMLElement, PanelSpark[]>();
  /** Reusable upload buffers for the spark uniform arrays (zero per-frame typed-array allocations). */
  readonly #sparkBuf = new Float32Array(MAX_SPARKS * 4);
  readonly #sparkCBuf = new Float32Array(MAX_SPARKS * 4);
  /** Per-panel reading-calm ease states, pruned as panels close or settle back to 0. */
  #reading = new Map<HTMLElement, ReadEase>();
  #hoveredPanel: HTMLElement | null = null;
  #stopLayoutMode: (() => void) | null = null;
  #sizedW = 0; #sizedH = 0; #sizedDpr = 0;
  /** The lights on the ladder's border, when each came, and whether Waves was just switched on (its answer waits until the glass can draw). */
  #rim: (RimLight & { at: number })[] = []; #greet = false;
  /** Where the ladder and its border are (window CSS px), or null while the Liq tab does not show one. */
  rimBox: () => Box | null = () => null;
  /** Heatmap backdrop source for frosted pop-up panels (window CSS box + canvas); null disables frost cleanly. */
  backdrop: () => { canvas: HTMLCanvasElement; box: Box } | null = () => null;
  /** Frost GPU resources (1/8-size ping-pong textures + FBOs + small 2D downsampling canvas) and refresh clock. */
  #frostTexA: WebGLTexture | null = null; #frostFboA: WebGLFramebuffer | null = null;
  #frostTexB: WebGLTexture | null = null; #frostFboB: WebGLFramebuffer | null = null;
  #frostW = 0; #frostH = 0; #frostBox: Box | null = null; #frostAt = -Infinity; #frostBg = ''; #frostDirty = false; #frostTimer: ReturnType<typeof setTimeout> | null = null; #frostBroken = false;
  #frostCanvas: HTMLCanvasElement | null = null; #frostCtx: CanvasRenderingContext2D | null = null;
  /** Called when an active market wave (large order or large flow change) fires, with its normalized strength in `(0, 1]`. */
  onWave: ((strength: number) => void) | null = null;
  #lastWaveNotify = -Infinity;
  #surfaces: Surface[] = [];
  /** Live panel nodes seen on the previous pass, so stale `glass-over` / `glass-rimmed` classes clear when one hides or gets trapped. */
  #livePanels = new Set<HTMLElement>();
  /** Live panel nodes already observed by `#moves`, avoiding duplicate observers and never using a page-wide subtree observer. */
  #watched = new WeakSet<HTMLElement>();
  /** Cached CSS corner radii per live panel node, read once on open or class/theme/resize change (never per frame). */
  #radii = new WeakMap<HTMLElement, CornerRadii>();
  #seen = 0;
  #palette: Palette | null = null;
  #faceTint: string | null = null;
  /** Cached WCAG relative luminance bounds for the current palette's panel interior (final 4.6:1 and pre-light frost limit). */
  #panelLimit = 1; #frostLimit = 1;
  #reduced = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
  #watchNode(node: HTMLElement): void {
    if (this.#watched.has(node) || node.closest('.look-studio')) return;
    this.#watched.add(node);
    this.#moves.observe(node, { attributes: true, attributeFilter: ['style', 'class', 'hidden'], attributeOldValue: true });
    if (node.classList.contains('sheet')) {
      const body = node.querySelector<HTMLElement>('.sheet-body');
      if (body && !this.#watched.has(body)) {
        this.#watched.add(body);
        this.#moves.observe(body, { attributes: true, attributeFilter: ['class'], attributeOldValue: true });
      }
    }
  }
  #watchLive(): void {
    for (const node of document.querySelectorAll<HTMLElement>(LIVE_PANELS)) this.#watchNode(node);
  }
  #observer = new MutationObserver(records => {
    if (!this.#on) return;
    let opened = false;
    for (const r of records) for (const node of r.addedNodes) if (node instanceof HTMLElement && isBodyLivePanel(node) && !node.closest('.look-studio')) {
      this.#watchNode(node);
      opened = true;
    }
    if (this.#hoveredPanel && !this.#hoveredPanel.isConnected) this.#hoveredPanel = null;
    if (this.showing) {
      // Before it is first painted: the glass's own next frame may be one too late.
      if (opened) { this.#surfaces = this.#measure(); this.#solid(this.#surfaces); this.#frostDirty = true; }
      this.#checkReading(performance.now());
    }
    this.moved();
  });
  #moves = new MutationObserver(records => {
    if (!this.#on) return;
    let changed = false, structure = false;
    for (const r of records) {
      if (!(r.target instanceof HTMLElement)) continue;
      if (r.target === document.documentElement) {
        this.#radii = new WeakMap();
        changed = true; structure = true;
      } else if (r.attributeName === 'class') {
        if (stripGlassClasses(r.oldValue) === stripGlassClasses(r.target.className)) continue;
        this.#radii.delete(r.target);
        changed = true; structure = true;
      } else if (r.attributeName === 'hidden') {
        changed = true; structure = true;
      } else {
        changed = true;
      }
    }
    if (!changed) return;
    if (structure && this.showing) {
      this.#surfaces = this.#measure();
      this.#solid(this.#surfaces);
      this.#frostDirty = true;
      this.#checkReading(performance.now());
    }
    this.moved();
  });
  #resize = (): void => { this.#radii = new WeakMap(); this.#frostDirty = true; this.#size(true); this.schedule(); };
  #visible = (): void => {
    if (document.hidden) { this.#letGo(); this.#clearFrostTimer(); }
    else { this.#checkReading(performance.now()); this.schedule(); }
  };
  /** The hand leaves the glass: what it did last is not laid later (a page hidden, a context lost, the glass off). */
  #letGo(): void { this.#rings.clear(); this.#hand = null; this.#wakeFrom = null; this.#pushed = null; this.#hoveredPanel = null; }
  /**
   * The hand over the glass (glass/touch.ts): where the pointer is (window CSS px, its event's time), and where its wake was last laid to;
   * both null while it is away from the glass. The splitter being dragged, and where its middle line was a frame ago.
   */
  #hand: { x: number; y: number; at: number } | null = null;
  #wakeFrom: { x: number; y: number } | null = null; #laidAt = 0;
  #pushed: { node: HTMLElement; mid: number } | null = null;
  /** The rings the pointer sends out (glass/hand.ts), and those of the frame being drawn. */
  readonly #rings = new HandRings(); #ringsNow: HandRing[] = []; readonly #ringData = new Float32Array(HAND_MAX * 4);
  setHand(settings: HandSettings): void { this.#rings.settings = settings; if (settings.style !== 'wake') { this.#hand = null; this.#wakeFrom = null; } this.schedule(); }
  #ringing(): boolean { return this.#rings.settings.style === 'rings' && this.showing && !this.#reduced?.matches && !document.hidden; }
  #touching(): boolean { return this.showing && this.#field !== null && !this.#reduced?.matches && !document.hidden; }
  #onMove = (event: PointerEvent): void => {
    if (!this.showing || document.hidden) return;
    // Track hovered panel for reading-calm easing even on GPUs without WaveField, so sparks calm under the pointer too.
    const rawPanel = event.target instanceof Element ? event.target.closest<HTMLElement>(LIVE_PANELS) : null;
    const panel = rawPanel && !rawPanel.closest('.look-studio') ? rawPanel : null;
    if (panel !== this.#hoveredPanel) { this.#hoveredPanel = panel; this.#checkReading(performance.now()); }
    const over = event.target instanceof Element && event.target.closest(HAND_GLASS) !== null;
    if (this.#ringing()) {
      if (!over || event.pointerType === 'touch') this.#rings.lift(); else if (this.#rings.move(event.clientX, event.clientY, performance.now())) this.schedule();
      return;
    }
    if (this.#rings.settings.style === 'off' || !this.#touching()) return;
    if (!over) { this.#hand = null; this.#wakeFrom = null; return; }
    const was = this.#hand;
    this.#hand = { x: event.clientX, y: event.clientY, at: event.timeStamp };
    // A pointer back after a pause (or from outside the glass) starts its wake where it is now, never with a line from where it last was.
    if (!was || !this.#wakeFrom || event.timeStamp - was.at > WAKE_BREAK_MS) this.#wakeFrom = { x: event.clientX, y: event.clientY };
    this.schedule();
  };
  #onDown = (event: PointerEvent): void => {
    if (!(event.target instanceof Element) || !event.target.closest(HAND_GLASS)) return;
    if (this.#ringing()) { this.#rings.press(event.clientX, event.clientY, performance.now()); this.schedule(); return; }
    if (this.#rings.settings.style === 'off' || !this.#touching()) return;
    this.#field!.add({ x: event.clientX, y: event.clientY, side: 2, ...PRESS }, performance.now());
    this.schedule();
  };
  #onLeave = (): void => {
    if (!this.#on) return;
    const hadPanel = this.#hoveredPanel !== null;
    this.#hand = null; this.#wakeFrom = null; this.#rings.lift(); this.#hoveredPanel = null;
    if (hadPanel && this.showing) this.#checkReading(performance.now());
  };
  #onFocusIn = (): void => { if (this.showing && !document.hidden) this.#checkReading(performance.now()); };
  #onFocusOut = (): void => { queueMicrotask(() => { if (this.showing && !document.hidden) this.#checkReading(performance.now()); }); };

  constructor(private spotOf: SpotOf, private ring: () => TapeRing | null) {
    liveCanvas(this.canvas, () => { if (this.#on && !document.hidden) this.#draw(performance.now()); });
    // Off, the glass keeps its canvas as it is (sized, it would hold a picture of the whole window for nothing).
    sharpens({ resize: () => { if (this.#on) { this.#frostDirty = true; this.#size(true); } }, paint: () => { if (this.#on && !document.hidden) this.#draw(performance.now()); } });
    // A card can drop the canvas's context (a driver reset, a phone under memory pressure). The chrome is see-through only over this canvas,
    // so every surface returns to its solid look and polling stops until the context comes back.
    this.canvas.addEventListener('webglcontextlost', event => {
      event.preventDefault();
      if (this.#frame) cancelAnimationFrame(this.#frame); this.#frame = 0;
      this.#stopPoll();
      this.#clearFrostTimer();
      this.#gl = null; this.#prog = null; this.#over = null; this.#blurProg = null; this.#ringProg = null; this.#ringLoc.clear();
      this.#building = null; this.#blurBuilding = null; this.#field = null; this.#mediumKey = ''; this.#key = '';
      this.#sizedW = 0; this.#sizedH = 0; this.#sizedDpr = 0;
      this.#frostTexA = null; this.#frostFboA = null; this.#frostTexB = null; this.#frostFboB = null;
      this.#frostW = 0; this.#frostH = 0; this.#frostBox = null; this.#frostAt = -Infinity; this.#frostBg = '';
      this.#frostCanvas = null; this.#frostCtx = null;
      this.#loc.clear(); this.#overLoc.clear(); this.#blurLoc.clear(); this.#letGo();
      this.#surfaces = []; this.#barSparks = []; this.#panelSparks.clear(); this.#reading.clear(); this.#rim = []; this.#greet = false;
      this.#clearSurfaceClasses();
      this.#clearPageMaterial();
    });
    // Glass again once its programs are built (`#finish`), and glass asked for while the context was lost is turned on now.
    this.canvas.addEventListener('webglcontextrestored', () => {
      // A card that was reset may build what failed before: it is tried again.
      this.#broken = false; this.#frostBroken = false;
      if (!this.#wanted) return;
      if (!this.#on) { this.setOn(true); return; }
      if (!this.#ensureGl()) { this.#clearPageMaterial(); return; }
      this.#startPoll();
      this.#size(true); this.schedule();
    });
  }

  get on(): boolean { return this.#on; }
  /** Whether the glass is on and can draw: the page's chrome turns see-through only then (`html[data-material]`, set by its caller and by `#finish`). */
  get showing(): boolean { return this.#on && this.#prog !== null; }
  /** How many lights are in the glass now, for a look from the console. */
  get lit(): number {
    let total = this.#barSparks.length;
    for (const list of this.#panelSparks.values()) total += list.length;
    return total;
  }
  /** Whether waves run with the halo (true), or the halo is the glass's only light (a card that cannot run them). */
  get waves(): boolean { return this.#field !== null; }

  /**
   * A wave from elsewhere on the page (the flow column's large changes): at `x`, `y` (window CSS px), as large as `usd` against `min`, a
   * buy's or a sell's. Nothing without the field, with reduced motion, or while the glass is off.
   */
  pulse(x: number, y: number, usd: number, min: number, side: 0 | 1): void {
    if (!this.#on || !this.#field || this.#reduced?.matches || document.hidden || sheetTakes()) return;
    this.#field.order(x, y, usd, min, side, performance.now());
    this.schedule();
  }

  /** Liquidations came in: the ladder's border is lit (glass/liq-rim.ts). With reduced motion the light stands a moment and nothing runs. */
  rim(lights: readonly RimLight[]): void {
    if (!this.showing || document.hidden) return;
    const at = performance.now();
    for (const light of lights) this.#rim.push({ ...light, at });
    if (this.#rim.length > MAX_RIM) this.#rim.splice(0, this.#rim.length - MAX_RIM);
    this.schedule();
  }

  /** Waves was switched on while the ladder shows: its border answers once, so the key is seen to do something in a quiet minute. In the text's colour: the accent
   *  is the buy colour in three themes and next to the sell colour in the one a page opens in, and this says nothing of either side. */
  greetRim(): void { this.#greet = true; this.schedule(); }

  /**
   * How strongly the waves and sparks are drawn: the person's Strength, 0 to 100 (store `waveStrength`). Moved while the glass shows, it
   * sends a ring from the middle of the screen (and a preview spark onto any open panel's border), at most one every PREVIEW_MS, so the
   * slider shows what it does on a quiet market too.
   */
  setStrength(strength: number): void {
    const gain = strengthGain(strength);
    if (gain === this.#gain) return;
    this.#gain = gain;
    const now = performance.now();
    if (this.showing && !this.#reduced?.matches && !document.hidden && now - this.#previewAt >= PREVIEW_MS) {
      this.#previewAt = now;
      if (this.#field) this.#field.add({ x: window.innerWidth / 2, y: window.innerHeight / 2, side: 0, ...pulseFor(scaledUsd(250_000), scaledUsd(25_000)) }, now);
      this.#previewPanels(now);
    }
    this.schedule();
  }
  #previewAt = -Infinity;

  /**
   * Pop-up panel and menu glass settings (`store.state.glass`). Moved while a panel is open, sends one preview order's light to each open
   * panel's border (at most once per PREVIEW_MS) so the change shows immediately even on a quiet market.
   */
  setGlass(settings: GlassSettings): void {
    const next = readGlass(settings);
    const cur = this.#glass;
    if (next.kind === cur.kind && next.rim === cur.rim && next.calm === cur.calm && next.frost === cur.frost && next.split === cur.split) return;
    this.#glass = next;
    if (this.showing && typeof document !== 'undefined') document.documentElement.dataset.glass = next.kind;
    this.#radii = new WeakMap();
    this.#updateLimits();
    // Refresh frost at the active rate (<= 8 Hz) when switching kinds or moving Frost.
    this.#frostDirty = true;
    const now = performance.now();
    if (this.showing && !this.#reduced?.matches && !document.hidden && now - this.#glassPreviewAt >= PREVIEW_MS) {
      if (this.#previewPanels(now)) this.#glassPreviewAt = now;
    }
    this.schedule();
  }
  #glassPreviewAt = -Infinity;

  /** Place one preview order spark on every currently open panel's border; returns true if at least one panel received it. */
  #previewPanels(now: number): boolean {
    const p = this.#palette;
    if (!p || ladderFull()) return false;
    const surfaces = this.#measure();
    this.#surfaces = surfaces;
    const panels = surfaces.filter(r => r.kind === 'panel');
    if (!panels.length) return false;
    const spot = { x: window.innerWidth / 2, y: window.innerHeight / 2 };
    const usd = scaledUsd(250_000), min = scaledUsd(25_000), buy = rgb(p.bid);
    for (const r of panels) {
      const placed = r.sheet ? placeSheetSpark(r, spot, usd, min) : placePanelSpark(r, spot, usd, min);
      if (placed) this.#addPanelSpark(r.node, { u: placed.u, v: placed.v, at: now, s: placed.strength, c: buy, ghost: false });
    }
    return true;
  }

  /**
   * What the waves have taken and started, for a look from the console: orders in, waves started, orders passed over, waiting, how full the
   * field is (of ENERGY_MAX) and how late its last waves started (ms after their first order).
   */
  get waveStats(): { orders: number; started: number; passed: number; waiting: number; energy: number; delays: readonly number[] } | null {
    const f = this.#field;
    return f ? { orders: f.orders, started: f.started, passed: f.passed, waiting: f.waiting, energy: f.energy / ENERGY_MAX, delays: [...f.delays] } : null;
  }

  /** Clear `glass-over` and `glass-rimmed` from every live pop-up surface without touching Design Studio's own modal class. */
  #clearSurfaceClasses(): void {
    for (const node of this.#livePanels) node.classList.remove('glass-over', 'glass-rimmed');
    this.#livePanels.clear();
    if (typeof document === 'undefined') return;
    for (const node of document.querySelectorAll('.glass-over')) if (!node.closest('.look-studio')) node.classList.remove('glass-over');
    for (const node of document.querySelectorAll('.glass-rimmed')) if (!node.closest('.look-studio')) node.classList.remove('glass-rimmed');
  }

  /** Return document-level glass attributes to solid together so CSS never leaves a surface transparent without WebGL behind it. */
  #clearPageMaterial(): void {
    if (typeof document === 'undefined') return;
    document.documentElement.dataset.material = 'solid';
    delete document.documentElement.dataset.glass;
  }

  #startPoll(): void {
    if (this.#poll) return;
    // Anything else that moves the chrome (a pane resized, a deck that wraps, a pane-hosted popover opening) is caught by a slow look.
    this.#poll = window.setInterval(() => {
      if (!this.showing) return;
      if (this.#layoutKey() !== this.#key) this.schedule();
    }, 500);
  }

  #stopPoll(): void {
    if (!this.#poll) return;
    window.clearInterval(this.#poll);
    this.#poll = 0;
  }

  /** Turn the glass on or off (the page's `html[data-material]` and `data-glass` turn solid immediately on off or failure). */
  setOn(on: boolean): void {
    this.#wanted = on;
    this.#switch(on);
  }

  /**
   * The switch itself, leaving what the page asked for as it is: a build that failed turns the glass off here (`#finish`), and the page
   * still asks for glass, so a context given back tries again.
   */
  #switch(on: boolean): void {
    if (on === this.#on) {
      if (!on) { this.#clearSurfaceClasses(); this.#clearPageMaterial(); this.#clearFrostTimer(); }
      return;
    }
    if (on && !this.#ensureGl()) { this.#clearPageMaterial(); return; }
    this.#on = on;
    if (on) {
      document.body.append(this.canvas);
      this.#size(true);
      this.#seen = this.ring()?.written ?? 0;
      this.#observer.observe(document.body, { childList: true });
      this.#moves.observe(document.documentElement, { attributes: true, attributeFilter: ['data-frame', 'data-full', 'data-bar'] });
      this.#watchLive();
      this.#stopLayoutMode = onLayoutMode(() => {
        if (!this.#on) return;
        this.#radii = new WeakMap();
        this.#size(true);
        if (this.showing) { this.#surfaces = this.#measure(); this.#solid(this.#surfaces); }
        this.#frostDirty = true;
        this.moved();
      });
      window.addEventListener('resize', this.#resize);
      window.addEventListener('blur', this.#onLeave);
      document.addEventListener('visibilitychange', this.#visible);
      document.addEventListener('pointermove', this.#onMove, { capture: true, passive: true });
      document.addEventListener('pointerdown', this.#onDown, { capture: true, passive: true });
      document.addEventListener('pointerleave', this.#onLeave, { passive: true });
      document.addEventListener('focusin', this.#onFocusIn, { capture: true });
      document.addEventListener('focusout', this.#onFocusOut, { capture: true });
      this.#startPoll();
      this.schedule();
    } else {
      this.canvas.remove();
      this.#clearSurfaceClasses();
      this.#clearPageMaterial();
      this.#stopLayoutMode?.(); this.#stopLayoutMode = null;
      this.#observer.disconnect(); this.#moves.disconnect();
      this.#watched = new WeakSet(); this.#radii = new WeakMap();
      window.removeEventListener('resize', this.#resize);
      window.removeEventListener('blur', this.#onLeave);
      document.removeEventListener('visibilitychange', this.#visible);
      document.removeEventListener('pointermove', this.#onMove, { capture: true });
      document.removeEventListener('pointerdown', this.#onDown, { capture: true });
      document.removeEventListener('pointerleave', this.#onLeave);
      document.removeEventListener('focusin', this.#onFocusIn, { capture: true });
      document.removeEventListener('focusout', this.#onFocusOut, { capture: true });
      this.#letGo();
      this.#stopPoll();
      if (this.#frame) cancelAnimationFrame(this.#frame); this.#frame = 0;
      this.#surfaces = []; this.#key = ''; this.#mediumKey = '';
      this.#sizedW = 0; this.#sizedH = 0; this.#sizedDpr = 0;
      this.#barSparks = []; this.#panelSparks.clear(); this.#reading.clear(); this.#rim = []; this.#greet = false; this.#lastWaveNotify = -Infinity;
      this.#freeFrost();
      // What waited to start must not fire at old places when the glass comes back, nor what the field reckoned it held hold back new waves.
      this.#field?.reset();
    }
  }

  /** Rate-limited notification to the toolbar Waves LED when an active market wave fires (never while off, hidden, or under reduced motion). */
  #notifyWave(strength: number, now: number): void {
    if (!this.#on || !this.onWave || !(strength > 0) || this.#reduced?.matches || document.hidden) return;
    if (now - this.#lastWaveNotify < WAVE_FLASH_COOLDOWN_MS) return;
    this.#lastWaveNotify = now;
    this.onWave(Math.min(1, strength));
  }

  #effectiveGlass(): GlassSettings {
    if (typeof document === 'undefined') return this.#glass;
    const d = document.documentElement.dataset;
    return effectiveGlass(this.#glass, d.philosophy, d.design, d.frame);
  }

  #updateLimits(): void {
    const p = this.#palette;
    if (!p) return;
    this.#panelLimit = textLimit(p.panel, [p.text, p.muted], p.dark);
    const fc = lightOf('panel', this.#effectiveGlass(), p.dark, 0).frostContrast;
    this.#frostLimit = textLimit(p.panel, [p.text, p.muted], p.dark, fc);
  }

  setPalette(p: Palette, resolvedFace?: string): void {
    this.#palette = p;
    this.#faceTint = resolvedFace ?? null;
    // Theme, design or frame changes can alter corner radii and Glassmorphism frost flooring.
    this.#radii = new WeakMap();
    this.#frostDirty = true;
    this.#updateLimits();
    this.schedule();
  }

  /**
   * Orders arrived: bars and splitters keep distance-attenuated light on the three nearest pieces plus mirror ghosts,
   * while every open panel and menu receives its own spark at its nearest border point (or top edge for compact sheets)
   * with strength from order size alone.
   */
  tapeArrived(): void {
    const ring = this.ring();
    if (!this.showing || !ring || document.hidden || this.#reduced?.matches || sheetTakes()) { if (ring) this.#seen = ring.written; return; }
    const p = this.#palette; if (!p) return;
    const min = scaledUsd(25_000), from = Math.max(this.#seen, ring.first, ring.written - 4000), now = performance.now();
    const buy = rgb(p.bid), sell = rgb(p.ask), beforeBar = this.#barSparks.length;
    let added = false, panelAdded = false, peakSpark = 0;
    const cx = window.innerWidth / 2, cy = window.innerHeight / 2;
    if (!this.#surfaces.length) this.#surfaces = this.#measure();
    const bars = this.#surfaces.filter(r => r.kind === 'bar');
    const panels = ladderFull() ? [] : this.#surfaces.filter(r => r.kind === 'panel');
    const panelGhosts = this.#glass.kind === 'clear';
    for (let k = from; k < ring.written; k++) {
      const at = (k % ring.capacity) * STRIDE, d = ring.data, usd = d[at + 2]!;
      if (!(Math.abs(usd) >= min)) continue;
      const spot = this.spotOf(ring.p0 + d[at + 1]!, ring.t0 + d[at]!); if (!spot) continue;
      if (this.#field) { this.#field.order(spot.x, spot.y, usd, min, usd > 0 ? 0 : 1, now); added = true; }
      const strength = orderStrength(usd, min), c = usd > 0 ? buy : sell;
      if (strength > peakSpark) peakSpark = strength;
      // Bars and splitters: three nearest within REACH, scaled by distance falloff, plus mirror ghost for large orders.
      const near = bars.map(r => { const x = Math.max(r.x, Math.min(r.x + r.w, spot.x)), y = Math.max(r.y, Math.min(r.y + r.h, spot.y)); return { x, y, d: Math.hypot(x - spot.x, y - spot.y) }; })
        .filter(q => q.d < REACH).sort((a, b) => a.d - b.d).slice(0, 3);
      for (const q of near) this.#addBarSpark({ x: q.x, y: q.y, at: now, s: strength * Math.exp(-q.d / FALLOFF), c, ghost: false });
      const gx = cx + (cx - spot.x) * 0.8, gy = cy + (cy - spot.y) * 0.8;
      if (strength > 0.65) {
        const hit = bars.find(r => gx >= r.x - 40 && gx <= r.x + r.w + 40 && gy >= r.y - 40 && gy <= r.y + r.h + 40);
        if (hit) this.#addBarSpark({ x: Math.max(hit.x, Math.min(hit.x + hit.w, gx)), y: Math.max(hit.y, Math.min(hit.y + hit.h, gy)), at: now, s: strength * 0.6, c, ghost: true });
      }
      // Panels and menus: every open panel gets its own spark at the nearest border point (top edge only for compact sheets).
      for (const r of panels) {
        const placed = r.sheet ? placeSheetSpark(r, spot, usd, min) : placePanelSpark(r, spot, usd, min);
        if (placed) {
          this.#addPanelSpark(r.node, { u: placed.u, v: placed.v, at: now, s: placed.strength, c, ghost: false });
          panelAdded = true;
        }
        if (!r.sheet && panelGhosts && strength > 0.65 && gx >= r.x - 40 && gx <= r.x + r.w + 40 && gy >= r.y - 40 && gy <= r.y + r.h + 40) {
          const u = Math.max(0, Math.min(1, (gx - r.x) / r.w)), v = Math.max(0, Math.min(1, (gy - r.y) / r.h));
          this.#addPanelSpark(r.node, { u, v, at: now, s: (placed ? placed.strength : strength) * 0.6, c, ghost: true });
          panelAdded = true;
        }
      }
    }
    this.#seen = ring.written;
    const sparkAdded = panelAdded || this.#barSparks.length !== beforeBar || this.#barSparks.some(s => s.at === now);
    // Fallback for cards without half-float WaveField: still brighten the Waves LED when a large-order glass spark lands.
    if (!this.#field && peakSpark > 0 && sparkAdded) this.#notifyWave(peakSpark, now);
    // Only a new light needs a frame: the ones already in the glass keep their own, and layout changes have theirs.
    if (added || sparkAdded) this.schedule();
  }

  #addBarSpark(s: Spark): void {
    if (!(s.s > 0.03)) return;
    this.#barSparks.push(s);
    if (this.#barSparks.length > MAX_SPARKS) this.#barSparks.splice(0, this.#barSparks.length - MAX_SPARKS);
  }

  #addPanelSpark(node: HTMLElement, s: PanelSpark): void {
    if (!(s.s > 0.03)) return;
    let list = this.#panelSparks.get(node);
    if (!list) { list = []; this.#panelSparks.set(node, list); }
    list.push(s);
    if (list.length > MAX_SPARKS) list.splice(0, list.length - MAX_SPARKS);
    // Global cap across all open panels so many simultaneously open windows never accumulate unbounded spark lists.
    let total = 0;
    for (const l of this.#panelSparks.values()) total += l.length;
    while (total > MAX_PANEL_SPARKS_TOTAL) {
      let oldestNode: HTMLElement | null = null, oldestAt = Infinity;
      for (const [k, l] of this.#panelSparks) if (l.length && l[0]!.at < oldestAt) { oldestAt = l[0]!.at; oldestNode = k; }
      if (!oldestNode) break;
      const l = this.#panelSparks.get(oldestNode)!;
      l.shift();
      if (!l.length) this.#panelSparks.delete(oldestNode);
      total--;
    }
  }

  /**
   * The ladder's border stands elsewhere now (its tab opened, the phone turned, the whole screen taken or given back, a line more under its
   * buttons): drawn on the very next frame, whatever the light's own pace, or the old one lies across the chart until then.
   */
  moved(): void { this.#moved = true; this.schedule(); }

  /** Draw on the next frame (at most one a frame, 60 Hz while waves or reading eases run, 30 Hz while sparks glow). */
  schedule(): void {
    if (!this.#on || this.#frame || document.hidden) return;
    this.#frame = requestAnimationFrame(t => {
      this.#frame = 0;
      const pace = this.#field?.alive(t) || this.#easing() || this.#rings.alive(t) ? WAVE_FRAME_MS : FRAME_MS;
      if (!this.#moved && t - this.#last < pace - 4 && this.#alive(t)) { this.schedule(); return; }
      this.#last = t; this.#moved = false; this.#draw(t);
      if (this.#alive(t)) this.schedule();
    });
  }

  #rimLife(): number { return this.#reduced?.matches ? STILL_MS : LIFE_MS; }

  #hasPanelSparks(now: number): boolean {
    for (const list of this.#panelSparks.values()) if (list.some(s => now - s.at < LIFE_MS)) return true;
    return false;
  }

  /** True only while at least one panel's reading-calm ease is mid-transition, so frames stop once settled. */
  #easing(): boolean {
    if (this.#reduced?.matches) return false;
    for (const st of this.#reading.values()) if (st.v !== st.target) return true;
    return false;
  }

  #alive(now: number): boolean {
    return this.#rim.some(l => now - l.at < this.#rimLife())
      || this.#barSparks.some(s => now - s.at < LIFE_MS)
      || this.#hasPanelSparks(now)
      || this.#easing()
      || this.#rings.alive(now)
      || (this.#field?.alive(now) ?? false);
  }

  /** Whether the pointer is inside `node` or keyboard focus (`:focus-visible`) currently sits within it. */
  #isReading(node: HTMLElement): 0 | 1 {
    if (this.#reduced?.matches) return 0;
    if (this.#hoveredPanel === node) return 1;
    try { if (node.matches(':hover')) return 1; } catch { /* ignore */ }
    const active = document.activeElement;
    if (typeof Element !== 'undefined' && active instanceof Element && node.contains(active)) {
      try { if (active.matches(':focus-visible')) return 1; } catch { /* ignore */ }
    }
    return 0;
  }

  /** Inspect open panels for hover / `:focus-visible` transitions and start an ease only when a target actually changed. */
  #checkReading(now: number): void {
    if (!this.#on || document.hidden || this.#reduced?.matches) return;
    const nodes = new Set<HTMLElement>(this.#reading.keys());
    for (const r of this.#surfaces) if (r.kind === 'panel') nodes.add(r.node);
    if (this.#hoveredPanel) nodes.add(this.#hoveredPanel);
    const active = document.activeElement;
    const focusedPanel = typeof Element !== 'undefined' && active instanceof Element ? active.closest<HTMLElement>(LIVE_PANELS) : null;
    if (focusedPanel && !focusedPanel.closest('.look-studio')) nodes.add(focusedPanel);
    let changed = false;
    for (const node of nodes) {
      const want = node.isConnected ? this.#isReading(node) : 0;
      const st = this.#reading.get(node);
      if (!st) {
        if (want === 1) { this.#reading.set(node, { v: 0, at: now, target: 1 }); changed = true; }
      } else if (st.target !== want) {
        st.at = now; st.target = want; changed = true;
      }
    }
    if (changed) this.schedule();
  }

  /** Advance one panel's reading-calm ease to `now` and return the smoothstepped reading share in `[0, 1]`. */
  #stepReading(node: HTMLElement, want: 0 | 1, now: number): number {
    let st = this.#reading.get(node);
    if (!st) {
      if (want === 0) return 0;
      st = { v: 0, at: now, target: 1 };
      this.#reading.set(node, st);
    }
    if (st.target !== want) { st.at = now; st.target = want; }
    const dt = Math.max(0, now - st.at);
    st.at = now;
    if (st.v !== st.target) {
      const step = dt / (st.target === 1 ? READ_DOWN_MS : READ_UP_MS);
      st.v = st.target === 1 ? Math.min(1, st.v + step) : Math.max(0, st.v - step);
    }
    if (st.v === 0 && st.target === 0) { this.#reading.delete(node); return 0; }
    const x = st.v;
    return x * x * (3 - 2 * x);
  }

  /**
   * What the hand did since the last frame (glass/touch.ts): the pointer's way over the glass as a wake the field spreads over its substeps,
   * and a splitter being dragged as a straight wave along it. Nothing while it rests.
   */
  #layHand(field: WaveField, now: number): void {
    const frameMs = this.#laidAt ? now - this.#laidAt : 0; this.#laidAt = now;
    if (!this.#touching() || this.#rings.settings.style === 'off') { this.#pushed = null; return; }
    const hand = this.#hand, from = this.#wakeFrom;
    if (hand && from) {
      // A move older than a break (the page was hidden, the card lost its context, motion was reduced, between the move and this frame) is
      // the past: the wake starts again from where the hand is, never laid now as if it had just happened (Sol).
      const px = Math.hypot(hand.x - from.x, hand.y - from.y), amp = now - hand.at > WAKE_BREAK_MS ? 0 : wakeAmp(px, frameMs);
      if (amp > 0) field.addPath({ x0: from.x, y0: from.y, x1: hand.x, y1: hand.y, amp, width: WAKE_WIDTH }, now);
      this.#wakeFrom = { x: hand.x, y: hand.y };
    }
    const bar = document.querySelector<HTMLElement>('.splitter.active');
    if (!bar) { this.#pushed = null; return; }
    const r = bar.getBoundingClientRect(), upright = r.height >= r.width, mid = upright ? r.left + r.width / 2 : r.top + r.height / 2;
    const moved = this.#pushed?.node === bar ? mid - this.#pushed.mid : 0, amp = pushAmp(Math.abs(moved), frameMs);
    // The water it pushes is the water before it (the splitter itself is a wall, which would keep most of a wave laid inside it).
    const at = mid + Math.sign(moved) * (PUSH_WIDTH + (upright ? r.width : r.height) / 2);
    if (amp > 0) field.add(upright ? { x: at, y: r.top, x2: at, y2: r.bottom, amp, width: PUSH_WIDTH, side: 2 } : { x: r.left, y: at, x2: r.right, y2: at, amp, width: PUSH_WIDTH, side: 2 }, now);
    this.#pushed = { node: bar, mid };
  }

  /** The context, with its programs started (built beside the page, gl-build.ts; `#finish` reads them once they are). */
  #ensureGl(): boolean {
    if (this.#broken) return false;
    if (this.#gl) return true;
    // No depth buffer: nothing here tests depth, and the card would keep one the page's size for nothing.
    const gl = this.canvas.getContext('webgl2', { premultipliedAlpha: true, alpha: true, antialias: false, depth: false });
    if (!gl) { console.info('Glass: WebGL2 is not available here, so the page stays solid.'); return false; }
    // A context lost before its loss was announced throws here: the glass stays off until it is given back (`webglcontextrestored`
    // turns it on then, as `#wanted` says).
    let building: readonly [Building, Building, Building];
    try { building = [startProgram(gl, VERT, FRAG), startProgram(gl, VERT, OVER), startProgram(gl, VERT, RINGS)]; }
    catch (error) { console.info('Glass: the card is not drawing just now, so the page stays solid.', error); return false; }
    this.#gl = gl; this.#building = building;
    if (!this.#frostBroken) {
      try { this.#blurBuilding = startProgram(gl, VERT, BLUR_FRAG); }
      catch (error) { this.#frostBroken = true; this.#blurBuilding = null; console.info('Glass: frost blur shader did not build; frost is off for this visit.', error); }
    }
    this.#field = WaveField.create(gl);
    if (!this.#field) console.info('Glass: this card cannot run the waves, so the glass takes the sparks\' light.');
    return true;
  }

  /**
   * The programs read once the card has built them, and the page's chrome turned to glass: true once the glass can draw, false while they
   * are still being built (looked at again on the next frame). A program that did not build turns the glass off and leaves the page solid;
   * waves or frost blur that did not build degrade cleanly while the rest of the glass goes on.
   */
  #finish(gl: WebGL2RenderingContext): boolean {
    if (this.#prog) {
      if (this.#blurBuilding) this.#finishBlur(gl);
      return true;
    }
    const building = this.#building; if (!building) return false;
    try { if (!built(gl, building)) return false; }
    catch (error) { console.info('Glass: the shader did not build, so the page stays solid.', error); this.#broken = true; this.#building = null; this.#blurBuilding = null; this.#field = null; this.#switch(false); return false; }
    try { if (this.#field && !this.#field.built()) return false; }
    catch (error) { this.#field = null; console.info('Glass: this card cannot run the waves, so the glass takes the sparks\' light.', error); }
    if (this.#blurBuilding) this.#finishBlur(gl);
    const [prog, over, rings] = building;
    for (const [name, at] of uniforms(gl, rings.program, ['size', 'dpr', 'dark', 'handC', 'hand', 'hands'])) this.#ringLoc.set(name, at);
    this.#ringProg = rings.program;
    for (const [name, at] of uniforms(gl, prog.program, ['handC', 'hand', 'hands',
      'rect', 'radius', 'size', 'dpr', 'now', 'cap', 'touchCap', 'tint', 'dark', 'n', 'spark', 'sparkC', 'buyC', 'sellC', 'touchC',
      'waves', 'wavesPrev', 'waveCells', 'waveCssH', 'waveGain', 'hasWaves', 'border', 'topRimOnly',
      'rimParams', 'inParams', 'inGlowParams', 'surfParams', 'limitParams', 'yFrostLimit', 'frostBox', 'frostTex',
    ])) this.#loc.set(name, at);
    for (const [name, at] of uniforms(gl, over.program, ['size', 'dpr', 'dark', 'buyC', 'sellC', 'touchC', 'waves', 'wavesPrev', 'waveCells', 'waveCssH', 'waveGain', 'hasWaves'])) this.#overLoc.set(name, at);
    this.#prog = prog.program; this.#over = over.program; this.#building = null;
    if (this.#on) { document.documentElement.dataset.material = 'glass'; document.documentElement.dataset.glass = this.#glass.kind; }
    return true;
  }

  #finishBlur(gl: WebGL2RenderingContext): void {
    const b = this.#blurBuilding; if (!b) return;
    try {
      if (!built(gl, [b])) return;
      for (const [name, at] of uniforms(gl, b.program, ['src', 'size', 'dir'])) this.#blurLoc.set(name, at);
      this.#blurProg = b.program; this.#blurBuilding = null;
    } catch (error) {
      this.#frostBroken = true; this.#blurBuilding = null; this.#blurProg = null; this.#blurLoc.clear();
      console.info('Glass: frost blur shader failed to link; frost is off for this visit.', error);
    }
  }

  #clearFrostTimer(): void {
    if (this.#frostTimer !== null) { clearTimeout(this.#frostTimer); this.#frostTimer = null; }
  }

  /** Free all frost textures, framebuffers and staging canvas when glass turns off or frost fails. */
  #freeFrost(): void {
    this.#clearFrostTimer();
    const gl = this.#gl;
    if (gl && !gl.isContextLost()) {
      if (this.#frostTexA) gl.deleteTexture(this.#frostTexA);
      if (this.#frostTexB) gl.deleteTexture(this.#frostTexB);
      if (this.#frostFboA) gl.deleteFramebuffer(this.#frostFboA);
      if (this.#frostFboB) gl.deleteFramebuffer(this.#frostFboB);
    }
    this.#frostTexA = null; this.#frostFboA = null; this.#frostTexB = null; this.#frostFboB = null;
    this.#frostW = 0; this.#frostH = 0; this.#frostBox = null; this.#frostAt = -Infinity; this.#frostBg = '';
    this.#frostCanvas = null; this.#frostCtx = null;
  }

  /** Allocate or resize the two 1/8-scale RGBA8 ping-pong textures and FBOs used for the 2-round separable Gaussian blur. */
  #ensureFrostTargets(gl: WebGL2RenderingContext, w: number, h: number): void {
    if (this.#frostTexA && this.#frostTexB && this.#frostFboA && this.#frostFboB && this.#frostW === w && this.#frostH === h) return;
    if (this.#frostTexA) { gl.deleteTexture(this.#frostTexA); this.#frostTexA = null; }
    if (this.#frostTexB) { gl.deleteTexture(this.#frostTexB); this.#frostTexB = null; }
    if (this.#frostFboA) { gl.deleteFramebuffer(this.#frostFboA); this.#frostFboA = null; }
    if (this.#frostFboB) { gl.deleteFramebuffer(this.#frostFboB); this.#frostFboB = null; }
    this.#frostW = 0; this.#frostH = 0;
    const make = (): [WebGLTexture, WebGLFramebuffer] => {
      const tex = gl.createTexture(); if (!tex) throw new Error('frost texture creation failed');
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      const fbo = gl.createFramebuffer();
      if (!fbo) { gl.deleteTexture(tex); throw new Error('frost framebuffer creation failed'); }
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.deleteFramebuffer(fbo);
        gl.deleteTexture(tex);
        throw new Error('frost framebuffer incomplete');
      }
      return [tex, fbo];
    };
    const [texA, fboA] = make();
    this.#frostTexA = texA; this.#frostFboA = fboA;
    const [texB, fboB] = make();
    this.#frostTexB = texB; this.#frostFboB = fboB;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindTexture(gl.TEXTURE_2D, null);
    this.#frostW = w; this.#frostH = h;
  }

  /**
   * Copy and blur the heatmap backdrop onto `#frostTexA` when an open frosted panel needs it.
   * Copies through a tiny 1/8-size 2D canvas first so the browser downsamples to ~1/64th the pixels before
   * cross-context `texImage2D` upload AND composites the heatmap's transparent empty cells over `p.bg` so
   * empty regions match the theme background on both light and dark themes rather than blurring black into edges.
   */
  #updateFrost(gl: WebGL2RenderingContext, p: Palette, now: number, active: boolean, layoutChanged: boolean): boolean {
    if (this.#frostBroken || !this.#blurProg) return false;
    try {
      const interval = active || layoutChanged || this.#frostDirty || this.#frostBg !== p.bg ? FROST_ACTIVE_MS : FROST_IDLE_MS;
      if (this.#frostTexA && this.#frostW > 0 && this.#frostBox && !layoutChanged && !this.#frostDirty && this.#frostBg === p.bg && now - this.#frostAt < interval) {
        return true;
      }
      const src = this.backdrop();
      if (!src || src.canvas.width < 1 || src.canvas.height < 1 || src.box.w < 1 || src.box.h < 1) {
        this.#frostBox = null; return false;
      }
      const prev = this.#frostBox;
      const boxMoved = !prev || Math.abs(src.box.x - prev.x) > 0.5 || Math.abs(src.box.y - prev.y) > 0.5 || Math.abs(src.box.w - prev.w) > 0.5 || Math.abs(src.box.h - prev.h) > 0.5;
      const refreshMs = active || boxMoved || this.#frostDirty || this.#frostBg !== p.bg ? FROST_ACTIVE_MS : FROST_IDLE_MS;
      if (this.#frostTexA && this.#frostW > 0 && prev && now - this.#frostAt < refreshMs) {
        this.#frostBox = src.box;
        return true;
      }
      const w = Math.max(8, Math.min(512, Math.round(src.canvas.width / FROST_DOWN)));
      const h = Math.max(8, Math.min(512, Math.round(src.canvas.height / FROST_DOWN)));
      if (!this.#frostCanvas) {
        this.#frostCanvas = document.createElement('canvas');
        this.#frostCtx = this.#frostCanvas.getContext('2d', { alpha: false });
      }
      if (!this.#frostCtx) throw new Error('frost 2D context unavailable');
      if (this.#frostCanvas.width !== w || this.#frostCanvas.height !== h) { this.#frostCanvas.width = w; this.#frostCanvas.height = h; }
      this.#frostCtx.fillStyle = p.bg;
      this.#frostCtx.fillRect(0, 0, w, h);
      this.#frostCtx.drawImage(src.canvas, 0, 0, w, h);
      this.#ensureFrostTargets(gl, w, h);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.#frostTexA);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, this.#frostCanvas);
      gl.useProgram(this.#blurProg);
      gl.viewport(0, 0, w, h); gl.disable(gl.SCISSOR_TEST); gl.disable(gl.BLEND);
      gl.uniform1i(this.#blurLoc.get('src') ?? null, 0);
      gl.uniform2f(this.#blurLoc.get('size') ?? null, w, h);
      const dir = this.#blurLoc.get('dir') ?? null;
      // Two rounds of separable horizontal + vertical 9-tap Gaussian passes for creamy frosted diffusion.
      for (let round = 0; round < 2; round++) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.#frostFboB);
        gl.bindTexture(gl.TEXTURE_2D, this.#frostTexA);
        gl.uniform2f(dir, FROST_SPREAD, 0);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.#frostFboA);
        gl.bindTexture(gl.TEXTURE_2D, this.#frostTexB);
        gl.uniform2f(dir, 0, FROST_SPREAD);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.bindTexture(gl.TEXTURE_2D, null);
      this.#frostBox = src.box; this.#frostAt = now; this.#frostBg = p.bg; this.#frostDirty = false;
      return true;
    } catch (error) {
      this.#frostBroken = true;
      this.#freeFrost();
      console.info('Glass: frost failed and is off for this visit.', error);
      return false;
    }
  }

  /** Keep a still market's frosted backdrop fresh at 2 Hz while an open frosted panel sits idle; stops completely otherwise. */
  #syncFrostTimer(now: number, wantFrost: boolean): void {
    if (!wantFrost || this.#alive(now) || !this.#on || document.hidden) {
      this.#clearFrostTimer();
      return;
    }
    if (this.#frostTimer !== null) return;
    const wait = Math.max(40, FROST_IDLE_MS - (now - this.#frostAt) + 20);
    this.#frostTimer = setTimeout(() => {
      this.#frostTimer = null;
      if (this.#on && !document.hidden) this.schedule();
    }, wait);
  }

  #dpr(): number { return Math.min(pixelRatio(), 1.5); }

  #size(force = false): void {
    const dpr = this.#dpr(), w = Math.max(1, Math.round(window.innerWidth * dpr)), h = Math.max(1, Math.round(window.innerHeight * dpr));
    if (!force && w === this.#sizedW && h === this.#sizedH && dpr === this.#sizedDpr) return;
    this.#sizedW = w; this.#sizedH = h; this.#sizedDpr = dpr;
    if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
    this.#room = isPhone() && isCoarse() ? roomOf(window.innerWidth, window.innerHeight) : 1;
    this.#field?.setRoom(this.#room);
    if (this.#field && (this.#field.cols !== Math.max(4, Math.ceil(window.innerWidth / CELL)) || this.#field.rows !== Math.max(4, Math.ceil(window.innerHeight / CELL)))) { this.#field.resize(window.innerWidth, window.innerHeight); this.#mediumKey = ''; }
  }

  /** Read a live panel's CSS corner radii once per open/class/look change and cache them (never queried per frame). */
  #radiusOf(node: HTMLElement): CornerRadii {
    const cached = this.#radii.get(node);
    if (cached) return cached;
    if (typeof getComputedStyle !== 'function') return ZERO_RADII;
    const cs = getComputedStyle(node);
    const radii: CornerRadii = [
      parseFloat(cs.borderTopLeftRadius) || 0,
      parseFloat(cs.borderTopRightRadius) || 0,
      parseFloat(cs.borderBottomRightRadius) || 0,
      parseFloat(cs.borderBottomLeftRadius) || 0,
    ];
    this.#radii.set(node, radii);
    return radii;
  }

  /**
   * Where each piece of glass is now (window CSS px); hidden, empty, studio-preview, unsettled compact bottom sheets, and
   * maximized-pane-trapped pieces are left out. Keeps `MAX_RECTS` (24) honest by reserving slots for every open live panel
   * before filling the remainder with bars/splitters, while returning `[...bars, ...panels]` in ascending stacking order.
   */
  #measure(): Surface[] {
    const bars: Surface[] = [], panels: Surface[] = [];
    // The bars are laid out under a ladder that fills the screen, out of sight.
    const full = ladderFull(), compact = compactBar(), picture = takingPicture();
    for (const [selector, kind, medium] of SURFACES) if (!full || kind === 'panel') for (const node of document.querySelectorAll<HTMLElement>(selector)) {
      if (node.closest('.look-studio')) continue;
      // A bar of the view that is away keeps its place, out of sight (macro/switch.ts).
      if (node.closest('#app > [inert]')) continue;
      if (picture && node.closest('[data-no-capture]')) continue;
      let sheet = false;
      if (kind === 'panel') {
        if (trappedBelowCanvas(node)) continue;
        if (node.classList.contains('sheet') && !compact) continue;
        // Observe before checking settled state so `.in`, `.sheet-moving`, `.sheet-stacked` and `.sliding` changes trigger `#moves`.
        this.#watchNode(node);
        if (compact && isBottomSheet(node, true)) {
          if (!sheetGlassLive(node, true)) continue;
          sheet = true;
        }
      }
      const r = node.getBoundingClientRect();
      if (r.width >= 1 && r.height >= 1) {
        (kind === 'panel' ? panels : bars).push({ x: r.left, y: r.top, w: r.width, h: r.height, kind, medium, node, sheet });
      }
    }
    const keptPanels = panels.length > MAX_RECTS ? panels.slice(panels.length - MAX_RECTS) : panels;
    const keptBars = bars.slice(0, Math.max(0, MAX_RECTS - keptPanels.length));
    return [...keptBars, ...keptPanels];
  }

  #solid(surfaces: readonly Surface[]): void {
    const full = ladderFull(), solid = solidOf(surfaces, full), rimmed = rimmedOf(surfaces, full);
    const current = new Set<HTMLElement>();
    surfaces.forEach((r, i) => {
      if (r.kind !== 'panel') return;
      if (r.sheet) {
        r.node.classList.remove('glass-over', 'glass-rimmed');
        return;
      }
      current.add(r.node);
      if (r.node.classList.contains('glass-over') !== solid[i]) r.node.classList.toggle('glass-over', solid[i]);
      if (r.node.classList.contains('glass-rimmed') !== rimmed[i]) r.node.classList.toggle('glass-rimmed', rimmed[i]);
    });
    for (const prev of this.#livePanels) if (!current.has(prev)) prev.classList.remove('glass-over', 'glass-rimmed');
    this.#livePanels = current;
  }

  #keyOf(pieces: readonly Box[]): string { return pieces.map(r => `${Math.round(r.x)},${Math.round(r.y)},${Math.round(r.w)},${Math.round(r.h)}`).join(';'); }
  #layoutKey(box: Box | null = this.rimBox()): string { return `${this.#keyOf(this.#measure())}|${box ? this.#keyOf([box]) : ''}`; }

  /** Write a piece's optical parameters (`SurfaceLight`) into the glass shader's packed uniform vectors. */
  #applyLight(gl: WebGL2RenderingContext, u: (n: string) => WebGLUniformLocation | null, light: SurfaceLight, sparkGain: number, useLimit: boolean, hasFrost: boolean): void {
    gl.uniform1f(u('cap'), light.cap);
    gl.uniform1f(u('touchCap'), light.touchCap);
    gl.uniform4f(u('rimParams'), light.rimGain, light.rimCap, light.rimSplit, sparkGain);
    gl.uniform4f(u('inParams'), light.insideRing, light.insideSplit, light.insideGhost, light.insideWave);
    gl.uniform4f(u('inGlowParams'), light.insideGlowSpread, light.insideGlowSpeed, light.insideGlowGain, light.insideSlope);
    gl.uniform4f(u('surfParams'), light.frost, light.tintSmoke, light.ribWidth, light.ribBend);
    gl.uniform4f(u('limitParams'), light.ribShade, this.#panelLimit, useLimit ? 1 : 0, hasFrost ? 1 : 0);
    gl.uniform1f(u('yFrostLimit'), this.#frostLimit);
  }

  #uploadBarSparks(gl: WebGL2RenderingContext, u: (n: string) => WebGLUniformLocation | null): void {
    const sp = this.#sparkBuf, sc = this.#sparkCBuf, n = Math.min(this.#barSparks.length, MAX_SPARKS);
    for (let i = 0; i < n; i++) {
      const s = this.#barSparks[i]!, off = i * 4;
      sp[off] = s.x; sp[off + 1] = s.y; sp[off + 2] = s.at - this.#base; sp[off + 3] = s.s;
      sc[off] = s.c[0]; sc[off + 1] = s.c[1]; sc[off + 2] = s.c[2]; sc[off + 3] = s.ghost ? 1 : 0;
    }
    gl.uniform1i(u('n'), n); gl.uniform4fv(u('spark'), sp); gl.uniform4fv(u('sparkC'), sc);
  }

  #uploadPanelSparks(gl: WebGL2RenderingContext, u: (n: string) => WebGLUniformLocation | null, r: Surface): void {
    const list = this.#panelSparks.get(r.node);
    const n = list ? Math.min(list.length, MAX_SPARKS) : 0;
    if (n > 0) {
      const sp = this.#sparkBuf, sc = this.#sparkCBuf;
      for (let i = 0; i < n; i++) {
        const s = list![i]!, pt = sparkPointOn(r, s.u, s.v), off = i * 4;
        sp[off] = pt.x; sp[off + 1] = pt.y; sp[off + 2] = s.at - this.#base; sp[off + 3] = s.s;
        sc[off] = s.c[0]; sc[off + 1] = s.c[1]; sc[off + 2] = s.c[2]; sc[off + 3] = s.ghost ? 1 : 0;
      }
      gl.uniform1i(u('n'), n); gl.uniform4fv(u('spark'), sp); gl.uniform4fv(u('sparkC'), sc);
    } else {
      gl.uniform1i(u('n'), 0);
    }
  }

  /**
   * The ladder's border, under any panel over it: the same glass and the same light as the rest, in four thin pieces that are lit by liquidations
   * alone. In the colours of the ladder's own levels: longs liquidated the falling one, shorts the rising one.
   */
  #drawRim(gl: WebGL2RenderingContext, p: Palette, box: Box, now: number): void {
    const u = (n: string): WebGLUniformLocation | null => this.#loc.get(n) ?? null, dpr = this.#dpr(), H = this.canvas.height;
    const ink = { long: rgb(p.candleDown), short: rgb(p.candleUp) }, neutral = rgb(p.text);
    this.#applyLight(gl, u, lightOf('bar', this.#glass, p.dark, 0), 1, false, false);
    gl.uniform1i(u('hasWaves'), 0); gl.uniform1i(u('border'), this.#reduced?.matches ? 2 : 1);
    gl.uniform1i(u('topRimOnly'), 0);
    gl.uniform4f(u('radius'), 0, 0, 0, 0);
    gl.uniform3fv(u('tint'), rgb(chromeFor(p).face));
    const starts = this.#rim.map(l => ({ l, at: rimStarts(box, RIM_PX, l.v) }));
    const sp = this.#sparkBuf, sc = this.#sparkCBuf;
    gl.enable(gl.SCISSOR_TEST);
    rimPieces(box, RIM_PX, dpr).forEach((r, k) => {
      let n = 0;
      for (const { l, at } of starts) for (const s of at[k]!) {
        if (n >= MAX_SPARKS) break;
        const c = l.side ? ink[l.side] : neutral, off = n * 4;
        sp[off] = s.x; sp[off + 1] = s.y; sp[off + 2] = l.at - this.#base; sp[off + 3] = l.strength;
        sc[off] = c[0]; sc[off + 1] = c[1]; sc[off + 2] = c[2]; sc[off + 3] = 0;
        n++;
      }
      gl.uniform1i(u('n'), n); gl.uniform4fv(u('spark'), sp); gl.uniform4fv(u('sparkC'), sc);
      const x0 = Math.round(r.x * dpr), x1 = Math.round((r.x + r.w) * dpr), y0 = Math.round(r.y * dpr), y1 = Math.round((r.y + r.h) * dpr);
      if (x1 <= x0 || y1 <= y0) return;
      gl.scissor(x0, H - y1, x1 - x0, y1 - y0);
      gl.uniform4f(u('rect'), r.x, r.y, r.w, r.h);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    });
    gl.disable(gl.SCISSOR_TEST); gl.uniform1i(u('border'), 0);
  }

  /** The pointer's rings over the open screen, on what the waves drew there, within the box that holds them. */
  #drawRings(gl: WebGL2RenderingContext, ink: readonly [number, number, number], dark: boolean, dpr: number, W: number, H: number): void {
    if (!this.#ringProg) return;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const r of this.#ringsNow) { const m = r.r + 9; x0 = Math.min(x0, r.x - m); y0 = Math.min(y0, r.y - m); x1 = Math.max(x1, r.x + m); y1 = Math.max(y1, r.y + m); }
    const l = Math.max(0, Math.floor(x0 * dpr)), r = Math.min(W, Math.ceil(x1 * dpr)), t = Math.max(0, Math.floor(y0 * dpr)), b = Math.min(H, Math.ceil(y1 * dpr));
    if (r <= l || b <= t) return;
    const loc = this.#ringLoc;
    gl.useProgram(this.#ringProg);
    gl.uniform2f(loc.get('size') ?? null, W, H); gl.uniform1f(loc.get('dpr') ?? null, dpr); gl.uniform1i(loc.get('dark') ?? null, dark ? 1 : 0);
    gl.uniform3f(loc.get('handC') ?? null, ink[0], ink[1], ink[2]); gl.uniform1i(loc.get('hands') ?? null, this.#ringsNow.length); gl.uniform4fv(loc.get('hand') ?? null, this.#ringData);
    gl.enable(gl.SCISSOR_TEST); gl.scissor(l, H - b, r - l, b - t); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.BLEND); gl.disable(gl.SCISSOR_TEST);
  }

  #draw(now: number): void {
    const gl = this.#gl, p = this.#palette; if (!gl || !p) return;
    if (!this.#finish(gl)) { if (this.#building) this.schedule(); return; }
    if (this.#blurBuilding) this.schedule();
    const prog = this.#prog!;
    this.#size();
    this.#surfaces = this.#measure();
    const pieces = this.#keyOf(this.#surfaces), box = this.rimBox();
    const nextKey = `${pieces}|${box ? this.#keyOf([box]) : ''}`;
    const layoutChanged = nextKey !== this.#key;
    this.#key = nextKey;
    this.#solid(this.#surfaces);
    if (this.#hoveredPanel && !this.#hoveredPanel.isConnected) this.#hoveredPanel = null;
    this.#barSparks = this.#barSparks.filter(s => now - s.at < LIFE_MS);
    const full = ladderFull();
    const openPanels = new Set<HTMLElement>();
    if (!full) for (const r of this.#surfaces) if (r.kind === 'panel') openPanels.add(r.node);
    for (const [node, list] of this.#panelSparks) {
      if (!openPanels.has(node)) { this.#panelSparks.delete(node); continue; }
      const kept = list.filter(s => now - s.at < LIFE_MS);
      if (kept.length) this.#panelSparks.set(node, kept); else this.#panelSparks.delete(node);
    }
    for (const node of this.#reading.keys()) if (!openPanels.has(node)) this.#reading.delete(node);
    if (this.#greet) { this.#greet = false; if (box) this.#rim.push({ v: 0.5, side: null, strength: 0.8, at: now }); }
    this.#rim = box ? this.#rim.filter(l => now - l.at < this.#rimLife()) : [];
    this.#base = now;
    // The waves: their medium drawn again when the chrome moved, then stepped to now.
    const field = this.#field;
    if (field) this.#layHand(field, now);
    const waving = field?.alive(now) ?? false;
    this.#ringsNow = this.#rings.drawn(now);
    this.#ringsNow.forEach((r, i) => this.#ringData.set([r.x, r.y, r.r, r.env], i * 4));
    const ringing = this.#ringsNow.length > 0;
    if (field) {
      if (pieces !== this.#mediumKey) { field.setMedium(this.#surfaces.map((r): WaveRegion => ({ x: r.x, y: r.y, w: r.w, h: r.h, kind: r.medium }))); this.#mediumKey = pieces; }
      field.step(now);
      if (field.lastStepPeak > 0) this.#notifyWave(waveFlashStrength(field.lastStepPeak), now);
    }
    // Frost backdrop: only copied and blurred while at least one drawn panel has frost > 0 (compact sheets keep frost 0 unless overridden).
    const effGlass = this.#effectiveGlass(), sheetGlass = sheetGlassSettings(this.#glass);
    let wantFrost = false;
    if (!full && openPanels.size > 0 && !this.#frostBroken && !document.hidden) {
      const panelFrost = lightOf('panel', effGlass, p.dark, 0).frost > 0;
      const sheetFrost = lightOf('panel', sheetGlass, p.dark, 0).frost > 0;
      for (const r of this.#surfaces) {
        if (r.kind !== 'panel') continue;
        if (!r.sheet && r.node.classList.contains('glass-over') && !r.node.classList.contains('glass-rimmed')) continue;
        if (r.sheet ? sheetFrost : panelFrost) { wantFrost = true; break; }
      }
    }
    const hasFrost = wantFrost && this.#updateFrost(gl, p, now, waving || this.#barSparks.length > 0 || this.#panelSparks.size > 0 || this.#easing(), layoutChanged);
    const W = this.canvas.width, H = this.canvas.height, dpr = this.#dpr(), u = (n: string): WebGLUniformLocation | null => this.#loc.get(n) ?? null;
    const buyC = rgb(p.bid), sellC = rgb(p.ask), touchC = rgb(p.ui), handC = rgb(p.text);
    gl.viewport(0, 0, W, H); gl.disable(gl.SCISSOR_TEST); gl.disable(gl.BLEND); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    const bindWaves = (loc: Map<string, WebGLUniformLocation | null>): void => {
      gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, field ? field.texture : null);
      gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, field ? field.previous : null); gl.activeTexture(gl.TEXTURE0);
      gl.uniform1i(loc.get('waves') ?? null, 3); gl.uniform1i(loc.get('wavesPrev') ?? null, 4); gl.uniform1i(loc.get('hasWaves') ?? null, waving ? 1 : 0);
      gl.uniform2f(loc.get('waveCells') ?? null, field?.cols ?? 1, field?.rows ?? 1); gl.uniform1f(loc.get('waveCssH') ?? null, window.innerHeight);
      gl.uniform1f(loc.get('waveGain') ?? null, this.#gain * roomGain(this.#room));
      gl.uniform3fv(loc.get('buyC') ?? null, buyC); gl.uniform3fv(loc.get('sellC') ?? null, sellC); gl.uniform3fv(loc.get('touchC') ?? null, touchC);
      gl.uniform3fv(loc.get('handC') ?? null, handC); gl.uniform1i(loc.get('hands') ?? null, this.#ringsNow.length);
      if (ringing) gl.uniform4fv(loc.get('hand') ?? null, this.#ringData);
    };
    // The open screen first, the whole of it, while waves run; the glass is drawn over it where the chrome is.
    if (waving && this.#over && !full) {
      const o = this.#overLoc;
      gl.useProgram(this.#over);
      gl.uniform2f(o.get('size') ?? null, W, H); gl.uniform1f(o.get('dpr') ?? null, dpr); gl.uniform1i(o.get('dark') ?? null, p.dark ? 1 : 0);
      bindWaves(o);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    if (ringing && !full) this.#drawRings(gl, handC, p.dark, dpr, W, H);
    // Never over the levels on the Liq tab (Karl: light there would read as one of them): a wave passes behind the ladder.
    if (box && (waving || ringing)) {
      const x0 = Math.floor(box.x * dpr), y1 = Math.ceil((box.y + box.h) * dpr);
      gl.enable(gl.SCISSOR_TEST); gl.scissor(x0, H - y1, Math.ceil((box.x + box.w) * dpr) - x0, y1 - Math.floor(box.y * dpr));
      gl.clear(gl.COLOR_BUFFER_BIT); gl.disable(gl.SCISSOR_TEST);
    }
    gl.useProgram(prog);
    gl.uniform2f(u('size'), W, H); gl.uniform1f(u('dpr'), dpr); gl.uniform1f(u('now'), now - this.#base); gl.uniform1i(u('dark'), p.dark ? 1 : 0);
    if (box) this.#drawRim(gl, p, box, now);
    bindWaves(this.#loc);
    gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_2D, hasFrost ? this.#frostTexA : null); gl.activeTexture(gl.TEXTURE0);
    gl.uniform1i(u('frostTex'), 5);
    const fb = hasFrost ? this.#frostBox : null;
    gl.uniform4f(u('frostBox'), fb ? fb.x : 0, fb ? fb.y : 0, fb ? fb.w : 0, fb ? fb.h : 0);
    const sparkGain = strengthShare(this.#gain);
    const barLight = lightOf('bar', this.#glass, p.dark, 0);
    const face = rgb(this.#faceTint ?? chromeFor(p).face), panel = rgb(p.panel);
    let boundSparks: 'bar' | 'panel' = 'panel';
    gl.enable(gl.SCISSOR_TEST);
    // Premultiplied alpha blending lets antialiased rounded corners sit cleanly over the `OVER` wave pass while square pieces (`cov = 1`) overwrite identically.
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    // Over a ladder that fills the screen a panel is solid: its glass would only show beside it while it slides in or grows shorter.
    for (const r of ladderFull() ? [] : this.#surfaces) {
      // A stacked desktop pop-up (`glass-over` without `glass-rimmed`) is opaque matte CSS glass over an earlier pop-up:
      // skipping its canvas pass keeps the lower panel unbroken behind its rounded corners and prevents rim bleed.
      if (r.kind === 'panel' && !r.sheet && r.node.classList.contains('glass-over') && !r.node.classList.contains('glass-rimmed')) continue;
      const x0 = Math.max(0, Math.floor(r.x * dpr)), x1 = Math.min(W, Math.ceil((r.x + r.w) * dpr)), y0 = Math.max(0, Math.floor(r.y * dpr)), y1 = Math.min(H, Math.ceil((r.y + r.h) * dpr));
      if (x1 <= x0 || y1 <= y0) continue;
      if (r.kind === 'bar') {
        if (boundSparks !== 'bar') {
          this.#applyLight(gl, u, barLight, sparkGain, false, false);
          this.#uploadBarSparks(gl, u);
          gl.uniform1i(u('topRimOnly'), 0);
          gl.uniform3fv(u('tint'), face);
          gl.uniform4f(u('radius'), 0, 0, 0, 0);
          boundSparks = 'bar';
        }
      } else {
        boundSparks = 'panel';
        const reading = this.#reduced?.matches ? 0 : this.#stepReading(r.node, this.#isReading(r.node), now);
        const light = lightOf('panel', r.sheet ? sheetGlass : effGlass, p.dark, reading);
        this.#applyLight(gl, u, light, sparkGain, true, hasFrost && light.frost > 0);
        this.#uploadPanelSparks(gl, u, r);
        gl.uniform1i(u('topRimOnly'), r.sheet ? 1 : 0);
        gl.uniform3fv(u('tint'), panel);
        const rad = this.#radiusOf(r.node);
        gl.uniform4f(u('radius'), rad[0], rad[1], rad[2], rad[3]);
      }
      gl.scissor(x0, H - y1, x1 - x0, y1 - y0);
      gl.uniform4f(u('rect'), r.x, r.y, r.w, r.h);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    // The lens, over the bar it stands in (compact bar only; none where it is not shown, nor behind a classic key's solid face).
    const { frame, view } = document.documentElement.dataset, lens = !compactBar() || frame === 'bevel' || view === 'macro' ? null : document.querySelector<HTMLElement>(LENS)?.getBoundingClientRect();
    if (lens && lens.width >= 1 && lens.height >= 1 && this.#surfaces.some(r => r.kind === 'bar' && lens.left >= r.x - 1 && lens.right <= r.x + r.w + 1 && lens.top >= r.y - 1 && lens.bottom <= r.y + r.h + 1)) {
      const x0 = Math.max(0, Math.floor(lens.left * dpr)), x1 = Math.min(W, Math.ceil(lens.right * dpr)), y0 = Math.max(0, Math.floor(lens.top * dpr)), y1 = Math.min(H, Math.ceil(lens.bottom * dpr));
      if (x1 > x0 && y1 > y0) {
        if (boundSparks !== 'bar') {
          this.#applyLight(gl, u, barLight, sparkGain, false, false);
          this.#uploadBarSparks(gl, u);
          gl.uniform1i(u('topRimOnly'), 0);
        }
        gl.uniform4f(u('radius'), 0, 0, 0, 0);
        gl.scissor(x0, H - y1, x1 - x0, y1 - y0);
        gl.uniform4f(u('rect'), lens.left, lens.top, lens.width, lens.height);
        gl.uniform1f(u('cap'), LENS_CAP); gl.uniform1f(u('touchCap'), LENS_TOUCH_CAP);
        gl.uniform1f(u('waveGain'), this.#gain * roomGain(this.#room) * LENS_GAIN);
        gl.uniform3fv(u('tint'), face);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
    }
    gl.disable(gl.BLEND);
    gl.disable(gl.SCISSOR_TEST);
    this.#syncFrostTimer(now, wantFrost);
  }
}
