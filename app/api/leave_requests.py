from datetime import date, timedelta
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.students import _school_id_for_user
from app.core.database import get_db
from app.core.dependencies import get_current_user
from app.schemas.leave import AttendanceTimingRequestCreate, LeaveRequestCreate, LeaveRequestReview


router = APIRouter(prefix="/leave-requests", tags=["Leave requests"])

ADMIN_ROLES = {"admin", "super_admin", "administrator", "super_administrator"}


def _role(user: dict) -> str:
    return str(user.get("role", "")).strip().lower().replace("-", "_").replace(" ", "_")


def _user_id(db: Session, user: dict) -> UUID:
    user_id = db.execute(text("""
        SELECT id FROM users WHERE lower(email::text) = lower(:email) LIMIT 1
    """), {"email": user.get("sub", "")}).scalar_one_or_none()
    if user_id is None:
        raise HTTPException(status_code=401, detail="The signed-in account could not be resolved.")
    return user_id


def _profile_id(db: Session, table: str, school_id, user_id: UUID, email: str):
    # Table names are selected only from this fixed allow-list.
    if table not in {"students", "parents", "teachers"}:
        raise ValueError("Unsupported profile table")
    return db.execute(text(f"""
        SELECT id FROM {table}
        WHERE school_id = :school_id
          AND (user_id = :user_id OR lower(email::text) = lower(:email))
        ORDER BY (user_id = :user_id) DESC NULLS LAST
        LIMIT 1
    """), {"school_id": school_id, "user_id": user_id, "email": email}).scalar_one_or_none()


def _current_enrollment(db: Session, school_id, student_id: UUID):
    return db.execute(text("""
        SELECT se.section_id, se.academic_year_id, sec.class_teacher_id,
               c.name AS class_name, sec.name AS section_name,
               concat_ws(' ', t.first_name, t.last_name) AS class_teacher_name
        FROM student_enrollments se
        JOIN sections sec ON sec.school_id = se.school_id AND sec.id = se.section_id
        JOIN classes c ON c.school_id = sec.school_id AND c.id = sec.class_id
        LEFT JOIN teachers t ON t.school_id = sec.school_id AND t.id = sec.class_teacher_id
        LEFT JOIN academic_years ay ON ay.school_id = se.school_id AND ay.id = se.academic_year_id
        WHERE se.school_id = :school_id AND se.student_id = :student_id AND se.status = 'ACTIVE'
        ORDER BY COALESCE(ay.is_current, FALSE) DESC, ay.start_date DESC NULLS LAST,
                 se.enrollment_date DESC, se.created_at DESC
        LIMIT 1
    """), {"school_id": school_id, "student_id": student_id}).mappings().one_or_none()


