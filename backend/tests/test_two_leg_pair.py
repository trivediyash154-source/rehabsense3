"""Two-leg recordings: one one-leg (KNEE) module per leg, compared side by side.

    POST /api/sessions/pair            -> LEFT + RIGHT sessions, cross-linked
    /ws/ingest/v2/auto                 -> each module joins its own leg's session
    GET  /api/sessions/{id}/pair-comparison
                                       -> per-leg knee metrics + LSI / asymmetry

SYNTHETIC DATA only: the left (operated) leg is simulated with a smaller
knee bend than the right one, and the comparison must say so.
"""

from __future__ import annotations


import pytest

from app.core.config import get_settings
from app.services.pair_service import compare_metrics
from app.simulator.dual_imu import KneeImuModel
from app.simulator.dual_imu_simulator import build_hello

RATE = 100.0
BATCH = 10


def _flush(ws) -> None:
    ws.send_json({"type": "ping"})
    while ws.receive_json()["type"] != "pong":
        pass


def _knee_hello(leg: str) -> dict:
    return build_hello(device_id=f"knee-{leg.lower()}-test", rate_hz=RATE, placement="SHANK",
                       right=True, force=True, scenario="ONE_LEG_KNEE", device_key=None,
                       layout="KNEE", leg=leg)


def _knee_model(ack: dict, leg: str, peak: float, seed: int) -> KneeImuModel:
    m = KneeImuModel(exercise="SQUAT", seed=seed, force_sides=(leg,),
                     still_s=ack["calibration_health_seconds"] + ack["calibration_still_seconds"] + 1.0,
                     calib_move_s=ack["calibration_movement_seconds"])
    m.knee_peak_deg = peak
    return m


def _stream(ws, model, seconds: float) -> None:
    batch = []
    for i in range(int(seconds * RATE)):
        batch.append({"ts": round(i / RATE, 4), "seq": i, **model.sample(i / RATE)})
        if len(batch) == BATCH:
            ws.send_json({"type": "data", "samples": batch})
            batch = []
    if batch:
        ws.send_json({"type": "data", "samples": batch})
    _flush(ws)


def _pair(client, clinician, patient_record) -> tuple[dict, dict]:
    r = client.post("/api/sessions/pair", headers=clinician["headers"],
                    json={"patient_id": patient_record["id"], "exercise_type": "SQUAT"})
    assert r.status_code == 201, r.text
    body = r.json()
    return body["left"], body["right"]


def test_pair_creation_links_the_two_legs(client, clinician, patient_record):
    left, right = _pair(client, clinician, patient_record)
    assert left["leg"] == "LEFT" and right["leg"] == "RIGHT"
    assert left["pair_session_id"] == right["id"] and right["pair_session_id"] == left["id"]
    assert left["status"] == right["status"] == "ACTIVE"

    cmp = client.get(f"/api/sessions/{right['id']}/pair-comparison", headers=clinician["headers"])
    assert cmp.status_code == 200, cmp.text
    body = cmp.json()
    assert body["left_session_id"] == left["id"] and body["right_session_id"] == right["id"]
    assert body["both_ready"] is False and "Waiting" in body["verdict"]
    assert body["operated_leg"] == "LEFT"

    for sid in (left["id"], right["id"]):
        client.post(f"/api/sessions/{sid}/end", headers=clinician["headers"], json={})


def test_pair_comparison_needs_a_pair(client, clinician, patient_record):
    r = client.post("/api/sessions", headers=clinician["headers"],
                    json={"patient_id": patient_record["id"], "exercise_type": "SQUAT"})
    sid = r.json()["id"]
    assert r.json()["leg"] is None and r.json()["pair_session_id"] is None
    cmp = client.get(f"/api/sessions/{sid}/pair-comparison", headers=clinician["headers"])
    assert cmp.status_code == 409
    client.post(f"/api/sessions/{sid}/end", headers=clinician["headers"], json={})


