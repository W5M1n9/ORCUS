[CmdletBinding()]
param([int] $Keep = 7)

. (Join-Path $PSScriptRoot 'common.ps1')

if ($Keep -lt 1) { throw '-Keep must be at least 1.' }
if (-not (Test-Path -LiteralPath (Get-OrcusEnvPath))) {
    throw 'No .env file exists. Run bootstrap.ps1 first.'
}

$values = Read-OrcusEnv
$backupRoot = Join-Path (Get-OrcusRoot) 'backups\windows'
$stamp = (Get-Date).ToUniversalTime().ToString('yyyyMMdd-HHmmss')
$backupDir = Join-Path $backupRoot $stamp
New-Item -ItemType Directory -Path $backupDir -Force | Out-Null

try {
    Invoke-OrcusCompose @('up', '-d', 'postgres') | Out-Null

    $sqlPath = Join-Path $backupDir 'postgres.sql'
    $composeArgs = @(Get-OrcusComposeArgs) + @(
        'exec', '-T', 'postgres', 'pg_dump',
        '-U', $values['POSTGRES_USER'], '-d', $values['POSTGRES_DB']
    )
    Push-Location -LiteralPath (Get-OrcusRoot)
    try {
        & docker compose @composeArgs 1> $sqlPath
        if ($LASTEXITCODE -ne 0) { throw "pg_dump failed with exit code $LASTEXITCODE" }
    }
    finally {
        Pop-Location
    }

    $gzipPath = "$sqlPath.gz"
    $input = [System.IO.File]::OpenRead($sqlPath)
    $output = [System.IO.File]::Create($gzipPath)
    try {
        $gzip = [System.IO.Compression.GzipStream]::new(
            $output,
            [System.IO.Compression.CompressionMode]::Compress
        )
        try { $input.CopyTo($gzip) } finally { $gzip.Dispose() }
    }
    finally {
        $input.Dispose()
        $output.Dispose()
    }
    Remove-Item -LiteralPath $sqlPath -Force

    $backupDockerPath = ConvertTo-OrcusDockerPath $backupDir
    foreach ($entry in @(
        @{ Name = 'data'; Volume = $values['ORCUS_DATA_VOLUME'] },
        @{ Name = 'keys'; Volume = $values['ORCUS_KEYS_VOLUME'] }
    )) {
        $archive = "$stamp-$($entry.Name).tar.gz"
        $volumeSpec = "$($entry.Volume):/source:ro"
        $backupSpec = "${backupDockerPath}:/backup"
        Invoke-OrcusDocker @(
            'run', '--rm',
            '-v', $volumeSpec,
            '-v', $backupSpec,
            'postgres:16-alpine',
            'tar', 'czf', "/backup/$archive", '-C', '/source', '.'
        ) | Out-Null
    }

    $manifest = [ordered]@{
        created_at = (Get-Date).ToUniversalTime().ToString('o')
        project = Get-OrcusProjectName
        postgres_volume = $values['ORCUS_PGDATA_VOLUME']
        data_volume = $values['ORCUS_DATA_VOLUME']
        keys_volume = $values['ORCUS_KEYS_VOLUME']
        head = ((git -C (Get-OrcusRoot) rev-parse HEAD 2>$null | Out-String).Trim())
    } | ConvertTo-Json
    $manifest | Set-Content -LiteralPath (Join-Path $backupDir 'manifest.json') -Encoding UTF8

    $all = Get-ChildItem -LiteralPath $backupRoot -Directory | Sort-Object Name -Descending
    $all | Select-Object -Skip $Keep | Remove-Item -Recurse -Force
    Write-OrcusLog "Backup completed at $backupDir" 'backup.log'
    Write-Host "Backup completed: $backupDir"
}
catch {
    Write-OrcusLog ("Backup failed: " + $_.Exception.Message) 'backup.log'
    if (Test-Path -LiteralPath $backupDir) {
        Remove-Item -LiteralPath $backupDir -Recurse -Force
    }
    throw
}
