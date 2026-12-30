"""Backgrounds from Poly Haven (polyhaven.com, licence CC0): indoor environment pictures, wood and fabric textures,
fetched by id when a scene is rendered. Nothing of theirs is committed."""

import json
import os
import urllib.request

# home-like indoor rooms
HDRIS = """aft_lounge anniversary_lounge combination_room church_meeting_room empty_play_room hotel_room lythwood_lounge
lythwood_room old_room pine_attic reading_room small_empty_house small_empty_room_1 small_empty_room_3 storeroom
unfinished_office white_home_studio wooden_lounge yoga_room hospital_room""".split()
WOODS = """wood_table_001 oak_veneer_01 black_walnut_veneer_01 cherry_veneer laminate_floor_02 brown_planks_04
grey_oak_veneer_01 ash_veneer""".split()
FABRICS = """denim_fabric cotton_jersey denim_fabric_03 hessian_380 gingham_check hessian_230 caban
floral_jacquard""".split()


def _get(url):
    request = urllib.request.Request(url, headers={"User-Agent": "cardrender"})
    with urllib.request.urlopen(request, timeout=120) as r:
        return r.read()


def fetch(asset, folder):
    """The asset's 1k file (an environment's .hdr, a texture's colour .jpg) in `folder`."""
    os.makedirs(folder, exist_ok=True)
    hdri = asset in HDRIS
    path = os.path.join(folder, asset + (".hdr" if hdri else ".jpg"))
    if not os.path.exists(path):
        files = json.loads(_get(f"https://api.polyhaven.com/files/{asset}"))
        entry = files["hdri"]["1k"]["hdr"] if hdri else files["Diffuse"]["1k"]["jpg"]
        with open(path, "wb") as f:
            f.write(_get(entry["url"]))
    return path
