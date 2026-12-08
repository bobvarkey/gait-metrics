"""`gait-pose tremor`: hand video -> per-hand tremor numbers, spectrogram PNG, annotated MP4, JSON, CSV."""

from __future__ import annotations

import csv
import math
import sys
from dataclasses import dataclass
from pathlib import Path

import numpy as np

from . import __version__
from . import calibration as C
from . import hands as Hd
from .tremor import TREMOR_DEFINITIONS, analyse_hand, build_signal, left_right

TREMOR_ASSUMPTIONS = [
    "Fixed camera; the hand moves roughly parallel to the image plane. Motion towards or away from the camera is not measured (2D only).",
    "Amplitude in cm needs a scale in the hand's plane. A reference length or a measured hand length is a calibration; the hand_model scale is a model estimate.",
    "The frame rate limits the highest measurable frequency to half the fps (Nyquist); faster oscillation aliases to a lower frequency. Video compression and motion blur reduce small amplitudes.",
    "Landmark jitter adds broadband noise; very small tremor can be below the tracking noise floor.",
    "Voluntary movement below the band's lower edge is removed by the high-pass filter; in kinetic tasks slow movement still leaks into the band edges.",
    "No diagnostic labels, tremor-type classification, rating-scale scores or cutoffs are applied; values are measurements only.",
]


@dataclass
class TremorOptions:
    video: str
    out_dir: str = "tremor_out"
    task: str = "unspecified"
    source: str = "hand"          # hand | pose
    point: str = "centroid"
    mirrored: bool = False
    ref_points: tuple | None = None
    ref_cm: float | None = None
    hand_length_cm: float | None = None
    hand_model_scale: bool = True
    band_low_hz: float = 2.0
    band_high_hz: float = 15.0
    window_s: float = 4.0
    filter_order: int = 2
    max_gap_s: float = 0.25
    start_s: float = 0.0
    end_s: float | None = None
    model: str | None = None
    write_video: bool = True
    plots: bool = True
    pose_cache: str | None = None
    quiet: bool = False


def _log(opts, msg):
    if not opts.quiet:
        print(msg, file=sys.stderr, flush=True)


def _pose_points(track, point: str):
    """Wrist (15/16) or index (19/20) from Pose Landmarker as a (N, 2, 21, 2)-like layout (index 0 used)."""
    n = track.n
    px = np.full((n, 2, 21, 2), np.nan)
    j = {"wrist": (15, 16), "index_tip": (19, 20)}.get(point, (15, 16))
    for s, idx in enumerate(j):
        ok = track.landmarks_px[:, idx, 3] >= 0.5
        for a in range(2):
            px[:, s, 0, a] = np.where(ok, track.landmarks_px[:, idx, a], np.nan)
    return px


