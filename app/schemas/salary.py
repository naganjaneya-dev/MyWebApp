from datetime import date
from decimal import Decimal
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, model_validator


class EmployeeSalaryUpdate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    # This is the employee's gross monthly earning. The individual earning
    # components are stored separately so statutory deductions remain auditable.
    monthly_salary: Decimal = Field(gt=0, max_digits=12, decimal_places=2)
    basic_salary: Decimal | None = Field(default=None, ge=0, max_digits=12, decimal_places=2)
    house_rent_allowance: Decimal | None = Field(default=None, ge=0, max_digits=12, decimal_places=2)
    conveyance_allowance: Decimal | None = Field(default=None, ge=0, max_digits=12, decimal_places=2)
    special_allowance: Decimal | None = Field(default=None, ge=0, max_digits=12, decimal_places=2)
    other_allowance: Decimal | None = Field(default=None, ge=0, max_digits=12, decimal_places=2)
    pf_enabled: bool = True
    esi_enabled: bool = True
    professional_tax: Decimal = Field(default=Decimal("0"), ge=0, max_digits=12, decimal_places=2)
    income_tax_tds: Decimal = Field(default=Decimal("0"), ge=0, max_digits=12, decimal_places=2)
    other_deductions: Decimal = Field(default=Decimal("0"), ge=0, max_digits=12, decimal_places=2)

    @model_validator(mode="after")
    def earning_components_match_gross(self):
        components = (
            self.basic_salary,
            self.house_rent_allowance,
            self.conveyance_allowance,
            self.special_allowance,
            self.other_allowance,
        )
        configured = [component is not None for component in components]
        if any(configured) and not all(configured):
            raise ValueError("Enter every earning component or use the standard salary split.")
        if all(configured) and sum(components) != self.monthly_salary:
            raise ValueError("Earning components must add up to the gross monthly salary.")
        return self


class EmployeeSalaryPaymentCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    teacher_id: UUID
    salary_month: date
    amount: Decimal = Field(gt=0, max_digits=12, decimal_places=2)
    payment_date: date = Field(default_factory=date.today)
    payment_method: Literal["CASH", "BANK_TRANSFER", "UPI", "CHEQUE", "OTHER"]
    transaction_reference: str | None = Field(default=None, max_length=100)
    notes: str | None = Field(default=None, max_length=500)
