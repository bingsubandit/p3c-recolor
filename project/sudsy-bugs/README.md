# sudsy bug reports

## 1. Formatter emits unparsable output: no-semicolon statement, line comment, then a block statement (sudsy 0.0.4)

repro1.js (also fails as .ts):

```js
f()
// c
{}
```

`sudsy format --check repro1.js`:

```
error: repro1.js: internal error, file not changed: the rewritten source does not parse: Expected a semicolon or an implicit semicolon after a statement, but found none
```

All of these are needed:

- The previous statement has no semicolon. `f();` formats fine.
- A `//` line comment sits between the statement and the block. `/* c */` formats fine, and so does no comment.
- The next statement is a bare block `{ ... }`. It can be empty or `{ x() }`.

A blank line between `f()` and the comment still triggers it. The previous statement can be a call, `const a = 1` or `const a = () => {}`.

Found in a real file, app/src/lib/stubModel.ts in p3c-recolor, which uses bare `{ }` blocks after statements written without semicolons.

## 2. Markdown tables are re-aligned on format: editing the widest cell rewrites every row (sudsy 0.0.4)

This is by design (aligned tables), but it makes diffs large and there is no option to turn it off.

t.md, as written (unpadded):

```md
| a                       | b   |
| ----------------------- | --- |
| short                   | x   |
| a much longer cell here | yy  |
```

`npx @sudsylint/sudsy@0.0.4 format t.md` prints `1 file(s) checked, 1 reformatted, 0 unchanged` and gives:

```md
| a                       | b   |
| ----------------------- | --- |
| short                   | x   |
| a much longer cell here | yy  |
```

A second `format` prints `0 reformatted, 1 unchanged`: it is deterministic and idempotent.

Edit only the widest cell (`a much longer cell here` to `a much longer cell here, edited`), then format: `diff` of the 4-line file is 10 lines (every row changed, including the separator row), for a one-cell edit. Editing a cell that is not the widest changes only its own row. A table with 30 rows and one long cell gives a diff of the whole table (plate-v3-unit-design.md: about 136 lines; data/measurements/README.md).

Config workaround: none found.

- `sudsy config print t.md` lists the markdown format options: `indent_size`, `final_newline`, `end_of_line`, `embedded_language_formatting`, `keep_together_kinds`. No table option. `markdown: format: table_align: false` gives `error: sudsy.yaml:3:18: format option table_align: unknown (known: ...)`.
- `embedded_language_formatting: off` in a per-path override (`overrides: - files: ["**/*.md"]`) does not change the table padding.
- `exclude: ["**/*.md"]` skips the files in `sudsy check` and `format` without a path. Naming a file explicitly (`sudsy format t.md`) still formats it. Since Dec 4 2026 the repo's sudsy.yaml no longer excludes `project/**` or `data/**` (Maia: keep the formatted layout, no exclusions without good reason), so these files are formatted and checked like the rest.
- Practical: the formatted layout is kept (Maia's decision, Dec 4); edit tables in that layout and expect a one-cell edit in the widest column to rewrite the table; to prove a diff has no number changes compare with whitespace collapsed (`git diff -w` does not ignore the dashes; use `--word-diff`).

Note on `no-eval` at tools/dump_calplate_v3.py:25: true by the rule's letter, false positive in substance: the `exec` runs a patched head of the repo's own generator source, not external input (the line already carries `sudsy-disable-next-line no-eval`).

## 3. Markdown formatter rewrites bare `*` characters to `_` (sudsy 0.0.4)

r.md:

```md
Scratch branches: sim-_, rebake-_.
```

`npx @sudsylint/sudsy@0.0.4 format r.md` prints `1 file(s) checked, 1 reformatted, 0 unchanged` and the file becomes:

```md
Scratch branches: sim-_, rebake-_.
```

The text now names different branches (a glob became a name ending in an underscore). Notes from the variants tried:

- Two or more bare `*` in one paragraph are needed: they are read as one emphasis pair and rewritten to the `_` form. A single `sim-*` in a line (`x sim-*`) is left alone.
- With three (`sim-*, rebake-*, claude/*.`) the first stays and the others change: `sim-*, rebake-_, claude/_.`
- The `*` is not emphasis: it follows `-` or `/` and is followed by `,` or `.`, so it has no word to emphasise.

Workaround: write an ellipsis or a word instead of `*` (tools/release_status.py does this), or put the glob in backticks (inline code is left alone).

Found in RELEASE_STATUS.md, generated from a handoff bullet that listed `sim-*` and other branch globs.
