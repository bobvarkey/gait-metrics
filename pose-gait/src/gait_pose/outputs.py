"""Metrics JSON and per-frame CSV writers."""

from __future__ import annotations

import csv
import json
import math

import numpy as np

from . import landmarks as L

CSV_LANDMARKS = (("hip", L.LEFT_HIP, L.RIGHT_HIP), ("knee", L.LEFT_KNEE, L.RIGHT_KNEE),
                 ("ankle", L.LEFT_ANKLE, L.RIGHT_ANKLE), ("heel", L.LEFT_HEEL, L.RIGHT_HEEL),
                 ("toe", L.LEFT_FOOT_INDEX, L.RIGHT_FOOT_INDEX))


def _clean(o):
    if isinstance(o, dict):
        return {k: _clean(v) for k, v in o.items()}
    if isinstance(o, (list, tuple)):
        return [_clean(v) for v in o]
    if isinstance(o, (np.floating, float)):
        f = float(o)
        return f if math.isfinite(f) else None
    if isinstance(o, np.integer):
        return int(o)
    if isinstance(o, np.ndarray):
        return _clean(o.tolist())
    return o


def write_json(path, data: dict) -> None:
    with open(path, "w", encoding="utf-8") as fh:
        json.dump(_clean(data), fh, indent=2)


def write_frames_csv(path, per_frame: dict, raw_px: np.ndarray, lm_cm: np.ndarray, events, frame_offset: int = 0):
    ev_map: dict[int, list[str]] = {}
    for e in events:
        tag = ("HS_" if e.kind == "heel_strike" else "TO_") + e.side
        ev_map.setdefault(e.frame, []).append(tag)
    scalar_keys = [k for k in per_frame if k != "time_s"]
    header = ["frame", "source_frame", "time_s", "pose_detected"] + scalar_keys + ["events"]
    for name, li, ri in CSV_LANDMARKS:
        for side, j in (("L", li), ("R", ri)):
            header += [f"{name}_{side}_x_px", f"{name}_{side}_y_px", f"{name}_{side}_vis",
                       f"{name}_{side}_x_cm", f"{name}_{side}_y_cm"]
    n = raw_px.shape[0]

    def fmt(v, nd=4):
        try:
            f = float(v)
        except (TypeError, ValueError):
            return v
        return "" if not math.isfinite(f) else f"{f:.{nd}f}"

    with open(path, "w", newline="", encoding="utf-8") as fh:
        w = csv.writer(fh)
        w.writerow(header)
        for i in range(n):
            row = [i, i + frame_offset, fmt(per_frame["time_s"][i]), int(np.isfinite(raw_px[i, 0, 0]))]
            for k in scalar_keys:
                v = per_frame[k][i]
                row.append(int(v) if k == "step_count" else fmt(v))
            row.append(";".join(ev_map.get(i, [])))
            for _, li, ri in CSV_LANDMARKS:
                for j in (li, ri):
                    row += [fmt(raw_px[i, j, 0], 1), fmt(raw_px[i, j, 1], 1), fmt(raw_px[i, j, 3], 3),
                            fmt(lm_cm[i, j, 0], 2), fmt(lm_cm[i, j, 1], 2)]
            w.writerow(row)
