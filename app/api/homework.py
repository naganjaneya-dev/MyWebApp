from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.api.students import _school_id_for_user
from app.core.database import get_db
from app.core.dependencies import get_current_user
from app.schemas.homework import HomeworkCreate


router = APIRouter(prefix="/homework", tags=["Homework"])


def _teacher_context(db: Session, current_user: dict):
    if str(current_user.get("role", "")).strip().lower() != "teacher":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only teachers can manage homework.")

    school_id = _school_id_for_user(db, current_user)
    email = str(current_user.get("sub", "")).strip()
    user = db.execute(text("""
        SELECT id FROM users
        WHERE lower(email::text) = lower(:email)
        LIMIT 1
    """), {"email": email}).scalar_one_or_none()
    teacher_id = db.execute(text("""
        SELECT id FROM teachers
        WHERE school_id = :school_id
          AND (user_id = :user_id OR lower(email::text) = lower(:email))
        ORDER BY (user_id = :user_id) DESC NULLS LAST
        LIMIT 1
    """), {"school_id": school_id, "user_id": user, "email": email}).scalar_one_or_none() if user else None
    if teacher_id is None:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Your login is not linked to a teacher profile.")

    year = db.execute(text("""
        SELECT id, name FROM academic_years
        WHERE school_id = :school_id
        ORDER BY is_current DESC, start_date DESC
        LIMIT 1
    """), {"school_id": school_id}).mappings().one_or_none()
    if year is None:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Create an academic year before assigning homework.")
    return school_id, teacher_id, dict(year)


@router.get("/options")
def get_homework_options(
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    school_id, teacher_id, year = _teacher_context(db, current_user)
    rows = db.execute(text("""
        SELECT c.id AS class_id, c.name AS class_name,
               sec.id AS section_id, sec.name AS section_name
        FROM classes c
        JOIN sections sec
          ON sec.school_id = c.school_id AND sec.class_id = c.id
         AND sec.academic_year_id = :year_id
        WHERE c.school_id = :school_id
          AND EXISTS (
              SELECT 1
              FROM sections assigned_sec
              WHERE assigned_sec.school_id = c.school_id
                AND assigned_sec.class_id = c.id
                AND assigned_sec.academic_year_id = :year_id
                AND (
                    assigned_sec.class_teacher_id = :teacher_id
                    OR EXISTS (
                        SELECT 1 FROM class_subjects cs
                        WHERE cs.school_id = assigned_sec.school_id
                          AND cs.section_id = assigned_sec.id
                          AND cs.academic_year_id = :year_id
                          AND cs.teacher_id = :teacher_id
                    )
                )
          )
        ORDER BY c.display_order NULLS LAST, c.name, sec.name
    """), {"school_id": school_id, "year_id": year["id"], "teacher_id": teacher_id}).mappings().all()

    classes = {}
    for row in rows:
        class_id = str(row["class_id"])
        if class_id not in classes:
            classes[class_id] = {"id": class_id, "name": row["class_name"], "sections": []}
        classes[class_id]["sections"].append({"id": str(row["section_id"]), "name": row["section_name"]})

    return {"academic_year": year["name"], "classes": list(classes.values())}


@router.get("")
def list_teacher_homework(
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    school_id, teacher_id, year = _teacher_context(db, current_user)
    items = [dict(row) for row in db.execute(text("""
        SELECT h.id, h.section_id, h.title, h.description,
               h.assigned_date, h.created_at,
               c.name AS class_name, sec.name AS section_name
        FROM homework_assignments h
        JOIN sections sec
          ON sec.school_id = h.school_id AND sec.id = h.section_id
        JOIN classes c
          ON c.school_id = sec.school_id AND c.id = sec.class_id
        WHERE h.school_id = :school_id
          AND h.academic_year_id = :year_id
          AND h.teacher_id = :teacher_id
        ORDER BY h.assigned_date DESC, h.created_at DESC
        LIMIT 100
    """), {"school_id": school_id, "year_id": year["id"], "teacher_id": teacher_id}).mappings().all()]
    return {"academic_year": year["name"], "homework": items}


@router.post("", status_code=status.HTTP_201_CREATED)
def create_homework(
    payload: HomeworkCreate,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    school_id, teacher_id, year = _teacher_context(db, current_user)
    authorized_class = db.execute(text("""
        SELECT 1
        FROM sections assigned_sec
        WHERE assigned_sec.school_id = :school_id
          AND assigned_sec.class_id = :class_id
          AND assigned_sec.academic_year_id = :year_id
          AND (
              assigned_sec.class_teacher_id = :teacher_id
              OR EXISTS (
                  SELECT 1 FROM class_subjects cs
                  WHERE cs.school_id = assigned_sec.school_id
                    AND cs.section_id = assigned_sec.id
                    AND cs.academic_year_id = :year_id
                    AND cs.teacher_id = :teacher_id
              )
          )
        LIMIT 1
    """), {
        "school_id": school_id,
        "class_id": payload.class_id,
        "year_id": year["id"],
        "teacher_id": teacher_id,
    }).scalar_one_or_none()
    if authorized_class is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Grade not found in your assigned classes.")

    if payload.section_id:
        target_sections = db.execute(text("""
            SELECT id FROM sections
            WHERE school_id = :school_id AND class_id = :class_id
              AND academic_year_id = :year_id AND id = :section_id
            FOR UPDATE
        """), {
            "school_id": school_id,
            "class_id": payload.class_id,
            "year_id": year["id"],
            "section_id": payload.section_id,
        }).scalars().all()
        if not target_sections:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Section does not belong to the selected grade.")
    else:
        target_sections = db.execute(text("""
            SELECT id FROM sections
            WHERE school_id = :school_id AND class_id = :class_id
              AND academic_year_id = :year_id
            ORDER BY name
            FOR UPDATE
        """), {"school_id": school_id, "class_id": payload.class_id, "year_id": year["id"]}).scalars().all()

    if not target_sections:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="The selected grade has no sections in this academic year.")

    created = []
    for section_id in target_sections:
        assignment_id = db.execute(text("""
            INSERT INTO homework_assignments (
                school_id, academic_year_id, section_id, teacher_id, title, description
            ) VALUES (
                :school_id, :year_id, :section_id, :teacher_id, 'Homework', :description
            )
            RETURNING id
        """), {
            "school_id": school_id,
            "year_id": year["id"],
            "section_id": section_id,
            "teacher_id": teacher_id,
            "description": payload.description,
        }).scalar_one()
        created.append(str(assignment_id))

    db.commit()
    if payload.section_id:
        message = "Homework assigned to the selected section."
    else:
        section_label = "section" if len(created) == 1 else "sections"
        message = f"Homework assigned to all {len(created)} {section_label} in the selected grade."
    return {
        "assignment_ids": created,
        "section_count": len(created),
        "message": message,
    }
