import re
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.students import _school_id_for_user
from app.core.database import get_db
from app.core.dependencies import get_current_user
from app.core.permissions import normalize_role, require_directory_permission
from app.schemas.academic import (
    AcademicClassCreate,
    AcademicSectionCreate,
    AcademicYearCreate,
    ClassSubjectsConfigure,
    ClassTeacherUpdate,
    ExamCreate,
    ExamSubjectCreate,
    SubjectAssignmentCreate,
    SubjectAssignmentsCreate,
    SubjectCreate,
    SubjectUpdate,
    TimetableEntryCreate,
    TimetableTeacherReassignment,
)


router = APIRouter(prefix="/academics", tags=["Academics"])


def _admin_required(current_user: dict) -> None:
    if normalize_role(current_user.get("role")) != "admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only administrators can manage academic records.",
        )


def _academic_year_id(db: Session, school_id, requested_id: UUID | None):
    if requested_id:
        year_id = db.execute(text("""
            SELECT id FROM academic_years
            WHERE school_id = :school_id AND id = :year_id
        """), {"school_id": school_id, "year_id": requested_id}).scalar_one_or_none()
        if year_id is None:
            raise HTTPException(status_code=404, detail="Academic year not found.")
        return year_id

    year_id = db.execute(text("""
        SELECT id FROM academic_years
        WHERE school_id = :school_id
        ORDER BY is_current DESC, start_date DESC
        LIMIT 1
    """), {"school_id": school_id}).scalar_one_or_none()
    if year_id is None:
        raise HTTPException(
            status_code=409,
            detail="Create an academic year before adding classes, subjects, or exams.",
        )
    return year_id


def _timetable_select(where_clause: str) -> str:
    return f"""
        SELECT
            te.id,
            te.academic_year_id,
            te.section_id,
            te.subject_id,
            te.teacher_id,
            te.day_of_week,
            to_char(te.start_time, 'HH24:MI') AS start_time,
            to_char(te.end_time, 'HH24:MI') AS end_time,
            te.room_number,
            c.name AS class_name,
            sec.name AS section_name,
            sub.name AS subject_name,
            concat_ws(' ', t.first_name, t.last_name) AS teacher_name
        FROM timetable_entries te
        JOIN sections sec ON sec.school_id = te.school_id AND sec.id = te.section_id
        JOIN classes c ON c.school_id = sec.school_id AND c.id = sec.class_id
        JOIN subjects sub ON sub.school_id = te.school_id AND sub.id = te.subject_id
        LEFT JOIN teachers t ON t.school_id = te.school_id AND t.id = te.teacher_id
        {where_clause}
    """


def _validate_timetable_entry(
    db: Session,
    school_id,
    payload: TimetableEntryCreate,
    exclude_entry_id: UUID | None = None,
):
    year_id = _academic_year_id(db, school_id, payload.academic_year_id)
    section_exists = db.execute(text("""
        SELECT 1 FROM sections
        WHERE school_id = :school_id AND id = :section_id AND academic_year_id = :year_id
        FOR UPDATE
    """), {
        "school_id": school_id,
        "section_id": payload.section_id,
        "year_id": year_id,
    }).scalar_one_or_none()
    if section_exists is None:
        raise HTTPException(status_code=404, detail="Class section not found in the selected academic year.")

    subject_exists = db.execute(text("""
        SELECT 1 FROM subjects
        WHERE school_id = :school_id AND id = :subject_id
    """), {
        "school_id": school_id,
        "subject_id": payload.subject_id,
    }).scalar_one_or_none()
    if subject_exists is None:
        raise HTTPException(status_code=404, detail="Subject not found for this school.")

    if payload.teacher_id is not None:
        teacher_exists = db.execute(text("""
            SELECT 1 FROM teachers
            WHERE school_id = :school_id AND id = :teacher_id AND status = 'ACTIVE'
            FOR UPDATE
        """), {"school_id": school_id, "teacher_id": payload.teacher_id}).scalar_one_or_none()
        if teacher_exists is None:
            raise HTTPException(status_code=404, detail="Active teacher not found.")

    exclude_sql = "AND te.id <> :exclude_entry_id" if exclude_entry_id else ""
    params = {
        "school_id": school_id,
        "year_id": year_id,
        "section_id": payload.section_id,
        "teacher_id": payload.teacher_id,
        "day_of_week": payload.day_of_week,
        "start_time": payload.start_time,
        "end_time": payload.end_time,
    }
    if exclude_entry_id:
        params["exclude_entry_id"] = exclude_entry_id
    conflict = db.execute(text(f"""
        SELECT te.id,
               CASE WHEN te.section_id = :section_id THEN 'class section' ELSE 'teacher' END AS conflict_type
        FROM timetable_entries te
        WHERE te.school_id = :school_id
          AND te.academic_year_id = :year_id
          AND te.day_of_week = :day_of_week
          AND (te.section_id = :section_id OR (:teacher_id IS NOT NULL AND te.teacher_id = :teacher_id))
          AND te.start_time < :end_time
          AND te.end_time > :start_time
          {exclude_sql}
        LIMIT 1
    """), params).mappings().one_or_none()
    if conflict:
        detail = "The class already has a lesson during that time." if conflict["conflict_type"] == "class section" else "That teacher is already scheduled during that time."
        raise HTTPException(status_code=409, detail=detail)
    return year_id


def _teacher_on_approved_leave_today(db: Session, school_id, teacher_id) -> bool:
    return bool(db.execute(text("""
        SELECT EXISTS (
            SELECT 1
            FROM teacher_leave_requests
            WHERE school_id = :school_id
              AND teacher_id = :teacher_id
              AND status = 'APPROVED'
              AND CURRENT_DATE BETWEEN from_date AND to_date
        )
    """), {"school_id": school_id, "teacher_id": teacher_id}).scalar_one())


