from pydantic import BaseModel, EmailStr, ConfigDict, Field, field_validator
from typing import Literal, Optional
from uuid import UUID

from app.schemas.person_name import validate_person_name

class UserCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    name: str = Field(min_length=2, max_length=200)
    email: EmailStr
    password: str
    role: Literal["Student"] = "Student"

    @field_validator("name")
    @classmethod
    def validate_name(cls, value: str) -> str:
        return validate_person_name(value) or ''

class UserUpdate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    role: Optional[Literal["Admin", "Back Office", "Front Office", "Teacher", "Student", "Parent"]] = None

class UserLogin(BaseModel):
    email: EmailStr
    password: str
    expected_role: Literal["admin", "back_office", "front_office", "teacher", "student", "parent"] | None = None
    school_id: UUID | None = None

class PasswordChange(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=8, max_length=128)

class UserResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    name: str
    email: str
    role: str
