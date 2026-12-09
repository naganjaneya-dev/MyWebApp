from datetime import date
from decimal import Decimal
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator


class StationeryRequestCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    item_name: str = Field(min_length=2, max_length=200)
    quantity: int = Field(ge=1, le=10000)
    purpose: str = Field(min_length=5, max_length=3000)
    needed_by: date | None = None
    requested_for_user_id: UUID | None = None


class StationeryReview(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    action: Literal["FORWARD", "REJECT", "APPROVE"]
    note: str | None = Field(default=None, max_length=3000)

    @field_validator("note")
    @classmethod
    def normalize_note(cls, value: str | None) -> str | None:
        return value.strip() or None if value is not None else None


class StationeryPurchase(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    vendor_name: str | None = Field(default=None, max_length=200)
    purchase_amount: Decimal = Field(ge=0, max_digits=12, decimal_places=2)
    purchase_date: date = Field(default_factory=date.today)
    bill_is_physical: bool = False
    note: str | None = Field(default=None, max_length=3000)

    @field_validator("vendor_name", "note")
    @classmethod
    def normalize_optional_text(cls, value: str | None) -> str | None:
        return value.strip() or None if value is not None else None
