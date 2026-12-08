import numpy as np
import pytest

from gait_pose import joint_kinematics as JK
from gait_pose.events import detect_events
from gait_pose.kinematics import infer_direction
from gait_pose.tremor import analyse_hand, build_signal

from synthetic import walker


def test_cycle_and_tremor_plots(tmp_path):
    pytest.importorskip("matplotlib")
    from gait_pose.plots import plot_cycles, plot_series, plot_tremor
    lm, _ = walker(duration_s=8)
    d = infer_direction(lm)
    ev = detect_events(lm, 30.0, d)
    cyc = JK.gait_cycles(JK.angles_2d(lm, d), ev, 30.0)
    p1 = plot_cycles(str(tmp_path / "c.png"), {"2D image plane": cyc}, "test")
    p2 = plot_series(str(tmp_path / "s.png"), np.arange(lm.shape[0]) / 30.0,
                     {"trunk_tilt_forward": JK.angles_2d(lm, d)["trunk_tilt_forward"]})
    t = np.arange(600) / 60.0
    xy = np.stack([300 + 5 * np.sin(2 * np.pi * 6 * t), np.full(t.size, 200.0)], axis=1)
    r = analyse_hand(build_signal(xy, 60.0, 0.05), 60.0)
    p3 = plot_tremor(str(tmp_path / "t.png"), {"L": r["_plot"]}, 60.0, (2, 15), "cm", "test")
    for p in (p1, p2, p3):
        assert (tmp_path / p.split("/")[-1]).stat().st_size > 10_000
