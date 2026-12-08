"""NumPy-only digital filters and spectra.

* Butterworth low-pass / high-pass / band-pass designs (bilinear transform,
  second-order sections) and zero-lag forward-backward filtering, equivalent
  to SciPy's ``butter(..., output="sos")`` + ``sosfiltfilt``.
* Visibility-weighted gap filling for landmark tracks.
* Welch power spectral density and a short-time spectrogram.

SciPy is not required; the tests compare against it when it is installed.
"""

from __future__ import annotations

import numpy as np

from .sigproc import fill_gaps


# ---------------------------------------------------------------- design ---

def _analog_poles(order: int) -> np.ndarray:
    k = np.arange(order)
    return np.exp(1j * np.pi * (2 * k + order + 1) / (2 * order))  # left half-plane, unit circle


def _zpk_to_sos(z: np.ndarray, p: np.ndarray, gain: float) -> np.ndarray:
    """Pair poles/zeros into second-order sections (conjugate pairs together)."""
    p = list(p)
    z = list(z)
    sos = []
    # complex poles with positive imaginary part, then real ones
    cplx = sorted([q for q in p if q.imag > 1e-12], key=lambda q: -abs(q))
    real = [q for q in p if abs(q.imag) <= 1e-12]
    pairs = [(q, np.conj(q)) for q in cplx]
    for i in range(0, len(real) - 1, 2):
        pairs.append((real[i], real[i + 1]))
    if len(real) % 2:
        pairs.append((real[-1], None))
    zi = 0
    for a, b in pairs:
        if b is None:
            zz = [z[zi]] if zi < len(z) else []
            zi += len(zz)
            den = np.real(np.poly([a]))
            num = np.real(np.poly(zz)) if zz else np.array([1.0])
            den = np.concatenate([den, [0.0]])
            num = np.concatenate([num, np.zeros(3 - num.size)])
        else:
            zz = z[zi:zi + 2]
            zi += len(zz)
            den = np.real(np.poly([a, b]))
            num = np.real(np.poly(zz)) if zz else np.array([1.0, 0.0, 0.0])
            num = np.concatenate([num, np.zeros(3 - num.size)])
        sos.append(np.concatenate([num, den]))
    sos = np.array(sos, dtype=float)
    sos[0, :3] *= gain
    return sos


def _sos_response(sos: np.ndarray, zval: complex) -> complex:
    h = 1.0 + 0j
    for s in sos:
        h *= (s[0] + s[1] / zval + s[2] / zval ** 2) / (s[3] + s[4] / zval + s[5] / zval ** 2)
    return h


def butter_sos(order: int, cutoff_hz: float, fs: float, kind: str = "low") -> np.ndarray:
    """Digital Butterworth filter as second-order sections (bilinear, pre-warped)."""
    nyq = fs / 2.0
    if not 0 < cutoff_hz < nyq:
        raise ValueError(f"cutoff {cutoff_hz} Hz must be between 0 and Nyquist ({nyq:.3f} Hz)")
    order = int(order)
    if order < 1:
        raise ValueError("order must be >= 1")
    wc = 2.0 * fs * np.tan(np.pi * cutoff_hz / fs)  # pre-warped analog cutoff (rad/s)
    pa = _analog_poles(order)
    if kind == "low":
        ps = wc * pa
        zd = -np.ones(order)                    # zeros at Nyquist
        ref = 1.0                                # unity gain at DC
    elif kind == "high":
        ps = wc / pa
        zd = np.ones(order)                     # zeros at DC
        ref = -1.0                               # unity gain at Nyquist
    else:
        raise ValueError("kind must be 'low' or 'high'")
    pd = (2 * fs + ps) / (2 * fs - ps)
    sos = _zpk_to_sos(zd.astype(complex), pd, 1.0)
    g = abs(_sos_response(sos, complex(ref)))
    sos[0, :3] /= g
    return sos


def bandpass_sos(order: int, low_hz: float, high_hz: float, fs: float) -> np.ndarray:
    """Band-pass as a cascade of a Butterworth high-pass (low_hz) and low-pass (high_hz)."""
    if not low_hz < high_hz:
        raise ValueError("low_hz must be below high_hz")
    return np.vstack([butter_sos(order, low_hz, fs, "high"), butter_sos(order, high_hz, fs, "low")])


# ------------------------------------------------------------- filtering ---

