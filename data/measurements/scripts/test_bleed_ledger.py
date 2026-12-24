"""Guards of bleed_ledger.merge_ledger. Run: python3 -m pytest data/measurements/scripts/test_bleed_ledger.py
Works on a copy of the real ledger in a temp dir; never writes measurements.json."""

import copy
import json
import os
import sys

import pytest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import bleed_ledger as bl  # noqa: E402

REAL = os.path.join(HERE, "..", "measurements.json")


@pytest.fixture
def real():
    return json.load(open(REAL))


def new_entries():
    return [
        dict(print=bl.PRINT, photo="P", face="top", swatch="s%d" % i, dE=i)
        for i in range(3)
    ] + [
        dict(print=bl.PRINT + " (exploratory)", photo="P", face="top", swatch="x", dE=9)
    ]


def test_real_copy_keeps_all_entries(real):
    out = bl.merge_ledger(real, new_entries())
    assert len(real) >= 1238
    assert len(out) == len(real) + 4
    assert out[: len(real)] == real


def test_idempotent(real, tmp_path):
    once = bl.merge_ledger(real, new_entries())
    twice = bl.merge_ledger(once, new_entries())
    assert once == twice
    p = str(tmp_path / "m.json")
    bl.write_ledger(once, p, fmt=False)
    assert json.load(open(p)) == once


def test_replace_owned_only(real):
    out = bl.merge_ledger(real, new_entries())
    changed = new_entries()
    changed[0]["dE"] = 42
    out2 = bl.merge_ledger(out, changed)
    assert len(out2) == len(out) and out2[len(real)]["dE"] == 42


def test_regenerating_without_exploratory_keeps_old_exploratory(real):
    n = sum(e["print"] == bl.PRINT + " (exploratory)" for e in real)
    out = bl.merge_ledger(
        real, [e for e in new_entries() if "exploratory" not in e["print"]]
    )
    assert sum(e["print"] == bl.PRINT + " (exploratory)" for e in out) == n


def test_foreign_print_refused(real):
    with pytest.raises(ValueError):
        bl.merge_ledger(
            real, [dict(print="P3C calibration check", photo="a", face="b", swatch="c")]
        )


def test_shrink_refused(real, monkeypatch):
    # a merge that loses entries must raise: simulate by a buggy list subclass
    class Lossy(list):
        def __iter__(self):
            return iter(list(list.__iter__(self))[:-1])

    with pytest.raises(ValueError):
        bl.merge_ledger(Lossy(real), [])
