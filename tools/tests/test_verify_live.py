import hashlib
import http.server
import json
import os
import subprocess
import sys
import tempfile
import threading
import unittest

TOOL = os.path.join(os.path.dirname(__file__), "..", "verify_live.py")


def manifest(body, build="abc1234 · 2026-12-15"):
    h = hashlib.sha256(body).hexdigest()
    return {
        "sourceSha": "abc1234" * 5 + "abcde",
        "buildId": build,
        "assetsDigest": hashlib.sha256(f"{h}  index.html".encode()).hexdigest(),
        "assets": {"index.html": h},
    }


class Handler(http.server.BaseHTTPRequestHandler):
    files = {}

    def do_GET(self):
        name = self.path.split("?")[0].lstrip("/")
        if name not in self.files:
            self.send_response(404)
            self.end_headers()
            return
        self.send_response(200)
        self.end_headers()
        self.wfile.write(self.files[name])

    def log_message(self, *a):
        pass


class VerifyLive(unittest.TestCase):
    def run_tool(self, live_body, live_build):
        body = b"<html>candidate</html>"
        Handler.files = {
            "manifest.json": json.dumps(manifest(live_body, live_build)).encode(),
            "index.html": live_body,
        }
        srv = http.server.HTTPServer(("127.0.0.1", 0), Handler)
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        with tempfile.TemporaryDirectory() as d:
            m, out = os.path.join(d, "m.json"), os.path.join(d, "out.json")
            json.dump(manifest(body), open(m, "w"))
            r = subprocess.run(
                [
                    sys.executable,
                    TOOL,
                    "--url",
                    f"http://127.0.0.1:{srv.server_port}",
                    "--manifest",
                    m,
                    "--tries",
                    "2",
                    "--interval",
                    "0",
                    "--out",
                    out,
                ],
                capture_output=True,
                text=True,
            )
            srv.shutdown()
            return r.returncode, json.load(open(out))

    def test_match(self):
        code, s = self.run_tool(b"<html>candidate</html>", "abc1234 · 2026-12-15")
        self.assertEqual(code, 0)
        self.assertTrue(s["ok"])
        self.assertEqual(s["tries"], 1)

    def test_mismatch_retries_then_fails(self):
        code, s = self.run_tool(b"<html>old</html>", "old0000 · 2026-12-14")
        self.assertEqual(code, 1)
        self.assertFalse(s["ok"])
        self.assertEqual(s["tries"], 2)


if __name__ == "__main__":
    unittest.main()