def _ensure_timetable_subject_assignment(db: Session, school_id, year_id, payload: TimetableEntryCreate) -> None:
    """Require a section subject assignment and sync a selected teacher to it."""
    result = db.execute(text("""
        UPDATE class_subjects
        SET teacher_id = COALESCE(:teacher_id, teacher_id)
        WHERE school_id = :school_id
          AND academic_year_id = :year_id
          AND section_id = :section_id
          AND subject_id = :subject_id
    """), {
        "school_id": school_id,
        "year_id": year_id,
        "section_id": payload.section_id,
        "subject_id": payload.subject_id,
        "teacher_id": payload.teacher_id,
    })
    if result.rowcount == 0:
        raise HTTPException(
            status_code=409,
            detail="Assign this subject to the selected class section before scheduling a timetable lesson.",
        )


@router.get("")
def get_academics(
    academic_year_id: UUID | None = Query(default=None),
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    _admin_required(current_user)
    school_id = _school_id_for_user(db, current_user)
    years = [dict(row) for row in db.execute(text("""
        SELECT id, name, start_date, end_date, is_current
        FROM academic_years
        WHERE school_id = :school_id
        ORDER BY start_date DESC
    """), {"school_id": school_id}).mappings().all()]

    selected_year_id = None
    if years:
        if academic_year_id:
            selected = next((year for year in years if year["id"] == academic_year_id), None)
            if selected is None:
                raise HTTPException(status_code=404, detail="Academic year not found.")
            selected_year_id = selected["id"]
        else:
            selected_year_id = next((year["id"] for year in years if year["is_current"]), years[0]["id"])

    class_sections = []
    subjects = []
    assignments = []
    exams = []
    exam_papers = []
    timetable_entries = []
    teachers = []

    if selected_year_id:
        class_sections = [dict(row) for row in db.execute(text("""
            SELECT
                c.id AS class_id,
                c.name AS class_name,
                c.display_order,
                sec.id AS section_id,
                sec.name AS section_name,
                sec.class_teacher_id,
                concat_ws(' ', class_teacher.first_name, class_teacher.last_name) AS class_teacher_name,
                COUNT(se.id) FILTER (WHERE se.status = 'ACTIVE') AS student_count
            FROM classes c
            LEFT JOIN sections sec
              ON sec.school_id = c.school_id
             AND sec.class_id = c.id
             AND sec.academic_year_id = :year_id
            LEFT JOIN teachers class_teacher
              ON class_teacher.school_id = sec.school_id
             AND class_teacher.id = sec.class_teacher_id
            LEFT JOIN student_enrollments se
              ON se.school_id = sec.school_id
             AND se.section_id = sec.id
             AND se.academic_year_id = :year_id
            WHERE c.school_id = :school_id
            GROUP BY c.id, c.name, c.display_order, sec.id, sec.name,
                     sec.class_teacher_id, class_teacher.first_name, class_teacher.last_name
            ORDER BY c.display_order NULLS LAST, c.name, sec.name
        """), {"school_id": school_id, "year_id": selected_year_id}).mappings().all()]

        subjects = [dict(row) for row in db.execute(text("""
            SELECT
                sub.id,
                sub.name,
                sub.code,
                sub.description,
                COUNT(DISTINCT cs.section_id) AS assigned_sections
            FROM subjects sub
            LEFT JOIN class_subjects cs
              ON cs.school_id = sub.school_id
             AND cs.subject_id = sub.id
             AND cs.academic_year_id = :year_id
            WHERE sub.school_id = :school_id
            GROUP BY sub.id, sub.name, sub.code, sub.description
            ORDER BY sub.name
        """), {"school_id": school_id, "year_id": selected_year_id}).mappings().all()]

        assignments = [dict(row) for row in db.execute(text("""
            SELECT
                cs.id,
                c.id AS class_id,
                cs.section_id,
                cs.subject_id,
                cs.teacher_id,
                sub.name AS subject_name,
                sub.code AS subject_code,
                c.name AS class_name,
                sec.name AS section_name,
                concat_ws(' ', t.first_name, t.last_name) AS teacher_name,
                COUNT(se.id) FILTER (WHERE se.status = 'ACTIVE') AS student_count
            FROM class_subjects cs
            JOIN sections sec ON sec.school_id = cs.school_id AND sec.id = cs.section_id
            JOIN classes c ON c.school_id = sec.school_id AND c.id = sec.class_id
            JOIN subjects sub ON sub.school_id = cs.school_id AND sub.id = cs.subject_id
            LEFT JOIN teachers t ON t.school_id = cs.school_id AND t.id = cs.teacher_id
            LEFT JOIN student_enrollments se
              ON se.school_id = cs.school_id
             AND se.section_id = cs.section_id
             AND se.academic_year_id = cs.academic_year_id
            WHERE cs.school_id = :school_id AND cs.academic_year_id = :year_id
            GROUP BY cs.id, c.id, cs.section_id, cs.subject_id, cs.teacher_id,
                     sub.name, sub.code, c.name, c.display_order, sec.name,
                     t.first_name, t.last_name
            ORDER BY c.display_order NULLS LAST, c.name, sec.name, sub.name
        """), {"school_id": school_id, "year_id": selected_year_id}).mappings().all()]

        exams = [dict(row) for row in db.execute(text("""
            SELECT e.id, e.name, e.start_date, e.end_date,
                   COUNT(DISTINCT es.id) AS scheduled_subjects
            FROM exams e
            LEFT JOIN exam_subjects es ON es.school_id = e.school_id AND es.exam_id = e.id
            WHERE e.school_id = :school_id AND e.academic_year_id = :year_id
            GROUP BY e.id, e.name, e.start_date, e.end_date
            ORDER BY e.start_date NULLS LAST, e.name
        """), {"school_id": school_id, "year_id": selected_year_id}).mappings().all()]

        exam_papers = [dict(row) for row in db.execute(text("""
            SELECT
                es.id,
                es.exam_id,
                es.section_id,
                es.subject_id,
                es.exam_date,
                es.max_marks,
                es.passing_marks,
                e.name AS exam_name,
                c.id AS class_id,
                c.name AS class_name,
                sec.name AS section_name,
                sub.name AS subject_name
            FROM exam_subjects es
            JOIN exams e ON e.school_id = es.school_id AND e.id = es.exam_id
            JOIN sections sec ON sec.school_id = es.school_id AND sec.id = es.section_id
            JOIN classes c ON c.school_id = sec.school_id AND c.id = sec.class_id
            JOIN subjects sub ON sub.school_id = es.school_id AND sub.id = es.subject_id
            WHERE es.school_id = :school_id AND e.academic_year_id = :year_id
            ORDER BY es.exam_date, e.name, c.display_order NULLS LAST, c.name, sec.name, sub.name
        """), {"school_id": school_id, "year_id": selected_year_id}).mappings().all()]

        timetable_entries = [dict(row) for row in db.execute(text(_timetable_select("""
            WHERE te.school_id = :school_id AND te.academic_year_id = :year_id
            ORDER BY te.day_of_week, te.start_time, c.display_order NULLS LAST, c.name, sec.name
        """)), {"school_id": school_id, "year_id": selected_year_id}).mappings().all()]

    teachers = [dict(row) for row in db.execute(text("""
        SELECT t.id, concat_ws(' ', t.first_name, t.last_name) AS name, t.designation,
               EXISTS (
                   SELECT 1
                   FROM teacher_leave_requests lr
                   WHERE lr.school_id = t.school_id
                     AND lr.teacher_id = t.id
                     AND lr.status = 'APPROVED'
                     AND CURRENT_DATE BETWEEN lr.from_date AND lr.to_date
               ) AS is_on_leave_today
        FROM teachers t
        WHERE t.school_id = :school_id AND t.status = 'ACTIVE'
        ORDER BY t.first_name, t.last_name
    """), {"school_id": school_id}).mappings().all()]

    section_count = sum(1 for row in class_sections if row["section_id"] is not None)
    student_count = sum(int(row["student_count"] or 0) for row in class_sections)
    return {
        "academic_years": years,
        "selected_academic_year_id": selected_year_id,
        "class_sections": class_sections,
        "subjects": subjects,
        "assignments": assignments,
        "exams": exams,
        "exam_papers": exam_papers,
        "timetable_entries": timetable_entries,
        "teachers": teachers,
        "summary": {
            "classes": len({row["class_id"] for row in class_sections}),
            "sections": section_count,
            "students": student_count,
            "subjects": len(subjects),
            "assignments": len(assignments),
            "exams": len(exams),
            "timetable_entries": len(timetable_entries),
        },
    }


@router.get("/class-sections")
def list_class_sections_for_enrollment(
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    school_id = _school_id_for_user(db, current_user)
    require_directory_permission(db, current_user, school_id, "students", "view")
    academic_year_id = _academic_year_id(db, school_id, None)
    rows = [dict(row) for row in db.execute(text("""
        SELECT
            c.id AS class_id,
            c.name AS class_name,
            c.display_order,
            sec.id AS section_id,
            sec.name AS section_name
        FROM sections sec
        JOIN classes c
          ON c.school_id = sec.school_id AND c.id = sec.class_id
        WHERE sec.school_id = :school_id
          AND sec.academic_year_id = :academic_year_id
        ORDER BY c.display_order NULLS LAST, c.name, sec.name
    """), {"school_id": school_id, "academic_year_id": academic_year_id}).mappings().all()]
    return {"academic_year_id": academic_year_id, "class_sections": rows}


@router.post("/years", status_code=status.HTTP_201_CREATED)
def create_academic_year(
    payload: AcademicYearCreate,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    _admin_required(current_user)
    school_id = _school_id_for_user(db, current_user)
    try:
        if payload.is_current:
            db.execute(text("""
                UPDATE academic_years SET is_current = FALSE
                WHERE school_id = :school_id
            """), {"school_id": school_id})
        year = db.execute(text("""
            INSERT INTO academic_years (school_id, name, start_date, end_date, is_current)
            VALUES (:school_id, :name, :start_date, :end_date, :is_current)
            RETURNING id, name, start_date, end_date, is_current
        """), {
            "school_id": school_id,
            "name": payload.name,
            "start_date": payload.start_date,
            "end_date": payload.end_date,
            "is_current": payload.is_current,
        }).mappings().one()
        db.commit()
        return dict(year)
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="An academic year with that name already exists.")
    except Exception:
        db.rollback()
        raise


@router.post("/classes", status_code=status.HTTP_201_CREATED)
def create_class(
    payload: AcademicClassCreate,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    _admin_required(current_user)
    school_id = _school_id_for_user(db, current_user)
    year_id = _academic_year_id(db, school_id, payload.academic_year_id)
    class_order_match = re.search(r"\d+", payload.name)
    display_order = int(class_order_match.group()) if class_order_match else 999

    try:
        class_id = db.execute(text("""
            INSERT INTO classes (school_id, name, display_order)
            VALUES (:school_id, :name, :display_order)
            ON CONFLICT (school_id, name)
            DO UPDATE SET name = EXCLUDED.name
            RETURNING id
        """), {
            "school_id": school_id,
            "name": payload.name,
            "display_order": display_order,
        }).scalar_one()
        section = db.execute(text("""
            INSERT INTO sections (school_id, academic_year_id, class_id, name)
            VALUES (:school_id, :year_id, :class_id, :section_name)
            RETURNING id
        """), {
            "school_id": school_id,
            "year_id": year_id,
            "class_id": class_id,
            "section_name": payload.section_name,
        }).scalar_one()
        db.commit()
        return {"class_id": class_id, "section_id": section, "academic_year_id": year_id}
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="That class section already exists for this academic year.")
    except Exception:
        db.rollback()
        raise


@router.post("/classes/{class_id}/sections", status_code=status.HTTP_201_CREATED)
def create_section(
    class_id: UUID,
    payload: AcademicSectionCreate,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    _admin_required(current_user)
    school_id = _school_id_for_user(db, current_user)
    class_exists = db.execute(text("""
        SELECT 1 FROM classes WHERE school_id = :school_id AND id = :class_id
    """), {"school_id": school_id, "class_id": class_id}).scalar_one_or_none()
    if class_exists is None:
        raise HTTPException(status_code=404, detail="Class not found.")
    year_id = _academic_year_id(db, school_id, payload.academic_year_id)
    try:
        section_id = db.execute(text("""
            INSERT INTO sections (school_id, academic_year_id, class_id, name)
            VALUES (:school_id, :year_id, :class_id, :name)
            RETURNING id
        """), {
            "school_id": school_id,
            "year_id": year_id,
            "class_id": class_id,
            "name": payload.name,
        }).scalar_one()
        db.commit()
        return {"id": section_id, "class_id": class_id, "academic_year_id": year_id, "name": payload.name}
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="That section already exists for this class and academic year.")


@router.put("/sections/{section_id}/class-teacher")
def set_class_teacher(
    section_id: UUID,
    payload: ClassTeacherUpdate,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    _admin_required(current_user)
    school_id = _school_id_for_user(db, current_user)
    if payload.teacher_id is not None:
        teacher_exists = db.execute(text("""
            SELECT 1 FROM teachers
            WHERE school_id = :school_id AND id = :teacher_id AND status = 'ACTIVE'
        """), {"school_id": school_id, "teacher_id": payload.teacher_id}).scalar_one_or_none()
        if teacher_exists is None:
            raise HTTPException(status_code=404, detail="Active teacher not found for this school.")

    section = db.execute(text("""
        UPDATE sections
        SET class_teacher_id = :teacher_id
        WHERE school_id = :school_id AND id = :section_id
        RETURNING id, class_teacher_id
    """), {
        "teacher_id": payload.teacher_id,
        "school_id": school_id,
        "section_id": section_id,
    }).mappings().one_or_none()
    if section is None:
        raise HTTPException(status_code=404, detail="Class section not found.")

    db.commit()
    return {"section_id": section["id"], "class_teacher_id": section["class_teacher_id"], "message": "Class teacher assignment saved."}


@router.post("/subjects", status_code=status.HTTP_201_CREATED)
def create_subject(
    payload: SubjectCreate,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    _admin_required(current_user)
    school_id = _school_id_for_user(db, current_user)
    try:
        subject = db.execute(text("""
            INSERT INTO subjects (school_id, name, code, description)
            VALUES (:school_id, :name, :code, :description)
            RETURNING id, name, code, description
        """), {
            "school_id": school_id,
            "name": payload.name,
            "code": payload.code,
            "description": payload.description,
        }).mappings().one()
        db.commit()
        return dict(subject)
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="A subject with that name or code already exists.")


@router.put("/subjects/{subject_id}")
def update_subject(
    subject_id: UUID,
    payload: SubjectUpdate,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    _admin_required(current_user)
    school_id = _school_id_for_user(db, current_user)
    updates = payload.model_dump(exclude_unset=True)
    if not updates:
        raise HTTPException(status_code=400, detail="Provide at least one subject field to update.")
    current = db.execute(text("""
        SELECT id FROM subjects WHERE school_id = :school_id AND id = :subject_id
    """), {"school_id": school_id, "subject_id": subject_id}).scalar_one_or_none()
    if current is None:
        raise HTTPException(status_code=404, detail="Subject not found.")

    allowed_columns = {"name", "code", "description"}
    set_clause = ", ".join(f"{column} = :{column}" for column in updates if column in allowed_columns)
    try:
        subject = db.execute(text(f"""
            UPDATE subjects SET {set_clause}
            WHERE school_id = :school_id AND id = :subject_id
            RETURNING id, name, code, description
        """), {**updates, "school_id": school_id, "subject_id": subject_id}).mappings().one()
        db.commit()
        return dict(subject)
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="A subject with that name or code already exists.")


@router.delete("/subjects/{subject_id}")
def delete_subject(
    subject_id: UUID,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    _admin_required(current_user)
    school_id = _school_id_for_user(db, current_user)
    subject = db.execute(text("""
        SELECT id, name
        FROM subjects
        WHERE school_id = :school_id AND id = :subject_id
        FOR UPDATE
    """), {"school_id": school_id, "subject_id": subject_id}).mappings().one_or_none()
    if subject is None:
        raise HTTPException(status_code=404, detail="Subject not found.")

    usage = db.execute(text("""
        SELECT
            (SELECT COUNT(*) FROM class_subjects
             WHERE school_id = :school_id AND subject_id = :subject_id) AS class_assignments,
            (SELECT COUNT(*) FROM assignments
             WHERE school_id = :school_id AND subject_id = :subject_id) AS homework_assignments,
            (SELECT COUNT(*) FROM timetable_entries
             WHERE school_id = :school_id AND subject_id = :subject_id) AS timetable_lessons,
            (SELECT COUNT(*) FROM exam_subjects
             WHERE school_id = :school_id AND subject_id = :subject_id) AS exam_schedules
    """), {"school_id": school_id, "subject_id": subject_id}).mappings().one()

    usage_labels = (
        ("class_assignments", "class assignment"),
        ("homework_assignments", "homework assignment"),
        ("timetable_lessons", "timetable lesson"),
        ("exam_schedules", "scheduled exam subject"),
    )
    usage_details = [
        f"{usage[key]} {label}{'' if usage[key] == 1 else 's'}"
        for key, label in usage_labels
        if usage[key]
    ]
    if usage_details:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail=(
                f'Cannot delete "{subject["name"]}" because it is still used by '
                f'{", ".join(usage_details)}. Remove those records first.'
            ),
        )

    try:
        db.execute(text("""
            DELETE FROM subjects
            WHERE school_id = :school_id AND id = :subject_id
        """), {"school_id": school_id, "subject_id": subject_id})
        db.commit()
        return {"id": str(subject_id), "message": "Subject deleted."}
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail="This subject is in use by another academic record and cannot be deleted yet.",
        )


@router.post("/assignments", status_code=status.HTTP_201_CREATED)
def assign_subject(
    payload: SubjectAssignmentCreate,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    _admin_required(current_user)
    school_id = _school_id_for_user(db, current_user)
    section_exists = db.execute(text("""
        SELECT 1 FROM sections
        WHERE school_id = :school_id AND id = :section_id AND academic_year_id = :year_id
    """), {
        "school_id": school_id,
        "section_id": payload.section_id,
        "year_id": payload.academic_year_id,
    }).scalar_one_or_none()
    if section_exists is None:
        raise HTTPException(status_code=404, detail="Section not found in the selected academic year.")
    subject_exists = db.execute(text("""
        SELECT 1 FROM subjects WHERE school_id = :school_id AND id = :subject_id
    """), {"school_id": school_id, "subject_id": payload.subject_id}).scalar_one_or_none()
    if subject_exists is None:
        raise HTTPException(status_code=404, detail="Subject not found.")
    if payload.teacher_id is not None:
        teacher_exists = db.execute(text("""
            SELECT 1 FROM teachers
            WHERE school_id = :school_id AND id = :teacher_id AND status = 'ACTIVE'
        """), {"school_id": school_id, "teacher_id": payload.teacher_id}).scalar_one_or_none()
        if teacher_exists is None:
            raise HTTPException(status_code=404, detail="Active teacher not found.")

    assignment_id = db.execute(text("""
        INSERT INTO class_subjects (school_id, academic_year_id, section_id, subject_id, teacher_id)
        VALUES (:school_id, :year_id, :section_id, :subject_id, :teacher_id)
        ON CONFLICT (section_id, subject_id)
        DO UPDATE SET teacher_id = EXCLUDED.teacher_id
        RETURNING id
    """), {
        "school_id": school_id,
        "year_id": payload.academic_year_id,
        "section_id": payload.section_id,
        "subject_id": payload.subject_id,
        "teacher_id": payload.teacher_id,
    }).scalar_one()
    db.commit()
    return {"id": assignment_id, "section_id": payload.section_id, "subject_id": payload.subject_id}


@router.post("/assignments/bulk", status_code=status.HTTP_201_CREATED)
def assign_subjects(
    payload: SubjectAssignmentsCreate,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    """Assign one teacher to every selected section and subject combination."""
    _admin_required(current_user)
    school_id = _school_id_for_user(db, current_user)
    _academic_year_id(db, school_id, payload.academic_year_id)

    for section_id in payload.section_ids:
        section_exists = db.execute(text("""
            SELECT 1 FROM sections
            WHERE school_id = :school_id
              AND id = :section_id
              AND academic_year_id = :year_id
        """), {
            "school_id": school_id,
            "section_id": section_id,
            "year_id": payload.academic_year_id,
        }).scalar_one_or_none()
        if section_exists is None:
            raise HTTPException(status_code=404, detail="One or more class sections were not found in the selected academic year.")

    for subject_id in payload.subject_ids:
        subject_exists = db.execute(text("""
            SELECT 1 FROM subjects WHERE school_id = :school_id AND id = :subject_id
        """), {"school_id": school_id, "subject_id": subject_id}).scalar_one_or_none()
        if subject_exists is None:
            raise HTTPException(status_code=404, detail="One or more selected subjects were not found.")

    if payload.teacher_id is not None:
        teacher_exists = db.execute(text("""
            SELECT 1 FROM teachers
            WHERE school_id = :school_id AND id = :teacher_id AND status = 'ACTIVE'
        """), {"school_id": school_id, "teacher_id": payload.teacher_id}).scalar_one_or_none()
        if teacher_exists is None:
            raise HTTPException(status_code=404, detail="Active teacher not found.")

    for section_id in payload.section_ids:
        for subject_id in payload.subject_ids:
            db.execute(text("""
                INSERT INTO class_subjects (school_id, academic_year_id, section_id, subject_id, teacher_id)
                VALUES (:school_id, :year_id, :section_id, :subject_id, :teacher_id)
                ON CONFLICT (section_id, subject_id)
                DO UPDATE SET teacher_id = EXCLUDED.teacher_id
            """), {
                "school_id": school_id,
                "year_id": payload.academic_year_id,
                "section_id": section_id,
                "subject_id": subject_id,
                "teacher_id": payload.teacher_id,
            })

    db.commit()
    return {
        "section_count": len(payload.section_ids),
        "subject_count": len(payload.subject_ids),
        "assignment_count": len(payload.section_ids) * len(payload.subject_ids),
    }


@router.post("/class-subjects", status_code=status.HTTP_201_CREATED)
def configure_class_subjects(
    payload: ClassSubjectsConfigure,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    """Add selected subjects to every section of a class for the current year."""
    _admin_required(current_user)
    school_id = _school_id_for_user(db, current_user)

    year_is_current = db.execute(text("""
        SELECT is_current
        FROM academic_years
        WHERE school_id = :school_id AND id = :year_id
        FOR UPDATE
    """), {"school_id": school_id, "year_id": payload.academic_year_id}).scalar_one_or_none()
    if year_is_current is None:
        raise HTTPException(status_code=404, detail="Academic year not found.")
    if not year_is_current:
        raise HTTPException(
            status_code=409,
            detail="Class subjects can only be configured for the current academic year.",
        )

    class_exists = db.execute(text("""
        SELECT 1 FROM classes
        WHERE school_id = :school_id AND id = :class_id
    """), {"school_id": school_id, "class_id": payload.class_id}).scalar_one_or_none()
    if class_exists is None:
        raise HTTPException(status_code=404, detail="Class not found.")

    section_ids = db.execute(text("""
        SELECT id
        FROM sections
        WHERE school_id = :school_id
          AND class_id = :class_id
          AND academic_year_id = :year_id
        FOR UPDATE
    """), {
        "school_id": school_id,
        "class_id": payload.class_id,
        "year_id": payload.academic_year_id,
    }).scalars().all()
    if not section_ids:
        raise HTTPException(
            status_code=409,
            detail="Add at least one section to this class before configuring its subjects.",
        )

    for subject_id in payload.subject_ids:
        subject_exists = db.execute(text("""
            SELECT 1 FROM subjects
            WHERE school_id = :school_id AND id = :subject_id
        """), {"school_id": school_id, "subject_id": subject_id}).scalar_one_or_none()
        if subject_exists is None:
            raise HTTPException(status_code=404, detail="One or more selected subjects were not found.")

    created_assignments = 0
    for section_id in section_ids:
        for subject_id in payload.subject_ids:
            assignment_id = db.execute(text("""
                INSERT INTO class_subjects (
                    school_id, academic_year_id, section_id, subject_id, teacher_id
                ) VALUES (
                    :school_id, :year_id, :section_id, :subject_id, NULL
                )
                ON CONFLICT (section_id, subject_id) DO NOTHING
                RETURNING id
            """), {
                "school_id": school_id,
                "year_id": payload.academic_year_id,
                "section_id": section_id,
                "subject_id": subject_id,
            }).scalar_one_or_none()
            if assignment_id is not None:
                created_assignments += 1

    db.commit()
    return {
        "class_id": payload.class_id,
        "configured_subjects": len(payload.subject_ids),
        "sections": len(section_ids),
        "created_assignments": created_assignments,
    }


@router.delete("/assignments/{assignment_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_assignment(
    assignment_id: UUID,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    _admin_required(current_user)
    school_id = _school_id_for_user(db, current_user)
    result = db.execute(text("""
        DELETE FROM class_subjects
        WHERE school_id = :school_id AND id = :assignment_id
    """), {"school_id": school_id, "assignment_id": assignment_id})
    if result.rowcount == 0:
        db.rollback()
        raise HTTPException(status_code=404, detail="Subject assignment not found.")
    db.commit()


@router.post("/timetable", status_code=status.HTTP_201_CREATED)
def create_timetable_entry(
    payload: TimetableEntryCreate,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    _admin_required(current_user)
    school_id = _school_id_for_user(db, current_user)
    try:
        year_id = _validate_timetable_entry(db, school_id, payload)
        if payload.teacher_id is not None and _teacher_on_approved_leave_today(db, school_id, payload.teacher_id):
            raise HTTPException(status_code=409, detail="That teacher is on approved leave today.")
        _ensure_timetable_subject_assignment(db, school_id, year_id, payload)
        entry_id = db.execute(text("""
            INSERT INTO timetable_entries (
                school_id, academic_year_id, section_id, subject_id, teacher_id,
                day_of_week, start_time, end_time, room_number
            ) VALUES (
                :school_id, :year_id, :section_id, :subject_id, :teacher_id,
                :day_of_week, :start_time, :end_time, :room_number
            )
            RETURNING id
        """), {
            "school_id": school_id,
            "year_id": year_id,
            "section_id": payload.section_id,
            "subject_id": payload.subject_id,
            "teacher_id": payload.teacher_id,
            "day_of_week": payload.day_of_week,
            "start_time": payload.start_time,
            "end_time": payload.end_time,
            "room_number": payload.room_number,
        }).scalar_one()
        entry = db.execute(text(_timetable_select("""
            WHERE te.school_id = :school_id AND te.id = :entry_id
        """)), {"school_id": school_id, "entry_id": entry_id}).mappings().one()
        db.commit()
        return dict(entry)
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="This timetable entry conflicts with an existing class or teacher schedule.")
    except Exception:
        db.rollback()
        raise


@router.post("/timetable/assign-period", status_code=status.HTTP_201_CREATED)
def assign_timetable_period(
    payload: TimetableEntryCreate,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    """Add a subject and teacher to one period without changing the subject's default teacher."""
    _admin_required(current_user)
    school_id = _school_id_for_user(db, current_user)
    try:
        year_id = _validate_timetable_entry(db, school_id, payload)
        assignment_exists = db.execute(text("""
            SELECT 1 FROM class_subjects
            WHERE school_id = :school_id
              AND academic_year_id = :year_id
              AND section_id = :section_id
              AND subject_id = :subject_id
        """), {
            "school_id": school_id,
            "year_id": year_id,
            "section_id": payload.section_id,
            "subject_id": payload.subject_id,
        }).scalar_one_or_none()
        if assignment_exists is None:
            raise HTTPException(
                status_code=409,
                detail="Assign this subject to the selected class section before scheduling a timetable lesson.",
            )
        if payload.teacher_id is not None and _teacher_on_approved_leave_today(db, school_id, payload.teacher_id):
            raise HTTPException(status_code=409, detail="That teacher is on approved leave today.")

        entry_id = db.execute(text("""
            INSERT INTO timetable_entries (
                school_id, academic_year_id, section_id, subject_id, teacher_id,
                day_of_week, start_time, end_time, room_number
            ) VALUES (
                :school_id, :year_id, :section_id, :subject_id, :teacher_id,
                :day_of_week, :start_time, :end_time, :room_number
            )
            RETURNING id
        """), {
            "school_id": school_id,
            "year_id": year_id,
            "section_id": payload.section_id,
            "subject_id": payload.subject_id,
            "teacher_id": payload.teacher_id,
            "day_of_week": payload.day_of_week,
            "start_time": payload.start_time,
            "end_time": payload.end_time,
            "room_number": payload.room_number,
        }).scalar_one()
        entry = db.execute(text(_timetable_select("""
            WHERE te.school_id = :school_id AND te.id = :entry_id
        """)), {"school_id": school_id, "entry_id": entry_id}).mappings().one()
        db.commit()
        return dict(entry)
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="This timetable entry conflicts with an existing class or teacher schedule.")
    except Exception:
        db.rollback()
        raise


@router.put("/timetable/{entry_id}")
def update_timetable_entry(
    entry_id: UUID,
    payload: TimetableEntryCreate,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    _admin_required(current_user)
    school_id = _school_id_for_user(db, current_user)
    exists = db.execute(text("""
        SELECT 1 FROM timetable_entries
        WHERE school_id = :school_id AND id = :entry_id
    """), {"school_id": school_id, "entry_id": entry_id}).scalar_one_or_none()
    if exists is None:
        raise HTTPException(status_code=404, detail="Timetable entry not found.")

    try:
        year_id = _validate_timetable_entry(db, school_id, payload, exclude_entry_id=entry_id)
        if payload.teacher_id is not None and _teacher_on_approved_leave_today(db, school_id, payload.teacher_id):
            raise HTTPException(status_code=409, detail="That teacher is on approved leave today.")
        _ensure_timetable_subject_assignment(db, school_id, year_id, payload)
        db.execute(text("""
            UPDATE timetable_entries
            SET academic_year_id = :year_id,
                section_id = :section_id,
                subject_id = :subject_id,
                teacher_id = :teacher_id,
                day_of_week = :day_of_week,
                start_time = :start_time,
                end_time = :end_time,
                room_number = :room_number
            WHERE school_id = :school_id AND id = :entry_id
        """), {
            "school_id": school_id,
            "entry_id": entry_id,
            "year_id": year_id,
            "section_id": payload.section_id,
            "subject_id": payload.subject_id,
            "teacher_id": payload.teacher_id,
            "day_of_week": payload.day_of_week,
            "start_time": payload.start_time,
            "end_time": payload.end_time,
            "room_number": payload.room_number,
        })
        entry = db.execute(text(_timetable_select("""
            WHERE te.school_id = :school_id AND te.id = :entry_id
        """)), {"school_id": school_id, "entry_id": entry_id}).mappings().one()
        db.commit()
        return dict(entry)
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="This timetable entry conflicts with an existing class or teacher schedule.")
    except Exception:
        db.rollback()
        raise


@router.patch("/timetable/{entry_id}/teacher")
def reassign_timetable_teacher(
    entry_id: UUID,
    payload: TimetableTeacherReassignment,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    """Change the teacher for one scheduled period without changing the subject assignment."""
    _admin_required(current_user)
    school_id = _school_id_for_user(db, current_user)
    try:
        entry = db.execute(text("""
            SELECT academic_year_id, day_of_week, start_time, end_time
            FROM timetable_entries
            WHERE school_id = :school_id AND id = :entry_id
            FOR UPDATE
        """), {"school_id": school_id, "entry_id": entry_id}).mappings().one_or_none()
        if entry is None:
            raise HTTPException(status_code=404, detail="Timetable entry not found.")

        if payload.teacher_id is not None:
            teacher_exists = db.execute(text("""
                SELECT 1 FROM teachers
                WHERE school_id = :school_id AND id = :teacher_id AND status = 'ACTIVE'
                FOR UPDATE
            """), {"school_id": school_id, "teacher_id": payload.teacher_id}).scalar_one_or_none()
            if teacher_exists is None:
                raise HTTPException(status_code=404, detail="Active teacher not found.")
            if _teacher_on_approved_leave_today(db, school_id, payload.teacher_id):
                raise HTTPException(status_code=409, detail="That teacher is on approved leave today.")

            conflict = db.execute(text("""
                SELECT 1
                FROM timetable_entries
                WHERE school_id = :school_id
                  AND academic_year_id = :year_id
                  AND day_of_week = :day_of_week
                  AND teacher_id = :teacher_id
                  AND id <> :entry_id
                  AND start_time < :end_time
                  AND end_time > :start_time
                LIMIT 1
            """), {
                "school_id": school_id,
                "year_id": entry["academic_year_id"],
                "day_of_week": entry["day_of_week"],
                "teacher_id": payload.teacher_id,
                "entry_id": entry_id,
                "start_time": entry["start_time"],
                "end_time": entry["end_time"],
            }).scalar_one_or_none()
            if conflict:
                raise HTTPException(status_code=409, detail="That teacher is already scheduled during this period.")

        db.execute(text("""
            UPDATE timetable_entries
            SET teacher_id = :teacher_id
            WHERE school_id = :school_id AND id = :entry_id
        """), {
            "school_id": school_id,
            "entry_id": entry_id,
            "teacher_id": payload.teacher_id,
        })
        updated_entry = db.execute(text(_timetable_select("""
            WHERE te.school_id = :school_id AND te.id = :entry_id
        """)), {"school_id": school_id, "entry_id": entry_id}).mappings().one()
        db.commit()
        return dict(updated_entry)
    except Exception:
        db.rollback()
        raise


@router.delete("/timetable/{entry_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_timetable_entry(
    entry_id: UUID,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    _admin_required(current_user)
    school_id = _school_id_for_user(db, current_user)
    result = db.execute(text("""
        DELETE FROM timetable_entries
        WHERE school_id = :school_id AND id = :entry_id
    """), {"school_id": school_id, "entry_id": entry_id})
    if result.rowcount == 0:
        db.rollback()
        raise HTTPException(status_code=404, detail="Timetable entry not found.")
    db.commit()


@router.post("/exams", status_code=status.HTTP_201_CREATED)
def create_exam(
    payload: ExamCreate,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    _admin_required(current_user)
    school_id = _school_id_for_user(db, current_user)
    year_id = _academic_year_id(db, school_id, payload.academic_year_id)
    exam = db.execute(text("""
        INSERT INTO exams (school_id, academic_year_id, name, start_date, end_date)
        VALUES (:school_id, :year_id, :name, :start_date, :end_date)
        RETURNING id, name, start_date, end_date
    """), {
        "school_id": school_id,
        "year_id": year_id,
        "name": payload.name,
        "start_date": payload.start_date,
        "end_date": payload.end_date,
    }).mappings().one()
    db.commit()
    return dict(exam)


@router.post("/exams/{exam_id}/subjects", status_code=status.HTTP_201_CREATED)
def create_exam_subject(
    exam_id: UUID,
    payload: ExamSubjectCreate,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    _admin_required(current_user)
    school_id = _school_id_for_user(db, current_user)
    exam = db.execute(text("""
        SELECT academic_year_id, start_date, end_date FROM exams
        WHERE school_id = :school_id AND id = :exam_id
    """), {"school_id": school_id, "exam_id": exam_id}).mappings().one_or_none()
    if exam is None:
        raise HTTPException(status_code=404, detail="Examination not found.")
    exam_year_id = exam["academic_year_id"]
    if exam["start_date"] and payload.exam_date < exam["start_date"]:
        raise HTTPException(status_code=422, detail="Exam subject date must be on or after the examination start date.")
    if exam["end_date"] and payload.exam_date > exam["end_date"]:
        raise HTTPException(status_code=422, detail="Exam subject date must be on or before the examination end date.")

    sections = db.execute(text("""
        SELECT id
        FROM sections
        WHERE school_id = :school_id
          AND class_id = :class_id
          AND academic_year_id = :year_id
        ORDER BY name
        FOR UPDATE
    """), {
        "school_id": school_id,
        "class_id": payload.class_id,
        "year_id": exam_year_id,
    }).scalars().all()
    if not sections:
        raise HTTPException(status_code=404, detail="No sections were found for this class in the examination's academic year.")
    subject_exists = db.execute(text("""
        SELECT 1 FROM subjects WHERE school_id = :school_id AND id = :subject_id
    """), {"school_id": school_id, "subject_id": payload.subject_id}).scalar_one_or_none()
    if subject_exists is None:
        raise HTTPException(status_code=404, detail="Subject not found.")

    already_scheduled = db.execute(text("""
        SELECT 1
        FROM exam_subjects exam_subject
        JOIN sections sec
          ON sec.school_id = exam_subject.school_id
         AND sec.id = exam_subject.section_id
        WHERE exam_subject.school_id = :school_id
          AND exam_subject.exam_id = :exam_id
          AND exam_subject.subject_id = :subject_id
          AND sec.class_id = :class_id
        LIMIT 1
    """), {
        "school_id": school_id,
        "exam_id": exam_id,
        "subject_id": payload.subject_id,
        "class_id": payload.class_id,
    }).scalar_one_or_none()
    if already_scheduled is not None:
        raise HTTPException(status_code=409, detail="That subject is already scheduled for this class and examination.")

    try:
        papers = db.execute(text("""
            INSERT INTO exam_subjects (
                school_id, exam_id, section_id, subject_id, max_marks, passing_marks, exam_date
            )
            SELECT
                :school_id, :exam_id, sec.id, :subject_id, :max_marks, :passing_marks, :exam_date
            FROM sections sec
            WHERE sec.school_id = :school_id
              AND sec.class_id = :class_id
              AND sec.academic_year_id = :year_id
            RETURNING id, section_id
        """), {
            "school_id": school_id,
            "exam_id": exam_id,
            "class_id": payload.class_id,
            "year_id": exam_year_id,
            "subject_id": payload.subject_id,
            "max_marks": payload.max_marks,
            "passing_marks": payload.passing_marks,
            "exam_date": payload.exam_date,
        }).mappings().all()
        db.commit()
        return {
            "id": papers[0]["id"],
            "paper_ids": [paper["id"] for paper in papers],
            "exam_id": exam_id,
            "class_id": payload.class_id,
            "subject_id": payload.subject_id,
            "scheduled_sections": len(papers),
        }
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="That subject is already scheduled for this class and examination.")
