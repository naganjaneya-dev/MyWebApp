from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.api.students import _school_id_for_user
from app.core.database import get_db
from app.core.dependencies import get_current_user
from app.schemas.circulars_schedules import CircularScheduleData, CircularScheduleReview


router = APIRouter(prefix="/circulars-schedules", tags=["Circulars and schedules"])

FRONT_OFFICE_ROLES = {"front_office"}
MANAGEMENT_ROLES = {"super_admin", "admin", "administrator", "principal"}
RECIPIENT_ROLES = {"parent", "teacher"}


def _role(user: dict) -> str:
    return str(user.get("role", "")).strip().lower().replace("-", "_").replace(" ", "_")


def _user_id(db: Session, user: dict) -> UUID:
    user_id = db.execute(text("""
        SELECT id FROM users WHERE lower(email::text) = lower(:email) LIMIT 1
    """), {"email": user.get("sub", "")}).scalar_one_or_none()
    if user_id is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="The signed-in account could not be resolved.")
    return user_id


def _select_items(db: Session, school_id, where_clause: str, params: dict):
    return [dict(row) for row in db.execute(text(f"""
        SELECT item.id, item.entry_type, item.title, item.content, item.audience,
               item.category,
               item.event_date, item.end_date, item.event_time::text AS event_time,
               item.end_time::text AS end_time, item.location, item.status,
               item.review_note, item.created_at, item.published_at,
               item.created_by, item.published_by,
               concat_ws(' ', creator.first_name, creator.last_name) AS requested_by_name,
               creator.role AS requested_by_role,
               concat_ws(' ', publisher.first_name, publisher.last_name) AS published_by_name
        FROM circular_schedule_items item
        LEFT JOIN users creator ON creator.id = item.created_by
        LEFT JOIN users publisher ON publisher.id = item.published_by
        WHERE item.school_id = :school_id AND {where_clause}
        ORDER BY CASE item.status WHEN 'PENDING' THEN 0 ELSE 1 END,
                 item.event_date NULLS LAST, item.created_at DESC
        LIMIT 500
    """), {"school_id": school_id, **params}).mappings().all()]


def _insert_item(db: Session, school_id, user_id, payload: CircularScheduleData, *, status_value: str):
    is_published = status_value == "PUBLISHED"
    row = db.execute(text("""
        INSERT INTO circular_schedule_items (
            school_id, entry_type, title, content, audience, category, event_date, end_date,
            event_time, end_time, location, status, created_by, published_by,
            published_at
        ) VALUES (
            :school_id, :entry_type, :title, :content, :audience, :category, :event_date,
            :end_date, :event_time, :end_time, :location, :status, :user_id,
            :published_by, CASE WHEN :is_published THEN now() ELSE NULL END
        )
        RETURNING id
    """), {
        "school_id": school_id,
        "entry_type": payload.entry_type,
        "title": payload.title,
        "content": payload.content,
        "audience": payload.audience,
        "category": payload.category,
        "event_date": payload.event_date,
        "end_date": payload.end_date,
        "event_time": payload.event_time,
        "end_time": payload.end_time,
        "location": payload.location,
        "status": status_value,
        "user_id": user_id,
        "published_by": user_id if is_published else None,
        "is_published": is_published,
    }).scalar_one()
    db.commit()
    return row


@router.get("")
def list_circulars_schedules(
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    role = _role(current_user)
    if role not in FRONT_OFFICE_ROLES | MANAGEMENT_ROLES | RECIPIENT_ROLES:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Circulars and schedules are not available for this account role.")

    school_id = _school_id_for_user(db, current_user)
    if role in FRONT_OFFICE_ROLES:
        items = _select_items(db, school_id, "TRUE", {})
    elif role in RECIPIENT_ROLES:
        audience = "PARENTS" if role == "parent" else "TEACHERS"
        items = _select_items(db, school_id, "item.status = 'PUBLISHED' AND item.audience IN (:audience, 'BOTH', 'ALL')", {"audience": audience})
    else:
        user_id = _user_id(db, current_user)
        items = _select_items(db, school_id, "(item.status = 'PUBLISHED' OR item.created_by = :user_id)", {"user_id": user_id})
        for item in items:
            item["is_own_request"] = str(item["created_by"]) == str(user_id)
    return {"items": items}


@router.post("/requests", status_code=status.HTTP_201_CREATED)
def create_desk_request(
    payload: CircularScheduleData,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    role = _role(current_user)
    if role not in MANAGEMENT_ROLES:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only the Correspondent or Principal can submit a circular or schedule desk request.")

    school_id = _school_id_for_user(db, current_user)
    user_id = _user_id(db, current_user)
    item_id = _insert_item(db, school_id, user_id, payload, status_value="PENDING")
    return {"id": str(item_id), "message": "Desk request sent to Front Office."}


@router.post("", status_code=status.HTTP_201_CREATED)
def create_direct_publication(
    payload: CircularScheduleData,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    if _role(current_user) not in FRONT_OFFICE_ROLES:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only Front Office can publish circulars and schedules directly.")

    school_id = _school_id_for_user(db, current_user)
    user_id = _user_id(db, current_user)
    item_id = _insert_item(db, school_id, user_id, payload, status_value="PUBLISHED")
    return {"id": str(item_id), "message": "Circular or schedule published."}


@router.post("/{item_id}/review")
def review_desk_request(
    item_id: UUID,
    payload: CircularScheduleReview,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    if _role(current_user) not in FRONT_OFFICE_ROLES:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only Front Office can review circular and schedule desk requests.")

    school_id = _school_id_for_user(db, current_user)
    user_id = _user_id(db, current_user)
    new_status = "PUBLISHED" if payload.action == "PUBLISH" else "REJECTED"
    result = db.execute(text("""
        UPDATE circular_schedule_items
        SET status = :new_status,
            review_note = :note,
            reviewed_by = :user_id,
            reviewed_at = now(),
            published_by = CASE WHEN :is_publish THEN :user_id ELSE NULL END,
            published_at = CASE WHEN :is_publish THEN now() ELSE NULL END,
            updated_at = now()
        WHERE school_id = :school_id AND id = :item_id AND status = 'PENDING'
        RETURNING id
    """), {
        "new_status": new_status,
        "note": payload.note,
        "user_id": user_id,
        "is_publish": payload.action == "PUBLISH",
        "school_id": school_id,
        "item_id": item_id,
    }).scalar_one_or_none()
    if result is None:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="This pending desk request was not found.")
    db.commit()
    return {"id": str(result), "status": new_status, "message": "Desk request updated."}
