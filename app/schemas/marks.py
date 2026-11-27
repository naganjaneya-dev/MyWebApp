from decimal import Decimal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


class StudentMarkInput(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    student_id: UUID
    marks: Decimal = Field(ge=0, le=100, max_digits=3, decimal_places=0)
    remarks: str | None = Field(default=None, max_length=1000)

    @field_validator("remarks")
    @classmethod
    def normalize_remarks(cls, value: str | None) -> str | None:
        return value.strip() or None if value is not None else None


class StudentMarksSave(BaseModel):
    exam_subject_id: UUID
    records: list[StudentMarkInput] = Field(min_length=1, max_length=500)

    @model_validator(mode="after")
    def validate_unique_students(self):
        student_ids = [record.student_id for record in self.records]
        if len(student_ids) != len(set(student_ids)):
            raise ValueError("Submit only one mark per student for an exam subject.")
        return self
