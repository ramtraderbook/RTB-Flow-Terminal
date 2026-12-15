$ErrorActionPreference = 'Stop'
$root = Join-Path ([IO.Path]::GetTempPath()) ('rtb-upstream-' + [guid]::NewGuid().ToString('N'))
$scriptPath = Join-Path $PSScriptRoot 'rtb.ps1'
. (Join-Path $PSScriptRoot 'Upstream.ps1')
function Invoke-FixtureGit([string]$repo, [string[]]$argsList) {
    [void](Invoke-RtbGit -Repo $repo -Arguments $argsList)
}
function Check($condition, [string]$message) { if (-not $condition) { throw "FAIL $message" }; Write-Host "PASS $message" }
try {
    [void][IO.Directory]::CreateDirectory($root)
    $up = Join-Path $root 'upstream'; $fork = Join-Path $root 'fork'
    [void][IO.Directory]::CreateDirectory($up)
    [void](Invoke-RtbGit -Repo $up -Arguments @('init','-q','-b','master'))
    Invoke-FixtureGit $up @('config','user.email','fixture@example.invalid'); Invoke-FixtureGit $up @('config','user.name','Fixture')
    [IO.File]::WriteAllText((Join-Path $up 'conflict.txt'), "base`n")
    Invoke-FixtureGit $up @('add','.'); Invoke-FixtureGit $up @('commit','-qm','base')
    [void](Invoke-RtbGit -Repo $root -Arguments @('clone','-q',$up,$fork))
    Invoke-FixtureGit $fork @('config','user.email','fixture@example.invalid'); Invoke-FixtureGit $fork @('config','user.name','Fixture')
    Invoke-FixtureGit $fork @('remote','add','upstream',$up)
    [IO.File]::WriteAllText((Join-Path $fork 'conflict.txt'), "fork`n")
    Invoke-FixtureGit $fork @('add','.'); Invoke-FixtureGit $fork @('commit','-qm','fork change')
    [void][IO.Directory]::CreateDirectory((Join-Path $up 'src/app/plus'))
    [IO.File]::WriteAllText((Join-Path $up 'src/app/plus/feature.ts'), 'plus')
    [IO.File]::WriteAllText((Join-Path $up 'package.json'), '{}')
    [IO.File]::WriteAllText((Join-Path $up 'conflict.txt'), "upstream`n")
    Invoke-FixtureGit $up @('add','.'); Invoke-FixtureGit $up @('commit','-qm','paid feature')
    $env:RTB_UPSTREAM_TEST_ROOT = $fork
    $out = & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $scriptPath upstream 2>&1 | Out-String
    Check ($LASTEXITCODE -eq 0) "upstream command succeeds: $out"
    $report = Join-Path $fork ('data/rtb/upstream/upstream-' + (Get-Date -Format 'yyyy-MM-dd') + '.md')
    Check (Test-Path -LiteralPath $report) 'report written'
    $text = [IO.File]::ReadAllText($report)
    Check ($text -match '(?s)Plus/paid.*YES.*src/app/plus/feature\.ts') 'Plus area flagged and file listed'
    Check ($text -match '(?s)Dependencies.*YES.*package\.json') 'dependencies flagged and file listed'
    Check ($text -match '(?s)Conflicts.*conflict\.txt') 'conflict detected'
    Check ($text -match 'paid feature' -and $text -match 'fork change') 'upstream and own commits shown'
    Check ((Get-RtbUpstreamStatus (Split-Path $report)) -match '1 new commits, conflicts yes') 'status reads report without fetching'
    Check ((Get-RtbUpstreamAreas 'src/adapters/bybit.mts') -contains 'Connectors/venues') 'adapter classification'
    Check ((Get-RtbUpstreamAreas 'src/server/v2/footprint-store.mts') -contains 'Storage/data') 'storage classification'
    Check ((Get-RtbUpstreamAreas 'src/shared/connector.ts') -contains 'Connectors/venues') 'shared connector classification'
    Check ((Get-RtbUpstreamAreas 'vite.plus.config.mts') -contains 'Plus/paid') 'Plus config classification'
    $clean = Join-Path $root 'clean'
    [void](Invoke-RtbGit $root @('clone','-q',$up,$clean))
    Invoke-FixtureGit $clean @('remote','add','upstream',$up)
    $cleanReport = Invoke-RtbUpstreamReport $clean (Join-Path $clean 'data/rtb/upstream')
    Check (-not $cleanReport.Conflicts -and $cleanReport.Count -eq '0') 'no conflict and zero incoming commits'
    Invoke-FixtureGit $clean @('remote','set-url','upstream',(Join-Path $root 'missing'))
    $failed = $false
    try { [void](Invoke-RtbUpstreamReport $clean (Join-Path $clean 'data/rtb/upstream')) } catch { $failed = $true }
    Check ($failed -and (Test-Path (Join-Path $clean 'data/rtb/upstream/errors.log'))) 'fetch failure logged and rejected'
    Write-Host 'UPSTREAM SELFTEST OK: 13 passed'
} finally {
    Remove-Item Env:RTB_UPSTREAM_TEST_ROOT -ErrorAction SilentlyContinue
    if (Test-Path -LiteralPath $root) { Remove-Item -LiteralPath $root -Recurse -Force }
}
