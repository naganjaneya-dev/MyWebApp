import re
from datetime import date
from uuid import UUID

from typing import Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator, model_validator

from app.schemas.phone import validate_phone_number
from app.schemas.person_name import validate_person_name


class StudentCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    name: str = Field(min_length=1, max_length=150)
    surname: str = Field(min_length=1, max_length=150)
    grade: str = Field(min_length=5, max_length=30)
    email: EmailStr
    phone: str = Field(min_length=5, max_length=30)
    parent_name: str = Field(min_length=2, max_length=200)
    parent_email: EmailStr
    board_of_study: str | None = Field(default=None, max_length=100)
    state_board: str | None = Field(default=None, max_length=150)
    medium_of_study: str | None = Field(default=None, max_length=100)
    date_of_birth: date | None = None
    gender: Literal["MALE", "FEMALE", "OTHER", "PREFER_NOT_TO_SAY"] | None = None
    religion: str | None = Field(default=None, max_length=100)
    caste: str | None = Field(default=None, max_length=100)
    sub_caste: str | None = Field(default=None, max_length=100)
    address: str | None = Field(default=None, max_length=1000)
    nationality: str | None = Field(default=None, max_length=100)
    country: str | None = Field(default=None, max_length=2)
    state: str | None = Field(default=None, max_length=100)
    pin_code: str | None = Field(default=None, max_length=20)
    mother_tongue: str | None = Field(default=None, max_length=100)
    blood_group: str | None = Field(default=None, max_length=10)
    student_id: str | None = Field(default=None, max_length=100)
    pen_id: str | None = Field(default=None, max_length=100)
    appar_id: str | None = Field(default=None, max_length=100)
    student_aadhaar: str | None = Field(default=None, max_length=12)
    father_aadhaar: str | None = Field(default=None, max_length=12)
    mother_aadhaar: str | None = Field(default=None, max_length=12)
    father_contact: str | None = Field(default=None, min_length=5, max_length=30)
    mother_contact: str | None = Field(default=None, min_length=5, max_length=30)
    previous_school_name: str | None = Field(default=None, max_length=200)
    transfer_certificate: bool | None = None

    @field_validator("grade")
    @classmethod
    def validate_grade(cls, value: str) -> str:
        if not re.fullmatch(r"(?:LKG|UKG|Grade (?:[1-9]|1[0-2]))-[A-Za-z0-9]{1,10}", value):
            raise ValueError("Grade must use the format 'LKG-A', 'UKG-A', or 'Grade 10-A'.")
        return value

    @field_validator(
        "board_of_study", "state_board", "medium_of_study", "religion", "caste", "sub_caste", "address",
        "nationality", "country", "state", "pin_code", "mother_tongue", "blood_group", "student_id",
        "pen_id", "appar_id", "student_aadhaar", "father_aadhaar", "mother_aadhaar", "previous_school_name",
        "father_contact", "mother_contact", mode="before",
    )
    @classmethod
    def normalize_optional_text(cls, value: str | None) -> str | None:
        if value is None:
            return None
        value = str(value).strip()
        return value or None

    @field_validator("phone", "father_contact", "mother_contact")
    @classmethod
    def validate_phone(cls, value: str | None) -> str | None:
        return validate_phone_number(value)

    @field_validator("name", "surname", "parent_name")
    @classmethod
    def validate_name(cls, value: str | None) -> str | None:
        return validate_person_name(value)

    @field_validator("date_of_birth")
    @classmethod
    def validate_date_of_birth(cls, value: date | None) -> date | None:
        if value and value > date.today():
            raise ValueError("Date of birth cannot be in the future.")
        return value

    @field_validator("student_aadhaar", "father_aadhaar", "mother_aadhaar")
    @classmethod
    def validate_aadhaar(cls, value: str | None) -> str | None:
        if value is None:
            return None
        aadhaar = "".join(character for character in value if character.isdigit())
        if len(aadhaar) != 12:
            raise ValueError("Enter a 12-digit Aadhaar number.")
        return aadhaar

    @field_validator("pin_code")
    @classmethod
    def validate_pin_code(cls, value: str | None) -> str | None:
        if value is None:
            return None
        if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9 -]{1,19}", value):
            raise ValueError("Enter a valid postal or PIN code.")
        return value

    @model_validator(mode="after")
    def require_parent_contact(self):
        if not self.father_contact and not self.mother_contact:
            raise ValueError("Enter a father or mother contact number for the parent account.")
        if self.board_of_study == "State Board" and not self.state_board:
            raise ValueError("Select the state board.")
        return self


