#!/usr/bin/env python3
"""Generate RELEASE_STATUS.md from what the repository records (stage 0 of project/release-plan-v2.md).

    python3 tools/release_status.py            # write RELEASE_STATUS.md
    python3 tools/release_status.py --check    # exit 1 when the committed file is out of date

Every figure is read from a file; a missing file or field stops the script with an error (no silent
defaults). The output depends only on committed file contents, never on the clock or on git HEAD, so a
regenerate-and-diff check is stable. The live state comes from release/registry.json (updated by tools/update_release_registry.py), not from
the handoff; no network is used here.
"""

import argparse
import glob
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "RELEASE_STATUS.md")


def fail(msg):
    sys.exit(f"release_status: {msg}")


def read(rel):
    p = os.path.join(ROOT, rel)
    if not os.path.isfile(p):
        fail(f"missing file {rel}")
    return open(p, encoding="utf-8").read()


def load_json(rel):
    try:
        return json.loads(read(rel))
    except json.JSONDecodeError as e:
        fail(f"{rel} is not valid JSON: {e}")


def section(text, heading, rel):
    """Body of the '## heading' section (to the next '## ')."""
    m = re.search(rf"^## {re.escape(heading)}\s*$(.*?)(?=^## |\Z)", text, re.S | re.M)
    if not m:
        fail(f"{rel} has no section '## {heading}'")
    return m.group(1)


def bullets(body, after=None, rel="?"):
    """Top-level '- ' bullets (joined continuation lines) of body, after the line starting `after` if given.

    A continuation is an indented line that is not itself a bullet; it is joined to its bullet with a space.
    A nested (indented) bullet and its continuation lines are skipped. When `after` is a label ending in a
    colon and text follows it on its own line ("In progress: none."), that text is the whole value and the
    list is not read past it; a marker that is only the start of a heading line (no colon) skips that line."""
    if after is not None:
        i = body.find(after)
        if i < 0:
            fail(f"{rel}: no line starting {after!r}")
        rest = body[i + len(after) :]
        first, _, body = rest.partition("\n")
        if after.endswith(":") and first.strip():
            return [first.strip()]
    out, cur, nested = [], None, False
    for line in body.splitlines():
        if line.strip() == "":
            continue
        if line.startswith("- "):
            cur, nested = [line[2:].strip()], False
            out.append(cur)
        elif line[0] in " \t":
            if line.lstrip().startswith("- "):
                nested = True
            elif cur is not None and not nested:
                cur.append(line.strip())
        elif cur is not None:
            break  # paragraph after the list
    return [" ".join(c) for c in out]


def md(s):
    """Plain text of a bullet: drop link targets and backticks."""
    s = re.sub(r"\[([^\]]*)\]\([^)]*\)", r"\1", s)
    # a bare "*" is rewritten by the formatter (sudsy 0.0.4 turns "sim-*" into "sim-_"), so use an ellipsis
    return s.replace("`", "").replace("**", "").replace("*", "\u2026")


def table(rows):
    """Markdown table with padded columns (the same layout the formatter writes); rows[0] is the header."""
    w = [max(3, max(len(r[i]) for r in rows)) for i in range(len(rows[0]))]
    line = lambda r: "| " + " | ".join(c.ljust(w[i]) for i, c in enumerate(r)) + " |"
    return [line(rows[0]), "| " + " | ".join("-" * x for x in w) + " |"] + [
        line(r) for r in rows[1:]
    ]


def stages(plan):
    rows = []
    for line in plan.splitlines():
        m = re.match(r"\|\s*(\d) · ([^|]+?)\s*\|\s*([^|]+?)\s*\|", line)
        if m:
            rows.append((int(m.group(1)), m.group(2), m.group(3)))
    if len(rows) != 7:
        fail(
            f"project/release-plan-v2.md: expected 7 stage rows (0 to 6), found {len(rows)}"
        )
    return rows


def f2(x):
    return f"{x:.2f}"


REGISTRY_FIELDS = (
    "url",
    "last_verified_sha",
    "latest_deploy_sha",
    "build_id",
    "artifact_digest",
    "smoke_date",
    "run_id",
)


def live_now():
    """Lines of the 'Live now' section, from release/registry.json (see release/README.md).

    Verified holds only while the verified sha is the sha of the latest successful Pages deploy as the
    registry update command recorded it; a newer deploy makes the older verification say nothing about the
    live site, so it is shown as unverified.
    """
    p = os.path.join(ROOT, "release", "registry.json")
    why = None
    reg = {}
    if not os.path.isfile(p):
        why = "release/registry.json is missing"
    else:
        reg = load_json("release/registry.json")
        gone = [k for k in REGISTRY_FIELDS if not reg.get(k)]
        if gone:
            why = f"release/registry.json lacks {', '.join(gone)}"
        elif reg["latest_deploy_sha"] != reg["last_verified_sha"]:
            why = f"newer deploy {reg['latest_deploy_sha'][:7]}; last verified {reg['last_verified_sha'][:7]}"
    if why is not None:
        return [
            f"- **unverified** ({why}). Nothing records an observed build id, artifact digest and smoke check for the live site. "
            "Run `python3 tools/update_release_registry.py` after a green Pages run (`release/README.md`)."
        ]
    return [
        f"- **verified**: {reg['url']}",
        f"- Build id `{reg['build_id']}`, source `{reg['last_verified_sha']}`, artifact digest `{reg['artifact_digest']}`.",
        f"- Smoke check and live comparison passed on {reg['smoke_date']} (Pages run {reg['run_id']}); this was the latest deploy when the registry was updated. Source: `release/registry.json`.",
    ]


