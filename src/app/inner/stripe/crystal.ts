import { BEFORE, PITCH } from '../argus-lamps.ts';
import { huePreservingInk } from '../../colour.ts';
import { RIM, LAMP_ROOM, canvasOf, clamp, contextOf, round, windowOf, type Display, type Inks } from './kit.ts';
import { ARROW, FULL, beforeOf, columnsIn, leftOf, points, print, textIn } from './points.ts';

/**
 * A liquid crystal display, as on an instrument or a pocket calculator: dark points on a lit grey-green ground, each with a thin shadow under it, for they
 * stand a little in front of the light. A warning stands inverted, light on a dark block. Crystals turn slowly: what is new darkens from left to right.
 */
const RUN = 1_400, SWEEP = 850, TURN = 420, LEAVE = 260;
/** The lit ground at its top, middle and foot, by day and, less bright, beside a dark theme; and the crystals. */
const GROUND = { day: ['#ccd6b6', '#c3cfab', '#bbc8a1'], night: ['#a3b08c', '#99a782', '#909e79'] } as const, INK = '#10170f', DARKEST = 0.95, IDLE = 0.62;
const groundOf = (inks: Inks): readonly [string, string, string] => GROUND[inks.dark ? 'night' : 'day'];

interface Said { readonly strip: HTMLCanvasElement; readonly strength: number }

export const CRYSTAL: Display<Said> = {
  run: RUN,
  ground(x, room, inks) {
    windowOf(x, room, inks.dark ? '#0c0f0a' : '#4b5244', groundOf(inks), '#10170f47', '#ffffff29'); 
    // Every point there is, just to be seen in the light; where a point is two by two pixels they would only be a veil.
    if (PITCH * room.r >= 3) { x.fillStyle = '#10170f0d'; points(x, Array.from({ length: columnsIn(room) }, () => FULL), 0, room, leftOf(room)); }
  },
  lay(face, room, inks) {
    const { h, r } = room, p = PITCH * r, before = BEFORE + beforeOf(face), ground = groundOf(inks), text = textIn(face, room), inverted = face.tone === 'warning', wide = columnsIn(room) * p, c = canvasOf(wide, h), x = contextOf(c), ink = canvasOf(wide, h), q = contextOf(ink);
    if (face.arrow) { q.fillStyle = huePreservingInk(inks[face.arrow], [ground[2]], 4.6); points(q, ARROW[face.arrow], BEFORE, room); }
    q.fillStyle = inverted ? ground[1] : INK; if ('columns' in text) points(q, text.columns, before, room); else print(q, text.print, before * p, room);
    if (inverted) { x.fillStyle = INK; x.fillRect(0, RIM * r, Math.min(wide, (before + text.wide + BEFORE) * p), h - 2 * RIM * r); }
    else if (r >= 1.5) { x.globalAlpha = 0.18; x.drawImage(ink, Math.round(0.6 * r), Math.round(0.6 * r)); x.globalAlpha = 1; }
    x.drawImage(ink, 0, 0); return { strip: c, strength: face.tone === 'idle' ? IDLE : DARKEST };
  },
  draw(x, said, was, at, room) {
    const { h, r } = room, left = leftOf(room), now = at * RUN; if (at >= 1) { x.globalAlpha = said.strength; x.drawImage(said.strip, left, 0); x.globalAlpha = 1; return; }
    if (was && now < LEAVE) { x.globalAlpha = was.strength * (1 - now / LEAVE); x.drawImage(was.strip, left, 0); }
    const wide = said.strip.width, slice = 6 * PITCH * r, n = Math.ceil(wide / slice);
    for (let i = 0; i < n; i++) { const dark = clamp((now - LEAVE / 2 - i / n * SWEEP) / TURN); if (dark <= 0) break; const from = Math.round(i * slice), to = Math.min(wide, Math.round((i + 1) * slice)); if (to <= from) break; x.globalAlpha = said.strength * dark * dark * (3 - 2 * dark); x.drawImage(said.strip, from, 0, to - from, h, left + from, 0, to - from, h); }
    x.globalAlpha = 1;
  },
  more(x, lit, { w, h, r }) { x.fillStyle = lit ? INK : '#10170f1a'; round(x, w - (RIM + LAMP_ROOM / 2) * r, h / 2, 3.4 * r); },
};
