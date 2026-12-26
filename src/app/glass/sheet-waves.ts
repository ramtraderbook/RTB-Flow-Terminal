import { built, startProgram, uniforms, type Building } from '../gl-build.ts';
import { pulseFor } from './waves.ts';

/**
 * Waves across the sheet of glass behind the Design Studio (studio-glass.ts; Karl, 2026-12-22: "give it some waves as well ... see those
 * refractions like big on the big screen in all directions"): the market's large orders run over the whole window as great rings, and the page
 * behind bends where they pass, its colours parting there.
 *
 * Not the page's wave field (waves.ts). That one is made for many small waves among bars and walls; rings this large came back from its soaking
 * edges, and pulses this few left its grid to be seen. Here each ring is reckoned exactly, from where and when it began: a crest, a few smaller
 * ones behind it, thinner as it spreads. At most `MAX_RINGS` run at once and one starts every `START_GAP_MS`, the largest order waiting: the show
 * here is a few great rings, the traffic is the page's. Opened in glass, the Studio sends one from its own border, and no other after it.
 *
 * The medium they run in is a slow one (2026-12-24: behind the open window the first, quick ones drew the eye off the settings). The edge of the
 * eye's view answers most to what changes about eight times a second and to what begins at once, and hardly to a change slower than once a second. As first made (620 px a second, crests of 30 px, there within 90 ms) a wave went by each place
 * four times a second. Now one takes about five seconds to pass, a calm breath, and it is long, half as high, and swells up instead of starting.
 * Slow alone was not enough: thin bright lines creeping along looked like a page that lags. Measured on the same orders, a tenth of the pull is left
 * (Research_Files/studio_waves_20261224).
 *
 * It draws only while a ring is under way or the picture behind changed, 30 times a second at most and over at most `MAX_PIXELS` whatever the screen
 * (long soft waves need no more), and it gives up for this opening on a computer that cannot keep up (`SLOW_FRAME_MS`): the calm sheet stays. With
 * reduced motion it is never made.
 */
export const MAX_RINGS = 4, START_GAP_MS = 6_000;
/** A ring's pace (CSS px a second on a window 1080 high; a larger one is crossed in the same time), its life (ms) and its crest's half width (CSS px). */
export const PACE = 72, LIFE_MS = 18_000, CREST = 110;
/** How long a ring takes to swell up, and how high it stands beside an order's own strength. */
const RISE_MS = 2_400, HEIGHT = 0.5;
/** Fluted's ribs have edges to keep; every other sheet is soft all over. */
const RIB_PIXELS = 2.1e6, MAX_PIXELS = 1e6, FRAME_MS = 30;
/** A frame longer than this for `SLOW_FOR_MS` on end, on average, is a computer that cannot keep up. */
const SLOW_FRAME_MS = 42, SLOW_FOR_MS = 2_500;
/** One rib of Fluted (CSS px), and how much wider than itself the slice is that each gathers. */
export const RIB = 24, RIB_REACH = 2.4;

/** What the waves need of the glass on trial, every share 0..1 (studio-glass.ts `sheetOf`). */
export interface WaveLook { clear: boolean; picture: number; rim: number; split: number; inside: number; frost: number; ribs: boolean }
export interface WaveColors { dark: boolean; buy: readonly [number, number, number]; sell: readonly [number, number, number] }
export interface Box { x: number; y: number; w: number; h: number }
/** One ring: around a point (an order's), or around the Studio's box (`side` 2). */
export interface Ring { x: number; y: number; amp: number; side: 0 | 1 | 2; at: number }

/** How far a ring has run (CSS px), how high it stands and how wide its crest is, `age` ms on, over a window `height` high (pure). */
export function ringAt(ring: Ring, now: number, height: number): { reach: number; amp: number; width: number } {
  const age = Math.max(0, now - ring.at), unit = Math.max(1, height / 1080), reach = PACE * unit * age / 1000;
  // A ring around a point thins as it grows; the Studio's starts long already. Both come up from nothing, and are gone at the end of their life.
  const thin = ring.side === 2 ? 1 : 1 / Math.sqrt(1 + reach / (420 * unit)), left = Math.max(0, 1 - age / LIFE_MS), up = Math.min(1, age / RISE_MS);
  return { reach, amp: HEIGHT * ring.amp * thin * up * up * (3 - 2 * up) * Math.min(1, left * 1.6) * left ** 0.5, width: unit * (CREST * (0.75 + 0.35 * Math.min(1.3, ring.amp)) + reach * 0.012) };
}

