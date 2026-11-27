"""Validation tests for the attendance batch API contract."""
from datetime import date
from uuid import uuid4

import pytest
from pydantic import ValidationError

from app.schemas.attendance import AttendanceBatchInput, TeacherAttendanceBatchInput


def test_attendance_batch_normalizes_notes_and_accepts_supported_statuses():
    student_id = uuid4()
    batch = AttendanceBatchInput.model_validate({
        "attendance_date": date.today(),
        "records": [{
            "student_id": str(student_id),
            "status": "HALF_DAY",
            "remarks": "  Left early  ",
        }],
    })

    assert batch.records[0].student_id == student_id
    assert batch.records[0].remarks == "Left early"


def test_attendance_batch_rejects_duplicate_student_records():
    student_id = str(uuid4())
    with pytest.raises(ValidationError, match="only once"):
        AttendanceBatchInput.model_validate({
            "attendance_date": date.today(),
            "records": [
                {"student_id": student_id, "status": "PRESENT"},
                {"student_id": student_id, "status": "ABSENT"},
            ],
        })


def test_attendance_batch_rejects_unknown_statuses():
    with pytest.raises(ValidationError):
        AttendanceBatchInput.model_validate({
            "attendance_date": date.today(),
            "records": [{"student_id": str(uuid4()), "status": "ON_TIME"}],
        })


def test_teacher_attendance_batch_normalizes_notes_and_accepts_statuses():
    teacher_id = uuid4()
    batch = TeacherAttendanceBatchInput.model_validate({
        "attendance_date": date.today(),
        "records": [{
            "teacher_id": str(teacher_id),
            "status": "ON_LEAVE",
            "remarks": "  Approved leave  ",
        }],
    })

    assert batch.records[0].teacher_id == teacher_id
    assert batch.records[0].remarks == "Approved leave"


def test_teacher_attendance_batch_rejects_duplicate_teachers():
    teacher_id = str(uuid4())
    with pytest.raises(ValidationError, match="only once"):
        TeacherAttendanceBatchInput.model_validate({
            "attendance_date": date.today(),
            "records": [
                {"teacher_id": teacher_id, "status": "PRESENT"},
                {"teacher_id": teacher_id, "status": "ABSENT"},
            ],
        })


def test_teacher_attendance_batch_rejects_unknown_statuses():
    with pytest.raises(ValidationError):
        TeacherAttendanceBatchInput.model_validate({
            "attendance_date": date.today(),
            "records": [{"teacher_id": str(uuid4()), "status": "HALF_DAY"}],
        })
