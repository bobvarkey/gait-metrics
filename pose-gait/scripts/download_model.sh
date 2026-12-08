#!/usr/bin/env bash
# Downloads MediaPipe Pose Landmarker Heavy (~30 MB) into pose-gait/models/.
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
mkdir -p "$here/models"
curl -fL --retry 3 -o "$here/models/pose_landmarker_heavy.task.part" \
  "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_heavy/float16/latest/pose_landmarker_heavy.task"
mv "$here/models/pose_landmarker_heavy.task.part" "$here/models/pose_landmarker_heavy.task"
echo "$here/models/pose_landmarker_heavy.task"
