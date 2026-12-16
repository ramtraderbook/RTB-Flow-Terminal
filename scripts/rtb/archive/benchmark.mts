import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeTile, TILE_LEVELS, type TileColumn } from '../../../src/app/archive/tiles.ts';
import { buildTiles, DAY_MS, PACK_SPAN } from '../../../src/rtb/archive/build-tiles.mts';
import { FLOW_SAMPLE_SECONDS, openFlowDepth, openTerminalBackup, type SqliteDepthSource } from '../../../src/rtb/archive/depth-sources.mts';
import { COLUMN_MS, type Column } from '../../../src/shared/recorder.ts';

const PREFERRED = Date.UTC(2026, 11, 15), DECODER_BOUND = 0.005;
const THIS_FILE = fileURLToPath(import.meta.url);
type Kind = 'terminal' | 'flow';
interface Expected { t: number; n: number; step: number; bins: Int32Array; bid: Float32Array; ask: Float32Array }

/** A direct weighted sum from the raw minutes, independent of the recorder's merge and the tile writer. */
function direct(window: Column, rows: readonly { column: Column }[], step: number): Expected {
  const indexes = new Map(Array.from(window.bins, (bin, i) => [bin, i] as const));
  const bid = new Float64Array(indexes.size), ask = new Float64Array(indexes.size);
  let n = 0;
  for (const { column: c } of rows) {
    n += c.n;
    for (let i = 0; i < c.bins.length; i++) {
      const at = indexes.get(c.bins[i]!);
      if (at !== undefined) { bid[at]! += c.bid[i]! * c.n; ask[at]! += c.ask[i]! * c.n; }
    }
  }
  return { t: window.t, n, step, bins: window.bins, bid: Float32Array.from(bid, v => v / n), ask: Float32Array.from(ask, v => v / n) };
}

function dayOf(db: SqliteDepthSource, kind: Kind, books: string[], cutoff: number) {
  const expected = kind === 'terminal' ? books.length * DAY_MS / COLUMN_MS : DAY_MS / (1000 * FLOW_SAMPLE_SECONDS);
  const preferred = PREFERRED + DAY_MS <= cutoff ? db.observedSlots(PREFERRED, PREFERRED + DAY_MS, books) : 0;
  if (preferred === expected && expected > 0) return { from: PREFERRED, slots: preferred, expected };
  let from = PREFERRED, slots = preferred;
  // The Terminal keeps one week; Flow Data's rolling SQLite store keeps fourteen days.
  for (let d = cutoff - DAY_MS; d >= cutoff - (kind === 'terminal' ? 8 : 15) * DAY_MS; d -= DAY_MS) {
    if (d === PREFERRED) continue;
    const n = db.observedSlots(d, d + DAY_MS, books);
    if (n > slots || (n === slots && d > from)) { from = d; slots = n; }
  }
  if (!slots) throw new Error(`No completed ${kind} day with observations`);
  return { from, slots, expected };
}

