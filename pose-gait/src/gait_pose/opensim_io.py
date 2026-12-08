"""OpenSim text formats: write .trc (markers) and .mot (angles); read OpenCap .trc/.mot.

Exported files are for convenience (e.g. viewing in the OpenSim GUI or as a
starting point for scaling / inverse kinematics). They are not OpenSim or
OpenCap results: marker names are MediaPipe landmark names, which do not
match any OpenSim model's marker set without a custom marker file.
"""

from __future__ import annotations

import re
from pathlib import Path

import numpy as np

from . import landmarks as L

# MediaPipe landmark index -> exported marker name
TRC_MARKERS = {
    0: "Nose", 11: "LShoulder", 12: "RShoulder", 13: "LElbow", 14: "RElbow", 15: "LWrist", 16: "RWrist",
    23: "LHip", 24: "RHip", 25: "LKnee", 26: "RKnee", 27: "LAnkle", 28: "RAnkle",
    29: "LHeel", 30: "RHeel", 31: "LToe", 32: "RToe",
}


def write_trc(path: str | Path, markers: dict[str, np.ndarray], fps: float, units: str = "mm") -> None:
    """``markers``: name -> (N, 3) array already in OpenSim axes (X forward, Y up, Z right) and ``units``."""
    names = list(markers)
    n = next(iter(markers.values())).shape[0] if markers else 0
    lines = [f"PathFileType\t4\t(X/Y/Z)\t{Path(path).name}",
             "DataRate\tCameraRate\tNumFrames\tNumMarkers\tUnits\tOrigDataRate\tOrigDataStartFrame\tOrigNumFrames",
             f"{fps:.6f}\t{fps:.6f}\t{n}\t{len(names)}\t{units}\t{fps:.6f}\t1\t{n}",
             "Frame#\tTime\t" + "\t".join(f"{m}\t\t" for m in names).rstrip("\t"),
             "\t\t" + "\t".join(f"X{k + 1}\tY{k + 1}\tZ{k + 1}" for k in range(len(names))),
             ""]
    for i in range(n):
        vals = []
        for m in names:
            p = markers[m][i]
            vals += ["" if not np.isfinite(v) else f"{v:.5f}" for v in p]
        lines.append(f"{i + 1}\t{i / fps:.6f}\t" + "\t".join(vals))
    Path(path).write_text("\n".join(lines) + "\n", encoding="utf-8")


def write_mot(path: str | Path, columns: dict[str, np.ndarray], fps: float, name: str = "gait-pose") -> None:
    names = list(columns)
    n = next(iter(columns.values())).shape[0] if columns else 0
    head = [name, "version=1", f"nRows={n}", f"nColumns={len(names) + 1}", "inDegrees=yes", "endheader",
            "time\t" + "\t".join(names)]
    rows = []
    for i in range(n):
        vals = [f"{columns[c][i]:.6f}" if np.isfinite(columns[c][i]) else "nan" for c in names]
        rows.append(f"{i / fps:.6f}\t" + "\t".join(vals))
    Path(path).write_text("\n".join(head + rows) + "\n", encoding="utf-8")


def read_mot(path: str | Path) -> tuple[np.ndarray, dict[str, np.ndarray], dict]:
    """Return (time, columns, header info) from an OpenSim .mot/.sto file."""
    text = Path(path).read_text(encoding="utf-8", errors="replace").splitlines()
    info = {}
    k = 0
    for k, line in enumerate(text):
        s = line.strip()
        if s.lower() == "endheader":
            break
        if "=" in s:
            a, b = s.split("=", 1)
            info[a.strip()] = b.strip()
    else:
        raise ValueError(f"{path}: no 'endheader' line")
    header = re.split(r"\t|\s{2,}| ", text[k + 1].strip())
    header = [h for h in header if h]
    data = []
    for line in text[k + 2:]:
        if line.strip():
            data.append([float(v) for v in line.split()])
    arr = np.array(data, dtype=float)
    cols = {h: arr[:, j] for j, h in enumerate(header)}
    t = cols.pop(header[0])
    info["in_degrees"] = info.get("inDegrees", "yes").lower() == "yes"
    return t, cols, info


def read_trc(path: str | Path) -> tuple[np.ndarray, dict[str, np.ndarray], dict]:
    """Return (time, markers name -> (N,3), info with 'rate' and 'units') from a .trc file."""
    text = Path(path).read_text(encoding="utf-8", errors="replace").splitlines()
    keys = text[1].split("\t")
    vals = text[2].split("\t")
    info = {k.strip(): v.strip() for k, v in zip(keys, vals)}
    names_line = text[3].split("\t")
    names = [s.strip() for s in names_line[2:] if s.strip()]
    rows = []
    for line in text[5:]:
        if not line.strip():
            continue
        parts = line.split("\t")
        row = []
        for v in parts:
            v = v.strip()
            try:
                row.append(float(v) if v else np.nan)
            except ValueError:
                row.append(np.nan)
        rows.append(row)
    width = 2 + 3 * len(names)
    arr = np.full((len(rows), width), np.nan)
    for i, r in enumerate(rows):
        r = r[:width]
        arr[i, :len(r)] = r
    t = arr[:, 1]
    markers = {m: arr[:, 2 + 3 * j:5 + 3 * j] for j, m in enumerate(names)}
    rate = float(info.get("DataRate") or info.get("CameraRate") or 0) or (1.0 / np.median(np.diff(t)))
    return t, markers, {"rate": rate, "units": info.get("Units", "m"), "names": names}


