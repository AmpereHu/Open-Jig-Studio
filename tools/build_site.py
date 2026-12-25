#!/usr/bin/env python3
"""Stage the deployable static site into public/ (for Cloudflare Workers Static Assets).

Only an explicit allowlist is copied, so repo-only files (tools/, docs/,
server.py, README, data/ sources, dist/) are never published.

    python3 tools/build_site.py   # then: npx wrangler deploy   (see wrangler.jsonc)

public/ is a build artefact and is gitignored.
"""
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WEB = ROOT / "frontend"  # the web app
OUT = ROOT / "public"

# Everything the module version of the app needs at runtime.
FILES = ["index.html", "favicon.ico", "manifest.webmanifest"]
DIRS = ["css", "js", "assets"]


def main() -> int:
    if OUT.exists():
        shutil.rmtree(OUT)
    OUT.mkdir()
    for f in FILES:
        shutil.copy2(WEB / f, OUT / f)
    for d in DIRS:
        shutil.copytree(WEB / d, OUT / d, ignore=shutil.ignore_patterns(".DS_Store"))
    n = sum(1 for p in OUT.rglob("*") if p.is_file())
    print(f"staged {n} files into {OUT.relative_to(ROOT)}/")
    return 0


if __name__ == "__main__":
    sys.exit(main())
