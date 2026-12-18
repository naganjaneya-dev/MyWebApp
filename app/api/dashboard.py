from datetime import date, datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.dependencies import get_current_user
from app.api.students import _school_id_for_user
from app.schemas.dashboard import DashboardSummary


router = APIRouter(
    prefix="/dashboard",
    tags=["Dashboard"],
)


def _one(db: Session, query: str, params: dict | None = None) -> dict:
    return dict(db.execute(text(query), params or {}).mappings().one())


def _academic_dashboard_metrics(db: Session, school_id, academic_year_id) -> dict:
    """Return dashboard-ready totals and per-class values for the current year."""
    empty = {
        "classes": 0,
        "sections": 0,
        "subjects": 0,
        "teaching_assignments": 0,
        "exams": 0,
        "scheduled_exam_subjects": 0,
        "timetable_entries": 0,
        "class_breakdown": [],
    }
    if academic_year_id is None:
        return empty

    params = {"school_id": school_id, "year_id": academic_year_id}
    rows = [dict(row) for row in db.execute(text("""
        SELECT
            c.name AS class_name,
            COALESCE(section_totals.sections, 0) AS sections,
            COALESCE(student_totals.students, 0) AS students,
            COALESCE(assignment_totals.subjects, 0) AS subjects,
            COALESCE(assignment_totals.teaching_assignments, 0) AS teaching_assignments,
            COALESCE(exam_totals.scheduled_exam_subjects, 0) AS scheduled_exam_subjects
        FROM classes c
        LEFT JOIN LATERAL (
            SELECT COUNT(*) AS sections
            FROM sections sec
            WHERE sec.school_id = c.school_id
              AND sec.class_id = c.id
              AND sec.academic_year_id = :year_id
        ) section_totals ON TRUE
        LEFT JOIN LATERAL (
            SELECT COUNT(*) FILTER (WHERE se.status = 'ACTIVE') AS students
            FROM student_enrollments se
            JOIN sections sec
              ON sec.school_id = se.school_id AND sec.id = se.section_id
            WHERE se.school_id = c.school_id
              AND sec.class_id = c.id
              AND se.academic_year_id = :year_id
        ) student_totals ON TRUE
        LEFT JOIN LATERAL (
            SELECT
                COUNT(DISTINCT cs.subject_id) AS subjects,
                COUNT(*) AS teaching_assignments
            FROM class_subjects cs
            JOIN sections sec
              ON sec.school_id = cs.school_id AND sec.id = cs.section_id
            WHERE cs.school_id = c.school_id
              AND sec.class_id = c.id
              AND cs.academic_year_id = :year_id
        ) assignment_totals ON TRUE
        LEFT JOIN LATERAL (
            SELECT COUNT(*) AS scheduled_exam_subjects
            FROM exam_subjects es
            JOIN exams e
              ON e.school_id = es.school_id AND e.id = es.exam_id
            JOIN sections sec
              ON sec.school_id = es.school_id AND sec.id = es.section_id
            WHERE es.school_id = c.school_id
              AND sec.class_id = c.id
              AND e.academic_year_id = :year_id
        ) exam_totals ON TRUE
        WHERE c.school_id = :school_id
        ORDER BY c.display_order NULLS LAST, c.name
    """), params).mappings().all()]

    totals = _one(db, """
        SELECT
            COUNT(*) AS subjects,
            (SELECT COUNT(*) FROM exams
             WHERE school_id = :school_id AND academic_year_id = :year_id) AS exams,
            (SELECT COUNT(*) FROM timetable_entries
             WHERE school_id = :school_id AND academic_year_id = :year_id) AS timetable_entries
        FROM subjects
        WHERE school_id = :school_id
    """, params)

    class_breakdown = [
        {
            "class_name": str(row["class_name"]),
            "sections": int(row["sections"] or 0),
            "students": int(row["students"] or 0),
            "subjects": int(row["subjects"] or 0),
            "teaching_assignments": int(row["teaching_assignments"] or 0),
            "scheduled_exam_subjects": int(row["scheduled_exam_subjects"] or 0),
        }
        for row in rows
    ]
    return {
        "classes": len(class_breakdown),
        "sections": sum(item["sections"] for item in class_breakdown),
        "subjects": int(totals["subjects"] or 0),
        "teaching_assignments": sum(item["teaching_assignments"] for item in class_breakdown),
        "exams": int(totals["exams"] or 0),
        "scheduled_exam_subjects": sum(item["scheduled_exam_subjects"] for item in class_breakdown),
        "timetable_entries": int(totals["timetable_entries"] or 0),
        "class_breakdown": class_breakdown,
    }


def _attendance_trend(db: Session, school_id) -> dict:
    rows = db.execute(text("""
        WITH bounds AS (
            SELECT date_trunc('week', CURRENT_DATE)::date AS this_monday
        ), days AS (
            SELECT generated_day::date AS attendance_date,
                   CASE WHEN generated_day < bounds.this_monday THEN 'last_week' ELSE 'this_week' END AS week_scope
            FROM bounds
            CROSS JOIN LATERAL generate_series(
                bounds.this_monday - INTERVAL '7 days',
                bounds.this_monday + INTERVAL '5 days',
                INTERVAL '1 day'
            ) AS series(generated_day)
            WHERE EXTRACT(ISODOW FROM generated_day) <= 6
        )
        SELECT days.attendance_date, days.week_scope,
               COUNT(a.id) AS recorded,
               COUNT(a.id) FILTER (WHERE a.status = 'PRESENT') AS present,
               COUNT(a.id) FILTER (WHERE a.status = 'LATE') AS late,
               COUNT(a.id) FILTER (WHERE a.status = 'HALF_DAY') AS half_day
        FROM days
        LEFT JOIN attendance a
          ON a.school_id = :school_id AND a.attendance_date = days.attendance_date
        GROUP BY days.attendance_date, days.week_scope
        ORDER BY days.attendance_date
    """), {"school_id": school_id}).mappings().all()

    weeks = {"this_week": [], "last_week": []}
    for row in rows:
        recorded = int(row["recorded"] or 0)
        present = int(row["present"] or 0)
        late = int(row["late"] or 0)
        half_day = int(row["half_day"] or 0)
        attended = present + late + half_day * 0.5
        weeks[row["week_scope"]].append({
            "attendance_date": row["attendance_date"],
            "recorded": recorded,
            "present": present,
            "late": late,
            "half_day": half_day,
            "attendance_rate": round(attended / recorded * 100, 1) if recorded else None,
        })
    return weeks


