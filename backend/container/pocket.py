"""A pocket for the chassis in a printed jig: flat geometry in layers, no files and no HTTP. mm, chassis coordinates.

The jig is put in straight along z and rests with one face (the contact face) on the chassis. A layer keeps clear of
everything it passes on its way in, so from the bed to the contact face the layers only get smaller: no undercuts,
and no support when printed on the bed."""
import math

import numpy as np
from manifold3d import CrossSection, Manifold, OpType

from chassis import SKIN
from cut import CutFailed, LEAST, SIMPLIFY, SLACK, grown, section

GRID = 0.01         # mm, of the corners handed out
ON = 0.75           # grid steps: a corner this near an edge of the next layer lies on it
TURNS = 16
MAX_LAYERS, MAX_POINTS = 150, 40000


def heights(z0, z1, layer, path):
    """The layers from the bed on, full ones at the contact face; the first may be thinner."""
    n = math.ceil((z1 - z0) / layer - 1e-6)
    if n > MAX_LAYERS:
        raise CutFailed('layers')
    off = [min(i * layer, z1 - z0) for i in range(n, -1, -1)]  # from the contact face
    return [(z1 - a, z1 - b) if path == 'below' else (z0 + b, z0 + a) for a, b in zip(off, off[1:])]


def firm(region, width):
    """Without strips narrower than width; square corners stay. Simpler than cut.wide(), which is too slow for
    many layers: where a strip leaves a wider part a stub of 0.2 times the width is left."""
    if width <= 0:
        return region
    r = width / 2
    return grown(grown(grown(region, -r), r), 0.42 * r) ^ region


def shadows(solid, steps, z0, z1, gap, path):
    """For every layer all of the chassis it passes or comes within the gap of, seen from above."""
    up, seen, done = path == 'below', CrossSection(), None
    for lo, hi in steps:
        upto = min(hi + gap, z1 - SKIN) if up else max(lo - gap, z0 + SKIN)
        if upto != done:
            new = solid.trim_by_plane((0, 0, -1), -upto) if up else solid.trim_by_plane((0, 0, 1), upto)
            if done is not None:
                new = new.trim_by_plane((0, 0, 1), done) if up else new.trim_by_plane((0, 0, -1), -done)
            if not new.is_empty():
                seen = seen + new.project()
            done = upto
        yield seen


def tidy(ring):
    """Without repeated corners and spikes (there and straight back); [] when nothing is left."""
    out = []
    for p in ring:
        out.append(p)
        while len(out) > 1:
            if out[-1] == out[-2]:
                out.pop()
            elif len(out) > 2 and out[-1] == out[-3]:
                del out[-2:]
            else:
                break
    while len(out) > 2:
        if out[0] == out[-1] or out[0] == out[-2]:
            out = out[:-1] if out[0] == out[-1] else out[:-2]
        elif out[1] == out[-1]:
            out = out[1:-1]
        else:
            break
    return out if len(out) > 2 else []


def with_corners(ring, spots):
    """The ring with the spots that lie on its edges as corners."""
    a = np.array(ring)
    d, out = np.roll(a, -1, 0) - a, []
    for i, p in enumerate(ring):
        q, size = ring[(i + 1) % len(ring)], math.hypot(*d[i])
        near = spots[((spots >= np.minimum(p, q) - 1) & (spots <= np.maximum(p, q) + 1)).all(1)]
        along, off = (near - a[i]) @ d[i] / size ** 2, np.abs((near - a[i]) @ (-d[i][1], d[i][0])) / size
        hits = sorted((float(f), tuple(s)) for f, s in zip(along, near.tolist()) if 0 < f < 1)
        hits = [s for f, s in hits if s != p and s != q and off[near.tolist().index(list(s))] < ON]
        out += [p, *hits]
    return tidy(out)


