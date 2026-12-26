import { el } from './dom.ts';
import { isLiveCanvas } from './live-canvas.ts';
import { GLASS_DEFAULTS, lightOf, tuned, type GlassSettings } from './glass/surface.ts';
import type { SurfaceMaterial } from './chrome-profile.ts';
import { setOrderSink } from './glass/sheet-feed.ts';
import { RIB, RIB_REACH, createSheetWaves, type Box, type SheetWaves } from './glass/sheet-waves.ts';
import { strengthGain } from './glass/waves.ts';
import { rgb } from './theme.ts';

/**
 * The page behind the Design Studio as one sheet of the glass being tried (Karl, 2026-12-22: "convert the entire background into whatever glass
 * settings are currently active ... it would focus the attention perfectly to the Design Studio"). While Waves is Solid it is the same soft sheet with
 * its light out and nothing moving on it (`solidSheetOf`; Karl, 2026-12-24: the page must not jump back into sight at each switch to Solid).
 *
 * It is not a pop-up's glass drawn large. A pop-up lets 13 % of the chart through (Satin) or none (Clear), because text stands on it; a window of
 * that would be a flat wall. Nothing is read on this sheet, so `sheetOf` keeps the page recognisable behind every glass, and Clear is what its name
 * says: the page itself, sharp, behind the dim. Nothing anyone changes in the Studio is hidden by it: the page keeps its applied look until Apply,
 * and what is tried shows in the miniature.
 *
 * Never `backdrop-filter` (AGENTS.md: blurring canvases that repaint all the time is the costliest paint there is). The page's picture is taken at an
 * eighth of its size, `TAKE_MS` apart, softened there by halving and doubling, and each one is laid over the last at `BLEND`, so the picture drifts and
 * never blinks. Tint, ribs and the light on the window's border are CSS over it: a slider moved takes no new picture.
 *
 * Over the picture run the market's waves (glass/sheet-waves.ts), which bend it. Where they cannot (reduced motion, no WebGL2, a computer that
 * falls behind) the picture alone is shown, as calm as it was made first.
 */
export const TAKE_MS = 250, BLEND = 0.35;
/** On a slow computer the pictures come further apart: one never takes more than this share of the page's time. */
const SHARE = 0.04;
const DOWN = 8, MAX_SIDE = 512;
/** A pop-up's 9 px ribs would shimmer across a whole window, so Fluted's are `RIB` wide here. Without the waves they are drawn at a quarter of the size. */
const RIB_DOWN = 4;

/** What the sheet shows of one glass; every share 0..1. */
export interface SheetLook {
  /** The page shows sharp behind a dim (Clear), rather than the tint covering it. */
  clear: boolean;
  /** How much of the page's blurred picture shows. */
  picture: number;
  /** How far the tint is darkened from the panel's colour, so the Studio stands out from the sheet. */
  dark: number;
  /** Light on the window's border, its colour split, and the light inside. */
  rim: number; split: number; inside: number;
  /** The Frost slider: how soft a wave's crest is. */
  frost: number;
  /** Fluted's ribs. */
  ribs: boolean;
  /** Solid: no wave crosses it. */
  still: boolean;
}

/** The sheet for one glass (pure). Frost, Border light, Inner calm and Colour split each move their own share, and always the same way as on a pop-up. */
export function sheetOf(glass: GlassSettings, dark: boolean): SheetLook {
  const s = tuned(glass), light = lightOf('panel', glass, dark, 0), clear = glass.kind === 'clear', frost = Math.sqrt(s.frost / 100);
  return {
    clear,
    // A light page behind a light Studio would swallow it: less of it shows there.
    picture: (clear ? 0.85 * frost : 0.3 + 0.55 * frost) * (dark ? 1 : 0.8),
    dark: (dark ? 0.5 : 0.32) + light.tintSmoke * (dark ? 0.9 : 1.2),
    rim: s.rim / 100, split: s.split / 100, inside: (1 - s.calm / 100) ** 1.2, frost: s.frost / 100,
    ribs: light.ribWidth > 0, still: false,
  };
}

/**
 * The sheet while Waves is Solid (pure): as soft and as dark as the glass it is switched from, so that only the light goes. Clear would show the
 * page sharp, so Satin's sheet stands in for it.
 */
export function solidSheetOf(glass: GlassSettings, dark: boolean): SheetLook {
  return { ...sheetOf(glass.kind === 'clear' ? GLASS_DEFAULTS : glass, dark), rim: 0, split: 0, inside: 0, ribs: false, still: true };
}

export interface StudioGlass {
  /** The glass on trial now; `solid` is the still sheet. */
  show(material: SurfaceMaterial, glass: GlassSettings): void;
  /** The window changed; `narrow`: the Studio covers the whole screen, so nothing is drawn behind it. */
  place(narrow: boolean): void;
  destroy(): void;
}

interface Block { x: number; y: number; w: number; h: number; color: string }

