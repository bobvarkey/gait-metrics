import numpy as np
import pytest

from gait_pose import filters as F


def _resp(sos, f, fs):
    return abs(F._sos_response(sos, np.exp(1j * 2 * np.pi * f / fs)))


@pytest.mark.parametrize("order", [1, 2, 3, 4])
def test_butterworth_lowpass_gain(order):
    fs, fc = 30.0, 6.0
    sos = F.butter_sos(order, fc, fs, "low")
    assert _resp(sos, 1e-6, fs) == pytest.approx(1.0, abs=1e-9)
    assert _resp(sos, fc, fs) == pytest.approx(1 / np.sqrt(2), abs=1e-6)  # -3 dB at the cutoff
    assert _resp(sos, 14.0, fs) < _resp(sos, 9.0, fs) < 1 / np.sqrt(2)


def test_butterworth_highpass_gain():
    fs = 60.0
    sos = F.butter_sos(2, 2.0, fs, "high")
    assert _resp(sos, 2.0, fs) == pytest.approx(1 / np.sqrt(2), abs=1e-6)
    assert _resp(sos, 29.9, fs) == pytest.approx(1.0, abs=1e-3)
    assert _resp(sos, 0.2, fs) < 0.02


def test_filtfilt_zero_lag_and_passes_slow_signal():
    fs = 60.0
    t = np.arange(600) / fs
    slow = np.sin(2 * np.pi * 1.0 * t)
    noise = 0.3 * np.sin(2 * np.pi * 20.0 * t)
    y = F.lowpass(slow + noise, fs, 6.0, order=2)
    inner = slice(30, -30)
    assert np.abs(y[inner] - slow[inner]).max() < 0.03
    # zero phase: peak of cross-correlation at lag 0
    xc = [np.dot(np.roll(y, k)[inner], slow[inner]) for k in range(-5, 6)]
    assert int(np.argmax(xc)) - 5 == 0


def test_filtfilt_2d_matches_columns():
    rng = np.random.default_rng(1)
    x = np.cumsum(rng.normal(size=(300, 3)), axis=0)
    sos = F.butter_sos(2, 5.0, 30.0)
    both = F.sosfiltfilt(sos, x)
    for j in range(3):
        assert np.allclose(both[:, j], F.sosfiltfilt(sos, x[:, j]))


def test_matches_scipy_when_available():
    ss = pytest.importorskip("scipy.signal")
    rng = np.random.default_rng(2)
    x = np.cumsum(rng.normal(size=400))
    for kind, order, fc, fs in [("low", 2, 6, 30), ("low", 4, 6, 23.976), ("high", 3, 2, 60)]:
        ours = F.sosfiltfilt(F.butter_sos(order, fc, fs, kind), x)
        ref = ss.sosfiltfilt(ss.butter(order, fc, kind, fs=fs, output="sos"), x)
        assert np.allclose(ours, ref, atol=1e-9)
    f1, p1 = F.welch(x, 30.0, 128)
    f2, p2 = ss.welch(x, 30.0, nperseg=128)
    assert np.allclose(p1, p2, rtol=1e-9, atol=1e-12)


def test_visibility_weighted_fill():
    x = np.array([0.0, 1.0, 2.0, 30.0, 4.0, 5.0, 60.0, 7.0])
    vis = np.array([0.9, 0.9, 0.9, 0.55, 0.9, 0.9, 0.1, 0.9])
    out = F.visibility_weighted_fill(x, vis, 0.3, 0.8)
    assert out[6] == pytest.approx(6.0)        # dropped and interpolated
    assert out[3] == pytest.approx(0.5 * 30.0 + 0.5 * 3.0)  # half-trusted, blended with neighbours
    assert out[0] == 0.0 and out[7] == 7.0


def test_smooth_track_handles_gaps():
    fs = 30.0
    t = np.arange(150) / fs
    x = np.sin(2 * np.pi * t)
    x[73:78] = np.nan  # gap around a zero crossing (t = 2.5 s)
    vis = np.where(np.isfinite(x), 0.95, 0.0)
    y = F.smooth_track(x, vis, fs, 6.0, max_gap=10)
    assert np.isfinite(y).all()
    assert np.abs(y[75] - np.sin(2 * np.pi * t[75])) < 0.05


def test_welch_peak_and_power():
    fs = 50.0
    t = np.arange(int(20 * fs)) / fs
    a = 2.0
    x = a * np.sin(2 * np.pi * 6.3 * t)
    f, p = F.welch(x, fs, int(4 * fs))
    assert F.peak_frequency(f, p, 2, 15) == pytest.approx(6.3, abs=0.03)
    assert F.band_power(f, p, 2, 15) == pytest.approx(a ** 2 / 2, rel=0.02)


def test_peak_frequency_local_max_ignores_band_edge():
    f = np.linspace(0, 10, 41)
    p = np.exp(-f)  # monotonically falling
    assert F.peak_frequency(f, p, 2, 8) == pytest.approx(2.0)
    assert F.peak_frequency(f, p, 2, 8, local_max=True) is None


def test_despike_removes_jumps_only():
    fs = 50.0
    t = np.arange(500) / fs
    x = np.sin(2 * np.pi * 6 * t)
    x[200] += 40
    y, n = F.despike(x, fs)
    drift = 5 * np.sin(2 * np.pi * 0.2 * t) + np.random.default_rng(0).normal(0, 0.01, t.size)
    assert F.despike(drift, fs, min_jump=1.0)[1] == 0
    assert F.despike(np.sin(2 * np.pi * 5 * np.arange(200) / 20.0), 20.0)[1] == 0  # 4 samples per cycle
    assert n == 1 and np.isnan(y[200])
    assert np.isfinite(np.delete(y, 200)).all()
