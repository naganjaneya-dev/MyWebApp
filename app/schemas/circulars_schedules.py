from datetime import date, time
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


EntryType = Literal["CIRCULAR", "SCHEDULE"]
Audience = Literal["ALL", "PARENTS", "TEACHERS", "BOTH", "PRINCIPAL", "BACK_OFFICE", "CORRESPONDENT"]
AnnouncementCategory = Literal["Academics", "Events", "Meeting", "Fees"]


class CircularScheduleData(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    entry_type: EntryType
    title: str = Field(min_length=3, max_length=200)
    content: str = Field(min_length=5, max_length=10000)
    audience: Audience
    category: AnnouncementCategory = "Events"
    event_date: date | None = None
    end_date: date | None = None
    event_time: time | None = None
    end_time: time | None = None
    location: str | None = Field(default=None, max_length=200)

    @field_validator("location")
    @classmethod
    def normalize_location(cls, value: str | None) -> str | None:
        return value.strip() or None if value is not None else None

    @model_validator(mode="after")
    def validate_schedule_details(self):
        if self.entry_type == "SCHEDULE" and self.event_date is None:
            raise ValueError("A date is required for schedule entries.")
        if self.end_date and self.event_date and self.end_date < self.event_date:
            raise ValueError("The end date must be the same as or later than the start date.")
        if self.entry_type == "SCHEDULE" and self.category == "Academics":
            if self.end_date is None:
                raise ValueError("An end date is required for academic schedules.")
            if self.event_time is None or self.end_time is None:
                raise ValueError("Start and end times are required for academic schedules.")
        if self.entry_type == "SCHEDULE" and self.category == "Meeting":
            if self.event_time is None or self.end_time is None:
                raise ValueError("Start and end times are required for meetings.")
        if self.end_time and self.event_time and self.end_time <= self.event_time:
            raise ValueError("The end time must be later than the start time.")
        if self.entry_type == "CIRCULAR" and (self.event_time or self.end_time or self.location):
            raise ValueError("Time and location details are only available for schedule entries.")
        return self


class CircularScheduleReview(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    action: Literal["PUBLISH", "REJECT"]
    note: str | None = Field(default=None, max_length=3000)

    @field_validator("note")
    @classmethod
    def normalize_note(cls, value: str | None) -> str | None:
        return value.strip() or None if value is not None else None