function runOne(kind: Kind, dbPath: string, outDir: string, cutoff: number, snapshot: string) {
  const db = kind === 'terminal' ? openTerminalBackup(dbPath) : openFlowDepth(dbPath);
  try {
    const books = db.books(), { from, slots, expected } = dayOf(db, kind, books, cutoff);
    const samples = new Map<string, Map<string, Expected>>();
    const began = performance.now();
    const build = buildTiles({ columns: db, books, from, to: from + DAY_MS, outDir,
      sample(path, book, window, rows, step) {
        let file = samples.get(path);
        if (!file) { file = new Map(); samples.set(path, file); }
        file.set(book, direct(window, rows, step));
      },
    });
    const wallMs = performance.now() - began;
    const checkStart = performance.now();
    const levels = TILE_LEVELS.map(level => ({ level, bytes: 0, files: 0 }));
    let windows = 0, maxAbs = 0, maxRel = 0, maxUnderDollar = 0, underDollar = 0;
    for (const pack of build.packs) {
      const bytes = Uint8Array.from(readFileSync(pack.path));
      assert.equal(bytes.length, pack.bytes);
      const tile = decodeTile(bytes.buffer, PACK_SPAN);
      assert.ok(tile, `Existing decoder refused ${pack.path}`);
      assert.equal(tile.level, pack.level);
      assert.equal(tile.head, basename(pack.path) === 'head.bin');
      const level = levels.find(row => row.level === pack.level)!;
      level.bytes += bytes.length; level.files++;
      for (const [book, want] of samples.get(pack.path) ?? []) {
        const got: TileColumn | undefined = tile.books.get(book)?.find(c => c.t === want.t);
        if (!got) throw new Error(`Missing ${book} at ${want.t} in ${pack.path}`);
        assert.equal(got.n, want.n);
        assert.equal(got.step, want.step);
        assert.deepEqual(got.bins, want.bins);
        windows++;
        for (const side of ['bid', 'ask'] as const) for (let i = 0; i < want[side].length; i++) {
          const usd: number = want[side][i]!, decoded: number = got[side][i]!;
          const abs: number = Math.abs(usd - decoded);
          maxAbs = Math.max(maxAbs, abs);
          if (usd < 1) {
            assert.equal(decoded, 0);
            if (usd > 0) underDollar++;
            maxUnderDollar = Math.max(maxUnderDollar, abs);
          } else {
            const rel = abs / usd;
            assert.ok(rel < DECODER_BOUND, `${book} ${got.t} ${side}: ${usd} → ${decoded} (${rel})`);
            maxRel = Math.max(maxRel, rel);
          }
        }
      }
    }
    assert.ok(windows > 0, 'No windows compared');
    return { kind, day: new Date(from).toISOString().slice(0, 10), snapshot, books: books.length, slots, expected, minutes: build.minutes,
      levels, totalBytes: levels.reduce((sum, level) => sum + level.bytes, build.manifestBytes), manifestBytes: build.manifestBytes,
      wallMs, verifyMs: performance.now() - checkStart, peakKiB: process.resourceUsage().maxRSS, counts: db.counts,
      files: build.packs.length, windows, maxAbs, maxRel, underDollar, maxUnderDollar };
  } finally { db.close(); }
}

type Result = ReturnType<typeof runOne>;
const miB = (bytes: number) => (bytes / (1 << 20)).toFixed(2);
const sec = (ms: number) => (ms / 1000).toFixed(2);

function report(a: Result, b: Result): string {
  const rows = [a, b];
  return [
    '# RTB depth archive — one-day benchmark', '',
    `Node ${process.version} on ${process.platform}/${process.arch}; uncompressed HLMT v1 (${PACK_SPAN}-minute pack target).`,
    `Terminal verified backup: ${a.snapshot}. Only completed UTC days were read.`, '',
    '| Source | UTC day | Books | Observed slots | Minute columns | Rows read (depth / tracker / snapshots / levels) | Build s | Verify s | Peak RSS MiB | Total bytes |',
    '|---|---|---:|---:|---:|---:|---:|---:|---:|---:|',
    ...rows.map(r => `| ${r.kind} | ${r.day} | ${r.books} | ${r.slots}/${r.expected} | ${r.minutes} | ${Object.values(r.counts).join(' / ')} | ${sec(r.wallMs)} | ${sec(r.verifyMs)} | ${miB(r.peakKiB * 1024)} | ${r.totalBytes} |`), '',
    'Observed slots: one Terminal book-minute or one 30-second Flow snapshot slot. Row counts exclude date-selection and schema metadata queries. Build time includes the sampled direct sums; peak RSS is each isolated process’s high-water mark including decode verification.', '',
    '| Level (minutes) | Terminal bytes | Flow Data bytes |', '|---:|---:|---:|',
    ...a.levels.map((r, i) => `| ${r.level} | ${r.bytes} | ${b.levels[i]!.bytes} |`),
    `| latest.json | ${a.manifestBytes} | ${b.manifestBytes} |`, '',
    '| Source | 1 day MiB | 30 days MiB | 90 days MiB | 365 days MiB |', '|---|---:|---:|---:|---:|',
    ...rows.map(r => `| ${r.kind} | ${[1, 30, 90, 365].map(d => miB(r.totalBytes * d)).join(' | ')} |`), '',
    'Estimates scale one observed day linearly. Coarse windows and manifest/head overhead are shared across days in real archives, and book coverage and bin density vary. Flow projections are hypothetical; the approved import is only 14 days.', '',
    '| Source | Decoded packs | Directly compared windows | Max abs USD | Max relative (USD ≥ 1) | Sub-dollar values rounded to zero | Max sub-dollar error USD |',
    '|---|---:|---:|---:|---:|---:|---:|',
    ...rows.map(r => `| ${r.kind} | ${r.files} | ${r.windows} | ${r.maxAbs.toFixed(5)} | ${(100 * r.maxRel).toFixed(5)}% | ${r.underDollar} | ${r.maxUnderDollar.toFixed(5)} |`), '',
    'Every pack decoded with the existing app decoder. Sample: first stored window per book in each pack/head, compared against direct sample-weighted USD on retained bins before quantization. Nonzero values below one dollar have 100% relative error by design and are reported separately.', '',
    'Integration is not part of this benchmark: the client needs a dedicated same-origin base, no hosted fallback, live/own precedence, and a durable minute or exact-sums strategy for extending packs after backup retention expires.', '',
  ].join('\n');
}

