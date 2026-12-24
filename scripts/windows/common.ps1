Set-StrictMode -Version Latest

$script:OrcusRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$script:OrcusStateDir = Join-Path $script:OrcusRoot '.orcus\windows'

function Get-OrcusRoot {
    return $script:OrcusRoot
}

function Get-OrcusStateDir {
    if (-not (Test-Path -LiteralPath $script:OrcusStateDir)) {
        New-Item -ItemType Directory -Path $script:OrcusStateDir -Force | Out-Null
    }
    return $script:OrcusStateDir
}

function Get-OrcusEnvPath {
    return (Join-Path $script:OrcusRoot '.env')
}

function Write-OrcusLog {
    param(
        [Parameter(Mandatory)] [string] $Message,
        [string] $LogName = 'windows.log'
    )

    $state = Get-OrcusStateDir
    $path = Join-Path $state $LogName
    $line = '{0:u} {1}' -f (Get-Date), $Message
    Add-Content -LiteralPath $path -Value $line -Encoding UTF8
}

function New-OrcusLock {
    param([Parameter(Mandatory)] [ValidateSet('start', 'watch')] [string] $Name)

    $state = Get-OrcusStateDir
    $path = Join-Path $state "$Name.lock"
    try {
        $stream = [System.IO.File]::Open(
            $path,
            [System.IO.FileMode]::OpenOrCreate,
            [System.IO.FileAccess]::ReadWrite,
            [System.IO.FileShare]::None
        )
        $stream.SetLength(0)
        $bytes = [System.Text.Encoding]::UTF8.GetBytes("$PID`r`n")
        $stream.Write($bytes, 0, $bytes.Length)
        $stream.Flush()
        return $stream
    }
    catch [System.IO.IOException] {
        return $null
    }
}

function Read-OrcusEnv {
    $values = @{}
    $path = Get-OrcusEnvPath
    if (-not (Test-Path -LiteralPath $path)) {
        return $values
    }
    foreach ($line in (Get-Content -LiteralPath $path)) {
        if ($line -match '^\s*([A-Za-z_][A-Za-z0-9_]*)=(.*)$') {
            $value = $Matches[2]
            if ($value.Length -ge 2 -and $value.StartsWith('"') -and $value.EndsWith('"')) {
                $value = $value.Substring(1, $value.Length - 2)
            }
            $values[$Matches[1]] = $value
        }
    }
    return $values
}

function Set-OrcusEnvValue {
    param(
        [Parameter(Mandatory)] [string] $Name,
        [Parameter(Mandatory)] [AllowEmptyString()] [string] $Value
    )

    $path = Get-OrcusEnvPath
    $lines = @()
    if (Test-Path -LiteralPath $path) {
        $lines = @(Get-Content -LiteralPath $path)
    }
    $pattern = '^\s*' + [regex]::Escape($Name) + '='
    $replacement = "$Name=$Value"
    $found = $false
    for ($i = 0; $i -lt $lines.Count; $i++) {
        if ($lines[$i] -match $pattern) {
            $lines[$i] = $replacement
            $found = $true
        }
    }
    if (-not $found) {
        if ($lines.Count -gt 0 -and $lines[$lines.Count - 1] -ne '') {
            $lines += ''
        }
        $lines += $replacement
    }
    $text = ($lines -join "`r`n") + "`r`n"
    [System.IO.File]::WriteAllText($path, $text, [System.Text.UTF8Encoding]::new($false))
}

function New-OrcusRandomHex {
    param([int] $Bytes = 24)

    $buffer = [byte[]]::new($Bytes)
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    try {
        $rng.GetBytes($buffer)
    }
    finally {
        $rng.Dispose()
    }
    return ([BitConverter]::ToString($buffer).Replace('-', '')).ToLowerInvariant()
}

function ConvertTo-OrcusDockerPath {
    param([Parameter(Mandatory)] [string] $Path)

    return ($Path -replace '\\', '/').TrimEnd('/')
}

function Get-OrcusProjectName {
    $envValues = Read-OrcusEnv
    if ($envValues.ContainsKey('COMPOSE_PROJECT_NAME') -and $envValues['COMPOSE_PROJECT_NAME']) {
        return $envValues['COMPOSE_PROJECT_NAME']
    }
    if ($envValues.ContainsKey('ORCUS_PROJECT_NAME') -and $envValues['ORCUS_PROJECT_NAME']) {
        return $envValues['ORCUS_PROJECT_NAME']
    }
    throw 'COMPOSE_PROJECT_NAME is missing from .env. Run bootstrap.ps1 first.'
}

function Get-OrcusComposeArgs {
    return @(
        '--project-name', (Get-OrcusProjectName),
        '--file', (Join-Path $script:OrcusRoot 'docker-compose.yml'),
        '--file', (Join-Path $script:OrcusRoot 'docker-compose.desktop.yml')
    )
}

function Invoke-OrcusCompose {
    param(
        [Parameter(Mandatory)] [string[]] $Arguments,
        [string] $LogName,
        [switch] $AllowFailure
    )

    $old = Get-Location
    try {
        Set-Location -LiteralPath $script:OrcusRoot
        $composeArgs = @(Get-OrcusComposeArgs) + @($Arguments)
        if ($LogName) {
            $logPath = Join-Path (Get-OrcusStateDir) $LogName
            & docker compose @composeArgs *> $logPath
        }
        else {
            & docker compose @composeArgs
        }
        $code = $LASTEXITCODE
    }
    finally {
        Set-Location $old
    }
    if (-not $AllowFailure -and $code -ne 0) {
        throw "docker compose failed with exit code $code"
    }
    return $code
}

