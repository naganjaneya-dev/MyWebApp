"""Add section based homework assignments."""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


revision: str = "a91d2c8f7e42"
down_revision: Union[str, Sequence[str], None] = "dd5a04c0e268"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "homework_assignments",
        sa.Column("id", postgresql.UUID(as_uuid=True), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("school_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("academic_year_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("section_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("teacher_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("title", sa.String(length=200), server_default=sa.text("'Homework'"), nullable=False),
        sa.Column("description", sa.Text(), nullable=False),
        sa.Column("assigned_date", sa.Date(), server_default=sa.text("CURRENT_DATE"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(["school_id"], ["schools.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["school_id", "academic_year_id"], ["academic_years.school_id", "academic_years.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["school_id", "section_id"], ["sections.school_id", "sections.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["school_id", "teacher_id"], ["teachers.school_id", "teachers.id"], ondelete="RESTRICT"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("school_id", "id", name="uq_homework_assignments_school_id_id"),
    )
    op.create_index(
        "ix_homework_assignments_school_year_section_date",
        "homework_assignments",
        ["school_id", "academic_year_id", "section_id", "assigned_date"],
    )
    op.create_index(
        "ix_homework_assignments_school_year_teacher_date",
        "homework_assignments",
        ["school_id", "academic_year_id", "teacher_id", "assigned_date"],
    )


def downgrade() -> None:
    op.drop_index("ix_homework_assignments_school_year_teacher_date", table_name="homework_assignments")
    op.drop_index("ix_homework_assignments_school_year_section_date", table_name="homework_assignments")
    op.drop_table("homework_assignments")
