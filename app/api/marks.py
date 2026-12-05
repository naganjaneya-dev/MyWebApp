from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.api.students import _school_id_for_user
from app.core.database import get_db
from app.core.dependencies import get_current_user
from app.schemas.marks import StudentMarksSave


router = APIRouter(prefix="/marks", tags=["Marks"])

ADMIN_ROLES = {"admin", "administrator"}


def _role(current_user: dict) -> str:
    return str(current_user.get("role", "")).strip().lower().replace("-", "_").replace(" ", "_")


def _user_id(db: Session, current_user: dict) -> UUID:
    user_id = db.execute(text("""
        SELECT id FROM users WHERE lower(email::text) = lower(:email) LIMIT 1
    """), {"email": current_user.get("sub", "")}).scalar_one_or_none()
    if user_id is None:
        raise HTTPException(status_code=401, detail="The signed-in account could not be resolved.")
    return user_id


def _profile_id(db: Session, table: str, school_id, user_id: UUID, email: str):
    if table not in {"students", "parents", "teachers"}:
        raise ValueError("Unsupported profile table")
    return db.execute(text(f"""
        SELECT id FROM {table}
        WHERE school_id = :school_id
          AND (user_id = :user_id OR lower(email::text) = lower(:email))
        ORDER BY (user_id = :user_id) DESC NULLS LAST
        LIMIT 1
    """), {
        "school_id": school_id,
        "user_id": user_id,
        "email": email,
    }).scalar_one_or_none()


def _current_academic_year_id(db: Session, school_id):
    return db.execute(text("""
        SELECT id
        FROM academic_years
        WHERE school_id = :school_id
        ORDER BY is_current DESC, start_date DESC
        LIMIT 1
    """), {"school_id": school_id}).scalar_one_or_none()


def _entry_papers(db: Session, school_id, role: str, teacher_id: UUID | None):
    academic_year_id = _current_academic_year_id(db, school_id)
    if academic_year_id is None:
        return []
    teacher_filter = "" if role in ADMIN_ROLES else "AND cs.teacher_id = :teacher_id"
    params = {
        "school_id": school_id,
        "academic_year_id": academic_year_id,
        "teacher_id": teacher_id,
    }
    return [dict(row) for row in db.execute(text(f"""
        SELECT es.id, es.exam_id, es.section_id, es.subject_id, c.id AS class_id,
               e.academic_year_id, e.name AS exam_name, es.exam_date,
               es.max_marks, es.passing_marks,
               c.name AS class_name, sec.name AS section_name,
               sub.name AS subject_name, sub.code AS subject_code,
               concat_ws(' ', teacher.first_name, teacher.last_name) AS teacher_name
        FROM exam_subjects es
        JOIN exams e ON e.school_id = es.school_id AND e.id = es.exam_id
        JOIN sections sec ON sec.school_id = es.school_id AND sec.id = es.section_id
        JOIN classes c ON c.school_id = sec.school_id AND c.id = sec.class_id
        JOIN subjects sub ON sub.school_id = es.school_id AND sub.id = es.subject_id
        LEFT JOIN class_subjects cs
          ON cs.school_id = es.school_id
         AND cs.academic_year_id = e.academic_year_id
         AND cs.section_id = es.section_id
         AND cs.subject_id = es.subject_id
        LEFT JOIN teachers teacher ON teacher.school_id = cs.school_id AND teacher.id = cs.teacher_id
        WHERE es.school_id = :school_id
          AND e.academic_year_id = :academic_year_id
          {teacher_filter}
        ORDER BY es.exam_date DESC, e.name, c.name, sec.name, sub.name
    """), params).mappings().all()]


