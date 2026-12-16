// Online daily snapshots. All paths default to the repository; overrides are for
// isolated operation and tests. The recorder itself is never stopped here.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { resolveDataDir } from './launch.mjs';
import { digest, checkDb, verifySnapshot } from './snapshot-verify.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const dataDir = process.env.RTB_DATA_DIR ? path.resolve(process.env.RTB_DATA_DIR) : resolveDataDir(repo, process.env.HISTORY_DB);
const backupRoot = path.resolve(process.env.RTB_BACKUP_DIR || path.join(repo, 'data', 'backups'));
const logDir = path.resolve(process.env.RTB_LOG_DIR || path.join(repo, 'data', 'logs'));
const daily = path.join(backupRoot, 'daily');
const now = new Date();
const pad = n => String(n).padStart(2, '0');
const day = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
const name = `${day}_${pad(now.getHours())}${pad(now.getMinutes())}`;
const partial = path.join(daily, `${name}.partial`);
const final = path.join(daily, name);
const started = Date.now();
let ownsPartial = false;

function log(message) {
  fs.mkdirSync(logDir, { recursive: true });
  fs.appendFileSync(path.join(logDir, `rtb-live-${day}.log`), `[${new Date().toISOString()}] rtb backup: ${message}\n`);
}
async function snapshot(source, dest) {
  for (let attempt = 0; ; attempt++) {
    let db;
    try {
      db = new DatabaseSync(source, { readOnly: true });
      db.exec(`VACUUM INTO '${dest.replaceAll("'", "''")}'`);
      break;
    } catch (error) {
      if (attempt >= 5 || !/SQLITE_BUSY|SQLITE_LOCKED|\bbusy\b|\blocked\b/i.test(`${error.code} ${error.message}`)) throw error;
      // A failed VACUUM can leave a destination. Remove only our own partial copy.
      if (fs.existsSync(dest)) fs.unlinkSync(dest);
      await new Promise(resolve => setTimeout(resolve, 200 * 2 ** attempt));
    } finally { db?.close(); }
  }
  checkDb(dest);
}
function retain() {
  const completed = fs.readdirSync(daily, { withFileTypes: true }).filter(entry => entry.isDirectory() && /^\d{4}-\d{2}-\d{2}_\d{4}$/.test(entry.name)).filter(entry => {
    try { verifySnapshot(path.join(daily, entry.name)); return true; } catch { return false; }
  }).map(entry => entry.name).sort().reverse();
  for (const old of completed.slice(3)) fs.rmSync(path.join(daily, old), { recursive: true });
}
async function main() {
  const entries = fs.readdirSync(dataDir, { withFileTypes: true });
  const files = entries.filter(e => e.isFile() && (/\.sqlite$/i.test(e.name) || /\.json$/i.test(e.name))).map(e => e.name).sort();
  if (!files.some(file => /\.sqlite$/i.test(file))) throw new Error('no SQLite database in data directory');
  const size = entries.filter(e => e.isFile()).reduce((sum, e) => sum + fs.statSync(path.join(dataDir, e.name)).size, 0);
  fs.mkdirSync(daily, { recursive: true });
  const stat = fs.statfsSync(daily);
  const actualFree = Number(stat.bavail) * Number(stat.bsize);
  const testFree = process.env.RTB_TEST_FREE_BYTES;
  const free = testFree === undefined ? actualFree : Math.min(actualFree, Number(testFree));
  if (!Number.isFinite(free) || free < size * 3) throw new Error(`insufficient free disk space: ${free} bytes available, ${size * 3} required`);
  if (fs.existsSync(final)) throw new Error(`backup already exists: ${name}`);
  fs.mkdirSync(partial); ownsPartial = true;
  const manifest = { verified: true, createdAt: now.toISOString(), files: [] };
  for (const file of files) {
    const source = path.join(dataDir, file), dest = path.join(partial, file);
    if (/\.sqlite$/i.test(file)) await snapshot(source, dest);
    else fs.copyFileSync(source, dest, fs.constants.COPYFILE_EXCL);
    manifest.files.push({ name: file, bytes: fs.statSync(dest).size, sha256: digest(dest) });
  }
  fs.writeFileSync(path.join(partial, 'backup-manifest.json'), JSON.stringify(manifest, null, 2) + '\n', { flag: 'wx' });
  verifySnapshot(partial);
  fs.renameSync(partial, final); ownsPartial = false;
  retain();
  const copied = manifest.files.reduce((sum, file) => sum + file.bytes, 0);
  const message = `verified ${name}: ${copied} bytes, source ${size} bytes, duration ${((Date.now() - started) / 1000).toFixed(2)}s`;
  log(message); console.log(message);
}
main().catch(error => {
  if (ownsPartial) { try { fs.rmSync(partial, { recursive: true }); } catch (cleanup) { console.error(`partial cleanup failed: ${cleanup.message}`); } }
  const message = `failed: ${error.message}`;
  try { log(message); } catch (logging) { console.error(`backup log failed: ${logging.message}`); }
  console.error(message); process.exitCode = 1;
});