function verifiedBackup(root: string) {
  const name = readdirSync(root, { withFileTypes: true }).filter(e => e.isDirectory() && /^\d{4}-\d{2}-\d{2}_\d{4}$/.test(e.name)).map(e => e.name).sort().at(-1);
  if (!name) throw new Error('No nightly backup found');
  const path = join(root, name, 'depth-v2.sqlite');
  const manifest = JSON.parse(readFileSync(join(root, name, 'backup-manifest.json'), 'utf8'));
  const created = Date.parse(manifest.createdAt);
  const file = Array.isArray(manifest.files) && manifest.files.find((f: { name?: string }) => f.name === 'depth-v2.sqlite');
  if (manifest.verified !== true || !Number.isFinite(created) || !file || file.bytes !== statSync(path).size) throw new Error('Newest backup is not verified');
  return { name, path, created };
}

const args = process.argv.slice(2);
if (args.length === 6 && args[0] === '--worker' && (args[1] === 'terminal' || args[1] === 'flow')) {
  const [, kind, dbPath, outDir, cutoff, snapshot] = args;
  console.log(JSON.stringify(runOne(kind!, dbPath!, outDir!, Number(cutoff), snapshot!)));
} else if (args.length === 2) {
  const backup = verifiedBackup(args[0]!);
  const root = join(realpathSync(tmpdir()), 'rtb-archive-bench');
  mkdirSync(root, { recursive: true });
  if (realpathSync(root) !== root) throw new Error('Benchmark directory must not redirect outside TEMP');
  const run = mkdtempSync(join(root, 'run-'));
  const worker = (kind: Kind, path: string, captured: number, snapshot: string): Result => {
    const cutoff = Math.floor(captured / DAY_MS) * DAY_MS;
    return JSON.parse(execFileSync(process.execPath, [...process.execArgv, THIS_FILE, '--worker', kind, path, join(run, kind), String(cutoff), snapshot],
      { encoding: 'utf8', timeout: 180_000 }));
  };
  const a = worker('terminal', backup.path, backup.created, backup.name), b = worker('flow', args[1]!, Date.now(), 'read-only SQLite');
  const output = report(a, b);
  writeFileSync(join(root, 'REPORT.md'), output, { flag: 'wx' });
  console.log(output);
  console.log(`Report: ${join(root, 'REPORT.md')}\nPacks: ${run}`);
} else throw new Error('Usage: node [TypeScript loader options] benchmark.mts <daily-backups-dir> <depth_history.db>');