def _sos_zi(sos: np.ndarray) -> np.ndarray:
    """Steady-state initial conditions per section for a unit step (like scipy.signal.sosfilt_zi)."""
    zi = np.zeros((sos.shape[0], 2))
    scale = 1.0
    for k, s in enumerate(sos):
        b, a = s[:3] / s[3], s[3:] / s[3]
        # transposed direct form II steady state for constant input 1
        IminusA = np.array([[1.0 + a[1], -1.0], [a[2], 1.0]])
        B = b[1:] - a[1:] * b[0]
        zi[k] = scale * np.linalg.solve(IminusA, B)
        scale *= b.sum() / a.sum()
    return zi


def sosfilt(sos: np.ndarray, x: np.ndarray, zi: np.ndarray | None = None) -> np.ndarray:
    """Filter along axis 0 (x is (n,) or (n, m)); zi is (sections, 2[, m])."""
    x = np.asarray(x, dtype=float)
    squeeze = x.ndim == 1
    y = x.reshape(x.shape[0], -1).copy()
    m = y.shape[1]
    for k, s in enumerate(sos):
        b0, b1, b2, a0, a1, a2 = s
        b0, b1, b2, a1, a2 = b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0
        if zi is None:
            z1 = np.zeros(m)
            z2 = np.zeros(m)
        else:
            zz = np.asarray(zi[k], dtype=float)
            z1 = np.broadcast_to(zz[0], (m,)).astype(float).copy()
            z2 = np.broadcast_to(zz[1], (m,)).astype(float).copy()
        out = np.empty_like(y)
        for i in range(y.shape[0]):
            xi = y[i]
            yi = b0 * xi + z1
            z1 = b1 * xi - a1 * yi + z2
            z2 = b2 * xi - a2 * yi
            out[i] = yi
        y = out
    return y[:, 0] if squeeze else y.reshape(x.shape)


def padlen_for(sos: np.ndarray) -> int:
    ntaps = 2 * sos.shape[0] + 1
    ntaps -= min(int((sos[:, 2] == 0).sum()), int((sos[:, 5] == 0).sum()))
    return 3 * ntaps


def sosfiltfilt(sos: np.ndarray, x: np.ndarray, padlen: int | None = None) -> np.ndarray:
    """Zero-phase forward-backward filtering along axis 0 with odd extension (like scipy)."""
    x = np.asarray(x, dtype=float)
    n = x.shape[0]
    if padlen is None:
        padlen = padlen_for(sos)
    padlen = min(padlen, n - 1)
    if padlen < 1:
        return x.copy()
    left = 2 * x[0] - x[padlen:0:-1]
    right = 2 * x[-1] - x[-2:-padlen - 2:-1]
    ext = np.concatenate([left, x, right], axis=0)
    zi = _sos_zi(sos)
    x0 = ext[0]
    zi_f = zi[:, :, None] * np.atleast_1d(x0)[None, None, :] if ext.ndim > 1 else zi * x0
    y = sosfilt(sos, ext, zi_f if ext.ndim == 1 else zi_f)
    y = y[::-1]
    y0 = y[0]
    zi_b = zi[:, :, None] * np.atleast_1d(y0)[None, None, :] if ext.ndim > 1 else zi * y0
    y = sosfilt(sos, y, zi_b)
    y = y[::-1]
    return y[padlen:padlen + n]


def lowpass(x: np.ndarray, fs: float, cutoff_hz: float, order: int = 4) -> np.ndarray:
    """Zero-lag low-pass Butterworth. ``order`` is the per-pass order (forward-backward doubles it)."""
    return sosfiltfilt(butter_sos(max(1, order), cutoff_hz, fs, "low"), x)


def filter_runs(x: np.ndarray, fn, min_len: int) -> np.ndarray:
    """Apply ``fn`` to each contiguous finite run of a 1-D signal; runs shorter
    than ``min_len`` are left unfiltered. NaNs stay NaN."""
    x = np.asarray(x, dtype=float)
    out = x.copy()
    finite = np.isfinite(x)
    if not finite.any():
        return out
    idx = np.flatnonzero(finite)
    breaks = np.flatnonzero(np.diff(idx) > 1)
    starts = np.concatenate([[idx[0]], idx[breaks + 1]])
    ends = np.concatenate([idx[breaks], [idx[-1]]])
    for s, e in zip(starts, ends):
        if e - s + 1 >= min_len:
            out[s:e + 1] = fn(x[s:e + 1])
    return out


