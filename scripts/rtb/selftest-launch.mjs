// Self-check for scripts/rtb/launch.mjs on a throwaway dummy Node process.
// Proves: stop request sends a real console SIGINT (graceful shutdown), log append works,
// and an abnormal child exit returns a non-zero code so Task Scheduler can restart it.
//
// On Windows the scenario runs inside its own hidden console (via PowerShell
// Start-Process), because the CTRL_C_EVENT must not reach the caller's terminal.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { createHash } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..');

if (process.platform === 'win32' && process.env.RTB_SELFTEST_COPY !== '1') {
  const captureDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rtb-launch-wrap-'));
  const copyDir = path.join(captureDir, 'repo', 'scripts', 'rtb');
  fs.mkdirSync(copyDir, { recursive: true });
  for (const name of fs.readdirSync(here)) {
    if (/\.(ps1|mjs)$/i.test(name)) fs.copyFileSync(path.join(here, name), path.join(copyDir, name));
  }
  const scriptPath = path.join(copyDir, path.basename(fileURLToPath(import.meta.url)));
  const outFile = path.join(captureDir, 'out.txt');
  const errFile = path.join(captureDir, 'err.txt');
  const psQuote = (value) => "'" + String(value).replace(/'/g, "''") + "'";
  const command = [
    "$ErrorActionPreference = 'Stop'",
    "$ProgressPreference = 'SilentlyContinue'",
    "$env:RTB_SELFTEST_ISOLATED = '1'",
    "$env:RTB_SELFTEST_COPY = '1'",
    `$env:RTB_ENV_FILE = ${psQuote(path.join(captureDir, 'absent-config'))}`,
    `$p = Start-Process -FilePath ${psQuote(process.execPath)} -ArgumentList ${psQuote('"' + scriptPath + '"')} -WorkingDirectory ${psQuote(path.join(captureDir, 'repo'))} -WindowStyle Hidden -RedirectStandardOutput ${psQuote(outFile)} -RedirectStandardError ${psQuote(errFile)} -Wait -PassThru`,
    `if (Test-Path -LiteralPath ${psQuote(outFile)}) { [Console]::Out.Write([System.IO.File]::ReadAllText(${psQuote(outFile)})) }`,
    `if (Test-Path -LiteralPath ${psQuote(errFile)}) { [Console]::Error.Write([System.IO.File]::ReadAllText(${psQuote(errFile)})) }`,
    'exit $p.ExitCode',
  ].join('\n');
  const encoded = Buffer.from(command, 'utf16le').toString('base64');
  const wrapper = spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded], { stdio: 'inherit' });
  try { fs.rmSync(captureDir, { recursive: true, force: true }); } catch {}
  process.exit(typeof wrapper.status === 'number' ? wrapper.status : 1);
}

const { runLauncher, sendConsoleCtrlC } = await import('./launch.mjs');

function sleep(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }

async function waitFor(predicate, timeoutMs, label) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await sleep(50);
  }
  throw new Error('timed out waiting for ' + label);
}

let failures = 0;
let passed = 0;
function check(condition, label, detail = '') {
  if (condition) { passed++; console.log('PASS ' + label); }
  else { failures++; console.log('FAIL ' + label + (detail ? ' (' + detail + ')' : '')); }
}

