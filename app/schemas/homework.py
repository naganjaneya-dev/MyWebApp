from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class HomeworkCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    class_id: UUID
    section_id: UUID | None = None
    description: str = Field(min_length=1, max_length=10000)
