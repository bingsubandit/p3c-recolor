<!-- sudsy:start -->

## Sudsy

This repo is formatted and linted with Sudsy (`sudsy.yaml`).

Claude Code runs Sudsy through hooks (`.claude/settings.json`): each edited file is linted (its new findings, or a note that it is clean), and when you stop the changed files are fixed and formatted. The hooks replace running `sudsy check` or `sudsy format`, also at the end. Formatting is automatic: never spend effort on whitespace, quotes or line length.

Check (without the hooks): `sudsy check` (exit 1 on an error or an unformatted file). Each finding shows its line and its fixes; a fix that needs a decision has an id (`fix ab12cd (unsafe)`). A report of more than 100 findings is one line per rule; `sudsy check --rule <id>` lists one rule.

Fix: `sudsy fix --unsafe` applies every safe and unsafe fix, unless one must be checked first; `sudsy fix --apply <id>,<id>` applies only the fixes named (suggestions too). Both then format and print what is left. Never edit by hand what `sudsy fix` does.

Explain a rule: `sudsy rules <id>`. Silence one line: `sudsy-disable-next-line <id>` in a comment; change a level in `sudsy.yaml`.

The MCP server `sudsy` (`.mcp.json`) offers the same as tools, and `search`: find code by its syntax (`console.log($$$ARGS)`), a grep that ignores spacing, comments and strings.

<!-- sudsy:end -->
