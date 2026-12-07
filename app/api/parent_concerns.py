from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.api.students import _school_id_for_user
from app.core.database import get_db
from app.core.dependencies import get_current_user
from app.schemas.parent_concerns import ParentConcernAction, ParentConcernCreate


router = APIRouter(prefix="/parent-concerns", tags=["Parent concerns"])
PARENT_ROLES = {"parent"}
FRONT_OFFICE_ROLES = {"front_office"}
PRINCIPAL_ROLES = {"admin", "administrator", "principal"}


def _role(user: dict) -> str:
    return str(user.get("role", "")).strip().lower().replace("-", "_").replace(" ", "_")


def _user_id(db: Session, user: dict) -> UUID:
    user_id = db.execute(text("""
        SELECT id FROM users WHERE lower(email::text) = lower(:email) LIMIT 1
    """), {"email": user.get("sub", "")}).scalar_one_or_none()
    if user_id is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="The signed-in account could not be resolved.")
    return user_id


def _parent_id(db: Session, school_id, user_id: UUID, email: str):
    return db.execute(text("""
        SELECT id FROM parents
        WHERE school_id = :school_id
          AND (user_id = :user_id OR lower(email::text) = lower(:email))
        ORDER BY (user_id = :user_id) DESC NULLS LAST
        LIMIT 1
    """), {"school_id": school_id, "user_id": user_id, "email": email}).scalar_one_or_none()


def _non_teaching_staff_options(db: Session, school_id):
    return db.execute(text("""
        SELECT id, name, email, role, source
        FROM (
            SELECT staff.id, concat_ws(' ', staff.first_name, staff.last_name) AS name,
                   staff.email::text AS email, COALESCE(staff.teacher_category, 'Non Teaching Staff') AS role,
                   'PROFILE' AS source
            FROM teachers staff
            WHERE staff.school_id = :school_id AND staff.status = 'ACTIVE'
              AND lower(replace(replace(COALESCE(staff.teacher_category, ''), ' ', '_'), '-', '_'))
                  IN ('non_teaching_staff', 'support_staff')
            UNION ALL
            SELECT staff.id, concat_ws(' ', staff.first_name, staff.last_name) AS name,
                   staff.email::text AS email, staff.role, 'USER' AS source
            FROM users staff
            JOIN school_users membership ON membership.user_id = staff.id
            WHERE membership.school_id = :school_id AND membership.is_active = TRUE
              AND staff.is_active = TRUE
              AND lower(replace(replace(staff.role, ' ', '_'), '-', '_'))
                  IN ('back_office', 'accountant')
        ) staff_options
        ORDER BY name, email NULLS LAST
    """), {"school_id": school_id}).mappings().all()


