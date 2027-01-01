# The whole of run.bat in an unpacked folder on a machine without a graphics card Blender can use. Usage:
# test_package.ps1 FOLDER
# 1. a check that fails goes on to the next device, which passes; the batch follows and is packed
# 2. where no device passes it is still timed, and nothing of the batch is rendered
# 3. Blender dying in the middle of a write (started again by run.bat), Ctrl+C, and the window killed: each gone on
#    with, and the sum is the unbroken one's
$ErrorActionPreference = 'Stop'
$folder = $args[0]
$here = $PSScriptRoot
$env:NOPAUSE = '1'
'{"keep":[16],"scenes":[{"scene":"line","samples":48,"batch":8,"scale":0.125}]}' | Set-Content "$folder\kill.json"
$quick = @('--time-scale', '0.125', '--minutes', '0', '--list', "$folder\kill.json", '--save-every', '0', '--keep-state')
$unchecked = @('--try', 'CPU', '--skip-check') + $quick
function Run($more) { & "$folder\run.bat" @more }
function Show { Get-Content "$folder\results\error.txt", "$folder\results\result.txt" -ErrorAction SilentlyContinue; Get-Content "$folder\log.txt" -Tail 30 }
function Fresh($name) {
    if (Test-Path "$folder\results") { Rename-Item "$folder\results" $name }
    Remove-Item "$folder\results*.zip", "$folder\log.txt" -ErrorAction SilentlyContinue
}

# values of the expected file's own kind: the exact slabs, the first one wrong on purpose
$good = '{"slab-black":{"all":{"value":0.09349076857281574,"se":0.0}}}'
$bad = '{"slab-white":{"all":{"value":0.8836,"se":0.0}},"slab-black":{"all":{"value":0.09349076857281574,"se":0.0}}}'
$good | Set-Content "$folder\good.json"
$bad | Set-Content "$folder\bad.json"

Fresh "x"
Run (@('--try', "HIP,OPTIX,CUDA,CPU=$folder\bad.json,CPU=$folder\good.json") + $quick)
if ($LASTEXITCODE -or !(Test-Path "$folder\results\line\facts.json")) { Show; throw "the fall-through did not reach the batch" }
Get-Content "$folder\results\result.txt"
$check = Get-Content "$folder\results\check.json" -Raw | ConvertFrom-Json
if (!$check.passed -or $check.tries.Count -ne 2 -or $check.tries[0].rows.Count -ne 1 -or $check.tries[0].rows[0].ok) {
    throw "not: the first device failed at its first scene, the second passed"
}
if (!(Test-Path "$folder\results.zip") -or !(Get-ChildItem "$folder\results-line-part*.zip")) { throw "not packed" }
python "$here\pack.py" "$folder" "$folder\joined"
if ($LASTEXITCODE) { exit 1 }
if ((Get-FileHash "$folder\joined\line\groups.npz").Hash -ne (Get-FileHash "$folder\results\line\groups.npz").Hash) { throw "the parts do not give the picture" }
Remove-Item -Recurse "$folder\joined"

Fresh "fell-through"
Run (@('--try', "CPU=$folder\bad.json") + $quick)
if (!$LASTEXITCODE) { Show; throw "a failed check ended without an error" }
if (!(Test-Path "$folder\results\time\time.json") -or (Test-Path "$folder\results\line") -or !(Test-Path "$folder\results.zip")) { Show; throw "not: timed, not rendered, packed" }
Get-Content "$folder\results\result.txt"

Fresh "none-passed"
Run $unchecked
if (!(Test-Path "$folder\results\line\facts.json")) { Show; throw "the unbroken batch did not finish" }
Fresh "unbroken"

$env:CARDRENDER_DIE_AT_WRITE = '3'
$screen = (Run $unchecked) | Out-String
Remove-Item Env:CARDRENDER_DIE_AT_WRITE
$screen
if ($screen -notlike "*Starting it again*" -or !(Test-Path "$folder\results\line\facts.json")) { Show; throw "not: died in a write, started again, finished" }
Copy-Item "$folder\results\line\state.npz" "$folder\died.npz"

