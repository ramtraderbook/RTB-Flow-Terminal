# Git wrapper shared by the upstream command and its isolated fixture.
function Invoke-RtbGit {
    param([string]$Repo, [string[]]$Arguments, [int[]]$AllowedExitCodes = @(0))
    $previous = $ErrorActionPreference
    try {
        $ErrorActionPreference = 'Continue'
        $output = @(& git -c core.autocrlf=false -c core.safecrlf=false -c advice.detachedHead=false -C $Repo @Arguments 2>&1 | ForEach-Object { "$_" })
        $code = $LASTEXITCODE
    } finally { $ErrorActionPreference = $previous }
    if ($AllowedExitCodes -notcontains $code) { throw "git $($Arguments -join ' ') failed ($code): $($output -join "`n")" }
    return [pscustomobject]@{ Code = $code; Lines = $output }
}

function Get-RtbUpstreamAreas {
    param([string]$Path)
    $p = $Path.ToLowerInvariant()
    $areas = New-Object 'System.Collections.Generic.List[string]'
    if ($p -match '(^src/app/plus/|(^|/)[^/]*(plus|patreon|member|paid|subscription)[^/]*|^vite\.plus\.config\.mts$)') { $areas.Add('Plus/paid') }
    if ($p -match '(^src/server/v2/[^/]*(store|recorder|prune|coverage)|^src/shared/(recorder|coverage)|migration|schema|sqlite|(^|/)storage)') { $areas.Add('Storage/data') }
    if ($p -match '(^src/adapters/|^src/server/v2/[^/]*(connector|venue)|^src/shared/[^/]*(connector|venue|feed|exchange)|^src/shared/(connectors|feeds|exchanges)/)') { $areas.Add('Connectors/venues') }
    if ($p -in @('package.json','package-lock.json')) { $areas.Add('Dependencies') }
    if ($p -match '^src/server/') { $areas.Add('Server/API') }
    if ($p -match '^src/app/') { $areas.Add('App UI') }
    if ($p -match '(^docs/|(^|/)readme[^/]*$|\.md$)') { $areas.Add('Docs') }
    if ($p -match '(^tests/|(^|/)[^/]*\.test\.)') { $areas.Add('Tests') }
    if ($areas.Count -eq 0) { $areas.Add('Other') }
    return $areas.ToArray()
}

function Invoke-RtbUpstreamReport {
    param([string]$Repo, [string]$ReportDir)
    [void][IO.Directory]::CreateDirectory($ReportDir)
    try {
        [void](Invoke-RtbGit $Repo @('fetch','upstream','--quiet'))
        $base = (Invoke-RtbGit $Repo @('merge-base','master','upstream/master')).Lines[0]
        $count = (Invoke-RtbGit $Repo @('rev-list','--count','master..upstream/master')).Lines[0]
        $incoming = @(Invoke-RtbGit $Repo @('log','--date=short','--pretty=format:%h %ad %an %s','master..upstream/master') | ForEach-Object { $_.Lines })
        $own = @(Invoke-RtbGit $Repo @('log','--date=short','--pretty=format:%h %ad %an %s','upstream/master..master') | ForEach-Object { $_.Lines })
        $paths = @(Invoke-RtbGit $Repo @('diff','--name-only','--no-renames',$base,'upstream/master') | ForEach-Object { $_.Lines })
        $merge = Invoke-RtbGit $Repo @('merge-tree','--write-tree','--name-only','master','upstream/master') @(0,1)
        $conflicts = @()
        if ($merge.Code -eq 1) {
            $lines = @($merge.Lines)
            for ($i = 1; $i -lt $lines.Count -and $lines[$i] -ne ''; $i++) { $conflicts += $lines[$i] }
            if ($conflicts.Count -eq 0) { throw 'merge-tree reported conflicts without file names' }
        }
        $date = Get-Date -Format 'yyyy-MM-dd'
        $lines = New-Object 'System.Collections.Generic.List[string]'
        $lines.Add("# Upstream review $date")
        $lines.Add(''); $lines.Add("New upstream commits: $count"); $lines.Add("Conflicts: $(if ($conflicts.Count) { 'yes' } else { 'no' })")
        $lines.Add("Merge base: $base"); $lines.Add(''); $lines.Add('## Upstream commits')
        if ($incoming.Count) { foreach ($line in $incoming) { $lines.Add('- ' + $line) } } else { $lines.Add('- None') }
        $lines.Add(''); $lines.Add('## Our commits to preserve')
        if ($own.Count) { foreach ($line in $own) { $lines.Add('- ' + $line) } } else { $lines.Add('- None') }
        $lines.Add(''); $lines.Add('## Paid-related commit subjects')
        $paid = @(Invoke-RtbGit $Repo @('log','--date=short','--pretty=format:%h %ad %an %s','--regexp-ignore-case','--extended-regexp','--grep=plus|patreon|paid|member|subscription','master..upstream/master') | ForEach-Object { $_.Lines })
        if ($paid.Count) { foreach ($line in $paid) { $lines.Add('- ' + $line) } } else { $lines.Add('- None') }
        $lines.Add(''); $lines.Add('## Changed files by area')
        foreach ($area in @('Plus/paid','Storage/data','Connectors/venues','Dependencies','Server/API','App UI','Docs','Tests','Other')) {
            $files = @($paths | Where-Object { (Get-RtbUpstreamAreas $_) -contains $area })
            $lines.Add(''); $lines.Add("### $area - $(if ($files.Count) { 'YES' } else { 'no' })")
            foreach ($file in $files) { $lines.Add('- ' + $file) }
        }
        $lines.Add(''); $lines.Add('## Conflicts')
        if ($conflicts.Count) { foreach ($file in $conflicts) { $lines.Add('- ' + $file) } } else { $lines.Add('- No conflicts') }
        $lines.Add(''); $lines.Add('Report only; review and owner approval required before applying changes.')
        $report = Join-Path $ReportDir "upstream-$date.md"
        [IO.File]::WriteAllText($report, (($lines -join "`n") + "`n"), (New-Object Text.UTF8Encoding($false)))
        return [pscustomobject]@{ Date = $date; Count = $count; Conflicts = ($conflicts.Count -gt 0); Path = $report }
    } catch {
        $message = '[' + (Get-Date).ToString('o') + '] ' + $_.Exception.Message
        [IO.File]::AppendAllText((Join-Path $ReportDir 'errors.log'), ($message + "`n"))
        throw
    }
}

function Get-RtbUpstreamStatus {
    param([string]$ReportDir)
    if (-not (Test-Path -LiteralPath $ReportDir -PathType Container)) { return 'Upstream report: none' }
    $file = Get-ChildItem -LiteralPath $ReportDir -File -Filter 'upstream-????-??-??.md' | Sort-Object Name -Descending | Select-Object -First 1
    if ($null -eq $file) { return 'Upstream report: none' }
    $text = [IO.File]::ReadAllText($file.FullName)
    if ($file.Name -notmatch '^upstream-(\d{4}-\d{2}-\d{2})\.md$') { return 'Upstream report: unavailable' }
    $date = $Matches[1]
    if ($text -notmatch '(?m)^New upstream commits: (\d+)\r?$') { return "Upstream report: $date (invalid)" }
    $count = $Matches[1]
    if ($text -notmatch '(?m)^Conflicts: (yes|no)\r?$') { return "Upstream report: $date (invalid)" }
    return "Upstream report: $date, $count new commits, conflicts $($Matches[1])"
}