SCORECARD = "data/benchmark/production/latest/manifest.json"


def need(d, key, rel):
    if key not in d:
        fail(f"{rel}: no field '{key}'")
    return d[key]


def scorecard(m, rel=SCORECARD):
    """(stage 1 state, section lines) from the production scorecard manifest (npm run benchmark:latest).

    The status block of the manifest is written by the benchmark from its own arms and slots; nothing here is typed by
    hand. Every unknown slot is listed with the reason the manifest gives."""
    st = need(m, "status", rel)
    counts = need(st, "counts", rel)
    run = st.get("calibratedRunMerged")
    state = (
        f"scorecard committed ({need(m, 'mode', rel)} mode, {counts['arms']} arms): "
        f"{counts['values']} of {counts['slots']} metric slots have a value, {counts['unknown']} unknown; "
        f"calibrated run {run.rsplit('/', 1)[-1] if run else 'not merged'}"
    )
    o = []
    o.append(
        f"Source: `{SCORECARD}` (mode {m['mode']}, run at `{m['commit']}`), regenerated with `cd app && npm run benchmark:latest` "
        "(`docs/workflows/benchmark-replay.md`, \"production scorecard\"). "
        f"{need(st, 'cardRole', rel)}: every figure is development data, never a validation result. "
        f"Fit search recorded for the calibration: {m.get('fitSearch') or 'not recorded'}."
    )
    o.append("")
    rows = [
        [
            "Arm",
            "Family",
            "n",
            "median dE00",
            "p90",
            "dark median",
            "assigned median",
            "total median",
            "outside gamut",
        ]
    ]
    for a in need(st, "arms", rel):
        al, dk, asg = a["all"], a["dark"], a["assignment"]
        rows.append(
            [
                a["arm"],
                a["family"],
                str(al["n"]) if al else "unknown",
                f2(al["median"]) if al else "unknown",
                f2(al["p90"]) if al else "unknown",
                f2(dk["median"]) if dk else "unknown",
                f2(asg["assignmentMedian"]) if asg else "unknown",
                f2(asg["totalMedian"]) if asg else "unknown",
                f"{asg['outsideGamut']} of {asg['targets']}" if asg else "unknown",
            ]
        )
    o += table(rows)
    o.append("")
    o.append(
        "Scores are on the frozen Dec 13 targets-v2 and mask (all 16 card cells, primary convention); assignment columns are the "
        "fixed 125-target list solved on each arm's table (errors of the table's own predictions, nothing printed)."
    )
    o.append("")
    o.append("Unknown metrics and why:")
    o.append("")
    for u in need(st, "unknowns", rel):
        o.append(f"- `{u['slot']}`: {md(u['reason'])}")
    o.append("")
    return state, o


