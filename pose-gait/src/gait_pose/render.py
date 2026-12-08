"""Draw the annotated frame: outline mask, skeleton, calibration bar and live HUD."""

from __future__ import annotations

import math

import cv2
import numpy as np

from . import landmarks as L

MASK_COLOUR = (90, 200, 60)      # BGR green tint
OUTLINE_COLOUR = (120, 255, 120)
LEFT_COLOUR = (40, 160, 255)     # orange
RIGHT_COLOUR = (255, 200, 40)    # cyan-ish
MID_COLOUR = (235, 235, 235)
REF_COLOUR = (0, 220, 255)


def _fmt(v, nd=2, unit=""):
    if v is None or (isinstance(v, float) and not math.isfinite(v)):
        return "--"
    return f"{v:.{nd}f}{unit}"


def _timer(t: float) -> str:
    m = int(t // 60)
    s = t - 60 * m
    return f"{m:02d}:{s:05.2f}"


def overlay_mask(frame: np.ndarray, mask: np.ndarray | None, alpha: float = 0.35) -> None:
    if mask is None:
        return
    h, w = frame.shape[:2]
    if mask.shape != (h, w):
        mask = cv2.resize(mask.astype(np.uint8), (w, h), interpolation=cv2.INTER_NEAREST).astype(bool)
    if not mask.any():
        return
    tint = np.empty_like(frame)
    tint[:] = MASK_COLOUR
    frame[mask] = (frame[mask] * (1 - alpha) + tint[mask] * alpha).astype(np.uint8)
    contours, _ = cv2.findContours(mask.astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    cv2.drawContours(frame, contours, -1, OUTLINE_COLOUR, max(1, frame.shape[0] // 400), cv2.LINE_AA)


def draw_skeleton(frame: np.ndarray, pts: np.ndarray, min_vis: float = 0.3) -> None:
    """pts: (33, 4) raw landmarks in px (x, y, z, visibility)."""
    if pts is None or not np.isfinite(pts[:, 0]).any():
        return
    th = max(2, frame.shape[0] // 240)
    r = max(3, frame.shape[0] // 160)

    def ok(j):
        return np.isfinite(pts[j, 0]) and (not np.isfinite(pts[j, 3]) or pts[j, 3] >= min_vis)

    for a, b in L.POSE_CONNECTIONS:
        if ok(a) and ok(b):
            col = LEFT_COLOUR if (a in L.LEFT_POINTS and b in L.LEFT_POINTS) else \
                RIGHT_COLOUR if (a in L.RIGHT_POINTS and b in L.RIGHT_POINTS) else MID_COLOUR
            cv2.line(frame, (int(pts[a, 0]), int(pts[a, 1])), (int(pts[b, 0]), int(pts[b, 1])), col, th,
                     cv2.LINE_AA)
    for j in range(L.NUM_LANDMARKS):
        if ok(j) and (j == L.NOSE or j >= 11):
            col = LEFT_COLOUR if j in L.LEFT_POINTS else RIGHT_COLOUR if j in L.RIGHT_POINTS else MID_COLOUR
            cv2.circle(frame, (int(pts[j, 0]), int(pts[j, 1])), r, col, -1, cv2.LINE_AA)
    # hip centre marker
    if ok(L.LEFT_HIP) and ok(L.RIGHT_HIP):
        hx = int(0.5 * (pts[L.LEFT_HIP, 0] + pts[L.RIGHT_HIP, 0]))
        hy = int(0.5 * (pts[L.LEFT_HIP, 1] + pts[L.RIGHT_HIP, 1]))
        cv2.drawMarker(frame, (hx, hy), (255, 255, 255), cv2.MARKER_CROSS, r * 4, th, cv2.LINE_AA)


def draw_reference(frame: np.ndarray, cal_details: dict) -> None:
    p1, p2 = cal_details.get("p1_px"), cal_details.get("p2_px")
    if not p1 or not p2:
        return
    th = max(2, frame.shape[0] // 300)
    a = (int(p1[0]), int(p1[1]))
    b = (int(p2[0]), int(p2[1]))
    cv2.line(frame, a, b, REF_COLOUR, th, cv2.LINE_AA)
    for p in (a, b):
        cv2.circle(frame, p, th * 2, REF_COLOUR, -1, cv2.LINE_AA)
    fs = frame.shape[0] / 900
    cv2.putText(frame, f"{cal_details.get('length_cm', 0):g} cm", (min(a[0], b[0]), min(a[1], b[1]) - 8),
                cv2.FONT_HERSHEY_SIMPLEX, fs, REF_COLOUR, max(1, th // 2), cv2.LINE_AA)


def draw_hud(frame: np.ndarray, lines: list[tuple[str, str]], flash: str | None = None) -> None:
    h, w = frame.shape[:2]
    fs = max(0.45, min(w, h) / 700)
    th = max(1, int(round(fs * 2)))
    pad = int(10 * fs)
    line_h = int(32 * fs)
    sizes = [cv2.getTextSize(f"{k}  {v}", cv2.FONT_HERSHEY_SIMPLEX, fs, th)[0][0] for k, v in lines]
    box_w = max(sizes) + 2 * pad
    box_h = line_h * len(lines) + 2 * pad
    x0, y0 = pad, pad
    sub = frame[y0:y0 + box_h, x0:x0 + box_w]
    sub[:] = (sub * 0.35).astype(np.uint8)
    for i, (k, v) in enumerate(lines):
        y = y0 + pad + line_h * (i + 1) - int(8 * fs)
        cv2.putText(frame, k, (x0 + pad, y), cv2.FONT_HERSHEY_SIMPLEX, fs, (190, 190, 190), th, cv2.LINE_AA)
        kw = cv2.getTextSize(k + "  ", cv2.FONT_HERSHEY_SIMPLEX, fs, th)[0][0]
        cv2.putText(frame, v, (x0 + pad + kw, y), cv2.FONT_HERSHEY_SIMPLEX, fs, (255, 255, 255), th,
                    cv2.LINE_AA)
    if flash:
        tw = cv2.getTextSize(flash, cv2.FONT_HERSHEY_SIMPLEX, fs, th)[0][0]
        cv2.putText(frame, flash, (w - tw - pad * 2, pad + line_h), cv2.FONT_HERSHEY_SIMPLEX, fs,
                    (60, 230, 255), th + 1, cv2.LINE_AA)


def hud_lines(i: int, pf: dict, t_clip: float) -> list[tuple[str, str]]:
    def g(key, nd=2, unit=""):
        arr = pf.get(key)
        return _fmt(float(arr[i]) if arr is not None else None, nd, unit)

    lines = [
        ("Time", _timer(t_clip)),
        ("Speed", g("speed_m_s", 2, " m/s")),
        ("Leg travel", g("last_leg_travel_cm", 1, " cm")),
        ("Step length", g("last_step_length_cm", 1, " cm")),
        ("Ankle gap", g("ankle_separation_cm", 1, " cm")),
        ("Steps", str(int(pf["step_count"][i])) if "step_count" in pf else "--"),
        ("Knee L/R", f"{g('knee_flexion_L_deg', 0)}/{g('knee_flexion_R_deg', 0)} deg"),
    ]
    if "distance_from_first_hs_cm" in pf:
        d = pf["distance_from_first_hs_cm"][i]
        lines.insert(2, ("Distance", _fmt(float(d) / 100 if np.isfinite(d) else None, 2, " m")))
    return lines


def render_frame(frame: np.ndarray, raw_pts: np.ndarray | None, mask: np.ndarray | None, i: int, pf: dict,
                 t_clip: float, cal_details: dict | None = None, flash: str | None = None) -> np.ndarray:
    out = frame.copy()
    overlay_mask(out, mask)
    draw_skeleton(out, raw_pts)
    if cal_details:
        draw_reference(out, cal_details)
    draw_hud(out, hud_lines(i, pf, t_clip), flash)
    return out


def grid_frame(frame: np.ndarray, step: int = 50) -> np.ndarray:
    """Frame with a labelled pixel grid, to read reference-point coordinates."""
    out = frame.copy()
    h, w = out.shape[:2]
    fs = max(0.35, min(w, h) / 1600)
    for x in range(0, w, step):
        major = x % (step * 2) == 0
        cv2.line(out, (x, 0), (x, h - 1), (0, 255, 255) if major else (0, 140, 140), 1)
        if major:
            cv2.putText(out, str(x), (x + 2, 14), cv2.FONT_HERSHEY_SIMPLEX, fs, (0, 255, 255), 1, cv2.LINE_AA)
    for y in range(0, h, step):
        major = y % (step * 2) == 0
        cv2.line(out, (0, y), (w - 1, y), (0, 255, 255) if major else (0, 140, 140), 1)
        if major:
            cv2.putText(out, str(y), (2, y - 2), cv2.FONT_HERSHEY_SIMPLEX, fs, (0, 255, 255), 1, cv2.LINE_AA)
    return out
