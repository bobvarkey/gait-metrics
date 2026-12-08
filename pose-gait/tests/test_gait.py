import numpy as np
import pytest

from gait_pose import landmarks as L
from gait_pose.events import detect_events
from gait_pose.kinematics import clean_landmarks, hip_flexion, infer_direction, knee_flexion
from gait_pose.metrics import compute_metrics, symmetry

from synthetic import to_pixels, walker

FPS = 30.0


def run(lm, mode="overground", **kw):
    d = infer_direction(lm)
    ev = detect_events(lm, FPS, d)
    return d, ev, compute_metrics(lm, FPS, ev, d, mode=mode, **kw)


def hs_times(events, side):
    return np.array([e.time_s for e in events if e.kind == "heel_strike" and e.side == side])


@pytest.mark.parametrize("direction", [1, -1])
def test_heel_strikes_match_truth(direction):
    lm, truth = walker(direction=direction)
    d, ev, _ = run(lm)
    assert d == direction
    for side in "LR":
        got = hs_times(ev, side)
        exp = truth["hs_times"][side]
        exp = exp[(exp > 0.2) & (exp < truth["t"][-1] - 0.2)]
        assert len(got) == len(exp)
        assert np.abs(got - exp).max() <= 1.5 / FPS


def test_toe_off_precedes_heel_strike():
    lm, _ = walker()
    _, ev, res = run(lm)
    assert any(e.kind == "toe_off" for e in ev)
    for s in res.steps[1:]:
        assert s["leg_travel_from"] == "toe_off"


def test_overground_metrics():
    lm, truth = walker(duration_s=8, stride_cm=130, stride_s=1.1)
    _, _, res = run(lm)
    m = res.summary
    assert m["step_length_cm_mean"] == pytest.approx(65.0, abs=1.0)
    assert m["stride_length_cm_mean"] == pytest.approx(130.0, abs=1.0)
    assert m["step_time_s_mean"] == pytest.approx(0.55, abs=0.02)
    assert m["stride_time_s_mean"] == pytest.approx(1.1, abs=0.03)
    assert m["cadence_steps_min"] == pytest.approx(truth["cadence"], rel=0.02)
    assert m["gait_speed_m_s"] == pytest.approx(truth["speed_m_s"], rel=0.02)
    assert m["speed_from_step_length_x_cadence_m_s"] == pytest.approx(truth["speed_m_s"], rel=0.03)
    # leg travel: ankle moves one full stride during swing (planted otherwise)
    assert m["leg_travel_cm_mean"] == pytest.approx(130.0, abs=2.0)
    assert m["symmetry"]["step_length_cm"]["symmetry_index_pct"] == pytest.approx(0.0, abs=2.0)
    sd = m["speed_drop"]
    assert abs(sd["drop_m_s"]) < 0.03
    live = res.per_frame["speed_m_s"]
    assert np.nanmedian(live) == pytest.approx(truth["speed_m_s"], rel=0.03)


def test_treadmill_matches_overground_speed_and_lengths():
    lm, truth = walker(duration_s=8, treadmill=True)
    hip = 0.5 * (lm[:, L.LEFT_HIP, 0] + lm[:, L.RIGHT_HIP, 0])
    assert np.ptp(hip) < 1e-6  # hip is stationary on a treadmill
    d, ev, res = run(lm, mode="treadmill")
    assert d == 1  # inferred from toe-heel offset
    m = res.summary
    assert m["step_length_cm_mean"] == pytest.approx(65.0, abs=1.0)
    assert m["stride_length_cm_mean"] == pytest.approx(130.0, abs=2.0)
    assert m["gait_speed_m_s"] == pytest.approx(truth["speed_m_s"], rel=0.05)
    assert m["cadence_steps_min"] == pytest.approx(truth["cadence"], rel=0.02)


def test_speed_drop_detects_slowing():
    # stride frequency falls linearly from 100 % to 60 %
    lm, truth = walker(duration_s=10, speed_scale=lambda p: 1.0 - 0.4 * p)
    _, _, res = run(lm)
    sd = res.summary["speed_drop"]
    assert sd["drop_m_s"] > 0.2
    first, mid, last = sd["segment_mean_speed_m_s"]
    assert first > mid > last
    assert sd["drop_pct"] == pytest.approx((first - last) / first * 100)


def test_asymmetry_is_reported():
    lm, _ = walker(duration_s=8)
    # shorten every right step by shifting the right foot back 8 cm
    for k in ("ankle", "heel", "toe", "knee"):
        lm[:, L.SIDE_INDEX["R"][k], 0] -= 8.0
    _, _, res = run(lm)
    sym = res.summary["symmetry"]["step_length_cm"]
    assert sym["left"] - sym["right"] == pytest.approx(16.0, abs=1.5)
    assert sym["symmetry_index_pct"] > 15