const launcherSource = fs.readFileSync(path.join(here, 'launch.mjs'), 'utf8');
check(!launcherSource.includes('taskkill') && !launcherSource.includes("'SIGKILL'"), 'stop timeout never force-kills a process tree');

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'rtb-launch-selftest-'));
process.env.HISTORY_DB = path.join(tempRoot, 'dummy-history.sqlite');
try {
  if (process.platform === 'win32') {
    const powershell = path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const logsRoot = path.join(tempRoot, 'logs-repo');
    const logsScripts = path.join(logsRoot, 'scripts', 'rtb');
    const logsDir = path.join(logsRoot, 'data', 'logs');
    fs.mkdirSync(logsScripts, { recursive: true });
    fs.mkdirSync(logsDir, { recursive: true });
    for (const name of ['rtb.ps1', 'RtbLib.ps1', 'Upstream.ps1', 'Backup.ps1', 'launch.mjs', 'host-server.ps1']) fs.copyFileSync(path.join(here, name), path.join(logsScripts, name));
    const stamp = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    const dateFile = path.join(tempRoot, 'test-log-date');
    fs.writeFileSync(dateFile, '2026-03-15');
    fs.writeFileSync(path.join(logsDir, `rtb-live-${stamp(new Date())}.log`), 'test log visible\n');
    const logResult = spawnSync(powershell, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(logsScripts, 'rtb.ps1'), 'logs'], { encoding: 'utf8', timeout: 10000 });
    check(logResult.status === 0 && logResult.stdout.includes('test log visible'), 'logs streams log content and returns 0', `exit ${logResult.status}; ${logResult.stdout}`);
    const siblingOption = spawnSync(powershell, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(logsScripts, 'rtb.ps1'), 'help', '-NodePath', 'missing.exe'], { encoding: 'utf8', timeout: 10000 });
    check(siblingOption.status === 1 && siblingOption.stderr.includes("parameter name 'NodePath'"), 'non-run commands reject the internal NodePath option as before', `exit ${siblingOption.status}; ${siblingOption.stderr}`);
    fs.writeFileSync(path.join(logsDir, 'rtb-live-2026-03-15.log'), 'before midnight\n');
    const follow = spawn(powershell, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(logsScripts, 'rtb.ps1'), 'logs', '-Follow'], { env: { ...process.env, RTB_LOG_DATE_FILE: dateFile }, stdio: ['ignore', 'pipe', 'pipe'] });
    let followOutput = '';
    follow.stdout.on('data', chunk => { followOutput += chunk; });
    await sleep(1800);
    fs.writeFileSync(path.join(logsDir, 'rtb-live-2026-03-16.log'), 'after midnight\n');
    fs.writeFileSync(dateFile, '2026-03-16');
    await sleep(2200);
    check(followOutput.includes('before midnight') && followOutput.includes('after midnight'), 'logs follow switches at midnight', followOutput);
    follow.kill();
    await new Promise(resolve => follow.exitCode !== null ? resolve() : follow.once('exit', resolve));
    const staleState = path.join(tempRoot, 'stale-state');
    fs.mkdirSync(staleState);
    fs.writeFileSync(path.join(staleState, 'server.json'), JSON.stringify({ pid: -1, createdAt: '2000-01-01T00:00:00Z', executable: 'node.exe' }));
    const stale = spawnSync(powershell, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(logsScripts, 'rtb.ps1'), 'stop', '-Force'], { env: { ...process.env, RTB_STATE_DIR: staleState, PORT: '1' }, encoding: 'utf8', timeout: 10000 });
    check(stale.status === 0 && /not running/i.test(stale.stdout), 'force stop ignores a stale identity when nothing runs', `exit ${stale.status}; ${stale.stdout}`);
    const duplicatePort = path.join(tempRoot, 'duplicate-port');
    const duplicateEnd = path.join(tempRoot, 'duplicate-end');
    const duplicateScript = path.join(tempRoot, 'start-live.mjs');
    fs.writeFileSync(duplicateScript, `import fs from 'node:fs'; import net from 'node:net'; net.createServer().listen(0, '127.0.0.1', function () { fs.writeFileSync(${JSON.stringify(duplicatePort)}, String(this.address().port)); }); setInterval(() => { if (fs.existsSync(${JSON.stringify(duplicateEnd)})) process.exit(0); }, 100); setTimeout(() => process.exit(0), 20000);`);
    const duplicate = spawn(process.execPath, [duplicateScript], { stdio: 'ignore' });
    try {
      await waitFor(() => fs.existsSync(duplicatePort), 8000, 'duplicate listener');
      const output = path.join(tempRoot, 'duplicate-output');
      const quoteDuplicate = value => "'" + value.replace(/'/g, "''") + "'";
      const duplicateArgs = `-NoProfile -ExecutionPolicy Bypass -File "${path.join(logsScripts, 'rtb.ps1')}" run -Managed`;
      const command = `$p = Start-Process -FilePath ${quoteDuplicate(powershell)} -ArgumentList ${quoteDuplicate(duplicateArgs)} -WindowStyle Hidden -RedirectStandardOutput ${quoteDuplicate(output)} -Wait -PassThru; exit $p.ExitCode`;
      const outcome = spawnSync(powershell, ['-NoProfile', '-Command', command], { env: { ...process.env, PORT: fs.readFileSync(duplicatePort, 'utf8') }, encoding: 'utf8', timeout: 10000 });
      const text = fs.existsSync(output) ? fs.readFileSync(output, 'utf8') : '';
      const preflightPath = path.join(logsDir, `rtb-live-${stamp(new Date())}.log`);
      check(outcome.status === 0 && /already in use/i.test(text), 'managed duplicate preflight exits 0 without starting', `exit ${outcome.status}; ${text} ${outcome.stderr}`);
      check(fs.existsSync(preflightPath) && fs.readFileSync(preflightPath, 'utf8').includes('already in use'), 'busy-port preflight is logged');
    } finally {
      fs.writeFileSync(duplicateEnd, 'end');
      await new Promise(resolve => duplicate.exitCode !== null ? resolve() : duplicate.once('exit', resolve));
    }
    const taskMarker = path.join(tempRoot, 'fake-task-started');
    const taskMock = [
      '$global:polls = 0; $global:started = $false',
      "function global:Get-ScheduledTask { $global:polls++; if ($global:polls -le 20) { [pscustomobject]@{ State = 'Running' } } else { [pscustomobject]@{ State = 'Ready' } } }",
      "function global:Get-NetTCPConnection { if ($global:started) { [pscustomobject]@{ OwningProcess = $PID; LocalAddress = '127.0.0.1' } } }",
      'function global:netstat { }',
      `function global:Start-ScheduledTask { $global:started = $true; [IO.File]::WriteAllText('${taskMarker.replace(/'/g, "''")}', [string]$global:polls) }`,
      `& '${path.join(logsScripts, 'rtb.ps1').replace(/'/g, "''")}' start`,
    ].join('; ');
    const taskResult = spawnSync(powershell, ['-NoProfile', '-Command', taskMock], { env: { ...process.env, PORT: '1', RTB_STATE_DIR: path.join(tempRoot, 'fake-task-state') }, encoding: 'utf8', timeout: 18000 });
    check(taskResult.status === 0 && fs.existsSync(taskMarker) && Number(fs.readFileSync(taskMarker, 'utf8')) > 20, 'start waits beyond four seconds for a previous task run', `exit ${taskResult.status}; ${taskResult.stdout} ${taskResult.stderr}`);
    const fakeBuild = path.join(logsRoot, 'build', 'tools', 'scripts', 'start-live.mjs');
    fs.mkdirSync(path.dirname(fakeBuild), { recursive: true });
    fs.writeFileSync(fakeBuild, "console.log('visible dummy output'); process.exit(3);\n");
    const visibleOutput = path.join(tempRoot, 'visible-output');
    const visibleConfig = path.join(tempRoot, 'visible-config.txt');
    fs.writeFileSync(visibleConfig, 'PATH=blocked\nNODE_OPTIONS=--not-a-real-node-option\n');
    const visibleArgs = `-NoProfile -ExecutionPolicy Bypass -File "${path.join(logsScripts, 'rtb.ps1')}" run -Managed -NodePath "${process.execPath}"`;
    const quoteVisible = value => "'" + value.replace(/'/g, "''") + "'";
    const visibleCommand = `$p = Start-Process -FilePath ${quoteVisible(powershell)} -ArgumentList ${quoteVisible(visibleArgs)} -WindowStyle Hidden -RedirectStandardOutput ${quoteVisible(visibleOutput)} -Wait -PassThru; exit $p.ExitCode`;
    const visible = spawnSync(powershell, ['-NoProfile', '-Command', visibleCommand], { env: { ...process.env, PORT: '1', NODE_OPTIONS: '', RTB_ENV_FILE: visibleConfig, RTB_ECHO: '1', RTB_STATE_DIR: path.join(tempRoot, 'visible-state') }, encoding: 'utf8', timeout: 15000 });
    const visibleText = fs.existsSync(visibleOutput) ? fs.readFileSync(visibleOutput, 'utf8') : '';
    check(visible.status === 3 && visibleText.includes('visible dummy output'), 'visible managed run streams output and returns child exit code', `exit ${visible.status}; ${visibleText} ${visible.stderr}`);
    check(visibleText.includes('unsupported rtb.env key: PATH') && visibleText.includes('unsupported rtb.env key: NODE_OPTIONS'), 'managed run ignores and warns about unsafe config keys');
    check(visibleText.includes('Do not close this window with X'), 'visible managed run prints the shutdown hint');
    const missingRoot = path.join(tempRoot, 'missing-repo');
    const missingScripts = path.join(missingRoot, 'scripts', 'rtb');
    fs.mkdirSync(missingScripts, { recursive: true });
    for (const name of ['rtb.ps1', 'RtbLib.ps1', 'Upstream.ps1', 'Backup.ps1']) fs.copyFileSync(path.join(here, name), path.join(missingScripts, name));
    const syntheticConfig = path.join(tempRoot, 'synthetic-config.txt');
    fs.writeFileSync(syntheticConfig, 'BAD LINE WITHOUT EQUALS\n');
    function preflightProbe(name, nodePath, configPath) {
      const output = path.join(tempRoot, `probe-${name}`);
      const args = `-NoProfile -ExecutionPolicy Bypass -File "${path.join(missingScripts, 'rtb.ps1')}" run -Managed -NodePath "${nodePath}"`;
      const command = `$p = Start-Process -FilePath ${quoteVisible(powershell)} -ArgumentList ${quoteVisible(args)} -WindowStyle Hidden -RedirectStandardOutput ${quoteVisible(output)} -Wait -PassThru; exit $p.ExitCode`;
      const result = spawnSync(powershell, ['-NoProfile', '-Command', command], { env: { ...process.env, PORT: '1', RTB_ENV_FILE: configPath, RTB_STATE_DIR: path.join(tempRoot, `probe-state-${name}`) }, encoding: 'utf8', timeout: 10000 });
      const log = path.join(missingRoot, 'data', 'logs', `rtb-live-${stamp(new Date())}.log`);
      return { result, log: fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '' };
    }
    const badConfig = preflightProbe('config', process.execPath, syntheticConfig);
    check(badConfig.result.status === 1 && badConfig.log.includes('Config error in rtb.env'), 'invalid config preflight is logged');
    const noNode = preflightProbe('node', path.join(tempRoot, 'absent-node.exe'), path.join(tempRoot, 'absent-config'));
    check(noNode.result.status === 1 && noNode.log.includes('Node.js executable not found'), 'missing Node preflight is logged');
    const noBuild = preflightProbe('build', process.execPath, path.join(tempRoot, 'absent-config'));
    check(noBuild.result.status === 1 && noBuild.log.includes('Build output missing'), 'missing build preflight is logged');
    const lockHash = createHash('sha256').update(fs.realpathSync.native(tempRoot).toLowerCase()).digest('hex').slice(0, 16);
    const lockServer = net.createServer(socket => socket.destroy());
    await new Promise((resolve, reject) => lockServer.once('error', reject).listen(`\\\\.\\pipe\\rtb-flow-terminal-${lockHash}`, resolve));
    try {
      const lockOutput = path.join(tempRoot, 'lock-preflight-output');
      const args = `-NoProfile -ExecutionPolicy Bypass -File "${path.join(logsScripts, 'rtb.ps1')}" run -Managed -NodePath "${process.execPath}"`;
      const command = `$p = Start-Process -FilePath ${quoteVisible(powershell)} -ArgumentList ${quoteVisible(args)} -WindowStyle Hidden -RedirectStandardOutput ${quoteVisible(lockOutput)} -Wait -PassThru; exit $p.ExitCode`;
      const result = spawnSync(powershell, ['-NoProfile', '-Command', command], { env: { ...process.env, PORT: '1', RTB_STATE_DIR: path.join(tempRoot, 'lock-preflight-state') }, encoding: 'utf8', timeout: 15000 });
      const log = path.join(logsDir, `rtb-live-${stamp(new Date())}.log`);
      check(result.status === 0 && fs.readFileSync(log, 'utf8').includes('lock exit 75'), 'lock contention preflight is logged and exits 0', `exit ${result.status}; ${result.stderr}`);
    } finally { await new Promise(resolve => lockServer.close(resolve)); }
    // Prevent even the old run path from starting a server during the RED test.
    if (fs.existsSync(path.join(repoRoot, 'rtb.env'))) throw new Error('refusal test requires no rtb.env');
    // Force-stop tests use an isolated launcher, an ephemeral port, and only our own dummies.
    const forceRoot = path.join(tempRoot, 'force');
    fs.mkdirSync(forceRoot);
    const forceState = path.join(forceRoot, 'state');
    const forceRecord = path.join(forceState, 'server.json');
    const forcePort = path.join(forceRoot, 'port');
    const forceEnd = path.join(forceRoot, 'end');
    const forceSignal = path.join(forceRoot, 'sigint');
    const forceDummy = path.join(forceRoot, 'dummy.mjs');
    fs.writeFileSync(forceDummy, `import fs from 'node:fs'; import net from 'node:net'; process.on('SIGINT', () => fs.writeFileSync(${JSON.stringify(forceSignal)}, 'SIGINT')); const s = net.createServer(); s.listen(0, '127.0.0.1', () => fs.writeFileSync(${JSON.stringify(forcePort)}, String(s.address().port))); setInterval(() => { if (fs.existsSync(${JSON.stringify(forceEnd)})) process.exit(0); }, 100); setTimeout(() => process.exit(0), 30000);`);
    const unrelated = spawn(process.execPath, ['-e', 'setTimeout(() => process.exit(0), 30000)'], { stdio: 'ignore' });
    const forceOptions = { repoRoot, cwd: forceRoot, dataDir: path.join(forceRoot, 'runtime'), entry: forceDummy, nodeArgs: [], stateDir: forceState, logFile: path.join(forceRoot, 'log'), echo: false };
    const forceRunner = path.join(forceRoot, 'scripts', 'rtb', 'launch.mjs');
    fs.mkdirSync(path.dirname(forceRunner), { recursive: true });
    fs.writeFileSync(forceRunner, `import { runLauncher } from ${JSON.stringify(new URL('./launch.mjs', import.meta.url).href)}; const result = await runLauncher(${JSON.stringify(forceOptions)}); process.exit(result.exitCode);`);
    const psQuote = value => "'" + value.replace(/'/g, "''") + "'";
    const forceStart = `$p = Start-Process -FilePath ${psQuote(process.execPath)} -ArgumentList ${psQuote('"' + forceRunner + '"')} -WindowStyle Hidden -Wait -PassThru; exit $p.ExitCode`;
    const forceWrapper = spawn(powershell, ['-NoProfile', '-Command', forceStart], { stdio: 'ignore' });
    try {
      await waitFor(() => fs.existsSync(forcePort), 12000, 'force dummy');
      const port = fs.readFileSync(forcePort, 'utf8');
      const stopEnv = { ...process.env, RTB_STATE_DIR: forceState, RTB_STOP_TIMEOUT_MS: '1000', PORT: port };
      await waitFor(() => fs.existsSync(forceRecord), 5000, 'server identity');
      const originalRecord = fs.existsSync(forceRecord) ? fs.readFileSync(forceRecord, 'utf8') : null;
      check(originalRecord !== null, 'launcher records server identity');
      fs.writeFileSync(forceRecord, JSON.stringify({ pid: unrelated.pid, createdAt: '2000-01-01T00:00:00Z', executable: 'node.exe' }));
      const bad = spawnSync(powershell, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(here, 'rtb.ps1'), 'stop', '-Force'], { env: stopEnv, encoding: 'utf8', timeout: 12000 });
      await sleep(100);
      check(bad.status === 1 && /mismatch/i.test(bad.stdout) && unrelated.exitCode === null && fs.existsSync(forceSignal), 'force tries graceful then refuses mismatched live dummy', `exit ${bad.status}; ${bad.stdout}`);
      const orphanState = path.join(forceRoot, 'orphan');
      fs.mkdirSync(orphanState);
      fs.writeFileSync(path.join(orphanState, 'server.json'), JSON.stringify({ pid: unrelated.pid, createdAt: '2000-01-01T00:00:00Z', executable: 'node.exe' }));
      const orphan = spawnSync(powershell, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(here, 'rtb.ps1'), 'stop', '-Force'], { env: { ...stopEnv, RTB_STATE_DIR: orphanState }, encoding: 'utf8', timeout: 12000 });
      await sleep(100);
      check(orphan.status === 1 && /mismatch/i.test(orphan.stdout) && unrelated.exitCode === null, 'force refuses mismatched record even without a launcher', `exit ${orphan.status}; ${orphan.stdout}`);
      if (originalRecord !== null) fs.writeFileSync(forceRecord, originalRecord);
      const replacingStop = spawn(powershell, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(here, 'rtb.ps1'), 'stop', '-Force'], { env: { ...stopEnv, RTB_STOP_TIMEOUT_MS: '3000' }, stdio: ['ignore', 'pipe', 'pipe'] });
      let replacementOutput = '';
      replacingStop.stdout.on('data', chunk => { replacementOutput += chunk; });
      await waitFor(() => replacementOutput.includes('Requesting graceful stop'), 8000, 'replacement test stop request');
      const replacement = JSON.parse(originalRecord);
      replacement.pid = unrelated.pid;
      const created = spawnSync(powershell, ['-NoProfile', '-Command', `(Get-Process -Id ${unrelated.pid}).StartTime.ToUniversalTime().ToString('o')`], { encoding: 'utf8', timeout: 5000 });
      if (created.status !== 0) throw new Error('cannot read replacement creation time');
      replacement.createdAt = created.stdout.trim();
      replacement.executable = 'node.exe';
      replacement.launcherPid = unrelated.pid;
      fs.writeFileSync(forceRecord, JSON.stringify(replacement));
      const replacementExit = await new Promise(resolve => replacingStop.once('exit', resolve));
      check(replacementExit === 1 && /mismatch|replacement/i.test(replacementOutput) && unrelated.exitCode === null, 'force refuses identity replaced during wait', `exit ${replacementExit}; ${replacementOutput}`);
      if (originalRecord !== null) fs.writeFileSync(forceRecord, originalRecord);
      const good = spawnSync(powershell, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(here, 'rtb.ps1'), 'stop', '-Force'], { env: stopEnv, encoding: 'utf8', timeout: 12000 });
      await waitFor(() => forceWrapper.exitCode !== null, 10000, 'force launcher to exit');
      check(good.status === 0 && /forc/i.test(good.stdout) && forceWrapper.exitCode === 0 && !fs.existsSync(path.join(forceState, 'server.pid')), 'force stops matching dummy after timeout', `exit ${good.status}; ${good.stdout}`);
    } finally {
      fs.writeFileSync(forceEnd, 'end');
      // This is a handle to the test's own throwaway process, never an externally supplied PID.
      unrelated.kill();
      await new Promise(resolve => forceWrapper.exitCode !== null ? resolve() : forceWrapper.once('exit', resolve));
    }
    const failedRoot = path.join(tempRoot, 'failed-command');
    fs.mkdirSync(failedRoot);
    const failedState = path.join(failedRoot, 'state');
    const failedPort = path.join(failedRoot, 'port');
    const failedDummy = path.join(failedRoot, 'dummy.mjs');
    fs.writeFileSync(failedDummy, `import fs from 'node:fs'; import net from 'node:net'; process.on('SIGINT', () => process.exit(1)); const s = net.createServer(); s.listen(0, '127.0.0.1', () => fs.writeFileSync(${JSON.stringify(failedPort)}, String(s.address().port))); setTimeout(() => process.exit(2), 30000);`);
    const failedRunner = path.join(failedRoot, 'scripts', 'rtb', 'launch.mjs');
    fs.mkdirSync(path.dirname(failedRunner), { recursive: true });
    const failedOptions = { repoRoot, cwd: failedRoot, entry: failedDummy, nodeArgs: [], stateDir: failedState, logFile: path.join(failedRoot, 'log'), echo: false };
    fs.writeFileSync(failedRunner, `import { runLauncher } from ${JSON.stringify(new URL('./launch.mjs', import.meta.url).href)}; const result = await runLauncher(${JSON.stringify(failedOptions)}); process.exit(result.exitCode);`);
    const failedStart = `$p = Start-Process -FilePath ${psQuote(process.execPath)} -ArgumentList ${psQuote('"' + failedRunner + '"')} -WindowStyle Hidden -Wait -PassThru; exit $p.ExitCode`;
    const failedWrapper = spawn(powershell, ['-NoProfile', '-Command', failedStart], { stdio: 'ignore' });
    try {
      await waitFor(() => fs.existsSync(failedPort) && fs.existsSync(path.join(failedState, 'server.json')), 12000, 'failed-stop command dummy');
      const stopped = spawnSync(powershell, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(here, 'rtb.ps1'), 'stop'], { env: { ...process.env, RTB_STATE_DIR: failedState, PORT: fs.readFileSync(failedPort, 'utf8') }, encoding: 'utf8', timeout: 15000 });
      await waitFor(() => failedWrapper.exitCode !== null, 8000, 'failed-stop launcher exit');
      const evidence = JSON.parse(fs.readFileSync(path.join(failedState, 'last-exit.json'), 'utf8'));
      check(evidence.exitCode === 1, 'failed shutdown evidence records real server exit', `evidence ${evidence.exitCode}`);
      check(stopped.status === 1 && /cannot confirm successful server shutdown/i.test(stopped.stdout) && !/stores flushed and closed/i.test(stopped.stdout) && failedWrapper.exitCode === 0, 'stop reports failure without restarting managed chain', `stop ${stopped.status}; launcher ${failedWrapper.exitCode}; ${stopped.stdout}`);
    } finally {
      if (failedWrapper.exitCode === null) { fs.mkdirSync(failedState, { recursive: true }); fs.writeFileSync(path.join(failedState, 'stop.request'), 'stop'); }
      await new Promise(resolve => failedWrapper.exitCode !== null ? resolve() : failedWrapper.once('exit', resolve));
    }
    const refused = spawnSync(powershell, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(here, 'rtb.ps1'), 'run'], {
      env: { ...process.env, PORT: 'invalid', PATH: '' }, encoding: 'utf8', timeout: 10000,
    });
    check(refused.status === 2 && refused.stdout.includes("rtb run is reserved for the startup task; use 'rtb start' (hidden) or 'rtb start -Visible'"), 'unmanaged run refuses before starting anything', `exit ${refused.status}; ${refused.stdout}`);
    const shared = spawnSync(powershell, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(here, 'rtb.ps1'), 'run', '-Managed'], {
      env: { ...process.env, PORT: 'invalid', PATH: '' }, encoding: 'utf8', timeout: 10000,
    });
    check(shared.status === 2 && shared.stdout.includes('requires its own console'), 'managed run refuses a shared console', `exit ${shared.status}; ${shared.stdout}`);
    const preflightLog = path.join(repoRoot, 'data', 'logs', `rtb-live-${stamp(new Date())}.log`);
    check(fs.existsSync(preflightLog) && fs.readFileSync(preflightLog, 'utf8').includes('requires its own console'), 'managed preflight failure is written to the daily log');
    const noConsoleCode = `Add-Type -TypeDefinition 'using System.Runtime.InteropServices; public static class TestConsole { [DllImport("kernel32.dll")] public static extern bool FreeConsole(); }'; [void][TestConsole]::FreeConsole(); & '${path.join(here, 'rtb.ps1').replace(/'/g, "''")}' run -Managed`;
    const noConsole = spawnSync(powershell, ['-NoProfile', '-Command', noConsoleCode], {
      env: { ...process.env, PORT: 'invalid', PATH: '' }, encoding: 'utf8', timeout: 10000,
    });
    check(noConsole.status === 1 && noConsole.stdout.includes("Invalid PORT 'invalid'"), 'managed run allocates a console when none exists', `exit ${noConsole.status}; ${noConsole.stdout} ${noConsole.stderr}`);

    const siblingMarker = path.join(tempRoot, 'sibling-sigint');
    const siblingReady = path.join(tempRoot, 'sibling-ready');
    const siblingStop = path.join(tempRoot, 'sibling-stop');
    const siblingScript = path.join(tempRoot, 'sibling.mjs');
    fs.writeFileSync(siblingScript, `import fs from 'node:fs'; process.on('SIGINT', () => fs.writeFileSync(${JSON.stringify(siblingMarker)}, 'SIGINT')); fs.writeFileSync(${JSON.stringify(siblingReady)}, 'ready'); const t = setInterval(() => { if (fs.existsSync(${JSON.stringify(siblingStop)})) { clearInterval(t); process.exit(0); } }, 50); setTimeout(() => process.exit(0), 20000);`);
    const sibling = spawn(process.execPath, [siblingScript], { stdio: 'ignore' });
    let siblingExit = null;
    sibling.on('exit', code => { siblingExit = code; });
    const serverMarker = path.join(tempRoot, 'isolated-server-sigint');
    const server = path.join(tempRoot, 'isolated-server.mjs');
    fs.writeFileSync(server, `import fs from 'node:fs'; process.on('SIGINT', () => { fs.writeFileSync(${JSON.stringify(serverMarker)}, 'SIGINT'); process.exit(0); }); console.log('isolated ready'); setTimeout(() => process.exit(1), 15000);`);
    const stateDir = path.join(tempRoot, 'isolated-state');
    const logFile = path.join(tempRoot, 'isolated.log');
    const resultFile = path.join(tempRoot, 'isolated-result');
    const runner = path.join(tempRoot, 'isolated-runner.mjs');
    const options = { repoRoot, cwd: tempRoot, dataDir: path.join(tempRoot, 'isolated-data'), entry: server, nodeArgs: [], stateDir, logFile, echo: false };
    fs.writeFileSync(runner, `import fs from 'node:fs'; import { runLauncher } from ${JSON.stringify(new URL('./launch.mjs', import.meta.url).href)}; const result = await runLauncher(${JSON.stringify(options)}); fs.writeFileSync(${JSON.stringify(resultFile)}, String(result.exitCode)); process.exit(result.exitCode);`);
    const quote = value => "'" + value.replace(/'/g, "''") + "'";
    for (const style of ['Hidden', 'Normal']) {
      const output = path.join(tempRoot, `managed-${style}.txt`);
      const args = `-NoProfile -ExecutionPolicy Bypass -File "${path.join(here, 'rtb.ps1')}" run -Managed`;
      const command = `$p = Start-Process -FilePath ${quote(powershell)} -ArgumentList ${quote(args)} -WindowStyle ${style} -RedirectStandardOutput ${quote(output)} -Wait -PassThru; exit $p.ExitCode`;
      const managed = spawnSync(powershell, ['-NoProfile', '-Command', command], { env: { ...process.env, PORT: 'invalid', PATH: '' }, encoding: 'utf8', timeout: 10000 });
      const text = fs.existsSync(output) ? fs.readFileSync(output, 'utf8') : '';
      check(managed.status === 1 && text.includes("Invalid PORT 'invalid'"), `${style} managed run accepts its own console`, `exit ${managed.status}; ${text} ${managed.stderr}`);
    }
    const start = `Start-Process -FilePath ${quote(process.execPath)} -ArgumentList ${quote('"' + runner + '"')} -WorkingDirectory ${quote(tempRoot)} -WindowStyle Hidden -Wait`;
    const wrapper = spawn(powershell, ['-NoProfile', '-NonInteractive', '-Command', start], { stdio: 'ignore' });
    try {
      await waitFor(() => fs.existsSync(siblingReady) && fs.existsSync(logFile) && fs.readFileSync(logFile, 'utf8').includes('isolated ready'), 10000, 'isolated server and sibling');
      fs.writeFileSync(path.join(stateDir, 'stop.request'), 'stop');
      await waitFor(() => fs.existsSync(resultFile), 10000, 'isolated launcher exit');
      check(fs.existsSync(serverMarker) && fs.readFileSync(resultFile, 'utf8') === '0', 'isolated server receives SIGINT and exits 0');
      check(siblingExit === null && !fs.existsSync(siblingMarker), 'caller console sibling stays alive without SIGINT');
    } finally {
      fs.writeFileSync(siblingStop, 'stop');
      await waitFor(() => siblingExit !== null, 5000, 'sibling exit');
      await new Promise(resolve => wrapper.exitCode !== null ? resolve() : wrapper.once('exit', resolve));
    }
  }
  // These launchers and their dummy servers share only this selftest's isolated console.
  process.on('SIGINT', () => {});
  const lockDummy = path.join(tempRoot, 'lock-dummy.mjs');
  fs.writeFileSync(lockDummy, "process.on('SIGINT', () => process.exit(0)); console.log('lock dummy ready'); setTimeout(() => process.exit(0), 12000);\n");
  const dataDir = path.join(tempRoot, 'runtime');
  const moduleUrl = new URL('./launch.mjs', import.meta.url).href;
  function launchLockDummy(name) {
    const cwd = path.join(tempRoot, `checkout-${name}`);
    fs.mkdirSync(cwd, { recursive: true });
    const stateDir = path.join(tempRoot, `lock-${name}`);
    const logFile = path.join(tempRoot, `lock-${name}.log`);
    const options = { repoRoot, cwd, entry: lockDummy, nodeArgs: [], dataDir: path.join(cwd, 'different-runtime'), env: { HISTORY_DB: path.join(dataDir, 'history.sqlite'), PORT: name === 'a' ? '19001' : '19002' }, stateDir, logFile, echo: false };
    const code = `import(${JSON.stringify(moduleUrl)}).then(m => m.runLauncher(${JSON.stringify(options)})).then(r => process.exit(r.exitCode), e => { console.error(e); process.exit(1); });`;
    const child = spawn(process.execPath, ['--input-type=module', '-e', code], { stdio: ['ignore', 'pipe', 'pipe'] });
    const result = { child, stateDir, logFile, code: null, stderr: '' };
    child.stderr.on('data', chunk => { result.stderr += chunk; });
    child.on('exit', code => { result.code = code; });
    return result;
  }
  const contenders = [launchLockDummy('a'), launchLockDummy('b')];
  await sleep(3500);
  const losers = contenders.filter(item => item.code === 75);
  const holders = contenders.filter(item => item.code === null && fs.existsSync(item.logFile) && fs.readFileSync(item.logFile, 'utf8').includes('lock dummy ready'));
  check(losers.length === 1 && holders.length === 1, 'shared HISTORY_DB locks different checkouts and ports', `exit codes ${contenders.map(item => item.code).join(',')}`);
  check(losers.length === 1 && losers[0].stderr.includes(`RTB Flow Terminal is already running for ${dataDir}`), 'lock rejection reports data directory');
  check(losers.length === 1 && !fs.existsSync(losers[0].logFile) && !fs.existsSync(losers[0].stateDir), 'rejected launcher leaves state and log untouched');
  for (const item of contenders.filter(item => item.code === null)) {
    fs.mkdirSync(item.stateDir, { recursive: true });
    fs.writeFileSync(path.join(item.stateDir, 'stop.request'), 'stop');
  }
  await waitFor(() => contenders.every(item => item.code !== null), 9000, 'lock contenders to stop');
  check(holders.length === 1 && holders[0].code === 0, 'lock holder stopped normally');
  const third = launchLockDummy('c');
  await waitFor(() => third.code !== null || (fs.existsSync(third.logFile) && fs.readFileSync(third.logFile, 'utf8').includes('lock dummy ready')), 8000, 'third launcher');
  check(third.code === null && fs.existsSync(third.logFile) && fs.readFileSync(third.logFile, 'utf8').includes('lock dummy ready'), 'lock released after holder stops');
  if (third.code === null) {
    fs.writeFileSync(path.join(third.stateDir, 'stop.request'), 'stop');
    await waitFor(() => third.code !== null, 9000, 'third launcher to stop');
  }
  const rotationDir = path.join(tempRoot, 'rotation');
  fs.mkdirSync(rotationDir);
  const rotationFlag = path.join(tempRoot, 'rotation-flag');
  const rotationScript = path.join(tempRoot, 'rotation-dummy.mjs');
  fs.writeFileSync(rotationScript, `import fs from 'node:fs'; console.log('before midnight'); process.on('SIGINT', () => process.exit(0)); const t = setInterval(() => { if (fs.existsSync(${JSON.stringify(rotationFlag)})) { console.log('after midnight'); clearInterval(t); } }, 30); setInterval(() => {}, 1000);`);
  const oldLog = path.join(rotationDir, 'rtb-live-2026-03-02.log');
  const recentLog = path.join(rotationDir, 'rtb-live-2026-03-03.log');
  const beforeLog = path.join(rotationDir, 'rtb-live-2026-03-15.log');
  const afterLog = path.join(rotationDir, 'rtb-live-2026-03-16.log');
  fs.writeFileSync(oldLog, 'old');
  fs.writeFileSync(recentLog, 'recent');
  let fakeNow = new Date(2026, 2, 15, 23, 59, 0);
  const rotationState = path.join(tempRoot, 'rotation-state');
  const rotation = runLauncher({ repoRoot, cwd: tempRoot, dataDir: path.join(tempRoot, 'rotation-data'), entry: rotationScript, nodeArgs: [], stateDir: rotationState, logFile: beforeLog, clock: () => fakeNow, echo: false });
  await waitFor(() => fs.existsSync(beforeLog) && fs.readFileSync(beforeLog, 'utf8').includes('before midnight'), 10000, 'rotation before midnight');
  fakeNow = new Date(2026, 2, 16, 0, 0, 1);
  await waitFor(() => fs.existsSync(afterLog) && !fs.existsSync(oldLog), 8000, 'idle midnight rollover');
  fs.writeFileSync(rotationFlag, 'go');
  await waitFor(() => fs.readFileSync(afterLog, 'utf8').includes('after midnight'), 5000, 'post-midnight output');
  check(fs.existsSync(afterLog) && fs.readFileSync(afterLog, 'utf8').includes('after midnight') && !fs.readFileSync(beforeLog, 'utf8').includes('after midnight'), 'log rotates when local date changes');
  check(!fs.existsSync(oldLog) && fs.existsSync(recentLog) && fs.existsSync(beforeLog) && fs.existsSync(afterLog), 'rollover keeps 14 local days and removes older logs');
  fs.writeFileSync(path.join(rotationState, 'stop.request'), 'stop');
  check((await rotation).exitCode === 0, 'rotating launcher still stops normally');

  const gracefulScript = path.join(tempRoot, 'dummy-graceful.mjs');
  fs.writeFileSync(gracefulScript, [
    "import fs from 'node:fs';",
    "process.on('SIGINT', () => {",
    "  fs.writeFileSync(process.env.RTB_TEST_MARKER, 'SIGINT');",
    "  setTimeout(() => process.exit(0), 150);",
    "});",
    "console.log('dummy started');",
    "setInterval(() => {}, 1000);",
    ''
  ].join('\n'));

  const marker = path.join(tempRoot, 'graceful.marker');
  const logFile = path.join(tempRoot, 'graceful.log');
  const stateDir = path.join(tempRoot, 'state-graceful');
  const stopFile = path.join(stateDir, 'stop.request');
  const run = runLauncher({
    repoRoot,
    dataDir,
    cwd: tempRoot,
    entry: gracefulScript,
    nodeArgs: [],
    logFile,
    stateDir,
    stopFile,
    env: { RTB_TEST_MARKER: marker },
    echo: false,
    stopTimeoutMs: 5000,
  });
  await waitFor(() => fs.existsSync(logFile) && fs.readFileSync(logFile, 'utf8').includes('dummy started'), 8000, 'dummy ready');
  fs.mkdirSync(stateDir, { recursive: true });
  fs.writeFileSync(stopFile, new Date().toISOString());
  const gracefulResult = await run;
  const gracefulLog = fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8') : '';
  check(gracefulResult.exitCode === 0, 'graceful child exit code is 0', 'got ' + gracefulResult.exitCode);
  check(fs.existsSync(marker) && fs.readFileSync(marker, 'utf8') === 'SIGINT', 'child received SIGINT from stop request', gracefulLog.replace(/\n/g, ' | '));
  check(gracefulLog.includes('dummy started'), 'child stdout appended to log');
  check(!fs.existsSync(stopFile), 'stop file consumed');
  check(!fs.existsSync(path.join(stateDir, 'server.pid')), 'server.pid cleaned up');
  check(!fs.existsSync(path.join(stateDir, 'server.json')), 'server identity cleaned up after normal exit');

  const failedStopScript = path.join(tempRoot, 'dummy-failed-stop.mjs');
  fs.writeFileSync(failedStopScript, "process.on('SIGINT', () => process.exit(1)); console.log('failed-stop ready'); setInterval(() => {}, 1000);\n");
  const failedStopState = path.join(tempRoot, 'failed-stop-state');
  const failedStopLog = path.join(tempRoot, 'failed-stop.log');
  const failedStop = runLauncher({ repoRoot, cwd: tempRoot, entry: failedStopScript, nodeArgs: [], stateDir: failedStopState, logFile: failedStopLog, echo: false });
  await waitFor(() => fs.existsSync(failedStopLog) && fs.readFileSync(failedStopLog, 'utf8').includes('failed-stop ready'), 8000, 'failed-stop dummy');
  fs.writeFileSync(path.join(failedStopState, 'stop.request'), 'stop');
  check((await failedStop).exitCode === 0, 'failed shutdown after stop does not restart managed chain');
  check(fs.readFileSync(failedStopLog, 'utf8').includes('server process exited (exit code 1, stop requested)'), 'failed shutdown logs real exit 1');

  const retryScript = path.join(tempRoot, 'dummy-retry.mjs');
  const retryMarker = path.join(tempRoot, 'retry-count');
  const retryRelease = path.join(tempRoot, 'retry-release');
  fs.writeFileSync(retryScript, `import fs from 'node:fs'; let n = 0; process.on('SIGINT', () => { fs.writeFileSync(${JSON.stringify(retryMarker)}, String(++n)); if (n === 2) process.exit(0); }); console.log('retry ready'); setInterval(() => { if (fs.existsSync(${JSON.stringify(retryRelease)})) process.exit(0); }, 100);`);
  const retryState = path.join(tempRoot, 'retry-state');
  const retryLog = path.join(tempRoot, 'retry.log');
  const retry = runLauncher({ repoRoot, cwd: tempRoot, entry: retryScript, nodeArgs: [], stateDir: retryState, logFile: retryLog, echo: false, stopTimeoutMs: 1000 });
  await waitFor(() => fs.existsSync(retryLog) && fs.readFileSync(retryLog, 'utf8').includes('retry ready'), 10000, 'retry dummy');
  fs.writeFileSync(path.join(retryState, 'stop.request'), 'stop');
  await waitFor(() => fs.readFileSync(retryLog, 'utf8').includes('timed out'), 10000, 'first stop timeout');
  fs.writeFileSync(path.join(retryState, 'stop.request'), 'stop');
  await sleep(3500);
  check(fs.existsSync(retryMarker) && fs.readFileSync(retryMarker, 'utf8') === '2', 'stop can be retried after timeout');
  fs.writeFileSync(retryRelease, 'release');
  await retry;
  const helperScript = path.join(tempRoot, 'dummy-helper.mjs');
  const helperMarker = path.join(tempRoot, 'helper-marker');
  const helperRelease = path.join(tempRoot, 'helper-release');
  fs.writeFileSync(helperScript, `import fs from 'node:fs'; process.on('SIGINT', () => { fs.writeFileSync(${JSON.stringify(helperMarker)}, 'SIGINT'); process.exit(0); }); console.log('helper ready'); setInterval(() => { if (fs.existsSync(${JSON.stringify(helperRelease)})) process.exit(0); }, 100);`);
  const helperState = path.join(tempRoot, 'helper-state');
  const helperLog = path.join(tempRoot, 'helper.log');
  let attempts = 0;
  let helperResult = null;
  const helperRun = runLauncher({ repoRoot, cwd: tempRoot, entry: helperScript, nodeArgs: [], stateDir: helperState, logFile: helperLog, echo: false, stopTimeoutMs: 2000, sendCtrlC: (pid, report) => {
    if (++attempts === 1) setTimeout(() => report('simulated helper failure'), 20);
    else sendConsoleCtrlC(pid, report);
  } }).then(result => { helperResult = result; return result; });
  await waitFor(() => fs.existsSync(helperLog) && fs.readFileSync(helperLog, 'utf8').includes('helper ready'), 10000, 'helper retry dummy');
  fs.writeFileSync(path.join(helperState, 'stop.request'), 'stop');
  await sleep(1200);
  if (helperResult === null) fs.writeFileSync(path.join(helperState, 'stop.request'), 'stop');
  await sleep(2500);
  check(attempts === 2 && fs.existsSync(helperMarker), 'failed Ctrl+C helper permits a later retry');
  fs.writeFileSync(helperRelease, 'release');
  await helperRun;
  const lateCrashScript = path.join(tempRoot, 'dummy-late-crash.mjs');
  const lateCrashFlag = path.join(tempRoot, 'late-crash');
  fs.writeFileSync(lateCrashScript, `import fs from 'node:fs'; process.on('SIGINT', () => {}); console.log('late crash ready'); setInterval(() => { if (fs.existsSync(${JSON.stringify(lateCrashFlag)})) process.exit(3); }, 100);`);
  const lateState = path.join(tempRoot, 'late-crash-state');
  const lateLog = path.join(tempRoot, 'late-crash.log');
  const lateRun = runLauncher({ repoRoot, cwd: tempRoot, entry: lateCrashScript, nodeArgs: [], stateDir: lateState, logFile: lateLog, echo: false, stopTimeoutMs: 1000 });
  await waitFor(() => fs.existsSync(lateLog) && fs.readFileSync(lateLog, 'utf8').includes('late crash ready'), 10000, 'late crash dummy');
  fs.writeFileSync(path.join(lateState, 'stop.request'), 'stop');
  await waitFor(() => fs.readFileSync(lateLog, 'utf8').includes('timed out'), 10000, 'late crash timeout');
  fs.writeFileSync(lateCrashFlag, 'crash');
  check((await lateRun).exitCode === 3, 'crash after stop timeout remains nonzero');

  const crashScript = path.join(tempRoot, 'dummy-crash.mjs');
  fs.writeFileSync(crashScript, "console.error('boom'); process.exit(1);\n");
  const crashLog = path.join(tempRoot, 'crash.log');
  const crashResult = await runLauncher({
    repoRoot,
    dataDir,
    cwd: tempRoot,
    entry: crashScript,
    nodeArgs: [],
    logFile: crashLog,
    stateDir: path.join(tempRoot, 'state-crash'),
    stopFile: path.join(tempRoot, 'state-crash', 'stop.request'),
    echo: false,
    stopTimeoutMs: 2000,
  });
  check(crashResult.exitCode === 1, 'unrequested crash exit 1 is propagated', 'got ' + crashResult.exitCode);
  check(fs.existsSync(crashLog) && fs.readFileSync(crashLog, 'utf8').includes('boom'), 'child stderr appended to log');
  const crash75Script = path.join(tempRoot, 'dummy-exit75.mjs');
  fs.writeFileSync(crash75Script, "console.error('server exit 75'); process.exit(75);\n");
  const crash75Log = path.join(tempRoot, 'exit75.log');
  const crash75 = await runLauncher({ repoRoot, cwd: tempRoot, entry: crash75Script, nodeArgs: [], stateDir: path.join(tempRoot, 'exit75-state'), logFile: crash75Log, echo: false });
  check(crash75.exitCode === 1 && fs.readFileSync(crash75Log, 'utf8').includes('exit code 75'), 'server exit 75 remains a failure and is logged accurately');
  const drainScript = path.join(tempRoot, 'dummy-drain.mjs');
  fs.writeFileSync(drainScript, "process.stderr.write('x'.repeat(262144) + 'END-OF-CRASH-TRACE\\n', () => process.exit(1));\n");
  const drainLog = path.join(tempRoot, 'drain.log');
  const drain = await runLauncher({ repoRoot, cwd: tempRoot, entry: drainScript, nodeArgs: [], stateDir: path.join(tempRoot, 'drain-state'), logFile: drainLog, echo: false });
  check(drain.exitCode === 1 && fs.readFileSync(drainLog, 'utf8').includes('END-OF-CRASH-TRACE'), 'crash output drains before launcher closes log');
} catch (error) {
  failures++;
  console.log('FAIL unexpected error: ' + (error && error.stack ? error.stack : error));
} finally {
  try { fs.rmSync(tempRoot, { recursive: true, force: true }); } catch {}
}

if (failures > 0) {
  console.log(`SELFTEST FAILED: ${failures} failed, ${passed} passed`);
  process.exit(1);
}
console.log(`SELFTEST OK: ${passed} passed`);
process.exit(0);
