"""Heel-strike and toe-off detection from landmark kinematics.

Coordinate-based method for side-view video: heel strike is taken at each local
maximum of the heel's forward position relative to the pelvis (hip centre), and
toe-off at each local minimum of the toe's forward position relative to the
pelvis (then refined forward to foot plant, see refine_heel_strike). The same rule works overground and on a treadmill because it only uses
foot position relative to the pelvis.
"""

from __future__ import annotations

from dataclasses import dataclass, asdict

import numpy as np

from . import landmarks as L
from .kinematics import hip_centre
from .sigproc import find_peaks


@dataclass
class GaitEvent:
    frame: int
    time_s: float
    side: str  # "L" or "R"
    kind: str  # "heel_strike" or "toe_off"

    def to_dict(self) -> dict:
        return asdict(self)


def _robust_range(x: np.ndarray) -> float:
    f = x[np.isfinite(x)]
    if f.size < 3:
        return 0.0
    return float(np.percentile(f, 95) - np.percentile(f, 5))


def relative_forward(lm: np.ndarray, point: int, direction: int) -> np.ndarray:
    """Forward (walking-direction) position of a landmark relative to the hip centre, cm."""
    return (lm[:, point, 0] - hip_centre(lm)[:, 0]) * float(direction)


def refine_heel_strike(lm: np.ndarray, peak: int, heel: int, other_heel: int, fps: float,
                       direction: int, refine_s: float = 0.15, frac: float = 0.1) -> int:
    """Move a coordinate-peak heel strike forward to foot plant.

    The heel-relative-to-pelvis maximum occurs while the swinging foot is still
    decelerating. Within ``refine_s`` after the peak, the first frame where the
    heel's forward speed relative to the opposite (stance) heel falls below
    ``frac`` of its swing-phase maximum is taken as foot plant. Using the other
    heel as the reference makes this work overground and on a treadmill.
    """
    n = lm.shape[0]
    rel = (lm[:, heel, 0] - lm[:, other_heel, 0]) * float(direction)
    v = np.gradient(rel) * fps if n >= 2 else np.zeros(n)
    lo = max(0, peak - int(round(0.4 * fps)))
    vmax = np.nanmax(v[lo:peak + 1]) if peak >= lo else np.nan
    if not np.isfinite(vmax) or vmax <= 0:
        return peak
    hi = min(n - 1, peak + int(round(refine_s * fps)))
    for f in range(peak, hi + 1):
        if np.isfinite(v[f]) and v[f] <= frac * vmax:
            return f
    return hi


def detect_events(lm: np.ndarray, fps: float, direction: int, min_stride_s: float = 0.5,
                  prominence_frac: float = 0.25, t0: float = 0.0,
                  refine_s: float = 0.15, valid: np.ndarray | None = None,
                  edge_guard_s: float = 0.1) -> list[GaitEvent]:
    """Detect heel strikes and toe-offs for both feet. ``lm`` is (N, 33, 2) in cm.

    ``valid`` (N,) marks frames where the whole leg is tracked inside the frame;
    events closer than ``edge_guard_s`` to an invalid frame are discarded, since
    a foot entering or leaving the picture creates false extrema.
    """
    n = lm.shape[0]
    if valid is None:
        valid = np.ones(n, dtype=bool)
    guard = max(0, int(round(edge_guard_s * fps)))
    bad = ~np.asarray(valid, dtype=bool)
    near_bad = bad.copy()
    for k in range(1, guard + 1):
        near_bad[k:] |= bad[:-k]
        near_bad[:-k] |= bad[k:]
    events: list[GaitEvent] = []
    min_dist = max(1, int(round(min_stride_s * fps)))
    for side in L.SIDES:
        idx = L.SIDE_INDEX[side]
        heel_rel = relative_forward(lm, idx["heel"], direction)
        toe_rel = relative_forward(lm, idx["toe"], direction)
        for sig, kind in ((heel_rel, "heel_strike"), (-toe_rel, "toe_off")):
            rng = _robust_range(sig)
            if rng <= 0:
                continue
            peaks = find_peaks(sig, min_distance=min_dist, min_prominence=prominence_frac * rng)
            if kind == "heel_strike":
                other = L.SIDE_INDEX["R" if side == "L" else "L"]
                peaks = [refine_heel_strike(lm, p, idx["heel"], other["heel"], fps, direction,
                                            refine_s) for p in peaks]
            for p in peaks:
                if near_bad[int(p)]:
                    continue
                events.append(GaitEvent(int(p), t0 + p / fps, side, kind))
    events.sort(key=lambda e: (e.frame, e.side, e.kind))
    return events
