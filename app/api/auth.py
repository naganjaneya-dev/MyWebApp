from datetime import datetime, timezone
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.database import get_db, set_tenant_context
from app.core.dependencies import get_current_user_any_state
from app.core.permissions import normalize_role
from app.core.security import (
    create_access_token,
    create_refresh_token,
    get_password_hash,
    verify_password,
    verify_refresh_token,
)
from app.core.tenant import get_active_memberships, role_code
from app.repositories.user_repository import UserRepository
from app.schemas.user import PasswordChange, UserLogin
from app.services.profile_accounts import (
    activate_existing_profile_initial_password,
    normalize_mobile,
    phone_password_matches,
    provision_existing_profile_account,
)

router = APIRouter(prefix="/auth", tags=["Authentication"])


def _school_for_login(db: Session, requested_school_id: UUID | None) -> UUID:
    school_id = requested_school_id or settings.DEFAULT_SCHOOL_ID
    if school_id is None:
        raise HTTPException(
            status_code=400,
            detail="Select a school before signing in, or configure the default school.",
        )
    try:
        return set_tenant_context(db, school_id)
    except (TypeError, ValueError, RuntimeError) as exc:
        raise HTTPException(status_code=400, detail="The selected school is invalid.") from exc


def _role_matches_tab(user_role: str, selected_role: str) -> bool:
    normalized = normalize_role(user_role)
    if selected_role == "admin":
        return normalized in {"admin", "super_admin"}
    if selected_role == "back_office":
        return normalized in {"back_office", "accountant"}
    return normalized == selected_role


def _role_label(user_role: str) -> str:
    normalized = normalize_role(user_role)
    if normalized in {"admin", "super_admin"}:
        return "Principal"
    return normalized.replace("_", " ").title() or "unassigned"


def _claims(user, school_id: UUID, role: str, must_change_password: bool) -> dict:
    return {
        "sub": user.email,
        "user_id": str(user.id),
        "school_id": str(school_id),
        "role": normalize_role(role),
        "must_change_password": bool(must_change_password),
    }


def _membership_for_login(db: Session, user_id, school_id: UUID, expected_role: str | None):
    memberships = get_active_memberships(db, user_id=user_id, school_id=school_id)
    if expected_role:
        membership = next(
            (row for row in memberships if _role_matches_tab(row["role_name"], expected_role)),
            None,
        )
        if membership is None:
            roles = [_role_label(row["role_name"]) for row in memberships]
            if roles:
                labels = ", ".join(roles)
                selected = expected_role.replace("_", " ").title()
                raise HTTPException(
                    status_code=403,
                    detail=f"This account has {labels} access. Select the matching sign-in tab.",
                )
            raise HTTPException(status_code=403, detail="This account has no active membership in the selected school.")
        return membership
    if not memberships:
        raise HTTPException(status_code=403, detail="This account has no active membership in the selected school.")
    return memberships[0]


@router.post("/register", status_code=status.HTTP_403_FORBIDDEN)
def register():
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Public account registration is disabled. Ask your school administrator to create access.",
    )


@router.post("/login")
def login(payload: UserLogin, db: Session = Depends(get_db)):
    school_id = _school_for_login(db, payload.school_id)
    user = UserRepository.get_by_email(db, str(payload.email))
    if user is None:
        try:
            user = provision_existing_profile_account(
                db, email=str(payload.email), password=payload.password, school_id=school_id
            )
        except IntegrityError:
            db.rollback()
            set_tenant_context(db, school_id)
            user = UserRepository.get_by_email(db, str(payload.email))
        if user is None:
            raise HTTPException(status_code=401, detail="Invalid credentials")

    if not user.is_active:
        raise HTTPException(status_code=403, detail="This account is inactive. Contact your school administrator.")

    if user.last_login_at is None:
        activate_existing_profile_initial_password(
            db, user, payload.password, school_id=school_id
        )
    password_valid = verify_password(payload.password, user.password_hash)
    if not password_valid and user.must_change_password and phone_password_matches(payload.password, user.phone):
        password_valid = True
    if not password_valid:
        raise HTTPException(status_code=401, detail="Invalid credentials")

    membership = _membership_for_login(db, user.id, school_id, payload.expected_role)
    role = membership["role_name"]
    must_change_password = bool(user.must_change_password)
    user.last_login_at = datetime.now(timezone.utc)
    db.commit()

    token_claims = _claims(user, school_id, role, must_change_password)
    return {
        "access_token": create_access_token(token_claims),
        "refresh_token": create_refresh_token(token_claims),
        "role": normalize_role(role),
        "name": user.name,
        "email": user.email,
        "school_id": str(school_id),
        "must_change_password": must_change_password,
        "token_type": "bearer",
    }


@router.post("/refresh")
def refresh_token(request: Request, db: Session = Depends(get_db)):
    payload = verify_refresh_token(request.headers.get("Refresh-Token"))
    if not payload:
        raise HTTPException(status_code=401, detail="Invalid refresh token")
    try:
        school_id = set_tenant_context(db, payload["school_id"])
        user = UserRepository.get_by_id(db, payload["user_id"])
    except (KeyError, TypeError, ValueError, RuntimeError):
        user = None
        school_id = None
    if user is None or school_id is None or not user.is_active:
        raise HTTPException(status_code=401, detail="Sign in again to select an active school account.")
    membership = _membership_for_login(db, user.id, school_id, payload.get("role"))
    claims = _claims(user, school_id, membership["role_name"], bool(user.must_change_password))
    return {"access_token": create_access_token(claims), "refresh_token": create_refresh_token(claims)}


@router.post("/change-password")
def change_password(
    payload: PasswordChange,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user_any_state),
):
    if not current_user.get("must_change_password"):
        raise HTTPException(status_code=400, detail="No temporary password change is required.")
    user = UserRepository.get_by_id(db, current_user["user_id"])
    if user is None or not user.is_active:
        raise HTTPException(status_code=401, detail="Account is unavailable. Please sign in again.")
    if not user.must_change_password:
        raise HTTPException(status_code=409, detail="The temporary password has already been changed. Sign in again.")
    if not verify_password(payload.current_password, user.password_hash) and not phone_password_matches(payload.current_password, user.phone):
        raise HTTPException(status_code=400, detail="Current password does not match.")
    if len(payload.new_password.encode("utf-8")) > 72:
        raise HTTPException(status_code=422, detail="New password must be 72 UTF-8 bytes or fewer.")
    if payload.current_password == payload.new_password or (
        user.phone and normalize_mobile(payload.new_password) == normalize_mobile(user.phone)
    ):
        raise HTTPException(status_code=400, detail="Choose a new password that is different from your mobile number.")

    user.password_hash = get_password_hash(payload.new_password)
    user.must_change_password = False
    user.last_login_at = datetime.now(timezone.utc)
    db.commit()
    claims = _claims(user, UUID(current_user["school_id"]), current_user["role"], False)
    return {
        "access_token": create_access_token(claims),
        "refresh_token": create_refresh_token(claims),
        "role": normalize_role(current_user["role"]),
        "name": user.name,
        "email": user.email,
        "school_id": current_user["school_id"],
        "must_change_password": False,
        "token_type": "bearer",
    }