def snapped(rooms):
    """The regions as rings of whole grid steps. Edges of neighbouring layers are the same or clearly apart: nearly
    the same ones would leave the app's mesh open. Corners go up and down the layers until none is missing."""
    layers = [[t for t in (tidy([tuple(p) for p in np.round(np.asarray(q) / GRID).astype(int).tolist()]) for q in r.to_polygons()) if t] for r in rooms]
    for turn in range(TURNS):
        before, order = [list(rings) for rings in layers], range(len(layers))
        for k in order if turn % 2 == 0 else reversed(order):
            if not layers[k]:
                continue
            spots = np.unique(np.array([p for rings in layers[max(k - 1, 0):k + 2] for ring in rings for p in ring]), axis=0)
            layers[k] = [r for r in (with_corners(ring, spots) for ring in layers[k]) if r]
        if layers == before:
            break
    return layers  # it may go round in circles over a few corners: the app checks its mesh too


def region(rings):
    return CrossSection([np.array(r) * GRID for r in rings])


def check(steps, rooms, shades, solid, gap):
    under, solids = None, []
    for (lo, hi), room, shade in zip(steps, rooms, shades):
        if (room ^ grown(shade, gap - SLACK)).area() > 1e-3:
            raise CutFailed('gap')
        if under is not None and (room - grown(under, 0.02)).area() > 1e-3:
            raise CutFailed('undercut')
        under = room
        solids.append(room.extrude(hi - lo).translate((0, 0, lo)))
    lo, hi = min(steps[0][0], steps[-1][0]), max(steps[0][1], steps[-1][1])  # the contact face may touch, as in slab()
    solid = solid.trim_by_plane((0, 0, 1), lo + SKIN).trim_by_plane((0, 0, -1), SKIN - hi)
    if (Manifold.batch_boolean(solids, OpType.Add) ^ solid).volume() > 1e-3:
        raise CutFailed('overlap')


def pocket(outline, solid, z0, z1, gap, min_width, layer, path, frame=None):
    """solid: all of the chassis that counts (a Manifold), at every height. path: 'below' or 'above', where the jig
    comes from; its bed is on that side. gap: more than SLACK. frame: (x0, y0, x1, y1) to keep only what lies inside it."""
    plate = section(outline)
    if frame is not None:
        plate = plate ^ CrossSection.square((frame[2] - frame[0], frame[3] - frame[1])).translate(frame[:2])
        if plate.is_empty():
            return {'pieces': [], 'dropped': 0, 'through': 0}
    x0, y0, x1, y1 = plate.bounds()
    for normal, at in (((1, 0, 0), x0 - 3), ((-1, 0, 0), -x1 - 3), ((0, 1, 0), y0 - 3), ((0, -1, 0), -y1 - 3)):
        solid = solid.trim_by_plane(normal, at)
    steps, rooms = heights(z0, z1, layer, path), []
    shades = list(shadows(solid, steps, z0, z1, gap, path))
    for shade in shades:
        room = firm((plate - grown(shade, gap)).simplify(SIMPLIFY), min_width).simplify(SIMPLIFY)
        rooms.append(room ^ rooms[-1] if rooms else room)
    pieces, dropped = [], 0
    for part in rooms[0].decompose():  # the layers only get smaller, so what hangs together does so at the bed
        if part.area() < LEAST:
            dropped += 1
            continue
        rings = snapped([r ^ part for r in rooms])
        n = next((i for i, r in enumerate(rings) if not r), len(rings))
        rings, solids = rings[:n], [region(r) for r in rings[:n]]
        if not n:
            dropped += 1
            continue
        check(steps, solids, shades, solid, gap)
        layers = []
        for (lo, hi), r in zip(steps, rings):
            if layers and layers[-1][2] == r:
                layers[-1][0], layers[-1][1] = min(lo, layers[-1][0]), max(hi, layers[-1][1])
            else:
                layers.append([lo, hi, r])
        volume = sum(s.area() * (hi - lo) for (lo, hi), s in zip(steps, solids))
        pieces.append({'volume': round(volume, 1), 'layers': [
            {'z0': round(lo, 4), 'z1': round(hi, 4), 'loops': [[[round(x * GRID, 2), round(y * GRID, 2)] for x, y in q] for q in r]} for lo, hi, r in layers]})
    if sum(len(q) for p in pieces for s in p['layers'] for q in s['loops']) > MAX_POINTS:
        raise CutFailed('points')
    pieces.sort(key=lambda p: -p['volume'])
    return {'pieces': pieces, 'dropped': dropped, 'through': round((plate - rooms[0]).area(), 2)}
