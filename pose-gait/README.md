# gait-pose: video gait metrics, joint kinematics and tremor

A Python command-line tool that measures walking from a side-view video, and
hand tremor from a hand or arm video. For walking it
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
gait-pose download-model --hand # hand_landmarker.task (~8 MB), for `gait-pose tremor`
```

Plots need matplotlib (installed with the package). The filters and spectra
are NumPy-only; SciPy is not needed.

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
| `<name>_angles.csv` | One row per frame: sagittal hip, knee and ankle angles per side from the 3D world landmarks (`_3d_deg`) and the 2D image (`_2d_deg`), trunk tilt, trunk lateral lean, pelvis obliquity and pelvis rotation. |
| `<name>_gait_cycles.png` | Hip, knee and ankle angle curves over 0–100 % of the gait cycle, mean ± SD per side, 3D and 2D side by side, with mean toe-off marked. |
| `<name>_trunk_pelvis.png` | Trunk and pelvis angles over time. |
| `<name>_markers.trc`, `<name>_angles.mot` | Only with `--opensim`: markers (mm, X forward, Y up, Z right) and angles in OpenSim's text formats. |

Other options: `--direction left|right` (when auto-detection is unreliable),
`--speed-window`, `--min-stride`, `--segments` (for speed drop),
`--no-video`, `--no-swap-fix` and `--pose-cache file.npz` (reuse the pose pass
when re-running with different calibration or settings).

Filtering and kinematics options: `--filter butterworth|savgol` (default
butterworth; `savgol` with `--smooth` is the previous behaviour),
`--cutoff-hz 6`, `--filter-order 2` (per pass), `--good-visibility 0.8`,
`--segment-tolerance 0.2`, `--no-constrain`, `--no-kinematics`, `--no-plots`
and `--opensim`.

## Record from the camera in the web app

The web app's **Record Gait** page (`/record-gait`) records a side-view walk with the device camera and sends the clip to a local service that runs the same analysis.

```sh
cd pose-gait && source .venv/bin/activate
gait-pose serve --port 8777 --data-dir ./gait_jobs   # default port 8777
```

Then open the web app (`npm run dev`, port 8080). To point the page at another address, set `VITE_GAIT_SERVICE_URL`.

The service uses only the Python standard library and needs FFmpeg on the PATH. Browser recordings (webm, or mp4 on Safari) are converted to H.264 mp4 before analysis. Jobs run one at a time, and each job's outputs go to `gait_jobs/<job_id>/out/`.

| Method and path | Purpose |
| --- | --- |
| `GET /api/health` | Reports whether FFmpeg and the model are available. |
| `POST /api/analyze?height_cm=172` | Body is the raw video (`Content-Type: video/webm` or `video/mp4`). Also accepts `ref_points=x1,y1,x2,y2&ref_cm=300`, `mode=overground|treadmill` and `direction=auto|left|right`. Returns metrics, kinematics, quality, calibration and file links. |
| `GET /api/jobs/<job_id>/<file>` | Downloads an output file (annotated mp4, PNG, CSV, JSON). |

Calibration is required: pass `height_cm`, or `ref_points` with `ref_cm`. The whole body must be in view for height calibration. Recordings where it is cut off return a calibration error.

## Joint kinematics (OpenCap-style, single camera)

[OpenCap](https://www.opencap.ai) records two or more synchronised phones,
reconstructs 3D markers and fits an OpenSim musculoskeletal model. This tool
borrows its processing ideas for **one camera and MediaPipe**:

1. **Filtering.** Every landmark coordinate is gap-filled with visibility
   weighting and low-pass filtered with a zero-lag (forward-backward)
   Butterworth filter, 6 Hz by default. Points below `--min-visibility` are
   dropped and interpolated (gaps up to 0.5 s). Points between that and
   `--good-visibility` are blended with the value interpolated from well-seen
   neighbours.
2. **3D angles.** MediaPipe's *world landmarks* (metres, hip-centred, estimated
   by the model from the single view) give sagittal hip, knee and ankle angles
   in a body frame: the hip line, and the trunk line made perpendicular to it.
   This makes them independent of walking direction relative to the camera. The
   same angles are also computed in the 2D image plane.
3. **Segment-length checks.** Thigh, shank, foot, rearfoot, forefoot and
   pelvis-width lengths are reported per side (median, CV, % of frames off by
   more than 20 % or 2 cm). 3D points on segments outside that range are
   rejected and re-filled. Each 3D leg chain is then rebuilt at its median
   segment lengths.
4. **Gait cycles.** Each side's heel strike to its next heel strike is resampled
   to 0–100 %. Mean ± SD curves per side and per-cycle peaks, minima, ranges and
   stance % go in the JSON and the PNG.
5. **Pelvis and trunk.** Trunk forward tilt (3D and 2D), trunk lateral lean,
   pelvis obliquity and pelvis rotation (3D). **Sagittal pelvic tilt is not
   computed**, because MediaPipe has no ASIS or PSIS landmarks.
6. **OpenSim export (`--opensim`).** A `.trc` with the MediaPipe joints as
   markers, plus the hip-centre path from the calibrated 2D track so the body
   travels, and a `.mot` with the angles (`hip_flexion_r`, `knee_angle_r`,
   `ankle_angle_r`, … with + = flexion/dorsiflexion). These are for viewing or
   as a starting point. The marker names don't match any OpenSim model's marker
   set without a custom marker file.

**This is not OpenCap or OpenSim output and it is not validated against
either.** MediaPipe's depth estimate from one camera is coarse, especially for
the far leg and the feet (see the segment report). No model is scaled or
fitted. Ankle angles use the heel-to-toe line with no standing-trial offset
removed. Treat 3D values as estimates and compare like with like.

Angle conventions (degrees): hip + = flexion (knee in front of the trunk/pelvis
axis); knee 0 = straight, + = flexion; ankle + = dorsiflexion (0 = shank
perpendicular to the heel–toe line; frames where that line points backwards are
treated as tracking failures); trunk tilt + = forward; trunk lean + = towards
the right; pelvis obliquity + = right hip higher; pelvis rotation + = right hip
forward, relative to its average.

### Importing OpenCap results

```sh
gait-pose opencap MarkerData/walk.trc --mot OpenSimData/Kinematics/walk.mot -o oc_out/
```

This reads OpenCap's downloaded files and runs the same event detection and
gait metrics on its markers. It uses `RHJC_study`/`RHip`, `RKnee`, `RAnkle`,
`RHeel`, `RBigToe` and `RShoulder` (and the L versions). The sagittal plane is
the dominant horizontal walking axis. It plots the `.mot` hip, knee and ankle
coordinates per gait cycle alongside this tool's marker-based 3D angles. If the
`.trc` has the ASIS/PSIS study markers, it also reports sagittal pelvic tilt.
OpenCap itself is not run.

## Tremor (`gait-pose tremor`)

```sh
gait-pose tremor hands.mp4 --task rest|postural|kinetic -o tremor_out/ \
    [--ref-points x1,y1,x2,y2 --ref-cm 10 | --hand-length-cm 9.5] [--source hand|pose] [--band 2,15]
