"""The backend over HTTP, with its other process: one server for all tests, made-up chassis."""
import contextlib
import hashlib
import http.client
import io
import json
import os
import signal
import socket
import struct
import tempfile
import threading
import time
import unittest
from pathlib import Path

import shapes
import cadquery as cq

import app
import chassis
import cut

HERE = {'m': [1, 0, 0, 0, 1, 0, 0, 0, 1], 't': [0, 0, 0]}


def step_bytes(size):
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp) / 'secret-name.step'
        cq.exporters.export(cq.Workplane().box(size, 8, 5), str(path))
        return path.read_bytes()


class Served:
    def __init__(self, **kw):
        self.tmp = tempfile.TemporaryDirectory()
        self.server = app.Server(('127.0.0.1', 0), Path(self.tmp.name) / 'store', **kw)
        self.port = self.server.server_address[1]
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def close(self):
        self.server.shutdown()
        self.server.server_close()
        self.tmp.cleanup()

    def ask(self, method, path, body=None, headers=None):
        c = http.client.HTTPConnection('127.0.0.1', self.port, timeout=100)
        c.request(method, path, json.dumps(body) if isinstance(body, dict) else body, headers or {})
        r = c.getresponse()
        data = r.read()
        c.close()
        return r.status, json.loads(data) if data else None, r.headers

    def put(self, data):
        sha = hashlib.sha256(data).hexdigest()
        return sha, self.ask('PUT', '/v1/step/' + sha, data)[0]


def job(chassis_, **more):
    return {'chassis': chassis_, 'parts': ['body'], 'plate': {'outline': shapes.RECT, 'z0': -1, 'z1': 1}, 'mode': 'through', 'gap': 0.3, 'minWidth': 2, **more}


