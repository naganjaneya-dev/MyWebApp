from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.api.students import _school_id_for_user
from app.core.database import get_db
from app.core.dependencies import get_current_user


router = APIRouter(prefix="/announcements", tags=["Announcements"])

AUDIENCES_BY_ROLE = {
    "parent": ("PARENTS", "BOTH", "ALL"),
    "teacher": ("TEACHERS", "BOTH", "ALL"),
    "back_office": ("BACK_OFFICE", "ALL"),
    "accountant": ("BACK_OFFICE", "ALL"),
    "super_admin": ("CORRESPONDENT", "ALL"),
    "correspondent": ("CORRESPONDENT", "ALL"),
}
PRINCIPAL_ROLES = {"admin", "administrator", "principal"}


@router.get("")
def list_announcements(
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    role = str(current_user.get("role", "")).strip().lower().replace("-", "_").replace(" ", "_")
    if role not in PRINCIPAL_ROLES and role not in AUDIENCES_BY_ROLE:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Announcements are not available for this account role.")

    school_id = _school_id_for_user(db, current_user)
    where_clause = "item.status = 'PUBLISHED'"
    params = {"school_id": school_id}
    if role not in PRINCIPAL_ROLES:
        audiences = AUDIENCES_BY_ROLE[role]
        audience_params = {f"audience_{index}": audience for index, audience in enumerate(audiences)}
        placeholders = ", ".join(f":{name}" for name in audience_params)
        where_clause += f" AND item.audience IN ({placeholders})"
        params.update(audience_params)

    items = [dict(row) for row in db.execute(text(f"""
        SELECT item.id, item.entry_type, item.title, item.content, item.audience,
               item.category, item.event_date, item.end_date, item.event_time::text AS event_time,
               item.end_time::text AS end_time, item.location,
               item.created_at, item.published_at
        FROM circular_schedule_items item
        WHERE item.school_id = :school_id AND {where_clause}
        ORDER BY COALESCE(item.event_date, item.published_at::date) DESC,
                 item.published_at DESC
        LIMIT 500
    """), params).mappings().all()]
    return {"items": items}
