import { chromeFor, contrastRatio, mixHex, rgb, type Chrome, type Frame, type Palette } from './theme.ts';
import { resolveChrome, type ResolvedChrome, type SurfaceMaterial } from './chrome-profile.ts';
import { DEFAULT_LOOK, DESIGN_IDS, resolveLook, type DesignId, type ResolvedLook } from './look.ts';
import { cardPainted } from './card-front.ts';
import { drawVenueMark } from './venue-marks.ts';

/**
 * The small box drawn on a canvas beside the pointer to say what is under it: the Mirror comparison, a footprint row, a bar statistic,
 * an order-book cell. A line is either plain text or a label with its value (the values line up on the right), and a long sentence can
 * be told to wrap. Building the lines and laying them out are plain functions, so they are tested without a canvas.
 */
export type InfoColor = 'above' | 'below' | 'buy' | 'sell' | 'muted' | 'text';
export interface InfoLine {
  text: string;
  /** Said at the left in the muted colour, with `text` as its value at the right. */
  label?: string;
  color?: InfoColor;
  bold?: boolean;
  /**
   * Break `text` into lines no wider than the box's wrap width. On a line with a label, the label stays at the left and the text goes under it,
   * wrapped, where the two do not fit side by side (a long sentence beside its label ran out of the box).
   */
  wrap?: boolean;
  /** A hairline above this line, to set a group of lines apart. */
  rule?: boolean;
  /** An exchange (an instrument id or a venue), or one of the page's own (`ownMarks`), whose mark goes first on the line: before the label, or before the text of a plain line. Not on a wrapped line. */
  mark?: string;
  /**
   * The line as pieces drawn one after another, each with its own colour, face and mark (two venues with their marks on one line). `text`
   * still says the whole line, for what cannot draw pieces (the page-element card). With `wrap`, the line breaks at a `gap` piece where the
   * next piece would run past the wrap width, and a gap at the start of a row is left out.
   */
  runs?: readonly InfoRun[];
  /**
   * Where a pane's table says its card's lines under its rows (pane-table.ts `tableLines`): false for a line the table leaves out, because the
   * table says it already (its rows, the time in its foot, the pane's name in the header) or because it explains rather than reads (the pane's
   * help says it). Every other line of the card is the table's too.
   */
  table?: false;
  /** A bar across the box in the line's colour, filled this far (0 to 1) and pale beyond: a part of a whole, with the lines under it for its key. `text` says it where no bar is drawn. */
  share?: number;
  /** The colour (CSS) of a short stroke before the line: what it is about, as the chart draws it (the page-element card). */
  ink?: string;
  /**
   * One bar of a small chart of lengths (the page-element card; elsewhere the line is its label and its text): the label names it, `text` stands at its end. Filled to
   * `to` and outlined on to `on` (shares of the room there is), in `ink`, or in the muted colour; `dim`: paler. `at`: a hairline at that share, which the bars under it carry on.
   */
  bar?: { readonly to: number; readonly on?: number; readonly at?: number; readonly ink?: string; readonly dim?: boolean };
}
/** A piece of a line drawn in pieces: its words, colour (the line's by default), weight, face (`value`: the monospace one) and mark. */
export interface InfoRun { text: string; color?: InfoColor; bold?: boolean; value?: boolean; mark?: string; gap?: boolean }
export interface InfoRow { label?: string; text: string; color: InfoColor; bold: boolean; rule: boolean; mark?: string; runs?: InfoRun[]; share?: number }

/** The side of a mark in the box, and the space it takes before its text. */
export const MARK = Object.freeze({ size: 12, room: 16 });

export const INFO = Object.freeze({ lineH: 16, pad: 8, gap: 14, rule: 5, wrapAt: 250 });

/**
 * How wide a wrapped line may run in a box kept between x0 and x1: the room less the box's padding and its 2 px margins, no wider than the
 * usual `INFO.wrapAt` and no narrower than 120 px. At the usual 250 px a box beside a phone's compact columns was wider than the map it
 * stands on, and its sentence ran over the strips and the price axis (review 2026-11-21: German at 360 px, 24-37 px over). A desktop's
 * boxes wrap where they always did.
 */
export const wrapWithin = (x0: number, x1: number): number => Math.max(120, Math.min(INFO.wrapAt, x1 - x0 - 2 * INFO.pad - 4));

/** What a piece of text is, which decides the face it is drawn in: a label and a plain sentence in the sans face, a value in the monospace one. */
export type InfoKind = 'label' | 'value' | 'plain';

