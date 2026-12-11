from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator


class MessageSendRequest(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    channel: Literal["SMS", "WHATSAPP"]
    grade: str | None = Field(default=None, max_length=100)
    body: str = Field(min_length=1, max_length=1600)
    confirm_recipient_count: int = Field(ge=1, le=500)

    @field_validator("grade", "body")
    @classmethod
    def normalize_text(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return value.strip() or None
