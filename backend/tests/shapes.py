"""Made-up shapes for the tests: no chassis data in this repo."""
import sys
from pathlib import Path

import numpy as np

CONTAINER = Path(__file__).resolve().parents[1] / 'container'
if CONTAINER.is_dir():  # in the image the modules are on PYTHONPATH
    sys.path.insert(0, str(CONTAINER))

from manifold3d import CrossSection, Manifold  # noqa: E402

RECT = [[-20, -10], [20, -10], [20, 10], [-20, 10]]


def box(x0, y0, z0, x1, y1, z1):
    return Manifold.cube((x1 - x0, y1 - y0, z1 - z0)).translate((x0, y0, z0))


def post(x, y, r, z0=0, z1=2):
    return Manifold.cylinder(z1 - z0, r, r, 256).translate((x, y, z0))


def area(pts):
    return sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(pts, pts[1:] + pts[:1])) / 2


def region(pts, voids=()):
    """The inside of a cut line (its voids run clockwise)."""
    return CrossSection([np.array(pts), *(np.array(v) for v in voids)])
