"""`gait-pose opencap`: gait metrics and cycle curves from OpenCap's downloaded .trc / .mot files.

OpenCap (opencap.ai) computes 3D markers and OpenSim inverse kinematics from
two or more synchronised phone videos. This importer only reuses those files;
it does not re-run or validate OpenCap.
"""

from __future__ import annotations

from pathlib import Path

import numpy as np

from . import __version__
from . import joint_kinematics as JK
from . import landmarks as L
from .events import detect_events
from .kin_report import analyse as kin_analyse
from .kinematics import infer_direction
from .metrics import DEFINITIONS, compute_metrics
from .opensim_io import opencap_landmarks, pelvic_tilt_from_markers, read_mot, read_trc

MOT_MAP = {"hip_flexion": "hip_flexion_{s}", "knee_flexion": "knee_angle_{s}", "ankle_dorsiflexion": "ankle_angle_{s}"}


def run_opencap(trc: str, mot: str | None = None, out_dir: str = "opencap_out", min_stride_s: float = 0.5,
                plots: bool = True, quiet: bool = False) -> dict:
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    stem = Path(trc).stem
    t, markers, info = read_trc(trc)
    fps = float(info["rate"])
    world, minfo = opencap_landmarks(markers, info["units"])
    pelvis = minfo.pop("_pelvis")
    lm = world[:, :, :2] * 100.0  # cm, x forward axis, y down
    direction = infer_direction(lm)
    legs = list(L.LEG_LANDMARKS)
    valid = np.isfinite(lm[:, legs, 0]).all(axis=1)
    trunk_ok = np.isfinite(lm[:, [L.LEFT_SHOULDER, L.RIGHT_SHOULDER], 0]).all(axis=1)
    events = detect_events(lm, fps, direction, min_stride_s, valid=valid)
    res = compute_metrics(lm, fps, events, direction, "overground", valid=valid, trunk_valid=trunk_ok)
    kin = kin_analyse(fps, events, direction, valid, trunk_ok, lm2d=None, world=world, vis=None,
                      constrain=False, world_prefiltered=True)
    kin.summary["source"] = ["opencap_trc_markers"]
    tilt = pelvic_tilt_from_markers(pelvis, direction)
    if tilt is not None:
        kin.per_frame["pelvic_tilt_markers_deg"] = tilt
        kin.summary["pelvic_tilt_markers_deg"] = JK.series_stats(tilt)
    mot_info = None
    if mot:
        mt, cols, hdr = read_mot(mot)
        mot_info = {"file": mot, "columns": sorted(cols), "in_degrees": hdr["in_degrees"]}
        ang = {}
        for k, pat in MOT_MAP.items():
            for side in L.SIDES:
                c = pat.format(s=side.lower())
                if c in cols:
                    v = np.interp(t, mt, cols[c], left=np.nan, right=np.nan)
                    if not hdr["in_degrees"]:
                        v = np.degrees(v)
                    ang[f"{k}_{side}"] = v
                    kin.per_frame[f"{k}_{side}_opencap_mot_deg"] = v
        for c in ("pelvis_tilt", "pelvis_list", "pelvis_rotation", "lumbar_extension", "lumbar_bending"):
            if c in cols:
                v = np.interp(t, mt, cols[c], left=np.nan, right=np.nan)
                kin.per_frame[f"{c}_opencap_mot_deg"] = v if hdr["in_degrees"] else np.degrees(v)
        if ang:
            cyc = JK.gait_cycles(ang, events, fps, valid)
            kin.cycles = {"OpenCap .mot (OpenSim IK)": cyc, **kin.cycles}
            kin.summary["gait_cycles"]["OpenCap .mot (OpenSim IK)"] = {
                side: {"n_cycles": sd["n_cycles"], "stance_pct_mean": sd["stance_pct_mean"], "angles": sd["summary"],
                       "cycles": sd["cycles"]} for side, sd in cyc["sides"].items()}
            kin.summary["curves"]["OpenCap .mot (OpenSim IK)"] = {
                "percent": cyc["percent"], **{side: {"mean": sd["mean"], "sd": sd["sd"]} for side, sd in cyc["sides"].items()}}
    files = {"metrics_json": str(out / f"{stem}_opencap_metrics.json"),
             "angles_csv": str(out / f"{stem}_opencap_angles.csv")}
    from .kin_report import write_angles_csv
    write_angles_csv(files["angles_csv"], kin.per_frame)
    if plots:
        try:
            from .plots import plot_cycles
            files["gait_cycles_png"] = plot_cycles(str(out / f"{stem}_opencap_gait_cycles.png"), kin.cycles,
                                                   f"{stem}: OpenCap import, sagittal angles per gait cycle")
        except ImportError:
            pass
    report = {
        "tool": f"gait-pose {__version__} opencap import",
        "input": {"trc": trc, "mot": mot, "rate_hz": fps, "frames": int(t.size), "units": info["units"]},
        "markers": minfo, "mot": mot_info,
        "settings": {"direction": "forward (+)" if direction > 0 else "backward (-)", "min_stride_s": min_stride_s},
        "metrics": res.summary, "steps": res.steps, "strides": res.strides,
        "events": [e.to_dict() for e in events],
        "kinematics": kin.summary,
        "definitions": DEFINITIONS,
        "assumptions": [
            "Reads OpenCap's exported files only; OpenCap itself is not run or validated here.",
            "Gait events and spatial metrics use the sagittal projection of OpenCap's markers onto the vertical plane along the dominant horizontal walking axis.",
            "Angles from the .mot file are OpenCap's OpenSim inverse-kinematics coordinates (their model's conventions); the 3D world angles are this tool's marker-based definitions and will differ.",
            "No clinical normal ranges or cutoffs are applied.",
        ],
        "outputs": files,
    }
    from .outputs import write_json
    write_json(files["metrics_json"], report)
    return report
