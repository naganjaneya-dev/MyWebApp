"""Record the reviewed, unversioned production schema as the Alembic baseline.

Revision ID: 20261130_baseline
Revises:
"""
from alembic import op

revision = "20261130_baseline"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    # The online Alembic environment validates the complete schema fingerprint
    # before it allows this revision to be stamped into alembic_version.
    pass


def downgrade() -> None:
    raise RuntimeError("The reviewed production baseline is forward-only.")
