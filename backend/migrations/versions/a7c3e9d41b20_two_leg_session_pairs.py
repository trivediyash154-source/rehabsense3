"""two-leg session pairs: sessions.leg and sessions.pair_session_id

Revision ID: a7c3e9d41b20
Revises: e791f75c4f26
Create Date: 2026-12-04 11:20:00

Two identical one-leg modules (one ESP32 each, thigh + shank IMU and a heel
FSR) record the left and the right knee at the same time. Each module streams
into its own session; the two sessions are created together and point at each
other, so the left and right knee can be compared.

* sessions.leg: LEFT / RIGHT for a session recorded by a one-leg module that
  is part of a pair (NULL otherwise).
* sessions.pair_session_id: the other leg's session of the same recording.
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa


revision = 'a7c3e9d41b20'
down_revision = 'e791f75c4f26'
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("sessions") as batch:
        batch.add_column(sa.Column("leg", sa.String(length=8), nullable=True))
        batch.add_column(sa.Column("pair_session_id", sa.Integer(), nullable=True))
        batch.create_foreign_key("fk_sessions_pair_session_id", "sessions",
                                 ["pair_session_id"], ["id"], ondelete="SET NULL")
        batch.create_index("ix_sessions_pair_session_id", ["pair_session_id"])


def downgrade() -> None:
    with op.batch_alter_table("sessions") as batch:
        batch.drop_index("ix_sessions_pair_session_id")
        batch.drop_constraint("fk_sessions_pair_session_id", type_="foreignkey")
        batch.drop_column("pair_session_id")
        batch.drop_column("leg")
