# Blender, portable, from blender.org into this folder: once. Nothing is installed; no administrator rights.
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
if (Test-Path blender\ready.txt) { exit 0 }
try {
    $m = (Get-Content data\manifest.json -Raw | ConvertFrom-Json).blender
    Write-Host "Downloading Blender from blender.org (about 400 MB, once) ..."
    $good = $false
    foreach ($try in 1..3) {
        if ((Test-Path blender.zip) -and (Get-FileHash blender.zip -Algorithm SHA256).Hash -eq $m.sha256) { $good = $true; break }
        # the first try goes on with a half download; a damaged one is started afresh
        if ($try -gt 1) { Remove-Item blender.zip -ErrorAction SilentlyContinue }
        & $env:SystemRoot\System32\curl.exe -L --fail -C - -o blender.zip $m.url
        if ((Test-Path blender.zip) -and (Get-FileHash blender.zip -Algorithm SHA256).Hash -eq $m.sha256) { $good = $true; break }
        Write-Host "The download is incomplete or damaged; trying again ..."
    }
    if (!$good) { throw "Blender could not be downloaded whole. Check the internet connection and double-click run.bat again." }
    Write-Host "Unpacking (a few minutes) ..."
    Remove-Item blender, unpacked -Recurse -Force -ErrorAction SilentlyContinue
    New-Item -ItemType Directory unpacked | Out-Null
    & $env:SystemRoot\System32\tar.exe -xf blender.zip -C unpacked
    if ($LASTEXITCODE) { throw "Blender could not be unpacked. Is there room on the disk?" }
    Move-Item (Get-ChildItem unpacked -Directory)[0].FullName blender
    Remove-Item unpacked -Recurse
    New-Item -ItemType Directory -Force blender\portable | Out-Null
    # the bounce limit raised as on GitHub (cardrender-cycles.yml)
    $p = Get-ChildItem blender -Recurse -Filter properties.py | Where-Object FullName -like "*addons_core*cycles*"
    $text = Get-Content $p.FullName -Raw
    $at = $text.IndexOf("class CyclesRenderSettings")
    $tail = $text.Substring($at).Replace("min=0, max=1024,", "min=0, max=65536,")
    if ($tail -notlike "*max=65536*") { throw "Blender is not the expected one (bounce limit)." }
    [IO.File]::WriteAllText($p.FullName, $text.Substring(0, $at) + $tail)
    Remove-Item blender.zip
    Set-Content blender\ready.txt ok
} catch {
    Write-Host "STOPPED. $($_.Exception.Message)"
    exit 1
}