/** Wrap, measure and size `lines`; `measure(text, bold, kind)` is the text's width in px. */
export function layoutInfo(measure: (text: string, bold: boolean, kind: InfoKind) => number, lines: readonly InfoLine[], wrapAt: number = INFO.wrapAt): { rows: InfoRow[]; labelW: number; width: number; height: number } {
  const rows: InfoRow[] = [];
  const runW = (run: InfoRun, bold: boolean): number => measure(run.text, run.bold ?? bold, run.value ? 'value' : 'plain') + (run.mark ? MARK.room : 0);
  for (const line of lines) {
    const base = { color: line.color ?? 'text', bold: line.bold === true, rule: line.rule === true };
    if (line.share !== undefined) { rows.push({ ...base, text: line.text, share: Math.max(0, Math.min(1, line.share)) }); continue; }
    if (line.runs) {
      // Pieces: one row, or, with wrap, rows broken at the gaps (the chunk from a gap to the next one moves down whole).
      let row: InfoRun[] = [], w = 0, first = true;
      const flush = (): void => { if (row.length) rows.push({ ...base, rule: base.rule && first, text: row.map(r => r.text).join(''), runs: row }); first = false; row = []; w = 0; };
      for (let i = 0; i < line.runs.length; i++) {
        const run = line.runs[i]!;
        if (run.gap && line.wrap === true && row.length) {
          let chunk = runW(run, base.bold);
          for (let j = i + 1; j < line.runs.length && !line.runs[j]!.gap; j++) chunk += runW(line.runs[j]!, base.bold);
          if (w + chunk > wrapAt) { flush(); continue; }
        }
        if (run.gap && !row.length) continue;
        row.push(run); w += runW(run, base.bold);
      }
      flush();
      continue;
    }
    const apart = line.wrap === true && (line.label === undefined ? measure(line.text, base.bold, 'plain') > wrapAt
      : measure(line.label, false, 'label') + (line.mark ? MARK.room : 0) + INFO.gap + measure(line.text, base.bold, 'value') > wrapAt);
    if (!apart) { rows.push({ ...base, text: line.text, ...(line.label !== undefined ? { label: line.label } : {}), ...(line.mark ? { mark: line.mark } : {}) }); continue; }
    let current = '', first = true;
    // The label alone on its row (it carries the hairline), then its text, wrapped, under it.
    if (line.label !== undefined) { rows.push({ ...base, text: '', label: line.label, ...(line.mark ? { mark: line.mark } : {}) }); first = false; }
    const flush = (): void => { rows.push({ ...base, rule: base.rule && first, text: current }); first = false; };
    for (const word of line.text.split(' ')) {
      const next = current ? `${current} ${word}` : word;
      if (current && measure(next, base.bold, 'plain') > wrapAt) { flush(); current = word; } else current = next;
    }
    if (current) flush();
  }
  let labelW = 0, valueW = 0, plainW = 0;
  for (const row of rows) {
    if (row.share !== undefined) continue;   // as wide as the box is
    const mark = row.mark ? MARK.room : 0;
    if (row.runs) plainW = Math.max(plainW, row.runs.reduce((sum, run) => sum + runW(run, row.bold), 0));
    else if (row.label !== undefined) { labelW = Math.max(labelW, measure(row.label, false, 'label') + mark); valueW = Math.max(valueW, measure(row.text, row.bold, 'value')); }
    else plainW = Math.max(plainW, measure(row.text, row.bold, 'plain') + mark);
  }
  const labeled = labelW > 0 || valueW > 0 ? labelW + INFO.gap + valueW : 0;
  const height = rows.reduce<number>((sum, row) => sum + INFO.lineH + (row.rule ? INFO.rule : 0), INFO.pad);
  return { rows, labelW, width: Math.max(labeled, plainW) + INFO.pad * 2, height };
}

const SANS = 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif', MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
const fontOf = (bold: boolean, kind: InfoKind, monoHeader = false): string => `${bold ? '600 ' : ''}11px ${kind === 'value' || (monoHeader && bold && kind === 'plain') ? MONO : SANS}`;
const usesMonoHeader = (look: InfoLook): boolean => (look.design === 'neows' || look.design === 'avionics') && look.frame !== 'bevel';

/** The theme's edge and shadow tones for a palette, worked out once. */
const chromes = new WeakMap<Palette, Chrome>();
export const chromeOf = (p: Palette): Chrome => { let c = chromes.get(p); if (!c) { c = chromeFor(p); chromes.set(p, c); } return c; };

export interface InfoOptions {
  /** How far the box stands off the pointer sideways, where something under it (a bubble) is wider than the usual 14 px. */
  gap?: number;
  /** Where the box goes against the pointer: centred on its height, or extending down or up from it (clear of whatever is beside it). */
  placement?: 'center' | 'down' | 'up';
  /** The colour for each kind of line, where the caller's palette differs from the default (above = ask, below = bid, buy and sell = the candle colours). */
  pick?: (color: InfoColor) => string;
  /** The box's edge, where it should say what kind of box it is. */
  edge?: string;
  /** The box's top left corner where the caller has placed it already (`measureInfoBox`), kept inside `bounds`; else beside (x, y). */
  at?: { x: number; y: number };
  /** How wide a wrapped line may run (`INFO.wrapAt` by default), as the caller measured the box with. */
  wrapAt?: number;
  /** The box is at least this wide (a drawer under it, `heatmap/rest-card.ts`, makes it as wide as itself). */
  minW?: number;
}

/** Where a box was drawn, in the canvas's own coordinates (what a tap on it is checked against). */
export interface InfoRect { x: number; y: number; w: number; h: number }

/** The size `lines` take as a box (wrapped at `wrapAt`), for a caller that places several boxes together. */
export function measureInfoBox(ctx: CanvasRenderingContext2D, lines: readonly InfoLine[], wrapAt: number = INFO.wrapAt): { w: number; h: number } {
  const monoHeader = usesMonoHeader(activeInfoLook());
  ctx.save();
  const { width, height } = layoutInfo((text, bold, kind) => { ctx.font = fontOf(bold, kind, monoHeader); return ctx.measureText(text).width; }, lines, wrapAt);
  ctx.restore();
  return { w: width, h: height };
}

/** How much of a line lies in a box, in px, what is written by its steps counted: the box `roomy` px taller each way. */
export function covered(line: readonly (readonly [number, number])[], x: number, y: number, w: number, h: number, roomy: number): number {
  const x0 = x - 6, x1 = x + w + 6, y0 = y - roomy, y1 = y + h + roomy;
  let sum = 0;
  for (let i = 1; i < line.length; i++) {
    const [ax, ay] = line[i - 1]!, [bx, by] = line[i]!, dx = bx - ax, dy = by - ay;
    // The stretch of it inside, by the two pairs of edges (Liang and Barsky).
    let from = 0, to = 1;
    for (const [d, lo, hi] of [[dx, x0 - ax, x1 - ax], [dy, y0 - ay, y1 - ay]] as const) {
      if (d === 0) { if (lo > 0 || hi < 0) { from = 1; to = 0; } } else { from = Math.max(from, Math.min(lo / d, hi / d)); to = Math.min(to, Math.max(lo / d, hi / d)); }
    }
    if (to > from) sum += (to - from) * Math.hypot(dx, dy);
  }
  return sum;
}
/**
 * Where the box of something round at (`x`, `y`) of radius `r` goes that has a `line` running on from it: over it (`over` first), under it or to its left,
 * a little further off or past the line's far end where that clears the line, wherever it covers least of the two. `legend` is the corner of the map's
 * legend, whose keys are drawn over every box: it is left clear where there is a place that does. Pure (tests/app-positions-lives.test.mts).
 */
