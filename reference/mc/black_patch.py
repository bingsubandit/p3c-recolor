"""Temporary empirical black correction (Dec 1 2026), applied on top of the light simulation.

Rule: when black is mixed with a coloured (non-white) filament, simulate it with
    k_eff = min(1, max(k, 0.05) * 3.0)
Black mixed with white is left as is (k_eff = k), since the model already fits K+W.

Fitted to: Y+K 20/33/50% (first test print photo) and C+K / M+K 20/50% (unfiltered photo).
Result: median dE on >10% black mixes 13.1 -> 4.4; on <=10% black mixes 14.0 -> 7.9 (not fitted).
Caveat: the training photos used different phone processing. Refit BOOST and FLOOR when
unfiltered reshoots of the older strips come in. Fit script: scratchpad models/kboost.py.
"""

BOOST = 3.0
FLOOR = 0.05
BLACK, WHITE = 3, 4


def effective_ratios(comps, ratios):
    """comps: filament slot indices (0=C,1=M,2=Y,3=K,4=W); ratios sum to 1."""
    if BLACK not in comps:
        return list(ratios)
    i = comps.index(BLACK)
    k = ratios[i]
    if k <= 0:
        return list(ratios)
    others = [c for c in comps if c != BLACK]
    if all(c == WHITE for c in others):
        return list(ratios)
    k_eff = min(1.0, max(k, FLOOR) * BOOST)
    rest = 1 - k
    out = [r * (1 - k_eff) / rest if rest > 0 else 0.0 for r in ratios]
    out[i] = k_eff
    return out
