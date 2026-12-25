import { BEFORE, PITCH, TONES } from '../argus-lamps.ts';
import { canvasOf, contextOf, glowing, lampAt, windowOf, type Display } from './kit.ts';
import { ARROW, FULL, beforeOf, columnsIn, leftOf, points, print, textIn } from './points.ts';

/** The ticker of a trading floor: square lamps on black, and the whole line in the colour of the side it tells of. A warning is a lit block with dark letters. It runs in from the right, faster than the round lamps. */
const RUN = 2_200;
const placeOf = (columns: number, at: number): number => Math.max(0, columns - Math.floor(at * columns));
export const TICKER: Display<HTMLCanvasElement> = {
  run: RUN,
  ground(x, room) { windowOf(x, room, '#020202', ['#0b0b0b', '#060606', '#040404'], '#ffffff0f'); if (PITCH * room.r >= 3) { x.fillStyle = '#ffffff0d'; points(x, Array.from({ length: columnsIn(room) }, () => FULL), 0, room, leftOf(room)); } },
  lay(face, room, inks) {
    const { h, r } = room, p = PITCH * r, text = textIn(face, room), before = BEFORE + beforeOf(face), c = canvasOf((before + text.wide + BEFORE) * p, h), x = contextOf(c), inverted = face.tone === 'warning';
    x.fillStyle = face.arrow ? inks[face.arrow] : face.tone === 'idle' ? '#80642f' : TONES[face.tone]; if (inverted) { points(x, Array.from({ length: before + text.wide + BEFORE }, () => FULL), 0, room); x.fillStyle = '#1a0f00'; } if (face.arrow) points(x, ARROW[face.arrow], BEFORE, room); if ('columns' in text) points(x, text.columns, before, room); else print(x, text.print, before * p, room);
    return glowing(c, r, 1.8, face.tone === 'idle' || inverted ? 0 : 0.55);
  },
  step: (_said, at, room) => placeOf(columnsIn(room), at),
  draw(x, strip, _was, at, room) { const p = PITCH * room.r, n = columnsIn(room); x.save(); x.beginPath(); x.rect(leftOf(room), 0, n * p, room.h); x.clip(); x.drawImage(strip, leftOf(room) + Math.round(placeOf(n, at) * p), 0); x.restore(); },
  more(x, lit, room) { lampAt(x, room, lit ? TONES.news : null, '#141414', '#242424'); },
};
