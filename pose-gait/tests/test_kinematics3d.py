import numpy as np
import pytest

from gait_pose import joint_kinematics as JK
from gait_pose import landmarks as L
from gait_pose.events import GaitEvent, detect_events
from gait_pose.kin_report import analyse, mot_columns, opensim_markers
from gait_pose.kinematics import infer_direction, knee_flexion
from gait_pose.opensim_io import read_mot, read_trc, write_mot, write_trc

from synthetic import walker

FPS = 30.0
HALF_PELVIS = 9.0  # cm


def lift_to_3d(lm_cm, direction=1):
    """Synthetic walker (cm, image axes) -> MediaPipe-like world landmarks (m, hip-centred, y down)."""
    hc = 0.5 * (lm_cm[:, L.LEFT_HIP] + lm_cm[:, L.RIGHT_HIP])
    w = np.zeros(lm_cm.shape[:2] + (3,))
    w[:, :, 0] = lm_cm[:, :, 0] - hc[:, None, 0]
    w[:, :, 1] = lm_cm[:, :, 1] - hc[:, None, 1]
    for j in range(L.NUM_LANDMARKS):
        side = "L" if j in L.LEFT_POINTS else "R" if j in L.RIGHT_POINTS else None
        # subject's right is towards +z when walking right (x forward, y down, z right is right-handed for y down)
        w[:, j, 2] = 0.0 if side is None else (HALF_PELVIS if side == "R" else -HALF_PELVIS) * direction
    return w / 100.0


def rot_y(w, deg):
    a = np.radians(deg)
    R = np.array([[np.cos(a), 0, np.sin(a)], [0, 1, 0], [-np.sin(a), 0, np.cos(a)]])
    return w @ R.T


@pytest.mark.parametrize("direction", [1, -1])
def test_3d_angles_match_2d_for_planar_walker(direction):
    lm, _ = walker(direction=direction)
    d = infer_direction(lm)
    a2 = JK.angles_2d(lm, d)
    a3 = JK.angles_3d(lift_to_3d(lm, direction))
    for side in "LR":
        assert np.allclose(a2[f"knee_flexion_{side}"], knee_flexion(lm, side), atol=1e-6)
        for k in ("hip_flexion", "knee_flexion", "ankle_dorsiflexion"):
            assert np.nanmax(np.abs(a3[f"{k}_{side}"] - a2[f"{k}_{side}"])) < 0.5
    assert np.nanmax(np.abs(a3["pelvis_obliquity"])) < 1e-6
    assert np.nanmax(np.abs(a3["trunk_tilt_forward"])) < 1e-6


def test_3d_angles_invariant_to_heading():
    lm, _ = walker()
    w = lift_to_3d(lm)
    base = JK.angles_3d(w)
    turned = JK.angles_3d(rot_y(w, 40.0))
    for k in ("hip_flexion_L", "knee_flexion_R", "ankle_dorsiflexion_L"):
        assert np.nanmax(np.abs(base[k] - turned[k])) < 1e-6
    # the 2D projection of the turned walker is foreshortened (that is why 3D helps)
    assert np.nanmax(np.abs(turned["pelvis_rotation"])) < 1e-6


def test_known_pelvis_obliquity_and_trunk_tilt():
    lm, _ = walker()
    w = lift_to_3d(lm)
    drop = 0.02  # right hip 2 cm higher (y down)
    w[:, L.RIGHT_HIP, 1] -= drop
    tilt = 10.0
    for j in (L.LEFT_SHOULDER, L.RIGHT_SHOULDER):
        h = 0.5
        w[:, j, 0] = 0.5 * (w[:, L.LEFT_HIP, 0] + w[:, L.RIGHT_HIP, 0]) + h * np.sin(np.radians(tilt))
        w[:, j, 1] = 0.5 * (w[:, L.LEFT_HIP, 1] + w[:, L.RIGHT_HIP, 1]) - h * np.cos(np.radians(tilt))
    a = JK.angles_3d(w)
    width = np.hypot(2 * HALF_PELVIS / 100, drop)
    assert np.nanmedian(a["pelvis_obliquity"]) == pytest.approx(np.degrees(np.arcsin(drop / width)), abs=0.05)
    assert np.nanmedian(a["trunk_tilt_forward"]) == pytest.approx(tilt, abs=0.1)
    assert abs(np.nanmedian(a["trunk_lean_lateral"])) < 0.1


