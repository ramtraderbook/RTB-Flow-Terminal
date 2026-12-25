import { RIM, LAMP_ROOM, canvasOf, clamp, contextOf, longest, round, type Display, type Face, type Inks } from './kit.ts';

/** No display at all: the words in the page's own type and colours, straight on the bar, as its other words are. What is new rises a little and is there. */
const RUN = 320, SIZE = 12.5, ARROW = 14, LEFT = 8;
const fontOf = (inks: Inks, strong: boolean, r = 1): string => `${strong ? 650 : 500} ${SIZE * r}px ${inks.font}`;
export const plainText = (face: Pick<Face, 'plain' | 'arrow'>, wide: number, measure: (text: string) => number): string => longest(face.plain, text => measure(text) <= wide - LEFT - LAMP_ROOM - RIM - (face.arrow ? ARROW : 0));

export const PLAIN: Display<HTMLCanvasElement> = {
  run: RUN,
  ground() { /* the bar itself */ },
  lay(face, { w, h, r, wide }, inks) {
    const c = canvasOf(w, h), x = contextOf(c), strong = face.tone !== 'idle', measure = (text: string): number => { x.font = fontOf(inks, strong); return x.measureText(text).width; }, text = plainText(face, wide, measure);
    let left = LEFT * r; if (face.arrow) { const s = face.arrow === 'up' ? -1 : 1, y = h / 2 + 0.3 * r; x.fillStyle = inks[face.arrow]; x.beginPath(); x.moveTo(left, y - s * 3.2 * r); x.lineTo(left + 9 * r, y - s * 3.2 * r); x.lineTo(left + 4.5 * r, y + s * 3.4 * r); x.closePath(); x.fill(); left += ARROW * r; }
    x.fillStyle = face.tone === 'warning' ? inks.warning : face.tone === 'news' ? inks.text : inks.muted; x.font = fontOf(inks, strong, r); x.textBaseline = 'alphabetic'; const cap = x.measureText('H').actualBoundingBoxAscent; x.fillText(text, left, Math.round(h / 2 + cap / 2)); return c;
  },
  draw(x, said, was, at, { r }) { const on = clamp(at), ease = 1 - (1 - on) ** 3; if (was && on < 1) { x.globalAlpha = 1 - ease; x.drawImage(was, 0, -4 * r * ease); } x.globalAlpha = ease; x.drawImage(said, 0, 4 * r * (1 - ease)); x.globalAlpha = 1; },
  more(x, lit, { w, h, r }, inks) { if (!lit) return; x.fillStyle = inks.warning; round(x, w - (RIM + LAMP_ROOM / 2) * r, h / 2, 3 * r); },
};
