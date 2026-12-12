"""quality_gate: Team Leader and QA/QC sign-off notes on rounds

Revision ID: 0002
Revises: 0001
"""
import sqlalchemy as sa
from alembic import op

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None

S = "quality_gate"


def upgrade() -> None:
    op.add_column("rounds", sa.Column("lead_note", sa.Text, nullable=True), schema=S)
    op.add_column("rounds", sa.Column("qa_note", sa.Text, nullable=True), schema=S)


def downgrade() -> None:
    op.drop_column("rounds", "qa_note", schema=S)
    op.drop_column("rounds", "lead_note", schema=S)
