from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.dependencies import get_current_user


router = APIRouter(prefix="/notifications", tags=["Notifications"])

_OVERDUE_MARKS_CTE = """
overdue_marks AS (
    SELECT es.school_id,
           es.id AS source_id,
           teacher.user_id,
           c.name AS class_name,
           sec.name AS section_name,
           subject.name AS subject_name,
           exam.name AS exam_name,
           es.exam_date
    FROM exam_subjects es
    JOIN exams exam
      ON exam.school_id = es.school_id AND exam.id = es.exam_id
    JOIN sections sec
      ON sec.school_id = es.school_id AND sec.id = es.section_id
    JOIN classes c
      ON c.school_id = sec.school_id AND c.id = sec.class_id
    JOIN subjects subject
      ON subject.school_id = es.school_id AND subject.id = es.subject_id
    JOIN class_subjects assignment
      ON assignment.school_id = es.school_id
     AND assignment.academic_year_id = exam.academic_year_id
     AND assignment.section_id = es.section_id
     AND assignment.subject_id = es.subject_id
    JOIN teachers teacher
      ON teacher.school_id = assignment.school_id
     AND teacher.id = assignment.teacher_id
     AND teacher.status = 'ACTIVE'
    CROSS JOIN LATERAL (
        SELECT COUNT(DISTINCT student.id)::integer AS enrolled_count,
               COUNT(DISTINCT student_mark.student_id)::integer AS entered_count
        FROM student_enrollments enrollment
        JOIN students student
          ON student.school_id = enrollment.school_id
         AND student.id = enrollment.student_id
         AND student.status = 'ACTIVE'
        LEFT JOIN student_marks student_mark
          ON student_mark.school_id = enrollment.school_id
         AND student_mark.exam_subject_id = es.id
         AND student_mark.student_id = student.id
        WHERE enrollment.school_id = es.school_id
          AND enrollment.academic_year_id = exam.academic_year_id
          AND enrollment.section_id = es.section_id
          AND enrollment.status = 'ACTIVE'
    ) progress
    CROSS JOIN LATERAL (
        SELECT workdays.workday::date AS due_date
        FROM generate_series(
            es.exam_date::timestamp + INTERVAL '1 day',
            es.exam_date::timestamp + INTERVAL '14 days',
            INTERVAL '1 day'
        ) AS workdays(workday)
        WHERE EXTRACT(ISODOW FROM workdays.workday) BETWEEN 1 AND 5
        ORDER BY workdays.workday
        LIMIT 1 OFFSET 6
    ) deadline
    WHERE teacher.user_id IS NOT NULL
      AND es.exam_date IS NOT NULL
      AND deadline.due_date <= CURRENT_DATE
      AND progress.enrolled_count > 0
      AND progress.entered_count < progress.enrolled_count
)
"""


def generate_due_marks_notifications(db: Session) -> int:
    """Create one persistent reminder per overdue exam subject and assigned teacher."""
    inserted = db.execute(text(f"""
        WITH {_OVERDUE_MARKS_CTE}
        INSERT INTO user_notifications (
            school_id, user_id, notification_type, source_id,
            title, message, href
        )
        SELECT school_id, user_id, 'MARKS_ENTRY_OVERDUE', source_id,
               'Marks entry overdue',
               format(
                   'Please enter all student marks for Class %s, Section %s, Subject %s. %s was held on %s.',
                   class_name, section_name, subject_name, exam_name,
                   to_char(exam_date, 'DD Mon YYYY')
               ),
               '/marks'
        FROM overdue_marks
        ON CONFLICT (school_id, user_id, notification_type, source_id)
        DO UPDATE SET
            title = EXCLUDED.title,
            message = EXCLUDED.message,
            href = EXCLUDED.href,
            resolved_at = NULL,
            updated_at = now()
        RETURNING id
    """)).rowcount or 0

    db.execute(text(f"""
        WITH {_OVERDUE_MARKS_CTE}
        UPDATE user_notifications AS n
        SET resolved_at = now(), updated_at = now()
        WHERE n.notification_type = 'MARKS_ENTRY_OVERDUE'
          AND n.resolved_at IS NULL
          AND NOT EXISTS (
              SELECT 1
              FROM overdue_marks overdue
              WHERE overdue.school_id = n.school_id
                AND overdue.user_id = n.user_id
                AND overdue.source_id = n.source_id
          )
    """))
    db.commit()
    return inserted


def _current_user_id(db: Session, current_user: dict) -> UUID:
    user_id = db.execute(text("""
        SELECT id FROM users
        WHERE lower(email::text) = lower(:email)
        LIMIT 1
    """), {"email": current_user.get("sub", "")}).scalar_one_or_none()
    if user_id is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="The signed-in account could not be resolved.")
    return user_id


@router.get("")
def list_notifications(
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    user_id = _current_user_id(db, current_user)
    role = str(current_user.get("role", "")).strip().lower().replace("-", "_").replace(" ", "_")
    if role == "teacher":
        generate_due_marks_notifications(db)
    rows = db.execute(text("""
        SELECT id, notification_type, title, message, href, is_read, created_at
        FROM user_notifications
        WHERE user_id = :user_id
          AND dismissed_at IS NULL
          AND resolved_at IS NULL
        ORDER BY created_at DESC
        LIMIT 50
    """), {"user_id": user_id}).mappings().all()
    return [{**dict(row), "id": str(row["id"]), "created_at": row["created_at"].isoformat()} for row in rows]


@router.post("/read-all")
def mark_all_notifications_read(
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    user_id = _current_user_id(db, current_user)
    db.execute(text("""
        UPDATE user_notifications
        SET is_read = TRUE, updated_at = now()
        WHERE user_id = :user_id AND dismissed_at IS NULL AND resolved_at IS NULL
    """), {"user_id": user_id})
    db.commit()
    return {"message": "Notifications marked as read."}


@router.post("/{notification_id}/read")
def mark_notification_read(
    notification_id: UUID,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    user_id = _current_user_id(db, current_user)
    updated_id = db.execute(text("""
        UPDATE user_notifications
        SET is_read = TRUE, updated_at = now()
        WHERE id = :notification_id AND user_id = :user_id
        RETURNING id
    """), {"notification_id": notification_id, "user_id": user_id}).scalar_one_or_none()
    if updated_id is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Notification not found.")
    db.commit()
    return {"message": "Notification marked as read."}


@router.delete("/{notification_id}")
def dismiss_notification(
    notification_id: UUID,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    user_id = _current_user_id(db, current_user)
    dismissed_id = db.execute(text("""
        UPDATE user_notifications
        SET dismissed_at = now(), updated_at = now()
        WHERE id = :notification_id AND user_id = :user_id
        RETURNING id
    """), {"notification_id": notification_id, "user_id": user_id}).scalar_one_or_none()
    if dismissed_id is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Notification not found.")
    db.commit()
    return {"message": "Notification dismissed."}
