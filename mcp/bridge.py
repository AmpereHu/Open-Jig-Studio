"""The local web server between the MCP server and the tab that runs Open Jig Studio (stdlib only).

It serves the app like ../server.py, and under /agent/ hands calls to one tab (server-sent events) and takes
their results back (POST). Only this computer reaches it, and /agent/ only with the token of this run.
"""
import functools
import hmac
import importlib.util
import json
import queue
import secrets
import select
import socket
import sys
import threading
import time
import urllib.parse
import webbrowser
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
_spec = importlib.util.spec_from_file_location("ojs_dev_server", ROOT / "server.py")
dev_server = importlib.util.module_from_spec(_spec)  # by path: mcp/server.py has the same name
_spec.loader.exec_module(dev_server)

MAX_BODY = 64 * 1024 * 1024
PORT_TRIES = 10
# Seconds. open: for a tab to appear after the browser was asked; back: for a tab that reloads; call: for one result;
# all: for everything, below the 60 s after which some clients give up.
WAIT = {"open": 20, "back": 3, "call": 45, "all": 55}


class ToolError(Exception):
    """A call that did not work, for the agent to read."""

    def __init__(self, code, message):
        super().__init__(message)
        self.code = code


class Tab:
    def __init__(self):
        self.out = queue.Queue()
        self.gone = threading.Event()


class Handler(dev_server.Handler):
    bridge = None  # set by Bridge

    def log_message(self, *args):
        pass  # the address of the event stream has the token in it

    def end_headers(self):
        self.send_header("Content-Security-Policy", "frame-ancestors 'none'")
        self.send_header("Referrer-Policy", "no-referrer")
        super().end_headers()

    def parse_request(self):
        """Every request must name this computer: a web site that points its own name here is turned away."""
        if not super().parse_request():
            return False
        if self.headers.get("Host", "").lower() not in self.bridge.hosts:
            self.send_error(403, "Wrong host")
            return False
        return True

    def allowed(self, token):
        origin = self.headers.get("Origin")
        if origin is not None and origin.lower() not in {"http://" + h for h in self.bridge.hosts}:
            return False
        return hmac.compare_digest((token or "").encode(), self.bridge.token.encode())

    def do_GET(self):
        url = urllib.parse.urlsplit(self.path)
        if not url.path.startswith("/agent/"):
            return super().do_GET()
        if not self.allowed(urllib.parse.parse_qs(url.query).get("token", [""])[0]):
            return self.send_error(403, "Not allowed")
        if url.path != "/agent/events":
            return self.send_error(404, "Not found")
        self.stream()

    def do_POST(self):
        if not self.allowed(self.headers.get("X-Agent-Token")):
            return self.send_error(403, "Not allowed")
        try:
            size = int(self.headers.get("Content-Length", ""))
        except ValueError:
            return self.send_error(411, "Length required")
        if not 0 <= size <= MAX_BODY:
            return self.send_error(413, "Too large")
        body = self.rfile.read(size)
        if self.path == "/agent/stop":
            self.bridge.stop_by_user()
        elif self.path == "/agent/result":
            try:
                value = json.loads(body)
                if not isinstance(value, dict):
                    raise ValueError
            except ValueError:
                return self.send_error(400, "Not JSON")
            self.bridge.take(value)
        else:
            return self.send_error(404, "Not found")
        self.send_response(204)
        self.end_headers()

    def stream(self):
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream; charset=utf-8")
        self.end_headers()
        tab = self.bridge.join()
        try:
            self.event("ready", {})
            while True:
                try:
                    kind, data = tab.out.get(timeout=0.25)
                except queue.Empty:
                    # a tab that closed: its end of the connection reads as finished
                    if select.select([self.connection], [], [], 0)[0] and not self.connection.recv(1, socket.MSG_PEEK):
                        return
                    continue
                self.event(kind, data)
                if kind == "end":
                    return
        except OSError:
            pass
        finally:
            self.bridge.leave(tab)

    def event(self, kind, data):
        self.wfile.write(f"event: {kind}\ndata: {json.dumps(data)}\n\n".encode())
        self.wfile.flush()


class QuietServer(dev_server.Server):
    def handle_error(self, request, client_address):
        if not isinstance(sys.exc_info()[1], OSError):  # a browser that hung up is no error
            super().handle_error(request, client_address)


