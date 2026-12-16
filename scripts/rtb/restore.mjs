// File phase of restore. The launcher's data-directory lock stays held until
// either the verified copy is in place or every original file is put back.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { acquireInstanceLock, resolveDataDir } from './launch.mjs';
import { verifySnapshot, digest, checkDb } from './snapshot-verify.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const data = process.env.RTB_DATA_DIR ? path.resolve(process.env.RTB_DATA_DIR) : resolveDataDir(repo, process.env.HISTORY_DB);
const root = path.resolve(process.env.RTB_BACKUP_DIR || path.join(repo, 'data', 'backups'));
const name = process.argv[2] || '';
const daily = path.join(root, 'daily');
if (!/^\d{4}-\d{2}-\d{2}_\d{4}$/.test(name)) throw new Error('invalid backup name');
const source = path.join(daily, name);
async function restore() {
  let lock;
  try { lock = await acquireInstanceLock(data); } catch (error) {
    if (error.code === 'EADDRINUSE') throw new Error('server still running: data directory is locked');
    throw error;
  }
  try {
    const manifest = verifySnapshot(source);
    const entries = fs.readdirSync(data, { withFileTypes: true });
    if (entries.some(e => e.isSymbolicLink())) throw new Error('data contains a linked file');
    const files = entries.filter(e => e.isFile()).map(e => e.name);
    const temp = fs.realpathSync.native(os.tmpdir()) + path.sep;
    const testing = data.toLowerCase().startsWith(temp.toLowerCase()) && root.toLowerCase().startsWith(temp.toLowerCase());
    const marker = process.env.RTB_TEST_RESTORE_MARKER;
    if (testing && marker && path.resolve(marker).toLowerCase().startsWith(temp.toLowerCase())) {
      fs.writeFileSync(marker, 'locked', { flag: 'wx' });
      const delay = Math.min(5000, Math.max(0, Number(process.env.RTB_TEST_RESTORE_HOLD_MS) || 0));
      await new Promise(resolve => setTimeout(resolve, delay));
    }
    const before = path.join(root, `before-restore-${new Date().toISOString().replace(/[:.]/g, '-')}-${randomUUID()}`);
    fs.mkdirSync(before);
    const moved = [], copies = [];
    try {
      for (const file of files) { fs.renameSync(path.join(data, file), path.join(before, file)); moved.push(file); }
      let count = 0;
      for (const file of manifest.files) {
        copies.push(file.name);
        fs.copyFileSync(path.join(source, file.name), path.join(data, file.name), fs.constants.COPYFILE_EXCL);
        if (digest(path.join(data, file.name)) !== file.sha256) throw new Error(`restored checksum invalid: ${file.name}`);
        if (/\.sqlite$/i.test(file.name)) checkDb(path.join(data, file.name));
        if (testing && Number(process.env.RTB_TEST_RESTORE_FAIL_AFTER) === ++count) throw new Error('injected copy failure');
      }
      console.log(`Restored ${name}; previous data preserved in ${before}`);
    } catch (error) {
      const failures = [];
      let failedDir;
      for (const file of copies) {
        const copied = path.join(data, file);
        if (!fs.existsSync(copied)) continue;
        try { if (!failedDir) { failedDir = path.join(before, 'failed-restore'); fs.mkdirSync(failedDir); } fs.renameSync(copied, path.join(failedDir, file)); } catch (e) { failures.push(`preserve ${file}: ${e.message}`); }
      }
      for (const file of moved) {
        try { fs.renameSync(path.join(before, file), path.join(data, file)); } catch (e) { failures.push(`restore ${file}: ${e.message}`); }
      }
      throw new Error(`${error.message}; ${failures.length ? `rollback incomplete (${failures.join('; ')}); originals in ${before}` : `original files rolled back; preserved files in ${before}`}`);
    }
  } finally { await new Promise(resolve => lock.close(resolve)); }
}
restore().catch(error => { console.error(`Restore failed: ${error.message}`); process.exitCode = 1; });
