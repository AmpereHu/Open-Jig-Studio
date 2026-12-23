"""The through cut: what is left of a plate beside a tool, as cut lines."""
import math
import unittest

from shapes import RECT, area, box, post, region
from manifold3d import Manifold

from cut import CutFailed, through


class Through(unittest.TestCase):
    def one(self, *args):
        got = through(*args)
        self.assertEqual(len(got['pieces']), 1)
        return got['pieces'][0], got

    def test_untouched(self):
        piece, got = self.one(RECT, Manifold(), 0.3, 2)
        self.assertAlmostEqual(piece['area'], 800, 1)
        self.assertEqual((got['removed'], got['dropped']), (0, 0))

    def test_clockwise(self):
        tool = box(5, -30, 0, 30, 30, 2)
        self.assertEqual(through(RECT[::-1], tool, 0.3, 2)['pieces'][0]['area'], through(RECT, tool, 0.3, 2)['pieces'][0]['area'])

    def test_notch(self):
        piece, got = self.one(RECT, box(5, -30, 0, 30, 30, 2), 0.3, 2)
        self.assertAlmostEqual(piece['area'], 494, delta=0.5)
        self.assertAlmostEqual(got['removed'], 306, delta=0.5)

    def test_line_runs_outside(self):
        piece, _ = self.one(RECT, box(5, -30, 0, 30, 30, 2), 0.3, 2)
        ys = [p[1] for p in piece['pts']]
        self.assertLess(min(ys), -10.5)
        self.assertGreater(max(ys), 10.5)
        self.assertAlmostEqual((region(piece['pts']) ^ region(RECT)).area(), piece['area'], delta=0.05)

    def test_split(self):
        got = through(RECT, box(-1, -30, 0, 1, 30, 2), 0.5, 2)
        self.assertEqual([round(p['area']) for p in got['pieces']], [370, 370])
        for p in got['pieces']:  # each line holds its own piece only
            self.assertAlmostEqual((region(p['pts']) ^ region(RECT)).area(), p['area'], delta=0.05)

    def test_void(self):
        piece, _ = self.one(RECT, post(0, 0, 3), 0.3, 2)
        self.assertEqual(len(piece['voids']), 1)
        self.assertAlmostEqual(-area(piece['voids'][0]), math.pi * 3.3 ** 2, delta=0.3)
        self.assertGreater(area(piece['pts']), 0)

    def test_void_at_the_edge(self):
        piece, _ = self.one(RECT, post(0, 9.5, 2), 0.3, 0)  # half over the edge: a bay
        self.assertAlmostEqual((region(piece['pts'], piece['voids']) ^ region(RECT)).area(), piece['area'], delta=0.05)

    def test_narrow(self):
        tool = box(-3, -30, 0, -0.5, 30, 2) + box(0.5, -30, 0, 3, 30, 2)
        self.assertEqual(len(through(RECT, tool, 0, 2)['pieces']), 2)
        self.assertEqual(len(through(RECT, tool, 0, 0)['pieces']), 3)

    def test_short_neck(self):  # 1.8 mm wide at one place only, between two round holes
        tool = post(0, 5.9, 5) + post(0, -5.9, 5)
        self.assertEqual(len(through(RECT, tool, 0, 2)['pieces']), 2)
        self.assertEqual(len(through(RECT, tool, 0, 1.7)['pieces']), 1)

    def test_corners_stay(self):
        piece, _ = self.one(RECT, Manifold(), 0.3, 5)
        self.assertGreater(piece['area'], 799.5)

    def test_small_dropped(self):
        tool = box(-30, -30, 0, 0, 30, 2) + box(2, -30, 0, 5, 30, 2) + box(0, -30, 0, 5, 8, 2)
        got = through(RECT, tool, 0, 0)  # leaves 2 x 2 mm in the corner between them
        self.assertEqual((len(got['pieces']), got['dropped']), (1, 1))

    def test_gone(self):
        got = through(RECT, box(-40, -40, 0, 40, 40, 2), 0.3, 2)
        self.assertEqual((got['pieces'], got['removed']), ([], 800))

    def test_too_many_voids(self):
        tool = Manifold.batch_boolean([post(-18 + 3 * i, -6 + 6 * j, 0.5) for i in range(9) for j in range(3)], op())
        with self.assertRaises(CutFailed) as e:
            through(RECT, tool, 0.1, 0)
        self.assertEqual(e.exception.args[0], 'voids')

    def test_frame(self):
        piece, got = self.one(RECT, Manifold(), 0.3, 2, (-5, -30, 5, 30))
        self.assertAlmostEqual(piece['area'], 200, delta=0.1)
        xs, ys = zip(*piece['pts'])
        self.assertTrue(min(xs) >= -5.001 and max(xs) <= 5.001 and min(ys) < -10.5 and max(ys) > 10.5, piece['pts'])
        self.assertEqual(got['removed'], 0)

    def test_frame_and_tool(self):
        piece, got = self.one(RECT, post(0, 0, 2) + post(12, 0, 3), 0.3, 0, (-5, -30, 5, 30))
        self.assertEqual(len(piece['voids']), 1)
        self.assertAlmostEqual(got['removed'], math.pi * 2.3 ** 2, delta=0.1)

    def test_frame_misses(self):
        self.assertEqual(through(RECT, Manifold(), 0.3, 2, (30, 30, 40, 40))['pieces'], [])

    def test_no_gap(self):
        piece, _ = self.one(RECT, box(5, -30, 0, 30, 30, 2), 0, 0)
        self.assertAlmostEqual(piece['area'], 500, delta=0.1)


def op():
    from manifold3d import OpType
    return OpType.Add


if __name__ == '__main__':
    unittest.main()
