# Pure helpers shared by scripts/rtb/rtb.ps1 and scripts/rtb/selftest.ps1.
# Keep these functions free of side effects so the self-check can run without a server.

function ConvertFrom-RtbEnvText {
    param([string]$Text)

    $map = [ordered]@{}
    if ($null -eq $Text) { return $map }
    if ($Text.Length -gt 0 -and [int][char]$Text[0] -eq 0xFEFF) { $Text = $Text.Substring(1) }
    $lines = [regex]::Split($Text, "\r?\n")
    for ($i = 0; $i -lt $lines.Length; $i++) {
        $line = $lines[$i].Trim()
        if ($line.Length -eq 0 -or $line.StartsWith('#')) { continue }
        $eq = $line.IndexOf('=')
        if ($eq -lt 0) {
            throw "Invalid rtb.env line $($i + 1): missing '='"
        }
        $key = $line.Substring(0, $eq).Trim()
        if ($key -notmatch '^[A-Za-z_][A-Za-z0-9_]*$') {
            throw "Invalid rtb.env line $($i + 1): bad environment variable name '$key'"
        }
        $value = $line.Substring($eq + 1).Trim()
        if ($value.Length -ge 2) {
            $first = $value[0]
            $last = $value[$value.Length - 1]
            if (($first -eq '"' -and $last -eq '"') -or ($first -eq "'" -and $last -eq "'")) {
                $value = $value.Substring(1, $value.Length - 2)
            }
        }
        $map[$key] = $value
    }
    return $map
}

function Select-RtbEnv {
    [CmdletBinding()]
    param($Config)
    $allowed = @(
        'PORT', 'HLM_ALLOWED_HOSTS', 'HISTORY_DB', 'ENABLE_LIVE_FEEDS', 'HYPERTRACKER_MODE',
        'ENABLE_HYPERTRACKER', 'HYPERTRACKER_API_KEY', 'HYPERTRACKER_BASE_URL',
        'HYPERTRACKER_INITIAL_REFRESH_MS', 'HYPERTRACKER_LIQUIDATION_PATH', 'HYPERTRACKER_ORDERS_PATH',
        'HYPERTRACKER_STOP_LOSS_PATH', 'HYPERTRACKER_TAKE_PROFIT_PATH', 'HLM_DEFAULT_VENUES',
        'HL_DEFAULT_COIN', 'HL_BOOK_NSIG_FIGS', 'HL_BOOK_MANTISSA', 'CANDLE_INTERVAL', 'OI_POLL_MS',
        'OI_HISTORY_PERIOD', 'OI_HISTORY_LIMIT', 'LIVE_REQUEST_TIMEOUT_MS', 'FEED_WATCHDOG_MS',
        'REFRESH_INTERVAL_MS', 'BOOK_LEVEL_LIMIT', 'HEATMAP_HISTORY_PRICE_STEP', 'HEATMAP_HISTORY_INTERVAL_MS',
        'HLM_RETAINED_BUDGET_INTERVAL_MS', 'STATE_PUBLISH_MIN_MS', 'STATE_PERSIST_MIN_MS', 'HLM_MCP',
        'QUOTA_FILE', 'SLOW_LOG', 'SLOW_SLICE_MS', 'SLOW_LOG_MAX_MB', 'LS_TRACE', 'HLM_DOWNLOADS',
        'RTB_ARCHIVE_DIR', 'RTB_ORDERFLOW_ARCHIVE_DIR', 'RTB_ARCHIVE_MAX_DAYS', 'RTB_FLOW_DEPTH_DB', 'RTB_EXPORTS_MAX_GB',
        'RTB_CRYPTOHFT_L2_ROOT', 'RTB_FLOW_LIQUIDATIONS_DIR', 'RTB_CRYPTOHFT_PYTHON', 'RTB_FLOW_AGGTRADES_DIR' # RTB: aggTrades import source
    )
    $selected = [ordered]@{}
    foreach ($key in @($Config.Keys)) {
        if ($allowed -contains $key) { $selected[$key] = $Config[$key] }
        else { Write-Warning ("Ignoring unsupported rtb.env key: " + $key) }
    }
    return $selected
}

