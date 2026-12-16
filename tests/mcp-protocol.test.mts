import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { createLocalServer } from '../src/server/http.mts';
import { installV2, type V2Handle } from '../src/server/v2/api.mts';
import { HistoryStore } from '../src/server/history.mts';
import { QuotaLedger } from '../src/core/quota.mts';
import { MCP_BODY_BYTES, MCP_CALLS_PER_MINUTE, MCP_QUEUE, loopbackAddress, loopbackHost, mcpServer, refusalLog, type McpTool } from '../src/server/v2/mcp.mts';

type App = ReturnType<typeof createLocalServer>;

/** A local server with the v2 data plane (and so the door for AI apps) on an ephemeral port. */
async function withServer(run: (ctx: { app: App; v2: V2Handle; port: number }) => Promise<void>, mcp = true): Promise<void> {
  const app = createLocalServer({ history: new HistoryStore({ filePath: ':memory:' }), quota: new QuotaLedger({ filePath: ':memory:' }), persistFixture: false });
  const v2 = installV2(app, { dataDir: '', persist: false, liveMs: 20, heartbeatMs: 500, mcp });
  await new Promise<void>(resolve => app.server.listen(0, '127.0.0.1', resolve));
  try { await run({ app, v2, port: (app.server.address() as AddressInfo).port }); } finally {
    v2.close(); app.server.closeAllConnections(); await new Promise<void>(resolve => app.server.close(() => resolve())); await app.close();
  }
}

interface Reply { status: number; headers: http.IncomingHttpHeaders; text: string; body: any }
/** A request with every header under the test's control (fetch will not send a Host or Origin of our choosing). */
function send(port: number, { method = 'POST', path = '/mcp', headers = {}, body }: { method?: string; path?: string; headers?: Record<string, string>; body?: unknown }): Promise<Reply> {
  const payload = body === undefined ? '' : typeof body === 'string' ? body : JSON.stringify(body);
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path, headers: { 'content-type': 'application/json', ...(payload ? { 'content-length': String(Buffer.byteLength(payload)) } : {}), ...headers } }, res => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { text += chunk; });
      res.on('end', () => { let parsed: unknown = null; try { parsed = text ? JSON.parse(text) : null; } catch { /* not JSON */ } resolve({ status: res.statusCode ?? 0, headers: res.headers, text, body: parsed }); });
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

// What the two apps probed on this PC sent (2026-12-04): the newer revision first asks server/discover with its version in `_meta`; the
// older one begins with initialize and carries `_meta` of its own (a progress token, its turn's metadata) without the version key.
const MODERN = '2026-07-28';
const modernMeta = { 'io.modelcontextprotocol/protocolVersion': MODERN, 'io.modelcontextprotocol/clientInfo': { name: 'claude-code', title: 'Claude Code', version: '2.1.295' },
  'io.modelcontextprotocol/clientCapabilities': { roots: { listChanged: true }, elicitation: { form: {}, url: {} } } };
const modernHeaders = (method: string, name?: string): Record<string, string> => ({ accept: 'application/json, text/event-stream', 'mcp-method': method, 'mcp-protocol-version': MODERN, ...(name ? { 'mcp-name': name } : {}) });
const legacyHeaders = { accept: 'text/event-stream, application/json', 'mcp-protocol-version': '2025-06-18', 'user-agent': 'codex-mcp-client/0.171.0' };

