#!/usr/bin/env python3
"""Draw photos, read them with the app's decoder, detector and card measurement, take their statistics.
Run: python3 pilot.py TRANSPORT.npz OUT.json FIRST LAST [--family F] [--keep DIR]; DECODE = command 'CMD IN.dng PREFIX'
that writes PREFIX.json and PREFIX.f32 (default: vite-node on app/sims/cardrender_read.sim.ts)."""
import argparse
import json
import os
import subprocess
import tempfile

import numpy as np

import real_stats
import run
import scenes
import stats

APP = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../app')


def decode(dng, prefix):
    cmd = os.environ.get('DECODE')
    if cmd:
        subprocess.run(cmd.split() + [dng, prefix], check=True)
        return
    subprocess.run(['npx', 'vite-node', 'sims/cardrender_read.sim.ts', '--', dng, prefix], cwd=APP, check=True)


def one(transport, tex, s, tmp, name):
    stem = os.path.join(tmp, name)
    run.make(transport, tex, s, stem)
    decode(stem + '.dng', stem)
    os.remove(stem + '.dng')
    with open(stem + '.json') as f:
        m = json.load(f)
    with open(stem + '.truth.json') as f:
        truth = json.load(f)
    rec = dict(name=name, settings=truth['settings'], truth=truth['truth'], reasons=m['reasons'], found=bool(m.get('corners')))
    if rec['found']:
        rec['read'] = m['read']
    # the statistics describe the picture, not the detector: a refused photo is measured at its true corners
    m['corners'] = m.get('corners') or truth['corners']
    with open(stem + '.json', 'w') as f:
        json.dump(m, f)
    rec['stats'] = stats.all_stats(real_stats.load(stem, tuple(np.array(run.camera.NOISE) * s['noise']))[0])
    os.remove(stem + '.f32')
    return rec


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('transport')
    ap.add_argument('out')
    ap.add_argument('first', type=int)
    ap.add_argument('last', type=int)
    ap.add_argument('--family', default='normal')
    ap.add_argument('--keep')
    a = ap.parse_args()
    t, tex = run.load(a.transport)
    recs = []
    with tempfile.TemporaryDirectory() as tmp:
        for seed in range(a.first, a.last + 1):
            if a.family.startswith('series-'):
                s = scenes.series(a.family.split('-')[1], seed, seed=1)
            else:
                s = scenes.draw(seed, a.family)
            recs.append(one(t, tex, s, a.keep or tmp, f'{a.family}-{seed}'))
            r = recs[-1]
            print(r['name'], 'found' if r['found'] else 'refused', r['reasons'], flush=True)
            with open(a.out, 'w') as f:
                json.dump(recs, f, default=float)


if __name__ == '__main__':
    main()
