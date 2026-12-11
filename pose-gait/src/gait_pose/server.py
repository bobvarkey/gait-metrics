"""Local HTTP service: receive a recorded walking clip, run `gait-pose analyze`, return metrics.

Standard library only (no extra dependencies). Intended for localhost use from the
web app's "Record gait" page.

    gait-pose serve --port 8777 --data-dir ./gait_jobs

Endpoints
    GET  /api/health                       -> {"ok": true, "ffmpeg": bool, "model": bool}
    POST /api/analyze?height_cm=172        -> body = raw video bytes (Content-Type video/*)
                                              optional: ref_points=x1,y1,x2,y2&ref_cm=300
                                                        mode=overground|treadmill
                                                        direction=auto|left|right
                                              returns {"job_id", "metrics", "kinematics", "quality",
                                                       "calibration", "files": {name: url}}
    GET  /api/jobs/<job_id>/<filename>     -> output file (annotated mp4, png, csv, json)

Jobs run one at a time (MediaPipe is heavy); requests queue behind the lock.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import threading
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

MAX_UPLOAD_BYTES = 800 * 1024 * 1024
ALLOWED_ORIGINS = ("http://localhost:8080", "http://127.0.0.1:8080", "http://localhost:5173")
_JOB_RE = re.compile(r"^[0-9a-f]{32}$")
_FILE_RE = re.compile(r"^[A-Za-z0-9._-]+$")
_run_lock = threading.Lock()


def _ffmpeg_ok() -> bool:
    return shutil.which("ffmpeg") is not None and shutil.which("ffprobe") is not None


def _model_ok() -> bool:
    try:
        from .pose import model_path  # local import keeps startup light
    except ImportError:  # OpenCV/MediaPipe not installed -> pose model unavailable
        return False

    return model_path().exists()


def _to_mp4(src: Path, dst: Path) -> None:
    """Re-encode a browser recording (webm/mp4) to H.264 mp4 that OpenCV reads reliably."""
    cmd = ["ffmpeg", "-y", "-loglevel", "error", "-i", str(src),
           "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-pix_fmt", "yuv420p",
           "-an", str(dst)]
    res = subprocess.run(cmd, capture_output=True, text=True)
    if res.returncode != 0 or not dst.exists():
        raise RuntimeError(f"ffmpeg could not convert the recording: {res.stderr.strip()[-400:]}")


_LOG_NOISE = re.compile(r"^(WARNING|INFO|E0000|W0000|I0000|\s*===|\./third_party)")


def _useful_error(text: str) -> str:
    """Last meaningful lines of a subprocess' output, with MediaPipe/TFLite log noise removed."""
    lines = [ln for ln in text.splitlines() if ln.strip() and not _LOG_NOISE.match(ln)]
    return "\n".join(lines[-6:])[-1500:] or "no error output"


def _check_calibration(params: dict) -> None:
    """Raise ValueError unless the request has a usable calibration (checked before any upload work)."""
    if params.get("ref_points"):
        if not params.get("ref_cm"):
            raise ValueError("ref_points needs ref_cm (the real length in cm)")
        return
    if not params.get("height_cm"):
        raise ValueError("calibration required: pass height_cm, or ref_points with ref_cm")


def _analyze_args(params: dict, video: Path, out_dir: Path) -> list[str]:
    _check_calibration(params)
    args = [sys.executable, "-m", "gait_pose", "analyze", str(video), "-o", str(out_dir), "--quiet"]
    if params.get("ref_points"):
        args += ["--ref-points", params["ref_points"], "--ref-cm", params["ref_cm"]]
    else:
        args += ["--height-cm", params["height_cm"]]
    if params.get("mode") in ("overground", "treadmill"):
        args += ["--mode", params["mode"]]
    if params.get("direction") in ("auto", "left", "right"):
        args += ["--direction", params["direction"]]
    return args


def run_job(data_dir: Path, body: bytes, content_type: str, params: dict) -> dict:
    job_id = uuid.uuid4().hex
    job_dir = data_dir / job_id
    job_dir.mkdir(parents=True, exist_ok=True)
    ext = ".mp4" if "mp4" in content_type else ".webm"
    raw = job_dir / f"upload{ext}"
    raw.write_bytes(body)
    video = job_dir / "recording.mp4"
    if ext == ".mp4" and not _needs_reencode(raw):
        shutil.copyfile(raw, video)
    else:
        _to_mp4(raw, video)

    out_dir = job_dir / "out"
    args = _analyze_args(params, video, out_dir)
    with _run_lock:
        res = subprocess.run(args, capture_output=True, text=True, timeout=60 * 30,
                             env={**os.environ, "PYTHONUNBUFFERED": "1"})
    if res.returncode != 0:
        raise RuntimeError(f"gait-pose analyze failed: {_useful_error(res.stderr or res.stdout)}")

    report_path = out_dir / "recording_metrics.json"
    if not report_path.exists():
        raise RuntimeError("analysis finished but no metrics file was written")
    report = json.loads(report_path.read_text())
    files = {p.name: f"/api/jobs/{job_id}/{p.name}" for p in out_dir.iterdir() if p.is_file()}
    return {
        "job_id": job_id,
        "metrics": report.get("metrics"),
        "kinematics": report.get("kinematics"),
        "quality": report.get("quality"),
        "calibration": report.get("calibration"),
        "settings": report.get("settings"),
        "files": files,
    }


