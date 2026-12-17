import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { createServer, request, type IncomingHttpHeaders } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test, { type TestContext } from 'node:test';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';
import { sendUiStaticResponse } from '../src/server/http.mts';

const MAIN = '/assets/main-B7a_ecD9.js';
const SCRIPT = Buffer.from('export const message = "hello, world";\n'.repeat(100));
const HTML = Buffer.from('<!doctype html><title>Fixture</title>');
const BINARY = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0xff]);
const IMMUTABLE = 'public, max-age=31536000, immutable';

async function fixture(t: TestContext) {
  const dir = mkdtempSync(path.join(tmpdir(), 'server-static-'));
  const builtRoot = path.join(dir, 'dist');
  const sourceRoot = path.join(dir, 'source');
  const mainFile = path.join(builtRoot, MAIN.slice(1));
  const server = createServer((req, res) => {
    const roots = { builtRoot, sourceRoot, headers: req.headers };
    sendUiStaticResponse(res, req.url ?? '/', roots);
  });
  t.after(async () => {
    if (server.listening) await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    rmSync(dir, { recursive: true, force: true });
  });
  mkdirSync(path.join(builtRoot, 'assets'), { recursive: true });
  mkdirSync(path.join(sourceRoot, 'assets'), { recursive: true });
  writeFileSync(mainFile, SCRIPT);
  writeFileSync(path.join(builtRoot, 'index.html'), HTML);
  for (const [file, body] of [
    ['assets/latest.json', '{}'], ['assets/logo-B7a_ecD9.png', BINARY], ['tile.bin', BINARY],
    ['manifest.webmanifest', '{}'], ['sw.js', SCRIPT], ['main-B7a_ecD9.js', SCRIPT],
  ] as const) writeFileSync(path.join(builtRoot, file), body);
  writeFileSync(path.join(sourceRoot, 'assets', 'fallback-B7a_ecD9.js'), SCRIPT);
  writeFileSync(path.join(dir, 'outside.txt'), 'outside both roots');
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  // Use raw HTTP: fetch automatically decompresses and URL parsing normalizes traversal.
  const get = (pathname: string, headers: IncomingHttpHeaders = {}) => new Promise<{
    status: number | undefined; headers: IncomingHttpHeaders; body: Buffer;
  }>((resolve, reject) => {
    request({ host: '127.0.0.1', port: address.port, path: pathname, headers }, res => {
      const chunks: Buffer[] = [];
      res.on('data', (chunk: Buffer) => chunks.push(chunk));
      res.on('error', reject);
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    }).on('error', reject).end();
  });
  return { get, mainFile };
}

test('hashed assets are immutable and negotiate Brotli, gzip or identity', async t => {
  const { get } = await fixture(t);
  for (const [accept, encoding] of [
    ['br, gzip', 'br'], ['gzip', 'gzip'], ['BR;q=0, GZIP', 'gzip'], ['br;q=0.2, gzip;q=0.9', 'gzip'],
    ['*', 'br'], ['br;q=0, *', 'gzip'], ['br;q=0, gzip;q=0', undefined], [undefined, undefined],
  ] as const) {
    const result = await get(MAIN, accept === undefined ? {} : { 'accept-encoding': accept });
    assert.equal(result.status, 200);
    assert.equal(result.headers['cache-control'], IMMUTABLE);
    assert.equal(result.headers['content-type'], 'text/javascript; charset=utf-8');
    assert.equal(result.headers['content-encoding'], encoding, accept);
    assert.equal(result.headers.vary, 'Accept-Encoding');
    assert.deepEqual(encoding === 'br' ? brotliDecompressSync(result.body) : encoding === 'gzip' ? gunzipSync(result.body) : result.body, SCRIPT);
  }
  const refused = await get(MAIN, { 'accept-encoding': 'br;q=0, gzip;q=0, identity;q=0' });
  assert.equal(refused.status, 406);
  assert.equal(refused.headers['cache-control'], 'no-store');
  assert.equal(refused.headers.vary, 'Accept-Encoding');
  assert.equal(refused.body.length, 0);
});

test('index, update files and source fallback stay no-store even when compressed', async t => {
  const { get } = await fixture(t);
  for (const [file, body] of [
    ['/', HTML], ['/index.html', HTML], ['/manifest.webmanifest', Buffer.from('{}')], ['/assets/latest.json', Buffer.from('{}')],
    ['/sw.js', SCRIPT], ['/main-B7a_ecD9.js', SCRIPT], ['/assets/fallback-B7a_ecD9.js', SCRIPT],
  ] as const) {
    const result = await get(file, { 'accept-encoding': 'gzip' });
    assert.equal(result.status, 200);
    assert.equal(result.headers['cache-control'], 'no-store', file);
    assert.equal(result.headers['content-encoding'], 'gzip');
    assert.equal(result.headers.vary, 'Accept-Encoding');
    assert.deepEqual(gunzipSync(result.body), body);
  }
});

test('PNG and binary tiles keep their bytes without compression', async t => {
  const { get } = await fixture(t);
  for (const [file, cache, type] of [
    ['/assets/logo-B7a_ecD9.png', IMMUTABLE, 'image/png'], ['/tile.bin', 'no-store', 'application/octet-stream'],
  ] as const) {
    const result = await get(file, { 'accept-encoding': 'br, gzip' });
    assert.equal(result.status, 200);
    assert.equal(result.headers['cache-control'], cache);
    assert.equal(result.headers['content-type'], type);
    assert.equal(result.headers['content-encoding'], undefined);
    assert.equal(result.headers.vary, undefined);
    assert.deepEqual(result.body, BINARY);
  }
});

test('validators are representation-specific and a changed file invalidates compressed bytes', async t => {
  const { get, mainFile } = await fixture(t);
  const br = { 'accept-encoding': 'br' };
  const first = await get(MAIN, br);
  const etag = first.headers.etag;
  assert.ok(etag);
  assert.ok(first.headers['last-modified']);
  const unchanged = await get(MAIN, { ...br, 'if-none-match': `"unrelated", ${etag.replace(/^W\//, '')}` });
  assert.equal(unchanged.status, 304);
  assert.equal(unchanged.headers.etag, etag);
  assert.equal(unchanged.headers['cache-control'], IMMUTABLE);
  assert.equal(unchanged.headers.vary, 'Accept-Encoding');
  assert.equal(unchanged.body.length, 0);

  const identity = await get(MAIN, { 'if-none-match': etag });
  assert.equal(identity.status, 200);
  assert.notEqual(identity.headers.etag, etag);
  assert.deepEqual(identity.body, SCRIPT);
  const replacement = Buffer.from('export const message = "hello, again";\n'.repeat(100));
  assert.equal(replacement.length, SCRIPT.length);
  writeFileSync(mainFile, replacement);
  const later = new Date(Date.now() + 2000);
  utimesSync(mainFile, later, later);
  const edited = await get(MAIN, { ...br, 'if-none-match': etag });
  assert.equal(edited.status, 200);
  assert.notEqual(edited.headers.etag, etag);
  assert.deepEqual(brotliDecompressSync(edited.body), replacement);
});

test('traversal remains refused', async t => {
  const { get } = await fixture(t);
  const result = await get('/assets/../../outside.txt', { 'accept-encoding': 'br' });
  assert.equal(result.status, 404);
  assert.equal(result.headers['content-encoding'], undefined);
  assert.equal(result.body.toString(), '{"error":"not found"}');
});
