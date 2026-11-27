from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.api.students import _school_id_for_user
from app.core.database import get_db
from app.core.dependencies import get_current_user
from app.core.permissions import normalize_role, require_administrator
from app.schemas.permissions import DirectoryPermissionUpdate


router = APIRouter(prefix="/permissions", tags=["Permissions"])
RESOURCES = ("students", "teachers")
ACTIONS = ("view", "add", "edit")


def _active_grants(db: Session, school_id):
    rows = db.execute(text("""
        SELECT resource, action, granted_at, expires_at, revoked_at,
               (revoked_at IS NULL AND expires_at > now()) AS active
        FROM front_office_permission_grants
        WHERE school_id = :school_id
    """), {"school_id": school_id}).mappings().all()
    return {
        (row["resource"], row["action"]): {
            "enabled": bool(row["active"]),
            "granted_at": row["granted_at"],
            "expires_at": row["expires_at"],
            "revoked_at": row["revoked_at"],
        }
        for row in rows
    }


def _response(db: Session, school_id, role: str):
    grants = _active_grants(db, school_id)
    directories = {}
    for resource in RESOURCES:
        directories[resource] = {
            action: grants.get((resource, action), {
                "enabled": False,
                "granted_at": None,
                "expires_at": None,
                "revoked_at": None,
            })
            for action in ACTIONS
        }
    return {
        "viewer_role": role,
        "max_duration_minutes": 120,
        "directories": directories,
    }


@router.get("/directories")
def get_directory_permissions(
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    role = normalize_role(current_user.get("role"))
    if role not in {"admin", "super_admin", "front_office"}:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="You cannot view directory permissions.")
    school_id = _school_id_for_user(db, current_user)
    return _response(db, school_id, role)


@router.put("/directories")
def update_directory_permissions(
    payload: DirectoryPermissionUpdate,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    require_administrator(current_user)
    school_id = _school_id_for_user(db, current_user)
    granted_by = db.execute(text("""
        SELECT id FROM users WHERE lower(email::text) = lower(:email) LIMIT 1
    """), {"email": current_user.get("sub", "")}).scalar_one_or_none()
    if granted_by is None:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Administrator account could not be resolved.")

    enabled_actions = {action for action in ACTIONS if getattr(payload, action)}
    for action in ACTIONS:
        if action in enabled_actions:
            db.execute(text("""
                INSERT INTO front_office_permission_grants (
                    school_id, resource, action, granted_by, granted_at, expires_at, revoked_at
                ) VALUES (
                    :school_id, :resource, :action, :granted_by, now(),
                    now() + (:duration_minutes * INTERVAL '1 minute'), NULL
                )
                ON CONFLICT (school_id, resource, action)
                DO UPDATE SET granted_by = EXCLUDED.granted_by,
                              granted_at = EXCLUDED.granted_at,
                              expires_at = EXCLUDED.expires_at,
                              revoked_at = NULL
            """), {
                "school_id": school_id,
                "resource": payload.resource,
                "action": action,
                "granted_by": granted_by,
                "duration_minutes": payload.duration_minutes,
            })
        else:
            db.execute(text("""
                UPDATE front_office_permission_grants
                SET revoked_at = now()
                WHERE school_id = :school_id
                  AND resource = :resource
                  AND action = :action
                  AND revoked_at IS NULL
            """), {
                "school_id": school_id,
                "resource": payload.resource,
                "action": action,
            })

    db.commit()
    return _response(db, school_id, normalize_role(current_user.get("role")))
