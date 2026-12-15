#!/usr/bin/env python3
"""Checks the active shared documents (plan v2, stage 0P): the entry point stays usable by any contributor.

Usage: check_docs.py [ROOT]      (default: the repository root; exit code 1 on any problem)

Checked files (the active shared documents): AGENTS.md, README.md, docs/workflows/*.md, project/handoff.md.
Historical files (dated handoffs, research, old plans) and the Claude adapter (CLAUDE.md, .claude/) are not scanned
for the rules below, except where stated.

  * every relative Markdown link resolves to an existing file or directory (fragments and http(s)/mailto links
    are skipped; text inside code fences and inline code is ignored);
  * project/handoff.md has the required handoff fields as headings: Commit, Last verified result,
    Open work and artifacts, Next executable action, Expected output, Blocker, Owner, Stop condition;
  * no absolute machine path (/home/user, /tmp/claude-, /Users/) and no assistant session URL (claude.ai/code/session_)
    in the checked files;
  * AGENTS.md keeps its managed Sudsy block (both markers), and CLAUDE.md is a thin wrapper that imports AGENTS.md;
  * each dated handoff (project/handoff-*.md) links to its successor within its first 5 lines.
"""

import re
import sys
from pathlib import Path

REQUIRED_FIELDS = [
    "Commit",
    "Last verified result",
    "Open work and artifacts",
    "Next executable action",
    "Expected output",
    "Blocker",
    "Owner",
    "Stop condition",
]
FORBIDDEN = [
    (re.compile(r"/home/user\b"), "absolute machine path /home/user"),
    (re.compile(r"/tmp/claude-"), "absolute machine path /tmp/claude-"),
    (re.compile(r"/Users/"), "absolute machine path /Users/"),
    (re.compile(r"claude\.ai/code/session_"), "assistant session URL"),
]
LINK = re.compile(r"(?<!\!)\[[^\]\n]*\]\(([^)\s]+)(?:\s+\"[^\"]*\")?\)")
FENCE = re.compile(r"^\s*(```|~~~)")


def active_files(root: Path):
    files = [root / "AGENTS.md", root / "README.md", root / "project" / "handoff.md"]
    files += sorted((root / "docs" / "workflows").glob("*.md"))
    return files


def prose_lines(text: str):
    """(line number, text with inline code removed) for lines outside code fences."""
    fenced = False
    for n, line in enumerate(text.splitlines(), 1):
        if FENCE.match(line):
            fenced = not fenced
            continue
        if fenced:
            continue
        yield n, re.sub(r"`[^`\n]*`", "", line)


def check_links(root: Path, path: Path, text: str):
    problems = []
    for n, line in prose_lines(text):
        for target in LINK.findall(line):
            if re.match(r"^[a-z][a-z0-9+.-]*:", target) or target.startswith("#"):
                continue
            rel = target.split("#", 1)[0]
            if not rel:
                continue
            if not (path.parent / rel).exists():
                problems.append(f"{path.relative_to(root)}:{n}: broken link {target}")
    return problems


def check_forbidden(root: Path, path: Path, text: str):
    problems = []
    for n, line in enumerate(text.splitlines(), 1):
        for pattern, what in FORBIDDEN:
            if pattern.search(line):
                problems.append(f"{path.relative_to(root)}:{n}: {what}")
    return problems


def check_handoff(root: Path):
    path = root / "project" / "handoff.md"
    if not path.exists():
        return ["project/handoff.md: missing"]
    headings = set()
    for _, line in prose_lines(path.read_text()):
        m = re.match(r"^#{1,6}\s+(.*?)\s*$", line)
        if m:
            headings.add(re.sub(r"[*_`]", "", m.group(1)).strip().lower())
    return [
        f"project/handoff.md: missing required field heading '{f}'"
        for f in REQUIRED_FIELDS
        if f.lower() not in headings
    ]


def check_wrappers(root: Path):
    problems = []
    agents = (root / "AGENTS.md").read_text() if (root / "AGENTS.md").exists() else ""
    for marker in ("<!-- sudsy:start -->", "<!-- sudsy:end -->"):
        if marker not in agents:
            problems.append(f"AGENTS.md: managed Sudsy block marker {marker} missing")
    claude = root / "CLAUDE.md"
    if claude.exists() and not re.search(r"^@AGENTS\.md\s*$", claude.read_text(), re.M):
        problems.append("CLAUDE.md: must import AGENTS.md (line '@AGENTS.md')")
    for old in sorted((root / "project").glob("handoff-*.md")):
        head = "\n".join(old.read_text().splitlines()[:5])
        if not re.search(
            r"\]\((?:\./)?(?:handoff[^)]*\.md)\)|`(?:project/)?handoff[^`]*\.md`", head
        ):
            problems.append(
                f"{old.relative_to(root)}: no link to its successor in the first 5 lines"
            )
    return problems


def main(argv):
    root = (
        Path(argv[1]).resolve()
        if len(argv) > 1
        else Path(__file__).resolve().parent.parent
    )
    problems = []
    for path in active_files(root):
        if not path.exists():
            problems.append(f"{path.relative_to(root)}: missing")
            continue
        text = path.read_text()
        problems += check_links(root, path, text)
        problems += check_forbidden(root, path, text)
    problems += check_handoff(root)
    problems += check_wrappers(root)
    if problems:
        print("\n".join(problems))
        print(f"check_docs: {len(problems)} problem(s)")
        return 1
    print(f"check_docs: OK ({len(active_files(root))} files)")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