class Bridge:
    def __init__(self, port=8765, open_browser=webbrowser.open, wait=None):
        self.token = secrets.token_urlsafe(32)
        self.wait = {**WAIT, **(wait or {})}
        self.open_browser = open_browser  # None: the user opens the page
        self.tab = None
        self.stopped = False  # the user pressed the button; only the user starts it again
        self.left = 0.0
        self.changed = threading.Condition()
        self.turn = threading.Lock()  # one call at a time
        self.seq = 0
        self.answers = {}
        handler = functools.partial(type("BoundHandler", (Handler,), {"bridge": self}), directory=str(dev_server.WEB))
        for n in range(PORT_TRIES):
            try:
                self.httpd = QuietServer(("127.0.0.1", port + n if port else 0), handler)
                break
            except OSError:
                if n == PORT_TRIES - 1:
                    raise
        self.port = self.httpd.server_address[1]
        self.hosts = {f"127.0.0.1:{self.port}", f"localhost:{self.port}"}
        self.url = f"http://127.0.0.1:{self.port}/#agent={self.token}"
        threading.Thread(target=self.httpd.serve_forever, daemon=True).start()

    def close(self):
        self.httpd.shutdown()
        self.httpd.server_close()

    # ---- from the tab
    def join(self):
        with self.changed:
            old, self.tab, self.stopped = self.tab, Tab(), False
            if old:  # the newest tab takes over
                old.gone.set()
                old.out.put(("end", {"why": "replaced"}))
            self.changed.notify_all()
            return self.tab

    def leave(self, tab):
        with self.changed:
            tab.gone.set()
            if self.tab is tab:
                self.tab, self.left = None, time.monotonic()
            self.changed.notify_all()

    def stop_by_user(self):
        with self.changed:
            self.stopped = True
            if self.tab:
                self.tab.gone.set()
                self.tab.out.put(("end", {"why": "stopped"}))
                self.tab = None
            self.changed.notify_all()

    def take(self, value):
        with self.changed:
            if value.get("id") in self.answers:  # else: too late, nobody waits for it
                self.answers[value["id"]] = value
                self.changed.notify_all()

    # ---- from the agent
    def ready_tab(self):
        """The tab, after opening the page when there is none. Called with self.changed held."""
        here = lambda: self.tab or self.stopped  # noqa: E731
        if not here() and self.left:
            self.changed.wait_for(here, max(0, self.left + self.wait["back"] - time.monotonic()))  # it may only reload
        if not here() and self.open_browser:
            self.changed.release()
            try:
                self.open_browser(self.url)
            except Exception as exc:  # no browser to open: the message below has the address
                print("cannot open a browser:", exc, file=sys.stderr)
            finally:
                self.changed.acquire()
            self.changed.wait_for(here, self.wait["open"])
        if self.stopped:
            raise ToolError("stopped_by_user", "The user disconnected the AI in Open Jig Studio. Do not go on: ask the user to press Reconnect in the page first.")
        if not self.tab:
            raise ToolError("no_page", f"Open Jig Studio is not open. Ask the user to open {self.url} in a browser on this computer, then try again.")
        return self.tab

    def call(self, name, args):
        """Runs a tool in the tab and returns its answer {result, files?, images?}."""
        with self.turn, self.changed:
            end = time.monotonic() + self.wait["all"]
            tab = self.ready_tab()
            self.seq += 1
            key = self.seq
            self.answers[key] = None
            try:
                tab.out.put(("call", {"id": key, "name": name, "args": args}))
                self.changed.wait_for(lambda: self.answers[key] or tab.gone.is_set(),
                                      min(self.wait["call"], max(0, end - time.monotonic())))
                answer = self.answers[key]
            finally:
                del self.answers[key]
            unsure = " The call may or may not have been carried out: check with get_design before you repeat it."
            if answer is None and self.stopped:
                raise ToolError("stopped_by_user", "The user disconnected the AI in Open Jig Studio." + unsure)
            if answer is None and tab.gone.is_set():
                raise ToolError("page_closed", "The page was closed or reloaded meanwhile." + unsure)
            if answer is None:
                raise ToolError("timeout", "The page did not answer in time." + unsure)
            error = answer.get("error")
            if error:
                raise ToolError(str(error.get("code", "failed")), str(error.get("message", "")))
            return answer
