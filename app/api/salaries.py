from datetime import date
from decimal import Decimal, ROUND_HALF_UP
from threading import Lock
from typing import Any, Mapping
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.students import _school_id_for_user
from app.core.database import get_db
from app.core.dependencies import get_current_user
from app.schemas.salary import EmployeeSalaryPaymentCreate, EmployeeSalaryUpdate


router = APIRouter(prefix="/salaries", tags=["Employee Salaries"])

_salary_schema_ready = False
_salary_schema_lock = Lock()

# India payroll defaults. Professional tax differs by state and salary TDS depends
# on each employee's declarations, so those two figures are entered per employee.
PF_RATE = Decimal("0.12")
PF_WAGE_CEILING = Decimal("15000")
ESI_EMPLOYEE_RATE = Decimal("0.0075")
ESI_EMPLOYER_RATE = Decimal("0.0325")
ESI_WAGE_LIMIT = Decimal("21000")
_MONEY = Decimal("0.01")


def _money(value: object | None) -> Decimal:
    return Decimal(str(value or 0)).quantize(_MONEY, rounding=ROUND_HALF_UP)


def _back_office_required(current_user: dict) -> dict:
    role = _normalized_role(current_user)
    if role not in {"back_office", "accountant"}:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only Back Office staff can manage employee salaries.",
        )
    return current_user


def _normalized_role(current_user: dict) -> str:
    return str(current_user.get("role", "")).strip().lower().replace("-", "_").replace(" ", "_")


def _teacher_required(current_user: dict) -> dict:
    if _normalized_role(current_user) != "teacher":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only teachers can view their salary slips.",
        )
    return current_user


def _salary_year_viewer_required(current_user: dict) -> dict:
    if _normalized_role(current_user) not in {"back_office", "accountant", "teacher"}:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only Back Office staff and teachers can view payroll academic years.",
        )
    return current_user


def _current_teacher_id(db: Session, school_id: UUID, current_user: dict) -> UUID:
    email = str(current_user.get("sub", "")).strip()
    user_id = db.execute(text("""
        SELECT id FROM users WHERE lower(email::text) = lower(:email) LIMIT 1
    """), {"email": email}).scalar_one_or_none()
    if user_id is None:
        raise HTTPException(status_code=401, detail="The signed-in account could not be resolved.")
    teacher_id = db.execute(text("""
        SELECT id FROM teachers
        WHERE school_id = :school_id
          AND (user_id = :user_id OR lower(email::text) = lower(:email))
        ORDER BY (user_id = :user_id) DESC NULLS LAST
        LIMIT 1
    """), {"school_id": school_id, "user_id": user_id, "email": email}).scalar_one_or_none()
    if teacher_id is None:
        raise HTTPException(status_code=404, detail="No teacher profile is linked to this login.")
    return teacher_id


def _standard_earnings(gross_salary: Decimal) -> dict[str, Decimal]:
    """Use a transparent default split when a legacy gross-only salary exists."""
    basic_salary = _money(gross_salary * Decimal("0.50"))
    house_rent_allowance = _money(basic_salary * Decimal("0.40"))
    return {
        "basic_salary": basic_salary,
        "house_rent_allowance": house_rent_allowance,
        "conveyance_allowance": Decimal("0.00"),
        "special_allowance": _money(gross_salary - basic_salary - house_rent_allowance),
        "other_allowance": Decimal("0.00"),
    }


def _salary_structure(profile: Mapping[str, Any]) -> dict[str, Decimal | bool]:
    """Calculate a monthly salary structure and statutory contributions."""
    gross_earnings = _money(profile.get("monthly_salary"))
    supplied_earnings = {
        "basic_salary": profile.get("basic_salary"),
        "house_rent_allowance": profile.get("house_rent_allowance"),
        "conveyance_allowance": profile.get("conveyance_allowance"),
        "special_allowance": profile.get("special_allowance"),
        "other_allowance": profile.get("other_allowance"),
    }
    earnings = (
        {key: _money(value) for key, value in supplied_earnings.items()}
        if all(value is not None for value in supplied_earnings.values())
        else _standard_earnings(gross_earnings)
    )

    pf_enabled = profile.get("pf_enabled") is not False
    esi_enabled = profile.get("esi_enabled") is not False
    pf_wage = min(earnings["basic_salary"], PF_WAGE_CEILING) if pf_enabled else Decimal("0.00")
    employee_pf = _money(pf_wage * PF_RATE)
    employer_pf = _money(pf_wage * PF_RATE)
    esi_eligible = esi_enabled and gross_earnings <= ESI_WAGE_LIMIT
    employee_esi = _money(gross_earnings * ESI_EMPLOYEE_RATE) if esi_eligible else Decimal("0.00")
    employer_esi = _money(gross_earnings * ESI_EMPLOYER_RATE) if esi_eligible else Decimal("0.00")
    professional_tax = _money(profile.get("professional_tax"))
    income_tax_tds = _money(profile.get("income_tax_tds"))
    other_deductions = _money(profile.get("other_deductions"))
    total_deductions = _money(
        employee_pf + employee_esi + professional_tax + income_tax_tds + other_deductions
    )

    return {
        "gross_earnings": gross_earnings,
        **earnings,
        "pf_enabled": pf_enabled,
        "esi_enabled": esi_enabled,
        "employee_pf": employee_pf,
        "employee_esi": employee_esi,
        "professional_tax": professional_tax,
        "income_tax_tds": income_tax_tds,
        "other_deductions": other_deductions,
        "total_deductions": total_deductions,
        "net_pay": _money(max(gross_earnings - total_deductions, Decimal("0"))),
        "employer_pf": employer_pf,
        "employer_esi": employer_esi,
        "employer_contributions": _money(employer_pf + employer_esi),
        "total_employer_cost": _money(gross_earnings + employer_pf + employer_esi),
        "esi_eligible": esi_eligible,
    }


