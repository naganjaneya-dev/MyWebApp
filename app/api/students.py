import csv
import io
import re
from datetime import date, datetime
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
from pydantic import ValidationError
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.dependencies import get_current_user
from app.core.permissions import (
    require_directory_permission,
)
from app.services.profile_accounts import get_or_create_profile_user
from app.schemas.student import StudentCreate, StudentDirectoryItem, StudentUpdate


router = APIRouter(prefix="/students", tags=["Students"])


def _split_name(full_name: str) -> tuple[str, str | None, str | None]:
    parts = full_name.split()
    if len(parts) == 1:
        return parts[0], None, None
    if len(parts) == 2:
        return parts[0], None, parts[1]
    return parts[0], " ".join(parts[1:-1]), parts[-1]


def _school_id_for_user(db: Session, current_user: dict):
    """Resolve the caller's school without exposing records across schools.

    Older local installations may not have `school_users` seed data. When
    there is exactly one active school, it is safe to use it as the local
    school context. Multi-school installations must have a school_users row.
    """
    school_id = db.execute(text("""
        SELECT su.school_id
        FROM school_users su
        JOIN users u ON u.id = su.user_id
        JOIN schools s ON s.id = su.school_id
        WHERE lower(u.email::text) = lower(:email)
          AND su.is_active = TRUE
          AND s.is_active = TRUE
        ORDER BY su.created_at
        LIMIT 1
    """), {"email": current_user.get("sub", "")}).scalar_one_or_none()

    if school_id is not None:
        return school_id

    # Profile-created accounts (especially parent accounts provisioned while
    # linking a student) may not have a school_users membership row in older
    # installations. Resolve the school from the authenticated account's
    # profile link, but only when that link identifies exactly one active
    # school. Never guess when an account is associated with multiple schools.
    profile_schools = db.execute(text("""
        SELECT DISTINCT linked.school_id
        FROM (
            SELECT school_id FROM students
            WHERE user_id = (SELECT id FROM users WHERE lower(email::text) = lower(:email) LIMIT 1)
               OR lower(email::text) = lower(:email)
            UNION
            SELECT school_id FROM teachers
            WHERE user_id = (SELECT id FROM users WHERE lower(email::text) = lower(:email) LIMIT 1)
               OR lower(email::text) = lower(:email)
            UNION
            SELECT school_id FROM parents
            WHERE user_id = (SELECT id FROM users WHERE lower(email::text) = lower(:email) LIMIT 1)
               OR lower(email::text) = lower(:email)
        ) linked
        JOIN schools s ON s.id = linked.school_id AND s.is_active = TRUE
        ORDER BY linked.school_id
        LIMIT 2
    """), {"email": current_user.get("sub", "")}).scalars().all()

    if len(profile_schools) == 1:
        return profile_schools[0]
    if len(profile_schools) > 1:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Your account is linked to more than one school. Ask an administrator to assign your school access.",
        )

    active_schools = db.execute(text("""
        SELECT id
        FROM schools
        WHERE is_active = TRUE
        ORDER BY created_at
        LIMIT 2
    """)).scalars().all()

    if len(active_schools) == 1:
        return active_schools[0]
    if not active_schools:
        # The local application starts with its operational tables but may not
        # have school seed data. Create the single local school context once so
        # the first staff-created student can be stored normally.
        return db.execute(text("""
            INSERT INTO schools (name, code, is_active)
            VALUES ('EduCore Academy', 'EDUCORE-LOCAL', TRUE)
            ON CONFLICT (code)
            DO UPDATE SET is_active = TRUE
            RETURNING id
        """)).scalar_one()
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Your account is not assigned to a school.",
    )


def _current_academic_year(db: Session, school_id, today: date):
    academic_year_id = db.execute(text("""
        SELECT id FROM academic_years
        WHERE school_id = :school_id AND is_current = TRUE
        LIMIT 1
    """), {"school_id": school_id}).scalar_one_or_none()
    if academic_year_id is not None:
        return academic_year_id

    start_year = today.year if today.month >= 4 else today.year - 1
    start_date = date(start_year, 4, 1)
    end_date = date(start_year + 1, 3, 31)
    name = f"{start_year}-{start_year + 1}"

    db.execute(text("""
        UPDATE academic_years
        SET is_current = FALSE
        WHERE school_id = :school_id AND is_current = TRUE
    """), {"school_id": school_id})
    return db.execute(text("""
        INSERT INTO academic_years (school_id, name, start_date, end_date, is_current)
        VALUES (:school_id, :name, :start_date, :end_date, TRUE)
        ON CONFLICT (school_id, name)
        DO UPDATE SET is_current = TRUE
        RETURNING id
    """), {
        "school_id": school_id,
        "name": name,
        "start_date": start_date,
        "end_date": end_date,
    }).scalar_one()