def run_tremor(opts: TremorOptions) -> dict:
    from . import pose as P
    out_dir = Path(opts.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    stem = Path(opts.video).stem
    info = P.probe(opts.video)
    fps = info.fps
    _log(opts, f"[gait-pose tremor] {opts.video}: {info.width}x{info.height} @ {fps:.3f} fps, {info.frame_count} frames")
    world = None
    if opts.source == "hand":
        if opts.pose_cache and Path(opts.pose_cache).exists():
            ht = Hd.load_hands(opts.pose_cache)
        else:
            ht = Hd.extract_hands(info, opts.model, opts.start_s, opts.end_s, opts.mirrored)
            if opts.pose_cache:
                Hd.save_hands(ht, opts.pose_cache)
        px_all, world, frame_size = ht.px, ht.world, ht.frame_size
        model_name = "MediaPipe Hand Landmarker (hand_landmarker.task), VIDEO running mode, 2 hands"
        point = opts.point
    else:
        if opts.pose_cache and Path(opts.pose_cache).exists():
            pt = P.load_track(opts.pose_cache)
        else:
            pt = P.extract(info, opts.model, opts.start_s, opts.end_s)
            if opts.pose_cache:
                P.save_track(pt, opts.pose_cache)
        point = opts.point if opts.point in ("wrist", "index_tip") else "wrist"
        px_all, frame_size = _pose_points(pt, point), pt.frame_size
        model_name = "MediaPipe Pose Landmarker Heavy (wrist/index landmarks)"
    n = px_all.shape[0]
    if n == 0:
        raise RuntimeError("no frames read from video")
    t0 = round(opts.start_s * fps) / fps

    # calibration (per hand)
    cal_info: dict = {}
    scales: dict = {}
    if opts.ref_points is not None:
        if opts.ref_cm is None:
            raise C.CalibrationError("reference points given without their real length in cm")
        cal = C.from_reference(opts.ref_points[0], opts.ref_points[1], opts.ref_cm)
        cal_info = {"method": "reference", **cal.to_dict()}
        scales = {s: cal.cm_per_px for s in Hd.SIDES}
    for j, s in enumerate(Hd.SIDES):
        if s in scales:
            continue
        plen = Hd.median_length(px_all[:, j]) if opts.source == "hand" else None
        if opts.hand_length_cm and plen:
            scales[s] = opts.hand_length_cm / plen
            cal_info.setdefault("method", "hand_length")
            cal_info.setdefault("per_hand", {})[s] = {"wrist_to_middle_mcp_px": plen,
                                                      "wrist_to_middle_mcp_cm": opts.hand_length_cm,
                                                      "cm_per_px": scales[s]}
        elif opts.hand_model_scale and plen and world is not None:
            wlen = Hd.median_length(world[:, j])
            if wlen:
                scales[s] = wlen * 100.0 / plen
                cal_info.setdefault("method", "hand_model")
                cal_info.setdefault("per_hand", {})[s] = {
                    "wrist_to_middle_mcp_px": plen, "wrist_to_middle_mcp_model_cm": wlen * 100.0,
                    "cm_per_px": scales[s],
                    "label": "MODEL ESTIMATE: hand size from MediaPipe hand world landmarks, not a measurement"}
    if not cal_info:
        cal_info = {"method": "none", "note": "no calibration; amplitudes in pixels"}

    hands_out: dict = {}
    plot_data: dict = {}
    pts_px = {}
    for j, s in enumerate(Hd.SIDES):
        pt = Hd.tracked_point(px_all[:, j], point) if opts.source == "hand" else px_all[:, j, 0]
        pts_px[s] = pt
        hl = Hd.median_length(px_all[:, j]) if opts.source == "hand" else None
        sig = build_signal(pt, fps, scales.get(s), opts.max_gap_s, t0, min_jump=0.5 * hl if hl else 0.0)
        if sig is None:
            hands_out[s] = {"error": "hand not tracked", "coverage_fraction": float(np.isfinite(pt[:, 0]).mean())}
            continue
        res = analyse_hand(sig, fps, (opts.band_low_hz, opts.band_high_hz), opts.window_s, opts.filter_order)
        res["cm_per_px"] = scales.get(s)
        res["run_frames"] = [sig.extra["run_start_frame"], sig.extra["run_end_frame"]]
        res["despiked_frames"] = sig.extra["despiked_frames"]
        pd = res.pop("_plot", None)
        if pd is not None:
            plot_data[s] = {**pd, "run": sig.extra}
        hands_out[s] = res
    lr = left_right(hands_out.get("L"), hands_out.get("R"))

    files = {"tremor_json": str(out_dir / f"{stem}_tremor.json"), "tremor_csv": str(out_dir / f"{stem}_tremor.csv")}
    if opts.plots and plot_data:
        try:
            from .plots import plot_tremor
            unit = next((h["unit"] for h in hands_out.values() if "unit" in h), "px")
            files["spectrogram_png"] = plot_tremor(str(out_dir / f"{stem}_tremor_spectrum.png"), plot_data, fps,
                                                   (opts.band_low_hz, min(opts.band_high_hz, 0.45 * fps)), unit,
                                                   f"{stem}: tremor ({opts.task} task)")
        except ImportError:
            _log(opts, "[gait-pose] matplotlib not installed; skipping PNG plots")
    if opts.write_video:
        files["annotated_mp4"] = str(out_dir / f"{stem}_tremor_annotated.mp4")

    report = {
        "tool": f"gait-pose {__version__} tremor",
        "model": model_name,
        "input": {"video": opts.video, "width": info.width, "height": info.height, "fps": fps,
                  "frames_in_file": info.frame_count, "clip_start_s": t0, "clip_frames": n,
                  "nyquist_hz": fps / 2},
        "task": opts.task,
        "settings": {"source": opts.source, "point": point, "mirrored": opts.mirrored,
                     "band_hz": [opts.band_low_hz, opts.band_high_hz], "window_s": opts.window_s,
                     "butterworth_order_per_pass": opts.filter_order, "max_gap_s": opts.max_gap_s},
        "calibration": cal_info,
        "hands": hands_out,
        "left_right": lr,
        "definitions": TREMOR_DEFINITIONS,
        "assumptions": TREMOR_ASSUMPTIONS,
        "outputs": files,
    }
    from .outputs import write_json
    write_json(files["tremor_json"], report)
    _write_csv(files["tremor_csv"], pts_px, plot_data, scales, n, fps, t0)
    if opts.write_video:
        _render(opts, info, px_all, pts_px, plot_data, hands_out, files["annotated_mp4"], n, fps, t0,
                opts.source == "hand")
    _log(opts, f"[gait-pose tremor] wrote {', '.join(files.values())}")
    return report


def _write_csv(path, pts_px, plot_data, scales, n, fps, t0):
    cols = ["frame", "time_s"]
    for s in Hd.SIDES:
        cols += [f"{s}_x_px", f"{s}_y_px", f"{s}_x_cal", f"{s}_y_cal", f"{s}_bandpassed_principal"]
    bp = {}
    for s, pd in plot_data.items():
        arr = np.full(n, np.nan)
        a, b = pd["run"]["run_start_frame"], pd["run"]["run_end_frame"]
        arr[a:b] = pd["signal"]
        bp[s] = arr

    def f(v, nd=4):
        v = float(v)
        return "" if not math.isfinite(v) else f"{v:.{nd}f}"

    with open(path, "w", newline="", encoding="utf-8") as fh:
        w = csv.writer(fh)
        w.writerow(cols)
        for i in range(n):
            row = [i, f(t0 + i / fps)]
            for s in Hd.SIDES:
                p = pts_px[s][i]
                k = scales.get(s) or 1.0
                row += [f(p[0], 2), f(p[1], 2), f(p[0] * k), f(p[1] * k), f(bp[s][i]) if s in bp else ""]
            w.writerow(row)


SIDE_BGR = {"L": (223, 111, 47), "R": (59, 67, 217)}


def _render(opts, info, px_all, pts_px, plot_data, hands_out, out_path, n, fps, t0, draw_hand):
    import cv2

    from .encode import FfmpegWriter
    from .pose import iter_frames
    W, H = info.width, info.height
    panel_h = max(120, H // 4)
    writer = FfmpegWriter(out_path, W, H + panel_h, fps, audio_src=opts.video, start_s=t0, duration_s=n / fps)
    trail = max(2, int(round(1.0 * fps)))
    span = int(round(5.0 * fps))
    sig_full = {}
    for s, pd in plot_data.items():
        arr = np.full(n, np.nan)
        a, b = pd["run"]["run_start_frame"], pd["run"]["run_end_frame"]
        arr[a:b] = pd["signal"]
        sig_full[s] = arr
    wins = {s: hands_out[s].get("window_frequencies", []) for s in hands_out}
    fs = max(0.45, min(W, H) / 900)
    th = max(1, int(round(fs * 2)))
    try:
        for k, _, frame in iter_frames(opts.video, fps, opts.start_s, opts.end_s):
            if k >= n:
                break
            img = frame.copy()
            for j, s in enumerate(Hd.SIDES):
                col = SIDE_BGR[s]
                if draw_hand and np.isfinite(px_all[k, j, 0, 0]):
                    pts = px_all[k, j]
                    for a, b in Hd.HAND_CONNECTIONS:
                        cv2.line(img, tuple(int(v) for v in pts[a]), tuple(int(v) for v in pts[b]), col, th, cv2.LINE_AA)
                    for p in pts:
                        cv2.circle(img, (int(p[0]), int(p[1])), th + 1, (255, 255, 255), -1, cv2.LINE_AA)
                tr = pts_px[s][max(0, k - trail):k + 1]
                tr = tr[np.isfinite(tr[:, 0])]
                if tr.shape[0] >= 2:
                    cv2.polylines(img, [tr.astype(np.int32).reshape(-1, 1, 2)], False, (0, 255, 255), th, cv2.LINE_AA)
                if np.isfinite(pts_px[s][k, 0]):
                    c = pts_px[s][k]
                    cv2.drawMarker(img, (int(c[0]), int(c[1])), (0, 255, 255), cv2.MARKER_CROSS, 18 * th, th, cv2.LINE_AA)
            panel = np.full((panel_h, W, 3), 24, np.uint8)
            lines = [f"Time {k / fps:5.1f} s   task: {opts.task}"]
            for s in Hd.SIDES:
                h = hands_out.get(s, {})
                name = "Left" if s == "L" else "Right"
                if "error" in h:
                    lines.append(f"{name}: {h['error']}")
                    continue
                t_now = t0 + k / fps
                wf = [w["hz"] for w in wins.get(s, []) if w["hz"] is not None and abs(w["t_s"] - t_now) <= opts.window_s / 2]
                live = f"{wf[0]:.1f} Hz" if wf else "--"
                lines.append(f"{name}: window {live} | whole clip {h['dominant_frequency_hz'] or 0:.2f} Hz, "
                             f"RMS {h['rms_displacement']:.2f} {h['unit']}")
            for i, ln in enumerate(lines):
                cv2.putText(panel, ln, (10, int(24 * fs) * (i + 1)), cv2.FONT_HERSHEY_SIMPLEX, fs * 0.8,
                            (230, 230, 230), max(1, th - 1), cv2.LINE_AA)
            # scrolling traces
            top = int(24 * fs) * len(lines) + 8
            ph = panel_h - top - 6
            if ph > 20:
                lo = max(0, k - span)
                for s, arr in sig_full.items():
                    seg = arr[lo:k + 1]
                    if np.isfinite(seg).sum() < 2:
                        continue
                    amp = np.nanmax(np.abs(arr)) or 1.0
                    xs = np.linspace(0, W - 1, span + 1)[-seg.size:]
                    ys = top + ph / 2 - seg / amp * (ph / 2 - 2)
                    ok = np.isfinite(ys)
                    pts = np.stack([xs[ok], ys[ok]], axis=1).astype(np.int32).reshape(-1, 1, 2)
                    cv2.polylines(panel, [pts], False, SIDE_BGR[s], th, cv2.LINE_AA)
            writer.write(np.vstack([img, panel]))
    finally:
        writer.close()
