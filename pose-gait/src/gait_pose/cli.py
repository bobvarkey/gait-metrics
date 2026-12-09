"""Command line: `gait-pose analyze|tremor|opencap|frame|download-model`."""

from __future__ import annotations

import argparse
import json
import sys

from . import __version__


def _summary_lines(report: dict) -> list[str]:
    m = report["metrics"]

    def f(v, nd=2, unit=""):
        return "--" if v is None else f"{v:.{nd}f}{unit}"

    sd = m.get("speed_drop") or {}
    sym = m.get("symmetry", {})
    ang = m.get("joint_angles", {})
    lines = [
        f"Calibration: {report['calibration']['method']} ({report['calibration']['cm_per_px']:.4f} cm/px)",
        f"Mode: {m['mode']}, walking {m['direction']}",
        f"Heel strikes: {m['heel_strikes']}, steps: {m['steps']}, strides: {m['strides']}",
        f"Gait speed: {f(m.get('gait_speed_m_s'), 2, ' m/s')}",
        f"Live speed mean/max/min: {f(m.get('live_speed_mean_m_s'))}/{f(m.get('live_speed_max_m_s'))}/{f(m.get('live_speed_min_m_s'))} m/s",
        f"Speed drop (first vs last third): {f(sd.get('drop_m_s'), 3, ' m/s')} ({f(sd.get('drop_pct'), 1, ' %')})",
        f"Cadence: {f(m.get('cadence_steps_min'), 1, ' steps/min')}",
        f"Step length: {f(m.get('step_length_cm_mean'), 1, ' cm')}, step time: {f(m.get('step_time_s_mean'), 3, ' s')}",
        f"Stride length: {f(m.get('stride_length_cm_mean'), 1, ' cm')}, stride time: {f(m.get('stride_time_s_mean'), 3, ' s')}",
        f"Leg travel: {f(m.get('leg_travel_cm_mean'), 1, ' cm')}",
        f"Step length L/R: {f(sym.get('step_length_cm', {}).get('left'), 1)}/{f(sym.get('step_length_cm', {}).get('right'), 1)} cm, SI {f(sym.get('step_length_cm', {}).get('symmetry_index_pct'), 1, ' %')}",
        f"Knee flexion range L/R: {f(ang.get('knee_flexion_L_deg', {}).get('range'), 0)}/{f(ang.get('knee_flexion_R_deg', {}).get('range'), 0)} deg",
        f"Hip flexion range L/R: {f(ang.get('hip_flexion_L_deg', {}).get('range'), 0)}/{f(ang.get('hip_flexion_R_deg', {}).get('range'), 0)} deg",
    ]
    return lines


def tremor_summary_lines(rep: dict) -> list[str]:
    lines = [f"Task: {rep['task']}, calibration: {rep['calibration'].get('method')}",
             f"Frame rate: {rep['input']['fps']:.2f} fps (Nyquist {rep['input']['nyquist_hz']:.2f} Hz)"]
    for s, name in (("L", "Left"), ("R", "Right")):
        h = rep["hands"].get(s, {})
        if "error" in h:
            lines.append(f"{name} hand: {h['error']}")
            continue
        u = h["unit"]
        st = h["frequency_stability"]
        f = h["dominant_frequency_hz"]
        lines.append(f"{name} hand: {'--' if f is None else f'{f:.2f}'} Hz, RMS {h['rms_displacement']:.3f} {u}, "
                     f"peak-to-peak {h['amplitude_peak_to_peak']:.3f} {u}, band power {100 * (h['band_power_fraction'] or 0):.0f} %, "
                     f"window SD {('--' if st['frequency_hz_sd'] is None else format(st['frequency_hz_sd'], '.2f'))} Hz")
        for w in h.get("warnings", []):
            lines.append(f"  warning: {w}")
    return lines


