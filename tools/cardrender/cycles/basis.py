"""Diagnosis only (rendered-photos-evaluation): what each lamp of the fitted room gives, one picture per lamp of radiance 1.
python basis.py SCENE.json OUT --alpha A [--crop-samples N] [--frame-samples N] [--frame-step K]"""
import argparse, json, os, sys, tempfile, time
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.join(HERE, "..", "render")]
import scene as sc

ap = argparse.ArgumentParser()
ap.add_argument("scene"); ap.add_argument("out"); ap.add_argument("--alpha", type=float, required=True)
ap.add_argument("--crop-samples", type=int, default=256); ap.add_argument("--frame-samples", type=int, default=128)
ap.add_argument("--frame-step", type=int, default=4); ap.add_argument("--small", action="store_true")
a = ap.parse_args()
import bpy, OpenEXR
spec = json.load(open(a.scene))
real = [q["radiance"] for q in spec["lights"]]
for q in spec["lights"]:
    q["radiance"] = [1.0, 1.0, 1.0]
os.makedirs(a.out, exist_ok=True)
cam = spec["camera"]
with tempfile.TemporaryDirectory() as tmp:
    s = sc.build(spec, a.alpha, tmp, 4)
    s.cycles.device = "CPU"
    vl = s.view_layers[0]
    for i in range(len(real)):
        vl.lightgroups.add(name=f"L{i}")
        bpy.data.objects[f"light{i}"].lightgroup = f"L{i}"
    im = s.render.image_settings
    if hasattr(im, "media_type"):
        im.media_type = "MULTI_LAYER_IMAGE"
    im.file_format = "OPEN_EXR_MULTILAYER"; im.color_depth = "32"
    def shoot(name, samples, seed):
        t = time.time()
        s.cycles.seed, s.cycles.samples = seed, samples
        s.render.filepath = os.path.join(tmp, name + ".exr")
        bpy.ops.render.render(write_still=True)
        with OpenEXR.File(s.render.filepath, separate_channels=True) as f:
            ch = {k: v.pixels for i in range(len(f.parts)) for k, v in f.channels(i).items()}
            get = lambda p: np.stack([ch["ViewLayer." + p + "." + c] for c in "RGB"], -1)
            stack = np.stack([get(f"Combined_L{i}") for i in range(len(real))]).astype("f4")
            whole = get("Combined")
        print(name, stack.shape, "sum of lamps / whole", float(stack.sum() / whole.sum()), f"{time.time() - t:.0f} s", flush=True)
        np.save(os.path.join(a.out, name + ".npy"), stack)
    if a.small:
        k = 32
        sc.film(s, spec, cam["width"] // k, cam["height"] // k, cam["f"] / k); shoot("frame", 8, 1); sys.exit()
    sc.film(s, spec, cam["width"], cam["height"], cam["f"], tuple(cam["crop"]))
    shoot("crop", a.crop_samples, 1)
    k = a.frame_step
    sc.film(s, spec, cam["width"] // k, cam["height"] // k, cam["f"] / k)
    shoot("frame", a.frame_samples, 2)
json.dump(dict(alpha=a.alpha, camera=cam, step=a.frame_step, radiance=real), open(os.path.join(a.out, "facts.json"), "w"))