```

MediaPipe **Hand Landmarker** (two hands, VIDEO mode) tracks 21 points per
hand. With `--source pose` it uses the Pose Landmarker Heavy wrist (or index)
points instead. Per hand, the tracked point (default: centroid of the wrist and
four knuckles) goes through these steps: jump removal, gap filling, linear
detrending, a 2D Welch spectrum (4 s Hann windows) and a zero-lag Butterworth
band-pass (2–15 Hz by default).

Reported per hand, with definitions in the JSON:

- dominant frequency (Hz), the highest true local maximum of the spectrum in
  the band
- RMS displacement in the band, RMS along the principal axis, and sine-equivalent
  peak-to-peak amplitude, in cm or px
- principal movement direction in the image
- band power as a fraction of total power
- frequency stability across 4 s windows (mean, SD, CV, and % of windows within
  ±1 Hz of the dominant frequency)
- coverage and despiked frames
- warnings when the frame rate limits the band (Nyquist = fps / 2)

It also gives a left/right comparison (frequency difference, RMS ratio and
symmetry index).

Outputs: `<name>_tremor.json`, `<name>_tremor.csv` (per-frame positions and
band-passed trace), `<name>_tremor_spectrum.png` (trace, spectrum, spectrogram
per hand) and `<name>_tremor_annotated.mp4` (hand landmarks, a 1 s motion
trail, and a panel with live window frequency and scrolling traces).

Calibration, in priority order:

1. `--ref-points` + `--ref-cm`, a known length in the hand's plane.
2. `--hand-length-cm`, your measured wrist-crease to middle-knuckle length,
   applied per hand.
3. Otherwise a **hand-model estimate**. This is the wrist to middle-knuckle
   length of MediaPipe's hand world landmarks, a model guess and not a
   measurement. It is labelled as such in the JSON. `--no-hand-model-scale`
   reports pixels instead.

Handedness: MediaPipe assumes a mirrored (selfie) image. By default the labels
are swapped for a normal camera facing the subject. Pass `--mirrored` for
selfie video. Hands are tracked by position from frame to frame, because the
per-frame labels flip.

**Numbers only.** No diagnostic labels, tremor-type classification, rating-scale
scores or cutoffs are applied. Limits: 2D only, so motion towards the camera
isn't seen. Frequencies above fps/2 alias. Compression, motion blur and landmark
jitter set a noise floor. Slow voluntary movement can still leak into the
lower band edge in kinetic tasks.

`scripts/render_synthetic_tremor.py hand.jpg out.mp4` renders a validation clip
of a still hand photo moved at known frequencies and amplitudes, with the ground
truth in `out.json`.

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
- `metrics.joint_angles` are projections onto the image plane. The 3D angles under
  `kinematics` come from MediaPipe's single-camera world landmarks (estimates,
  see above).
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
speed, speed drop, symmetry and joint angles.

They also check:

- Butterworth design and zero-lag filtering (gain at the cutoff, zero phase,
  and agreement with SciPy when it is installed)
- visibility-weighted gap filling
- 3D versus 2D angles on a planar walker, invariance to heading, and a known
  pelvis obliquity and trunk tilt
- gait-cycle normalisation against a known curve, stance %, and segment
  rejection and constraint
- `.trc`/`.mot` round trips and OpenCap import on a synthetic walker (stride,
  cadence, speed, pelvic tilt)
- tremor on known sines: frequency, amplitude, direction, stability, the
  Nyquist warning, gaps, jumps, left/right, and that no diagnostic labels
  appear
- hand-identity tracking when labels flip

They need only NumPy. The matplotlib and SciPy checks are skipped when those
aren't installed.
