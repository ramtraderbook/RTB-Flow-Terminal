# Self-check for the pure helpers in RtbLib.ps1 (env parsing and log-retention date math).
# Usage: powershell -NoProfile -ExecutionPolicy Bypass -File scripts/rtb/selftest.ps1
$ErrorActionPreference = 'Stop'
$script:Failures = 0
$script:Passed = 0

function Assert-Equal {
    param($Actual, $Expected, [string]$Label)
    $actualText = if ($null -eq $Actual) { '<null>' } else { [string]$Actual }
    $expectedText = if ($null -eq $Expected) { '<null>' } else { [string]$Expected }
    if ($actualText -ceq $expectedText) {
        $script:Passed++
        Write-Host "PASS $Label"
    } else {
        $script:Failures++
        Write-Host "FAIL $Label (expected '$expectedText', got '$actualText')"
    }
}

function Assert-Throws {
    param([scriptblock]$Block, [string]$Label)
    try {
        & $Block
        $script:Failures++
        Write-Host "FAIL $Label (expected an error, none was thrown)"
    } catch {
        $script:Passed++
        Write-Host "PASS $Label"
    }
}

$libPath = Join-Path $PSScriptRoot 'RtbLib.ps1'
if (-not (Test-Path -LiteralPath $libPath)) {
    Write-Host "FAIL missing $libPath"
    exit 1
}
. $libPath

# --- env file parsing -------------------------------------------------------
$text = @'
# comment line
PORT=8787
HLM_ALLOWED_HOSTS=myhost.example.ts.net, second.example.ts.net
QUOTED="value with = sign"
SINGLE='quoted value'
EMPTY=
  SPACED_KEY = spaced value  
'@
$envMap = ConvertFrom-RtbEnvText -Text $text
Assert-Equal $envMap['PORT'] '8787' 'env: PORT'
Assert-Equal $envMap['HLM_ALLOWED_HOSTS'] 'myhost.example.ts.net, second.example.ts.net' 'env: comma list'
Assert-Equal $envMap['QUOTED'] 'value with = sign' 'env: quoted value keeps equals'
Assert-Equal $envMap['SINGLE'] 'quoted value' 'env: single quoted'
Assert-Equal $envMap['EMPTY'] '' 'env: empty value'
Assert-Equal $envMap['SPACED_KEY'] 'spaced value' 'env: trims key and value'
Assert-Equal $envMap.Count 6 'env: comments and blanks ignored'

Assert-Throws { ConvertFrom-RtbEnvText -Text "NO_EQUALS_HERE" } 'env: line without = throws'
Assert-Throws { ConvertFrom-RtbEnvText -Text "BAD-KEY=1" } 'env: invalid key throws'
Assert-Throws { ConvertFrom-RtbEnvText -Text "1KEY=1" } 'env: key starting with digit throws'

# Configuration sent to the server is restricted to documented keys.
$filtered = $null
if (Get-Command Select-RtbEnv -ErrorAction SilentlyContinue) {
    $filtered = Select-RtbEnv -Config ([ordered]@{ PORT = '9001'; PATH = 'unsafe'; NODE_OPTIONS = 'unsafe' }) -WarningVariable rejected -WarningAction SilentlyContinue
}
Assert-Equal ($null -ne $filtered -and $filtered['PORT'] -eq '9001' -and -not $filtered.Contains('PATH') -and -not $filtered.Contains('NODE_OPTIONS')) $true 'env: allowlist rejects PATH and NODE_OPTIONS'
Assert-Equal ($null -ne $rejected -and $rejected.Count -eq 2) $true 'env: rejected keys are warned'
$crypto = Select-RtbEnv -Config ([ordered]@{ RTB_CRYPTOHFT_L2_ROOT = 'l2'; RTB_FLOW_LIQUIDATIONS_DIR = 'liq'; RTB_CRYPTOHFT_PYTHON = 'py'; RTB_FLOW_AGGTRADES_DIR = 'agg'; PATH = 'unsafe' }) -WarningAction SilentlyContinue # RTB: includes aggTrades source key
Assert-Equal ($crypto['RTB_CRYPTOHFT_L2_ROOT'] -eq 'l2' -and $crypto['RTB_FLOW_LIQUIDATIONS_DIR'] -eq 'liq' -and $crypto['RTB_CRYPTOHFT_PYTHON'] -eq 'py' -and $crypto['RTB_FLOW_AGGTRADES_DIR'] -eq 'agg' -and -not $crypto.Contains('PATH')) $true 'env: CryptoHFT keys are allowed'

# --- port resolution --------------------------------------------------------
Assert-Equal (Resolve-RtbPort -Config ([ordered]@{}) -ProcessPort $null) 8787 'port: default 8787'
Assert-Equal (Resolve-RtbPort -Config ([ordered]@{ PORT = '9001' }) -ProcessPort '9100') 9001 'port: rtb.env wins'
Assert-Equal (Resolve-RtbPort -Config ([ordered]@{}) -ProcessPort '9100') 9100 'port: process env fallback'
Assert-Throws { Resolve-RtbPort -Config ([ordered]@{ PORT = 'abc' }) -ProcessPort $null } 'port: non-numeric throws'
Assert-Throws { Resolve-RtbPort -Config ([ordered]@{ PORT = '70000' }) -ProcessPort $null } 'port: out of range throws'

# --- log retention date math ------------------------------------------------
$today = [datetime]::new(2026, 12, 15)
$names = @(
    'rtb-live-2026-12-15.log', # today, keep
    'rtb-live-2026-12-02.log', # 13 days back, keep (14 calendar days incl. today)
    'rtb-live-2026-12-01.log', # 14 days back, delete
    'rtb-live-2026-11-20.log', # older, delete
    'other-2026-01-01.log',    # non-matching, ignore
    'rtb-live-2026-99-99.log'  # invalid date, ignore
)
$expired = @(Get-RtbExpiredLogs -Names $names -Today $today -KeepDays 14)
Assert-Equal ($expired -join ',') 'rtb-live-2026-12-01.log,rtb-live-2026-11-20.log' 'logs: 14-day retention boundary'
Assert-Equal ((Get-RtbLogDate -Name 'rtb-live-2026-12-15.log').ToString('yyyy-MM-dd')) '2026-12-15' 'logs: parses date'
Assert-Equal (Get-RtbLogDate -Name 'nope.log') $null 'logs: invalid name is null'

# A stale PID must never authorize a force kill after a stop timeout.
$stopSource = [System.IO.File]::ReadAllText((Join-Path $PSScriptRoot 'rtb.ps1'))
$stopBody = ($stopSource -split 'function Stop-RtbServer \{', 2)[1] -split 'function Restart-RtbServer \{', 2
$managedStop = ($stopBody[0] -split '# No rtb launcher owns it', 2)[0]
Assert-Equal ($managedStop -match 'taskkill\.exe') $false 'stop: timeout never force-kills an unverified PID'

Assert-Equal ($stopBody[0] -match 'taskkill\.exe') $false 'stop: unmanaged listener is never force-killed'

# Task definition is inspected only; WhatIf never registers it.
$taskOutput = (& powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot 'rtb.ps1') install -WhatIf | Out-String)
Assert-Equal ($taskOutput -match 'Priority:\s+4') $true 'task: normal priority shown'
$nodePath = (Get-Command node -ErrorAction Stop).Source
Assert-Equal ($taskOutput.Contains($nodePath)) $true 'task: absolute Node path shown'
Assert-Equal ($taskOutput.Contains('-Supervise')) $true 'task: managed action runs the supervisor'
Assert-Equal ($taskOutput -match 'RTB Flow Terminal Watchdog') $true 'install: -WhatIf previews the watchdog task'
Assert-Equal ($taskOutput.Contains(' watch')) $true 'install: watchdog action runs the watch command'

$backupTaskOutput = (& powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot 'rtb.ps1') install-backup -WhatIf | Out-String)
Assert-Equal ($backupTaskOutput.Contains('backup -NoArchive')) $false 'backup task: scheduled action omits -NoArchive'
Assert-Equal ($backupTaskOutput.Contains('backup -NodePath')) $true 'backup task: scheduled action runs the archive'

$helpOutput = (& powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot 'rtb.ps1') help | Out-String)
Assert-Equal ($helpOutput.Contains('rtb backup [-NoArchive]')) $true 'help: backup documents -NoArchive'
Assert-Equal ($helpOutput.Contains('rtb backup [-NoArchive] [-WhatIf]')) $true 'help: backup documents -WhatIf'
Assert-Equal ($helpOutput.Contains('-WhatIf prints what a real run would do now')) $true 'help: backup -WhatIf is a dry run'
Assert-Equal ($helpOutput.Contains('-ImportAggTrades')) $true 'help: archive documents -ImportAggTrades'
Assert-Equal ($helpOutput.Contains('-Check')) $true 'help: archive documents -Check'
Assert-Equal ($helpOutput.Contains('-WhatIf works only with -ImportAggTrades')) $true 'help: archive documents -WhatIf scope'