def _empty_salary_structure() -> dict[str, None]:
    return {
        key: None
        for key in (
            "gross_earnings", "basic_salary", "house_rent_allowance",
            "conveyance_allowance", "special_allowance", "other_allowance",
            "employee_pf", "employee_esi", "professional_tax", "income_tax_tds",
            "other_deductions", "total_deductions", "net_pay", "employer_pf",
            "employer_esi", "employer_contributions", "total_employer_cost",
        )
    }


_PAYMENT_SNAPSHOT_FIELDS = (
    "gross_earnings", "basic_salary", "house_rent_allowance",
    "conveyance_allowance", "special_allowance", "other_allowance",
    "employee_pf", "employee_esi", "professional_tax", "income_tax_tds",
    "other_deductions", "total_deductions", "net_pay", "employer_pf",
    "employer_esi", "employer_contributions", "total_employer_cost",
)


def _saved_salary_structure(
    row: Mapping[str, Any],
    fallback: Mapping[str, Any],
    prefix: str,
) -> dict[str, Any]:
    """Overlay a frozen salary structure when one is available."""
    structure = dict(fallback)
    for field in _PAYMENT_SNAPSHOT_FIELDS:
        value = row.get(f"{prefix}{field}")
        if value is not None:
            structure[field] = _money(value)
    return structure


def _payment_salary_structure(row: Mapping[str, Any], fallback: Mapping[str, Any]) -> dict[str, Any]:
    """Prefer the earnings and deductions saved with a completed payment."""
    return _saved_salary_structure(row, fallback, "payment_")


def _salary_slip_structure(row: Mapping[str, Any], fallback: Mapping[str, Any]) -> dict[str, Any]:
    """Prefer the salary structure frozen when the monthly slip was released."""
    return _saved_salary_structure(row, fallback, "slip_")