export function besideRing(at: { x: number; y: number; r: number; over: boolean }, { w, h }: { w: number; h: number }, bounds: { x0: number; y0: number; x1: number; y1: number }, line: readonly (readonly [number, number])[], legend: { right: number; bottom: number } = { right: 0, bottom: 0 }): { x: number; y: number } {
  const beside = at.x + 4 + w > bounds.x1 ? at.x - 4 - w : at.x + 4, up = (gap: number): number => at.y - at.r - gap - h, down = (gap: number): number => at.y + at.r + gap;
  const [own, other] = at.over ? [up, down] : [down, up], left = at.x - at.r - 12 - w, back = at.x - 4 - w, past = Math.max(at.x + at.r, ...line.map(([x]) => x)) + 14;
  const places: [number, number][] = [[beside, own(14)], [beside, own(34)], [beside, other(14)], [beside, other(34)], [left, at.y - h / 2], [back, own(14)], [back, other(14)], [past, at.y - h / 2], [past, at.y - at.r]];
  // What is pointed at, as the eight sides about it.
  const ring = Array.from({ length: 9 }, (_, i) => [at.x + at.r * Math.cos(i * Math.PI / 4), at.y + at.r * Math.sin(i * Math.PI / 4)] as const);
  // A line with steps has words by them, which stand a little further off it than its own marks.
  const roomy = line.length > 3 ? 23 : 18;
  let best = { x: beside, y: own(14) }, least = Infinity;
  for (const [px, py] of places) {
    const x = Math.max(bounds.x0 + 2, Math.min(px, bounds.x1 - w - 2)), y = Math.max(bounds.y0 + 2, Math.min(py, bounds.y1 - h - 2));
    const worse = covered(line, x, y, w, h, roomy) + 100 * covered(ring, x, y, w, h, 0) + (x < legend.right && y < legend.bottom ? 300 : 0);
    if (worse < least - 0.5) { least = worse; best = { x, y }; }
  }
  return best;
}

/** The active UI look attributes read safely from the document root (defaults to `'baseline'` in headless/Node environments). */
export interface InfoLook {
  design: string;
  philosophy: string;
  frame: string;
  finish: string;
  finishCustom: boolean;
  material: SurfaceMaterial;
}

export function activeInfoLook(): InfoLook {
  if (typeof document === 'undefined' || !document.documentElement) {
    return { design: 'baseline', philosophy: 'flat', frame: 'editor', finish: '', finishCustom: false, material: 'solid' };
  }
  const d = document.documentElement.dataset;
  return {
    design: d.design ?? 'baseline',
    philosophy: d.philosophy ?? 'flat',
    frame: d.frame ?? 'editor',
    finish: d.finish ?? '',
    finishCustom: d.finishCustom === '1',
    material: d.material === 'glass' ? 'glass' : 'solid',
  };
}

function resolvedChromeForInfo(p: Palette, info: InfoLook): ResolvedChrome {
  const design: DesignId = (DESIGN_IDS as readonly string[]).includes(info.design) ? info.design as DesignId : 'baseline';
  const base = resolveLook(p, { ...DEFAULT_LOOK, design });
  const frame: Frame = info.frame === 'bevel' || info.frame === 'textmode' || info.frame === 'editor' ? info.frame : base.frame;
  const finish = info.finish === 'bevel' || info.finish === 'machined' || info.finish === 'flat' ? info.finish : base.finish;
  const resolved: ResolvedLook = { ...base, frame, finish, finishCustom: info.finishCustom };
  return resolveChrome(p, resolved, info.material);
}

/** Surface styling tokens returned by `paintInfoSurface` so interior rules and muted labels harmonize with the active card shell. */
export interface InfoSurfaceStyle {
  bg: string;
  radius: number;
  ruleColor: string;
  ruleAlpha: number;
  ruleDash?: readonly number[];
  etchedRule?: string;
  mutedColor?: string;
}

const isHex6 = (c: string): boolean => c.length === 7 && c[0] === '#';

function rgba(hex: string, alpha: number): string {
  if (!isHex6(hex)) return hex;
  const [r, g, b] = rgb(hex);
  return `rgba(${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)}, ${alpha})`;
}

/** Trace a rectangle or rounded rectangle safely on any 2D context (including lightweight test Proxy mocks). */
export function traceRoundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  const rad = Math.max(0, Math.min(r, w / 2, h / 2));
  if (rad > 0 && typeof ctx.roundRect === 'function') {
    ctx.roundRect(x, y, w, h, rad);
  } else if (rad > 0 && typeof ctx.arcTo === 'function') {
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
  } else {
    ctx.rect(x, y, w, h);
  }
}

function linearFill(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  stops: readonly (readonly [number, string])[],
  fallback: string,
): string | CanvasGradient {
  const g = typeof ctx.createLinearGradient === 'function' ? ctx.createLinearGradient(x0, y0, x1, y1) : null;
  if (!g || typeof g.addColorStop !== 'function') return fallback;
  for (const [offset, color] of stops) g.addColorStop(offset, color);
  return g;
}

/** Compute a theme-safe Neumorphism surface tone that preserves WCAG AA (>= 4.55:1) for `p.muted` across all 26 palettes. */
export function neuSurfaceColor(p: Palette, chrome: Chrome): string {
  const target = p.dark ? mixHex(p.panel, chrome.face, 0.78) : mixHex(p.line, chrome.face, 0.64);
  if (contrastRatio(p.muted, target) >= 4.55) return target;
  let k = 0.8;
  while (k > 0) {
    const candidate = mixHex(p.panel, target, k);
    if (contrastRatio(p.muted, candidate) >= 4.55) return candidate;
    k = Math.max(0, +(k - 0.1).toFixed(2));
  }
  return p.panel;
}

function drawCornerTicks(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, len: number, color: string, alpha = 1): void {
  const x0 = x + 0.5, y0 = y + 0.5, x1 = x + w - 0.5, y1 = y + h - 0.5;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  ctx.beginPath();
  // Top-left
  ctx.moveTo(x0, y0 + len); ctx.lineTo(x0, y0); ctx.lineTo(x0 + len, y0);
  // Top-right
  ctx.moveTo(x1 - len, y0); ctx.lineTo(x1, y0); ctx.lineTo(x1, y0 + len);
  // Bottom-left
  ctx.moveTo(x0, y1 - len); ctx.lineTo(x0, y1); ctx.lineTo(x0 + len, y1);
  // Bottom-right
  ctx.moveTo(x1 - len, y1); ctx.lineTo(x1, y1); ctx.lineTo(x1, y1 - len);
  ctx.stroke();
  ctx.restore();
}