$helpNoArchive = (& powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot 'rtb.ps1') help -NoArchive 2>&1 | Out-String)
$helpNoArchiveCode = $LASTEXITCODE
Assert-Equal $helpNoArchiveCode 1 'backup: -NoArchive rejected for help command'
Assert-Equal ($helpNoArchive -match 'NoArchive') $true 'backup: help rejection names -NoArchive'

$dryRunAlone = (& powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot 'rtb.ps1') archive -DryRun 2>&1 | Out-String)
Assert-Equal $LASTEXITCODE 1 'archive: -DryRun without -ImportAggTrades rejected'
Assert-Equal ($dryRunAlone -match 'ImportAggTrades') $true 'archive: -DryRun rejection names -ImportAggTrades'

$archiveNoArchive = (& powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot 'rtb.ps1') archive -NoArchive 2>&1 | Out-String)
$archiveNoArchiveCode = $LASTEXITCODE
Assert-Equal $archiveNoArchiveCode 1 'backup: -NoArchive rejected for archive command'
Assert-Equal ($archiveNoArchive -match 'NoArchive') $true 'backup: archive rejection names -NoArchive'
Assert-Equal ($archiveNoArchive -match 'Heatmap archive') $false 'backup: archive rejection skips archive path'

# -WhatIf must never write: only -ImportAggTrades has a CLI dry-run; other archive modes reject it before starting.
$archiveWhatIf = (& powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot 'rtb.ps1') archive -WhatIf 2>&1 | Out-String)
$archiveWhatIfCode = $LASTEXITCODE
Assert-Equal $archiveWhatIfCode 1 'archive: -WhatIf without -ImportAggTrades rejected'
Assert-Equal ($archiveWhatIf -match 'WhatIf' -and $archiveWhatIf -match 'ImportAggTrades') $true 'archive: -WhatIf rejection names the supported mode'
Assert-Equal ($archiveWhatIf -match 'Heatmap archive') $false 'archive: -WhatIf rejection skips archive path'

$archiveFlowWhatIf = (& powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot 'rtb.ps1') archive -ImportFlowData -WhatIf 2>&1 | Out-String)
$archiveFlowWhatIfCode = $LASTEXITCODE
Assert-Equal $archiveFlowWhatIfCode 1 'archive: -ImportFlowData -WhatIf rejected'
Assert-Equal ($archiveFlowWhatIf -match 'WhatIf' -and $archiveFlowWhatIf -match 'ImportAggTrades') $true 'archive: -ImportFlowData -WhatIf rejection names the supported mode'
Assert-Equal ($archiveFlowWhatIf -match 'Heatmap archive') $false 'archive: -ImportFlowData -WhatIf rejection skips archive path'

$archiveCryptoWhatIf = (& powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot 'rtb.ps1') archive -ImportCryptoHft -WhatIf 2>&1 | Out-String)
$archiveCryptoWhatIfCode = $LASTEXITCODE
Assert-Equal $archiveCryptoWhatIfCode 1 'archive: -ImportCryptoHft -WhatIf rejected'
Assert-Equal ($archiveCryptoWhatIf -match 'WhatIf' -and $archiveCryptoWhatIf -match 'ImportAggTrades') $true 'archive: -ImportCryptoHft -WhatIf rejection names the supported mode'
Assert-Equal ($archiveCryptoWhatIf -match 'Heatmap archive') $false 'archive: -ImportCryptoHft -WhatIf rejection skips archive path'

$archiveMixedWhatIf = (& powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot 'rtb.ps1') archive -ImportAggTrades -ImportFlowData -WhatIf 2>&1 | Out-String)
$archiveMixedWhatIfCode = $LASTEXITCODE
Assert-Equal $archiveMixedWhatIfCode 1 'archive: mixed modes with -WhatIf rejected'
Assert-Equal ($archiveMixedWhatIf -match 'WhatIf' -and $archiveMixedWhatIf -match 'ImportAggTrades') $true 'archive: mixed -WhatIf rejection names the supported mode'
Assert-Equal ($archiveMixedWhatIf -match 'Heatmap archive') $false 'archive: mixed -WhatIf rejection skips archive path'

$previousErrorAction = $ErrorActionPreference
$ErrorActionPreference = 'Continue'
$checkEmptyFrom = (& powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "& '$(Join-Path $PSScriptRoot 'rtb.ps1')' archive -Check -From ''" 2>&1 | Out-String)
$checkEmptyFromCode = $LASTEXITCODE
$ErrorActionPreference = $previousErrorAction
Assert-Equal $checkEmptyFromCode 1 'archive: -Check rejects a supplied empty -From'
Assert-Equal ($checkEmptyFrom -match 'combines') $true 'archive: -Check empty -From rejection names the combination'

$rtbSource = [System.IO.File]::ReadAllText((Join-Path $PSScriptRoot 'rtb.ps1'))
$hasSwitch = $rtbSource -match '(?s)\[switch\]\$NoArchive'
$hasForward = $rtbSource.Contains("'backup' { exit (Invoke-RtbBackup -NoArchive:`$NoArchive -WhatIf:`$WhatIf) }")
$hasWhatIfForward = $rtbSource.Contains('Invoke-RtbBackup -NoArchive:$NoArchive -WhatIf:$WhatIf')
Assert-Equal ($hasSwitch -and $hasForward) $true 'backup: command forwards -NoArchive'
Assert-Equal $hasWhatIfForward $true 'backup: command forwards -WhatIf'
Assert-Equal ($rtbSource -match '\[switch\]\$ImportAggTrades') $true 'archive: -ImportAggTrades switch exists'
Assert-Equal ($rtbSource.Contains("if (`$WhatIf -and `$cmd -eq 'archive')")) $true 'archive: -WhatIf guard runs before dispatch'
Assert-Equal ($rtbSource.Contains('$archiveDryRun = $true')) $true 'archive: -WhatIf becomes a dry run for -ImportAggTrades'
Assert-Equal ($rtbSource.Contains('-AggTrades:$ImportAggTrades -DryRun:$archiveDryRun')) $true 'archive: forwards -ImportAggTrades and effective dry-run'

