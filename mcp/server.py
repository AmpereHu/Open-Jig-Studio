#!/usr/bin/env python3
"""Open Jig Studio as an MCP server: an AI agent works in the app while the user watches (Python stdlib only).

    python3 mcp/server.py                    started by the MCP client, which talks to it on stdin/stdout
      --port 8765                            of the local web page; the next free one when it is taken
      --out "~/Open Jig Studio"              the only folder it writes projects and STL files to
      --no-open                              do not open a browser; the agent then names the address to open

The tools are described in tools.json and carried out in the page (frontend/js/agent-tools.js).
"""
import argparse
import base64
import json
import os
import re
import sys
import threading
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from bridge import Bridge, ToolError  # noqa: E402

VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"]  # MCP, those that open with initialize
MAX_PROJECT = 20 * 1024 * 1024
PROJECT_EXT = ".jig.json"
DEFS = json.loads((Path(__file__).resolve().parent / "tools.json").read_text(encoding="utf-8"))
TOOLS = {t["name"]: t for t in DEFS["tools"]}


def safe_name(name):
    """(base, extension) of a file name of the page: no folders, no characters a system refuses."""
    name = str(name)
    ext = next((e for e in (PROJECT_EXT, ".stl") if name.lower().endswith(e)), None)
    if not ext:
        raise ToolError("bad_file", "unexpected file type")
    base = re.sub(r'[\\/:*?"<>|\x00-\x1f\x7f]+', "-", name[:-len(ext)]).strip(" .-")
    while len(base.encode()) > 180:
        base = base[:-1]
    return base or "jig", ext


def write_files(folder, files):
    """Writes [{name, data: base64}] into folder and returns the paths. A file that exists is never replaced; when one
    cannot be written, none is kept."""
    done = []
    try:
        folder.mkdir(parents=True, exist_ok=True)
        for item in files:
            base, ext = safe_name(item["name"])
            data = base64.b64decode(item["data"], validate=True)
            for n in range(1, 10000):
                path = folder / (base + (f"-{n}" if n > 1 else "") + ext)
                try:
                    f = open(path, "xb")
                except FileExistsError:
                    continue
                done.append(path)
                with f:
                    f.write(data)
                break
            else:
                raise ToolError("cannot_write", "too many files with this name")
    except (OSError, ValueError, ToolError) as exc:
        for path in done:
            path.unlink(missing_ok=True)
        if isinstance(exc, ToolError):
            raise
        raise ToolError("cannot_write", f"Nothing was written to {folder}: {exc}") from exc
    return [str(p) for p in done]


def read_project(folder, args):
    if set(args) != {"path"} or not isinstance(args["path"], str):
        raise ToolError("bad_arguments", "open_project takes one argument, path")
    try:
        path = (folder / Path(args["path"]).expanduser()).resolve(strict=True)  # a relative one: in the output folder
        if not path.name.lower().endswith(PROJECT_EXT) or not path.is_file():
            raise ToolError("bad_file", "Only project files (.jig.json) can be opened.")
        if path.stat().st_size > MAX_PROJECT:
            raise ToolError("bad_file", "The project file is too large.")
        data = json.loads(path.read_text(encoding="utf-8-sig"), parse_constant=lambda c: None)
    except (OSError, RuntimeError) as exc:
        raise ToolError("cannot_read", f"The file cannot be read: {exc}") from exc
    except (ValueError, RecursionError) as exc:
        raise ToolError("bad_file", f"The file is not valid JSON: {exc}") from exc
    return {"data": data, "filename": path.name}


