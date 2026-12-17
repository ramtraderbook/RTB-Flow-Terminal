/**
 * A local stand-in for the levels service's PnL positions routes, for work on the page (never deployed). It serves made-up files
 * (`positions-fixture.mts`) on the five routes with the service's headers (CORS with `Authorization` allowed and `Retry-After` exposed,
 * `private, no-store`, the dots gzip-encoded), and checks a pass the way the gate's rule reads (`v1.<payload>.<signature>` with `ent` 10 or
 * more and an `exp` ahead; the signature is not checked: no key is held here): 403 `{"error":"plus_required"}` otherwise.
 *
 * The data link too (Addendum B, 2026-12-02): the Plus Worker's `GET /v1/link` hands a pass of Plus's level the link
 * `http://127.0.0.1:<port>/v1/k/<token>/`, under which the five routes answer with no pass, `public` (60 s for the index and today's two files,
 * an hour for a sealed day's), as the levels service's link build does; a wrong token, or every link read with `--link refuse`, 403
 * `plus_required`, `no-store`; `--link 404`, every positions path under the token 404, as the build before it (aa89c8b) answers. `--link off`:
 * no link (the Worker's 404), so the page reads with the pass.
 * Every positions read is logged, by the link or with the pass.
 *
 *   npm run build:tools && node build/tools/scripts/positions-mock.mjs --port 8797 [--dist dist] [--prices binance] [--mode ok|503|refuse]
 *     [--link ok|refuse|404|off] [--gap 3] [--days 7] [--upstream https://levels.liquiditymapper.com]
 *
 * Then open the page with `?levels=http://127.0.0.1:8797/v1/btc/liquidations.json&plus=http://127.0.0.1:8797/v1&source=browser`.
 *
 * - `--dist`: also serves that folder (a build of the page) at `/`, so page and service share one origin.
 * - `--prices binance`: the entries follow Binance's real BTCUSDT perpetual 15-minute candles (one public request at the start), so the dots
 *   sit on the chart's own candles; without it, or if that fails, a random walk.
 * - `--upstream`: the free levels files (`/v1/btc/…`) are fetched from there without any pass, so the page's liquidation levels draw; every
 *   other paid path answers 503 `plus_unavailable` (never a refusal, which would make the page drop its pass), and the Plus Worker's routes
 *   (`?plus=`) answer as a quiet stand-in: no link (404), a renewal hands back the pass it was sent.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { makeFixtures, type Candle, type Fixtures } from './positions-fixture.mts';

const args = process.argv.slice(2);
const arg = (name: string, fallback: string): string => { const i = args.indexOf(`--${name}`); return i >= 0 && args[i + 1] !== undefined ? args[i + 1]! : fallback; };
const PORT = Number(arg('port', '8797')), DIST = arg('dist', ''), MODE = arg('mode', 'ok'), UPSTREAM = arg('upstream', ''), PRICES = arg('prices', '');
const DAYS = Number(arg('days', '7')), GAP = Number(arg('gap', '0')), LINK = arg('link', 'ok');
/** The link's token for this run (one slot: the service's rotates every 12 hours). */
const TOKEN = Buffer.from(Array.from({ length: 32 }, (_, i) => (i * 37 + Date.now()) & 255)).toString('base64url').slice(0, 43);
const MINUTE = 60_000;

/** The real path of BTC, 15-minute candles from Binance's public API, or none. */
async function binanceCandles(from: number): Promise<Candle[]> {
  const out: Candle[] = [];
  for (let start = from; start < Date.now(); ) {
    const answer = await fetch(`https://fapi.binance.com/fapi/v1/klines?symbol=BTCUSDT&interval=15m&startTime=${start}&limit=1500`, { signal: AbortSignal.timeout(15_000) });
    if (!answer.ok) throw new Error(`klines: ${answer.status}`);
    const rows = await answer.json() as [number, string, string, string, string][];
    if (!rows.length) break;
    for (const r of rows) out.push({ t: r[0], o: Number(r[1]), h: Number(r[2]), l: Number(r[3]), c: Number(r[4]) });
    start = rows[rows.length - 1]![0] + 15 * MINUTE;
    if (rows.length < 1500) break;
  }
  return out;
}

let prices: Candle[] = [];
if (PRICES === 'binance') {
  try { prices = await binanceCandles(Math.floor(Date.now() / 86_400_000) * 86_400_000 - (DAYS + 1) * 86_400_000); console.log(`prices: ${prices.length} candles from Binance`); }
  catch (error) { console.log(`prices: a random walk (${String(error)})`); }
}

