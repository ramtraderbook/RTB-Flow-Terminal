# Starts the RTB Flow Terminal Node server with Ctrl+C handling explicitly
# enabled for the child (clears any inherited "ignore Ctrl+C" attribute from
# Task Scheduler / hidden PowerShell), then ignores Ctrl+C in this wrapper so
# it can wait for the server's own graceful SIGINT shutdown and return its exit code.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class RtbHostConsole {
  [DllImport("kernel32.dll", SetLastError = true)] public static extern bool SetConsoleCtrlHandler(IntPtr HandlerRoutine, bool Add);
}
'@

$node = $env:RTB_HOST_NODE
$argsText = $env:RTB_HOST_ARGS
$cwd = $env:RTB_HOST_CWD
$pidFile = $env:RTB_HOST_PID_FILE
if ([string]::IsNullOrWhiteSpace($node) -or [string]::IsNullOrWhiteSpace($argsText)) {
    [Console]::Error.WriteLine('rtb host: missing RTB_HOST_NODE or RTB_HOST_ARGS')
    exit 1
}

# Clear the inherited ignore-Ctrl+C attribute BEFORE creating the Node child.
[void][RtbHostConsole]::SetConsoleCtrlHandler([IntPtr]::Zero, $false)

$psi = New-Object System.Diagnostics.ProcessStartInfo
$psi.FileName = $node
$psi.Arguments = $argsText
if (-not [string]::IsNullOrWhiteSpace($cwd)) { $psi.WorkingDirectory = $cwd }
$psi.UseShellExecute = $false
$psi.CreateNoWindow = $false

try {
    $proc = [System.Diagnostics.Process]::Start($psi)
} catch {
    [Console]::Error.WriteLine('rtb host: failed to start Node: ' + $_.Exception.Message)
    exit 1
}
if ($null -eq $proc) {
    [Console]::Error.WriteLine('rtb host: failed to start Node')
    exit 1
}
if (-not [string]::IsNullOrWhiteSpace($pidFile)) {
    try {
        [System.IO.File]::WriteAllText($pidFile, [string]$proc.Id)
        $identity = [ordered]@{
            pid = $proc.Id
            launcherPid = [int]$env:RTB_LAUNCHER_PID
            createdAt = $proc.StartTime.ToUniversalTime().ToString('o')
            executable = [System.IO.Path]::GetFileName($proc.MainModule.FileName)
        }
        [System.IO.File]::WriteAllText($env:RTB_HOST_IDENTITY_FILE, ($identity | ConvertTo-Json -Compress))
    } catch { [Console]::Error.WriteLine('rtb host: unable to record server identity: ' + $_.Exception.Message) }
}
# From here on the wrapper ignores Ctrl+C; the Node child already has it enabled.
[void][RtbHostConsole]::SetConsoleCtrlHandler([IntPtr]::Zero, $true)
$proc.WaitForExit()
exit $proc.ExitCode
