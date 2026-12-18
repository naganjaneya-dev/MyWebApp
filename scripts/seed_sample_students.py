"""Seed 240 synthetic students for grades 1-12, sections A and B.

The script targets the 2026-2027 academic year for one explicitly selected
school. It is preview-only unless ``--apply`` is passed. Sample identities use
reserved ``example.com`` email addresses and placeholder phone numbers; no
login users are created.

Preview:
    python -m scripts.seed_sample_students --school-id <school-uuid>

Apply:
    python -m scripts.seed_sample_students --school-id <school-uuid> --apply
"""

import argparse
from datetime import date
from uuid import UUID

from sqlalchemy import text

from app.core.database import engine


ACADEMIC_YEAR = "2026-2027"
YEAR_START = date(2026, 4, 1)
YEAR_END = date(2027, 3, 31)
GRADES = tuple(range(1, 13))
SECTIONS = ("A", "B")
STUDENTS_PER_SECTION = 10

FIRST_NAMES = (
    "Aarav", "Anaya", "Dev", "Diya", "Ishaan",
    "Kavya", "Mira", "Neel", "Rohan", "Sara",
)
LAST_NAMES = (
    "Sharma", "Patel", "Rao", "Nair", "Mehta",
    "Iyer", "Kapoor", "Das", "Joshi", "Khan",
)


def _academic_year(connection, school_id, make_current: bool):
    current = connection.execute(text("""
        SELECT id
        FROM academic_years
        WHERE school_id = :school_id AND is_current = TRUE
        LIMIT 1
    """), {"school_id": school_id}).scalar_one_or_none()

    year = connection.execute(text("""
        SELECT id, is_current
        FROM academic_years
        WHERE school_id = :school_id AND name = :name
        LIMIT 1
    """), {"school_id": school_id, "name": ACADEMIC_YEAR}).mappings().one_or_none()

    should_be_current = make_current or current is None
    if should_be_current:
        connection.execute(text("""
            UPDATE academic_years
            SET is_current = FALSE
            WHERE school_id = :school_id AND is_current = TRUE
        """), {"school_id": school_id})

    if year is None:
        year_id = connection.execute(text("""
            INSERT INTO academic_years (
                school_id, name, start_date, end_date, is_current
            ) VALUES (
                :school_id, :name, :start_date, :end_date, :is_current
            )
            RETURNING id
        """), {
            "school_id": school_id,
            "name": ACADEMIC_YEAR,
            "start_date": YEAR_START,
            "end_date": YEAR_END,
            "is_current": should_be_current,
        }).scalar_one()
    else:
        year_id = year["id"]

    if should_be_current:
        connection.execute(text("""
            UPDATE academic_years
            SET is_current = TRUE
            WHERE school_id = :school_id AND id = :year_id
        """), {"school_id": school_id, "year_id": year_id})

    return year_id


def _class_section(connection, school_id, year_id, grade: int, section_name: str):
    class_name = f"Grade {grade}"
    class_id = connection.execute(text("""
        SELECT id FROM classes
        WHERE school_id = :school_id AND name = :name
        LIMIT 1
    """), {"school_id": school_id, "name": class_name}).scalar_one_or_none()
    if class_id is None:
        class_id = connection.execute(text("""
            INSERT INTO classes (school_id, name, display_order)
            VALUES (:school_id, :name, :display_order)
            RETURNING id
        """), {
            "school_id": school_id,
            "name": class_name,
            "display_order": grade,
        }).scalar_one()

    section_id = connection.execute(text("""
        SELECT id FROM sections
        WHERE school_id = :school_id
          AND academic_year_id = :year_id
          AND class_id = :class_id
          AND name = :name
        LIMIT 1
    """), {
        "school_id": school_id,
        "year_id": year_id,
        "class_id": class_id,
        "name": section_name,
    }).scalar_one_or_none()
    if section_id is None:
        section_id = connection.execute(text("""
            INSERT INTO sections (school_id, academic_year_id, class_id, name)
            VALUES (:school_id, :year_id, :class_id, :name)
            RETURNING id
        """), {
            "school_id": school_id,
            "year_id": year_id,
            "class_id": class_id,
            "name": section_name,
        }).scalar_one()
    return section_id