def _needs_reencode(path: Path) -> bool:
    """True if an mp4 needs re-encoding (e.g. not H.264); browsers record H.264 mp4 on Safari."""
    res = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0",
                          "-show_entries", "stream=codec_name", "-of", "default=nw=1:nk=1", str(path)],
                         capture_output=True, text=True)
    return res.stdout.strip() != "h264"


class Handler(BaseHTTPRequestHandler):
    server_version = "gait-pose-serve/0.2"
    data_dir: Path = Path("gait_jobs")

    def log_message(self, format, *args):  # quieter default logging
        sys.stderr.write("[gait-pose serve] " + (format % args) + "\n")

    def _cors(self):
        origin = self.headers.get("Origin", "")
        if origin in ALLOWED_ORIGINS:
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Vary", "Origin")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")

    def _json(self, status: int, payload: dict):
        body = json.dumps(payload, default=str).encode()
        self.send_response(status)
        self._cors()
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        self.send_response(204)
        self._cors()
        self.end_headers()

    def do_GET(self):
        url = urlparse(self.path)
        if url.path == "/api/health":
            return self._json(200, {"ok": True, "ffmpeg": _ffmpeg_ok(), "model": _model_ok()})
        m = re.fullmatch(r"/api/jobs/([0-9a-f]{32})/([A-Za-z0-9._-]+)", url.path)
        if m:
            job_id, name = m.groups()
            path = self.data_dir / job_id / "out" / name
            if not (_JOB_RE.match(job_id) and _FILE_RE.match(name) and path.is_file()):
                return self._json(404, {"error": "not found"})
            ctype = {".mp4": "video/mp4", ".png": "image/png", ".csv": "text/csv",
                     ".json": "application/json", ".trc": "text/plain", ".mot": "text/plain"}.get(
                path.suffix, "application/octet-stream")
            data = path.read_bytes()
            self.send_response(200)
            self._cors()
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)
            return
        return self._json(404, {"error": "not found"})

    def do_POST(self):
        url = urlparse(self.path)
        if url.path != "/api/analyze":
            return self._json(404, {"error": "not found"})
        length = int(self.headers.get("Content-Length") or 0)
        if length <= 0:
            return self._json(400, {"error": "empty body: send the recorded video as the request body"})
        if length > MAX_UPLOAD_BYTES:
            return self._json(413, {"error": "recording too large"})
        ctype = self.headers.get("Content-Type", "")
        if not ctype.startswith("video/"):
            return self._json(415, {"error": "Content-Type must be video/webm or video/mp4"})
        q = {k: v[0] for k, v in parse_qs(url.query).items()}
        try:
            _check_calibration(q)
        except ValueError as e:
            self.rfile.read(length)  # drain the body so the connection stays usable
            return self._json(400, {"error": str(e)})
        body = self.rfile.read(length)
        try:
            result = run_job(self.data_dir, body, ctype, q)
        except ValueError as e:
            return self._json(400, {"error": str(e)})
        except Exception as e:  # report analysis failures to the UI, don't crash the server
            return self._json(500, {"error": str(e)})
        return self._json(200, result)


def serve(host: str = "127.0.0.1", port: int = 8777, data_dir: str = "gait_jobs") -> None:
    Path(data_dir).mkdir(parents=True, exist_ok=True)
    Handler.data_dir = Path(data_dir).resolve()
    httpd = ThreadingHTTPServer((host, port), Handler)
    print(f"gait-pose service on http://{host}:{port} (jobs in {Handler.data_dir})", flush=True)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        httpd.server_close()


def add_serve_parser(sub) -> None:
    sv = sub.add_parser("serve", help="run the local HTTP service used by the web app's Record gait page")
    sv.add_argument("--host", default="127.0.0.1")
    sv.add_argument("--port", type=int, default=8777)
    sv.add_argument("--data-dir", default="gait_jobs")