def test_two_modules_auto_join_and_compare(client, clinician, patient_record):
    headers = clinician["headers"]
    left, right = _pair(client, clinician, patient_record)

    with client.websocket_connect("/ws/ingest/v2/auto") as dev_l, \
            client.websocket_connect("/ws/ingest/v2/auto") as dev_r:
        dev_l.send_json(_knee_hello("LEFT"))
        ack_l = dev_l.receive_json()
        dev_r.send_json(_knee_hello("RIGHT"))
        ack_r = dev_r.receive_json()
        assert ack_l["type"] == ack_r["type"] == "hello_ack"
        # Each module lands in its own leg's session.
        assert ack_l["session_id"] == left["id"]
        assert ack_r["session_id"] == right["id"]

        # Operated (left) leg bends less than the right one.
        _stream(dev_l, _knee_model(ack_l, "LEFT", 70.0, seed=5), 50.0)
        _stream(dev_r, _knee_model(ack_r, "RIGHT", 95.0, seed=6), 50.0)

        live = client.get(f"/api/sessions/{left['id']}/pair-comparison", headers=headers).json()
        assert live["live"] is True and live["ended"] is False
        assert live["both_ready"] is True, live
        legs = live["legs"]
        assert legs["LEFT"]["source"] == legs["RIGHT"]["source"] == "LIVE"
        assert legs["LEFT"]["device_id"] == "knee-left-test"
        assert legs["LEFT"]["repetitions"] >= 3 and legs["RIGHT"]["repetitions"] >= 3
        assert legs["LEFT"]["peak_flexion_deg"] < legs["RIGHT"]["peak_flexion_deg"]
        rom = next(m for m in live["metrics"] if m["key"] == "rom_deg_mean")
        assert rom["lower_side"] == "LEFT"
        assert rom["lsi_pct"] is not None and rom["lsi_pct"] < 90.0
        assert rom["status"] == "BELOW_REFERENCE"
        assert "involved (left) leg" in live["verdict"]

    for sid in (left["id"], right["id"]):
        r = client.post(f"/api/sessions/{sid}/end", headers=headers, json={})
        assert r.status_code == 200, r.text
        assert r.json()["summary"]["knee"]["peak_flexion_deg_session"] is not None

    stored = client.get(f"/api/sessions/{right['id']}/pair-comparison", headers=headers).json()
    assert stored["ended"] is True and stored["live"] is False
    assert stored["legs"]["LEFT"]["source"] == stored["legs"]["RIGHT"]["source"] == "STORED"
    assert stored["legs"]["LEFT"]["repetitions"] == legs["LEFT"]["repetitions"]
    assert len(stored["legs"]["RIGHT"]["rep_rom_deg"]) == stored["legs"]["RIGHT"]["repetitions"]
    rom = next(m for m in stored["metrics"] if m["key"] == "rom_deg_mean")
    assert rom["lsi_pct"] < 90.0


def test_auto_join_without_a_waiting_session(client):
    from app.db.database import SessionLocal
    from app.db.models.session import Session as SessionModel, SessionStatus

    db = SessionLocal()
    try:
        # Nothing waiting at all: no RIGHT-leg session and no fresh one-board
        # session a KNEE board could fall back to.
        for s in db.query(SessionModel).filter(SessionModel.status == SessionStatus.ACTIVE):
            s.status = SessionStatus.CANCELLED
        db.commit()
    finally:
        db.close()
    with client.websocket_connect("/ws/ingest/v2/auto") as dev:
        dev.send_json(_knee_hello("RIGHT"))
        msg = dev.receive_json()
        assert msg["type"] == "error" and msg["code"] == "NO_WAITING_SESSION"
        assert "right leg" in msg["message"]


def test_auto_join_can_be_disabled(client, monkeypatch):
    monkeypatch.setattr(get_settings(), "allow_auto_join", False)
    with client.websocket_connect("/ws/ingest/v2/auto") as dev:
        msg = dev.receive_json()
        assert msg["code"] == "AUTO_JOIN_DISABLED"


def _leg(**kw) -> dict:
    base = {"knee_available": True, "repetitions": None, "rom_deg_mean": None, "rom_deg_max": None,
            "peak_flexion_deg": None, "peak_velocity_dps_mean": None, "duration_s_mean": None,
            "smoothness_sparc_mean": None}
    return base | kw