const VERT = `#version 300 es
void main() { vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;

// Premultiplied: the picture covers the sheet's tint (CSS, below) by its share; light is added over it.
const FRAG = `#version 300 es
precision highp float; precision highp int;
uniform sampler2D page; uniform vec2 px, css; uniform bool dark, clearGlass, ribs; uniform vec4 look, studio; uniform float frost, unit; uniform vec3 buyC, sellC;
uniform int n; uniform vec4 ring[${MAX_RINGS}]; uniform vec2 shape[${MAX_RINGS}]; // x, y, reach, side; amp, width
out vec4 color;
// A wave gathers light as a lens does, into a line along its crest and fainter ones along those behind it. x: crest widths ahead of the front.
float line(float x, float soft) {
  float a = exp(-x * x * soft), b = x + 3.14159;
  return a + 0.34 * exp(-b * b * soft) + 0.10 * exp(-(b + 3.14159) * (b + 3.14159) * soft);
}
// The surface's slope there: smooth over the front, a ripple that dies behind it.
float tilt(float x) {
  if (x > 0.0) return -4.3 * x * exp(-2.15 * x * x);
  return exp(-0.15 * x * x) * (-0.3 * x * cos(2.0 * x) - 2.0 * sin(2.0 * x));
}
void main() {
  vec2 p = vec2(gl_FragCoord.x, px.y - gl_FragCoord.y) * css / px, q = p;
  if (ribs) { float i = floor(p.x / ${RIB}.0); q.x = (i + 0.5 + (p.x / ${RIB}.0 - i - 0.5) * ${RIB_REACH.toFixed(1)}) * ${RIB}.0; }
  float pic = look.x, rim = look.y, split = look.z, inside = look.w, soft = 7.0 / (1.0 + frost * 4.0), part = split * 0.16;
  vec2 slope = vec2(0.0); vec3 crest = vec3(0.0), wash = vec3(0.0); float sum = 1e-4;
  for (int i = 0; i < ${MAX_RINGS}; i++) {
    if (i >= n) break;
    vec4 r = ring[i]; vec2 s = shape[i], v = r.w > 1.5 ? max(q - studio.xy - studio.zw, vec2(0.0)) - max(studio.xy - q, vec2(0.0)) : q - r.xy;
    float d = length(v), x = (d - r.z) / s.y;
    if (x > 3.0 || x < -9.0) continue;
    vec3 c = r.w > 1.5 ? vec3(0.80, 0.90, 1.0) : r.w > 0.5 ? sellC : buyC;
    // Its colours part along its way, red ahead and blue behind.
    vec3 l = vec3(line(x - part, soft), line(x, soft), line(x + part, soft)) * s.x;
    slope += v / max(d, 1.0) * tilt(x) * s.x;
    crest += l * mix(vec3(1.0), c, 0.72); wash += c * l.g; sum += l.g;
  }
  vec3 tint = wash / sum; crest = vec3(1.0) - exp(-crest * 1.1);
  // The picture through the bent glass.
  vec2 bend = slope * 44.0 * unit; float k = split * 0.5;
  vec3 back = vec3(texture(page, (q - bend * (1.0 + k)) / css).r, texture(page, (q - bend) / css).g, texture(page, (q - bend * (1.0 - k)) / css).b);
  // Relief: the side of a wave towards the light (above, to the left) is lit, the other in shade.
  float relief = dot(slope, normalize(vec2(-0.55, -0.85))) * 0.9; relief /= 1.0 + abs(relief);
  float amount = (0.45 + 0.55 * inside) * (clearGlass ? 0.5 : 1.0), lit = min(1.0, sum);
  // Where a ring meets the window's border or passes the Studio's, the border takes its light.
  vec2 e = min(p, css - p), o = max(max(studio.xy - p, p - studio.xy - studio.zw), vec2(0.0));
  float border = (exp(-min(e.x, e.y) / 4.0) + 0.6 * exp(-length(o) / 9.0)) * lit * rim;
  vec3 light = crest * amount * 0.72 + mix(tint, vec3(1.0), 0.35) * border * 0.8;
  float up = max(relief, 0.0) * amount, down = max(-relief, 0.0) * amount;
  if (dark) {
    color = vec4(back * pic * (1.0 + up * 0.8 - down * 0.5) + light + vec3(0.72, 0.84, 1.0) * up * 0.09, min(1.0, pic + down * 0.22 * (1.0 - pic)));
  } else {
    // Light cannot be added to white: a crest is a wash of its colour there, its far side a slight shade.
    float m = max(max(light.r, light.g), light.b), a = min(0.85, m * 1.15);
    vec3 dye = mix(tint, light / max(m, 1e-3), 0.3) * 0.86;
    vec4 base = vec4(back * pic * (1.0 - down * 0.22), pic);
    base = vec4(base.rgb + vec3(up * 0.22 * (1.0 - base.a)), min(1.0, base.a + up * 0.22 * (1.0 - base.a) + down * 0.16 * (1.0 - base.a)));
    color = vec4(base.rgb * (1.0 - a) + dye * a, base.a * (1.0 - a) + a);
  }
}`;
const NAMES = ['page', 'px', 'css', 'dark', 'clearGlass', 'ribs', 'look', 'studio', 'frost', 'unit', 'buyC', 'sellC', 'n', 'ring', 'shape'] as const;

export interface SheetWaves {
  /** Whether it draws (its program is built and nothing failed): the calm picture gives way to it. */
  readonly ready: boolean;
  show(look: WaveLook): void;
  /** A new soft picture of the page. */
  picture(source: HTMLCanvasElement): void;
  /** The window or the Studio's place changed. */
  place(): void;
  /** A large order at a place on the window. */
  order(x: number, y: number, usd: number, min: number, side: 0 | 1): void;
  /** One ring from the Studio's border. */
  ring(amp: number): void;
  /** Every ring under way or waiting is gone at once (Solid). */
  calm(): void;
  destroy(): void;
}

/**
 * Waves drawn into `canvas`, or null where the card cannot. `studio` is the Studio's box now; `gain` the person's Strength (waves.ts
 * `strengthGain`); `changed` is called once it can draw, and again if it has to give up.
 */
export function createSheetWaves(canvas: HTMLCanvasElement, colors: WaveColors, o: { studio: () => Box; gain: () => number; changed: () => void }): SheetWaves | null {
  const got = typeof canvas.getContext === 'function' ? canvas.getContext('webgl2', { alpha: true, antialias: false, depth: false, stencil: false }) as WebGL2RenderingContext | null : null;
  if (!got || typeof got.createProgram !== 'function') return null;
  const gl: WebGL2RenderingContext = got;
  let building: Building, page: WebGLTexture | null;
  try { building = startProgram(gl, VERT, FRAG); page = gl.createTexture(); } catch { return null; }
  let loc: Map<string, WebGLUniformLocation | null> | null = null, look: WaveLook | null = null, source: HTMLCanvasElement | null = null;
  let fresh = false, dirty = true, off = false, raf = 0, W = 0, H = 0, most = 0;
  let rings: Ring[] = [], next: Ring | null = null, startedAt = -Infinity, last = 0, seen = 0, mean = 0, slowSince = 0;
  const places = new Float32Array(MAX_RINGS * 4), shapes = new Float32Array(MAX_RINGS * 2);
  gl.bindTexture(gl.TEXTURE_2D, page);
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]] as const) gl.texParameteri(gl.TEXTURE_2D, k, v);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));

  const giveUp = (why: unknown): void => {
    if (off) return;
    off = true;
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
    console.info('Design Studio: the waves behind it stopped.', why);
    o.changed();
  };
  const wake = (): void => { if (!raf && !off && !document.hidden) raf = requestAnimationFrame(frame); };
  const add = (ring: Ring): void => { rings.push(ring); if (rings.length > MAX_RINGS) rings.shift(); };
  const draw = (now: number): void => {
    const u = (n: string): WebGLUniformLocation | null => loc!.get(n) ?? null, s = look!, box = o.studio(), gain = o.gain();
    const w = window.innerWidth, h = window.innerHeight, pixels = s.ribs ? RIB_PIXELS : MAX_PIXELS;
    if (w !== W || h !== H || pixels !== most) {
      W = w; H = h; most = pixels;
      const k = Math.min(1, Math.sqrt(pixels / Math.max(1, w * h)));
      canvas.width = Math.max(4, Math.round(w * k)); canvas.height = Math.max(4, Math.round(h * k));
    }
    gl.bindTexture(gl.TEXTURE_2D, page);
    if (source && fresh) { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source); fresh = false; }
    rings.forEach((r, i) => {
      const at = ringAt(r, now, H);
      places.set([r.x, r.y, at.reach, r.side], i * 4); shapes.set([r.side === 2 ? at.amp : Math.min(1.5, at.amp * gain * 1.33), at.width], i * 2);
    });
    gl.viewport(0, 0, canvas.width, canvas.height); gl.useProgram(building.program);
    gl.uniform1i(u('page'), 0); gl.uniform2f(u('px'), canvas.width, canvas.height); gl.uniform2f(u('css'), W, H); gl.uniform1f(u('unit'), Math.max(1, H / 1080));
    gl.uniform1i(u('dark'), colors.dark ? 1 : 0); gl.uniform1i(u('clearGlass'), s.clear ? 1 : 0); gl.uniform1i(u('ribs'), s.ribs ? 1 : 0);
    gl.uniform4f(u('look'), source ? s.picture : 0, s.rim, s.split, s.inside); gl.uniform1f(u('frost'), s.frost);
    gl.uniform4f(u('studio'), box.x, box.y, box.w, box.h); gl.uniform3fv(u('buyC'), colors.buy); gl.uniform3fv(u('sellC'), colors.sell);
    gl.uniform1i(u('n'), rings.length); gl.uniform4fv(u('ring'), places); gl.uniform2fv(u('shape'), shapes);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    dirty = false;
  };
  const isReady = (): boolean => {
    if (loc) return true;
    if (!built(gl, [building])) return false;
    loc = uniforms(gl, building.program, NAMES);
    o.changed();
    return !off;
  };
  /** The page's frames, not only those drawn here, that stay long for a while: the calm sheet is kinder to this computer. */
  const keepsUp = (at: number): boolean => {
    const dt = at - seen, first = !(seen > 0);
    seen = at;
    if (first || dt > 400) { mean = 0; slowSince = 0; return true; }
    mean = mean ? mean + (dt - mean) * 0.08 : dt;
    if (mean <= SLOW_FRAME_MS) { slowSince = 0; return true; }
    slowSince ||= at;
    return at - slowSince < SLOW_FOR_MS;
  };
  function frame(at: number): void {
    raf = 0;
    if (off) return;
    const pace = !loc || keepsUp(at);
    if (pace && last && at > last && at - last < FRAME_MS) { wake(); return; }
    try {
      if (gl.isContextLost()) { giveUp(new Error('context lost')); return; }
      if (!isReady()) { if (!off) wake(); return; }
      if (!look) return;
      if (!pace) { giveUp(new Error('slow frames')); return; }
      const now = performance.now(), before = rings.length;
      if (next && now - next.at > START_GAP_MS * 2) next = null;
      if (next && now - startedAt > START_GAP_MS) { add({ ...next, at: now }); startedAt = now; next = null; }
      rings = rings.filter(r => now - r.at < LIFE_MS);
      // One more drawing once the last ring is gone, then only with a new picture.
      if (rings.length || before || dirty || fresh) draw(now);
      if (rings.length || next) { last = at; wake(); } else last = seen = 0;
    } catch (error) { giveUp(error); }
  }
  const onLost = (e: Event): void => { e.preventDefault(); giveUp(new Error('context lost')); };
  const onVisible = (): void => { last = seen = 0; if (!document.hidden) { dirty = true; wake(); } else if (raf) { cancelAnimationFrame(raf); raf = 0; } };
  canvas.addEventListener('webglcontextlost', onLost);
  document.addEventListener('visibilitychange', onVisible);

  return {
    get ready() { return !off && loc !== null; },
    show(to) { look = to; dirty = true; wake(); },
    picture(to) { source = to; fresh = true; wake(); },
    place() { dirty = true; wake(); },
    order(x, y, usd, min, side) {
      if (off || document.hidden || !loc) return;
      const amp = Math.min(1.3, 0.25 + pulseFor(usd, min).amp * 0.75);
      if (!next || amp > next.amp) next = { x, y, amp, side, at: performance.now() };
      wake();
    },
    ring(amp) {
      if (off) return;
      add({ x: 0, y: 0, amp, side: 2, at: performance.now() }); wake();
    },
    calm() { rings = []; next = null; dirty = true; wake(); },
    destroy() {
      off = true;
      if (raf) { cancelAnimationFrame(raf); raf = 0; }
      canvas.removeEventListener('webglcontextlost', onLost);
      document.removeEventListener('visibilitychange', onVisible);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}
