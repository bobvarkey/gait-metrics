import numpy as np
import pytest

from gait_pose import landmarks as L
from gait_pose.opencap_import import run_opencap
from gait_pose.opensim_io import write_mot, write_trc

from synthetic import walker

FPS = 60.0
NAMES = {("L", "shoulder"): "LShoulder", ("R", "shoulder"): "RShoulder", ("L", "hip"): "LHJC_study",
         ("R", "hip"): "RHJC_study", ("L", "knee"): "LKnee", ("R", "knee"): "RKnee", ("L", "ankle"): "LAnkle",
         ("R", "ankle"): "RAnkle", ("L", "heel"): "LHeel", ("R", "heel"): "RHeel", ("L", "toe"): "LBigToe",
         ("R", "toe"): "RBigToe"}


def opencap_files(tmp_path, with_pelvis=True):
    lm, truth = walker(duration_s=8, fps=FPS, stride_cm=130, stride_s=1.1)
    markers = {}
    for (side, key), name in NAMES.items():
        j = L.SIDE_INDEX[side][key]
        x = lm[:, j, 0] / 100.0                      # forward (m)
        y = (200.0 - lm[:, j, 1]) / 100.0             # up from the ground (m)
        z = np.full(x.shape, 0.09 if side == "R" else -0.09)
        markers[name] = np.stack([x, y, z], axis=1) * 1000.0  # OpenCap-style mm in this test
    if with_pelvis:
        hip = 0.5 * (markers["LHJC_study"] + markers["RHJC_study"])
        tilt = np.radians(12.0)  # ASIS lower than PSIS -> anterior tilt
        half = 80.0
        for side, z in (("L", -60.0), ("r", 60.0)):
            markers[f"{side}.ASIS_study"] = hip + [half * np.cos(tilt), 60 - half * np.sin(tilt), z]
            markers[f"{side}.PSIS_study"] = hip + [-half * np.cos(tilt), 60 + half * np.sin(tilt), z]
    trc = tmp_path / "walk.trc"
    write_trc(trc, markers, FPS, "mm")
    n = lm.shape[0]
    t = np.arange(n) / FPS
    mot = tmp_path / "walk.mot"
    write_mot(mot, {"knee_angle_r": 30 + 30 * np.sin(2 * np.pi * t / 1.1), "knee_angle_l": 30 + 30 * np.sin(2 * np.pi * t / 1.1 + np.pi),
                    "hip_flexion_r": 10 * np.sin(2 * np.pi * t / 1.1), "pelvis_tilt": np.full(n, 5.0)}, FPS)
    return trc, mot, truth


def test_opencap_import_gait_metrics(tmp_path):
    trc, mot, truth = opencap_files(tmp_path)
    rep = run_opencap(str(trc), str(mot), str(tmp_path / "out"), plots=False)
    m = rep["metrics"]
    assert rep["markers"]["forward_axis"] == "X"
    assert not rep["markers"]["missing"]
    assert m["stride_length_cm_mean"] == pytest.approx(130.0, abs=2.0)
    assert m["cadence_steps_min"] == pytest.approx(truth["cadence"], rel=0.03)
    assert m["gait_speed_m_s"] == pytest.approx(truth["speed_m_s"], rel=0.03)
    k = rep["kinematics"]
    assert k["pelvic_tilt_markers_deg"]["mean"] == pytest.approx(12.0, abs=0.1)
    mc = k["gait_cycles"]["OpenCap .mot (OpenSim IK)"]
    assert mc["R"]["angles"]["knee_flexion"]["range_deg_mean"] == pytest.approx(60.0, abs=2.0)
    assert mc["R"]["n_cycles"] >= 4


def test_opencap_import_without_mot(tmp_path):
    trc, _, truth = opencap_files(tmp_path, with_pelvis=False)
    rep = run_opencap(str(trc), None, str(tmp_path / "o2"), plots=False)
    assert rep["metrics"]["step_length_cm_mean"] == pytest.approx(65.0, abs=1.5)
    assert "pelvic_tilt_markers_deg" not in rep["kinematics"]
    assert rep["kinematics"]["gait_cycles"]["3D world"]["L"]["n_cycles"] >= 4
