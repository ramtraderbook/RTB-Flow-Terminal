# RTB Flow Terminal on a Windows server

This is the RTB addition for running the local server permanently on Windows with
built-in tools (PowerShell 5.1+ and Windows Task Scheduler, no third-party
dependencies). It is additive: the original `npm run live` command still works
unchanged, and nothing here changes the server code or the `data/runtime/`
SQLite recordings.

The entry command is `rtb.cmd` at the repository root. Paths are resolved from
the script location, so the repository can live anywhere (avoid cloud-synced
folders so SQLite is never synced mid-write).

## Commands

Run from a terminal in the repository folder (`rtb ...` in `cmd.exe` or
`.\rtb ...` in PowerShell):

| Command | What it does |
| --- | --- |
| `rtb start` | Starts the server hidden in the background, detached from the calling terminal so closing that terminal does not stop it. If the startup task is installed, starts it via the task. Waits until the port is listening. |
| `rtb start -Visible` | Starts the server in a new visible console window; output is also appended to the daily log. |
| `rtb stop [-Force]` | Requests graceful shutdown. `-Force` terminates the recorded server tree only after a timeout and an identity check; without it a timeout refuses to kill. |
| `rtb restart` | Stops, then starts again (`-Visible` also works). A server that closes slowly is waited for, and a newer `rtb stop` wins (see How restart works). |
| `rtb status` | One-command summary: running or not, PID, uptime, port listening + owning PID, `GET /api/health`, venues from `/api/orderbooks/venues` (live highlighted), `data/runtime` size and free disk, log path + last 5 lines, startup task installed/state, automatic restart count and last restart (time and exit code), current git commit and ahead/behind vs its upstream. No fetch unless `-Fetch` is passed. |
| `rtb logs [-Follow]` | Shows the latest daily log (last 100 lines); `-Follow` tails it live. |
| `rtb run` | Reserved for the startup task and internal use. Direct use refuses with exit 2; use `rtb start` or `rtb start -Visible`. The managed run loads `rtb.env` and starts the same server command as `npm run live`, logging its output. When launched by the installed task with `-Supervise`, it supervises the server and restarts it after an abnormal exit (see below). |
| `rtb watch` | Reserved for the watchdog task. Checks the startup task, deliberate-stop marker, launcher/server presence, port listener and health, and starts the startup task if it should be running. It never kills or touches a process and never undoes a deliberate stop or a disabled task. |
| `rtb install [-WhatIf]` | Registers the Windows startup task `RTB Flow Terminal` and the periodic watchdog task `RTB Flow Terminal Watchdog`. Requires an elevated (Administrator) PowerShell. `-WhatIf` prints the exact task definitions without registering. |
| `rtb uninstall [-WhatIf]` | Removes the startup task and the watchdog task. Requires an elevated PowerShell. |
| `rtb upstream` | Fetches upstream and writes a review report; never merges. |
| `rtb install-upstream-check [-WhatIf]` / `rtb uninstall-upstream-check [-WhatIf]` | Installs or removes the separate weekly report task; requires elevation except for `-WhatIf`. |
| `rtb help` | Prints usage. |

`-WhatIf` works only with `backup`, `archive`, `install`, `uninstall`,
`install-backup`, `uninstall-backup`, `install-upstream-check` and
`uninstall-upstream-check`; read-only `help`, `status` (without `-Fetch`), `logs`,
`backups` and plain `exports` stay harmless, and other commands refuse `-WhatIf`
with an error without doing anything.

The port is never shared: `rtb start` and `rtb run` refuse to start when the
configured port is already listening (or an rtb launcher is already starting),
printing the owning PID and command line. Before starting its child, the
launcher also holds an OS-released named-pipe lock keyed by the resolved
`data/runtime` path. A duplicate launcher prints `RTB Flow Terminal is already
running for <dataDir>` to stderr and exits 75. `rtb run` maps that exit to 0 so
Task Scheduler does not repeatedly restart a duplicate.

## Startup task (`rtb install`)