def test_symmetry_maths():
    s = symmetry(60.0, 40.0)
    assert s["symmetry_index_pct"] == pytest.approx(40.0)
    assert s["ratio_left_right"] == pytest.approx(1.5)
    assert symmetry(None, 1.0)["symmetry_index_pct"] is None


def test_joint_angles_geometry():
    lm = np.full((3, L.NUM_LANDMARKS, 2), np.nan)
    i = L.SIDE_INDEX["L"]
    lm[:, L.LEFT_SHOULDER] = lm[:, L.RIGHT_SHOULDER] = [0, 0]
    lm[:, L.LEFT_HIP] = lm[:, L.RIGHT_HIP] = [0, 50]
    # frame 0: straight leg down; frame 1: thigh 45 deg forward, shank vertical; frame 2: thigh 20 deg back
    knees = [[0, 100], [np.sin(np.pi / 4) * 50, 50 + np.cos(np.pi / 4) * 50],
             [-np.sin(np.radians(20)) * 50, 50 + np.cos(np.radians(20)) * 50]]
    for f, k in enumerate(knees):
        lm[f, i["knee"]] = k
        lm[f, i["ankle"]] = [k[0], k[1] + 50]
    kf = knee_flexion(lm, "L")
    hf = hip_flexion(lm, "L", direction=1)
    assert kf == pytest.approx([0, 45, 20], abs=1e-6)
    assert hf == pytest.approx([0, 45, -20], abs=1e-6)
    # mirrored scene walking left gives the same anatomical angles
    mirror = lm.copy()
    mirror[:, :, 0] *= -1
    assert hip_flexion(mirror, "L", direction=-1) == pytest.approx([0, 45, -20], abs=1e-6)


def test_clean_landmarks_scales_and_fills():
    lm, _ = walker(duration_s=3)
    raw = to_pixels(lm, cm_per_px=0.25)
    raw[40:45, L.LEFT_HEEL, 3] = 0.05  # low-visibility dropout -> interpolated
    out = clean_landmarks(raw, FPS, 0.25)
    assert np.isfinite(out[40:45, L.LEFT_HEEL]).all()
    assert np.nanmax(np.abs(out[:, L.LEFT_HIP] - lm[:, L.LEFT_HIP])) < 0.5


def test_end_to_end_from_pixels():
    lm, truth = walker(duration_s=8)
    cal = 0.4
    raw = to_pixels(lm, cm_per_px=cal)
    rng = np.random.default_rng(0)
    raw[:, :, 0:2] += rng.normal(0, 0.6, raw[:, :, 0:2].shape)  # ~0.24 cm jitter
    cm = clean_landmarks(raw, FPS, cal)
    _, _, res = run(cm)
    assert res.summary["step_length_cm_mean"] == pytest.approx(65.0, abs=2.0)
    assert res.summary["gait_speed_m_s"] == pytest.approx(truth["speed_m_s"], rel=0.03)


def test_leg_label_flips_are_corrected():
    from gait_pose.kinematics import fix_leg_swaps
    lm, _ = walker(duration_s=6)
    raw = to_pixels(lm, 0.5)
    flipped = raw.copy()
    bad = list(range(40, 46)) + list(range(100, 103))
    for f in bad:
        for k in ("hip", "knee", "ankle", "heel", "toe"):
            a, b = L.SIDE_INDEX["L"][k], L.SIDE_INDEX["R"][k]
            flipped[f, [a, b]] = flipped[f, [b, a]]
    fixed, n = fix_leg_swaps(flipped)
    assert n == len(bad)
    assert np.allclose(fixed[:, :, :2], raw[:, :, :2], equal_nan=True)


def test_events_near_untracked_frames_are_dropped():
    lm, _ = walker(duration_s=6)
    d = infer_direction(lm)
    all_ev = [e for e in detect_events(lm, FPS, d) if e.kind == "heel_strike"]
    valid = np.ones(lm.shape[0], dtype=bool)
    target = all_ev[2].frame
    valid[target + 1] = False  # pretend a foot left the frame right after this heel strike
    ev = [e for e in detect_events(lm, FPS, d, valid=valid) if e.kind == "heel_strike"]
    assert target not in [e.frame for e in ev]
    assert len(ev) == len(all_ev) - 1


def test_live_speed_masked_outside_valid_frames():
    lm, _ = walker(duration_s=6)
    d, ev, _ = run(lm)
    valid = np.ones(lm.shape[0], dtype=bool)
    valid[:10] = False
    res = compute_metrics(lm, FPS, ev, d, valid=valid)
    assert np.isnan(res.per_frame["speed_m_s"][:10]).all()
    assert np.isfinite(res.per_frame["speed_m_s"][20:-20]).all()
