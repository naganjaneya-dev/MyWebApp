import re
from datetime import date, time
from decimal import Decimal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


class AcademicYearCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    name: str = Field(min_length=4, max_length=40)
    start_date: date
    end_date: date
    is_current: bool = False

    @model_validator(mode="after")
    def validate_dates(self):
        if self.end_date <= self.start_date:
            raise ValueError("The academic year end date must be after its start date.")
        return self


class AcademicClassCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    name: str = Field(min_length=2, max_length=80)
    section_name: str = Field(min_length=1, max_length=20)
    academic_year_id: UUID | None = None

    @field_validator("section_name")
    @classmethod
    def validate_section_name(cls, value: str) -> str:
        if not re.fullmatch(r"[A-Za-z0-9-]+", value):
            raise ValueError("Section names can contain letters, numbers, and hyphens only.")
        return value.upper()


class AcademicSectionCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    name: str = Field(min_length=1, max_length=20)
    academic_year_id: UUID

    @field_validator("name")
    @classmethod
    def validate_name(cls, value: str) -> str:
        if not re.fullmatch(r"[A-Za-z0-9-]+", value):
            raise ValueError("Section names can contain letters, numbers, and hyphens only.")
        return value.upper()


class ClassTeacherUpdate(BaseModel):
    teacher_id: UUID | None = None


class SubjectCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    name: str = Field(min_length=2, max_length=120)
    code: str | None = Field(default=None, max_length=30)
    description: str | None = Field(default=None, max_length=1000)

    @field_validator("code")
    @classmethod
    def normalize_code(cls, value: str | None) -> str | None:
        return value.upper() if value else None


class SubjectUpdate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    name: str | None = Field(default=None, min_length=2, max_length=120)
    code: str | None = Field(default=None, max_length=30)
    description: str | None = Field(default=None, max_length=1000)

    @field_validator("code")
    @classmethod
    def normalize_code(cls, value: str | None) -> str | None:
        return value.upper() if value else None


class SubjectAssignmentCreate(BaseModel):
    academic_year_id: UUID
    section_id: UUID
    subject_id: UUID
    teacher_id: UUID | None = None


class SubjectAssignmentsCreate(BaseModel):
    academic_year_id: UUID
    section_ids: list[UUID] = Field(min_length=1, max_length=100)
    subject_ids: list[UUID] = Field(min_length=1, max_length=100)
    teacher_id: UUID | None = None

    @field_validator("section_ids", "subject_ids")
    @classmethod
    def remove_duplicate_ids(cls, value: list[UUID]) -> list[UUID]:
        return list(dict.fromkeys(value))


class ClassSubjectsConfigure(BaseModel):
    """Subjects to offer in every configured section of a class."""

    academic_year_id: UUID
    class_id: UUID
    subject_ids: list[UUID] = Field(min_length=1, max_length=100)

    @field_validator("subject_ids")
    @classmethod
    def remove_duplicate_subjects(cls, value: list[UUID]) -> list[UUID]:
        return list(dict.fromkeys(value))


class TimetableEntryCreate(BaseModel):
    academic_year_id: UUID
    section_id: UUID
    subject_id: UUID
    teacher_id: UUID | None = None
    day_of_week: int = Field(ge=1, le=7)
    start_time: time
    end_time: time
    room_number: str | None = Field(default=None, max_length=50)

    @model_validator(mode="after")
    def validate_times(self):
        allowed_periods = {
            (time(8, 30), time(9, 15)),
            (time(9, 15), time(10, 0)),
            (time(10, 0), time(10, 45)),
            (time(11, 0), time(11, 45)),
            (time(11, 45), time(12, 30)),
            (time(13, 0), time(13, 45)),
            (time(13, 45), time(14, 30)),
            (time(14, 30), time(15, 15)),
            (time(15, 30), time(16, 15)),
            (time(16, 15), time(17, 0)),
        }
        if (self.start_time, self.end_time) not in allowed_periods:
            raise ValueError(
                "Select a 45-minute period between 8:30 AM and 5:00 PM, excluding the scheduled breaks."
            )
        return self


class TimetableTeacherReassignment(BaseModel):
    teacher_id: UUID | None = None


class ExamCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    academic_year_id: UUID
    name: str = Field(min_length=2, max_length=160)
    start_date: date
    end_date: date | None = None

    @model_validator(mode="after")
    def validate_dates(self):
        if self.end_date and self.end_date < self.start_date:
            raise ValueError("The exam end date cannot be before its start date.")
        return self


class ExamSubjectCreate(BaseModel):
    class_id: UUID
    subject_id: UUID
    exam_date: date
    max_marks: Decimal = Field(gt=0, max_digits=8, decimal_places=2)
    passing_marks: Decimal | None = Field(default=None, ge=0, max_digits=8, decimal_places=2)

    @model_validator(mode="after")
    def validate_marks(self):
        if self.passing_marks is not None and self.passing_marks > self.max_marks:
            raise ValueError("Passing marks cannot exceed maximum marks.")
        return self
