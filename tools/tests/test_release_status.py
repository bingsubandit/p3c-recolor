"""Tests for the bullet parser of tools/release_status.py. Run: python3 -m unittest tools/tests/test_release_status.py"""

import importlib.util
import os
import unittest

spec = importlib.util.spec_from_file_location(
    "release_status",
    os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "release_status.py"),
)
rs = importlib.util.module_from_spec(spec)
spec.loader.exec_module(rs)


class Bullets(unittest.TestCase):
    def test_continuation_lines_are_joined(self):
        body = "- first line\n  continues here\n  and here\n- second\n"
        self.assertEqual(
            rs.bullets(body), ["first line continues here and here", "second"]
        )

    def test_nested_bullets_and_their_continuations_are_skipped(self):
        body = "- top\n  - nested\n    nested more\n  back to top?\n- next\n"
        self.assertEqual(rs.bullets(body), ["top", "next"])

    def test_after_marker_reads_the_following_list(self):
        body = "Intro\nIn progress:\n\n- a\n  b\n- c\n\nRemaining:\n\n- other\n"
        self.assertEqual(rs.bullets(body, "In progress:"), ["a b", "c"])

    def test_inline_value_does_not_collect_the_next_sections_bullets(self):
        body = "In progress: none.\n\nRemaining in stage 0:\n\n- the rehearsal\n"
        self.assertEqual(rs.bullets(body, "In progress:"), ["none."])

    def test_heading_line_marker_without_colon_skips_the_line(self):
        body = "Open technical items (none has a fix yet):\n\n- one\n- two\n"
        self.assertEqual(rs.bullets(body, "Open technical items"), ["one", "two"])

    def test_paragraph_after_the_list_ends_it(self):
        self.assertEqual(rs.bullets("- a\n\nNext paragraph\n- b\n"), ["a"])


if __name__ == "__main__":
    unittest.main()
