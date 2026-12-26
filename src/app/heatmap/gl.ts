import { built, startProgram, uniforms, type Building } from './gl-build.ts';

/** Time/price viewport mapped onto the heatmap canvas. */
export interface Bounds { t0: number; t1: number; p0: number; p1: number }

export interface HeatStyle {
  bid: [number, number, number]; bidSoft: [number, number, number];
  ask: [number, number, number]; askSoft: [number, number, number];
  /** USD window mapped onto the colour ramp: log-scaled for 'size', linear for 'sides'. */
  min: number; max: number; opacity: number; mode: 'size' | 'sides';
  /**
   * A dollar in the grid's units (heatmap/coins.ts `rasterFloor`): 1 for a grid in dollars (the default), a dollar's worth of coin for one in
   * coins (app/units.ts), whose window is then in coins too. The floors written for dollars are this, so the two pictures are the same.
   */
  floor?: number;
  /** Position shift for pre-scored grids ('apart' / 'walls'): 0.75 * (contrast - 50) / 50. */
  shift?: number;
  /**
   * A pre-scored grid drawn with straight alpha, each cell its colour at alpha `a` (Walls, whose colours were chosen so): every other picture
   * keeps the shader's colour times `a` at `a`², blended over a cleared canvas that is not premultiplied, which draws a faint cell darker
   * (grey edges on a light theme). Only cells under 0.06 of the ramp have an alpha under 1, so the rest of the picture is the same.
   */
  straight?: boolean;
  /** Big levels light the rows beside them (`BOOK_GLOWS`): emphasis only, never an amount. Not on the 2D canvas, which draws the rows alone. */
  glow?: BookGlow | null;
  /** Nothing right of this time is drawn: a column covers all of its minutes, and the one under way would end after now, over what stands there. */
  until?: number;
}
/** Up to which device pixel of a picture `width` wide the heatmap is drawn (`HeatStyle.until`; the whole of it without). */
export function heatEnd(view: Bounds, until: number | undefined, width: number): number {
  if (until === undefined) return width;
  const x = Math.round((until - view.t0) / (view.t1 - view.t0) * width);
  return Number.isFinite(x) ? Math.max(0, Math.min(width, x)) : width;
}

/**
 * A glow in the picture alone: a cell from `from` of the ramp up (0 to 1) lights the rows above and below it, falling off with `sigma` rows
 * from `peak` of its own place on the ramp; the cells under it are drawn at `ground` of their opacity, in their own colour. The grid, its amounts and what the pointer reads
 * stay as they are.
 */
export interface BookGlow { from: number; sigma: number; peak: number; ground: number }
/** How the order book's levels are drawn: 'auto' (smoothed when rows are thin), 'off' (each row as it is), or each row as it is with a glow. */
export type BookLevels = 'auto' | 'crisp' | 'soft' | 'bold' | 'off';
export const BOOK_LEVELS: readonly BookLevels[] = ['auto', 'crisp', 'soft', 'bold', 'off'];
export const BOOK_GLOWS: Partial<Record<BookLevels, BookGlow>> = {
  crisp: { from: 0.8, sigma: 2.2, peak: 0.8, ground: 0.7 }, soft: { from: 0.65, sigma: 2.6, peak: 0.85, ground: 0.9 }, bold: { from: 0.65, sigma: 4.5, peak: 0.95, ground: 0.8 },
};
export function readBookLevels(raw: unknown): BookLevels { return BOOK_LEVELS.includes(raw as BookLevels) ? raw as BookLevels : 'auto'; }
/** The glow at a price row of `px` screen pixels: whole up to 4, gone by 15, where a level is a block of its own. */
export function bookGlow(levels: BookLevels, px: number): BookGlow | null {
  const g = BOOK_GLOWS[levels], k = Math.max(0, Math.min(1, (15 - px) / 11));
  return g && k > 0 ? { ...g, peak: g.peak * k, ground: 1 - (1 - g.ground) * k } : null;
}

