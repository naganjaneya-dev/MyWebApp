from fastapi import APIRouter
from fastapi import Depends
from fastapi import HTTPException, status

from sqlalchemy.orm import Session
from sqlalchemy import func
from sqlalchemy.exc import IntegrityError

from app.core.database import get_db
from app.core.dependencies import management_or_super_admin_required, management_required, role_required
from app.core.security import get_password_hash
from app.models.user import User

from app.schemas.user import (
    ManagedAccountCreate,
    ManagedAccountResponse,
    StaffAccountCreate,
    StaffAccountResponse,
    UserActiveUpdate,
    UserResponse,
    UserUpdate,
)

from app.repositories.user_repository import UserRepository

router = APIRouter(
    prefix="/users",
    tags=["Users"]
)

STAFF_ROLE_KEYS = ("teacher", "front_office", "back_office", "accountant")
MANAGED_ACCOUNT_ROLE_KEYS = ("admin", "management", "principal", "administrator", "correspondent", "super_admin", "super_administrator", "front_office", "back_office")


def _staff_role_expression():
    return func.lower(func.replace(func.replace(User.role, " ", "_"), "-", "_"))


@router.get("/accounts", response_model=list[ManagedAccountResponse])
def list_managed_accounts(
    db: Session = Depends(get_db),
    current_user: dict = Depends(management_or_super_admin_required),
):
    return (
        db.query(User)
        .filter(_staff_role_expression().in_(MANAGED_ACCOUNT_ROLE_KEYS))
        .order_by(User.role, User.first_name, User.last_name, User.email)
        .all()
    )


@router.post(
    "/accounts",
    response_model=ManagedAccountResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_managed_account(
    payload: ManagedAccountCreate,
    db: Session = Depends(get_db),
    current_user: dict = Depends(management_or_super_admin_required),
):
    email = str(payload.email).lower().strip()
    if UserRepository.get_by_email(db, email):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists.",
        )

    first_name, *remaining_names = payload.name.strip().split(maxsplit=1)
    role_by_label = {
        "Principal": "Admin",
        "Correspondent": "Correspondent",
        "Front Office": "Front Office",
        "Back Office": "Back Office",
    }
    user = User(
        first_name=first_name,
        last_name=remaining_names[0] if remaining_names else None,
        email=email,
        password_hash=get_password_hash(payload.temporary_password),
        role=role_by_label[payload.role],
        is_active=True,
        must_change_password=True,
    )
    db.add(user)
    try:
        db.commit()
        db.refresh(user)
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists.",
        )
    return user


@router.get("/staff", response_model=list[StaffAccountResponse])
def list_staff_accounts(
    db: Session = Depends(get_db),
    current_user: dict = Depends(management_required),
):
    return (
        db.query(User)
        .filter(_staff_role_expression().in_(STAFF_ROLE_KEYS))
        .order_by(User.first_name, User.last_name, User.email)
        .all()
    )


@router.post(
    "/staff",
    response_model=StaffAccountResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_staff_account(
    payload: StaffAccountCreate,
    db: Session = Depends(get_db),
    current_user: dict = Depends(management_required),
):
    email = str(payload.email).lower().strip()
    if UserRepository.get_by_email(db, email):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists.",
        )

    first_name, *remaining_names = payload.name.strip().split(maxsplit=1)
    user = User(
        first_name=first_name,
        last_name=remaining_names[0] if remaining_names else None,
        email=email,
        password_hash=get_password_hash(payload.temporary_password),
        role=payload.role,
        is_active=True,
        must_change_password=True,
    )
    db.add(user)
    try:
        db.commit()
        db.refresh(user)
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists.",
        )
    return user


@router.patch("/{user_id}/active", response_model=StaffAccountResponse)
def set_staff_account_active(
    user_id: str,
    payload: UserActiveUpdate,
    db: Session = Depends(get_db),
    current_user: dict = Depends(management_required),
):
    user = UserRepository.get_by_id(db, user_id)
    if not user or str(user.role or "").strip().lower().replace("-", "_").replace(" ", "_") not in STAFF_ROLE_KEYS:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Staff account not found.",
        )

    user.is_active = payload.is_active
    db.commit()
    db.refresh(user)
    return user

@router.get("/", response_model=list[UserResponse])
def get_users(
    db: Session = Depends(get_db),
    current_user: dict = Depends(role_required(["Admin"]))
):
    return UserRepository.get_all(db)

@router.get("/{user_id}", response_model=UserResponse)
def get_user(
    user_id: str,
    db: Session = Depends(get_db),
    current_user: dict = Depends(role_required(["Admin"]))
):
    user = UserRepository.get_by_id(db, user_id)
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    return user

@router.put("/{user_id}", response_model=UserResponse)
def update_user(
    user_id: str,
    payload: UserUpdate,
    db: Session = Depends(get_db),
    current_user: dict = Depends(role_required(["Admin"]))
):
    user = UserRepository.get_by_id(db, user_id)
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    return UserRepository.update(db, user, payload.model_dump(exclude_unset=True))

@router.delete("/{user_id}", status_code=204)
def delete_user(
    user_id: str,
    db: Session = Depends(get_db),
    current_user: dict = Depends(role_required(["Admin"]))
):
    user = UserRepository.get_by_id(db, user_id)
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    UserRepository.delete(db, user)