Before installing, restrict write access to this repository to administrators and
SYSTEM: the task executes its scripts elevated. For example, from an elevated
PowerShell in the repository (review existing explicit entries afterward):

```powershell
icacls . /inheritance:r /grant:r '*S-1-5-32-544:(OI)(CI)F' '*S-1-5-18:(OI)(CI)F'
icacls .
```

Remove any other explicit write grants after checking your access requirements.
Run `.\rtb install` from **PowerShell as Administrator**. It registers a Task
Scheduler task named `RTB Flow Terminal` that:

- starts at boot (`AtStartup`, 30 s delay to let the network come up);
- runs the action `powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File <repo>\scripts\rtb\rtb.ps1 run -Managed -Supervise`;
- runs whether the user is logged on or not without storing a password
  (`LogonType S4U`, `RunLevel Highest`, user = the installing user); the action
  records the absolute Node executable path found at install time;
- restarts on failure (999 retries, 1 minute interval), has no execution time
  limit (`PT0S`), ignores duplicate starts (`MultipleInstances IgnoreNew`), and
  starts when available / on batteries, with normal task priority (4).

It also registers `RTB Flow Terminal Watchdog`, which runs `rtb watch` every
minute under the same S4U/Highest user, priority 4, `MultipleInstances IgnoreNew`
and a 5 minute execution limit. `rtb install -WhatIf` is a safe dry run that works
without elevation; it prints both exact definitions. Re-run `rtb install` as
Administrator to update older installed tasks to the managed action and watchdog.
Installing or updating tasks does not stop or restart a running server. A server
started by an older installed action (`run -Managed` without `-Supervise`, an
old-style task) keeps running without the supervision loop until its next start;
the watchdog uses the updated task definition and will restart it with the loop
at once if it exits or the old task is lost.
`rtb uninstall` removes both tasks (it does not stop a running server; use
`rtb stop` first).

## Automatic restart and watchdog

The startup task supervises the live server in `run -Managed -Supervise`:

