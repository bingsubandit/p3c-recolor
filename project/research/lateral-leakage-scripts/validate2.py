import json, sys, copy, numpy as np
sys.path.insert(0, '/home/claude/fs-app/tools')
import kernel_ref as K
d = json.load(open('/home/claude/fs-app/app/tests/fixtures/kernel_v2_ref.json'))['cases']
cs = {c['name']: c for c in d}
for name in ('skin_over_K', 'skin_over_W', 'top_cavity_1mm', 'wall90_cavity'):
    c = copy.deepcopy(cs[name]); c['materials']['g'] = [0, 0, 0, 0]
    vals = [K.call(c, 100000, s) for s in range(4)]
    print(name, vals)
