"""Align existing student IDs with the grade + board format used by the UI.

Run without arguments to preview the number of updates. Add ``--apply`` to
write changes to the configured PostgreSQL database.
"""

import argparse
import re
from collections import defaultdict

from sqlalchemy import text

from app.core.database import engine


STUDENT_ROWS = text("""
    SELECT
        s.id,
        s.school_id,
        s.student_identifier,
        s.board_of_study,
        COALESCE(c.name || '-' || sec.name, 'Not assigned') AS grade
    FROM students s
    LEFT JOIN LATERAL (
        SELECT se.section_id
        FROM student_enrollments se
        WHERE se.student_id = s.id AND se.school_id = s.school_id
        ORDER BY (
            se.academic_year_id = (
                SELECT ay.id
                FROM academic_years ay
                WHERE ay.school_id = s.school_id AND ay.is_current = TRUE
                LIMIT 1
            )
        ) DESC, (se.status = 'ACTIVE') DESC,
        se.enrollment_date DESC, se.created_at DESC
        LIMIT 1
    ) enrollment ON TRUE
    LEFT JOIN sections sec
        ON sec.id = enrollment.section_id AND sec.school_id = s.school_id
    LEFT JOIN classes c
        ON c.id = sec.class_id AND c.school_id = s.school_id
    ORDER BY s.school_id, s.admission_date NULLS LAST,
        s.created_at NULLS LAST, s.id
""")


def _student_prefix(grade: str, board: str) -> str:
    grade_code = re.sub(r"^Grade\s+", "G", grade.strip(), flags=re.IGNORECASE)
    grade_code = re.sub(r"[^A-Z0-9]", "", grade_code.upper())
    board_code = re.sub(r"[^A-Z0-9]", "", board.upper())
    return f"{grade_code}{board_code}"


def _plan_updates(rows):
    groups = defaultdict(list)
    skipped = 0
    for row in rows:
        grade = (row["grade"] or "").strip()
        board = (row["board_of_study"] or "").strip()
        if not grade or grade == "Not assigned" or not board:
            skipped += 1
            continue
        prefix = _student_prefix(grade, board)
        if not prefix:
            skipped += 1
            continue
        groups[(row["school_id"], prefix)].append(row)

    updates = []
    for (_school_id, prefix), group in groups.items():
        pattern = re.compile(rf"^{re.escape(prefix)}(\d+)$")
        used_ids = set()
        highest_sequence = 0
        pending = []

        for row in group:
            current_id = (row["student_identifier"] or "").strip()
            match = pattern.fullmatch(current_id)
            if match and current_id not in used_ids:
                used_ids.add(current_id)
                highest_sequence = max(highest_sequence, int(match.group(1)))
            else:
                pending.append(row)

        for row in pending:
            highest_sequence += 1
            new_id = f"{prefix}{highest_sequence:04d}"
            while new_id in used_ids:
                highest_sequence += 1
                new_id = f"{prefix}{highest_sequence:04d}"
            used_ids.add(new_id)
            updates.append({
                "student_id": row["id"],
                "school_id": row["school_id"],
                "new_id": new_id,
            })

    return updates, skipped


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--apply",
        action="store_true",
        help="write the planned IDs to the database; default is preview only",
    )
    args = parser.parse_args()

    if engine.dialect.name != "postgresql":
        raise SystemExit("This backfill requires the configured PostgreSQL database.")

    with engine.begin() as connection:
        rows = connection.execute(STUDENT_ROWS).mappings().all()
        updates, skipped = _plan_updates(rows)
        if args.apply and updates:
            connection.execute(text("""
                UPDATE students
                SET student_identifier = :new_id,
                    updated_at = CURRENT_TIMESTAMP
                WHERE id = :student_id AND school_id = :school_id
            """), updates)

    action = "Updated" if args.apply else "Would update"
    print(f"{action} {len(updates)} Student ID(s); skipped {skipped} record(s) without a grade or board.")
    if not args.apply:
        print("Preview only. Pass --apply to save these changes.")


if __name__ == "__main__":
    main()