- After an abnormal server exit it logs the time, exit code and restart count to
the daily log, records the restart in `data/rtb/restarts.json`, and waits before
starting the launcher again. The first retry waits about 15 s; repeated crashes
double the delay up to 5 minutes (15 s, 30 s, 60 s, 120 s, 240 s, 300 s). After a
healthy stretch of at least 5 minutes the backoff resets to 15 s. `rtb status`
reports the total restarts, the last one (time and exit code), and any next retry
time while the supervisor is waiting in backoff. `rtb start` during a long
backoff requests an immediate retry (the supervisor polls a wake-request file
while waiting) and waits for the port; it no longer just reports the next retry
and leaves the server down. A clean exit with code 0 (including Ctrl+C in the
supervised or `-Visible` unsupervised managed run) is recorded as a deliberate
stop so the watchdog does not undo it.
- The separate periodic watchdog task covers the supervisor itself being killed
(for example by the same out-of-memory event that killed the server). It starts
the startup task again only when the task is installed, enabled, not deliberately
stopped, not already running/queued, no rtb launcher or server PID is alive, and
nothing is listening on the port. It rechecks the deliberate-stop marker right
before starting the task, and a run started by the watchdog never clears that
marker (the marker itself is the only signal; there is no start-source file).
The startup task keeps `MultipleInstances
IgnoreNew`, and the launcher keeps its named-pipe instance lock and port
preflight, so two servers never run at once. A failed task-query is reported,
not treated as an uninstalled task.
- A port that is open but does not answer `/api/health` is reported in the log
only and is never restarted by the watchdog: a server may still be reading its
recordings for up to about 30 s after a start. A foreign process on the port is
left completely alone. The unhealthy-port message and the low-memory warning are
throttled: they log on change and at most every 30 minutes while the same
condition persists. The low-memory throttle compares the largest process's name
and PID, not the changing free-memory figure.
- Each watchdog run also logs a warning when free commit memory is low (below
2048 MB), naming the largest process by private memory with its PID and size.
This check is read-only and never terminates or pauses any process.
- Deliberate stops win. `rtb stop` writes the `deliberate-stop` marker with its
UTC time before requesting shutdown; the supervisor and watchdog both refuse to
restart while it exists. If the stop fails while the server is still running,
the marker is rolled back only when it is still the exact marker that same stop
wrote (restoring any marker that was present before). If writing the marker
fails, `rtb stop` reports the error, still performs the stop, and returns
non-zero. Every accepted explicit start (`rtb start`, `rtb restart`, `rtb
restore`'s start, and `rtb start -Visible`) deletes the marker first, before the
backoff check, port wait or any early return. A manual unmanaged `rtb run` in a
terminal is explicit and also deletes the marker. A disabled startup task
(`State: Disabled` or Settings disabled) is never started. `rtb uninstall`
removes both tasks. `rtb status` shows whether the marker is present and whether
it is active, stale before boot, future-dated or unreadable.
- `run -Managed` never deletes a marker except one written before the last
Windows boot (`LastBootUpTime`): that marker is stale and is cleared before
preflight. With a marker from this boot it logs and does not launch, which closes
the watchdog race without a start-source file. A marker up to 5 minutes in the future is still honoured (clock
tolerance); a marker more than 5 minutes ahead, or an unreadable/corrupt marker,
is treated as stale: it is logged, cleared and the boot run proceeds, so a bad
marker can never leave production down after a boot.
- Reboot: the startup task runs at boot; a previous deliberate-stop marker is
stale (before `LastBootUpTime`) and is cleared before preflight, so a normal
reboot starts the server again. A marker written during the current boot makes
`run -Managed` log and not launch, and `rtb status` reports it as PRESENT; remove
it with an explicit `rtb start` (or wait for the marker to become pre-boot
stale on the next reboot).
- Task Scheduler's End (or `Stop-ScheduledTask`) is treated as a crash: the
watchdog restarts the server within a minute. Use `.\rtb stop` to stop
deliberately.

## Configuration (`rtb.env`)

Optional `rtb.env` in the repository root. It is git-ignored; copy
`rtb.env.example` to `rtb.env` and edit it. Format: `KEY=VALUE` per line,
blank lines and lines starting with `#` are comments; matching surrounding
quotes are stripped. Only the server keys listed in `rtb.env.example` are
accepted; unknown keys, including `NODE_OPTIONS` and `PATH`, are ignored with
a warning. Never commit secrets or private host names.

Documented variables include:

- `PORT` — listen port on `127.0.0.1`, default `8787`. Browser storage is
  per-origin, so keep it stable.
- `HLM_ALLOWED_HOSTS` — comma-separated extra `Host` names accepted by the
  local request guard. Needed when the page is reached through Tailscale Serve
  or a reverse proxy (for example `myhost.example.ts.net`), because the browser
  sends that name in the `Host` header. Loopback names and IPs always work.
- `HISTORY_DB`, `HYPERTRACKER_MODE`, `HLM_DEFAULT_VENUES`, `HLM_MCP`,
  `SLOW_LOG`, and other existing server variables listed with comments in
  `rtb.env.example` (all read by the server source; no new server variables
  are introduced by `rtb`).

Typical permanent setup: the server listens on `127.0.0.1:8787` only, and
Tailscale Serve (or another local reverse proxy) terminates HTTPS and forwards
to loopback. Add the tailnet/proxy host name to `HLM_ALLOWED_HOSTS` in
`rtb.env`.

## Logs and runtime state

- Logs: `data/logs/rtb-live-YYYY-MM-DD.log` (daily, local date). The last 14
  calendar days are kept; older `rtb-live-*.log` files are deleted on start and
  at local-date rollover, when the running launcher switches files. `data/logs/`
  and `data/rtb/` are git-ignored.
- Runtime state: `data/rtb/` (`launcher.pid`, `server.pid`, `server.json` with
  the server's PID, creation time and executable, transient `stop.request`,
  `deliberate-stop` marker, `wake-request` used by an explicit start to wake a
  supervisor in backoff, `log-throttle.json`, and `restarts.json` with restart
  count and last restart time/exit code).
- `data/runtime/` holds the SQLite recordings and is never touched by the `rtb`
  scripts.

## How restart works

`rtb restart` stops the server as `rtb stop` does, then starts it. If the stop
reports an error, restart waits about 60 seconds more for a server that is still
closing. Once neither the port listener nor the managed launcher remains, it
says so and starts the server. If either still runs, it aborts: nothing is
started or killed, the exit code is non-zero, and you should run `rtb status`.
A server that closes only after that stays down until `rtb start`.

A newer owner's stop wins. If another `rtb stop`, `rtb restore` or `rtb restart`
runs while this restart is stopping or waiting, this restart does not start the
server, leaves the deliberate-stop marker in place and exits non-zero. Those
commands write the marker time with `+00:00`; the supervisor, which records a
deliberate stop on any clean server exit, writes it with `Z`. So Ctrl+C in the
server window, or Task Scheduler ending it cleanly, is not taken as a newer
command, and the restart starts the server.

If the `rtb restart` command itself is killed half way, the server may be left
stopped: run `rtb status`, then `rtb start`.

## How shutdown works

`rtb stop` first records the deliberate-stop marker, then uses the normal stop
request; the supervisor and watchdog will not undo it until a later start clears
the marker. The server closes its SQLite stores on `SIGINT`/`SIGTERM`
(`src/server/main.mts`). On Windows, terminating a process from outside is not
a signal, so `rtb run` starts the server under a small Node launcher
(`scripts/rtb/launch.mjs`) and a tiny PowerShell host (`host-server.ps1`).
`rtb stop` writes `data/rtb/stop.request`; the launcher broadcasts a console
`CTRL_C_EVENT`, which becomes Node `SIGINT` and runs the server's normal graceful shutdown (stop serving, flush/close v2
recorders and SQLite stores, stop feeds). The launcher returns 0 on a requested
stop so the supervisor stops and Task Scheduler does not restart it. Hidden and visible starts use a new
console; the managed run refuses to start if its console is shared, and creates
one if it has none. The non-interactive startup task is subject to the same
check; if Windows cannot provide a private console, it refuses to start.

