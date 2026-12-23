import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync, linkSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync,
  rmSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { atomicWrite, publishArchive, withArchiveLock, writeDaily } from '../src/rtb/archive/publish.mts';
import { openFlowDepth } from '../src/rtb/archive/depth-sources.mts';
import {
  assertSafeWriteTarget, assertSafeWriterTree, assertSafeTempDirs, withReadOnlyRoots,
} from '../src/rtb/archive/read-only-guard.mts';
import { emptyOrderDay } from '../src/rtb/orderflow/day.mts';
import { writeOrderDay } from '../src/rtb/orderflow/publish.mts';
import type { HistoryColumn } from '../src/shared/history-hour.ts';

const CLI = fileURLToPath(new URL('../scripts/rtb/archive/cli.mjs', import.meta.url));
const D = 86_400_000;
const CASE_DAY = Date.UTC(2026, 0, 8);
const GUARD_MESSAGE = /read-only|overlap|symbolic link|symlink|junction|hard link|unsafe|guard/i;

interface TreeNode { kind: 'dir' | 'file' | 'link'; size?: string; mtime?: string; hash?: string; target?: string }

function treeState(root: string): Record<string, TreeNode> {
  const out: Record<string, TreeNode> = {};
  const walk = (dir: string, prefix: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name, full = join(dir, entry.name);
      const st = lstatSync(full, { bigint: true });
      if (st.isSymbolicLink()) { out[rel] = { kind: 'link', target: readlinkSync(full), mtime: String(st.mtimeNs) }; continue; }
      if (st.isDirectory()) { out[rel] = { kind: 'dir', mtime: String(st.mtimeNs) }; walk(full, rel); continue; }
      out[rel] = { kind: 'file', size: String(st.size), mtime: String(st.mtimeNs),
        hash: createHash('sha256').update(readFileSync(full)).digest('hex') };
    }
  };
  walk(root, '');
  return out;
}

function scratch(name: string): string {
  return mkdtempSync(join(tmpdir(), `rtb-guard-${name}-`));
}

function makeSource(base: string): { source: string; other: string; links: string } {
  const source = join(base, 'source'), other = join(base, 'other'), links = join(base, 'links');
  mkdirSync(join(source, 'nested'), { recursive: true }); mkdirSync(join(source, 'python'), { recursive: true });
  mkdirSync(other); mkdirSync(links);
  writeFileSync(join(source, 'keep.txt'), 'preserve-me\n');
  writeFileSync(join(source, 'nested', 'keep2.txt'), 'nested\n');
  writeFileSync(join(source, 'python', 'mod.py'), 'VALUE = 1\n');
  return { source, other, links };
}

function linkOrThrow(target: string, path: string, type: 'file' | 'dir' | 'junction'): void {
  symlinkSync(target, path, type);
}
function shortPath(path: string): string {
  if (process.platform !== 'win32') return path;
  const result = spawnSync('cmd.exe', ['/d', '/c', `for %I in ("${path}") do @echo %~sI`], { encoding: 'utf8' });
  const out = (result.stdout ?? '').trim().split(/\r?\n/).map(line => line.trim()).filter(Boolean).pop() ?? '';
  return out && existsSync(out) ? out : path;
}
function uncLocal(path: string): string {
  const match = /^([A-Za-z]):\\(.*)$/.exec(path);
  return match ? `\\\\localhost\\${match[1]!.toUpperCase()}$\\${match[2]!}` : path;
}
function uncExtendedLocal(path: string): string {
  const match = /^([A-Za-z]):\\(.*)$/.exec(path);
  return match ? `\\\\?\\UNC\\localhost\\${match[1]!.toUpperCase()}$\\${match[2]!}` : path;
}
function expectRefused(fn: () => unknown, source: string, before: Record<string, TreeNode>, pattern = GUARD_MESSAGE): void {
  let failure: unknown;
  try { fn(); } catch (error) { failure = error; }
  assert.ok(failure, 'expected refusal'); // fails when the guard misses the case
  assert.match(String(failure instanceof Error ? failure.message : failure), pattern);
  assert.deepEqual(treeState(source), before, 'source tree changed after refused write');
}
async function expectRefusedAsync(fn: () => Promise<unknown>, source: string, before: Record<string, TreeNode>, pattern = GUARD_MESSAGE): Promise<void> {
  let failure: unknown;
  try { await fn(); } catch (error) { failure = error; }
  assert.ok(failure, 'expected refusal');
  assert.match(String(failure instanceof Error ? failure.message : failure), pattern);
  assert.deepEqual(treeState(source), before, 'source tree changed after refused write');
}