& {
    . (Join-Path $PSScriptRoot 'Backup.ps1')
    $NodePath = 'MockBackupNode'
    function Test-Path { return $true }
    function Get-RtbConfigOrExit { return @{} }
    function Apply-RtbConfigToProcess { param($Config) }
    function Get-RtbBackupRoot { return $PSScriptRoot }
    function Write-RtbInfo { param($Message, $Color, [switch]$Log) $archiveStatus.Add($Message) }
    function MockBackupNode {
        $global:LASTEXITCODE = $backupExit
        if ($backupExit -eq 0) { 'verified 2026-01-01_0300: fixture' }
    }
    function Invoke-RtbHeatmapArchive {
        param($BackupName, $ArchiveNode, [switch]$Configured)
        $archiveCalls.Add($BackupName)
        return $archiveExit
    }
    function Invoke-RtbOrderflowCheckProcess {
        param($Node, $TimeoutMs)
        $checkCalls.Add($Node)
        return $checkResult
    }
    $archiveCalls = [Collections.Generic.List[string]]::new()
    $checkCalls = [Collections.Generic.List[string]]::new()
    $archiveStatus = [Collections.Generic.List[string]]::new()
    $backupExit = 0
    $archiveExit = 2
    $checkResult = [pscustomobject]@{ Missing = $false; TimedOut = $false; ExitCode = 0; Output = @('Order-flow check: complete, 1 days (2026-01-01 -> 2026-01-01), 1 compared in full') }
    Assert-Equal (Invoke-RtbBackup) 0 'backup: archive failure does not fail a verified backup'
    Assert-Equal ($archiveStatus -join '; ') 'Archive: failed (exit 2); verified backup kept.; Order-flow check: complete, 1 days (2026-01-01 -> 2026-01-01), 1 compared in full' 'backup: archive failure reported separately and check runs after failed archive'
    Assert-Equal $checkCalls.Count 1 'backup: check runs after failed archive'
    $backupExit = 3
    Assert-Equal (Invoke-RtbBackup) 3 'backup: original failure retained'
    Assert-Equal ($archiveCalls -join ',') '2026-01-01_0300' 'backup: archive only called for a verified backup'
    Assert-Equal $checkCalls.Count 1 'backup: failed backup skips check'
    $backupExit = 0
    Assert-Equal (Invoke-RtbBackup -NoArchive) 0 'backup: -NoArchive succeeds without archive'
    Assert-Equal ($archiveStatus[$archiveStatus.Count - 1]) 'Archive: skipped (-NoArchive)' 'backup: -NoArchive logged'
    Assert-Equal ($archiveCalls -join ',') '2026-01-01_0300' 'backup: -NoArchive does not call archive'
    Assert-Equal $checkCalls.Count 1 'backup: -NoArchive does not call check'
    $statusCountBefore = $archiveStatus.Count
    $backupExit = 3
    Assert-Equal (Invoke-RtbBackup -NoArchive) 3 'backup: -NoArchive retains backup failure code'
    Assert-Equal $archiveStatus.Count $statusCountBefore 'backup: -NoArchive failure logs no skip'
    Assert-Equal ($archiveCalls -join ',') '2026-01-01_0300' 'backup: -NoArchive failure calls no archive'
    $backupExit = 0; $archiveExit = 0
    $archiveStatus.Clear()
    Assert-Equal (Invoke-RtbBackup) 0 'backup: success returns 0'
    Assert-Equal $checkCalls.Count 2 'backup: check runs after successful archive'
    Assert-Equal ($archiveStatus -join '; ') 'Archive: completed.; Order-flow check: complete, 1 days (2026-01-01 -> 2026-01-01), 1 compared in full' 'backup: successful archive logs check result'
    foreach ($case in @(
        @{ Name = 'failing'; Result = [pscustomobject]@{ Missing = $false; TimedOut = $false; ExitCode = 1; Output = @('Order-flow check: INCOMPLETE, 1 day(s)') }; Expected = 'Order-flow check: INCOMPLETE, 1 day(s)' },
        @{ Name = 'hanging'; Result = [pscustomobject]@{ Missing = $false; TimedOut = $true; ExitCode = 1; Output = @() }; Expected = 'Order-flow check: timed out after 5 minutes.' },
        @{ Name = 'missing'; Result = [pscustomobject]@{ Missing = $true; TimedOut = $false; ExitCode = 1; Output = @(); Reason = 'archive CLI not built' }; Expected = 'Order-flow check: not run (archive CLI not built).' },
        @{ Name = 'crashing'; Result = [pscustomobject]@{ Missing = $false; TimedOut = $false; ExitCode = 2; Output = @() }; Expected = 'Order-flow check: failed (exit 2).' }
    )) {
        $checkResult = $case.Result
        $archiveStatus.Clear()
        Assert-Equal (Invoke-RtbBackup) 0 ('backup: ' + $case.Name + ' check leaves exit 0')
        Assert-Equal (($archiveStatus -join '; ').Contains($case.Expected)) $true ('backup: ' + $case.Name + ' check logs a clear line')
    }
}

& {
    . (Join-Path $PSScriptRoot 'Backup.ps1')
    $nodeExe = (Get-Command node -ErrorAction Stop).Source
    $realBase = Join-Path ([IO.Path]::GetTempPath()) ('rtb check real ' + [guid]::NewGuid().ToString('N'))
    $oldRepoRoot = $script:RtbRepoRoot
    $oldTimeout = $script:RtbOrderflowCheckTimeoutMs
    $checkLogs = [Collections.Generic.List[string]]::new()
    function Write-RtbInfo { param($Message, $Color, [switch]$Log) $checkLogs.Add([string]$Message) }
    try {
        $one = Join-Path $realBase 'one spaced root'
        $dirOne = Join-Path $one 'build/tools/scripts/rtb/archive'
        New-Item -ItemType Directory -Path $dirOne -Force | Out-Null
        $entryOne = Join-Path $dirOne 'cli.mjs'
        $scriptOne = @'
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const dir = dirname(fileURLToPath(import.meta.url));
writeFileSync(join(dir, 'argv.txt'), JSON.stringify(process.argv.slice(2)));
process.stdout.write('Order-flow check: INCOMPLETE, 1 day(s)\n');
process.exit(5);
'@
        [IO.File]::WriteAllText($entryOne, $scriptOne)
        $script:RtbRepoRoot = $one
        $result = Invoke-RtbOrderflowCheckProcess -Node $nodeExe -TimeoutMs 5000
        $argv = (Get-Content -LiteralPath (Join-Path $dirOne 'argv.txt') -Raw) | ConvertFrom-Json
        Assert-Equal ($argv -join '|') (@('archive', $one, '--check-orderflow') -join '|') 'backup check: real node gets built entry, spaced repo and check flag'
        Assert-Equal $result.ExitCode 5 'backup check: real script exit code propagated'
        Assert-Equal ($result.Output -join '|') 'Order-flow check: INCOMPLETE, 1 day(s)' 'backup check: real script output captured'
        $checkLogs.Clear()
        Invoke-RtbOrderflowCheck -Node $nodeExe
        Assert-Equal ($checkLogs -join '; ') 'Order-flow check: INCOMPLETE, 1 day(s)' 'backup check: real script result logged exactly'

        $two = Join-Path $realBase 'two spaced root'
        $dirTwo = Join-Path $two 'build/tools/scripts/rtb/archive'
        New-Item -ItemType Directory -Path $dirTwo -Force | Out-Null
        $entryTwo = Join-Path $dirTwo 'cli.mjs'
        $scriptTwo = @'
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const self = fileURLToPath(import.meta.url), dir = dirname(self);
if (process.argv[2] === 'child') { setInterval(() => {}, 1000); }
else {
  const child = spawn(process.execPath, [self, 'child'], { stdio: 'ignore' });
  writeFileSync(join(dir, 'pids.txt'), process.pid + ' ' + child.pid);
  setInterval(() => {}, 1000);
}
'@
        [IO.File]::WriteAllText($entryTwo, $scriptTwo)
        $script:RtbRepoRoot = $two
        $script:RtbOrderflowCheckTimeoutMs = 2000
        $checkLogs.Clear()
        Invoke-RtbOrderflowCheck -Node $nodeExe
        Assert-Equal ($checkLogs -join '; ') 'Order-flow check: timed out after 5 minutes.' 'backup check: real timeout logs its line'
        $pids = (Get-Content -LiteralPath (Join-Path $dirTwo 'pids.txt') -Raw).Trim() -split '\s+'
        Start-Sleep -Milliseconds 500
        Assert-Equal ($null -eq (Get-Process -Id ([int]$pids[0]) -ErrorAction SilentlyContinue)) $true 'backup check: timed out parent process ended'
        Assert-Equal ($null -eq (Get-Process -Id ([int]$pids[1]) -ErrorAction SilentlyContinue)) $true 'backup check: timed out descendant process ended'
    } finally {
        if ($null -ne $pids) { foreach ($pidText in $pids) { Stop-Process -Id ([int]$pidText) -Force -ErrorAction SilentlyContinue } }
        $script:RtbRepoRoot = $oldRepoRoot
        $script:RtbOrderflowCheckTimeoutMs = $oldTimeout
        if (Test-Path -LiteralPath $realBase) { Remove-Item -LiteralPath $realBase -Recurse -Force }
    }
}

# --- supervision and watchdog policy (pure helpers) -------------------------
$day = [datetime]::new(2026, 12, 23, 13, 46, 0, [DateTimeKind]::Utc)
$first = Get-RtbRestartPlan -State $null -ExitCode 134 -RunDurationMs 120000 -Now $day
Assert-Equal $first.ShouldRestart $true 'watchdog: crash triggers a restart'
Assert-Equal $first.DelayMs 15000 'watchdog: first crash retry is 15 s'
Assert-Equal $first.State.count 1 'watchdog: first crash counted as restart 1'
Assert-Equal $first.State.lastExitCode 134 'watchdog: crash exit code saved'
$firstLine = Format-RtbRestartLogLine -State $first.State -DelayMs $first.DelayMs
Assert-Equal ($firstLine -match '134') $true 'watchdog: restart log line names exit code'
Assert-Equal ($firstLine -match '2026-12-23 13:46:00') $true 'watchdog: restart log line names time'
Assert-Equal ($firstLine -match 'restart #1') $true 'watchdog: restart log line names count'

$state = $null
$delays = @()
for ($i = 1; $i -le 8; $i++) {
    $plan = Get-RtbRestartPlan -State $state -ExitCode 134 -RunDurationMs 1000 -Now $day.AddMinutes($i)
    $delays += [string]$plan.DelayMs
    $state = $plan.State
}
Assert-Equal ($delays -join ',') '15000,30000,60000,120000,240000,300000,300000,300000' 'watchdog: repeated crashes back off to 5 minutes'
Assert-Equal $state.count 8 'watchdog: repeated crashes keep counting restarts'
$recovered = Get-RtbRestartPlan -State $state -ExitCode 134 -RunDurationMs 300001 -Now $day.AddHours(1)
Assert-Equal $recovered.DelayMs 15000 'watchdog: healthy stretch resets backoff to 15 s'
Assert-Equal $recovered.State.consecutive 1 'watchdog: healthy stretch resets consecutive attempts'