function Read-RtbEnvFile {
    param([string]$Path)

    if ([string]::IsNullOrWhiteSpace($Path) -or -not (Test-Path -LiteralPath $Path -PathType Leaf)) {
        return [ordered]@{}
    }
    $text = Get-Content -LiteralPath $Path -Raw -Encoding UTF8
    if ($null -eq $text) { return [ordered]@{} }
    return ConvertFrom-RtbEnvText -Text $text
}

function Resolve-RtbPort {
    param($Config, [string]$ProcessPort)

    $raw = $null
    if ($null -ne $Config) { $raw = $Config['PORT'] }
    if ([string]::IsNullOrWhiteSpace($raw)) { $raw = $ProcessPort }
    if ([string]::IsNullOrWhiteSpace($raw)) { $raw = '8787' }
    $text = ([string]$raw).Trim()
    $port = 0
    if (-not [int]::TryParse($text, [ref]$port) -or $port -lt 1 -or $port -gt 65535) {
        throw "Invalid PORT '$text' (expected an integer from 1 to 65535)"
    }
    return $port
}

function Get-RtbLogDate {
    param([string]$Name)

    if ([string]::IsNullOrWhiteSpace($Name)) { return $null }
    $match = [regex]::Match($Name, '^rtb-live-(\d{4}-\d{2}-\d{2})\.log$', [System.Text.RegularExpressions.RegexOptions]::IgnoreCase)
    if (-not $match.Success) { return $null }
    $date = [datetime]::MinValue
    $ok = [datetime]::TryParseExact($match.Groups[1].Value, 'yyyy-MM-dd', [System.Globalization.CultureInfo]::InvariantCulture, [System.Globalization.DateTimeStyles]::None, [ref]$date)
    if (-not $ok) { return $null }
    return $date
}

function Get-RtbExpiredLogs {
    param([string[]]$Names, [datetime]$Today, [int]$KeepDays = 14)

    if ($KeepDays -lt 1) { throw "KeepDays must be at least 1" }
    $cutoff = $Today.Date.AddDays(-($KeepDays - 1))
    foreach ($name in @($Names)) {
        $date = Get-RtbLogDate -Name $name
        if ($null -ne $date -and $date.Date -lt $cutoff) { $name }
    }
}

function Remove-RtbExpiredLogs {
    param([string]$Directory, [datetime]$Today, [int]$KeepDays = 14)
    if (-not (Test-Path -LiteralPath $Directory -PathType Container)) { return }
    $names = @(Get-ChildItem -LiteralPath $Directory -File -Filter 'rtb-live-*.log' -ErrorAction Stop | ForEach-Object { $_.Name })
    $failed = $false
    foreach ($name in @(Get-RtbExpiredLogs -Names $names -Today $Today -KeepDays $KeepDays)) {
        try { Remove-Item -LiteralPath (Join-Path $Directory $name) -Force -ErrorAction Stop } catch { $failed = $true }
    }
    if ($failed) { throw 'One or more expired logs could not be removed.' }
}

function Get-RtbLogFileName {
    param([datetime]$Date)
    return ('rtb-live-{0}.log' -f $Date.ToString('yyyy-MM-dd'))
}

function Format-RtbBytes {
    param([double]$Bytes)
    if ($Bytes -ge 1GB) { return ('{0:N2} GB' -f ($Bytes / 1GB)) }
    if ($Bytes -ge 1MB) { return ('{0:N1} MB' -f ($Bytes / 1MB)) }
    if ($Bytes -ge 1KB) { return ('{0:N1} KB' -f ($Bytes / 1KB)) }
    return ('{0:N0} B' -f $Bytes)
}

