#!/usr/bin/env python3
"""Pre-push checks for Open Jig Studio. Run before every push:

    python3 tools/check.py

Catches the failures that have actually bitten this project:
- a JS syntax error in any module (one stray apostrophe kills the whole app)
- locale key drift between zh-TW / en / ja, and t()/data-i18n keys that do not exist
- data-i18n on an element with children (applyI18n wipes them), and locale
  values that contain HTML markup
- an element id the JS looks up that no longer exists in the page
- stale wording left behind after a policy change (licence, attribution)
- plate library count changing unexpectedly, or js/data/plates.js out of sync
  with data/plates.json
- a missing or malformed release version in js/version.js
- modules the single-file bundler cannot handle (missing from MODULE_ORDER,
  duplicate top-level names, export forms it does not strip), and a
  dist/index.html that no longer matches the sources
Exits non-zero and prints every failure it finds.
"""
import base64
import json
import re
import shutil
import subprocess
import sys
import tempfile
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WEB = ROOT / "frontend"  # the web app
sys.path.insert(0, str(ROOT / "tools"))
import build_plates  # noqa: E402
import build_single_file  # noqa: E402
import set_version  # noqa: E402

failures = []
NODE = shutil.which("node")
LOCALE_FILES = ("zh-TW.js", "en.js", "ja.js")
EXPECTED_PLATES = 28


def node_check(path: Path, label: str):
    r = subprocess.run([NODE, "--check", str(path)], capture_output=True, text=True)
    if r.returncode != 0:
        failures.append(f"JS syntax error in {label}:\n{r.stderr.strip()}")


def check_js_syntax():
    if not NODE:
        failures.append("node not found; JS syntax NOT checked")
        return
    for js in sorted(WEB.glob("js/**/*.js")):
        node_check(js, str(js.relative_to(ROOT)))
    for js in sorted([*ROOT.glob("tools/*.mjs"), *ROOT.glob("backend/worker/*.js"), *ROOT.glob("backend/tests/*.mjs")]):
        node_check(js, str(js.relative_to(ROOT)))


def locale_keys(name):
    text = (WEB / "js" / "locales" / name).read_text(encoding="utf-8")
    return set(re.findall(r'^\s*"([^"]+)":', text, re.M))


def check_locale_parity():
    sets = {n: locale_keys(n) for n in LOCALE_FILES}
    base = sets["zh-TW.js"]
    for name, keys in sets.items():
        if keys != base:
            failures.append(
                f"locale {name}: missing {sorted(base - keys)}, extra {sorted(keys - base)}"
            )
    return base


# Static key references: t('k'), tIn(x, 'k'), data-i18n="k", data-i18n-attr="attr:k;…",
# and 'disclaimer.NNN' / 'consent.NNN' / 'chassisError.x' literals that reach t() through a variable.
KEY_REF_PATTERNS = [
    re.compile(r"""\bt\(\s*['"]([\w.\-]+)['"]\s*[,)]"""),
    re.compile(r"""\btIn\([^,()]+,\s*['"]([\w.\-]+)['"]\s*[,)]"""),
    re.compile(r"""['"]((?:disclaimer|consent)\.\d{3}|chassisError\.\w+)['"]"""),
]


def check_locale_refs(keys):
    refs = {}
    for js in sorted(WEB.glob("js/**/*.js")):
        if "locales" in js.parts or js.parts[-2:] == ("data", "plates.js"):
            continue
        text = js.read_text(encoding="utf-8")
        for pat in KEY_REF_PATTERNS:
            for k in pat.findall(text):
                refs.setdefault(k, js.relative_to(ROOT))
    html = (WEB / "index.html").read_text(encoding="utf-8")
    for k in re.findall(r'data-i18n="([^"]+)"', html):
        refs.setdefault(k, "index.html")
    for spec in re.findall(r'data-i18n-attr="([^"]+)"', html):
        for pair in spec.split(";"):
            if ":" in pair:
                refs.setdefault(pair.split(":", 1)[1].strip(), "index.html")
    for k, where in sorted(refs.items()):
        if k not in keys:
            failures.append(f"locale key {k!r} used in {where} but missing from zh-TW.js")


class _I18nChildFinder(HTMLParser):
    """Find data-i18n elements that contain child elements: applyI18n sets
    textContent on them, which silently deletes the children (and their ids)."""
    VOID = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"}

    def __init__(self):
        super().__init__()
        self.stack = []  # [tag, i18n_key or None, line]
        self.bad = []

    def handle_starttag(self, tag, attrs):
        if self.stack and self.stack[-1][1]:
            self.bad.append((self.stack[-1][1], self.stack[-1][2], tag))
        if tag in self.VOID:
            return
        self.stack.append([tag, dict(attrs).get("data-i18n"), self.getpos()[0]])

    def handle_endtag(self, tag):
        for i in range(len(self.stack) - 1, -1, -1):
            if self.stack[i][0] == tag:
                del self.stack[i:]
                break