If a server was started outside `rtb` (for example a manual `npm run live` in a
terminal), `rtb stop` reports its PID and command line and refuses to terminate
it. Stop it manually in its own console. A managed stop that times out refuses
to force-kill unless `-Force` was supplied. With `-Force`, the recorded PID,
creation time to the second and executable must match the live process; a
missing or mismatched identity is refused. If the managed launcher is absent,
force is refused because a graceful stop cannot be requested. Forced termination
can lose the unflushed in-memory minute; committed SQLite data remains in its WAL.

Before rebooting Windows or updating, run `.\rtb stop`: Windows shutdown,
`Stop-ScheduledTask` and Task Scheduler's End action can terminate the process
without closing SQLite stores. Because Task Scheduler's End does not write the
deliberate-stop marker, the watchdog treats it as a crash and restarts the server
within a minute even though the old process was killed uncleanly; use
`.\rtb stop` for a deliberate stop. Never close the `-Visible` window with its X;
use `.\rtb stop` (or Ctrl+C, which is recorded as a deliberate stop) instead.

## Daily backup

`rtb install-backup -WhatIf` previews the `RTB Daily Backup` task; an elevated
`rtb install-backup` installs it for 03:30 server time. `rtb uninstall-backup`
removes that task. `rtb backup [-NoArchive] [-WhatIf]` runs a backup now and `rtb backups` lists them;
`-NoArchive` is accepted only on `rtb backup`. `rtb backup -WhatIf` is a dry run
that prints the source database and size, destination directory, retention
(newest 3 verified backups kept) and whether the archive and check would follow,
without writing, logging, deleting or starting a backup process; a missing
database exits non-zero like a real run.
The scheduled task runs `rtb backup` without `-NoArchive`, so it makes and verifies the
SQLite backup and then runs the heatmap/order-flow archive. `-NoArchive` is for manual
backups that should skip archiving; it logs `Archive: skipped (-NoArchive)` and leaves
already archived inputs untouched. Run `rtb archive` to publish completed UTC days separately.
The task stores SQLite online snapshots and JSON state files in
`data/backups/daily/`, and keeps the newest three verified backups. A verified
backup has at least one SQLite database; every listed file must match its size
and SHA-256, and every database must pass SQLite's `quick_check`. A run with
no SQLite database fails without pruning; invalid snapshots are labelled in
`rtb backups` and excluded from retention and restore. Results are appended to
the daily RTB log. `rtb status`
reports the last backup and warns when it is older than 36 hours.

