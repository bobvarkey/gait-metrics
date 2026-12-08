"""MediaPipe Pose Landmarker (Tasks API, VIDEO mode) extraction pass."""

from __future__ import annotations

import os
import urllib.request
from dataclasses import dataclass, field
from pathlib import Path

import cv2
import numpy as np

from .landmarks import NUM_LANDMARKS

MODEL_URL = ("https://storage.googleapis.com/mediapipe-models/pose_landmarker/"
             "pose_landmarker_heavy/float16/latest/pose_landmarker_heavy.task")
DEFAULT_MODEL = Path(__file__).resolve().parents[2] / "models" / "pose_landmarker_heavy.task"
MASK_MAX_SIDE = 720


def model_path(path: str | os.PathLike | None = None) -> Path:
    if path:
        return Path(path)
    env = os.environ.get("GAIT_POSE_MODEL")
    return Path(env) if env else DEFAULT_MODEL


def download_model(dest: str | os.PathLike | None = None, force: bool = False) -> Path:
    dest = model_path(dest)
    if dest.exists() and dest.stat().st_size > 0 and not force:
        return dest
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_suffix(".part")
    urllib.request.urlretrieve(MODEL_URL, tmp)
    tmp.replace(dest)
    return dest


@dataclass
class VideoInfo:
    path: str
    fps: float
    width: int
    height: int
    frame_count: int

    @property
    def duration_s(self) -> float:
        return self.frame_count / self.fps if self.fps else 0.0


def probe(path: str) -> VideoInfo:
    cap = cv2.VideoCapture(str(path))
    if not cap.isOpened():
        raise IOError(f"cannot open video: {path}")
    fps = cap.get(cv2.CAP_PROP_FPS) or 0.0
    w = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
    h = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    n = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
    cap.release()
    if not fps or fps <= 0 or fps > 1000:
        fps = 30.0
    return VideoInfo(str(path), float(fps), w, h, n)


def iter_frames(path: str, fps: float, start_s: float = 0.0, end_s: float | None = None):
    """Yield (frame_index_in_clip, absolute_frame_index, BGR frame) for the selected span."""
    cap = cv2.VideoCapture(str(path))
    first = int(round(start_s * fps))
    last = int(round(end_s * fps)) if end_s is not None else None
    i = 0
    k = 0
    try:
        while True:
            ok, frame = cap.read()
            if not ok:
                break
            if i >= first and (last is None or i < last):
                yield k, i, frame
                k += 1
            if last is not None and i >= last:
                break
            i += 1
    finally:
        cap.release()


@dataclass
class PoseTrack:
    """Per-frame pose output for the analysed clip."""
    landmarks_px: np.ndarray            # (N, 33, 4): x_px, y_px, z, visibility; NaN if no pose
    world: np.ndarray                   # (N, 33, 3) metric world landmarks from MediaPipe (hip-centred)
    mask_bits: list = field(default_factory=list)  # packed boolean masks (or None)
    mask_shape: tuple = (0, 0)
    mask_bboxes: list = field(default_factory=list)  # (x0, y0, x1, y1) in full-frame px, or None
    frame_size: tuple = (0, 0)          # (width, height)

    @property
    def n(self) -> int:
        return self.landmarks_px.shape[0]

    def mask(self, i: int) -> np.ndarray | None:
        bits = self.mask_bits[i]
        if bits is None:
            return None
        h, w = self.mask_shape
        return np.unpackbits(bits, count=h * w).reshape(h, w).astype(bool)


