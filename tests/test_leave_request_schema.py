from datetime import date, timedelta
from uuid import uuid4

import pytest
from pydantic import ValidationError

from app.schemas.leave import LeaveRequestCreate, LeaveRequestReview


def test_leave_request_accepts_parent_student_and_normalizes_reason():
    request = LeaveRequestCreate.model_validate({
        "student_id": str(uuid4()),
        "from_date": date.today(),
        "to_date": date.today() + timedelta(days=2),
        "reason": "  Family medical appointment  ",
    })

    assert request.reason == "Family medical appointment"
    assert request.to_date - request.from_date == timedelta(days=2)


def test_leave_request_rejects_end_before_start():
    with pytest.raises(ValidationError, match="after the start date"):
        LeaveRequestCreate.model_validate({
            "from_date": date.today(),
            "to_date": date.today() - timedelta(days=1),
            "reason": "Medical appointment",
        })


def test_leave_request_rejects_period_longer_than_31_days():
    with pytest.raises(ValidationError, match="31 calendar days"):
        LeaveRequestCreate.model_validate({
            "from_date": date.today(),
            "to_date": date.today() + timedelta(days=31),
            "reason": "Extended family travel",
        })


def test_leave_review_only_accepts_approved_or_rejected():
    review = LeaveRequestReview.model_validate({
        "decision": "APPROVED",
        "review_note": "  Please collect missed assignments.  ",
    })
    assert review.review_note == "Please collect missed assignments."

    with pytest.raises(ValidationError):
        LeaveRequestReview.model_validate({"decision": "PENDING"})
