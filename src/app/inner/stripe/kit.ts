/**
 * What the displays of the stripe in the bottom bar (argus-stripe.ts) are made of. A display is told what to say, lays out the longest of the texts that
 * fits, and draws it at any moment of its way in; the stripe draws it once more when it has arrived and then leaves it alone. Every length in here is in the
 * device's own pixels, `r` of them to one of the page's, so that nothing is blurred by being scaled.
 */
export type Ctx = CanvasRenderingContext2D;
/** `wide`: the width in the page's own pixels, which rounding `w` to whole pixels does not change. */
export interface Room { readonly w: number; readonly h: number; readonly r: number; readonly wide: number }

export type Tone = 'news' | 'warning' | 'idle';
export interface Face {
  /** The same in several lengths, the fullest first: the first that fits is shown. In capitals; `plain`: as one writes them. */
  readonly words: readonly string[]; readonly plain: readonly string[];
  readonly arrow: 'up' | 'down' | null; readonly tone: Tone;
  /** Something else happened that it does not say. */
  readonly lamp: boolean;
}
/** The theme's colours: of buying and of selling, and what the words of the bar are written in and with. */
export interface Inks { readonly up: string; readonly down: string; readonly text: string; readonly muted: string; readonly warning: string; readonly font: string; readonly dark: boolean }

/** `S`: the words as a display has laid them out. */
export interface Display<S = unknown> {
  /** How long something new takes to come in (ms). */
  readonly run: number;
  /** All that stands still behind the words, on an empty canvas. */
  ground(x: Ctx, room: Room, inks: Inks): void;
  lay(face: Face, room: Room, inks: Inks): S;
  /** The words `at` of their way in (0 to 1), where `was` stood before them. */
  draw(x: Ctx, said: S, was: S | null, at: number, room: Room): void;
  /** Where a moment looks as the one before it did, both give the same number: it is not drawn again. */
  step?(said: S, at: number, room: Room): number;
  /** The lamp at the right end. */
  more(x: Ctx, lit: boolean, room: Room, inks: Inks): void;
}
/** Which of the page's pixels a stripe keeps for its rim and, at its right end, for the lamp. */
export const RIM = 1, LAMP_ROOM = 20;

export const canvasOf = (w: number, h: number): HTMLCanvasElement => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h)); return c; };
export const contextOf = (c: HTMLCanvasElement): Ctx => c.getContext('2d')!;
export const round = (x: Ctx, cx: number, cy: number, radius: number): void => { x.beginPath(); x.arc(cx, cy, radius, 0, Math.PI * 2); x.fill(); };
export const clamp = (v: number): number => Math.max(0, Math.min(1, v));

/** A rim and, inside it, a window whose colour runs from its top over its middle to its foot; a hairline of light along the top edge, a dark one along the foot. */
export function windowOf(x: Ctx, { w, h, r }: Room, rim: string, [top, middle, foot]: readonly [string, string, string], light = 'rgba(255, 255, 255, .075)', dark = 'rgba(0, 0, 0, .6)'): void {
  const box = (inset: number, radius: number): void => { x.beginPath(); x.roundRect(inset, inset, w - 2 * inset, h - 2 * inset, radius); x.fill(); };
  x.fillStyle = rim; box(0, 2 * r); const smoke = x.createLinearGradient(0, r, 0, h - r); smoke.addColorStop(0, top); smoke.addColorStop(0.5, middle); smoke.addColorStop(1, foot); x.fillStyle = smoke; box(RIM * r, 1.5 * r);
  x.fillStyle = light; x.fillRect(2 * r, r, w - 4 * r, r); x.fillStyle = dark; x.fillRect(2 * r, h - 2 * r, w - 4 * r, r);
}
/** A round lamp behind a lens at the right end. */
export function lampAt(x: Ctx, { w, h, r }: Room, lit: string | null, well = '#151a16', off = '#262b27'): void {
  const at = w - (RIM + LAMP_ROOM / 2) * r; x.fillStyle = well; round(x, at, h / 2, 3.8 * r); x.fillStyle = lit ?? off;
  if (lit) { x.shadowColor = lit; x.shadowBlur = 6 * r; } round(x, at, h / 2, 3 * r); x.shadowBlur = 0; x.fillStyle = `rgba(255, 255, 255, ${lit ? 0.9 : 0.16})`; round(x, at - 0.9 * r, h / 2 - 0.9 * r, 0.8 * r);
}
/** What was drawn, with a glow round it: `spread` of the page's pixels wide and `strength` strong. */
export function glowing(plain: HTMLCanvasElement, r: number, spread: number, strength: number): HTMLCanvasElement {
  const c = canvasOf(plain.width, plain.height), x = contextOf(c); if (strength) { x.globalAlpha = strength; x.filter = `blur(${spread * r}px)`; x.drawImage(plain, 0, 0); x.filter = 'none'; x.globalAlpha = 1; } x.drawImage(plain, 0, 0); return c;
}
/** The first of the texts that `fits`, else the last. */
export const longest = (texts: readonly string[], fits: (text: string) => boolean): string => texts.find(fits) ?? texts.at(-1) ?? '';