def _section_for_grade(db: Session, school_id, academic_year_id, grade: str):
    class_name, section_name = grade.rsplit("-", maxsplit=1)
    class_id = db.execute(text("""
        SELECT id FROM classes
        WHERE school_id = :school_id AND name = :class_name
        LIMIT 1
    """), {"school_id": school_id, "class_name": class_name}).scalar_one_or_none()

    if class_id is None:
        grade_number = 0 if class_name == "LKG" else int(class_name.removeprefix("Grade "))
        class_id = db.execute(text("""
            INSERT INTO classes (school_id, name, display_order)
            VALUES (:school_id, :class_name, :display_order)
            RETURNING id
        """), {
            "school_id": school_id,
            "class_name": class_name,
            "display_order": grade_number,
        }).scalar_one()

    section_id = db.execute(text("""
        SELECT id FROM sections
        WHERE school_id = :school_id
          AND academic_year_id = :academic_year_id
          AND class_id = :class_id
          AND name = :section_name
        LIMIT 1
    """), {
        "school_id": school_id,
        "academic_year_id": academic_year_id,
        "class_id": class_id,
        "section_name": section_name,
    }).scalar_one_or_none()

    if section_id is None:
        section_id = db.execute(text("""
            INSERT INTO sections (school_id, academic_year_id, class_id, name)
            VALUES (:school_id, :academic_year_id, :class_id, :section_name)
            RETURNING id
        """), {
            "school_id": school_id,
            "academic_year_id": academic_year_id,
            "class_id": class_id,
            "section_name": section_name,
        }).scalar_one()
    return section_id


def _resequence_section_roll_numbers(db: Session, school_id, academic_year_id, section_id):
    db.execute(text("""
        SELECT id FROM sections
        WHERE id = :section_id AND school_id = :school_id
        FOR UPDATE
    """), {"section_id": section_id, "school_id": school_id}).scalar_one_or_none()
    db.execute(text("""
        UPDATE student_enrollments
        SET roll_number = NULL
        WHERE school_id = :school_id
          AND academic_year_id = :academic_year_id
          AND section_id = :section_id
    """), {
        "school_id": school_id,
        "academic_year_id": academic_year_id,
        "section_id": section_id,
    })
    db.execute(text("""
        WITH ordered_students AS (
            SELECT se.id,
                   row_number() OVER (
                       ORDER BY lower(concat_ws(' ', s.first_name, s.middle_name, s.last_name)), s.id
                   )::text AS assigned_roll_number
            FROM student_enrollments se
            JOIN students s ON s.id = se.student_id AND s.school_id = se.school_id
            WHERE se.school_id = :school_id
              AND se.academic_year_id = :academic_year_id
              AND se.section_id = :section_id
              AND se.status = 'ACTIVE'
              AND s.status = 'ACTIVE'
        )
        UPDATE student_enrollments se
        SET roll_number = ordered_students.assigned_roll_number
        FROM ordered_students
        WHERE se.id = ordered_students.id
    """), {
        "school_id": school_id,
        "academic_year_id": academic_year_id,
        "section_id": section_id,
    })


def _resequence_current_sections_if_needed(db: Session, school_id) -> bool:
    sections_to_resequence = db.execute(text("""
        SELECT DISTINCT academic_year_id, section_id
        FROM (
            SELECT se.academic_year_id,
                   se.section_id,
                   se.roll_number,
                   row_number() OVER (
                       PARTITION BY se.academic_year_id, se.section_id
                       ORDER BY lower(concat_ws(' ', s.first_name, s.middle_name, s.last_name)), s.id
                   )::text AS expected_roll_number
            FROM student_enrollments se
            JOIN students s ON s.id = se.student_id AND s.school_id = se.school_id
            WHERE se.school_id = :school_id
              AND se.status = 'ACTIVE'
              AND s.status = 'ACTIVE'
        ) ranked_students
        WHERE ranked_students.roll_number IS DISTINCT FROM ranked_students.expected_roll_number
    """), {
        "school_id": school_id,
    }).all()

    for academic_year_id, section_id in sections_to_resequence:
        _resequence_section_roll_numbers(db, school_id, academic_year_id, section_id)
    return bool(sections_to_resequence)


