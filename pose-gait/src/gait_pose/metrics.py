"""Gait metrics from cleaned centimetre landmarks and detected events.

All definitions are stated in DEFINITIONS and written into the metrics JSON.
No normal ranges or cutoffs are applied; the pipeline reports numbers only.
"""

from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np

from . import landmarks as L
from .events import GaitEvent
from .kinematics import hip_centre, hip_flexion, knee_flexion
from .sigproc import derivative, moving_average

DEFINITIONS = {
    "live_speed_m_s": "Overground: forward (walking-direction) velocity of the hip centre (mid-point of both hip landmarks), central difference, moving-average smoothed over speed_window_s. Treadmill: hip-centre forward velocity minus the forward velocity of the slower (stance) ankle, smoothed the same way.",
    "gait_speed_m_s": "Overground: forward hip-centre displacement from the first to the last heel strike divided by the elapsed time. Treadmill: mean live speed over the same window.",
    "speed_drop": "The analysed walk (first to last heel strike) is split into three equal time segments; speed drop = mean live speed in the first segment minus mean live speed in the last segment (m/s), and as a percentage of the first-segment speed. Positive = slower at the end.",
    "leg_travel_cm": "Per step: forward distance moved by the stepping foot's ankle from its toe-off to the heel strike that ends the step (ground frame overground; relative to the hip centre on a treadmill). Falls back to the foot's previous heel strike when no toe-off was detected.",
    "step_length_cm": "Forward distance between the leading heel and the trailing heel at the leading foot's heel strike.",
    "step_time_s": "Time from one heel strike to the next heel strike of the opposite foot.",
    "stride_length_cm": "Overground: forward displacement of the same heel between two consecutive heel strikes of that foot. Treadmill: sum of the two step lengths inside that stride.",
    "stride_time_s": "Time between consecutive heel strikes of the same foot.",
    "cadence_steps_min": "Number of steps between the first and last heel strike divided by the elapsed time, times 60.",
    "symmetry_index_pct": "|L - R| / ((L + R) / 2) x 100 using the mean left-step and right-step values (a step is labelled by its leading foot). 0 = identical; no cutoff applied.",
    "cv_pct": "Coefficient of variation: standard deviation / mean x 100 across steps.",
    "knee_flexion_deg": "180 minus the 2D hip-knee-ankle angle in the image plane (0 = straight leg). Min, max and range over the analysed walk.",
    "hip_flexion_deg": "2D angle of the thigh (hip->knee) against the trunk line (mid-shoulder->mid-hip) in the image plane; positive = knee in front of the trunk line (flexion), negative = behind (extension). Min, max and range over the analysed walk.",
    "heel_strike": "Local maximum of the heel's forward position relative to the hip centre (coordinate-based event detection), moved forward (max 0.15 s) to the first frame where the heel's forward speed relative to the opposite heel falls below 10 % of its swing maximum (foot plant).",
    "toe_off": "Local minimum of the toe (foot index) forward position relative to the hip centre.",
}


def _f(x) -> float | None:
    """JSON-safe float (None for NaN/inf)."""
    try:
        v = float(x)
    except (TypeError, ValueError):
        return None
    return v if np.isfinite(v) else None


def _mean(values) -> float | None:
    a = np.asarray([v for v in values if v is not None and np.isfinite(v)], dtype=float)
    return _f(a.mean()) if a.size else None


def _cv(values) -> float | None:
    a = np.asarray([v for v in values if v is not None and np.isfinite(v)], dtype=float)
    if a.size < 3 or a.mean() == 0:
        return None
    return _f(a.std(ddof=1) / abs(a.mean()) * 100.0)


def symmetry(left: float | None, right: float | None) -> dict:
    if left is None or right is None:
        return {"left": left, "right": right, "symmetry_index_pct": None, "ratio_left_right": None}
    m = 0.5 * (left + right)
    si = abs(left - right) / m * 100.0 if m != 0 else None
    ratio = left / right if right != 0 else None
    return {"left": _f(left), "right": _f(right), "symmetry_index_pct": _f(si),
            "ratio_left_right": _f(ratio)}


def live_speed(lm: np.ndarray, fps: float, direction: int, mode: str = "overground",
               window_s: float = 0.5) -> np.ndarray:
    """Per-frame walking speed in m/s (see DEFINITIONS['live_speed_m_s'])."""
    hip_x = hip_centre(lm)[:, 0]
    v_hip = derivative(hip_x, fps) * direction  # cm/s
    if mode == "treadmill":
        va = [derivative(lm[:, L.SIDE_INDEX[s]["ankle"], 0], fps) * direction for s in L.SIDES]
        stance = np.fmin(va[0], va[1])
        v = v_hip - stance
    else:
        v = v_hip
    win = max(1, int(round(window_s * fps)))
    return moving_average(v, win) / 100.0


@dataclass
class GaitResult:
    summary: dict
    steps: list = field(default_factory=list)
    strides: list = field(default_factory=list)
    per_frame: dict = field(default_factory=dict)


