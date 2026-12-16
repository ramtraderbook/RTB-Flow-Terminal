// RTB Flow Terminal launcher: runs the same command as `npm run live` while it
// appends output to the daily log, watches data/rtb/stop.request for a stop
// request, and delivers a real console CTRL_C_EVENT (Node SIGINT) so the server
// closes its SQLite stores through its existing SIGINT shutdown path.
//
// Exported as runLauncher() so scripts/rtb/selftest-launch.mjs can prove this
// against a throwaway dummy Node process.
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { createHash } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const defaultRepoRoot = path.resolve(here, '..', '..');

function localDateStamp(now = new Date()) {
  const y = String(now.getFullYear());
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function removeIfOwned(file, expected) {
  try {
    if (fs.existsSync(file) && fs.readFileSync(file, 'utf8').trim() === String(expected)) fs.unlinkSync(file);
  } catch { /* best effort cleanup */ }
}

function removeQuietly(file) {
  try { fs.unlinkSync(file); } catch { /* missing is fine */ }
}

export function sendConsoleCtrlC(targetPid, onResult) {
  const script = [
    '$ErrorActionPreference = "Stop"',
    'try {',
    '$src = @"',
    'using System;',
    'using System.Runtime.InteropServices;',
    'public static class RtbConsole {',
    '  [DllImport("kernel32.dll", SetLastError = true)] public static extern bool FreeConsole();',
    '  [DllImport("kernel32.dll", SetLastError = true)] public static extern bool AttachConsole(uint dwProcessId);',
    '  [DllImport("kernel32.dll", SetLastError = true)] public static extern bool GenerateConsoleCtrlEvent(uint dwCtrlEvent, uint dwProcessGroupId);',
    '  [DllImport("kernel32.dll", SetLastError = true)] public static extern bool SetConsoleCtrlHandler(IntPtr HandlerRoutine, bool Add);',
    '}',
    '"@',
    'Add-Type -TypeDefinition $src',
    '[void][RtbConsole]::FreeConsole()',
    `if (-not [RtbConsole]::AttachConsole(${Number(targetPid)})) { [Console]::Error.WriteLine("AttachConsole failed error=" + [Runtime.InteropServices.Marshal]::GetLastWin32Error()); exit 2 }`,
    '[void][RtbConsole]::SetConsoleCtrlHandler([IntPtr]::Zero, $false)',
    'if (-not [RtbConsole]::GenerateConsoleCtrlEvent(0, 0)) { [Console]::Error.WriteLine("GenerateConsoleCtrlEvent failed error=" + [Runtime.InteropServices.Marshal]::GetLastWin32Error()); exit 3 }',
    'Start-Sleep -Milliseconds 100',
    'exit 0',
    '} catch { [Console]::Error.WriteLine($_.Exception.Message); exit 9 }',
  ].join('\n');
  if (process.platform === 'win32') {
    const encoded = Buffer.from(script, 'utf16le').toString('base64');
    const helper = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded], {
      windowsHide: true,
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    let errText = '';
    helper.stderr?.on('data', (chunk) => { errText += String(chunk); });
    helper.on('error', (error) => onResult?.(`helper spawn error: ${error && error.message ? error.message : String(error)}`));
    helper.on('exit', (code) => {
      // STATUS_CONTROL_C_EXIT (unsigned or signed): expected, the helper gets the Ctrl+C it sent.
      if (code === 0 || code === 3221225786 || code === -1073741510) return;
      if (onResult && (code !== 0 || errText.trim())) onResult(`helper exit ${String(code)}${errText.trim() ? ': ' + errText.trim() : ''}`);
    });
    return;
  }
  try { process.kill(Number(targetPid), 'SIGINT'); } catch { /* fallback timer */ }
}

function quoteWindowsArg(value) {
  const text = String(value);
  if (!/[\s"]/.test(text)) return text;
  return '"' + text.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, '$1$1') + '"';
}

export function resolveDataDir(cwd, history) {
  // Match main.mts: HISTORY_DB is resolved relative to the server's cwd.
  const configured = history || path.join(cwd, 'data', 'runtime', 'history.sqlite');
  const normalized = String(configured).trim();
  return normalized && normalized !== ':memory:'
    ? path.dirname(path.resolve(cwd, normalized))
    : path.join(cwd, 'data', 'runtime');
}

export function instancePipeName(dataDir) {
  // Resolve the nearest existing ancestor too: the data directory may not
  // exist until after the first launcher has already acquired its lock.
  let ancestor = path.resolve(dataDir);
  const suffix = [];
  while (!fs.existsSync(ancestor)) {
    const parent = path.dirname(ancestor);
    if (parent === ancestor) break;
    suffix.unshift(path.basename(ancestor));
    ancestor = parent;
  }
  const canonical = path.join(fs.realpathSync.native(ancestor), ...suffix);
  const hash = createHash('sha256').update(canonical.toLowerCase()).digest('hex').slice(0, 16);
  return `\\\\.\\pipe\\rtb-flow-terminal-${hash}`;
}

export async function acquireInstanceLock(dataDir) {
  const lock = net.createServer(socket => socket.destroy());
  await new Promise((resolve, reject) => {
    lock.once('error', reject);
    lock.listen(instancePipeName(dataDir), () => {
      lock.removeListener('error', reject);
      resolve();
    });
  });
  return lock;
}

export async function runLauncher(options = {}) {
  const repoRoot = options.repoRoot ?? defaultRepoRoot;
  const cwd = path.resolve(options.cwd ?? repoRoot);
  const history = options.env?.HISTORY_DB ?? process.env.HISTORY_DB;
  const dataDir = resolveDataDir(cwd, history);
  let lock;
  try {
    lock = await acquireInstanceLock(dataDir);
  } catch (error) {
    if (error.code !== 'EADDRINUSE') throw error;
    console.error(`RTB Flow Terminal is already running for ${dataDir}`);
    return { exitCode: 75 };
  }
  try {
    return await launchWithLock(options, repoRoot);
  } finally {
    await new Promise(resolve => lock.close(resolve));
  }
}

function launchWithLock(options, repoRoot) {
  const cwd = options.cwd ?? repoRoot;
  const clock = options.clock ?? (() => new Date());
  const entry = options.entry ?? path.join(repoRoot, 'build', 'tools', 'scripts', 'start-live.mjs');
  const nodeArgs = options.nodeArgs ?? ['--v8-pool-size=0', '--concurrent-marking-max-worker-num=0'];
  const hostScript = options.hostScript ?? path.join(here, 'host-server.ps1');
  const logFile = options.logFile ?? process.env.RTB_LOG_FILE ?? path.join(repoRoot, 'data', 'logs', `rtb-live-${localDateStamp(clock())}.log`);
  const dailyMatch = /^rtb-live-(\d{4}-\d{2}-\d{2})\.log$/i.exec(path.basename(logFile));
  const dailyLog = dailyMatch !== null;
  let logDate = dailyMatch?.[1] ?? localDateStamp(clock());
  const stateDir = options.stateDir ?? process.env.RTB_STATE_DIR ?? path.join(repoRoot, 'data', 'rtb');
  const stopFile = options.stopFile ?? process.env.RTB_STOP_FILE ?? path.join(stateDir, 'stop.request');
  const echo = options.echo ?? (process.env.RTB_ECHO === '1' || Boolean(process.stdout.isTTY));
  const stopTimeoutMs = Math.max(1000, Number(options.stopTimeoutMs ?? process.env.RTB_STOP_TIMEOUT_MS ?? 30000));
  const sendCtrlC = options.sendCtrlC ?? sendConsoleCtrlC;

  fs.mkdirSync(path.dirname(logFile), { recursive: true });
  fs.mkdirSync(stateDir, { recursive: true });
  // A stop file left behind by a previous forced shutdown must not stop this run.
  removeQuietly(stopFile);
  // Until the host records this server's identity, force-stop must fail closed.
  removeQuietly(path.join(stateDir, 'server.json'));
  removeQuietly(path.join(stateDir, 'last-exit.json'));

  let logFd = fs.openSync(logFile, 'a');
  const rotate = () => {
    const today = localDateStamp(clock());
    if (!dailyLog || today === logDate) return;
    const next = fs.openSync(path.join(path.dirname(logFile), `rtb-live-${today}.log`), 'a');
    fs.closeSync(logFd);
    logFd = next;
    logDate = today;
    // Use the startup retention function, including its date validation.
    const quote = value => "'" + value.replace(/'/g, "''") + "'";
    const script = `$ErrorActionPreference = 'Stop'; . ${quote(path.join(here, 'RtbLib.ps1'))}; Remove-RtbExpiredLogs -Directory ${quote(path.dirname(logFile))} -Today ([datetime]::ParseExact(${quote(today)}, 'yyyy-MM-dd', [Globalization.CultureInfo]::InvariantCulture))`;
    const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { encoding: 'utf8', windowsHide: true });
    if (result.status !== 0) fs.writeSync(logFd, `rtb launch: log retention failed: ${result.error?.message ?? result.stderr ?? result.status}\n`);
  };
  const appendLog = text => {
    try { rotate(); } catch { /* keep writing the current log and retry */ }
    try { fs.writeSync(logFd, text); } catch { /* log unavailable */ }
  };
  const launcherPidFile = path.join(stateDir, 'launcher.pid');
  const serverPidFile = path.join(stateDir, 'server.pid');
  const writeLog = (text) => {
    appendLog(text);
    if (echo) { try { process.stdout.write(text); } catch { /* console gone */ } }
  };
  const stamp = () => new Date().toISOString();
  const header = `[${stamp()}] rtb launch: starting ${process.execPath} ${[...nodeArgs, entry].join(' ')} (cwd ${cwd})\n`;
  writeLog(header);
  fs.writeFileSync(launcherPidFile, String(process.pid));
  fs.writeFileSync(serverPidFile, '');

  return new Promise((resolve) => {
    let finished = false;
    let stopRequested = false;
    let forceTimer = null;
    let stopWatch = null;

    const commandLine = [...nodeArgs, entry].join(' ');
    const argsText = [...nodeArgs, entry].map(quoteWindowsArg).join(' ');
    // The server is started through a tiny PowerShell host so the child's
    // Ctrl+C handling is explicitly enabled (clears any inherited ignore flag
    // from Task Scheduler / hidden PowerShell), while the host ignores Ctrl+C
    // and simply waits for the server's own graceful SIGINT shutdown.
    const child = spawn(process.platform === 'win32' ? 'powershell.exe' : process.execPath, process.platform === 'win32'
      ? ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', hostScript]
      : [...nodeArgs, entry], {
      cwd,
      env: {
        ...process.env,
        ...(options.env ?? {}),
        ...(process.platform === 'win32' ? {
          RTB_HOST_NODE: process.execPath,
          RTB_HOST_ARGS: argsText,
          RTB_HOST_CWD: cwd,
          RTB_HOST_PID_FILE: serverPidFile,
          RTB_HOST_IDENTITY_FILE: path.join(stateDir, 'server.json'),
          RTB_LAUNCH_COMMAND: commandLine,
          RTB_LAUNCHER_PID: String(process.pid),
        } : {}),
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    if (child.pid) fs.writeFileSync(serverPidFile, String(child.pid));

    child.stdout.on('data', (chunk) => {
      appendLog(chunk);
      if (echo) { try { process.stdout.write(chunk); } catch { /* ignore */ } }
    });
    child.stderr.on('data', (chunk) => {
      appendLog(chunk);
      if (echo) { try { process.stderr.write(chunk); } catch { /* ignore */ } }
    });

    const finish = (exitCode) => {
      if (finished) return;
      finished = true;
      if (stopWatch) clearInterval(stopWatch);
      if (forceTimer) clearTimeout(forceTimer);
      removeQuietly(stopFile);
      try {
        const identity = JSON.parse(fs.readFileSync(path.join(stateDir, 'server.json'), 'utf8'));
        if (identity.launcherPid === process.pid) {
          const exitFile = path.join(stateDir, 'last-exit.json');
          const temporary = `${exitFile}.${process.pid}.tmp`;
          fs.writeFileSync(temporary, JSON.stringify({ ...identity, exitCode }));
          fs.renameSync(temporary, exitFile);
          removeQuietly(path.join(stateDir, 'server.json'));
        }
      } catch { /* Missing exit evidence makes stop fail closed. */ }
      removeIfOwned(launcherPidFile, process.pid);
      removeQuietly(serverPidFile);
      const finalLine = `[${stamp()}] rtb launch: server process exited (exit code ${String(exitCode)}${stopRequested ? ', stop requested' : ''})\n`;
      appendLog(finalLine);
      if (echo) { try { process.stdout.write(finalLine); } catch { /* ignore */ } }
      try { fs.closeSync(logFd); } catch { /* ignore */ }
      // Preserve the server's real result above for stop's identity-bound check,
      // but do not let Task Scheduler restart an operator-stopped instance.
      resolve({ exitCode: stopRequested ? 0 : exitCode === 75 ? 1 : exitCode });
    };

    const requestStop = (source) => {
      if (stopRequested || finished) return;
      stopRequested = true;
      removeQuietly(stopFile);
      writeLog(`[${stamp()}] rtb launch: stop requested (${source}); sending console Ctrl+C to server PID ${child.pid}\n`);
      if (child.pid) sendCtrlC(child.pid, (note) => {
        writeLog(`[${stamp()}] rtb launch: ctrl+c helper note: ${note}\n`);
        if (forceTimer) clearTimeout(forceTimer);
        stopRequested = false;
      });
      forceTimer = setTimeout(() => {
        if (finished) return;
        stopRequested = false;
        writeLog(`[${stamp()}] rtb launch: graceful stop timed out after ${stopTimeoutMs} ms; refusing to force-kill an unverified process tree\n`);
      }, stopTimeoutMs);
    };

    // The launcher itself receives the console SIGINT too; it must stay alive
    // while the server runs its shutdown handler and closes the stores.
    process.on('SIGINT', () => { /* server handles its own SIGINT */ });
    if (process.platform !== 'win32') process.on('SIGTERM', () => requestStop('SIGTERM'));

    stopWatch = setInterval(() => {
      if (finished) return;
      try { rotate(); } catch { /* retry on next tick */ }
      if (fs.existsSync(stopFile)) {
        if (stopRequested) removeQuietly(stopFile);
        else requestStop('stop request file');
      }
    }, 250);

    child.on('error', (error) => {
      writeLog(`[${stamp()}] rtb launch: failed to spawn server: ${error && error.message ? error.message : String(error)}\n`);
      finish(1);
    });

    child.on('close', (code, signal) => {
      if (code === null) {
        writeLog(`[${stamp()}] rtb launch: server terminated by signal ${String(signal)}\n`);
        finish(1);
        return;
      }
      finish(code);
    });
  });
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  runLauncher().then(({ exitCode }) => {
    process.exit(exitCode);
  }, (error) => {
    console.error('rtb launch failed: ' + (error && error.stack ? error.stack : String(error)));
    process.exit(1);
  });
}
