#!/usr/bin/env python3
"""Render a validation clip: a still hand photo (and its mirror image) moved sinusoidally.

Usage: render_synthetic_tremor.py hand.jpg out.mp4 [--fps 60] [--seconds 12]
Each hand gets a known frequency, amplitude (pixels) and direction, written to
out.json, so `gait-pose tremor` results can be checked against ground truth.
Scale: a 200 px white bar = 10 cm is drawn at the bottom (ref points in the JSON).
"""

import argparse
import json
import subprocess

import cv2
import numpy as np

ap = argparse.ArgumentParser()
ap.add_argument("hand")
ap.add_argument("out")
ap.add_argument("--fps", type=float, default=60.0)
ap.add_argument("--seconds", type=float, default=12.0)
ap.add_argument("--crop-top", type=int, default=260, help="rows to drop from the top of the photo")
ap.add_argument("--seed", type=int, default=0)
args = ap.parse_args()

W, H = 1280, 720
src = cv2.imread(args.hand)[args.crop_top:]
scale = 470 / src.shape[0]
hand = cv2.resize(src, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)
hands = [
    # name, image, centre x, freq Hz, amplitude px (0-peak), direction deg (0 = horizontal, 90 = vertical)
    ("A", hand, 330, 5.0, 6.0, 90.0),
    ("B", cv2.flip(hand, 1), 950, 8.0, 3.0, 30.0),
]
rng = np.random.default_rng(args.seed)
n = int(round(args.seconds * args.fps))
cmd = ["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{W}x{H}", "-r", str(args.fps),
       "-i", "pipe:0", "-c:v", "libx264", "-crf", "16", "-pix_fmt", "yuv420p", args.out]
proc = subprocess.Popen(cmd, stdin=subprocess.PIPE)
for i in range(n):
    t = i / args.fps
    frame = np.full((H, W, 3), 18, np.uint8)
    for name, img, cx, f, a, d in hands:
        disp = a * np.sin(2 * np.pi * f * t)
        dx = disp * np.cos(np.radians(d)) + rng.normal(0, 0.15)
        dy = -disp * np.sin(np.radians(d)) + rng.normal(0, 0.15)
        h, w = img.shape[:2]
        M = np.float32([[1, 0, cx - w / 2 + dx], [0, 1, 40 + dy]])
        warped = cv2.warpAffine(img, M, (W, H), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT,
                                borderValue=(0, 0, 0))
        mask = cv2.warpAffine(np.full((h, w), 255, np.uint8), M, (W, H))
        m = (mask > 128) & (warped.sum(axis=2) > 60)
        frame[m] = warped[m]
    cv2.line(frame, (100, 680), (300, 680), (255, 255, 255), 3)
    proc.stdin.write(frame.tobytes())
proc.stdin.close()
proc.wait()
truth = {"fps": args.fps, "seconds": args.seconds, "ref_points": [100, 680, 300, 680], "ref_cm": 10.0,
         "cm_per_px": 0.05,
         "hands": [{"name": nme, "image_centre_x": cx, "frequency_hz": f, "amplitude_px": a,
                    "amplitude_cm": a * 0.05, "peak_to_peak_cm": 2 * a * 0.05,
                    "rms_cm": a * 0.05 / np.sqrt(2), "direction_deg": d}
                   for nme, _, cx, f, a, d in hands]}
with open(args.out.rsplit(".", 1)[0] + ".json", "w") as fh:
    json.dump(truth, fh, indent=2)
print(args.out)
