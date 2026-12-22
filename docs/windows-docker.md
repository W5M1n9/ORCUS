# Windows Docker Desktop deployment

The Windows deployment uses Docker Desktop with Linux containers. It runs the
full Compose sandbox from `feat/desktop-pet` and keeps all runtime state in
Docker named volumes.

## First run

Open PowerShell in the repository and run

```powershell
.\scripts\windows\bootstrap.ps1
```

The bootstrap script starts Docker Desktop when needed, verifies the Linux
Engine, Compose, Buildx, and Engine versions, creates a unique Compose project,
generates `.env` credentials, creates the `data`, `keys`, `skills`, and `pgdata`
volumes, builds all four images, and waits for `http://127.0.0.1:17887/api/health`.
It then creates `ORCUS.lnk` on the desktop and starts the hidden watcher.

The generated `.env`, `.orcus\windows` state, and Docker volumes stay local to
the machine. The existing Windows PostgreSQL service is not used. A new
PostgreSQL volume starts empty. If an older `secret.key` is unavailable, its
encrypted credentials are left in the old installation and are not migrated.

## Starting and updating

Use the desktop shortcut or run

```powershell
.\scripts\windows\start.ps1
```

The shortcut uses one start lock, shows one short progress window, opens Edge
after the health endpoint responds, and starts a single hidden watcher. The
watcher checks the local Git HEAD every 30 seconds. It does not run `git pull`.
After a collaborator pulls a commit, the watcher pauses when the worktree has
uncommitted changes. On a clean worktree it builds only affected images, waits
for every build to succeed, and then recreates the related services. A failed
build leaves the current services running and records the error in
`.orcus\windows\watcher.log`.

The watcher treats `.env`, `.orcus`, `backups`, `data`, and `keys` as local
runtime state even when an older checkout does not ignore those paths yet. If a
pull changes a Windows control script, the watcher starts the new script and
exits its old process after the update is complete.

Do not use `docker compose down -v`. Named volumes contain task records, audit
files, PostgreSQL data, keys, and installed skills.

## Backups

Create a PostgreSQL dump and compressed `data` and `keys` volume archives with

```powershell
.\scripts\windows\backup.ps1
```

Backups are written under `backups\windows` and rotated to the seven newest
runs by default. Use `-Keep 14` to retain more runs.
