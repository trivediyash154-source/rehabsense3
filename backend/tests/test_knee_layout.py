"""KNEE limb layout: both IMUs on one leg (shank 0x68, thigh 0x69).

The one-leg prototype wears the two MPU6050s on the same leg, so the server
must not compare them as "left and right legs". These tests pin the contract:
the hello declares the layout, the pipeline reports a knee angle that tracks
the simulated truth, the activity model sees the shank IMU only, and no
bilateral asymmetry is invented. Synthetic data only; nothing here says how
accurate the angle is on the physical device.
"""

from __future__ import annotations

import numpy as np
import pytest
from pydantic import ValidationError

from app.core.config import get_settings
from app.hardware.protocol_v2 import DualSample, HelloV2
from app.simulator.dual_imu import KneeImuModel
from app.simulator.dual_imu_simulator import build_hello


def knee_hello(**over) -> HelloV2:
    h = build_hello(device_id="knee-test", rate_hz=100, placement="SHANK", right=True, force=True,
                    scenario="ONE_LEG_KNEE", device_key=None, layout="KNEE", leg="LEFT")
    h.update(over)
    return HelloV2.model_validate(h)


def run_knee_session(exercise="SQUAT", seed=3, seconds=55, flip=None):
    from app.sensing.processor import DualSessionProcessor

    s = get_settings()
    h = knee_hello()
    model = KneeImuModel(exercise=exercise, seed=seed, force_sides=("LEFT",),
                         still_s=s.hw_calibration_health_s + s.hw_calibration_still_s + 1.0,
                         calib_move_s=s.hw_calibration_movement_s)
    proc = DualSessionProcessor(1, exercise, h)
    proc.on_connect(h)
    cols, rows, updates = None, [], []
    n = int(seconds * 100)
    for k in range(0, n, 10):
        batch = [DualSample(ts=i / 100, seq=i, **model.sample(i / 100)) for i in range(k, k + 10)]
        for ev in proc.process(batch, arrival=1000 + k / 100):
            if ev.type == "hw_sensor_frame":
                cols = ev.payload["columns"]
                rows += ev.payload["rows"]
            elif ev.type == "hw_ml_update":
                updates.append(ev.payload)
    return proc, model, cols, rows, updates, proc.finalize()


def test_knee_hello_is_validated():
    h = knee_hello()
    assert h.limb_layout.value == "KNEE" and h.leg.value == "LEFT"
    assert [(i.side.value, i.placement.value) for i in h.imus] == [("LEFT", "SHANK"), ("RIGHT", "THIGH")]
    with pytest.raises(ValidationError, match="needs leg"):
        knee_hello(leg=None)
    bad = knee_hello().model_dump(mode="json")
    bad["imus"][1]["placement"] = "SHANK"
    with pytest.raises(ValidationError, match="must be the THIGH IMU"):
        HelloV2.model_validate(bad)
    bad = knee_hello().model_dump(mode="json")
    bad["force_channels"][0]["side"] = "RIGHT"
    with pytest.raises(ValidationError, match="same leg"):
        HelloV2.model_validate(bad)
    plain = HelloV2.model_validate(build_hello(device_id="d", rate_hz=100, placement="SHANK", right=True,
                                               force=True, scenario="S", device_key=None))
    assert plain.limb_layout.value == "BILATERAL" and plain.leg is None
    with pytest.raises(ValidationError, match="only meaningful"):
        HelloV2.model_validate(plain.model_dump(mode="json") | {"leg": "LEFT"})


@pytest.mark.parametrize("exercise", ["SQUAT", "SIT_TO_STAND"])
def test_knee_angle_tracks_simulated_truth(exercise):
    proc, model, cols, rows, _, summary = run_knee_session(exercise)
    assert cols[-1] == "knee_deg"
    ki = cols.index("knee_deg")
    t = np.array([r[0] for r in rows])
    knee = np.array([np.nan if r[ki] is None else r[ki] for r in rows], dtype=float)
    truth = np.array([model.knee_at_device_time(x + proc.t0) for x in t])
    ok = np.isfinite(knee)
    assert ok.mean() > 0.95
    err = np.abs(knee[ok] - truth[ok])
    assert np.median(err) < 5.0 and np.percentile(err, 95) < 8.0
    assert np.nanmax(knee) == pytest.approx(truth.max(), abs=6.0)

    k = summary["knee"]
    assert summary["limb_layout"] == "KNEE" and k["available"] and k["leg"] == "LEFT"
    assert k["repetitions"] >= 10
    assert k["rom_deg_mean"] == pytest.approx(model.knee_peak_deg, abs=10.0)
    assert summary["rom_deg"] == k["rom_deg_mean"]
    # Repetitions are counted once, on the knee, for the leg the device is on.
    assert set(summary["repetition_summary"]) == {"LEFT"}


def test_knee_layout_never_compares_thigh_with_shank_as_two_legs():
    _, _, _, _, updates, summary = run_knee_session(seconds=35)
    assert updates
    assert all(u["bilateral"]["status"] == "SINGLE_SIDE" for u in updates)
    assert summary["bilateral"]["status"] == "SINGLE_SIDE"
    assert "knee layout" in summary["bilateral"]["message"].lower()
    # The activity model sees the shank IMU only (single-side model, if loaded).
    acts = [u["activity"] for u in updates if u["activity"]["status"] in ("OK", "LOW_CONFIDENCE")]
    for a in acts:
        assert a["input_kind"] != "bilateral"
        assert a["domain"]["device_placements"] == {"LEFT": "SHANK"}


def test_calibration_signs_each_segment_so_the_knee_bend_is_positive(monkeypatch):
    """Even if the SVD axis comes out the other way round, the knee stays positive."""
    from app.sensing import calibration

    real = calibration.principal_axis
    monkeypatch.setattr(calibration, "principal_axis",
                        lambda g, *a, **kw: (None if (ax := real(g, *a, **kw)) is None else -ax))
    proc, model, cols, rows, _, summary = run_knee_session(seconds=40)
    checks = {c["key"]: c for c in summary["calibration"]["checks"]}
    detail = checks["baseline_movement"]["detail"]
    assert all(detail[s]["axis_flipped_for_knee"] for s in ("LEFT", "RIGHT"))
    ki = cols.index("knee_deg")
    knee = np.array([np.nan if r[ki] is None else r[ki] for r in rows], dtype=float)
    assert np.nanmax(knee) > 60 and np.nanmin(knee) > -15