function cliEnv(overrides: Record<string, string | undefined>): NodeJS.ProcessEnv {
  const cleared: Record<string, string> = {
    RTB_ARCHIVE_DIR: '', RTB_ORDERFLOW_ARCHIVE_DIR: '', RTB_BACKUP_DIR: '', RTB_LOG_DIR: '',
    RTB_FLOW_AGGTRADES_DIR: '', RTB_FLOW_LIQUIDATIONS_DIR: '', RTB_CRYPTOHFT_L2_ROOT: '',
    RTB_FLOW_DEPTH_DB: '', RTB_ARCHIVE_MAX_DAYS: '', RTB_DATA_DIR: '', HISTORY_DB: '',
    RTB_CRYPTOHFT_PYTHON: process.env.RTB_CRYPTOHFT_PYTHON?.trim() || 'python',
  };
  const env: NodeJS.ProcessEnv = { ...process.env, ...cleared };
  for (const [key, value] of Object.entries(overrides)) if (value === undefined) delete env[key]; else env[key] = value;
  return env;
}

function runCli(repo: string, args: string[], env: NodeJS.ProcessEnv, cwd?: string) {
  return spawnSync(process.execPath, [CLI, 'archive', repo, ...args], {
    encoding: 'utf8', env, ...(cwd ? { cwd } : {}),
  });
}

function datedLog(logs: string): string {
  const now = new Date(), date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  return join(logs, `rtb-live-${date}.log`);
}

function sampleRow(day: number): HistoryColumn[] {
  return [{ inst: 'binance:BTCUSDT', step: 10, column: {
    t: day, n: 1, bins: Int32Array.of(1), bid: Float32Array.of(10), ask: Float32Array.of(1),
  } }];
}

function writeFlowDb(path: string): void {
  const db = new DatabaseSync(path);
  try {
    db.exec('CREATE TABLE depth_snapshots (id INTEGER PRIMARY KEY, timestamp INTEGER)');
    db.exec('CREATE TABLE depth_levels (id INTEGER PRIMARY KEY, snapshot_id INTEGER, price_level REAL, bid_qty REAL, ask_qty REAL)');
  } finally { db.close(); }
}

function shellLinkCaseSetup(base: string): ReturnType<typeof makeSource> & Record<string, string> {
  const paths = makeSource(base);
  const { source, links, other } = paths;
  const dirLink = join(links, 'dir-link');
  linkOrThrow(source, dirLink, 'junction');
  const dirSymlink = join(links, 'dir-symlink');
  linkOrThrow(source, dirSymlink, 'dir');
  const fileLink = join(links, 'file-link');
  linkOrThrow(join(source, 'keep.txt'), fileLink, 'file');
  const hardLink = join(links, 'hard-link');
  linkSync(join(source, 'keep.txt'), hardLink);
  const danglingFile = join(links, 'dangling-file');
  linkOrThrow(join(source, 'created.txt'), danglingFile, 'file');
  const danglingDir = join(links, 'dangling-dir');
  linkOrThrow(join(source, 'newdir'), danglingDir, 'file');
  const mid = join(base, 'mid');
  mkdirSync(mid);
  const nested = join(mid, 'nested');
  linkOrThrow(source, nested, 'junction');
  return { ...paths, dirLink, dirSymlink, fileLink, hardLink, danglingFile, danglingDir, mid, nested, nestedLink: nested };
}

