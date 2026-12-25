import { el } from './dom.ts';
import { t, tc } from './i18n.ts';
import { compactBar, isCoarse, isPhone, onLayoutMode } from './device.ts';
import { makeDraggable } from './drag.ts';
import { closeMenus, openMenu, type MenuItem } from './menu.ts';
import { attachTipRoot } from './tip.ts';
import { closePanel } from './ui.ts';
import { toast } from './toast.ts';
import { loadCustomThemes, putTheme, registerCustomThemes, storeCustomThemes } from './custom-themes.ts';
import { autoTheme, prefersDark, themeChange, type Store } from './store.ts';
import { PALETTES, isThemeId, paletteOf, resolveThemeId, themeKey } from './theme.ts';
import { resolveChrome, type SurfaceMaterial } from './chrome-profile.ts';
import {
  GLASS_DEFAULTS, SURFACE_GLASSES, lightOf, readGlass, tuned,
  type GlassSettings, type SurfaceGlass,
} from './glass/surface.ts';
import { recommendedThemes, themeMenuGroups } from './theme-pairings.ts';
import { createLookPreview, type PreviewMode } from './look-preview.ts';
import type { StudioPart, StudioPartTell, StudioView } from './look-view.ts';
import type { MiniLive } from './look-scene.ts';
import { HAND_DEFAULTS, HAND_STYLES, readHand, sameHand, type HandSettings, type HandStyle } from './glass/hand.ts';
import { createStudioGlass } from './studio-glass.ts';
import {
  BACKLIGHT_STYLES, CAP_STYLES, FINISH_STYLES, FOCUS_STYLES, FPS_STYLES, LED_GLOW_STYLES, LED_STYLES, PHILOSOPHIES,
  LookSession, STRIPE_DEFAULT, applyLookToElement, designMeta, designsInPhilosophy, philosophyMeta, resolveLook, stripeOf, wholeLook,
  type BacklightStyle, type CapStyle, type DesignId, type DesignPhilosophy, type FinishStyle,
  type FocusStyle, type FpsStyle, type LedGlowStyle, type LedStyle, type LookSettings, type LookSnapshot,
} from './look.ts';

export interface LookStudioCallbacks {
  /** Optional callback for callers observing transient previews (Design Studio previews locally in its isolated miniature until Apply). */
  onPreview?: (snapshot: LookSnapshot | null) => void;
  /** The page's chart and figures for the miniature (look-live.ts): asked every couple of seconds while the studio is open; without it, sample data. */
  miniature?: () => MiniLive | null;
  /** Open the existing custom theme colour editor panel. */
  onEditCustomTheme(): void;
  /** Open the live in-place desktop top-bar customizer (`BarEditor`) after closing the studio. */
  onCustomizeBar?: () => void;
  /** Called after Apply commits to the store so the toolbar and status bar can refit cleanly. */
  onApplied(): void;
  /** The part of the Studio that belongs to the other view of the page, while that one shows (look-view.ts). */
  view?: StudioView | null;
  /** What this page has to choose of that others have not (look-view.ts). */
  part?: (tell: StudioPartTell) => StudioPart | null;
}

const EDIT_THEMES_ACTION = 'edit-themes';
const STUDIO_NARROW_MAX = 980;
const STUDIO_LANDSCAPE_MAX_H = 520;

/** Shared `:host` custom-property severance reset applied to both the outer Studio ShadowRoot and the nested miniature ShadowRoot. */
const PREVIEW_TOKEN_RESET_CSS = `
:host {
  --bv-raised: initial;
  --bv-pressed: initial;
  --bv-sunken: initial;
  --bv-window: initial;
  --bv-default: initial;
  --bv-etched: initial;
  --bv-field: initial;
  --bv-select: initial;
  --bv-tab: initial;
  --bv-tab-right: initial;
  --bv-dither: initial;
  --bv-dither-dark: initial;
  --bv-dither-pressed: initial;
  --bv-pressed-well: initial;
  --bv-latch: initial;
  --bv-check: initial;
  --bv-check-grey: initial;
  --bv-check-white: initial;
  --bv-down: initial;
  --bv-down-off: initial;
  --bv-grip: initial;
  --bv-gripper: initial;
  --bv-bullet: initial;
  --bv-bullet-white: initial;
  --bv-bar-bg: initial;
  --bv-led-on: initial;
  --bv-led-run: initial;
  --bv-led-err: initial;
  --bv-led-lock: initial;
  --bv-thumb-grip: initial;
  --bv-shadow: initial;
  --bv-list-border: initial;
  --bv-c-raised: initial;
  --bv-c-pressed: initial;
  --bv-c-sunken: initial;
  --bv-c-window: initial;
  --bv-tip: initial;
  --bv-tip-text: initial;
  --bv-tip-muted: initial;
  --bv-tip-border: initial;
  --bv-tip-rule: initial;
  --bv-hc-bg: initial;
  --bv-hc-text: initial;
  --bv-hc-muted: initial;
  --bv-hc-border: initial;
  --bv-hc-rule: initial;
  --md-dp1: initial;
  --md-dp2: initial;
  --md-dp4: initial;
  --md-dp8: initial;
  --md-tint: initial;
  --neu-bg: initial;
  --neu-hi: initial;
  --neu-lo: initial;
  --neu-edge: initial;
  --neu-out: initial;
  --neu-in: initial;
  --neu-float: initial;
  --gl-blur: initial;
  --gl-surface: initial;
  --gl-surface-hi: initial;
  --gl-border: initial;
  --gl-rim: initial;
  --gl-shadow: initial;
  --bl-core: initial;
  --bl-bloom: initial;
  --bl-scatter: initial;
  --bl-shadow-idle: initial;
  --bl-shadow-hi: initial;
  --bl-shadow-on: initial;
  --fb-ink: initial;
  --fb-in: initial;
}
`;

/** Outer Design Studio modal host positioning rules (never passed to the nested miniature, which uses its own local containing block). */
const STUDIO_MODAL_HOST_CSS = `
:host {
  position: fixed;
  inset: 0;
  z-index: 94;
  display: block;
  pointer-events: none;
  contain: layout style;
}
ls-scope.ls-scope {
  position: fixed;
  inset: 0;
  display: block;
  width: 100%;
  height: 100%;
  overflow: visible;
  background: transparent;
  color: var(--text);
  margin: 0;
  pointer-events: none;
}
ls-scope.ls-scope > .look-studio-backdrop,
ls-scope.ls-scope > .look-studio {
  pointer-events: auto;
}
`;

/**
 * Rewrite document-root CSS selectors (`:root`, `html`, `body`) to target the isolated Shadow DOM specimen scope
 * (`<ls-scope class="ls-scope">`), preserving exact selector specificity (`:root` -> `.ls-scope` (0,1,0); `html`/`body` -> `ls-scope` (0,0,1))
 * while leaving quoted/unquoted attribute values and hyphenated class names (`.panel-body`, `.ls-body`) untouched.
 */
