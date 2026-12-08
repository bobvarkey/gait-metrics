"""Sagittal joint kinematics from 2D image landmarks and MediaPipe 3D world landmarks.

This is an OpenCap-*style* processing chain (filtered landmarks, segment-length
checks, joint angles per gait cycle, OpenSim-friendly export) built on a single
camera and MediaPipe. It is not OpenCap and not an OpenSim inverse-kinematics
solution: MediaPipe has no pelvis (ASIS/PSIS) markers, its depth estimate from
one camera is coarse, and no musculoskeletal model is fitted.

Angle conventions (degrees, all in the sagittal plane):
  hip flexion   thigh (hip->knee) against the downward pelvis/trunk axis; + = knee in front.
  knee flexion  thigh angle minus shank angle; 0 = straight, + = flexed.
  ankle         heel->toe line elevation minus the shank (knee->ankle) angle; + = dorsiflexion.
                0 = shank perpendicular to the heel-toe line; the neutral offset is not removed.
                Frames where the heel->toe line points backwards are treated as tracking failures (NaN).
  trunk tilt    mid-hip->mid-shoulder line against vertical; + = forward lean.
3D only:
  trunk lateral lean   + = towards the subject's right.
  pelvis obliquity     elevation of the left->right hip line; + = right hip higher.
  pelvis rotation      hip line about vertical, relative to its clip median; + = right hip forward.
"""

from __future__ import annotations

import numpy as np

from . import landmarks as L
from .filters import safe_cutoff, smooth_track

LEG_KEYS = ("hip", "knee", "ankle", "heel", "toe")
SWAP_PAIRS = [(L.SIDE_INDEX["L"][k], L.SIDE_INDEX["R"][k]) for k in LEG_KEYS]
SEGMENTS = {
    "thigh": ("hip", "knee"),
    "shank": ("knee", "ankle"),
    "foot": ("heel", "toe"),
    "rearfoot": ("ankle", "heel"),
    "forefoot": ("ankle", "toe"),
}
ANGLE_KEYS = ("hip_flexion", "knee_flexion", "ankle_dorsiflexion")


def apply_swaps(arr: np.ndarray, mask: np.ndarray) -> np.ndarray:
    """Swap left/right leg landmarks on frames where ``mask`` is True (copy)."""
    out = np.array(arr, dtype=float, copy=True)
    m = np.asarray(mask, dtype=bool)
    for a, b in SWAP_PAIRS:
        tmp = out[m, a].copy()
        out[m, a] = out[m, b]
        out[m, b] = tmp
    return out


def smooth_world(world: np.ndarray, vis: np.ndarray, fps: float, cutoff_hz: float = 6.0, order: int = 2,
                 min_visibility: float = 0.3, good_visibility: float = 0.8, max_gap_s: float = 0.5):
    """Visibility-weighted gap fill + zero-lag Butterworth low-pass of every world coordinate."""
    cutoff, warn = safe_cutoff(cutoff_hz, fps)
    max_gap = max(1, int(round(max_gap_s * fps)))
    out = np.full(world.shape, np.nan)
    for j in range(world.shape[1]):
        for a in range(world.shape[2]):
            out[:, j, a] = smooth_track(world[:, j, a], vis[:, j], fps, cutoff, order,
                                        min_visibility, good_visibility, max_gap)
    return out, cutoff, warn


# ------------------------------------------------------- segment lengths ---

def segment_lengths(pts: np.ndarray) -> dict[str, np.ndarray]:
    """Per-frame segment lengths for both sides; keys like 'thigh_L'. Units follow ``pts``."""
    res = {}
    for side in L.SIDES:
        idx = L.SIDE_INDEX[side]
        for name, (a, b) in SEGMENTS.items():
            res[f"{name}_{side}"] = np.linalg.norm(pts[:, idx[b]] - pts[:, idx[a]], axis=1)
    res["pelvis_width"] = np.linalg.norm(pts[:, L.RIGHT_HIP] - pts[:, L.LEFT_HIP], axis=1)
    return res


def segment_report(pts: np.ndarray, tolerance: float = 0.2, scale: float = 1.0, abs_floor: float = 0.0) -> dict:
    """Median, coefficient of variation and share of frames outside median +- tolerance per segment.

    The allowed deviation is max(tolerance x median, abs_floor) (input units), so
    short segments such as the rearfoot are not flagged for landmark jitter alone.
    ``scale`` converts the input units into the reported units (e.g. 100 for m -> cm).
    """
    out = {}
    lengths = segment_lengths(pts)
    for k, v in lengths.items():
        f = v[np.isfinite(v)]
        if f.size < 3:
            out[k] = None
            continue
        med = float(np.median(f))
        allowed = max(tolerance * med, abs_floor)
        out[k] = {"median": med * scale, "cv_pct": float(f.std(ddof=1) / f.mean() * 100) if f.mean() else None,
                  "frames_outside_tolerance_pct": float((np.abs(f - med) > allowed).mean() * 100),
                  "frames": int(f.size)}
    for name in SEGMENTS:
        l, r = out.get(f"{name}_L"), out.get(f"{name}_R")
        if l and r and r["median"]:
            out[f"{name}_left_right_ratio"] = l["median"] / r["median"]
    return out


