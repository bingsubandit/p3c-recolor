# Verify a 3MF

Run this on every 3MF before it goes to the owner or into Bambu Studio: app exports, hand-built files and merged files. Why: a hand splice once reused object ids across model files (Bambu pulled a mesh into the wrong object) and the app exporter once wrote open edges. The checker also warns about any piece longer than 130 mm (close-up photos need that).

## Inputs

- One or more `.3mf` files. Files under `project/` are Git LFS: pull the one you need (`git lfs pull --include="path/to/file.3mf"`).

## Commands

```bash
python3 tools/check_3mf.py FILE.3mf [FILE.3mf ...]
python3 -m unittest tools/tests/test_check_3mf.py     # the checker's own tests
```

## Outputs

- `OK FILE` then one line per object (id, name, parts, triangles, bounding box) and the bed placement; warnings are printed but do not change the exit code. Exit 1 on any error.

## Failure handling

- The tool has no `--help`: a call without a file prints a traceback; always pass a file.
- Errors name the object or file: duplicate object ids, a component that points nowhere, a mesh that is open, flipped or degenerate, overlapping objects, a `model_settings.config` that disagrees with the mesh, a duplicate zip entry. Fix the generator, not the checker.
- A warning for an unused filament slot or a piece over 130 mm: fix it if the file is a test print; read `docs/bambu-studio-notes.md`, "Test-print design checklist".
- `OK` is necessary, not sufficient: also slice the file in Bambu Studio and look at the result before handing a print to the owner. That slice and any print are the owner's call (filament and printer time).

## Checks

- `OK` printed, exit 0, and no unexplained warning. For an app export, the exported slot assignment matches the preview (see the e2e `export.spec.ts` and `exportConsistency.spec.ts`).