test('the newer revision: discover, the list of tools and a call, each request on its own', async () => {
  await withServer(async ({ port }) => {
    const discover = await send(port, { headers: modernHeaders('server/discover'), body: { jsonrpc: '2.0', id: 'server-discover-probe-1', method: 'server/discover', params: { _meta: modernMeta } } });
    assert.equal(discover.status, 200);
    assert.equal(discover.body.id, 'server-discover-probe-1');
    assert.equal(discover.body.result.resultType, 'complete');
    assert.ok(discover.body.result.supportedVersions.includes(MODERN));
    assert.equal(discover.body.result._meta['io.modelcontextprotocol/serverInfo'].name, 'liquiditymapper');
    assert.match(discover.body.result.instructions, /Nothing here changes the page or the recording/);
    assert.equal(discover.headers['mcp-session-id'], undefined, 'no sessions in the stateless revision');

    const list = await send(port, { headers: modernHeaders('tools/list'), body: { method: 'tools/list', jsonrpc: '2.0', id: 0, params: { _meta: modernMeta } } });
    assert.equal(list.status, 200);
    assert.equal(list.body.result.resultType, 'complete');
    assert.ok(list.body.result.ttlMs > 0);
    assert.deepEqual(list.body.result.tools.map((t: { name: string }) => t.name), ['get_coverage', 'get_market_snapshot', 'get_series', 'find_events', 'get_levels', 'get_levels_history', 'get_trader_positions', 'get_volume_by_price', 'download_data', 'get_download', 'cancel_download', 'rtb_volume_profile', 'rtb_book_walls', 'rtb_session_summary', 'rtb_export_csv']);
    for (const tool of list.body.result.tools) {
      assert.equal(tool.annotations.readOnlyHint, !['download_data', 'cancel_download', 'rtb_export_csv'].includes(tool.name));
      if (tool.name === 'rtb_export_csv') {
        assert.equal(tool.annotations.openWorldHint, false);
        assert.equal(tool.annotations.destructiveHint, false);
        assert.equal(tool.annotations.idempotentHint, false);
      }
      assert.equal(tool.inputSchema.type, 'object');
    }

    // A first call with no discover before it: nothing is kept between requests, so none is needed.
    const call = await send(port, { headers: modernHeaders('tools/call', 'get_coverage'), body: { jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'get_coverage', arguments: {}, _meta: modernMeta } } });
    assert.equal(call.status, 200);
    assert.equal(call.body.result.resultType, 'complete');
    assert.equal(call.body.result.isError, false);
    const answer = JSON.parse(call.body.result.content[0].text);
    assert.equal(answer.coin, 'BTC');
    assert.ok(Array.isArray(answer.markets));
    assert.match(call.headers['content-type'] ?? '', /^application\/json/);
  });
});

test('the older revisions: initialize, the notification, the list and a call as Codex sends them', async () => {
  await withServer(async ({ port }) => {
    const init = await send(port, { headers: { accept: legacyHeaders.accept }, body: { jsonrpc: '2.0', id: 0, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: { elicitation: { form: {}, url: {} } }, clientInfo: { name: 'codex-mcp-client', title: 'Codex', version: '0.171.0' } } } });
    assert.equal(init.status, 200);
    assert.equal(init.body.result.protocolVersion, '2025-06-18');
    assert.deepEqual(init.body.result.capabilities, { tools: {} });
    assert.equal(init.body.result.serverInfo.name, 'liquiditymapper');
    assert.equal(init.headers['mcp-session-id'], undefined, 'no session id: Codex needs none');

    const notified = await send(port, { headers: legacyHeaders, body: { jsonrpc: '2.0', method: 'notifications/initialized' } });
    assert.equal(notified.status, 202);
    assert.equal(notified.text, '');

    const list = await send(port, { headers: legacyHeaders, body: { jsonrpc: '2.0', id: 1, method: 'tools/list', params: { _meta: { progressToken: 0 } } } });
    assert.equal(list.status, 200);
    assert.equal(list.body.result.resultType, undefined, 'the older revisions have no resultType');
    assert.equal(list.body.result.tools.length, 15);

    const call = await send(port, { headers: legacyHeaders, body: { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { _meta: { callId: 'exec-1', 'x-codex-turn-metadata': { model: 'x' } }, name: 'get_market_snapshot', arguments: {} } } });
    assert.equal(call.status, 200);
    assert.equal(call.body.result.isError, false);
    assert.equal(JSON.parse(call.body.result.content[0].text).coin, 'BTC');

    const ping = await send(port, { headers: legacyHeaders, body: { jsonrpc: '2.0', id: 3, method: 'ping' } });
    assert.deepEqual(ping.body.result, {});

    // A version the server does not speak is answered with the newest older one; the client decides.
    const old = await send(port, { body: { jsonrpc: '2.0', id: 4, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {} } } });
    assert.equal(old.body.result.protocolVersion, '2025-11-25');
  });
});

