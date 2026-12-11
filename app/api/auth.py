from fastapi import APIRouter
from fastapi import Depends
from fastapi import HTTPException

from sqlalchemy.orm import Session
from sqlalchemy.exc import IntegrityError

from fastapi import Request, status
from datetime import datetime, timezone

from app.core.database import get_db
from app.core.security import (
    get_password_hash,
    verify_password,
    verify_refresh_token,
    create_access_token,
    create_refresh_token
)

from app.schemas.user import (
    UserCreate,
    UserLogin,
    UserResponse,
    PasswordChange,
)

from app.services.user_service import UserService

from app.repositories.user_repository import (
    UserRepository
)
from app.core.dependencies import get_current_user_any_state
from app.core.permissions import normalize_role, role_key
from app.services.profile_accounts import (
    normalize_mobile,
    phone_password_matches,
    provision_existing_profile_account,
    activate_existing_profile_initial_password,
)

router = APIRouter(
    prefix="/auth",
    tags=["Authentication"]
)


def _role_matches_tab(user_role: str, selected_role: str) -> bool:
    normalized_role = normalize_role(user_role)
    if selected_role == "admin":
        return normalized_role == "admin"
    if selected_role == "super_admin":
        return normalized_role == "super_admin"
    if selected_role == "back_office":
        return normalized_role in {"back_office", "accountant"}
    if selected_role == "staff":
        return normalized_role in {"admin", "super_admin", "teacher", "front_office", "back_office", "accountant"}
    return normalized_role == selected_role


def _role_label(user_role: str) -> str:
    normalized_role = normalize_role(user_role)
    if normalized_role == "super_admin":
        return "Correspondent"
    if normalized_role == "admin":
        return "Principal"
    return normalized_role.replace("_", " ").title() or "unassigned"


def _selected_role_label(selected_role: str) -> str:
    if selected_role == "admin":
        return "Principal"
    if selected_role == "super_admin":
        return "Correspondent"
    if selected_role == "staff":
        return "Management"
    return selected_role.replace("_", " ").title()

@router.post("/refresh")
def refresh_token(request: Request, db: Session = Depends(get_db)):

    refresh_token = request.headers.get(
        "Refresh-Token"
    )

    payload = verify_refresh_token(
        refresh_token
    )

    if not payload:

        raise HTTPException(
            status_code=401,
            detail="Invalid refresh token"
        )

    user = UserRepository.get_by_email(db, payload.get("sub", ""))
    if not user or not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid refresh token",
        )

    access_token = create_access_token(
        {
            "sub": user.email,
            "role": normalize_role(user.role),
            "must_change_password": bool(user.must_change_password),
        }
    )

    return {
        "access_token": access_token
    }

@router.post("/register", response_model=UserResponse)
def register(
    payload: UserCreate,
    db: Session = Depends(get_db)
):
    try:
        return UserService.create_user(db, payload)
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail="Email already registered"
        )

@router.post("/login")
def login(
    payload: UserLogin,
    db: Session = Depends(get_db)
):

    user = UserRepository.get_by_email(
        db,
        payload.email
    )

    if not user:
        try:
            user = provision_existing_profile_account(
                db, email=payload.email, password=payload.password
            )
        except IntegrityError:
            db.rollback()
            user = UserRepository.get_by_email(db, payload.email)
        if not user:
            raise HTTPException(status_code=401, detail="Invalid credentials")

    if not user.is_active:
        raise HTTPException(status_code=403, detail="This account is inactive. Contact your school administrator.")

    if user.last_login_at is None:
        activate_existing_profile_initial_password(db, user, payload.password)

    password_valid = verify_password(payload.password, user.password_hash)
    if (
        not password_valid
        and user.must_change_password
        and phone_password_matches(payload.password, user.phone)
    ):
        password_valid = True
    if not password_valid:
        raise HTTPException(
            status_code=401,
            detail="Invalid credentials"
        )

    if payload.expected_role and not _role_matches_tab(user.role, payload.expected_role):
        selected_label = _selected_role_label(payload.expected_role)
        actual_label = _role_label(user.role)
        raise HTTPException(
            status_code=403,
            detail=f"This account is registered as {actual_label}. Select the {selected_label} tab to sign in.",
        )

    must_change_password = bool(user.must_change_password)
    user.last_login_at = datetime.now(timezone.utc)
    db.commit()

    authenticated_role = normalize_role(user.role)
    token_claims = {
        "sub": user.email,
        "role": authenticated_role,
        "account_role": role_key(user.role),
        "must_change_password": must_change_password,
    }
    access_token = create_access_token(
        token_claims
    )

    refresh_token = create_refresh_token(
        token_claims
    )

    return {
        "access_token": access_token,
        "refresh_token": refresh_token,
        "role": authenticated_role,
        "account_role": role_key(user.role),
        "name": user.name,
        "email": user.email,
        "must_change_password": must_change_password,
        "token_type": "bearer"
    }


@router.post("/change-password")
def change_password(
    payload: PasswordChange,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user_any_state),
):
    user = UserRepository.get_by_email(db, current_user.get("sub", ""))
    if not user or not user.is_active:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Account is unavailable. Please sign in again.")
    if current_user.get("must_change_password") and not user.must_change_password:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="The temporary password has already been changed. Sign in again.")
    current_password_matches = verify_password(payload.current_password, user.password_hash)
    if current_user.get("must_change_password") and user.must_change_password:
        current_password_matches = current_password_matches or phone_password_matches(payload.current_password, user.phone)
    if not current_password_matches:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Current password does not match.")
    if len(payload.new_password.encode("utf-8")) > 72:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="New password must be 72 UTF-8 bytes or fewer.",
        )
    if not any("0" <= character <= "9" for character in payload.new_password) or not any(
        not (character.isascii() and character.isalnum()) and not character.isspace()
        for character in payload.new_password
    ):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Use at least one number and at least one special character in your new password.",
        )
    if payload.current_password == payload.new_password or (
        user.phone and normalize_mobile(payload.new_password) == normalize_mobile(user.phone)
    ):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Choose a new password that is different from your mobile number.")

    user.password_hash = get_password_hash(payload.new_password)
    user.must_change_password = False
    user.last_login_at = datetime.now(timezone.utc)
    db.commit()

    authenticated_role = normalize_role(user.role)
    account_role = role_key(user.role)
    claims = {"sub": user.email, "role": authenticated_role, "account_role": account_role, "must_change_password": False}
    return {
        "access_token": create_access_token(claims),
        "refresh_token": create_refresh_token(claims),
        "role": authenticated_role,
        "account_role": account_role,
        "name": user.name,
        "email": user.email,
        "must_change_password": False,
        "token_type": "bearer",
    }
