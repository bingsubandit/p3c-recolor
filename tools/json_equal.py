#!/usr/bin/env python3
"""Compare two JSON files as parsed values (formatting and key order ignored).

Usage: python3 tools/json_equal.py A.json B.json
Prints True or False; exit 0 if equal, 1 if different, 2 on a read or parse error.
"""

import json
import sys


def json_equal(a, b):
    with open(a, encoding="utf-8") as fa, open(b, encoding="utf-8") as fb:
        return json.load(fa) == json.load(fb)


def main(argv):
    if len(argv) != 3:
        print(__doc__, file=sys.stderr)
        return 2
    try:
        equal = json_equal(argv[1], argv[2])
    except (OSError, ValueError) as e:
        print(f"error: {e}", file=sys.stderr)
        return 2
    print(equal)
    return 0 if equal else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv))
