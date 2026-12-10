"""Two-leg recordings: one session per leg, compared side by side.

Each leg wears its own one-leg (KNEE layout) module: ESP32 + shank IMU +
thigh IMU + heel FSR. Each module streams into its own session, so the
calibration, repetition detection and knee angle of one leg can never mix
with the other. A pair is two sessions created together, cross-linked by
`pair_session_id`, with `leg` set to LEFT and RIGHT.

The comparison is computed from each leg's own numbers:

    difference   = left - right
    asymmetry %  = |left - right| / max(|left|, |right|) * 100
    LSI %        = operated leg / non-operated leg * 100   (limb symmetry index)

LSI >= 90 % is the threshold most return-to-sport criteria use for strength
and hop tests after ACL reconstruction. It is shown as a reference for these
knee-angle numbers, which are not yet validated against a goniometer.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session as DbSession

from app.db.models.patient import PatientProfile
from app.db.models.sensing import RepetitionResult
from app.db.models.session import ExerciseType, Session as SessionModel, SessionStatus
from app.db.models.user import User
from app.services import session_service
from app.services.hw_registry import hw_registry

LEGS = ("LEFT", "RIGHT")
LSI_REFERENCE_PCT = 90.0
AUTO_JOIN_MAX_AGE = timedelta(hours=3)
ONE_BOARD_FALLBACK_AGE = timedelta(minutes=15)
MAX_REP_LIST = 60

# (key, label, unit, higher_is_better). higher_is_better None: no direction,
# so no LSI is computed (a difference is still shown).
METRICS = (
    ("repetitions", "Repetitions", "", True),
    ("rom_deg_mean", "Knee range of motion, mean per rep", "deg", True),
    ("rom_deg_max", "Knee range of motion, best rep", "deg", True),
    ("peak_flexion_deg", "Peak knee flexion", "deg", True),
    ("peak_velocity_dps_mean", "Peak knee angular velocity, mean", "deg/s", True),
    ("duration_s_mean", "Rep duration, mean", "s", None),
    ("smoothness_sparc_mean", "Smoothness (SPARC, closer to 0 is smoother)", "", None),
)


def create_pair(db: DbSession, *, patient: PatientProfile, exercise_type: ExerciseType,
                actor: User | None, idempotency_key: str | None = None
                ) -> tuple[SessionModel, SessionModel]:
    """Open the LEFT and RIGHT sessions of a two-leg recording."""
    sessions = {}
    for leg in LEGS:
        key = f"{idempotency_key}:{leg}" if idempotency_key else None
        s = session_service.create_session(db, patient=patient, exercise_type=exercise_type,
                                           actor=actor, idempotency_key=key)
        s.leg = leg
        sessions[leg] = s
    db.flush()
    sessions["LEFT"].pair_session_id = sessions["RIGHT"].id
    sessions["RIGHT"].pair_session_id = sessions["LEFT"].id
    db.flush()
    return sessions["LEFT"], sessions["RIGHT"]


def pair_of(db: DbSession, session: SessionModel) -> tuple[SessionModel, SessionModel] | None:
    """(left, right) for a session that is part of a pair, else None."""
    if session.pair_session_id is None or session.leg not in LEGS:
        return None
    other = db.get(SessionModel, session.pair_session_id)
    if other is None or other.leg not in LEGS or other.leg == session.leg:
        return None
    return (session, other) if session.leg == "LEFT" else (other, session)


def find_waiting_session(db: DbSession, leg: str | None, device_id: str | None = None
                         ) -> int | None:
    """The session an auto-joining device should stream into.

    A KNEE module (leg LEFT/RIGHT) joins the newest ACTIVE session started for
    its leg (a two-leg recording). If there is none, it takes a one-board
    session (no leg) started in the last few minutes that no device has
    streamed into yet, so the one-leg page works with auto-join too. A device
    without a leg joins the newest ACTIVE one-board session.

    Only sessions started in the last AUTO_JOIN_MAX_AGE are considered, so a
    recording someone forgot to end cannot capture a board days later. A
    session another device is streaming into right now is skipped; a module
    that dropped out rejoins its own session.
    """
    now = datetime.now(timezone.utc)
    rows = db.execute(
        select(SessionModel.id, SessionModel.leg, SessionModel.started_at,
               SessionModel.protocol_version)
        .where(SessionModel.status == SessionStatus.ACTIVE)
        .order_by(SessionModel.started_at.desc(), SessionModel.id.desc())
        .limit(50)
    ).all()

    def age(started: datetime) -> timedelta:
        if started.tzinfo is None:
            started = started.replace(tzinfo=timezone.utc)
        return now - started

    def free(sid: int) -> bool:
        hw = hw_registry.get(sid)
        if hw is None:
            return True
        # Same module coming back after a dropout: rejoin its own session.
        return not hw.attached and (device_id is None or hw.processor.hello.device_id == device_id)

    recent = [r for r in rows if age(r.started_at) <= AUTO_JOIN_MAX_AGE]
    if leg in LEGS:
        for r in recent:
            if r.leg == leg and free(r.id):
                return r.id
        for r in recent:
            if (r.leg is None and r.protocol_version is None
                    and age(r.started_at) <= ONE_BOARD_FALLBACK_AGE and free(r.id)):
                return r.id
        return None
    for r in recent:
        if r.leg is None and free(r.id):
            return r.id
    return None


# ---------------------------------------------------------------------- #
# Per-leg metrics
# ---------------------------------------------------------------------- #

def _empty(leg: str, session: SessionModel) -> dict:
    return {
        "leg": leg, "session_id": session.id, "status": session.status.value,
        "source": "NONE", "device_id": None, "connected": False,
        "calibration_phase": None, "knee_available": False, "reason": None,
        "duration_s": None, "rep_rom_deg": [],
        **{key: None for key, *_ in METRICS},
    }


async def _live_metrics(leg: str, session: SessionModel) -> dict | None:
    hw = hw_registry.get(session.id)
    if hw is None:
        return None
    p = hw.processor
    out = _empty(leg, session)
    async with hw.lock:
        out["source"] = "LIVE"
        out["device_id"] = p.hello.device_id
        out["connected"] = bool(hw.attached and p.connected)
        out["calibration_phase"] = p.calibrator.phase.value
        out["duration_s"] = round(p.clock, 1)
        if not p.layout.knee:
            out["reason"] = ("This module is not in the one-leg KNEE layout, so it has no knee "
                             "angle to compare.")
            return out
        knee = p._knee_summary()
        reps = p.reps[p.layout.leg or leg]
        out["rep_rom_deg"] = [round(r.amplitude_deg, 1) for r in reps][-MAX_REP_LIST:]
    _fill_from_knee(out, knee)
    return out


def _stored_metrics(db: DbSession, leg: str, session: SessionModel) -> dict:
    out = _empty(leg, session)
    summary = session.summary or {}
    knee = summary.get("knee")
    if not knee:
        out["reason"] = ("No knee data was recorded for this leg." if session.status
                         is not SessionStatus.ACTIVE else "Waiting for this leg's module to connect.")
        return out
    out["source"] = "STORED"
    out["device_id"] = (summary.get("device") or {}).get("device_id")
    out["duration_s"] = summary.get("duration_s")
    out["calibration_phase"] = "COMPLETE" if knee.get("available") else None
    rows = db.execute(select(RepetitionResult.rom_proxy_deg).where(
        RepetitionResult.session_id == session.id, RepetitionResult.side == leg,
    ).order_by(RepetitionResult.t_start)).scalars().all()
    out["rep_rom_deg"] = [round(float(v), 1) for v in rows][-MAX_REP_LIST:]
    _fill_from_knee(out, knee)
    return out


def _fill_from_knee(out: dict, knee: dict) -> None:
    out["knee_available"] = bool(knee.get("available"))
    if not out["knee_available"] and not out["reason"]:
        out["reason"] = knee.get("reason") or "Knee angle not available: recalibrate this leg."
    out["repetitions"] = knee.get("repetitions")
    for key in ("rom_deg_mean", "rom_deg_max", "peak_velocity_dps_mean",
                "duration_s_mean", "smoothness_sparc_mean"):
        out[key] = knee.get(key)
    out["peak_flexion_deg"] = knee.get("peak_flexion_deg_session", knee.get("peak_flexion_deg_max"))


async def leg_metrics(db: DbSession, leg: str, session: SessionModel) -> dict:
    live = await _live_metrics(leg, session)
    return live if live is not None else _stored_metrics(db, leg, session)


# ---------------------------------------------------------------------- #
# Comparison
# ---------------------------------------------------------------------- #

def _num(v) -> float | None:
    return float(v) if isinstance(v, (int, float)) else None


def compare_metrics(left: dict, right: dict, operated_leg: str | None) -> dict:
    """Pure function: per-metric difference, asymmetry and LSI."""
    operated = operated_leg if operated_leg in LEGS else None
    healthy = None if operated is None else ("RIGHT" if operated == "LEFT" else "LEFT")
    by_leg = {"LEFT": left, "RIGHT": right}
    rows = []
    for key, label, unit, higher_better in METRICS:
        lv, rv = _num(left.get(key)), _num(right.get(key))
        row = {"key": key, "label": label, "unit": unit, "left": lv, "right": rv,
               "difference": None, "asymmetry_pct": None, "lsi_pct": None,
               "lower_side": None, "status": "NO_DATA"}
        if lv is not None and rv is not None:
            row["difference"] = round(lv - rv, 2)
            top = max(abs(lv), abs(rv))
            row["asymmetry_pct"] = round(abs(lv - rv) / top * 100.0, 1) if top > 0 else 0.0
            if higher_better and lv != rv:
                row["lower_side"] = "LEFT" if lv < rv else "RIGHT"
            if higher_better and operated:
                ov, hv = _num(by_leg[operated].get(key)), _num(by_leg[healthy].get(key))
                if hv and hv > 0 and ov is not None:
                    row["lsi_pct"] = round(ov / hv * 100.0, 1)
            if row["lsi_pct"] is not None:
                row["status"] = "OK" if row["lsi_pct"] >= LSI_REFERENCE_PCT else "BELOW_REFERENCE"
            else:
                row["status"] = "OK" if row["asymmetry_pct"] <= 100.0 - LSI_REFERENCE_PCT else "DIFFERS"
        rows.append(row)

    ready = {leg: bool(by_leg[leg].get("knee_available")) for leg in LEGS}
    headline = next((r for r in rows if r["key"] == "rom_deg_mean" and r["status"] != "NO_DATA"),
                    None) or next((r for r in rows if r["key"] == "peak_flexion_deg"
                                   and r["status"] != "NO_DATA"), None)
    if not all(ready.values()):
        missing = [leg for leg in LEGS if not ready[leg]]
        verdict = ("Waiting for " + " and ".join(m.lower() for m in missing)
                   + " leg knee data: recalibrate that leg while it is worn.")
    elif headline is None:
        verdict = "Both legs are calibrated. Do a few repetitions to compare them."
    elif headline["lsi_pct"] is not None:
        verdict = (f"{headline['label']}: operated ({operated.lower()}) leg is "
                   f"{headline['lsi_pct']:.0f}% of the other leg "
                   f"({'at or above' if headline['lsi_pct'] >= LSI_REFERENCE_PCT else 'below'} "
                   f"the {LSI_REFERENCE_PCT:.0f}% reference); the legs differ by "
                   f"{headline['asymmetry_pct']:.0f}%.")
    else:
        verdict = f"{headline['label']}: legs differ by {headline['asymmetry_pct']:.0f}%."
    return {
        "operated_leg": operated,
        "lsi_reference_pct": LSI_REFERENCE_PCT,
        "both_ready": all(ready.values()),
        "verdict": verdict,
        "metrics": rows,
        "formulas": {
            "difference": "left - right",
            "asymmetry_pct": "|left - right| / max(|left|, |right|) x 100",
            "lsi_pct": "operated leg / non-operated leg x 100 (metrics where higher is better)",
        },
        "note": ("Knee angles come from two IMUs per leg (shank + thigh), relative to each leg's own "
                 "standing calibration. LSI >= 90% is the usual return-to-sport reference for "
                 "strength and hop tests; for these knee-angle numbers it is a guide, not a "
                 "validated cut-off. Not a clinical measurement."),
    }


async def pair_comparison(db: DbSession, session: SessionModel) -> dict | None:
    pair = pair_of(db, session)
    if pair is None:
        return None
    left_s, right_s = pair
    left = await leg_metrics(db, "LEFT", left_s)
    right = await leg_metrics(db, "RIGHT", right_s)
    operated = left_s.patient.operated_leg.value if left_s.patient else None
    out = compare_metrics(left, right, operated)
    out.update({
        "left_session_id": left_s.id, "right_session_id": right_s.id,
        "live": any(m["source"] == "LIVE" for m in (left, right)),
        "ended": all(s.status is not SessionStatus.ACTIVE for s in (left_s, right_s)),
        "legs": {"LEFT": left, "RIGHT": right},
        "computed_at": datetime.now(timezone.utc).isoformat(),
    })
    return out


# ---------------------------------------------------------------------- #
# Replayable recordings and two-leg history
# ---------------------------------------------------------------------- #

MIN_TRACE_ROWS = 20


def _leg_entry(session: SessionModel, trace_rows: int, leg: str) -> dict:
    knee = (session.summary or {}).get("knee") or {}
    return {
        "leg": leg,
        "session_id": session.id,
        "trace_rows": trace_rows,
        "duration_s": (session.summary or {}).get("duration_s") or session.duration_s,
        "repetitions": knee.get("repetitions"),
        "rom_deg_mean": knee.get("rom_deg_mean"),
        "peak_flexion_deg": knee.get("peak_flexion_deg_session", knee.get("peak_flexion_deg_max")),
        "knee_available": bool(knee.get("available")),
    }


def recordings(db: DbSession, *, patient_ids: list[int] | None, patient_id: int | None = None,
               limit: int = 60) -> list[dict]:
    """Ended recordings that carry a knee-angle trace, newest first.

    A two-leg recording is one item with both legs; a one-board KNEE session
    is an item with one leg. Only sessions whose stored trace has a knee
    angle are listed: the 3D replay draws thigh and shin from those angles,
    and nothing is invented for sessions recorded without them.
    """
    from app.db.models.sensing import SessionTrace

    q = (select(SessionModel, SessionTrace)
         .join(SessionTrace, SessionTrace.session_id == SessionModel.id)
         .where(SessionModel.status != SessionStatus.ACTIVE))
    if patient_ids is not None:
        q = q.where(SessionModel.patient_id.in_(patient_ids or [-1]))
    if patient_id is not None:
        q = q.where(SessionModel.patient_id == patient_id)
    rows = db.execute(q.order_by(SessionModel.started_at.desc(), SessionModel.id.desc())
                      .limit(limit * 2)).all()
    by_id: dict[int, tuple] = {}
    for s, t in rows:
        cols = t.columns or []
        n = len(t.rows or [])
        if "knee_deg" in cols and n >= MIN_TRACE_ROWS:
            by_id[s.id] = (s, n)
    items, seen = [], set()
    for sid, (s, n) in by_id.items():
        if sid in seen:
            continue
        seen.add(sid)
        legs = [_leg_entry(s, n, s.leg or (s.summary or {}).get("knee", {}).get("leg") or "LEFT")]
        other = by_id.get(s.pair_session_id) if s.pair_session_id else None
        if other is not None:
            seen.add(other[0].id)
            legs.append(_leg_entry(other[0], other[1], other[0].leg or "RIGHT"))
        legs.sort(key=lambda g: 0 if g["leg"] == "LEFT" else 1)
        patient = s.patient
        items.append({
            "id": legs[0]["session_id"],
            "kind": "PAIR" if len(legs) == 2 else "SINGLE",
            "started_at": s.started_at.isoformat() if s.started_at else None,
            "exercise_type": s.exercise_type.value,
            "mode": s.mode.value if s.mode else None,
            "patient_id": s.patient_id,
            "patient_name": patient.name if patient else None,
            "operated_leg": patient.operated_leg.value if patient else None,
            "legs": legs,
        })
        if len(items) >= limit:
            break
    return items


def two_leg_history(db: DbSession, patient) -> list[dict]:
    """Every ended two-leg recording of a patient with its comparison, oldest first."""
    q = (select(SessionModel)
         .where(SessionModel.patient_id == patient.id, SessionModel.leg == "LEFT",
                SessionModel.pair_session_id.is_not(None),
                SessionModel.status != SessionStatus.ACTIVE)
         .order_by(SessionModel.started_at))
    out = []
    for left_s in db.execute(q).scalars():
        right_s = db.get(SessionModel, left_s.pair_session_id)
        if right_s is None or right_s.status is SessionStatus.ACTIVE:
            continue
        left, right = _stored_metrics(db, "LEFT", left_s), _stored_metrics(db, "RIGHT", right_s)
        if not (left["knee_available"] or right["knee_available"]):
            continue
        cmp = compare_metrics(left, right, patient.operated_leg.value)
        out.append({
            "left_session_id": left_s.id, "right_session_id": right_s.id,
            "started_at": left_s.started_at.isoformat() if left_s.started_at else None,
            "mode": left_s.mode.value if left_s.mode else None,
            "verdict": cmp["verdict"], "both_ready": cmp["both_ready"],
            "metrics": {m["key"]: m for m in cmp["metrics"]},
        })
    return out