def test_gait_cycle_normalisation_with_known_curve():
    n, period = 300, 30
    t = np.arange(n)
    truth = 20 * np.sin(2 * np.pi * t / period)
    angles = {f"{k}_{s}": truth.copy() for k in JK.ANGLE_KEYS for s in "LR"}
    events = [GaitEvent(f, f / FPS, "L", "heel_strike") for f in range(0, n, period)]
    events += [GaitEvent(f + 18, (f + 18) / FPS, "L", "toe_off") for f in range(0, n - period, period)]
    cyc = JK.gait_cycles(angles, events, FPS)
    side = cyc["sides"]["L"]
    assert side["n_cycles"] == n // period - 1
    pct = np.asarray(cyc["percent"])
    expect = 20 * np.sin(2 * np.pi * pct / 100)
    assert np.max(np.abs(np.asarray(side["mean"]["knee_flexion"]) - expect)) < 0.5
    assert np.max(side["sd"]["knee_flexion"]) < 1e-6
    assert side["stance_pct_mean"] == pytest.approx(60.0)
    s = side["summary"]["hip_flexion"]
    assert s["range_deg_mean"] == pytest.approx(40.0, abs=0.5)
    assert cyc["sides"]["R"]["n_cycles"] == 0


def test_walker_cycles_and_stance():
    lm, truth = walker(duration_s=8)
    d = infer_direction(lm)
    ev = detect_events(lm, FPS, d)
    a2 = JK.angles_2d(lm, d)
    cyc = JK.gait_cycles(a2, ev, FPS)
    for s in "LR":
        sd = cyc["sides"][s]
        assert sd["n_cycles"] >= 5
        assert sd["stance_pct_mean"] == pytest.approx(60.0, abs=4.0)
        assert max(sd["sd"]["knee_flexion"]) < 2.0  # periodic walker: cycles repeat


def test_segment_checks_reject_and_constrain():
    lm, _ = walker()
    w = lift_to_3d(lm)
    rng = np.random.default_rng(0)
    noisy = w + rng.normal(0, 0.003, w.shape)
    noisy[40, L.LEFT_KNEE] += [0.0, 0.15, 0.0]       # gross outlier: knee 15 cm lower
    rep = JK.segment_report(noisy, 0.2, scale=100.0)
    assert rep["thigh_L"]["median"] == pytest.approx(46.0, abs=0.5)
    assert rep["thigh_L"]["frames_outside_tolerance_pct"] > 0
    rej, n = JK.reject_segment_outliers(noisy, 0.2, 0.02)
    assert n >= 1 and np.isnan(rej[40, L.LEFT_KNEE]).all()
    con, info = JK.constrain_segments(noisy)
    after = JK.segment_report(con, 0.2, scale=100.0)
    assert after["thigh_L"]["cv_pct"] < 1e-6 and after["shank_R"]["cv_pct"] < 1e-6
    assert info["rms_adjustment"]["knee_L"] < 0.02


def test_kin_report_on_walker_and_opensim_export(tmp_path):
    lm, _ = walker(duration_s=8)
    d = infer_direction(lm)
    ev = detect_events(lm, FPS, d)
    n = lm.shape[0]
    ok = np.ones(n, dtype=bool)
    vis = np.full((n, L.NUM_LANDMARKS), 0.99)
    kin = analyse(FPS, ev, d, ok, ok, lm2d=lm, world=lift_to_3d(lm), vis=vis, cutoff_hz=6.0)
    s = kin.summary
    assert s["source"] == ["3d_world", "2d_image"]
    k3 = s["gait_cycles"]["3D world"]["L"]["angles"]["knee_flexion"]["max_deg_mean"]
    k2 = s["gait_cycles"]["2D image plane"]["L"]["angles"]["knee_flexion"]["max_deg_mean"]
    assert k3 == pytest.approx(k2, abs=2.0)
    assert s["segments_3d_cm"]["after_constraint"]["thigh_R"]["median"] == pytest.approx(46.0, abs=0.5)
    # OpenSim files round-trip
    trc, mot = tmp_path / "m.trc", tmp_path / "a.mot"
    write_trc(trc, opensim_markers(kin.world, d, lm), FPS)
    write_mot(mot, mot_columns(kin.per_frame), FPS)
    t, markers, info = read_trc(trc)
    assert info["rate"] == pytest.approx(FPS) and info["units"] == "mm"
    assert set(markers) >= {"LHip", "RKnee", "LHeel", "RToe"}
    assert np.nanmin(markers["LHeel"][:, 1]) > -20  # feet near the floor (Y up, mm)
    # forward travel ~ the walker's speed x duration
    hip_x = 0.5 * (markers["LHip"][:, 0] + markers["RHip"][:, 0])
    assert hip_x[-1] - hip_x[0] == pytest.approx((lm[-1, L.LEFT_HIP, 0] - lm[0, L.LEFT_HIP, 0]) * 10, rel=0.02)
    tm, cols, hdr = read_mot(mot)
    assert hdr["in_degrees"] and tm.size == n
    assert np.allclose(cols["knee_angle_l"], kin.per_frame["knee_flexion_L_3d_deg"], atol=1e-5, equal_nan=True)
