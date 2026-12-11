from datetime import date, timedelta
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import bindparam, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.students import _school_id_for_user
from app.core.database import SessionLocal, get_db
from app.core.dependencies import get_current_user
from app.schemas.attendance import AttendanceBatchInput, TeacherAttendanceBatchInput


router = APIRouter(prefix="/attendance", tags=["Attendance"])


def expire_due_late_student_attendance() -> None:
    """Convert saved student Late records to Absent after 90 minutes."""
    db = SessionLocal()
    try:
        db.execute(text("""
            UPDATE attendance
            SET status = 'ABSENT', late_minutes = NULL
            WHERE status = 'LATE'
              AND late_marked_at <= now() - INTERVAL '90 minutes'
        """))
        db.commit()
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()


def _role(current_user: dict) -> str:
    return str(current_user.get("role", "")).strip().lower().replace("-", "_").replace(" ", "_")


def _is_admin(role: str) -> bool:
    return role in {"admin", "administrator"}


def _require_manager_role(current_user: dict) -> str:
    role = _role(current_user)
    if not (_is_admin(role) or role == "teacher"):
        raise HTTPException(status_code=403, detail="Only administrators and teachers can manage attendance.")
    return role


def _user_and_teacher_ids(db: Session, school_id, current_user: dict) -> tuple[UUID, UUID | None]:
    email = str(current_user.get("sub", "")).strip()
    user_id = db.execute(text("""
        SELECT id FROM users WHERE lower(email::text) = lower(:email) LIMIT 1
    """), {"email": email}).scalar_one_or_none()
    if user_id is None:
        raise HTTPException(status_code=401, detail="The signed-in account could not be resolved.")
    teacher_id = db.execute(text("""
        SELECT id FROM teachers
        WHERE school_id = :school_id
          AND (user_id = :user_id OR lower(email::text) = lower(:email))
        ORDER BY (user_id = :user_id) DESC NULLS LAST
        LIMIT 1
    """), {"school_id": school_id, "user_id": user_id, "email": email}).scalar_one_or_none()
    return user_id, teacher_id


def _current_year(db: Session, school_id):
    return db.execute(text("""
        SELECT id, name FROM academic_years
        WHERE school_id = :school_id
        ORDER BY is_current DESC, start_date DESC
        LIMIT 1
    """), {"school_id": school_id}).mappings().one_or_none()


def _teacher_can_manage_section(db: Session, school_id, section_id, year_id, teacher_id) -> bool:
    if teacher_id is None:
        return False
    assigned = db.execute(text("""
        SELECT 1
        FROM sections sec
        WHERE sec.school_id = :school_id
          AND sec.id = :section_id
          AND sec.academic_year_id = :year_id
          AND (
            sec.class_teacher_id = :teacher_id
            OR EXISTS (
                SELECT 1 FROM class_subjects cs
                WHERE cs.school_id = sec.school_id
                  AND cs.section_id = sec.id
                  AND cs.academic_year_id = sec.academic_year_id
                  AND cs.teacher_id = :teacher_id
            )
          )
    """), {
        "school_id": school_id,
        "section_id": section_id,
        "year_id": year_id,
        "teacher_id": teacher_id,
    }).scalar_one_or_none()
    return assigned is not None


def _managed_section(db: Session, current_user: dict, section_id: UUID):
    role = _require_manager_role(current_user)
    school_id = _school_id_for_user(db, current_user)
    section = db.execute(text("""
        SELECT sec.id, sec.academic_year_id, ay.name AS academic_year,
               c.name AS class_name, sec.name AS section_name
        FROM sections sec
        JOIN classes c ON c.school_id = sec.school_id AND c.id = sec.class_id
        JOIN academic_years ay ON ay.school_id = sec.school_id AND ay.id = sec.academic_year_id
        WHERE sec.school_id = :school_id AND sec.id = :section_id
    """), {"school_id": school_id, "section_id": section_id}).mappings().one_or_none()
    if section is None:
        raise HTTPException(status_code=404, detail="Class section not found.")

    _user_id, teacher_id = _user_and_teacher_ids(db, school_id, current_user)
    if not _is_admin(role) and not _teacher_can_manage_section(
        db, school_id, section_id, section["academic_year_id"], teacher_id
    ):
        raise HTTPException(status_code=403, detail="You can only manage attendance for your assigned sections.")
    return school_id, dict(section)


