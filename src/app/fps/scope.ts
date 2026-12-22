/**
 * Analog CRT phosphor oscilloscope renderer for the desktop status bar's frame-rate meter (`106 x 20` CSS px).
 * Shares `StreamRing` with `fps/stream.ts` (zero per-frame allocations) and paints a smoked phosphor well with calibrated
 * graticule ticks, persistence fill, dual-pass glowing trace, hot electron-beam leading dot, optical GPU lens, and live FPS readout.
 */
import { LED_H, LED_W, type LedTone } from './led.ts';
import { toneOf, type Tone } from './model.ts';
import { STREAM_BARS, type StreamFace } from './stream.ts';

const SCOPE_X0 = 3, SCOPE_W = 51.5, SCOPE_TOP = 3, SCOPE_BOT = 16.5;
/** Target-Hz reference sits at 78% height so nominal frames sit cleanly on the calibrated graticule with headroom for >Hz jitter and zero top-bezel dot clipping. */
const REF_NORM = 0.78;
const GPU_X = 59.5, GPU_Y = 5.6, GPU_R = 1.85;
const TEXT_X = 102.5, TEXT_Y = 13.8;

const COLOR: Record<LedTone, string> = { green: '#29f0a4', amber: '#f4b936', red: '#ff5c6c', idle: '#697a73' };
const TAIL: Record<LedTone, string> = {
  green: 'rgba(41,240,164,0.28)',
  amber: 'rgba(244,185,54,0.28)',
  red: 'rgba(255,92,108,0.30)',
  idle: 'rgba(105,122,115,0.22)',
};
const CORE: Record<LedTone, string> = { green: '#dcfff0', amber: '#fff2cc', red: '#ffd6db', idle: '#9fb0a8' };
const FILL: Record<LedTone, string> = {
  green: 'rgba(41,240,164,0.20)',
  amber: 'rgba(244,185,54,0.20)',
  red: 'rgba(255,92,108,0.22)',
  idle: 'rgba(105,122,115,0.10)',
};

