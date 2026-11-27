from typing import Literal

from pydantic import BaseModel, Field, model_validator


class DirectoryPermissionUpdate(BaseModel):
    resource: Literal["students", "teachers"]
    view: bool = False
    add: bool = False
    edit: bool = False
    duration_minutes: int = Field(ge=1, le=120)

    @model_validator(mode="after")
    def actions_require_view(self):
        if (self.add or self.edit) and not self.view:
            raise ValueError("View permission is required when Add or Edit is enabled.")
        return self
