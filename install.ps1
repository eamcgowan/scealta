# Scealta installer for Windows.
#   Right-click Start → "Terminal" (or PowerShell), then paste:
#   irm https://github.com/REPO/releases/latest/download/install.ps1 | iex
$ErrorActionPreference = 'Stop'
$Repo = if ($env:SCEALTA_REPO) { $env:SCEALTA_REPO } else { 'YOUR-GITHUB-NAME/scealta' }   # ← set to where Scealta is published
$Dest = Join-Path $env:LOCALAPPDATA 'Scealta'

Write-Host '==> Downloading Scealta…' -ForegroundColor Green
$zip = Join-Path $env:TEMP 'scealta.zip'
Invoke-WebRequest "https://github.com/$Repo/releases/latest/download/scealta-windows-x64.zip" -OutFile $zip -UseBasicParsing
$tmp = Join-Path $env:TEMP 'scealta-unzip'
if (Test-Path $tmp) { Remove-Item $tmp -Recurse -Force }
Expand-Archive $zip -DestinationPath $tmp
New-Item -ItemType Directory -Force -Path $Dest | Out-Null
Copy-Item "$tmp\Scealta\*" $Dest -Force
Move-Item -Force "$Dest\scealta-windows-x64.exe" "$Dest\Scealta.exe"
Unblock-File "$Dest\Scealta.exe"

# Start-menu and desktop shortcuts
$shell = New-Object -ComObject WScript.Shell
foreach ($dir in @([Environment]::GetFolderPath('Programs'), [Environment]::GetFolderPath('Desktop'))) {
  $lnk = $shell.CreateShortcut((Join-Path $dir 'Scealta.lnk'))
  $lnk.TargetPath = "$Dest\Scealta.exe"
  $lnk.WorkingDirectory = $Dest
  $lnk.Description = 'Your book club'
  $lnk.Save()
}

Write-Host "==> Installed! There's a Scealta icon on your desktop." -ForegroundColor Green
Write-Host '==> Starting Scealta — your browser will open in a moment.' -ForegroundColor Green
Start-Process "$Dest\Scealta.exe"
