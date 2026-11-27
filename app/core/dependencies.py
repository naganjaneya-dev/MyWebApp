from jose import jwt
from jose import JWTError

from fastapi import Depends
from fastapi import HTTPException
from fastapi.security import HTTPBearer

from app.core.config import settings
from app.core.permissions import normalize_role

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


def get_current_user(token=security_dependency):
    payload = get_current_user_any_state(token)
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
        is_super_admin_allowed_as_admin = user_role == "super_admin" and "admin" in allowed
        if user_role not in allowed and not is_super_admin_allowed_as_admin:
            raise HTTPException(
                status_code=403,
                detail="Access denied"
            )

        return current_user

    return dependency

