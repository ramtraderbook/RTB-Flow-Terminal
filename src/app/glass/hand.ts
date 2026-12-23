/**
 * The rings a pointer sends over the glass (Karl, 2026-12-23, of the Design Studio's miniature: "I really like the effect on the mini map when
 * hovering over the top toolbar and the bottom ... I want that same effect on the main screen as well as default"). Numbers only: the page's
 * glass (glass/ui-glass.ts) and the miniature (look-preview-waves.ts) keep their rings here and draw them alike, so what the Studio shows is
 * what the page does.
 *
 * A pointer moving over the glass drops a ring every few pixels of its way and a press a stronger one; each runs out as a crisp crest with a
 * soft halo and a second, fainter ripple behind it, in the text's colour: it is the person's, never an order's, which are a buy's or a sell's.
 */

/** `rings`: the rings above. `wake`: the fine line a finger draws through water (glass/touch.ts). `off`: the glass does not answer the pointer. */
export type HandStyle = 'rings' | 'wake' | 'off';
export const HAND_STYLES: readonly HandStyle[] = ['rings', 'wake', 'off'];

/** Strength and reach are 0 to 100; 50 is the look the miniature had before there was a setting. */
export interface HandSettings { style: HandStyle; strength: number; reach: number }
export const HAND_DEFAULTS: Readonly<HandSettings> = Object.freeze({ style: 'rings', strength: 50, reach: 50 });

const slider = (v: unknown, own: number): number => typeof v === 'number' && Number.isFinite(v) ? Math.min(100, Math.max(0, Math.round(v))) : own;

