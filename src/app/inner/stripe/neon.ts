import { AFTER_ARROW, BEFORE, PITCH, PRINT, PRINT_SPACE, ROWS, written } from '../argus-lamps.ts';
import { mixHex } from '../../theme.ts';
import { columnsOf } from './lamps.ts';
import { RIM, LAMP_ROOM, canvasOf, contextOf, round, windowOf, type Ctx, type Display, type Room, type Tone } from './kit.ts';

/** Neon: each letter a bent glass tube with a bright gas in it, violet, for no theme buys or sells in that. What is new strikes word by word: a tube flares, falls back and holds. Dimmed, it is glass with hardly any light. */
const RUN = 1_300, WORD = 130, STRIKE = 460;
const GAS: Readonly<Record<Tone, { readonly core: string; readonly gas: string; readonly glow: number }>> = { news: { core: '#f6f0ff', gas: '#9d6bff', glow: 1 }, warning: { core: '#fff3d6', gas: '#ff9a1f', glow: 0.95 }, idle: { core: '#8d8794', gas: '#5f5a68', glow: 0 } };

/** The lamps of a letter joined to one line: each with those beside, under and, where nothing else joins them, aslant of it. */
function tube(x: Ctx, columns: readonly number[], left: number, top: number, p: number): void {
  const on = (c: number, k: number): boolean => k >= 0 && k < ROWS && ((columns[c] ?? 0) >> k & 1) === 1, X = (c: number): number => left + (c + 0.5) * p, Y = (k: number): number => top + (k + 0.5) * p; x.beginPath();
  for (let c = 0; c < columns.length; c++) for (let k = 0; k < ROWS; k++) {
    if (!on(c, k)) continue; let joined = on(c - 1, k) || on(c, k - 1) || on(c - 1, k - 1) || on(c - 1, k + 1); const to = (c1: number, k1: number): void => { x.moveTo(X(c), Y(k)); x.lineTo(X(c1), Y(k1)); joined = true; };
    if (on(c + 1, k)) to(c + 1, k); if (on(c, k + 1)) to(c, k + 1); if (on(c + 1, k + 1) && !on(c + 1, k) && !on(c, k + 1)) to(c + 1, k + 1); if (on(c + 1, k - 1) && !on(c + 1, k) && !on(c, k - 1)) to(c + 1, k - 1);
    if (!joined) { x.moveTo(X(c), Y(k)); x.lineTo(X(c) + 0.01, Y(k)); }
  }
  x.stroke();
}

interface Said { readonly strip: HTMLCanvasElement; readonly words: readonly (readonly [from: number, to: number])[] }
const columnsIn = ({ wide }: Room): number => columnsOf(wide) + BEFORE, EDGE = 6;

export const NEON: Display<Said> = {
  run: RUN,
  ground(x, room) { windowOf(x, room, '#030203', ['#17131a', '#0e0b11', '#08060a'], '#ffffff0f'); },
  lay(face, room, inks) {
    const { h, r } = room, p = PITCH * r, top = (h - ROWS * p) / 2, before = face.arrow ? 6 + AFTER_ARROW : 0, measure = contextOf(canvasOf(1, 1)); measure.font = PRINT; measure.letterSpacing = `${PRINT_SPACE}px`;
    const text = written(face.words, columnsIn(room) - BEFORE - before, s => measure.measureText(s).width), wide = Math.ceil((before + text.wide) * p + 2 * EDGE * r), { core, gas, glow } = GAS[face.tone];
    const draw = (x: Ctx, inkOf: (own: string) => string, line: number): void => {
      x.lineCap = 'round'; x.lineJoin = 'round'; x.lineWidth = line; const left = EDGE * r; if (face.arrow) { const s = face.arrow === 'up' ? 1 : -1, y = h / 2; x.strokeStyle = inkOf(inks[face.arrow]); x.beginPath(); x.moveTo(left + 0.5 * r, y + s * 3.4 * r); x.lineTo(left + 10.5 * r, y + s * 3.4 * r); x.lineTo(left + 5.5 * r, y - s * 3.8 * r); x.closePath(); x.stroke(); }
      x.strokeStyle = inkOf(''); x.fillStyle = inkOf(''); if ('columns' in text) tube(x, text.columns, left + before * p, top, p); else { x.save(); x.translate(left + before * p, 0); x.scale(r, r); x.font = PRINT; x.letterSpacing = `${PRINT_SPACE}px`; x.textBaseline = 'middle'; x.fillText(text.print, 0, h / r / 2 + 0.5); x.restore(); }
    };
    const outer = canvasOf(wide, h), strip = canvasOf(wide, h), s = contextOf(strip); draw(contextOf(outer), own => own || gas, 2 * r);
    if (glow) { s.globalAlpha = glow; s.filter = `blur(${2.6 * r}px)`; s.drawImage(outer, 0, 0); s.drawImage(outer, 0, 0); s.filter = 'none'; s.globalAlpha = 1; }
    s.drawImage(outer, 0, 0); draw(s, own => own ? mixHex(own, '#ffffff', 0.45) : core, Math.max(1, 0.85 * r));
    // Where one word ends and the next begins: three dark columns or more.
    const words: [number, number][] = []; if ('columns' in text) { let from = 0, dark = 0; text.columns.forEach((bits, i) => { if (bits) { if (dark >= 3) { const cut = i - Math.ceil(dark / 2); words.push([from, cut]); from = cut; } dark = 0; } else dark++; }); words.push([from, text.columns.length]); } else words.push([0, text.wide]);
    return { strip, words: words.map(([a, b], i) => [i ? Math.round((before + a) * p + EDGE * r) : 0, i === words.length - 1 ? wide : Math.round((before + b) * p + EDGE * r)] as const) };
  },
  draw(x, { strip, words }, _was, at, room) {
    const { h, r } = room, left = Math.floor((RIM + BEFORE * PITCH) * r) - EDGE * r, now = at * RUN; x.save(); x.beginPath(); x.rect(RIM * r, 0, columnsIn(room) * PITCH * r, h); x.clip();
    if (at >= 1) x.drawImage(strip, left, 0); else words.forEach(([from, to], i) => {
      // Two flares and it holds: never more than that, and never all of the words at once.
      const t = (now - Math.min(i, 6) * WORD) / STRIKE, light = t <= 0 ? 0 : t < 0.16 ? 0.7 : t < 0.36 ? 0.12 : t < 0.5 ? 0.9 : t < 0.64 ? 0.35 : Math.min(1, 0.6 + (t - 0.64) * 1.2); if (!light || to <= from) return; x.globalAlpha = light; x.drawImage(strip, from, 0, to - from, h, left + from, 0, to - from, h);
    });
    x.restore();
  },
  more(x, lit, { w, h, r }) { const at = w - (RIM + LAMP_ROOM / 2) * r; x.lineWidth = 1.7 * r; x.strokeStyle = lit ? GAS.news.gas : '#39343f'; if (lit) { x.shadowColor = GAS.news.gas; x.shadowBlur = 7 * r; } x.beginPath(); x.arc(at, h / 2, 3.1 * r, 0, Math.PI * 2); x.stroke(); x.shadowBlur = 0; if (lit) { x.fillStyle = GAS.news.core; round(x, at, h / 2, 1.1 * r); } },
};
