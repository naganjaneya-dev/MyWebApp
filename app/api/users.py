from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.database import get_db, set_tenant_context
from app.core.dependencies import role_required
from app.core.tenant import database_uuid, replace_school_membership_roles
from app.models.user import User
from app.schemas.user import UserResponse, UserUpdate

router = APIRouter(prefix="/users", tags=["Users"])
_admin = role_required(["Admin"])


def _school_id(db: Session, current_user: dict) -> UUID:
    try:
        return set_tenant_context(db, current_user["school_id"])
    except (KeyError, TypeError, ValueError, RuntimeError) as exc:
        raise HTTPException(status_code=403, detail="Select an active school account and sign in again.") from exc


def _membership_role(db: Session, *, user_id, school_id, active_only: bool = True) -> str | None:
    active_clause = "AND su.is_active = TRUE" if active_only else ""
    return db.execute(text(f"""
        SELECT r.name
        FROM school_users su JOIN roles r ON r.id=su.role_id
        WHERE su.school_id=:school_id AND su.user_id=:user_id {active_clause}
        ORDER BY su.is_active DESC, r.id
        LIMIT 1
    """), {"school_id": school_id, "user_id": user_id}).scalar_one_or_none()


def _response(user: User, role: str) -> dict:
    return {"id": user.id, "name": user.name, "email": user.email, "role": role}


@router.get("/", response_model=list[UserResponse])
def get_users(db: Session = Depends(get_db), current_user: dict = Depends(_admin)):
    school_id = _school_id(db, current_user)
    rows = db.execute(text("""
        SELECT u.id, r.name AS role
        FROM users u JOIN school_users su ON su.user_id=u.id
        JOIN roles r ON r.id=su.role_id
        WHERE su.school_id=:school_id AND su.is_active=TRUE AND u.is_active=TRUE
        ORDER BY u.email, r.name
    """), {"school_id": database_uuid(db, school_id)}).mappings().all()
    responses = []
    for row in rows:
        user = db.get(User, UUID(str(row["id"])))
        if user is not None:
            responses.append(_response(user, row["role"]))
    return responses


def _user_in_school(db: Session, user_id: str, school_id: UUID) -> tuple[User, str]:
    try:
        parsed_id = UUID(user_id)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail="User not found") from exc
    role = _membership_role(
        db, user_id=database_uuid(db, parsed_id),
        school_id=database_uuid(db, school_id), active_only=False,
    )
    user = db.get(User, parsed_id) if role is not None else None
    if user is None:
        raise HTTPException(status_code=404, detail="User is not assigned to this school")
    return user, role


@router.get("/{user_id}", response_model=UserResponse)
def get_user(user_id: str, db: Session = Depends(get_db), current_user: dict = Depends(_admin)):
    school_id = _school_id(db, current_user)
    user, role = _user_in_school(db, user_id, school_id)
    return _response(user, role)


@router.put("/{user_id}", response_model=UserResponse)
def update_user(user_id: str, payload: UserUpdate,
                db: Session = Depends(get_db), current_user: dict = Depends(_admin)):
    school_id = _school_id(db, current_user)
    user, _ = _user_in_school(db, user_id, school_id)
    if payload.role is None:
        raise HTTPException(status_code=422, detail="Provide a school role to update.")
    try:
        role = replace_school_membership_roles(
            db, user_id=user.id, school_id=school_id, role=payload.role
        )
        db.commit()
    except ValueError as exc:
        db.rollback()
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return _response(user, role)


@router.delete("/{user_id}", status_code=204)
def delete_user(user_id: str, db: Session = Depends(get_db), current_user: dict = Depends(_admin)):
    school_id = _school_id(db, current_user)
    user, _ = _user_in_school(db, user_id, school_id)
    db.execute(text("""
        UPDATE school_users SET is_active=FALSE
        WHERE school_id=:school_id AND user_id=:user_id AND is_active=TRUE
    """), {"school_id": database_uuid(db, school_id), "user_id": database_uuid(db, user.id)})
    db.commit()
    return None