class App(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.log = io.StringIO()
        cls.quiet = contextlib.redirect_stdout(cls.log)
        cls.quiet.__enter__()
        cls.s, cls.step = Served(), step_bytes(8)

    @classmethod
    def tearDownClass(cls):
        cls.s.close()
        cls.quiet.__exit__(None, None, None)

    def cut(self, sha, **more):
        return self.s.ask('POST', '/v1/cut', job({'sha256': sha, 'frame': HERE}, **more))

    def test_cut(self):
        sha, status = self.s.put(self.step)
        self.assertEqual(status, 200)
        status, got, _ = self.cut(sha)
        self.assertEqual(status, 200, got)
        path = Path(self.s.tmp.name) / 'direct.step'
        path.write_bytes(self.step)
        want = cut.through(shapes.RECT, chassis.slab(chassis.load_parts([('body', path)], HERE), ['body'], [], None, -1, 1), 0.3, 2)
        self.assertEqual({k: v for k, v in got.items() if k != 'ms'}, want)
        self.assertGreater(want['removed'], 60)
        framed = self.cut(sha, box={'x0': -10, 'y0': -20, 'x1': 10, 'y1': 20, 'z0': -1, 'z1': 1}, outside='cut')[1]
        self.assertAlmostEqual(framed['pieces'][0]['area'], got['pieces'][0]['area'] - 400, delta=1)
        self.assertEqual(self.cut(sha, parts=['cover'])[1], {'error': 'bad_request', 'params': {'path': 'parts'}})

    def test_path(self):  # the chassis ends below the plate
        sha, _ = self.s.put(self.step)
        plate = {'outline': shapes.RECT, 'z0': 4, 'z1': 5}
        self.assertEqual([self.cut(sha, plate=plate, **more)[1]['removed'] > 60 for more in ({}, {'path': 'below'}, {'path': 'above'})], [False, True, False])

    def test_pocket(self):
        sha, _ = self.s.put(self.step)
        plate = {'outline': shapes.RECT, 'z0': -4, 'z1': 0}
        status, got, _ = self.cut(sha, plate=plate, mode='pocket', layer=0.5, path='below')
        self.assertEqual(status, 200, got)
        low, high = got['pieces'][0]['layers']
        self.assertEqual((low['z0'], low['z1'], high['z1']), (-4, -3, 0))
        self.assertEqual((len(low['loops']), len(high['loops'])), (1, 2))
        self.assertEqual(self.cut(sha, plate=plate, mode='pocket', layer=0.5)[1]['params'], {'path': 'path'})
        self.assertIn('removed', self.cut(sha)[1])

    def test_built_in(self):
        self.assertEqual(self.s.ask('POST', '/v1/cut', job({'id': 'x', 'version': '2026-01-01'}))[1]['error'], 'chassis_missing')
        data = {'id': 'x', 'version': '2026-01-01', 'frame': HERE, 'parts': [{'id': 'body', 'step': self.step.decode()}, {'id': 'cover', 'step': step_bytes(12).decode()}]}
        self.assertEqual(self.s.ask('PUT', '/load/x@2026-01-01', data)[0], 200)
        one = self.s.ask('POST', '/v1/cut', job({'id': 'x', 'version': '2026-01-01'}))[1]
        both = self.s.ask('POST', '/v1/cut', job({'id': 'x', 'version': '2026-01-01'}, parts=['body', 'cover']))[1]
        self.assertGreater(both['removed'], one['removed'] + 20)

    def test_refused(self):
        files = lambda: sorted(p.name for p in self.s.server.store.folder.iterdir())  # noqa: E731
        before = files()
        self.assertEqual(self.cut('0' * 64)[:2], (404, {'error': 'chassis_missing', 'params': {}}))
        self.assertEqual(self.s.ask('PUT', '/v1/step/' + '1' * 64, self.step)[1]['params'], {'path': 'sha256'})
        self.assertEqual(self.s.put(b'not a step file')[1], 422)
        for method, path in (('GET', '/'), ('POST', '/v1/step/' + '1' * 64), ('PUT', '/load/../x'), ('PUT', '/v1/step/x')):
            self.assertEqual(self.s.ask(method, path, b'')[0], 404, path)
        self.assertEqual(files(), before)
        sha, status = self.s.put(b'ISO-10303-21;\nnothing of use')
        self.assertEqual((status, self.cut(sha)[1]['error']), (200, 'step_unreadable'))

    def test_big(self):  # answered from the header alone
        with socket.create_connection(('127.0.0.1', self.s.port), timeout=5) as c:
            c.sendall(b'PUT /v1/step/%s HTTP/1.1\r\nHost: x\r\nContent-Length: 22020096\r\n\r\n' % (b'2' * 64))
            self.assertIn(b' 413 ', c.recv(4096).split(b'\r\n')[0])

    def test_gone(self):  # someone cancels: no traceback, and the next request is answered
        errors = io.StringIO()
        with contextlib.redirect_stderr(errors):
            for _ in range(3):
                c = socket.create_connection(('127.0.0.1', self.s.port), timeout=5)
                c.setsockopt(socket.SOL_SOCKET, socket.SO_LINGER, struct.pack('ii', 1, 0))  # closes with a reset
                c.sendall(b'GET /health HTTP/1.1\r\nHost: x\r\n')
                c.close()
            time.sleep(0.3)
        self.assertEqual(errors.getvalue(), '')
        self.assertEqual(self.s.ask('GET', '/health')[0], 200)

    def test_no_length(self):
        with socket.create_connection(('127.0.0.1', self.s.port), timeout=5) as c:
            c.sendall(b'POST /v1/cut HTTP/1.1\r\nHost: x\r\nTransfer-Encoding: chunked\r\n\r\n0\r\n\r\n')
            self.assertIn(b' 400 ', c.recv(4096).split(b'\r\n')[0])

    def test_log(self):
        sha, _ = self.s.put(self.step)
        self.cut(sha)
        time.sleep(0.1)
        text = self.log.getvalue()
        self.assertIn('POST cut 200', text)
        for word in (sha[:12], 'secret-name', 'outline', '-20'):
            self.assertNotIn(word, text)


class Trouble(unittest.TestCase):
    """What ends the other process, or keeps it busy."""

    @classmethod
    def setUpClass(cls):
        cls.quiet = contextlib.redirect_stdout(io.StringIO())
        cls.quiet.__enter__()
        cls.s = Served(wait=0.2)
        cls.sha = cls.s.put(step_bytes(8))[0]

    @classmethod
    def tearDownClass(cls):
        cls.s.close()
        cls.quiet.__exit__(None, None, None)

    def cut(self):
        status, got, _ = self.s.ask('POST', '/v1/cut', job({'sha256': self.sha, 'frame': HERE}))
        return status, got.get('error')

    def test_timeout_then_well(self):
        engine = self.s.server.engine
        self.assertEqual(self.cut(), (200, None))
        engine.load_timeout = 0.2
        os.kill(engine.process.pid, signal.SIGSTOP)  # a cut that never ends
        self.assertEqual(self.cut(), (504, 'timeout'))
        engine.load_timeout = 60
        self.assertEqual(self.cut(), (200, None))

    def test_crash_then_well(self):
        self.cut()
        self.s.server.engine.process.kill()
        self.s.server.engine.process.join()
        self.assertEqual(self.cut(), (200, None))

    def test_busy(self):
        self.cut()
        with self.s.server.engine.lock:
            self.assertEqual(self.cut(), (503, 'busy'))


class Local(unittest.TestCase):
    def test_local(self):
        with contextlib.redirect_stdout(io.StringIO()), tempfile.TemporaryDirectory() as cad:
            s = Served(local=True, cad=Path(cad))
            try:
                data = {'id': 'x', 'version': '2026-01-01', 'frame': HERE, 'parts': [{'id': 'body', 'step': step_bytes(8).decode()}]}
                (Path(cad) / 'x-2026-01-01.json').write_text(json.dumps(data))
                page = {'Origin': 'http://localhost:8000'}
                status, got, headers = s.ask('POST', '/v1/cut', job({'id': 'x', 'version': '2026-01-01'}), page)
                self.assertEqual((status, headers['Access-Control-Allow-Origin']), (200, page['Origin']), got)
                self.assertEqual(s.ask('POST', '/v1/cut', job({'id': 'y', 'version': '2026-01-01'}), page)[2]['Access-Control-Allow-Origin'], page['Origin'])
                self.assertEqual(s.ask('OPTIONS', '/v1/cut', headers=page)[0], 200)
                status, _, headers = s.ask('GET', '/v1/health', headers={'Origin': 'https://example.com'})
                self.assertEqual((status, headers['Access-Control-Allow-Origin']), (403, None))
                self.assertEqual(s.ask('PUT', '/load/x@2026-01-01', data)[0], 404)
            finally:
                s.close()


class Evict(unittest.TestCase):
    def test_five_kept(self):
        with tempfile.TemporaryDirectory() as tmp:
            store = app.Store(tmp)
            for i in range(6):
                part = Path(tmp) / ('%d.part' % i)
                part.write_text('x')
                if i == 5:
                    store.use('k0')  # used again: k1 is the oldest now
                store.put('k%d' % i, part)
                time.sleep(0.01)
            self.assertEqual([store.use('k%d' % i) for i in range(6)], [True, False, True, True, True, True])


if __name__ == '__main__':
    unittest.main()
