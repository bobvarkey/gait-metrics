"""OpenCap-style kinematics report: filtered 3D world + 2D image angles, segment checks,
gait-cycle normalised curves, and optional OpenSim .trc/.mot export."""

from __future__ import annotations

import csv
import math
from dataclasses import dataclass, field

import numpy as np

from . import joint_kinematics as JK
from . import landmarks as L

KIN_DEFINITIONS = {
    "filter": "Each landmark coordinate (image pixels and MediaPipe world metres) is gap-filled with visibility weighting (dropped below min_visibility; blended with the value interpolated from well-seen neighbours between min_visibility and good_visibility; gaps up to 0.5 s interpolated) and low-pass filtered with a zero-lag (forward-backward) Butterworth filter at cutoff_hz (order per pass in settings).",
    "world_landmarks": "MediaPipe Pose world landmarks: 3D coordinates in metres, origin at the hip mid-point, estimated by the model from one camera. Depth (towards/away from the camera) is the least reliable axis.",
    "segment_check": "Per-frame lengths of thigh (hip-knee), shank (knee-ankle), foot (heel-toe), rearfoot (ankle-heel), forefoot (ankle-toe) and pelvis width; reported as median, CV and % of frames outside median +- max(tolerance x median, floor). 3D points whose segment deviates more than that are rejected and re-filled before the angles are computed.",
    "segment_constraint": "3D leg chains are rebuilt hip->knee->ankle->(heel, toe) with each segment at its clip-median length, keeping segment directions (rigid-length constraint). Angles depend only on directions; the constraint matters mostly for the exported markers.",
    "hip_flexion_deg": "Sagittal angle of the thigh (hip->knee) from the downward pelvis/trunk axis (mid-hip->mid-shoulder made perpendicular to the hip line in 3D; the trunk line in 2D). + = flexion (knee in front), - = extension.",
    "knee_flexion_deg": "Thigh angle minus shank (knee->ankle) angle in the sagittal plane. 0 = straight, + = flexion. Signed (unlike the 2D knee_flexion in metrics, which is 180 minus the unsigned hip-knee-ankle angle).",
    "ankle_dorsiflexion_deg": "Shank angle from the vertical axis plus the elevation of the heel->toe (foot index) line. 0 = shank perpendicular to the heel-toe line; + = dorsiflexion, - = plantarflexion. Frames where the heel->toe line points backwards (a tracking failure) are left empty. The heel-toe line is not the anatomical foot axis and no standing-trial offset is removed, so absolute values carry an unknown offset; ranges are more meaningful.",
    "sagittal_plane_3d": "Plane perpendicular to the left->right hip line; anterior = up x mediolateral, oriented so that the feet (heel->toe) point forward.",
    "trunk_tilt_forward_deg": "Angle of the mid-hip->mid-shoulder line from vertical in the walking direction; + = forward lean. 3D: vertical = the camera's up axis (assumes a level camera). 2D: image vertical.",
    "trunk_lean_lateral_deg": "3D only: angle of the trunk line from vertical towards the subject's right (+) or left (-).",
    "pelvis_obliquity_deg": "3D only: elevation of the left->right hip line above horizontal; + = right hip higher. Uses the hip-joint landmarks, not iliac markers.",
    "pelvis_rotation_deg": "3D only: rotation of the horizontal hip line about vertical relative to its clip-average direction; + = right hip forward.",
    "pelvic_tilt_sagittal": "Not computed from MediaPipe: it has no ASIS/PSIS landmarks. Only available with --opencap input that contains ASIS/PSIS markers.",
    "gait_cycle": "One side's heel strike to the same side's next heel strike, resampled to 101 points (0-100 %). Cycles longer than 1.75 x the median, or with more than 20 % of frames untracked, are skipped. Mean +- SD across cycles per side; stance % = that side's toe-off within the cycle.",
}


@dataclass
class KinResult:
    summary: dict
    per_frame: dict
    cycles: dict = field(default_factory=dict)
    world: np.ndarray | None = None


def _mask(x, ok):
    x = np.asarray(x, dtype=float).copy()
    x[~ok] = np.nan
    return x


