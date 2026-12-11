from datetime import date, time
from typing import Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator

from app.schemas.phone import validate_phone_number


AdmissionRelationship = Literal["Father", "Mother", "Guardian", "Other"]
AdmissionStatus = Literal["NEW", "DISCUSSION", "APPLICATION", "ADMISSION_CONFIRMED", "NOT_PROCEEDING"]


class AdmissionEnquiryCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    student_name: str = Field(min_length=2, max_length=200)
    date_of_birth: date | None = None
    grade_applying_for: str = Field(min_length=1, max_length=100)
    current_school: str | None = Field(default=None, max_length=200)
    guardian_name: str = Field(min_length=2, max_length=200)
    relationship: AdmissionRelationship = "Guardian"
    phone: str = Field(min_length=10, max_length=30)
    email: EmailStr | None = None
    discussion_date: date | None = None
    discussion_time: time | None = None
    discussion_notes: str = Field(default="", max_length=3000)

    @field_validator("phone")
    @classmethod
    def validate_phone(cls, value: str) -> str:
        return validate_phone_number(value)

    @field_validator("email", mode="before")
    @classmethod
    def normalize_email(cls, value):
        return value.strip() or None if isinstance(value, str) else value

    @field_validator("current_school", mode="before")
    @classmethod
    def normalize_current_school(cls, value):
        if value is None:
            return None
        return str(value).strip() or None

    @field_validator("discussion_notes", mode="before")
    @classmethod
    def normalize_discussion_notes(cls, value):
        return str(value or "").strip()

    @field_validator("date_of_birth")
    @classmethod
    def validate_date_of_birth(cls, value: date | None) -> date | None:
        if value and value > date.today():
            raise ValueError("Date of birth cannot be in the future.")
        return value


class AdmissionEnquiryUpdate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    status: AdmissionStatus | None = None
    discussion_notes: str | None = Field(default=None, max_length=3000)

    @field_validator("discussion_notes", mode="before")
    @classmethod
    def normalize_notes(cls, value):
        return value.strip() if isinstance(value, str) else value
