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
