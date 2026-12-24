# Daily backup operations; the recorder is never stopped by a backup.
function Get-RtbBackupRoot {
    if (-not [string]::IsNullOrWhiteSpace($env:RTB_BACKUP_DIR)) { return [IO.Path]::GetFullPath($env:RTB_BACKUP_DIR) }
    return (Join-Path $script:RtbRepoRoot 'data/backups')
}
function Get-RtbBackupDataDir {
    if (-not [string]::IsNullOrWhiteSpace($env:RTB_DATA_DIR)) { return [IO.Path]::GetFullPath($env:RTB_DATA_DIR) }
    $config = Get-RtbConfigOrExit
    $history = if ($config.Contains('HISTORY_DB')) { [string]$config['HISTORY_DB'] } else { [string]$env:HISTORY_DB }
    if ([string]::IsNullOrWhiteSpace($history) -or $history.Trim() -eq ':memory:') { return (Join-Path $script:RtbRepoRoot 'data/runtime') }
    $history = $history.Trim()
    if (-not [IO.Path]::IsPathRooted($history)) { $history = Join-Path $script:RtbRepoRoot $history }
    return [IO.Path]::GetDirectoryName([IO.Path]::GetFullPath($history))
}
function Get-RtbBackups {
    $daily = Join-Path (Get-RtbBackupRoot) 'daily'
    if (-not (Test-Path -LiteralPath $daily -PathType Container)) { return }
    $node = Get-Command node -ErrorAction Stop
    $json = & $node.Source --no-warnings (Join-Path $PSScriptRoot 'snapshot-verify.mjs') list $daily
    if ($LASTEXITCODE -ne 0) { throw 'backup list verification failed' }
    return ($json | ConvertFrom-Json)
}
function Show-RtbBackups {
    $list = @(Get-RtbBackups)
    if ($list.Count -eq 0) { Write-Host 'Backups: none'; return 0 }
    foreach ($item in $list) {
        if ($item.Valid) { Write-Host ($item.Name + ' (' + (Format-RtbBytes -Bytes $item.Bytes) + ', verified)') }
        else { Write-Host ($item.Name + ' (invalid)') }
    }
    return 0
}
function Show-RtbBackupStatus {
    $latest = @(Get-RtbBackups) | Where-Object { $_.Valid } | Select-Object -First 1
    if ($null -eq $latest) { Write-Host 'Last backup: none'; return }
    $line = 'Last backup: ' + $latest.Name + ' (' + (Format-RtbBytes -Bytes $latest.Bytes) + ', verified)'
    Write-Host $line
    try {
        $date = [datetime]::ParseExact($latest.Name, 'yyyy-MM-dd_HHmm', [Globalization.CultureInfo]::InvariantCulture)
        if (((Get-Date) - $date).TotalHours -gt 36) { Write-RtbInfo 'Warning: last backup is older than 36 hours.' 'Yellow' }
    } catch { Write-RtbInfo 'Warning: last backup date is invalid.' 'Yellow' }
}
function Show-RtbBackupWhatIf {
    param([switch]$NoArchive)
    $dataDir = Get-RtbBackupDataDir
    if (-not (Test-Path -LiteralPath $dataDir -PathType Container)) {
        Write-RtbInfo ("WhatIf: backup would fail: data directory not found: " + $dataDir) 'Red'
        return 1
    }
    $databases = @(Get-ChildItem -LiteralPath $dataDir -File -ErrorAction SilentlyContinue |
        Where-Object { $_.Name -match '\.sqlite$' } | Sort-Object -Property Name)
    if ($databases.Count -eq 0) {
        Write-RtbInfo ("WhatIf: backup would fail: no SQLite database in data directory " + $dataDir) 'Red'
        return 1
    }
    foreach ($database in $databases) {
        Write-RtbInfo ("Source database: " + $database.FullName + " (" + $database.Length + " bytes)")
    }
    $name = (Get-Date).ToString('yyyy-MM-dd_HHmm', [Globalization.CultureInfo]::InvariantCulture)
    $daily = Join-Path (Get-RtbBackupRoot) 'daily'
    $destination = Join-Path $daily $name
    if (Test-Path -LiteralPath $destination) {
        Write-RtbInfo ("WhatIf: backup would fail: backup already exists: " + $name) 'Red'
        return 1
    }
    Write-RtbInfo ("Destination directory: " + $destination)
    Write-RtbInfo 'Retention: keeps the newest 3 verified daily backups (backup.mjs decides which older ones to remove during a real run).'
    if ($NoArchive) {
        Write-RtbInfo 'Archive: skipped (-NoArchive); the archive and order-flow check would not run.'
    } else {
        Write-RtbInfo 'Archive: would run after a verified backup (when it has a depth store), then the order-flow check would run.'
    }
    Write-RtbInfo '-WhatIf: nothing was created, changed or deleted.'
    return 0
}
function Invoke-RtbBackup {
    param([switch]$NoArchive, [switch]$WhatIf)
    $config = Get-RtbConfigOrExit
    Apply-RtbConfigToProcess -Config $config
    $node = $NodePath
    if ([string]::IsNullOrWhiteSpace($node)) { $cmd = Get-Command node -ErrorAction SilentlyContinue; if ($null -ne $cmd) { $node = $cmd.Source } }
    if ([string]::IsNullOrWhiteSpace($node) -or -not (Test-Path -LiteralPath $node -PathType Leaf)) { Write-RtbInfo 'Node.js executable not found.' 'Red'; return 1 }
    if ($WhatIf) { return (Show-RtbBackupWhatIf -NoArchive:$NoArchive) }
    $output = @(& $node (Join-Path $PSScriptRoot 'backup.mjs'))
    $backupCode = [int]$LASTEXITCODE
    foreach ($line in $output) { Write-Host $line }
    if ($backupCode -ne 0) { return $backupCode }
    if ($NoArchive) {
        Write-RtbInfo 'Archive: skipped (-NoArchive)' -Log
        return 0
    }
    $verified = @($output | Where-Object { $_ -match '^verified \d{4}-\d{2}-\d{2}_\d{4}:' })
    try {
        if ($verified.Count -ne 1) { throw 'Could not identify the just-verified backup.' }
        $name = [regex]::Match([string]$verified[0], '^verified (\d{4}-\d{2}-\d{2}_\d{4}):').Groups[1].Value
        $depth = Join-Path (Join-Path (Join-Path (Get-RtbBackupRoot) 'daily') $name) 'depth-v2.sqlite'
        if (-not (Test-Path -LiteralPath $depth -PathType Leaf)) {
            Write-RtbInfo 'Archive: skipped (no depth store in verified backup).' 'Yellow' -Log
        } else {
            $code = Invoke-RtbHeatmapArchive -BackupName $name -ArchiveNode $node -Configured
            if ($code -eq 0) { Write-RtbInfo 'Archive: completed.' -Log }
            else { Write-RtbInfo "Archive: failed (exit $code); verified backup kept." 'Yellow' -Log }
        }
    } catch { Write-RtbInfo ("Archive: failed; verified backup kept. " + $_.Exception.Message) 'Yellow' -Log }
    try { Invoke-RtbOrderflowCheck -Node $node }
    catch { Write-RtbInfo ('Order-flow check: not run (' + $_.Exception.Message + ').') 'Yellow' -Log }
    return 0
}
$script:RtbOrderflowCheckTimeoutMs = 300000
function Invoke-RtbOrderflowCheck {
    param([string]$Node)
    try {
        $effectiveNode = $Node
        if ([string]::IsNullOrWhiteSpace($effectiveNode)) {
            $cmd = Get-Command node -ErrorAction SilentlyContinue
            if ($null -ne $cmd) { $effectiveNode = $cmd.Source }
        }
        $result = Invoke-RtbOrderflowCheckProcess -Node $effectiveNode -TimeoutMs $script:RtbOrderflowCheckTimeoutMs
        $lines = @($result.Output | Where-Object { -not [string]::IsNullOrWhiteSpace([string]$_) })
        foreach ($line in $lines) { Write-RtbInfo ([string]$line) -Log }
        if ($result.Missing) { Write-RtbInfo ('Order-flow check: not run (' + $result.Reason + ').') 'Yellow' -Log; return }
        if ($result.TimedOut) { Write-RtbInfo 'Order-flow check: timed out after 5 minutes.' 'Yellow' -Log; return }
        if ([int]$result.ExitCode -ne 0 -and -not ($lines | Where-Object { $_ -match 'Order-flow check:' })) {
            Write-RtbInfo ('Order-flow check: failed (exit ' + [int]$result.ExitCode + ').') 'Yellow' -Log
        }
    } catch {
        Write-RtbInfo ('Order-flow check: not run (' + $_.Exception.Message + ').') 'Yellow' -Log
    }
}
function Invoke-RtbOrderflowCheckProcess {
    param([string]$Node, [int]$TimeoutMs)
    $entry = Join-Path $script:RtbRepoRoot 'build/tools/scripts/rtb/archive/cli.mjs'
    if ([string]::IsNullOrWhiteSpace($Node) -or -not (Test-Path -LiteralPath $Node -PathType Leaf)) {
        return [pscustomobject]@{ Missing = $true; Reason = 'Node.js executable not found'; TimedOut = $false; ExitCode = 1; Output = @() }
    }
    if (-not (Test-Path -LiteralPath $entry -PathType Leaf)) {
        return [pscustomobject]@{ Missing = $true; Reason = 'archive CLI not built'; TimedOut = $false; ExitCode = 1; Output = @() }
    }
    $proc = $null
    try {
        $psi = New-Object System.Diagnostics.ProcessStartInfo
        $psi.FileName = $Node
        $psi.Arguments = '"' + $entry.Replace('"', '\"') + '" archive "' + $script:RtbRepoRoot.Replace('"', '\"') + '" --check-orderflow'
        $psi.WorkingDirectory = $script:RtbRepoRoot
        $psi.UseShellExecute = $false; $psi.CreateNoWindow = $true; $psi.RedirectStandardOutput = $true; $psi.RedirectStandardError = $true
        $proc = New-Object System.Diagnostics.Process; $proc.StartInfo = $psi; [void]$proc.Start()
        try { $proc.PriorityClass = [System.Diagnostics.ProcessPriorityClass]::BelowNormal } catch { }
        $outTask = $proc.StandardOutput.ReadToEndAsync(); $errTask = $proc.StandardError.ReadToEndAsync()
        $exited = $proc.WaitForExit($TimeoutMs)
        if (-not $exited) {
            try {
                $killInfo = New-Object System.Diagnostics.ProcessStartInfo
                $killInfo.FileName = 'taskkill.exe'; $killInfo.Arguments = '/PID ' + $proc.Id + ' /T /F'
                $killInfo.UseShellExecute = $false; $killInfo.CreateNoWindow = $true
                $killer = [System.Diagnostics.Process]::Start($killInfo)
                if ($null -ne $killer) { [void]$killer.WaitForExit(3000); $killer.Dispose() }
            } catch { }
            try { if (-not $proc.HasExited) { $proc.Kill() } } catch { }
            try { [void]$proc.WaitForExit(500) } catch { }
        }
        $stdout = if ($outTask.Wait(500)) { $outTask.Result } else { '' }; $stderr = if ($errTask.Wait(500)) { $errTask.Result } else { '' }
        $code = if ($exited) { $proc.ExitCode } else { 1 }; $lines = @()
        foreach ($text in @($stdout, $stderr)) {
            if (-not [string]::IsNullOrEmpty($text)) {
                foreach ($line in ($text -split "`r?`n")) { if (-not [string]::IsNullOrWhiteSpace($line)) { $lines += $line.TrimEnd() } }
            }
        }
        return [pscustomobject]@{ Missing = $false; Reason = ''; TimedOut = (-not $exited); ExitCode = $code; Output = $lines }
    } catch {
        return [pscustomobject]@{ Missing = $true; Reason = $_.Exception.Message; TimedOut = $false; ExitCode = 1; Output = @() }
    } finally {
        if ($null -ne $proc) { try { $proc.Dispose() } catch { } }
    }
}
function Invoke-RtbHeatmapArchive {
    param([string]$BackupName, [string]$ArchiveNode, [switch]$Configured, [switch]$Flow, [switch]$CryptoHft, [switch]$AggTrades, [switch]$Check, [switch]$DryRun, [string]$RangeFrom, [string]$RangeTo)
    if (-not $Configured) { Apply-RtbConfigToProcess -Config (Get-RtbConfigOrExit) }
    $entry = Join-Path $script:RtbRepoRoot 'build/tools/scripts/rtb/archive/cli.mjs'
    if (-not (Test-Path -LiteralPath $entry -PathType Leaf)) { Write-RtbInfo 'Heatmap archive command not built. Run npm run build:tools.' 'Red'; return 1 }
    if (-not $ArchiveNode) { $ArchiveNode = (Get-Command node -ErrorAction Stop).Source }
    $args = @('archive', $script:RtbRepoRoot)
    if ($BackupName) { $args += @('--backup', $BackupName) }
    if ($Flow) { $args += '--import-flow-data' }
    if ($CryptoHft) { $args += '--import-cryptohft' }
    if ($AggTrades) { $args += '--import-aggtrades' }
    if ($Check) { $args += '--check-orderflow' }
    if ($CryptoHft -or $AggTrades) {
        if ($RangeFrom) { $args += @('--from', $RangeFrom) }
        if ($RangeTo) { $args += @('--to', $RangeTo) }
    }
    if ($DryRun) { $args += '--dry-run' }
    & $ArchiveNode $entry @args | ForEach-Object { Write-Host $_ }
    return [int]$LASTEXITCODE
}
function Show-RtbHeatmapArchiveStatus {
    param($Config)
    $entry = Join-Path $script:RtbRepoRoot 'build/tools/scripts/rtb/archive/cli.mjs'
    if (-not (Test-Path -LiteralPath $entry -PathType Leaf)) { Write-Host 'Heatmap archive: unavailable (build tools first)'; return }
    $node = Get-Command node -ErrorAction SilentlyContinue
    if ($null -eq $node) { Write-Host 'Heatmap archive: unavailable (Node.js not found)'; return }
    if ($Config.Contains('RTB_ARCHIVE_DIR')) { $env:RTB_ARCHIVE_DIR = [string]$Config['RTB_ARCHIVE_DIR'] }
    if ($Config.Contains('RTB_ORDERFLOW_ARCHIVE_DIR')) { $env:RTB_ORDERFLOW_ARCHIVE_DIR = [string]$Config['RTB_ORDERFLOW_ARCHIVE_DIR'] }
    & $node.Source $entry status $script:RtbRepoRoot
    if ($LASTEXITCODE -ne 0) { Write-Host 'Heatmap archive: unavailable' }
}
function Test-RtbBackupFiles {
    param($Item)
    $node = Get-Command node -ErrorAction Stop
    & $node.Source --no-warnings (Join-Path $PSScriptRoot 'snapshot-verify.mjs') verify $Item.Path 2>$null | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'backup invalid or not verified' }
}
function Restore-RtbBackup {
    param([string]$Name, [switch]$Confirmed, [switch]$WithoutServer)
    try {
        $list = @(Get-RtbBackups | Where-Object { $_.Valid })
        $item = if ($Name -eq 'latest') { $list | Select-Object -First 1 } else { $list | Where-Object { $_.Name -ceq $Name } | Select-Object -First 1 }
        if ($null -eq $item) { throw 'backup missing or not verified' }
        Test-RtbBackupFiles $item
        $data = Get-RtbBackupDataDir
        $root = Get-RtbBackupRoot
        if ($WithoutServer) {
            $temp = [IO.Path]::GetFullPath([IO.Path]::GetTempPath()).TrimEnd('\') + '\'
            if (-not $data.StartsWith($temp, [StringComparison]::OrdinalIgnoreCase) -or -not $root.StartsWith($temp, [StringComparison]::OrdinalIgnoreCase)) { throw '-NoServer requires temporary data and backup directories' }
        }
        if (-not $Confirmed) {
            try { $answer = Read-Host ("Confirm restore by typing $($item.Name)") } catch { throw 'confirmation required' }
            if ($answer -cne $item.Name) { throw 'confirmation did not match' }
        }
        if (-not $WithoutServer) {
            if ((Stop-RtbServer) -ne 0) { throw 'managed graceful stop failed; restore aborted' }
        }
        $node = Get-Command node -ErrorAction Stop
        $oldData = $env:RTB_DATA_DIR
        $oldRoot = $env:RTB_BACKUP_DIR
        try {
            $env:RTB_DATA_DIR = $data
            $env:RTB_BACKUP_DIR = $root
            $previousPreference = $ErrorActionPreference
            $ErrorActionPreference = 'Continue'
            try {
                & $node.Source (Join-Path $PSScriptRoot 'restore.mjs') $item.Name 2>&1 | ForEach-Object { Write-Host $_ }
                $code = $LASTEXITCODE
            } finally { $ErrorActionPreference = $previousPreference }
        } finally {
            [Environment]::SetEnvironmentVariable('RTB_DATA_DIR', $oldData, 'Process')
            [Environment]::SetEnvironmentVariable('RTB_BACKUP_DIR', $oldRoot, 'Process')
        }
        if ($code -ne 0) { throw 'restore file phase failed; server not started' }
        if (-not $WithoutServer) {
            if ((Start-RtbServer) -ne 0) { throw 'restore copied data, but server start failed' }
            Show-RtbStatus
        }
        return 0
    } catch { Write-RtbInfo ('Restore failed: ' + $_.Exception.Message) 'Red'; return 1 }
}
function Install-RtbBackupTask {
    param([switch]$DryRun)
    try {
        $user = [Security.Principal.WindowsIdentity]::GetCurrent().Name
        $node = [IO.Path]::GetFullPath((Get-Command node -ErrorAction Stop).Source)
        $args = '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + $script:RtbScript + '" backup -NodePath "' + $node + '"'
        $action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument $args -WorkingDirectory $script:RtbRepoRoot
        $trigger = New-ScheduledTaskTrigger -Daily -At '03:30'
        $principal = New-ScheduledTaskPrincipal -UserId $user -LogonType S4U -RunLevel Highest
        $settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit (New-TimeSpan -Hours 1) -MultipleInstances IgnoreNew -StartWhenAvailable
        $settings.Priority = 4
        $task = New-ScheduledTask -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Description 'Daily verified online SQLite backup.'
        Write-Host "Task name: RTB Daily Backup`nAction: powershell.exe $args`nTrigger: daily 03:30 server time`nPrincipal: $user, S4U, Highest`nSettings: priority 4, execution limit 1 hour, no restart, IgnoreNew, StartWhenAvailable"
        if ($DryRun) { Write-Host '-WhatIf: task was NOT registered.'; return 0 }
        if (-not (Test-RtbElevated)) { throw 'requires an elevated (Administrator) PowerShell' }
        Register-ScheduledTask -TaskName 'RTB Daily Backup' -InputObject $task -Force -ErrorAction Stop | Out-Null
        Write-Host 'Installed RTB Daily Backup.'; return 0
    } catch { Write-RtbInfo ('Cannot install backup task: ' + $_.Exception.Message) 'Red'; return 1 }
}
function Uninstall-RtbBackupTask {
    param([switch]$DryRun)
    if ($DryRun) { Write-Host 'Would remove RTB Daily Backup; -WhatIf: task was NOT removed.'; return 0 }
    if (-not (Test-RtbElevated)) { Write-RtbInfo 'Requires an elevated (Administrator) PowerShell.' 'Red'; return 1 }
    try {
        $task = Get-ScheduledTask -TaskName 'RTB Daily Backup' -ErrorAction SilentlyContinue
        if ($null -ne $task) { Unregister-ScheduledTask -TaskName 'RTB Daily Backup' -Confirm:$false -ErrorAction Stop }
        Write-Host 'RTB Daily Backup removed or not installed.'; return 0
    } catch { Write-RtbInfo ('Cannot remove backup task: ' + $_.Exception.Message) 'Red'; return 1 }
}
