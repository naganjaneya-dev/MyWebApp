from datetime import date
from decimal import Decimal
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import bindparam, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.students import _school_id_for_user
from app.core.database import get_db
from app.core.dependencies import get_current_user
from app.schemas.fee import (
    FeeInvoiceClassCreate,
    FeeInvoiceClassResult,
    FeeInvoiceCreate,
    FeeInvoiceRead,
    FeeSummary,
    PaymentCreate,
    PaymentRead,
)


router = APIRouter(prefix="/fees", tags=["Fees and Invoices"])


_INVOICE_SELECT = """
    SELECT
        sf.id,
        'INV-' || to_char(sf.created_at, 'YYYY') || '-' ||
            upper(substr(replace(sf.id::text, '-', ''), 1, 8)) AS invoice_number,
        sf.student_id,
        concat_ws(' ', s.first_name, s.middle_name, s.last_name) AS student_name,
        fs.academic_year_id,
        ay.name AS academic_year,
        fs.class_id,
        c.name AS class_name,
        sec.id AS section_id,
        sec.name AS section_name,
        COALESCE(concat_ws(' - ', c.name, sec.name), 'Not assigned') AS grade,
        ft.name AS fee_title,
        sf.amount_due,
        sf.amount_paid,
        GREATEST(sf.amount_due - sf.amount_paid, 0) AS balance,
        fs.due_date,
        CASE
            WHEN sf.status IN ('WAIVED', 'CANCELLED') THEN sf.status
            WHEN sf.amount_paid >= sf.amount_due THEN 'PAID'
            WHEN fs.due_date < CURRENT_DATE THEN 'OVERDUE'
            WHEN sf.amount_paid > 0 THEN 'PARTIAL'
            ELSE 'PENDING'
        END AS status,
        sf.created_at
    FROM student_fees sf
    JOIN students s
      ON s.id = sf.student_id AND s.school_id = sf.school_id
    JOIN fee_structures fs
      ON fs.id = sf.fee_structure_id AND fs.school_id = sf.school_id
    JOIN fee_types ft
      ON ft.id = fs.fee_type_id AND ft.school_id = sf.school_id
    JOIN academic_years ay
      ON ay.id = fs.academic_year_id AND ay.school_id = sf.school_id
    JOIN classes c
      ON c.id = fs.class_id AND c.school_id = sf.school_id
    LEFT JOIN LATERAL (
        SELECT se.section_id
        FROM student_enrollments se
        JOIN sections enrolled_section
          ON enrolled_section.id = se.section_id
         AND enrolled_section.school_id = se.school_id
         AND enrolled_section.class_id = fs.class_id
        WHERE se.student_id = s.id
          AND se.school_id = s.school_id
          AND se.academic_year_id = fs.academic_year_id
        ORDER BY (se.status = 'ACTIVE') DESC,
                 se.enrollment_date DESC,
                 se.created_at DESC
        LIMIT 1
    ) enrollment ON TRUE
    LEFT JOIN sections sec
      ON sec.id = enrollment.section_id AND sec.school_id = s.school_id
    WHERE sf.school_id = :school_id
    {invoice_filter}
    {parent_filter}
"""


def _back_office_required(current_user: dict) -> dict:
    role = str(current_user.get("role", "")).strip().lower().replace("-", "_").replace(" ", "_")
    if role not in {"back_office", "accountant"}:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only Back Office staff can manage fee invoices and payments.",
        )
    return current_user


def _profile_id_for_user(db: Session, table: str, school_id, current_user: dict):
    if table != "parents":
        raise ValueError("Unexpected profile table")
    email = str(current_user.get("sub", "")).strip()
    user_id = db.execute(text("""
        SELECT id FROM users WHERE lower(email::text) = lower(:email) LIMIT 1
    """), {"email": email}).scalar_one_or_none()
    if user_id is None:
        raise HTTPException(status_code=401, detail="The signed-in account could not be resolved.")

    profile_id = db.execute(text(f"""
        SELECT id
        FROM {table}
        WHERE school_id = :school_id
          AND (user_id = :user_id OR lower(email::text) = lower(:email))
        ORDER BY (user_id = :user_id) DESC NULLS LAST
        LIMIT 1
    """), {"school_id": school_id, "user_id": user_id, "email": email}).scalar_one_or_none()
    if profile_id is None:
        raise HTTPException(
            status_code=403,
            detail=f"This {table[:-1]} login is not linked to a profile at this school.",
        )
    return profile_id