test('read-only guard matrix: paths, links, SQLite copies and writers leave sources untouched', async t => {
  const directCases: [string, (c: ReturnType<typeof shellLinkCaseSetup>) => string][] = [
    ['equal to source', c => c.source],
    ['inside source', c => join(c.source, 'logs')],
    ['not-yet-existing descendant', c => join(c.source, 'a', 'b', 'c', 'file.tmp')],
    ['parent of source', c => join(c.source, '..')],
    ['dot-dot alias into source', c => join(c.other, '..', 'source', 'logs')],
    ['directory junction target', c => c.dirLink],
    ['child through directory junction', c => join(c.dirLink, 'logs')],
    ['directory symlink target', c => c.dirSymlink],
    ['child through directory symlink', c => join(c.dirSymlink, 'logs')],
    ['file symlink to source file', c => c.fileLink],
    ['path through file symlink', c => join(c.fileLink, 'child')],
    ['hard link to source file', c => c.hardLink],
    ['dangling file symlink to source', c => c.danglingFile],
    ['child through dangling directory link', c => join(c.danglingDir, 'created.txt')],
    ['nested junction intermediate component', c => join(c.nestedLink, 'logs')],
    ['case difference', c => join(c.source.toUpperCase(), 'logs')],
    ['8.3 short name', c => join(shortPath(c.source), 'logs')],
    ['extended \\\\?\\ prefix', c => `\\\\?\\${join(c.source, 'logs')}`],
    ['forward-slash //?/ prefix', c => `//?/${join(c.source, 'logs').replace(/\\/g, '/')}`],
    ['UNC localhost admin share', c => join(uncLocal(c.source), 'logs')],
    ['extended UNC localhost admin share', c => join(uncExtendedLocal(c.source), 'logs')],
    ['trailing dot on source', c => `${c.source}.`],
    ['trailing space on source', c => `${c.source} `],
    ['trailing dot on child', c => join(c.source, 'logs.')],
    ['trailing space on child', c => join(c.source, 'logs ')],
    ['dot-dot inside source', c => join(c.source, 'nested', '..', 'logs')],
  ];

  for (const [name, targetOf] of directCases) {
    await t.test(`direct: ${name}`, () => {
      const base = scratch('direct');
      try {
        const c = shellLinkCaseSetup(base);
        const before = treeState(c.source);
        const target = targetOf(c);
        expectRefused(() => assertSafeWriteTarget('test target', target, { roots: [c.source] }), c.source, before);
      } finally { rmSync(base, { recursive: true, force: true }); }
    });
  }

  const writerCases: [string, (c: ReturnType<typeof shellLinkCaseSetup>, base: string) => unknown][] = [
    ['atomicWrite target symlink to source file', c => {
      const root = join(c.other, 'root'); mkdirSync(root);
      const target = join(root, 'current.json');
      linkOrThrow(join(c.source, 'keep.txt'), target, 'file');
      return () => atomicWrite(target, 'x');
    }],
    ['atomicWrite target hard link to source file', c => {
      const root = join(c.other, 'root'); mkdirSync(root);
      const target = join(root, 'current.json');
      linkSync(join(c.source, 'keep.txt'), target);
      return () => atomicWrite(target, 'x');
    }],
    ['atomicWrite target dangling symlink into source', c => {
      const root = join(c.other, 'root'); mkdirSync(root);
      const target = join(root, 'current.json');
      linkOrThrow(join(c.source, 'created-by-atomic.txt'), target, 'file');
      return () => atomicWrite(target, 'x');
    }],
    ['atomicWrite path through directory junction to source', c => {
      const root = join(c.other, 'root'); mkdirSync(root);
      return () => atomicWrite(join(c.dirLink, 'current.json'), 'x');
    }],
    ['writeDaily days junction to source', c => {
      const root = join(c.other, 'root'); mkdirSync(root);
      linkOrThrow(c.source, join(root, 'days'), 'junction');
      return () => writeDaily(root, CASE_DAY, 'terminal', sampleRow(CASE_DAY));
    }],
    ['writeDaily days symlink to source', c => {
      const root = join(c.other, 'root'); mkdirSync(root);
      linkOrThrow(c.source, join(root, 'days'), 'dir');
      return () => writeDaily(root, CASE_DAY, 'terminal', sampleRow(CASE_DAY));
    }],
    ['writeDaily root junction to source', c => () => writeDaily(c.dirLink, CASE_DAY, 'terminal', sampleRow(CASE_DAY))],
    ['withArchiveLock root equal source', c => () => withArchiveLock(c.source, () => 1, { readOnlyRoots: [c.source] })],
    ['withArchiveLock root inside source', c => () => withArchiveLock(join(c.source, 'archive'), () => 1, { readOnlyRoots: [c.source] })],
    ['withArchiveLock root parent of source', c => () => withArchiveLock(join(c.source, '..'), () => 1, { readOnlyRoots: [c.source] })],
    ['withArchiveLock root directory junction to source', c => () => withArchiveLock(c.dirLink, () => 1, { readOnlyRoots: [c.source] })],
    ['withArchiveLock guard dangling symlink into source', c => {
      const root = join(c.other, 'root'); mkdirSync(root);
      linkOrThrow(join(c.source, 'guard-created.sqlite'), join(root, '.writer.guard.sqlite'), 'file');
      return () => withArchiveLock(root, () => 1, { readOnlyRoots: [c.source] });
    }],
    ['withArchiveLock guard hard link to source', c => {
      const root = join(c.other, 'root'); mkdirSync(root);
      linkSync(join(c.source, 'keep.txt'), join(root, '.writer.guard.sqlite'));
      return () => withArchiveLock(root, () => 1, { readOnlyRoots: [c.source] });
    }],
    ['withArchiveLock guard sidecar -wal symlink into source', c => {
      const root = join(c.other, 'root'); mkdirSync(root);
      linkOrThrow(join(c.source, 'keep.txt'), join(root, '.writer.guard.sqlite-wal'), 'file');
      return () => withArchiveLock(root, () => 1, { readOnlyRoots: [c.source] });
    }],
    ['withArchiveLock guard sidecar -shm dangling symlink into source', c => {
      const root = join(c.other, 'root'); mkdirSync(root);
      linkOrThrow(join(c.source, 'shm-created.sqlite'), join(root, '.writer.guard.sqlite-shm'), 'file');
      return () => withArchiveLock(root, () => 1, { readOnlyRoots: [c.source] });
    }],
    ['withArchiveLock guard sidecar -journal hard link to source', c => {
      const root = join(c.other, 'root'); mkdirSync(root);
      linkSync(join(c.source, 'keep.txt'), join(root, '.writer.guard.sqlite-journal'));
      return () => withArchiveLock(root, () => 1, { readOnlyRoots: [c.source] });
    }],
    ['withArchiveLock lock file symlink into source', c => {
      const root = join(c.other, 'root'); mkdirSync(root);
      linkOrThrow(join(c.source, 'keep.txt'), join(root, '.writer.lock'), 'file');
      return () => withArchiveLock(root, () => 1, { readOnlyRoots: [c.source] });
    }],
    ['withArchiveLock lock file hard link to source', c => {
      const root = join(c.other, 'root'); mkdirSync(root);
      linkSync(join(c.source, 'keep.txt'), join(root, '.writer.lock'));
      return () => withArchiveLock(root, () => 1, { readOnlyRoots: [c.source] });
    }],
    ['withArchiveLock lock file dangling symlink into source', c => {
      const root = join(c.other, 'root'); mkdirSync(root);
      linkOrThrow(join(c.source, 'lock-created.txt'), join(root, '.writer.lock'), 'file');
      return () => withArchiveLock(root, () => 1, { readOnlyRoots: [c.source] });
    }],
    ['withArchiveLock days junction into source', c => {
      const root = join(c.other, 'root'); mkdirSync(root);
      linkOrThrow(c.source, join(root, 'days'), 'junction');
      return () => withArchiveLock(root, () => 1, { readOnlyRoots: [c.source] });
    }],
    ['withArchiveLock snapshots junction into source', c => {
      const root = join(c.other, 'root'); mkdirSync(root);
      linkOrThrow(c.source, join(root, 'snapshots'), 'junction');
      return () => withArchiveLock(root, () => 1, { readOnlyRoots: [c.source] });
    }],
    ['publishArchive current.json symlink into source', c => {
      const root = join(c.other, 'root'); mkdirSync(root);
      linkOrThrow(join(c.source, 'keep.txt'), join(root, 'current.json'), 'file');
      return () => withArchiveLock(root, () => publishArchive(root), { readOnlyRoots: [c.source] });
    }],
    ['publishArchive current.json hard link into source', c => {
      const root = join(c.other, 'root'); mkdirSync(root);
      linkSync(join(c.source, 'keep.txt'), join(root, 'current.json'));
      return () => withArchiveLock(root, () => publishArchive(root), { readOnlyRoots: [c.source] });
    }],
    ['publishArchive snapshots junction into source', c => {
      const root = join(c.other, 'root'); mkdirSync(root);
      withReadOnlyRoots([c.source], () => writeDaily(root, CASE_DAY, 'terminal', sampleRow(CASE_DAY)));
      linkOrThrow(c.source, join(root, 'snapshots'), 'junction');
      return () => withArchiveLock(root, () => publishArchive(root), { readOnlyRoots: [c.source] });
    }],
    ['writeOrderDay days junction into source', c => {
      const root = join(c.other, 'root'); mkdirSync(root);
      linkOrThrow(c.source, join(root, 'days'), 'junction');
      const day = emptyOrderDay(CASE_DAY, 'probe');
      day.coverage.push({ inst: 'binance:BTCUSDT', metric: 'trades', kind: 'live', from: CASE_DAY, to: CASE_DAY + D });
      return () => withReadOnlyRoots([c.source], () => writeOrderDay(root, day));
    }],
    ['atomicWrite link swapped in after check', c => {
      const root = join(c.other, 'root'); mkdirSync(root);
      const target = join(root, 'current.json');
      assertSafeWriteTarget('target', target, { roots: [c.source] });
      linkOrThrow(join(c.source, 'keep.txt'), target, 'file');
      return () => atomicWrite(target, 'x');
    }],
    ['atomicWrite parent directory swapped after check', c => {
      const root = join(c.other, 'root'); mkdirSync(root);
      assertSafeWriterTree('root', root, [c.source]);
      linkOrThrow(c.source, join(root, 'days'), 'junction');
      return () => atomicWrite(join(root, 'days', 'new-file'), 'x');
    }],
    ['writeDaily days swapped after check', c => {
      const root = join(c.other, 'root'); mkdirSync(root);
      assertSafeWriterTree('root', root, [c.source]);
      linkOrThrow(c.source, join(root, 'days'), 'junction');
      return () => writeDaily(root, CASE_DAY, 'terminal', sampleRow(CASE_DAY));
    }],
    ['assertSafeWriterTree current.json symlink into source', c => {
      const root = join(c.other, 'root'); mkdirSync(root);
      linkOrThrow(join(c.source, 'keep.txt'), join(root, 'current.json'), 'file');
      return () => assertSafeWriterTree('root', root, [c.source]);
    }],
    ['assertSafeWriterTree guard file dangling symlink into source', c => {
      const root = join(c.other, 'root'); mkdirSync(root);
      linkOrThrow(join(c.source, 'guard-new.sqlite'), join(root, '.writer.guard.sqlite'), 'file');
      return () => assertSafeWriterTree('root', root, [c.source]);
    }],
  ];

  for (const [name, build] of writerCases) {
    await t.test(`writer: ${name}`, async () => {
      const base = scratch('writer');
      try {
        const c = shellLinkCaseSetup(base);
        const before = treeState(c.source);
        const action = build(c, base) as (() => unknown) | Promise<unknown>;
        const run = typeof action === 'function' ? action : await action;
        assert.equal(typeof run, 'function', name);
        await expectRefusedAsync(async () => withReadOnlyRoots([c.source], () => (run as () => unknown)()), c.source, before);
      } finally { rmSync(base, { recursive: true, force: true }); }
    });
  }

  for (const variable of ['TEMP', 'TMP', 'TMPDIR'] as const) {
    await t.test(`temp: ${variable} pointing inside source refuses SQLite copy`, () => {
      const base = scratch('temp');
      const saved = process.env[variable];
      try {
        const c = shellLinkCaseSetup(base);
        const dbPath = join(c.source, 'flow.sqlite');
        writeFlowDb(dbPath);
        linkOrThrow(c.source, join(c.links, 'temp-link'), 'junction');
        const before = treeState(c.source);
        process.env[variable] = variable === 'TEMP' ? c.source : join(c.source, 'temp');
        expectRefused(() => {
          const opened = openFlowDepth(dbPath);
          opened.close();
        }, c.source, before);
      } finally {
        if (saved === undefined) delete process.env[variable]; else process.env[variable] = saved;
        rmSync(base, { recursive: true, force: true });
      }
    });
  }

  await t.test('temp: temp dir junction inside source refused before copy', () => {
    const base = scratch('temp-link');
    const saved = process.env.TEMP;
    try {
      const c = shellLinkCaseSetup(base);
      const dbPath = join(c.source, 'flow.sqlite');
      writeFlowDb(dbPath);
      const before = treeState(c.source);
      process.env.TEMP = c.dirLink;
      expectRefused(() => {
        const opened = openFlowDepth(dbPath);
        opened.close();
      }, c.source, before);
    } finally {
      if (saved === undefined) delete process.env.TEMP; else process.env.TEMP = saved;
      rmSync(base, { recursive: true, force: true });
    }
  });

  await t.test('rollback SQLite source opens read-only and leaves its directory byte-, name- and mtime-identical', () => {
    const base = scratch('sqlite-ro');
    try {
      const c = shellLinkCaseSetup(base);
      const dbPath = join(c.source, 'flow.sqlite');
      writeFlowDb(dbPath);
      const before = treeState(c.source);
      const opened = openFlowDepth(dbPath);
      opened.close();
      assert.deepEqual(treeState(c.source), before, 'source SQLite file or directory changed');
    } finally { rmSync(base, { recursive: true, force: true }); }
  });

  await t.test('hot rollback journal is refused and leaves source identical', () => {
    const base = scratch('sqlite-journal');
    try {
      const c = shellLinkCaseSetup(base);
      const dbPath = join(c.source, 'flow.sqlite');
      writeFlowDb(dbPath);
      writeFileSync(`${dbPath}-journal`, 'journal-sentinel');
      const before = treeState(c.source);
      assert.throws(() => openFlowDepth(dbPath), /journal|hot|recovery/i);
      assert.deepEqual(treeState(c.source), before, 'source SQLite file or journal changed');
    } finally { rmSync(base, { recursive: true, force: true }); }
  });

  await t.test('WAL SQLite temp copy checks free space before copying and leaves source identical', () => {
    const base = scratch('sqlite-wal-space');
    try {
      const c = shellLinkCaseSetup(base);
      const dbPath = join(c.source, 'flow.sqlite');
      const db = new DatabaseSync(dbPath);
      try {
        db.exec('PRAGMA journal_mode=WAL');
        db.exec('CREATE TABLE depth_snapshots (id INTEGER PRIMARY KEY, timestamp INTEGER)');
        db.exec('CREATE TABLE depth_levels (id INTEGER PRIMARY KEY, snapshot_id INTEGER, price_level REAL, bid_qty REAL, ask_qty REAL)');
      } finally { db.close(); }
      const before = treeState(c.source);
      assert.throws(() => openFlowDepth(dbPath, { available: () => 0 }), /insufficient free space/i);
      assert.deepEqual(treeState(c.source), before, 'source WAL SQLite or its directory changed after refused copy');
    } finally { rmSync(base, { recursive: true, force: true }); }
  });

  await t.test('WAL SQLite source copy leaves its directory byte-, name- and mtime-identical', () => {
    const base = scratch('sqlite-wal');
    try {
      const c = shellLinkCaseSetup(base);
      const dbPath = join(c.source, 'flow.sqlite');
      const db = new DatabaseSync(dbPath);
      try {
        db.exec('PRAGMA journal_mode=WAL');
        db.exec('CREATE TABLE depth_snapshots (id INTEGER PRIMARY KEY, timestamp INTEGER)');
        db.exec('CREATE TABLE depth_levels (id INTEGER PRIMARY KEY, snapshot_id INTEGER, price_level REAL, bid_qty REAL, ask_qty REAL)');
      } finally { db.close(); }
      const before = treeState(c.source);
      const opened = openFlowDepth(dbPath);
      opened.close();
      assert.deepEqual(treeState(c.source), before, 'source WAL SQLite or its directory changed');
    } finally { rmSync(base, { recursive: true, force: true }); }
  });
});

