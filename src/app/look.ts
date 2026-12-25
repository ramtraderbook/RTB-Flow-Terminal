import { t } from './i18n.ts';
import { resolveChrome, type ResolvedChrome, type SurfaceMaterial } from './chrome-profile.ts';
import { applyTheme, applyThemeToElement, paletteOf, resolveThemeId, type Frame, type Palette, type ThemeElementState } from './theme.ts';

/**
 * Appearance personalization: an orthogonal UI design layer organized around the 5 canonical UI design philosophies
 * (Skeuomorphism, Flat Design, Material Design, Neumorphism, Glassmorphism) paired with any colour theme, plus component-anatomy controls
 * (LED indicator style, focus outline, split settings end-cap icon, tactile surface finish, keycap backlight, and the status bar's FPS display).
 */
export type DesignPhilosophy = 'skeuomorphism' | 'flat' | 'material' | 'neumorphism' | 'glassmorphism' | 'minimal';
export type DesignId =
  | 'machined' | 'retro95' | 'mixer' | 'neows'
  | 'precision' | 'avionics' | 'vellum' | 'baseline'
  | 'material' | 'matcard'
  | 'neumorph' | 'neupress'
  | 'frosted' | 'acrylic'
  | 'softmatte' | 'linear' | 'swiss';
export type LedStyle = 'auto' | 'jewel' | 'pill' | 'square' | 'signal' | 'badge';
export type LedGlowStyle = 'auto' | 'on' | 'off';
export type FocusStyle = 'auto' | 'ring' | 'dashed' | 'brackets';
export type CapStyle = 'auto' | 'sliders' | 'gear';
export type FinishStyle = 'auto' | 'flat' | 'machined' | 'bevel';
export type FpsStyle = 'stream' | 'scope' | 'segment';
export type BacklightStyle = 'off' | 'amber' | 'green' | 'cyan' | 'theme';
/** What the news stripe in the bottom bar is, on the pages that have one (inner/stripe/kinds.ts). */
export type StripeStyle = 'lamps' | 'ticker' | 'flap' | 'tube' | 'crystal' | 'neon' | 'plain';

export const PHILOSOPHY_IDS: readonly DesignPhilosophy[] = ['skeuomorphism', 'flat', 'material', 'neumorphism', 'glassmorphism', 'minimal'];
export const DESIGN_IDS: readonly DesignId[] = [
  'machined', 'retro95', 'mixer', 'neows',
  'precision', 'avionics', 'vellum', 'baseline',
  'material', 'matcard',
  'neumorph', 'neupress',
  'frosted', 'acrylic',
  'softmatte', 'linear', 'swiss',
];
export const LED_STYLES: readonly LedStyle[] = ['auto', 'jewel', 'pill', 'square', 'signal', 'badge'];
export const LED_GLOW_STYLES: readonly LedGlowStyle[] = ['auto', 'on', 'off'];
export const FOCUS_STYLES: readonly FocusStyle[] = ['auto', 'ring', 'dashed', 'brackets'];
export const CAP_STYLES: readonly CapStyle[] = ['auto', 'sliders', 'gear'];
export const FINISH_STYLES: readonly FinishStyle[] = ['auto', 'flat', 'machined', 'bevel'];
export const FPS_STYLES: readonly FpsStyle[] = ['stream', 'scope', 'segment'];
export const BACKLIGHT_STYLES: readonly BacklightStyle[] = ['off', 'amber', 'green', 'cyan', 'theme'];
export const STRIPE_STYLES: readonly StripeStyle[] = ['lamps', 'ticker', 'flap', 'tube', 'crystal', 'neon', 'plain'], STRIPE_DEFAULT: StripeStyle = 'lamps';

export interface LookSettings {
  design: DesignId;
  led: LedStyle;
  ledGlow: LedGlowStyle;
  focus: FocusStyle;
  cap: CapStyle;
  finish: FinishStyle;
  fps: FpsStyle;
  backlight: BacklightStyle;
  /** Only where another than the usual one was chosen: most pages have no stripe, and nothing they keep or share speaks of one. */
  stripe?: StripeStyle;
}
export const stripeOf = (look: LookSettings): StripeStyle => look.stripe ?? STRIPE_DEFAULT;
/** A saved look says all there is to it: where it names no stripe it means the usual one, not the one worn just now. */
export const wholeLook = (look: LookSettings): LookSettings => ({ ...look, stripe: stripeOf(look) });

export const DEFAULT_LOOK: Readonly<LookSettings> = {
  design: 'machined',
  led: 'auto',
  ledGlow: 'auto',
  focus: 'auto',
  cap: 'auto',
  finish: 'auto',
  fps: 'stream',
  backlight: 'off',
};

