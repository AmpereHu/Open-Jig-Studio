"""Reading STEP files and slicing the chassis, on made-up solids."""
import math
import tempfile
import unittest
from pathlib import Path

import shapes  # noqa: F401  (puts container/ on the path)
import cadquery as cq

from chassis import StepUnreadable, cut_normal, load_parts, slab

HERE = {'m': [1, 0, 0, 0, 1, 0, 0, 0, 1], 't': [0, 0, 0]}


class Chassis(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        cls.block = cq.Workplane().box(20, 10, 5, centered=(True, True, False)).faces('>Z').workplane().hole(3)
        cls.file = cls.write('block', cls.block)
        cls.parts = load_parts([('a', cls.file)], HERE)

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    @classmethod
    def write(cls, name, shape, **kw):
        path = Path(cls.tmp.name) / (name + '.step')
        cq.exporters.export(shape, str(path), **kw)
        return path

    def test_volume(self):
        want = 1000 - math.pi * 1.5 ** 2 * 5
        self.assertAlmostEqual(self.parts['a'].volume(), want, delta=want / 1000)

    def test_frame(self):  # a quarter turn to the left, then moved
        got = load_parts([('a', self.file)], {'m': [0, -1, 0, 1, 0, 0, 0, 0, 1], 't': [100, 0, -5]})['a'].bounding_box()
        for a, b in zip(got, (95, -10, -5, 105, 10, 0)):
            self.assertAlmostEqual(a, b, 2)

    def test_two_solids(self):
        two = cq.Workplane().box(2, 2, 2).add(cq.Workplane(origin=(10, 0, 0)).box(3, 3, 3)).combine(glue=False)
        self.assertAlmostEqual(load_parts([('a', self.write('two', two))], HERE)['a'].volume(), 35, 2)

    def test_inches(self):
        text = self.file.read_text()
        self.assertIn('SI_UNIT(.MILLI.,.METRE.)', text)
        path = Path(self.tmp.name) / 'metre.step'
        path.write_text(text.replace('SI_UNIT(.MILLI.,.METRE.)', 'SI_UNIT(.CENTI.,.METRE.)'))
        self.assertAlmostEqual(load_parts([('a', path)], HERE)['a'].volume() / self.parts['a'].volume(), 1000, delta=1)

    def test_unreadable(self):
        face = self.write('face', cq.Workplane().rect(5, 5).extrude(1).faces('>Z'))
        junk = Path(self.tmp.name) / 'junk.step'
        junk.write_text('ISO-10303-21;\nnothing of use')
        for path in (face, junk):
            with self.assertRaises(StepUnreadable, msg=path.name):
                load_parts([('a', path)], HERE)

    def test_slab_skin(self):
        self.assertTrue(slab(self.parts, ['a'], [], None, 5, 7).is_empty())
        self.assertAlmostEqual(slab(self.parts, ['a'], [], None, 4, 7).bounding_box()[2], 4.02, 3)

    def test_box(self):
        got = slab(self.parts, ['a'], [], {'x0': 0, 'y0': -20, 'x1': 30, 'y1': 20, 'z0': 1, 'z1': 9}, 0, 3).bounding_box()
        for a, b in zip(got, (0, -5, 1, 10, 5, 2.98)):
            self.assertAlmostEqual(a, b, 3)
        self.assertTrue(slab(self.parts, ['a'], [], {'x0': 0, 'y0': 0, 'x1': 9, 'y1': 9, 'z0': 4, 'z1': 9}, 0, 3).is_empty())

    def test_path(self):
        self.assertTrue(slab(self.parts, ['a'], [], None, 6, 7).is_empty())
        below = slab(self.parts, ['a'], [], None, 6, 7, 'below').bounding_box()
        self.assertAlmostEqual(below[2], 0, 3)
        self.assertAlmostEqual(below[5], 5, 3)
        self.assertTrue(slab(self.parts, ['a'], [], None, 6, 7, 'above').is_empty())
        self.assertAlmostEqual(slab(self.parts, ['a'], [], None, 1, 2, 'above').bounding_box()[2], 1.02, 3)
        # the box limits the sides, not how far away the plate comes from
        side = slab(self.parts, ['a'], [], {'x0': 0, 'y0': -20, 'x1': 30, 'y1': 20, 'z0': 5.5, 'z1': 8}, 6, 7, 'below').bounding_box()
        self.assertAlmostEqual(side[0], 0, 3)
        self.assertAlmostEqual(side[2], 0, 3)

    def test_cuts(self):
        level = slab(self.parts, ['a'], [{'dir': 'z', 'tilt': 0, 'at': 2, 'keep': 1}], None, 0, 9).bounding_box()
        self.assertAlmostEqual(level[2], 2, 6)
        whole = slab(self.parts, ['a'], [], None, 0, 9).volume()
        for keep in (1, -1):  # through the middle of the block, tilted: half each
            half = slab(self.parts, ['a'], [{'dir': 'y', 'tilt': 30, 'at': 0, 'keep': keep}], None, 0, 9)
            self.assertAlmostEqual(half.volume(), whole / 2, delta=0.2)

    def test_cut_normal(self):  # as cutNormal() of the app gives them
        c, s = math.sqrt(3) / 2, 0.5
        want = {('x', -30): (c, -s, 0), ('x', 0): (1, 0, 0), ('x', 30): (c, s, 0), ('y', -30): (s, c, 0),
                ('y', 0): (0, 1, 0), ('y', 30): (-s, c, 0), ('z', -30): (0, 0, 1), ('z', 0): (0, 0, 1), ('z', 30): (0, 0, 1)}
        for (d, tilt), n in want.items():
            for a, b in zip(cut_normal({'dir': d, 'tilt': tilt}), n):
                self.assertAlmostEqual(a, b, 9)


if __name__ == '__main__':
    unittest.main()
