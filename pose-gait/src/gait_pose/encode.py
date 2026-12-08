"""FFmpeg encode of the annotated frames, keeping the source audio when present."""

from __future__ import annotations

import json
import shutil
import subprocess


def ffmpeg_bin() -> str:
    exe = shutil.which("ffmpeg")
    if not exe:
        raise RuntimeError("ffmpeg not found on PATH; install FFmpeg")
    return exe


def has_audio(path: str) -> bool:
    probe = shutil.which("ffprobe")
    if not probe:
        return False
    out = subprocess.run([probe, "-v", "error", "-select_streams", "a", "-show_entries",
                          "stream=index", "-of", "json", str(path)], capture_output=True, text=True)
    try:
        return bool(json.loads(out.stdout or "{}").get("streams"))
    except json.JSONDecodeError:
        return False


class FfmpegWriter:
    """Pipe raw BGR frames into FFmpeg (H.264 / yuv420p MP4) and mux the original audio."""

    def __init__(self, out_path: str, width: int, height: int, fps: float, audio_src: str | None = None,
                 start_s: float = 0.0, duration_s: float | None = None, crf: int = 20):
        self.width, self.height = width, height
        cmd = [ffmpeg_bin(), "-y", "-loglevel", "error",
               "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{width}x{height}",
               "-r", f"{fps:.6f}", "-i", "pipe:0"]
        audio = bool(audio_src) and has_audio(audio_src)
        if audio:
            if start_s:
                cmd += ["-ss", f"{start_s:.3f}"]
            if duration_s is not None:
                cmd += ["-t", f"{duration_s:.3f}"]
            cmd += ["-i", str(audio_src)]
        cmd += ["-map", "0:v:0"]
        if audio:
            cmd += ["-map", "1:a:0", "-c:a", "aac", "-b:a", "128k", "-shortest"]
        cmd += ["-vf", "pad=ceil(iw/2)*2:ceil(ih/2)*2", "-c:v", "libx264", "-preset", "medium",
                "-crf", str(crf), "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(out_path)]
        self.audio = audio
        self.cmd = cmd
        self.proc = subprocess.Popen(cmd, stdin=subprocess.PIPE)

    def write(self, frame) -> None:
        if frame.shape[1] != self.width or frame.shape[0] != self.height:
            raise ValueError("frame size changed mid-video")
        self.proc.stdin.write(frame.tobytes())

    def close(self) -> None:
        if self.proc.stdin:
            self.proc.stdin.close()
        rc = self.proc.wait()
        if rc != 0:
            raise RuntimeError(f"ffmpeg failed with exit code {rc}")

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.close()