/** RTB: the pre-Design-Studio appearance (baseline frame and classic LED FPS meter) kept by existing profiles without a saved `look`. */
export const RTB_LEGACY_LOOK: Readonly<LookSettings> = { ...DEFAULT_LOOK, design: 'baseline', fps: 'segment' };

export interface PhilosophyMeta {
  id: DesignPhilosophy;
  label: () => string;
  cue: () => string;
}

export const PHILOSOPHIES: readonly PhilosophyMeta[] = [
  { id: 'skeuomorphism', label: () => t('Skeuomorphism'), cue: () => t('Real-world textures & hardware — heavy bevels, gradients, realistic shadows') },
  { id: 'flat', label: () => t('Flat Design'), cue: () => t('Solid colors & crisp vectors — purely 2D with zero depth illusions') },
  { id: 'material', label: () => t('Material Design'), cue: () => t('Layered digital paper — clear hierarchy via subtle elevation shadows') },
  { id: 'neumorphism', label: () => t('Neumorphism'), cue: () => t('Extruded matte surfaces — dual light/dark inner & outer shadows') },
  { id: 'glassmorphism', label: () => t('Glassmorphism'), cue: () => t('Frosted translucent panels — background blur & thin luminous borders') },
  { id: 'minimal', label: () => t('Modern Minimal'), cue: () => t('Opaque velvet-matte layers — soft radii, hairline borders, quiet single-accent restraint') },
];

export function philosophyMeta(id: DesignPhilosophy): PhilosophyMeta {
  return PHILOSOPHIES.find(p => p.id === id) ?? PHILOSOPHIES[0]!;
}

export interface DesignMeta {
  id: DesignId;
  philosophy: DesignPhilosophy;
  label: () => string;
  note: () => string;
  /** The design's natural component defaults when an anatomy control is set to Auto. */
  defaults: {
    led: Exclude<LedStyle, 'auto'>;
    ledGlow: Exclude<LedGlowStyle, 'auto'>;
    focus: Exclude<FocusStyle, 'auto'>;
    cap: Exclude<CapStyle, 'auto'>;
    finish: Exclude<FinishStyle, 'auto'>;
  };
}

