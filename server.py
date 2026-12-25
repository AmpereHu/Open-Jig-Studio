#!/usr/bin/env python3
"""Open Jig Studio — local development server (Python stdlib only).

Serves frontend/ so the ES-module version can be
tested locally without CORS issues:

    python3 server.py              # http://localhost:8000, opens browser
    python3 server.py --port 5173  # custom port
    python3 server.py --no-open    # do not open a browser

Under chassis/ only the built-in packs (chassis/packs/*.ojc and index.json) are served, and hidden
files (.git and the like) never are: the folder holds the maintainer's STEP models, photos and notes,
and --host 0.0.0.0 shows the server to the whole LAN.

No third-party packages are required (see requirements.txt).
Stop with Ctrl+C.
"""
import argparse
import functools
import http.server
import os
import posixpath
import socketserver
import sys
import urllib.parse
import webbrowser
from pathlib import Path

ROOT = Path(__file__).resolve().parent
WEB = ROOT / "frontend"
CHASSIS = ROOT / "chassis"

MIME_TYPES = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".mjs": "text/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".webmanifest": "application/manifest+json; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".ico": "image/x-icon",
    ".md": "text/markdown; charset=utf-8",
}


def served(url_path):
    """Whether this server hands out a path. chassis/ holds the maintainer's data (STEP, photos, notes):
    only the built-in packs and their index leave it. Hidden files (.git and the like) never do.
    A first check on the name only: send_head() also asks the disk (opens_chassis_data)."""
    path = urllib.parse.unquote(url_path.split("?", 1)[0].split("#", 1)[0])
    parts = [p.lower() for p in posixpath.normpath(path).split("/") if p]
    if any(p.startswith(".") for p in parts):
        return False
    if parts[:1] == ["chassis"]:
        return len(parts) == 3 and parts[1] == "packs" and (parts[2] == "index.json" or parts[2].endswith(".ojc"))
    return True


def opens_chassis_data(file_path):
    """Whether the file the server would open lies in chassis/ and is not a built-in pack or their index.
    Decided on the disk, not by name: the disk may take CHASSIS, chaſſis and other spellings for chassis,
    and a link may lead there."""
    path = Path(file_path).resolve()
    for folder in (path, *path.parents):
        try:
            if os.path.samefile(folder, CHASSIS):
                break
        except OSError:
            continue  # not there
    else:
        return False
    try:
        in_packs = os.path.samefile(path.parent, CHASSIS / "packs")
    except OSError:
        in_packs = False
    name = path.name.lower()
    return not (in_packs and (name == "index.json" or name.endswith(".ojc")))


class Handler(http.server.SimpleHTTPRequestHandler):
    def guess_type(self, path):
        suffix = Path(path).suffix.lower()
        if suffix in MIME_TYPES:
            return MIME_TYPES[suffix]
        return super().guess_type(path)

    def translate_path(self, path):
        """The web app lives in frontend/; the built-in packs stay in chassis/ beside it."""
        found = super().translate_path(path)
        parts = Path(os.path.relpath(found, self.directory)).parts
        if parts and parts[0].lower() == "chassis":
            return str(CHASSIS.joinpath(*parts[1:]))
        return found

    def send_head(self):
        if not served(self.path) or opens_chassis_data(self.translate_path(self.path)):
            self.send_error(404, "Not found")
            return None
        return super().send_head()

    def end_headers(self):
        # Dev server: always serve fresh files.
        self.send_header("Cache-Control", "no-store, no-cache, must-revalidate")
        self.send_header("Pragma", "no-cache")
        self.send_header("Expires", "0")
        super().end_headers()


class Server(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
    allow_reuse_address = True


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Open Jig Studio local development server (stdlib only).")
    parser.add_argument("--port", type=int, default=8000,
                        help="port to listen on (default: 8000)")
    parser.add_argument("--host", default="127.0.0.1",
                        help="interface to bind (default: 127.0.0.1; "
                             "use 0.0.0.0 for LAN access)")
    parser.add_argument("--no-open", action="store_true",
                        help="do not open a browser automatically")
    args = parser.parse_args()

    handler = functools.partial(Handler, directory=str(WEB))
    try:
        httpd = Server((args.host, args.port), handler)
    except OSError as exc:
        print(f"error: cannot listen on {args.host}:{args.port} ({exc}).",
              file=sys.stderr)
        print("The port may already be in use — try another one, "
              "e.g. python3 server.py --port 8001", file=sys.stderr)
        return 1

    url = f"http://{args.host}:{args.port}/"
    print(f"Open Jig Studio dev server: {url}")
    print(f"Serving {WEB} — press Ctrl+C to stop.")
    if not args.no_open:
        webbrowser.open(url)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\nStopped.")
    finally:
        httpd.server_close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