def _student_select(where_clause: str) -> str:
    return f"""
        SELECT
            s.id,
            s.admission_number,
            concat_ws(' ', s.first_name, s.middle_name, s.last_name) AS name,
            COALESCE(c.name || '-' || sec.name, 'Not assigned') AS grade,
            s.email::text AS email,
            s.phone,
            COALESCE(parent.parent_name, 'Not assigned') AS parent_name,
            parent.parent_email,
            parent.parent_phone,
            s.board_of_study,
            s.state_board,
            s.date_of_birth,
            s.gender,
            s.religion,
            s.caste,
            s.sub_caste,
            s.address,
            s.nationality,
            s.country,
            s.state,
            s.postal_code AS pin_code,
            s.mother_tongue,
            s.medium_of_study,
            s.blood_group,
            s.student_identifier AS student_id,
            enrollment.roll_number,
            s.pen_id,
            s.appar_id,
            s.student_aadhaar,
            s.father_aadhaar,
            s.mother_aadhaar,
            s.father_contact,
            s.mother_contact,
            s.previous_school_name,
            s.transfer_certificate_received AS transfer_certificate,
            s.status,
            s.admission_date
        FROM students s
        LEFT JOIN LATERAL (
            SELECT se.section_id, se.roll_number
            FROM student_enrollments se
            WHERE se.student_id = s.id AND se.school_id = s.school_id
            ORDER BY (
                se.academic_year_id = (
                    SELECT ay.id FROM academic_years ay
                    WHERE ay.school_id = s.school_id AND ay.is_current = TRUE
                    LIMIT 1
                )
            ) DESC, (se.status = 'ACTIVE') DESC, se.enrollment_date DESC, se.created_at DESC
            LIMIT 1
        ) enrollment ON TRUE
        LEFT JOIN sections sec ON sec.id = enrollment.section_id AND sec.school_id = s.school_id
        LEFT JOIN classes c ON c.id = sec.class_id AND c.school_id = s.school_id
        LEFT JOIN LATERAL (
            SELECT concat_ws(' ', p.first_name, p.last_name) AS parent_name,
                   p.email::text AS parent_email,
                   p.phone AS parent_phone
            FROM student_parents sp
            JOIN parents p ON p.id = sp.parent_id AND p.school_id = sp.school_id
            WHERE sp.student_id = s.id AND sp.school_id = s.school_id
            ORDER BY sp.is_primary DESC, p.created_at
            LIMIT 1
        ) parent ON TRUE
        {where_clause}
    """