/** Paint one high-rate frame of the CRT phosphor oscilloscope onto `ctx` at pixel ratio `ratio`. */
export function drawScope(ctx: CanvasRenderingContext2D, ratio: number, face: StreamFace): void {
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);

  // Smoked phosphor glass bezel with subtle CRT recess, horizontal scanlines, and acrylic sheen.
  ctx.fillStyle = '#030706';
  ctx.fillRect(0, 0, LED_W, LED_H);
  const well = ctx.createLinearGradient(0, 1, 0, LED_H - 1);
  well.addColorStop(0, '#0b1511');
  well.addColorStop(0.5, '#050c09');
  well.addColorStop(1, '#020605');
  ctx.fillStyle = well;
  ctx.fillRect(1, 1, LED_W - 2, LED_H - 2);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.16)';
  for (let sy = 2; sy < LED_H - 1; sy += 2) ctx.fillRect(1, sy, LED_W - 2, 0.6);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
  ctx.fillRect(1, 0.5, LED_W - 2, 0.8);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.72)';
  ctx.fillRect(1, LED_H - 1.2, LED_W - 2, 1);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.024)';
  ctx.beginPath();
  ctx.moveTo(1, 1); ctx.lineTo(42, 1); ctx.lineTo(28, LED_H - 1); ctx.lineTo(1, LED_H - 1);
  ctx.closePath(); ctx.fill();

  // Calibrated oscilloscope graticule: nominal target-Hz line (78%), 50% centerline, and vertical timebase divisions.
  const span = SCOPE_BOT - SCOPE_TOP;
  const refY = SCOPE_BOT - REF_NORM * span;
  const midY = SCOPE_BOT - (REF_NORM * 0.5) * span;
  ctx.fillStyle = 'rgba(120, 230, 180, 0.12)';
  ctx.fillRect(SCOPE_X0, refY, SCOPE_W, 0.6);
  ctx.fillStyle = 'rgba(120, 230, 180, 0.07)';
  ctx.fillRect(SCOPE_X0, midY, SCOPE_W, 0.6);
  ctx.fillStyle = 'rgba(120, 230, 180, 0.15)';
  for (let i = 0; i <= 5; i++) {
    const gx = SCOPE_X0 + (SCOPE_W * i) / 5;
    ctx.fillRect(gx, SCOPE_BOT - 1.6, 0.6, 1.6);
    ctx.fillRect(gx, midY - 0.8, 0.6, 1.6);
  }
  // Right-edge calibrated nominal-Hz reference tick.
  ctx.fillStyle = 'rgba(120, 230, 180, 0.34)';
  ctx.fillRect(SCOPE_X0 + SCOPE_W - 2, refY - 0.2, 2, 1);

  const ceiling = Math.max(30, face.hz);
  const step = SCOPE_W / Math.max(1, STREAM_BARS - 1);
  let firstIdx = -1, lastX = SCOPE_X0, lastY = SCOPE_BOT, lastVal = 0;
  for (let i = 0; i < STREAM_BARS; i++) {
    if (face.ring.at(i) > 0) { firstIdx = i; break; }
  }

  if (firstIdx >= 0) {
    const newestVal = face.ring.at(STREAM_BARS - 1);
    const traceTone: Tone = toneOf(newestVal > 0 ? newestVal : (face.ring.liveFps ?? ceiling), ceiling);

    // Build waveform path once for area persistence fill and dual-pass phosphor trace.
    ctx.beginPath();
    let started = false;
    for (let i = firstIdx; i < STREAM_BARS; i++) {
      const v = face.ring.at(i);
      if (v <= 0) continue;
      const norm = Math.max(0.05, Math.min(0.96, (v / ceiling) * REF_NORM));
      const px = SCOPE_X0 + i * step;
      const py = SCOPE_BOT - norm * span;
      if (!started) { ctx.moveTo(px, py); started = true; }
      else ctx.lineTo(px, py);
      lastX = px; lastY = py; lastVal = v;
    }

    if (started && lastVal > 0) {
      const firstX = SCOPE_X0 + firstIdx * step;
      // P31 phosphor persistence gradient: older left samples decay softly toward the freshly excited right electron beam.
      const beam = ctx.createLinearGradient(SCOPE_X0, 0, SCOPE_X0 + SCOPE_W, 0);
      beam.addColorStop(0, TAIL[traceTone]);
      beam.addColorStop(0.55, COLOR[traceTone]);
      beam.addColorStop(1, COLOR[traceTone]);

      // Outer phosphor bloom pass
      ctx.save();
      ctx.strokeStyle = beam;
      ctx.globalAlpha = 0.28;
      ctx.lineWidth = 2.6;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.stroke();
      // Sharp inner electron beam trace
      ctx.globalAlpha = 0.96;
      ctx.lineWidth = 1.15;
      ctx.stroke();

      // Subtle under-trace CRT persistence fill
      ctx.lineTo(lastX, SCOPE_BOT);
      ctx.lineTo(firstX, SCOPE_BOT);
      ctx.closePath();
      const persist = ctx.createLinearGradient(0, SCOPE_TOP, 0, SCOPE_BOT);
      persist.addColorStop(0, FILL[traceTone]);
      persist.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.globalAlpha = 1;
      ctx.fillStyle = persist;
      ctx.fill();
      ctx.restore();

      // Hot leading electron-beam dot on newest sample (guaranteed inside bezel by norm <= 0.96)
      ctx.fillStyle = COLOR[traceTone];
      ctx.globalAlpha = 0.36;
      ctx.beginPath();
      ctx.arc(lastX, lastY, 2.0, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.fillStyle = CORE[traceTone];
      ctx.beginPath();
      ctx.arc(lastX, lastY, 1.0, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    // Idle baseline trace waiting for samples
    ctx.fillStyle = 'rgba(120, 200, 165, 0.24)';
    ctx.fillRect(SCOPE_X0, SCOPE_BOT - 1, SCOPE_W, 0.9);
  }

  // Optical GPU lens inside dark socket collar with top-left specular pip.
  ctx.fillStyle = '#0e1714';
  ctx.beginPath();
  ctx.arc(GPU_X, GPU_Y, GPU_R + 0.65, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = COLOR[face.lamp];
  ctx.beginPath();
  ctx.arc(GPU_X, GPU_Y, GPU_R, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
  ctx.beginPath();
  ctx.arc(GPU_X - 0.55, GPU_Y - 0.55, 0.55, 0, Math.PI * 2);
  ctx.fill();

  // Crisp tabular monospace readout.
  const shown = face.ring.liveFps ?? face.fpsFallback;
  const digitTone: LedTone = shown !== null ? toneOf(shown, ceiling) : 'idle';
  ctx.fillStyle = COLOR[digitTone];
  ctx.font = '700 9.5px ui-monospace, "Cascadia Mono", Consolas, monospace';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(`${shown !== null ? shown : '---'} FPS`, TEXT_X, TEXT_Y);
  ctx.textAlign = 'start';
}
