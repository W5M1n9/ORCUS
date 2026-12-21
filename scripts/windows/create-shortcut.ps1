[CmdletBinding()]
param()

. (Join-Path $PSScriptRoot 'common.ps1')

$desktop = [Environment]::GetFolderPath('Desktop')
if (-not $desktop) {
    throw 'Windows Desktop folder could not be located.'
}
$shortcutPath = Join-Path $desktop 'ORCUS.lnk'
$powershell = (Get-Command powershell.exe -ErrorAction Stop).Source
$startScript = Join-Path $PSScriptRoot 'start.ps1'
$arguments = '-NoLogo -NoProfile -ExecutionPolicy Bypass -File "{0}"' -f $startScript

$shell = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut($shortcutPath)
$shortcut.TargetPath = $powershell
$shortcut.Arguments = $arguments
$shortcut.WorkingDirectory = Get-OrcusRoot
$shortcut.Description = 'Start ORCUS Docker Desktop sandbox'
$shortcut.IconLocation = "$powershell,0"
$shortcut.Save()

Write-OrcusLog "Desktop shortcut created at $shortcutPath" 'bootstrap.log'
Write-Host "Shortcut created: $shortcutPath"
