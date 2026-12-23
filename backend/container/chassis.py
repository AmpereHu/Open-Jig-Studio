"""The chassis as solids to cut with: STEP files read with CadQuery, turned into closed meshes for Manifold.
Coordinates after load_parts() are those of the app's chassis: mm, x right, y front, z up."""
import math

import cadquery as cq
import manifold3d as m3
import numpy as np

TOLERANCE, ANGLE = 0.01, 0.1  # mm and radians between a surface and its triangles
WELD = 5       # decimals (mm): corners of neighbouring faces that are one point
SKIN = 0.02    # mm off both ends of the height range: a face the plate rests on is no obstacle (CLEAR.skin in the app)
FAR = 1000.0   # mm


class StepUnreadable(Exception):
    """No closed solid in the file."""


def mesh_of(solid):
    """One solid as a Manifold. Every face comes with corners of its own: they are welded first, or the mesh is open."""
    corners, triangles = solid.tessellate(TOLERANCE, ANGLE)
    if not triangles:
        raise StepUnreadable('no triangles')
    points, at = np.unique(np.round([p.toTuple() for p in corners], WELD), axis=0, return_inverse=True)
    tri = at.reshape(-1)[np.array(triangles)]
    tri = tri[(tri[:, 0] != tri[:, 1]) & (tri[:, 1] != tri[:, 2]) & (tri[:, 0] != tri[:, 2])]
    a, b, c = (points[tri[:, i]] for i in range(3))
    if np.einsum('ij,ij->', a, np.cross(b, c)) < 0:  # inside out
        tri = tri[:, ::-1]
    try:
        out = m3.Manifold(m3.Mesh64(points, tri.astype(np.uint64)))
    except m3.ManifoldError as e:
        raise StepUnreadable('not closed') from e
    if out.is_empty() or abs(out.volume() - abs(solid.Volume())) > 0.01 * abs(solid.Volume()):
        raise StepUnreadable('volume')
    return out


def read_step(path):
    try:
        solids = [s for shape in cq.importers.importStep(str(path)).vals() for s in shape.Solids()]
    except Exception as e:  # OpenCascade raises many kinds
        raise StepUnreadable('import') from e
    if not solids:
        raise StepUnreadable('no solid')
    return m3.Manifold.batch_boolean([mesh_of(s) for s in solids], m3.OpType.Add)


def load_parts(steps, frame):
    """{id: Manifold}. steps: [(id, path)]; frame: {m: rotation row by row, t: shift}, q = m p + t."""
    place = np.column_stack([np.reshape(frame['m'], (3, 3)), frame['t']])
    return {id_: read_step(path).transform(place) for id_, path in steps}


def cut_normal(cut):
    """cutNormal() of frontend/js/chassis-cut.js."""
    c, s = math.cos(math.radians(cut['tilt'])), math.sin(math.radians(cut['tilt']))
    return {'z': (0, 0, 1), 'x': (c, s, 0), 'y': (-s, c, 0)}[cut['dir']]


def slab(parts, ids, cuts, box, z0, z1):
    """What is in the way of a plate between the heights z0 and z1: the named parts, after the cuts of the
    chassis, inside the box (None: everywhere)."""
    lo, hi = [-FAR, -FAR, z0 + SKIN], [FAR, FAR, z1 - SKIN]
    if box:
        lo = [box['x0'], box['y0'], max(lo[2], box['z0'])]
        hi = [box['x1'], box['y1'], min(hi[2], box['z1'])]
    if any(b - a <= 0 for a, b in zip(lo, hi)):
        return m3.Manifold()
    out = []
    for id_ in ids:
        part = parts[id_]
        for axis in range(3):  # the box first: it leaves little for the rest
            n = [0, 0, 0]
            n[axis] = 1
            part = part.trim_by_plane(n, lo[axis])
            n[axis] = -1
            part = part.trim_by_plane(n, -hi[axis])
        for cut in cuts:
            n, keep = cut_normal(cut), cut['keep']
            part = part.trim_by_plane([keep * v for v in n], keep * cut['at'])
        out.append(part)
    return m3.Manifold.batch_boolean(out, m3.OpType.Add) if len(out) > 1 else out[0]