def visibility_weighted_fill(x: np.ndarray, vis: np.ndarray, min_visibility: float = 0.3,
                             good_visibility: float = 0.8, max_gap: int | None = None) -> np.ndarray:
    """Gap filling that trusts each sample according to its visibility score.

    Samples below ``min_visibility`` are dropped and interpolated (gaps up to
    ``max_gap`` samples). Samples between ``min_visibility`` and
    ``good_visibility`` are blended with the value interpolated from the
    well-seen samples around them, with weight
    w = (vis - min) / (good - min); samples at or above ``good_visibility`` are kept as is.
    """
    x = np.asarray(x, dtype=float)
    vis = np.asarray(vis, dtype=float)
    vis = np.where(np.isfinite(vis), vis, 0.0)
    keep = np.isfinite(x) & (vis >= min_visibility)
    base = fill_gaps(np.where(keep, x, np.nan), max_gap)
    good = np.isfinite(x) & (vis >= good_visibility)
    if good_visibility <= min_visibility or good.sum() < 2:
        return base
    ref = fill_gaps(np.where(good, x, np.nan), max_gap)
    w = np.clip((vis - min_visibility) / (good_visibility - min_visibility), 0.0, 1.0)
    out = base.copy()
    m = keep & ~good & np.isfinite(ref)
    out[m] = w[m] * x[m] + (1 - w[m]) * ref[m]
    return out


def safe_cutoff(cutoff_hz: float, fs: float, frac: float = 0.45) -> tuple[float, str | None]:
    """Clamp a cutoff below Nyquist; returns (cutoff, warning or None)."""
    lim = frac * fs
    if cutoff_hz >= lim:
        return lim, (f"cutoff {cutoff_hz:g} Hz is too close to Nyquist ({fs / 2:.2f} Hz at {fs:.2f} fps); "
                     f"using {lim:.2f} Hz")
    return cutoff_hz, None


def smooth_track(x: np.ndarray, vis: np.ndarray | None, fs: float, cutoff_hz: float, order: int = 2,
                 min_visibility: float = 0.3, good_visibility: float = 0.8,
                 max_gap: int | None = None) -> np.ndarray:
    """Visibility-weighted gap fill, then zero-lag Butterworth low-pass per finite run."""
    if vis is None:
        v = fill_gaps(x, max_gap)
    else:
        v = visibility_weighted_fill(x, vis, min_visibility, good_visibility, max_gap)
    sos = butter_sos(order, cutoff_hz, fs, "low")
    pl = padlen_for(sos)
    return filter_runs(v, lambda s: sosfiltfilt(sos, s, padlen=min(pl, s.size - 1)), min_len=max(4, order * 3))


# ---------------------------------------------------------------- spectra ---

def despike(x: np.ndarray, fs: float, window_s: float = 0.5, n_mad: float = 4.0,
            min_jump: float = 0.0) -> tuple[np.ndarray, int]:
    """Remove tracking jumps from a 1-D (N,) or 2-D (N, d) trajectory.

    The residual of each sample is its (Euclidean) distance from the running
    median over ``window_s`` (ends extended by odd reflection so slow drift does
    not bias them). Samples whose residual exceeds max(``n_mad`` scaled MADs of
    all residuals in the signal, ``min_jump``) become NaN (to be gap-filled).
    Using the whole-signal MAD (not a local one) keeps oscillations sampled at
    only a few points per cycle intact. Returns (copy, samples removed).
    """
    x = np.asarray(x, dtype=float).copy()
    one_d = x.ndim == 1
    X = x[:, None] if one_d else x
    n = X.shape[0]
    half = max(1, int(round(window_s * fs / 2)))
    ok = np.isfinite(X).all(axis=1)
    if ok.sum() < 5:
        return x, 0
    med = np.full(X.shape, np.nan)
    idx = np.flatnonzero(ok)
    v = X[idx]
    h = min(half, v.shape[0] - 1)
    ext = np.concatenate([2 * v[0] - v[h:0:-1], v, 2 * v[-1] - v[-2:-h - 2:-1]], axis=0)
    for k in range(v.shape[0]):
        med[idx[k]] = np.median(ext[k:k + 2 * h + 1], axis=0)
    r = np.linalg.norm(X - med, axis=1)
    fr = r[ok]
    c = np.median(fr)
    mad = 1.4826 * np.median(np.abs(fr - c))
    thr = max(c + n_mad * mad, min_jump)
    if thr <= 0:
        return x, 0
    with np.errstate(invalid="ignore"):
        bad = ok & (r > thr)
    X[bad] = np.nan
    return (X[:, 0] if one_d else X), int(bad.sum())


