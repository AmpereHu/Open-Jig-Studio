"""Requests the backend takes and refuses."""
import copy
import json
import unittest

import shapes  # noqa: F401
from check import MAX_CUT, Refused, chassis_key, parse_cut

GOOD = {'chassis': {'id': 'me', 'version': '2026-12-22'}, 'parts': ['body'], 'chassisCuts': [{'dir': 'z', 'tilt': 0, 'at': -2, 'keep': 1}],
        'box': {'x0': -20, 'y0': -53, 'x1': 20, 'y1': -30, 'z0': -7, 'z1': -3}, 'plate': {'outline': [[0, 0], [9, 0], [9, 9]], 'z0': -5.8, 'z1': -4.3},
        'mode': 'through', 'gap': 0.3, 'minWidth': 2}
SHA, TURN = 'a' * 64, {'m': [0, -1, 0, 1, 0, 0, 0, 0, 1], 't': [1, 2, 3]}


def having(path, value):
    out = copy.deepcopy(GOOD)
    at = out
    *way, last = path
    for k in way:
        at = at[k]
    at[last] = value
    return out


class Check(unittest.TestCase):
    def refused(self, body, code='bad_request', path=None):
        with self.assertRaises(Refused, msg=str(body)[:120]) as e:
            parse_cut(body if isinstance(body, bytes) else json.dumps(body).encode())
        self.assertEqual(e.exception.code, code)
        if path is not None:
            self.assertEqual(e.exception.params['path'], path)

    def test_good(self):
        job = parse_cut(json.dumps(GOOD).encode())
        self.assertEqual((job['gap'], job['outline'][1], chassis_key(job['chassis'])), (0.3, [9.0, 0.0], 'me@2026-12-22'))
        slim = {k: v for k, v in GOOD.items() if k not in ('box', 'chassisCuts')}
        self.assertEqual((parse_cut(json.dumps(slim).encode())['box'], parse_cut(json.dumps(slim).encode())['cuts']), (None, []))
        self.assertEqual(chassis_key(parse_cut(json.dumps(having(['chassis'], {'sha256': SHA, 'frame': TURN})).encode())['chassis']), SHA)

    def test_outside(self):
        self.assertEqual(parse_cut(json.dumps(GOOD).encode())['outside'], 'keep')
        self.assertEqual(parse_cut(json.dumps(having(['outside'], 'cut')).encode())['outside'], 'cut')
        self.refused({**{k: v for k, v in GOOD.items() if k != 'box'}, 'outside': 'cut'}, path='outside')

    def test_path(self):
        self.assertIsNone(parse_cut(json.dumps(GOOD).encode())['path'])
        self.assertEqual(parse_cut(json.dumps({**GOOD, 'path': 'below'}).encode())['path'], 'below')
        for wrong in ('side', True, None, 1, ['below']):
            self.refused({**GOOD, 'path': wrong}, path='path')

    def test_pocket(self):
        body = {**GOOD, 'mode': 'pocket', 'layer': 0.2, 'path': 'below', 'outside': 'cut'}
        got = parse_cut(json.dumps(body).encode())
        self.assertEqual((got['mode'], got['layer'], got['path']), ('pocket', 0.2, 'below'))
        for wrong in (0.3, True, None, '0.2'):
            self.refused({**body, 'layer': wrong}, path='layer')
        self.refused({k: v for k, v in body.items() if k != 'layer'}, path='layer')
        self.refused({k: v for k, v in body.items() if k != 'path'}, path='path')
        self.refused({**body, 'outside': 'keep'}, path='outside')
        self.refused({**body, 'plate': {**GOOD['plate'], 'z0': -20, 'z1': -4}}, path='plate.z1')
        self.refused({**GOOD, 'layer': 0.2}, path='layer')
        self.refused({**body, 'gap': 0}, path='gap')
        self.refused({**GOOD, 'mode': 'other'}, path='mode')
        self.assertEqual(parse_cut(json.dumps(GOOD).encode())['mode'], 'through')

    def test_not_json(self):
        for body in (b'', b'{', b'\xff\xfe', b'[]', b'[' * 100000, json.dumps(GOOD).replace('0.3', 'NaN').encode(), json.dumps(GOOD).replace('0.3', '1e999').encode()):
            self.refused(body)

    def test_too_large(self):
        self.refused(b' ' * (MAX_CUT + 1), 'too_large')

    def test_fields(self):
        for path, value, at in (
                (['plate', 'outline', 1, 0], 301, 'plate.outline.1'), (['plate', 'outline', 1], [1, 2, 3], 'plate.outline.1'),
                (['plate', 'outline', 1, 0], True, 'plate.outline.1'), (['plate', 'outline', 1, 0], '1', 'plate.outline.1'),
                (['plate', 'outline'], [[0, 0], [1, 1]], 'plate.outline'), (['plate', 'outline'], [[0, 0]] * 3001, 'plate.outline'),
                (['plate', 'z1'], -5.8, 'plate.z1'), (['plate', 'z1'], 15, 'plate.z1'), (['gap'], 2.1, 'gap'), (['gap'], None, 'gap'),
                (['minWidth'], 5.1, 'minWidth'), (['mode'], 'carve', 'mode'), (['parts'], [], 'parts'), (['parts'], ['a', 'a'], 'parts'),
                (['parts'], ['../a'], 'parts'), (['chassisCuts'], GOOD['chassisCuts'] * 9, 'chassisCuts'),
                (['chassisCuts', 0, 'dir'], 'w', 'chassisCuts.0'), (['chassisCuts', 0, 'keep'], 0, 'chassisCuts.0'),
                (['chassisCuts', 0, 'keep'], True, 'chassisCuts.0'), (['chassisCuts', 0, 'dir'], [], 'chassisCuts.0'),
                (['chassisCuts', 0, 'tilt'], 61, 'chassisCuts.0.tilt'), (['box', 'x1'], -21, 'box.x1'), (['box', 'z1'], -8, 'box.z1'),
                (['chassis', 'id'], 'a/b', 'chassis.id'), (['chassis', 'id'], '..', 'chassis.id'), (['chassis', 'version'], '1', 'chassis.version'),
                (['chassis'], {'sha256': 'A' * 64, 'frame': TURN}, 'chassis.sha256'), (['chassis'], {'sha256': SHA}, 'chassis'),
                (['chassis'], {'sha256': SHA, 'frame': TURN, 'id': 'me'}, 'chassis'), (['chassis'], 'me', 'chassis'),
                (['chassis'], {'sha256': SHA, 'frame': {'m': [1, 0, 0, 0, 1, 0, 0, 0, -1], 't': [0, 0, 0]}}, 'chassis.frame.m'),
                (['chassis'], {'sha256': SHA, 'frame': {'m': [1, 0.1, 0, 0, 1, 0, 0, 0, 1], 't': [0, 0, 0]}}, 'chassis.frame.m'),
                (['outside'], 'x', 'outside'), (['outside'], [], 'outside'), (['extra'], 1, '')):
            self.refused(having(path, value), path=at)


if __name__ == '__main__':
    unittest.main()
