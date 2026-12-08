import numpy as np
import pytest

from gait_pose.hands import handedness_side, track_hands
from gait_pose.tremor import analyse_hand, build_signal, left_right


def sine_track(f_hz, amp_px, fs=60.0, seconds=12.0, angle_deg=90.0, noise_px=0.2, drift=True, seed=0):
    rng = np.random.default_rng(seed)
    t = np.arange(int(seconds * fs)) / fs
    d = amp_px * np.sin(2 * np.pi * f_hz * t)
    x = 300 + d * np.cos(np.radians(angle_deg)) + rng.normal(0, noise_px, t.size)
    y = 200 - d * np.sin(np.radians(angle_deg)) + rng.normal(0, noise_px, t.size)
    if drift:  # slow voluntary drift, below the band
        x += 15 * np.sin(2 * np.pi * 0.2 * t)
    return np.stack([x, y], axis=1)


@pytest.mark.parametrize("f_hz,amp_px,angle", [(4.5, 8.0, 90.0), (6.0, 4.0, 0.0), (9.5, 3.0, 45.0)])
def test_known_sine_frequency_and_amplitude(f_hz, amp_px, angle):
    fs = 60.0
    cm_per_px = 0.05
    sig = build_signal(sine_track(f_hz, amp_px, fs, angle_deg=angle), fs, cm_per_px)
    r = analyse_hand(sig, fs)
    assert r["unit"] == "cm"
    assert r["dominant_frequency_hz"] == pytest.approx(f_hz, abs=0.05)
    amp_cm = amp_px * cm_per_px
    assert r["amplitude_peak_to_peak"] == pytest.approx(2 * amp_cm, rel=0.05)
    assert r["rms_displacement"] == pytest.approx(amp_cm / np.sqrt(2), rel=0.06)
    assert abs(((r["principal_axis_deg"] - angle + 90) % 180) - 90) < 3
    assert 0 < r["band_power_fraction"] < 1  # slow drift carries most of the total power here
    clean = analyse_hand(build_signal(sine_track(f_hz, amp_px, fs, angle_deg=angle, drift=False), fs, cm_per_px), fs)
    assert clean["band_power_fraction"] > 0.9
    st = r["frequency_stability"]
    assert st["windows"] >= 4 and st["frequency_hz_sd"] < 0.1
    assert st["windows_within_1hz_of_peak_pct"] == 100.0
    assert not r["warnings"]


def test_nyquist_warning_and_band_limit():
    fs = 20.0  # Nyquist 10 Hz < 15 Hz band edge
    sig = build_signal(sine_track(5.0, 5.0, fs), fs, None)
    r = analyse_hand(sig, fs)
    assert r["unit"] == "px"
    assert r["band_hz"][1] == pytest.approx(9.0)
    assert any("Nyquist" in w for w in r["warnings"])
    assert r["dominant_frequency_hz"] == pytest.approx(5.0, abs=0.05)


def test_gaps_jumps_and_short_runs():
    fs = 60.0
    xy = sine_track(5.0, 6.0, fs)
    xy[100:105] = np.nan          # short gap, filled
    xy[300] += 400                # tracking jump, removed
    sig = build_signal(xy, fs, 0.05)
    assert sig.extra["despiked_frames"] == 1
    assert build_signal(sine_track(5.0, 6.0, 20.0), 20.0, 0.05).extra["despiked_frames"] == 0
    r = analyse_hand(sig, fs)
    assert r["dominant_frequency_hz"] == pytest.approx(5.0, abs=0.05)
    assert r["amplitude_peak_to_peak"] == pytest.approx(0.6, rel=0.06)
    short = build_signal(xy[:120], fs, 0.05)
    assert "error" in analyse_hand(short, fs)


def test_frequency_drift_shows_in_stability():
    fs = 60.0
    t = np.arange(int(16 * fs)) / fs
    f_inst = np.where(t < 8, 5.0, 7.0)
    ph = 2 * np.pi * np.cumsum(f_inst) / fs
    xy = np.stack([300 + 5 * np.sin(ph), np.full(t.size, 200.0)], axis=1)
    r = analyse_hand(build_signal(xy, fs, 0.05), fs)
    st = r["frequency_stability"]
    assert st["frequency_hz_sd"] > 0.5
    assert st["windows_within_1hz_of_peak_pct"] < 100


def test_left_right_comparison():
    fs = 60.0
    a = analyse_hand(build_signal(sine_track(5.0, 8.0, fs), fs, 0.05), fs)
    b = analyse_hand(build_signal(sine_track(6.0, 4.0, fs, seed=1), fs, 0.05), fs)
    lr = left_right(a, b)
    assert lr["frequency_difference_hz"] == pytest.approx(-1.0, abs=0.1)
    assert lr["rms_ratio_left_right"] == pytest.approx(2.0, rel=0.08)


def test_no_diagnostic_labels_in_output():
    fs = 60.0
    r = analyse_hand(build_signal(sine_track(5.0, 8.0, fs), fs, 0.05), fs)
    text = repr({k: v for k, v in r.items() if k != "_plot"}).lower()
    for word in ("parkinson", "essential", "updrs", "physiological", "dystoni", "diagnos"):
        assert word not in text


def test_handedness_mirror_swap():
    assert handedness_side("Left", mirrored=True) == "L"
    assert handedness_side("Left", mirrored=False) == "R"


def _hand_at(cx, cy, size=40.0):
    pts = np.zeros((21, 2))
    pts[:, 0] = cx
    pts[:, 1] = cy
    pts[0] = (cx, cy + size / 2)
    pts[9] = (cx, cy - size / 2)
    return pts


def test_track_hands_keeps_identity_when_labels_flip():
    n = 60
    det_px = np.full((n, 2, 21, 2), np.nan)
    det_side = np.full((n, 2), np.nan)
    for i in range(n):
        a, b = _hand_at(100 + np.sin(i), 200), _hand_at(500, 200 + np.sin(i))
        order = (a, b) if i % 3 else (b, a)          # detection order changes
        det_px[i, 0], det_px[i, 1] = order
        lab_a = 0 if i % 7 else 1                     # label for hand a flips now and then
        det_side[i, 0], det_side[i, 1] = (lab_a, 1 - lab_a) if i % 3 else (1 - lab_a, lab_a)
    tr = track_hands(det_px, np.full((n, 2, 21, 3), np.nan), det_side, np.ones((n, 2)), (640, 480))
    cx = tr.px[:, :, 9, 0]
    assert np.all(np.abs(cx[:, 0] - 100) < 5)   # track L stays on hand a (labelled L most of the time)
    assert np.all(np.abs(cx[:, 1] - 500) < 5)
