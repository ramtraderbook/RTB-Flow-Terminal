// One definition of a verified snapshot for retention, listing and restore.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath, pathToFileURL } from 'node:url';

export function digest(file) {
  const h = createHash('sha256'); const fd = fs.openSync(file, 'r');
  try { const buf = Buffer.allocUnsafe(1024 * 1024); for (;;) { const n = fs.readSync(fd, buf, 0, buf.length, null); if (!n) break; h.update(buf.subarray(0, n)); } } finally { fs.closeSync(fd); }
  return h.digest('hex');
}
export function checkDb(file) {
  // Immutable snapshots require neither WAL recovery nor writable sidecars.
  const db = new DatabaseSync(`${pathToFileURL(file).href}?immutable=1`, { readOnly: true });
  try { const rows = db.prepare('PRAGMA quick_check').all(); if (rows.length !== 1 || rows[0].quick_check !== 'ok') throw new Error(`quick_check failed: ${file}`); } finally { db.close(); }
}
export function verifySnapshot(dir) {
  const directory = fs.lstatSync(dir);
  if (!directory.isDirectory() || directory.isSymbolicLink()) throw new Error('invalid backup directory');
  const manifestPath = path.join(dir, 'backup-manifest.json');
  const manifestInfo = fs.lstatSync(manifestPath);
  if (!manifestInfo.isFile() || manifestInfo.isSymbolicLink()) throw new Error('invalid backup manifest');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  if (manifest.verified !== true || !Array.isArray(manifest.files) || !manifest.files.some(file => typeof file?.name === 'string' && /\.sqlite$/i.test(file.name))) throw new Error('backup not verified: no SQLite database');
  const seen = new Set();
  for (const file of manifest.files) {
    if (typeof file?.name !== 'string' || !/^[^\\/:*?"<>|]+\.(sqlite|json)$/i.test(file.name) || file.name.toLowerCase() === 'backup-manifest.json' || seen.has(file.name.toLowerCase())) throw new Error('invalid backup file name');
    seen.add(file.name.toLowerCase());
    const src = path.join(dir, file.name); const stat = fs.lstatSync(src);
    if (!stat.isFile() || stat.isSymbolicLink() || !Number.isSafeInteger(file.bytes) || stat.size !== file.bytes || digest(src) !== file.sha256) throw new Error(`backup checksum invalid: ${file.name}`);
    if (/\.sqlite$/i.test(file.name)) checkDb(src);
  }
  return manifest;
}
function list(daily) {
  if (!fs.existsSync(daily)) return [];
  return fs.readdirSync(daily, { withFileTypes: true }).filter(e => e.isDirectory() && /^\d{4}-\d{2}-\d{2}_\d{4}$/.test(e.name)).map(e => {
    const dir = path.join(daily, e.name);
    try { const manifest = verifySnapshot(dir); return { Name: e.name, Path: dir, Valid: true, Bytes: manifest.files.reduce((sum, f) => sum + f.bytes, 0) }; }
    catch { return { Name: e.name, Path: dir, Valid: false, Bytes: 0 }; }
  }).sort((a, b) => b.Name.localeCompare(a.Name));
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv[2] === 'list') console.log(JSON.stringify(list(process.argv[3])));
    else if (process.argv[2] === 'verify') { verifySnapshot(process.argv[3]); console.log('verified'); }
    else throw new Error('invalid verification command');
  } catch (error) { console.error(`backup invalid: ${error.message}`); process.exitCode = 1; }
}