class App:
    def __init__(self, bridge, folder):
        self.bridge = bridge
        self.folder = folder

    def call(self, name, args):
        if not isinstance(args, dict):
            raise ToolError("bad_arguments", "arguments must be an object")
        if name == "open_project":
            args = read_project(self.folder, args)
        try:
            answer = self.bridge.call(name, args)
        except ToolError as exc:
            if exc.code != "page_closed" or not TOOLS[name]["annotations"]["readOnlyHint"]:
                raise
            answer = self.bridge.call(name, args)  # the page was reloading; asking twice does no harm
        result = dict(answer.get("result") or {})
        if answer.get("files"):
            result["files"] = write_files(self.folder, answer["files"])
        return result, answer.get("images") or []

    def answer(self, method, params):
        if method == "initialize":
            asked = params.get("protocolVersion")
            return {"protocolVersion": asked if asked in VERSIONS else VERSIONS[0], "capabilities": {"tools": {}},
                    "serverInfo": {"name": "open-jig-studio", "title": "Open Jig Studio", "version": "1.0.0"},
                    "instructions": DEFS["instructions"]}
        if method == "ping":
            return {}
        if method == "tools/list":
            return {"tools": DEFS["tools"]}
        if method == "tools/call":
            if params.get("name") not in TOOLS:
                raise LookupError(-32602, f"unknown tool: {params.get('name')}")
            try:
                args = params.get("arguments")
                result, images = self.call(params["name"], {} if args is None else args)
            except ToolError as exc:  # the agent reads it and can correct itself
                error = {"code": exc.code, "message": str(exc)}
                return {"content": [{"type": "text", "text": json.dumps({"error": error}, ensure_ascii=False)}], "isError": True}
            return {"content": [{"type": "text", "text": json.dumps(result, ensure_ascii=False)},
                                *({"type": "image", "mimeType": i["mimeType"], "data": i["data"]} for i in images)],
                    "structuredContent": result}
        raise LookupError(-32601, f"method not found: {method}")


def serve(app, lines, out):
    """One JSON-RPC message a line. Calls run beside the reading, so that a ping is answered meanwhile."""
    lock, jobs = threading.Lock(), []

    def send(message):
        with lock:
            out.write(json.dumps({"jsonrpc": "2.0", **message}, ensure_ascii=False).encode() + b"\n")
            out.flush()

    def work(key, method, params):
        try:
            send({"id": key, "result": app.answer(method, params)})
        except LookupError as exc:
            send({"id": key, "error": {"code": exc.args[0], "message": exc.args[1]}})
        except Exception as exc:  # a fault here must not leave the agent waiting
            print("open-jig-studio:", repr(exc), file=sys.stderr)
            send({"id": key, "error": {"code": -32603, "message": "internal error"}})

    for line in lines:
        if not line.strip():
            continue
        try:
            m = json.loads(line)
        except ValueError:
            send({"id": None, "error": {"code": -32700, "message": "not JSON"}})
            continue
        if not isinstance(m, dict) or not isinstance(m.get("method"), str) or not isinstance(m.get("params", {}), dict):
            if not isinstance(m, dict) or not ("result" in m or "error" in m):
                send({"id": m.get("id") if isinstance(m, dict) else None, "error": {"code": -32600, "message": "not a request"}})
            continue
        if "id" not in m:
            continue  # a notification
        job = threading.Thread(target=work, args=(m["id"], m["method"], m.get("params", {})), daemon=True)
        job.start()
        jobs = [j for j in jobs if j.is_alive()] + [job]
    for job in jobs:
        job.join()


def main():
    parser = argparse.ArgumentParser(description="Open Jig Studio as an MCP server (stdlib only).")
    parser.add_argument("--port", type=int, default=8765, help="port of the local page (default: 8765)")
    parser.add_argument("--out", default="~/Open Jig Studio", help="folder for projects and STL files (default: ~/Open Jig Studio)")
    parser.add_argument("--no-open", action="store_true", help="do not open a browser")
    args = parser.parse_args()
    out = os.fdopen(os.dup(1), "wb")
    os.dup2(2, 1)  # stdout is for MCP only: whatever else prints, such as a browser that starts, goes to stderr
    try:
        bridge = Bridge(args.port, **({"open_browser": None} if args.no_open else {}))
    except OSError as exc:
        print(f"error: no free port from {args.port} on ({exc})", file=sys.stderr)
        return 1
    if bridge.port != args.port:
        print(f"port {args.port} is taken: using {bridge.port}. The browser keeps the draft of each port on its own.", file=sys.stderr)
    print(f"Open Jig Studio: {bridge.url}", file=sys.stderr)
    try:
        serve(App(bridge, Path(args.out).expanduser().resolve()), sys.stdin.buffer, out)
    except KeyboardInterrupt:
        pass
    finally:
        bridge.close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