def reject_segment_outliers(pts: np.ndarray, tolerance: float = 0.2, abs_floor: float = 0.0) -> tuple[np.ndarray, int]:
    """NaN the distal point of any segment whose length deviates from its clip median by more
    than max(tolerance x median, abs_floor). Returns (copy, number of points rejected)."""
    out = np.array(pts, dtype=float, copy=True)
    lengths = segment_lengths(out)
    n_rej = 0
    for side in L.SIDES:
        idx = L.SIDE_INDEX[side]
        for name, (a, b) in SEGMENTS.items():
            v = lengths[f"{name}_{side}"]
            f = v[np.isfinite(v)]
            if f.size < 3:
                continue
            med = np.median(f)
            with np.errstate(invalid="ignore"):
                bad = np.abs(v - med) > max(tolerance * med, abs_floor)
            n_rej += int(bad.sum())
            out[bad, idx[b]] = np.nan
    return out, n_rej


def constrain_segments(pts: np.ndarray) -> tuple[np.ndarray, dict]:
    """Rigid-length constraint: rebuild each leg chain hip->knee->ankle->(heel, toe) with every
    segment set to its clip-median length, keeping each segment's direction. Returns
    (constrained copy, {"rms_adjustment": per-landmark RMS shift in input units})."""
    out = np.array(pts, dtype=float, copy=True)
    shift = {}
    for side in L.SIDES:
        idx = L.SIDE_INDEX[side]
        chain = [("hip", "knee"), ("knee", "ankle"), ("ankle", "heel"), ("ankle", "toe")]
        for a, b in chain:
            vec = pts[:, idx[b]] - pts[:, idx[a]]
            ln = np.linalg.norm(vec, axis=1)
            f = ln[np.isfinite(ln)]
            if f.size < 3:
                continue
            med = np.median(f)
            with np.errstate(invalid="ignore", divide="ignore"):
                unit = vec / ln[:, None]
            out[:, idx[b]] = out[:, idx[a]] + unit * med
        for k in ("knee", "ankle", "heel", "toe"):
            d = np.linalg.norm(out[:, idx[k]] - pts[:, idx[k]], axis=1)
            d = d[np.isfinite(d)]
            shift[f"{k}_{side}"] = float(np.sqrt((d ** 2).mean())) if d.size else None
    return out, {"rms_adjustment": shift}


# ------------------------------------------------------------- 3D angles ---

def _unit(v: np.ndarray) -> np.ndarray:
    with np.errstate(invalid="ignore", divide="ignore"):
        return v / np.linalg.norm(v, axis=-1, keepdims=True)


def _dot(a, b):
    return np.sum(a * b, axis=-1)


def _mid(p, a, b):
    return 0.5 * (p[:, a] + p[:, b])


def world_frames(world: np.ndarray, vertical=(0.0, -1.0, 0.0)) -> dict:
    """Per-frame body axes from 3D landmarks.

    ml: left->right hip; up: mid-hip->mid-shoulder made perpendicular to ml;
    ant: up x ml, flipped once for the whole clip if it points against the feet.
    ``vertical`` is the global up direction in the input coordinates (MediaPipe
    world y points down, so up = -y; this assumes a level camera).
    """
    vert = np.asarray(vertical, dtype=float)
    vert = vert / np.linalg.norm(vert)
    ml = _unit(world[:, L.RIGHT_HIP] - world[:, L.LEFT_HIP])
    trunk = _mid(world, L.LEFT_SHOULDER, L.RIGHT_SHOULDER) - _mid(world, L.LEFT_HIP, L.RIGHT_HIP)
    up = _unit(trunk - _dot(trunk, ml)[:, None] * ml)
    ant = _unit(np.cross(up, ml))
    feet = []
    for s in L.SIDES:
        i = L.SIDE_INDEX[s]
        feet.append(_dot(ant, world[:, i["toe"]] - world[:, i["heel"]]))
    fd = np.concatenate(feet)
    fd = fd[np.isfinite(fd)]
    flipped = bool(fd.size and np.median(fd) < 0)
    if flipped:
        ant = -ant
    return {"ml": ml, "up": up, "ant": ant, "trunk": trunk, "vertical": vert, "ant_flipped": flipped}