function Format-RtbDuration {
    param([timespan]$Span)
    if ($Span.TotalSeconds -lt 0) { $Span = [timespan]::Zero }
    $days = [int][math]::Floor($Span.TotalDays)
    $hours = [int][math]::Floor($Span.TotalHours % 24)
    $minutes = [int][math]::Floor($Span.TotalMinutes % 60)
    $seconds = [int][math]::Floor($Span.TotalSeconds % 60)
    if ($days -gt 0) { return ('{0}d {1:00}:{2:00}:{3:00}' -f $days, $hours, $minutes, $seconds) }
    return ('{0:00}:{1:00}:{2:00}' -f $hours, $minutes, $seconds)
}

# --- watchdog supervision policy (pure helpers) -----------------------------
function Get-RtbRestartDelayMs {
    param(
        [int]$Attempt,
        [int]$InitialDelayMs = 15000,
        [int]$MaxDelayMs = 300000
    )
    if ($InitialDelayMs -lt 0) { $InitialDelayMs = 0 }
    if ($MaxDelayMs -lt $InitialDelayMs) { $MaxDelayMs = $InitialDelayMs }
    if ($Attempt -lt 1) { $Attempt = 1 }
    [double]$delay = $InitialDelayMs
    for ($i = 1; $i -lt $Attempt; $i++) {
        if ($delay -ge $MaxDelayMs) { return $MaxDelayMs }
        $delay = [math]::Min([double]$MaxDelayMs, $delay * 2)
    }
    return [int][math]::Min([double]$MaxDelayMs, $delay)
}

function ConvertTo-RtbSafeInt {
    param($Value)
    if ($null -eq $Value) { return 0 }
    if ($Value -is [int]) { return [int]$Value }
    $parsed = 0
    try {
        if ([int]::TryParse(([string]$Value).Trim(), [ref]$parsed)) { return $parsed }
    } catch { }
    return 0
}

function Get-RtbRestartPlan {
    param(
        $State,
        $ExitCode,
        [double]$RunDurationMs,
        [int]$HealthyAfterMs = 300000,
        [int]$InitialDelayMs = 15000,
        [int]$MaxDelayMs = 300000,
        [datetime]$Now = (Get-Date)
    )
    $previousCount = 0
    $previousConsecutive = 0
    if ($null -ne $State) {
        if ($State -is [System.Collections.IDictionary]) {
            if ($State.Contains('count')) { $previousCount = ConvertTo-RtbSafeInt -Value $State['count'] }
            if ($State.Contains('consecutive')) { $previousConsecutive = ConvertTo-RtbSafeInt -Value $State['consecutive'] }
        } else {
            $countProp = $State.PSObject.Properties['count']
            if ($null -ne $countProp -and $null -ne $countProp.Value) { $previousCount = ConvertTo-RtbSafeInt -Value $countProp.Value }
            $consecutiveProp = $State.PSObject.Properties['consecutive']
            if ($null -ne $consecutiveProp -and $null -ne $consecutiveProp.Value) { $previousConsecutive = ConvertTo-RtbSafeInt -Value $consecutiveProp.Value }
        }
    }
    $healthy = ($RunDurationMs -ge $HealthyAfterMs)
    if ($healthy) { $attempt = 1 } else { $attempt = $previousConsecutive + 1 }
    if ($attempt -lt 1) { $attempt = 1 }
    $delayMs = Get-RtbRestartDelayMs -Attempt $attempt -InitialDelayMs $InitialDelayMs -MaxDelayMs $MaxDelayMs
    $utc = $Now.ToUniversalTime()
    $next = $utc.AddMilliseconds($delayMs)
    $newState = [pscustomobject]@{
        count = $previousCount + 1
        consecutive = $attempt
        lastAt = $utc.ToString('o')
        lastExitCode = $ExitCode
        nextAttemptAt = $next.ToString('o')
    }
    return [pscustomobject]@{
        ShouldRestart = $true
        DelayMs = $delayMs
        Attempt = $attempt
        State = $newState
    }
}

