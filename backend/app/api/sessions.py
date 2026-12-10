"""Session endpoints.

Preserves the documented contract exactly:
    POST /api/sessions
    POST /api/sessions/{id}/end
    GET  /api/sessions?patient_id=
    GET  /api/sessions/{id}
    GET  /api/sessions/{id}/metrics
    GET  /api/sessions/{id}/reps
    GET  /api/sessions/{id}/report
    GET  /api/sessions/{id}/report.csv

and adds /replay, which the workspace's Movement Replay consumes.
"""

from __future__ import annotations

import csv
import io
from datetime import datetime

from fastapi import APIRouter, Query, Response, status, Request
from sqlalchemy import select

from app.api.deps import CurrentUser, DbDep
from app.core.config import get_settings
from app.core.exceptions import Conflict, Forbidden, SessionNotFound
from app.core.logging import get_logger
from app.db.models.session import (
    ExerciseType,
    MetricSnapshot,
    RepEvent,
    RiskFlag,
    Session as SessionModel,
    SessionStatus,
)
from app.schemas.common import Page
from app.schemas.session import (
    SimulateRequest,
    MetricSnapshotPublic,
    RepEventPublic,
    RiskFlagPublic,
    SessionCreate,
    SessionDetail,
    SessionEnd,
    SessionPairCreate,
    SessionPairPublic,
    SessionPublic,
)
from app.services import (
    authz, pair_service, report_service, sensing_service, session_service, sim_runner,
)
from app.services.hw_registry import hw_registry
from app.services.live_registry import registry

logger = get_logger("rehabsense.sessions")

router = APIRouter(prefix="/sessions", tags=["sessions"])


def _detail(db, user, session: SessionModel) -> SessionDetail:
    """Serialise a session, gating the clinician-only sections by role."""
    detail = SessionDetail.model_validate(session, from_attributes=True)
    detail.patient = (
        {
            "id": session.patient.id,
            "name": session.patient.name,
            "operated_leg": session.patient.operated_leg.value,
        }
        if session.patient
        else None
    )
    if not authz.can_view_clinical_detail(db, user, session.patient):
        # Signal diagnostics are clinician-only, withheld at the server.
        detail.data_quality = None
    return detail


def _authorised_session(db, user, session_id: int) -> SessionModel:
    session = session_service.get_session(db, session_id)
    patient = session.patient
    if patient is None or not authz.can_view_patient(db, user, patient):
        raise SessionNotFound()
    return session


@router.post("", response_model=SessionPublic, status_code=status.HTTP_201_CREATED)
def create_session(payload: SessionCreate, user: CurrentUser, db: DbDep):
    patient = authz.get_patient_or_403(db, user, payload.patient_id)
    if not authz.can_edit_patient(db, user, patient):
        raise Forbidden("Only an assigned clinician may start a session.")
    session = session_service.create_session(
        db, patient=patient, exercise_type=payload.exercise_type,
        actor=user, idempotency_key=payload.idempotency_key,
    )
    db.commit()
    db.refresh(session)
    return SessionPublic.model_validate(session)


@router.post("/pair", response_model=SessionPairPublic, status_code=status.HTTP_201_CREATED)
def create_session_pair(payload: SessionPairCreate, user: CurrentUser, db: DbDep):
    """Two-leg recording: one session per leg, linked to each other.

    Each leg's one-leg module (ESP32 + shank and thigh IMU) streams into its
    own session; GET /sessions/{id}/pair-comparison compares the two.
    """
    patient = authz.get_patient_or_403(db, user, payload.patient_id)
    if not authz.can_edit_patient(db, user, patient):
        raise Forbidden("Only an assigned clinician may start a session.")
    left, right = pair_service.create_pair(
        db, patient=patient, exercise_type=payload.exercise_type,
        actor=user, idempotency_key=payload.idempotency_key,
    )
    db.commit()
    db.refresh(left)
    db.refresh(right)
    return SessionPairPublic(left=SessionPublic.model_validate(left),
                             right=SessionPublic.model_validate(right))


@router.get("/recordings")
def session_recordings(user: CurrentUser, db: DbDep, patient_id: int | None = Query(default=None),
                       limit: int = Query(default=60, ge=1, le=200)):
    """Ended recordings with a stored knee-angle trace (for the 3D replay), newest first."""
    allowed = authz.visible_patient_ids(db, user)
    if patient_id is not None:
        authz.get_patient_or_403(db, user, patient_id)
    return {"items": pair_service.recordings(db, patient_ids=allowed, patient_id=patient_id, limit=limit)}


