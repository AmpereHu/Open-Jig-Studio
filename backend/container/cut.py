"""Cutting a plate with the chassis: flat geometry only, no files and no HTTP. All in mm, chassis coordinates.

through() takes away everything the tool covers seen from above, grown by the gap. What it returns are cut lines,
not the edges of the pieces: along the plate's own edge a line runs RIM outside, so the app cuts across that edge
and never along it. The part of the plate inside a line is the piece."""
import numpy as np
from manifold3d import CrossSection, JoinType

RIM = 3.0         # mm a cut line runs outside the plate's own edge
LEAST = 5.0       # mm2; smaller pieces are left out
SIMPLIFY = 0.01   # mm
SLACK = 0.03      # mm a piece may come closer than the gap (round corners are polygons, lines are simplified)
MAX_POINTS = 3000
MAX_VOIDS = 20
HAIR = 0.001      # mm: parts nearer than this touch
CORNERS = 64      # segments of a full circle


class CutFailed(Exception):
    """The result is not one to hand out; args[0] says why (for the log)."""


def signed_area(pts):
    x, y = np.asarray(pts, dtype=float).T
    return float(np.dot(x, np.roll(y, -1)) - np.dot(np.roll(x, -1), y)) / 2


def section(outline):
    """The inside of an outline. CrossSection fills counter-clockwise rings only: a clockwise one would be empty."""
    pts, size = np.asarray(outline, dtype=float), signed_area(outline)
    out = CrossSection([pts if size > 0 else pts[::-1]])
    if abs(size) < LEAST or abs(out.area() - abs(size)) > 0.01 + 1e-4 * abs(size):
        raise CutFailed('outline')  # it crosses itself
    return out


def grown(region, by):
    return region.offset(by, JoinType.Round, 2, CORNERS)


def wide(region, width):
    """Without strips narrower than width. Shrinking and growing again rounds the corners off too: a bit left over
    comes back when it is small and touches what stays in one place only. A neck between two parts touches both."""
    if width <= 0:
        return region
    r = width / 2
    core = grown(grown(region, -r), r) ^ region
    reach, out = grown(core, r), core
    for bit in grown(region - core, -HAIR).decompose():
        bit = grown(bit, 2 * HAIR) ^ region
        if (bit - reach).area() < 1e-6 and len((grown(bit, HAIR) ^ core).decompose()) == 1:
            out = out + bit
    return out


def line(piece, plate, tool):
    room = grown(piece, RIM) - tool - (plate - piece)
    part = max(room.decompose(), key=lambda c: (c ^ piece).area()).simplify(SIMPLIFY)
    rings = [np.round(np.asarray(r), 4).tolist() for r in part.to_polygons()]
    outer = [r for r in rings if signed_area(r) > 0]
    voids = [r for r in rings if signed_area(r) < 0 and (CrossSection([np.array(r[::-1])]) ^ plate).area() > 1e-3]
    if len(outer) != 1:
        raise CutFailed('line')
    return {'pts': outer[0], 'voids': voids}


def check(got, piece, plate, shadow, gap):
    if len(got['voids']) > MAX_VOIDS:
        raise CutFailed('voids')
    if len(got['pts']) > MAX_POINTS or sum(map(len, got['voids'])) > MAX_POINTS:
        raise CutFailed('points')
    kept = CrossSection([np.array(r) for r in (got['pts'], *got['voids'])]) ^ plate
    if (kept - piece).area() + (piece - kept).area() > 0.1 + 1e-3 * piece.area():
        raise CutFailed('line')
    if (kept ^ grown(shadow, gap - SLACK)).area() > 1e-3:
        raise CutFailed('gap')


def through(outline, slab, gap, min_width, frame=None):
    """slab: the tool between the two faces of the plate (a Manifold, maybe empty). See the head of the file.
    frame: (x0, y0, x1, y1) to keep only what lies inside it, right up to its sides."""
    plate = section(outline)
    inside = plate if frame is None else CrossSection.square((frame[2] - frame[0], frame[3] - frame[1])).translate(frame[:2])
    rest = CrossSection() if frame is None else grown(plate, RIM + 1) - inside
    shadow = CrossSection() if slab.is_empty() else slab.project()
    tool = grown(shadow, gap) if gap > 0 else shadow
    pieces, dropped = [], 0
    for piece in wide(plate - tool - rest, min_width).decompose():
        if piece.area() < LEAST:
            dropped += 1
            continue
        got = line(piece, plate, tool + rest)
        check(got, piece, plate, shadow, gap)
        pieces.append({'area': round(piece.area(), 2), **got})
    pieces.sort(key=lambda p: -p['area'])
    return {'pieces': pieces, 'dropped': dropped, 'removed': round((plate ^ inside ^ tool).area(), 2)}