def _seed_student(connection, school_id, year_id, section_id, school_tag: str,
                  grade: int, section_name: str, student_number: int,
                  sequence: int) -> tuple[bool, int]:
    """Ensure one profile, guardian link, and enrollment exist."""
    section_code = section_name.lower()
    key = f"{school_tag}.g{grade:02d}{section_code}{student_number:02d}"
    student_email = f"sample.{key}@student.example.com"
    parent_email = f"sample.{key}.guardian@example.com"
    legacy_parent_email = f"sample.{key}.guardian@example.test"
    admission_number = f"SMP-{school_tag.upper()}-2627-G{grade:02d}-{section_name}{student_number:02d}"

    student = connection.execute(text("""
        SELECT id, admission_number, email::text AS email
        FROM students
        WHERE school_id = :school_id
          AND (lower(email::text) = lower(:email) OR admission_number = :admission_number)
        ORDER BY (admission_number = :admission_number) DESC, created_at
        LIMIT 1
    """), {
        "school_id": school_id,
        "email": student_email,
        "admission_number": admission_number,
    }).mappings().one_or_none()

    first_name = FIRST_NAMES[(student_number - 1) % len(FIRST_NAMES)]
    last_name = LAST_NAMES[(student_number - 1) % len(LAST_NAMES)]
    sample_dob = date(2026 - (grade + 5), (student_number - 1) % 12 + 1, student_number)
    repaired_emails = 0

    if student is None:
        student_id = connection.execute(text("""
            INSERT INTO students (
                school_id, admission_number, first_name, middle_name, last_name,
                admission_date, email, phone, status, board_of_study,
                date_of_birth, gender, nationality, country, medium_of_study
            ) VALUES (
                :school_id, :admission_number, :first_name, NULL, :last_name,
                :admission_date, :email, :phone, 'ACTIVE', 'CBSE',
                :date_of_birth, :gender, 'Indian', 'IN', 'English'
            )
            RETURNING id
        """), {
            "school_id": school_id,
            "admission_number": admission_number,
            "first_name": first_name,
            "last_name": last_name,
            "admission_date": YEAR_START,
            "email": student_email,
            "phone": f"0000000{sequence:03d}",
            "date_of_birth": sample_dob,
            "gender": "MALE" if student_number % 2 else "FEMALE",
        }).scalar_one()
        added = True
    else:
        if student["admission_number"] != admission_number:
            raise ValueError(
                f"Sample email {student_email} already belongs to a different admission number."
            )
        student_id = student["id"]
        added = False
        if (student["email"] or "").lower() != student_email.lower():
            connection.execute(text("""
                UPDATE students
                SET email = :email, updated_at = CURRENT_TIMESTAMP
                WHERE id = :student_id AND school_id = :school_id
            """), {
                "email": student_email,
                "student_id": student_id,
                "school_id": school_id,
            })
            repaired_emails += 1

    enrollment = connection.execute(text("""
        SELECT id, section_id
        FROM student_enrollments
        WHERE school_id = :school_id
          AND student_id = :student_id
          AND academic_year_id = :year_id
        LIMIT 1
    """), {
        "school_id": school_id,
        "student_id": student_id,
        "year_id": year_id,
    }).mappings().one_or_none()
    if enrollment is None:
        connection.execute(text("""
            INSERT INTO student_enrollments (
                school_id, student_id, academic_year_id, section_id,
                enrollment_date, status
            ) VALUES (
                :school_id, :student_id, :year_id, :section_id,
                :enrollment_date, 'ACTIVE'
            )
        """), {
            "school_id": school_id,
            "student_id": student_id,
            "year_id": year_id,
            "section_id": section_id,
            "enrollment_date": YEAR_START,
        })
    elif enrollment["section_id"] != section_id:
        raise ValueError(
            f"Sample student {student_email} is already enrolled in another section for {ACADEMIC_YEAR}."
        )

    parent = connection.execute(text("""
        SELECT id, email::text AS email FROM parents
        WHERE school_id = :school_id
          AND lower(email::text) IN (lower(:email), lower(:legacy_email))
        ORDER BY (lower(email::text) = lower(:email)) DESC, created_at
        LIMIT 1
    """), {
        "school_id": school_id,
        "email": parent_email,
        "legacy_email": legacy_parent_email,
    }).mappings().one_or_none()
    if parent is None:
        parent = connection.execute(text("""
            INSERT INTO parents (school_id, first_name, last_name, email, phone)
            VALUES (
                :school_id, 'Sample Guardian', :last_name, :email, :phone
            )
            RETURNING id
        """), {
            "school_id": school_id,
            "last_name": last_name,
            "email": parent_email,
            "phone": f"0000001{sequence:03d}",
        }).scalar_one()
    else:
        parent_id = parent["id"]
        if (parent["email"] or "").lower() != parent_email.lower():
            connection.execute(text("""
                UPDATE parents
                SET email = :email, updated_at = CURRENT_TIMESTAMP
                WHERE id = :parent_id AND school_id = :school_id
            """), {
                "email": parent_email,
                "parent_id": parent_id,
                "school_id": school_id,
            })
            repaired_emails += 1
        parent = parent_id

    parent_link_exists = connection.execute(text("""
        SELECT 1 FROM student_parents
        WHERE school_id = :school_id
          AND student_id = :student_id
          AND parent_id = :parent_id
        LIMIT 1
    """), {
        "school_id": school_id,
        "student_id": student_id,
        "parent_id": parent,
    }).scalar_one_or_none()
    if parent_link_exists is None:
        connection.execute(text("""
            INSERT INTO student_parents (
                school_id, student_id, parent_id, relationship,
                is_primary, can_pick_up, receives_notifications
            ) VALUES (
                :school_id, :student_id, :parent_id, 'Guardian',
                TRUE, TRUE, TRUE
            )
        """), {
            "school_id": school_id,
            "student_id": student_id,
            "parent_id": parent,
        })

    return added, repaired_emails


