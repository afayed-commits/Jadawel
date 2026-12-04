# Verify the portable build:
# copy it to a clean folder -> run it -> it must create Jadawel-Data next to
# the executable with a valid seeded project -> close it.
$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
$portable = Get-ChildItem (Join-Path $root 'release') -Filter 'Jadawel-Portable-*.exe' |
  Sort-Object LastWriteTime -Descending | Select-Object -First 1
if (-not $portable) { throw 'portable build not found in release/' }
$portable = $portable.FullName

$dir = Join-Path $env:TEMP ('jadawel-portable-' + [Guid]::NewGuid().ToString('N').Substring(0, 8))
New-Item -ItemType Directory -Path $dir | Out-Null
$exe = Join-Path $dir 'Jadawel-Portable.exe'
Copy-Item $portable $exe

Write-Output "[portable] running $exe"
$proc = Start-Process -FilePath $exe -PassThru
$dataFile = Join-Path $dir 'Jadawel-Data\project.json'
$deadline = (Get-Date).AddSeconds(180)
while ((Get-Date) -lt $deadline -and -not (Test-Path $dataFile)) { Start-Sleep -Seconds 2 }

$window = Get-Process Jadawel -ErrorAction SilentlyContinue |
  Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
Write-Output "[portable] window title: $($window.MainWindowTitle)"

Get-Process -Name 'Jadawel' -ErrorAction SilentlyContinue | Stop-Process -Force
Start-Sleep -Seconds 2

$exists = Test-Path $dataFile
$size = if ($exists) { (Get-Item $dataFile).Length } else { 0 }
Write-Output "[portable] data file: $dataFile"
Write-Output "[portable] exists=$exists size=$size"

if (-not $exists -or $size -le 1000) { throw 'portable build did not create valid local data' }

$project = Get-Content $dataFile -Raw | ConvertFrom-Json
Write-Output "[portable] classes=$($project.classes.Count) lessons=$($project.lessons.Count) placements=$($project.placements.Count)"
if ($project.classes.Count -ne 6 -or $project.placements.Count -ne 186) {
  throw 'portable seeded project is incomplete'
}
if (-not $window -or [string]::IsNullOrWhiteSpace($window.MainWindowTitle)) {
  throw 'portable app window did not appear'
}

Write-Output '[portable] ALL CHECKS PASSED'
