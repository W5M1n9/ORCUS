[CmdletBinding()]
param([int] $IntervalSeconds = 30)

. (Join-Path $PSScriptRoot 'common.ps1')

function Get-OrcusHead {
    return ((git -C (Get-OrcusRoot) rev-parse HEAD 2>$null | Out-String).Trim())
}

function Get-OrcusWorktreeChanges {
    $localStatePrefixes = @(
        '.env',
        '.orcus/',
        'backups/',
        'data/',
        'keys/'
    )
    $changes = @()
    foreach ($entry in @(git -C (Get-OrcusRoot) status --porcelain --untracked-files=normal 2>$null)) {
        $line = [string]$entry
        if (-not $line.Trim()) {
            continue
        }
        $path = if ($line.Length -gt 3) { $line.Substring(3).Trim() } else { $line.Trim() }
        $path = $path.Replace('\', '/')
        if ($path.StartsWith('./')) {
            $path = $path.Substring(2)
        }
        if ($localStatePrefixes | Where-Object { $path -eq $_.TrimEnd('/') -or $path.StartsWith($_) }) {
            continue
        }
        $changes += $line
    }
    return $changes
}

function Get-OrcusUpdatePlan {
    param([string[]] $Files)

    $plan = @{
        panel = $false
        runner = $false
        worker = $false
        proxy = $false
        compose = $false
        watcher = $false
    }
    foreach ($file in $Files) {
        $path = $file.Replace('\', '/').Trim()
        if ($path -match '^scripts/windows/[^/]+\.ps1$') {
            $plan.watcher = $true
        }
        if ($path -match '^docker-compose.*\.ya?ml$') {
            $plan.compose = $true
        }
        if ($path -eq 'Dockerfile' -or
            $path -match '^(agent|server|db|web|config|internal|cmd/orcus|sandbox|landlock|wire|traffic|egress|guard|hardening|intercept|notify|mcphttp|llm[^/]*)(/|$)' -or
            $path -match '\.(go|tsx?|jsx?)$') {
            $plan.panel = $true
        }
        if ($path -in @('go.mod', 'go.sum') -or $path -eq 'Dockerfile.runner' -or $path -match '^(cmd/orcus-runner|internal/managementnet|sandbox|landlock)(/|$)') {
            $plan.runner = $true
        }
        if ($path -in @('go.mod', 'go.sum') -or $path -eq 'Dockerfile.worker' -or $path -match '^(cmd/orcus-exec-wrap|cmd/orcus-nmap|cmd/orcus-adb|cmd/orcus-miniprogram-surface|internal/clihelp|android|miniprogram|sandbox|landlock)(/|$)') {
            $plan.worker = $true
        }
        if ($path -in @('go.mod', 'go.sum') -or $path -eq 'Dockerfile.egress-proxy' -or $path -match '^(cmd/orcus-egress-proxy|egress|sandbox)(/|$)') {
            $plan.proxy = $true
        }
    }
    if ($plan.compose) {
        $plan.panel = $true
        $plan.runner = $true
    }
    return $plan
}

function Invoke-OrcusUpdate {
    param(
        [Parameter(Mandatory)] [string] $Previous,
        [Parameter(Mandatory)] [string] $Current
    )

    $files = @(git -C (Get-OrcusRoot) diff --name-only $Previous $Current 2>$null)
    if ($LASTEXITCODE -ne 0) {
        throw "Could not calculate the diff from $Previous to $Current."
    }
    $plan = Get-OrcusUpdatePlan $files
    $build = @()
    if ($plan.panel) { $build += 'orcus' }
    if ($plan.runner) { $build += 'orcus-runner' }
    if ($plan.worker) { $build += 'orcus-worker' }
    if ($plan.proxy) { $build += 'orcus-egress-proxy' }

    Set-OrcusEnvValue 'ORCUS_REVISION' $Current
    if (@($build).Count -gt 0) {
        Write-OrcusLog ("HEAD $Previous -> $Current, building " + ($build -join ', ')) 'watcher.log'
        # Build every affected image before touching a running service. A failed
        # image remains pending and is retried on the next poll.
        $buildArguments = @('--profile', 'build-only', 'build') + $build
        Invoke-OrcusCompose $buildArguments -LogName 'watcher-build.log' | Out-Null
    }

    $restart = @()
    if ($plan.compose) {
        $restart = @('postgres', 'orcus-runner', 'orcus')
    }
    else {
        if ($plan.runner -or $plan.worker -or $plan.proxy) { $restart += 'orcus-runner' }
        if ($plan.panel) { $restart += 'orcus' }
    }
    if (@($restart).Count -gt 0) {
        Write-OrcusLog ('Restarting ' + ($restart -join ', ')) 'watcher.log'
        $restartArguments = @('up', '-d', '--no-deps', '--force-recreate') + $restart
        Invoke-OrcusCompose $restartArguments | Out-Null
        $null = Wait-OrcusHealth -TimeoutSeconds 180
    }
    else {
        Write-OrcusLog "HEAD $Previous -> $Current, no image or service changes" 'watcher.log'
    }
    return $plan
}

$lock = New-OrcusLock 'watch'
if (-not $lock) {
    exit 0
}

try {
    $headFile = Join-Path (Get-OrcusStateDir) 'last-head'
    $head = Get-OrcusHead
    if (-not $head) {
        throw 'Git HEAD could not be read.'
    }
    if (-not (Test-Path -LiteralPath $headFile)) {
        Set-Content -LiteralPath $headFile -Value $head -Encoding ASCII
    }
    Write-OrcusLog "Watcher started at $head, interval ${IntervalSeconds}s" 'watcher.log'

    while ($true) {
        Start-Sleep -Seconds $IntervalSeconds
        try {
            $changes = Get-OrcusWorktreeChanges
            if (@($changes).Count -gt 0) {
                Write-OrcusLog 'Skipped update because the worktree has uncommitted changes.' 'watcher.log'
                continue
            }
            $current = Get-OrcusHead
            $previous = (Get-Content -LiteralPath $headFile -Raw).Trim()
            if (-not $current -or $current -eq $previous) {
                continue
            }
            $operationLock = New-OrcusLock 'start'
            if (-not $operationLock) {
                Write-OrcusLog 'Skipped update because another ORCUS start operation is active.' 'watcher.log'
                continue
            }
            try {
                $plan = Invoke-OrcusUpdate -Previous $previous -Current $current
            }
            finally {
                $operationLock.Dispose()
            }
            Set-Content -LiteralPath $headFile -Value $current -Encoding ASCII
            Write-OrcusLog "Update complete at $current" 'watcher.log'
            if ($plan.watcher) {
                Write-OrcusLog 'Watcher scripts changed, starting the updated watcher.' 'watcher.log'
                if ($lock) {
                    $lock.Dispose()
                    $lock = $null
                }
                Start-OrcusWatcher -IntervalSeconds $IntervalSeconds
                exit 0
            }
        }
        catch {
            $details = $_ | Format-List * -Force | Out-String
            Write-OrcusLog ("Update failed, current services were left running: " + $_.Exception.Message + "`n" + $_.ScriptStackTrace + "`n" + $details) 'watcher.log'
        }
    }
}
catch {
    Write-OrcusLog ("Watcher stopped: " + $_.Exception.Message) 'watcher.log'
}
finally {
    if ($lock) { $lock.Dispose() }
}
