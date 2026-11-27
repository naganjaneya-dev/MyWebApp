from datetime import date
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.api.students import _school_id_for_user
from app.core.database import get_db
from app.core.dependencies import get_current_user


router = APIRouter(prefix="/reports", tags=["Reports"])


def _report_access_required(current_user: dict, report_type: str) -> None:
    role = str(current_user.get("role", "")).strip().lower().replace("-", "_").replace(" ", "_")
    finance_report = report_type in {"fee_collection", "unpaid_students"}
    is_admin = role in {"admin", "super_admin", "administrator", "super_administrator"}
    is_back_office = role in {"back_office", "accountant"}
    if is_admin and not finance_report:
        return
    if is_back_office and finance_report:
        return
    if finance_report:
        detail = "Fee reports are available to Back Office staff only."
    else:
        detail = "School reports are available to administrators only."
    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=detail)


def _current_year_id(db: Session, school_id):
    return db.execute(text("""
        SELECT id FROM academic_years
        WHERE school_id = :school_id
        ORDER BY is_current DESC, start_date DESC
        LIMIT 1
    """), {"school_id": school_id}).scalar_one_or_none()


def _month_range(month: str) -> tuple[date, date]:
    try:
        year, month_number = (int(value) for value in month.split("-", maxsplit=1))
        start = date(year, month_number, 1)
    except (ValueError, TypeError):
        raise HTTPException(status_code=422, detail="Month must use YYYY-MM format.") from None
    if not 2000 <= start.year <= 2200:
        raise HTTPException(status_code=422, detail="Month is outside the supported range.")
    end = date(start.year + (start.month == 12), 1 if start.month == 12 else start.month + 1, 1)
    return start, end


