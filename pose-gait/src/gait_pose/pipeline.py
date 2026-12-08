"""End-to-end: pose extraction -> calibration -> events -> metrics -> annotated MP4 + JSON + CSV."""

from __future__ import annotations

import sys
from dataclasses import dataclass
from pathlib import Path

import numpy as np

from . import __version__
from . import calibration as C
from . import landmarks as L
from .events import detect_events
from .kin_report import analyse as kin_analyse
from .kinematics import clean_landmarks, fix_leg_swaps, infer_direction, tracked_in_frame, trunk_in_frame
from .filters import safe_cutoff
from .metrics import DEFINITIONS, compute_metrics

ASSUMPTIONS = [
    "Camera is fixed (no panning or zoom) for the whole clip.",
    "Side (sagittal) view: the subject walks across the frame, parallel to the image plane, at a roughly constant distance from the camera.",
    "One centimetre scale applies to the whole walking plane; a reference length must lie in that plane (same depth as the subject).",
    "Height calibration uses the segmentation-outline height (90th percentile over frames where the whole outline is inside the frame) as the subject's standing height; posture, footwear and hair change this slightly.",
    "metrics.joint_angles are 2D projections in the image plane; kinematics.angles_3d use MediaPipe's single-camera 3D world landmarks, which are model estimates (depth is the least reliable axis), not OpenCap or OpenSim inverse-kinematics output. The leg further from the camera is partly occluded and its landmarks are less reliable.",
    "Left/right leg labels are made temporally consistent (label flips corrected); the side names follow the pose model's majority labelling.",
    "Live speed, knee angles and gait events are only reported for frames where every leg landmark is tracked inside the frame; hip angles additionally need both shoulders in view.",
    "Constant frame rate is assumed; timing resolution is one frame.",
    "No clinical normal ranges or cutoffs are applied; values are measurements only.",
]


@dataclass
class Options:
    video: str
    out_dir: str = "gait_out"
    mode: str = "overground"
    ref_points: tuple | None = None
    ref_cm: float | None = None
    height_cm: float | None = None
    calib_config: str | None = None
    direction: str = "auto"
    start_s: float = 0.0
    end_s: float | None = None
    model: str | None = None
    min_visibility: float = 0.3
    smooth_s: float = 0.15
    speed_window_s: float = 0.5
    min_stride_s: float = 0.5
    prominence_frac: float = 0.25
    segments: int = 3
    write_video: bool = True
    snapshots: int = 0
    snapshot_dir: str | None = None
    quiet: bool = False
    fix_swaps: bool = True
    pose_cache: str | None = None
    filter: str = "butterworth"
    cutoff_hz: float = 6.0
    filter_order: int = 2
    good_visibility: float = 0.8
    kinematics: bool = True
    segment_tolerance: float = 0.2
    constrain_segments: bool = True
    plots: bool = True
    export_opensim: bool = False


def _log(opts, msg):
    if not opts.quiet:
        print(msg, file=sys.stderr, flush=True)