def extract(video: VideoInfo, model: str | os.PathLike | None = None, start_s: float = 0.0,
            end_s: float | None = None, min_detection: float = 0.5, min_presence: float = 0.5,
            min_tracking: float = 0.5, progress=None) -> PoseTrack:
    """Run Pose Landmarker Heavy on every frame (VIDEO mode, segmentation masks on)."""
    import mediapipe as mp
    from mediapipe.tasks.python import BaseOptions
    from mediapipe.tasks.python import vision

    mpath = model_path(model)
    if not mpath.exists():
        raise FileNotFoundError(
            f"model not found at {mpath}; run `gait-pose download-model` (or scripts/download_model.sh)")
    options = vision.PoseLandmarkerOptions(
        base_options=BaseOptions(model_asset_path=str(mpath)),
        running_mode=vision.RunningMode.VIDEO,
        num_poses=1,
        min_pose_detection_confidence=min_detection,
        min_pose_presence_confidence=min_presence,
        min_tracking_confidence=min_tracking,
        output_segmentation_masks=True,
    )
    W, H = video.width, video.height
    scale = min(1.0, MASK_MAX_SIDE / max(W, H))
    mw, mh = max(1, int(round(W * scale))), max(1, int(round(H * scale)))
    lms, worlds, bits, boxes = [], [], [], []
    last_ts = -1
    with vision.PoseLandmarker.create_from_options(options) as landmarker:
        for k, i, frame in iter_frames(video.path, video.fps, start_s, end_s):
            if frame.shape[1] != W or frame.shape[0] != H:
                H, W = frame.shape[:2]
            rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
            image = mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(rgb))
            ts = int(round(i * 1000.0 / video.fps))
            if ts <= last_ts:
                ts = last_ts + 1
            last_ts = ts
            res = landmarker.detect_for_video(image, ts)
            arr = np.full((NUM_LANDMARKS, 4), np.nan)
            warr = np.full((NUM_LANDMARKS, 3), np.nan)
            if res.pose_landmarks:
                for j, p in enumerate(res.pose_landmarks[0][:NUM_LANDMARKS]):
                    vis = p.visibility if p.visibility is not None else 1.0
                    arr[j] = (p.x * W, p.y * H, p.z, vis)
                if getattr(res, "pose_world_landmarks", None):
                    for j, p in enumerate(res.pose_world_landmarks[0][:NUM_LANDMARKS]):
                        warr[j] = (p.x, p.y, p.z)
            lms.append(arr)
            worlds.append(warr)
            m = None
            box = None
            if res.segmentation_masks:
                mf = res.segmentation_masks[0].numpy_view()
                if mf.ndim == 3:
                    mf = mf[:, :, 0]
                binm = mf > 0.5
                ys, xs = np.nonzero(binm)
                if ys.size:
                    sy = H / binm.shape[0]
                    sx = W / binm.shape[1]
                    box = (float(xs.min() * sx), float(ys.min() * sy),
                           float((xs.max() + 1) * sx - 1), float((ys.max() + 1) * sy - 1))
                small = cv2.resize(binm.astype(np.uint8), (mw, mh), interpolation=cv2.INTER_NEAREST)
                m = np.packbits(small.astype(bool).ravel())
            bits.append(m)
            boxes.append(box)
            if progress:
                progress(k + 1)
    lm_arr = np.array(lms) if lms else np.zeros((0, NUM_LANDMARKS, 4))
    w_arr = np.array(worlds) if worlds else np.zeros((0, NUM_LANDMARKS, 3))
    return PoseTrack(lm_arr, w_arr, bits, (mh, mw), boxes, (W, H))


def save_track(track: PoseTrack, path: str | os.PathLike) -> None:
    """Cache a pose pass (landmarks, outline masks, mask boxes) to .npz for re-analysis."""
    h, w = track.mask_shape
    nbytes = (h * w + 7) // 8
    bits = np.zeros((track.n, nbytes), dtype=np.uint8)
    has = np.zeros(track.n, dtype=bool)
    boxes = np.full((track.n, 4), np.nan)
    for i, b in enumerate(track.mask_bits):
        if b is not None:
            bits[i] = b
            has[i] = True
        if track.mask_bboxes[i] is not None:
            boxes[i] = track.mask_bboxes[i]
    np.savez_compressed(path, landmarks_px=track.landmarks_px, world=track.world, mask_bits=bits,
                        has_mask=has, mask_shape=np.array(track.mask_shape), boxes=boxes,
                        frame_size=np.array(track.frame_size))


def load_track(path: str | os.PathLike) -> PoseTrack:
    with np.load(path) as d:
        all_bits, has = d["mask_bits"], d["has_mask"]
        bits = [all_bits[i].copy() if has[i] else None for i in range(len(has))]
        boxes = [tuple(float(v) for v in b) if np.isfinite(b).all() else None for b in d["boxes"]]
        return PoseTrack(d["landmarks_px"], d["world"], bits, tuple(int(v) for v in d["mask_shape"]), boxes,
                         tuple(int(v) for v in d["frame_size"]))