def _configured_mark_options(db: Session, school_id, role: str, teacher_id: UUID | None):
    """Return configured sections and their subject assignments for mark entry."""
    academic_year_id = _current_academic_year_id(db, school_id)
    if academic_year_id is None:
        return [], []

    teacher_filter = "" if role in ADMIN_ROLES else "AND cs.teacher_id = :teacher_id"
    params = {
        "school_id": school_id,
        "academic_year_id": academic_year_id,
        "teacher_id": teacher_id,
    }
    assignments = [dict(row) for row in db.execute(text(f"""
        SELECT cs.section_id, cs.subject_id, c.id AS class_id,
               c.name AS class_name, sec.name AS section_name,
               sub.name AS subject_name, sub.code AS subject_code,
               concat_ws(' ', teacher.first_name, teacher.last_name) AS teacher_name
        FROM class_subjects cs
        JOIN sections sec ON sec.school_id = cs.school_id AND sec.id = cs.section_id
        JOIN classes c ON c.school_id = sec.school_id AND c.id = sec.class_id
        JOIN subjects sub ON sub.school_id = cs.school_id AND sub.id = cs.subject_id
        LEFT JOIN teachers teacher
          ON teacher.school_id = cs.school_id AND teacher.id = cs.teacher_id
        WHERE cs.school_id = :school_id
          AND cs.academic_year_id = :academic_year_id
          {teacher_filter}
        ORDER BY c.display_order NULLS LAST, c.name, sec.name, sub.name
    """), params).mappings().all()]

    if role in ADMIN_ROLES:
        sections = [dict(row) for row in db.execute(text("""
            SELECT c.id AS class_id, c.name AS class_name,
                   sec.id AS section_id, sec.name AS section_name
            FROM sections sec
            JOIN classes c ON c.school_id = sec.school_id AND c.id = sec.class_id
            WHERE sec.school_id = :school_id
              AND sec.academic_year_id = :academic_year_id
            ORDER BY c.display_order NULLS LAST, c.name, sec.name
        """), params).mappings().all()]
    else:
        sections = []
        seen_section_ids = set()
        for assignment in assignments:
            section_id = assignment["section_id"]
            if section_id in seen_section_ids:
                continue
            seen_section_ids.add(section_id)
            sections.append({
                "class_id": assignment["class_id"],
                "class_name": assignment["class_name"],
                "section_id": section_id,
                "section_name": assignment["section_name"],
            })
    return sections, assignments


def _require_entry_access(db: Session, school_id, role: str, user_id: UUID, email: str, exam_subject_id: UUID):
    if role not in ADMIN_ROLES and role != "teacher":
        raise HTTPException(status_code=403, detail="Only administrators and assigned subject teachers can manage marks.")
    teacher_id = None
    if role == "teacher":
        teacher_id = _profile_id(db, "teachers", school_id, user_id, email)
        if teacher_id is None:
            raise HTTPException(status_code=404, detail="No teacher profile is linked to this account.")

    papers = _entry_papers(db, school_id, role, teacher_id)
    paper = next((item for item in papers if item["id"] == exam_subject_id), None)
    if paper is None:
        raise HTTPException(status_code=403, detail="You are not assigned to enter marks for this exam subject.")
    return paper, teacher_id


def _students_for_paper(db: Session, school_id, paper: dict):
    return [dict(row) for row in db.execute(text("""
        SELECT s.id AS student_id,
               concat_ws(' ', s.first_name, s.middle_name, s.last_name) AS student_name,
               s.admission_number, sm.marks, sm.remarks, sm.updated_at,
               concat_ws(' ', updater.first_name, updater.last_name) AS updated_by_name
        FROM student_enrollments se
        JOIN students s ON s.school_id = se.school_id AND s.id = se.student_id
        LEFT JOIN student_marks sm
          ON sm.school_id = se.school_id
         AND sm.exam_subject_id = :exam_subject_id
         AND sm.student_id = s.id
        LEFT JOIN users updater ON updater.id = sm.updated_by
        WHERE se.school_id = :school_id
          AND se.section_id = :section_id
          AND se.academic_year_id = :academic_year_id
          AND se.status = 'ACTIVE'
          AND s.status = 'ACTIVE'
        ORDER BY s.first_name, s.middle_name, s.last_name, s.admission_number
    """), {
        "school_id": school_id,
        "exam_subject_id": paper["id"],
        "section_id": paper["section_id"],
        "academic_year_id": paper["academic_year_id"],
    }).mappings().all()]