def _kin_lines(report: dict) -> list[str]:
    k = report.get("kinematics") or {}
    out = []
    for label, sides in (k.get("gait_cycles") or {}).items():
        parts = []
        for side in ("L", "R"):
            sd = sides.get(side) or {}
            a = sd.get("angles", {})
            def rom(key):
                v = a.get(key, {}).get("range_deg_mean")
                return "--" if v is None else f"{v:.0f}"
            parts.append(f"{side}: {sd.get('n_cycles', 0)} cycles, ROM hip/knee/ankle {rom('hip_flexion')}/{rom('knee_flexion')}/{rom('ankle_dorsiflexion')} deg")
        out.append(f"{label}: " + "; ".join(parts))
    return out


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(prog="gait-pose", description="Side-view video gait metrics with MediaPipe Pose Landmarker Heavy")
    ap.add_argument("--version", action="version", version=__version__)
    sub = ap.add_subparsers(dest="cmd", required=True)

    a = sub.add_parser("analyze", help="analyse a walking video")
    a.add_argument("video")
    a.add_argument("-o", "--out-dir", default="gait_out")
    a.add_argument("--mode", choices=["overground", "treadmill"], default="overground")
    a.add_argument("--ref-points", help="reference endpoints in pixels: x1,y1,x2,y2")
    a.add_argument("--ref-cm", type=float, help="real length of the reference in cm")
    a.add_argument("--height-cm", type=float, help="subject standing height in cm (fallback calibration)")
    a.add_argument("--calib", dest="calib_config", help="calibration JSON file (see calib.example.json)")
    a.add_argument("--direction", choices=["auto", "left", "right"], default="auto")
    a.add_argument("--start", dest="start_s", type=float, default=0.0, help="clip start, seconds")
    a.add_argument("--end", dest="end_s", type=float, default=None, help="clip end, seconds")
    a.add_argument("--model", help="path to pose_landmarker_heavy.task (default: models/ or $GAIT_POSE_MODEL)")
    a.add_argument("--min-visibility", type=float, default=0.3)
    a.add_argument("--smooth", dest="smooth_s", type=float, default=0.15, help="landmark smoothing window, s")
    a.add_argument("--speed-window", dest="speed_window_s", type=float, default=0.5, help="live speed smoothing, s")
    a.add_argument("--min-stride", dest="min_stride_s", type=float, default=0.5, help="minimum time between same-foot heel strikes, s")
    a.add_argument("--segments", type=int, default=3, help="segments for the speed-drop comparison")
    a.add_argument("--no-video", dest="write_video", action="store_false")
    a.add_argument("--snapshots", type=int, default=0, help="save N annotated PNG frames")
    a.add_argument("--snapshot-dir", default=None)
    a.add_argument("--no-swap-fix", dest="fix_swaps", action="store_false", help="do not correct left/right leg label flips")
    a.add_argument("--pose-cache", help="cache the pose pass to/from this .npz (same video and --start/--end only)")
    a.add_argument("--filter", choices=["butterworth", "savgol"], default="butterworth",
                   help="landmark filter: zero-lag Butterworth low-pass (default) or Savitzky-Golay (--smooth)")
    a.add_argument("--cutoff-hz", type=float, default=6.0, help="Butterworth low-pass cutoff, Hz")
    a.add_argument("--filter-order", type=int, default=2, help="Butterworth order per pass (zero-lag doubles it)")
    a.add_argument("--good-visibility", type=float, default=0.8,
                   help="visibility at or above which a landmark is fully trusted when gap filling")
    a.add_argument("--no-kinematics", dest="kinematics", action="store_false",
                   help="skip the 3D/2D joint-angle and gait-cycle analysis")
    a.add_argument("--segment-tolerance", type=float, default=0.2,
                   help="segment-length outlier tolerance as a fraction of the median")
    a.add_argument("--no-constrain", dest="constrain_segments", action="store_false",
                   help="do not enforce constant 3D segment lengths")
    a.add_argument("--no-plots", dest="plots", action="store_false")
    a.add_argument("--opensim", dest="export_opensim", action="store_true",
                   help="also write OpenSim-friendly .trc (markers) and .mot (angles) files")
    a.add_argument("--quiet", action="store_true")

    tr = sub.add_parser("tremor", help="measure hand tremor in a video (numbers only)")
    tr.add_argument("video")
    tr.add_argument("-o", "--out-dir", default="tremor_out")
    tr.add_argument("--task", choices=["rest", "postural", "kinetic", "unspecified"], default="unspecified")
    tr.add_argument("--source", choices=["hand", "pose"], default="hand",
                    help="hand = Hand Landmarker (default); pose = Pose Landmarker Heavy wrist/index points")
    tr.add_argument("--point", choices=["centroid", "wrist", "middle_mcp", "index_tip"], default="centroid")
    tr.add_argument("--mirrored", action="store_true", help="video is mirrored (selfie view)")
    tr.add_argument("--ref-points", help="reference endpoints in pixels: x1,y1,x2,y2 (in the hand's plane)")
    tr.add_argument("--ref-cm", type=float, help="real length of the reference in cm")
    tr.add_argument("--hand-length-cm", type=float,
                    help="measured wrist-crease to middle-knuckle length in cm (per-hand calibration)")
    tr.add_argument("--no-hand-model-scale", dest="hand_model_scale", action="store_false",
                    help="without a calibration, report pixels instead of the hand-model cm estimate")
    tr.add_argument("--band", default="2,15", help="analysis band low,high in Hz (default 2,15)")
    tr.add_argument("--window", dest="window_s", type=float, default=4.0, help="spectral window, s")
    tr.add_argument("--start", dest="start_s", type=float, default=0.0)
    tr.add_argument("--end", dest="end_s", type=float, default=None)
    tr.add_argument("--model", help="path to hand_landmarker.task (or the pose model with --source pose)")
    tr.add_argument("--cache", dest="pose_cache", help="cache the landmark pass to/from this .npz")
    tr.add_argument("--no-video", dest="write_video", action="store_false")
    tr.add_argument("--no-plots", dest="plots", action="store_false")
    tr.add_argument("--quiet", action="store_true")

    oc = sub.add_parser("opencap", help="gait metrics and angle curves from OpenCap .trc (and .mot) files")
    oc.add_argument("trc", help="OpenCap marker file (MarkerData/*.trc)")
    oc.add_argument("--mot", help="OpenCap kinematics file (OpenSimData/Kinematics/*.mot)")
    oc.add_argument("-o", "--out-dir", default="opencap_out")
    oc.add_argument("--min-stride", dest="min_stride_s", type=float, default=0.5)
    oc.add_argument("--no-plots", dest="plots", action="store_false")

    fr = sub.add_parser("frame", help="export one frame with a pixel grid to pick reference points")
    fr.add_argument("video")
    fr.add_argument("-t", "--time", type=float, default=0.0)
    fr.add_argument("-o", "--output", default="frame_grid.png")
    fr.add_argument("--grid", type=int, default=50)

    dm = sub.add_parser("download-model", help="download pose_landmarker_heavy.task")
    dm.add_argument("--dest", default=None)
    dm.add_argument("--force", action="store_true")
    dm.add_argument("--hand", action="store_true", help="download hand_landmarker.task instead")

    from .server import add_serve_parser  # noqa: E402 (added below the other subcommands)
    add_serve_parser(sub)

    args = ap.parse_args(argv)

    if args.cmd == "serve":
        from .server import serve
        serve(args.host, args.port, args.data_dir)
        return 0

    if args.cmd == "download-model":
        if args.hand:
            from .hands import download_hand_model
            print(download_hand_model(args.dest, args.force))
            return 0
        from .pose import download_model
        print(download_model(args.dest, args.force))
        return 0

    if args.cmd == "tremor":
        from .calibration import CalibrationError, parse_points
        from .tremor_pipeline import TremorOptions, run_tremor
        try:
            lo, hi = (float(v) for v in args.band.split(","))
            ref = parse_points(args.ref_points) if args.ref_points else None
            rep = run_tremor(TremorOptions(
                video=args.video, out_dir=args.out_dir, task=args.task, source=args.source, point=args.point,
                mirrored=args.mirrored, ref_points=ref, ref_cm=args.ref_cm, hand_length_cm=args.hand_length_cm,
                hand_model_scale=args.hand_model_scale, band_low_hz=lo, band_high_hz=hi, window_s=args.window_s,
                start_s=args.start_s, end_s=args.end_s, model=args.model, write_video=args.write_video,
                plots=args.plots, pose_cache=args.pose_cache, quiet=args.quiet))
        except CalibrationError as e:
            print(f"calibration error: {e}", file=sys.stderr)
            return 2
        for line in tremor_summary_lines(rep):
            print(line)
        return 0

    if args.cmd == "opencap":
        from .opencap_import import run_opencap
        rep = run_opencap(args.trc, args.mot, args.out_dir, args.min_stride_s, args.plots)
        for line in _summary_lines({**rep, "calibration": {"method": "OpenCap markers", "cm_per_px": 1.0}})[1:] + _kin_lines(rep):
            print(line)
        return 0

    if args.cmd == "frame":
        import cv2

        from .pose import probe, iter_frames
        from .render import grid_frame
        info = probe(args.video)
        for _, _, frame in iter_frames(args.video, info.fps, args.time, None):
            cv2.imwrite(args.output, grid_frame(frame, args.grid))
            print(args.output)
            return 0
        print("no frame at that time", file=sys.stderr)
        return 1

    from .calibration import CalibrationError, parse_points
    from .pipeline import Options, run
    try:
        ref = parse_points(args.ref_points) if args.ref_points else None
        opts = Options(video=args.video, out_dir=args.out_dir, mode=args.mode, ref_points=ref, ref_cm=args.ref_cm,
                       height_cm=args.height_cm, calib_config=args.calib_config, direction=args.direction,
                       start_s=args.start_s, end_s=args.end_s, model=args.model,
                       min_visibility=args.min_visibility, smooth_s=args.smooth_s,
                       speed_window_s=args.speed_window_s, min_stride_s=args.min_stride_s,
                       segments=args.segments, write_video=args.write_video, snapshots=args.snapshots,
                       snapshot_dir=args.snapshot_dir or args.out_dir, quiet=args.quiet,
                       fix_swaps=args.fix_swaps, pose_cache=args.pose_cache, filter=args.filter,
                       cutoff_hz=args.cutoff_hz, filter_order=args.filter_order,
                       good_visibility=args.good_visibility, kinematics=args.kinematics,
                       segment_tolerance=args.segment_tolerance, constrain_segments=args.constrain_segments,
                       plots=args.plots, export_opensim=args.export_opensim)
        report = run(opts)
    except CalibrationError as e:
        print(f"calibration error: {e}", file=sys.stderr)
        return 2
    for line in _summary_lines(report) + _kin_lines(report):
        print(line)
    return 0


if __name__ == "__main__":
    sys.exit(main())