def _homework_pulse(db: Session, school_id, academic_year_id) -> dict:
    if academic_year_id is None:
        return {
            "active_sections": 0,
            "sections_with_homework": 0,
            "assignments_this_week": 0,
            "coverage_rate": None,
        }

    row = _one(db, """
        SELECT COUNT(*) AS active_sections,
               COUNT(*) FILTER (WHERE weekly.assignments > 0) AS sections_with_homework,
               COALESCE(SUM(weekly.assignments), 0) AS assignments_this_week
        FROM sections sec
        LEFT JOIN LATERAL (
            SELECT (
                (SELECT COUNT(*) FROM assignments a
                 WHERE a.school_id = sec.school_id AND a.section_id = sec.id
                   AND a.assigned_date BETWEEN CURRENT_DATE - INTERVAL '6 days' AND CURRENT_DATE)
                +
                (SELECT COUNT(*) FROM homework_assignments h
                 WHERE h.school_id = sec.school_id AND h.section_id = sec.id
                   AND h.academic_year_id = sec.academic_year_id
                   AND h.assigned_date BETWEEN CURRENT_DATE - INTERVAL '6 days' AND CURRENT_DATE)
            ) AS assignments
        ) weekly ON TRUE
        WHERE sec.school_id = :school_id AND sec.academic_year_id = :year_id
    """, {"school_id": school_id, "year_id": academic_year_id})
    active_sections = int(row["active_sections"] or 0)
    sections_with_homework = int(row["sections_with_homework"] or 0)
    return {
        "active_sections": active_sections,
        "sections_with_homework": sections_with_homework,
        "assignments_this_week": int(row["assignments_this_week"] or 0),
        "coverage_rate": round(sections_with_homework / active_sections * 100, 1) if active_sections else None,
    }


