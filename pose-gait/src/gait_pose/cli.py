"""Command line: `gait-pose analyze|frame|download-model`."""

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
    a.add_argument("--quiet", action="store_true")

    fr = sub.add_parser("frame", help="export one frame with a pixel grid to pick reference points")
    fr.add_argument("video")
    fr.add_argument("-t", "--time", type=float, default=0.0)
    fr.add_argument("-o", "--output", default="frame_grid.png")
    fr.add_argument("--grid", type=int, default=50)

    dm = sub.add_parser("download-model", help="download pose_landmarker_heavy.task")
    dm.add_argument("--dest", default=None)
    dm.add_argument("--force", action="store_true")

    args = ap.parse_args(argv)

    if args.cmd == "download-model":
        from .pose import download_model
        print(download_model(args.dest, args.force))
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
                       fix_swaps=args.fix_swaps, pose_cache=args.pose_cache)
        report = run(opts)
    except CalibrationError as e:
        print(f"calibration error: {e}", file=sys.stderr)
        return 2
    for line in _summary_lines(report):
        print(line)
    return 0


if __name__ == "__main__":
    sys.exit(main())
