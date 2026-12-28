# Which commit the job 1 scorer runs from

Note of Dec 28 2026. The scorer runs from **`913a9bed`**, as the scoring of Dec 27 did. Check out that commit and run it there; its score pins hold there.

Later commits on main change two pinned files (`app/src/lib/benchmark/calibratedArm.ts`, `targets.ts`: settings and the combination rule moved to app code, for the `lmmap` fit), so the scorer refuses to run on main. No registered rule, prediction or number changes.
