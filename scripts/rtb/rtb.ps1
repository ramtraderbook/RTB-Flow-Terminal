param(
    [Parameter(Position = 0)]
    [string]$Command = 'help',
    [switch]$Yes,
    [switch]$NoServer,
    [switch]$Visible,
    [switch]$Follow,
    [switch]$Fetch,
    [switch]$WhatIf,
    [switch]$Managed,
    [switch]$Force,
    [switch]$ImportFlowData,
    [switch]$ImportCryptoHft,
    [switch]$ImportAggTrades,
    [switch]$Check,
    [switch]$DryRun,
    [switch]$NoArchive,
    [string]$From,
    [string]$To,
    [string[]]$Instrument,
    [switch]$Gzip,
    [string]$PriceFrom,
    [string]$PriceTo,
    [string]$PriceStep,
    [string]$Prune,
    [string]$Remove,
    [int]$Lines = 100
)
dynamicparam {
    if ($Command -in @('run', 'backup', 'restore', 'export')) {
        $parameters = New-Object System.Management.Automation.RuntimeDefinedParameterDictionary
        $attributes = New-Object 'System.Collections.ObjectModel.Collection[System.Attribute]'
        $attribute = New-Object System.Management.Automation.ParameterAttribute
        if ($Command -eq 'restore') { $attribute.Position = 1; $parameterName = 'BackupName' }
        elseif ($Command -eq 'export') { $attribute.Position = 1; $parameterName = 'Dataset' }
        else { $parameterName = 'NodePath' }
        $attributes.Add($attribute)
        $parameter = New-Object System.Management.Automation.RuntimeDefinedParameter($parameterName, [string], $attributes)
        $parameters.Add($parameterName, $parameter)
        return $parameters
    }
}