def _available_students(db: Session, school_id, role: str, user_id: UUID, email: str):
    if role == "student":
        student_id = _profile_id(db, "students", school_id, user_id, email)
        if student_id is None:
            return []
        rows = db.execute(text("""
            SELECT s.id, concat_ws(' ', s.first_name, s.middle_name, s.last_name) AS name,
                   c.name AS class_name, sec.name AS section_name,
                   concat_ws(' ', t.first_name, t.last_name) AS class_teacher_name
            FROM students s
            JOIN LATERAL (
                SELECT se.section_id FROM student_enrollments se
                LEFT JOIN academic_years ay ON ay.school_id = se.school_id AND ay.id = se.academic_year_id
                WHERE se.school_id = s.school_id AND se.student_id = s.id AND se.status = 'ACTIVE'
                ORDER BY COALESCE(ay.is_current, FALSE) DESC, ay.start_date DESC NULLS LAST,
                         se.enrollment_date DESC, se.created_at DESC LIMIT 1
            ) enrollment ON TRUE
            JOIN sections sec ON sec.school_id = s.school_id AND sec.id = enrollment.section_id
            JOIN classes c ON c.school_id = sec.school_id AND c.id = sec.class_id
            LEFT JOIN teachers t ON t.school_id = sec.school_id AND t.id = sec.class_teacher_id
            WHERE s.school_id = :school_id AND s.id = :student_id AND s.status = 'ACTIVE'
        """), {"school_id": school_id, "student_id": student_id}).mappings().all()
    elif role == "parent":
        parent_id = _profile_id(db, "parents", school_id, user_id, email)
        if parent_id is None:
            return []
        rows = db.execute(text("""
            SELECT s.id, concat_ws(' ', s.first_name, s.middle_name, s.last_name) AS name,
                   c.name AS class_name, sec.name AS section_name,
                   concat_ws(' ', t.first_name, t.last_name) AS class_teacher_name
            FROM student_parents sp
            JOIN students s ON s.school_id = sp.school_id AND s.id = sp.student_id
            JOIN LATERAL (
                SELECT se.section_id FROM student_enrollments se
                LEFT JOIN academic_years ay ON ay.school_id = se.school_id AND ay.id = se.academic_year_id
                WHERE se.school_id = s.school_id AND se.student_id = s.id AND se.status = 'ACTIVE'
                ORDER BY COALESCE(ay.is_current, FALSE) DESC, ay.start_date DESC NULLS LAST,
                         se.enrollment_date DESC, se.created_at DESC LIMIT 1
            ) enrollment ON TRUE
            JOIN sections sec ON sec.school_id = s.school_id AND sec.id = enrollment.section_id
            JOIN classes c ON c.school_id = sec.school_id AND c.id = sec.class_id
            LEFT JOIN teachers t ON t.school_id = sec.school_id AND t.id = sec.class_teacher_id
            WHERE sp.school_id = :school_id AND sp.parent_id = :parent_id AND s.status = 'ACTIVE'
            ORDER BY s.first_name, s.last_name
        """), {"school_id": school_id, "parent_id": parent_id}).mappings().all()
    else:
        return []
    return [dict(row) for row in rows]


def _attendance_timing_requests(
    db: Session,
    school_id,
    role: str,
    user_id: UUID,
    email: str,
):
    """Return requests visible to the signed-in role.

    Parents can see requests for their linked children, a class teacher can
    see requests for the sections they lead plus their own requests, and
    administrators can see all requests.
    """
    filters = ["tr.school_id = :school_id"]
    params = {"school_id": school_id}

    if role == "parent":
        parent_id = _profile_id(db, "parents", school_id, user_id, email)
        if parent_id is None:
            return []
        filters.append("""EXISTS (
            SELECT 1 FROM student_parents sp
            WHERE sp.school_id = tr.school_id
              AND sp.student_id = tr.student_id
              AND sp.parent_id = :parent_id
        )""")
        params["parent_id"] = parent_id
    elif role == "teacher":
        teacher_id = _profile_id(db, "teachers", school_id, user_id, email)
        if teacher_id is None:
            return []
        filters.append("(tr.teacher_id = :teacher_id OR sec.class_teacher_id = :teacher_id)")
        params["teacher_id"] = teacher_id
    elif role not in ADMIN_ROLES:
        return []

    rows = db.execute(text(f"""
        SELECT tr.id, tr.student_id, tr.teacher_id, tr.section_id,
               tr.request_type, tr.request_date, tr.duration_minutes,
               tr.reason, tr.status, tr.review_note, tr.created_at, tr.reviewed_at,
               CASE WHEN tr.student_id IS NULL THEN 'teacher' ELSE 'student' END AS subject_type,
               NULLIF(concat_ws(' ', s.first_name, s.middle_name, s.last_name), '') AS student_name,
               NULLIF(concat_ws(' ', t.first_name, t.last_name), '') AS teacher_name,
               s.admission_number, t.employee_number, t.email AS teacher_email,
               c.name AS class_name, sec.name AS section_name,
               NULLIF(concat_ws(' ', class_teacher.first_name, class_teacher.last_name), '') AS class_teacher_name,
               NULLIF(concat_ws(' ', requester.first_name, requester.last_name), '') AS requester_name,
               NULLIF(concat_ws(' ', reviewer.first_name, reviewer.last_name), '') AS reviewer_name
        FROM attendance_timing_requests tr
        LEFT JOIN students s ON s.school_id = tr.school_id AND s.id = tr.student_id
        LEFT JOIN teachers t ON t.school_id = tr.school_id AND t.id = tr.teacher_id
        LEFT JOIN sections sec ON sec.school_id = tr.school_id AND sec.id = tr.section_id
        LEFT JOIN classes c ON c.school_id = sec.school_id AND c.id = sec.class_id
        LEFT JOIN teachers class_teacher
          ON class_teacher.school_id = sec.school_id AND class_teacher.id = sec.class_teacher_id
        LEFT JOIN users requester ON requester.id = tr.requested_by
        LEFT JOIN users reviewer ON reviewer.id = tr.reviewed_by
        WHERE {' AND '.join(filters)}
        ORDER BY CASE tr.status WHEN 'PENDING' THEN 0 ELSE 1 END,
                 tr.request_date DESC, tr.created_at DESC
        LIMIT 500
    """), params).mappings().all()
    return [dict(row) for row in rows]


