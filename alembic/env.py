import os
from logging.config import fileConfig

from alembic import context
from alembic.runtime.migration import MigrationContext
from sqlalchemy import engine_from_config, pool, text

from app.core.base import Base
import app.models.course  # noqa: F401
import app.models.user  # noqa: F401

config = context.config
if config.config_file_name is not None:
    fileConfig(config.config_file_name)

if getattr(config.cmd_opts, "autogenerate", False):
    raise RuntimeError("Autogenerate is disabled for this established schema; use reviewed manual migrations.")

target_metadata = Base.metadata
_EXPECTED_TABLES = {
    "academic_years", "announcements", "assignment_submissions", "assignments",
    "attendance", "audit_logs", "class_subjects", "classes", "exam_subjects",
    "exams", "fee_structures", "fee_types", "marks", "parents", "payments",
    "permissions", "roles", "role_permissions", "school_users", "schools",
    "sections", "student_enrollments", "student_fees", "student_parents",
    "students", "subjects", "teachers", "timetable_entries", "users",
}


def _migration_url() -> str:
    value = os.environ.get("MIGRATION_DATABASE_URL", "").strip()
    if not value:
        raise RuntimeError("Set MIGRATION_DATABASE_URL to the reviewed migration-owner connection string.")
    if value.startswith("postgres://"):
        value = "postgresql+psycopg://" + value[len("postgres://"):]
    elif value.startswith("postgresql://"):
        value = "postgresql+psycopg://" + value[len("postgresql://"):]
    return value


def _verify_unversioned_baseline(connection) -> None:
    actual_tables = set(connection.execute(text("""
        SELECT tablename FROM pg_tables WHERE schemaname='public'
    """)).scalars())
    if actual_tables != _EXPECTED_TABLES:
        missing = sorted(_EXPECTED_TABLES - actual_tables)
        unexpected = sorted(actual_tables - _EXPECTED_TABLES)
        raise RuntimeError(
            f"Unversioned schema does not match the reviewed 29-table baseline; "
            f"missing={missing}, unexpected={unexpected}. No migration was applied."
        )

    policy_count = connection.execute(text("""
        SELECT count(*) FROM pg_policies WHERE schemaname='public'
    """)).scalar_one()
    rls_state = connection.execute(text("""
        SELECT count(*) FILTER (WHERE c.relrowsecurity),
               count(*) FILTER (WHERE c.relrowsecurity AND c.relforcerowsecurity),
               count(*) FILTER (WHERE c.relrowsecurity AND NOT c.relforcerowsecurity)
        FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
        WHERE n.nspname='public' AND c.relkind IN ('r','p')
    """)).one()
    owner_count = connection.execute(text("""
        SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
        JOIN pg_roles r ON r.oid=c.relowner
        WHERE n.nspname='public' AND c.relkind IN ('r','p') AND r.rolname='school_owner'
    """)).scalar_one()
    policy_mismatches = connection.execute(text("""
        SELECT count(*) FROM pg_policies
        WHERE schemaname='public'
          AND (qual IS NULL OR qual NOT ILIKE '%app_current_school_id%'
               OR (with_check IS NOT NULL AND with_check NOT ILIKE '%app_current_school_id%'))
    """)).scalar_one()
    if (policy_count != 25 or rls_state[0] != 25 or rls_state[1] != 25
            or rls_state[2] != 0 or owner_count != 29 or policy_mismatches != 0):
        raise RuntimeError(
            "Unversioned schema security fingerprint differs from the reviewed baseline "
            "(expected 25 matching policies, 25 forced-RLS tables, all 29 tables owned by school_owner). "
            "No migration was applied."
        )

    role = connection.execute(text("""
        SELECT rolsuper, rolbypassrls, rolcreatedb, rolcreaterole
        FROM pg_roles WHERE rolname='school_app'
    """)).one_or_none()
    memberships = connection.execute(text("""
        SELECT count(*) FROM pg_auth_members m
        JOIN pg_roles r ON r.oid=m.member
        WHERE r.rolname='school_app'
    """)).scalar_one()
    can_create_public_objects = connection.execute(text("""
        SELECT has_schema_privilege('school_app','public','CREATE')
    """)).scalar_one()
    if role is None or any(role) or memberships or can_create_public_objects:
        raise RuntimeError("The school_app runtime role is not restricted; no migration was applied.")


def run_migrations_offline() -> None:
    url = _migration_url()
    config.set_main_option("sqlalchemy.url", url.replace("%", "%%"))
    context.configure(
        url=url,
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
        compare_type=True,
    )
    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    url = _migration_url()
    config.set_main_option("sqlalchemy.url", url.replace("%", "%%"))
    connectable = engine_from_config(
        config.get_section(config.config_ini_section, {}),
        prefix="sqlalchemy.",
        poolclass=pool.NullPool,
    )
    with connectable.connect() as connection:
        current = MigrationContext.configure(connection).get_current_revision()
        if current is None:
            _verify_unversioned_baseline(connection)
        # The baseline fingerprint queries autobegin a SQLAlchemy transaction.
        # End that read-only transaction before Alembic starts its DDL
        # transaction, otherwise an externally managed connection can roll the
        # entire migration back when the connection closes.
        connection.rollback()
        context.configure(
            connection=connection,
            target_metadata=target_metadata,
            compare_type=True,
        )
        with context.begin_transaction():
            context.run_migrations()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