def _principal_dashboard_metrics(db: Session, school_id, academic_year_id) -> dict:
    empty_fees = {
        "amount_due": 0,
        "amount_collected": 0,
        "collection_rate": None,
        "overdue_invoices": 0,
        "overdue_balance": 0,
    }
    fees = empty_fees
    if academic_year_id is not None:
        fee_totals = _one(db, """
            SELECT COALESCE(SUM(sf.amount_due), 0) AS amount_due,
                   COALESCE(SUM(LEAST(sf.amount_paid, sf.amount_due)), 0) AS amount_collected,
                   COUNT(*) FILTER (
                       WHERE fs.due_date < CURRENT_DATE
                         AND sf.amount_due > sf.amount_paid
                         AND sf.status NOT IN ('WAIVED', 'CANCELLED')
                   ) AS overdue_invoices,
                   COALESCE(SUM(GREATEST(sf.amount_due - sf.amount_paid, 0)) FILTER (
                       WHERE fs.due_date < CURRENT_DATE
                         AND sf.amount_due > sf.amount_paid
                         AND sf.status NOT IN ('WAIVED', 'CANCELLED')
                   ), 0) AS overdue_balance
            FROM student_fees sf
            JOIN fee_structures fs
              ON fs.id = sf.fee_structure_id AND fs.school_id = sf.school_id
            WHERE sf.school_id = :school_id AND fs.academic_year_id = :year_id
              AND sf.status NOT IN ('WAIVED', 'CANCELLED')
        """, {"school_id": school_id, "year_id": academic_year_id})
        amount_due = fee_totals["amount_due"] or 0
        amount_collected = fee_totals["amount_collected"] or 0
        fees = {
            "amount_due": amount_due,
            "amount_collected": amount_collected,
            "collection_rate": round(float(amount_collected / amount_due) * 100, 1) if amount_due else None,
            "overdue_invoices": int(fee_totals["overdue_invoices"] or 0),
            "overdue_balance": fee_totals["overdue_balance"] or 0,
        }

    absence_count = int(_one(db, """
        SELECT COUNT(*) AS total
        FROM (
            SELECT a.student_id
            FROM attendance a
            JOIN students s ON s.school_id = a.school_id AND s.id = a.student_id
            WHERE a.school_id = :school_id
              AND s.status = 'ACTIVE'
              AND a.attendance_date BETWEEN CURRENT_DATE - INTERVAL '6 days' AND CURRENT_DATE
              AND a.status = 'ABSENT'
              AND NULLIF(BTRIM(a.remarks), '') IS NULL
            GROUP BY a.student_id
            HAVING COUNT(DISTINCT a.attendance_date) >= 3
        ) unexplained_absences
    """, {"school_id": school_id})["total"] or 0)
    absence_rows = [dict(row) for row in db.execute(text("""
        SELECT a.student_id::text AS student_id,
               concat_ws(' ', s.first_name, s.middle_name, s.last_name) AS student_name,
               c.name AS class_name, sec.name AS section_name,
               concat_ws(' ', teacher.first_name, teacher.last_name) AS class_teacher_name,
               COUNT(DISTINCT a.attendance_date) AS absent_days
        FROM attendance a
        JOIN students s ON s.school_id = a.school_id AND s.id = a.student_id
        LEFT JOIN LATERAL (
            SELECT se.section_id
            FROM student_enrollments se
            LEFT JOIN academic_years ay ON ay.school_id = se.school_id AND ay.id = se.academic_year_id
            WHERE se.school_id = s.school_id AND se.student_id = s.id AND se.status = 'ACTIVE'
            ORDER BY COALESCE(ay.is_current, FALSE) DESC, ay.start_date DESC NULLS LAST,
                     se.enrollment_date DESC, se.created_at DESC
            LIMIT 1
        ) enrollment ON TRUE
        LEFT JOIN sections sec ON sec.school_id = s.school_id AND sec.id = enrollment.section_id
        LEFT JOIN classes c ON c.school_id = sec.school_id AND c.id = sec.class_id
        LEFT JOIN teachers teacher ON teacher.school_id = sec.school_id AND teacher.id = sec.class_teacher_id
        WHERE a.school_id = :school_id
          AND s.status = 'ACTIVE'
          AND a.attendance_date BETWEEN CURRENT_DATE - INTERVAL '6 days' AND CURRENT_DATE
          AND a.status = 'ABSENT'
          AND NULLIF(BTRIM(a.remarks), '') IS NULL
        GROUP BY a.student_id, s.first_name, s.middle_name, s.last_name,
                 c.name, sec.name, teacher.first_name, teacher.last_name
        HAVING COUNT(DISTINCT a.attendance_date) >= 3
        ORDER BY absent_days DESC, s.first_name, s.last_name
        LIMIT 4
    """), {"school_id": school_id}).mappings().all()]

    fee_rows = []
    if academic_year_id is not None:
        fee_rows = [dict(row) for row in db.execute(text("""
            SELECT sf.id::text AS invoice_id,
                   concat_ws(' ', s.first_name, s.middle_name, s.last_name) AS student_name,
                   ft.name AS fee_title,
                   fs.due_date,
                   sf.amount_paid,
                   GREATEST(sf.amount_due - sf.amount_paid, 0) AS amount
            FROM student_fees sf
            JOIN students s ON s.school_id = sf.school_id AND s.id = sf.student_id
            JOIN fee_structures fs ON fs.school_id = sf.school_id AND fs.id = sf.fee_structure_id
            JOIN fee_types ft ON ft.school_id = fs.school_id AND ft.id = fs.fee_type_id
            WHERE sf.school_id = :school_id AND fs.academic_year_id = :year_id
              AND fs.due_date < CURRENT_DATE
              AND sf.amount_due > sf.amount_paid
              AND sf.status NOT IN ('WAIVED', 'CANCELLED')
            ORDER BY fs.due_date, s.first_name, s.last_name
            LIMIT 4
        """), {"school_id": school_id, "year_id": academic_year_id}).mappings().all()]

    homework_gap_count = 0
    homework_gap_rows = []
    if academic_year_id is not None:
        homework_gap_count = int(_one(db, """
            SELECT COUNT(*) AS total
            FROM (
                SELECT DISTINCT sec.id, cs.subject_id
                FROM class_subjects cs
                JOIN sections sec
                  ON sec.school_id = cs.school_id AND sec.id = cs.section_id
                WHERE cs.school_id = :school_id
                  AND cs.academic_year_id = :year_id
                  AND EXISTS (
                      SELECT 1 FROM assignments prior
                      WHERE prior.school_id = cs.school_id
                        AND prior.section_id = cs.section_id
                        AND prior.subject_id = cs.subject_id
                        AND prior.assigned_date BETWEEN CURRENT_DATE - INTERVAL '13 days'
                                                    AND CURRENT_DATE - INTERVAL '7 days'
                  )
                  AND NOT EXISTS (
                      SELECT 1 FROM assignments recent
                      WHERE recent.school_id = cs.school_id
                        AND recent.section_id = cs.section_id
                        AND recent.subject_id = cs.subject_id
                        AND recent.assigned_date BETWEEN CURRENT_DATE - INTERVAL '6 days' AND CURRENT_DATE
                  )
            ) sections_without_update
        """, {"school_id": school_id, "year_id": academic_year_id})["total"] or 0)
        homework_gap_rows = [dict(row) for row in db.execute(text("""
            SELECT DISTINCT ON (sec.id, cs.subject_id)
                   sec.id::text AS section_id, sub.name AS subject_name,
                   c.name AS class_name, sec.name AS section_name,
                   COALESCE(NULLIF(concat_ws(' ', teacher.first_name, teacher.last_name), ''),
                            NULLIF(concat_ws(' ', class_teacher.first_name, class_teacher.last_name), '')) AS owner_name
            FROM class_subjects cs
            JOIN sections sec
              ON sec.school_id = cs.school_id AND sec.id = cs.section_id
            JOIN classes c ON c.school_id = sec.school_id AND c.id = sec.class_id
            JOIN subjects sub ON sub.school_id = cs.school_id AND sub.id = cs.subject_id
            LEFT JOIN teachers teacher ON teacher.school_id = cs.school_id AND teacher.id = cs.teacher_id
            LEFT JOIN teachers class_teacher ON class_teacher.school_id = sec.school_id AND class_teacher.id = sec.class_teacher_id
            WHERE cs.school_id = :school_id AND cs.academic_year_id = :year_id
              AND EXISTS (
                  SELECT 1 FROM assignments prior
                  WHERE prior.school_id = cs.school_id
                    AND prior.section_id = cs.section_id
                    AND prior.subject_id = cs.subject_id
                    AND prior.assigned_date BETWEEN CURRENT_DATE - INTERVAL '13 days'
                                                AND CURRENT_DATE - INTERVAL '7 days'
              )
              AND NOT EXISTS (
                  SELECT 1 FROM assignments recent
                  WHERE recent.school_id = cs.school_id
                    AND recent.section_id = cs.section_id
                    AND recent.subject_id = cs.subject_id
                    AND recent.assigned_date BETWEEN CURRENT_DATE - INTERVAL '6 days' AND CURRENT_DATE
              )
            ORDER BY sec.id, cs.subject_id, (cs.teacher_id = sec.class_teacher_id) DESC
            LIMIT 4
        """), {"school_id": school_id, "year_id": academic_year_id}).mappings().all()]

    leave_totals = _one(db, """
        SELECT
            (SELECT COUNT(*) FROM student_leave_requests
             WHERE school_id = :school_id AND status = 'PENDING')
          + (SELECT COUNT(*) FROM teacher_leave_requests
             WHERE school_id = :school_id AND status = 'PENDING') AS total
    """, {"school_id": school_id})
    leave_rows = [dict(row) for row in db.execute(text("""
        SELECT lr.id::text AS request_id,
               concat_ws(' ', s.first_name, s.middle_name, s.last_name) AS person_name,
               'Student' AS person_type, lr.from_date, lr.to_date, lr.created_at
        FROM student_leave_requests lr
        JOIN students s ON s.school_id = lr.school_id AND s.id = lr.student_id
        WHERE lr.school_id = :school_id AND lr.status = 'PENDING'
        UNION ALL
        SELECT lr.id::text AS request_id,
               concat_ws(' ', t.first_name, t.last_name) AS person_name,
               'Teacher' AS person_type, lr.from_date, lr.to_date, lr.created_at
        FROM teacher_leave_requests lr
        JOIN teachers t ON t.school_id = lr.school_id AND t.id = lr.teacher_id
        WHERE lr.school_id = :school_id AND lr.status = 'PENDING'
        ORDER BY created_at DESC
        LIMIT 4
    """), {"school_id": school_id}).mappings().all()]

    exceptions = [
        {
            "id": f"attendance:{row['student_id']}",
            "kind": "attendance",
            "title": f"{row['student_name']} absent {int(row['absent_days'])} days without a reason",
            "detail": " · ".join(value for value in (row["class_name"], row["section_name"]) if value) or "Class assignment unavailable",
            "owner": row["class_teacher_name"] or "Class teacher",
            "status": "Open",
            "href": "/attendance",
        }
        for row in absence_rows
    ]
    exceptions.extend({
        "id": f"fee:{row['invoice_id']}",
        "kind": "fee",
        "title": f"Fee follow-up · {row['student_name']}",
        "detail": row["fee_title"],
        "owner": "Accounts",
        "status": "In progress" if row["amount_paid"] > 0 else "Open",
        "amount": row["amount"],
        "due_date": row["due_date"],
    } for row in fee_rows)
    exceptions.extend({
        "id": f"homework:{row['section_id']}:{row['subject_name']}",
        "kind": "homework",
        "title": f"Homework not updated · {row['class_name']} {row['section_name']} {row['subject_name']}",
        "detail": "No assignment posted in the last 7 days",
        "owner": row["owner_name"] or "Subject teacher",
        "status": "Open",
        "href": "/academics",
    } for row in homework_gap_rows)
    exceptions.extend({
        "id": f"leave:{row['request_id']}",
        "kind": "leave",
        "title": f"{row['person_type']} leave request · {row['person_name']}",
        "detail": f"{row['from_date']} to {row['to_date']}",
        "owner": "Principal",
        "status": "Open",
        "href": "/leave-requests",
    } for row in leave_rows)

    return {
        "school_name": db.execute(text("SELECT name FROM schools WHERE id = :school_id"), {"school_id": school_id}).scalar_one_or_none() or "School",
        "attendance_trend": _attendance_trend(db, school_id),
        "fees": fees,
        "homework": _homework_pulse(db, school_id, academic_year_id),
        "open_exceptions": absence_count + int(fees["overdue_invoices"] or 0) + homework_gap_count + int(leave_totals["total"] or 0),
        "exceptions": exceptions[:8],
    }