export const DESIGNS: readonly DesignMeta[] = [
  // Skeuomorphism
  { id: 'machined', philosophy: 'skeuomorphism', label: () => t('Machined Cockpit'), note: () => t('Calibrated specular rims, pill lamps, milled split keys'), defaults: { led: 'pill', ledGlow: 'on', focus: 'ring', cap: 'gear', finish: 'machined' } },
  { id: 'retro95', philosophy: 'skeuomorphism', label: () => t('Retro-Futurist ’95'), note: () => t('Pixel bevels, cobalt title gradients, glowing phosphor squares'), defaults: { led: 'square', ledGlow: 'on', focus: 'dashed', cap: 'sliders', finish: 'bevel' } },
  { id: 'mixer', philosophy: 'skeuomorphism', label: () => t('Analog Mixer'), note: () => t('Enamel channel strips, latching rockers, graduated meters, ribbed faders'), defaults: { led: 'jewel', ledGlow: 'on', focus: 'brackets', cap: 'sliders', finish: 'machined' } },
  { id: 'neows', philosophy: 'skeuomorphism', label: () => t('Neo-Workstation'), note: () => t('Architectural hairlines, recessed instrument bays, calm contrast'), defaults: { led: 'pill', ledGlow: 'on', focus: 'ring', cap: 'sliders', finish: 'machined' } },
  // Flat Design
  { id: 'precision', philosophy: 'flat', label: () => t('Precision Workstation'), note: () => t('Compact 2 px corners, solid keycaps, square lamps, zero glow'), defaults: { led: 'square', ledGlow: 'off', focus: 'ring', cap: 'gear', finish: 'flat' } },
  { id: 'avionics', philosophy: 'flat', label: () => t('Avionics MFD'), note: () => t('Matte soft-keys with a crisp top annunciator bar when latched'), defaults: { led: 'pill', ledGlow: 'off', focus: 'ring', cap: 'gear', finish: 'flat' } },
  { id: 'vellum', philosophy: 'flat', label: () => t('Vellum Drafting'), note: () => t('Square hairlines, corner dimension ticks, hatched latch, brackets'), defaults: { led: 'square', ledGlow: 'off', focus: 'brackets', cap: 'sliders', finish: 'flat' } },
  // RTB: Baseline description names RTB Flow Terminal, not the upstream product.
  { id: 'baseline', philosophy: 'flat', label: () => t('Current Baseline'), note: () => t('Original RTB Flow Terminal styling'), defaults: { led: 'jewel', ledGlow: 'on', focus: 'ring', cap: 'sliders', finish: 'flat' } },
  // Material Design
  { id: 'material', philosophy: 'material', label: () => t('Material Paper'), note: () => t('Layered digital paper sheets, tonal elevation, soft ambient shadows'), defaults: { led: 'jewel', ledGlow: 'on', focus: 'ring', cap: 'sliders', finish: 'flat' } },
  { id: 'matcard', philosophy: 'material', label: () => t('Material Surface'), note: () => t('High-density layered desktop cards, crisp elevation steps, accent rails'), defaults: { led: 'pill', ledGlow: 'on', focus: 'ring', cap: 'sliders', finish: 'flat' } },
  // Neumorphism
  { id: 'neumorph', philosophy: 'neumorphism', label: () => t('Soft Extruded'), note: () => t('Extruded matte pillows, dual light/dark shadows, carved concave wells'), defaults: { led: 'jewel', ledGlow: 'on', focus: 'ring', cap: 'sliders', finish: 'flat' } },
  { id: 'neupress', philosophy: 'neumorphism', label: () => t('Tactile Ceramic'), note: () => t('Sculpted matte-ceramic keys, crisp chamfered dual shadows, recessed detents'), defaults: { led: 'pill', ledGlow: 'on', focus: 'ring', cap: 'gear', finish: 'flat' } },
  // Glassmorphism
  { id: 'frosted', philosophy: 'glassmorphism', label: () => t('Frosted Glass'), note: () => t('Translucent frosted panels, backdrop blur, thin luminous light borders'), defaults: { led: 'jewel', ledGlow: 'on', focus: 'ring', cap: 'sliders', finish: 'flat' } },
  { id: 'acrylic', philosophy: 'glassmorphism', label: () => t('Smoked Acrylic'), note: () => t('Satin smoked architectural glass, crisp catchlight rims, dense clarity'), defaults: { led: 'pill', ledGlow: 'on', focus: 'ring', cap: 'gear', finish: 'flat' } },
  // Modern Minimal
  { id: 'softmatte', philosophy: 'minimal', label: () => t('Soft Matte'), note: () => t('Generous rounded panels, matte tonal steps, whisper-thin hairlines, diffused shadows'), defaults: { led: 'jewel', ledGlow: 'off', focus: 'ring', cap: 'sliders', finish: 'flat' } },
  { id: 'linear', philosophy: 'minimal', label: () => t('Linear Slate'), note: () => t('Crisp 6 px corners, subtle top-edge catchlight, calm monochrome pro density'), defaults: { led: 'pill', ledGlow: 'off', focus: 'ring', cap: 'gear', finish: 'flat' } },
  { id: 'swiss', philosophy: 'minimal', label: () => t('Swiss Hairline'), note: () => t('Shadowless hairline geometry, calm matte planes, crisp underline focus'), defaults: { led: 'square', ledGlow: 'off', focus: 'ring', cap: 'sliders', finish: 'flat' } },
];

export function designMeta(id: DesignId): DesignMeta {
  return DESIGNS.find(d => d.id === id) ?? DESIGNS[0]!;
}

export function designsInPhilosophy(philosophy: DesignPhilosophy): readonly DesignMeta[] {
  return DESIGNS.filter(d => d.philosophy === philosophy);
}

const isOneOf = <T extends string>(v: unknown, list: readonly T[]): v is T => typeof v === 'string' && (list as readonly string[]).includes(v);

