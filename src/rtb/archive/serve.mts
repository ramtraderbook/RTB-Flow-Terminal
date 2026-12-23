import { open, readFile, realpath } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { isAbsolute, join, relative } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { MAX_FILE_BYTES } from '../../app/archive/archive-source.ts';
import { TILE_LEVELS } from '../../app/archive/tiles.ts';
import { ARCHIVE_POINTER, GENERATION, missing, SNAPSHOTS } from './location.mts';
import { readOrderflowManifestCoverage } from './orderflow-manifest.mts'; // RTB: order-flow coverage metadata in local latest.json

const archivePrefix = '/rtb-archive';
const asset = /^\/rtb-archive\/(btc\/(?:latest\.json|t\/(\d{1,4})\/(?:head|\d{13})\.bin))$/;
const orders = /^\/rtb-archive\/orderflow\/(btc\/(?:latest\.json|(?:cbars|crows|cwide|crowswide|cflow|cbig|cbigwide|cliq|m1)\/\d{13}\.bin))$/;

/** Match the raw target before URL normalization can hide a `..` in the archive prefix. */
export function isHeatmapArchiveRequest(req: IncomingMessage): boolean {
  const path = req.url?.split('?')[0];
  return path === archivePrefix || path?.startsWith(`${archivePrefix}/`) === true;
}

function notFound(res: ServerResponse): void {
  res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
  res.end('Not found');
}

/** Called after the server request guard. Only the published BTC assets can be read. */
export async function serveHeatmapArchive(req: IncomingMessage, res: ServerResponse, root: string, orderflow?: string): Promise<void> {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { allow: 'GET, HEAD', 'cache-control': 'no-store' }); res.end(); return;
  }
  const pathName = req.url?.split('?')[0] ?? '', chart = orders.exec(pathName), match = chart ?? asset.exec(pathName);
  const dir = chart ? orderflow : root;
  if (!dir || !match || (match[2] && !TILE_LEVELS.includes(Number(match[2])))) { notFound(res); return; }
  try {
    const base = await realpath(dir), pointerPath = join(base, ARCHIVE_POINTER);
    if (await realpath(pointerPath) !== pointerPath) { notFound(res); return; }
    const status = JSON.parse(await readFile(pointerPath, 'utf8')) as { generation?: unknown } | null;
    if (!status || typeof status.generation !== 'string' || !GENERATION.test(status.generation)) { notFound(res); return; }
    const path = join(base, SNAPSHOTS, status.generation, match[1]!);
    const actual = await realpath(path), inside = relative(base, actual);
    if (actual !== path || inside.startsWith('..') || isAbsolute(inside)) { notFound(res); return; }
    const file = await open(actual, 'r');
    try {
      const info = await file.stat();
      if (!info.isFile() || info.size > MAX_FILE_BYTES) { notFound(res); return; }
      const etag = `"${status.generation}-${match[1]!.replaceAll('/', '-')}"`;
      const headers = { 'content-type': match[1]!.endsWith('.bin') ? 'application/octet-stream' : 'application/json; charset=utf-8',
        'cache-control': 'no-cache', 'cross-origin-resource-policy': 'same-origin', etag };
      // The fixed URL can change when a historical import or retention updates it. Revalidate (304) rather than caching stale bytes.
      if (req.headers['if-none-match']?.split(',').some(tag => tag.trim() === etag)) {
        res.writeHead(304, headers); res.end(); return;
      }
      if (chart && match[1] === 'btc/latest.json') { // RTB: add selected days' provenance coverage to local order-flow manifest
        const manifest = JSON.parse(await readFile(actual, 'utf8')) as Record<string, unknown>;
        manifest.coverage = await readOrderflowManifestCoverage(dir, status.generation);
        const bytes = Buffer.from(`${JSON.stringify(manifest)}\n`);
        res.writeHead(200, { ...headers, 'content-length': bytes.byteLength });
        if (req.method === 'HEAD') res.end(); else res.end(bytes);
        return;
      }
      res.writeHead(200, { ...headers, 'content-length': info.size });
      if (req.method === 'HEAD') res.end();
      else await pipeline(file.createReadStream({ autoClose: false }), res);
    } finally { await file.close(); }
  } catch (error) {
    if (res.headersSent) { res.destroy(); return; }
    if (!missing(error) && !(error instanceof SyntaxError)) throw error;
    notFound(res);
  }
}