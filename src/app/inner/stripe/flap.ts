import { RIM, LAMP_ROOM, canvasOf, clamp, contextOf, lampAt, longest, windowOf, type Display, type Face, type Room, type Tone } from './kit.ts';

/**
 * A split-flap board, as in a station's hall: every letter on a flap of its own that is cut across its middle, blank flaps to the end of the row. What is new is
 * not pushed in: each cell turns over a few letters until it has reached its own. The letters are the page's own type, so it writes every language.
 */
/** From one flap to the next (CSS px), where the letters are as wide as they are high, and where they are not. */
const PITCH = 11, WIDE = 16;
const RUN = 1_500, FLIP = 88, STAGGER = 14;
const INK: Readonly<Record<Tone, string>> = { news: '#f6f2e7', warning: '#ffcf24', idle: '#8e9193' };
const SQUARE = /[\u1100-\u11ff\u2e80-\u9fff\uac00-\ud7af\uff00-\uffef]/;

/** A row of flaps `n` long, `pitch` device pixels from one to the next; '' is a blank one. `up`, `down`: the flap with the arrow. */
interface Row { readonly cells: readonly string[]; readonly pitch: number; readonly flap: (cell: string) => HTMLCanvasElement }

const pitchOf = (text: string, r: number): number => Math.floor((SQUARE.test(text) ? WIDE : PITCH) * r);
/** How many flaps there are of the width that `text` asks for. */
export const flapsOf = (text: string, wide: number, r = 1): number => Math.floor((wide - 2 * RIM - LAMP_ROOM) * r / pitchOf(text, r));
/** The longest of the texts there are flaps enough for. Two blank flaps, or one where there is no room for two, stand for the dot between its parts: cut across its middle it would read as a minus. An arrow has a flap of its own and a blank one after it. */
export const flapText = (face: Pick<Face, 'words' | 'arrow'>, wide: number, r = 1): string => longest(face.words.flatMap(text => ['  ', ' '].map(blank => text.replaceAll(' · ', blank))), text => [...text].length + (face.arrow ? 2 : 0) <= flapsOf(text, wide, r));

/** A flap with what stands on it, cut across its middle. */
function flap(cell: string, tone: Tone, w: number, h: number, r: number, side: { readonly up: string; readonly down: string }): HTMLCanvasElement {
  const c = canvasOf(w, h), x = contextOf(c), mid = Math.round(h / 2), arrow = cell === 'up' || cell === 'down' ? cell : null, sign = /^[+−–-]$/.test(cell), body = x.createLinearGradient(0, 0, 0, h);
  if (arrow) { body.addColorStop(0, side[arrow]); body.addColorStop(1, side[arrow]); } else { body.addColorStop(0, '#34373a'); body.addColorStop(0.5, '#292c2e'); body.addColorStop(0.5, '#222426'); body.addColorStop(1, '#2b2e30'); }
  x.fillStyle = body; x.beginPath(); x.roundRect(0, 0, w, h, r); x.fill();
  if (arrow) {
    const wide = Math.min(w * 0.36, 4 * r), high = 3.4 * r, s = arrow === 'up' ? -1 : 1; x.fillStyle = '#0c0e0f'; x.beginPath(); x.moveTo(w / 2 - wide, h / 2 - s * high); x.lineTo(w / 2 + wide, h / 2 - s * high); x.lineTo(w / 2, h / 2 + s * high); x.closePath(); x.fill();
  }
  const letter = (): void => {
    const square = SQUARE.test(cell); x.font = `${square ? 600 : 700} ${(square ? 13 : 14.5) * r}px "Helvetica Neue", Helvetica, Arial, "Segoe UI", system-ui, sans-serif`; x.fillStyle = INK[tone]; x.textAlign = 'center'; x.textBaseline = 'alphabetic';
    const m = x.measureText(cell), cap = x.measureText(square ? cell : 'H'), squeeze = Math.min(1, (w - 1.6 * r) / Math.max(1, m.actualBoundingBoxLeft + m.actualBoundingBoxRight)), high = cap.actualBoundingBoxAscent - (square ? cap.actualBoundingBoxDescent : 0);
    x.setTransform(squeeze, 0, 0, 1, w / 2, 0); x.fillText(cell, 0, Math.round(h / 2 + high / 2)); x.setTransform(1, 0, 0, 1, 0, 0);
  };
  if (cell && !arrow && !sign) letter();
  // The cut, with the light on the lower flap's edge, and the two pins it turns on.
  const cut = Math.max(1, Math.round(0.8 * r)); x.fillStyle = arrow ? '#0000008c' : '#0a0b0c'; x.fillRect(0, mid - Math.floor(cut / 2), w, cut);
  if (r >= 1.5) { x.fillStyle = '#ffffff1a'; x.fillRect(0, mid - Math.floor(cut / 2) + cut, w, Math.max(1, Math.round(r / 3))); x.fillStyle = '#0a0b0c'; const pin = 1.6 * r; x.fillRect(0, mid - pin, r * 0.8, 2 * pin); x.fillRect(w - r * 0.8, mid - pin, r * 0.8, 2 * pin); }
  // The bar of a sign lies in the cut, which would make a plus a division and hide a minus: signs stand whole, over it.
  if (sign) letter();
  return c;
}