/** What draws the map's heatmap: WebGL2 (`HeatGL`), or a 2D canvas where the browser gives the page no WebGL2 (`HeatCanvas`, canvas.ts). */
export interface HeatRenderer {
  /** Which: the page says so where there is no graphics acceleration (statusbar.ts). */
  readonly kind: 'webgl2' | '2d';
  readonly canvas: HTMLCanvasElement;
  /** Install the 256×1 RGBA8 colour ramp used by the 'size' style. */
  setLut(rgba: Uint8Array): void;
  /** The largest grid side it takes. */
  readonly maxSize: number;
  /** What the last grid covers. */
  readonly coverage: Bounds | null;
  /** A grid of `w` x `h` cells, two floats each (bids, asks), row 0 the lowest price, covering `bounds`, plus optional precomputed ramp scores (`w * h`). The renderer may keep `grid`/`score`: never change them after. */
  upload(grid: Float32Array, w: number, h: number, bounds: Bounds, score?: Float32Array | null): void;
  /** Optional named GPU texture slots: upload into `slot` (selecting it for drawing only when `select` is true), switch to a populated slot without re-uploading, and free unused slots. */
  uploadSlot?(slot: string, grid: Float32Array, w: number, h: number, bounds: Bounds, score?: Float32Array | null, select?: boolean): void;
  useSlot?(slot: string): boolean;
  dropSlot?(slot: string): void;
  dropSlots?(keep?: string): void;
  resize(width: number, height: number, dpr: number): void;
  clear(): void;
  draw(view: Bounds, style: HeatStyle): void;
  /** True while a WebGL2 shader program is still linking in parallel (`KHR_parallel_shader_compile`). */
  readonly pending?: boolean;
  /** Invoked if a parallel-compiled WebGL2 shader later fails to link so the caller can swap to the 2D fallback. */
  onFailed?: () => void;
}

