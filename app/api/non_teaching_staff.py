from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.api.students import _school_id_for_user
from app.core.database import get_db
from app.core.dependencies import get_current_user
from app.schemas.leave import NonTeachingStaffRequestCreate, NonTeachingStaffRequestReview


router = APIRouter(prefix="/non-teaching-staff/requests", tags=["Non-teaching staff"])

REQUESTER_ROLES = {"back_office", "accountant"}
FRONT_OFFICE_ROLES = {"front_office"}


def _role(user: dict) -> str:
    return str(user.get("role", "")).strip().lower().replace("-", "_").replace(" ", "_")


def _user_id(db: Session, user: dict) -> UUID:
    user_id = db.execute(text("""
        SELECT id FROM users WHERE lower(email::text) = lower(:email) LIMIT 1
    """), {"email": user.get("sub", "")}).scalar_one_or_none()
    if user_id is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="The signed-in account could not be resolved.")
    return user_id


def _request_select():
    return """
        SELECT request.id, request.request_type, request.from_date, request.to_date,
               request.from_time, request.to_time, request.reason, request.status,
               request.review_note, request.created_at, request.reviewed_at,
               staff.id AS staff_user_id,
               concat_ws(' ', staff.first_name, staff.last_name) AS staff_name,
               staff.email AS staff_email, staff.role AS staff_role,
               request.submitted_by,
               concat_ws(' ', submitter.first_name, submitter.last_name) AS submitted_by_name,
               concat_ws(' ', reviewer.first_name, reviewer.last_name) AS reviewer_name
        FROM non_teaching_staff_requests request
        JOIN users staff ON staff.id = request.staff_user_id
        LEFT JOIN users submitter ON submitter.id = request.submitted_by
        LEFT JOIN users reviewer ON reviewer.id = request.reviewed_by
    """


