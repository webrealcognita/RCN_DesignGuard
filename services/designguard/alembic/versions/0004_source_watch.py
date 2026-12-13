"""source watch: daily check of each source's official page for a new edition (flag only)

Revision ID: 0004
Revises: 0003
"""
import sqlalchemy as sa
from alembic import op

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None

S = "designguard"
COLS = (
    ("watch_status", sa.Text),        # ok | changed | error | skipped
    ("watch_note", sa.Text),          # what changed, or why it was not read
    ("watch_fingerprint", sa.Text),   # JSON: the page as last reviewed (the baseline)
    ("watch_pending", sa.Text),       # JSON: the page as last seen when it differs from the baseline
    ("watch_checked_at", sa.DateTime(timezone=True)),
    ("watch_changed_at", sa.DateTime(timezone=True)),
)


def upgrade() -> None:
    for name, kind in COLS:
        op.add_column("sources", sa.Column(name, kind, nullable=True), schema=S)


def downgrade() -> None:
    for name, _ in reversed(COLS):
        op.drop_column("sources", name, schema=S)