def _available_options(db: Session, school_id, role: str, parent_id=None):
    if role == "parent":
        students = db.execute(text("""
            SELECT DISTINCT student.id, concat_ws(' ', student.first_name, student.middle_name, student.last_name) AS name,
                   student.admission_number
            FROM student_parents link
            JOIN students student ON student.school_id = link.school_id AND student.id = link.student_id
            WHERE link.school_id = :school_id AND link.parent_id = :parent_id
              AND student.status = 'ACTIVE'
            ORDER BY name
        """), {"school_id": school_id, "parent_id": parent_id}).mappings().all()
        teachers = db.execute(text("""
            SELECT id, concat_ws(' ', first_name, last_name) AS name, employee_number
            FROM teachers WHERE school_id = :school_id AND status = 'ACTIVE'
            ORDER BY first_name, last_name
        """), {"school_id": school_id}).mappings().all()
        non_teaching_staff = _non_teaching_staff_options(db, school_id)
        return {"students": [dict(row) for row in students], "teachers": [dict(row) for row in teachers], "non_teaching_staff": [dict(row) for row in non_teaching_staff]}

    parents = db.execute(text("""
        SELECT id, concat_ws(' ', first_name, last_name) AS name, email, phone
        FROM parents WHERE school_id = :school_id
        ORDER BY first_name, last_name, email
    """), {"school_id": school_id}).mappings().all()
    students = db.execute(text("""
        SELECT student.id, concat_ws(' ', student.first_name, student.middle_name, student.last_name) AS name,
               student.admission_number,
               COALESCE(array_agg(DISTINCT link.parent_id) FILTER (WHERE link.parent_id IS NOT NULL), ARRAY[]::uuid[]) AS parent_ids
        FROM students student
        LEFT JOIN student_parents link
          ON link.school_id = student.school_id AND link.student_id = student.id
        WHERE student.school_id = :school_id AND student.status = 'ACTIVE'
        GROUP BY student.id, student.first_name, student.middle_name, student.last_name, student.admission_number
        ORDER BY name
    """), {"school_id": school_id}).mappings().all()
    teachers = db.execute(text("""
        SELECT id, concat_ws(' ', first_name, last_name) AS name, employee_number
        FROM teachers WHERE school_id = :school_id AND status = 'ACTIVE'
        ORDER BY first_name, last_name
    """), {"school_id": school_id}).mappings().all()
    non_teaching_staff = _non_teaching_staff_options(db, school_id)
    return {
        "parents": [dict(row) for row in parents],
        "students": [dict(row) for row in students],
        "teachers": [dict(row) for row in teachers],
        "non_teaching_staff": [dict(row) for row in non_teaching_staff],
    }


def _concern_select():
    return """
        SELECT concern.id, concern.parent_id, concern.intake_source, concern.reporter_name,
               concern.reporter_contact, concern.target_type, concern.student_id, concern.teacher_id,
               concern.non_teaching_staff_id, concern.staff_user_id, concern.title, concern.description, concern.status,
               concern.front_office_note, concern.resolution_note, concern.created_at,
               concern.referred_at, concern.resolved_at,
               parent.email::text AS parent_email,
               concat_ws(' ', student.first_name, student.middle_name, student.last_name) AS student_name,
               student.admission_number,
               concat_ws(' ', teacher.first_name, teacher.last_name) AS teacher_name,
               COALESCE(concat_ws(' ', staff_profile.first_name, staff_profile.last_name),
                        concat_ws(' ', staff_user.first_name, staff_user.last_name)) AS non_teaching_staff_name,
               concat_ws(' ', submitter.first_name, submitter.last_name) AS submitted_by_name,
               concat_ws(' ', referrer.first_name, referrer.last_name) AS referred_by_name,
               concat_ws(' ', resolver.first_name, resolver.last_name) AS resolved_by_name
        FROM parent_concerns concern
        LEFT JOIN parents parent ON parent.school_id = concern.school_id AND parent.id = concern.parent_id
        LEFT JOIN students student ON student.school_id = concern.school_id AND student.id = concern.student_id
        LEFT JOIN teachers teacher ON teacher.school_id = concern.school_id AND teacher.id = concern.teacher_id
        LEFT JOIN teachers staff_profile
          ON staff_profile.school_id = concern.school_id AND staff_profile.id = concern.non_teaching_staff_id
        LEFT JOIN users staff_user ON staff_user.id = concern.staff_user_id
        LEFT JOIN users submitter ON submitter.id = concern.submitted_by
        LEFT JOIN users referrer ON referrer.id = concern.referred_by
        LEFT JOIN users resolver ON resolver.id = concern.resolved_by
    """