To restore, inspect `rtb backups`, then run `rtb restore latest` or
`rtb restore <name>` and retype the displayed name to confirm. `-Yes` bypasses
confirmation. Restore requests the managed graceful stop and aborts if it
fails; it moves current data files, including WAL and SHM files, to a new
`data/backups/before-restore-.../` folder before copying the verified backup,
then starts the server and prints status. The file swap holds the launcher's
instance lock; if copying or verification fails, it attempts to roll back the
original files. If a move, copy, rollback or start fails, leave the server
stopped and inspect the preserved folder before proceeding.

These backups are on the same disk: they do **not** protect against disk or
server loss. An off-machine copy can be added later.

## Weekly upstream review

`rtb upstream` fetches `upstream` and writes `data/rtb/upstream/upstream-YYYY-MM-DD.md`: incoming and local commits, affected areas and predicted conflicts. It never merges. `rtb status` reads the latest report without fetching. `rtb install-upstream-check -WhatIf` previews the separate Saturday 09:00 server-time task; install or remove it with `rtb install-upstream-check` / `rtb uninstall-upstream-check` in an elevated shell. Failures are recorded in `data/rtb/upstream/errors.log`.

After the owner asks for a review and approves an update, the agent should:

1. Back up `data/runtime` safely: stop the server with `.\rtb stop` and copy the directory, or use SQLite `VACUUM INTO` online for each database.
2. Create `sync/upstream-YYYY-MM-DD`, merge `upstream/master`, and resolve conflicts preserving our changes.
3. Run `npm ci --include=dev`, `npm run build`, and `npm test`; run `.\rtb restart` and verify `.\rtb status`. Merge the reviewed branch into `master` and push.
4. If rollback is needed, stop the server, `git checkout <previous commit>`, rebuild and restart; restore the backup if a storage migration occurred.

The weekly task does none of these update steps. Windows S4U has no access to network resources using the user's credentials; verify that this host can fetch the public upstream URL under the task's S4U identity. A failed fetch is logged and requires operator attention.

## Update steps

From the repository folder, stop the server before updating:

```powershell
.\rtb stop
git pull
npm ci --include=dev
npm run build
.\rtb start
.\rtb status
```

`rtb restart` keeps the same configuration and port; if the startup task is
installed it starts the server through the task.

## Rollback by commit

If a new build misbehaves, stop it, go back to a previous commit and rebuild:

```powershell
.\rtb stop
git log --oneline -10
git switch --detach <commit>      # or: git revert <bad-commit> to keep history
npm ci --include=dev
npm run build
.\rtb start
.\rtb status
```

To return to the latest main branch:

```powershell
.\rtb stop
git switch master
git pull
npm ci --include=dev
npm run build
.\rtb start
```

## Self-checks

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/rtb/selftest.ps1
node scripts/rtb/selftest-launch.mjs
```

The first checks env parsing, port resolution, retention math,
watchdog restart/backoff policy (crash, repeated crash backoff, healthy reset,
deliberate stop, disabled task, already running/queued/listening, unhealthy port,
foreign port owner, low memory warning and status formatting). The second
uses throwaway dummy processes to check locking, console isolation, graceful
and verified forced stops, abnormal exits, and simulated midnight rotation.
