# Batch in an unpacked folder, on the processor: broken in the middle of a write, killed from outside, gone on with;
# the sum must be the unbroken one's. Usage: test_package.ps1 FOLDER
$ErrorActionPreference = 'Stop'
$folder = $args[0]
$env:NOPAUSE = '1'
'{"keep":[16],"scenes":[{"scene":"line","samples":48,"batch":8,"scale":0.125}]}' | Set-Content "$folder\kill.json"
$run = "`"$folder\batch.bat`" --device CPU --skip-check --list `"$folder\kill.json`""
function Batch { & "$folder\batch.bat" --device CPU --skip-check --list "$folder\kill.json" }
function Show { if (Test-Path "$folder\results\error.txt") { Get-Content "$folder\results\error.txt"; Get-Content "$folder\log-batch.txt" -Tail 30 } }

Batch
if (!(Test-Path "$folder\results\line\facts.json")) { Show; throw "the unbroken batch did not finish" }
Rename-Item "$folder\results" "unbroken"

$env:CARDRENDER_DIE_AT_WRITE = '3'
Batch
Remove-Item Env:CARDRENDER_DIE_AT_WRITE
$parts = @(Get-ChildItem "$folder\results\line" -Filter "state.npz.*.part")
if ($parts.Count -ne 1 -or (Test-Path "$folder\results\line\facts.json")) { Show; throw "the batch did not die in its third write" }
"died in the middle of write 3"

$state = "$folder\results\line\state.npz"
$before = (Get-Item $state).LastWriteTimeUtc
$p = Start-Process cmd -ArgumentList "/c `"$run`"" -PassThru -NoNewWindow
while (!$p.HasExited -and (Get-Item $state).LastWriteTimeUtc -eq $before) { Start-Sleep -Milliseconds 100 }
if ($p.HasExited) { Show; throw "the batch ended before it could be killed" }
taskkill /F /T /PID $p.Id
$p.WaitForExit()
if (Test-Path "$folder\results\line\facts.json") { throw "killed too late to test anything" }

Batch
if (!(Test-Path "$folder\results\line\facts.json")) { Show; throw "the resumed batch did not finish" }
Get-Content "$folder\results\result.txt"
$code = @'
import sys, numpy as np
a, b = (np.load(sys.argv[1] + d + "\\line\\state.npz") for d in ("\\unbroken", "\\results"))
assert sorted(a.files) == sorted(b.files)
assert a["seeds"].tolist() == b["seeds"].tolist() and len(set(a["seeds"].tolist())) == 6, (a["seeds"], b["seeds"])
for k in a.files:
    if k.startswith("sum_"):
        assert a[k].any() and np.array_equal(a[k], b[k]), (k, np.abs(a[k] - b[k]).max())
for name in ("groups.npz", "16\\groups.npz"):
    x, y = (np.load(sys.argv[1] + d + "\\line\\" + name) for d in ("\\unbroken", "\\results"))
    assert all(np.array_equal(x[k], y[k]) for k in x.files), name
print("killed twice and resumed: the sums equal the unbroken ones exactly")
'@
$code | python -I - $folder
if ($LASTEXITCODE) { exit 1 }