def check_i18n_markup():
    finder = _I18nChildFinder()
    finder.feed((WEB / "index.html").read_text(encoding="utf-8"))
    for key, line, child in finder.bad:
        failures.append(f"index.html:{line}: data-i18n=\"{key}\" element contains <{child}>; wrap the text in its own <span data-i18n>")
    # Locale values are plain text: markup lives in the JS that renders them, so a translation
    # cannot break an element id or leave a tag open.
    entry = re.compile(r'^\s*("(?:[^"\\]|\\.)*")\s*:\s*("(?:[^"\\]|\\.)*"),?\s*$', re.M)
    for name in LOCALE_FILES:
        text = (WEB / "js/locales" / name).read_text(encoding="utf-8")
        for k, v in entry.findall(text):
            if re.search(r'</?[a-zA-Z]|="|">', json.loads(v)):
                failures.append(f"locale {name} {json.loads(k)!r}: contains markup; build the HTML in JS and keep the value plain text")


def check_plates():
    text = (WEB / "js" / "data" / "plates.js").read_text(encoding="utf-8")
    ids = re.findall(r'\{"id":"([^"]+)"', text)
    if len(ids) != EXPECTED_PLATES:
        failures.append(f"plate count is {len(ids)}, expected {EXPECTED_PLATES} (ids: {ids})")
    if len(set(ids)) != len(ids):
        failures.append(f"duplicate plate ids: {ids}")
    plates, errors = build_plates.load_plates()
    failures.extend(f"data/plates.json: {e}" for e in errors)
    if not errors and build_plates.render(plates) != text:
        failures.append("js/data/plates.js is out of sync with data/plates.json: run python3 tools/build_plates.py")
    return len(ids)


def check_version():
    try:
        set_version.read_version()
    except ValueError as e:
        failures.append(str(e))


# Top-level declarations: the bundler concatenates every module into one script
# scope, so a name declared in two modules silently shadows (functions) or
# breaks (const/let) the single-file build.
TOP_DECL = re.compile(r"^(?:export\s+)?(?:async\s+)?(?:function\*?\s+(\w+)|(?:const|let|var|class)\s+(\w+))", re.M)


def check_bundle():
    modules = {str(p.relative_to(WEB)) for p in WEB.glob("js/**/*.js")}
    order = set(build_single_file.MODULE_ORDER)
    if modules - order:
        failures.append(f"modules missing from MODULE_ORDER in tools/build_single_file.py: {sorted(modules - order)}")
    if order - modules:
        failures.append(f"MODULE_ORDER lists missing files: {sorted(order - modules)}")

    owners = {}
    for rel in build_single_file.MODULE_ORDER:
        path = WEB / rel
        if not path.exists():
            continue
        text = path.read_text(encoding="utf-8")
        if re.search(r"(?m)^\s*export\s+(\{|default\b|\*)", text):
            failures.append(f"{rel}: `export {{…}}` / `export default` / `export *` are not supported by the bundler")
        if re.search(r"(?m)^\s*import\s[^;]*$", text):
            failures.append(f"{rel}: multi-line import; the bundler strips imports line by line")
        for m in TOP_DECL.finditer(text):
            name = m.group(1) or m.group(2)
            if name in owners and owners[name] != rel:
                failures.append(f"top-level name {name!r} declared in both {owners[name]} and {rel}")
            owners.setdefault(name, rel)

    try:
        html = build_single_file.build_html()
    except SystemExit as e:
        failures.append(f"single-file build failed: {e}")
        return
    scripts = re.findall(r"<script>\n(.*?)\n</script>", html, re.S)
    if NODE and scripts:
        with tempfile.NamedTemporaryFile("w", suffix=".js", delete=False, encoding="utf-8") as f:
            f.write(scripts[-1])
        try:
            node_check(Path(f.name), "single-file bundle")
        finally:
            Path(f.name).unlink()
    dist = ROOT / "dist" / "index.html"
    if not dist.exists() or dist.read_text(encoding="utf-8") != html:
        failures.append("dist/index.html is stale: run python3 tools/build_single_file.py")


