"""The MCP side: files, and the program itself over stdin/stdout."""
import base64
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
import server  # noqa: E402
from bridge import ToolError  # noqa: E402


def item(name, data=b"x"):
    return {"name": name, "data": base64.b64encode(data).decode()}


class Files(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.top = Path(tmp.name).resolve()
        self.out = self.top / "out"

    def test_never_replaces(self):
        for want in ("a.jig.json", "a-2.jig.json", "a-3.jig.json"):
            self.assertEqual(server.write_files(self.out, [item("a.jig.json", want.encode())]), [str(self.out / want)])
        self.assertEqual((self.out / "a.jig.json").read_bytes(), b"a.jig.json")

    def test_stays_in_the_folder(self):
        for name in ("../../x.stl", "/etc/x.stl", "..\\x.stl", "a/b\0c.stl", "...stl", "長" * 200 + ".stl"):
            path = Path(server.write_files(self.out, [item(name)])[0])
            self.assertEqual(path.parent, self.out, name)
        with self.assertRaises(ToolError):
            server.write_files(self.out, [item("run.sh")])

    def test_all_or_nothing(self):
        with self.assertRaises(ToolError):
            server.write_files(self.out, [item("a.stl"), {"name": "b.stl", "data": "%%"}])
        self.assertEqual(list(self.out.iterdir()), [])

    def test_does_not_follow_a_link(self):
        self.out.mkdir()
        (self.out / "a.stl").symlink_to(self.top / "other")
        self.assertEqual(server.write_files(self.out, [item("a.stl")]), [str(self.out / "a-2.stl")])
        self.assertFalse((self.top / "other").exists())

    def test_reads_projects_only(self):
        self.out.mkdir()
        (self.out / "p.jig.json").write_text('{"a": 1}')
        (self.top / "secret.json").write_text("{}")
        (self.out / "link.jig.json").symlink_to(self.top / "secret.json")
        (self.out / "bad.jig.json").write_text("{")
        self.assertEqual(server.read_project(self.out, {"path": "p.jig.json"}), {"data": {"a": 1}, "filename": "p.jig.json"})
        for path, code in (("../secret.json", "bad_file"), ("link.jig.json", "bad_file"), ("bad.jig.json", "bad_file"), ("none.jig.json", "cannot_read"), ("a\0.jig.json", "bad_file")):
            with self.assertRaises(ToolError) as caught:
                server.read_project(self.out, {"path": path})
            self.assertEqual(caught.exception.code, code, path)
        for args in ({}, {"path": 1}, {"path": "p.jig.json", "x": 1}):
            with self.assertRaises(ToolError):
                server.read_project(self.out, args)


class Retry(unittest.TestCase):
    def test_only_reading_is_asked_again(self):
        class Reloading:
            calls = 0

            def call(self, name, args):
                self.calls += 1
                if self.calls == 1:
                    raise ToolError("page_closed", "")
                return {"result": {"ok": 1}}
        self.assertEqual(server.App(Reloading(), Path(".")).call("get_design", {}), ({"ok": 1}, []))
        bridge = Reloading()
        with self.assertRaises(ToolError):
            server.App(bridge, Path(".")).call("undo", {})
        self.assertEqual(bridge.calls, 1)


class Program(unittest.TestCase):
    def talk(self, *messages):
        text = "".join((m if isinstance(m, str) else json.dumps({"jsonrpc": "2.0", **m})) + "\n" for m in messages)
        with tempfile.TemporaryDirectory() as tmp:
            r = subprocess.run([sys.executable, str(HERE.parent / "server.py"), "--no-open", "--port", "0", "--out", tmp], input=text, capture_output=True, text=True, timeout=30)
        self.assertEqual(r.returncode, 0, r.stderr)
        answers = [json.loads(line) for line in r.stdout.splitlines()]
        return {a["id"]: a for a in answers}

    def test_protocol(self):
        got = self.talk({"id": 1, "method": "initialize", "params": {"protocolVersion": "2025-06-18"}}, {"id": 2, "method": "initialize", "params": {"protocolVersion": "1999-01-01"}},
                        {"method": "notifications/initialized"}, {"id": 3, "method": "ping"}, {"id": 4, "method": "tools/list"}, {"id": "five", "method": "nope"},
                        {"id": 6, "method": "tools/call", "params": {"name": "nope"}}, "not json",
                        {"id": 7, "method": "tools/call", "params": {"name": "get_design", "arguments": []}},
                        {"id": 8, "method": "tools/call", "params": {"name": "get_design"}})
        self.assertEqual(got[1]["result"]["protocolVersion"], "2025-06-18")
        self.assertEqual(got[2]["result"]["protocolVersion"], server.VERSIONS[0])
        self.assertEqual(got[3]["result"], {})
        self.assertEqual(len(got[4]["result"]["tools"]), 24)
        self.assertEqual(got["five"]["error"]["code"], -32601)
        self.assertEqual(got[6]["error"]["code"], -32602)
        self.assertEqual(got[None]["error"]["code"], -32700)
        for key, code in ((7, "bad_arguments"), (8, "no_page")):
            self.assertTrue(got[key]["result"]["isError"])
            self.assertEqual(json.loads(got[key]["result"]["content"][0]["text"])["error"]["code"], code)
        self.assertEqual(len(got), 9)


if __name__ == "__main__":
    unittest.main()
