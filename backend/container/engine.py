"""Runs the cuts in a process of its own: OpenCascade cannot be interrupted, so a cut that takes too long is ended
together with its process, and the next one gets a new process. One cut at a time."""
import json
import multiprocessing
import os
import sys
import threading
from collections import OrderedDict
from pathlib import Path

from check import Refused, chassis_key

KEEP = 5  # chassis kept, on the disk and as meshes


def work(conn, store):
    """The other process: loads the libraries, then answers one job after the other."""
    os.dup2(os.open(os.devnull, os.O_WRONLY), 1)  # OpenCascade writes about the files it reads
    import chassis
    import cut
    import pocket
    meshes = OrderedDict()

    def parts_of(job):
        source, key = job['chassis'], chassis_key(job['chassis'])
        name = json.dumps([key, source.get('frame')])
        if name not in meshes:
            if 'sha256' in source:
                meshes[name] = chassis.load_parts([('body', store / (key + '.step'))], source['frame'])
            else:
                data, files = json.loads((store / (key + '.json')).read_text('utf-8')), []
                try:
                    for i, p in enumerate(data['parts']):
                        files.append((p['id'], store / ('part-%d.step' % i)))
                        files[-1][1].write_text(p['step'], 'utf-8')
                    meshes[name] = chassis.load_parts(files, data['frame'])
                finally:
                    for _, f in files:
                        f.unlink(missing_ok=True)
        meshes.move_to_end(name)
        while len(meshes) > KEEP:
            meshes.popitem(last=False)
        return meshes[name]

    conn.send(('ready', None))
    while True:
        try:
            job = conn.recv()
        except EOFError:
            return
        try:
            parts = parts_of(job)
            conn.send(('loaded', None))
            if not set(job['parts']) <= set(parts):
                conn.send(('refused', ('bad_request', {'path': 'parts'})))
                continue
            frame = [job['box'][k] for k in ('x0', 'y0', 'x1', 'y1')] if job['outside'] == 'cut' else None
            if job['mode'] == 'pocket':
                whole = chassis.slab(parts, job['parts'], job['cuts'], None, -chassis.FAR, chassis.FAR)
                got = pocket.pocket(job['outline'], whole, job['z0'], job['z1'], job['gap'], job['minWidth'], job['layer'], job['path'], frame)
            else:
                tool = chassis.slab(parts, job['parts'], job['cuts'], job['box'], job['z0'], job['z1'], job['path'])
                got = cut.through(job['outline'], tool, job['gap'], job['minWidth'], frame)
            conn.send(('done', got))
        except FileNotFoundError:
            conn.send(('refused', ('chassis_missing', {})))
        except chassis.StepUnreadable:
            conn.send(('refused', ('step_unreadable', {})))
        except cut.CutFailed as e:
            conn.send(('refused', ('cut_failed', {'why': e.args[0]})))
        except Exception as e:  # whatever the libraries raise
            print('cut:', type(e).__name__, file=sys.stderr, flush=True)
            conn.send(('refused', ('cut_failed', {'why': 'error'})))


class Engine:
    def __init__(self, store, cut_timeout=30, load_timeout=60, start_timeout=60, wait=20):
        self.store = Path(store)
        self.cut_timeout, self.load_timeout, self.start_timeout, self.wait = cut_timeout, load_timeout, start_timeout, wait
        self.lock, self.process = threading.Lock(), None
        self.start()

    def start(self):
        ours, theirs = multiprocessing.get_context('spawn').Pipe()
        self.process = multiprocessing.get_context('spawn').Process(target=work, args=(theirs, self.store), daemon=True)
        self.process.start()
        theirs.close()
        self.conn, self.ready = ours, False

    def end(self):
        self.process.kill()
        self.process.join()
        self.conn.close()

    def close(self):
        with self.lock:
            self.end()

    def answer(self, timeout):
        """The next message of the process; ends it when none comes in time."""
        try:
            if self.conn.poll(timeout):
                return self.conn.recv()
            code = 'timeout'
        except (EOFError, OSError):
            code = 'cut_failed'  # it died, for want of memory perhaps
        self.end()
        self.start()
        raise Refused(code)

    def cut(self, job):
        if not self.lock.acquire(timeout=self.wait):
            raise Refused('busy')
        try:
            if not self.process.is_alive():
                self.end()
                self.start()
            if not self.ready:
                self.answer(self.start_timeout)
                self.ready = True
            self.conn.send(job)
            kind, value = self.answer(self.load_timeout)
            if kind == 'loaded':
                kind, value = self.answer(self.cut_timeout)
            if kind == 'refused':
                raise Refused(value[0], **value[1])
            return value
        finally:
            self.lock.release()


class Store:
    """The chassis files, named by their keys; the KEEP used last are kept."""

    def __init__(self, folder):
        self.folder = Path(folder)
        self.folder.mkdir(parents=True, exist_ok=True)

    def path(self, key):
        return self.folder / (key + ('.json' if '@' in key else '.step'))

    def use(self, key):
        """Whether the chassis is here; if so it counts as used now."""
        try:
            os.utime(self.path(key))
            return True
        except FileNotFoundError:
            return False

    def put(self, key, part):
        """Takes the finished file part (in the same folder) as this chassis."""
        os.replace(part, self.path(key))
        self.use(key)
        files = sorted((p for p in self.folder.iterdir() if '.part' not in p.name and not p.name.startswith('part-')), key=lambda p: p.stat().st_mtime_ns)
        for old in files[:-KEEP]:
            old.unlink(missing_ok=True)