@router.get("/summary", response_model=DashboardSummary)
def get_dashboard_summary(
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    """Return school-scoped administrative dashboard figures."""
    if str(current_user.get("role", "")).strip().lower() != "admin":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="This dashboard is for administrators.")
    school_id = _school_id_for_user(db, current_user)
    params = {"school_id": school_id}
    students = _one(db, """
        SELECT
            COUNT(*) AS total,
            COUNT(*) FILTER (WHERE status = 'ACTIVE') AS active,
            COUNT(*) FILTER (WHERE status = 'INACTIVE') AS inactive,
            COUNT(*) FILTER (WHERE status = 'TRANSFERRED') AS transferred,
            COUNT(*) FILTER (WHERE status = 'WITHDRAWN') AS withdrawn,
            COUNT(*) FILTER (
                WHERE created_at >= date_trunc('month', CURRENT_DATE)
            ) AS added_this_month,
            COUNT(*) FILTER (
                WHERE created_at >= date_trunc('month', CURRENT_DATE) - INTERVAL '1 month'
                  AND created_at < date_trunc('month', CURRENT_DATE)
            ) AS added_last_month
        FROM students
        WHERE school_id = :school_id
    """, params)
    teachers = _one(db, """
        SELECT
            COUNT(*) AS total,
            COUNT(*) FILTER (WHERE status = 'ACTIVE') AS active,
            COUNT(*) FILTER (WHERE status = 'INACTIVE') AS inactive,
            COUNT(*) FILTER (WHERE status = 'ON_LEAVE') AS on_leave,
            COUNT(*) FILTER (WHERE status = 'LEFT') AS left,
            COUNT(*) FILTER (
                WHERE created_at >= date_trunc('month', CURRENT_DATE)
            ) AS added_this_month,
            COUNT(*) FILTER (
                WHERE created_at >= date_trunc('month', CURRENT_DATE) - INTERVAL '1 month'
                  AND created_at < date_trunc('month', CURRENT_DATE)
            ) AS added_last_month
        FROM teachers
        WHERE school_id = :school_id
    """, params)
    attendance = _one(db, """
        SELECT
            COUNT(*) AS recorded,
            COUNT(*) FILTER (WHERE status = 'PRESENT') AS present,
            COUNT(*) FILTER (WHERE status = 'LATE') AS late,
            COUNT(*) FILTER (WHERE status = 'HALF_DAY') AS half_day,
            COUNT(*) FILTER (WHERE status = 'ABSENT') AS absent,
            COUNT(*) FILTER (WHERE status = 'EXCUSED') AS excused
        FROM attendance
        WHERE school_id = :school_id AND attendance_date = CURRENT_DATE
    """, params)
    teacher_attendance = _one(db, """
        SELECT
            (SELECT COUNT(*) FROM teachers
             WHERE school_id = :school_id AND status = 'ACTIVE') AS active_teachers,
            COUNT(*) AS recorded,
            COUNT(*) FILTER (WHERE status IN ('PRESENT', 'LATE', 'ABSENT')) AS eligible,
            COUNT(*) FILTER (WHERE status = 'PRESENT') AS present,
            COUNT(*) FILTER (WHERE status = 'LATE') AS late,
            COUNT(*) FILTER (WHERE status = 'ABSENT') AS absent,
            COUNT(*) FILTER (WHERE status = 'ON_LEAVE') AS on_leave,
            GREATEST(
                (SELECT COUNT(*) FROM teachers
                 WHERE school_id = :school_id AND status = 'ACTIVE') - COUNT(*),
                0
            ) AS not_marked
        FROM teacher_attendance
        WHERE school_id = :school_id AND attendance_date = CURRENT_DATE
    """, params)
    identity = db.execute(text("""
        SELECT concat_ws(' ', first_name, last_name) AS display_name
        FROM users
        WHERE lower(email::text) = lower(:email)
        LIMIT 1
    """), {"email": current_user.get("sub", "")}).scalar_one_or_none()
    active_academic_year = db.execute(text("""
        SELECT id, name FROM academic_years
        WHERE school_id = :school_id
        ORDER BY is_current DESC, start_date DESC
        LIMIT 1
    """), params).mappings().one_or_none()
    academic_year = active_academic_year["name"] if active_academic_year else None
    academics = _academic_dashboard_metrics(
        db,
        school_id,
        active_academic_year["id"] if active_academic_year else None,
    )
    principal_metrics = _principal_dashboard_metrics(
        db,
        school_id,
        active_academic_year["id"] if active_academic_year else None,
    )

    recorded = int(attendance["recorded"] or 0)
    attended_equivalents = (
        int(attendance["present"] or 0)
        + int(attendance["late"] or 0)
        + (int(attendance["half_day"] or 0) * 0.5)
    )

    return {
        "generated_at": datetime.now(timezone.utc),
        "display_name": identity or "Principal",
        "school_name": principal_metrics["school_name"],
        "academic_year": academic_year,
        "students": {key: int(value or 0) for key, value in students.items()},
        "teachers": {key: int(value or 0) for key, value in teachers.items()},
        "attendance": {
            "attendance_date": date.today(),
            "recorded": recorded,
            "present": int(attendance["present"] or 0),
            "late": int(attendance["late"] or 0),
            "half_day": int(attendance["half_day"] or 0),
            "absent": int(attendance["absent"] or 0),
            "excused": int(attendance["excused"] or 0),
            "attendance_rate": round((attended_equivalents / recorded) * 100, 1) if recorded else None,
        },
        "teacher_attendance": {
            "attendance_date": date.today(),
            "active_teachers": int(teacher_attendance["active_teachers"] or 0),
            "recorded": int(teacher_attendance["recorded"] or 0),
            "eligible": int(teacher_attendance["eligible"] or 0),
            "present": int(teacher_attendance["present"] or 0),
            "late": int(teacher_attendance["late"] or 0),
            "absent": int(teacher_attendance["absent"] or 0),
            "on_leave": int(teacher_attendance["on_leave"] or 0),
            "not_marked": int(teacher_attendance["not_marked"] or 0),
            "attendance_rate": round(
                ((int(teacher_attendance["present"] or 0) + int(teacher_attendance["late"] or 0))
                 / int(teacher_attendance["eligible"])) * 100,
                1,
            ) if teacher_attendance["eligible"] else None,
        },
        "academics": academics,
        "attendance_trend": principal_metrics["attendance_trend"],
        "fees": principal_metrics["fees"],
        "homework": principal_metrics["homework"],
        "open_exceptions": principal_metrics["open_exceptions"],
        "exceptions": principal_metrics["exceptions"],
    }