# Wording that must never come back. Add a line here whenever a
# licence/attribution/UI-label decision changes.
FORBIDDEN = [
    "redistribution permission not yet obtained",
    "permission has not yet",
    "not yet confirmed",
    "尚未取得授權",
    "待 @gomiaru 授權",
    "授權尚未確認",
    "許可はまだ",
    "再配布の許可は未確認",
    "閱讀完整免責聲明 （中文/English）",
    "僅供個人、非商業",
    "僅供個人非商業",
    "non-commercial use only",
    "Personal non-commercial use",
    "個人・非商用",
    "個人の非商業利用",
    "個人の非商用利用",
]
# Third-party names and source file names that must not appear in the public repo.
# Stored base64-encoded so this file does not itself publish them.
FORBIDDEN += [base64.b64decode(b).decode("utf-8") for b in (
    "U1VXQQ==",
    "MjAyNi0xMi0xMy5keGY=",
)]
SCAN_SUFFIXES = {".js", ".html", ".md", ".css"}
SKIP_DIRS = {"dist", "public", "graft", "node_modules"}


def check_forbidden():
    for path in sorted(ROOT.rglob("*")):
        if path.is_dir() or path.suffix not in SCAN_SUFFIXES:
            continue
        rel_parts = path.relative_to(ROOT).parts
        # chassis/ at the top: the chassis data and the maintainer's notes, a private repo of its own
        if rel_parts[0] == "chassis" or any(p in SKIP_DIRS or p.startswith(".") for p in rel_parts[:-1]) or path.name == "check.py":
            continue
        text = path.read_text(encoding="utf-8", errors="ignore")
        for bad in FORBIDDEN:
            if bad in text:
                failures.append(f"stale wording {bad!r} in {path.relative_to(ROOT)}")


ID_DEF = re.compile(r"""\bid=["']([A-Za-z][\w-]*)["']""")
ID_REF = re.compile(r"""['"]#([A-Za-z][\w-]*)(?=['" ])|getElementById\(\s*['"]([\w-]+)['"]""")
HEX_COLOUR = re.compile(r"(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$")


def check_chassis_data():
    """STEP models and built-in chassis packs never go into git: the repo is public."""
    if not shutil.which("git"):
        return
    r = subprocess.run(["git", "ls-files"], cwd=ROOT, capture_output=True, text=True)
    if r.returncode != 0:
        return  # not a git checkout (e.g. a downloaded archive)
    for name in r.stdout.splitlines():
        if name.startswith("chassis/"):
            failures.append(f"{name}: chassis/ holds the maintainer's notes and chassis data and must not be committed")
        elif name.lower().endswith((".step", ".stp", ".ojc")):
            failures.append(f"{name}: chassis data must not be committed")


def check_element_ids():
    """Every '#id' the JS looks up must exist in index.html or in markup the JS renders:
    renaming an id on one side only would stop that module's controls from being bound."""
    sources = {p: p.read_text(encoding="utf-8") for p in sorted((WEB / "js").glob("*.js"))}
    defined = set(ID_DEF.findall((WEB / "index.html").read_text(encoding="utf-8")))
    for text in sources.values():
        defined |= set(ID_DEF.findall(text))
    for path, text in sources.items():
        for a, b in ID_REF.findall(text):
            ref = a or b
            if ref not in defined and not HEX_COLOUR.match(ref):
                failures.append(f"{path.relative_to(ROOT)}: element id #{ref} exists neither in index.html nor in rendered markup")


def check_agent_tools():
    """The tools an AI agent is told of (mcp/tools.json) are the ones the page carries out."""
    told = {t["name"] for t in json.loads((ROOT / "mcp/tools.json").read_text(encoding="utf-8"))["tools"]}
    text = (WEB / "js/agent-tools.js").read_text(encoding="utf-8")
    done = set(re.findall(r"(?m)^  (\w+):\{args:", text))
    for name in sorted(told ^ done):
        failures.append(f"agent tool {name} is only in {'mcp/tools.json' if name in told else 'js/agent-tools.js'}")


def main():
    check_js_syntax()
    keys = check_locale_parity()
    check_locale_refs(keys)
    check_i18n_markup()
    check_element_ids()
    n_plates = check_plates()
    check_version()
    check_bundle()
    check_forbidden()
    check_chassis_data()
    check_agent_tools()
    if failures:
        print("CHECK FAILED")
        for f in failures:
            print("-", f)
        return 1
    print(
        f"OK: JS syntax clean, {len(keys)} locale keys x{len(LOCALE_FILES)} in parity and all referenced keys exist, "
        f"{n_plates} plates in sync with data/plates.json, bundle builds and dist/ is current, no stale wording"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