$stoppedDecision = Get-RtbWatchdogDecision -TaskInstalled $true -TaskState 'Ready' -TaskEnabled $true -DeliberateStop $true -PortListening $false -PortIsRtb $false -HealthOk $true -Now $day
Assert-Equal $stoppedDecision.Action 'none' 'watchdog: deliberate stop is never undone'
Assert-Equal $stoppedDecision.Reason 'deliberate-stop' 'watchdog: deliberate stop decision reason'
$disabledDecision = Get-RtbWatchdogDecision -TaskInstalled $true -TaskState 'Disabled' -TaskEnabled $false -DeliberateStop $false -PortListening $false -PortIsRtb $false -HealthOk $true -Now $day
Assert-Equal $disabledDecision.Action 'none' 'watchdog: disabled task is never started'
Assert-Equal $disabledDecision.Reason 'task-disabled' 'watchdog: disabled task decision reason'
$disabledFlagDecision = Get-RtbWatchdogDecision -TaskInstalled $true -TaskState 'Ready' -TaskEnabled $false -DeliberateStop $false -PortListening $false -PortIsRtb $false -HealthOk $true -Now $day
Assert-Equal $disabledFlagDecision.Action 'none' 'watchdog: task with enabled flag off is never started'
Assert-Equal (Test-RtbTaskDisabled -State 'Ready' -Enabled $false) $true 'watchdog: disabled flag detected'
$runningDecision = Get-RtbWatchdogDecision -TaskInstalled $true -TaskState 'Running' -TaskEnabled $true -DeliberateStop $false -PortListening $false -PortIsRtb $false -HealthOk $true -Now $day
Assert-Equal $runningDecision.Action 'none' 'watchdog: already-running task is left alone'
$queuedDecision = Get-RtbWatchdogDecision -TaskInstalled $true -TaskState 'Queued' -TaskEnabled $true -DeliberateStop $false -PortListening $false -PortIsRtb $false -HealthOk $true -Now $day
Assert-Equal $queuedDecision.Action 'none' 'watchdog: queued task is left alone'
$launcherDecision = Get-RtbWatchdogDecision -TaskInstalled $true -TaskState 'Ready' -TaskEnabled $true -DeliberateStop $false -LauncherAlive $true -PortListening $false -PortIsRtb $false -HealthOk $true -Now $day
Assert-Equal $launcherDecision.Action 'none' 'watchdog: already-starting launcher is left alone'
$listeningDecision = Get-RtbWatchdogDecision -TaskInstalled $true -TaskState 'Ready' -TaskEnabled $true -DeliberateStop $false -PortListening $true -PortIsRtb $true -HealthOk $true -Now $day
Assert-Equal $listeningDecision.Action 'none' 'watchdog: already-listening server is left alone'
$unhealthyDecision = Get-RtbWatchdogDecision -TaskInstalled $true -TaskState 'Ready' -TaskEnabled $true -DeliberateStop $false -PortListening $true -PortIsRtb $true -HealthOk $false -Now $day
Assert-Equal $unhealthyDecision.Action 'report-unhealthy' 'watchdog: port open but not answering is reported only'
$otherPortDecision = Get-RtbWatchdogDecision -TaskInstalled $true -TaskState 'Ready' -TaskEnabled $true -DeliberateStop $false -PortListening $true -PortIsRtb $false -HealthOk $false -Now $day
Assert-Equal $otherPortDecision.Action 'none' 'watchdog: foreign port owner is never disturbed'
$missingDecision = Get-RtbWatchdogDecision -TaskInstalled $false -TaskState '' -TaskEnabled $false -DeliberateStop $false -PortListening $false -PortIsRtb $false -HealthOk $true -Now $day
Assert-Equal $missingDecision.Action 'none' 'watchdog: uninstalled task is not recreated'
$backoffDecision = Get-RtbWatchdogDecision -TaskInstalled $true -TaskState 'Ready' -TaskEnabled $true -DeliberateStop $false -PortListening $false -PortIsRtb $false -HealthOk $true -NextAttemptAt $day.AddSeconds(30).ToString('o') -Now $day
Assert-Equal $backoffDecision.Action 'none' 'watchdog: future retry is left to backoff'
Assert-Equal $backoffDecision.Reason 'backoff' 'watchdog: backoff decision reason'
$readyDecision = Get-RtbWatchdogDecision -TaskInstalled $true -TaskState 'Ready' -TaskEnabled $true -DeliberateStop $false -PortListening $false -PortIsRtb $false -HealthOk $true -Now $day
Assert-Equal $readyDecision.Action 'start' 'watchdog: stopped eligible task is started'

$fakeProcesses = @(
    [pscustomobject]@{ Name = 'node'; Id = 4321; PrivateMemorySize64 = [int64]2GB },
    [pscustomobject]@{ Name = 'python'; Id = 1234; PrivateMemorySize64 = [int64]57GB }
)
$largest = Select-RtbLargestProcess -Processes $fakeProcesses
Assert-Equal $largest.Name 'python' 'memory: largest process selected by commit'
Assert-Equal $largest.Pid 1234 'memory: largest process pid selected'
$lowLine = Get-RtbLowMemoryWarning -FreeCommitMB 400 -ThresholdMB 2048 -LargestProcess $largest
Assert-Equal ($lowLine -match 'python') $true 'memory: low commit warning names largest process'
Assert-Equal ($lowLine -match '1234') $true 'memory: low commit warning names largest pid'
Assert-Equal ($lowLine -match 'read-only') $true 'memory: low commit warning is read-only'
Assert-Equal ($null -eq (Get-RtbLowMemoryWarning -FreeCommitMB 4096 -ThresholdMB 2048 -LargestProcess $largest)) $true 'memory: no warning when commit is free'
$statusLine = Format-RtbRestartStatus -State ([pscustomobject]@{ count = 2; lastAt = '2026-12-23T13:46:00.0000000Z'; lastExitCode = 134 })
Assert-Equal ($statusLine -match '2') $true 'status: reports restart count'
Assert-Equal ($statusLine -match '134') $true 'status: reports last restart exit code'
Assert-Equal (Format-RtbRestartStatus -State $null) 'Automatic restarts: 0' 'status: reports zero restarts'

