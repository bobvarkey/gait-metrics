# gait-pose: video gait metrics

A Python command-line tool that measures walking from a side-view video. It
uses **MediaPipe Pose Landmarker Heavy** to track the body and legs in every
frame. From each frame it takes the needed body points and a segmentation mask
of the whole body outline. **OpenCV** and **NumPy** do the processing, and
**FFmpeg** encodes the annotated video.

This folder is separate from the web app in the repository root. It has its own
dependencies and is not part of the Vite build.

## Install

```sh
cd pose-gait
python -m venv .venv && source .venv/bin/activate
pip install -e ".[dev]"
gait-pose download-model        # or: scripts/download_model.sh  (~30 MB, not committed)
```

You also need FFmpeg (`ffmpeg` and `ffprobe`) on your PATH. The model file goes to
`pose-gait/models/pose_landmarker_heavy.task`. To use a model stored somewhere
else, pass `--model` or set `GAIT_POSE_MODEL`.

## Usage

```sh
# 1. Export one frame with a pixel grid, then read off the two ends of a known length
gait-pose frame walk.mp4 -t 1.0 -o grid.png

# 2a. Calibrate with a reference length: two pixel points plus the real distance in cm
gait-pose analyze walk.mp4 --ref-points 120,650,1180,652 --ref-cm 300 -o out/

# 2b. Or calibrate with the subject's standing height (fallback)
gait-pose analyze walk.mp4 --height-cm 172 -o out/

# 2c. Or use a config file (see calib.example.json)
gait-pose analyze walk.mp4 --calib calib.json -o out/

# Treadmill recordings, trimming, and still frames
gait-pose analyze tm.mp4 --mode treadmill --ref-points ... --ref-cm ... --start 5 --end 35 --snapshots 6
```

Outputs, written to `--out-dir`:

| File | Contents |
| --- | --- |
| `<name>_annotated.mp4` | Skeleton and body-outline mask over the video. A live panel shows the timer, speed (m/s), distance, leg travel (cm), step length, ankle gap, step count and knee angles, plus a heel-strike flag. H.264 via FFmpeg, with the source audio kept if there is any. |
| `<name>_metrics.json` | Summary metrics, every step and stride, gait events, calibration, quality figures, settings, definitions and assumptions. |
| `<name>_frames.csv` | One row per frame: time, live speed, ankle gap, last leg travel and step length, step count, knee and hip angles, events, and the pixel and cm coordinates and visibility of the hips, knees, ankles, heels and toes. |

Other options: `--direction left|right` (when auto-detection is unreliable),
`--speed-window`, `--smooth`, `--min-stride`, `--segments` (for speed drop),
`--no-video`, `--no-swap-fix` and `--pose-cache file.npz` (reuse the pose pass
when re-running with different calibration or settings).

## Calibration to centimetres

1. **Reference length (preferred).** Mark two points a known distance apart in
   the walking plane, at the same distance from the camera as the subject (for
   example, tape on the floor along the walking line). Give their pixel
   coordinates and the real length. This sets one cm-per-pixel scale.
2. **Subject height (fallback).** The subject's height in cm is divided by the
   height of the body outline in pixels. The outline height is the 90th
   percentile over frames where the whole outline is inside the picture. Hair,
   footwear and stooped posture all shift this scale.

If both are given, the reference length is used.

Assumptions: the camera is fixed (no panning or zoom), the view is from the
side, the subject walks parallel to the image plane at about the same distance
from the camera, and the frame rate is constant. Lens distortion is not
corrected, so keep the subject away from the edges of a wide-angle picture.

## Metric definitions

- **Live speed (m/s):** overground, this is the forward velocity of the hip
  centre (midpoint of the two hip landmarks), smoothed with a 0.5 s moving
  average. On a treadmill it is the hip velocity minus the forward velocity of
  the slower (stance) ankle.
- **Gait speed (m/s):** overground, the forward hip-centre distance from the
  first to the last heel strike, divided by the time between them. On a
  treadmill it is the mean live speed over that span.
- **Speed drop:** the walk from first to last heel strike is split into three
  equal time segments. The drop is the mean live speed in the first segment
  minus the mean in the last, in m/s and as a percentage of the first. A
  positive value means slower at the end.
- **Leg travel (cm), per step:** the forward distance the stepping foot's ankle
  moves from its toe-off to the heel strike that ends the step. This is measured
  against the ground overground and against the hip centre on a treadmill.
- **Step length (cm):** the forward distance from the trailing heel to the
  leading heel at the leading foot's heel strike.
- **Step time (s):** the time from one heel strike to the next heel strike of
  the other foot.
- **Stride length (cm):** overground, how far one heel moves between two heel
  strikes of the same foot. On a treadmill it is the sum of the two step lengths
  in that stride.
- **Stride time (s):** the time between two heel strikes of the same foot.
- **Cadence (steps/min):** the number of steps from the first to the last heel
  strike, divided by the time between them, times 60.
- **Left/right symmetry:** shown as left mean, right mean, symmetry index
  |L−R| / ((L+R)/2) × 100, and the L/R ratio. It is given for step length, step
  time, leg travel, stride time, and knee and hip angle ranges. A step is
  labelled by its leading foot.
- **Variability:** coefficient of variation (SD / mean × 100) of step length
  and step time.
- **Knee flexion (deg):** 180 minus the 2D hip–knee–ankle angle, where 0 means a
  straight leg. Minimum, maximum and range are reported for each side.
- **Hip flexion (deg):** the 2D angle of the thigh against the trunk line (mid
  shoulder to mid hip). Positive means the knee is in front of the trunk line.
  Minimum, maximum and range are reported for each side.
- **Heel strike:** a peak in the heel's forward position relative to the hip
  centre (a coordinate-based method). The detected time is then moved forward,
  by at most 0.15 s, to foot plant: the first frame where the heel's speed
  relative to the other heel drops below 10 % of its swing peak.
- **Toe-off:** a low point in the toe's forward position relative to the hip
  centre.

The tool gives measurements only. It applies no normal ranges or clinical
cutoffs.

## Limits

- The camera sees one leg less well than the other, so the far leg's landmarks
  are less reliable. MediaPipe sometimes swaps the left and right labels. The
  pipeline makes the labels consistent from frame to frame and keeps the
  model's majority labelling. The number of corrected frames is reported under
  `quality`.
- Angles are projections onto the image plane, not 3D joint angles.
- Speed, angles and gait events are only reported for frames where every leg
  landmark is inside the frame. Hip angles also need both shoulders in view.
  Events within 0.1 s of a foot leaving the frame are dropped.
- Pose tracking needs the whole body in view, head included. In a test on a
  treadmill clip with the head cropped out, the model got the subject's facing
  direction wrong.
- Timing resolution is one frame (33 ms at 30 fps). Use 50–60 fps for finer
  step timing.

## Tests

```sh
cd pose-gait && pip install numpy pytest && python -m pytest -q
```

The tests use synthetic walkers, both overground and treadmill, walking left
and right, at steady speed, slowing down, and with asymmetry. They check
calibration, gap filling and smoothing, peak finding, left/right swap
correction, heel-strike and toe-off timing, step and stride lengths, cadence,
speed, speed drop, symmetry and joint angles. They need only NumPy.
