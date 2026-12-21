[CmdletBinding()]
param(
    [switch] $OpenBrowser,
    [switch] $SkipShortcut
)

. (Join-Path $PSScriptRoot 'common.ps1')

function Write-OrcusStep {
    param([Parameter(Mandatory)] [string] $Text)
    Write-Host $Text
    Write-OrcusLog $Text 'bootstrap.log'
}

function Set-OrcusDefaultEnv {
    $envPath = Get-OrcusEnvPath
    if (-not (Test-Path -LiteralPath $envPath)) {
        New-Item -ItemType File -Path $envPath -Force | Out-Null
    }

    $values = Read-OrcusEnv
    $project = if ($values.ContainsKey('COMPOSE_PROJECT_NAME') -and $values['COMPOSE_PROJECT_NAME']) {
        $values['COMPOSE_PROJECT_NAME']
    }
    else {
        $leaf = (Split-Path (Get-OrcusRoot) -Leaf).ToLowerInvariant() -replace '[^a-z0-9_-]', '-'
        $leaf = $leaf.Trim('-')
        if (-not $leaf) { $leaf = 'orcus' }
        "orcus-$leaf-$(New-OrcusRandomHex -Bytes 4)"
    }
    Set-OrcusEnvValue 'COMPOSE_PROJECT_NAME' $project
    Set-OrcusEnvValue 'ORCUS_PROJECT_NAME' $project

    $values = Read-OrcusEnv
    $defaults = @{
        POSTGRES_USER = 'orcus'
        POSTGRES_DB = 'orcus'
        ORCUS_HOST_PORT = '17887'
        ORCUS_BIND_ADDR = '127.0.0.1'
        ORCUS_SANDBOX = 'required'
        ORCUS_STATEFUL_GUARD = 'on'
        ORCUS_TASK_NET_PREFIX = "$project-task-"
        ORCUS_RUNNER_NET = "$project-runner"
        ORCUS_EGRESS_NET = "$project-egress"
        ORCUS_CAPTURE_NET = "$project-capture"
        ORCUS_DATA_VOLUME = "$project-data"
        ORCUS_KEYS_VOLUME = "$project-keys"
        ORCUS_SKILLS_VOLUME = "$project-skills"
        ORCUS_PGDATA_VOLUME = "$project-pgdata"
        ORCUS_PANEL_IMAGE = "$project-panel:local"
        ORCUS_RUNNER_IMAGE = "$project-runner:local"
        ORCUS_WORKER_IMAGE = "$project-worker:local"
        ORCUS_EGRESS_PROXY_IMAGE = "$project-egress-proxy:local"
        ORCUS_GOPROXY = 'https://goproxy.cn,direct'
        ORCUS_REVISION = ((git -C (Get-OrcusRoot) rev-parse HEAD 2>$null | Out-String).Trim())
    }
    foreach ($name in $defaults.Keys) {
        if (-not $values.ContainsKey($name) -or -not $values[$name]) {
            Set-OrcusEnvValue $name ([string]$defaults[$name])
        }
    }

    $values = Read-OrcusEnv
    if (-not $values.ContainsKey('POSTGRES_PASSWORD') -or -not $values['POSTGRES_PASSWORD']) {
        Set-OrcusEnvValue 'POSTGRES_PASSWORD' (New-OrcusRandomHex -Bytes 24)
    }
    if (-not $values.ContainsKey('ORCUS_RUNNER_TOKEN') -or -not $values['ORCUS_RUNNER_TOKEN']) {
        Set-OrcusEnvValue 'ORCUS_RUNNER_TOKEN' (New-OrcusRandomHex -Bytes 32)
    }
}

$lock = New-OrcusLock 'start'
if (-not $lock) {
    Write-Host 'ORCUS is already starting.'
    exit 0
}

