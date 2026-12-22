import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { build as viteBuild } from 'vite';
import { DEFAULT_LIQ_LEVELS_URL } from '../src/app/liq-url.ts';

interface AppBundle {
  LIQ_LEVELS_URL: string;
  readSettings: (saved: Record<string, unknown>) => { layer: string };
  initialState: () => { layer: string };
  importFile: (text: string) => { layouts: { settings: Partial<Record<string, unknown>> }[] } | { error: string };
}

async function buildApp(levelsUrl: string | undefined): Promise<AppBundle> {
  const root = process.cwd(), tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hlm-layer-'));
  const entry = path.join(tmpDir, 'entry.ts');
  const store = JSON.stringify(path.join(root, 'src', 'app', 'store.ts'));
  const layouts = JSON.stringify(path.join(root, 'src', 'app', 'layouts', 'layouts.ts'));
  const liqUrl = JSON.stringify(path.join(root, 'src', 'app', 'liq-url.ts'));
  fs.writeFileSync(entry, `export { readSettings, initialState } from ${store}; export { importFile } from ${layouts}; export { LIQ_LEVELS_URL } from ${liqUrl};\n`);
  const prev = process.env.VITE_LIQ_LEVELS_URL;
  if (levelsUrl === undefined) delete process.env.VITE_LIQ_LEVELS_URL; else process.env.VITE_LIQ_LEVELS_URL = levelsUrl;
  try {
    const result = await viteBuild({ configFile: false, root: tmpDir, envDir: tmpDir, logLevel: 'silent', build: { write: false, minify: false, lib: { entry, formats: ['es'] } } });
    const bundle = Array.isArray(result) ? result[0]! : result;
    assert.ok('output' in bundle);
    const chunk = bundle.output.find(o => o.type === 'chunk');
    assert.ok(chunk && chunk.type === 'chunk');
    const dataUrl = `data:text/javascript;base64,${Buffer.from(chunk.code, 'utf8').toString('base64')}`;
    return await import(dataUrl) as AppBundle;
  } finally {
    if (prev === undefined) delete process.env.VITE_LIQ_LEVELS_URL; else process.env.VITE_LIQ_LEVELS_URL = prev;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

const fileOf = (layer: string): string => JSON.stringify({ format: 'liquiditymapperfast-layouts', version: 1,
  layouts: [{ name: 'L', panes: { order: [], heights: {}, sideW: 300, flowW: 250 }, settings: { layer } }] });

const withSaved = <T,>(blob: Record<string, unknown>, run: () => T): T => {
  const real = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = { innerWidth: 1600, localStorage: { getItem: () => JSON.stringify(blob), setItem: () => {} } };
  try { return run(); } finally { if (real === undefined) delete (globalThis as { window?: unknown }).window; else (globalThis as { window?: unknown }).window = real; }
};

test('a saved page or imported layout falls back to the order book when the levels URL is disabled', async () => {
  const app = await buildApp('off');
  assert.equal(app.LIQ_LEVELS_URL, '');
  assert.equal(app.readSettings({ layer: 'liquidation' }).layer, 'liquidity');
  assert.equal(withSaved({ layer: 'liquidation' }, () => app.initialState()).layer, 'liquidity');
  const imported = app.importFile(fileOf('liquidation'));
  assert.ok('layouts' in imported);
  assert.equal(imported.layouts[0]!.settings.layer, 'liquidity');
  assert.equal(app.readSettings({ layer: 'liquidity' }).layer, 'liquidity');
});

test('the Liquidations layer stays selectable when the levels URL is configured', async () => {
  const app = await buildApp(undefined);
  assert.equal(app.LIQ_LEVELS_URL, DEFAULT_LIQ_LEVELS_URL);
  assert.equal(app.readSettings({ layer: 'liquidation' }).layer, 'liquidation');
  assert.equal(withSaved({ layer: 'liquidation' }, () => app.initialState()).layer, 'liquidation');
  const imported = app.importFile(fileOf('liquidation'));
  assert.ok('layouts' in imported);
  assert.equal(imported.layouts[0]!.settings.layer, 'liquidation');
});
