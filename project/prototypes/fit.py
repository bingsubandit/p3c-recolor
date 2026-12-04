exec(
    open(
        "/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/cmp.py"
    )
    .read()
    .split("rows=")[0]
)
import json, math, statistics as st

P = "/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/src/pm/data/"


def load(f):
    return [json.loads(l) for l in open(P + f)]


fit, hold = load("fitting-set.jsonl"), load("holdout-set.jsonl")


def mixes(rows):
    return [r for r in rows if len(r["combinations"]) > 1]


def model(parts, n, k):
    ws = [w * k.get(hx.lower(), 1.0) for hx, w in parts]
    s = sum(ws)
    return [
        gam(
            sum(wi / s * lin(h2r(hx)[i]) ** (1 / n) for (hx, _), wi in zip(parts, ws))
            ** n
        )
        for i in range(3)
    ]


def err(rows, n, k):
    return [
        de(
            lab(h2r(r["hex"])),
            lab(model([(c["hex"], c["ratio"]) for c in r["combinations"]], n, k)),
        )
        for r in rows
    ]


F, H = mixes(fit), mixes(hold)
hexes = sorted({c["hex"].lower() for r in F for c in r["combinations"]})


def bambu(rows):
    return [
        de(
            lab(h2r(r["hex"])),
            lab(
                h2r(
                    blend_color_multi(
                        [c["hex"] for c in r["combinations"]],
                        [round(c["ratio"] * 100) for c in r["combinations"]],
                    )
                )
            ),
        )
        for r in rows
    ]


print(
    "Bambu FilamentMixer  fit median %.1f  holdout median %.1f"
    % (st.median(bambu(F)), st.median(bambu(H)))
)
for n in (1, 3):
    print(
        "YN n=%d plain        fit median %.1f  holdout median %.1f"
        % (n, st.median(err(F, n, {})), st.median(err(H, n, {})))
    )
# fit per-filament strength (log-scale coordinate descent) + n
k = {h: 1.0 for h in hexes}
n = 2.0
obj = lambda n, k: st.mean(err(F, n, k))
best = obj(n, k)
for it in range(6):
    for h in hexes + ["n"]:
        for f in (0.5, 0.7, 0.85, 1.18, 1.4, 2.0):
            if h == "n":
                nn, kk = max(1, n * f), k
            else:
                nn, kk = n, dict(k)
                kk[h] *= f
            v = obj(nn, kk)
            if v < best:
                best, n, k = v, nn, kk
print(
    "YN + per-filament strength: n=%.2f fit median %.1f holdout median %.1f"
    % (n, st.median(err(F, n, k)), st.median(err(H, n, k)))
)
for h in hexes:
    print(h, "L=%.0f" % lab(h2r(h))[0], "strength %.2f" % k[h])
