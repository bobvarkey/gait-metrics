"""Landmark clean-up, walking direction and 2D joint angles (sagittal projection)."""

from __future__ import annotations

import numpy as np

from . import landmarks as L
from .sigproc import fill_gaps, savgol


_SWAP_PAIRS = [(L.SIDE_INDEX["L"][k], L.SIDE_INDEX["R"][k]) for k in ("hip", "knee", "ankle", "heel", "toe")]
_COST_PAIRS = [(L.SIDE_INDEX["L"][k], L.SIDE_INDEX["R"][k]) for k in ("knee", "ankle", "heel", "toe")]


def fix_leg_swaps(lm_px: np.ndarray, max_gap: int = 15, return_mask: bool = False):
    """Correct frame-to-frame left/right leg label flips.

    In side views the pose model sometimes swaps the left and right leg labels
    for a few frames. Each frame's leg points (hip, knee, ankle, heel, toe) are
    swapped when that matches a constant-velocity prediction from the previous
    corrected frames better than the original labels. Afterwards, if more than
    half of the frames were swapped, the whole track is inverted so the model's
    majority labelling is kept. Returns (corrected copy, frames swapped), plus
    the per-frame boolean mask of frames whose labels were exchanged when
    ``return_mask`` is True (to apply the same correction to world landmarks).
    """
    lm = np.array(lm_px, dtype=float, copy=True)
    n = lm.shape[0]
    li = [a for a, _ in _COST_PAIRS]
    ri = [b for _, b in _COST_PAIRS]
    swapped = np.zeros(n, dtype=bool)
    prev = prev2 = None
    gap = 0
    for i in range(n):
        cur = lm[i, :, :2]
        if not np.isfinite(cur[li + ri]).all():
            gap += 1
            if gap > max_gap:
                prev = prev2 = None
            continue
        if prev is None:
            pred = None
        elif prev2 is None or gap > 0:
            pred = prev
        else:
            pred = prev + (prev - prev2)
        gap = 0
        if pred is not None:
            keep = np.linalg.norm(cur[li] - pred[li], axis=1).sum() + np.linalg.norm(cur[ri] - pred[ri], axis=1).sum()
            swap = np.linalg.norm(cur[ri] - pred[li], axis=1).sum() + np.linalg.norm(cur[li] - pred[ri], axis=1).sum()
            if swap < keep:
                swapped[i] = True
                for a, b in _SWAP_PAIRS:
                    lm[i, [a, b]] = lm[i, [b, a]]
        prev2 = prev
        prev = lm[i, :, :2].copy()
    valid = np.isfinite(lm[:, li[1], 0])
    applied = swapped.copy()
    if valid.any() and swapped[valid].mean() > 0.5:
        for a, b in _SWAP_PAIRS:
            lm[:, [a, b]] = lm[:, [b, a]]
        applied = ~swapped
        swapped = ~swapped & valid
    if return_mask:
        return lm, int(swapped.sum()), applied
    return lm, int(swapped.sum())


def clean_landmarks(lm_px: np.ndarray, fps: float, cm_per_px: float, min_visibility: float = 0.3,
                    max_gap_s: float = 0.5, smooth_s: float = 0.15, method: str = "savgol",
                    cutoff_hz: float = 6.0, order: int = 2, good_visibility: float = 0.8) -> np.ndarray:
    """Convert raw per-frame landmarks to smoothed centimetre coordinates.

    ``lm_px`` has shape (N, 33, 4): x_px, y_px, z, visibility (NaN when no pose).
    ``method="savgol"``: points below ``min_visibility`` are dropped, gaps up to
    ``max_gap_s`` are linearly interpolated, and each coordinate is
    Savitzky-Golay smoothed (order 2, window ``smooth_s``).
    ``method="butterworth"``: visibility-weighted gap filling (see
    filters.visibility_weighted_fill) followed by a zero-lag (forward-backward)
    Butterworth low-pass at ``cutoff_hz`` (``order`` per pass).
    Returns (N, 33, 2) in cm, image axes (x to the right, y downwards).
    """
    lm_px = np.asarray(lm_px, dtype=float)
    n = lm_px.shape[0]
    out = np.full((n, lm_px.shape[1], 2), np.nan)
    max_gap = max(1, int(round(max_gap_s * fps)))
    if method == "butterworth":
        from .filters import safe_cutoff, smooth_track
        cutoff, _ = safe_cutoff(cutoff_hz, fps)
        for j in range(lm_px.shape[1]):
            for a in range(2):
                out[:, j, a] = smooth_track(lm_px[:, j, a], lm_px[:, j, 3], fps, cutoff, order, min_visibility,
                                            good_visibility, max_gap) * cm_per_px
        return out
    if method != "savgol":
        raise ValueError("method must be 'savgol' or 'butterworth'")
    win = max(3, int(round(smooth_s * fps)) | 1)
    vis = lm_px[:, :, 3]
    for j in range(lm_px.shape[1]):
        ok = np.isfinite(vis[:, j]) & (vis[:, j] >= min_visibility)
        for a in range(2):
            v = np.where(ok, lm_px[:, j, a], np.nan)
            v = fill_gaps(v, max_gap)
            finite = np.isfinite(v)
            if finite.sum() >= 3:
                sm = v.copy()
                # smooth each contiguous finite run separately
                idx = np.flatnonzero(finite)
                breaks = np.flatnonzero(np.diff(idx) > 1)
                starts = np.concatenate([[idx[0]], idx[breaks + 1]])
                ends = np.concatenate([idx[breaks], [idx[-1]]])
                for s, e in zip(starts, ends):
                    sm[s:e + 1] = savgol(v[s:e + 1], win, 2)
                v = sm
            out[:, j, a] = v * cm_per_px
    return out


