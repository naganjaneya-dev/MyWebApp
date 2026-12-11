from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.api.students import _school_id_for_user
from app.core.database import get_db
from app.core.dependencies import get_current_user
from app.schemas.admission import AdmissionEnquiryCreate, AdmissionEnquiryUpdate


router = APIRouter(prefix="/admission-enquiries", tags=["Admission enquiries"])


def _front_office_only(current_user: dict) -> None:
    role = str(current_user.get("role", "")).strip().lower().replace("-", "_").replace(" ", "_")
    if role != "front_office":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only Front Office staff can manage admission enquiries.",
        )


def _user_id(db: Session, current_user: dict) -> UUID:
    user_id = db.execute(text("""
        SELECT id FROM users WHERE lower(email::text) = lower(:email) LIMIT 1
    """), {"email": current_user.get("sub", "")}).scalar_one_or_none()
    if user_id is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="The signed-in account could not be resolved.")
    return user_id


def _select_enquiry(db: Session, school_id, enquiry_id: UUID):
    return db.execute(text("""
        SELECT enquiry.id, enquiry.enquiry_number, enquiry.student_name,
               enquiry.date_of_birth, enquiry.grade_applying_for, enquiry.current_school,
               enquiry.guardian_name, enquiry.relationship, enquiry.phone, enquiry.email,
               enquiry.discussion_date, enquiry.discussion_time::text AS discussion_time,
               enquiry.discussion_notes, enquiry.status, enquiry.confirmed_at,
               enquiry.created_at, enquiry.updated_at,
               COALESCE(NULLIF(concat_ws(' ', creator.first_name, creator.last_name), ''), creator.email::text) AS created_by_name,
               COALESCE(NULLIF(concat_ws(' ', confirmer.first_name, confirmer.last_name), ''), confirmer.email::text) AS confirmed_by_name
        FROM admission_enquiries enquiry
        LEFT JOIN users creator ON creator.id = enquiry.created_by
        LEFT JOIN users confirmer ON confirmer.id = enquiry.confirmed_by
        WHERE enquiry.school_id = :school_id AND enquiry.id = :enquiry_id
    """), {"school_id": school_id, "enquiry_id": enquiry_id}).mappings().one_or_none()


@router.get("")
def list_admission_enquiries(
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    _front_office_only(current_user)
    school_id = _school_id_for_user(db, current_user)
    items = db.execute(text("""
        SELECT enquiry.id, enquiry.enquiry_number, enquiry.student_name,
               enquiry.date_of_birth, enquiry.grade_applying_for, enquiry.current_school,
               enquiry.guardian_name, enquiry.relationship, enquiry.phone, enquiry.email,
               enquiry.discussion_date, enquiry.discussion_time::text AS discussion_time,
               enquiry.discussion_notes, enquiry.status, enquiry.confirmed_at,
               enquiry.created_at, enquiry.updated_at,
               COALESCE(NULLIF(concat_ws(' ', creator.first_name, creator.last_name), ''), creator.email::text) AS created_by_name,
               COALESCE(NULLIF(concat_ws(' ', confirmer.first_name, confirmer.last_name), ''), confirmer.email::text) AS confirmed_by_name
        FROM admission_enquiries enquiry
        LEFT JOIN users creator ON creator.id = enquiry.created_by
        LEFT JOIN users confirmer ON confirmer.id = enquiry.confirmed_by
        WHERE enquiry.school_id = :school_id
        ORDER BY CASE enquiry.status
            WHEN 'NEW' THEN 0 WHEN 'DISCUSSION' THEN 1 WHEN 'APPLICATION' THEN 2
            WHEN 'ADMISSION_CONFIRMED' THEN 3 ELSE 4 END,
            enquiry.created_at DESC
        LIMIT 1000
    """), {"school_id": school_id}).mappings().all()
    return {"items": [dict(item) for item in items]}


@router.post("", status_code=status.HTTP_201_CREATED)
def create_admission_enquiry(
    payload: AdmissionEnquiryCreate,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    _front_office_only(current_user)
    school_id = _school_id_for_user(db, current_user)
    user_id = _user_id(db, current_user)
    enquiry_number = f"ENQ-{uuid4().hex[:8].upper()}"
    enquiry_id = db.execute(text("""
        INSERT INTO admission_enquiries (
            school_id, enquiry_number, student_name, date_of_birth,
            grade_applying_for, current_school, guardian_name, relationship,
            phone, email, discussion_date, discussion_time, discussion_notes, created_by
        ) VALUES (
            :school_id, :enquiry_number, :student_name, :date_of_birth,
            :grade_applying_for, :current_school, :guardian_name, :relationship,
            :phone, :email, :discussion_date, :discussion_time, :discussion_notes, :user_id
        )
        RETURNING id
    """), {
        "school_id": school_id,
        "enquiry_number": enquiry_number,
        "student_name": payload.student_name,
        "date_of_birth": payload.date_of_birth,
        "grade_applying_for": payload.grade_applying_for,
        "current_school": payload.current_school,
        "guardian_name": payload.guardian_name,
        "relationship": payload.relationship,
        "phone": payload.phone,
        "email": str(payload.email).lower() if payload.email else None,
        "discussion_date": payload.discussion_date,
        "discussion_time": payload.discussion_time,
        "discussion_notes": payload.discussion_notes,
        "user_id": user_id,
    }).scalar_one()
    db.commit()
    return dict(_select_enquiry(db, school_id, enquiry_id))


@router.patch("/{enquiry_id}")
def update_admission_enquiry(
    enquiry_id: UUID,
    payload: AdmissionEnquiryUpdate,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    _front_office_only(current_user)
    if payload.status is None and payload.discussion_notes is None:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Provide a status or discussion note to update.")

    school_id = _school_id_for_user(db, current_user)
    user_id = _user_id(db, current_user)
    existing = db.execute(text("""
        SELECT id, status, confirmed_at FROM admission_enquiries
        WHERE id = :enquiry_id AND school_id = :school_id
        FOR UPDATE
    """), {"enquiry_id": enquiry_id, "school_id": school_id}).mappings().one_or_none()
    if existing is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Admission enquiry not found.")

    next_status = payload.status or existing["status"]
    is_confirming = next_status == "ADMISSION_CONFIRMED"
    db.execute(text("""
        UPDATE admission_enquiries
        SET status = :status,
            discussion_notes = COALESCE(:discussion_notes, discussion_notes),
            confirmed_by = CASE WHEN :is_confirming THEN COALESCE(confirmed_by, :user_id) ELSE NULL END,
            confirmed_at = CASE WHEN :is_confirming THEN COALESCE(confirmed_at, now()) ELSE NULL END,
            updated_at = now()
        WHERE id = :enquiry_id AND school_id = :school_id
    """), {
        "status": next_status,
        "discussion_notes": payload.discussion_notes,
        "is_confirming": is_confirming,
        "user_id": user_id,
        "enquiry_id": enquiry_id,
        "school_id": school_id,
    })
    db.commit()
    return dict(_select_enquiry(db, school_id, enquiry_id))
