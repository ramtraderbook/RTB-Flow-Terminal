import { createRequire } from 'node:module';
import { readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';

// Read one completed day from the newest verified backup. No archive or database is written.
const roots = process.argv.slice(2);
if (roots.length !== 2) throw new Error('Usage: benchmark-orderflow.mts <daily-backups-dir> <YYYY-MM-DD>');
const root = resolve(roots[0]!), day = Date.parse(roots[1]!), DAY = 86_400_000;
if (!Number.isFinite(day) || new Date(day).toISOString().slice(0, 10) !== roots[1] || day + DAY > Date.now()) throw new Error('Expected a completed UTC day');
const latest = readdirSync(root, { withFileTypes: true }).filter(x => x.isDirectory() && /^\d{4}-\d{2}-\d{2}_\d{4}$/.test(x.name)).map(x => x.name).sort().at(-1);
if (!latest) throw new Error('No completed nightly backup found');
const dir = join(root, latest);
const verify = createRequire(import.meta.url)(join(process.cwd(), 'scripts/rtb/snapshot-verify.mjs')) as { verifySnapshot(path: string): { createdAt: string } };
const verified = verify.verifySnapshot(dir);
if (day + DAY > Date.parse(verified.createdAt)) throw new Error('Day is not completed in this backup');
const opts = { open: true, readOnly: true } as const;
const depth = new DatabaseSync(`${pathToFileURL(join(dir, 'depth-v2.sqlite')).href}?mode=ro&immutable=1`, opts);
const history = new DatabaseSync(`${pathToFileURL(join(dir, 'history.sqlite')).href}?mode=ro&immutable=1`, opts);
const datasets = [
  ['Footprint (rows + statistics)', depth, 'SELECT * FROM footprint_minutes WHERE t >= ? AND t < ?'],
  ['Flow (minute payload)', depth, 'SELECT * FROM flow_minutes WHERE t >= ? AND t < ?'],
  ['Large prints', depth, 'SELECT * FROM prints WHERE t >= ? AND t < ?'],
  ['Liquidations', depth, 'SELECT * FROM liquidations WHERE t >= ? AND t < ?'],
  ['Absorption groups', depth, 'SELECT * FROM absorption_groups WHERE t0 >= ? AND t0 < ?'],
  ['Absorption minute statistics', depth, 'SELECT * FROM absorption_minutes WHERE t >= ? AND t < ?'],
  ['Coverage (overlapping)', depth, 'SELECT * FROM coverage WHERE t1 > ? AND t0 < ?'],
  ['Open interest (all stored intervals)', history, 'SELECT * FROM oi_bars WHERE bucket_start >= ? AND bucket_end > ? AND bucket_end <= ?'],
] as const;
console.log(`Backup ${latest}; UTC ${roots[1]}; raw SQLite values serialized as lossless JSON (BLOBs in base64), gzip level 4. HLMX delivery files not included.`);
console.log('| Dataset | SQLite rows | JSON bytes | Gzip bytes |\n|---|---:|---:|---:|');
let count = 0, plain = 0, compressed = 0;
try {
  for (const [label, db, sql] of datasets) {
    const query = db.prepare(sql), rows = sql.includes('bucket_end') ? query.all(day - DAY, day, day + DAY) : query.all(day, day + DAY);
    function blob(_key: string, value: unknown): unknown { return value instanceof Uint8Array ? Buffer.from(value).toString('base64') : value; }
    const bytes = Buffer.from(JSON.stringify(rows, blob)), gzip = gzipSync(bytes, { level: 4 });
    console.log(`| ${label} | ${rows.length} | ${bytes.length} | ${gzip.length} |`);
    count += rows.length; plain += bytes.length; compressed += gzip.length;
  }
  console.log(`| **Total** | **${count}** | **${plain}** | **${compressed}** |`);
} finally { depth.close(); history.close(); }