class StudentUpdate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    full_name: str = Field(min_length=2, max_length=200)
    grade: str = Field(min_length=5, max_length=30)
    email: EmailStr | None = None
    phone: str | None = Field(default=None, min_length=5, max_length=30)
    parent_name: str | None = Field(default=None, min_length=2, max_length=200)
    parent_email: EmailStr | None = None
    parent_phone: str | None = Field(default=None, min_length=5, max_length=30)
    board_of_study: str | None = Field(default=None, max_length=100)
    state_board: str | None = Field(default=None, max_length=150)
    medium_of_study: str | None = Field(default=None, max_length=100)
    date_of_birth: date | None = None
    gender: Literal["MALE", "FEMALE", "OTHER", "PREFER_NOT_TO_SAY"] | None = None
    religion: str | None = Field(default=None, max_length=100)
    caste: str | None = Field(default=None, max_length=100)
    sub_caste: str | None = Field(default=None, max_length=100)
    address: str | None = Field(default=None, max_length=1000)
    nationality: str | None = Field(default=None, max_length=100)
    country: str | None = Field(default=None, max_length=2)
    state: str | None = Field(default=None, max_length=100)
    pin_code: str | None = Field(default=None, max_length=20)
    mother_tongue: str | None = Field(default=None, max_length=100)
    blood_group: str | None = Field(default=None, max_length=10)
    student_id: str | None = Field(default=None, max_length=100)
    pen_id: str | None = Field(default=None, max_length=100)
    appar_id: str | None = Field(default=None, max_length=100)
    student_aadhaar: str | None = Field(default=None, max_length=12)
    father_aadhaar: str | None = Field(default=None, max_length=12)
    mother_aadhaar: str | None = Field(default=None, max_length=12)
    father_contact: str | None = Field(default=None, min_length=5, max_length=30)
    mother_contact: str | None = Field(default=None, min_length=5, max_length=30)
    previous_school_name: str | None = Field(default=None, max_length=200)
    transfer_certificate: bool | None = None
    status: Literal["ACTIVE", "INACTIVE", "TRANSFERRED", "GRADUATED", "WITHDRAWN"]

    @field_validator("grade")
    @classmethod
    def validate_grade(cls, value: str) -> str:
        if not re.fullmatch(r"(?:LKG|UKG|Grade (?:[1-9]|1[0-2]))-[A-Za-z0-9]{1,10}", value):
            raise ValueError("Grade must use the format 'LKG-A', 'UKG-A', or 'Grade 10-A'.")
        return value

    @field_validator(
        "board_of_study", "state_board", "medium_of_study", "religion", "caste", "sub_caste", "address",
        "nationality", "country", "state", "pin_code", "mother_tongue", "blood_group", "student_id",
        "pen_id", "appar_id", "student_aadhaar", "father_aadhaar", "mother_aadhaar", "previous_school_name",
        "father_contact", "mother_contact", mode="before",
    )
    @classmethod
    def normalize_optional_text(cls, value: str | None) -> str | None:
        if value is None:
            return None
        value = str(value).strip()
        return value or None

    @field_validator("phone", "parent_phone", "father_contact", "mother_contact")
    @classmethod
    def validate_phone(cls, value: str | None) -> str | None:
        return validate_phone_number(value)

    @field_validator("full_name", "parent_name")
    @classmethod
    def validate_name(cls, value: str | None) -> str | None:
        return validate_person_name(value)

    @field_validator("date_of_birth")
    @classmethod
    def validate_date_of_birth(cls, value: date | None) -> date | None:
        if value and value > date.today():
            raise ValueError("Date of birth cannot be in the future.")
        return value

    @field_validator("student_aadhaar", "father_aadhaar", "mother_aadhaar")
    @classmethod
    def validate_aadhaar(cls, value: str | None) -> str | None:
        if value is None:
            return None
        aadhaar = "".join(character for character in value if character.isdigit())
        if len(aadhaar) != 12:
            raise ValueError("Enter a 12-digit Aadhaar number.")
        return aadhaar

    @field_validator("pin_code")
    @classmethod
    def validate_pin_code(cls, value: str | None) -> str | None:
        if value is None:
            return None
        if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9 -]{1,19}", value):
            raise ValueError("Enter a valid postal or PIN code.")
        return value

    @model_validator(mode="after")
    def require_state_board(self):
        if self.board_of_study == "State Board" and not self.state_board:
            raise ValueError("Select the state board.")
        return self


class StudentDirectoryItem(BaseModel):
    id: UUID
    admission_number: str
    name: str
    grade: str
    roll_number: str | None = None
    email: EmailStr | None
    phone: str | None
    parent_name: str
    parent_email: EmailStr | None = None
    parent_phone: str | None = None
    board_of_study: str | None = None
    state_board: str | None = None
    date_of_birth: date | None = None
    gender: str | None = None
    religion: str | None = None
    caste: str | None = None
    sub_caste: str | None = None
    address: str | None = None
    nationality: str | None = None
    country: str | None = None
    state: str | None = None
    pin_code: str | None = None
    mother_tongue: str | None = None
    medium_of_study: str | None = None
    blood_group: str | None = None
    student_id: str | None = None
    pen_id: str | None = None
    appar_id: str | None = None
    student_aadhaar: str | None = None
    father_aadhaar: str | None = None
    mother_aadhaar: str | None = None
    father_contact: str | None = None
    mother_contact: str | None = None
    previous_school_name: str | None = None
    transfer_certificate: bool | None = None
    status: str
    admission_date: date | None
