import sys, os, json, tempfile, time
import numpy as np
R = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..") + "/"
for d in ("cycles", "render"):
    sys.path.insert(0, R + d)
import bpy, scene as sc, check_scenes as c

def setup(name, tmp, off, cap):
    if name == "card-patch":
        spec = json.load(open(R + "render/scenes/card_0056.json"))
        s = sc.build(spec, 0.2, tmp)
        cam = spec["camera"]
        sc.film(s, spec, cam["width"], cam["height"], cam["f"], (cam["crop"][0] + 20, cam["crop"][1] + 30, 40, 40))
        shot = lambda seed, spp: sc.shot(s, seed, spp, tmp)[..., 1]
    else:
        case = next(k for k in c.cases("slabs") if k["name"] == name)
        s = c.cycles_scene(case, 0)
        def shot(seed, spp):
            case2 = dict(case, spp=spp); s.cycles.samples = spp
            return c.cycles_render(s, case2, seed, tmp)
    for n in ("max_bounces", "volume_bounces", "transparent_max_bounces", "diffuse_bounces", "glossy_bounces", "transmission_bounces"):
        setattr(s.cycles, n, cap)
    low = cap if off else 0
    s.cycles.min_light_bounces = low
    s.cycles.min_transparent_bounces = low
    assert s.cycles.min_light_bounces == low and s.cycles.max_bounces == cap
    return shot

name, spp, seeds = sys.argv[1], int(sys.argv[2]), int(sys.argv[3])
with tempfile.TemporaryDirectory() as tmp:
    images, cpu, wall = {False: [], True: []}, {False: 0, True: 0}, {False: 0, True: 0}
    for k in range(seeds):
        for off in (False, True):  # turn about, so that other load falls on both
            shot = setup(name, tmp, off, 4000)
            shot(1, 1)
            a, b = time.process_time(), time.time()
            images[off].append(shot(901 + k, spp))
            cpu[off] += time.process_time() - a
            wall[off] += time.time() - b
            print(f"RES step {name} off={off} seed {k}: cpu {time.process_time() - a:.1f} s, wall {time.time() - b:.1f} s, mean {images[off][-1].mean():.5f}", file=sys.stderr, flush=True)
    out = {}
    for off in (False, True):
        v = np.array(images[off], "f8")
        means = v.mean((1, 2))
        out[off] = (cpu[off], wall[off], v.var(0, ddof=1).mean(), means.mean(), means.std(ddof=1) / np.sqrt(seeds) / means.mean())
    on, off_ = out[False], out[True]
    for label, o in (("roulette on", on), ("roulette off", off_)):
        print(f"RES {name} {label}: cpu {o[0]:.1f} s, wall {o[1]:.1f} s, pixel variance {o[2]:.4g}, mean {o[3]:.6f} se {100*o[4]:.3f} %", file=sys.stderr)
    print(f"RES {name} ratio off/on: cpu time {off_[0]/on[0]:.2f}, wall {off_[1]/on[1]:.2f}, variance {off_[2]/on[2]:.2f}, time to equal noise {off_[0]*off_[2]/on[0]/on[2]:.2f} (wall {off_[1]*off_[2]/on[1]/on[2]:.2f}), mean {100*(off_[3]/on[3]-1):+.3f} %", file=sys.stderr)
    # the cap: the same seed with four times the cap gives the same bits if no path reaches 4000 bounces
    a = setup(name, tmp, True, 4000)(999, spp)
    b = setup(name, tmp, True, 16000)(999, spp)
    print(f"RES {name} cap 4000 against 16000, roulette off: {int((a != b).sum())} of {a.size} pixels differ, mean {100*(b.mean()/a.mean()-1):+.5f} %", file=sys.stderr)