function clearShadow(ctx: CanvasRenderingContext2D): void {
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 0;
}

/**
 * Paint a philosophy-authentic canvas card shell at `(bx, by, w, h)` shared by `paintInfoBox` and `heatmap/rest-card.ts`.
 * Defaults to the original flat baseline box when `design === 'baseline'` or outside a browser DOM so Node tests stay invariant.
 */
export function paintInfoSurface(
  ctx: CanvasRenderingContext2D,
  bx: number,
  by: number,
  w: number,
  h: number,
  p: Palette,
  edge?: string,
  drawer = false,
): InfoSurfaceStyle {
  cardPainted(ctx, bx, by, w, h);
  const chrome = chromeOf(p);
  const infoLook = activeInfoLook();
  const { design, philosophy, frame } = infoLook;

  // Baseline (or headless test environment): exact pre-overhaul flat box.
  if (design === 'baseline') {
    ctx.fillStyle = chrome.shadow; ctx.fillRect(bx + 2, by + 2, w, h);
    ctx.globalAlpha = 0.97; ctx.fillStyle = p.panel; ctx.fillRect(bx, by, w, h);
    ctx.globalAlpha = 1; ctx.strokeStyle = edge ?? chrome.edge; ctx.lineWidth = 1; ctx.strokeRect(bx + 0.5, by + 0.5, w - 1, h - 1);
    return { bg: p.panel, radius: 0, ruleColor: p.line, ruleAlpha: 0.5 };
  }

  // ---- Skeuomorphism: Retro-Futurist '95 (Bevel) ----
  if (design === 'retro95') {
    const bg = !p.dark ? '#ffffe1' : mixHex(chrome.well, p.panel, 0.62);
    const mutedColor = !p.dark ? (contrastRatio(p.muted, bg) >= 4.6 ? p.muted : '#404040') : undefined;
    const outerTL = p.dark ? mixHex(chrome.face, p.text, 0.24) : mixHex(chrome.face, '#ffffff', 0.55);
    const innerTL = p.dark ? mixHex(chrome.face, p.text, 0.42) : '#ffffff';
    const innerBR = p.dark ? mixHex(chrome.face, '#000000', 0.52) : chrome.lo;
    const outerBR = p.dark ? '#060709' : chrome.edge;
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.42)';
    ctx.fillRect(bx + 3, by + 3, w, h);
    ctx.globalAlpha = 0.98;
    ctx.fillStyle = bg;
    ctx.fillRect(bx, by, w, h);
    ctx.globalAlpha = 1;
    // 2px 5-tone pixel bevel frame (outer ring then inner ring; bottom/right win shared corners)
    ctx.fillStyle = outerTL;
    ctx.fillRect(bx, by, w - 1, 1); ctx.fillRect(bx, by + 1, 1, h - 2);
    ctx.fillStyle = outerBR;
    ctx.fillRect(bx + w - 1, by, 1, h); ctx.fillRect(bx, by + h - 1, w, 1);
    ctx.fillStyle = innerTL;
    ctx.fillRect(bx + 1, by + 1, w - 3, 1); ctx.fillRect(bx + 1, by + 2, 1, h - 4);
    ctx.fillStyle = innerBR;
    ctx.fillRect(bx + w - 2, by + 1, 1, h - 2); ctx.fillRect(bx + 1, by + h - 2, w - 2, 1);
    // 2px cobalt/accent header bar inside the bevel on primary cards
    if (!drawer) {
      const barStart = p.dark ? (isHex6(chrome.bar) ? mixHex(chrome.bar, p.ui, 0.45) : p.ui) : chrome.bar;
      const barEnd = isHex6(barStart) ? mixHex(barStart, p.ui, 0.55) : p.ui;
      ctx.fillStyle = edge ?? linearFill(ctx, bx + 2, by + 2, bx + w - 2, by + 2, [[0, barStart], [1, barEnd]], barStart);
      ctx.fillRect(bx + 2, by + 2, Math.max(0, w - 4), 2);
    } else if (edge) {
      ctx.fillStyle = edge;
      ctx.fillRect(bx + 2, by + 2, 2, Math.max(0, h - 4));
    }
    ctx.restore();
    return { bg, radius: 0, ruleColor: p.dark ? chrome.edge : chrome.lo, ruleAlpha: p.dark ? 0.55 : 0.72, ...(mutedColor ? { mutedColor } : {}) };
  }

  // ---- Skeuomorphism: Bevel (explicit Bevel finish on any design) ----
  if (frame === 'bevel') {
    const bg = !p.dark ? '#ffffe1' : mixHex(chrome.well, p.panel, 0.45);
    const border = edge ?? (!p.dark ? '#000000' : mixHex(p.ui, chrome.edge, 0.48));
    const mutedColor = !p.dark ? (contrastRatio(p.muted, bg) >= 4.6 ? p.muted : '#404040') : undefined;
    ctx.save();
    ctx.globalAlpha = 0.99;
    ctx.fillStyle = bg;
    ctx.fillRect(bx, by, w, h);
    ctx.globalAlpha = 1;
    ctx.strokeStyle = border;
    ctx.lineWidth = 1;
    ctx.strokeRect(bx + 0.5, by + 0.5, w - 1, h - 1);
    ctx.restore();
    return { bg, radius: 0, ruleColor: !p.dark ? chrome.lo : chrome.edge, ruleAlpha: !p.dark ? 0.8 : 0.5, ...(mutedColor ? { mutedColor } : {}) };
  }

  // ---- Skeuomorphism: Analog Mixer (enamel meter plate, dark gasket border, corner fasteners) ----
  if (design === 'mixer') {
    const r = 4;
    const enamelTop = mixHex(chrome.face, chrome.hi, p.dark ? 0.16 : 0.48);
    const enamelBot = mixHex(chrome.face, p.panel, p.dark ? 0.62 : 0.55);
    const gasket = edge ?? mixHex(chrome.lo, chrome.edge, p.dark ? 0.35 : 0.55);
    const screw = mixHex(chrome.edge, chrome.hi, p.dark ? 0.32 : 0.25);
    ctx.save();
    ctx.shadowColor = p.dark ? 'rgba(0,0,0,0.58)' : 'rgba(0,0,0,0.22)';
    ctx.shadowBlur = 12;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 4;
    traceRoundedRect(ctx, bx, by, w, h, r);
    ctx.fillStyle = linearFill(ctx, bx, by, bx, by + h, [[0, enamelTop], [0.55, p.panel], [1, enamelBot]], p.panel);
    ctx.globalAlpha = 0.98;
    ctx.fill();
    clearShadow(ctx);
    ctx.globalAlpha = 1;
    ctx.save();
    traceRoundedRect(ctx, bx + 1, by + 1, w - 2, h - 2, r - 1);
    ctx.clip();
    // Subtle satin specular rim + warm nameplate identification bar across the top
    ctx.fillStyle = rgba(chrome.hi, p.dark ? 0.26 : 0.72);
    ctx.fillRect(bx + 1, by + 1, Math.max(0, w - 2), 1);
    ctx.fillStyle = edge ?? p.ui;
    ctx.fillRect(bx + 6, by + 2, Math.max(0, w - 12), 2);
    ctx.fillStyle = rgba(chrome.lo, p.dark ? 0.62 : 0.44);
    ctx.fillRect(bx + 1, by + h - 2, Math.max(0, w - 2), 1);
    // Corner captive fastener dots (4 corners, clear of text padding)
    if (w >= 48 && h >= 28) {
      ctx.fillStyle = rgba(screw, p.dark ? 0.65 : 0.55);
      for (const [sx, sy] of [[bx + 4, by + 4], [bx + w - 4, by + 4], [bx + 4, by + h - 4], [bx + w - 4, by + h - 4]] as const) {
        ctx.beginPath(); ctx.arc(sx, sy, 1.3, 0, Math.PI * 2); ctx.fill();
      }
    }
    ctx.restore();
    // Double-stepped gasket bezel
    traceRoundedRect(ctx, bx + 0.5, by + 0.5, w - 1, h - 1, r);
    ctx.strokeStyle = gasket;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();
    return { bg: p.panel, radius: r, ruleColor: chrome.edge, ruleAlpha: p.dark ? 0.52 : 0.58 };
  }

  // ---- Skeuomorphism: Machined Cockpit ----
  if (design === 'machined') {
    const r = 3;
    const topTone = mixHex(chrome.face, chrome.hi, p.dark ? 0.14 : 0.45);
    const accent = edge ?? p.ui;
    ctx.save();
    ctx.shadowColor = p.dark ? 'rgba(0,0,0,0.55)' : 'rgba(0,0,0,0.20)';
    ctx.shadowBlur = 14;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 5;
    traceRoundedRect(ctx, bx, by, w, h, r);
    ctx.fillStyle = linearFill(ctx, bx, by, bx, by + h, [[0, topTone], [0.45, p.panel], [1, p.panel]], p.panel);
    ctx.globalAlpha = 0.97;
    ctx.fill();
    clearShadow(ctx);
    ctx.globalAlpha = 1;
    // Clip interior specular catchlight, bottom undercut, and calibrated 2px left accent stripe
    ctx.save();
    traceRoundedRect(ctx, bx + 0.5, by + 0.5, w - 1, h - 1, r);
    ctx.clip();
    ctx.fillStyle = accent;
    ctx.fillRect(bx + 1, by + 1, 2, h - 2);
    ctx.fillStyle = rgba(chrome.hi, p.dark ? 0.32 : 0.78);
    ctx.fillRect(bx + 3, by + 1, Math.max(0, w - 4), 1);
    ctx.fillStyle = rgba(chrome.lo, p.dark ? 0.55 : 0.42);
    ctx.fillRect(bx + 1, by + h - 2, Math.max(0, w - 2), 1);
    ctx.restore();
    // Crisp 1px anodized border
    traceRoundedRect(ctx, bx + 0.5, by + 0.5, w - 1, h - 1, r);
    ctx.strokeStyle = edge ?? chrome.edge;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();
    return { bg: p.panel, radius: r, ruleColor: p.line, ruleAlpha: 0.72, etchedRule: rgba(chrome.hi, p.dark ? 0.14 : 0.45) };
  }

  // ---- Skeuomorphism: Neo-Workstation ----
  if (design === 'neows' || philosophy === 'skeuomorphism') {
    const r = 2;
    const bg = mixHex(chrome.well, p.panel, p.dark ? 0.78 : 0.85);
    const barColor = edge ?? chrome.caution;
    ctx.save();
    ctx.shadowColor = p.dark ? 'rgba(0,0,0,0.56)' : 'rgba(0,0,0,0.18)';
    ctx.shadowBlur = 10;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 3;
    traceRoundedRect(ctx, bx, by, w, h, r);
    ctx.globalAlpha = 0.98;
    ctx.fillStyle = bg;
    ctx.fill();
    clearShadow(ctx);
    ctx.globalAlpha = 1;
    ctx.save();
    traceRoundedRect(ctx, bx + 0.5, by + 0.5, w - 1, h - 1, r);
    ctx.clip();
    if (!drawer) {
      ctx.fillStyle = barColor;
      ctx.fillRect(bx, by, w, 2.5);
      ctx.fillStyle = p.dark ? 'rgba(0,0,0,0.36)' : 'rgba(0,0,0,0.08)';
      ctx.fillRect(bx + 1, by + 2.5, w - 2, 1);
    } else if (edge) {
      ctx.fillStyle = edge;
      ctx.fillRect(bx + 1, by + 1, 2, h - 2);
    }
    ctx.restore();
    traceRoundedRect(ctx, bx + 0.5, by + 0.5, w - 1, h - 1, r);
    ctx.strokeStyle = chrome.edge;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();
    return { bg, radius: r, ruleColor: chrome.edge, ruleAlpha: 0.42 };
  }

  // ---- Flat Design: Precision Workstation ----
  if (design === 'precision') {
    const r = 2;
    ctx.save();
    ctx.globalAlpha = 1;
    traceRoundedRect(ctx, bx, by, w, h, r);
    ctx.fillStyle = p.panel;
    ctx.fill();
    if (edge) {
      ctx.save();
      traceRoundedRect(ctx, bx + 0.5, by + 0.5, w - 1, h - 1, r);
      ctx.clip();
      ctx.fillStyle = edge;
      ctx.fillRect(bx + 1, by + 1, 2, h - 2);
      ctx.restore();
    }
    traceRoundedRect(ctx, bx + 0.5, by + 0.5, w - 1, h - 1, r);
    ctx.strokeStyle = edge ?? chrome.edge;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();
    return { bg: p.panel, radius: r, ruleColor: p.line, ruleAlpha: 0.85 };
  }

  // ---- Flat Design: Avionics MFD ----
  if (design === 'avionics') {
    const r = 1;
    const accent = edge ?? p.ui;
    ctx.save();
    ctx.globalAlpha = 1;
    traceRoundedRect(ctx, bx, by, w, h, r);
    ctx.fillStyle = p.panel;
    ctx.fill();
    traceRoundedRect(ctx, bx + 0.5, by + 0.5, w - 1, h - 1, r);
    ctx.strokeStyle = chrome.edge;
    ctx.lineWidth = 1;
    ctx.stroke();
    if (!drawer) {
      ctx.fillStyle = accent;
      ctx.fillRect(bx + 0.5, by + 0.5, Math.max(0, w - 1), 2);
    }
    // 5px L-shaped MFD corner fiducial ticks on all 4 corners
    drawCornerTicks(ctx, bx, by, w, h, 5, accent, 0.95);
    ctx.restore();
    return { bg: p.panel, radius: r, ruleColor: chrome.edge, ruleAlpha: 0.48 };
  }

  // ---- Flat Design: Vellum Drafting ----
  if (design === 'vellum' || philosophy === 'flat') {
    const ink = edge ?? chrome.edge;
    ctx.save();
    // 3px solid 2D graphic offset shadow (14% text ink)
    ctx.fillStyle = rgba(p.text, 0.14);
    ctx.fillRect(bx + 3, by + 3, w, h);
    ctx.globalAlpha = 1;
    ctx.fillStyle = p.panel;
    ctx.fillRect(bx, by, w, h);
    ctx.strokeStyle = ink;
    ctx.lineWidth = 1;
    ctx.strokeRect(bx + 0.5, by + 0.5, w - 1, h - 1);
    // 4px interior drafting corner ticks
    drawCornerTicks(ctx, bx + 2, by + 2, Math.max(4, w - 4), Math.max(4, h - 4), 4, ink, 0.72);
    ctx.restore();
    return { bg: p.panel, radius: 0, ruleColor: chrome.edge, ruleAlpha: 0.45, ruleDash: [2, 2] };
  }

  // ---- Material Design: Material Paper & Material Surface ----
  if (design === 'material' || design === 'matcard' || philosophy === 'material') {
    const isCard = design === 'matcard';
    const r = isCard ? 6 : 8;
    const border = edge ?? mixHex(p.line, chrome.edge, isCard ? 0.42 : 0.34);
    ctx.save();
    // Ambient dp4 shadow pass
    ctx.shadowColor = p.dark ? 'rgba(0,0,0,0.46)' : 'rgba(0,0,0,0.12)';
    ctx.shadowBlur = isCard ? 16 : 20;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = isCard ? 5 : 6;
    traceRoundedRect(ctx, bx, by, w, h, r);
    ctx.globalAlpha = 0.99;
    ctx.fillStyle = p.panel;
    ctx.fill();
    // Key dp4 shadow pass
    ctx.shadowColor = p.dark ? 'rgba(0,0,0,0.54)' : 'rgba(0,0,0,0.16)';
    ctx.shadowBlur = 7;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 2.5;
    traceRoundedRect(ctx, bx, by, w, h, r);
    ctx.fill();
    clearShadow(ctx);
    ctx.globalAlpha = 1;
    if (isCard && !drawer) {
      ctx.save();
      traceRoundedRect(ctx, bx, by, w, h, r);
      ctx.clip();
      ctx.fillStyle = edge ?? p.ui;
      ctx.fillRect(bx, by, w, 2.5);
      ctx.restore();
    } else if (isCard && edge) {
      ctx.save();
      traceRoundedRect(ctx, bx, by, w, h, r);
      ctx.clip();
      ctx.fillStyle = edge;
      ctx.fillRect(bx, by, 2.5, h);
      ctx.restore();
    }
    traceRoundedRect(ctx, bx + 0.5, by + 0.5, w - 1, h - 1, r);
    ctx.strokeStyle = border;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();
    return { bg: p.panel, radius: r, ruleColor: p.line, ruleAlpha: 0.72 };
  }

  // ---- Neumorphism: Soft Extruded & Tactile Ceramic ----
  if (design === 'neumorph' || design === 'neupress' || philosophy === 'neumorphism') {
    const ceramic = design === 'neupress';
    const r = ceramic ? 5 : 10;
    const bg = neuSurfaceColor(p, chrome);
    const hiShadow = p.dark ? rgba(mixHex(chrome.hi, p.text, 0.16), ceramic ? 0.34 : 0.40) : (ceramic ? 'rgba(255,255,255,0.78)' : 'rgba(255,255,255,0.82)');
    const loShadow = p.dark ? 'rgba(0,0,0,0.70)' : rgba(p.text, ceramic ? 0.22 : 0.20);
    const halo = ceramic ? 16 : 24;
    ctx.save();
    // 1) Top-left opposing light shadow clipped to top-left half-plane so Pass #2's dark blur never muddies it
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(bx - halo, by - halo);
    ctx.lineTo(bx + w + halo, by - halo);
    ctx.lineTo(bx - halo, by + h + halo);
    ctx.closePath();
    ctx.clip();
    ctx.shadowColor = hiShadow;
    ctx.shadowBlur = ceramic ? 5 : 8;
    ctx.shadowOffsetX = ceramic ? -2 : -3;
    ctx.shadowOffsetY = ceramic ? -2 : -3;
    traceRoundedRect(ctx, bx, by, w, h, r);
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.restore();
    // 2) Bottom-right opposing depth shadow clipped to bottom-right half-plane
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(bx + w + halo, by - halo);
    ctx.lineTo(bx + w + halo, by + h + halo);
    ctx.lineTo(bx - halo, by + h + halo);
    ctx.closePath();
    ctx.clip();
    ctx.shadowColor = loShadow;
    ctx.shadowBlur = ceramic ? 7 : 12;
    ctx.shadowOffsetX = ceramic ? 3 : 5;
    ctx.shadowOffsetY = ceramic ? 3 : 5;
    traceRoundedRect(ctx, bx, by, w, h, r);
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.restore();
    // 3) Seamless unshadowed monolithic pillow body on top
    clearShadow(ctx);
    traceRoundedRect(ctx, bx, by, w, h, r);
    ctx.fillStyle = bg;
    ctx.fill();
    // Subtle inner bevel highlight on Tactile Ceramic (and soft top-left sheen on Soft Extruded)
    ctx.save();
    traceRoundedRect(ctx, bx + 1, by + 1, w - 2, h - 2, Math.max(1, r - 1));
    ctx.clip();
    ctx.strokeStyle = p.dark ? rgba(chrome.hi, ceramic ? 0.26 : 0.18) : (ceramic ? 'rgba(255,255,255,0.72)' : 'rgba(255,255,255,0.55)');
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(bx + 1.5, by + h - r); ctx.lineTo(bx + 1.5, by + r);
    ctx.moveTo(bx + r, by + 1.5); ctx.lineTo(bx + w - r, by + 1.5);
    ctx.stroke();
    if (ceramic && edge) {
      ctx.fillStyle = edge;
      ctx.fillRect(bx + 2, by + 4, 2, Math.max(2, h - 8));
    }
    ctx.restore();
    // Theme-safe hairline guard border
    traceRoundedRect(ctx, bx + 0.5, by + 0.5, w - 1, h - 1, r);
    ctx.strokeStyle = edge ?? rgba(chrome.edge, p.dark ? 0.44 : 0.36);
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();
    return { bg, radius: r, ruleColor: chrome.edge, ruleAlpha: 0.36, etchedRule: p.dark ? rgba(chrome.hi, 0.16) : 'rgba(255,255,255,0.45)' };
  }

  // ---- Modern Minimal: Soft Matte, Linear Slate & Swiss Hairline ----
  if (design === 'softmatte' || design === 'linear' || design === 'swiss' || philosophy === 'minimal') {
    const isSwiss = design === 'swiss';
    const isLinear = design === 'linear';
    const r = isSwiss ? 4 : isLinear ? 8 : 12;
    const rc = resolvedChromeForInfo(p, infoLook);
    const bg = isSwiss ? p.panel : mixHex(rc.face, p.panel, p.dark ? 0.35 : 0.45);
    const hairline = edge ?? (isSwiss
      ? rc.edge
      : (p.dark ? 'rgba(255,255,255,0.11)' : 'rgba(15,23,42,0.11)'));
    const rim = p.dark ? 'rgba(255,255,255,0.09)' : 'rgba(255,255,255,0.72)';
    ctx.save();
    if (!isSwiss) {
      ctx.shadowColor = p.dark ? 'rgba(0,0,0,0.52)' : 'rgba(15,23,42,0.12)';
      ctx.shadowBlur = isLinear ? 18 : 26;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = isLinear ? 6 : 10;
    }
    traceRoundedRect(ctx, bx, by, w, h, r);
    ctx.globalAlpha = 1;
    ctx.fillStyle = bg;
    ctx.fill();
    clearShadow(ctx);
    if (!isSwiss) {
      ctx.save();
      traceRoundedRect(ctx, bx + 0.5, by + 0.5, w - 1, h - 1, r);
      ctx.clip();
      ctx.fillStyle = rim;
      ctx.fillRect(bx + 1, by + 1, Math.max(0, w - 2), 1);
      ctx.restore();
    }
    traceRoundedRect(ctx, bx + 0.5, by + 0.5, w - 1, h - 1, r);
    ctx.strokeStyle = hairline;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();
    return { bg, radius: r, ruleColor: p.dark ? '#ffffff' : p.text, ruleAlpha: p.dark ? 0.09 : 0.10 };
  }

  // ---- Glassmorphism: Frosted Glass & Smoked Acrylic ----
  // Consume the OKLCH resolver's adaptive `glSurface`, `glBorder`, and `glRim` directly and keep
  // specular catchlights strictly to the 1px edges so worst-case backdrop contrast stays WCAG-safe.
  const acrylic = design === 'acrylic';
  const r = acrylic ? 5 : 10;
  const rc = resolvedChromeForInfo(p, infoLook);
  const rim = rc.glRim;
  const border = edge ?? rc.glBorder;
  ctx.save();
  ctx.shadowColor = p.dark ? 'rgba(0,0,0,0.58)' : 'rgba(15,23,42,0.22)';
  ctx.shadowBlur = acrylic ? 18 : 22;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = acrylic ? 6 : 8;
  traceRoundedRect(ctx, bx, by, w, h, r);
  ctx.fillStyle = rc.glSurface;
  ctx.fill();
  clearShadow(ctx);
  // Clipped 1px edge specular catchlight rims (+ 2px left accent rail on Smoked Acrylic)
  ctx.save();
  traceRoundedRect(ctx, bx + 0.5, by + 0.5, w - 1, h - 1, r);
  ctx.clip();
  ctx.fillStyle = rim;
  ctx.fillRect(bx + 1, by + 1, Math.max(0, w - 2), 1);
  ctx.fillRect(bx + 1, by + 2, 1, Math.max(0, h - 3));
  if (acrylic) {
    ctx.fillRect(bx + w - 2, by + 2, 1, Math.max(0, h - 3));
    ctx.fillStyle = edge ?? p.ui;
    ctx.fillRect(bx + 1, by + 1, 2, Math.max(0, h - 2));
  }
  ctx.restore();
  traceRoundedRect(ctx, bx + 0.5, by + 0.5, w - 1, h - 1, r);
  ctx.strokeStyle = border;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();
  return { bg: p.panel, radius: r, ruleColor: p.dark ? '#ffffff' : chrome.edge, ruleAlpha: p.dark ? 0.16 : 0.36 };
}