def _ensure_salary_schema(db: Session) -> None:
    global _salary_schema_ready
    if _salary_schema_ready:
        return

    with _salary_schema_lock:
        if _salary_schema_ready:
            return

        # Coordinate first-time setup across workers; IF NOT EXISTS alone does
        # not prevent PostgreSQL catalog races when two requests create a table.
        db.execute(text("SELECT pg_advisory_xact_lock(:lock_a, :lock_b)"), {
            "lock_a": 184702,
            "lock_b": 291043,
        })
        db.execute(text("""
            CREATE TABLE IF NOT EXISTS employee_salary_profiles (
                id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                school_id UUID NOT NULL REFERENCES schools (id) ON DELETE CASCADE,
                teacher_id UUID NOT NULL,
                monthly_salary NUMERIC(12, 2) NOT NULL CHECK (monthly_salary > 0),
                basic_salary NUMERIC(12, 2),
                house_rent_allowance NUMERIC(12, 2),
                conveyance_allowance NUMERIC(12, 2),
                special_allowance NUMERIC(12, 2),
                other_allowance NUMERIC(12, 2),
                pf_enabled BOOLEAN NOT NULL DEFAULT TRUE,
                esi_enabled BOOLEAN NOT NULL DEFAULT TRUE,
                professional_tax NUMERIC(12, 2) NOT NULL DEFAULT 0,
                income_tax_tds NUMERIC(12, 2) NOT NULL DEFAULT 0,
                other_deductions NUMERIC(12, 2) NOT NULL DEFAULT 0,
                created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
                updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
                CONSTRAINT employee_salary_profiles_teacher_fkey
                    FOREIGN KEY (school_id, teacher_id)
                    REFERENCES teachers (school_id, id) ON DELETE CASCADE,
                CONSTRAINT employee_salary_profiles_school_teacher_key
                    UNIQUE (school_id, teacher_id)
            )
        """))
        db.execute(text("""
            CREATE TABLE IF NOT EXISTS employee_salary_payments (
                id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                school_id UUID NOT NULL REFERENCES schools (id) ON DELETE CASCADE,
                teacher_id UUID NOT NULL,
                salary_month DATE NOT NULL CHECK (
                    salary_month = date_trunc('month', salary_month)::date
                ),
                amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
                payment_date DATE NOT NULL DEFAULT CURRENT_DATE,
                payment_method VARCHAR(30) NOT NULL CHECK (
                    payment_method IN ('CASH', 'BANK_TRANSFER', 'UPI', 'CHEQUE', 'OTHER')
                ),
                transaction_reference VARCHAR(100),
                notes VARCHAR(500),
                gross_earnings NUMERIC(12, 2),
                basic_salary NUMERIC(12, 2),
                house_rent_allowance NUMERIC(12, 2),
                conveyance_allowance NUMERIC(12, 2),
                special_allowance NUMERIC(12, 2),
                other_allowance NUMERIC(12, 2),
                net_pay NUMERIC(12, 2),
                employee_pf NUMERIC(12, 2),
                employee_esi NUMERIC(12, 2),
                employer_pf NUMERIC(12, 2),
                employer_esi NUMERIC(12, 2),
                professional_tax NUMERIC(12, 2),
                income_tax_tds NUMERIC(12, 2),
                other_deductions NUMERIC(12, 2),
                total_deductions NUMERIC(12, 2),
                employer_contributions NUMERIC(12, 2),
                total_employer_cost NUMERIC(12, 2),
                created_by UUID REFERENCES users (id) ON DELETE SET NULL,
                created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
                CONSTRAINT employee_salary_payments_teacher_fkey
                    FOREIGN KEY (school_id, teacher_id)
                    REFERENCES teachers (school_id, id) ON DELETE CASCADE,
                CONSTRAINT employee_salary_payments_one_per_month
                    UNIQUE (school_id, teacher_id, salary_month)
            )
        """))
        db.execute(text("""
            CREATE TABLE IF NOT EXISTS employee_salary_slips (
                id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                school_id UUID NOT NULL REFERENCES schools (id) ON DELETE CASCADE,
                teacher_id UUID NOT NULL,
                salary_month DATE NOT NULL CHECK (
                    salary_month = date_trunc('month', salary_month)::date
                ),
                gross_earnings NUMERIC(12, 2) NOT NULL,
                basic_salary NUMERIC(12, 2) NOT NULL,
                house_rent_allowance NUMERIC(12, 2) NOT NULL,
                conveyance_allowance NUMERIC(12, 2) NOT NULL,
                special_allowance NUMERIC(12, 2) NOT NULL,
                other_allowance NUMERIC(12, 2) NOT NULL,
                employee_pf NUMERIC(12, 2) NOT NULL,
                employee_esi NUMERIC(12, 2) NOT NULL,
                professional_tax NUMERIC(12, 2) NOT NULL,
                income_tax_tds NUMERIC(12, 2) NOT NULL,
                other_deductions NUMERIC(12, 2) NOT NULL,
                total_deductions NUMERIC(12, 2) NOT NULL,
                net_pay NUMERIC(12, 2) NOT NULL,
                employer_pf NUMERIC(12, 2) NOT NULL,
                employer_esi NUMERIC(12, 2) NOT NULL,
                employer_contributions NUMERIC(12, 2) NOT NULL,
                total_employer_cost NUMERIC(12, 2) NOT NULL,
                generated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
                CONSTRAINT employee_salary_slips_teacher_fkey
                    FOREIGN KEY (school_id, teacher_id)
                    REFERENCES teachers (school_id, id) ON DELETE CASCADE,
                CONSTRAINT employee_salary_slips_one_per_month
                    UNIQUE (school_id, teacher_id, salary_month)
            )
        """))
        for table, column in (
            ("employee_salary_profiles", "basic_salary NUMERIC(12, 2)"),
            ("employee_salary_profiles", "house_rent_allowance NUMERIC(12, 2)"),
            ("employee_salary_profiles", "conveyance_allowance NUMERIC(12, 2)"),
            ("employee_salary_profiles", "special_allowance NUMERIC(12, 2)"),
            ("employee_salary_profiles", "other_allowance NUMERIC(12, 2)"),
            ("employee_salary_profiles", "pf_enabled BOOLEAN NOT NULL DEFAULT TRUE"),
            ("employee_salary_profiles", "esi_enabled BOOLEAN NOT NULL DEFAULT TRUE"),
            ("employee_salary_profiles", "professional_tax NUMERIC(12, 2) NOT NULL DEFAULT 0"),
            ("employee_salary_profiles", "income_tax_tds NUMERIC(12, 2) NOT NULL DEFAULT 0"),
            ("employee_salary_profiles", "other_deductions NUMERIC(12, 2) NOT NULL DEFAULT 0"),
            ("employee_salary_payments", "gross_earnings NUMERIC(12, 2)"),
            ("employee_salary_payments", "basic_salary NUMERIC(12, 2)"),
            ("employee_salary_payments", "house_rent_allowance NUMERIC(12, 2)"),
            ("employee_salary_payments", "conveyance_allowance NUMERIC(12, 2)"),
            ("employee_salary_payments", "special_allowance NUMERIC(12, 2)"),
            ("employee_salary_payments", "other_allowance NUMERIC(12, 2)"),
            ("employee_salary_payments", "net_pay NUMERIC(12, 2)"),
            ("employee_salary_payments", "employee_pf NUMERIC(12, 2)"),
            ("employee_salary_payments", "employee_esi NUMERIC(12, 2)"),
            ("employee_salary_payments", "employer_pf NUMERIC(12, 2)"),
            ("employee_salary_payments", "employer_esi NUMERIC(12, 2)"),
            ("employee_salary_payments", "professional_tax NUMERIC(12, 2)"),
            ("employee_salary_payments", "income_tax_tds NUMERIC(12, 2)"),
            ("employee_salary_payments", "other_deductions NUMERIC(12, 2)"),
            ("employee_salary_payments", "total_deductions NUMERIC(12, 2)"),
            ("employee_salary_payments", "employer_contributions NUMERIC(12, 2)"),
            ("employee_salary_payments", "total_employer_cost NUMERIC(12, 2)"),
        ):
            db.execute(text(f"ALTER TABLE {table} ADD COLUMN IF NOT EXISTS {column}"))
        db.execute(text("""
            CREATE INDEX IF NOT EXISTS idx_employee_salary_payments_school_month
            ON employee_salary_payments (school_id, salary_month)
        """))
        db.execute(text("""
            CREATE INDEX IF NOT EXISTS idx_employee_salary_slips_school_month
            ON employee_salary_slips (school_id, salary_month)
        """))
        db.commit()
        _salary_schema_ready = True