def analyse(fps: float, events, direction: int, valid: np.ndarray, trunk_valid: np.ndarray,
            lm2d: np.ndarray | None = None, world: np.ndarray | None = None, vis: np.ndarray | None = None,
            swap_mask: np.ndarray | None = None, cutoff_hz: float = 6.0, order: int = 2,
            min_visibility: float = 0.3, good_visibility: float = 0.8, tolerance: float = 0.2,
            constrain: bool = True, vertical=(0.0, -1.0, 0.0), world_prefiltered: bool = False,
            abs_floor_m: float = 0.02) -> KinResult:
    n = valid.shape[0]
    summary: dict = {"source": [], "settings": {"cutoff_hz": cutoff_hz, "butterworth_order_per_pass": order,
                                                 "min_visibility": min_visibility,
                                                 "good_visibility": good_visibility,
                                                 "segment_tolerance_frac": tolerance,
                                                 "segment_tolerance_floor_cm": abs_floor_m * 100.0,
                                                 "segment_constraint": constrain},
                     "warnings": []}
    per_frame: dict = {"time_s": np.arange(n) / fps}
    cycles: dict = {}
    world_out = None

    if world is not None and np.isfinite(world).any():
        summary["source"].append("3d_world")
        w = np.asarray(world, dtype=float)
        v = np.ones(w.shape[:2]) if vis is None else np.asarray(vis, dtype=float)
        if swap_mask is not None:
            w = JK.apply_swaps(w, swap_mask)
            v = JK.apply_swaps(v[:, :, None], swap_mask)[:, :, 0]
        if world_prefiltered:
            sm, cut = w, cutoff_hz
        else:
            sm, cut, warn = JK.smooth_world(w, v, fps, cutoff_hz, order, min_visibility, good_visibility)
            if warn:
                summary["warnings"].append(warn)
            summary["settings"]["cutoff_hz_used"] = cut
        before = JK.segment_report(sm, tolerance, scale=100.0, abs_floor=abs_floor_m)
        rej, n_rej = JK.reject_segment_outliers(sm, tolerance, abs_floor_m)
        if n_rej and not world_prefiltered:
            raw = w.copy()
            raw[~np.isfinite(rej)] = np.nan
            sm, _, _ = JK.smooth_world(raw, v, fps, cut, order, min_visibility, good_visibility)
        elif n_rej:
            sm = rej
        con_info = None
        if constrain:
            sm, con_info = JK.constrain_segments(sm)
        after = JK.segment_report(sm, tolerance, scale=100.0, abs_floor=abs_floor_m)
        summary["segments_3d_cm"] = {"before_constraint": before, "after_constraint": after,
                                     "points_rejected": n_rej,
                                     "rms_adjustment_cm": ({k: (val * 100 if val is not None else None)
                                                            for k, val in con_info["rms_adjustment"].items()}
                                                           if con_info else None)}
        a3 = JK.angles_3d(sm, vertical)
        flipped = bool(a3.pop("_ant_flipped"))
        summary["anterior_axis_flipped_to_match_feet"] = flipped
        for k, arr in a3.items():
            ok = valid if not k.startswith(("trunk", "pelvis")) else (valid & trunk_valid if k.startswith("trunk") else valid)
            per_frame[f"{k}_3d_deg"] = _mask(arr, ok)
        summary["angles_3d_deg"] = {k: JK.series_stats(per_frame[f"{k}_3d_deg"]) for k in a3}
        cycles["3D world"] = JK.gait_cycles({k: per_frame[f"{k}_3d_deg"] for k in a3}, events, fps, valid)
        world_out = sm

    if lm2d is not None:
        summary["source"].append("2d_image")
        a2 = JK.angles_2d(lm2d, direction)
        for k, arr in a2.items():
            ok = valid & trunk_valid if (k.startswith("hip") or k.startswith("trunk")) else valid
            per_frame[f"{k}_2d_deg"] = _mask(arr, ok)
        summary["angles_2d_deg"] = {k: JK.series_stats(per_frame[f"{k}_2d_deg"]) for k in a2}
        summary["segments_2d_cm"] = JK.segment_report(np.where(valid[:, None, None], lm2d, np.nan), tolerance,
                                                     abs_floor=abs_floor_m * 100.0)
        cycles["2D image plane"] = JK.gait_cycles({k: per_frame[f"{k}_2d_deg"] for k in a2}, events, fps,
                                                  valid & trunk_valid)

    summary["gait_cycles"] = {label: {side: {"n_cycles": sd["n_cycles"], "stance_pct_mean": sd["stance_pct_mean"],
                                             "angles": sd["summary"], "cycles": sd["cycles"]}
                                      for side, sd in cs["sides"].items()}
                              for label, cs in cycles.items()}
    summary["curves"] = {label: {"percent": cs["percent"],
                                 **{side: {"mean": sd["mean"], "sd": sd["sd"]} for side, sd in cs["sides"].items()}}
                         for label, cs in cycles.items()}
    summary["definitions"] = KIN_DEFINITIONS
    return KinResult(summary=summary, per_frame=per_frame, cycles=cycles, world=world_out)


