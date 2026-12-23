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