@router.get("/{session_id}/pair-comparison")
async def session_pair_comparison(session_id: int, user: CurrentUser, db: DbDep):
    """Left vs right knee comparison for a two-leg recording (live or ended)."""
    session = _authorised_session(db, user, session_id)
    result = await pair_service.pair_comparison(db, session)
    if result is None:
        raise Conflict("This session is not part of a two-leg recording.")
    return result


@router.get("", response_model=Page[SessionPublic])
def list_sessions(
    user: CurrentUser,
    db: DbDep,
    patient_id: int | None = Query(default=None),
    status_filter: SessionStatus | None = Query(default=None, alias="status"),
    exercise_type: ExerciseType | None = Query(default=None),
    start_date: datetime | None = Query(default=None),
    end_date: datetime | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
):
    if start_date and end_date and start_date > end_date:
        from app.core.exceptions import BadRequest

        raise BadRequest("start_date must not be after end_date")
    allowed = authz.visible_patient_ids(db, user)
    if patient_id is not None:
        authz.get_patient_or_403(db, user, patient_id)
    rows, total = session_service.list_sessions(
        db, patient_ids=allowed, patient_id=patient_id, status=status_filter,
        exercise_type=exercise_type, start_date=start_date, end_date=end_date,
        limit=limit, offset=offset,
    )
    return Page[SessionPublic](
        items=[SessionPublic.model_validate(s) for s in rows],
        total=total, limit=limit, offset=offset,
    )


@router.get("/{session_id}", response_model=SessionDetail)
def get_session(session_id: int, user: CurrentUser, db: DbDep):
    return _detail(db, user, _authorised_session(db, user, session_id))


@router.post("/{session_id}/simulate")
async def start_simulated_stream(
    session_id: int, payload: SimulateRequest, request: Request, user: CurrentUser, db: DbDep
):
    """Start a simulated sensor stream for this session.

    The simulator is launched as an ordinary client of `/ws/ingest`, so this
    exercises the real ingestion, calibration and analytics path rather than
    a shortcut for the UI. It exists because a browser cannot start a sensor.
    """
    session = _authorised_session(db, user, session_id)
    if not authz.can_edit_patient(db, user, session.patient):
        raise Forbidden("Only an assigned clinician may stream into this session.")
    if session.status is not SessionStatus.ACTIVE:
        raise Conflict("This session is not active.")
    if sim_runner.is_running(session_id):
        raise Conflict("A simulated stream is already running for this session.")

    # The simulator connects back to THIS process over loopback. The public
    # host name is not reachable as ws://host:port behind TLS or a proxy
    # (it never was on the hosted deployment), so it is not used.
    host = sim_runner.loopback_host(request)
    operated = session.patient.operated_leg.value if session.patient.operated_leg else "LEFT"
    try:
        sim_runner.start(
            session_id,
            host=host,
            scenario=payload.scenario,
            operated_leg=operated,
            exercise=session.exercise_type.value,
            duration_s=payload.duration_s,
            seed=payload.seed,
            device_key=get_settings().device_ingest_key,
        )
    except RuntimeError as exc:
        raise Conflict(str(exc))

    return {
        "started": True,
        "session_id": session_id,
        "scenario": payload.scenario,
        "duration_s": payload.duration_s,
        "source": "SIMULATED",
        "note": (
            "A simulated sensor stream is connecting through the same ingestion "
            "socket physical hardware uses. No device is attached."
        ),
    }


@router.delete("/{session_id}/simulate", status_code=status.HTTP_204_NO_CONTENT)
def stop_simulated_stream(session_id: int, user: CurrentUser, db: DbDep) -> None:
    session = _authorised_session(db, user, session_id)
    if not authz.can_edit_patient(db, user, session.patient):
        raise Forbidden("Only an assigned clinician may stop this stream.")
    sim_runner.stop(session_id)