/** The settings as saved, whatever was saved. */
export function readHand(raw: unknown): HandSettings {
  const r = (raw !== null && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof HandSettings, unknown>>;
  return {
    style: HAND_STYLES.includes(r.style as HandStyle) ? r.style as HandStyle : HAND_DEFAULTS.style,
    strength: slider(r.strength, HAND_DEFAULTS.strength),
    reach: slider(r.reach, HAND_DEFAULTS.reach),
  };
}
export const sameHand = (a: HandSettings, b: HandSettings): boolean => a.style === b.style && a.strength === b.strength && a.reach === b.reach;

/** Half as strong at 0, twice at 100. */
export const handGain = (strength: number): number => 2 ** ((strength - 50) / 50);
/** Half as far at 0, twice at 100: a ring's height fades this much slower, its speed is always the same. */
export const handReach = (reach: number): number => 2 ** ((reach - 50) / 50);

/** How fast a ring runs (CSS px a ms), how fast its height fades at reach 50 (ms), its first radius, and the height it is gone at. */
export const HAND_SPEED = 0.24, HAND_FADE_MS = 340, HAND_R0 = 3, HAND_GONE = 0.02;
/** The most rings at once: the shaders' loops are this long, and a flick across the page never fills the screen with them. */
export const HAND_MAX = 16;
/** How far the pointer moves between two rings (CSS px). */
export const HAND_STEP = 12;
/** A ring from a moving pointer: its height at the least move, for each px since the last ring, at most; and a press's. */
const MOVE_AMP = 0.2, MOVE_GAIN = 0.006, MOVE_MAX = 0.42, PRESS_AMP = 0.7;

interface Ring { x: number; y: number; amp: number; at: number }
/** A ring as drawn: its centre, radius (CSS px) and height now. */
export interface HandRing { x: number; y: number; r: number; env: number }

/** The rings under way, and where the pointer dropped the last one. */
export class HandRings {
  #rings: Ring[] = [];
  #from: { x: number; y: number; at: number } | null = null;
  #set: HandSettings = { ...HAND_DEFAULTS };

  get settings(): HandSettings { return this.#set; }
  set settings(s: HandSettings) { this.#set = { ...s }; if (s.style === 'off') this.clear(); }

  #fade(): number { return HAND_FADE_MS * handReach(this.#set.reach); }
  /** How long the strongest ring of a moving pointer is seen (ms). */
  #life(): number { return this.#fade() * Math.log(MOVE_MAX / HAND_GONE); }

  /** The pointer is at (`x`, `y`): true when that dropped a ring. */
  move(x: number, y: number, now: number): boolean {
    const from = this.#from;
    if (!from) { this.#from = { x, y, at: now }; return false; }
    const px = Math.hypot(x - from.x, y - from.y);
    // As many as can be seen at once and no more, evenly: dropping the oldest early would show as rings that vanish.
    if (px < HAND_STEP || now - from.at < this.#life() / (HAND_MAX - 1)) return false;
    this.#from = { x, y, at: now };
    this.#add({ x, y, amp: Math.min(MOVE_MAX, MOVE_AMP + px * MOVE_GAIN), at: now });
    return true;
  }
  press(x: number, y: number, now: number): void { this.#add({ x, y, amp: PRESS_AMP, at: now }); }
  /** The pointer left the glass: it starts anew where it comes back. */
  lift(): void { this.#from = null; }
  clear(): void { this.#rings.length = 0; this.#from = null; }
  #add(r: Ring): void { if (this.#set.style === 'off') return; this.#rings.push(r); if (this.#rings.length > HAND_MAX) this.#rings.shift(); }

  /** The rings to draw now, the oldest first; those that are gone are dropped. */
  drawn(now: number): HandRing[] {
    const fade = this.#fade(), gain = handGain(this.#set.strength), out: HandRing[] = [];
    this.#rings = this.#rings.filter(r => {
      const age = Math.max(0, now - r.at), h = r.amp * Math.exp(-age / fade);
      if (h < HAND_GONE) return false;
      // The last of it eases to nothing, so a ring is never seen to go out.
      out.push({ x: r.x, y: r.y, r: HAND_R0 + age * HAND_SPEED, env: gain * h * Math.min(1, (h - HAND_GONE) / HAND_GONE) });
      return true;
    });
    return out;
  }
  alive(now: number): boolean { return this.#rings.length > 0 && this.drawn(now).length > 0; }
}

/**
 * The rings' ink at a pixel, 0 to 1 (`handInk(cssPx)`): each one's crest (1.75 px), halo (7.5 px) and trailing ripple 13 px behind it. The same
 * weights as the miniature draws its strokes with. `hand` is (x, y, radius, height).
 */
export const HAND_GLSL = `
uniform vec4 hand[${HAND_MAX}]; uniform int hands;
float handInk(vec2 p, float bright) {
  float ink = 0.0;
  for (int i = 0; i < ${HAND_MAX}; i++) {
    if (i >= hands) break;
    vec4 h = hand[i]; float d = distance(p, h.xy) - h.z;
    if (d > 9.0 || d < -22.0) continue;
    float a = 0.36 * exp(-d * d / 1.3) + 0.12 * exp(-d * d / 14.0);
    if (h.z > 18.0) a += 0.18 * exp(-(d + 13.0) * (d + 13.0) / 0.7);
    ink = 1.0 - (1.0 - ink) * (1.0 - min(a * h.w * bright, 1.0));
  }
  return ink;
}
// Where the rings cross a bar's edge it lights up along some 50 px, split CSS px apart in warm, plain and cool light: x, y, z their share.
vec3 handEdge(vec2 p, float bright, float split) {
  vec3 dim = vec3(1.0);
  for (int i = 0; i < ${HAND_MAX}; i++) {
    if (i >= hands) break;
    vec4 h = hand[i]; float d = distance(p, h.xy) - h.z;
    if (abs(d) > 60.0) continue;
    vec3 e = vec3(d + split, d, d - split);
    dim *= 1.0 - min(vec3(0.52, 1.0, 0.52) * exp(-e * e / 480.0) * h.w * bright, vec3(0.9));
  }
  return 1.0 - dim;
}`;
