"""3D Monte Carlo predictions (mc3d.py) for every sample window of the lateral-leakage coupon.
Same optics as the app (app/src/assets/model_cone.json, TK optics for piece C as in the lateral-leakage study), same
camera cone (19.47 deg, built into mc3d), paper 0.9 below the base, Ri 0.6.  The whole piece is simulated (finite, on its
1 mm K base with air all round and white paper below), each window gets N photons per channel and seed.
Usage (repo root): python3 project/test-prints/lateral-leakage/scripts/predict_3d.py OUT.json [N=250000] [workers=4]
Writes {window id: {lin: [r,g,b] (mean of the seeds), seeds: [[r,g,b], ...]}} + meta."""
import sys, os, json, time, itertools, numpy as np
from multiprocessing import Pool
HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, '..', '..', '..', '..'))
sys.path.insert(0, os.path.join(REPO, 'project', 'calibration', 'generators'))
for cand in (os.path.join(REPO, 'project', 'research', 'lateral-leakage-scripts'), HERE,
             '/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/lateral'):
    if os.path.exists(os.path.join(cand, 'mc3d.py')):
        sys.path.insert(0, cand); break
from mc3d import Geo, run
import lateral_coupon_layout as L

CONE = json.load(open(os.path.join(REPO, 'app', 'src', 'assets', 'model_cone.json')))
AIR, GAP, MK, MW, MC, MM, MY = 0, 1, 2, 3, 4, 5, 6
MID = {'K': MK, 'W': MW, 'C': MC, 'M': MM, 'Y': MY}
WALL, SHELL = 1.26, 1.0   # 3 walls of 0.42 mm; 1.0 mm top shell (as the lateral-leakage study)
SEEDS = (1000, 2000)


def optics(setname):
    mut = np.array(CONE['mut'], float); alb = np.array(CONE['albedo'], float)
    if setname == 'TK':
        mut[3] = [0.434, 0.385, 0.434]; alb[3] = [0.59, 0.58, 0.59]
    mu = np.zeros((3, 7)); al = np.zeros((3, 7))
    for c in range(3):
        mu[c] = [0, 0, mut[3, c], mut[4, c], mut[0, c], mut[1, c], mut[2, c]]
        al[c] = [0, 0, alb[3, c], alb[4, c], alb[0, c], alb[1, c], alb[2, c]]
    return mu, al


def yfront(k):
    return 0.2 * k + 0.1


def profile_solid(g, x0, x1, m, z0):
    g.box(x0, x1, 0, L.UD, z0, 9, m)
    for k in range(20):
        g.box(x0, x1, yfront(k), L.UD, 9 + 0.2 * k, 9 + 0.2 * (k + 1), m)


def unit(g, f):
    x0, x1, m = f['x0'], f['x1'], MID[f['mat']]
    kx = (x0, x0 + L.HALF) if f['kleft'] else (x0 + L.HALF, x1)
    wx = (x0 + L.HALF, x1) if f['kleft'] else (x0, x0 + L.HALF)
    g.box(x0, x1, 0, L.SKIN, 1, 5, m)
    g.box(kx[0], kx[1], L.SKIN, L.UD, 1, 5, MK)
    g.box(wx[0], wx[1], L.SKIN, L.UD, 1, 5, MW)
    profile_solid(g, x0, x1, m, 5)
    cx0, cx1, yb = x0 + WALL, x1 - WALL, L.UD - WALL
    g.box(cx0, cx1, WALL, yb, 6, 9, GAP)
    for k in range(15):
        g.box(cx0, cx1, yfront(k) + WALL, yb, 9 + 0.2 * k, 9 + 0.2 * (k + 1), GAP)


def piece_geo(piece):
    ln = L.length(piece)
    g = Geo((-2.0, -7.0, 0.0), (ln + 2.0, 15.0, 14.0))
    g.box(-L.MARGIN_X, ln + L.MARGIN_X, -L.FRONT, L.BASE_D - L.FRONT, 0, 1, MK)
    for f in L.features(piece):
        if f['kind'] == 'unit':
            unit(g, f)
        else:
            profile_solid(g, f['x0'], f['x1'], MID[f['mat']], 1)
    return g


def rects_of(piece):
    ws = L.windows(piece); R = []
    for w in ws:
        if w['h'] == 'top':
            R.append([2, -1, 13.0, 0, w['x0'], w['x1'], 1, 4.8, 7.2])
        else:
            z0, z1 = (2, 4) if w['h'] == 'low' else (6, 8)
            R.append([1, 1, 0.0, 0, w['x0'], w['x1'], 2, z0, z1])
    return ws, np.array(R)


def job(a):
    piece, ch, seed, N = a
    t = time.time()
    E, n, mat, per = piece_geo(piece).build()
    mu, al = optics(L.PIECE_OPTICS[piece])
    ws, R = rects_of(piece)
    esc, cnt, lost = run(E, n, mat, per, mu[ch], al[ch], 0.6, 0.9, R, 1, N, seed + ch)
    val = (esc.sum(-1)[:, 0] - esc[:, 0, 3]) / cnt[:, 0]   # all escapes except the back (+y) face, as the study
    print(piece, 'ch', ch, 'seed', seed, '%.0fs' % (time.time() - t), 'lost %.3g' % (lost / (N * len(R))), flush=True)
    return (piece, ch, seed, val.tolist())


if __name__ == '__main__':
    out = sys.argv[1]; N = int(sys.argv[2]) if len(sys.argv) > 2 else 250000
    WK = int(sys.argv[3]) if len(sys.argv) > 3 else 4
    jobs = [(p, c, s, N) for p in L.PIECES for s in SEEDS for c in range(3)]
    with Pool(WK) as pool:
        res = pool.map(job, jobs, chunksize=1)
    data = {}
    for piece in L.PIECES:
        ws, _ = rects_of(piece)
        for i, w in enumerate(ws):
            seeds = [[next(v for (p, c, s, v) in res if p == piece and c == ch and s == sd)[i] for ch in range(3)] for sd in SEEDS]
            data[w['id']] = dict(w, lin=np.mean(seeds, 0).tolist(), seeds=seeds)
    json.dump(dict(meta=dict(N=N, seeds=SEEDS, ri=0.6, paper=0.9, cone_deg=19.47, model='app/src/assets/model_cone.json'), windows=data),
              open(out, 'w'), indent=1)
    print('wrote', out, len(data))
