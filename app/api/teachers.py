from datetime import date
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.students import _school_id_for_user, _split_name
from app.core.database import get_db
from app.core.dependencies import get_current_user
from app.core.permissions import (
    require_directory_permission,
)
from app.schemas.teacher import TeacherCreate, TeacherDirectoryItem, TeacherUpdate
from app.services.profile_accounts import get_or_create_profile_user


router = APIRouter(prefix="/teachers", tags=["Teachers"])


def _teacher_select(where_clause: str) -> str:
    return f"""
        SELECT
            t.id,
            t.employee_number,
            concat_ws(' ', t.first_name, t.last_name) AS name,
            COALESCE(t.designation, 'Not assigned') AS specialty,
            t.years_of_experience,
            t.email::text AS email,
            t.phone,
            t.date_of_birth,
            t.gender,
            t.address,
            t.nationality,
            t.state,
            t.mother_tongue,
            t.blood_group,
            t.aadhaar_id,
            t.joining_date,
            t.status
        FROM teachers t
        {where_clause}
    """


@router.get("", response_model=list[TeacherDirectoryItem])
def list_teachers(
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    school_id = _school_id_for_user(db, current_user)
    require_directory_permission(db, current_user, school_id, "teachers", "view")
    rows = db.execute(text(_teacher_select("""
        WHERE t.school_id = :school_id
        ORDER BY t.created_at DESC, t.first_name, t.last_name
    """)), {"school_id": school_id}).mappings().all()
    return rows


@router.post("", response_model=TeacherDirectoryItem, status_code=status.HTTP_201_CREATED)
def create_teacher(
    payload: TeacherCreate,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    school_id = _school_id_for_user(db, current_user)
    require_directory_permission(db, current_user, school_id, "teachers", "add")
    first_name, last_name = payload.name, payload.surname
    teacher_name = f"{payload.name} {payload.surname}".strip()
    today = date.today()
    employee_number = f"TCH-{today:%Y}-{uuid4().hex[:8].upper()}"

    try:
        user_id = get_or_create_profile_user(
            db,
            name=teacher_name,
            email=str(payload.email),
            phone=payload.phone,
            role="Teacher",
        )
        teacher_id = db.execute(text("""
            INSERT INTO teachers (
                school_id, employee_number, first_name, last_name,
                email, phone, joining_date, designation, status, user_id,
                date_of_birth, gender, address, nationality, state, mother_tongue,
                blood_group, aadhaar_id, years_of_experience
            ) VALUES (
                :school_id, :employee_number, :first_name, :last_name,
                :email, :phone, :joining_date, :designation, 'ACTIVE', :user_id,
                :date_of_birth, :gender, :address, :nationality, :state, :mother_tongue,
                :blood_group, :aadhaar_id, :years_of_experience
            )
            RETURNING id
        """), {
            "school_id": school_id,
            "employee_number": employee_number,
            "first_name": first_name,
            "last_name": last_name,
            "email": str(payload.email).lower(),
            "phone": payload.phone,
            "joining_date": today,
            "designation": payload.specialty,
            "user_id": user_id,
            "date_of_birth": payload.date_of_birth,
            "gender": payload.gender,
            "address": payload.address,
            "nationality": payload.nationality,
            "state": payload.state,
            "mother_tongue": payload.mother_tongue,
            "blood_group": payload.blood_group,
            "aadhaar_id": payload.aadhaar_id,
            "years_of_experience": payload.years_of_experience,
        }).scalar_one()
        row = db.execute(text(_teacher_select("""
            WHERE t.id = :teacher_id AND t.school_id = :school_id
        """)), {"teacher_id": teacher_id, "school_id": school_id}).mappings().one()
        db.commit()
        return row
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="The teacher could not be saved because a matching record already exists.",
        )
    except Exception:
        db.rollback()
        raise


@router.put("/{teacher_id}", response_model=TeacherDirectoryItem)
def update_teacher(
    teacher_id: UUID,
    payload: TeacherUpdate,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    school_id = _school_id_for_user(db, current_user)
    require_directory_permission(db, current_user, school_id, "teachers", "edit")
    existing = db.execute(text("""
        SELECT id, user_id FROM teachers
        WHERE id = :teacher_id AND school_id = :school_id
    """), {"teacher_id": teacher_id, "school_id": school_id}).mappings().one_or_none()
    if existing is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Teacher not found.")

    first_name, _middle_name, last_name = _split_name(payload.full_name)
    try:
        db.execute(text("""
            UPDATE teachers
            SET first_name = :first_name,
                last_name = :last_name,
                designation = :designation,
                email = :email,
                phone = :phone,
                date_of_birth = :date_of_birth,
                gender = :gender,
                address = :address,
                nationality = :nationality,
                state = :state,
                mother_tongue = :mother_tongue,
                blood_group = :blood_group,
                aadhaar_id = :aadhaar_id,
                years_of_experience = :years_of_experience,
                status = :status,
                updated_at = CURRENT_TIMESTAMP
            WHERE id = :teacher_id AND school_id = :school_id
        """), {
            "teacher_id": teacher_id,
            "school_id": school_id,
            "first_name": first_name,
            "last_name": last_name,
            "designation": payload.specialty,
            "email": str(payload.email).lower() if payload.email else None,
            "phone": payload.phone or None,
            "date_of_birth": payload.date_of_birth,
            "gender": payload.gender,
            "address": payload.address,
            "nationality": payload.nationality,
            "state": payload.state,
            "mother_tongue": payload.mother_tongue,
            "blood_group": payload.blood_group,
            "aadhaar_id": payload.aadhaar_id,
            "years_of_experience": payload.years_of_experience,
            "status": payload.status,
        })
        if existing["user_id"] is not None:
            db.execute(text("""
                UPDATE users
                SET first_name = :first_name, last_name = :last_name,
                    email = COALESCE(:email, email), phone = COALESCE(:phone, phone),
                    updated_at = CURRENT_TIMESTAMP
                WHERE id = :user_id AND must_change_password = TRUE
            """), {
                "email": str(payload.email).lower() if payload.email else None,
                "phone": payload.phone or None,
                "first_name": first_name,
                "last_name": last_name,
                "user_id": existing["user_id"],
            })
        row = db.execute(text(_teacher_select("""
            WHERE t.id = :teacher_id AND t.school_id = :school_id
        """)), {"teacher_id": teacher_id, "school_id": school_id}).mappings().one()
        db.commit()
        return row
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="The teacher could not be updated because a matching record already exists.",
        )
    except Exception:
        db.rollback()
        raise