def _sag_angle_from_down(v, ant, up):
    """Angle of v from the downward axis in the (ant, up) plane; + = towards anterior."""
    return np.degrees(np.arctan2(_dot(v, ant), -_dot(v, up)))


def _leg_angles(p, side, ant, up):
    i = L.SIDE_INDEX[side]
    thigh = p[:, i["knee"]] - p[:, i["hip"]]
    shank = p[:, i["ankle"]] - p[:, i["knee"]]
    foot = p[:, i["toe"]] - p[:, i["heel"]]
    th_t = _sag_angle_from_down(thigh, ant, up)
    th_s = _sag_angle_from_down(shank, ant, up)
    foot_elev = np.degrees(np.arctan2(_dot(foot, up), _dot(foot, ant)))
    # heel->toe pointing backwards is a tracking failure (foot landmarks swapped or depth flipped)
    with np.errstate(invalid="ignore"):
        foot_elev = np.where(_dot(foot, ant) < 0, np.nan, foot_elev)
    knee = th_t - th_s
    # shank vector points down; a knee ahead of the ankle gives th_s < 0, which is dorsiflexion
    ankle = foot_elev - th_s
    return th_t, knee, ankle


def angles_3d(world: np.ndarray, vertical=(0.0, -1.0, 0.0)) -> dict[str, np.ndarray]:
    fr = world_frames(world, vertical)
    ml, up, ant, trunk, vert = fr["ml"], fr["up"], fr["ant"], fr["trunk"], fr["vertical"]
    out: dict[str, np.ndarray] = {}
    for s in L.SIDES:
        hip, knee, ankle = _leg_angles(world, s, ant, up)
        out[f"hip_flexion_{s}"] = hip
        out[f"knee_flexion_{s}"] = knee
        out[f"ankle_dorsiflexion_{s}"] = ankle
    vb = np.broadcast_to(vert, ml.shape)
    ant_h = _unit(ant - _dot(ant, vb)[:, None] * vb)
    ml_h = _unit(ml - _dot(ml, vb)[:, None] * vb)
    out["trunk_tilt_forward"] = np.degrees(np.arctan2(_dot(trunk, ant_h), _dot(trunk, vb)))
    out["trunk_lean_lateral"] = np.degrees(np.arctan2(_dot(trunk, ml_h), _dot(trunk, vb)))
    out["pelvis_obliquity"] = np.degrees(np.arcsin(np.clip(_dot(ml, vb), -1, 1)))
    ok = np.isfinite(ml_h).all(axis=1)
    rot = np.full(ml.shape[0], np.nan)
    if ok.sum() >= 2:
        ref = ml_h[ok].mean(axis=0)
        ref /= np.linalg.norm(ref)
        aref = ant_h[ok].mean(axis=0)
        aref -= _dot(aref, ref) * ref
        aref /= np.linalg.norm(aref)
        rot = np.degrees(np.arctan2(_dot(ml_h, aref), _dot(ml_h, ref)))
    out["pelvis_rotation"] = rot
    out["_ant_flipped"] = np.array(fr["ant_flipped"])
    return out


def angles_2d(lm: np.ndarray, direction: int) -> dict[str, np.ndarray]:
    """Same sagittal conventions in the image plane (lm (N,33,2), y down)."""
    n = lm.shape[0]
    ant = np.tile([float(direction), 0.0], (n, 1))
    up = np.tile([0.0, -1.0], (n, 1))
    out: dict[str, np.ndarray] = {}
    trunk = _mid(lm, L.LEFT_SHOULDER, L.RIGHT_SHOULDER) - _mid(lm, L.LEFT_HIP, L.RIGHT_HIP)
    # pelvis/trunk axis for hip flexion: the trunk line (as in the existing 2D hip angle)
    tup = _unit(trunk)
    tant = np.stack([-tup[:, 1], tup[:, 0]], axis=1) * float(direction)
    # make tant point forward
    sgn = np.sign(_dot(tant, ant))
    sgn[sgn == 0] = 1
    tant = tant * sgn[:, None]
    for s in L.SIDES:
        i = L.SIDE_INDEX[s]
        thigh = lm[:, i["knee"]] - lm[:, i["hip"]]
        out[f"hip_flexion_{s}"] = _sag_angle_from_down(thigh, tant, tup)
        _, knee, ankle = _leg_angles(lm, s, ant, up)
        out[f"knee_flexion_{s}"] = knee
        out[f"ankle_dorsiflexion_{s}"] = ankle
    out["trunk_tilt_forward"] = np.degrees(np.arctan2(_dot(trunk, ant), _dot(trunk, up)))
    return out


# ------------------------------------------------------------ gait cycles ---