def _fee_access_scope(db: Session, current_user: dict):
    role = str(current_user.get("role", "")).strip().lower().replace("-", "_").replace(" ", "_")
    if role == "parent":
        school_id = _school_id_for_user(db, current_user)
        return school_id, _profile_id_for_user(db, "parents", school_id, current_user)
    _back_office_required(current_user)
    return _school_id_for_user(db, current_user), None


def _invoice_rows(
    db: Session,
    school_id,
    invoice_id: UUID | None = None,
    parent_id: UUID | None = None,
):
    invoice_filter = "AND sf.id = :invoice_id" if invoice_id else ""
    parent_filter = """
        AND EXISTS (
            SELECT 1
            FROM student_parents sp
            WHERE sp.school_id = sf.school_id
              AND sp.student_id = sf.student_id
              AND sp.parent_id = :parent_id
        )
    """ if parent_id else ""
    query = _INVOICE_SELECT.format(invoice_filter=invoice_filter, parent_filter=parent_filter)
    params = {"school_id": school_id}
    if invoice_id:
        params["invoice_id"] = invoice_id
    if parent_id:
        params["parent_id"] = parent_id
    query += " ORDER BY fs.due_date NULLS LAST, sf.created_at DESC, s.first_name"
    return db.execute(text(query), params).mappings().all()


def _get_invoice(db: Session, school_id, invoice_id: UUID, parent_id: UUID | None = None):
    invoice = next(iter(_invoice_rows(db, school_id, invoice_id, parent_id)), None)
    if invoice is None:
        raise HTTPException(status_code=404, detail="Invoice not found.")
    return invoice


