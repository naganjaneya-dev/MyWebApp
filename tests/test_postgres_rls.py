"""Real PostgreSQL RLS check; enabled only for the disposable test database."""
import os
from uuid import uuid4

import pytest
from sqlalchemy import create_engine, text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.orm import sessionmaker

from app.core.database import set_tenant_context


@pytest.mark.skipif(
    not os.getenv("POSTGRES_TEST_DATABASE_URL") or not os.getenv("POSTGRES_TEST_OWNER_URL"),
    reason="requires a disposable PostgreSQL schema restore",
)
def test_forced_rls_isolation_survives_commit_rollback_and_pool_reuse():
    owner_engine = create_engine(os.environ["POSTGRES_TEST_OWNER_URL"], pool_pre_ping=True)
    runtime_engine = create_engine(
        os.environ["POSTGRES_TEST_DATABASE_URL"], pool_pre_ping=True,
        pool_size=1, max_overflow=0,
    )
    school_a, school_b = uuid4(), uuid4()
    label_a, label_b = f"tenant-a-{school_a.hex}", f"tenant-b-{school_b.hex}"
    try:
        with owner_engine.begin() as connection:
            for school_id, label in ((school_a, label_a), (school_b, label_b)):
                connection.execute(
                    text("SELECT set_config('app.school_id', :school_id, true)"),
                    {"school_id": str(school_id)},
                )
                connection.execute(text("""
                    INSERT INTO schools (id,name,code,is_active)
                    VALUES (:id,:name,:code,TRUE)
                """), {
                    "id": str(school_id), "name": label, "code": school_id.hex,
                })
                connection.execute(text("""
                    INSERT INTO subjects (school_id,name,code)
                    VALUES (:school_id,:name,:code)
                """), {"school_id": str(school_id), "name": label, "code": school_id.hex[:30]})

        RuntimeSession = sessionmaker(bind=runtime_engine)
        with RuntimeSession() as unscoped:
            assert unscoped.execute(text("SELECT count(*) FROM subjects")).scalar_one() == 0

        db = RuntimeSession()
        try:
            set_tenant_context(db, school_a)
            assert db.execute(text("SELECT name FROM subjects")).scalars().all() == [label_a]
            db.commit()
            # The transaction hook re-applies SET LOCAL after every commit.
            assert db.execute(text("SELECT name FROM subjects")).scalars().all() == [label_a]

            with pytest.raises(DBAPIError):
                db.execute(text("""
                    INSERT INTO subjects (school_id,name,code)
                    VALUES (:school_id,:name,:code)
                """), {"school_id": str(school_b), "name": "cross-tenant-write", "code": "cross-tenant"})
            db.rollback()
            # Rollback clears PostgreSQL's local setting; the hook restores it.
            assert db.execute(text("SELECT name FROM subjects")).scalars().all() == [label_a]
            with pytest.raises(RuntimeError, match="cannot switch schools"):
                set_tenant_context(db, school_b)
            db.commit()
        finally:
            db.close()

        # Reusing the single pooled connection for another session starts blank.
        with RuntimeSession() as unscoped_b:
            assert unscoped_b.execute(text("SELECT count(*) FROM subjects")).scalar_one() == 0
        with RuntimeSession() as db_b:
            set_tenant_context(db_b, school_b)
            assert db_b.execute(text("SELECT name FROM subjects")).scalars().all() == [label_b]
    finally:
        runtime_engine.dispose()
        owner_engine.dispose()