@router.get("")
def list_leave_requests(
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    role = _role(current_user)
    if role not in {"admin", "super_admin", "administrator", "super_administrator", "teacher", "parent"}:
        raise HTTPException(status_code=403, detail="Leave requests are not available for this account role.")

    school_id = _school_id_for_user(db, current_user)
    user_id = _user_id(db, current_user)
    email = str(current_user.get("sub", "")).strip()
    filters = ["lr.school_id = :school_id"]
    params = {"school_id": school_id}
    teacher_id = None

    if role == "parent":
        profile_id = _profile_id(db, "parents", school_id, user_id, email)
        if profile_id is None:
            return {
                "requests": [],
                "teacher_requests": [],
                "students": [],
                "timing_requests": [],
                "message": "No parent profile is linked to this account.",
            }
        filters.append("EXISTS (SELECT 1 FROM student_parents sp WHERE sp.school_id = lr.school_id AND sp.student_id = lr.student_id AND sp.parent_id = :profile_id)")
        params["profile_id"] = profile_id
    elif role == "teacher":
        teacher_id = _profile_id(db, "teachers", school_id, user_id, email)
        if teacher_id is None:
            return {
                "requests": [],
                "teacher_requests": [],
                "students": [],
                "timing_requests": [],
                "message": "No teacher profile is linked to this account.",
            }
        filters.append("sec.class_teacher_id = :teacher_id")
        params["teacher_id"] = teacher_id

    requests = [dict(row) for row in db.execute(text(f"""
        SELECT lr.id, lr.student_id, lr.section_id, lr.academic_year_id,
               lr.from_date, lr.to_date, lr.reason, lr.status,
               lr.review_note, lr.created_at, lr.reviewed_at,
               concat_ws(' ', s.first_name, s.middle_name, s.last_name) AS student_name,
               s.admission_number, c.id AS class_id, c.name AS class_name,
               sec.id AS section_id, sec.name AS section_name,
               concat_ws(' ', teacher.first_name, teacher.last_name) AS class_teacher_name,
               concat_ws(' ', requester.first_name, requester.last_name) AS requester_name,
               concat_ws(' ', reviewer.first_name, reviewer.last_name) AS reviewer_name
        FROM student_leave_requests lr
        JOIN students s ON s.school_id = lr.school_id AND s.id = lr.student_id
        JOIN sections sec ON sec.school_id = lr.school_id AND sec.id = lr.section_id
        JOIN classes c ON c.school_id = sec.school_id AND c.id = sec.class_id
        LEFT JOIN teachers teacher ON teacher.school_id = sec.school_id AND teacher.id = sec.class_teacher_id
        LEFT JOIN users requester ON requester.id = lr.requested_by
        LEFT JOIN users reviewer ON reviewer.id = lr.reviewed_by
        WHERE {' AND '.join(filters)}
        ORDER BY CASE lr.status WHEN 'PENDING' THEN 0 ELSE 1 END,
                 lr.from_date DESC, lr.created_at DESC
        LIMIT 500
    """), params).mappings().all()]

    teacher_filters = ["lr.school_id = :school_id"]
    teacher_params = {"school_id": school_id}
    if role == "teacher":
        teacher_filters.append("lr.teacher_id = :teacher_id")
        teacher_params["teacher_id"] = teacher_id
    teacher_requests = [dict(row) for row in db.execute(text(f"""
        SELECT lr.id, lr.teacher_id, lr.from_date, lr.to_date, lr.reason, lr.status,
               lr.review_note, lr.created_at, lr.reviewed_at,
               concat_ws(' ', t.first_name, t.last_name) AS teacher_name,
               t.employee_number, t.email AS teacher_email,
               concat_ws(' ', requester.first_name, requester.last_name) AS requester_name,
               concat_ws(' ', reviewer.first_name, reviewer.last_name) AS reviewer_name
        FROM teacher_leave_requests lr
        JOIN teachers t ON t.school_id = lr.school_id AND t.id = lr.teacher_id
        LEFT JOIN users requester ON requester.id = lr.requested_by
        LEFT JOIN users reviewer ON reviewer.id = lr.reviewed_by
        WHERE {' AND '.join(teacher_filters)}
        ORDER BY CASE lr.status WHEN 'PENDING' THEN 0 ELSE 1 END,
                 lr.from_date DESC, lr.created_at DESC
        LIMIT 500
    """), teacher_params).mappings().all()]

    students = _available_students(db, school_id, role, user_id, email) if role == "parent" else []
    timing_requests = _attendance_timing_requests(db, school_id, role, user_id, email)
    return {
        "requests": requests,
        "teacher_requests": teacher_requests,
        "students": students,
        "timing_requests": timing_requests,
    }


@router.get("/timing/front-office")
def list_front_office_timing_requests(
    request_date: date | None = Query(default=None),
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    """Show Front Office the timing changes that have already been approved."""
    if _role(current_user) != "front_office":
        raise HTTPException(status_code=403, detail="Only Front Office staff can view approved attendance timing changes.")

    school_id = _school_id_for_user(db, current_user)
    selected_date = request_date or date.today()
    rows = db.execute(text("""
        SELECT tr.id, tr.request_type, tr.request_date, tr.duration_minutes,
               CASE WHEN tr.student_id IS NULL THEN 'teacher' ELSE 'student' END AS subject_type,
               COALESCE(
                   NULLIF(concat_ws(' ', s.first_name, s.middle_name, s.last_name), ''),
                   NULLIF(concat_ws(' ', t.first_name, t.last_name), '')
               ) AS person_name,
               s.admission_number, t.employee_number,
               c.name AS class_name, sec.name AS section_name,
               NULLIF(concat_ws(' ', reviewer.first_name, reviewer.last_name), '') AS approved_by,
               tr.reviewed_at
        FROM attendance_timing_requests tr
        LEFT JOIN students s ON s.school_id = tr.school_id AND s.id = tr.student_id
        LEFT JOIN teachers t ON t.school_id = tr.school_id AND t.id = tr.teacher_id
        LEFT JOIN sections sec ON sec.school_id = tr.school_id AND sec.id = tr.section_id
        LEFT JOIN classes c ON c.school_id = sec.school_id AND c.id = sec.class_id
        LEFT JOIN users reviewer ON reviewer.id = tr.reviewed_by
        WHERE tr.school_id = :school_id
          AND tr.status = 'APPROVED'
          AND tr.request_date = :request_date
        ORDER BY tr.request_type, person_name
        LIMIT 500
    """), {
        "school_id": school_id,
        "request_date": selected_date,
    }).mappings().all()
    return {
        "request_date": selected_date,
        "requests": [dict(row) for row in rows],
    }


@router.post("/teachers", status_code=status.HTTP_201_CREATED)
def create_teacher_leave_request(
    payload: LeaveRequestCreate,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    if _role(current_user) != "teacher":
        raise HTTPException(status_code=403, detail="Only teachers can submit teacher leave requests.")
    if payload.from_date < date.today() - timedelta(days=30):
        raise HTTPException(status_code=422, detail="Leave requests can be submitted up to 30 days after the leave start date.")
    if payload.to_date > date.today() + timedelta(days=365):
        raise HTTPException(status_code=422, detail="Leave cannot be requested more than one year in advance.")

    school_id = _school_id_for_user(db, current_user)
    user_id = _user_id(db, current_user)
    email = str(current_user.get("sub", "")).strip()
    teacher_id = _profile_id(db, "teachers", school_id, user_id, email)
    if teacher_id is None:
        raise HTTPException(status_code=404, detail="No teacher profile is linked to this account.")

    overlapping = db.execute(text("""
        SELECT 1 FROM teacher_leave_requests
        WHERE school_id = :school_id AND teacher_id = :teacher_id
          AND status IN ('PENDING', 'APPROVED')
          AND from_date <= :to_date AND to_date >= :from_date
        LIMIT 1
    """), {
        "school_id": school_id,
        "teacher_id": teacher_id,
        "from_date": payload.from_date,
        "to_date": payload.to_date,
    }).scalar_one_or_none()
    if overlapping:
        raise HTTPException(status_code=409, detail="This request overlaps an existing pending or approved leave request.")

    try:
        request_id = db.execute(text("""
            INSERT INTO teacher_leave_requests (
                school_id, teacher_id, from_date, to_date, reason, status, requested_by
            ) VALUES (
                :school_id, :teacher_id, :from_date, :to_date, :reason, 'PENDING', :requested_by
            ) RETURNING id
        """), {
            "school_id": school_id,
            "teacher_id": teacher_id,
            "from_date": payload.from_date,
            "to_date": payload.to_date,
            "reason": payload.reason,
            "requested_by": user_id,
        }).scalar_one()
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="The leave request could not be saved because of a conflicting record.")

    return {"id": request_id, "message": "Leave request submitted to the school administrator for approval."}


@router.post("/timing", status_code=status.HTTP_201_CREATED)
def create_attendance_timing_request(
    payload: AttendanceTimingRequestCreate,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    """Submit a short late-arrival or early-departure request.

    A parent request is routed to the class teacher of the selected child.
    A teacher request is routed to an administrator.
    """
    role = _role(current_user)
    if role not in {"parent", "teacher"}:
        raise HTTPException(status_code=403, detail="Only linked parents and teachers can submit attendance timing requests.")
    if payload.request_date < date.today() - timedelta(days=30):
        raise HTTPException(status_code=422, detail="Attendance timing requests can be submitted up to 30 days after the requested date.")
    if payload.request_date > date.today() + timedelta(days=365):
        raise HTTPException(status_code=422, detail="Attendance timing requests cannot be submitted more than one year in advance.")

    school_id = _school_id_for_user(db, current_user)
    user_id = _user_id(db, current_user)
    email = str(current_user.get("sub", "")).strip()
    student_id = None
    teacher_id = None
    section_id = None
    academic_year_id = None
    reviewer_message = "the school administrator"

    if role == "parent":
        if payload.student_id is None:
            raise HTTPException(status_code=422, detail="Select which child the attendance timing request is for.")
        parent_id = _profile_id(db, "parents", school_id, user_id, email)
        if parent_id is None:
            raise HTTPException(status_code=404, detail="No parent profile is linked to this account.")
        student_id = db.execute(text("""
            SELECT s.id
            FROM student_parents sp
            JOIN students s ON s.school_id = sp.school_id AND s.id = sp.student_id
            WHERE sp.school_id = :school_id
              AND sp.parent_id = :parent_id
              AND sp.student_id = :student_id
              AND s.status = 'ACTIVE'
        """), {
            "school_id": school_id,
            "parent_id": parent_id,
            "student_id": payload.student_id,
        }).scalar_one_or_none()
        if student_id is None:
            raise HTTPException(status_code=404, detail="That student is not linked to your parent account.")
        enrollment = _current_enrollment(db, school_id, student_id)
        if enrollment is None:
            raise HTTPException(status_code=409, detail="The student must have an active class and section before requesting an attendance timing change.")
        if enrollment["class_teacher_id"] is None:
            raise HTTPException(status_code=409, detail="A class teacher must be assigned to the current section before this request can be submitted.")
        section_id = enrollment["section_id"]
        academic_year_id = enrollment["academic_year_id"]
        reviewer_message = enrollment["class_teacher_name"] or "the class teacher"
    else:
        teacher_id = _profile_id(db, "teachers", school_id, user_id, email)
        if teacher_id is None:
            raise HTTPException(status_code=404, detail="No teacher profile is linked to this account.")

    duplicate = db.execute(text("""
        SELECT 1
        FROM attendance_timing_requests
        WHERE school_id = :school_id
          AND request_type = :request_type
          AND request_date = :request_date
          AND status IN ('PENDING', 'APPROVED')
          AND (
              (:student_id IS NOT NULL AND student_id = :student_id)
              OR (:teacher_id IS NOT NULL AND teacher_id = :teacher_id)
          )
        LIMIT 1
    """), {
        "school_id": school_id,
        "request_type": payload.request_type,
        "request_date": payload.request_date,
        "student_id": student_id,
        "teacher_id": teacher_id,
    }).scalar_one_or_none()
    if duplicate:
        raise HTTPException(status_code=409, detail="A pending or approved request of this type already exists for that date.")

    try:
        request_id = db.execute(text("""
            INSERT INTO attendance_timing_requests (
                school_id, student_id, teacher_id, section_id, academic_year_id,
                request_type, request_date, duration_minutes, reason, status, requested_by
            ) VALUES (
                :school_id, :student_id, :teacher_id, :section_id, :academic_year_id,
                :request_type, :request_date, :duration_minutes, :reason, 'PENDING', :requested_by
            ) RETURNING id
        """), {
            "school_id": school_id,
            "student_id": student_id,
            "teacher_id": teacher_id,
            "section_id": section_id,
            "academic_year_id": academic_year_id,
            "request_type": payload.request_type,
            "request_date": payload.request_date,
            "duration_minutes": payload.duration_minutes,
            "reason": payload.reason,
            "requested_by": user_id,
        }).scalar_one()
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="The attendance timing request could not be saved because of a conflicting record.")

    return {
        "id": request_id,
        "message": f"Attendance timing request submitted to {reviewer_message} for approval.",
    }


@router.post("", status_code=status.HTTP_201_CREATED)
def create_leave_request(
    payload: LeaveRequestCreate,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    role = _role(current_user)
    if role != "parent":
        raise HTTPException(status_code=403, detail="Only linked parents can apply for student leave.")
    if payload.from_date < date.today() - timedelta(days=30):
        raise HTTPException(status_code=422, detail="Leave requests can be submitted up to 30 days after the leave start date.")
    if payload.to_date > date.today() + timedelta(days=365):
        raise HTTPException(status_code=422, detail="Leave cannot be requested more than one year in advance.")

    school_id = _school_id_for_user(db, current_user)
    user_id = _user_id(db, current_user)
    email = str(current_user.get("sub", "")).strip()
    if payload.student_id is None:
        raise HTTPException(status_code=422, detail="Select which child the leave request is for.")
    parent_id = _profile_id(db, "parents", school_id, user_id, email)
    if parent_id is None:
        raise HTTPException(status_code=404, detail="No parent profile is linked to this account.")
    linked = db.execute(text("""
        SELECT s.id
        FROM student_parents sp
        JOIN students s ON s.school_id = sp.school_id AND s.id = sp.student_id
        WHERE sp.school_id = :school_id AND sp.parent_id = :parent_id
          AND sp.student_id = :student_id AND s.status = 'ACTIVE'
    """), {"school_id": school_id, "parent_id": parent_id, "student_id": payload.student_id}).scalar_one_or_none()
    if linked is None:
        raise HTTPException(status_code=404, detail="That student is not linked to your parent account.")
    student_id = linked

    enrollment = _current_enrollment(db, school_id, student_id)
    if enrollment is None:
        raise HTTPException(status_code=409, detail="The student must have an active class and section before applying for leave.")
    if enrollment["class_teacher_id"] is None:
        raise HTTPException(status_code=409, detail="A class teacher has not been assigned to this section yet. Please ask the school to assign one before submitting leave.")

    overlapping = db.execute(text("""
        SELECT 1 FROM student_leave_requests
        WHERE school_id = :school_id AND student_id = :student_id
          AND status IN ('PENDING', 'APPROVED')
          AND from_date <= :to_date AND to_date >= :from_date
        LIMIT 1
    """), {
        "school_id": school_id,
        "student_id": student_id,
        "from_date": payload.from_date,
        "to_date": payload.to_date,
    }).scalar_one_or_none()
    if overlapping:
        raise HTTPException(status_code=409, detail="This request overlaps an existing pending or approved leave request.")

    try:
        request_id = db.execute(text("""
            INSERT INTO student_leave_requests (
                school_id, student_id, section_id, academic_year_id,
                from_date, to_date, reason, status, requested_by
            ) VALUES (
                :school_id, :student_id, :section_id, :academic_year_id,
                :from_date, :to_date, :reason, 'PENDING', :requested_by
            ) RETURNING id
        """), {
            "school_id": school_id,
            "student_id": student_id,
            "section_id": enrollment["section_id"],
            "academic_year_id": enrollment["academic_year_id"],
            "from_date": payload.from_date,
            "to_date": payload.to_date,
            "reason": payload.reason,
            "requested_by": user_id,
        }).scalar_one()
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="The leave request could not be saved because of a conflicting record.")

    return {
        "id": request_id,
        "message": f"Leave request submitted to {enrollment['class_teacher_name']} for review.",
    }


@router.patch("/timing/{request_id}")
def review_attendance_timing_request(
    request_id: UUID,
    payload: LeaveRequestReview,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    """Approve or decline an attendance timing request for the correct role."""
    role = _role(current_user)
    is_admin = role in ADMIN_ROLES
    if not is_admin and role != "teacher":
        raise HTTPException(status_code=403, detail="Only the assigned class teacher or an administrator can review attendance timing requests.")

    school_id = _school_id_for_user(db, current_user)
    row = db.execute(text("""
        SELECT id, student_id, teacher_id, section_id, status
        FROM attendance_timing_requests
        WHERE school_id = :school_id AND id = :request_id
        FOR UPDATE
    """), {"school_id": school_id, "request_id": request_id}).mappings().one_or_none()
    if row is None:
        raise HTTPException(status_code=404, detail="Attendance timing request not found.")
    if row["status"] != "PENDING":
        raise HTTPException(status_code=409, detail="This attendance timing request has already been reviewed.")

    user_id = _user_id(db, current_user)
    if row["student_id"] is not None:
        if role != "teacher":
            raise HTTPException(status_code=403, detail="Only the assigned class teacher can review a student attendance timing request.")
        teacher_id = _profile_id(db, "teachers", school_id, user_id, str(current_user.get("sub", "")).strip())
        assigned_teacher = db.execute(text("""
            SELECT 1 FROM sections
            WHERE school_id = :school_id AND id = :section_id AND class_teacher_id = :teacher_id
        """), {
            "school_id": school_id,
            "section_id": row["section_id"],
            "teacher_id": teacher_id,
        }).scalar_one_or_none() if teacher_id else None
        if assigned_teacher is None:
            raise HTTPException(status_code=403, detail="You can review student attendance timing requests only for sections assigned to you as class teacher.")
    elif not is_admin:
        raise HTTPException(status_code=403, detail="Only an administrator can review a teacher attendance timing request.")

    db.execute(text("""
        UPDATE attendance_timing_requests
        SET status = :decision, review_note = :review_note,
            reviewed_by = :reviewed_by, reviewed_at = now(), updated_at = now()
        WHERE school_id = :school_id AND id = :request_id
    """), {
        "decision": payload.decision,
        "review_note": payload.review_note,
        "reviewed_by": user_id,
        "school_id": school_id,
        "request_id": request_id,
    })
    db.commit()
    return {
        "id": request_id,
        "status": payload.decision,
        "message": f"Attendance timing request {payload.decision.lower()}.",
    }


@router.patch("/{request_id}")
def review_leave_request(
    request_id: UUID,
    payload: LeaveRequestReview,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    role = _role(current_user)
    is_admin = role in {"admin", "super_admin", "administrator", "super_administrator"}
    if not is_admin and role != "teacher":
        raise HTTPException(status_code=403, detail="Only the assigned class teacher or an administrator can review leave requests.")

    school_id = _school_id_for_user(db, current_user)
    row = db.execute(text("""
        SELECT id, section_id, status
        FROM student_leave_requests
        WHERE school_id = :school_id AND id = :request_id
        FOR UPDATE
    """), {"school_id": school_id, "request_id": request_id}).mappings().one_or_none()
    if row is None:
        raise HTTPException(status_code=404, detail="Leave request not found.")
    if row["status"] != "PENDING":
        raise HTTPException(status_code=409, detail="This leave request has already been reviewed.")

    user_id = _user_id(db, current_user)
    if not is_admin:
        teacher_id = _profile_id(db, "teachers", school_id, user_id, str(current_user.get("sub", "")).strip())
        assigned_teacher = db.execute(text("""
            SELECT 1 FROM sections
            WHERE school_id = :school_id AND id = :section_id AND class_teacher_id = :teacher_id
        """), {"school_id": school_id, "section_id": row["section_id"], "teacher_id": teacher_id}).scalar_one_or_none() if teacher_id else None
        if assigned_teacher is None:
            raise HTTPException(status_code=403, detail="You can review requests only for sections assigned to you as class teacher.")

    db.execute(text("""
        UPDATE student_leave_requests
        SET status = :decision, review_note = :review_note,
            reviewed_by = :reviewed_by, reviewed_at = now(), updated_at = now()
        WHERE school_id = :school_id AND id = :request_id
    """), {
        "decision": payload.decision,
        "review_note": payload.review_note,
        "reviewed_by": user_id,
        "school_id": school_id,
        "request_id": request_id,
    })
    db.commit()
    return {"id": request_id, "status": payload.decision, "message": f"Leave request {payload.decision.lower()}."}


@router.patch("/teachers/{request_id}")
def review_teacher_leave_request(
    request_id: UUID,
    payload: LeaveRequestReview,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    role = _role(current_user)
    if role not in {"admin", "super_admin", "administrator", "super_administrator"}:
        raise HTTPException(status_code=403, detail="Only an administrator can review teacher leave requests.")

    school_id = _school_id_for_user(db, current_user)
    row = db.execute(text("""
        SELECT id, status
        FROM teacher_leave_requests
        WHERE school_id = :school_id AND id = :request_id
        FOR UPDATE
    """), {"school_id": school_id, "request_id": request_id}).mappings().one_or_none()
    if row is None:
        raise HTTPException(status_code=404, detail="Teacher leave request not found.")
    if row["status"] != "PENDING":
        raise HTTPException(status_code=409, detail="This leave request has already been reviewed.")

    user_id = _user_id(db, current_user)
    db.execute(text("""
        UPDATE teacher_leave_requests
        SET status = :decision, review_note = :review_note,
            reviewed_by = :reviewed_by, reviewed_at = now(), updated_at = now()
        WHERE school_id = :school_id AND id = :request_id
    """), {
        "decision": payload.decision,
        "review_note": payload.review_note,
        "reviewed_by": user_id,
        "school_id": school_id,
        "request_id": request_id,
    })
    db.commit()
    return {"id": request_id, "status": payload.decision, "message": f"Teacher leave request {payload.decision.lower()}."}