begin {
$NodePath = if ($PSBoundParameters.ContainsKey('NodePath')) { [string]$PSBoundParameters['NodePath'] } else { '' }
$BackupName = if ($PSBoundParameters.ContainsKey('BackupName')) { [string]$PSBoundParameters['BackupName'] } else { '' }
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

. (Join-Path $PSScriptRoot 'RtbLib.ps1')
. (Join-Path $PSScriptRoot 'Upstream.ps1')
. (Join-Path $PSScriptRoot 'Backup.ps1')

$script:RtbRepoRoot = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$script:RtbScript = Join-Path $PSScriptRoot 'rtb.ps1'
$script:LauncherScript = Join-Path $PSScriptRoot 'launch.mjs'
$script:TaskName = 'RTB Flow Terminal'
$script:LogDir = Join-Path (Join-Path $script:RtbRepoRoot 'data') 'logs'
$script:StateDir = if ([string]::IsNullOrWhiteSpace($env:RTB_STATE_DIR)) { Join-Path (Join-Path $script:RtbRepoRoot 'data') 'rtb' } else { [System.IO.Path]::GetFullPath($env:RTB_STATE_DIR) }
$script:EnvFile = if ([string]::IsNullOrWhiteSpace($env:RTB_ENV_FILE)) { Join-Path $script:RtbRepoRoot 'rtb.env' } else { [System.IO.Path]::GetFullPath($env:RTB_ENV_FILE) }
$script:LauncherPidFile = Join-Path $script:StateDir 'launcher.pid'
$script:ServerPidFile = Join-Path $script:StateDir 'server.pid'
$script:StopRequestFile = Join-Path $script:StateDir 'stop.request'

function Write-RtbInfo {
    param([string]$Text, [string]$Color = '', [switch]$Log)
    if ($Log -or $script:LogManagedPreflight) {
        try {
            [void][System.IO.Directory]::CreateDirectory($script:LogDir)
            $path = Join-Path $script:LogDir (Get-RtbLogFileName -Date (Get-Date))
            [System.IO.File]::AppendAllText($path, ('[' + (Get-Date).ToString('o') + '] ' + $Text + [Environment]::NewLine))
        } catch { try { [Console]::Error.WriteLine('Could not write preflight log: ' + $_.Exception.Message) } catch { } }
    }
    try {
        if ([string]::IsNullOrEmpty($Color)) { Write-Host $Text } else { Write-Host $Text -ForegroundColor $Color }
    } catch {
        # A non-interactive host can retain an invalid console handle after allocation.
        try { [Console]::Out.WriteLine($Text) } catch { }
    }
}

function Show-RtbHelp {
    @'
RTB Flow Terminal - Windows operations commands

Usage: rtb <command> [options]

Commands:
  rtb start [-Visible]     Start the server in the background (hidden, detached from this
                           terminal). If the startup task is installed, start via the task.
                           -Visible opens a new visible console window (output is also logged).
  rtb stop [-Force]        Stop gracefully; -Force verifies identity before forced termination.
  rtb restart [-Visible]   Stop, then start again.
  rtb status [-Fetch]      One-command summary: running/PID/uptime, port owner, /api/health,
                           venues (live highlighted), data size/free disk, log path + last 5
                           lines, startup task state, git commit and ahead/behind.
                           -Fetch runs `git fetch --prune` before the git comparison.
  rtb logs [-Follow]       Show the latest log (last 100 lines); -Follow tails it live.
  rtb run                  Reserved for the startup task; use rtb start instead.
  rtb install [-WhatIf]    Register the Windows startup task "RTB Flow Terminal".
                           Requires an elevated (Administrator) PowerShell.
                           -WhatIf prints the exact task definition without registering.
  rtb uninstall [-WhatIf]  Remove the startup task. Requires an elevated PowerShell.
  rtb upstream             Fetch upstream and write a review report; never merge.
  rtb install-upstream-check [-WhatIf]  Install the weekly report task (Administrator).
  rtb uninstall-upstream-check [-WhatIf]  Remove the weekly report task.
  rtb backup [-NoArchive]  Create a verified online daily backup now; -NoArchive skips
                           the heatmap/order-flow archive.
  rtb backups              List daily backups.
  rtb restore <name|latest> [-Yes]  Stop, preserve current files and restore a backup.
  rtb archive [-ImportFlowData | -ImportCryptoHft | -ImportAggTrades | -Check] [-From YYYY-MM-DD] [-To YYYY-MM-DD] [-DryRun]
                           Publish heatmap and order-flow UTC days from the newest verified backup;
                           -Check reads only (no writer lock, writes or log): compares published order-flow
                           days with exact inputs in days/ and prints one line per incomplete day; the
                           newest 8 days are rendered in memory and compared, older days checked for
                           presence. Combines with no import option. -Check is already read-only, so
                           -WhatIf is unnecessary with it and does not change it.
                           -ImportFlowData imports Flow Data depth using RTB_FLOW_DEPTH_DB (read-only).
                           -ImportCryptoHft imports CryptoHFT raw L2 (RTB_CRYPTOHFT_L2_ROOT) and
                           liquidations (RTB_FLOW_LIQUIDATIONS_DIR) read-only, completed UTC days
                           only, resumable, at below-normal priority (about 2 h and 2.7 GB for
                           180 days; run off-hours).
                           -ImportAggTrades rebuilds the order-flow footprint, flow, large prints and
                           trade coverage for only 2026-12-10..2026-12-14 from RTB Flow Data's
                           Binance BTCUSDT perpetual aggTrades (RTB_FLOW_AGGTRADES_DIR, or the
                           aggTrades directory beside RTB_FLOW_LIQUIDATIONS_DIR) read-only, composed
                           over each day's archived input keeping existing liquidations; provenance says
                           Binance perp only. -DryRun with -ImportAggTrades prints counts/sizes only.
                           -WhatIf works only with -ImportAggTrades (same read-only dry run);
                           other archive modes have no dry run and reject -WhatIf before starting.
  rtb export <dataset> -From <UTC> -To <UTC> [-Instrument id[,id]] [-Gzip]
                           Export from the local recorder and archives. Depth also takes -PriceFrom, -PriceTo and -PriceStep.
  rtb exports [-Prune <days> | -Remove <name>]  List or remove completed CSV exports.
  rtb install-backup [-WhatIf] / uninstall-backup [-WhatIf]  Manage daily backup and archive task.
  rtb help                 Show this help.

Before rebooting or updating, run .\rtb stop. Windows shutdown, Task Scheduler End
or Stop-ScheduledTask can kill the process without closing SQLite stores.
Never close the -Visible window with X; use .\rtb stop or Ctrl+C.

Configuration:
  Optional rtb.env at the repository root (KEY=VALUE lines, # comment lines).
  See rtb.env.example. PORT defaults to 8787; HLM_ALLOWED_HOSTS lists extra Host names
  (e.g. for Tailscale Serve / a reverse proxy).

Logs and state:
  data/logs/rtb-live-YYYY-MM-DD.log   daily log (last 14 days kept)
  data/rtb/                           pid files and the launcher stop request

The original `npm run live` command still works unchanged.
'@ | Write-Host
}

function Get-RtbConfigOrExit {
    try {
        return (Select-RtbEnv -Config (Read-RtbEnvFile -Path $script:EnvFile))
    } catch {
        Write-RtbInfo ("Config error in rtb.env: " + $_.Exception.Message) 'Red'
        exit 1
    }
}

function Get-RtbEffectivePort {
    param($Config)
    try {
        return (Resolve-RtbPort -Config $Config -ProcessPort $env:PORT)
    } catch {
        Write-RtbInfo ("Configuration error: " + $_.Exception.Message) 'Red'
        exit 1
    }
}

function Apply-RtbConfigToProcess {
    param($Config)
    foreach ($key in @($Config.Keys)) {
        [Environment]::SetEnvironmentVariable([string]$key, [string]$Config[$key], 'Process')
    }
}

function Get-ListenerInfo {
    param([int]$Port)

    $ownerId = $null
    $localAddress = $null
    try {
        $conn = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
        if ($null -ne $conn) {
            $ownerId = [int]$conn.OwningProcess
            $localAddress = [string]$conn.LocalAddress
        }
    } catch { }

    if ($null -eq $ownerId) {
        try {
            $lines = @(& netstat -ano -p tcp 2>$null)
            foreach ($line in $lines) {
                if ($line -match ("^\s*TCP\s+(\S+):" + $Port + "\s+\S+\s+LISTENING\s+(\d+)\s*$")) {
                    $localAddress = $Matches[1]
                    $ownerId = [int]$Matches[2]
                    break
                }
            }
        } catch { }
    }

    if ($null -eq $ownerId) {
        return [pscustomobject]@{ Listening = $false; Pid = $null; Name = $null; CommandLine = $null; CreationDate = $null; LocalAddress = $null }
    }

    $name = $null
    $cmdLine = $null
    $created = $null
    try {
        $proc = Get-CimInstance Win32_Process -Filter ("ProcessId = {0}" -f $ownerId) -ErrorAction SilentlyContinue
        if ($null -ne $proc) {
            $name = [string]$proc.Name
            $cmdLine = [string]$proc.CommandLine
            $created = $proc.CreationDate
        }
    } catch { }
    if ($null -eq $created) {
        try {
            $p = Get-Process -Id $ownerId -ErrorAction SilentlyContinue
            if ($null -ne $p) { $created = $p.StartTime }
        } catch { }
    }

    return [pscustomobject]@{
        Listening = $true
        Pid = $ownerId
        Name = $name
        CommandLine = $cmdLine
        CreationDate = $created
        LocalAddress = $localAddress
    }
}

function Get-ProcessInfoById {
    param([int]$Id)
    try {
        $proc = Get-Process -Id $Id -ErrorAction SilentlyContinue
        if ($null -eq $proc) { return $null }
        $cmdLine = $null
        $created = $null
        try {
            $cim = Get-CimInstance Win32_Process -Filter ("ProcessId = {0}" -f $Id) -ErrorAction SilentlyContinue
            if ($null -ne $cim) { $cmdLine = [string]$cim.CommandLine; $created = $cim.CreationDate }
        } catch { }
        if ($null -eq $created) { try { $created = $proc.StartTime } catch { } }
        return [pscustomobject]@{ Pid = $Id; Name = [string]$proc.ProcessName; CommandLine = $cmdLine; CreationDate = $created }
    } catch {
        return $null
    }
}

function Get-PidFromFile {
    param([string]$Path)
    try {
        if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) { return $null }
        $text = (Get-Content -LiteralPath $Path -Raw -ErrorAction SilentlyContinue)
        if ([string]::IsNullOrWhiteSpace($text)) { return $null }
        $parsed = 0
        if ([int]::TryParse($text.Trim(), [ref]$parsed) -and $parsed -gt 0) { return $parsed }
    } catch { }
    return $null
}

function Test-IsRtbLauncherProcess {
    param($ProcessInfo)
    if ($null -eq $ProcessInfo) { return $false }
    if ([string]::IsNullOrWhiteSpace($ProcessInfo.CommandLine)) { return $false }
    return ($ProcessInfo.CommandLine -match '(?i)scripts[\\/]rtb[\\/](launch\.mjs|host-server\.ps1)')
}

function Test-IsRtbServerCommandLine {
    param([string]$CommandLine)
    if ([string]::IsNullOrWhiteSpace($CommandLine)) { return $false }
    return ($CommandLine -match '(?i)start-live\.mjs')
}

function Get-RtbManagedLauncher {
    $launcherId = Get-PidFromFile -Path $script:LauncherPidFile
    if ($null -eq $launcherId) { return $null }
    $info = Get-ProcessInfoById -Id $launcherId
    if ((Test-IsRtbLauncherProcess -ProcessInfo $info)) { return $info }
    return $null
}

function Get-RtbManagedServerFromPidFile {
    $serverId = Get-PidFromFile -Path $script:ServerPidFile
    if ($null -eq $serverId) { return $null }
    $info = Get-ProcessInfoById -Id $serverId
    if ($null -eq $info) { return $null }
    if ((Test-IsRtbServerCommandLine -CommandLine $info.CommandLine) -or (Test-IsRtbLauncherProcess -ProcessInfo $info)) { return $info }
    return $null
}

function Assert-PortFreeAndNoInstance {
    param([int]$Port)

    $script:RtbDuplicate = $false
    $listener = Get-ListenerInfo -Port $Port
    if ($listener.Listening) {
        $script:RtbDuplicate = Test-IsRtbServerCommandLine -CommandLine $listener.CommandLine
        Write-RtbInfo ("RTB Flow Terminal cannot start: port " + $Port + " is already in use.") 'Red'
        Write-RtbInfo ("  Owning PID: " + $listener.Pid) 'Red'
        Write-RtbInfo ("  Process: " + $(if ($listener.Name) { $listener.Name } else { '<unknown>' })) 'Red'
        Write-RtbInfo ("  Command line: " + $(if ($listener.CommandLine) { $listener.CommandLine } else { '<unavailable>' })) 'Red'
        Write-RtbInfo "  Use 'rtb status' to inspect it or 'rtb stop' to stop the managed server." 'Yellow'
        return $false
    }

    $managed = Get-RtbManagedLauncher
    if ($null -eq $managed) { $managed = Get-RtbManagedServerFromPidFile }
    if ($null -ne $managed) {
        $script:RtbDuplicate = $true
        Write-RtbInfo ("RTB Flow Terminal cannot start: another instance is already starting/running (PID " + $managed.Pid + ").") 'Red'
        Write-RtbInfo ("  Process: " + $managed.Name) 'Red'
        Write-RtbInfo ("  Command line: " + $(if ($managed.CommandLine) { $managed.CommandLine } else { '<unavailable>' })) 'Red'
        return $false
    }
    return $true
}

function Initialize-RtbLogs {
    if (-not (Test-Path -LiteralPath $script:LogDir)) {
        New-Item -ItemType Directory -Path $script:LogDir -Force | Out-Null
    }
    try { Remove-RtbExpiredLogs -Directory $script:LogDir -Today ([datetime]::Today) } catch { }
    return (Join-Path $script:LogDir (Get-RtbLogFileName -Date (Get-Date)))
}

function Show-LogTail {
    param([string]$Path, [int]$Count = 5)
    if (Test-Path -LiteralPath $Path -PathType Leaf) {
        try {
            $tail = @(Get-Content -LiteralPath $Path -Tail $Count -ErrorAction SilentlyContinue)
            foreach ($line in $tail) { Write-Host ("  | " + $line) }
            return
        } catch { }
    }
    Write-Host "  (no log lines yet)"
}

function Get-ScheduledTaskSafe {
    try {
        return (Get-ScheduledTask -TaskName $script:TaskName -ErrorAction SilentlyContinue)
    } catch {
        return $null
    }
}

function Get-ScheduledTaskInfoSafe {
    try {
        return (Get-ScheduledTaskInfo -TaskName $script:TaskName -ErrorAction SilentlyContinue)
    } catch {
        return $null
    }
}

function Test-RtbElevated {
    try {
        $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
        $principal = New-Object Security.Principal.WindowsPrincipal($identity)
        return $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
    } catch {
        return $false
    }
}

function Invoke-GitText {
    param([string[]]$Arguments)
    try {
        $output = & git -C $script:RtbRepoRoot @Arguments 2>$null
        if ($LASTEXITCODE -ne 0) { return $null }
        return (($output | Out-String).Trim())
    } catch {
        return $null
    }
}

function Get-GitSummary {
    param([switch]$DoFetch)

    if (-not (Get-Command git -ErrorAction SilentlyContinue)) {
        return 'git not found on PATH'
    }
    if ($DoFetch) {
        Write-Host 'Git: fetching origin (git fetch --prune)...'
        try {
            $fetchOut = & git -C $script:RtbRepoRoot fetch --prune 2>&1
            if ($LASTEXITCODE -ne 0) {
                Write-RtbInfo ("Git fetch failed: " + (($fetchOut | Out-String).Trim())) 'Yellow'
            }
        } catch {
            Write-RtbInfo ("Git fetch failed: " + $_.Exception.Message) 'Yellow'
        }
    }

    $hash = Invoke-GitText -Arguments @('rev-parse', '--short', 'HEAD')
    if ($null -eq $hash) { return 'not a git worktree (or git unavailable)' }
    $subject = Invoke-GitText -Arguments @('log', '-1', '--pretty=%s')
    $branch = Invoke-GitText -Arguments @('rev-parse', '--abbrev-ref', 'HEAD')

    $upstream = Invoke-GitText -Arguments @('rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}')
    $compareRef = $upstream
    if ([string]::IsNullOrWhiteSpace($compareRef) -and -not [string]::IsNullOrWhiteSpace($branch) -and $branch -ne 'HEAD') {
        $candidate = 'origin/' + $branch
        $verify = Invoke-GitText -Arguments @('rev-parse', '--verify', '--quiet', $candidate)
        if (-not [string]::IsNullOrWhiteSpace($verify)) { $compareRef = $candidate }
    }

    $stateText = ''
    if (-not [string]::IsNullOrWhiteSpace($compareRef)) {
        $counts = Invoke-GitText -Arguments @('rev-list', '--left-right', '--count', ('HEAD...' + $compareRef))
        if (-not [string]::IsNullOrWhiteSpace($counts)) {
            $parts = $counts -split '\s+'
            if ($parts.Length -ge 2) {
                $ahead = $parts[0]
                $behind = $parts[1]
                $fetchedText = if ($DoFetch) { 'fetched' } else { 'local refs, use -Fetch to update' }
                $stateText = (', ' + $compareRef + ': local ahead ' + $ahead + ', upstream ahead ' + $behind + ' (' + $fetchedText + ')')
            }
        }
    } else {
        $stateText = ', no upstream configured'
    }

    return ($hash + ' ' + $subject + ' (branch ' + $branch + $stateText + ')')
}

function Show-RtbStatus {
    param([switch]$DoFetch)

    $config = Get-RtbConfigOrExit
    $port = Get-RtbEffectivePort -Config $config

    Write-Host '=== RTB Flow Terminal status ==='
    if (Test-Path -LiteralPath $script:EnvFile -PathType Leaf) {
        Write-Host ("Config: " + $script:EnvFile)
    } else {
        Write-Host ("Config: rtb.env not found (defaults; PORT " + $port + ")")
    }

    $listener = Get-ListenerInfo -Port $port
    $serverInfo = $null
    if ($listener.Listening) {
        $serverInfo = Get-ProcessInfoById -Id $listener.Pid
        $isRtb = Test-IsRtbServerCommandLine -CommandLine $listener.CommandLine
        if ($isRtb) {
            Write-RtbInfo ("Server: RUNNING (PID " + $listener.Pid + ")") 'Green'
            $uptimeText = 'unavailable'
            if ($null -ne $listener.CreationDate) {
                try { $uptimeText = Format-RtbDuration ((Get-Date) - ([datetime]$listener.CreationDate)) } catch { $uptimeText = 'unavailable' }
            }
            Write-Host ("Uptime: " + $uptimeText + " (since " + $(if ($null -ne $listener.CreationDate) { ([datetime]$listener.CreationDate).ToString('yyyy-MM-dd HH:mm:ss') } else { 'unknown' }) + ")")
        } else {
            Write-RtbInfo ("Server: NOT RUNNING as RTB Flow Terminal (port " + $port + " is used by another process)") 'Yellow'
        }
    } else {
        Write-RtbInfo 'Server: NOT RUNNING' 'Yellow'
        $managedLauncher = Get-RtbManagedLauncher
        if ($null -ne $managedLauncher) {
            Write-Host ("Launcher: PID " + $managedLauncher.Pid + " alive (starting or stopping; port not listening yet)")
        } else {
            $pidText = Get-PidFromFile -Path $script:ServerPidFile
            if ($null -ne $pidText) {
                $pinfo = Get-ProcessInfoById -Id $pidText
                if ($null -ne $pinfo) { Write-Host ("Launcher/server PID file: " + $pinfo.Pid + " alive (port not listening yet)") }
            }
        }
    }

    if ($listener.Listening) {
        Write-Host ("Port " + $port + ": LISTENING on " + $(if ($listener.LocalAddress) { $listener.LocalAddress } else { '127.0.0.1' }) + " (owning PID " + $listener.Pid + ")")
    } else {
        Write-Host ("Port " + $port + ": NOT LISTENING")
    }
    if ($listener.Listening -and $listener.CommandLine) {
        Write-Host ("  Owner command: " + $listener.CommandLine)
    }

    try {
        $health = Invoke-RestMethod -UseBasicParsing -Uri ("http://127.0.0.1:" + $port + "/api/health") -TimeoutSec 5
        $healthJson = ($health | ConvertTo-Json -Compress -Depth 5)
        Write-RtbInfo ("GET /api/health: " + $healthJson) 'Green'
    } catch {
        Write-RtbInfo ("GET /api/health: FAILED (" + $_.Exception.Message + ")") 'Red'
    }

    try {
        $venueResponse = Invoke-RestMethod -UseBasicParsing -Uri ("http://127.0.0.1:" + $port + "/api/orderbooks/venues") -TimeoutSec 5
        $venues = @($venueResponse.venues)
        $selected = @($venueResponse.selectedVenues)
        Write-Host ("Venues (/api/orderbooks/venues, selected " + $selected.Count + "):")
        foreach ($venue in $venues) {
            $id = [string]$venue.id
            $status = [string]$venue.status
            $isLive = ($status -ieq 'live')
            $selectedMark = if ($selected -contains $id) { 'selected' } else { '         ' }
            $line = ("  {0,-12} {1,-10} {2} {3}" -f $id, $status, $(if ($isLive) { '[LIVE]    ' } else { '[not live]' }), $selectedMark)
            if ($isLive) {
                Write-Host $line -ForegroundColor Green
            } else {
                Write-Host $line -ForegroundColor DarkGray
            }
        }
    } catch {
        Write-RtbInfo ("Venues: FAILED (" + $_.Exception.Message + ")") 'Red'
    }

    $runtimeDir = Join-Path (Join-Path $script:RtbRepoRoot 'data') 'runtime'
    $bytes = 0
    if (Test-Path -LiteralPath $runtimeDir -PathType Container) {
        try {
            $measure = Get-ChildItem -LiteralPath $runtimeDir -Recurse -File -Force -ErrorAction SilentlyContinue | Measure-Object -Property Length -Sum
            if ($null -ne $measure -and $null -ne $measure.Sum) { $bytes = [double]$measure.Sum }
        } catch { }
        Write-Host ("Data folder (data/runtime): " + (Format-RtbBytes -Bytes $bytes))
    } else {
        Write-Host "Data folder (data/runtime): (not created yet)"
    }
    try {
        $root = [System.IO.Path]::GetPathRoot($script:RtbRepoRoot)
        $drive = New-Object -TypeName System.IO.DriveInfo -ArgumentList $root
        Write-Host ("Free disk (" + $drive.Name + "): " + (Format-RtbBytes -Bytes $drive.AvailableFreeSpace) + " free of " + (Format-RtbBytes -Bytes $drive.TotalSize))
    } catch {
        Write-Host "Free disk: unavailable"
    }

    $todayLog = Join-Path $script:LogDir (Get-RtbLogFileName -Date (Get-Date))
    if (Test-Path -LiteralPath $todayLog -PathType Leaf) {
        $logSize = 0
        try { $logSize = (Get-Item -LiteralPath $todayLog).Length } catch { }
        Write-Host ("Log file: " + $todayLog + " (" + (Format-RtbBytes -Bytes $logSize) + ")")
        Write-Host "Last 5 log lines:"
        Show-LogTail -Path $todayLog -Count 5
    } else {
        Write-Host ("Log file: " + $todayLog + " (not created yet)")
        Write-Host "Last 5 log lines:"
        Write-Host "  (no log file yet)"
    }

    $task = Get-ScheduledTaskSafe
    if ($null -ne $task) {
        $taskInfo = Get-ScheduledTaskInfoSafe
        $state = [string]$task.State
        $extra = ''
        if ($null -ne $taskInfo) {
            $lastRun = try { $taskInfo.LastRunTime } catch { $null }
            $lastResult = try { $taskInfo.LastTaskResult } catch { $null }
            $extra = " (LastRunTime: " + $(if ($null -ne $lastRun) { [string]$lastRun } else { 'never' }) + ", LastTaskResult: " + $(if ($null -ne $lastResult) { [string]$lastResult } else { 'n/a' }) + ")"
        }
        Write-RtbInfo ("Startup task '" + $script:TaskName + "': INSTALLED, State: " + $state + $extra) 'Green'
    } else {
        Write-RtbInfo ("Startup task '" + $script:TaskName + "': NOT INSTALLED ('rtb install' registers it)") 'Yellow'
    }

    Write-Host ("Git: " + (Get-GitSummary -DoFetch:$DoFetch))
    Write-Host (Get-RtbUpstreamStatus -ReportDir (Join-Path $script:RtbRepoRoot 'data/rtb/upstream'))
    Show-RtbBackupStatus
    Show-RtbHeatmapArchiveStatus -Config $config
    exit 0
}

function Wait-RtbStartup {
    param([int]$Port, [int]$TimeoutSeconds = 120, $ChildProcess = $null, [string]$LogPath = '')

    $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
    while ((Get-Date) -lt $deadline) {
        $listener = Get-ListenerInfo -Port $Port
        if ($listener.Listening) {
            Write-RtbInfo ("Started RTB Flow Terminal (PID " + $listener.Pid + ") on http://127.0.0.1:" + $Port) 'Green'
            return $true
        }
        if ($null -ne $ChildProcess) {
            try { $ChildProcess.Refresh() } catch { }
            if ($ChildProcess.HasExited) {
                $code = $null
                try { $code = $ChildProcess.ExitCode } catch { }
                Write-RtbInfo ("Start failed: launcher exited with code " + $(if ($null -ne $code) { $code } else { 'unknown' }) + ".") 'Red'
                if (-not [string]::IsNullOrWhiteSpace($LogPath)) {
                    Write-Host "Log tail:"
                    Show-LogTail -Path $LogPath -Count 10
                }
                return $false
            }
        }
        Start-Sleep -Milliseconds 500
    }
    Write-RtbInfo ("Start timed out after " + $TimeoutSeconds + " seconds waiting for port " + $Port + ".") 'Red'
    $log = if (-not [string]::IsNullOrWhiteSpace($LogPath)) { $LogPath } else { Join-Path $script:LogDir (Get-RtbLogFileName -Date (Get-Date)) }
    if (Test-Path -LiteralPath $log -PathType Leaf) {
        Write-Host "Log tail:"
        Show-LogTail -Path $log -Count 10
    }
    return $false
}

function Start-RtbServer {
    param([switch]$StartVisible)

    $config = Get-RtbConfigOrExit
    $port = Get-RtbEffectivePort -Config $config
    if (-not (Assert-PortFreeAndNoInstance -Port $port)) { return 1 }

    $logPath = Initialize-RtbLogs
    $task = Get-ScheduledTaskSafe

    if ($StartVisible) {
        Write-Host "Starting RTB Flow Terminal in a new visible console (log: $logPath)..."
        $argString = '-NoProfile -ExecutionPolicy Bypass -File "' + $script:RtbScript + '" run -Managed'
        $oldEcho = $env:RTB_ECHO
        $env:RTB_ECHO = '1'
        try {
            $proc = Start-Process -FilePath 'powershell.exe' -ArgumentList $argString -WorkingDirectory $script:RtbRepoRoot -WindowStyle Normal -PassThru
        } finally {
            if ($null -eq $oldEcho) { Remove-Item Env:RTB_ECHO -ErrorAction SilentlyContinue } else { $env:RTB_ECHO = $oldEcho }
        }
        if (-not (Wait-RtbStartup -Port $port -TimeoutSeconds 120 -ChildProcess $proc -LogPath $logPath)) { return 1 }
        return 0
    }

    if ($null -ne $task) {
        Write-Host ("Starting via startup task '" + $script:TaskName + "' (log: " + $logPath + ")...")
        if ([string]$task.State -eq 'Running') {
            # A previous task run may be finishing (e.g. right after `rtb restart`).
            # Give it a moment to settle into Ready or start listening before deciding.
            $settleUntil = (Get-Date).AddSeconds(60)
            while ((Get-Date) -lt $settleUntil) {
                if ((Get-ListenerInfo -Port $port).Listening) { break }
                Start-Sleep -Milliseconds 250
                $task = Get-ScheduledTaskSafe
                if ($null -eq $task -or [string]$task.State -ne 'Running') { break }
            }
        }
        $taskNow = Get-ScheduledTaskSafe
        $listeningNow = (Get-ListenerInfo -Port $port).Listening
        if (-not $listeningNow -and ($null -eq $taskNow -or [string]$taskNow.State -ne 'Running')) {
            try {
                Start-ScheduledTask -TaskName $script:TaskName -ErrorAction Stop
            } catch {
                Write-RtbInfo ("Could not start startup task: " + $_.Exception.Message) 'Red'
                return 1
            }
        } elseif ($listeningNow) {
            Write-Host "Startup task is already running; waiting for the port..."
        } else {
            Write-RtbInfo 'Startup task is still running after 60 seconds; try again once it stops.' 'Red'
            return 1
        }
        if (-not (Wait-RtbStartup -Port $port -TimeoutSeconds 120 -LogPath $logPath)) { return 1 }
        return 0
    }

    Write-Host "Starting RTB Flow Terminal hidden in the background (log: $logPath)..."
    $argString = '-NoProfile -ExecutionPolicy Bypass -File "' + $script:RtbScript + '" run -Managed'
    $oldEcho = $env:RTB_ECHO
    $env:RTB_ECHO = '0'
    try {
        $proc = Start-Process -FilePath 'powershell.exe' -ArgumentList $argString -WorkingDirectory $script:RtbRepoRoot -WindowStyle Hidden -PassThru
    } finally {
        if ($null -eq $oldEcho) { Remove-Item Env:RTB_ECHO -ErrorAction SilentlyContinue } else { $env:RTB_ECHO = $oldEcho }
    }
    if (-not (Wait-RtbStartup -Port $port -TimeoutSeconds 120 -ChildProcess $proc -LogPath $logPath)) { return 1 }
    return 0
}

function Stop-RtbVerifiedServer {
    param([switch]$CheckOnly, $BoundIdentity)
    $recordPath = Join-Path $script:StateDir 'server.json'
    $live = $null
    try {
        $record = [System.IO.File]::ReadAllText($recordPath) | ConvertFrom-Json
        if (-not $CheckOnly -and ($null -eq $BoundIdentity -or
            [int]$record.pid -ne [int]$BoundIdentity.pid -or
            [string]$record.createdAt -cne [string]$BoundIdentity.createdAt -or
            [int]$record.launcherPid -ne [int]$BoundIdentity.launcherPid)) {
            throw 'identity mismatch or replacement since the stop request'
        }
        $id = [int]$record.pid
        $expectedTime = [datetimeoffset]::Parse([string]$record.createdAt).ToUniversalTime()
        $expectedName = [string]$record.executable
        if ($id -le 0 -or [string]::IsNullOrWhiteSpace($expectedName)) { throw 'invalid identity' }
        $live = Get-Process -Id $id -ErrorAction Stop
        # Keep the process object alive through taskkill: Windows cannot reuse
        # this PID while the open process handle still references its object.
        $handle = $live.Handle
        if ($live.HasExited) { throw 'recorded process has exited' }
        $liveTime = [datetimeoffset]$live.StartTime.ToUniversalTime()
        $liveName = [System.IO.Path]::GetFileName($live.MainModule.FileName)
        $sameSecond = [math]::Floor($expectedTime.ToUnixTimeMilliseconds() / 1000) -eq [math]::Floor($liveTime.ToUnixTimeMilliseconds() / 1000)
        if (-not $sameSecond -or $expectedName -ine $liveName) {
            Write-RtbInfo ("Identity mismatch; recorded PID $id time $expectedTime executable $expectedName; live PID $($live.Id) time $liveTime executable $liveName. Refusing force.") 'Red'
            return 1
        }
        if ($CheckOnly) {
            Write-RtbInfo "No managed launcher is available for a graceful stop; refusing force." 'Red'
            return 1
        }
        Write-RtbInfo ("Forcing termination of verified PID $id and its process tree; unflushed data may be lost.") 'Yellow'
        & taskkill.exe /PID $id /T /F | Out-Null
        if ($LASTEXITCODE -ne 0) { Write-RtbInfo 'Forced termination failed.' 'Red'; return 1 }
        return 0
    } catch {
        Write-RtbInfo ("Cannot verify recorded server identity at $recordPath; refusing force: " + $_.Exception.Message) 'Red'
        return 1
    } finally {
        if ($null -ne $live) { $live.Dispose() }
    }
}

function Stop-RtbServer {
    param([switch]$ForceStop)
    $config = Get-RtbConfigOrExit
    $port = Get-RtbEffectivePort -Config $config
    $listener = Get-ListenerInfo -Port $port
    $launcher = Get-RtbManagedLauncher

    if ($ForceStop -and $null -eq $launcher -and -not $listener.Listening) {
        try {
            $stale = [System.IO.File]::ReadAllText((Join-Path $script:StateDir 'server.json')) | ConvertFrom-Json
            if ([int]$stale.pid -gt 0 -and $null -ne (Get-Process -Id ([int]$stale.pid) -ErrorAction SilentlyContinue)) {
                return (Stop-RtbVerifiedServer -CheckOnly)
            }
        } catch { }
        Write-RtbInfo ("RTB Flow Terminal is not running (port " + $port + " is not listening).") 'Yellow'
        return 0
    }
    if ($ForceStop -and $null -eq $launcher -and (Test-Path -LiteralPath (Join-Path $script:StateDir 'server.json') -PathType Leaf)) {
        return (Stop-RtbVerifiedServer -CheckOnly)
    }
    if (-not $listener.Listening -and $null -eq $launcher) {
        Write-RtbInfo ("RTB Flow Terminal is not running (port " + $port + " is not listening).") 'Yellow'
        return 0
    }

    if ($null -ne $launcher) {
        # Freeze the identity before requesting a stop. Never force a later occupant.
        $bound = $null
        try {
            $candidate = [System.IO.File]::ReadAllText((Join-Path $script:StateDir 'server.json')) | ConvertFrom-Json
            if ([int]$candidate.pid -gt 0 -and [int]$candidate.launcherPid -eq [int]$launcher.Pid -and -not [string]::IsNullOrWhiteSpace([string]$candidate.createdAt)) { $bound = $candidate }
        } catch { }
        if (-not (Test-Path -LiteralPath $script:StateDir)) {
            New-Item -ItemType Directory -Path $script:StateDir -Force | Out-Null
        }
        Write-Host ("Requesting graceful stop via launcher PID " + $launcher.Pid + " (Ctrl+C to the server process)...")
        try {
            [System.IO.File]::WriteAllText($script:StopRequestFile, (Get-Date).ToString('o'))
        } catch {
            Write-RtbInfo ("Could not write stop request: " + $_.Exception.Message) 'Red'
            return 1
        }
        $timeoutMs = 40000
        $requestedTimeout = 0
        if ([int]::TryParse($env:RTB_STOP_TIMEOUT_MS, [ref]$requestedTimeout) -and $requestedTimeout -ge 1000) { $timeoutMs = $requestedTimeout }
        $deadline = (Get-Date).AddMilliseconds($timeoutMs)
        $stopped = $false
        while ((Get-Date) -lt $deadline) {
            Start-Sleep -Milliseconds 500
            $nowListener = Get-ListenerInfo -Port $port
            $nowLauncher = Get-ProcessInfoById -Id $launcher.Pid
            if (-not $nowListener.Listening -and $null -eq $nowLauncher) { $stopped = $true; break }
        }
        if ($stopped) {
            try {
                $exitRecord = [System.IO.File]::ReadAllText((Join-Path $script:StateDir 'last-exit.json')) | ConvertFrom-Json
                if ($null -eq $bound -or [int]$exitRecord.pid -ne [int]$bound.pid -or
                    [string]$exitRecord.createdAt -cne [string]$bound.createdAt -or
                    [int]$exitRecord.launcherPid -ne [int]$bound.launcherPid -or $null -eq $exitRecord.exitCode -or $exitRecord.exitCode -cne 0) { throw 'server exit was unsuccessful or identity does not match' }
                Write-RtbInfo "Stopped gracefully (SQLite stores flushed and closed)." 'Green'
                return 0
            } catch {
                Write-RtbInfo ("Cannot confirm successful server shutdown: " + $_.Exception.Message) 'Red'
                return 1
            }
        }

        if ($ForceStop) { return (Stop-RtbVerifiedServer -BoundIdentity $bound) }
        Write-RtbInfo "Graceful stop timed out; refusing to force-kill an unverified process. Inspect the launcher and server before taking further action." 'Red'
        return 1
    }

    # No rtb launcher owns it (for example a legacy `npm run live` instance).
    if (-not (Test-IsRtbServerCommandLine -CommandLine $listener.CommandLine)) {
        Write-RtbInfo ("Port " + $port + " is held by PID " + $listener.Pid + ", which does not look like the RTB Flow Terminal server; refusing to stop it.") 'Red'
        Write-RtbInfo ("  Process: " + $listener.Name) 'Red'
        Write-RtbInfo ("  Command line: " + $listener.CommandLine) 'Red'
        return 1
    }
    Write-RtbInfo ("Unmanaged server on port " + $port + " (PID " + $listener.Pid + "); stop it manually in its own console.") 'Yellow'
    Write-RtbInfo ("  Command line: " + $listener.CommandLine) 'Yellow'
    return 1
}

function Restart-RtbServer {
    param([switch]$StartVisible)
    $stopCode = Stop-RtbServer
    if ($stopCode -ne 0) {
        Write-RtbInfo "Restart aborted because stop failed." 'Red'
        return $stopCode
    }
    return (Start-RtbServer -StartVisible:$StartVisible)
}

function Disable-RtbRunCtrlC {
    # The server handles Ctrl+C itself (SIGINT -> graceful SQLite close). The
    # PowerShell wrapper around `rtb run` must stay alive while the server shuts
    # down, so it ignores Ctrl+C; the host-server.ps1 wrapper re-enables Ctrl+C
    # for the Node child explicitly before spawning it.
    try {
        if (-not ('RtbRunConsole' -as [type])) {
            Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class RtbRunConsole {
  [DllImport("kernel32.dll", SetLastError = true)] public static extern bool SetConsoleCtrlHandler(IntPtr HandlerRoutine, bool Add);
}
'@
        }
        [void][RtbRunConsole]::SetConsoleCtrlHandler([IntPtr]::Zero, $true)
    } catch { }
}

function Test-RtbOwnConsole {
    try {
        if (-not ('RtbConsoleOwnership' -as [type])) {
            Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class RtbConsoleOwnership {
  [DllImport("kernel32.dll", SetLastError = true)] public static extern uint GetConsoleProcessList(uint[] processes, uint count);
  [DllImport("kernel32.dll", SetLastError = true)] public static extern bool AllocConsole();
}
'@
        }
        $ids = New-Object 'uint32[]' 2
        $count = [RtbConsoleOwnership]::GetConsoleProcessList($ids, $ids.Length)
        if ($count -eq 0 -and [RtbConsoleOwnership]::AllocConsole()) {
            $count = [RtbConsoleOwnership]::GetConsoleProcessList($ids, $ids.Length)
        }
        return ($count -eq 1 -and $ids[0] -eq $PID)
    } catch { return $false }
}

function Run-RtbForeground {
    if (-not $Managed) {
        Write-RtbInfo "rtb run is reserved for the startup task; use 'rtb start' (hidden) or 'rtb start -Visible'" 'Red'
        return 2
    }
    $script:LogManagedPreflight = $true
    if (-not (Test-RtbOwnConsole)) {
        Write-RtbInfo 'rtb run requires its own console; use rtb start.' 'Red'
        return 2
    }
    if ($env:RTB_ECHO -eq '1') { Write-Host 'Do not close this window with X; use .\rtb stop or Ctrl+C.' }
    $config = Get-RtbConfigOrExit
    Apply-RtbConfigToProcess -Config $config
    $port = Get-RtbEffectivePort -Config $config
    if (-not (Assert-PortFreeAndNoInstance -Port $port)) {
        if ($script:RtbDuplicate) { return 0 }
        return 1
    }
 
    $nodeExecutable = $NodePath
    if ([string]::IsNullOrWhiteSpace($nodeExecutable)) {
        $nodeCmd = Get-Command node -ErrorAction SilentlyContinue
        if ($null -ne $nodeCmd) { $nodeExecutable = $nodeCmd.Source }
    }
    if ([string]::IsNullOrWhiteSpace($nodeExecutable) -or -not (Test-Path -LiteralPath $nodeExecutable -PathType Leaf)) {
        Write-RtbInfo ("Node.js executable not found: " + $nodeExecutable) 'Red'
        return 1
    }
    $builtEntry = Join-Path $script:RtbRepoRoot 'build/tools/scripts/start-live.mjs'
    if (-not (Test-Path -LiteralPath $builtEntry -PathType Leaf)) {
        Write-RtbInfo ("Build output missing: " + $builtEntry + ". Run 'npm run build' first.") 'Red'
        return 1
    }

    $logPath = Initialize-RtbLogs
    $env:RTB_LOG_FILE = $logPath
    $env:RTB_STATE_DIR = $script:StateDir
    $env:RTB_STOP_FILE = $script:StopRequestFile
    $env:RTB_REPO_ROOT = $script:RtbRepoRoot
    Disable-RtbRunCtrlC

    $exitCode = 1
    Push-Location $script:RtbRepoRoot
    try {
        & $nodeExecutable $script:LauncherScript | ForEach-Object { Write-Host $_ }
        if ($null -ne $LASTEXITCODE) { $exitCode = [int]$LASTEXITCODE } else { $exitCode = 0 }
    } catch {
        Write-RtbInfo ("Failed to run launcher: " + $_.Exception.Message) 'Red'
        $exitCode = 1
    } finally {
        Pop-Location
    }
    # The launcher has already printed the lock owner's data directory to stderr.
    # A duplicate task must not be restarted indefinitely by Task Scheduler.
    if ($exitCode -eq 75) {
        Write-RtbInfo 'Launcher refused a duplicate instance (lock exit 75).' 'Yellow'
        return 0
    }
    return $exitCode
}

function Get-RtbLogToday {
    if (-not [string]::IsNullOrWhiteSpace($env:RTB_LOG_DATE_FILE)) {
        return [datetime]::ParseExact([System.IO.File]::ReadAllText($env:RTB_LOG_DATE_FILE).Trim(), 'yyyy-MM-dd', [Globalization.CultureInfo]::InvariantCulture)
    }
    return Get-Date
}

function Show-RtbLogs {
    param([switch]$DoFollow, [int]$TailLines = 100)
 
    if ($DoFollow) {
        $reader = $null
        $opened = ''
        try {
            while ($true) {
                $current = Join-Path $script:LogDir (Get-RtbLogFileName -Date (Get-RtbLogToday))
                if ($current -ne $opened) {
                    if ($null -ne $reader) { $reader.Dispose(); $reader = $null }
                    $opened = $current
                }
                if ($null -eq $reader -and (Test-Path -LiteralPath $current -PathType Leaf)) {
                    $stream = [System.IO.File]::Open($current, [System.IO.FileMode]::Open, [System.IO.FileAccess]::Read, ([System.IO.FileShare]::ReadWrite -bor [System.IO.FileShare]::Delete))
                    $reader = New-Object System.IO.StreamReader($stream)
                    $tail = New-Object 'System.Collections.Generic.Queue[string]'
                    while ($null -ne ($line = $reader.ReadLine())) {
                        $tail.Enqueue($line)
                        if ($tail.Count -gt $TailLines) { [void]$tail.Dequeue() }
                    }
                    Write-Host ("Log: " + $current)
                    foreach ($line in $tail) { Write-Host $line }
                }
                if ($null -ne $reader) {
                    while ($null -ne ($line = $reader.ReadLine())) { Write-Host $line }
                }
                Start-Sleep -Milliseconds 500
            }
        } finally { if ($null -ne $reader) { $reader.Dispose() } }
    }
    $logPath = Join-Path $script:LogDir (Get-RtbLogFileName -Date (Get-Date))
    if (-not (Test-Path -LiteralPath $script:LogDir -PathType Container)) {
        Write-RtbInfo ("No log directory yet: " + $script:LogDir) 'Yellow'
        return 0
    }
    if (-not (Test-Path -LiteralPath $logPath -PathType Leaf)) {
        $latest = $null
        try {
            $latest = Get-ChildItem -LiteralPath $script:LogDir -File -Filter 'rtb-live-*.log' -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending | Select-Object -First 1
        } catch { }
        if ($null -ne $latest) {
            $logPath = $latest.FullName
        } elseif ($DoFollow) {
            Write-Host ("Waiting for log file " + $logPath + " ...")
            while (-not (Test-Path -LiteralPath $logPath -PathType Leaf)) { Start-Sleep -Milliseconds 500 }
        } else {
            Write-RtbInfo ("No log file yet in " + $script:LogDir) 'Yellow'
            return 0
        }
    }

    Write-Host ("Log: " + $logPath)
    Get-Content -LiteralPath $logPath -Tail $TailLines | ForEach-Object { Write-Host $_ }
    return 0
}

function New-RtbTaskDefinition {
    $currentUser = [Security.Principal.WindowsIdentity]::GetCurrent().Name
    $node = Get-Command node -ErrorAction Stop
    $nodePath = [System.IO.Path]::GetFullPath($node.Source)
    if (-not (Test-Path -LiteralPath $nodePath -PathType Leaf)) { throw "Node.js executable not found: $nodePath" }
    $actionArgs = '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + $script:RtbScript + '" run -Managed -NodePath "' + $nodePath + '"'
    $action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument $actionArgs -WorkingDirectory $script:RtbRepoRoot
    $trigger = New-ScheduledTaskTrigger -AtStartup
    $trigger.Delay = 'PT30S'
    $principal = New-ScheduledTaskPrincipal -UserId $currentUser -LogonType S4U -RunLevel Highest
    $settings = New-ScheduledTaskSettingsSet -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable
    $settings.Priority = 4
    $description = 'RTB Flow Terminal local server (started by rtb run; manage with rtb start/stop/status)'
    $task = New-ScheduledTask -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Description $description
    return [pscustomobject]@{
        TaskName = $script:TaskName
        Description = $description
        Execute = $action.Execute
        Arguments = $action.Arguments
        WorkingDirectory = $action.WorkingDirectory
        TriggerDelay = $trigger.Delay
        UserId = $principal.UserId
        LogonType = $principal.LogonType
        RunLevel = $principal.RunLevel
        Priority = $settings.Priority
        RestartCount = $settings.RestartCount
        RestartInterval = $settings.RestartInterval
        ExecutionTimeLimit = $settings.ExecutionTimeLimit
        MultipleInstances = $settings.MultipleInstances
        AllowStartIfOnBatteries = (-not [bool]$settings.DisallowStartIfOnBatteries)
        DontStopIfGoingOnBatteries = (-not [bool]$settings.StopIfGoingOnBatteries)
        DisallowStartIfOnBatteries = $settings.DisallowStartIfOnBatteries
        StopIfGoingOnBatteries = $settings.StopIfGoingOnBatteries
        StartWhenAvailable = $settings.StartWhenAvailable
        Task = $task
    }
}

function Show-RtbTaskDefinition {
    param($Definition, [switch]$DryRun)

    Write-Host ("Task name: " + $Definition.TaskName)
    Write-Host ("Description: " + $Definition.Description)
    Write-Host "Action:"
    Write-Host ("  Execute: " + $Definition.Execute)
    Write-Host ("  Arguments: " + $Definition.Arguments)
    Write-Host ("  WorkingDirectory: " + $Definition.WorkingDirectory)
    Write-Host "Trigger:"
    Write-Host ("  AtStartup (Delay: " + $Definition.TriggerDelay + ")")
    Write-Host "Principal:"
    Write-Host ("  UserId: " + $Definition.UserId)
    Write-Host ("  LogonType: " + $Definition.LogonType + " (run whether user is logged on or not, no password stored)")
    Write-Host ("  RunLevel: " + $Definition.RunLevel)
    Write-Host "Settings:"
    Write-Host ("  Priority: " + $Definition.Priority)
    Write-Host ("  RestartCount: " + $Definition.RestartCount)
    Write-Host ("  RestartInterval: " + $Definition.RestartInterval)
    Write-Host ("  ExecutionTimeLimit: " + $Definition.ExecutionTimeLimit + " (unlimited)")
    Write-Host ("  MultipleInstances: " + $Definition.MultipleInstances)
    Write-Host ("  AllowStartIfOnBatteries: " + $Definition.AllowStartIfOnBatteries + " (DisallowStartIfOnBatteries=" + $Definition.DisallowStartIfOnBatteries + ")")
    Write-Host ("  DontStopIfGoingOnBatteries: " + $Definition.DontStopIfGoingOnBatteries + " (StopIfGoingOnBatteries=" + $Definition.StopIfGoingOnBatteries + ")")
    Write-Host ("  StartWhenAvailable: " + $Definition.StartWhenAvailable)
    if ($DryRun) {
        Write-RtbInfo "-WhatIf: task was NOT registered." 'Yellow'
    }
}

function Install-RtbTask {
    param([switch]$DryRun)

    try { $definition = New-RtbTaskDefinition } catch {
        Write-RtbInfo ("Cannot prepare startup task: " + $_.Exception.Message) 'Red'
        return 1
    }
    if ($DryRun) {
        Show-RtbTaskDefinition -Definition $definition -DryRun
        return 0
    }
    if (-not (Test-RtbElevated)) {
        Write-RtbInfo "rtb install requires an elevated (Administrator) PowerShell." 'Red'
        Write-Host "Open PowerShell as Administrator (right-click > Run as administrator), then run: rtb install"
        return 1
    }
    try {
        $existing = Get-ScheduledTaskSafe
        Register-ScheduledTask -TaskName $definition.TaskName -InputObject $definition.Task -Force -ErrorAction Stop | Out-Null
        if ($null -ne $existing) {
            Write-RtbInfo ("Updated startup task '" + $definition.TaskName + "'.") 'Green'
        } else {
            Write-RtbInfo ("Installed startup task '" + $definition.TaskName + "'.") 'Green'
        }
        Show-RtbTaskDefinition -Definition $definition
        Write-Host "The task starts at boot (30 s delay) and runs as $($definition.UserId) whether logged on or not."
        return 0
    } catch {
        Write-RtbInfo ("Could not register startup task: " + $_.Exception.Message) 'Red'
        return 1
    }
}

function Uninstall-RtbTask {
    param([switch]$DryRun)

    $existing = Get-ScheduledTaskSafe
    if ($DryRun) {
        if ($null -eq $existing) {
            Write-Host ("Startup task '" + $script:TaskName + "' is not installed.")
        } else {
            Write-Host ("Would remove startup task '" + $script:TaskName + "' (current state: " + [string]$existing.State + ").")
        }
        Write-RtbInfo "-WhatIf: task was NOT removed." 'Yellow'
        return 0
    }
    if (-not (Test-RtbElevated)) {
        Write-RtbInfo "rtb uninstall requires an elevated (Administrator) PowerShell." 'Red'
        Write-Host "Open PowerShell as Administrator (right-click > Run as administrator), then run: rtb uninstall"
        return 1
    }
    if ($null -eq $existing) {
        Write-RtbInfo ("Startup task '" + $script:TaskName + "' is not installed.") 'Yellow'
        return 0
    }
    try {
        Unregister-ScheduledTask -TaskName $script:TaskName -Confirm:$false -ErrorAction Stop
        Write-RtbInfo ("Removed startup task '" + $script:TaskName + "'.") 'Green'
        return 0
    } catch {
        Write-RtbInfo ("Could not remove startup task: " + $_.Exception.Message) 'Red'
        return 1
    }
}

function Install-RtbUpstreamTask {
    param([switch]$DryRun)
    try {
        $user = [Security.Principal.WindowsIdentity]::GetCurrent().Name
        $args = '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + $script:RtbScript + '" upstream'
        $action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument $args -WorkingDirectory $script:RtbRepoRoot
        $trigger = New-ScheduledTaskTrigger -Weekly -DaysOfWeek Saturday -At '09:00'
        $principal = New-ScheduledTaskPrincipal -UserId $user -LogonType S4U -RunLevel Limited
        $settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit (New-TimeSpan -Minutes 15) -MultipleInstances IgnoreNew -StartWhenAvailable
        $settings.Priority = 4
        $task = New-ScheduledTask -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Description 'Weekly upstream report only; never merges.'
        Write-Host "Task name: RTB Upstream Check"
        Write-Host "Action: powershell.exe $args"
        Write-Host "WorkingDirectory: $script:RtbRepoRoot"
        Write-Host "Trigger: Saturday 09:00 server time"
        Write-Host "Principal: $user, S4U, Limited"
        Write-Host 'Settings: priority 4, execution limit 15 minutes, no restart, IgnoreNew, StartWhenAvailable'
        if ($DryRun) { Write-Host '-WhatIf: task was NOT registered.'; return 0 }
        if (-not (Test-RtbElevated)) { Write-RtbInfo 'rtb install-upstream-check requires an elevated (Administrator) PowerShell.' 'Red'; return 1 }
        Register-ScheduledTask -TaskName 'RTB Upstream Check' -InputObject $task -Force -ErrorAction Stop | Out-Null
        Write-Host 'Installed RTB Upstream Check.'; return 0
    } catch { Write-RtbInfo ("Cannot install upstream check: " + $_.Exception.Message) 'Red'; return 1 }
}

function Uninstall-RtbUpstreamTask {
    param([switch]$DryRun)
    if ($DryRun) { Write-Host 'Would remove RTB Upstream Check; -WhatIf: task was NOT removed.'; return 0 }
    if (-not (Test-RtbElevated)) { Write-RtbInfo 'rtb uninstall-upstream-check requires an elevated (Administrator) PowerShell.' 'Red'; return 1 }
    try {
        $task = Get-ScheduledTask -TaskName 'RTB Upstream Check' -ErrorAction SilentlyContinue
        if ($null -ne $task) { Unregister-ScheduledTask -TaskName 'RTB Upstream Check' -Confirm:$false -ErrorAction Stop }
        Write-Host 'RTB Upstream Check is not installed.'; return 0
    } catch { Write-RtbInfo ("Cannot remove upstream check: " + $_.Exception.Message) 'Red'; return 1 }
}

function Invoke-RtbCsv {
    param([string]$Action, [string]$Dataset)
    try {
        $entry = Join-Path $script:RtbRepoRoot 'build/tools/scripts/rtb/export.mjs'
        if (-not (Test-Path -LiteralPath $entry -PathType Leaf)) { throw 'CSV command not built. Run npm run build:tools.' }
        $node = (Get-Command node -ErrorAction Stop).Source
        if ($Action -eq 'list') {
            if ($Prune -and $Remove) { throw 'Use -Prune or -Remove, not both.' }
            if ($Prune) { & $node $entry prune $script:RtbRepoRoot $Prune | Out-Host }
            elseif ($Remove) { & $node $entry remove $script:RtbRepoRoot $Remove | Out-Host }
            else { & $node $entry list $script:RtbRepoRoot | Out-Host }
        } else {
            if (-not $Dataset -or -not $From -or -not $To) { throw 'Supply a dataset, -From and -To.' }
            $port = Resolve-RtbPort -Config (Get-RtbConfigOrExit) -ProcessPort $env:PORT
            $params = @('export', $Dataset, "--port=$port", "--from=$From", "--to=$To")
            if ($Instrument) { $params += "--instrument=$($Instrument -join ',')" }
            if ($Gzip) { $params += '--gzip' }
            if ($PriceFrom) { $params += "--price-from=$PriceFrom" }
            if ($PriceTo) { $params += "--price-to=$PriceTo" }
            if ($PriceStep) { $params += "--price-step=$PriceStep" }
            & $node $entry @params | Out-Host
        }
        return $LASTEXITCODE
    } catch { Write-RtbInfo $_.Exception.Message 'Red'; return 1 }
}

$cmd = if ([string]::IsNullOrWhiteSpace($Command)) { 'help' } else { $Command.Trim().ToLowerInvariant() }
if ($NoArchive -and $cmd -ne 'backup') {
    Write-RtbInfo ("-NoArchive is only valid for 'rtb backup' (got '" + $cmd + "').") 'Red'
    exit 1
}
$archiveDryRun = $DryRun
if ($Check) {
    if ($cmd -ne 'archive') { Write-RtbInfo "-Check is only valid for 'rtb archive'." 'Red'; exit 1 }
    $checkConflicts = @('ImportFlowData', 'ImportCryptoHft', 'ImportAggTrades', 'DryRun', 'From', 'To') |
        Where-Object { $PSBoundParameters.ContainsKey($_) }
    if (@($checkConflicts).Count -gt 0) {
        Write-RtbInfo ("'rtb archive -Check' combines with no import option, -DryRun, -From or -To (supplied: " + (($checkConflicts | ForEach-Object { '-' + $_ }) -join ', ') + ').') 'Red'
        exit 1
    }
}
if ($WhatIf -and $cmd -eq 'archive') {
    if ($Check) { } else {
    if (-not $ImportAggTrades -or $ImportFlowData -or $ImportCryptoHft) {
        Write-RtbInfo "-WhatIf is only supported with 'rtb archive -ImportAggTrades' (other archive modes have no dry run). Nothing was started." 'Red'
        exit 1
    }
    $archiveDryRun = $true
    }
}
if ($DryRun -and -not $ImportAggTrades) {
    Write-RtbInfo "-DryRun is only valid with -ImportAggTrades." 'Red'
    exit 1
}
switch ($cmd) {
    'export' { exit (Invoke-RtbCsv -Action export -Dataset $PSBoundParameters['Dataset']) }
    'exports' { exit (Invoke-RtbCsv -Action list) }
    'backup' { exit (Invoke-RtbBackup -NoArchive:$NoArchive) }
    'archive' { exit (Invoke-RtbHeatmapArchive -Flow:$ImportFlowData -CryptoHft:$ImportCryptoHft -AggTrades:$ImportAggTrades -DryRun:$archiveDryRun -Check:$Check -RangeFrom $From -RangeTo $To) }
    'backups' { exit (Show-RtbBackups) }
    'restore' { exit (Restore-RtbBackup -Name $BackupName -Confirmed:$Yes -WithoutServer:$NoServer) }
    'install-backup' { exit (Install-RtbBackupTask -DryRun:$WhatIf) }
    'uninstall-backup' { exit (Uninstall-RtbBackupTask -DryRun:$WhatIf) }
    'upstream' {
        $repo = $script:RtbRepoRoot
        if (-not [string]::IsNullOrWhiteSpace($env:RTB_UPSTREAM_TEST_ROOT)) { $repo = [IO.Path]::GetFullPath($env:RTB_UPSTREAM_TEST_ROOT) }
        try {
            $report = Invoke-RtbUpstreamReport -Repo $repo -ReportDir (Join-Path $repo 'data/rtb/upstream')
            Write-Host ("Upstream: $($report.Count) new commits, conflicts $(if ($report.Conflicts) { 'yes' } else { 'no' }); report: $($report.Path)")
            exit 0
        } catch { Write-RtbInfo ("Upstream check failed: " + $_.Exception.Message) 'Red'; exit 1 }
    }
    'install-upstream-check' { exit (Install-RtbUpstreamTask -DryRun:$WhatIf) }
    'uninstall-upstream-check' { exit (Uninstall-RtbUpstreamTask -DryRun:$WhatIf) }
    'help' { Show-RtbHelp; exit 0 }
    '-h' { Show-RtbHelp; exit 0 }
    '--help' { Show-RtbHelp; exit 0 }
    'status' { Show-RtbStatus -DoFetch:$Fetch }
    'start' { exit (Start-RtbServer -StartVisible:$Visible) }
    'stop' { exit (Stop-RtbServer -ForceStop:$Force) }
    'restart' { exit (Restart-RtbServer -StartVisible:$Visible) }
    'logs' { exit (Show-RtbLogs -DoFollow:$Follow -TailLines $Lines) }
    'run' { exit (Run-RtbForeground) }
    'install' { exit (Install-RtbTask -DryRun:$WhatIf) }
    'uninstall' { exit (Uninstall-RtbTask -DryRun:$WhatIf) }
    default {
        Write-RtbInfo ("Unknown command: " + $Command) 'Red'
        Write-Host ''
        Show-RtbHelp
        exit 1
    }
}
}
