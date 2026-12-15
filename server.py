#!/usr/bin/env python3
"""Open Jig Studio — local development server (Python stdlib only).

Serves this repository directory so the ES-module version can be
tested locally without CORS issues:

    python3 server.py              # http://localhost:8000, opens browser
    python3 server.py --port 5173  # custom port
    python3 server.py --no-open    # do not open a browser

No third-party packages are required (see requirements.txt).
Stop with Ctrl+C.
"""
import argparse
import functools
import http.server
import socketserver
import sys
import webbrowser
from pathlib import Path

ROOT = Path(__file__).resolve().parent

MIME_TYPES = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".mjs": "text/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".ico": "image/x-icon",
    ".md": "text/markdown; charset=utf-8",
}


class Handler(http.server.SimpleHTTPRequestHandler):
    def guess_type(self, path):
        suffix = Path(path).suffix.lower()
        if suffix in MIME_TYPES:
            return MIME_TYPES[suffix]
        return super().guess_type(path)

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

    handler = functools.partial(Handler, directory=str(ROOT))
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
    print(f"Serving {ROOT} — press Ctrl+C to stop.")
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