def _salary_month(value: date | None) -> date:
    value = value or date.today()
    return value.replace(day=1)


def _ensure_salary_month_snapshots(
    db: Session,
    school_id: UUID,
    salary_month: date,
) -> None:
    """Freeze each configured employee's slip structure from the 25th onward."""
    if date.today() < salary_month.replace(day=25):
        return

    profiles = db.execute(text("""
        SELECT *
        FROM employee_salary_profiles
        WHERE school_id = :school_id
    """), {"school_id": school_id}).mappings().all()
    if not profiles:
        return

    insert_statement = text("""
        INSERT INTO employee_salary_slips (
            school_id, teacher_id, salary_month, gross_earnings, basic_salary,
            house_rent_allowance, conveyance_allowance, special_allowance,
            other_allowance, employee_pf, employee_esi, professional_tax,
            income_tax_tds, other_deductions, total_deductions, net_pay,
            employer_pf, employer_esi, employer_contributions, total_employer_cost
        ) VALUES (
            :school_id, :teacher_id, :salary_month, :gross_earnings, :basic_salary,
            :house_rent_allowance, :conveyance_allowance, :special_allowance,
            :other_allowance, :employee_pf, :employee_esi, :professional_tax,
            :income_tax_tds, :other_deductions, :total_deductions, :net_pay,
            :employer_pf, :employer_esi, :employer_contributions, :total_employer_cost
        ) ON CONFLICT (school_id, teacher_id, salary_month) DO NOTHING
    """)
    for profile in profiles:
        structure = _salary_structure(profile)
        db.execute(insert_statement, {
            "school_id": school_id,
            "teacher_id": profile["teacher_id"],
            "salary_month": salary_month,
            **{field: structure[field] for field in _PAYMENT_SNAPSHOT_FIELDS},
        })
    db.commit()


def release_due_salary_slips(db: Session) -> None:
    """Generate all released-month salary slips for the running school system."""
    _ensure_salary_schema(db)
    if date.today().day < 25:
        return

    school_ids = db.execute(text("""
        SELECT DISTINCT school_id
        FROM employee_salary_profiles
    """)).scalars().all()
    salary_month = date.today().replace(day=1)
    for school_id in school_ids:
        _ensure_salary_month_snapshots(db, school_id, salary_month)