def _notify_role(db: Session, school_id, role: str, concern_id, title: str, message: str, exclude_user_id=None):
    db.execute(text("""
        INSERT INTO user_notifications (
            school_id, user_id, notification_type, source_id, title, message, href
        )
        SELECT :school_id, recipient.id, :notification_type, :concern_id,
               :title, :message, '/parent-concerns'
        FROM users recipient
        JOIN school_users membership ON membership.user_id = recipient.id
        WHERE membership.school_id = :school_id
          AND membership.is_active = TRUE
          AND recipient.is_active = TRUE
          AND (
              lower(replace(replace(recipient.role, ' ', '_'), '-', '_')) = :role
              OR (:role = 'admin' AND lower(replace(replace(recipient.role, ' ', '_'), '-', '_'))
                  IN ('administrator', 'principal'))
          )
          AND (:exclude_user_id IS NULL OR recipient.id <> :exclude_user_id)
        ON CONFLICT (school_id, user_id, notification_type, source_id) DO UPDATE
        SET title = EXCLUDED.title, message = EXCLUDED.message, href = EXCLUDED.href,
            is_read = FALSE, dismissed_at = NULL, resolved_at = NULL, updated_at = now()
    """), {
        "school_id": school_id,
        "role": role,
        "concern_id": concern_id,
        "notification_type": f"PARENT_CONCERN_{role.upper()}",
        "title": title,
        "message": message,
        "exclude_user_id": exclude_user_id,
    })


def _notify_parent(db: Session, concern: dict, message: str, title: str = "Parent concern update"):
    parent_user_id = None
    if concern.get("intake_source") == "PARENT_PORTAL":
        parent_user_id = concern.get("submitted_by")
    if parent_user_id is None and concern.get("parent_id"):
        parent_user_id = db.execute(text("""
            SELECT COALESCE(parent.user_id, linked_user.id)
            FROM parents parent
            LEFT JOIN users linked_user ON lower(linked_user.email::text) = lower(parent.email::text)
            WHERE parent.id = :parent_id AND parent.school_id = :school_id
            LIMIT 1
        """), {"parent_id": concern["parent_id"], "school_id": concern["school_id"]}).scalar_one_or_none()
    if parent_user_id is None:
        return
    db.execute(text("""
        INSERT INTO user_notifications (
            school_id, user_id, notification_type, source_id, title, message, href
        ) VALUES (
            :school_id, :user_id, 'PARENT_CONCERN_UPDATED', :concern_id,
            :title, :message, '/parent-concerns'
        )
        ON CONFLICT (school_id, user_id, notification_type, source_id) DO UPDATE
        SET title = EXCLUDED.title, message = EXCLUDED.message, href = EXCLUDED.href,
            is_read = FALSE, dismissed_at = NULL, resolved_at = NULL, updated_at = now()
    """), {
        "school_id": concern["school_id"],
        "user_id": parent_user_id,
        "concern_id": concern["id"],
        "title": title,
        "message": message,
    })


