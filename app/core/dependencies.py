from jose import JWTError, jwt

from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPBearer
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.database import get_db, set_tenant_context
from app.core.permissions import normalize_role
from app.core.tenant import get_active_memberships, school_id_from_claims


security = HTTPBearer()
security_dependency = Depends(security)


def get_current_user_any_state(token=security_dependency, db: Session = Depends(get_db)):
    try:
        payload = jwt.decode(
            token.credentials,
            settings.SECRET_KEY,
            algorithms=[settings.ALGORITHM],
        )
    except JWTError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid token",
        ) from exc

    user_id = payload.get("user_id")
    try:
        school_id = school_id_from_claims(payload)
        set_tenant_context(db, school_id)
    except (ValueError, RuntimeError) as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Sign in again to select an active school account.",
        ) from exc
    if not user_id:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Sign in again to select an active school account.",
        )

    memberships = get_active_memberships(db, user_id=user_id, school_id=school_id)
    token_role = normalize_role(payload.get("role"))
    membership = next(
        (row for row in memberships if normalize_role(row["role_name"]) == token_role),
        None,
    )
    if membership is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="This school access is no longer active. Sign in again.",
        )

    payload["user_id"] = str(user_id)
    payload["school_id"] = str(school_id)
    payload["role"] = membership["role_name"]
    return payload


def get_current_user(current_user=Depends(get_current_user_any_state)):
    if current_user.get("must_change_password"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Change your temporary password before continuing.",
        )
    return current_user


current_user_dependency = Depends(get_current_user)


def role_required(allowed_roles):
    allowed = {normalize_role(role) for role in allowed_roles}

    def dependency(current_user=current_user_dependency):
        user_role = normalize_role(current_user.get("role"))
        is_super_admin_allowed_as_admin = user_role == "super_admin" and "admin" in allowed
        if user_role not in allowed and not is_super_admin_allowed_as_admin:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access denied",
            )
        return current_user

    return dependency
