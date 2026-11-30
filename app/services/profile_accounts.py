"""Provision login accounts for registered school profiles."""
import re
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import text

from app.core.database import set_tenant_context
from app.core.security import get_password_hash
from app.core.tenant import ensure_school_membership
from app.models.user import User
from app.repositories.user_repository import UserRepository


def normalize_mobile(value: str | None) -> str:
    return "".join(character for character in str(value or "") if character.isdigit())


def phone_password_matches(candidate: str, phone: str | None) -> bool:
    if not re.fullmatch(r"[0-9+().\-\s]+", candidate or ""):
        return False
    digits = normalize_mobile(candidate)
    return len(digits) >= 5 and digits == normalize_mobile(phone)


def _initial_password(phone: str | None) -> str:
    if not re.fullmatch(r"[0-9+().\-\s]+", str(phone or "")):
        raise HTTPException(status_code=422, detail="Enter a valid mobile number for the profile.")
    mobile = normalize_mobile(phone)
    if len(mobile) < 5:
        raise HTTPException(status_code=422, detail="Enter a valid mobile number for the profile.")
    return mobile


def get_or_create_profile_user(db, *, name: str, email: str, phone: str,
                               role: str, school_id: UUID | str) -> UUID:
    """Link a profile to a user and its active school role."""
    tenant_id = set_tenant_context(db, school_id)
    mobile_password = _initial_password(phone)
    normalized_email = email.strip().lower()
    user = UserRepository.get_by_email(db, normalized_email)
    if user is None:
        first_name, *remaining = name.strip().split(maxsplit=1)
        user = User(first_name=first_name,
                    last_name=remaining[0] if remaining else None,
                    email=normalized_email, phone=phone.strip(),
                    password_hash=get_password_hash(mobile_password),
                    must_change_password=True)
        db.add(user)
        db.flush()

    if not ensure_school_membership(db, user_id=user.id, school_id=tenant_id, role=role):
        raise HTTPException(status_code=409, detail="This school role is unavailable or inactive.")
    if user.must_change_password:
        first_name, *remaining = name.strip().split(maxsplit=1)
        user.first_name = first_name
        user.last_name = remaining[0] if remaining else None
        user.phone = phone.strip()
        db.flush()
    return user.id


def provision_existing_profile_account(db, *, email: str, password: str,
                                       school_id: UUID | str) -> User | None:
    """Provision an unlinked profile only in the explicitly selected school."""
    if db.get_bind().dialect.name != "postgresql":
        return None
    tenant_id = set_tenant_context(db, school_id)
    supplied_mobile = normalize_mobile(password)
    if len(supplied_mobile) < 5:
        return None
    candidates = (
        ("students", "Student", """
            SELECT id, school_id, user_id, first_name, last_name, phone
            FROM students WHERE lower(email::text)=lower(:email)
              AND status='ACTIVE' AND user_id IS NULL ORDER BY created_at
        """),
        ("teachers", "Teacher", """
            SELECT id, school_id, user_id, first_name, last_name, phone
            FROM teachers WHERE lower(email::text)=lower(:email)
              AND status='ACTIVE' AND user_id IS NULL ORDER BY created_at
        """),
        ("parents", "Parent", """
            SELECT p.id, p.school_id, p.user_id, p.first_name, p.last_name, p.phone
            FROM parents p WHERE lower(p.email::text)=lower(:email) AND p.user_id IS NULL
              AND EXISTS (SELECT 1 FROM student_parents sp JOIN students s
                ON s.id=sp.student_id AND s.school_id=sp.school_id
                WHERE sp.parent_id=p.id AND sp.school_id=p.school_id AND s.status='ACTIVE')
            ORDER BY p.created_at
        """),
    )
    matches = []
    for table, role, statement in candidates:
        rows = db.execute(text(statement), {"email": email.strip()}).mappings().all()
        matches.extend((table, role, row) for row in rows
                       if phone_password_matches(password, row["phone"]))
    if len(matches) != 1 or UserRepository.get_by_email(db, email):
        return None
    table, role, profile = matches[0]
    user = User(first_name=profile["first_name"], last_name=profile["last_name"],
                email=email.strip().lower(), phone=profile["phone"],
                password_hash=get_password_hash(supplied_mobile),
                must_change_password=True)
    db.add(user)
    db.flush()
    if not ensure_school_membership(db, user_id=user.id, school_id=tenant_id, role=role):
        raise HTTPException(status_code=409, detail="The selected school role is not configured.")
    linked = db.execute(text(f"""
        UPDATE {table} SET user_id=:user_id
        WHERE id=:profile_id AND school_id=:school_id AND user_id IS NULL RETURNING id
    """), {"user_id": user.id, "profile_id": profile["id"],
          "school_id": profile["school_id"]}).scalar_one_or_none()
    if linked is None:
        raise HTTPException(status_code=409, detail="This profile is already linked to a login.")
    return user


def activate_existing_profile_initial_password(db, user: User, password: str,
                                               *, school_id: UUID | str) -> bool:
    """Verify and refresh a first-login mobile password within one school."""
    if user.last_login_at is not None:
        return False
    tenant_id = set_tenant_context(db, school_id)
    if phone_password_matches(password, user.phone):
        user.password_hash = get_password_hash(normalize_mobile(user.phone))
        user.must_change_password = True
        db.flush()
        return True
    if db.get_bind().dialect.name != "postgresql":
        return False
    rows = db.execute(text("""
        SELECT 'students' AS table_name, id, school_id, phone, user_id FROM students
        WHERE lower(email::text)=lower(:email) AND status='ACTIVE'
        UNION ALL
        SELECT 'teachers', id, school_id, phone, user_id FROM teachers
        WHERE lower(email::text)=lower(:email) AND status='ACTIVE'
        UNION ALL
        SELECT 'parents', p.id, p.school_id, p.phone, p.user_id FROM parents p
        WHERE lower(p.email::text)=lower(:email) AND EXISTS (
            SELECT 1 FROM student_parents sp JOIN students s
              ON s.id=sp.student_id AND s.school_id=sp.school_id
            WHERE sp.parent_id=p.id AND sp.school_id=p.school_id AND s.status='ACTIVE')
    """), {"email": user.email}).mappings().all()
    matches = [row for row in rows if phone_password_matches(password, row["phone"])]
    if len(matches) != 1:
        return False
    profile = matches[0]
    if profile["user_id"] not in (None, user.id):
        return False
    user.phone = profile["phone"]
    user.password_hash = get_password_hash(normalize_mobile(profile["phone"]))
    user.must_change_password = True
    table = profile["table_name"]
    db.execute(text(f"""
        UPDATE {table} SET user_id=:user_id
        WHERE id=:profile_id AND school_id=:school_id AND (user_id IS NULL OR user_id=:user_id)
    """), {"user_id": user.id, "profile_id": profile["id"], "school_id": tenant_id})
    db.flush()
    return True
