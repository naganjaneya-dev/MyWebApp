import csv
import io
from datetime import date, datetime
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
from pydantic import ValidationError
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
            t.teacher_category,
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


def _create_teacher_record(
    payload: TeacherCreate,
    db: Session,
    current_user: dict,
    *,
    commit: bool,
    school_id=None,
):
    if school_id is None:
        school_id = _school_id_for_user(db, current_user)
        require_directory_permission(db, current_user, school_id, "teachers", "add")
    first_name, last_name = payload.name, payload.surname
    teacher_name = f"{payload.name} {payload.surname}".strip()
    today = date.today()
    employee_number = f"TCH-{today:%Y}-{uuid4().hex[:8].upper()}"

    try:
        user_id = None
        if payload.email:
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
                email, phone, joining_date, designation, teacher_category, status, user_id,
                date_of_birth, gender, address, nationality, state, mother_tongue,
                blood_group, aadhaar_id, years_of_experience
            ) VALUES (
                :school_id, :employee_number, :first_name, :last_name,
                :email, :phone, :joining_date, :designation, :teacher_category, 'ACTIVE', :user_id,
                :date_of_birth, :gender, :address, :nationality, :state, :mother_tongue,
                :blood_group, :aadhaar_id, :years_of_experience
            )
            RETURNING id
        """), {
            "school_id": school_id,
            "employee_number": employee_number,
            "first_name": first_name,
            "last_name": last_name,
            "email": str(payload.email).lower() if payload.email else None,
            "phone": payload.phone,
            "joining_date": today,
            "designation": payload.specialty,
            "teacher_category": payload.teacher_category,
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
        if commit:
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


@router.post("", response_model=TeacherDirectoryItem, status_code=status.HTTP_201_CREATED)
def create_teacher(
    payload: TeacherCreate,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    return _create_teacher_record(payload, db, current_user, commit=True)


@router.post("/import")
async def import_teachers(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    school_id = _school_id_for_user(db, current_user)
    require_directory_permission(db, current_user, school_id, "teachers", "add")

    if not file.filename or not file.filename.lower().endswith(".csv"):
        raise HTTPException(status_code=415, detail="Upload a CSV file (.csv).")

    contents = await file.read(5 * 1024 * 1024 + 1)
    if len(contents) > 5 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="The CSV file must be 5 MB or smaller.")
    try:
        csv_text = contents.decode("utf-8-sig")
    except UnicodeDecodeError as error:
        raise HTTPException(status_code=422, detail="Save the CSV file as UTF-8 and try again.") from error

    reader = csv.DictReader(io.StringIO(csv_text, newline=""))
    if not reader.fieldnames:
        raise HTTPException(status_code=422, detail="The CSV file is empty or has no header row.")

    headers = [header.strip().lower() if header else "" for header in reader.fieldnames]
    if len(headers) != len(set(headers)):
        raise HTTPException(status_code=422, detail="The CSV contains duplicate column names.")
    reader.fieldnames = headers

    fields = set(TeacherCreate.model_fields)
    required_fields = {"name", "surname", "teacher_category", "specialty", "email", "phone"}
    missing_fields = sorted(required_fields - set(headers))
    unknown_fields = sorted(set(headers) - fields)
    if missing_fields or unknown_fields:
        messages = []
        if missing_fields:
            messages.append(f"Missing required columns: {', '.join(missing_fields)}.")
        if unknown_fields:
            messages.append(f"Unknown columns: {', '.join(unknown_fields)}.")
        raise HTTPException(status_code=422, detail=" ".join(messages))

    valid_rows = []
    row_errors = []
    seen_emails = set()
    category_aliases = {
        "principal": "Principal",
        "pgt": "PGT Teacher",
        "pgt teacher": "PGT Teacher",
        "tgt": "TGT Teacher",
        "tgt teacher": "TGT Teacher",
        "prt": "PRT Teacher",
        "prt teacher": "PRT Teacher",
        "office and admin": "Office and Admin",
        "non teaching staff": "Non Teaching Staff",
        "support staff": "Support Staff",
    }
    try:
        for row_index, raw_row in enumerate(reader, start=2):
            if row_index > 1001:
                raise HTTPException(status_code=413, detail="A CSV import can contain at most 1,000 teacher rows.")
            if None in raw_row:
                row_errors.append({"row": row_index, "errors": ["The row has more values than there are columns."]})
                continue
            if not any(str(value or "").strip() for value in raw_row.values()):
                continue

            values = {
                key: (str(value).strip() or None) if value is not None else None
                for key, value in raw_row.items()
            }
            category = str(values.get("teacher_category") or "").strip()
            if not category:
                row_errors.append({"row": row_index, "errors": ["teacher_category is required."]})
                continue
            values["teacher_category"] = category_aliases.get(category.casefold(), category)

            date_of_birth = values.get("date_of_birth")
            if date_of_birth:
                try:
                    values["date_of_birth"] = date.fromisoformat(date_of_birth).isoformat()
                except ValueError:
                    try:
                        values["date_of_birth"] = datetime.strptime(date_of_birth, "%d-%m-%Y").date().isoformat()
                    except ValueError:
                        pass

            gender = str(values.get("gender") or "").strip().lower().replace("-", "_")
            gender_aliases = {
                "male": "MALE",
                "female": "FEMALE",
                "other": "OTHER",
                "prefer not to say": "PREFER_NOT_TO_SAY",
                "prefer_not_to_say": "PREFER_NOT_TO_SAY",
            }
            if gender:
                values["gender"] = gender_aliases.get(gender, gender.upper())

            try:
                teacher = TeacherCreate.model_validate(values)
            except ValidationError as error:
                errors = [
                    f"{'.'.join(str(part) for part in issue['loc'])}: {issue['msg'].removeprefix('Value error, ')}"
                    for issue in error.errors()
                ]
                row_errors.append({"row": row_index, "errors": errors})
                continue

            if teacher.email:
                normalized_email = str(teacher.email).lower()
                if normalized_email in seen_emails:
                    row_errors.append({"row": row_index, "errors": ["Teacher email is repeated in this file."]})
                    continue
                seen_emails.add(normalized_email)
            valid_rows.append((row_index, teacher))
    except csv.Error as error:
        raise HTTPException(status_code=422, detail=f"Could not parse the CSV file: {error}") from error

    if not valid_rows and not row_errors:
        raise HTTPException(status_code=422, detail="The CSV does not contain any teacher rows.")

    existing_emails = {
        str(email).lower()
        for email in db.execute(text("""
            SELECT email::text FROM teachers WHERE school_id = :school_id
        """), {"school_id": school_id}).scalars().all()
    }
    for row_index, teacher in valid_rows:
        if teacher.email and str(teacher.email).lower() in existing_emails:
            row_errors.append({"row": row_index, "errors": ["A teacher with this email already exists in this school."]})

    if row_errors:
        raise HTTPException(
            status_code=422,
            detail={"message": "Correct the listed rows and upload the CSV again. No teachers were imported.", "rows": row_errors},
        )

    try:
        imported_rows = [
            _create_teacher_record(teacher, db, current_user, commit=False, school_id=school_id)
            for _row_index, teacher in valid_rows
        ]
        db.commit()
    except Exception:
        db.rollback()
        raise

    return {"imported": len(imported_rows), "teachers": [dict(row) for row in imported_rows]}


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
                teacher_category = COALESCE(:teacher_category, teacher_category),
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
            "teacher_category": payload.teacher_category,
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