try {
    Set-Location -LiteralPath (Get-OrcusRoot)
    Write-OrcusStep 'Docker ready check'
    Set-OrcusDefaultEnv
    Test-OrcusToolchain

    $values = Read-OrcusEnv
    Write-OrcusStep 'Creating persistent Docker volumes'
    foreach ($name in @('ORCUS_DATA_VOLUME', 'ORCUS_KEYS_VOLUME', 'ORCUS_SKILLS_VOLUME', 'ORCUS_PGDATA_VOLUME')) {
        Invoke-OrcusDocker @('volume', 'create', $values[$name]) | Out-Null
    }

    $dataMount = (& docker volume inspect --format '{{.Mountpoint}}' $values['ORCUS_DATA_VOLUME'] 2>$null | Out-String).Trim()
    $keysMount = (& docker volume inspect --format '{{.Mountpoint}}' $values['ORCUS_KEYS_VOLUME'] 2>$null | Out-String).Trim()
    $skillsMount = (& docker volume inspect --format '{{.Mountpoint}}' $values['ORCUS_SKILLS_VOLUME'] 2>$null | Out-String).Trim()
    $pgMount = (& docker volume inspect --format '{{.Mountpoint}}' $values['ORCUS_PGDATA_VOLUME'] 2>$null | Out-String).Trim()
    if (-not $dataMount -or -not $keysMount -or -not $skillsMount -or -not $pgMount) {
        throw 'Docker volume mountpoints could not be read.'
    }
    Set-OrcusEnvValue 'ORCUS_HOST_WORKSPACE_ROOT' ((ConvertTo-OrcusDockerPath $dataMount) + '/tasks')
    Set-OrcusEnvValue 'ORCUS_HOST_AUDIT_ROOT' ((ConvertTo-OrcusDockerPath $dataMount) + '/egress-audit')
    Set-OrcusEnvValue 'ORCUS_HOST_KEYS_ROOT' (ConvertTo-OrcusDockerPath $keysMount)
    Write-OrcusLog "Volume mountpoints data=$dataMount keys=$keysMount skills=$skillsMount pgdata=$pgMount" 'bootstrap.log'

    Write-OrcusStep 'Validating Compose configuration'
    Invoke-OrcusCompose @('config', '--quiet') | Out-Null

    Write-OrcusStep 'Building ORCUS images'
    Invoke-OrcusCompose @('--profile', 'build-only', 'build', 'orcus', 'orcus-runner', 'orcus-worker', 'orcus-egress-proxy') -LogName 'bootstrap-build.log' | Out-Null

    Write-OrcusStep 'Seeding skills volume'
    $panelImage = $values['ORCUS_PANEL_IMAGE']
    $seedCommand = 'if ! find /target -mindepth 1 -print -quit | grep -q .; then cp -a /app/skills/. /target/; fi'
    Invoke-OrcusDocker @(
        'run', '--rm', '--entrypoint', '/bin/sh',
        '-v', "$($values['ORCUS_SKILLS_VOLUME']):/target",
        $panelImage, '-c', $seedCommand
    ) | Out-Null

    Write-OrcusStep 'Starting services'
    Invoke-OrcusCompose @('up', '-d', 'postgres', 'orcus-runner', 'orcus') | Out-Null

    Write-OrcusStep 'Waiting for ORCUS'
    $healthUri = Wait-OrcusHealth
    if (-not $SkipShortcut) {
        & (Join-Path $PSScriptRoot 'create-shortcut.ps1')
    }
    $head = (git -C (Get-OrcusRoot) rev-parse HEAD 2>$null | Out-String).Trim()
    $marker = @{
        project = Get-OrcusProjectName
        head = $head
        initialized_at = (Get-Date).ToUniversalTime().ToString('o')
        health = $healthUri
    } | ConvertTo-Json
    $marker | Set-Content -LiteralPath (Join-Path (Get-OrcusStateDir) 'initialized.json') -Encoding UTF8

    Start-OrcusWatcher
    Write-OrcusStep 'Ready'
    if ($OpenBrowser) {
        Open-OrcusBrowser $healthUri.Replace('/api/health', '/')
    }
}
catch {
    Write-OrcusLog ("Bootstrap failed: " + $_.Exception.Message) 'bootstrap.log'
    Write-Host ("Bootstrap failed: " + $_.Exception.Message) -ForegroundColor Red
    exit 1
}
finally {
    if ($lock) { $lock.Dispose() }
}
