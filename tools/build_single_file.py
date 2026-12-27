#!/usr/bin/env python3
"""Bundle the modular Open Jig Studio sources into dist/index.html (single file).

Inlines css/themes.css + css/app.css and concatenates the ES modules in
dependency order, stripping import/export syntax. Three.js stays a CDN
module (import map in index.html), so the single file still needs network access for the 3D
preview and STL export, but it can be opened by double-clicking
(no local server / module CORS issues).

Usage: python3 tools/build_single_file.py
"""
import base64
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WEB = ROOT / "frontend"  # the web app

# Concatenation order: state/helpers first, feature modules next,
# locales + i18n runtime early (t() used everywhere), app (themes + init) last
# single-file execution order. Function declarations hoist across the
# whole script; consts are defined before init runs.
MODULE_ORDER = [
    "js/data/plates.js",
    "js/version.js",
    "js/locales/zh-TW.js",
    "js/locales/en.js",
    "js/locales/ja.js",
    "js/locales/index.js",
    "js/spring-specs.js",
    "js/corner-specs.js",
    "js/brake-shape.js",
    "js/corner-track.js",
    "js/track-parts.js",
    "js/state.js",
    "js/i18n.js",
    "js/disclaimer.js",
    "js/about.js",
    "js/pages.js",
    "js/layout.js",
    "js/tool-bar.js",
    "js/canvas2d.js",
    "js/objects.js",
    "js/groups.js",
    "js/plate-colors.js",
    "js/plate-items.js",
    "js/diff.js",
    "js/guide-lines.js",
    "js/fit-tools.js",
    "js/chassis-data.js",
    "js/chassis-pack.js",
    "js/chassis-tires.js",
    "js/chassis.js",
    "js/chassis-step.js",
    "js/chassis-mesh.js",
    "js/chassis-cut.js",
    "js/chassis-saw.js",
    "js/chassis-relief.js",
    "js/chassis-clear.js",
    "js/measure-snap.js",
    "js/cad-client.js",
    "js/chassis-align.js",
    "js/align-panel.js",
    "js/slots.js",
    "js/jig-set.js",
    "js/geometry.js",
    "js/curves.js",
    "js/stl-mesh.js",
    "js/jig-hold.js",
    "js/jig-template.js",
    "js/jig-pocket.js",
    "js/stl-solid.js",
    "js/exporters.js",
    "js/draft.js",
    "js/stl-export.js",
    "js/move3d.js",
    "js/outline3d.js",
    "js/clear3d.js",
    "js/pocket3d.js",
    "js/measure3d.js",
    "js/tongues.js",
    "js/motion.js",
    "js/chassis-flex.js",
    "js/screws.js",
    "js/linkage.js",
    "js/screws3d.js",
    "js/brakes.js",
    "js/brakes3d.js",
    "js/fit-check.js",
    "js/roller-fit.js",
    "js/rollers3d.js",
    "js/spring-dialog.js",
    "js/coils.js",
    "js/motion-panel.js",
    "js/motion3d.js",
    "js/motion2d.js",
    "js/tools3d.js",
    "js/tree3d.js",
    "js/gizmo.js",
    "js/view3d.js",
    "js/corner-sim.js",
    "js/flex-car.js",
    "js/assembly3d.js",
    "js/corner-car.js",
    "js/corner-3d.js",
    "js/flex-panel.js",
    "js/corner-panel.js",
    "js/track-stage.js",
    "js/track-editor.js",
    "js/build-plan.js",
    "js/build-guide.js",
    "js/agent-tools.js",
    "js/agent-link.js",
    "js/app.js",
]

CSS_ORDER = ["css/themes.css", "css/app.css"]


def strip_module_syntax(src: str, name: str) -> str:
    lines = []
    for line in src.splitlines():
        if re.match(r"\s*import\s", line):
            continue  # import ... from '...'; / import '...';
        line = re.sub(r"^export\s+(?=(?:async\s+)?function\s|const\s|let\s|var\s|class\s)", "", line)
        lines.append(line)
    out = "\n".join(lines)
    if re.search(r"(?m)^\s*(import|export)\s", out):
        raise SystemExit(f"error: leftover import/export syntax in {name}")
    if "</script" in out:
        raise SystemExit(f"error: '</script' sequence in {name} would break inlining")
    return out


def build_html() -> str:
    """Return the single-file HTML (also used by tools/check.py to detect a stale dist/)."""
    html = (WEB / "index.html").read_text(encoding="utf-8")

    css = "\n".join((WEB / p).read_text(encoding="utf-8") for p in CSS_ORDER)
    if "</style" in css:
        raise SystemExit("error: '</style' sequence in CSS would break inlining")
    html, n = re.subn(
        r'<link rel="stylesheet" href="css/themes\.css">\s*<link rel="stylesheet" href="css/app\.css">',
        lambda _m: "<style>\n" + css + "\n</style>",
        html,
    )
    if n != 1:
        raise SystemExit("error: stylesheet links not found in index.html")

    parts = []
    for rel in MODULE_ORDER:
        src = (WEB / rel).read_text(encoding="utf-8")
        parts.append(f"/* ===== {rel} ===== */\n" + strip_module_syntax(src, rel))
    bundle = '"use strict";\n' + "\n".join(parts)

    html, n = re.subn(
        r'<script type="module" src="js/app\.js"></script>',
        lambda _m: "<script>\n" + bundle + "\n</script>",
        html,
    )
    if n != 1:
        raise SystemExit("error: module script tag not found in index.html")

    # Inline the icon so the single file keeps its favicon/brand mark.
    svg = (WEB / "assets" / "icon.svg").read_bytes()
    data_uri = "data:image/svg+xml;base64," + base64.b64encode(svg).decode()
    html = html.replace('href="assets/icon.svg"', f'href="{data_uri}"')
    html = html.replace('src="assets/icon.svg"', f'src="{data_uri}"')
    html = re.sub(r'<link rel="icon" href="favicon\.ico"[^>]*/>\s*', "", html)
    html = re.sub(r'<link rel="apple-touch-icon"[^>]*/>\s*', "", html)
    html = re.sub(r'<link rel="manifest"[^>]*/>\s*', "", html)  # a file on disk is not installed
    return html


def main() -> int:
    html = build_html()
    dist = ROOT / "dist"
    dist.mkdir(exist_ok=True)
    out = dist / "index.html"
    out.write_text(html, encoding="utf-8")
    print(f"wrote {out} ({out.stat().st_size:,} bytes)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
