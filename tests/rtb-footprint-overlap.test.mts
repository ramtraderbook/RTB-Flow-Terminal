// Browser overlap probe for the footprint signal marks (optional tool; skipped unless RTB_OVERLAP_PROOF=1).
// Runs a headless Chrome against Vite dev serving this worktree's page with a loopback live server proxied by vite.config.mts (GET/WS only).
// No browser download: requires an installed Chrome/Chromium (FP_CHROME or a local headless-shell / Chrome path).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';

const runProof = process.env.RTB_OVERLAP_PROOF === '1';
const chromeOf = (): string | null => {
  if (process.env.FP_CHROME && fs.existsSync(process.env.FP_CHROME)) return process.env.FP_CHROME;
  const local = process.env.LOCALAPPDATA;
  if (local) {
    const root = path.join(local, 'ms-playwright');
    try {
      for (const dir of fs.readdirSync(root)) {
        if (!dir.startsWith('chromium_headless_shell')) continue;
        const exe = path.join(root, dir, 'chrome-headless-shell-win64', 'chrome-headless-shell.exe');
        if (fs.existsSync(exe)) return exe;
      }
    } catch { /* fall through */ }
  }
  for (const p of ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe']) if (fs.existsSync(p)) return p;
  return null;
};


/** Loopback fake levels/trigger files: the probe runs with external DNS blocked, and the lane captions need lanes that stand. */
function installFakeLevels(): void {
  const w = window as unknown as { fetch: typeof fetch; __hlm?: { store?: { state?: { mark?: { price?: number } } } } };
  const original = w.fetch.bind(window);
  const json = (body: unknown): Response => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
  w.fetch = (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (/levels\.liquiditymapper\.com\/v1\/btc\/liquidations\.json/.test(url)) {
      const now = Date.now(), at = now - 1000;
      const mark = w.__hlm?.store?.state?.mark?.price || 50000;
      const step = mark >= 1000 ? 10 : Math.max(0.01, mark / 100);
      const k = Math.floor(mark / step);
      const snap = { id: 'probe', asOf: at, createdAt: at, completedAt: at, fetchedAt: now };
      return json({ v: 2, coin: 'BTC', venue: 'hyperliquid', attribution: 'Powered by HyperTracker', snapshot: snap, mark, positions: 10, withLiquidation: 8,
        longSize: 1, shortSize: 1, step, bins: [[k - 4, 0, 5000000, 0, 0, 1, 0, 5000000, 0], [k + 4, 0, 0, 0, 5000000, 0, 1, 0, 5000000]], beyond: { longUsd: 0, shortUsd: 0 } });
    }
    if (/levels\.liquiditymapper\.com\/v1\/plus\/btc\/triggers\.json/.test(url)) {
      const now = Date.now(), at = now - 1000;
      const mark = w.__hlm?.store?.state?.mark?.price || 50000;
      const step = mark >= 1000 ? 10 : Math.max(0.01, mark / 100);
      const k = Math.floor(mark / step);
      const snap = { id: 'probe', asOf: at, createdAt: at, completedAt: at, fetchedAt: now, ordersAt: at };
      return json({ v: 1, coin: 'BTC', venue: 'hyperliquid', attribution: 'Powered by HyperTracker', snapshot: snap, mark, markFrom: 'positions', step,
        orders: 4, triggers: 4, entries: 0, unsized: { orders: 0, wallets: 0 },
        stops: { orders: 2, wallets: 2, bins: [[k - 6, 300, 100, 0, 0, 1, 0, 300, 0], [k + 6, 0, 0, 50, 150, 0, 1, 0, 100]], beyond: { longUsd: 0, shortUsd: 0 }, cut: { longUsd: 0, shortUsd: 0 } },
        takes: { orders: 2, wallets: 2, bins: [[k - 5, 0, 0, 0, 70, 0, 1, 0, 70], [k + 5, 40, 20, 0, 0, 1, 0, 40, 0]], beyond: { longUsd: 0, shortUsd: 0 }, cut: { longUsd: 0, shortUsd: 0 } } });
    }
    if (/levels\.liquiditymapper\.com\/v1\/plus\/btc\/(liquidations-groups|triggers-groups)\.json/.test(url)) return json({ status: 404 });
    return original(input, init);
  }) as typeof fetch;
}

