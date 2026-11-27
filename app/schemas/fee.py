from datetime import date, datetime
from decimal import Decimal
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator


class FeeInvoiceCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    student_id: UUID
    title: str = Field(min_length=2, max_length=100)
    description: str | None = Field(default=None, max_length=500)
    amount: Decimal = Field(gt=0, max_digits=12, decimal_places=2)
    due_date: date


class FeeInvoiceClassCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    class_id: UUID
    academic_year_id: UUID
    fee_items: list[str] = Field(min_length=1, max_length=20)
    description: str | None = Field(default=None, max_length=500)
    amount: Decimal = Field(gt=0, max_digits=12, decimal_places=2)
    due_date: date

    @field_validator("fee_items")
    @classmethod
    def validate_fee_items(cls, values: list[str]) -> list[str]:
        cleaned = [value.strip() for value in values]
        if any(len(value) < 2 or len(value) > 100 for value in cleaned):
            raise ValueError("Fee item names must be between 2 and 100 characters.")
        if len({value.casefold() for value in cleaned}) != len(cleaned):
            raise ValueError("Select each fee item only once.")
        return cleaned


class FeeInvoiceClassResult(BaseModel):
    class_id: UUID
    class_name: str
    academic_year: str
    fee_items: list[str]
    student_count: int
    fee_item_count: int
    target_count: int
    created_count: int
    existing_count: int


class FeeInvoiceRead(BaseModel):
    id: UUID
    invoice_number: str
    student_id: UUID
    student_name: str
    academic_year_id: UUID
    academic_year: str
    class_id: UUID
    class_name: str
    section_id: UUID | None = None
    section_name: str | None = None
    grade: str
    fee_title: str
    amount_due: Decimal
    amount_paid: Decimal
    balance: Decimal
    due_date: date | None
    status: str
    created_at: datetime


class FeeSummary(BaseModel):
    outstanding_balance: Decimal
    paid_this_year: Decimal
    payments_this_year: int
    outstanding_invoices: int
    next_due_date: date | None
    academic_year: str | None = None


class PaymentCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    amount: Decimal = Field(gt=0, max_digits=12, decimal_places=2)
    payment_method: Literal[
        "CASH", "CARD", "UPI", "BANK_TRANSFER", "CHEQUE", "ONLINE", "OTHER"
    ]
    transaction_reference: str | None = Field(default=None, max_length=100)
    parent_confirmation: bool = False


class PaymentRead(BaseModel):
    id: UUID
    student_fee_id: UUID
    amount: Decimal
    payment_method: str
    transaction_reference: str | None
    payment_date: datetime
    status: str
