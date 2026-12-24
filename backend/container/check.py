"""What the backend accepts. Everything a request says is checked here, before any geometry."""
import json
import math
import re

MAX_CUT, MAX_STEP = 1024 * 1024, 20 * 1024 * 1024  # bytes
REACH, THICKEST = 300, 20                          # mm: coordinates, height range of a plate
DEEPEST, LAYERS = 15, (0.1, 0.2, 0.5)              # mm: a pocket jig, its layers
LEAST_GAP = 0.05                                   # mm round a pocket: its corners are on a 0.01 mm grid
POINTS, PARTS, CUTS = 3000, 8, 8
STATUS = {'bad_request': 400, 'forbidden': 403, 'chassis_missing': 404, 'not_found': 404, 'too_large': 413,
          'step_unreadable': 422, 'cut_failed': 422, 'rate_limited': 429, 'busy': 503, 'timeout': 504}

ID = re.compile(r'[a-z0-9-]{1,40}')
VERSION = re.compile(r'\d{4}-\d{2}-\d{2}')
SHA = re.compile(r'[0-9a-f]{64}')
PART = re.compile(r'[A-Za-z0-9_-]{1,40}')


class Refused(Exception):
    def __init__(self, code, **params):
        super().__init__(code)
        self.code, self.params, self.status = code, params, STATUS[code]


def bad(path):
    return Refused('bad_request', path=path)


def fields(value, path, needed, others=()):
    if not isinstance(value, dict) or not set(needed) <= set(value) <= {*needed, *others}:
        raise bad(path)
    return value


def number(value, path, lo=-REACH, hi=REACH):
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value) or not lo <= value <= hi:
        raise bad(path)
    return float(value)


def text(value, path, pattern):
    if not isinstance(value, str) or not pattern.fullmatch(value):
        raise bad(path)
    return value


def items(value, path, lo, hi):
    if not isinstance(value, list) or not lo <= len(value) <= hi:
        raise bad(path)
    return value


def frame(value, path):
    """A turn and a shift: no mirror and no scale."""
    fields(value, path, ('m', 't'))
    m = [number(v, path + '.m', -1.000001, 1.000001) for v in items(value['m'], path + '.m', 9, 9)]
    t = [number(v, path + '.t', -1e5, 1e5) for v in items(value['t'], path + '.t', 3, 3)]
    a, b, c = m[:3], m[3:6], m[6:]
    dot = lambda p, q: sum(x * y for x, y in zip(p, q))  # noqa: E731
    cross = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
    if any(abs(dot(p, q) - w) > 1e-6 for p, q, w in ((a, a, 1), (b, b, 1), (c, c, 1), (a, b, 0), (a, c, 0), (b, c, 0), (cross, c, 1))):
        raise bad(path + '.m')
    return {'m': m, 't': t}


def chassis(value):
    if isinstance(value, dict) and 'sha256' in value:
        fields(value, 'chassis', ('sha256', 'frame'))
        return {'sha256': text(value['sha256'], 'chassis.sha256', SHA), 'frame': frame(value['frame'], 'chassis.frame')}
    fields(value, 'chassis', ('id', 'version'))
    return {'id': text(value['id'], 'chassis.id', ID), 'version': text(value['version'], 'chassis.version', VERSION)}


def chassis_key(value):
    return value.get('sha256') or value['id'] + '@' + value['version']


def cut(value, path):
    fields(value, path, ('dir', 'tilt', 'at', 'keep'))
    if value['dir'] not in ('x', 'y', 'z') or value['keep'] not in (1, -1) or isinstance(value['keep'], bool):
        raise bad(path)
    return {'dir': value['dir'], 'tilt': number(value['tilt'], path + '.tilt', -60, 60), 'at': number(value['at'], path + '.at'), 'keep': int(value['keep'])}


def box(value):
    if value is None:
        return None
    names = ('x0', 'y0', 'z0', 'x1', 'y1', 'z1')
    fields(value, 'box', names)
    out = {k: number(value[k], 'box.' + k) for k in names}
    for axis in 'xyz':
        if out[axis + '0'] >= out[axis + '1']:
            raise bad('box.' + axis + '1')
    return out


def refuse_constant(_):
    raise ValueError('not a number')


def parse_cut(body):
    """The job of a POST /v1/cut, known fields only."""
    if len(body) > MAX_CUT:
        raise Refused('too_large', max=MAX_CUT)
    try:
        value = json.loads(body.decode('utf-8'), parse_constant=refuse_constant)
    except (ValueError, RecursionError) as e:
        raise bad('') from e
    fields(value, '', ('chassis', 'parts', 'plate', 'mode', 'gap', 'minWidth'), ('chassisCuts', 'box', 'outside', 'path', 'layer'))
    mode = value['mode']
    if mode not in ('through', 'pocket'):
        raise bad('mode')
    if mode == 'pocket':
        if isinstance(value.get('layer'), bool) or value.get('layer') not in LAYERS:
            raise bad('layer')
        if 'path' not in value:
            raise bad('path')
        if value.get('box') is not None and value.get('outside') != 'cut':
            raise bad('outside')  # the box trims the jig; the chassis counts everywhere
    elif 'layer' in value:
        raise bad('layer')
    outside = value.get('outside', 'keep')
    if outside not in ('keep', 'cut') or outside == 'cut' and value.get('box') is None:
        raise bad('outside')
    if 'path' in value and value['path'] not in ('below', 'above'):
        raise bad('path')
    parts = [text(p, 'parts', PART) for p in items(value['parts'], 'parts', 1, PARTS)]
    if len(set(parts)) != len(parts):
        raise bad('parts')
    plate = fields(value['plate'], 'plate', ('outline', 'z0', 'z1'))
    outline = []
    for i, p in enumerate(items(plate['outline'], 'plate.outline', 3, POINTS)):
        path = 'plate.outline.%d' % i
        outline.append([number(v, path) for v in items(p, path, 2, 2)])
    z0, z1 = number(plate['z0'], 'plate.z0'), number(plate['z1'], 'plate.z1')
    if not 0 < z1 - z0 <= (DEEPEST if mode == 'pocket' else THICKEST):
        raise bad('plate.z1')
    return {'mode': mode, 'layer': value.get('layer'), 'chassis': chassis(value['chassis']), 'parts': parts,
            'cuts': [cut(c, 'chassisCuts.%d' % i) for i, c in enumerate(items(value.get('chassisCuts', []), 'chassisCuts', 0, CUTS))],
            'box': box(value.get('box')), 'outside': outside, 'path': value.get('path'), 'outline': outline, 'z0': z0, 'z1': z1,
            'gap': number(value['gap'], 'gap', LEAST_GAP if mode == 'pocket' else 0, 2), 'minWidth': number(value['minWidth'], 'minWidth', 0, 5)}