/** Validate stored or imported appearance settings, falling back field by field to `base` (`DEFAULT_LOOK` unless a caller passes RTB_LEGACY_LOOK). */
// RTB: the fork's saved-state callers pass RTB_LEGACY_LOOK explicitly while shared custom themes keep upstream defaults.
export function readLook(raw: unknown, base: Readonly<LookSettings> = DEFAULT_LOOK): LookSettings {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ...base };
  const obj = raw as Record<string, unknown>;
  // Retired `classic95` migrates to `retro95` with non-glowing lamps unless the user explicitly chose a glow mode.
  const wasClassic95 = obj.design === 'classic95';
  const rawDesign = wasClassic95 ? 'retro95' : obj.design;
  const rawGlow = wasClassic95 && (obj.ledGlow === undefined || obj.ledGlow === 'auto') ? 'off' : obj.ledGlow;
  return {
    design: isOneOf(rawDesign, DESIGN_IDS) ? rawDesign : base.design,
    led: isOneOf(obj.led, LED_STYLES) ? obj.led : base.led,
    ledGlow: isOneOf(rawGlow, LED_GLOW_STYLES) ? rawGlow : base.ledGlow,
    focus: isOneOf(obj.focus, FOCUS_STYLES) ? obj.focus : base.focus,
    cap: isOneOf(obj.cap, CAP_STYLES) ? obj.cap : base.cap,
    finish: isOneOf(obj.finish, FINISH_STYLES) ? obj.finish : base.finish,
    fps: isOneOf(obj.fps, FPS_STYLES) ? obj.fps : base.fps,
    backlight: isOneOf(obj.backlight, BACKLIGHT_STYLES) ? obj.backlight : base.backlight,
    ...(isOneOf(obj.stripe, STRIPE_STYLES) && obj.stripe !== STRIPE_DEFAULT ? { stripe: obj.stripe } : {}),
  };
}

export function sameLook(a: LookSettings, b: LookSettings): boolean {
  return a.design === b.design && a.led === b.led && a.ledGlow === b.ledGlow && a.focus === b.focus && a.cap === b.cap && a.finish === b.finish && a.fps === b.fps && a.backlight === b.backlight && stripeOf(a) === stripeOf(b);
}

export interface ResolvedLook {
  design: DesignId;
  philosophy: DesignPhilosophy;
  frame: Frame;
  led: Exclude<LedStyle, 'auto'>;
  ledGlow: Exclude<LedGlowStyle, 'auto'>;
  focus: Exclude<FocusStyle, 'auto'>;
  cap: Exclude<CapStyle, 'auto'>;
  finish: Exclude<FinishStyle, 'auto'>;
  finishCustom: boolean;
  fps: FpsStyle;
  backlight: BacklightStyle;
}

/** Resolve Auto anatomy choices and effective CSS frame for a `(palette, look)` pair. */
export function resolveLook(palette: Palette, look: LookSettings): ResolvedLook {
  const meta = designMeta(look.design);
  const led = look.led === 'auto' ? meta.defaults.led : look.led;
  const ledGlow = look.ledGlow === 'auto' ? meta.defaults.ledGlow : look.ledGlow;
  const focus = look.focus === 'auto' ? meta.defaults.focus : look.focus;
  const cap = look.cap === 'auto' ? meta.defaults.cap : look.cap;
  const finish = look.finish === 'auto' ? meta.defaults.finish : look.finish;
  const finishCustom = look.finish !== 'auto';
  let frame: Frame;
  if (look.design === 'baseline' && look.finish === 'auto') frame = palette.frame;
  else if (finish === 'bevel') frame = 'bevel';
  else frame = 'editor';
  const backlight: BacklightStyle = palette.dark ? look.backlight : 'off';
  return { design: look.design, philosophy: meta.philosophy, frame, led, ledGlow, focus, cap, finish, finishCustom, fps: look.fps, backlight };
}

export interface LookElementState {
  theme: ThemeElementState;
  resolved: ResolvedLook;
}

function writeLookDataset(target: HTMLElement, resolved: ResolvedLook): void {
  if (target.dataset.design !== resolved.design) target.dataset.design = resolved.design;
  if (target.dataset.philosophy !== resolved.philosophy) target.dataset.philosophy = resolved.philosophy;
  if (target.dataset.led !== resolved.led) target.dataset.led = resolved.led;
  if (target.dataset.ledGlow !== resolved.ledGlow) target.dataset.ledGlow = resolved.ledGlow;
  if (target.dataset.focus !== resolved.focus) target.dataset.focus = resolved.focus;
  if (target.dataset.cap !== resolved.cap) target.dataset.cap = resolved.cap;
  if (target.dataset.finish !== resolved.finish) target.dataset.finish = resolved.finish;
  const fc = resolved.finishCustom ? '1' : '0';
  if (target.dataset.finishCustom !== fc) target.dataset.finishCustom = fc;
  if (target.dataset.fps !== resolved.fps) target.dataset.fps = resolved.fps;
  if (target.dataset.backlight !== resolved.backlight) target.dataset.backlight = resolved.backlight;
}

/**
 * Apply a theme + orthogonal design + component anatomy to a specific target element (e.g. an isolated Design Studio preview
 * root) without mutating `document.documentElement`, `<meta name="theme-color">`, or `localStorage`.
 */
