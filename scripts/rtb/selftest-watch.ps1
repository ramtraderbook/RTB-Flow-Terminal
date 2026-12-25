# Self-check for the real supervise loop and `watch` command on an isolated copy
# of scripts/rtb with mocked Task Scheduler cmdlets. Never touches real tasks.
# Usage: powershell -NoProfile -ExecutionPolicy Bypass -File scripts/rtb/selftest-watch.ps1
$ErrorActionPreference = 'Stop'
$script:Failures = 0
$script:Passed = 0

function Check {
    param([bool]$Condition, [string]$Label, [string]$Detail = '')
    if ($Condition) {
        $script:Passed++
        Write-Host "PASS $Label"
    } else {
        $script:Failures++
        Write-Host "FAIL $Label$($(if ($Detail) { ' (' + $Detail + ')' } else { '' }))"
    }
}

$nodeExe = (Get-Command node -ErrorAction Stop).Source
$tempRoot = Join-Path ([System.IO.Path]::GetTempPath()) ('rtb-watch-selftest-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $tempRoot -Force | Out-Null
$repoRoot = Join-Path $tempRoot 'repo'
$scriptsDir = Join-Path $repoRoot 'scripts\rtb'
New-Item -ItemType Directory -Path $scriptsDir -Force | Out-Null
Copy-Item -Path (Join-Path $PSScriptRoot '*') -Destination $scriptsDir -Recurse -Force
$buildDir = Join-Path $repoRoot 'build\tools\scripts'
New-Item -ItemType Directory -Path $buildDir -Force | Out-Null
$rtbScript = Join-Path $scriptsDir 'rtb.ps1'
$launchScript = Join-Path $scriptsDir 'launch.mjs'

$fakeServer = @'
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
const planFile = process.env.RTB_TEST_PLAN_FILE;
const readyFile = process.env.RTB_TEST_READY_FILE;
const port = Number(process.env.PORT || 0);
function nextPlan() {
  let lines = [];
  try {
    lines = fs.readFileSync(planFile, 'utf8').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  } catch { }
  if (!lines.length) return '0';
  const first = lines.shift();
  fs.writeFileSync(planFile, lines.length ? lines.join('\n') + '\n' : '');
  return first;
}
const item = nextPlan();
if (item === 'hang') {
  process.on('SIGINT', () => { });
  const server = net.createServer(() => { /* accept without answering */ });
  server.listen(port, '127.0.0.1', () => {
    if (readyFile) fs.writeFileSync(readyFile, String(process.pid));
  });
  setInterval(() => { }, 1000);
} else if (item === 'serve') {
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end('{"ok":true}');
  });
  server.listen(port, '127.0.0.1', () => {
    if (readyFile) fs.writeFileSync(readyFile, String(process.pid));
  });
  process.on('SIGINT', () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 100).unref();
  });
  setInterval(() => { }, 1000);
} else if (item.startsWith('slow:') || item.startsWith('exit:')) {
  // slow:<ms> keeps listening that long after Ctrl+C, then exits 0; exit:<code> fails on Ctrl+C.
  const [kind, value] = item.split(':');
  const server = http.createServer((req, res) => res.end('{"ok":true}'));
  server.listen(port, '127.0.0.1', () => {
    if (readyFile) fs.writeFileSync(readyFile, String(process.pid));
  });
  process.on('SIGINT', () => {
    setTimeout(() => process.exit(kind === 'exit' ? Number(value) : 0), kind === 'slow' ? Number(value) : 100);
  });
  setInterval(() => { }, 1000);
} else {
  const code = Number(item);
  process.exit(Number.isFinite(code) ? code : 1);
}
'@
[System.IO.File]::WriteAllText((Join-Path $buildDir 'start-live.mjs'), $fakeServer)

$mockPreamble = @'
function global:Get-ScheduledTask {
    param([string]$TaskName, $ErrorAction, [switch]$WhatIf)
    if ($env:RTB_TEST_OWNER_STOP -and -not (Test-Path -LiteralPath ($env:RTB_TEST_OWNER_STOP + '.done'))) {
        [System.IO.File]::WriteAllText(($env:RTB_TEST_OWNER_STOP + '.done'), '')
        Start-Process -FilePath 'powershell.exe' -ArgumentList @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ('"' + $env:RTB_TEST_OWNER_STOP + '"')) -WindowStyle Hidden -Wait
    }
    if ($env:RTB_TEST_MARKER_ON_TASK_QUERY -eq '1' -and $env:RTB_STATE_DIR) {
        [void][System.IO.Directory]::CreateDirectory($env:RTB_STATE_DIR)
        [System.IO.File]::WriteAllText((Join-Path $env:RTB_STATE_DIR 'deliberate-stop'), [datetime]::UtcNow.ToString('o'))
    }
    if ($env:RTB_TEST_TASK_QUERY_FAIL -eq '1') {
        throw [System.InvalidOperationException]::new('simulated task query failure')
    }
    if ($env:RTB_TEST_TASK_MISSING -eq '1') {
        throw [System.Management.Automation.ItemNotFoundException]::new("No MSFT_ScheduledTask objects found with property 'TaskName' equal to '" + $TaskName + "'.")
    }
    $state = if ($env:RTB_TEST_TASK_STATE) { $env:RTB_TEST_TASK_STATE } else { 'Ready' }
    $enabled = ($env:RTB_TEST_TASK_ENABLED -ne '0')
    return [pscustomobject]@{ TaskName = 'RTB Flow Terminal'; State = $state; Settings = [pscustomobject]@{ Enabled = $enabled } }
}
function global:Start-ScheduledTask {
    param([string]$TaskName, $ErrorAction)
    if ($env:RTB_TEST_START_LOG) {
        [System.IO.File]::AppendAllText($env:RTB_TEST_START_LOG, $TaskName + [Environment]::NewLine)
    }
    if ($env:RTB_TEST_TASK_RUNNER) {
        $argList = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ('"' + $env:RTB_TEST_TASK_RUNNER + '"'))
        if ($env:RTB_TEST_TASK_OUT) {
            $p = Start-Process -FilePath 'powershell.exe' -ArgumentList $argList -WindowStyle Hidden -RedirectStandardOutput $env:RTB_TEST_TASK_OUT -RedirectStandardError $env:RTB_TEST_TASK_ERR -PassThru
        } else {
            $p = Start-Process -FilePath 'powershell.exe' -ArgumentList $argList -WindowStyle Hidden -PassThru
        }
        if ($env:RTB_TEST_TASK_PID_LOG) {
            [System.IO.File]::AppendAllText($env:RTB_TEST_TASK_PID_LOG, [string]$p.Id + [Environment]::NewLine)
        }
    }
}
function global:Get-ScheduledTaskInfo {
    param([string]$TaskName, $ErrorAction)
    return [pscustomobject]@{ LastRunTime = (Get-Date).AddMinutes(-1); LastTaskResult = 0 }
}
function global:Start-Sleep {
    param([int]$Milliseconds, [int]$Seconds, $Duration)
    $ms = 0
    if ($PSBoundParameters.ContainsKey('Milliseconds')) { $ms = $Milliseconds }
    elseif ($PSBoundParameters.ContainsKey('Seconds')) { $ms = $Seconds * 1000 }
    if ($env:RTB_TEST_SLEEP_LOG) {
        [System.IO.File]::AppendAllText($env:RTB_TEST_SLEEP_LOG, [string]$ms + [Environment]::NewLine)
    }
    $cap = 20
    if ($env:RTB_TEST_SLEEP_CAP_MS) { $cap = [int]$env:RTB_TEST_SLEEP_CAP_MS }
    if ($ms -gt $cap) { $ms = $cap }
    if ($ms -gt 0) { [System.Threading.Thread]::Sleep($ms) }
}
if ($env:RTB_TEST_FAST_CLOCK -eq '1') {
    $global:RtbFakeNow = [datetime]::Now
    function global:Get-Date {
        param([string]$Format, $Date, [switch]$UFormat)
        $global:RtbFakeNow = $global:RtbFakeNow.AddSeconds(20)
        if ($Format) { return $global:RtbFakeNow.ToString($Format) }
        return $global:RtbFakeNow
    }
}
if ($env:RTB_TEST_LOW_MEM -eq '1' -or $env:RTB_TEST_BOOT_UTC) {
    function global:Get-CimInstance {
        param([string]$ClassName, $Filter, $ErrorAction)
        if ($ClassName -ne 'Win32_OperatingSystem') { throw 'not mocked' }
        $free = if ($env:RTB_TEST_FREE_KB) { [uint64]$env:RTB_TEST_FREE_KB } else { [uint64]102400 }
        $boot = if ($env:RTB_TEST_BOOT_UTC) { [datetimeoffset]::Parse($env:RTB_TEST_BOOT_UTC).UtcDateTime.ToLocalTime() } else { [datetime]::Now.AddHours(-1) }
        return [pscustomobject]@{ FreeVirtualMemory = $free; LastBootUpTime = $boot }
    }
}
if ($env:RTB_TEST_LOW_MEM -eq '1') {
    function global:Get-Process {
        param([int[]]$Id, $ErrorAction)
        $name = if ($env:RTB_TEST_LARGEST_NAME) { $env:RTB_TEST_LARGEST_NAME } else { 'fakebig' }
        return @([pscustomobject]@{ Name = $name; Id = 4242; PrivateMemorySize64 = [int64]3GB })
    }
}
'@

function Get-FreeLoopbackPort {
    $listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, 0)
    $listener.Start()
    try { return ([System.Net.IPEndPoint]$listener.LocalEndpoint).Port }
    finally { $listener.Stop() }
}

