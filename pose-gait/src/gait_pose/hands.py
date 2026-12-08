"""MediaPipe Hand Landmarker (Tasks API, VIDEO mode) extraction for the tremor command."""

from __future__ import annotations

import os
import urllib.request
from dataclasses import dataclass
from pathlib import Path

import numpy as np

HAND_MODEL_URL = ("https://storage.googleapis.com/mediapipe-models/hand_landmarker/"
                  "hand_landmarker/float16/latest/hand_landmarker.task")
DEFAULT_HAND_MODEL = Path(__file__).resolve().parents[2] / "models" / "hand_landmarker.task"
SIDES = ("L", "R")
WRIST, THUMB_TIP, INDEX_MCP, INDEX_TIP, MIDDLE_MCP, RING_MCP, PINKY_MCP = 0, 4, 5, 8, 9, 13, 17
HAND_CONNECTIONS = ((0, 1), (1, 2), (2, 3), (3, 4), (0, 5), (5, 6), (6, 7), (7, 8), (5, 9), (9, 10), (10, 11),
                    (11, 12), (9, 13), (13, 14), (14, 15), (15, 16), (13, 17), (17, 18), (18, 19), (19, 20),
                    (0, 17))
POINTS = {"centroid": (WRIST, INDEX_MCP, MIDDLE_MCP, RING_MCP, PINKY_MCP), "wrist": (WRIST,),
          "middle_mcp": (MIDDLE_MCP,), "index_tip": (INDEX_TIP,)}


def hand_model_path(path=None) -> Path:
    if path:
        return Path(path)
    env = os.environ.get("GAIT_POSE_HAND_MODEL")
    return Path(env) if env else DEFAULT_HAND_MODEL


def download_hand_model(dest=None, force: bool = False) -> Path:
    dest = hand_model_path(dest)
    if dest.exists() and dest.stat().st_size > 0 and not force:
        return dest
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_suffix(".part")
    urllib.request.urlretrieve(HAND_MODEL_URL, tmp)
    tmp.replace(dest)
    return dest


@dataclass
class HandTrack:
    px: np.ndarray      # (N, 2, 21, 2) image pixels per side (0 = L, 1 = R), NaN if not detected
    world: np.ndarray   # (N, 2, 21, 3) hand world landmarks (metres, hand-centred)
    score: np.ndarray   # (N, 2) handedness score
    frame_size: tuple
    label_agreement: np.ndarray | None = None  # (N, 2) +1 handedness agrees with the track side, -1 disagrees

    @property
    def n(self) -> int:
        return self.px.shape[0]


def handedness_side(label: str, mirrored: bool) -> str:
    """MediaPipe's handedness assumes a mirrored (selfie) image; for an ordinary camera
    facing the subject the labels are swapped."""
    s = "L" if label.lower().startswith("left") else "R"
    if not mirrored:
        s = "R" if s == "L" else "L"
    return s


def track_hands(det_px: np.ndarray, det_world: np.ndarray, det_side: np.ndarray, det_score: np.ndarray,
                frame_size: tuple, new_track_hand_lengths: float = 3.0) -> HandTrack:
    """Assign per-frame detections (up to 2, any order) to two temporally consistent tracks.

    Frame-to-frame handedness labels flip often, so each detection is linked to
    the nearest existing track by knuckle-centroid distance. While only one track
    exists, a detection more than ``new_track_hand_lengths`` hand lengths
    (wrist to middle knuckle) away starts the second track. Afterwards the two
    tracks are named L/R by the majority of their handedness labels.
    det_side: (N, 2) 0 = L, 1 = R (already mirror-corrected), NaN = empty slot.
    """
    n = det_px.shape[0]
    px = np.full((n, 2, 21, 2), np.nan)
    world = np.full((n, 2, 21, 3), np.nan)
    score = np.full((n, 2), np.nan)
    votes = np.zeros((n, 2))
    last = [None, None]
    cid = list(POINTS["centroid"])
    for i in range(n):
        dets = [d for d in range(det_px.shape[1]) if np.isfinite(det_px[i, d, 0, 0])]
        if not dets:
            continue
        cents = {d: det_px[i, d, cid].mean(axis=0) for d in dets}
        assign: dict[int, int] = {}
        if len(dets) == 2 and last[0] is not None and last[1] is not None:
            a, b = dets
            keep = np.linalg.norm(cents[a] - last[0]) + np.linalg.norm(cents[b] - last[1])
            swap = np.linalg.norm(cents[a] - last[1]) + np.linalg.norm(cents[b] - last[0])
            assign = {a: 0, b: 1} if keep <= swap else {a: 1, b: 0}
        else:
            for d in dets:
                free = [t for t in (0, 1) if t not in assign.values()]
                known = [t for t in free if last[t] is not None]
                unseen = [t for t in free if last[t] is None]
                lab = det_side[i, d]
                if known and not unseen:
                    t = min(known, key=lambda t: np.linalg.norm(cents[d] - last[t]))
                elif known and unseen:
                    size = np.linalg.norm(det_px[i, d, MIDDLE_MCP] - det_px[i, d, WRIST])
                    far = np.linalg.norm(cents[d] - last[known[0]]) > new_track_hand_lengths * max(size, 1.0)
                    t = unseen[0] if far else known[0]
                else:
                    t = int(lab) if np.isfinite(lab) and int(lab) in free else free[0]
                assign[d] = t
        for d, t in assign.items():
            px[i, t] = det_px[i, d]
            world[i, t] = det_world[i, d]
            score[i, t] = det_score[i, d]
            lab = det_side[i, d]
            votes[i, t] = 0 if not np.isfinite(lab) else (1 if int(lab) == t else -1)
            last[t] = cents[d]
    if votes.sum() < 0:
        px, world, score, votes = px[:, ::-1], world[:, ::-1], score[:, ::-1], -votes[:, ::-1]
    return HandTrack(px.copy(), world.copy(), score.copy(), frame_size, votes.copy())


