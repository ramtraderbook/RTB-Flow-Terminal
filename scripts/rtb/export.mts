import { lstat, readdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { datasetOf } from '../../src/rtb/export/schema.mts';

// The running recorder owns its SQLite stores. Reuse its loopback exporter rather than reopening the live databases.
async function call(port: number, args: Record<string, unknown>) {
  const res = await fetch(`http://127.0.0.1:${port}/mcp`, {
    method: 'POST', redirect: 'error', headers: { 'content-type': 'application/json', 'mcp-protocol-version': '2025-11-25' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'rtb_export_csv', arguments: args } }),
  });
  const reply = await res.json() as { error?: { message?: string }; result?: { isError?: boolean; content?: { text?: string }[] } };
  const text = reply.result?.content?.[0]?.text;
  if (!res.ok || reply.error || reply.result?.isError || typeof text !== 'string') throw new Error(reply.error?.message ?? text ?? `MCP HTTP ${res.status}`);
  process.stdout.write(text + '\n');
}

async function list(repo: string) {
  const data = join(resolve(repo), 'data'), root = join(data, 'exports');
  for (const dir of [data, root]) {
    const st = await lstat(dir).catch((error: NodeJS.ErrnoException) => { if (error.code !== 'ENOENT') throw error; });
    if (!st) { console.log('No CSV exports.'); return; }
    if (!st.isDirectory() || st.isSymbolicLink()) throw new Error('Invalid export directory');
  }
  let found = false;
  for (const entry of (await readdir(root, { withFileTypes: true })).sort((a, b) => b.name.localeCompare(a.name))) {
    if (!entry.isDirectory() || entry.isSymbolicLink() || !/^\d{8}-\d{6}_[a-z]+_\d{8}-\d{6}_\d{8}-\d{6}_[a-zA-Z0-9]+$/.test(entry.name)) continue;
    const folder = join(root, entry.name);
    const files = await readdir(folder, { withFileTypes: true });
    if (!files.some(f => f.name === 'manifest.json' && f.isFile())) continue;
    let size = 0;
    for (const f of files) if (f.isFile()) size += (await lstat(join(folder, f.name))).size;
    console.log(`${size}\t${folder}`); found = true;
  }
  if (!found) console.log('No CSV exports.');
}

async function main() {
  const [command, target, ...argv] = process.argv.slice(2);
  if (command === 'list' && target && !argv.length) return list(target);
  if (command !== 'export' || !datasetOf(target)) throw new Error('Usage: rtb export <dataset> -From <UTC> -To <UTC>; rtb exports');
  const { values } = parseArgs({ args: argv, options: { from: { type: 'string' }, to: { type: 'string' }, port: { type: 'string' },
    instrument: { type: 'string' }, gzip: { type: 'boolean' }, 'price-from': { type: 'string' }, 'price-to': { type: 'string' }, 'price-step': { type: 'string' } } });
  const port = Number(values.port);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid recorder port');
  if (!values.from || !values.to) throw new Error('Both -From and -To are required');
  const prices = Object.fromEntries((['price-from', 'price-to', 'price-step'] as const).flatMap(name => {
    const value = values[name];
    if (value === undefined) return [];
    const n = Number(value);
    if (!(n > 0) || !Number.isFinite(n)) throw new Error(`Invalid ${name}`);
    return [[name.replace('-', '_'), n]];
  }));
  await call(port, { dataset: target, from: values.from, to: values.to,
    ...(values.instrument === undefined ? {} : { instruments: values.instrument.split(',').map(s => s.trim()) }),
    ...(values.gzip ? { gzip: true } : {}), ...prices });
}

main().catch((error: unknown) => {
  console.error(`rtb CSV: ${error instanceof Error ? error.message : String(error)}. Export requires the running local recorder and MCP enabled.`);
  process.exitCode = 1;
});