test('errors keep to each revision: header mismatch, unsupported version, unknown method, unknown tool, bad arguments', async () => {
  await withServer(async ({ port }) => {
    const mismatch = await send(port, { headers: { ...modernHeaders('tools/list'), 'mcp-protocol-version': '2025-06-18' }, body: { jsonrpc: '2.0', id: 1, method: 'tools/list', params: { _meta: modernMeta } } });
    assert.equal(mismatch.status, 400);
    assert.equal(mismatch.body.error.code, -32020);
    const wrongMethod = await send(port, { headers: modernHeaders('tools/call'), body: { jsonrpc: '2.0', id: 1, method: 'tools/list', params: { _meta: modernMeta } } });
    assert.equal(wrongMethod.body.error.code, -32020);
    const wrongName = await send(port, { headers: modernHeaders('tools/call', 'find_events'), body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'get_coverage', arguments: {}, _meta: modernMeta } } });
    assert.equal(wrongName.body.error.code, -32020);

    const future = await send(port, { body: { jsonrpc: '2.0', id: 2, method: 'tools/list', params: { _meta: { ...modernMeta, 'io.modelcontextprotocol/protocolVersion': '2099-01-01' } } } });
    assert.equal(future.status, 400);
    assert.equal(future.body.error.code, -32022);
    assert.deepEqual(future.body.error.data, { supported: [MODERN], requested: '2099-01-01' });

    const modernUnknown = await send(port, { headers: modernHeaders('resources/list'), body: { jsonrpc: '2.0', id: 3, method: 'resources/list', params: { _meta: modernMeta } } });
    assert.equal(modernUnknown.status, 404);
    assert.equal(modernUnknown.body.error.code, -32601);
    const legacyUnknown = await send(port, { headers: legacyHeaders, body: { jsonrpc: '2.0', id: 3, method: 'resources/list' } });
    assert.equal(legacyUnknown.status, 200);
    assert.equal(legacyUnknown.body.error.code, -32601);

    const noTool = await send(port, { headers: modernHeaders('tools/call', 'drop_tables'), body: { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'drop_tables', arguments: {}, _meta: modernMeta } } });
    assert.equal(noTool.status, 400);
    assert.equal(noTool.body.error.code, -32602);
    const legacyNoTool = await send(port, { headers: legacyHeaders, body: { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'drop_tables', arguments: {} } } });
    assert.equal(legacyNoTool.body.error.code, -32602);

    // An argument the tool cannot take is the tool's answer, so the AI can correct itself.
    const bad = await send(port, { headers: legacyHeaders, body: { jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'get_series', arguments: { metric: 'everything' } } } });
    assert.equal(bad.status, 200);
    assert.equal(bad.body.result.isError, true);
    assert.match(bad.body.result.content[0].text, /metric must be one of/);

    const oldHeader = await send(port, { headers: { 'mcp-protocol-version': '1999-01-01' }, body: { jsonrpc: '2.0', id: 6, method: 'tools/list' } });
    assert.equal(oldHeader.status, 400);
  });
});

