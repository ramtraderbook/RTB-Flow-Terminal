import { lstat, mkdir, readdir, rmdir, statfs, unlink } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { AskError } from '../../server/v2/mcp-ask.mts';
import { DAY, datasetOf } from './schema.mts';

const GIB = 1024 ** 3, RESERVE = GIB;
const NAME = /^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})_([a-z]+)_\d{8}-\d{6}_\d{8}-\d{6}_[A-Za-z0-9]{6}$/;
const missing = (e: unknown): boolean => (e as NodeJS.ErrnoException)?.code === 'ENOENT';
const status = (path: string) => lstat(path).catch(e => { if (!missing(e)) throw e; });

export async function exportRoot(repo: string, create = false): Promise<string | null> {
  const data = resolve(repo, 'data'), root = join(data, 'exports');
  for (const dir of [data, root]) {
    if (create) try { await mkdir(dir); } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e; }
    const st = await status(dir);
    if (!st) return null;
    if (!st.isDirectory() || st.isSymbolicLink()) throw new AskError('invalid export directory');
  }
  return root;
}

async function folderOf(root: string, name: string) {
  const match = NAME.exec(name);
  if (!match || !datasetOf(match[7])) return null;
  const dir = join(root, name), st = await status(dir);
  if (!st?.isDirectory() || st.isSymbolicLink()) return null;
  const created = Date.parse(`${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}:${match[6]}Z`);
  if (!Number.isFinite(created)) return null;
  const entries = await readdir(dir, { withFileTypes: true });
  const allowed = new Set(['manifest.json', 'README.md', `${match[7]}.csv`, `${match[7]}.csv.gz`]);
  if (!entries.some(e => e.name === 'manifest.json' && e.isFile()) || entries.some(e => !e.isFile() || !allowed.has(e.name))) return null;
  const files = entries.map(e => join(dir, e.name));
  return { dir, created, files, bytes: (await Promise.all(files.map(async f => (await status(f))?.size ?? 0))).reduce((a, b) => a + b, 0) };
}

export async function* completedExports(root: string) {
  for (const name of (await readdir(root)).sort().reverse()) {
    const f = await folderOf(root, name);
    if (f) yield f;
  }
}

export async function removeExports(repo: string, selection: { name: string } | { days: number }, now = Date.now()): Promise<number> {
  if ('name' in selection && !NAME.test(selection.name)) throw new AskError('Invalid export folder name');
  if ('days' in selection && (!Number.isSafeInteger(selection.days) || selection.days < 1)) throw new AskError('Prune days must be a positive whole number');
  const root = await exportRoot(repo);
  if (!root) return 0;
  const erase = async (target: NonNullable<Awaited<ReturnType<typeof folderOf>>>) => {
    for (const file of target.files) await unlink(file);
    await rmdir(target.dir);
  };
  if ('name' in selection) {
    const target = await folderOf(root, selection.name);
    if (!target) throw new AskError('No completed export with that name');
    await erase(target);
    return 1;
  }
  let removed = 0;
  for await (const target of completedExports(root)) if (now - target.created >= selection.days * DAY) {
    await erase(target); removed++;
  }
  return removed;
}

/** Within the recorder’s serialized export lane, account for completed, in-progress and abandoned files. */
export async function exportBudget(root: string): Promise<(bytes: number) => void> {
  const gb = Number(process.env.RTB_EXPORTS_MAX_GB?.trim() || '20');
  if (!(gb > 0) || !Number.isSafeInteger(Math.floor(gb * GIB))) throw new AskError('RTB_EXPORTS_MAX_GB must be a positive number of GiB');
  let used = 0;
  for (const entry of await readdir(root, { withFileTypes: true })) {
    const path = join(root, entry.name);
    if (entry.isFile()) used += (await status(path))?.size ?? 0;
    else if (entry.isDirectory() && !entry.isSymbolicLink()) {
      for (const file of await readdir(path, { withFileTypes: true })) if (file.isFile()) used += (await status(join(path, file.name)))?.size ?? 0;
    }
  }
  const fs = await statfs(root, { bigint: true });
  const disk = Number(fs.bavail * fs.bsize) - RESERVE, quota = Math.floor(gb * GIB) - used;
  let written = 0;
  const debit = (bytes: number) => {
    written += bytes;
    if (written > quota) throw new AskError('CSV exports quota reached; remove an export or narrow the request');
    if (written > disk) throw new AskError('Insufficient free space for CSV export and recorder reserve');
  };
  debit(1); written = 0;
  return debit;
}