def run(opts: Options) -> dict:
    import cv2

    from . import pose as P
    from .encode import FfmpegWriter
    from .outputs import write_frames_csv, write_json
    from .render import render_frame

    out_dir = Path(opts.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    stem = Path(opts.video).stem
    info = P.probe(opts.video)
    fps = info.fps
    _log(opts, f"[gait-pose] {opts.video}: {info.width}x{info.height} @ {fps:.3f} fps, {info.frame_count} frames")

    if opts.pose_cache and Path(opts.pose_cache).exists():
        track = P.load_track(opts.pose_cache)
        _log(opts, f"[gait-pose] loaded pose pass from {opts.pose_cache}")
    else:
        track = P.extract(info, opts.model, opts.start_s, opts.end_s,
                          progress=None if opts.quiet else _progress(info, opts))
        if not opts.quiet:
            print(file=sys.stderr)
        if opts.pose_cache:
            P.save_track(track, opts.pose_cache)
    n = track.n
    if n == 0:
        raise RuntimeError("no frames read from video")
    detected = np.isfinite(track.landmarks_px[:, 0, 0])
    _log(opts, f"[gait-pose] pose found in {int(detected.sum())}/{n} frames")

    cfg = C.load_config(opts.calib_config) if opts.calib_config else None
    cal = C.resolve(opts.ref_points, opts.ref_cm, opts.height_cm, cfg, track.mask_bboxes, track.frame_size[1])
    _log(opts, f"[gait-pose] calibration: {cal.method}, {cal.cm_per_px:.4f} cm/px")

    raw_px = track.landmarks_px
    swaps = 0
    swap_mask = None
    if opts.fix_swaps:
        raw_px, swaps, swap_mask = fix_leg_swaps(raw_px, return_mask=True)
        _log(opts, f"[gait-pose] left/right leg label flips corrected in {swaps} frames")
    cutoff, cut_warn = safe_cutoff(opts.cutoff_hz, fps)
    if cut_warn and opts.filter == "butterworth":
        _log(opts, f"[gait-pose] warning: {cut_warn}")
    lm = clean_landmarks(raw_px, fps, cal.cm_per_px, opts.min_visibility, smooth_s=opts.smooth_s,
                         method=opts.filter, cutoff_hz=cutoff, order=opts.filter_order,
                         good_visibility=opts.good_visibility)
    if opts.direction == "auto":
        direction = infer_direction(lm)
    else:
        direction = 1 if opts.direction == "right" else -1
    t0 = round(opts.start_s * fps) / fps
    valid = tracked_in_frame(raw_px, track.frame_size[0], track.frame_size[1], min_visibility=opts.min_visibility)
    events = detect_events(lm, fps, direction, opts.min_stride_s, opts.prominence_frac, valid=valid)
    trunk_ok = trunk_in_frame(raw_px, track.frame_size[0], track.frame_size[1], opts.min_visibility)
    res = compute_metrics(lm, fps, events, direction, opts.mode, opts.speed_window_s, segments=opts.segments,
                          valid=valid, trunk_valid=trunk_ok)

    vis = raw_px[:, :, 3]
    quality = {
        "frames_analysed": n,
        "frames_with_pose": int(detected.sum()),
        "pose_detected_fraction": float(detected.mean()),
        "mean_visibility": {
            name: {s: (float(np.nanmean(vis[:, j])) if np.isfinite(vis[:, j]).any() else None)
                   for s, j in (("L", L.SIDE_INDEX["L"][name]), ("R", L.SIDE_INDEX["R"][name]))}
            for name in ("hip", "knee", "ankle", "heel", "toe")
        },
        "frames_legs_fully_tracked": int(valid.sum()),
        "frames_shoulders_in_view": int(trunk_ok.sum()),
        "frames_with_mask": int(sum(b is not None for b in track.mask_bits)),
        "leg_label_flips_corrected": swaps,
    }

    files = {"metrics_json": str(out_dir / f"{stem}_metrics.json"),
             "frames_csv": str(out_dir / f"{stem}_frames.csv")}
    if opts.write_video:
        files["annotated_mp4"] = str(out_dir / f"{stem}_annotated.mp4")

    kin = None
    if opts.kinematics:
        kin = kin_analyse(fps, events, direction, valid, trunk_ok, lm2d=lm, world=track.world,
                          vis=track.landmarks_px[:, :, 3], swap_mask=swap_mask, cutoff_hz=cutoff,
                          order=opts.filter_order, min_visibility=opts.min_visibility,
                          good_visibility=opts.good_visibility, tolerance=opts.segment_tolerance,
                          constrain=opts.constrain_segments)
        files.update(write_kinematics_files(kin, out_dir, stem, fps, direction, lm, opts,
                                            frame_offset=int(round(opts.start_s * fps))))

    report = {
        "tool": f"gait-pose {__version__}",
        "model": "MediaPipe Pose Landmarker Heavy (pose_landmarker_heavy.task), VIDEO running mode, segmentation masks on",
        "input": {"video": opts.video, "width": info.width, "height": info.height, "fps": fps,
                  "frames_in_file": info.frame_count, "clip_start_s": t0,
                  "clip_end_s": t0 + n / fps, "clip_frames": n},
        "calibration": cal.to_dict(),
        "settings": {"mode": opts.mode, "direction": "right" if direction > 0 else "left",
                     "direction_source": opts.direction, "min_visibility": opts.min_visibility,
                     "smooth_s": opts.smooth_s, "speed_window_s": opts.speed_window_s,
                     "min_stride_s": opts.min_stride_s, "prominence_frac": opts.prominence_frac,
                     "speed_drop_segments": opts.segments, "filter": opts.filter,
                     "cutoff_hz": cutoff if opts.filter == "butterworth" else None,
                     "filter_order_per_pass": opts.filter_order if opts.filter == "butterworth" else None,
                     "good_visibility": opts.good_visibility if opts.filter == "butterworth" else None},
        "times_note": "Event and step times are seconds from the start of the analysed clip.",
        "metrics": res.summary,
        "steps": res.steps,
        "strides": res.strides,
        "events": [e.to_dict() for e in events],
        "quality": quality,
        "kinematics": kin.summary if kin else None,
        "definitions": DEFINITIONS,
        "assumptions": ASSUMPTIONS,
        "outputs": files,
    }
    write_json(files["metrics_json"], report)
    write_frames_csv(files["frames_csv"], res.per_frame, raw_px, lm, events,
                     frame_offset=int(round(opts.start_s * fps)))
    _log(opts, f"[gait-pose] wrote {files['metrics_json']} and {files['frames_csv']}")

    snap_frames: set[int] = set()
    if opts.snapshots and opts.snapshot_dir:
        Path(opts.snapshot_dir).mkdir(parents=True, exist_ok=True)
        hs = [e.frame for e in events if e.kind == "heel_strike"]
        pool = hs if len(hs) >= opts.snapshots else list(range(n))
        pick = np.linspace(0, len(pool) - 1, opts.snapshots).round().astype(int)
        snap_frames = {pool[k] for k in pick}

    if opts.write_video or snap_frames:
        flash_frames: dict[int, str] = {}
        hold = max(1, int(round(0.2 * fps)))
        for e in events:
            if e.kind == "heel_strike":
                for f in range(e.frame, min(n, e.frame + hold)):
                    flash_frames[f] = f"Heel strike {e.side}"
        writer = None
        if opts.write_video:
            writer = FfmpegWriter(files["annotated_mp4"], track.frame_size[0], track.frame_size[1], fps,
                                  audio_src=opts.video, start_s=t0, duration_s=n / fps)
        cal_draw = cal.details if cal.method == "reference" else None
        try:
            for k, _, frame in P.iter_frames(opts.video, fps, opts.start_s, opts.end_s):
                if k >= n:
                    break
                out = render_frame(frame, raw_px[k], track.mask(k), k, res.per_frame,
                                   k / fps, cal_draw, flash_frames.get(k))
                if writer:
                    writer.write(out)
                if k in snap_frames:
                    cv2.imwrite(str(Path(opts.snapshot_dir) / f"{stem}_frame{k:05d}.png"), out)
        finally:
            if writer:
                writer.close()
        if writer:
            _log(opts, f"[gait-pose] wrote {files['annotated_mp4']} (audio {'kept' if writer.audio else 'none'})")
    return report


def write_kinematics_files(kin, out_dir: Path, stem: str, fps: float, direction: int, lm2d, opts,
                           frame_offset: int = 0) -> dict:
    from .kin_report import mot_columns, opensim_markers, write_angles_csv
    files = {"angles_csv": str(out_dir / f"{stem}_angles.csv")}
    write_angles_csv(files["angles_csv"], kin.per_frame, frame_offset)
    if opts.plots:
        try:
            from .plots import plot_cycles, plot_series
            files["gait_cycles_png"] = plot_cycles(str(out_dir / f"{stem}_gait_cycles.png"), kin.cycles,
                                                   f"{stem}: sagittal joint angles per gait cycle")
            ser = {k.replace("_deg", ""): v for k, v in kin.per_frame.items()
                   if k.startswith(("trunk", "pelvis"))}
            if ser:
                files["trunk_pelvis_png"] = plot_series(str(out_dir / f"{stem}_trunk_pelvis.png"),
                                                        kin.per_frame["time_s"], ser,
                                                        f"{stem}: trunk and pelvis angles")
        except ImportError:
            _log(opts, "[gait-pose] matplotlib not installed; skipping PNG plots")
    if opts.export_opensim:
        from .opensim_io import write_mot, write_trc
        if kin.world is not None:
            files["trc"] = str(out_dir / f"{stem}_markers.trc")
            write_trc(files["trc"], opensim_markers(kin.world, direction, lm2d), fps, "mm")
        files["mot"] = str(out_dir / f"{stem}_angles.mot")
        write_mot(files["mot"], mot_columns(kin.per_frame), fps, f"{stem} gait-pose angles")
    return files


def _progress(info, opts):
    total = info.frame_count
    if opts.end_s is not None:
        total = min(total, int(round((opts.end_s - opts.start_s) * info.fps)))
    elif opts.start_s:
        total -= int(round(opts.start_s * info.fps))

    def cb(k):
        if k % 25 == 0 or k == total:
            print(f"\r[gait-pose] pose pass {k}/{max(total, k)} frames", end="", file=sys.stderr, flush=True)
    return cb