@router.get("/summary", response_model=FeeSummary)
def get_fee_summary(
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    _back_office_required(current_user)
    school_id = _school_id_for_user(db, current_user)
    invoices = db.execute(text("""
        SELECT
            COALESCE(SUM(GREATEST(sf.amount_due - sf.amount_paid, 0)) FILTER (
                WHERE sf.status NOT IN ('PAID', 'WAIVED', 'CANCELLED')
            ), 0) AS outstanding_balance,
            COUNT(*) FILTER (
                WHERE sf.status NOT IN ('PAID', 'WAIVED', 'CANCELLED')
                  AND sf.amount_due > sf.amount_paid
            ) AS outstanding_invoices,
            MIN(fs.due_date) FILTER (
                WHERE sf.status NOT IN ('PAID', 'WAIVED', 'CANCELLED')
                  AND sf.amount_due > sf.amount_paid
            ) AS next_due_date
        FROM student_fees sf
        JOIN fee_structures fs
          ON fs.id = sf.fee_structure_id AND fs.school_id = sf.school_id
        WHERE sf.school_id = :school_id
    """), {"school_id": school_id}).mappings().one()
    payments = db.execute(text("""
        SELECT
            COALESCE(SUM(amount), 0) AS paid_this_year,
            COUNT(*) AS payments_this_year
        FROM payments
        WHERE school_id = :school_id
          AND status = 'SUCCESS'
          AND payment_date >= date_trunc('year', CURRENT_DATE)
          AND payment_date < date_trunc('year', CURRENT_DATE) + INTERVAL '1 year'
    """), {"school_id": school_id}).mappings().one()
    academic_year = db.execute(text("""
        SELECT name
        FROM academic_years
        WHERE school_id = :school_id
        ORDER BY is_current DESC, start_date DESC
        LIMIT 1
    """), {"school_id": school_id}).scalar_one_or_none()

    return {
        "outstanding_balance": invoices["outstanding_balance"],
        "paid_this_year": payments["paid_this_year"],
        "payments_this_year": int(payments["payments_this_year"] or 0),
        "outstanding_invoices": int(invoices["outstanding_invoices"] or 0),
        "next_due_date": invoices["next_due_date"],
        "academic_year": academic_year,
    }


@router.get("/invoices", response_model=list[FeeInvoiceRead])
def list_fee_invoices(
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    _back_office_required(current_user)
    school_id = _school_id_for_user(db, current_user)
    return _invoice_rows(db, school_id)


@router.get("/classes")
def list_fee_invoice_classes(
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    _back_office_required(current_user)
    school_id = _school_id_for_user(db, current_user)
    academic_year = db.execute(text("""
        SELECT id, name
        FROM academic_years
        WHERE school_id = :school_id
        ORDER BY is_current DESC, start_date DESC
        LIMIT 1
    """), {"school_id": school_id}).mappings().one_or_none()
    if academic_year is None:
        return []

    classes = [dict(row) for row in db.execute(text("""
        SELECT c.id AS class_id, c.name AS class_name,
               COUNT(DISTINCT s.id) AS student_count
        FROM classes c
        JOIN sections sec
          ON sec.school_id = c.school_id
         AND sec.class_id = c.id
         AND sec.academic_year_id = :academic_year_id
        JOIN student_enrollments se
          ON se.school_id = sec.school_id
         AND se.section_id = sec.id
         AND se.academic_year_id = :academic_year_id
         AND se.status = 'ACTIVE'
        JOIN students s
          ON s.school_id = se.school_id
         AND s.id = se.student_id
         AND s.status = 'ACTIVE'
        WHERE c.school_id = :school_id
        GROUP BY c.id, c.name, c.display_order
        ORDER BY c.display_order NULLS LAST, c.name
    """), {
        "school_id": school_id,
        "academic_year_id": academic_year["id"],
    }).mappings().all()]
    return [
        {
            **class_item,
            "academic_year_id": academic_year["id"],
            "academic_year": academic_year["name"],
        }
        for class_item in classes
    ]


@router.get("/items")
def list_fee_items(
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    _back_office_required(current_user)
    school_id = _school_id_for_user(db, current_user)
    return [dict(row) for row in db.execute(text("""
        SELECT id, name, description
        FROM fee_types
        WHERE school_id = :school_id
        ORDER BY name
    """), {"school_id": school_id}).mappings().all()]


@router.post(
    "/invoices/class",
    response_model=FeeInvoiceClassResult,
    status_code=status.HTTP_201_CREATED,
)
def create_class_fee_invoice(
    payload: FeeInvoiceClassCreate,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    _back_office_required(current_user)
    school_id = _school_id_for_user(db, current_user)
    class_info = db.execute(text("""
        SELECT c.id AS class_id, c.name AS class_name, ay.id AS academic_year_id,
               ay.name AS academic_year
        FROM classes c
        JOIN academic_years ay ON ay.school_id = c.school_id
        WHERE c.school_id = :school_id
          AND c.id = :class_id
          AND ay.id = :academic_year_id
    """), {
        "school_id": school_id,
        "class_id": payload.class_id,
        "academic_year_id": payload.academic_year_id,
    }).mappings().one_or_none()
    if class_info is None:
        raise HTTPException(status_code=404, detail="The selected class or academic year was not found.")

    student_ids = db.execute(text("""
        SELECT DISTINCT s.id
        FROM students s
        JOIN student_enrollments se
          ON se.school_id = s.school_id AND se.student_id = s.id
        JOIN sections sec
          ON sec.school_id = se.school_id AND sec.id = se.section_id
        WHERE s.school_id = :school_id
          AND s.status = 'ACTIVE'
          AND se.status = 'ACTIVE'
          AND se.academic_year_id = :academic_year_id
          AND sec.academic_year_id = :academic_year_id
          AND sec.class_id = :class_id
        ORDER BY s.id
    """), {
        "school_id": school_id,
        "academic_year_id": payload.academic_year_id,
        "class_id": payload.class_id,
    }).scalars().all()
    if not student_ids:
        raise HTTPException(status_code=409, detail="There are no actively enrolled students in the selected class.")

    try:
        created_count = 0
        existing_count = 0
        for fee_item in payload.fee_items:
            fee_type_id = db.execute(text("""
                INSERT INTO fee_types (school_id, name, description)
                VALUES (:school_id, :name, :description)
                ON CONFLICT (school_id, name)
                DO UPDATE SET description = COALESCE(fee_types.description, EXCLUDED.description)
                RETURNING id
            """), {
                "school_id": school_id,
                "name": fee_item,
                "description": payload.description,
            }).scalar_one()

            fee_structure = db.execute(text("""
                SELECT id, amount, due_date
                FROM fee_structures
                WHERE school_id = :school_id
                  AND academic_year_id = :academic_year_id
                  AND class_id = :class_id
                  AND fee_type_id = :fee_type_id
                FOR UPDATE
            """), {
                "school_id": school_id,
                "academic_year_id": payload.academic_year_id,
                "class_id": payload.class_id,
                "fee_type_id": fee_type_id,
            }).mappings().first()

            if fee_structure:
                if Decimal(fee_structure["amount"]) != payload.amount or fee_structure["due_date"] != payload.due_date:
                    raise HTTPException(
                        status_code=409,
                        detail=f'Fee item "{fee_item}" already has a different amount or due date for the selected class and year.',
                    )
                fee_structure_id = fee_structure["id"]
            else:
                fee_structure_id = db.execute(text("""
                    INSERT INTO fee_structures (
                        school_id, academic_year_id, class_id, fee_type_id, amount, due_date
                    ) VALUES (
                        :school_id, :academic_year_id, :class_id, :fee_type_id, :amount, :due_date
                    )
                    RETURNING id
                """), {
                    "school_id": school_id,
                    "academic_year_id": payload.academic_year_id,
                    "class_id": payload.class_id,
                    "fee_type_id": fee_type_id,
                    "amount": payload.amount,
                    "due_date": payload.due_date,
                }).scalar_one()

            existing_ids = set(db.execute(text("""
                SELECT student_id
                FROM student_fees
                WHERE school_id = :school_id
                  AND fee_structure_id = :fee_structure_id
                  AND student_id IN :student_ids
            """).bindparams(bindparam("student_ids", expanding=True)), {
                "school_id": school_id,
                "fee_structure_id": fee_structure_id,
                "student_ids": student_ids,
            }).scalars().all())

            new_student_ids = [student_id for student_id in student_ids if student_id not in existing_ids]
            for student_id in new_student_ids:
                db.execute(text("""
                    INSERT INTO student_fees (
                        school_id, student_id, fee_structure_id, amount_due, amount_paid, status
                    ) VALUES (
                        :school_id, :student_id, :fee_structure_id, :amount, 0, 'PENDING'
                    )
                """), {
                    "school_id": school_id,
                    "student_id": student_id,
                    "fee_structure_id": fee_structure_id,
                    "amount": payload.amount,
                })
            created_count += len(new_student_ids)
            existing_count += len(existing_ids)

        db.commit()
        return {
            "class_id": class_info["class_id"],
            "class_name": class_info["class_name"],
            "academic_year": class_info["academic_year"],
            "fee_items": payload.fee_items,
            "student_count": len(student_ids),
            "fee_item_count": len(payload.fee_items),
            "target_count": len(student_ids) * len(payload.fee_items),
            "created_count": created_count,
            "existing_count": existing_count,
        }
    except HTTPException:
        db.rollback()
        raise
    except IntegrityError as error:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail="One or more students already have a matching invoice. Refresh the fee ledger and try again.",
        ) from error
    except Exception:
        db.rollback()
        raise


@router.get("/parent/invoices", response_model=list[FeeInvoiceRead])
def list_parent_fee_invoices(
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    if str(current_user.get("role", "")).strip().lower() != "parent":
        raise HTTPException(status_code=403, detail="Parent access is required.")
    school_id = _school_id_for_user(db, current_user)
    parent_id = _profile_id_for_user(db, "parents", school_id, current_user)
    return _invoice_rows(db, school_id, parent_id=parent_id)


@router.get("/parent/summary", response_model=FeeSummary)
def get_parent_fee_summary(
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    if str(current_user.get("role", "")).strip().lower() != "parent":
        raise HTTPException(status_code=403, detail="Parent access is required.")
    school_id = _school_id_for_user(db, current_user)
    parent_id = _profile_id_for_user(db, "parents", school_id, current_user)
    invoices = db.execute(text("""
        SELECT
            COALESCE(SUM(GREATEST(sf.amount_due - sf.amount_paid, 0)) FILTER (
                WHERE sf.status NOT IN ('PAID', 'WAIVED', 'CANCELLED')
                  AND sf.amount_due > sf.amount_paid
            ), 0) AS outstanding_balance,
            COUNT(*) FILTER (
                WHERE sf.status NOT IN ('PAID', 'WAIVED', 'CANCELLED')
                  AND sf.amount_due > sf.amount_paid
            ) AS outstanding_invoices,
            MIN(fs.due_date) FILTER (
                WHERE sf.status NOT IN ('PAID', 'WAIVED', 'CANCELLED')
                  AND sf.amount_due > sf.amount_paid
            ) AS next_due_date
        FROM student_fees sf
        JOIN fee_structures fs
          ON fs.id = sf.fee_structure_id AND fs.school_id = sf.school_id
        JOIN student_parents sp
          ON sp.school_id = sf.school_id AND sp.student_id = sf.student_id
        WHERE sf.school_id = :school_id AND sp.parent_id = :parent_id
    """), {"school_id": school_id, "parent_id": parent_id}).mappings().one()
    payments = db.execute(text("""
        SELECT COALESCE(SUM(p.amount), 0) AS paid_this_year, COUNT(*) AS payments_this_year
        FROM payments p
        JOIN student_fees sf
          ON sf.school_id = p.school_id AND sf.id = p.student_fee_id
        JOIN student_parents sp
          ON sp.school_id = sf.school_id AND sp.student_id = sf.student_id
        WHERE p.school_id = :school_id
          AND sp.parent_id = :parent_id
          AND p.status = 'SUCCESS'
          AND p.payment_date >= date_trunc('year', CURRENT_DATE)
          AND p.payment_date < date_trunc('year', CURRENT_DATE) + INTERVAL '1 year'
    """), {"school_id": school_id, "parent_id": parent_id}).mappings().one()
    return {
        "outstanding_balance": invoices["outstanding_balance"],
        "paid_this_year": payments["paid_this_year"],
        "payments_this_year": int(payments["payments_this_year"] or 0),
        "outstanding_invoices": int(invoices["outstanding_invoices"] or 0),
        "next_due_date": invoices["next_due_date"],
    }


@router.post(
    "/invoices",
    response_model=FeeInvoiceRead,
    status_code=status.HTTP_201_CREATED,
)
def create_fee_invoice(
    payload: FeeInvoiceCreate,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    _back_office_required(current_user)
    school_id = _school_id_for_user(db, current_user)

    enrollment = db.execute(text("""
        SELECT se.academic_year_id, sec.class_id
        FROM students s
        JOIN LATERAL (
            SELECT se.academic_year_id, se.section_id
            FROM student_enrollments se
            WHERE se.student_id = s.id
              AND se.school_id = s.school_id
              AND se.status = 'ACTIVE'
            ORDER BY se.enrollment_date DESC, se.created_at DESC
            LIMIT 1
        ) se ON TRUE
        JOIN sections sec
          ON sec.id = se.section_id AND sec.school_id = s.school_id
        WHERE s.id = :student_id AND s.school_id = :school_id
          AND s.status = 'ACTIVE'
    """), {
        "student_id": payload.student_id,
        "school_id": school_id,
    }).mappings().first()
    if enrollment is None:
        raise HTTPException(
            status_code=404,
            detail="Active student or current class enrollment not found.",
        )

    try:
        fee_type_id = db.execute(text("""
            INSERT INTO fee_types (school_id, name, description)
            VALUES (:school_id, :name, :description)
            ON CONFLICT (school_id, name)
            DO UPDATE SET description = COALESCE(fee_types.description, EXCLUDED.description)
            RETURNING id
        """), {
            "school_id": school_id,
            "name": payload.title,
            "description": payload.description,
        }).scalar_one()

        fee_structure = db.execute(text("""
            SELECT id, amount, due_date
            FROM fee_structures
            WHERE school_id = :school_id
              AND academic_year_id = :academic_year_id
              AND class_id = :class_id
              AND fee_type_id = :fee_type_id
            FOR UPDATE
        """), {
            "school_id": school_id,
            "academic_year_id": enrollment["academic_year_id"],
            "class_id": enrollment["class_id"],
            "fee_type_id": fee_type_id,
        }).mappings().first()

        if fee_structure:
            if Decimal(fee_structure["amount"]) != payload.amount or fee_structure["due_date"] != payload.due_date:
                raise HTTPException(
                    status_code=409,
                    detail="This fee type already has a different amount or due date for the student's class and year.",
                )
            fee_structure_id = fee_structure["id"]
        else:
            fee_structure_id = db.execute(text("""
                INSERT INTO fee_structures (
                    school_id, academic_year_id, class_id, fee_type_id, amount, due_date
                ) VALUES (
                    :school_id, :academic_year_id, :class_id, :fee_type_id, :amount, :due_date
                )
                RETURNING id
            """), {
                "school_id": school_id,
                "academic_year_id": enrollment["academic_year_id"],
                "class_id": enrollment["class_id"],
                "fee_type_id": fee_type_id,
                "amount": payload.amount,
                "due_date": payload.due_date,
            }).scalar_one()

        existing_invoice = db.execute(text("""
            SELECT id
            FROM student_fees
            WHERE school_id = :school_id
              AND student_id = :student_id
              AND fee_structure_id = :fee_structure_id
        """), {
            "school_id": school_id,
            "student_id": payload.student_id,
            "fee_structure_id": fee_structure_id,
        }).scalar_one_or_none()
        if existing_invoice is not None:
            raise HTTPException(
                status_code=409,
                detail="An invoice for this fee type already exists for this student and academic year.",
            )

        invoice_id = db.execute(text("""
            INSERT INTO student_fees (
                school_id, student_id, fee_structure_id, amount_due, amount_paid, status
            ) VALUES (
                :school_id, :student_id, :fee_structure_id, :amount, 0, 'PENDING'
            )
            RETURNING id
        """), {
            "school_id": school_id,
            "student_id": payload.student_id,
            "fee_structure_id": fee_structure_id,
            "amount": payload.amount,
        }).scalar_one()
        db.commit()
        return _get_invoice(db, school_id, invoice_id)
    except HTTPException:
        db.rollback()
        raise
    except IntegrityError as error:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail="A matching fee invoice already exists. Refresh the invoice list and try again.",
        ) from error
    except Exception:
        db.rollback()
        raise


@router.post(
    "/invoices/{invoice_id}/payments",
    response_model=PaymentRead,
    status_code=status.HTTP_201_CREATED,
)
def record_invoice_payment(
    invoice_id: UUID,
    payload: PaymentCreate,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    school_id, parent_id = _fee_access_scope(db, current_user)
    if parent_id is not None:
        if not payload.parent_confirmation:
            raise HTTPException(
                status_code=422,
                detail="Confirm that the external transfer has already completed before recording it.",
            )
        if payload.payment_method not in {"CARD", "UPI", "BANK_TRANSFER", "ONLINE"}:
            raise HTTPException(
                status_code=422,
                detail="Parents can record only an externally completed card, UPI, or bank transfer.",
            )
        if not payload.transaction_reference or len(payload.transaction_reference.strip()) < 3:
            raise HTTPException(
                status_code=422,
                detail="Enter the transaction reference from the completed external payment.",
            )

    parent_invoice_filter = ""
    invoice_params = {"invoice_id": invoice_id, "school_id": school_id}
    if parent_id is not None:
        parent_invoice_filter = """
            AND EXISTS (
                SELECT 1
                FROM student_parents sp
                WHERE sp.school_id = student_fees.school_id
                  AND sp.student_id = student_fees.student_id
                  AND sp.parent_id = :parent_id
            )
        """
        invoice_params["parent_id"] = parent_id

    try:
        invoice = db.execute(text("""
            SELECT id, amount_due, amount_paid, status
            FROM student_fees
            WHERE id = :invoice_id AND school_id = :school_id
              {parent_invoice_filter}
            FOR UPDATE
        """.format(parent_invoice_filter=parent_invoice_filter)), invoice_params).mappings().first()
        if invoice is None:
            raise HTTPException(status_code=404, detail="Invoice not found.")

        reference = payload.transaction_reference or f"PAY-{date.today():%Y}-{uuid4().hex[:12].upper()}"
        existing_payment = db.execute(text("""
            SELECT id, student_fee_id, amount, payment_method, transaction_reference, payment_date, status
            FROM payments
            WHERE school_id = :school_id AND transaction_reference = :reference
            ORDER BY created_at
            LIMIT 1
        """), {"school_id": school_id, "reference": reference}).mappings().first()
        if existing_payment:
            if (
                existing_payment["student_fee_id"] == invoice_id
                and Decimal(existing_payment["amount"]) == payload.amount
                and existing_payment["payment_method"] == payload.payment_method
            ):
                db.commit()
                return existing_payment
            raise HTTPException(
                status_code=409,
                detail="That payment reference has already been used. Check the ledger before retrying.",
            )

        if invoice["status"] in {"WAIVED", "CANCELLED"}:
            raise HTTPException(status_code=409, detail="This invoice cannot accept payments.")

        balance = Decimal(invoice["amount_due"]) - Decimal(invoice["amount_paid"])
        if balance <= 0:
            raise HTTPException(status_code=409, detail="This invoice is already fully paid.")
        if payload.amount > balance:
            raise HTTPException(
                status_code=422,
                detail=f"Payment exceeds the remaining balance of {balance:.2f}.",
            )

        received_by = db.execute(text("""
            SELECT id FROM users WHERE lower(email::text) = lower(:email)
        """), {"email": current_user.get("sub", "")}).scalar_one_or_none()
        payment = db.execute(text("""
            INSERT INTO payments (
                school_id, student_fee_id, amount, payment_method,
                transaction_reference, received_by, status
            ) VALUES (
                :school_id, :invoice_id, :amount, :payment_method,
                :reference, :received_by, 'SUCCESS'
            )
            RETURNING id, student_fee_id, amount, payment_method,
                      transaction_reference, payment_date, status
        """), {
            "school_id": school_id,
            "invoice_id": invoice_id,
            "amount": payload.amount,
            "payment_method": payload.payment_method,
            "reference": reference,
            "received_by": received_by,
        }).mappings().one()

        new_amount_paid = Decimal(invoice["amount_paid"]) + payload.amount
        new_status = "PAID" if new_amount_paid >= Decimal(invoice["amount_due"]) else "PARTIAL"
        db.execute(text("""
            UPDATE student_fees
            SET amount_paid = :amount_paid, status = :status, updated_at = now()
            WHERE id = :invoice_id AND school_id = :school_id
        """), {
            "amount_paid": new_amount_paid,
            "status": new_status,
            "invoice_id": invoice_id,
            "school_id": school_id,
        })
        db.commit()
        return payment
    except HTTPException:
        db.rollback()
        raise
    except Exception:
        db.rollback()
        raise


@router.get("/invoices/{invoice_id}/payments", response_model=list[PaymentRead])
def list_invoice_payments(
    invoice_id: UUID,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    school_id, parent_id = _fee_access_scope(db, current_user)
    _get_invoice(db, school_id, invoice_id, parent_id)
    rows = db.execute(text("""
        SELECT id, student_fee_id, amount, payment_method,
               transaction_reference, payment_date, status
        FROM payments
        WHERE school_id = :school_id AND student_fee_id = :invoice_id
        ORDER BY payment_date DESC, created_at DESC
    """), {"school_id": school_id, "invoice_id": invoice_id}).mappings().all()
    return rows