function Set-TestEnv {
    param([hashtable]$Values)
    $saved = @{}
    foreach ($key in $Values.Keys) {
        $saved[$key] = [Environment]::GetEnvironmentVariable($key, 'Process')
        [Environment]::SetEnvironmentVariable($key, [string]$Values[$key], 'Process')
    }
    return $saved
}

function Restore-TestEnv {
    param([hashtable]$Saved)
    foreach ($key in $Saved.Keys) {
        [Environment]::SetEnvironmentVariable($key, $Saved[$key], 'Process')
    }
}

function Read-SharedText {
    param([string]$Path)
    $fs = $null
    $sr = $null
    try {
        if (-not (Test-Path -LiteralPath $Path)) { return '' }
        $fs = [System.IO.File]::Open($Path, [System.IO.FileMode]::Open, [System.IO.FileAccess]::Read, ([System.IO.FileShare]::ReadWrite -bor [System.IO.FileShare]::Delete))
        $sr = New-Object System.IO.StreamReader($fs)
        return $sr.ReadToEnd()
    } catch { return '' }
    finally {
        if ($null -ne $sr) { try { $sr.Dispose() } catch { } }
        if ($null -ne $fs) { try { $fs.Dispose() } catch { } }
    }
}

function Invoke-RtbRunnerDirect {
    param([string]$Body, [hashtable]$EnvVars, [int]$TimeoutMs = 30000)
    $saved = Set-TestEnv -Values $EnvVars
    $runner = New-RtbRunnerScript -Body $Body
    $proc = $null
    try {
        $psi = New-Object System.Diagnostics.ProcessStartInfo
        $psi.FileName = 'powershell.exe'
        $psi.Arguments = '-NoProfile -ExecutionPolicy Bypass -File "' + $runner + '"'
        $psi.WorkingDirectory = $repoRoot
        $psi.UseShellExecute = $false
        $psi.RedirectStandardOutput = $false
        $psi.RedirectStandardError = $false
        $psi.CreateNoWindow = $true
        $proc = [System.Diagnostics.Process]::Start($psi)
        if (-not $proc.WaitForExit($TimeoutMs)) {
            try { $proc.Kill() } catch { }
            return [pscustomobject]@{ ExitCode = -999; StdOut = ''; StdErr = 'timeout' }
        }
        $proc.WaitForExit()
        return [pscustomobject]@{ ExitCode = $proc.ExitCode; StdOut = ''; StdErr = '' }
    } finally {
        Restore-TestEnv -Saved $saved
        if ($null -ne $proc) { try { $proc.Dispose() } catch { } }
    }
}

function Invoke-RtbRunner {
    param([string]$Body, [hashtable]$EnvVars, [int]$TimeoutMs = 30000)
    $saved = Set-TestEnv -Values $EnvVars
    $id = [guid]::NewGuid().ToString('N')
    $runner = Join-Path $tempRoot ("runner-$id.ps1")
    $outFile = Join-Path $tempRoot ("out-$id.txt")
    $errFile = Join-Path $tempRoot ("err-$id.txt")
    [System.IO.File]::WriteAllText($runner, ($mockPreamble + "`n" + $Body + "`nexit `$LASTEXITCODE"), (New-Object System.Text.UTF8Encoding($true)))
    $proc = $null
    try {
        $proc = Start-Process -FilePath 'powershell.exe' -ArgumentList @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ('"' + $runner + '"')) -WorkingDirectory $repoRoot -WindowStyle Hidden -RedirectStandardOutput $outFile -RedirectStandardError $errFile -PassThru -Wait
        $stdout = if (Test-Path -LiteralPath $outFile) { Read-SharedText -Path $outFile } else { '' }
        $stderr = if (Test-Path -LiteralPath $errFile) { Read-SharedText -Path $errFile } else { '' }
        return [pscustomobject]@{ ExitCode = $proc.ExitCode; StdOut = $stdout; StdErr = $stderr }
    } finally {
        Restore-TestEnv -Saved $saved
        if ($null -ne $proc) { try { $proc.Dispose() } catch { } }
    }
}

function New-RtbRunnerScript {
    param([string]$Body)
    $id = [guid]::NewGuid().ToString('N')
    $runner = Join-Path $tempRoot ("runner-$id.ps1")
    [System.IO.File]::WriteAllText($runner, ($mockPreamble + "`n" + $Body + "`nexit `$LASTEXITCODE"), (New-Object System.Text.UTF8Encoding($true)))
    return $runner
}

function Start-RtbRunner {
    param([string]$Body, [hashtable]$EnvVars)
    $saved = Set-TestEnv -Values $EnvVars
    $id = [guid]::NewGuid().ToString('N')
    $outFile = Join-Path $tempRoot ("out-$id.txt")
    $errFile = Join-Path $tempRoot ("err-$id.txt")
    $runner = New-RtbRunnerScript -Body $Body
    try {
        $proc = Start-Process -FilePath 'powershell.exe' -ArgumentList @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ('"' + $runner + '"')) -WorkingDirectory $repoRoot -WindowStyle Hidden -RedirectStandardOutput $outFile -RedirectStandardError $errFile -PassThru
    } finally {
        Restore-TestEnv -Saved $saved
    }
    return [pscustomobject]@{ Process = $proc; OutFile = $outFile; ErrFile = $errFile; Runner = $runner }
}

function Get-SleepSum {
    param([string]$Path)
    $sum = 0
    if (Test-Path -LiteralPath $Path) {
        foreach ($line in @(Get-Content -LiteralPath $Path)) {
            $n = 0
            if ([int]::TryParse(([string]$line).Trim(), [ref]$n)) { $sum += $n }
        }
    }
    return $sum
}

function Wait-FileExists {
    param([string]$Path, [int]$TimeoutMs = 15000)
    $deadline = (Get-Date).AddMilliseconds($TimeoutMs)
    while ((Get-Date) -lt $deadline) {
        if (Test-Path -LiteralPath $Path) { return $true }
        Start-Sleep -Milliseconds 50
    }
    return $false
}

function Invoke-BackoffStartScenario {
    param([string]$Name, [string]$Mode)
    $port = Get-FreeLoopbackPort
    $stateDir = Join-Path $tempRoot ('state-' + $Name)
    $runtimeDir = Join-Path $tempRoot ('runtime-' + $Name)
    New-Item -ItemType Directory -Path $stateDir -Force | Out-Null
    New-Item -ItemType Directory -Path $runtimeDir -Force | Out-Null
    $planFile = Join-Path $tempRoot ('plan-' + $Name + '.txt')
    $readyFile = Join-Path $tempRoot ('ready-' + $Name + '.txt')
    $sleepLog = Join-Path $tempRoot ('sleep-' + $Name + '.txt')
    [System.IO.File]::WriteAllText($planFile, "134`nserve`n")
    $envS = @{
        PORT = [string]$port
        RTB_STATE_DIR = $stateDir
        RTB_ENV_FILE = (Join-Path $tempRoot 'absent.env')
        HISTORY_DB = (Join-Path $runtimeDir 'history.sqlite')
        RTB_STOP_TIMEOUT_MS = '2000'
        RTB_TEST_PLAN_FILE = $planFile
        RTB_TEST_READY_FILE = $readyFile
        RTB_TEST_SLEEP_LOG = $sleepLog
        RTB_TEST_SLEEP_CAP_MS = '400'
        RTB_TEST_TASK_STATE = 'Ready'
        RTB_ECHO = '0'
    }
    $runner = Start-RtbRunner -Body ("& '" + $rtbScript + "' run -Managed -Supervise -NodePath '" + $nodeExe + "'") -EnvVars $envS
    try {
        $deadline = (Get-Date).AddSeconds(12)
        while ((Get-Date) -lt $deadline -and (Read-SharedText -Path $sleepLog).Trim().Length -eq 0) { Start-Sleep -Milliseconds 25 }
        $envCmd = $envS.Clone()
        $envCmd['RTB_TEST_TASK_STATE'] = 'Running'
        $cmdOut = ''
        $cmdOk = $false
        if ($Mode -eq 'restart') {
            $r = Invoke-RtbRunner -Body ("& '" + $rtbScript + "' restart") -EnvVars $envCmd -TimeoutMs 20000
            $cmdOk = ($r.ExitCode -eq 0)
            $cmdOut = $r.StdOut + $r.StdErr
        } else {
            $rStop = Invoke-RtbRunner -Body ("& '" + $rtbScript + "' stop") -EnvVars $envCmd -TimeoutMs 15000
            $rStart = Invoke-RtbRunner -Body ("& '" + $rtbScript + "' start") -EnvVars $envCmd -TimeoutMs 20000
            $cmdOk = ($rStop.ExitCode -eq 0 -and $rStart.ExitCode -eq 0)
            $cmdOut = $rStop.StdOut + $rStart.StdOut + $rStart.StdErr
        }
        $ready = Wait-FileExists -Path $readyFile -TimeoutMs 6000
        $marker = Join-Path $stateDir 'deliberate-stop'
        return [pscustomobject]@{
            Ok = ($cmdOk -and $ready -and -not (Test-Path -LiteralPath $marker))
            Detail = "cmd ok $cmdOk; ready $ready; marker $(Test-Path -LiteralPath $marker); out '$cmdOut'; runnerErr '$(Read-SharedText -Path $runner.ErrFile)'"
        }
    } finally {
        Stop-OwnTestProcess -Ids @(
            (Get-TempLeafPid (Join-Path $stateDir 'launcher.pid')),
            (Get-TempLeafPid (Join-Path $stateDir 'server.pid')),
            (Get-TempLeafPid -Path $readyFile),
            $runner.Process.Id
        )
    }
}

