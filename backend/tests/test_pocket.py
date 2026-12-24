"""The pocket of a printed jig: steps that follow the chassis and can be put straight in."""
import unittest

import numpy as np
from manifold3d import CrossSection, Manifold, OpType

from shapes import RECT, area, box

import pocket as module
from cut import CutFailed
from pocket import pocket, tidy

FLOOR = box(-30, -20, 0, 30, 20, 5)                 # the chassis; the jig comes from below, its top at 0
STEP = FLOOR + box(5, -20, -1, 30, 20, 0)           # 1 mm lower on one side
FLARE = FLOOR + box(-2, -2, -3, 2, 2, 0) + box(-5, -5, -8, 5, 5, -3)  # wide below the jig, thin in it


def solid(piece):
    return Manifold.batch_boolean([CrossSection([np.array(q) for q in s['loops']]).extrude(s['z1'] - s['z0']).translate((0, 0, s['z0'])) for s in piece['layers']], OpType.Add)


def size(layer):
    return sum(area(q) for q in layer['loops'])


class Pocket(unittest.TestCase):
    def one(self, *args, **kw):
        got = pocket(RECT, *args, **kw)
        self.assertEqual(len(got['pieces']), 1)
        return got['pieces'][0], got

    def test_nothing_in_the_way(self):
        piece, got = self.one(Manifold(), -4, 0, 0.3, 2, 0.2, 'below')
        self.assertEqual([(s['z0'], s['z1']) for s in piece['layers']], [(-4, 0)])
        self.assertAlmostEqual(piece['volume'], 3200, 1)
        self.assertEqual((got['dropped'], got['through']), (0, 0))

    def test_rests_on_the_floor(self):  # the contact face has no gap
        piece, _ = self.one(FLOOR, -4, 0, 0.3, 2, 0.2, 'below')
        self.assertAlmostEqual(piece['volume'], 3200, 1)

    def test_step(self):  # 0.3 mm below the step and beside it, in whole layers
        piece, _ = self.one(STEP, -4, 0, 0.3, 2, 0.2, 'below')
        self.assertEqual(len(piece['layers']), 2)
        low, high = piece['layers']
        self.assertAlmostEqual(size(low), 800, 1)
        self.assertAlmostEqual(size(high), 24.7 * 20, delta=0.3)
        self.assertAlmostEqual(low['z1'], -1.4, 3)
        self.assertEqual((low['z0'], high['z1']), (-4, 0))

    def test_from_above(self):  # the same upside down
        turned = STEP.mirror((0, 0, 1))
        piece, _ = self.one(turned, 0, 4, 0.3, 2, 0.2, 'above')
        low, high = piece['layers']
        self.assertEqual((low['z1'], high['z0']), (4, 0))
        self.assertAlmostEqual(size(high), 24.7 * 20, delta=0.3)

    def test_no_undercut(self):
        piece, got = self.one(FLARE, -2, 0, 0.3, 2, 0.2, 'below')
        self.assertAlmostEqual(got['through'], 10.6 ** 2, delta=0.5)
        jig = solid(piece)
        self.assertLess(max((jig.translate((0, 0, -h)) ^ FLARE).volume() for h in np.arange(0.02, 12, 0.4)), 1e-3)

    def test_narrow_goes(self):  # a wall 1 mm wide between two posts; it leaves with its layer only
        posts = FLOOR + box(-30, -20, -1, -0.8, 20, 0) + box(0.8, -20, -1, 30, 20, 0)
        piece, _ = self.one(posts, -4, 0, 0.3, 2, 0.2, 'below')
        self.assertEqual(piece['layers'][-1]['z1'], -1.4)
        piece, _ = self.one(posts, -4, 0, 0.3, 0.5, 0.2, 'below')
        self.assertEqual(piece['layers'][-1]['z1'], 0)

    def test_pieces(self):  # cut right through
        got = pocket(RECT, FLOOR + box(-1, -20, -9, 1, 20, 0), -4, 0, 0.3, 2, 0.5, 'below')
        self.assertEqual(len(got['pieces']), 2)
        self.assertAlmostEqual(got['through'], 52, delta=0.3)

    def test_frame(self):
        piece, _ = self.one(FLOOR, -4, 0, 0.3, 2, 0.5, 'below', frame=(0, -30, 30, 30))
        self.assertAlmostEqual(piece['volume'], 1600, delta=1)
        self.assertEqual(pocket(RECT, FLOOR, -4, 0, 0.3, 2, 0.5, 'below', frame=(50, 50, 60, 60))['pieces'], [])

    def test_layers_get_smaller(self):  # a slope: a step in every layer
        slope = FLOOR + Manifold.hull_points([(x, y, z) for y in (-20, 20) for x, z in ((0, 0), (30, 0), (30, -3))])
        piece, _ = self.one(slope, -4, 0, 0.3, 2, 0.1, 'below')
        sizes = [size(s) for s in piece['layers']]
        self.assertGreater(len(sizes), 15)
        self.assertEqual(sizes, sorted(sizes, reverse=True))
        self.assertAlmostEqual((solid(piece) ^ slope.trim_by_plane((0, 0, -1), 0.02)).volume(), 0, 3)

    def test_neighbours_share_corners(self):  # a corner on an edge of the next layer is a corner there too
        turn = FLOOR + box(-4, -9, -1, 4, 9, 0).rotate((0, 0, 17)) + box(-3, -3, -2, 3, 3, 0).rotate((0, 0, 40))
        piece, _ = self.one(turn, -4, 0, 0.3, 2, 0.2, 'below')
        for one, two in zip(piece['layers'], piece['layers'][1:]):
            for a, b in ((one, two), (two, one)):
                spots = np.array([p for q in a['loops'] for p in q])
                for ring in b['loops']:
                    for p, q in zip(np.array(ring), np.array(ring[1:] + ring[:1])):
                        d = q - p
                        f, off = (spots - p) @ d / (d @ d), np.abs((spots - p) @ np.array([-d[1], d[0]])) / np.hypot(*d)
                        self.assertFalse(((f > 1e-6) & (f < 1 - 1e-6) & (off < 0.007)).any())

    def test_limits(self):
        with self.assertRaises(CutFailed) as e:
            pocket(RECT, FLOOR, -16, 0, 0.3, 2, 0.1, 'below')
        self.assertEqual(e.exception.args[0], 'layers')
        module.MAX_POINTS, was = 5, module.MAX_POINTS
        try:
            with self.assertRaises(CutFailed) as e:
                pocket(RECT, STEP, -4, 0, 0.3, 2, 0.5, 'below')
            self.assertEqual(e.exception.args[0], 'points')
        finally:
            module.MAX_POINTS = was

    def test_tidy(self):
        a, b, c, d = (0, 0), (5, 0), (5, 5), (9, 9)
        self.assertEqual(tidy([a, b, b, c]), [a, b, c])
        self.assertEqual(sorted(tidy([a, b, c, d, c])), [a, b, c])
        self.assertEqual(tidy([a, b, a]), [])


if __name__ == '__main__':
    unittest.main()