function installProbe(): void {
  const w = window as unknown as Record<string, any>;
  const probe = {
    enabled: false, overlay: null as HTMLCanvasElement | null, cur: null as null | { textBoxes: { x: number; y: number; w: number; h: number; ink: boolean; text: string; font: string }[]; markBoxes: { x: number; y: number; w: number; h: number; stack: string }[]; tagBoxes: { x: number; y: number; w: number; h: number; stack: string }[]; captionBoxes: { x: number; y: number; w: number; h: number; stack: string }[]; levelBoxes: { x: number; y: number; w: number; h: number; stack: string }[]; priceTagBoxes: { x: number; y: number; w: number; h: number; stack: string }[]; frameBoxes: { x: number; y: number; w: number; h: number; stack: string }[]; figureCount: number },
    totals: { frames: 0, framesWithMarks: 0, figures: 0, marks: 0, cellFrames: 0, tags: 0, captions: 0, tagHits: 0, hits: 0, captionHits: 0, priceTags: 0, priceHits: 0 }, hitSamples: [] as unknown[], started: 0,
    finishCurrent(): void {
      const cur = probe.cur; probe.cur = null;
      if (!cur) return;
      probe.totals.frames++;
      probe.totals.figures += cur.figureCount;
      probe.totals.marks += cur.markBoxes.length;
      probe.totals.tags += cur.tagBoxes.length;
      probe.totals.captions += cur.captionBoxes.length;
      probe.totals.priceTags += cur.priceTagBoxes.length;
      probe.totals.cellFrames += cur.frameBoxes.length;
      if (cur.markBoxes.length) probe.totals.framesWithMarks++;
      for (const cap of cur.captionBoxes) {
        for (const t of cur.textBoxes) {
          if (!isFigure(t)) continue;
          if (cap.x < t.x + t.w - 1e-6 && cap.x + cap.w > t.x + 1e-6 && cap.y < t.y + t.h - 1e-6 && cap.y + cap.h > t.y + 1e-6) {
            probe.totals.captionHits++;
            if (probe.hitSamples.length < 20) probe.hitSamples.push({ caption: cap, figure: t, state: w.__fpState });
          }
        }
        for (const m of [...cur.markBoxes, ...cur.levelBoxes]) {
          if (cap.x < m.x + m.w - 1e-6 && cap.x + cap.w > m.x + 1e-6 && cap.y < m.y + m.h - 1e-6 && cap.y + cap.h > m.y + 1e-6) {
            probe.totals.captionHits++;
            if (probe.hitSamples.length < 20) probe.hitSamples.push({ caption: cap, mark: m, state: w.__fpState });
          }
        }
      }
      for (const tag of cur.tagBoxes) {
        for (const t of cur.textBoxes) {
          if (!isFigure(t)) continue;
          if (tag.x < t.x + t.w - 1e-6 && tag.x + tag.w > t.x + 1e-6 && tag.y < t.y + t.h - 1e-6 && tag.y + tag.h > t.y + 1e-6) {
            probe.totals.tagHits++;
            if (probe.hitSamples.length < 20) probe.hitSamples.push({ tag, figure: t, state: w.__fpState });
          }
        }
        for (const m of cur.markBoxes) {
          if (tag.x < m.x + m.w - 1e-6 && tag.x + tag.w > m.x + 1e-6 && tag.y < m.y + m.h - 1e-6 && tag.y + tag.h > m.y + 1e-6) {
            probe.totals.tagHits++;
            if (probe.hitSamples.length < 20) probe.hitSamples.push({ tag, mark: m, state: w.__fpState });
          }
        }
      }
      for (const pt of cur.priceTagBoxes) {
        for (const t of cur.textBoxes) {
          if (!isFigure(t)) continue;
          if (pt.x < t.x + t.w - 1e-6 && pt.x + pt.w > t.x + 1e-6 && pt.y < t.y + t.h - 1e-6 && pt.y + pt.h > t.y + 1e-6) {
            probe.totals.priceHits++;
            if (probe.hitSamples.length < 20) probe.hitSamples.push({ priceTag: pt, figure: t, state: w.__fpState });
          }
        }
        for (const m of [...cur.markBoxes, ...cur.frameBoxes, ...cur.levelBoxes]) {
          if (pt.x < m.x + m.w - 1e-6 && pt.x + pt.w > m.x + 1e-6 && pt.y < m.y + m.h - 1e-6 && pt.y + pt.h > m.y + 1e-6) {
            probe.totals.priceHits++;
            if (probe.hitSamples.length < 20) probe.hitSamples.push({ priceTag: pt, mark: m, state: w.__fpState });
          }
        }
      }
      for (const m of cur.markBoxes) {
        for (const t of cur.textBoxes) {
          if (!isFigure(t)) continue;
          if (m.x < t.x + t.w - 1e-6 && m.x + m.w > t.x + 1e-6 && m.y < t.y + t.h - 1e-6 && m.y + m.h > t.y + 1e-6) {
            probe.totals.hits++;
            if (probe.hitSamples.length < 20) probe.hitSamples.push({ mark: m, text: t, state: w.__fpState });
          }
        }
      }
    },
  };
  w.__fpProbe = probe;
  const isFigure = (t: { ink: boolean; font: string }): boolean => t.ink && /ui-monospace/.test(t.font) && (Number(/([0-9.]+)px/.exec(t.font)?.[1] ?? 0) >= 10.5);
  const proto = CanvasRenderingContext2D.prototype;
  type Box = { x: number; y: number; w: number; h: number };
  const paths = new WeakMap<CanvasRenderingContext2D, Box | null>();
  const merged = (a: Box | null, b: Box): Box | null => !a ? b : { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.max(a.x + a.w, b.x + b.w) - Math.min(a.x, b.x), h: Math.max(a.y + a.h, b.y + b.h) - Math.min(a.y, b.y) };
  const point = (ctx: CanvasRenderingContext2D, x: number, y: number): void => {
    const m = ctx.getTransform();
    const X = m.a * x + m.c * y + m.e, Y = m.b * x + m.d * y + m.f;
    paths.set(ctx, merged(paths.get(ctx) ?? null, { x: X, y: Y, w: 0, h: 0 }));
  };
  const boxOf = (ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number): Box | null => {
    const m = ctx.getTransform();
    const pts = [[x0, y0], [x1, y0], [x0, y1], [x1, y1]].map(([x, y]) => [m.a * x! + m.c * y! + m.e, m.b * x! + m.d * y! + m.f] as [number, number]);
    const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
    const x = Math.min(...xs), y = Math.min(...ys);
    return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
  };
  const rawStack = (): string => new Error().stack ?? '';
  const markStack = (raw = rawStack()): string => /signal-draw\.ts|paintSignalMarks|drawMark|drawExhaustion|drawUnusual|drawOrders|venue-marks\.ts|drawVenueMark/.test(raw) ? raw.split('\n').slice(1, 5).join(' | ') : '';
  const recordShape = (ctx: CanvasRenderingContext2D, box: Box | null, stroke: boolean): void => {
    if (!probe.enabled || !probe.cur || ctx.canvas !== probe.overlay || !box) return;
    const m = ctx.getTransform(), scale = Math.sqrt(Math.abs(m.a * m.d - m.b * m.c)) || 1;
    const pad = stroke ? (ctx.lineWidth * scale) / 2 : 0;
    const out = { x: box.x - pad, y: box.y - pad, w: box.w + 2 * pad, h: box.h + 2 * pad };
    const raw = rawStack();
    if (/paintExtremes/.test(raw)) {
      if (!stroke) probe.cur.tagBoxes.push({ ...out, stack: raw.split('\n').slice(1, 5).join(' | ') });
      return;
    }
    // RTB: the price tag and its countdown on the axis are avoided like the extreme tags (phone details S1/S2).
    if (/#axisTag/.test(raw)) {
      if (!stroke) probe.cur.priceTagBoxes.push({ ...out, stack: raw.split('\n').slice(1, 5).join(' | ') });
      return;
    }
    const site = raw.split('\n')[4] ?? '';
    if (/^\s*at #paintOverlay \(/.test(site)) {
      // RTB: the countdown box under (or above) the price tag: its outline is drawn directly in #paintOverlay, 15 CSS px tall.
      if (stroke && Math.abs(out.h / scale - 15) < 0.05) probe.cur.priceTagBoxes.push({ ...out, stack: raw.split('\n').slice(1, 5).join(' | ') });
      return;
    }
    // RTB: a footprint cell's imbalance frame (the default painter's strokeRect or the cells style's outlines).
    if (stroke && /^\s*at (paintFootprint|paintCells) \(/.test(site)) {
      probe.cur.frameBoxes.push({ ...out, stack: raw.split('\n').slice(1, 5).join(' | ') });
      return;
    }
    if (/paintLiqPlates|paintLaneNames/.test(raw)) {
      if (!stroke) probe.cur.captionBoxes.push({ ...out, stack: raw.split('\n').slice(1, 5).join(' | ') });
      return;
    }
    if (/paintCandleLevels|candle-draw\.ts/.test(raw)) { probe.cur.levelBoxes.push({ ...out, stack: raw.split('\n').slice(1, 5).join(' | ') }); return; }
    const stack = markStack(raw);
    if (stack) probe.cur.markBoxes.push({ ...out, stack });
  };
  const orig = {
    clearRect: proto.clearRect,
    beginPath: proto.beginPath, moveTo: proto.moveTo, lineTo: proto.lineTo, rect: proto.rect, roundRect: proto.roundRect,
    arc: proto.arc, arcTo: proto.arcTo, quadraticCurveTo: proto.quadraticCurveTo, bezierCurveTo: proto.bezierCurveTo,
    fill: proto.fill, stroke: proto.stroke, fillRect: proto.fillRect, strokeRect: proto.strokeRect,
    fillText: proto.fillText, strokeText: proto.strokeText,
  };
  proto.clearRect = function (this: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void {
    if (probe.overlay === this.canvas) {
      probe.finishCurrent();
      if (probe.enabled) { probe.cur = { textBoxes: [], markBoxes: [], tagBoxes: [], captionBoxes: [], levelBoxes: [], priceTagBoxes: [], frameBoxes: [], figureCount: 0 }; probe.started++; }
    }
    return orig.clearRect.call(this, x, y, w, h);
  };
  proto.beginPath = function (this: CanvasRenderingContext2D): void { paths.set(this, null); return orig.beginPath.call(this); };
  proto.moveTo = function (this: CanvasRenderingContext2D, x: number, y: number): void { point(this, x, y); return orig.moveTo.call(this, x, y); };
  proto.lineTo = function (this: CanvasRenderingContext2D, x: number, y: number): void { point(this, x, y); return orig.lineTo.call(this, x, y); };
  proto.rect = function (this: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void {
    paths.set(this, merged(paths.get(this) ?? null, boxOf(this, x, y, x + w, y + h)!)); return orig.rect.call(this, x, y, w, h);
  };
  proto.roundRect = function (this: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r?: number | DOMPointInit | Iterable<number | DOMPointInit>): void {
    paths.set(this, merged(paths.get(this) ?? null, boxOf(this, x, y, x + w, y + h)!)); return orig.roundRect.call(this, x, y, w, h, r as never);
  };
  proto.arc = function (this: CanvasRenderingContext2D, x: number, y: number, r: number, a: number, b: number, ccw?: boolean): void {
    paths.set(this, merged(paths.get(this) ?? null, boxOf(this, x - r, y - r, x + r, y + r)!)); return orig.arc.call(this, x, y, r, a, b, ccw);
  };
  proto.arcTo = function (this: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number, r: number): void {
    paths.set(this, merged(paths.get(this) ?? null, boxOf(this, Math.min(x1, x2) - r, Math.min(y1, y2) - r, Math.max(x1, x2) + r, Math.max(y1, y2) + r)!)); return orig.arcTo.call(this, x1, y1, x2, y2, r);
  };
  proto.quadraticCurveTo = function (this: CanvasRenderingContext2D, cx: number, cy: number, x: number, y: number): void {
    point(this, cx, cy); point(this, x, y); return orig.quadraticCurveTo.call(this, cx, cy, x, y);
  };
  proto.bezierCurveTo = function (this: CanvasRenderingContext2D, a: number, b: number, c: number, d: number, x: number, y: number): void {
    point(this, a, b); point(this, c, d); point(this, x, y); return orig.bezierCurveTo.call(this, a, b, c, d, x, y);
  };
  proto.fill = function (this: CanvasRenderingContext2D, fillRule?: CanvasFillRule | Path2D, ...rest: never[]): void {
    recordShape(this, paths.get(this) ?? null, false);
    return (orig.fill as (...a: never[]) => void).call(this, ...(fillRule !== undefined ? [fillRule as never, ...rest] : rest));
  };
  proto.stroke = function (this: CanvasRenderingContext2D, pathOrRule?: Path2D | CanvasFillRule, ...rest: never[]): void {
    recordShape(this, paths.get(this) ?? null, true);
    return (orig.stroke as (...a: never[]) => void).call(this, ...(pathOrRule !== undefined ? [pathOrRule as never, ...rest] : rest));
  };
  proto.fillRect = function (this: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void {
    recordShape(this, boxOf(this, x, y, x + w, y + h), false); return orig.fillRect.call(this, x, y, w, h);
  };
  proto.strokeRect = function (this: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void {
    recordShape(this, boxOf(this, x, y, x + w, y + h), true); return orig.strokeRect.call(this, x, y, w, h);
  };
  const recordText = (ctx: CanvasRenderingContext2D, kind: 'fill' | 'stroke', text: string, x: number, y: number): void => {
    if (!probe.enabled || !probe.cur || ctx.canvas !== probe.overlay) return;
    if (/paintExtremes/.test(rawStack())) return; // the tag's background rectangle already records its full box
    if (!/ui-monospace/.test(ctx.font)) return;
    const width = ctx.measureText(text).width;
    const size = Number(/[0-9.]+(?=px)/.exec(ctx.font)?.[0] ?? 10.5);
    const align = ctx.textAlign, baseline = ctx.textBaseline;
    const x0 = align === 'right' || align === 'end' ? x - width : align === 'center' ? x - width / 2 : x;
    const y0 = baseline === 'top' || baseline === 'hanging' ? y : baseline === 'bottom' || baseline === 'ideographic' ? y - size : y - size / 2;
    const m = ctx.getTransform(), scale = Math.sqrt(Math.abs(m.a * m.d - m.b * m.c)) || 1;
    const pad = kind === 'stroke' ? (ctx.lineWidth * scale) / 2 : 0;
    const b = boxOf(ctx, x0, y0, x0 + width, y0 + size);
    if (!b) return;
    probe.cur.textBoxes.push({ x: b.x - pad, y: b.y - pad, w: b.w + 2 * pad, h: b.h + 2 * pad, ink: kind === 'fill', text, font: ctx.font });
    if (kind === 'fill') probe.cur.figureCount++;
  };
  proto.fillText = function (this: CanvasRenderingContext2D, text: string, x: number, y: number, maxWidth?: number): void {
    recordText(this, 'fill', String(text), x, y); return orig.fillText.call(this, text, x, y, maxWidth);
  };
  proto.strokeText = function (this: CanvasRenderingContext2D, text: string, x: number, y: number, maxWidth?: number): void {
    recordText(this, 'stroke', String(text), x, y); return orig.strokeText.call(this, text, x, y, maxWidth);
  };
}

class Cdp {
  #ws: WebSocket; #n = 0; #pending = new Map<number, { ok: (v: any) => void; fail: (e: Error) => void; timer: ReturnType<typeof setTimeout> }>();
  sessionId = '';
  constructor(ws: WebSocket) {
    this.#ws = ws;
    ws.addEventListener('message', ev => { const m = JSON.parse(String(ev.data)) as { id?: number; error?: { message: string }; result?: unknown }; if (m.id && this.#pending.has(m.id)) { const p = this.#pending.get(m.id)!; this.#pending.delete(m.id); clearTimeout(p.timer); if (m.error) p.fail(new Error(m.error.message)); else p.ok(m.result); } });
    ws.addEventListener('close', () => { for (const p of this.#pending.values()) { clearTimeout(p.timer); p.fail(new Error('CDP closed')); } this.#pending.clear(); });
  }
  send<T = unknown>(method: string, params: Record<string, unknown> = {}, useSession = true, timeoutMs = 180000): Promise<T> {
    return new Promise((ok, fail) => {
      const id = ++this.#n;
      const timer = setTimeout(() => { this.#pending.delete(id); fail(new Error(`${method} timed out`)); }, timeoutMs);
      this.#pending.set(id, { ok, fail, timer });
      this.#ws.send(JSON.stringify({ id, method, params, ...(useSession && this.sessionId ? { sessionId: this.sessionId } : {}) }));
    });
  }
  async eval<T>(expression: string): Promise<T> {
    const r = await this.send<{ result: { value: T; description?: string }; exceptionDetails?: unknown }>('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.result.description ?? JSON.stringify(r.exceptionDetails));
    return r.result.value;
  }
}

test('real-page overlap sweep: no mark box meets a figure box across widths, sizes, styles, timeframes, units, closed and live candles', { skip: !runProof, timeout: 900000 }, async () => {
  const chrome = chromeOf();
  assert.ok(chrome, 'an installed Chrome/Chromium is needed (set FP_CHROME); no browser download is performed');
  const cwd = process.cwd();
  const vite = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--config', 'vite.config.mts', '--host', '127.0.0.1', '--port', '49331', '--strictPort'], { cwd, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  let viteOut = '';
  vite.stdout.on('data', d => { viteOut += String(d); });
  vite.stderr.on('data', d => { viteOut += String(d); });
  const waitServer = async (): Promise<void> => { const end = Date.now() + 30000; while (Date.now() < end) { const clean = viteOut.replace(/\x1b\[[0-9;]*m/g, ''); if (/localhost:49331\/|127\.0\.0\.1:49331\//.test(clean) && /ready in/.test(clean)) return; if (vite.exitCode !== null) throw new Error(`vite exited ${vite.exitCode}: ${viteOut.slice(-1000)}`); await delay(100); } throw new Error(`vite did not start: ${viteOut.slice(-1000)}`); };
  let chromeChild: ReturnType<typeof spawn> | null = null;
  let profile = '';
  try {
    await waitServer();
    profile = fs.mkdtempSync(path.join(os.tmpdir(), 'rtb-fp-overlap-'));
    chromeChild = spawn(chrome, [`--user-data-dir=${profile}`, '--remote-debugging-address=127.0.0.1', '--remote-debugging-port=0', '--disable-background-networking', '--disable-component-update', '--disable-sync', '--no-first-run', '--disable-domain-reliability', '--disable-quic', '--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1', '--no-default-browser-check', '--window-size=1920,1080', 'about:blank'], { cwd, stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
    const endpoint = await new Promise<string>((resolve, reject) => {
      let log = ''; const timer = setTimeout(() => reject(new Error(`CDP endpoint timeout: ${log}`)), 15000);
      chromeChild!.on('error', reject); chromeChild!.once('exit', code => { clearTimeout(timer); reject(new Error(`Chrome exited ${code}: ${log}`)); });
      chromeChild!.stderr!.on('data', d => { log = (log + String(d)).slice(-4000); const m = /DevTools listening on (ws:\/\/127\.0\.0\.1:[0-9]+\/devtools\/browser\/[^\s]+)/.exec(log); if (m) { clearTimeout(timer); resolve(m[1]!); } });
    });
    const ws = new WebSocket(endpoint); await once(ws, 'open');
    const cdp = new Cdp(ws);
    const { targetInfos } = await cdp.send<{ targetInfos: { type: string; targetId: string }[] }>('Target.getTargets', {}, false);
    const target = targetInfos.find(t => t.type === 'page'); assert.ok(target, 'page target');
    const { sessionId } = await cdp.send<{ sessionId: string }>('Target.attachToTarget', { targetId: target.targetId, flatten: true }, false);
    cdp.sessionId = sessionId;
    await cdp.send('Page.enable'); await cdp.send('Runtime.enable'); await cdp.send('Page.bringToFront');
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: `(${installFakeLevels.toString()})()` });
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: `(${installProbe.toString()})()` });
    const allWidths = [
      { w: 360, h: 640, dpr: 3, mobile: true, tag: '360x640 DPR3 mobile' },
      { w: 360, h: 800, dpr: 3, mobile: true, tag: '360x800 DPR3 mobile' },
      { w: 390, h: 844, dpr: 3, mobile: true, tag: '390x844 DPR3 mobile' },
      { w: 844, h: 390, dpr: 3, mobile: true, tag: '844x390 DPR3 phone landscape' },
      { w: 780, h: 360, dpr: 3, mobile: true, tag: '780x360 DPR3 phone landscape' },
      { w: 411, h: 890, dpr: 2.25, mobile: true, tag: '411x890 DPR2.25 mobile' },
      { w: 412, h: 915, dpr: 3, mobile: true, tag: '412x915 DPR3 mobile' },
      { w: 820, h: 1180, dpr: 2, mobile: false, tag: '820x1180 DPR2' },
      { w: 1366, h: 768, dpr: 1, mobile: false, tag: '1366x768 DPR1' },
      { w: 1920, h: 1080, dpr: 1, mobile: false, tag: '1920x1080 DPR1' },
    ];
    const onlyWidth = (process.env.RTB_OVERLAP_ONLY ?? '').split(',').filter(Boolean);
    const widths = onlyWidth.length ? allWidths.filter(x => onlyWidth.includes(String(x.w))) : allWidths;
    const results: { tag: string; frames: number; framesWithMarks: number; figures: number; marks: number; frameBoxes: number; tags: number; captions: number; priceTags: number; tagHits: number; captionHits: number; priceHits: number; hits: number; samples: unknown[]; tableCheck: null | { w: number; h: number; canvasH: number; paneH: number; needed: number; more: string; signH: number; allCanvasH: number; nameHits: number; nameSamples: unknown[]; names: number; figures: number }; rowChecks: { side: string; w: number; h: number; tf: string; rows: number; mapFigures: number; whole: number; cut: number; hidden: number; more: string; signH: number; barsH: number; mainH: number; capShare: number; names: number; step: number }[] }[] = [];
    for (const cfg of widths) {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: cfg.w, height: cfg.h, deviceScaleFactor: cfg.dpr, mobile: cfg.mobile });
      await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: cfg.mobile, maxTouchPoints: cfg.mobile ? 5 : 1 });
      const url = `http://127.0.0.1:49331/?source=server&coin=BTC&_fp=${Date.now()}`;
      await cdp.send('Page.navigate', { url });
      const ready = await cdp.eval<string>(`new Promise((resolve, reject) => {
        const end = performance.now() + 30000;
        const look = () => {
          const h = window.__hlm;
          if (h && h.heat && h.heat.overlay && h.store && h.hub && h.store.state.markets.length > 0 && document.visibilityState === 'visible') resolve(document.visibilityState);
          else if (performance.now() > end) reject(new Error('page not ready: ' + document.visibilityState + ' ' + !!h));
          else setTimeout(look, 100);
        };
        look();
      })`);
      assert.equal(ready, 'visible');
      // Instrument the existing overlay context's prototype hooks (installed before page scripts, pointed at this overlay).
      const summary = await cdp.eval<{ frames: number; framesWithMarks: number; figures: number; marks: number; frameBoxes: number; tags: number; captions: number; priceTags: number; tagHits: number; captionHits: number; priceHits: number; hits: number; samples: unknown[]; configs: number; tableCheck: null | { w: number; h: number; canvasH: number; paneH: number; needed: number; more: string; signH: number; allCanvasH: number; nameHits: number; nameSamples: unknown[]; names: number; figures: number }; rowChecks: { side: string; w: number; h: number; tf: string; rows: number; mapFigures: number; whole: number; cut: number; hidden: number; more: string; signH: number; barsH: number; mainH: number; capShare: number; names: number; step: number }[] }>(`(async () => {
        const h = window.__hlm, probe = window.__fpProbe;
        probe.overlay = h.heat.overlay;
        const frames = (n = 2) => new Promise(resolve => { let left = n; const step = () => (--left <= 0 ? resolve() : requestAnimationFrame(step)); requestAnimationFrame(step); });
        const waitFor = async (fn, ms = 20000) => { const end = performance.now() + ms; while (performance.now() < end) { try { if (fn()) return true; } catch {} await new Promise(r => setTimeout(r, 80)); } return false; };
        const enter = document.querySelector('.rtb-fp-tool');
        const click = enter && enter.offsetParent ? enter : document.querySelector('.rtb-fp-tab');
        if (!click) throw new Error('no footprint mode entry on page');
        click.click();
        if (!await waitFor(() => h.heat.root.classList.contains('rtb-fp-active'), 10000)) throw new Error('mode did not enter');
        await frames(3);
        const ensureSignals = () => {
          const fp = h.store.state.footprint;
          h.store.set({ footprint: { ...fp, signalExhaustion: true, signalUnusual: true, signalOrders: true, signalPocPath: true, signalMinOrderUsd: 25000, markets: 'chart' } });
        };
        ensureSignals();
        await waitFor(() => h.hub.prints.items.length > 0, 15000);
        let configs = 0;
        const tfs = ['1m', '5m', '15m', '1h'], units = ['usd', 'coin'], sizes = ['normal', 'medium', 'large'], styles = ['bars', 'delta', 'volume', 'cells'];
        for (const tf of tfs) {
          h.store.set({ timeframe: tf });
          const loaded = await waitFor(() => h.store.state.timeframe === tf && h.heat.footprintData.bars.size > 0, 20000);
          if (!loaded) throw new Error('no footprint bars for ' + tf);
          ensureSignals();
          await frames(3);
          for (const unit of units) for (const size of sizes) for (const style of styles) {
            const state = h.store.state, fp = state.footprint;
            probe.enabled = true; probe.cur = null;
            window.__fpState = { w: ${cfg.w}, h: ${cfg.h}, units: unit, numberSize: size, style, timeframe: tf };
            h.store.set({
              units: unit,
              footprint: { ...fp, signalExhaustion: true, signalUnusual: true, signalOrders: true, signalPocPath: true, signalMinOrderUsd: 25000, markets: 'chart', style: style === 'bars' ? undefined : style, numberSize: size === 'normal' ? undefined : size },
            });
            h.heat.invalidate();
            await frames(2);
            probe.finishCurrent();
            probe.enabled = false;
            configs++;
          }
        }
        // Lane captions (take profits, levels, stops) must stay clear of footprint figures, marks, badges and value brackets.
        h.store.set({ timeframe: '15m' });
        if (!await waitFor(() => h.store.state.timeframe === '15m' && (h.store.state.candlesTimeframe === undefined || h.store.state.candlesTimeframe === '' || h.store.state.candlesTimeframe === '15m') && h.store.state.candles.length > 0 && h.heat.footprintData.bars.size > 0, 20000)) throw new Error('no footprint bars for caption check');
        await frames(4); h.heat.fit();
        await frames(10);
        // Keep the live footprint rows tall enough to meet the lane caption at the top of the plot, as on a tight price axis.
        {
          const bars = [...h.heat.footprintData.bars.values()], newest = bars.reduce((a, b) => (b.t > a.t ? b : a), bars[0]);
          const step = h.heat.footprintData.step, v = h.heat.view;
          if (newest && newest.rows.length && step > 0) {
            const lo = newest.rows[0][0], hi = newest.rows[newest.rows.length - 1][0] + step, pad = Math.max(step * 2, (hi - lo) * 0.15);
            h.heat.setModeView({ t0: v.t0, t1: v.t1, p0: lo - pad, p1: hi + pad }, h.store.state.followLive, v.t1 - Date.now());
            await frames(3);
          }
        }
        ensureSignals();
        await frames(3);
        const liqConfigs = [
          { name: 'takes', liq: false, stops: false, takes: true, split: 'none'  },
          { name: 'levels+takes', liq: true, stops: false, takes: true, split: 'none'  },
          { name: 'levels+stops+takes', liq: true, stops: true, takes: true, split: 'kinds'  },
        ];
        for (const lc of liqConfigs) {
          const cur = h.store.state;
          h.store.set({ takesLane: true, liqLevels: { ...cur.liqLevels, on: true, group: 'all', split: lc.split, liq: lc.liq, stops: lc.stops, takes: lc.takes } });
          await waitFor(() => h.hub.liqLevels.state === 'ready' || h.hub.liqLevels.state === 'unavailable', 15000);
          await frames(4);
          const st = h.store.state, fp = st.footprint;
          probe.enabled = true; probe.cur = null;
          window.__fpState = { w: ${cfg.w}, h: ${cfg.h}, liq: lc.name, timeframe: '15m' };
          h.store.set({ units: 'usd', footprint: { ...fp, signalExhaustion: true, signalUnusual: true, signalOrders: true, signalPocPath: true, signalMinOrderUsd: 25000, markets: 'chart', style: undefined, numberSize: undefined } });
          h.heat.invalidate();
          await frames(3);
          probe.finishCurrent();
          probe.enabled = false;
          configs++;
        }
        // RTB (phone details S1/S2): at the live edge the price tag and its countdown stay clear of the live candle's figures,
        // frames, marks and badges at 360/390/411 px on 1m, 15m, 1h and 1d (book profile off, as on the owner's phone).
        if ([360, 390, 411].includes(${cfg.w})) {
          h.store.set({ timeframe: '15m', units: 'usd', show: { ...h.store.state.show, profile: false } });
          const fp0 = h.store.state.footprint;
          h.store.set({ footprint: { ...fp0, style: undefined, numberSize: 'normal', signalExhaustion: true, signalUnusual: true, signalOrders: true, signalPocPath: true, signalMinOrderUsd: 25000, markets: 'chart' } });
          await waitFor(() => h.store.state.timeframe === '15m' && h.heat.footprintData.bars.size > 0, 20000);
          for (const tf of ['1m', '15m', '1h', '1d']) {
            h.store.set({ timeframe: tf });
            await waitFor(() => h.store.state.timeframe === tf && h.heat.footprintData.bars.size > 0, 25000);
            ensureSignals();
            await frames(3);
            h.heat.fit();
            await frames(8);
            ensureSignals();
            probe.enabled = true; probe.cur = null;
            window.__fpState = { w: ${cfg.w}, h: ${cfg.h}, tf, check: 'price-tag' };
            h.heat.invalidate();
            await frames(4);
            probe.finishCurrent(); probe.enabled = false;
            configs++;
          }
          h.store.set({ show: { ...h.store.state.show, profile: true } });
        }
        // RTB (phone details S3/S4): the owner's seven statistics at a phone's width: the Bar stats pane is tall enough for
        // every row whole (20 px each at least) and no row name covers a figure of the first candle.
        let tableCheck = null;
        if ([360, 390, 411].includes(${cfg.w})) {
          h.store.set({ timeframe: '15m', units: 'usd', show: { ...h.store.state.show, profile: true } });
          await waitFor(() => h.store.state.timeframe === '15m' && h.heat.footprintData.bars.size > 0, 20000);
          h.store.set({ barStats: ['vol', 'delta', 'poc', 'pocMove', 'pocPos', 'imbalances', 'stacked'] });
          await frames(8);
          const barsEl = document.querySelector('.pane.bars'), canvas = barsEl ? barsEl.querySelector('canvas') : null;
          const paneRect = barsEl ? barsEl.getBoundingClientRect() : null, canvasRect = canvas ? canvas.getBoundingClientRect() : null;
          const proto = CanvasRenderingContext2D.prototype, origFill = proto.fillText;
          const names = [], figures = [];
          proto.fillText = function (text, x, y, maxWidth) {
            const st = new Error().stack || '';
            if (/#strip/.test(st)) {
              const font = this.font || '', w = this.measureText(String(text)).width, size = Number(/[0-9.]+(?=px)/.exec(font)?.[0] ?? 11);
              const align = this.textAlign, base = this.textBaseline;
              const x0 = align === 'right' || align === 'end' ? x - w : align === 'center' ? x - w / 2 : x;
              const y0 = base === 'top' || base === 'hanging' ? y : base === 'bottom' || base === 'ideographic' ? y - size : y - size / 2;
              const m = this.getTransform(), scale = Math.sqrt(Math.abs(m.a * m.d - m.b * m.c)) || 1;
              const box = { x: m.a * x0 + m.e, y: m.b * x0 + m.d * y0 + m.f, w: w * scale, h: size * scale };
              if (/ui-sans-serif/.test(font)) names.push({ box, text: String(text), scale });
              else if (/ui-monospace/.test(font)) figures.push({ box, text: String(text) });
            }
            return origFill.call(this, text, x, y, maxWidth);
          };
          h.store.set({ barStats: [...h.store.state.barStats] });
          await waitFor(() => names.length > 0 || figures.length > 0, 3000);
          await frames(3);
          proto.fillText = origFill;
          let nameHits = 0; const nameSamples = [];
          for (const nm of names) {
            // The name's plate: 4 px left of its text and 6 px after it (draw uses x=2, width = text + 10, text at x=6).
            const plate = { x: 2 * nm.scale, y: nm.box.y - 2 * nm.scale, w: nm.box.w + 10 * nm.scale, h: nm.box.h + 4 * nm.scale };
            for (const fig of figures) {
              if (plate.x < fig.box.x + fig.box.w - 1e-6 && plate.x + plate.w > fig.box.x + 1e-6 && plate.y < fig.box.y + fig.box.h - 1e-6 && plate.y + plate.h > fig.box.y + 1e-6) {
                nameHits++;
                if (nameSamples.length < 6) nameSamples.push({ name: nm.text, plate, figure: fig.text, figBox: fig.box });
              }
            }
          }
          // All statistics on a phone: more than fit scroll by finger, and the pane says there are rows below.
          h.store.set({ barStats: ['vol', 'delta', 'cvd', 'deltaPct', 'buyVol', 'sellVol', 'takerDelta', 'cover', 'venueAgree', 'maxBuy', 'maxSell', 'poc', 'pocMove', 'pocPos', 'imbalances', 'stacked', 'trades', 'buys', 'sells', 'avgTrade', 'avgBuy', 'avgSell', 'fills', 'avgFill', 'sizeSkew', 'whaleShare', 'deltaRetail', 'deltaWhales', 'cvdRetail', 'cvdWhales', 'range', 'closePos', 'effort', 'divergence', 'oiChange', 'oiQuad', 'liq', 'liqNet'] });
          await frames(8);
          const allCanvas = barsEl ? barsEl.querySelector('canvas') : null, allRect = allCanvas ? allCanvas.getBoundingClientRect() : null;
          const allMore = barsEl ? barsEl.dataset.rtbMore ?? '' : '';
          const signH = barsEl ? parseFloat(getComputedStyle(barsEl, '::after').height || '0') : 0;
          tableCheck = { w: ${cfg.w}, h: ${cfg.h}, canvasH: canvasRect ? canvasRect.height : 0, paneH: paneRect ? paneRect.height : 0, needed: 6 + 7 * 20, more: allMore, signH, allCanvasH: allRect ? allRect.height : 0, nameHits, nameSamples, names: names.length, figures: figures.length };
        }
        // RTB (phone details follow-up): the footprint's figures come first. Either way up, Bar stats grows only within
        // its cap (sideways 38 % of the main area, upright 30 %, rounded down to whole rows); figures print on 15m and 1h,
        // rows at rest are whole, and the more-rows sign shows exactly when rows are hidden.
        const phoneSide = ((${cfg.w} === 844 && ${cfg.h} === 390) || (${cfg.w} === 780 && ${cfg.h} === 360)) ? 'sideways'
          : ((${cfg.w} === 360 && ${cfg.h} === 640) || (${cfg.w} === 390 && ${cfg.h} === 844) || (${cfg.w} === 411 && ${cfg.h} === 890)) ? 'upright' : '';
        let rowChecks = [];
        if (phoneSide) {
          const ROW_SETS = { 3: ['delta', 'cvd', 'vol'], 7: ['vol', 'delta', 'poc', 'pocMove', 'pocPos', 'imbalances', 'stacked'], 12: ['vol', 'delta', 'poc', 'pocMove', 'pocPos', 'imbalances', 'stacked', 'cvd', 'buyVol', 'sellVol', 'takerDelta', 'cover'] };
          h.store.set({ show: { ...h.store.state.show, profile: false } });
          const fpR = h.store.state.footprint;
          h.store.set({ footprint: { ...fpR, style: undefined, numberSize: 'normal', signalExhaustion: true, signalUnusual: true, signalOrders: true, signalPocPath: true, signalMinOrderUsd: 25000, markets: 'chart' } });
          const barsEl = document.querySelector('.pane.bars'), canvasEl = barsEl ? barsEl.querySelector('canvas') : null;
          const proto = CanvasRenderingContext2D.prototype;
          const countMapFigures = async () => {
            const orig = proto.fillText; let n = 0;
            proto.fillText = function (text, x, y, maxWidth) {
              if (this.canvas === h.heat.overlay && /ui-monospace/.test(this.font || '') && Number(/([0-9.]+)px/.exec(this.font || '')?.[1] ?? 0) >= 10.5) n++;
              return orig.call(this, text, x, y, maxWidth);
            };
            h.heat.invalidate();
            await frames(3);
            proto.fillText = orig;
            return n;
          };
          for (const tf of ['15m', '1h']) {
            h.store.set({ timeframe: tf });
            await waitFor(() => h.store.state.timeframe === tf && h.heat.footprintData.bars.size > 0, 25000);
            ensureSignals();
            for (const n of [3, 7, 12]) {
              h.store.set({ barStats: ROW_SETS[n] });
              await frames(4);
              await new Promise(r => setTimeout(r, 720)); // let the footprint LOD fade settle
              await frames(4);
              const mapFigures = await countMapFigures();
              const mainEl = document.querySelector('main');
              const mainRect = mainEl ? mainEl.getBoundingClientRect() : null, barsRect = barsEl ? barsEl.getBoundingClientRect() : null, canvasRect = canvasEl ? canvasEl.getBoundingClientRect() : null;
              const capShare = phoneSide === 'sideways' ? 0.38 : 0.30;
              const origF = proto.fillText; const nameYs = [];
              proto.fillText = function (text, x, y, maxWidth) {
                const st = new Error().stack || '';
                if (/#strip/.test(st) && /ui-sans-serif/.test(this.font || '') && this.canvas === canvasEl) nameYs.push(y);
                return origF.call(this, text, x, y, maxWidth);
              };
              h.store.set({ barStats: [...ROW_SETS[n]] });
              await waitFor(() => nameYs.length > 0, 3000);
              await frames(3);
              proto.fillText = origF;
              const ys = [...new Set(nameYs.map(v => Math.round(v * 100) / 100))].sort((a, b) => a - b);
              let pitch = 20;
              if (ys.length >= 2) { const diffs = ys.slice(1).map((v, i) => v - ys[i]).filter(d => d > 0.5); if (diffs.length) { diffs.sort((a, b) => a - b); pitch = diffs[Math.floor(diffs.length / 2)]; } }
              const ph = canvasRect ? canvasRect.height : 0;
              let whole = 0, cut = 0;
              for (const cy of ys) {
                const top = cy - (pitch - 1) / 2, bottom = top + pitch;
                if (!(top < ph - 0.01 && bottom > 0.01)) continue;
                if (top >= -0.01 && bottom <= ph + 0.01) whole++; else cut++;
              }
              const hidden = Math.max(0, n - whole);
              const moreAttr = barsEl ? barsEl.dataset.rtbMore ?? '' : '';
              const signH = barsEl ? parseFloat(getComputedStyle(barsEl, '::after').height || '0') : 0;
              rowChecks.push({ side: phoneSide, w: ${cfg.w}, h: ${cfg.h}, tf, rows: n, mapFigures, whole, cut, hidden, more: moreAttr, signH: Number.isFinite(signH) ? signH : 0, barsH: barsRect ? barsRect.height : 0, mainH: mainRect ? mainRect.height : 0, capShare, names: ys.length, step: pitch });
            }
          }
          h.store.set({ show: { ...h.store.state.show, profile: true } });
        }
        return { frames: probe.totals.frames, framesWithMarks: probe.totals.framesWithMarks, figures: probe.totals.figures, marks: probe.totals.marks, frameBoxes: probe.totals.cellFrames, tags: probe.totals.tags, captions: probe.totals.captions, priceTags: probe.totals.priceTags, tagHits: probe.totals.tagHits, captionHits: probe.totals.captionHits, priceHits: probe.totals.priceHits, hits: probe.totals.hits, samples: probe.hitSamples, configs, tableCheck, rowChecks };
      })()`);
      results.push({ tag: cfg.tag, ...summary });
      if (summary.tableCheck) console.log(`table ${cfg.tag}: ` + JSON.stringify(summary.tableCheck));
      if (summary.rowChecks.length) console.log(`rows ${cfg.tag}: ` + JSON.stringify(summary.rowChecks));
      console.log(`overlap ${cfg.tag}: configs=${summary.configs} frames=${summary.frames} framesWithMarks=${summary.framesWithMarks} figures=${summary.figures} marks=${summary.marks} framesBoxes=${summary.frameBoxes} tags=${summary.tags} captions=${summary.captions} priceTags=${summary.priceTags} tagHits=${summary.tagHits} captionHits=${summary.captionHits} priceHits=${summary.priceHits} hits=${summary.hits}`);
      if (summary.hits || summary.tagHits || summary.captionHits || summary.priceHits) console.log(JSON.stringify(summary.samples.slice(0, 5)));
    }
    const tableChecks = results.map(r => r.tableCheck).filter((t): t is NonNullable<typeof t> => t !== null);
    for (const t of tableChecks) {
      assert.equal(t.nameHits, 0, `${t.w}x${t.h}: no row name covers a figure of the first candle (${JSON.stringify(t.nameSamples.slice(0, 3))})`);
      assert.ok(t.allCanvasH < 38 * 20, `${t.w}x${t.h}: all statistics are taller than the pane and scroll (${t.allCanvasH}px)`);
      assert.equal(t.more, 'yes', `${t.w}x${t.h}: the pane says rows are below when all statistics overflow`);
      assert.ok(t.signH > 0, `${t.w}x${t.h}: the more-rows sign is drawn (${t.signH}px)`);
    }
    assert.ok(tableChecks.length > 0, 'the phone table checks ran');
    const rowChecks = results.flatMap(r => r.rowChecks);
    for (const c of rowChecks) {
      const label = `${c.w}x${c.h} ${c.side} ${c.tf} ${c.rows} rows`;
      assert.ok(c.mapFigures > 0, `${label}: the footprint prints figures in the map (${c.mapFigures})`);
      assert.equal(c.cut, 0, `${label}: rows at rest are whole (${c.cut} cut of ${c.names} named rows)`);
      assert.equal(c.more, c.hidden > 0 ? 'yes' : 'no', `${label}: the more-rows sign shows exactly when rows are hidden (hidden ${c.hidden}, more "${c.more}")`);
      assert.equal(c.signH > 0, c.hidden > 0, `${label}: the chevron is drawn exactly when rows are hidden (${c.signH}px)`);
      assert.ok(c.whole >= 1, `${label}: at least one whole row shows (${c.whole})`);
      assert.ok(c.barsH <= c.mainH * c.capShare + 0.51, `${label}: Bar stats ${c.barsH}px stays within ${Math.round(c.capShare * 100)} % of main ${c.mainH}px`);
    }
    assert.equal(rowChecks.length, 5 * 2 * 3, `phone rows checks ran (${rowChecks.length})`);
    const total = results.reduce((a, r) => ({ frames: a.frames + r.frames, framesWithMarks: a.framesWithMarks + r.framesWithMarks, figures: a.figures + r.figures, marks: a.marks + r.marks, frameBoxes: a.frameBoxes + r.frameBoxes, tags: a.tags + r.tags, captions: a.captions + r.captions, priceTags: a.priceTags + r.priceTags, tagHits: a.tagHits + r.tagHits, captionHits: a.captionHits + r.captionHits, priceHits: a.priceHits + r.priceHits, hits: a.hits + r.hits }), { frames: 0, framesWithMarks: 0, figures: 0, marks: 0, frameBoxes: 0, tags: 0, captions: 0, priceTags: 0, tagHits: 0, captionHits: 0, priceHits: 0, hits: 0 });
    console.log('OVERLAP TOTAL ' + JSON.stringify(total));
    assert.equal(total.hits, 0, 'no mark box may meet a figure box');
    assert.equal(total.tagHits, 0, 'no extreme tag may meet a footprint figure, mark or venue badge');
    assert.equal(total.captionHits, 0, 'no lane caption may meet a footprint figure, mark, venue badge or value bracket');
    assert.equal(total.priceHits, 0, 'no price tag or countdown box may meet a footprint figure, frame, mark, venue badge or value bracket');
    assert.ok(total.priceTags > 0, `price tags were checked (${total.priceTags})`);
    assert.ok(total.captions > 0, `lane captions were checked (${total.captions})`);
    assert.ok(total.tags > 20, `extreme tags were checked (${total.tags})`);
    assert.ok(total.marks > 1000, `marks were checked (${total.marks})`);
    assert.ok(total.figures > 1000, `figures were checked (${total.figures})`);
    ws.close();
  } finally {
    try { vite.kill(); } catch { /* ignore */ }
    if (chromeChild && chromeChild.exitCode === null) { try { chromeChild.kill(); } catch { /* ignore */ } await once(chromeChild, 'exit').catch(() => undefined); }
    if (profile) { try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* ignore */ } }
  }
});