let made: { at: number; fixtures: Fixtures; gz: Map<string, Buffer> } | null = null;
/** The files, made again every five minutes (today's anchor moves on, as the service's does at each snapshot). */
function fixtures(): { fixtures: Fixtures; gz: Map<string, Buffer> } {
  const now = Date.now();
  if (made && now - made.at < 5 * MINUTE) return made;
  const f = makeFixtures({ end: now, days: DAYS, gap: GAP, ...(prices.length ? { prices } : {}) });
  const gz = new Map<string, Buffer>();
  for (const [day, files] of f.days) gz.set(day, zlib.gzipSync(JSON.stringify(files.dots)));
  if (f.today) gz.set('today', zlib.gzipSync(JSON.stringify(f.today.dots)));
  made = { at: now, fixtures: f, gz };
  const n = [...f.days.values()].reduce((a, d) => a + (d.dots.rows as unknown[]).length, 0) + (f.today ? (f.today.dots.rows as unknown[]).length : 0);
  console.log(`fixtures: ${f.days.size} days and today (${f.index.today}), ${n} dots`);
  return made;
}

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS', 'Access-Control-Allow-Headers': 'Authorization', 'Access-Control-Expose-Headers': 'Retry-After', 'Access-Control-Max-Age': '86400' };
const PAID = { ...CORS, 'Cache-Control': 'private, no-store', Vary: 'Authorization, Accept-Encoding', 'X-Content-Type-Options': 'nosniff' };

