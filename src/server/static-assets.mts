import fs, { type Stats } from 'node:fs';
import type { IncomingHttpHeaders } from 'node:http';
import path from 'node:path';
import { promisify } from 'node:util';
import { brotliCompress, constants, gzip } from 'node:zlib';

const CONTENT_TYPES: ReadonlyMap<string, string> = new Map([
  ['.html', 'text/html; charset=utf-8'], ['.js', 'text/javascript; charset=utf-8'], ['.mjs', 'text/javascript; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'], ['.json', 'application/json; charset=utf-8'], ['.webmanifest', 'application/manifest+json; charset=utf-8'],
  ['.svg', 'image/svg+xml'], ['.wasm', 'application/wasm'], ['.txt', 'text/plain; charset=utf-8'], ['.md', 'text/markdown; charset=utf-8'],
  ['.png', 'image/png'],
]);
const COMPRESSIBLE = new Set(['.html', '.js', '.mjs', '.css', '.json', '.webmanifest', '.svg', '.wasm', '.txt', '.md']);
const IMMUTABLE = 'public, max-age=31536000, immutable';
const CACHE_BYTES = 64 * 1024 * 1024;
const CACHE_ENTRIES = 256;
const MAX_INPUT_BYTES = 8 * 1024 * 1024;
const MAX_FLIGHTS = 4;
const compress = { br: promisify(brotliCompress), gzip: promisify(gzip) };
const BROTLI_OPTIONS = { params: { [constants.BROTLI_PARAM_QUALITY]: 4 } };
type Encoding = 'br' | 'gzip';
type StaticResponse = NodeJS.WritableStream & { writeHead(status: number, headers: Record<string, string>): unknown };

// Mirror src/app/public/_headers' /assets/* rule, but only for Vite's hashed output.
// A source fallback or an unhashed file copied by Vite must still be read afresh; a symlink
// pointing outside the built root is never treated as an immutable asset either.
const IMMUTABLE_BUILT_ASSET = /^assets\/[\w.-]+-([A-Za-z0-9_-]{8})\.(?:js|css|wasm|png)$/;
export function staticAssetCacheControl(file: string, builtRoot: string | null) {
  if (builtRoot === null) return 'no-store';
  let canonicalRoot: string, canonicalFile: string;
  try {
    canonicalRoot = fs.realpathSync(builtRoot);
    canonicalFile = fs.realpathSync(file);
  } catch { return 'no-store'; }
  const rel = path.relative(canonicalRoot, canonicalFile).replace(/\\/g, '/');
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return 'no-store';
  const m = IMMUTABLE_BUILT_ASSET.exec(rel);
  return m && /[A-Z0-9_]/.test(m[1]!) ? IMMUTABLE : 'no-store';
}

function preferredEncoding(value: string | undefined, canCompress: boolean) {
  const qualities = new Map<string, number>();
  for (const item of value?.split(',') ?? []) {
    const [coding, parameter] = item.trim().toLowerCase().split(';');
    const q = parameter === undefined ? 1 : Number(/^\s*q\s*=\s*(0(?:\.\d{0,3})?|1(?:\.0{0,3})?)\s*$/.exec(parameter)?.[1] ?? 0);
    qualities.set(coding.trim(), q);
  }
  const wildcard = qualities.get('*');
  const identity = qualities.get('identity');
  const canSendIdentity = identity !== undefined ? identity > 0 : wildcard !== 0;
  const br = canCompress ? qualities.get('br') ?? wildcard ?? 0 : 0;
  const zip = canCompress ? qualities.get('gzip') ?? wildcard ?? 0 : 0;
  const encoding = Math.max(br, zip) > 0 && Math.max(br, zip) >= (identity ?? 0) ? (br >= zip ? 'br' : 'gzip') : null;
  return { encoding, canSendIdentity } as const;
}

// Bound both retained variants and work in flight. One cold request compresses
// an asset for all concurrent callers; unrelated requests can stream identity
// rather than queue up behind a burst of cold assets.
const variants = new Map<string, Buffer>();
const flights = new Map<string, Promise<Buffer | null>>();
let variantBytes = 0;
function compressed(file: string, version: string, encoding: Encoding) {
  const key = `${file}\0${version}\0${encoding}`;
  const hit = variants.get(key);
  if (hit) {
    variants.delete(key);
    variants.set(key, hit);
    return Promise.resolve(hit);
  }
  const existing = flights.get(key);
  if (existing) return existing;
  if (flights.size >= MAX_FLIGHTS) return null;
  const incoming = fs.promises.readFile(file)
    .then(bytes => encoding === 'br' ? compress.br(bytes, BROTLI_OPTIONS) : compress.gzip(bytes))
    .then(async bytes => {
      if (fileVersion(await fs.promises.stat(file)) !== version) return null;
      for (const [oldKey, old] of variants) {
        if (variants.size < CACHE_ENTRIES && variantBytes + bytes.buffer.byteLength <= CACHE_BYTES) break;
        variants.delete(oldKey);
        variantBytes -= old.buffer.byteLength;
      }
      variants.set(key, bytes);
      variantBytes += bytes.buffer.byteLength;
      return bytes;
    })
    .catch(() => null)
    .finally(() => { flights.delete(key); });
  flights.set(key, incoming);
  return incoming;
}

function fileVersion(stat: Stats) {
  return `${stat.size}-${stat.mtimeMs}-${stat.ctimeMs}`;
}

export function sendStaticAsset(res: StaticResponse, file: string, stat: Stats, builtRoot: string | null, request: IncomingHttpHeaders) {
  const ext = path.extname(file).toLowerCase();
  const canCompress = COMPRESSIBLE.has(ext) && stat.size <= MAX_INPUT_BYTES;
  const accept = request['accept-encoding'];
  const { encoding, canSendIdentity } = preferredEncoding(Array.isArray(accept) ? accept.join(',') : accept, canCompress);
  const version = fileVersion(stat);
  const headers: Record<string, string> = {
    'content-type': CONTENT_TYPES.get(ext) ?? 'application/octet-stream',
    'cache-control': staticAssetCacheControl(file, builtRoot),
    'last-modified': stat.mtime.toUTCString(),
  };
  if (canCompress) headers.vary = 'Accept-Encoding';
  const etagOf = (coding: Encoding | null) => `W/"${version}-${coding ?? 'identity'}"`;
  const unchanged = (coding: Encoding | null) => {
    const etag = etagOf(coding);
    const matches = request['if-none-match']?.split(',').some(tag => {
      const token = tag.trim();
      return token === '*' || token.replace(/^W\//, '') === etag.slice(2);
    });
    if (!matches) return false;
    res.writeHead(304, { ...headers, etag });
    res.end();
    return true;
  };
  const sendIdentity = (unavailable: boolean) => {
    if (!canSendIdentity) {
      res.writeHead(unavailable ? 503 : 406, { 'cache-control': 'no-store', ...(canCompress ? { vary: 'Accept-Encoding' } : {}) });
      res.end();
    } else if (!unchanged(null)) {
      res.writeHead(200, { ...headers, etag: etagOf(null) });
      fs.createReadStream(file).on('error', () => res.end()).pipe(res);
    }
  };
  if (encoding === null) return sendIdentity(false);
  if (unchanged(encoding)) return;
  const pending = compressed(file, version, encoding);
  if (!pending) return sendIdentity(true);
  void pending.then(bytes => {
    if (!bytes) return sendIdentity(true);
    res.writeHead(200, { ...headers, etag: etagOf(encoding), 'content-encoding': encoding, 'content-length': String(bytes.length) });
    res.end(bytes);
  });
}