/** Marks that are not an exchange's, by the name a line has for them: said by the module that draws one, so a box knows none of them. */
export const ownMarks = new Map<string, (ctx: CanvasRenderingContext2D, x: number, y: number, size: number, p: Palette) => void>();
const drawMark = (ctx: CanvasRenderingContext2D, mark: string, x: number, y: number, p: Palette): void => {
  const own = ownMarks.get(mark); if (own) own(ctx, x, y, MARK.size + 2, p); else drawVenueMark(ctx, mark, x, y, MARK.size);
};

/** A line's bar (`InfoLine.share`): the part full and the rest pale, a gap between the two, neither ever too short to see. */
function paintShare(ctx: CanvasRenderingContext2D, x: number, mid: number, w: number, share: number, color: string): void {
  const tall = 8, part = share <= 0 ? 0 : share >= 1 ? w : Math.max(3, Math.min(w - 5, Math.round(share * w)));
  ctx.fillStyle = color;
  if (part > 0) { ctx.globalAlpha = 1; traceRoundedRect(ctx, x, mid - tall / 2, part, tall, 2); ctx.fill(); }
  if (part < w) { const from = part > 0 ? part + 2 : 0; ctx.globalAlpha = 0.3; traceRoundedRect(ctx, x + from, mid - tall / 2, w - from, tall, 2); ctx.fill(); }
  ctx.globalAlpha = 1;
}

