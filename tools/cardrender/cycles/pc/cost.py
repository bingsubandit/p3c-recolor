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
KS = (0, 64, 128, 256, 600)  # 0 = Blender's own; min_light_bounces and min_transparent_bounces
with tempfile.TemporaryDirectory() as tmp:
    images, cpu, wall = {k: [] for k in KS}, {k: 0 for k in KS}, {k: 0 for k in KS}
    for n in range(seeds):
        for least in KS:  # turn about, so that other load falls on all
            shot = setup(name, tmp, False, 4000)
            s = bpy.context.scene
            s.cycles.min_light_bounces = s.cycles.min_transparent_bounces = least
            assert s.cycles.min_light_bounces == least == s.cycles.min_transparent_bounces
            shot(1, 1)
            a, b = time.process_time(), time.time()
            images[least].append(shot(901 + n, spp))
            cpu[least] += time.process_time() - a
            wall[least] += time.time() - b
        print(f"RES step {name} seed {n} done", file=sys.stderr, flush=True)
    base = None
    for least in KS:
        v = np.array(images[least], "f8")
        means = v.mean((1, 2))
        o = (cpu[least], wall[least], v.var(0, ddof=1).mean(), means.mean(), means.std(ddof=1) / np.sqrt(seeds) / means.mean())
        base = base or o
        print(f"RES {name} K={least}: cpu {o[0]:.1f} s, wall {o[1]:.1f} s, variance {o[2]:.4g}, mean {o[3]:.6f} se {100*o[4]:.3f} %, against default: cpu {o[0]/base[0]:.2f}, variance {o[2]/base[2]:.2f}, time to equal noise {o[0]*o[2]/base[0]/base[2]:.2f} (wall {o[1]*o[2]/base[1]/base[2]:.2f}), mean {100*(o[3]/base[3]-1):+.3f} %", file=sys.stderr, flush=True)
