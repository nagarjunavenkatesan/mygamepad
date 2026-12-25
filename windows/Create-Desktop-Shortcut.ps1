# Creates a "My Game Pad" shortcut on your Windows Desktop
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$exe = Join-Path $root 'MyGamePad.exe'
$bat = Join-Path $root 'Start-MyGamePad.bat'
$target = if (Test-Path $exe) { $exe } else { $bat }

$desktop = [Environment]::GetFolderPath('Desktop')
$shortcutPath = Join-Path $desktop 'My Game Pad.lnk'

$shell = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut($shortcutPath)
$shortcut.TargetPath = $target
$shortcut.WorkingDirectory = $root
$shortcut.Description = 'My Game Pad - Wireless, Bluetooth & USB PC Receiver'
$shortcut.Save()

Write-Host "Shortcut created: $shortcutPath" -ForegroundColor Green