# --- backup -WhatIf is a true dry run -------------------------------------
& {
    $base = Join-Path ([IO.Path]::GetTempPath()) ('rtb backup whatif ' + [guid]::NewGuid().ToString('N'))
    $savedEnv = @{}
    foreach ($name in @('RTB_DATA_DIR', 'RTB_BACKUP_DIR', 'RTB_LOG_DIR', 'RTB_ENV_FILE', 'HISTORY_DB', 'RTB_TEST_ARCHIVE_CALLS')) {
        $savedEnv[$name] = [Environment]::GetEnvironmentVariable($name, 'Process')
    }
    function Get-TestTree {
        param([string]$Root)
        $items = @(Get-ChildItem -LiteralPath $Root -Recurse -Force -ErrorAction Stop | Sort-Object FullName | ForEach-Object {
            $relative = $_.FullName.Substring($Root.Length)
            if ($_.PSIsContainer) { 'D|' + $relative }
            else { 'F|' + $relative + '|' + $_.Length + '|' + (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash }
        })
        return ($items -join "`n")
    }
    function Set-TestEnv {
        param([string]$Data, [string]$Backups, [string]$Logs, [string]$EnvFile, [string]$History)
        $env:RTB_DATA_DIR = $Data
        $env:RTB_BACKUP_DIR = $Backups
        $env:RTB_LOG_DIR = $Logs
        $env:RTB_ENV_FILE = $EnvFile
        $env:HISTORY_DB = $History
    }
    function Invoke-TestRtb {
        param([string]$Script, [string[]]$Arguments)
        $previousErrorAction = $ErrorActionPreference
        $ErrorActionPreference = 'Continue'
        try {
            $text = (& powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File $Script @Arguments 2>&1 | Out-String)
            $code = $LASTEXITCODE
            return [pscustomobject]@{ Text = $text; Code = $code }
        } finally { $ErrorActionPreference = $previousErrorAction }
    }
    try {
        $repo = Join-Path $base 'repo'
        $scriptDir = Join-Path $repo 'scripts/rtb'
        New-Item -ItemType Directory -Path $scriptDir -Force | Out-Null
        foreach ($file in @('rtb.ps1', 'RtbLib.ps1', 'Upstream.ps1', 'Backup.ps1', 'backup.mjs', 'launch.mjs', 'snapshot-verify.mjs')) {
            Copy-Item -LiteralPath (Join-Path $PSScriptRoot $file) -Destination (Join-Path $scriptDir $file)
        }
        $nodeExe = (Get-Command node -ErrorAction Stop).Source
        $data = Join-Path $base 'data/runtime'
        $backups = Join-Path $base 'backups'
        $daily = Join-Path $backups 'daily'
        $logs = Join-Path $base 'logs'
        $envFile = Join-Path $base 'missing.env'
        New-Item -ItemType Directory -Path $data -Force | Out-Null
        New-Item -ItemType Directory -Path (Join-Path $daily '2020-01-01_0330') -Force | Out-Null
        New-Item -ItemType Directory -Path (Join-Path $daily '2020-01-02_0330') -Force | Out-Null
        $makeDb = Join-Path $base 'make-db.mjs'
        [IO.File]::WriteAllText($makeDb, "import { DatabaseSync } from 'node:sqlite'; const db = new DatabaseSync(process.argv[2]); db.exec('CREATE TABLE items (id INTEGER); INSERT INTO items VALUES (1)'); db.close();`n")
        $db = Join-Path $data 'history.sqlite'
        & $nodeExe --no-warnings $makeDb $db
        Assert-Equal $LASTEXITCODE 0 'backup -WhatIf: fixture database created'
        $dbBytes = (Get-Item -LiteralPath $db).Length
        $rtb = Join-Path $scriptDir 'rtb.ps1'
        Set-TestEnv -Data $data -Backups $backups -Logs $logs -EnvFile $envFile -History $db

        $before = Get-TestTree $base
        $result = Invoke-TestRtb -Script $rtb -Arguments @('backup', '-WhatIf')
        $out = $result.Text
        $code = $result.Code
        $after = Get-TestTree $base
        Assert-Equal $code 0 'backup -WhatIf: exits 0'
        Assert-Equal ($before -ceq $after) $true 'backup -WhatIf: writes no backup, directory, log or tree change'
        Assert-Equal ($out.IndexOf($db, [StringComparison]::OrdinalIgnoreCase) -ge 0) $true 'backup -WhatIf: names source database'
        Assert-Equal ($out.Contains([string]$dbBytes + ' bytes')) $true 'backup -WhatIf: names database size'
        Assert-Equal ($out.Contains('Destination directory: ') -and $out.Contains($daily) -and $out -match '\d{4}-\d{2}-\d{2}_\d{4}') $true 'backup -WhatIf: names destination directory'
        Assert-Equal ($out.Contains('Retention:') -and $out.Contains('newest 3')) $true 'backup -WhatIf: states retention keeps newest 3'
        Assert-Equal ($out.Contains('2020-01-01_0330') -or $out.Contains('2020-01-02_0330')) $false 'backup -WhatIf: does not guess old backups removed'
        Assert-Equal ($out -match 'Archive:.*would run' -and $out -match 'order-flow check would') $true 'backup -WhatIf: says archive and check would follow'
        Assert-Equal ($out.Contains('-WhatIf: nothing was created, changed or deleted.')) $true 'backup -WhatIf: says nothing was written'

        $resultNo = Invoke-TestRtb -Script $rtb -Arguments @('backup', '-WhatIf', '-NoArchive')
        $outNo = $resultNo.Text
        $codeNo = $resultNo.Code
        $afterNo = Get-TestTree $base
        Assert-Equal $codeNo 0 'backup -WhatIf -NoArchive: exits 0'
        Assert-Equal ($before -ceq $afterNo) $true 'backup -WhatIf -NoArchive: writes nothing'
        Assert-Equal ($outNo.Contains('Archive: skipped (-NoArchive); the archive and order-flow check would not run.')) $true 'backup -WhatIf -NoArchive: says archive and check would not run'
        Assert-Equal ($outNo -match 'would run after a verified backup') $false 'backup -WhatIf -NoArchive: does not promise archive'

        $empty = Join-Path $base 'empty-data'
        New-Item -ItemType Directory -Path $empty -Force | Out-Null
        Set-TestEnv -Data $empty -Backups $backups -Logs $logs -EnvFile $envFile -History (Join-Path $empty 'history.sqlite')
        $beforeMissing = Get-TestTree $base
        $resultMissing = Invoke-TestRtb -Script $rtb -Arguments @('backup', '-WhatIf')
        $outMissing = $resultMissing.Text
        $codeMissing = $resultMissing.Code
        $afterMissing = Get-TestTree $base
        Assert-Equal $codeMissing 1 'backup -WhatIf: missing database exits 1 like a real run'
        Assert-Equal ($outMissing -match 'no SQLite database') $true 'backup -WhatIf: missing database says so'
        Assert-Equal ($beforeMissing -ceq $afterMissing) $true 'backup -WhatIf: missing database writes nothing'

        # Without -WhatIf the backup, archive and order-flow check still all run.
        $depthDb = Join-Path $data 'depth-v2.sqlite'
        & $nodeExe --no-warnings $makeDb $depthDb
        Assert-Equal $LASTEXITCODE 0 'backup real run: depth fixture database created'
        $cliDir = Join-Path $repo 'build/tools/scripts/rtb/archive'
        New-Item -ItemType Directory -Path $cliDir -Force | Out-Null
        $callsFile = Join-Path $base 'archive-calls.txt'
        $callsJs = @"
import { appendFileSync } from 'node:fs';
appendFileSync($($callsFile | ConvertTo-Json), JSON.stringify(process.argv.slice(2)) + '\n');
if (process.argv.includes('--check-orderflow')) console.log('Order-flow check: complete, 1 days (2026-01-01 -> 2026-01-01), 1 compared in full');
else console.log('archive fixture');
"@
        [IO.File]::WriteAllText((Join-Path $cliDir 'cli.mjs'), $callsJs)
        Set-TestEnv -Data $data -Backups $backups -Logs $logs -EnvFile $envFile -History $db
        $env:RTB_TEST_ARCHIVE_CALLS = $callsFile
        $resultReal = Invoke-TestRtb -Script $rtb -Arguments @('backup')
        $realOut = $resultReal.Text
        $realCode = $resultReal.Code
        Assert-Equal $realCode 0 'backup without -WhatIf: exits 0'
        Assert-Equal ($realOut -match 'verified \d{4}-\d{2}-\d{2}_\d{4}:') $true 'backup without -WhatIf: still creates verified backup'
        Assert-Equal (Test-Path -LiteralPath $callsFile -PathType Leaf) $true 'backup without -WhatIf: still invokes archive CLI'
        $callsText = if (Test-Path -LiteralPath $callsFile -PathType Leaf) { Get-Content -LiteralPath $callsFile | Out-String } else { '' }
        Assert-Equal ($callsText.Contains('--backup') -and $callsText.Contains('--check-orderflow')) $true 'backup without -WhatIf: archive and order-flow check both called'
    } finally {
        foreach ($name in $savedEnv.Keys) { [Environment]::SetEnvironmentVariable($name, $savedEnv[$name], 'Process') }
        if (Test-Path -LiteralPath $base) { Remove-Item -LiteralPath $base -Recurse -Force }
    }
}

# --- -WhatIf allow-list guard -------------------------------------------------
& {
    $base = Join-Path ([IO.Path]::GetTempPath()) ('rtb whatif guard ' + [guid]::NewGuid().ToString('N'))
    $savedEnv = @{}
    foreach ($name in @('PORT', 'RTB_STATE_DIR', 'RTB_ENV_FILE', 'RTB_DATA_DIR', 'RTB_BACKUP_DIR', 'RTB_LOG_DIR', 'HISTORY_DB', 'RTB_UPSTREAM_TEST_ROOT', 'RTB_SPY_LOG')) {
        $savedEnv[$name] = [Environment]::GetEnvironmentVariable($name, 'Process')
    }
    function Get-WatchTree {
        param([string]$Root)
        $items = @(Get-ChildItem -LiteralPath $Root -Recurse -Force -ErrorAction Stop | Sort-Object FullName | ForEach-Object {
            $relative = $_.FullName.Substring($Root.Length)
            if ($_.PSIsContainer) { 'D|' + $relative }
            else { 'F|' + $relative + '|' + $_.Length + '|' + (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash }
        })
        return ($items -join "`n")
    }
    try {
        $watch = Join-Path $base 'watch'
        $repo = Join-Path $watch 'repo'
        $scriptDir = Join-Path $repo 'scripts/rtb'
        $state = Join-Path $watch 'state'
        $data = Join-Path $watch 'data'
        $logs = Join-Path $watch 'logs'
        $backups = Join-Path $watch 'backups'
        $envFile = Join-Path $watch 'missing.env'
        $history = Join-Path $data 'history.sqlite'
        $spyLog = Join-Path $base 'spy.log'
        New-Item -ItemType Directory -Path $scriptDir -Force | Out-Null
        New-Item -ItemType Directory -Path $state -Force | Out-Null
        New-Item -ItemType Directory -Path $data -Force | Out-Null
        New-Item -ItemType Directory -Path $logs -Force | Out-Null
        New-Item -ItemType Directory -Path $backups -Force | Out-Null
        foreach ($file in @('rtb.ps1', 'RtbLib.ps1', 'Upstream.ps1', 'Backup.ps1')) {
            Copy-Item -LiteralPath (Join-Path $PSScriptRoot $file) -Destination (Join-Path $scriptDir $file)
        }
        $tempRtb = Join-Path $scriptDir 'rtb.ps1'
        $source = [IO.File]::ReadAllText($tempRtb)
        $marker = '$cmd = if ([string]::IsNullOrWhiteSpace($Command))'
        $markerAt = $source.IndexOf($marker, [StringComparison]::Ordinal)
        if ($markerAt -lt 0) { throw 'whatif guard test: dispatch marker not found' }
        $spies = @'
# RTB WHATIF TEST SPIES (inserted before option guards and dispatch)
function Write-RtbTestSpy {
    param([string]$Name, [string]$Detail = '')
    [System.IO.File]::AppendAllText($env:RTB_SPY_LOG, ($Name + '|' + $Detail + [Environment]::NewLine))
}
function Invoke-RtbBackup { param([switch]$NoArchive, [switch]$WhatIf) Write-RtbTestSpy 'Invoke-RtbBackup' ('NoArchive=' + [bool]$NoArchive + ';WhatIf=' + [bool]$WhatIf); return 0 }
function Invoke-RtbHeatmapArchive { param([string]$BackupName, [string]$ArchiveNode, [switch]$Configured, [switch]$Flow, [switch]$CryptoHft, [switch]$AggTrades, [switch]$Check, [switch]$DryRun, [string]$RangeFrom, [string]$RangeTo) Write-RtbTestSpy 'Invoke-RtbHeatmapArchive' ('Flow=' + [bool]$Flow + ';CryptoHft=' + [bool]$CryptoHft + ';AggTrades=' + [bool]$AggTrades + ';Check=' + [bool]$Check + ';DryRun=' + [bool]$DryRun + ';RangeFrom=' + $RangeFrom + ';RangeTo=' + $RangeTo); return 0 }
function Install-RtbTask { param([switch]$DryRun) Write-RtbTestSpy 'Install-RtbTask' ('DryRun=' + [bool]$DryRun); return 0 }
function Uninstall-RtbTask { param([switch]$DryRun) Write-RtbTestSpy 'Uninstall-RtbTask' ('DryRun=' + [bool]$DryRun); return 0 }
function Install-RtbBackupTask { param([switch]$DryRun) Write-RtbTestSpy 'Install-RtbBackupTask' ('DryRun=' + [bool]$DryRun); return 0 }
function Uninstall-RtbBackupTask { param([switch]$DryRun) Write-RtbTestSpy 'Uninstall-RtbBackupTask' ('DryRun=' + [bool]$DryRun); return 0 }
function Install-RtbUpstreamTask { param([switch]$DryRun) Write-RtbTestSpy 'Install-RtbUpstreamTask' ('DryRun=' + [bool]$DryRun); return 0 }
function Uninstall-RtbUpstreamTask { param([switch]$DryRun) Write-RtbTestSpy 'Uninstall-RtbUpstreamTask' ('DryRun=' + [bool]$DryRun); return 0 }
function Show-RtbStatus { param([switch]$DoFetch) Write-RtbTestSpy 'Show-RtbStatus' ('DoFetch=' + [bool]$DoFetch); return 0 }
function Show-RtbLogs { param([switch]$DoFollow, [int]$TailLines = 100) Write-RtbTestSpy 'Show-RtbLogs' ('DoFollow=' + [bool]$DoFollow + ';TailLines=' + $TailLines); return 0 }
function Show-RtbBackups { Write-RtbTestSpy 'Show-RtbBackups'; return 0 }
function Show-RtbHelp { Write-RtbTestSpy 'Show-RtbHelp' }
function Start-RtbServer { param([switch]$StartVisible) Write-RtbTestSpy 'Start-RtbServer' ('StartVisible=' + [bool]$StartVisible); return 0 }
function Stop-RtbServer { param([switch]$ForceStop) Write-RtbTestSpy 'Stop-RtbServer' ('ForceStop=' + [bool]$ForceStop); return 0 }
function Restart-RtbServer { param([switch]$StartVisible) Write-RtbTestSpy 'Restart-RtbServer' ('StartVisible=' + [bool]$StartVisible); return 0 }
function Invoke-RtbWatchdog { Write-RtbTestSpy 'Invoke-RtbWatchdog'; return 0 }
function Run-RtbForeground { Write-RtbTestSpy 'Run-RtbForeground'; return 0 }
function Restore-RtbBackup { param([string]$Name, [switch]$Confirmed, [switch]$WithoutServer) Write-RtbTestSpy 'Restore-RtbBackup' ('Name=' + $Name + ';Confirmed=' + [bool]$Confirmed + ';WithoutServer=' + [bool]$WithoutServer); return 0 }
function Invoke-RtbCsv { param([string]$Action, [string]$Dataset) Write-RtbTestSpy 'Invoke-RtbCsv' ('Action=' + $Action + ';Dataset=' + $Dataset + ';Prune=' + [string]$Prune + ';Remove=' + [string]$Remove); return 0 }
function Invoke-RtbUpstreamReport { param([string]$Repo, [string]$ReportDir) Write-RtbTestSpy 'Invoke-RtbUpstreamReport' ('Repo=' + $Repo + ';ReportDir=' + $ReportDir); return [pscustomobject]@{ Count = 0; Conflicts = $false; Path = (Join-Path $ReportDir 'spy.md') } }
function Try-RtbTestBlocked {
    param([string]$Name)
    Write-RtbTestSpy ('BLOCKED:' + $Name)
    throw ('isolated test blocked ' + $Name)
}
function Get-RtbConfigOrExit { return [ordered]@{ PORT = $env:PORT } }
function Apply-RtbConfigToProcess { param($Config) Write-RtbTestSpy 'Apply-RtbConfigToProcess' }
function Get-ScheduledTask { Try-RtbTestBlocked 'Get-ScheduledTask' }
function Get-ScheduledTaskInfo { Try-RtbTestBlocked 'Get-ScheduledTaskInfo' }
function Start-ScheduledTask { Try-RtbTestBlocked 'Start-ScheduledTask' }
function Register-ScheduledTask { Try-RtbTestBlocked 'Register-ScheduledTask' }
function Unregister-ScheduledTask { Try-RtbTestBlocked 'Unregister-ScheduledTask' }
function Start-Process { Try-RtbTestBlocked 'Start-Process' }
function Invoke-RestMethod { Try-RtbTestBlocked 'Invoke-RestMethod' }
function Stop-Process { Try-RtbTestBlocked 'Stop-Process' }
'@
        $patched = $source.Substring(0, $markerAt) + $spies + [Environment]::NewLine + $source.Substring($markerAt)
        [IO.File]::WriteAllText($tempRtb, $patched, (New-Object Text.UTF8Encoding($false)))
        $port = 8787
        while ($port -eq 8787) {
            $probe = New-Object System.Net.Sockets.TcpListener -ArgumentList ([System.Net.IPAddress]::Loopback), 0
            $probe.Start()
            $port = [int]$probe.LocalEndpoint.Port
            $probe.Stop()
        }
        $env:PORT = [string]$port
        $env:RTB_STATE_DIR = $state
        $env:RTB_ENV_FILE = $envFile
        $env:RTB_DATA_DIR = $data
        $env:RTB_BACKUP_DIR = $backups
        $env:RTB_LOG_DIR = $logs
        $env:HISTORY_DB = $history
        $env:RTB_UPSTREAM_TEST_ROOT = $repo
        $env:RTB_SPY_LOG = $spyLog
        [IO.File]::WriteAllText($spyLog, '')
        function Reset-Spy { [IO.File]::WriteAllText($spyLog, '') }
        function Read-Spy { if (-not (Test-Path -LiteralPath $spyLog -PathType Leaf)) { return '' } return [IO.File]::ReadAllText($spyLog) }
        function Invoke-TempRtb {
            param([string[]]$Arguments)
            $previousErrorAction = $ErrorActionPreference
            $ErrorActionPreference = 'Continue'
            try {
                $text = (& powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File $tempRtb @Arguments 2>&1 | Out-String)
                $code = $LASTEXITCODE
                return [pscustomobject]@{ Text = $text; Code = $code }
            } finally { $ErrorActionPreference = $previousErrorAction }
        }
        function Invoke-TempRtbExpression {
            param([string]$Expression)
            $previousErrorAction = $ErrorActionPreference
            $ErrorActionPreference = 'Continue'
            try {
                $escaped = $tempRtb.Replace("'", "''")
                $command = "& '" + $escaped + "' " + $Expression
                $text = (& powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -Command $command 2>&1 | Out-String)
                $code = $LASTEXITCODE
                return [pscustomobject]@{ Text = $text; Code = $code }
            } finally { $ErrorActionPreference = $previousErrorAction }
        }
        # Prove isolation before any -WhatIf command is run: spies sit before the guards and dispatch,
        # the temp repo/state/env lie under the temp root, the port is not 8787, task/process cmdlets are blocked.
        $patchedText = [IO.File]::ReadAllText($tempRtb)
        $spyAt = $patchedText.IndexOf('# RTB WHATIF TEST SPIES', [StringComparison]::Ordinal)
        $dispatchAt = $patchedText.IndexOf($marker, [StringComparison]::Ordinal)
        if ($spyAt -lt 0 -or $dispatchAt -lt 0 -or $spyAt -ge $dispatchAt) { throw 'whatif guard test: spy block is not before dispatch' }
        foreach ($requiredSpy in @('Invoke-RtbBackup', 'Invoke-RtbHeatmapArchive', 'Start-RtbServer', 'Stop-RtbServer', 'Restart-RtbServer', 'Run-RtbForeground', 'Invoke-RtbWatchdog', 'Restore-RtbBackup', 'Invoke-RtbCsv', 'Invoke-RtbUpstreamReport')) {
            if (-not $patchedText.Contains('function ' + $requiredSpy + ' ')) { throw ('whatif guard test: missing spy for ' + $requiredSpy) }
        }
        if ($port -eq 8787) { throw 'whatif guard test: port is 8787' }
        foreach ($name in @('RTB_STATE_DIR', 'RTB_ENV_FILE', 'RTB_DATA_DIR', 'RTB_BACKUP_DIR', 'RTB_LOG_DIR', 'HISTORY_DB', 'RTB_UPSTREAM_TEST_ROOT', 'RTB_SPY_LOG')) {
            $value = [string][Environment]::GetEnvironmentVariable($name, 'Process')
            if (-not $value.StartsWith($base, [StringComparison]::OrdinalIgnoreCase)) { throw ('whatif guard test: env ' + $name + ' escapes temp root') }
        }
        if (-not $repo.StartsWith($base, [StringComparison]::OrdinalIgnoreCase) -or -not $watch.StartsWith($base, [StringComparison]::OrdinalIgnoreCase)) { throw 'whatif guard test: temp paths unsafe' }
        if (-not $spyLog.StartsWith($base, [StringComparison]::OrdinalIgnoreCase) -or $spyLog.StartsWith($watch, [StringComparison]::OrdinalIgnoreCase)) { throw 'whatif guard test: spy log path unsafe' }

        $effectCases = @(
            @{ Label = 'start'; Command = 'start'; Args = @('start') },
            @{ Label = 'stop'; Command = 'stop'; Args = @('stop') },
            @{ Label = 'stop -Force'; Command = 'stop'; Args = @('stop', '-Force') },
            @{ Label = 'restart'; Command = 'restart'; Args = @('restart') },
            @{ Label = 'run'; Command = 'run'; Args = @('run') },
            @{ Label = 'run -Managed'; Command = 'run'; Args = @('run', '-Managed') },
            @{ Label = 'watch'; Command = 'watch'; Args = @('watch') },
            @{ Label = 'restore latest -Yes'; Command = 'restore'; Args = @('restore', 'latest', '-Yes') },
            @{ Label = 'export'; Command = 'export'; Args = @('export', 'depth', '-From', '2026-01-01', '-To', '2026-01-02') },
            @{ Label = 'exports -Prune'; Command = 'exports'; Args = @('exports', '-Prune', '7') },
            @{ Label = 'exports -Remove'; Command = 'exports'; Args = @('exports', '-Remove', '2026-01-01_0300') },
            @{ Label = 'upstream'; Command = 'upstream'; Args = @('upstream') },
            @{ Label = 'status -Fetch'; Command = 'status'; Args = @('status', '-Fetch') }
        )
        foreach ($case in $effectCases) {
            Reset-Spy
            $before = Get-WatchTree $watch
            $result = Invoke-TempRtb -Arguments ($case.Args + @('-WhatIf'))
            $after = Get-WatchTree $watch
            $expected = "-WhatIf is not supported by 'rtb " + $case.Command + "': it has no dry run. Nothing was started, stopped or changed."
            $label = $case.Label
            Assert-Equal $result.Code 1 ($label + ' -WhatIf: exits 1')
            Assert-Equal ($result.Text.Contains($expected)) $true ($label + ' -WhatIf: prints clear message')
            Assert-Equal (Read-Spy) '' ($label + ' -WhatIf: spies not called')
            Assert-Equal ($before -ceq $after) $true ($label + ' -WhatIf: tree unchanged')
        }

        $allowedCases = @(
            @{ Label = 'backup'; Args = @('backup', '-WhatIf'); Spy = 'Invoke-RtbBackup|NoArchive=False;WhatIf=True' },
            @{ Label = 'backup -NoArchive'; Args = @('backup', '-NoArchive', '-WhatIf'); Spy = 'Invoke-RtbBackup|NoArchive=True;WhatIf=True' },
            @{ Label = 'archive -ImportAggTrades'; Args = @('archive', '-ImportAggTrades', '-WhatIf'); Spy = 'Invoke-RtbHeatmapArchive|Flow=False;CryptoHft=False;AggTrades=True;Check=False;DryRun=True;RangeFrom=;RangeTo=' },
            @{ Label = 'archive -Check'; Args = @('archive', '-Check', '-WhatIf'); Spy = 'Invoke-RtbHeatmapArchive|Flow=False;CryptoHft=False;AggTrades=False;Check=True;DryRun=False;RangeFrom=;RangeTo=' },
            @{ Label = 'install'; Args = @('install', '-WhatIf'); Spy = 'Install-RtbTask|DryRun=True' },
            @{ Label = 'uninstall'; Args = @('uninstall', '-WhatIf'); Spy = 'Uninstall-RtbTask|DryRun=True' },
            @{ Label = 'install-backup'; Args = @('install-backup', '-WhatIf'); Spy = 'Install-RtbBackupTask|DryRun=True' },
            @{ Label = 'uninstall-backup'; Args = @('uninstall-backup', '-WhatIf'); Spy = 'Uninstall-RtbBackupTask|DryRun=True' },
            @{ Label = 'install-upstream-check'; Args = @('install-upstream-check', '-WhatIf'); Spy = 'Install-RtbUpstreamTask|DryRun=True' },
            @{ Label = 'uninstall-upstream-check'; Args = @('uninstall-upstream-check', '-WhatIf'); Spy = 'Uninstall-RtbUpstreamTask|DryRun=True' },
            @{ Label = 'help'; Args = @('help', '-WhatIf'); Spy = 'Show-RtbHelp|' },
            @{ Label = 'status'; Args = @('status', '-WhatIf'); Spy = 'Show-RtbStatus|DoFetch=False' },
            @{ Label = 'logs'; Args = @('logs', '-WhatIf'); Spy = 'Show-RtbLogs|DoFollow=False;TailLines=100' },
            @{ Label = 'logs -Follow'; Args = @('logs', '-Follow', '-WhatIf'); Spy = 'Show-RtbLogs|DoFollow=True;TailLines=100' },
            @{ Label = 'backups'; Args = @('backups', '-WhatIf'); Spy = 'Show-RtbBackups|' },
            @{ Label = 'exports list'; Args = @('exports', '-WhatIf'); Spy = 'Invoke-RtbCsv|Action=list;Dataset=;Prune=;Remove=' }
        )
        foreach ($case in $allowedCases) {
            Reset-Spy
            $before = Get-WatchTree $watch
            $result = Invoke-TempRtb -Arguments $case.Args
            $after = Get-WatchTree $watch
            $label = $case.Label
            Assert-Equal $result.Code 0 ($label + ' -WhatIf: exits 0')
            Assert-Equal ((Read-Spy).Trim() -ceq $case.Spy) $true ($label + ' -WhatIf: dispatched with dry-run flag')
            Assert-Equal ($before -ceq $after) $true ($label + ' -WhatIf: tree unchanged')
        }
        foreach ($helpCase in @(
            @{ Label = '-h'; Expression = "'-h' -WhatIf" },
            @{ Label = '--help'; Expression = "'--help' -WhatIf" }
        )) {
            Reset-Spy
            $before = Get-WatchTree $watch
            $result = Invoke-TempRtbExpression -Expression $helpCase.Expression
            $after = Get-WatchTree $watch
            Assert-Equal $result.Code 0 ($helpCase.Label + ' -WhatIf: exits 0')
            Assert-Equal ((Read-Spy).Trim() -ceq 'Show-RtbHelp|') $true ($helpCase.Label + ' -WhatIf: dispatched with dry-run flag')
            Assert-Equal ($before -ceq $after) $true ($helpCase.Label + ' -WhatIf: tree unchanged')
        }

        $realCases = @(
            @{ Label = 'start'; Args = @('start'); Spy = 'Start-RtbServer|StartVisible=False' },
            @{ Label = 'stop'; Args = @('stop'); Spy = 'Stop-RtbServer|ForceStop=False' },
            @{ Label = 'restart'; Args = @('restart'); Spy = 'Restart-RtbServer|StartVisible=False' },
            @{ Label = 'run'; Args = @('run'); Spy = 'Run-RtbForeground|' },
            @{ Label = 'watch'; Args = @('watch'); Spy = 'Invoke-RtbWatchdog|' },
            @{ Label = 'restore'; Args = @('restore', 'latest', '-Yes'); Spy = 'Restore-RtbBackup|Name=latest;Confirmed=True;WithoutServer=False' },
            @{ Label = 'export'; Args = @('export', 'depth', '-From', '2026-01-01', '-To', '2026-01-02'); Spy = 'Invoke-RtbCsv|Action=export;Dataset=depth;Prune=;Remove=' },
            @{ Label = 'exports -Prune'; Args = @('exports', '-Prune', '7'); Spy = 'Invoke-RtbCsv|Action=list;Dataset=;Prune=7;Remove=' },
            @{ Label = 'exports -Remove'; Args = @('exports', '-Remove', '2026-01-01_0300'); Spy = 'Invoke-RtbCsv|Action=list;Dataset=;Prune=;Remove=2026-01-01_0300' },
            @{ Label = 'upstream'; Args = @('upstream'); Spy = 'Invoke-RtbUpstreamReport|Repo=' + $repo + ';ReportDir=' + (Join-Path $repo 'data/rtb/upstream') },
            @{ Label = 'backup'; Args = @('backup'); Spy = 'Invoke-RtbBackup|NoArchive=False;WhatIf=False' },
            @{ Label = 'backup -NoArchive'; Args = @('backup', '-NoArchive'); Spy = 'Invoke-RtbBackup|NoArchive=True;WhatIf=False' },
            @{ Label = 'archive -ImportAggTrades'; Args = @('archive', '-ImportAggTrades'); Spy = 'Invoke-RtbHeatmapArchive|Flow=False;CryptoHft=False;AggTrades=True;Check=False;DryRun=False;RangeFrom=;RangeTo=' },
            @{ Label = 'install'; Args = @('install'); Spy = 'Install-RtbTask|DryRun=False' },
            @{ Label = 'uninstall'; Args = @('uninstall'); Spy = 'Uninstall-RtbTask|DryRun=False' },
            @{ Label = 'install-backup'; Args = @('install-backup'); Spy = 'Install-RtbBackupTask|DryRun=False' },
            @{ Label = 'uninstall-backup'; Args = @('uninstall-backup'); Spy = 'Uninstall-RtbBackupTask|DryRun=False' },
            @{ Label = 'install-upstream-check'; Args = @('install-upstream-check'); Spy = 'Install-RtbUpstreamTask|DryRun=False' },
            @{ Label = 'uninstall-upstream-check'; Args = @('uninstall-upstream-check'); Spy = 'Uninstall-RtbUpstreamTask|DryRun=False' }
        )
        foreach ($case in $realCases) {
            Reset-Spy
            $result = Invoke-TempRtb -Arguments $case.Args
            Assert-Equal $result.Code 0 ($case.Label + ' without -WhatIf: exits 0')
            Assert-Equal ((Read-Spy).Trim() -ceq $case.Spy) $true ($case.Label + ' without -WhatIf: dispatched')
        }

        Reset-Spy
        $resultFalseStop = Invoke-TempRtbExpression -Expression 'stop -WhatIf:$false'
        Assert-Equal $resultFalseStop.Code 0 'stop -WhatIf:$false: exits 0'
        Assert-Equal ((Read-Spy).Trim() -ceq 'Stop-RtbServer|ForceStop=False') $true 'stop -WhatIf:$false: behaves as if -WhatIf not given'
        Reset-Spy
        $resultFalseBackup = Invoke-TempRtbExpression -Expression 'backup -WhatIf:$false'
        Assert-Equal $resultFalseBackup.Code 0 'backup -WhatIf:$false: exits 0'
        Assert-Equal ((Read-Spy).Trim() -ceq 'Invoke-RtbBackup|NoArchive=False;WhatIf=False') $true 'backup -WhatIf:$false: dry-run flag is false'

        Reset-Spy
        $unknownPlain = Invoke-TempRtb -Arguments @('no-such-command')
        Assert-Equal $unknownPlain.Code 1 'unknown command: exits 1'
        Assert-Equal ($unknownPlain.Text.Contains('Unknown command: no-such-command')) $true 'unknown command: prints today''s answer'
        Assert-Equal ((Read-Spy).Trim() -ceq 'Show-RtbHelp|') $true 'unknown command: no effect spy called'
        Reset-Spy
        $unknownWhatIf = Invoke-TempRtb -Arguments @('no-such-command', '-WhatIf')
        Assert-Equal $unknownWhatIf.Code 1 'unknown command -WhatIf: exits 1'
        Assert-Equal ($unknownWhatIf.Text.Contains('Unknown command: no-such-command')) $true 'unknown command -WhatIf: still prints Unknown command'
        Assert-Equal ($unknownWhatIf.Text.Contains('-WhatIf is not supported')) $false 'unknown command -WhatIf: no WhatIf rejection message'
        Assert-Equal ((Read-Spy).Trim() -ceq 'Show-RtbHelp|') $true 'unknown command -WhatIf: no effect spy called'

        # A command added to the switch later is rejected by default.
        $defaultMarker = '    default {'
        $defaultAt = $patched.IndexOf($defaultMarker, [StringComparison]::Ordinal)
        if ($defaultAt -lt 0) { throw 'whatif guard test: switch default marker not found' }
        $madeUp = "    'made-up-effect' { Write-RtbTestSpy 'made-up-effect'; exit 0 }`n"
        $patched = $patched.Substring(0, $defaultAt) + $madeUp + $patched.Substring($defaultAt)
        [IO.File]::WriteAllText($tempRtb, $patched, (New-Object Text.UTF8Encoding($false)))
        Reset-Spy
        $beforeMadeUp = Get-WatchTree $watch
        $madeUpResult = Invoke-TempRtb -Arguments @('made-up-effect', '-WhatIf')
        $afterMadeUp = Get-WatchTree $watch
        $madeUpExpected = "-WhatIf is not supported by 'rtb made-up-effect': it has no dry run. Nothing was started, stopped or changed."
        Assert-Equal $madeUpResult.Code 1 'made-up switch command -WhatIf: exits 1 by default'
        Assert-Equal ($madeUpResult.Text.Contains($madeUpExpected)) $true 'made-up switch command -WhatIf: rejected by allow-list'
        Assert-Equal (Read-Spy) '' 'made-up switch command -WhatIf: not dispatched'
        Assert-Equal ($beforeMadeUp -ceq $afterMadeUp) $true 'made-up switch command -WhatIf: tree unchanged'

        $helpGuardOutput = (& powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot 'rtb.ps1') help | Out-String)
        $helpGuardFlat = ($helpGuardOutput -replace '\s+', ' ')
        Assert-Equal ($helpGuardFlat.Contains('-WhatIf works only with backup, archive, install, uninstall, install-backup, uninstall-backup, install-upstream-check and uninstall-upstream-check, plus read-only help, status (without -Fetch), logs, backups and plain exports; other commands refuse it without doing anything.')) $true 'help: documents -WhatIf allow-list and refusal'
        $docsPath = Join-Path (Split-Path -Parent (Split-Path -Parent $PSScriptRoot)) 'docs/rtb/operations-windows.md'
        $docsText = [IO.File]::ReadAllText($docsPath)
        Assert-Equal ($docsText.Contains('works only with') -and $docsText.Contains('other commands refuse')) $true 'docs: operations-windows documents -WhatIf allow-list and refusal'
    } finally {
        foreach ($name in $savedEnv.Keys) { [Environment]::SetEnvironmentVariable($name, $savedEnv[$name], 'Process') }
        if (Test-Path -LiteralPath $base) { Remove-Item -LiteralPath $base -Recurse -Force }
    }
}

if ($script:Failures -gt 0) {
    Write-Host "SELFTEST FAILED: $($script:Failures) failed, $($script:Passed) passed"
    exit 1
}
Write-Host "SELFTEST OK: $($script:Passed) passed"
exit 0