def compute_metrics(lm: np.ndarray, fps: float, events: list[GaitEvent], direction: int,
                    mode: str = "overground", speed_window_s: float = 0.5,
                    t0: float = 0.0, segments: int = 3, valid: np.ndarray | None = None,
                    trunk_valid: np.ndarray | None = None) -> GaitResult:
    """Compute all gait metrics. ``lm`` is (N, 33, 2) cleaned landmarks in cm."""
    if mode not in ("overground", "treadmill"):
        raise ValueError("mode must be 'overground' or 'treadmill'")
    n = lm.shape[0]
    times = t0 + np.arange(n) / fps
    d = float(direction)
    hip = hip_centre(lm)
    speed = live_speed(lm, fps, direction, mode, speed_window_s)
    if valid is not None:
        speed = np.where(np.asarray(valid, dtype=bool), speed, np.nan)

    hs = [e for e in events if e.kind == "heel_strike"]
    to = [e for e in events if e.kind == "toe_off"]

    def fwd(point: int, frame: int) -> float:
        return float(lm[frame, point, 0]) * d

    # --- steps -----------------------------------------------------------
    steps = []
    for prev, cur in zip(hs[:-1], hs[1:]):
        if prev.side == cur.side:
            continue
        lead = L.SIDE_INDEX[cur.side]
        trail = L.SIDE_INDEX[prev.side]
        f = cur.frame
        step_len = fwd(lead["heel"], f) - fwd(trail["heel"], f)
        # leg travel: lead ankle from its toe-off (after its previous heel strike) to this heel strike
        prev_same = [e for e in hs if e.side == cur.side and e.frame < cur.frame]
        lower = prev_same[-1].frame if prev_same else -1
        tos = [e for e in to if e.side == cur.side and lower < e.frame < cur.frame]
        start_frame, start_kind = None, None
        if tos:
            start_frame, start_kind = tos[-1].frame, "toe_off"
        elif prev_same:
            start_frame, start_kind = prev_same[-1].frame, "heel_strike"
        travel = None
        if start_frame is not None:
            a_end = fwd(lead["ankle"], f)
            a_start = fwd(lead["ankle"], start_frame)
            if mode == "treadmill":
                a_end -= float(hip[f, 0]) * d
                a_start -= float(hip[start_frame, 0]) * d
            travel = a_end - a_start
        steps.append({
            "index": len(steps) + 1,
            "side": cur.side,
            "start_frame": prev.frame, "end_frame": cur.frame,
            "start_time_s": _f(prev.time_s), "end_time_s": _f(cur.time_s),
            "step_time_s": _f(cur.time_s - prev.time_s),
            "step_length_cm": _f(step_len),
            "leg_travel_cm": _f(travel),
            "leg_travel_from": start_kind,
        })

    # --- strides ---------------------------------------------------------
    strides = []
    for side in L.SIDES:
        same = [e for e in hs if e.side == side]
        heel = L.SIDE_INDEX[side]["heel"]
        for a, b in zip(same[:-1], same[1:]):
            if mode == "treadmill":
                inside = [s["step_length_cm"] for s in steps
                          if a.frame < s["end_frame"] <= b.frame and s["step_length_cm"] is not None]
                length = float(sum(inside)) if len(inside) == 2 else None
            else:
                length = fwd(heel, b.frame) - fwd(heel, a.frame)
            strides.append({
                "side": side, "start_frame": a.frame, "end_frame": b.frame,
                "start_time_s": _f(a.time_s), "end_time_s": _f(b.time_s),
                "stride_time_s": _f(b.time_s - a.time_s), "stride_length_cm": _f(length),
            })
    strides.sort(key=lambda s: s["start_frame"])

    # --- analysis window -------------------------------------------------
    summary: dict = {"mode": mode, "direction": "right" if direction > 0 else "left",
                     "heel_strikes": len(hs), "toe_offs": len(to), "steps": len(steps),
                     "strides": len(strides)}
    if len(hs) >= 2:
        f0, f1 = hs[0].frame, hs[-1].frame
        t_a, t_b = hs[0].time_s, hs[-1].time_s
        dur = t_b - t_a
        summary["analysed_start_s"] = _f(t_a)
        summary["analysed_end_s"] = _f(t_b)
        summary["analysed_duration_s"] = _f(dur)
        n_steps = len(hs) - 1
        summary["cadence_steps_min"] = _f(n_steps / dur * 60.0) if dur > 0 else None
        win = speed[f0:f1 + 1]
        if mode == "overground":
            dist_cm = (float(hip[f1, 0]) - float(hip[f0, 0])) * d
            summary["distance_m"] = _f(dist_cm / 100.0)
            summary["gait_speed_m_s"] = _f(dist_cm / 100.0 / dur) if dur > 0 else None
        else:
            summary["gait_speed_m_s"] = _f(np.nanmean(win)) if np.isfinite(win).any() else None
            summary["distance_m"] = _f(summary["gait_speed_m_s"] * dur) if summary["gait_speed_m_s"] is not None else None
        finite = win[np.isfinite(win)]
        summary["live_speed_mean_m_s"] = _f(finite.mean()) if finite.size else None
        summary["live_speed_max_m_s"] = _f(finite.max()) if finite.size else None
        summary["live_speed_min_m_s"] = _f(finite.min()) if finite.size else None
        # speed drop across segments
        edges = np.linspace(t_a, t_b, segments + 1)
        seg_means = []
        for k in range(segments):
            m = (times >= edges[k]) & (times <= edges[k + 1]) & np.isfinite(speed)
            seg_means.append(_f(speed[m].mean()) if m.any() else None)
        first, last = seg_means[0], seg_means[-1]
        drop = (first - last) if first is not None and last is not None else None
        summary["speed_drop"] = {
            "segments": segments,
            "segment_mean_speed_m_s": seg_means,
            "first_segment_m_s": first, "last_segment_m_s": last,
            "drop_m_s": _f(drop),
            "drop_pct": _f(drop / first * 100.0) if drop is not None and first else None,
        }
    else:
        f0, f1 = 0, n - 1

    sl = [s["step_length_cm"] for s in steps]
    st = [s["step_time_s"] for s in steps]
    lt = [s["leg_travel_cm"] for s in steps]
    summary["step_length_cm_mean"] = _mean(sl)
    summary["step_time_s_mean"] = _mean(st)
    summary["leg_travel_cm_mean"] = _mean(lt)
    summary["stride_length_cm_mean"] = _mean([s["stride_length_cm"] for s in strides])
    summary["stride_time_s_mean"] = _mean([s["stride_time_s"] for s in strides])
    summary["step_length_cv_pct"] = _cv(sl)
    summary["step_time_cv_pct"] = _cv(st)
    if summary.get("cadence_steps_min") and summary.get("step_length_cm_mean"):
        summary["speed_from_step_length_x_cadence_m_s"] = _f(
            summary["step_length_cm_mean"] / 100.0 * summary["cadence_steps_min"] / 60.0)

    def side_mean(key, side):
        return _mean([s[key] for s in steps if s["side"] == side])

    summary["symmetry"] = {
        key: symmetry(side_mean(key, "L"), side_mean(key, "R"))
        for key in ("step_length_cm", "step_time_s", "leg_travel_cm")
    }
    summary["symmetry"]["stride_time_s"] = symmetry(
        _mean([s["stride_time_s"] for s in strides if s["side"] == "L"]),
        _mean([s["stride_time_s"] for s in strides if s["side"] == "R"]))

    # --- joint angles ----------------------------------------------------
    angles = {}
    per_frame_angles = {}
    for side in L.SIDES:
        kf = knee_flexion(lm, side)
        hf = hip_flexion(lm, side, direction)
        if trunk_valid is not None:
            hf = np.where(np.asarray(trunk_valid, dtype=bool), hf, np.nan)
        if valid is not None:
            kf = np.where(np.asarray(valid, dtype=bool), kf, np.nan)
            hf = np.where(np.asarray(valid, dtype=bool), hf, np.nan)
        per_frame_angles[f"knee_flexion_{side}_deg"] = kf
        per_frame_angles[f"hip_flexion_{side}_deg"] = hf
        for name, arr in ((f"knee_flexion_{side}", kf), (f"hip_flexion_{side}", hf)):
            w = arr[f0:f1 + 1]
            w = w[np.isfinite(w)]
            angles[name + "_deg"] = ({"min": _f(w.min()), "max": _f(w.max()), "range": _f(w.max() - w.min())}
                                     if w.size else {"min": None, "max": None, "range": None})
    summary["joint_angles"] = angles
    summary["symmetry"]["knee_flexion_range_deg"] = symmetry(
        angles["knee_flexion_L_deg"]["range"], angles["knee_flexion_R_deg"]["range"])
    summary["symmetry"]["hip_flexion_range_deg"] = symmetry(
        angles["hip_flexion_L_deg"]["range"], angles["hip_flexion_R_deg"]["range"])

    # --- per-frame live values ------------------------------------------
    last_travel = np.full(n, np.nan)
    last_step_len = np.full(n, np.nan)
    step_count = np.zeros(n, dtype=int)
    for s in steps:
        f = s["end_frame"]
        if s["leg_travel_cm"] is not None:
            last_travel[f:] = s["leg_travel_cm"]
        if s["step_length_cm"] is not None:
            last_step_len[f:] = s["step_length_cm"]
        step_count[f:] += 1
    la = lm[:, L.LEFT_ANKLE, 0]
    ra = lm[:, L.RIGHT_ANKLE, 0]
    per_frame = {
        "time_s": times,
        "hip_x_cm": hip[:, 0], "hip_y_cm": hip[:, 1],
        "speed_m_s": speed,
        "ankle_separation_cm": np.abs(la - ra),
        "last_leg_travel_cm": last_travel,
        "last_step_length_cm": last_step_len,
        "step_count": step_count,
        **per_frame_angles,
    }
    if mode == "overground":
        start = hip[f0, 0] if np.isfinite(hip[f0, 0]) else np.nan
        per_frame["distance_from_first_hs_cm"] = (hip[:, 0] - start) * d
    return GaitResult(summary=summary, steps=steps, strides=strides, per_frame=per_frame)