def seed(connection, school_id, *, make_current: bool) -> tuple[int, int, int]:
    school = connection.execute(text("""
        SELECT id FROM schools WHERE id = :school_id AND is_active = TRUE
    """), {"school_id": school_id}).scalar_one_or_none()
    if school is None:
        raise ValueError(f"No active school found with ID {school_id}.")

    school_tag = school_id.hex[:8]
    year_id = _academic_year(connection, school_id, make_current)
    created = 0
    repaired_emails = 0
    for grade in GRADES:
        for section_name in SECTIONS:
            section_id = _class_section(connection, school_id, year_id, grade, section_name)
            for student_number in range(1, STUDENTS_PER_SECTION + 1):
                sequence = (
                    ((grade - 1) * len(SECTIONS) + SECTIONS.index(section_name))
                    * STUDENTS_PER_SECTION + student_number
                )
                student_created, student_email_repairs = _seed_student(
                    connection, school_id, year_id, section_id, school_tag,
                    grade, section_name, student_number, sequence,
                )
                if student_created:
                    created += 1
                repaired_emails += student_email_repairs
    total = len(GRADES) * len(SECTIONS) * STUDENTS_PER_SECTION
    return created, total, repaired_emails


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--school-id", required=True, type=UUID, help="UUID of the active school to seed")
    parser.add_argument("--apply", action="store_true", help="commit seed data; default is preview only")
    parser.add_argument(
        "--make-current",
        action="store_true",
        help="make 2026-2027 the school's current year (also clears any other current year)",
    )
    args = parser.parse_args()

    if engine.dialect.name != "postgresql":
        raise SystemExit("This seed script requires the configured PostgreSQL database.")

    with engine.connect() as connection:
        transaction = connection.begin()
        try:
            created, total, repaired_emails = seed(
                connection, args.school_id, make_current=args.make_current
            )
            if args.apply:
                transaction.commit()
            else:
                transaction.rollback()
        except Exception:
            transaction.rollback()
            raise

    action = "Applied" if args.apply else "Preview"
    print(f"{action}: {total} sample students across 24 sections for {ACADEMIC_YEAR}.")
    if args.apply:
        print(f"Added {created} student profiles; corrected {repaired_emails} sample email address(es).")
    else:
        print(f"Would add {created} student profiles and correct {repaired_emails} sample email address(es).")
    if not args.apply:
        print("Preview only. Pass --apply to save these changes.")


if __name__ == "__main__":
    main()
