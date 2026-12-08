"""Small NumPy-only signal helpers: gap filling, smoothing, derivatives, peaks."""

from __future__ import annotations

import numpy as np


def fill_gaps(x: np.ndarray, max_gap: int | None = None) -> np.ndarray:
    """Linearly interpolate interior NaN runs of at most ``max_gap`` samples
    (any length when None). Leading/trailing NaNs are never extrapolated."""
    x = np.asarray(x, dtype=float).copy()
    n = x.size
    valid = np.isfinite(x)
    if valid.sum() < 2 or valid.all():
        return x
    idx = np.arange(n)
    filled = np.interp(idx, idx[valid], x[valid])
    first, last = np.flatnonzero(valid)[[0, -1]]
    out = x.copy()
    i = first
    while i <= last:
        if valid[i]:
            i += 1
            continue
        j = i
        while j <= last and not valid[j]:
            j += 1
        if max_gap is None or (j - i) <= max_gap:
            out[i:j] = filled[i:j]
        i = j
    return out


def savgol_coeffs(window: int, order: int) -> np.ndarray:
    """Savitzky-Golay smoothing coefficients (centre point, derivative 0)."""
    if window % 2 == 0 or window < 1:
        raise ValueError("window must be a positive odd integer")
    if order >= window:
        raise ValueError("order must be less than window")
    half = window // 2
    k = np.arange(-half, half + 1, dtype=float)
    A = np.vander(k, order + 1, increasing=True)
    return np.linalg.pinv(A)[0]


def savgol(x: np.ndarray, window: int, order: int = 2) -> np.ndarray:
    """Savitzky-Golay smoothing; edges use a polynomial fit to the end windows."""
    x = np.asarray(x, dtype=float)
    n = x.size
    if n == 0:
        return x.copy()
    window = int(window)
    if window % 2 == 0:
        window += 1
    if window > n:
        window = n if n % 2 == 1 else n - 1
    if window <= order or window < 3:
        return x.copy()
    c = savgol_coeffs(window, order)
    half = window // 2
    out = np.convolve(x, c[::-1], mode="same")
    # edges: evaluate a polynomial fitted to the first / last window (like scipy mode="interp")
    k = np.arange(window, dtype=float)
    for seg, sl in ((x[:window], slice(0, half)), (x[-window:], slice(n - half, n))):
        if np.isfinite(seg).all():
            coef = np.polyfit(k, seg, order)
            vals = np.polyval(coef, k)
            out[sl] = vals[:half] if sl.start == 0 else vals[-half:]
        else:
            out[sl] = x[sl]
    return out


def moving_average(x: np.ndarray, window: int) -> np.ndarray:
    """Centred moving average that ignores NaNs (NaN only where the window is all NaN)."""
    x = np.asarray(x, dtype=float)
    window = max(1, int(window))
    if window == 1 or x.size == 0:
        return x.copy()
    half = window // 2
    valid = np.isfinite(x)
    vals = np.where(valid, x, 0.0)
    ker = np.ones(2 * half + 1)
    s = np.convolve(np.pad(vals, half), ker, mode="valid")
    c = np.convolve(np.pad(valid.astype(float), half), ker, mode="valid")
    with np.errstate(invalid="ignore", divide="ignore"):
        out = s / c
    out[c == 0] = np.nan
    return out


def derivative(x: np.ndarray, fps: float) -> np.ndarray:
    """Central-difference time derivative (units of x per second)."""
    x = np.asarray(x, dtype=float)
    if x.size < 2:
        return np.zeros_like(x)
    return np.gradient(x) * float(fps)


def find_peaks(x: np.ndarray, min_distance: int = 1, min_prominence: float = 0.0) -> np.ndarray:
    """Indices of local maxima filtered by prominence and minimum spacing.

    Prominence follows the usual definition: peak height minus the higher of the
    two lowest points reached before meeting a higher sample on each side.
    Among peaks closer than ``min_distance`` samples, the higher one is kept.
    """
    x = np.asarray(x, dtype=float)
    n = x.size
    if n < 3:
        return np.array([], dtype=int)
    xs = np.where(np.isfinite(x), x, -np.inf)
    cand = []
    i = 1
    while i < n - 1:
        if xs[i] > xs[i - 1]:
            j = i
            while j + 1 < n and xs[j + 1] == xs[i]:
                j += 1
            if j + 1 < n and xs[j + 1] < xs[i]:
                cand.append((i + j) // 2)
            i = j + 1
        else:
            i += 1
    peaks = []
    for p in cand:
        h = x[p]
        left_min = h
        k = p - 1
        while k >= 0 and not (np.isfinite(x[k]) and x[k] > h):
            if np.isfinite(x[k]):
                left_min = min(left_min, x[k])
            k -= 1
        right_min = h
        k = p + 1
        while k < n and not (np.isfinite(x[k]) and x[k] > h):
            if np.isfinite(x[k]):
                right_min = min(right_min, x[k])
            k += 1
        prom = h - max(left_min, right_min)
        if prom >= min_prominence:
            peaks.append(p)
    if not peaks or min_distance <= 1:
        return np.array(peaks, dtype=int)
    order = sorted(peaks, key=lambda p: -x[p])
    keep: list[int] = []
    for p in order:
        if all(abs(p - q) >= min_distance for q in keep):
            keep.append(p)
    return np.array(sorted(keep), dtype=int)
