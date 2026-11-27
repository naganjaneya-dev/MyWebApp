"""Provision login accounts for registered student, teacher, and parent profiles."""

import re
from uuid import UUID

from fastapi import HTTPException, status
from sqlalchemy import text

from app.core.security import get_password_hash
from app.core.permissions import normalize_role
from app.models.user import User
from app.repositories.user_repository import UserRepository


def normalize_mobile(value: str | None) -> str:
    """Normalize common phone formatting for temporary-password matching."""
    return "".join(character for character in str(value or "") if character.isdigit())


def phone_password_matches(candidate: str, phone: str | None) -> bool:
    # Permit ordinary mobile formatting, but do not treat arbitrary text with
    # the same digits (for example, "password123") as the phone number.
    if not re.fullmatch(r"[0-9+().\-\s]+", candidate or ""):
        return False
    digits = normalize_mobile(candidate)
    return len(digits) >= 5 and digits == normalize_mobile(phone)


def _roles_match(existing_role: str, requested_role: str) -> bool:
    role = normalize_role(existing_role)
    requested = normalize_role(requested_role)
    if requested == "admin":
        return role in {"admin", "super_admin"}
    return role == requested


def get_or_create_profile_user(db, *, name: str, email: str, phone: str, role: str) -> UUID:
    """Return a matching account or create one with a one-time mobile password."""
    normalized_email = email.strip().lower()
    mobile_password = normalize_mobile(phone)
    if len(mobile_password) < 5 or not re.fullmatch(r"[0-9+().\-\s]+", phone or ""):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Enter a valid mobile number; it is used as the initial password.",
        )

    existing = UserRepository.get_by_email(db, normalized_email)
    if existing:
        if not _roles_match(existing.role, role):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="This email is already registered to a different account role.",
            )
        first_name, *remaining_names = name.strip().split(maxsplit=1)
        existing.first_name = first_name
        existing.last_name = remaining_names[0] if remaining_names else None
        existing.phone = phone.strip()
        db.flush()
        return existing.id

    first_name, *remaining_names = name.strip().split(maxsplit=1)
    user = User(
        first_name=first_name,
        last_name=remaining_names[0] if remaining_names else None,
        email=normalized_email,
        phone=phone.strip(),
        password_hash=get_password_hash(mobile_password),
        role=role,
        must_change_password=True,
    )
    db.add(user)
    db.flush()
    return user.id


def provision_existing_profile_account(db, *, email: str, password: str) -> User | None:
    """Create an account on first sign-in for profiles saved before provisioning.

    Only an exact email + phone match on one active student/teacher profile or
    a parent linked to an active student is accepted. Ambiguous emails are not
    auto-linked.
    """
    # Profile tables are maintained by the production PostgreSQL schema, not
    # by the lightweight SQLite auth test fixture.
    if db.get_bind().dialect.name != "postgresql":
        return None

    supplied_mobile = normalize_mobile(password)
    if len(supplied_mobile) < 5:
        return None

    matches = []
    profile_queries = (
        ("students", "Student", """
            SELECT id, school_id, user_id, first_name, last_name, email::text AS email, phone
            FROM students
            WHERE lower(email::text) = lower(:email) AND status = 'ACTIVE'
            ORDER BY created_at
        """),
        ("teachers", "Teacher", """
            SELECT id, school_id, user_id, first_name, last_name, email::text AS email, phone
            FROM teachers
            WHERE lower(email::text) = lower(:email) AND status = 'ACTIVE'
            ORDER BY created_at
        """),
        ("parents", "Parent", """
            SELECT p.id, p.school_id, p.user_id, p.first_name, p.last_name,
                   p.email::text AS email, p.phone
            FROM parents p
            WHERE lower(p.email::text) = lower(:email)
              AND EXISTS (
                  SELECT 1 FROM student_parents sp
                  JOIN students s ON s.id = sp.student_id AND s.school_id = sp.school_id
                  WHERE sp.parent_id = p.id AND sp.school_id = p.school_id
                    AND s.status = 'ACTIVE'
              )
            ORDER BY p.created_at
        """),
    )
    for table, role, statement in profile_queries:
        rows = db.execute(text(statement), {"email": email.strip()}).mappings().all()
        for row in rows:
            if row["user_id"] is None and phone_password_matches(password, row["phone"]):
                matches.append((table, role, row))

    if len(matches) != 1:
        return None

    table, role, profile = matches[0]
    existing = UserRepository.get_by_email(db, email)
    if existing:
        return None

    user = User(
        first_name=profile["first_name"],
        last_name=profile["last_name"],
        email=email.strip().lower(),
        phone=profile["phone"],
        password_hash=get_password_hash(supplied_mobile),
        role=role,
        must_change_password=True,
    )
    db.add(user)
    db.flush()
    db.execute(text(f"""
        UPDATE {table}
        SET user_id = :user_id
        WHERE id = :profile_id AND school_id = :school_id AND user_id IS NULL
    """), {
        "user_id": user.id,
        "profile_id": profile["id"],
        "school_id": profile["school_id"],
    })
    db.commit()
    db.refresh(user)
    return user


