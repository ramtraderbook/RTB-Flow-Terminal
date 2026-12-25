import type { StripeStyle } from '../../look.ts';
import { huePreservingInk } from '../../colour.ts';
import { resolveChrome, type SurfaceMaterial } from '../../chrome-profile.ts';
import { resolveLook, type LookSettings } from '../../look.ts';
import { paletteOf } from '../../theme.ts';
import { GLASS } from '../argus-lamps.ts';
import { DISPLAYS } from './kinds.ts';
import { canvasOf, contextOf, type Ctx, type Display, type Face, type Inks, type Room } from './kit.ts';

/** A stripe of one kind and size: what stands still is drawn once and kept, and the words are laid out once and then only moved. It has no canvas to show and no clock; who has them asks it to draw. */
export class StripePainter {
  readonly #display: Display; readonly #ground: HTMLCanvasElement; #face: Face | null = null; #said: unknown = null; #was: unknown = null;
  constructor(readonly kind: StripeStyle, private room: Room, private inks: Inks) { this.#display = DISPLAYS[kind]; this.#ground = canvasOf(room.w, room.h); this.#display.ground(contextOf(this.#ground), room, inks); }
  /** How long something new takes to come in (ms). */
  get run(): number { return this.#display.run; }
  /** `anew`: other words than before, which those give way to; else only the lamp may be another. */
  say(face: Face, anew = true): void { if (anew || this.#said === null) { this.#was = this.#said; this.#said = this.#display.lay(face, this.room, this.inks); } this.#face = face; }
  /** Two moments of its way in with the same step look alike. */
  step(at: number): number { return this.#said === null ? 1 : this.#display.step?.(this.#said, at, this.room) ?? at; }
  draw(x: Ctx, at: number): void {
    x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, this.room.w, this.room.h); x.drawImage(this.#ground, 0, 0); if (!this.#face) return;
    this.#display.draw(x, this.#said, this.#was, at, this.room); this.#display.more(x, this.#face.lamp, this.room, this.inks); if (at >= 1) this.#was = null;
  }
}

/** The colours a kind of stripe has in a theme: on a display of its own lifted as far as its dark glass needs; without one (plain) those of the bar's own words. */
export function inksOf(kind: StripeStyle, theme: string, look: LookSettings, material: SurfaceMaterial): Inks {
  const p = paletteOf(theme), chrome = resolveChrome(p, resolveLook(p, look), material), plain = kind === 'plain', on = (ink: string): string => huePreservingInk(ink, [GLASS], 5.5);
  return { up: plain ? chrome.bidInk : on(p.bid), down: plain ? chrome.askInk : on(p.ask), text: p.text, muted: p.muted, warning: chrome.caution, dark: p.dark, font: FONT };
}
const FONT = 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