def _active_year(db: Session, school_id) -> dict | None:
    row = db.execute(text("""
        SELECT id, name FROM academic_years
        WHERE school_id = :school_id
        ORDER BY is_current DESC, start_date DESC
        LIMIT 1
    """), {"school_id": school_id}).mappings().one_or_none()
    return dict(row) if row else None


def _profile_for_user(db: Session, table: str, school_id, user_id, email: str):
    if table not in {"teachers", "students", "parents"}:
        raise ValueError("Unexpected profile table")
    return db.execute(text(f"""
        SELECT id
        FROM {table}
        WHERE school_id = :school_id
          AND (user_id = :user_id OR lower(email::text) = lower(:email))
        ORDER BY (user_id = :user_id) DESC NULLS LAST
        LIMIT 1
    """), {"school_id": school_id, "user_id": user_id, "email": email}).scalar_one_or_none()


def _attendance_rate(row: dict) -> float | None:
    recorded = int(row.get("recorded", 0) or 0)
    if not recorded:
        return None
    attended = int(row.get("present", 0) or 0) + int(row.get("late", 0) or 0)
    attended += int(row.get("half_day", 0) or 0) * 0.5
    return round((attended / recorded) * 100, 1)


@router.get("/me")
def get_personal_dashboard(
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    """Return only records connected to the authenticated teacher/student/parent."""
    role = str(current_user.get("role", "")).strip().lower()
    if role not in {"teacher", "student", "parent"}:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="A personal dashboard is not available for this role.")

    email = str(current_user.get("sub", "")).strip()
    school_id = _school_id_for_user(db, current_user)
    user = db.execute(text("""
        SELECT id, concat_ws(' ', first_name, last_name) AS display_name
        FROM users
        WHERE lower(email::text) = lower(:email)
        LIMIT 1
    """), {"email": email}).mappings().one_or_none()
    if user is None:
        raise HTTPException(status_code=401, detail="The signed-in account could not be resolved.")

    display_name = user["display_name"] or email.split("@", 1)[0]
    year = _active_year(db, school_id)
    base = {
        "role": role,
        "display_name": display_name,
        "academic_year": year["name"] if year else None,
    }
    year_id = year["id"] if year else None

    if role == "teacher":
        teacher_id = _profile_for_user(db, "teachers", school_id, user["id"], email)
        sections = []
        schedule = []
        if teacher_id and year_id:
            sections = [dict(row) for row in db.execute(text("""
                SELECT sec.id, c.name AS class_name, sec.name AS section_name,
                       COUNT(DISTINCT se.student_id) FILTER (WHERE se.status = 'ACTIVE') AS students,
                       COUNT(DISTINCT a.student_id) FILTER (WHERE se.status = 'ACTIVE') AS attendance_marked
                FROM sections sec
                JOIN classes c ON c.school_id = sec.school_id AND c.id = sec.class_id
                LEFT JOIN student_enrollments se
                  ON se.school_id = sec.school_id AND se.section_id = sec.id
                 AND se.academic_year_id = sec.academic_year_id
                LEFT JOIN attendance a
                  ON a.school_id = sec.school_id AND a.section_id = sec.id
                 AND a.attendance_date = CURRENT_DATE
                WHERE sec.school_id = :school_id AND sec.academic_year_id = :year_id
                  AND (
                    sec.class_teacher_id = :teacher_id
                    OR EXISTS (
                        SELECT 1 FROM class_subjects cs
                        WHERE cs.school_id = sec.school_id AND cs.section_id = sec.id
                          AND cs.teacher_id = :teacher_id AND cs.academic_year_id = :year_id
                    )
                  )
                GROUP BY sec.id, c.name, c.display_order, sec.name
                ORDER BY c.display_order NULLS LAST, c.name, sec.name
            """), {"school_id": school_id, "year_id": year_id, "teacher_id": teacher_id}).mappings().all()]
            schedule = [dict(row) for row in db.execute(text("""
                SELECT te.day_of_week, sec.id::text AS section_id,
                       te.start_time::text AS start_time, te.end_time::text AS end_time,
                       te.room_number, c.name AS class_name, sec.name AS section_name,
                       sub.name AS subject_name
                FROM timetable_entries te
                JOIN sections sec ON sec.school_id = te.school_id AND sec.id = te.section_id
                JOIN classes c ON c.school_id = sec.school_id AND c.id = sec.class_id
                JOIN subjects sub ON sub.school_id = te.school_id AND sub.id = te.subject_id
                WHERE te.school_id = :school_id AND te.academic_year_id = :year_id
                  AND te.teacher_id = :teacher_id
                ORDER BY ((te.day_of_week - EXTRACT(ISODOW FROM CURRENT_DATE)::int + 7) % 7), te.start_time
                LIMIT 24
            """), {"school_id": school_id, "year_id": year_id, "teacher_id": teacher_id}).mappings().all()]
            teacher_exams = [dict(row) for row in db.execute(text("""
                SELECT DISTINCT e.name AS exam_name, sub.name AS subject_name,
                       es.exam_date, c.name AS class_name, sec.name AS section_name
                FROM exam_subjects es
                JOIN exams e ON e.school_id = es.school_id AND e.id = es.exam_id
                JOIN sections sec ON sec.school_id = es.school_id AND sec.id = es.section_id
                JOIN classes c ON c.school_id = sec.school_id AND c.id = sec.class_id
                JOIN subjects sub ON sub.school_id = es.school_id AND sub.id = es.subject_id
                WHERE es.school_id = :school_id AND e.academic_year_id = :year_id
                  AND es.exam_date >= CURRENT_DATE
                  AND (
                    sec.class_teacher_id = :teacher_id
                    OR EXISTS (
                        SELECT 1 FROM class_subjects cs
                        WHERE cs.school_id = es.school_id AND cs.section_id = es.section_id
                          AND cs.subject_id = es.subject_id AND cs.teacher_id = :teacher_id
                          AND cs.academic_year_id = :year_id
                    )
                  )
                ORDER BY es.exam_date, e.name, sub.name
                LIMIT 16
            """), {"school_id": school_id, "year_id": year_id, "teacher_id": teacher_id}).mappings().all()]
        else:
            teacher_exams = []

        subject_count = db.execute(text("""
            SELECT COUNT(DISTINCT subject_id) FROM class_subjects
            WHERE school_id = :school_id AND teacher_id = :teacher_id
              AND academic_year_id = :year_id
        """), {"school_id": school_id, "teacher_id": teacher_id, "year_id": year_id}).scalar_one() if teacher_id and year_id else 0
        student_count = sum(int(section["students"] or 0) for section in sections)
        attendance_pending = sum(max(int(section["students"] or 0) - int(section["attendance_marked"] or 0), 0) for section in sections)
        return {
            **base,
            "profile_linked": teacher_id is not None,
            "message": None if teacher_id else "No teacher profile is linked to this login. Ask an administrator to use the same email on your teacher record and account.",
            "metrics": [
                {"label": "Assigned classes", "value": len(sections), "format": "number", "detail": "Sections assigned this academic year"},
                {"label": "Students", "value": student_count, "format": "number", "detail": "Active learners in your assigned sections"},
                {"label": "Subjects", "value": int(subject_count or 0), "format": "number", "detail": "Subjects assigned to you"},
                {"label": "Attendance to mark", "value": attendance_pending, "format": "number", "detail": "Enrolled students without an attendance record today"},
            ],
            "sections": sections,
            "schedule": schedule,
            "upcoming_exams": teacher_exams,
            "attendance": [],
            "children": [],
            "fees": None,
        }

    if role == "student":
        student_id = _profile_for_user(db, "students", school_id, user["id"], email)
        profile = None
        attendance = {"recorded": 0, "present": 0, "late": 0, "half_day": 0, "absent": 0}
        attendance_rows = []
        subjects = []
        exams = []
        schedule = []
        homework = []
        if student_id:
            profile = db.execute(text("""
                SELECT s.id, s.admission_number, s.status,
                       concat_ws(' ', s.first_name, s.middle_name, s.last_name) AS name,
                       c.name || '-' || sec.name AS grade,
                       e.roll_number, e.section_id, e.academic_year_id
                FROM students s
                LEFT JOIN LATERAL (
                    SELECT se.section_id, se.academic_year_id, se.roll_number
                    FROM student_enrollments se
                    WHERE se.school_id = s.school_id AND se.student_id = s.id
                      AND se.status = 'ACTIVE'
                    ORDER BY (se.academic_year_id = :year_id) DESC NULLS LAST,
                             se.enrollment_date DESC, se.created_at DESC
                    LIMIT 1
                ) e ON TRUE
                LEFT JOIN sections sec ON sec.school_id = s.school_id AND sec.id = e.section_id
                LEFT JOIN classes c ON c.school_id = sec.school_id AND c.id = sec.class_id
                WHERE s.school_id = :school_id AND s.id = :student_id
            """), {"school_id": school_id, "student_id": student_id, "year_id": year_id}).mappings().one_or_none()
            if profile:
                profile = dict(profile)
                attendance = dict(db.execute(text("""
                    SELECT COUNT(*) AS recorded,
                           COUNT(*) FILTER (WHERE status = 'PRESENT') AS present,
                           COUNT(*) FILTER (WHERE status = 'LATE') AS late,
                           COUNT(*) FILTER (WHERE status = 'HALF_DAY') AS half_day,
                           COUNT(*) FILTER (WHERE status = 'ABSENT') AS absent
                    FROM attendance
                    WHERE school_id = :school_id AND student_id = :student_id
                      AND attendance_date >= CURRENT_DATE - INTERVAL '29 days'
                """), {"school_id": school_id, "student_id": student_id}).mappings().one())
                attendance_rows = [dict(row) for row in db.execute(text("""
                    SELECT attendance_date, status, remarks
                    FROM attendance
                    WHERE school_id = :school_id AND student_id = :student_id
                    ORDER BY attendance_date DESC
                    LIMIT 8
                """), {"school_id": school_id, "student_id": student_id}).mappings().all()]
                section_id = profile.get("section_id")
                selected_year = profile.get("academic_year_id") or year_id
                if section_id and selected_year:
                    homework = [dict(row) for row in db.execute(text("""
                        SELECT h.id, h.title, h.description, h.assigned_date,
                               h.created_at,
                               concat_ws(' ', teacher.first_name, teacher.last_name) AS teacher_name
                        FROM homework_assignments h
                        JOIN teachers teacher
                          ON teacher.school_id = h.school_id AND teacher.id = h.teacher_id
                        WHERE h.school_id = :school_id AND h.section_id = :section_id
                          AND h.academic_year_id = :year_id
                        ORDER BY h.assigned_date DESC, h.created_at DESC
                        LIMIT 30
                    """), {"school_id": school_id, "section_id": section_id, "year_id": selected_year}).mappings().all()]
                    subjects = [dict(row) for row in db.execute(text("""
                        SELECT sub.name, sub.code,
                               concat_ws(' ', t.first_name, t.last_name) AS teacher_name
                        FROM class_subjects cs
                        JOIN subjects sub ON sub.school_id = cs.school_id AND sub.id = cs.subject_id
                        LEFT JOIN teachers t ON t.school_id = cs.school_id AND t.id = cs.teacher_id
                        WHERE cs.school_id = :school_id AND cs.section_id = :section_id
                          AND cs.academic_year_id = :year_id
                        ORDER BY sub.name
                    """), {"school_id": school_id, "section_id": section_id, "year_id": selected_year}).mappings().all()]
                    exams = [dict(row) for row in db.execute(text("""
                        SELECT e.name AS exam_name, sub.name AS subject_name,
                               es.exam_date, es.max_marks, es.passing_marks
                        FROM exam_subjects es
                        JOIN exams e ON e.school_id = es.school_id AND e.id = es.exam_id
                        JOIN subjects sub ON sub.school_id = es.school_id AND sub.id = es.subject_id
                        WHERE es.school_id = :school_id AND es.section_id = :section_id
                          AND e.academic_year_id = :year_id AND es.exam_date >= CURRENT_DATE
                        ORDER BY es.exam_date, sub.name
                        LIMIT 12
                    """), {"school_id": school_id, "section_id": section_id, "year_id": selected_year}).mappings().all()]
                    schedule = [dict(row) for row in db.execute(text("""
                        SELECT te.day_of_week, te.start_time::text AS start_time,
                               te.end_time::text AS end_time, te.room_number,
                               sub.name AS subject_name,
                               concat_ws(' ', t.first_name, t.last_name) AS teacher_name
                        FROM timetable_entries te
                        JOIN subjects sub ON sub.school_id = te.school_id AND sub.id = te.subject_id
                        LEFT JOIN teachers t ON t.school_id = te.school_id AND t.id = te.teacher_id
                        WHERE te.school_id = :school_id AND te.section_id = :section_id
                          AND te.academic_year_id = :year_id
                        ORDER BY ((te.day_of_week - EXTRACT(ISODOW FROM CURRENT_DATE)::int + 7) % 7), te.start_time
                        LIMIT 24
                    """), {"school_id": school_id, "section_id": section_id, "year_id": selected_year}).mappings().all()]

        attendance_rate = _attendance_rate(attendance)
        return {
            **base,
            "profile_linked": student_id is not None,
            "message": None if student_id else "No student profile is linked to this login. Ask an administrator to use the same email on your student record and account.",
            "profile": profile,
            "metrics": [
                {"label": "Class", "value": profile.get("grade") or "Not assigned" if profile else "Not linked", "format": "text", "detail": profile.get("roll_number") and f"Roll number {profile['roll_number']}" if profile else "Student profile required"},
                {"label": "Attendance (30 days)", "value": attendance_rate, "format": "percent", "detail": f"{attendance['recorded']} records"},
                {"label": "Upcoming exam papers", "value": len(exams), "format": "number", "detail": "Scheduled for your current class"},
                {"label": "Subjects", "value": len(subjects), "format": "number", "detail": "Assigned for your current class"},
            ],
            "sections": [],
            "schedule": schedule,
            "upcoming_exams": exams,
            "attendance": attendance_rows,
            "children": [],
            "subjects": subjects,
            "homework": homework,
        }

    parent_id = _profile_for_user(db, "parents", school_id, user["id"], email)
    children = []
    upcoming_exams = []
    attendance_totals = {"recorded": 0, "present": 0, "late": 0, "half_day": 0}
    outstanding_balance = 0.0
    if parent_id:
        child_rows = db.execute(text("""
            SELECT s.id, s.admission_number, s.status,
                   concat_ws(' ', s.first_name, s.middle_name, s.last_name) AS name,
                   c.name || '-' || sec.name AS grade,
                   enrollment.academic_year_id, enrollment.academic_year_name,
                   enrollment.section_id
            FROM student_parents sp
            JOIN students s ON s.school_id = sp.school_id AND s.id = sp.student_id
            LEFT JOIN LATERAL (
                SELECT se.section_id, se.academic_year_id, ay.name AS academic_year_name
                FROM student_enrollments se
                LEFT JOIN academic_years ay
                  ON ay.school_id = se.school_id AND ay.id = se.academic_year_id
                WHERE se.school_id = s.school_id AND se.student_id = s.id AND se.status = 'ACTIVE'
                ORDER BY (se.academic_year_id = :year_id) DESC NULLS LAST,
                         se.enrollment_date DESC, se.created_at DESC
                LIMIT 1
            ) enrollment ON TRUE
            LEFT JOIN sections sec ON sec.school_id = s.school_id AND sec.id = enrollment.section_id
            LEFT JOIN classes c ON c.school_id = sec.school_id AND c.id = sec.class_id
            WHERE sp.school_id = :school_id AND sp.parent_id = :parent_id
            ORDER BY s.first_name, s.last_name
        """), {"school_id": school_id, "parent_id": parent_id, "year_id": year_id}).mappings().all()

        for child_row in child_rows:
            child = dict(child_row)
            attendance_summary = dict(db.execute(text("""
                SELECT COUNT(*) AS recorded,
                       COUNT(*) FILTER (WHERE status = 'PRESENT') AS present,
                       COUNT(*) FILTER (WHERE status = 'LATE') AS late,
                       COUNT(*) FILTER (WHERE status = 'HALF_DAY') AS half_day
                FROM attendance
                WHERE school_id = :school_id AND student_id = :student_id
                  AND attendance_date >= CURRENT_DATE - INTERVAL '29 days'
            """), {"school_id": school_id, "student_id": child["id"]}).mappings().one())
            child_year_id = child.get("academic_year_id") or year_id
            year_attendance = dict(db.execute(text("""
                SELECT COUNT(*) AS recorded,
                       COUNT(*) FILTER (WHERE status = 'PRESENT') AS present,
                       COUNT(*) FILTER (WHERE status = 'LATE') AS late,
                       COUNT(*) FILTER (WHERE status = 'HALF_DAY') AS half_day,
                       COUNT(*) FILTER (WHERE status = 'ABSENT') AS absent,
                       COUNT(*) FILTER (WHERE status = 'EXCUSED') AS excused
                FROM attendance
                WHERE school_id = :school_id AND student_id = :student_id
                  AND academic_year_id = :academic_year_id
                  AND attendance_date <= CURRENT_DATE
            """), {
                "school_id": school_id,
                "student_id": child["id"],
                "academic_year_id": child_year_id,
            }).mappings().one())
            child_fees = db.execute(text("""
                SELECT COALESCE(SUM(GREATEST(amount_due - amount_paid, 0)) FILTER (
                           WHERE status IN ('PENDING', 'PARTIAL', 'OVERDUE')
                       ), 0)
                FROM student_fees
                WHERE school_id = :school_id AND student_id = :student_id
            """), {"school_id": school_id, "student_id": child["id"]}).scalar_one()
            child_schedule = []
            if child.get("section_id") and child_year_id:
                child["homework"] = [dict(row) for row in db.execute(text("""
                    SELECT h.id, h.title, h.description, h.assigned_date,
                           h.created_at,
                           concat_ws(' ', teacher.first_name, teacher.last_name) AS teacher_name
                    FROM homework_assignments h
                    JOIN teachers teacher
                      ON teacher.school_id = h.school_id AND teacher.id = h.teacher_id
                    WHERE h.school_id = :school_id AND h.section_id = :section_id
                      AND h.academic_year_id = :year_id
                    ORDER BY h.assigned_date DESC, h.created_at DESC
                    LIMIT 30
                """), {
                    "school_id": school_id,
                    "section_id": child["section_id"],
                    "year_id": child_year_id,
                }).mappings().all()]
                child_schedule = [dict(row) for row in db.execute(text("""
                    SELECT te.day_of_week, te.start_time::text AS start_time,
                           te.end_time::text AS end_time, te.room_number,
                           sub.name AS subject_name,
                           concat_ws(' ', t.first_name, t.last_name) AS teacher_name
                    FROM timetable_entries te
                    JOIN subjects sub ON sub.school_id = te.school_id AND sub.id = te.subject_id
                    LEFT JOIN teachers t ON t.school_id = te.school_id AND t.id = te.teacher_id
                    WHERE te.school_id = :school_id AND te.section_id = :section_id
                      AND te.academic_year_id = :year_id
                    ORDER BY te.day_of_week, te.start_time
                    LIMIT 35
                """), {
                    "school_id": school_id,
                    "section_id": child["section_id"],
                    "year_id": child_year_id,
                }).mappings().all()]
            else:
                child["homework"] = []
            child["attendance_rate"] = _attendance_rate(attendance_summary)
            child["attendance_recorded"] = int(year_attendance["recorded"] or 0)
            child["attendance_academic_year"] = child.get("academic_year_name") or (year["name"] if year else None)
            child["attendance_present"] = int(year_attendance["present"] or 0)
            child["attendance_late"] = int(year_attendance["late"] or 0)
            child["attendance_half_day"] = int(year_attendance["half_day"] or 0)
            child["attendance_absent"] = int(year_attendance["absent"] or 0)
            child["attendance_excused"] = int(year_attendance["excused"] or 0)
            child["outstanding_balance"] = float(child_fees or 0)
            child["schedule"] = child_schedule
            children.append(child)
            outstanding_balance += child["outstanding_balance"]
            for field in attendance_totals:
                attendance_totals[field] += int(attendance_summary[field] or 0)

        upcoming_exams = [dict(row) for row in db.execute(text("""
            SELECT s.id AS student_id,
                   concat_ws(' ', s.first_name, s.last_name) AS student_name,
                   e.name AS exam_name, sub.name AS subject_name, es.exam_date
            FROM student_parents sp
            JOIN students s ON s.school_id = sp.school_id AND s.id = sp.student_id
            JOIN LATERAL (
                SELECT se.section_id, se.academic_year_id
                FROM student_enrollments se
                WHERE se.school_id = s.school_id AND se.student_id = s.id AND se.status = 'ACTIVE'
                ORDER BY (se.academic_year_id = :year_id) DESC NULLS LAST,
                         se.enrollment_date DESC, se.created_at DESC
                LIMIT 1
            ) enrollment ON TRUE
            JOIN exam_subjects es ON es.school_id = sp.school_id AND es.section_id = enrollment.section_id
            JOIN exams e ON e.school_id = es.school_id AND e.id = es.exam_id
            JOIN subjects sub ON sub.school_id = es.school_id AND sub.id = es.subject_id
            WHERE sp.school_id = :school_id AND sp.parent_id = :parent_id
              AND es.exam_date >= CURRENT_DATE AND e.academic_year_id = enrollment.academic_year_id
            ORDER BY es.exam_date, s.first_name, sub.name
            LIMIT 16
        """), {"school_id": school_id, "parent_id": parent_id, "year_id": year_id}).mappings().all()]

    parent_attendance_rate = _attendance_rate(attendance_totals)
    return {
        **base,
        "profile_linked": parent_id is not None,
        "message": None if parent_id else "No parent profile is linked to this login. Ask the school to add this account email to the parent/guardian record.",
        "profile": None,
        "metrics": [
            {"label": "Children", "value": len(children), "format": "number", "detail": "Linked student profiles"},
            {"label": "Attendance (30 days)", "value": parent_attendance_rate, "format": "percent", "detail": f"{attendance_totals['recorded']} records across linked children"},
            {"label": "Outstanding fees", "value": outstanding_balance, "format": "currency", "detail": "Combined balance for linked children"},
            {"label": "Upcoming exams", "value": len(upcoming_exams), "format": "number", "detail": "Scheduled exam subjects"},
        ],
        "sections": [],
        "schedule": [],
        "upcoming_exams": upcoming_exams,
        "attendance": [],
        "children": children,
        "fees": {"outstanding_balance": outstanding_balance},
    }