function Start-FakeLauncher {
    param([string]$Name, [int]$Port, [string]$PlanItem = 'hang')
    $stateDir = Join-Path $tempRoot ('state-' + $Name)
    $planFile = Join-Path $tempRoot ('plan-' + $Name + '.txt')
    $readyFile = Join-Path $tempRoot ('ready-' + $Name + '.txt')
    $runtimeDir = Join-Path $tempRoot ('runtime-' + $Name)
    New-Item -ItemType Directory -Path $stateDir -Force | Out-Null
    New-Item -ItemType Directory -Path $runtimeDir -Force | Out-Null
    [System.IO.File]::WriteAllText($planFile, ($PlanItem + "`n"))
    $envVars = @{
        PORT = [string]$Port
        RTB_STATE_DIR = $stateDir
        RTB_ENV_FILE = (Join-Path $tempRoot 'absent.env')
        HISTORY_DB = (Join-Path $runtimeDir 'history.sqlite')
        RTB_STOP_TIMEOUT_MS = '2000'
        RTB_TEST_PLAN_FILE = $planFile
        RTB_TEST_READY_FILE = $readyFile
        RTB_ECHO = '0'
    }
    $saved = Set-TestEnv -Values $envVars
    try {
        $proc = Start-Process -FilePath $nodeExe -ArgumentList @(('"' + $launchScript + '"')) -WorkingDirectory $repoRoot -WindowStyle Hidden -PassThru
    } finally {
        Restore-TestEnv -Saved $saved
    }
    $deadline = (Get-Date).AddSeconds(15)
    while ((Get-Date) -lt $deadline -and -not (Test-Path -LiteralPath $readyFile)) { Start-Sleep -Milliseconds 100 }
    return [pscustomobject]@{
        Process = $proc
        Env = $envVars
        StateDir = $stateDir
        PlanFile = $planFile
        ReadyFile = $readyFile
    }
}

function Stop-OwnTestProcess {
    param([int[]]$Ids)
    foreach ($id in @($Ids)) {
        if ($id -gt 0) {
            try { Stop-Process -Id $id -Force -ErrorAction SilentlyContinue } catch { }
        }
    }
}

function Get-TempLeafPid {
    param([string]$Path)
    try {
        if (-not (Test-Path -LiteralPath $Path)) { return 0 }
        $text = [System.IO.File]::ReadAllText($Path).Trim()
        $n = 0
        if ([int]::TryParse($text, [ref]$n)) { return $n }
    } catch { }
    return 0
}

