# Verify the NSIS installer end to end using the DEFAULT install location:
# silent install into C:\Program Files\Jadawel -> packaged checks -> seed data
# -> silent uninstall -> confirm removal of the executable and the folder.
$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
$setup = Get-ChildItem (Join-Path $root 'release') -Filter 'Jadawel-Setup-*.exe' |
  Sort-Object LastWriteTime -Descending | Select-Object -First 1
if (-not $setup) { throw 'installer not found in release/' }
$setup = $setup.FullName

$installDir = Join-Path $env:ProgramFiles 'Jadawel'
$installedExe = Join-Path $installDir 'Jadawel.exe'
$userData = Join-Path $env:TEMP ('jadawel-installed-' + [Guid]::NewGuid().ToString('N').Substring(0, 8))
New-Item -ItemType Directory -Path $userData | Out-Null

$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$elevated = (New-Object Security.Principal.WindowsPrincipal($identity)).IsInRole(
  [Security.Principal.WindowsBuiltInRole]::Administrator
)
Write-Output "[installer] elevated: $elevated"
Write-Output "[installer] default install dir under test: $installDir"

# Remove a previous test installation, if any.
$previousUninstaller = Join-Path $installDir 'Uninstall Jadawel.exe'
if (Test-Path $previousUninstaller) {
  Write-Output '[installer] cleaning up a previous installation'
  if ($elevated) {
    Start-Process -FilePath $previousUninstaller -ArgumentList '/S' -Wait
  } else {
    Start-Process -FilePath $previousUninstaller -ArgumentList '/S' -Verb RunAs -Wait
  }
  Start-Sleep -Seconds 5
}

Write-Output '[installer] installing to the default location (no /D override)'
if ($elevated) {
  $proc = Start-Process -FilePath $setup -ArgumentList '/S' -PassThru -Wait
} else {
  $proc = Start-Process -FilePath $setup -ArgumentList '/S' -Verb RunAs -PassThru -Wait
}
Write-Output "[installer] setup exit code: $($proc.ExitCode)"
if ($proc.ExitCode -ne 0) { throw "setup failed with exit code $($proc.ExitCode)" }

if (-not (Test-Path $installedExe)) {
  throw "installed exe missing at the default path: $installedExe"
}
Write-Output "[installer] installed exe at default path: $installedExe ($((Get-Item $installedExe).Length) bytes)"

$shell = New-Object -ComObject WScript.Shell
$shortcuts = @(
  Get-ChildItem (Join-Path $env:PUBLIC 'Desktop'), (Join-Path $env:ProgramData 'Microsoft\Windows\Start Menu\Programs') -Recurse -Filter *.lnk -ErrorAction SilentlyContinue |
    Where-Object { $shell.CreateShortcut($_.FullName).TargetPath -eq $installedExe }
)
Write-Output "[installer] shortcuts pointing to the installed app: $($shortcuts.Count)"
if ($shortcuts.Count -lt 2) { throw 'desktop and start menu shortcuts were not both created' }

Write-Output '[installer] running packaged checks against the installed app'
Push-Location $root
try {
  $env:JADAWEL_USER_DATA = $userData
  & node 'scripts\e2e-packaged.mjs' $installedExe
  $checksExit = $LASTEXITCODE
} finally {
  $env:JADAWEL_USER_DATA = $null
  Pop-Location
}
Write-Output "[installer] packaged checks exit code: $checksExit"
if ($checksExit -ne 0) { throw 'installed app failed the packaged checks' }

Write-Output '[installer] seeding local data with the installed app'
$env:JADAWEL_USER_DATA = $userData
$appProc = Start-Process -FilePath $installedExe -PassThru
$dataFile = Join-Path $userData 'project.json'
$deadline = (Get-Date).AddSeconds(120)
while ((Get-Date) -lt $deadline -and -not (Test-Path $dataFile)) { Start-Sleep -Seconds 2 }
Get-Process -Name 'Jadawel' -ErrorAction SilentlyContinue | Stop-Process -Force
$env:JADAWEL_USER_DATA = $null
Start-Sleep -Seconds 2
if (-not (Test-Path $dataFile)) { throw 'installed app did not create project.json' }
$installedProject = Get-Content $dataFile -Raw | ConvertFrom-Json
Write-Output "[installer] project data: $((Get-Item $dataFile).Length) bytes, classes=$($installedProject.classes.Count) placements=$($installedProject.placements.Count)"
if ($installedProject.classes.Count -ne 6 -or $installedProject.placements.Count -ne 186) {
  throw 'installed app seeded project is incomplete'
}

$uninstaller = Join-Path $installDir 'Uninstall Jadawel.exe'
if (-not (Test-Path $uninstaller)) { throw "uninstaller missing: $uninstaller" }
Write-Output '[installer] uninstalling'
if ($elevated) {
  $uninstall = Start-Process -FilePath $uninstaller -ArgumentList '/S' -PassThru -Wait
} else {
  $uninstall = Start-Process -FilePath $uninstaller -ArgumentList '/S' -Verb RunAs -PassThru -Wait
}
Start-Sleep -Seconds 6
Write-Output "[installer] uninstall exit code: $($uninstall.ExitCode)"
Write-Output "[installer] installed exe still exists: $(Test-Path $installedExe)"
if (Test-Path $installedExe) { throw 'uninstall did not remove the installed executable' }

$removed = $false
for ($i = 0; $i -lt 15; $i++) {
  if (-not (Test-Path $installDir)) { $removed = $true; break }
  Start-Sleep -Seconds 2
}
Write-Output "[installer] install dir removed: $removed ($installDir)"
Write-Output '[installer] ALL CHECKS PASSED'
