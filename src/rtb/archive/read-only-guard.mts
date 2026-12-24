import { AsyncLocalStorage } from 'node:async_hooks';
import { lstatSync, readlinkSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, resolve } from 'node:path';

const WIN = process.platform === 'win32';
const SEP = WIN ? '\\' : '/';

export interface WriteTargetOptions {
  roots?: readonly string[];
  allowSymlink?: boolean;
  allowHardLink?: boolean;
  directory?: boolean;
}

interface RootEntry { source: string; key: string }
interface GuardStore { roots: readonly RootEntry[] }
const storage = new AsyncLocalStorage<GuardStore>();
let globalStore: GuardStore = { roots: [] };

function missingError(error: unknown): boolean {
  if (!error || typeof error !== 'object' || !('code' in error)) return false;
  const code = (error as { code?: unknown }).code;
  return code === 'ENOENT' || code === 'ENOTDIR';
}

function normalizePrefix(raw: string): string {
  if (!WIN) return raw;
  let p = raw.replace(/\//g, '\\');
  if (/^\\\\\?\\UNC\\/i.test(p)) p = `\\\\${p.slice(8)}`;
  else if (/^\\\\\?\\/i.test(p)) p = p.slice(4);
  else if (/^\\\\\.\\UNC\\/i.test(p)) p = `\\\\${p.slice(8)}`;
  else if (/^\\\\\.\\/i.test(p)) p = p.slice(4);
  else if (/^\\\?\?\\UNC\\/i.test(p)) p = `\\\\${p.slice(8)}`;
  else if (/^\\\?\?\\/i.test(p)) p = p.slice(4);
  const local = /^\\\\(?:localhost|127\.0\.0\.1|\[::1\])\\([A-Za-z])\$(?:\\|$)(.*)$/i.exec(p);
  if (local) p = `${local[1]!.toUpperCase()}:\\${local[2] ?? ''}`;
  return p;
}

function splitRoot(input: string): { root: string; parts: string[] } {
  if (WIN) {
    let p = normalizePrefix(input);
    if (!/^[A-Za-z]:/.test(p) && !p.startsWith('\\\\')) {
      const cwd = normalizePrefix(process.cwd());
      if (p.startsWith('\\')) {
        const drive = /^([A-Za-z]:)/.exec(cwd)?.[1] ?? 'C:';
        p = `${drive}${p}`;
      } else {
        p = `${cwd.replace(/\\+$/g, '')}\\${p}`;
      }
    }
    if (p.startsWith('\\\\')) {
      const match = /^(\\\\[^\\]+\\[^\\]+)(?:\\(.*))?$/u.exec(p);
      if (!match) throw new Error('Read-only guard: unsafe path prefix');
      return { root: `${match[1]!}\\`, parts: (match[2] ?? '').split(/[\\/]+/).filter(Boolean) };
    }
    const match = /^([A-Za-z]:)(?:[\\](.*))?$/u.exec(p);
    if (!match) {
      const resolved = resolve(p);
      return splitRoot(resolved);
    }
    return { root: `${match[1]!.toUpperCase()}\\`, parts: (match[2] ?? '').split(/[\\/]+/).filter(Boolean) };
  }
  let p = input;
  if (!p.startsWith('/')) p = `${process.cwd()}/${p}`;
  return { root: '/', parts: p.slice(1).split(/\/+/).filter(Boolean) };
}

function joinPart(current: string, part: string): string {
  if (WIN) return `${current.replace(/[\\]+$/u, '')}\\${part}`;
  return current === '/' ? `/${part}` : `${current}/${part}`;
}

function canonicalExisting(path: string): string {
  let existing = path;
  const tail: string[] = [];
  for (;;) {
    try { lstatSync(existing); break; }
    catch (error) {
      if (!missingError(error)) break;
      const parent = dirname(existing);
      if (parent === existing) break;
      tail.unshift(basename(existing));
      existing = parent;
    }
  }
  let real = existing;
  try { real = realpathSync.native(existing); }
  catch { try { real = realpathSync(existing); } catch { /* keep lexical */ } }
  return tail.reduce((current, part) => joinPart(current, part), real);
}

function resolveLinks(input: string, depth: number): string {
  if (depth > 64) throw new Error('Read-only guard: unsafe path with too many linked components');
  const { root, parts } = splitRoot(input);
  let current = root;
  for (let index = 0; index < parts.length; index++) {
    const part = parts[index]!;
    if (part === '.') continue;
    if (part === '..') { current = dirname(current); continue; }
    const next = joinPart(current, part);
    let st;
    try { st = lstatSync(next); }
    catch (error) {
      if (missingError(error)) { current = next; continue; }
      throw error;
    }
    if (st.isSymbolicLink()) {
      const target = normalizePrefix(readlinkSync(next, 'utf8'));
      const absolute = WIN ? /^[A-Za-z]:/.test(target) || target.startsWith('\\\\') : target.startsWith('/');
      const base = absolute ? target : joinPart(current, target);
      const restParts = parts.slice(index + 1);
      const rest = restParts.length ? restParts.join(SEP) : '';
      const combined = rest ? joinPart(base, rest) : base;
      return resolveLinks(combined, depth + 1);
    }
    current = next;
  }
  return canonicalExisting(current);
}

export function canonicalPath(path: string): string {
  return resolveLinks(path, 0);
}

function comparisonKey(path: string): string {
  let value = canonicalPath(path);
  if (WIN) {
    value = value.replace(/\//g, '\\');
    const parts = value.split('\\');
    for (let index = 0; index < parts.length; index++) {
      const part = parts[index]!;
      if (part && !/^[A-Za-z]:$/u.test(part)) parts[index] = part.replace(/[. ]+$/u, '');
    }
    value = parts.join('\\').replace(/\\+$/u, '');
    return value.toLowerCase();
  }
  return value;
}

function under(parentKey: string, childKey: string): boolean {
  if (parentKey === childKey) return true;
  const prefix = parentKey.endsWith(SEP) ? parentKey : `${parentKey}${SEP}`;
  return childKey.startsWith(prefix);
}

export function containsPath(parent: string, child: string): boolean {
  return under(comparisonKey(parent), comparisonKey(child));
}

function makeStore(roots: readonly string[]): GuardStore {
  const seen = new Set<string>();
  const entries: RootEntry[] = [];
  for (const source of roots) {
    if (!source) continue;
    const key = comparisonKey(source);
    if (seen.has(key)) continue;
    seen.add(key);
    entries.push({ source, key });
  }
  return { roots: entries };
}

function activeStore(extra?: readonly string[]): GuardStore {
  const extraStore = extra?.length ? makeStore(extra) : { roots: [] };
  const asyncStore = storage.getStore();
  const seen = new Set<string>();
  const roots: RootEntry[] = [];
  for (const entry of [...extraStore.roots, ...(asyncStore?.roots ?? []), ...globalStore.roots]) {
    if (seen.has(entry.key)) continue;
    seen.add(entry.key);
    roots.push(entry);
  }
  return { roots };
}

export function withReadOnlyRoots<T>(roots: readonly string[] | undefined, run: () => T): T {
  return storage.run(makeStore(roots ?? []), run);
}

export function withReadOnlyRootsAsync<T>(roots: readonly string[] | undefined, run: () => Promise<T>): Promise<T> {
  return storage.run(makeStore(roots ?? []), run);
}

export function setReadOnlyRoots(roots: readonly string[]): void {
  globalStore = makeStore(roots);
}

export function currentReadOnlyRoots(): readonly string[] {
  return [...new Set([...(storage.getStore()?.roots ?? []), ...globalStore.roots].map(entry => entry.source))];
}

export function assertOutsideReadOnly(label: string, path: string, sourceRoots?: readonly string[]): void {
  const store = activeStore(sourceRoots);
  let target: string;
  try { target = comparisonKey(path); }
  catch (error) { throw new Error(`${label} has an unsafe path: ${error instanceof Error ? error.message : String(error)}`); }
  for (const entry of store.roots) {
    if (under(entry.key, target) || under(target, entry.key)) {
      throw new Error(`${label} must not overlap the read-only source root ${entry.source}`);
    }
  }
}

export function assertSafeWriteTarget(label: string, path: string, options: WriteTargetOptions = {}): void {
  const store = activeStore(options.roots);
  let target: string;
  try { target = comparisonKey(path); }
  catch (error) { throw new Error(`${label} has an unsafe path: ${error instanceof Error ? error.message : String(error)}`); }
  for (const entry of store.roots) {
    if (under(entry.key, target) || under(target, entry.key)) {
      throw new Error(`${label} must not overlap the read-only source root ${entry.source}`);
    }
  }
  let st;
  try { st = lstatSync(path); }
  catch (error) { if (missingError(error)) return; throw error; }
  if (st.isSymbolicLink() && !options.allowSymlink) throw new Error(`${label} must not be a symbolic link or junction`);
  if (!st.isDirectory() && st.nlink > 1 && !options.allowHardLink) throw new Error(`${label} must not be a hard link`);
}

const WRITER_TREE_ENTRIES: readonly { name: string; directory?: boolean; allowSymlink?: boolean }[] = [
  { name: 'days', directory: true, allowSymlink: true },
  { name: 'snapshots', directory: true, allowSymlink: true },
  { name: 'current.json' },
  { name: 'anchors.json' },
  { name: 'cryptohft-import.json' },
  { name: '.writer.lock' },
  { name: '.writer.guard.sqlite' },
  { name: '.writer.guard.sqlite-wal' },
  { name: '.writer.guard.sqlite-shm' },
  { name: '.writer.guard.sqlite-journal' },
];

export function assertSafeWriterTree(label: string, root: string, roots: readonly string[] = []): void {
  const effective = activeStore(roots);
  const allRoots = roots.concat(effective.roots.map(entry => entry.source));
  assertSafeWriteTarget(label, root, { roots: allRoots, directory: true, allowSymlink: true });
  for (const entry of WRITER_TREE_ENTRIES) {
    assertSafeWriteTarget(`${label} ${entry.name}`, joinPart(root, entry.name), {
      roots: allRoots,
      ...(entry.directory ? { directory: true } : {}),
      ...(entry.allowSymlink ? { allowSymlink: true } : {}),
    });
  }
}

export function assertSafeSqliteFiles(label: string, dbPath: string, roots: readonly string[] = []): void {
  for (const path of [dbPath, `${dbPath}-wal`, `${dbPath}-shm`, `${dbPath}-journal`]) {
    assertSafeWriteTarget(label, path, { roots });
  }
}

export function assertSafeTempDirs(roots: readonly string[] = [], env: NodeJS.ProcessEnv = process.env): readonly string[] {
  const store = activeStore(roots);
  const values = new Set<string>();
  for (const value of [env.TEMP, env.TMP, env.TMPDIR, tmpdir()]) {
    const trimmed = value?.trim();
    if (trimmed) values.add(trimmed);
  }
  for (const value of values) {
    let target: string;
    try { target = comparisonKey(value); }
    catch (error) { throw new Error(`Temp directory has an unsafe path: ${error instanceof Error ? error.message : String(error)}`); }
    for (const entry of store.roots) {
      if (under(entry.key, target)) {
        throw new Error(`Temp directory ${value} must not be inside the read-only source root ${entry.source}`);
      }
    }
  }
  return [...values];
}
