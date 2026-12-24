TILES = ["4.8", "3.2", "2.4", "1.6", "1.2", "0.8", "0.6", "0.4", "0.2", "bare"]
STRIPS = ["Y", "M", "C", "W"]  # far to near in the photos
WP = {
    "ce9baf49": dict(
        img="IMG_2797",
        file="/mnt/user-data/uploads/hearth/ce9baf49-83f9-49de-9147-e22c7fb85620/ce9baf49-83f9-49de-9147-e22c7fb85620.jpeg",
        x=[225, 328, 434, 539, 642, 747, 855, 970, 1090, 1207],
        y0=(599, 640),
        pitch=(38, 42),
        hw=30,
        hh=8,
    ),
    "d7e798f4": dict(
        img="IMG_2796",
        file="/mnt/user-data/uploads/hearth/ac659d3c-dc17-4daf-abef-9aab3f812562/ac659d3c-dc17-4daf-abef-9aab3f812562.jpeg",
        x=[215, 325, 435, 548, 660, 775, 897, 1020, 1145, 1272],
        y0=(588, 580),
        pitch=(42, 48),
        hw=30,
        hh=9,
    ),
    "7a0200aa": dict(
        img="IMG_2798",
        file="/mnt/user-data/uploads/hearth/7a0200aa-8d4f-4230-b831-2d89435061e7/7a0200aa-8d4f-4230-b831-2d89435061e7.jpeg",
        x=[150, 278, 405, 528, 650, 775, 900, 1022, 1143, 1255],
        y0=(456, 481),
        pitch=(38, 40),
        hw=30,
        hh=8,
    ),
}
BLURRY = {
    "af99363e": dict(
        file="/mnt/user-data/uploads/hearth/eb718fc6-8a50-44c9-b136-596fd7efc2e7/eb718fc6-8a50-44c9-b136-596fd7efc2e7.jpeg",
        img_name="IMG_2795",
        x=(10, 1300),
        y=(490, 715),
    ),
    "cf7c8e04": dict(
        file="/mnt/user-data/uploads/hearth/5316fcb9-d530-41a3-8d46-52b28188a813/5316fcb9-d530-41a3-8d46-52b28188a813.jpeg",
        img_name="IMG_2794",
        x=(10, 1290),
        y=(460, 690),
    ),
}


def boxes(g):
    n = len(g["x"])
    out = {}
    for i, x in enumerate(g["x"]):
        t = i / (n - 1)
        y0 = g["y0"][0] + t * (g["y0"][1] - g["y0"][0])
        p = g["pitch"][0] + t * (g["pitch"][1] - g["pitch"][0])
        for j, s in enumerate(STRIPS):
            out[(i, s)] = (
                x - g["hw"],
                y0 + j * p - g["hh"],
                x + g["hw"],
                y0 + j * p + g["hh"],
            )
    return out