@router.get("")
def list_parent_concerns(
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    role = _role(current_user)
    if role not in PARENT_ROLES | FRONT_OFFICE_ROLES | PRINCIPAL_ROLES:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Parent concerns are not available for this account role.")

    school_id = _school_id_for_user(db, current_user)
    params = {"school_id": school_id}
    filters = ["concern.school_id = :school_id"]
    options = {}
    if role in PARENT_ROLES:
        parent_id = _parent_id(db, school_id, _user_id(db, current_user), str(current_user.get("sub", "")))
        if parent_id is None:
            return {"concerns": [], "options": {"students": [], "teachers": [], "non_teaching_staff": []}, "message": "No parent profile is linked to this account."}
        params["parent_id"] = parent_id
        filters.append("concern.parent_id = :parent_id")
        options = _available_options(db, school_id, role, parent_id)
    elif role in FRONT_OFFICE_ROLES:
        filters.append("TRUE")
        options = _available_options(db, school_id, role)
    else:
        filters.append("(concern.status = 'REFERRED_TO_PRINCIPAL' OR (concern.status = 'RESOLVED' AND concern.target_type IN ('STUDENT', 'TEACHER') AND concern.referred_at IS NOT NULL))")

    rows = db.execute(text(f"""
        {_concern_select()}
        WHERE {' AND '.join(filters)}
        ORDER BY CASE concern.status
                   WHEN 'PENDING_FRONT_OFFICE' THEN 0
                   WHEN 'REFERRED_TO_PRINCIPAL' THEN 1
                   ELSE 2
                 END,
                 concern.created_at DESC
        LIMIT 500
    """), params).mappings().all()
    return {"concerns": [dict(row) for row in rows], "options": options}


@router.post("", status_code=status.HTTP_201_CREATED)
def create_parent_concern(
    payload: ParentConcernCreate,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    role = _role(current_user)
    if role not in PARENT_ROLES | FRONT_OFFICE_ROLES:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only parents and Front Office can submit concerns.")

    school_id = _school_id_for_user(db, current_user)
    submitter_id = _user_id(db, current_user)
    parent_id = None
    reporter_name = payload.reporter_name
    reporter_contact = payload.reporter_contact
    intake_source = "FRONT_OFFICE"

    if role == "parent":
        parent_id = _parent_id(db, school_id, submitter_id, str(current_user.get("sub", "")))
        if parent_id is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="No parent profile is linked to this account.")
        reporter = db.execute(text("""
            SELECT concat_ws(' ', first_name, last_name) AS name, phone
            FROM parents WHERE id = :parent_id AND school_id = :school_id
        """), {"parent_id": parent_id, "school_id": school_id}).mappings().one()
        reporter_name = reporter["name"] or str(current_user.get("sub", "Parent"))
        reporter_contact = reporter["phone"]
        intake_source = "PARENT_PORTAL"
    else:
        if payload.parent_id is not None:
            reporter = db.execute(text("""
                SELECT id, concat_ws(' ', first_name, last_name) AS name, phone
                FROM parents WHERE id = :parent_id AND school_id = :school_id
            """), {"parent_id": payload.parent_id, "school_id": school_id}).mappings().one_or_none()
            if reporter is None:
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="The selected parent profile was not found.")
            parent_id = reporter["id"]
            reporter_name = payload.reporter_name or reporter["name"]
            reporter_contact = payload.reporter_contact or reporter["phone"]
        if not reporter_name:
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Enter the parent’s name for this Front Office concern.")

    if payload.target_type == "STUDENT":
        student_exists = db.execute(text("""
            SELECT id FROM students WHERE id = :student_id AND school_id = :school_id AND status = 'ACTIVE'
        """), {"student_id": payload.student_id, "school_id": school_id}).scalar_one_or_none()
        if student_exists is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="The selected student was not found in this school.")
        if role == "parent" and db.execute(text("""
            SELECT 1 FROM student_parents
            WHERE school_id = :school_id AND parent_id = :parent_id AND student_id = :student_id
            LIMIT 1
        """), {"school_id": school_id, "parent_id": parent_id, "student_id": payload.student_id}).scalar_one_or_none() is None:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="You can only submit concerns for your linked children.")
        if role in FRONT_OFFICE_ROLES and parent_id is not None and db.execute(text("""
            SELECT 1 FROM student_parents
            WHERE school_id = :school_id AND parent_id = :parent_id AND student_id = :student_id
            LIMIT 1
        """), {"school_id": school_id, "parent_id": parent_id, "student_id": payload.student_id}).scalar_one_or_none() is None:
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="The selected student is not linked to the selected parent.")
    elif payload.target_type == "TEACHER":
        teacher_exists = db.execute(text("""
            SELECT id FROM teachers WHERE id = :teacher_id AND school_id = :school_id AND status = 'ACTIVE'
        """), {"teacher_id": payload.teacher_id, "school_id": school_id}).scalar_one_or_none()
        if teacher_exists is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="The selected teacher was not found in this school.")
        if payload.student_id is not None:
            student_exists = db.execute(text("""
                SELECT id FROM students WHERE id = :student_id AND school_id = :school_id AND status = 'ACTIVE'
            """), {"student_id": payload.student_id, "school_id": school_id}).scalar_one_or_none()
            if student_exists is None:
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="The selected student was not found in this school.")
            if role == "parent" and db.execute(text("""
                SELECT 1 FROM student_parents
                WHERE school_id = :school_id AND parent_id = :parent_id AND student_id = :student_id
                LIMIT 1
            """), {"school_id": school_id, "parent_id": parent_id, "student_id": payload.student_id}).scalar_one_or_none() is None:
                raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="You can only link concerns to your children.")
            if role in FRONT_OFFICE_ROLES and parent_id is not None and db.execute(text("""
                SELECT 1 FROM student_parents
                WHERE school_id = :school_id AND parent_id = :parent_id AND student_id = :student_id
                LIMIT 1
            """), {"school_id": school_id, "parent_id": parent_id, "student_id": payload.student_id}).scalar_one_or_none() is None:
                raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="The selected student is not linked to the selected parent.")
    else:
        if payload.non_teaching_staff_id is not None:
            staff_exists = db.execute(text("""
                SELECT id FROM teachers
                WHERE id = :staff_id AND school_id = :school_id AND status = 'ACTIVE'
                  AND lower(replace(replace(COALESCE(teacher_category, ''), ' ', '_'), '-', '_'))
                      IN ('non_teaching_staff', 'support_staff')
            """), {"staff_id": payload.non_teaching_staff_id, "school_id": school_id}).scalar_one_or_none()
        else:
            staff_exists = db.execute(text("""
                SELECT staff.id
                FROM users staff
                JOIN school_users membership ON membership.user_id = staff.id
                WHERE staff.id = :staff_user_id AND membership.school_id = :school_id
                  AND membership.is_active = TRUE AND staff.is_active = TRUE
                  AND lower(replace(replace(staff.role, ' ', '_'), '-', '_'))
                      IN ('back_office', 'accountant')
                LIMIT 1
            """), {"staff_user_id": payload.staff_user_id, "school_id": school_id}).scalar_one_or_none()
        if staff_exists is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="The selected non-teaching staff member was not found in this school.")

    concern_id = db.execute(text("""
        INSERT INTO parent_concerns (
            school_id, parent_id, submitted_by, intake_source, reporter_name, reporter_contact,
            target_type, student_id, teacher_id, non_teaching_staff_id, staff_user_id, title, description
        ) VALUES (
            :school_id, :parent_id, :submitted_by, :intake_source, :reporter_name, :reporter_contact,
            :target_type, :student_id, :teacher_id, :non_teaching_staff_id, :staff_user_id, :title, :description
        ) RETURNING id
    """), {
        "school_id": school_id,
        "parent_id": parent_id,
        "submitted_by": submitter_id,
        "intake_source": intake_source,
        "reporter_name": reporter_name,
        "reporter_contact": reporter_contact,
        "target_type": payload.target_type,
        "student_id": payload.student_id,
        "teacher_id": payload.teacher_id,
        "non_teaching_staff_id": payload.non_teaching_staff_id,
        "staff_user_id": payload.staff_user_id,
        "title": payload.title,
        "description": payload.description,
    }).scalar_one()

    if role == "parent":
        _notify_role(
            db, school_id, "front_office", concern_id,
            "New parent concern",
            f"{reporter_name} submitted a concern about {payload.target_type.lower().replace('_', ' ')}: {payload.title}",
            exclude_user_id=submitter_id,
        )
    elif parent_id is not None:
        _notify_parent(
            db,
            {"id": concern_id, "school_id": school_id, "parent_id": parent_id},
            f"Front Office recorded your concern “{payload.title}” for follow-up.",
        )
    db.commit()
    return {"id": str(concern_id), "message": "Your concern has been added for Front Office review."}