export function applyLookToElement(
  target: HTMLElement,
  themeName: string,
  look: LookSettings,
  prev?: LookElementState,
  material: SurfaceMaterial = 'solid',
): { palette: Palette; resolved: ResolvedLook; chrome: ResolvedChrome; state: LookElementState } {
  const palette = paletteOf(resolveThemeId(themeName));
  const resolved = resolveLook(palette, look);
  const themeState = applyThemeToElement(target, themeName, resolved.frame, prev?.theme, resolved, material);
  writeLookDataset(target, resolved);
  const chrome = themeState.chrome ?? resolveChrome(themeState.palette, resolved, material);
  return { palette: themeState.palette, resolved, chrome, state: { theme: themeState, resolved } };
}

/** Apply both the colour theme and the orthogonal design + component anatomy attributes to `document.documentElement`. */
export function applyLook(
  themeName: string,
  look: LookSettings,
  persist = true,
  material: SurfaceMaterial = 'solid',
): { palette: Palette; resolved: ResolvedLook; chrome: ResolvedChrome } {
  const palette = paletteOf(resolveThemeId(themeName));
  const resolved = resolveLook(palette, look);
  applyTheme(themeName, persist, resolved.frame, resolved, material);
  writeLookDataset(document.documentElement, resolved);
  return { palette, resolved, chrome: resolveChrome(palette, resolved, material) };
}

export interface LookSnapshot {
  theme: string;
  themePicked: boolean;
  look: LookSettings;
}

/**
 * Pure draft/hover-preview controller for the in-app Design Studio:
 * - `committed` is what was active when the studio opened (restored cleanly on Cancel/Esc).
 * - `staged` is what the user has clicked/selected inside the studio (persisted only on Apply).
 * - `hover` is a transient pointer/keyboard preview from an open dropdown or option pill (cleared on leave).
 */
export class LookSession {
  readonly committed: LookSnapshot;
  #staged: LookSnapshot;
  #hover: Partial<{ theme: string; look: Partial<LookSettings> }> | null = null;

  constructor(initial: LookSnapshot) {
    const clone = (s: LookSnapshot): LookSnapshot => ({ theme: s.theme, themePicked: s.themePicked, look: { ...s.look } });
    this.committed = clone(initial);
    this.#staged = clone(initial);
  }

  get staged(): LookSnapshot { return { theme: this.#staged.theme, themePicked: this.#staged.themePicked, look: { ...this.#staged.look } }; }

  /** What should currently be rendered on screen: `staged` overlaid with any active hover preview. */
  active(): LookSnapshot {
    if (!this.#hover) return this.staged;
    return {
      theme: this.#hover.theme ?? this.#staged.theme,
      themePicked: this.#hover.theme !== undefined ? true : this.#staged.themePicked,
      look: { ...this.#staged.look, ...(this.#hover.look ?? {}) },
    };
  }

  /** Whether staged differs from the committed snapshot. */
  dirty(): boolean {
    return this.#staged.theme !== this.committed.theme
      || this.#staged.themePicked !== this.committed.themePicked
      || !sameLook(this.#staged.look, this.committed.look);
  }

  previewTheme(theme: string | null): LookSnapshot {
    if (theme === null) {
      if (this.#hover) { delete this.#hover.theme; if (!this.#hover.look) this.#hover = null; }
    } else {
      this.#hover = { ...(this.#hover ?? {}), theme };
    }
    return this.active();
  }

  previewLook(partial: Partial<LookSettings> | null): LookSnapshot {
    if (partial === null) {
      if (this.#hover) { delete this.#hover.look; if (this.#hover.theme === undefined) this.#hover = null; }
    } else {
      this.#hover = { ...(this.#hover ?? {}), look: partial };
    }
    return this.active();
  }

  clearPreview(): LookSnapshot { this.#hover = null; return this.active(); }

  stageTheme(theme: string, picked: boolean): LookSnapshot {
    this.#hover = null;
    this.#staged = { ...this.#staged, theme, themePicked: picked };
    return this.active();
  }

  stageLook(partial: Partial<LookSettings>): LookSnapshot {
    this.#hover = null;
    this.#staged = { ...this.#staged, look: readLook({ ...this.#staged.look, ...partial }) };
    return this.active();
  }

  reset(defaultTheme: string): LookSnapshot {
    this.#hover = null;
    // RTB: Design Studio Reset restores the RTB legacy look, matching profiles without a saved look.
    this.#staged = { theme: defaultTheme, themePicked: false, look: { ...RTB_LEGACY_LOOK } };
    return this.active();
  }

  cancel(): LookSnapshot {
    this.#hover = null;
    return { theme: this.committed.theme, themePicked: this.committed.themePicked, look: { ...this.committed.look } };
  }
}