@router.get("/entry")
def get_mark_entry_data(
    exam_subject_id: UUID | None = Query(default=None),
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    """Return the exam papers and enrolled students a teacher may mark."""
    role = _role(current_user)
    if role not in ADMIN_ROLES and role != "teacher":
        raise HTTPException(status_code=403, detail="Only administrators and subject teachers can manage marks.")

    school_id = _school_id_for_user(db, current_user)
    user_id = _user_id(db, current_user)
    email = str(current_user.get("sub", "")).strip()
    teacher_id = None
    if role == "teacher":
        teacher_id = _profile_id(db, "teachers", school_id, user_id, email)
        if teacher_id is None:
            raise HTTPException(status_code=404, detail="No teacher profile is linked to this account.")
    papers = _entry_papers(db, school_id, role, teacher_id)
    class_sections, subject_assignments = _configured_mark_options(db, school_id, role, teacher_id)
    selected_paper = next((paper for paper in papers if paper["id"] == exam_subject_id), None) if exam_subject_id else (papers[0] if papers else None)
    if exam_subject_id and selected_paper is None:
        raise HTTPException(status_code=403, detail="You are not assigned to enter marks for this exam subject.")

    return {
        "papers": papers,
        "class_sections": class_sections,
        "subject_assignments": subject_assignments,
        "selected_paper": selected_paper,
        "students": _students_for_paper(db, school_id, selected_paper) if selected_paper else [],
    }


@router.post("/entry", status_code=status.HTTP_200_OK)
def save_student_marks(
    payload: StudentMarksSave,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    """Create or update marks. The paper assignment is verified on every save."""
    role = _role(current_user)
    school_id = _school_id_for_user(db, current_user)
    user_id = _user_id(db, current_user)
    email = str(current_user.get("sub", "")).strip()
    paper, _teacher_id = _require_entry_access(
        db, school_id, role, user_id, email, payload.exam_subject_id,
    )

    for record in payload.records:
        if record.marks > paper["max_marks"]:
            raise HTTPException(
                status_code=422,
                detail=f"Marks cannot exceed the maximum of {paper['max_marks']} for {paper['subject_name']}.",
            )

    enrolled_student_ids = set(db.execute(text("""
        SELECT student_id
        FROM student_enrollments
        WHERE school_id = :school_id
          AND section_id = :section_id
          AND academic_year_id = :academic_year_id
          AND status = 'ACTIVE'
    """), {
        "school_id": school_id,
        "section_id": paper["section_id"],
        "academic_year_id": paper["academic_year_id"],
    }).scalars().all())
    invalid_student = next((record.student_id for record in payload.records if record.student_id not in enrolled_student_ids), None)
    if invalid_student is not None:
        raise HTTPException(status_code=422, detail="Marks can only be entered for active students in this exam section.")

    for record in payload.records:
        db.execute(text("""
            INSERT INTO student_marks (
                school_id, exam_subject_id, student_id, marks, remarks, entered_by, updated_by
            ) VALUES (
                :school_id, :exam_subject_id, :student_id, :marks, :remarks, :entered_by, :updated_by
            )
            ON CONFLICT (school_id, exam_subject_id, student_id)
            DO UPDATE SET marks = EXCLUDED.marks,
                          remarks = EXCLUDED.remarks,
                          updated_by = EXCLUDED.updated_by,
                          updated_at = now()
        """), {
            "school_id": school_id,
            "exam_subject_id": paper["id"],
            "student_id": record.student_id,
            "marks": record.marks,
            "remarks": record.remarks,
            "entered_by": user_id,
            "updated_by": user_id,
        })
    db.commit()
    return {
        "message": f"Marks saved for {len(payload.records)} student{'s' if len(payload.records) != 1 else ''}.",
        "saved": len(payload.records),
    }


@router.get("/results")
def get_student_results(
    student_id: UUID | None = Query(default=None),
    academic_year_id: UUID | None = Query(default=None),
    exam_id: UUID | None = Query(default=None),
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    """Return read-only results for the authenticated student or linked parent."""
    role = _role(current_user)
    if role not in {"student", "parent"}:
        raise HTTPException(status_code=403, detail="Marks results are available only to students and linked parents.")

    school_id = _school_id_for_user(db, current_user)
    user_id = _user_id(db, current_user)
    email = str(current_user.get("sub", "")).strip()
    if role == "student":
        linked_student_id = _profile_id(db, "students", school_id, user_id, email)
        if linked_student_id is None:
            raise HTTPException(status_code=404, detail="No student profile is linked to this account.")
        students = [dict(db.execute(text("""
            SELECT id, concat_ws(' ', first_name, middle_name, last_name) AS name, admission_number
            FROM students WHERE school_id = :school_id AND id = :student_id
        """), {"school_id": school_id, "student_id": linked_student_id}).mappings().one())]
        selected_student_id = linked_student_id
        if student_id is not None and student_id != linked_student_id:
            raise HTTPException(status_code=403, detail="You can view only your own marks.")
    else:
        parent_id = _profile_id(db, "parents", school_id, user_id, email)
        if parent_id is None:
            raise HTTPException(status_code=404, detail="No parent profile is linked to this account.")
        students = [dict(row) for row in db.execute(text("""
            SELECT s.id, concat_ws(' ', s.first_name, s.middle_name, s.last_name) AS name, s.admission_number
            FROM student_parents sp
            JOIN students s ON s.school_id = sp.school_id AND s.id = sp.student_id
            WHERE sp.school_id = :school_id AND sp.parent_id = :parent_id
            ORDER BY s.first_name, s.middle_name, s.last_name
        """), {"school_id": school_id, "parent_id": parent_id}).mappings().all()]
        selected_student_id = student_id or (students[0]["id"] if students else None)
        if selected_student_id and not any(student["id"] == selected_student_id for student in students):
            raise HTTPException(status_code=403, detail="That student is not linked to your parent account.")

    if selected_student_id is None:
        return {
            "students": students,
            "selected_student_id": None,
            "academic_years": [],
            "selected_academic_year_id": None,
            "exam_schedules": [],
            "selected_exam_id": None,
            "results": [],
        }

    academic_years = []
    selected_academic_year_id = None
    exam_schedules = []
    selected_exam_id = None
    if role in {"student", "parent"}:
        academic_years = [dict(row) for row in db.execute(text("""
            SELECT id, name, start_date, end_date, is_current
            FROM academic_years
            WHERE school_id = :school_id
            ORDER BY start_date DESC
        """), {"school_id": school_id}).mappings().all()]
        available_year_ids = {year["id"] for year in academic_years}
        if academic_year_id is not None:
            if academic_year_id not in available_year_ids:
                raise HTTPException(status_code=403, detail="That academic year is not available for this school.")
            selected_academic_year_id = academic_year_id
        elif academic_years:
            selected_academic_year_id = next(
                (year["id"] for year in academic_years if year["is_current"]),
                academic_years[0]["id"],
            )

        # The schedule list always belongs to the selected academic year.
        # Completed schedules are ordered first, newest first.
        exam_schedules = [dict(row) for row in db.execute(text("""
            SELECT e.id, e.name, e.start_date, e.end_date,
                   MAX(es.exam_date) AS last_exam_date,
                   COUNT(sm.id) AS result_count
            FROM exams e
            LEFT JOIN exam_subjects es ON es.school_id = e.school_id AND es.exam_id = e.id
            LEFT JOIN student_marks sm
              ON sm.school_id = es.school_id
             AND sm.exam_subject_id = es.id
             AND sm.student_id = :student_id
            WHERE e.school_id = :school_id AND e.academic_year_id = :academic_year_id
            GROUP BY e.id, e.name, e.start_date, e.end_date
            ORDER BY
                CASE WHEN COALESCE(e.end_date, MAX(es.exam_date), e.start_date) <= CURRENT_DATE THEN 0 ELSE 1 END,
                COALESCE(e.end_date, MAX(es.exam_date), e.start_date) DESC NULLS LAST,
                e.name
        """), {
            "school_id": school_id,
            "student_id": selected_student_id,
            "academic_year_id": selected_academic_year_id,
        }).mappings().all()] if selected_academic_year_id else []
        available_exam_ids = {exam["id"] for exam in exam_schedules}
        if exam_id is not None:
            if exam_id not in available_exam_ids:
                raise HTTPException(status_code=403, detail="That examination has no published marks for the selected child.")
            selected_exam_id = exam_id
        elif exam_schedules:
            selected_exam_id = exam_schedules[0]["id"]

    academic_year_filter = "AND e.academic_year_id = :academic_year_id" if selected_academic_year_id else ""
    exam_filter = "AND es.exam_id = :exam_id" if selected_exam_id else ""
    results = [dict(row) for row in db.execute(text("""
        SELECT sm.id, e.name AS exam_name, es.exam_date,
               sub.name AS subject_name, sub.code AS subject_code,
               c.name AS class_name, sec.name AS section_name,
               es.max_marks, es.passing_marks, sm.marks, sm.remarks, sm.updated_at
        FROM student_marks sm
        JOIN exam_subjects es ON es.school_id = sm.school_id AND es.id = sm.exam_subject_id
        JOIN exams e ON e.school_id = es.school_id AND e.id = es.exam_id
        JOIN subjects sub ON sub.school_id = es.school_id AND sub.id = es.subject_id
        JOIN sections sec ON sec.school_id = es.school_id AND sec.id = es.section_id
        JOIN classes c ON c.school_id = sec.school_id AND c.id = sec.class_id
        WHERE sm.school_id = :school_id AND sm.student_id = :student_id
        {academic_year_filter}
        {exam_filter}
        ORDER BY es.exam_date DESC, e.name, sub.name
        LIMIT 500
    """.format(academic_year_filter=academic_year_filter, exam_filter=exam_filter)), {
        "school_id": school_id,
        "student_id": selected_student_id,
        "academic_year_id": selected_academic_year_id,
        "exam_id": selected_exam_id,
    }).mappings().all()]
    return {
        "students": students,
        "selected_student_id": selected_student_id,
        "academic_years": academic_years,
        "selected_academic_year_id": selected_academic_year_id,
        "exam_schedules": exam_schedules,
        "selected_exam_id": selected_exam_id,
        "results": results,
    }
