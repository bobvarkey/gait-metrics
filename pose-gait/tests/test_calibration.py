import json

import numpy as np
import pytest

from gait_pose import calibration as C


def test_reference_scale():
    cal = C.from_reference((100, 200), (400, 600), 250.0)  # 500 px
    assert cal.method == "reference"
    assert cal.cm_per_px == pytest.approx(0.5)
    assert cal.px_per_cm == pytest.approx(2.0)
    assert cal.to_cm([10, 20]).tolist() == pytest.approx([5, 10])


@pytest.mark.parametrize("p1,p2,cm", [((0, 0), (0, 0), 100), ((0, 0), (10, 0), 0), ((0, 0), (10, 0), -5)])
def test_reference_rejects_bad_input(p1, p2, cm):
    with pytest.raises(C.CalibrationError):
        C.from_reference(p1, p2, cm)


def test_parse_points():
    assert C.parse_points("10, 20,30,40") == ((10.0, 20.0), (30.0, 40.0))
    with pytest.raises(C.CalibrationError):
        C.parse_points("1,2,3")


def test_mask_height_skips_frames_touching_edges():
    H = 1000
    boxes = [(0, 0, 50, 700),        # touches top -> skipped
             (0, 100, 50, 999),      # touches bottom -> skipped
             None,
             (0, 150, 50, 849),      # 700 px
             (0, 160, 50, 849)]      # 690 px
    px, used = C.mask_pixel_height(boxes, H, percentile=100)
    assert used == 2
    assert px == pytest.approx(700.0)


def test_mask_height_all_cut_off():
    with pytest.raises(C.CalibrationError):
        C.mask_pixel_height([(0, 0, 10, 50)], 100)


def test_height_calibration():
    cal = C.from_height(170.0, 680.0, 12)
    assert cal.cm_per_px == pytest.approx(0.25)
    assert cal.details["frames_used"] == 12


def test_resolve_priority_and_config(tmp_path):
    cfg_path = tmp_path / "calib.json"
    cfg_path.write_text(json.dumps({"reference": {"p1": [0, 0], "p2": [200, 0], "cm": 100}, "height_cm": 180}))
    cfg = C.load_config(cfg_path)
    boxes = [(0, 100, 10, 459)]  # 360 px
    # config reference wins over config height
    assert C.resolve(config=cfg, mask_bboxes=boxes, frame_height=1000).method == "reference"
    # explicit CLI reference wins over config
    cal = C.resolve(ref_points=((0, 0), (0, 400)), ref_cm=100, config=cfg)
    assert cal.cm_per_px == pytest.approx(0.25)
    # height only
    cal = C.resolve(height_cm=180, mask_bboxes=boxes, frame_height=1000)
    assert cal.method == "subject_height"
    assert cal.cm_per_px == pytest.approx(0.5)
    with pytest.raises(C.CalibrationError):
        C.resolve()
    with pytest.raises(C.CalibrationError):
        C.resolve(ref_points=((0, 0), (1, 1)))
