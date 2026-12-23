#!/usr/bin/env python3
"""Generate frontend/js/data/plates.js from data/plates.json (the single source of truth).

The app imports PLATES from frontend/js/data/plates.js; data/plates.json is the
canonical, human/tool-editable data. Edit the JSON, then run:

    python3 tools/build_plates.py          # rewrite frontend/js/data/plates.js
    python3 tools/build_plates.py --check  # exit 1 if frontend/js/data/plates.js is stale

Runtime-only fields are kept; `area` (DXF bookkeeping, unused by the app) is
dropped. tools/check.py runs the --check comparison before every push.
"""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WEB = ROOT / "frontend"  # the web app
SOURCE = ROOT / "data" / "plates.json"
TARGET = WEB / "js" / "data" / "plates.js"
DROP_FIELDS = {"area"}
REQUIRED_FIELDS = ("id", "outline", "holes", "w", "h")

HEADER = (
    "// Open Jig Studio — 28 carbon-plate outlines/holes/slots (mm, centred at origin).\n"
    "// Derived from DXF data shared by @gomiaru on X; included and redistributed with the author's permission — see README disclaimer.\n"
)


def load_plates():
    plates = json.loads(SOURCE.read_text(encoding="utf-8"))
    errors = []
    seen = set()
    for i, p in enumerate(plates):
        pid = p.get("id")
        for f in REQUIRED_FIELDS:
            if f not in p:
                errors.append(f"plate #{i} (id={pid!r}) missing field {f!r}")
        if not isinstance(pid, str):
            errors.append(f"plate #{i} id must be a string (project files reference it), got {pid!r}")
        if pid in seen:
            errors.append(f"duplicate plate id {pid!r}")
        seen.add(pid)
        if len(p.get("outline", [])) < 3:
            errors.append(f"plate {pid!r} outline has fewer than 3 points")
        for h in p.get("holes", []):
            if len(h) != 3 or h[2] <= 0:
                errors.append(f"plate {pid!r} hole {h!r} must be [x, y, r] with r > 0")
    return plates, errors


def render(plates) -> str:
    body = [{k: v for k, v in p.items() if k not in DROP_FIELDS} for p in plates]
    return HEADER + "export const PLATES = " + json.dumps(body, separators=(",", ":"), ensure_ascii=False) + ";\n"


def main() -> int:
    plates, errors = load_plates()
    if errors:
        print("error: data/plates.json is invalid:", file=sys.stderr)
        for e in errors:
            print("-", e, file=sys.stderr)
        return 1
    out = render(plates)
    if "--check" in sys.argv[1:]:
        if TARGET.read_text(encoding="utf-8") != out:
            print("frontend/js/data/plates.js is stale: run python3 tools/build_plates.py", file=sys.stderr)
            return 1
        print(f"frontend/js/data/plates.js matches data/plates.json ({len(plates)} plates)")
        return 0
    TARGET.write_text(out, encoding="utf-8")
    print(f"wrote {TARGET.relative_to(ROOT)} ({len(plates)} plates)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
