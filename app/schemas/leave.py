from datetime import date
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


class LeaveRequestCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    student_id: UUID | None = None
    from_date: date
    to_date: date
    reason: str = Field(min_length=5, max_length=2000)

    @model_validator(mode="after")
    def validate_period(self):
        if self.to_date < self.from_date:
            raise ValueError("The leave end date must be on or after the start date.")
        if (self.to_date - self.from_date).days > 30:
            raise ValueError("A single leave request cannot exceed 31 calendar days.")
        return self


class LeaveRequestReview(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    decision: Literal["APPROVED", "REJECTED"]
    review_note: str | None = Field(default=None, max_length=2000)

    @field_validator("review_note")
    @classmethod
    def normalize_review_note(cls, value: str | None) -> str | None:
        return value.strip() or None if value is not None else None


class AttendanceTimingRequestCreate(BaseModel):
    """A short late-arrival or early-departure request for one school day."""

    model_config = ConfigDict(str_strip_whitespace=True)

    student_id: UUID | None = None
    request_type: Literal["LATE_ARRIVAL", "EARLY_DEPARTURE"]
    request_date: date
    duration_minutes: int = Field(ge=30, le=60)
    reason: str = Field(min_length=5, max_length=2000)

    @field_validator("duration_minutes")
    @classmethod
    def validate_duration_increment(cls, value: int) -> int:
        if value % 30:
            raise ValueError("Duration must be selected in 30-minute increments.")
        return value
