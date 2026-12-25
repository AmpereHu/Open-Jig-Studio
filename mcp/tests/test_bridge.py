"""The local web server, with a made-up tab: python3 -m unittest discover -s mcp/tests -t mcp/tests"""
import http.client
import json
import sys
import threading
import time
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from bridge import Bridge, ToolError  # noqa: E402

SHORT = {"open": 0.3, "back": 0.2, "call": 0.6, "all": 2}


class FakeTab:
    """Listens like agent-link.js; answer(call) is what it sends back, None for nothing."""

    def __init__(self, bridge, answer=lambda c: {"result": {"did": c["name"], **c["args"]}}):
        self.bridge, self.answer, self.calls, self.ended = bridge, answer, [], None
        self.conn = http.client.HTTPConnection("127.0.0.1", bridge.port, timeout=5)
        self.conn.request("GET", "/agent/events?token=" + bridge.token)
        self.stream = self.conn.getresponse()
        assert self.stream.status == 200, self.stream.status
        self.read()
        self.thread = threading.Thread(target=self.run, daemon=True)
        self.thread.start()

    def read(self):
        kind = self.stream.readline().decode()[7:].strip()
        data = self.stream.readline().decode()[6:]
        self.stream.readline()
        return kind, json.loads(data) if data else None

    def run(self):
        while True:
            try:
                kind, data = self.read()
            except (OSError, ValueError, AttributeError):
                return
            if kind != "call":
                self.ended = data
                return
            self.calls.append(data)
            answer = self.answer(data)
            if answer is not None:
                post(self.bridge, "/agent/result", {"id": data["id"], **answer})

    def close(self):
        import socket
        self.stream.fp.raw._sock.shutdown(socket.SHUT_RDWR)
        self.thread.join(2)


def request(bridge, method, path, body=None, headers=None):
    conn = http.client.HTTPConnection("127.0.0.1", bridge.port, timeout=5)
    try:
        conn.request(method, path, body, headers or {})
        r = conn.getresponse()
        return r.status, r.read(), dict(r.getheaders())
    finally:
        conn.close()


def post(bridge, path, value, **headers):
    return request(bridge, "POST", path, json.dumps(value), {"X-Agent-Token": bridge.token, **headers})[0]