/** Draw `lines` in a box beside (x, y), kept inside `bounds`. */
export function paintInfoBox(ctx: CanvasRenderingContext2D, lines: readonly InfoLine[], x: number, y: number, bounds: { x0: number; y0: number; x1: number; y1: number }, p: Palette, options: InfoOptions = {}): InfoRect | null {
  if (!lines.length) return null;
  const monoHeader = usesMonoHeader(activeInfoLook());
  ctx.save(); ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
  const { rows, width, height: h } = layoutInfo((text, bold, kind) => { ctx.font = fontOf(bold, kind, monoHeader); return ctx.measureText(text).width; }, lines, options.wrapAt);
  const w = Math.max(width, options.minW ?? 0), { pad, lineH } = INFO;
  const gap = options.gap ?? 14;
  let bx = options.at ? options.at.x : x + gap; if (!options.at && bx + w > bounds.x1) bx = x - gap - w;
  bx = Math.max(bounds.x0 + 2, Math.min(bx, bounds.x1 - w - 2));
  const placement = options.placement ?? 'center';
  const wanted = options.at ? options.at.y : placement === 'down' ? y + 14 : placement === 'up' ? y - 14 - h : y - h / 2;
  const by = Math.max(bounds.y0 + 2, Math.min(wanted, bounds.y1 - h - 2));
  const surface = paintInfoSurface(ctx, bx, by, w, h, p, options.edge);
  const mutedInk = surface.mutedColor ?? p.muted;
  const pick = options.pick ?? ((c: InfoColor): string => c === 'above' ? p.ask : c === 'below' ? p.bid : c === 'buy' ? p.candleUp : c === 'sell' ? p.candleDown : c === 'muted' ? mutedInk : p.text);
  let top = by + pad / 2;
  for (const row of rows) {
    if (row.rule) {
      const ry = Math.round(top + 2) + 0.5;
      ctx.globalAlpha = surface.ruleAlpha; ctx.strokeStyle = surface.ruleColor; ctx.lineWidth = 1;
      if (surface.ruleDash && typeof ctx.setLineDash === 'function') ctx.setLineDash([...surface.ruleDash]);
      ctx.beginPath(); ctx.moveTo(bx + pad, ry); ctx.lineTo(bx + w - pad, ry); ctx.stroke();
      if (surface.ruleDash && typeof ctx.setLineDash === 'function') ctx.setLineDash([]);
      if (surface.etchedRule) {
        ctx.globalAlpha = 1; ctx.strokeStyle = surface.etchedRule;
        ctx.beginPath(); ctx.moveTo(bx + pad, ry + 1); ctx.lineTo(bx + w - pad, ry + 1); ctx.stroke();
      }
      ctx.globalAlpha = 1; top += INFO.rule;
    }
    const mid = top + lineH / 2;
    if (row.share !== undefined) { paintShare(ctx, bx + pad, mid, w - 2 * pad, row.share, pick(row.color)); top += lineH; continue; }
    // A mark goes first on its line, and the line's first text after it.
    const indent = row.mark ? MARK.room : 0;
    if (row.mark) drawMark(ctx, row.mark, bx + pad + MARK.size / 2, mid, p);
    if (row.runs) {
      let rx = bx + pad; ctx.textAlign = 'left';
      for (const run of row.runs) {
        if (run.mark) { drawMark(ctx, run.mark, rx + MARK.size / 2, mid, p); rx += MARK.room; }
        ctx.font = fontOf(run.bold ?? row.bold, run.value ? 'value' : 'plain'); ctx.fillStyle = pick(run.color ?? row.color); ctx.fillText(run.text, rx, mid);
        rx += ctx.measureText(run.text).width;
      }
    } else if (row.label !== undefined) {
      ctx.font = fontOf(false, 'label'); ctx.fillStyle = mutedInk; ctx.textAlign = 'left'; ctx.fillText(row.label, bx + pad + indent, mid);
      ctx.font = fontOf(row.bold, 'value'); ctx.fillStyle = pick(row.color); ctx.textAlign = 'right'; ctx.fillText(row.text, bx + w - pad, mid);
    } else {
      ctx.font = fontOf(row.bold, 'plain', monoHeader); ctx.fillStyle = pick(row.color); ctx.textAlign = 'left'; ctx.fillText(row.text, bx + pad + indent, mid);
    }
    top += lineH;
  }
  ctx.restore();
  return { x: bx, y: by, w, h };
}