@router.post("/{session_id}/end", response_model=SessionDetail)
async def end_session(session_id: int, payload: SessionEnd, user: CurrentUser, db: DbDep):
    session = _authorised_session(db, user, session_id)
    if not authz.can_edit_patient(db, user, session.patient):
        raise Forbidden("Only an assigned clinician may end this session.")

    # A stream must not outlive the session it was feeding.
    sim_runner.stop(session_id)

    # The authoritative summary comes from the live processor when one exists
    # (hardware v2 or per-leg v1); otherwise from whatever was persisted.
    summary = await hw_registry.finalize(session_id)
    if summary is None:
        summary = await registry.finalize(session_id, payload.reported_pain)
    if summary is None and session.protocol_version == 2:
        summary = sensing_service.summary_from_persisted(db, session)
    if summary is None:
        summary = report_service.summary_from_persisted(db, session)

    session_service.end_session(
        db, session, summary=summary, reported_pain=payload.reported_pain,
        notes=payload.notes, actor=user,
    )
    if session.protocol_version == 2:
        # Recording metadata + integrity, computed from the stored raw samples.
        sensing_service.finalize_recording(db, session.id)
    db.commit()
    db.refresh(session)
    await registry.close(session_id)
    await hw_registry.close(session_id)
    _report_after_pair(db, user, session)
    return _detail(db, user, session)


def _report_after_pair(db, user, session) -> None:
    """When the second leg of a two-leg recording ends, generate the patient's
    report so the Reports page has the new recording without another click."""
    pair = pair_service.pair_of(db, session)
    if pair is None or any(s.status is SessionStatus.ACTIVE for s in pair):
        return
    try:
        report_service.ensure_movement_report(
            db, session.patient, actor=user,
            idempotency_key=f"two-leg-{pair[0].id}-{pair[1].id}")
        db.commit()
    except Exception:  # noqa: BLE001 - ending the session must not fail because of the report
        db.rollback()
        logger.exception("two-leg report generation failed", extra={"session_id": session.id})


@router.get("/{session_id}/metrics", response_model=list[MetricSnapshotPublic])
def session_metrics(session_id: int, user: CurrentUser, db: DbDep):
    _authorised_session(db, user, session_id)
    rows = db.execute(
        select(MetricSnapshot).where(MetricSnapshot.session_id == session_id)
        .order_by(MetricSnapshot.ts)
    ).scalars().all()
    return [MetricSnapshotPublic.model_validate(r) for r in rows]


@router.get("/{session_id}/reps", response_model=list[RepEventPublic])
def session_reps(session_id: int, user: CurrentUser, db: DbDep):
    _authorised_session(db, user, session_id)
    rows = db.execute(
        select(RepEvent).where(RepEvent.session_id == session_id).order_by(RepEvent.ts)
    ).scalars().all()
    return [RepEventPublic.model_validate(r) for r in rows]


@router.get("/{session_id}/risks", response_model=list[RiskFlagPublic])
def session_risks(session_id: int, user: CurrentUser, db: DbDep):
    _authorised_session(db, user, session_id)
    rows = db.execute(
        select(RiskFlag).where(RiskFlag.session_id == session_id).order_by(RiskFlag.ts)
    ).scalars().all()
    return [RiskFlagPublic.model_validate(r) for r in rows]


@router.get("/{session_id}/replay")
def session_replay(session_id: int, user: CurrentUser, db: DbDep):
    """Compact replay track for the Movement Replay view.

    Built from stored snapshots and events — no raw 100 Hz waveform is kept
    or reconstructed, matching the documented storage policy.
    """
    session = _authorised_session(db, user, session_id)
    return report_service.build_replay(db, session)


@router.get("/{session_id}/report")
def session_report(session_id: int, user: CurrentUser, db: DbDep):
    """Authoritative session summary, generated from persisted data."""
    session = _authorised_session(db, user, session_id)
    include_clinical = authz.can_view_clinical_detail(db, user, session.patient)
    return report_service.build_session_report(db, session, include_clinical=include_clinical)


@router.get("/{session_id}/report.csv")
def session_report_csv(session_id: int, user: CurrentUser, db: DbDep):
    session = _authorised_session(db, user, session_id)
    report = report_service.build_session_report(db, session, include_clinical=False)

    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow(["RehabSense session report"])
    writer.writerow(["Estimated decision-support indicators. Not clinical measurements."])
    writer.writerow([])
    writer.writerow(["Field", "Value"])
    for key, value in report["metrics"].items():
        writer.writerow([key, value])
    writer.writerow([])
    writer.writerow(["Repetition", "Leg", "ROM (deg)", "Duration (s)", "Quality"])
    for rep in report["repetitions"]:
        writer.writerow([rep["rep_index"], rep["leg"], rep["rom_deg"], rep["duration_s"], rep["quality_score"]])

    return Response(
        content=buffer.getvalue(),
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="rehabsense-session-{session_id}.csv"'},
    )