const sizeOf = ({ h, r }: Room, pitch: number): { readonly w: number; readonly h: number; readonly top: number } => { const top = Math.round(2 * r); return { w: pitch - Math.max(1, Math.round(r)), h: h - 2 * top, top }; };
/** The same letters each time, so that a picture of it is the same twice. */
const chance = (i: number, k: number): number => { const s = Math.sin((i + 1) * 12.9898 + k * 78.233) * 43758.5453; return s - Math.floor(s); };

export const FLAP: Display<Row> = {
  run: RUN,
  ground(x, room) { windowOf(x, room, '#020202', ['#0d0e0f', '#0b0c0d', '#0b0c0d'], '#ffffff0d'); },
  lay(face, room, inks) {
    const { wide, r } = room, text = flapText(face, wide, r), pitch = pitchOf(text, r), n = flapsOf(text, wide, r), cells = [...(face.arrow ? [face.arrow, ' '] : []), ...text].slice(0, n).map(c => c === ' ' ? '' : c), size = sizeOf(room, pitch), made = new Map<string, HTMLCanvasElement>();
    return { cells: [...cells, ...Array.from({ length: n - cells.length }, () => '')], pitch, flap: cell => { let c = made.get(cell); if (!c) made.set(cell, c = flap(cell, face.tone, size.w, size.h, r, inks)); return c; } };
  },
  draw(x, said, was, at, room) {
    const { r } = room, { pitch, cells } = said, { w, h, top } = sizeOf(room, pitch), mid = Math.round(h / 2), from = was?.pitch === pitch ? was.cells : [], pool = cells.filter(c => c.length === 1), now = at * RUN;
    cells.forEach((cell, i) => {
      const left = Math.round(RIM * r) + Math.max(1, Math.round(r)) + i * pitch, old = from[i] ?? '', turns = at >= 1 || (old === cell && was?.flap(old) === said.flap(cell)) || (!old && !cell) ? 0 : 3 + Math.floor(chance(i, 0) * 4), t = (now - i * STAGGER) / FLIP;
      if (t >= turns || !turns) { x.drawImage(said.flap(cell), left, top); return; }
      const k = Math.max(0, Math.floor(t)), of = (n: number): HTMLCanvasElement => n <= 0 ? was && was.pitch === pitch ? was.flap(old) : said.flap('') : n >= turns ? said.flap(cell) : said.flap(pool.length ? pool[Math.floor(chance(i, n) * pool.length)]! : ''), before = of(k), after = of(k + 1);
      if (t < 0) { x.drawImage(before, left, top); return; }
      // The upper half falls over the cut: first it still shows what was, then its back shows the foot of what comes.
      const fall = Math.cos((t - k) * Math.PI), high = Math.max(1, Math.round(mid * Math.abs(fall))); x.drawImage(after, 0, 0, w, mid, left, top, w, mid); x.drawImage(before, 0, mid, w, h - mid, left, top + mid, w, h - mid);
      if (fall > 0) x.drawImage(before, 0, 0, w, mid, left, top + mid - high, w, high); else x.drawImage(after, 0, mid, w, h - mid, left, top + mid, w, Math.min(high, h - mid));
      x.fillStyle = `rgba(0, 0, 0, ${(0.35 * clamp(1 - Math.abs(fall))).toFixed(3)})`; x.fillRect(left, fall > 0 ? top + mid - high : top + mid, w, high);
    });
  },
  more(x, lit, room) { lampAt(x, room, lit ? '#ffcf24' : null, '#17191a', '#2a2d2f'); },
};