def test_comparison_math():
    out = compare_metrics(_leg(rom_deg_mean=80.0, duration_s_mean=2.0, repetitions=10),
                          _leg(rom_deg_mean=100.0, duration_s_mean=2.5, repetitions=10), "LEFT")
    rom = next(m for m in out["metrics"] if m["key"] == "rom_deg_mean")
    assert rom["difference"] == -20.0
    assert rom["asymmetry_pct"] == pytest.approx(20.0)
    assert rom["lsi_pct"] == pytest.approx(80.0)
    assert rom["status"] == "BELOW_REFERENCE" and rom["lower_side"] == "LEFT"
    reps = next(m for m in out["metrics"] if m["key"] == "repetitions")
    assert reps["lsi_pct"] == 100.0 and reps["status"] == "OK"
    # No direction for duration: no LSI, only the difference / asymmetry.
    dur = next(m for m in out["metrics"] if m["key"] == "duration_s_mean")
    assert dur["lsi_pct"] is None and dur["asymmetry_pct"] == pytest.approx(20.0)
    assert dur["status"] == "DIFFERS"
    # Operated RIGHT: LSI is right / left.
    out = compare_metrics(_leg(rom_deg_mean=80.0), _leg(rom_deg_mean=100.0), "RIGHT")
    rom = next(m for m in out["metrics"] if m["key"] == "rom_deg_mean")
    assert rom["lsi_pct"] == pytest.approx(125.0) and rom["status"] == "OK"
    # A leg without knee data blocks the verdict.
    out = compare_metrics(_leg(knee_available=False), _leg(rom_deg_mean=90.0), "LEFT")
    assert out["both_ready"] is False and "left leg" in out["verdict"]


def test_knee_board_falls_back_to_a_fresh_one_board_session(client, clinician, patient_record):
    """One-leg page + auto-join: a KNEE board takes a just-started session with no leg."""
    from app.db.database import SessionLocal
    from app.db.models.session import Session as SessionModel, SessionStatus

    db = SessionLocal()
    try:
        for s in db.query(SessionModel).filter(SessionModel.status == SessionStatus.ACTIVE):
            s.status = SessionStatus.CANCELLED
        db.commit()
    finally:
        db.close()
    r = client.post("/api/sessions", headers=clinician["headers"],
                    json={"patient_id": patient_record["id"], "exercise_type": "SQUAT"})
    sid = r.json()["id"]
    with client.websocket_connect("/ws/ingest/v2/auto") as dev:
        dev.send_json(_knee_hello("LEFT"))
        ack = dev.receive_json()
        assert ack["type"] == "hello_ack" and ack["session_id"] == sid
    client.post(f"/api/sessions/{sid}/end", headers=clinician["headers"], json={})


def test_recordings_list_and_report_after_both_legs_end(client, clinician, patient_record):
    """A finished two-leg recording is listed for the 3D replay, and ending the
    second leg generates the patient's report with a left vs right section."""
    headers = clinician["headers"]
    left, right = _pair(client, clinician, patient_record)
    with client.websocket_connect("/ws/ingest/v2/auto") as dev_l, \
            client.websocket_connect("/ws/ingest/v2/auto") as dev_r:
        dev_l.send_json(_knee_hello("LEFT"))
        ack_l = dev_l.receive_json()
        dev_r.send_json(_knee_hello("RIGHT"))
        ack_r = dev_r.receive_json()
        assert ack_l["session_id"] == left["id"] and ack_r["session_id"] == right["id"]
        _stream(dev_l, _knee_model(ack_l, "LEFT", 70.0, seed=11), 40.0)
        _stream(dev_r, _knee_model(ack_r, "RIGHT", 95.0, seed=12), 40.0)

    before = client.get(f"/api/reports?patient_id={patient_record['id']}", headers=headers).json()["total"]
    client.post(f"/api/sessions/{left['id']}/end", headers=headers, json={})
    mid = client.get(f"/api/reports?patient_id={patient_record['id']}", headers=headers).json()["total"]
    assert mid == before  # one leg still recording: no report yet
    client.post(f"/api/sessions/{right['id']}/end", headers=headers, json={})
    reports = client.get(f"/api/reports?patient_id={patient_record['id']}", headers=headers).json()
    assert reports["total"] == before + 1
    newest = reports["items"][0]
    assert newest["status"] == "READY"
    pdf = client.get(f"/api/reports/{newest['id']}/pdf", headers=headers)
    assert pdf.status_code == 200 and pdf.content[:4] == b"%PDF"

    rec = client.get(f"/api/sessions/recordings?patient_id={patient_record['id']}", headers=headers)
    assert rec.status_code == 200, rec.text
    item = next(i for i in rec.json()["items"] if i["id"] == left["id"])
    assert item["kind"] == "PAIR"
    assert [g["leg"] for g in item["legs"]] == ["LEFT", "RIGHT"]
    assert [g["session_id"] for g in item["legs"]] == [left["id"], right["id"]]
    assert all(g["trace_rows"] >= 20 for g in item["legs"])
    trace = client.get(f"/api/sessions/{right['id']}/trace", headers=headers).json()
    assert "knee_deg" in trace["columns"]
