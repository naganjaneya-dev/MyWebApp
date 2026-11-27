from pydantic import BaseModel, ConfigDict
from typing import Optional

class CourseCreate(BaseModel):
    title: str
    description: Optional[str] = None
    teacher_id: Optional[int] = None

class CourseUpdate(BaseModel):
    title: Optional[str] = None
    description: Optional[str] = None
    teacher_id: Optional[int] = None

class CourseResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    title: str
    description: Optional[str] = None
    teacher_id: Optional[int] = None
