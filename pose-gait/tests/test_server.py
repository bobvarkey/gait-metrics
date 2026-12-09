"""HTTP service: validation, and the success path with the analysis subprocess stubbed out."""

import json
import threading
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path
from types import SimpleNamespace

import pytest

from gait_pose import server


@pytest.fixture()
def running(tmp_path):
    server.Handler.data_dir = tmp_path
    httpd = ThreadingHTTPServer(("127.0.0.1", 0), server.Handler)
    t = threading.Thread(target=httpd.serve_forever, daemon=True)
    t.start()
    yield f"http://127.0.0.1:{httpd.server_address[1]}", tmp_path
    httpd.shutdown()
    httpd.server_close()


def _post(url, data=b"", ctype="video/webm"):
    req = urllib.request.Request(url, data=data, method="POST", headers={"Content-Type": ctype})
    try:
        with urllib.request.urlopen(req, timeout=10) as r:
            return r.status, json.loads(r.read())
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read())


def test_health(running):
    base, _ = running
    with urllib.request.urlopen(base + "/api/health", timeout=10) as r:
        body = json.loads(r.read())
    assert set(body) == {"ok", "ffmpeg", "model"}
    assert body["ok"] is True


def test_empty_body_rejected(running):
    base, _ = running
    status, body = _post(base + "/api/analyze", data=b"")
    assert status == 400 and "empty body" in body["error"]


def test_non_video_rejected(running):
    base, _ = running
    status, body = _post(base + "/api/analyze?height_cm=172", data=b"x", ctype="text/plain")
    assert status == 415


def test_calibration_required(running):
    base, _ = running
    status, body = _post(base + "/api/analyze", data=b"x")
    assert status == 400 and "calibration required" in body["error"]


def test_analyze_success_path_returns_metrics_and_file_links(running, monkeypatch):
    base, data_dir = running
    calls = {}

    def fake_run(args, **kwargs):
        calls["args"] = args
        out = Path(args[args.index("-o") + 1])
        out.mkdir(parents=True, exist_ok=True)
        (out / "recording_metrics.json").write_text(json.dumps({
            "metrics": {"cadence_steps_min": 104.2, "gait_speed_m_s": 1.21},
            "kinematics": {"n_cycles": 6},
            "quality": {"frames_analysed": 90},
            "calibration": {"method": "height"},
            "settings": {"mode": "overground"},
        }))
        (out / "recording_annotated.mp4").write_bytes(b"mp4")
        return SimpleNamespace(returncode=0, stdout="", stderr="")

    monkeypatch.setattr(server, "_to_mp4", lambda src, dst: dst.write_bytes(b"converted"))
    monkeypatch.setattr(server, "_needs_reencode", lambda p: True)
    monkeypatch.setattr(server.subprocess, "run", fake_run)

    status, body = _post(base + "/api/analyze?height_cm=172&mode=treadmill", data=b"webm-bytes")
    assert status == 200, body
    assert body["metrics"]["cadence_steps_min"] == 104.2
    assert body["kinematics"] == {"n_cycles": 6}
    assert body["calibration"] == {"method": "height"}
    job = body["job_id"]
    assert body["files"]["recording_annotated.mp4"] == f"/api/jobs/{job}/recording_annotated.mp4"
    assert "--height-cm" in calls["args"] and "172" in calls["args"]
    assert "--mode" in calls["args"] and "treadmill" in calls["args"]

    # the output file is served back
    with urllib.request.urlopen(base + body["files"]["recording_annotated.mp4"], timeout=10) as r:
        assert r.read() == b"mp4"


def test_analysis_failure_is_reported_without_noise(running, monkeypatch):
    base, _ = running
    stderr = "WARNING: [model_load.cc:438] Sparsity\nI0000 00:00 gl_context\ncalibration error: subject outline is cut off"
    monkeypatch.setattr(server, "_to_mp4", lambda src, dst: dst.write_bytes(b"c"))
    monkeypatch.setattr(server, "_needs_reencode", lambda p: True)
    monkeypatch.setattr(server.subprocess, "run",
                        lambda args, **kw: SimpleNamespace(returncode=2, stdout="", stderr=stderr))
    status, body = _post(base + "/api/analyze?height_cm=172", data=b"x")
    assert status == 500
    assert body["error"].endswith("calibration error: subject outline is cut off")
    assert "WARNING" not in body["error"]


def test_job_file_path_traversal_blocked(running):
    base, _ = running
    try:
        urllib.request.urlopen(base + "/api/jobs/" + "a" * 32 + "/..%2Fsecret", timeout=10)
        raise AssertionError("expected 404")
    except urllib.error.HTTPError as e:
        assert e.code == 404
