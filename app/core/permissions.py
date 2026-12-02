from fastapi import HTTPException, status
from sqlalchemy import text


def role_key(value: object) -> str:
    return str(value or "").strip().lower().replace("-", "_").replace(" ", "_")


def normalize_role(value: object) -> str:
    role = role_key(value)
    aliases = {
        "administrator": "admin",
        "principal": "admin",
        "management": "admin",
        "correspondent": "super_admin",
        "super_administrator": "super_admin",
    }
    return aliases.get(role, role)


def require_administrator(current_user: dict) -> dict:
    if normalize_role(current_user.get("role")) != "admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only administrators can perform this action.",
        )
    return current_user


def require_directory_permission(
    db,
    current_user: dict,
    school_id,
    resource: str,
    action: str,
) -> dict:
    """Enforce the fixed Front Office and Admin directory capabilities."""
    # Resolve the persisted role for this authenticated account. The frontend
    # receives the role from the login response, while older access tokens can
    # still carry a previous role value. Using the account record keeps list,
    # create, and edit permissions aligned with the role currently displayed.
    email = current_user.get("sub")
    stored_role = None
    if email:
        stored_role = db.execute(text("""
            SELECT role
            FROM users
            WHERE lower(email::text) = lower(:email)
            LIMIT 1
        """), {"email": email}).scalar_one_or_none()
    role = normalize_role(stored_role if stored_role is not None else current_user.get("role"))
    if role == "admin":
        if action in {"view", "edit"}:
            return current_user
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only Front Office staff can add student or teacher records.",
        )

    if role == "front_office":
        if action in {"view", "add"}:
            return current_user

    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail=f"You do not have an active {action} permission for the {resource} directory.",
    )