/** The coloured boxes the page is made of (its bars, their keys, the panes): read once for each size of the window, not with every picture. */
const BLOCKS = '.toolbar, .statusbar, .dock, .toolbar button, .toolbar select, .pane-head, .pane-head button, .splitter, .panel';
const CLEAR_COLOR = /^(?:transparent|rgba\([^)]*,\s*0\))$/;

function readBlocks(): Block[] {
  const root = getComputedStyle(document.documentElement), face = root.getPropertyValue('--face').trim(), out: Block[] = [];
  for (const node of document.querySelectorAll<HTMLElement>(BLOCKS)) {
    const r = node.getBoundingClientRect();
    if (r.width < 4 || r.height < 4) continue;
    let color = getComputedStyle(node).backgroundColor;
    // Under Waves the bars are see-through over the glass's own canvas, which keeps no picture to copy.
    if ((!color || CLEAR_COLOR.test(color)) && face && node.matches('.toolbar, .statusbar, .dock')) color = face;
    if (color && !CLEAR_COLOR.test(color)) out.push({ x: r.left, y: r.top, w: r.width, h: r.height, color });
  }
  return out;
}

const shown = (node: HTMLCanvasElement): boolean =>
  typeof node.checkVisibility !== 'function' || node.checkVisibility({ opacityProperty: true, visibilityProperty: true });

interface Layer { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D }
function layer(canvas: HTMLCanvasElement = document.createElement('canvas')): Layer | null {
  const ctx = typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null;
  return ctx && typeof ctx.drawImage === 'function' ? { canvas, ctx } : null;
}
function sized(l: Layer, w: number, h: number): boolean {
  if (l.canvas.width === w && l.canvas.height === h) return false;
  l.canvas.width = w; l.canvas.height = h;
  return true;
}

/** The page the sheet lies over: its background, polarity and the sides' colours; where the Studio is, and the person's Strength (0 to 100). */
export interface SheetPage { bg: string; dark: boolean; bid: string; ask: string; studio?: () => Box; strength?: () => number; /** Tests only: what makes the waves. */ makeWaves?: typeof createSheetWaves }

