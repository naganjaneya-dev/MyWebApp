from uuid import uuid4

from sqlalchemy import Boolean, Column, DateTime, String, Text, Uuid, text

from app.core.base import Base

class User(Base):

    __tablename__ = "users"

    # This model intentionally maps the existing PostgreSQL schema.  The
    # database predates this API and stores UUIDs, split names, and a
    # `password_hash` column rather than the old integer/name/password shape.
    id = Column(Uuid(as_uuid=True), primary_key=True, default=uuid4, index=True)

    first_name = Column(String(100), nullable=False)
    last_name = Column(String(100), nullable=True)

    email = Column(
        String,
        unique=True,
        nullable=True
    )

    password_hash = Column(
        Text,
        nullable=False
    )

    phone = Column(String(30), nullable=True)
    is_active = Column(Boolean, nullable=False, default=True)
    is_verified = Column(Boolean, nullable=False, default=False)
    last_login_at = Column(DateTime(timezone=True), nullable=True)
    must_change_password = Column(
        Boolean, nullable=False, default=False, server_default=text("false")
    )
    created_at = Column(DateTime(timezone=True), nullable=True)
    updated_at = Column(DateTime(timezone=True), nullable=True)

    @property
    def name(self) -> str:
        """Preserve the API's original single-name response field."""
        return " ".join(part for part in (self.first_name, self.last_name) if part)

    @name.setter
    def name(self, value: str) -> None:
        first_name, *remaining_names = value.strip().split(maxsplit=1)
        self.first_name = first_name
        self.last_name = remaining_names[0] if remaining_names else None