export function rewritePreviewSelector(selector: string): string {
  return selector.replace(
    /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|:root(?![\w-])|(?<![.#:\w-=])(?:html|body)(?![\w-])/g,
    match => (match[0] === '"' || match[0] === "'" ? match : match === ':root' ? '.ls-scope' : 'ls-scope'),
  );
}

function rewriteCssRules(rules: CSSRuleList): string {
  let out = '';
  for (let i = 0; i < rules.length; i++) {
    const rule = rules[i]!;
    if (typeof CSSStyleRule !== 'undefined' && rule instanceof CSSStyleRule) {
      const nested = 'cssRules' in rule && (rule as CSSGroupingRule).cssRules?.length
        ? `\n${rewriteCssRules((rule as CSSGroupingRule).cssRules)}`
        : '';
      out += `${rewritePreviewSelector(rule.selectorText)}{${rule.style.cssText}${nested}}\n`;
    } else if (typeof CSSMediaRule !== 'undefined' && rule instanceof CSSMediaRule) {
      out += `@media ${rule.conditionText}{\n${rewriteCssRules(rule.cssRules)}}\n`;
    } else if (typeof CSSSupportsRule !== 'undefined' && rule instanceof CSSSupportsRule) {
      out += `@supports ${rule.conditionText}{\n${rewriteCssRules(rule.cssRules)}}\n`;
    } else if (typeof CSSKeyframesRule !== 'undefined' && rule instanceof CSSKeyframesRule) {
      out += `${rule.cssText}\n`;
    } else if ('cssRules' in rule && (rule as CSSGroupingRule).cssRules) {
      const cssText = rule.cssText;
      const brace = cssText.indexOf('{');
      if (brace >= 0) out += `${cssText.slice(0, brace)}{\n${rewriteCssRules((rule as CSSGroupingRule).cssRules)}}\n`;
      else out += `${cssText}\n`;
    } else {
      out += `${rule.cssText}\n`;
    }
  }
  return out;
}

interface PreviewCssBundle {
  sig: string;
  css: string;
  appSheets: CSSStyleSheet[] | null;
  modalSheets: CSSStyleSheet[] | null;
}

let cachedPreviewCss: PreviewCssBundle | null = null;

function hashText(text: string): string {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `${text.length}:${(h >>> 0).toString(36)}`;
}

function collectPreviewCss(doc: Document): { sig: string; css: string } | null {
  if (!doc.styleSheets) return null;
  const sources: CSSStyleSheet[] = [];
  const parts: string[] = [];
  for (let i = 0; i < doc.styleSheets.length; i++) {
    const sheet = doc.styleSheets[i]!;
    try {
      const len = sheet.cssRules.length;
      sources.push(sheet);
      if (sheet.href) {
        parts.push(`${sheet.href}:${len}`);
      } else {
        const text = (sheet.ownerNode as { textContent?: string | null } | null)?.textContent ?? '';
        parts.push(`inline:${len}:${hashText(text)}`);
      }
    } catch { /* ignore cross-origin stylesheets */ }
  }
  if (sources.length === 0) return null;
  const sig = parts.join('|');
  if (cachedPreviewCss && cachedPreviewCss.sig === sig) return { sig, css: cachedPreviewCss.css };
  let css = '';
  for (const sheet of sources) {
    try { css += rewriteCssRules(sheet.cssRules); } catch { /* ignore inaccessible sheet */ }
  }
  if (!css.trim()) return null;
  cachedPreviewCss = { sig, css, appSheets: null, modalSheets: null };
  return { sig, css };
}

function previewStyleSheets(doc: Document): { appSheets: CSSStyleSheet[] | null; modalSheets: CSSStyleSheet[] | null; css: string } | null {
  const collected = collectPreviewCss(doc);
  if (!collected) return null;
  if (typeof CSSStyleSheet === 'function' && typeof CSSStyleSheet.prototype.replaceSync === 'function' && 'adoptedStyleSheets' in doc) {
    if (cachedPreviewCss && cachedPreviewCss.sig === collected.sig && cachedPreviewCss.appSheets && cachedPreviewCss.modalSheets) {
      return { appSheets: cachedPreviewCss.appSheets, modalSheets: cachedPreviewCss.modalSheets, css: collected.css };
    }
    const appSheet = new CSSStyleSheet();
    appSheet.replaceSync(collected.css);
    const tokenResetSheet = new CSSStyleSheet();
    tokenResetSheet.replaceSync(PREVIEW_TOKEN_RESET_CSS);
    const modalHostSheet = new CSSStyleSheet();
    modalHostSheet.replaceSync(STUDIO_MODAL_HOST_CSS);
    const appSheets = [appSheet];
    const modalSheets = [appSheet, tokenResetSheet, modalHostSheet];
    cachedPreviewCss = { sig: collected.sig, css: collected.css, appSheets, modalSheets };
    return { appSheets, modalSheets, css: collected.css };
  }
  return { appSheets: null, modalSheets: null, css: collected.css };
}

let activeStudio: { close(commit?: boolean): void } | null = null;
export const isLookStudioOpen = (): boolean => activeStudio !== null;
export const closeLookStudio = (): void => activeStudio?.close(false);

const LED_LABEL: Readonly<Record<LedStyle, () => string>> = {
  auto: () => t('Auto'),
  jewel: () => t('Jewel'),
  pill: () => t('Pill'),
  square: () => t('Square'),
  signal: () => t('Signal'),
  badge: () => t('Badge'),
};
const LED_GLOW_LABEL: Readonly<Record<LedGlowStyle, () => string>> = {
  auto: () => t('Auto'),
  on: () => t('On'),
  off: () => t('Off'),
};
const FOCUS_LABEL: Readonly<Record<FocusStyle, () => string>> = {
  auto: () => t('Auto'),
  ring: () => t('Ring'),
  dashed: () => t('Dashed'),
  brackets: () => t('Brackets'),
};
const CAP_LABEL: Readonly<Record<CapStyle, () => string>> = {
  auto: () => t('Auto'),
  sliders: () => t('Sliders'),
  gear: () => t('Gear'),
};
const FINISH_LABEL: Readonly<Record<FinishStyle, () => string>> = {
  auto: () => t('Auto'),
  flat: () => t('Flat'),
  machined: () => t('Machined'),
  bevel: () => t('Bevel'),
};
const FPS_LABEL: Readonly<Record<FpsStyle, () => string>> = {
  stream: () => t('Live stream'),
  scope: () => t('Scope'),
  segment: () => t('7-segment'),
};
const BACKLIGHT_LABEL: Readonly<Record<BacklightStyle, () => string>> = {
  off: () => t('Off'),
  amber: () => t('Amber'),
  green: () => t('Green'),
  cyan: () => t('Cyan'),
  theme: () => t('Theme'),
};

const GLASS_LABEL: Readonly<Record<SurfaceGlass, () => string>> = {
  clear: () => tc('Clear', 'pop-up glass'),
  satin: () => t('Satin'),
  frosted: () => t('Frosted'),
  smoked: () => t('Smoked'),
  fluted: () => t('Fluted'),
};
const GLASS_NOTE: Readonly<Record<SurfaceGlass, () => string>> = {
  clear: () => t('Sharp ripples across the whole panel.'),
  satin: () => t('Matte inside, light on the border.'),
  frosted: () => t('Soft light with the blurred chart showing through.'),
  smoked: () => t('Darker glass, quietest inside, crisp rim.'),
  fluted: () => t('Vertical ribs bend the blurred chart sideways.'),
};
const HAND_LABEL: Readonly<Record<HandStyle, () => string>> = { rings: () => t('Rings'), wake: () => t('Fine line'), off: () => t('Off') };
/** `view`: the other view's own tab, the first where there is one. */
type StudioTab = 'view' | 'style' | 'glass' | 'customize';
const STUDIO_TABS: readonly StudioTab[] = ['style', 'glass', 'customize'];
/** The least height (px) the Studio takes under another view's bar; with less it covers the bar, and its picture of the view has to do. */
const UNDER_BAR_MIN_H = 520;

type GlassSliderKey = 'rim' | 'calm' | 'frost' | 'split';
const GLASS_SLIDERS: readonly {
  readonly key: GlassSliderKey;
  readonly label: () => string;
  readonly tip: () => string;
}[] = [
  { key: 'rim', label: () => t('Border light'), tip: () => t('Brightness of order and wave light on the border. 0% turns it off.') },
  { key: 'calm', label: () => t('Inner calm'), tip: () => t('Dims light behind text. 0% is full light, 100% border only.') },
  { key: 'frost', label: () => t('Frost'), tip: () => t('How much of the blurred chart shows through. 0% shows only the tint.') },
  { key: 'split', label: () => t('Colour split'), tip: () => t('How far colours split along the border. 0% stays one colour.') },
];

const sameGlass = (a: GlassSettings, b: GlassSettings): boolean =>
  a.kind === b.kind && a.rim === b.rim && a.calm === b.calm && a.frost === b.frost && a.split === b.split;

const hasGlassOverrides = (g: GlassSettings): boolean =>
  g.rim !== null || g.calm !== null || g.frost !== null || g.split !== null;

const glassKey = (g: GlassSettings): string =>
  `${g.kind}:${g.rim ?? ''}:${g.calm ?? ''}:${g.frost ?? ''}:${g.split ?? ''}`;

/**
 * CSS custom properties for one Pop-up glass swatch tile, derived directly from `lightOf`
 * so the five tiles mirror the real optical model in pure CSS without five extra canvases.
 */
export function glassSwatchVars(kind: SurfaceGlass, dark: boolean): Readonly<Record<string, string>> {
  const L = lightOf('panel', { kind, rim: null, calm: null, frost: null, split: null }, dark, 0);
  const maxCap = dark ? 0.17 : 0.14;
  return {
    '--gs-rim': Math.min(1, L.rimGain / 1.45).toFixed(3),
    '--gs-cap': Math.min(1, maxCap > 0 ? L.cap / maxCap : 0).toFixed(3),
    '--gs-ring': L.insideRing.toFixed(0),
    '--gs-split': Math.min(1, L.rimSplit / 0.05).toFixed(3),
    '--gs-frost': Math.min(1, L.frost / 0.75).toFixed(3),
    '--gs-smoke': L.tintSmoke.toFixed(3),
    '--gs-rib-w': `${L.ribWidth > 0 ? Math.max(4, Math.round(L.ribWidth * 0.65)) : 0}px`,
    '--gs-rib-a': L.ribWidth > 0 ? Math.min(1, L.ribShade / 0.042).toFixed(3) : '0',
  };
}

// RTB: both upstream's live stream and RTB's segmented FPS are default states; only Scope is an override.
const fpsIsOverride = (fps: FpsStyle): boolean => fps !== 'stream' && fps !== 'segment';

const hasAnatomyOverrides = (look: LookSettings): boolean =>
  look.led !== 'auto'
  || look.ledGlow !== 'auto'
  || look.focus !== 'auto'
  || look.cap !== 'auto'
  || look.finish !== 'auto'
  || fpsIsOverride(look.fps)
  || look.backlight !== 'off';

const setText = (node: HTMLElement, text: string): void => {
  if (node.textContent !== text) node.textContent = text;
};
const setData = (node: HTMLElement, key: string, value: string): void => {
  if (node.dataset[key] !== value) node.dataset[key] = value;
};
const setAria = (node: HTMLElement, attr: string, value: string): void => {
  if (node.getAttribute(attr) !== value) node.setAttribute(attr, value);
};
const setClass = (node: HTMLElement, cls: string, on: boolean): void => {
  if (node.classList.contains(cls) !== on) node.classList.toggle(cls, on);
};

/**
 * Centered interactive two-column Design Studio modal integrated directly into LiquidityMapperFast.
 * The outer Studio ShadowRoot stays pinned in the committed appearance the user opened with (zero control jitter);
 * only the nested LiquidityMapperFast miniature (`createLookPreview`) updates during hover, staging, and A/B compare.
 */
export function openLookStudio(anchor: HTMLElement, store: Store, cb: LookStudioCallbacks): void {
  if (activeStudio) { activeStudio.close(false); return; }
  closePanel();
  closeMenus();

  const initial: LookSnapshot = {
    theme: store.state.theme,
    themePicked: store.state.themePicked,
    look: { ...store.state.look },
  };
  const initialMaterial: SurfaceMaterial = store.state.material;
  let stagedMaterial: SurfaceMaterial = initialMaterial;
  let hoverMaterial: SurfaceMaterial | null = null;
  const activeMaterial = (): SurfaceMaterial => hoverMaterial ?? stagedMaterial;
  const initialGlass: GlassSettings = readGlass(store.state.glass);
  let stagedGlass: GlassSettings = { ...initialGlass };
  let hoverGlass: GlassSettings | null = null;
  const activeGlass = (): GlassSettings => hoverGlass ?? stagedGlass;
  const initialHand: HandSettings = readHand(store.state.hand);
  let stagedHand: HandSettings = { ...initialHand };
  let hoverHand: HandSettings | null = null;
  const session = new LookSession(initial);
  /** The other view that shows on the page, with its own tab, its own picture and what it keeps itself. */
  const other = cb.view ?? null;
  const tabs: readonly StudioTab[] = other ? ['view', ...STUDIO_TABS] : STUDIO_TABS;
  const lookDirty = (): boolean => session.dirty() || stagedMaterial !== initialMaterial || !sameGlass(stagedGlass, initialGlass) || !sameHand(stagedHand, initialHand);
  const isDirty = (): boolean => lookDirty() || (other?.dirty() ?? false);
  let closed = false;
  let openDrop: { close(): void } | null = null;
  let suppressBackdropClick = false;
  let previewMode: PreviewMode = other ? 'view' : 'app';
  let comparing = false;
  let holdPointerId: number | null = null;
  let holdKeyboard = false;
  let holdTouchTap = false;
  let suppressNextCompareClick = false;
  let activeTab: StudioTab = other ? 'view' : 'style';
  const tabScroll: Record<StudioTab, number> = { view: 0, style: 0, glass: 0, customize: 0 };
  /** How far down the window the other view's bar reached when the Studio was placed (px), and the same while the Studio stands under it (0: it does not). */
  let barEnd = 0;
  let clearTop = 0;
  /** And how high the page's bottom bar is, while that stays in sight. */
  let clearFoot = 0;
  let focusHovered = false;
  let focusFocused = false;
  let focusSticky = false;
  let otherAnatHovered = false;
  let otherAnatFocused = false;

  const isNarrow = (): boolean => compactBar() || window.innerWidth <= STUDIO_NARROW_MAX;
  const isShortLandscape = (): boolean => isNarrow() && window.innerWidth > window.innerHeight && window.innerHeight <= STUDIO_LANDSCAPE_MAX_H;
  const useTouchCompare = (): boolean => isCoarse();

  const swatchFor = (themeId: string): readonly [string, string, string, string] => {
    const p = paletteOf(themeId);
    const resolved = resolveLook(p, session.staged.look);
    const ch = resolveChrome(p, resolved, stagedMaterial);
    return [p.bg, ch.face, ch.bar, p.bid];
  };

  // ---- Modal Header ----
  const backdrop = el('div', { class: 'look-studio-backdrop' });
  const closeBtn = el('button', { type: 'button', class: 'panel-x', ariaLabel: t('Close'), tip: t('Close (Esc)') });
  const dirtyPip = el('span', { class: 'ls-dirty-pip', ariaHidden: 'true' });
  const titleBadge = el('span', { class: 'ls-sub', textContent: t('Design Studio') });
  const head = el('div', { class: 'panel-head' }, el('h3', { textContent: t('Appearance') }), dirtyPip, titleBadge, closeBtn);

  // ---- Stage Caption State (inline descriptions — zero floating tooltips over hover controls) ----
  const captionState = el('span', { class: 'ls-caption-state', textContent: t('Original') });
  captionState.dataset.comparing = '0';
  const captionName = el('strong', { class: 'ls-caption-name' });
  const designDesc = el('div', { class: 'ls-design-desc' });
  let hoverDesc: string | null = null;
  let lastDesignDesc = '';
  const syncDesignDesc = (): void => {
    setText(designDesc, hoverDesc ?? lastDesignDesc);
  };
  const clearHoverDesc = (): void => {
    if (hoverDesc !== null) { hoverDesc = null; syncDesignDesc(); }
  };

  // ---- Left Inspector (336px, fixed height, scrollable with stable gutter, Style | Glass | Customize tabs) ----
  const styleTabBtn = el('button', { type: 'button', class: other ? 'ls-tab' : 'ls-tab on', role: 'tab', textContent: t('Style') });
  styleTabBtn.dataset.tab = 'style';
  styleTabBtn.setAttribute('aria-selected', other ? 'false' : 'true');

  const viewTabBtn = el('button', { type: 'button', class: 'ls-tab on', role: 'tab' },
    el('span', { class: 'ls-tab-label', textContent: other?.word ?? '' }),
    el('span', { class: 'ls-tab-dot', ariaHidden: 'true' }),
  );
  viewTabBtn.dataset.tab = 'view';
  viewTabBtn.dataset.modified = '0';
  viewTabBtn.setAttribute('aria-selected', 'true');

  // Always there, whatever Waves is: the five Pop-up glasses were once at the foot of Style and only while Waves was on, and nobody found them.
  const glassTabBtn = el('button', { type: 'button', class: 'ls-tab', role: 'tab' },
    el('span', { class: 'ls-tab-label', textContent: t('Glass') }),
    el('span', { class: 'ls-tab-dot', ariaHidden: 'true' }),
  );
  glassTabBtn.dataset.tab = 'glass';
  glassTabBtn.dataset.modified = '0';
  glassTabBtn.setAttribute('aria-selected', 'false');

  const customizeTabDot = el('span', { class: 'ls-tab-dot', ariaHidden: 'true' });
  const customizeTabBtn = el('button', { type: 'button', class: 'ls-tab', role: 'tab' },
    el('span', { class: 'ls-tab-label', textContent: t('Customize') }),
    customizeTabDot,
  );
  customizeTabBtn.dataset.tab = 'customize';
  customizeTabBtn.dataset.modified = '0';
  customizeTabBtn.setAttribute('aria-selected', 'false');

  const tabBar = el('div', { class: 'ls-tabs', role: 'tablist', ariaLabel: t('Design Studio') }, ...(other ? [viewTabBtn] : []), styleTabBtn, glassTabBtn, customizeTabBtn);
  tabBar.dataset.count = String(tabs.length);
  const tabBtnOf: Readonly<Record<StudioTab, HTMLButtonElement>> = { view: viewTabBtn, style: styleTabBtn, glass: glassTabBtn, customize: customizeTabBtn };

  // ---- Style Tab: 1) 5 Canonical Philosophies × 14 Design Chips (2-column equal-width grid) ----
  const designPills = new Map<DesignId, HTMLButtonElement>();
  const philRows = new Map<DesignPhilosophy, HTMLElement>();
  const designStrip = el('div', { class: 'ls-design-strip ls-phil-bank', role: 'group', ariaLabel: t('Design') });
  designStrip.onpointerleave = () => {
    clearHoverDesc();
    applySnapshot(session.previewLook(null));
  };
  for (const phil of PHILOSOPHIES) {
    const items = designsInPhilosophy(phil.id);
    const keys = el('div', { class: 'ls-phil-keys' });
    keys.dataset.count = String(items.length);
    for (const d of items) {
      const b = el('button', { type: 'button', class: 'ls-pill' },
        el('span', { class: 'ls-pill-label', textContent: d.label() }),
      );
      b.dataset.preset = d.id;
      b.onpointerenter = e => {
        if (e.pointerType === 'touch') return;
        clearHoverDesc();
        applySnapshot(session.previewLook({ design: d.id }));
      };
      b.onfocus = () => { clearHoverDesc(); applySnapshot(session.previewLook({ design: d.id })); };
      b.onblur = e => { if (!designStrip.contains(e.relatedTarget as Node | null)) applySnapshot(session.previewLook(null)); };
      b.onclick = () => {
        clearHoverDesc();
        if (comparing && useTouchCompare()) comparing = false;
        applySnapshot(session.stageLook({ design: d.id }), true);
      };
      designPills.set(d.id, b);
      keys.append(b);
    }
    const philLabel = el('span', { class: 'ls-phil-name', textContent: phil.label() });
    philLabel.onpointerenter = e => { if (e.pointerType === 'touch') return; hoverDesc = `${phil.label()} — ${phil.cue()}`; syncDesignDesc(); };
    philLabel.onpointerleave = () => { clearHoverDesc(); };
    const row = el('div', { class: 'ls-phil-row' }, philLabel, keys);
    row.dataset.philosophy = phil.id;
    philRows.set(phil.id, row);
    designStrip.append(row);
  }
  const designSection = el('section', { class: 'ls-sec ls-design-section' }, designStrip);

  // ---- Style Tab: 2) Best for {design} Curated 2x2 Theme Grid (3 recommended + More themes) ----
  const themeSecHeading = el('span', { class: 'ls-sec-k' });
  const currentThemeDots = [el('i'), el('i'), el('i'), el('i')] as const;
  const currentThemeName = el('span', { class: 'ls-theme-badge-label' });
  const currentThemeBadge = el('span', { class: 'ls-theme-badge' },
    el('span', { class: 'swatch ls-mini-swatch', ariaHidden: 'true' }, ...currentThemeDots),
    currentThemeName,
  );
  currentThemeBadge.dataset.outside = '0';

  interface RecThemeSlot {
    btn: HTMLButtonElement;
    dots: readonly [HTMLElement, HTMLElement, HTMLElement, HTMLElement];
    label: HTMLElement;
    themeId: string;
  }
  const themeGrid = el('div', { class: 'ls-theme-grid', role: 'group', ariaLabel: t('Theme') });
  themeGrid.onpointerleave = () => {
    applySnapshot(session.previewTheme(null));
  };
  const recSlots: RecThemeSlot[] = [];
  for (let i = 0; i < 3; i++) {
    const dots = [el('i'), el('i'), el('i'), el('i')] as const;
    const label = el('span', { class: 'ls-theme-chip-label' });
    const btn = el('button', { type: 'button', class: 'ls-theme-chip' },
      el('span', { class: 'swatch', ariaHidden: 'true' }, ...dots),
      label,
    );
    btn.dataset.themeRec = String(i);
    const slot: RecThemeSlot = { btn, dots, label, themeId: '' };
    btn.onpointerenter = e => {
      if (e.pointerType === 'touch' || !slot.themeId) return;
      clearHoverDesc();
      applySnapshot(session.previewTheme(slot.themeId));
    };
    btn.onfocus = () => { if (!slot.themeId) return; clearHoverDesc(); applySnapshot(session.previewTheme(slot.themeId)); };
    btn.onblur = e => { if (!themeGrid.contains(e.relatedTarget as Node | null)) applySnapshot(session.previewTheme(null)); };
    btn.onclick = () => {
      if (!slot.themeId) return;
      clearHoverDesc();
      if (comparing && useTouchCompare()) comparing = false;
      applySnapshot(session.stageTheme(slot.themeId, true), true);
    };
    recSlots.push(slot);
    themeGrid.append(btn);
  }
  const moreThemesBtn = el('button', { type: 'button', class: 'ls-theme-more theme-btn', ariaHasPopup: 'listbox' },
    el('span', { class: 'ls-theme-more-label', textContent: t('More themes') }),
  );
  themeGrid.append(moreThemesBtn);

  const themeSection = el('section', { class: 'ls-sec ls-theme-section' },
    el('div', { class: 'ls-sec-head' }, themeSecHeading, currentThemeBadge),
    themeGrid,
  );

  // ---- Glass Tab: Waves (Solid | Glass), the five Pop-up glasses, and their four sliders ----
  const wavesTip = t('Waves: the bars and panels around the chart turn to glass; large orders and large flow changes light it and send waves across the screen');
  const wavesSolidBtn = el('button', { type: 'button', textContent: t('Solid') });
  const wavesGlassBtn = el('button', { type: 'button', textContent: t('Glass') });
  const wavesReadout = el('span', { class: 'ls-anat-val' });
  const wavesSeg = el('div', { class: 'seg plain ls-seg', role: 'group', ariaLabel: t('Waves') }, wavesSolidBtn, wavesGlassBtn);
  const wavesDesc = el('div', { class: 'ls-waves-desc', textContent: wavesTip });

  const committedDark = paletteOf(session.committed.theme).dark;
  const glassReadout = el('span', { class: 'ls-anat-val ls-glass-val' });
  const glassTileBtns = new Map<SurfaceGlass, HTMLButtonElement>();
  const glassTiles = el('div', { class: 'ls-glass-tiles', role: 'group', ariaLabel: t('Pop-up glass') });
  const previewGlassKind = (kind: SurfaceGlass | null): void => {
    const next: GlassSettings | null = kind === null || kind === stagedGlass.kind
      ? null
      : { kind, rim: null, calm: null, frost: null, split: null };
    const mat: SurfaceMaterial | null = kind === null ? null : 'glass'; // a glass is seen as glass, though Waves be Solid
    const same = hoverGlass === next || (hoverGlass !== null && next !== null && sameGlass(hoverGlass, next));
    if (same && hoverMaterial === mat) return;
    hoverGlass = next;
    hoverMaterial = mat;
    applySnapshot(session.active());
  };
  glassTiles.onpointerleave = () => previewGlassKind(null);
  /** A glass chosen or a slider moved is glass asked for: Waves goes on with it. */
  const stageGlass = (next: GlassSettings): void => {
    clearHoverDesc();
    hoverGlass = null;
    hoverMaterial = null;
    stagedGlass = next;
    stagedMaterial = 'glass';
    if (comparing && useTouchCompare()) comparing = false;
    applySnapshot(session.active(), true);
  };
  for (const kind of SURFACE_GLASSES) {
    const swatch = el('span', { class: 'ls-glass-swatch', ariaHidden: 'true' });
    for (const [prop, val] of Object.entries(glassSwatchVars(kind, committedDark))) {
      swatch.style.setProperty(prop, val);
    }
    const btn = el('button', { type: 'button', class: 'ls-glass-tile' },
      swatch,
      el('span', { class: 'ls-glass-tile-text' },
        el('span', { class: 'ls-glass-tile-label', textContent: GLASS_LABEL[kind]() }),
        el('span', { class: 'ls-glass-tile-note', textContent: GLASS_NOTE[kind]() }),
      ),
    );
    btn.dataset.glassKind = kind;
    btn.onpointerenter = e => {
      if (e.pointerType === 'touch') return;
      previewGlassKind(kind);
    };
    btn.onfocus = () => previewGlassKind(kind);
    btn.onblur = e => { if (!glassTiles.contains(e.relatedTarget as Node | null)) previewGlassKind(null); };
    btn.onclick = () => stageGlass(stagedGlass.kind === kind ? stagedGlass : { kind, rim: null, calm: null, frost: null, split: null });
    glassTileBtns.set(kind, btn);
    glassTiles.append(btn);
  }

  const glassSliderRows: { readonly key: GlassSliderKey; readonly input: HTMLInputElement; readonly readout: HTMLElement }[] = [];
  const tuneBody = el('div', { class: 'ls-glass-tune-body' });
  for (const spec of GLASS_SLIDERS) {
    const readout = el('span', { class: 'ls-anat-val ls-glass-slider-val' });
    const input = el('input', { type: 'range', class: 'ls-glass-slider', min: '0', max: '100', step: '1', ariaLabel: spec.label() });
    input.dataset.glassSlider = spec.key;
    input.oninput = () => {
      const v = Math.min(100, Math.max(0, Math.round(Number(input.value))));
      stageGlass({ ...stagedGlass, [spec.key]: Number.isFinite(v) ? v : null });
    };
    input.ondblclick = () => {
      if (stagedGlass[spec.key] !== null) stageGlass({ ...stagedGlass, [spec.key]: null });
    };
    input.onfocus = () => {
      hoverDesc = `${spec.label()} — ${spec.tip()}`;
      syncDesignDesc();
    };
    input.onblur = () => { clearHoverDesc(); };
    const row = el('div', { class: 'ls-glass-slider-row' },
      el('div', { class: 'ls-anat-head' }, el('span', { class: 'ls-glass-slider-k', textContent: spec.label() }), readout),
      input,
    );
    row.onpointerenter = e => {
      if (e.pointerType === 'touch') return;
      hoverDesc = `${spec.label()} — ${spec.tip()}`;
      syncDesignDesc();
    };
    row.onpointerleave = () => { clearHoverDesc(); };
    glassSliderRows.push({ key: spec.key, input, readout });
    tuneBody.append(row);
  }
  const glassResetBtn = el('button', {
    type: 'button',
    class: 'ls-glass-reset',
    textContent: t('Back to this glass\'s own values'),
    tip: t('Return the four sliders to this glass\'s own values.'),
    hidden: true,
  });
  glassResetBtn.onclick = () => stageGlass({ kind: stagedGlass.kind, rim: null, calm: null, frost: null, split: null });

  const wavesSection = el('section', { class: 'ls-sec ls-surface-section' },
    el('div', { class: 'ls-anat-row' },
      el('div', { class: 'ls-anat-head' }, el('span', { class: 'ls-anat-k', textContent: t('Waves') }), wavesReadout),
      wavesSeg,
      wavesDesc,
    ),
  );
  // ---- The pointer's own light on the glass (glass/hand.ts): what it sends out, how strongly, how far ----
  const handTip = t('What the glass does as your pointer moves over the bars, panels and menus. A click sends a stronger ring.');
  const handReadout = el('span', { class: 'ls-anat-val ls-hand-val' });
  const handSeg = el('div', { class: 'seg plain ls-seg ls-hand-seg', role: 'group', ariaLabel: t('Pointer ripples') });
  handSeg.dataset.count = String(HAND_STYLES.length);
  /** A choice hovered or made is shown on glass, as a pop-up glass is. */
  const previewHand = (style: HandStyle | null): void => {
    const next = style === null ? null : { ...stagedHand, style }, mat: SurfaceMaterial | null = style === null ? null : 'glass';
    if (next?.style === hoverHand?.style && hoverMaterial === mat) return;
    hoverHand = next; hoverMaterial = mat;
    applySnapshot(session.active());
    if (next) requestAnimationFrame(() => { if (hoverHand === next && !closed) preview.setHand(next, true); });
  };
  const stageHand = (next: HandSettings): void => {
    hoverHand = null; hoverMaterial = null;
    stagedHand = next;
    if (next.style !== 'off') stagedMaterial = 'glass';
    if (comparing && useTouchCompare()) comparing = false;
    applySnapshot(session.active(), true);
    preview.setHand(next, true);
  };
  const handBtns = new Map<HandStyle, HTMLButtonElement>();
  handSeg.onpointerleave = () => previewHand(null);
  for (const style of HAND_STYLES) {
    const b = el('button', { type: 'button', textContent: HAND_LABEL[style]() });
    b.dataset.hand = style;
    b.onpointerenter = e => { if (e.pointerType !== 'touch') previewHand(style); };
    b.onfocus = () => previewHand(style);
    b.onblur = e => { if (!handSeg.contains(e.relatedTarget as Node | null)) previewHand(null); };
    b.onclick = () => stageHand({ ...stagedHand, style });
    handBtns.set(style, b); handSeg.append(b);
  }
  const handRow = (key: 'strength' | 'reach', label: string): { row: HTMLElement; input: HTMLInputElement; readout: HTMLElement } => {
    const readout = el('span', { class: 'ls-anat-val ls-glass-slider-val' });
    const input = el('input', { type: 'range', class: 'ls-glass-slider', min: '0', max: '100', step: '5', ariaLabel: label });
    input.dataset.handSlider = key;
    input.oninput = () => stageHand(readHand({ ...stagedHand, [key]: Number(input.value) }));
    input.ondblclick = () => stageHand({ ...stagedHand, [key]: HAND_DEFAULTS[key] });
    return { row: el('div', { class: 'ls-glass-slider-row' }, el('div', { class: 'ls-anat-head' }, el('span', { class: 'ls-glass-slider-k', textContent: label }), readout), input), input, readout };
  };
  const handStrength = handRow('strength', t('Strength')), handReach = handRow('reach', t('Reach'));
  const handTune = el('div', { class: 'ls-glass-tune-body' }, handStrength.row, handReach.row);
  const handBlock = el('section', { class: 'ls-sec ls-surface-section ls-hand-block' },
    el('div', { class: 'ls-anat-row' },
      el('div', { class: 'ls-anat-head' }, el('span', { class: 'ls-anat-k', textContent: t('Pointer ripples') }), handReadout),
      handSeg,
      el('div', { class: 'ls-waves-desc', textContent: handTip }),
    ),
    handTune,
  );
  const glassBlock = el('section', { class: 'ls-sec ls-surface-section ls-glass-block' },
    el('div', { class: 'ls-anat-head' }, el('span', { class: 'ls-anat-k', textContent: t('Pop-up glass') }), glassReadout),
    glassTiles,
  );
  const tuneBlock = el('section', { class: 'ls-sec ls-surface-section ls-glass-tune' },
    el('div', { class: 'ls-anat-head' }, el('span', { class: 'ls-anat-k', textContent: t('Fine-tune') }), glassResetBtn),
    tuneBody,
  );
  const glassPane = el('div', { class: 'ls-tab-pane ls-pane-glass', role: 'tabpanel', hidden: true }, wavesSection, handBlock, glassBlock, tuneBlock);

  const customBtn = el('button', { type: 'button', class: 'ls-tool-btn ls-custom-btn', textContent: t('Make your own…'), tip: t('Create or edit a custom colour theme') });
  const stylePane = el('div', { class: 'ls-tab-pane ls-pane-style', role: 'tabpanel', hidden: other !== null },
    designSection,
    themeSection,
    customBtn,
  );

  // ---- Customize Tab: All 7 Fine-Grained Anatomy Controls ----
  const anatomyList = el('div', { class: 'ls-anatomy-list' });
  const buildSegGroup = <K extends keyof LookSettings, V extends LookSettings[K]>(
    key: K,
    label: string,
    values: readonly V[],
    nameOf: Readonly<Record<V & string, () => string>>,
    extraSegClass = '',
  ): { map: Map<V, HTMLButtonElement>; readout: HTMLElement; seg: HTMLElement } => {
    const isFocus = key === 'focus';
    const seg = el('div', { class: 'seg plain ls-seg', role: 'group', ariaLabel: label });
    if (extraSegClass) seg.classList.add(extraSegClass);
    seg.dataset.count = String(values.length);
    seg.dataset.anat = key;
    seg.onpointerleave = () => {
      if (isFocus) focusHovered = false;
      else otherAnatHovered = false;
      syncFocusPreview();
      applySnapshot(session.previewLook(null));
    };
    const map = new Map<V, HTMLButtonElement>();
    for (const v of values) {
      const b = el('button', { type: 'button', textContent: nameOf[v as V & string]() });
      b.dataset.value = String(v);
      b.onpointerenter = e => {
        if (e.pointerType === 'touch') return;
        if (isFocus) focusHovered = true;
        else otherAnatHovered = true;
        syncFocusPreview();
        applySnapshot(session.previewLook({ [key]: v } as Partial<LookSettings>));
      };
      b.onfocus = () => {
        if (isFocus) focusFocused = true;
        else otherAnatFocused = true;
        syncFocusPreview();
        applySnapshot(session.previewLook({ [key]: v } as Partial<LookSettings>));
      };
      b.onblur = e => {
        if (!seg.contains(e.relatedTarget as Node | null)) {
          if (isFocus) focusFocused = false;
          else otherAnatFocused = false;
          syncFocusPreview();
          applySnapshot(session.previewLook(null));
        }
      };
      b.onclick = () => {
        focusSticky = isFocus;
        syncFocusPreview();
        if (comparing && useTouchCompare()) comparing = false;
        applySnapshot(session.stageLook({ [key]: v } as Partial<LookSettings>), true);
      };
      map.set(v, b);
      seg.append(b);
    }
    const readout = el('span', { class: 'ls-anat-val' });
    const row = el('div', { class: 'ls-anat-row' },
      el('div', { class: 'ls-anat-head' }, el('span', { class: 'ls-anat-k', textContent: label }), readout),
      seg,
    );
    row.dataset.anat = key;
    anatomyList.append(row);
    return { map, readout, seg };
  };

  const ledGroup = buildSegGroup('led', t('LED style'), LED_STYLES, LED_LABEL, 'ls-led-seg');
  for (const [v, b] of ledGroup.map) {
    if (v === 'auto') continue;
    const labelText = b.textContent ?? '';
    const sample = el('span', { class: 'ls-led-ico', ariaHidden: 'true' });
    sample.dataset.ledSample = v;
    b.classList.add('ls-led-opt');
    b.dataset.ledSample = v;
    b.replaceChildren(sample, el('span', { class: 'ls-seg-label', textContent: labelText }));
  }
  const ledGlowGroup = buildSegGroup('ledGlow', t('LED glow'), LED_GLOW_STYLES, LED_GLOW_LABEL);
  const finishGroup = buildSegGroup('finish', t('Button finish'), FINISH_STYLES, FINISH_LABEL);
  const focusGroup = buildSegGroup('focus', t('Focus ring'), FOCUS_STYLES, FOCUS_LABEL);
  const capGroup = buildSegGroup('cap', t('Settings key'), CAP_STYLES, CAP_LABEL);
  const fpsGroup = buildSegGroup('fps', t('FPS meter'), FPS_STYLES, FPS_LABEL);
  const backlightGroup = buildSegGroup('backlight', t('Key backlight'), BACKLIGHT_STYLES, BACKLIGHT_LABEL, 'ls-backlight-seg');

  // ---- What only this page has (look-view.ts): first on its tab, where it is found ----
  let part = cb.part?.({
    attempt: look => { clearHoverDesc(); applySnapshot(session.previewLook(look)); },
    choose: look => {
      clearHoverDesc();
      if (comparing && useTouchCompare()) comparing = false;
      applySnapshot(session.stageLook(look), true);
    },
  }) ?? null;

  const customizePane = el('div', { class: 'ls-tab-pane ls-pane-customize', role: 'tabpanel', hidden: true }, ...(part ? [part.section] : []), anatomyList);
  const viewPane = other ? el('div', { class: 'ls-tab-pane ls-pane-view', role: 'tabpanel' }, other.build({
    changed: chosen => {
      if (chosen && comparing && useTouchCompare()) comparing = false;
      applySnapshot(session.active(), true);
    },
    say: words => { hoverDesc = words; syncDesignDesc(); },
  })) : null;
  const inspectorScroll = el('div', { class: 'ls-inspector-scroll' }, ...(viewPane ? [viewPane] : []), stylePane, glassPane, customizePane);
  const inspector = el('div', { class: 'ls-inspector' }, tabBar, inspectorScroll);

  // ---- Right Hero Stage (Preview Mode Switch + Sample data + Compare A/B + Nested Miniature + Caption Strip) ----
  const modeMeta: readonly { id: PreviewMode; label: () => string }[] = [
    ...(other ? [{ id: 'view' as const, label: () => other.word }] : []),
    { id: 'app', label: () => (other ? t('Live') : t('App')) },
    { id: 'panel', label: () => t('Panel') },
    { id: 'states', label: () => t('States & menu') },
  ];
  const modeBtns = new Map<PreviewMode, HTMLButtonElement>();
  const modeSeg = el('div', { class: 'seg plain ls-mode-seg', role: 'group', ariaLabel: t('Preview') });
  for (const m of modeMeta) {
    const b = el('button', { type: 'button', textContent: m.label(), class: m.id === previewMode ? 'on' : '' });
    b.dataset.mode = m.id;
    b.setAttribute('aria-pressed', m.id === previewMode ? 'true' : 'false');
    b.onclick = () => setPreviewMode(m.id);
    modeBtns.set(m.id, b);
    modeSeg.append(b);
  }

  const sampleBadge = el('span', { class: 'ls-sample-badge', textContent: t('Sample data') });
  const compareHoldBtn = el('button', { type: 'button', class: 'ls-compare-btn', textContent: t('Hold to compare') });
  compareHoldBtn.setAttribute('aria-pressed', 'false');

  const compareDraftBtn = el('button', { type: 'button', class: 'on', textContent: t('Draft') });
  compareDraftBtn.dataset.compare = 'draft';
  compareDraftBtn.setAttribute('aria-pressed', 'true');
  const compareOrigBtn = el('button', { type: 'button', textContent: t('Original') });
  compareOrigBtn.dataset.compare = 'original';
  compareOrigBtn.setAttribute('aria-pressed', 'false');
  const compareSeg = el('div', { class: 'seg plain ls-compare-seg', role: 'group', ariaLabel: t('Hold to compare'), hidden: true },
    compareDraftBtn,
    compareOrigBtn,
  );
  const compareSlot = el('div', { class: 'ls-compare-slot' }, compareHoldBtn, compareSeg);
  const stageRight = el('div', { class: 'ls-stage-right' }, sampleBadge, compareSlot);
  const stageHead = el('div', { class: 'ls-stage-head' }, modeSeg, stageRight);
  const stageCanvas = el('div', { class: 'ls-stage-canvas' });
  const stageCaption = el('div', { class: 'ls-stage-caption' },
    el('div', { class: 'ls-caption-title' }, captionState, captionName),
    designDesc,
  );
  const stage = el('div', { class: 'ls-stage' }, stageHead, stageCanvas, stageCaption);

  const body = el('div', { class: 'panel-body ls-body' }, inspector, stage);

  // ---- Footer (Reset | Customize top bar… | Cancel + Apply) ----
  const resetBtn = el('button', { type: 'button', class: 'ls-reset-btn', textContent: t('Reset'), tip: t('Restore default appearance') });
  const barTools = other?.more ?? (cb.onCustomizeBar ? {
    label: t('Customize top bar…'),
    applies: t('Apply & customize top bar…'),
    tip: t('Drag buttons, rename decks, and create custom blocks directly on the top bar'),
    run: cb.onCustomizeBar,
  } : null);
  const barCustBtn = el('button', {
    type: 'button',
    class: 'ls-tool-btn ls-bar-btn',
    textContent: barTools?.label ?? '',
    tip: barTools?.tip ?? '',
    hidden: !barTools || compactBar(),
  });
  const cancelBtn = el('button', { type: 'button', class: 'ls-cancel-btn', textContent: t('Cancel') });
  const applyBtn = el('button', { type: 'button', class: 'ls-apply-btn', textContent: t('Apply') });
  const footer = el('div', { class: 'ls-foot' },
    resetBtn,
    barCustBtn,
    el('div', { class: 'ls-foot-actions' }, cancelBtn, applyBtn),
  );

  const root = el('div', { class: 'panel look-studio glass-over', role: 'dialog', ariaModal: 'true', tabIndex: -1 }, head, body, footer);
  root.setAttribute('aria-label', t('Appearance'));

  // ---- Outer Studio ShadowRoot (pinned to committed appearance — NEVER changes on hover/stage!) ----
  const studioHost = el('div', { class: 'look-studio-host' });
  let scopeEl: HTMLElement = studioHost;
  let shadowRoot: ShadowRoot | null = null;
  let stopShadowTips: (() => void) | null = null;
  const previewBundle = typeof studioHost.attachShadow === 'function' ? previewStyleSheets(document) : null;
  if (previewBundle) {
    shadowRoot = studioHost.attachShadow({ mode: 'open' });
    if (previewBundle.modalSheets && 'adoptedStyleSheets' in shadowRoot) {
      shadowRoot.adoptedStyleSheets = previewBundle.modalSheets;
    } else {
      const styleEl = document.createElement('style');
      styleEl.textContent = `${previewBundle.css}\n${PREVIEW_TOKEN_RESET_CSS}\n${STUDIO_MODAL_HOST_CSS}`;
      shadowRoot.append(styleEl);
    }
    stopShadowTips = attachTipRoot(shadowRoot);
    const scope = document.createElement('ls-scope');
    scope.className = 'ls-scope';
    scope.append(backdrop, root);
    shadowRoot.append(scope);
    scopeEl = scope;
  } else {
    studioHost.classList.add('ls-scope');
    studioHost.append(backdrop, root);
  }

  // Pin outer Studio shell ONCE to the committed appearance the user opened with.
  applyLookToElement(scopeEl, session.committed.theme, session.committed.look, undefined, initialMaterial);
  if (initialMaterial === 'glass') scopeEl.dataset.lsGlass = '1';

  // ---- Nested Miniature Controller (ONLY this inner ShadowRoot changes on hover/stage/compare!) ----
  const preview = createLookPreview({
    sheets: previewBundle?.appSheets ?? null,
    css: previewBundle?.css ?? '',
    tokenResetCss: PREVIEW_TOKEN_RESET_CSS,
    initialCompact: isNarrow(),
    ...(cb.miniature ? { live: cb.miniature } : {}),
    onLive: () => { sampleBadge.style.display = 'none'; },
    ...(other ? { view: other.mini } : {}),
    ...(part ? { foot: part.mini } : {}),
  });
  stageCanvas.append(preview.host);
  if (other) preview.setMode('view');

  // The page behind, seen through the glass on trial (the miniature's own, so hover, sliders and Hold to compare show on both).
  const pagePalette = paletteOf(session.committed.theme);
  const sheet = createStudioGlass(backdrop, {
    bg: pagePalette.bg, dark: pagePalette.dark, bid: pagePalette.bid, ask: pagePalette.ask, strength: () => store.state.waveStrength,
    studio: () => { const r = root.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; },
  });

  function syncFocusPreview(): void {
    const show = activeTab === 'customize' && (focusHovered || (!otherAnatHovered && !otherAnatFocused && (focusFocused || focusSticky)));
    preview.setFocusPreview(show);
  }

  const syncScopeLayout = (): void => {
    const docEl = document.documentElement;
    if (docEl.dataset.bar) scopeEl.dataset.bar = docEl.dataset.bar;
    else delete scopeEl.dataset.bar;
    if (docEl.dataset.layout) scopeEl.dataset.layout = docEl.dataset.layout;
    else delete scopeEl.dataset.layout;
    if (docEl.lang) scopeEl.lang = docEl.lang;
    else scopeEl.removeAttribute('lang');
    if (docEl.dir) scopeEl.dir = docEl.dir;
    else scopeEl.removeAttribute('dir');
    preview.syncDocumentMeta(docEl);
  };
  syncScopeLayout();
  document.body.append(studioHost);

  const drag = makeDraggable(root, {
    grabs: target => head.contains(target) && !target.closest('button, a, input, select, textarea'),
    enabled: () => !isNarrow(),
    size: () => ({ width: root.offsetWidth, need: root.offsetHeight }),
  });

  const place = (): void => {
    const narrow = isNarrow();
    const landscape = isShortLandscape();
    const touch = useTouchCompare();
    const layoutMode = !narrow ? 'desktop' : landscape ? 'landscape' : 'narrow';
    setData(root, 'lsLayout', layoutMode);
    setData(root, 'lsTouch', touch || compactBar() ? '1' : '0');
    if (compareHoldBtn.hidden !== touch) compareHoldBtn.hidden = touch;
    if (compareSeg.hidden !== !touch) compareSeg.hidden = !touch;

    // On narrow/phone layouts, dock Compare into the header next to Close so `App | Panel | States & menu` gets full width.
    if (narrow) {
      if (compareSlot.parentElement !== head) head.append(compareSlot, closeBtn);
    } else if (compareSlot.parentElement !== stageRight) {
      stageRight.append(compareSlot);
    }

    preview.setCompact(narrow);
    if (narrow) {
      drag.reset();
      root.style.top = '';
      root.style.left = '';
      root.style.width = '';
      root.style.height = '';
      root.style.maxHeight = '';
    } else {
      const padY = window.innerHeight <= 420 ? 8 : 16;
      const maxH = Math.max(180, window.innerHeight - padY * 2);
      const w = Math.min(1152, Math.max(320, window.innerWidth - 32));
      // Under the other view's bar, where there is the height: what is tried there shows on that bar itself.
      const bar = barEnd = other ? Math.ceil(other.bar.getBoundingClientRect().bottom) : 0;
      clearTop = bar > 0 && window.innerHeight - bar - 8 - padY >= UNDER_BAR_MIN_H ? bar : 0;
      // And over the page's bottom bar, where something on it wears what is tried.
      const foot = part?.bar?.isConnected ? Math.ceil(window.innerHeight - (part.bar.closest('.statusbar') ?? part.bar).getBoundingClientRect().top) : 0;
      clearFoot = foot > 0 && window.innerHeight - (clearTop ? clearTop + 8 : padY) - foot - 8 >= UNDER_BAR_MIN_H ? foot : 0;
      const h = clearTop || clearFoot ? Math.min(704, window.innerHeight - (clearTop ? clearTop + 8 : padY) - (clearFoot ? clearFoot + 8 : padY)) : Math.min(704, maxH);
      root.style.width = `${w}px`;
      root.style.height = `${h}px`;
      root.style.maxHeight = `${maxH}px`;
      if (drag.moved()) {
        drag.clamp(true);
      } else {
        root.style.left = `${Math.max(16, Math.round((window.innerWidth - w) / 2))}px`;
        root.style.top = `${Math.max(padY, clearTop ? clearTop + 8 : 0, Math.min(Math.round((window.innerHeight - h) / 2), window.innerHeight - h - (clearFoot ? clearFoot + 8 : 0)))}px`;
      }
    }
    if (narrow) clearTop = clearFoot = 0;
    setData(backdrop, 'clear', clearTop || clearFoot ? '1' : '0');
    backdrop.style.setProperty('--ls-clear', `${clearTop}px`);
    backdrop.style.setProperty('--ls-clear-foot', `${clearFoot}px`);
    preview.resize();
    sheet.place(narrow);
  };

  const barSize = other && typeof ResizeObserver === 'function' ? new ResizeObserver(() => { if (!closed && Math.ceil(other.bar.getBoundingClientRect().bottom) !== barEnd) place(); }) : null;

  // ---- Diff-Guarded Control Synchronization (ZERO layout reads!) ----
  let previewRaf = 0;
  let pendingSnap: LookSnapshot | null = null;
  let lastSnapMatKey = '';
  let lastGlassKey = '';
  let lastRecKey = '';
  let lastCtrlDirty: boolean | null = null;
  let lastCtrlAnatMod: boolean | null = null;
  let lastCtrlDesign: DesignId | '' = '';
  let lastStagedDesign: DesignId | '' = '';

  const customThemeActionLabel = (themeId: string, dirty: boolean): string => {
    const base = themeId.startsWith('custom-') ? t('Edit this theme…') : t('Make your own…');
    return dirty ? `${t('Apply')} · ${base}` : base;
  };

  const syncDirtyUi = (): void => {
    const dirty = isDirty();
    const hideBarCust = !barTools || compactBar();
    if (barCustBtn.hidden !== hideBarCust) barCustBtn.hidden = hideBarCust;
    if (lastCtrlDirty !== dirty) {
      lastCtrlDirty = dirty;
      setData(dirtyPip, 'dirty', dirty ? '1' : '0');
      if (barTools) setText(barCustBtn, dirty ? barTools.applies : barTools.label);
    }
    setText(customBtn, customThemeActionLabel(session.staged.theme, dirty));
  };

  const syncCompareUi = (): void => {
    const dirty = isDirty();
    if (!dirty && comparing) {
      comparing = false;
      holdPointerId = null;
      holdKeyboard = false;
    }
    compareHoldBtn.disabled = !dirty;
    compareOrigBtn.disabled = !dirty;
    setClass(compareHoldBtn, 'on', comparing);
    setData(compareHoldBtn, 'comparing', comparing ? '1' : '0');
    setAria(compareHoldBtn, 'aria-pressed', comparing ? 'true' : 'false');
    setClass(compareDraftBtn, 'on', !comparing);
    setAria(compareDraftBtn, 'aria-pressed', !comparing ? 'true' : 'false');
    setClass(compareOrigBtn, 'on', comparing);
    setAria(compareOrigBtn, 'aria-pressed', comparing ? 'true' : 'false');
    setData(captionState, 'comparing', comparing ? '1' : '0');
    setData(stageCanvas, 'comparing', comparing ? '1' : '0');
  };

  const syncRecommendedThemes = (staged: LookSnapshot): void => {
    // Updates ONLY when staged design/finish/material changes — hovering designs NEVER reorders theme tiles!
    const recKey = `${staged.look.design}|${staged.look.finish}|${stagedMaterial}`;
    if (recKey === lastRecKey) return;
    lastRecKey = recKey;
    const designLabel = designMeta(staged.look.design).label();
    setText(themeSecHeading, t('Best for {design}', { design: designLabel }));
    const recs = recommendedThemes(staged.look.design);
    for (let i = 0; i < 3; i++) {
      const slot = recSlots[i]!;
      const tid = recs[i]!;
      const p = PALETTES[tid]!;
      const colors = swatchFor(tid);
      slot.themeId = tid;
      setData(slot.btn, 'themeId', tid);
      setText(slot.label, p.label);
      if (slot.btn.title !== p.label) slot.btn.title = p.label;
      for (let d = 0; d < 4; d++) {
        if (slot.dots[d]!.style.background !== colors[d]!) slot.dots[d]!.style.background = colors[d]!;
      }
    }
  };

  const syncSegGroup = <V extends string>(
    map: Map<V, HTMLButtonElement>,
    activeVal: V,
    stagedVal: V,
  ): void => {
    for (const [v, b] of map) {
      setClass(b, 'on', activeVal === v);
      const isStaged = stagedVal === v;
      setData(b, 'staged', isStaged ? '1' : '0');
      setAria(b, 'aria-pressed', isStaged ? 'true' : 'false');
    }
  };

  const syncControls = (snap: LookSnapshot): void => {
    const staged = session.staged;
    const p = paletteOf(snap.theme);
    const resolved = resolveLook(p, snap.look);
    const mat = activeMaterial();

    // Recommended themes depend strictly on staged state (never reordered during design hover).
    syncRecommendedThemes(staged);

    // Current theme badge + 2x2 recommended tiles active/staged state.
    const activeThemeId = resolveThemeId(snap.theme);
    const stagedThemeId = resolveThemeId(staged.theme);
    const stagedPalette = paletteOf(stagedThemeId);
    const stagedThemeColors = swatchFor(stagedThemeId);
    const stagedThemeText = staged.themePicked ? stagedPalette.label : `${t('Automatic')} · ${stagedPalette.label}`;
    setText(currentThemeName, stagedThemeText);
    if (currentThemeBadge.title !== stagedThemeText) currentThemeBadge.title = stagedThemeText;
    for (let d = 0; d < 4; d++) {
      if (currentThemeDots[d]!.style.background !== stagedThemeColors[d]!) currentThemeDots[d]!.style.background = stagedThemeColors[d]!;
    }
    const inTop3Staged = recSlots.some(slot => slot.themeId === stagedThemeId);
    const inTop3Active = recSlots.some(slot => slot.themeId === activeThemeId);
    setData(currentThemeBadge, 'outside', inTop3Staged ? '0' : '1');
    for (const slot of recSlots) {
      setClass(slot.btn, 'on', activeThemeId === slot.themeId);
      const isStaged = stagedThemeId === slot.themeId;
      setData(slot.btn, 'staged', isStaged ? '1' : '0');
      setAria(slot.btn, 'aria-pressed', isStaged ? 'true' : 'false');
    }
    setClass(moreThemesBtn, 'on', !inTop3Active);
    setData(moreThemesBtn, 'staged', !inTop3Staged ? '1' : '0');

    // Design chips & philosophy active highlights.
    if (lastCtrlDesign !== snap.look.design) {
      lastCtrlDesign = snap.look.design;
      const meta = designMeta(snap.look.design);
      for (const [id, b] of designPills) setClass(b, 'on', snap.look.design === id);
      for (const [pid, r] of philRows) setData(r, 'active', meta.philosophy === pid ? '1' : '0');
    }
    if (lastStagedDesign !== staged.look.design) {
      lastStagedDesign = staged.look.design;
      for (const [id, b] of designPills) {
        const isStaged = staged.look.design === id;
        setData(b, 'staged', isStaged ? '1' : '0');
        setAria(b, 'aria-pressed', isStaged ? 'true' : 'false');
      }
    }

    // Stage caption strip reflects what the miniature is currently displaying (committed while comparing, active otherwise).
    const shownSnap = comparing ? session.committed : snap;
    const shownMat = comparing ? initialMaterial : mat;
    const shownGlass = comparing ? initialGlass : activeGlass();
    const shownMeta = designMeta(shownSnap.look.design);
    const shownPhil = philosophyMeta(shownMeta.philosophy);
    const shownPalette = paletteOf(shownSnap.theme);
    const titleSuffix = shownMat === 'glass' ? ` · ${t('Glass')} · ${GLASS_LABEL[shownGlass.kind]()}` : '';
    setText(captionName, `${shownMeta.label()} · ${shownPalette.label}${titleSuffix}`);
    lastDesignDesc = `${shownPhil.label()} — ${shownMeta.note()}`;
    syncDesignDesc();

    // Waves toggle.
    const glass = mat === 'glass';
    setClass(wavesSolidBtn, 'on', !glass);
    setClass(wavesGlassBtn, 'on', glass);
    setData(wavesSolidBtn, 'staged', stagedMaterial === 'solid' ? '1' : '0');
    setData(wavesGlassBtn, 'staged', stagedMaterial === 'glass' ? '1' : '0');
    setAria(wavesSolidBtn, 'aria-pressed', stagedMaterial === 'solid' ? 'true' : 'false');
    setAria(wavesGlassBtn, 'aria-pressed', stagedMaterial === 'glass' ? 'true' : 'false');
    setText(wavesReadout, glass ? t('Glass') : t('Solid'));
    setData(wavesReadout, 'custom', glass ? '1' : '0');

    // Pop-up glass: always listed; none is worn while Waves is Solid.
    const activeG = activeGlass();
    const glassTuned = tuned(activeG);
    const glassMod = hasGlassOverrides(stagedGlass);
    setText(glassReadout, glass ? GLASS_LABEL[activeG.kind]() : t('Solid'));
    setData(glassReadout, 'custom', glass && (activeG.kind !== GLASS_DEFAULTS.kind || hasGlassOverrides(activeG)) ? '1' : '0');
    for (const [kind, btn] of glassTileBtns) {
      setClass(btn, 'on', glass && activeG.kind === kind);
      const isStaged = stagedMaterial === 'glass' && stagedGlass.kind === kind;
      setData(btn, 'staged', isStaged ? '1' : '0');
      setAria(btn, 'aria-pressed', isStaged ? 'true' : 'false');
    }
    setData(glassTabBtn, 'modified', glassMod ? '1' : '0');
    setAria(glassTabBtn, 'aria-label', glassMod ? `${t('Glass')} · ${t('Modified')}` : t('Glass'));
    for (const row of glassSliderRows) {
      const val = glassTuned[row.key];
      const strVal = String(val);
      if (row.input.value !== strVal) row.input.value = strVal;
      setText(row.readout, `${val}%`);
      setData(row.readout, 'custom', activeG[row.key] !== null ? '1' : '0');
    }
    if (glassResetBtn.hidden !== !glassMod) glassResetBtn.hidden = !glassMod;

    // Pointer ripples: the fine line has no sliders of its own (its height is the hand's speed), nor has Off.
    const hand = hoverHand ?? stagedHand;
    setText(handReadout, glass ? HAND_LABEL[hand.style]() : t('Solid'));
    setData(handReadout, 'custom', glass && !sameHand(hand, HAND_DEFAULTS) ? '1' : '0');
    for (const [style, b] of handBtns) {
      const isStaged = stagedMaterial === 'glass' && stagedHand.style === style;
      setClass(b, 'on', glass && hand.style === style);
      setData(b, 'staged', isStaged ? '1' : '0');
      setAria(b, 'aria-pressed', isStaged ? 'true' : 'false');
    }
    if (handTune.hidden !== (stagedHand.style !== 'rings')) handTune.hidden = stagedHand.style !== 'rings';
    for (const [row, v] of [[handStrength, hand.strength], [handReach, hand.reach]] as const) {
      if (row.input.value !== String(v)) row.input.value = String(v);
      setText(row.readout, `${v}%`);
    }

    if (other) {
      const mod = other.modified();
      setData(viewTabBtn, 'modified', mod ? '1' : '0');
      setAria(viewTabBtn, 'aria-label', mod ? `${other.word} · ${t('Modified')}` : other.word);
    }

    // Customize tab modified indicator (based strictly on staged anatomy overrides).
    const anatMod = hasAnatomyOverrides(staged.look) || (part !== null && stripeOf(staged.look) !== STRIPE_DEFAULT);
    if (lastCtrlAnatMod !== anatMod) {
      lastCtrlAnatMod = anatMod;
      setData(customizeTabBtn, 'modified', anatMod ? '1' : '0');
      setAria(customizeTabBtn, 'aria-label', anatMod ? `${t('Customize')} · ${t('Modified')}` : t('Customize'));
    }

    // All 7 anatomy controls + inline LED glow sync + resolved Auto readouts.
    syncSegGroup(ledGroup.map, snap.look.led, staged.look.led);
    syncSegGroup(ledGlowGroup.map, snap.look.ledGlow, staged.look.ledGlow);
    syncSegGroup(finishGroup.map, snap.look.finish, staged.look.finish);
    syncSegGroup(focusGroup.map, snap.look.focus, staged.look.focus);
    syncSegGroup(capGroup.map, snap.look.cap, staged.look.cap);
    syncSegGroup(fpsGroup.map, snap.look.fps, staged.look.fps);
    syncSegGroup(backlightGroup.map, snap.look.backlight, staged.look.backlight);

    // Inline LED specimen glow state tracks live resolved ledGlow without restyling outer scopeEl!
    setData(ledGroup.seg, 'ledGlow', resolved.ledGlow);

    const autoText = (isAuto: boolean, resolvedLabel: string): string => (isAuto ? `${t('Auto')} · ${resolvedLabel}` : resolvedLabel);
    setText(ledGroup.readout, autoText(snap.look.led === 'auto', LED_LABEL[resolved.led]()));
    setData(ledGroup.readout, 'custom', snap.look.led !== 'auto' ? '1' : '0');
    setText(ledGlowGroup.readout, autoText(snap.look.ledGlow === 'auto', LED_GLOW_LABEL[resolved.ledGlow]()));
    setData(ledGlowGroup.readout, 'custom', snap.look.ledGlow !== 'auto' ? '1' : '0');
    setText(finishGroup.readout, autoText(snap.look.finish === 'auto', FINISH_LABEL[resolved.finish]()));
    setData(finishGroup.readout, 'custom', snap.look.finish !== 'auto' ? '1' : '0');
    setText(focusGroup.readout, autoText(snap.look.focus === 'auto', FOCUS_LABEL[resolved.focus]()));
    setData(focusGroup.readout, 'custom', snap.look.focus !== 'auto' ? '1' : '0');
    setText(capGroup.readout, autoText(snap.look.cap === 'auto', CAP_LABEL[resolved.cap]()));
    setData(capGroup.readout, 'custom', snap.look.cap !== 'auto' ? '1' : '0');
    setText(fpsGroup.readout, FPS_LABEL[resolved.fps]());
    setData(fpsGroup.readout, 'custom', fpsIsOverride(resolved.fps) ? '1' : '0');
    setText(
      backlightGroup.readout,
      !p.dark
        ? (snap.look.backlight !== 'off'
          ? `${BACKLIGHT_LABEL.off()} (${BACKLIGHT_LABEL[snap.look.backlight]()}) · ${t('Dark themes only')}`
          : `${BACKLIGHT_LABEL.off()} · ${t('Dark themes only')}`)
        : BACKLIGHT_LABEL[resolved.backlight](),
    );
    setData(backlightGroup.readout, 'custom', snap.look.backlight !== 'off' ? '1' : '0');

    syncDirtyUi();
    syncCompareUi();
  };

  const flushPreview = (): void => {
    previewRaf = 0;
    if (closed || !pendingSnap) return;
    const snap = pendingSnap;
    if (comparing && !isDirty()) {
      comparing = false;
      holdPointerId = null;
      holdKeyboard = false;
    }
    other?.compare(comparing);
    const displaySnap = comparing ? session.committed : snap;
    const displayMat: SurfaceMaterial = comparing ? initialMaterial : activeMaterial();
    const displayGlass: GlassSettings = comparing ? initialGlass : activeGlass();
    const resolvedThemeKey = themeKey(resolveThemeId(displaySnap.theme));
    const snapMatKey = `${resolvedThemeKey}|${displaySnap.themePicked ? 1 : 0}|${displaySnap.look.design}|${displaySnap.look.led}|${displaySnap.look.ledGlow}|${displaySnap.look.focus}|${displaySnap.look.cap}|${displaySnap.look.finish}|${displaySnap.look.fps}|${displaySnap.look.backlight}|${displayMat}`;
    const gKey = glassKey(displayGlass);
    const snapChanged = snapMatKey !== lastSnapMatKey;
    preview.setHand(comparing ? initialHand : hoverHand ?? stagedHand);
    const glassChanged = gKey !== lastGlassKey;
    if (glassChanged) {
      lastGlassKey = gKey;
      preview.setGlass(displayGlass, !snapChanged);
    }
    if (snapChanged) {
      lastSnapMatKey = snapMatKey;
      preview.update(displaySnap, displayMat);
    }
    sheet.show(displayMat, displayGlass);
    part?.show(displaySnap, displayMat, session.staged.look);
    syncControls(snap);
  };

  const applySnapshot = (snap: LookSnapshot, immediate = false): void => {
    if (closed) return;
    pendingSnap = snap;
    if (immediate) {
      if (previewRaf) { cancelAnimationFrame(previewRaf); previewRaf = 0; }
      flushPreview();
      return;
    }
    if (!previewRaf) previewRaf = requestAnimationFrame(flushPreview);
  };

  // ---- Tabs & Preview Mode Handlers ----
  const setTab = (next: StudioTab): void => {
    if (activeTab === next) return;
    tabScroll[activeTab] = inspectorScroll.scrollTop;
    activeTab = next;
    openDrop?.close();
    clearHoverDesc();
    for (const tab of tabs) {
      setClass(tabBtnOf[tab], 'on', next === tab);
      setAria(tabBtnOf[tab], 'aria-selected', next === tab ? 'true' : 'false');
    }
    if (viewPane) viewPane.hidden = next !== 'view';
    stylePane.hidden = next !== 'style';
    glassPane.hidden = next !== 'glass';
    customizePane.hidden = next !== 'customize';
    inspectorScroll.scrollTop = tabScroll[next];
    focusHovered = false;
    focusFocused = false;
    focusSticky = false;
    otherAnatHovered = false;
    otherAnatFocused = false;
    hoverGlass = null;
    hoverMaterial = null;
    syncFocusPreview();
    preview.setGlassPreview(next === 'glass'); // the miniature opens a pop-up, so the glass is seen on one
    applySnapshot(session.clearPreview(), true);
  };
  viewTabBtn.onclick = () => setTab('view');
  styleTabBtn.onclick = () => setTab('style');
  glassTabBtn.onclick = () => setTab('glass');
  customizeTabBtn.onclick = () => setTab('customize');
  tabBar.onkeydown = e => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      const n = tabs.length, next = tabs[(tabs.indexOf(activeTab) + (e.key === 'ArrowRight' ? 1 : n - 1)) % n]!;
      setTab(next);
      tabBtnOf[next].focus({ preventScroll: true });
    }
  };

  const setPreviewMode = (next: PreviewMode): void => {
    if (previewMode === next) return;
    previewMode = next;
    for (const [id, b] of modeBtns) {
      setClass(b, 'on', id === next);
      setAria(b, 'aria-pressed', id === next ? 'true' : 'false');
    }
    preview.setMode(next);
  };

  // ---- Compare A/B Handlers (NEVER mutates staged state, storage, or document appearance!) ----
  const setComparing = (next: boolean): void => {
    const allowed = next && isDirty();
    if (comparing === allowed) return;
    comparing = allowed;
    applySnapshot(session.active(), true);
  };
  const releaseHoldCompare = (): void => {
    holdPointerId = null;
    holdKeyboard = false;
    if (!useTouchCompare() && comparing) setComparing(false);
  };

  compareHoldBtn.onpointerdown = e => {
    if (!isDirty() || compareHoldBtn.disabled) return;
    if (e.pointerType === 'touch') { holdTouchTap = true; suppressNextCompareClick = false; return; }
    holdTouchTap = false;
    if (typeof e.button === 'number' && e.button !== 0) return;
    e.preventDefault?.();
    suppressNextCompareClick = true;
    holdPointerId = typeof e.pointerId === 'number' ? e.pointerId : 1;
    try { compareHoldBtn.setPointerCapture?.(holdPointerId); } catch { /* ignore unsupported capture */ }
    setComparing(true);
  };
  compareHoldBtn.onclick = () => {
    if (suppressNextCompareClick) {
      suppressNextCompareClick = false;
      return;
    }
    holdTouchTap = false;
    if (!isDirty() || compareHoldBtn.disabled) return;
    setComparing(!comparing);
  };
  compareHoldBtn.onpointerup = e => {
    if (e.pointerType === 'touch') return;
    if (holdPointerId !== null) {
      try { compareHoldBtn.releasePointerCapture?.(holdPointerId); } catch { /* ignore */ }
    }
    releaseHoldCompare();
  };
  compareHoldBtn.onpointercancel = () => { suppressNextCompareClick = false; releaseHoldCompare(); };
  compareHoldBtn.onlostpointercapture = () => releaseHoldCompare();
  compareHoldBtn.onkeydown = e => {
    if ((e.key === ' ' || e.key === 'Enter') && !e.repeat && isDirty()) {
      e.preventDefault();
      suppressNextCompareClick = true;
      holdKeyboard = true;
      setComparing(true);
    }
  };
  compareHoldBtn.onkeyup = e => {
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      if (holdKeyboard) releaseHoldCompare();
      queueMicrotask(() => { suppressNextCompareClick = false; });
    }
  };
  compareHoldBtn.onblur = () => { suppressNextCompareClick = false; if (holdPointerId !== null || holdKeyboard) releaseHoldCompare(); };
  compareDraftBtn.onclick = () => setComparing(false);
  compareOrigBtn.onclick = () => { if (isDirty()) setComparing(true); };

  // ---- Grouped `More themes` Menu (mounted inside outer committed Studio root, outside candidate miniature) ----
  moreThemesBtn.onclick = () => {
    clearHoverDesc();
    if (openDrop) { openDrop.close(); return; }
    const ownThemes = loadCustomThemes();
    // Avoid bumping global customRevision unless an unregistered custom theme was added in another tab.
    if (ownThemes.some(th => !isThemeId(th.id))) registerCustomThemes(ownThemes);
    const auto = autoTheme(isPhone() && isCoarse(), prefersDark());
    const ap = PALETTES[auto]!;
    const staged = session.staged;
    const designLabel = designMeta(staged.look.design).label();
    const groups = themeMenuGroups(staged.look.design);
    const items: MenuItem[] = [
      { id: 'auto', label: `${t('Automatic')} · ${ap.label}`, swatch: swatchFor(auto) },
      { id: 'grp-rec', label: t('Best for {design}', { design: designLabel }), heading: true },
      ...groups.recommended.map(id => ({ id, label: PALETTES[id]!.label, swatch: swatchFor(id) })),
    ];
    if (groups.accessibility.length > 0) {
      items.push({ id: 'grp-a11y', label: t('Accessibility'), heading: true });
      for (const id of groups.accessibility) items.push({ id, label: PALETTES[id]!.label, swatch: swatchFor(id) });
    }
    if (ownThemes.length > 0) {
      items.push({ id: 'grp-own', label: t('Your themes'), heading: true });
      for (const th of ownThemes) items.push({ id: th.id, label: paletteOf(th.id).label, swatch: swatchFor(th.id) });
    }
    if (groups.rest.length > 0) {
      items.push({ id: 'grp-all', label: t('All themes'), heading: true });
      for (const id of groups.rest) items.push({ id, label: PALETTES[id]!.label, swatch: swatchFor(id) });
    }
    const own = staged.theme.startsWith('custom-') && ownThemes.some(x => x.id === staged.theme);
    items.push({ id: EDIT_THEMES_ACTION, label: customThemeActionLabel(own ? staged.theme : '', isDirty()), action: true });
    openDrop = openMenu(moreThemesBtn, items, staged.themePicked ? staged.theme : 'auto', {
      onPreview: id => {
        if (id === null || id === EDIT_THEMES_ACTION) {
          hoverMaterial = null;
          hoverGlass = null;
          session.previewLook(null);
          applySnapshot(session.previewTheme(null));
          return;
        }
        const custom = ownThemes.find(x => x.id === id);
        hoverMaterial = custom?.material ?? null;
        hoverGlass = custom?.glass ? readGlass(custom.glass) : null;
        session.previewLook(custom?.look ? wholeLook(custom.look) : null);
        applySnapshot(session.previewTheme(id === 'auto' ? auto : id));
      },
      onSelect: id => {
        openDrop = null;
        hoverMaterial = null;
        hoverGlass = null;
        if (id === EDIT_THEMES_ACTION) { close(isDirty()); cb.onEditCustomTheme(); return; }
        if (comparing && useTouchCompare()) comparing = false;
        const custom = ownThemes.find(x => x.id === id);
        if (custom?.material) stagedMaterial = custom.material;
        if (custom?.glass) stagedGlass = readGlass(custom.glass);
        let next = session.stageTheme(id === 'auto' ? auto : id, id !== 'auto');
        if (custom?.look) next = session.stageLook(wholeLook(custom.look));
        applySnapshot(next, true);
      },
    }, 'left', { keepPanel: true, title: t('Theme'), host: root, onClose: () => { openDrop = null; hoverMaterial = null; hoverGlass = null; session.previewLook(null); } });
  };

  // ---- Waves, Custom Theme, Top Bar Customizer, Reset, Cancel, Apply ----
  const previewMaterial = (mat: SurfaceMaterial | null): void => {
    if (hoverMaterial === mat) return;
    hoverMaterial = mat;
    applySnapshot(session.active());
  };
  wavesSeg.onpointerleave = () => previewMaterial(null);
  wavesSolidBtn.onpointerenter = e => { if (e.pointerType === 'touch') return; previewMaterial('solid'); };
  wavesGlassBtn.onpointerenter = e => { if (e.pointerType === 'touch') return; previewMaterial('glass'); };
  wavesSolidBtn.onfocus = () => previewMaterial('solid');
  wavesGlassBtn.onfocus = () => previewMaterial('glass');
  const clearWavesHover = (e: FocusEvent): void => {
    if (!wavesSeg.contains(e.relatedTarget as Node | null)) previewMaterial(null);
  };
  wavesSolidBtn.onblur = clearWavesHover;
  wavesGlassBtn.onblur = clearWavesHover;
  wavesSolidBtn.onclick = () => {
    stagedMaterial = 'solid';
    hoverMaterial = null;
    hoverGlass = null;
    if (comparing && useTouchCompare()) comparing = false;
    applySnapshot(session.active(), true);
  };
  wavesGlassBtn.onclick = () => {
    stagedMaterial = 'glass';
    hoverMaterial = null;
    if (comparing && useTouchCompare()) comparing = false;
    applySnapshot(session.active(), true);
  };

  customBtn.onclick = () => { close(isDirty()); cb.onEditCustomTheme(); };
  barCustBtn.onclick = () => {
    const commit = isDirty();
    close(commit);
    barTools?.run();
  };

  resetBtn.onclick = () => {
    clearHoverDesc();
    comparing = false;
    holdPointerId = null;
    holdKeyboard = false;
    const auto = autoTheme(isPhone() && isCoarse(), prefersDark());
    stagedMaterial = 'solid';
    hoverMaterial = null;
    stagedGlass = { ...GLASS_DEFAULTS };
    hoverGlass = null;
    stagedHand = { ...HAND_DEFAULTS };
    hoverHand = null;
    focusSticky = false;
    syncFocusPreview();
    other?.reset();
    applySnapshot(session.reset(auto), true);
  };
  cancelBtn.onclick = () => close(false);
  closeBtn.onclick = () => close(false);
  backdrop.onclick = e => {
    if (suppressBackdropClick) { suppressBackdropClick = false; return; }
    if ((clearTop && e.clientY < clearTop) || (clearFoot && e.clientY >= window.innerHeight - clearFoot)) return; // the bar left clear is there to be looked at
    if (openDrop) return;
    close(false);
  };
  applyBtn.onclick = () => close(true);

  const onInspectorScroll = (): void => { if (!compactBar()) openDrop?.close(); };
  inspectorScroll.addEventListener('scroll', onInspectorScroll, { passive: true });

  // Capture backdrop pointerdown BEFORE openMenu's document listener runs so a long press on the backdrop while a dropdown is open
  // closes only the dropdown and never silently discards the staged draft on release.
  const onDocPointerDown = (e: PointerEvent): void => {
    suppressBackdropClick = openDrop !== null && (typeof e.composedPath === 'function' ? e.composedPath().includes(backdrop) : e.target === backdrop);
  };

  const activeEl = (): Element | null => (shadowRoot ? shadowRoot.activeElement : document.activeElement);
  const isHiddenInTree = (node: HTMLElement): boolean => {
    for (let cur: HTMLElement | null = node; cur && cur !== root; cur = cur.parentElement) {
      if (cur.hidden) return true;
    }
    return false;
  };
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') {
      if (openDrop) return; // let openMenu close first on first Esc
      e.preventDefault(); e.stopPropagation();
      close(false);
      return;
    }
    if (e.key === 'Tab' && !openDrop) {
      const focusables = [...root.querySelectorAll<HTMLElement>('button, input, [tabindex]')]
        .filter(node => !isHiddenInTree(node) && !(node as HTMLButtonElement | HTMLInputElement).disabled && node.tabIndex >= 0 && node.offsetParent !== null);
      if (focusables.length === 0) return;
      const cur = activeEl();
      const first = focusables[0]!;
      const last = focusables[focusables.length - 1]!;
      if (e.shiftKey) {
        if (!cur || cur === root || cur === first || !root.contains(cur)) { e.preventDefault(); last.focus({ preventScroll: true }); }
      } else if (!cur || cur === root || cur === last || !root.contains(cur)) {
        e.preventDefault(); first.focus({ preventScroll: true });
      }
    }
  };

  const onWindowBlur = (): void => { if (holdPointerId !== null || holdKeyboard) releaseHoldCompare(); };
  const onWindowPointerEnd = (): void => { if (holdPointerId !== null) releaseHoldCompare(); };
  const stopMode = onLayoutMode(() => { openDrop?.close(); syncScopeLayout(); syncDirtyUi(); place(); });
  const onResize = (): void => { place(); };

  const close = (commit = false): void => {
    if (closed) return;
    const finalSnap = session.staged;
    const shouldCommit = commit && lookDirty();
    const keepOther = commit && (other?.dirty() ?? false);
    if (shouldCommit) {
      const customList = loadCustomThemes();
      const activeCustom = customList.find(x => x.id === finalSnap.theme);
      if (activeCustom) {
        const nextCustom = {
          ...activeCustom,
          look: finalSnap.look,
          material: stagedMaterial,
          ...(stagedMaterial === 'glass' || activeCustom.glass !== undefined || !sameGlass(stagedGlass, initialGlass)
            ? { glass: { ...stagedGlass } }
            : {}),
          savedAt: Date.now(),
        };
        const updated = putTheme(customList, nextCustom);
        if (!updated || !storeCustomThemes(updated)) {
          toast(t('This browser did not let the page keep it.'));
          return;
        }
      }
    }
    closed = true;
    activeStudio = null;
    if (previewRaf) { cancelAnimationFrame(previewRaf); previewRaf = 0; }
    openDrop?.close();
    barSize?.disconnect();
    preview.destroy();
    sheet.destroy();
    drag.reset();
    stopShadowTips?.();
    stopMode();
    inspectorScroll.removeEventListener('scroll', onInspectorScroll);
    document.removeEventListener('pointerdown', onDocPointerDown, true);
    document.removeEventListener('keydown', onKey, true);
    window.removeEventListener('resize', onResize);
    window.removeEventListener('blur', onWindowBlur);
    window.removeEventListener('pointerup', onWindowPointerEnd);
    window.removeEventListener('pointercancel', onWindowPointerEnd);
    studioHost.remove();
    other?.close(keepOther);
    part?.close();
    if (shouldCommit) {
      store.set({
        ...themeChange(store.state, finalSnap.theme, finalSnap.themePicked),
        look: finalSnap.look,
        material: stagedMaterial,
        glass: { ...stagedGlass },
        hand: { ...stagedHand },
      });
      cb.onApplied();
    } else if (!commit) {
      session.cancel();
    }
    if (anchor.isConnected && !compactBar()) anchor.focus({ preventScroll: true });
  };

  // It is this page's no longer (a pass that ended while the Studio is open): it goes as if it had never been there, and with it what was chosen of it.
  part?.ended(() => {
    if (!part || closed) return;
    const gone = part;
    part = null;
    gone.close();
    gone.section.remove();
    gone.mini.remove();
    session.previewLook(null);
    applySnapshot(session.stageLook({ stripe: stripeOf(session.committed.look) }), true);
    place();
  });

  activeStudio = { close };
  document.addEventListener('pointerdown', onDocPointerDown, true);
  document.addEventListener('keydown', onKey, true);
  window.addEventListener('resize', onResize);
  window.addEventListener('blur', onWindowBlur);
  window.addEventListener('pointerup', onWindowPointerEnd);
  window.addEventListener('pointercancel', onWindowPointerEnd);

  place();
  // The other view's bar fits itself to a window that changes a moment after the Studio does: the Studio goes under it again then.
  if (barSize && other) barSize.observe(other.bar);
  applySnapshot(session.active(), true);
  if (isNarrow()) root.focus({ preventScroll: true });
  else applyBtn.focus({ preventScroll: true });
}