function Invoke-OrcusDocker {
    param(
        [Parameter(Mandatory)] [string[]] $Arguments,
        [switch] $AllowFailure
    )

    & docker @Arguments
    $code = $LASTEXITCODE
    if (-not $AllowFailure -and $code -ne 0) {
        throw "docker failed with exit code $code"
    }
    return $code
}

function Get-OrcusDockerDesktopPath {
    $candidates = @(
        (Join-Path $env:ProgramFiles 'Docker\Docker\Docker Desktop.exe'),
        (Join-Path ${env:ProgramFiles(x86)} 'Docker\Docker\Docker Desktop.exe')
    )
    $docker = Get-Command docker.exe -ErrorAction SilentlyContinue
    if ($docker -and $docker.Source) {
        $dockerRoot = Split-Path (Split-Path (Split-Path $docker.Source -Parent) -Parent) -Parent
        $candidates += (Join-Path $dockerRoot 'Docker Desktop.exe')
    }
    return @($candidates | Where-Object { $_ -and (Test-Path -LiteralPath $_) } | Select-Object -Unique)
}

function Wait-OrcusDocker {
    param([int] $TimeoutSeconds = 180)

    if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
        throw 'docker.exe is not on PATH.'
    }

    $info = & docker info --format '{{.OSType}}' 2>$null
    if ($LASTEXITCODE -ne 0) {
        $candidates = @(Get-OrcusDockerDesktopPath)
        if ($candidates.Count -gt 0) {
            Start-Process -FilePath $candidates[0] | Out-Null
        }
    }

    $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
    do {
        $info = (& docker info --format '{{.OSType}}' 2>$null | Out-String).Trim()
        if ($LASTEXITCODE -eq 0 -and $info -eq 'linux') {
            return
        }
        Start-Sleep -Seconds 2
    } while ((Get-Date) -lt $deadline)
    throw 'Docker Desktop Linux Engine did not become ready before the timeout.'
}

function Test-OrcusToolchain {
    Wait-OrcusDocker
    $composeVersion = (& docker compose version 2>$null | Out-String).Trim()
    if ($LASTEXITCODE -ne 0) {
        throw 'Docker Compose v2 is not available.'
    }
    $composeShort = (& docker compose version --short 2>$null | Out-String).Trim().TrimStart('v')
    try {
        if ([version]$composeShort -lt [version]'2.24.0') {
            throw "Compose $composeShort is too old for the Desktop volume overlay. Compose 2.24 or newer is required."
        }
    }
    catch [System.Management.Automation.RuntimeException] {
        throw
    }
    catch {
        throw "Could not parse the Docker Compose version: $composeShort"
    }
    $buildxVersion = (& docker buildx version 2>$null | Out-String).Trim()
    if ($LASTEXITCODE -ne 0) {
        throw 'Docker Buildx is not available.'
    }
    $dockerVersion = (& docker version --format '{{.Server.Version}}' 2>$null | Out-String).Trim()
    if ($LASTEXITCODE -ne 0 -or -not $dockerVersion) {
        throw 'Docker Engine version could not be read.'
    }
    Write-OrcusLog "Docker ready, Engine $dockerVersion, $composeVersion, $buildxVersion" 'bootstrap.log'
}

function Wait-OrcusHealth {
    param([int] $TimeoutSeconds = 180)

    $envValues = Read-OrcusEnv
    $port = if ($envValues.ContainsKey('ORCUS_HOST_PORT') -and $envValues['ORCUS_HOST_PORT']) { $envValues['ORCUS_HOST_PORT'] } else { '17887' }
    $address = if ($envValues.ContainsKey('ORCUS_BIND_ADDR') -and $envValues['ORCUS_BIND_ADDR']) { $envValues['ORCUS_BIND_ADDR'] } else { '127.0.0.1' }
    $uri = "http://$address`:$port/api/health"
    $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
    do {
        try {
            $response = Invoke-WebRequest -Uri $uri -UseBasicParsing -TimeoutSec 5
            if ($response.StatusCode -eq 200 -and $response.Content -match '"ok"\s*:\s*true') {
                return $uri
            }
        }
        catch {
        }
        Start-Sleep -Seconds 2
    } while ((Get-Date) -lt $deadline)
    throw "ORCUS health endpoint did not become ready: $uri"
}

function Start-OrcusWatcher {
    param([int] $IntervalSeconds = 30)

    $scriptPath = Join-Path $PSScriptRoot 'watch.ps1'
    Start-Process -FilePath 'powershell.exe' -WindowStyle Hidden -ArgumentList @(
        '-NoLogo', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', $scriptPath,
        '-IntervalSeconds', [string]$IntervalSeconds
    ) | Out-Null
}

function Open-OrcusBrowser {
    param([Parameter(Mandatory)] [string] $Uri)

    $edge = Get-Command 'msedge.exe' -ErrorAction SilentlyContinue
    if ($edge) {
        Start-Process -FilePath $edge.Source -ArgumentList @('--new-tab', $Uri) | Out-Null
        return
    }
    $edgePath = Join-Path ${env:ProgramFiles(x86)} 'Microsoft\Edge\Application\msedge.exe'
    if (Test-Path -LiteralPath $edgePath) {
        Start-Process -FilePath $edgePath -ArgumentList @('--new-tab', $Uri) | Out-Null
        return
    }
    Start-Process -FilePath $Uri | Out-Null
}
