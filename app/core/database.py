from uuid import UUID

from sqlalchemy import create_engine, event, text
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import settings
from app.core.base import Base


engine = create_engine(settings.DATABASE_URL, pool_pre_ping=True)

SessionLocal = sessionmaker(
    autocommit=False,
    autoflush=False,
    bind=engine,
)

def set_tenant_context(db: Session, school_id: UUID | str) -> UUID:
    """Bind a trusted school id to every PostgreSQL transaction in this session."""
    try:
        tenant_id = UUID(str(school_id))
    except (TypeError, ValueError, AttributeError) as exc:
        raise ValueError("A valid school id is required for this database session.") from exc

    current = db.info.get("tenant_id")
    if current is not None and UUID(str(current)) != tenant_id:
        raise RuntimeError("A database session cannot switch schools.")

    db.info["tenant_id"] = str(tenant_id)
    if db.in_transaction() and db.get_bind().dialect.name == "postgresql":
        db.connection().execute(
            text("SELECT set_config('app.school_id', :school_id, true)"),
            {"school_id": str(tenant_id)},
        )
    return tenant_id


@event.listens_for(Session, "after_begin")
def _set_local_school_id(session: Session, transaction, connection) -> None:
    """Apply tenant scope transaction-locally, including after each commit."""
    if connection.dialect.name != "postgresql":
        return

    tenant_id = session.info.get("tenant_id")
    connection.execute(
        text("SELECT set_config('app.school_id', :school_id, true)"),
        {"school_id": str(tenant_id) if tenant_id else ""},
    )


def get_db():
    db = SessionLocal()
    try:
        yield db
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()
