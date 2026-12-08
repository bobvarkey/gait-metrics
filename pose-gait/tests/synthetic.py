"""Synthetic side-view walker in centimetres (image axes: x right, y down).

Each foot alternates stance (60 % of the stride, foot planted) and swing
(40 %, cosine ramp forward by one stride length). The right foot runs half a
stride behind the left in both time and space, so every step is S / 2 long.
For a treadmill clip the whole scene is shifted back by the belt travel, which
keeps the hip still while the planted foot moves backwards at belt speed.
"""

from __future__ import annotations

import numpy as np

from gait_pose import landmarks as L

GROUND_Y = 200.0
HIP_HEIGHT = 92.0
THIGH = 46.0
SHANK = 46.0
ANKLE_HEIGHT = 8.0
HEEL_BACK = 6.0
TOE_FWD = 16.0
STANCE = 0.6


def _swing(phi):
    s = np.zeros_like(phi)
    m = phi >= STANCE
    s[m] = 0.5 * (1 - np.cos(np.pi * (phi[m] - STANCE) / (1 - STANCE)))
    return s


def _cycle_position(u):
    """Distance travelled by a foot (in strides) at cycle time u (strides)."""
    return np.floor(u) + _swing(u - np.floor(u))


def walker(duration_s=6.0, fps=30.0, stride_cm=130.0, stride_s=1.1, direction=1,
           treadmill=False, speed_scale=None, start_x=50.0):
    """Return (lm_cm (N,33,2), truth dict).

    ``speed_scale``: optional function of normalised time (0..1) scaling the
    stride frequency, to simulate slowing down. Stride length stays constant.
    """
    n = int(round(duration_s * fps))
    t = np.arange(n) / fps
    if speed_scale is None:
        u = t / stride_s
    else:
        rate = np.array([speed_scale(tt / duration_s) for tt in t]) / stride_s
        u = np.concatenate([[0.0], np.cumsum(0.5 * (rate[1:] + rate[:-1]) / fps)])
    S = stride_cm
    hip_x = start_x + S * u
    lm = np.full((n, L.NUM_LANDMARKS, 2), np.nan)
    feet = {}
    for side, off in (("L", 0.0), ("R", 0.5)):
        uu = u + off
        x = start_x + 0.3 * S + S * _cycle_position(uu) - S * off
        phi = uu - np.floor(uu)
        lift = np.where(phi >= STANCE, 10.0 * np.sin(np.pi * (phi - STANCE) / (1 - STANCE)), 0.0)
        feet[side] = (x, lift, uu)
    belt = (hip_x - start_x) if treadmill else 0.0
    hip_y = GROUND_Y - HIP_HEIGHT
    for side, (ax, lift, _) in feet.items():
        i = L.SIDE_INDEX[side]
        ay = GROUND_Y - ANKLE_HEIGHT - lift
        hx = hip_x
        # two-link IK for the knee, knee bent forward
        dx = (ax - hx)
        dy = (ay - hip_y)
        dist = np.minimum(np.hypot(dx, dy), THIGH + SHANK - 1e-6)
        a = np.arccos(np.clip((THIGH ** 2 + dist ** 2 - SHANK ** 2) / (2 * THIGH * dist), -1, 1))
        base = np.arctan2(dy, dx)
        ang = base - a  # knee forward of the hip-ankle line when walking right
        kx = hx + THIGH * np.cos(ang)
        ky = hip_y + THIGH * np.sin(ang)
        pts = {
            "hip": (hx, np.full(n, hip_y)),
            "knee": (kx, ky),
            "ankle": (ax, ay),
            "heel": (ax - HEEL_BACK, ay + ANKLE_HEIGHT),
            "toe": (ax + TOE_FWD, ay + ANKLE_HEIGHT),
            "shoulder": (hx, np.full(n, hip_y - 50.0)),
        }
        for k, (px, py) in pts.items():
            lm[:, i[k], 0] = px - belt
            lm[:, i[k], 1] = py
    lm[:, L.NOSE, 0] = hip_x + 8 - belt
    lm[:, L.NOSE, 1] = hip_y - 75
    if direction < 0:
        lm[:, :, 0] = 1000.0 - lm[:, :, 0]
    truth = {
        "fps": fps, "t": t, "u": u, "stride_cm": S, "step_cm": S / 2,
        "stride_s": stride_s, "speed_m_s": S / stride_s / 100.0,
        "cadence": 120.0 / stride_s,
        "hs_times": {s: t[np.flatnonzero(np.diff(np.floor(feet[s][2])) > 0) + 1] for s in feet},
    }
    return lm, truth


def to_pixels(lm_cm, cm_per_px, visibility=0.99):
    """Pack cm landmarks into the (N,33,4) raw-pixel layout the pipeline consumes."""
    n = lm_cm.shape[0]
    raw = np.full((n, L.NUM_LANDMARKS, 4), np.nan)
    raw[:, :, 0:2] = lm_cm / cm_per_px
    raw[:, :, 2] = 0.0
    raw[:, :, 3] = np.where(np.isfinite(lm_cm[:, :, 0]), visibility, np.nan)
    return raw