def extract_hands(video, model=None, start_s: float = 0.0, end_s: float | None = None, mirrored: bool = False,
                  min_detection: float = 0.5, min_presence: float = 0.5, min_tracking: float = 0.5,
                  progress=None) -> HandTrack:
    import cv2
    import mediapipe as mp
    from mediapipe.tasks.python import BaseOptions
    from mediapipe.tasks.python import vision

    from .pose import iter_frames

    mpath = hand_model_path(model)
    if not mpath.exists():
        raise FileNotFoundError(f"hand model not found at {mpath}; run `gait-pose download-model --hand`")
    options = vision.HandLandmarkerOptions(
        base_options=BaseOptions(model_asset_path=str(mpath)), running_mode=vision.RunningMode.VIDEO,
        num_hands=2, min_hand_detection_confidence=min_detection, min_hand_presence_confidence=min_presence,
        min_tracking_confidence=min_tracking)
    W, H = video.width, video.height
    pxs, worlds, sides, scores = [], [], [], []
    last_ts = -1
    with vision.HandLandmarker.create_from_options(options) as lmk:
        for k, i, frame in iter_frames(video.path, video.fps, start_s, end_s):
            H, W = frame.shape[:2]
            rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
            image = mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(rgb))
            ts = int(round(i * 1000.0 / video.fps))
            if ts <= last_ts:
                ts = last_ts + 1
            last_ts = ts
            res = lmk.detect_for_video(image, ts)
            p = np.full((2, 21, 2), np.nan)
            w = np.full((2, 21, 3), np.nan)
            sd = np.full(2, np.nan)
            sc = np.full(2, np.nan)
            for d, hl in enumerate((res.hand_landmarks or [])[:2]):
                p[d] = [(q.x * W, q.y * H) for q in hl[:21]]
                if res.hand_world_landmarks:
                    w[d] = [(q.x, q.y, q.z) for q in res.hand_world_landmarks[d][:21]]
                if res.handedness:
                    sd[d] = SIDES.index(handedness_side(res.handedness[d][0].category_name, mirrored))
                    sc[d] = res.handedness[d][0].score
            pxs.append(p)
            worlds.append(w)
            sides.append(sd)
            scores.append(sc)
            if progress:
                progress(k + 1)
    det = (np.array(pxs), np.array(worlds), np.array(sides), np.array(scores))
    tr = track_hands(*det, (W, H))
    tr.raw = det  # type: ignore[attr-defined]
    return tr


def save_hands(track: HandTrack, path) -> None:
    """Cache the raw per-frame detections (re-tracked on load)."""
    dp, dw, ds, dc = track.raw  # type: ignore[attr-defined]
    np.savez_compressed(path, det_px=dp, det_world=dw, det_side=ds, det_score=dc,
                        frame_size=np.array(track.frame_size))


def load_hands(path) -> HandTrack:
    with np.load(path) as d:
        det = (d["det_px"], d["det_world"], d["det_side"], d["det_score"])
        tr = track_hands(*det, tuple(int(v) for v in d["frame_size"]))
    tr.raw = det  # type: ignore[attr-defined]
    return tr


def tracked_point(px: np.ndarray, point: str = "centroid") -> np.ndarray:
    """(N, 21, 2) -> (N, 2) chosen point."""
    idx = list(POINTS[point])
    return px[:, idx, :].mean(axis=1)


def median_length(arr: np.ndarray, a: int = WRIST, b: int = MIDDLE_MCP) -> float | None:
    d = np.linalg.norm(arr[:, b] - arr[:, a], axis=1)
    d = d[np.isfinite(d)]
    return float(np.median(d)) if d.size else None
