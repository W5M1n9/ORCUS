[CmdletBinding()]
param()

. (Join-Path $PSScriptRoot 'common.ps1')

function Write-OrcusStartStep {
    param([Parameter(Mandatory)] [string] $Text)
    Write-Host $Text
    Write-OrcusLog $Text 'start.log'
}

$marker = Join-Path (Get-OrcusStateDir) 'initialized.json'
if (-not (Test-Path -LiteralPath (Get-OrcusEnvPath)) -or -not (Test-Path -LiteralPath $marker)) {
    & (Join-Path $PSScriptRoot 'bootstrap.ps1') -OpenBrowser
    exit $LASTEXITCODE
}

$lock = New-OrcusLock 'start'
if (-not $lock) {
    Write-Host 'ORCUS is already starting.'
    exit 0
}

try {
    Set-Location -LiteralPath (Get-OrcusRoot)
    Write-OrcusStartStep 'Docker ready'
    Test-OrcusToolchain

    Write-OrcusStartStep 'Starting'
    Invoke-OrcusCompose @('up', '-d', 'postgres', 'orcus-runner', 'orcus') | Out-Null

    Write-OrcusStartStep 'Waiting'
    $healthUri = Wait-OrcusHealth
    Start-OrcusWatcher
    Write-OrcusStartStep 'Ready'
    Open-OrcusBrowser $healthUri.Replace('/api/health', '/')
}
catch {
    Write-OrcusLog ("Start failed: " + $_.Exception.Message) 'start.log'
    Write-Host ("Start failed: " + $_.Exception.Message) -ForegroundColor Red
    exit 1
}
finally {
    if ($lock) { $lock.Dispose() }
}