test('who may ask: this computer only, JSON only, one message at a time, a small body', async () => {
  await withServer(async ({ port }) => {
    const list = { jsonrpc: '2.0', id: 1, method: 'tools/list' };
    const get = await send(port, { method: 'GET' });
    assert.equal(get.status, 405);
    assert.equal(get.headers.allow, 'POST');
    assert.equal((await send(port, { method: 'DELETE' })).status, 405);
    assert.equal((await send(port, { headers: { host: `192.168.1.20:${port}` }, body: list })).status, 403, 'a LAN name');
    assert.equal((await send(port, { headers: { host: `example.com:${port}` }, body: list })).status, 403);
    assert.equal((await send(port, { headers: { 'x-forwarded-for': '10.0.0.5' }, body: list })).status, 403, 'through a proxy');
    assert.equal((await send(port, { headers: { forwarded: 'for=10.0.0.5' }, body: list })).status, 403);
    assert.equal((await send(port, { headers: { origin: 'https://evil.example' }, body: list })).status, 403, 'another site');
    assert.equal((await send(port, { headers: { origin: 'null' }, body: list })).status, 403);
    assert.equal((await send(port, { headers: { 'sec-fetch-site': 'cross-site' }, body: list })).status, 403);
    assert.equal((await send(port, { headers: { 'sec-fetch-site': 'same-site' }, body: list })).status, 403);
    assert.equal((await send(port, { headers: { origin: `http://127.0.0.1:${port}`, 'sec-fetch-site': 'same-origin' }, body: list })).status, 200, 'the page itself');
    assert.equal((await send(port, { headers: { host: `localhost:${port}` }, body: list })).status, 200);
    assert.equal((await send(port, { headers: { 'content-type': 'text/plain' }, body: list })).status, 415);

    const batch = await send(port, { body: [list, list] });
    assert.equal(batch.status, 400);
    assert.equal(batch.body.error.code, -32600);
    const broken = await send(port, { body: '{"jsonrpc":"2.0",' });
    assert.equal(broken.status, 400);
    assert.equal(broken.body.error.code, -32700);
    const big = await send(port, { body: { ...list, params: { padding: 'x'.repeat(MCP_BODY_BYTES) } } });
    assert.equal(big.status, 413);
    const nullId = await send(port, { body: { jsonrpc: '2.0', id: null, method: 'tools/list' } });
    assert.equal(nullId.status, 400);
  });
});

test('the health answer says whether the door is open; switched off it is not served', async () => {
  await withServer(async ({ port }) => {
    const health = await send(port, { method: 'GET', path: '/api/health' });
    assert.equal(health.body.service, 'liquidity-mapper-fast-local');
    assert.equal(health.body.mcp, '/mcp');
    assert.equal(health.body.port, port, 'the port the recorder listens on, which the page names in its address');
  });
  await withServer(async ({ v2, port }) => {
    assert.equal(v2.mcpPath, null);
    assert.equal((await send(port, { method: 'GET', path: '/api/health' })).body.mcp, null);
    assert.notEqual((await send(port, { body: { jsonrpc: '2.0', id: 1, method: 'tools/list' } })).status, 200);
  }, false);
});

test('loopback addresses and hosts', () => {
  for (const ok of ['127.0.0.1', '::1', '::ffff:127.0.0.1', '127.0.0.2']) assert.ok(loopbackAddress(ok), ok);
  for (const no of ['192.168.1.4', '::ffff:10.0.0.1', '', undefined, '10.127.0.1']) assert.ok(!loopbackAddress(no), String(no));
  for (const ok of ['127.0.0.1:8787', 'localhost:8787', 'LOCALHOST', '[::1]:8787', 'app.localhost:5173']) assert.ok(loopbackHost(ok), ok);
  for (const no of ['192.168.1.4:8787', 'example.com', '127.0.0.1.nip.io', '', undefined, '0.0.0.0:8787']) assert.ok(!loopbackHost(no), String(no));
});

/** A bare door with tools of the test's own, on an ephemeral port. */
async function withDoor(tools: McpTool[], run: (port: number) => Promise<void>, now: () => number = Date.now): Promise<void> {
  const route = mcpServer({ info: { name: 't', title: 'T', version: '0' }, instructions: 'test', tools, log: () => undefined, now });
  const server = http.createServer(route);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  try { await run((server.address() as AddressInfo).port); } finally { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); }
}
const callTool = (port: number, name: string, id: number) => send(port, { body: { jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: {} } } });

test('calls run one at a time, a few wait, the next is told the recorder is busy', async () => {
  let open!: () => void;
  const gate = new Promise<void>(resolve => { open = resolve; });
  let running = 0, most = 0;
  const slow: McpTool = { name: 'slow', title: 'Slow', description: '', inputSchema: { type: 'object' }, run: async () => { running++; most = Math.max(most, running); await gate; running--; return { text: '{"ok":true}' }; } };
  await withDoor([slow], async port => {
    const first = callTool(port, 'slow', 0);
    await new Promise(resolve => setTimeout(resolve, 30));
    const queued = Array.from({ length: MCP_QUEUE }, (_, i) => callTool(port, 'slow', i + 1));
    await new Promise(resolve => setTimeout(resolve, 30));
    const refused = await callTool(port, 'slow', 99);
    assert.equal(refused.body.result.isError, true);
    assert.equal(JSON.parse(refused.body.result.content[0].text).status, 'busy');
    open();
    for (const reply of await Promise.all([first, ...queued])) assert.equal(reply.body.result.isError, false);
    assert.equal(most, 1, 'never two at once');
  });
});