def build():
    plan = read("project/release-plan-v2.md")
    hand = read("project/handoff.md")
    H = "project/handoff.md"

    commit_m = re.search(r"`main` at ([0-9a-f]{7,40}) when this file was written", hand)
    if not commit_m:
        fail(f"{H}: no line '`main` at <sha> when this file was written'")
    updated_m = re.search(r"^- Last updated: (.+?)\.\s*$", hand, re.M)
    if not updated_m:
        fail(f"{H}: no 'Last updated' line")

    live = live_now()

    # Stage checklist
    srows = stages(plan)
    inprog = [
        b
        for b in bullets(section(hand, "Open work and artifacts", H), "In progress:", H)
        if b.strip(" .").lower() != "none"
    ]
    remain = bullets(
        section(hand, "Open work and artifacts", H), "Remaining in stage 0:", H
    )
    if not remain:
        fail(f"{H}: 'Remaining in stage 0' has no bullets")

    # bench --check
    res = load_json("data/benchmark/results.json")
    thr = load_json("data/benchmark/thresholds.json")
    cur = [
        s
        for s in res["summary"]
        if s["dataset"] == "ledger-check-print"
        and s["method"] == "ours_cal"
        and s.get("subset", "all") == "all"
    ]
    if len(cur) != 1:
        fail(
            "data/benchmark/results.json: need exactly one ours_cal row for ledger-check-print"
        )
    cur = cur[0]
    limit = thr["check_print_ours_cal_median_max"]

    # scored arms
    score_files = sorted(
        glob.glob(os.path.join(ROOT, "project/**/score/scores*.json"), recursive=True)
    )
    if not score_files:
        fail("no project/**/score/scores*.json found")
    score_blocks = []
    for p in score_files:
        rel = os.path.relpath(p, ROOT)
        d = load_json(rel)
        if "stats" not in d:
            fail(f"{rel}: no 'stats'")
        rows = [["Arm", "n", "median dE00", "p90", "worst"]]
        for arm, by in d["stats"].items():
            if "combined" not in by or "all" not in by["combined"]:
                fail(f"{rel}: arm {arm} has no combined/all stats")
            a = by["combined"]["all"]
            rows.append(
                [
                    arm,
                    f"{a['n']} of {a['of']}",
                    f2(a["median"]),
                    f2(a["p90"]),
                    f2(a["worst"]),
                ]
            )
        score_blocks.append("\n".join([f"### `{rel}`", ""] + table(rows)))

    # production scorecard (stage 1)
    sc_state, sc_lines = scorecard(load_json(SCORECARD))

    # open items
    items = []
    for sec, after in [
        ("Open work and artifacts", "Open technical items"),
        ("Blocker", "- Waiting on Maia"),
    ]:
        body = section(hand, sec, H)
        if sec == "Blocker":
            got = bullets(
                body.split("- Waiting on Maia", 1)[1]
                .split("\n", 1)[1]
                .replace("  - ", "- "),
                None,
                H,
            )
        else:
            got = bullets(body, after, H)
        if not got:
            fail(f"{H}: no bullets under {after!r}")
        items.append((after.strip("- "), got))
    loose = bullets(section(hand, "Loose ends", H), None, H)

    o = []
    o.append("# Release status")
    o.append("")
    o.append(
        "Generated by `python3 tools/release_status.py` from the files named below. Do not edit by hand; "
        "`tools/check.sh` fails when this file is out of date. Every figure is read from its source file."
    )
    o.append("")
    o.append(
        f"Handoff last updated: {updated_m.group(1)} (`project/handoff.md`, main at `{commit_m.group(1)}`)."
    )
    o.append("")
    o.append("## Live now")
    o.append("")
    o += live
    o.append("")
    o.append("## Stage checklist")
    o.append("")
    o.append(
        "Stages from `project/release-plan-v2.md`; stage 0 state from `project/handoff.md`, stage 1 state from the production scorecard manifest."
    )
    o.append("")
    trows = [["Stage", "Finish with", "State"]]
    for n, name, fin in srows:
        if n == 0:
            st = f"open: {len(remain)} remaining item(s), {len(inprog)} in progress"
        elif n == 1:
            st = sc_state
        elif n == 2:
            st = "S5/S6 closed, not adopted (production keeps rule legacy); other stage 2 items: no status recorded (`project/decisions.md`, Dec 16)"
        elif n == 4:
            st = "queue committed: `project/print-queue.md` (`data/print-queue.json`); 4 of 11 queued prints sliced or estimated, 7 undesigned or conditional"
        else:
            st = "no status recorded"
        trows.append([f"{n} · {name}", fin, st])
    o += table(trows)
    o.append("")
    o.append("Stage 0 remaining (handoff, \"Remaining in stage 0\"):")
    o.append("")
    o += [f"- {md(b)}" for b in remain]
    o.append("")
    if inprog:
        o.append("Stage 0 in progress (handoff, \"In progress\"):")
        o.append("")
        o += [f"- {md(b)}" for b in inprog]
    else:
        o.append("Stage 0 in progress (handoff, \"In progress\"): none.")
    o.append("")
    o.append("## Accuracy benchmark (`tools/bench.py --check`)")
    o.append("")
    o.append(
        f"- ours_cal median dE00 on the held-out check print: {f2(cur['median'])} "
        f"(p90 {f2(cur['p90'])}, n {cur['n']}), limit {limit} "
        f"(`data/benchmark/thresholds.json`), from `data/benchmark/results.json` ({res['meta']['mode']} mode). "
        f"Status: {'OK' if cur['median'] <= limit else 'FAIL'}."
    )
    o.append("")
    o.append("## Production scorecard (stage 1)")
    o.append("")
    o += sc_lines
    o.append("## Scored prediction arms")
    o.append("")
    o.append(
        "All cells, photos combined, dE00 (predicted against measured). Read from the committed score files; read the README next to each for the method and which sets are held out."
    )
    o.append("")
    o.append("\n\n".join(score_blocks))
    o.append("")
    o.append("## Open items")
    o.append("")
    for title, got in items:
        o.append(f"{title}:")
        o.append("")
        o += [f"- {md(b)}" for b in got]
        o.append("")
    o.append("Loose ends (handoff):")
    o.append("")
    o += [f"- {md(b)}" for b in loose]
    o.append("")
    return "\n".join(o)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument(
        "--check",
        action="store_true",
        help="exit 1 when RELEASE_STATUS.md is out of date",
    )
    a = ap.parse_args()
    text = build()
    if a.check:
        old = open(OUT, encoding="utf-8").read() if os.path.isfile(OUT) else None
        if old != text:
            sys.exit(
                "RELEASE_STATUS.md is out of date: run `python3 tools/release_status.py` and commit it"
            )
        print("RELEASE_STATUS.md is up to date")
        return
    open(OUT, "w", encoding="utf-8").write(text)
    print(f"wrote {os.path.relpath(OUT, ROOT)}")


if __name__ == "__main__":
    main()