function Get-RtbStateField {
    param($State, [string]$Name)
    if ($null -eq $State) { return $null }
    if ($State -is [System.Collections.IDictionary]) {
        if ($State.Contains($Name)) { return $State[$Name] }
        return $null
    }
    $prop = $State.PSObject.Properties[$Name]
    if ($null -ne $prop) { return $prop.Value }
    return $null
}

function Format-RtbRestartTime {
    param($Value)
    if ($null -eq $Value -or [string]::IsNullOrWhiteSpace([string]$Value)) { return 'unknown time' }
    try {
        $parsed = [datetimeoffset]::Parse([string]$Value).UtcDateTime
        return $parsed.ToString('yyyy-MM-dd HH:mm:ss') + ' UTC'
    } catch {
        return [string]$Value
    }
}

function Format-RtbRestartLogLine {
    param($State, [int]$DelayMs = 0)
    $count = Get-RtbStateField -State $State -Name 'count'
    $attempt = Get-RtbStateField -State $State -Name 'consecutive'
    $exitCode = Get-RtbStateField -State $State -Name 'lastExitCode'
    $lastAt = Get-RtbStateField -State $State -Name 'lastAt'
    $countText = if ($null -ne $count) { [string]$count } else { '0' }
    $attemptText = if ($null -ne $attempt) { [string]$attempt } else { '0' }
    $exitText = if ($null -ne $exitCode) { [string]$exitCode } else { 'unknown' }
    $when = Format-RtbRestartTime -Value $lastAt
    $seconds = [double]$DelayMs / 1000.0
    return ('Watchdog: server exited with code {0}; restart #{1} (attempt {2}) at {3}; next retry in {4:0} s' -f $exitText, $countText, $attemptText, $when, $seconds)
}

function Format-RtbWatchdogStartLogLine {
    param($State)
    $count = Get-RtbStateField -State $State -Name 'count'
    $exitCode = Get-RtbStateField -State $State -Name 'lastExitCode'
    $lastAt = Get-RtbStateField -State $State -Name 'lastAt'
    $countText = if ($null -ne $count) { [string]$count } else { '0' }
    $exitText = if ($null -ne $exitCode) { [string]$exitCode } else { 'unknown' }
    $when = Format-RtbRestartTime -Value $lastAt
    return ('Watchdog: restarting startup task after exit code {0}; restart #{1} at {2}' -f $exitText, $countText, $when)
}

function Format-RtbRestartStatus {
    param($State)
    $count = Get-RtbStateField -State $State -Name 'count'
    $lastAt = Get-RtbStateField -State $State -Name 'lastAt'
    $exitCode = Get-RtbStateField -State $State -Name 'lastExitCode'
    $countValue = ConvertTo-RtbSafeInt -Value $count
    if ($countValue -le 0) { return 'Automatic restarts: 0' }
    $when = Format-RtbRestartTime -Value $lastAt
    try { $when = ([datetimeoffset]::Parse([string]$lastAt)).ToLocalTime().ToString('yyyy-MM-dd HH:mm:ss') } catch { }
    $exitText = if ($null -ne $exitCode) { [string]$exitCode } else { 'unknown' }
    return ('Automatic restarts: {0}, last {1} (exit code {2})' -f $countValue, $when, $exitText)
}

function Test-RtbTaskDisabled {
    param([string]$State, $Enabled = $null)
    if (-not [string]::IsNullOrWhiteSpace($State) -and $State -ieq 'Disabled') { return $true }
    if ($null -ne $Enabled -and -not [bool]$Enabled) { return $true }
    return $false
}