test(`at most ${MCP_CALLS_PER_MINUTE} calls a minute; the window moves on`, async () => {
  let clock = 1_000_000;
  const quick: McpTool = { name: 'quick', title: 'Quick', description: '', inputSchema: { type: 'object' }, run: () => ({ text: '1' }) };
  await withDoor([quick], async port => {
    for (let i = 0; i < MCP_CALLS_PER_MINUTE; i++) assert.equal((await callTool(port, 'quick', i)).body.result.isError, false);
    const limited = await callTool(port, 'quick', 1_000);
    assert.equal(limited.body.result.isError, true);
    assert.equal(JSON.parse(limited.body.result.content[0].text).status, 'rate_limited');
    clock += 60_001;
    assert.equal((await callTool(port, 'quick', 1_001)).body.result.isError, false);
  }, () => clock);
});

test('a tool that throws is an error answer, and the door goes on', async () => {
  const broken: McpTool = { name: 'broken', title: 'Broken', description: '', inputSchema: { type: 'object' }, run: () => { throw new Error('boom'); } };
  await withDoor([broken], async port => {
    const reply = await callTool(port, 'broken', 1);
    assert.equal(reply.status, 200);
    assert.equal(reply.body.result.isError, true);
    assert.doesNotMatch(reply.body.result.content[0].text, /boom/, 'no internals in the answer');
    assert.equal((await callTool(port, 'broken', 2)).status, 200);
  });
});

test(`a refusal is said in the recorder's window once a minute for each reason; a GET is the protocol's answer and is not`, async () => {
  let clock = 0;
  const lines: string[] = [];
  const say = refusalLog(line => lines.push(line), () => clock);
  say('cross-site request'); say('cross-site request'); say('the Host must be 127.0.0.1 or localhost');
  assert.deepEqual(lines, ['mcp: refused a request: cross-site request (said at most once a minute)', 'mcp: refused a request: the Host must be 127.0.0.1 or localhost (said at most once a minute)']);
  clock = 59_999; say('cross-site request'); assert.equal(lines.length, 2);
  clock = 60_000; say('cross-site request'); assert.equal(lines.length, 3);

  // The door's own refusals: a program elsewhere is reported, a GET (an older client asking for a stream it can do without) is not.
  const said: string[] = [];
  const route = mcpServer({ info: { name: 'x', title: 'x', version: '1' }, instructions: '', tools: [], log: line => said.push(line), now: () => 0 });
  const res = { writeHead: () => res, end: () => res } as unknown as http.ServerResponse;
  route({ method: 'GET', headers: { host: '127.0.0.1:8787' }, socket: { remoteAddress: '127.0.0.1' } } as unknown as http.IncomingMessage, res);
  route({ method: 'POST', headers: { host: '127.0.0.1:8787', 'content-type': 'application/json' }, socket: { remoteAddress: '192.168.1.4' } } as unknown as http.IncomingMessage, res);
  assert.deepEqual(said, ['mcp: refused a request: only a program on this computer may connect (said at most once a minute)']);

  // The server's own guard, before the door: a page on another site is refused there, and the window still says why.
  const original = console.log, logged: string[] = [];
  console.log = (...parts: unknown[]) => { logged.push(parts.join(' ')); };
  try {
    await withServer(async ({ port }) => {
      const refused = await send(port, { headers: { origin: 'https://other.example' }, body: { jsonrpc: '2.0', id: 1, method: 'ping' } });
      assert.equal(refused.status, 403);
      await send(port, { method: 'GET', path: '/api/health', headers: { origin: 'https://other.example' } });
    });
  } finally { console.log = original; }
  assert.deepEqual(logged.filter(line => line.startsWith('mcp: refused')), ['mcp: refused a request: cross-origin request (said at most once a minute)'], 'said for the door only');
});