/** Dress `backdrop` (the Studio's dim) in the glass on trial. */
export function createStudioGlass(backdrop: HTMLElement, page: SheetPage): StudioGlass {
  const canvas = el('canvas', { class: 'sg-picture', ariaHidden: 'true' }), sea = el('canvas', { class: 'sg-waves', ariaHidden: 'true' });
  const ribs = el('div', { class: 'sg-ribs', ariaHidden: 'true' }), light = el('div', { class: 'sg-light', ariaHidden: 'true' });
  backdrop.append(canvas, sea, ribs, light);
  const out = layer(canvas), sharp = layer(), half = layer(), quarter = layer(), soft = layer();
  /** Without a 2D canvas the page is not pictured: the glass is its tint and its light over the plain dim. */
  let works = out !== null && sharp !== null && half !== null && quarter !== null && soft !== null;
  const still = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
  let waves: SheetWaves | null = null, tried = false;
  /** The Studio's own ring is due: once, where it opens in glass. No later change of glass, nor a return from Solid, sends another (Karl, 2026-12-24). */
  let greet = true;
  let look: SheetLook | null = null, narrow = false, blocks: Block[] | null = null, fresh = true, timer: ReturnType<typeof setTimeout> | null = null, closed = false;

  const wanted = (): boolean => works && !closed && !narrow && !document.hidden && look !== null && look.picture > 0.001;

  /** The page as it is now, small and soft, laid over the last picture. */
  const take = (): void => {
    const W = window.innerWidth, H = window.innerHeight, k = Math.min(1 / DOWN, MAX_SIDE / Math.max(W, H, 1));
    const w = Math.max(8, Math.round(W * k)), h = Math.max(8, Math.round(H * k)), w2 = Math.ceil(w / 2), h2 = Math.ceil(h / 2), w4 = Math.ceil(w / 4), h4 = Math.ceil(h / 4);
    sized(sharp!, w, h); sized(half!, w2, h2); sized(quarter!, w4, h4);
    if (sized(soft!, w, h)) fresh = true;
    const g = sharp!.ctx, fx = w / W, fy = h / H;
    g.fillStyle = page.bg; g.fillRect(0, 0, w, h);
    blocks ??= readBlocks();
    for (const b of blocks) { g.fillStyle = b.color; g.fillRect(b.x * fx, b.y * fy, b.w * fx, b.h * fy); }
    for (const node of document.querySelectorAll('canvas')) {
      if (isLiveCanvas(node) || node.width < 8 || node.height < 8 || backdrop.contains(node)) continue;
      const r = node.getBoundingClientRect();
      if (r.width < 8 || r.height < 8 || r.right <= 0 || r.bottom <= 0 || r.left >= W || r.top >= H || !shown(node)) continue;
      g.drawImage(node, r.left * fx, r.top * fy, r.width * fx, r.height * fy);
    }
    half!.ctx.drawImage(sharp!.canvas, 0, 0, w2, h2);
    quarter!.ctx.drawImage(half!.canvas, 0, 0, w4, h4);
    half!.ctx.drawImage(quarter!.canvas, 0, 0, w2, h2);
    soft!.ctx.globalAlpha = fresh ? 1 : BLEND;
    soft!.ctx.drawImage(half!.canvas, 0, 0, w, h);
    soft!.ctx.globalAlpha = 1;
    fresh = false;
  };

  /** The soft picture onto the sheet: whole, or through Fluted's ribs, each of which gathers a slice wider than itself. */
  const paint = (): void => {
    const src = soft!.canvas, w = src.width, h = src.height;
    if (!look?.ribs) {
      sized(out!, w, h);
      canvas.style.width = '100%';
      out!.ctx.drawImage(src, 0, 0);
      return;
    }
    const n = Math.ceil(window.innerWidth / RIB), step = RIB / RIB_DOWN, H = Math.max(8, Math.round(window.innerHeight / RIB_DOWN));
    sized(out!, n * step, H);
    canvas.style.width = `${n * RIB}px`;
    const rib = RIB * w / window.innerWidth, reach = rib * RIB_REACH;
    for (let i = 0; i < n; i++) {
      const at = Math.max(0, Math.min(w - reach, (i + 0.5) * rib - reach / 2));
      out!.ctx.drawImage(src, at, 0, reach, h, i * step, 0, step, H);
    }
  };

  const stop = (): void => { if (timer !== null) { clearTimeout(timer); timer = null; } };
  const run = (anew: boolean): void => {
    stop();
    if (!wanted()) return;
    const began = performance.now();
    try {
      if (anew || fresh) { take(); waves?.picture(soft!.canvas); }
      if (!waves?.ready) paint();
    } catch (error) {
      // A canvas that cannot be copied: the sheet goes on as its tint alone.
      works = false; backdrop.dataset.picture = '0';
      console.info('Design Studio: the page could not be pictured behind it.', error);
      return;
    }
    timer = setTimeout(() => { timer = null; run(true); }, Math.max(TAKE_MS, (performance.now() - began) / SHARE));
  };
  const onVisible = (): void => { if (document.hidden) stop(); else run(true); };
  document.addEventListener('visibilitychange', onVisible);

  /** The waves over the picture: made with the first glass shown, once for this opening, and gone for good if they fail or motion is reduced. */
  const drop = (): void => { setOrderSink(null); waves?.destroy(); waves = null; delete backdrop.dataset.waves; sea.remove(); };
  const wave = (): void => {
    if (still?.matches) { if (waves) { drop(); run(false); } return; }
    // A Studio opened in Solid needs no waves until a glass is tried.
    if (!tried && !look?.still) {
      tried = true;
      let gone = false;
      waves = (page.makeWaves ?? createSheetWaves)(sea, { dark: page.dark, buy: rgb(page.bid), sell: rgb(page.ask) }, {
        studio: page.studio ?? (() => ({ x: 0, y: 0, w: 0, h: 0 })), gain: () => strengthGain(page.strength?.() ?? 50),
        changed: () => {
          if (waves?.ready) { backdrop.dataset.waves = '1'; return; }
          if (!gone) { gone = true; drop(); if (!closed) run(false); }
        },
      });
      if (!waves) { sea.remove(); return; }
      if (!fresh) waves.picture(soft!.canvas);
      if (greet) waves.ring(0.8);
      greet = false;
    }
    if (!waves || !look) return;
    // Solid still takes the orders, and drops them: the page's own glass would draw them unseen below the sheet.
    setOrderSink(look.still ? () => {} : waves.order);
    if (look.still) waves.calm();
    waves.show(look);
  };
  const onStill = (): void => { if (key) wave(); };
  still?.addEventListener?.('change', onStill);

  let key = '';
  const dress = (): void => {
    const on = look !== null && !narrow, next = on ? JSON.stringify(look) : '';
    if (next === key) return;
    key = next;
    if (!on) { delete backdrop.dataset.glass; setOrderSink(null); run(false); return; }
    const s = look!, set = (name: string, v: number): void => backdrop.style.setProperty(name, v.toFixed(3));
    // Clear keeps the page itself in sight; a card without 2D canvases keeps it too, rather than a flat wall.
    backdrop.dataset.glass = s.clear || !works ? 'clear' : 'matte';
    backdrop.dataset.ribs = s.ribs ? '1' : '0';
    set('--sg-picture', s.picture); set('--sg-dark', s.dark); set('--sg-rim', s.rim); set('--sg-split', s.split); set('--sg-inside', s.inside);
    run(false);
    wave();
  };

  return {
    show(material, glass) { if (material !== 'glass') greet = false; look = (material === 'glass' ? sheetOf : solidSheetOf)(glass, page.dark); dress(); },
    place(next) { narrow = next; blocks = null; fresh = true; dress(); waves?.place(); if (look) run(true); },
    destroy() { closed = true; stop(); still?.removeEventListener?.('change', onStill); drop(); document.removeEventListener('visibilitychange', onVisible); },
  };
}
