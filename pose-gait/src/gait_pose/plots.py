"""PNG plots (matplotlib, Agg backend). Imported lazily so the core needs only NumPy."""

from __future__ import annotations

import numpy as np

SIDE_COLOURS = {"L": "#2f6fdf", "R": "#d9433b"}
LABELS = {"hip_flexion": "Hip flexion (+) / extension (-)", "knee_flexion": "Knee flexion",
          "ankle_dorsiflexion": "Ankle dorsiflexion (+) / plantarflexion (-)"}


def _plt():
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    return plt


def plot_cycles(path: str, cycle_sets: dict[str, dict], title: str = "") -> str:
    """cycle_sets: column label -> output of joint_kinematics.gait_cycles (e.g. {"3D world": .., "2D image": ..})."""
    plt = _plt()
    keys = list(LABELS)
    cols = list(cycle_sets)
    fig, axes = plt.subplots(len(keys), len(cols), figsize=(5.2 * len(cols), 9.5), squeeze=False, sharex=True)
    for c, label in enumerate(cols):
        cs = cycle_sets[label]
        pct = np.asarray(cs["percent"])
        for r, k in enumerate(keys):
            ax = axes[r][c]
            for side, sd in cs["sides"].items():
                if k not in sd["mean"]:
                    continue
                m = np.asarray(sd["mean"][k])
                s = np.asarray(sd["sd"][k])
                col = SIDE_COLOURS[side]
                ax.plot(pct, m, color=col, lw=2, label=f"{'Left' if side == 'L' else 'Right'} (n={sd['summary'][k]['n_cycles']})")
                ax.fill_between(pct, m - s, m + s, color=col, alpha=0.18, lw=0)
                if sd.get("stance_pct_mean"):
                    ax.axvline(sd["stance_pct_mean"], color=col, ls=":", lw=1)
            ax.axhline(0, color="#888", lw=0.6)
            ax.set_ylabel(f"{LABELS[k]} (deg)", fontsize=8)
            ax.grid(alpha=0.25)
            if r == 0:
                ax.set_title(label)
                ax.legend(fontsize=8, loc="best")
            if r == len(keys) - 1:
                ax.set_xlabel("Gait cycle (%), heel strike to heel strike")
    fig.suptitle(title + "\nmean ± SD per side; dotted line = mean toe-off", fontsize=10)
    fig.tight_layout()
    fig.savefig(path, dpi=130)
    plt.close(fig)
    return path


def plot_series(path: str, t: np.ndarray, series: dict[str, np.ndarray], title: str = "") -> str:
    plt = _plt()
    fig, axes = plt.subplots(len(series), 1, figsize=(10, 2.0 * len(series) + 0.6), squeeze=False, sharex=True)
    for ax, (k, v) in zip(axes[:, 0], series.items()):
        ax.plot(t, v, lw=1.4, color="#333")
        ax.set_ylabel(k.replace("_", " ") + " (deg)", fontsize=8)
        ax.grid(alpha=0.25)
    axes[-1, 0].set_xlabel("Time (s)")
    fig.suptitle(title, fontsize=10)
    fig.tight_layout()
    fig.savefig(path, dpi=120)
    plt.close(fig)
    return path


def plot_tremor(path: str, hands: dict, fs: float, band: tuple[float, float], unit: str, title: str = "") -> str:
    """hands: side -> dict(t, signal (principal axis, band-passed), freqs, psd, spec_t, spec_f, spec)."""
    plt = _plt()
    sides = [s for s in ("L", "R") if s in hands]
    fig, axes = plt.subplots(3, max(1, len(sides)), figsize=(6.2 * max(1, len(sides)), 9), squeeze=False)
    for c, s in enumerate(sides):
        h = hands[s]
        name = "Left hand" if s == "L" else "Right hand"
        ax = axes[0][c]
        ax.plot(h["t"], h["signal"], lw=0.9, color=SIDE_COLOURS[s])
        ax.set_title(f"{name}: band-passed displacement ({band[0]:g}-{band[1]:g} Hz)", fontsize=9)
        ax.set_xlabel("Time (s)")
        ax.set_ylabel(f"Displacement ({unit})")
        ax.grid(alpha=0.25)
        ax = axes[1][c]
        ax.semilogy(h["freqs"], np.maximum(h["psd"], 1e-12), color=SIDE_COLOURS[s])
        ax.axvspan(band[0], band[1], color="#999", alpha=0.12)
        if h.get("peak_hz"):
            ax.axvline(h["peak_hz"], color="k", ls="--", lw=0.8)
            ax.text(h["peak_hz"], ax.get_ylim()[1], f" {h['peak_hz']:.2f} Hz", va="top", fontsize=8)
        ax.set_xlim(0, fs / 2)
        ax.set_xlabel("Frequency (Hz)")
        ax.set_ylabel(f"PSD ({unit}²/Hz)")
        ax.set_title("Welch power spectrum (detrended, before band-pass)", fontsize=9)
        ax.grid(alpha=0.25)
        ax = axes[2][c]
        if h.get("spec") is not None and np.size(h["spec"]):
            db = 10 * np.log10(np.maximum(h["spec"], 1e-12))
            ax.pcolormesh(h["spec_t"], h["spec_f"], db, shading="auto", cmap="magma",
                          vmin=np.percentile(db, 5), vmax=db.max())
        ax.set_ylim(0, min(fs / 2, band[1] + 5))
        ax.set_xlabel("Time (s)")
        ax.set_ylabel("Frequency (Hz)")
        ax.set_title("Spectrogram (dB)", fontsize=9)
    fig.suptitle(title, fontsize=10)
    fig.tight_layout()
    fig.savefig(path, dpi=120)
    plt.close(fig)
    return path