# OpenCap marker names (video keypoints and augmented "_study" markers), first match wins.
OPENCAP_NAMES = {
    ("L", "shoulder"): ["LShoulder", "L_shoulder_study"], ("R", "shoulder"): ["RShoulder", "r_shoulder_study"],
    ("L", "hip"): ["LHJC_study", "LHip"], ("R", "hip"): ["RHJC_study", "RHip"],
    ("L", "knee"): ["LKnee", "L_knee_study"], ("R", "knee"): ["RKnee", "r_knee_study"],
    ("L", "ankle"): ["LAnkle", "L_ankle_study"], ("R", "ankle"): ["RAnkle", "r_ankle_study"],
    ("L", "heel"): ["LHeel", "L_calc_study"], ("R", "heel"): ["RHeel", "r_calc_study"],
    ("L", "toe"): ["LBigToe", "L_toe_study"], ("R", "toe"): ["RBigToe", "r_toe_study"],
}
PELVIS_NAMES = {"L_ASIS": ["L.ASIS_study", "L_ASIS_study", "LASI"], "R_ASIS": ["r.ASIS_study", "R.ASIS_study", "r_ASIS_study", "RASI"],
                "L_PSIS": ["L.PSIS_study", "L_PSIS_study", "LPSI"], "R_PSIS": ["r.PSIS_study", "R.PSIS_study", "r_PSIS_study", "RPSI"]}


def _find(markers: dict, options: list[str]):
    low = {k.lower(): k for k in markers}
    for o in options:
        if o.lower() in low:
            return markers[low[o.lower()]], low[o.lower()]
    return None, None


def opencap_landmarks(markers: dict[str, np.ndarray], units: str = "m") -> tuple[np.ndarray, dict]:
    """Map OpenCap/OpenSim markers (Y up) into the 33-landmark layout in metres, MediaPipe-like
    axes (x = forward axis, y down, z = the other horizontal axis). Returns (world (N,33,3), info)."""
    scale = {"mm": 0.001, "cm": 0.01, "m": 1.0}.get(units.lower(), 1.0)
    n = next(iter(markers.values())).shape[0]
    out = np.full((n, L.NUM_LANDMARKS, 3), np.nan)
    used = {}
    for (side, key), opts in OPENCAP_NAMES.items():
        arr, name = _find(markers, opts)
        if arr is not None:
            out[:, L.SIDE_INDEX[side][key]] = arr * scale
            used[f"{key}_{side}"] = name
    missing = [f"{k}_{s}" for (s, k) in OPENCAP_NAMES if f"{k}_{s}" not in used]
    hip = 0.5 * (out[:, L.LEFT_HIP] + out[:, L.RIGHT_HIP])
    fin = np.isfinite(hip).all(axis=1)
    if fin.sum() < 2:
        raise ValueError("OpenCap file has no usable hip markers")
    disp = hip[fin][-1] - hip[fin][0]
    rng = np.nanmax(hip[:, [0, 2]], axis=0) - np.nanmin(hip[:, [0, 2]], axis=0)
    fwd = 0 if rng[0] >= rng[1] else 2
    other = 2 if fwd == 0 else 0
    world = np.stack([out[:, :, fwd], -out[:, :, 1], out[:, :, other]], axis=2)
    pelvis = {}
    for k, opts in PELVIS_NAMES.items():
        arr, name = _find(markers, opts)
        if arr is not None:
            a = arr * scale
            pelvis[k] = np.stack([a[:, fwd], -a[:, 1], a[:, other]], axis=1)
    info = {"forward_axis": "XYZ"[fwd], "net_forward_m": float(disp[fwd]), "markers_used": used,
            "missing": missing, "pelvis_markers": sorted(pelvis)}
    return world, {**info, "_pelvis": pelvis}


def pelvic_tilt_from_markers(pelvis: dict, direction: int) -> np.ndarray | None:
    """Sagittal pelvic tilt (deg) from ASIS/PSIS markers: angle of the PSIS-mid -> ASIS-mid line
    below horizontal in the walking direction; + = anterior tilt (ASIS lower than PSIS).
    Inputs are in the y-down layout produced by opencap_landmarks."""
    need = ("L_ASIS", "R_ASIS", "L_PSIS", "R_PSIS")
    if not all(k in pelvis for k in need):
        return None
    asis = 0.5 * (pelvis["L_ASIS"] + pelvis["R_ASIS"])
    psis = 0.5 * (pelvis["L_PSIS"] + pelvis["R_PSIS"])
    v = asis - psis
    return np.degrees(np.arctan2(v[:, 1], v[:, 0] * float(direction)))