# Ctrl+C: nothing is stored on the way (--save-every), so what is there afterwards was stored by the stop
Fresh "died"
$arguments = ($unchecked -join ' ') -replace '--save-every 0', '--save-every 100000'
$p = Start-Process cmd -ArgumentList "/c `"`"$folder\run.bat`" $arguments 2> `"$folder\screen.txt`"`"" -PassThru -WindowStyle Hidden
$wait = [Diagnostics.Stopwatch]::StartNew()
while (!(Select-String -Quiet -Path "$folder\screen.txt" -Pattern "of 48 samples" -ErrorAction SilentlyContinue)) {
    if ($p.HasExited -or $wait.Elapsed.TotalMinutes -gt 10) { Show; throw "no part was rendered" }
    Start-Sleep -Milliseconds 100
}
if (Test-Path "$folder\results\line\state.npz") { throw "the sum was stored before any stop" }
$awake = powercfg /requests | Out-String
python "$here\interrupt.py" $p.Id
if ($LASTEXITCODE) { throw "could not send Ctrl+C" }
while (!(Select-String -Quiet -Path "$folder\results\result.txt" -Pattern "Stopped by Ctrl" -ErrorAction SilentlyContinue)) {
    if ($wait.Elapsed.TotalMinutes -gt 15) { Show; throw "Ctrl+C did not stop it" }
    Start-Sleep 1
}
Start-Sleep 5
if (!$p.HasExited) { taskkill /F /T /PID $p.Id }  # cmd asks "Terminate batch job?"
$awake
if ($awake -notlike "*blender.exe*") { throw "the PC was not kept awake" }
if (!(Test-Path "$folder\results\line\state.npz") -or (Test-Path "$folder\results\line\facts.json")) { Show; throw "not: stopped in the middle with its sum stored" }

# the window closed: everything killed from outside in the middle of the scene
$state = "$folder\results\line\state.npz"
$before = (Get-Item $state).LastWriteTimeUtc
$p = Start-Process cmd -ArgumentList "/c `"`"$folder\run.bat`" $($unchecked -join ' ')`"" -PassThru -NoNewWindow
while (!$p.HasExited -and (Get-Item $state).LastWriteTimeUtc -eq $before) { Start-Sleep -Milliseconds 100 }
if ($p.HasExited) { Show; throw "the batch ended before it could be killed" }
taskkill /F /T /PID $p.Id
$p.WaitForExit()
if (Test-Path "$folder\results\line\facts.json") { throw "killed too late to test anything" }

Run $unchecked
if (!(Test-Path "$folder\results\line\facts.json")) { Show; throw "the resumed batch did not finish" }
Get-Content "$folder\results\result.txt"
$code = @'
import sys, numpy as np
f = sys.argv[1]
a = np.load(f + "\\unbroken\\line\\state.npz")
for other in ("\\died.npz", "\\results\\line\\state.npz"):
    b = np.load(f + other)
    assert sorted(a.files) == sorted(b.files)
    assert a["seeds"].tolist() == b["seeds"].tolist() and len(set(a["seeds"].tolist())) == 6, (a["seeds"], b["seeds"])
    for k in a.files:
        if k.startswith("sum_"):
            assert a[k].any() and np.array_equal(a[k], b[k]), (other, k, np.abs(a[k] - b[k]).max())
for name in ("groups.npz", "16\\groups.npz"):
    x, y = (np.load(f + d + "\\line\\" + name) for d in ("\\unbroken", "\\results"))
    assert all(np.array_equal(x[k], y[k]) for k in x.files), name
print("died, stopped by Ctrl+C, killed and resumed: the sums equal the unbroken ones exactly")
'@
$code | python -I - $folder
if ($LASTEXITCODE) { exit 1 }
