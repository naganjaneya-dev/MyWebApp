from datetime import date
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator, model_validator

from app.schemas.phone import validate_phone_number
from app.schemas.person_name import validate_person_name

TeacherCategory = Literal[
    "Principal",
    "PGT Teacher",
    "TGT Teacher",
    "PRT Teacher",
    "Office and Admin",
    "Non Teaching Staff",
    "Support Staff",
]
NON_TEACHING_CATEGORIES = {"Office and Admin", "Non Teaching Staff", "Support Staff"}


class TeacherCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    name: str = Field(min_length=1, max_length=150)
    surname: str = Field(min_length=1, max_length=150)
    teacher_category: TeacherCategory | None = None
    specialty: str | None = Field(default=None, min_length=2, max_length=100)
    years_of_experience: float | None = Field(default=None, ge=0, le=60)
    email: EmailStr | None = None
    phone: str = Field(min_length=5, max_length=30)
    date_of_birth: date | None = None
    gender: Literal["MALE", "FEMALE", "OTHER", "PREFER_NOT_TO_SAY"] | None = None
    address: str | None = Field(default=None, max_length=1000)
    nationality: str | None = Field(default=None, max_length=100)
    state: str | None = Field(default=None, max_length=100)
    mother_tongue: str | None = Field(default=None, max_length=100)
    blood_group: str | None = Field(default=None, max_length=10)
    aadhaar_id: str | None = Field(default=None, max_length=12)

    @model_validator(mode="after")
    def require_teaching_staff_details(self):
        if self.teacher_category not in NON_TEACHING_CATEGORIES:
            if not self.specialty:
                raise ValueError("Subject specialty is required for teaching staff.")
            if not self.email:
                raise ValueError("Staff email ID is required for teaching staff.")
        return self

    @field_validator(
        "address", "nationality", "state", "mother_tongue", "blood_group", "aadhaar_id",
        mode="before",
    )
    @classmethod
    def normalize_optional_text(cls, value: str | None) -> str | None:
        if value is None:
            return None
        value = str(value).strip()
        return value or None

    @field_validator("phone")
    @classmethod
    def validate_phone(cls, value: str) -> str:
        return validate_phone_number(value) or ''

    @field_validator("name", "surname")
    @classmethod
    def validate_name(cls, value: str) -> str:
        return validate_person_name(value) or ''

    @field_validator("date_of_birth")
    @classmethod
    def validate_date_of_birth(cls, value: date | None) -> date | None:
        if value and value > date.today():
            raise ValueError("Date of birth cannot be in the future.")
        return value

    @field_validator("aadhaar_id")
    @classmethod
    def validate_aadhaar(cls, value: str | None) -> str | None:
        if value is None:
            return None
        aadhaar = "".join(character for character in value if character.isdigit())
        if len(aadhaar) != 12:
            raise ValueError("Enter a 12-digit Aadhaar number.")
        return aadhaar


class TeacherUpdate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    full_name: str = Field(min_length=2, max_length=200)
    teacher_category: TeacherCategory | None = None
    specialty: str | None = Field(default=None, min_length=2, max_length=100)
    years_of_experience: float | None = Field(default=None, ge=0, le=60)
    email: EmailStr | None = None
    phone: str | None = Field(default=None, min_length=5, max_length=30)
    date_of_birth: date | None = None
    gender: Literal["MALE", "FEMALE", "OTHER", "PREFER_NOT_TO_SAY"] | None = None
    address: str | None = Field(default=None, max_length=1000)
    nationality: str | None = Field(default=None, max_length=100)
    state: str | None = Field(default=None, max_length=100)
    mother_tongue: str | None = Field(default=None, max_length=100)
    blood_group: str | None = Field(default=None, max_length=10)
    aadhaar_id: str | None = Field(default=None, max_length=12)
    status: Literal["ACTIVE", "INACTIVE", "ON_LEAVE", "LEFT"]

    @model_validator(mode="after")
    def require_teaching_staff_details(self):
        if self.teacher_category not in NON_TEACHING_CATEGORIES:
            if not self.specialty:
                raise ValueError("Subject specialty is required for teaching staff.")
        return self

    @field_validator(
        "address", "nationality", "state", "mother_tongue", "blood_group", "aadhaar_id",
        mode="before",
    )
    @classmethod
    def normalize_optional_text(cls, value: str | None) -> str | None:
        if value is None:
            return None
        value = str(value).strip()
        return value or None

    @field_validator("phone")
    @classmethod
    def validate_phone(cls, value: str | None) -> str | None:
        return validate_phone_number(value)

    @field_validator("full_name")
    @classmethod
    def validate_name(cls, value: str) -> str:
        return validate_person_name(value) or ''

    @field_validator("date_of_birth")
    @classmethod
    def validate_date_of_birth(cls, value: date | None) -> date | None:
        if value and value > date.today():
            raise ValueError("Date of birth cannot be in the future.")
        return value

    @field_validator("aadhaar_id")
    @classmethod
    def validate_aadhaar(cls, value: str | None) -> str | None:
        if value is None:
            return None
        aadhaar = "".join(character for character in value if character.isdigit())
        if len(aadhaar) != 12:
            raise ValueError("Enter a 12-digit Aadhaar number.")
        return aadhaar


class TeacherDirectoryItem(BaseModel):
    id: UUID
    employee_number: str
    name: str
    teacher_category: TeacherCategory | None = None
    specialty: str
    years_of_experience: float | None = None
    email: EmailStr | None
    phone: str | None
    date_of_birth: date | None = None
    gender: str | None = None
    address: str | None = None
    nationality: str | None = None
    state: str | None = None
    mother_tongue: str | None = None
    blood_group: str | None = None
    aadhaar_id: str | None = None
    joining_date: date | None
    status: str