$startedProcs = New-Object System.Collections.ArrayList
try {
    # (a) plan 134,134,134,0 sleeps 15000,30000,60000.
    try {
        $portA = Get-FreeLoopbackPort
        $stateA = Join-Path $tempRoot 'state-a'
        $runtimeA = Join-Path $tempRoot 'runtime-a'
        New-Item -ItemType Directory -Path $stateA -Force | Out-Null
        New-Item -ItemType Directory -Path $runtimeA -Force | Out-Null
        $planA = Join-Path $tempRoot 'plan-a.txt'
        $sleepA = Join-Path $tempRoot 'sleep-a.txt'
        [System.IO.File]::WriteAllText($planA, "134`n134`n134`n0`n")
        $envA = @{
            PORT = [string]$portA
            RTB_STATE_DIR = $stateA
            RTB_ENV_FILE = (Join-Path $tempRoot 'absent.env')
            HISTORY_DB = (Join-Path $runtimeA 'history.sqlite')
            RTB_STOP_TIMEOUT_MS = '2000'
            RTB_TEST_PLAN_FILE = $planA
            RTB_TEST_SLEEP_LOG = $sleepA
            RTB_TEST_SLEEP_CAP_MS = '0'
            RTB_TEST_TASK_STATE = 'Ready'
        }
        $bodyA = "& '" + $rtbScript + "' run -Managed -Supervise -NodePath '" + $nodeExe + "'"
        $resA = Invoke-RtbRunner -Body $bodyA -EnvVars $envA -TimeoutMs 30000
        $sleepSumA = Get-SleepSum -Path $sleepA
        Check ($resA.ExitCode -eq 0 -and $sleepSumA -eq 105000) 'a: supervise backoff waits 15000+30000+60000 ms' ("exit $($resA.ExitCode); sleep sum $sleepSumA; out $($resA.StdOut); err $($resA.StdErr)")
    } catch {
        Check $false 'a: supervise backoff waits 15000+30000+60000 ms' $_.Exception.Message
    }

    # (b) watch start after hard kill with no last-exit.json writes count 1.
    try {
        $portB = Get-FreeLoopbackPort
        $stateB = Join-Path $tempRoot 'state-b'
        $runtimeB = Join-Path $tempRoot 'runtime-b'
        $startB = Join-Path $tempRoot 'start-b.txt'
        New-Item -ItemType Directory -Path $stateB -Force | Out-Null
        New-Item -ItemType Directory -Path $runtimeB -Force | Out-Null
        $envB = @{
            PORT = [string]$portB
            RTB_STATE_DIR = $stateB
            RTB_ENV_FILE = (Join-Path $tempRoot 'absent.env')
            HISTORY_DB = (Join-Path $runtimeB 'history.sqlite')
            RTB_STOP_TIMEOUT_MS = '2000'
            RTB_TEST_TASK_STATE = 'Ready'
            RTB_TEST_START_LOG = $startB
        }
        $resB = Invoke-RtbRunner -Body ("& '" + $rtbScript + "' watch") -EnvVars $envB -TimeoutMs 20000
        $restartPathB = Join-Path $stateB 'restarts.json'
        $countB = -1
        if (Test-Path -LiteralPath $restartPathB) {
            try { $countB = [int](Get-Content -LiteralPath $restartPathB -Raw | ConvertFrom-Json).count } catch { $countB = -2 }
        }
        $startedB = if (Test-Path -LiteralPath $startB) { [System.IO.File]::ReadAllText($startB) } else { '' }
        Check ($resB.ExitCode -eq 0 -and $startedB -match 'RTB Flow Terminal' -and $countB -eq 1) 'b: watch start with no recorded exit counts restart 1' ("exit $($resB.ExitCode); count $countB; started '$startedB'; err $($resB.StdErr)")
    } catch {
        Check $false 'b: watch start with no recorded exit counts restart 1' $_.Exception.Message
    }

    # (c) unhealthy-port message from watch reaches the daily log while launcher holds it open.
    $launcherC = $null
    try {
        $portC = Get-FreeLoopbackPort
        $launcherC = Start-FakeLauncher -Name 'c' -Port $portC
        [void]$startedProcs.Add($launcherC.Process.Id)
        $deadlineC = (Get-Date).AddSeconds(15)
        while ((Get-Date) -lt $deadlineC -and -not (Test-Path -LiteralPath $launcherC.ReadyFile)) { Start-Sleep -Milliseconds 100 }
        $envC = @{
            PORT = [string]$portC
            RTB_STATE_DIR = $launcherC.StateDir
            RTB_ENV_FILE = (Join-Path $tempRoot 'absent.env')
            HISTORY_DB = (Join-Path $tempRoot 'runtime-c\history.sqlite')
            RTB_STOP_TIMEOUT_MS = '2000'
            RTB_TEST_TASK_STATE = 'Ready'
            RTB_TEST_START_LOG = (Join-Path $tempRoot 'start-c.txt')
        }
        $resC = Invoke-RtbRunner -Body ("& '" + $rtbScript + "' watch") -EnvVars $envC -TimeoutMs 20000
        $logC = Join-Path $repoRoot ('data\logs\rtb-live-' + (Get-Date).ToString('yyyy-MM-dd') + '.log')
        $logTextC = Read-SharedText -Path $logC
        Check ($resC.ExitCode -eq 0 -and $logTextC -match ('port ' + $portC + ' is open but /api/health did not answer')) 'c: unhealthy-port message reaches daily log with live launcher' ("exit $($resC.ExitCode); log '$logTextC'; out $($resC.StdOut); err $($resC.StdErr)")
    } catch {
        Check $false 'c: unhealthy-port message reaches daily log with live launcher' $_.Exception.Message
    } finally {
        if ($null -ne $launcherC) {
            Stop-OwnTestProcess -Ids @(
                (Get-TempLeafPid (Join-Path $launcherC.StateDir 'launcher.pid')),
                (Get-TempLeafPid (Join-Path $launcherC.StateDir 'server.pid')),
                $launcherC.Process.Id
            )
        }
    }

    # (d) aborted restart leaves no deliberate-stop marker.
    $launcherD = $null
    try {
        $portD = Get-FreeLoopbackPort
        $launcherD = Start-FakeLauncher -Name 'd' -Port $portD
        [void]$startedProcs.Add($launcherD.Process.Id)
        $deadlineD = (Get-Date).AddSeconds(15)
        while ((Get-Date) -lt $deadlineD -and -not (Test-Path -LiteralPath $launcherD.ReadyFile)) { Start-Sleep -Milliseconds 100 }
        $envD = @{
            PORT = [string]$portD
            RTB_STATE_DIR = $launcherD.StateDir
            RTB_ENV_FILE = (Join-Path $tempRoot 'absent.env')
            HISTORY_DB = (Join-Path $tempRoot 'runtime-d\history.sqlite')
            RTB_STOP_TIMEOUT_MS = '2000'
        }
        $resD = Invoke-RtbRunner -Body ("& '" + $rtbScript + "' stop") -EnvVars $envD -TimeoutMs 20000
        $markerD = Join-Path $launcherD.StateDir 'deliberate-stop'
        Check ($resD.ExitCode -ne 0 -and -not (Test-Path -LiteralPath $markerD)) 'd: aborted stop leaves no deliberate-stop marker' ("exit $($resD.ExitCode); marker $(Test-Path -LiteralPath $markerD); out $($resD.StdOut); err $($resD.StdErr)")
    } catch {
        Check $false 'd: aborted stop leaves no deliberate-stop marker' $_.Exception.Message
    } finally {
        if ($null -ne $launcherD) {
            Stop-OwnTestProcess -Ids @(
                (Get-TempLeafPid (Join-Path $launcherD.StateDir 'launcher.pid')),
                (Get-TempLeafPid (Join-Path $launcherD.StateDir 'server.pid')),
                $launcherD.Process.Id
            )
        }
    }
    # (e) low-memory message is throttled on change and at most every 30 minutes.
    try {
        $portE = Get-FreeLoopbackPort
        $stateE = Join-Path $tempRoot 'state-e'
        $runtimeE = Join-Path $tempRoot 'runtime-e'
        New-Item -ItemType Directory -Path $stateE -Force | Out-Null
        New-Item -ItemType Directory -Path $runtimeE -Force | Out-Null
        $logE = Join-Path $repoRoot ('data\logs\rtb-live-' + (Get-Date).ToString('yyyy-MM-dd') + '.log')
        $envE = @{
            PORT = [string]$portE
            RTB_STATE_DIR = $stateE
            RTB_ENV_FILE = (Join-Path $tempRoot 'absent.env')
            HISTORY_DB = (Join-Path $runtimeE 'history.sqlite')
            RTB_TEST_TASK_STATE = 'Ready'
            RTB_TEST_LOW_MEM = '1'
            RTB_TEST_LARGEST_NAME = 'pythonA'
            RTB_TEST_START_LOG = (Join-Path $tempRoot 'start-e.txt')
        }
        $beforeE = ([regex]::Matches((Read-SharedText -Path $logE), 'low free commit memory')).Count
        $r1 = Invoke-RtbRunner -Body ("& '" + $rtbScript + "' watch") -EnvVars $envE
        $t1 = Read-SharedText -Path $logE
        $c1 = ([regex]::Matches($t1, 'low free commit memory')).Count
        $envE['RTB_TEST_LARGEST_NAME'] = 'pythonA'
        $r2 = Invoke-RtbRunner -Body ("& '" + $rtbScript + "' watch") -EnvVars $envE
        $c2 = ([regex]::Matches((Read-SharedText -Path $logE), 'low free commit memory')).Count
        $envE['RTB_TEST_LARGEST_NAME'] = 'pythonB'
        $r3 = Invoke-RtbRunner -Body ("& '" + $rtbScript + "' watch") -EnvVars $envE
        $t3 = Read-SharedText -Path $logE
        $c3 = ([regex]::Matches($t3, 'low free commit memory')).Count
        $throttleFile = Join-Path $stateE 'log-throttle.json'
        $c4 = $c3
        if (Test-Path -LiteralPath $throttleFile) {
            try {
                $thr = Get-Content -LiteralPath $throttleFile -Raw | ConvertFrom-Json
                if ($null -ne $thr.memory) {
                    $thr.memory.lastAt = (Get-Date).AddMinutes(-31).ToUniversalTime().ToString('o')
                    [System.IO.File]::WriteAllText($throttleFile, ($thr | ConvertTo-Json -Compress -Depth 6))
                    $r4 = Invoke-RtbRunner -Body ("& '" + $rtbScript + "' watch") -EnvVars $envE
                    $c4 = ([regex]::Matches((Read-SharedText -Path $logE), 'low free commit memory')).Count
                }
            } catch { }
        }
        $okE = ($r1.ExitCode -eq 0 -and ($c1 - $beforeE) -eq 1 -and $t1 -match 'pythonA' -and $c2 -eq $c1 -and ($c3 - $c2) -eq 1 -and $t3 -match 'pythonB' -and ($c4 - $c3) -eq 1)
        Check $okE 'e: low-memory log warning is throttled on change and 30 min' ("before $beforeE c1 $c1 c2 $c2 c3 $c3 c4 $c4; errs $($r1.StdErr)|$($r2.StdErr)|$($r3.StdErr)")
    } catch {
        Check $false 'e: low-memory log warning is throttled on change and 30 min' $_.Exception.Message
    }

    # (f) unsigned native exit code is preserved and counted.
    try {
        $portF = Get-FreeLoopbackPort
        $stateF = Join-Path $tempRoot 'state-f'
        $runtimeF = Join-Path $tempRoot 'runtime-f'
        New-Item -ItemType Directory -Path $stateF -Force | Out-Null
        New-Item -ItemType Directory -Path $runtimeF -Force | Out-Null
        [System.IO.File]::WriteAllText((Join-Path $stateF 'last-exit.json'), '{"exitCode":3221225477}')
        $envF = @{
            PORT = [string]$portF
            RTB_STATE_DIR = $stateF
            RTB_ENV_FILE = (Join-Path $tempRoot 'absent.env')
            HISTORY_DB = (Join-Path $runtimeF 'history.sqlite')
            RTB_TEST_TASK_STATE = 'Ready'
            RTB_TEST_START_LOG = (Join-Path $tempRoot 'start-f.txt')
        }
        $resF = Invoke-RtbRunner -Body ("& '" + $rtbScript + "' watch") -EnvVars $envF
        $stateJsonF = Read-SharedText -Path (Join-Path $stateF 'restarts.json')
        $stateObjF = $null
        if ($stateJsonF) { try { $stateObjF = $stateJsonF | ConvertFrom-Json } catch { } }
        Check ($resF.ExitCode -eq 0 -and $null -ne $stateObjF -and [string]$stateObjF.count -eq '1' -and [string]$stateObjF.lastExitCode -eq '3221225477') 'f: unsigned native exit code preserved' ("exit $($resF.ExitCode); json '$stateJsonF'; err $($resF.StdErr)")
    } catch {
        Check $false 'f: unsigned native exit code preserved' $_.Exception.Message
    }

    # (g) invalid restarts.json count does not kill the supervisor; state write is atomic.
    try {
        $portG = Get-FreeLoopbackPort
        $stateG = Join-Path $tempRoot 'state-g'
        $runtimeG = Join-Path $tempRoot 'runtime-g'
        New-Item -ItemType Directory -Path $stateG -Force | Out-Null
        New-Item -ItemType Directory -Path $runtimeG -Force | Out-Null
        $planG = Join-Path $tempRoot 'plan-g.txt'
        $sleepG = Join-Path $tempRoot 'sleep-g.txt'
        [System.IO.File]::WriteAllText($planG, "134`n0`n")
        [System.IO.File]::WriteAllText((Join-Path $stateG 'restarts.json'), '{"count":"x","consecutive":"bad"}')
        $envG = @{
            PORT = [string]$portG
            RTB_STATE_DIR = $stateG
            RTB_ENV_FILE = (Join-Path $tempRoot 'absent.env')
            HISTORY_DB = (Join-Path $runtimeG 'history.sqlite')
            RTB_TEST_PLAN_FILE = $planG
            RTB_TEST_SLEEP_LOG = $sleepG
            RTB_TEST_SLEEP_CAP_MS = '0'
            RTB_TEST_TASK_STATE = 'Ready'
        }
        $resG = Invoke-RtbRunner -Body ("& '" + $rtbScript + "' run -Managed -Supervise -NodePath '" + $nodeExe + "'") -EnvVars $envG
        $sleepSumG = Get-SleepSum -Path $sleepG
        $objG = $null
        $jsonG = Read-SharedText -Path (Join-Path $stateG 'restarts.json')
        if ($jsonG) { try { $objG = $jsonG | ConvertFrom-Json } catch { } }
        $tmpsG = @(Get-ChildItem -LiteralPath $stateG -Filter '*.tmp' -ErrorAction SilentlyContinue)
        Check ($resG.ExitCode -eq 0 -and $sleepSumG -eq 15000 -and $null -ne $objG -and [string]$objG.count -eq '1' -and $tmpsG.Count -eq 0) 'g: malformed restart state tolerated and written via temp rename' ("exit $($resG.ExitCode); sleep sum $sleepSumG; json '$jsonG'; tmp $($tmpsG.Count); err $($resG.StdErr)")
    } catch {
        Check $false 'g: malformed restart state tolerated and written via temp rename' $_.Exception.Message
    }

    # (h) clean exit 0 is treated as deliberate stop (marker written).
    try {
        $portH = Get-FreeLoopbackPort
        $stateH = Join-Path $tempRoot 'state-h'
        $runtimeH = Join-Path $tempRoot 'runtime-h'
        New-Item -ItemType Directory -Path $stateH -Force | Out-Null
        New-Item -ItemType Directory -Path $runtimeH -Force | Out-Null
        $planH = Join-Path $tempRoot 'plan-h.txt'
        [System.IO.File]::WriteAllText($planH, "0`n")
        $envH = @{
            PORT = [string]$portH
            RTB_STATE_DIR = $stateH
            RTB_ENV_FILE = (Join-Path $tempRoot 'absent.env')
            HISTORY_DB = (Join-Path $runtimeH 'history.sqlite')
            RTB_TEST_PLAN_FILE = $planH
            RTB_TEST_TASK_STATE = 'Ready'
        }
        $resH = Invoke-RtbRunner -Body ("& '" + $rtbScript + "' run -Managed -Supervise -NodePath '" + $nodeExe + "'") -EnvVars $envH
        $markerH = Join-Path $stateH 'deliberate-stop'
        Check ($resH.ExitCode -eq 0 -and (Test-Path -LiteralPath $markerH)) 'h: clean exit 0 records deliberate stop marker' ("exit $($resH.ExitCode); marker $(Test-Path -LiteralPath $markerH); err $($resH.StdErr)")
    } catch {
        Check $false 'h: clean exit 0 records deliberate stop marker' $_.Exception.Message
    }

    # (i) marker write failure is reported, stop still stops, and returns non-zero.
    $launcherI = $null
    try {
        $portI = Get-FreeLoopbackPort
        $launcherI = Start-FakeLauncher -Name 'i' -Port $portI -PlanItem 'serve'
        [void]$startedProcs.Add($launcherI.Process.Id)
        $deadlineI = (Get-Date).AddSeconds(15)
        while ((Get-Date) -lt $deadlineI -and -not (Test-Path -LiteralPath $launcherI.ReadyFile)) { Start-Sleep -Milliseconds 100 }
        $markerDirI = Join-Path $launcherI.StateDir 'deliberate-stop'
        New-Item -ItemType Directory -Path $markerDirI -Force | Out-Null
        $envI = @{
            PORT = [string]$portI
            RTB_STATE_DIR = $launcherI.StateDir
            RTB_ENV_FILE = (Join-Path $tempRoot 'absent.env')
            HISTORY_DB = (Join-Path $tempRoot 'runtime-i\history.sqlite')
            RTB_STOP_TIMEOUT_MS = '5000'
        }
        $resI = Invoke-RtbRunner -Body ("& '" + $rtbScript + "' stop") -EnvVars $envI
        $serverPidI = Get-TempLeafPid -Path $launcherI.ReadyFile
        Start-Sleep -Milliseconds 300
        $aliveI = $null -ne (Get-Process -Id $serverPidI -ErrorAction SilentlyContinue)
        $textI = $resI.StdOut + $resI.StdErr
        Check ($resI.ExitCode -ne 0 -and $textI -match 'deliberate-stop' -and -not $aliveI) 'i: marker write error reported, stop still stops, non-zero' ("exit $($resI.ExitCode); alive $aliveI; out $textI; err $($resI.StdErr)")
    } catch {
        Check $false 'i: marker write error reported, stop still stops, non-zero' $_.Exception.Message
    } finally {
        if ($null -ne $launcherI) {
            Stop-OwnTestProcess -Ids @(
                (Get-TempLeafPid (Join-Path $launcherI.StateDir 'launcher.pid')),
                (Get-TempLeafPid (Join-Path $launcherI.StateDir 'server.pid')),
                (Get-TempLeafPid -Path $launcherI.ReadyFile),
                $launcherI.Process.Id
            )
        }
    }

    # (j) unsupervised managed run exit 0 records deliberate stop; watch does not start task.
    try {
        $portJ = Get-FreeLoopbackPort
        $stateJ = Join-Path $tempRoot 'state-j'
        $runtimeJ = Join-Path $tempRoot 'runtime-j'
        New-Item -ItemType Directory -Path $stateJ -Force | Out-Null
        New-Item -ItemType Directory -Path $runtimeJ -Force | Out-Null
        $planJ = Join-Path $tempRoot 'plan-j.txt'
        [System.IO.File]::WriteAllText($planJ, "0`n")
        $bootJ = (Get-Date).ToUniversalTime().AddHours(-2).ToString('o')
        $envJ = @{
            PORT = [string]$portJ
            RTB_STATE_DIR = $stateJ
            RTB_ENV_FILE = (Join-Path $tempRoot 'absent.env')
            HISTORY_DB = (Join-Path $runtimeJ 'history.sqlite')
            RTB_TEST_PLAN_FILE = $planJ
            RTB_TEST_TASK_STATE = 'Ready'
            RTB_TEST_BOOT_UTC = $bootJ
        }
        $resJ = Invoke-RtbRunner -Body ("& '" + $rtbScript + "' run -Managed -NodePath '" + $nodeExe + "'") -EnvVars $envJ
        $markerJ = Join-Path $stateJ 'deliberate-stop'
        $startJ = Join-Path $tempRoot 'start-j.txt'
        $envJW = @{
            PORT = [string]$portJ
            RTB_STATE_DIR = $stateJ
            RTB_ENV_FILE = (Join-Path $tempRoot 'absent.env')
            HISTORY_DB = (Join-Path $runtimeJ 'history.sqlite')
            RTB_TEST_TASK_STATE = 'Ready'
            RTB_TEST_START_LOG = $startJ
            RTB_TEST_BOOT_UTC = $bootJ
        }
        $resJW = Invoke-RtbRunner -Body ("& '" + $rtbScript + "' watch") -EnvVars $envJW
        $startedJ = Read-SharedText -Path $startJ
        Check ($resJ.ExitCode -eq 0 -and (Test-Path -LiteralPath $markerJ) -and -not ($startedJ -match 'RTB Flow Terminal')) 'j: unsupervised exit 0 marks deliberate stop; watch does not start' ("exit $($resJ.ExitCode); marker $(Test-Path -LiteralPath $markerJ); started '$startedJ'; err $($resJ.StdErr)")
    } catch {
        Check $false 'j: unsupervised exit 0 marks deliberate stop; watch does not start' $_.Exception.Message
    }

    # (k) failed scheduled-task query is reported, not treated as uninstalled.
    try {
        $portK = Get-FreeLoopbackPort
        $stateK = Join-Path $tempRoot 'state-k'
        $runtimeK = Join-Path $tempRoot 'runtime-k'
        New-Item -ItemType Directory -Path $stateK -Force | Out-Null
        New-Item -ItemType Directory -Path $runtimeK -Force | Out-Null
        $startK = Join-Path $tempRoot 'start-k.txt'
        $logK = Join-Path $repoRoot ('data\logs\rtb-live-' + (Get-Date).ToString('yyyy-MM-dd') + '.log')
        $beforeK = Read-SharedText -Path $logK
        $envK = @{
            PORT = [string]$portK
            RTB_STATE_DIR = $stateK
            RTB_ENV_FILE = (Join-Path $tempRoot 'absent.env')
            HISTORY_DB = (Join-Path $runtimeK 'history.sqlite')
            RTB_TEST_TASK_QUERY_FAIL = '1'
            RTB_TEST_START_LOG = $startK
            RTB_TEST_TASK_STATE = 'Ready'
        }
        $resK = Invoke-RtbRunner -Body ("& '" + $rtbScript + "' watch") -EnvVars $envK
        $afterK = Read-SharedText -Path $logK
        $deltaK = if ($afterK.Length -gt $beforeK.Length) { $afterK.Substring($beforeK.Length) } else { $afterK }
        $startedK = Read-SharedText -Path $startK
        Check ($deltaK -match 'could not query' -and $deltaK -notmatch 'not installed' -and -not ($startedK -match 'RTB Flow Terminal')) 'k: failed task query reported, not called uninstalled' ("delta '$deltaK'; started '$startedK'; exit $($resK.ExitCode)")
    } catch {
        Check $false 'k: failed task query reported, not called uninstalled' $_.Exception.Message
    }

    # (l) status shows marker and next retry.
    try {
        $portL = Get-FreeLoopbackPort
        $stateL = Join-Path $tempRoot 'state-l'
        $runtimeL = Join-Path $tempRoot 'runtime-l'
        New-Item -ItemType Directory -Path $stateL -Force | Out-Null
        New-Item -ItemType Directory -Path $runtimeL -Force | Out-Null
        $bootL = (Get-Date).ToUniversalTime().AddHours(-2).ToString('o')
        [System.IO.File]::WriteAllText((Join-Path $stateL 'deliberate-stop'), (Get-Date).ToUniversalTime().ToString('o'))
        $nextAtL = (Get-Date).ToUniversalTime().AddMinutes(10).ToString('o')
        $restartsL = '{"count":3,"consecutive":5,"lastAt":"' + (Get-Date).ToUniversalTime().ToString('o') + '","lastExitCode":134,"nextAttemptAt":"' + $nextAtL + '"}'
        [System.IO.File]::WriteAllText((Join-Path $stateL 'restarts.json'), $restartsL)
        $envL = @{
            PORT = [string]$portL
            RTB_STATE_DIR = $stateL
            RTB_ENV_FILE = (Join-Path $tempRoot 'absent.env')
            HISTORY_DB = (Join-Path $runtimeL 'history.sqlite')
            RTB_TEST_TASK_STATE = 'Ready'
            RTB_TEST_BOOT_UTC = $bootL
        }
        $resL = Invoke-RtbRunner -Body ("& '" + $rtbScript + "' status") -EnvVars $envL
        $outL = $resL.StdOut + $resL.StdErr
        $okStatusL = ($outL -match 'Automatic restarts: 3') -and ($outL -match 'Deliberate stop marker: PRESENT') -and ($outL -match 'next retry')
        Check $okStatusL 'l: status shows marker and next retry' ("status ok $okStatusL; status '$outL'; err $($resL.StdErr)")
    } catch {
        Check $false 'l: status shows marker and next retry' $_.Exception.Message
    }

    # (m) docs repairs and watchdog documentation.
    try {
        $docs = [System.IO.File]::ReadAllText((Join-Path $PSScriptRoot '..\..\docs\rtb\operations-windows.md'))
        $okDocs = ($docs.Contains('Run `.\rtb install` from **PowerShell as Administrator**.')) -and ($docs -match "(?s)Task Scheduler's End.*watchdog.*rtb stop") -and ($docs -match 'reboot') -and ($docs -match 'old-style')
        Check $okDocs 'm: docs fix install line and cover End/reboot/old-style task' ("install line $($docs.Contains('Run `.\rtb install` from **PowerShell as Administrator**.'))")
    } catch {
        Check $false 'm: docs fix install line and cover End/reboot/old-style task' $_.Exception.Message
    }
    # (1) restart and stop-then-start during backoff bring the server up with no marker.
    try {
        $r1a = Invoke-BackoffStartScenario -Name '1a' -Mode 'restart'
        Check $r1a.Ok '1: restart during backoff ends listening with no marker' $r1a.Detail
        $r1b = Invoke-BackoffStartScenario -Name '1b' -Mode 'stopstart'
        Check $r1b.Ok '1: stop then start during backoff ends listening with no marker' $r1b.Detail
    } catch {
        Check $false '1: restart/stop-start during backoff ends listening with no marker' $_.Exception.Message
    }

    # (2) marker present, plan 134,serve, start retries and ends listening.
    $taskPids2 = @()
    try {
        $port2 = Get-FreeLoopbackPort
        $state2 = Join-Path $tempRoot 'state-2'
        $runtime2 = Join-Path $tempRoot 'runtime-2'
        New-Item -ItemType Directory -Path $state2 -Force | Out-Null
        New-Item -ItemType Directory -Path $runtime2 -Force | Out-Null
        $plan2 = Join-Path $tempRoot 'plan-2.txt'
        $ready2 = Join-Path $tempRoot 'ready-2.txt'
        $sleep2 = Join-Path $tempRoot 'sleep-2.txt'
        $start2 = Join-Path $tempRoot 'start-2.txt'
        $taskPidLog2 = Join-Path $tempRoot 'taskpid-2.txt'
        $taskOut2 = Join-Path $tempRoot 'task-out-2.txt'
        $taskErr2 = Join-Path $tempRoot 'task-err-2.txt'
        [System.IO.File]::WriteAllText($plan2, "134`nserve`n")
        [System.IO.File]::WriteAllText((Join-Path $state2 'deliberate-stop'), (Get-Date).ToUniversalTime().ToString('o'))
        $taskRunner2 = New-RtbRunnerScript -Body ("& '" + $rtbScript + "' run -Managed -Supervise -NodePath '" + $nodeExe + "'")
        $boot2 = (Get-Date).ToUniversalTime().AddHours(-2).ToString('o')
        $env2 = @{
            PORT = [string]$port2
            RTB_STATE_DIR = $state2
            RTB_ENV_FILE = (Join-Path $tempRoot 'absent.env')
            HISTORY_DB = (Join-Path $runtime2 'history.sqlite')
            RTB_TEST_PLAN_FILE = $plan2
            RTB_TEST_READY_FILE = $ready2
            RTB_TEST_SLEEP_LOG = $sleep2
            RTB_TEST_SLEEP_CAP_MS = '20'
            RTB_TEST_TASK_STATE = 'Ready'
            RTB_TEST_TASK_RUNNER = $taskRunner2
            RTB_TEST_TASK_PID_LOG = $taskPidLog2
            RTB_TEST_TASK_OUT = $taskOut2
            RTB_TEST_TASK_ERR = $taskErr2
            RTB_TEST_START_LOG = $start2
            RTB_TEST_BOOT_UTC = $boot2
            RTB_ECHO = '0'
        }
        $res2 = Invoke-RtbRunnerDirect -Body ("& '" + $rtbScript + "' start") -EnvVars $env2 -TimeoutMs 20000
        $readyOk2 = Wait-FileExists -Path $ready2 -TimeoutMs 5000
        $marker2 = Join-Path $state2 'deliberate-stop'
        $taskPids2 = @((Read-SharedText -Path $taskPidLog2) -split '\s+' | Where-Object { $_ -match '^\d+$' } | ForEach-Object { [int]$_ })
        Check ($res2.ExitCode -eq 0 -and $readyOk2 -and -not (Test-Path -LiteralPath $marker2)) '2: explicit start with marker retries 134 then serves' ("exit $($res2.ExitCode); ready $readyOk2; marker $(Test-Path -LiteralPath $marker2); out $($res2.StdOut) $($res2.StdErr); taskOut '$(Read-SharedText -Path $taskOut2)'; taskErr '$(Read-SharedText -Path $taskErr2)'")
    } catch {
        Check $false '2: explicit start with marker retries 134 then serves' $_.Exception.Message
    } finally {
        Stop-OwnTestProcess -Ids @($taskPids2 + @(
            (Get-TempLeafPid (Join-Path $state2 'launcher.pid')),
            (Get-TempLeafPid (Join-Path $state2 'server.pid')),
            (Get-TempLeafPid -Path $ready2)
        ))
    }

    # (3) stale/future/corrupt markers let a boot run proceed; current-boot marker blocks it.
    try {
        $boot3 = (Get-Date).ToUniversalTime().AddHours(-2).ToString('o')
        $cases3 = @(
            @{ Name = 'stale'; Kind = 'run'; Marker = (Get-Date).ToUniversalTime().AddHours(-4).ToString('o') },
            @{ Name = 'future'; Kind = 'run'; Marker = (Get-Date).ToUniversalTime().AddHours(2).ToString('o') },
            @{ Name = 'corrupt'; Kind = 'run'; Marker = 'not-a-marker-time' },
            @{ Name = 'current'; Kind = 'block'; Marker = (Get-Date).ToUniversalTime().AddMinutes(-1).ToString('o') }
        )
        foreach ($case3 in $cases3) {
            $port3 = Get-FreeLoopbackPort
            $state3 = Join-Path $tempRoot ('state-3-' + $case3.Name)
            $runtime3 = Join-Path $tempRoot ('runtime-3-' + $case3.Name)
            New-Item -ItemType Directory -Path $state3 -Force | Out-Null
            New-Item -ItemType Directory -Path $runtime3 -Force | Out-Null
            $plan3 = Join-Path $tempRoot ('plan-3-' + $case3.Name + '.txt')
            $sleep3 = Join-Path $tempRoot ('sleep-3-' + $case3.Name + '.txt')
            [System.IO.File]::WriteAllText($plan3, "134`n0`n")
            [System.IO.File]::WriteAllText((Join-Path $state3 'deliberate-stop'), $case3.Marker)
            $env3 = @{
                PORT = [string]$port3
                RTB_STATE_DIR = $state3
                RTB_ENV_FILE = (Join-Path $tempRoot 'absent.env')
                HISTORY_DB = (Join-Path $runtime3 'history.sqlite')
                RTB_TEST_PLAN_FILE = $plan3
                RTB_TEST_SLEEP_LOG = $sleep3
                RTB_TEST_SLEEP_CAP_MS = '0'
                RTB_TEST_TASK_STATE = 'Ready'
                RTB_TEST_BOOT_UTC = $boot3
            }
            $res3 = Invoke-RtbRunner -Body ("& '" + $rtbScript + "' run -Managed -Supervise -NodePath '" + $nodeExe + "'") -EnvVars $env3 -TimeoutMs 15000
            $planLeft3 = (Read-SharedText -Path $plan3).Trim()
            $sleepSum3 = Get-SleepSum -Path $sleep3
            if ($case3.Kind -eq 'run') {
                Check ($res3.ExitCode -eq 0 -and $planLeft3 -eq '' -and $sleepSum3 -eq 15000) ("3: " + $case3.Name + " marker permits boot run") ("exit $($res3.ExitCode); plan '$planLeft3'; sleep $sleepSum3; out $($res3.StdOut); err $($res3.StdErr)")
            } else {
                Check ($res3.ExitCode -eq 0 -and $planLeft3 -match '134' -and $sleepSum3 -eq 0 -and (Test-Path -LiteralPath (Join-Path $state3 'deliberate-stop'))) '3: current-boot marker blocks managed run' ("exit $($res3.ExitCode); plan '$planLeft3'; sleep $sleepSum3; err $($res3.StdErr)")
            }
        }
    } catch {
        Check $false '3: marker boot-time decisions' $_.Exception.Message
    }

    # (5) low-memory throttle ignores changing free-memory figure for same process name/PID.
    try {
        $port5 = Get-FreeLoopbackPort
        $state5 = Join-Path $tempRoot 'state-5'
        $runtime5 = Join-Path $tempRoot 'runtime-5'
        New-Item -ItemType Directory -Path $state5 -Force | Out-Null
        New-Item -ItemType Directory -Path $runtime5 -Force | Out-Null
        $log5 = Join-Path $repoRoot ('data\logs\rtb-live-' + (Get-Date).ToString('yyyy-MM-dd') + '.log')
        $before5 = ([regex]::Matches((Read-SharedText -Path $log5), 'low free commit memory')).Count
        $base5 = @{
            PORT = [string]$port5
            RTB_STATE_DIR = $state5
            RTB_ENV_FILE = (Join-Path $tempRoot 'absent.env')
            HISTORY_DB = (Join-Path $runtime5 'history.sqlite')
            RTB_TEST_TASK_STATE = 'Ready'
            RTB_TEST_LOW_MEM = '1'
            RTB_TEST_LARGEST_NAME = 'pythonSame'
            RTB_TEST_START_LOG = (Join-Path $tempRoot 'start-5.txt')
        }
        $e5a = $base5.Clone(); $e5a['RTB_TEST_FREE_KB'] = '102400'
        $e5b = $base5.Clone(); $e5b['RTB_TEST_FREE_KB'] = '204800'
        $r5a = Invoke-RtbRunner -Body ("& '" + $rtbScript + "' watch") -EnvVars $e5a
        $r5b = Invoke-RtbRunner -Body ("& '" + $rtbScript + "' watch") -EnvVars $e5b
        $after5 = ([regex]::Matches((Read-SharedText -Path $log5), 'low free commit memory')).Count
        Check ($r5a.ExitCode -eq 0 -and $r5b.ExitCode -eq 0 -and ($after5 - $before5) -eq 1) '5: low-memory warning throttled despite changing free MB' ("delta $($after5 - $before5); errs $($r5a.StdErr)|$($r5b.StdErr)")
    } catch {
        Check $false '5: low-memory warning throttled despite changing free MB' $_.Exception.Message
    }

    # (6) aborted restart/stop with supervised launcher leaves no marker; prior marker restored, not removed.
    $runner6 = $null
    try {
        $port6 = Get-FreeLoopbackPort
        $state6 = Join-Path $tempRoot 'state-6'
        $runtime6 = Join-Path $tempRoot 'runtime-6'
        New-Item -ItemType Directory -Path $state6 -Force | Out-Null
        New-Item -ItemType Directory -Path $runtime6 -Force | Out-Null
        $plan6 = Join-Path $tempRoot 'plan-6.txt'
        $ready6 = Join-Path $tempRoot 'ready-6.txt'
        [System.IO.File]::WriteAllText($plan6, "hang`n")
        $env6 = @{
            PORT = [string]$port6
            RTB_STATE_DIR = $state6
            RTB_ENV_FILE = (Join-Path $tempRoot 'absent.env')
            HISTORY_DB = (Join-Path $runtime6 'history.sqlite')
            RTB_TEST_PLAN_FILE = $plan6
            RTB_TEST_READY_FILE = $ready6
            RTB_TEST_TASK_STATE = 'Ready'
            RTB_ECHO = '0'
        }
        $runner6 = Start-RtbRunner -Body ("& '" + $rtbScript + "' run -Managed -Supervise -NodePath '" + $nodeExe + "'") -EnvVars $env6
        $ready6Ok = Wait-FileExists -Path $ready6 -TimeoutMs 15000
        $envCmd6 = $env6.Clone()
        $envCmd6['RTB_STOP_TIMEOUT_MS'] = '2000'
        $envCmd6['RTB_TEST_SLEEP_CAP_MS'] = '100'
        $marker6 = Join-Path $state6 'deliberate-stop'
        $r6 = Invoke-RtbRunner -Body ("& '" + $rtbScript + "' restart") -EnvVars $envCmd6 -TimeoutMs 150000
        $alive6 = $null -ne (Get-Process -Id (Get-TempLeafPid -Path $ready6) -ErrorAction SilentlyContinue)
        Check ($alive6 -and $r6.StdOut -match 'still running; nothing was started' -and $r6.StdOut -match 'rtb status') '6a: restart of a server that never closes leaves it running and points to rtb status' ("alive $alive6; out $($r6.StdOut)")
        Check ($ready6Ok -and $r6.ExitCode -ne 0 -and -not (Test-Path -LiteralPath $marker6)) '6: aborted restart with supervised launcher leaves no marker' ("ready $ready6Ok; exit $($r6.ExitCode); marker $(Test-Path -LiteralPath $marker6); out $($r6.StdOut) $($r6.StdErr)")
        [System.IO.File]::WriteAllText($marker6, 'preexisting-marker')
        $r6b = Invoke-RtbRunner -Body ("& '" + $rtbScript + "' stop") -EnvVars $envCmd6 -TimeoutMs 15000
        $after6b = Read-SharedText -Path $marker6
        Check ($r6b.ExitCode -ne 0 -and $after6b -eq 'preexisting-marker') '6b: failed stop restores prior marker it overwrote' ("exit $($r6b.ExitCode); marker '$after6b'; out $($r6b.StdOut) $($r6b.StdErr)")
    } catch {
        Check $false '6: aborted restart supervised/prior marker' $_.Exception.Message
    } finally {
        if ($null -ne $runner6) {
            Stop-OwnTestProcess -Ids @(
                (Get-TempLeafPid (Join-Path $state6 'launcher.pid')),
                (Get-TempLeafPid (Join-Path $state6 'server.pid')),
                (Get-TempLeafPid -Path $ready6),
                $runner6.Process.Id
            )
        }
    }
    # (7) a marker written between the first clear and task start does not block restart.
    $taskPids7 = @()
    try {
        $port7 = Get-FreeLoopbackPort
        $state7 = Join-Path $tempRoot 'state-7'
        $runtime7 = Join-Path $tempRoot 'runtime-7'
        New-Item -ItemType Directory -Path $state7 -Force | Out-Null
        New-Item -ItemType Directory -Path $runtime7 -Force | Out-Null
        $plan7 = Join-Path $tempRoot 'plan-7.txt'
        $ready7 = Join-Path $tempRoot 'ready-7.txt'
        $taskPidLog7 = Join-Path $tempRoot 'taskpid-7.txt'
        $start7 = Join-Path $tempRoot 'start-7.txt'
        [System.IO.File]::WriteAllText($plan7, "serve`n")
        $taskRunner7 = New-RtbRunnerScript -Body ("& '" + $rtbScript + "' run -Managed -Supervise -NodePath '" + $nodeExe + "'")
        $boot7 = (Get-Date).ToUniversalTime().AddHours(-2).ToString('o')
        $env7 = @{
            PORT = [string]$port7
            RTB_STATE_DIR = $state7
            RTB_ENV_FILE = (Join-Path $tempRoot 'absent.env')
            HISTORY_DB = (Join-Path $runtime7 'history.sqlite')
            RTB_TEST_PLAN_FILE = $plan7
            RTB_TEST_READY_FILE = $ready7
            RTB_TEST_TASK_STATE = 'Ready'
            RTB_TEST_TASK_RUNNER = $taskRunner7
            RTB_TEST_TASK_PID_LOG = $taskPidLog7
            RTB_TEST_START_LOG = $start7
            RTB_TEST_BOOT_UTC = $boot7
            RTB_TEST_MARKER_ON_TASK_QUERY = '1'
            RTB_ECHO = '0'
        }
        $res7 = Invoke-RtbRunnerDirect -Body ("& '" + $rtbScript + "' start") -EnvVars $env7 -TimeoutMs 8000
        $ready7Ok = Wait-FileExists -Path $ready7 -TimeoutMs 5000
        $marker7 = Join-Path $state7 'deliberate-stop'
        $taskPids7 = @((Read-SharedText -Path $taskPidLog7) -split '\s+' | Where-Object { $_ -match '^\d+$' } | ForEach-Object { [int]$_ })
        Check ($res7.ExitCode -eq 0 -and $ready7Ok -and -not (Test-Path -LiteralPath $marker7)) '7: late marker before task start does not block restart' ("exit $($res7.ExitCode); ready $ready7Ok; marker $(Test-Path -LiteralPath $marker7)")
    } catch {
        Check $false '7: late marker before task start does not block restart' $_.Exception.Message
    } finally {
        Stop-OwnTestProcess -Ids @($taskPids7 + @(
            (Get-TempLeafPid (Join-Path $state7 'launcher.pid')),
            (Get-TempLeafPid (Join-Path $state7 'server.pid')),
            (Get-TempLeafPid -Path $ready7)
        ))
    }

    # (9)-(14) restart against a server that closes slowly or badly, and against a newer owner's stop.
    function New-RestartScenario {
        param([string]$Name, [string]$Plan)
        $port = Get-FreeLoopbackPort
        $state = Join-Path $tempRoot ('state-' + $Name)
        New-Item -ItemType Directory -Path $state -Force | Out-Null
        New-Item -ItemType Directory -Path (Join-Path $tempRoot ('runtime-' + $Name)) -Force | Out-Null
        $planFile = Join-Path $tempRoot ('plan-' + $Name + '.txt')
        [System.IO.File]::WriteAllText($planFile, "$Plan`nserve`n")
        $envS = @{
            PORT = [string]$port
            RTB_STATE_DIR = $state
            RTB_ENV_FILE = (Join-Path $tempRoot 'absent.env')
            HISTORY_DB = (Join-Path $tempRoot ('runtime-' + $Name + '\history.sqlite'))
            RTB_STOP_TIMEOUT_MS = '1000'
            RTB_TEST_PLAN_FILE = $planFile
            RTB_TEST_READY_FILE = (Join-Path $tempRoot ('ready-' + $Name + '.txt'))
            RTB_TEST_TASK_STATE = 'Ready'
            RTB_TEST_TASK_RUNNER = (New-RtbRunnerScript -Body ("& '" + $rtbScript + "' run -Managed -Supervise -NodePath '" + $nodeExe + "'"))
            RTB_TEST_TASK_PID_LOG = (Join-Path $tempRoot ('taskpid-' + $Name + '.txt'))
            RTB_TEST_START_LOG = (Join-Path $tempRoot ('start-' + $Name + '.txt'))
            RTB_TEST_SLEEP_CAP_MS = '1000'
            RTB_ECHO = '0'
        }
        $runner = Start-RtbRunner -Body ("& '" + $rtbScript + "' run -Managed -Supervise -NodePath '" + $nodeExe + "'") -EnvVars $envS
        $ready = Wait-FileExists -Path $envS.RTB_TEST_READY_FILE -TimeoutMs 20000
        return [pscustomobject]@{ Port = $port; State = $state; Env = $envS; Runner = $runner; Ready = $ready; Marker = (Join-Path $state 'deliberate-stop') }
    }
    # Not -Wait: that also waits for the server the command leaves running.
    function Invoke-RtbCommand {
        param([string]$Command, [hashtable]$EnvVars, [int]$TimeoutMs = 90000)
        $run = Start-RtbRunner -Body ("& '" + $rtbScript + "' " + $Command) -EnvVars $EnvVars
        $null = $run.Process.Handle
        return Wait-RtbCommand -Run $run -TimeoutMs $TimeoutMs
    }
    function Wait-RtbCommand {
        param($Run, [int]$TimeoutMs = 90000)
        $code = -999
        if ($Run.Process.WaitForExit($TimeoutMs)) { $code = $Run.Process.ExitCode } else { Stop-OwnTestProcess -Ids @($Run.Process.Id) }
        return [pscustomobject]@{ ExitCode = $code; StdOut = (Read-SharedText -Path $Run.OutFile); StdErr = (Read-SharedText -Path $Run.ErrFile) }
    }
    function Get-ScenarioResult {
        param($S)
        $listening = $false
        $client = New-Object System.Net.Sockets.TcpClient
        try { $client.Connect('127.0.0.1', $S.Port); $listening = $true } catch { } finally { $client.Close() }
        return [pscustomobject]@{ Listening = $listening; Marker = (Test-Path -LiteralPath $S.Marker); Started = (Read-SharedText -Path $S.Env.RTB_TEST_START_LOG) }
    }
    function Stop-Scenario {
        param($S)
        if ($null -eq $S) { return }
        $tasks = @((Read-SharedText -Path $S.Env.RTB_TEST_TASK_PID_LOG) -split '\s+' | Where-Object { $_ -match '^\d+$' } | ForEach-Object { [int]$_ })
        Stop-OwnTestProcess -Ids @($tasks + @(
            (Get-TempLeafPid (Join-Path $S.State 'launcher.pid')),
            (Get-TempLeafPid (Join-Path $S.State 'server.pid')),
            (Get-TempLeafPid -Path $S.Env.RTB_TEST_READY_FILE),
            $S.Runner.Process.Id
        ))
    }
    $logDir = Join-Path $repoRoot 'data\logs'

    foreach ($case in @(
        @{ Name = '9'; Plan = 'slow:7000'; Label = '9: restart of a server closing past the stop timeout brings it back, over the old supervisor''s marker' },
        @{ Name = '10'; Plan = 'exit:3'; Label = '10: restart starts a server that is gone after a failed stop (non-zero exit)' },
        @{ Name = '11'; Plan = 'slow:100'; Label = '11: restart starts a server that is gone after a failed stop (last-exit missing)' }
    )) {
        $s = $null
        try {
            $s = New-RestartScenario -Name $case.Name -Plan $case.Plan
            # A directory in place of last-exit.json: the launcher cannot write the record the stop reads.
            if ($case.Name -eq '11') {
                New-Item -ItemType Directory -Path (Join-Path $s.State 'last-exit.json') -Force | Out-Null
                $s.Env['RTB_STOP_TIMEOUT_MS'] = '30000'
            }
            $before = @(Get-ChildItem -LiteralPath $logDir -File | Get-Content | Select-String 'recorded deliberate stop').Count
            $r = Invoke-RtbCommand -Command 'restart' -EnvVars $s.Env -TimeoutMs 120000
            $got = Get-ScenarioResult $s
            $after = @(Get-ChildItem -LiteralPath $logDir -File | Get-Content | Select-String 'recorded deliberate stop').Count
            $rewritten = ($case.Name -ne '9' -or $after -gt $before)
            Check ($s.Ready -and $r.ExitCode -eq 0 -and $got.Listening -and -not $got.Marker -and $rewritten -and $r.StdOut -match 'the server is down; starting it') $case.Label ("ready $($s.Ready); exit $($r.ExitCode); listening $($got.Listening); marker $($got.Marker); supervisor marker $($after - $before); out $($r.StdOut) $($r.StdErr)")
        } catch {
            Check $false $case.Label $_.Exception.Message
        } finally { Stop-Scenario $s }
    }

    # A real second 'rtb stop': while the restart's own stop waits (12) and while it waits for a slow close (13).
    foreach ($case in @(
        @{ Name = '12'; Timeout = '30000'; Delay = 0; Label = '12: an owner''s stop during the restart''s stop keeps the server down' },
        @{ Name = '13'; Timeout = '1000'; Delay = 4000; Label = '13: an owner''s stop while the restart waits for a slow close keeps the server down' }
    )) {
        $s = $null
        $restart = $null
        try {
            $s = New-RestartScenario -Name $case.Name -Plan 'slow:10000'
            $envR = $s.Env.Clone()
            $envR['RTB_STOP_TIMEOUT_MS'] = $case.Timeout
            $restart = Start-RtbRunner -Body ("& '" + $rtbScript + "' restart") -EnvVars $envR
            $null = $restart.Process.Handle
            $requested = Wait-FileExists -Path $s.Marker -TimeoutMs 20000
            [System.Threading.Thread]::Sleep([int]$case.Delay)
            $envO = $s.Env.Clone()
            $envO['RTB_STOP_TIMEOUT_MS'] = '30000'
            $owner = Invoke-RtbCommand -Command 'stop' -EnvVars $envO
            $ended = Wait-RtbCommand -Run $restart
            $watch = Invoke-RtbCommand -Command 'watch' -EnvVars $s.Env
            $got = Get-ScenarioResult $s
            Check ($s.Ready -and $requested -and $owner.ExitCode -eq 0 -and $ended.ExitCode -gt 0 -and -not $got.Listening -and $got.Marker -and -not $got.Started -and $watch.ExitCode -eq 0 -and $ended.StdOut -match "another 'rtb stop'") $case.Label ("owner $($owner.ExitCode); restart exit $($ended.ExitCode); listening $($got.Listening); marker $($got.Marker); task started '$($got.Started)'; out $($ended.StdOut) $($ended.StdErr)")
        } catch {
            Check $false $case.Label $_.Exception.Message
        } finally {
            if ($null -ne $restart) { Stop-OwnTestProcess -Ids @($restart.Process.Id) }
            Stop-Scenario $s
        }
    }

    # An owner's stop between the restart's start phase and its last marker clear.
    $s = $null
    try {
        $s = New-RestartScenario -Name '14' -Plan 'serve'
        $envR = $s.Env.Clone()
        $envR['RTB_STOP_TIMEOUT_MS'] = '30000'
        $envR['RTB_TEST_OWNER_STOP'] = New-RtbRunnerScript -Body ("& '" + $rtbScript + "' stop")
        $r = Invoke-RtbCommand -Command 'restart' -EnvVars $envR
        $got = Get-ScenarioResult $s
        Check ($s.Ready -and (Test-Path -LiteralPath ($envR.RTB_TEST_OWNER_STOP + '.done')) -and $r.ExitCode -ne 0 -and -not $got.Listening -and $got.Marker -and -not $got.Started) '14: an owner''s stop just before the start is not erased' ("exit $($r.ExitCode); listening $($got.Listening); marker $($got.Marker); task started '$($got.Started)'; out $($r.StdOut) $($r.StdErr)")
    } catch {
        Check $false '14: an owner''s stop just before the start is not erased' $_.Exception.Message
    } finally { Stop-Scenario $s }

    # Plain stop, start and restart are as before, and today's readers honour the marker stop writes.
    $s = $null
    try {
        $s = New-RestartScenario -Name '15' -Plan 'serve'
        [System.IO.File]::WriteAllText($s.Env.RTB_TEST_PLAN_FILE, "serve`nserve`n")
        $s.Env['RTB_STOP_TIMEOUT_MS'] = '30000'
        $stop = Invoke-RtbCommand -Command 'stop' -EnvVars $s.Env
        $watch = Invoke-RtbCommand -Command 'watch' -EnvVars $s.Env
        $down = Get-ScenarioResult $s
        $start = Invoke-RtbCommand -Command 'start' -EnvVars $s.Env
        $up = Get-ScenarioResult $s
        $restart = Invoke-RtbCommand -Command 'restart' -EnvVars $s.Env -TimeoutMs 150000
        $again = Get-ScenarioResult $s
        Check ($s.Ready -and $stop.ExitCode -eq 0 -and $watch.ExitCode -eq 0 -and -not $down.Listening -and $down.Marker -and -not $down.Started -and $start.ExitCode -eq 0 -and $up.Listening -and -not $up.Marker -and $restart.ExitCode -eq 0 -and $again.Listening -and -not $again.Marker) '15: plain stop, start and restart unchanged; watch honours the stop marker' ("stop $($stop.ExitCode) $($down.Listening) $($down.Marker); start $($start.ExitCode) $($up.Listening); restart $($restart.ExitCode) $($again.Listening) $($again.Marker); out $($restart.StdOut) $($restart.StdErr)")
    } catch {
        Check $false '15: plain stop, start and restart unchanged' $_.Exception.Message
    } finally { Stop-Scenario $s }

    # (8) refused unmanaged run (exit 2) does not delete the marker.
    try {
        $port8 = Get-FreeLoopbackPort
        $state8 = Join-Path $tempRoot 'state-8'
        $runtime8 = Join-Path $tempRoot 'runtime-8'
        New-Item -ItemType Directory -Path $state8 -Force | Out-Null
        New-Item -ItemType Directory -Path $runtime8 -Force | Out-Null
        $marker8 = Join-Path $state8 'deliberate-stop'
        [System.IO.File]::WriteAllText($marker8, (Get-Date).ToUniversalTime().ToString('o'))
        $env8 = @{
            PORT = [string]$port8
            RTB_STATE_DIR = $state8
            RTB_ENV_FILE = (Join-Path $tempRoot 'absent.env')
            HISTORY_DB = (Join-Path $runtime8 'history.sqlite')
        }
        $res8 = Invoke-RtbRunner -Body ("& '" + $rtbScript + "' run") -EnvVars $env8 -TimeoutMs 10000
        Check ($res8.ExitCode -eq 2 -and (Test-Path -LiteralPath $marker8)) '8: refused unmanaged run keeps deliberate-stop marker' ("exit $($res8.ExitCode); marker $(Test-Path -LiteralPath $marker8); out $($res8.StdOut) $($res8.StdErr)")
    } catch {
        Check $false '8: refused unmanaged run keeps deliberate-stop marker' $_.Exception.Message
    }
} finally {
    foreach ($p in $startedProcs) {
        Stop-OwnTestProcess -Ids @([int]$p)
    }
    Start-Sleep -Milliseconds 300
    try {
        if (Test-Path -LiteralPath $tempRoot) { Remove-Item -LiteralPath $tempRoot -Recurse -Force -ErrorAction SilentlyContinue }
    } catch { }
}

if ($script:Failures -gt 0) {
    Write-Host "SELFTEST-WATCH FAILED: $($script:Failures) failed, $($script:Passed) passed"
    exit 1
}
Write-Host "SELFTEST-WATCH OK: $($script:Passed) passed"
exit 0