@router.get("/generate")
def generate_report(
    report_type: str = Query(...),
    period: str = Query(default="day"),
    selected_date: date = Query(default_factory=date.today),
    month: str = Query(default_factory=lambda: date.today().strftime("%Y-%m")),
    section_id: UUID | None = Query(default=None),
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    """Generate school-scoped report rows from persisted records."""
    valid_types = {"student_totals", "student_attendance", "teacher_attendance", "fee_collection", "unpaid_students"}
    if report_type not in valid_types:
        raise HTTPException(status_code=422, detail="Choose a supported report type.")
    _report_access_required(current_user, report_type)
    if period not in {"day", "month"}:
        raise HTTPException(status_code=422, detail="Period must be day or month.")

    school_id = _school_id_for_user(db, current_user)
    year_id = _current_year_id(db, school_id)
    section_filter = "AND sec.id = :section_id" if section_id else ""
    params = {"school_id": school_id}
    if section_id:
        params["section_id"] = section_id

    if report_type == "student_totals":
        if year_id is None:
            return {"title": "Student totals by class and section", "available": True, "summary": [], "columns": [], "rows": [], "note": "No academic year is configured yet."}
        params["year_id"] = year_id
        rows = [dict(row) for row in db.execute(text(f"""
            SELECT c.name AS class, sec.name AS section,
                   COUNT(DISTINCT s.id) AS total_students
            FROM sections sec
            JOIN classes c ON c.school_id = sec.school_id AND c.id = sec.class_id
            LEFT JOIN student_enrollments se
              ON se.school_id = sec.school_id AND se.section_id = sec.id
             AND se.academic_year_id = sec.academic_year_id AND se.status = 'ACTIVE'
            LEFT JOIN students s ON s.school_id = se.school_id AND s.id = se.student_id AND s.status = 'ACTIVE'
            WHERE sec.school_id = :school_id AND sec.academic_year_id = :year_id
              {section_filter}
            GROUP BY c.name, c.display_order, sec.name
            ORDER BY c.display_order NULLS LAST, c.name, sec.name
        """), {**params, "year_id": year_id}).mappings().all()]
        total = sum(int(row["total_students"] or 0) for row in rows)
        return {
            "title": "Active student totals by class and section",
            "available": True,
            "summary": [{"label": "Enrolled students", "value": total}, {"label": "Class sections", "value": len(rows)}],
            "columns": [{"key": "class", "label": "Class"}, {"key": "section", "label": "Section"}, {"key": "total_students", "label": "Total students"}],
            "rows": rows,
            "note": "Counts active students in active enrollments for the current academic year.",
        }

    if report_type == "student_attendance":
        if period == "month":
            start_date, end_date = _month_range(month)
            period_label = month
        else:
            start_date, end_date = selected_date, date.fromordinal(selected_date.toordinal() + 1)
            period_label = selected_date.isoformat()
        params.update({"start_date": start_date, "end_date": end_date})
        year_filter = "AND a.academic_year_id = :year_id" if year_id else ""
        if year_id:
            params["year_id"] = year_id
        summary = dict(db.execute(text(f"""
            SELECT COUNT(*) FILTER (WHERE a.status = 'PRESENT') AS present,
                   COUNT(*) FILTER (WHERE a.status = 'ABSENT') AS absent,
                   COUNT(*) FILTER (WHERE a.status = 'LATE') AS late,
                   COUNT(*) FILTER (WHERE a.status = 'HALF_DAY') AS half_day,
                   COUNT(*) FILTER (WHERE a.status = 'EXCUSED') AS excused,
                   COUNT(*) AS recorded
            FROM attendance a
            JOIN sections sec ON sec.school_id = a.school_id AND sec.id = a.section_id
            WHERE a.school_id = :school_id AND a.attendance_date >= :start_date
              AND a.attendance_date < :end_date {year_filter} {section_filter}
        """), params).mappings().one())
        rows = [dict(row) for row in db.execute(text(f"""
            SELECT a.attendance_date, c.name AS class, sec.name AS section,
                   s.admission_number, concat_ws(' ', s.first_name, s.middle_name, s.last_name) AS student,
                   a.status, a.remarks
            FROM attendance a
            JOIN students s ON s.school_id = a.school_id AND s.id = a.student_id
            JOIN sections sec ON sec.school_id = a.school_id AND sec.id = a.section_id
            JOIN classes c ON c.school_id = sec.school_id AND c.id = sec.class_id
            WHERE a.school_id = :school_id AND a.attendance_date >= :start_date
              AND a.attendance_date < :end_date {year_filter} {section_filter}
            ORDER BY a.attendance_date, c.display_order NULLS LAST, c.name, sec.name, s.first_name, s.last_name
        """), params).mappings().all()]
        return {
            "title": f"Student attendance — {period_label}", "available": True,
            "summary": [
                {"label": "Present", "value": int(summary["present"] or 0)},
                {"label": "Absent", "value": int(summary["absent"] or 0)},
                {"label": "Late", "value": int(summary["late"] or 0)},
                {"label": "Half day", "value": int(summary["half_day"] or 0)},
                {"label": "Excused", "value": int(summary["excused"] or 0)},
                {"label": "Attendance records", "value": int(summary["recorded"] or 0)},
            ],
            "columns": [
                {"key": "attendance_date", "label": "Date"}, {"key": "class", "label": "Class"},
                {"key": "section", "label": "Section"}, {"key": "admission_number", "label": "Admission no."},
                {"key": "student", "label": "Student"}, {"key": "status", "label": "Status"}, {"key": "remarks", "label": "Remarks"},
            ],
            "rows": rows,
            "note": "Only attendance that was explicitly marked is counted; unmarked students are not treated as absent.",
        }

    if report_type == "teacher_attendance":
        if period == "month":
            start_date, end_date = _month_range(month)
            period_label = month
        else:
            start_date, end_date = selected_date, date.fromordinal(selected_date.toordinal() + 1)
            period_label = selected_date.isoformat()
        params.update({"start_date": start_date, "end_date": end_date})
        summary = dict(db.execute(text("""
            SELECT COUNT(*) FILTER (WHERE status = 'PRESENT') AS present,
                   COUNT(*) FILTER (WHERE status = 'ABSENT') AS absent,
                   COUNT(*) FILTER (WHERE status = 'LATE') AS late,
                   COUNT(*) FILTER (WHERE status = 'ON_LEAVE') AS on_leave,
                   COUNT(*) AS recorded
            FROM teacher_attendance
            WHERE school_id = :school_id AND attendance_date >= :start_date
              AND attendance_date < :end_date
        """), params).mappings().one())
        rows = [dict(row) for row in db.execute(text("""
            SELECT ta.attendance_date, t.employee_number,
                   concat_ws(' ', t.first_name, t.last_name) AS teacher,
                   t.designation, ta.status, ta.remarks
            FROM teacher_attendance ta
            JOIN teachers t ON t.school_id = ta.school_id AND t.id = ta.teacher_id
            WHERE ta.school_id = :school_id AND ta.attendance_date >= :start_date
              AND ta.attendance_date < :end_date
            ORDER BY ta.attendance_date, t.first_name, t.last_name
        """), params).mappings().all()]
        return {
            "title": f"Teacher attendance - {period_label}", "available": True,
            "summary": [
                {"label": "Present", "value": int(summary["present"] or 0)},
                {"label": "Absent", "value": int(summary["absent"] or 0)},
                {"label": "Late", "value": int(summary["late"] or 0)},
                {"label": "On leave", "value": int(summary["on_leave"] or 0)},
                {"label": "Attendance records", "value": int(summary["recorded"] or 0)},
            ],
            "columns": [
                {"key": "attendance_date", "label": "Date"}, {"key": "employee_number", "label": "Staff ID"},
                {"key": "teacher", "label": "Teacher"}, {"key": "designation", "label": "Designation"},
                {"key": "status", "label": "Status"}, {"key": "remarks", "label": "Remarks"},
            ],
            "rows": rows,
            "note": "Counts attendance records explicitly marked by Front Office staff. Unmarked teachers are not treated as absent.",
        }

    if report_type == "fee_collection":
        start_date, end_date = _month_range(month)
        params.update({"start_date": start_date, "end_date": end_date})
        rows = [dict(row) for row in db.execute(text(f"""
            SELECT p.payment_date::date AS payment_date, s.admission_number,
                   concat_ws(' ', s.first_name, s.middle_name, s.last_name) AS student,
                   COALESCE(c.name, 'Not assigned') AS class,
                   COALESCE(sec.name, 'Not assigned') AS section,
                   ft.name AS fee_item, p.amount, p.payment_method,
                   p.transaction_reference
            FROM payments p
            JOIN student_fees sf ON sf.school_id = p.school_id AND sf.id = p.student_fee_id
            JOIN students s ON s.school_id = sf.school_id AND s.id = sf.student_id
            JOIN fee_structures fs ON fs.school_id = sf.school_id AND fs.id = sf.fee_structure_id
            JOIN fee_types ft ON ft.school_id = fs.school_id AND ft.id = fs.fee_type_id
            LEFT JOIN LATERAL (
                SELECT se.section_id FROM student_enrollments se
                WHERE se.school_id = s.school_id AND se.student_id = s.id
                ORDER BY (se.status = 'ACTIVE') DESC, se.enrollment_date DESC, se.created_at DESC LIMIT 1
            ) enrollment ON TRUE
            LEFT JOIN sections sec ON sec.school_id = s.school_id AND sec.id = enrollment.section_id
            LEFT JOIN classes c ON c.school_id = sec.school_id AND c.id = sec.class_id
            WHERE p.school_id = :school_id AND p.status = 'SUCCESS'
              AND p.payment_date >= :start_date AND p.payment_date < :end_date {section_filter}
            ORDER BY p.payment_date, s.first_name, s.last_name
        """), params).mappings().all()]
        total = sum((row["amount"] or 0 for row in rows), 0)
        return {
            "title": f"Monthly fee collection — {month}", "available": True,
            "summary": [{"label": "Successful collection", "value": total}, {"label": "Successful payments", "value": len(rows)}],
            "columns": [
                {"key": "payment_date", "label": "Date"}, {"key": "class", "label": "Class"},
                {"key": "section", "label": "Section"}, {"key": "admission_number", "label": "Admission no."},
                {"key": "student", "label": "Student"}, {"key": "fee_item", "label": "Fee item"},
                {"key": "amount", "label": "Amount"}, {"key": "payment_method", "label": "Method"},
                {"key": "transaction_reference", "label": "Reference"},
            ],
            "rows": rows,
            "note": "Includes successful payments recorded within the selected calendar month.",
        }

    # Unpaid or partially paid invoices for currently enrolled students.
    if year_id is None:
        return {"title": "Outstanding student fees", "available": True, "summary": [], "columns": [], "rows": [], "note": "No academic year is configured yet."}
    params["year_id"] = year_id
    rows = [dict(row) for row in db.execute(text(f"""
        SELECT c.name AS class, sec.name AS section, s.admission_number,
               concat_ws(' ', s.first_name, s.middle_name, s.last_name) AS student,
               ft.name AS fee_item, fs.due_date, sf.amount_due, sf.amount_paid,
               GREATEST(sf.amount_due - sf.amount_paid, 0) AS balance
        FROM student_fees sf
        JOIN students s ON s.school_id = sf.school_id AND s.id = sf.student_id
        JOIN fee_structures fs ON fs.school_id = sf.school_id AND fs.id = sf.fee_structure_id
        JOIN fee_types ft ON ft.school_id = fs.school_id AND ft.id = fs.fee_type_id
        JOIN student_enrollments se ON se.school_id = s.school_id AND se.student_id = s.id
            AND se.academic_year_id = :year_id AND se.status = 'ACTIVE'
        JOIN sections sec ON sec.school_id = se.school_id AND sec.id = se.section_id
        JOIN classes c ON c.school_id = sec.school_id AND c.id = sec.class_id
        WHERE sf.school_id = :school_id AND s.status = 'ACTIVE'
          AND sf.amount_due > sf.amount_paid AND sf.status NOT IN ('WAIVED', 'CANCELLED')
          {section_filter}
        ORDER BY c.display_order NULLS LAST, c.name, sec.name, s.first_name, s.last_name, fs.due_date
    """), params).mappings().all()]
    balance_total = sum((row["balance"] or 0 for row in rows), 0)
    return {
        "title": "Outstanding fees by class and section", "available": True,
        "summary": [{"label": "Students with unpaid invoices", "value": len({row["admission_number"] for row in rows})}, {"label": "Outstanding balance", "value": balance_total}],
        "columns": [
            {"key": "class", "label": "Class"}, {"key": "section", "label": "Section"},
            {"key": "admission_number", "label": "Admission no."}, {"key": "student", "label": "Student"},
            {"key": "fee_item", "label": "Fee item"}, {"key": "due_date", "label": "Due date"},
            {"key": "amount_due", "label": "Amount due"}, {"key": "amount_paid", "label": "Amount paid"},
            {"key": "balance", "label": "Balance"},
        ],
        "rows": rows,
        "note": "Lists active students in the current academic year with an unpaid or partially paid invoice.",
    }