class BridgeTest(unittest.TestCase):
    def setUp(self):
        self.opened = []
        self.bridge = Bridge(0, open_browser=self.opened.append, wait=SHORT)
        self.addCleanup(self.bridge.close)

    def fails(self, code, *call):
        with self.assertRaises(ToolError) as caught:
            self.bridge.call(*(call or ("x", {})))
        self.assertEqual(caught.exception.code, code)
        return str(caught.exception)

    def test_serves_the_app_only_to_this_computer(self):
        status, body, headers = request(self.bridge, "GET", "/")
        self.assertEqual(status, 200)
        self.assertIn(b"OPEN JIG", body)
        self.assertNotIn("Access-Control-Allow-Origin", headers)
        self.assertEqual(self.bridge.httpd.server_address[0], "127.0.0.1")
        for path in ("/", "/agent/events?token=" + self.bridge.token):
            self.assertEqual(request(self.bridge, "GET", path, headers={"Host": f"evil.example:{self.bridge.port}"})[0], 403)

    def test_agent_paths_need_the_token_and_the_own_origin(self):
        self.assertEqual(request(self.bridge, "GET", "/agent/events")[0], 403)
        self.assertEqual(request(self.bridge, "GET", "/agent/events?token=no")[0], 403)
        for path in ("/agent/result", "/agent/stop"):
            self.assertEqual(request(self.bridge, "POST", path, "{}")[0], 403)
            self.assertEqual(post(self.bridge, path, {}, Origin="https://evil.example"), 403)
            self.assertEqual(post(self.bridge, path, {}, Origin="null"), 403)
        self.assertFalse(self.bridge.stopped)
        self.assertEqual(post(self.bridge, "/agent/result", {}, Origin=f"http://127.0.0.1:{self.bridge.port}"), 204)

    def test_refuses_a_body_that_is_too_large_or_no_json(self):
        big = {"X-Agent-Token": self.bridge.token, "Content-Length": str(65 * 1024 * 1024)}
        self.assertEqual(request(self.bridge, "POST", "/agent/result", None, big)[0], 413)
        self.assertEqual(request(self.bridge, "POST", "/agent/result", "[1]", {"X-Agent-Token": self.bridge.token})[0], 400)

    def test_call_and_error(self):
        FakeTab(self.bridge, lambda c: {"error": {"code": "busy", "message": "later"}} if c["name"] == "bad" else {"result": {"n": c["args"]["n"]}})
        self.assertEqual(self.bridge.call("good", {"n": 3})["result"], {"n": 3})
        self.assertEqual(self.fails("busy", "bad", {}), "later")

    def test_calls_run_one_at_a_time(self):
        busy, most = [], []

        def slow(call):
            busy.append(1)
            most.append(len(busy))
            time.sleep(0.05)
            busy.pop()
            return {"result": {"n": call["args"]["n"]}}
        FakeTab(self.bridge, slow)
        got = []
        jobs = [threading.Thread(target=lambda n=n: got.append((n, self.bridge.call("t", {"n": n})["result"]["n"]))) for n in range(5)]
        [j.start() for j in jobs]
        [j.join() for j in jobs]
        self.assertEqual(max(most), 1)
        self.assertEqual(sorted(got), [(n, n) for n in range(5)])

    def test_no_page(self):
        self.assertIn(self.bridge.url, self.fails("no_page"))
        self.assertEqual(self.opened, [self.bridge.url])

    def test_opens_the_browser_and_goes_on(self):
        self.bridge.open_browser = lambda url: threading.Thread(target=FakeTab, args=(self.bridge,)).start()
        self.assertEqual(self.bridge.call("hi", {})["result"], {"did": "hi"})

    def test_timeout_and_late_answer(self):
        tab = FakeTab(self.bridge, lambda c: None)
        self.assertIn("get_design", self.fails("timeout"))
        self.assertEqual(post(self.bridge, "/agent/result", {"id": tab.calls[0]["id"], "result": {"old": 1}}), 204)
        tab.answer = lambda c: {"result": {"new": 1}}
        self.assertEqual(self.bridge.call("x", {})["result"], {"new": 1})

    def test_newest_tab_takes_over(self):
        old = FakeTab(self.bridge)
        new = FakeTab(self.bridge)
        old.thread.join(2)
        self.assertEqual(old.ended, {"why": "replaced"})
        self.bridge.call("x", {})
        self.assertEqual((len(old.calls), len(new.calls)), (0, 1))

    def test_closed_page(self):
        tab = FakeTab(self.bridge, lambda c: None)
        threading.Timer(0.1, tab.close).start()
        self.assertIn("get_design", self.fails("page_closed"))
        self.fails("no_page")

    def test_reload_does_not_open_another_page(self):
        FakeTab(self.bridge).close()
        time.sleep(0.4)
        self.bridge.wait["back"] = 2
        threading.Timer(0.1, FakeTab, (self.bridge,)).start()
        self.bridge.call("x", {})
        self.assertEqual(self.opened, [])

    def test_user_stops_and_starts_again(self):
        tab = FakeTab(self.bridge)
        self.assertEqual(post(self.bridge, "/agent/stop", {}), 204)
        tab.thread.join(2)
        self.fails("stopped_by_user")
        self.assertEqual(self.opened, [])
        FakeTab(self.bridge)
        self.bridge.call("x", {})

    def test_next_port_when_taken(self):
        other = Bridge(self.bridge.port, open_browser=None)
        self.addCleanup(other.close)
        self.assertGreater(other.port, self.bridge.port)


if __name__ == "__main__":
    unittest.main()