@router.get("", response_model=list[StudentDirectoryItem])
def list_students(
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    school_id = _school_id_for_user(db, current_user)
    require_directory_permission(db, current_user, school_id, "students", "view")
    roll_numbers_changed = _resequence_current_sections_if_needed(db, school_id)
    student_ids_changed = _backfill_missing_student_identifiers(db, school_id)
    if roll_numbers_changed or student_ids_changed:
        db.commit()
    rows = db.execute(text(_student_select("""
        WHERE s.school_id = :school_id
        ORDER BY s.created_at DESC, s.first_name, s.last_name
    """)), {"school_id": school_id}).mappings().all()
    return rows


def _has_student_identifier(value: str | None) -> bool:
    normalized = str(value or "").strip().casefold()
    return normalized not in {"", "not assigned", "n/a", "na"}


def _lock_student_identifier_generation(db: Session, school_id) -> None:
    bind = getattr(db, "bind", None)
    if bind is not None and bind.dialect.name == "postgresql":
        db.execute(text("""
            SELECT pg_advisory_xact_lock(hashtext(:lock_key)::bigint)
        """), {"lock_key": f"student-identifiers:{school_id}"})


def _existing_student_identifiers(db: Session, school_id) -> set[str]:
    identifiers = db.execute(text("""
        SELECT student_identifier
        FROM students
        WHERE school_id = :school_id AND student_identifier IS NOT NULL
    """), {"school_id": school_id}).scalars().all()
    return {
        str(identifier).strip().casefold()
        for identifier in identifiers
        if str(identifier or "").strip()
    }


def _next_student_identifier(grade: str, board: str | None, used_identifiers: set[str]) -> str:
    grade_for_code = re.sub(r"^Grade\s+", "G", str(grade or "").strip(), flags=re.IGNORECASE)
    grade_code = re.sub(r"[^A-Z0-9]", "", grade_for_code.upper())
    board_code = re.sub(r"[^A-Z0-9]", "", str(board or "").upper())
    prefix = grade_code + board_code
    if not prefix:
        prefix = "STU"

    identifier_pattern = re.compile(rf"^{re.escape(prefix)}(\d+)$", re.IGNORECASE)
    largest_sequence = max(
        (
            int(match.group(1))
            for identifier in used_identifiers
            if (match := identifier_pattern.fullmatch(identifier))
        ),
        default=0,
    )
    sequence = largest_sequence + 1
    candidate = f"{prefix}{sequence:04d}"
    while candidate.casefold() in used_identifiers:
        sequence += 1
        candidate = f"{prefix}{sequence:04d}"
    return candidate


def _assign_missing_import_student_identifiers(db: Session, school_id, valid_rows):
    if not any(not _has_student_identifier(student.student_id) for _row_index, student in valid_rows):
        return valid_rows

    _lock_student_identifier_generation(db, school_id)
    used_identifiers = _existing_student_identifiers(db, school_id)
    used_identifiers.update(
        str(student.student_id).strip().casefold()
        for _row_index, student in valid_rows
        if _has_student_identifier(student.student_id)
    )

    assigned_rows = []
    for row_index, student in valid_rows:
        if _has_student_identifier(student.student_id):
            assigned_rows.append((row_index, student))
            continue
        identifier = _next_student_identifier(student.grade, student.board_of_study, used_identifiers)
        used_identifiers.add(identifier.casefold())
        assigned_rows.append((row_index, student.model_copy(update={"student_id": identifier})))
    return assigned_rows


def _backfill_missing_student_identifiers(db: Session, school_id) -> bool:
    _lock_student_identifier_generation(db, school_id)
    missing_students = db.execute(text("""
        SELECT s.id,
               COALESCE(c.name || '-' || sec.name, '') AS grade,
               s.board_of_study
        FROM students s
        LEFT JOIN LATERAL (
            SELECT se.section_id
            FROM student_enrollments se
            WHERE se.student_id = s.id AND se.school_id = s.school_id
            ORDER BY (
                se.academic_year_id = (
                    SELECT ay.id FROM academic_years ay
                    WHERE ay.school_id = s.school_id AND ay.is_current = TRUE
                    LIMIT 1
                )
            ) DESC, (se.status = 'ACTIVE') DESC, se.enrollment_date DESC, se.created_at DESC
            LIMIT 1
        ) enrollment ON TRUE
        LEFT JOIN sections sec ON sec.id = enrollment.section_id AND sec.school_id = s.school_id
        LEFT JOIN classes c ON c.id = sec.class_id AND c.school_id = s.school_id
        WHERE s.school_id = :school_id
          AND (
              s.student_identifier IS NULL
              OR trim(s.student_identifier) = ''
              OR lower(trim(s.student_identifier)) IN ('not assigned', 'n/a', 'na')
          )
        ORDER BY lower(concat_ws(' ', s.first_name, s.middle_name, s.last_name)), s.id
    """), {"school_id": school_id}).mappings().all()
    if not missing_students:
        return False

    used_identifiers = _existing_student_identifiers(db, school_id)
    changed = False
    for student in missing_students:
        grade = str(student["grade"] or "").strip()
        if not grade:
            continue
        identifier = _next_student_identifier(grade, student["board_of_study"], used_identifiers)
        result = db.execute(text("""
            UPDATE students
            SET student_identifier = :identifier
            WHERE id = :student_id AND school_id = :school_id
              AND (
                  student_identifier IS NULL
                  OR trim(student_identifier) = ''
                  OR lower(trim(student_identifier)) IN ('not assigned', 'n/a', 'na')
              )
        """), {
            "identifier": identifier,
            "student_id": student["id"],
            "school_id": school_id,
        })
        if result.rowcount:
            used_identifiers.add(identifier.casefold())
            changed = True
    return changed


def _create_student_record(
    payload: StudentCreate,
    db: Session,
    current_user: dict,
    *,
    commit: bool,
    school_id=None,
):
    if school_id is None:
        school_id = _school_id_for_user(db, current_user)
        require_directory_permission(db, current_user, school_id, "students", "add")
    if commit or not _has_student_identifier(payload.student_id):
        _lock_student_identifier_generation(db, school_id)
    if not _has_student_identifier(payload.student_id):
        used_identifiers = _existing_student_identifiers(db, school_id)
        identifier = _next_student_identifier(payload.grade, payload.board_of_study, used_identifiers)
        payload = payload.model_copy(update={"student_id": identifier})
    today = date.today()
    first_name, middle_name, last_name = payload.name, None, payload.surname
    student_name = f"{payload.name} {payload.surname}".strip()
    parent_first_name, _parent_middle_name, parent_last_name = _split_name(payload.parent_name)

    try:
        academic_year_id = _current_academic_year(db, school_id, today)
        section_id = _section_for_grade(db, school_id, academic_year_id, payload.grade)
        admission_number = f"ADM-{today:%Y}-{uuid4().hex[:8].upper()}"
        user_id = get_or_create_profile_user(
            db,
            name=student_name,
            email=str(payload.email),
            phone=payload.phone,
            role="Student",
        )
        student_id = db.execute(text("""
            INSERT INTO students (
                school_id, admission_number, first_name, middle_name, last_name,
                admission_date, email, phone, status, user_id, board_of_study, state_board,
                date_of_birth, gender, religion, caste, sub_caste, address,
                nationality, country, state, postal_code, mother_tongue, medium_of_study, blood_group, student_identifier,
                pen_id, appar_id, student_aadhaar, father_aadhaar, mother_aadhaar, father_contact,
                mother_contact, previous_school_name, transfer_certificate_received
            ) VALUES (
                :school_id, :admission_number, :first_name, :middle_name, :last_name,
                :admission_date, :email, :phone, 'ACTIVE', :user_id, :board_of_study, :state_board,
                :date_of_birth, :gender, :religion, :caste, :sub_caste, :address,
                :nationality, :country, :state, :postal_code, :mother_tongue, :medium_of_study, :blood_group, :student_identifier,
                :pen_id, :appar_id, :student_aadhaar, :father_aadhaar, :mother_aadhaar, :father_contact,
                :mother_contact, :previous_school_name, :transfer_certificate
            )
            RETURNING id
        """), {
            "school_id": school_id,
            "admission_number": admission_number,
            "first_name": first_name,
            "middle_name": middle_name,
            "last_name": last_name,
            "admission_date": today,
            "email": str(payload.email).lower(),
            "phone": payload.phone,
            "user_id": user_id,
            "board_of_study": payload.board_of_study,
            "state_board": payload.state_board,
            "date_of_birth": payload.date_of_birth,
            "gender": payload.gender,
            "religion": payload.religion,
            "caste": payload.caste,
            "sub_caste": payload.sub_caste,
            "address": payload.address,
            "nationality": payload.nationality,
            "country": payload.country,
            "state": payload.state,
            "postal_code": payload.pin_code,
            "mother_tongue": payload.mother_tongue,
            "medium_of_study": payload.medium_of_study,
            "blood_group": payload.blood_group,
            "student_identifier": payload.student_id,
            "pen_id": payload.pen_id,
            "appar_id": payload.appar_id,
            "student_aadhaar": payload.student_aadhaar,
            "father_aadhaar": payload.father_aadhaar,
            "mother_aadhaar": payload.mother_aadhaar,
            "father_contact": payload.father_contact,
            "mother_contact": payload.mother_contact,
            "previous_school_name": payload.previous_school_name,
            "transfer_certificate": payload.transfer_certificate,
        }).scalar_one()
        parent_email = str(payload.parent_email).lower()
        parent_phone = payload.father_contact or payload.mother_contact
        parent_id = None
        parent_user_id = None
        if parent_email:
            existing_parent = db.execute(text("""
                SELECT id, user_id FROM parents
                WHERE school_id = :school_id AND lower(email::text) = lower(:email)
                ORDER BY created_at
                LIMIT 1
            """), {"school_id": school_id, "email": parent_email}).mappings().one_or_none()
            if existing_parent:
                parent_id = existing_parent["id"]
                parent_user_id = existing_parent["user_id"]
        if parent_id is None:
            parent_id = db.execute(text("""
                INSERT INTO parents (school_id, first_name, last_name, email, phone)
                VALUES (:school_id, :first_name, :last_name, :email, :phone)
                RETURNING id
            """), {
                "school_id": school_id,
                "first_name": parent_first_name,
                "last_name": parent_last_name,
                "email": parent_email,
                "phone": parent_phone,
            }).scalar_one()
        elif parent_phone:
            db.execute(text("""
                UPDATE parents SET phone = :phone, updated_at = CURRENT_TIMESTAMP
                WHERE id = :parent_id AND school_id = :school_id
            """), {
                "phone": parent_phone,
                "parent_id": parent_id,
                "school_id": school_id,
            })
        if parent_phone:
            parent_user_id = get_or_create_profile_user(
                db,
                name=payload.parent_name,
                email=parent_email,
                phone=parent_phone,
                role="Parent",
            )
            current_link = db.execute(text("""
                SELECT user_id FROM parents WHERE id = :parent_id AND school_id = :school_id
            """), {"parent_id": parent_id, "school_id": school_id}).scalar_one_or_none()
            if current_link not in (None, parent_user_id):
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="The parent profile is already connected to another login account.",
                )
            db.execute(text("""
                UPDATE parents SET user_id = :user_id, phone = :phone,
                    updated_at = CURRENT_TIMESTAMP
                WHERE id = :parent_id AND school_id = :school_id
            """), {
                "user_id": parent_user_id,
                "phone": parent_phone,
                "parent_id": parent_id,
                "school_id": school_id,
            })
        db.execute(text("""
            INSERT INTO student_parents (
                school_id, student_id, parent_id, relationship, is_primary, can_pick_up, receives_notifications
            ) VALUES (
                :school_id, :student_id, :parent_id, 'Guardian', TRUE, TRUE, TRUE
            )
        """), {"school_id": school_id, "student_id": student_id, "parent_id": parent_id})
        db.execute(text("""
            INSERT INTO student_enrollments (
                school_id, student_id, academic_year_id, section_id, enrollment_date, status
            ) VALUES (
                :school_id, :student_id, :academic_year_id, :section_id, :enrollment_date, 'ACTIVE'
            )
        """), {
            "school_id": school_id,
            "student_id": student_id,
            "academic_year_id": academic_year_id,
            "section_id": section_id,
            "enrollment_date": today,
        })
        _resequence_section_roll_numbers(db, school_id, academic_year_id, section_id)
        row = db.execute(text(_student_select("""
            WHERE s.id = :student_id AND s.school_id = :school_id
        """)), {"student_id": student_id, "school_id": school_id}).mappings().one()
        if commit:
            db.commit()
        return row
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="The student could not be saved because a matching record already exists.",
        )
    except Exception:
        db.rollback()
        raise