def gait_cycles(angles: dict[str, np.ndarray], events, fps: float, valid: np.ndarray | None = None,
                n_points: int = 101, max_nan_frac: float = 0.2, max_duration_ratio: float = 1.75) -> dict:
    """Cut each side's angle curves at that side's consecutive heel strikes and resample
    to 0-100 % of the cycle. Returns per side: cycles (with stance %), mean and SD curves."""
    n = next(iter(v for k, v in angles.items() if not k.startswith("_"))).shape[0]
    if valid is None:
        valid = np.ones(n, dtype=bool)
    pct = np.linspace(0.0, 100.0, n_points)
    out = {"percent": pct.tolist(), "sides": {}}
    for side in L.SIDES:
        hs = sorted(e.frame for e in events if e.kind == "heel_strike" and e.side == side)
        to = sorted(e.frame for e in events if e.kind == "toe_off" and e.side == side)
        opp = "R" if side == "L" else "L"
        opp_hs = sorted(e.frame for e in events if e.kind == "heel_strike" and e.side == opp)
        durs = np.diff(hs)
        med = float(np.median(durs)) if durs.size else 0.0
        cycles = []
        curves = {k: [] for k in ANGLE_KEYS}
        for f0, f1 in zip(hs[:-1], hs[1:]):
            if f1 <= f0 + 2 or (med and (f1 - f0) > max_duration_ratio * med):
                continue
            seg_valid = valid[f0:f1 + 1]
            if seg_valid.mean() < 1 - max_nan_frac:
                continue
            frames = np.arange(f0, f1 + 1)
            x = (frames - f0) / (f1 - f0) * 100.0
            res = {}
            ok_cycle = True
            for k in ANGLE_KEYS:
                if f"{k}_{side}" not in angles:
                    res[k] = None
                    continue
                y = np.asarray(angles[f"{k}_{side}"][f0:f1 + 1], dtype=float)
                y = np.where(seg_valid, y, np.nan)
                fin = np.isfinite(y)
                if fin.mean() < 1 - max_nan_frac or fin.sum() < 3:
                    res[k] = None
                    continue
                res[k] = np.interp(pct, x[fin], y[fin])
            if all(res[k] is None for k in ANGLE_KEYS):
                ok_cycle = False
            if not ok_cycle:
                continue
            toe = [t for t in to if f0 < t < f1]
            oh = [t for t in opp_hs if f0 < t < f1]
            cyc = {"start_frame": int(f0), "end_frame": int(f1), "start_s": f0 / fps, "duration_s": (f1 - f0) / fps,
                   "stance_pct": (toe[0] - f0) / (f1 - f0) * 100.0 if toe else None,
                   "opposite_heel_strike_pct": (oh[0] - f0) / (f1 - f0) * 100.0 if oh else None}
            for k in ANGLE_KEYS:
                if res[k] is not None:
                    curves[k].append(res[k])
                    cyc[f"{k}_max_deg"] = float(res[k].max())
                    cyc[f"{k}_min_deg"] = float(res[k].min())
                    cyc[f"{k}_range_deg"] = float(res[k].max() - res[k].min())
            cycles.append(cyc)
        side_out = {"cycles": cycles, "n_cycles": len(cycles), "mean": {}, "sd": {}, "summary": {}}
        for k in ANGLE_KEYS:
            arr = np.array(curves[k]) if curves[k] else np.zeros((0, n_points))
            if arr.shape[0]:
                side_out["mean"][k] = arr.mean(axis=0).tolist()
                side_out["sd"][k] = (arr.std(axis=0, ddof=1) if arr.shape[0] > 1 else np.zeros(n_points)).tolist()
                stats = {}
                for stat in ("max", "min", "range"):
                    v = np.array([c[f"{k}_{stat}_deg"] for c in cycles if f"{k}_{stat}_deg" in c])
                    stats[f"{stat}_deg_mean"] = float(v.mean())
                    stats[f"{stat}_deg_sd"] = float(v.std(ddof=1)) if v.size > 1 else None
                stats["n_cycles"] = int(arr.shape[0])
                side_out["summary"][k] = stats
        st = [c["stance_pct"] for c in cycles if c["stance_pct"] is not None]
        side_out["stance_pct_mean"] = float(np.mean(st)) if st else None
        out["sides"][side] = side_out
    return out


def series_stats(x: np.ndarray, valid: np.ndarray | None = None) -> dict | None:
    x = np.asarray(x, dtype=float)
    if valid is not None:
        x = np.where(valid, x, np.nan)
    f = x[np.isfinite(x)]
    if f.size < 3:
        return None
    return {"mean": float(f.mean()), "sd": float(f.std(ddof=1)), "min": float(f.min()), "max": float(f.max()),
            "range": float(f.max() - f.min()), "frames": int(f.size)}