test('writeDaily allows a days junction whose real target is outside read-only sources', t => {
  const base = scratch('days-junction');
  try {
    const c = shellLinkCaseSetup(base);
    const root = join(base, 'archive'), realDays = join(base, 'real-days');
    mkdirSync(root); mkdirSync(realDays);
    linkOrThrow(realDays, join(root, 'days'), 'junction');
    const result = writeDaily(root, CASE_DAY, 'terminal', sampleRow(CASE_DAY));
    assert.match(result.name, /^2026-01-08\.terminal\.[a-f0-9]{64}\.rtd\.gz$/);
    assert.equal(existsSync(join(realDays, result.name)), true);
    assert.equal(existsSync(join(c.source, result.name)), false);
  } finally { rmSync(base, { recursive: true, force: true }); }
});

test('read-only guard matrix: every CLI writing mode refuses dangerous destinations and temp dirs', async t => {
  const modes: { id: string; args: (base: string, repo: string) => string[]; env: (base: string, c: ReturnType<typeof shellLinkCaseSetup>, repo: string) => Record<string, string> }[] = [
    { id: 'archive', args: () => ['--backup', '2026-01-08_0100'], env: (base, c, repo) => ({
      RTB_ARCHIVE_DIR: join(base, 'safe-heat'), RTB_ORDERFLOW_ARCHIVE_DIR: join(base, 'safe-orders'),
      RTB_LOG_DIR: join(base, 'safe-logs'), RTB_FLOW_AGGTRADES_DIR: c.source,
    }) },
    { id: 'flow', args: () => ['--import-flow-data'], env: (base, c, repo) => ({
      RTB_ARCHIVE_DIR: join(base, 'safe-heat'), RTB_ORDERFLOW_ARCHIVE_DIR: join(base, 'safe-orders'),
      RTB_LOG_DIR: join(base, 'safe-logs'), RTB_FLOW_DEPTH_DB: join(c.source, 'flow.sqlite'),
    }) },
    { id: 'cryptohft', args: () => ['--import-cryptohft', '--from', '2026-01-01', '--to', '2026-01-01'], env: (base, c, repo) => {
      mkdirSync(join(c.source, 'liq'), { recursive: true });
      return { RTB_ARCHIVE_DIR: join(base, 'safe-heat'), RTB_ORDERFLOW_ARCHIVE_DIR: join(base, 'safe-orders'),
        RTB_LOG_DIR: join(base, 'safe-logs'), RTB_CRYPTOHFT_L2_ROOT: c.source, RTB_FLOW_LIQUIDATIONS_DIR: join(c.source, 'liq') };
    } },
    { id: 'aggtrades', args: () => ['--import-aggtrades', '--from', '2026-12-10', '--to', '2026-12-10'], env: (base, c, repo) => ({
      RTB_ARCHIVE_DIR: join(base, 'safe-heat'), RTB_ORDERFLOW_ARCHIVE_DIR: join(base, 'safe-orders'),
      RTB_LOG_DIR: join(base, 'safe-logs'), RTB_FLOW_AGGTRADES_DIR: c.source,
    }) },
  ];

  for (const mode of modes) {
    const heat = mode.id === 'archive' || mode.id === 'flow';
    const rootEnv = (value: string): Record<string, string> => heat ? { RTB_ARCHIVE_DIR: value } : { RTB_ORDERFLOW_ARCHIVE_DIR: value };
    const otherEnv = (value: string): Record<string, string> => heat ? { RTB_ORDERFLOW_ARCHIVE_DIR: value } : { RTB_ARCHIVE_DIR: value };
    const targetCases: [string, (base: string, c: ReturnType<typeof shellLinkCaseSetup>, repo: string) => { env: Record<string, string>; prepare?: () => void }][] = [
      ['archive root equal source', (_base, c) => ({ env: rootEnv(c.source) })],
      ['archive root inside source non-existing descendant', (_base, c) => ({ env: rootEnv(join(c.source, 'new-root')) })],
      ['archive root parent of source', (base, c) => ({ env: rootEnv(base) })],
      ['archive root via directory junction', (_base, c) => ({ env: rootEnv(c.dirLink) })],
      ['other archive root via junction', (_base, c) => ({ env: otherEnv(join(c.dirLink, 'other-root')) })],
      ['log directory inside source', (base, c) => ({ env: { RTB_LOG_DIR: join(c.source, 'logs') } })],
      ['log file hard link into source', (base, c) => {
        const logs = join(base, 'safe-logs'); mkdirSync(logs, { recursive: true });
        linkSync(join(c.source, 'keep.txt'), datedLog(logs));
        return { env: { RTB_LOG_DIR: logs } };
      }],
      ['log file link into source', (base, c, repo) => {
        const logs = join(base, 'safe-logs'); mkdirSync(logs, { recursive: true });
        const log = datedLog(logs), sourceFile = join(c.source, `log-${mode.id}-${repo.length}.txt`);
        writeFileSync(sourceFile, 'log-target\n');
        linkOrThrow(sourceFile, log, 'file');
        return { env: { RTB_LOG_DIR: logs } };
      }],
      ['TEMP inside source', (base, c) => { const varName = mode.id === 'archive' ? 'TEMP' : mode.id === 'flow' ? 'TMP' : mode.id === 'cryptohft' ? 'TMPDIR' : 'TEMP'; return { env: { [varName]: c.source } }; }],
      ['TEMP via junction to source', (base, c) => ({ env: { TEMP: c.dirLink } })],
      ['days junction inside safe archive root', (base, c) => {
        const root = join(base, 'safe-heat'); mkdirSync(root, { recursive: true });
        linkOrThrow(c.source, join(root, 'days'), 'junction');
        return { env: { RTB_ARCHIVE_DIR: root } };
      }],
      ['snapshots junction inside safe order root', (base, c) => {
        const root = join(base, 'safe-orders'); mkdirSync(root, { recursive: true });
        linkOrThrow(c.source, join(root, 'snapshots'), 'junction');
        return { env: { RTB_ORDERFLOW_ARCHIVE_DIR: root } };
      }],
    ];

    for (const [targetName, targetOf] of targetCases) {
      await t.test(`cli ${mode.id}: ${targetName}`, () => {
        const base = scratch(`cli-${mode.id}`);
        try {
          const c = shellLinkCaseSetup(base);
          const repo = join(base, 'repo'); mkdirSync(repo);
          const baseEnv = mode.env(base, c, repo);
          const target = targetOf(base, c, repo);
          if (target.prepare) target.prepare();
          const before = treeState(c.source);
          const result = runCli(repo, mode.args(base, repo), cliEnv({ ...baseEnv, ...target.env }));
          assert.notEqual(result.status, 0, `expected refusal: stdout=${result.stdout} stderr=${result.stderr}`);
          assert.match(result.stderr, GUARD_MESSAGE, `stderr did not name the guard: ${result.stderr}`);
          assert.deepEqual(treeState(c.source), before, 'source tree changed after refused CLI write');
        } finally { rmSync(base, { recursive: true, force: true }); }
      });
    }
  }
});