@router.patch("/{concern_id}")
def update_parent_concern(
    concern_id: UUID,
    payload: ParentConcernAction,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    role = _role(current_user)
    if role not in FRONT_OFFICE_ROLES | PRINCIPAL_ROLES:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only Front Office and the Principal can update concerns.")

    school_id = _school_id_for_user(db, current_user)
    acting_user_id = _user_id(db, current_user)
    concern = db.execute(text("""
        SELECT id, school_id, parent_id, submitted_by, intake_source, reporter_name, target_type, title, status
        FROM parent_concerns
        WHERE id = :concern_id AND school_id = :school_id
        FOR UPDATE
    """), {"concern_id": concern_id, "school_id": school_id}).mappings().one_or_none()
    if concern is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="The concern was not found.")

    if role in FRONT_OFFICE_ROLES:
        if concern["status"] != "PENDING_FRONT_OFFICE":
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="This concern has already been forwarded or resolved.")
        if payload.action == "REFER_TO_PRINCIPAL":
            if concern["target_type"] not in {"STUDENT", "TEACHER"}:
                raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Only student or teacher concerns can be passed to the Principal.")
            db.execute(text("""
                UPDATE parent_concerns
                SET status = 'REFERRED_TO_PRINCIPAL', front_office_note = :note,
                    referred_by = :acting_user_id, referred_at = now(), updated_at = now()
                WHERE id = :concern_id AND school_id = :school_id
            """), {"note": payload.note, "acting_user_id": acting_user_id, "concern_id": concern_id, "school_id": school_id})
            _notify_role(
                db, school_id, "admin", concern_id,
                "Parent concern referred",
                f"Front Office referred {concern['target_type'].lower()} concern “{concern['title']}” from {concern['reporter_name']} for Principal review.",
                exclude_user_id=acting_user_id,
            )
            _notify_parent(db, concern, f"Your concern “{concern['title']}” has been forwarded to the Principal for review.")
            result_message = "The concern has been forwarded to the Principal."
        else:
            if concern["target_type"] != "NON_TEACHING_STAFF":
                raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Student and teacher concerns must be forwarded to the Principal.")
            if not payload.note:
                raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Enter a resolution comment before marking this concern as resolved.")
            db.execute(text("""
                UPDATE parent_concerns
                SET status = 'RESOLVED', resolution_note = :note,
                    resolved_by = :acting_user_id, resolved_at = now(), updated_at = now()
                WHERE id = :concern_id AND school_id = :school_id
            """), {"note": payload.note, "acting_user_id": acting_user_id, "concern_id": concern_id, "school_id": school_id})
            _notify_parent(
                db, concern,
                f"Your concern “{concern['title']}” has been resolved by Front Office. Resolution: {payload.note}",
                title="Your concern has been resolved",
            )
            result_message = "The concern has been marked resolved."
    else:
        if payload.action != "RESOLVE":
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="The Principal can resolve concerns referred by Front Office.")
        if concern["status"] != "REFERRED_TO_PRINCIPAL":
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Only concerns referred by Front Office can be resolved here.")
        db.execute(text("""
            UPDATE parent_concerns
            SET status = 'RESOLVED', resolution_note = :note,
                resolved_by = :acting_user_id, resolved_at = now(), updated_at = now()
            WHERE id = :concern_id AND school_id = :school_id
        """), {"note": payload.note, "acting_user_id": acting_user_id, "concern_id": concern_id, "school_id": school_id})
        _notify_parent(
            db, concern,
            f"Your concern “{concern['title']}” has been resolved by the Principal.{(' Resolution: ' + payload.note) if payload.note else ''}",
            title="Your concern has been resolved",
        )
        _notify_role(
            db, school_id, "front_office", concern_id,
            "Parent concern resolved",
            f"The Principal resolved “{concern['title']}” from {concern['reporter_name']}.",
            exclude_user_id=acting_user_id,
        )
        result_message = "The concern has been marked resolved."

    db.commit()
    return {"message": result_message, "status": "REFERRED_TO_PRINCIPAL" if payload.action == "REFER_TO_PRINCIPAL" else "RESOLVED"}