function Get-RtbWatchdogDecision {
    param(
        [bool]$TaskInstalled,
        [string]$TaskState = '',
        $TaskEnabled = $true,
        [bool]$DeliberateStop = $false,
        [bool]$LauncherAlive = $false,
        [bool]$PortListening = $false,
        [bool]$PortIsRtb = $false,
        [bool]$HealthOk = $true,
        $NextAttemptAt = $null,
        [bool]$TaskQueryFailed = $false,
        [datetime]$Now = (Get-Date)
    )
    if ($TaskQueryFailed) {
        return [pscustomobject]@{ Action = 'none'; Reason = 'task-query-failed' }
    }
    if (-not $TaskInstalled) {
        return [pscustomobject]@{ Action = 'none'; Reason = 'task-not-installed' }
    }
    if (Test-RtbTaskDisabled -State $TaskState -Enabled $TaskEnabled) {
        return [pscustomobject]@{ Action = 'none'; Reason = 'task-disabled' }
    }
    if ($DeliberateStop) {
        return [pscustomobject]@{ Action = 'none'; Reason = 'deliberate-stop' }
    }
    if ($TaskState -ieq 'Running' -or $TaskState -ieq 'Queued') {
        return [pscustomobject]@{ Action = 'none'; Reason = 'task-running' }
    }
    if ($LauncherAlive) {
        return [pscustomobject]@{ Action = 'none'; Reason = 'launcher-alive' }
    }
    if ($PortListening) {
        if ($PortIsRtb) {
            if (-not $HealthOk) {
                return [pscustomobject]@{ Action = 'report-unhealthy'; Reason = 'port-open-not-answering' }
            }
            return [pscustomobject]@{ Action = 'none'; Reason = 'server-listening' }
        }
        return [pscustomobject]@{ Action = 'none'; Reason = 'port-in-use-other' }
    }
    if ($null -ne $NextAttemptAt -and -not [string]::IsNullOrWhiteSpace([string]$NextAttemptAt)) {
        try {
            $when = [datetimeoffset]::Parse([string]$NextAttemptAt).UtcDateTime
            if ($when -gt $Now.ToUniversalTime()) {
                return [pscustomobject]@{ Action = 'none'; Reason = 'backoff' }
            }
        } catch { }
    }
    return [pscustomobject]@{ Action = 'start'; Reason = 'not-running' }
}

function Select-RtbLargestProcess {
    param([object[]]$Processes)
    $bestName = $null
    $bestPid = $null
    [double]$bestBytes = -1
    foreach ($p in @($Processes)) {
        if ($null -eq $p) { continue }
        [double]$bytes = 0
        $private = $null
        $working = $null
        try { $private = $p.PrivateMemorySize64 } catch { }
        try { $working = $p.WorkingSet64 } catch { }
        if ($null -ne $private) { $bytes = [double]$private }
        elseif ($null -ne $working) { $bytes = [double]$working }
        if ($bytes -gt $bestBytes) {
            $bestBytes = $bytes
            $nameValue = $null
            try { $nameValue = $p.Name } catch { }
            if ([string]::IsNullOrWhiteSpace([string]$nameValue)) { try { $nameValue = $p.ProcessName } catch { } }
            $idValue = $null
            try { $idValue = $p.Id } catch { }
            if ($null -eq $idValue) { try { $idValue = $p.Pid } catch { } }
            $bestName = $nameValue
            $bestPid = $idValue
        }
    }
    if ($bestBytes -lt 0) { return $null }
    return [pscustomobject]@{ Name = $bestName; Pid = $bestPid; Bytes = $bestBytes }
}

function Get-RtbLowMemoryWarning {
    param(
        [double]$FreeCommitMB,
        [double]$ThresholdMB = 2048,
        $LargestProcess = $null
    )
    if ($FreeCommitMB -ge $ThresholdMB) { return $null }
    $name = 'unknown'
    $pidValue = 'unknown'
    [double]$largestMB = 0
    if ($null -ne $LargestProcess) {
        $name = [string]$LargestProcess.Name
        $pidValue = [string]$LargestProcess.Pid
        if ($null -ne $LargestProcess.Bytes) { $largestMB = [double]$LargestProcess.Bytes / 1MB }
    }
    return ('Warning: low free commit memory ({0:N0} MB free, threshold {1:N0} MB); largest process: {2} (PID {3}, {4:N0} MB) - read-only, no process was touched.' -f $FreeCommitMB, $ThresholdMB, $name, $pidValue, $largestMB)
}
