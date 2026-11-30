from uuid import UUID, uuid4

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.database import set_tenant_context
from app.core.permissions import normalize_role


_ROLE_CODES = {
    "admin": "ADMIN",
    "back_office": "BACK_OFFICE",
    "accountant": "BACK_OFFICE",
    "front_office": "FRONT_OFFICE",
    "teacher": "TEACHER",
    "student": "STUDENT",
    "parent": "PARENT",
}


def database_uuid(db: Session, value: UUID | str) -> str:
    """Format UUID parameters for PostgreSQL and the isolated SQLite tests."""
    parsed = UUID(str(value))
    return parsed.hex if db.get_bind().dialect.name == "sqlite" else str(parsed)


def role_code(value: object) -> str:
    normalized = normalize_role(value)
    if normalized == "super_admin":
        normalized = "admin"
    try:
        return _ROLE_CODES[normalized]
    except KeyError as exc:
        raise ValueError("The requested school role is not supported.") from exc


def school_id_from_claims(claims: dict) -> UUID:
    try:
        return UUID(str(claims["school_id"]))
    except (KeyError, TypeError, ValueError, AttributeError) as exc:
        raise ValueError("The token does not contain a valid school id.") from exc


def get_active_memberships(
    db: Session,
    *,
    user_id: UUID | str,
    school_id: UUID | str,
) -> list[dict]:
    tenant_id = set_tenant_context(db, school_id)
    rows = db.execute(
        text("""
            SELECT su.id, su.school_id, su.user_id, su.role_id, r.name AS role_name
            FROM school_users su
            JOIN roles r ON r.id = su.role_id
            JOIN schools s ON s.id = su.school_id
            WHERE su.user_id = :user_id
              AND su.school_id = :school_id
              AND su.is_active = TRUE
              AND s.is_active = TRUE
            ORDER BY r.id
        """),
        {
            "user_id": database_uuid(db, user_id),
            "school_id": database_uuid(db, tenant_id),
        },
    ).mappings().all()
    return [dict(row) for row in rows]


def ensure_school_membership(
    db: Session,
    *,
    user_id: UUID | str,
    school_id: UUID | str,
    role: str,
) -> bool:
    """Create a missing profile-backed membership without reactivating revocations."""
    tenant_id = set_tenant_context(db, school_id)
    code = role_code(role)
    role_row = db.execute(
        text("SELECT id, name FROM roles WHERE upper(name) = :name"),
        {"name": code},
    ).mappings().one_or_none()
    if role_row is None:
        return False

    params = {
        "user_id": database_uuid(db, user_id),
        "school_id": database_uuid(db, tenant_id),
        "role_id": role_row["id"],
    }
    existing = db.execute(text("""
        SELECT is_active FROM school_users
        WHERE user_id = :user_id AND school_id = :school_id AND role_id = :role_id
    """), params).scalar_one_or_none()
    if existing is not None:
        return bool(existing)

    db.execute(text("""
        INSERT INTO school_users (id, school_id, user_id, role_id, is_active)
        VALUES (:id, :school_id, :user_id, :role_id, TRUE)
    """), {
        **params,
        "id": database_uuid(db, uuid4()),
    })
    return True


def replace_school_membership_roles(
    db: Session,
    *,
    user_id: UUID | str,
    school_id: UUID | str,
    role: str,
) -> str:
    """Replace active roles in one school while preserving the global user account."""
    tenant_id = set_tenant_context(db, school_id)
    code = role_code(role)
    role_row = db.execute(
        text("SELECT id, name FROM roles WHERE upper(name) = :name"),
        {"name": code},
    ).mappings().one_or_none()
    if role_row is None:
        raise ValueError("The requested school role is not configured.")

    params = {
        "user_id": database_uuid(db, user_id),
        "school_id": database_uuid(db, tenant_id),
        "role_id": role_row["id"],
    }
    db.execute(text("""
        UPDATE school_users SET is_active = FALSE
        WHERE user_id = :user_id AND school_id = :school_id AND is_active = TRUE
    """), params)
    existing = db.execute(text("""
        UPDATE school_users SET is_active = TRUE
        WHERE user_id = :user_id AND school_id = :school_id AND role_id = :role_id
        RETURNING id
    """), params).first()
    if existing is None:
        db.execute(text("""
            INSERT INTO school_users (id, school_id, user_id, role_id, is_active)
            VALUES (:id, :school_id, :user_id, :role_id, TRUE)
        """), {
            **params,
            "id": database_uuid(db, uuid4()),
        })
    return str(role_row["name"])