def activate_existing_profile_initial_password(db, user: User, password: str) -> bool:
    """Accept the registered mobile for an account that has never signed in.

    Older accounts may already be flagged for a password change while their
    `users.phone` value is missing or stale. In that case, verify the number
    against the linked profile before allowing the first sign-in.
    """
    if user.last_login_at is not None:
        return False

    # Newer accounts keep the registered mobile directly on the user row. This
    # covers every role, including admins, without changing existing passwords.
    if phone_password_matches(password, user.phone):
        user.password_hash = get_password_hash(normalize_mobile(user.phone))
        user.must_change_password = True
        db.commit()
        db.refresh(user)
        return True

    if db.get_bind().dialect.name != "postgresql":
        return False

    table_role = {
        "student": ("students", """
            SELECT id, school_id, phone, user_id FROM students
            WHERE lower(email::text) = lower(:email) AND status = 'ACTIVE'
            ORDER BY created_at
        """),
        "teacher": ("teachers", """
            SELECT id, school_id, phone, user_id FROM teachers
            WHERE lower(email::text) = lower(:email) AND status = 'ACTIVE'
            ORDER BY created_at
        """),
        "parent": ("parents", """
            SELECT p.id, p.school_id, p.phone, p.user_id
            FROM parents p
            WHERE lower(p.email::text) = lower(:email)
              AND EXISTS (
                  SELECT 1 FROM student_parents sp
                  JOIN students s ON s.id = sp.student_id AND s.school_id = sp.school_id
                  WHERE sp.parent_id = p.id AND sp.school_id = p.school_id
                    AND s.status = 'ACTIVE'
              )
            ORDER BY p.created_at
        """),
    }.get(str(user.role or "").strip().lower())
    if table_role is None:
        return False

    table, statement = table_role
    profiles = db.execute(text(statement), {"email": user.email}).mappings().all()
    matching_profiles = [
        profile for profile in profiles
        if phone_password_matches(password, profile["phone"])
    ]
    if len(matching_profiles) != 1:
        return False

    profile = matching_profiles[0]
    if profile["user_id"] not in (None, user.id):
        return False
    user.phone = profile["phone"]
    user.password_hash = get_password_hash(normalize_mobile(profile["phone"]))
    user.must_change_password = True
    db.execute(text(f"""
        UPDATE {table}
        SET user_id = :user_id
        WHERE id = :profile_id AND school_id = :school_id
          AND (user_id IS NULL OR user_id = :user_id)
    """), {
        "user_id": user.id,
        "profile_id": profile["id"],
        "school_id": profile["school_id"],
    })
    db.commit()
    db.refresh(user)
    return True
