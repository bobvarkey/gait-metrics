"""Video tremor measurement from hand (or wrist) landmark trajectories.

Numbers only: frequency, amplitude, band power and stability. No diagnostic
labels, tremor-type classification or rating-scale mapping is applied.
"""

from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np

from . import filters as F
from .sigproc import fill_gaps

TREMOR_DEFINITIONS = {
    "tracked_point": "Per hand, the 2D image position of the chosen point (default: centroid of the wrist and the index, middle, ring and little finger knuckles (MCP joints), Hand Landmarker points 0, 5, 9, 13, 17).",
    "preprocessing": "Tracking jumps are removed: samples whose 2D distance from the 0.5 s running median exceeds both 4 scaled MADs (above the median) of all such distances in the run and half the median wrist-to-middle-knuckle length, then gaps up to max_gap_s are linearly interpolated; the longest continuous tracked run is analysed. Each axis is linearly detrended. For amplitude, each axis is then band-pass filtered (zero-lag Butterworth high-pass at band_low_hz and low-pass at band_high_hz).",
    "dominant_frequency_hz": "Frequency of the maximum of the 2D Welch power spectrum (x PSD + y PSD of the detrended, unfiltered signal; Hann window of window_s, 50 % overlap) inside the analysis band that is a true local maximum (higher than both neighbouring bins, so a spectrum falling off from slow voluntary movement does not report the band edge), refined by parabolic interpolation on log power. Empty when there is no in-band peak.",
    "rms_displacement": "Root-mean-square 2D displacement inside the analysis band: square root of the 2D Welch PSD integrated over the band (equals sqrt(mean(x^2 + y^2)) of the in-band motion).",
    "rms_principal_axis": "Same, for the detrended displacement projected on the principal axis (first principal component of the band-passed 2D signal).",
    "rms_displacement_bandpassed_signal": "RMS of the time-domain band-passed 2D signal (what the trace and video show); slightly lower than rms_displacement near the band edges because of the filter roll-off.",
    "amplitude_peak_to_peak": "Sine-equivalent peak-to-peak amplitude along the principal axis: 2 x sqrt(2) x rms_principal_axis (exact for a pure sinusoid).",
    "principal_axis_deg": "Direction of the principal axis in the image, degrees from image horizontal (0 = left-right, 90 = up-down).",
    "band_power_fraction": "Power inside the analysis band divided by the total power above 0 Hz (detrended, unfiltered 2D spectrum).",
    "frequency_stability": "The run is split into windows of window_s with 50 % overlap; each window's dominant in-band frequency (Hann periodogram) is found. Reported: mean, SD and coefficient of variation of those frequencies, and the share of windows within +-1 Hz of the whole-run dominant frequency.",
    "left_right": "Frequency difference = left - right (Hz); amplitude ratio = left / right RMS displacement; symmetry index = |L - R| / ((L + R) / 2) x 100 on RMS displacement.",
    "calibration": "reference: a known length in the hand's plane; hand_length: user-measured wrist-to-middle-knuckle length divided by its median pixel length, per hand; hand_model: MediaPipe hand world landmarks' wrist-to-middle-knuckle length (a model estimate, not a measurement) divided by its pixel length, per hand; none: pixels only.",
}


@dataclass
class HandSignal:
    t: np.ndarray            # (N,) seconds
    xy: np.ndarray           # (N, 2) in units (cm or px), image axes
    unit: str
    coverage: float = 1.0    # fraction of frames with the hand tracked
    extra: dict = field(default_factory=dict)


def longest_run(mask: np.ndarray) -> tuple[int, int]:
    """(start, end_exclusive) of the longest True run."""
    best = (0, 0)
    i, n = 0, mask.size
    while i < n:
        if mask[i]:
            j = i
            while j < n and mask[j]:
                j += 1
            if j - i > best[1] - best[0]:
                best = (i, j)
            i = j
        else:
            i += 1
    return best


