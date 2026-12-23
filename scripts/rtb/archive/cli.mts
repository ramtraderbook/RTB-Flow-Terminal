import { closeSync, constants, existsSync, fstatSync, lstatSync, mkdirSync, openSync, readdirSync, realpathSync, writeSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { DAY_MS } from '../../../src/rtb/archive/build-tiles.mts';
import { createCryptoHftReaders, listDepthDays, listLiquidationDays, lowerCurrentProcessPriority } from '../../../src/rtb/archive/cryptohft-reader.mts';
import { importCryptoHft } from '../../../src/rtb/archive/cryptohft-import.mts';
import { checkOrderflowArchive, formatOrderflowCheck } from '../../../src/rtb/archive/orderflow-check.mts';
import { AGGTRADES_ALLOWED_DATES, AGGTRADES_ALLOWED_DAYS, dryRunAggTradesDay, importAggTrades } from '../../../src/rtb/archive/aggtrades-import.mts';
import { openFlowDepth, openTerminalBackup, type SqliteDepthSource } from '../../../src/rtb/archive/depth-sources.mts';
import { heatmapArchiveDir, orderflowArchiveDir, readArchiveStatus, type PublishedArchive } from '../../../src/rtb/archive/location.mts';
import { archivedInputDays, assertSafeWriterRoot, publishArchive, utcDay, withArchiveLock, writeDaily, type DailyKind } from '../../../src/rtb/archive/publish.mts';
import { assertOutsideReadOnly, assertSafeTempDirs, assertSafeWriteTarget, canonicalPath, containsPath, setReadOnlyRoots } from '../../../src/rtb/archive/read-only-guard.mts';
import type { HistoryColumn } from '../../../src/shared/history-hour.ts';
import { RETENTION_MS } from '../../../src/shared/recorder.ts';
import { mergeTerminalDay, ORDER_SECTIONS, TERMINAL_ORDERFLOW_PROVENANCE } from '../../../src/rtb/orderflow/day.mts';
import { orderDays, publishOrderflow, readOrderDay, writeOrderDay } from '../../../src/rtb/orderflow/publish.mts';
import { openTerminalOrderflow } from '../../../src/rtb/orderflow/terminal.mts';

process.env.PYTHONDONTWRITEBYTECODE = '1';
const args = process.argv.slice(2);
const command = args.shift(), repo = resolve(args.shift() ?? process.cwd());
const root = heatmapArchiveDir(repo), orderRoot = orderflowArchiveDir(repo);
const backupRoot = resolve(repo, process.env.RTB_BACKUP_DIR || 'data/backups');
const logRoot = resolve(repo, process.env.RTB_LOG_DIR || 'data/logs');
const NAME = /^\d{4}-\d{2}-\d{2}_\d{4}$/;
let dryRunOnly = false, writesAllowed = false;

function currentLogFile(now = new Date()): string {
  const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  return join(logRoot, `rtb-live-${date}.log`);
}
function isMissingPath(error: unknown): boolean {
  return error instanceof Error && 'code' in error && (error.code === 'ENOENT' || error.code === 'ENOTDIR');
}
function assertLogFileSafe(file: string, sourceRoots: readonly string[]): void {
  assertSafeWriteTarget('RTB_LOG_DIR', logRoot, { roots: sourceRoots, directory: true, allowSymlink: true });
  assertSafeWriteTarget('RTB_LOG_DIR log file', file, { roots: sourceRoots });
  let info;
  try { info = lstatSync(file); }
  catch (error) { if (isMissingPath(error)) return; throw error; }
  if (!info.isFile()) throw new Error('RTB_LOG_DIR log file must be a regular file');
}
function appendLog(text: string): void {
  const now = new Date(), file = currentLogFile(now), line = `[${now.toISOString()}] rtb archive: ${text}\n`;
  const sourceRoots = configuredReadOnlyRoots();
  assertLogFileSafe(file, sourceRoots);
  mkdirSync(logRoot, { recursive: true });
  assertLogFileSafe(file, sourceRoots);
  let fd: number | undefined;
  try {
    try { fd = openSync(file, 'wx'); }
    catch (error) {
      if (!(error && typeof error === 'object' && 'code' in error && error.code === 'EEXIST')) throw error;
      assertLogFileSafe(file, sourceRoots);
      const noFollow = typeof constants.O_NOFOLLOW === 'number' ? constants.O_NOFOLLOW : 0;
      fd = openSync(file, constants.O_WRONLY | constants.O_APPEND | noFollow);
    }
    assertLogFileSafe(file, sourceRoots);
    const info = fstatSync(fd);
    if (!info.isFile()) throw new Error('RTB_LOG_DIR log file must be a regular file');
    if (info.nlink > 1) throw new Error('RTB_LOG_DIR log file must not be a hard link');
    writeSync(fd, line);
  } finally { if (fd !== undefined) closeSync(fd); }
}
function log(text: string): void {
  if (!writesAllowed) return;
  try { appendLog(text); }
  catch (error) {
    console.error(`rtb archive: unsafe log destination: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
    throw error;
  }
}

function configuredReadOnlyRoots(): string[] {
  const roots: string[] = [];
  const l2 = process.env.RTB_CRYPTOHFT_L2_ROOT?.trim(), liquidations = process.env.RTB_FLOW_LIQUIDATIONS_DIR?.trim();
  const aggTrades = process.env.RTB_FLOW_AGGTRADES_DIR?.trim(), flowDb = process.env.RTB_FLOW_DEPTH_DB?.trim();
  if (l2) roots.push(resolve(repo, l2));
  if (liquidations) {
    const liquidationsRoot = resolve(repo, liquidations);
    roots.push(liquidationsRoot, join(dirname(liquidationsRoot), 'aggTrades'));
  }
  if (aggTrades) roots.push(resolve(repo, aggTrades));
  if (flowDb && flowDb !== ':memory:') {
    const configured = resolve(repo, flowDb), real = canonicalPath(configured);
    roots.push(dirname(configured), configured, real, dirname(real));
  }
  roots.push(resolve('D:/RTB-Flow'));
  return roots;
}
function assertSeparateArchive(path: string, other: string): void {
  const archive = canonicalPath(path);
  const history = process.env.HISTORY_DB?.trim(), data = process.env.RTB_DATA_DIR?.trim();
  const forbidden = [join(repo, 'data/runtime'), backupRoot, other, ...(history && history !== ':memory:' ? [dirname(resolve(repo, history))] : []),
    ...(data ? [resolve(repo, data)] : []), ...configuredReadOnlyRoots()];
  for (const dir of forbidden.map(canonicalPath)) {
    if (containsPath(dir, archive) || containsPath(archive, dir)) throw new Error('RTB_ARCHIVE_DIR must be separate from the recorder, backup and read-only source directories');
  }
}
function validateWriteDestinations(): void {
  const sourceRoots = configuredReadOnlyRoots();
  setReadOnlyRoots(sourceRoots);
  assertSafeTempDirs(sourceRoots);
  const destinations: [string, string][] = [
    ['RTB_ARCHIVE_DIR', root], ['RTB_ARCHIVE_DIR days', join(root, 'days')], ['RTB_ARCHIVE_DIR snapshots', join(root, 'snapshots')],
    ['RTB_ORDERFLOW_ARCHIVE_DIR', orderRoot], ['RTB_ORDERFLOW_ARCHIVE_DIR days', join(orderRoot, 'days')],
    ['RTB_ORDERFLOW_ARCHIVE_DIR snapshots', join(orderRoot, 'snapshots')], ['RTB_LOG_DIR', logRoot],
  ];
  for (const [label, path] of destinations) assertSafeWriteTarget(label, path, { roots: sourceRoots, directory: true, allowSymlink: true });
  assertSeparateArchive(root, orderRoot);
  assertSeparateArchive(orderRoot, root);
  assertLogFileSafe(currentLogFile(), sourceRoots);
  assertSafeWriterRoot(root, sourceRoots);
  assertSafeWriterRoot(orderRoot, sourceRoots);
}

function validateArchiveDestination(label: string, archiveRoot: string, otherRoot: string, sourceRoots: readonly string[]): void {
  assertSafeTempDirs(sourceRoots);
  const destinations: [string, string][] = [
    [label, archiveRoot], [`${label} days`, join(archiveRoot, 'days')], [`${label} snapshots`, join(archiveRoot, 'snapshots')],
  ];
  for (const [name, path] of destinations) assertSafeWriteTarget(name, path, { roots: sourceRoots, directory: true, allowSymlink: true });
  assertSeparateArchive(archiveRoot, otherRoot);
  assertSafeWriterRoot(archiveRoot, sourceRoots);
}

function report(summary: PublishedArchive | null, label = 'Heatmap archive'): string {
  if (!summary) return `${label}: none`;
  const bytes = summary.inputBytes + summary.tileBytes;
  return `${label}: ${summary.first}\u2192${summary.last}, ${(bytes / (1 << 20)).toFixed(2)} MiB`;
}

function verifiedBackup(named?: string): { path: string; history?: string; created: number } {
  const daily = join(backupRoot, 'daily');
  const name = named ?? readdirSync(daily, { withFileTypes: true }).filter(x => x.isDirectory() && NAME.test(x.name)).map(x => x.name).sort().at(-1);
  if (!name || basename(name) !== name || !NAME.test(name)) throw new Error('No completed nightly backup found');
  const path = join(daily, name);
  // Reuse the production backup verifier (checksum + SQLite quick_check on immutable backup copies).
  const verifier = createRequire(import.meta.url)(join(repo, 'scripts', 'rtb', 'snapshot-verify.mjs')) as { verifySnapshot(path: string): unknown };
  const manifest = verifier.verifySnapshot(path) as { createdAt?: unknown; files?: { name?: unknown }[] };
  const created = typeof manifest.createdAt === 'string' ? Date.parse(manifest.createdAt) : NaN;
  if (!Number.isFinite(created) || !manifest.files?.some(file => file.name === 'depth-v2.sqlite')) throw new Error('Verified backup has no Terminal depth store');
  return { path: join(path, 'depth-v2.sqlite'), ...(manifest.files?.some(file => file.name === 'history.sqlite') ? { history: join(path, 'history.sqlite') } : {}), created };
}

const UTC_DAY_SETTLE_MS = 2 * 3_600_000;
const settledEnd = (at: number) => Math.floor((at - UTC_DAY_SETTLE_MS) / DAY_MS) * DAY_MS;
const terminalStart = (at: number) => Math.ceil((at - RETENTION_MS) / DAY_MS) * DAY_MS;

function ingest(db: SqliteDepthSource, kind: DailyKind, at: number, days: number, minDay: number): void {
  try {
    const present = archivedInputDays(root, kind), books = db.books();
    const end = settledEnd(at), start = kind === 'terminal' ? terminalStart(at) : end - days * DAY_MS;
    for (let day = Math.max(start, minDay); day < end; day += DAY_MS) {
      if (present.has(day) || !db.observedSlots(day, day + DAY_MS, books)) continue;
      const rows: HistoryColumn[] = [];
      for (const book of books) for (const row of db.read(book, day, day + DAY_MS)) rows.push(row);
      if (!rows.length) continue;
      const input = writeDaily(root, day, kind, rows);
      const line = `${utcDay(day)} ${kind}: ${rows.length} observed minutes, ${input.bytes} bytes exact daily input`;
      log(line); console.log(line);
    }
  } finally { db.close(); }
}

function ingestOrderflow(backup: { path: string; history?: string; created: number }, maxDays?: number): PublishedArchive | null {
  return withArchiveLock(orderRoot, () => {
    const db = openTerminalOrderflow(backup.path, backup.history);
    try {
      const previous = readArchiveStatus(orderRoot), seen = orderDays(orderRoot);
      const end = settledEnd(backup.created);
      const minDay = previous && maxDays !== undefined ? Date.parse(previous.last) - (maxDays - 1) * DAY_MS : -Infinity;
      // Daily inputs are immutable across metrics; do not freeze a day pruned by the shortest retention even if it still holds OI.
      for (let day = Math.max(terminalStart(backup.created), minDay); day < end; day += DAY_MS) {
        const date = utcDay(day);
        try {
          let existing: ReturnType<typeof readOrderDay> = null;
          if (seen.has(day)) {
            // Read the existing input before the backup: an already Terminal-archived day never needs its Terminal payload touched.
            existing = readOrderDay(orderRoot, day);
            if (existing?.provenance.includes(TERMINAL_ORDERFLOW_PROVENANCE)) continue;
            if (!existing) throw new Error(`predecessor input for ${date} cannot be read or validated`);
          }
          const input = db.read(day);
          if (!ORDER_SECTIONS.some(k => input[k].length)) continue;
          let next = input, composed = false;
          if (existing) {
            // Start from the archived day and merge Terminal records over it: Terminal wins per minute, archived metrics remain.
            next = mergeTerminalDay(existing, input);
            composed = true;
          }
          const bytes = writeOrderDay(orderRoot, next, composed ? { replace: true } : {});
          const line = `${date} order flow: ${ORDER_SECTIONS.map(k => `${k}=${next[k].length}`).join(', ')}, ${bytes} bytes exact daily input${composed ? ' (composed with imported liquidations)' : ''}`;
          log(line); console.log(line);
        } catch (error) {
          process.exitCode = 1;
          const line = `${date} order flow: failed: ${error instanceof Error ? error.message : String(error)}`;
          console.error(line);
          try { log(line); } catch { /* one bad day must not stop later days or publication */ }
        }
      }
      return publishOrderflow(orderRoot, maxDays);
    } finally { db.close(); }
  }, { readOnlyRoots: configuredReadOnlyRoots() });
}

try {
  if (command === 'status' && !args.length) {
    console.log(report(readArchiveStatus(root)));
    console.log(report(readArchiveStatus(orderRoot), 'Order-flow archive'));
  }
  else if (command === 'archive') {
    let backupName: string | undefined, flow = false, crypto = false, aggtrades = false, dryRun = false, checkOrderflow = false, fromValue: string | undefined, toValue: string | undefined;
    while (args.length) {
      const arg = args.shift()!;
      if (arg === '--backup') { if (backupName !== undefined || !args.length) throw new Error('Invalid archive arguments'); backupName = args.shift()!; }
      else if (arg === '--import-flow-data') { if (flow) throw new Error('Invalid archive arguments'); flow = true; }
      else if (arg === '--import-cryptohft') { if (crypto) throw new Error('Invalid archive arguments'); crypto = true; }
      else if (arg === '--import-aggtrades') { if (aggtrades) throw new Error('Invalid archive arguments'); aggtrades = true; }
      else if (arg === '--check-orderflow') { if (checkOrderflow) throw new Error('Invalid archive arguments'); checkOrderflow = true; }
      else if (arg === '--dry-run') { if (dryRun) throw new Error('Invalid archive arguments'); dryRun = true; }
      else if (arg === '--from' || arg === '--to') {
        if (!args.length) throw new Error('Invalid archive arguments');
        const value = args.shift()!;
        if (arg === '--from') { if (fromValue !== undefined) throw new Error('Invalid archive arguments'); fromValue = value; }
        else { if (toValue !== undefined) throw new Error('Invalid archive arguments'); toValue = value; }
      } else if (arg.startsWith('--from=') || arg.startsWith('--to=')) {
        const value = arg.slice(arg.indexOf('=') + 1);
        if (arg.startsWith('--from=')) { if (fromValue !== undefined) throw new Error('Invalid archive arguments'); fromValue = value; }
        else { if (toValue !== undefined) throw new Error('Invalid archive arguments'); toValue = value; }
      } else throw new Error('Invalid archive arguments');
    }
    const configured = process.env.RTB_ARCHIVE_MAX_DAYS?.trim(), maxDays = configured ? Number(configured) : undefined;
    if (maxDays !== undefined && (!Number.isSafeInteger(maxDays) || maxDays < 1)) throw new Error('RTB_ARCHIVE_MAX_DAYS must be a positive whole number');
    const modes = [flow, crypto, aggtrades].filter(Boolean).length;
    if (checkOrderflow) {
      if (modes > 0 || backupName !== undefined || dryRun || fromValue !== undefined || toValue !== undefined) {
        throw new Error('Use --check-orderflow on its own');
      }
      const python = process.env.RTB_CRYPTOHFT_PYTHON?.trim() || 'python';
      try { lowerCurrentProcessPriority(python); } catch { /* best effort: read-only check needs no Python */ }
      const result = checkOrderflowArchive(orderRoot, maxDays === undefined ? {} : { maxDays });
      for (const line of formatOrderflowCheck(result)) console.log(line);
      if (result.status !== 'complete') process.exitCode = 1;
    } else {
    if (modes > 1 || (backupName !== undefined && modes > 0)) throw new Error('Use one archive import option on its own');
    if (dryRun && !aggtrades) throw new Error('Use --dry-run only with --import-aggtrades');
    if (dryRun) dryRunOnly = true;
    if ((fromValue !== undefined || toValue !== undefined) && !crypto && !aggtrades) throw new Error('Use -From/-To with -ImportCryptoHft or -ImportAggTrades');
    if (crypto || aggtrades) validateWriteDestinations();
    else {
      const sourceRoots = configuredReadOnlyRoots();
      setReadOnlyRoots(sourceRoots);
    }
    writesAllowed = !dryRunOnly;
    if (crypto) {
      const l2Raw = process.env.RTB_CRYPTOHFT_L2_ROOT?.trim(), liquidationsRaw = process.env.RTB_FLOW_LIQUIDATIONS_DIR?.trim();
      if (!l2Raw || !liquidationsRaw) throw new Error('Set RTB_CRYPTOHFT_L2_ROOT and RTB_FLOW_LIQUIDATIONS_DIR before using -ImportCryptoHft');
      const l2Root = resolve(repo, l2Raw), liquidationsDir = resolve(repo, liquidationsRaw);
      if (!existsSync(l2Root)) throw new Error('RTB_CRYPTOHFT_L2_ROOT does not exist');
      if (!existsSync(liquidationsDir)) throw new Error('RTB_FLOW_LIQUIDATIONS_DIR does not exist');
      const readOnlyRoots = configuredReadOnlyRoots();
      for (const [label, path] of [['RTB_ARCHIVE_DIR', root], ['RTB_ORDERFLOW_ARCHIVE_DIR', orderRoot], ['RTB_LOG_DIR', logRoot]] as const) assertOutsideReadOnly(label, path, readOnlyRoots);
      assertSeparateArchive(root, orderRoot);
      assertSeparateArchive(orderRoot, root);
      const parseDate = (value: string, label: string): number => {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error(`Invalid ${label} date: ${value}`);
        const ms = Date.parse(`${value}T00:00:00Z`);
        if (!Number.isFinite(ms) || utcDay(ms) !== value) throw new Error(`Invalid ${label} date: ${value}`);
        return ms;
      };
      const fromMs = fromValue === undefined ? undefined : parseDate(fromValue, '-From');
      const toMs = toValue === undefined ? undefined : parseDate(toValue, '-To');
      if (fromMs !== undefined && toMs !== undefined && fromMs > toMs) throw new Error('-From must not be after -To');
      const now = Date.now();
      if (fromMs !== undefined && fromMs + DAY_MS > now) throw new Error('Cannot import the active or future UTC day');
      if (toMs !== undefined && toMs + DAY_MS > now) throw new Error('Cannot import the active or future UTC day');
      const python = process.env.RTB_CRYPTOHFT_PYTHON?.trim() || 'python';
      lowerCurrentProcessPriority(python);
      const depthDays = listDepthDays(l2Root, fromMs, toMs, now);
      const liquidationDays = listLiquidationDays(liquidationsDir, fromMs, toMs, now);
      const readers = createCryptoHftReaders({ python, l2Root, liquidationsDir });
      const writeLog = (line: string): void => { console.log(line); log(line); };
      const result = await importCryptoHft({ heatmapRoot: root, orderflowRoot: orderRoot, depthDays, liquidationDays, readers, maxDays, log: writeLog, readOnlyRoots });
      for (const line of [report(result.heatmap, 'Heatmap archive'), report(result.orderflow, 'Order-flow archive')]) { console.log(line); log(line); }
      const hint = 'Hint: the live server must run the new build before and after the import (npm run build, then rtb restart).';
      console.log(hint); log(hint);
      if (result.failed > 0) {
        process.exitCode = 1;
        const line = `CryptoHFT import: ${result.failed} failed day(s); rerun -ImportCryptoHft to retry`;
        console.error(line); log(line);
      }
    } else if (aggtrades) {
      const aggRaw = process.env.RTB_FLOW_AGGTRADES_DIR?.trim(), liqRaw = process.env.RTB_FLOW_LIQUIDATIONS_DIR?.trim();
      let aggTradesDir: string;
      if (aggRaw) aggTradesDir = resolve(repo, aggRaw);
      else if (liqRaw) aggTradesDir = join(dirname(resolve(repo, liqRaw)), 'aggTrades');
      else throw new Error('Set RTB_FLOW_AGGTRADES_DIR (or RTB_FLOW_LIQUIDATIONS_DIR for the sibling aggTrades directory) before using -ImportAggTrades');
      if (!existsSync(aggTradesDir)) throw new Error('RTB_FLOW_AGGTRADES_DIR does not exist');
      const readOnlyRoots = [...configuredReadOnlyRoots(), aggTradesDir];
      for (const [label, path] of [['RTB_ORDERFLOW_ARCHIVE_DIR', orderRoot], ['RTB_ARCHIVE_DIR', root], ['RTB_LOG_DIR', logRoot]] as const) {
        assertOutsideReadOnly(label, path, readOnlyRoots);
      }
      assertSeparateArchive(orderRoot, root);
      assertSeparateArchive(root, orderRoot);
      const parseDate = (value: string, label: string): number => {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error(`Invalid ${label} date: ${value}`);
        const ms = Date.parse(`${value}T00:00:00Z`);
        if (!Number.isFinite(ms) || utcDay(ms) !== value) throw new Error(`Invalid ${label} date: ${value}`);
        return ms;
      };
      const fromMs = fromValue === undefined ? undefined : parseDate(fromValue, '-From');
      const toMs = toValue === undefined ? undefined : parseDate(toValue, '-To');
      if (fromMs !== undefined && toMs !== undefined && fromMs > toMs) throw new Error('-From must not be after -To');
      if ((fromMs !== undefined && !AGGTRADES_ALLOWED_DAYS.includes(fromMs)) || (toMs !== undefined && !AGGTRADES_ALLOWED_DAYS.includes(toMs))) {
        throw new Error(`AggTrades import refuses dates outside the explicit allow-list (${AGGTRADES_ALLOWED_DATES.join(', ')})`);
      }
      const days = AGGTRADES_ALLOWED_DAYS.filter(day => (fromMs === undefined || day >= fromMs) && (toMs === undefined || day <= toMs));
      const now = Date.now();
      for (const day of days) if (day + DAY_MS > now) throw new Error(`Cannot import the active or future UTC day ${utcDay(day)}`);
      const python = process.env.RTB_CRYPTOHFT_PYTHON?.trim() || 'python';
      try { lowerCurrentProcessPriority(python); }
      catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (!/ENOENT|not found/i.test(message)) throw error;
        // A missing Python executable is reported by the aggTrades reader itself with its clear spawn error.
      }
      const timeoutRaw = process.env.RTB_AGGTRADES_TIMEOUT_MS?.trim();
      const readTimeoutMs = timeoutRaw ? Number(timeoutRaw) : undefined;
      if (readTimeoutMs !== undefined && (!(readTimeoutMs > 0) || !Number.isFinite(readTimeoutMs))) {
        throw new Error('RTB_AGGTRADES_TIMEOUT_MS must be a positive number of milliseconds');
      }
      setReadOnlyRoots(readOnlyRoots);
      assertSafeTempDirs(readOnlyRoots);
      if (dryRun) {
        for (const day of days) {
          const r = await dryRunAggTradesDay({ python, aggTradesDir, day, ...(readTimeoutMs !== undefined ? { timeoutMs: readTimeoutMs } : {}) });
          console.log(`aggTrades dry-run ${r.day}: trades=${r.trades} footprintMinutes=${r.footprintMinutes} footprintBins=${r.footprintBins} footprintStep=${r.footprintStep} flowMinutes=${r.flowMinutes} prints=${r.prints} coverageRows=${r.coverageRows} sourceBytes=${r.sourceBytes} inputBytes=${r.inputBytes} deliveryFiles=${r.deliveryFiles} deliveryBytes=${r.deliveryBytes} elapsedMs=${r.elapsedMs}`);
        }
      } else {
        const writeLog = (line: string): void => { console.log(line); log(line); };
        const result = await importAggTrades({ orderflowRoot: orderRoot, aggTradesDir, days, python, maxDays, log: writeLog, readOnlyRoots,
          ...(readTimeoutMs !== undefined ? { readTimeoutMs } : {}) });
        const line = report(result.published, 'Order-flow archive');
        console.log(line); log(line);
        const retentionSkipped = result.skipped.filter(item => /RTB_ARCHIVE_MAX_DAYS/.test(item.reason));
        if (retentionSkipped.length) {
          const retentionLine = `aggTrades retention: skipped ${retentionSkipped.map(item => item.day).join(', ')} (outside RTB_ARCHIVE_MAX_DAYS retention)`;
          console.log(retentionLine); log(retentionLine);
        }
        const hint = 'Hint: the live server must run the new build before and after the import (npm run build, then rtb restart).';
        console.log(hint); log(hint);
        if (result.failed.length) {
          process.exitCode = 1;
          const details = result.failed.map(item => `${item.day}: ${item.reason}`).join('; ');
          const failedLine = `aggTrades import: ${result.failed.length} failed day(s) (${details}); rerun -ImportAggTrades to retry`;
          console.error(failedLine); log(failedLine);
        }
      }
    } else {
      const flowPath = process.env.RTB_FLOW_DEPTH_DB?.trim();
      if (flow && !flowPath) throw new Error('Set RTB_FLOW_DEPTH_DB before using -ImportFlowData');
      const sourceRoots = configuredReadOnlyRoots();
      const backup = verifiedBackup(backupName);
      const edge = terminalStart(backup.created);
      if (edge > backup.created - RETENTION_MS) {
        const line = `${utcDay(edge - DAY_MS)}: skipped partial retention edge for new Terminal inputs`;
        console.log(line);
        try { log(line); } catch { /* publication reports log failures separately */ }
      }
      const attempt = (label: string, validate: () => void, publish: () => PublishedArchive | null): void => {
        try {
          validate();
          const line = report(publish(), label);
          console.log(line); log(line);
        } catch (error) {
          process.exitCode = 1;
          const line = `${label}: failed: ${error instanceof Error ? error.message : String(error)}`;
          console.error(line);
          try { log(line); } catch { /* a failed log must not prevent the other archive from running */ }
        }
      };
      attempt('Heatmap archive', () => validateArchiveDestination('RTB_ARCHIVE_DIR', root, orderRoot, sourceRoots), () => withArchiveLock(root, () => {
        const previous = readArchiveStatus(root);
        const minDay = previous && maxDays !== undefined ? Date.parse(previous.last) - (maxDays - 1) * DAY_MS : -Infinity;
        ingest(openTerminalBackup(backup.path), 'terminal', backup.created, 8, minDay);
        if (flow && flowPath) ingest(openFlowDepth(resolve(repo, flowPath)), 'flow', Date.now(), 14, minDay);
        return publishArchive(root, maxDays);
      }, { readOnlyRoots: configuredReadOnlyRoots() }));
      attempt('Order-flow archive', () => validateArchiveDestination('RTB_ORDERFLOW_ARCHIVE_DIR', orderRoot, root, sourceRoots), () => ingestOrderflow(backup, maxDays));
    }
    }
  } else throw new Error('Usage: archive CLI <archive|status> <repo> [--backup name|--check-orderflow|--import-flow-data|--import-cryptohft|--import-aggtrades [--dry-run]]');
} catch (error) {
  const text = error instanceof Error ? error.message : String(error);
  if (writesAllowed && command === 'archive' && !dryRunOnly) { try { log(`failed: ${text}`); } catch { /* retain the original failure */ } }
  console.error(`rtb archive: ${text}`);
  process.exitCode = 1;
}