@router.get("")
def list_non_teaching_staff_requests(
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    role = _role(current_user)
    if role not in REQUESTER_ROLES | FRONT_OFFICE_ROLES:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Non-teaching staff requests are not available for this account role.")

    school_id = _school_id_for_user(db, current_user)
    params = {"school_id": school_id}
    filters = ["request.school_id = :school_id"]
    if role in REQUESTER_ROLES:
        params["staff_user_id"] = _user_id(db, current_user)
        filters.append("request.staff_user_id = :staff_user_id")

    rows = db.execute(text(f"""
        {_request_select()}
        WHERE {' AND '.join(filters)}
        ORDER BY CASE request.status WHEN 'PENDING' THEN 0 ELSE 1 END,
                 request.created_at DESC
        LIMIT 500
    """), params).mappings().all()
    staff_rows = []
    if role in FRONT_OFFICE_ROLES:
        staff_rows = db.execute(text("""
            SELECT DISTINCT staff.id, concat_ws(' ', staff.first_name, staff.last_name) AS name,
                   staff.email, staff.role
            FROM users staff
            JOIN school_users membership ON membership.user_id = staff.id
            WHERE membership.school_id = :school_id
              AND membership.is_active = TRUE
              AND staff.is_active = TRUE
              AND lower(replace(replace(staff.role, ' ', '_'), '-', '_'))
                  IN ('back_office', 'accountant')
            ORDER BY name, staff.email
        """), {"school_id": school_id}).mappings().all()
    return {
        "requests": [dict(row) for row in rows],
        "staff": [dict(row) for row in staff_rows],
        "can_review": role in FRONT_OFFICE_ROLES,
    }


@router.post("", status_code=status.HTTP_201_CREATED)
def create_non_teaching_staff_request(
    payload: NonTeachingStaffRequestCreate,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    role = _role(current_user)
    if role not in FRONT_OFFICE_ROLES:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only Front Office can submit non-teaching staff requests.")

    school_id = _school_id_for_user(db, current_user)
    submitted_by = _user_id(db, current_user)
    staff_user = db.execute(text("""
        SELECT staff.id, concat_ws(' ', staff.first_name, staff.last_name) AS name
        FROM users staff
        JOIN school_users membership ON membership.user_id = staff.id
        WHERE staff.id = :staff_user_id
          AND membership.school_id = :school_id
          AND membership.is_active = TRUE
          AND staff.is_active = TRUE
          AND lower(replace(replace(staff.role, ' ', '_'), '-', '_'))
              IN ('back_office', 'accountant')
        LIMIT 1
    """), {"staff_user_id": payload.staff_user_id, "school_id": school_id}).mappings().one_or_none()
    if staff_user is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Select an active Back Office or Accountant staff account in your school.")

    to_date = payload.to_date or payload.from_date
    request_id = db.execute(text("""
        INSERT INTO non_teaching_staff_requests (
            school_id, staff_user_id, submitted_by, request_type, from_date, to_date,
            from_time, to_time, reason
        ) VALUES (
            :school_id, :staff_user_id, :submitted_by, :request_type, :from_date, :to_date,
            :from_time, :to_time, :reason
        ) RETURNING id
    """), {
        "school_id": school_id,
        "staff_user_id": payload.staff_user_id,
        "submitted_by": submitted_by,
        "request_type": payload.request_type,
        "from_date": payload.from_date,
        "to_date": to_date,
        "from_time": payload.from_time,
        "to_time": payload.to_time,
        "reason": payload.reason,
    }).scalar_one()

    notification_message = (
        f"{payload.request_type.title()} request for {staff_user['name']} "
        f"for {payload.from_date.isoformat()}"
        + (f" to {to_date.isoformat()}" if payload.request_type == "LEAVE" and to_date != payload.from_date else "")
        + (f" ({payload.from_time.strftime('%H:%M')}–{payload.to_time.strftime('%H:%M')})" if payload.request_type == "PERMISSION" else "")
        + ". Please review the request."
    )
    db.execute(text("""
        INSERT INTO user_notifications (
            school_id, user_id, notification_type, source_id, title, message, href
        )
        SELECT :school_id, recipient.id, 'NON_TEACHING_REQUEST_SUBMITTED', :request_id,
               'Non-teaching staff request', :message, '/non-teaching-staff'
        FROM users recipient
        JOIN school_users membership ON membership.user_id = recipient.id
        WHERE membership.school_id = :school_id
          AND membership.is_active = TRUE
          AND recipient.is_active = TRUE
          AND lower(replace(replace(recipient.role, ' ', '_'), '-', '_')) = 'front_office'
          AND recipient.id <> :submitted_by
        ON CONFLICT (school_id, user_id, notification_type, source_id) DO NOTHING
    """), {"school_id": school_id, "request_id": request_id, "message": notification_message, "submitted_by": submitted_by})
    db.commit()
    return {"id": str(request_id), "message": "The request has been submitted for Front Office approval."}


@router.patch("/{request_id}")
def review_non_teaching_staff_request(
    request_id: UUID,
    payload: NonTeachingStaffRequestReview,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    if _role(current_user) not in FRONT_OFFICE_ROLES:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only Front Office can approve or decline these requests.")

    school_id = _school_id_for_user(db, current_user)
    reviewer_id = _user_id(db, current_user)
    request = db.execute(text("""
        SELECT request.id, request.staff_user_id, request.request_type,
               request.from_date, request.to_date, request.from_time, request.to_time,
               request.status, concat_ws(' ', staff.first_name, staff.last_name) AS staff_name
        FROM non_teaching_staff_requests request
        JOIN users staff ON staff.id = request.staff_user_id
        WHERE request.id = :request_id AND request.school_id = :school_id
        FOR UPDATE OF request
    """), {"request_id": request_id, "school_id": school_id}).mappings().one_or_none()
    if request is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="The request could not be found.")
    if request["status"] != "PENDING":
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="This request has already been reviewed.")

    db.execute(text("""
        UPDATE non_teaching_staff_requests
        SET status = :decision, review_note = :review_note,
            reviewed_by = :reviewer_id, reviewed_at = now(), updated_at = now()
        WHERE id = :request_id AND school_id = :school_id
    """), {
        "decision": payload.decision,
        "review_note": payload.review_note,
        "reviewer_id": reviewer_id,
        "request_id": request_id,
        "school_id": school_id,
    })
    date_summary = request["from_date"].strftime("%d %b %Y")
    if request["request_type"] == "LEAVE" and request["to_date"] != request["from_date"]:
        date_summary += f" to {request['to_date'].strftime('%d %b %Y')}"
    if request["request_type"] == "PERMISSION":
        date_summary += f" ({request['from_time'].strftime('%H:%M')}–{request['to_time'].strftime('%H:%M')})"
    db.execute(text("""
        INSERT INTO user_notifications (
            school_id, user_id, notification_type, source_id, title, message, href
        ) VALUES (
            :school_id, :staff_user_id, 'NON_TEACHING_REQUEST_REVIEWED', :request_id,
            :title, :message, '/non-teaching-staff'
        )
        ON CONFLICT (school_id, user_id, notification_type, source_id)
        DO UPDATE SET title = EXCLUDED.title, message = EXCLUDED.message,
                      href = EXCLUDED.href, is_read = FALSE, dismissed_at = NULL,
                      resolved_at = NULL, updated_at = now()
    """), {
        "school_id": school_id,
        "staff_user_id": request["staff_user_id"],
        "request_id": request_id,
        "title": f"{request['request_type'].title()} request {payload.decision.lower()}",
        "message": f"Your {request['request_type'].lower()} request for {date_summary} was {payload.decision.lower()} by Front Office.",
    })
    db.commit()
    return {"message": f"The request has been {payload.decision.lower()}.", "status": payload.decision}
