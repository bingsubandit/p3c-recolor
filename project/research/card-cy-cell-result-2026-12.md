# A cyan + yellow cell on the calibration card: result of the simulated test (Dec 29 2026)

Registration: [card-cy-cell-prereg-2026-12.md](card-cy-cell-prereg-2026-12.md) (`bf678983`, on main before the first run).
Scripts and data: branch `card-cy-cell` (scripts `2c4e1cdd`). Runs: pilot 52432655547 (16 sets), verdict 52439769530 (32
fresh sets, none failed). Synthetic evidence only.

## Result

**By the registered rule the swap is worth it and the added cell is not.** The pass is narrow: it rests on one filament
set, and the swap does not repair the fault it was meant for.

Mean dE00 over the three truths, change against the present card, one-sided 95 % upper limit in brackets:

| Group            | Card now | Swap            | Add             | Allowed worsening |
| ---------------- | -------- | --------------- | --------------- | ----------------- |
| cyan + yellow    | 3.77     | -0.17 (-0.04)   | -0.11 (-0.04)   | must fall 0.15    |
| magenta + yellow | 2.45     | 0.00 (+0.11)    | -0.01 (+0.06)   | 0.51              |
| cyan + magenta   | 2.33     | -0.22 (-0.09)   | 0.00 (+0.08)    | 0.51              |
| three-colour     | 2.38     | -0.10 (+0.05)   | -0.11 (-0.04)   | 0.36              |
| with white       | 2.44     | -0.08 (-0.03)   | 0.00 (+0.04)    | 0.25              |
| with black       | 2.84     | -0.08 (+0.07)   | +0.08 (+0.16)   | 0.42              |
| mean over groups | 2.70     | -0.106 (-0.012) | -0.025 (+0.022) | must fall         |
| worst recipe     | 6.09     | -0.30 (-0.13)   | -0.06 (+0.09)   | 0.64              |

The swap meets rules 1 to 6. The added cell fails rules 1 and 2. Add against swap, mean over groups: +0.08 (+0.17).

By truth, change of cyan + yellow and of the mean:

| Truth                                | Cyan + yellow now | Swap  | Add   | Mean now | Swap  | Add   |
| ------------------------------------ | ----------------- | ----- | ----- | -------- | ----- | ----- |
| `three` (the fit's own form)         | 1.05              | -0.01 | 0.00  | 1.30     | -0.02 | +0.04 |
| `spectral`                           | 2.66              | -0.26 | -0.14 | 2.74     | -0.21 | -0.04 |
| `green` (the miss of job 1 built in) | 7.60              | -0.24 | -0.18 | 4.06     | -0.09 | -0.07 |

## How firm it is (looked at after the verdict, not part of the rule)

- **One set carries it.** Set 29 gains 2.1 in cyan + yellow; without it the gain is 0.11 and rule 2 fails. The median set
  gains 0.13 in cyan + yellow and 0.03 in the mean; 18 of 32 sets improve in the mean. Leaving out one of two other
  sets moves the limit of the mean to 0.
- **The fault stays.** Under `green`, cyan 35 / yellow 65 is too bright in green by ln 0.299 on the present card, 0.296
  after the swap and 0.301 with the added cell. The fit has no way to make cyan absorb more only next to yellow, so
  reading such a mix does not teach it. The error stays near 7.4.
- The swap beats the added cell although it holds less. With the fit's own form as truth neither card does anything, so
  the difference does not come from information about the filaments. It fits the removed three-colour cell pulling the
  fit under the wrong model, or chance; the test does not tell which.
- The gain in the mean is a third of what reading the same card again changes (0.29).

## Reading

The missing cell is not the cause of the cyan + yellow miss if the real fault is like the one built in. A swap is
harmless in this test and may bring about 0.1. No card change should be sold as a repair of the greens.

## What this does not show

Whether real filaments have this fault or in this form (one print showed it, and `green` was built from that print); what
light spread, gloss and patch reading do; other filament kinds; black and white, which are exact here. In two of the 32
sets the fault could not reach full size (ln 0.15 and 0.21 instead of 0.30). The width and time of the
added cell are derived, not sliced.

**Decision (lead, Dec 29):** the card stays as it is, although the swap passed the registered rule. This is a judgement made after the verdict; reasons and what reopens it: [decision ledger](../decisions.md).