def write_angles_csv(path: str, per_frame: dict, frame_offset: int = 0) -> None:
    keys = [k for k in per_frame if k != "time_s"]
    n = per_frame["time_s"].shape[0]
    with open(path, "w", newline="", encoding="utf-8") as fh:
        w = csv.writer(fh)
        w.writerow(["frame", "source_frame", "time_s"] + keys)
        for i in range(n):
            row = [i, i + frame_offset, f"{per_frame['time_s'][i]:.4f}"]
            for k in keys:
                v = float(per_frame[k][i])
                row.append("" if not math.isfinite(v) else f"{v:.3f}")
            w.writerow(row)


def opensim_markers(world: np.ndarray, direction: int, lm2d: np.ndarray | None = None) -> dict[str, np.ndarray]:
    """Markers in OpenSim axes (X forward, Y up, Z to the subject's right), millimetres.

    MediaPipe world landmarks are hip-centred; when calibrated 2D landmarks are
    given, the hip-centre path in the image plane (forward and vertical) is added
    so the markers travel, and the clip is shifted so the lowest foot points sit near Y = 0.
    """
    from .opensim_io import TRC_MARKERS
    X = world[:, :, 0] * float(direction)
    Y = -world[:, :, 1]
    zsign = 1.0
    d = world[:, L.RIGHT_HIP, 2] - world[:, L.LEFT_HIP, 2]
    if np.isfinite(d).any() and np.nanmedian(d) < 0:
        zsign = -1.0
    Z = world[:, :, 2] * zsign
    if lm2d is not None:
        hc = 0.5 * (lm2d[:, L.LEFT_HIP] + lm2d[:, L.RIGHT_HIP]) / 100.0
        fx = hc[:, 0] * float(direction)
        fy = -hc[:, 1]
        fin = np.isfinite(fx)
        if fin.any():
            X = X + (fx - fx[fin][0])[:, None]
            Y = Y + (fy - np.nanmedian(fy))[:, None]
    feet = [L.LEFT_HEEL, L.RIGHT_HEEL, L.LEFT_FOOT_INDEX, L.RIGHT_FOOT_INDEX]
    fy_all = Y[:, feet]
    if np.isfinite(fy_all).any():
        Y = Y - np.nanpercentile(fy_all, 2)
    return {name: np.stack([X[:, j], Y[:, j], Z[:, j]], axis=1) * 1000.0 for j, name in TRC_MARKERS.items()}


def mot_columns(per_frame: dict) -> dict[str, np.ndarray]:
    """Angle columns with OpenSim-style names (3D if present, else 2D). Conventions are this tool's
    (see definitions), chosen to match the OpenCap/Rajagopal-style signs: + hip flexion, + knee flexion,
    + ankle dorsiflexion."""
    src = "3d" if "hip_flexion_L_3d_deg" in per_frame else "2d"
    cols = {}
    for side, s in (("R", "r"), ("L", "l")):
        cols[f"hip_flexion_{s}"] = per_frame[f"hip_flexion_{side}_{src}_deg"]
        cols[f"knee_angle_{s}"] = per_frame[f"knee_flexion_{side}_{src}_deg"]
        cols[f"ankle_angle_{s}"] = per_frame[f"ankle_dorsiflexion_{side}_{src}_deg"]
    for k, name in (("pelvis_obliquity", "pelvis_list"), ("pelvis_rotation", "pelvis_rotation"),
                    ("trunk_tilt_forward", "trunk_tilt_forward"), ("trunk_lean_lateral", "trunk_lean_lateral")):
        key = f"{k}_{src}_deg"
        if key in per_frame:
            cols[name] = per_frame[key]
    return cols
