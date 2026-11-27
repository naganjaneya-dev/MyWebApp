from datetime import date
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


AttendanceStatus = Literal["PRESENT", "ABSENT", "LATE", "HALF_DAY", "EXCUSED"]


class AttendanceRecordInput(BaseModel):
    student_id: UUID
    status: AttendanceStatus
    late_minutes: int | None = Field(default=None, ge=30, le=120)
    remarks: str | None = Field(default=None, max_length=1000)

    @model_validator(mode="after")
    def validate_late_duration(self):
        if self.status == "LATE":
            if self.late_minutes is None:
                raise ValueError("Choose a late duration between 30 minutes and 2 hours.")
            if self.late_minutes % 30:
                raise ValueError("Late duration must be in half-hour increments.")
        elif self.late_minutes is not None:
            raise ValueError("A late duration can only be recorded when the status is Late.")
        return self

    @field_validator("remarks")
    @classmethod
    def normalize_remarks(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return value.strip() or None


class AttendanceBatchInput(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    attendance_date: date
    records: list[AttendanceRecordInput] = Field(min_length=1, max_length=500)

    @field_validator("records")
    @classmethod
    def unique_students(cls, records: list[AttendanceRecordInput]) -> list[AttendanceRecordInput]:
        student_ids = [record.student_id for record in records]
        if len(student_ids) != len(set(student_ids)):
            raise ValueError("Each student can appear only once in an attendance submission.")
        return records


TeacherAttendanceStatus = Literal["PRESENT", "ABSENT", "LATE", "ON_LEAVE"]


class TeacherAttendanceRecordInput(BaseModel):
    teacher_id: UUID
    status: TeacherAttendanceStatus
    late_minutes: int | None = Field(default=None, ge=30, le=120)
    remarks: str | None = Field(default=None, max_length=1000)

    @model_validator(mode="after")
    def validate_late_duration(self):
        if self.status == "LATE":
            if self.late_minutes is None:
                raise ValueError("Choose a late duration between 30 minutes and 2 hours.")
            if self.late_minutes % 30:
                raise ValueError("Late duration must be in half-hour increments.")
        elif self.late_minutes is not None:
            raise ValueError("A late duration can only be recorded when the status is Late.")
        return self

    @field_validator("remarks")
    @classmethod
    def normalize_teacher_remarks(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return value.strip() or None


class TeacherAttendanceBatchInput(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    attendance_date: date
    records: list[TeacherAttendanceRecordInput] = Field(min_length=1, max_length=500)

    @field_validator("records")
    @classmethod
    def unique_teachers(cls, records: list[TeacherAttendanceRecordInput]) -> list[TeacherAttendanceRecordInput]:
        teacher_ids = [record.teacher_id for record in records]
        if len(teacher_ids) != len(set(teacher_ids)):
            raise ValueError("Each teacher can appear only once in an attendance submission.")
        return records