const VERT = `#version 300 es
out vec2 uv;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  uv = p; gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;
const FRAG = `#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 uv; out vec4 color;
uniform sampler2D grid;
uniform sampler2D lut;
uniform sampler2D scoreTex;
uniform vec4 view;   // t0, t1, p0, p1 of the screen
uniform vec4 tex;    // t0, t1, p0, p1 covered by the texture
uniform vec4 range;  // min, max, opacity, mode (0 = size ramp, 1 = two hues, 2 = pre-scored ramp)
uniform float dollar;  // a dollar in the grid's units: 1, or a dollar's worth of coin (the floors below were written for dollars)
uniform float shift;   // contrast shift added to pre-scored ramp positions
uniform vec3 bidC, bidS, askC, askS;
uniform vec4 glow;     // from, sigma in rows (0: none), peak, ground (BookGlow)
// A cell's place on its ramp (0 or less where it is not drawn), and 1 where the asks hold it (two hues).
vec2 place(ivec2 cell) {
  if (range.w > 1.5) { float sc = texelFetch(scoreTex, cell, 0).r; return vec2(sc <= -1e8 ? -1.0 : sc + shift, 0.0); }
  vec2 v = texelFetch(grid, cell, 0).rg;
  float total = v.r + v.g;
  if (total <= 0.0) return vec2(-1.0, 0.0);
  if (range.w > 0.5) return vec2(clamp((max(v.r, v.g) - range.x) / max(range.y - range.x, 1e-6 * dollar), 0.0, 1.0), v.g > v.r ? 1.0 : 0.0);
  // One ramp for size, log-scaled; cells below the window stay background so the ramp's zero colour never shows as a box.
  float lo = log(max(range.x, dollar)), hi = log(max(range.y, range.x * 1.0001 + dollar));
  return vec2((log(total) - lo) / max(hi - lo, 1e-6), 0.0);
}
void main() {
  float t = mix(view.x, view.y, uv.x);
  float p = mix(view.z, view.w, uv.y);
  vec2 q = vec2((t - tex.x) / (tex.y - tex.x), (p - tex.z) / (tex.w - tex.z));
  if (q.x < 0.0 || q.x >= 1.0 || q.y < 0.0 || q.y >= 1.0) discard;
  ivec2 size = textureSize(grid, 0);
  ivec2 cell = ivec2(q * vec2(size));
  vec2 s = place(cell);
  float faint = 1.0;
  if (glow.y > 0.0) {
    // The weak are drawn fainter, in their own colour (a colour is an amount); the light of a big level beside them goes over them.
    if (s.x < glow.x) faint = glow.w;
    int reach = min(16, int(ceil(glow.y * 3.0)));
    for (int d = 1; d <= reach; d++) {
      float fall = glow.z * exp(-0.5 * float(d * d) / (glow.y * glow.y));
      for (int k = -1; k <= 1; k += 2) {
        int y = cell.y + k * d;
        if (y < 0 || y >= size.y) continue;
        vec2 n = place(ivec2(cell.x, y));
        if (n.x >= glow.x && min(n.x, 1.0) * fall > s.x) { s = vec2(min(n.x, 1.0) * fall, n.y); faint = 1.0; }
      }
    }
  }
  if (s.x <= 0.0) discard;
  if (range.w > 0.5 && range.w < 1.5) {
    bool isAsk = s.y > 0.5;
    color = vec4(mix(isAsk ? askS : bidS, isAsk ? askC : bidC, s.x), pow(s.x, 0.75) * range.z * faint);
    return;
  }
  color = vec4(texture(lut, vec2(clamp(s.x, 0.0, 1.0), 0.5)).rgb, smoothstep(0.0, 0.06, s.x) * range.z * faint);
}`;

interface GlSlot {
  texture: WebGLTexture;
  scoreTex: WebGLTexture;
  bounds: Bounds | null;
  size: [number, number];
  hasScore: boolean;
}

const HEAT_UNIFORMS = ['grid', 'lut', 'scoreTex', 'view', 'tex', 'range', 'dollar', 'shift', 'glow', 'bidC', 'bidS', 'askC', 'askS'] as const;

/** Draws a bid/ask USD grid texture as a colour-mapped heatmap. */
export class HeatGL implements HeatRenderer {
  readonly kind = 'webgl2' as const;
  readonly gl: WebGL2RenderingContext;
  #program: WebGLProgram | null = null;
  #building: Building | null = null;
  #failed = false;
  #slots = new Map<string, GlSlot>();
  #active = '';
  #lut: WebGLTexture;
  #loc: Record<string, WebGLUniformLocation | null> = {};
  onFailed?: () => void;

  get pending(): boolean { return this.#building !== null && !this.#failed; }

  constructor(readonly canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', { premultipliedAlpha: false, alpha: true, antialias: false, preserveDrawingBuffer: true });
    if (!gl) throw new Error('WebGL2 is required for the heatmap');
    this.gl = gl;
    // A context that cannot draw the heatmap (a lost one, a shader the driver refuses) is let go at once: the page draws it without WebGL.
    // When `KHR_parallel_shader_compile` is supported, start linking beside the page without blocking startup (~25 ms saved); otherwise
    // verify synchronously here so broken contexts fall back immediately.
    try {
      const parallel = gl.getExtension('KHR_parallel_shader_compile');
      if (parallel) {
        this.#building = startProgram(gl, VERT, FRAG);
      } else {
        const compile = (type: number, source: string) => {
          const shader = gl.createShader(type)!; gl.shaderSource(shader, source); gl.compileShader(shader);
          if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) || 'shader compile failed');
          return shader;
        };
        const program = gl.createProgram()!;
        gl.attachShader(program, compile(gl.VERTEX_SHADER, VERT)); gl.attachShader(program, compile(gl.FRAGMENT_SHADER, FRAG));
        gl.linkProgram(program);
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) || 'program link failed');
        this.#program = program;
        for (const name of HEAT_UNIFORMS) this.#loc[name] = gl.getUniformLocation(program, name);
      }
      this.#slots.set('', this.#makeSlot());
      this.#lut = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, this.#lut);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      if (gl.isContextLost()) throw new Error('WebGL2 context lost');
    } catch (error) {
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      throw error;
    }
  }

  #failPending(reason: string): void {
    this.#failed = true;
    this.#building = null;
    console.info(`The heatmap is drawn on a 2D canvas: ${reason}`);
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
    this.onFailed?.();
  }

  #ensureProgram(): WebGLProgram | null {
    if (this.#program) return this.#program;
    if (this.#failed || !this.#building) return null;
    // Context loss while linking makes `built()` return false forever (LINK_STATUS is null); bail out immediately into 2D fallback.
    if (this.gl.isContextLost()) {
      this.#failPending('WebGL2 context lost');
      return null;
    }
    try {
      if (!built(this.gl, [this.#building])) return null;
      const program = this.#building.program;
      const locs = uniforms(this.gl, program, HEAT_UNIFORMS);
      for (const name of HEAT_UNIFORMS) this.#loc[name] = locs.get(name) ?? null;
      this.#program = program;
      this.#building = null;
      return program;
    } catch (error) {
      this.#failPending(error instanceof Error ? error.message : String(error));
      return null;
    }
  }

  #makeSlot(): GlSlot {
    const { gl } = this;
    const texture = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const scoreTex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, scoreTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, 1, 1, 0, gl.RED, gl.FLOAT, new Float32Array([-1e9]));
    return { texture, scoreTex, bounds: null, size: [0, 0], hasScore: false };
  }

  #deleteSlot(slot: GlSlot): void {
    this.gl.deleteTexture(slot.texture);
    this.gl.deleteTexture(slot.scoreTex);
  }

  /** Install the 256×1 RGBA8 colour ramp used by the 'size' style. */
  setLut(rgba: Uint8Array): void {
    const { gl } = this;
    gl.bindTexture(gl.TEXTURE_2D, this.#lut);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
  }

  get maxSize(): number { return this.gl.getParameter(this.gl.MAX_TEXTURE_SIZE) as number; }
  get coverage(): Bounds | null { return this.#slots.get(this.#active)?.bounds ?? null; }

  upload(grid: Float32Array, w: number, h: number, bounds: Bounds, score: Float32Array | null = null): void {
    this.uploadSlot(this.#active, grid, w, h, bounds, score, true);
  }

  uploadSlot(slot: string, grid: Float32Array, w: number, h: number, bounds: Bounds, score: Float32Array | null = null, select = true): void {
    const { gl } = this;
    let entry = this.#slots.get(slot);
    if (!entry) { entry = this.#makeSlot(); this.#slots.set(slot, entry); }
    gl.bindTexture(gl.TEXTURE_2D, entry.texture);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG32F, w, h, 0, gl.RG, gl.FLOAT, grid);
    if (score && score.length === w * h) {
      gl.bindTexture(gl.TEXTURE_2D, entry.scoreTex);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, w, h, 0, gl.RED, gl.FLOAT, score);
      entry.hasScore = true;
    } else {
      if (entry.hasScore) {
        gl.bindTexture(gl.TEXTURE_2D, entry.scoreTex);
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, 1, 1, 0, gl.RED, gl.FLOAT, new Float32Array([-1e9]));
      }
      entry.hasScore = false;
    }
    entry.bounds = bounds; entry.size = [w, h];
    if (select) {
      if (slot !== '' && this.#active === '' && this.#slots.has('')) {
        this.#deleteSlot(this.#slots.get('')!);
        this.#slots.delete('');
      }
      this.#active = slot;
    }
  }

  useSlot(slot: string): boolean {
    const entry = this.#slots.get(slot);
    if (!entry || !entry.bounds || entry.size[0] === 0) return false;
    this.#active = slot;
    return true;
  }

  dropSlot(slot: string): void {
    if (slot === this.#active) return;
    const entry = this.#slots.get(slot);
    if (!entry) return;
    this.#deleteSlot(entry);
    this.#slots.delete(slot);
  }

  dropSlots(keep?: string): void {
    const keepKey = keep !== undefined && this.#slots.has(keep) ? keep : this.#active;
    for (const [key, entry] of [...this.#slots]) {
      if (key === keepKey) continue;
      this.#deleteSlot(entry);
      this.#slots.delete(key);
    }
    if (this.#slots.has(keepKey)) this.#active = keepKey;
  }

  resize(width: number, height: number, dpr: number): void {
    const w = Math.max(1, Math.round(width * dpr)), h = Math.max(1, Math.round(height * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
  }

  clear(): void {
    const { gl } = this;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
  }

  draw(view: Bounds, style: HeatStyle): void {
    const { gl } = this;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    // Poll parallel shader linking even before the first grid lands so `pending` settles promptly and never spins during startup.
    const program = this.#ensureProgram();
    const active = this.#slots.get(this.#active);
    if (!program || !active || !active.bounds || active.size[0] === 0) return;
    gl.useProgram(program);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, active.scoreTex);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.#lut);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, active.texture);
    const b = active.bounds, l = this.#loc;
    gl.uniform1i(l.grid!, 0); gl.uniform1i(l.lut!, 1); gl.uniform1i(l.scoreTex!, 2);
    // Absolute epoch-ms exceed float32 precision (~2 min at 1.8e12); send everything relative to the view origin.
    gl.uniform4f(l.view!, 0, view.t1 - view.t0, 0, view.p1 - view.p0);
    gl.uniform4f(l.tex!, b.t0 - view.t0, b.t1 - view.t0, b.p0 - view.p0, b.p1 - view.p0);
    const mode = style.mode === 'size' ? (active.hasScore ? 2 : 0) : 1;
    gl.uniform4f(l.range!, style.min, style.max, style.opacity, mode);
    if (mode === 2 && style.straight) gl.blendFunc(gl.ONE, gl.ZERO); else gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.uniform1f(l.dollar!, style.floor ?? 1);
    gl.uniform1f(l.shift!, style.shift ?? 0);
    const g = style.glow;
    gl.uniform4f(l.glow!, g ? g.from : 2, g ? g.sigma : 0, g ? g.peak : 0, g ? g.ground : 1);
    gl.uniform3fv(l.bidC!, style.bid); gl.uniform3fv(l.bidS!, style.bidSoft);
    gl.uniform3fv(l.askC!, style.ask); gl.uniform3fv(l.askS!, style.askSoft);
    const end = heatEnd(view, style.until, this.canvas.width);
    if (end < this.canvas.width) { gl.enable(gl.SCISSOR_TEST); gl.scissor(0, 0, end, this.canvas.height); }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (end < this.canvas.width) gl.disable(gl.SCISSOR_TEST);
  }
}