def _require_teacher_attendance_manager(current_user: dict) -> str:
    role = _role(current_user)
    if role != "front_office" and not _is_admin(role):
        raise HTTPException(
            status_code=403,
            detail="Only Front Office staff and administrators can manage teacher attendance.",
        )
    return role


@router.get("/teachers")
def get_teacher_attendance(
    attendance_date: date | None = None,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    _require_teacher_attendance_manager(current_user)
    selected_date = attendance_date or date.today()
    if selected_date > date.today():
        raise HTTPException(status_code=422, detail="Attendance cannot be viewed for a future date.")
    school_id = _school_id_for_user(db, current_user)
    teachers = [dict(row) for row in db.execute(text("""
        SELECT t.id AS teacher_id, t.employee_number,
               concat_ws(' ', t.first_name, t.last_name) AS name,
               t.designation, ta.status, ta.late_minutes, ta.remarks,
               ta.created_at AS attendance_time
        FROM teachers t
        LEFT JOIN teacher_attendance ta
          ON ta.school_id = t.school_id AND ta.teacher_id = t.id
         AND ta.attendance_date = :attendance_date
        WHERE t.school_id = :school_id AND t.status = 'ACTIVE'
        ORDER BY t.first_name, t.last_name
    """), {"school_id": school_id, "attendance_date": selected_date}).mappings().all()]
    return {"attendance_date": selected_date, "teachers": teachers}


@router.post("/teachers")
def save_teacher_attendance(
    payload: TeacherAttendanceBatchInput,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    role = _require_teacher_attendance_manager(current_user)
    if payload.attendance_date > date.today():
        raise HTTPException(status_code=422, detail="Attendance cannot be recorded for a future date.")
    school_id = _school_id_for_user(db, current_user)
    user_id, _teacher_id = _user_and_teacher_ids(db, school_id, current_user)
    teacher_ids = [record.teacher_id for record in payload.records]
    if role == "front_office":
        existing_teacher_ids = set(db.execute(
            text("""
                SELECT teacher_id FROM teacher_attendance
                WHERE school_id = :school_id
                  AND attendance_date = :attendance_date
                  AND teacher_id IN :teacher_ids
            """).bindparams(bindparam("teacher_ids", expanding=True)),
            {
                "school_id": school_id,
                "attendance_date": payload.attendance_date,
                "teacher_ids": teacher_ids,
            },
        ).scalars().all())
        if existing_teacher_ids:
            raise HTTPException(
                status_code=409,
                detail="Attendance has already been recorded for one or more teachers. Only an administrator can edit saved teacher attendance.",
            )
    active_ids = set(db.execute(
        text("""
            SELECT id FROM teachers
            WHERE school_id = :school_id AND status = 'ACTIVE' AND id IN :teacher_ids
        """).bindparams(bindparam("teacher_ids", expanding=True)),
        {"school_id": school_id, "teacher_ids": teacher_ids},
    ).scalars().all())
    if active_ids != set(teacher_ids):
        raise HTTPException(status_code=422, detail="One or more selected teachers are not active at this school.")

    saved_records = []
    try:
        for record in payload.records:
            saved_record = db.execute(text("""
                INSERT INTO teacher_attendance (
                    school_id, teacher_id, attendance_date, status, late_minutes, remarks, marked_by
                ) VALUES (
                    :school_id, :teacher_id, :attendance_date, :status, :late_minutes, :remarks, :marked_by
                )
                ON CONFLICT (school_id, teacher_id, attendance_date)
                DO UPDATE SET status = EXCLUDED.status,
                              late_minutes = EXCLUDED.late_minutes,
                              remarks = EXCLUDED.remarks,
                              marked_by = EXCLUDED.marked_by,
                              updated_at = now()
                RETURNING teacher_id, created_at
            """), {
                "school_id": school_id,
                "teacher_id": record.teacher_id,
                "attendance_date": payload.attendance_date,
                "status": record.status,
                "late_minutes": record.late_minutes,
                "remarks": record.remarks,
                "marked_by": user_id,
            }).mappings().one()
            saved_records.append({
                "teacher_id": str(saved_record["teacher_id"]),
                "attendance_time": saved_record["created_at"],
            })
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="Teacher attendance conflicts with existing data and could not be saved.")
    except Exception:
        db.rollback()
        raise

    return {
        "message": f"Attendance saved for {len(payload.records)} teacher(s).",
        "attendance_date": payload.attendance_date,
        "saved_count": len(payload.records),
        "records": saved_records,
    }


@router.get("/sections")
def list_attendance_sections(
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    role = _role(current_user)
    if not (_is_admin(role) or role in {"teacher", "back_office", "accountant"}):
        raise HTTPException(status_code=403, detail="Only administrators, teachers, or Back Office staff can view class sections.")
    school_id = _school_id_for_user(db, current_user)
    year = _current_year(db, school_id)
    if year is None:
        return {"academic_year": None, "sections": []}

    params = {"school_id": school_id, "year_id": year["id"]}
    teacher_filter = ""
    if role == "teacher":
        _user_id, teacher_id = _user_and_teacher_ids(db, school_id, current_user)
        if teacher_id is None:
            return {"academic_year": year["name"], "sections": [], "message": "No teacher profile is linked to this login."}
        params["teacher_id"] = teacher_id
        teacher_filter = """
            AND (
              sec.class_teacher_id = :teacher_id
              OR EXISTS (
                SELECT 1 FROM class_subjects cs
                WHERE cs.school_id = sec.school_id AND cs.section_id = sec.id
                  AND cs.academic_year_id = sec.academic_year_id
                  AND cs.teacher_id = :teacher_id
              )
            )
        """

    sections = [dict(row) for row in db.execute(text(f"""
        SELECT sec.id, c.name AS class_name, sec.name AS section_name,
               COUNT(DISTINCT se.student_id) AS student_count
        FROM sections sec
        JOIN classes c ON c.school_id = sec.school_id AND c.id = sec.class_id
        LEFT JOIN student_enrollments se
          ON se.school_id = sec.school_id AND se.section_id = sec.id
         AND se.academic_year_id = sec.academic_year_id AND se.status = 'ACTIVE'
        WHERE sec.school_id = :school_id AND sec.academic_year_id = :year_id
        {teacher_filter}
        GROUP BY sec.id, c.name, c.display_order, sec.name
        ORDER BY c.display_order NULLS LAST, c.name, sec.name
    """), params).mappings().all()]
    return {"academic_year": year["name"], "sections": sections}


@router.get("/sections/{section_id}")
def get_section_attendance(
    section_id: UUID,
    attendance_date: date | None = None,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    selected_date = attendance_date or date.today()
    school_id, section = _managed_section(db, current_user, section_id)
    students = [dict(row) for row in db.execute(text("""
        SELECT s.id AS student_id, s.admission_number,
               s.student_identifier AS student_code,
               concat_ws(' ', s.first_name, s.middle_name, s.last_name) AS name,
               se.roll_number, a.status, a.late_minutes, a.remarks,
               a.created_at AS attendance_time, a.late_marked_at,
               COALESCE(permission.approved_permissions, '[]'::json) AS approved_permissions,
               COALESCE(permission.approved_permission_minutes, 0) AS approved_permission_minutes
        FROM student_enrollments se
        JOIN students s ON s.school_id = se.school_id AND s.id = se.student_id
        LEFT JOIN attendance a
          ON a.school_id = se.school_id AND a.student_id = se.student_id
         AND a.attendance_date = :attendance_date
        LEFT JOIN LATERAL (
            SELECT COALESCE(
                       json_agg(json_build_object(
                           'request_type', tr.request_type,
                           'duration_minutes', tr.duration_minutes,
                           'reason', tr.reason,
                           'review_note', tr.review_note,
                           'approved_by', NULLIF(concat_ws(' ', reviewer.first_name, reviewer.last_name), ''),
                           'reviewed_at', tr.reviewed_at
                       ) ORDER BY tr.reviewed_at, tr.created_at),
                       '[]'::json
                   ) AS approved_permissions,
                   COALESCE(SUM(tr.duration_minutes), 0) AS approved_permission_minutes
            FROM attendance_timing_requests tr
            LEFT JOIN users reviewer ON reviewer.id = tr.reviewed_by
            WHERE tr.school_id = se.school_id
              AND tr.student_id = s.id
              AND tr.section_id = se.section_id
              AND tr.request_date = :attendance_date
              AND tr.status = 'APPROVED'
        ) permission ON TRUE
        WHERE se.school_id = :school_id AND se.section_id = :section_id
          AND se.academic_year_id = :year_id AND se.status = 'ACTIVE'
          AND s.status = 'ACTIVE'
        ORDER BY CASE
                     WHEN se.roll_number ~ '^[0-9]+$' THEN se.roll_number::numeric
                     ELSE NULL
                 END NULLS LAST,
                 s.first_name, s.last_name
    """), {
        "school_id": school_id,
        "section_id": section_id,
        "year_id": section["academic_year_id"],
        "attendance_date": selected_date,
    }).mappings().all()]
    return {"section": section, "attendance_date": selected_date, "students": students}


@router.delete("/sections/{section_id}/students/{student_id}")
def clear_student_attendance(
    section_id: UUID,
    student_id: UUID,
    attendance_date: date,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    if attendance_date > date.today():
        raise HTTPException(status_code=422, detail="Attendance cannot be cleared for a future date.")
    school_id, section = _managed_section(db, current_user, section_id)
    is_enrolled = db.execute(text("""
        SELECT 1 FROM student_enrollments
        WHERE school_id = :school_id AND student_id = :student_id
          AND section_id = :section_id AND academic_year_id = :year_id
          AND status = 'ACTIVE'
    """), {
        "school_id": school_id,
        "student_id": student_id,
        "section_id": section_id,
        "year_id": section["academic_year_id"],
    }).scalar_one_or_none()
    if is_enrolled is None:
        raise HTTPException(status_code=422, detail="The student is not actively enrolled in this section.")

    try:
        result = db.execute(text("""
            DELETE FROM attendance
            WHERE school_id = :school_id AND student_id = :student_id
              AND attendance_date = :attendance_date
        """), {
            "school_id": school_id,
            "student_id": student_id,
            "attendance_date": attendance_date,
        })
        db.commit()
    except Exception:
        db.rollback()
        raise

    return {
        "message": "Attendance mark cleared.",
        "attendance_date": attendance_date,
        "cleared": result.rowcount > 0,
    }


@router.post("/sections/{section_id}")
def save_section_attendance(
    section_id: UUID,
    payload: AttendanceBatchInput,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    if payload.attendance_date > date.today():
        raise HTTPException(status_code=422, detail="Attendance cannot be recorded for a future date.")
    school_id, section = _managed_section(db, current_user, section_id)
    user_id, _teacher_id = _user_and_teacher_ids(db, school_id, current_user)
    student_ids = [record.student_id for record in payload.records]
    enrolled_ids = set(db.execute(
        text("""
            SELECT student_id FROM student_enrollments
            WHERE school_id = :school_id AND section_id = :section_id
              AND academic_year_id = :year_id AND status = 'ACTIVE'
              AND student_id IN :student_ids
        """).bindparams(bindparam("student_ids", expanding=True)),
        {
            "school_id": school_id,
            "section_id": section_id,
            "year_id": section["academic_year_id"],
            "student_ids": student_ids,
        },
    ).scalars().all())
    if enrolled_ids != set(student_ids):
        raise HTTPException(status_code=422, detail="One or more selected students are not actively enrolled in this section.")

    try:
        for record in payload.records:
            db.execute(text("""
                INSERT INTO attendance (
                    school_id, student_id, academic_year_id, section_id,
                    attendance_date, status, late_minutes, late_marked_at, remarks, marked_by
                ) VALUES (
                    :school_id, :student_id, :year_id, :section_id,
                    :attendance_date, :status, :late_minutes,
                    CASE WHEN :status = 'LATE' THEN now() ELSE NULL END,
                    :remarks, :marked_by
                )
                ON CONFLICT (student_id, attendance_date)
                DO UPDATE SET
                    academic_year_id = EXCLUDED.academic_year_id,
                    section_id = EXCLUDED.section_id,
                    status = EXCLUDED.status,
                    late_minutes = EXCLUDED.late_minutes,
                    late_marked_at = CASE
                        WHEN EXCLUDED.status <> 'LATE' THEN NULL
                        WHEN attendance.status = 'LATE' THEN COALESCE(attendance.late_marked_at, now())
                        ELSE now()
                    END,
                    remarks = EXCLUDED.remarks,
                    marked_by = EXCLUDED.marked_by
            """), {
                "school_id": school_id,
                "student_id": record.student_id,
                "year_id": section["academic_year_id"],
                "section_id": section_id,
                "attendance_date": payload.attendance_date,
                "status": record.status,
                "late_minutes": record.late_minutes,
                "remarks": record.remarks,
                "marked_by": user_id,
            })
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="Attendance could not be saved because a record conflicts with existing data.")
    except Exception:
        db.rollback()
        raise

    return {
        "message": f"Attendance saved for {len(payload.records)} student(s).",
        "attendance_date": payload.attendance_date,
        "saved_count": len(payload.records),
    }


@router.get("/me")
def get_my_attendance(
    from_date: date | None = None,
    to_date: date | None = None,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    if _role(current_user) != "student":
        raise HTTPException(status_code=403, detail="This attendance history is available to student accounts only.")

    school_id = _school_id_for_user(db, current_user)
    email = str(current_user.get("sub", "")).strip()
    user = db.execute(text("""
        SELECT id FROM users WHERE lower(email::text) = lower(:email) LIMIT 1
    """), {"email": email}).scalar_one_or_none()
    if user is None:
        raise HTTPException(status_code=401, detail="The signed-in account could not be resolved.")
    student = db.execute(text("""
        SELECT id FROM students
        WHERE school_id = :school_id
          AND (user_id = :user_id OR lower(email::text) = lower(:email))
        ORDER BY (user_id = :user_id) DESC NULLS LAST
        LIMIT 1
    """), {"school_id": school_id, "user_id": user, "email": email}).scalar_one_or_none()
    if student is None:
        raise HTTPException(status_code=404, detail="No student profile is linked to this login.")

    end_date = to_date or date.today()
    start_date = from_date or (end_date - timedelta(days=29))
    if start_date > end_date:
        raise HTTPException(status_code=422, detail="The start date must be on or before the end date.")
    if end_date > date.today():
        raise HTTPException(status_code=422, detail="The end date cannot be in the future.")
    if (end_date - start_date).days > 366:
        raise HTTPException(status_code=422, detail="Choose a date range of one year or less.")

    params = {
        "school_id": school_id,
        "student_id": student,
        "from_date": start_date,
        "to_date": end_date,
    }
    summary = dict(db.execute(text("""
        SELECT COUNT(*) AS recorded,
               COUNT(*) FILTER (WHERE status = 'PRESENT') AS present,
               COUNT(*) FILTER (WHERE status = 'LATE') AS late,
               COUNT(*) FILTER (WHERE status = 'HALF_DAY') AS half_day,
               COUNT(*) FILTER (WHERE status = 'ABSENT') AS absent,
               COUNT(*) FILTER (WHERE status = 'EXCUSED') AS excused
        FROM attendance
        WHERE school_id = :school_id AND student_id = :student_id
          AND attendance_date BETWEEN :from_date AND :to_date
    """), params).mappings().one())
    records = [dict(row) for row in db.execute(text("""
        SELECT a.attendance_date, a.status, a.late_minutes, a.remarks,
               a.created_at AS attendance_time,
               c.name AS class_name, sec.name AS section_name
        FROM attendance a
        LEFT JOIN sections sec ON sec.school_id = a.school_id AND sec.id = a.section_id
        LEFT JOIN classes c ON c.school_id = sec.school_id AND c.id = sec.class_id
        WHERE a.school_id = :school_id AND a.student_id = :student_id
          AND a.attendance_date BETWEEN :from_date AND :to_date
        ORDER BY a.attendance_date DESC
        LIMIT 400
    """), params).mappings().all()]
    attended = int(summary["present"] or 0) + int(summary["late"] or 0) + int(summary["half_day"] or 0) * 0.5
    recorded = int(summary["recorded"] or 0)
    return {
        "from_date": start_date,
        "to_date": end_date,
        "summary": {key: int(value or 0) for key, value in summary.items()} | {
            "attendance_rate": round(attended / recorded * 100, 1) if recorded else None
        },
        "records": records,
    }
