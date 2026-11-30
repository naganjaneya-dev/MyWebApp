from fastapi import HTTPException, status


def normalize_role(value: object) -> str:
    role = str(value or "").strip().lower().replace("-", "_").replace(" ", "_")
    aliases = {
        "administrator": "admin",
        "principal": "admin",
        "super_administrator": "super_admin",
    }
    return aliases.get(role, role)


def require_administrator(current_user: dict) -> dict:
    if normalize_role(current_user.get("role")) not in {"admin", "super_admin"}:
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
    # The signed role claim is accepted only after the request dependency has
    # revalidated it against this user's active school_users membership.
    role = normalize_role(current_user.get("role"))
    if role in {"admin", "super_admin"}:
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
