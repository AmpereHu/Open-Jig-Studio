"""The CAD backend over HTTP.

In the container, behind the Worker:   python app.py --store /data
On a developer's machine:              backend/.venv/bin/python backend/container/app.py --local

--local listens on 127.0.0.1:8787, answers pages served from this machine, and takes the built-in chassis from
chassis/cad/ (made by tools/chassis-cad.mjs). The log says what was asked for and how it went, never file names,
hashes or shapes."""
import argparse
import hashlib
import json
import re
import shutil
import tempfile
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from check import MAX_CUT, MAX_STEP, Refused, bad, chassis_key, parse_cut
from engine import Engine, Store

MAX_LOAD = 40 * 1024 * 1024  # bytes: a built-in chassis with all its parts
STEP = re.compile(r'/v1/step/([0-9a-f]{64})')
LOAD = re.compile(r'/load/([a-z0-9-]{1,40}@\d{4}-\d{2}-\d{2})')
LOCAL_PAGE = re.compile(r'http://(localhost|127\.0\.0\.1)(:\d+)?')
CAD = Path(__file__).resolve().parents[2] / 'chassis' / 'cad' if len(Path(__file__).resolve().parents) > 2 else None


class Handler(BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'
    timeout = 60  # s without a byte
    server_version, sys_version = 'cad', ''

    def log_message(self, *args):
        pass

    def do_GET(self):
        self.handle_with(self.get)

    def do_POST(self):
        self.handle_with(self.post)

    def do_PUT(self):
        self.handle_with(self.put)

    def do_OPTIONS(self):
        self.handle_with(lambda: ('options', None))

    def handle(self):
        try:
            super().handle()
        except ConnectionError:  # the page has gone, or its user cancelled
            print('gone', flush=True)

    def handle_with(self, act):
        length = self.headers.get('Content-Length') or '0'
        begun, self.kind, code = time.monotonic(), '?', '-'
        self.unread = int(length) if length.isascii() and length.isdigit() else -1  # bytes of the body still to come
        try:
            if self.server.local and self.headers.get('Origin') and not LOCAL_PAGE.fullmatch(self.headers['Origin']):
                raise Refused('forbidden')
            self.kind, value = act()
            status = 200
        except Refused as e:
            status, code, value = e.status, e.code, {'error': e.code, 'params': e.params}
        if isinstance(value, dict) and status == 200 and self.kind == 'cut':
            value['ms'] = round((time.monotonic() - begun) * 1000)
        data = b'' if value is None else json.dumps(value, separators=(',', ':')).encode()
        self.send_response(status)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(data)))
        self.send_header('Cache-Control', 'no-store')
        if self.unread:  # the rest of the request is not wanted
            self.send_header('Connection', 'close')
            self.close_connection = True
        if self.server.local and status != 403 and self.headers.get('Origin'):
            self.send_header('Access-Control-Allow-Origin', self.headers['Origin'])
            self.send_header('Access-Control-Allow-Methods', 'GET, POST, PUT')
            self.send_header('Access-Control-Allow-Headers', 'Content-Type')
            self.send_header('Vary', 'Origin')
        self.end_headers()
        self.wfile.write(data)
        print(self.command, self.kind, status, code, '%dms' % ((time.monotonic() - begun) * 1000), len(data), flush=True)

    def body(self, most):
        """The body in pieces; refused before it is read when it is too large."""
        if self.unread < 0 or self.headers.get('Transfer-Encoding') or not self.headers.get('Content-Length'):
            self.unread = self.unread or -1
            raise bad('Content-Length')
        if self.unread > most:
            raise Refused('too_large', max=most)
        while self.unread:
            piece = self.rfile.read(min(65536, self.unread))
            if not piece:
                raise bad('')
            self.unread -= len(piece)
            yield piece

    def get(self):
        if self.path in ('/health', '/v1/health'):
            return 'health', {'ok': True}
        raise Refused('not_found')

    def post(self):
        if self.path != '/v1/cut':
            raise Refused('not_found')
        self.kind = 'cut'
        job = parse_cut(b''.join(self.body(MAX_CUT)))
        key, store = chassis_key(job['chassis']), self.server.store
        if not store.use(key) and not (self.server.local and self.take_local(key)):
            raise Refused('chassis_missing')
        return 'cut', self.server.engine.cut(job)

    def put(self):
        step, load = STEP.fullmatch(self.path), LOAD.fullmatch(self.path)
        if step:
            self.kind = 'step'
            self.receive(step[1], MAX_STEP, step[1])
        elif load and not self.server.local:
            self.kind = 'load'
            self.receive(load[1], MAX_LOAD)
        else:
            raise Refused('not_found')
        return self.kind, {'ok': True}

    def receive(self, key, most, sha=None):
        store, digest, first = self.server.store, hashlib.sha256(), b''
        with tempfile.NamedTemporaryFile(dir=store.folder, suffix='.part', delete=False) as f:
            try:
                for piece in self.body(most):
                    if sha and len(first) < 64:
                        first += piece[:64]
                    digest.update(piece)
                    f.write(piece)
                f.close()
                if sha and digest.hexdigest() != sha:
                    raise bad('sha256')
                if sha and not first.lstrip().startswith(b'ISO-10303-21'):
                    raise Refused('step_unreadable')
                store.put(key, f.name)
            finally:
                Path(f.name).unlink(missing_ok=True)

    def take_local(self, key):
        source = self.server.cad and self.server.cad / (key.replace('@', '-') + '.json')
        if '@' not in key or not source or not source.is_file():
            return False
        part = self.server.store.folder / (key + '.part')
        shutil.copyfile(source, part)
        self.server.store.put(key, part)
        return True


class Server(ThreadingHTTPServer):
    daemon_threads = True

    def __init__(self, address, store, local=False, cad=CAD, **times):
        super().__init__(address, Handler)
        self.store, self.local, self.cad = Store(store), local, cad
        self.engine = Engine(self.store.folder, **times)

    def server_close(self):
        super().server_close()
        self.engine.close()


def main():
    ap = argparse.ArgumentParser(description='The CAD backend.')
    ap.add_argument('--local', action='store_true', help='for pages on this machine: 127.0.0.1:8787')
    ap.add_argument('--port', type=int)
    ap.add_argument('--store', help='folder for the chassis files (default: a temporary one)')
    args = ap.parse_args()
    with tempfile.TemporaryDirectory(prefix='cad-') as tmp:
        address = ('127.0.0.1', args.port or 8787) if args.local else ('0.0.0.0', args.port or 8080)
        server = Server(address, args.store or tmp, args.local)
        print('CAD backend on http://%s:%d' % address, flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
        finally:
            server.server_close()


if __name__ == '__main__':
    main()
