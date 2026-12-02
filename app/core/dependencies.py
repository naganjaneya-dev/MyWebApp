from jose import jwt
from jose import JWTError

from fastapi import Depends
from fastapi import HTTPException
from fastapi.security import HTTPBearer

from app.core.config import settings
from app.core.permissions import normalize_role, role_key
from app.core.database import get_db
from app.repositories.user_repository import UserRepository

security = HTTPBearer()
security_dependency = Depends(security)


def get_current_user_any_state(token=security_dependency):

    try:

        payload = jwt.decode(
            token.credentials,
            settings.SECRET_KEY,
            algorithms=[settings.ALGORITHM]
        )

        return payload

    except JWTError:

        raise HTTPException(
            status_code=401,
            detail="Invalid token"
        )


def get_current_user(token=security_dependency, db=Depends(get_db)):
    payload = get_current_user_any_state(token)
    user = UserRepository.get_by_email(db, payload.get("sub", ""))
    if not user or not user.is_active:
        raise HTTPException(
            status_code=401,
            detail="This account is inactive. Contact your school administrator.",
        )
    if payload.get("must_change_password"):
        raise HTTPException(
            status_code=403,
            detail="Change your temporary password before continuing.",
        )
    return payload

current_user_dependency = Depends(get_current_user)


def role_required(allowed_roles):
    allowed = {normalize_role(role) for role in allowed_roles}

    def dependency(current_user=current_user_dependency):
        user_role = normalize_role(current_user.get("role"))
        if user_role not in allowed:
            raise HTTPException(
                status_code=403,
                detail="Access denied"
            )

        return current_user

    return dependency


def management_or_super_admin_required(current_user=current_user_dependency, db=Depends(get_db)):
    email = current_user.get("sub")
    user = UserRepository.get_by_email(db, email or "")
    raw_role = role_key(user.role) if user else ""
    if not user or (raw_role != "management" and normalize_role(user.role) != "super_admin"):
        raise HTTPException(
            status_code=403,
            detail="Only Management or a Correspondent administrator can access this page.",
        )
    return current_user


def management_required(current_user=current_user_dependency, db=Depends(get_db)):
    email = current_user.get("sub")
    user = UserRepository.get_by_email(db, email or "")
    if not user or role_key(user.role) != "management":
        raise HTTPException(
            status_code=403,
            detail="Only Management can access staff account management.",
        )
    return current_user

