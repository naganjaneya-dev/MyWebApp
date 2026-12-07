from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


ConcernTarget = Literal["STUDENT", "TEACHER", "NON_TEACHING_STAFF"]


class ParentConcernCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    target_type: ConcernTarget
    student_id: UUID | None = None
    teacher_id: UUID | None = None
    non_teaching_staff_id: UUID | None = None
    staff_user_id: UUID | None = None
    parent_id: UUID | None = None
    reporter_name: str | None = Field(default=None, min_length=2, max_length=200)
    reporter_contact: str | None = Field(default=None, max_length=100)
    title: str = Field(min_length=3, max_length=200)
    description: str = Field(min_length=5, max_length=5000)

    @model_validator(mode="after")
    def validate_target(self):
        if self.target_type == "STUDENT" and (
            self.student_id is None or self.teacher_id or self.non_teaching_staff_id or self.staff_user_id
        ):
            raise ValueError("Select one student for a student-related concern.")
        if self.target_type == "TEACHER" and (
            self.teacher_id is None or self.non_teaching_staff_id or self.staff_user_id
        ):
            raise ValueError("Select one teacher for a teacher-related concern.")
        if self.target_type == "NON_TEACHING_STAFF" and (
            (self.non_teaching_staff_id is None) == (self.staff_user_id is None)
            or self.teacher_id or self.student_id
        ):
            raise ValueError("Select one non-teaching staff member for this concern.")
        return self

    @field_validator("reporter_contact")
    @classmethod
    def normalize_contact(cls, value: str | None) -> str | None:
        return value.strip() or None if value is not None else None


class ParentConcernAction(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    action: Literal["REFER_TO_PRINCIPAL", "RESOLVE"]
    note: str | None = Field(default=None, max_length=3000)

    @field_validator("note")
    @classmethod
    def normalize_note(cls, value: str | None) -> str | None:
        return value.strip() or None if value is not None else None