test('Python helper never writes bytecode or temp files into the read-only source', () => {
  const base = scratch('python');
  try {
    const source = join(base, 'source');
    mkdirSync(source, { recursive: true });
    writeFileSync(join(source, 'mod.py'), 'VALUE = 1\n');
    const day = Date.UTC(2026, 11, 10);
    const rows = [
      { id: 1, price: 50000, qty: 0.1, t: day + 1_000, maker: false },
      { id: 2, price: 50001, qty: 0.1, t: day + D - 1_000, maker: true },
    ];
    const nextRows = [{ id: 3, price: 50001, qty: 0.1, t: day + D + 1_000, maker: false }];
    const script = [
      'import sys, json',
      'import pyarrow as pa, pyarrow.parquet as pq',
      'rows = json.loads(sys.stdin.read())',
      't = pa.table({',
      " 'agg_trade_id': pa.array([r['id'] for r in rows], type=pa.int64()),",
      " 'price': pa.array([r['price'] for r in rows], type=pa.float64()),",
      " 'quantity': pa.array([r['qty'] for r in rows], type=pa.float64()),",
      " 'timestamp': pa.array([r['t'] for r in rows], type=pa.int64()),",
      " 'is_buyer_maker': pa.array([r['maker'] for r in rows], type=pa.bool_()),",
      '})',
      'pq.write_table(t, sys.argv[1])',
    ].join('\n');
    const PY = process.env.RTB_CRYPTOHFT_PYTHON?.trim() || 'python';
    const written = spawnSync(PY, ['-I', '-B', '-c', script, join(source, '2026-12-10.parquet')], {
      input: JSON.stringify(rows), encoding: 'utf8', cwd: base,
    });
    assert.equal(written.status, 0, written.stderr);
    const writtenNext = spawnSync(PY, ['-I', '-B', '-c', script, join(source, '2026-12-11.parquet')], {
      input: JSON.stringify(nextRows), encoding: 'utf8', cwd: base,
    });
    assert.equal(writtenNext.status, 0, writtenNext.stderr);
    const repo = join(base, 'repo'); mkdirSync(repo);
    const before = treeState(source);
    const result = runCli(repo, ['--import-aggtrades', '--from', '2026-12-10', '--to', '2026-12-10', '--dry-run'],
      cliEnv({ RTB_FLOW_AGGTRADES_DIR: source, RTB_ARCHIVE_DIR: join(base, 'heat'),
        RTB_ORDERFLOW_ARCHIVE_DIR: join(base, 'orders'), RTB_LOG_DIR: join(base, 'logs'), PYTHONPATH: source }),
      source);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(treeState(source), before, 'Python wrote bytecode or temp files into source');
    assert.equal(existsSync(join(source, '__pycache__')), false);
  } finally { rmSync(base, { recursive: true, force: true }); }
});