def _window_peaks(sig2d: np.ndarray, fs: float, nwin: int, lo: float, hi: float):
    """Dominant in-band frequency and band RMS per 50 %-overlap Hann window."""
    n = sig2d.shape[0]
    step = max(1, nwin // 2)
    win = 0.5 - 0.5 * np.cos(2 * np.pi * np.arange(nwin) / nwin)
    freqs = np.fft.rfftfreq(nwin, 1 / fs)
    out = []
    for s in range(0, n - nwin + 1, step):
        seg = sig2d[s:s + nwin] - sig2d[s:s + nwin].mean(axis=0)
        p = sum(np.abs(np.fft.rfft(seg[:, a] * win)) ** 2 for a in range(sig2d.shape[1]))
        f = F.peak_frequency(freqs, p, lo, hi, local_max=True)
        out.append(((s + nwin / 2) / fs, f))
    return out


def analyse_hand(sig: HandSignal, fs: float, band=(2.0, 15.0), window_s: float = 4.0, order: int = 2) -> dict:
    warnings = []
    lo, hi = band
    nyq = fs / 2.0
    if hi >= 0.9 * nyq:
        new_hi = 0.9 * nyq
        warnings.append(f"Upper band edge {hi:g} Hz is at or above 90 % of the Nyquist frequency ({nyq:.2f} Hz at "
                        f"{fs:.2f} fps); analysis band limited to {new_hi:.2f} Hz. Movement faster than "
                        f"{nyq:.2f} Hz cannot be measured at this frame rate and folds back (aliases) to lower frequencies.")
        hi = new_hi
    if lo >= hi:
        return {"error": f"analysis band {lo:g}-{hi:g} Hz is empty at {fs:.2f} fps", "warnings": warnings}
    xy = sig.xy
    n = xy.shape[0]
    nwin = int(round(window_s * fs))
    if n < max(16, nwin):
        return {"error": f"only {n} usable frames ({n / fs:.1f} s); need at least window_s = {window_s:g} s",
                "warnings": warnings, "frames": int(n)}
    d = np.stack([F.detrend_linear(xy[:, 0]), F.detrend_linear(xy[:, 1])], axis=1)
    freqs, px = F.welch(d[:, 0], fs, nwin)
    _, py = F.welch(d[:, 1], fs, nwin)
    psd = px + py
    peak = F.peak_frequency(freqs, psd, lo, hi, local_max=True)
    total = F.band_power(freqs, psd, freqs[1] if freqs.size > 1 else 0.0, freqs[-1])
    bandp = F.band_power(freqs, psd, lo, hi)
    sos = F.bandpass_sos(order, lo, hi, fs)
    b = np.stack([F.sosfiltfilt(sos, d[:, 0]), F.sosfiltfilt(sos, d[:, 1])], axis=1)
    b0 = b - b.mean(axis=0)
    cov = np.cov(b0.T)
    evals, evecs = np.linalg.eigh(cov)
    axis = evecs[:, int(np.argmax(evals))]
    if axis[0] < 0:
        axis = -axis
    proj = b0 @ axis
    # amplitudes from the in-band spectral power (unaffected by the filter's roll-off near the band edges)
    rms2d = float(np.sqrt(bandp))
    fpp, ppp = F.welch(d @ axis, fs, nwin)
    rms_p = float(np.sqrt(F.band_power(fpp, ppp, lo, hi)))
    rms_filtered = float(np.sqrt(np.mean(np.sum(b0 ** 2, axis=1))))
    ang = float(np.degrees(np.arctan2(-axis[1], axis[0])))  # image y down -> + = up
    ang = (ang + 180.0) % 180.0
    wins = _window_peaks(d, fs, nwin, lo, hi)
    wf = np.array([f for _, f in wins if f is not None], dtype=float)
    stab = {"windows": len(wins), "window_s": window_s,
            "frequency_hz_mean": float(wf.mean()) if wf.size else None,
            "frequency_hz_sd": float(wf.std(ddof=1)) if wf.size > 1 else None,
            "frequency_cv_pct": float(wf.std(ddof=1) / wf.mean() * 100) if wf.size > 1 and wf.mean() else None,
            "windows_within_1hz_of_peak_pct": (float(np.mean(np.abs(wf - peak) <= 1.0) * 100)
                                               if wf.size and peak is not None else None)}
    if len(wins) < 2:
        warnings.append("Fewer than two analysis windows: frequency stability needs a recording at least "
                        f"{1.5 * window_s:g} s long.")
    if peak is not None and peak > 0.8 * nyq:
        warnings.append(f"Dominant frequency {peak:.2f} Hz is close to the Nyquist frequency ({nyq:.2f} Hz); "
                        "a higher frame rate is needed to confirm it.")
    proj_raw = d @ axis
    st, sf, sp = F.spectrogram(proj_raw, fs, nwin, overlap=0.75)
    return {
        "unit": sig.unit,
        "frames_analysed": int(n), "duration_s": n / fs, "coverage_fraction": sig.coverage,
        "band_hz": [lo, hi],
        "frequency_resolution_hz": float(freqs[1] - freqs[0]) if freqs.size > 1 else None,
        "dominant_frequency_hz": peak,
        "rms_displacement": rms2d,
        "rms_principal_axis": rms_p,
        "rms_displacement_bandpassed_signal": rms_filtered,
        "amplitude_peak_to_peak": 2 * np.sqrt(2) * rms_p,
        "principal_axis_deg": ang,
        "band_power_fraction": float(bandp / total) if total > 0 else None,
        "frequency_stability": stab,
        "window_frequencies": [{"t_s": float(t + sig.t[0]), "hz": f} for t, f in wins],
        "warnings": warnings,
        "_plot": {"t": sig.t, "signal": proj, "freqs": freqs, "psd": psd, "peak_hz": peak,
                  "spec_t": st + sig.t[0], "spec_f": sf, "spec": sp, "bandpassed": b0, "axis": axis},
    }


def left_right(lh: dict | None, rh: dict | None) -> dict | None:
    if not lh or not rh or "error" in lh or "error" in rh:
        return None
    fl, fr = lh.get("dominant_frequency_hz"), rh.get("dominant_frequency_hz")
    al, ar = lh.get("rms_displacement"), rh.get("rms_displacement")
    out = {"frequency_difference_hz": (fl - fr) if fl is not None and fr is not None else None,
           "rms_ratio_left_right": (al / ar) if ar else None,
           "rms_symmetry_index_pct": (abs(al - ar) / ((al + ar) / 2) * 100) if (al + ar) else None}
    if lh["unit"] != rh["unit"]:
        out["note"] = "left and right are in different units; ratio not comparable"
        out["rms_ratio_left_right"] = out["rms_symmetry_index_pct"] = None
    return out


def build_signal(px: np.ndarray, fps: float, cm_per_px: float | None, max_gap_s: float = 0.25,
                 t0: float = 0.0, despike_s: float | None = 0.5, despike_mad: float = 4.0,
                 min_jump: float = 0.0) -> HandSignal | None:
    """px (N, 2) image pixels with NaN for untracked frames -> longest gap-filled run in cm (or px).

    Tracking jumps are removed first with filters.despike (``despike_s`` window,
    ``despike_mad`` scaled MADs, at least ``min_jump`` units; None disables it)."""
    px = np.asarray(px, dtype=float)
    cov = float(np.isfinite(px[:, 0]).mean()) if px.size else 0.0
    mg = max(1, int(round(max_gap_s * fps)))
    xr, yr, n_spk = px[:, 0], px[:, 1], 0
    if despike_s:
        clean, n_spk = F.despike(px, fps, despike_s, despike_mad, min_jump)
        xr, yr = clean[:, 0], clean[:, 1]
    x = fill_gaps(xr, mg)
    y = fill_gaps(yr, mg)
    ok = np.isfinite(x) & np.isfinite(y)
    s, e = longest_run(ok)
    if e - s < 2:
        return None
    k = cm_per_px if cm_per_px else 1.0
    xy = np.stack([x[s:e], y[s:e]], axis=1) * k
    t = t0 + np.arange(s, e) / fps
    return HandSignal(t=t, xy=xy, unit="cm" if cm_per_px else "px", coverage=cov,
                      extra={"run_start_frame": int(s), "run_end_frame": int(e), "despiked_frames": n_spk})
