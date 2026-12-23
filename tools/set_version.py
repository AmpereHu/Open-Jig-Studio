#!/usr/bin/env python3
"""Set the version shown in the app (js/version.js) to a release tag and rebuild dist/.

    python3 tools/set_version.py v2026.12.16-1000          # before the release commit
    python3 tools/set_version.py --check v2026.12.16-1000  # compare only (deploy_if_tagged.sh)

The tag must be vYYYY.MM.DD-HHMM. Commit frontend/js/version.js and dist/index.html, then tag that commit.
"""
import argparse
import re
import sys
from pathlib import Path

import build_single_file

ROOT = Path(__file__).resolve().parent.parent
WEB = ROOT / "frontend"  # the web app
VERSION_FILE = WEB / "js" / "version.js"
TAG_FORMAT = re.compile(r"v\d{4}\.\d{2}\.\d{2}-\d{4}")
DECLARATION = re.compile(r"(?m)^(export const APP_VERSION = ')([^']*)(';)$")


def read_version() -> str:
    """Return APP_VERSION (also used by tools/check.py); ValueError when missing or malformed."""
    m = DECLARATION.search(VERSION_FILE.read_text(encoding="utf-8"))
    if not m:
        raise ValueError("js/version.js: APP_VERSION declaration not found")
    if not TAG_FORMAT.fullmatch(m.group(2)):
        raise ValueError(f"js/version.js: APP_VERSION {m.group(2)!r} is not a vYYYY.MM.DD-HHMM tag")
    return m.group(2)


def check(tag: str) -> int:
    current = read_version()
    if current != tag:
        raise ValueError(f"js/version.js says {current} but the tag is {tag}: run "
                         "python3 tools/set_version.py <new tag>, commit, and release with that tag")
    print(f"js/version.js matches {tag}")
    return 0


def write(tag: str) -> int:
    if not TAG_FORMAT.fullmatch(tag):
        raise ValueError(f"{tag!r} is not a vYYYY.MM.DD-HHMM tag")
    text, n = DECLARATION.subn(lambda m: m.group(1) + tag + m.group(3), VERSION_FILE.read_text(encoding="utf-8"))
    if n != 1:
        raise ValueError("js/version.js: APP_VERSION declaration not found")
    VERSION_FILE.write_text(text, encoding="utf-8")
    print(f"js/version.js: {tag}")
    return build_single_file.main()


def main() -> int:
    ap = argparse.ArgumentParser(description="Set or check the version shown in the app.")
    ap.add_argument("tag", help="release tag, vYYYY.MM.DD-HHMM")
    ap.add_argument("--check", action="store_true", help="only compare js/version.js with the tag")
    args = ap.parse_args()
    try:
        return check(args.tag) if args.check else write(args.tag)
    except ValueError as e:
        print(f"error: {e}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
