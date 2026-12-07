from datetime import date, time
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


class NonTeachingStaffRequestCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    staff_user_id: UUID
    request_type: Literal["LEAVE", "PERMISSION"]
    from_date: date
    to_date: date | None = None
    from_time: time | None = None
    to_time: time | None = None
    reason: str = Field(min_length=5, max_length=2000)

    @model_validator(mode="after")
    def validate_request_details(self):
        if self.request_type == "LEAVE":
            if self.from_time is not None or self.to_time is not None:
                raise ValueError("Leave requests use dates and do not include permission times.")
            if self.to_date is None:
                raise ValueError("Select the final date for your leave request.")
            if self.to_date < self.from_date:
                raise ValueError("The leave end date must be on or after the start date.")
            if (self.to_date - self.from_date).days > 30:
                raise ValueError("A single leave request cannot exceed 31 calendar days.")
        else:
            if self.to_date is not None and self.to_date != self.from_date:
                raise ValueError("Permission requests must be for a single date.")
            if self.from_time is None or self.to_time is None:
                raise ValueError("Select both a start and end time for your permission request.")
            if self.to_time <= self.from_time:
                raise ValueError("The permission end time must be after the start time.")
            start_seconds = self.from_time.hour * 3600 + self.from_time.minute * 60 + self.from_time.second
            end_seconds = self.to_time.hour * 3600 + self.to_time.minute * 60 + self.to_time.second
            if end_seconds - start_seconds > 2 * 60 * 60:
                raise ValueError("A permission request cannot exceed 2 hours.")
        return self


class NonTeachingStaffRequestReview(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    decision: Literal["APPROVED", "REJECTED"]
    review_note: str | None = Field(default=None, max_length=2000)

    @field_validator("review_note")
    @classmethod
    def normalize_review_note(cls, value: str | None) -> str | None:
        return value.strip() or None if value is not None else None
