cd /tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/models
for pc in 0 1; do for f in -1 0 1 2 3; do echo "st $pc $f"; done; done | xargs -P 4 -L 1 sh -c 'python3 -I photofit.py $0 $1 $2 4 > res/$0_$1_$2.json'
for pc in 0 1; do for f in -1 0 1 2 3; do echo "mc $pc $f"; done; done | xargs -P 4 -L 1 sh -c 'python3 -I photofit.py $0 $1 $2 4 > res/$0_$1_$2.json'
echo done