def detrend_linear(x: np.ndarray) -> np.ndarray:
    x = np.asarray(x, dtype=float)
    t = np.arange(x.size, dtype=float)
    if x.size < 2:
        return x - np.nanmean(x) if x.size else x
    c = np.polyfit(t, x, 1)
    return x - np.polyval(c, t)


def welch(x: np.ndarray, fs: float, nperseg: int, overlap: float = 0.5) -> tuple[np.ndarray, np.ndarray]:
    """One-sided Welch PSD (Hann window, per-segment mean removal, density scaling).

    Returns (freqs Hz, psd units^2/Hz); the integral of psd over frequency equals the signal variance.
    """
    x = np.asarray(x, dtype=float)
    n = x.size
    nperseg = int(min(nperseg, n))
    if nperseg < 4:
        raise ValueError("signal too short for a spectrum")
    step = max(1, int(round(nperseg * (1 - overlap))))
    # periodic Hann (as scipy's default 'hann' with sym=False)
    win = 0.5 - 0.5 * np.cos(2 * np.pi * np.arange(nperseg) / nperseg)
    scale = 1.0 / (fs * (win ** 2).sum())
    segs = []
    for s in range(0, n - nperseg + 1, step):
        seg = x[s:s + nperseg]
        seg = seg - seg.mean()
        spec = np.abs(np.fft.rfft(seg * win)) ** 2 * scale
        if nperseg % 2 == 0:
            spec[1:-1] *= 2
        else:
            spec[1:] *= 2
        segs.append(spec)
    freqs = np.fft.rfftfreq(nperseg, 1.0 / fs)
    return freqs, np.mean(segs, axis=0)


def spectrogram(x: np.ndarray, fs: float, nperseg: int, overlap: float = 0.75):
    """Short-time PSD: returns (times s (segment centres), freqs Hz, psd (n_freq, n_times))."""
    x = np.asarray(x, dtype=float)
    nperseg = int(min(nperseg, x.size))
    step = max(1, int(round(nperseg * (1 - overlap))))
    win = 0.5 - 0.5 * np.cos(2 * np.pi * np.arange(nperseg) / nperseg)
    scale = 1.0 / (fs * (win ** 2).sum())
    cols, times = [], []
    for s in range(0, x.size - nperseg + 1, step):
        seg = x[s:s + nperseg]
        seg = seg - seg.mean()
        spec = np.abs(np.fft.rfft(seg * win)) ** 2 * scale
        spec[1:] *= 2
        cols.append(spec)
        times.append((s + nperseg / 2) / fs)
    return np.array(times), np.fft.rfftfreq(nperseg, 1.0 / fs), np.array(cols).T


def band_power(freqs: np.ndarray, psd: np.ndarray, lo: float, hi: float) -> float:
    m = (freqs >= lo) & (freqs <= hi)
    if m.sum() < 1:
        return 0.0
    df = freqs[1] - freqs[0] if freqs.size > 1 else 1.0
    return float(psd[m].sum() * df)


def peak_frequency(freqs: np.ndarray, psd: np.ndarray, lo: float, hi: float,
                   local_max: bool = False) -> float | None:
    """Frequency of the PSD maximum inside [lo, hi], refined by parabolic interpolation.

    With ``local_max`` only true local maxima (higher than both neighbouring
    bins) count, so a spectrum that simply falls off from below the band does not
    report the band edge as its peak; None when there is no local maximum.
    """
    m = np.flatnonzero((freqs >= lo) & (freqs <= hi))
    if m.size == 0 or not np.isfinite(psd[m]).any() or psd[m].max() <= 0:
        return None
    if local_max:
        m = np.array([k for k in m if 0 < k < freqs.size - 1 and psd[k] > psd[k - 1] and psd[k] > psd[k + 1]])
        if m.size == 0:
            return None
    k = m[int(np.argmax(psd[m]))]
    if 0 < k < freqs.size - 1:
        a, b, c = np.log(psd[k - 1] + 1e-300), np.log(psd[k] + 1e-300), np.log(psd[k + 1] + 1e-300)
        den = a - 2 * b + c
        off = 0.5 * (a - c) / den if den != 0 else 0.0
        off = float(np.clip(off, -0.5, 0.5))
        return float(freqs[k] + off * (freqs[1] - freqs[0]))
    return float(freqs[k])
