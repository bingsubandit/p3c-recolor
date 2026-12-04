from disc import *
from analyze import CUR, WEDGE, KL, MIXD22, REC_SOLO
import json

D = {
    "CUR": CUR,
    "CUR+wedge": CUR + WEDGE,
    "CUR+wedge+KLwall": CUR + WEDGE + sel(KL, ["wall"]),
}
for n, ix in D.items():
    print(n, disc_table(ix))
