import numpy as np
import pytest

from gait_pose.sigproc import derivative, fill_gaps, find_peaks, moving_average, savgol


def test_fill_gaps_respects_max_gap():
    x = np.array([0, np.nan, 2, np.nan, np.nan, np.nan, 6.0])
    out = fill_gaps(x, max_gap=1)
    assert out[1] == pytest.approx(1)
    assert np.isnan(out[3:6]).all()
    assert fill_gaps(x)[4] == pytest.approx(4)


def test_savgol_preserves_quadratic():
    t = np.linspace(-1, 1, 41)
    y = 3 * t ** 2 - t + 2
    assert savgol(y, 9, 2)[5:-5] == pytest.approx(y[5:-5])


def test_moving_average_and_derivative():
    assert moving_average(np.array([1, 2, 3, 4, 5.0]), 3)[2] == pytest.approx(3)
    x = 2.5 * np.arange(10.0)
    assert derivative(x, 30) == pytest.approx(np.full(10, 75.0))


def test_find_peaks_distance_and_prominence():
    t = np.arange(300) / 30
    x = np.sin(2 * np.pi * t) + 0.05 * np.sin(2 * np.pi * 9 * t)
    p = find_peaks(x, min_distance=15, min_prominence=0.5)
    assert len(p) == 10
    assert np.allclose(np.diff(p), 30, atol=2)
    assert len(find_peaks(np.zeros(20))) == 0


def test_fill_gaps_never_extrapolates_edges():
    x = np.array([np.nan, np.nan, 1.0, 2.0, np.nan])
    out = fill_gaps(x)
    assert np.isnan(out[[0, 1, 4]]).all()