def mid(lm: np.ndarray, a: int, b: int) -> np.ndarray:
    return 0.5 * (lm[:, a, :] + lm[:, b, :])


def hip_centre(lm: np.ndarray) -> np.ndarray:
    return mid(lm, L.LEFT_HIP, L.RIGHT_HIP)


def infer_direction(lm: np.ndarray) -> int:
    """+1 if the subject walks/faces towards image +x (right), -1 towards left.

    Uses net hip-centre travel when it is clearly larger than the foot length
    (overground); otherwise the median toe-minus-heel offset (treadmill or
    walking on the spot).
    """
    hc = hip_centre(lm)[:, 0]
    finite = np.flatnonzero(np.isfinite(hc))
    toe_heel = []
    for s in L.SIDES:
        idx = L.SIDE_INDEX[s]
        toe_heel.append(lm[:, idx["toe"], 0] - lm[:, idx["heel"], 0])
    th = np.concatenate(toe_heel)
    th = th[np.isfinite(th)]
    foot = float(np.median(np.abs(th))) if th.size else 0.0
    if finite.size >= 2:
        disp = hc[finite[-1]] - hc[finite[0]]
        if abs(disp) > max(3.0 * foot, 1e-9):
            return 1 if disp > 0 else -1
    if th.size:
        return 1 if np.median(th) >= 0 else -1
    return 1


def _interior_angle(a: np.ndarray, b: np.ndarray, c: np.ndarray) -> np.ndarray:
    """Angle ABC in degrees for arrays of 2D points (N, 2)."""
    v1 = a - b
    v2 = c - b
    dot = np.sum(v1 * v2, axis=1)
    cross = v1[:, 0] * v2[:, 1] - v1[:, 1] * v2[:, 0]
    return np.degrees(np.abs(np.arctan2(cross, dot)))


def knee_flexion(lm: np.ndarray, side: str) -> np.ndarray:
    """Knee flexion in degrees: 180 minus the hip-knee-ankle angle (0 = straight)."""
    i = L.SIDE_INDEX[side]
    return 180.0 - _interior_angle(lm[:, i["hip"]], lm[:, i["knee"]], lm[:, i["ankle"]])


def hip_flexion(lm: np.ndarray, side: str, direction: int) -> np.ndarray:
    """Signed hip flexion in degrees: thigh (hip->knee) relative to the trunk line
    (mid-shoulder -> mid-hip). Positive = knee in front of the trunk line in the
    walking direction (flexion), negative = behind it (extension)."""
    i = L.SIDE_INDEX[side]
    trunk = hip_centre(lm) - mid(lm, L.LEFT_SHOULDER, L.RIGHT_SHOULDER)
    thigh = lm[:, i["knee"]] - lm[:, i["hip"]]
    dot = np.sum(trunk * thigh, axis=1)
    cross = trunk[:, 0] * thigh[:, 1] - trunk[:, 1] * thigh[:, 0]
    return -np.degrees(np.arctan2(cross, dot)) * float(direction)


def tracked_in_frame(lm_px: np.ndarray, width: int, height: int, margin_frac: float = 0.01,
                     min_visibility: float = 0.3) -> np.ndarray:
    """(N,) True where every leg landmark is detected, visible and inside the frame."""
    pts = lm_px[:, list(L.LEG_LANDMARKS), :]
    mx = margin_frac * width
    my = margin_frac * height
    x, y, vis = pts[:, :, 0], pts[:, :, 1], pts[:, :, 3]
    with np.errstate(invalid="ignore"):
        ok = (np.isfinite(x) & (x >= mx) & (x <= width - 1 - mx) & (y >= my) & (y <= height - 1 - my)
              & (vis >= min_visibility))
    return ok.all(axis=1)


def trunk_in_frame(lm_px: np.ndarray, width: int, height: int, min_visibility: float = 0.3) -> np.ndarray:
    """(N,) True where both shoulders are detected, visible and inside the frame (needed for hip angles)."""
    pts = lm_px[:, [L.LEFT_SHOULDER, L.RIGHT_SHOULDER], :]
    x, y, vis = pts[:, :, 0], pts[:, :, 1], pts[:, :, 3]
    with np.errstate(invalid="ignore"):
        ok = np.isfinite(x) & (x >= 0) & (x < width) & (y >= 0) & (y < height) & (vis >= min_visibility)
    return ok.all(axis=1)
