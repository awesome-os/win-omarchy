# SPDX-License-Identifier: BSD-3-Clause
# Win-Omarchy 1-Click Windows 11 Installer
# Usage: irm https://raw.githubusercontent.com/awesome-os/win-omarchy/main/install.ps1 | iex
$ErrorActionPreference = 'Stop'

$InstallDir = Join-Path $env:LOCALAPPDATA 'WinOmarchy'
$ZipUrl     = 'https://github.com/awesome-os/win-omarchy/releases/latest/download/win-omarchy-win64.zip'
$ZipPath    = Join-Path $env:TEMP 'win-omarchy-win64.zip'

Write-Host '[win-omarchy] Installing AwesomeOs Win-Omarchy (< 400 KB) ...' -ForegroundColor Cyan
New-Item -ItemType Directory -Force -Path $InstallDir | Out-Null

Invoke-WebRequest -Uri $ZipUrl -OutFile $ZipPath -UseBasicParsing
Expand-Archive -Path $ZipPath -DestinationPath $InstallDir -Force
Remove-Item -Force $ZipPath -ErrorAction SilentlyContinue

# Verify VirtIO Bus via lo-win64.exe
$LoExe = Join-Path $InstallDir 'lo-win64.exe'
if (Test-Path $LoExe) {
  & $LoExe --dir=$InstallDir --bus
}

# Create Desktop shortcut
try {
  $Desktop = [Environment]::GetFolderPath('Desktop')
  $Shell = New-Object -ComObject WScript.Shell
  $Lnk = $Shell.CreateShortcut((Join-Path $Desktop 'Win-Omarchy.lnk'))
  $Lnk.TargetPath = Join-Path $InstallDir 'Launch-Win-Omarchy.cmd'
  $Lnk.WorkingDirectory = $InstallDir
  $Lnk.Description = 'AwesomeOs Win-Omarchy Desktop'
  $Lnk.Save()
  Write-Host "[win-omarchy] Desktop shortcut created: $Desktop\Win-Omarchy.lnk" -ForegroundColor Green
} catch {
  Write-Host '[win-omarchy] Skipping shortcut creation (non-interactive shell).'
}

Write-Host "[win-omarchy] Installed to $InstallDir" -ForegroundColor Green
Write-Host "[win-omarchy] Launch anytime: $InstallDir\Launch-Win-Omarchy.cmd" -ForegroundColor Cyan

# Launch Win-Omarchy Desktop immediately
$DispExe = Join-Path $InstallDir 'b8g-display-win32.exe'
if (Test-Path $DispExe) {
  Start-Process -FilePath $DispExe -WorkingDirectory $InstallDir
}