@router.post("", response_model=StudentDirectoryItem, status_code=status.HTTP_201_CREATED)
def create_student(
    payload: StudentCreate,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    return _create_student_record(payload, db, current_user, commit=True)


@router.post("/import")
async def import_students(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    school_id = _school_id_for_user(db, current_user)
    require_directory_permission(db, current_user, school_id, "students", "add")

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
    while headers and not headers[-1]:
        headers.pop()
    if len(headers) != len(set(headers)):
        raise HTTPException(status_code=422, detail="The CSV contains duplicate column names.")
    reader.fieldnames = headers

    fields = set(StudentCreate.model_fields)
    required_fields = {
        "name", "surname", "grade", "email", "phone", "parent_name", "parent_email",
    }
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
    country_name_aliases = {"india": "IN"}
    grade_pattern = re.compile(r"(?:Grade\s+(\d{1,2})|(LKG|UKG))\s*-\s*([A-Za-z0-9]{1,10})|(?:\b(\d{1,2})\s*-\s*([A-Za-z0-9]{1,10}))", re.IGNORECASE)
    try:
        for row_index, raw_row in enumerate(reader, start=2):
            if row_index > 1001:
                raise HTTPException(status_code=413, detail="A CSV import can contain at most 1,000 student rows.")
            extra_values = raw_row.pop(None, None)
            nonempty_extra_values = [str(value).strip() for value in (extra_values or []) if str(value or "").strip()]
            if nonempty_extra_values:
                raw_grade = str(raw_row.get("grade") or "").strip()
                grade_match = grade_pattern.fullmatch(raw_grade)
                grade_section = (grade_match.group(3) or grade_match.group(5)) if grade_match else None
                # Some spreadsheet exports append an unnamed section column even though
                # the grade already contains that section (for example, 1-A, A).
                if not (
                    len(nonempty_extra_values) == 1
                    and grade_section
                    and nonempty_extra_values[0].casefold() == grade_section.casefold()
                ):
                    row_errors.append({"row": row_index, "errors": ["The row has more values than there are columns."]})
                    continue
            if not any(str(value or "").strip() for value in raw_row.values()):
                continue

            values = {
                key: (str(value).strip() or None) if value is not None else None
                for key, value in raw_row.items()
            }
            grade = str(values.get("grade") or "").strip()
            grade_match = grade_pattern.fullmatch(grade)
            if grade_match:
                if grade_match.group(1):
                    values["grade"] = f"Grade {int(grade_match.group(1))}-{grade_match.group(3)}"
                elif grade_match.group(2):
                    values["grade"] = f"{grade_match.group(2).upper()}-{grade_match.group(3)}"
                else:
                    values["grade"] = f"Grade {int(grade_match.group(4))}-{grade_match.group(5)}"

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

            country = values.get("country")
            if country:
                country_code = country_name_aliases.get(country.casefold(), country.upper())
                if len(country_code) != 2 or not country_code.isalpha():
                    row_errors.append({"row": row_index, "errors": ["country must be a two-letter country code, such as IN, or the country name India."]})
                    continue
                values["country"] = country_code

            transfer_certificate = str(values.get("transfer_certificate") or "").strip().lower()
            if transfer_certificate:
                if transfer_certificate in {"yes", "true", "1"}:
                    values["transfer_certificate"] = True
                elif transfer_certificate in {"no", "false", "0"}:
                    values["transfer_certificate"] = False
                else:
                    row_errors.append({"row": row_index, "errors": ["transfer_certificate must be Yes or No."]})
                    continue

            try:
                student = StudentCreate.model_validate(values)
            except ValidationError as error:
                errors = [
                    f"{'.'.join(str(part) for part in issue['loc'])}: {issue['msg'].removeprefix('Value error, ')}"
                    for issue in error.errors()
                ]
                row_errors.append({"row": row_index, "errors": errors})
                continue

            normalized_email = str(student.email).lower()
            if normalized_email in seen_emails:
                row_errors.append({"row": row_index, "errors": ["Student email is repeated in this file."]})
                continue
            seen_emails.add(normalized_email)
            valid_rows.append((row_index, student))
    except csv.Error as error:
        raise HTTPException(status_code=422, detail=f"Could not parse the CSV file: {error}") from error

    if not valid_rows and not row_errors:
        raise HTTPException(status_code=422, detail="The CSV does not contain any student rows.")

    existing_emails = {
        str(email).lower()
        for email in db.execute(text("""
            SELECT email::text FROM students WHERE school_id = :school_id
        """), {"school_id": school_id}).scalars().all()
    }
    for row_index, student in valid_rows:
        if str(student.email).lower() in existing_emails:
            row_errors.append({"row": row_index, "errors": ["A student with this email already exists in this school."]})

    if row_errors:
        raise HTTPException(
            status_code=422,
            detail={"message": "Correct the listed rows and upload the CSV again. No students were imported.", "rows": row_errors},
        )

    valid_rows = _assign_missing_import_student_identifiers(db, school_id, valid_rows)

    try:
        imported_rows = [
            _create_student_record(student, db, current_user, commit=False, school_id=school_id)
            for _row_index, student in valid_rows
        ]
        db.commit()
    except Exception:
        db.rollback()
        raise

    return {"imported": len(imported_rows), "students": [dict(row) for row in imported_rows]}


@router.put("/{student_id}", response_model=StudentDirectoryItem)
def update_student(
    student_id: UUID,
    payload: StudentUpdate,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    school_id = _school_id_for_user(db, current_user)
    require_directory_permission(db, current_user, school_id, "students", "edit")
    existing = db.execute(text("""
        SELECT id, user_id FROM students
        WHERE id = :student_id AND school_id = :school_id
    """), {"student_id": student_id, "school_id": school_id}).mappings().one_or_none()
    if existing is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Student not found.")

    first_name, middle_name, last_name = _split_name(payload.full_name)
    today = date.today()
    enrollment_status = {
        "ACTIVE": "ACTIVE",
        "INACTIVE": "WITHDRAWN",
        "TRANSFERRED": "WITHDRAWN",
        "GRADUATED": "COMPLETED",
        "WITHDRAWN": "WITHDRAWN",
    }[payload.status]

    try:
        db.execute(text("""
            UPDATE students
            SET first_name = :first_name,
                middle_name = :middle_name,
                last_name = :last_name,
                email = :email,
                phone = :phone,
                board_of_study = :board_of_study,
                state_board = :state_board,
                date_of_birth = :date_of_birth,
                gender = :gender,
                religion = :religion,
                caste = :caste,
                sub_caste = :sub_caste,
                address = :address,
                nationality = :nationality,
                country = :country,
                state = :state,
                postal_code = :postal_code,
                mother_tongue = :mother_tongue,
                medium_of_study = :medium_of_study,
                blood_group = :blood_group,
                student_identifier = :student_identifier,
                pen_id = :pen_id,
                appar_id = :appar_id,
                student_aadhaar = :student_aadhaar,
                father_aadhaar = :father_aadhaar,
                mother_aadhaar = :mother_aadhaar,
                father_contact = :father_contact,
                mother_contact = :mother_contact,
                previous_school_name = :previous_school_name,
                transfer_certificate_received = :transfer_certificate,
                status = :status,
                updated_at = CURRENT_TIMESTAMP
            WHERE id = :student_id AND school_id = :school_id
        """), {
            "student_id": student_id,
            "school_id": school_id,
            "first_name": first_name,
            "middle_name": middle_name,
            "last_name": last_name,
            "email": str(payload.email).lower() if payload.email else None,
            "phone": payload.phone or None,
            "board_of_study": payload.board_of_study,
            "state_board": payload.state_board,
            "date_of_birth": payload.date_of_birth,
            "gender": payload.gender,
            "religion": payload.religion,
            "caste": payload.caste,
            "sub_caste": payload.sub_caste,
            "address": payload.address,
            "nationality": payload.nationality,
            "country": payload.country,
            "state": payload.state,
            "postal_code": payload.pin_code,
            "mother_tongue": payload.mother_tongue,
            "medium_of_study": payload.medium_of_study,
            "blood_group": payload.blood_group,
            "student_identifier": payload.student_id,
            "pen_id": payload.pen_id,
            "appar_id": payload.appar_id,
            "student_aadhaar": payload.student_aadhaar,
            "father_aadhaar": payload.father_aadhaar,
            "mother_aadhaar": payload.mother_aadhaar,
            "father_contact": payload.father_contact,
            "mother_contact": payload.mother_contact,
            "previous_school_name": payload.previous_school_name,
            "transfer_certificate": payload.transfer_certificate,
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

        academic_year_id = _current_academic_year(db, school_id, today)
        section_id = _section_for_grade(db, school_id, academic_year_id, payload.grade)
        existing_enrollment = db.execute(text("""
            SELECT id, section_id FROM student_enrollments
            WHERE school_id = :school_id
              AND student_id = :student_id
              AND academic_year_id = :academic_year_id
            LIMIT 1
        """), {
            "school_id": school_id,
            "student_id": student_id,
            "academic_year_id": academic_year_id,
        }).mappings().one_or_none()
        enrollment_id = existing_enrollment["id"] if existing_enrollment else None
        if enrollment_id is None:
            db.execute(text("""
                INSERT INTO student_enrollments (
                    school_id, student_id, academic_year_id, section_id, enrollment_date, status
                ) VALUES (
                    :school_id, :student_id, :academic_year_id, :section_id, :enrollment_date, :status
                )
            """), {
                "school_id": school_id,
                "student_id": student_id,
                "academic_year_id": academic_year_id,
                "section_id": section_id,
                "enrollment_date": today,
                "status": enrollment_status,
            })
        else:
            db.execute(text("""
                UPDATE student_enrollments
                SET section_id = :section_id, status = :status
                WHERE id = :enrollment_id AND school_id = :school_id
            """), {
                "section_id": section_id,
                "status": enrollment_status,
                "enrollment_id": enrollment_id,
                "school_id": school_id,
            })
        if existing_enrollment and existing_enrollment["section_id"] != section_id:
            _resequence_section_roll_numbers(
                db, school_id, academic_year_id, existing_enrollment["section_id"]
            )
        _resequence_section_roll_numbers(db, school_id, academic_year_id, section_id)

        parent_contact = payload.father_contact or payload.mother_contact or payload.parent_phone
        if payload.parent_name:
            parent_first_name, _parent_middle_name, parent_last_name = _split_name(payload.parent_name)
            parent_email = str(payload.parent_email).lower() if payload.parent_email else None
            current_parent_id = db.execute(text("""
                SELECT p.id
                FROM student_parents sp
                JOIN parents p ON p.id = sp.parent_id AND p.school_id = sp.school_id
                WHERE sp.student_id = :student_id AND sp.school_id = :school_id
                  AND sp.is_primary = TRUE
                ORDER BY p.created_at
                LIMIT 1
            """), {"student_id": student_id, "school_id": school_id}).scalar_one_or_none()

            parent_id = None
            if parent_email:
                parent_id = db.execute(text("""
                    SELECT id FROM parents
                    WHERE school_id = :school_id AND lower(email::text) = lower(:email)
                    ORDER BY created_at
                    LIMIT 1
                """), {"school_id": school_id, "email": parent_email}).scalar_one_or_none()

            if parent_id is None and current_parent_id is not None:
                parent_id = current_parent_id
                db.execute(text("""
                    UPDATE parents
                    SET first_name = :first_name, last_name = :last_name,
                        email = :email, phone = COALESCE(:phone, phone),
                        updated_at = CURRENT_TIMESTAMP
                    WHERE id = :parent_id AND school_id = :school_id
                """), {
                    "first_name": parent_first_name,
                    "last_name": parent_last_name,
                    "email": parent_email,
                    "phone": parent_contact,
                    "parent_id": parent_id,
                    "school_id": school_id,
                })
            elif parent_id is None:
                parent_id = db.execute(text("""
                    INSERT INTO parents (school_id, first_name, last_name, email, phone)
                    VALUES (:school_id, :first_name, :last_name, :email, :phone)
                    RETURNING id
                """), {
                    "school_id": school_id,
                    "first_name": parent_first_name,
                    "last_name": parent_last_name,
                    "email": parent_email,
                    "phone": parent_contact,
                }).scalar_one()
            else:
                db.execute(text("""
                    UPDATE parents
                    SET first_name = :first_name, last_name = :last_name,
                        phone = COALESCE(:phone, phone),
                        updated_at = CURRENT_TIMESTAMP
                    WHERE id = :parent_id AND school_id = :school_id
                """), {
                    "first_name": parent_first_name,
                    "last_name": parent_last_name,
                    "phone": parent_contact,
                    "parent_id": parent_id,
                    "school_id": school_id,
                })

            if parent_email and parent_contact:
                parent_user_id = get_or_create_profile_user(
                    db,
                    name=payload.parent_name,
                    email=parent_email,
                    phone=parent_contact,
                    role="Parent",
                )
                current_parent_user_id = db.execute(text("""
                    SELECT user_id FROM parents
                    WHERE id = :parent_id AND school_id = :school_id
                """), {"parent_id": parent_id, "school_id": school_id}).scalar_one_or_none()
                if current_parent_user_id not in (None, parent_user_id):
                    raise HTTPException(
                        status_code=status.HTTP_409_CONFLICT,
                        detail="The parent profile is already connected to another login account.",
                    )
                db.execute(text("""
                    UPDATE parents SET user_id = :user_id, phone = :phone,
                        updated_at = CURRENT_TIMESTAMP
                    WHERE id = :parent_id AND school_id = :school_id
                """), {
                    "user_id": parent_user_id,
                    "phone": parent_contact,
                    "parent_id": parent_id,
                    "school_id": school_id,
                })
                db.execute(text("""
                    UPDATE users
                    SET first_name = :first_name, last_name = :last_name,
                        phone = :phone, email = :email, updated_at = CURRENT_TIMESTAMP
                    WHERE id = :user_id AND must_change_password = TRUE
                """), {
                    "first_name": parent_first_name,
                    "last_name": parent_last_name,
                    "phone": parent_contact,
                    "email": parent_email,
                    "user_id": parent_user_id,
                })

            db.execute(text("""
                UPDATE student_parents SET is_primary = FALSE
                WHERE student_id = :student_id AND school_id = :school_id AND is_primary = TRUE
            """), {"student_id": student_id, "school_id": school_id})
            db.execute(text("""
                INSERT INTO student_parents (
                    school_id, student_id, parent_id, relationship,
                    is_primary, can_pick_up, receives_notifications
                ) VALUES (
                    :school_id, :student_id, :parent_id, 'Guardian', TRUE, TRUE, TRUE
                )
                ON CONFLICT (student_id, parent_id)
                DO UPDATE SET is_primary = TRUE, relationship = EXCLUDED.relationship
            """), {
                "school_id": school_id,
                "student_id": student_id,
                "parent_id": parent_id,
            })
        elif "parent_name" in payload.model_fields_set:
            db.execute(text("""
                DELETE FROM student_parents
                WHERE student_id = :student_id AND school_id = :school_id AND is_primary = TRUE
            """), {"student_id": student_id, "school_id": school_id})

        row = db.execute(text(_student_select("""
            WHERE s.id = :student_id AND s.school_id = :school_id
        """)), {"student_id": student_id, "school_id": school_id}).mappings().one()
        db.commit()
        return row
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="The student could not be updated because a matching record already exists.",
        )
    except Exception:
        db.rollback()
        raise