/** Whether a pass is one of Plus's level by its claims (`ent` 10 or more, `exp` ahead): the gate's rule without its signature check. */
function entitled(header: string | undefined): boolean {
  const m = /^Bearer (v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/.exec(header ?? '');
  if (!m) return false;
  try {
    const body = JSON.parse(Buffer.from(m[1]!.split('.')[1]!, 'base64url').toString('utf8')) as { ent?: unknown; exp?: unknown };
    const exp = typeof body.exp === 'number' ? (body.exp > 1e12 ? body.exp : body.exp * 1000) : 0;
    return typeof body.ent === 'number' && body.ent >= 10 && exp > Date.now();
  } catch { return false; }
}

function send(res: http.ServerResponse, status: number, headers: Record<string, string>, body: string | Buffer): void { res.writeHead(status, headers); res.end(body); }
const json = (res: http.ServerResponse, status: number, value: unknown, headers: Record<string, string> = PAID): void => send(res, status, { ...headers, 'Content-Type': 'application/json; charset=utf-8' }, JSON.stringify(value));

/** The headers of a file read through the link: public, cached at the edge (a minute for the live files, an hour for a sealed day's). */
const linked = (name: string): Record<string, string> => ({ ...CORS, 'Cache-Control': `public, max-age=${/\/\d{4}-\d{2}-\d{2}\.json$/.test(name) ? 3600 : 60}`, Vary: 'Accept-Encoding', 'X-Content-Type-Options': 'nosniff' });

function positions(req: http.IncomingMessage, res: http.ServerResponse, name: string, via: 'link' | 'pass'): void {
  // A read through the link is public and asks no pass; one with the pass is private (the gate's rule).
  const H = via === 'link' ? linked(name) : PAID, said = (code: number): void => { console.log(`${via} ${name} ${code}`); };
  if (via === 'pass' && (!entitled(req.headers.authorization) || MODE === 'refuse')) { said(403); json(res, 403, { error: 'plus_required' }); return; }
  if (MODE === '503') { said(503); send(res, 503, { ...PAID, 'Content-Type': 'text/plain; charset=utf-8', 'Retry-After': '30' }, 'positions loading'); return; }
  const { fixtures: f, gz } = fixtures(), text = { ...H, 'Content-Type': 'text/plain; charset=utf-8' };
  const missing = (): void => { said(404); send(res, 404, text, 'no positions file for that day'); };
  const notYet = (): void => { said(503); send(res, 503, { ...PAID, 'Retry-After': '300' }, 'no positions yet'); };
  const file = (value: unknown): void => { said(200); json(res, 200, value, H); };
  const dots = (key: string): void => { const zipped = gz.get(key); if (!zipped) { missing(); return; } said(200); send(res, 200, { ...H, 'Content-Type': 'application/json; charset=utf-8', 'Content-Encoding': 'gzip' }, zipped); };
  if (name === 'positions-index.json') { file(f.index); return; }
  if (name === 'positions-today.json') { if (f.today) file(f.today.day); else notYet(); return; }
  if (name === 'positions-dots-today.json') { if (f.today) dots('today'); else notYet(); return; }
  const day = /^positions\/(\d{4}-\d{2}-\d{2})\.json$/.exec(name), dotsDay = /^positions-dots\/(\d{4}-\d{2}-\d{2})\.json$/.exec(name);
  if (day) { const files = f.days.get(day[1]!); if (files) file(files.day); else missing(); return; }
  if (dotsDay) { dots(dotsDay[1]!); return; }
  said(404); send(res, 404, text, 'not found');
}

const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain; charset=utf-8', '.md': 'text/markdown; charset=utf-8', '.woff2': 'font/woff2', '.map': 'application/json' };
function staticFile(res: http.ServerResponse, urlPath: string): void {
  if (!DIST) { send(res, 404, CORS, 'not found'); return; }
  const root = path.resolve(DIST), file = path.resolve(root, `.${decodeURIComponent(urlPath).replace(/\/$/, '/index.html')}`);
  if (!file.startsWith(root) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { send(res, 404, CORS, 'not found'); return; }
  send(res, 200, { 'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-store' }, fs.readFileSync(file));
}

async function upstream(res: http.ServerResponse, urlPath: string): Promise<void> {
  if (!UPSTREAM) { send(res, 404, CORS, 'not found'); return; }
  try {
    const answer = await fetch(`${UPSTREAM}${urlPath}`, { signal: AbortSignal.timeout(20_000) });
    const body = Buffer.from(await answer.arrayBuffer()), retry = answer.headers.get('retry-after');
    send(res, answer.status, { ...CORS, 'Content-Type': answer.headers.get('content-type') ?? 'application/json', 'Cache-Control': 'no-store', ...(retry ? { 'Retry-After': retry } : {}) }, body);
  } catch (error) { send(res, 502, CORS, String(error)); }
}

http.createServer((req, res) => {
  const url = new URL(req.url ?? '/', `http://127.0.0.1:${PORT}`), p = url.pathname;
  if (req.method === 'OPTIONS') { send(res, 204, CORS, ''); return; }
  const pos = /^\/v1\/plus\/btc\/(positions[a-z-]*(?:\/\d{4}-\d{2}-\d{2})?\.json)$/.exec(p);
  if (pos) { positions(req, res, pos[1]!, 'pass'); return; }
  // The link: the five routes with no pass, under this run's token alone; anything else under a link, or every link read with `--link refuse`, refused.
  const viaLink = /^\/v1\/k\/([A-Za-z0-9_-]{43})\/plus\/btc\/(positions[a-z-]*(?:\/\d{4}-\d{2}-\d{2})?\.json)$/.exec(p);
  if (viaLink && viaLink[1] === TOKEN && LINK === 'ok') { positions(req, res, viaLink[2]!, 'link'); return; }
  // `--link 404`: the service before its link build (aa89c8b) knows no positions path under a good token.
  if (viaLink && viaLink[1] === TOKEN && LINK === '404') { console.log(`link ${viaLink[2]} 404`); send(res, 404, { ...PAID, 'Content-Type': 'text/plain; charset=utf-8' }, 'not found'); return; }
  if (p.startsWith('/v1/k/')) { if (viaLink) console.log(`link ${viaLink[2]} 403`); json(res, 403, { error: 'plus_required' }, { ...CORS, 'Cache-Control': 'no-store' }); return; }
  if (p.startsWith('/v1/plus/')) { json(res, 503, { error: 'plus_unavailable' }, { ...PAID, 'Retry-After': '300' }); return; }
  if (p.startsWith('/v1/btc/')) { void upstream(res, p); return; }
  // The Plus Worker's stand-in: the link for a pass of Plus's level (none with `--link off`); a renewal is busy (the pass runs out when it runs out).
  if (p === '/v1/link') {
    if (LINK === 'off') { send(res, 404, CORS, 'not found'); return; }
    if (!entitled(req.headers.authorization)) { json(res, 403, { error: 'plus_required' }, { ...CORS, 'Cache-Control': 'no-store' }); return; }
    const now = Date.now();
    console.log('link handed out');
    json(res, 200, { base: `http://127.0.0.1:${PORT}/v1/k/${TOKEN}/`, until: now + 12 * 3_600_000, now }, { ...CORS, 'Cache-Control': 'no-store' });
    return;
  }
  if (p === '/v1/pass/renew' && req.method === 'POST') { json(res, 503, { error: 'busy' }, { ...CORS, 'Retry-After': '3600' }); return; }
  if (p.startsWith('/v1/')) { send(res, 404, CORS, 'not found'); return; }
  staticFile(res, p);
}).listen(PORT, '127.0.0.1', () => { fixtures(); console.log(`positions mock on http://127.0.0.1:${PORT} (mode ${MODE}, link ${LINK})`); });