@router.get("/academic-years")
def list_salary_academic_years(
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    _salary_year_viewer_required(current_user)
    school_id = _school_id_for_user(db, current_user)
    return [dict(row) for row in db.execute(text("""
        SELECT id, name, start_date, end_date, is_current
        FROM academic_years
        WHERE school_id = :school_id
        ORDER BY is_current DESC, start_date DESC
    """), {"school_id": school_id}).mappings().all()]


@router.get("/employees")
def list_employee_salaries(
    month: date | None = Query(default=None),
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    _back_office_required(current_user)
    _ensure_salary_schema(db)
    school_id = _school_id_for_user(db, current_user)
    salary_month = _salary_month(month)
    _ensure_salary_month_snapshots(db, school_id, salary_month)
    rows = db.execute(text("""
        SELECT
            t.id AS teacher_id,
            t.employee_number,
            concat_ws(' ', t.first_name, t.last_name) AS employee_name,
            t.designation,
            t.email::text AS email,
            t.status,
            profile.monthly_salary,
            profile.basic_salary,
            profile.house_rent_allowance,
            profile.conveyance_allowance,
            profile.special_allowance,
            profile.other_allowance,
            profile.pf_enabled,
            profile.esi_enabled,
            profile.professional_tax,
            profile.income_tax_tds,
            profile.other_deductions,
            profile.monthly_salary AS profile_monthly_salary,
            profile.basic_salary AS profile_basic_salary,
            profile.house_rent_allowance AS profile_house_rent_allowance,
            profile.conveyance_allowance AS profile_conveyance_allowance,
            profile.special_allowance AS profile_special_allowance,
            profile.other_allowance AS profile_other_allowance,
            profile.pf_enabled AS profile_pf_enabled,
            profile.esi_enabled AS profile_esi_enabled,
            profile.professional_tax AS profile_professional_tax,
            profile.income_tax_tds AS profile_income_tax_tds,
            profile.other_deductions AS profile_other_deductions,
            slip.id AS salary_slip_id,
            slip.generated_at AS salary_slip_generated_at,
            slip.gross_earnings AS slip_gross_earnings,
            slip.basic_salary AS slip_basic_salary,
            slip.house_rent_allowance AS slip_house_rent_allowance,
            slip.conveyance_allowance AS slip_conveyance_allowance,
            slip.special_allowance AS slip_special_allowance,
            slip.other_allowance AS slip_other_allowance,
            slip.net_pay AS slip_net_pay,
            slip.employee_pf AS slip_employee_pf,
            slip.employee_esi AS slip_employee_esi,
            slip.employer_pf AS slip_employer_pf,
            slip.employer_esi AS slip_employer_esi,
            slip.professional_tax AS slip_professional_tax,
            slip.income_tax_tds AS slip_income_tax_tds,
            slip.other_deductions AS slip_other_deductions,
            slip.total_deductions AS slip_total_deductions,
            slip.employer_contributions AS slip_employer_contributions,
            slip.total_employer_cost AS slip_total_employer_cost,
            payment.id AS payment_id,
            payment.amount AS paid_amount,
            payment.payment_date,
            payment.payment_method,
            payment.transaction_reference,
            payment.notes,
            payment.gross_earnings AS payment_gross_earnings,
            payment.basic_salary AS payment_basic_salary,
            payment.house_rent_allowance AS payment_house_rent_allowance,
            payment.conveyance_allowance AS payment_conveyance_allowance,
            payment.special_allowance AS payment_special_allowance,
            payment.other_allowance AS payment_other_allowance,
            payment.net_pay AS payment_net_pay,
            payment.employee_pf AS payment_employee_pf,
            payment.employee_esi AS payment_employee_esi,
            payment.employer_pf AS payment_employer_pf,
            payment.employer_esi AS payment_employer_esi,
            payment.professional_tax AS payment_professional_tax,
            payment.income_tax_tds AS payment_income_tax_tds,
            payment.other_deductions AS payment_other_deductions,
            payment.total_deductions AS payment_total_deductions,
            payment.employer_contributions AS payment_employer_contributions,
            payment.total_employer_cost AS payment_total_employer_cost
        FROM teachers t
        LEFT JOIN employee_salary_profiles profile
          ON profile.school_id = t.school_id AND profile.teacher_id = t.id
        LEFT JOIN employee_salary_slips slip
          ON slip.school_id = t.school_id
         AND slip.teacher_id = t.id
         AND slip.salary_month = :salary_month
        LEFT JOIN employee_salary_payments payment
          ON payment.school_id = t.school_id
         AND payment.teacher_id = t.id
         AND payment.salary_month = :salary_month
        WHERE t.school_id = :school_id
        ORDER BY CASE t.status WHEN 'ACTIVE' THEN 0 WHEN 'ON_LEAVE' THEN 1 ELSE 2 END,
                 t.first_name, t.last_name
    """), {"school_id": school_id, "salary_month": salary_month}).mappings().all()

    summary = {
        "eligible_employees": 0,
        "configured_employees": 0,
        "paid_employees": 0,
        "unpaid_employees": 0,
        "expected_payroll": Decimal("0.00"),
        "gross_payroll": Decimal("0.00"),
        "employer_contributions": Decimal("0.00"),
        "total_employer_cost": Decimal("0.00"),
        "paid_total": Decimal("0.00"),
        "unpaid_total": Decimal("0.00"),
    }
    employees = []
    for row_mapping in rows:
        row = dict(row_mapping)
        eligible = row["status"] in {"ACTIVE", "ON_LEAVE"}
        configured = row["monthly_salary"] is not None
        current_structure = _salary_structure(row) if configured else _empty_salary_structure()
        released_structure = (
            _salary_slip_structure(row, current_structure)
            if row["salary_slip_id"] is not None
            else current_structure
        )
        structure = (
            _payment_salary_structure(row, released_structure)
            if row["payment_id"] is not None
            else released_structure
        )
        employee = {
            **row,
            **structure,
            "salary_slip_available": row["salary_slip_id"] is not None,
        }
        employees.append(employee)

        if eligible:
            summary["eligible_employees"] += 1
        if eligible and configured:
            summary["configured_employees"] += 1
            summary["expected_payroll"] += structure["net_pay"]
            summary["gross_payroll"] += structure["gross_earnings"]
            summary["employer_contributions"] += structure["employer_contributions"]
            summary["total_employer_cost"] += structure["total_employer_cost"]
            if row["payment_id"] is None:
                summary["unpaid_employees"] += 1
                summary["unpaid_total"] += structure["net_pay"]
        if row["payment_id"] is not None:
            summary["paid_employees"] += 1
            summary["paid_total"] += _money(row["paid_amount"])

    for key in ("expected_payroll", "gross_payroll", "employer_contributions", "total_employer_cost", "paid_total", "unpaid_total"):
        summary[key] = _money(summary[key])

    return {
        "month": salary_month,
        "summary": summary,
        "statutory_rules": {
            "pf_employee_rate": PF_RATE * 100,
            "pf_employer_rate": PF_RATE * 100,
            "pf_wage_ceiling": PF_WAGE_CEILING,
            "esi_employee_rate": ESI_EMPLOYEE_RATE * 100,
            "esi_employer_rate": ESI_EMPLOYER_RATE * 100,
            "esi_wage_limit": ESI_WAGE_LIMIT,
        },
        "employees": employees,
    }


@router.get("/me/payslip")
def get_my_salary_slip(
    month: date = Query(...),
    academic_year_id: UUID | None = Query(default=None),
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    """Return the authenticated teacher's paid salary slip for one month."""
    _teacher_required(current_user)
    _ensure_salary_schema(db)
    school_id = _school_id_for_user(db, current_user)
    teacher_id = _current_teacher_id(db, school_id, current_user)
    salary_month = _salary_month(month)

    academic_year = None
    if academic_year_id is not None:
        academic_year = db.execute(text("""
            SELECT id, name, start_date, end_date
            FROM academic_years
            WHERE school_id = :school_id AND id = :academic_year_id
        """), {"school_id": school_id, "academic_year_id": academic_year_id}).mappings().one_or_none()
        if academic_year is None:
            raise HTTPException(status_code=404, detail="Academic year not found.")
        if not (academic_year["start_date"] <= salary_month <= academic_year["end_date"]):
            raise HTTPException(
                status_code=422,
                detail="Select a payroll month within the selected academic year.",
            )
    else:
        academic_year = db.execute(text("""
            SELECT id, name, start_date, end_date
            FROM academic_years
            WHERE school_id = :school_id
              AND start_date <= :salary_month AND end_date >= :salary_month
            ORDER BY is_current DESC, start_date DESC
            LIMIT 1
        """), {"school_id": school_id, "salary_month": salary_month}).mappings().one_or_none()

    available_on = salary_month.replace(day=25)
    base_response = {
        "salary_month": salary_month,
        "academic_year": dict(academic_year) if academic_year is not None else None,
        "available_on": available_on,
    }
    if date.today() < available_on:
        return {
            **base_response,
            "available": False,
            "payslip": None,
            "message": f"This salary slip will be available on {available_on.strftime('%d %B %Y')}.",
        }

    _ensure_salary_month_snapshots(db, school_id, salary_month)

    row_mapping = db.execute(text("""
        SELECT
            t.id AS teacher_id,
            concat_ws(' ', t.first_name, t.last_name) AS employee_name,
            t.employee_number,
            t.designation,
            t.email::text AS email,
            profile.monthly_salary,
            profile.basic_salary,
            profile.house_rent_allowance,
            profile.conveyance_allowance,
            profile.special_allowance,
            profile.other_allowance,
            profile.pf_enabled,
            profile.esi_enabled,
            profile.professional_tax,
            profile.income_tax_tds,
            profile.other_deductions,
            slip.id AS salary_slip_id,
            slip.generated_at AS salary_slip_generated_at,
            slip.gross_earnings AS slip_gross_earnings,
            slip.basic_salary AS slip_basic_salary,
            slip.house_rent_allowance AS slip_house_rent_allowance,
            slip.conveyance_allowance AS slip_conveyance_allowance,
            slip.special_allowance AS slip_special_allowance,
            slip.other_allowance AS slip_other_allowance,
            slip.net_pay AS slip_net_pay,
            slip.employee_pf AS slip_employee_pf,
            slip.employee_esi AS slip_employee_esi,
            slip.employer_pf AS slip_employer_pf,
            slip.employer_esi AS slip_employer_esi,
            slip.professional_tax AS slip_professional_tax,
            slip.income_tax_tds AS slip_income_tax_tds,
            slip.other_deductions AS slip_other_deductions,
            slip.total_deductions AS slip_total_deductions,
            slip.employer_contributions AS slip_employer_contributions,
            slip.total_employer_cost AS slip_total_employer_cost,
            payment.id AS payment_id,
            payment.amount AS paid_amount,
            payment.payment_date,
            payment.payment_method,
            payment.transaction_reference,
            payment.notes,
            payment.gross_earnings AS payment_gross_earnings,
            payment.basic_salary AS payment_basic_salary,
            payment.house_rent_allowance AS payment_house_rent_allowance,
            payment.conveyance_allowance AS payment_conveyance_allowance,
            payment.special_allowance AS payment_special_allowance,
            payment.other_allowance AS payment_other_allowance,
            payment.net_pay AS payment_net_pay,
            payment.employee_pf AS payment_employee_pf,
            payment.employee_esi AS payment_employee_esi,
            payment.employer_pf AS payment_employer_pf,
            payment.employer_esi AS payment_employer_esi,
            payment.professional_tax AS payment_professional_tax,
            payment.income_tax_tds AS payment_income_tax_tds,
            payment.other_deductions AS payment_other_deductions,
            payment.total_deductions AS payment_total_deductions,
            payment.employer_contributions AS payment_employer_contributions,
            payment.total_employer_cost AS payment_total_employer_cost
        FROM teachers t
        LEFT JOIN employee_salary_profiles profile
          ON profile.school_id = t.school_id AND profile.teacher_id = t.id
        LEFT JOIN employee_salary_slips slip
          ON slip.school_id = t.school_id
         AND slip.teacher_id = t.id
         AND slip.salary_month = :salary_month
        LEFT JOIN employee_salary_payments payment
          ON payment.school_id = t.school_id
         AND payment.teacher_id = t.id
         AND payment.salary_month = :salary_month
        WHERE t.school_id = :school_id AND t.id = :teacher_id
    """), {
        "school_id": school_id,
        "teacher_id": teacher_id,
        "salary_month": salary_month,
    }).mappings().one()
    row = dict(row_mapping)
    if row["salary_slip_id"] is None:
        return {
            **base_response,
            "available": True,
            "payslip": None,
            "message": "No salary structure was available when this monthly salary slip was released.",
        }

    current_structure = _salary_structure(row) if row["monthly_salary"] is not None else _empty_salary_structure()
    released_structure = _salary_slip_structure(row, current_structure)
    structure = _payment_salary_structure(row, released_structure)
    school_name = db.execute(text("""
        SELECT name FROM schools WHERE id = :school_id
    """), {"school_id": school_id}).scalar_one_or_none() or "Education Academy"
    payslip = {
        "school_name": school_name,
        "salary_month": salary_month,
        "academic_year_name": academic_year["name"] if academic_year is not None else None,
        **{key: row[key] for key in (
            "teacher_id", "employee_name", "employee_number", "designation", "email",
            "payment_id", "paid_amount", "payment_date", "payment_method",
            "transaction_reference", "notes",
        )},
        "is_paid": row["payment_id"] is not None,
        "salary_slip_generated_at": row["salary_slip_generated_at"],
        **structure,
    }
    return {
        **base_response,
        "available": True,
        "payslip": payslip,
        "message": None if row["payment_id"] is not None else "Salary slip generated. Payment is pending.",
    }


@router.put("/employees/{teacher_id}/salary")
def update_employee_salary(
    teacher_id: UUID,
    payload: EmployeeSalaryUpdate,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    _back_office_required(current_user)
    _ensure_salary_schema(db)
    school_id = _school_id_for_user(db, current_user)
    employee = db.execute(text("""
        SELECT id FROM teachers
        WHERE id = :teacher_id
          AND school_id = :school_id
          AND status IN ('ACTIVE', 'ON_LEAVE')
    """), {"teacher_id": teacher_id, "school_id": school_id}).scalar_one_or_none()
    if employee is None:
        raise HTTPException(status_code=404, detail="Eligible employee not found.")

    profile_values = payload.model_dump()
    profile = db.execute(text("""
        INSERT INTO employee_salary_profiles (
            school_id, teacher_id, monthly_salary, basic_salary,
            house_rent_allowance, conveyance_allowance, special_allowance,
            other_allowance, pf_enabled, esi_enabled, professional_tax,
            income_tax_tds, other_deductions
        ) VALUES (
            :school_id, :teacher_id, :monthly_salary, :basic_salary,
            :house_rent_allowance, :conveyance_allowance, :special_allowance,
            :other_allowance, :pf_enabled, :esi_enabled, :professional_tax,
            :income_tax_tds, :other_deductions
        )
        ON CONFLICT (school_id, teacher_id)
        DO UPDATE SET
            monthly_salary = EXCLUDED.monthly_salary,
            basic_salary = EXCLUDED.basic_salary,
            house_rent_allowance = EXCLUDED.house_rent_allowance,
            conveyance_allowance = EXCLUDED.conveyance_allowance,
            special_allowance = EXCLUDED.special_allowance,
            other_allowance = EXCLUDED.other_allowance,
            pf_enabled = EXCLUDED.pf_enabled,
            esi_enabled = EXCLUDED.esi_enabled,
            professional_tax = EXCLUDED.professional_tax,
            income_tax_tds = EXCLUDED.income_tax_tds,
            other_deductions = EXCLUDED.other_deductions,
            updated_at = now()
        RETURNING id, teacher_id, monthly_salary, basic_salary,
            house_rent_allowance, conveyance_allowance, special_allowance,
            other_allowance, pf_enabled, esi_enabled, professional_tax,
            income_tax_tds, other_deductions, updated_at
    """), {"school_id": school_id, "teacher_id": teacher_id, **profile_values}).mappings().one()
    db.commit()
    response = dict(profile)
    response["salary_structure"] = _salary_structure(response)
    return response


@router.post("/payments", status_code=status.HTTP_201_CREATED)
def record_employee_salary_payment(
    payload: EmployeeSalaryPaymentCreate,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    _back_office_required(current_user)
    _ensure_salary_schema(db)
    school_id = _school_id_for_user(db, current_user)
    salary_month = _salary_month(payload.salary_month)
    _ensure_salary_month_snapshots(db, school_id, salary_month)

    profile = db.execute(text("""
        SELECT profile.*, t.status
        FROM employee_salary_profiles profile
        JOIN teachers t ON t.school_id = profile.school_id AND t.id = profile.teacher_id
        WHERE profile.school_id = :school_id AND profile.teacher_id = :teacher_id
    """), {"school_id": school_id, "teacher_id": payload.teacher_id}).mappings().one_or_none()
    if profile is None:
        raise HTTPException(status_code=409, detail="Set this employee's salary structure before recording a payment.")
    if profile["status"] not in {"ACTIVE", "ON_LEAVE"}:
        raise HTTPException(status_code=409, detail="Salary can only be paid to active or on-leave employees.")

    frozen_slip = db.execute(text("""
        SELECT
            id AS salary_slip_id,
            gross_earnings AS slip_gross_earnings,
            basic_salary AS slip_basic_salary,
            house_rent_allowance AS slip_house_rent_allowance,
            conveyance_allowance AS slip_conveyance_allowance,
            special_allowance AS slip_special_allowance,
            other_allowance AS slip_other_allowance,
            net_pay AS slip_net_pay,
            employee_pf AS slip_employee_pf,
            employee_esi AS slip_employee_esi,
            employer_pf AS slip_employer_pf,
            employer_esi AS slip_employer_esi,
            professional_tax AS slip_professional_tax,
            income_tax_tds AS slip_income_tax_tds,
            other_deductions AS slip_other_deductions,
            total_deductions AS slip_total_deductions,
            employer_contributions AS slip_employer_contributions,
            total_employer_cost AS slip_total_employer_cost
        FROM employee_salary_slips
        WHERE school_id = :school_id
          AND teacher_id = :teacher_id
          AND salary_month = :salary_month
    """), {
        "school_id": school_id,
        "teacher_id": payload.teacher_id,
        "salary_month": salary_month,
    }).mappings().one_or_none()
    current_structure = _salary_structure(profile)
    structure = (
        _salary_slip_structure(frozen_slip, current_structure)
        if frozen_slip is not None
        else current_structure
    )
    created_by = db.execute(text("""
        SELECT id FROM users WHERE lower(email::text) = lower(:email) LIMIT 1
    """), {"email": current_user.get("sub", "")}).scalar_one_or_none()
    try:
        payment = db.execute(text("""
            INSERT INTO employee_salary_payments (
                school_id, teacher_id, salary_month, amount, payment_date,
                payment_method, transaction_reference, notes, gross_earnings,
                basic_salary, house_rent_allowance, conveyance_allowance,
                special_allowance, other_allowance, net_pay, employee_pf,
                employee_esi, employer_pf, employer_esi, professional_tax,
                income_tax_tds, other_deductions, total_deductions,
                employer_contributions, total_employer_cost, created_by
            ) VALUES (
                :school_id, :teacher_id, :salary_month, :amount, :payment_date,
                :payment_method, :transaction_reference, :notes, :gross_earnings,
                :basic_salary, :house_rent_allowance, :conveyance_allowance,
                :special_allowance, :other_allowance, :net_pay, :employee_pf,
                :employee_esi, :employer_pf, :employer_esi, :professional_tax,
                :income_tax_tds, :other_deductions, :total_deductions,
                :employer_contributions, :total_employer_cost, :created_by
            )
            RETURNING id, teacher_id, salary_month, amount, payment_date,
                      payment_method, transaction_reference, notes, gross_earnings,
                      basic_salary, house_rent_allowance, conveyance_allowance,
                      special_allowance, other_allowance, net_pay, employee_pf,
                      employee_esi, employer_pf, employer_esi, professional_tax,
                      income_tax_tds, other_deductions, total_deductions,
                      employer_contributions, total_employer_cost
        """), {
            "school_id": school_id,
            "teacher_id": payload.teacher_id,
            "salary_month": salary_month,
            "amount": payload.amount,
            "payment_date": payload.payment_date,
            "payment_method": payload.payment_method,
            "transaction_reference": payload.transaction_reference or None,
            "notes": payload.notes or None,
            "created_by": created_by,
            **{key: structure[key] for key in _PAYMENT_SNAPSHOT_FIELDS},
        }).mappings().one()
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail="A salary payment has already been recorded for this employee and month.",
        ) from None
    return dict(payment)
