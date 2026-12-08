"""Pixel-to-centimetre calibration.

Two methods, in priority order:

1. Reference length: two pixel points on something of known length lying in the
   walking plane (e.g. a tape mark on the floor/wall at the subject's depth).
2. Subject height: the subject's standing height in cm divided by the height of
   the segmentation-mask outline in pixels (robust high percentile over frames
   where the outline does not touch the top or bottom edge of the frame).

Both assume a fixed camera, a side view, and a walking path parallel to the
image plane, so one scale applies to the whole walk.
"""

from __future__ import annotations

import json
import math
from dataclasses import dataclass, field, asdict
from pathlib import Path
from typing import Sequence

import numpy as np


class CalibrationError(ValueError):
    pass


@dataclass
class Calibration:
    cm_per_px: float
    method: str
    details: dict = field(default_factory=dict)

    @property
    def px_per_cm(self) -> float:
        return 1.0 / self.cm_per_px

    def to_cm(self, px):
        return np.asarray(px, dtype=float) * self.cm_per_px

    def to_dict(self) -> dict:
        d = asdict(self)
        d["px_per_cm"] = self.px_per_cm
        return d


def from_reference(p1: Sequence[float], p2: Sequence[float], length_cm: float) -> Calibration:
    if length_cm is None or not (length_cm > 0):
        raise CalibrationError("reference length must be > 0 cm")
    dx = float(p2[0]) - float(p1[0])
    dy = float(p2[1]) - float(p1[1])
    px = math.hypot(dx, dy)
    if px <= 0:
        raise CalibrationError("reference points must be different")
    return Calibration(
        cm_per_px=float(length_cm) / px,
        method="reference",
        details={"p1_px": [float(p1[0]), float(p1[1])], "p2_px": [float(p2[0]), float(p2[1])],
                 "length_cm": float(length_cm), "length_px": px},
    )


def mask_pixel_height(bboxes: Sequence[Sequence[float] | None], frame_height: int,
                      percentile: float = 90.0, edge_margin_px: int = 2) -> tuple[float, int]:
    """Robust subject pixel height from per-frame mask bounding boxes (x0, y0, x1, y1).

    Frames whose outline touches the top or bottom frame edge are skipped because
    the full body is not visible there. Returns (height_px, frames_used).
    """
    heights = []
    for b in bboxes:
        if b is None:
            continue
        x0, y0, x1, y1 = b
        if y0 <= edge_margin_px or y1 >= frame_height - 1 - edge_margin_px:
            continue
        h = float(y1) - float(y0) + 1.0
        if h > 0:
            heights.append(h)
    if not heights:
        raise CalibrationError(
            "subject outline is cut off by the frame edge in every frame; "
            "height calibration needs the whole body in view (use a reference length instead)")
    return float(np.percentile(heights, percentile)), len(heights)


def from_height(height_cm: float, pixel_height: float, frames_used: int | None = None,
                percentile: float = 90.0) -> Calibration:
    if height_cm is None or not (height_cm > 0):
        raise CalibrationError("subject height must be > 0 cm")
    if not (pixel_height > 0):
        raise CalibrationError("subject pixel height must be > 0")
    return Calibration(
        cm_per_px=float(height_cm) / float(pixel_height),
        method="subject_height",
        details={"height_cm": float(height_cm), "outline_height_px": float(pixel_height),
                 "frames_used": frames_used, "percentile": percentile},
    )


def parse_points(text: str) -> tuple[tuple[float, float], tuple[float, float]]:
    """Parse "x1,y1,x2,y2" into two points."""
    parts = [float(v) for v in str(text).replace(" ", "").split(",") if v != ""]
    if len(parts) != 4:
        raise CalibrationError("reference points must be given as x1,y1,x2,y2")
    return (parts[0], parts[1]), (parts[2], parts[3])


def load_config(path: str | Path) -> dict:
    """Load a calibration config file.

    Example::

        {"reference": {"p1": [120, 650], "p2": [1180, 652], "cm": 300},
         "height_cm": 172}
    """
    with open(path, "r", encoding="utf-8") as fh:
        cfg = json.load(fh)
    if not isinstance(cfg, dict):
        raise CalibrationError("calibration config must be a JSON object")
    return cfg


def resolve(ref_points=None, ref_cm=None, height_cm=None, config: dict | None = None,
            mask_bboxes=None, frame_height: int | None = None) -> Calibration:
    """Choose a calibration: explicit reference > config reference > height (args or config)."""
    cfg = config or {}
    if ref_points is None and isinstance(cfg.get("reference"), dict):
        r = cfg["reference"]
        ref_points = (r.get("p1"), r.get("p2"))
        if ref_cm is None:
            ref_cm = r.get("cm")
    if height_cm is None:
        height_cm = cfg.get("height_cm")
    if ref_points is not None and ref_points[0] is not None and ref_points[1] is not None:
        if ref_cm is None:
            raise CalibrationError("reference points given without their real length in cm")
        return from_reference(ref_points[0], ref_points[1], ref_cm)
    if height_cm is not None:
        if mask_bboxes is None or frame_height is None:
            raise CalibrationError("height calibration needs segmentation masks")
        px, used = mask_pixel_height(mask_bboxes, frame_height)
        return from_height(height_cm, px, used)
    raise CalibrationError(
        "no calibration: give --ref-points x1,y1,x2,y2 with --ref-cm, or --height-cm, or --calib config.json")
